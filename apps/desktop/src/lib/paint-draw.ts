/* Paint's drawing tools (spec 10.12): what each does as the pointer is pressed, moved and let go over the picture. What is drawn
 * is a list of marks, and a frame's layer is the one the picture has with the marks put on it: so the same stroke goes into one
 * frame or into all of a clip, and an animated brush leaves another of its pictures in each. Nothing of it is in the picture until
 * the pointer is let go, and then as one step to undo. What selects, moves and types is in paint-select.ts and paint-float.ts. */
import {
  arrowPoints, brushFrame, builtBrushes, chance, curvePoints, dabPicture, dabTip, ellipsePixels, fieldGrid, fieldsOf, floodMask, gradientAt, gradientStroke, inkAt, inksOf, layerGrid, layerOf, linePixels, mirrored, NONE, obey, oneInk, paintField, paletteSpace, pixelPerfect, polygonPixels, rectPixels,
  rampOf, selOn, shaded, starPoints, straightened, Stroke, strokeCel, tipOf, toGrid, UNTOUCHED, wayFrame, withCels, celOf, type Cel, type ConvPalette, type Grid, type Ink, type OverCel, type PaintBrush, type PaintDoc, type PaintLayer, type PaintView, type Point, type StrokeHow, type Tip, type TipShape,
} from '@mimir/core';
import { create } from 'zustand';
import { editPaint, live, framesInto, ontoOf, ownColours, paint, putLive, setPaint, settled, settlePaint, settleWith, shownFrame, whichPicture, type PaintState, type PaintTool, type Unsettled } from '../store/paint';
import { pntUi } from './paint-ui';
import { seenBare, seenNow, sight } from './paint-view';

/** the pointer, in the screen's pixels, and what is held with it */
export interface PaintPoint { x: number; y: number; right: boolean; shift: boolean; ctrl: boolean; alt: boolean; /** a pen's (null: a mouse) */ press: number | null }
export interface PaintHand {
  down(p: PaintPoint): void;
  /** `all`: every place the pointer was at since the last time */
  move?(p: PaintPoint, all: readonly PaintPoint[]): void;
  up?(p: PaintPoint): void;
  /** over the picture, not pressed */
  over?(p: PaintPoint): void;
  /** Esc; whether there was something to leave */
  cancel?(): boolean;
  /** Enter, or a double-click: what goes on is done */
  finish?(): boolean;
}

// ---- the user's brushes -------------------------------------------------------------------------------------------
/** the brushes there are: Mimir's own and the user's (kept by paint-brushes.ts, which fills them in) */
export const useBrushes = create<{ own: readonly PaintBrush[] }>(() => ({ own: [] }));
export const allBrushes = (): PaintBrush[] => [...builtBrushes(), ...useBrushes.getState().own];
export const brushOf = (id: string | null): PaintBrush | null => (id ? allBrushes().find(b => b.id === id) ?? null : null);
/** how large each tool is when nothing else was chosen, in the screen's pixels */
export const SIZES: Partial<Record<PaintTool, number>> = { brush: 1, eraser: 8, spray: 24, shade: 8, clone: 12, smear: 8, line: 1, curve: 1, rect: 1, ellipse: 1, shape: 1 };
export const sizeOf = (st: PaintState, tool: PaintTool = st.tool): number => st.sizes[tool] ?? SIZES[tool] ?? 1;
export const setSize = (n: number, tool: PaintTool = paint().tool): void => { if (SIZES[tool] != null) setPaint({ sizes: { ...paint().sizes, [tool]: Math.max(1, Math.min(128, Math.round(n))) } }); };
/** the rows of shades in use with a palette: the user's, before Mimir's */
export const rowOf = (st: PaintState, c: number): readonly number[] | null => st.rows[st.doc.palette]?.find(r => r.includes(c)) ?? null;

// ---- what is drawn with -------------------------------------------------------------------------------------------
type InkOf = (x: number, y: number, f: 0 | 1) => number;
/** the colours of a button: the first of them, and with a mix on both */
export function inkOf(st: PaintState, right: boolean): Ink { const a = right ? st.b : st.a, b = right ? st.a : st.b; return { a, b: st.mix ? b : null, share: st.share, pattern: st.pattern }; }
const plot = (st: PaintState, right: boolean): InkOf => { const k = inkOf(st, right), two = fieldsOf(st.doc) === 2, f = inkAt(k, two); return f as InkOf; };

// ---- a stroke, over one frame or several --------------------------------------------------------------------------
export type Mark = (s: Stroke, frame: number) => void;
/** whether a layer may be changed; why it may not is said */
export function mayChange(layer: PaintLayer): boolean {
  if (layer.locked) pntUi.toast(`‘${layer.name}’ is locked: unlock it in the list of layers to change it`, 'warn');
  return !layer.locked;
}
/** The layer that is drawn in and the frames that it goes into (`stroke`: of a stroke, which can go along them); null: it cannot be
 *  drawn in, and why is said. */
