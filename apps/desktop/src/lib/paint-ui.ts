/* What Paint's parts use of the window around them (spec 10.12): the app's messages and its right-click menu, put here by the
 * tab, and which of Paint's own dialogs is open. */
import { create } from 'zustand';
import { live, settlePaint } from '../store/paint';
import type { ContextMenuState, MenuItem, ToastKind } from './types';

export const pntUi: { toast: (msg: string, kind?: ToastKind, of?: string) => void; menu: (x: number, y: number, items: MenuItem[], of?: Pick<ContextMenuState, 'owner' | 'side'>) => void; noMenu: () => void;
  /** the manual's part about Paint, in its tab */
  manual?: () => void;
  /** Convert picture opened on pictures of this computer (null: they are picked), and what it makes put in Paint (paint-convert.ts) */
  convert?: (files: { name: string; bytes: Uint8Array }[] | null) => void } = {
  toast: () => undefined, menu: () => undefined, noMenu: () => undefined,
};
export type PntDialogName = 'new' | 'export' | 'palette' | 'adjust' | 'size' | 'mode' | 'effect' | 'move' | 'clip' | 'brush' | 'help' | 'fix' | 'convert';
/** those that stand in the column at the right, beside the picture they change, and are no dialogs over it */
export const PNT_DOCKS: readonly PntDialogName[] = ['palette', 'adjust', 'fix', 'effect', 'move'];
/** the dialog that is open, and what it is about */
export const usePntDialog = create<{ name: PntDialogName | null; of?: unknown }>(() => ({ name: null }));
export const closePnt = (): void => { if (!usePntAsk.getState().ask) usePntDialog.setState({ name: null, of: undefined }); };
/** The question whether the picture is saved before another takes its place. It lies over whatever is open, which is there
 *  again when the answer is Cancel. */
export interface LeaveAsk { what: string; answer: (a: 'save' | 'drop' | 'cancel') => void }
export const usePntAsk = create<{ ask: LeaveAsk | null }>(() => ({ ask: null }));
/** a part beside the picture is open */
export const docked = (): PntDialogName | null => { const n = usePntDialog.getState().name; return n && PNT_DOCKS.includes(n) ? n : null; };
/** and nothing is drawn meanwhile: what it shows is made of the picture as it was (the palette and the cells' room are no such
 *  things: what is chosen there is done at once) */
export const onlyLooking = (): boolean => { const n = docked(); return !!n && n !== 'palette' && n !== 'fix'; };
/** how the open part is left with nothing of it kept, as Esc does (the part puts it here) */
export const pntDock: { leave: (() => void) | null } = { leave: null };
export const leaveDock = (): void => { if (pntDock.leave) pntDock.leave(); else closePnt(); };
/** What changes the picture waits while a part beside it shows what it would make of it: whether that is so, and it is said. */
export function heldBack(): boolean {
  if (!onlyLooking()) return false;
  pntUi.toast('What is open beside the picture comes first: do it, or leave it with Esc', 'info');
  return true;
}
/** opened, and what was open left: what floats is put down first, for those that work with the picture */
export function openPnt(name: PntDialogName, of?: unknown): void {
  // (it is open beside the picture already: it goes on as it is set; the palette goes to the colour that is asked for)
  if (docked() === name && name !== 'palette') return;
  if (onlyLooking()) leaveDock();
  if (!['palette', 'help'].includes(name)) settlePaint();
  usePntDialog.setState({ name, of });
}
/** the movement that is being set: the picture is dragged to where it is to end */
export const pntDrag: { to: ((dx: number, dy: number, phase: 'down' | 'move' | 'up') => void) | null } = { to: null };
/** the quick wheel: where it was opened on the screen (null: it is not) */
export const usePntWheel = create<{ at: { x: number; y: number } | null }>(() => ({ at: null }));
/** the keys given to the tab when nothing else has them */
export const pntKeys = (): void => { document.querySelector<HTMLElement>('.pnt')?.focus({ preventScroll: true }); };
/** The arrow keys go to what the pointer is over: the picture, whose pieces they move, also when a list beside it was pressed last. */
export const overPicture = (): boolean => !!live().at;
/** what comes while the pointer is held waits until it is let go (paint-pointer.ts does it) */
export const pntLater: { run: (f: () => void) => void } = { run: f => f() };
/** keys are Paint's only while nothing is typed in a field */
export const inField = (e: { target: EventTarget | null }): boolean => e.target instanceof HTMLElement && !!e.target.closest('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable=true]');
/** something another thread or a file is waited for: said in the bar */
export const usePntBusy = create<{ what: string | null }>(() => ({ what: null }));
export async function busyWith<T>(what: string, f: () => Promise<T>): Promise<T> {
  usePntBusy.setState({ what });
  try { return await f(); } finally { usePntBusy.setState({ what: null }); }
}
