/* The VIC-II of a running C64, cycle by cycle (spec 10.7): what it fetches in each cycle of each raster line, from memory
 * as it is in that cycle, and the eight pixels the beam draws in it, as VICE (x64sc) draws a PAL screen (VIC_SCREEN).
 * A whole C64's run (AsmC64) takes it along with the CPU: before the CPU writes to memory or to a register of the VIC,
 * the VIC has done its own of that cycle, so that a program that changes the screen, a character set, a sprite's
 * pointer or its picture while the beam is on its way down is drawn as the beam found each of them. */
import { VIC_SCREEN, type VicScreen, type VicSpriteShow } from './vicscreen';
import { P1_BITMAP, P1_GFX, P1_IDLE, P1_IDLE_GFX, P1_POINTER, P1_REFRESH, P1_SPRITE, P2_NO_BUS, P2_SCREEN, P2_SPRITE, VIC_SEEN, VIC_WORDS, vicFirst, vicSecond, type CycleLog } from './vic-cycles';
import { GFX_BAD, GFX_BORDER, GFX_CELL, GFX_CHANGED, GFX_DISPLAY, GFX_MASKS, GFX_REG, GFX_SEEN, GFX_SPRITES, GFX_WORDS } from './vic-line-gfx';

/** A write to the VIC during a frame: register `reg` ($00-$3f), or its bank (`reg` VIC_BANK, `value` 0-3), made in
 *  cycle `at` of the frame (raster line × 63 + the line's cycle, 0-62, as Sindri counts them) */
export interface VicWrite {
  at: number; reg: number; value: number;
  /** the CPU's PC after the write (the next instruction's) */
  pc?: number;
  /** (AsmC64's marks of the writes, vicWrites) the instruction that wrote it: its address as the listing has it, and
   *  its bytes (three, the first lowest) */
  ins?: number; code?: number;
  /** a write the picture does not take ($d012, $d019, $d01a): kept for the marks only, left out of vicFrame */
  markOnly?: boolean;
  /** (the bank) what the CPU wrote to CIA 2: the register, 0 ($dd00) or 2 ($dd02), in bits 8-11, the byte in 0-7 */
  port?: number;
}
/** VicWrite's `reg` for the VIC's bank (CIA 2's port A), and the bank's place in a frame's registers (vicFrame) */
export const VIC_BANK = 0x40;

/** What the VIC is in at the end of a frame, which the next starts with (vicFrame's `carry`): its border flip-flops (a
 *  border opened stays open over the top of the next frame), display or idle state, RC, its line buffer, the byte at
 *  the CPU's PC after the last write, and its sprites (those on over the frame's end). */
export interface VicCarry {
  vborder: boolean; mainBorder: boolean; display: boolean; rc: number; vmlCode: Uint8Array; vmlColor: Uint8Array; pcByte: number;
  sprites?: VicSpriteCarry;
  /** (a VIC taken up in the middle of a frame, from a snapshot) VC, VCBASE and VMLI, and whether the frame has bad
   *  lines (DEN was set on line $30) */
  vc?: number; vcbase?: number; vmli?: number; den?: boolean;
}
/** the sprites' part of VicCarry: the DMA and display bits, the Y expansion flip-flops, each sprite's MC and MCBASE,
 *  its pointer and the three bytes fetched last */
export interface VicSpriteCarry { dma: number; display: number; exp: number; mc: Uint8Array; mcBase: Uint8Array; ptr: Uint8Array; data: Int32Array }

/** the memory the VIC reads: the C64's RAM (64 KB), the colour RAM (1000 nybbles), the character ROM (4 KB, at
 *  $1000-$1fff of banks 0 and 2; null: zeros) */
export interface VicMemory { ram: Uint8Array; color: ArrayLike<number>; chars: Uint8Array | null }

/** A look at what the VIC reads for parts of the picture (the screen watch, screen-watch.ts): on the raster lines it
 *  marks, each graphics byte read in display state is told as it is read. */
export interface VicProbe {
  /** by raster line (0-311): something of it is asked about */
  readonly lines: Uint8Array;
  /** The graphics byte read on raster line `line` for the eight pixels from the picture's `x` on (VIC_SCREEN; as
   *  XSCROLL is then): `at` is its address in the 64 KB (-1: the character ROM's), `cell` the address the screen's byte
   *  of its character was read from and `colour` that character's place in colour RAM (0-999; both -1: the bytes were
   *  not read from memory, the CPU still had the bus), `bitmap` whether it is a byte of a bitmap (else a row of a
   *  character's picture). */
  read(line: number, x: number, at: number, cell: number, colour: number, bitmap: boolean): void;
}

/** a PAL frame: raster lines and cycles a line */
const LINES = 312, CYCLES = 63, FRAME = LINES * CYCLES;
/** the first of each sprite's two fetch cycles (its pointer and first byte; the other two bytes in the next) */
const SPRITE_CYCLE = [57, 59, 61, 0, 2, 4, 6, 8];
/** by cycle: the sprite whose first fetch cycle it is, and the one whose second (-1: none) */
const FIRST_OF = new Int8Array(CYCLES).fill(-1), SECOND_OF = new Int8Array(CYCLES).fill(-1);
SPRITE_CYCLE.forEach((c, n) => { FIRST_OF[c] = n; SECOND_OF[c + 1] = n; });
/** the pixel of a cycle (0-7) that $D01B, $D01C and $D01D written in it count from */
const SPRITE_BITS_AT = 6;

