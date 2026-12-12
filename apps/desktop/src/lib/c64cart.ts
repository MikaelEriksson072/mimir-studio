/* The cartridge attached to Mimir's C64 (spec 13.2h): a cartridge image (.crt) in the whole C64's expansion port beside
 * the program, an Action Replay beside a game. It is the window's, for every program and both debuggers (the
 * re-assembler's and the Assembler's), until it is detached or the app is closed: each whole C64 started while it is
 * attached is powered on with it and starts from its reset (core attach-cart.ts). It is attached and detached in the
 * C64 screen's head (ScriptScreenPanel's `cart`) and in the menu on the arrow beside Debug. */
import { create } from 'zustand';
import { attachCart, type AttachedCart } from '@mimir/core';
import type { ToastKind } from './types';
import { errorText } from './util';

interface C64CartState {
  /** the cartridge in the port (null: none), and the one taken out last, to put back with a click */
  cart: AttachedCart | null;
  last: AttachedCart | null;
  put: (c: AttachedCart) => void;
  out: () => void;
}

export const useC64Cart = create<C64CartState>(set => ({
  cart: null, last: null,
  put: c => set({ cart: c, last: null }),
  out: () => set(s => ({ cart: null, last: s.cart ?? s.last })),
}));

type Toast = (msg: string, kind?: ToastKind) => void;

/** what a cartridge attached means for the runs, said once it is in the port */
const attachedText = (c: AttachedCart): string =>
  `Attached ${c.text}: Mimir's whole C64 is switched on with it in its expansion port and starts from the cartridge's reset, the program in memory (Debug, and Build & Run or Run in Mimir's C64).${c.freezer ? ' Its freeze button is in the cartridge\'s menu in the C64 screen\'s head.' : ''} Detach it there to start the program as before`;

/** A cartridge image picked in a dialog and attached; false: none was (cancelled, or the file cannot be attached:
 *  said). */
export async function pickC64Cart(toast: Toast): Promise<boolean> {
  const kr = window.kr;
  if (!kr?.pickFiles) { toast('A cartridge image is picked in the app (there is no file dialog here)', 'warn'); return false; }
  let picked: Awaited<ReturnType<typeof kr.pickFiles>>;
  try { picked = await kr.pickFiles({ title: 'Attach a cartridge to Mimir\'s C64', filters: [{ name: 'Cartridge images', extensions: ['crt'] }, { name: 'All files', extensions: ['*'] }] }); }
  catch (e) { toast(`The cartridge image was not read: ${errorText(e)}`, 'err'); return false; }
  const f = picked?.files[0];
  if (!f) { if (picked?.skipped.length) toast(`The cartridge image was not read: ${picked.skipped[0]}`, 'err'); return false; }
  return attachC64Cart(f.bytes, f.name, toast);
}

/** A cartridge image's bytes attached (false: it cannot be, said why). */
export function attachC64Cart(bytes: Uint8Array, name: string, toast: Toast): boolean {
  let c: AttachedCart;
  try { c = attachCart(bytes, name); } catch (e) { toast(errorText(e), 'err'); return false; }
  useC64Cart.getState().put(c);
  if (c.repaired) toast(`${name} was repaired on the way in: ${c.repaired}`, 'warn');
  toast(attachedText(c), 'ok');
  return true;
}

/** the cartridge taken out last, put back */
export function attachC64CartAgain(toast: Toast): void {
  const c = useC64Cart.getState().last;
  if (!c) return;
  useC64Cart.getState().put(c);
  toast(attachedText(c), 'ok');
}

/** the cartridge taken out of the port */
export function detachC64Cart(toast: Toast): void {
  const c = useC64Cart.getState().cart;
  if (!c) return;
  useC64Cart.getState().out();
  toast(`Detached ${c.text}: Mimir's C64 starts the program as before`, 'ok');
}

/** The cartridge of a C64 screen's head (ScriptScreenPanel's `cart`): what is in the port, and what its menu does. */
export interface ScreenCart {
  /** the cartridge in the port, in words (null: none), and whether it is one attached here (it can be detached) or
   *  the program's own (a cartridge project's) */
  now: string | null;
  own: boolean;
  /** the one taken out last, to put back (null: none) */
  last: string | null;
  /** why none can be attached (a cartridge project: its own is in the port); null: one can */
  fixed: string | null;
  /** the cartridge has a freeze button; `canFreeze`: it works now (a C64 runs with the cartridge in it, not frozen) */
  freezer: boolean;
  canFreeze: boolean;
  onAttach: () => void;
  onAgain: () => void;
  onDetach: () => void;
  onFreeze: () => void;
}

/**
 * The cartridge for a C64 screen's head. `own`: the program's own cartridge in the port, in words (a cartridge
 * project's; null: none), with which none is attached; `running`: a whole C64 runs now, `canFreeze` its cartridge's
 * freeze button works, `onFreeze` presses it.
 */
export function screenCart(s: Pick<C64CartState, 'cart' | 'last'>, o: { toast: Toast; own?: string | null; canFreeze: boolean; onFreeze: () => void }): ScreenCart {
  const own = o.own ?? null;
  return {
    now: own ?? s.cart?.text ?? null, own: !!own, last: own ? null : s.last?.text ?? null,
    fixed: own ? 'The project is a cartridge: its own is in the C64\'s expansion port, which has room for one' : null,
    freezer: own ? o.canFreeze : !!s.cart?.freezer, canFreeze: o.canFreeze,
    onAttach: () => void pickC64Cart(o.toast), onAgain: () => attachC64CartAgain(o.toast), onDetach: () => detachC64Cart(o.toast), onFreeze: o.onFreeze,
  };
}
