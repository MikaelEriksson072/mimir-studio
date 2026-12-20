/* Graphs of data (spec 10, Grafer av data): with Data graphs on (the listing's view, the Assembler's Graphs button) a
 * data block's values are drawn as a curve in a small box at the block's start, so a sine table, a ramp or a table of
 * speeds is seen for what it is at a glance. In the re-assembler's listing the box is a line of its own under the
 * block's header (GraphLine, its room `pad` lines, as a picture's is); in the Assembler's editor it is a view zone above
 * the first line that writes the block's bytes (lib/asmgfx-like, components/AsmEditorZones).
 *
 * What is drawn: a block of bytes (data, a table) byte by byte, a word table word by word, a lo/hi table the 16-bit
 * values its two halves make. A table that reads as a smoother curve signed (a sine around 0 written as $00-$7f and
 * $81-$ff) is drawn signed. A block of fewer than GRAPH_MIN values, or of one value only, has no graph. Pure, so the
 * tests share it. */
import { codeOfLine, findBlock, h2, h4, splitLabel, withoutComment, type Addr, type AnalysisResult, type AsmBlockMark, type AsmCheck, type Block, type BlockKind, type GraphLine, type ListingLine, type ScriptLang } from '@mimir/core';
import { fileLineNumbers } from './lines';

/** the block types that have a graph */
export const GRAPH_KINDS: ReadonlySet<BlockKind> = new Set<BlockKind>(['data', 'table', 'words', 'lohi']);
/** how many rows of the listing (20 px) a graph takes */
export const GRAPH_ROWS = 3;
/** the plot's height in pixels; the box around it is the listing's GRAPH_ROWS rows */
export const GRAPH_H = 46;
/** the height of the box in the Assembler's editor (its view zone) */
export const GRAPH_ZONE_H = 60;
/** a block of fewer values has no graph (a few bytes of variables would only take room) */
export const GRAPH_MIN = 8;
/** the widest plot, in pixels: a block of more values draws the lowest and highest of those under each pixel */
export const GRAPH_MAX_W = 480;
const GRAPH_MIN_W = 160;

/** A block's values as a graph draws them. */
export interface Series {
  /** where value k's byte is: start + k * unit (a lo/hi table's: this half's byte) */
  start: Addr; unit: 1 | 2;
  values: Int32Array;
  bits: 8 | 16;
  /** drawn signed (two's complement): the curve is smoother so */
  signed: boolean;
  min: number; max: number;
  /** bytes, words (two bytes, low first), or a lo/hi table's 16-bit values (a byte of each half) */
  of: 'bytes' | 'words' | 'lohi';
}

/** the sum of the steps from one value to the next (how far a pen goes up and down drawing them) */
function travel(v: ArrayLike<number>, f: (x: number) => number): number {
  let s = 0;
  for (let i = 1; i < v.length; i++) s += Math.abs(f(v[i]) - f(v[i - 1]));
  return s;
}

/** Values `raw` (unsigned, `bits` wide) as a graph draws them: signed when that makes the curve clearly smoother (a
 *  quarter less travel), their lowest and highest. Null for fewer than GRAPH_MIN values, or one value only. */
export function seriesOf(raw: ArrayLike<number>, start: Addr, unit: 1 | 2, bits: 8 | 16, of: Series['of']): Series | null {
  const n = raw.length;
  if (n < GRAPH_MIN) return null;
  const half = bits === 8 ? 0x80 : 0x8000, full = half * 2;
  const toSigned = (x: number) => (x >= half ? x - full : x);
  const signed = travel(raw, toSigned) * 4 < travel(raw, x => x) * 3;
  const values = new Int32Array(n);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) { const v = signed ? toSigned(raw[i]) : raw[i]; values[i] = v; if (v < min) min = v; if (v > max) max = v; }
  if (min === max) return null;
  return { start, unit, values, bits, signed, min, max, of };
}

