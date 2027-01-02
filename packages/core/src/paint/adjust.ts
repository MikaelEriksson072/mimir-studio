/* =====================================================================
 * Adjust and dither (spec 10.12): what is drawn in a layer, or the selected part of it, made again in the C64's colours with
 * other light, contrast and colours and with a dither; and a picture of this computer's drawn in a layer. It is the engine
 * Convert picture has (c64/picture-*.ts). `limits`: with the colours the C64 has room for in each cell, as Convert makes it;
 * else every pixel in the colour that suits it, and the picture's own rule settles the cells afterwards.
 * ===================================================================== */
import { CHAR_DEFAULTS, convertChars } from '../c64/picture-chars';
import { aimed, clamp01, CONV_BASE, CONV_MODES, convertPicture, ctxOf, dithered, screenFrame, type Aimed, type ConvBase, type ConvClear, type ConvFrame, type Ctx } from '../c64/picture-convert';
import { convertSprites, matMaxCols, matMaxRows } from '../c64/picture-sprites';
import type { Rgba } from '../c64/rgb-picture';
import { putRight } from './aids';
import { charsCel, NO_CHAR, pictureCel } from './cells';
import { compile, matCels, obey } from './compile';
import { celOf, fieldsOf, layerGrid, layerOf, NONE, paintKind, PAINT_MODES, withCel, type Cel, type Grid, type PaintDoc, type PaintLayer } from './doc';
import { selOn, type PaintSel } from './select';
import { mixed } from './view';

export interface PaintAdjust extends Omit<ConvBase, 'palette'> {
  /** each cell in the colours the C64 has room for there */
  limits: boolean;
  /** two pictures in turn: how much the second makes up for what the first is off by */
  mix: number;
}
/** what is drawn as it is: no dither, nothing adjusted */
export const PAINT_ADJUST: PaintAdjust = (({ palette: _, ...b }) => ({ ...b, fit: 'exact' as const, limits: true, mix: 0.6 }))(CONV_BASE);
const CLEAR: ConvClear = { key: null, near: 0 };
/** the pixels of this computer's a pixel of the grid is, before it is made larger: a multicolour one is two */
const fineOf = (d: PaintDoc, l: PaintLayer): 1 | 2 => ((l.sprites ? l.sprites.mc : PAINT_MODES[d.mode].pw === 2) ? 2 : 1);

/** What is drawn in a layer as a picture of this computer's, see-through where nothing is, or what is not in `on`. */
export function layerRgba(d: PaintDoc, l: PaintLayer, cel: Cel, on: Uint8Array | null = null): Rgba {
  const g = layerGrid(d, l, cel), k = fineOf(d, l), width = g.w * k, data = new Uint8ClampedArray(width * g.h * 4), { px } = cel, px2 = cel.px2 ?? null;
  const put = (o: number, a: number, b: number): void => { if (a === NONE && b === NONE) return; const c = mixed(d.palette, a === NONE ? b : a, b === NONE ? a : b); data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255; };
  const at = (p: Uint8Array, i: number): number => (on && !on[i] ? NONE : p[i]);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < width; x++) {
    const i = y * g.w + Math.floor(x / k), a = at(px, i);
    // (the second of two pictures lies a pixel to the right)
    put((y * width + x) * 4, a, px2 ? (x ? at(px2, y * g.w + Math.floor((x - 1) / k)) : a) : a);
  }
  return { width, height: g.h, data };
}
/** the pixels of a grid of what a conversion aims at: those of light, and which are see-through */
function gridOf(a: Aimed, g: Pick<Grid, 'w' | 'h'>, k: 1 | 2, shift: 0 | 1, S: Float32Array = a.g): { t: Float32Array; see: Uint8Array } {
  const n = g.w * g.h, t = new Float32Array(n * 3), see = new Uint8Array(n), W = g.w * k, cover = a.cover!;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const i = y * g.w + x;
    let r = 0, gr = 0, b = 0, c = 0, all = 0;
    for (let q = 0; q < k; q++) { const fx = x * k + q + shift; if (fx >= W) continue; const o = y * W + fx, v = cover[o]; r += S[o * 3] * v; gr += S[o * 3 + 1] * v; b += S[o * 3 + 2] * v; c += v; all++; }
    if (!all || c < all * 0.5) { see[i] = 1; continue; }
    t[i * 3] = r / c; t[i * 3 + 1] = gr / c; t[i * 3 + 2] = b / c;
  }
  return { t, see };
}
const hide = (px: Uint8Array, see: Uint8Array): Uint8Array => { for (let i = 0; i < px.length; i++) if (see[i]) px[i] = NONE; return px; };
/** The pixels of a converted picture or of its characters, where the background is seen drawn in its colour: NONE only where the
 *  picture is see-through, and in the columns at the left that a FLI cannot draw (`from`). */
const backed = (px: Uint8Array, see: Uint8Array, bg: number, w: number, from = 0): Uint8Array => px.map((v, i) => (see[i] ? NONE : v === NONE && i % w >= from ? bg : v));
function free(c: Ctx, l: { t: Float32Array; see: Uint8Array }, g: Pick<Grid, 'w' | 'h'>): Uint8Array {
  return hide(dithered(c, { w: g.w, h: g.h, t: l.t }, [c.allowed, [0]], Int32Array.from(l.see)), l.see);
}

