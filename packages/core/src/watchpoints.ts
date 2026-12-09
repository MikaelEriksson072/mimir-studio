/* =====================================================================
 * Watchpoints (spec 13.2f): memory Mimir's debugger watches, a byte or a range of them (Project.accessStops, with the
 * bytes of Project.watches). Each is followed through a run: how many times it was read and written, and the last
 * write (the instruction, the value before and after). What stops the run is the watchpoint's `on`:
 *   write    before an instruction writes it            read     before an instruction reads it
 *   access   before an instruction reads or writes it   change   after an instruction that left another value in it
 *   none     never: it is watched only
 * and its condition (`when`, break-cond.ts with `value`, `old` and `addr`; `every`: every n-th time only). A write
 * with a condition stops after its instruction, since the value it writes is not known before; a read stops before it
 * (the value is the one there).
 *
 * A debugger asks before each instruction (watchBefore: the access it is about to make) and after it (watchAfter: what
 * it did), with the state of the run between them (WatchState).
 * ===================================================================== */
import { compileCond, tidyCond, type BreakCond, type CondContext, type CondFn } from './break-cond';
import { accessKey } from './break-list';
import { ACCESS_READ, ACCESS_WRITE, accessOf } from './reasm-debug';
import type { AccessStop, Addr } from './types';

export type WatchOn = AccessStop['on'];
/** the choices, in the order a list offers them */
export const WATCH_ONS: readonly WatchOn[] = ['write', 'read', 'access', 'change', 'none'];

/** what stops the run at a watchpoint, as a list says it */
export const watchOnText = (on: WatchOn): string => (on === 'write' ? 'when written' : on === 'read' ? 'when read' : on === 'access' ? 'when read or written' : on === 'change' ? 'when it changes' : 'never: watched only');
/** (in a sentence: `$d020 stops the run when it is written`) */
export const watchOnSentence = (on: WatchOn): string => (on === 'write' ? 'when it is written' : on === 'read' ? 'when it is read' : on === 'access' ? 'when it is read or written' : on === 'change' ? 'when its value changes' : 'never');

/** a watchpoint's condition (null: none) */
export const watchCond = (s: Pick<AccessStop, 'when' | 'every'>): BreakCond | null => tidyCond({ when: s.when, every: s.every });

/** a write to the watchpoint stops the run after its instruction (else before it) */
export const watchStopsAfter = (s: Pick<AccessStop, 'on' | 'when'>): boolean => s.on === 'change' || (!!s.when?.trim() && (s.on === 'write' || s.on === 'access'));

/** a watchpoint with `on` and its condition as they are kept: one that never stops has no condition */
export function tidyWatch(s: AccessStop): AccessStop {
  const c = s.on === 'none' ? null : watchCond(s);
  return { start: s.start, end: s.end, on: s.on, ...(c?.when ? { when: c.when } : {}), ...(c?.every ? { every: c.every } : {}) };
}

/** a write a watchpoint saw: the byte, its value before and after, and the instruction that wrote it */
export interface WatchWrite { addr: Addr; old: number; value: number; by: Addr }
/** what a run showed of a watchpoint: the times its bytes were read and written, the times its stop held, the last write */
export interface WatchSeen { reads: number; writes: number; hits: number; last?: WatchWrite }
/** a watchpoint that stopped the run: the byte, the access, whether the instruction (`by`) ran already, and the byte's
 *  value (after a write: what it was, and what it is) */
export interface WatchHit { key: string; stop: AccessStop; addr: Addr; how: 'read' | 'write' | 'rmw'; after: boolean; by: Addr; old: number; value: number }

/** a run's state: the access the next instruction makes, and what was seen of each watchpoint (by accessKey) */
export interface WatchState {
  pending: { addr: Addr; wr: boolean; rd: boolean; old: number; pc: Addr; by: Addr } | null;
  seen: Map<string, WatchSeen>;
}
export const newWatchState = (): WatchState => ({ pending: null, seen: new Map() });

