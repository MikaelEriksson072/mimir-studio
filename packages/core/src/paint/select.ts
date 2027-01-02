/* =====================================================================
 * Selections in Paint (spec 10.12), and what is cut out with them: moved, turned, made larger or smaller, turned over, and put
 * in another layer, whose pixels may have another size.
 *
 * A selection is in the screen's pixels, over the border too, so that it is the same for every layer.
 * ===================================================================== */
import { ellipsePixels, polygonPixels, type Point } from './draw';
import { NONE, type Cel, type Grid } from './doc';

/** the screen's pixels from (x, y) on, w × h of them: 1 where it is selected */
export interface PaintSel { x: number; y: number; w: number; h: number; on: Uint8Array }
export type SelHow = 'new' | 'add' | 'less' | 'both';

/** the same with nothing but what is selected around it; null: nothing is */
export function trimSel(s: PaintSel): PaintSel | null {
  let x0 = s.w, y0 = s.h, x1 = 0, y1 = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.on[y * s.w + x]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
  if (x1 <= x0) return null;
  if (!x0 && !y0 && x1 === s.w && y1 === s.h) return s;
  const w = x1 - x0, h = y1 - y0, on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) on.set(s.on.subarray((y + y0) * s.w + x0, (y + y0) * s.w + x0 + w), y * w);
  return { x: s.x + x0, y: s.y + y0, w, h, on };
}
export const rectSel = (x: number, y: number, w: number, h: number): PaintSel | null => (w > 0 && h > 0 ? { x, y, w, h, on: new Uint8Array(w * h).fill(1) } : null);
/** the pixels of a layer that `mask` has, each as many of the screen's as it covers */
export function gridSel(g: Grid, mask: Uint8Array): PaintSel | null {
  const w = g.w * g.pw, h = g.h * g.ph, on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) on[y * w + x] = mask[Math.floor(y / g.ph) * g.w + Math.floor(x / g.pw)];
  return trimSel({ x: g.x, y: g.y, w, h, on });
}
/** a rectangle, an ellipse or a shape drawn by hand, in a layer's pixels: so it has none of them in half */
export function shapeSel(g: Grid, shape: 'rect' | 'ellipse' | 'free', at: readonly Point[]): PaintSel | null {
  const xs = at.map(p => p[0]), ys = at.map(p => p[1]), x0 = Math.floor(Math.min(...xs)), y0 = Math.floor(Math.min(...ys)), x1 = Math.ceil(Math.max(...xs)), y1 = Math.ceil(Math.max(...ys)), w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h), plot = (x: number, y: number) => { if (x >= x0 && x <= x1 && y >= y0 && y <= y1) mask[(y - y0) * w + x - x0] = 1; };
  if (shape === 'rect') mask.fill(1); else if (shape === 'ellipse') ellipsePixels(x0, y0, x1, y1, true, plot); else polygonPixels(at, true, plot);
  return gridSel({ w, h, pw: g.pw, ph: g.ph, x: g.x + x0 * g.pw, y: g.y + y0 * g.ph }, mask);
}
/** two selections as one */
export function joinSel(a: PaintSel | null, b: PaintSel | null, how: SelHow): PaintSel | null {
  if (how === 'new') return b;
  if (!a) return how === 'add' ? b : null;
  if (!b) return how === 'both' ? null : a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.max(a.x + a.w, b.x + b.w) - x, h = Math.max(a.y + a.h, b.y + b.h) - y, on = new Uint8Array(w * h), at = (s: PaintSel, px: number, py: number) => (px >= s.x && py >= s.y && px < s.x + s.w && py < s.y + s.h ? s.on[(py - s.y) * s.w + px - s.x] : 0);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = at(a, x + i, y + j), q = at(b, x + i, y + j); on[j * w + i] = how === 'add' ? p | q : how === 'less' ? p & (q ^ 1) : p & q; }
  return trimSel({ x, y, w, h, on });
}
export function invertSel(s: PaintSel | null, room: { x: number; y: number; w: number; h: number }): PaintSel | null { return joinSel(rectSel(room.x, room.y, room.w, room.h), s, 'less'); }
/** larger by a pixel around it, or smaller; `n` times */
export function growSel(s: PaintSel, n: number, step: { pw: number; ph: number } = { pw: 1, ph: 1 }): PaintSel | null {
  const k = Math.abs(n), { pw, ph } = step, w = s.w + 2 * k * pw, h = s.h + 2 * k * ph;
  let on = new Uint8Array(w * h);
  for (let y = 0; y < s.h; y++) on.set(s.on.subarray(y * s.w, (y + 1) * s.w), (y + k * ph) * w + k * pw);
  for (let i = 0; i < k; i++) {
    const was = on, next = new Uint8Array(w * h), at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? was[y * w + x] : 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = at(x, y), around = [at(x - pw, y), at(x + pw, y), at(x, y - ph), at(x, y + ph)]; next[y * w + x] = n > 0 ? +(a || around.some(v => v)) : +(a && around.every(v => v)); }
    on = next;
  }
  return trimSel({ x: s.x - k * pw, y: s.y - k * ph, w, h, on });
}
/** the edge of it alone */
export function edgeSel(s: PaintSel, step: { pw: number; ph: number }): PaintSel | null { return joinSel(s, growSel(s, -1, step), 'less'); }

