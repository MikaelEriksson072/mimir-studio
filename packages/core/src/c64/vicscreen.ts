/* What a VIC-II shows, from its registers: the mode, where the screen, characters, bitmap and sprites are in its bank,
 * the colours; and the picture itself, as VICE draws a PAL screen with its normal borders (384 x 272 pixels: raster
 * lines 16-287, the display window at x 32-351 and lines 51-250 when it is 40 x 25). A VICE snapshot holds the
 * registers and the colour RAM (vsf.ts), so its screen can be drawn as it was when the snapshot was saved (spec 13.7).
 *
 * The picture is of one moment's registers: a program that changes them during the frame (a raster split, sprites
 * used again lower down) showed more than this. Within that, it is what VICE draws: the character rows start at line
 * $30 + YSCROLL, lines of the display window outside them show the idle byte ($3fff, $39ff with ECM), XSCROLL fills
 * the left with background colour 0, the invalid modes are black, the border covers sprites, and between sprites the
 * lower number wins before its priority bit is looked at (so a sprite behind the graphics hides another in front). */
import type { Addr } from '../types';
import type { Snapshot } from './vsf';

export type VicMode = 'text' | 'mc-text' | 'ecm-text' | 'bitmap' | 'mc-bitmap' | 'invalid';

export interface VicSprite {
  n: number;
  /** $d015 */
  on: boolean;
  /** the position as the registers have it (x 9 bits) */
  x: number; y: number;
  /** its pointer (screen + $3f8 + n) and where that puts the sprite's 64 bytes */
  ptr: number; addr: Addr;
  color: number; mc: boolean; wide: boolean; tall: boolean;
  /** $d01b: behind the graphics' foreground */
  behind: boolean;
}

export interface VicState {
  /** 0-3, from CIA 2's port A */
  bank: number; base: Addr;
  mode: VicMode;
  ecm: boolean; bmm: boolean; mcm: boolean;
  /** $d011 bit 4: the screen is on (off: border everywhere) */
  den: boolean;
  rows: 24 | 25; cols: 38 | 40;
  xscroll: number; yscroll: number;
  /** where the VIC fetches from, in 64 KB (the bank's base added) */
  screen: Addr; charset: Addr; bitmap: Addr;
  /** the characters come from the character ROM (at $1000-$1fff in banks 0 and 2) */
  charRom: boolean;
  border: number;
  /** $d021-$d024 */
  bg: [number, number, number, number];
  /** $d025, $d026 */
  spriteMc: [number, number];
  sprites: VicSprite[];
  /** $d01a: the interrupts enabled */
  irqMask: number;
  /** the mode and memory registers as written */
  d011: number; d016: number; d018: number;
}

/** The VIC-II's view of `regs` ($d000-$d03f) in VIC bank `bank`, with the sprite pointers read from `ram`. */
export function vicState(regs: ArrayLike<number>, bank: number, ram: Uint8Array): VicState {
  const base = (bank & 3) * 0x4000;
  const d011 = regs[0x11], d016 = regs[0x16], d018 = regs[0x18];
  const ecm = !!(d011 & 0x40), bmm = !!(d011 & 0x20), mcm = !!(d016 & 0x10);
  const mode: VicMode = ecm ? (bmm || mcm ? 'invalid' : 'ecm-text') : bmm ? (mcm ? 'mc-bitmap' : 'bitmap') : mcm ? 'mc-text' : 'text';
  const screen = base + ((d018 >> 4) & 15) * 0x400, charset = base + ((d018 >> 1) & 7) * 0x800, bitmap = base + ((d018 >> 3) & 1) * 0x2000;
  const sprites: VicSprite[] = [];
  for (let n = 0; n < 8; n++) {
    const ptr = ram[(screen + 0x3f8 + n) & 0xffff];
    sprites.push({
      n, on: !!(regs[0x15] & (1 << n)), x: regs[n * 2] | (regs[0x10] & (1 << n) ? 0x100 : 0), y: regs[n * 2 + 1], ptr, addr: base + ptr * 64,
      color: regs[0x27 + n] & 15, mc: !!(regs[0x1c] & (1 << n)), wide: !!(regs[0x1d] & (1 << n)), tall: !!(regs[0x17] & (1 << n)), behind: !!(regs[0x1b] & (1 << n)),
    });
  }
  return {
    bank: bank & 3, base, mode, ecm, bmm, mcm, den: !!(d011 & 0x10), rows: d011 & 8 ? 25 : 24, cols: d016 & 8 ? 40 : 38,
    xscroll: d016 & 7, yscroll: d011 & 7, screen, charset, bitmap, charRom: !(bank & 1) && (charset & 0x3000) === 0x1000,
    border: regs[0x20] & 15, bg: [regs[0x21] & 15, regs[0x22] & 15, regs[0x23] & 15, regs[0x24] & 15], spriteMc: [regs[0x25] & 15, regs[0x26] & 15],
    sprites, irqMask: regs[0x1a] & 15, d011, d016, d018,
  };
}