/** What is made for a layer with the colours the C64 has room for, beside what else there is in its cells: other layers, what is
 *  not selected, the background where nothing is drawn. Those stay, and what is made (`mine`) gives way. */
function fitted(d: PaintDoc, f: number, l: PaintLayer, made: Cel, mine: (i: number, second: boolean) => boolean): Cel {
  const g = layerGrid(d, l, made), none = (px: Uint8Array, second: boolean) => px.map((v, i) => (mine(i, second) ? 254 : v));
  let cel = obey(d, f, l.id, { ...made, px: none(made.px, false), ...(made.px2 ? { px2: none(made.px2, true) } : {}) }, made, 'near', { x0: 0, y0: 0, x1: g.w, y1: g.h });
  // (cells that take the character another has, when there are no more)
  for (let n = 0; n < 4 && !l.sprites && l.visible && PAINT_MODES[d.mode].char && !d.sheet; n++) {
    const t = withCel(d, f, l.id, cel);
    if (!compile(t, f).chars!.over.includes(NO_CHAR)) break;
    const right = celOf(putRight(t, f, 'near', l.id), f, l).px, px = cel.px.map((v, i) => (mine(i, false) ? right[i] : v));
    if (px.every((v, i) => v === cel.px[i])) break;
    cel = { ...cel, px };
  }
  return cel;
}
/** the rows of a picture from one on */
const rowsOf = (img: Rgba, from: number, n: number): Rgba => ({ width: img.width, height: n, data: img.data.slice(from * img.width * 4, (from + n) * img.width * 4) });

/** A picture of this computer's drawn in a layer: as it is fitted to all of it, NONE where it does not reach and where it is
 *  see-through. */
