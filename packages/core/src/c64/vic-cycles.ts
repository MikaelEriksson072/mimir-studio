/* What happens in each cycle of each raster line of a frame (spec 10.7, Rastertid per cykel): a PAL frame is 312 lines
 * of 63 cycles, and in each of them the VIC reads a byte in the cycle's first half and the CPU, or on a bad line and for
 * a sprite's bytes the VIC again, has the bus in its second. A whole C64's run (AsmC64) keeps both for the frame being
 * drawn and the one before:
 *
 *  - the CPU's part, an instruction at a time: which instruction each cycle was a cycle of (its address and bytes, the
 *    cycle's number in it, a read or a write), the cycles it stood still in because the VIC held BA low (a 6510 stops
 *    at its next read then: the cycles waited are told where they fell, as Sindri walks them), the seven cycles of an
 *    interrupt's sequence, and whether it ran in the main program, an IRQ's routine or an NMI's;
 *  - the VIC's part, as the VIC that draws the picture (VicBeam) did it: what it read in the first half (a character's
 *    or the bitmap's byte, the idle byte, a sprite's pointer or middle byte, the DRAM refresh) and in the second (the
 *    screen's byte and its colour on a bad line, a sprite's bytes), and its counters and flip-flops after the cycle
 *    (VC, VCBASE, RC, VMLI, display or idle state, the bad line, the borders, the sprites' DMA, display and Y
 *    expansion), from which what changed in a cycle is said.
 *
 * cycleSay puts a cycle in words, after the rows of the VIC 6569/8565 timing chart (Linus Åkesson,
 * linusakesson.net/programming/vic-timing): its cycles are numbered 1-63, the ones here 0-62 as VICE's monitor and the
 * rest of Mimir count them, so the chart's number is one more.
 */
import { disassemble, OPCODES } from '@mimir/sindri';
import type { VicLineUse } from './vic-lines';

/** a PAL frame: raster lines and cycles a line */
const LINES = 312, CYCLES = 63, FRAME = LINES * CYCLES;

/** the numbers a cycle has of the CPU, and of the VIC */
export const CPU_WORDS = 3, VIC_WORDS = 4;

// The CPU's first number: the instruction's address as the CPU has it (16 bits), the cycle's number in the instruction
// (from 0; 4 bits), the instruction's cycles (4 bits), what the cycle is (CYC_*, 2 bits), a write, and where it ran
// (0 the main program, 1 an IRQ's routine, 2 an NMI's; for an interrupt's sequence, the interrupt taken). The second:
// the instruction's bytes, the first lowest. The third: its address as the listing has it (a cartridge's bank address).
/** what a cycle is to the CPU: none known, a cycle of an instruction, one it stood still in (BA low), one of an
 *  interrupt's sequence */
export const CYC_NONE = 0, CYC_INS = 1, CYC_HELD = 2, CYC_INT = 3;
const K_SHIFT = 16, N_SHIFT = 20, KIND_SHIFT = 24, WRITE_BIT = 1 << 26, CTX_SHIFT = 27;

// The VIC's numbers. The first, its read in the cycle's first half: what (P1_*, 3 bits), where (16 bits: the VIC's 14
// bits of address under its bank's two, which is the address in the 64 KB; the character ROM is read at $1000-$1FFF
// of banks 0 and 2), the byte read (8 bits), and P1_BITMAP for a graphics byte of a bitmap. The second, the second
// half: what (P2_*, 2 bits), where (16 bits), the byte (8 bits) and the colour read with a screen byte (4 bits). The third, as the cycle ends: VC (10 bits), RC (3),
// VMLI (6), display state, a bad line, the vertical border's flip-flop, the main border's, DEN as the frame has it, and
// the sprites' DMA (8 bits). The fourth: the sprites displayed (8 bits), their Y expansion flip-flops (8), VCBASE (10)
// and VIC_SEEN.
/** the VIC's read in the first half of a cycle: a graphics byte in display state, the idle byte in the graphics'
 *  cycles, the DRAM's refresh, a sprite's pointer, the middle one of a sprite's three bytes, an idle access */
