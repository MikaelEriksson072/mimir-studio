/* =====================================================================
 * A cartridge in the C64's expansion port: its ROM in 8 KB banks (ROML, which the C64 can show at $8000-$9fff, and
 * ROMH, at $a000-$bfff or in Ultimax mode at $e000-$ffff), the EXROM and GAME lines that tell the PLA what to show
 * (C64.updateMap), and what the cartridge's own logic does when the program reads or writes the expansion port's I/O
 * ($de00-$deff, I/O 1, and $df00-$dfff, I/O 2): choose a bank, change the lines.
 *
 * The kinds of cartridge here (the hardware types of a .crt file), each as VICE has it:
 *    0  a plain 8 KB, 16 KB or Ultimax cartridge: no logic, the lines as the file gives them
 *    5  Ocean: a write to I/O 1 chooses the bank (bits 0-5); ROML and ROMH show the same bank
 *    7  Fun Play: a write to I/O 1 chooses the bank (bits 3-5 and bit 0: the file numbers its banks by this value, 0,
 *       8, $10 … $38, 1, 9 …), $86 takes the cartridge away and a value with bits 1, 2, 6 and 7 clear brings it back
 *    8  Super Games: a write to $df00 chooses a 16 KB bank (bits 0-1), bit 2 takes the cartridge away, bit 3 locks it
 *   15  C64 Games System (System 3): a write to $de00+n chooses bank n, and so does a read of it
 *   17  Dinamic: a read of $de00+n chooses bank n
 *   19  Magic Desk: a write to I/O 1 chooses the bank (bits 0-6), bit 7 takes the cartridge away
 *   32  EasyFlash: $de00 the bank, $de02 the mode (bit 2 M, bit 1 X, bit 0 G: EXROM low when X, GAME low when G, or
 *       always while M is 0, as its jumper has it at the start), 256 bytes of RAM at $df00; it starts in Ultimax mode
 *
 * Each kind is measured against VICE 3.10 (packages/core/test/sindri-cart.integration.test.ts: a test cartridge's
 * checksum of what it reads through a list of bank and mode changes is VICE's exit code and Sindri's alike). Two were
 * not as first written: the C64 Games System chooses its bank on a read by the address too (not bank 0), and a Fun
 * Play's file gives a chip the register value that chooses it as its bank number.
 *
 * Not here: the flash of an EasyFlash is read only (a write to it does nothing), and the VIC does not see a
 * cartridge's ROM in Ultimax mode (it fetches from RAM as always).
 * ===================================================================== */

/** a chip of a cartridge image: its bank, where the file maps it ($8000, $a000 or $e000) and its bytes */
export interface CartChip { bank: number; load: number; bytes: Uint8Array }
/** A cartridge image as a .crt file has it: the hardware type, the EXROM and GAME lines at reset (0: pulled low, the
 *  line is active) and the chips. */
export interface CartImage { hw: number; exrom: number; game: number; chips: readonly CartChip[] }

export const CART_NORMAL = 0, CART_OCEAN = 5, CART_FUN_PLAY = 7, CART_SUPER_GAMES = 8, CART_C64GS = 15, CART_DINAMIC = 17, CART_MAGIC_DESK = 19, CART_EASYFLASH = 32;
/** the hardware types Sindri's C64 runs */
export const CART_TYPES: ReadonlySet<number> = new Set([CART_NORMAL, CART_OCEAN, CART_FUN_PLAY, CART_SUPER_GAMES, CART_C64GS, CART_DINAMIC, CART_MAGIC_DESK, CART_EASYFLASH]);

const BANK = 0x2000;
/** the bits of a Fun Play's register that choose the bank */
const FUN_PLAY_BANK = 0x39;

export class Cart {
  readonly hw: number;
  /** the lines as they are now: 0 pulled low (active), 1 high */
  exrom: number;
  game: number;
  /** the bank ROML and ROMH show */
  bank = 0;
  /** the lines changed since the C64 last looked (C64.updateMap is due) */
  changed = false;
  private readonly exrom0: number;
  private readonly game0: number;
  /** each bank's 8 KB of ROML and of ROMH (missing: the cartridge has no chip there) */
  private readonly lo = new Map<number, Uint8Array>();
  private readonly hi = new Map<number, Uint8Array>();
  /** an EasyFlash's RAM at $df00, its mode register, and Super Games's lock */
  readonly ram = new Uint8Array(0x100);
  private locked = false;

