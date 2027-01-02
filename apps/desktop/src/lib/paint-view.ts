/* What is seen in Paint's drawing field (spec 10.12): the picture drawn large on one canvas, and on another over it what is not
 * the picture's own: the border's shade, the cells and the pixels, what is selected, the frames before and after, the places the
 * C64 has no room for, and what the tool is at. Everything here is in whole pixels of the display, so that the C64's pixels are
 * all of one size. */
import { create } from 'zustand';
import {
  borderOpen, BORDERED, cellHeat, celOf, compile, convColors, layerGrid, layerOf, NONE, paintField, PAINT_MODES, paintView, selEdges, spriteLines, viewRgba, wrongPlaces, type Compiled, type Grid, type PaintDoc, type PaintField, type PaintLayer, type PaintSel, type PaintView, type Rgba,
} from '@mimir/core';
import { framesOfClip, live, overOf, paint, shownFrame, usePaint, usePaintPlay, type PaintBox, type PaintGuide, type PaintState } from '../store/paint';
import { cssVar } from './util';

// ---- where the picture lies ---------------------------------------------------------------------------------------
/** `z`: the display's pixels for each of the C64's; `ox`, `oy`: where the field's corner is on the canvas, whose size is w × h;
 *  `fit`: as large as there is room for, whatever the window's size */
export interface PaintSight { z: number; ox: number; oy: number; w: number; h: number; dpr: number; fit: boolean }
export const ZOOMS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64] as const;
export const usePaintSight = create<PaintSight>(() => ({ z: 2, ox: 0, oy: 0, w: 0, h: 0, dpr: 1, fit: true }));
export const sight = usePaintSight.getState;
const field = (): PaintField => paintField(paint().doc);
/** some of the picture is always there to take hold of */
function held(s: PaintSight, f: PaintField): PaintSight {
  const W = f.w * s.z, H = f.h * s.z, keep = 40;
  return { ...s, ox: Math.round(Math.max(keep - W, Math.min(s.w - keep, s.ox))), oy: Math.round(Math.max(keep - H, Math.min(s.h - keep, s.oy))) };
}
/** What has to be seen when it is as large as there is room for: of the border only the part next to the screen, and the sprites
 *  that lie further out. (A TV does not show its outermost lines either, and without them the picture is often one size larger.) */
const EDGE = 12;
function needed(d: PaintDoc, f: PaintField): { x: number; y: number; w: number; h: number } {
  if (!f.border) return f;
  let x = -EDGE, y = -EDGE, x1 = f.w + 2 * f.x + EDGE, y1 = 200 + EDGE;
  for (const l of d.layers) if (l.sprites && l.visible) for (let i = 0; i < (l.still ? 1 : d.frames.length); i++) { const g = layerGrid(d, l, celOf(d, i, l)); x = Math.min(x, g.x); y = Math.min(y, g.y); x1 = Math.max(x1, g.x + g.w * g.pw); y1 = Math.max(y1, g.y + g.h * g.ph); }
  x = Math.max(f.x, x); y = Math.max(f.y, y);
  return { x, y, w: Math.min(f.x + f.w, x1) - x, h: Math.min(f.y + f.h, y1) - y };
}
function fitted(s: PaintSight, f: PaintField): PaintSight {
  // (what has a border goes on outside what has to be seen, and needs no room around it)
  const n = needed(paint().doc, f), by = f.border ? 0 : 8, z = Math.max(1, Math.floor(Math.min((s.w - by) / n.w, (s.h - by) / n.h)));
  // (in the middle; where it is larger than the room, what has to be seen is)
  const at = (room: number, from: number, size: number, n0: number, n1: number): number => Math.round(size * z <= room ? (room - size * z) / 2 : Math.max(room - size * z, Math.min(0, room / 2 - (n0 + n1 / 2 - from) * z)));
  return { ...s, z, ox: at(s.w, f.x, f.w, n.x, n.w), oy: at(s.h, f.y, f.h, n.y, n.h), fit: true };
}
export const fitSight = (): void => { const s = sight(); if (s.w) usePaintSight.setState(fitted(s, field())); };
/* a picture of another size, or one with a border where the one before had none: as large as there is room for */
usePaint.subscribe((s, was) => { if (s.doc === was.doc) return; const a = paintField(s.doc), b = paintField(was.doc); if (a.w !== b.w || a.h !== b.h) fitSight(); });
/** The room for it is w × h now. `above`: what is over it took some of that room or gave some back, and no more than that was changed:
 *  the picture stays where it is on the display then, for a pen may be drawing in it. */
