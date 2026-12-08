/* Cheats (spec 13.2d): finding what a game keeps its lives, its energy and its time in, and the code that takes them
 * away, with the methods trainer makers and freezer cartridges use.
 *
 *  - The search of the memory (CheatSearch), a freezer's trainer finder: the memory is read again and again while the
 *    game is played, and each time only the bytes that did what the player saw are kept (the number shown is 3; it
 *    went down; it stayed). A number on the screen is not always kept as it is shown: one less, one more, as its digit
 *    or in BCD are followed too, each byte by the way it fitted first. A number of two bytes (a score, money, a
 *    clock) is searched for as pairs of bytes: the low byte first or the high one, binary or four digits of BCD.
 *  - The writes of a run (CheatWrites): which instructions write the bytes that are left, noted as they run.
 *  - The code read as code (cheatCode) from the instructions that ran, and what it does to a byte (cheatWriters): the
 *    DEC, the SBC #1 before a STA, the DEX before a STX, the LDA #3 that sets it.
 *  - The recipes (cheatOffers): what to write over such an instruction so that the count stays (DEC to LDA or BIT so
 *    that the flags the next branch reads are still the value's, #1 to #0, NOP), each with the bytes it replaces.
 *  - The scan (cheatScan): every counter of the code without a search, the ones that look like lives first, and the
 *    reads of the VIC's collision registers.
 *
 * A cheat is a list of bytes to write (Cheat): over code, each with the byte it replaces, so that it is written only
 * where the code is, and taken away again; or a value a byte is held at (a freeze). */
import type { Addr, Cheat, CheatPoke } from './types';
export type { Cheat, CheatPoke } from './types';
import { OPC, BRANCHES, type OpcodeInfo } from './cpu/opcodes';
import { accessOf, ACCESS_WRITE } from './reasm-debug';
import { disassembleBytes } from './script';
import { h2, h4 } from './util/hex';

type Peek = (a: Addr) => number;

/* ---- the search of the memory ---- */

export type CheatTestHow = 'any' | 'shown' | 'is' | 'not' | 'below' | 'above' | 'same' | 'changed' | 'down' | 'up' | 'downBy' | 'upBy';
export interface CheatTest { how: CheatTestHow; value?: number }

/** the tests a search has: with a value typed (`value`), and against the search before (`after`: not a first one) */
export const CHEAT_TESTS: readonly { how: CheatTestHow; label: string; value: boolean; after: boolean; title: string; title2?: string }[] = [
  { how: 'shown', label: 'The number shown is', value: true, after: false, title: 'The number the game shows (lives, energy, ammunition): bytes that hold it as it is, one less, one more, as its digit ($30-$39) or in BCD. Each byte is then followed by the way it fitted first',
    title2: 'The number the game shows (a score, money, a clock: 0-65535): two bytes beside each other that hold it, the low byte first or the high one, binary or as four digits of BCD (to 9999). Each pair is then followed by the way it fitted first' },
  { how: 'any', label: 'Any value (start)', value: false, after: false, title: 'Every byte is kept, as it is now: for what is not shown as a number (an energy bar, a timer), searched on with Decreased, Increased, Changed and The same' },
  { how: 'down', label: 'Decreased', value: false, after: true, title: 'Lower than at the search before' },
  { how: 'up', label: 'Increased', value: false, after: true, title: 'Higher than at the search before' },
  { how: 'changed', label: 'Changed', value: false, after: true, title: 'Another value than at the search before' },
  { how: 'same', label: 'The same', value: false, after: true, title: 'The value it had at the search before' },
  { how: 'downBy', label: 'Decreased by', value: true, after: true, title: 'Lower than at the search before by this much (wrapping at 0)', title2: 'Lower than at the search before by this much, counted in binary or in BCD (wrapping at 0)' },
  { how: 'upBy', label: 'Increased by', value: true, after: true, title: 'Higher than at the search before by this much (wrapping at 255)', title2: 'Higher than at the search before by this much, counted in binary or in BCD (wrapping at 65535, or at 9999)' },
  { how: 'is', label: 'Is', value: true, after: false, title: 'Exactly this value now' },
  { how: 'not', label: 'Is not', value: true, after: false, title: 'Any value but this one now' },
  { how: 'below', label: 'Is below', value: true, after: false, title: 'Lower than this value now' },
  { how: 'above', label: 'Is above', value: true, after: false, title: 'Higher than this value now' },
];
export const cheatTestOf = (how: CheatTestHow) => CHEAT_TESTS.find(t => t.how === how)!;

/** how a byte holds the number shown: as it is, one less (counted from 0), one more, its digit as a character
 *  ($30-$39, PETSCII and screen code alike), in BCD */
const REL_SAME = 1, REL_LESS = 2, REL_MORE = 4, REL_DIGIT = 8, REL_BCD = 16, REL_ANY = 0xff;
const bcd = (v: number): number => ((Math.floor(v / 10) % 10) << 4) | (v % 10);
/** the ways the byte `b` holds the number `shown` */
function relsOf(b: number, shown: number): number {
  let r = 0;
  if (b === (shown & 0xff) && shown <= 0xff) r |= REL_SAME;
  if (shown >= 1 && shown <= 0x100 && b === shown - 1) r |= REL_LESS;
  if (shown < 0xff && b === shown + 1) r |= REL_MORE;
  if (shown <= 9 && b === 0x30 + shown) r |= REL_DIGIT;
  if (shown >= 10 && shown <= 99 && b === bcd(shown)) r |= REL_BCD;
  return r;
}
/** how a byte holds the number shown, in words (the first of the ways left) */
export function cheatRelText(rel: number): string | null {
  if (rel === REL_ANY || !rel) return null;
  return rel & REL_SAME ? 'as shown' : rel & REL_LESS ? 'one less than shown' : rel & REL_MORE ? 'one more than shown' : rel & REL_DIGIT ? 'as its digit' : 'in BCD';
}

/** how a pair of bytes holds a number of 16 bits: the low byte first (as the 6510 has its addresses) or the high
 *  one, in binary or as four digits of BCD. Two bits an order: binary, BCD */
const W_BIN = 1, W_BCD = 2, W_BOTH = 3, W_ANY = 15;
const bcd16 = (v: number): number => (bcd(Math.floor(v / 100)) << 8) | bcd(v % 100);
/** the number four digits of BCD are; -1: not BCD */
const unbcd16 = (v: number): number => {
  const a = v >> 12, b = (v >> 8) & 15, c = (v >> 4) & 15, d = v & 15;
  return a > 9 || b > 9 || c > 9 || d > 9 ? -1 : a * 1000 + b * 100 + c * 10 + d;
};
/** the ways of `w` (W_BIN, W_BCD) in which the value `b` of a pair, read in one order, passes the test (`p`: its
 *  value at the search before) */
