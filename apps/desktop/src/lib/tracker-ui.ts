/* What SidTracker's parts use of the window around them (spec 10.10): the app's messages and its right-click menu,
 * put here by the tab, so that they need not be handed down through every part. */
import type { ContextMenuState, MenuItem, ToastKind } from './types';

export const trkUi: { toast: (msg: string, kind?: ToastKind) => void;
  /** `of`: it is one of a row of menus (the bar's: components/tracker/TrkMenus.tsx) */
  menu: (x: number, y: number, items: MenuItem[], of?: Pick<ContextMenuState, 'owner' | 'side'>) => void;
  /** the menu that is open put away */
  noMenu: () => void;
  /** a project made of the song (the window's dialog; none in a browser, nor in a project) */
  project?: () => void } = {
  toast: () => undefined, menu: () => undefined, noMenu: () => undefined,
};
/** a channel's colour (tracker.css), and what it is called: the voices 1-6, and S for the samples' */
export const trkColour = (ch: number, channels: number): string => (ch === channels - 1 ? 'var(--trk-s)' : `var(--trk-${ch + 1})`);
export const trkChannelName = (ch: number, channels: number): string => (ch === channels - 1 ? 'Samples' : `Voice ${ch + 1}`);
/** the time of the press that put a box away */
let putAt = -1;
/** a box is put away by a press beside it */
export const putAway = (e: { timeStamp: number }): void => { putAt = e.timeStamp; };
/** Whether a press puts a box or a menu away: that is all it is for then. (A menu goes after the press, a box before it.) */
export const putsAway = (e: { timeStamp: number }): boolean => e.timeStamp === putAt || !!document.querySelector('[role=menu]');
/** whether the ready-made sounds have the keys while they are open: from when they are used until an instrument in the list
 *  beside them is pressed */
let theirs = false;
export const soundsHaveKeys = (on: boolean): void => { theirs = on; };
/** the keys given to what has them when nothing else does: the tab, or the ready-made sounds */
export const giveKeys = (): void => ((theirs && document.querySelector<HTMLElement>('.trk-pre')) || document.querySelector<HTMLElement>('.trk'))?.focus({ preventScroll: true });
/** The keys given back to the tracker when what had them is gone (a field that was left, a window that was closed): to
 *  `to` when it is there still. Nothing is done when something has taken them. */
export function backToKeys(to?: HTMLElement | null): void {
  requestAnimationFrame(() => { const a = document.activeElement; if (a && a !== document.body) return; if (to?.isConnected) to.focus({ preventScroll: true }); else giveKeys(); });
}
/** A press folds, moves or opens a part of the tab: what comes under the pointer then is not to have the second press of a
 *  double-click, for it is a voice's Solo, the tempo, the recording of a set. A little shield takes it, until the pointer
 *  has moved or the time for a double-click is out. */
export function onePress(e: { detail: number; clientX: number; clientY: number }): void {
  if (!e.detail) return;
  const shield = document.createElement('i'), end = () => { shield.remove(); window.clearTimeout(wait); window.removeEventListener('pointermove', moved, true); };
  const moved = (m: PointerEvent) => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 7) end(); };
  shield.className = 'trk-shield'; shield.style.left = `${e.clientX}px`; shield.style.top = `${e.clientY}px`;
  // (what has the keys keeps them)
  for (const n of ['pointerdown', 'mousedown']) shield.addEventListener(n, x => { x.preventDefault(); x.stopPropagation(); });
  document.body.append(shield);
  window.addEventListener('pointermove', moved, true);
  const wait = window.setTimeout(end, 500);
}
/** `place` is called each time the tab's parts have got other sizes, and with that the list of instruments another place:
 *  it is drawn wider, the scenes beside it are folded, the window or the side panel is another. */
export function watchParts(place: () => void): () => void {
  const parts = new ResizeObserver(place);
  for (const x of document.querySelectorAll('body, .trk-body > *')) parts.observe(x);
  return () => parts.disconnect();
}
/** keys are the tracker's only while nothing is typed in a field */
export const inField = (e: { target: EventTarget | null }): boolean => e.target instanceof HTMLElement && !!e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable=true]');