export function sizeSight(w: number, h: number, dpr: number, above = false): void {
  const s = sight(), n = { ...s, w, h, dpr };
  if (above && s.w === w && s.dpr === dpr) { usePaintSight.setState({ ...n, oy: s.oy + h - s.h }); return; }
  usePaintSight.setState(s.fit || !s.w ? fitted(n, field()) : held({ ...n, ox: s.ox + (w - s.w) / 2, oy: s.oy + (h - s.h) / 2 }, field()));
}
/** larger or smaller around a place on the canvas (the middle of it, when none is given) */
export function zoomSight(to: number | 'in' | 'out', at?: readonly [number, number]): void {
  const s = sight(), z = to === 'in' ? ZOOMS.find(v => v > s.z) ?? s.z : to === 'out' ? [...ZOOMS].reverse().find(v => v < s.z) ?? s.z : to, [x, y] = at ?? [s.w / 2, s.h / 2];
  if (z === s.z && !s.fit) return;
  usePaintSight.setState(held({ ...s, z, ox: x - ((x - s.ox) * z) / s.z, oy: y - ((y - s.oy) * z) / s.z, fit: false }, field()));
}
export const panSight = (dx: number, dy: number): void => { const s = sight(); usePaintSight.setState(held({ ...s, ox: s.ox + dx, oy: s.oy + dy, fit: false }, field())); };
/** a part of the screen as large as there is room for */
export function sightOn(b: { x: number; y: number; w: number; h: number }): void {
  const s = sight(), f = field(), room = Math.min((s.w * 0.9) / b.w, (s.h * 0.9) / b.h), z = [...ZOOMS].reverse().find(v => v <= room) ?? 1;
  usePaintSight.setState(held({ ...s, z, ox: s.w / 2 - (b.x - f.x + b.w / 2) * z, oy: s.h / 2 - (b.y - f.y + b.h / 2) * z, fit: false }, f));
}
/** a place on the canvas (the display's pixels) as one of the C64's screen, and back */
export const placeAt = (px: number, py: number): { x: number; y: number } => { const s = sight(), f = field(); return { x: (px - s.ox) / s.z + f.x, y: (py - s.oy) / s.z + f.y }; };
export const onCanvas = (x: number, y: number): [number, number] => { const s = sight(), f = field(); return [(x - f.x) * s.z + s.ox, (y - f.y) * s.z + s.oy]; };

// ---- the picture --------------------------------------------------------------------------------------------------
/** As a TV has it: the colours of two lines one over the other are mixed (a PAL set's delay line), and run a little to the
 *  sides; how bright each pixel is stays. */
export function tvLook(img: Rgba): Rgba {
  const { width: w, height: h, data: d } = img, out = new Uint8ClampedArray(d.length), U = new Float32Array(w * h), V = new Float32Array(w * h), Y = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], y = 0.299 * r + 0.587 * g + 0.114 * b; Y[i] = y; U[i] = b - y; V[i] = r - y; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, up = y ? i - w : i, l = x ? 1 : 0, r = x < w - 1 ? 1 : 0, soft = (c: Float32Array) => (c[i] * 2 + c[i - l] + c[i + r] + c[up] * 2 + c[up - l] + c[up + r]) / 8;
    const luma = (Y[i] * 6 + Y[i - l] + Y[i + r]) / 8, u = soft(U), v = soft(V), p = i * 4;
    out[p] = luma + v; out[p + 2] = luma + u; out[p + 1] = (luma - 0.299 * (luma + v) - 0.114 * (luma + u)) / 0.587; out[p + 3] = d[p + 3];
  }
  return { width: w, height: h, data: out };
}
const canvasOf = (img: Rgba, had?: HTMLCanvasElement | null): HTMLCanvasElement => {
  const c = had ?? document.createElement('canvas');
  if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
  c.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  return c;
};