function ways16(how: CheatTestHow, v: number, b: number, p: number, w: number): number {
  switch (how) {
    case 'any': return w;
    case 'shown': return w & ((b === v ? W_BIN : 0) | (v <= 9999 && b === bcd16(v) ? W_BCD : 0));
    case 'is': return b === v ? w : 0;
    case 'not': return b !== v ? w : 0;
    case 'below': return b < v ? w : 0;
    case 'above': return b > v ? w : 0;
    // (BCD read as binary is in the same order as the numbers it holds)
    case 'same': return b === p ? w : 0;
    case 'changed': return b !== p ? w : 0;
    case 'down': return b < p ? w : 0;
    case 'up': return b > p ? w : 0;
    case 'downBy': case 'upBy': {
      const d = how === 'downBy' ? -v : v, x = unbcd16(b), y = unbcd16(p);
      return w & ((b === ((p + d) & 0xffff) ? W_BIN : 0) | (x >= 0 && y >= 0 && x === (((y + d) % 10000) + 10000) % 10000 ? W_BCD : 0));
    }
  }
}
/** how a pair holds its number, in words: the order (the low byte first where both are left), and BCD where only
 *  that is */
function relText16(rel: number): string {
  const lo = rel & W_BOTH, hi = (rel >> 2) & W_BOTH, g = lo || hi;
  return `${lo && hi ? 'low or high byte first' : lo ? 'low byte first' : 'high byte first'}${g === W_BCD ? ', in BCD' : ''}`;
}

export const cheatTestText = (t: CheatTest): string => { const d = cheatTestOf(t.how); return d.value ? `${d.label.toLowerCase()} ${t.value ?? 0}` : d.label.toLowerCase(); };

/** A byte left by the search: its value at the last search and at the first, and how it holds the number shown. Of a
 *  search for 16 bits it is a pair of bytes, `addr` and the one after it (`size` 2): the values are the pair's, read
 *  with the high byte first where `hiFirst`. `bcd`: the value is digits of BCD. */
export interface CheatHit { addr: Addr; was: number; first: number; rel: string | null; size?: 2; hiFirst?: true; bcd?: true }

/** the addresses of a hit's bytes */
export const cheatHitBytes = (h: Pick<CheatHit, 'addr' | 'size'>): Addr[] => (h.size === 2 ? [h.addr, (h.addr + 1) & 0xffff] : [h.addr]);
/** the address of its low byte, and of its high one (a byte: itself) */
export const cheatHitLo = (h: Pick<CheatHit, 'addr' | 'size' | 'hiFirst'>): Addr => (h.size === 2 && h.hiFirst ? (h.addr + 1) & 0xffff : h.addr);
export const cheatHitHi = (h: Pick<CheatHit, 'addr' | 'size' | 'hiFirst'>): Addr => (h.size === 2 && !h.hiFirst ? (h.addr + 1) & 0xffff : h.addr);
/** its value in the memory now */
export const cheatHitValue = (h: Pick<CheatHit, 'addr' | 'size' | 'hiFirst'>, peek: Peek): number => (h.size === 2 ? peek(cheatHitLo(h)) | (peek(cheatHitHi(h)) << 8) : peek(h.addr));
/** the bytes that make its value `v` (what holds it there, or sets it) */
export const cheatHitPokes = (h: Pick<CheatHit, 'addr' | 'size' | 'hiFirst'>, v: number): CheatPoke[] =>
  (h.size === 2 ? [{ at: cheatHitLo(h), value: v & 0xff }, { at: cheatHitHi(h), value: (v >> 8) & 0xff }].sort((a, b) => a.at - b.at) : [{ at: h.addr, value: v & 0xff }]);
/** the number a value of a hit is: BCD read as its digits (-1: they are not digits) */
export const cheatHitNumber = (h: Pick<CheatHit, 'bcd'>, v: number): number => (h.bcd ? unbcd16(v) : v);
export interface CheatStep { test: CheatTest; left: number }

interface SearchState { alive: Uint8Array; prev: Uint8Array; rel: Uint8Array; count: number }

/** how many searches can be taken back */
const UNDO_MOST = 24;

/**
 * The search of the memory: the bytes of `start`-`end` (end excluded) that have passed every test so far. Each search
 * reads the memory as it is then (64 KB: the C64's RAM), keeps the bytes that pass its test against the values of the
 * search before, and remembers the values for the next. The first one cannot be a test against a search before.
 *
 * With `size` 2 it is a search for values of 16 bits: what is kept is pairs of bytes, each known by the address of its
 * first byte, and a pair passes when its value does with the low byte first or with the high one (each pair is
 * followed in the orders, and in binary or BCD, that have fitted every search). Pairs overlap: a byte may be the low
 * one of one pair and the high one of the next.
 */
export class CheatSearch {
  readonly start: Addr; readonly end: Addr; readonly size: 1 | 2;
  steps: CheatStep[] = [];
  private s: SearchState | null = null;
  private first: Uint8Array | null = null;
  private undone: SearchState[] = [];

  constructor(start: Addr = 0, end: Addr = 0x10000, size: 1 | 2 = 1) { this.start = Math.max(0, start); this.end = Math.min(0x10000, end); this.size = size; }
  /** one past the last address a byte, or a pair's first byte, has */
  private get last(): Addr { return this.end - (this.size - 1); }

  /** a search has been made */
  get started(): boolean { return !!this.s; }
  /** how many bytes (pairs, of a search for 16 bits) are left (before the first search: all of the range) */
  get count(): number { return this.s ? this.s.count : Math.max(0, this.last - this.start); }
  has(a: Addr): boolean { return !!this.s?.alive[a]; }

  /** What is wrong with a test as the search stands (null: it can be made). */
  problem(t: CheatTest): string | null {
    const d = cheatTestOf(t.how);
    if (d.after && !this.s) return `"${d.label}" compares with the search before: start with the number shown, or with Any value`;
    if (d.value && (t.value == null || !Number.isInteger(t.value) || t.value < 0 || t.value > (this.size === 2 ? 0xffff : t.how === 'shown' ? 0x100 : 0xff)))
      return this.size === 2 ? 'The value is a whole number from 0 to 65535 ($0000-$ffff)' : 'The value is a whole number from 0 to 255 ($00-$ff)';
    return null;
  }