export function pictureInLayer(img: Rgba, d: PaintDoc, id: string, f: number, how: PaintAdjust): Cel {
  const l = layerOf(d, id) ?? d.layers[0], made = inLayer(img, d, l, f, how);
  return how.limits ? fitted(d, f, l, made, (i, second) => (second ? made.px2! : made.px)[i] !== NONE) : made;
}
/** (the same, as it comes out of the conversion) */
function inLayer(img: Rgba, d: PaintDoc, l: PaintLayer, f: number, how: PaintAdjust): Cel {
  const was = celOf(d, f, l), g = layerGrid(d, l, was), k = fineOf(d, l), s = l.sprites, info = PAINT_MODES[d.mode], o: ConvBase = { ...how, palette: d.palette }, two = !s && fieldsOf(d) === 2;
  const bug = !s && paintKind(d) === 'picture' && CONV_MODES[d.mode as never as 'fli']?.bug;
  const fr: ConvFrame = s ? { w: g.w * k, h: g.h, left: 0, ax: s.wide ? 2 : 1, ay: s.tall ? 2 : 1, grid: [24, 21] } : paintKind(d) === 'picture' ? screenFrame(bug ? 24 : 0) : { w: d.w, h: d.h, left: 0, ax: 1, ay: 1, grid: [8, 8] };
  // (a colour that is shared, and not to be used, is left out where another can stand in its place)
  const may = (c: number, or: number): number => ((how.colors >> c) & 1 ? c : or), a = aimed(img, o, fr, true, CLEAR), one = gridOf(a, g, k, 0), other = two ? gridOf(a, g, k, 1) : null, place = s ? { x: was.x, y: was.y } : {};
  if (how.limits && s) {
    const pairs = s.pairs ?? d.mc, apart = s.mc && pairs.length > 2, part = (of: Rgba, rows: number, r: number): Uint8Array => {
      const m1 = pairs[r * 2], m2 = pairs[r * 2 + 1], { mat } = convertSprites(of, { ...o, cols: s.cols, rows, hires: s.mc ? 0 : 1, multi: s.mc ? 1 : 0, wide: s.wide, tall: s.tall, bg: d.bg, holes: false, mc1: may(m1, may(m2, m1)), mc2: may(m2, may(m1, m2)), byRow: false });
      return matCels(mat)[0].slice();
    };
    /* (more rows than a mat can have, or other colours shared in each: one at a time, when the picture is as large as they are) */
    const each = apart || s.rows > matMaxRows(s.tall), exact = how.fit === 'exact' && img.width === g.w * k && img.height === g.h;
    if (s.cols <= matMaxCols(s.wide) && (!each || exact)) {
      if (!each) return { ...place, px: hide(part(img, s.rows, 0), one.see) };
      const px = new Uint8Array(g.w * g.h);
      for (let r = 0; r < s.rows; r++) px.set(part(rowsOf(img, r * 21, 21), 1, apart ? r : 0), r * 21 * g.w);
      return { ...place, px: hide(px, one.see) };
    }
  }
  if (how.limits && !s && info.char) {
    const { pic } = convertChars(img, { ...CHAR_DEFAULTS, ...o, mode: info.char, cols: Math.min(40, d.w / 8), rows: Math.min(25, d.h / 8), bgs: [d.bg, ...d.ext.map(c => may(c, d.bg))] });
    return { px: backed(charsCel(pic), one.see, d.bg, g.w) };
  }
  if (how.limits && !s && d.format) {
    // (what is see-through is the background in the conversion: no cell has to have a colour for it)
    // (of backgrounds for each line the one most of them have: what is then too much for a line is put right afterwards)
    const back = d.bgs ? mostIn(d.bgs) : d.bg, { picture } = convertPicture(over(img, d, back), { ...o, format: d.format, bg: back, mix: how.mix }), cel = pictureCel(picture), from = bug ? 24 / info.pw : 0;
    return { px: backed(cel.px, one.see, picture.bg, g.w, from), ...(cel.px2 && other ? { px2: backed(cel.px2, other.see, picture.bg, g.w, from) } : {}) };
  }
  const c = ctxOf(o), px = free(c, one, g);
  if (!other) return { ...place, px };
  // (the second picture makes up for some of what the first is off by)
  const S = a.g.slice(), W = g.w * k, mix = clamp01(how.mix);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < W; x++) { const v = px[y * g.w + Math.floor(x / k)], i = (y * W + x) * 3; if (v !== NONE) for (let q = 0; q < 3; q++) S[i + q] = clamp01(S[i + q] + mix * (a.g[i + q] - c.L[v * 3 + q])); }
  return { px, px2: free(c, gridOf(a, g, k, 1, S), g) };
}
const mostIn = (a: Uint8Array): number => { const n = new Array<number>(16).fill(0); for (const v of a) n[v & 15]++; return n.indexOf(Math.max(...n)); };
/** a picture laid over the background's colour: nothing of it is see-through */
function over(img: Rgba, d: PaintDoc, back: number): Rgba {
  const { data } = img;
  let clear = false;
  for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 255;
  if (!clear) return img;
  const out = data.slice(), b = mixed(d.palette, back, back);
  for (let i = 0; i < out.length; i += 4) { const a = out[i + 3] / 255; if (a < 1) { for (let q = 0; q < 3; q++) out[i + q] = Math.round(out[i + q] * a + b[q] * (1 - a)); out[i + 3] = 255; } }
  return { ...img, data: out };
}
/** A picture of this computer's in the layers of a mat of sprites, which share it: the cels of all of them. */
export function pictureInMat(img: Rgba, d: PaintDoc, how: PaintAdjust): Record<string, Cel> {
  const m = d.mat!, list = [...d.layers].reverse(), { mat } = convertSprites(img, { ...how, palette: d.palette, cols: m.cols, rows: m.rows, hires: list.filter(l => !l.sprites!.mc).length, multi: list.filter(l => l.sprites!.mc).length, wide: m.wide, tall: m.tall, whole: !!m.whole, bg: d.bg, holes: true, mc1: d.mc.length > 2 ? null : d.mc[0], mc2: d.mc.length > 2 ? null : d.mc[1], byRow: false }), cels = matCels(mat);
  // (rows that share other colours than these: in the nearest they have)
  return Object.fromEntries(list.map((l, i) => [l.id, d.mc.length > 2 ? fitted(d, 0, l, { px: cels[i] }, k => cels[i][k] !== NONE) : { px: cels[i] }]));
}

/** What is drawn in a layer, or the selected part of it, adjusted and dithered. null: nothing is drawn there. */
export function adjusted(d: PaintDoc, f: number, id: string, sel: PaintSel | null, how: PaintAdjust): Cel | null {
  const l = layerOf(d, id);
  if (!l) return null;
  const was = celOf(d, f, l), g = layerGrid(d, l, was), on = sel ? selOn(sel, g) : null, in2 = sel && was.px2 ? selOn(sel, { ...g, x: g.x + 1 }) : on;
  if (!was.px.some((v, i) => v !== NONE && (!on || on[i])) && !was.px2?.some((v, i) => v !== NONE && (!in2 || in2[i]))) return null;
  const made = inLayer(layerRgba(d, l, was, on), d, l, f, { ...how, fit: 'exact', area: null }), some = (old: Uint8Array, part: Uint8Array | null, i: number): boolean => old[i] !== NONE && (!part || part[i] > 0);
  const put = (old: Uint8Array, now: Uint8Array, part: Uint8Array | null) => old.map((v, i) => (!some(old, part, i) || now[i] === NONE ? v : now[i])), cel: Cel = { ...was, px: put(was.px, made.px, on), ...(was.px2 ? { px2: put(was.px2, made.px2 ?? made.px, in2) } : {}) };
  return how.limits ? fitted(d, f, l, cel, (i, second) => (second ? some(was.px2!, in2, i) : some(was.px, on, i))) : cel;
}
/** the same as a document: several frames in one go */
export function adjustFrames(d: PaintDoc, frames: readonly number[], id: string, sel: PaintSel | null, how: PaintAdjust): PaintDoc {
  return frames.reduce((n, f) => { const c = adjusted(d, f, id, sel, how); return c ? withCel(n, f, id, c) : n; }, d);
}