/**
 * The VIC-II's sequencer and its picture, a cycle at a time.
 *
 * Each cycle has two parts. The first is the VIC's own (its fetches, in the cycle's first half, and what its counters
 * do): bad line or not with $D011 as it is, the video counter VC loaded from VCBASE and VMLI cleared in cycle 13, RC
 * cleared there on a bad line; on a bad line (DEN set in some cycle of line $30, lines $30-$f7, YSCROLL equal to the
 * line's low bits) the VIC is in display state at once and reads the screen's 40 bytes and their colours into its line
 * buffer in cycles 14-53, the first three cycles after BA went low reading $ff (the CPU still has the bus; the colour
 * is the low bits of the byte at the CPU's PC, as VICE has it); the 40 graphics fetches in cycles 15-54, in display state
 * the buffer's character (the bitmap: VC) at RC, in idle state $3fff ($39ff with ECM); in cycle 57 RC 7 makes it idle
 * and VCBASE takes VC, else RC is counted. A line that is no bad line reads no screen and the buffer keeps what it had:
 * FLD, line crunch, FLI and a line buffer shown under charsets switched every eighth line come out as in VICE.
 *
 * The sprites as the 6569 runs them: in cycles 54 and 55 a sprite that is enabled and has its Y on the line gets its
 * DMA on (MCBASE 0), in cycle 55 the Y expansion flip-flop is turned over for the expanded ones, in cycle 57 MC takes
 * MCBASE and a sprite with DMA whose Y is the line is displayed (one without DMA no more); each sprite's pointer is
 * read in its own cycle of every line (sprite 0's 57, 1's 59, 2's 61, 3's 0 of the next line ... 7's 8) and with DMA
 * its three bytes there and in the next cycle, at MC; in cycle 15 MCBASE takes MC where the flip-flop is set, and 63
 * ends the DMA. So a sprite is drawn from the pointer, the bytes and the position the VIC had as the beam was there:
 * sprites used again lower down (a multiplexer), stretched with $D017, or put in an opened border.
 *
 * The second part is the cycle's eight pixels (x = 8 × cycle − 104), drawn after the CPU's write of the cycle: a colour
 * written in a cycle shows from its first pixel, which is light grey where that register's colour is drawn (as VICE
 * draws a 8565's); ECM, BMM and XSCROLL from the next cycle; MCM off from the cycle's fifth pixel, on from its seventh.
 * The graphics go through a shift register loaded where the pixel's number in the cycle is XSCROLL, with the byte
 * fetched the cycle before; each sprite through its own, started where the beam's X is the sprite's, a pixel shifted
 * out every pixel (every second X-expanded), two bits at a time in multicolour. A sprite's X ($D000-$D010) written in
 * a cycle counts from the next cycle's pixels, its priority, multicolour and X expansion ($D01B-$D01D) from the
 * seventh pixel of the write's own (measured in VICE, fixtures/vic-frames/spriteregs.asm). The border's flip-flops: the vertical
 * one set on the bottom line and cleared on the top one with DEN (at the left edge and in cycle 62), the main one
 * cleared at the left edge when the vertical is clear and set at the right one, with RSEL and CSEL as they are then
 * (borders opened that way stay open); the border covers the sprites.
 *
 * The sprites' collisions come of the pixels: at each pixel the sprites that have one there touch each other where
 * they are two or more (`spriteSprite`, $D01E) and the graphics where its pixel is foreground (`spriteGraphics`,
 * $D01F), on every line, under the side borders too; in the top and bottom border and with the screen off there are no
 * graphics to touch. A read (readCollisions) gets the collisions of the cycles before its own and clears the register
 * after its own cycle's pixels; a collision that began is told once for its flag of $D019 (collided). All as VICE has
 * them, measured with fixtures/vic-frames/collisions.asm.
 *
 * `pixels` is the picture as a screen has it: this frame down to the beam, the frame before below it. `frame` is the
 * last frame drawn whole. Where the sprites were drawn is kept the same way: `showing` this frame's so far, `shown` the
 * last frame's (VicSpriteShow: a box each time a sprite's DMA starts, as wide and as high as the rows it drew).
 */
export class VicBeam {
  /** the registers ($00-$3f) and the bank (at VIC_BANK) as the VIC has them now */
  readonly regs = new Uint8Array(VIC_BANK + 1);
  /** the picture being drawn: a C64 colour a pixel (VIC_SCREEN) */
  pixels = new Uint8Array(VIC_SCREEN.width * VIC_SCREEN.height);
  /** the last frame drawn whole (null: none yet), and how many were */
  frame: Uint8Array | null = null;
  frames = 0;
  /** where the beam is: the cycle (counted as the C64's) whose first part comes next, or (`half`) is done */
  private clock: number;
  line: number;
  cycle: number;
  private half = false;
  // the sequencer
  private vcbase = 0;
  private vc = 0;
  private rc = 0;
  private vmli = 0;
  private display = false;
  private den = false;
  private vborder = true;
  private mainBorder = true;
  private baFrom = -1;
  private vmlCode = new Uint8Array(40);
  private vmlColor = new Uint8Array(40);
  /** where each of the line buffer's characters was read from: its place in colour RAM (the video counter) in the high
   *  half, the screen byte's address in the 64 KB in the low (-1: not read from memory); and who is told what is read
   *  for parts of the picture (null: nobody) */
  private vmlAt = new Int32Array(40).fill(-1);
  probe: VicProbe | null = null;
  /** who is told what it does in each cycle (vic-cycles.ts: the cycles of a frame; null: nobody) */
  cycles: CycleLog | null = null;
  private pcByte = 0xff;
  /** (for the cycles' numbers) the cycle being done is a bad line's */
  private cBad = false;
  // the graphics on their way to the pixels: fetched in this cycle (0) and the one before (1), and the shift register
  // with its character's screen byte and colour, the pixel it is at since it was loaded, the pair of bits taken last
  private g0 = 0; private code0 = 0; private col0 = 0;
  private g1 = 0; private code1 = 0; private col1 = 0;
  private gbuf = 0; private gcode = 0; private gcol = 0; private gphase = 0; private gpair = 0;
  /** $d011 and $d016 as they were before the cycle's write, and the colour registers written in it (a bit each) */
  private d011b = 0;
  private d016b = 0;
  private grey = 0;
  // the sprites (a bit each): DMA on, displayed, waiting for their X on the line, shifting out; the Y expansion
  // flip-flops, and each one's X expansion and multicolour flip-flops
  private sDma = 0;
  private sDisplay = 0;
  private sPending = 0;
  private sActive = 0;
  private sExp = 0xff;
  private sXFlop = 0;
  private sMcFlop = 0;
  private sMc = new Uint8Array(8);
  private sMcBase = new Uint8Array(8);
  private sPtr = new Uint8Array(8);
  /** the three bytes fetched for each sprite, its shift register, and the pixel (two bits) it shows */
  private sData = new Int32Array(8);
  private sReg = new Int32Array(8);
  private sPix = new Uint8Array(8);
  /** each one's X as the pixels have it: the registers' of the cycle before (xNew: one of them is written since) */
  private sX = new Int32Array(8);
  private xNew = true;
  /** $d01b, $d01c and $d01d as the pixels have them: a write counts from its cycle's seventh pixel (bitsNew: written) */
  private sPri = 0;
  private sMulti = 0;
  private sWide = 0;
  private bitsNew = false;
  /** where the sprites were drawn: this frame's so far, and the last frame drawn whole's */
  showing: VicSpriteShow[] = [];
  shown: VicSpriteShow[] = [];
  /** each sprite's DMA starts counted (a box ends where its DMA starts anew), and its box being drawn: its place in
   *  `showing` (-1 none), the count it was started at, and whether a row of it had pixels (1) */
  private sDmaRun = new Int32Array(8);
  private sShow = new Int16Array(8).fill(-1);
  private sShowRun = new Int32Array(8);
  private sShowInk = new Uint8Array(8);
  /** the sprites that have touched (a bit each) since the register was last read: each other ($D01E), and the
   *  graphics' foreground ($D01F) */
  spriteSprite = 0;
  spriteGraphics = 0;
  /** the collision register read in this cycle ($1e, $1f; 0: none): cleared once the cycle's pixels are drawn */
  private clear = 0;
  /** collisions that began (the register was 0) and are not taken yet (collided): their flags of $D019 (2: with the
   *  graphics, 4: two sprites), and the cycle (counted as the C64's) whose pixels each began in */
  private began = 0;
  private beganGraphics = 0;
  private beganSprites = 0;
  /** the vertical border as the graphics have it (VICE's vborder and set_vborder): while it is set the graphics
   *  fetched are no pixels, so no sprite touches them in the top and bottom border */
  private gBorder = true;
  private gSet = true;
  /** the byte the VIC read in the first half of the cycle being drawn (VICE's last_read_phi1): what the CPU reads
   *  where nothing drives the bus in its half (openBus) */
  private phi1 = 0xff;
  /** what it showed on each raster line (vic-line-gfx.ts: GFX_WORDS numbers a line, lineGfxOf reads them): this
   *  frame's so far, and the last frame drawn whole's */
  private gNow = new Int32Array(LINES * GFX_WORDS);
  private gLast = new Int32Array(LINES * GFX_WORDS);

