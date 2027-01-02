/* Paint's animation as it plays (spec 10.12): the frames in their order, each for as many fiftieths of a second as it has. What is
 * drawn meanwhile goes into all of them, or into the one that is shown as the play is stopped by it. */
import { frameAt, layerOf, playOrder, type PaintClip } from '@mimir/core';
import { framesOfClip, ontoOf, paint, settleFloat, shownFrame, usePaint, usePaintPlay } from '../store/paint';

let raf = 0, from = 0, order: number[] = [], loops = true;
const TICK = 1000 / 50;
function plan(at: number): void {
  const st = paint(), c: PaintClip | null = st.doc.clips[st.clip] ?? null, p = playOrder(st.doc, c);
  order = p.frames; loops = st.loop && p.loop;
  // (from the frame that is shown, when it is one of them)
  const i = Math.max(0, order.indexOf(at)), before = order.slice(0, i).reduce((n, f) => n + st.doc.frames[f].ticks, 0);
  from = performance.now() - before * TICK;
}
function turn(): void {
  const st = paint(), p = usePaintPlay.getState();
  if (!p.on) return;
  const now = playOrder(st.doc, st.doc.clips[st.clip] ?? null);
  if (now.frames.length !== order.length || now.frames.some((f, i) => f !== order[i]) || loops !== (st.loop && now.loop)) plan(p.frame);
  const t = (performance.now() - from) / TICK, all = order.reduce((n, f) => n + st.doc.frames[f].ticks, 0);
  if (!loops && t >= all) { stopPaint(); return; }
  const f = order[frameAt(st.doc, order, t, loops)] ?? 0;
  if (f !== p.frame) usePaintPlay.setState({ frame: f });
  raf = requestAnimationFrame(turn);
}
export function startPaint(): void {
  const st = paint();
  if (usePaintPlay.getState().on || st.doc.frames.length < 2) return;
  settleFloat();
  const [a, b] = framesOfClip(st), c = st.doc.clips[st.clip], last = c?.way === 'back' ? a : b, at = st.frame < a || st.frame > b || st.frame === last ? (c?.way === 'back' ? b : a) : st.frame;
  plan(at);
  usePaintPlay.setState({ on: true, frame: at });
  cancelAnimationFrame(raf); raf = requestAnimationFrame(turn);
}
/** stopped at the frame that is shown, which is the one that is drawn in from then on (`back`: at the one it was begun from) */
export function stopPaint(back = false): void {
  if (!usePaintPlay.getState().on) return;
  const f = shownFrame();
  cancelAnimationFrame(raf);
  usePaintPlay.setState({ on: false });
  if (!back) usePaint.setState({ frame: f, marked: null });
}
export const togglePaint = (): void => { if (usePaintPlay.getState().on) stopPaint(); else startPaint(); };
/** something is drawn: a stroke that goes into one frame stops the play there (a layer that is the same in all of them goes on) */
export const stopToDraw = (): void => { const st = paint(); if (usePaintPlay.getState().on && ontoOf(st) === 'this' && !layerOf(st.doc, st.layer)?.still) stopPaint(); };
/** the frame before or after, within the clip that is chosen; round its ends */
export function stepFrame(by: 1 | -1): number {
  stopPaint();
  const st = paint(), [a, b] = framesOfClip(st), n = b - a + 1;
  return st.frame < a || st.frame > b ? a : a + ((((st.frame - a + by) % n) + n) % n);
}
