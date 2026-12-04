/* Where the bytes a load brings end up in the C64's memory (spec 10.7, the timeline of loads): what the CPU reads off
 * the serial bus (CIA 2's port A, $DD00, while a disk drive talks on it) or hears from the tape (CIA 1's interrupt
 * register and timers, the datasette's motor on) is followed through its registers, its carry and memory, as it is
 * loaded, shifted, combined, looked up in a table and stored, to the RAM it is stored in: a fast loader's bytes as
 * much as the KERNAL's, and what a decruncher makes of them right after. A byte is marked, or not ("taint"): an
 * instruction's result is marked when what it was made of was (a table looked up with a marked index too), a store
 * of a marked value marks the byte and is a write of the load. Followed while loads go on: from the first such read
 * to two seconds after the last (ten at the most while marked bytes are still being stored); then everything is
 * unmarked. Branches are not followed (a byte chosen by a branch on a marked one is not marked). */
import { OPCODES, type C64, type Cpu } from '@mimir/sindri';

/** memory the run wrote with bytes of a load: `from`…`upto` (not included), from its first write to its last (the
 *  C64's cycles since the run started), the writes, where the bytes came from and the file being loaded then */
export interface MediaMem {
  at: number; to: number; from: number; upto: number; writes: number;
  source: 'disk' | 'tape';
  file: string | null;
}

/** (Sindri's C64 map: RAM and the zero page's below 2, the I/O area 5) */
const MAP_IO = 5;
/** the C64's cycles in a second (PAL) */
const SECOND = 985_248;
/** how long after the last read of the bus loads are followed, and at the most while marked bytes are still stored */
const QUIET = 2 * SECOND, MOST = 10 * SECOND, STORING = SECOND / 2;
/** a drive that changed its lines on the bus this lately (or with its motor on) is talking: $DD00 is a load's */
const TALKING = SECOND / 10;
/** the memory written kept at the most, and the ones still growing looked at for each write */
const MAX_MEMS = 4000, OPEN = 8;
/** the fewest bytes the timeline shows as memory a load wrote */
const MIN_MEM = 16;

// the addressing modes, and what each instruction does with what it moves
const M_IMP = 0, M_IMM = 1, M_ZP = 2, M_ZPX = 3, M_ZPY = 4, M_ABS = 5, M_ABX = 6, M_ABY = 7, M_IZX = 8, M_IZY = 9, M_OTHER = 10;
const MODES: Record<string, number> = { imp: M_IMP, acc: M_IMP, imm: M_IMM, zp: M_ZP, zpx: M_ZPX, zpy: M_ZPY, abs: M_ABS, abx: M_ABX, aby: M_ABY, izx: M_IZX, izy: M_IZY, ind: M_OTHER, rel: M_OTHER };
const C_NONE = 0, C_LDA = 1, C_LDX = 2, C_LDY = 3, C_LAX = 4, C_STA = 5, C_STX = 6, C_STY = 7, C_SAX = 8, C_LOGIC = 9, C_ADC = 10,
  C_CMP = 11, C_CPX = 12, C_CPY = 13, C_SHIFTA = 14, C_ROTA = 15, C_SHIFTM = 16, C_ROTM = 17, C_SLO = 18, C_RLA = 19, C_SRE = 20,
  C_RRA = 21, C_DCP = 22, C_ISC = 23, C_TAX = 24, C_TAY = 25, C_TXA = 26, C_TYA = 27, C_TSX = 28, C_PHA = 29, C_PLA = 30, C_PHP = 31,
  C_PLP = 32, C_CARRY0 = 33, C_CARRYA = 34, C_SBX = 35, C_ANE = 36, C_LXA = 37, C_JSR = 38, C_RTI = 39, C_BRK = 40;
const CLASSES: Record<string, number> = {
  LDA: C_LDA, LDX: C_LDX, LDY: C_LDY, LAX: C_LAX, LAS: C_LAX, STA: C_STA, STX: C_STX, SHX: C_STX, STY: C_STY, SHY: C_STY, SAX: C_SAX, SHA: C_SAX, TAS: C_SAX,
  ORA: C_LOGIC, AND: C_LOGIC, EOR: C_LOGIC, ADC: C_ADC, SBC: C_ADC, CMP: C_CMP, CPX: C_CPX, CPY: C_CPY,
  ASL: C_SHIFTM, LSR: C_SHIFTM, ROL: C_ROTM, ROR: C_ROTM, SLO: C_SLO, RLA: C_RLA, SRE: C_SRE, RRA: C_RRA, DCP: C_DCP, ISC: C_ISC,
  TAX: C_TAX, TAY: C_TAY, TXA: C_TXA, TYA: C_TYA, TSX: C_TSX, PHA: C_PHA, PLA: C_PLA, PHP: C_PHP, PLP: C_PLP,
  CLC: C_CARRY0, SEC: C_CARRY0, ANC: C_CARRYA, ALR: C_CARRYA, ARR: C_CARRYA, SBX: C_SBX, ANE: C_ANE, LXA: C_LXA, JSR: C_JSR, RTI: C_RTI, BRK: C_BRK,
};
const MODE = Uint8Array.from(OPCODES, o => MODES[o.mode] ?? M_OTHER);
const CLASS = Uint8Array.from(OPCODES, o => {
  const c = CLASSES[o.name] ?? C_NONE;
  // (ASL A and the like work on A)
  if (o.mode === 'acc') return c === C_SHIFTM ? C_SHIFTA : c === C_ROTM ? C_ROTA : c;
  return c;
});

