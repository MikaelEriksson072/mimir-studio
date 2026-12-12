/* The cartridge attached to Mimir's C64 (spec 13.2h): a cartridge image (.crt) in the whole C64's expansion port beside
 * the program, an Action Replay beside a game. It is the app's, for every program and project and both debuggers (the
 * re-assembler's and the Assembler's), until it is detached: each whole C64 started while it is attached is powered
 * on with it and taken to READY, past the cartridge's start menu, where the program is started as with nothing in
 * the port; or, with the start left to the cartridge (`leave`), it starts from the cartridge's reset with the
 * program in memory (core attach-cart.ts). It is attached and detached in the C64 screen's head (ScriptScreenPanel's
 * `cart`) and in the menu on the arrow beside Debug. It is remembered: the image's bytes are kept with the user's
 * preferences (localStorage), so the app starts with it in the port again, as it was closed. */
import { create } from 'zustand';
import { attachCart, b64dec, b64enc, type AsmC64, type AttachedCart } from '@mimir/core';
import type { ToastKind } from './types';
import { errorText, store } from './util';

interface C64CartState {
  /** the cartridge in the port (null: none), and the one taken out last, to put back with a click */
  cart: AttachedCart | null;
  last: AttachedCart | null;
  /** the start is left to the cartridge (the cartridge in the port has it as its `own`): the C64 starts from its
   *  reset with the program in memory; false: Mimir takes it to READY and starts the program there */
  leave: boolean;
  put: (c: AttachedCart) => void;
  out: () => void;
  setLeave: (leave: boolean) => void;
}

const withStart = (c: AttachedCart, leave: boolean): AttachedCart => ({ ...c, own: leave });

/** where the cartridge in the port is kept between the app's runs: its file's name and bytes ({ name, crt: base64 };
 *  null: the port is empty), and who starts the program with it */
const CART_KEY = 'kr.c64cart', LEAVE_KEY = 'kr.c64cartLeave';
/** the largest image kept (a megabyte's cartridge and its headers: base64 in localStorage, which has a few MB) */
export const CART_KEEP_MAX = 1200 * 1024;
/** the file's bytes each cartridge was read from (by its image): what is kept is the file as it was picked */
const files = new WeakMap<object, { name: string; bytes: Uint8Array }>();

/** the cartridge that was in the port as the app was last closed, read again (null: none, or it cannot be read now) */
function keptCart(leave: boolean): AttachedCart | null {
  const k = store.get<unknown>(CART_KEY, null);
  if (!k || typeof k !== 'object') return null;
  const { name, crt } = k as { name?: unknown; crt?: unknown };
  if (typeof name !== 'string' || typeof crt !== 'string' || !crt) return null;
  try {
    const bytes = b64dec(crt), c = attachCart(bytes, name);
    files.set(c.image, { name, bytes });
    return withStart(c, leave);
  } catch { return null; }
}
/** The cartridge in the port written where it is kept (null: the port is empty). False: it could not be (the image is
 *  too large, or the storage is full or not there): the app then starts with an empty port. */
function keepCart(c: AttachedCart | null): boolean {
  const f = c && files.get(c.image);
  try {
    if (!f || f.bytes.length > CART_KEEP_MAX) { localStorage.removeItem(CART_KEY); return !c; }
    localStorage.setItem(CART_KEY, JSON.stringify({ name: f.name, crt: b64enc(f.bytes) }));
    return true;
  } catch {
    try { localStorage.removeItem(CART_KEY); } catch { /* (no storage) */ }
    return !c;
  }
}

const leave0 = store.get<unknown>(LEAVE_KEY, false) === true;

export const useC64Cart = create<C64CartState>(set => ({
  cart: keptCart(leave0), last: null, leave: leave0,
  put: c => set(s => ({ cart: withStart(c, s.leave), last: null })),
  out: () => set(s => ({ cart: null, last: s.cart ?? s.last })),
  // (the cartridge in the port is a new one then: a run going on in the whole C64 starts anew with it)
  setLeave: leave => set(s => ({ leave, cart: s.cart ? withStart(s.cart, leave) : null })),
}));

/** the last cartridge put in was written where it is kept (false: it is in the port until the app closes only) */
let kept = true;
useC64Cart.subscribe((s, prev) => {
  if (s.leave !== prev.leave) store.set(LEAVE_KEY, s.leave);
  // (the same image with another start is the same cartridge)
  if (s.cart?.image !== prev.cart?.image) kept = keepCart(s.cart);
});

type Toast = (msg: string, kind?: ToastKind) => void;