export function drawnIn(st: PaintState = paint(), stroke = false): { layer: PaintLayer; frames: number[] } | null {
  const layer = layerOf(st.doc, st.layer);
  if (!layer) return null;
  const why = layer.locked ? `‘${layer.name}’ is locked: unlock it in the list of layers to draw in it` : !layer.visible ? `‘${layer.name}’ is not shown: show it in the list of layers to draw in it` : null;
  if (why) { pntUi.toast(why, 'warn'); return null; }
  return { layer, frames: framesInto(st, stroke) };
}
/** (nothing came of it, and it ended beside what is selected: that is said, for what is selected can be out of sight) */
function beside({ sel }: PaintState): void {
  const { at } = live();
  if (!sel || !at) return;
  const x = Math.floor(at.x) - sel.x, y = Math.floor(at.y) - sel.y;
  if (x < 0 || y < 0 || x >= sel.w || y >= sel.h || !sel.on[y * sel.w + x]) pntUi.toast('That is outside what is selected, where nothing is drawn: Ctrl+D selects nothing', 'info');
}
export class Job {
  marks: readonly Mark[] = [];
  private turn = 0;
  private readonly by = new Map<number, { s: Stroke; upto: number; turn: number; n: number; over: OverCel | null }>();
  readonly doc: PaintDoc; readonly how: StrokeHow; readonly two: boolean;
  constructor(readonly what: string, readonly st: PaintState, readonly layer: PaintLayer, readonly frames: readonly number[], how: StrokeHow = {}) {
    this.doc = st.doc; this.two = fieldsOf(st.doc) === 2 && !layer.sprites;
    this.how = { lock: st.where === 'lock', under: st.where === 'under', only: st.where === 'only' ? st.b : null, field: this.two && st.into !== 'both' ? (st.into === 'first' ? 0 : 1) : null, ...how };
  }
  base(f: number): Cel { return celOf(this.doc, f, this.layer); }
  grid(f: number): Grid { return layerGrid(this.doc, this.layer, this.base(f)); }
  add(...m: Mark[]): void { if (m.length) { this.marks = [...this.marks, ...m]; this.show(); } }
  /** other marks in place of those there are */
  set(m: readonly Mark[]): void { this.marks = m; this.turn++; this.show(); }
  /** (the same function would be the same answer: what shows it asks when it has got another) */
  show(): void { const f = (frame: number) => this.over(frame); putLive({ over: f }); }
  over(f: number): OverCel | null {
    if (!this.frames.includes(f)) return null;
    let b = this.by.get(f);
    if (b && b.turn === this.turn && b.n === this.marks.length && b.over) return b.over;
    const base = this.base(f), g = this.grid(f);
    if (!b) { if (this.by.size > 50) this.by.clear(); b = { s: new Stroke(g, this.two), upto: 0, turn: this.turn, n: -1, over: null }; this.by.set(f, b); }
    if (b.turn !== this.turn) { b.s.clear(); b.upto = 0; b.turn = this.turn; }
    for (; b.upto < this.marks.length; b.upto++) this.marks[b.upto](b.s, f);
    b.n = this.marks.length;
    const after = strokeCel(base, b.s, { ...this.how, sel: selOn(this.st.sel, g) });
    return b.over = { id: this.layer.id, cel: after === base ? base : obey(this.doc, f, this.layer.id, base, after, this.st.rule, b.s.box) };
  }
  /** it is in the picture from now on, as one step */
  commit(what = this.what): boolean {
    const cels = this.frames.flatMap((f): [number, Cel][] => { const o = this.over(f); if (f !== this.frames[0] && this.frames.length > 50) this.by.delete(f); return o && o.cel !== this.base(f) ? [[f, o.cel]] : []; });
    putLive({ over: null, guide: null });
    // (the picture is the one it was begun in: anything that changes it leaves the stroke first)
    if (!cels.length) { beside(this.st); return false; }
    if (paint().doc !== this.doc) return false;
    editPaint(what, withCels(this.doc, this.layer.id, cels), { layer: this.layer.id });
    return true;
  }
  drop(): void { putLive({ over: null, guide: null }); }
}
/** (what is not done yet, a piece that lies over the layer or a curve that is bent, is a part of the picture first) */
function jobFor(what: string, how: StrokeHow = {}, stroke = false): Job | null {
  settlePaint();
  const st = paint(), at = drawnIn(st, stroke);
  return at && new Job(what, st, at.layer, at.frames, how);
}

// ---- tips and pictures put down -----------------------------------------------------------------------------------
/** the pixel a tip is put down at, so that its middle is at the place */
function tipAt(g: Grid, t: Tip, x: number, y: number): [number, number] {
  const u = (x - g.x) / g.pw, v = (y - g.y) / g.ph;
  return [t.w % 2 ? Math.floor(u) : Math.round(u) - 1, t.h % 2 ? Math.floor(v) : Math.round(v) - 1];
}
const turnedOver: Partial<Record<TipShape, TipShape>> = { slash: 'backslash', backslash: 'slash' };
/** the places around the picture where the same is drawn when it is a tile */
function tiled(st: PaintState): readonly (readonly [number, number])[] {
  if (!st.tile) return [[0, 0]];
  const { w, h } = st.doc;
  return [-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => [i * w, j * h] as const));
}
/** A tip drawn from one place to another, and everywhere that is mirrored to. */
function tipLine(st: PaintState, from: Point, to: Point, size: number, ink: InkOf, o: { first?: boolean; each?: (s: Stroke, f: number, x: number, y: number, t: Tip) => void } = {}): Mark {
  return (s, f) => {
    const a = mirrored(st.sym, from[0], from[1]), b = mirrored(st.sym, to[0], to[1]), g = s.g;
    b.forEach((m, k) => {
      const t = tipOf(m.fx !== m.fy ? turnedOver[st.tip] ?? st.tip : st.tip, size, g);
      for (const [dx, dy] of tiled(st)) {
        const [x0, y0] = tipAt(g, t, a[k].x + dx, a[k].y + dy), [x1, y1] = tipAt(g, t, m.x + dx, m.y + dy);
        linePixels(x0, y0, x1, y1, (x, y) => (o.each ? o.each(s, f, x, y, t) : dabTip(s, t, x, y, ink)), !o.first);
      }
    });
  };
}
/** the pixels of a shape's outline, each with the tip on it */
const outline = (st: PaintState, size: number, ink: InkOf, draw: (g: Grid, put: (x: number, y: number) => void) => void): Mark => s => { const t = tipOf(st.tip, size, s.g); draw(s.g, (x, y) => dabTip(s, t, x, y, ink)); };
/** What marks draw, and the same everywhere it is mirrored or turned to: each pixel there takes the one it comes from, so that
 *  nothing is left out of a shape that is turned. */
function mirroredMarks(st: PaintState, marks: readonly Mark[]): Mark[] {
  if (!st.sym.x && !st.sym.y && st.sym.turns < 2 && !st.tile) return [...marks];
  return [(s, f) => {
    const one = new Stroke(s.g, !!s.b), g = s.g;
    for (const m of marks) m(one, f);
    if (one.empty) return;
    const { x0, y0, x1, y1 } = one.box, at = (x: number, y: number): Point => [g.x + x * g.pw, g.y + y * g.ph], corners = [at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1)];
    const turns = Math.max(1, st.sym.turns);
    for (const [tx, ty] of tiled(st)) for (let k = 0; k < mirrored(st.sym, 0, 0).length; k++) {
      const to = corners.map(c => mirrored(st.sym, c[0], c[1])[k]), xs = to.map(c => c.x + tx), ys = to.map(c => c.y + ty), m = to[0], a = -m.a, cos = Math.cos(a), sin = Math.sin(a);
      const px0 = Math.max(0, Math.floor((Math.min(...xs) - g.x) / g.pw)), px1 = Math.min(g.w, Math.ceil((Math.max(...xs) - g.x) / g.pw)), py0 = Math.max(0, Math.floor((Math.min(...ys) - g.y) / g.ph)), py1 = Math.min(g.h, Math.ceil((Math.max(...ys) - g.y) / g.ph));
      for (let py = py0; py < py1; py++) for (let px = px0; px < px1; px++) {
        let x = g.x + (px + 0.5) * g.pw - tx, y = g.y + (py + 0.5) * g.ph - ty;
        if (m.fx) x = 2 * st.sym.cx - x;
        if (m.fy) y = 2 * st.sym.cy - y;
        if (turns > 1 && m.a) { const dx = x - st.sym.cx, dy = y - st.sym.cy; x = st.sym.cx + dx * cos - dy * sin; y = st.sym.cy + dx * sin + dy * cos; }
        const [sx, sy] = toGrid(g, x, y);
        if (sx < 0 || sy < 0 || sx >= g.w || sy >= g.h) continue;
        const i = sy * g.w + sx, v = one.a[i], w = one.b?.[i];
        if (v !== UNTOUCHED) s.one(0, px, py, v);
        if (w != null && w !== UNTOUCHED) s.one(1, px, py, w);
      }
    }
  }];
}

