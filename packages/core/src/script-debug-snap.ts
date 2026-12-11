/* =====================================================================
 * Snapshots for a JavaScript script (spec 10.3, Snapshots i skript): a machine kept as it stands at a moment of a run,
 * with a name, read afterwards and gone back to.
 *
 * In a session of the script's own (debug.start: the script's memory; debug.c64: a whole C64, AsmC64.snapshot), where
 * it is done at once:
 *   takeSnapshot(name)      the machine as it stands kept; gives the snapshot. No name: "Snapshot 1", "Snapshot 2" …;
 *                           a name a snapshot of the session has already: that one is let go (a loop keeps one)
 *   restoreSnapshot(which, { replay })   the machine set back to it: a snapshot, a name, or nothing (the one taken
 *                           last); gives { why: "snapshot", snapshot, pc, … }. In a whole C64 the run is a new one
 *                           from there (how: "new"): what was done to the machine after the snapshot (keys, the
 *                           joystick, a disk) is not done again, and a step back goes no further back than it.
 *                           replay: true sets it back as the app's debugger does, as a time gone to: what the run
 *                           recorded after the snapshot stays and is played again until something else is done to
 *                           the machine (how: "line"; "new" when the run no longer goes through it)
 *   snapshots               the ones taken, in the order taken
 *   snapshot(which)         one of them: by name, or the one taken last; null when there is none
 *   removeSnapshot(which), clearSnapshots()
 *
 * Of the app's debugger (debug.live): the snapshots its Snapshots box has (spec 10.7), as they stood when the script
 * started, and what the script asks it to do with them, done with the rest of what it is asked (script-debug-live.ts):
 *   debug.live.snapshots, debug.live.snapshot(which)
 *   debug.live.takeSnapshot(name), restoreSnapshot(which), renameSnapshot(which, name), removeSnapshot(which),
 *   clearSnapshots()
 *
 * A snapshot, to a script:
 *   name, where (the place of the run in words), pc, a, x, y, sp, p, flags, cycles, instructions
 *   seconds, raster ({ line, cycle }), port ($01), io (the chips)   a whole C64's: null in memory only
 *   mem                     the 64 KB as the machine had them (the RAM; a cartridge's ROM where it was mapped)
 *   peek(address), get(address, length), word(address)
 *   screen()                the text screen's 25 lines then; picture(): { width, height, pixels } (null in memory only)
 *   diff(other, start, end) the bytes that are not the same as in `other`, as ranges { start, end }: another
 *                           snapshot, a session (as it stands now), debug.live, or 64 KB of bytes (mem)
 *   earlier                 true: of an earlier Debug of the app's, which going to it takes up again
 * ===================================================================== */
import type { Addr } from './types';
import type { AsmC64 } from './asm-c64';
import { c64IoState, c64ScreenLines, type ScriptC64Io } from './script-sindri';
import { h2, h4 } from './util/hex';

/** What a snapshot says of the machine it was taken of (structured data: the app's go to the script's worker). */
export interface ScriptSnapInfo {
  regs: { pc: number; a: number; x: number; y: number; s: number; p: number };
  cycles: number; instructions: number;
  /** the whole C64's (null: a machine that is memory only) */
  seconds: number | null;
  raster: { line: number; cycle: number } | null;
  port: number | null;
  /** the 64 KB as the machine had them */
  mem: Uint8Array;
  io: ScriptC64Io | null;
  screen: string[] | null;
  picture: { width: number; height: number; pixels: Uint8Array } | null;
}

/** One of the app's debugger's snapshots, as a script is given it: `id`, the app's own number of it; `time`, the C64's
 *  time in words; `earlier`: it is of a Debug that was stopped since. */
export interface ScriptDebugSnap extends ScriptSnapInfo { id: number; name: string; time: string; where: string; earlier: boolean }

/** the snapshots a session of a script's keeps at the most (each has the machine's memory, a whole C64's its picture) */
export const SESSION_SNAPSHOTS = 32;
/** a snapshot's name is this long at the most (as the app's box takes them) */
export const SNAPSHOT_NAME = 60;

/** A whole C64 as it stands, for a snapshot of it: `pic`, its picture when the one who asks has it already. */
export function snapshotInfo(m: AsmC64, pic: { width: number; height: number; pixels: Uint8Array } = m.picture(true)): ScriptSnapInfo {
  const cpu = m.cpu, v = m.m.vic;
  return {
    regs: { pc: cpu.pc, a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p },
    cycles: m.cycles, instructions: m.instructions, seconds: m.seconds,
    raster: { line: v.line, cycle: v.lineCycle }, port: m.peek(1),
    mem: m.memory(), io: c64IoState(m.m), screen: c64ScreenLines(m.m),
    picture: { width: pic.width, height: pic.height, pixels: pic.pixels.slice() },
  };
}

