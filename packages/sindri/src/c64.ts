/* The emulated C64: 64 KB RAM, the ROMs banked by $00/$01, the VIC-II (raster line, raster IRQ, badlines), both
 * CIAs (timers, interrupts, keyboard and joysticks, TOD), the SID registers the CPU can read, and colour RAM.
 * It is as exact as unpacking needs: whole instructions, a PAL timing of 63 cycles x 312 lines. A 1541 can be put on
 * the serial bus (drive.ts); without one nothing answers there. A datasette with a tape (tape.ts) sends its pulses to
 * CIA1's FLAG line while the motor runs, PLAY held down.
 *
 * It also records, for every RAM address, which layer wrote it last and when, and when it was last read as data.
 * Sindri finds the layers of a packed program from that. And from the moment the file is loaded, when each byte was
 * first run, read and written: what the program did with the loaded bytes (`UnpackResult.fileUse`). */
import { Cpu, OP_IRQ, OP_NMI, type Bus } from './cpu.ts';
import { DRIVE_RATIO, type Drive } from './drive.ts';
import type { Datasette } from './tape.ts';
import type { Cart } from './cart.ts';
import { CYCLES, OPCODES } from './opcodes.ts';

/** what a 256-byte page reads from */
export const RAM = 0, ZP = 1, BASIC = 2, KERNAL = 3, CHAR = 4, IO = 5;
/** with a cartridge in the expansion port (cart.ts): its ROML and ROMH, and in Ultimax mode what nothing drives */
export const ROML = 6, ROMH = 7, OPEN = 8;

/** layer tags: written while the C64 started, and the bytes of the loaded file */
export const BOOT = -2, LOADED = -1;

export const CYCLES_PER_LINE = 63, LINES = 312;

/**
 * RAM as the C64 powers it on, as VICE's x64sc (3.10) fills it by default: four bytes of $00 and four of $ff ($0000-
 * $0001 the first two $00), the pattern inverted in every other 16 KB ($4000-$7fff, $c000-$ffff); VICE also flips a
 * bit now and then, which is left out. A real C64 has stripes of its own, never the same byte everywhere, and loaders
 * look: Cyberload's second stage wipes itself when the RAM under the KERNAL at $f37a-$f478 is all one byte (Tusker).
 */
export const POWER_ON: Uint8Array = (() => {
  const ram = new Uint8Array(0x10000);
  for (let a = 0; a < 0x10000; a++) ram[a] = (((a + 2) >> 2) & 1 ? 0xff : 0) ^ ((a >> 14) & 1 ? 0xff : 0);
  return ram;
})();

/**
 * What the program outside its interrupt handlers reads, which tells a pause from a wait for the user (C64.mainReads):
 * the clock (the KERNAL's jiffy clock at $a0-$a2, the CIAs' time-of-day clocks), the user's input (the keyboard and
 * joystick ports, the paddles, the keyboard buffer and its count, the key held down, the shift keys), BASIC's NEXT
 * going round a FOR loop (Session marks it), any I/O register, and a byte an interrupt handler wrote last (a frame
 * counter, a flag; C64.readKind marks them). RAN_BRK: the program ran into a BRK (Session marks it; a crash, mostly).
 */
export const READ_CLOCK = 1, READ_INPUT = 2, READ_NEXT = 4, READ_IO = 8, READ_IRQ = 16, RAN_BRK = 32;
const READ_KIND: Uint8Array = (() => {
  const k = new Uint8Array(0x10000);
  k.fill(READ_CLOCK, 0xa0, 0xa3);
  for (const a of [0xc5, 0xc6, 0xcb, 0x028d, 0x028e]) k[a] = READ_INPUT;
  k.fill(READ_INPUT, 0x0277, 0x0281);
  // (the I/O area counts only while I/O is mapped in: C64.read)
  k.fill(READ_IO, 0xd000, 0xe000);
  for (let a = 0xdc00; a < 0xde00; a += 0x10) {
    if (a < 0xdd00) k[a] = k[a + 1] = READ_INPUT | READ_IO;
    k.fill(READ_CLOCK | READ_IO, a + 8, a + 12);
  }
  for (let a = 0xd400; a < 0xd800; a += 0x20) k[a + 0x19] = k[a + 0x1a] = READ_INPUT | READ_IO;
  return k;
})();

/** read-modify-write instructions (their last two cycles write) and those whose last cycle writes (stores, pushes) */
const RMW = new Set([
  0x06, 0x0e, 0x16, 0x1e, 0x46, 0x4e, 0x56, 0x5e, 0x26, 0x2e, 0x36, 0x3e, 0x66, 0x6e, 0x76, 0x7e, 0xe6, 0xee, 0xf6, 0xfe,
  0xc6, 0xce, 0xd6, 0xde, 0x03, 0x07, 0x0f, 0x13, 0x17, 0x1b, 0x1f, 0x23, 0x27, 0x2f, 0x33, 0x37, 0x3b, 0x3f, 0x43, 0x47,
  0x4f, 0x53, 0x57, 0x5b, 0x5f, 0x63, 0x67, 0x6f, 0x73, 0x77, 0x7b, 0x7f, 0xc3, 0xc7, 0xcf, 0xd3, 0xd7, 0xdb, 0xdf, 0xe3,
  0xe7, 0xef, 0xf3, 0xf7, 0xfb, 0xff,
]);
const WRITES_LAST = new Set([
  0x81, 0x85, 0x8d, 0x91, 0x95, 0x99, 0x9d, 0x84, 0x8c, 0x94, 0x86, 0x8e, 0x96, 0x83, 0x87, 0x8f, 0x97, 0x93, 0x9f, 0x9c,
  0x9e, 0x9b, 0x48, 0x08,
]);
export const CYCLES_PER_FRAME = CYCLES_PER_LINE * LINES;
/** for each opcode, its cycles that write (bit k: cycle k): a store's last, a read-modify-write's last two, JSR's and
 *  BRK's pushes */
export const WRITE_CYCLES: Uint8Array = Uint8Array.from({ length: 256 }, (_, op) =>
  op === 0x20 ? 0b011000 : op === 0x00 ? 0b0011100 : RMW.has(op) ? 3 << (CYCLES[op] - 2) : WRITES_LAST.has(op) ? 1 << (CYCLES[op] - 1) : 0);
/** the cycles of an interrupt sequence that write (the three pushes) */
const INTERRUPT_WRITES = 0b0011100;
/** the opcodes that take a cycle more when their indexed address crosses a page: found by running each across one */
const PAGE_CROSS: Uint8Array = (() => {
  const out = new Uint8Array(256), mem = new Uint8Array(0x10000);
  const cpu = new Cpu({ read: a => mem[a], write: (a, v) => { mem[a] = v; }, fetch: a => mem[a] });
  for (let op = 0; op < 256; op++) {
    const mode = OPCODES[op].mode;
    if (mode !== 'abx' && mode !== 'aby' && mode !== 'izy') continue;
    mem.fill(0);
    mem[0x1000] = op; mem[0x1001] = mode === 'izy' ? 0x10 : 0xff; mem[0x1002] = 0x20;
    mem[0x10] = 0xff; mem[0x11] = 0x20;
    cpu.pc = 0x1000; cpu.x = 1; cpu.y = 1; cpu.s = 0xff; cpu.jammed = false;
    cpu.step();
    if (cpu.penalty) out[op] = 1;
  }
  return out;
})();

/** PAL: 985248 Hz */
export const CLOCK = 985248;

/** cycles from..to-1 of a line as bits: [cycles 0-31, cycles 32-62] */
function cycleBits(from: number, to: number): [number, number] {
  let lo = 0, hi = 0;
  for (let c = from; c < to; c++) if (c < 32) lo |= 1 << c; else hi |= 1 << (c - 32);
  return [lo, hi];
}
/** the cycles a badline holds BA low in: from 11 (3 before the first character fetch) to 53, the last */
const BAD_BA = cycleBits(11, 54);
/**
 * A sprite's fetches (the 6569's p-access and three s-accesses) take two cycles, sprite 0's 57-58 at the end of a line,
 * sprite 1's 59-60, sprite 2's 61-62, sprite 3's 0-1 of the next line ... sprite 7's 8-9; BA goes low three cycles
 * before. In a line: BA for the sprites whose DMA is on from its cycle 54 (sprites 0-4 start here) and for those that
 * were on at the end of the line before (sprites 3-7 fetch at the start of this one). Measured in VICE (x64sc): a read
 * in these cycles waits until the fetches are over, sprite 0 costs 5 cycles, all eight 19.
 */
const SPRITE_END_BA = [cycleBits(54, 59), cycleBits(56, 61), cycleBits(58, 63), cycleBits(60, 63), cycleBits(62, 63), [0, 0], [0, 0], [0, 0]];
const SPRITE_START_BA = [[0, 0], [0, 0], [0, 0], cycleBits(0, 2), cycleBits(0, 4), cycleBits(1, 6), cycleBits(3, 8), cycleBits(5, 10)];

/** the sprites' DMA: those on (a bit each), the Y expansion flip-flops (a bit each), each one's MCBASE and MC */
interface SpriteDma { on: number; flop: number; base: Uint8Array; mc: Uint8Array }
/** the sprites' DMA of a saved machine: `before` the ones on at the end of the line before, `next` the line's next
 *  sprite event */
export interface SpriteState { on: number; before: number; flop?: number; base?: number[]; mc?: number[]; next?: number }
/** What a VICE snapshot says of the VIC beyond its registers (vsfMachine), for a picture drawn on from it (core's
 *  VicBeam): the border flip-flops, idle or display state, whether the frame has bad lines, RC, VC, VCBASE and VMLI,
 *  the line buffer (40 screen bytes and their colours), and the sprites (DMA, shown, the Y expansion flip-flops as
 *  bits; each one's MC, MCBASE, pointer and the three bytes fetched last). */
export interface VicSnapshot {
  vborder: boolean; mainBorder: boolean; idle: boolean; den: boolean; rc: number; vc: number; vcbase: number; vmli: number;
  screen: Uint8Array; colors: Uint8Array;
  sprites: { dma: number; display: number; flop: number; mc: number[]; base: number[]; pointer: number[]; data: number[] };
}
/** the sprite event after the one in a cycle (15, 54, 55), 63: the line has no more */
const SPRITE_EVENT_AFTER: Record<number, number> = { 15: 54, 54: 55, 55: CYCLES_PER_LINE };

/** C64.onVicWrite's `reg` for a change of the VIC's bank */
export const VIC_BANK_REG = 0x40;

export class Vic {
  readonly regs = new Uint8Array(0x40);
  line = 0;
  lineCycle = 0;
  compare = 0;
  flags = 0;
  /** DEN was set on line $30, so this frame has badlines */
  private den = true;
  /** in the last advance: the cycle (counted from its start) in which the raster compare raised its flag, else -1 */
  rose = -1;
  /** the raster compare has matched this line and raised its flag for it: the VIC compares in every cycle and raises the
   *  flag as the match begins, so a line written to $D012 (or the ninth bit to $D011) while the beam is on it raises
   *  it at once (VICE's raster_irq_triggered), once */
  matched = false;
  /** the last write raised the raster compare's flag (C64.writeIo: the IRQ line goes low the cycle after the write) */
  wroteMatch = false;
  /** the raster line that begins in the running instruction's cycles has begun for the registers already (begin):
   *  the end of the line leaves the compare as it is */
  private begun = false;
  /** the light pen's input is low: CIA 1's PB4 (a program drives it low through PRB and DDRB, or a key of its row
   *  does) and joystick port 1's fire button pull it (C64.lightPenLine) */
  lpLow = false;
  /** the line as the VIC has it now, and the cycles from where the VIC is now to the write that gives it `lpLow`
   *  (-1: it has it) */
  private lpSeen = false;
  private lpSeenAt = -1;
  /** cycles from where the VIC is now to the light pen's trigger that the line going low asked for, -1: none */
  private lpAt = -1;
  /** frames begun so far (counted where line 0 begins), and the frame the light pen last latched in */
  private frame = 0;
  private lpFrame = -1;
  /** in the last advance: the cycle (counted from its start) in which the light pen raised its flag, else -1 */
  lpRose = -1;
  /** the sprites: those whose DMA is on, the Y expansion flip-flops, each one's MCBASE and MC */
  private readonly spr: SpriteDma = { on: 0, flop: 0xff, base: new Uint8Array(8), mc: new Uint8Array(8) };
  private readonly sim: SpriteDma = { on: 0, flop: 0xff, base: new Uint8Array(8), mc: new Uint8Array(8) };
  /** the next of this line's sprite events (cycles 15, 54 and 55) not made yet, 63 with none left: a write to a
   *  sprite's register makes the ones before it first, the write coming at the end of its instruction */
  private spriteNext = 15;
  /** the sprites that were on at the end of the line before: they fetch in this line's cycles 0-9 */
  private spritesBefore = 0;
  /** the BA bits of this line and the next while their keys are the version they were made for */
  private readonly ba0 = new Int32Array(2);
  private readonly ba1 = new Int32Array(2);
  private ba0Key = -1;
  private ba1Key = -1;
  /** bumped by every write and event that changes when BA is low */
  private baVersion = 0;

