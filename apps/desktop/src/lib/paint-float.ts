/* What is taken out of a layer in Paint and moved, turned, made larger or smaller before it is put down again (spec 10.12): what
 * was selected, what was pasted, a text. It lies over the picture with a box round it, and is put down by Enter, by a press beside
 * it, or as soon as anything else is done; Esc puts it back. A layer of sprites over a picture is moved as it is, its sprites'
 * places and not what is drawn in them. */
import { create } from 'zustand';
import {
  celOf, clearSel, flipPiece, gridSel, layerGrid, layerOf, liftPiece, movePiece, NONE, obey, putPiece, setLayer, spriteX, spriteY, tidySprites, turnPiece, withCels, type Cel, type Grid, type OverCel, type PaintDoc, type PaintLayer, type PaintSel, type Piece, type PieceTurn, type Point,
} from '@mimir/core';
import { editPaint, framesInto, live, paint, putLive, settled, settlePaint, settleWith, shownFrame, unsettlePaint, type PaintBox, type PaintState, type Unsettled } from '../store/paint';
import { drawnIn, type PaintHand, type PaintPoint } from './paint-draw';
import { stopPaint } from './paint-play';
import { heldBack, onlyLooking } from './paint-ui';
import { handlesOf, onCanvas, sight, toTake } from './paint-view';

const STILL: PieceTurn = { sx: 1, sy: 1, turn: 0, slant: 0 };
export type FloatKind = 'move' | 'paste' | 'text';
interface Floating {
  kind: FloatKind; what: string; doc: PaintDoc; rule: PaintState['rule']; layer: PaintLayer; frames: readonly number[];
  /** what it is in each frame (and was when it was taken out), and the layer under it; `copy`: the layer has it still */
  pieces: ReadonlyMap<number, Piece>; first: ReadonlyMap<number, Piece>; under: ReadonlyMap<number, Cel>; copy?: boolean;
  /** what puts it down, or leaves it, when something else is done */
  own: Unsettled;
  /** the box of it before it is moved or turned, in the screen's pixels */
  box: { x: number; y: number; w: number; h: number };
  sel: PaintSel | null;
  turn: PieceTurn; dx: number; dy: number;
}
/** what lies over the layer now (null: nothing) */
export const useFloat = create<{ now: Floating | null }>(() => ({ now: null }));
const now = (): Floating | null => useFloat.getState().now;

/** the corners of its box as it lies, from the one that was up and left on */
export function floatBox(f: Pick<Floating, 'box' | 'turn' | 'dx' | 'dy'>): PaintBox {
  const { x, y, w, h } = f.box, mx = x + w / 2 + f.dx, my = y + h / 2 + f.dy, cos = Math.cos(f.turn.turn), sin = Math.sin(f.turn.turn);
  const at = (px: number, py: number): Point => { const u = px * f.turn.sx + py * f.turn.sy * f.turn.slant, v = py * f.turn.sy; return [mx + u * cos - v * sin, my + u * sin + v * cos]; };
  return { corners: [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)], middle: [mx, my] };
}
const lying = (f: Floating, frame: number): Piece | null => { const p = f.pieces.get(frame); return p ? movePiece(turnPiece(p, f.turn), f.dx, f.dy) : null; };
const unmoved = (f: Floating): boolean => f.kind === 'move' && f.pieces === f.first && !f.dx && !f.dy && f.turn.sx === 1 && f.turn.sy === 1 && !f.turn.turn && !f.turn.slant;
/** the layer with it, as it lies */
function withFloat(f: Floating, frame: number): Cel {
  const base = celOf(f.doc, frame, f.layer), under = f.under.get(frame) ?? base, p = lying(f, frame);
  if (!p || unmoved(f)) return base;
  const g = layerGrid(f.doc, f.layer, base), made = putPiece(under, g, p), lay = (q: Grid) => ({ x0: Math.max(0, Math.floor((q.x - g.x) / g.pw)), y0: Math.max(0, Math.floor((q.y - g.y) / g.ph)), x1: Math.min(g.w, Math.ceil((q.x + q.w * q.pw - g.x) / g.pw)), y1: Math.min(g.h, Math.ceil((q.y + q.h * q.ph - g.y) / g.ph)) }), a = lay(p.g);
  return a.x1 > a.x0 && a.y1 > a.y0 ? obey(f.doc, frame, f.layer.id, under, made, f.rule, a) : made;
}
function show(f: Floating): void {
  useFloat.setState({ now: f });
  const had = new Map<number, OverCel>();
  putLive({
    floating: true, guide: { box: floatBox(f) },
    over: (frame) => { if (!f.frames.includes(frame)) return null; let o = had.get(frame); if (!o) { o = { id: f.layer.id, cel: withFloat(f, frame) }; had.set(frame, o); } return o; },
  });
}
const mine: Unsettled = { put: putDown, drop: dropFloat };
function begin(f: Omit<Floating, 'turn' | 'dx' | 'dy' | 'first'>): void { show({ ...f, first: f.pieces, turn: STILL, dx: 0, dy: 0 }); settleWith(f.own); }
type Box = Floating['box'];
/** What is selected of a layer (all that is drawn in it, when nothing is) in each of some frames, in one box round all of them: a
 *  frame that has nothing there has an empty piece. Null: there is nothing in any of them. `of`: what is taken, when that is not
 *  what the layer has. */
