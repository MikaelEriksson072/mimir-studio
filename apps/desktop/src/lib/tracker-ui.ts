/* What SidTracker's parts use of the window around them (spec 10.10): the app's messages and its right-click menu,
 * put here by the tab, so that they need not be handed down through every part. */
import type { MenuItem, ToastKind } from './types';

export const trkUi: { toast: (msg: string, kind?: ToastKind) => void; menu: (x: number, y: number, items: MenuItem[]) => void } = {
  toast: () => undefined, menu: () => undefined,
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
/** The keys given back to the tracker when what had them is gone (a field that was left, a window that was closed): to
 *  `to` when it is there still, else to the tab. Nothing is done when something has taken them. */
export function backToKeys(to?: HTMLElement | null): void {
  requestAnimationFrame(() => { const a = document.activeElement; if (!a || a === document.body) (to?.isConnected ? to : document.querySelector<HTMLElement>('.trk'))?.focus({ preventScroll: true }); });
}
/** keys are the tracker's only while nothing is typed in a field */
export const inField = (e: { target: EventTarget | null }): boolean => e.target instanceof HTMLElement && !!e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable=true]');
