/* The pointer over Paint's drawing field (spec 10.12): a mouse, a pen or a finger, given to the tool that is chosen, to the
 * pipette while Alt is held, or to the view: the middle button, Space and the hand move it, the wheel goes closer and away. What
 * is begun is the tool's until the button is let go, whatever is under the pointer then. */
import { create } from 'zustand';
import { live, paint, putLive, setPaint, usePaintPlay, type PaintTool } from '../store/paint';
import { drawHands, setSize, sizeOf, SIZES, type PaintHand, type PaintPoint } from './paint-draw';
import { gripAt, gripCursor, isPlacing, movesSprites, placeAway } from './paint-float';
import { handNow, handOf } from './paint-hands';
import { stopToDraw } from './paint-play';
import { heldBack, onlyLooking, pntDrag, pntKeys, pntLater, pntUi } from './paint-ui';
import { panSight, placeAt, sight, sightOn, zoomSight } from './paint-view';

/** the keys held that change what the pointer does: the hand with Space, the pipette with Alt (paint-keys.ts) */
export const usePntHeld = create<{ space: boolean; alt: boolean }>(() => ({ space: false, alt: false }));
/** a pen has been used: how hard it is pressed can be drawn with */
export const usePenSeen = create<{ seen: boolean }>(() => ({ seen: false }));
/** the tools Alt is the pipette in */
const PICKS: readonly PaintTool[] = ['brush', 'eraser', 'spray', 'shade', 'smear', 'line', 'curve', 'rect', 'ellipse', 'shape', 'fill', 'gradient', 'cell'];
type Hold = { by: 'hand'; hand: PaintHand; right: boolean; last: PaintPoint; was?: PaintTool } | { by: 'pan'; x: number; y: number; drew: boolean } | { by: 'drag'; x: number; y: number } | { by: 'zoom'; x: number; y: number; out: boolean; to: { x: number; y: number } | null };
let hold: Hold | null = null, pointer = -1, last: { e: Pick<PointerEvent, 'clientX' | 'clientY'>; el: HTMLElement } | null = null;
/** a button is down in the picture */
export const pointerBusy = (): boolean => !!hold;
let after: (() => void) | null = null;
/** done when nothing is held in the picture any more: at once, or as the button is let go */
export function whenLetGo(f: () => void): void { if (hold) { const had = after; after = had ? () => { had(); f(); } : f; } else f(); }
pntLater.run = whenLetGo;
const free = (): void => { const f = after; after = null; f?.(); };
const device = (e: Pick<PointerEvent, 'clientX' | 'clientY'>, el: HTMLElement): [number, number] => { const r = el.getBoundingClientRect(), k = sight().w / (r.width || 1); return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
function pointOf(e: PointerEvent, el: HTMLElement, right: boolean): PaintPoint {
  const p = placeAt(...device(e, el));
  return { ...p, right, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, press: e.pointerType === 'pen' ? e.pressure : null };
}
const picks = (alt: boolean, t = paint().tool): boolean => t === 'pick' || (alt && PICKS.includes(t));

/** the pointer's sign, for what a press would do */
export function signOf(p: { x: number; y: number } | null, alt = usePntHeld.getState().alt): string {
  const st = paint();
  if (hold?.by === 'pan') return 'grabbing';
  if (usePntHeld.getState().space || (st.tool === 'hand' && !onlyLooking() && !isPlacing())) return 'grab';
  if (isPlacing()) return 'crosshair';
  if (onlyLooking()) return pntDrag.to ? 'move' : 'grab';
  if (st.tool === 'zoom') return alt ? 'zoom-out' : 'zoom-in';
  const grip = p && (live().floating || st.tool === 'move') ? gripCursor(gripAt(p)) : null;
  if (grip) return grip;
  if (st.tool === 'move') return movesSprites(st) ? 'move' : 'default';
  if (p && st.sel && ['select', 'lasso', 'wand'].includes(st.tool) && !alt) { const s = st.sel, x = Math.floor(p.x) - s.x, y = Math.floor(p.y) - s.y; if (x >= 0 && y >= 0 && x < s.w && y < s.h && s.on[y * s.w + x]) return 'move'; }
  return st.tool === 'text' ? 'text' : 'crosshair';
}
const sign = (el: HTMLElement): void => { const c = signOf(live().at); if (el.style.cursor !== c) el.style.cursor = c; };

export function pointerDown(e: PointerEvent, el: HTMLElement): void {
  // (the two buttons at the side of a mouse are for back and forward: they draw nothing)
  if (hold || (e.pointerType === 'mouse' && e.button > 2)) return;
  e.preventDefault();
  pntUi.noMenu();
  const [px, py] = device(e, el), { tool } = paint(), placing = isPlacing();
  if (tool !== 'text' || placing) pntKeys();
  if (e.pointerType === 'pen' && !usePenSeen.getState().seen) usePenSeen.setState({ seen: true });
  pointer = e.pointerId;
  try { el.setPointerCapture(pointer); } catch { /* (a pointer that is gone already) */ }
  if (onlyLooking() && e.button === 0 && pntDrag.to && !usePntHeld.getState().space) { const p = placeAt(px, py); hold = { by: 'drag', x: p.x, y: p.y }; pntDrag.to(0, 0, 'down'); return; }
  if (e.button === 1 || usePntHeld.getState().space || (tool === 'hand' && !placing) || onlyLooking()) { hold = { by: 'pan', x: px, y: py, drew: e.button !== 1 && !usePntHeld.getState().space && tool !== 'hand' }; sign(el); return; }
  if (tool === 'zoom' && !placing) { hold = { by: 'zoom', x: px, y: py, out: e.button === 2 || e.altKey, to: null }; return; }
  // (the other end of a pen rubs out)
  const rub = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0), p = pointOf(e, el, e.button === 2), hand = rub ? handOf('eraser') : picks(e.altKey) && !placing ? drawHands.pick : handNow();
  if (!hand) return;
  stopToDraw();
  if (rub) setPaint({ tool: 'eraser' });
  hold = { by: 'hand', hand, right: p.right, last: p, ...(rub ? { was: tool } : {}) };
  putLive({ at: { x: p.x, y: p.y } });
  hand.down(p);
}
export function pointerMove(e: PointerEvent, el: HTMLElement): void {
  last = { e: { clientX: e.clientX, clientY: e.clientY }, el };
  if (hold && e.pointerId !== pointer) return;
  const [px, py] = device(e, el), at = placeAt(px, py);
  if (hold?.by === 'pan') { if (Math.hypot(px - hold.x, py - hold.y) > 1) hold.drew = false; panSight(px - hold.x, py - hold.y); hold.x = px; hold.y = py; putLive({ at: placeAt(px, py) }); return; }
  putLive({ at });
  if (hold?.by === 'drag') { pntDrag.to?.(Math.round(at.x - hold.x), Math.round(at.y - hold.y), 'move'); return; }
  if (hold?.by === 'zoom') {
    const a = placeAt(hold.x, hold.y);
    hold.to = Math.hypot(px - hold.x, py - hold.y) > 6 * sight().dpr ? at : null;
    putLive({ guide: hold.to ? { lines: [[a.x, a.y, at.x, a.y], [at.x, a.y, at.x, at.y], [at.x, at.y, a.x, at.y], [a.x, at.y, a.x, a.y]] } : null });
    return;
  }
  if (hold) {
    // (the other button pressed while one is down: what was begun is left)
    if ((e.buttons & 3) === 3) { cancelPointer(); return; }
    const { hand, right } = hold, all = (e.getCoalescedEvents?.() ?? []).map(c => pointOf(c, el, right)), p = pointOf(e, el, right);
    hold.last = p;
    hand.move?.(p, all.length ? all : [p]);
    return;
  }
  if (!usePntHeld.getState().space && !onlyLooking()) handNow()?.over?.(pointOf(e, el, false));
  sign(el);
}
export function pointerUp(e: PointerEvent, el: HTMLElement): void {
  if (!hold || e.pointerId !== pointer) return;
  const h = hold;
  hold = null;
  if (h.by === 'hand') { h.hand.up?.(pointOf(e, el, h.right)); if (h.was) setPaint({ tool: h.was }); }
  // (pressed to draw while a part beside it is open, and not to pull the picture along: why nothing is drawn is said)
  else if (h.by === 'pan') { if (h.drew) heldBack(); }
  else if (h.by === 'drag') { const p = placeAt(...device(e, el)); pntDrag.to?.(Math.round(p.x - h.x), Math.round(p.y - h.y), 'up'); }
  else if (h.by === 'zoom') {
    putLive({ guide: null });
    if (h.to) { const a = placeAt(h.x, h.y), b = h.to; sightOn({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(a.x - b.x)), h: Math.max(1, Math.abs(a.y - b.y)) }); }
    else zoomSight(h.out ? 'out' : 'in', [h.x, h.y]);
  }
  free();
  sign(el);
}
/** what the pointer is at is left, as if it was never begun; whether there was something */
export function cancelPointer(): boolean {
  if (!hold) return false;
  const h = hold;
  hold = null;
  if (h.by === 'hand') { h.hand.cancel?.(); if (h.was) setPaint({ tool: h.was }); } else putLive({ guide: null });
  free();
  return true;
}
export const pointerGone = (): void => { if (!hold) { putLive({ at: null }); placeAway(); } };
/** Shift, Ctrl or Alt pressed or let go: what is being drawn is as it is with them, and the pointer's sign too */
export function heldChanged(e: Pick<KeyboardEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): void {
  if (hold?.by === 'hand') { const p: PaintPoint = { ...hold.last, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey }; hold.last = p; hold.hand.move?.(p, [p]); }
  if (last?.el.isConnected) sign(last.el);
}
/** how far two fingers have gone apart on a pad since the last step closer, and when; so far is a step */
let pinched = 0, pinchedAt = 0;
const PINCH = 18;
/** the wheel: closer and away around the pointer; with Alt the tip's size, with Shift to the sides; two fingers on a pad move, and
 *  taken apart they go closer */
