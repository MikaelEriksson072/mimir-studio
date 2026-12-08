/* 8.9b Routine names from what the code does. A routine nobody has named (`sub_1234`, `fx_1234` …) gets a name from its
 * code where the code says it plainly: a loop that fills the screen is `clear_screen`, one that copies bytes from one
 * place to another `copy_mem`, a loop on $d012 `wait_raster`. Precision comes first, since a wrong name misleads more
 * than an address does: a routine is named only when it does that thing and little else (no call to another routine, no
 * other loop, a few instructions around it), and otherwise keeps its address name. The user's names win (the listing
 * gives a routine its address name again where the user gave its name to another one), and so do the routines known
 * from other projects (spec 10.5), which are suggested over these. */
import type { Ctx } from './context';
import { findBlock, type Classification } from './classify';
import type { Addr, Block, EntryKind, LabelInfo, MemConfigInfo, MusicInfo, VicEvidence } from '../types';
import { OPC, type AddrMode, type Flow } from '../cpu/opcodes';
import { ioVisible } from '../c64/memconfig';
import { CHAR_OUT, printLoop } from './strings';
import { $2, $4, h4 } from '../util/hex';

/** One instruction of a routine. */
interface Ins { a: Addr; mn: string; mode: AddrMode; len: number; flow: Flow; v: number | null; t: Addr | null }
/** A loop: the instructions from the target of a branch (or JMP) back to the branch, in address order. */
interface Loop { head: Addr; tail: Addr; ins: Ins[] }
/** A routine: the instructions its paths run through from its start to its RTS (or RTI), not into the routines it
 *  calls. `calls`: the routines it calls (a JMP to another routine's start is one, as a JSR is). */
interface Body {
  start: Addr;
  ins: Ins[];
  at: Map<Addr, Ins>;
  /** the branches and jumps into each address, from where */
  into: Map<Addr, Addr[]>;
  loops: Loop[];
  calls: Addr[];
}

/** A name for the routine at `addr`, and why (said in the Inspector's Why). */
export interface RoutineName { addr: Addr; name: string; why: string }

/** At most this many instructions in a routine that is named by what it does. */
const MAX_INS = 64;
/** the entry kinds whose address names are given way: a JSR target, a jump table's target, a guess, the user's entry
 *  point, one a run found (not the start, an interrupt handler, whose names say what they are) */
const NAMED_KINDS: ReadonlySet<EntryKind> = new Set<EntryKind>(['sub', 'ptr', 'guess', 'user', 'ran']);
const PREFIX: Partial<Record<EntryKind, string>> = { sub: 'sub', ptr: 'fx', guess: 'code', user: 'code', ran: 'ran' };

type R = 'A' | 'X' | 'Y';
const WRITES: Record<R, ReadonlySet<string>> = {
  A: new Set(['LDA', 'TXA', 'TYA', 'PLA', 'ADC', 'SBC', 'AND', 'ORA', 'EOR', 'LAX', 'SLO', 'RLA', 'SRE', 'RRA', 'ISC', 'ANC', 'ALR', 'ARR', 'XAA', 'LAS']),
  X: new Set(['LDX', 'TAX', 'TSX', 'INX', 'DEX', 'LAX', 'AXS', 'LAS']),
  Y: new Set(['LDY', 'TAY', 'INY', 'DEY']),
};
const SHIFTS = new Set(['ASL', 'LSR', 'ROL', 'ROR']);
const writesReg = (i: Ins, r: R): boolean => i.flow === 'jsr' || WRITES[r].has(i.mn) || (r === 'A' && SHIFTS.has(i.mn) && i.mode === 'acc');
/** instructions that use what A holds */
const READS_A = new Set(['STA', 'CMP', 'PHA', 'TAX', 'TAY', 'ADC', 'SBC', 'AND', 'ORA', 'EOR', 'BIT', 'SAX']);
const readsA = (i: Ins): boolean => READS_A.has(i.mn) || (SHIFTS.has(i.mn) && i.mode === 'acc');
const STORES = new Set(['STA', 'STX', 'STY', 'SAX']);
const isStore = (i: Ins) => STORES.has(i.mn);
/** an instruction that changes memory: a store or a read-modify-write */
const changesMem = (i: Ins) => isStore(i) || (i.mode !== 'acc' && i.mode !== 'imp' && ['ASL', 'LSR', 'ROL', 'ROR', 'INC', 'DEC', 'SLO', 'RLA', 'SRE', 'RRA', 'DCP', 'ISC'].includes(i.mn));
const indexed = (m: AddrMode) => m === 'abx' || m === 'aby' || m === 'izy' || m === 'zpx' || m === 'zpy' || m === 'izx';
const reads = (i: Ins, a: Addr) => i.t === a && (i.mode === 'abs' || i.mode === 'zp') && !isStore(i) && i.flow === 'seq';
/** the register an indexed instruction counts with */
const indexOf = (i: Ins): R | null => (i.mode === 'abx' || i.mode === 'zpx' ? 'X' : i.mode === 'aby' || i.mode === 'zpy' || i.mode === 'izy' ? 'Y' : null);

/** The routine that starts at `start`, or null when it is not one to read: an indirect jump, a BRK, code that is not
 *  there, more than MAX_INS instructions. */
function bodyOf(ctx: Ctx, start: Addr, isRoutine: (a: Addr) => boolean): Body | null {
  const { mem, insLen } = ctx;
  const at = new Map<Addr, Ins>(), into = new Map<Addr, Addr[]>(), calls: Addr[] = [], backs: [Addr, Addr][] = [];
  const edge = (from: Addr, to: Addr) => { const l = into.get(to); if (l) l.push(from); else into.set(to, [from]); if (to <= from) backs.push([from, to]); };
  const work: Addr[] = [start];
  while (work.length) {
    let pc = work.pop()!;
    for (;;) {
      if (at.has(pc)) break;
      if (pc > 0xffff || !insLen[pc] || at.size >= MAX_INS) return null;
      const o = OPC[mem[pc]];
      if (pc + o.len > 0x10000) return null;
      const v = o.len === 2 ? mem[pc + 1] : o.len === 3 ? mem[pc + 1] | (mem[pc + 2] << 8) : null;
      const t = o.mode === 'rel' ? (pc + 2 + ((mem[pc + 1] ^ 0x80) - 0x80)) & 0xffff : v != null && o.mode !== 'imm' ? v : null;
      at.set(pc, { a: pc, mn: o.mn, mode: o.mode, len: o.len, flow: o.flow, v, t });
      const next = pc + o.len;
      if (o.flow === 'ret') break;
      if (o.flow === 'jmpi' || o.flow === 'brk' || o.flow === 'jam') return null;
      if (o.flow === 'jmp') {
        // a JMP to another routine is a call that does not come back; one inside goes on there
        if (t !== start && (isRoutine(t!) || !insLen[t!])) { calls.push(t!); break; }
        edge(pc, t!); pc = t!; continue;
      }
      if (o.flow === 'br') { edge(pc, t!); work.push(t!); }
      if (o.flow === 'jsr') calls.push(t!);
      pc = next;
    }
  }
  const ins = [...at.values()].sort((x, y) => x.a - y.a);
  const loops = backs.map(([from, to]): Loop => ({ head: to, tail: from, ins: ins.filter(i => i.a >= to && i.a <= from) }));
  return { start, ins, at, into, loops, calls };
}