  /**
   * `mem`: the memory it reads (as it is when it reads); `regs`: its registers ($00-$3f) and bank (at VIC_BANK) now;
   * `at`: where the beam is, and the C64's cycle count there; `carry`: what it was in as the frame before ended (at
   * the start of a frame) or is in now (a snapshot's), else it is taken to be as the registers have it.
   */
  constructor(private readonly mem: VicMemory, regs: ArrayLike<number>, at: { clock: number; line: number; cycle: number }, carry: VicCarry | null = null) {
    for (let i = 0; i <= VIC_BANK; i++) this.regs[i] = regs[i] ?? 0;
    this.regs[VIC_BANK] &= 3;
    this.sPri = this.regs[0x1b]; this.sMulti = this.regs[0x1c]; this.sWide = this.regs[0x1d];
    this.takeX();
    this.clock = at.clock; this.line = at.line; this.cycle = at.cycle;
    if (carry) {
      this.vborder = carry.vborder; this.mainBorder = carry.mainBorder; this.display = carry.display; this.rc = carry.rc;
      this.vmlCode.set(carry.vmlCode); this.vmlColor.set(carry.vmlColor); this.pcByte = carry.pcByte;
      const s = carry.sprites;
      if (s) { this.sDma = s.dma; this.sDisplay = this.sPending = s.display; this.sExp = s.exp; this.sMc.set(s.mc); this.sMcBase.set(s.mcBase); this.sPtr.set(s.ptr); this.sData.set(s.data); }
      // (what it showed last, for the side border opened up to the next line's first column)
      if (carry.display) { this.code0 = this.code1 = this.gcode = this.vmlCode[39]; this.col0 = this.col1 = this.gcol = this.vmlColor[39]; }
      if (carry.vc != null) this.vc = carry.vc;
      if (carry.vcbase != null) this.vcbase = carry.vcbase;
      if (carry.vmli != null) this.vmli = carry.vmli;
      if (carry.den != null) this.den = carry.den;
    } else if (at.line || at.cycle) {
      // in the middle of a frame: the frame's DEN and the vertical border as the registers say
      const d011 = this.regs[0x11], on = (d011 & 0x10) !== 0, rsel = (d011 & 8) !== 0;
      this.den = on && at.line >= 0x30;
      this.vborder = !(on && at.line >= (rsel ? 51 : 55) && at.line < (rsel ? 251 : 247));
    }
    this.gBorder = this.gSet = this.vborder;
  }

  /** what the next frame starts with (at the end of a frame) */
  carry(): VicCarry {
    return {
      vborder: this.vborder, mainBorder: this.mainBorder, display: this.display, rc: this.rc, vmlCode: this.vmlCode.slice(), vmlColor: this.vmlColor.slice(), pcByte: this.pcByte,
      sprites: { dma: this.sDma, display: this.sDisplay, exp: this.sExp, mc: this.sMc.slice(), mcBase: this.sMcBase.slice(), ptr: this.sPtr.slice(), data: this.sData.slice() },
    };
  }

  /** what it is in now, in the middle of a frame (a snapshot's file: vsf-mimir.ts), as a VIC taken up from a snapshot
   *  is given it: carry() with VC, VCBASE, VMLI and whether the frame has bad lines */
  now(): VicCarry { return { ...this.carry(), vc: this.vc, vcbase: this.vcbase, vmli: this.vmli, den: this.den }; }

  /** a VIC of its own in the same state, reading the same memory (to draw on from here without the run) */
  clone(): VicBeam {
    const b = Object.create(VicBeam.prototype) as Record<string, unknown>, me = this as unknown as Record<string, unknown>;
    for (const k of Object.keys(me)) {
      const v = me[k];
      b[k] = k !== 'frame' && ArrayBuffer.isView(v) ? (v as Uint8Array).slice() : v;
    }
    // (the boxes being drawn grow as the beam goes on: its own; the last frame's are done and kept as they are)
    b.showing = this.showing.map(s => ({ ...s }));
    // (what a picture drawn ahead reads is not what the run's VIC read)
    b.probe = null;
    // (nor are a picture drawn ahead's cycles the run's)
    b.cycles = null;
    return b as unknown as VicBeam;
  }

