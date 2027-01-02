/* What the cell that is looked at has, and the places the C64 has no room for (spec 10.12): how many there are in the frame that
 * is seen, and the next of them, which is gone to. The cell is the one the pointer is over, or was over last; it is looked up once
 * a refresh at most, and told of when something in it is another. */
import { cellReport, wrongPlaces, type CellReport } from '@mimir/core';
import { create } from 'zustand';
import { paint, shownFrame, usePaint, usePaintLive, usePaintPlay } from '../store/paint';
import { seenNow } from './paint-view';

/** the place the inspector is about, in the screen's pixels, and what the cell there has */
export const useCellAt = create<{ at: { x: number; y: number } | null }>(() => ({ at: null }));
export const useCellSeen = create<{ r: CellReport | null }>(() => ({ r: null }));
/** followed for as long as the tab is shown */
export function watchCell(): () => void {
  let raf = 0, was = '';
  const look = (): void => {
    raf = 0;
    const { at } = useCellAt.getState();
    if (!at || usePaintPlay.getState().on) return;
    const s = seenNow(), r = cellReport(s.doc, s.frame, paint().layer, at.x, at.y, s.c), key = JSON.stringify(r);
    if (key !== was) { was = key; useCellSeen.setState({ r }); }
  };
  const ask = (): void => { if (!raf) raf = requestAnimationFrame(look); };
  const subs = [usePaint.subscribe(ask), useCellAt.subscribe(ask), usePaintPlay.subscribe(ask), usePaintLive.subscribe((s, o) => { if (s.at && s.at !== o.at) useCellAt.setState({ at: s.at }); else if (s.over !== o.over) ask(); })];
  ask();
  return () => { cancelAnimationFrame(raf); subs.forEach(f => f()); };
}

/** how many there are (while something is drawn: with that) */
export function useWrong(): number {
  usePaint(s => s.doc); usePaint(s => s.frame); usePaintLive(s => s.over);
  return usePaintPlay(s => s.on) ? 0 : wrongPlaces(paint().doc, seenNow().c).length;
}
let went = { f: -1, i: -1 };
export function nextWrong(by: 1 | -1 = 1): { x: number; y: number; w: number; h: number } | null {
  const { doc } = paint(), f = shownFrame(), all = wrongPlaces(doc, seenNow().c);
  if (!all.length) return null;
  went = { f, i: went.f === f ? (went.i + by + all.length) % all.length : 0 };
  const b = all[Math.min(went.i, all.length - 1)];
  useCellAt.setState({ at: { x: b.x + b.w / 2, y: b.y + b.h / 2 } });
  return b;
}
