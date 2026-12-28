/* =====================================================================
 * A tune moved in memory (spec 10.7, Flytta musiken): the player and its data of a .sid at another address, playing
 * the same.
 *
 * A player's bytes have its own address in them: the high bytes of its JSRs and tables, of the pointers to its patterns,
 * of code it changes as it runs. Which bytes those are is not in the file, so the tune is played, every song until it
 * goes round, and each value is followed from the byte it came from: through the registers, memory, the stack and sums.
 * When a value is the high byte of an address in the tune, the bytes it came from hold the address between them; when
 * it goes to the SID, or is the high byte of an address elsewhere, they hold none. Those are equations of ones and
 * zeros, and their answer is the bytes to change. (The method is Linus Åkesson's, of his sidreloc; the code is Mimir's.)
 *
 * The move is in whole pages: every low byte stays as it is, and so does each instruction's time, page crossings
 * included. What was found is an answer for what was heard, so the moved tune is played too (checkMovedSid): it
 * has to write the same values to the SID in the same order, song by song, and leave its old place alone.
 *
 * A tune with a play routine is called on a bare 6510. One with none starts an interrupt of its own, and runs in Sindri's
 * C64. The bytes of the zero page a tune uses, and other memory far from it, stay where they are.
 * ===================================================================== */
import { C64, Cpu, LEN, OPCODES, POWER_ON, standInRoms, type Bus, type Mode } from '@mimir/sindri';
import type { Addr } from '../types';
import { h4 } from '../util/hex';
import { isPsidAddress, parsePsid, type PsidInfo } from './psid';

/** memory from `start` to `end` (the first address after it) */
export interface SidSpan { start: Addr; end: Addr }

/** What playing a tune told of moving it */
export interface SidMoveMap {
  /** the tune's own bytes */
  image: SidSpan;
  /** what moves: those, and the memory right beside them it writes its workings in */
  area: SidSpan;
  /** the places in its bytes (from its first) that hold the high byte of an address in it */
  high: Uint32Array;
  /** the zero page it uses, and the rest of memory it writes outside the area: they stay */
  zeroPage: Addr[];
  outside: SidSpan[];
  /** each song as it was heard: how many seconds, whether that was all of it (it went round), and what it wrote to the
   *  SID, a number for each call of play (for the check) */
  songs: { seconds: number; whole: boolean; heard: Uint32Array }[];
  /** it has no play routine: it was run in a C64 */
  own: boolean;
  /** why it cannot be moved (null: it can be tried) */
  problem: string | null;
}

/** Whether a moved tune plays the same */
export interface SidMoveCheck {
  same: boolean;
  /** it plays, and some notes are not the same: a byte is an address and a sound at once in it. The share of the calls
   *  of play (0-1) that wrote something else; 1 when it went another way altogether */
  differs: number;
  /** what is not the same, in a sentence (null: nothing) */
  problem: string | null;
  /** the seconds into its song that it stops playing, or loses its way, when it does (0: from the start, or it still
   *  needs its old place; null: it goes on to the end) */
  stops: number | null;
  /** the seconds that were compared, all songs together, and whether each was heard until it went round */
  seconds: number; whole: boolean;
}

export interface SidMoveOptions {
  /** the longest a song is played, in seconds (600; one with an interrupt of its own: 60) */
  seconds?: number;
  /** the instructions run at most, all songs together: what is left is shared by the songs that are left */
  budget?: number;
  /** how far it is, 0-1 */
  told?: (part: number) => void;
}

const BUDGET = 60_000_000;
const PAL_FRAME = 312 * 63, PAL_CLOCK = 985_248;
const INIT_STEPS = 3_000_000, PLAY_STEPS = 60_000;
/** the KERNAL's ends of an interrupt: a play routine that was an interrupt's may leave through them */
const EXITS = new Set([0xea31, 0xea7e, 0xea81, 0xfebc]);

/* ---- where a value came from ---- */

/** the sum a value is, as far as moving goes: `k` whole addresses of the tune, and some of its bytes, each `n` times */
interface Sum { k: number; at: number[]; n: number[] }

/** The values followed. A number stands for a sum: 0 is no address, 1..size the tune's byte before it, the rest are kept
 *  here. */
class Origins {
  private readonly sums: Sum[] = [];
  private readonly ids = new Map<string, number>();
  private readonly pairs = new Map<number, number>();
  /** an address in the tune itself: what JSR leaves on the stack */
  readonly one: number;
  constructor(private readonly size: number) { this.one = this.id({ k: 1, at: [], n: [] }); }
  of(id: number): Sum {
    return id === 0 ? { k: 0, at: [], n: [] } : id <= this.size ? { k: 0, at: [id - 1], n: [1] } : this.sums[id - this.size - 1];
  }
  private id(s: Sum): number {
    if (!s.k && !s.at.length) return 0;
    if (!s.k && s.at.length === 1 && s.n[0] === 1) return s.at[0] + 1;
    const key = `${s.k}:${s.at.join()}:${s.n.join()}`, had = this.ids.get(key);
    if (had !== undefined) return had;
    // (more than a tune has: a player that adds up without end)
    if (this.sums.length > 400_000) return 0;
    this.sums.push(s);
    const id = this.size + this.sums.length;
    this.ids.set(key, id);
    return id;
  }
  /** a + b, or a - b */
  add(a: number, b: number, less = false): number {
    if (!b) return a;
    if (!a && !less) return b;
    const key = (a * 0x2000000 + b) * 2 + (less ? 1 : 0), had = this.pairs.get(key);
    if (had !== undefined) return had;
    const x = this.of(a), y = this.of(b), n = new Map<number, number>();
    x.at.forEach((v, i) => n.set(v, x.n[i]));
    y.at.forEach((v, i) => n.set(v, (n.get(v) ?? 0) + (less ? -y.n[i] : y.n[i])));
    // (a byte added over and over is a slide's step, no address)
    const at = [...n.keys()].filter(v => n.get(v) !== 0 && Math.abs(n.get(v)!) < 4).sort((p, q) => p - q);
    const r = at.length > 8 ? 0 : this.id({ k: x.k + (less ? -y.k : y.k), at, n: at.map(v => n.get(v)!) });
    if (this.pairs.size < 2_000_000) this.pairs.set(key, r);
    return r;
  }
}