  constructor(image: CartImage) {
    if (!CART_TYPES.has(image.hw)) throw new Error(`Sindri's C64 has no cartridge of hardware type ${image.hw}`);
    this.hw = image.hw;
    this.exrom0 = image.exrom ? 1 : 0; this.game0 = image.game ? 1 : 0;
    this.exrom = this.exrom0; this.game = this.game0;
    for (const c of image.chips) {
      // 8 KB at a time from where the chip is mapped: a 16 KB chip at $8000 is ROML and ROMH, one at $a000 or $e000
      // ROMH; a 4 KB chip is seen twice in its 8 KB
      for (let off = 0; off < c.bytes.length; off += BANK) {
        const at = (c.load & 0xffff) + off, into = at >= 0xa000 ? this.hi : this.lo;
        const part = c.bytes.subarray(off, Math.min(c.bytes.length, off + BANK));
        // (a Fun Play's chips are numbered by the register value that chooses them: its bits that count)
        const bank = Cart.bankOf(image.hw, c.bank);
        const b = into.get(bank) ?? new Uint8Array(BANK).fill(0xff);
        const start = at & 0x1fff;
        if (part.length === 0x1000) { b.set(part, 0); b.set(part, 0x1000); } else b.set(part.subarray(0, BANK - start), start);
        into.set(bank, b);
      }
    }
    this.reset();
  }

  /** The number `bank` here (and the cartridge's register chooses it by) of a bank as a cartridge image of hardware
   *  type `hw` numbers it in a chip's bank field. */
  static bankOf(hw: number, bank: number): number { return hw === CART_FUN_PLAY ? bank & FUN_PLAY_BANK : bank; }

  /** as the C64's reset leaves it: the first bank, the lines as the cartridge starts with them */
  reset(): void {
    this.bank = 0; this.locked = false;
    this.exrom = this.exrom0; this.game = this.game0;
    // (an EasyFlash starts in Ultimax mode whatever its file's header says: its jumper holds GAME low)
    if (this.hw === CART_EASYFLASH) { this.exrom = 1; this.game = 0; }
    this.changed = true;
  }

  /** the banks the cartridge has, in order */
  get banks(): number[] { return [...new Set([...this.lo.keys(), ...this.hi.keys()])].sort((a, b) => a - b); }

  /** a byte of ROML and of ROMH in the bank shown (`a`: an address in the 8 KB); $ff where the cartridge has no ROM */
  readLo(a: number): number {
    const b = this.lo.get(this.bank) ?? (this.hw === CART_OCEAN ? this.hi.get(this.bank) : undefined);
    return b ? b[a & 0x1fff] : 0xff;
  }

  readHi(a: number): number {
    const b = this.hi.get(this.bank) ?? (this.hw === CART_OCEAN ? this.lo.get(this.bank) : undefined);
    return b ? b[a & 0x1fff] : 0xff;
  }

  private lines(exrom: number, game: number): void {
    if (exrom !== this.exrom || game !== this.game) { this.exrom = exrom; this.game = game; this.changed = true; }
  }

  /** a read of the expansion port's I/O ($de00-$dfff): what it gives (0: nothing drives the bus there) */
  readIo(a: number): number {
    const io1 = a < 0xdf00;
    switch (this.hw) {
      case CART_C64GS: if (io1) this.bank = a & 0x3f; return 0;
      case CART_DINAMIC: if (io1) this.bank = a & 0x0f; return 0;
      case CART_EASYFLASH: return io1 ? 0 : this.ram[a & 0xff];
      default: return 0;
    }
  }

  /** a write to the expansion port's I/O ($de00-$dfff) */
  writeIo(a: number, v: number): void {
    const io1 = a < 0xdf00;
    switch (this.hw) {
      case CART_OCEAN: if (io1) this.bank = v & 0x3f; break;
      case CART_MAGIC_DESK:
        if (io1) { this.bank = v & 0x7f; this.lines(v & 0x80 ? 1 : 0, 1); }
        break;
      case CART_FUN_PLAY:
        if (io1) {
          this.bank = v & FUN_PLAY_BANK;
          if ((v & 0xc6) === 0x86) this.lines(1, 1); else if ((v & 0xc6) === 0) this.lines(0, 1);
        }
        break;
      case CART_SUPER_GAMES:
        if (!io1 && !this.locked) {
          this.bank = v & 3;
          if (v & 4) this.lines(1, 1); else this.lines(0, 0);
          if (v & 8) this.locked = true;
        }
        break;
      case CART_C64GS: if (io1) this.bank = a & 0x3f; break;
      case CART_EASYFLASH:
        if (!io1) this.ram[a & 0xff] = v;
        else if ((a & 0xff) === 0x00) this.bank = v & 0x3f;
        else if ((a & 0xff) === 0x02) {
          // M (bit 2) lets G (bit 0) say GAME; without it the jumper holds GAME low. X (bit 1) pulls EXROM low
          this.lines(v & 2 ? 0 : 1, v & 4 ? (v & 1 ? 0 : 1) : 0);
        }
        break;
      default: break;
    }
  }
}
