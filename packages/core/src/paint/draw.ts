/* =====================================================================
 * Drawing in Paint (spec 10.12): lines, curves, shapes, fills, gradients and brushes, as the pixels of a layer they touch.
 *
 * A stroke is drawn in a sheet of its own (Stroke) and put on the layer when it is seen: so the same pixel drawn twice is
 * drawn once, a shape that is still pulled out is drawn anew each time, and the cell rules (compile.ts) see the layer as it
 * was before.
 *
 * An ink is a colour, or two mixed: as a pattern of dots, or, in the modes that show two pictures in turn, one in each.
 * ===================================================================== */
import { thresholdOf, type ConvDither } from '../c64/picture-convert';
import { NONE, type Cel, type Grid } from './doc';

/** a pixel of a stroke that nothing was drawn in */
export const UNTOUCHED = 254;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** What is drawn with: `a`, and with it `b` (null: `a` alone), so much of it as `share` says, in the order of `pattern`;
 *  'fields': `a` in the first of two pictures shown in turn and `b` in the second. Either can be NONE: nothing. */
export type InkPattern = Exclude<ConvDither, 'none' | 'floyd' | 'atkinson' | 'jarvis' | 'stucki' | 'sierra'> | 'fields';
export interface Ink { a: number; b: number | null; share: number; pattern: InkPattern }
export const INK_PATTERNS: readonly { value: InkPattern; label: string }[] = [
  { value: 'bayer4', label: 'Bayer 4 × 4' }, { value: 'bayer2', label: 'Bayer 2 × 2' }, { value: 'bayer8', label: 'Bayer 8 × 8' }, { value: 'checker', label: 'Checkerboard' }, { value: 'lines', label: 'Lines' }, { value: 'noise', label: 'Noise' }, { value: 'fields', label: 'Interlace: one in each picture' },
];
export const plainInk = (a: number): Ink => ({ a, b: null, share: 0.5, pattern: 'bayer4' });
/** what an ink has in a pixel, of each of the two pictures */
export function inkAt(k: Ink, two: boolean): (x: number, y: number, field: 0 | 1) => number {
  const { a, b, share } = k;
  if (b == null || b === a) return () => a;
  if (k.pattern === 'fields') return two ? (_x, _y, f) => (f ? b : a) : (x, y) => ((x + y) & 1 ? b : a);
  const t = thresholdOf(k.pattern);
  return (x, y) => (share > t(x, y) ? b : a);
}

// ---- a stroke -----------------------------------------------------------------------------------------------------
export class Stroke {
  readonly a: Uint8Array; readonly b: Uint8Array | null;
  x0 = Infinity; y0 = Infinity; x1 = 0; y1 = 0;
  constructor(readonly g: Grid, two: boolean) { const n = g.w * g.h; this.a = new Uint8Array(n).fill(UNTOUCHED); this.b = two ? new Uint8Array(n).fill(UNTOUCHED) : null; }
  get empty(): boolean { return this.x1 <= this.x0; }
  put(x: number, y: number, a: number, b = a): void {
    const { g } = this;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) return;
    const i = y * g.w + x;
    this.a[i] = a; if (this.b) this.b[i] = b;
    if (x < this.x0) this.x0 = x; if (x >= this.x1) this.x1 = x + 1; if (y < this.y0) this.y0 = y; if (y >= this.y1) this.y1 = y + 1;
  }
  /** in one of the two pictures alone (a mode with one has only the first) */
  one(f: 0 | 1, x: number, y: number, c: number): void {
    const { g } = this, to = f ? this.b : this.a;
    if (!to || x < 0 || y < 0 || x >= g.w || y >= g.h) return;
    to[y * g.w + x] = c;
    if (x < this.x0) this.x0 = x; if (x >= this.x1) this.x1 = x + 1; if (y < this.y0) this.y0 = y; if (y >= this.y1) this.y1 = y + 1;
  }
  has(x: number, y: number): boolean { return this.a[y * this.g.w + x] !== UNTOUCHED || (!!this.b && this.b[y * this.g.w + x] !== UNTOUCHED); }
  /** as if nothing was drawn */
  clear(): void { if (this.empty) return; for (let y = this.y0; y < this.y1; y++) { this.a.fill(UNTOUCHED, y * this.g.w + this.x0, y * this.g.w + this.x1); this.b?.fill(UNTOUCHED, y * this.g.w + this.x0, y * this.g.w + this.x1); } this.x0 = this.y0 = Infinity; this.x1 = this.y1 = 0; }
  get box(): { x0: number; y0: number; x1: number; y1: number } { return this.empty ? { x0: 0, y0: 0, x1: 0, y1: 0 } : { x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1 }; }
}
export interface StrokeHow {
  /** the pixels that may be drawn in (1), of the layer's */
  sel?: Uint8Array | null;
  /** only where the layer has something already */
  lock?: boolean;
  /** only where it has nothing */
  under?: boolean;
  /** only where it has this colour */
  only?: number | null;
  /** one of the two pictures alone */
  field?: 0 | 1 | null;
}
/** the layer with a stroke on it */
export function strokeCel(base: Cel, s: Stroke, o: StrokeHow = {}): Cel {
  if (s.empty) return base;
  const { w } = s.g, on = (was: Uint8Array, a: Uint8Array): Uint8Array => {
    let out: Uint8Array | null = null;
    for (let y = s.y0; y < s.y1; y++) for (let x = s.x0; x < s.x1; x++) {
      const i = y * w + x, v = a[i];
      if (v === UNTOUCHED || v === was[i] || (o.sel && !o.sel[i]) || (o.lock && was[i] === NONE) || (o.under && was[i] !== NONE) || (o.only != null && was[i] !== o.only)) continue;
      (out ??= was.slice())[i] = v;
    }
    return out ?? was;
  };
  const px = o.field === 1 ? base.px : on(base.px, s.a), px2 = base.px2 && (o.field === 0 ? base.px2 : on(base.px2, s.b ?? s.a));
  return px === base.px && px2 === base.px2 ? base : { ...base, px, ...(px2 ? { px2 } : {}) };
}