/* ---- the instructions, as far as values go ---- */

const enum M { none, imm, zp, zpx, zpy, abs, abx, aby, ind, izx, izy }
const MODES: Record<Mode, M> = { imp: M.none, acc: M.none, rel: M.none, imm: M.imm, zp: M.zp, zpx: M.zpx, zpy: M.zpy, abs: M.abs, abx: M.abx, aby: M.aby, ind: M.ind, izx: M.izx, izy: M.izy };
const MODE = Uint8Array.from(OPCODES, o => MODES[o.mode]);
const NAMES = [...new Set(OPCODES.map(o => o.name))], NAME = Uint8Array.from(OPCODES, o => NAMES.indexOf(o.name));
const is = (n: string) => NAMES.indexOf(n);
const LDA = is('LDA'), LDX = is('LDX'), LDY = is('LDY'), STA = is('STA'), STX = is('STX'), STY = is('STY'), TAX = is('TAX'), TAY = is('TAY'), TXA = is('TXA'), TYA = is('TYA'),
  TSX = is('TSX'), PHA = is('PHA'), PLA = is('PLA'), PHP = is('PHP'), JSR = is('JSR'), JMP = is('JMP'), RTS = is('RTS'), RTI = is('RTI'), ADC = is('ADC'), SBC = is('SBC'), AND = is('AND'), ORA = is('ORA'), EOR = is('EOR'),
  CMP = is('CMP'), CPX = is('CPX'), CPY = is('CPY'), ASL = is('ASL'), LSR = is('LSR'), ROL = is('ROL'), ROR = is('ROR'), LAX = is('LAX'), SAX = is('SAX'), SLO = is('SLO'), RLA = is('RLA'), SRE = is('SRE'), RRA = is('RRA'),
  ISC = is('ISC'), SHA = is('SHA'), SHX = is('SHX'), SHY = is('SHY'), TAS = is('TAS'), LAS = is('LAS'), ANC = is('ANC'), ALR = is('ALR'), ARR = is('ARR'), ANE = is('ANE'), LXA = is('LXA'), SBX = is('SBX'), NOP = is('NOP'), JAM = is('JAM'), BRK = is('BRK');
/** the opcodes that write memory where they point */
const WRITES = Uint8Array.from(OPCODES, o => (['STA', 'STX', 'STY', 'SAX', 'SHA', 'SHX', 'SHY', 'TAS', 'INC', 'DEC', 'SLO', 'RLA', 'SRE', 'RRA', 'DCP', 'ISC'].includes(o.name) || (o.mode !== 'acc' && ['ASL', 'LSR', 'ROL', 'ROR'].includes(o.name)) ? 1 : 0));
/** what is stored is read first */
const RMW = Uint8Array.from(OPCODES, o => (['INC', 'DEC', 'SLO', 'RLA', 'SRE', 'RRA', 'DCP', 'ISC'].includes(o.name) || (o.mode !== 'acc' && ['ASL', 'LSR', 'ROL', 'ROR'].includes(o.name)) ? 1 : 0));

const USED_READ = 1, USED_WRITTEN = 2;
/** Cpu.lastOp after an NMI */
const OP_NMI = 0x101;

/** what the CPU of a run sees */
interface Seen {
  cpu: Cpu;
  peek(a: number): number;
  /** what the CPU reads there is not memory: a ROM, or the C64's chips */
  apart(a: number): boolean;
}