export const P1_GFX = 1, P1_IDLE_GFX = 2, P1_REFRESH = 3, P1_POINTER = 4, P1_SPRITE = 5, P1_IDLE = 6;
export const P1_BITMAP = 1 << 28;
/** the second half of a cycle: the CPU's, the screen's byte and its colour (a bad line), the same before the VIC has
 *  the bus (it reads $FF), a sprite's byte */
export const P2_CPU = 0, P2_SCREEN = 1, P2_NO_BUS = 2, P2_SPRITE = 3;
export const VIC_SEEN = 1 << 26;
/** the VIC's first number of a cycle; `where`: 16 bits */
export const vicFirst = (kind: number, where: number, value: number): number => kind | (where << 3) | (value << 20);
/** its second */
export const vicSecond = (kind: number, where: number, value: number, colour = 0): number => kind | (where << 2) | (value << 19) | (colour << 27);

/** A frame's cycles (AsmC64.vicCycles): CPU_WORDS numbers a cycle in `cpu` and VIC_WORDS in `vic`, line by line (the
 *  cycle `cycle` of raster line `line` at line × 63 + cycle). `beam`: stopped, the cycle of the frame the raster beam
 *  is at, the cycles before it this frame's and those from it on the frame before's; null: one whole frame. */
export interface VicCycles { cpu: Int32Array; vic: Int32Array; beam: number | null }

/**
 * The cycles of the frame a whole C64 is in and of the one before. AsmC64 tells it where each instruction starts
 * (`at`, before the CPU's wait for BA) and then what ran (`ran`, `interrupt`); the VIC that draws the picture writes
 * its own numbers into `vicNow` as it does each cycle and says when a frame is done (`vicFrame`). A C64 set back in
 * time, or cycles that passed with no instruction told, are seen by the clock: the cycles kept are then let go.
 */
export class CycleLog {
  private cpuNow = new Int32Array(FRAME * CPU_WORDS);
  private cpuLast = new Int32Array(FRAME * CPU_WORDS);
  /** the VIC's numbers of the frame it is drawing (VicBeam writes them), and of the one before */
  vicNow = new Int32Array(FRAME * VIC_WORDS);
  private vicLast = new Int32Array(FRAME * VIC_WORDS);
  /** the C64's cycle the CPU's cycles are told up to (-1: none yet), and that cycle's place in its frame */
  private next = -1;
  private idx = 0;

  /** nothing kept any more */
  clear(): void { this.cpuNow.fill(0); this.cpuLast.fill(0); this.vicNow.fill(0); this.vicLast.fill(0); }

  /** as new: nothing kept, and no cycle told of yet (it is told of cycles again after a time it was not) */
  reset(): void { this.clear(); this.next = -1; this.idx = 0; }

  /** the VIC's frame is done: its numbers are the frame before's */
  vicFrame(): void { const v = this.vicLast; this.vicLast = this.vicNow; this.vicNow = v; v.fill(0); }

  private cpuFrame(): void { const c = this.cpuLast; this.cpuLast = this.cpuNow; this.cpuNow = c; c.fill(0); }

  /** Before an instruction or an interrupt: the C64's cycle `clock`, the beam on `line` in its cycle `cycle`. */
  at(clock: number, line: number, cycle: number): void {
    const idx = line * CYCLES + cycle;
    if (clock !== this.next && this.next >= 0) {
      // (back in time, or a frame and more not told of: all let go; cycles not told of over a frame's end: a new frame)
      if (clock < this.next || clock - this.next >= FRAME) this.clear();
      else if (idx < this.idx) this.cpuFrame();
    }
    this.next = clock; this.idx = idx;
  }

