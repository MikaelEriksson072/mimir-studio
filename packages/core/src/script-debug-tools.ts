/* =====================================================================
 * What the debuggers' runs show, as a JavaScript script reads it (spec 10.3, `debug`): the trace of the last
 * instructions, where the time went, what ran. The same rows whoever made the run: a session of the script's own
 * (script-debug.ts, script-debug-c64.ts) or the app's debugger as it stands (script-debug-live.ts).
 * ===================================================================== */
import type { Addr } from './types';
import type { Profile } from './asm-profile';
import { OPC } from './cpu/opcodes';
import type { TraceEntry } from './run-trace';
import { disassembleBytes } from './script';
import { compileCond, type CondFn } from './break-cond';
import { h2, h4 } from './util/hex';

/** the most breakpoints, watches and stops on access a session has */
export const DEBUG_BREAKS = 256;

/** an instruction of a trace as a script has it: its number in the run (from 1), where it was, its bytes as they were
 *  and as text, the registers it was about to run with, and the interrupt taken before it (it is the handler's first) */
export interface ScriptTraceRow { n: number; pc: Addr; bytes: number[]; text: string; a: number; x: number; y: number; sp: number; p: number; interrupt: 'irq' | 'nmi' | null }

export function traceRows(entries: readonly TraceEntry[], names: ReadonlyMap<Addr, string>): ScriptTraceRow[] {
  return entries.map(e => {
    const bytes = [e.op, e.b1, e.b2].slice(0, OPC[e.op].len);
    return Object.freeze({ n: e.n, pc: e.pc, bytes, text: disassembleBytes(bytes, e.pc & 0xffff, names)[0]?.text ?? '', a: e.a, x: e.x, y: e.y, sp: e.s, p: e.p, interrupt: e.irq === 1 ? 'irq' as const : e.irq === 2 ? 'nmi' as const : null });
  });
}

/** a trace's row as a line of text: `$0812  ee 00 09  inc $0900        A 00 X 03 Y 00 SP fd P 24` */
export const traceLine = (r: ScriptTraceRow): string =>
  `${r.interrupt ? `-- ${r.interrupt.toUpperCase()} --\n` : ''}$${r.pc > 0xffff ? r.pc.toString(16) : h4(r.pc)}  ${r.bytes.map(h2).join(' ').padEnd(8)}  ${r.text.padEnd(18)} A ${h2(r.a)} X ${h2(r.x)} Y ${h2(r.y)} SP ${h2(r.sp)} P ${h2(r.p)}`;

/** a routine of a profile: from an address the run called (or started at) to the next; `share` of all the cycles, 0-1 */
export interface ScriptProfileRoutine { address: Addr; name: string | null; cycles: number; runs: number; calls: number; share: number; file: string | null; line: number | null }
export interface ScriptProfileLine { file: string; line: number; cycles: number; runs: number; share: number }
export interface ScriptProfileSpot { address: Addr; cycles: number; runs: number; share: number }
/** where a run's time went: all the cycles counted, those of the program's own code and of the ROMs and other code;
 *  the routines and the lines of the source the hottest first, and the hottest instructions */
export interface ScriptProfile {
  total: number; own: number; kernal: number; basic: number; other: number;
  routines: ScriptProfileRoutine[]; lines: ScriptProfileLine[]; spots: ScriptProfileSpot[];
}

/**
 * A profile summed up for a script. A routine starts where the run called (a JSR's target) and at `starts` (where the
 * run began, an interrupt's routine), and goes to the next of them; `labels` name them. `lineOf`: the line of the
 * source an address is on (null: none), for the lines.
 */
