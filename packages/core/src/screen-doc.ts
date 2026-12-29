/* =====================================================================
 * The C64 screen editor's document (spec 10.9): a text screen of 40 × 25 characters as it is edited, each cell a
 * screen code and a colour, with the border's and the background's colours, drawn as the VIC draws it (text,
 * multicolour text, extended background colour) from a character set. What is done to it is a step that can be taken
 * back (ScreenDocEdit), and every step says the writes it made, so that a debugger's machine can be written as the
 * screen is drawn (machineScreenWrite). The same document is read from a whole C64 or a run in memory (machineScreen),
 * from a block of an Assembler project's source marked `@block screen` (asmScreenAt), or from a file's bytes
 * (screenDocFromBytes), and written as source (screenDocSource), as bytes, or as the bytes of the program that changed
 * (screenDocChanges, for asmWriteBytes).
 * ===================================================================== */
import type { Addr, ScriptLang } from './types';
import type { AsmCheck } from './asm-project';
import type { AsmBlockMark } from './asm-blocks';
import type { AsmByteChange } from './asm-write';
import { AsmC64 } from './asm-c64';
import { C64_BACKGROUND, C64_BORDER, C64_TEXT } from './c64/dirlist';
import { c64TextScreen, vicMatrix, type ScriptScreen, type TextScreen } from './script-screen';
import { langIs } from './code-lang';
import { h2, h4 } from './util/hex';

/** the screen's size in characters, and how many cells that is */
export const SCREEN_DOC_COLS = 40, SCREEN_DOC_ROWS = 25, SCREEN_DOC_CELLS = 1000;
const COLS = SCREEN_DOC_COLS, ROWS = SCREEN_DOC_ROWS, CELLS = SCREEN_DOC_CELLS;

/** how the VIC draws the characters: hires text, multicolour text ($d016 bit 4), extended background colour ($d011
 *  bit 6) */
export type ScreenDocMode = 'text' | 'mc' | 'ecm';
export const SCREEN_DOC_MODES: readonly ScreenDocMode[] = ['text', 'mc', 'ecm'];
export const SCREEN_DOC_MODE_TEXT: Readonly<Record<ScreenDocMode, string>> = { text: 'Text', mc: 'Multicolour text', ecm: 'Extended background' };

export interface ScreenDoc {
  /** each cell's screen code and colour (0-15), a row after another: 1000 of each */
  codes: Uint8Array;
  colors: Uint8Array;
  /** how many of the cells it has, from the first: 1000, or fewer (a block of a source shorter than a screen); the
   *  rest cannot be drawn in */
  cells: number;
  /** the cells have colours of their own (false: a screen with no colour block, drawn in one colour) */
  colored: boolean;
  border: number;
  background: number;
  /** $d022-$d024: the colours multicolour text and extended background colour add */
  bg: [number, number, number];
  mode: ScreenDocMode;
  /** the lower case character set of the ROM (no meaning with a `font`) */
  lower: boolean;
  /** the character set's 2 KB when it is not the ROM's */
  font: Uint8Array | null;
  /** a debugged C64's whose program writes $d020-$d024 during the frame: the colours by raster line (null: none) */
  raster: ScreenDocRaster | null;
}

/* ---- colours the program changes with the raster ---- */

/** $d020-$d024 in the order the raster's tables have them (0-4): the border, the background, the three more */
export const RASTER_REGS: readonly number[] = [0x20, 0x21, 0x22, 0x23, 0x24];
export const RASTER_REG_TEXT: readonly string[] = ['border', 'background', 'background 1', 'background 2', 'background 3'];
/** the raster lines of a frame, and the cycle of a line a colour is taken at for a picture that has one colour a line:
 *  the middle of the characters */
export const RASTER_LINES = 312, RASTER_CYCLE = 36;

/** a write to one of the five colours in a frame: where the raster beam was, the register (0-4, RASTER_REGS), the
 *  colour, and the instruction that wrote it */
export interface RasterWrite { line: number; cycle: number; reg: number; value: number; at: Addr; ins: string }

/** An instruction that writes one of the five colours during the frame: the register (0-4), the instruction and its
 *  address, the raster lines of its first and last write, how many times it wrote and the colours it wrote. `imm`: where
 *  the number it stores is in memory when it is a number of the code (the `lda #` before the `sta`), and that byte. */
export interface RasterSplit {
  reg: number; at: Addr; ins: string; first: number; last: number; times: number; values: number[];
  imm: Addr | null; immByte: number;
}

/** The five colours of a frame as the program wrote them: the raster line of the screen's first pixel row (51 as the
 *  C64 starts), the colours as the frame began, its writes in order, the instructions that made them, which of the
 *  five were written at all (`driven`), and each raster line's five colours (`lines`: 312 × 5, at RASTER_CYCLE). */
export interface ScreenDocRaster { first: number; start: Uint8Array; writes: RasterWrite[]; splits: RasterSplit[]; driven: boolean[]; lines: Uint8Array }

function rasterLines(start: ArrayLike<number>, writes: readonly RasterWrite[]): Uint8Array {
  const out = new Uint8Array(RASTER_LINES * 5), r = Uint8Array.from(start, v => v & 15);
  let i = 0;
  for (let L = 0; L < RASTER_LINES; L++) {
    for (; i < writes.length && (writes[i].line < L || (writes[i].line === L && writes[i].cycle <= RASTER_CYCLE)); i++) r[writes[i].reg] = writes[i].value & 15;
    out.set(r, L * 5);
  }
  return out;
}