/** A brush's pictures put down one after another along a path. */
class PicturePen {
  private left = 0; private n = 0; private last: Point | null = null; private readonly rnd = chance(((Date.now() & 0xffff) << 8) ^ 0x5bd1);
  private readonly inks: Uint8Array;
  constructor(readonly st: PaintState, readonly b: PaintBrush, readonly right: boolean, readonly frames: readonly number[]) { this.inks = penInks(st, right); }
  /** one at a place; `dx`, `dy`: the way the pointer goes */
  dab(x: number, y: number, dx: number, dy: number): Mark {
    const { st, b } = this, n = b.frames.length, k = this.n++, from = b.apart ? Math.floor(this.rnd() * n) : 0, any = Math.floor(this.rnd() * n), turn = this.rnd() * 2 * Math.PI, far = Math.sqrt(this.rnd()) * b.scatter * st.brushScale;
    const at: Point = [x + Math.cos(turn) * far, y + Math.sin(turn) * far], first = this.frames[0], all = this.frames.length;
    return (s, f) => {
      // (in one frame alone an animated brush shows the picture that frame would have if the whole animation was drawn)
      const pic = b.step === 'random' ? any : b.step === 'next' ? k % n : b.step === 'way' ? wayFrame(n, dx, dy) : all > 1 ? brushFrame(n, f - first, all, from) : (f + from) % n;
      for (const m of mirrored(st.sym, at[0], at[1])) for (const [tx, ty] of tiled(st)) dabPicture(s, b.w, b.h, b.frames[pic], m.x + tx, m.y + ty, this.inks, { fx: m.fx, fy: m.fy, scale: st.brushScale, ...(s.b ? {} : { fields: [0] as const }) });
    };
  }
  start(p: Point): Mark[] { this.last = p; this.left = this.gap; return [this.dab(p[0], p[1], 1, 0)]; }
  private get gap(): number { return this.b.spacing ? Math.max(1, this.b.spacing * this.st.brushScale) : 0; }
  to(p: Point): Mark[] {
    const a = this.last ?? p, out: Mark[] = [], dx = p[0] - a[0], dy = p[1] - a[1], len = Math.hypot(dx, dy), gap = this.gap;
    if (!len) return out;
    if (!gap) { this.last = p; return [this.dab(p[0], p[1], dx, dy)]; }
    let at = this.left;
    for (; at <= len; at += gap) out.push(this.dab(a[0] + (dx * at) / len, a[1] + (dy * at) / len, dx, dy));
    this.left = at - len; this.last = p;
    return out;
  }
}
/** The colours a brush's picture is drawn in. One of Mimir's: its own, until a colour is chosen for it (`mine`) or with the right
 *  button, and then that one and its shades. One that was made of what is drawn: as it was, or all of it in the colour chosen. */
export function brushInks(st: PaintState, own: PaintBrush | null, right = false, mine = st.brushInk): Uint8Array {
  const a = right ? st.b : st.a, b = right ? st.a : st.b, shades = (c: number): Uint8Array => inksOf(st.doc.palette, c, b, rowOf(st, c));
  if (own?.ink != null && !mine && !right) return shades(own.ink);
  return a === NONE || (mine && own?.ink == null) ? oneInk(a) : shades(a);
}
export const penInks = (st: PaintState, right = false): Uint8Array => brushInks(st, brushOf(st.brush), right);
ownColours.now = (p) => { const st = { ...paint(), ...p }; return (st.tool === 'brush' || st.tool === 'pick' || (st.tool === 'fill' && st.fillWith === 'brush')) && brushOf(st.brush)?.ink != null; };

// ---- where the colours come from ----------------------------------------------------------------------------------
/** what is seen of the picture (`v`: of another frame than the one that is shown) at a layer's pixels, a colour each: one picture,
 *  or the two in turn */
export function seenGrid(st: PaintState, g: Grid, two: boolean, v: PaintView = seenNow(st).v): { px: Uint8Array; px2?: Uint8Array } {
  const { field: f } = v, out = (src: Uint8Array, shift: 0 | 1): Uint8Array => {
    const px = new Uint8Array(g.w * g.h).fill(NONE), q = fieldGrid(g, shift);
    for (let y = 0; y < g.h; y++) { const sy = q.y + y * g.ph + (g.ph >> 1) - f.y; if (sy < 0 || sy >= f.h) continue; for (let x = 0; x < g.w; x++) { const sx = Math.min(f.w - 1, q.x + x * g.pw + (g.pw >> 1) - f.x); if (sx >= 0) px[y * g.w + x] = src[sy * f.w + sx]; } }
    return px;
  };
  return { px: out(v.a, 0), ...(two && v.b ? { px2: out(v.b, 1) } : {}) };
}
/** the colour (or the two in turn) at a place: as it is seen, or of the layer alone */
export function colourAt(st: PaintState, x: number, y: number, seen: boolean): { a: number; b: number } | null {
  const sx = Math.floor(x), sy = Math.floor(y);
  if (seen) {
    const { v } = seenNow(st), i = (sy - v.field.y) * v.field.w + (sx - v.field.x);
    return sx < v.field.x || sy < v.field.y || sx >= v.field.x + v.field.w || sy >= v.field.y + v.field.h ? null : { a: v.a[i], b: v.b ? v.b[i] : v.a[i] };
  }
  const l = layerOf(st.doc, st.layer);
  if (!l) return null;
  const c = celOf(st.doc, shownFrame(), l), g = layerGrid(st.doc, l, c), at = (px: Uint8Array, q: Grid): number | null => { const [gx, gy] = toGrid(q, x, y); return gx < 0 || gy < 0 || gx >= q.w || gy >= q.h ? null : px[gy * q.w + gx]; }, a = at(c.px, g);
  return a == null ? null : { a, b: c.px2 ? at(c.px2, fieldGrid(g, 1)) ?? a : a };
}
/** the colour under the pointer made the one of the button */
export function pickAt(p: PaintPoint, seen = paint().pickSeen): void {
  const st = paint(), c = colourAt(st, p.x, p.y, seen);
  if (!c) return;
  if (c.a !== c.b && !p.right) { setPaint({ a: c.a, b: c.b, mix: true, share: 0.5, pattern: 'fields' }); return; }
  setPaint({ ...(p.right ? { b: c.a } : { a: c.a }), ...(st.mix && st.pattern === 'fields' && !p.right ? { mix: false } : {}) });
}

