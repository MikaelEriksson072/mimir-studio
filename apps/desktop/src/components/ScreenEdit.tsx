/* The C64 screen editor (spec 10.9): a text screen of 40 × 25 characters drawn in with the mouse and typed in with the
 * keyboard, over the window until it is closed. A character and a colour are picked beside the screen (the character
 * set's 256 characters, the C64's 16 colours) and drawn with a pen, a line, a box or a fill; text is typed where the
 * caret is, as the C64's keyboard gives it; a part of the screen is selected, copied, cut and pasted (the clip is kept
 * between screens, so a part of a debugged C64's screen goes into a source's; a part cut out takes the pen's colour
 * when that is changed, to be pasted in it). Every step is taken back with Ctrl+Z.
 * It is the same editor in two places:
 *  - debugging (the re-assembler's debugger and an Assembler project's, stopped): the screen is the machine's, read
 *    where the VIC has it, and what is drawn is written into the machine as it is drawn (`live`);
 *  - an Assembler project: the screen is a block of the source marked `@block screen` (and the block of its colours),
 *    and Apply writes what changed into the lines that write the bytes (`apply`); or a new screen, put in the source
 *    where the caret is under a label (`insert`).
 * Either saves the screen as a file (source, its bytes, an image) and copies it as source. Core's screen-doc.ts has
 * the document and what is done to it.
 * The colours: the pen's, the border and the background, and with multicolour text or extended background the two or
 * three more ($D022-$D024). A debugged C64 whose program writes $D020-$D024 during the frame (raster bars, a split
 * screen) is drawn with each raster line in the colours the last frame had there, and the writes are listed (Raster
 * colours): one whose value is a number of the code (lda # before the sta) gets another colour, written into that
 * number in the machine's memory. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { asmLabel, copyScreenDoc, h2, h4, RASTER_REG_TEXT, screenDocColourAt, screenDocBox, screenDocBytes, screenDocChars, screenDocClip, screenDocClipColoured, ScreenDocEdit, screenDocFlood, screenDocFromBytes, screenDocLine, screenDocPaste, screenDocPixels, screenDocRect, screenDocSource, screenDocTyped, screenRowText, SCREEN_DOC_CELLS, SCREEN_DOC_COLOR_NAMES, SCREEN_DOC_MODES, SCREEN_DOC_MODE_TEXT, type Addr, type ScreenDoc, type ScreenDocCell, type ScreenDocClip, type ScreenDocMode, type ScreenDocRect, type ScreenDocWrite, type ScriptLang } from '@mimir/core';
import { charRom } from '../lib/charrom';
import { pngOf } from '../lib/gfxmodes';
import { builtinFont } from '../lib/gfxview';
import { Icon, type IconName } from '../lib/icons';
import { C64, C64_NAMES, hexRgb } from '../lib/palette';
import type { ToastKind } from '../lib/types';
import { cx, errorText } from '../lib/util';
import { builtinLower } from './C64Screen';

const COLS = 40, ROWS = 25;
/** the border drawn round the characters, in C64 pixels: as wide where there is room, and no narrower than the least
 *  (a larger picture with a narrow border is easier to draw in than a smaller one with a wide) */
const EDGE = 12, EDGE_LEAST = 5;

export type ScreenTool = 'draw' | 'line' | 'box' | 'fill' | 'type' | 'select';
const TOOLS: { id: ScreenTool; label: string; key: string; icon: IconName; title: string }[] = [
  { id: 'draw', label: 'Draw', key: 'D', icon: 'pencil', title: 'Draw (D): the character and the colour picked into each cell the pointer is dragged over' },
  { id: 'line', label: 'Line', key: 'L', icon: 'minus', title: 'Line (L): drag from a cell to another, a line of the character and the colour picked between them' },
  { id: 'box', label: 'Box', key: 'B', icon: 'grid', title: 'Box (B): drag from a corner to the opposite one; its outline, or all of it with Filled on' },
  { id: 'fill', label: 'Fill', key: 'F', icon: 'blocks', title: 'Fill (F): the cell clicked and every cell next to it that is as it is (the same character and colour) get the character and the colour picked' },
  { id: 'type', label: 'Type', key: 'T', icon: 'text', title: 'Type (T): click a cell and type, as on the C64: a letter is the letter, with Shift the shifted character (a graphics character in the upper case set); the arrow keys move the caret, Backspace takes the character before it away, Return goes to the next row. Esc leaves typing' },
  { id: 'select', label: 'Select', key: 'S', icon: 'target', title: 'Select (S): drag over a part of the screen; Ctrl+C copies it, Ctrl+X cuts it (a colour then picked for the pen colours what was cut), Del clears it, Ctrl+V pastes what was copied where the pointer is (a click puts it down, Esc lets it go)' },
];

/** a screen to take in place of the one edited (the C64 screen as the last run left it) */
export interface ScreenTake { id: string; label: string; title: string; get: () => ScreenDoc | null }

export interface ScreenEditProps {
  /** what is edited, in words, after the window's name: "the C64's screen, live", "title_screen in main.asm" */
  what: string;
  /** the screen as it is when the editor opens */
  doc: ScreenDoc;
  /** where its screen codes and its colours are in memory (null: nowhere yet), said for the cell under the pointer */
  codesAt?: Addr | null;
  colorsAt?: Addr | null;
  /** a line under the head: what there is to know of this screen */
  note?: string | null;
  /** debugging: the screen is a machine's, and each step's writes are made in it as it is drawn */
  live?: ((writes: ScreenDocWrite[]) => void) | null;
  /** an Assembler project's screen block: Apply writes what changed since it was read (or applied last) into the
   *  source; true: written */
  apply?: ((was: ScreenDoc, now: ScreenDoc) => Promise<boolean>) | null;
  /** an Assembler project's new screen: put in the source `where` says, under a name no name of `names` is; true:
   *  put in (the editor is closed by its host then) */
  insert?: { name: string; names: ReadonlySet<string>; where: string; run: (doc: ScreenDoc, name: string) => Promise<boolean> } | null;
  takes?: ScreenTake[];
  /** debugging: where an address of the program is in its sources, in words ("main.asm line 12"; null: nowhere) */
  lineOf?: ((a: Addr) => string | null) | null;
  /** the assembler the source it copies and saves is written for */
  lang: ScriptLang;
  toast: (msg: string, kind: ToastKind) => void;
  onClose: () => void;
}

