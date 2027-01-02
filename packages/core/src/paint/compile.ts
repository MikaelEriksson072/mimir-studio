/* =====================================================================
 * A frame of Paint's as a C64 has it (spec 10.12): its layers put together, each cell given the colours it can have
 * (cells.ts), and where that is not what was drawn. What was worked out for a frame is kept as long as the frame is there.
 *
 * And the rules: what a stroke does in a cell that has no room for its colour. It can be left as it is (the C64 shows the
 * nearest), take the nearest colour the cell has, take the place of one of those, or not be drawn there.
 * ===================================================================== */
import { readPictureFile } from '../asm-picture-templates';
import type { ConvFormat, ConvMode, ConvPicture } from '../c64/picture-convert';
import type { CharPicture } from '../c64/picture-chars';
import type { SpriteMat } from '../c64/picture-sprites';
import { readGfxPic } from '../gfx-pic';
import { CharCells, charsCel, colourDistances, fitChars, fitPicture, fitSprites, pictureCel, PictureCells, POP, spriteCel, spriteOwn, type CharsFit, type CharsHint, type PictureFit, type PictureHint, type SpritesFit, type SpritesHint, type Weight } from './cells';
import { celOf, fieldsOf, layerGrid, layerOf, NONE, PAINT_MODES, type Cel, type Grid, type PaintDoc, type PaintFrame, type PaintLayer, type PaintWas } from './doc';

/** what is drawn in a layer, in place of what the document has: a stroke that is not done */
export interface OverCel { id: string; cel: Cel }
/** The drawn layers put together, NONE where none of them has anything. */
export function flatten(d: PaintDoc, f: number, over?: OverCel | null, only?: (l: PaintLayer) => boolean): { px: Uint8Array; px2?: Uint8Array } {
  const two = fieldsOf(d) === 2, list = d.layers.filter(l => !l.sprites && l.visible && (!only || only(l))).map(l => (over?.id === l.id ? over.cel : celOf(d, f, l)));
  const one = (k: 0 | 1): Uint8Array => {
    const of = (c: Cel) => (k ? c.px2 ?? c.px : c.px);
    if (list.length === 1) return of(list[0]);
    const n = (d.w / PAINT_MODES[d.mode].pw) * d.h, out = new Uint8Array(n).fill(NONE);
    for (const c of list) { const a = of(c); for (let i = 0; i < n; i++) if (a[i] !== NONE) out[i] = a[i]; }
    return out;
  };
  const px = one(0);
  return two ? { px, px2: one(1) } : { px };
}

/** the two colours a row of a layer's sprites shares */
export function pairOf(d: PaintDoc, l: PaintLayer, row: number): readonly [number, number] { const p = l.sprites?.pairs ?? d.mc; return p.length > 2 ? [p[row * 2] ?? p[0], p[row * 2 + 1] ?? p[1]] : [p[0], p[1]]; }
export const charBacks = (d: PaintDoc): number[] => [d.bg, ...d.ext];

// ---- the files frames were opened from ----------------------------------------------------------------------------
type Was = { picture: PictureHint; format: ConvFormat } | { chars: CharsHint } | { mat: SpriteMat; px: Uint8Array[] } | null;
const wases = new WeakMap<Uint8Array, Was>();
/** the layers of a mat as they are drawn, from the front */
export function matCels(m: SpriteMat): Uint8Array[] {
  const n = m.cols * m.rows;
  return Array.from({ length: m.hires + m.multi }, (_, k) => {
    const mc = k >= m.hires, cw = mc ? 12 : 24, w = m.cols * cw, out = new Uint8Array(w * m.rows * 21).fill(NONE);
    for (let i = 0; i < n; i++) { const col = i % m.cols, row = (i - col) / m.cols, at = (k * n + i) * 64; spriteCel(m.sprites, at, mc, m.sprites[at + 63] & 15, m.mc[row * 2] & 15, m.mc[row * 2 + 1] & 15, out, row * 21 * w + col * cw, w); }
    return out;
  });
}
function wasOf(w: PaintWas | undefined): Was {
  if (!w) return null;
  let got = wases.get(w.bytes);
  if (got === undefined) {
    got = null;
    if (w.as === 'mchr' || w.as === 'mspr') {
      const p = readGfxPic(w.bytes);
      if (!('problem' in p)) got = p.kind === 'chars' ? { chars: { p: p.pic, px: charsCel(p.pic) } } : { mat: p.mat, px: matCels(p.mat) };
    } else { const p = readPictureFile(`was.${w.as}`, w.bytes); if (!('problem' in p)) got = { format: p.format, picture: { p: p.picture, ...pictureCel(p.picture) } }; }
    wases.set(w.bytes, got);
  }
  return got;
}