  /** One search: the bytes (the pairs) that pass `t` in `mem` as it is now are kept. How many are left; a string: why
   *  not. */
  search(mem: Uint8Array, t: CheatTest): number | string {
    const why = this.problem(t);
    if (why) return why;
    const old = this.s, v = t.value ?? 0;
    const alive = new Uint8Array(0x10000), rel = new Uint8Array(0x10000), prev = mem.slice(0, 0x10000);
    let count = 0;
    if (this.size === 2) for (let a = this.start; a < this.last; a++) {
      if (old && !old.alive[a]) continue;
      // the pair read with the low byte first, and with the high one
      const lo = mem[a] | (mem[a + 1] << 8), hi = (mem[a] << 8) | mem[a + 1];
      const plo = old ? old.prev[a] | (old.prev[a + 1] << 8) : lo, phi = old ? (old.prev[a] << 8) | old.prev[a + 1] : hi;
      const w = old ? old.rel[a] : W_ANY, r = ways16(t.how, v, lo, plo, w & W_BOTH) | (ways16(t.how, v, hi, phi, (w >> 2) & W_BOTH) << 2);
      if (r) { alive[a] = 1; rel[a] = r; count++; }
    }
    else for (let a = this.start; a < this.end; a++) {
      if (old && !old.alive[a]) continue;
      const b = mem[a], p = old ? old.prev[a] : b;
      let r = old ? old.rel[a] : REL_ANY, ok: boolean;
      switch (t.how) {
        case 'any': ok = true; break;
        case 'shown': r &= relsOf(b, v); ok = r !== 0; break;
        case 'is': ok = b === v; break;
        case 'not': ok = b !== v; break;
        case 'below': ok = b < v; break;
        case 'above': ok = b > v; break;
        case 'same': ok = b === p; break;
        case 'changed': ok = b !== p; break;
        case 'down': ok = b < p; break;
        case 'up': ok = b > p; break;
        case 'downBy': ok = b === ((p - v) & 0xff); break;
        case 'upBy': ok = b === ((p + v) & 0xff); break;
      }
      if (ok) { alive[a] = 1; rel[a] = r; count++; }
    }
    if (old) { this.undone.push(old); if (this.undone.length > UNDO_MOST) this.undone.shift(); } else this.first = prev;
    this.s = { alive, prev, rel, count };
    this.steps = [...this.steps, { test: t, left: count }];
    return count;
  }

  /** the last search taken back (the first one: the search is as new) */
  undo(): boolean {
    if (!this.s) return false;
    this.s = this.undone.pop() ?? null;
    this.steps = this.steps.slice(0, -1);
    if (!this.s) { this.first = null; this.steps = []; }
    return true;
  }
  get canUndo(): boolean { return !!this.s && (this.steps.length === 1 || this.undone.length > 0); }

  /** a byte (a pair, by its first byte) taken out by hand */
  drop(a: Addr): void { const s = this.s; if (s?.alive[a]) { s.alive[a] = 0; s.count--; } }

  /** the bytes (the pairs) left, the lowest address first, at most `most` of them */
  list(most = 256): CheatHit[] {
    const s = this.s, out: CheatHit[] = [], f = this.first!;
    if (!s) return out;
    if (this.size === 2) {
      for (let a = this.start; a < this.last && out.length < most; a++) if (s.alive[a]) {
        // (read the 6510's way where both orders are left)
        const r = s.rel[a], g = r & W_BOTH, hiFirst = !g, x = hiFirst ? 1 : 0, y = 1 - x;
        out.push({ addr: a, size: 2, was: s.prev[a + x] | (s.prev[a + y] << 8), first: f[a + x] | (f[a + y] << 8), rel: relText16(r), ...(hiFirst ? { hiFirst } : {}), ...((g || r >> 2) === W_BCD ? { bcd: true as const } : {}) });
      }
      return out;
    }
    for (let a = this.start; a < this.end && out.length < most; a++) if (s.alive[a]) { const rel = cheatRelText(s.rel[a]); out.push({ addr: a, was: s.prev[a], first: f[a], rel, ...(rel === 'in BCD' ? { bcd: true as const } : {}) }); }
    return out;
  }
}

/* ---- the writes of a run ---- */

/** an instruction that wrote a watched byte: where it is, its three bytes then, how many times, and the last byte of
 *  those watched that it wrote */
export interface CheatWriteSeen { pc: Addr; bytes: [number, number, number]; n: number; addr: Addr }

/**
 * The instructions of a run that write the watched bytes: `note` is given the CPU before each instruction, and keeps
 * the ones whose instruction is about to write one of them (accessOf: its mode and the registers as they are, so an
 * indexed or indirect write is found, which the code alone does not say).
 */
export class CheatWrites {
  private readonly mask = new Uint8Array(0x10000);
  /** how many bytes are watched (0: `note` has nothing to do) */
  watched = 0;
  private readonly seen = new Map<number, CheatWriteSeen>();
  /** counts up as an instruction is seen for the first time (for what draws the list) */
  n = 0;

  /** the bytes watched from now on (what was seen of the ones still watched is kept) */
  watch(addrs: Iterable<Addr>): void {
    this.mask.fill(0); this.watched = 0;
    for (const a of addrs) if (a >= 0 && a < 0x10000 && !this.mask[a]) { this.mask[a] = 1; this.watched++; }
    for (const [k, w] of this.seen) if (!this.mask[w.addr]) this.seen.delete(k);
  }
  watches(a: Addr): boolean { return !!this.mask[a & 0xffff]; }
  clear(): void { this.seen.clear(); this.n++; }

  note(peek: Peek, cpu: { pc: number; x: number; y: number }): void {
    if (!this.watched) return;
    const acc = accessOf(peek, cpu);
    if (acc < 0 || !(acc & ACCESS_WRITE) || !this.mask[acc & 0xffff]) return;
    const pc = cpu.pc & 0xffff, addr = acc & 0xffff, key = pc * 0x10000 + addr, w = this.seen.get(key);
    if (w) { w.n++; return; }
    this.seen.set(key, { pc, bytes: [peek(pc), peek((pc + 1) & 0xffff), peek((pc + 2) & 0xffff)], n: 1, addr });
    this.n++;
  }

  /** the instructions seen writing `addr`, the one that wrote it most first */
  of(addr: Addr): CheatWriteSeen[] { return [...this.seen.values()].filter(w => w.addr === addr).sort((a, b) => b.n - a.n || a.pc - b.pc); }
}

/* ---- the memory read as code ---- */

/** an instruction starts here; a byte of one */
export const CHEAT_OP = 1, CHEAT_IN = 2;

/**
 * Memory read as code from the instructions known (`seeds`: the ones that ran, the listing's), each followed to where
 * it goes: the next one, a branch's and a JMP's target, a JSR's routine. An undocumented opcode that is no seed ends
 * the reading (data, most likely), as does an instruction that would start inside another. `follow`: an address a
 * jump goes to may be read (RAM that can hold the program's code: not where a ROM is).
 * CHEAT_OP where an instruction starts, CHEAT_IN on its other bytes.
 */