/** Where a register's value comes from at an instruction. */
type Src =
  | { k: 'imm'; v: number }
  | { k: 'mem'; t: Addr }
  | { k: 'idx'; i: Ins }
  | { k: 'in' }
  | { k: 'other'; i?: Ins };

/** The instruction before `a` that runs into it (not a JMP, RTS or RTI). */
const prevOf = (b: Body, a: Addr): Ins | undefined => {
  for (let n = 1; n <= 3; n++) { const i = b.at.get(a - n); if (i && i.len === n) return i.flow === 'jmp' || i.flow === 'ret' ? undefined : i; }
  return undefined;
};

/** Where register `r` gets its value before the instruction at `at`, walking back along the code: an immediate, a
 *  read of memory, an indexed read, the value the routine is called with ('in'), or something else. A loop that writes
 *  it on the way back, or a path into it past a write, leaves it unknown ('other'). `outside`: loops whose branches back
 *  are not followed (their start's value is the one they are entered with). */
function srcOf(b: Body, at: Addr, r: R, outside: readonly Loop[] = []): Src {
  const back = (a: Addr, from: Addr) => outside.some(O => a === O.head && from === O.tail);
  let a = at;
  for (let guard = 0; guard < MAX_INS + 4; guard++) {
    for (const from of b.into.get(a) ?? []) {
      if (back(a, from)) continue;
      // another path comes in here: from after (a loop) or from before (past the instructions between)
      const lo = Math.min(a, from), hi = Math.max(a, from);
      for (const i of b.ins) if (i.a >= lo && i.a <= hi && i.a !== from && writesReg(i, r)) return { k: 'other' };
    }
    const p = prevOf(b, a);
    if (!p) {
      if (a === b.start) return { k: 'in' };
      // reached only by jumps: one from before
      const fs = (b.into.get(a) ?? []).filter(f => !back(a, f));
      if (fs.length !== 1 || fs[0] >= a) return { k: 'other' };
      a = fs[0];
      continue;
    }
    if (writesReg(p, r)) return defOf(b, p, r);
    a = p.a;
  }
  return { k: 'other' };
}

/** what an instruction that writes `r` puts there */
function defOf(b: Body, i: Ins, r: R): Src {
  if (i.flow === 'jsr') return { k: 'other', i };
  if (i.mn === 'LD' + r || (i.mn === 'LAX' && r !== 'Y')) {
    if (i.mode === 'imm') return { k: 'imm', v: i.v! };
    if (i.mode === 'abs' || i.mode === 'zp') return { k: 'mem', t: i.t! };
    if (indexed(i.mode)) return { k: 'idx', i };
  }
  // a transfer: the other register's value
  const from: R | null = i.mn === 'TXA' ? 'X' : i.mn === 'TYA' ? 'Y' : i.mn === 'TAX' || i.mn === 'TAY' ? 'A' : null;
  if (from) { const s = srcOf(b, i.a, from); return s.k === 'imm' || s.k === 'in' ? s : { k: 'other', i }; }
  return { k: 'other', i };
}

/** How an index register counts in a loop: the values it has at the loop's start (`lo` to `hi`), and the INX/DEX (INY,
 *  DEY) that steps it. */
interface Count { lo: number; hi: number; step: Ins; up: boolean }

/** How an index register runs through a loop that counts it up or down by one and ends where it wraps, goes negative
 *  or meets a compare; null when it is not such a count. A loop around it that starts it again (the same start, and
 *  this one ends it at the value it starts with) is no other count. */
function indexRange(b: Body, L: Loop, r: R): Count | null {
  const steps = L.ins.filter(i => writesReg(i, r));
  if (steps.length !== 1 || (steps[0].mn !== 'IN' + r && steps[0].mn !== 'DE' + r)) return null;
  const step = steps[0], up = step.mn === 'IN' + r;
  const outer = b.loops.filter(O => O !== L && O.head === L.head && O.tail > L.tail && !O.ins.some(i => !L.ins.includes(i) && writesReg(i, r)));
  const s0 = srcOf(b, L.head, r, [L, ...outer]);
  if (s0.k !== 'imm') return null;
  const v0 = s0.v, br = b.at.get(L.tail)!;
  if (br.flow !== 'br') return null;
  const flags = prevOf(b, L.tail);
  if (!flags) return null;
  /** the values at the loop's start, and the one it leaves the loop with */
  let g: [number, number] | null = null, end = -1;
  if (flags === step) {
    if (br.mn === 'BNE') { g = up ? [v0, 255] : v0 ? [1, v0] : [0, 255]; end = 0; }
    else if (br.mn === 'BPL' && !up && v0 < 0x80) { g = [0, v0]; end = 0xff; }
    else if (br.mn === 'BPL' && up && v0 < 0x80) { g = [v0, 0x7f]; end = 0x80; }
  } else if (flags.mn === 'CP' + r && flags.mode === 'imm') {
    const n = flags.v!;
    if (up && (br.mn === 'BNE' || br.mn === 'BCC') && n > v0) { g = [v0, n - 1]; end = n; }
    else if (!up && br.mn === 'BNE' && n < v0) { g = [n + 1, v0]; end = n; }
    // (down to 0: DEX / CPX #$FF / BNE)
    else if (!up && br.mn === 'BNE' && n === 0xff && v0 < 0xff) { g = [0, v0]; end = n; }
    else if (!up && br.mn === 'BCS' && n <= v0 && n > 0) { g = [n, v0]; end = n - 1; }
  }
  if (!g || (outer.length && end !== v0)) return null;
  return { lo: g[0], hi: g[1], step, up };
}