interface Ready { s: AccessStop; key: string; fn: CondFn | null; every: number; error?: string }
/** the watchpoints ready for a run: the bytes any of them has, and each with its condition read */
export interface WatchSet { mask: Uint8Array; list: readonly Ready[] }

/** The watchpoints ready for a run (null: none). `names`: the names a condition may use. A condition that cannot be
 *  read holds (the watchpoint then stops as one without it). */
export function watchSet(stops: readonly AccessStop[], names: ReadonlyMap<string, number> = new Map()): WatchSet | null {
  const mask = new Uint8Array(0x10000), list: Ready[] = [];
  for (const s of stops) {
    const a = Math.max(0, s.start), e = Math.min(0x10000, s.end);
    if (!(e > a)) continue;
    mask.fill(1, a, e);
    const c = s.on === 'none' ? null : watchCond(s), r = c?.when ? compileCond(c.when, names, true) : null;
    list.push({ s, key: accessKey(s), fn: r && 'fn' in r ? r.fn : null, every: c?.every ?? 1, ...(r && 'error' in r ? { error: r.error } : {}) });
  }
  return list.length ? { mask, list } : null;
}

/** The watchpoints with every time one's stop holds told (none only every n-th time), and each one's own n by its key:
 *  for a search that counts the times itself (a run backwards, run-back.ts). */
export function watchEachTime(set: WatchSet): { set: WatchSet; every: Map<string, number> } {
  return { set: { mask: set.mask, list: set.list.map(k => ({ ...k, every: 1 })) }, every: new Map(set.list.map(k => [k.key, k.every])) };
}

/** why a watchpoint's condition cannot be read (null: it can, or it has none) */
export const watchCondError = (set: WatchSet | null, key: string): string | null => set?.list.find(k => k.key === key)?.error ?? null;

const seenOf = (st: WatchState, key: string): WatchSeen => { let s = st.seen.get(key); if (!s) st.seen.set(key, s = { reads: 0, writes: 0, hits: 0 }); return s; };
/** the watchpoint's stop holds once more: whether this is a time it stops (every n-th) */
const counted = (st: WatchState, k: Ready): boolean => { const s = seenOf(st, k.key); s.hits++; return k.every <= 1 || s.hits % k.every === 0; };

/** the watchpoint that stops the run before an instruction that makes this access (its condition holding), or null */
function preOf(set: WatchSet, addr: Addr, wr: boolean, rd: boolean, old: number, ctx: () => CondContext): Ready | null {
  for (const k of set.list) {
    if (addr < k.s.start || addr >= k.s.end) continue;
    const on = k.s.on;
    // (a write with a condition is asked about after it: watchAfter)
    const pre = on === 'read' ? rd : on === 'access' ? !wr || !k.fn : on === 'write' ? wr && !k.fn : false;
    if (!pre) continue;
    if (k.fn && !k.fn({ ...ctx(), value: old, old, addr })) continue;
    return k;
  }
  return null;
}

/**
 * Before the instruction at the program counter runs: the access it is about to make is kept for watchAfter, and with
 * `stop` the watchpoint that stops the run before it is the answer (it has not run then). `by`: the instruction's
 * address as the listing has it (asked for only when the access is of a watched byte); `ctx`: what a condition reads of the machine. Without `stop` (the instruction is
 * stepped, or the run goes on from a stop at it) nothing stops and nothing is counted.
 */
export function watchBefore(set: WatchSet, st: WatchState, peek: (a: Addr) => number, cpu: { pc: number; x: number; y: number }, by: () => Addr, ctx: () => CondContext, stop = true): WatchHit | null {
  st.pending = null;
  const acc = accessOf(peek, cpu);
  if (acc < 0 || !set.mask[acc & 0xffff]) return null;
  const addr = acc & 0xffff, wr = (acc & ACCESS_WRITE) !== 0, rd = (acc & ACCESS_READ) !== 0, old = peek(addr) & 0xff;
  if (stop) {
    const k = preOf(set, addr, wr, rd, old, ctx);
    if (k && counted(st, k)) return { key: k.key, stop: k.s, addr, how: wr && rd ? 'rmw' : wr ? 'write' : 'read', after: false, by: by(), old, value: old };
  }
  st.pending = { addr, wr, rd, old, pc: cpu.pc, by: by() };
  return null;
}