  /** register r as the CPU reads it `at` cycles into the instruction (the raster line may have moved on) */
  read(r: number, at = 0): number {
    const c = this.lineCycle + at, now = c >= CYCLES_PER_LINE ? this.lineAfter : this.line;
    // (the raster counter becomes 0 in the second cycle of line 0: the first still reads 311)
    const line = now === 0 && c % CYCLES_PER_LINE === 0 ? LINES - 1 : now;
    switch (r) {
      case 0x11: return (this.regs[0x11] & 0x7f) | ((line & 0x100) >> 1);
      case 0x12: return line & 0xff;
      case 0x16: return this.regs[0x16] | 0xc0;
      case 0x18: return this.regs[0x18] | 0x01;
      case 0x19: return this.flags | 0x70 | (this.flags & this.regs[0x1a] & 0x0f ? 0x80 : 0);
      case 0x1a: return this.regs[0x1a] | 0xf0;
      case 0x1e: case 0x1f: { const v = this.regs[r]; this.regs[r] = 0; return v; }
    }
    if (r >= 0x2f) return 0xff;
    if (r >= 0x20) return this.regs[r] | 0xf0;
    return this.regs[r];
  }

  /**
   * The byte the VIC reads in the first half of the cycle `at` cycles into the instruction (VICE's last_read_phi1),
   * `vr` reading its memory (14 bits in its bank): in cycles 10-14 the DRAM's refresh at $3f00 + a counter that goes
   * down by one each time from $ff at the frame's start (five a line, eight bits), in 55 and 56 $3fff, in a sprite's
   * first cycle its pointer and in its second the middle one of its three bytes ($3fff with its DMA off), in 15-54
   * the graphics' byte. This VIC fetches no graphics, so that one is worked out as on a screen of 25 rows: display
   * state from the frame's first bad line to the end of its last row, VC and RC from the line, the character's code as
   * the screen has it now (not FLD, a line buffer kept or FLI); else $3fff ($39ff with ECM). Core's VicBeam, which
   * fetches as the VIC does, has the byte as it was (measured against VICE: fixtures/vic-frames/openbus.asm).
   */
  phi1(at: number, vr: (a14: number) => number): number {
    let line = this.line, c = this.lineCycle + at;
    while (c >= CYCLES_PER_LINE) { c -= CYCLES_PER_LINE; line = line === LINES - 1 ? 0 : line + 1; }
    const r = this.regs, screen = (r[0x18] & 0xf0) << 6;
    if (c >= 10 && c <= 14) return vr(0x3f00 | ((0xff - 5 * line - (c - 10)) & 0xff));
    if (c >= 15 && c <= 54) {
      const d011 = r[0x11], ecm = (d011 & 0x40) !== 0, y = d011 & 7;
      if (!this.den || line < 0x30 + y || line > 0xf7 + y) return vr(ecm ? 0x39ff : 0x3fff);
      const rows = line - 0x30 - y, rc = rows & 7, vc = 40 * (rows >> 3) + c - 15;
      if (d011 & 0x20) return vr(((r[0x18] & 8) << 10) | (vc << 3) | rc);
      const code = vr(screen | vc);
      return vr(((r[0x18] & 0x0e) << 10) | ((ecm ? code & 0x3f : code) << 3) | rc);
    }
    if (c === 55 || c === 56) return vr(0x3fff);
    // the sprites: 0-2 in cycles 57-62, 3-7 in 0-9 of the line after (with the DMA as the line before ended)
    const end = c >= 57, n = end ? (c - 57) >> 1 : 3 + (c >> 1);
    if (!((end ? c - 57 : c) & 1)) return vr(screen | 0x3f8 | n);
    const on = end || line !== this.line ? this.spr.on : this.spritesBefore;
    // (MC is MCBASE + 3 from cycle 55 here: the middle byte is MCBASE + 1)
    return on >> n & 1 ? vr((vr(screen | 0x3f8 | n) << 6) | ((this.spr.mc[n] - 2) & 63)) : vr(0x3fff);
  }

  /** the CPU writes register r, `at` cycles into the instruction */
  write(r: number, v: number, at = 0): void {
    switch (r) {
      case 0x11:
        this.regs[0x11] = v; this.compare = (this.compare & 0xff) | ((v & 0x80) << 1);
        this.compared(at);
        // (DEN set in any cycle of line $30 lets the frame have badlines)
        if (this.lineNow === 0x30 && v & 0x10) this.den = true;
        this.baVersion++;
        return;
      case 0x12: this.compare = (this.compare & 0x100) | v; this.compared(at); return;
      // (the light pen's latches are read only)
      case 0x13: case 0x14: return;
      case 0x19: this.flags &= ~v & 0x0f; return;
      case 0x1e: case 0x1f: return;
    }
    // sprite Y positions, enable and Y expansion: what the VIC did with them before the write's cycle comes first
    if ((r < 0x10 && r & 1) || r === 0x15 || r === 0x17) {
      const w = Math.min(this.lineCycle + at, CYCLES_PER_LINE - 1), s = this.spr;
      while (this.spriteNext <= w) { this.spriteEvent(s, this.spriteNext, this.line); this.spriteNext = SPRITE_EVENT_AFTER[this.spriteNext]; }
      if (r === 0x17) {
        // Y expansion taken off sets the flip-flop; in cycle 14 with the flip-flop clear, MC is made of itself and
        // MCBASE (the sprite crunch, as VICE has it)
        const off = ~v & ~s.flop & 0xff;
        if (off && w === 14) for (let i = 0; i < 8; i++) if (off >> i & 1) s.mc[i] = (0x2a & s.base[i] & s.mc[i]) | (0x15 & (s.base[i] | s.mc[i]));
        s.flop |= off;
      }
      this.baVersion++;
    }
    if (r < 0x2f) this.regs[r] = v;
  }

  /**
   * What the VIC does with a sprite's DMA in a line (cycles as Sindri counts them, Bauer's less one; VICE's viciisc):
   * in cycle 15 MCBASE takes MC where the Y expansion flip-flop is set, and a sprite whose MCBASE came to 63 has its
   * DMA off; in cycles 54 and 55 an enabled sprite whose Y is the line's low byte and whose DMA is off has it on, its
   * MCBASE 0 and its flip-flop set; in 55 the flip-flop of a sprite with Y expansion turns, and MC is MCBASE and the
   * three bytes fetched at the line's end. So a sprite takes its cycles for 21 lines, 42 expanded, and as long as the
   * program holds it with $D017 (a stretched sprite) or as short as a crunch leaves it.
   */
  private spriteEvent(s: SpriteDma, at: number, line: number): void {
    const r = this.regs;
    if (at === 15) {
      const up = s.on & s.flop;
      if (up) for (let i = 0; i < 8; i++) if (up >> i & 1) { s.base[i] = s.mc[i]; if (s.base[i] === 63) s.on &= ~(1 << i); }
      return;
    }
    const off = r[0x15] & ~s.on;
    if (off) for (let i = 0; i < 8; i++) if (off >> i & 1 && r[1 + 2 * i] === (line & 0xff)) { s.on |= 1 << i; s.base[i] = 0; s.flop |= 1 << i; }
    if (at === 55) {
      s.flop ^= s.on & r[0x17];
      for (let i = 0; i < 8; i++) s.mc[i] = (s.base[i] + (s.on >> i & 1 ? 3 : 0)) & 63;
    }
  }

  /** the compare line was written, `at` cycles into the instruction: a match that begins now raises the flag. The VIC
   *  compares with it from the next cycle on: written in a line's last cycle it is the next line's (startLine) */
  private compared(at: number): void {
    if (!this.begun && at + 1 >= this.lineStart) return;
    const line = this.lineNow;
    if (line !== this.compare) { this.matched = false; return; }
    if (this.matched || (line === 0 && !this.begun && this.lineCycle + at === 0)) return;
    this.matched = true; this.flags |= 1; this.wroteMatch = true;
  }

  /** the raster line after this one, and the one the VIC is on for a register read or written in the running
   *  instruction (begin) */
  private get lineAfter(): number { return this.line === LINES - 1 ? 0 : this.line + 1; }
  private get lineNow(): number { return this.begun ? this.lineAfter : this.line; }
  /** the cycles from where the VIC is to the one the next line is compared in: its first, line 0's second */
  private get lineStart(): number { return CYCLES_PER_LINE - this.lineCycle + (this.line === LINES - 1 ? 1 : 0); }

  /** a raster line begins: DEN as it is lets the frame have badlines from line $30, and the compare raises its flag on
   *  a match; whether it did (the flag was not up) */
  private startLine(line: number): boolean {
    if (line === 0x30) this.den = (this.regs[0x11] & 0x10) !== 0;
    this.matched = line === this.compare;
    if (!this.matched) return false;
    const rose = !(this.flags & 1);
    this.flags |= 1;
    return rose;
  }

  /**
   * The CPU reads or writes a register `at` cycles into the instruction. The VIC's time moves on after each
   * instruction (advance), but the raster line that begins in the instruction's cycles before that one, or in it, has
   * begun for the register: its compare is made here, once, before the read sees the flags or the write changes them
   * or the line compared. The cycle (counted from the instruction's start) the compare raised its flag in, else -1.
   *
   * Measured in VICE 3.10 (x64sc -default) with LDA, STA and ASL on $D019, STA and ASL on $D01A and STA $D012, each
   * begun in every cycle round the start of a line and of a frame: a read in the line's first cycle sees the flag, a
   * write in it clears it, and a compare line written over in it has matched all the same
   * (fixtures/vic-frames/rasterack.asm).
   */
  begin(at: number): number {
    if (this.begun) return -1;
    const c = this.lineStart;
    if (at < c) return -1;
    this.begun = true;
    return this.startLine(this.lineAfter) ? c : -1;
  }

  get irq(): boolean { return (this.flags & this.regs[0x1a] & 0x0f) !== 0; }

  /** in the last advance: the cycle (counted from its start) in which a flag that is let through to the interrupt
   *  line rose (the raster compare's, the light pen's), Infinity: none */
  get irqRose(): number {
    const on = this.regs[0x1a];
    return Math.min(on & 1 && this.rose >= 0 ? this.rose : Infinity, on & 8 && this.lpRose >= 0 ? this.lpRose : Infinity);
  }

  /**
   * The light pen's line goes low or high, `at` cycles into the instruction (the cycle of its write to CIA 1). Going
   * low, it latches the beam's place in the cycle after (measured in VICE 3.10, x64sc -default: PB4 driven low by
   * STA $DC03 with PRB = 0, one cycle later each frame, $D013/$D014 read after it).
   */
  lightPen(low: boolean, at: number): void {
    this.lpLow = low; this.lpSeenAt = at;
    if (low) this.lpAt = at + 1;
  }

  /** the light pen's line as it is, put back with a saved machine (no trigger: it was so before) */
  setLightPen(low: boolean): void { this.lpLow = this.lpSeen = low; this.lpSeenAt = this.lpAt = -1; }

  /**
   * The light pen latches where the beam is, once a frame (VICE's viciisc, vicii-lightpen.c): $D013 the X position
   * halved in the cycle the line went low, plus one (a 6569; whole cycles only, so it goes up by 4 a cycle: $01 in
   * cycle 13, $C9 in cycle 0), $D014 the raster line; and it raises its flag (bit 3 of $D019), an interrupt with bit
   * 3 of $D01A. A line still low as a frame begins (line 0, cycle 1) latches $D1 and line 0 there (`again`). The first
   * cycle of line 0 is still the last line's to the VIC, and on the last line only its first cycle latches anything.
   * The demos that sync to the raster with it (Arsenic's Incoherent Nightmare, 2016: PB4 driven low on line $FE until
   * $D014 says $FE, then a delay from $D013) waited for ever without it.
   */
  private lpLatch(again: boolean, at: number): void {
    const first = this.line === 0 && this.lineCycle === 0;
    const frame = this.frame - (first ? 1 : 0);
    if (this.lpFrame === frame) return;
    this.lpFrame = frame;
    const y = first ? LINES - 1 : this.line, c = this.lineCycle;
    if (y === LINES - 1 && c > 0) return;
    this.regs[0x13] = again ? 0xd1 : (c >= 13 ? (c - 13) * 4 : 0xc8 + c * 4) + 1;
    this.regs[0x14] = y & 0xff;
    if (!(this.flags & 8) && this.lpRose < 0) this.lpRose = at;
    this.flags |= 8;
  }

  /**
   * Let n cycles pass. The VIC's own bus cycles are not in them: the CPU waits for those before an instruction
   * (C64.dmaWait), as BA tells it. Here the sprites' DMA goes on and off (spriteEvent), and the light pen latches.
   */
  advance(n: number): number {
    this.lpRose = -1;
    if (this.lpAt < 0 && this.lpSeenAt < 0 && !this.lpSeen) return this.run(n);
    // the light pen: up to the write that pulls its line or lets it go (in the write's cycle: a frame that begins
    // in the instruction before it does not see it), up to its trigger, and over the start of a frame while the line
    // is held low, in steps (measured in VICE: PB4 driven low in cycle 2 of line 0 latches cycle 3, not $D1)
    let rose = -1, done = 0;
    for (;;) {
      if (this.lpSeenAt === 0) { this.lpSeenAt = -1; this.lpSeen = this.lpLow; }
      if (this.lpSeen && this.line === 0 && this.lineCycle === 1) this.lpLatch(true, done);
      if (this.lpAt === 0) { this.lpAt = -1; this.lpLatch(false, done); }
      if (done === n) break;
      const toFrame = this.lpSeen ? (CYCLES_PER_FRAME + 1 - this.line * CYCLES_PER_LINE - this.lineCycle) % CYCLES_PER_FRAME || CYCLES_PER_FRAME : Infinity;
      const k = Math.min(n - done, this.lpAt >= 0 ? this.lpAt : Infinity, this.lpSeenAt >= 0 ? this.lpSeenAt : Infinity, toFrame);
      this.run(k);
      if (rose < 0 && this.rose >= 0) rose = done + this.rose;
      if (this.lpAt > 0) this.lpAt -= k;
      if (this.lpSeenAt > 0) this.lpSeenAt -= k;
      done += k;
    }
    this.rose = rose;
    return 0;
  }

