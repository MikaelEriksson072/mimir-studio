/* =====================================================================
 * Paint's own file (spec 10.12), .mpnt: a document with all its layers and frames.
 *
 *   0   8   "MIMIRPNT"
 *   8   1   the version of the format: 1
 *   9       its parts, one after the other: 4 letters that name it, 4 bytes its length (the low byte first), its bytes
 *
 *   HEAD    the document as JSON, its pixels as numbers: which of the DATA parts they are
 *   DATA    bytes, packed (zlib): first 4 that say how many there are unpacked. The same pixels in several frames are there once
 *
 * A part with another name is passed over, so that more can be added. Nothing in the file is taken on trust: what it says of
 * sizes, colours and layers is looked at, and a file that does not hold together is not opened.
 * ===================================================================== */
import { CONV_FORMATS, convFormatsOf, isConvPalette, type ConvFormat, type ConvMode } from '../c64/picture-convert';
import { zlibDeflate } from '../c64/png';
import { zlibInflate } from '../c64/inflate';
import { CHAR_COLS, CHAR_ROWS, CHAR_MODES } from '../c64/picture-chars';
import { matShape } from '../c64/picture-sprites';
import { BACK_LINES, fieldsOf, layerGrid, layerOrder, newPaint, NONE, PAINT_FRAMES_MAX, PAINT_LAYERS_MAX, PAINT_MODES, PAINT_NAME_MAX, PAINT_TICKS_MAX, SCREEN_H, SCREEN_W, tidySprites, type Cel, type ClipWay, type PaintClip, type PaintDoc, type PaintFrame, type PaintLayer, type PaintMat, type PaintMode, type PaintSprites } from './doc';

export const PAINT_EXT = 'mpnt';
const MAGIC = [...'MIMIRPNT'].map(c => c.charCodeAt(0)), VERSION = 1;
export const isPaintFile = (b: Uint8Array): boolean => b.length > 9 && MAGIC.every((v, i) => b[i] === v);
/** the most a part can be unpacked */
const PART_MAX = 1 << 21;

/** The document as a file: the same one makes the same bytes. */
export function writePaint(d: PaintDoc): Uint8Array {
  const data: Uint8Array[] = [], at = new Map<Uint8Array, number>(), num = (b: Uint8Array): number => { let n = at.get(b); if (n == null) { n = data.length; data.push(b); at.set(b, n); } return n; };
  const head = {
    ...d, bgs: d.bgs && num(d.bgs),
    layers: d.layers.map(({ made, ...l }) => ({ ...l, ...(made ? { made: { ...made, bytes: num(made.bytes) } } : {}) })),
    frames: d.frames.map(f => ({ ticks: f.ticks, cels: Object.fromEntries(Object.entries(f.cels).map(([id, c]) => [id, { px: num(c.px), ...(c.px2 ? { px2: num(c.px2) } : {}), ...(c.x != null ? { x: c.x } : {}), ...(c.y != null ? { y: c.y } : {}) }])), ...(f.was ? { was: { as: f.was.as, bytes: num(f.was.bytes), ...(f.was.file ? { file: num(f.was.file), head: f.was.head ?? 0 } : {}) } } : {}) })),
  };
  const parts: [string, Uint8Array][] = [['HEAD', new TextEncoder().encode(JSON.stringify(head))], ...data.map((b): [string, Uint8Array] => { const z = zlibDeflate(b), out = new Uint8Array(4 + z.length); new DataView(out.buffer).setUint32(0, b.length, true); out.set(z, 4); return ['DATA', out]; })];
  const out = new Uint8Array(9 + parts.reduce((n, [, b]) => n + 8 + b.length, 0)), view = new DataView(out.buffer);
  out.set(MAGIC); out[8] = VERSION;
  let p = 9;
  for (const [id, b] of parts) { for (let i = 0; i < 4; i++) out[p + i] = id.charCodeAt(i); view.setUint32(p + 4, b.length, true); out.set(b, p + 8); p += 8 + b.length; }
  return out;
}