/** a name as it is kept: its spaces single, no longer than SNAPSHOT_NAME ('' when it is nothing) */
export const snapshotName = (v: unknown): string => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, SNAPSHOT_NAME);

/** the facts behind a snapshot a script holds */
const infos = new WeakMap<object, ScriptSnapInfo>();
/** the app's own number of one of its snapshots (undefined: a session's) */
const ids = new WeakMap<object, number>();
export const snapshotIdOf = (v: unknown): number | undefined => (v && typeof v === 'object' ? ids.get(v) : undefined);
export const isSnapshot = (v: unknown): boolean => !!v && typeof v === 'object' && infos.has(v);

/** 64 KB to compare with: a snapshot's, bytes as they are, a session's memory as it stands, debug.live's */
function memoryOf(v: unknown, what: string): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v && typeof v === 'object') {
    const i = infos.get(v);
    if (i) return i.mem;
    const o = v as { memory?: unknown; mem?: unknown; get?: unknown };
    if (typeof o.memory === 'function') { const b = (o.memory as () => unknown).call(v); if (b instanceof Uint8Array) return b; }
    if (o.mem instanceof Uint8Array) return o.mem;
    // (a session in the script's memory: its 64 KB through get)
    if (typeof o.get === 'function') { const b = (o.get as (a: number, n: number) => unknown).call(v, 0, 0x10000); if (b instanceof Uint8Array) return b; }
  }
  throw new TypeError(`${what}: what to compare with is wanted: another snapshot, a session, debug.live, or bytes (mem)`);
}

/**
 * A snapshot as a script holds it. `more`: its name (read each time: the app's can be renamed by the same run's
 * requests only afterwards, a session's not at all), the place in words, and for one of the app's its number and
 * whether it is of an earlier Debug. `addr`: an address or a name read as the run reads them.
 */
export function snapshotView(info: ScriptSnapInfo, more: { name: string; where: string; id?: number; time?: string; earlier?: boolean }, addr: (v: unknown) => Addr): Record<string, unknown> {
  const { regs, mem } = info, at = (v: unknown): Addr => addr(v) & 0xffff;
  const view: Record<string, unknown> = {
    peek: (a: unknown) => mem[at(a)],
    get(a: unknown, length?: unknown) {
      const s = at(a), n = length == null ? 1 : Number(length);
      if (!Number.isInteger(n) || n < 0 || s + n > 0x10000) throw new RangeError(`get: ${String(length)} bytes from $${h4(s)} are not in memory`);
      return mem.slice(s, s + n);
    },
    word(a: unknown) { const s = at(a); return mem[s] | (mem[(s + 1) & 0xffff] << 8); },
    screen: () => (info.screen ? [...info.screen] : null),
    picture: () => (info.picture ? { width: info.picture.width, height: info.picture.height, pixels: info.picture.pixels.slice() } : null),
    diff(other: unknown, start?: unknown, end?: unknown) {
      const b = memoryOf(other, 'diff'), from = start == null ? 0 : at(start), to = end == null ? 0x10000 : end === 0x10000 ? 0x10000 : at(end);
      if (to <= from) throw new RangeError(`diff: the end ($${h4(to)}) is not after the start ($${h4(from)}): the end is the address after the last byte`);
      const out: { start: Addr; end: Addr }[] = [], top = Math.min(to, b.length);
      for (let a = from; a < top; a++) {
        if (mem[a] === b[a]) continue;
        const s = a; while (a < top && mem[a] !== b[a]) a++;
        out.push(Object.freeze({ start: s, end: a }));
      }
      return out;
    },
    toString: () => `the snapshot "${more.name}"${more.time ? ` at ${more.time}` : info.seconds != null ? ` at ${info.seconds.toFixed(2)} s` : ''}, ${more.where}: A $${h2(regs.a)} X $${h2(regs.x)} Y $${h2(regs.y)} SP $${h2(regs.s)} P $${h2(regs.p)}`,
  };
  const val = (name: string, value: unknown) => Object.defineProperty(view, name, { enumerable: true, value });
  val('name', more.name); val('where', more.where);
  val('pc', regs.pc); val('a', regs.a); val('x', regs.x); val('y', regs.y); val('sp', regs.s); val('p', regs.p);
  val('flags', Object.freeze({ n: !!(regs.p & 0x80), v: !!(regs.p & 0x40), b: !!(regs.p & 0x10), d: !!(regs.p & 8), i: !!(regs.p & 4), z: !!(regs.p & 2), c: !!(regs.p & 1) }));
  val('cycles', info.cycles); val('instructions', info.instructions); val('seconds', info.seconds);
  val('raster', info.raster ? Object.freeze({ ...info.raster }) : null); val('port', info.port);
  val('mem', mem); val('io', info.io);
  val('earlier', !!more.earlier);
  infos.set(view, info);
  if (more.id != null) ids.set(view, more.id);
  return view;
}