/** The tune's values followed as it runs: `before` each instruction, from what the CPU is about to do. */
class Follow {
  readonly from: Uint32Array;
  private a = 0; private x = 0; private y = 0;
  readonly origins: Origins;
  /** the equations: a sum's number * 2, + 1 when it is an address in the tune; how often each was met */
  readonly equations = new Map<number, number>();
  /** two values compared: both are addresses, or neither */
  readonly alike = new Set<number>();
  /** the instructions run, and how memory was used */
  readonly ran = new Uint8Array(0x10000);
  readonly used = new Uint8Array(0x10000);
  /** the instruction that read a byte of a table last */
  readonly reader = new Uint16Array(0x10000);
  constructor(private readonly image: SidSpan, private readonly area: SidSpan) {
    this.origins = new Origins(image.end - image.start);
    this.from = new Uint32Array(0x10000);
  }
  /** the tune put in memory anew (before each song) */
  fresh(): void {
    this.from.fill(0);
    for (let a = this.image.start; a < this.image.end; a++) this.from[a] = a - this.image.start + 1;
    this.a = this.x = this.y = 0;
  }
  private in(a: number): boolean { return a >= this.area.start && a < this.area.end; }
  private is(sum: number, address: boolean): void {
    if (!sum) return;
    const k = sum * 2 + (address ? 1 : 0);
    this.equations.set(k, (this.equations.get(k) ?? 0) + 1);
  }
  /** `sum` is the high byte of `a`, which is read (`write`: written, or gone to) */
  private high(sum: number, a: number, write: boolean): void {
    if (this.in(a)) { this.is(sum, true); return; }
    // (a table read a little past the tune's end, or before it: that says nothing of where the table is)
    if (!write && a >= this.area.start - 0x100 && a < this.area.end + 0x100) return;
    this.is(sum, false);
  }
  /** an interrupt was taken: `pc` is where it goes back to, `s` the stack before it, `vector` where the CPU read its
   *  routine's address, and `to` that routine */
  interrupt(pc: number, s: number, vector: number, to: number, rom: boolean): void {
    if (!rom) { this.used[vector] |= USED_READ; this.used[vector + 1] |= USED_READ; this.high(this.from[vector + 1], to, true); }
    this.from[0x100 | s] = this.in(pc) ? this.origins.one : 0;
    this.from[0x100 | ((s - 1) & 0xff)] = 0; this.from[0x100 | ((s - 2) & 0xff)] = 0;
  }
  before(m: Seen): void {
    const c = m.cpu, pc = c.pc, op = m.peek(pc), mode = MODE[op], name = NAME[op], T = this.from, o = this.origins;
    const rom = m.apart(pc), t1 = rom ? 0 : T[(pc + 1) & 0xffff], t2 = rom ? 0 : T[(pc + 2) & 0xffff];
    if (!rom) this.ran[pc] = 1;
    let ea = -1, mem = 0, v = 0;
    if (mode === M.imm) { mem = t1; v = m.peek((pc + 1) & 0xffff); } else if (mode !== M.none) {
      const lo = m.peek((pc + 1) & 0xffff), w = mode >= M.abs && mode <= M.ind ? lo | (m.peek((pc + 2) & 0xffff) << 8) : 0;
      const zp = (z: number) => { z &= 0xff; this.used[z] |= USED_READ; return z; };
      let hi = 0;
      switch (mode) {
        case M.zp: ea = lo; break;
        case M.zpx: ea = (lo + c.x) & 0xff; break;
        case M.zpy: ea = (lo + c.y) & 0xff; break;
        case M.abs: ea = w; hi = t2; break;
        case M.abx: ea = (w + c.x) & 0xffff; hi = t2; break;
        case M.aby: ea = (w + c.y) & 0xffff; hi = t2; break;
        case M.ind: ea = w; hi = t2; break;
        case M.izx: { const p = zp(lo + c.x), q = zp(lo + c.x + 1); ea = m.peek(p) | (m.peek(q) << 8); hi = T[q]; break; }
        case M.izy: { const p = zp(lo), q = zp(lo + 1); ea = ((m.peek(p) | (m.peek(q) << 8)) + c.y) & 0xffff; hi = T[q]; break; }
      }
      const goes = name === JSR || (name === JMP && mode === M.abs), writes = WRITES[op] === 1;
      if (hi && name !== NOP) this.high(hi, ea, writes || goes);
      if (mode === M.ind) {
        // (the 6502 takes the high byte from the same page)
        const q = (w & 0xff00) | ((w + 1) & 0xff), to = m.peek(w) | (m.peek(q) << 8);
        this.used[w] |= USED_READ; this.used[q] |= USED_READ;
        this.high(m.apart(q) ? 0 : T[q], to, true);
      } else if (!goes) {
        const chip = m.apart(ea);
        if (!chip) { if (!writes || RMW[op]) this.used[ea] |= USED_READ; if (writes) this.used[ea] |= USED_WRITTEN; }
        if (!writes || RMW[op]) { mem = chip ? 0 : T[ea]; v = chip && ea >= 0xd000 && ea < 0xe000 ? 0 : m.peek(ea); if (mode !== M.zp && !rom) this.reader[ea] = pc; }
      }
    }
    const store = (sum: number) => { if (ea >= 0xd000 && ea < 0xe000 && m.apart(ea)) this.is(sum, false); else T[ea] = sum; };
    const S = 0x100 | c.s, up = (n: number) => 0x100 | ((c.s + n) & 0xff);
    // (two of a sum's bits that never meet: an or is an addition)
    const logic = (sum: number, keep: number, cur: number): number => (v === keep ? cur : c.a === keep ? sum : name === ORA && !(c.a & v) ? o.add(cur, sum) : 0);
    switch (name) {
      case LDA: this.a = mem; break;
      case LDX: this.x = mem; break;
      case LDY: this.y = mem; break;
      case LAX: this.a = this.x = mem; break;
      case STA: store(this.a); break;
      case STX: store(this.x); break;
      case STY: store(this.y); break;
      case TAX: this.x = this.a; break;
      case TAY: this.y = this.a; break;
      case TXA: this.a = this.x; break;
      case TYA: this.a = this.y; break;
      case TSX: this.x = 0; break;
      case PHA: T[S] = this.a; break;
      case PHP: T[S] = 0; break;
      case PLA: this.a = T[up(1)]; break;
      case JSR: T[S] = this.in(pc) ? o.one : 0; T[up(-1)] = 0; break;
      case RTS: case RTI: {
        const n = name === RTS ? 1 : 2, to = m.peek(up(n)) | (m.peek(up(n + 1)) << 8);
        this.high(T[up(n + 1)], (to + (name === RTS ? 1 : 0)) & 0xffff, true);
        break;
      }
      case ADC: this.a = o.add(this.a, mem); break;
      case SBC: this.a = o.add(this.a, mem, true); break;
      case AND: this.a = logic(mem, 0xff, this.a); break;
      case ORA: case EOR: this.a = logic(mem, 0, this.a); break;
      case CMP: this.compare(this.a, c.a, mem, v); break;
      case CPX: this.compare(this.x, c.x, mem, v); break;
      case CPY: this.compare(this.y, c.y, mem, v); break;
      case ASL: case LSR: case ROL: case ROR: if (ea < 0) this.a = 0; else store(0); break;
      case SLO: case RLA: case SRE: store(0); this.a = 0; break;
      case RRA: store(0); break;
      case ISC: this.a = o.add(this.a, mem, true); break;
      case SAX: case SHA: case SHX: case SHY: case TAS: store(0); break;
      case ANC: case ALR: case ARR: case ANE: this.a = 0; break;
      case LXA: case LAS: this.a = this.x = 0; break;
      case SBX: this.x = 0; break;
      default: break;
    }
  }
  private compare(r: number, rv: number, m: number, mv: number): void {
    const lo = this.area.start >> 8, hi = (this.area.end - 1) >> 8;
    if (!r || !m || r === m || rv < lo || rv > hi || mv < lo || mv > hi + 1) return;
    if (this.alike.size < 100_000) this.alike.add(r * 0x2000000 + m);
  }
}