export function pointerWheel(e: WheelEvent, el: HTMLElement): void {
  e.preventDefault();
  // (a mouse's wheel goes in whole steps of 120, also when the window itself is shown larger)
  const { dpr } = sight(), ticks = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0, notch = e.deltaMode !== 0 || (!e.deltaX && (Math.abs(e.deltaY) >= 80 || (ticks !== 0 && ticks % 120 === 0)));
  if (e.altKey && SIZES[paint().tool] != null) { const n = sizeOf(paint()); setSize(n + (e.deltaY < 0 ? 1 : -1) * (n >= 32 ? 4 : n >= 12 ? 2 : 1)); return; }
  if (e.shiftKey) { panSight(-(e.deltaX || e.deltaY) * dpr, 0); return; }
  if (e.ctrlKey && !notch) {
    pinched = e.timeStamp - pinchedAt > 250 || pinched * e.deltaY < 0 ? e.deltaY : pinched + e.deltaY; pinchedAt = e.timeStamp;
    if (Math.abs(pinched) < PINCH) return;
    pinched = 0;
  }
  if (notch || e.ctrlKey) { zoomSight(e.deltaY < 0 ? 'in' : 'out', device(e as unknown as PointerEvent, el)); if (last) putLive({ at: placeAt(...device(last.e, el)) }); return; }
  panSight(-e.deltaX * dpr, -e.deltaY * dpr);
}
/** pressed twice: what goes on is done (a shape of corners, a text, what lies over the picture) */
export function pointerTwice(): void { if (!usePaintPlay.getState().on && !onlyLooking()) handNow()?.finish?.(); }