/** the characters or the sprites of the file a frame was opened from, as the C64 has them, and the shape of a mat of those */
export function wasData(w: PaintWas | undefined): { data: Uint8Array; shape: string } | null {
  const g = wasOf(w);
  return !g ? null : 'chars' in g ? { data: g.chars.p.chars, shape: '' } : 'mat' in g ? { data: g.mat.sprites, shape: [g.mat.cols, g.mat.rows, g.mat.hires + g.mat.multi].join() } : null;
}
/** the picture that is in the file a frame was opened from */
export function wasPicture(w: PaintWas | undefined): { format: ConvFormat; picture: ConvPicture } | null { const g = wasOf(w); return g && 'picture' in g ? { format: g.format, picture: g.picture.p } : null; }

// ---- the frame ----------------------------------------------------------------------------------------------------
/** a layer of sprites: its bytes, and where it is */
export interface LayerFit extends SpritesFit { layer: PaintLayer; cel: Cel; grid: Grid }
export interface Compiled {
  /** the drawn layers put together (a mat has none) */
  flat: { px: Uint8Array; px2?: Uint8Array } | null;
  picture: PictureFit | null; chars: CharsFit | null;
  /** those that are seen, from the back to the front */
  sprites: LayerFit[];
  /** how many cells and sprites do not have room for their colours */
  bad: number;
}
/** what a frame's bytes hang on beside the frame itself */
type Key = Pick<PaintDoc, 'mode' | 'bg' | 'bgs' | 'ext' | 'mc' | 'palette' | 'layers' | 'sheet' | 'w' | 'h' | 'mat'>;
const kept = new WeakMap<PaintFrame, { key: Key; made: Compiled }>();
const keyOf = (d: PaintDoc): Key => ({ mode: d.mode, bg: d.bg, bgs: d.bgs, ext: d.ext, mc: d.mc, palette: d.palette, layers: d.layers, sheet: d.sheet, w: d.w, h: d.h, mat: d.mat });
const same = (a: Key, b: Key): boolean => (Object.keys(a) as (keyof Key)[]).every(k => a[k] === b[k]);

/** the last picture that was made, and with which settings: a cell that is the same in the next one is so there too */
let last: { key: Key; was: Was; made: Compiled } | null = null;
const alike = (a: Key, b: Key): boolean => (['mode', 'bg', 'bgs', 'ext', 'palette', 'sheet', 'w', 'h'] as const).every(k => a[k] === b[k]);
/** The frame `f` as a C64 has it. `over`: with a layer that has something else in it now. `hint`: the frame before it, whose
 *  bytes are kept where they say the same (an animation's frames then differ as little as they can). */