/** Where the number an instruction stores comes from, when it is the number loaded just before it: `lda #n` before
 *  `sta` (`ldx #` before `stx`, `ldy #` before `sty`), with other stores of the same register between them, and
 *  `n` the colour written. Null: it is not found there (a table, a sum, another way to store). */
function immediateOf(at: Addr, value: number, mem: (a: Addr) => number): Addr | null {
  const op = mem(at), load = op === 0x8d ? 0xa9 : op === 0x8e ? 0xa2 : op === 0x8c ? 0xa0 : -1;
  if (load < 0) return null;
  let p = at;
  for (let n = 0; n < 8; n++) {
    if (mem((p - 2) & 0xffff) === load && (mem((p - 1) & 0xffff) & 15) === (value & 15)) return (p - 1) & 0xffff;
    if (mem((p - 3) & 0xffff) !== op) return null;
    p -= 3;
  }
  return null;
}

/** The instructions that made a frame's writes to the five colours, by the raster line of their first write. */
export function rasterSplits(writes: readonly RasterWrite[], mem: (a: Addr) => number): RasterSplit[] {
  const by = new Map<string, RasterSplit>();
  for (const w of writes) {
    const k = `${w.reg}:${w.at}`;
    let s = by.get(k);
    if (!s) by.set(k, s = { reg: w.reg, at: w.at, ins: w.ins, first: w.line, last: w.line, times: 0, values: [], imm: null, immByte: 0 });
    s.times++; s.first = Math.min(s.first, w.line); s.last = Math.max(s.last, w.line);
    if (!s.values.includes(w.value & 15)) s.values.push(w.value & 15);
  }
  for (const s of by.values()) {
    const imm = s.values.length === 1 ? immediateOf(s.at, s.values[0], mem) : null;
    if (imm != null) { s.imm = imm; s.immByte = mem(imm) & 0xff; }
  }
  return [...by.values()].sort((a, b) => a.first - b.first || a.reg - b.reg || a.at - b.at);
}

/** A frame's five colours by raster line: `start` as it began, `writes` in order (the registers 0-4), `first` the
 *  raster line of the screen's first pixel row, `mem` the memory the instructions are in. Null: no write at all. */
export function screenDocRaster(first: number, start: ArrayLike<number>, writes: readonly RasterWrite[], mem: (a: Addr) => number): ScreenDocRaster | null {
  if (!writes.length) return null;
  const ws = writes.map(w => ({ ...w, value: w.value & 15 }));
  return { first, start: Uint8Array.from(start, v => v & 15), writes: ws, splits: rasterSplits(ws, mem), driven: RASTER_REGS.map((_, r) => ws.some(w => w.reg === r)), lines: rasterLines(start, ws) };
}

/** One of the five colours (0-4, RASTER_REGS) on a raster line: as the program's writes had it there, or the
 *  document's own where the program does not write it during the frame. */
export function screenDocColourAt(d: ScreenDoc, reg: number, line: number): number {
  const R = d.raster;
  if (R && R.driven[reg] && line >= 0 && line < RASTER_LINES) return R.lines[line * 5 + reg];
  return reg === 0 ? d.border : reg === 1 ? d.background : d.bg[reg - 2];
}

/** A screen: cleared (spaces in the C64's light blue on blue), or with what `from` gives. */
export function screenDoc(from: Partial<ScreenDoc> = {}): ScreenDoc {
  const codes = new Uint8Array(CELLS).fill(0x20), colors = new Uint8Array(CELLS).fill(C64_TEXT);
  if (from.codes) codes.set(from.codes.subarray(0, CELLS));
  if (from.colors) for (let i = 0; i < Math.min(CELLS, from.colors.length); i++) colors[i] = from.colors[i] & 15;
  return {
    codes, colors, cells: Math.max(0, Math.min(CELLS, from.cells ?? CELLS)), colored: from.colored ?? true,
    border: (from.border ?? C64_BORDER) & 15, background: (from.background ?? C64_BACKGROUND) & 15,
    bg: from.bg ? [from.bg[0] & 15, from.bg[1] & 15, from.bg[2] & 15] : [1, 2, 3], mode: from.mode ?? 'text', lower: !!from.lower,
    font: from.font ? from.font.slice(0, 0x800) : null,
    raster: from.raster ? { ...from.raster, start: from.raster.start.slice(), writes: from.raster.writes.map(w => ({ ...w })), splits: from.raster.splits.map(s => ({ ...s, values: s.values.slice() })), driven: from.raster.driven.slice(), lines: from.raster.lines.slice() } : null,
  };
}

/** a copy of a screen that shares nothing with it */
export const copyScreenDoc = (d: ScreenDoc): ScreenDoc => screenDoc(d);

/** A screen a run showed (the C64's 40 × 25, or the top left of a larger one) as a document. */
export function screenDocOf(s: ScriptScreen): ScreenDoc {
  const d = screenDoc({ border: s.border, background: s.background, lower: s.lower, font: s.font ?? null });
  for (let r = 0; r < Math.min(ROWS, s.rows); r++) for (let c = 0; c < Math.min(COLS, s.cols); c++) {
    d.codes[r * COLS + c] = s.codes[r * s.cols + c]; d.colors[r * COLS + c] = s.colors[r * s.cols + c] & 15;
  }
  return d;
}

/* ---- drawn as the VIC draws it ---- */

/** A character of the screen into `out` (a colour a pixel, `stride` pixels a row) at `at`, as the screen's mode draws
 *  it: `glyphs` is the character set's 2 KB. */