/** How many times a loop runs, by its count in X or Y: null when that is not plain. */
const timesOf = (b: Body, L: Loop): number | null => {
  for (const r of ['X', 'Y'] as const) { const g = indexRange(b, L, r); if (g) return g.hi - g.lo + 1; }
  return null;
};

/** The address a zero-page pointer has when the loop starts: both bytes stored from immediates before it. */
function pointerAt(b: Body, L: Loop, zp: Addr): number | null {
  let lo: number | null = null, hi: number | null = null;
  for (const i of b.ins) {
    if (i.a >= L.head || !isStore(i) || (i.t !== zp && i.t !== zp + 1) || i.mode !== 'zp') continue;
    const s = srcOf(b, i.a, i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A');
    const v = s.k === 'imm' ? s.v : null;
    if (i.t === zp) lo = v; else hi = v;
  }
  return lo != null && hi != null ? lo | (hi << 8) : null;
}

/** The address an instruction's operand has when the loop starts: as loaded, or what the routine stores into its bytes
 *  before the loop (self-modifying code that sets where a copy goes); null when such a store's value is not an
 *  immediate. */
function operandAt(b: Body, L: Loop, i: Ins): number | null {
  let lo = i.t! & 0xff, hi = i.t! >> 8;
  for (const s of b.ins) {
    if (s.a >= L.head || !isStore(s) || (s.t !== i.a + 1 && !(s.t === i.a + 2 && i.len === 3)) || (s.mode !== 'abs' && s.mode !== 'zp')) continue;
    const v = srcOf(b, s.a, s.mn === 'STX' ? 'X' : s.mn === 'STY' ? 'Y' : 'A');
    if (v.k !== 'imm' || i.len !== 3) return null;
    if (s.t === i.a + 1) lo = v.v; else hi = v.v;
  }
  return lo | (hi << 8);
}

/** The high byte of a zero-page pointer when the loop starts, where it is stored from an immediate before it. */
function pointerHi(b: Body, L: Loop, zp: Addr): number | null {
  let hi: number | null = null;
  for (const i of b.ins) {
    if (i.a >= L.head || !isStore(i) || i.t !== zp + 1 || i.mode !== 'zp') continue;
    const s = srcOf(b, i.a, i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A');
    hi = s.k === 'imm' ? s.v : null;
  }
  return hi;
}

/** The bytes an indexed store (or load) in a loop reaches, as [first, last]; null when the loop's count is not plain.
 *  A loop around it that steps the page (INC of the pointer's high byte, or of the instruction's own high byte) and
 *  counts gives the pages. */
function reach(b: Body, L: Loop, i: Ins): [number, number] | null {
  const r = indexOf(i);
  if (!r) return null;
  const c = indexRange(b, L, r);
  if (!c) return null;
  // (a store after the step has the value after it)
  const d = i.a > c.step.a ? (c.up ? 1 : -1) : 0;
  const g = [c.lo + d, c.hi + d];
  const base = i.mode === 'izy' ? pointerAt(b, L, i.t!) : operandAt(b, L, i);
  if (base == null) return null;
  const page = i.mode === 'izy' ? i.t! + 1 : i.a + 2;
  let pages = 1;
  const outer = b.loops.find(O => O !== L && O.head <= L.head && O.tail >= L.tail && O.ins.some(x => x.mn === 'INC' && x.t === page && !L.ins.includes(x)));
  if (outer) {
    const n = timesOf(b, outer);
    if (n == null) return null;
    pages = n;
  }
  return [base + g[0], base + (pages - 1) * 256 + g[1]];
}

/** how many of the addresses from `s` to `e` (not including it) the ranges reach */
function covered(ranges: readonly [number, number][], s: number, e: number): number {
  let n = 0;
  for (let a = s; a < e; a++) if (ranges.some(([x, y]) => a >= x && a <= y)) n++;
  return n;
}

const rangeText = (g: [number, number]) => `${$4(g[0])}-${$4(Math.min(g[1], 0xffff))}`;
/** what a store writes, said */
const valText = (s: Src) => (s.k === 'imm' ? $2(s.v) : 'the value it is called with');

/** What the rules know of the program. */
interface Facts {
  ctx: Ctx;
  blocks: readonly Block[];
  screens: Addr[];
  bitmaps: Addr[];
  music: readonly MusicInfo[];
  /** whether I/O is seen at $d000-$dfff by the instruction at `pc` */
  io: (pc: Addr) => boolean;
}

const COLOR_RAM = 0xd800;
const SID = 0xd400;

/** A fill: loops that store the same value (an immediate, or what the routine is called with) through an index. */
function fillName(f: Facts, b: Body): { name: string; why: string } | null {
  if (!b.loops.length || b.calls.length || b.ins.length > 40) return null;
  const fills: { i: Ins; s: Src; g: [number, number] | null }[] = [];
  for (const L of b.loops) {
    for (const i of L.ins) {
      if (i.flow === 'jsr') return null;
      if (!changesMem(i)) continue;
      // stepping a pointer's page or a store's own high byte
      if (i.mn === 'INC' && b.loops.some(K => K.ins.some(x => (x.mode === 'izy' && x.t! + 1 === i.t) || (x.a + 2 === i.t && indexed(x.mode))))) continue;
      const r = indexOf(i);
      if (!isStore(i) || !r || i.mn === 'SAX') return null;
      const s = srcOf(b, i.a, i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A');
      if (s.k !== 'imm' && !(s.k === 'in' && i.mn === 'STA')) return null;
      // the inner loop the store is in counts its index
      const inner = b.loops.filter(K => K.ins.includes(i)).sort((x, y) => x.ins.length - y.ins.length)[0];
      if (!inner.ins.some(x => x.mn === 'IN' + r || x.mn === 'DE' + r)) return null;
      if (!fills.some(x => x.i === i)) fills.push({ i, s, g: reach(b, inner, i) });
    }
    // a loop that reads memory through an index copies, not fills
    if (L.ins.some(i => !changesMem(i) && indexed(i.mode) && i.mn !== 'INC' && i.mn !== 'DEC')) return null;
  }
  if (!fills.length) return null;
  // around the loops: setting up (loads, pointers, colours), no more than a few stores
  const others = b.ins.filter(i => changesMem(i) && !fills.some(x => x.i === i) && !b.loops.some(L => L.ins.includes(i)));
  if (others.length > 4) return null;
  const ranges = fills.map(x => x.g).filter((g): g is [number, number] => !!g);
  const known = fills.every(x => x.g);
  const io = (g: [number, number]) => g[0] <= 0xdfff && g[1] >= 0xd000;
  // (a pointer set to the I/O registers' page: not memory)
  if (fills.some(x => x.i.mode === 'izy' && intoIo(f, b, x.i))) return null;
  // the screen, or the screen and colour RAM, and nothing else
  const inside = (g: [number, number] | null, s: number, n: number) => !!g && g[0] >= s && g[1] < s + n;
  for (const s of f.screens) {
    if (covered(ranges, s, s + 1000) < 960) continue;
    if (!fills.every(x => inside(x.g, s, 0x400) || inside(x.g, COLOR_RAM, 0x400))) break;
    const onScreen = fills.filter(x => x.g && x.g[0] < s + 1000 && x.g[1] >= s);
    const space = onScreen.every(x => x.s.k === 'imm' && x.s.v === 0x20);
    const color = covered(ranges, COLOR_RAM, COLOR_RAM + 1000) >= 960;
    return { name: space ? 'clear_screen' : 'fill_screen',
      why: `its loop stores ${valText(onScreen[0].s)} to the screen at ${$4(s)}-${$4(s + 999)}${color ? ' and to colour RAM' : ''}` };
  }
  if (known && ranges.every(g => g[0] >= COLOR_RAM && g[1] <= 0xdbff) && covered(ranges, COLOR_RAM, COLOR_RAM + 1000) >= 960)
    return { name: 'fill_colour_ram', why: `its loop stores ${valText(fills[0].s)} to colour RAM, $d800-$dbe7` };
  if (known && ranges.every(g => g[0] >= SID && g[1] <= SID + 0x1f) && covered(ranges, SID, SID + 0x15) >= 0x15 && fills.every(x => x.s.k === 'imm' && x.s.v === 0))
    return { name: 'clear_sid', why: `its loop stores $00 to the SID's registers, ${rangeText([Math.min(...ranges.map(g => g[0])), Math.max(...ranges.map(g => g[1]))])}` };
  for (const s of f.bitmaps) {
    if (covered(ranges, s, s + 8000) < 7680) continue;
    if (!fills.every(x => inside(x.g, s, 0x2000))) break;
    const zero = fills.every(x => x.s.k === 'imm' && x.s.v === 0);
    return { name: zero ? 'clear_bitmap' : 'fill_bitmap', why: `its loop stores ${valText(fills[0].s)} to the bitmap at ${$4(s)}-${$4(s + 7999)}` };
  }
  // memory, not I/O
  if (ranges.some(io) || fills.some(x => !x.g && x.i.mode !== 'izy' && x.i.t! >= 0xd000 && x.i.t! < 0xe000)) return null;
  // spaces over the 1000 bytes of a screen's place (a kilobyte's start) that the program shows by a $d018 not seen
  if (fills.every(x => x.s.k === 'imm' && x.s.v === 0x20))
    for (const s of new Set(ranges.flatMap(g => [g[0] & ~0x3ff, (g[0] + 0x3ff) & ~0x3ff])))
      // (not the zero page, nor where the VIC sees the character ROM)
      if (s && (s & 0x7000) !== 0x1000 && covered(ranges, s, s + 1000) >= 960
        && !f.blocks.some(k => (k.type === 'charset' || k.type === 'bitmap') && k.start < s + 1000 && k.end > s)) return { name: 'clear_screen', why: `its loop stores $20 (a space) to ${$4(s)}-${$4(s + 999)}, the 1000 bytes of a screen` };
  // (the bytes reached, each once; where a fill's reach is not plain, from where the known ones start)
  const lo = ranges.length ? Math.min(...ranges.map(g => g[0])) : 0;
  const n = ranges.length ? covered(ranges, lo, Math.max(...ranges.map(g => g[1])) + 1) : 0;
  const through = (i: Ins) => `${$4(i.t!).replace(/^\$00/, '$')},${indexOf(i)!.toLowerCase()}`;
  const where = known && ranges.length === 1 ? rangeText(ranges[0]) : known ? `${n} bytes from ${$4(lo)}` : ranges.length ? `the bytes from ${$4(lo)} on`
    : fills[0].i.mode === 'izy' ? 'the bytes a pointer points at' : `the bytes through ${through(fills[0].i)}`;
  const vals = [...new Set(fills.map(x => valText(x.s)))];
  return { name: 'fill_mem', why: `its loop stores ${vals.length > 1 ? vals.join(' and ') : vals[0]} to ${where}` };
}

/** an indirect store whose pointer's high byte is set to the I/O registers' page ($d000-$d7ff, $dc00-$dfff) where
 *  they are seen */
function intoIo(f: Facts, b: Body, i: Ins): boolean {
  const L = b.loops.filter(K => K.ins.includes(i)).sort((x, y) => x.ins.length - y.ins.length)[0];
  const hi = L ? pointerHi(b, L, i.t!) : null;
  return hi != null && hi >= 0xd0 && hi <= 0xdf && !(hi >= 0xd8 && hi <= 0xdb) && f.io(i.a);
}

/** A copy: loops that load a byte through an index and store it through the same index elsewhere. */
function copyName(f: Facts, b: Body): { name: string; why: string } | null {
  if (!b.loops.length || b.calls.length || b.ins.length > 48) return null;
  const copies: { load: Ins; store: Ins; from: [number, number] | null; to: [number, number] | null }[] = [];
  const consts: Ins[] = [];
  for (const L of b.loops) for (const i of L.ins) {
    if (i.flow === 'jsr') return null;
    if (!changesMem(i) || copies.some(c => c.store === i) || consts.includes(i)) continue;
    if (i.mn === 'INC' && b.loops.some(K => K.ins.some(x => (x.mode === 'izy' && x.t! + 1 === i.t) || (x.a + 2 === i.t && indexed(x.mode))))) continue;
    const r = indexOf(i);
    if (i.mn !== 'STA' || !r) return null;
    const s = srcOf(b, i.a, 'A');
    // a constant beside the copy (a colour for the text)
    if (s.k === 'imm') { consts.push(i); continue; }
    if (s.k !== 'idx' || indexOf(s.i) !== r || !L.ins.includes(s.i) || (s.i.mode === 'izy') !== (i.mode === 'izy')) return null;
    if (s.i.mn !== 'LDA') return null;
    const inner = b.loops.filter(K => K.ins.includes(i)).sort((x, y) => x.ins.length - y.ins.length)[0];
    copies.push({ load: s.i, store: i, from: reach(b, inner, s.i), to: reach(b, inner, i) });
  }
  if (!copies.length || consts.length > copies.length) return null;
  // a constant only beside a copy, in its loop: a loop of its own that fills is another job
  const loopOf = (i: Ins) => b.loops.filter(K => K.ins.includes(i)).sort((x, y) => x.ins.length - y.ins.length)[0];
  if (consts.some(k => !copies.some(c => loopOf(c.store) === loopOf(k)))) return null;
  // (a pointer set to the I/O registers' page: not memory; through the same pointer it reads: a shift, not a copy)
  if (copies.some(c => c.store.mode === 'izy' && (intoIo(f, b, c.store) || c.load.t === c.store.t))) return null;
  const others = b.ins.filter(i => changesMem(i) && !copies.some(c => c.store === i) && !consts.includes(i) && !b.loops.some(L => L.ins.includes(i)));
  if (others.length > 3) return null;
  // (where the routine sets an operand before the loop, the address it sets)
  const base = (i: Ins) => (i.mode === 'izy' ? null : operandAt(b, loopOf(i), i));
  const c0 = copies[0], fb = base(c0.load), tb = base(c0.store);
  const onScreen = (a: Addr | null) => a != null && (f.screens.some(s => a >= s && a < s + 1000) || (a >= COLOR_RAM && a < COLOR_RAM + 1000));
  // a row or the screen moved by a character or a row: a scroll
  if (copies.every(c => base(c.load) != null && base(c.store) != null && onScreen(base(c.store)) && onScreen(base(c.load)))) {
    const d = new Set(copies.map(c => base(c.store)! - base(c.load)!));
    if (d.size === 1) {
      const k = [...d][0];
      const dir = k === -1 ? 'left' : k === 1 ? 'right' : k === -40 ? 'up' : k === 40 ? 'down' : null;
      const colour = (c: { store: Ins }) => base(c.store)! >= COLOR_RAM;
      const what = copies.every(colour) ? 'colour RAM' : copies.some(colour) ? "the screen's characters and colours" : "the screen's characters";
      if (dir) return { name: `scroll_${dir}`, why: `its loop moves ${what} ${k === -1 || k === 1 ? 'a column' : 'a row'} ${dir}: ${$4(fb!)},${indexOf(c0.load)!.toLowerCase()} to ${$4(tb!)},${indexOf(c0.store)!.toLowerCase()}` };
    }
    return null;
  }
  // text to the screen
  if (fb != null && tb != null && findBlock(f.blocks, fb)?.type === 'text' && onScreen(tb) && copies.length === 1)
    return { name: 'print_text', why: `its loop copies the text at ${$4(fb)} to the screen at ${$4(tb)}` };
  // the character ROM to RAM
  const port = b.ins.some(i => isStore(i) && i.t === 0x01 && i.mode === 'zp');
  if (fb != null && fb >= 0xd000 && fb < 0xe000 && port && copies.every(c => base(c.load) != null && base(c.load)! >= 0xd000 && base(c.load)! < 0xe000))
    return { name: 'copy_charset', why: `it banks in the character ROM ($01) and its loop copies ${c0.from ? rangeText(c0.from) : $4(fb)} to ${c0.to ? rangeText(c0.to) : tb != null ? $4(tb) : 'RAM'}` };
  // bytes from one place to another, in RAM: not into the I/O registers, not over themselves (a shift)
  for (const c of copies) {
    const to = c.to ?? (base(c.store) != null ? [base(c.store)!, base(c.store)!] as [number, number] : null);
    if (to && to[0] <= 0xdfff && to[1] >= 0xd000 && !(to[0] >= COLOR_RAM && to[1] <= 0xdbff)) return null;
    const a = base(c.load), t = base(c.store);
    if (a != null && t != null && Math.abs(a - t) < 0x100 && Math.abs(a - t) <= (c.from ? c.from[1] - c.from[0] : 0xff)) return null;
  }
  return { name: 'copy_mem', why: `its loop copies ${copies.length > 1 ? `${copies.length} areas, ` : ''}${c0.from ? rangeText(c0.from) : fb != null ? `from ${$4(fb)}` : 'the bytes a pointer points at'} to ${c0.to ? rangeText(c0.to) : tb != null ? $4(tb) : 'where another points'}` };
}

/** A loop that prints a string through CHROUT (or the editor's or BASIC's output), or a call of STROUT. */
function printName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.ins.length > 40) return null;
  const outs = b.calls.filter(c => CHAR_OUT.has(c));
  if (b.calls.some(c => !CHAR_OUT.has(c) && c !== 0xab1e)) return null;
  if (outs.length && b.loops.length) {
    // every loop prints (a loop that fills or copies too: the routine draws a screen, more than a text), and nothing
    // else is written but a colour or two
    let text: { t: Addr | null } | null = null;
    for (const L of b.loops) {
      if (L.ins.some(changesMem) || !L.ins.some(i => i.flow === 'jsr' && CHAR_OUT.has(i.t!))) return null;
      const load = L.ins.find(i => i.mn === 'LDA' && indexed(i.mode) && i.mode !== 'izx' && printLoop(f.ctx, i.a));
      if (!load) return null;
      text ??= { t: load.mode === 'izy' ? null : load.t! };
    }
    if (b.ins.filter(changesMem).length > 3 || !text) return null;
    return { name: 'print_text', why: `its loop prints ${text.t != null ? `the text at ${$4(text.t)}` : 'a string'} through ${CHAR_OUT.get(outs[0])}` };
  }
  // STROUT with the address of a string in the program: a message printed
  if (!b.loops.length && b.calls.length && b.calls.every(c => c === 0xab1e) && b.ins.length <= 12) {
    const call = b.ins.find(i => i.flow === 'jsr' || (i.flow === 'jmp' && i.t === 0xab1e))!;
    const lo = srcOf(b, call.a, 'A'), hi = srcOf(b, call.a, 'Y');
    if (lo.k !== 'imm' || hi.k !== 'imm') return null;
    const t = lo.v | (hi.v << 8);
    if (!f.ctx.loaded(t) || f.ctx.insLen[t]) return null;
    return { name: 'print_text', why: `it prints the text at ${$4(t)} through STROUT ($ab1e)` };
  }
  return null;
}

/** I/O registers read in a polling loop: the raster ($d011, $d012). */
function waitName(f: Facts, b: Body): { name: string; why: string } | null {
  if (!b.loops.length || b.ins.length > 16) return null;
  const pollsAt = (L: Loop, regs: readonly Addr[]) => L.ins.filter(i => i.t != null && regs.includes(i.t) && i.mode === 'abs' && !isStore(i) && f.io(i.a));
  // the raster
  if (!b.calls.length && !b.ins.some(changesMem) && b.loops.every(L => pollsAt(L, [0xd011, 0xd012]).length)) {
    const p = pollsAt(b.loops[0], [0xd011, 0xd012])[0], next = b.ins.find(i => i.a > p.a);
    const what = p.t === 0xd012 ? '$d012 (the raster line)' : "$d011 (the raster line's top bit)";
    // the polls in a loop that counts: lines or frames waited, a delay
    const counter = b.loops.find(L => L.ins.some(i => ['INX', 'DEX', 'INY', 'DEY'].includes(i.mn)));
    if (counter) {
      const n = timesOf(b, counter);
      return { name: 'raster_delay', why: `it reads ${what} in a loop that counts${n ? ` ${n} times` : ''}: a delay of raster lines or frames` };
    }
    // the line it waits for: CMP #n after the read, or CPX/CPY/CMP $d012 with the register set to an immediate
    const r: R | null = p.mn === 'CMP' ? 'A' : p.mn === 'CPX' ? 'X' : p.mn === 'CPY' ? 'Y' : null;
    const s = r && p.t === 0xd012 ? srcOf(b, p.a, r) : null;
    // (LDA $d012 / BNE back: until line 0)
    const v = s?.k === 'imm' ? s.v : p.t === 0xd012 && p.mn === 'LDA' && next && next.mn === 'CMP' && next.mode === 'imm' ? next.v!
      : p.t === 0xd012 && p.mn === 'LDA' && next && next.mn === 'BNE' && next.t! <= p.a ? 0 : null;
    return { name: 'wait_raster', why: `it reads ${what} in a loop${v != null ? ` until it is ${$2(v)}` : ''}` };
  }
  // a key: GETIN in a loop, or the keyboard buffer's count
  const stores = b.ins.filter(changesMem);
  if (stores.every(i => i.t === 0xc6 && isStore(i)) && b.loops.length === 1) {
    const L = b.loops[0];
    if (b.calls.every(c => c === 0xffe4) && L.ins.some(i => i.flow === 'jsr' && i.t === 0xffe4)) return { name: 'wait_key', why: 'it calls GETIN ($ffe4) in a loop until a key comes' };
    if (!b.calls.length && L.ins.some(i => (i.t === 0xc6 || i.t === 0xcb || i.t === 0xc5) && i.mode === 'zp' && !isStore(i))) return { name: 'wait_key', why: `it reads ${L.ins.find(i => (i.t === 0xc6 || i.t === 0xcb || i.t === 0xc5) && !isStore(i))!.t === 0xc6 ? "the keyboard buffer's count ($c6)" : 'the key pressed ($cb)'} in a loop` };
  }
  // fire or space: bit 4 of $dc00 or $dc01 polled
  if (!b.calls.length && !stores.length && b.loops.length <= 2) {
    const ports = new Set<Addr>();
    let press = false;
    for (const L of b.loops) {
      const ps = pollsAt(L, [0xdc00, 0xdc01]);
      if (!ps.length) return null;
      // bit 4 tested: AND #$10, BIT with A = $10, or CMP with only bit 4 low ($ef, $6f); the branch after it stays in
      // the loop while the bit is 1 (not pressed) or leaves it when it is 0: the loop waits for a press, else a release
      const test = L.ins.find(i => (i.mn === 'AND' && i.mode === 'imm' && i.v === 0x10) || (i.mn === 'CMP' && i.mode === 'imm' && (i.v === 0xef || i.v === 0x6f))
        || (i.mn === 'BIT' && ps.includes(i) && (() => { const s = srcOf(b, i.a, 'A'); return s.k === 'imm' && s.v === 0x10; })()));
      const br = test && b.ins.find(i => i.a > test.a && i.flow === 'br');
      if (!br || (br.mn !== 'BNE' && br.mn !== 'BEQ')) return null;
      const stays = br.t! >= L.head && br.t! <= L.tail;
      if ((br.mn === 'BNE') === stays) press = true;
      for (const p of ps) ports.add(p.t!);
    }
    if (!ports.size || !press) return null;
    const both = ports.size === 2, port2 = ports.has(0xdc00);
    return { name: both ? 'wait_space_or_fire' : port2 ? 'wait_fire' : 'wait_space',
      why: both ? 'it waits in a loop for the fire button ($dc00) or space ($dc01)' : port2 ? "it waits in a loop for joystick 2's fire button ($dc00, bit 4)" : 'it waits in a loop for space ($dc01, bit 4)' };
  }
  return null;
}

/** The interrupt vector set: both its bytes from immediates, with the interrupts off or a source enabled. */
function irqName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.loops.length || b.calls.length || b.ins.length > 40) return null;
  const PAIRS: [Addr, string][] = [[0x0314, 'IRQ'], [0xfffe, 'IRQ'], [0x0318, 'NMI'], [0xfffa, 'NMI']];
  const val = (i: Ins) => { const s = srcOf(b, i.a, i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A'); return s.k === 'imm' ? s.v : null; };
  for (const [v, kind] of PAIRS) {
    const lo = b.ins.filter(i => isStore(i) && i.t === v && (i.mode === 'abs' || i.mode === 'zp')), hi = b.ins.filter(i => isStore(i) && i.t === v + 1 && (i.mode === 'abs' || i.mode === 'zp'));
    if (lo.length !== 1 || hi.length !== 1) continue;
    const l = val(lo[0]), h = val(hi[0]);
    if (l == null || h == null) continue;
    const to = l | (h << 8);
    // (SEI does not hold NMIs off: an NMI is set up by CIA 2's $dd0d; the vector alone may only quiet RESTORE)
    const on = kind === 'NMI' ? b.ins.some(i => isStore(i) && i.t === 0xdd0d && f.io(i.a))
      : b.ins.some(i => i.mn === 'SEI') || b.ins.some(i => isStore(i) && (i.t === 0xd01a || i.t === 0xdc0d || i.t === 0xdd0d) && f.io(i.a));
    // the KERNAL's own handler: the vector put back
    const kernal = v < 0x0400 && (kind === 'IRQ' ? [0xea31, 0xea7e, 0xea81] : [0xfe47, 0xfe56, 0xfe5e]).includes(to);
    if (!on || (!kernal && !f.ctx.insLen[to])) continue;
    // nothing else written but the I/O registers, $01 and a variable or two
    const rest = b.ins.filter(i => changesMem(i) && !(i.t != null && ((i.t >= 0xd000 && i.t < 0xe000) || i.t <= 1 || i.t === v || i.t === v + 1 || (i.t >= 0x0314 && i.t <= 0x0319) || i.t >= 0xfffa)));
    if (rest.length > 3) continue;
    if (kernal) return { name: kind === 'IRQ' ? 'restore_irq' : 'restore_nmi', why: `it sets the ${kind} vector ${$4(v)}/${$4(v + 1)} back to the KERNAL's handler at ${$4(to)}` };
    // the raster interrupt: what is written to $d01a, where it says (an immediate, or ORA with one)
    const d01a = b.ins.filter(i => isStore(i) && i.t === 0xd01a && f.io(i.a)).map(i => {
      const r: R = i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A', s = srcOf(b, i.a, r);
      if (s.k === 'imm') return s.v & 1 ? 'on' : 'off';
      const p = prevOf(b, i.a);
      return r === 'A' && p?.mn === 'ORA' && p.mode === 'imm' && p.v! & 1 ? 'on' : '?';
    });
    const raster = d01a.includes('on') ? ' and enables the raster interrupt ($d01a)' : d01a.length && d01a.every(x => x === 'off') ? ' and switches the raster interrupt off ($d01a)' : '';
    return { name: kind === 'IRQ' ? 'setup_irq' : 'setup_nmi', why: `it sets the ${kind} vector ${$4(v)}/${$4(v + 1)} to ${$4(to)}${raster}` };
  }
  return null;
}

/** A joystick read: $dc00 or $dc01 read once and its direction bits tested, the result kept in RAM. */
function joyName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.calls.length || b.ins.length > 48) return null;
  const rd = b.ins.filter(i => (i.t === 0xdc00 || i.t === 0xdc01) && i.mode === 'abs' && !changesMem(i) && f.io(i.a));
  if (!rd.length || rd.some(i => b.loops.some(L => L.ins.includes(i)))) return null;
  // the keyboard is read by selecting a column in $dc00: not a joystick; nor is writing to I/O (moving a sprite)
  if (b.ins.some(i => changesMem(i) && i.t != null && i.t >= 0xd000 && i.t < 0xe000)) return null;
  const after = b.ins.filter(i => i.a > rd[0].a);
  let tests = 0;
  const bits = new Set<number>();
  for (const i of after) {
    if (i.mn === 'AND' && i.mode === 'imm' && i.v! & 0x1f && !(i.v! & (i.v! - 1))) bits.add(i.v!);
    if (i.mn === 'LSR' && i.mode === 'acc') tests++;
    if (i.mn === 'ROR' && i.mode === 'acc') tests++;
  }
  if (bits.size + Math.min(tests, 5) < 2) return null;
  const carry = after.filter(i => i.mn === 'BCC' || i.mn === 'BCS' || i.mn === 'BEQ' || i.mn === 'BNE').length;
  if (carry < 2) return null;
  const port = rd[0].t === 0xdc00 ? 'joystick 2 ($dc00)' : 'joystick 1 ($dc01)';
  return { name: 'read_joystick', why: `it reads ${port} and tests its direction bits` };
}