// ---- lines and shapes, in a layer's pixels ------------------------------------------------------------------------
export type Plot = (x: number, y: number) => void;
/** a line from one pixel to another, both with it (`skip`: without the first) */
export function linePixels(x0: number, y0: number, x1: number, y1: number, plot: Plot, skip = false): void {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy, first = true;
  for (;;) {
    if (!first || !skip) plot(x0, y0);
    first = false;
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * e;
    if (e2 >= dy) { e += dy; x0 += sx; }
    if (e2 <= dx) { e += dx; y0 += sy; }
  }
}
/** An ellipse in the box from (x0, y0) to (x1, y1), both with it: its edge, or all of it row by row. */
export function ellipsePixels(x0: number, y0: number, x1: number, y1: number, fill: boolean, plot: Plot): void {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  const w = x1 - x0 + 1, h = y1 - y0 + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  /** how far to each side a row goes: from the middle of its pixels */
  const reach = (y: number): number => { const t = (y - cy) / (h / 2), r = 1 - t * t; return r <= 0 ? 0 : Math.sqrt(r) * (w / 2); };
  const span = (y: number): [number, number] => { const r = reach(y); let a = Math.ceil(cx - r), b = Math.floor(cx + r); if (a > b) { a = Math.floor(cx); b = Math.ceil(cx); } return [Math.max(x0, a), Math.min(x1, b)]; };
  for (let y = y0; y <= y1; y++) {
    const [a, b] = span(y);
    if (fill || y === y0 || y === y1) { for (let x = a; x <= b; x++) plot(x, y); continue; }
    // (the edge: as far in as the row nearer the end begins, so that it has no holes)
    const [na, nb] = span(y < cy ? y - 1 : y + 1), ia = Math.max(a, na - 1), ib = Math.min(b, nb + 1);
    for (let x = a; x <= Math.min(ia, b); x++) plot(x, y);
    for (let x = Math.max(ib, ia + 1); x <= b; x++) plot(x, y);
  }
}
export function rectPixels(x0: number, y0: number, x1: number, y1: number, fill: boolean, plot: Plot, round = 0): void {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  const r = Math.min(round, Math.floor((x1 - x0) / 2), Math.floor((y1 - y0) / 2));
  /** how far in a row begins, for corners that are round */
  const inset = (y: number): number => { const d = y - y0 < r ? r - (y - y0) : y1 - y < r ? r - (y1 - y) : 0; return d ? r - Math.round(Math.sqrt(Math.max(0, r * r - (d - 0.5) * (d - 0.5)))) : 0; };
  for (let y = y0; y <= y1; y++) {
    const a = x0 + inset(y), b = x1 - inset(y);
    if (fill || y === y0 || y === y1) { for (let x = a; x <= b; x++) plot(x, y); continue; }
    const n = y < (y0 + y1) / 2 ? y - 1 : y + 1, e = Math.max(a, x0 + inset(n) - 1), f = Math.min(b, x1 - inset(n) + 1);
    for (let x = a; x <= e; x++) plot(x, y);
    for (let x = Math.max(f, e + 1); x <= b; x++) plot(x, y);
  }
}
export type Point = readonly [number, number];
/** what is inside a shape of corners (each pixel whose middle is), and its edge */
export function polygonPixels(at: readonly Point[], fill: boolean, plot: Plot): void {
  if (!at.length) return;
  if (fill && at.length > 2) {
    const ys = at.map(p => p[1]), lo = Math.floor(Math.min(...ys)), hi = Math.ceil(Math.max(...ys));
    for (let y = lo; y <= hi; y++) {
      const xs: number[] = [];
      for (let i = 0; i < at.length; i++) { const [ax, ay] = at[i], [bx, by] = at[(i + 1) % at.length]; if ((ay <= y) !== (by <= y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax)); }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= Math.floor(xs[i + 1]); x++) plot(x, y);
    }
  }
  for (let i = 0; i < at.length; i++) { const a = at[i], b = at[(i + 1) % at.length]; linePixels(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), plot); }
}
/** a curve through two ends, drawn towards two points: as so many short lines as it needs */
export function curvePoints(a: Point, b: Point, c: Point, d: Point): Point[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(d[0] - c[0], d[1] - c[1]), n = Math.max(2, Math.min(200, Math.ceil(len / 2))), out: Point[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; out.push([k[0] * a[0] + k[1] * b[0] + k[2] * c[0] + k[3] * d[0], k[0] * a[1] + k[1] * b[1] + k[2] * c[1] + k[3] * d[1]]); }
  return out;
}
/** a star or an even polygon of `n` corners around (cx, cy); `inner`: how far in a star's corners go, 0 to 1 (1: no star) */
export function starPoints(cx: number, cy: number, rx: number, ry: number, n: number, inner: number, turn: number): Point[] {
  const out: Point[] = [], k = inner < 1 ? 2 * n : n;
  for (let i = 0; i < k; i++) { const a = turn + (i * 2 * Math.PI) / k - Math.PI / 2, r = inner < 1 && i & 1 ? inner : 1; out.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]); }
  return out;
}
/** an arrow from a to b, `thick` its shaft */
export function arrowPoints(a: Point, b: Point, thick: number, aspect = 1): Point[] {
  const dx = (b[0] - a[0]) * aspect, dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, t = Math.max(0.5, thick / 2), head = Math.min(len * 0.6, Math.max(4, thick * 2.5)), side = Math.max(3, thick * 1.5);
  const p = (along: number, out: number): Point => [a[0] + (ux * along - uy * out) / aspect, a[1] + uy * along + ux * out];
  return [p(0, -t), p(len - head, -t), p(len - head, -side), p(len, 0), p(len - head, side), p(len - head, t), p(0, t)];
}