export function profileRows(p: Profile, labels: ReadonlyMap<Addr, string>, lineOf: (a: Addr) => { file: string; line: number } | null, starts: readonly Addr[] = [], spots = 32): ScriptProfile {
  const total = p.total || 1, n = p.cycles.length;
  const first = new Set<Addr>(starts);
  const routines: ScriptProfileRoutine[] = [], lines = new Map<string, ScriptProfileLine>(), hot: ScriptProfileSpot[] = [];
  let own = 0, cur: ScriptProfileRoutine | null = null;
  for (let a = 0; a < n; a++) {
    const cy = p.cycles[a], runs = p.runs[a];
    // (a call's target that ran nothing itself is no routine of the run's own code: a ROM's)
    if (!cy && !runs) continue;
    own += cy;
    if (!cur || p.calls[a] || first.has(a)) {
      const l = lineOf(a);
      cur = { address: a, name: labels.get(a) ?? null, cycles: 0, runs: 0, calls: p.calls[a], share: 0, file: l?.file ?? null, line: l?.line ?? null };
      routines.push(cur);
    }
    cur.cycles += cy; cur.runs += runs;
    const l = lineOf(a);
    if (l) {
      const k = `${l.file}\n${l.line}`, had = lines.get(k);
      if (had) { had.cycles += cy; had.runs = Math.max(had.runs, runs); } else lines.set(k, { file: l.file, line: l.line, cycles: cy, runs, share: 0 });
    }
    hot.push({ address: a, cycles: cy, runs, share: cy / total });
  }
  for (const r of routines) r.share = r.cycles / total;
  const ls = [...lines.values()];
  for (const l of ls) l.share = l.cycles / total;
  return {
    total: p.total, own, kernal: p.kernal, basic: p.basic, other: p.other,
    routines: routines.sort((x, y) => y.cycles - x.cycles || x.address - y.address),
    lines: ls.sort((x, y) => y.cycles - x.cycles || x.file.localeCompare(y.file) || x.line - y.line),
    spots: hot.sort((x, y) => y.cycles - x.cycles || x.address - y.address).slice(0, spots),
  };
}

/** What ran, as ranges: the bytes of the instructions that started (a machine's `cover`: the opcode with $100 over it
 *  at each address one started at), those next to each other as one range, the end excluded. */
export function coverRanges(cover: Uint16Array): { start: Addr; end: Addr }[] {
  const out: { start: Addr; end: Addr }[] = [];
  let end = -1;
  for (let a = 0; a < cover.length; a++) {
    const c = cover[a];
    if (!c) continue;
    const e = a + OPC[c & 0xff].len;
    if (out.length && a <= end) { if (e > end) { out[out.length - 1].end = e; end = e; } } else { out.push({ start: a, end: e }); end = e; }
  }
  return out;
}

/** A breakpoint's condition as a script gives it: a function of the session, or an expression as the debugger's own
 *  dialog reads it (break-cond.ts: `a == $20 && x > 2`, `[$d020] != 0`, `raster >= 100`); `every`: only every n-th
 *  time it holds. */
export interface SessionCond { fn: ((s: unknown) => unknown) | null; cond: CondFn | null; text: string | null; every: number }

export function sessionCond(o: Record<string, unknown>, names: ReadonlyMap<string, number>, what: string): SessionCond {
  let fn: SessionCond['fn'] = null, cond: CondFn | null = null, text: string | null = null;
  if (typeof o.when === 'function') fn = o.when as SessionCond['fn'];
  else if (typeof o.when === 'string') {
    const r = compileCond(o.when, names);
    if ('error' in r) throw new SyntaxError(`${what}: the condition "${o.when}" cannot be read: ${r.error}`);
    cond = r.fn; text = o.when.trim() || null;
  } else if (o.when != null) throw new TypeError(`${what}: when is a function of the session (s => s.a === 0) or an expression as text ("a == 0 && x > 2")`);
  const every = o.every == null ? 1 : Number(o.every);
  if (!Number.isInteger(every) || every < 1) throw new RangeError(`${what}: every is a whole number, 1 or more (not ${String(o.every)})`);
  return { fn, cond, text, every };
}

/** how an access stop is said by a script: the bits of accessMask (1 a write, 2 a read) */
export function accessBits(on: unknown, what: string): number {
  const v = on == null ? 'write' : String(on).toLowerCase();
  if (v === 'write') return 1;
  if (v === 'read') return 2;
  if (v === 'access' || v === 'both') return 3;
  throw new TypeError(`${what}: which access stops is "write", "read" or "access" (both), not "${String(on)}"`);
}
export const accessName = (bits: number): 'write' | 'read' | 'access' => (bits === 1 ? 'write' : bits === 2 ? 'read' : 'access');