/** The document a file has, or why it has none. */
export function readPaint(b: Uint8Array): PaintDoc | { problem: string } {
  if (!isPaintFile(b)) return { problem: 'it is not a picture of Paint\'s' };
  if (b[8] !== VERSION) return { problem: `it was written by a later version of Mimir (format ${b[8]})` };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), data: (Uint8Array | null)[] = [], packed: Uint8Array[] = [];
  let head: unknown = null;
  for (let p = 9; p < b.length;) {
    if (p + 8 > b.length) return { problem: 'it is cut short' };
    const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), n = view.getUint32(p + 4, true);
    if (p + 8 + n > b.length) return { problem: 'it is cut short' };
    const part = b.subarray(p + 8, p + 8 + n);
    if (id === 'HEAD' && !head) { try { head = JSON.parse(new TextDecoder().decode(part)); } catch { return { problem: 'what it says of itself cannot be read' }; } } else if (id === 'DATA') packed.push(part);
    p += 8 + n;
  }
  /** a part's bytes: unpacked the first time they are asked for */
  const bytes = (v: unknown): Uint8Array | null => {
    if (typeof v !== 'number' || !packed[v]) return null;
    if (data[v] === undefined) { const z = packed[v], n = z.length > 4 ? new DataView(z.buffer, z.byteOffset, 4).getUint32(0, true) : -1; try { data[v] = n >= 0 && n <= PART_MAX ? zlibInflate(z.subarray(4), n) : null; } catch { data[v] = null; } }
    return data[v];
  };
  return tidyPaint(head, bytes) ?? { problem: 'it does not hold together' };
}

/** A document that came from somewhere (a file, what is kept between two starts), looked through: null when it is none.
 *  `bytes`: what stands for its pixels, as the pixels. */