/** The VIC bank of a snapshot: CIA 2's $dd00 bits 0-1 (inputs read as 1), bank 0 without its module */
const bankOf = (s: Snapshot) => (s.cia2 ? 3 - (((s.cia2.pra & s.cia2.ddra) | (~s.cia2.ddra & 0xff)) & 3) : 0);

/** What the snapshot's VIC-II was showing; null when the snapshot has no VIC-II module Mimir reads. */
export const snapshotVicState = (s: Snapshot): VicState | null => (s.vic ? vicState(s.vic.regs, bankOf(s), s.ram) : null);

/** VICE's PAL screen with normal borders */
export const VIC_SCREEN = { width: 384, height: 272, firstLine: 16, firstX: -8 } as const;

/** Where a running C64's raster beam is: its line (the VIC's raster counter, nine bits: what $D012 reads, the ninth in
 *  bit 7 of $D011) and the cycle of that line it has got to (0-62, as Sindri counts them: Bauer's minus one). A running
 *  machine's (AsmC64.beam) also has the raster interrupt's line, `compare`: what was written to $D012, its ninth bit
 *  written to bit 7 of $D011, whose start raises the interrupt's flag (lines past 311 never come); and `irq`, whether
 *  the raster interrupt is enabled (bit 0 of $D01A). */
export interface RasterBeam { line: number; cycle: number; compare?: number; irq?: boolean }

/** A write to the VIC's registers (or to CIA 2's port A, the VIC's bank) in a frame, where the raster beam was as it
 *  was made (AsmC64.vicWrites): the picture shows it from that line and cycle on. */
export interface VicWriteMark {
  line: number;
  cycle: number;
  /** the register: $00-$2e ($d000 + reg), or VIC_BANK for the bank ($dd00) */
  reg: number;
  value: number;
  /** a read-modify-write's (INC, ASL …): the value it wrote back first, a cycle before `value` */
  first?: number;
  /** the instruction that wrote it: its address as the listing has it, and its text (`sta $d020`) */
  at: number;
  ins: string;
  /** from the frame before: stopped, the writes after the raster beam are the frame before's */
  before: boolean;
}

/** The beam's place in VIC_SCREEN's picture: the row its line is drawn in and the first pixel of its cycle (x = 8 ×
 *  cycle − 104, as vicFrame draws a cycle's eight pixels). Below 0 or past the picture's size it is in a blank the
 *  picture does not show: lines 0-15 above it and 288-311 below, cycles 0-11 left of it and 60-62 right. */
export const beamPixel = (b: RasterBeam): { x: number; y: number } => ({ x: 8 * b.cycle - 104 - VIC_SCREEN.firstX, y: b.line - VIC_SCREEN.firstLine });