/** a frame as it is seen now, with what is going on in it */
export interface Seen { doc: PaintDoc; frame: number; c: Compiled; v: PaintView }
let seen: (Seen & { key: string; over: unknown }) | null = null;
export function seenNow(st: PaintState = paint(), frame = shownFrame()): Seen {
  const over = overOf(frame), l = layerOf(st.doc, st.layer), key = `${st.view}|${frame}|${l?.sprites ? l.id : ''}`;
  if (seen && seen.doc === st.doc && seen.key === key && seen.over === over) return seen;
  const c = compile(st.doc, frame, over ? { over } : {});
  // (the sprites of the layer that is drawn in are seen in a closed border too: else nothing would be seen of what is drawn)
  seen = { doc: st.doc, frame, c, v: paintView(st.doc, c, { drawn: st.view === 'drawn', through: !!l?.sprites && !usePaintPlay.getState().on }), key, over };
  return seen;
}
/** the same of any frame, without what is going on in it */
export const seenBare = (st: PaintState, frame: number): PaintView => paintView(st.doc, compile(st.doc, frame), { drawn: st.view === 'drawn', through: !!layerOf(st.doc, st.layer)?.sprites });
/** the one of the two pictures that is shown while they are in turn (null: they are mixed) */
export const eyeOf = (st: PaintState, turn: 0 | 1): 0 | 1 | null => (st.eye === 'first' ? 0 : st.eye === 'second' ? 1 : st.eye === 'flicker' ? turn : null);

const small: (HTMLCanvasElement | null)[] = [null, null];
let drawn: { v: PaintView; palette: string; tv: boolean; which: (0 | 1 | null)[] } | null = null;
/** the picture on its canvas */
export function drawPicture(ctx: CanvasRenderingContext2D, turn: 0 | 1): void {
  const st = paint(), s = sight(), { v } = seenNow(st), which = eyeOf(st, turn), k = which === 1 ? 1 : 0;
  if (!drawn || drawn.v !== v || drawn.palette !== st.doc.palette || drawn.tv !== st.tv) drawn = { v, palette: st.doc.palette, tv: st.tv, which: [] };
  if (!(k in drawn.which) || drawn.which[k] !== which) { const img = viewRgba(v, st.doc.palette, which); small[k] = canvasOf(st.tv ? tvLook(img) : img, small[k]); drawn.which[k] = which; }
  const W = v.field.w * s.z, H = v.field.h * s.z;
  ctx.clearRect(0, 0, s.w, s.h);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small[k]!, s.ox, s.oy, W, H);
  if (st.tv && s.z >= 3) { ctx.fillStyle = 'rgba(0,0,0,.28)'; const line = Math.max(1, Math.round(s.z / 4)); for (let y = 0; y < v.field.h; y++) ctx.fillRect(s.ox, s.oy + (y + 1) * s.z - line, W, line); }
  if (st.onion && !usePaintPlay.getState().on) drawOnion(ctx, st);
}

/** what the layers are like beside what is drawn in them: seen or not, in this order, and where their sprites are */
const layersKey = (d: PaintDoc): string => `${d.mode}|${d.w}|${d.h}|${d.mat ? Object.values(d.mat).join() : ''}|${d.layers.map(l => `${l.id}${l.visible ? '' : '-'}${l.sprites ? Object.values(l.sprites).join() : ''}`).join(';')}`;

// ---- the frames before and after ----------------------------------------------------------------------------------
const onions = new WeakMap<object, { key: string; a: Uint8Array }>();
/** what is drawn in a frame, without the background */
function onlyDrawn(st: PaintState, f: number): Uint8Array {
  const at = st.doc.frames[f], key = layersKey(st.doc), had = onions.get(at);
  if (had?.key === key) return had.a;
  const { a } = paintView(st.doc, compile(st.doc, f), { drawn: true, clear: true });
  onions.set(at, { key, a });
  return a;
}
let onionAt: { doc: PaintDoc; f: number; over: unknown; key: string; c: HTMLCanvasElement } | null = null;
/** The frames before this one in red and those after in blue, where nothing is drawn in this one; where something else is, weaker. */
function drawOnion(ctx: CanvasRenderingContext2D, st: PaintState): void {
  const s = sight(), f = st.frame, over = overOf(f), key = `${st.onionBack}|${st.onionAhead}|${st.onionShare}|${st.clip}`, field_ = paintField(st.doc);
  if (!onionAt || onionAt.doc !== st.doc || onionAt.f !== f || onionAt.over !== over || onionAt.key !== key) {
    const [from, to] = framesOfClip(st), n = to - from + 1, rgb = convColors(st.doc.palette), now = over ? paintView(st.doc, compile(st.doc, f, { over }), { drawn: true, clear: true }).a : onlyDrawn(st, f), data = new Uint8ClampedArray(now.length * 4);
    const put = (g: number, share: number, tint: readonly number[]) => {
      if (g === f) return;
      const was = onlyDrawn(st, g);
      for (let i = 0; i < now.length; i++) {
        const c = was[i];
        if (c === NONE || c === now[i] || data[i * 4 + 3]) continue;
        const a = now[i] === NONE ? share : share * 0.45, p = i * 4;
        for (let k = 0; k < 3; k++) data[p + k] = rgb[c][k] * 0.45 + tint[k] * 0.55;
        data[p + 3] = a * 255;
      }
    };
    const inside = f >= from && f <= to, near = (d: number): number => (inside && n > 1 && st.loop ? from + ((((f - from + d) % n) + n) % n) : f + d);
    for (let k = 1; k <= Math.max(st.onionBack, st.onionAhead); k++) for (const [d, tint] of [[-k, [255, 60, 70]], [k, [60, 130, 255]]] as const) { const g = near(d); if (k <= (d < 0 ? st.onionBack : st.onionAhead) && g >= 0 && g < st.doc.frames.length) put(g, st.onionShare / (0.6 + 0.4 * k) * 1.4, tint); }
    onionAt = { doc: st.doc, f, over, key, c: canvasOf({ width: field_.w, height: field_.h, data }, onionAt?.c) };
  }
  ctx.drawImage(onionAt.c, s.ox, s.oy, field_.w * s.z, field_.h * s.z);
}

