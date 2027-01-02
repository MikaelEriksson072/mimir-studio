/* =====================================================================
 * What Paint's tools are made of beside the strokes themselves (spec 10.12): where a tip is put down, what is drawn once more
 * where it is mirrored or goes on over the edges, a brush's pictures along a path, pixels pulled along, the colours a gradient
 * goes through, and what is seen at a layer's pixels.
 *
 * The user's tools (apps/desktop, lib/paint-draw.ts) and those of an AI client (mcp-paint-draw.ts) draw with the same ones, so
 * that a line or a brush is the same whoever draws it.
 * ===================================================================== */
import type { ConvPalette } from '../c64/picture-convert';
import { brushFrame, BRUSH_FRAMES_MAX, BRUSH_MAX, chance, dabPicture, tidyBrush, wayFrame, type PaintBrush } from './brush';
import { NONE, type Cel, type Grid, type PaintLayer } from './doc';
import { fieldGrid, linePixels, mirrored, Stroke, tipOf, toGrid, UNTOUCHED, type Point, type Symmetry, type Tip, type TipShape } from './draw';
import { paletteSpace, rampOf } from './palette';
import type { Piece } from './select';
import type { PaintView } from './view';

/** something drawn in a stroke, in a frame */
export type PaintMark = (s: Stroke, frame: number) => void;

// ---- tips, mirrors and tiles --------------------------------------------------------------------------------------
/** the pixel a tip is put down at, so that its middle is at the place */
export function tipAt(g: Grid, t: Tip, x: number, y: number): [number, number] {
  const u = (x - g.x) / g.pw, v = (y - g.y) / g.ph;
  return [t.w % 2 ? Math.floor(u) : Math.round(u) - 1, t.h % 2 ? Math.floor(v) : Math.round(v) - 1];
}
/** the places around the picture where the same is drawn when it is a tile */
export const tilesOf = (tile: boolean, w: number, h: number): readonly Point[] => (tile ? [-1, 0, 1].flatMap(j => [-1, 0, 1].map((i): Point => [i * w, j * h])) : [[0, 0]]);
/** A layer's pixels with as much around them as the picture is large: what goes out over an edge is there to come in at the other.
 *  (By eights, so that dots of two colours lie as they do in the layer.) */
export const roomy = (g: Grid, w: number, h: number): Grid => { const x = Math.ceil(w / g.pw / 8) * 8, y = Math.ceil(h / g.ph / 8) * 8; return { ...g, w: g.w + 2 * x, h: g.h + 2 * y, x: g.x - x * g.pw, y: g.y - y * g.ph }; };
/** What is drawn in `one` (on the same pixels, or with room around them) put in `s` everywhere it is mirrored or turned to: each
 *  pixel there takes the one it comes from, so that nothing is left out of a shape that is turned. */
export function mirrorStroke(one: Stroke, s: Stroke, sym: Symmetry, tiles: readonly Point[]): void {
  if (one.empty) return;
  const { g } = s, from = one.g, { x0, y0, x1, y1 } = one.box, at = (x: number, y: number): Point => [from.x + x * from.pw, from.y + y * from.ph], corners = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
  const turns = Math.max(1, sym.turns);
  for (const [tx, ty] of tiles) for (let k = 0; k < mirrored(sym, 0, 0).length; k++) {
    const to = corners.map(c => mirrored(sym, c[0], c[1])[k]), xs = to.map(c => c.x + tx), ys = to.map(c => c.y + ty), m = to[0], a = -m.a, cos = Math.cos(a), sin = Math.sin(a);
    const px0 = Math.max(0, Math.floor((Math.min(...xs) - g.x) / g.pw)), px1 = Math.min(g.w, Math.ceil((Math.max(...xs) - g.x) / g.pw)), py0 = Math.max(0, Math.floor((Math.min(...ys) - g.y) / g.ph)), py1 = Math.min(g.h, Math.ceil((Math.max(...ys) - g.y) / g.ph));
    for (let py = py0; py < py1; py++) for (let px = px0; px < px1; px++) {
      let x = g.x + (px + 0.5) * g.pw - tx, y = g.y + (py + 0.5) * g.ph - ty;
      if (m.fx) x = 2 * sym.cx - x;
      if (m.fy) y = 2 * sym.cy - y;
      if (turns > 1 && m.a) { const dx = x - sym.cx, dy = y - sym.cy; x = sym.cx + dx * cos - dy * sin; y = sym.cy + dx * sin + dy * cos; }
      const [sx, sy] = toGrid(from, x, y);
      if (sx < 0 || sy < 0 || sx >= from.w || sy >= from.h) continue;
      const i = sy * from.w + sx, v = one.a[i], w = one.b?.[i];
      if (v !== UNTOUCHED) s.one(0, px, py, v);
      if (w != null && w !== UNTOUCHED) s.one(1, px, py, w);
    }
  }
}