/** Random numbers: SID voice 3's noise ($d41b), or a shift register that EORs a constant in when a 1 falls out. */
function randomName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.calls.length) return null;
  const noise = b.ins.filter(i => i.t === 0xd41b && i.mode === 'abs' && !changesMem(i) && f.io(i.a));
  // (a number, not bytes: nothing indexed, a store at most, a few instructions)
  if (noise.length && b.ins.length <= 10 && !b.ins.some(i => indexed(i.mode)) && b.ins.filter(changesMem).length <= 1
    && !b.ins.some(i => changesMem(i) && i.t != null && i.t >= 0xd000 && i.t < 0xe000)
    && b.loops.every(L => L.ins.some(i => noise.includes(i))))
    return { name: 'random', why: "it reads $d41b, the output of SID voice 3's noise" };
  // voice 3 set to noise: the frequency and the waveform, nothing else
  const st = b.ins.filter(changesMem);
  if (!b.loops.length && st.length >= 2 && st.length <= 4 && st.every(i => isStore(i) && i.t! >= 0xd40e && i.t! <= 0xd412)
    && st.some(i => i.t === 0xd412 && (() => { const s = srcOf(b, i.a, i.mn === 'STX' ? 'X' : i.mn === 'STY' ? 'Y' : 'A'); return s.k === 'imm' && (s.v === 0x80 || s.v === 0x81); })()) && st.some(i => i.t === 0xd40f))
    return { name: 'init_random', why: "it sets SID voice 3 to noise ($d412) at a frequency ($d40f), so that $d41b gives random numbers" };
  // a shift register: a variable shifted, a constant EORed in on the carry, the variable stored again
  if (b.ins.length > 24 || b.ins.some(i => indexed(i.mode)) || b.ins.some(i => ['ADC', 'SBC', 'SED'].includes(i.mn))) return null;
  if (b.loops.length > 1 || (b.loops.length === 1 && !((timesOf(b, b.loops[0]) ?? 99) <= 16))) return null;
  // A is not what it is called with: the routine makes its number itself
  const firstA = b.ins.find(i => readsA(i) || writesReg(i, 'A'));
  if (firstA && readsA(firstA)) return null;
  for (const br of b.ins.filter(i => i.mn === 'BCC' || i.mn === 'BCS')) {
    if (br.t! <= br.a) continue;
    const skipped = b.ins.filter(i => i.a > br.a && i.a < br.t!);
    const eor = skipped.find(i => i.mn === 'EOR' && i.mode === 'imm' && i.v);
    if (!eor) continue;
    const shift = b.ins.filter(i => SHIFTS.has(i.mn) && i.a < br.a);
    if (!shift.length) continue;
    // stored back where it was read
    const vars = new Set(b.ins.filter(i => (i.mn === 'LDA' || SHIFTS.has(i.mn)) && (i.mode === 'zp' || i.mode === 'abs')).map(i => i.t!));
    const back = b.ins.filter(i => i.mn === 'STA' && (i.mode === 'zp' || i.mode === 'abs') && vars.has(i.t!));
    if (!back.length) continue;
    return { name: 'random', why: `a shift register: it shifts ${$4(back[0].t!).replace(/^\$00/, '$')} and EORs ${$2(eor.v!)} in when a 1 falls out` };
  }
  return null;
}