  /** What it showed on each raster line (lineGfxOf reads a line of it): of the last frame drawn whole (`last`), or of
   *  this one so far (the lines the beam has not got to: none). Its own: not to be written to. */
  gfx(last: boolean): Int32Array { return last ? this.gLast : this.gNow; }

  /** the cycle (counted as the C64's) the frame being drawn started in */
  get frameStart(): number { return this.clock - (this.line * CYCLES + this.cycle); }

  /** All of the cycles before cycle `clock` done: their fetches and their pixels. */
  run(clock: number): void {
    while (this.clock < clock) {
      if (!this.half) this.fetch();
      this.draw();
      this.next();
    }
  }

  /** On to the end of the frame being drawn; its picture. */
  finish(): Uint8Array {
    const n = this.frames;
    while (this.frames === n) { if (!this.half) this.fetch(); this.draw(); this.next(); }
    return this.frame!;
  }

  /** The CPU is about to write to memory in cycle `clock`: the VIC's own of that cycle (and all before it) first. */
  touch(clock: number): void {
    if (clock < this.clock) return;
    this.run(clock);
    if (!this.half) { this.fetch(); this.half = true; }
  }

  /** The CPU writes `value` to register `reg` ($00-$3f, or VIC_BANK: the bank) in cycle `clock`; `pcByte`: the byte at
   *  its PC after the write. The fetches of that cycle came first, its pixels come after. */
  write(clock: number, reg: number, value: number, pcByte?: number): void {
    this.touch(clock);
    const r = this.regs;
    if (pcByte != null) this.pcByte = pcByte;
    // (the mode, the memory or the bank changed after the line's first graphics fetch, while it has more: told with
    // the line's graphics, the first time in the line)
    const c = this.cycle;
    if (c >= 15 && c <= 53) {
      const k = reg === 0x11 ? 0 : reg === 0x16 ? 1 : reg === 0x18 ? 2 : reg === VIC_BANK ? 3 : -1;
      if (k >= 0 && (value ^ r[reg]) & GFX_MASKS[k as 0 | 1 | 2 | 3]) {
        const g = this.gNow, o = this.line * GFX_WORDS + 1;
        if (!((g[o] >> GFX_CHANGED) & 63)) g[o] |= (c << GFX_CHANGED) | (k << GFX_REG);
      }
    }
    if (reg === VIC_BANK) { r[VIC_BANK] = value & 3; return; }
    if (reg >= 0x20 && reg <= 0x2e) this.grey |= 1 << (reg - 0x20);
    else if (reg <= 0x10) this.xNew = true;
    else if (reg >= 0x1b && reg <= 0x1d) this.bitsNew = true;
    else if (reg === 0x17) {
      // Y expansion taken off: the flip-flop is set; in cycle 14 with the flip-flop clear, MC is made of it and
      // MCBASE (the sprite crunch, as VICE has it)
      for (let n = 0; n < 8; n++) {
        const m = 1 << n;
        if (value & m || this.sExp & m) continue;
        if (this.cycle === 14) { const mc = this.sMc[n], base = this.sMcBase[n]; this.sMc[n] = (0x2a & base & mc) | (0x15 & (base | mc)); }
        this.sExp |= m;
      }
    }
    r[reg & 0x3f] = value;
  }

  /**
   * What the CPU reads in cycle `clock` where nothing drives the data bus in its half of the cycle (the expansion
   * port's I/O at $DE00-$DFFF with no cartridge, the top four bits of colour RAM): the byte the VIC read in the first
   * half of the same cycle, VICE's vicii_read_phi1. In each cycle the VIC reads one: in cycles 15-54 the graphics' byte
   * (in idle state $3fff, $39ff with ECM), in a sprite's first cycle its pointer and in its second the middle one of
   * its three bytes ($3fff with its DMA off), in cycles 10-14 the DRAM's refresh at $3f00 + a counter that goes down
   * by one each time from $ff at the frame's start (five a line, eight bits), $3fff in cycles 55 and 56. Measured in
   * VICE 3.10 (x64sc -default) with fixtures/vic-frames/openbus.asm: the read in each cycle of lines in the borders, in
   * display state in text, ECM and bitmap, with sprites taking the CPU's cycles, and of colour RAM. Tarzan (Martech,
   * 1986) reads $DE00 and $DF00 twice over and crashes itself where every byte read is the same: a cartridge there.
   */
  openBus(clock: number): number {
    this.touch(clock);
    return this.phi1;
  }

  /**
   * The CPU reads a collision register (`reg` $1e: the sprites that touched each other, $1f: those that touched the
   * graphics' foreground) in cycle `clock`: the collisions in the pixels of the cycles before it, since the register
   * was last read. The read clears it once the pixels of its own cycle are drawn, so a collision in those is lost
   * (VICE's vicii_cycle: the cycle's pixels, then the clear).
   */
  readCollisions(clock: number, reg: number): number {
    this.run(clock);
    this.clear = reg;
    return reg === 0x1e ? this.spriteSprite : this.spriteGraphics;
  }

  /**
   * The collisions that began in the cycles drawn so far and were not told of yet: `take(flag, at)` is called for
   * each kind, `flag` its bit of $D019 (2: a sprite and the graphics, 4: two sprites), `at` the cycle the VIC raises
   * it in, the one after the pixels it began in. A collision begins when its register is 0: one that goes on begins
   * anew in the cycle after a read.
   */
  collided(take: (flag: number, at: number) => void): void {
    const b = this.began;
    if (!b) return;
    this.began = 0;
    if (b & 2) take(2, this.beganGraphics + 1);
    if (b & 4) take(4, this.beganSprites + 1);
  }

  private next(): void {
    this.half = false;
    this.clock++;
    if (++this.cycle < CYCLES) return;
    this.cycle = 0;
    if (++this.line < LINES) return;
    this.line = 0;
    this.frame = this.pixels.slice();
    this.frames++;
    this.cycles?.vicFrame();
    this.shown = this.showing; this.showing = [];
    this.sShow.fill(-1);
    const g = this.gLast;
    this.gLast = this.gNow; this.gNow = g; g.fill(0);
  }