export function piecesIn(st: PaintState, layer: PaintLayer, frames: readonly number[], of: (f: number, g: Grid) => { px: Uint8Array; px2?: Uint8Array } = f => celOf(st.doc, f, layer)): { pieces: Piece[]; box: Box } | null {
  const all = frames.map(f => { const g = layerGrid(st.doc, layer, celOf(st.doc, f, layer)); return liftPiece(of(f, g), g, st.sel); }), there = all.filter(p => !!p), some = there[0];
  if (!some) return null;
  const x = Math.min(...there.map(p => p.g.x)), y = Math.min(...there.map(p => p.g.y)), x1 = Math.max(...there.map(p => p.g.x + p.g.w * p.g.pw)), y1 = Math.max(...there.map(p => p.g.y + p.g.h * p.g.ph)), box = { x, y, w: x1 - x, h: y1 - y };
  const none = (n: number): Uint8Array => new Uint8Array(n).fill(NONE);
  return { box, pieces: all.map(p => framed(p ?? { g: some.g, px: none(some.px.length), ...(some.px2 ? { px2: none(some.px2.length) } : {}) }, box)) };
}
/** What is selected (or all that is drawn in the layer) taken out of it, or a copy of it. Whether there was anything. */
export function liftNow(copy = false): boolean {
  settlePaint();
  const st = paint(), at = drawnIn(st), all = at && piecesIn(st, at.layer, at.frames);
  if (!at || !all) return false;
  // (in several frames: one box round all of them, and each of them turned around its middle)
  const under = new Map(at.frames.map((f) => { const cel = celOf(st.doc, f, at.layer); return [f, copy ? cel : clearSel(cel, layerGrid(st.doc, at.layer, cel), st.sel)]; }));
  begin({ kind: 'move', what: copy ? 'Copy' : 'Move', copy, doc: st.doc, rule: st.rule, layer: at.layer, frames: at.frames, pieces: new Map(at.frames.map((f, i) => [f, all.pieces[i]])), under, box: all.box, sel: st.sel, own: mine });
  return true;
}
/** The box of what Move and turn would take, before it is pressed: it has its handles as soon as the tool is chosen. Found anew when
 *  what it is of is another. */