export function cheatCode(peek: Peek, seeds: Iterable<Addr>, follow: (a: Addr) => boolean = () => true): Uint8Array {
  const code = new Uint8Array(0x10000), todo: number[] = [];
  const read = (start: Addr, seed: boolean) => {
    let a = start, first = seed;
    while (a >= 0 && a < 0x10000 && !code[a]) {
      const o = OPC[peek(a)];
      if (o.jam || (o.ill && !first) || a + o.len > 0x10000) return;
      for (let i = 1; i < o.len; i++) if (code[a + i]) return;
      code[a] = CHEAT_OP; for (let i = 1; i < o.len; i++) code[a + i] = CHEAT_IN;
      first = false;
      const t = o.flow === 'br' ? (a + 2 + ((peek(a + 1) ^ 0x80) - 0x80)) & 0xffff : o.flow === 'jmp' || o.flow === 'jsr' ? peek(a + 1) | (peek(a + 2) << 8) : -1;
      if (t >= 0 && !code[t] && follow(t)) todo.push(t);
      if (o.flow === 'jmp' || o.flow === 'jmpi' || o.flow === 'ret' || o.flow === 'brk') return;
      a += o.len;
    }
  };
  for (const s of seeds) if (s >= 0 && s < 0x10000 && !code[s]) { read(s, true); while (todo.length) read(todo.pop()!, false); }
  return code;
}

/** where a jump may be followed in a C64's memory: not where its ROMs and its I/O are (code there is known only by
 *  having run) */
export const cheatFollowsRam = (a: Addr): boolean => a < 0xa000 || (a >= 0xc000 && a < 0xd000);

const opAt = (peek: Peek, a: Addr): OpcodeInfo => OPC[peek(a) & 0xff];
const operand = (peek: Peek, a: Addr, o: OpcodeInfo): number => (o.len === 3 ? peek(a + 1) | (peek(a + 2) << 8) : o.len === 2 ? peek(a + 1) : -1);
/** the instruction that ends where the one at `a` starts (straight before it in the code read); -1: none */
function before(code: Uint8Array, peek: Peek, a: Addr): number {
  for (let n = 1; n <= 3; n++) { const p = a - n; if (p >= 0 && code[p] === CHEAT_OP && OPC[peek(p)].len === n) return p; }
  return -1;
}
const next = (code: Uint8Array, peek: Peek, a: Addr): number => { const n = a + OPC[peek(a)].len; return n < 0x10000 && code[n] === CHEAT_OP ? n : -1; };

/** what an instruction does to a byte of memory */
export type CheatWriteKind = 'dec' | 'inc' | 'store' | 'shift';
/** An instruction of the code that writes the byte: `indexed`: by an index or a pointer (seen in a run, or its base
 *  is within a page before the byte), so it may write other bytes too. */
export interface CheatWriter { pc: Addr; kind: CheatWriteKind; text: string; indexed: boolean; ran?: number }

const kindOf = (o: OpcodeInfo): CheatWriteKind | null =>
  o.access === 'write' ? 'store' : o.access !== 'rmw' ? null : o.mn === 'DEC' || o.mn === 'DCP' ? 'dec' : o.mn === 'INC' || o.mn === 'ISC' ? 'inc' : 'shift';

const textAt = (peek: Peek, a: Addr): string => disassembleBytes([peek(a), peek((a + 1) & 0xffff), peek((a + 2) & 0xffff)], a)[0]?.text ?? '';

/**
 * The instructions of the code read (`code`: cheatCode) that write the byte at `addr`: by its address, or indexed
 * from a base at most a page before it (which may be another table's: `indexed`). `seen`: the ones a run was seen
 * writing it with (CheatWrites.of), which are in whatever the code says, and first.
 */
export function cheatWriters(peek: Peek, code: Uint8Array, addr: Addr, seen: readonly CheatWriteSeen[] = []): CheatWriter[] {
  const out = new Map<Addr, CheatWriter>();
  for (const w of seen) {
    // (the instruction is still there as it ran)
    if (peek(w.pc) !== w.bytes[0]) continue;
    const o = opAt(peek, w.pc), k = kindOf(o); if (!k) continue;
    out.set(w.pc, { pc: w.pc, kind: k, text: textAt(peek, w.pc), indexed: !(o.mode === 'abs' || o.mode === 'zp'), ran: w.n });
  }
  for (let a = 0; a < 0x10000; a++) {
    if (code[a] !== CHEAT_OP || out.has(a)) continue;
    const o = opAt(peek, a), k = kindOf(o); if (!k) continue;
    const t = operand(peek, a, o);
    const direct = (o.mode === 'abs' || o.mode === 'zp') && t === addr;
    const indexed = (o.mode === 'abx' || o.mode === 'aby' || ((o.mode === 'zpx' || o.mode === 'zpy') && addr < 0x100)) && addr >= t && addr - t < 0x100;
    if (direct || indexed) out.set(a, { pc: a, kind: k, text: textAt(peek, a), indexed: !direct });
  }
  const rank = (w: CheatWriter) => (w.ran ? 0 : 2) + (w.indexed ? 1 : 0);
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || (b.ran ?? 0) - (a.ran ?? 0) || a.pc - b.pc);
}

/* ---- the recipes ---- */

/** how sure a recipe is: 2 the code after it gets what it got before (but the count stays); 1 it may change what the
 *  code after it reads (a register, a flag): to be tried */
export type CheatSure = 1 | 2;
/** What to write over an instruction so that a count stays. `kind`: `keep` holds the byte as it is, `start` changes
 *  the value it is set to (its poke's value is a suggestion: any value will do). `way`: what the instruction does to
 *  the count that the recipe stops, where the code says (a store of another value has none). */
export interface CheatOffer { title: string; why: string; kind: 'keep' | 'start'; pokes: Required<CheatPoke>[]; text: string; sure: CheatSure; at: Addr; way?: 'down' | 'up' }

type Reg = 'a' | 'x' | 'y';
const READS_A = new Set(['STA', 'PHA', 'TAX', 'TAY', 'ADC', 'SBC', 'AND', 'ORA', 'EOR', 'CMP', 'BIT', 'SAX']);
const WRITES: Record<Reg, ReadonlySet<string>> = { a: new Set(['LDA', 'PLA', 'TXA', 'TYA']), x: new Set(['LDX', 'TAX', 'TSX']), y: new Set(['LDY', 'TAY']) };
const READS_X = new Set(['STX', 'TXA', 'TXS', 'INX', 'DEX', 'CPX', 'SAX']), READS_Y = new Set(['STY', 'TYA', 'INY', 'DEY', 'CPY']);
function readsReg(o: OpcodeInfo, r: Reg): boolean {
  if (o.ill) return true;
  if (r === 'a') return READS_A.has(o.mn) || o.mode === 'acc';
  if (r === 'x') return READS_X.has(o.mn) || o.mode === 'zpx' || o.mode === 'abx' || o.mode === 'izx';
  return READS_Y.has(o.mn) || o.mode === 'zpy' || o.mode === 'aby' || o.mode === 'izy';
}