  private run(n: number): number {
    this.rose = -1;
    const c0 = this.lineCycle;
    // (no event in these cycles: most of the time)
    if (c0 + n < (c0 < 15 ? 15 : c0 < 54 ? 54 : c0 < 55 ? 55 : CYCLES_PER_LINE)) { this.lineCycle = c0 + n; return 0; }
    let done = 0;
    while (done < n) {
      const c = this.lineCycle;
      const next = c < 15 ? 15 : c < 54 ? 54 : c < 55 ? 55 : CYCLES_PER_LINE;
      const step = Math.min(n - done, next - c);
      this.lineCycle += step; done += step;
      if (this.lineCycle !== next) break;
      if (next < CYCLES_PER_LINE) {
        if (this.spriteNext === next) { this.spriteEvent(this.spr, next, this.line); this.spriteNext = SPRITE_EVENT_AFTER[next]; }
      } else {
        this.lineCycle = 0;
        this.spritesBefore = this.spr.on;
        this.spriteNext = 15;
        const line = this.line = this.lineAfter;
        if (line === 0) this.frame++;
        // the compare matches in the line's first cycle (line 0: its second, as in VICE), if the instruction's own
        // read or write of a register did not come after it (begin)
        if (this.begun) this.begun = false;
        else if (this.startLine(line)) this.rose = done + (line ? 0 : 1);
        // (the sprites as cycles 15, 54 and 55 left them are what the BA bits already took them to be)
        this.baVersion++;
      }
    }
    return 0;
  }

  /** whether line L is a badline with DEN as latched for its frame and YSCROLL as it is now */
  private badline(line: number, den: boolean): boolean {
    return den && line >= 0x30 && line <= 0xf7 && (line & 7) === (this.regs[0x11] & 7);
  }

  /**
   * The cycles in which BA is low in the line `ahead` lines on (0: this one), as the registers are now (bits for
   * cycles 0-31, 32-62; the arrays for this line and the next are the VIC's own, valid until it changes): the badline's (YSCROLL as it is in each cycle: a write that makes the line a badline
   * after cycle 11 holds the CPU from its next read on, measured in VICE) and the sprites'.
   */
  baBits(ahead: number): Int32Array {
    if (ahead === 0) {
      if (this.ba0Key !== this.baVersion) { this.ba0Key = this.baVersion; this.lineBits(0, this.ba0); }
      return this.ba0;
    }
    if (ahead === 1) {
      if (this.ba1Key !== this.baVersion) { this.ba1Key = this.baVersion; this.lineBits(1, this.ba1); }
      return this.ba1;
    }
    const out = new Int32Array(2);
    this.lineBits(ahead, out);
    return out;
  }

  private lineBits(ahead: number, out: Int32Array): void {
    if (!this.spr.on && !this.spritesBefore && !this.regs[0x15]) {
      // (no sprites: only the badline)
      let line = this.line, den = this.den;
      for (let k = 0; k < ahead; k++) { line = line === LINES - 1 ? 0 : line + 1; if (line === 0x30) den = (this.regs[0x11] & 0x10) !== 0; }
      const bad = this.badline(line, den);
      out[0] = bad ? BAD_BA[0] : 0; out[1] = bad ? BAD_BA[1] : 0;
      return;
    }
    const s = this.sim, now = this.spr;
    s.on = now.on; s.flop = now.flop; s.base.set(now.base); s.mc.set(now.mc);
    let before = this.spritesBefore, line = this.line, den = this.den, next = this.spriteNext;
    for (let k = 0; ; k++) {
      if (k > 0) {
        before = s.on; next = 15;
        line = line === LINES - 1 ? 0 : line + 1;
        if (line === 0x30) den = (this.regs[0x11] & 0x10) !== 0;
      }
      for (; next < CYCLES_PER_LINE; next = SPRITE_EVENT_AFTER[next]) this.spriteEvent(s, next, line);
      if (k === ahead) break;
    }
    const on = s.on;
    let lo = 0, hi = 0;
    if (this.badline(line, den)) { lo = BAD_BA[0]; hi = BAD_BA[1]; }
    for (let i = 3; i < 8; i++) if (before >> i & 1) { lo |= SPRITE_START_BA[i][0]; hi |= SPRITE_START_BA[i][1]; }
    for (let i = 0; i < 5; i++) if (on >> i & 1) { lo |= SPRITE_END_BA[i][0]; hi |= SPRITE_END_BA[i][1]; }
    out[0] = lo; out[1] = hi;
  }

  /** the sprites that were on at the end of the line before (a bit each): sprites 3-7 of them fetch in this line's
   *  cycles 0-9 */
  get spritesLineBefore(): number { return this.spritesBefore; }

  /** the VIC's state beyond the registers, for a saved machine */
  get spriteState(): SpriteState {
    const s = this.spr;
    return { on: s.on, before: this.spritesBefore, flop: s.flop, base: [...s.base], mc: [...s.mc], next: this.spriteNext };
  }
  set spriteState(v: SpriteState) {
    const s = this.spr, c = this.lineCycle;
    s.on = v.on; this.spritesBefore = v.before; s.flop = v.flop ?? 0xff;
    s.base.set(v.base ?? [0, 0, 0, 0, 0, 0, 0, 0]); s.mc.set(v.mc ?? [0, 0, 0, 0, 0, 0, 0, 0]);
    this.spriteNext = v.next ?? (c < 15 ? 15 : c < 54 ? 54 : c < 55 ? 55 : CYCLES_PER_LINE);
    this.baVersion++;
  }
}

export class Cia {
  pra = 0xff; prb = 0xff; ddra = 0; ddrb = 0;
  ta = 0xffff; tb = 0xffff; tal = 0xffff; tbl = 0xffff;
  cra = 0; crb = 0;
  icr = 0; mask = 0;
  sdr = 0;
  /**
   * cycles a timer does not count yet: one started by a write waits for the rest of the writing instruction and one
   * cycle more, so it counts from the third cycle after the write; one the write loads (force load, bit 4) waits a
   * cycle longer (measured in VICE: STA $DC0E / LDA $DC04 gives the latch minus 2 after a start, minus 1 after a load)
   */
  waitA = 0; waitB = 0;
  /** a write just started (1) or loaded (2) the timer: the C64 sets the wait, as it knows the instruction */
  startedA = 0; startedB = 0;
  /** an underflow of timer A in the last cycle of the last advance, which timer B counts in the next */
  carryB = 0;
  /** a read of the ICR saw an underflow in the reading instruction's own cycles (and cleared it): the advance for that
   *  instruction does not raise the flag again */
  private ackA = false; private ackB = false;
  /** a read of the ICR came in the cycle before a timer's underflow: the interrupt of that underflow comes a cycle
   *  late (measured in VICE 3.10: LDA $DD0D or $DC0D reading the cycle before a one-shot timer A runs out, the
   *  interrupt is taken where it is with a latch one higher) */
  private lateA = false; private lateB = false;
  /** the interrupt line was low already as the instruction's read of the ICR came, in cycle readAt of it */
  private lowAtRead = false;
  private readAt = -1;
  /**
   * in the last advance: the cycle in which the instruction's read of the ICR let the interrupt line go, which was low
   * until then (from before the instruction: heldLow, or from an underflow in it: pulse), else -1
   */
  letGo = -1;
  heldLow = false;
  /**
   * in the last advance: the cycle (counted from its start) in which an underflow pulled the interrupt line low that
   * the instruction's own read of the ICR then let go again (the read saw the flag and took it), else -1. The line
   * was low for those cycles all the same: the 6510 has the NMI's edge, and takes an IRQ when the line was low in
   * the cycle it looks at it (C64.advance). Measured in VICE 3.10 with timer A one-shot started by STX $DD0E, STA
   * $DD0D (#$81) and LDA $DD0D: read in the underflow's cycle or after it the NMI comes as with no read at all,
   * while the IRQ of CIA 1 comes only when the underflow was in a cycle before the read's, also when it was in the
   * instruction before (the line low when the reading instruction began). Codeboys & Endians
   * (Booze Design 2025) finds the cycle it is in so: the NMI's routine is the code right after, which pulls the
   * three bytes off the stack, and with no NMI taken the stack pointer was three too high from there on.
   */
  pulse = -1;
  /** TOD: tenths, seconds, minutes, hours (BCD) */
  readonly tod = new Uint8Array([0, 0, 0, 1]);
  private todCycles = 0;
  /** the levels of the port pins the outside world drives (keyboard, joysticks, serial bus) */
  inputA: () => number = () => 0xff;
  inputB: () => number = () => 0xff;

  get irq(): boolean { return (this.icr & this.mask & 0x1f) !== 0; }

  /**
   * in the last advance: the cycle (counted from its start) in which a timer's underflow pulled the interrupt line
   * low, else -1. The CPU takes the interrupt as it takes a raster IRQ, after the instruction that ends two cycles or
   * more after it (C64.irqDue, nmiDue)
   */
  rose = -1;

  advance(n: number): void {
    const was = this.irq;
    let underflowsA = 0, atA = -1, atB = -1, tookA = false, tookB = false;
    const nb = n - Math.min(n, this.waitB);
    this.waitB -= n - nb;
    if (this.cra & 1 && !(this.cra & 0x20)) {
      const na = n - Math.min(n, this.waitA);
      this.waitA -= n - na;
      // (the first underflow comes in the cycle the timer goes from 0 on)
      if (this.ta < na) atA = n - na + this.ta;
      this.ta -= na;
      while (this.ta < 0) {
        underflowsA++;
        if (this.ackA) { this.ackA = false; tookA = true; } else this.icr |= 1;
        if (this.cra & 8) { this.cra &= ~1; this.ta = this.tal; break; }
        this.ta += this.tal + 1;
      }
    }
    // timer B counting timer A's underflows sees each a cycle later (measured in VICE: its interrupt comes a cycle after
    // the underflow); one in the last cycle reaches it in the next advance
    const carried = this.carryB;
    let late = underflowsA;
    this.carryB = 0;
    if (late && atA + (late - 1) * (this.tal + 1) === n - 1) { late--; this.carryB = 1; }
    if (this.crb & 1) {
      const mode = (this.crb >> 5) & 3;
      const count = mode === 0 ? nb : mode >= 2 ? carried + late : 0;
      if (count) {
        if (this.tb < count) {
          atB = Math.min(n - 1, mode === 0 ? n - nb + this.tb : this.tb < carried ? 0 : atA + 1 + (this.tb - carried) * (this.tal + 1));
        }
        this.tb -= count;
        while (this.tb < 0) {
          if (this.ackB) { this.ackB = false; tookB = true; } else this.icr |= 2;
          if (this.crb & 8) { this.crb &= ~1; this.tb = this.tbl; break; }
          this.tb += this.tbl + 1;
        }
      }
    }
    this.ackA = this.ackB = false;
    this.rose = -1;
    if (!was && this.irq) {
      // (an underflow a read of the ICR came a cycle before pulls the line low a cycle late)
      const a = this.mask & 1 && atA >= 0 ? atA + (this.lateA ? 1 : 0) : Infinity, b = this.mask & 2 && atB >= 0 ? atB + (this.lateB ? 1 : 0) : Infinity;
      if (Math.min(a, b) < Infinity) this.rose = Math.min(a, b);
    }
    // the line an underflow pulled low and the instruction's own read of the ICR let go
    const pa = tookA && this.mask & 1 ? atA : Infinity, pb = tookB && this.mask & 2 ? atB : Infinity;
    this.pulse = !this.lowAtRead && Math.min(pa, pb) < Infinity ? Math.min(pa, pb) : -1;
    this.heldLow = this.lowAtRead;
    this.letGo = this.lowAtRead || this.pulse >= 0 ? this.readAt : -1;
    this.lowAtRead = false; this.readAt = -1;
    if (atA >= 0) this.lateA = false;
    if (atB >= 0) this.lateB = false;
    this.todCycles += n;
    if (this.todCycles >= CLOCK / 10) { this.todCycles -= CLOCK / 10; this.tickTod(); }
  }

  private tickTod(): void {
    const t = this.tod;
    const inc = (v: number) => (v & 15) === 9 ? (v & 0xf0) + 0x10 : v + 1;
    if ((t[0] = (t[0] + 1) % 10) !== 0) return;
    t[1] = t[1] === 0x59 ? 0 : inc(t[1]);
    if (t[1]) return;
    t[2] = t[2] === 0x59 ? 0 : inc(t[2]);
    if (t[2]) return;
    const pm = t[3] & 0x80, h = t[3] & 0x1f;
    t[3] = h === 0x11 ? 0x12 | (pm ^ 0x80) : h === 0x12 ? 0x01 | pm : inc(h) | pm;
  }