/** The values of block `b` as a graph draws them (see the top of the file), or null when it has none. */
export function blockSeries(A: AnalysisResult, b: Block): Series | null {
  if (!GRAPH_KINDS.has(b.type)) return null;
  let m = CACHE.get(A);
  if (!m) CACHE.set(A, m = new Map());
  if (m.has(b.start)) return m.get(b.start)!;
  const mem = A.mem, at = (a: Addr) => (a >= 0 && a < mem.length ? mem[a] : 0), n = b.end - b.start;
  let s: Series | null;
  const lt = b.type === 'lohi' ? A.lohiTabs.get(b.start) : undefined;
  if (b.type === 'words') s = seriesOf(Array.from({ length: n >> 1 }, (_, k) => at(b.start + 2 * k) | (at(b.start + 2 * k + 1) << 8)), b.start, 2, 16, 'words');
  else if (lt) s = seriesOf(Array.from({ length: n }, (_, k) => at(lt.lo + k) | (at(lt.hi + k) << 8)), b.start, 1, 16, 'lohi');
  else s = seriesOf(mem.subarray(b.start, b.end), b.start, 1, 8, 'bytes');
  m.set(b.start, s);
  return s;
}
const CACHE = new WeakMap<AnalysisResult, Map<Addr, Series | null>>();

/** The listing's lines with a graph (and its room) under the header of every data block that has one. `nums`: each
 *  line's number in its .asm file (lib/gfxlines' when pictures are on; by default the lines' own); a graph has none. */
export function graphListing(lines: readonly ListingLine[], nums: Int32Array | null, A: AnalysisResult): { lines: ListingLine[]; nums: Int32Array } {
  const n0 = nums ?? fileLineNumbers(lines);
  const out: ListingLine[] = [], no: number[] = [];
  lines.forEach((l, i) => {
    out.push(l); no.push(n0[i]);
    // (a block shown as code, Data as code, is not drawn: its lines are instructions now)
    if (l.k !== 'hdr' || l.preview) return;
    // (a colour table drawn as its colours, lib/colourlines, has no graph: its values are colours, not a curve)
    const nx = lines[i + 1];
    if (nx?.k === 'graph' && nx.colours) return;
    const b = A.blocks[l.blk];
    if (!b || !blockSeries(A, b)) return;
    const g: GraphLine = { k: 'graph', a: b.start, blk: l.blk, rows: GRAPH_ROWS };
    out.push(g); no.push(0);
    for (let k = 1; k < GRAPH_ROWS; k++) { out.push({ ...g, pad: true }); no.push(0); }
  });
  return { lines: out, nums: Int32Array.from(no) };
}

/* ---- the plot ---- */

/** how wide a plot of `n` values is: a few pixels a value for a short table, one for a long one, at most GRAPH_MAX_W */
export function graphWidth(n: number): number {
  const per = n >= GRAPH_MAX_W ? 1 : Math.max(1, Math.min(10, Math.floor(GRAPH_MAX_W / n)));
  return Math.max(GRAPH_MIN_W, Math.min(GRAPH_MAX_W, n * per));
}
/** the gap above and below the curve in the plot, in pixels */
const PAD = 3;
/** where value `v` is drawn, from the plot's top */
export const graphY = (s: Series, v: number, h: number): number => PAD + ((s.max - v) / (s.max - s.min)) * (h - PAD * 2);
/** the middle of value k's place, from the plot's left */
export const graphX = (s: Series, k: number, w: number): number => ((k + 0.5) * w) / s.values.length;
/** the value at `x` pixels from the plot's left (`w` wide) */
export const graphIndexAt = (s: Series, x: number, w: number): number => Math.max(0, Math.min(s.values.length - 1, Math.floor((x / w) * s.values.length)));
/** the byte (or word) of value k, as a cell of the listing (lib/cells) */
export const graphCell = (s: Series, k: number): { a: Addr; n: number } => ({ a: s.start + k * s.unit, n: s.unit });
/** the value whose byte is `a`, or null when the graph has none */
export function graphIndexOf(s: Series, a: Addr): number | null {
  const k = Math.floor((a - s.start) / s.unit);
  return a >= s.start && k < s.values.length ? k : null;
}

const f1 = (x: number) => Math.round(x * 10) / 10;

/** The plot's paths, `w` × `h` pixels: `line`, the curve through the values (with more values than pixels, the outline
 *  of the lowest and highest under each pixel); `area`, what is under it down to the bottom (or to 0 when the values go
 *  both sides of it); `dots`: few enough values for each to be marked. */