export function compile(d: PaintDoc, f: number, o: { over?: OverCel | null; hint?: Compiled | null } = {}): Compiled {
  const frame = d.frames[f], plain = !o.over && !o.hint, had = plain ? kept.get(frame) : undefined, key = keyOf(d);
  if (had && same(had.key, key)) return had.made;
  const D = colourDistances(d.palette), was = wasOf(frame.was), info = PAINT_MODES[d.mode];
  let flat: Compiled['flat'] = null, picture: PictureFit | null = null, chars: CharsFit | null = null, bad = 0;
  const prev = !o.hint && last && last.was === was && alike(last.key, key) ? last.made : null;
  if (info.kind === 'picture') {
    flat = flatten(d, f, o.over);
    const h: PictureHint | null = o.hint?.picture && o.hint.flat ? { p: o.hint.picture.picture, ...pictureCel(o.hint.picture.picture) } : was && 'picture' in was ? was.picture : null;
    picture = fitPicture(d.mode as ConvMode, flat, d.bg, d.bgs, D, h, prev?.picture && prev.flat ? { flat: prev.flat, fit: prev.picture } : null);
  } else if (info.kind === 'chars') {
    flat = flatten(d, f, o.over);
    const h: CharsHint | null = o.hint?.chars ? { p: o.hint.chars.chars, px: charsCel(o.hint.chars.chars) } : was && 'chars' in was ? was.chars : null;
    chars = fitChars(info.char!, flat.px, d.w / 8, d.h / 8, d.sheet, charBacks(d), D, h, prev?.chars && prev.flat ? { px: prev.flat.px, fit: prev.chars } : null);
  }
  const sprites: LayerFit[] = [], n = d.layers.length, mat = was && 'mat' in was && d.mat && was.mat.cols === d.mat.cols && was.mat.rows === d.mat.rows && was.px.length === n && d.layers.every((l, i) => l.sprites?.mc === (n - 1 - i >= (was as { mat: SpriteMat }).mat.hires)) ? was : null;
  d.layers.forEach((layer, i) => {
    const s = layer.sprites;
    if (!s || !layer.visible) return;
    const cel = o.over?.id === layer.id ? o.over.cel : celOf(d, f, layer), each = s.cols * s.rows * 64, k = n - 1 - i, prev = o.hint?.sprites.find(x => x.layer.id === layer.id);
    let hint: SpritesHint | null = null;
    // (the file's own bytes as long as the sprites share the colours they have there)
    if (mat) hint = { b: mat.mat.sprites.subarray(k * each, (k + 1) * each), px: mat.px[k], row: r => !s.mc || pairOf(d, layer, r).every((v, q) => v === (mat.mat.mc[r * 2 + q] & 15)) };
    else if (prev && prev.sprites.length === each) { const px = new Uint8Array(cel.px.length).fill(NONE), cw = s.mc ? 12 : 24, w = s.cols * cw; for (let q = 0; q < s.cols * s.rows; q++) { const row = Math.floor(q / s.cols), [m1, m2] = pairOf(d, layer, row); spriteCel(prev.sprites, q * 64, s.mc, prev.sprites[q * 64 + 63] & 15, m1, m2, px, row * 21 * w + (q % s.cols) * cw, w); } hint = { b: prev.sprites, px }; }
    sprites.push({ layer, cel, grid: layerGrid(d, layer, cel), ...fitSprites(cel.px, s.cols, s.rows, s.mc, row => pairOf(d, layer, row), D, hint) });
  });
  for (const a of [picture?.over, chars?.over, ...sprites.map(s => s.over)]) if (a) for (let i = 0; i < a.length; i++) if (a[i]) bad++;
  const made: Compiled = { flat, picture, chars, sprites, bad };
  if (plain) kept.set(frame, { key, made });
  if (!o.hint && flat) last = { key, was, made };
  return made;
}
/** the picture, the screen of characters or the mat a frame is, for what shows or saves one */
export const paintPicture = (d: PaintDoc, f: number): ConvPicture | null => compile(d, f).picture?.picture ?? null;
export const paintChars = (d: PaintDoc, f: number): CharPicture | null => compile(d, f).chars?.chars ?? null;
export function paintMatOf(d: PaintDoc, f: number): SpriteMat | null {
  if (!d.mat) return null;
  const list = [...compile(d, f).sprites].reverse(), each = d.mat.cols * d.mat.rows * 64, sprites = new Uint8Array(Math.max(1, list.length) * each);
  list.forEach((s, i) => sprites.set(s.sprites, i * each));
  const mc = new Uint8Array(d.mat.rows * 2);
  for (let r = 0; r < d.mat.rows; r++) { const [a, b] = pairOf(d, d.layers[0], r); mc[r * 2] = a; mc[r * 2 + 1] = b; }
  return { cols: d.mat.cols, rows: d.mat.rows, hires: list.filter(s => !s.layer.sprites!.mc).length, multi: list.filter(s => s.layer.sprites!.mc).length || (list.length ? 0 : 1), wide: d.mat.wide, tall: d.mat.tall, ...(d.mat.whole ? { whole: true } : {}), sprites, mc, bg: d.bg };
}

// ---- the rules ----------------------------------------------------------------------------------------------------
export type PaintRule = 'free' | 'near' | 'new' | 'keep';
export const PAINT_RULES: readonly { value: PaintRule; label: string; what: string }[] = [
  { value: 'free', label: 'Best fit', what: 'everything you draw is kept, and the C64 shows each cell in the colours that suit it best: cells with too many colours are marked' },
  { value: 'near', label: 'Nearest colour', what: 'what you draw takes the nearest of the cell\'s colours when there is no room for a new one' },
  { value: 'new', label: 'New colour wins', what: 'a new colour takes the place of the one the cell misses least, as in the old paint programs' },
  { value: 'keep', label: 'Do not draw', what: 'where the cell has no room for the colour, nothing is drawn' },
];
/** a part of a layer, in its pixels: from (x0, y0) up to, and not with, (x1, y1) */
export interface Box { x0: number; y0: number; x1: number; y1: number }
const HEAVY = 4096;