/** The register is written before it is read on every way the code goes from `at` on (a few instructions far): what
 *  is in it there is not needed. A JSR, a return and a jump through a pointer may need it. */
export function cheatRegDead(peek: Peek, at: Addr, r: Reg): boolean {
  const seen = new Set<number>(), todo: [number, number][] = [[at, 0]];
  while (todo.length) {
    let [a, depth] = todo.pop()!;
    for (; ; depth++) {
      if (depth > 16 || seen.size > 96 || a < 0 || a > 0xffff) return false;
      if (seen.has(a)) break;
      seen.add(a);
      const o = opAt(peek, a);
      if (o.jam || readsReg(o, r)) return false;
      if (WRITES[r].has(o.mn)) break;
      if (o.flow === 'jsr' || o.flow === 'ret' || o.flow === 'jmpi' || o.flow === 'brk') return false;
      if (o.flow === 'jmp') { a = peek(a + 1) | (peek(a + 2) << 8); continue; }
      if (o.flow === 'br') todo.push([(a + 2 + ((peek(a + 1) ^ 0x80) - 0x80)) & 0xffff, depth + 1]);
      a += o.len;
    }
  }
  return true;
}

/** the opcodes that read a byte without changing it, by the mode of the instruction they replace */
const LOADS: Partial<Record<OpcodeInfo['mode'], Partial<Record<Reg | 'bit', number>>>> = {
  abs: { a: 0xad, x: 0xae, y: 0xac, bit: 0x2c }, zp: { a: 0xa5, x: 0xa6, y: 0xa4, bit: 0x24 }, abx: { a: 0xbd, y: 0xbc }, zpx: { a: 0xb5, y: 0xb4 }, aby: { a: 0xb9, x: 0xbe }, zpy: { x: 0xb6 },
};

const pokesOf = (peek: Peek, at: Addr, bytes: readonly number[]): Required<CheatPoke>[] =>
  bytes.map((value, i) => ({ at: at + i, value, was: peek(at + i) })).filter(p => p.value !== p.was);
const withBytes = (peek: Peek, at: Addr, bytes: readonly number[]): string =>
  disassembleBytes([...bytes, peek(at + bytes.length), peek(at + bytes.length + 1)].slice(0, Math.max(3, bytes.length)), at).slice(0, bytes.every(b => b === 0xea) ? bytes.length : 1).map(l => l.text).join(' / ');
const offer = (peek: Peek, at: Addr, bytes: readonly number[], o: Omit<CheatOffer, 'pokes' | 'text' | 'at'>): CheatOffer => ({ ...o, at, pokes: pokesOf(peek, at, bytes), text: withBytes(peek, at, bytes) });
const nops = (n: number): number[] => new Array<number>(n).fill(0xea);

/** a value to start with in place of `n`: the most a digit, two BCD digits or a byte hold */
export const cheatStartValue = (n: number): number => (n <= 9 ? 9 : (n & 0x0f) <= 9 && (n >> 4) <= 9 ? 0x99 : 0xff);

/** the flag of the count the instruction after `a` branches on: z (BNE, BEQ), n (BPL, BMI); null: none of them */
function flagRead(code: Uint8Array, peek: Peek, a: Addr): 'z' | 'n' | null {
  const n = next(code, peek, a) >= 0 ? next(code, peek, a) : a + OPC[peek(a)].len;
  if (n > 0xffff) return null;
  const mn = OPC[peek(n)].mn;
  return mn === 'BNE' || mn === 'BEQ' ? 'z' : mn === 'BPL' || mn === 'BMI' ? 'n' : null;
}

/**
 * What can be written over the instruction at `pc`, which writes a count, so that the count stays (the best first):
 *  - a DEC or an INC whose result nothing branches on: NOPs;
 *  - one a BPL or BMI follows: BIT (the sign flag is the value's, no register is changed);
 *  - one a BNE or BEQ follows: a load of the byte into a register the code after it does not need (LDA, LDX, LDY: the
 *    zero flag is the value's), else LDA, to be tried;
 *  - a store (STA, STX, STY): the `SBC #n` or `ADC #n` before it with #0, the DEX, DEY, INX or INY before it as NOP;
 *    the `LDA #n` it stores as another value to start with; and the store itself as NOPs.
 */
export function cheatOffers(peek: Peek, code: Uint8Array, pc: Addr): CheatOffer[] {
  const o = opAt(peek, pc), k = kindOf(o), out: CheatOffer[] = [];
  if (!k) return out;
  const what = textAt(peek, pc);
  if (k === 'dec' || k === 'inc') {
    const flag = o.ill ? null : flagRead(code, peek, pc), way: 'down' | 'up' = k === 'dec' ? 'down' : 'up', loads = LOADS[o.mode] ?? {};
    if (flag === 'n' && loads.bit != null) out.push(offer(peek, pc, [loads.bit], { kind: 'keep', way, sure: 2, title: `Never counted ${way}`, why: `${what} becomes a BIT of the same byte: the count stays, the sign flag the branch after it reads is the value's, and no register is changed` }));
    if (flag) {
      const regs = (['a', 'x', 'y'] as Reg[]).filter(r => loads[r] != null), dead = regs.find(r => cheatRegDead(peek, pc + o.len, r));
      const r = dead ?? regs[0];
      if (r) out.push(offer(peek, pc, [loads[r]!], { kind: 'keep', way, sure: dead ? 2 : 1, title: `Never counted ${way}`, why: `${what} becomes a load of the same byte: the count stays, and the flags the branch after it reads are the value's. ${dead ? `${r.toUpperCase()} is written again before the code after it reads it` : `${r.toUpperCase()} is changed by it, and the code after it may need what was there: to be tried`}` }));
    }
    out.push(offer(peek, pc, nops(o.len), { kind: 'keep', way, sure: flag ? 1 : 2, title: `Never counted ${way}`, why: flag ? `${what} becomes NOPs: the count stays, but the branch after it reads the flags of whatever ran before` : `${what} becomes NOPs: the count stays, and nothing branches on it straight after` }));
    return out;
  }
  if (k === 'shift') { out.push(offer(peek, pc, nops(o.len), { kind: 'keep', sure: 1, title: 'Never changed here', why: `${what} becomes NOPs: the byte stays as it is, and the flags it would have set are those of whatever ran before` })); return out; }
  // a store: where its register's value comes from, straight before it
  const reg: Reg | null = o.mn === 'STA' ? 'a' : o.mn === 'STX' ? 'x' : o.mn === 'STY' ? 'y' : null;
  if (reg) {
    const step = reg === 'x' ? ['DEX', 'INX'] : reg === 'y' ? ['DEY', 'INY'] : [], load = reg === 'a' ? 'LDA' : reg === 'x' ? 'LDX' : 'LDY';
    for (let p = before(code, peek, pc), n = 0; p >= 0 && n < 6; p = before(code, peek, p), n++) {
      const q = opAt(peek, p), t = textAt(peek, p);
      if (q.flow !== 'seq' || q.ill) break;
      if (reg === 'a' && (q.mn === 'SBC' || q.mn === 'ADC') && q.mode === 'imm') {
        if (peek(p + 1) !== 0) out.push(offer(peek, p, [peek(p), 0], { kind: 'keep', way: q.mn === 'SBC' ? 'down' : 'up', sure: 2, title: q.mn === 'SBC' ? 'Nothing is taken from it' : 'Nothing is added to it', why: `${t} before ${what} becomes #0: the same value is stored, and the flags are the value's` }));
        break;
      }
      if (step.includes(q.mn)) { out.push(offer(peek, p, [0xea], { kind: 'keep', way: q.mn.startsWith('DE') ? 'down' : 'up', sure: 1, title: `Never counted ${q.mn.startsWith('DE') ? 'down' : 'up'}`, why: `${t} before ${what} becomes a NOP: the same value is stored; the flags are those of what ran before it (the load of the count, as a rule)` })); break; }
      if (q.mn === load && q.mode === 'imm') {
        const v = peek(p + 1), to = cheatStartValue(v);
        // (a count set to 0 counts up, or is a flag: no number to start with)
        if (v !== 0 && to !== v) out.push(offer(peek, p, [peek(p), to], { kind: 'start', sure: 2, title: `Starts at ${to} in place of ${v}`, why: `${t} is the value ${what} sets it to: another value there is what it starts at (any value can be written)` }));
        break;
      }
      if (WRITES[reg].has(q.mn) || (reg === 'a' && (q.mn === 'AND' || q.mn === 'ORA' || q.mn === 'EOR' || q.mode === 'acc'))) break;
    }
  }
  if (!out.some(x => x.kind === 'keep')) out.push(offer(peek, pc, nops(o.len), { kind: 'keep', sure: out.length ? 1 : 2, title: 'Never written here', why: `${what} becomes NOPs: this instruction no longer writes the byte (a store sets no flags)` }));
  else out.push(offer(peek, pc, nops(o.len), { kind: 'keep', sure: 1, title: 'Never written here', why: `${what} becomes NOPs: this instruction no longer writes the byte, but the flags after it are those of the count it would have stored` }));
  return out.filter(x => x.pokes.length > 0);
}