// ---- the tools ----------------------------------------------------------------------------------------------------
/** where the last stroke ended, and in which picture: Shift and a click draws a line from there */
let ended: { at: Point; of: number } | null = null;
const lastEnd = (): Point | null => (ended?.of === whichPicture() ? ended.at : null);
const near = (p: PaintPoint): Point => [p.x, p.y];

/** Brush, eraser and shade: drawn as the pointer goes. */
function pen(what: string, kind: 'brush' | 'eraser' | 'shade' | 'clone' | 'smear'): PaintHand {
  let job: Job | null = null, at: Point = [0, 0], path: Point[] = [], pics: PicturePen | null = null, step: (to: Point, p: PaintPoint, first: boolean) => void = () => undefined, along = false;
  const begin = (p: PaintPoint): void => {
    const own = kind === 'brush' ? brushOf(paint().brush) : null;
    // (where the others draw is not asked of the eraser: it takes away whatever there is)
    job = jobFor(own ? own.name : what, kind === 'eraser' ? { lock: false, under: false, only: null } : {}, kind === 'brush');
    if (!job) return;
    const { st } = job, before = p.shift ? lastEnd() : null;
    const j = job, size = (q: PaintPoint): number => Math.max(1, Math.round(sizeOf(st) * (st.pressure && q.press != null ? Math.max(0.08, q.press) : 1)));
    const from: Point = before ?? near(p);
    at = from; path = [from]; pics = null; along = kind === 'brush' && ontoOf(st) === 'along' && j.frames.length > 1;
    if (along) {
      /* the path is gone along as the frames go: a brush's picture is in the first where the stroke begins and in the last where
       * it ends, and a plain tip leaves what it has drawn up to there, so that the line draws itself */
      const ink = plot(st, p.right), sz = size(p), inks = own && penInks(st, p.right), b = own;
      const draw = (): void => {
        const pts = path.slice(), legs = pts.map((q, i) => (i ? Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0)), all = legs.reduce((x, y) => x + y, 0);
        const on = (share: number): { i: number; x: number; y: number; dx: number; dy: number } => { let d = share * all; for (let i = 1; i < pts.length; i++) { if (d <= legs[i] || i === pts.length - 1) { const t = legs[i] ? Math.min(1, d / legs[i]) : 1; return { i, x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, dx: pts[i][0] - pts[i - 1][0], dy: pts[i][1] - pts[i - 1][1] }; } d -= legs[i]; } return { i: 0, x: pts[0][0], y: pts[0][1], dx: 1, dy: 0 }; };
        j.set([(s, f) => {
          const k = j.frames.indexOf(f), q = on(k / (j.frames.length - 1));
          if (!b || !inks) {
            for (let i = 1; i < q.i; i++) tipLine(st, pts[i - 1], pts[i], sz, ink, { first: i === 1 })(s, f);
            tipLine(st, q.i ? pts[q.i - 1] : pts[0], [q.x, q.y], sz, ink, { first: q.i < 2 })(s, f);
            return;
          }
          const n = b.frames.length, pic = b.step === 'way' ? wayFrame(n, q.dx, q.dy) : b.step === 'random' ? Math.floor(chance(k * 77 + 5)() * n) : b.step === 'next' ? k % n : brushFrame(n, k, j.frames.length);
          for (const m of mirrored(st.sym, q.x, q.y)) dabPicture(s, b.w, b.h, b.frames[pic], m.x, m.y, inks, { fx: m.fx, fy: m.fy, scale: st.brushScale });
        }]);
        putLive({ guide: { lines: pts.slice(1).map((q, i) => [pts[i][0], pts[i][1], q[0], q[1]] as const), dots: [pts[0], pts[pts.length - 1]], text: `${j.frames.length} frames along it`, at: pts[pts.length - 1] } });
      };
      step = (to) => { const last = path[path.length - 1]; if (Math.hypot(to[0] - last[0], to[1] - last[1]) >= 1) path.push(to); draw(); };
      draw();
      return;
    }
    if (own) {
      const pn = pics = new PicturePen(st, own, p.right, j.frames);
      step = (to, _q, first) => j.add(...(first ? pn.start(to) : pn.to(to)));
    } else if (kind === 'brush' && st.exact && sizeOf(st) <= 2) {
      const ink = plot(st, p.right), sz = size(p), g0 = j.grid(j.frames[0]);
      const cells: Point[] = [];
      step = (to) => {
        const t = tipOf(st.tip, sz, g0), a = tipAt(g0, t, at[0], at[1]), b = tipAt(g0, t, to[0], to[1]);
        linePixels(a[0], a[1], b[0], b[1], (x, y) => { cells.push([x, y]); });
        const pts = pixelPerfect(cells).map(([x, y]): Point => [g0.x + (x + 0.5) * g0.pw, g0.y + (y + 0.5) * g0.ph]);
        j.set(pts.map(q => tipLine(st, q, q, sz, ink, { first: true })));
      };
    } else {
      const ink: InkOf = kind === 'eraser' ? () => NONE : plot(st, p.right), each = kind === 'shade' ? shadeEach(j, p.right ? -1 : 1) : kind === 'clone' ? cloneEach(j, from) : kind === 'smear' ? undefined : undefined;
      if (kind === 'clone' && !each) { job = null; return; }
      step = (to, q, first) => { j.add(kind === 'smear' ? smearLine(j, at, to, size(q)) : tipLine(st, first ? to : at, to, size(q), ink, { first, each })); };
    }
    step(from, p, true);
    if (before) { step(near(p), p, false); at = near(p); } else at = from;
  };
  const go = (p: PaintPoint, all: readonly PaintPoint[], last: boolean): void => {
    if (!job) return;
    const { smooth } = job.st;
    for (const q of all.length ? all : [p]) {
      const to: Point = smooth && !last ? [at[0] + (q.x - at[0]) / (1 + smooth), at[1] + (q.y - at[1]) / (1 + smooth)] : near(q);
      if (to[0] === at[0] && to[1] === at[1]) continue;
      step(to, q, false); at = to;
    }
  };
  return {
    down: begin, move: (p, all) => go(p, all, false),
    up(p) { if (!job) return; if (job.st.smooth) go(p, [], true); ended = { at, of: whichPicture() }; const j = job; job = null; j.commit(); },
    cancel() { if (!job) return false; job.drop(); job = null; return true; },
  };
}
/** a pixel made a step lighter or darker along its row of shades, once in a stroke; with a mix on only the pixels it has */
function shadeEach(j: Job, by: 1 | -1): (s: Stroke, f: number, x: number, y: number, t: Tip) => void {
  const { st } = j, two = j.two, dots = st.mix ? inkAt({ a: 0, b: 1, share: st.share, pattern: st.pattern }, two) : null;
  return (s, f, x, y, t) => {
    const was = j.base(f);
    for (let i = 0; i < t.h; i++) for (let k = 0; k < t.w; k++) {
      const px = x - t.ox + k, py = y - t.oy + i;
      if (!t.on[i * t.w + k] || px < 0 || py < 0 || px >= s.g.w || py >= s.g.h || s.has(px, py)) continue;
      const n = py * s.g.w + px, to = (v: number, d: 0 | 1): number => (v === NONE || (dots && !dots(px, py, d)) ? v : shaded(j.doc.palette, v, by, rowOf(st, v)));
      const a = to(was.px[n], 0), b = s.b ? to((was.px2 ?? was.px)[n], 1) : a;
      if (a !== NONE || b !== NONE) s.put(px, py, a, b);
    }
  };
}
/** where the clone stamp takes from: a place, the layer and the frame it is in; and how far from there it is put, once begun */
export const useClone = create<{ from: { x: number; y: number; frame: number; layer: string } | null; by: Point | null }>(() => ({ from: null, by: null }));
function cloneEach(j: Job, at: Point): ((s: Stroke, f: number, x: number, y: number, t: Tip) => void) | undefined {
  const c = useClone.getState(), { st } = j;
  if (!c.from) { pntUi.toast('Alt and a click first: that is the place the clone stamp takes from', 'info'); return undefined; }
  const by = c.by ?? [at[0] - c.from.x, at[1] - c.from.y];
  if (!c.by) useClone.setState({ by });
  const from = layerOf(j.doc, c.from.layer) ?? j.layer, all = new Map<number, ReturnType<typeof seenGrid>>();
  /** what is seen in a frame as it was when the stroke was begun: looked at once */
  const seen = (f: number): ReturnType<typeof seenGrid> => { let s = all.get(f); if (!s) all.set(f, s = seenGrid(st, j.grid(f), j.two, seenBare(st, f))); return s; };
  return (s, f, x, y, t) => {
    const k0 = j.frames.length > 1 ? f : Math.min(c.from!.frame, j.doc.frames.length - 1), src = st.cloneSeen ? seen(k0) : celOf(j.doc, k0, from), g = st.cloneSeen ? j.grid(k0) : layerGrid(j.doc, from, src as Cel);
    for (let i = 0; i < t.h; i++) for (let k = 0; k < t.w; k++) {
      const px = x - t.ox + k, py = y - t.oy + i;
      if (!t.on[i * t.w + k]) continue;
      const [sx, sy] = toGrid(g, s.g.x + (px + 0.5) * s.g.pw - Math.round(by[0] / s.g.pw) * s.g.pw, s.g.y + (py + 0.5) * s.g.ph - Math.round(by[1] / s.g.ph) * s.g.ph);
      if (sx < 0 || sy < 0 || sx >= g.w || sy >= g.h) continue;
      const n = sy * g.w + sx, a = src.px[n], b = (src.px2 ?? src.px)[n];
      if (a !== NONE || b !== NONE) s.put(px, py, a, b);
    }
  };
}
/** pixels pulled along: under the tip each takes the one that lay a step behind */
function smearLine(j: Job, from: Point, to: Point, size: number): Mark {
  return (s, f) => {
    const g = s.g, was = j.base(f), t = tipOf(j.st.tip, size, g), a = tipAt(g, t, from[0], from[1]), b = tipAt(g, t, to[0], to[1]);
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
  };
}