/** what a cartridge attached means for the runs, said once it is in the port */
const attachedText = (c: AttachedCart, leave: boolean): string =>
  `Attached ${c.text}: Mimir's whole C64 is switched on with it in its expansion port and ${leave ? 'starts from the cartridge\'s reset, the program in memory' : 'taken to READY, past the cartridge\'s start menu, where the program is started as before'} (Debug, and Build & Run or Run in Mimir's C64).${c.freezer ? ' Its freeze button is in the cartridge\'s menu in the C64 screen\'s head.' : ''} It stays there for every program and project, also when Mimir is started again; detach it there to start the program with nothing in the port`;
/** said when the cartridge put in could not be kept for the app's next start */
const notKept = (c: AttachedCart): string => `${c.text} is in the port until Mimir is closed: its image could not be kept for the next start (it is larger than ${Math.round(CART_KEEP_MAX / 1024)} KB, or the storage of the preferences is full)`;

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
  files.set(c.image, { name, bytes });
  useC64Cart.getState().put(c);
  if (c.repaired) toast(`${name} was repaired on the way in: ${c.repaired}`, 'warn');
  toast(attachedText(c, useC64Cart.getState().leave), 'ok');
  if (!kept) toast(notKept(c), 'warn');
  return true;
}

/** the cartridge taken out last, put back */
export function attachC64CartAgain(toast: Toast): void {
  const c = useC64Cart.getState().last;
  if (!c) return;
  useC64Cart.getState().put(c);
  toast(attachedText(c, useC64Cart.getState().leave), 'ok');
  if (!kept) toast(notKept(c), 'warn');
}

/** who starts the program with a cartridge attached: Mimir at READY, or the cartridge (`leave`) */
export function leaveC64CartStart(leave: boolean, toast: Toast): void {
  const s = useC64Cart.getState();
  if (s.leave === leave) return;
  s.setLeave(leave);
  const c = s.cart?.text ?? 'a cartridge attached';
  toast(leave ? `The start is left to ${c}: the C64 starts from the cartridge's reset with the program in memory, and nothing is typed (the cartridge's own menu, its fast loader)`
    : `Mimir starts the program with ${c}: the C64 is taken to READY, past the cartridge's start menu, and the program is started there`, 'ok');
}

/** the cartridge taken out of the port */
export function detachC64Cart(toast: Toast): void {
  const c = useC64Cart.getState().cart;
  if (!c) return;
  useC64Cart.getState().out();
  toast(`Detached ${c.text}: Mimir's C64 starts the program with nothing in its expansion port, from now on and when Mimir is started again`, 'ok');
}

/** The reset button of a debugger's whole C64 pressed (AsmC64.reset), and what it did said. `running`: the run goes on
 *  by itself (else the machine stands at the first instruction of the reset). */
export function resetC64(m: AsmC64, running: boolean, toast: Toast): void {
  m.reset();
  const cart = m.cart ? m.attached ?? 'its cartridge' : null;
  toast(`The C64 is reset${cart ? ` with ${cart} in its expansion port: the cartridge starts anew (its start menu, where it has one)` : ': the KERNAL starts it anew, to READY'}. Memory is as it was, the program still in it, and nothing is typed${running ? '' : '. Continue or Step runs it on from the reset'}`, 'info');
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
  /** the start is left to the cartridge (false: Mimir takes it to READY and starts the program there) */
  leave: boolean;
  onLeave: (leave: boolean) => void;
  onAttach: () => void;
  onAgain: () => void;
  onDetach: () => void;
  onFreeze: () => void;
  /** the C64's reset button: a whole C64 runs now (`canReset`), and the button pressed */
  canReset: boolean;
  onReset: () => void;
}

/**
 * The cartridge for a C64 screen's head. `own`: the program's own cartridge in the port, in words (a cartridge
 * project's; null: none), with which none is attached; `running`: a whole C64 runs now, `canFreeze` its cartridge's
 * freeze button works, `onFreeze` presses it; `canReset`: a whole C64 is there to reset, `onReset` presses its reset
 * button.
 */
export function screenCart(s: Pick<C64CartState, 'cart' | 'last' | 'leave'>, o: { toast: Toast; own?: string | null; canFreeze: boolean; onFreeze: () => void; canReset: boolean; onReset: () => void }): ScreenCart {
  const own = o.own ?? null;
  return {
    now: own ?? s.cart?.text ?? null, own: !!own, last: own ? null : s.last?.text ?? null,
    fixed: own ? 'The project is a cartridge: its own is in the C64\'s expansion port, which has room for one' : null,
    freezer: own ? o.canFreeze : !!s.cart?.freezer, canFreeze: o.canFreeze,
    leave: s.leave, onLeave: leave => leaveC64CartStart(leave, o.toast),
    onAttach: () => void pickC64Cart(o.toast), onAgain: () => attachC64CartAgain(o.toast), onDetach: () => detachC64Cart(o.toast), onFreeze: o.onFreeze,
    canReset: o.canReset, onReset: o.onReset,
  };
}
