/* =====================================================================
 * Animation in Paint (spec 10.12): which frame is shown when, and what is made over several frames at once: a piece that moves
 * along a line, sprites that go from one place to another, colours that go round, a layer that fades, rolls or waves.
 *
 * Time is in fiftieths of a second, a PAL screen each: a frame is shown so many of them.
 * ===================================================================== */
import { thresholdOf, type ConvPalette } from '../c64/picture-convert';
import { celOf, clipRound, layerGrid, layerOf, NONE, withCels, type Cel, type Grid, type PaintClip, type PaintDoc } from './doc';
import { shaded } from './palette';
import { clearSel, liftPiece, movePiece, putPiece, recolour, selOn, turnPiece, type PaintSel } from './select';

/** PAL's screens a second */
export const PAL_HZ = 50;
/** the frames that are played, in their order, and whether they begin again */
export function playOrder(d: PaintDoc, clip: PaintClip | null): { frames: number[]; loop: boolean } {
  const c = clip ?? { from: 0, to: d.frames.length - 1, way: 'loop' as const };
  return { frames: clipRound({ from: Math.max(0, c.from), to: Math.min(d.frames.length - 1, c.to), way: c.way }), loop: c.way !== 'once' };
}
/** the place in `order` that is shown after `t` fiftieths of a second */
export function frameAt(d: PaintDoc, order: readonly number[], t: number, loop: boolean): number {
  const all = order.reduce((n, f) => n + d.frames[f].ticks, 0);
  let left = loop ? ((t % all) + all) % all : t;
  for (let i = 0; i < order.length; i++) { left -= d.frames[order[i]].ticks; if (left < 0) return i; }
  return order.length - 1;
}

// ---- how something goes from one end to the other -----------------------------------------------------------------
export type Ease = 'even' | 'in' | 'out' | 'inout' | 'bounce' | 'back' | 'there';
export const EASES: readonly { value: Ease; label: string }[] = [
  { value: 'even', label: 'Evenly' }, { value: 'inout', label: 'Slowly at both ends' }, { value: 'in', label: 'Slowly at first' }, { value: 'out', label: 'Slowly at last' }, { value: 'bounce', label: 'Bouncing at the end' }, { value: 'back', label: 'A little too far and back' }, { value: 'there', label: 'There and back' },
];
export function eased(e: Ease, t: number): number {
  switch (e) {
    case 'even': return t;
    case 'in': return t * t;
    case 'out': return 1 - (1 - t) * (1 - t);
    case 'inout': return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
    case 'back': { const c = 1.70158, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }
    case 'there': return t < 0.5 ? 2 * t : 2 - 2 * t;
    case 'bounce': { const n = 7.5625, k = 2.75; if (t < 1 / k) return n * t * t; if (t < 2 / k) return n * (t - 1.5 / k) ** 2 + 0.75; if (t < 2.5 / k) return n * (t - 2.25 / k) ** 2 + 0.9375; return n * (t - 2.625 / k) ** 2 + 0.984375; }
  }
}

/** Sprites that go from where they are in the first of the frames to where they are in the last. */
export function tweenSprites(d: PaintDoc, id: string, from: number, to: number, ease: Ease): PaintDoc {
  const l = layerOf(d, id);
  if (!l?.sprites || to <= from) return d;
  const a = layerGrid(d, l, celOf(d, from, l)), b = layerGrid(d, l, celOf(d, to, l)), base = l.still ? { ...d, layers: d.layers.map(x => (x === l ? { ...l, still: false } : x)) } : d;
  return withCels(base, id, Array.from({ length: to - from + 1 }, (_, i) => { const t = eased(ease, i / (to - from)); return [from + i, { ...celOf(base, from + i, l), x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) }] as const; }));
}
/** What is selected in the first of the frames moved over them all, to (dx, dy) of the screen's pixels further on in the last,
 *  turned and made larger on the way: in each frame it is put on what that frame has there. */