  /** the cycle the CPU is at, given its three numbers; on to the next */
  private put(a: number, b: number, c: number): void {
    let i = this.idx;
    const o = i * CPU_WORDS, cpu = this.cpuNow;
    cpu[o] = a; cpu[o + 1] = b; cpu[o + 2] = c;
    if (++i === FRAME) { i = 0; this.cpuFrame(); }
    this.idx = i; this.next++;
  }

  /**
   * An instruction ran from where `at` said: at `pc` (in the listing `here`), its bytes `code`, `n` cycles of its own
   * of which bit k of `writes` says cycle k writes, in `ctx` (0 the main program, 1 an IRQ's routine, 2 an NMI's).
   * `waits`: it waited for BA, and for each of its cycles how many cycles were waited before it and those before it
   * (Sindri's baWaitAt); null: it did not wait.
   */
  ran(pc: number, here: number, code: number, n: number, writes: number, ctx: number, waits: Uint8Array | null): void {
    const base = (pc & 0xffff) | (n << N_SHIFT) | (ctx << CTX_SHIFT);
    let waited = 0;
    for (let k = 0; k < n; k++) {
      if (waits) for (const w = waits[k]; waited < w; waited++) this.put(base | (k << K_SHIFT) | (CYC_HELD << KIND_SHIFT), code, here);
      this.put(base | (k << K_SHIFT) | (CYC_INS << KIND_SHIFT) | (writes >> k & 1 ? WRITE_BIT : 0), code, here);
    }
  }

  /** An interrupt was taken from where `at` said (`nmi`: an NMI, else an IRQ): its seven cycles, the third to the fifth
   *  pushing; `pc` the routine it goes to (in the listing `here`), `waits` as ran's. */
  interrupt(nmi: boolean, pc: number, here: number, waits: Uint8Array | null): void {
    const base = (pc & 0xffff) | (7 << N_SHIFT) | ((nmi ? 2 : 1) << CTX_SHIFT);
    let waited = 0;
    for (let k = 0; k < 7; k++) {
      if (waits) for (const w = waits[k]; waited < w; waited++) this.put(base | (k << K_SHIFT) | (CYC_HELD << KIND_SHIFT), -1, here);
      this.put(base | (k << K_SHIFT) | (CYC_INT << KIND_SHIFT) | (k >= 2 && k <= 4 ? WRITE_BIT : 0), -1, here);
    }
  }

  /** The cycles of a frame, copied: of the last one done whole (`beam` null), or (stopped) of this one before the
   *  cycle `beam` of the frame and of the one before from there on. */
  frame(beam: number | null): VicCycles {
    if (beam == null) return { cpu: this.cpuLast.slice(), vic: this.vicLast.slice(), beam: null };
    const cpu = this.cpuLast.slice(), vic = this.vicLast.slice();
    cpu.set(this.cpuNow.subarray(0, beam * CPU_WORDS));
    vic.set(this.vicNow.subarray(0, beam * VIC_WORDS));
    return { cpu, vic, beam };
  }
}

/** what a cycle is shown as: nothing known of it, the main program's, an IRQ routine's, an NMI routine's, the CPU
 *  stopped for a bad line's fetches, stopped for the sprites', an interrupt's sequence */
export const CYCLE_KINDS = ['none', 'main', 'irq', 'nmi', 'bad', 'sprites', 'taken'] as const;
export type CycleKind = typeof CYCLE_KINDS[number];

/** What the cycle at place `i` of the frame (line × 63 + cycle) is shown as: its place in CYCLE_KINDS, with 8 added
 *  for a write and 16 for the first cycle of an instruction. (BA is low for a bad line in cycles 11-53, for the
 *  sprites in the others.) */
export function cycleKind(c: VicCycles, i: number): number {
  const a = c.cpu[i * CPU_WORDS], kind = (a >> KIND_SHIFT) & 3;
  if (kind === CYC_NONE) return 0;
  if (kind === CYC_HELD) { const s = i % CYCLES; return s >= 11 && s <= 53 ? 4 : 5; }
  if (kind === CYC_INT) return 6 | (a & WRITE_BIT ? 8 : 0) | ((a >> K_SHIFT) & 15 ? 0 : 16);
  return (1 + ((a >> CTX_SHIFT) & 3)) | (a & WRITE_BIT ? 8 : 0) | ((a >> K_SHIFT) & 15 ? 0 : 16);
}