function drawCell(d: ScreenDoc, glyphs: ArrayLike<number>, code: number, color: number, out: Uint8Array, at: number, stride: number, top = -1): void {
  const ecm = d.mode === 'ecm', mc = d.mode === 'mc' && (color & 8) !== 0;
  const g = (ecm ? code & 0x3f : code) * 8, sel = ecm ? code >> 6 : 0, R = top >= 0 ? d.raster : null;
  let b0 = d.background, b1 = d.bg[0], b2 = d.bg[1], b3 = d.bg[2];
  for (let y = 0; y < 8; y++) {
    const bits = glyphs[g + y] ?? 0, o = at + y * stride;
    // (the colours the program writes during the frame: as the raster line had them)
    if (R) { b0 = screenDocColourAt(d, 1, R.first + top + y); b1 = screenDocColourAt(d, 2, R.first + top + y); b2 = screenDocColourAt(d, 3, R.first + top + y); b3 = screenDocColourAt(d, 4, R.first + top + y); }
    const back = sel === 0 ? b0 : sel === 1 ? b1 : sel === 2 ? b2 : b3;
    if (mc) {
      for (let x = 0; x < 4; x++) {
        const p = (bits >> (6 - 2 * x)) & 3, c = p === 0 ? b0 : p === 1 ? b1 : p === 2 ? b2 : color & 7;
        out[o + 2 * x] = c; out[o + 2 * x + 1] = c;
      }
    } else for (let x = 0; x < 8; x++) out[o + x] = (bits >> (7 - x)) & 1 ? color & 15 : back;
  }
}

/** The screen's 320 × 200 pixels, a C64 colour each, drawn from the character set `glyphs` (2 KB: the document's own
 *  `font`, or the half of the character ROM its `lower` picks). A cell the document does not have is the background.
 *  A debugged C64's whose program writes the background colours during the frame (`raster`) has each pixel row in the
 *  colours its raster line had. */
export function screenDocPixels(d: ScreenDoc, glyphs: ArrayLike<number>, out: Uint8Array = new Uint8Array(320 * 200)): Uint8Array {
  const ink = d.colored ? -1 : C64_TEXT;
  for (let i = 0; i < CELLS; i++) {
    const at = Math.floor(i / COLS) * 8 * 320 + (i % COLS) * 8;
    if (i < d.cells) drawCell(d, glyphs, d.codes[i], ink < 0 ? d.colors[i] : ink, out, at, 320, Math.floor(i / COLS) * 8);
    else for (let y = 0; y < 8; y++) out.fill(d.background, at + y * 320, at + y * 320 + 8);
  }
  return out;
}

/** The character set's 256 characters, 16 a row (128 × 128 pixels), each drawn in `color` as the screen's mode draws
 *  it: what a character to draw with is picked from. */
export function screenDocChars(d: ScreenDoc, glyphs: ArrayLike<number>, color: number, out: Uint8Array = new Uint8Array(128 * 128)): Uint8Array {
  for (let c = 0; c < 256; c++) drawCell(d, glyphs, c, color, out, (c >> 4) * 8 * 128 + (c & 15) * 8, 128);
  return out;
}

/* ---- what is drawn ---- */

/** a cell and what it is given: a screen code, a colour, or both */
export interface ScreenDocCell { i: number; code?: number; color?: number }
/** a write a step made: a cell's screen code or colour, the border or the background, one of the three more
 *  backgrounds (`n` 0-2: $d022-$d024), or a byte of memory (the number an instruction stores in a colour) */
export type ScreenDocWrite = { what: 'code' | 'color'; i: number; value: number } | { what: 'border' | 'background'; value: number } | { what: 'bg'; n: number; value: number } | { what: 'mem'; addr: Addr; value: number };

/** the cell at a column and a row, or -1 outside the screen */
export const screenDocCell = (col: number, row: number): number => (col < 0 || col >= COLS || row < 0 || row >= ROWS ? -1 : row * COLS + col);