// ---- the tip of a brush -------------------------------------------------------------------------------------------
export type TipShape = 'round' | 'square' | 'slash' | 'backslash' | 'flat' | 'upright';
export const TIP_SHAPES: readonly { value: TipShape; label: string }[] = [{ value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }, { value: 'slash', label: 'Slanted /' }, { value: 'backslash', label: 'Slanted \\' }, { value: 'flat', label: 'Flat' }, { value: 'upright', label: 'Upright' }];
export interface Tip { w: number; h: number; ox: number; oy: number; on: Uint8Array }
const tips = new Map<string, Tip>();
/** A tip of `size` of the screen's pixels, in a layer's: where it is drawn, and which of its pixels is at the pointer. */
export function tipOf(shape: TipShape, size: number, g: Pick<Grid, 'pw' | 'ph'>): Tip {
  const key = `${shape}|${size}|${g.pw}|${g.ph}`, had = tips.get(key);
  if (had) return had;
  const w = Math.max(1, Math.round((shape === 'upright' ? 1 : size) / g.pw)), h = Math.max(1, Math.round((shape === 'flat' ? 1 : size) / g.ph)), on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (2 * x + 1) / w - 1, v = (2 * y + 1) / h - 1;
    on[y * w + x] = shape === 'round' ? +(u * u + v * v <= (Math.min(w, h) < 3 ? 2 : 1 - 1.2 / (Math.max(w, h) * Math.max(w, h)))) : shape === 'slash' ? +(x === Math.round((w - 1) * (1 - (h > 1 ? y / (h - 1) : 0)))) : shape === 'backslash' ? +(x === Math.round((w - 1) * (h > 1 ? y / (h - 1) : 0))) : 1;
  }
  const t: Tip = { w, h, ox: (w - 1) >> 1, oy: (h - 1) >> 1, on };
  if (tips.size > 300) tips.clear();
  tips.set(key, t);
  return t;
}
/** the tip put down at a pixel */
export function dabTip(s: Stroke, t: Tip, x: number, y: number, ink: (x: number, y: number, f: 0 | 1) => number): void {
  for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) if (t.on[j * t.w + i]) { const px = x - t.ox + i, py = y - t.oy + j; s.put(px, py, ink(px, py, 0), s.b ? ink(px, py, 1) : undefined); }
}