/* ---- the equations ---- */

/** Which of the tune's bytes hold an address's high byte: 1, or 0; those nothing was heard of hold none. `mem`: the
 *  tune's bytes. */
function solve(f: Follow, mem: Uint8Array, image: SidSpan, area: SidSpan): Uint8Array {
  const n = image.end - image.start, known = new Int8Array(n).fill(-1);
  const eq = [...f.equations].map(([key, met]) => { const s = f.origins.of(key >>> 1 === key / 2 || key % 2 === 0 ? key / 2 : (key - 1) / 2); return { at: s.at, n: s.n, r: (key % 2) - s.k, met, done: false }; }).filter(e => e.at.length);
  const set = (i: number, v: number) => { if (known[i] < 0 && (v === 0 || v === 1)) known[i] = v; };
  // what is said of one byte alone comes first, and that it holds an address before that it holds none
  for (const e of eq) if (e.at.length === 1 && e.r === e.n[0]) { set(e.at[0], 1); e.done = true; }
  for (const e of eq) if (e.at.length === 1 && e.r === 0) { set(e.at[0], 0); e.done = true; }
  /** what follows from what is known */
  const follow = () => {
    for (let more = true; more;) {
      more = false;
      for (const e of eq) {
        if (e.done) continue;
        let r = e.r, plus = 0, minus = 0, open = 0;
        for (let i = 0; i < e.at.length; i++) { const k = known[e.at[i]]; if (k < 0) { open++; if (e.n[i] > 0) plus += e.n[i]; else minus += e.n[i]; } else r -= k * e.n[i]; }
        if (!open) { e.done = true; continue; }
        // (the most the open ones can be, or the least: then each is known)
        const v = r === plus ? 1 : r === minus ? 0 : -1;
        if (v < 0) { if (r > plus || r < minus) e.done = true; continue; }
        e.at.forEach((a, i) => { if (known[a] < 0) { set(a, (e.n[i] > 0) === (v === 1) ? 1 : 0); more = true; } });
        e.done = true;
      }
    }
  };
  follow();
  // sums with more than one answer (a table's address and what is added to it): the byte that looks like one of the tune's
  // pages has it, and of several the one most sums have
  const lo = Math.max(1, (area.start >> 8) - 1), hi = (area.end - 1) >> 8, looks = (i: number) => mem[image.start + i] >= lo && mem[image.start + i] <= hi;
  for (;;) {
    const open = eq.filter(e => !e.done && e.r > 0);
    if (!open.length) break;
    const only = open.find(e => e.at.filter((a, i) => known[a] < 0 && e.n[i] > 0 && looks(a)).length === 1);
    if (only) set(only.at.find((a, i) => known[a] < 0 && only.n[i] > 0 && looks(a))!, 1);
    else {
      const met = new Map<number, number>();
      for (const e of open) e.at.forEach((a, i) => { if (known[a] < 0 && e.n[i] > 0) met.set(a, (met.get(a) ?? 0) + (looks(a) ? 1000 : 1)); });
      let best = -1, most = 0;
      for (const [a, k] of met) if (k > most) { most = k; best = a; }
      if (best < 0) break;
      set(best, 1);
    }
    follow();
  }
  // a page compared with an address's: the end of a table
  for (let more = true; more;) {
    more = false;
    for (const p of f.alike) {
      const a = f.origins.of(Math.floor(p / 0x2000000)), b = f.origins.of(p % 0x2000000);
      if (a.k || b.k || a.at.length !== 1 || b.at.length !== 1) continue;
      const x = known[a.at[0]], y = known[b.at[0]];
      if (x === 1 && y < 0) { set(b.at[0], 1); more = true; } else if (y === 1 && x < 0) { set(a.at[0], 1); more = true; }
    }
  }
  unheard(f, mem, image, area, known);
  return Uint8Array.from(known, k => (k === 1 ? 1 : 0));
}

/** What was not heard but can be read: the code beside what ran (a branch never taken, the player's other entries), and the
 *  places left out in a table of high bytes. */