/** What was drawn in a layer (`after`, in place of `before`), put right by a rule in the cells of `box`. */
export function obey(d: PaintDoc, f: number, id: string, before: Cel, after: Cel, rule: PaintRule, box: Box): Cel {
  const l = layerOf(d, id);
  if (rule === 'free' || !l || (before.px === after.px && before.px2 === after.px2)) return after;
  const D = colourDistances(d.palette), g = layerGrid(d, l, after), out = [after.px.slice(), after.px2?.slice()], olds = [before.px, before.px2 ?? before.px], news = [after.px, after.px2 ?? after.px];
  const changed = (i: number, k: 0 | 1) => olds[k][i] !== news[k][i], weight: Weight = (i, k) => (changed(i, k) === (rule === 'new') ? HEAVY : 1);
  let hit = false;
  /** A pixel that is shown in another colour than it has (`seen`). One that nothing is drawn in has the background's (`back`):
   *  where a cell does without that, as one of a hires picture can, it is drawn in the colour it gets. */
  const settle = (i: number, k: 0 | 1, c: number, seen: number, back = -1) => {
    if ((c === NONE ? back : c) === seen || (c === NONE && back < 0) || news[k][i] !== c) return;
    const to = rule === 'keep' ? (changed(i, k) ? olds[k][i] : c) : rule === 'near' ? (changed(i, k) ? seen : c) : seen;
    if (to !== c) { out[k]![i] = to; hit = true; }
  };
  const done = (): Cel => (hit ? { ...after, px: out[0]!, ...(out[1] ? { px2: out[1] } : {}) } : after);
  if (l.sprites) {
    const s = l.sprites, cw = s.mc ? 12 : 24, count = new Float64Array(16);
    for (let row = Math.max(0, Math.floor(box.y0 / 21)); row < s.rows && row * 21 < box.y1; row++) for (let col = Math.max(0, Math.floor(box.x0 / cw)); col < s.cols && col * cw < box.x1; col++) {
      const at = row * 21 * g.w + col * cw, [m1, m2] = pairOf(d, l, row), shared = s.mc ? (1 << m1) | (1 << m2) : 0;
      count.fill(0);
      let need = 0;
      for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) { const i = at + y * g.w + x, v = after.px[i]; if (v !== NONE) { count[v] += weight(i, 0); need |= 1 << v; } }
      if (POP[need & ~shared] < 2) continue;
      const { own } = spriteOwn(count, need, shared, 1, D), set = s.mc ? [m1, own, m2] : [own];
      for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) { const i = at + y * g.w + x, v = after.px[i]; if (v !== NONE && !set.includes(v)) settle(i, 0, v, set.reduce((a, b) => (D[v * 16 + b] < D[v * 16 + a] ? b : a))); }
    }
    return done();
  }
  const flat = flatten(d, f, { id, cel: after }), info = PAINT_MODES[d.mode];
  if (info.kind === 'picture') {
    const s = new PictureCells(d.mode as ConvMode, d.bg, d.bgs, D), { cw } = s;
    for (let cy = Math.max(0, box.y0 >> 3); cy < 25 && cy * 8 < box.y1; cy++) for (let cx = Math.max(s.first, Math.floor(box.x0 / cw)); cx < 40 && cx * cw < box.x1; cx++) {
      s.solve(cy * 40 + cx, flat.px, flat.px2, weight);
      if (!s.over) continue;
      for (const k of (flat.px2 ? [0, 1] : [0]) as (0 | 1)[]) { const a = k ? flat.px2! : flat.px; for (let y = 0; y < 8; y++) for (let x = 0; x < cw; x++) { const i = (cy * 8 + y) * g.w + cx * cw + x, v = a[i], back = s.back(cy * 8 + y); settle(i, k, v, s.shown(k, y, v === NONE ? back : v), back); } }
    }
    return done();
  }
  const s = new CharCells(info.char!, charBacks(d), D), cols = d.w / 8, rows = d.h / 8;
  for (let cy = Math.max(0, box.y0 >> 3); cy < rows && cy * 8 < box.y1; cy++) for (let cx = Math.max(0, box.x0 >> 3); cx < cols && cx * 8 < box.x1; cx++) {
    const at = cy * 8 * g.w + cx * 8, r = s.solve(flat.px, at, g.w, null, weight);
    if (!r.over) continue;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = at + y * g.w + x; settle(i, 0, flat.px[i], s.shown(flat.px, i, r, weight), d.bg); }
  }
  return done();
}