// ---- what lies over it --------------------------------------------------------------------------------------------
const outlines = new WeakMap<PaintSel, ReturnType<typeof selEdges>>();
const edgesOf = (s: PaintSel) => { let e = outlines.get(s); if (!e) { e = selEdges(s); outlines.set(s, e); } return e; };
/** slanted lines over a part of the canvas */
function hatched(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step: number): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.beginPath();
  for (let k = -h - (((x + y) % step) + step) % step; k < w; k += step) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
  ctx.stroke(); ctx.restore();
}
/** the first pixels of each line that FLI cannot draw in */
export const fliBlind = (d: PaintDoc): number => (['fli', 'afli', 'ifli'].includes(d.mode) ? 24 : 0);

/** the border's shade: closed dark and hatched, opened lighter, each of its parts as it is */
function drawBorder(ctx: CanvasRenderingContext2D, st: PaintState, f: PaintField): void {
  const s = sight(), { doc } = st, open = { side: doc.side || doc.mat?.whole || null, ends: doc.ends || doc.mat?.whole || null };
  const xs = [f.x, 0, doc.w, f.x + f.w], ys = [f.y, 0, doc.h, f.y + f.h];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    if (r === 1 && c === 1) continue;
    const isOpen = borderOpen(open, ((xs[c] + xs[c + 1]) >> 1) + BORDERED.left, ((ys[r] + ys[r + 1]) >> 1) + BORDERED.top), x = (xs[c] - f.x) * s.z + s.ox, y = (ys[r] - f.y) * s.z + s.oy, w = (xs[c + 1] - xs[c]) * s.z, h = (ys[r + 1] - ys[r]) * s.z;
    ctx.fillStyle = isOpen ? 'rgba(150,140,255,.16)' : 'rgba(10,10,16,.42)';
    ctx.fillRect(x, y, w, h);
    if (!isOpen) { ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.lineWidth = 1; hatched(ctx, x, y, w, h, 9); }
  }
  const [x, y] = onCanvas(0, 0);
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
  ctx.strokeRect(x - 0.5, y - 0.5, doc.w * s.z + 1, doc.h * s.z + 1);
  ctx.setLineDash([]);
}
/** lines every `dx` and `dy` pixels of a part of the screen */
function grid(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dx: number, dy: number, colour: string): void {
  const s = sight(), [px, py] = onCanvas(x, y), W = w * s.z, H = h * s.z;
  // (only those that are on the canvas)
  ctx.fillStyle = colour;
  for (let k = Math.max(0, Math.ceil(-px / (dx * s.z))) * dx; k <= w; k += dx) { const at = px + k * s.z; if (at > s.w) break; ctx.fillRect(at, py, 1, H); }
  for (let k = Math.max(0, Math.ceil(-py / (dy * s.z))) * dy; k <= h; k += dy) { const at = py + k * s.z; if (at > s.h) break; ctx.fillRect(px, at, W, 1); }
}
/** a frame round a layer's sprites, outside their own pixels: light between two dark lines, so that it is seen on every colour */
function frameRound(ctx: CanvasRenderingContext2D, g: Grid): void {
  const s = sight(), [x, y] = onCanvas(g.x, g.y), w = g.w * g.pw * s.z, h = g.h * g.ph * s.z, t = Math.max(1, Math.round(1.5 * s.dpr));
  for (const [out, wide, colour] of [[0, 1, 'rgba(0,0,0,.8)'], [1, t, '#ffcd5a'], [1 + t, 1, 'rgba(0,0,0,.8)']] as const) { const far = out + wide / 2; ctx.strokeStyle = colour; ctx.lineWidth = wide; ctx.strokeRect(x - far, y - far, w + 2 * far, h + 2 * far); }
}
/** a line that is seen over every colour: light on dark */
function twice(ctx: CanvasRenderingContext2D, path: () => void, colour = '#fff', width = 1): void {
  ctx.beginPath(); path(); ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = width + 2; ctx.stroke();
  ctx.beginPath(); path(); ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke();
}
function ants(ctx: CanvasRenderingContext2D, sel: PaintSel, t: number): void {
  const path = () => { for (const [x0, y0, x1, y1] of edgesOf(sel)) { const [a, b] = onCanvas(x0, y0), [c, d] = onCanvas(x1, y1); ctx.moveTo(a + 0.5, b + 0.5); ctx.lineTo(c + 0.5, d + 0.5); } };
  ctx.lineWidth = 1;
  ctx.beginPath(); path(); ctx.strokeStyle = '#000'; ctx.stroke();
  ctx.beginPath(); path(); ctx.strokeStyle = '#fff'; ctx.setLineDash([5, 5]); ctx.lineDashOffset = -Math.floor(t / 90) % 10; ctx.stroke();
  ctx.setLineDash([]); ctx.lineDashOffset = 0;
}
/** where the handles of a box are: its corners, the middle of its sides, and the one that turns it */
export function handlesOf(box: NonNullable<PaintGuide['box']>): { corners: [number, number][]; sides: [number, number][]; turn: [number, number] } {
  const at = box.corners.map(([x, y]) => onCanvas(x, y)), mid = (a: readonly number[], b: readonly number[]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], top = mid(at[0], at[1]), low = mid(at[2], at[3]), len = Math.hypot(top[0] - low[0], top[1] - low[1]) || 1, far = 26 * sight().dpr;
  return { corners: at, sides: at.map((p, i) => mid(p, at[(i + 1) % 4])), turn: [top[0] + ((top[0] - low[0]) / len) * far, top[1] + ((top[1] - low[1]) / len) * far] };
}
function handles(ctx: CanvasRenderingContext2D, box: PaintBox, dpr: number): void {
  const h = handlesOf(box), r = 4 * dpr;
  twice(ctx, () => { h.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); const top = h.sides[0]; ctx.moveTo(...top); ctx.lineTo(...h.turn); }, cssVar('--accent-hi') || '#b5aeff');
  for (const [x, y] of [...h.corners, ...h.sides]) { ctx.fillStyle = '#fff'; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(x - r, y - r, 2 * r, 2 * r); }
  ctx.beginPath(); ctx.arc(h.turn[0], h.turn[1], r * 1.2, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke();
}
/** what the tool shows under the pointer before it is pressed: put here by the tool (paint-draw.ts) */
export const underPointer: { draw: ((ctx: CanvasRenderingContext2D) => void) | null } = { draw: null };
/** the box of what Move and turn would take, which it has not taken yet: put here by paint-float.ts */
export const toTake: { box: () => PaintBox | null } = { box: () => null };