function unheard(f: Follow, mem: Uint8Array, image: SidSpan, area: SidSpan, known: Int8Array): void {
  const inside = (a: number) => a >= image.start && a < image.end, seen = new Uint8Array(0x10000), todo: number[] = [];
  const go = (a: number) => { if (inside(a) && !f.ran[a] && !seen[a]) { seen[a] = 1; todo.push(a); } };
  const word = (a: number) => mem[a] | (mem[(a + 1) & 0xffff] << 8);
  const branch = (a: number) => (a + 2 + ((mem[(a + 1) & 0xffff] ^ 0x80) - 0x80)) & 0xffff;
  for (let a = image.start; a < image.end; a++) if (f.ran[a] && OPCODES[mem[a]].mode === 'rel') { go(branch(a)); go(a + 2); }
  // (the jumps a player starts with: init, play, and what a game calls for its sounds)
  for (let a = image.start; a + 2 < image.end && mem[a] === 0x4c && inside(word(a + 1)); a += 3) go(a);
  while (todo.length) {
    // (after a branch that is always taken there may be a table: a way that comes to bytes that were read, or to what no
    // player has, is no code, and says nothing)
    const found: number[] = [], ways: number[] = [];
    let a = todo.pop()!, code = true;
    for (;;) {
      const op = mem[a], name = NAME[op], mode = MODE[op], len = LEN[op];
      if (name === JAM || name === BRK || a + len > image.end) { code = false; break; }
      for (let b = a; b < a + len; b++) if (f.used[b] === USED_READ) code = false;
      if (!code) break;
      if (mode >= M.abs && mode <= M.ind) {
        const to = word(a + 1);
        if (to >= area.start && to < area.end) found.push(a + 2 - image.start);
        if (name === JSR || (name === JMP && mode === M.abs)) ways.push(to);
      }
      if (OPCODES[op].mode === 'rel') ways.push(branch(a));
      if (name === JMP || name === RTS || name === RTI) break;
      a += len;
      if (!inside(a)) { code = false; break; }
      if (f.ran[a] || seen[a]) break;
      seen[a] = 1;
    }
    if (code) { for (const i of found) if (known[i] < 0) known[i] = 1; ways.forEach(go); }
  }
  const tables = new Map<number, number[]>();
  for (let a = image.start; a < image.end; a++) if (f.reader[a] && known[a - image.start] === 1) { const t = tables.get(f.reader[a]); if (t) t.push(a); else tables.set(f.reader[a], [a]); }
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a), lo = area.start >> 8, hi = (area.end - 1) >> 8;
  for (const t of tables.values()) {
    if (t.length < 3 || t[t.length - 1] - t[0] > 0x1ff) continue;
    const step = t.slice(1).reduce((g, a) => gcd(g, a - t[0]), 0);
    for (let a = t[0]; a < t[t.length - 1]; a += step) if (known[a - image.start] < 0 && !f.used[a] && mem[a] >= lo && mem[a] <= hi) known[a - image.start] = 1;
  }
}

/* ---- the runs ---- */

/** what a run of one song gave */
interface Ran { heard: Uint32Array; seconds: number; whole: boolean; stop: string | null; steps: number; wrote: boolean }
interface RunOptions {
  seconds: number; steps: number; follow: Follow | null;
  /** the calls (or frames) to run, whatever else is said: a check's */
  calls?: number;
  /** told of each access of memory by address (the check's: the old place) */
  touch?: (a: number) => void;
  told?: (part: number) => void;
}

/** what a value written to a register does to the number of a call's writes */
const mixed = (h: number, reg: number, v: number) => { h = Math.imul(h ^ (reg << 8 | v), 0x01000193); return (h ^ (h >>> 13)) >>> 0; };
const sidOf = (a: number, more: readonly number[]): number => { const i = more.indexOf(a & 0xffe0); return i >= 0 ? i + 1 : a >= 0xd400 && a < 0xd800 ? 0 : -1; };