export function tweenPiece(d: PaintDoc, id: string, from: number, to: number, sel: PaintSel | null, o: { dx: number; dy: number; turn?: number; size?: number; ease: Ease; /** it is left where it was too */ keep?: boolean }): PaintDoc {
  const l = layerOf(d, id);
  if (!l || to <= from) return d;
  const first = celOf(d, from, l), g = layerGrid(d, l, first), piece = liftPiece(first, g, sel);
  if (!piece) return d;
  const base = l.still ? { ...d, layers: d.layers.map(x => (x === l ? { ...l, still: false } : x)) } : d;
  return withCels(base, id, Array.from({ length: to - from + 1 }, (_, i) => {
    const t = eased(o.ease, i / (to - from)), cel = celOf(base, from + i, l), size = 1 + ((o.size ?? 1) - 1) * t, turned = turnPiece(piece, { sx: size, sy: size, turn: (o.turn ?? 0) * t, slant: 0 });
    // (a frame that has the same as the first has it taken away; one that has something else there keeps that)
    const was = o.keep || !(cel.px === first.px || i === 0) ? cel : clearSel(cel, g, sel);
    return [from + i, putPiece(was, layerGrid(d, l, cel), movePiece(turned, Math.round((o.dx * t) / g.pw) * g.pw, Math.round((o.dy * t) / g.ph) * g.ph))] as const;
  }));
}