// ---- mirrors and tiles --------------------------------------------------------------------------------------------
export interface Symmetry { x: boolean; y: boolean; /** turned around the middle, so many times (1: not) */ turns: number; /** the middle, in the screen's pixels */ cx: number; cy: number }
export const NO_SYMMETRY: Symmetry = { x: false, y: false, turns: 1, cx: 160, cy: 100 };
/** A point of the screen and all it is mirrored to. `fx`, `fy`: it is turned over there; `a`: turned so far */
export interface Mirrored { x: number; y: number; fx: boolean; fy: boolean; a: number }
export function mirrored(s: Symmetry, x: number, y: number): Mirrored[] {
  const out: Mirrored[] = [];
  for (let k = 0; k < Math.max(1, s.turns); k++) {
    const a = (k * 2 * Math.PI) / Math.max(1, s.turns), dx = x - s.cx, dy = y - s.cy, px = k ? s.cx + dx * Math.cos(a) - dy * Math.sin(a) : x, py = k ? s.cy + dx * Math.sin(a) + dy * Math.cos(a) : y;
    for (const fx of s.x ? [false, true] : [false]) for (const fy of s.y ? [false, true] : [false]) out.push({ x: fx ? 2 * s.cx - px : px, y: fy ? 2 * s.cy - py : py, fx, fy, a });
  }
  return out;
}
/** the pixels of one of the two pictures that are shown in turn: the second lies a pixel of the screen's to the right */
export const fieldGrid = (g: Grid, f: 0 | 1): Grid => (f ? { ...g, x: g.x + 1 } : g);
/** a place of the screen as a pixel of a layer */
export const toGrid = (g: Grid, x: number, y: number): [number, number] => [Math.floor((x - g.x) / g.pw), Math.floor((y - g.y) / g.ph)];

// ---- fills --------------------------------------------------------------------------------------------------------
/** The pixels that have the colour of the one at (x, y): those it reaches, or all of them. `px2`: both pictures' have to be
 *  the same. `edge`: pixels it does not go out of (1: may be taken). */
export function floodMask(w: number, h: number, px: Uint8Array, px2: Uint8Array | null | undefined, x: number, y: number, o: { all?: boolean; corners?: boolean; edge?: Uint8Array | null } = {}): Uint8Array {
  const out = new Uint8Array(w * h);
  if (x < 0 || y < 0 || x >= w || y >= h) return out;
  const c = px[y * w + x], c2 = px2?.[y * w + x], hit = (i: number) => px[i] === c && (!px2 || px2[i] === c2) && (!o.edge || o.edge[i] === 1);
  if (o.all) { for (let i = 0; i < out.length; i++) if (hit(i)) out[i] = 1; return out; }
  if (!hit(y * w + x)) return out;
  const stack = [y * w + x];
  out[y * w + x] = 1;
  const steps = o.corners ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const i = stack.pop()!, ix = i % w, iy = (i - ix) / w;
    for (const [dx, dy] of steps) { const nx = ix + dx, ny = iy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const n = ny * w + nx; if (!out[n] && hit(n)) { out[n] = 1; stack.push(n); } }
  }
  return out;
}