/** A multiplication or division: a loop of 8 or 16 steps that shifts and adds (multiply) or subtracts (divide) on the
 *  carry. */
function mathName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.calls.length || b.ins.length > 48 || b.loops.length !== 1) return null;
  if (b.ins.some(i => indexed(i.mode) || i.mn === 'SED' || (i.t != null && i.t >= 0xd000 && i.t < 0xe000 && i.mode === 'abs'))) return null;
  const L = b.loops[0], n = timesOf(b, L);
  if (n !== 8 && n !== 16) return null;
  if (!L.ins.some(i => SHIFTS.has(i.mn))) return null;
  const adc = L.ins.filter(i => i.mn === 'ADC'), sbc = L.ins.filter(i => i.mn === 'SBC');
  const carryBr = L.ins.filter(i => (i.mn === 'BCC' || i.mn === 'BCS') && i.t! > i.a);
  if (!carryBr.length) return null;
  if (adc.length && !sbc.length && adc.some(x => carryBr.some(br => x.a > br.a && x.a < br.t!)))
    return { name: 'multiply', why: `a loop of ${n} steps that shifts and, where a 1 falls out, adds: shift-and-add multiplication` };
  if (sbc.length && !adc.length && carryBr.some(br => sbc.some(x => Math.abs(x.a - br.a) <= 8)))
    return { name: 'divide', why: `a loop of ${n} steps that shifts and subtracts where it fits: shift-and-subtract division` };
  return null;
}