// ---- effects ------------------------------------------------------------------------------------------------------
export type PaintEffect = 'cycle' | 'fadeout' | 'fadein' | 'dissolveout' | 'dissolvein' | 'wipe' | 'roll' | 'wave' | 'ripple' | 'shake' | 'turn' | 'grow' | 'flash' | 'bob';
export interface EffectHow {
  /** how strong: pixels, or turns, or times as large; each effect says which */
  amount: number;
  /** rolls and wipes: which way, in the screen's pixels' directions */
  dx: number; dy: number;
  /** how many times it goes round over the frames */
  rounds: number;
  /** colours that go round, in their order */
  colours: readonly number[];
  ease: Ease;
}
export interface EffectInfo { value: PaintEffect; label: string; what: string; /** the last frame goes into the first */ round: boolean; amount?: { label: string; min: number; max: number; step: number; start: number }; way?: boolean; rounds?: boolean; colours?: boolean; ease?: boolean }
export const PAINT_EFFECTS: readonly EffectInfo[] = [
  { value: 'cycle', label: 'Colours go round', what: 'each of the colours becomes the next one of the row: water, fire and lights', round: true, rounds: true, colours: true },
  { value: 'fadein', label: 'Fade in', what: 'from black, shade by shade', round: false, ease: true },
  { value: 'fadeout', label: 'Fade out', what: 'to black, shade by shade', round: false, ease: true },
  { value: 'dissolvein', label: 'Dissolve in', what: 'dot by dot, in the order of a dither', round: false, ease: true },
  { value: 'dissolveout', label: 'Dissolve out', what: 'away, dot by dot, in the order of a dither', round: false, ease: true },
  { value: 'wipe', label: 'Wipe in', what: 'from one side to the other', round: false, way: true, ease: true },
  { value: 'roll', label: 'Roll', what: 'out at one side and in at the other', round: true, way: true, rounds: true },
  { value: 'wave', label: 'Wave', what: 'each line to and fro, like a flag', round: true, amount: { label: 'Pixels', min: 1, max: 32, step: 1, start: 4 }, rounds: true },
  { value: 'ripple', label: 'Ripple', what: 'each column up and down, like water', round: true, amount: { label: 'Pixels', min: 1, max: 32, step: 1, start: 3 }, rounds: true },
  { value: 'bob', label: 'Bob', what: 'all of it up and down', round: true, amount: { label: 'Pixels', min: 1, max: 64, step: 1, start: 4 }, rounds: true },
  { value: 'shake', label: 'Shake', what: 'a few pixels here and there, less and less', round: false, amount: { label: 'Pixels', min: 1, max: 24, step: 1, start: 4 } },
  { value: 'turn', label: 'Turn round', what: 'around the middle of what is drawn', round: true, rounds: true },
  { value: 'grow', label: 'Grow', what: 'from nothing, or from this much of its size', round: false, amount: { label: 'From', min: 0, max: 3, step: 0.05, start: 0.1 }, ease: true },
  { value: 'flash', label: 'Flash', what: 'every second frame in one colour', round: true, colours: true },
];
const wrap = (v: number, n: number) => ((v % n) + n) % n;
/** a cel moved around in itself, each row or column its own way */
function shifted(cel: Cel, g: Grid, by: (x: number, y: number) => [number, number], round: boolean, on: Uint8Array | null): Cel {
  const f = (px: Uint8Array): Uint8Array => {
    const out = new Uint8Array(px.length);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const i = y * g.w + x;
      if (on && !on[i]) { out[i] = px[i]; continue; }
      const [dx, dy] = by(x, y), sx = round ? wrap(x - dx, g.w) : x - dx, sy = round ? wrap(y - dy, g.h) : y - dy, k = sy * g.w + sx;
      out[i] = sx < 0 || sy < 0 || sx >= g.w || sy >= g.h || (on && !on[k]) ? NONE : px[k];
    }
    return out;
  };
  return { ...cel, px: f(cel.px), ...(cel.px2 ? { px2: f(cel.px2) } : {}) };
}
/** a layer's cel in frame `k` of `n` of an effect */
export function effectCel(cel: Cel, g: Grid, p: ConvPalette, effect: PaintEffect, k: number, n: number, o: EffectHow, sel: PaintSel | null = null): Cel {
  const on = selOn(sel, g), line = n > 1 ? k / (n - 1) : 1, t = eased(o.ease, line), turn = k / n, px = Math.round;
  /** how much of it there is, in the order of a dither */
  const part = (much: number): Cel => { const th = thresholdOf('bayer8'), f = (a: Uint8Array) => a.map((v, i) => ((on && !on[i]) || v === NONE || much > th(i % g.w, Math.floor(i / g.w)) ? v : NONE)); return { ...cel, px: f(cel.px), ...(cel.px2 ? { px2: f(cel.px2) } : {}) }; };
  const dim = (much: number): Cel => recolour(cel, Array.from({ length: 16 }, (_, c) => { let v = c; for (let i = 0; i < 8; i++) if (i < px((1 - much) * 7)) v = shaded(p, v, -1); return much <= 0 ? 0 : v; }), on);
  switch (effect) {
    case 'cycle': { const m = o.colours.length, by = m ? px(turn * o.rounds * m) : 0, to = Array.from({ length: 16 }, (_, c) => { const i = o.colours.indexOf(c); return i < 0 ? c : o.colours[wrap(i + by, m)]; }); return recolour(cel, to, on); }
    case 'flash': return k & 1 ? recolour(cel, new Array(16).fill(o.colours[0] ?? 1), on) : cel;
    case 'fadein': return dim(t);
    case 'fadeout': return dim(1 - t);
    case 'dissolvein': return part(t);
    case 'dissolveout': return part(1 - t);
    case 'wipe': {
      const sx = Math.sign(o.dx), sy = Math.sign(o.dy), at = (x: number, y: number) => { const u = sx > 0 ? (x + 0.5) / g.w : sx < 0 ? 1 - (x + 0.5) / g.w : 0, v = sy > 0 ? (y + 0.5) / g.h : sy < 0 ? 1 - (y + 0.5) / g.h : 0; return sx && sy ? (u + v) / 2 : u + v; }, f = (a: Uint8Array) => a.map((v, i) => ((on && !on[i]) || at(i % g.w, Math.floor(i / g.w)) < t ? v : NONE));
      return { ...cel, px: f(cel.px), ...(cel.px2 ? { px2: f(cel.px2) } : {}) };
    }
    case 'roll': { const s = sel ? boxIn(g, sel) : { x: 0, y: 0, w: g.w, h: g.h }, dx = px(Math.sign(o.dx) * turn * o.rounds * s.w), dy = px(Math.sign(o.dy) * turn * o.rounds * s.h); return sel ? rolled(cel, g, s, dx, dy) : shifted(cel, g, () => [dx, dy], true, null); }
    case 'wave': return shifted(cel, g, (_x, y) => [px((Math.sin((y * g.ph) / 11 + turn * o.rounds * 2 * Math.PI) * o.amount) / g.pw), 0], false, on);
    case 'ripple': return shifted(cel, g, x => [0, px((Math.sin((x * g.pw) / 13 + turn * o.rounds * 2 * Math.PI) * o.amount) / g.ph)], false, on);
    case 'bob': { const dy = px((Math.sin(turn * o.rounds * 2 * Math.PI) * o.amount) / g.ph); return shifted(cel, g, () => [0, dy], false, on); }
    case 'shake': { const a = o.amount * (1 - line), r = (q: number) => Math.sin(q * 12.9898 + 78.233) * 43758.5453, f = (q: number) => (r(q) - Math.floor(r(q))) * 2 - 1; return shifted(cel, g, () => [px((f(k + 1) * a) / g.pw), px((f(k + 101) * a) / g.ph)], false, on); }
    case 'turn': case 'grow': {
      const piece = liftPiece(cel, g, sel);
      if (!piece) return cel;
      const size = effect === 'grow' ? Math.max(0.02, o.amount + (1 - o.amount) * t) : 1;
      return putPiece(clearSel(cel, g, sel), g, turnPiece(piece, { sx: size, sy: size, turn: effect === 'turn' ? turn * o.rounds * 2 * Math.PI : 0, slant: 0 }));
    }
  }
}
/** the box around what is selected, as far as the layer goes: in its pixels */
function boxIn(g: Grid, s: PaintSel): { x: number; y: number; w: number; h: number } {
  const in0 = (v: number, n: number) => Math.max(0, Math.min(n, Math.round(v))), x = in0((s.x - g.x) / g.pw, g.w), y = in0((s.y - g.y) / g.ph, g.h);
  return { x, y, w: in0((s.x + s.w - g.x) / g.pw, g.w) - x, h: in0((s.y + s.h - g.y) / g.ph, g.h) - y };
}
/** a part of a cel rolled around in itself */
function rolled(cel: Cel, g: Grid, { x: x0, y: y0, w, h }: { x: number; y: number; w: number; h: number }, dx: number, dy: number): Cel {
  if (w < 1 || h < 1) return cel;
  const f = (px: Uint8Array) => { const out = px.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[(y0 + y) * g.w + x0 + x] = px[(y0 + wrap(y - dy, h)) * g.w + x0 + wrap(x - dx, w)]; return out; };
  return { ...cel, px: f(cel.px), ...(cel.px2 ? { px2: f(cel.px2) } : {}) };
}
/** An effect over the frames from `from` to `to`, on what each of them has in the layer. */
export function effectFrames(d: PaintDoc, id: string, from: number, to: number, effect: PaintEffect, o: EffectHow, sel: PaintSel | null = null): PaintDoc {
  const l = layerOf(d, id), n = to - from + 1;
  if (!l || n < 1) return d;
  const base = l.still ? { ...d, layers: d.layers.map(x => (x === l ? { ...l, still: false } : x)) } : d;
  return withCels(base, id, Array.from({ length: n }, (_, k) => { const cel = celOf(base, from + k, l); return [from + k, effectCel(cel, layerGrid(d, l, cel), d.palette, effect, k, n, o, sel)] as const; }));
}