/** all that lies over the picture; `t`: the time, for what moves */
export function drawOver(ctx: CanvasRenderingContext2D, t: number): void {
  const st = paint(), s = sight(), { doc } = st, f = paintField(doc), playing = usePaintPlay.getState().on, { guide, floating } = live(), l = layerOf(doc, st.layer), frame = shownFrame();
  ctx.clearRect(0, 0, s.w, s.h);
  const [px, py] = onCanvas(f.x, f.y);
  ctx.strokeStyle = 'rgba(128,128,150,.55)'; ctx.lineWidth = 1; ctx.strokeRect(px - 0.5, py - 0.5, f.w * s.z + 1, f.h * s.z + 1);
  if (f.border && st.border === 'shade' && !playing) drawBorder(ctx, st, f);
  if (!playing) {
    const now = seenNow(st, frame), cell = doc.mat ? null : 8;
    const blind = fliBlind(doc);
    if (blind) { const [x, y] = onCanvas(0, 0); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; hatched(ctx, x, y, blind * s.z, doc.h * s.z, 7); }
    if (st.heat) {
      const heat = cellHeat(doc, frame, now.c);
      if (heat) for (let n = 0; n < heat.n.length; n++) { const k = heat.n[n], [x, y] = onCanvas((n % heat.cols) * 8, Math.floor(n / heat.cols) * 8); if (!k) continue; ctx.fillStyle = k > heat.room ? 'rgba(255,60,60,.55)' : k === heat.room ? 'rgba(255,190,60,.34)' : 'rgba(70,210,130,.24)'; ctx.fillRect(x, y, 8 * s.z, 8 * s.z); }
    }
    if (st.pixels && s.z >= 10 && !l?.sprites && cell) grid(ctx, 0, 0, doc.w, doc.h, PAINT_MODES[doc.mode].pw, 1, 'rgba(140,140,160,.20)');
    if (st.cells && s.z >= 2 && cell && !l?.sprites) grid(ctx, 0, 0, doc.w, doc.h, cell, cell, `rgba(150,150,175,${s.z >= 4 ? 0.42 : 0.24})`);
    if (l?.sprites) {
      const over = overOf(frame), g = layerGrid(doc, l, over?.id === l.id ? over.cel : celOf(doc, frame, l)), cw = (l.sprites.mc ? 12 : 24) * g.pw, ch = 21 * g.ph, w = g.w * g.pw, h = g.h * g.ph;
      if (st.pixels && s.z >= 10) grid(ctx, g.x, g.y, g.w * g.pw, g.h * g.ph, g.pw, g.ph, 'rgba(140,140,160,.20)');
      // (over a picture only those between two of them: what is round all of them is the frame, which is a switch of its own)
      if (st.cells && doc.mat) grid(ctx, g.x, g.y, w, h, cw, ch, 'rgba(255,205,90,.6)');
      else if (st.cells) { const [x, y] = onCanvas(g.x, g.y); ctx.fillStyle = 'rgba(255,205,90,.6)'; for (let k = 1; k < l.sprites.cols; k++) ctx.fillRect(x + k * cw * s.z, y, 1, h * s.z); for (let k = 1; k < l.sprites.rows; k++) ctx.fillRect(x, y + k * ch * s.z, w * s.z, 1); }
      // (and while they are moved it is always there: one with nothing drawn in it would not be seen)
      if (!doc.mat && (st.spriteBox || guide?.place)) frameRound(ctx, g);
    }
    if (st.marks) {
      // (a corner of each place where something was drawn that the C64 has no room for)
      const all = wrongPlaces(doc, now.c), size = Math.max(5, Math.min(8 * s.dpr, s.z * 3));
      for (const b of all) { const [x, y] = onCanvas(b.x + b.w, b.y); ctx.beginPath(); ctx.moveTo(x - size, y); ctx.lineTo(x, y); ctx.lineTo(x, y + size); ctx.closePath(); ctx.fillStyle = '#ff4d5e'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1; ctx.stroke(); }
      if (!doc.mat && now.c.sprites.length) for (const r of spriteLines(doc, frame).over) { const [x, y] = onCanvas(f.x, r.from); ctx.fillStyle = '#ff4d5e'; ctx.fillRect(x - 5 * s.dpr, y, 3 * s.dpr, (r.to - r.from + 1) * s.z); }
    }
    if (st.sym.x || st.sym.y || st.sym.turns > 1) {
      const [cx, cy] = onCanvas(st.sym.cx, st.sym.cy), far = s.w + s.h;
      ctx.setLineDash([6, 4]);
      twice(ctx, () => { if (st.sym.x) { ctx.moveTo(cx, py); ctx.lineTo(cx, py + f.h * s.z); } if (st.sym.y) { ctx.moveTo(px, cy); ctx.lineTo(px + f.w * s.z, cy); } for (let k = 0; st.sym.turns > 1 && k < st.sym.turns; k++) { const a = (k / st.sym.turns) * 2 * Math.PI; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * far, cy + Math.sin(a) * far); } }, '#6ff0e0');
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(cx, cy, 5 * s.dpr, 0, 2 * Math.PI); ctx.fillStyle = '#6ff0e0'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  if (st.sel && !floating && !(guide && guide.sel !== undefined) && !playing) ants(ctx, st.sel, t);
  const rest = guide || playing ? null : toTake.box();
  if (rest) handles(ctx, rest, s.dpr);
  if (guide) {
    if (guide.sel) ants(ctx, guide.sel, t);
    if (guide.lines?.length) twice(ctx, () => { for (const [x0, y0, x1, y1] of guide.lines!) { ctx.moveTo(...onCanvas(x0, y0)); ctx.lineTo(...onCanvas(x1, y1)); } });
    for (const d of guide.dots ?? []) { const [x, y] = onCanvas(d[0], d[1]); ctx.beginPath(); ctx.arc(x, y, 4 * s.dpr, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.stroke(); }
    if (guide.box) handles(ctx, guide.box, s.dpr);
    if (guide.text && guide.at) {
      const [x, y] = onCanvas(...guide.at), size = 12 * s.dpr;
      ctx.font = `${size}px ${cssVar('--font-ui') || 'sans-serif'}`;
      const w = ctx.measureText(guide.text).width + 12 * s.dpr;
      let bx = Math.min(s.w - w - 4, x + 14 * s.dpr), by = Math.min(s.h - size * 2, y + 14 * s.dpr);
      // (where sprites are is said over them, or under them when there is no room: beside the pointer it would hide them)
      if (guide.place && l?.sprites) { const [X, Y] = onCanvas(...guide.place), g = layerGrid(doc, l), up = Y - size * 1.7 - 8 * s.dpr; bx = Math.max(4, Math.min(s.w - w - 4, X)); by = up >= 4 ? up : Math.min(s.h - size * 2, Y + g.h * g.ph * s.z + 8 * s.dpr); }
      ctx.fillStyle = 'rgba(15,14,24,.86)'; ctx.fillRect(bx, by, w, size * 1.7); ctx.fillStyle = '#fff'; ctx.fillText(guide.text, bx + 6 * s.dpr, by + size * 1.22);
    }
  }
  if (!playing) underPointer.draw?.(ctx);
}

// ---- small pictures -----------------------------------------------------------------------------------------------
/** a frame as it was drawn, in its own size: all its layers, or one of them */
export function framePicture(doc: PaintDoc, f: number, l: PaintLayer | null = null): HTMLCanvasElement {
  if (!l) return canvasOf(viewRgba(paintView(doc, compile(doc, f), { drawn: true }), doc.palette));
  const rgb = convColors(doc.palette), cel = celOf(doc, f, l), { px } = cel, g = layerGrid(doc, l, cel), data = new Uint8ClampedArray(g.w * g.h * 4);
  for (let i = 0; i < px.length; i++) if (px[i] !== NONE) { const c = rgb[px[i]]; data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255; }
  return canvasOf({ width: g.w, height: g.h, data });
}
/** how wide a small one is at most, and how many of them are kept: a long animation has one for each frame that was looked at */
const THUMB = 128, THUMBS = 900;
const thumbs = new Map<string, HTMLCanvasElement>(), numbers = new WeakMap<object, number>();
let count = 0;
const numberOf = (o: object): number => { let n = numbers.get(o); if (n == null) { n = ++count; numbers.set(o, n); } return n; };
/** The same small: made once for as long as what it is of is as it is, those that were asked for last. */
export function frameThumb(doc: PaintDoc, f: number, layer: string | null = null): HTMLCanvasElement {
  const of = doc.frames[f], l = layer ? layerOf(doc, layer) ?? null : null, cel = l ? of.cels[l.id] : null, g = l ? layerGrid(doc, l, cel) : null;
  const key = g ? `${cel ? numberOf(cel) : 0}|${g.w}x${g.h}|${doc.palette}` : `${numberOf(of)}|${doc.palette}|${doc.bg}|${doc.border}|${layersKey(doc)}`, had = thumbs.get(key);
  // (the one that is asked for is the last to be forgotten)
  if (had) { thumbs.delete(key); thumbs.set(key, had); return had; }
  const full = framePicture(doc, f, l), k = THUMB / full.width;
  let made = full;
  if (k < 1) {
    made = document.createElement('canvas');
    made.width = THUMB; made.height = Math.max(1, Math.round(full.height * k));
    const ctx = made.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(full, 0, 0, made.width, made.height);
  }
  thumbs.set(key, made);
  if (thumbs.size > THUMBS) thumbs.delete(thumbs.keys().next().value!);
  return made;
}