/** The watchpoint that would stop the run before the instruction at the program counter (nothing is counted, nothing
 *  kept): what a debugger says of an instruction it stands at. */
export function watchNext(set: WatchSet, peek: (a: Addr) => number, cpu: { pc: number; x: number; y: number }, ctx: () => CondContext): { stop: AccessStop; addr: Addr; how: 'read' | 'write' | 'rmw' } | null {
  const acc = accessOf(peek, cpu);
  if (acc < 0 || !set.mask[acc & 0xffff]) return null;
  const addr = acc & 0xffff, wr = (acc & ACCESS_WRITE) !== 0, rd = (acc & ACCESS_READ) !== 0;
  const k = preOf(set, addr, wr, rd, peek(addr) & 0xff, ctx);
  return k ? { stop: k.s, addr, how: wr && rd ? 'rmw' : wr ? 'write' : 'read' } : null;
}

/**
 * After an instruction ran (`lastAt`: its address as the CPU had it): the access watchBefore kept is counted, a write
 * is remembered as the watchpoint's last, and the watchpoint that stops the run after it is the answer (a change of
 * the value, or a write whose condition holds). Nothing was kept, or another instruction ran (an interrupt came
 * first): null.
 */
export function watchAfter(set: WatchSet, st: WatchState, peek: (a: Addr) => number, lastAt: Addr, ctx: () => CondContext): WatchHit | null {
  const p = st.pending;
  st.pending = null;
  if (!p || p.pc !== lastAt) return null;
  const value = peek(p.addr) & 0xff;
  let hit: WatchHit | null = null;
  for (const k of set.list) {
    if (p.addr < k.s.start || p.addr >= k.s.end) continue;
    const seen = seenOf(st, k.key);
    if (p.rd) seen.reads++;
    if (!p.wr) continue;
    seen.writes++;
    seen.last = { addr: p.addr, old: p.old, value, by: p.by };
    const on = k.s.on;
    const post = on === 'change' ? value !== p.old : (on === 'write' || on === 'access') && !!k.fn;
    if (!post || hit) continue;
    if (k.fn && !k.fn({ ...ctx(), value, old: p.old, addr: p.addr })) continue;
    if (counted(st, k)) hit = { key: k.key, stop: k.s, addr: p.addr, how: p.rd ? 'rmw' : 'write', after: true, by: p.by, old: p.old, value };
  }
  return hit;
}

/** what was seen of the watchpoints that are still there (one removed, or changed to other bytes, takes its counts) */
export function keepWatchSeen(st: WatchState, set: WatchSet | null): void {
  const keys = new Set(set?.list.map(k => k.key));
  for (const k of [...st.seen.keys()]) if (!keys.has(k)) st.seen.delete(k);
}

const h2 = (v: number) => (v & 0xff).toString(16).padStart(2, '0');

/** A byte in the ways a watch list shows it on request: `$41 · 65 · %01000001 · "A"` (the character when it is one). */
export function watchByteText(v: number): string {
  const b = v & 0xff, ch = b >= 0x20 && b < 0x7f ? ` · "${String.fromCharCode(b)}"` : '';
  return `$${h2(b)} · ${b} · %${b.toString(2).padStart(8, '0')}${ch}`;
}

/** A watched range's bytes as a list shows them: at most `max` of them in hex, `…` after them when there are more. */
export function watchBytesText(bytes: ArrayLike<number>, max = 8): string {
  const n = Math.min(bytes.length, max), out: string[] = [];
  for (let i = 0; i < n; i++) out.push(h2(bytes[i]));
  return out.join(' ') + (bytes.length > max ? ' …' : '');
}