export interface VicScreen {
  width: number; height: number;
  /** a C64 colour (0-15) per pixel, row by row */
  pixels: Uint8Array;
}

/**
 * The picture `st` makes of `ram` and `colorRam`, as VICE draws it (VIC_SCREEN). `chars` is the character ROM (4 KB),
 * which the VIC sees at $1000-$1fff of banks 0 and 2; without it those bytes are 0. `lineOf` (a running C64's frame):
 * the registers each raster line had, so that what a program changes during the frame (the border's and the
 * background's colours, the mode, the scroll) shows on the lines it changed it for; `st` is then the frame's start.
 */
export function vicScreen(st0: VicState, ram: Uint8Array, colorRam: ArrayLike<number>, chars: Uint8Array | null = null, lineOf?: (line: number) => VicState): VicScreen {
  const { width, height, firstLine, firstX } = VIC_SCREEN;
  const pixels = new Uint8Array(width * height).fill(st0.border);
  if (!st0.den && !lineOf) return { width, height, pixels };
  const fg = new Uint8Array(width), col = new Uint8Array(width);
  for (let line = firstLine; line < firstLine + height; line++) {
    const y = line - firstLine;
    const st = lineOf ? lineOf(line) : st0;
    // (each line its own border: raster bars)
    if (lineOf) pixels.fill(st.border, y * width, (y + 1) * width);
    if (!st.den) continue;
    const top = st.rows === 25 ? 51 : 55, bottom = st.rows === 25 ? 251 : 247;
    if (line < top || line >= bottom) continue;
    /** a byte as the VIC reads it: 14 bits in its bank */
    const vr = (a14: number) => {
      const a = a14 & 0x3fff;
      if (!(st.bank & 1) && (a & 0x3000) === 0x1000) return chars ? chars[a & 0x0fff] : 0;
      return ram[st.base + a];
    };
    const scr = st.screen - st.base, chr = st.charset - st.base, bmp = st.bitmap - st.base;
    const left = st.cols === 40 ? 24 : 31, right = st.cols === 40 ? 344 : 335;
    const first = 0x30 + st.yscroll;
    const gy = line - first, display = gy >= 0 && gy < 200, row = gy >> 3, rc = gy & 7;
    for (let X = left; X < right; X++) {
      const sx = X - firstX;
      const gx = X - 24 - st.xscroll;
      let c: number, f = false;
      if (gx < 0) c = st.bg[0];
      else {
        const cx = gx >> 3, bit = 7 - (gx & 7);
        // the c-data (screen byte and colour) and the g-data of this cell; idle: $3fff ($39ff with ECM) and 0
        let code = 0, color = 0, g: number;
        if (display) {
          code = vr(scr + row * 40 + cx); color = colorRam[row * 40 + cx] & 15;
          g = st.bmm ? vr(bmp + row * 320 + cx * 8 + rc) : vr(chr + (st.ecm ? code & 0x3f : code) * 8 + rc);
        } else g = vr(st.ecm ? 0x39ff : 0x3fff);
        const pair = (g >> (bit & 6)) & 3, one = (g >> bit) & 1;
        const mcCell = st.mcm && (st.bmm || color & 8);
        if (mcCell) {
          f = pair >= 2;
          c = st.bmm ? [st.bg[0], code >> 4, code & 15, color][pair] : [st.bg[0], st.bg[1], st.bg[2], color & 7][pair];
        } else {
          f = !!one;
          c = st.bmm ? (one ? code >> 4 : code & 15) : one ? color : st.ecm ? st.bg[code >> 6] : st.bg[0];
        }
        if (st.mode === 'invalid') c = 0;
      }
      fg[sx] = f ? 1 : 0; col[sx] = c;
    }
    const won = spritePixels(st, line, vr);
    for (let X = left; X < right; X++) {
      const sx = X - firstX, n = won.n[sx];
      pixels[y * width + sx] = n >= 0 && !(st.sprites[n].behind && fg[sx]) ? won.c[sx] : col[sx];
    }
  }
  return { width, height, pixels };
}