export function tidyPaint(v: unknown, bytes: (v: unknown) => Uint8Array | null = x => (x instanceof Uint8Array ? x : null)): PaintDoc | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.mode !== 'string' || !Object.hasOwn(PAINT_MODES, o.mode)) return null;
  const mode = o.mode as PaintMode, info = PAINT_MODES[mode], num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : d), nib = (x: unknown, d: number) => num(x, 0, 15, d), list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []), text = (x: unknown, d: string) => (typeof x === 'string' && x.trim() ? x.slice(0, PAINT_NAME_MAX) : d);
  const made = newPaint({ mode }), sheet = info.kind === 'chars' && o.sheet === true, max = info.char ? CHAR_MODES[info.char].max : 0;
  let w = SCREEN_W, h = SCREEN_H, mat: PaintMat | null = null;
  if (info.kind === 'chars') { w = sheet ? 128 : num(Number(o.w) / 8, 1, CHAR_COLS, CHAR_COLS) * 8; h = sheet ? max / 2 : num(Number(o.h) / 8, 1, CHAR_ROWS, CHAR_ROWS) * 8; }
  const layersIn = list(o.layers).slice(0, PAINT_LAYERS_MAX) as Record<string, unknown>[];
  if (info.kind === 'sprites') {
    const m = (o.mat ?? {}) as Record<string, unknown>, mc = layersIn.filter(l => (l?.sprites as PaintSprites | undefined)?.mc).length, s = matShape({ cols: num(m.cols, 1, 8, 1), rows: num(m.rows, 1, 14, 1), hires: layersIn.length - mc, multi: mc, wide: m.wide === true, tall: m.tall === true, whole: m.whole === true });
    mat = { cols: s.cols, rows: s.rows, wide: s.wide, tall: s.tall, whole: !!s.whole };
    if (s.hires + s.multi !== layersIn.length) return null;
    w = mat.whole ? SCREEN_W : mat.cols * 24 * (mat.wide ? 2 : 1); h = mat.whole ? SCREEN_H : mat.rows * 21 * (mat.tall ? 2 : 1);
  }
  const like = mat ? newPaint({ mode, ...mat }).layers[0].sprites! : null, ids = new Set<string>(), layers: PaintLayer[] = [];
  for (const l of layersIn) {
    if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !/^[\w-]{1,24}$/.test(l.id) || ids.has(l.id)) return null;
    ids.add(l.id);
    const s = l.sprites as PaintSprites | undefined, m = l.made as { name?: unknown; how?: unknown; bytes?: unknown } | undefined, was = m && typeof m.name === 'string' && typeof m.how === 'string' ? bytes(m.bytes) : null;
    if (mat ? !s : false) return null;
    layers.push({ id: l.id, name: text(l.name, 'Layer'), visible: l.visible !== false, locked: l.locked === true, still: l.still === true, ...(s ? { sprites: like ? { ...like, mc: s.mc === true } : tidySprites(s) } : {}), ...(was ? { made: { name: (m!.name as string).slice(0, 260), how: (m!.how as string).slice(0, 20000), bytes: was } } : {}) });
  }
  if (!layers.length) return null;
  const palette = isConvPalette(o.palette) ? o.palette : 'pepto', all = info.kind === 'picture' ? convFormatsOf(mode as ConvMode) : [], ext = list(o.ext), bgs = info.kind === 'picture' && o.bgs != null ? bytes(o.bgs) : null;
  const d: PaintDoc = {
    ...made, name: text(o.name, 'Untitled'), w, h, sheet, mat, bg: nib(o.bg, 0), border: nib(o.border, 0), bgs: bgs && bgs.length >= BACK_LINES ? bgs.slice(0, BACK_LINES).map(x => x & 15) : null, ext: [nib(ext[0], 11), nib(ext[1], 12), nib(ext[2], 15)],
    mc: ((m) => (m.length === 2 || (mat && m.length === mat.rows * 2) ? m.map(x => nib(x, 0)) : [nib(m[0], 11), nib(m[1], 1)]))(list(o.mc)), side: o.side === true, ends: o.ends === true,
    format: info.kind === 'picture' ? (typeof o.format === 'string' && Object.hasOwn(CONV_FORMATS, o.format) && all.includes(o.format as ConvFormat) ? (o.format as ConvFormat) : all[0]) : null,
    palette, paletteName: typeof o.paletteName === 'string' ? o.paletteName.slice(0, PAINT_NAME_MAX) : '', layers,
  };
  const two = fieldsOf(d) === 2, frames: PaintFrame[] = [], checked = new Map<Uint8Array, boolean>();
  /** pixels of a layer: as many as it has, each a colour or none */
  const pixels = (x: unknown, n: number): Uint8Array | null => { const b = bytes(x); if (!b || b.length !== n) return null; let ok = checked.get(b); if (ok == null) { ok = b.every(c => c < 16 || c === NONE); checked.set(b, ok); } return ok ? b : null; };
  const framesIn = list(o.frames).slice(0, PAINT_FRAMES_MAX) as Record<string, unknown>[];
  for (const f of framesIn) {
    if (!f || typeof f !== 'object') return null;
    const cels: Record<string, Cel> = {}, was = f.was as { as?: unknown; bytes?: unknown; file?: unknown; head?: unknown } | undefined, wasBytes = was && typeof was.as === 'string' && /^[a-z0-9]{1,6}$/.test(was.as) ? bytes(was.bytes) : null, wasFile = wasBytes && was!.file != null ? bytes(was!.file) : null;
    for (const l of layers) {
      const c = (f.cels as Record<string, Record<string, unknown>> | undefined)?.[l.id];
      if (!c) continue;
      const g = layerGrid(d, l), px = pixels(c.px, g.w * g.h), px2 = two && !l.sprites ? pixels(c.px2, g.w * g.h) : undefined;
      if (!px || px2 === null) return null;
      cels[l.id] = { px, ...(px2 ? { px2 } : {}), ...(l.sprites && !mat && typeof c.x === 'number' ? { x: num(c.x, -1000, 1000, 0) } : {}), ...(l.sprites && !mat && typeof c.y === 'number' ? { y: num(c.y, -1000, 1000, 0) } : {}) };
    }
    frames.push({ ticks: num(f.ticks, 1, PAINT_TICKS_MAX, 5), cels, ...(wasBytes ? { was: { as: was!.as as string, bytes: wasBytes, ...(wasFile ? { file: wasFile, head: was!.head === 2 ? 2 : 0 } : {}) } } : {}) });
  }
  if (!frames.length) return null;
  const clips: PaintClip[] = (list(o.clips).slice(0, 200) as Record<string, unknown>[]).flatMap((c) => { const from = num(c?.from, 0, frames.length - 1, 0), to = num(c?.to, from, frames.length - 1, from); return c && typeof c === 'object' ? [{ name: text(c.name, 'Clip'), from, to, way: (['loop', 'back', 'pingpong', 'once'].includes(c.way as string) ? c.way : 'loop') as ClipWay }] : []; });
  return { ...d, frames, clips, layers: layerOrder(d, layers) };
}