  /** Sprite `n` is started on line `L` at the picture's pixel `x` (its row's first), `ink` whether the row has a pixel
   *  set (its three bytes are not all 0): its box grows to take the row in, or a new one is started where its DMA
   *  started anew since the box was begun. A row with no pixel draws nothing, so it makes the box higher but not
   *  wider: the box is as wide as the rows that drew something, from where the first of them was drawn (and as the
   *  sprite's first row while none has). Sit Tibi Terra Levis' last part writes $D010 as 0 on a few lines in the
   *  middle of each row of its text's sprites, where their rows are empty, and sets it again: sprites 5-7, at X $111,
   *  $129 and $141, are started 256 pixels to the left there, and their boxes were 280 pixels wide. */
  private shownAt(n: number, L: number, x: number, ink: boolean): void {
    const r = this.regs, m = 1 << n, w = r[0x1d] & m ? 48 : 24, y = L - VIC_SCREEN.firstLine, i = this.sShow[n];
    if (i >= 0 && this.sShowRun[n] === this.sDmaRun[n]) {
      const o = this.showing[i];
      o.h = Math.max(o.h, y - o.y + 1);
      if (!ink) return;
      // (the first row with pixels puts the box where it is drawn, with its X and width; the rows after it widen it)
      if (!this.sShowInk[n]) { this.sShowInk[n] = 1; o.x = x; o.w = w; o.sx = this.sX[n]; o.wide = w === 48; return; }
      const right = Math.max(o.x + o.w, x + w);
      o.x = Math.min(o.x, x); o.w = right - o.x;
      return;
    }
    this.sShow[n] = this.showing.length; this.sShowRun[n] = this.sDmaRun[n]; this.sShowInk[n] = ink ? 1 : 0;
    const ptr = this.sPtr[n];
    this.showing.push({
      n, x, y, w, h: 1, sx: this.sX[n], sy: r[1 + 2 * n], ptr, addr: (r[VIC_BANK] << 14) | (ptr << 6),
      color: r[0x27 + n] & 15, mc: (r[0x1c] & m) !== 0, wide: w === 48, tall: (r[0x17] & m) !== 0, behind: (r[0x1b] & m) !== 0,
    });
  }

  /** a byte as the VIC reads it now: 14 bits in its bank, the character ROM at $1000-$1fff of banks 0 and 2 */
  private vr(a14: number): number {
    const a = a14 & 0x3fff, bank = this.regs[VIC_BANK];
    if (!(bank & 1) && (a & 0x3000) === 0x1000) { const ch = this.mem.chars; return ch ? ch[a & 0x0fff] : 0; }
    return this.mem.ram[(bank << 14) | a];
  }