let rest: { of: readonly unknown[]; box: Box | null } = { of: [], box: null };
function restBox(): Box | null {
  const st = paint(), l = layerOf(st.doc, st.layer);
  if (st.tool !== 'move' || now() || !l || l.locked || !l.visible || movesSprites(st) || onlyLooking()) return null;
  const frames = framesInto(st), of = [st.doc, st.sel, l.id, frames[0], frames.length];
  if (of.some((v, i) => v !== rest.of[i])) rest = { of, box: piecesIn(st, l, frames)?.box ?? null };
  return rest.box;
}
/** what the handles are around: what lies over the layer, or what would be taken out of it */
function held(): Pick<Floating, 'box' | 'turn' | 'dx' | 'dy'> | null { const f = now(); if (f) return f; const box = restBox(); return box && { box, turn: STILL, dx: 0, dy: 0 }; }
toTake.box = () => { const f = now() ? null : held(); return f && floatBox(f); };
/** a piece with nothing around it up to a box */
function framed(p: Piece, b: Box): Piece {
  const { g } = p, w = Math.round(b.w / g.pw), h = Math.round(b.h / g.ph), ox = Math.round((g.x - b.x) / g.pw), oy = Math.round((g.y - b.y) / g.ph);
  if (!ox && !oy && w === g.w && h === g.h) return p;
  const f = (px: Uint8Array): Uint8Array => { const out = new Uint8Array(w * h).fill(NONE); for (let y = 0; y < g.h; y++) out.set(px.subarray(y * g.w, (y + 1) * g.w), (y + oy) * w + ox); return out; };
  return { g: { ...g, w, h, x: b.x, y: b.y }, px: f(p.px), ...(p.px2 ? { px2: f(p.px2) } : {}) };
}
/** A piece from somewhere else laid over the layer, in all the frames that are drawn in: what is pasted, a text. Of several pieces
 *  each frame gets one, in turn. `own`: it is another's, who changes it as it lies (the text that is typed). */
export function floatPiece(p: readonly Piece[], kind: FloatKind, what: string, own: Unsettled | null = null): boolean {
  const was = now(), lies = own && was?.own === own ? was : null, { g } = p[0];
  if (!own) settlePaint();
  const st = paint(), at = lies ? { layer: lies.layer, frames: lies.frames } : drawnIn(st);
  if (!at) return false;
  const pieces = new Map(at.frames.map((f, i) => [f, p[i % p.length]])), under = new Map(at.frames.map(f => [f, celOf(st.doc, f, at.layer)])), box = { x: g.x, y: g.y, w: g.w * g.pw, h: g.h * g.ph };
  const base = { kind, what, doc: st.doc, rule: st.rule, layer: at.layer, frames: at.frames, pieces, under, box, sel: null, own: own ?? mine };
  if (lies) show({ ...base, first: pieces, turn: lies.turn, dx: lies.dx, dy: lies.dy }); else begin(base);
  return true;
}
const gone = (): void => { useFloat.setState({ now: null }); settleWith(null); putLive({ over: null, guide: null, floating: false }); };
/** what lies over the layer, as it lies, in each of its frames, and which of them is shown */
export function piecesLying(): { pieces: Piece[]; shown: number } | null {
  const f = now();
  if (!f) return null;
  return { pieces: f.frames.map(k => lying(f, k)!), shown: Math.max(0, f.frames.indexOf(shownFrame())) };
}
/** it is taken away, out of the layer too when it came from there: Delete, and Cut */
export function clearFloat(what: string): void {
  const f = now();
  if (!f) return;
  if (f.kind !== 'move' || f.copy || paint().doc !== f.doc) { unsettlePaint(); return; }
  gone();
  editPaint(what, withCels(f.doc, f.layer.id, f.frames.map(k => [k, f.under.get(k)!] as const)), { layer: f.layer.id, sel: null });
}
/** in the picture where it lies, as one step; it stays selected */
export function putDown(): void {
  const f = now();
  if (!f) return;
  gone();
  if (unmoved(f) || paint().doc !== f.doc) return;
  const p = lying(f, f.frames.includes(shownFrame()) ? shownFrame() : f.frames[0]), on = p && gridSel(p.g, p.px.map(v => +(v !== NONE)));
  editPaint(f.what, withCels(f.doc, f.layer.id, f.frames.map(k => [k, withFloat(f, k)] as const)), { layer: f.layer.id, sel: f.kind === 'text' ? paint().sel : f.sel || f.kind === 'paste' ? on : null });
}
export function dropFloat(): void { if (now()) gone(); }
/** a copy of it left where it lies; it is still held */
export function stampFloat(): void {
  const f = now();
  if (!f) return;
  const { turn, dx, dy } = f, doc = withCels(f.doc, f.layer.id, f.frames.map(k => [k, withFloat(f, k)] as const));
  gone();
  editPaint(f.kind === 'text' ? 'Text' : 'Copy', doc, { layer: f.layer.id, sel: f.sel });
  const layer = doc.layers.find(l => l.id === f.layer.id)!;
  begin({ ...f, kind: 'paste', what: 'Copy', own: mine, doc, layer, under: new Map(f.frames.map(k => [k, celOf(doc, k, layer)])) });
  const n = now();
  if (n) show({ ...n, turn, dx, dy });
}
const change = (p: Partial<Floating>): void => { const f = now(); if (f) show({ ...f, ...p }); };
/** moved by so many of the layer's pixels */
export function nudgeFloat(dx: number, dy: number): void { const f = now(), g = f && [...f.pieces.values()][0]?.g; if (f && g) change({ dx: f.dx + dx * g.pw, dy: f.dy + dy * g.ph }); }
export const turnFloat = (t: Partial<PieceTurn>): void => { const f = now(); if (f) change({ turn: { ...f.turn, ...t } }); };
export const placeFloat = (x: number | null, y: number | null): void => { const f = now(); if (f) change({ dx: x == null ? f.dx : x - f.box.x, dy: y == null ? f.dy : y - f.box.y }); };
/** turned over as it lies (what was turned or slanted one way is then the other way), or a quarter round, pixel for pixel */
export function flipFloat(across: boolean): void { const f = now(); if (f) change({ pieces: new Map([...f.pieces].map(([k, p]) => [k, flipPiece(p, across)])), turn: { ...f.turn, turn: -f.turn.turn, slant: -f.turn.slant } }); }
export const quarterFloat = (way: 1 | -1): void => { const f = now(); if (f) change({ turn: { ...f.turn, turn: Math.atan2(Math.sin(f.turn.turn + (way * Math.PI) / 2), Math.cos(f.turn.turn + (way * Math.PI) / 2)) } }); };