/** a part of a screen copied or cut out; `cut`: cut out (Ctrl+X), and then it takes the pen's colour when that is
 *  changed; `told`: that was said in a toast */
type Clip = ScreenDocClip & { cut?: boolean; told?: boolean };
/** the part of a screen copied last: kept between the screens edited */
let CLIP: Clip | null = null;
/** the pen as it was last, for the next screen edited in this session */
const PEN = { code: 0xa0, color: 1, chars: true, colors: true, filled: false, grid: true };

const PAL = C64.map(hexRgb);
/** a picture of C64 colours (a colour a pixel) drawn on a canvas, a pixel a pixel */
function paint(cv: HTMLCanvasElement | null, pixels: Uint8Array, w: number, h: number): void {
  const ctx = cv?.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h), px = img.data;
  for (let i = 0; i < w * h; i++) { const [r, g, b] = PAL[pixels[i] & 15], o = i * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255; }
  ctx.putImageData(img, 0, 0);
}
const colourName = (c: number) => `${c} ${C64_NAMES[c & 15]}`;
const fileStamp = (d: Date): string => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const sameDoc = (a: ScreenDoc, b: ScreenDoc): boolean => a.border === b.border && a.background === b.background && a.bg.every((v, n) => v === b.bg[n]) && a.codes.every((v, i) => v === b.codes[i]) && a.colors.every((v, i) => v === b.colors[i]);