  /**
   * A timer's count `n` cycles on, without letting them pass: the CIA moves on after each instruction, but the
   * instruction reads the timer in its last cycle (code that decrypts itself with the timer's value depends on it).
   */
  private ahead(t: number, latch: number, cr: number, wait: number, n: number): number {
    if (!(cr & 1)) return Math.max(t, 0);
    const v = t - (n - Math.min(n, wait));
    // a running timer reloads as it reaches 0, so it never reads 0: the latch shows for two cycles instead (the
    // underflow still comes a cycle later; Pirate Slayer's boot decrypts itself with these values)
    if (v === 0) return latch;
    if (v > 0) return v;
    if (cr & 8) return latch;
    // (the latch in the cycle of each underflow and the one after it, then down: 0 is never read)
    const w = -v % (latch + 1);
    return w ? latch + 1 - w : latch;
  }

  /** timer A's underflows in the instruction's cycles 0 to `upTo` (as advance counts them: the cycle it goes on from 0) */
  private underflowsA(upTo: number): number {
    if (!(this.cra & 1) || this.cra & 0x20) return 0;
    const first = this.waitA + this.ta;
    if (first > upTo) return 0;
    return this.cra & 8 ? 1 : 1 + Math.floor((upTo - first) / (this.tal + 1));
  }

  /**
   * Timer B counting timer A's underflows, as a read `at` cycles into the instruction sees it: the underflows of timer
   * A in the instruction's own cycles before the read are counted too. Timer B counts an underflow the cycle after
   * it, and a read sees the new count from the cycle after that; the latch it loads again from 0 shows a cycle
   * before that, in the cycle it counts in (as a timer that counts the clock never reads 0). Measured in VICE 3.10:
   * timer A from 20, LDA $DC04 reads $14 19 cycles after the start's write and LDA $DC06 one less from 21 cycles
   * after it; timer A from 3, timer B reads 0 for three cycles and its latch for five. Next Level's greetings jump
   * through JMP ($DC05) in their NMI, timer B's low byte the page of the routine: the one for an NMI taken a cycle
   * late is another, chosen by timer B having counted.
   */
  private aheadB(at: number): number {
    // (an underflow in the last cycle of the instruction before is counted in this one's first)
    const seen = at >= 2 ? this.underflowsA(at - 2) : 0;
    const count = (at >= 1 ? this.carryB : 0) + seen;
    const counting = at >= 1 ? this.underflowsA(at - 1) - seen : this.carryB;
    let v = this.tb - count;
    while (v < 0) {
      if (this.crb & 8) return this.tbl;
      v += this.tbl + 1;
    }
    return v === 0 && counting ? this.tbl : v;
  }

  /** register r as the CPU reads it `at` cycles into the instruction (the timers count on meanwhile) */
  read(r: number, at = 0): number {
    switch (r) {
      case 0x0: return (this.pra | ~this.ddra) & this.inputA() & 0xff;
      case 0x1: return (this.prb | ~this.ddrb) & this.inputB() & 0xff;
      case 0x2: return this.ddra;
      case 0x3: return this.ddrb;
      case 0x4: return this.ahead(this.ta, this.tal, this.cra & 0x20 ? 0 : this.cra, this.waitA, at) & 0xff;
      case 0x5: return this.ahead(this.ta, this.tal, this.cra & 0x20 ? 0 : this.cra, this.waitA, at) >> 8;
      case 0x6: return (this.crb & 0x41) === 0x41 ? this.aheadB(at) & 0xff : this.ahead(this.tb, this.tbl, this.crb & 0x60 ? 0 : this.crb, this.waitB, at) & 0xff;
      case 0x7: return (this.crb & 0x41) === 0x41 ? this.aheadB(at) >> 8 : this.ahead(this.tb, this.tbl, this.crb & 0x60 ? 0 : this.crb, this.waitB, at) >> 8;
      case 0x8: return this.tod[0];
      case 0x9: return this.tod[1];
      case 0xa: return this.tod[2];
      case 0xb: return this.tod[3];
      case 0xc: return this.sdr;
      case 0xd: {
        // (with an underflow in the reading instruction's cycles up to the read's own: measured in VICE 3.10, timer A
        // one-shot from 562 started by STA $DD0E, LDA $DD0D reading 565 cycles or more after that write shows it;
        // Sindri saw it from 569, the flag then coming up after the read and staying for the next one)
        let icr = this.icr;
        this.lowAtRead = this.irq; this.readAt = at;
        if (this.cra & 1 && !(this.cra & 0x20)) {
          if (this.underflowsIn(this.ta, this.waitA, at + 1)) { icr |= 1; this.ackA = true; }
          else if (this.underflowsIn(this.ta, this.waitA, at + 2)) this.lateA = true;
        }
        if (this.crb & 1 && !(this.crb & 0x60)) {
          if (this.underflowsIn(this.tb, this.waitB, at + 1)) { icr |= 2; this.ackB = true; }
          else if (this.underflowsIn(this.tb, this.waitB, at + 2)) this.lateB = true;
        } else if ((this.crb & 0x41) === 0x41) {
          // (timer B counting timer A's underflows: it runs out the cycle after the underflow that finds it at 0,
          // and a read in that cycle shows it; measured in VICE 3.10 with timer A from 1, 3, 4 and 20)
          if (this.carryB + (at >= 1 ? this.underflowsA(at - 1) : 0) > this.tb) { icr |= 2; this.ackB = true; }
        }
        this.icr = 0;
        return icr | (icr & this.mask & 0x1f ? 0x80 : 0);
      }
      case 0xe: return this.cra & 0xef;
      default: return this.crb & 0xef;
    }
  }

  /**
   * A write to a register, `at` cycles into the writing instruction (its last cycle). A write to a control register
   * that loads a running timer again or stops it keeps an underflow its old count reached up to two cycles after the
   * write (a load) or one (a stop): the 6526 has counted it by then. The timer's count otherwise goes on from the
   * write. Measured in VICE 3.10 (x64sc) with timer A one-shot from 562, started by STA $DD0E: loaded again 563
   * cycles or more after that write, or stopped 564 or more after it, LDA $DD0D right after shows the underflow (Sindri
   * lost it up to 568 cycles, and Seabase Delta's Firebird loader, which restarts the timer at each pulse and takes
   * an underflow for a 1, read a long pulse after a late interrupt as a 0)
   */
  write(r: number, v: number, at = 0): void {
    switch (r) {
      case 0x0: this.pra = v; return;
      case 0x1: this.prb = v; return;
      case 0x2: this.ddra = v; return;
      case 0x3: this.ddrb = v; return;
      case 0x4: this.tal = (this.tal & 0xff00) | v; return;
      case 0x5: this.tal = (this.tal & 0xff) | (v << 8); if (!(this.cra & 1)) this.ta = this.tal; return;
      case 0x6: this.tbl = (this.tbl & 0xff00) | v; return;
      case 0x7: this.tbl = (this.tbl & 0xff) | (v << 8); if (!(this.crb & 1)) this.tb = this.tbl; return;
      case 0x8: case 0x9: case 0xa: case 0xb: if (!(this.crb & 0x80)) this.tod[r - 8] = v; return;
      case 0xc: this.sdr = v; return;
      case 0xd: if (v & 0x80) this.mask |= v & 0x1f; else this.mask &= ~v & 0x1f; return;
      case 0xe:
        if (this.cra & 1 && !(this.cra & 0x20) && (v & 0x10 || !(v & 1)) && this.underflowsIn(this.ta, this.waitA, at + (v & 1 ? 3 : 2))) this.icr |= 1;
        if (v & 0x10) this.ta = this.tal;
        this.lateA = false;
        this.startedA = v & 0x10 ? 2 : v & 1 && !(this.cra & 1) ? 1 : 0; this.cra = v & 0xef; return;
      default:
        if (this.crb & 1 && !(this.crb & 0x60) && (v & 0x10 || !(v & 1)) && this.underflowsIn(this.tb, this.waitB, at + (v & 1 ? 3 : 2))) this.icr |= 2;
        if (v & 0x10) this.tb = this.tbl;
        this.lateB = false;
        this.startedB = v & 0x10 ? 2 : v & 1 && !(this.crb & 1) ? 1 : 0; this.crb = v & 0xef;
    }
  }

  /** whether a timer counting the clock at `t`, waiting `wait` cycles yet, underflows within the next `n` cycles (as
   *  advance counts them: in the cycle it goes on from 0) */
  private underflowsIn(t: number, wait: number, n: number): boolean {
    return t < n - Math.min(n, wait);
  }
}

/** The keys held down (by keyboard matrix column, a bit per row) and the joysticks (bit 4 = fire). */
export class Input {
  readonly keys = new Uint8Array(8);
  joy1 = 0;
  joy2 = 0;
  /** the PETSCII code of the key held down, for the stand-in GETIN */
  petscii = 0;
  release(): void { this.keys.fill(0); this.joy1 = this.joy2 = 0; this.petscii = 0; }
}

export interface Roms {
  basic: Uint8Array; kernal: Uint8Array; chargen: Uint8Array;
  /** where they came from */
  source: string;
  /** the 1541's DOS ROM (16 KB), for a disk, and where it came from */
  drive?: Uint8Array;
  driveSource?: string;
}

/** The machine state that can be saved and put back (the post-boot state is reused between files). */
export interface MachineState {
  ram: Uint8Array; color: Uint8Array; ddr: number; port: number;
  cpu: { a: number; x: number; y: number; s: number; pc: number; p: number };
  vic: { regs: Uint8Array; line: number; lineCycle: number; compare: number; flags: number; sprites?: SpriteState; screen?: VicSnapshot };
  cia: [Cia, Cia];
  cycles: number;
}

/** the noise register's period (it never holds 0) */
const NOISE_PERIOD = 0x7fffff;

/**
 * SID voice 3's oscillator as a program reads it at $d41b (OSC3), as an 8580 makes it (VICE's default SID: reSID, its
 * wave.cc/wave.h): a 24-bit accumulator ($555555 at power-on) adds the frequency each cycle; the output is the top 8 of
 * the 12 bits of the selected waveforms (sawtooth: the accumulator's top bits; triangle: the bits after the top one,
 * inverted while it is set, or while it differs from voice 2's with ring modulation; pulse: on while the top 12 bits
 * reach the pulse width, compared a cycle late; noise: 8 bits of a 23-bit shift register, $7ffffe at power-on, that
 * shifts two cycles after accumulator bit 19 rises). The 8580's triangle and sawtooth come a cycle late. The test bit
 * holds the accumulator at 0 and the pulse high; let go, it shifts the noise register once (bit 17 inverted in), and
 * held for 2519864 cycles it fills the register with ones, a bit every 315000 cycles more. Sync resets the
 * accumulator as voice 2's top bit rises (it and ring modulation are done roughly and not measured). Measured in VICE (x64sc, reSID 8580): the test bit let go before a read moved
 * one cycle at a time, and noise read every 20 cycles for 256 reads. Not emulated: waveforms combined with each other
 * (an 8580 gives its own values, here the AND of them) and the noise register written back by them, the output fading
 * while no waveform is on, the 6581 (its triangle and sawtooth a cycle earlier, its noise otherwise), the envelope
 * ($d41c reads 0). The oscillators run only as far as a read or a write of voice 2's or 3's registers needs.
 */
export class Osc3 {
  /** the cycle the oscillators have run to */
  at = 0;
  /** voice 3's accumulator, the cycle before, and voice 2's */
  acc = 0x555555; before = 0x555555; acc2 = 0x555555;
  /** the noise shift register, and the cycle a shift is due in (-1: none) */
  noise = 0x7ffffe; shiftAt = -1;
  /** the cycle the test bit went on, while it is (-1: off or the register already reset) */
  testFrom = -1;
  /** the waveform output last read (12 bits): it stays while no waveform is on */
  held = 0;

  private readonly regs: Uint8Array;

  constructor(regs: Uint8Array) { this.regs = regs; }

  /** a write to voice 2's or 3's register r in cycle t */
  write(r: number, v: number, t: number): void {
    this.run(t);
    const was = this.regs[0x12];
    this.regs[r] = v;
    if (r !== 0x12) return;
    if (v & 8 && !(was & 8)) { this.acc = this.before = 0; this.shiftAt = -1; this.testFrom = t; }
    else if (!(v & 8) && was & 8) {
      this.noise = ((this.noise << 1) | (~this.noise >> 17 & 1)) & 0x7fffff;
      this.testFrom = -1;
    }
  }