/** Spray: dots around the pointer for as long as it is held. */
function spray(): PaintHand {
  let job: Job | null = null, timer = 0, at: PaintPoint | null = null;
  const puff = (): void => {
    if (!job || !at) return;
    const { st } = job, r = sizeOf(st) / 2, ink = plot(st, at.right), n = Math.max(1, Math.round((st.flow * (at.press ?? 1) * Math.max(1, r)) / 30)), dots: Point[] = [];
    for (let k = 0; k < n; k++) { const a = Math.random() * 2 * Math.PI, d = Math.sqrt(Math.random()) * r; dots.push([at.x + Math.cos(a) * d, at.y + Math.sin(a) * d]); }
    job.add(s => { for (const d of dots) for (const m of mirrored(st.sym, d[0], d[1])) for (const [tx, ty] of tiled(st)) { const [x, y] = toGrid(s.g, m.x + tx, m.y + ty); s.put(x, y, ink(x, y, 0), s.b ? ink(x, y, 1) : undefined); } });
  };
  const stop = (): Job | null => { const j = job; window.clearInterval(timer); job = null; at = null; return j; };
  return {
    down(p) { job = jobFor('Spray'); at = p; puff(); if (job) timer = window.setInterval(puff, 30); },
    move(p) { at = p; puff(); },
    up() { stop()?.commit(); },
    cancel() { const j = stop(); j?.drop(); return !!j; },
  };
}

/** What is drawn from one place to another while the pointer is held: lines, rectangles, ellipses and the rest. Shift keeps it even,
 *  Ctrl draws it from its middle. */