// ---- held by the pointer ------------------------------------------------------------------------------------------
export type Grip = { kind: 'in' } | { kind: 'turn'; from: number } | { kind: 'corner' | 'side'; n: number; anchor: Point };
let grip: { how: Grip; from: PaintPoint; was: Floating } | null = null;
const inside = (pts: readonly (readonly [number, number])[], x: number, y: number): boolean => { let on = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on; } return on; };
/** what of the box is at a place: a handle, what is in it, or nothing */
export function gripAt(p: { x: number; y: number }): Grip | null {
  const f = held();
  if (!f) return null;
  const box = floatBox(f), h = handlesOf(box), [x, y] = onCanvas(p.x, p.y), near = (q: readonly [number, number], r = 9): boolean => Math.hypot(q[0] - x, q[1] - y) <= r * sight().dpr, mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (near(h.turn, 11)) return { kind: 'turn', from: Math.atan2(p.y - box.middle[1], p.x - box.middle[0]) };
  // (a box smaller than its handles is only moved)
  const wide = Math.hypot(h.corners[1][0] - h.corners[0][0], h.corners[1][1] - h.corners[0][1]), tall = Math.hypot(h.corners[3][0] - h.corners[0][0], h.corners[3][1] - h.corners[0][1]), c = box.corners as Point[];
  if (Math.min(wide, tall) > 22 * sight().dpr || !inside(box.corners, p.x, p.y)) {
    for (let n = 0; n < 4; n++) if (near(h.corners[n])) return { kind: 'corner', n, anchor: c[(n + 2) % 4] };
    for (let n = 0; n < 4; n++) if (near(h.sides[n])) return { kind: 'side', n, anchor: mid(c[(n + 2) % 4], c[(n + 3) % 4]) };
  }
  return inside(box.corners, p.x, p.y) ? { kind: 'in' } : null;
}
/** the pointer's sign over the box */
export function gripCursor(g: Grip | null): string | null {
  const f = held();
  if (!g || !f) return null;
  if (g.kind === 'in') return 'move';
  if (g.kind === 'turn') return 'grab';
  const a = ((f.turn.turn * 180) / Math.PI + (g.kind === 'corner' ? [45, 135, 45, 135][g.n] : [90, 0, 90, 0][g.n]) + 360) % 180;
  return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
}
/** Pressed on it: whether it is taken hold of. `lifted`: by the press that took it out of the layer, which moves it, wherever on it
 *  that was, unless that was one of its handles. */
