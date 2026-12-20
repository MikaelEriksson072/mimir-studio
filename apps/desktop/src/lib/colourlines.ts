/* Colour tables in the listing (spec 10, Färgtabeller i listningen): with pictures on (Settings → General, as for
 * sprites, charsets and bitmaps), a colour table (Mark as → Colour table, or a table the analysis found stored to the
 * VIC's colour registers) is drawn as its colours in a box under its header, as the Assembler's editor draws a block of
 * colours: a row of cells for each of its .byte lines, each byte its colour (the low nibble, or the high one when every
 * low nibble is 0 and a high one is not). The box is a GraphLine with `colours` (and its room `pad` lines, as a data
 * graph's is), so the .byte lines under it stay as they are: their bytes are picked, typed and moved as any. Pure, so
 * the tests share it. */
import { COLOR_NAMES, h4, type Addr, type AnalysisResult, type Block, type ColourRows, type GraphLine, type ListingLine } from '@mimir/core';
import { fileLineNumbers } from './lines';

/** a colour's cell is 4 to 16 pixels wide, as the listing has room; a row 2 to 12 high, so that a table of many rows
 *  is no higher than COLOUR_MOST (the box's padding not counted) */
export const COLOUR_CELL = { min: 4, max: 16 } as const;
export const COLOUR_ROW = { min: 2, max: 12 } as const;
export const COLOUR_MOST = 200;
/** the box's padding round the cells, in pixels (each side) */
export const COLOUR_PAD = 4;
/** the height of a listing row (lib/util ROW; not imported, so the tests need no DOM) */
const ROW_PX = 20;

/** whether block `b` is a colour table (Mark as → Colour table: a table of kind `colors`) */
export const isColourBlock = (b: Pick<Block, 'type' | 'props'> | null | undefined): boolean => !!b && b.type === 'table' && b.props.sub === 'colors';

/** whether the colours of `rows` are in the high nibbles: every low nibble 0, and a high one not */
export function coloursHigh(mem: Uint8Array, rows: readonly { a: Addr; n: number }[]): boolean {
  let any = false;
  for (const r of rows) for (let a = r.a; a < r.a + r.n; a++) { const v = mem[a] ?? 0; if (v & 15) return false; if (v >> 4) any = true; }
  return any;
}
/** the colour of byte `a` (0 to 15) */
export const colourAt = (mem: Uint8Array, c: Pick<ColourRows, 'high'>, a: Addr): number => ((c.high ? (mem[a] ?? 0) >> 4 : mem[a] ?? 0) & 15);

/** The picture of `rows` (each a line's bytes) with `room` pixels for it: its cells as wide as fit (most a row), its
 *  rows as high as fit in COLOUR_MOST. */
export function colourRows(mem: Uint8Array, rows: { a: Addr; n: number }[], room: number): ColourRows {
  const most = Math.max(1, ...rows.map(r => r.n));
  const cell = Math.max(COLOUR_CELL.min, Math.min(COLOUR_CELL.max, Math.floor((room - COLOUR_PAD * 2) / most)));
  const rowH = Math.max(COLOUR_ROW.min, Math.min(COLOUR_ROW.max, Math.floor(COLOUR_MOST / Math.max(1, rows.length))));
  return { rows, cell, rowH, high: coloursHigh(mem, rows) };
}
/** the picture's size in pixels (its canvas) */
export const colourSize = (c: ColourRows): { width: number; height: number } => ({ width: Math.max(1, ...c.rows.map(r => r.n)) * c.cell, height: c.rows.length * c.rowH });
/** how many rows of the listing a picture takes (the box and its padding) */
export const colourListRows = (c: ColourRows): number => Math.max(1, Math.ceil((colourSize(c).height + COLOUR_PAD * 2 + 2) / ROW_PX));

/** the byte at a point of the picture (pixels from its top left), as a cell of the listing; null past a row's end */
export function colourCellAt(c: ColourRows, x: number, y: number): { a: Addr; n: number } | null {
  if (x < 0 || y < 0) return null;
  const r = c.rows[Math.floor(y / c.rowH)], k = Math.floor(x / c.cell);
  return r && k < r.n ? { a: r.a + k, n: 1 } : null;
}
/** the row of the picture byte `a` is in, and its place in the row; null when the picture has none */
export function colourPlace(c: ColourRows, a: Addr): { row: number; k: number } | null {
  const row = c.rows.findIndex(r => a >= r.a && a < r.a + r.n);
  return row < 0 ? null : { row, k: a - c.rows[row].a };
}
/** what the cell of byte `a` is, for its tooltip: its colour, address and row */
export function colourText(mem: Uint8Array, c: ColourRows, a: Addr): string {
  const p = colourPlace(c, a), v = colourAt(mem, c, a);
  return `${v} ${COLOR_NAMES[v]} · $${h4(a)}${p ? ` · row ${p.row + 1} of ${c.rows.length}, colour ${p.k + 1}` : ''}${c.high ? ' (high nibble)' : ''}`;
}

/** The bytes of a colour table's lines, each line's in order, as the Inspector's player takes them (AsmColorTable's
 *  ColorFramesPreview: a frame a row) */
export function colourFrames(mem: Uint8Array, rows: readonly { a: Addr; n: number }[]): number[][] {
  const high = coloursHigh(mem, rows);
  return rows.filter(r => r.n > 0).map(r => Array.from({ length: r.n }, (_, k) => colourAt(mem, { high }, r.a + k)));
}

/** the rows of block `b` in the listing's lines: each .byte line of its bytes (a line's first byte and how many),
 *  from its header at `i` to the next header */
export function colourLinesOf(lines: readonly ListingLine[], i: number, b: Pick<Block, 'start' | 'end'>): { a: Addr; n: number }[] {
  const rows: { a: Addr; n: number }[] = [];
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j];
    if (l.k === 'hdr' || l.k === 'file') break;
    if (l.k === 'dat' && l.n > 0 && l.a >= b.start && l.a + l.n <= b.end) rows.push({ a: l.a, n: l.n });
  }
  return rows;
}

/** The listing's lines with the picture of every colour table (and its room) under its header, and each line's number
 *  in its .asm file (`nums`: lib/gfxlines' when pictures are on; by default the lines' own); a picture has none.
 *  `room`: the pixels the listing has for it. A block shown as code (Data as code) is not drawn. */
export function colourListing(lines: readonly ListingLine[], nums: Int32Array | null, A: AnalysisResult, room: number): { lines: ListingLine[]; nums: Int32Array } {
  const n0 = nums ?? fileLineNumbers(lines);
  const out: ListingLine[] = [], no: number[] = [];
  lines.forEach((l, i) => {
    out.push(l); no.push(n0[i]);
    if (l.k !== 'hdr' || l.preview) return;
    const b = A.blocks[l.blk];
    if (!isColourBlock(b)) return;
    const rows = colourLinesOf(lines, i, b);
    if (!rows.length) return;
    const colours = colourRows(A.mem, rows, room);
    const g: GraphLine = { k: 'graph', a: b.start, blk: l.blk, rows: colourListRows(colours), colours };
    out.push(g); no.push(0);
    for (let k = 1; k < g.rows; k++) { out.push({ ...g, pad: true }); no.push(0); }
  });
  return { lines: out, nums: Int32Array.from(no) };
}