  /** the first part of the cycle: the VIC's fetches and counters, with the registers as they are before the CPU's
   *  write of the cycle */
  private fetch(): void {
    const r = this.regs, s = this.cycle, L = this.line;
    // (the mode a graphics byte is fetched in is $D011's of a cycle before, VICE's reg11_delay: ECM and BMM written in
    // a cycle count from the fetch after the next)
    const d011 = r[0x11], gmode = this.d011b;
    this.d011b = d011; this.d016b = r[0x16];
    // (for the cycles' numbers: what is read in the cycle's first half and where, and in its second)
    const cy = this.cycles;
    let k1 = P1_IDLE, a1 = 0x3fff, k2 = 0, a2 = 0, b2 = 0, col2 = 0;
    if (s === 0) { this.baFrom = -1; if (L === 0) this.vcbase = 0; }
    if (L === 0x30 && (s === 0 || !this.den)) this.den = (d011 & 0x10) !== 0;
    const bad = this.den && L >= 0x30 && L <= 0xf7 && (L & 7) === (d011 & 7);
    if (s >= 11 && s <= 53) { if (bad) { if (this.baFrom < 0) this.baFrom = s; } else this.baFrom = -1; }
    if (s === 13) { this.vc = this.vcbase; this.vmli = 0; if (bad) this.rc = 0; }
    // the graphics fetch (the first half of the cycle), into the pipe the pixels take them from a cycle later
    this.g1 = this.g0; this.code1 = this.code0; this.col1 = this.col0;
    // (past the 40 columns there are no pixels, but the last character's code and colour stay: with the side border opened
    // a hires bitmap shows its low nibble there, and an ECM screen the background it picks, up to the next line's first
    // column: measured in VICE, asm-border.integration.test.ts)
    this.g0 = 0;
    // (the line's graphics as its first fetch has them: the registers, display state, VC and RC; where its line
    // buffer was read from, the border and the sprites are added later in the line)
    if (s === 15) {
      const g = this.gNow, o = L * GFX_WORDS;
      g[o] = (d011 & ~0x60) | (gmode & 0x60) | (r[0x16] << 8) | (r[0x18] << 16) | (r[VIC_BANK] << 24) | (this.display ? GFX_DISPLAY : 0) | (bad ? GFX_BAD : 0) | GFX_SEEN;
      g[o + 1] |= this.vc | (this.rc << 10);
    }
    if (s >= 15 && s <= 54) {
      const ecm = (gmode & 0x40) !== 0;
      if (this.display) {
        const code = this.vmlCode[this.vmli];
        this.code0 = code; this.col0 = this.vmlColor[this.vmli];
        const ga = gmode & 0x20 ? ((r[0x18] & 8) << 10) | (this.vc << 3) | this.rc : ((r[0x18] & 0x0e) << 10) | ((ecm ? code & 0x3f : code) << 3) | this.rc;
        this.g0 = this.vr(ga);
        k1 = gmode & 0x20 ? P1_GFX | P1_BITMAP : P1_GFX; a1 = ga;
        // (the screen watch: the byte's address, and its character's, for the pixels it is drawn in a cycle later)
        const pr = this.probe;
        if (pr && pr.lines[L]) {
          const bank = r[VIC_BANK], a14 = ga & 0x3fff, from = this.vmli < 40 ? this.vmlAt[this.vmli] : -1;
          pr.read(L, 8 * s - 88 + (r[0x16] & 7), !(bank & 1) && (a14 & 0x3000) === 0x1000 ? -1 : (bank << 14) | a14, from >= 0 ? from & 0xffff : -1, from >= 0 ? from >> 16 : -1, (gmode & 0x20) !== 0);
        }
        this.vc = (this.vc + 1) & 0x3ff; this.vmli = (this.vmli + 1) & 0x3f;
      } else { this.code0 = 0; this.col0 = 0; a1 = ecm ? 0x39ff : 0x3fff; k1 = P1_IDLE_GFX; this.g0 = this.vr(a1); }
      this.phi1 = this.g0;
    } else if (s >= 10 && s <= 14) { a1 = 0x3f00 | ((0xff - 5 * L - (s - 10)) & 0xff); k1 = P1_REFRESH; this.phi1 = this.vr(a1); }
    else if (s === 55 || s === 56) this.phi1 = this.vr(0x3fff);
    // The vertical border as the graphics have it (VICE's check_hborder, draw_graphics8 and the checks of each cycle,
    // in its order): at the left edge it takes what the bottom line set; the byte fetched is no pixels while it is
    // set; then the top line with DEN clears it at once, in any cycle, the bottom line sets it for the next left edge,
    // and a line's first cycle takes that too. Under the border nothing of it is seen, but a sprite there touches no
    // graphics, and with the side border opened on such a line the background is shown.
    {
      const rsel = (d011 & 8) !== 0, top = rsel ? 51 : 55, bottom = rsel ? 251 : 247;
      if (s === (r[0x16] & 8 ? 16 : 17)) { if (L === bottom) this.gSet = true; this.gBorder = this.gSet; }
      if (this.gBorder) this.g0 = 0;
      if (L === top && d011 & 0x10) this.gBorder = this.gSet = false;
      if (L === bottom) this.gSet = true;
      if (s === 0) this.gBorder = this.gSet;
    }
    // A bad line puts the VIC in display state after the cycle's graphics fetch: a line made a bad line by a write to
    // $D011 in cycle w is one from cycle w+1, and its first fetch in display state, the first that counts VC, is
    // cycle w+2's (VICE's order: the fetch in the cycle's first half, the bad line's check in its second). A screen
    // moved sideways by a bad line made in the middle of the line (VSP) depends on it: with the fetch of cycle w+1
    // counted too, the picture stood a character to the left of where it is.
    if (bad) this.display = true;
    // the screen's byte and colour (the second half), on a bad line: $ff until BA has been low three cycles
    if (s >= 14 && s <= 53 && bad && this.vmli < 40) {
      if (s - this.baFrom >= 3) {
        const ca = ((r[0x18] & 0xf0) << 6) | this.vc;
        this.vmlCode[this.vmli] = this.vr(ca); this.vmlColor[this.vmli] = this.mem.color[this.vc] & 15;
        this.vmlAt[this.vmli] = (this.vc << 16) | (r[VIC_BANK] << 14) | ca;
        k2 = P2_SCREEN; a2 = ca;
      } else { this.vmlCode[this.vmli] = 0xff; this.vmlColor[this.vmli] = this.pcByte & 15; this.vmlAt[this.vmli] = -1; k2 = P2_NO_BUS; }
      b2 = this.vmlCode[this.vmli]; col2 = this.vmlColor[this.vmli];
    }
    // (where the line buffer the line was drawn from was read, once a bad line in it has read all it reads: its last
    // character's place, which the last bad line read also where its first ones were not read, FLI's)
    if (s === 54) { const g = this.gNow, o = L * GFX_WORDS; g[o + 2] = this.vmlAt[39]; g[o] |= GFX_CELL; }
    if (s === 57) {
      if (this.rc === 7) { this.vcbase = this.vc; this.display = false; }
      if (bad) this.display = true;
      if (this.display) this.rc = (this.rc + 1) & 7;
    }
    // the sprites
    if (s === 15) {
      if (this.sDma) for (let n = 0; n < 8; n++) {
        const m = 1 << n;
        if (!(this.sExp & m)) continue;
        this.sMcBase[n] = this.sMc[n];
        if (this.sMcBase[n] === 63) this.sDma &= ~m;
      }
    } else if (s === 54 || s === 55) {
      const on = r[0x15] & ~this.sDma;
      if (on) for (let n = 0; n < 8; n++) {
        const m = 1 << n;
        if (on & m && r[1 + 2 * n] === (L & 0xff)) { this.sDma |= m; this.sMcBase[n] = 0; this.sExp |= m; this.sDmaRun[n]++; }
      }
      if (s === 55) this.sExp ^= this.sDma & r[0x17];
    } else if (s === 57) {
      const en = r[0x15], was = this.sDisplay;
      for (let n = 0; n < 8; n++) {
        const m = 1 << n;
        this.sMc[n] = this.sMcBase[n];
        if (this.sDma & m) { if (en & m && r[1 + 2 * n] === (L & 0xff)) this.sDisplay |= m; }
        else this.sDisplay &= ~m;
      }
      // (a sprite waits for its X from where its bytes are fetched, below; one shown from this line on waits from
      // here, and one shown no more does not wait)
      this.sPending = (this.sPending | (this.sDisplay & ~was)) & this.sDisplay;
    }
    const first = FIRST_OF[s];
    if (first >= 0) {
      a1 = ((r[0x18] & 0xf0) << 6) | 0x3f8 | first; k1 = P1_POINTER;
      const p = this.phi1 = this.vr(a1);
      this.sPtr[first] = p;
      if (this.sDma >> first & 1) {
        const mc = this.sMc[first];
        k2 = P2_SPRITE; a2 = (p << 6) | mc; b2 = this.vr(a2);
        this.sData[first] = (this.sData[first] & 0x00ffff) | (b2 << 16);
        this.sMc[first] = (mc + 1) & 63;
      }
    } else {
      const n = SECOND_OF[s];
      // (the middle byte in the first half of the cycle: phi1; with its DMA off the VIC reads $3fff there)
      if (n >= 0 && !(this.sDma >> n & 1)) this.phi1 = this.vr(0x3fff);
      else if (n >= 0) {
        const p = this.sPtr[n], mc = this.sMc[n], mid = this.phi1 = this.vr((p << 6) | mc);
        k1 = P1_SPRITE; a1 = (p << 6) | mc; k2 = P2_SPRITE; a2 = (p << 6) | ((mc + 1) & 63); b2 = this.vr(a2);
        this.sData[n] = (this.sData[n] & 0xff0000) | (mid << 8) | b2;
        this.sMc[n] = (mc + 2) & 63;
        // The sprite waits for the beam to come to its X again once its three bytes are in: it is started once for
        // each fetch. A sprite far to the right (the beam at its X after cycle 57) that the program moves to the left
        // in the next line is started twice in a row with one fetch between: waiting from cycle 57 for all sprites,
        // its start at the right took the wait of the line after, and its row there was not drawn.
        if (this.sDisplay >> n & 1) this.sPending |= 1 << n;
      }
    }
    if (cy) {
      // (a place: the VIC's 14 bits of address under its bank's two)
      const o = (L * CYCLES + s) * VIC_WORDS, v = cy.vicNow, bank = r[VIC_BANK] << 14;
      v[o] = vicFirst(k1, bank | (a1 & 0x3fff), this.phi1);
      v[o + 1] = k2 ? vicSecond(k2, bank | (a2 & 0x3fff), b2, col2) : 0;
      // (a bad line as the cycle found it, for the cycle's last numbers)
      this.cBad = bad;
    }
  }