export function holdFloat(p: PaintPoint, lifted: Grip | null = null): boolean {
  const how: Grip | null = lifted ?? gripAt(p), f = now();
  if (!how || !f) return false;
  grip = { how, from: p, was: f };
  return true;
}
const snapped = (v: number, step: number): number => Math.round(v / step) * step;
/** the C64's letters stand in the cells of its screen (the sprites have none) */
export const textInCells = (st: PaintState): boolean => st.textCells && (st.font === 'c64' || st.font === 'c64low') && !layerOf(st.doc, st.layer)?.sprites;
export function dragFloat(p: PaintPoint): void {
  if (!grip) return;
  const { how, from, was } = grip, g = [...was.pieces.values()][0].g, to = layerGrid(was.doc, was.layer, celOf(was.doc, was.frames[0], was.layer)), snap = paint().snap || (was.kind === 'text' && textInCells(paint()));
  if (how.kind === 'in') {
    let dx = p.x - from.x, dy = p.y - from.y;
    if (p.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    dx += was.dx; dy += was.dy;
    const left = Math.min(...floatBox(was).corners.map(c => c[0])) - was.dx, top = Math.min(...floatBox(was).corners.map(c => c[1])) - was.dy;
    // (on the layer's pixels, or on the C64's cells)
    if (snap) { dx = snapped(left + dx, 8) - left; dy = snapped(top + dy, 8) - top; } else { dx = snapped(was.box.x + dx - to.x, to.pw) + to.x - was.box.x; dy = snapped(was.box.y + dy - to.y, to.ph) + to.y - was.box.y; }
    change({ dx, dy });
    return;
  }
  const box = floatBox(was);
  if (how.kind === 'turn') {
    let a = was.turn.turn + Math.atan2(p.y - box.middle[1], p.x - box.middle[0]) - how.from;
    if (p.shift) a = snapped(a, Math.PI / 12);
    change({ turn: { ...was.turn, turn: a } });
    return;
  }
  /* made larger from the corner or the side that lies still: the pointer's place seen from there, turned back */
  const cos = Math.cos(was.turn.turn), sin = Math.sin(was.turn.turn), vx = p.x - how.anchor[0], vy = p.y - how.anchor[1], u = vx * cos + vy * sin, v = -vx * sin + vy * cos, W = was.box.w, H = was.box.h;
  const sideX = how.kind === 'corner' ? [-1, 1, 1, -1][how.n] : [0, 1, 0, -1][how.n], sideY = how.kind === 'corner' ? [-1, -1, 1, 1][how.n] : [-1, 0, 1, 0][how.n];
  let w = sideX ? snapped(u * sideX, g.pw) : W * was.turn.sx, h = sideY ? snapped(v * sideY, g.ph) : H * was.turn.sy;
  if (how.kind === 'corner' && !p.shift) { const k = Math.abs(w / W) > Math.abs(h / H) ? Math.abs(w / W) : Math.abs(h / H); w = snapped(W * k, g.pw) * (Math.sign(w) || 1); h = snapped(H * k, g.ph) * (Math.sign(h) || 1); }
  if (!w) w = g.pw; if (!h) h = g.ph;
  const cx = sideX ? (w * sideX) / 2 : 0, cy = sideY ? (h * sideY) / 2 : 0, mx = how.anchor[0] + cx * cos - cy * sin, my = how.anchor[1] + cx * sin + cy * cos;
  change({ turn: { ...was.turn, sx: w / W, sy: h / H }, dx: mx - (was.box.x + W / 2), dy: my - (was.box.y + H / 2) });
  const n = now();
  if (n) putLive({ guide: { box: floatBox(n), text: `${Math.round(Math.abs(w))} × ${Math.round(Math.abs(h))}, ${Math.round(Math.abs(w / W) * 100)}%${Math.abs(w / W - h / H) > 0.005 ? ` × ${Math.round(Math.abs(h / H) * 100)}%` : ''}`, at: [p.x, p.y] } });
}
export function letFloat(): void { grip = null; const n = now(); if (n) putLive({ guide: { box: floatBox(n) } }); }
/** the pointer leaves it as it was when it was taken hold of */
export function ungripFloat(): boolean { if (!grip) return false; const { was } = grip; grip = null; show(was); return true; }

// ---- sprites' places ----------------------------------------------------------------------------------------------
/** whether the layer is moved as sprites: one over a picture, with nothing selected */
export const movesSprites = (st: PaintState = paint()): boolean => { const l = st.doc.layers.find(x => x.id === st.layer); return !!l?.sprites && !st.doc.mat && !st.sel; };
/** sprites on their way: where they were in each of the frames, and how far they are from there */
interface Moving { st: PaintState; layer: PaintLayer; frames: readonly number[]; at: ReadonlyMap<number, Point>; shown: number; by: Point }
function movingOf(st: PaintState, layer: PaintLayer, frames: readonly number[]): Moving {
  const at = new Map(frames.map((f) => { const g = layerGrid(st.doc, layer, celOf(st.doc, f, layer)); return [f, [g.x, g.y] as Point]; }));
  return { st, layer, frames, at, shown: frames.includes(shownFrame()) ? shownFrame() : frames[0], by: [0, 0] };
}
const spritesAt = (s: Moving, f: number, by: Point): Point => { const [x, y] = s.at.get(f)!, t = tidySprites({ ...s.layer.sprites!, x: x + by[0], y: y + by[1] }); return [t.x, t.y]; };
/** they are seen so far from where they were, and where that is, as the VIC counts, is said at the pointer */
function showMoved(s: Moving, by: Point, p: PaintPoint): void {
  const place = spritesAt(s, s.shown, by), had = new Map<number, OverCel>();
  s.by = by;
  putLive({
    over: (f) => { if (!s.frames.includes(f)) return null; let o = had.get(f); if (!o) { const [x, y] = spritesAt(s, f, by); o = { id: s.layer.id, cel: { ...celOf(s.st.doc, f, s.layer), x, y } }; had.set(f, o); } return o; },
    guide: { text: `X ${spriteX(place[0], s.layer.sprites!.wide)}, Y ${spriteY(place[1])}`, at: [p.x, p.y], place },
  });
}
/** they are where they were moved to, as one step */
function movedSprites(s: Moving): void { if ((s.by[0] || s.by[1]) && paint().doc === s.st.doc) moveSprites(s.st.doc, s.layer, s.frames, f => spritesAt(s, f, s.by)); }
let sprites: (Moving & { from: PaintPoint }) | null = null;
export function holdSprites(p: PaintPoint): void {
  const st = paint(), d = drawnIn(st);
  if (d?.layer.sprites) sprites = { ...movingOf(st, d.layer, d.frames), from: p };
}
export function dragSprites(p: PaintPoint): void {
  const s = sprites;
  if (!s) return;
  let dx = Math.round(p.x - s.from.x), dy = Math.round(p.y - s.from.y);
  if (p.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  const [x0, y0] = s.at.get(s.shown)!;
  if (s.st.snap) { dx = snapped(x0 + dx, 8) - x0; dy = snapped(y0 + dy, 8) - y0; }
  showMoved(s, [dx, dy], p);
}
export function letSprites(): void {
  const s = sprites;
  sprites = null;
  putLive({ over: null, guide: null });
  if (s) movedSprites(s);
}
export const unholdSprites = (): boolean => { if (!sprites) return false; sprites = null; putLive({ over: null, guide: null }); return true; };
/** whether the next press in the picture says where the sprites of the layer are, whatever the tool is */
export const usePlacing = create<{ on: boolean }>(() => ({ on: false }));
export const isPlacing = (): boolean => usePlacing.getState().on;
function placed(): void { usePlacing.setState({ on: false }); settled(aiming); putLive({ over: null, guide: null }); }
/** (whatever else is done with the picture leaves it, and the sprites are where they were) */
const aiming: Unsettled = { put: placed, drop: placed };
/** their upper left corner at the pointer, in all the frames that are drawn in as far to the same side */
function aim(p: PaintPoint): Moving | null {
  const st = paint(), l = layerOf(st.doc, st.layer);
  if (!isPlacing() || !l?.sprites) return null;
  const s = movingOf(st, l, framesInto(st)), [x, y] = s.at.get(s.shown)!, k = st.snap ? 8 : 1;
  showMoved(s, [Math.floor(p.x / k) * k - x, Math.floor(p.y / k) * k - y], p);
  return s;
}
/** What the pointer does meanwhile: they follow it, pressed or not, and stay where it is let go. The right button leaves it. */
export const placeHand: PaintHand = {
  over: (p) => { aim(p); }, down: (p) => { if (p.right) placed(); else aim(p); }, move: (p) => { aim(p); },
  up: (p) => { const s = aim(p); if (!s) return; placed(); movedSprites(s); },
  cancel: () => { const was = isPlacing(); if (was) placed(); return was; },
};
/** the pointer is not over the picture: they are seen where they are */
export const placeAway = (): void => { if (isPlacing()) putLive({ over: null, guide: null }); };
/** the place of the layer's sprites is pointed out in the picture; asked for once more it is left */
export function placeByPointer(): void {
  if (isPlacing()) { placed(); return; }
  if (heldBack()) return;
  settlePaint(); stopPaint();
  const d = paint().doc.mat ? null : drawnIn();
  if (!d?.layer.sprites) return;
  settleWith(aiming); usePlacing.setState({ on: true });
}
/** The sprites' places changed: in some frames, or (when all of them have them where the layer says) of the layer itself. */
export function moveSprites(doc: PaintDoc, layer: PaintLayer, frames: readonly number[], to: (f: number) => Point, merge?: string): void {
  const own = doc.frames.some(f => f.cels[layer.id]?.x != null || f.cels[layer.id]?.y != null);
  if (!own && frames.length === doc.frames.length) { const [x, y] = to(frames[0]); editPaint('Move sprites', setLayer(doc, layer.id, { sprites: { x, y } }), { merge }); return; }
  editPaint('Move sprites', withCels(doc, layer.id, frames.map((f) => { const [x, y] = to(f); return [f, { ...celOf(doc, f, layer), x, y }] as const; })), { merge });
}
/** The sprites of the layer so far to a side, in all the frames that are drawn in: a step by the arrow keys. */
export function nudgeSprites(dx: number, dy: number, merge = 'nudge'): void {
  settlePaint();
  const st = paint(), d = drawnIn(st);
  if (!d?.layer.sprites) return;
  moveSprites(st.doc, d.layer, d.frames, (f) => { const g = layerGrid(st.doc, d.layer, celOf(st.doc, f, d.layer)), t = tidySprites({ ...d.layer.sprites!, x: g.x + dx, y: g.y + dy }); return [t.x, t.y]; }, merge);
}
/** where the sprites of a layer are in the frame that is shown */
export function spritesNow(st: PaintState, l: PaintLayer): Point { const g = layerGrid(st.doc, l, celOf(st.doc, Math.min(st.doc.frames.length - 1, st.frame), l)); return [g.x, g.y]; }
/** the sprites of the layer with their corner there (null: as it is), and those of the other frames that are drawn in as far to a side */
export function placeSprites(x: number | null, y: number | null): void { const st = paint(), l = layerOf(st.doc, st.layer); if (!l?.sprites || heldBack()) return; const [x0, y0] = spritesNow(st, l); nudgeSprites(x == null ? 0 : x - x0, y == null ? 0 : y - y0, 'move-sprites'); }
/** what is selected (or the whole layer) turned over or a quarter round in place: a command, without the box */
export function flipNow(how: 'across' | 'down' | 'right' | 'left'): void {
  const had = !!now();
  if (!had && !liftNow()) return;
  if (how === 'across' || how === 'down') flipFloat(how === 'across'); else quarterFloat(how === 'right' ? 1 : -1);
  if (!had) { change({ what: how === 'across' ? 'Flip across' : how === 'down' ? 'Flip upside down' : 'Turn' }); putDown(); }
}
export const isFloating = (): boolean => live().floating;