export class LoadFlow {
  /** following bytes now (a read of the bus lately) */
  active = false;
  /** the instruction running now read the bus (set as it reads it: onCiaRead), and from where */
  src = 0;
  private kind: 'disk' | 'tape' = 'disk';
  /** the marks: memory's, and the registers' and the carry's */
  private readonly mem = new Uint8Array(0x10000);
  private a = 0; private x = 0; private y = 0; private c = 0;
  /** the C64's cycle of the last read of the bus and of the last store of a marked byte */
  private lastSrc = 0;
  private lastStore = 0;
  /** the drive's changes of its lines on the bus at the last look, and when they last changed */
  private busSeen = -1;
  private busAt = -Infinity;
  /** the memory written with a load's bytes, the last ones of them still growing */
  readonly mems: MediaMem[] = [];
  private readonly open: MediaMem[] = [];

  /** `c0`: the C64's cycle the run started at; `fileNow`: the file being loaded now from there (null: none known) */
  constructor(private readonly c0: number, private readonly fileNow: (source: 'disk' | 'tape') => string | null) {}

  /** The CPU reads a CIA's register (`a`): a load's byte when it is the serial bus with a drive talking on it, or the
   *  tape's interrupt register or timers with the motor on. */
  ciaRead(m: C64, a: number): void {
    if ((a & 0xff0f) === 0xdd00) {
      const d = m.drive;
      if (!d) return;
      if (d.busChanges !== this.busSeen) { this.busSeen = d.busChanges; this.busAt = m.cycles; }
      if (d.motorOn || m.cycles - this.busAt < TALKING) { this.src = 1; this.kind = 'disk'; }
      return;
    }
    if (a < 0xdd00) {
      const r = a & 0x0f;
      if ((r === 0x0d || (r >= 4 && r < 8)) && m.tape?.motor) { this.src = 1; this.kind = 'tape'; }
    }
  }

  /** After an instruction (at `pc`; `x`, `y`, `s` the registers before it ran): the marks it moved. */
  after(m: C64, cpu: Cpu, pc: number, x: number, y: number, s: number): void {
    const now = m.cycles;
    if (this.src) {
      if (!this.active) { this.active = true; this.a = this.x = this.y = this.c = 0; }
      this.lastSrc = now;
    }
    const src = this.src;
    this.src = 0;
    const op = cpu.lastOp;
    if (op > 0xff) return;
    const cls = CLASS[op];
    if (cls === C_NONE) return;
    const mode = MODE[op], mem = this.mem;
    // the effective address (the registers as they were before the instruction), and the mark of the index used
    let ea = -1, idx = 0;
    if (mode >= M_ZP && mode <= M_IZY) {
      const b1 = m.peek((pc + 1) & 0xffff);
      switch (mode) {
        case M_ZP: ea = b1; break;
        case M_ZPX: ea = (b1 + x) & 0xff; idx = this.x; break;
        case M_ZPY: ea = (b1 + y) & 0xff; idx = this.y; break;
        case M_ABS: ea = b1 | (m.peek((pc + 2) & 0xffff) << 8); break;
        case M_ABX: ea = ((b1 | (m.peek((pc + 2) & 0xffff) << 8)) + x) & 0xffff; idx = this.x; break;
        case M_ABY: ea = ((b1 | (m.peek((pc + 2) & 0xffff) << 8)) + y) & 0xffff; idx = this.y; break;
        case M_IZX: { const p = (b1 + x) & 0xff; ea = m.peek(p) | (m.peek((p + 1) & 0xff) << 8); idx = this.x; break; }
        case M_IZY: ea = ((m.peek(b1) | (m.peek((b1 + 1) & 0xff) << 8)) + y) & 0xffff; idx = this.y; break;
      }
    }
    // what a read brings: the bus's byte, a marked byte of RAM, a table's entry at a marked index
    const ram = ea >= 0 && m.map[ea >> 8] <= 1;
    const at = ram ? mem[ea] : 0;
    const rd = src | at | idx;
    const st = (t: number) => this.store(m, ea, t, now);
    switch (cls) {
      case C_LDA: this.a = mode === M_IMM ? 0 : rd; break;
      case C_LDX: this.x = mode === M_IMM ? 0 : rd; break;
      case C_LDY: this.y = mode === M_IMM ? 0 : rd; break;
      case C_LAX: this.a = this.x = mode === M_IMM ? 0 : rd; break;
      case C_STA: st(this.a); break;
      case C_STX: st(this.x); break;
      case C_STY: st(this.y); break;
      case C_SAX: st(this.a | this.x); break;
      case C_LOGIC: this.a |= rd; break;
      case C_ADC: this.a |= rd | this.c; this.c = this.a; break;
      case C_CMP: this.c = this.a | rd; break;
      case C_CPX: this.c = this.x | rd; break;
      case C_CPY: this.c = this.y | rd; break;
      case C_SHIFTA: this.c = this.a; break;
      case C_ROTA: { const n = this.a; this.a |= this.c; this.c = n; break; }
      case C_SHIFTM: this.c = src | at; break;
      case C_ROTM: { const v = src | at; st(v | this.c); this.c = v; break; }
      case C_SLO: case C_SRE: { const v = src | at; this.c = v; this.a |= v; break; }
      case C_RLA: { const v = src | at, w = v | this.c; st(w); this.c = v; this.a |= w; break; }
      case C_RRA: { const v = src | at, w = v | this.c; st(w); this.a |= w | v; this.c = this.a; break; }
      case C_DCP: this.c = this.a | src | at; break;
      case C_ISC: this.a |= src | at | this.c; this.c = this.a; break;
      case C_TAX: this.x = this.a; break;
      case C_TAY: this.y = this.a; break;
      case C_TXA: this.a = this.x; break;
      case C_TYA: this.a = this.y; break;
      case C_TSX: this.x = 0; break;
      case C_PHA: mem[0x100 + s] = this.a; break;
      case C_PLA: this.a = mem[0x100 + cpu.s]; break;
      case C_PHP: mem[0x100 + s] = this.c; break;
      case C_PLP: this.c = mem[0x100 + cpu.s]; break;
      case C_CARRY0: this.c = 0; break;
      case C_CARRYA: this.c = this.a; break;
      case C_SBX: this.x |= this.a; this.c = this.x; break;
      case C_ANE: this.a |= this.x; break;
      case C_LXA: this.x = this.a; break;
      case C_JSR: mem[0x100 + s] = 0; mem[0x100 + ((s - 1) & 0xff)] = 0; break;
      case C_RTI: this.c = mem[0x100 + ((s + 1) & 0xff)]; break;
      case C_BRK: this.interrupted(s); break;
    }
  }

