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
 * The freezers: cartridges with RAM of their own and a freeze button (C64.freeze). The button pulls the NMI line low,
 * and as the CPU takes the NMI the cartridge goes into Ultimax mode, so that the NMI's vector is the cartridge's and
 * its ROM has the machine; the cartridge holds the NMI line low until its software lets go.
 *    1  Action Replay (4.2 to 6, and the 7s on the same hardware): 4 banks of 8 KB that show as ROML and as ROMH, 8 KB
 *       of RAM. A write to I/O 1 is its register: bit 0 GAME low, bit 1 EXROM high, bit 2 takes the register away
 *       until a reset or a freeze, bits 3-4 the bank, bit 5 the RAM in the ROM's place at ROML, bit 6 ends the freeze.
 *       I/O 2 is the last page of the bank ($9f00-$9fff), or of the RAM. The RAM is written at ROML whenever it is
 *       in (outside Ultimax mode the C64's RAM under it gets the byte too), and through I/O 2. (%1xxx10 with bit 2
 *       clear, RAM with EXROM high, is 8K mode where a read of ROML gives the C64's RAM and the cartridge's
 *       together: the hardware's own fault, as VICE has it.)
 *    9  Atomic Power (Nordic Power): an Action Replay but for that last mode, which is 16K with the ROM at ROML and
 *       the RAM at $a000, read and written
 *   20  Super Snapshot V5: 4 banks of 16 KB (ROML and ROMH), 8 KB of RAM. Its register at I/O 1: bit 0 GAME high (and
 *       the freeze ends), bit 1 EXROM low (clear: EXROM high and the RAM at ROML), bits 2 and 4 the bank, bit 3 takes
 *       the register and ROML's ROM away. A read of I/O 1 gives the bank's page at $9e00. It starts in Ultimax mode,
 *       and its RAM is written in that mode.
 *    3  The Final Cartridge III: 4 banks of 16 KB, no RAM. Its register is $dfff alone: bits 0-1 the bank, bit 4 EXROM
 *       and bit 5 GAME (the lines' levels), bit 6 the NMI line (0: pulled low), bit 7 hides the register until a reset
 *       or a freeze. A read of I/O 1 gives the bank's page at $9e00, of I/O 2 the one at $9f00. A freeze keeps the bank.
 *   36  Retro Replay (as it comes: no jumper set): an Action Replay with 8 banks (bit 7 of $de00 the third bank bit)
 *       and 32 KB of RAM in 4 banks that follow the ROM's. $de01 has the bank bits too, and, in its first write after
 *       power-on only, bit 1 (the RAM's bank in I/O too), bit 2 (no freeze) and bit 6 (the page at $9e00 in I/O 1,
 *       nothing in I/O 2: where a REU is not in the way). A read of $de00 or $de01 gives the bank bits, bit 1, bit 6
 *       and for half a second after the freeze button bit 2. Its RAM is written at ROML in Ultimax mode only (in 8K
 *       mode the write is the C64's RAM's), and through the I/O's page. Frozen, and in 16K mode, it shows nothing at
 *       ROML. Its flash is read only, its clock port is not there.
 *
 * The older freezers. Most let the NMI line go as soon as the CPU has taken the button's NMI: nothing of theirs ends
 * a freeze, the cartridge has the machine until its software switches it away.
 *    2  KCS Power: 16 KB of ROM, 128 bytes of RAM at $df00 ($df80 and up: the lines, bit 7 EXROM, bit 6 GAME). An
 *       access of I/O 1 switches by bit 1 of its address: a read to 8K (set: no cartridge), a write to 16K (set:
 *       Ultimax). A read of I/O 1 gives the ROM's page at $9e00.
 *   50  Action Replay MK2: 2 banks of 8 KB that show as ROML and as ROMH, the last page at ROML the C64's RAM. It
 *       starts with bank 1; a freeze shows bank 0. 162 accesses of I/O 2 with none of I/O 1 between take it away, 65
 *       of I/O 1 bring it back with bank 1 (its capacitor, as VICE counts it). I/O 2 reads bank 1's page at $9f00.
 *   35  Action Replay MK3: 2 banks; it starts with bank 1. Its register at I/O 1: bit 0 the bank, bit 3 the
 *       cartridge in (8K) or away, bit 2 takes the register away. I/O 2 reads the bank's page at $9f00.
 *   30  Action Replay MK4: 4 banks; bits 0 and 4 the bank, bit 1 GAME high, bit 3 EXROM low, bit 2 takes the
 *       register away. (VICE never lets the NMI line go after a freeze of the MK3 or the MK4; here the write with
 *       bit 2, their freeze's end, does.)
 *   13  The Final Cartridge: 16 KB. Any access of I/O 1 takes it away, any of I/O 2 brings it back (16K); a read is
 *       the ROM's page at $9e00, at $9f00.
 *   45  Freeze Frame: 8 KB that show as ROML and as ROMH. A read of $de00 is 16K mode, of $df00 no cartridge.
 *   46  Freeze Machine: one or two halves of 16 KB; each reset shows the other half. A read of I/O 1 is 16K mode
 *       with the half's second chip at ROML too, as after a freeze; a read of I/O 2 no cartridge.
 *   40  Super Snapshot V4: 2 banks of 16 KB (it starts with bank 1), 8 KB of RAM. A write to $df00: bit 0 an 8 KB
 *       cartridge, else 16 KB (with none of bits 0, 1 and 7: Ultimax with the RAM at ROML), bit 1 ends the freeze,
 *       bit 2 the bank, bit 3 no cartridge. A write to $df01 of one less than the last brings the RAM in, of one
 *       more takes it out. I/O 1 is the RAM's page at $9e00, I/O 2 reads the bank's at $9f00 ($df01: its last value).
 *   42  Game Killer: 8 KB at $e000 from the start, with the C64's own memory everywhere else (Ultimax by its lines
 *       only); the second write to its I/O takes it away, its button brings it back.
 *   47  Snapshot 64: 4 KB, not there until its button: then twice at $8000 and twice at $e000, until a write to I/O 2.
 *    6  Expert (its switch at ON): the cartridge is 8 KB of RAM, and the image what it holds. Its RAM shows at $8000
 *       and at $e000 over the C64's own memory, the reset vector its own. An access of $de00 or $de01 takes it out,
 *       or brings it in, and from then it is not written; its button, and any NMI the CPU takes, brings it in again,
 *       written.
 *
 * Each kind is measured against VICE 3.10 (packages/core/test/sindri-cart.integration.test.ts: a test cartridge's
 * checksum of what it reads through a list of bank and mode changes is VICE's exit code and Sindri's alike; a freezer's
 * also after VICE's monitor has pressed its freeze button). Two were not as first written: the C64 Games System
 * chooses its bank on a read by the address too (not bank 0), and a Fun Play's file gives a chip the register value
 * that chooses it as its bank number. And where a freezer's RAM takes a write was measured, not read: an Action
 * Replay's and a Retro Replay's are the other way round from what VICE's source seemed to say.
 *
 * Not here: Capture and the Final Cartridge Plus (windows of RAM and ROM of their own in the C64's memory), and the
 * positions PRG and OFF of an Expert's switch. The flash of an EasyFlash is read only (a write to it does nothing), and the VIC does not see a
 * cartridge's ROM in Ultimax mode (it fetches from RAM as always). A read of an Action Replay's register, which on the
 * hardware puts what is on the bus into it, changes nothing.
 * ===================================================================== */

/** a chip of a cartridge image: its bank, where the file maps it ($8000, $a000 or $e000) and its bytes */
export interface CartChip { bank: number; load: number; bytes: Uint8Array }
/** A cartridge image as a .crt file has it: the hardware type, the EXROM and GAME lines at reset (0: pulled low, the
 *  line is active) and the chips. */
export interface CartImage { hw: number; exrom: number; game: number; chips: readonly CartChip[] }

export const CART_NORMAL = 0, CART_ACTION_REPLAY = 1, CART_FINAL_III = 3, CART_OCEAN = 5, CART_FUN_PLAY = 7, CART_SUPER_GAMES = 8, CART_ATOMIC_POWER = 9,
  CART_C64GS = 15, CART_DINAMIC = 17, CART_MAGIC_DESK = 19, CART_SUPER_SNAPSHOT_5 = 20, CART_EASYFLASH = 32, CART_RETRO_REPLAY = 36;
/** the older freezers */
export const CART_KCS_POWER = 2, CART_EXPERT = 6, CART_FINAL_I = 13, CART_ACTION_REPLAY_4 = 30, CART_ACTION_REPLAY_3 = 35, CART_SUPER_SNAPSHOT_4 = 40,
  CART_GAME_KILLER = 42, CART_FREEZE_FRAME = 45, CART_FREEZE_MACHINE = 46, CART_SNAPSHOT_64 = 47, CART_ACTION_REPLAY_2 = 50;
/** those with a freeze button */
export const CART_FREEZERS: ReadonlySet<number> = new Set([CART_ACTION_REPLAY, CART_FINAL_III, CART_ATOMIC_POWER, CART_SUPER_SNAPSHOT_5, CART_RETRO_REPLAY,
  CART_KCS_POWER, CART_EXPERT, CART_FINAL_I, CART_ACTION_REPLAY_4, CART_ACTION_REPLAY_3, CART_SUPER_SNAPSHOT_4, CART_GAME_KILLER, CART_FREEZE_FRAME, CART_FREEZE_MACHINE,
  CART_SNAPSHOT_64, CART_ACTION_REPLAY_2]);
/** the hardware types Sindri's C64 runs */
export const CART_TYPES: ReadonlySet<number> = new Set([CART_NORMAL, CART_OCEAN, CART_FUN_PLAY, CART_SUPER_GAMES, CART_C64GS, CART_DINAMIC, CART_MAGIC_DESK, CART_EASYFLASH,
  ...CART_FREEZERS]);
/** the freezers that let the NMI line go as soon as the CPU has taken the freeze button's NMI: nothing of theirs
 *  ends a freeze, the cartridge has the machine until its software switches it away */
const LETS_GO: ReadonlySet<number> = new Set([CART_KCS_POWER, CART_EXPERT, CART_FINAL_I, CART_GAME_KILLER, CART_FREEZE_FRAME, CART_FREEZE_MACHINE, CART_SNAPSHOT_64,
  CART_ACTION_REPLAY_2]);
/** how many accesses of I/O 1 bring an Action Replay MK2 back, and of I/O 2 (with none of I/O 1 between) take it away:
 *  its capacitor, as VICE counts it */
const AR2_ENABLE = 65, AR2_DISABLE = 162;

const BANK = 0x2000;
/** the bits of a Fun Play's register that choose the bank */
const FUN_PLAY_BANK = 0x39;
/** the kinds whose one 8 KB chip of a bank shows as ROML and as ROMH */
const MIRRORED: ReadonlySet<number> = new Set([CART_OCEAN, CART_ACTION_REPLAY, CART_ATOMIC_POWER, CART_RETRO_REPLAY, CART_ACTION_REPLAY_2, CART_ACTION_REPLAY_3,
  CART_ACTION_REPLAY_4, CART_FREEZE_FRAME, CART_SNAPSHOT_64]);
/** a freezer's RAM, in bytes (an Expert is nothing but its RAM: the image is what it holds) */
const RAM_SIZE: Readonly<Record<number, number>> = { [CART_ACTION_REPLAY]: 0x2000, [CART_ATOMIC_POWER]: 0x2000, [CART_SUPER_SNAPSHOT_5]: 0x2000, [CART_RETRO_REPLAY]: 0x8000,
  [CART_EXPERT]: 0x2000, [CART_SUPER_SNAPSHOT_4]: 0x2000 };
/** how long a Retro Replay says its freeze button was pressed, in cycles (30 frames) */
const RR_BUTTON = 30 * 312 * 63;

export class Cart {
  readonly hw: number;
  /** the lines as they are now: 0 pulled low (active), 1 high */
  exrom: number;
  game: number;
  /** the bank ROML and ROMH show */
  bank = 0;
  /** the lines changed since the C64 last looked (C64.updateMap is due) */
  changed = false;
  /** a freezer holds the NMI line low: from its freeze button until its software lets go (or by its register) */
  nmi = false;
  /** the cartridge pulled the NMI line low just now (a register did: the C64 has the CPU see the edge) */
  nmiAsk = false;
  /** freeze mode: the button was pressed and the cartridge's software has not ended it yet */
  frozen = false;
  private readonly exrom0: number;
  private readonly game0: number;
  /** each bank's 8 KB of ROML and of ROMH (missing: the cartridge has no chip there) */
  private readonly lo = new Map<number, Uint8Array>();
  private readonly hi = new Map<number, Uint8Array>();
  /** an EasyFlash's RAM at $df00, its mode register, and Super Games's lock */
  readonly ram = new Uint8Array(0x100);
  private locked = false;
  /** a freezer's RAM, whether it shows at ROML in the ROM's place (ramLo) or at $a000 (ramHi, an Atomic Power), and
   *  an Action Replay's mode where ROML reads the C64's RAM and its own together */
  readonly xram: Uint8Array;
  private ramLo = false;
  private ramHi = false;
  private both = false;
  /** a freezer's register is there (not taken away by its own bit, until a reset or a freeze) */
  private active = true;
  /** a Retro Replay's $de01: set by its first write after power-on (a reset keeps them) */
  private rrOnce = false;
  private rrAllowBank = false;
  private rrNoFreeze = false;
  private rrReu = false;
  private rrPressed = -1;
  /** an Action Replay MK2's two counts, and a Game Killer's of its writes */
  private count = 0;
  private count2 = 0;
  /** a Freeze Machine's half (it shows the other one after each reset) and whether ROML shows the half's second chip */
  private half = 0;
  private second = false;
  /** a Super Snapshot V4's $df01, and the mode and bank its $df00 last asked for (a freeze does not change them) */
  private ss4Ram = 0xff;
  private ss4Mode = 1;
  private ss4Bank = 1;
  /** an Expert's register is there, its RAM can be written, and its RAM shows (at ROML and at $e000) */
  private expReg = true;
  private expWrite = true;
  private expShows = true;

  constructor(image: CartImage) {
    if (!CART_TYPES.has(image.hw)) throw new Error(`Sindri's C64 has no cartridge of hardware type ${image.hw}`);
    this.hw = image.hw;
    this.exrom0 = image.exrom ? 1 : 0; this.game0 = image.game ? 1 : 0;
    this.exrom = this.exrom0; this.game = this.game0;
    this.xram = new Uint8Array(RAM_SIZE[image.hw] ?? 0);
    for (const c of image.chips) {
      // (an Expert's one chip is what its RAM holds)
      if (image.hw === CART_EXPERT) { this.xram.set(c.bytes.subarray(0, this.xram.length)); continue; }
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
    this.active = true; this.frozen = false; this.nmi = false; this.nmiAsk = false;
    this.ramLo = this.ramHi = this.both = false;
    this.rrPressed = -1;
    switch (this.hw) {
      // (an EasyFlash starts in Ultimax mode whatever its file's header says: its jumper holds GAME low)
      case CART_EASYFLASH: this.exrom = 1; this.game = 0; break;
      // an Action Replay and its kin start as an 8 KB cartridge, whatever the file's header says
      case CART_ACTION_REPLAY: case CART_ATOMIC_POWER: case CART_RETRO_REPLAY: this.exrom = 0; this.game = 1; break;
      // a Super Snapshot starts in Ultimax mode with its RAM in: its register as if 0 were written
      case CART_SUPER_SNAPSHOT_5: this.exrom = 1; this.game = 0; this.ramLo = true; break;
      // a Final Cartridge III as a 16 KB cartridge
      case CART_FINAL_III: this.exrom = 0; this.game = 0; break;
      // the older freezers: a KCS Power and a Final Cartridge as 16 KB cartridges; the Action Replays MK2 to MK4 as 8 KB
      // ones with bank 1; a Super Snapshot V4 as 16 KB with bank 1
      case CART_KCS_POWER: case CART_FINAL_I: this.exrom = 0; this.game = 0; break;
      case CART_ACTION_REPLAY_2: case CART_ACTION_REPLAY_3: case CART_ACTION_REPLAY_4: this.exrom = 0; this.game = 1; this.bank = 1; this.count = this.count2 = 0; break;
      case CART_SUPER_SNAPSHOT_4: this.exrom = 0; this.game = 0; this.bank = 1; break;
      case CART_FREEZE_FRAME: this.exrom = 0; this.game = 1; break;
      // a Freeze Machine of two halves shows the other half after each reset
      case CART_FREEZE_MACHINE: if (this.lo.size > 1) this.half ^= 1; this.second = false; this.exrom = 0; this.game = 1; this.bank = this.half; break;
      // a Game Killer has its ROM at $e000 from the start, a Snapshot 64 is not there until its button
      case CART_GAME_KILLER: this.exrom = 1; this.game = 0; this.count = 0; break;
      case CART_SNAPSHOT_64: this.exrom = 1; this.game = 1; break;
      // an Expert, its switch at ON: its RAM at $8000 and $e000, the reset vector its own
      case CART_EXPERT: this.exrom = 1; this.game = 0; this.expReg = this.expWrite = this.expShows = true; break;
      default: break;
    }
    this.changed = true;
  }

  /** In Ultimax mode by its lines, the cartridge leaves the C64's own memory where it is, and shows only what showsLo
   *  ($8000-$9fff) and showsHi ($e000-$ffff) say: an Expert's RAM, a Game Killer's ROM. */
  get soft(): boolean { return this.hw === CART_EXPERT || this.hw === CART_GAME_KILLER; }
  get showsLo(): boolean { return this.hw === CART_EXPERT && this.expShows; }
  get showsHi(): boolean { return this.hw === CART_EXPERT ? this.expShows : true; }

  /** The CPU takes an NMI, any NMI: an Expert sees it on the bus and comes in, as for its button. */
  nmiTaken(): void {
    if (this.hw !== CART_EXPERT) return;
    if (!this.expShows) this.changed = true;
    this.expReg = this.expWrite = this.expShows = true;
  }

  /** the banks the cartridge has, in order */
  get banks(): number[] { return [...new Set([...this.lo.keys(), ...this.hi.keys()])].sort((a, b) => a - b); }

  /** the cartridge's RAM, not its ROM, is what shows at ROML now, and at ROMH (code running there is no chip's) */
  get ramAtLo(): boolean { return this.ramLo; }
  get ramAtHi(): boolean { return this.ramHi; }

  /** the cartridge has a freeze button that does something now (C64.freeze) */
  get canFreeze(): boolean { return CART_FREEZERS.has(this.hw) && !(this.hw === CART_RETRO_REPLAY && this.rrNoFreeze); }

  /**
   * The freeze button, as the CPU takes its NMI: the cartridge in Ultimax mode with its register back, the NMI line
   * held low until its software lets go. `at`: the C64's cycle (a Retro Replay says for a while that its button was
   * pressed).
   */
  freeze(at = 0): void {
    if (!this.canFreeze) return;
    this.active = true; this.frozen = true; this.nmi = true;
    this.lines(1, 0);
    this.changed = true;
    switch (this.hw) {
      case CART_ACTION_REPLAY: case CART_ATOMIC_POWER: this.bank = 0; this.ramLo = true; this.ramHi = this.both = false; break;
      case CART_SUPER_SNAPSHOT_5: this.bank = 0; this.ramLo = true; break;
      case CART_RETRO_REPLAY: this.bank = 0; this.rrPressed = at; break;
      // (a Final Cartridge III keeps its bank)
      case CART_ACTION_REPLAY_2: this.bank = 0; this.count = this.count2 = 0; break;
      case CART_ACTION_REPLAY_3: case CART_ACTION_REPLAY_4: this.bank = 0; break;
      case CART_SUPER_SNAPSHOT_4: this.bank = 0; this.ramLo = true; break;
      case CART_FREEZE_MACHINE: this.second = true; this.bank = this.half; break;
      case CART_GAME_KILLER: this.count = 0; break;
      case CART_EXPERT: this.expReg = this.expWrite = this.expShows = true; break;
      default: break;
    }
    if (LETS_GO.has(this.hw)) { this.nmi = false; this.frozen = false; }
  }

  /** the 8 KB of ROM a bank shows at ROML and at ROMH */
  private romLo(bank = this.bank): Uint8Array | undefined { return this.lo.get(bank) ?? (this.hw === CART_OCEAN ? this.hi.get(bank) : undefined); }
  private romHi(bank = this.bank): Uint8Array | undefined { return this.hi.get(bank) ?? (MIRRORED.has(this.hw) ? this.lo.get(bank) : undefined); }
  /** where a Retro Replay's RAM bank starts: the ROM's bank bits 0-1 (in the I/O only when $de01 has allowed it) */
  private rrRam(io = false): number { return io && !this.rrAllowBank ? 0 : (this.bank & 3) * BANK; }

  /** a byte of ROML and of ROMH in the bank shown (`a`: an address in the 8 KB); $ff where the cartridge has no ROM.
   *  `under`: what the C64's RAM has there (an Action Replay's faulty mode reads the two together). */
  readLo(a: number, under = 0xff): number {
    const o = a & 0x1fff;
    switch (this.hw) {
      case CART_ACTION_REPLAY: if (this.both) return under | this.xram[o]; if (this.ramLo) return this.xram[o]; break;
      case CART_ATOMIC_POWER: if (this.ramLo) return this.xram[o]; break;
      case CART_SUPER_SNAPSHOT_5: if (this.ramLo) return this.xram[o]; if (!this.active) return 0; break;
      case CART_RETRO_REPLAY:
        // (frozen, and in 16K mode, a Retro Replay shows nothing at ROML)
        if (this.frozen) return 0xff;
        if (this.ramLo) return this.xram[this.rrRam() + o];
        if (this.exrom === 0 && this.game === 0) return 0xff;
        break;
      // (an Action Replay MK2's last page at ROML is the C64's RAM)
      case CART_ACTION_REPLAY_2: if (o >= 0x1f00) return under; break;
      case CART_SUPER_SNAPSHOT_4: if (this.ramLo) return this.xram[o]; break;
      case CART_EXPERT: return this.expShows ? this.xram[o] : under;
      case CART_FREEZE_MACHINE: { const b = (this.second ? this.hi : this.lo).get(this.half); return b ? b[o] : 0xff; }
      default: break;
    }
    const b = this.romLo();
    return b ? b[o] : 0xff;
  }

  readHi(a: number): number {
    const o = a & 0x1fff;
    if (this.hw === CART_ATOMIC_POWER && this.ramHi) return this.xram[o];
    if (this.hw === CART_EXPERT) return this.xram[o];
    // (a Retro Replay with its RAM in, and $de01 not having allowed more: ROMH is of the first four banks)
    const b = this.romHi(this.hw === CART_RETRO_REPLAY && this.ramLo && !this.rrAllowBank ? this.bank & ~3 : this.bank);
    return b ? b[o] : 0xff;
  }

  /**
   * A write where the C64 shows the cartridge's ROML or ROMH (`romh`): true when the cartridge's RAM took it and it
   * does not reach the C64's RAM under it. As measured in VICE: an Action Replay's RAM at ROML is written whenever it
   * is in (outside Ultimax mode the C64's RAM gets the byte too), a Super Snapshot's and a Retro Replay's in Ultimax
   * mode only, an Atomic Power's at $a000 always, and that one alone.
   */
  writeRom(a: number, v: number, romh: boolean): boolean {
    const o = a & 0x1fff, ultimax = this.exrom === 1 && this.game === 0;
    switch (this.hw) {
      case CART_ACTION_REPLAY:
        // (outside Ultimax mode the C64's RAM under it gets the byte as well)
        if (!romh && this.ramLo) { this.xram[o] = v; return ultimax; }
        return false;
      case CART_SUPER_SNAPSHOT_5:
        if (!romh && ultimax && this.ramLo) { this.xram[o] = v; return true; }
        return false;
      case CART_ATOMIC_POWER:
        if (romh ? this.ramHi : ultimax && this.ramLo) { this.xram[o] = v; return true; }
        return false;
      case CART_RETRO_REPLAY:
        if (!romh && ultimax && this.ramLo) { this.xram[this.rrRam() + o] = v; return true; }
        return false;
      case CART_SUPER_SNAPSHOT_4:
        if (!romh && ultimax && this.ramLo) { this.xram[o] = v; return true; }
        return false;
      case CART_EXPERT:
        if (!romh && this.expWrite && this.expShows) { this.xram[o] = v; return true; }
        return false;
      default: return false;
    }
  }

  private lines(exrom: number, game: number): void {
    if (exrom !== this.exrom || game !== this.game) { this.exrom = exrom; this.game = game; this.changed = true; }
  }

  /** the lines by an Action Replay's two bits: bit 0 GAME low, bit 1 EXROM high */
  private mode(v: number): void { this.lines((v >> 1) & 1, v & 1 ? 0 : 1); }

  /** the freeze ends: the NMI line is let go */
  private release(): void { this.frozen = false; this.nmi = false; }

  /** an Action Replay MK2's I/O 1 (read or written): after AR2_ENABLE of them it is an 8 KB cartridge with bank 1 */
  private ar2Io1(): void {
    this.count2 = 0;
    if (++this.count === AR2_ENABLE) { this.bank = 1; this.lines(0, 1); }
  }

  /** and its I/O 2: after AR2_DISABLE of them, with none of I/O 1 between, it is gone */
  private ar2Io2(): void {
    if (++this.count2 === AR2_DISABLE) { this.count = 0; this.lines(1, 1); }
  }

  /** an Expert's register ($de00 and $de01, read or written): its RAM goes out, or comes in again, and is not written */
  private expert(): void {
    if (!this.expReg) return;
    this.expShows = !this.expShows; this.expWrite = false;
    this.changed = true;
  }

  /** a Super Snapshot V4's lines and bank as its $df00 last asked for them */
  private ss4Apply(): void {
    this.bank = this.ss4Bank;
    this.mode(this.ss4Mode);
  }

  /** a read of the expansion port's I/O ($de00-$dfff): what it gives (0: nothing drives the bus there). `at`: the
   *  C64's cycle. */
  readIo(a: number, at = 0): number {
    const io1 = a < 0xdf00, lo = a & 0xff;
    switch (this.hw) {
      case CART_C64GS: if (io1) this.bank = a & 0x3f; return 0;
      case CART_DINAMIC: if (io1) this.bank = a & 0x0f; return 0;
      case CART_EASYFLASH: return io1 ? 0 : this.ram[a & 0xff];
      case CART_ACTION_REPLAY: case CART_ATOMIC_POWER:
        // I/O 2: the last page of the RAM, or of the bank
        if (io1 || !this.active) return 0;
        return this.ramLo || this.ramHi ? this.xram[0x1f00 + lo] : this.romLo()?.[0x1f00 + lo] ?? 0xff;
      case CART_SUPER_SNAPSHOT_5: return io1 && this.active ? this.romLo()?.[0x1e00 + lo] ?? 0xff : 0;
      case CART_FINAL_III: return this.romLo()?.[(io1 ? 0x1e00 : 0x1f00) + lo] ?? 0xff;
      case CART_RETRO_REPLAY: {
        if (!this.active) return 0;
        if (io1 && lo < 2) {
          const b = this.bank;
          return (this.rrAllowBank ? 2 : 0) | (this.rrPressed >= 0 && at - this.rrPressed < RR_BUTTON ? 4 : 0) | ((b & 3) << 3) | ((b & 4) << 5) | (this.rrReu ? 0x40 : 0);
        }
        // the page at $9e00 in I/O 1 where a REU is not in the way, else the one at $9f00 in I/O 2; none when frozen
        if (this.frozen || io1 !== this.rrReu) return 0;
        const page = io1 ? 0x1e00 : 0x1f00;
        if (this.ramLo) return this.xram[this.rrRam(true) + page + lo];
        return this.game === 0 ? 0 : this.romLo()?.[page + lo] ?? 0xff;
      }
      case CART_KCS_POWER:
        // a read of I/O 1 is the ROM's page at $9e00, and switches: 8K, or with bit 1 of the address no cartridge
        if (io1) { this.lines(a & 2 ? 1 : 0, 1); return this.romLo()?.[0x1e00 + lo] ?? 0xff; }
        // I/O 2: 128 bytes of RAM, and above them what the lines are (bit 7 EXROM, bit 6 GAME)
        return lo & 0x80 ? (this.exrom << 7) | (this.game << 6) : this.ram[lo];
      case CART_ACTION_REPLAY_2:
        if (io1) { this.ar2Io1(); return 0; }
        this.ar2Io2();
        return this.lo.get(1)?.[0x1f00 + lo] ?? 0xff;
      case CART_ACTION_REPLAY_3: case CART_ACTION_REPLAY_4: return !io1 && this.active ? this.romLo()?.[0x1f00 + lo] ?? 0xff : 0;
      case CART_FINAL_I:
        // any access of I/O 1 takes the cartridge away, any of I/O 2 brings it back; a read is the ROM's page
        this.release();
        if (io1) { this.lines(1, 1); return this.romLo()?.[0x1e00 + lo] ?? 0xff; }
        this.lines(0, 0);
        return this.romLo()?.[0x1f00 + lo] ?? 0xff;
      case CART_EXPERT: if (io1 && lo < 2) this.expert(); return 0;
      case CART_FREEZE_FRAME:
        // a read of $de00 is 16K mode, of $df00 no cartridge
        if (lo === 0) { if (io1) this.lines(0, 0); else this.lines(1, 1); }
        return 0;
      case CART_FREEZE_MACHINE:
        if (io1) { this.second = true; this.lines(0, 0); } else this.lines(1, 1);
        return 0;
      case CART_SUPER_SNAPSHOT_4:
        if (io1) return this.xram[0x1e00 + lo];
        return lo === 1 ? this.ss4Ram : this.romLo()?.[0x1f00 + lo] ?? 0xff;
      default: return 0;
    }
  }

  /** a write to the expansion port's I/O ($de00-$dfff) */
  writeIo(a: number, v: number): void {
    const io1 = a < 0xdf00, lo = a & 0xff;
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
      case CART_ACTION_REPLAY: case CART_ATOMIC_POWER:
        if (!this.active) break;
        if (!io1) { if (this.ramLo || this.ramHi) this.xram[0x1f00 + lo] = v; break; }
        this.bank = (v >> 3) & 3;
        if (v & 0x40) this.release();
        this.ramHi = this.both = false;
        if (this.hw === CART_ACTION_REPLAY && (v & 0x23) === 0x22) { this.lines(0, 1); this.ramLo = this.both = true; }
        else if (this.hw === CART_ATOMIC_POWER && (v & 0xe7) === 0x22) { this.lines(0, 0); this.ramLo = false; this.ramHi = true; }
        else { this.mode(v); this.ramLo = (v & 0x20) !== 0; }
        if (v & 4) this.active = false;
        break;
      case CART_SUPER_SNAPSHOT_5:
        if (!io1 || !this.active) break;
        this.bank = ((v >> 2) & 1) | ((v >> 3) & 2);
        this.lines(v & 2 ? 0 : 1, v & 1 ? 1 : 0);
        this.ramLo = !(v & 2);
        if (v & 1) this.release();
        if (v & 8) this.active = false;
        break;
      case CART_FINAL_III:
        if (io1 || lo !== 0xff || !this.active) break;
        this.bank = v & 3;
        this.lines(v & 0x10 ? 1 : 0, v & 0x20 ? 1 : 0);
        if (v & 0x40) this.release();
        else { if (!this.nmi) this.nmiAsk = true; this.nmi = true; }
        if (v & 0x80) this.active = false;
        break;
      case CART_RETRO_REPLAY:
        if (!this.active) break;
        if (io1 && lo < 2) {
          this.bank = ((v >> 3) & 3) | ((v >> 5) & 4);
          if (lo === 1) {
            if (!this.rrOnce) { this.rrOnce = true; this.rrAllowBank = (v & 2) !== 0; this.rrNoFreeze = (v & 4) !== 0; this.rrReu = (v & 0x40) !== 0; }
            break;
          }
          if (v & 0x40) this.release();
          this.ramLo = (v & 0x20) !== 0;
          // (frozen, the lines stay Ultimax's until bit 6 ends it; %x1xxx10 with bits 2 and 6 clear takes the cartridge away)
          if (this.frozen) this.lines(1, 0); else if ((v & 0x67) === 0x22) this.lines(1, 1); else this.mode(v);
          if (v & 4) this.active = false;
          break;
        }
        if (!this.frozen && io1 === this.rrReu && this.ramLo) this.xram[this.rrRam(true) + (io1 ? 0x1e00 : 0x1f00) + lo] = v;
        break;
      case CART_KCS_POWER:
        // a write to I/O 1 switches: 16K, or with bit 1 of the address Ultimax
        if (io1) this.lines(a & 2 ? 1 : 0, 0);
        else if (!(lo & 0x80)) this.ram[lo] = v;
        break;
      case CART_ACTION_REPLAY_2: if (io1) this.ar2Io1(); else this.ar2Io2(); break;
      case CART_ACTION_REPLAY_3:
        // bit 0 the bank, bit 3 the cartridge in (8K) or away, bit 2 takes the register away and ends a freeze
        if (!io1 || !this.active) break;
        this.bank = v & 1;
        this.lines(v & 8 ? 0 : 1, 1);
        if (v & 4) { this.active = false; this.release(); }
        break;
      case CART_ACTION_REPLAY_4:
        // bits 0 and 4 the bank, bit 1 GAME high, bit 3 EXROM low, bit 2 takes the register away and ends a freeze
        if (!io1 || !this.active) break;
        this.bank = (v & 1) | ((v >> 3) & 2);
        this.lines(v & 8 ? 0 : 1, v & 2 ? 1 : 0);
        if (v & 4) { this.active = false; this.release(); }
        break;
      case CART_FINAL_I:
        this.release();
        if (io1) this.lines(1, 1); else this.lines(0, 0);
        break;
      case CART_EXPERT: if (io1 && lo < 2) this.expert(); break;
      case CART_SUPER_SNAPSHOT_4:
        if (io1) { this.xram[0x1e00 + lo] = v; break; }
        if (lo === 0) {
          // $df00: bit 0 an 8 KB cartridge, else 16 KB; none of bits 0, 1 and 7: Ultimax with the RAM in; bit 1 ends
          // the freeze, bit 2 the bank, bit 3 no cartridge
          const plain = (v & 0x83) !== 0;
          this.ss4Mode = v & 8 ? 2 : plain ? (v & 1 ? 0 : 1) : 3;
          this.ss4Bank = v & 8 ? 0 : (v >> 2) & 1;
          this.ramLo = !plain || this.ss4Ram === 0;
          if (v & 2) this.release();
          this.ss4Apply();
        } else if (lo === 1) {
          // $df01: a value one below the last brings the RAM in (Ultimax), one above takes it out (EXROM low)
          if (v === ((this.ss4Ram - 1) & 0xff)) { this.ss4Ram = v; this.ss4Mode |= 3; this.ramLo = true; }
          else if (v === ((this.ss4Ram + 1) & 0xff)) { this.ss4Ram = v; this.ss4Mode &= ~2; this.ramLo = false; }
          else this.ramLo = false;
          this.ss4Apply();
        }
        break;
      // (a Game Killer goes with the second write to its I/O, a Snapshot 64 with any to I/O 2)
      case CART_GAME_KILLER: if (++this.count > 1) this.lines(1, 1); break;
      case CART_SNAPSHOT_64: if (!io1) this.lines(1, 1); break;
      default: break;
    }
  }
}
