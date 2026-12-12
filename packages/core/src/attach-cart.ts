/* =====================================================================
 * A cartridge attached to Mimir's C64 (spec 13.2h): a cartridge image (.crt) that is not the program's own, put in the
 * whole C64's expansion port beside the program, as a hand plugs an Action Replay into the C64 before it is switched
 * on. The C64 a Debug or a run starts is then powered on with it, and the program's start waits for the cartridge:
 * the C64 is taken to READY with it first, past the cartridge's start menu (the key that leaves it pressed: an Action
 * Replay's F3, Normal reset), and there the program is started as with nothing in the port, RUN or SYS typed or its
 * file loaded (AsmC64's cartAtReady). The cartridge's freeze button is there to be pressed while the program runs.
 *
 * Or the start is left to the cartridge (AttachedCart.own, and when nothing gets it to READY): the C64 starts from
 * its reset, so the cartridge has the machine first (a freezer's start menu, a fast loader's, a monitor's), with the
 * program's files in memory where they load and the disk in drive 8, and nothing is typed.
 *
 * It is the machine's, not the project's: the listing has none of its banks (AsmC64.here gives NOWHERE for its ROM),
 * and what runs in it is shown as the memory is (the debugger's live code).
 * ===================================================================== */
import { CART_FREEZERS, CART_TYPES, type CartImage } from '@mimir/sindri';
import type { AsmC64Cart } from './asm-c64';
import { crtTypeName, parseCrt, repairCrt } from './c64/crt';

/** A cartridge attached to Mimir's C64: the image for its port, and what it is. */
export interface AttachedCart {
  /** the image's file name, and the cartridge's own name in its header ('': it has none) */
  file: string;
  title: string;
  /** the hardware type (CRT_TYPES) and its name: `Action Replay` */
  hw: number;
  kind: string;
  /** it has a freeze button */
  freezer: boolean;
  /** the image as Sindri's cartridge takes it */
  image: CartImage;
  /** what it is, in words: `Action Replay (bacchus.CRT)` */
  text: string;
  /** the image was cut short and was put right on the way in (repairCrt): what was wrong, in a sentence */
  repaired?: string;
  /** the start is left to the cartridge: the C64 starts from its reset with the program in memory and nothing is
   *  typed (missing: Mimir takes it to READY and starts the program there) */
  own?: boolean;
}

/**
 * A cartridge image read for Mimir's C64's expansion port. It throws, with the reason in a sentence, for a file that
 * is no C64 cartridge image, and for a cartridge of a kind Sindri's C64 does not have (cart.ts).
 */
export function attachCart(bytes: Uint8Array, file: string): AttachedCart {
  const fixed = repairCrt(bytes, file), crt = parseCrt(fixed ? fixed.bytes : bytes, file);
  const kind = crtTypeName(crt.hw);
  if (!CART_TYPES.has(crt.hw)) throw new Error(`${file} is a cartridge of a kind Mimir's C64 does not have (${kind}): it cannot be attached. VICE runs it`);
  if (!crt.chips.length) throw new Error(`${file} has no ROM in it: there is nothing to attach`);
  const title = crt.name.trim();
  return {
    file, title, hw: crt.hw, kind, freezer: CART_FREEZERS.has(crt.hw),
    image: { hw: crt.hw, exrom: crt.exrom, game: crt.game, chips: crt.chips.map(c => ({ bank: c.bank, load: c.load, bytes: c.data })) },
    text: `${kind} (${file})`,
    ...(fixed ? { repaired: fixed.note } : {}),
  };
}

/** The attached cartridge for a whole C64 (AsmC64Options.cart) beside a program whose own bytes are `written` (64 KB,
 *  a byte for each address the program has): none of its banks is the listing's. */
export const attachedCartFor = (c: AttachedCart, written: Uint8Array): AsmC64Cart => ({ image: c.image, bases: new Map(), ram: written.subarray(0, 0x10000), attached: c.text, ...(c.own ? { own: true } : {}) });