function shape(what: () => string, draw: (st: PaintState, a: Point, b: Point, right: boolean, g: Grid) => Mark[]): PaintHand {
  let job: Job | null = null, from: PaintPoint | null = null;
  const show = (p: PaintPoint): void => {
    if (!job || !from) return;
    const g = job.grid(shownFrame()), line = ['line', 'curve'].includes(job.st.tool);
    let a: Point = near(from), b: Point = near(p);
    if (p.shift) {
      if (line) { const [x0, y0] = toGrid(g, a[0], a[1]), [x1, y1] = toGrid(g, b[0], b[1]), [x, y] = straightened(x0, y0, x1, y1); b = [g.x + (x + 0.5) * g.pw, g.y + (y + 0.5) * g.ph]; } else { const d = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); b = [a[0] + d * (Math.sign(b[0] - a[0]) || 1), a[1] + d * (Math.sign(b[1] - a[1]) || 1)]; }
    }
    if (p.ctrl) a = [2 * a[0] - b[0], 2 * a[1] - b[1]];
    job.set(mirroredMarks(job.st, draw(job.st, a, b, from.right, g)));
    const [x0, y0] = toGrid(g, a[0], a[1]), [x1, y1] = toGrid(g, b[0], b[1]), w = Math.abs(x1 - x0) + 1, h = Math.abs(y1 - y0) + 1;
    putLive({ guide: { text: line ? `${Math.max(w, h)} long, ${Math.round((Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI)}°` : `${w} × ${h}`, at: near(p) } });
  };
  return {
    down(p) { job = jobFor(what()); from = p; show(p); },
    move: show,
    up(p) { if (!job) return; show(p); const j = job; job = null; ended = { at: near(p), of: whichPicture() }; j.commit(); },
    cancel() { if (!job) return false; job.drop(); job = null; return true; },
  };
}
/** a line, with the tip or with a brush's pictures along it */
function lineMarks(st: PaintState, pts: readonly Point[], right: boolean, frames: readonly number[]): Mark[] {
  const b = brushOf(st.brush), plain = { ...st, sym: { ...st.sym, x: false, y: false, turns: 1 }, tile: false };
  if (b) { const p = new PicturePen(plain, b, right, frames); return [...p.start(pts[0]), ...pts.slice(1).flatMap(q => p.to(q))]; }
  const ink = plot(st, right), size = sizeOf(st);
  return pts.slice(1).map((q, i) => tipLine(plain, pts[i], q, size, ink, { first: !i }));
}
/** a closed shape of an outline, or filled, or both: the outline in the button's colour and what is in it in the other */
function closed(st: PaintState, right: boolean, edge: (g: Grid, put: (x: number, y: number) => void) => void, inside: (g: Grid, put: (x: number, y: number) => void) => void): Mark[] {
  const ink = plot(st, right), other = plot(st, !right), size = sizeOf(st), fill = (k: InkOf): Mark => s => inside(s.g, (x, y) => s.put(x, y, k(x, y, 0), s.b ? k(x, y, 1) : undefined)), line = outline(st, size, ink, edge);
  return st.shapeFill === 'fill' ? [fill(ink)] : st.shapeFill === 'both' ? [fill(other), line] : [line];
}
const rectHand = shape(() => 'Rectangle', (st, a, b, right) => { const r = (fill: boolean) => (g: Grid, put: (x: number, y: number) => void) => rectPixels(...toGrid(g, a[0], a[1]), ...toGrid(g, b[0], b[1]), fill, put, st.round / g.pw); return closed(st, right, r(false), r(true)); });
const ellipseHand = shape(() => 'Ellipse', (st, a, b, right) => { const r = (fill: boolean) => (g: Grid, put: (x: number, y: number) => void) => ellipsePixels(...toGrid(g, a[0], a[1]), ...toGrid(g, b[0], b[1]), fill, put); return closed(st, right, r(false), r(true)); });
/** a polygon or a star in a box, an arrow from one place to another */
function pointsOf(st: PaintState, a: Point, b: Point): Point[] {
  if (st.shape === 'arrow') return arrowPoints(a, b, Math.max(2, sizeOf(st) * 2));
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
  return starPoints(cx, cy, rx, ry, st.corners, st.shape === 'star' ? st.inner : 1, -Math.PI / 2);
}
const poly = (pts: readonly Point[], fill: boolean) => (g: Grid, put: (x: number, y: number) => void): void => polygonPixels(pts.map(p => toGrid(g, p[0], p[1])), fill, put);
const boxShape = shape(() => (paint().shape === 'arrow' ? 'Arrow' : paint().shape === 'star' ? 'Star' : 'Polygon'), (st, a, b, right) => { const pts = pointsOf(st, a, b); return closed(st, right, poly(pts, false), poly(pts, true)); });
/** a shape whose corners are clicked one by one: it is closed at the first, with Enter, or with a double-click, and when anything
 *  else is done */
function corners(): PaintHand {
  let job: Job | null = null, pts: Point[] = [], right = false;
  const mine: Unsettled = { put: () => { done(); }, drop: () => { leave(); } }, leave = (): boolean => { if (!job) return false; settled(mine); job.drop(); job = null; return true; };
  const show = (at: Point | null): void => {
    if (!job) return;
    const all = at ? [...pts, at] : pts;
    job.set(mirroredMarks(job.st, all.length > 2 ? closed(job.st, right, poly(all, false), poly(all, true)) : lineMarks(job.st, all.length > 1 ? all : [all[0], all[0]], right, job.frames)));
    putLive({ guide: { dots: pts, text: pts.length < 3 ? 'Click its next corner' : 'Click the first corner, or Enter, to close it', at: at ?? pts[pts.length - 1] } });
  };
  const done = (): boolean => { const j = job; if (!j) return false; settled(mine); job = null; if (pts.length < 2) { j.drop(); return true; } j.set(mirroredMarks(j.st, closed(j.st, right, poly(pts, false), poly(pts, true)))); j.commit('Shape'); return true; };
  return {
    down(p) {
      if (!job) { job = jobFor('Shape'); if (!job) return; settleWith(mine); pts = [near(p)]; right = p.right; show(null); return; }
      if (pts.length > 2 && Math.hypot(p.x - pts[0][0], p.y - pts[0][1]) * sight().z < 9 * sight().dpr) { done(); return; }
      pts.push(near(p)); show(null);
    },
    over(p) { show(near(p)); }, move(p) { show(near(p)); },
    cancel: leave, finish: done,
  };
}
const freeHand = corners();
const shapeHand: PaintHand = {
  down: p => (paint().shape === 'free' ? freeHand : boxShape).down(p), move: (p, all) => (paint().shape === 'free' ? freeHand : boxShape).move?.(p, all), up: p => (paint().shape === 'free' ? undefined : boxShape.up?.(p)),
  over: p => freeHand.over?.(p), cancel: () => boxShape.cancel!() || freeHand.cancel!(), finish: () => freeHand.finish!(),
};
const lineHand = shape(() => 'Line', (st, a, b, right) => lineMarks(st, [a, b], right, framesInto(st)));
/** A curve: first its two ends, as a line; then it is bent by moving the pointer, and a click leaves it as it is (and so does
 *  anything else that is done). */