/** the sprites' pixels on `line` (screen x): the lowest number with a pixel there wins (`n`, -1 none) with its colour
 *  `c`; behind the graphics it gives way to their foreground, which the caller knows */
function spritePixels(st: VicState, line: number, vr: (a14: number) => number): { n: Int8Array; c: Uint8Array; src: Int8Array } {
  const { width, firstX } = VIC_SCREEN;
  const won = new Int8Array(width).fill(-1), sc = new Uint8Array(width), src = new Int8Array(width);
  for (let n = 7; n >= 0; n--) {
    const s = st.sprites[n];
    if (!s.on) continue;
    const dy = line - (s.y + 1);
    if (dy < 0 || dy >= (s.tall ? 42 : 21)) continue;
    const r = s.tall ? dy >> 1 : dy, at = s.addr - st.base + r * 3;
    const bits = (vr(at) << 16) | (vr(at + 1) << 8) | vr(at + 2);
    const x0 = s.x >= 488 ? s.x - 504 : s.x, w = s.wide ? 2 : 1;
    for (let p = 0; p < 24 * w; p++) {
      const sx = x0 + p - firstX;
      if (sx < 0 || sx >= width) continue;
      const k = Math.floor(p / w);
      let c: number, r: number;
      if (s.mc) { const v = (bits >> (22 - (k & ~1))) & 3; if (!v) continue; c = [0, st.spriteMc[0], s.color, st.spriteMc[1]][v]; r = [0, 5, 7 + n, 6][v]; }
      else { if (!((bits >> (23 - k)) & 1)) continue; c = s.color; r = 7 + n; }
      won[sx] = n; sc[sx] = c; src[sx] = r;
    }
  }
  return { n: won, c: sc, src };
}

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
}
/** VicWrite's `reg` for the VIC's bank (CIA 2's port A), and the bank's place in a frame's registers (vicFrame) */
export const VIC_BANK = 0x40;
/** what the VIC is in at the end of a frame, which the next starts with (vicFrame's `carry`): its border flip-flops (a
 *  border opened stays open over the top of the next frame), display or idle state, RC, its line buffer, and the byte
 *  at the CPU's PC after the last write */
export interface VicCarry { vborder: boolean; mainBorder: boolean; display: boolean; rc: number; vmlCode: Uint8Array; vmlColor: Uint8Array; pcByte: number }
/** a PAL frame: raster lines and cycles a line */
const LINES = 312, CYCLES = 63;