export function graphPaths(s: Series, w: number, h: number): { line: string; area: string; dots: boolean; zero: number | null } {
  const n = s.values.length, y = (v: number) => f1(graphY(s, v, h));
  const zero = s.min < 0 && s.max > 0 ? y(0) : null, base = zero ?? f1(h - PAD);
  if (n <= w) {
    const pts = Array.from(s.values, (v, k) => `${f1(graphX(s, k, w))},${y(v)}`);
    const line = `M${pts.join('L')}`;
    return { line, area: `${line}L${f1(graphX(s, n - 1, w))},${base}L${f1(graphX(s, 0, w))},${base}Z`, dots: n <= w / 6, zero };
  }
  // more values than pixels: under each pixel the lowest and the highest, as an outline
  const top: string[] = [], bottom: string[] = [];
  for (let c = 0; c < w; c++) {
    const k0 = Math.floor((c * n) / w), k1 = Math.max(k0 + 1, Math.floor(((c + 1) * n) / w));
    let lo = Infinity, hi = -Infinity;
    for (let k = k0; k < k1 && k < n; k++) { const v = s.values[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
    top.push(`${c + 0.5},${y(hi)}`); bottom.push(`${c + 0.5},${y(lo)}`);
  }
  const line = `M${top.join('L')}L${bottom.reverse().join('L')}Z`;
  return { line, area: line, dots: false, zero };
}

/** a value as the box writes it: hex as the bytes have it, and decimal (signed when the graph is) */
export function graphValueText(s: Series, v: number): string {
  const u = v < 0 ? v + (s.bits === 8 ? 0x100 : 0x10000) : v;
  return `$${s.bits === 8 ? h2(u) : h4(u)} (${v})`;
}
/** what value k is: where, which, and its value */
export const graphPointText = (s: Series, k: number): string => `$${h4(graphCell(s, k).a)} · #${k}: ${graphValueText(s, s.values[k])}`;
/** what the graph draws, in a few words */
export const graphWhat = (s: Series): string =>
  `${s.values.length} ${s.of === 'words' ? 'words' : s.of === 'lohi' ? 'lo/hi values' : 'bytes'}${s.signed ? ', signed' : ''}`;

/* ---- the Assembler: the data in a file's lines ---- */

/** A graph in the Assembler's editor: the bytes `start`..`end` that the lines `lines` write one after another, drawn
 *  above line `after` + 1 (`after`: the block's @block line, or the line before the first that writes them). */
export interface AsmGraph { after: number; start: Addr; end: Addr; unit: 1 | 2; lines: { a: Addr; line: number }[]; kind: BlockKind }

/** a line that writes data: a directive of bytes or words (Kick Assembler's, 64tass's; also in a one-line .for), not text */
const DATA_DIRECTIVE = /(?:^|[\s:;{}])(?:\.(?:byte|by|fill|fillword|word|wo|dword|dw|db|lohifill|import\s+binary|binary|incbin|char|rta|addr|long|sint|dint|lint)|!(?:byte|by|8|08|word|wo|16|fill|fi|binary|bin)|dc\.[bw])\b/i;
const WORD_DIRECTIVE = /(?:^|[\s:;{}])(?:\.(?:word|wo|fillword|dw|rta|addr)|!(?:word|wo|16)|dc\.w)\b/i;
/** the kinds of block (by their @block mark) whose lines are drawn; the others' are not (sprites have their pictures) */
const ASM_GRAPH_KINDS: ReadonlySet<BlockKind> = new Set<BlockKind>(['data', 'table', 'words']);
/** an unmarked run whose bytes the analysis finds to be one of these is no data: a picture by the VIC-II's pointers, music
 *  its player plays. (Not code or text: those the analysis guesses from the bytes, and a source that writes them with
 *  .byte or .fill says they are data; a sine table of a small program is called code.) */
const NOT_DATA: ReadonlySet<BlockKind> = new Set<BlockKind>(['sprite', 'charset', 'bitmap', 'screen', 'music']);

/**
 * The graphs of the data in `file` (its `text` as checked by `c`): the bytes of each run of its lines that write data
 * one after another. In a block marked data, table or words (`// @block table` … `// @end`) one graph for the block,
 * under its mark; elsewhere a label starts a run of its own (each table under its label has its graph), and code, `* =`
 * or any other line ends one. Lines in a block marked as something else (sprites, a charset, text, music …) have none,
 * nor have unmarked lines whose bytes the window's analysis (`A`) finds to be graphics or music. A run that has no
 * graph by seriesOf (too few values, one value only) is left out.
 */
export function asmGraphs(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, file: string, text: string, marks: readonly AsmBlockMark[], lang: ScriptLang, A: AnalysisResult | null = null): AsmGraph[] {
  const fi = c.files.indexOf(file) + 1;
  if (!fi) return [];
  const texts = text.split(/\r?\n/), count = texts.length;
  // the bytes each line writes: its lowest and highest address and how many
  const spans = new Map<number, { lo: Addr; hi: Addr; n: number }>();
  const { written, lines } = c.asm;
  for (let a = 0; a < 0x10000; a++) {
    const n = lines[a];
    if (c.fileOf[a] !== fi || !written[a] || !n || n > count) continue;
    const s = spans.get(n);
    if (!s) spans.set(n, { lo: a, hi: a, n: 1 }); else { s.hi = a; s.n++; }
  }
  // the mark each line is in
  const markOf: (AsmBlockMark | null)[] = new Array(count + 2).fill(null);
  for (const m of marks) if (m.file === file) for (let n = m.line + 1; n < m.end && n <= count; n++) markOf[n] = m;
  const out: AsmGraph[] = [];
  /** the marked blocks whose first run has been found: its graph is under the @block line, a later one's above its line */
  const begun = new Set<AsmBlockMark>();
  let run: (AsmGraph & { words: boolean; mark: AsmBlockMark | null }) | null = null;
  const flush = () => {
    const r = run; run = null;
    if (!r) return;
    const unit: 1 | 2 = r.words || r.mark?.kind === 'words' ? 2 : 1;
    // (unmarked: what the analysis makes of the bytes)
    const b = !r.mark && A ? findBlock(A.blocks, r.start) : null;
    if (b && b.start <= r.start && b.end > r.start && NOT_DATA.has(b.type)) return;
    const g: AsmGraph = { after: r.after, start: r.start, end: r.end, unit, lines: r.lines, kind: r.mark?.kind ?? (unit === 2 ? 'words' : 'data') };
    if (asmGraphSeries(g, c.asm.mem)) out.push(g);
  };
  for (let n = 1; n <= count; n++) {
    const t = texts[n - 1], m = markOf[n];
    // a mark's own line, or its end: a run in the block ends there (an unmarked one at a mark's start too)
    if (/^\s*(?:\/\/|;)\s*@(?:block|end)\b/.test(t)) { flush(); continue; }
    if (m && !ASM_GRAPH_KINDS.has(m.kind)) { flush(); continue; }
    const code = codeOfLine(t, lang), label = splitLabel(withoutComment(t, lang), lang).label, s = spans.get(n);
    const data = !!s && DATA_DIRECTIVE.test(` ${code}`) && s.n === s.hi - s.lo + 1;
    // (outside a marked block a label starts a run of its own: each table its graph)
    if (label && !m && run) flush();
    if (data) {
      if (run && (run.end !== s.lo || run.mark !== m)) flush();
      if (!run) {
        // (the block's first: at its start, right under its @block line, above its label and comments)
        run = { after: m && !begun.has(m) ? m.line : n - 1, start: s.lo, end: s.lo, unit: 1, lines: [], kind: 'data', words: true, mark: m };
        if (m) begun.add(m);
      }
      run.end = s.hi + 1; run.lines.push({ a: s.lo, line: n });
      run.words &&= WORD_DIRECTIVE.test(` ${code}`);
      continue;
    }
    // a comment line, an empty one, a label alone: the run goes on after it
    if (!code) continue;
    // anything else (an instruction, `* =`, `.align`, text, a definition) ends it
    flush();
  }
  flush();
  return out;
}

/** the series an Assembler graph draws, from the program's memory (the check's) */
export function asmGraphSeries(g: AsmGraph, mem: Uint8Array): Series | null {
  const k = Math.floor((g.end - g.start) / g.unit);
  const raw = Array.from({ length: k }, (_, i) => (g.unit === 2 ? mem[g.start + 2 * i] | (mem[g.start + 2 * i + 1] << 8) : mem[g.start + i]));
  return seriesOf(raw, g.start, g.unit, g.unit === 2 ? 16 : 8, g.unit === 2 ? 'words' : 'bytes');
}

/** the line that writes byte `a` of a graph (the last line that starts at or before it) */
export function asmGraphLine(g: AsmGraph, a: Addr): number {
  let line = g.lines[0]?.line ?? g.after + 1;
  for (const x of g.lines) { if (x.a > a) break; line = x.line; }
  return line;
}