/** the cells of a line from one cell to another (Bresenham's) */
export function screenDocLine(a: number, b: number): number[] {
  let x = a % COLS, y = Math.floor(a / COLS);
  const x1 = b % COLS, y1 = Math.floor(b / COLS), dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
  const out: number[] = [];
  for (let err = dx + dy; ;) {
    out.push(y * COLS + x);
    if (x === x1 && y === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** the rectangle two cells are the corners of */
export interface ScreenDocRect { col: number; row: number; cols: number; rows: number }
export function screenDocRect(a: number, b: number): ScreenDocRect {
  const c0 = Math.min(a % COLS, b % COLS), c1 = Math.max(a % COLS, b % COLS), r0 = Math.min(Math.floor(a / COLS), Math.floor(b / COLS)), r1 = Math.max(Math.floor(a / COLS), Math.floor(b / COLS));
  return { col: c0, row: r0, cols: c1 - c0 + 1, rows: r1 - r0 + 1 };
}

/** the cells of a rectangle: all of them (`filled`), or its outline */
export function screenDocBox(r: ScreenDocRect, filled: boolean): number[] {
  const out: number[] = [];
  for (let y = r.row; y < r.row + r.rows; y++) for (let x = r.col; x < r.col + r.cols; x++) {
    if (filled || y === r.row || y === r.row + r.rows - 1 || x === r.col || x === r.col + r.cols - 1) out.push(y * COLS + x);
  }
  return out;
}

/** the cells a fill from `i` reaches: those next to each other (not diagonally) that are as that cell is, in screen
 *  code and (a screen with colours) in colour */
export function screenDocFlood(d: ScreenDoc, i: number): number[] {
  if (i < 0 || i >= d.cells) return [];
  const code = d.codes[i], color = d.colors[i], seen = new Uint8Array(CELLS), out: number[] = [], todo = [i];
  seen[i] = 1;
  while (todo.length) {
    const k = todo.pop()!, x = k % COLS;
    out.push(k);
    for (const n of [x > 0 ? k - 1 : -1, x < COLS - 1 ? k + 1 : -1, k - COLS, k + COLS]) {
      if (n < 0 || n >= d.cells || seen[n] || d.codes[n] !== code || (d.colored && d.colors[n] !== color)) continue;
      seen[n] = 1; todo.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}

/** a part of a screen cut out: its cells' screen codes and colours, a row after another */
export interface ScreenDocClip { cols: number; rows: number; codes: Uint8Array; colors: Uint8Array }
export function screenDocClip(d: ScreenDoc, r: ScreenDocRect): ScreenDocClip {
  const codes = new Uint8Array(r.cols * r.rows), colors = new Uint8Array(r.cols * r.rows);
  for (let y = 0; y < r.rows; y++) for (let x = 0; x < r.cols; x++) {
    const i = (r.row + y) * COLS + r.col + x;
    codes[y * r.cols + x] = d.codes[i]; colors[y * r.cols + x] = d.colors[i];
  }
  return { cols: r.cols, rows: r.rows, codes, colors };
}

/** A clip in one colour: each of its cells in the colour given, its characters as they are (a part cut out takes the
 *  pen's colour when that is changed). */
export function screenDocClipColoured(clip: ScreenDocClip, color: number): ScreenDocClip {
  return { cols: clip.cols, rows: clip.rows, codes: clip.codes, colors: new Uint8Array(clip.colors.length).fill(color & 15) };
}

/** A clip put on the screen, its top left corner at a column and a row (what goes past the screen's edges is left
 *  out): the cells it gives, their screen codes (`code`), their colours (`color`) or both. */
export function screenDocPaste(clip: ScreenDocClip, col: number, row: number, pen: { code: boolean; color: boolean } = { code: true, color: true }): ScreenDocCell[] {
  const out: ScreenDocCell[] = [];
  for (let y = 0; y < clip.rows; y++) for (let x = 0; x < clip.cols; x++) {
    const i = screenDocCell(col + x, row + y);
    if (i >= 0) out.push({ i, ...(pen.code ? { code: clip.codes[y * clip.cols + x] } : {}), ...(pen.color ? { color: clip.colors[y * clip.cols + x] } : {}) });
  }
  return out;
}

/** The screen code of a character typed at a PC's keyboard, as the C64's keyboard gives it: a letter typed without
 *  Shift is the letter (1-26: upper case in the upper case set, lower case in the lower case set), with Shift the
 *  shifted one ($41-$5a: a graphics character in the upper case set, the upper case letter in the lower case set);
 *  @ [ £ ] ↑ (or ^) and ← (or _) where the C64 has them, and the digits and punctuation. Null: the C64 has none. */
export function screenDocTyped(ch: string): number | null {
  if (ch.length !== 1) return null;
  const c = ch.charCodeAt(0);
  if (c >= 0x61 && c <= 0x7a) return c - 0x60;
  if (c >= 0x41 && c <= 0x5a) return c;
  if (c >= 0x20 && c <= 0x3f) return c;
  const at = '@[£]^_'.indexOf(ch);
  if (at >= 0) return [0, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f][at];
  return ch === '↑' ? 0x1e : ch === '←' ? 0x1f : ch === 'π' ? 0x5e : null;
}

/* ---- steps, taken back and made again ---- */

/** what a step changed, as it was before: the cells' screen codes and colours, the border, the background, the three
 *  more backgrounds, and the bytes of the numbers instructions store in a colour (by address) */
interface Step { cells: Map<number, number>; border: number | null; background: number | null; bg: (number | null)[]; imms: Map<Addr, number> }
const newStep = (): Step => ({ cells: new Map(), border: null, background: null, bg: [null, null, null], imms: new Map() });
const emptyStep = (s: Step): boolean => !s.cells.size && s.border == null && s.background == null && s.bg.every(v => v == null) && !s.imms.size;
const STEPS_MAX = 500;

/**
 * A screen being edited. What is drawn goes into it with put() (cells), setBorder() and setBackground(), each a step
 * of its own, or with begin() before and end() after, all of it one step (a stroke of the pen). undo() takes the last
 * step back and redo() makes it again. Each of them gives the writes it made (only what changed), for a machine the
 * screen is written into as it is drawn. `version` counts every change.
 */
export class ScreenDocEdit {
  readonly doc: ScreenDoc;
  version = 0;
  private undos: Step[] = [];
  private redos: Step[] = [];
  private open: Step | null = null;
  private held = false;

  constructor(doc: ScreenDoc) { this.doc = doc; }

  get canUndo(): boolean { return this.undos.length > 0; }
  get canRedo(): boolean { return this.redos.length > 0; }

  /** from here to end(): one step */
  begin(): void { this.end(); this.held = true; }
  end(): void { this.held = false; this.open = null; }

  private step(): Step {
    if (this.open) return this.open;
    const s = newStep();
    this.undos.push(s);
    if (this.undos.length > STEPS_MAX) this.undos.shift();
    this.redos = [];
    if (this.held) this.open = s;
    return s;
  }
  /** (a step that changed nothing is none) */
  private tidy(): void {
    const s = this.undos[this.undos.length - 1];
    if (s && emptyStep(s) && s !== this.open) this.undos.pop();
  }

  /** Cells given screen codes and colours: those the screen has, and a colour only on a screen with colours. */
  put(cells: readonly ScreenDocCell[]): ScreenDocWrite[] {
    const d = this.doc, out: ScreenDocWrite[] = [];
    let s: Step | null = null;
    for (const c of cells) {
      if (c.i < 0 || c.i >= d.cells) continue;
      const code = c.code == null ? d.codes[c.i] : c.code & 0xff, color = c.color == null || !d.colored ? d.colors[c.i] : c.color & 15;
      if (code === d.codes[c.i] && color === d.colors[c.i]) continue;
      s ??= this.step();
      if (!s.cells.has(c.i)) s.cells.set(c.i, d.codes[c.i] | (d.colors[c.i] << 8));
      if (code !== d.codes[c.i]) { d.codes[c.i] = code; out.push({ what: 'code', i: c.i, value: code }); }
      if (color !== d.colors[c.i]) { d.colors[c.i] = color; out.push({ what: 'color', i: c.i, value: color }); }
    }
    if (out.length) this.version++;
    return out;
  }

  setBorder(v: number): ScreenDocWrite[] {
    const d = this.doc, value = v & 15;
    if (value === d.border) return [];
    const s = this.step();
    s.border ??= d.border;
    d.border = value; this.version++;
    return [{ what: 'border', value }];
  }
  setBackground(v: number): ScreenDocWrite[] {
    const d = this.doc, value = v & 15;
    if (value === d.background) return [];
    const s = this.step();
    s.background ??= d.background;
    d.background = value; this.version++;
    return [{ what: 'background', value }];
  }
  /** one of the three more backgrounds (`n` 0-2: $d022-$d024) */
  setBg(n: number, v: number): ScreenDocWrite[] {
    const d = this.doc, value = v & 15;
    if (n < 0 || n > 2 || value === d.bg[n]) return [];
    const s = this.step();
    s.bg[n] ??= d.bg[n];
    d.bg[n] = value; this.version++;
    return [{ what: 'bg', n, value }];
  }
  /** the byte at `imm` (the number of a `lda #`) is `byte`: every instruction that stores it writes its colour, and
   *  the raster lines are as they will be drawn */
  private immIs(imm: Addr, byte: number): ScreenDocWrite[] {
    const R = this.doc.raster;
    if (!R) return [];
    for (const s of R.splits) {
      if (s.imm !== imm) continue;
      s.immByte = byte & 0xff; s.values = [byte & 15];
      for (const w of R.writes) if (w.reg === s.reg && w.at === s.at) w.value = byte & 15;
    }
    R.lines = rasterLines(R.start, R.writes);
    this.version++;
    return [{ what: 'mem', addr: imm, value: byte & 0xff }];
  }
  /** A colour the program writes during the frame given another value where the instruction (`raster.splits[k]`) stores
   *  a number of the code: the number is changed in memory (its low four bits), as a write for the machine. Nothing
   *  where the colour is not such a number (`imm` null). */
  setSplit(k: number, v: number): ScreenDocWrite[] {
    const s = this.doc.raster?.splits[k], value = v & 15;
    if (!s || s.imm == null || (s.immByte & 15) === value) return [];
    const st = this.step();
    if (!st.imms.has(s.imm)) st.imms.set(s.imm, s.immByte);
    return this.immIs(s.imm, (s.immByte & 0xf0) | value);
  }

  /** a step's old values put back: the writes made, and the step that puts back what they replaced */
  private swap(s: Step): { writes: ScreenDocWrite[]; back: Step } {
    const d = this.doc, writes: ScreenDocWrite[] = [], back = newStep();
    for (const [i, was] of s.cells) {
      const code = was & 0xff, color = was >> 8;
      back.cells.set(i, d.codes[i] | (d.colors[i] << 8));
      if (code !== d.codes[i]) { d.codes[i] = code; writes.push({ what: 'code', i, value: code }); }
      if (color !== d.colors[i]) { d.colors[i] = color; writes.push({ what: 'color', i, value: color }); }
    }
    if (s.border != null) { back.border = d.border; if (d.border !== s.border) { d.border = s.border; writes.push({ what: 'border', value: s.border }); } }
    if (s.background != null) { back.background = d.background; if (d.background !== s.background) { d.background = s.background; writes.push({ what: 'background', value: s.background }); } }
    for (let n = 0; n < 3; n++) { const was = s.bg[n]; if (was == null) continue; back.bg[n] = d.bg[n]; if (d.bg[n] !== was) { d.bg[n] = was; writes.push({ what: 'bg', n, value: was }); } }
    for (const [imm, was] of s.imms) {
      const now = d.raster?.splits.find(x => x.imm === imm)?.immByte;
      if (now == null) continue;
      back.imms.set(imm, now);
      if (now !== was) writes.push(...this.immIs(imm, was));
    }
    this.version++;
    return { writes, back };
  }
  /** the last step taken back (null: there is none) */
  undo(): ScreenDocWrite[] | null {
    this.end(); this.tidy();
    const s = this.undos.pop();
    if (!s) return null;
    const { writes, back } = this.swap(s);
    this.redos.push(back);
    return writes;
  }
  /** the step taken back last made again (null: there is none) */
  redo(): ScreenDocWrite[] | null {
    this.end();
    const s = this.redos.pop();
    if (!s) return null;
    const { writes, back } = this.swap(s);
    this.undos.push(back);
    return writes;
  }
}

/* ---- as bytes and as source ---- */

/** A screen from a file's bytes: 1000 screen codes; 2000, the screen codes and then the colours; either with a load
 *  address before it (a .prg); fewer than 1000, a screen of that many cells. Or why it is none. */
export function screenDocFromBytes(bytes: Uint8Array): { doc: ScreenDoc; what: string } | { problem: string } {
  if (!bytes.length) return { problem: 'The file is empty' };
  const prg = bytes.length === CELLS + 2 || bytes.length === 2 * CELLS + 2, b = prg ? bytes.subarray(2) : bytes;
  if (b.length > CELLS && b.length !== 2 * CELLS) return { problem: `${bytes.length} bytes is no screen: 1000 bytes are a screen's characters, 2000 its characters and then its colours (2 more with a load address before them)` };
  const both = b.length === 2 * CELLS, n = both ? CELLS : b.length;
  const doc = screenDoc({ codes: b.subarray(0, n), cells: n, colored: both, ...(both ? { colors: b.subarray(CELLS) } : {}) });
  return { doc, what: `${n} screen codes${both ? ' and their colours' : ''}${prg ? `, loaded at $${h4(bytes[0] | (bytes[1] << 8))}` : ''}` };
}

/** The screen's bytes: its screen codes, its colours, or the one after the other. */
export function screenDocBytes(d: ScreenDoc, what: 'codes' | 'colors' | 'both'): Uint8Array {
  const codes = d.codes.slice(0, d.cells), colors = d.colors.slice(0, d.cells);
  if (what === 'codes') return codes;
  if (what === 'colors') return colors;
  const out = new Uint8Array(2 * d.cells);
  out.set(codes); out.set(colors, d.cells);
  return out;
}

/** what a screen is called after the name of the charset it is drawn with (a picture of characters: gfx-pic.ts) */
export const SCREEN_DOC_SCREEN_NAME = '_screen';
/** the names a screen's parts have in a source, after the screen's own: its colours, its border and its background
 *  (the first is what a new screen is written with, the rest are read too) */
export const SCREEN_DOC_COLOR_NAMES: readonly string[] = ['_colors', '_colours', '_color', '_colour', '_col'];
export const SCREEN_DOC_BORDER_NAMES: readonly string[] = ['_border'];
export const SCREEN_DOC_BACKGROUND_NAMES: readonly string[] = ['_background', '_bg'];
/** the three more backgrounds ($d022-$d024), which multicolour text (the first two) and extended background use */
export const SCREEN_DOC_BG_NAMES: readonly string[] = ['_bg1', '_bg2', '_bg3'];

/**
 * A screen as source for its assembler: its screen codes at `name` and (a screen with colours, unless `colors` is
 * false) its colours at `name`_colors, each a block marked `@block screen` with a row of 40 a .byte line, and its
 * border and background as `name`_border and `name`_background (a .label in Kick Assembler, which code above it can
 * use; a constant in 64tass). `labelLine`: the line of the screen's label, from 0.
 */
export function screenDocSource(d: ScreenDoc, name: string, lang: ScriptLang, o: { colors?: boolean; consts?: boolean } = {}): { text: string; labelLine: number } {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//', IN = '        ';
  const out: string[] = [];
  const cmt = (line: string, t: string) => `${line.padEnd(Math.max(tass ? 40 : 48, line.length + 2))}${cm} ${t}`;
  const block = (label: string, bytes: Uint8Array, per: (v: number) => string) => {
    out.push(`${cm} @block screen`, tass ? label : `${label}:`);
    for (let i = 0; i < bytes.length; i += COLS) out.push(`${IN}.byte ${[...bytes.subarray(i, i + COLS)].map(per).join(', ')}${bytes.length > COLS ? `  ${cm} row ${i / COLS}` : ''}`);
    out.push(`${cm} @end`);
  };
  const withColors = d.colored && o.colors !== false, rows = Math.ceil(d.cells / COLS);
  out.push(`${cm} ${name}: a screen of ${d.cells === CELLS ? '40 × 25 characters' : `${d.cells} characters (${rows} row${rows === 1 ? '' : 's'})`}, its screen codes a row a line (the screen is at $0400 when the C64 starts)`);
  const labelLine = out.length + 1;
  block(name, d.codes.subarray(0, d.cells), v => `$${h2(v)}`);
  if (withColors) {
    out.push(`${cm} its colours, a row a line (colour RAM is at $d800)`);
    block(`${name}${SCREEN_DOC_COLOR_NAMES[0]}`, d.colors.subarray(0, d.cells), v => `$${h2(v & 15)}`);
  }
  if (o.consts !== false) {
    const def = (n: string, v: number, note: string) => out.push(cmt(tass ? `${n} = $${h2(v)}` : `.label ${n} = $${h2(v)}`, note));
    def(`${name}${SCREEN_DOC_BORDER_NAMES[0]}`, d.border, 'its border colour ($d020)');
    def(`${name}${SCREEN_DOC_BACKGROUND_NAMES[0]}`, d.background, 'its background colour ($d021)');
    // (the colours its mode adds: multicolour text's two, extended background's three)
    for (let n = 0; n < (d.mode === 'ecm' ? 3 : d.mode === 'mc' ? 2 : 0); n++)
      def(`${name}${SCREEN_DOC_BG_NAMES[n]}`, d.bg[n], `${d.mode === 'ecm' ? `the background of its screen codes $${h2(0x40 * (n + 1))}-$${h2(0x40 * (n + 1) + 0x3f)}` : `its multicolour ${n + 1}`} ($d02${n + 2})`);
  }
  return { text: `${out.join('\n')}\n`, labelLine };
}

/* ---- a screen of an Assembler project's source ---- */

/** a block of the sources marked `@block screen` that writes bytes: where its mark is, where its bytes are in the
 *  program and how many, and the label at its first byte */
export interface AsmScreenBlock { file: string; line: number; end: number; addr: Addr; len: number; label: string | null }

type Check = Pick<AsmCheck, 'asm' | 'files' | 'fileOf' | 'names'>;

/** The screen blocks of the sources that the program has bytes of, in the order of memory. */
export const asmScreenBlocks = (c: Check, marks: readonly AsmBlockMark[]): AsmScreenBlock[] => blocksOf(c, marks, 'screen');
function blocksOf(c: Check, marks: readonly AsmBlockMark[], kind: 'screen' | 'charset'): AsmScreenBlock[] {
  const out: AsmScreenBlock[] = [], { written, lines } = c.asm;
  const byAddr = new Map<number, string>();
  for (const [n, v] of c.names) if (!byAddr.has(v) || n.length < byAddr.get(v)!.length) byAddr.set(v, n);
  for (const m of marks) {
    if (m.kind !== kind) continue;
    const f = c.files.indexOf(m.file) + 1;
    if (!f) continue;
    const mine = (a: number) => written[a] && c.fileOf[a] === f && lines[a] > m.line && lines[a] < m.end;
    let at = -1;
    for (let a = 0; a < 0x10000; a++) if (mine(a)) { at = a; break; }
    if (at < 0) continue;
    let len = 0;
    while (at + len < 0x10000 && mine(at + len)) len++;
    out.push({ file: m.file, line: m.line, end: m.end, addr: at, len, label: byAddr.get(at) ?? null });
  }
  return out.sort((a, b) => a.addr - b.addr);
}

/** a screen of the sources: the block of its screen codes, the block of its colours (null: it has none), its border
 *  and background where the program has names for them, and the screen itself */
export interface AsmScreen {
  codes: AsmScreenBlock;
  colors: AsmScreenBlock | null;
  border: { name: string; value: number } | null;
  background: { name: string; value: number } | null;
  /** $d022-$d024 where the program has `name`_bg1, _bg2 and _bg3 */
  bg: ({ name: string; value: number } | null)[];
  doc: ScreenDoc;
}

const withEnd = (label: string, ends: readonly string[]): string | null => { for (const e of ends) if (label.toLowerCase().endsWith(e) && label.length > e.length) return label.slice(0, -e.length); return null; };

/**
 * The screen a line of a source is in: the block marked `@block screen` there is its screen codes, and the block
 * named after it (`name`_colors) its colours; on a line of the colours' block, the screen they are the colours of.
 * `name`_border and `name`_background, where the program has them, are its border and background, and `name`_bg1,
 * _bg2 and _bg3 the three more backgrounds: with all three the screen is one of extended background colour, with the
 * first two one of multicolour text (how it is drawn at first). A screen called `charset`_screen after a block marked
 * `@block charset` is drawn with that one's characters. Null: the line is in no screen block that writes bytes.
 */
export function asmScreenAt(c: Check, marks: readonly AsmBlockMark[], file: string, line: number): AsmScreen | null {
  const blocks = asmScreenBlocks(c, marks);
  let codes = blocks.find(b => b.file === file && line >= b.line && line <= b.end) ?? null;
  if (!codes) return null;
  const named = (n: string) => blocks.find(b => b.label != null && b.label.toLowerCase() === n.toLowerCase()) ?? null;
  // (the caret in the colours' block: the screen is the block it is named after)
  const base = codes.label ? withEnd(codes.label, SCREEN_DOC_COLOR_NAMES) : null, owner = base ? named(base) : null;
  if (owner) codes = owner;
  const label = codes.label;
  let colors: AsmScreenBlock | null = null;
  if (label) for (const e of SCREEN_DOC_COLOR_NAMES) { colors = named(label + e); if (colors) break; }
  const value = (ends: readonly string[]) => {
    if (label) for (const e of ends) for (const [n, v] of c.names) if (n.toLowerCase() === (label + e).toLowerCase() && v >= 0 && v <= 15) return { name: n, value: v };
    return null;
  };
  const border = value(SCREEN_DOC_BORDER_NAMES), background = value(SCREEN_DOC_BACKGROUND_NAMES), bg = SCREEN_DOC_BG_NAMES.map(e => value([e]));
  const cells = Math.min(CELLS, codes.len), mem = c.asm.mem;
  const of = label ? withEnd(label, [SCREEN_DOC_SCREEN_NAME])?.toLowerCase() : null, set = of ? blocksOf(c, marks, 'charset').find(b => b.label?.toLowerCase() === of) ?? null : null;
  let font: Uint8Array | null = null;
  if (set) { font = new Uint8Array(0x800); font.set(mem.subarray(set.addr, set.addr + Math.min(0x800, set.len))); }
  const doc = screenDoc({
    codes: mem.subarray(codes.addr, codes.addr + cells), cells, colored: !!colors, font,
    ...(colors ? { colors: mem.subarray(colors.addr, colors.addr + Math.min(cells, colors.len)) } : {}),
    ...(border ? { border: border.value } : {}), ...(background ? { background: background.value } : {}),
    bg: [bg[0]?.value ?? 1, bg[1]?.value ?? 2, bg[2]?.value ?? 3], mode: bg[0] && bg[1] ? (bg[2] ? 'ecm' : 'mc') : 'text',
  });
  return { codes, colors, border, background, bg, doc };
}

/** The bytes of the program that differ between a screen as it was read from the sources and as it is now: its screen
 *  codes and (where it has a colours' block) its colours, for asmWriteBytes. */
export function screenDocChanges(was: ScreenDoc, now: ScreenDoc, at: Pick<AsmScreen, 'codes' | 'colors'>): AsmByteChange[] {
  const out: AsmByteChange[] = [];
  for (let i = 0; i < Math.min(now.cells, at.codes.len); i++) if (now.codes[i] !== was.codes[i]) out.push({ addr: at.codes.addr + i, value: now.codes[i] });
  if (at.colors) for (let i = 0; i < Math.min(now.cells, at.colors.len); i++) if (now.colors[i] !== was.colors[i]) out.push({ addr: at.colors.addr + i, value: now.colors[i] });
  return out;
}

/**
 * A name's value changed where a source defines it with a number: `.label name = $0e`, `.const name = 14` or
 * `.var name = …` in Kick Assembler, `name = $0e` in 64tass; the new value is written as the old one was (hex or
 * decimal). The text with the line changed, or null: the source has no such line.
 */
export function asmConstEdit(text: string, name: string, value: number, lang: ScriptLang): { text: string; line: number } | null {
  const tass = langIs(lang) === '64tass', esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(tass ? `^(\\s*${esc}\\s*=\\s*)(\\$[0-9a-fA-F]+|\\d+)(?![\\w$])` : `^(\\s*\\.(?:label|const|var)\\s+${esc}\\s*=\\s*)(\\$[0-9a-fA-F]+|\\d+)(?![\\w$])`);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const was = m[2], to = was.startsWith('$') ? `$${value.toString(16).padStart(Math.max(2, was.length - 1), '0')}` : String(value);
    lines[i] = m[1] + to + lines[i].slice(m[0].length);
    return { text: lines.join('\n'), line: i + 1 };
  }
  return null;
}

/* ---- the screen of a machine that is debugged ---- */

/** a machine a debugger stands in: a whole C64, or a run in memory with its screen */
export type ScreenMachine = AsmC64 | { readonly screen: TextScreen };

/** a debugged machine's screen: the document, where its screen codes and its colours are in the machine's memory, and
 *  what the VIC shows other than text (a bitmap: the screen's bytes are then its colours). The document's `raster`
 *  has the colours the program writes during the frame. */
export interface MachineScreen { doc: ScreenDoc; codesAt: Addr; colorsAt: Addr; bitmap: boolean }

/** The text screen of a machine as it stands: a whole C64's as its VIC has it (the screen matrix where $d018 and CIA
 *  2 put it, colour RAM, the colours of $d020-$d024, the mode of $d011 and $d016, its character set); a run in
 *  memory's screen (the top left 40 × 25 of a larger one). */
export function machineScreen(m: ScreenMachine): MachineScreen {
  if (m instanceof AsmC64) {
    const c = m.m, regs = c.vic.regs, s = c64TextScreen(c, true), doc = screenDocOf(s);
    doc.mode = regs[0x11] & 0x40 ? 'ecm' : regs[0x16] & 0x10 ? 'mc' : 'text';
    doc.bg = [regs[0x22] & 15, regs[0x23] & 15, regs[0x24] & 15];
    // (the colours the program writes during the frame: by raster line, as the last frame drawn whole had them)
    const vc = m.vicColours(), ram = c.ram;
    if (vc) doc.raster = screenDocRaster(48 + (regs[0x11] & 7), vc.start, vc.writes.map(w => ({ line: w.line, cycle: w.cycle, reg: w.reg - 0x20, value: w.value, at: w.at, ins: w.ins })), a => ram[a & 0xffff]);
    return { doc, codesAt: vicMatrix(c), colorsAt: 0xd800, bitmap: (regs[0x11] & 0x20) !== 0 };
  }
  return { doc: screenDocOf(m.screen.state()), codesAt: 0x0400, colorsAt: 0xd800, bitmap: false };
}

/** Writes of the screen editor made in a machine: a whole C64's screen matrix in its RAM, its colour RAM and the
 *  VIC's border and backgrounds whatever is banked in at $d000 (AsmC64.pokeRam, pokeIo), the number an instruction
 *  stores in a colour in its RAM; a run in memory's screen (which has the border and the background only). */
export function machineScreenWrite(m: ScreenMachine, writes: readonly ScreenDocWrite[]): void {
  if (m instanceof AsmC64) {
    const at = vicMatrix(m.m);
    for (const w of writes) {
      if (w.what === 'code') m.pokeRam((at + w.i) & 0xffff, w.value);
      else if (w.what === 'color') m.pokeIo(0xd800 + w.i, w.value);
      else if (w.what === 'bg') m.pokeIo(0xd022 + w.n, w.value);
      else if (w.what === 'mem') m.pokeRam(w.addr, w.value);
      else m.pokeIo(w.what === 'border' ? 0xd020 : 0xd021, w.value);
    }
    return;
  }
  const s = m.screen;
  for (const w of writes) {
    if (!('i' in w)) { if (w.what === 'border') s.border = w.value; else if (w.what === 'background') s.background = w.value; }
    else {
      const col = w.i % COLS, row = Math.floor(w.i / COLS);
      if (col >= s.cols || row >= s.rows) continue;
      const k = row * s.cols + col;
      if (w.what === 'code') s.poke(col, row, w.value, s.colors[k]); else s.poke(col, row, s.codes[k], w.value);
    }
  }
}