// ---- gradients ----------------------------------------------------------------------------------------------------
export type GradientShape = 'linear' | 'radial' | 'angle' | 'diamond' | 'mirror';
export const GRADIENT_SHAPES: readonly { value: GradientShape; label: string }[] = [{ value: 'linear', label: 'Linear' }, { value: 'mirror', label: 'Linear, both ways' }, { value: 'radial', label: 'Radial' }, { value: 'diamond', label: 'Diamond' }, { value: 'angle', label: 'Around' }];
/** how far along a gradient from a to b a point is, 0 to 1 (all in the screen's pixels) */
export function gradientAt(shape: GradientShape, a: Point, b: Point): (x: number, y: number) => number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, len = Math.sqrt(l2), turn = Math.atan2(dy, dx);
  return (x, y) => {
    const u = x - a[0], v = y - a[1];
    if (shape === 'radial') return clamp(Math.hypot(u, v) / len, 0, 1);
    if (shape === 'angle') { const t = (Math.atan2(v, u) - turn) / (2 * Math.PI); return t - Math.floor(t); }
    if (shape === 'diamond') return clamp((Math.abs(u * dx + v * dy) + Math.abs(-u * dy + v * dx)) / l2, 0, 1);
    const t = (u * dx + v * dy) / l2;
    return shape === 'mirror' ? clamp(Math.abs(t), 0, 1) : clamp(t, 0, 1);
  };
}
/** A gradient over the pixels of `mask` (or all): through `colours` in their order, each run into the next by `pattern` (none:
 *  they meet in a line). Two pictures in turn have a step more between two colours: one in each. */
export function gradientStroke(s: Stroke, mask: Uint8Array | null, at: (x: number, y: number) => number, colours: readonly number[], pattern: ConvDither, strength = 1): void {
  const { g } = s, n = colours.length - 1, t = pattern === 'none' ? () => 0.5 : thresholdOf(pattern), two = !!s.b && pattern === 'noise' ? 1 : s.b ? 2 : 1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (mask && !mask[y * g.w + x]) continue;
    const p = at(g.x + (x + 0.5) * g.pw, g.y + (y + 0.5) * g.ph) * n * two, i = Math.min(n * two - 1, Math.floor(p)), f = n ? p - i : 0, th = 0.5 + (t(x, y) - 0.5) * strength, k = n ? i + (f > th ? 1 : 0) : 0;
    if (two === 1) { s.put(x, y, colours[k]); continue; }
    // (an odd step is the one below in one of the pictures and the one above in the other)
    s.put(x, y, colours[k >> 1], colours[(k + 1) >> 1]);
  }
}

// ---- a path, as the pointer goes ----------------------------------------------------------------------------------
/** The pixels of a path one pixel wide without the corners: of three in an L the one in the middle goes. */
export function pixelPerfect(path: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of path) {
    const n = out.length;
    if (n && out[n - 1][0] === p[0] && out[n - 1][1] === p[1]) continue;
    if (n > 1) { const a = out[n - 2], b = out[n - 1]; if (Math.abs(a[0] - p[0]) === 1 && Math.abs(a[1] - p[1]) === 1 && (b[0] === a[0] || b[1] === a[1]) && (b[0] === p[0] || b[1] === p[1])) out.pop(); }
    out.push(p);
  }
  return out;
}
/** a line held to the steps a pixel drawer wants: level, upright, and one pixel for each 1, 2 or 3 */
export function straightened(x0: number, y0: number, x1: number, y1: number): [number, number] {
  const dx = x1 - x0, dy = y1 - y0, ax = Math.abs(dx), ay = Math.abs(dy), sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
  const r = Math.min(ax, ay) / (Math.max(ax, ay) || 1), k = [0, 1 / 3, 1 / 2, 1].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
  if (ax >= ay) { const n = k ? Math.round(ax * k) : 0; return [x0 + sx * (k ? Math.round(n / k) : ax), y0 + sy * n]; }
  const n = k ? Math.round(ay * k) : 0;
  return [x0 + sx * n, y0 + sy * (k ? Math.round(n / k) : ay)];
}