/* ---- the scan ---- */

/** a place the code sets a byte to a number: the load (`at`: its operand is at at + 1) and the value */
export interface CheatInit { at: Addr; value: number }
/** A byte the code counts down (or takes from): where, what sets it and to what, and what it looks like. `sites`: the
 *  instructions that write it when it goes down. `score`: 3 looks like lives, 2 a count with a start and an end, 1 a
 *  count. */
export interface CheatCounter { addr: Addr; sites: Addr[]; inits: CheatInit[]; reads: number; guess: string; score: 1 | 2 | 3 }
/** a read of one of the VIC's collision registers ($d01e sprite to sprite, $d01f sprite to background), and what to
 *  write over it so that it reads no collision (null: nothing as long as it is) */
export interface CheatCollision { at: Addr; reg: 0xd01e | 0xd01f; text: string; offer: CheatOffer | null }
export interface CheatScan { counters: CheatCounter[]; collisions: CheatCollision[]; instructions: number }

/** a branch straight after the instruction at `a`: the code goes by what it left in the flags */
const branches = (code: Uint8Array, peek: Peek, a: Addr): boolean => { const n = a + OPC[peek(a)].len; return n <= 0xffff && OPC[peek(n)].flow === 'br'; };
/** how far back the branch after a DEC goes at most for the DEC to be a loop's count */
const LOOP_SPAN = 40;
/** The DEC at `a` of the byte `t`, with a branch to `to` straight after it, counts a loop: the branch goes a short
 *  way back, and nothing else from there to the DEC reads or writes the byte. */
function loopCount(code: Uint8Array, peek: Peek, a: Addr, t: Addr, to: Addr): boolean {
  if (to > a || a - to > LOOP_SPAN) return false;
  for (let p = to; p < a; p++) { if (code[p] !== CHEAT_OP) continue; const o = opAt(peek, p); if ((o.mode === 'abs' || o.mode === 'zp') && o.access && operand(peek, p, o) === t) return false; }
  return true;
}

/** how far after the instruction that counts a byte down the code sets it again, for the byte to be a delay */
const DELAY_SPAN = 24;
/** more places than this that count a byte down: it is working storage, not a count of the game's */
const WORK_SITES = 4;
/** the reads that ask about a byte when a branch follows */
const ASKS = new Set(['LDA', 'LDX', 'LDY', 'CMP', 'CPX', 'CPY', 'BIT']);
/** the load-immediate that reads no collision, by the mnemonic that reads the register */
const NO_HIT: Record<string, number> = { LDA: 0xa9, LDX: 0xa2, LDY: 0xa0, AND: 0x29, ORA: 0x09, EOR: 0x49 };

/**
 * Every count of the code read, without a search: bytes that a DEC, an `SBC #n` + STA or a DEX/DEY + STX/STY takes
 * down, apart from the counts of loops (a DEC with a branch a short way back straight after it, to a loop that does nothing
 * else with the byte). One set to 2-9 somewhere, with a branch on it after it is counted down or a read of it elsewhere
 * that a branch follows, looks like lives; one set to more, like energy or time; one set again right where it has run
 * out is a delay (a player's tempo, an animation's wait), and is listed last. And the reads of the
 * VIC's collision registers, with what makes each read no collision.
 */