  /** $d41b as read in cycle t */
  read(t: number): number {
    this.run(t);
    const r = this.regs, ctrl = r[0x12], wave = ctrl >> 4;
    if (!wave) return this.held >> 4;
    let out = 0xfff;
    if (wave & 1) {
      const top = (ctrl & 4 ? this.before ^ this.acc2 : this.before) & 0x800000;
      out &= ((top ? ~this.before : this.before) >> 11) & 0xfff;
    }
    if (wave & 2) out &= this.before >> 12;
    if (wave & 4 && !(ctrl & 8) && (this.before >> 12) < ((r[0x10] | (r[0x11] << 8)) & 0xfff)) out = 0;
    if (wave & 8) {
      const n = this.noise;
      out &= ((n >> 9) & 0x800) | ((n >> 8) & 0x400) | ((n >> 5) & 0x200) | ((n >> 3) & 0x100) | ((n >> 2) & 0x080)
        | ((n << 1) & 0x040) | ((n << 3) & 0x020) | ((n << 4) & 0x010);
    }
    this.held = out;
    return out >> 4;
  }

  /** Let the oscillators run to cycle t. */
  run(t: number): void {
    const from = this.at, n = t - from;
    if (n <= 0) return;
    this.at = t;
    const r = this.regs, ctrl = r[0x12], f = r[0x0e] | (r[0x0f] << 8);
    // voice 2, for ring modulation and sync: the last cycle its top bit rose (0: none)
    const f2 = r[0x07] | (r[0x08] << 8), a2 = this.acc2;
    let rose2 = 0;
    if (r[0x0b] & 8) this.acc2 = 0;
    else {
      if (ctrl & 2 && f2) {
        // (the top bit rises as the accumulator passes m * 2^24 + 2^23: the cycles since the last time)
        const last = Math.floor((a2 + n * f2 - 0x800000) / 0x1000000);
        if (last > Math.floor((a2 - 0x800000) / 0x1000000)) rose2 = n - Math.ceil((last * 0x1000000 + 0x800000 - a2) / f2) + 1;
      }
      this.acc2 = (a2 + n * f2) % 0x1000000;
    }
    if (ctrl & 8) {
      // (held long enough, the test bit fills the noise register with ones, a bit at a time)
      const fade = this.testFrom + 2519864;
      if (this.testFrom >= 0 && t >= fade) {
        let s = this.noise;
        for (let i = from >= fade ? Math.floor((from - fade) / 315000) + 1 : 0, end = Math.floor((t - fade) / 315000) + 1; i < end && s !== 0x7fffff; i++) {
          s |= 1; s = (s | (s << 1)) & 0x7fffff;
        }
        this.noise = s;
      }
      return;
    }
    let shifts = 0;
    if (this.shiftAt >= 0 && this.shiftAt <= t) { shifts++; this.shiftAt = -1; }
    const a = this.acc;
    if (f) {
      // bit 19 rises as the accumulator passes m * 2^20 + 2^19; the register shifts two cycles later
      const first = Math.floor((a - 0x80000) / 0x100000), last = Math.floor((a + n * f - 0x80000) / 0x100000);
      const k = last - first;
      if (k > 0) {
        const j = Math.ceil((last * 0x100000 + 0x80000 - a) / f);
        if (j + 2 <= n) shifts += k;
        else { shifts += k - 1; this.shiftAt = from + j + 2; }
      }
    }
    if (shifts) {
      let s = this.noise;
      for (let i = shifts % NOISE_PERIOD; i > 0; i--) s = ((s << 1) | (((s >> 22) ^ (s >> 17)) & 1)) & 0x7fffff;
      this.noise = s;
    }
    if (rose2) {
      // synced: counting again from 0 since voice 2's top bit last rose
      this.acc = ((rose2 - 1) * f) % 0x1000000; this.before = (Math.max(0, rose2 - 2) * f) % 0x1000000;
    } else {
      this.acc = (a + n * f) % 0x1000000; this.before = (a + (n - 1) * f) % 0x1000000;
    }
  }
}

export class C64 implements Bus {
  readonly ram = new Uint8Array(0x10000);
  readonly color = new Uint8Array(0x400);
  readonly map = new Uint8Array(256);
  basic: Uint8Array;
  kernal: Uint8Array;
  chargen: Uint8Array;
  ddr = 0x2f;
  port = 0x37;
  readonly vic = new Vic();
  readonly cia1 = new Cia();
  readonly cia2 = new Cia();
  readonly sidRegs = new Uint8Array(0x20);
  /** SID voice 3's oscillator, which a program can read at $d41b */
  readonly osc3 = new Osc3(this.sidRegs);
  /** more SIDs than the one at $d400 (setExtraSids): where each is, its registers and its oscillator 3. Not part of the
   *  state save() keeps. */
  extraSids: { at: number; regs: Uint8Array; osc3: Osc3 }[] = [];
  readonly input = new Input();
  readonly cpu: Cpu;
  cycles = 0;
  /** the 1541 on the serial bus, and the C64 and drive cycles when it was attached */
  drive: Drive | null = null;
  private driveBase = 0;
  private driveStart = 0;
  /** the datasette with its tape, PLAY held down: its pulses reach CIA1's FLAG line while the motor runs */
  tape: Datasette | null = null;
  /** the cartridge in the expansion port (attachCart): its lines say what the PLA shows, its ROM is read at ROML and
   *  ROMH, its logic sees the I/O at $de00-$dfff. It is not part of the state save() keeps. */
  cart: Cart | null = null;
  /** Ultimax mode (GAME low, EXROM high): only RAM $0000-$0fff, ROML, the I/O and ROMH are there */
  private ultimax = false;
  /** the cartridge's freeze button was pressed (freeze): the NMI it asked for is not taken yet */
  private freezing = false;
  /** told of each write to the VIC's registers (`reg` $00-$3f) and of each to CIA 2's port A or its direction
   *  (`reg` VIC_BANK_REG, `value` the VIC's bank 0-3, `port` the CIA's register written, 0 or 2, in bits 8-11 and the
   *  byte written in bits 0-7), with the cycle it is made in and the CPU's PC after it (the next instruction's): a
   *  picture drawn cycle by cycle (Mimir's C64 screen) plays them back */
  onVicWrite: ((reg: number, value: number, at: number, pc: number, port?: number) => void) | null = null;
  /** called before each write to RAM or to the colour RAM, with the cycle it is made in (a VIC drawn along with the
   *  run does its fetches of that cycle first, from memory as it was) */
  onMemWrite: ((at: number) => void) | null = null;
  /** told of each write to the SID's registers (`reg` $00-$1f, the mirrors up to $d7ff as their register) with the
   *  cycle it is made in: a SID that makes the sound (Mimir's C64) plays them. `chip`: which SID, 0 the one at $d400,
   *  1 and on the others there are (extraSids) */
  onSidWrite: ((reg: number, value: number, at: number, chip: number) => void) | null = null;
  /** asked before the CPU reads $D019 (the VIC's interrupt flags) or a collision register, $D01E or $D01F (`reg`
   *  $19, $1e, $1f), in cycle `at`: a VIC drawn along with the run (Mimir's C64 screen) is the one that knows which
   *  sprites have touched, so it tells of the collisions up to that cycle first (collided) and gives the register's
   *  value (the collisions since it was last read, which the read clears); null: read as the registers have it (a
   *  collision register reads 0 with no such VIC: Sindri by itself draws no pixels) */
  onVicRead: ((reg: number, at: number) => number | null) | null = null;
  /** asked for the byte on the bus where nothing drives it in the CPU's half of cycle `at` (openBus): a VIC drawn
   *  along with the run (Mimir's C64 screen) has the byte it read in the first half of that cycle; null: the one
   *  this VIC works out (Vic.phi1) */
  onOpenBus: ((at: number) => number) | null = null;
  /** told of each read of a CIA's register by the CPU (`a` $dc00-$ddff): what a load reads off the serial bus or the
   *  tape, followed to where it is stored (Mimir's log of loads) */
  onCiaRead: ((a: number) => void) | null = null;

  // --- tracking ---------------------------------------------------------------------------------------------------
  /** the layer that wrote each RAM byte last (BOOT, LOADED or a layer id) */
  readonly wid = new Int32Array(0x10000).fill(BOOT);
  /** when it was written last (an instruction count, 0 = never) */
  readonly wtime = new Uint32Array(0x10000);
  /** when it was last read as data */
  readonly rtime = new Uint32Array(0x10000);
  /** when it was last executed (any byte of an instruction) */
  readonly etime = new Uint32Array(0x10000);
  /** the opcode it held when it was last executed as one (code that is overwritten later keeps its fingerprint) */
  readonly eop = new Uint8Array(0x10000);
  /** since the file was loaded (instruction counts, 0 = not yet): when each byte was first executed as an opcode, as an
   *  operand, read as data and written. What happened up to the first write was done with the byte as it was loaded */
  readonly firstOp = new Uint32Array(0x10000);
  readonly firstArg = new Uint32Array(0x10000);
  readonly firstRead = new Uint32Array(0x10000);
  readonly firstWrite = new Uint32Array(0x10000);
  /** when each byte was first written in this machine (by the CPU, LOAD or Sindri; 0 = never): a byte never written
   *  still holds what the C64 started up with (POWER_ON, where the start-up left it) */
  readonly firstTouch = new Uint32Array(0x10000);
  /** the tag new writes get */
  tag = BOOT;
  /** the CPU runs ROM code (or C64 set-up code in RAM): its writes below $0400 are the system's (keyboard buffer,
   * clock, screen editor), not the program's */
  inRom = true;
  /** instructions executed (from 1) */
  icount = 1;
  /**
   * Writes (from $0400) to addresses not written since `freshMark` (an instruction count), next to the one before:
   * a depacker streaming its output through memory makes many, a program rewriting its screen and variables (or
   * now and then a variable it had not touched for a while) next to none. Sindri tells progress from settling
   * with it.
   */
  fresh = 0;
  freshMark = 0;
  private lastFresh = -2;
  /** writes to I/O registers since the counter was reset (VIC, SID, CIA), for telling programs from depackers */
  ioWrites = 0;
  /** an interrupt handler runs (Session keeps it), and what the code outside them read since Session last cleared it
   *  (READ_CLOCK, READ_INPUT, READ_NEXT, READ_IO, READ_IRQ, and RAN_BRK) */
  inIrq = false;
  mainReads = 0;
  /** READ_KIND, and READ_IRQ on the bytes an interrupt handler wrote last (not the stack: every interrupt pushes) */
  private readonly readKind = READ_KIND.slice();
  /**
   * The bytes the code outside the interrupt handlers wrote since Session last cleared it (mainWindow), each counted
   * once, the stack left out: a loop that counts down a few bytes in RAM writes a handful, a program at work many
   */
  mainWritten = 0;
  private readonly mainMark = new Uint32Array(0x10000);
  private mainWindow = 1;

  private fade = 0;
  private fadeUntil = 0;

  constructor(roms: Roms) {
    this.basic = roms.basic; this.kernal = roms.kernal; this.chargen = roms.chargen;
    this.cpu = new Cpu(this);
    this.cia1.inputA = () => ~this.input.joy2 & 0xff;
    this.cia1.inputB = () => {
      const cols = ~(this.cia1.pra | ~this.cia1.ddra) & 0xff;
      let rows = 0xff;
      for (let c = 0; c < 8; c++) if (cols & (1 << c)) rows &= ~this.input.keys[c];
      return rows & ~this.input.joy1 & 0xff;
    };
    // serial bus: CLK IN and DATA IN are low while either side pulls them; with no drive only the C64's own
    // (inverted) outputs do
    this.cia2.inputA = () => {
      const d = this.drive;
      if (d) return 0x3f | (d.clkLow ? 0 : 0x40) | (d.dataLow ? 0 : 0x80);
      return 0x3f | (this.cia2.pra & 0x10 ? 0 : 0x40) | (this.cia2.pra & 0x20 ? 0 : 0x80);
    };
    this.updateMap();
  }

  // --- the serial bus -------------------------------------------------------------------------------------------
  /** Put a 1541 on the serial bus; it runs from now on, behind the C64. */
  attachDrive(d: Drive): void {
    this.drive = d;
    this.driveBase = this.cycles;
    this.driveStart = d.cycles;
    this.serialOut();
  }

  /** Let the drive catch up to C64 cycle `at`. `through`: the C64 reads or writes the serial bus then, so a
   *  debugger's stop in the drive's code does not hold the drive (Drive.runUntil). */
  syncDrive(at = this.cycles, through = false): void {
    this.drive?.runUntil(this.driveStart + (at - this.driveBase) * DRIVE_RATIO, through);
  }

  /** the C64's ATN, CLK and DATA outputs (bits 3-5 of $dd00, through inverters: a 1 pulls the line low) */
  private serialOut(): void {
    const l = this.serialLines();
    this.drive!.setC64((l & 1) !== 0, (l & 2) !== 0, (l & 4) !== 0);
  }

  /** the lines the C64 pulls low: bit 0 ATN, 1 CLK, 2 DATA */
  private serialLines(): number {
    const out = this.cia2.pra | ~this.cia2.ddra;
    return ((out >> 3) & 1) | ((out >> 3) & 2) | ((out >> 3) & 4);
  }

  /** the cycle in which the running instruction reaches the bus: its last one (a read across a page takes one more) */
  private get busCycle(): number { return this.cycles + this.lastCycle; }

  /** the cycle a write to I/O is made in (for onVicWrite): its instruction's last, but the first of a read-modify-
   *  write's two (the value it read, written back) in the one before */
  private writeCycle(a: number): number {
    if (!RMW.has(this.cpu.lastOp & 0xff)) return this.busCycle;
    const second = this.rmwAt === this.cycles && this.rmwAddr === a;
    this.rmwAt = this.cycles; this.rmwAddr = a;
    return second ? this.busCycle : this.busCycle - 1;
  }
  private rmwAt = -1;
  private rmwAddr = -1;