/** what the CPU did in a cycle: `kind` CYC_*; the instruction at `pc` (`here` in the listing; an interrupt's sequence:
 *  the routine it goes to), its text, the cycle's number in it (from 0) of `n`, a write, and where it ran (0 the main
 *  program, 1 an IRQ's routine, 2 an NMI's; a sequence: the interrupt taken) */
export interface CpuCycle { kind: number; pc: number; here: number; ins: string; op: number; k: number; n: number; write: boolean; ctx: number }

/** the CPU's cycle at place `i` of the frame (null: none known) */
export function cpuCycleAt(c: VicCycles, i: number): CpuCycle | null {
  const o = i * CPU_WORDS, a = c.cpu[o], kind = (a >> KIND_SHIFT) & 3;
  if (kind === CYC_NONE) return null;
  const pc = a & 0xffff, code = c.cpu[o + 1], int = code === -1;
  return {
    kind, pc, here: c.cpu[o + 2], op: int ? -1 : code & 0xff, ins: int ? '' : disassemble(x => (code >> (8 * ((x - pc) & 0xffff))) & 0xff, pc).text,
    k: (a >> K_SHIFT) & 15, n: (a >> N_SHIFT) & 15, write: (a & WRITE_BIT) !== 0, ctx: (a >> CTX_SHIFT) & 3,
  };
}

const hx = (v: number, n: number) => `$${v.toString(16).toUpperCase().padStart(n, '0')}`;
/** a place the VIC read (its 14 bits of address under its bank's two): its address in the 64 KB, or the character ROM's
 *  as the CPU has it ($D000-$DFFF), which the VIC reads at $1000-$1FFF of banks 0 and 2 */
const whereText = (w: number): string => (!(w & 0x4000) && (w & 0x3000) === 0x1000 ? `${hx(0xd000 | (w & 0x0fff), 4)} in the character ROM` : hx(w & 0xffff, 4));
/** sprites, a bit each, in words: 'sprite 2', 'sprites 0, 2' */
const spritesText = (bits: number): string => {
  const ns = [0, 1, 2, 3, 4, 5, 6, 7].filter(n => bits >> n & 1);
  return `sprite${ns.length > 1 ? 's' : ''} ${ns.join(', ')}`;
};
/** the sprite whose two fetch cycles `cycle` is one of, and which (0, 1); null: none's */
const SPRITE_CYCLE = [57, 59, 61, 0, 2, 4, 6, 8];
const spriteOf = (cycle: number): { n: number; second: boolean } | null => {
  for (let n = 0; n < 8; n++) { const d = cycle - SPRITE_CYCLE[n]; if (d === 0 || d === 1) return { n, second: d === 1 }; }
  return null;
};

/** the stack's opcodes, by what their cycles after the first two do */
const PULLS: Record<number, number> = { 0x68: 3, 0x28: 3, 0x60: 3, 0x40: 3 };