const grids = new WeakMap<PaintSel, { g: Grid; on: Uint8Array }>();
/** the pixels of a layer that are selected: those whose middle is. null: all of them (nothing is selected) */
export function selOn(s: PaintSel | null, g: Grid): Uint8Array | null {
  if (!s) return null;
  const had = grids.get(s);
  if (had && had.g.w === g.w && had.g.h === g.h && had.g.x === g.x && had.g.y === g.y && had.g.pw === g.pw && had.g.ph === g.ph) return had.on;
  const on = new Uint8Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) { const sy = g.y + y * g.ph + (g.ph >> 1) - s.y; if (sy < 0 || sy >= s.h) continue; for (let x = 0; x < g.w; x++) { const sx = g.x + x * g.pw + (g.pw >> 1) - s.x; if (sx >= 0 && sx < s.w) on[y * g.w + x] = s.on[sy * s.w + sx]; } }
  grids.set(s, { g, on });
  return on;
}
/** its outline, as lines of the screen's pixels' edges: [x0, y0, x1, y1], each level or upright */
export function selEdges(s: PaintSel): [number, number, number, number][] {
  const out: [number, number, number, number][] = [], at = (x: number, y: number) => (x >= 0 && y >= 0 && x < s.w && y < s.h ? s.on[y * s.w + x] : 0);
  for (let y = 0; y <= s.h; y++) for (let x = 0, from = -1; x <= s.w; x++) { const e = x < s.w && at(x, y) !== at(x, y - 1); if (e && from < 0) from = x; if (!e && from >= 0) { out.push([s.x + from, s.y + y, s.x + x, s.y + y]); from = -1; } }
  for (let x = 0; x <= s.w; x++) for (let y = 0, from = -1; y <= s.h; y++) { const e = y < s.h && at(x, y) !== at(x - 1, y); if (e && from < 0) from = y; if (!e && from >= 0) { out.push([s.x + x, s.y + from, s.x + x, s.y + y]); from = -1; } }
  return out;
}

// ---- what is cut out ----------------------------------------------------------------------------------------------
/** a piece of a picture, in pixels of pw × ph of the screen's, from (x, y) on */
export interface Piece { g: Grid; px: Uint8Array; px2?: Uint8Array }
/** What a layer has where it is selected (all of it that is drawn, when nothing is). */
export function liftPiece(cel: Cel, g: Grid, s: PaintSel | null): Piece | null {
  const on = selOn(s, g), hit = (i: number) => (!on || on[i]) && (cel.px[i] !== NONE || (cel.px2 && cel.px2[i] !== NONE));
  let x0 = g.w, y0 = g.h, x1 = 0, y1 = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (hit(y * g.w + x)) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
  if (x1 <= x0) return null;
  const w = x1 - x0, h = y1 - y0, cut = (px: Uint8Array) => { const out = new Uint8Array(w * h).fill(NONE); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * g.w + x + x0; if (!on || on[i]) out[y * w + x] = px[i]; } return out; };
  return { g: { w, h, pw: g.pw, ph: g.ph, x: g.x + x0 * g.pw, y: g.y + y0 * g.ph }, px: cut(cel.px), ...(cel.px2 ? { px2: cut(cel.px2) } : {}) };
}
/** the layer without what is selected */
export function clearSel(cel: Cel, g: Grid, s: PaintSel | null, to = NONE): Cel {
  const on = selOn(s, g), gone = (px: Uint8Array) => px.map((v, i) => (!on || on[i] ? to : v));
  return { ...cel, px: gone(cel.px), ...(cel.px2 ? { px2: gone(cel.px2) } : {}) };
}
/** a piece put in a layer: for each of its pixels the one of the piece at its middle. `under`: only where there is nothing */
export function putPiece(cel: Cel, g: Grid, p: Piece, o: { under?: boolean; on?: Uint8Array | null } = {}): Cel {
  const put = (was: Uint8Array, px: Uint8Array): Uint8Array => {
    const out = was.slice();
    for (let y = 0; y < g.h; y++) {
      const sy = Math.floor((g.y + (y + 0.5) * g.ph - p.g.y) / p.g.ph);
      if (sy < 0 || sy >= p.g.h) continue;
      for (let x = 0; x < g.w; x++) {
        const sx = Math.floor((g.x + (x + 0.5) * g.pw - p.g.x) / p.g.pw), i = y * g.w + x;
        if (sx < 0 || sx >= p.g.w || (o.under && was[i] !== NONE) || (o.on && !o.on[i])) continue;
        const v = px[sy * p.g.w + sx];
        if (v !== NONE) out[i] = v;
      }
    }
    return out;
  };
  return { ...cel, px: put(cel.px, p.px), ...(cel.px2 ? { px2: put(cel.px2, p.px2 ?? p.px) } : {}) };
}
export const movePiece = (p: Piece, dx: number, dy: number): Piece => ({ ...p, g: { ...p.g, x: p.g.x + dx, y: p.g.y + dy } });
const each = (p: Piece, f: (px: Uint8Array) => Uint8Array, g: Partial<Grid> = {}): Piece => ({ g: { ...p.g, ...g }, px: f(p.px), ...(p.px2 ? { px2: f(p.px2) } : {}) });
export function flipPiece(p: Piece, across: boolean): Piece {
  const { w, h } = p.g;
  return each(p, px => { const out = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = px[across ? y * w + w - 1 - x : (h - 1 - y) * w + x]; return out; });
}
/** how a piece is changed: `sx`, `sy` times as large, turned `turn` (radians, clockwise), slanted */
export interface PieceTurn { sx: number; sy: number; turn: number; slant: number }
/** Made larger or smaller and turned around its middle. Edges stay whole: it is first made eight times as large, so that
 *  slanted lines stay lines, and then each pixel takes the one at its middle (as RotSprite does). */