export function cheatScan(peek: Peek, code: Uint8Array): CheatScan {
  interface Stat { sites: Set<Addr>; tested: boolean; asked: boolean; inits: CheatInit[]; reads: number }
  const stats = new Map<Addr, Stat>(), collisions: CheatCollision[] = [];
  const of = (a: Addr): Stat => { let s = stats.get(a); if (!s) stats.set(a, s = { sites: new Set(), tested: false, asked: false, inits: [], reads: 0 }); return s; };
  /** the read at `a` is a question: a branch straight after it, or after the compare with a number that follows it */
  const asks = (a: Addr, o: OpcodeInfo): boolean => {
    if (!ASKS.has(o.mn)) return false;
    if (branches(code, peek, a)) return true;
    const n = a + o.len, q = n <= 0xffff ? OPC[peek(n)] : null;
    return !!q && code[n] === CHEAT_OP && (q.mn === 'CMP' || q.mn === 'CPX' || q.mn === 'CPY') && branches(code, peek, n);
  };
  let instructions = 0;
  for (let a = 0; a < 0x10000; a++) {
    if (code[a] !== CHEAT_OP) continue;
    instructions++;
    const o = opAt(peek, a);
    if (o.mode !== 'abs' && o.mode !== 'zp') continue;
    const t = operand(peek, a, o);
    if (o.access === 'read') {
      if (t === 0xd01e || t === 0xd01f) {
        const to = NO_HIT[o.mn];
        collisions.push({ at: a, reg: t, text: textAt(peek, a), offer: to != null ? offer(peek, a, [to, 0, 0xea], { kind: 'keep', sure: 2, title: t === 0xd01e ? 'No sprite hits a sprite' : 'No sprite hits the background', why: `${textAt(peek, a)} reads the VIC's ${t === 0xd01e ? 'sprite to sprite' : 'sprite to background'} collisions: with #0 in its place the code after it sees none` }) : null });
      } else if (stats.has(t) || t < 0xd000 || t >= 0xe000) { const s = of(t); s.reads++; if (asks(a, o)) s.asked = true; }
      continue;
    }
    // (the hardware's registers and the 6510's port are no counts)
    if ((t >= 0xd000 && t < 0xe000) || t < 2) continue;
    if (o.mn === 'DEC') {
      const n = a + o.len, q = OPC[peek(n)];
      // (a loop's count: a branch a short way back straight after it, to a loop that does nothing else with the byte;
      // the main loop of a game is further away, or shows the count)
      if (q.flow === 'br' && code[n] === CHEAT_OP && loopCount(code, peek, a, t, (n + 2 + ((peek(n + 1) ^ 0x80) - 0x80)) & 0xffff)) continue;
      const s = of(t); s.sites.add(a); if (branches(code, peek, a) || q.mn === 'LDA' || q.mn === 'CMP') s.tested = true;
    } else if (o.mn === 'STA' || o.mn === 'STX' || o.mn === 'STY') {
      const load = o.mn === 'STA' ? 'LDA' : o.mn === 'STX' ? 'LDX' : 'LDY', down = o.mn === 'STX' ? 'DEX' : o.mn === 'STY' ? 'DEY' : '';
      for (let p = before(code, peek, a), n = 0; p >= 0 && n < 6; p = before(code, peek, p), n++) {
        const q = opAt(peek, p);
        if (q.flow !== 'seq' || q.ill) break;
        if (o.mn === 'STA' && q.mn === 'SBC' && q.mode === 'imm') {
          // (the count itself is what is taken from: its load is before the SBC)
          for (let l = before(code, peek, p), m = 0; l >= 0 && m < 3; l = before(code, peek, l), m++) { const lo = opAt(peek, l); if (lo.mn === 'LDA') { if (operand(peek, l, lo) === t && lo.mode === o.mode) { const s = of(t); s.sites.add(a); s.tested = s.tested || branches(code, peek, a); } break; } if (lo.flow !== 'seq') break; }
          break;
        }
        if (q.mn === down) { const l = before(code, peek, p); if (l >= 0 && opAt(peek, l).mn === load && operand(peek, l, opAt(peek, l)) === t) { const s = of(t); s.sites.add(a); s.tested = s.tested || branches(code, peek, a); } break; }
        if (q.mn === load && q.mode === 'imm') { of(t).inits.push({ at: p, value: peek(p + 1) }); break; }
        if (q.mn === load || BRANCHES.has(q.mn)) break;
        // (one load can set several bytes: lda #3 / sta lives / sta bombs)
        if (q.access === 'write' || q.mn === 'SEC' || q.mn === 'CLC' || q.mn === 'SED' || q.mn === 'CLD' || q.mn === 'NOP') continue;
        if (o.mn === 'STA' ? q.mn !== 'LDX' && q.mn !== 'LDY' && q.mn !== 'INX' && q.mn !== 'INY' && q.mn !== 'DEX' && q.mn !== 'DEY' : true) break;
      }
    }
  }
  const counters: CheatCounter[] = [];
  for (const [addr, s] of stats) {
    if (!s.sites.size) continue;
    // (lives start at two or more: a byte set to 1 alone is a flag, or a delay of one round)
    const starts = [...new Set(s.inits.map(i => i.value))].filter(v => v > 0), few = starts.filter(v => v >= 2 && v <= 9), many = starts.filter(v => v > 9);
    // (the code goes by the count: a branch straight after it is counted down, or a read of it elsewhere that is one)
    const tested = s.tested || s.asked, how = s.tested ? 'with a branch on it' : 'and tested elsewhere';
    // A delay: set again right where it has run out (dec / bne / lda #n / sta), as a music player's tempo and an
    // animation's wait are. Lives are set where the game starts, far from where one is lost.
    // (one set to more than 9 is listed as energy or time either way)
    const again = !many.length && s.inits.some(i => [...s.sites].some(d => i.at > d && i.at - d <= DELAY_SPAN));
    // (a byte counted down in many places is working storage: a pointer, a coordinate)
    const score: 1 | 2 | 3 = again || s.sites.size > WORK_SITES ? 1 : tested && few.length && s.sites.size <= 3 ? 3 : (tested && starts.length) || few.length ? 2 : 1;
    const guess = again ? `A delay: counted down, and set to ${starts.join(', ') || 0} again where it runs out` : score === 3 ? `Lives? Set to ${few.join(', ')}, counted down in ${s.sites.size === 1 ? 'one place' : `${s.sites.size} places`}, ${how}`
      : score === 2 ? `${many.length ? 'Energy or time? ' : ''}Set to ${starts.map(v => (v > 9 ? `${v} ($${h2(v)})` : String(v))).join(', ')}, counted down${tested ? ` ${how}` : ''}`
      : `Counted down${tested ? ` ${how}` : ''}${starts.length ? `, set to ${starts.join(', ')}` : ''}`;
    counters.push({ addr, sites: [...s.sites].sort((a, b) => a - b), inits: s.inits.sort((a, b) => a.at - b.at), reads: s.reads, guess, score });
  }
  counters.sort((a, b) => b.score - a.score || a.addr - b.addr);
  return { counters, collisions, instructions };
}

/* ---- cheats ---- */

/** The cheat that holds the byte at `addr`: the best recipe for each instruction that takes it down (`sites`; null:
 *  every instruction that writes it by its address). Null: the code has none. `sure`: the least sure of its recipes. */
export function cheatKeep(peek: Peek, code: Uint8Array, addr: Addr, sites: readonly Addr[] | null = null, seen: readonly CheatWriteSeen[] = []): CheatKept | null {
  let bests = keepBests(peek, code, addr, sites, seen);
  // Of every instruction that writes it, the ones that take it down are what a cheat stops: the one that gives an
  // extra life (INC, ADC) and a store of another value stay. A byte nothing counts down (hits counted up, a clock)
  // is held by all of them.
  if (!sites && bests.some(b => b.way === 'down')) bests = bests.filter(b => b.way === 'down');
  return keptOf(bests);
}