function curve(): PaintHand {
  let job: Job | null = null, a: Point = [0, 0], b: Point = [0, 0], bending = false, right = false;
  const mine: Unsettled = { put: () => { done(); }, drop: () => { leave(); } }, leave = (): boolean => { if (!job) return false; settled(mine); job.drop(); job = null; bending = false; return true; };
  const show = (mid: Point | null): void => {
    if (!job) return;
    if (!mid) { job.set(mirroredMarks(job.st, lineMarks(job.st, [a, b], right, job.frames))); return; }
    // (it goes through the pointer half way)
    const c: Point = [2 * mid[0] - (a[0] + b[0]) / 2, 2 * mid[1] - (a[1] + b[1]) / 2], to = (e: Point): Point => [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])];
    job.set(mirroredMarks(job.st, lineMarks(job.st, curvePoints(a, to(a), to(b), b), right, job.frames)));
    putLive({ guide: { dots: [a, b], text: 'Bend it, and click', at: mid } });
  };
  const done = (): boolean => { const j = job; if (!j) return false; settled(mine); job = null; bending = false; j.commit('Curve'); return true; };
  return {
    down(p) { if (job && bending) { show(near(p)); return; } job = jobFor('Curve'); a = b = near(p); right = p.right; bending = false; show(null); },
    move(p) {
      if (bending) { show(near(p)); return; }
      b = near(p);
      if (p.shift && job) { const g = job.grid(shownFrame()), [x, y] = straightened(...toGrid(g, a[0], a[1]), ...toGrid(g, b[0], b[1])); b = [g.x + (x + 0.5) * g.pw, g.y + (y + 0.5) * g.ph]; }
      show(null);
    },
    up(p) { if (bending) { done(); return; } if (!job) return; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 2) { done(); return; } bending = true; settleWith(mine); putLive({ guide: { dots: [a, b], text: 'Move to bend it, and click', at: near(p) } }); },
    over(p) { if (bending) show(near(p)); },
    cancel: leave, finish: done,
  };
}

/** the pixels a fill takes: those of the layer, or of what is seen in the frame (without the fill itself, which is made of it) */
function fillMask(j: Job, f: number, g: Grid, p: PaintPoint, o: { all: boolean; corners: boolean; seen: boolean }): Uint8Array {
  const src = o.seen ? seenGrid(j.st, g, j.two, seenBare(j.st, f)) : j.base(f), [x, y] = toGrid(g, p.x, p.y);
  return floodMask(g.w, g.h, src.px, j.two ? src.px2 : null, x, y, { all: o.all, corners: o.corners, edge: selOn(j.st.sel, g) });
}
const fillHand: PaintHand = {
  down(p) {
    const j = jobFor('Fill');
    if (!j) return;
    const { st } = j, ink = plot(st, p.right), b = st.fillWith === 'brush' ? brushOf(st.brush) : null, inks = b && penInks(st, p.right), k = st.brushScale;
    j.set([(s, f) => {
      const g = s.g, mask = fillMask(j, f, g, p, { all: st.fillAll !== p.ctrl, corners: st.fillCorners, seen: st.fillSeen }), pic = b && b.frames[j.frames.length > 1 ? brushFrame(b.frames.length, f - j.frames[0], j.frames.length) : f % b.frames.length];
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
        if (!mask[y * g.w + x]) continue;
        if (!b || !pic || !inks) { s.put(x, y, ink(x, y, 0), s.b ? ink(x, y, 1) : undefined); continue; }
        // (the brush over and over, from the screen's corner on)
        const at = (q: Grid): number => { const sx = Math.floor((q.x + x * q.pw) / k), sy = Math.floor((q.y + y * q.ph) / k), v = pic[(((sy % b.h) + b.h) % b.h) * b.w + (((sx % b.w) + b.w) % b.w)]; return v === NONE ? UNTOUCHED : inks[v]; };
        s.put(x, y, at(g), s.b ? at(fieldGrid(g, 1)) : undefined);
      }
    }]);
    j.commit();
  },
};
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
/** the colours of a gradient from `a` to `b`: along the row of shades that has both, else through what lies between */
export function gradientRow(st: PaintState, a: number, b: number): number[] {
  if (!st.gradRow || a === NONE || b === NONE) return [a, b];
  const p = st.doc.palette, row = [rowOf(st, a), rampOf(p, a), rampOf(p, b)].find(r => r?.includes(a) && r.includes(b));
  if (row) { const i = row.indexOf(a), k = row.indexOf(b); return i < k ? row.slice(i, k + 1) : row.slice(k, i + 1).reverse(); }
  return between(st.doc.palette, a, b);
}
function gradient(): PaintHand {
  let job: Job | null = null, from: PaintPoint | null = null, masks = new Map<number, Uint8Array>();
  const show = (p: PaintPoint): void => {
    if (!job || !from) return;
    const j = job, { st } = j, start = from, a = near(from), b: Point = p.shift ? straight(a, near(p)) : near(p), at = gradientAt(st.gradShape, a, Math.hypot(b[0] - a[0], b[1] - a[1]) < 1 ? [a[0] + 1, a[1]] : b), cols = gradientRow(st, from.right ? st.b : st.a, from.right ? st.a : st.b);
    j.set([(s, f) => {
      let mask: Uint8Array | null = null;
      if (st.gradArea && !st.sel) { mask = masks.get(f) ?? fillMask(j, f, s.g, start, { all: false, corners: false, seen: false }); masks.set(f, mask); }
      // (nothing has no colour to run into: it is left out, as a see-through end of the gradient)
      gradientStroke(s, mask, at, cols, st.gradDither);
    }]);
    putLive({ guide: { lines: [[a[0], a[1], b[0], b[1]]], dots: [a, b] } });
  };
  return {
    down(p) { job = jobFor('Gradient'); from = p; masks = new Map(); },
    move: show, up(p) { if (!job) return; show(p); const j = job; job = null; if (from && Math.hypot(p.x - from.x, p.y - from.y) < 1.5) { j.drop(); return; } j.commit(); },
    cancel() { if (!job) return false; job.drop(); job = null; return true; },
  };
}
const straight = (a: Point, b: Point): Point => { const dx = b[0] - a[0], dy = b[1] - a[1]; return Math.abs(dx) > 2 * Math.abs(dy) ? [b[0], a[1]] : Math.abs(dy) > 2 * Math.abs(dx) ? [a[0], b[1]] : (() => { const d = Math.min(Math.abs(dx), Math.abs(dy)); return [a[0] + Math.sign(dx) * d, a[1] + Math.sign(dy) * d] as Point; })(); };