/**
 * A frame of a running C64 as the VIC-II makes it, cycle by cycle (VICE's picture, VIC_SCREEN): `start` is its
 * registers ($00-$3f, and the bank at VIC_BANK) as the frame began, `writes` what the program wrote to them during it, in
 * the order made; `ram`, `colorRam` and `chars` (the character ROM) as they are now.
 *
 * The VIC's sequencer as Christian Bauer's "The MOS 6567/6569 video controller" has it, its cycles as Sindri counts
 * them (Bauer's minus one): the video counter VC loaded from VCBASE and VMLI cleared in cycle 13, the row counter RC
 * cleared there on a bad line; a bad line (DEN set in some cycle of line $30, lines $30-$f7, YSCROLL equal to the line's
 * low bits, with YSCROLL as it is in that cycle) puts the VIC in display state at once, and in cycles 14-53 it reads
 * the screen's 40 bytes and their colours into its line buffer at VMLI from VC, the first three cycles after BA went low
 * reading $ff (the CPU still has the bus); a line that is no bad line reads nothing and the buffer keeps what it had. In
 * cycles 15-54 the 40 graphics fetches: in display state the buffer's byte at VMLI (the bitmap: VC) and RC, VC and VMLI
 * counted on; in idle state $3fff ($39ff with ECM). In cycle 57 RC 7 makes it idle and VCBASE takes VC; in display state
 * (a bad line) RC is counted. So a program that keeps bad lines from coming (or brings them in the middle of a line, or
 * too late for the fetches) is drawn as VICE draws it: the same line buffer under charsets switched every eighth line,
 * FLD, line crunch, FLI. The border's flip-flops: the vertical one set on the bottom line and cleared on the top one with
 * DEN (at the left edge and in cycle 62), the main one cleared at the left edge when the vertical is clear and set at the
 * right one, with RSEL and CSEL as they are then (borders opened that way stay open).
 *
 * A write in a cycle is seen by the VIC's fetches from the next one: its fetches in that cycle came first (a screen
 * fetch in the three cycles after BA went low reads $ff, its colour the low bits of the byte at the CPU's PC, as VICE
 * does). The pixels, eight a cycle (x = 8 × cycle − 104), as VICE (x64sc) draws them: a colour written in a cycle shows
 * from its first pixel, which is light grey where that register's colour is drawn; ECM and BMM from the next cycle;
 * MCM off from the cycle's fifth pixel, on from its seventh (the pixels between when it changes in the middle of a
 * character are not quite VICE's); XSCROLL as the line's first fetch had it; a sprite from the registers its line
 * started with. `carry` is the VIC's state as the frame before ended (its border flip-flops, display state, RC, line
 * buffer), which the result gives for the next.
 */