  /** the sprites' X as the registers have them now, for the pixels from the next cycle on */
  private takeX(): void {
    const r = this.regs, sX = this.sX, hi = r[0x10];
    for (let n = 0; n < 8; n++) sX[n] = r[n * 2] | (hi >> n & 1 ? 0x100 : 0);
    this.xNew = false;
  }

  /** the sprites' priority, multicolour and X expansion as the registers have them now. Multicolour turned on or off
   *  leaves the pairs of bits in step for a sprite whose pixel is not the first of a wide one. */
  private takeBits(): void {
    const r = this.regs;
    this.sMcFlop ^= (r[0x1c] ^ this.sMulti) & ~this.sXFlop & 0xff;
    this.sPri = r[0x1b]; this.sMulti = r[0x1c]; this.sWide = r[0x1d];
    this.bitsNew = false;
  }

  /** the second part of the cycle: its pixels (paint), then the collision register read in the cycle is cleared, and
   *  a collision that began in the cycle's pixels (its register was 0 before them) is kept for its flag of $D019 */
  private draw(): void {
    const ss = this.spriteSprite, sg = this.spriteGraphics;
    this.paint();
    // (written in this cycle: the pixels of the next have them. With no sprite to draw, paint took no bits)
    if (this.xNew) this.takeX();
    if (this.bitsNew) this.takeBits();
    // (the cycles' numbers: the counters and the flip-flops as the cycle leaves them)
    const cy = this.cycles;
    if (cy) {
      const o = (this.line * CYCLES + this.cycle) * VIC_WORDS, v = cy.vicNow;
      v[o + 2] = this.vc | (this.rc << 10) | ((this.vmli & 63) << 13) | (this.display ? 1 << 19 : 0) | (this.cBad ? 1 << 20 : 0) | (this.vborder ? 1 << 21 : 0)
        | (this.mainBorder ? 1 << 22 : 0) | (this.den ? 1 << 23 : 0) | (this.sDma << 24);
      v[o + 3] = this.sDisplay | (this.sExp << 8) | (this.vcbase << 16) | VIC_SEEN;
    }
    if (this.clear) { if (this.clear === 0x1e) this.spriteSprite = 0; else this.spriteGraphics = 0; this.clear = 0; }
    if (!ss && this.spriteSprite && !(this.began & 4)) { this.began |= 4; this.beganSprites = this.clock; }
    if (!sg && this.spriteGraphics && !(this.began & 2)) { this.began |= 2; this.beganGraphics = this.clock; }
  }