/** the cell of the C64 a pixel is in: from where, and how many of the layer's pixels */
export function cellOf(d: PaintDoc, l: PaintLayer, gx: number, gy: number, g: Grid): { x: number; y: number; w: number; h: number } {
  const w = l.sprites ? (l.sprites.mc ? 12 : 24) : 8 / g.pw, h = l.sprites ? 21 : 8;
  return { x: Math.floor(gx / w) * w, y: Math.floor(gy / h) * h, w, h };
}
/** Cell colour: all the pixels of a cell that have the colour that is pressed on take the button's, in each cell the pointer goes
 *  over. */
function cellColour(): PaintHand {
  let job: Job | null = null, of: { a: number; b: number } | null = null, done = new Set<string>();
  const at = (p: PaintPoint): void => {
    if (!job || !of) return;
    const j = job, { st } = j, g = j.grid(shownFrame()), [x, y] = toGrid(g, p.x, p.y), from = of;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) return;
    const c = cellOf(j.doc, j.layer, x, y, g), key = `${c.x},${c.y}`, to = p.right ? st.b : st.a;
    if (done.has(key)) return;
    done.add(key);
    j.add((s, f) => { const was = j.base(f); for (let cy = c.y; cy < c.y + c.h; cy++) for (let cx = c.x; cx < c.x + c.w; cx++) { const i = cy * g.w + cx; if (was.px[i] === from.a) s.one(0, cx, cy, to); if (was.px2 && was.px2[i] === from.b) s.one(1, cx, cy, to); } });
  };
  return {
    down(p) { job = jobFor('Cell colour', { lock: false, under: false, only: null }); done = new Set(); of = colourAt(paint(), p.x, p.y, false); at(p); },
    move: (p, all) => { for (const q of all.length ? all : [p]) at(q); },
    up() { const j = job; job = null; j?.commit(); },
    cancel() { if (!job) return false; job.drop(); job = null; return true; },
  };
}
const pickHand: PaintHand = { down: p => pickAt(p), move: p => pickAt(p) };
const cloneHand = pen('Clone', 'clone');
const clone: PaintHand = { ...cloneHand, down(p) { if (p.alt) { useClone.setState({ from: { x: p.x, y: p.y, frame: shownFrame(), layer: paint().layer }, by: null }); pntUi.toast('The clone stamp takes from there', 'info'); return; } cloneHand.down(p); } };

export const drawHands: Partial<Record<PaintTool, PaintHand>> = {
  brush: pen('Brush', 'brush'), eraser: pen('Eraser', 'eraser'), shade: pen('Shade', 'shade'), clone, smear: pen('Smear', 'smear'), spray: spray(), line: lineHand, curve: curve(), rect: rectHand, ellipse: ellipseHand, shape: shapeHand, fill: fillHand, gradient: gradient(), cell: cellColour(), pick: pickHand,
};

// ---- what is seen under the pointer -------------------------------------------------------------------------------
let ghost: { key: string; c: HTMLCanvasElement; at: [number, number] } | null = null;
/** What the tool would draw at the pointer: the tip in its colour, or the brush's picture. */
export function drawUnder(ctx: CanvasRenderingContext2D, p: { x: number; y: number } | null, rgb: readonly (readonly number[])[], drawing: boolean): void {
  const st = paint(), { tool } = st;
  if (!p || SIZES[tool] == null) return;
  const l = layerOf(st.doc, st.layer);
  if (!l) return;
  const g = layerGrid(st.doc, l, celOf(st.doc, shownFrame(), l)), f = paintField(st.doc), s = sight(), X = (x: number) => (x - f.x) * s.z + s.ox, Y = (y: number) => (y - f.y) * s.z + s.oy, own = tool === 'brush' ? brushOf(st.brush) : null;
  if (own) {
    if (drawing) return;
    const pic = own.frames[(own.step === 'frame' ? shownFrame() : 0) % own.frames.length], key = `${own.id}|${st.a}|${st.b}|${st.brushInk}|${st.doc.palette}|${own.frames.indexOf(pic)}`, k = st.brushScale;
    if (ghost?.key !== key) {
      const c = document.createElement('canvas'), inks = penInks(st), data = new ImageData(own.w, own.h);
      for (let i = 0; i < pic.length; i++) { const v = pic[i] === NONE ? NONE : inks[pic[i]]; if (v === NONE) continue; data.data.set([...rgb[v], 200], i * 4); }
      c.width = own.w; c.height = own.h; c.getContext('2d')!.putImageData(data, 0, 0);
      ghost = { key, c, at: [own.w, own.h] };
    }
    const x = X(Math.round(p.x - (own.w * k) / 2)), y = Y(Math.round(p.y - (own.h * k) / 2));
    ctx.imageSmoothingEnabled = false; ctx.drawImage(ghost.c, x, y, own.w * k * s.z, own.h * k * s.z);
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1; ctx.strokeRect(x - 0.5, y - 0.5, own.w * k * s.z + 1, own.h * k * s.z + 1);
    return;
  }
  if (tool === 'spray') { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (sizeOf(st) / 2) * s.z, 0, 2 * Math.PI); ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); return; }
  const t = tipOf(st.tip, sizeOf(st), g), [gx, gy] = tipAt(g, t, p.x, p.y), c = ['brush', 'line', 'curve', 'rect', 'ellipse', 'shape'].includes(tool) && st.a !== NONE ? rgb[st.a] : null, on = (i: number, k: number) => i >= 0 && k >= 0 && i < t.w && k < t.h && t.on[k * t.w + i] === 1;
  if (c && !drawing) { ctx.fillStyle = `rgb(${c.join(',')})`; for (let k = 0; k < t.h; k++) for (let i = 0; i < t.w; i++) if (on(i, k)) ctx.fillRect(X(g.x + (gx - t.ox + i) * g.pw), Y(g.y + (gy - t.oy + k) * g.ph), g.pw * s.z, g.ph * s.z); }
  const path = (): void => {
    for (let k = 0; k < t.h; k++) for (let i = 0; i < t.w; i++) {
      if (!on(i, k)) continue;
      const x0 = X(g.x + (gx - t.ox + i) * g.pw) + 0.5, y0 = Y(g.y + (gy - t.oy + k) * g.ph) + 0.5, x1 = x0 + g.pw * s.z, y1 = y0 + g.ph * s.z;
      if (!on(i, k - 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); } if (!on(i, k + 1)) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); } if (!on(i - 1, k)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); } if (!on(i + 1, k)) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
    }
  };
  ctx.beginPath(); path(); ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 3; ctx.stroke(); ctx.beginPath(); path(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
}