/**
 * The cheat that holds a value of 16 bits, its low byte at `lo` and its high one at `hi`: the low byte as cheatKeep
 * holds a byte, and of the high byte only what counts it down (a DEC, an SBC #n). The `sbc #0` that takes the borrow
 * into the high byte has nothing to take while the low byte stays, and a store to the high byte that takes nothing
 * from it is what sets it. Null: the code has none.
 */
export function cheatKeep16(peek: Peek, code: Uint8Array, lo: Addr, hi: Addr, seenLo: readonly CheatWriteSeen[] = [], seenHi: readonly CheatWriteSeen[] = []): CheatKept | null {
  let low = keepBests(peek, code, lo, null, seenLo);
  const high = keepBests(peek, code, hi, null, seenHi).filter(b => b.way === 'down');
  if (high.length || low.some(b => b.way === 'down')) low = low.filter(b => b.way === 'down');
  return keptOf([...low, ...high]);
}

/** a cheat that holds a count: its bytes, the least sure of its recipes, and what it does in words */
export interface CheatKept { pokes: Required<CheatPoke>[]; sure: CheatSure; how: string }

/** the best recipe that keeps the byte for each instruction that writes it (`sites`: for these) */
function keepBests(peek: Peek, code: Uint8Array, addr: Addr, sites: readonly Addr[] | null, seen: readonly CheatWriteSeen[]): CheatOffer[] {
  const at = sites ?? cheatWriters(peek, code, addr, seen).filter(w => (!w.indexed || w.ran) && w.kind !== 'shift').map(w => w.pc);
  const bests: CheatOffer[] = [];
  for (const pc of at) {
    const best = cheatOffers(peek, code, pc).find(o => o.kind === 'keep');
    // (a store of a number, `lda #3 / sta lives`, sets it: that is not what takes it down)
    if (!best || (!sites && opAt(peek, pc).access === 'write' && best.at === pc && cheatOffers(peek, code, pc).some(o => o.kind === 'start'))) continue;
    bests.push(best);
  }
  return bests;
}
function keptOf(bests: readonly CheatOffer[]): CheatKept | null {
  const pokes = new Map<Addr, Required<CheatPoke>>(), how: string[] = [];
  let sure: CheatSure = 2;
  for (const best of bests) {
    for (const p of best.pokes) pokes.set(p.at, p);
    if (best.sure < sure) sure = best.sure;
    how.push(`$${h4(best.at)}: ${best.text}`);
  }
  return pokes.size ? { pokes: [...pokes.values()].sort((a, b) => a.at - b.at), sure, how: how.join('; ') } : null;
}

/** how a cheat stands in the memory: `on` its bytes are there; `ready` the code it is written over is there as it
 *  was; `gone` neither (another part of the game is loaded there, or it is not unpacked yet); a freeze is `held` when
 *  the byte has its value, else `ready` */
export type CheatState = 'on' | 'ready' | 'gone' | 'held';
export function cheatState(c: Pick<Cheat, 'pokes'>, peek: Peek): CheatState {
  if (!c.pokes.length) return 'gone';
  if (c.pokes.every(p => p.was == null)) return c.pokes.every(p => peek(p.at) === p.value) ? 'held' : 'ready';
  let on = 0;
  for (const p of c.pokes) { const b = peek(p.at); if (b === p.value) on++; else if (p.was == null || b !== p.was) return 'gone'; }
  return on === c.pokes.length ? 'on' : 'ready';
}

/** a cheat is a freeze: it holds bytes at a value (none of its bytes replaces code) */
export const cheatFreezes = (c: Pick<Cheat, 'pokes'>): boolean => c.pokes.length > 0 && c.pokes.every(p => p.was == null);

/** The cheats that are on written into the memory where they are not: a cheat over code only where every byte it
 *  replaces is there as it was (or already written), a freeze wherever the byte has another value. How many bytes
 *  were written. */
export function cheatsApply(cheats: readonly Cheat[], peek: Peek, poke: (a: Addr, v: number) => void): number {
  let n = 0;
  for (const c of cheats) {
    if (c.off || !c.pokes.length) continue;
    const s = cheatState(c, peek);
    if (s !== 'ready') continue;
    for (const p of c.pokes) if (peek(p.at) !== p.value) { poke(p.at, p.value); n++; }
  }
  return n;
}

/** A cheat taken out of the memory (switched off, or removed): the code it replaced is written back where its bytes
 *  are. A freeze only lets go. How many bytes were written. */
export function cheatRevert(c: Pick<Cheat, 'pokes'>, peek: Peek, poke: (a: Addr, v: number) => void): number {
  if (cheatFreezes(c)) return 0;
  const s = cheatState(c, peek);
  if (s === 'gone') return 0;
  let n = 0;
  for (const p of c.pokes) if (p.was != null && peek(p.at) === p.value && p.value !== p.was) { poke(p.at, p.was); n++; }
  return n;
}

/** The cheat as the POKEs of a magazine's listing: `POKE 2082,173: POKE 2083,5`. */
export const cheatBasic = (c: Pick<Cheat, 'pokes'>): string => c.pokes.map(p => `POKE ${p.at},${p.value}`).join(': ');

/** The cheats as text: each one's name and what it does as a REM, and its POKEs (decimal, as BASIC and a freezer's
 *  POKE screen take them), with the bytes in hex after it. */
export function cheatsText(cheats: readonly Cheat[]): string {
  return cheats.map(c => `REM ${c.name.toUpperCase()}${cheatFreezes(c) ? ' (HELD AT THE VALUE WHILE IT IS ON)' : ''}\n${cheatBasic(c)}\nREM ${c.pokes.map(p => `$${h4(p.at)}: ${p.was != null ? `${h2(p.was)} -> ` : ''}${h2(p.value)}`).join(', ')}`).join('\n\n');
}

/** the cheat's bytes in runs of addresses that follow each other: each a range a patch can be written over */
export function cheatRuns(c: Pick<Cheat, 'pokes'>): { start: Addr; bytes: number[]; was: number[] }[] {
  const out: { start: Addr; bytes: number[]; was: number[] }[] = [];
  for (const p of [...c.pokes].filter(p => p.was != null).sort((a, b) => a.at - b.at)) {
    const last = out[out.length - 1];
    if (last && last.start + last.bytes.length === p.at) { last.bytes.push(p.value); last.was.push(p.was!); } else out.push({ start: p.at, bytes: [p.value], was: [p.was!] });
  }
  return out;
}

/** A name of the project's cheats that none of them has: `name`, or with a number after it. */
export function cheatName(cheats: readonly Pick<Cheat, 'name'>[], name: string): string {
  const has = new Set(cheats.map(c => c.name));
  if (!has.has(name)) return name;
  for (let n = 2; ; n++) if (!has.has(`${name} ${n}`)) return `${name} ${n}`;
}