  /** the last cycle of the running instruction, counted from its first: where it reads or writes I/O */
  private get lastCycle(): number { return CYCLES[this.cpu.lastOp & 0xff] - 1 + this.cpu.penalty; }

  // --- banking ----------------------------------------------------------------------------------------------------
  updateMap(): void {
    const m = (this.port | ~this.ddr) & 7;
    const map = this.map;
    map.fill(RAM);
    map[0] = ZP;
    const c = this.cart;
    if (c) c.changed = false;
    // (a cartridge that leaves the C64's own memory where it is in Ultimax mode shows only its windows: further down)
    const soft = !!c && c.exrom === 1 && c.game === 0 && c.soft;
    this.ultimax = !!c && c.exrom === 1 && c.game === 0 && !soft;
    if (this.ultimax) {
      // Ultimax: whatever $01 says, RAM to $0fff, ROML at $8000, the I/O at $d000 and ROMH at $e000; nothing else
      for (let p = 0x10; p < 0x100; p++) map[p] = OPEN;
      for (let p = 0x80; p < 0xa0; p++) map[p] = ROML;
      for (let p = 0xd0; p < 0xe0; p++) map[p] = IO;
      for (let p = 0xe0; p < 0x100; p++) map[p] = ROMH;
      return;
    }
    // 16 KB (GAME and EXROM low): ROMH in BASIC's place while HIRAM is set, and with it no character ROM unless
    // HIRAM is; 8 KB (EXROM low) and 16 KB: ROML at $8000 while LORAM and HIRAM are both set
    const k16 = !!c && c.exrom === 0 && c.game === 0, k8 = !!c && c.exrom === 0;
    const basic = k16 ? (m & 2 ? ROMH : RAM) : (m & 3) === 3 ? BASIC : RAM;
    for (let p = 0xa0; p < 0xc0; p++) map[p] = basic;
    const d = (m & 3) === 0 || (k16 && !(m & 2) && !(m & 4)) ? RAM : m & 4 ? IO : CHAR;
    for (let p = 0xd0; p < 0xe0; p++) map[p] = d;
    const kernal = m & 2 ? KERNAL : RAM;
    for (let p = 0xe0; p < 0x100; p++) map[p] = kernal;
    if (k8 && (m & 3) === 3) for (let p = 0x80; p < 0xa0; p++) map[p] = ROML;
    if (soft) {
      if (c!.showsLo) for (let p = 0x80; p < 0xa0; p++) map[p] = ROML;
      if (c!.showsHi) for (let p = 0xe0; p < 0x100; p++) map[p] = ROMH;
    }
  }

  /** Put a cartridge in the expansion port (null: take it out); the memory map follows its lines from now on. */
  attachCart(c: Cart | null): void {
    this.cart = c;
    this.updateMap();
  }

  /**
   * The C64 switched on, or its reset line pulled: the processor port all inputs (every ROM in view), the cartridge as
   * it starts, the CPU at the reset vector as the map now has it (the KERNAL's, or an Ultimax cartridge's own in
   * ROMH). RAM stays as it is.
   */
  reset(): void {
    this.ddr = 0; this.port = 0;
    this.cart?.reset();
    this.freezing = false; this.nmiPending = false;
    this.updateMap();
    const c = this.cpu;
    c.s = 0xfd; c.p = 0x24;
    c.pc = this.peekWord(0xfffc);
  }

  /** the processor port as read at $01: pull-ups on bits 0-2, the cassette buttons on bit 4 (0 with PLAY held down on
   *  the datasette), bits 6-7 fade */
  private readPort(): number {
    let inputs = this.tape ? 0x07 : 0x17;
    if (this.cycles < this.fadeUntil) inputs |= this.fade;
    return ((this.port & this.ddr) | (~this.ddr & inputs)) & 0xff;
  }

  private writePort(a: number, v: number): void {
    if (a === 0) {
      // bits 6-7 switched to input keep their level for a while
      const off = this.ddr & ~v & 0xc0;
      if (off) { this.fade = (this.fade & ~off) | (this.port & off); this.fadeUntil = this.cycles + 350000; }
      this.ddr = v;
    } else this.port = v;
    this.updateMap();
    // the cassette motor runs while bit 5 is low: driven low, or an input, as it has no pull-up (VICE runs the motor
    // unless $00 & $01 has bit 5; the loader of Hyper Sports, Imagine, sets $00 = $07 and $01 = $25 to play the tape)
    if (this.tape) this.tape.motor = (this.ddr & this.port & 0x20) === 0;
  }

  /** the VIC's bank: CIA 2's port A, bits 0-1, inverted (an input reads as 1) */
  get vicBank(): number { const c = this.cia2; return 3 - (((c.pra & c.ddra) | (~c.ddra & 0xff)) & 3); }

  /** the value at $01 as a program sees it */
  get cpuPort(): number { return this.readPort(); }

  // --- the bus ----------------------------------------------------------------------------------------------------
  read(a: number, cycle?: number): number {
    if (!this.inIrq) {
      const k = this.readKind[a];
      if (k && (a < 0xd000 || this.map[a >> 8] === IO)) this.mainReads |= k;
    }
    switch (this.map[a >> 8]) {
      case RAM:
        // (the system reading its own variables below $0400, as the KERNAL's interrupt does, is not the program's)
        if (!this.inRom || a >= 0x400) { this.rtime[a] = this.icount; if (!this.firstRead[a]) this.firstRead[a] = this.icount; }
        return this.ram[a];
      case ZP:
        if (a === 0) return this.ddr;
        if (a === 1) return this.readPort();
        if (!this.inRom) { this.rtime[a] = this.icount; if (!this.firstRead[a]) this.firstRead[a] = this.icount; }
        return this.ram[a];
      case BASIC: return this.basic[a - 0xa000];
      case KERNAL: return this.kernal[a - 0xe000];
      case CHAR: return this.chargen[a - 0xd000];
      case ROML: return this.cart!.readLo(a, this.ram[a]);
      case ROMH: return this.cart!.readHi(a);
      case OPEN: return 0xff;
      default: return this.readIo(a, cycle);
    }
  }

  fetch(a: number, cycle?: number): number {
    switch (this.map[a >> 8]) {
      case RAM: case ZP: return a > 1 ? this.ram[a] : a === 0 ? this.ddr : this.readPort();
      case BASIC: return this.basic[a - 0xa000];
      case KERNAL: return this.kernal[a - 0xe000];
      case CHAR: return this.chargen[a - 0xd000];
      case ROML: return this.cart!.readLo(a, this.ram[a]);
      case ROMH: return this.cart!.readHi(a);
      case OPEN: return 0xff;
      default: return this.readIo(a, cycle);
    }
  }

  write(a: number, v: number): void {
    const kind = this.map[a >> 8];
    if (kind === IO) { this.writeIo(a, v); return; }
    // (a freezer's RAM where the cartridge's ROM shows takes the write itself)
    if ((kind === ROML || kind === ROMH) && this.cart!.writeRom(a, v, kind === ROMH)) return;
    // (Ultimax: a write to a cartridge's ROM or to where nothing is goes nowhere; else RAM is under every ROM)
    if (kind >= ROML && this.ultimax) return;
    if (a < 2) this.writePort(a, v);
    if (a >= 0x400 && this.wtime[a] < this.freshMark) {
      if (a - this.lastFresh === 1 || this.lastFresh - a === 1) this.fresh++;
      this.lastFresh = a;
    }
    if ((a & 0xff00) !== 0x100) {
      if (this.inIrq) this.readKind[a] |= READ_IRQ;
      else {
        this.readKind[a] &= ~READ_IRQ;
        if (this.mainMark[a] !== this.mainWindow) { this.mainMark[a] = this.mainWindow; this.mainWritten++; }
      }
    }
    this.wid[a] = this.inRom && a < 0x400 ? BOOT : this.tag;
    this.wtime[a] = this.icount;
    if (!this.firstWrite[a]) this.firstWrite[a] = this.icount;
    if (!this.firstTouch[a]) this.firstTouch[a] = this.icount;
    this.onMemWrite?.(this.busCycle);
    this.ram[a] = v;
  }

  /** mainWritten, counting from 0 again */
  clearMainWritten(): void {
    this.mainWritten = 0;
    this.mainWindow++;
  }

  /** the dummy read of a one-byte instruction in $d000-$dfff (Bus.dummy): I/O registers see it, RAM and ROM do not care */
  dummy(a: number): void {
    if (this.map[a >> 8] === IO) this.readIo(a, 1);
  }

  /** what the CPU would read, without side effects (for reports and traps) */
  peek(a: number): number {
    switch (this.map[a >> 8]) {
      case BASIC: return this.basic[a - 0xa000];
      case KERNAL: return this.kernal[a - 0xe000];
      case CHAR: return this.chargen[a - 0xd000];
      case IO: return a >= 0xd800 && a < 0xdc00 ? this.color[a & 0x3ff] : 0;
      case ROML: return this.cart!.readLo(a, this.ram[a]);
      case ROMH: return this.cart!.readHi(a);
      case OPEN: return 0xff;
      default: return a > 1 ? this.ram[a] : a === 0 ? this.ddr : this.readPort();
    }
  }

  peekWord(a: number): number { return this.peek(a) | (this.peek((a + 1) & 0xffff) << 8); }

  /**
   * The byte the CPU fetches at `a` as code, `at` cycles on, with nothing done to the chips: as peek, and in the I/O
   * area what a CIA's register reads (its data directions, timers, serial register and control registers; not the
   * ports, the clock and the interrupt register, whose reads do something or wait for the drive). A program can
   * have code there: Codeboys & Endians' (Booze Design 2025) NMI routine is CIA 2's registers from $DD04, a JMP
   * through timer B, and it ends in an RTI that is the serial register at $DD0C. The wait for the VIC before an
   * instruction (dmaWait) goes by its opcode: read as the RAM under the I/O area, that RTI was a BRK, whose three
   * pushes go on while BA is low, and it waited three cycles less than it does before the sprites' fetches.
   */
  peekCode(a: number, at = 0): number {
    if (this.map[a >> 8] === IO && a >= 0xdc00 && a < 0xde00) {
      const r = a & 0x0f;
      if (r === 2 || r === 3 || (r >= 4 && r < 8) || r === 0x0c || r >= 0x0e) return (a < 0xdd00 ? this.cia1 : this.cia2).read(r, at);
    }
    return this.peek(a);
  }

  private readIo(a: number, cycle?: number): number {
    // the timers and the raster line as they are in the cycle the instruction reads them: its last one, or (a fetch, an
    // indirect jump's pointer) the one the CPU names. Rust (Onslaught 2013) points its IRQ vector at $dc05: timer A's
    // high byte, $6c, is JMP (ind) and timer B's value, fetched in cycles 1 and 2, its pointer into a table of entries
    // that take away the IRQ's jitter
    let at = cycle ?? this.lastCycle;
    if (a < 0xd400) {
      const r = a & 0x3f;
      // (a read-modify-write reads two cycles before its last: ASL $D019)
      if (cycle == null && RMW.has(this.cpu.lastOp & 0xff)) at -= 2;
      if (r === 0x19) this.lineBegins(at);
      if (this.onVicRead && (r === 0x19 || r === 0x1e || r === 0x1f)) { const v = this.onVicRead(r, this.cycles + at); if (v != null) return v; }
      return this.vic.read(r, at);
    }
    if (this.extraSids.length) { const s = this.extraSids.find(x => x.at === (a & 0xffe0)); if (s) return this.readSid(a & 0x1f, at, s.osc3); }
    if (a < 0xd800) return this.readSid(a & 0x1f, at);
    // (colour RAM has four bits: the bus's other four are the VIC's)
    if (a < 0xdc00) return (this.color[a & 0x3ff] & 0x0f) | (this.openBus(at) & 0xf0);
    if (a < 0xdd00) { this.onCiaRead?.(a); return this.cia1.read(a & 0x0f, at); }
    if (a < 0xde00) {
      // ($dd00 and $dd02, the serial port and its data direction: the drive catches up first)
      if (this.drive && (a & 0x0d) === 0) this.syncDrive(this.cycles + at, true);
      this.onCiaRead?.(a);
      return this.cia2.read(a & 0x0f, at);
    }
    // the expansion port's I/O: the cartridge's logic (a read can choose a bank); with none, nothing answers
    const c = this.cart;
    if (!c) return this.openBus(at);
    const v = c.readIo(a, this.cycles);
    if (c.changed) this.updateMap();
    return v;
  }

  /**
   * What the CPU reads `at` cycles into the instruction where nothing drives the data bus in its half of the cycle:
   * the byte the VIC read in the first half of the same cycle, which the bus still holds (VICE's vicii_read_phi1). So
   * the expansion port's I/O at $DE00-$DFFF reads with no cartridge in the port, and the top four bits of a colour RAM
   * read. A program can tell a cartridge by it: Tarzan (Martech, 1986) reads $DE00-$DFFF twice and takes every byte
   * the same as a cartridge there, and crashes itself. With a VIC drawn along with the run its byte (onOpenBus), else
   * this VIC's (Vic.phi1).
   */
  private openBus(at: number): number {
    return this.onOpenBus ? this.onOpenBus(this.cycles + at) : this.vic.phi1(at, this.vicByte);
  }