  /** An interrupt is taken with the stack pointer at `s`: its return address is no load's, the flags it pushes carry
   *  the carry's mark (RTI brings it back). */
  interrupted(s: number): void {
    const mem = this.mem;
    mem[0x100 + s] = 0; mem[0x100 + ((s - 1) & 0xff)] = 0; mem[0x100 + ((s - 2) & 0xff)] = this.c;
  }

  /** a store of a byte marked (`t` 1) or not to `ea`: the byte's mark, and a write of the load (in RAM from $0200) */
  private store(m: C64, ea: number, t: number, now: number): void {
    if (ea < 0 || m.map[ea >> 8] === MAP_IO) return;
    this.mem[ea] = t;
    if (!t) return;
    this.lastStore = now;
    if (ea >= 0x200) this.wrote(ea, now - this.c0);
  }

  /** memory written with a load's byte at `a`: the memory written it is next to (or in) grows, or a new one starts;
   *  two that come to touch are one */
  private wrote(a: number, t: number): void {
    const o = this.open;
    for (let i = o.length - 1; i >= 0; i--) {
      const s = o[i];
      if (s.source !== this.kind || a < s.from - 1 || a > s.upto) continue;
      if (a < s.from) s.from = a; else if (a === s.upto) s.upto = a + 1;
      s.to = t; s.writes++;
      for (let j = o.length - 1; j >= 0; j--) {
        const u = o[j];
        if (u === s || u.source !== s.source || u.upto < s.from || u.from > s.upto) continue;
        s.from = Math.min(s.from, u.from); s.upto = Math.max(s.upto, u.upto); s.at = Math.min(s.at, u.at); s.writes += u.writes; s.file ??= u.file;
        // (the one taken in is left out of the timeline)
        u.writes = 0;
        o.splice(j, 1);
        break;
      }
      return;
    }
    if (this.mems.length >= MAX_MEMS) return;
    const s: MediaMem = { at: t, to: t, from: a, upto: a + 1, writes: 1, source: this.kind, file: this.fileNow(this.kind) };
    this.mems.push(s);
    o.push(s);
    if (o.length > OPEN) o.shift();
  }

  /** Looked at on each raster line: two seconds after the last read of the bus (ten while marked bytes are still being
   *  stored), loads are no longer followed and nothing is marked. */
  sample(m: C64): void {
    if (!this.active) return;
    const now = m.cycles, quiet = now - this.lastSrc;
    if (quiet < QUIET || (quiet < MOST && now - this.lastStore < STORING)) return;
    this.active = false;
    this.mem.fill(0);
    this.a = this.x = this.y = this.c = 0;
    this.open.length = 0;
  }

  /** the memory written with loads' bytes, as the timeline shows it: 16 bytes or more (a variable a loader keeps the
   *  bus's bits in, or the tape's interrupt register, is not where a load went) */
  memsNow(): MediaMem[] { return this.mems.filter(s => s.writes > 0 && s.upto - s.from >= MIN_MEM); }
}