export function ScreenEditWindow({ what, doc, codesAt = null, colorsAt = null, note = null, live = null, apply = null, insert = null, takes = [], lineOf = null, lang, toast, onClose }: ScreenEditProps) {
  const edit = useRef<ScreenDocEdit>(null as unknown as ScreenDocEdit);
  if (!edit.current) edit.current = new ScreenDocEdit(copyScreenDoc(doc));
  const e = edit.current, d = e.doc;
  /** the screen as the source has it (as it was read, or applied last) */
  const base = useRef(copyScreenDoc(doc));
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [tool, setTool] = useState<ScreenTool>('draw');
  const [pen, setPenState] = useState({ ...PEN });
  const setPen = (p: Partial<typeof PEN>) => setPenState(o => { const n = { ...o, ...p }; Object.assign(PEN, n); return n; });
  /** what a colour clicked sets: the pen, the border, the background, one of the three more backgrounds (bg0-bg2), or
   *  a write of the program's during the frame (split<n>: raster.splits[n]) */
  const [target, setTarget] = useState('pen');
  const [rvs, setRvs] = useState(false);
  const [lower, setLower] = useState(d.lower);
  const [mode, setMode] = useState<ScreenDocMode>(d.mode);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [sel, setSel] = useState<ScreenDocRect | null>(null);
  const [floating, setFloating] = useState<Clip | null>(null);
  const [caret, setCaret] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState(insert?.name ?? '');
  d.lower = lower; d.mode = mode;

  const [rom, setRom] = useState<Uint8Array | null>(null);
  useEffect(() => { let on = true; void charRom().then(r => { if (on && r?.found) setRom(r.bytes); }); return () => { on = false; }; }, []);
  const glyphs = useMemo(() => d.font ?? (rom ? rom.subarray(lower ? 0x800 : 0, lower ? 0x1000 : 0x800) : lower ? builtinLower() : builtinFont()), [d.font, rom, lower]);

  /* ---- what is drawn ---- */
  /** a step's writes made in the machine (debugging), and the screen drawn again */
  const wrote = (w: ScreenDocWrite[] | null) => { if (w?.length) live?.(w); redraw(); };
  /** the cells given what the pen has: its character, its colour, or both */
  const inked = (cells: readonly number[], code = pen.code): ScreenDocCell[] => cells.map(i => ({ i, ...(pen.chars ? { code } : {}), ...(pen.colors ? { color: pen.color } : {}) }));
  const put = (cells: ScreenDocCell[]) => wrote(e.put(cells));
  const undo = () => { const w = e.undo(); if (w) wrote(w); };
  const redo = () => { const w = e.redo(); if (w) wrote(w); };
  /** another screen in this one's place, one step */
  const replace = (n: ScreenDoc, said: string) => {
    e.begin();
    const w = e.put(Array.from({ length: Math.min(d.cells, n.cells) }, (_, i) => ({ i, code: n.codes[i], ...(n.colored ? { color: n.colors[i] } : {}) })));
    if (n.colored) w.push(...e.setBorder(n.border), ...e.setBackground(n.background));
    e.end();
    wrote(w);
    toast(said, 'ok');
  };
  const dirty = !sameDoc(base.current, d);

  /* ---- the picture ---- */
  const preview = useMemo((): ScreenDocCell[] | null => {
    if (drag && tool === 'line') return inked(screenDocLine(drag.from, drag.to));
    if (drag && tool === 'box') return inked(screenDocBox(screenDocRect(drag.from, drag.to), pen.filled));
    if (floating && hover != null) return screenDocPaste(floating, hover % COLS, Math.floor(hover / COLS), { code: pen.chars, color: pen.colors });
    return null;
  }, [drag, tool, floating, hover, pen]); // eslint-disable-line react-hooks/exhaustive-deps
  const cv = useRef<HTMLCanvasElement>(null), pal = useRef<HTMLCanvasElement>(null), one = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    let shown = d;
    if (preview) {
      shown = copyScreenDoc(d);
      for (const c of preview) if (c.i < shown.cells) { if (c.code != null) shown.codes[c.i] = c.code; if (c.color != null && shown.colored) shown.colors[c.i] = c.color; }
    }
    paint(cv.current, screenDocPixels(shown, glyphs), 320, 200);
  }, [e.version, preview, glyphs, mode, d.background, d.bg]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { paint(pal.current, screenDocChars(d, glyphs, d.colored ? pen.color : 14), 128, 128); }, [glyphs, pen.color, mode, d.background, d.colored]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const all = screenDocChars(d, glyphs, d.colored ? pen.color : 14), px = new Uint8Array(64), at = (pen.code >> 4) * 8 * 128 + (pen.code & 15) * 8;
    for (let y = 0; y < 8; y++) px.set(all.subarray(at + y * 128, at + y * 128 + 8), y * 8);
    paint(one.current, px, 8, 8);
  }, [glyphs, pen.color, pen.code, mode, d.background, d.colored]); // eslint-disable-line react-hooks/exhaustive-deps

  // the room the picture has: a C64 pixel is as many whole pixels as fit
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(2);
  /** the border's width in the window's pixels */
  const [edge, setEdge] = useState(EDGE * 2);
  useEffect(() => {
    if (!stage) return;
    const fit = () => {
      const w = stage.clientWidth - 8, h = stage.clientHeight - 8;
      const s = Math.max(1, Math.min(6, Math.floor(Math.min(w / (320 + 2 * EDGE_LEAST), h / (200 + 2 * EDGE_LEAST)))));
      setScale(s);
      setEdge(Math.max(EDGE_LEAST, Math.min(EDGE * s, Math.floor((w - 320 * s) / 2), Math.floor((h - 200 * s) / 2))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [stage]);

  /* ---- the pointer ---- */
  const pic = useRef<HTMLDivElement>(null);
  const cellAt = (ev: { clientX: number; clientY: number }, clamp = false): number | null => {
    const r = pic.current?.getBoundingClientRect();
    if (!r) return null;
    let col = Math.floor((ev.clientX - r.left) / (8 * scale)), row = Math.floor((ev.clientY - r.top) / (8 * scale));
    if (clamp) { col = Math.max(0, Math.min(COLS - 1, col)); row = Math.max(0, Math.min(ROWS - 1, row)); }
    return col < 0 || col >= COLS || row < 0 || row >= ROWS ? null : row * COLS + col;
  };
  /** the cell the stroke was at last (a pen dragged fast leaves no gaps) */
  const last = useRef<number | null>(null);
  const pick = (i: number) => { if (i >= d.cells) return; setPen({ code: d.codes[i] }); if (d.colored) penColour(d.colors[i]); };
  const down = (ev: React.PointerEvent) => {
    const i = cellAt(ev);
    if (i == null) return;
    ev.preventDefault();
    // (the keys are the screen's from here: a button or a box clicked before does not take Space or Return)
    root.current?.focus();
    // (the right button, or Alt: the character and the colour of the cell picked)
    if (ev.button === 2 || ev.altKey) { pick(i); return; }
    if (ev.button !== 0) return;
    if (floating) { put(screenDocPaste(floating, i % COLS, Math.floor(i / COLS), { code: pen.chars, color: pen.colors })); setSel({ col: i % COLS, row: Math.floor(i / COLS), cols: Math.min(floating.cols, COLS - (i % COLS)), rows: Math.min(floating.rows, ROWS - Math.floor(i / COLS)) }); return; }
    if (tool === 'fill') { put(inked(screenDocFlood(d, i))); return; }
    if (tool === 'type') { setCaret(Math.min(i, d.cells - 1)); return; }
    pic.current?.setPointerCapture(ev.pointerId);
    if (tool === 'draw') { e.begin(); last.current = i; put(inked([i])); return; }
    if (tool === 'select') setSel(null);
    setDrag({ from: i, to: i });
  };
  const move = (ev: React.PointerEvent) => {
    const held = last.current != null || !!drag, i = cellAt(ev, held);
    setHover(i);
    if (i == null) return;
    if (last.current != null && i !== last.current) { put(inked(screenDocLine(last.current, i))); last.current = i; }
    if (drag && drag.to !== i) setDrag({ from: drag.from, to: i });
  };
  const up = () => {
    if (last.current != null) { last.current = null; e.end(); redraw(); }
    if (!drag) return;
    const r = screenDocRect(drag.from, drag.to);
    if (tool === 'line') put(inked(screenDocLine(drag.from, drag.to)));
    else if (tool === 'box') put(inked(screenDocBox(r, pen.filled)));
    else if (tool === 'select') setSel(r);
    setDrag(null);
  };

  /* ---- the clip ---- */
  const copySel = (cut: boolean) => {
    if (!sel) { toast('Select a part of the screen first (Select, then drag over it)', 'warn'); return; }
    CLIP = { ...screenDocClip(d, sel), ...(cut ? { cut } : {}) };
    if (cut) put(screenDocBox(sel, true).map(i => ({ i, code: 0x20 })));
    toast(`${cut ? 'Cut' : 'Copied'} ${sel.cols} × ${sel.rows} characters: Ctrl+V pastes them, in this screen or another${cut ? ' (a colour picked for the pen colours them)' : ''}`, 'ok');
  };
  /** the pen's colour changed: a part cut out takes it too, the one held at the pointer and the one Ctrl+V pastes */
  const penColour = (c: number) => {
    setPen({ color: c });
    const was = CLIP;
    if (was?.cut && was.colors.some(v => v !== c)) CLIP = { ...screenDocClipColoured(was, c), cut: true, told: was.told };
    if (floating?.cut) { setFloating(floating === was ? CLIP : { ...screenDocClipColoured(floating, c), cut: true }); return; }
    if (CLIP && CLIP !== was && !CLIP.told && pen.colors) { CLIP.told = true; toast(`The ${CLIP.cols} × ${CLIP.rows} characters cut out are ${colourName(c)} now, as the pen: Ctrl+V pastes them so`, 'info'); }
  };
  const paste = () => {
    if (!CLIP) { toast('Nothing is copied yet: select a part of a screen and press Ctrl+C', 'warn'); return; }
    setTool('select'); setSel(null); setFloating(CLIP);
  };
  const clearSel = () => { if (sel) put(screenDocBox(sel, true).map(i => ({ i, code: 0x20 }))); };

  /* ---- the files ---- */
  const kr = window.kr;
  const sourceName = () => (insert ? asmLabel(name.trim() || 'screen', 'screen') : 'screen');
  const save = async (as: 'asm' | 'codes' | 'colors' | 'both' | 'png') => {
    setMenu(false);
    const stem = `screen_${fileStamp(new Date())}`;
    let bytes: Uint8Array, file: string;
    try {
      if (as === 'asm') { bytes = new TextEncoder().encode(screenDocSource(d, sourceName(), lang).text); file = `${stem}.asm`; }
      else if (as === 'png') {
        const px = screenDocPixels(d, glyphs), rgba = new Uint8ClampedArray(320 * 200 * 4);
        for (let i = 0; i < px.length; i++) { const [r, g, b] = PAL[px[i] & 15]; rgba.set([r, g, b, 255], i * 4); }
        bytes = await pngOf({ width: 320, height: 200, rgba }); file = `${stem}.png`;
      }
      else { bytes = screenDocBytes(d, as); file = `${stem}${as === 'colors' ? '_colors' : ''}.bin`; }
    } catch (err) { toast(`The file was not made: ${errorText(err)}`, 'err'); return; }
    if (!kr) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes.slice()])); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); return; }
    try { const r = await kr.saveFile({ name: file, bytes, title: 'Save the screen' }); if (r) toast(`Saved ${r.path} (${bytes.length} bytes)`, 'ok'); } catch (err) { toast(`Save failed: ${errorText(err)}`, 'err'); }
  };
  const open = async () => {
    setMenu(false);
    if (!kr) return;
    try {
      const r = await kr.pickFiles({ title: 'Open a screen', filters: [{ name: 'Screens (1000 or 2000 bytes)', extensions: ['bin', 'prg', 'scr', 'seq'] }] });
      const f = r?.files[0];
      if (!f) return;
      const s = screenDocFromBytes(f.bytes);
      if ('problem' in s) { toast(`${f.name}: ${s.problem}`, 'warn'); return; }
      replace(s.doc, `${f.name}: ${s.what}. Ctrl+Z takes it back`);
    } catch (err) { toast(`The file was not read: ${errorText(err)}`, 'err'); }
  };
  const copySource = () => void navigator.clipboard.writeText(screenDocSource(d, sourceName(), lang).text).then(() => toast('Copied the screen as source', 'ok'), err => toast(`Not copied: ${errorText(err)}`, 'err'));

  /* ---- written to the source, and closed ---- */
  const nameBad = !insert ? null : !name.trim() ? 'Give the screen a name: its label in the source'
    : asmLabel(name.trim()) !== name.trim() ? `A label is letters, digits and _ (as ${asmLabel(name.trim(), 'screen')})`
    : [name.trim(), `${name.trim()}${SCREEN_DOC_COLOR_NAMES[0]}`, `${name.trim()}_border`, `${name.trim()}_background`].find(n => insert.names.has(n)) ? `The program has the name ${[name.trim(), `${name.trim()}${SCREEN_DOC_COLOR_NAMES[0]}`, `${name.trim()}_border`, `${name.trim()}_background`].find(n => insert.names.has(n))} already` : null;
  const commit = async (): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      if (apply) { if (!dirty) return true; const ok = await apply(base.current, d); if (ok) { base.current = copyScreenDoc(d); redraw(); } return ok; }
      if (insert) { if (nameBad) { toast(nameBad, 'warn'); return false; } return await insert.run(d, name.trim()); }
      return true;
    } catch (err) { toast(`Not written: ${errorText(err)}`, 'err'); return false; }
    finally { setBusy(false); }
  };
  const close = () => { if ((apply || insert) && dirty) setAsking(true); else onClose(); };

  /* ---- the keys: all of them are the editor's while it is open ---- */
  const keys = useRef<(ev: KeyboardEvent) => void>(() => {});
  keys.current = ev => {
    const t = ev.target as HTMLElement | null, field = !!t?.closest?.('input[type="text"], select');
    const ctrl = ev.ctrlKey || ev.metaKey, k = ev.key;
    const done = () => { ev.preventDefault(); };
    if (k === 'Escape') {
      done();
      if (field) { t?.blur(); return; }
      if (menu) setMenu(false); else if (asking) setAsking(false); else if (floating) setFloating(null); else if (drag) { setDrag(null); last.current = null; e.end(); }
      else if (tool === 'type') setTool('draw'); else if (sel) setSel(null); else close();
      return;
    }
    if (field || asking) return;
    if (ctrl && !ev.altKey) {
      const c = k.toLowerCase();
      if (c === 'z') { done(); if (ev.shiftKey) redo(); else undo(); }
      else if (c === 'y') { done(); redo(); }
      else if (c === 'c') { done(); copySel(false); }
      else if (c === 'x') { done(); copySel(true); }
      else if (c === 'v') { done(); paste(); }
      else if (c === 'a') { done(); setTool('select'); setFloating(null); setSel({ col: 0, row: 0, cols: COLS, rows: Math.max(1, Math.ceil(d.cells / COLS)) }); }
      else if (c === 's') { done(); if (apply || insert) void commit(); }
      return;
    }
    if (ev.altKey) return;
    if (tool === 'type' && !floating) {
      const to = (i: number) => setCaret(Math.max(0, Math.min(d.cells - 1, i)));
      if (k === 'ArrowLeft') { done(); to(caret - 1); }
      else if (k === 'ArrowRight') { done(); to(caret + 1); }
      else if (k === 'ArrowUp') { done(); if (caret >= COLS) to(caret - COLS); }
      else if (k === 'ArrowDown') { done(); if (caret + COLS < d.cells) to(caret + COLS); }
      else if (k === 'Home') { done(); to(caret % COLS ? caret - (caret % COLS) : 0); }
      else if (k === 'End') { done(); to(caret - (caret % COLS) + COLS - 1); }
      else if (k === 'Enter') { done(); to(caret - (caret % COLS) + COLS); }
      else if (k === 'Backspace') { done(); if (caret > 0) { put([{ i: caret - 1, code: 0x20 }]); to(caret - 1); } }
      else if (k === 'Delete') { done(); put([{ i: caret, code: 0x20 }]); }
      else if (k.length === 1) {
        done();
        const code = screenDocTyped(k);
        if (code == null) return;
        put([{ i: caret, code: code | (rvs ? 0x80 : 0), ...(pen.colors ? { color: pen.color } : {}) }]);
        to(caret + 1);
      }
      return;
    }
    if (k === 'Delete' || k === 'Backspace') { done(); clearSel(); return; }
    const tl = TOOLS.find(x => x.key === k.toUpperCase());
    if (tl) { done(); setTool(tl.id); setFloating(null); return; }
    if (k.toLowerCase() === 'g') { done(); setPen({ grid: !pen.grid }); }
    else if (k.toLowerCase() === 'r') { done(); setRvs(v => !v); }
  };
  useEffect(() => {
    // (in the capture phase, and no further: the window's own keys, the debugger's among them, do nothing meanwhile)
    const f = (ev: KeyboardEvent) => { ev.stopPropagation(); keys.current(ev); };
    const quiet = (ev: KeyboardEvent) => ev.stopPropagation();
    window.addEventListener('keydown', f, true); window.addEventListener('keyup', quiet, true);
    return () => { window.removeEventListener('keydown', f, true); window.removeEventListener('keyup', quiet, true); };
  }, []);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);

  /* ---- what is said ---- */
  const at = hover ?? (tool === 'type' ? caret : null);
  // Where the cell is on the C64's screen: debugging, where the VIC reads it now (codesAt is its matrix, colorsAt
  // $D800); a screen in the source or a new one, the screen as a C64 has it after a reset ($0400). Colour RAM is
  // always at $D800. A block's own bytes in the program are said after them, where they are not those.
  const scrAt = live && codesAt != null ? codesAt : 0x0400, ramAt = live && colorsAt != null ? colorsAt : 0xd800;
  const inSource = !live && codesAt != null && codesAt !== scrAt;
  const srcText = (n: number) => inSource && codesAt != null
    ? `in the program $${h4((codesAt + n) & 0xffff)}${colorsAt != null ? `, colour $${h4((colorsAt + n) & 0xffff)}` : ''}` : null;
  const cellText = at == null ? 'Point at a cell' : at >= d.cells ? `Column ${at % COLS}, row ${Math.floor(at / COLS)}: not a part of this screen (it has ${d.cells} characters)`
    : [`Column ${at % COLS}, row ${Math.floor(at / COLS)}`, `cell ${at}`, `screen $${h4((scrAt + at) & 0xffff)}`, `colour RAM $${h4((ramAt + at) & 0xffff)}`,
      `screen code $${h2(d.codes[at])}`, d.colored ? `colour ${colourName(d.colors[at])}` : 'no colours', ...[srcText(at)].filter(Boolean),
      ...(d.raster ? [`raster lines ${d.raster.first + Math.floor(at / COLS) * 8}-${d.raster.first + Math.floor(at / COLS) * 8 + 7}`] : [])].join(' · ');
  const cellTip = live
    ? `Screen: where the VIC reads the cell's screen code now, $${h4(scrAt)} + the cell ($D018 and the bank in $DD00 put the screen there). Colour RAM: the cell's colour, $${h4(ramAt)} + the cell.`
    : `Screen: where the cell is on the C64's screen as it is after a reset, $0400 + the cell (a program that moves the screen with $D018 and $DD00 has it elsewhere). Colour RAM: the cell's colour, $D800 + the cell, wherever the screen is.${inSource ? ` In the program: where the block's own bytes are, $${h4(codesAt!)} + the cell${colorsAt != null ? `, its colours $${h4(colorsAt)} + the cell` : ''}.` : ''}`;
  const lines = Array.from({ length: Math.ceil(d.cells / COLS) }, (_, r) => { const codes = d.codes.subarray(r * COLS, Math.min(d.cells, r * COLS + COLS)); return screenRowText({ codes, colors: codes, part: 0 }, lower); });
  const box = (r: ScreenDocRect) => ({ left: r.col * 8 * scale, top: r.row * 8 * scale, width: r.cols * 8 * scale, height: r.rows * 8 * scale });
  const cellBox = (i: number) => box({ col: i % COLS, row: Math.floor(i / COLS), cols: 1, rows: 1 });
  const shownSel = drag && tool === 'select' ? screenDocRect(drag.from, drag.to) : sel;
  const ghost = floating && hover != null ? { col: hover % COLS, row: Math.floor(hover / COLS), cols: Math.min(floating.cols, COLS - (hover % COLS)), rows: Math.min(floating.rows, ROWS - Math.floor(hover / COLS)) } : null;
  const R = d.raster, splitAt = target.startsWith('split') ? +target.slice(5) : -1, split = splitAt >= 0 ? R?.splits[splitAt] ?? null : null;
  const bgN = /^bg[012]$/.test(target) ? +target[2] : -1, bgCount = mode === 'ecm' ? 3 : mode === 'mc' ? 2 : 0;
  const colourNow = target === 'pen' ? pen.color : target === 'border' ? d.border : target === 'background' ? d.background : bgN >= 0 ? d.bg[bgN] : split && split.values.length === 1 ? split.values[0] : -1;
  const regName = (reg: number) => `the ${RASTER_REG_TEXT[reg]} ($D02${reg})`;
  const whereText = (a: Addr) => { const l = lineOf?.(a); return `$${h4(a)}${l ? ` (${l})` : ''}`; };
  /** (said once a register: a colour set by hand does not last where the program writes it during the frame) */
  const warned = useRef(new Set<number>());
  const setColour = (c: number) => {
    if (target === 'pen') { penColour(c); return; }
    if (split) {
      if (split.imm == null) { toast(`${split.ins} at ${whereText(split.at)} writes ${regName(split.reg)} with a value that is not a number in the code (a table, a sum): change it in the program`, 'warn'); return; }
      wrote(e.setSplit(splitAt, c));
      return;
    }
    const reg = target === 'border' ? 0 : target === 'background' ? 1 : bgN + 2;
    wrote(reg === 0 ? e.setBorder(c) : reg === 1 ? e.setBackground(c) : e.setBg(bgN, c));
    if (live && R?.driven[reg] && !warned.current.has(reg)) {
      warned.current.add(reg);
      toast(`The program writes ${regName(reg)} during the frame: it is as set here until the program writes it again, and the picture stays as the program draws it. Pick its write under Raster colours to change that`, 'info');
    }
  };
  // (a background the mode does not have is not what a colour sets)
  useEffect(() => { if (bgN >= bgCount) setTarget('pen'); }, [bgN, bgCount]);
  /** the frame round the picture: the border's colour, or where the program writes it during the frame the colour of
   *  each raster line beside it */
  const frameBg = (): string => {
    if (!R?.driven[0]) return C64[d.border & 15];
    const n = Math.ceil(edge / scale), stops: string[] = [];
    let from = 0, cur = -1;
    for (let L = R.first - n; L <= R.first + 200 + n; L++) {
      const c = L < R.first + 200 + n ? screenDocColourAt(d, 0, Math.max(0, Math.min(311, L))) : -2, px = Math.max(0, edge + (L - R.first) * scale);
      if (c === cur) continue;
      if (cur >= 0) stops.push(`${C64[cur]} ${from}px ${px}px`);
      cur = c; from = px;
    }
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
  };
  const drivenNames = R ? R.driven.map((on, reg) => (on ? `$D02${reg}` : '')).filter(Boolean) : [];
  const rasterNote = drivenNames.length ? `The program writes ${drivenNames.join(', ')} during the frame: the picture shows each raster line as the last frame drew it.` : null;
  const noteText = [note, rasterNote].filter(Boolean).join(' ') || null;
  const fullRows = Math.floor(d.cells / COLS), rest = d.cells % COLS;

  return createPortal(
    <div ref={root} className="sed" role="dialog" aria-modal="true" aria-label="Screen editor" tabIndex={-1} data-version={e.version} data-scale={scale} onContextMenu={ev => ev.preventDefault()}>
      <div className="sed-head">
        <Icon name="screen" size={15} /><span className="sed-title">Screen editor</span><span className="sed-what" title={what}>{what}</span>
        {live && <span className="pill sed-live" title="Debugging: what is drawn is written into the machine's memory as it is drawn (the screen's characters, colour RAM, $D020 and $D021). Ctrl+Z writes it back">written to the C64 as you draw</span>}
        {(apply || insert) && dirty && <span className="pill sed-dirty" title={apply ? 'What is drawn is not in the source yet: Apply writes it (Ctrl+S)' : 'The screen is not in the source yet: Insert puts it there (Ctrl+S)'}>not in the source yet</span>}
        <span className="grow" />
        <button className="icon-btn" aria-label="Undo" disabled={!e.canUndo} onClick={undo} title="Take the last step back (Ctrl+Z)"><Icon name="undo" size={15} /></button>
        <button className="icon-btn" aria-label="Redo" disabled={!e.canRedo} onClick={redo} title="Make the step taken back again (Ctrl+Y)"><Icon name="redo" size={15} /></button>
        <span className="sed-sep" />
        <span className="sed-menu-at">
          <button className="btn small" aria-label="Screen file" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(v => !v)} title="Open a screen from a file, take another screen in this one's place, save this one or copy it as source"><Icon name="files" size={13} />File<Icon name="down" size={11} /></button>
          {menu && <div className="gfxv-menu sed-menu" role="menu" aria-label="Screen file">
            {kr && <button role="menuitem" onClick={() => void open()} title="A file of 1000 bytes is a screen's characters, one of 2000 its characters and then its colours (2 more: a load address before them). It takes this screen's place, in one step">Open a file…</button>}
            {takes.map(t => <button key={t.id} role="menuitem" title={t.title} onClick={() => { setMenu(false); const n = t.get(); if (n) replace(n, `${t.label}: taken. Ctrl+Z takes it back`); else toast('There is no such screen now', 'warn'); }}>{t.label}</button>)}
            <div className="sed-menu-sep" role="separator" />
            <button role="menuitem" onClick={() => void save('asm')} title="Its screen codes and its colours as two blocks of .byte lines marked @block screen, and its border and background as names">Save as source (.asm)…</button>
            <button role="menuitem" onClick={() => void save('codes')} title={`Its ${d.cells} screen codes, a byte each`}>Save the characters (.bin)…</button>
            {d.colored && <button role="menuitem" onClick={() => void save('colors')} title={`Its ${d.cells} colours, a byte each`}>Save the colours (.bin)…</button>}
            {d.colored && <button role="menuitem" onClick={() => void save('both')} title={`Its ${d.cells} screen codes and then its ${d.cells} colours`}>Save both in one file (.bin)…</button>}
            <button role="menuitem" onClick={() => void save('png')} title="The 320 × 200 pixels as they are drawn here, without the border">Save as an image (.png)…</button>
            <div className="sed-menu-sep" role="separator" />
            <button role="menuitem" onClick={() => { setMenu(false); copySource(); }} title="The source Save as source writes, on the clipboard">Copy as source</button>
          </div>}
        </span>
        {insert && <label className="sed-name" title={`The screen's label in the source: its screen codes are at this name, its colours at this name with ${SCREEN_DOC_COLOR_NAMES[0]} after it, its border and background are this name with _border and _background`}>
          <span className="lbl">Name</span>
          <input type="text" className={cx('input', nameBad && 'bad')} aria-label="The screen's name" aria-invalid={!!nameBad} value={name} spellCheck={false} onChange={ev => setName(ev.target.value)} />
        </label>}
        {apply && <button className="btn primary small sed-apply" disabled={!dirty || busy} onClick={() => void commit()} title="Write what was drawn into the source: each .byte line that writes a changed byte gets the new value, in one step that Ctrl+Z in the editor takes back (Ctrl+S)"><Icon name="check" size={13} />Apply<kbd>Ctrl+S</kbd></button>}
        {insert && <button className="btn primary small sed-apply" disabled={busy || !!nameBad} onClick={() => void commit()} title={nameBad ?? `Put the screen in ${insert.where}: two blocks of .byte lines (its screen codes, its colours) and its border and background as names (Ctrl+S)`}><Icon name="check" size={13} />Insert<kbd>Ctrl+S</kbd></button>}
        <button className="icon-btn sed-close" aria-label="Close the screen editor" onClick={close} title="Close the screen editor (Esc)"><Icon name="x" size={15} /></button>
      </div>
      {(noteText || nameBad) && <p className={cx('sed-note', nameBad && 'bad')} role="note"><Icon name={nameBad ? 'warn' : 'info'} size={13} />{nameBad ?? noteText}</p>}
      {asking && <div className="sed-ask" role="alertdialog" aria-label="The screen is not in the source">
        <span>{apply ? 'What you drew is not written into the source.' : 'The screen is not put in the source.'}</span>
        <button className="btn primary small" disabled={busy || (!!insert && !!nameBad)} onClick={() => void commit().then(ok => { if (ok && apply) onClose(); else if (!ok) setAsking(false); })}>{apply ? 'Apply and close' : 'Insert'}</button>
        <button className="btn small" onClick={onClose}>Close without it</button>
        <button className="btn small ghost" onClick={() => setAsking(false)}>Keep editing</button>
      </div>}
      <div className="sed-body">
        <div className="sed-tools" role="toolbar" aria-label="Tools" aria-orientation="vertical">
          {TOOLS.map(t => <button key={t.id} className={cx('sed-tool', tool === t.id && 'on')} aria-pressed={tool === t.id} aria-label={t.label} title={t.title} onClick={() => { setTool(t.id); setFloating(null); }}>
            <Icon name={t.icon} size={15} /><span>{t.label}</span><kbd>{t.key}</kbd></button>)}
          <div className="sed-group">The pen writes</div>
          <label className="sed-check" title="The pen, the line, the box, the fill and a paste write the character (off: only the colour is changed, the characters stay)"><input type="checkbox" aria-label="Write characters" checked={pen.chars} onChange={ev => setPen({ chars: ev.target.checked, ...(ev.target.checked ? {} : { colors: true }) })} />Characters</label>
          <label className={cx('sed-check', !d.colored && 'sed-dim')} title={d.colored ? 'The pen, the line, the box, the fill, a paste and typing write the colour (off: only the character is changed, the colours stay)' : 'This screen has no colours: no block of the source is named after it'}><input type="checkbox" aria-label="Write colours" disabled={!d.colored} checked={pen.colors && d.colored} onChange={ev => setPen({ colors: ev.target.checked, ...(ev.target.checked ? {} : { chars: true }) })} />Colours</label>
          <label className="sed-check" title="Box: all of its cells (off: its outline)"><input type="checkbox" aria-label="Filled box" checked={pen.filled} onChange={ev => setPen({ filled: ev.target.checked })} />Filled box</label>
          <label className="sed-check" title="Type: the characters typed are reversed, as after RVS ON (R)"><input type="checkbox" aria-label="Reversed typing" checked={rvs} onChange={ev => setRvs(ev.target.checked)} />Reversed<kbd>R</kbd></label>
          <div className="sed-group">Shown</div>
          <label className="sed-check" title="Lines between the cells (G)"><input type="checkbox" aria-label="Grid" checked={pen.grid} onChange={ev => setPen({ grid: ev.target.checked })} />Grid<kbd>G</kbd></label>
          <label className={cx('sed-check', d.font && 'sed-dim')} title={d.font ? 'The screen is drawn with the program\'s own character set' : 'The character ROM\'s lower case set (Commodore+Shift) in place of the upper case and graphics set: how the screen is drawn here'}><input type="checkbox" aria-label="Lower case set" disabled={!!d.font} checked={lower} onChange={ev => setLower(ev.target.checked)} />Lower case</label>
          <label className="sed-field" title={live ? 'How the VIC draws the characters now ($D011 bit 6, $D016 bit 4)' : 'How the screen is drawn here: as text, as multicolour text ($D016 bit 4: a colour of 8-15 draws the character in pairs of pixels) or with extended background colour ($D011 bit 6: the code\'s top two bits pick the background)'}>
            <span>Mode</span>
            <select className="sed-select" aria-label="Screen mode" value={mode} disabled={!!live} onChange={ev => setMode(ev.target.value as ScreenDocMode)}>{SCREEN_DOC_MODES.map(m => <option key={m} value={m}>{SCREEN_DOC_MODE_TEXT[m]}</option>)}</select>
          </label>
          <span className="grow" />
          <button className="btn small sed-clear" onClick={() => put(Array.from({ length: d.cells }, (_, i) => ({ i, code: 0x20, ...(pen.colors ? { color: pen.color } : {}) })))} title="Clear the screen: a space in every cell (in the colour picked, with Colours on). One step: Ctrl+Z takes it back"><Icon name="trash" size={13} />Clear</button>
        </div>
        <div className="sed-stage" ref={setStage}>
          <div className="sed-frame" style={{ padding: edge, background: frameBg() }}>
            <div ref={pic} className={cx('sed-pic', `tool-${tool}`, floating && 'pasting')} style={{ width: 320 * scale, height: 200 * scale }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { if (!drag && last.current == null) setHover(null); }}>
              <canvas ref={cv} width={320} height={200} role="img" aria-label="The screen being edited, 40 by 25 characters" style={{ width: 320 * scale, height: 200 * scale }} />
              {pen.grid && scale >= 2 && <div className="sed-grid" aria-hidden="true" style={{ backgroundSize: `${8 * scale}px ${8 * scale}px` }} />}
              {d.cells < SCREEN_DOC_CELLS && <>
                {rest > 0 && <div className="sed-none" aria-hidden="true" style={{ left: rest * 8 * scale, top: fullRows * 8 * scale, right: 0, height: 8 * scale }} />}
                <div className="sed-none" aria-hidden="true" style={{ left: 0, top: (fullRows + (rest ? 1 : 0)) * 8 * scale, right: 0, bottom: 0 }} />
              </>}
              {shownSel && <div className="sed-sel" role="group" aria-label={`Selected: ${shownSel.cols} by ${shownSel.rows} characters at column ${shownSel.col}, row ${shownSel.row}`} style={box(shownSel)} />}
              {ghost && <div className="sed-ghost" aria-hidden="true" style={box(ghost)} />}
              {tool === 'type' && !floating && <div className="sed-caret" role="group" aria-label={`Caret at column ${caret % COLS}, row ${Math.floor(caret / COLS)}`} style={cellBox(caret)} />}
              {hover != null && !drag && !floating && <div className="sed-hover" aria-hidden="true" style={cellBox(hover)} />}
            </div>
          </div>
        </div>
        <div className="sed-side">
          <div className="sed-group">Character <span className="mono sed-code" aria-label="Character picked">${h2(pen.code)}</span>
            <canvas ref={one} className="sed-one" width={8} height={8} aria-hidden="true" /></div>
          <div className="sed-chars" role="group" aria-label="Characters to draw with"
            onPointerDown={ev => { const r = ev.currentTarget.getBoundingClientRect(), x = Math.floor((ev.clientX - r.left) / (r.width / 16)), y = Math.floor((ev.clientY - r.top) / (r.height / 16)); if (x >= 0 && x < 16 && y >= 0 && y < 16) { setPen({ code: y * 16 + x, chars: true }); if (tool === 'select' || tool === 'type') setTool('draw'); } }}
            title="The character set's 256 characters by screen code, 16 a row (the lower half reversed): click the one to draw with. A right-click (or Alt+click) on the screen picks a cell's character and colour">
            <canvas ref={pal} width={128} height={128} aria-hidden="true" />
            <span className="sed-char-on" aria-hidden="true" style={{ left: `${(pen.code & 15) * 6.25}%`, top: `${(pen.code >> 4) * 6.25}%` }} />
          </div>
          <div className="sed-group">Colour</div>
          <div className="sed-targets" role="radiogroup" aria-label="What a colour clicked sets">
            {([['pen', 'Pen', pen.color, 'The colour drawn with'], ['background', 'Background', d.background, live ? 'The background colour: written to $D021' : 'The background colour ($D021)'], ['border', 'Border', d.border, live ? 'The border colour: written to $D020' : 'The border colour ($D020)']] as const).map(([id, label, c, title]) => (
              <button key={id} role="radio" aria-checked={target === id} className={cx('sed-target', target === id && 'on')} title={`${title}: now ${colourName(c)}`} onClick={() => setTarget(id)}>
                <i style={{ background: C64[c & 15] }} />{label}</button>))}
          </div>
          {bgCount > 0 && <div className="sed-targets" role="radiogroup" aria-label="What a colour clicked sets: the backgrounds the mode adds">
            {Array.from({ length: bgCount }, (_, n) => {
              const what = mode === 'ecm' ? `the background of the screen codes $${h2(0x40 * (n + 1))}-$${h2(0x40 * (n + 1) + 0x3f)}` : `the multicolour characters' pixel pairs %${n ? '10' : '01'}`;
              return <button key={n} role="radio" aria-checked={target === `bg${n}`} className={cx('sed-target', target === `bg${n}` && 'on')} title={`Background ${n + 1} ($D02${n + 2}): ${what}${live ? `; written to $D02${n + 2}` : ''}: now ${colourName(d.bg[n])}`} onClick={() => setTarget(`bg${n}`)}>
                <i style={{ background: C64[d.bg[n] & 15] }} />Bg {n + 1}</button>;
            })}
          </div>}
          <div className="sed-colours" role="group" aria-label="Colours">
            {C64.map((hex, c) => <button key={c} className={cx('sed-colour', colourNow === c && 'on')} aria-label={`Colour ${colourName(c)}`} aria-pressed={colourNow === c} title={colourName(c)} style={{ background: hex }} onClick={() => setColour(c)} />)}
          </div>
          {R && R.splits.length > 0 && <>
            <div className="sed-group">Raster colours</div>
            <div className="sed-splits" role="radiogroup" aria-label="Colours the program writes during the frame">
              {R.splits.slice(0, 48).map((s, k) => {
                const lines = s.first === s.last ? `raster line ${s.first}` : `raster lines ${s.first}-${s.last}`, on = target === `split${k}`;
                return <button key={k} role="radio" aria-checked={on} className={cx('sed-split', on && 'on', s.imm == null && 'sed-split-set')} onClick={() => setTarget(`split${k}`)}
                  aria-label={`$D02${s.reg} ${RASTER_REG_TEXT[s.reg]}, ${lines}, ${s.values.map(colourName).join(', ')}, ${s.ins} at $${h4(s.at)}`}
                  title={`${s.ins} at ${whereText(s.at)} writes ${regName(s.reg)}${s.times > 1 ? ` ${s.times} times` : ''} on ${lines} of the frame. ${s.imm != null
                    ? `Its value is the number of the instruction before it, at $${h4(s.imm)}: a colour clicked is written into that number, in the machine's memory (the source is as it was), and the picture shows the frame as it will be drawn`
                    : 'Its value is not a number in the code (a table, a sum): it is changed in the program'}`}>
                  <span className="sed-split-cols">{s.values.slice(0, 5).map(v => <i key={v} style={{ background: C64[v] }} />)}{s.values.length > 5 && <em>+{s.values.length - 5}</em>}</span>
                  <span className="mono sed-split-reg">$D02{s.reg}</span>
                  <span className="sed-split-lines">{s.first === s.last ? `line ${s.first}` : `lines ${s.first}-${s.last}`}</span>
                  <span className="mono sed-split-ins">{s.ins}</span>
                </button>;
              })}
            </div>
            {R.splits.length > 48 && <p className="sed-help">and {R.splits.length - 48} more instructions that write a colour during the frame</p>}
            <p className="sed-help">The program's writes to the colours during the frame. Pick one, then a colour: where the value is a number in the code (lda # before the sta) it is changed there, in the machine's memory.</p>
          </>}
          <p className="sed-help">Right-click a cell (or Alt+click) to pick its character and colour. Ctrl+Z takes a step back. Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste what is selected, between screens too; what is cut takes the pen's colour when that is changed.</p>
        </div>
      </div>
      <div className="sed-status" role="status" aria-label="Cell under the pointer"><span className="mono" title={at != null && at < d.cells ? cellTip : undefined}>{cellText}</span><span className="grow" />
        {floating ? <span>Click where the {floating.cols} × {floating.rows} characters go · Esc lets them go</span> : <span>{TOOLS.find(t => t.id === tool)!.label}{tool === 'type' ? ' · type on the keyboard · Esc leaves typing' : ''}</span>}</div>
      <pre className="sr-only" aria-label="Text of the screen being edited">{lines.join('\n')}</pre>
    </div>,
    document.body,
  );
}