  /** a byte as the VIC reads it: 14 bits in its bank, the character ROM at $1000-$1fff of banks 0 and 2 */
  private readonly vicByte = (a14: number): number => {
    const a = a14 & 0x3fff, bank = this.vicBank;
    return !(bank & 1) && (a & 0x3000) === 0x1000 ? this.chargen[a & 0x0fff] : this.ram[(bank << 14) | a];
  };

  private writeIo(a: number, v: number): void {
    this.ioWrites++;
    const nmiWas = this.cia2.irq;
    this.irqWas = this.irqLine; this.irqFlags = this.vic.irq ? this.vic.flags & this.vic.regs[0x1a] : 0;
    this.writeChip(a, v);
    // a write that lets the line go (the flag acknowledged, its enable bit cleared): the 6510 looked at the line in
    // the cycle before the instruction's last, and has seen it low if it went low by then, though it is high after
    // the instruction (advance, irqDue)
    if (this.irqWas && !this.irqLine) this.irqLetGo = this.irqFlags;
    // a write that lets an interrupt through (its enable bit set while its flag is up) pulls the line low in its own
    // cycle, the last of the instruction: the CPU takes it after the next one (measured in VICE: STA $D01A or STA
    // $DC0D/$DD0D with #$81 and the flag up, then NOPs: the return address is the second NOP)
    // (a raster compare that matches from this write on: the VIC finds it in its next cycle)
    if (!this.irqWas && this.irqLine) this.irqSince = this.busCycle + (this.vic.wroteMatch ? 1 : 0);
    this.vic.wroteMatch = false;
    if (!nmiWas && this.cia2.irq) this.nmiEdge(this.busCycle);
  }
  /** (writeIo) the IRQ line was low before the write, and the VIC's flags that held it (0: CIA 1) */
  private irqWas = false;
  private irqFlags = 0;
  /** the running instruction's write let the IRQ line go: the VIC's flags that had held it (0: CIA 1); -1: it did not */
  private irqLetGo = -1;

  /** a raster line that begins in the running instruction up to its cycle `at`, where it reads or writes a register
   *  of the VIC, begins first (Vic.begin): with the IRQ let through, the line goes low in that cycle */
  private lineBegins(at: number): void {
    const was = this.irqLine, c = this.vic.begin(at);
    if (c >= 0 && !was && this.irqLine) this.irqSince = this.cycles + c;
  }

  /**
   * The freeze button of the cartridge in the port (a freezer's: Cart.canFreeze): it pulls the NMI line low, and as
   * the CPU takes that NMI, after the instruction it is in, the cartridge goes into Ultimax mode: the NMI's vector is
   * read from the cartridge's ROM, which has the machine from there, and the cartridge holds the line low until its
   * software lets go. False when nothing happens: no freezer is in the port, it is frozen already, or the NMI line
   * is low as it is (CIA 2 holds it: a program that locks the NMI out), so that there is no edge for the CPU to see.
   */
  freeze(): boolean {
    const c = this.cart;
    if (!c || !c.canFreeze || c.nmi || this.cia2.irq) return false;
    this.freezing = true;
    this.nmiPending = true; this.nmiSince = this.cycles;
    return true;
  }

  /** More SIDs in the C64, each at an address of its own ($d420-$d7e0 or $de00-$dfe0, each $20): what is written there
   *  is theirs, not the first SID's (whose mirrors are there else). In the expansion port's I/O the cartridge gets it as
   *  well, as in VICE: a Magic Desk that has turned itself off is in again after a value below $80. */
  setExtraSids(at: readonly number[]): void {
    this.extraSids = at.map(a => { const regs = new Uint8Array(0x20), osc3 = new Osc3(regs); osc3.at = this.cycles; return { at: a & 0xffe0, regs, osc3 }; });
  }

  private writeChip(a: number, v: number): void {
    if (this.extraSids.length && a >= 0xd400) {
      const i = this.extraSids.findIndex(x => x.at === (a & 0xffe0));
      if (i >= 0) {
        const s = this.extraSids[i], r = a & 0x1f;
        if (r >= 0x07 && r <= 0x12) s.osc3.write(r, v, this.busCycle);
        else s.regs[r] = v;
        this.onSidWrite?.(r, v, this.busCycle, i + 1);
        if (a < 0xde00) return;
      }
    }
    if (a < 0xd400) {
      const at = this.writeCycle(a), r = a & 0x3f;
      if (r === 0x11 || r === 0x12 || r === 0x19 || r === 0x1a) {
        this.lineBegins(at - this.cycles);
        this.irqWas = this.irqLine; this.irqFlags = this.vic.irq ? this.vic.flags & this.vic.regs[0x1a] : 0;
      }
      this.vic.write(r, v, at - this.cycles);
      this.onVicWrite?.(r, v, at, this.cpu.pc);
    }
    else if (a < 0xd800) {
      const r = a & 0x1f;
      // (voice 2's and 3's registers: oscillator 3 runs up to the write's cycle first)
      if (r >= 0x07 && r <= 0x12) this.osc3.write(r, v, this.busCycle);
      else this.sidRegs[r] = v;
      this.onSidWrite?.(r, v, this.busCycle, 0);
    }
    else if (a < 0xdc00) { this.onMemWrite?.(this.busCycle); this.color[a & 0x3ff] = v & 0x0f; }
    else if (a < 0xdd00) {
      this.cia1.write(a & 0x0f, v, this.lastCycle);
      this.timerStart(this.cia1);
      // (the ports: PB4 is the light pen's line)
      if ((a & 0x0c) === 0) this.lightPenLine(this.lastCycle);
    }
    else if (a < 0xde00) {
      const serial = this.drive && (a & 0x0d) === 0;
      // what the C64 does to ATN, CLK and DATA reaches the drive a cycle after the write, as in VICE (maincpu_clk + 1):
      // the drive runs to then first. Fast loaders are timed so to the cycle: Pirate Slayer's reads its first bit pair
      // 16 cycles after it lets DATA go, and Megaparts 2's drive sends a byte's four pairs 16-40 cycles after ATN goes
      // (one cycle off, every tenth byte arrived wrong). (Until the C64's IRQs were taken in the right cycle, a delay on
      // ATN broke Krill's loader and others; see docs/pirateslayer.md)
      if (serial) this.syncDrive(this.busCycle + 1, true);
      this.cia2.write(a & 0x0f, v, this.lastCycle);
      this.timerStart(this.cia2);
      if (serial) this.serialOut();
      if ((a & 0x0d) === 0) this.onVicWrite?.(VIC_BANK_REG, this.vicBank, this.writeCycle(a), this.cpu.pc, ((a & 0x0f) << 8) | v);
    }
    else if (this.cart) {
      // the expansion port's I/O: the cartridge's bank and lines
      const c = this.cart;
      c.writeIo(a, v);
      if (c.changed) this.updateMap();
      // (a register that pulls the NMI line low: the CPU sees the edge, unless CIA 2 holds the line low already)
      if (c.nmiAsk) { c.nmiAsk = false; if (!this.cia2.irq) { this.nmiPending = true; this.nmiSince = this.busCycle; } }
    }
  }

  /** the light pen's line as CIA 1's PB4 has it, `at` cycles into the instruction: the port's own output, a key of
   *  its row pressed in a column port A drives low, and joystick port 1's fire button (VICE's c64cia1.c) */
  private lightPenLine(at: number): void {
    const c = this.cia1, low = (((c.prb | ~c.ddrb) & c.inputB()) & 0x10) === 0;
    if (low !== this.vic.lpLow) this.vic.lightPen(low, at);
  }

  /** the keys or the joysticks were changed from outside (`input`): the light pen's line as they leave it */
  inputChanged(): void { this.lightPenLine(0); }

  /**
   * a timer the write started waits for the rest of this instruction (see Cia.waitA): the write is in its last
   * cycle, and the timer counts from the third cycle after it, as on the 6526 (read right after STA $DC0E, LDA
   * $DC04 gives the latch minus 2), or from the fourth when the write loads it (the latch minus 1)
   */
  private timerStart(cia: Cia): void {
    const wait = CYCLES[this.cpu.lastOp & 0xff];
    if (cia.startedA) { cia.waitA = wait + cia.startedA; cia.startedA = 0; }
    if (cia.startedB) { cia.waitB = wait + cia.startedB; cia.startedB = 0; }
  }

  private readSid(r: number, at: number, osc3 = this.osc3): number {
    switch (r) {
      case 0x19: case 0x1a: return 0xff;
      // (in the cycle the instruction reads it, its last)
      case 0x1b: return osc3.read(this.cycles + at);
      default: return 0;
    }
  }

  // --- time and interrupts ----------------------------------------------------------------------------------------
  /**
   * Before the instruction at PC: the cycles the CPU waits for the VIC. While BA is low (a badline's cycles 11-53, a
   * sprite's fetches and the three cycles before them; Vic.baBits) the 6510 stops at its next read cycle until BA is
   * high again, and its write cycles go on. The instruction's cycles, read or write, are walked against BA (its page
   * crossing and taken branch counted), and the time it waits passes first: its I/O access in its last cycle comes after
   * the VIC's. Fast loaders that read the serial port at counted cycles around badlines depend on it, raster code on
   * sprites taking their cycles, and FLI-like code on a badline its $d011 write makes in the middle of a line (Continuum,
   * Triad 2014: its NMI handler does it every eighth line, 40 cycles each). Measured in VICE (x64sc) with a cycle-exact
   * raster sync, a timer and a read moved one cycle at a time (test/timing.test.ts).
   */
  dmaWait(): void {
    this.lateWait = 0;
    const v = this.vic, c = v.lineCycle, bits = v.baBits(0);
    // (most of the time BA stays high through the instruction, 9 cycles at most)
    if (c < CYCLES_PER_LINE - 9) {
      if (!(bits[0] | bits[1])) return;
      const lo = c < 32 ? bits[0] >>> c : 0, hi = c > 23 ? (c < 32 ? bits[1] << (32 - c) : bits[1] >>> (c - 32)) : 0;
      if (!((lo | hi) & 0x1ff)) return;
    } else if (!(bits[1] >>> (c - 32)) && !(v.baBits(1)[0] & ((1 << (c + 9 - CYCLES_PER_LINE)) - 1))) return;
    const op = this.peekCode(this.cpu.pc), n = this.nextCycles(op);
    // (a taken branch that stays in its page polls the interrupt lines in its second cycle, not in its last)
    const wait = this.baWait(n, WRITE_CYCLES[op], (op & 0x1f) === 0x10 && n === 3 ? 1 : n);
    if (wait) this.advance(wait);
  }

  /** The cycles n cycles of the CPU (bit k of `writes` set: cycle k writes) wait for BA from now on. `poll`: the
   *  cycle of them the interrupt lines are polled in; the cycles waited in the ones after it are kept in lateWait. */
  baWait(n: number, writes: number, poll = n): number {
    const v = this.vic;
    let c = v.lineCycle, ahead = 0, bits = v.baBits(0), wait = 0, late = 0;
    const at = this.baWaitAt;
    for (let k = 0; k < n; k++) {
      if (!(writes >> k & 1)) {
        while ((c < 32 ? bits[0] >>> c : bits[1] >>> (c - 32)) & 1) {
          wait++;
          if (k > poll) late++;
          if (++c === CYCLES_PER_LINE) { c = 0; bits = v.baBits(++ahead); }
        }
      }
      at[k] = wait;
      if (++c === CYCLES_PER_LINE) { c = 0; bits = v.baBits(++ahead); }
    }
    this.lateWait = late;
    return wait;
  }

  /**
   * The cycles a taken branch that stays in its page waited for BA in its last cycle. The 6510 goes on polling the
   * interrupt lines while it waits in an instruction's last cycle, so that an interrupt that comes then is taken
   * after the instruction (irqDue's rule holds with the time the wait took), but such a branch polls in its second
   * cycle only: an interrupt that comes while it is held in its third (by the sprites' fetches at the end of a line,
   * the raster interrupt at the start of the next) is taken an instruction later. As VICE's x64sc has them,
   * instruction by instruction (The Pumpkins' Breadbin of Horror: the logo's sprites over a chain of raster
   * interrupts, where a main loop of LDA and BEQ is held at the end of every line).
   */
  private lateWait = 0;

  /**
   * The cycles the instruction at PC takes (op: its opcode), a page crossing and a taken branch included, as Cpu.step
   * will count them.
   */
  nextCycles(op: number): number {
    const cpu = this.cpu, pc = cpu.pc;
    let n = CYCLES[op];
    if (PAGE_CROSS[op]) {
      const mode = OPCODES[op].mode;
      let base: number, index: number;
      if (mode === 'izy') { const p = this.peekCode((pc + 1) & 0xffff, 1); base = this.peek(p) | (this.peek((p + 1) & 0xff) << 8); index = cpu.y; }
      else { base = this.peekCode((pc + 1) & 0xffff, 1) | (this.peekCode((pc + 2) & 0xffff, 2) << 8); index = mode === 'abx' ? cpu.x : cpu.y; }
      if (((base + index) ^ base) & 0xff00) n++;
    } else if ((op & 0x1f) === 0x10) {
      // BPL BMI BVC BVS BCC BCS BNE BEQ: N, V, C or Z, clear or set
      const flag = op < 0x40 ? cpu.n : op < 0x80 ? cpu.v : op < 0xc0 ? cpu.c : cpu.z, taken = op & 0x20 ? flag !== 0 : flag === 0;
      if (taken) {
        const next = (pc + 2) & 0xffff, to = (next + ((this.peekCode((pc + 1) & 0xffff, 1) ^ 0x80) - 0x80)) & 0xffff;
        n += (to ^ next) & 0xff00 ? 2 : 1;
      }
    }
    return n;
  }