/**
 * A session's snapshots (debug.start's and debug.c64's): takeSnapshot, restoreSnapshot, snapshot, removeSnapshot,
 * clearSnapshots and `snapshots` put on `session`. `keep` gives the machine's state as it stands (`before`: the state
 * of the snapshot taken before it, to share with), `putBack` sets the machine back to one and gives what the stop says
 * of it; `info` and `where`, the machine as a snapshot tells it.
 */
export function sessionSnapshots<S>(session: Record<string, unknown>, o: {
  info: () => ScriptSnapInfo; where: () => string;
  keep: (before: S | null) => S; putBack: (state: S, opts: Record<string, unknown>) => Record<string, unknown>;
  stop: (why: string, more: Record<string, unknown>) => unknown;
  addr: (v: unknown) => Addr;
}): void {
  const list: { view: Record<string, unknown>; name: string; state: S }[] = [];
  let taken = 0;
  /** one of them: a snapshot itself, a name (the one taken last with it), nothing (the one taken last) */
  const find = (which: unknown) => (which == null ? list[list.length - 1] : typeof which === 'string' ? [...list].reverse().find(x => x.name === snapshotName(which)) : list.find(x => x.view === which));
  const need = (which: unknown, what: string) => {
    const e = find(which);
    if (e) return e;
    if (which == null) throw new Error(`${what}: no snapshot is taken yet: takeSnapshot() takes one`);
    throw new RangeError(typeof which === 'string' ? `${what}: this session has no snapshot named "${snapshotName(which)}"${list.length ? ` (it has ${list.map(x => `"${x.name}"`).join(', ')})` : ': takeSnapshot() takes one'}` : `${what}: a snapshot of this session is wanted (what its takeSnapshot() gave), or a snapshot's name`);
  };
  session.takeSnapshot = (name?: unknown) => {
    if (name != null && typeof name !== 'string') throw new TypeError(`takeSnapshot: a snapshot's name is a text (not ${String(name)})`);
    const given = snapshotName(name), nm = given || `Snapshot ${taken + 1}`;
    // (a name taken again: the snapshot that had it goes, so that a loop keeps one)
    const old = list.findIndex(x => x.name === nm);
    if (old < 0 && list.length >= SESSION_SNAPSHOTS) throw new RangeError(`takeSnapshot: a session keeps ${SESSION_SNAPSHOTS} snapshots at most: removeSnapshot(which) lets one go, and a name taken again takes the place of the one that had it`);
    const before = list.length ? list[list.length - 1].state : null;
    if (old >= 0) list.splice(old, 1);
    if (!given) taken++;
    const view = snapshotView(o.info(), { name: nm, where: o.where() }, o.addr);
    list.push({ view, name: nm, state: o.keep(before) });
    return view;
  };
  session.restoreSnapshot = (which?: unknown, opts?: unknown) => {
    // (restoreSnapshot({ replay: true }): the one taken last)
    const plain = which != null && typeof which === 'object' && !list.some(x => x.view === which) && !isSnapshot(which) && opts === undefined;
    const e = need(plain ? undefined : which, 'restoreSnapshot');
    return o.stop('snapshot', { snapshot: e.name, ...o.putBack(e.state, ((plain ? which : opts) && typeof (plain ? which : opts) === 'object' ? (plain ? which : opts) : {}) as Record<string, unknown>) });
  };
  session.snapshot = (which?: unknown) => find(which)?.view ?? null;
  session.removeSnapshot = (which: unknown) => {
    if (which == null) throw new TypeError('removeSnapshot: which snapshot is wanted: a snapshot, or its name (clearSnapshots() lets all of them go)');
    const e = find(which);
    if (!e) return false;
    list.splice(list.indexOf(e), 1);
    return true;
  };
  session.clearSnapshots = () => { const n = list.length; list.length = 0; return n; };
  Object.defineProperty(session, 'snapshots', { enumerable: true, get: () => list.map(x => x.view) });
}