// ---- a brush's pictures -------------------------------------------------------------------------------------------
export interface PenHow {
  brush: PaintBrush;
  /** the colours its pixels stand for (inksOf, oneInk) */
  inks: Uint8Array;
  scale: number; sym: Symmetry; tiles: readonly Point[];
  /** the frames it is drawn in */
  frames: readonly number[];
  /** what happens by chance: the same for the same number */
  seed: number;
}
/** A brush's pictures put down one after another along a path. */
export class BrushPen {
  private left = 0; private n = 0; private last: Point | null = null; private readonly rnd: () => number;
  constructor(private readonly o: PenHow) { this.rnd = chance(o.seed); }
  /** one at a place; `dx`, `dy`: the way it goes */
  dab(x: number, y: number, dx: number, dy: number): PaintMark {
    const { brush: b, inks, scale, sym, tiles, frames } = this.o, n = b.frames.length, k = this.n++, from = b.apart ? Math.floor(this.rnd() * n) : 0, any = Math.floor(this.rnd() * n), turn = this.rnd() * 2 * Math.PI, far = Math.sqrt(this.rnd()) * b.scatter * scale;
    const at: Point = [x + Math.cos(turn) * far, y + Math.sin(turn) * far], first = frames[0], all = frames.length;
    return (s, f) => {
      // (in one frame alone an animated brush shows the picture that frame would have if the whole animation was drawn)
      const pic = b.step === 'random' ? any : b.step === 'next' ? k % n : b.step === 'way' ? wayFrame(n, dx, dy) : all > 1 ? brushFrame(n, f - first, all, from) : (f + from) % n;
      for (const m of mirrored(sym, at[0], at[1])) for (const [tx, ty] of tiles) dabPicture(s, b.w, b.h, b.frames[pic], m.x + tx, m.y + ty, inks, { fx: m.fx, fy: m.fy, scale, ...(s.b ? {} : { fields: [0] as const }) });
    };
  }
  start(p: Point): PaintMark[] { this.last = p; this.left = this.gap; return [this.dab(p[0], p[1], 1, 0)]; }
  private get gap(): number { return this.o.brush.spacing ? Math.max(1, this.o.brush.spacing * this.o.scale) : 0; }
  to(p: Point): PaintMark[] {
    const a = this.last ?? p, out: PaintMark[] = [], dx = p[0] - a[0], dy = p[1] - a[1], len = Math.hypot(dx, dy), gap = this.gap;
    if (!len) return out;
    if (!gap) { this.last = p; return [this.dab(p[0], p[1], dx, dy)]; }
    let at = this.left;
    for (; at <= len; at += gap) out.push(this.dab(a[0] + (dx * at) / len, a[1] + (dy * at) / len, dx, dy));
    this.left = at - len; this.last = p;
    return out;
  }
}
/** what a new brush of the user's own is known by */
export const newBrushId = (): string => `u:${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
/** A brush made of pieces of a picture, each one of its pictures; or of one piece that has several of them beside each other
 *  (`cells`), in `box`, which is as large as they are divided, drawn to its edge or not. Or why it makes none. */
export function brushOf(pieces: readonly Piece[], o: Pick<PaintBrush, 'id' | 'name' | 'step' | 'spacing' | 'scatter' | 'apart'>, cells: { across: number; down: number } | null = null, box: { x: number; y: number; w: number; h: number } | null = null): PaintBrush | { problem: string } {
  const gs = pieces.map(p => p.g), own = cells ? box : null, x0 = own ? own.x : Math.min(...gs.map(g => g.x)), y0 = own ? own.y : Math.min(...gs.map(g => g.y)), x1 = own ? own.x + own.w : Math.max(...gs.map(g => g.x + g.w * g.pw)), y1 = own ? own.y + own.h : Math.max(...gs.map(g => g.y + g.h * g.ph));
  const across = cells?.across ?? 1, down = cells?.down ?? 1, w = Math.floor((x1 - x0) / across), h = Math.floor((y1 - y0) / down);
  if (w < 1 || h < 1) return { problem: 'it has fewer pixels than pictures' };
  if (w > BRUSH_MAX || h > BRUSH_MAX) return { problem: `a brush is ${BRUSH_MAX} × ${BRUSH_MAX} pixels at most, and this is ${w} × ${h}` };
  const spread = (p: Piece, bx: number, by: number): Uint8Array => { const out = new Uint8Array(w * h).fill(NONE), { g } = p; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.floor((bx + x - g.x) / g.pw), sy = Math.floor((by + y - g.y) / g.ph); if (sx >= 0 && sy >= 0 && sx < g.w && sy < g.h) out[y * w + x] = p.px[sy * g.w + sx]; } return out; };
  const frames = cells ? Array.from({ length: Math.min(BRUSH_FRAMES_MAX, across * down) }, (_, n) => spread(pieces[0], x0 + (n % across) * w, y0 + Math.floor(n / across) * h)) : pieces.slice(0, BRUSH_FRAMES_MAX).map(p => spread(p, x0, y0));
  return tidyBrush({ ...o, name: o.name.trim() || 'Own brush', w, h, frames }) ?? { problem: 'it could not be made' };
}
/** A path that is gone along as the frames go: the place a share of it (0 to 1) is at, which of its legs that is, and the way it
 *  goes there. */
export function alongPath(pts: readonly Point[]): (share: number) => { i: number; x: number; y: number; dx: number; dy: number } {
  const legs = pts.map((q, i) => (i ? Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0)), all = legs.reduce((x, y) => x + y, 0);
  return (share) => {
    let d = share * all;
    for (let i = 1; i < pts.length; i++) {
      if (d <= legs[i] || i === pts.length - 1) { const t = legs[i] ? Math.min(1, d / legs[i]) : 1; return { i, x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, dx: pts[i][0] - pts[i - 1][0], dy: pts[i][1] - pts[i - 1][1] }; }
      d -= legs[i];
    }
    return { i: 0, x: pts[0][0], y: pts[0][1], dx: 1, dy: 0 };
  };
}

// ---- what is there made into something else ------------------------------------------------------------------------
/** Pixels pulled along, from one place to another: under the tip each takes the one that lay a step behind. `was`: the layer as it
 *  was before the stroke. */
export function smearStroke(s: Stroke, was: Cel, tip: TipShape, size: number, from: Point, to: Point): void {
  const g = s.g, t = tipOf(tip, size, g), a = tipAt(g, t, from[0], from[1]), b = tipAt(g, t, to[0], to[1]);
  let last: Point = a;
  linePixels(a[0], a[1], b[0], b[1], (x, y) => {
    const dx = x - last[0], dy = y - last[1], put: [number, number, number, number][] = [];
    last = [x, y];
    for (let i = 0; i < t.h; i++) for (let k = 0; k < t.w; k++) {
      const px = x - t.ox + k, py = y - t.oy + i, sx = px - dx, sy = py - dy;
      if (!t.on[i * t.w + k] || sx < 0 || sy < 0 || sx >= g.w || sy >= g.h) continue;
      const n = sy * g.w + sx, one = s.a[n] === UNTOUCHED ? was.px[n] : s.a[n], two = s.b ? (s.b[n] === UNTOUCHED ? (was.px2 ?? was.px)[n] : s.b[n]) : one;
      put.push([px, py, one, two]);
    }
    for (const [px, py, v, w] of put) s.put(px, py, v, w);
  }, true);
}
/** what is seen (`v`) at a layer's pixels, a colour each: one picture, or the two in turn */
export function seenGrid(v: PaintView, g: Grid, two: boolean): { px: Uint8Array; px2?: Uint8Array } {
  const { field: f } = v, out = (src: Uint8Array, shift: 0 | 1): Uint8Array => {
    const px = new Uint8Array(g.w * g.h).fill(NONE), q = fieldGrid(g, shift);
    for (let y = 0; y < g.h; y++) { const sy = q.y + y * g.ph + (g.ph >> 1) - f.y; if (sy < 0 || sy >= f.h) continue; for (let x = 0; x < g.w; x++) { const sx = Math.min(f.w - 1, q.x + x * g.pw + (g.pw >> 1) - f.x); if (sx >= 0) px[y * g.w + x] = src[sy * f.w + sx]; } }
    return px;
  };
  return { px: out(v.a, 0), ...(two && v.b ? { px2: out(v.b, 1) } : {}) };
}
/** the cell of the C64 a pixel is in: from where, and how many of the layer's pixels */
export function cellOf(l: Pick<PaintLayer, 'sprites'>, gx: number, gy: number, g: Pick<Grid, 'pw'>): { x: number; y: number; w: number; h: number } {
  const w = l.sprites ? (l.sprites.mc ? 12 : 24) : 8 / g.pw, h = l.sprites ? 21 : 8;
  return { x: Math.floor(gx / w) * w, y: Math.floor(gy / h) * h, w, h };
}

// ---- the colours of a gradient --------------------------------------------------------------------------------------
/** the colours a gradient goes through from one to another: those that lie between them, in order */
export function between(p: ConvPalette, a: number, b: number): number[] {
  if (a === b || a === NONE || b === NONE) return [a, b];
  const { P } = paletteSpace(p), at = (c: number) => [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], A = at(a), B = at(b), d = B.map((v, i) => v - A[i]), l2 = d.reduce((n, v) => n + v * v, 0) || 1, len = Math.sqrt(l2);
  const mid = Array.from({ length: 16 }, (_, c) => c).filter(c => c !== a && c !== b).map((c) => { const v = at(c).map((x, i) => x - A[i]), t = v.reduce((n, x, i) => n + x * d[i], 0) / l2, off = Math.hypot(...v.map((x, i) => x - t * d[i])); return { c, t, off }; }).filter(m => m.t > 0.12 && m.t < 0.88 && m.off < len * 0.3).sort((x, y) => x.t - y.t);
  // (of two at the same place along it the one nearer the line)
  const out: typeof mid = [];
  for (const m of mid) { const last = out[out.length - 1]; if (last && m.t - last.t < 0.12) { if (m.off < last.off) out[out.length - 1] = m; } else out.push(m); }
  return [a, ...out.map(m => m.c), b];
}
/** the colours of a gradient from `a` to `b` by their shades: along the row that has both (`row`: the user's own, before the
 *  palette's), else through what lies between */
export function shadesBetween(p: ConvPalette, a: number, b: number, own: readonly number[] | null = null): number[] {
  if (a === NONE || b === NONE) return [a, b];
  const row = [own, rampOf(p, a), rampOf(p, b)].find(r => r?.includes(a) && r.includes(b));
  if (row) { const i = row.indexOf(a), k = row.indexOf(b); return i < k ? row.slice(i, k + 1) : row.slice(k, i + 1).reverse(); }
  return between(p, a, b);
}