/** a song of a tune with a play routine, on a bare 6510 */
function bare(info: PsidInfo, song: number, o: RunOptions): Ran {
  const mem = new Uint8Array(0x10000), io = new Uint8Array(0x1000), more = info.sids.slice(1).map(s => s.address), ntsc = info.clock === 'ntsc';
  const end = Math.min(0x10000, info.location + info.data.length);
  mem[0] = 0x2f; mem[0x2a6] = ntsc ? 0 : 1; mem[0x314] = 0x31; mem[0x315] = 0xea;
  mem.set(info.data.subarray(0, end - info.location), info.location);
  o.follow?.fresh();
  const inTune = (a: number) => a >= info.location && a < end;
  // where a call comes back to: no code is there
  const trap = [0xfff0, 0x0338, 0x02c0].find(a => !inTune(a)) ?? 0x0338;
  // (the port as a player of .sid files sets it: what the routine lies under is switched off)
  const portFor = (a: number) => (a < 0xa000 ? 0x37 : a < 0xd000 ? 0x36 : a >= 0xe000 ? 0x35 : 0x34);
  let chips = true, kernal = true, h1 = 0, h2 = 0, raster = 0, noise = 0x7ffff8, timer = -1, heard = 0x811c9dc5, wrote = false;
  const see = () => { const p = mem[1] | (~mem[0] & 7); chips = (p & 4) !== 0 && (p & 3) !== 0; kernal = (p & 2) !== 0; };
  const mix = (a: number, v: number, k: number) => { let x = Math.imul((a << 8 | v) + 1, k); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); return x ^ (x >>> 13); };
  const touch = o.touch ?? null, frame = ntsc ? 263 * 65 : PAL_FRAME;
  const bus: Bus = {
    read(a) {
      if (a >= 0xd000 && a < 0xe000 && chips) {
        if (a === 0xd012) return (raster = (raster + 1) % frame) & 0xff;
        if (a === 0xd011) return ((raster >> 1) & 0x80) | 0x1b;
        if ((a & 0xfc1f) === 0xd41b) { for (let k = 0; k < 8; k++) noise = ((noise << 1) | (((noise >> 22) ^ (noise >> 17)) & 1)) & 0x7fffff; return (noise >> 15) & 0xff; }
        if (a >= 0xdc04 && a < 0xdc08) return (raster = (raster + 1) % frame) * 37 & 0xff;
        return a >= 0xd800 && a < 0xdc00 ? io[a & 0xfff] : 0;
      }
      if (touch) touch(a);
      return mem[a];
    },
    write(a, v) {
      if (a >= 0xd000 && a < 0xe000 && chips) {
        const s = sidOf(a, more);
        if (s >= 0) { const r = a & 0x1f; if (r < 0x19) { heard = mixed(heard, s << 5 | r, v); if (v && r !== 0x18) wrote = true; } return; }
        io[a & 0xfff] = v;
        if (a === 0xdc04 || a === 0xdc05) timer = io[0xc04] | (io[0xc05] << 8);
        return;
      }
      if (touch) touch(a);
      if (a < 0x1c0 || a > 0x1ff) { h1 = (h1 - mix(a, mem[a], 0x9e3779b1) + mix(a, v, 0x9e3779b1)) | 0; h2 = (h2 - mix(a, mem[a], 0x85ebca77) + mix(a, v, 0x85ebca77)) | 0; }
      mem[a] = v;
      if (a < 2) see();
    },
    // (a routine of a ROM that is not here does nothing)
    fetch: a => { if (touch) touch(a); return a >= 0xe000 && kernal && !inTune(a) && !mem[a] ? 0x60 : mem[a]; },
  };
  const cpu = new Cpu(bus), f = o.follow;
  const seen: Seen = { cpu, peek: a => mem[a], apart: a => a >= 0xd000 && a < 0xe000 && chips };
  let steps = 0;
  const call = (at: number, a: number, most: number): string | null => {
    cpu.s = 0xfd; cpu.pc = at; cpu.a = a; cpu.x = a; cpu.y = a; cpu.i = 1; cpu.d = 0;
    mem[0x1fe] = (trap - 1) & 0xff; mem[0x1ff] = (trap - 1) >> 8;
    if (f) { f.from[0x1fe] = 0; f.from[0x1ff] = 0; }
    mem[1] = portFor(at); see();
    for (const until = steps + most; cpu.pc !== trap; steps++) {
      if (steps >= until) return 'does not come back';
      const pc = cpu.pc;
      if (EXITS.has(pc) && kernal && !mem[pc]) return null;
      if (f) f.before(seen);
      cpu.step();
      if (cpu.jammed) return `stops the CPU at $${h4(pc)}`;
      if (cpu.lastOp === 0x00) return `runs into bytes that are no code at $${h4(pc)}`;
      if (cpu.lastOp === 0x40) return null;
    }
    return null;
  };
  const done = (list: number[], stop: string | null, whole: boolean, rate: number): Ran => ({ heard: Uint32Array.from(list), seconds: Math.max(0, list.length - 1) / rate, whole, stop, steps, wrote });
  const list: number[] = [];
  let stop = call(info.init, song, INIT_STEPS);
  list.push(heard);
  if (stop) return done(list, `its init ${stop}`, false, 50);
  const clock = ntsc ? 1_022_727 : PAL_CLOCK, period = info.cia(song) ? (timer > 400 && timer < frame * 4 ? timer + 1 : ntsc ? 0x4296 : 0x4026) : frame, rate = clock / period;
  const calls = o.calls ?? Math.ceil(o.seconds * rate), known = new Set<number>();
  let whole = false, late = 0;
  for (let i = 0; i < calls; i++) {
    raster = 0; heard = 0x811c9dc5;
    stop = call(info.play, 0, PLAY_STEPS);
    list.push(heard);
    if (stop) { stop = `its play routine ${stop} after ${Math.floor(i / rate)} seconds`; break; }
    if (o.calls != null) continue;
    // (all of memory as it was after an earlier call: from here it goes round. The noise a player reads goes on)
    const key = (h1 >>> 0) * 0x200000 + ((h2 ^ noise) & 0x1fffff);
    if (known.has(key)) { whole = true; break; }
    known.add(key);
    if (steps >= o.steps) break;
    if (o.told && i - late > 200) { late = i; o.told(Math.max(i / calls, steps / o.steps)); }
  }
  return done(list, stop, whole, rate);
}