  /**
   * The CPU takes an IRQ (irqDue, the I flag clear): the cycles left of it to pass with advance, the wait for BA and
   * its first five cycles having passed here.
   *
   * An NMI that comes in while the sequence is on its way takes it over: the 6510 chooses the vector after its three
   * pushes, and with the NMI's edge two cycles old or more by then (in the sequence's first four cycles, or before
   * it and too late for the poll) it reads $FFFA. The return address and the flags pushed are the IRQ's, the NMI is
   * taken with that (`hijacked`), and the IRQ, its line still low, waits for the I flag (VICE's DO_IRQBRK; a BRK
   * does the same there, which is not done here). Codeboys & Endians (Booze Design 2025) has an NMI every other
   * raster line whose routine, at $DD04, is a JMP through CIA 2's timer B to code for the cycle it came in: taken
   * as an NMI of its own after the IRQ's seven cycles, it came seven cycles later than any that demo has code for.
   */
  takeIrq(): number {
    const wait = this.baWait(7, INTERRUPT_WRITES);
    this.baWaited = wait;
    if (wait) this.advance(wait);
    this.advance(5);
    this.hijacked = this.nmiPending && this.nmiSince <= this.cycles - 2;
    if (this.hijacked) this.nmiTaken();
    return this.cpu.irq(this.hijacked ? 0xfffa : 0xfffe) - 5;
  }

  /** where the cycles walked last (baWait) waited for BA: for each of them, the cycles waited before it and the ones
   *  before it (the last one's: all of the wait). Valid until the next walk; a wait of none is not walked at all. */
  readonly baWaitAt = new Uint8Array(16);

  /** the IRQ taken last went to the NMI's routine: an NMI came in its first cycles (takeIrq) */
  hijacked = false;
  /** the cycles the interrupt taken last waited for BA before it began (takeIrq, takeNmi) */
  baWaited = 0;

  /** the CPU reads the NMI's vector: the edge is taken, and a cartridge that comes in with an NMI does */
  private nmiTaken(): void {
    this.nmiPending = false;
    // the freeze button's NMI: the cartridge takes the machine as the CPU takes it, before it reads the vector
    if (this.freezing) { this.freezing = false; this.cart?.freeze(this.cycles); this.updateMap(); }
    // (an Expert comes in at any NMI)
    else if (this.cart) { this.cart.nmiTaken(); if (this.cart.changed) this.updateMap(); }
  }

  /** Let the cycles of one instruction pass; returns them plus the cycles badlines stole. */
  advance(n: number): number {
    const was = this.irqLine, nmiWas = this.cia2.irq, t0 = this.cycles;
    const total = n + this.vic.advance(n);
    this.cia1.advance(total);
    this.cia2.advance(total);
    // a pulse from the tape ends: an edge on the FLAG line
    if (this.tape?.motor && this.tape.advance(total)) this.cia1.icr |= 0x10;
    this.cycles += total;
    // the IRQ line went low: in the cycle the raster compare matched or a CIA 1 timer underflowed (the earlier of
    // them), or (the tape) as at the start of the instruction
    if (!was && this.irqLine) {
      const v = this.vic.irq ? this.vic.irqRose : Infinity, c = this.cia1.irq && this.cia1.rose >= 0 ? this.cia1.rose : Infinity;
      this.irqSince = t0 + (Math.min(v, c) < Infinity ? Math.min(v, c) : 0);
    }
    if (!nmiWas && this.cia2.irq) this.nmiEdge(t0 + Math.max(0, this.cia2.rose));
    // CIA 2's line low for some cycles until the instruction's own read of $DD0D let it go: the 6510 has the edge
    else if (!nmiWas && this.cia2.pulse >= 0) this.nmiEdge(t0 + this.cia2.pulse);
    // CIA 1's: the 6510 takes the IRQ when the line was low in the cycle it looked at it, the one before the
    // instruction's last, though the read of $DC0D in the last cycle let it go (irqDue): low from before the
    // instruction (irqSince is that time still), or from an underflow in it, a cycle or more before the read
    // (nor when the instruction's own write let it go: a flag of $D019 acknowledged, a bit of $D01A cleared)
    this.irqSeen = this.irqLetGo >= 0;
    this.irqSeenOf = Math.max(0, this.irqLetGo);
    this.irqLetGo = -1;
    const c1 = this.cia1;
    if (!this.irqLine && c1.letGo >= n - 1) {
      if (c1.heldLow) this.irqSeen = true;
      else if (c1.pulse <= n - 2) { this.irqSeen = true; this.irqSince = t0 + c1.pulse; }
    }
    return total;
  }

  /**
   * Sprites touched: the VIC raises the flags `bits` of $D019 (2: a sprite and the graphics' foreground, 4: two
   * sprites), and with their bits of $D01A the IRQ line is low from cycle `at` on. Told by the VIC that draws the
   * picture (onVicRead), which finds a collision as it draws the pixels of a cycle: the flag is up in the cycle after,
   * as the raster compare's is in the cycle after the line's last (VICE's vicii_cycle: the cycle's pixels, then the
   * flags of the collisions that began in them).
   */
  collided(bits: number, at: number): void {
    const was = this.irqLine;
    this.vic.flags |= bits & 6;
    if (!was && this.irqLine) this.irqSince = at;
  }

  /** the IRQ line was low in the last instruction's cycles and is not now: its read of $DC0D or its write let it go
   *  (Cia.pulse, writeIo), the 6510 having seen it when it was low by the cycle it looked at it (irqDue); and the VIC's
   *  flags that had held it (0: CIA 1) */
  private irqSeen = false;
  private irqSeenOf = 0;
  /** what holds the IRQ line, or held it as the 6510 saw it: the VIC's flags let through (1 the raster compare, 2 and 4
   *  the sprites, 8 the light pen), 0 CIA 1 */
  get irqBy(): number { return this.vic.irq ? this.vic.flags & this.vic.regs[0x1a] & 0x0f : this.cia1.irq ? 0 : this.irqSeenOf & 0x0f; }

  /** the cycle the IRQ line went low (while it is) */
  irqSince = 0;

  get irqLine(): boolean { return this.vic.irq || this.cia1.irq; }

  /**
   * After an instruction: whether the CPU takes an IRQ now (the caller checks the I flag). The 6510 polls the line in
   * the instruction's last cycle, with the level it had a cycle before: an IRQ that comes in the last cycle waits for
   * the next instruction, and a taken branch that stays in its page polls a cycle earlier still (measured in VICE
   * with raster IRQs after a cycle-exact sync: The Wild Bunch's IRQ handler times itself by CIA timer A, and taken a
   * few cycles early it branches past the end of its delay into a JAM). The same holds for a CIA timer's IRQ, counted
   * from the cycle of its underflow (measured in VICE with one-shot timers before chains of NOP, BNE, BIT and INC).
   *
   * A line let go by the instruction's own write is seen all the same when it was low by then: ASL $D019 begun in the
   * first cycle of line 0 acknowledges the raster's IRQ of that line in its fifth cycle, and the 6510 takes it after
   * the ASL (measured in VICE, see Vic.begin; a routine there reads the flag as 0). The Hat (Fairlight and Genesis
   * Project 2026) ends an interrupt so as the next frame's comes: lost, the frame went by with no write to $D011, the
   * border closed in line 251 and, with DEN off, stayed closed over all of its sprites.
   *
   * An NMI due at the same poll goes first: the CPU takes the NMI alone, and the IRQ, its line still low, waits for
   * the I flag to clear again (the NMI handler's RTI). Taken the other way round, the IRQ's seven cycles and then the
   * NMI's, the NMI handler starts seven cycles late: Codeboys & Endians' (Booze Design 2025) NMI vector is $DD04,
   * a JMP through CIA 2's timer B to code for the cycle it came in, which then read a value below any it has code
   * for and jumped into empty memory (seen against VICE's trace from the same snapshot).
   */
  irqDue(): boolean {
    if (this.nmiDue()) return false;
    return (this.irqLine || this.irqSeen) && this.irqSince <= this.cycles - (this.cpu.quickBranch ? 3 : 2) - this.lateWait;
  }

  /** the NMI line (low while true): CIA 2's interrupt output, and a freezer cartridge that holds it */
  get nmiLine(): boolean { return this.cia2.irq || !!this.cart?.nmi; }

  /** the 6510 saw the NMI line go low and has not taken the NMI yet; nmiSince: the cycle it went low */
  private nmiPending = false;
  nmiSince = 0;

  // (CIA 2's line going low is no edge while a cartridge holds the NMI line low already)
  private nmiEdge(at: number): void { if (this.cart?.nmi) return; this.nmiPending = true; this.nmiSince = at; }

  /**
   * After an instruction: whether the CPU takes an NMI now. The 6510 latches the line's edge and takes the NMI as it
   * takes an IRQ: after the instruction that ends two cycles or more after it (three after a taken branch in its
   * page), measured in VICE as for the IRQ. Taken an instruction early, Continuum's (Triad 2014) NMI handler, which
   * jumps through CIA 1's timer B ($dc06, a cycle counter of the raster line) to code for the cycle it came in,
   * reads a value one higher than any it has code for, jumps into data and crashes.
   */
  nmiDue(): boolean {
    // (not straight after an interrupt's sequence or a BRK: those do not poll the lines, and the first instruction
    // of the routine they went to runs before the NMI is taken; as VICE, whose check lets a BRK delay it an opcode)
    const op = this.cpu.lastOp;
    if (op === OP_IRQ || op === OP_NMI || op === 0x00) return false;
    return this.nmiPending && this.nmiSince <= this.cycles - (this.cpu.quickBranch ? 3 : 2) - this.lateWait;
  }

  /** The CPU takes the NMI (nmiDue): its cycles, to pass with advance. */
  takeNmi(): number {
    this.nmiPending = false;
    const wait = this.baWait(7, INTERRUPT_WRITES);
    this.baWaited = wait;
    if (wait) this.advance(wait);
    this.nmiTaken();
    return this.cpu.nmi();
  }

  // --- state ------------------------------------------------------------------------------------------------------
  save(): MachineState {
    const c = this.cpu;
    const copyCia = (s: Cia) => Object.assign(Object.create(Cia.prototype) as Cia, s, { tod: s.tod.slice() });
    return {
      ram: this.ram.slice(), color: this.color.slice(), ddr: this.ddr, port: this.port,
      cpu: { a: c.a, x: c.x, y: c.y, s: c.s, pc: c.pc, p: c.p },
      vic: { regs: this.vic.regs.slice(), line: this.vic.line, lineCycle: this.vic.lineCycle, compare: this.vic.compare, flags: this.vic.flags, sprites: this.vic.spriteState },
      cia: [copyCia(this.cia1), copyCia(this.cia2)],
      cycles: this.cycles,
    };
  }

  restore(s: MachineState): void {
    this.ram.set(s.ram); this.color.set(s.color); this.ddr = s.ddr; this.port = s.port;
    if (this.tape) this.tape.motor = (this.ddr & this.port & 0x20) === 0;
    const c = this.cpu;
    c.a = s.cpu.a; c.x = s.cpu.x; c.y = s.cpu.y; c.s = s.cpu.s; c.pc = s.cpu.pc; c.p = s.cpu.p;
    this.vic.regs.set(s.vic.regs); this.vic.line = s.vic.line; this.vic.lineCycle = s.vic.lineCycle;
    this.vic.compare = s.vic.compare; this.vic.flags = s.vic.flags; this.vic.matched = s.vic.line === s.vic.compare;
    // (saved in the first cycle of line 0, which is compared from its second cycle on: the flag is still to come)
    if (s.vic.line === 0 && s.vic.lineCycle === 0 && s.vic.compare === 0 && !(s.vic.flags & 1)) {
      this.vic.flags |= 1;
      if (this.vic.irq && !this.cia1.irq) this.irqSince = s.cycles + 1;
    }
    this.vic.spriteState = s.vic.sprites ?? { on: 0, before: 0 };
    for (const [mine, saved] of [[this.cia1, s.cia[0]], [this.cia2, s.cia[1]]] as const) {
      const { inputA, inputB } = mine;
      Object.assign(mine, saved, { tod: saved.tod.slice(), inputA, inputB });
    }
    // (the light pen's line as the ports leave it: no trigger, it was low or high before)
    this.vic.setLightPen((((this.cia1.prb | ~this.cia1.ddrb) & this.cia1.inputB()) & 0x10) === 0);
    this.cycles = s.cycles;
    // (the oscillators go on from here; the SID's state is not saved)
    this.osc3.at = s.cycles;
    this.nmiPending = false;
    this.updateMap();
  }
}