/** What cycle `k` (from 0) of the `n` an instruction with opcode `op` took does on the bus (`write`: it writes). */
export function cpuCycleRole(op: number, k: number, n: number, write: boolean): string {
  const { name, mode } = OPCODES[op & 0xff];
  if (write) {
    if (op === 0x48 || op === 0x08 || op === 0x20 || op === 0x00) return 'pushes a byte on the stack';
    // (a read-modify-write: the byte it read written back, then the new one)
    return k < n - 1 ? 'writes the byte it read back' : 'writes';
  }
  if (k === 0) return 'reads the opcode';
  if (op === 0x00) return k === 1 ? 'reads the byte after it' : k === 5 ? 'reads the vector\'s low byte ($FFFE)' : 'reads the vector\'s high byte ($FFFF)';
  if (op === 0x20) return k === 1 ? 'reads the address\'s low byte' : k === 2 ? 'a read of the stack, not used' : 'reads the address\'s high byte';
  if (mode === 'imp' || mode === 'acc') {
    if (k === 1) return 'reads the next byte, not used';
    if (PULLS[op] != null && k >= PULLS[op]) return op === 0x60 && k === 5 ? 'a read to count the PC up, not used' : 'pulls a byte from the stack';
    return 'a read of the stack, not used';
  }
  if (mode === 'imm') return 'reads the operand';
  if (mode === 'rel') return k === 1 ? 'reads the offset' : k === 2 ? 'branch taken: a read, not used' : 'a page crossed: a read, not used';
  const two = mode === 'abs' || mode === 'abx' || mode === 'aby' || mode === 'ind';
  if (k === 1) return two ? 'reads the address\'s low byte' : mode === 'izx' || mode === 'izy' ? 'reads the pointer\'s address' : 'reads the address';
  if (two && k === 2) return 'reads the address\'s high byte';
  if (mode === 'ind') return k === 3 ? 'reads the target\'s low byte' : 'reads the target\'s high byte';
  if (mode === 'izx') { if (k === 2) return 'adds X: a read, not used'; if (k === 3) return 'reads the pointer\'s low byte'; if (k === 4) return 'reads the pointer\'s high byte'; }
  if (mode === 'izy') { if (k === 2) return 'reads the pointer\'s low byte'; if (k === 3) return 'reads the pointer\'s high byte'; }
  // (the last read is the value's, but not of a store or a jump; a read-modify-write reads it two cycles before its end)
  const stores = name === 'STA' || name === 'STX' || name === 'STY' || name === 'SAX' || name === 'SHA' || name === 'SHX' || name === 'SHY' || name === 'TAS';
  if (name === 'JMP') return 'a read, not used';
  if (k === n - 1 && !stores) return 'reads the value';
  if (k < n - 1 && k === n - 3 && n >= 5 && !stores && /^(ASL|LSR|ROL|ROR|INC|DEC|SLO|RLA|SRE|RRA|DCP|ISC)$/.test(name)) return 'reads the value';
  return 'adds the index: a read, not used';
}

/** an interrupt's sequence, cycle by cycle */
const INT_ROLES = ['a read, not used', 'a read, not used', 'pushes the return address\'s high byte', 'pushes its low byte', 'pushes the flags', 'reads the vector\'s low byte', 'reads the vector\'s high byte'];

/** A cycle in words (cycleSay). */
export interface CycleSay {
  line: number;
  cycle: number;
  /** from the frame before (stopped, the beam has not got there in this frame) */
  before: boolean;
  /** what the CPU did; the instruction's address in the listing (null: none), for its place in the code */
  cpu: string;
  here: number | null;
  /** the VIC's read in the cycle's first half, and the second half (its fetch, or the CPU's) */
  first: string;
  second: string;
  /** what the VIC's counters and flip-flops did in the cycle */
  does: string[];
  /** BA in the cycle ('' where the line's BA is not known) */
  ba: string;
}

/**
 * Cycle `cycle` (0-62) of raster line `line` of the frame `c`, in words: what the CPU did in it, what the VIC read in
 * its two halves, what its counters and flip-flops did (from what they were a cycle before), and BA (`use`: what the
 * VIC took of the line, VicLineUse). `where` names an instruction's place in the code.
 */