  /** the border's flip-flops and the cycle's eight pixels, with the registers as the CPU's write of the cycle left
   *  them. The sprites are run on every line, also those above and below the picture, where they can touch each other
   *  (and the graphics, with the border opened). */
  private paint(): void {
    const r = this.regs, s = this.cycle, L = this.line;
    const d011 = this.d011b, d016 = this.d016b;
    // the border: the vertical flip-flop at the left edge (and the main one cleared there), the main one set at the
    // right edge, as RSEL and CSEL were when the beam got there
    let flipAt = -1, flipTo = false;
    if (s === 16 || s === 62) {
      const rsel = (d011 & 8) !== 0, top = rsel ? 51 : 55, bottom = rsel ? 251 : 247;
      if (L === bottom) this.vborder = true; else if (L === top && d011 & 0x10) this.vborder = false;
      if (s === 16 && !this.vborder && this.mainBorder) flipAt = d016 & 8 ? 0 : 7;
      if (s === 16 && this.vborder) this.gNow[L * GFX_WORDS] |= GFX_BORDER;
    } else if (s === 54) { if (!(d016 & 8) && !this.mainBorder) { flipAt = 7; flipTo = true; } }
    else if (s === 56) { if (d016 & 8 && !this.mainBorder) { flipAt = 0; flipTo = true; } }
    const grey = this.grey;
    this.grey = 0;
    const visible = L >= VIC_SCREEN.firstLine && L < VIC_SCREEN.firstLine + VIC_SCREEN.height;
    const sprites = this.sPending | this.sActive;
    if ((!visible || s < 12 || s > 59) && !sprites) {
      if (flipAt >= 0) this.mainBorder = flipTo;
      return;
    }
    const width = VIC_SCREEN.width, row = (L - VIC_SCREEN.firstLine) * width, x0 = 8 * s - 96;
    const pixels = this.pixels;
    const border = r[0x20] & 15, bg0 = r[0x21] & 15;
    const ecm = (d011 & 0x40) !== 0, bmm = (d011 & 0x20) !== 0, mcBefore = (d016 & 0x10) !== 0, mcAfter = (r[0x16] & 0x10) !== 0, xs = d016 & 7;
    let mb = this.mainBorder, gbuf = this.gbuf, gcode = this.gcode, gcol = this.gcol, gphase = this.gphase, gpair = this.gpair;
    let pending = this.sPending, active = this.sActive, touchedSprites = 0, touchedGraphics = 0, drawn = 0;
    const sX = this.sX;
    for (let p = 0; p < 8; p++) {
      if (p === flipAt) mb = flipTo;
      // the graphics: the shift register loaded where the pixel's number is XSCROLL
      if (p === xs) { gbuf = this.g1; gcode = this.code1; gcol = this.col1; gphase = 0; }
      // the pixel's two bits, as the VIC takes them from the shift register: a multicolour pair at every second
      // pixel, else the bit shifted out (3 where MCM is on, 2 where it is off). MCM written in this cycle counts for
      // the colours they are shown in from its fifth pixel; so it does for the bits when it goes on, but going off
      // they are taken as pairs for two pixels more, and a pair is then shown as a bit (measured in VICE:
      // fixtures/vic-frames/sprites.asm)
      const mcTake = p < 4 ? mcBefore : p < 6 ? mcBefore || mcAfter : mcAfter, mcShow = p < 4 ? mcBefore : mcAfter;
      if (!mcTake) gpair = gbuf >> 7 ? 2 : 0;
      else if (!(bmm || gcol & 8)) gpair = gbuf >> 7 ? 3 : 0;
      else if (!(gphase & 1)) gpair = gbuf >> 6;
      // (src: the colour register the colour comes from, -1 none)
      let c: number, src = -1;
      const f = gpair >= 2;
      if (mcShow) {
        if (bmm) { c = gpair === 0 ? bg0 : gpair === 1 ? gcode >> 4 : gpair === 2 ? gcode & 15 : gcol; if (gpair === 0) src = 1; }
        else if (gpair === 3) c = gcol & 7;
        else { c = r[0x21 + gpair] & 15; src = 1 + gpair; }
      } else if (bmm) c = f ? gcode >> 4 : gcode & 15;
      else if (f) c = gcol;
      else if (ecm) { c = r[0x21 + (gcode >> 6)] & 15; src = 1 + (gcode >> 6); }
      else { c = bg0; src = 1; }
      // (the invalid modes are black)
      if (ecm && (bmm || mcShow)) { c = 0; src = -1; }
      gbuf = (gbuf << 1) & 0xff; gphase++;
      // the sprites: each started where the beam's X is its own, the lowest number with a pixel here wins
      if (p === SPRITE_BITS_AT && this.bitsNew) this.takeBits();
      if (pending | active) {
        const X = x0 - 8 + p, bx = X < 0 ? X + 504 : X;
        let won = -1, pix = 0, here = 0;
        for (let n = 7; n >= 0; n--) {
          const m = 1 << n;
          if (pending & m && bx === sX[n]) {
            this.sReg[n] = this.sData[n]; this.sPix[n] = 0;
            this.sXFlop |= m; this.sMcFlop |= m;
            active |= m; pending &= ~m;
            if (visible) this.shownAt(n, L, x0 + p, this.sData[n] !== 0);
          }
          if (!(active & m)) continue;
          let reg = this.sReg[n];
          if (!reg && !this.sPix[n]) { active &= ~m; continue; }
          if (this.sXFlop & m) {
            if (this.sMulti & m) {
              if (this.sMcFlop & m) this.sPix[n] = (reg >> 22) & 3;
              this.sMcFlop ^= m;
            } else this.sPix[n] = ((reg >> 23) & 1) << 1;
            reg = (reg << 1) & 0xffffff;
            this.sReg[n] = reg;
          }
          if (this.sWide & m) this.sXFlop ^= m; else this.sXFlop |= m;
          if (this.sPix[n]) { won = n; pix = this.sPix[n]; here |= m; }
        }
        // (the sprites with a pixel here touch the graphics' foreground, and each other where they are two or more)
        if (here) { if (f) touchedGraphics |= here; if (here & (here - 1)) touchedSprites |= here; if (!mb) drawn |= here; }
        // (behind the graphics it gives way to their foreground)
        if (won >= 0 && !(this.sPri >> won & 1 && f)) {
          if (pix === 1) { c = r[0x25] & 15; src = 5; } else if (pix === 3) { c = r[0x26] & 15; src = 6; } else { c = r[0x27 + won] & 15; src = 7 + won; }
        }
      }
      const sx = x0 + p;
      if (!visible || sx < 0 || sx >= width) continue;
      // (a colour register written in this cycle: light grey at its first pixel where that colour is drawn)
      if (mb) pixels[row + sx] = p === 0 && grey & 1 ? 15 : border;
      else pixels[row + sx] = p === 0 && src >= 0 && grey >> src & 1 ? 15 : c;
    }
    this.mainBorder = mb;
    this.gbuf = gbuf; this.gcode = gcode; this.gcol = gcol; this.gphase = gphase; this.gpair = gpair;
    this.sPending = pending; this.sActive = active;
    this.spriteSprite |= touchedSprites; this.spriteGraphics |= touchedGraphics;
    if (drawn) this.gNow[L * GFX_WORDS + 1] |= drawn << GFX_SPRITES;
  }
}

/**
 * A frame of a C64 as the VIC-II makes it, cycle by cycle (VICE's picture, VIC_SCREEN; VicBeam): `start` is its
 * registers ($00-$3f, and the bank at VIC_BANK) as the frame began, `writes` what the program wrote to them during it, in
 * the order made; `ram`, `colorRam` and `chars` (the character ROM) as they are now, for the whole frame (a running
 * C64's VicBeam reads them as they are in each cycle). `carry` is the VIC's state as the frame before ended (its border
 * flip-flops, display state, RC, line buffer, sprites), which the result gives for the next.
 */
export function vicFrame(start: ArrayLike<number>, writes: readonly VicWrite[], ram: Uint8Array, colorRam: ArrayLike<number>, chars: Uint8Array | null = null, carry: VicCarry | null = null): VicScreen & { carry: VicCarry } {
  const beam = new VicBeam({ ram, color: colorRam, chars }, start, { clock: 0, line: 0, cycle: 0 }, carry);
  for (const w of writes) {
    if (w.markOnly) continue;
    if (w.at >= FRAME) break;
    beam.write(w.at, w.reg, w.value, w.pc != null ? ram[w.pc & 0xffff] : undefined);
  }
  beam.run(FRAME);
  return { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: beam.frame!, carry: beam.carry() };
}