/** A routine that only starts or plays the music SID detection found. */
function musicName(f: Facts, b: Body): { name: string; why: string } | null {
  if (b.loops.length || b.calls.length !== 1 || b.ins.length > 10 || b.ins.some(changesMem)) return null;
  const c = b.calls[0];
  const m = f.music.find(x => x.init === c || x.play === c);
  if (!m) return null;
  return m.init === c ? { name: 'init_music', why: `it only calls the music's init at ${$4(c)} (the player at ${$4(m.start)})` }
    : { name: 'play_music', why: `it only calls the music's play at ${$4(c)} (the player at ${$4(m.start)})` };
}

const RULES = [musicName, waitName, irqName, printName, fillName, copyName, randomName, mathName, joyName];

/** The names the code gives the routines nobody named (by address). */
export function routineNames(ctx: Ctx, cls: Classification, vic: VicEvidence, mcfg: MemConfigInfo | null, labels: ReadonlyMap<Addr, LabelInfo>): RoutineName[] {
  const { entryKind, insLen } = ctx;
  const screens = new Set<Addr>([0x0400]);
  for (const bank of vic.banks.size ? vic.banks : new Set([0])) for (const v of vic.d018) screens.add(bank * 0x4000 + ((v >> 4) & 15) * 0x400);
  for (const b of cls.blocks) if (b.type === 'screen') screens.add(b.start);
  const bitmaps = new Set(cls.blocks.filter(b => b.type === 'bitmap').map(b => b.start));
  if (vic.bitmap) for (const bank of vic.banks.size ? vic.banks : new Set([0])) for (const v of vic.d018) bitmaps.add(bank * 0x4000 + ((v >> 3) & 1) * 0x2000);
  // each $d018 value is taken in each VIC bank the program uses, which pairs some that the program never shows
  // together: a place the analysis found other graphics in, or where a $d018 value puts the characters (not the ROM's
  // image in banks 0 and 2), is no screen
  const chars: [Addr, Addr][] = [];
  for (const bank of vic.banks.size ? vic.banks : new Set([0])) for (const v of vic.d018) {
    const c = bank * 0x4000 + ((v >> 1) & 7) * 0x800;
    if (bank & 1 || (c & 0x3fff) < 0x1000 || (c & 0x3fff) >= 0x2000) chars.push([c, c + 0x800]);
  }
  const blockScreen = new Set(cls.blocks.filter(b => b.type === 'screen').map(b => b.start));
  const other = (s: Addr, n: number, not: string) => cls.blocks.some(b => b.type !== not && (b.type === 'charset' || b.type === 'bitmap' || b.type === 'screen') && b.start < s + n && b.end > s);
  const isScreen = (s: Addr) => blockScreen.has(s) || (!other(s, 1000, 'screen') && !chars.some(([x, y]) => x < s + 1000 && y > s));
  const f: Facts = {
    ctx, blocks: cls.blocks, screens: [...screens].filter(isScreen), bitmaps: [...bitmaps].filter(s => !other(s, 8000, 'bitmap')), music: cls.music,
    io: pc => { const m = mcfg?.port[pc]; return !m || ioVisible(m, mcfg!.cart) !== 'none'; },
  };
  // (a JMP to the music's init or play is a call of it, as is one to another routine)
  const isRoutine = (a: Addr) => { const k = entryKind.get(a); return (k != null && k !== 'branch' && k !== 'jmp' && k !== 'guess') || cls.music.some(m => m.init === a || m.play === a); };
  const out: RoutineName[] = [];
  for (const [addr, kind] of entryKind) {
    if (!NAMED_KINDS.has(kind) || !insLen[addr] || labels.get(addr)?.name !== `${PREFIX[kind]}_${h4(addr)}`) continue;
    const b = bodyOf(ctx, addr, isRoutine);
    if (!b) continue;
    for (const rule of RULES) {
      const r = rule(f, b);
      if (r) { out.push({ addr, ...r }); break; }
    }
  }
  // unique: a name more than one routine gets has each one's address after it
  const count = new Map<string, number>();
  for (const r of out) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  const taken = new Set([...labels.values()].map(l => l.name));
  for (const r of out) if (count.get(r.name)! > 1 || taken.has(r.name)) r.name = `${r.name}_${h4(r.addr)}`;
  return out.sort((x, y) => x.addr - y.addr);
}

/** The names of the music player's init and play where the music is written as bytes, not loaded from a .sid (which
 *  names them music.init and music.play): `music_init`, `music_play` (with the player's address when there are more). */
export function musicLabels(music: readonly MusicInfo[], labels: Map<Addr, LabelInfo>): void {
  for (const m of music) {
    const pre = music.length > 1 ? `music_${h4(m.start)}` : 'music';
    for (const [a, part] of [[m.init, 'init'], [m.play, 'play']] as const) {
      if (!a || labels.has(a) || a < m.start || a >= m.end) continue;
      labels.set(a, { name: `${pre}_${part}`, kind: 'music', why: `the ${part} routine SID detection found in the player at ${$4(m.start)}`, plain: '' });
    }
  }
}