export function cycleSay(c: VicCycles, line: number, cycle: number, use: VicLineUse | null = null, where: ((at: number) => string | null) | null = null): CycleSay {
  const i = line * CYCLES + cycle, before = c.beam != null && i >= c.beam;
  // the CPU
  const u = cpuCycleAt(c, i);
  let cpu = 'no instruction of the run here yet', here: number | null = null;
  if (u) {
    const inside = u.ctx === 1 ? ', in an IRQ\'s routine' : u.ctx === 2 ? ', in an NMI\'s routine' : '';
    const place = (a: number) => { const w = where?.(a); return w ? ` (${w})` : ''; };
    const what = u.op < 0 ? `${u.ctx === 2 ? 'an NMI' : 'an IRQ'} is taken, to ${hx(u.pc, 4)}${place(u.here)}` : `${u.ins} at ${hx(u.pc, 4)}${place(u.here)}`;
    here = u.here;
    if (u.kind === CYC_HELD) cpu = `stopped by the VIC (BA is low): it waits to go on with cycle ${u.k + 1} of ${u.n} of ${u.op < 0 ? what.replace(' is taken', '\'s sequence') : what}${u.op < 0 ? '' : inside}`;
    else if (u.kind === CYC_INT) cpu = `${what}: cycle ${u.k + 1} of 7, ${INT_ROLES[u.k] ?? 'a read'}`;
    else cpu = `${what}: cycle ${u.k + 1} of ${u.n}, ${cpuCycleRole(u.op, u.k, u.n, u.write)}${inside}`;
  }
  // the VIC's two halves
  const o = i * VIC_WORDS, v0 = c.vic[o], v1 = c.vic[o + 1], v2 = c.vic[o + 2], v3 = c.vic[o + 3], seen = (v3 & VIC_SEEN) !== 0;
  let first = 'not drawn by the VIC of the run yet', second = '';
  const does: string[] = [];
  if (seen) {
    const k1 = v0 & 7, w1 = (v0 >> 3) & 0xffff, b1 = (v0 >> 20) & 0xff, sp = spriteOf(cycle);
    const vc = v2 & 0x3ff, rc = (v2 >> 10) & 7, vmli = (v2 >> 13) & 63, display = (v2 >> 19) & 1, bad = (v2 >> 20) & 1;
    first = k1 === P1_GFX ? `g-access: the ${v0 & P1_BITMAP ? 'bitmap\'s byte' : `character's pixel row ${rc}`} at ${whereText(w1)} is ${hx(b1, 2)}`
      : k1 === P1_IDLE_GFX ? `g-access in idle state: the byte at ${whereText(w1)} is ${hx(b1, 2)}`
      : k1 === P1_REFRESH ? `DRAM refresh: reads ${whereText(w1)}`
      : k1 === P1_POINTER ? `p-access: sprite ${sp?.n ?? '?'}'s pointer at ${whereText(w1)} is ${hx(b1, 2)}`
      : k1 === P1_SPRITE ? `s-access: sprite ${sp?.n ?? '?'}'s second byte at ${whereText(w1)} is ${hx(b1, 2)}`
      : `idle access: reads ${whereText(w1)}`;
    const k2 = v1 & 3, w2 = (v1 >> 2) & 0xffff, b2 = (v1 >> 19) & 0xff, col = (v1 >> 27) & 15;
    second = k2 === P2_SCREEN ? `c-access: the screen's byte at ${whereText(w2)} is ${hx(b2, 2)}, its colour at ${hx(0xd800 + vc, 4)} is ${hx(col, 1)}, into the line buffer's place ${vmli}`
      : k2 === P2_NO_BUS ? `c-access before the VIC has the bus (BA went low less than three cycles ago): it reads $FF, and for the colour ${hx(col, 1)}, the low bits of the byte the CPU is at`
      : k2 === P2_SPRITE ? `s-access: sprite ${sp?.n ?? '?'}'s ${sp?.second ? 'third' : 'first'} byte at ${whereText(w2)} is ${hx(b2, 2)}`
      : u?.kind === CYC_HELD ? 'the CPU\'s, which stands still' : 'the CPU\'s';
    // what changed since the cycle before (the first cycle of the frame kept: nothing to compare with)
    const p2 = i > 0 ? c.vic[o - VIC_WORDS + 2] : v2, p3 = i > 0 ? c.vic[o - VIC_WORDS + 3] : 0;
    const dma = v2 >>> 24, shown = v3 & 0xff, exp = (v3 >> 8) & 0xff, vcbase = (v3 >> 16) & 0x3ff;
    if (cycle === 13) does.push(`VC ← VCBASE (${hx(vc, 3)}), VMLI ← 0`);
    if (p3 & VIC_SEEN) {
      const pdma = p2 >>> 24, prc = (p2 >> 10) & 7, pexp = (p3 >> 8) & 0xff, diff = p2 ^ v2;
      if (prc !== rc) does.push(cycle === 13 ? 'RC ← 0 (a bad line)' : `RC ${prc} → ${rc}`);
      if (((p3 >> 16) & 0x3ff) !== vcbase) does.push(line === 0 && cycle === 0 ? 'VCBASE ← 0 (the frame\'s first line)' : `VCBASE ← VC (${hx(vcbase, 3)})`);
      if (diff & (1 << 20)) { if (bad) does.push(`a bad line: the line's low bits are YSCROLL (${line & 7}), the VIC takes the bus for the screen's 40 bytes`); else if (cycle) does.push('no bad line any more ($D011 was written)'); }
      if (diff & (1 << 19)) does.push(display ? 'display state (a bad line)' : 'idle state (RC was 7)');
      if (diff & (1 << 23) && v2 & (1 << 23)) does.push('DEN is set on line $30: the frame has bad lines');
      if (diff & (1 << 21)) does.push(v2 & (1 << 21) ? 'the vertical border\'s flip-flop is set (the bottom line)' : 'the vertical border\'s flip-flop is cleared (the top line, DEN set)');
      if (diff & (1 << 22)) does.push(v2 & (1 << 22) ? 'the border goes on (its right edge)' : 'the border goes off (its left edge)');
      if (dma & ~pdma) does.push(`${spritesText(dma & ~pdma)}: DMA on (enabled, Y is the line), MCBASE ← 0`);
      if (pdma & ~dma) does.push(`${spritesText(pdma & ~dma)}: DMA off (MCBASE is 63: all 21 rows fetched)`);
      const pshown = p3 & 0xff;
      if (shown & ~pshown) does.push(`${spritesText(shown & ~pshown)}: shown from the next line`);
      if (pshown & ~shown) does.push(`${spritesText(pshown & ~shown)}: not shown any more`);
      if ((pexp & ~exp) & dma) does.push(`${spritesText((pexp & ~exp) & dma)}: Y expansion flip-flop cleared (the row is fetched once more)`);
      if ((exp & ~pexp) & dma & pdma) does.push(`${spritesText((exp & ~pexp) & dma & pdma)}: Y expansion flip-flop set`);
      if (cycle === 15 && pdma & pexp) does.push(`${spritesText(pdma & pexp)}: MCBASE ← MC`);
    }
    if (cycle === 57 && dma) does.push(`${spritesText(dma)}: MC ← MCBASE`);
  }
  // BA
  let ba = '';
  if (use) {
    const low = ((cycle < 32 ? use.lo >>> cycle : use.hi >>> (cycle - 32)) & 1) !== 0;
    ba = !low ? 'high: the CPU runs' : `low for ${cycle >= 11 && cycle <= 53 ? 'the bad line\'s fetches' : 'the sprites\' fetches'}: the CPU stops at its next read`;
  }
  return { line, cycle, before, cpu, here, first, second, does, ba };
}

/** A cycle's words as lines, a label each: its place, the CPU, the two halves, the VIC's counters, BA. */
export function cycleLines(s: CycleSay): [string, string][] {
  const out: [string, string][] = [['Cycle', `line ${s.line}, cycle ${s.cycle} (the timing chart's ${s.cycle + 1} of 63)${s.before ? ' · the frame before' : ''}`], ['CPU', s.cpu], ['VIC ϕ1', s.first]];
  if (s.second) out.push(['ϕ2', s.second]);
  if (s.does.length) out.push(['VIC', s.does.join(' · ')]);
  if (s.ba) out.push(['BA', s.ba]);
  return out;
}