export function turnPiece(p: Piece, t: PieceTurn): Piece {
  const quarter = Math.round(t.turn / (Math.PI / 2));
  if (t.sx === 1 && t.sy === 1 && !t.slant && Math.abs(t.turn) < 1e-6) return p;
  const { pw, ph } = p.g, W = p.g.w * pw, H = p.g.h * ph, cos = Math.cos(t.turn), sin = Math.sin(t.turn), even = Math.abs(t.turn - quarter * (Math.PI / 2)) < 1e-6 && !t.slant;
  /* the corners, turned: how large the new one is */
  const at = (x: number, y: number): [number, number] => { const u = (x - W / 2) * t.sx + (y - H / 2) * t.sy * t.slant, v = (y - H / 2) * t.sy; return [u * cos - v * sin, u * sin + v * cos]; };
  const cs = [at(0, 0), at(W, 0), at(0, H), at(W, H)], x0 = Math.min(...cs.map(c => c[0])), x1 = Math.max(...cs.map(c => c[0])), y0 = Math.min(...cs.map(c => c[1])), y1 = Math.max(...cs.map(c => c[1]));
  const w = Math.max(1, Math.min(800, Math.round((x1 - x0) / pw))), h = Math.max(1, Math.min(600, Math.round((y1 - y0) / ph))), mx = p.g.x + W / 2, my = p.g.y + H / 2, gx = Math.round((mx - (w * pw) / 2) / pw) * pw, gy = Math.round((my - (h * ph) / 2) / ph) * ph;
  const turned = (px: Uint8Array): Uint8Array => {
    const k = even || p.g.w * p.g.h > 30000 ? 1 : 8, big = k === 1 ? px : scale2x(scale2x(scale2x(px, p.g.w, p.g.h), p.g.w * 2, p.g.h * 2), p.g.w * 4, p.g.h * 4), bw = p.g.w * k, bh = p.g.h * k, out = new Uint8Array(w * h).fill(NONE);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) * pw - (w * pw) / 2, v = (y + 0.5) * ph - (h * ph) / 2, a = u * cos + v * sin, b = -u * sin + v * cos, sy = b / (t.sy || 1e-6), sx = (a - b * t.slant) / (t.sx || 1e-6);
      const ix = Math.floor(((sx + W / 2) / pw) * k), iy = Math.floor(((sy + H / 2) / ph) * k);
      if (ix >= 0 && iy >= 0 && ix < bw && iy < bh) out[y * w + x] = big[iy * bw + ix];
    }
    return out;
  };
  return each(p, turned, { w, h, x: gx, y: gy });
}
/** twice as large, slanted edges smoothed (Scale2x) */
export function scale2x(px: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4), W = w * 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, e = px[i], b = y ? px[i - w] : e, d = x ? px[i - 1] : e, f = x < w - 1 ? px[i + 1] : e, n = y < h - 1 ? px[i + w] : e, o = y * 2 * W + x * 2, go = b !== n && d !== f;
    out[o] = go && d === b ? d : e; out[o + 1] = go && b === f ? f : e; out[o + W] = go && d === n ? d : e; out[o + W + 1] = go && n === f ? f : e;
  }
  return out;
}
/** the colours of a piece changed, each to what `to` has for it */
export const recolour = (cel: Cel, to: ArrayLike<number>, on: Uint8Array | null = null): Cel => { const f = (px: Uint8Array) => px.map((v, i) => (v === NONE || (on && !on[i]) ? v : to[v])); return { ...cel, px: f(cel.px), ...(cel.px2 ? { px2: f(cel.px2) } : {}) }; };