export function vicFrame(start: ArrayLike<number>, writes: readonly VicWrite[], ram: Uint8Array, colorRam: ArrayLike<number>, chars: Uint8Array | null = null, carry: VicCarry | null = null): VicScreen & { carry: VicCarry } {
  const { width, height, firstLine, firstX } = VIC_SCREEN;
  const pixels = new Uint8Array(width * height);
  const regs = new Uint8Array(VIC_BANK + 1);
  for (let i = 0; i <= VIC_BANK; i++) regs[i] = start[i] ?? 0;
  /** (pcByte: the byte at the CPU's PC after the last write, whose low bits a screen fetch in the three cycles after
   *  BA went low takes for its colour, as VICE does) */
  let wi = 0, version = 0, pcByte = carry?.pcByte ?? 0xff;
  /** the writes made before cycle `t` of the frame */
  const upTo = (t: number) => { while (wi < writes.length && writes[wi].at < t) { const w = writes[wi++]; regs[w.reg] = w.reg === VIC_BANK ? w.value & 3 : w.value; if (w.pc != null) pcByte = ram[w.pc & 0xffff]; version++; } };
  /** a byte as the VIC reads it now: 14 bits in its bank, the character ROM at $1000-$1fff of banks 0 and 2 */
  const vr = (a14: number) => {
    const a = a14 & 0x3fff, bank = regs[VIC_BANK];
    if (!(bank & 1) && (a & 0x3000) === 0x1000) return chars ? chars[a & 0x0fff] : 0;
    return ram[bank * 0x4000 + a];
  };
  // the sequencer
  let vcbase = 0, vc = 0, rc = carry?.rc ?? 0, vmli = 0, display = carry?.display ?? false, den = false, vborder = carry?.vborder ?? true, mainBorder = carry?.mainBorder ?? true;
  const vmlCode = new Uint8Array(40), vmlColor = new Uint8Array(40);
  if (carry) { vmlCode.set(carry.vmlCode); vmlColor.set(carry.vmlColor); }
  // a line's: the graphics fetched for each of the 40 columns (its byte, the screen byte and colour), and each
  // cycle's registers the pixels take (the border, the backgrounds, $d011, $d016)
  const gData = new Uint8Array(40), gCode = new Uint8Array(40), gColor = new Uint8Array(40);
  const cyc = new Uint8Array(CYCLES * 8);
  /** the colour registers ($d020-$d02e, a bit each) written in each cycle of the line */
  const greyAt = new Int32Array(CYCLES);
  /** where the main border flip-flop is cleared and set in the line (x; -1: not) */
  let openAt = -1, closeAt = -1;
  // sprites: the registers each line started with, a VicState made again only when they changed
  let spriteSt: VicState | null = null, spriteVersion = -1;
  for (let line = 0; line < LINES; line++) {
    const t0 = line * CYCLES;
    let baFrom = -1;
    openAt = -1; closeAt = -1;
    let xscroll = 0;
    const startedOpen = !mainBorder;
    let lineSt: VicState | null = null;
    for (let s = 0; s < CYCLES; s++) {
      upTo(t0 + s);
      const d011 = regs[0x11], d016 = regs[0x16];
      if (s === 0 && regs[0x15] && line >= firstLine && line < firstLine + height) {
        if (version !== spriteVersion || !spriteSt) { spriteSt = vicState(regs, regs[VIC_BANK], ram); spriteVersion = version; }
        lineSt = spriteSt;
      }
      if (line === 0x30 && (s === 0 ? true : !den)) den = (d011 & 0x10) !== 0;
      const bad = den && line >= 0x30 && line <= 0xf7 && (line & 7) === (d011 & 7);
      if (bad) display = true;
      if (s >= 11 && s <= 53) { if (bad) { if (baFrom < 0) baFrom = s; } else baFrom = -1; }
      if (s === 13) { vc = vcbase; vmli = 0; if (bad) rc = 0; }
      // the graphics fetch (the first half of the cycle)
      if (s >= 15 && s <= 54) {
        const x = s - 15, ecm = (d011 & 0x40) !== 0, bmm = (d011 & 0x20) !== 0;
        if (s === 15) xscroll = d016 & 7;
        if (display) {
          const code = vmlCode[vmli];
          gCode[x] = code; gColor[x] = vmlColor[vmli];
          gData[x] = bmm ? vr(((regs[0x18] & 8) << 10) | (vc << 3) | rc) : vr(((regs[0x18] & 0x0e) << 10) | ((ecm ? code & 0x3f : code) << 3) | rc);
          vc = (vc + 1) & 0x3ff; vmli = (vmli + 1) & 0x3f;
        } else { gCode[x] = 0; gColor[x] = 0; gData[x] = vr(ecm ? 0x39ff : 0x3fff); }
      }
      // the screen's byte and colour (the second half), on a bad line: $ff until BA has been low three cycles
      if (s >= 14 && s <= 53 && bad && vmli < 40) {
        if (s - baFrom >= 3) { vmlCode[vmli] = vr(((regs[0x18] & 0xf0) << 6) | vc); vmlColor[vmli] = colorRam[vc] & 15; }
        else { vmlCode[vmli] = 0xff; vmlColor[vmli] = pcByte & 15; }
      }
      if (s === 57) {
        if (rc === 7) { vcbase = vc; display = false; }
        if (bad) display = true;
        if (display) rc = (rc + 1) & 7;
      }
      // the border: the vertical flip-flop at the left edge (and the main one cleared there), the main one set at the
      // right edge, as RSEL and CSEL are when the beam gets there
      const rsel = (d011 & 8) !== 0, csel = (d016 & 8) !== 0;
      const top = rsel ? 51 : 55, bottom = rsel ? 251 : 247;
      if (s === 16) {
        if (line === bottom) vborder = true; else if (line === top && d011 & 0x10) vborder = false;
        if (!vborder) { mainBorder = false; openAt = csel ? 24 : 31; }
      }
      if (s === 54 && !csel && !mainBorder) { mainBorder = true; closeAt = 335; }
      if (s === 56 && csel && !mainBorder) { mainBorder = true; closeAt = 344; }
      if (s === 62) { if (line === bottom) vborder = true; else if (line === top && d011 & 0x10) vborder = false; }
      // the CPU's writes in this cycle (its second half): the pixels drawn in it take them, and a colour register
      // written shows light grey in the first of them where its colour is drawn (as VICE draws it)
      const from = wi;
      upTo(t0 + s + 1);
      let grey = 0;
      for (let i = from; i < wi; i++) { const r = writes[i].reg; if (r >= 0x20 && r <= 0x2e) grey |= 1 << (r - 0x20); }
      greyAt[s] = grey;
      const k = s * 8;
      cyc[k] = regs[0x20] & 15; cyc[k + 1] = regs[0x21] & 15; cyc[k + 2] = regs[0x22] & 15; cyc[k + 3] = regs[0x23] & 15; cyc[k + 4] = regs[0x24] & 15; cyc[k + 5] = d011; cyc[k + 6] = d016; cyc[k + 7] = regs[0x16];
    }
    if (line < firstLine || line >= firstLine + height) continue;
    // the line's pixels: x from -8 (VIC_SCREEN's left edge), each in the cycle the beam draws it
    const y = line - firstLine, row = y * width;
    const sprites = lineSt ? spritePixels(lineSt, line, vr) : null;
    for (let sx = 0; sx < width; sx++) {
      const X = sx + firstX, s = (X + 104) >> 3, k = s * 8;
      // (the colour registers written in this cycle, at its first pixel: light grey where theirs is drawn)
      const grey = (X + 104) & 7 ? 0 : greyAt[s];
      const open = startedOpen ? closeAt < 0 || X < closeAt : openAt >= 0 && X >= openAt && (closeAt < 0 || X < closeAt);
      if (!open) { pixels[row + sx] = grey & 1 ? 15 : cyc[k]; continue; }
      // (ECM and BMM as they were before this cycle's writes; MCM written in this cycle goes off from its fifth pixel and
      // on from its seventh, as VICE draws it)
      const p = (X + 104) & 7, mcBefore = (cyc[k + 6] & 0x10) !== 0, mcAfter = (cyc[k + 7] & 0x10) !== 0;
      const d011 = cyc[k + 5], ecm = (d011 & 0x40) !== 0, bmm = (d011 & 0x20) !== 0, mcm = p < 4 ? mcBefore : p < 6 ? mcBefore && mcAfter : mcAfter;
      const gx = X - 24 - xscroll;
      // (src: the colour register the colour comes from, -1 none)
      let c: number, f = false, src = -1;
      if (gx < 0 || gx >= 320) { c = cyc[k + 1]; src = 1; }
      else {
        const cx = gx >> 3, bit = 7 - (gx & 7), g = gData[cx], code = gCode[cx], color = gColor[cx];
        const pair = (g >> (bit & 6)) & 3, one = (g >> bit) & 1;
        if (mcm && (bmm || color & 8)) {
          f = pair >= 2;
          c = bmm ? [cyc[k + 1], code >> 4, code & 15, color][pair] : [cyc[k + 1], cyc[k + 2], cyc[k + 3], color & 7][pair];
          src = pair === 0 ? 1 : !bmm && pair < 3 ? 1 + pair : -1;
        } else {
          f = !!one;
          c = bmm ? (one ? code >> 4 : code & 15) : one ? color : ecm ? cyc[k + 1 + (code >> 6)] : cyc[k + 1];
          src = bmm || one ? -1 : ecm ? 1 + (code >> 6) : 1;
        }
        // (the invalid modes are black)
        if (ecm && (bmm || mcm)) { c = 0; src = -1; }
      }
      const n = sprites ? sprites.n[sx] : -1;
      if (n >= 0 && !(lineSt!.sprites[n].behind && f)) { c = sprites!.c[sx]; src = sprites!.src[sx]; }
      pixels[row + sx] = src >= 0 && grey >> src & 1 ? 15 : c;
    }
  }
  return { width, height, pixels, carry: { vborder, mainBorder, display, rc, vmlCode, vmlColor, pcByte } };
}