/** a song of a tune with no play routine: it starts an interrupt of its own, in Sindri's C64 */
function inC64(info: PsidInfo, song: number, o: RunOptions): Ran {
  const m = new C64(standInRoms()), more = info.sids.slice(1).map(s => s.address).filter(isPsidAddress), end = Math.min(0x10000, info.location + info.data.length);
  m.ram.set(POWER_ON);
  m.ram.fill(0, 0x0002, 0x0100); m.ram.fill(0, 0x0200, 0x0400);
  m.ram[0x02a6] = 1;
  const word = (a: number, v: number) => { m.ram[a] = v & 0xff; m.ram[a + 1] = v >> 8; };
  word(0x0314, 0xea31); word(0x0316, 0xfe66); word(0x0318, 0xfe47); word(0x0328, 0xf6ed);
  m.write(0xdc02, 0xff); m.write(0xdc03, 0x00); m.write(0xd011, 0x1b); m.write(0xd016, 0x08); m.write(0xd018, 0x15);
  m.write(0xdc04, 0x25); m.write(0xdc05, 0x40); m.write(0xdc0d, 0x81); m.write(0xdc0e, 0x11);
  m.ram.set(info.data.subarray(0, end - info.location), info.location);
  o.follow?.fresh();
  if (more.length) m.setExtraSids(more);
  // init is called from a place the tune does not fill, and the interrupts are let in once it is back
  const at = [0x0340, 0x0100, 0x07f0, 0xcff0, 0x9ff0].find(a => a + 12 <= info.location || a >= end) ?? 0x0340;
  m.ram.set([0x20, info.init & 0xff, info.init >> 8, 0x58, 0x4c, (at + 4) & 0xff, (at + 4) >> 8], at);
  // (the ROMs over the tune's init switched off, as a player of .sid files does for one that is no RSID)
  if (!info.rsid && info.init >= 0xa000) m.write(1, info.init < 0xd000 ? 0x36 : 0x35);
  const cpu = m.cpu, f = o.follow;
  cpu.pc = at; cpu.s = 0xf6; cpu.i = 1; cpu.a = cpu.x = cpu.y = song;
  let heard = 0x811c9dc5, wrote = false, any = false, stop: string | null = null;
  m.onSidWrite = (r, v, _at, chip) => { if (r > 0x18) return; heard = mixed(heard, chip << 5 | r, v); any = true; if (v && r !== 0x18) wrote = true; };
  const seen: Seen = {
    cpu, peek: a => m.peek(a),
    apart(a) {
      if (a < 0xa000 || (a >= 0xc000 && a < 0xd000)) return false;
      const p = (m.port | ~m.ddr) & 7;
      return a < 0xc000 ? (p & 3) === 3 : a >= 0xe000 ? (p & 2) !== 0 : (p & 3) !== 0;
    },
  };
  const frames = o.calls ?? Math.ceil(o.seconds * PAL_CLOCK / PAL_FRAME), list: number[] = [], start = m.cycles;
  let next = start + PAL_FRAME, steps = 0, quiet = 0;
  while (list.length < frames) {
    const iWas = cpu.i, pc = cpu.pc;
    if (f) f.before(seen);
    m.dmaWait();
    const c = cpu.step();
    m.icount++; steps++;
    if (cpu.jammed) { stop = m.peek(pc) !== m.ram[pc] ? `it needs the C64's ROM (at $${h4(pc)})` : `it stops the CPU at $${h4(pc)}`; break; }
    m.advance(c);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) { const back = cpu.pc, s = cpu.s; m.advance(m.takeIrq()); if (f) f.interrupt(back, s, cpu.lastOp === OP_NMI ? 0xfffa : 0xfffe, cpu.pc, seen.apart(0xffff)); }
    if (m.nmiDue()) { const back = cpu.pc, s = cpu.s; m.advance(m.takeNmi()); if (f) f.interrupt(back, s, 0xfffa, cpu.pc, seen.apart(0xffff)); }
    if (m.cycles < next) continue;
    next += PAL_FRAME;
    list.push(heard);
    heard = 0x811c9dc5; quiet = any ? 0 : quiet + 1; any = false;
    if (!wrote && quiet > 500) { stop = 'it writes nothing to the SID in ten seconds'; break; }
    if (o.calls == null && steps >= o.steps) break;
    if (o.told && list.length % 50 === 0) o.told(list.length / frames);
  }
  return { heard: Uint32Array.from(list), seconds: list.length * PAL_FRAME / PAL_CLOCK, whole: false, stop, steps, wrote };
}

const runSong = (info: PsidInfo, song: number, o: RunOptions): Ran => (info.play ? bare(info, song, o) : inC64(info, song, o));

/* ---- the move ---- */

/** The spans of the addresses `is` says yes to; two with less than `near` between them are one */
function spansOf(is: (a: number) => boolean, from: number, to: number, near = 1): SidSpan[] {
  const out: SidSpan[] = [];
  for (let a = from; a < to; a++) {
    if (!is(a)) continue;
    const last = out[out.length - 1];
    if (last && a - last.end < near) last.end = a + 1; else out.push({ start: a, end: a + 1 });
  }
  return out;
}

/** A .sid played, every song of it, for which of its bytes are addresses in it. What cannot be moved says why. */
export function sidMoveMap(sid: Uint8Array, o: SidMoveOptions = {}): SidMoveMap {
  const info = parsePsid(sid), image = { start: info.location, end: Math.min(0x10000, info.location + info.data.length) }, own = !info.play;
  const none = (problem: string): SidMoveMap => ({ image, area: image, high: new Uint32Array(0), zeroPage: [], outside: [], songs: [], own, problem });
  if (info.mus) return none('It is a song of Compute!\'s Sidplayer, and its player is not in the file');
  if (info.basic) return none('It is a BASIC program, which is read from where BASIC has it');
  if (info.location < 0x0200) return none('It lies in the zero page or the stack, which cannot be moved');
  const songs = Math.max(1, Math.min(256, info.songs)), mem = new Uint8Array(0x10000);
  mem.set(info.data.subarray(0, image.end - image.start), image.start);
  const seconds = o.seconds ?? (own ? 60 : 600), budget = o.budget ?? BUDGET;
  let area: SidSpan = image;
  for (let again = 0; ; again++) {
    const f = new Follow(image, area), heard: SidMoveMap['songs'] = [];
    let left = budget, problem: string | null = null, wrote = false;
    for (let s = 0; s < songs; s++) {
      // (a second go is the whole of it again: the first told how much the tune takes in)
      const r = runSong(info, s, { seconds: own ? seconds / Math.min(songs, 6) : seconds, steps: left / (songs - s), follow: f, told: p => o.told?.(Math.min(1, (again ? 0.5 : 0) + (s + p) / songs / (again ? 2 : 1))) });
      left = Math.max(200_000, left - r.steps);
      wrote ||= r.wrote;
      if (r.stop && !r.wrote) problem ??= songs > 1 ? `song ${s + 1}: ${r.stop}` : r.stop;
      heard.push({ seconds: r.seconds, whole: r.whole || (!!r.stop && r.heard.length > 1), heard: r.heard });
    }
    if (!wrote) return none(`It could not be played: ${problem ?? 'it writes nothing to the SID'}`);
    // the memory right beside the tune that it writes its workings in goes with it
    const written = (a: number) => (f.used[a] & USED_WRITTEN) !== 0;
    let start = area.start, end = area.end;
    if (!again) {
      for (let a = end, last = end; a < Math.min(0xd000, last + 0x100) && end < 0xd000; a++) if (written(a)) last = end = a + 1;
      for (let a = start - 1, last = start; a >= Math.max(0x0400, last - 0x100); a--) if (written(a)) last = start = a;
      if (start !== area.start || end !== area.end) { area = { start, end }; continue; }
    }
    const known = solve(f, mem, image, area), high: number[] = [];
    known.forEach((k, i) => { if (k) high.push(i); });
    const zeroPage: Addr[] = [];
    for (let a = 2; a < 0x100; a++) if (f.used[a]) zeroPage.push(a);
    return { image, area, high: Uint32Array.from(high), zeroPage, outside: spansOf(a => written(a) && (a < area.start || a >= area.end), 0x0200, 0x10000, 16), songs: heard, own, problem: null };
  }
}

/** Why a tune cannot begin at `to` (null: it can). It moves in whole pages: the address ends as its own does. */
export function sidMoveProblem(map: Pick<SidMoveMap, 'image' | 'area' | 'outside' | 'problem'>, to: Addr): string | null {
  if (map.problem) return map.problem;
  const by = to - map.image.start, a = map.area.start + by, e = map.area.end + by, at = (s: Addr, x: Addr) => `$${h4(s)}-$${h4(x - 1)}`;
  if (!Number.isInteger(to) || to < 0 || to > 0xffff) return 'An address is $0000-$ffff';
  if (by & 0xff) return `Music moves in whole pages: the address ends in ${(map.image.start & 0xff).toString(16).padStart(2, '0')}, as $${h4(map.image.start)} does`;
  if (a < 0x0200) return 'The zero page and the stack are there ($0000-$01ff)';
  if (e > 0x10000) return `It takes ${map.area.end - map.area.start} bytes, and would go past $ffff`;
  if (a < 0xe000 && e > 0xd000) return `At ${at(a, e)} it is under the SID and the C64's other chips ($d000-$dfff), which the player writes to`;
  const o = by ? map.outside.find(x => x.start < e && x.end > a) : null;
  if (o) return `The player writes its workings at ${at(o.start, o.end)}, which stay where they are`;
  return null;
}

/** The .sid at another address: its bytes with every address in them moved, and its header's load, init and play. */
export function moveSid(sid: Uint8Array, map: SidMoveMap, to: Addr): Uint8Array {
  const problem = sidMoveProblem(map, to);
  if (problem) throw new Error(problem);
  const out = sid.slice(), be = (o: number) => (out[o] << 8) | out[o + 1], put = (o: number, v: number) => { out[o] = v >> 8; out[o + 1] = v & 0xff; };
  const by = to - map.image.start, pages = by >> 8, off = be(6), inFile = be(8) === 0, data = off + (inFile ? 2 : 0);
  if (!by) return out;
  for (const i of map.high) out[data + i] = (out[data + i] + pages) & 0xff;
  if (inFile) { out[off] = to & 0xff; out[off + 1] = to >> 8; } else put(8, to);
  // (0 is where it loads, or that it has no play)
  for (const o of [0x0a, 0x0c]) { const a = be(o); if (a >= map.area.start && a < map.area.end) put(o, a + by); }
  // the free pages the header names for a player's driver: kept when the tune is not there now
  if (be(4) >= 2 && off >= 0x7c && out[0x78] && out[0x78] !== 0xff) {
    const s = out[0x78] << 8, e = s + (out[0x79] << 8);
    if (s < map.area.end + by && e > map.area.start + by) { out[0x78] = 0xff; out[0x79] = 0; }
  }
  return out;
}

/** The moved tune played as long as the tune was, song by song: the same values written to the SID in the same order,
 *  and nothing of it left behind. */
export function checkMovedSid(moved: Uint8Array, map: SidMoveMap, o: Pick<SidMoveOptions, 'told'> = {}): SidMoveCheck {
  const info = parsePsid(moved), by = info.location - map.image.start, all = map.songs.reduce((n, s) => n + s.heard.length, 0);
  const seconds = map.songs.reduce((n, s) => n + s.seconds, 0), whole = map.songs.every(s => s.whole);
  let done = 0, stray = -1, off = 0, first: { song: number; at: number } | null = null, stopped: string | null = null, stops: number | null = null;
  // (the old place, as far as it is not where the new one is, or right beside it: a table read a little past its end)
  const { start, end } = map.area, touch = by ? (a: number) => { if (a >= start && a < end && (a < start + by - 0x100 || a >= end + by + 0x100) && stray < 0) stray = a; } : undefined;
  const name = (s: number) => (map.songs.length > 1 ? `song ${s + 1}` : 'it');
  for (let s = 0; s < map.songs.length; s++) {
    const was = map.songs[s].heard, r = runSong(info, s, { seconds: 0, steps: 0, follow: null, calls: map.own ? was.length : was.length - 1, touch });
    for (let k = 0; k < was.length; k++) {
      if (was[k] === r.heard[k]) continue;
      off++;
      first ??= { song: s, at: Math.floor(map.songs[s].seconds * k / Math.max(1, was.length - 1)) };
    }
    // (stopped before its time: it is lost)
    if (r.heard.length < was.length) { stopped = `${name(s)} stops: ${r.stop ?? 'it does not go on'}`; stops = Math.floor(map.songs[s].seconds * r.heard.length / was.length); }
    else if (stray >= 0) { stopped = `${name(s)} still uses its old place, at $${h4(stray)}`; stops = 0; }
    if (stopped) break;
    done += was.length;
    o.told?.(done / Math.max(1, all));
  }
  const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const problem = stopped ?? (first ? `${name(first.song)} does not play the same from ${clock(first.at)}` : null);
  return { same: !problem, differs: stopped ? 1 : off / Math.max(1, all), problem, stops, seconds, whole };
}
