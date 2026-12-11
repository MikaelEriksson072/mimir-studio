/* =====================================================================
 * A debugger for a JavaScript script (spec 10.3), as `debug`: code started, stepped and run to breakpoints in the
 * script's own memory (as cpu.call runs it) or in a whole C64 of the script's own, with the lines of the source it was
 * assembled from when it has them; and the app's own debuggers (the re-assembler's and the Assembler's) read as they
 * stand and asked: their breakpoints set, their Debug started, stepped and run.
 *
 *   debug.start(where, { at, a, x, y, p, c, breakpoints, limit })   a session: `where` is an address or a name (code
 *       in the script's memory), a check (assembler.check(), assembler.assemble(text): its bytes are put in the
 *       script's memory and it starts where a run of it starts), or nothing in an Assembler project (the project's
 *       program, with the Assembler's breakpoints set)
 *   a session: pc, a, x, y, sp, p (all set too), flags, cycles, instructions, ended, stopped, line, where, next
 *     step(n), over(), out(), loop(), run(max), runFor(cycles), runTo(address) or runTo(file, line)   each gives why
 *       it stopped: { why: "step" | "reached" | "loop" | "breakpoint" | "watch" | "access" | "written" | "ended" |
 *       "limit", pc, line, … }
 *     breakAt(address) or breakAt(file, line), with { when, every, once } (when: a function of the session, or an
 *       expression as the debugger's own conditions are written: "a == $20 && x > 2"); watch(address, length): a
 *       stop after a byte there is written with another value; stopOnAccess(address, length, "write" | "read" |
 *       "access"): a stop before the instruction that makes the access; stopOnWritten (set): a stop where the code
 *       jumps into code it wrote; remove(id), clear(); breakpoints, watches, stops
 *     peek(address), get(address, length), poke(address, value or bytes), stack(), calls(), code(address, count),
 *     history(count), trace(count) (the last instructions with their registers), loopAt (the loop the PC is in)
 *     profile() (where the time went: routines, lines, the hottest instructions), resetProfile(), coverage() (what
 *     ran, as ranges), ran(address), written() (what the code wrote), save() and restore(state)
 *     takeSnapshot(name), restoreSnapshot(which), snapshots, snapshot(which), removeSnapshot(which),
 *     clearSnapshots()   the session kept as it stands (its memory, registers and counts), with a name, read
 *       afterwards and gone back to (script-debug-snap.ts)
 *   debug.c64(where, { disk, tape, … })   a session in a whole C64 of the script's own (script-debug-c64.ts)
 *   debug.live                   the app's debugger as it stood when the script started, and what it is asked to do
 *                                (script-debug-live.ts)
 *   debug.project                whose debugger the app's is: "assembler", "reassembler", or null (neither is there)
 *   debug.assembler              true in an Assembler project
 *   debug.breakpoints, machine   the app's breakpoints: { file, line } in an Assembler project, { address, when,
 *                                every } in the re-assembler; where its Debug runs ("memory", "c64")
 *   debug.setBreakpoints(list), debug.addBreakpoint(file, line) or (address, { when, every }),
 *   debug.removeBreakpoint(…), debug.clearBreakpoints(), debug.setCondition(address, { when, every })
 *   debug.accessStops, addAccessStop(start, end, on), removeAccessStop(start, end), clearAccessStops();
 *   debug.watches, addWatch(address), removeWatch(address), clearWatches(); debug.stopWritten, setStopWritten(on)
 *                                the re-assembler's stops on access, its watches, and its stop at written code
 *   debug.open({ go, machine, from, to })   start the app's Debug when the run has ended well
 *   debug.checkCondition(text)   null when a condition's text can be read, else why not
 *
 * A session runs in the script's memory: what the code writes is there for the script to read, and goes into the
 * program as what a script writes does. The app's breakpoints and its Debug are the app's: asked for, and done when
 * the run has ended well; safe mode only says so.
 * ===================================================================== */
import type { AccessStop, Addr } from './types';
import { Cpu, type Bus } from '@mimir/sindri';
import { asmAddrOf, asmLineAt, type AsmCheck } from './asm-project';
import { Profile } from './asm-profile';
import { asmLoopAt, asmLoopLeft } from './asm-loop';
import { compileCond, condText, tidyCond, type BreakCond } from './break-cond';
import { OPC } from './cpu/opcodes';
import { accessOf, entersWritten } from './reasm-debug';
import { RunTrace } from './run-trace';
import { disassembleBytes, maskRanges } from './script';
import { c64Session, type DebugC64Ctx, type ScriptDebugProgram } from './script-debug-c64';
import { liveApi, type ScriptDebugCommand, type ScriptDebugLive, debugCommandText } from './script-debug-live';
import { sessionSnapshots, type ScriptDebugSnap } from './script-debug-snap';
import { accessBits, accessName, coverRanges, DEBUG_BREAKS, profileRows, sessionCond, traceRows, type SessionCond } from './script-debug-tools';
import { h2, h4 } from './util/hex';

/** the re-assembler's breakpoints, their conditions, its stops on access and its watches (the project's, 13.2b/c);
 *  `off`: the keys of the stops the user switched off in the list of breakpoints (13.2e, break-list.ts), which a
 *  script's own C64 does not stop at either */
export interface ScriptDebugMarks { breakpoints: Addr[]; conds: Record<number, BreakCond>; accessStops: AccessStop[]; watches: Addr[]; off?: readonly string[] }

/** The app's debugger as a script is given it (null: the run is not given it). `kind`: whose it is, the Assembler's
 *  (breakpoints on lines) or the re-assembler's (`marks`, on addresses); missing: the Assembler's. */
export interface ScriptDebugData {
  kind?: 'assembler' | 'reassembler';
  breakpoints: { file: string; line: number }[];
  machine: 'memory' | 'c64';
  marks?: ScriptDebugMarks | null;
  /** the re-assembler's Debug stops where the run jumps into code the program wrote */
  stopWritten?: boolean;
  /** the debugger as it stands (null: it is not debugging) */
  live?: ScriptDebugLive | null;
  /** the snapshots its Snapshots box has, in the order taken (missing: the run is not given them) */
  snapshots?: ScriptDebugSnap[];
  /** the re-assembler's program as it is analysed, for debug.c64 (missing: the files as the run has them) */
  program?: ScriptDebugProgram | null;
}
/** what a script asked of the app's debugger: its breakpoints (all of them, as they are to be), its start, and what a
 *  debugger that is on is to do, in order */
export interface ScriptDebugRequest {
  breakpoints?: { file: string; line: number }[];
  marks?: ScriptDebugMarks;
  stopWritten?: boolean;
  open?: { go: boolean; machine?: 'memory' | 'c64'; from?: Addr; to?: Addr | { file: string; line: number } };
  commands?: ScriptDebugCommand[];
}

export function debugRequestText(r: ScriptDebugRequest): string[] {
  const m = r.marks;
  return [
    ...(r.breakpoints ? [r.breakpoints.length ? `breakpoints: ${r.breakpoints.slice(0, 8).map(b => `${b.file} line ${b.line}`).join(', ')}${r.breakpoints.length > 8 ? ` and ${r.breakpoints.length - 8} more` : ''}` : 'breakpoints: none'] : []),
    ...(m ? [`${m.breakpoints.length ? `breakpoints: ${m.breakpoints.slice(0, 8).map(a => { const c = tidyCond(m.conds[a]); return `$${h4(a)}${c ? ` (${condText(c)})` : ''}`; }).join(', ')}${m.breakpoints.length > 8 ? ` and ${m.breakpoints.length - 8} more` : ''}` : 'breakpoints: none'}`,
      ...(m.accessStops.length ? [`stops on access: ${m.accessStops.slice(0, 6).map(s => `$${h4(s.start)}${s.end - s.start > 1 ? `-$${h4(s.end - 1)}` : ''} (${s.on === 'access' ? 'read or written' : s.on === 'read' ? 'read' : s.on === 'change' ? 'changed' : s.on === 'none' ? 'watched only' : 'written'})`).join(', ')}${m.accessStops.length > 6 ? ` and ${m.accessStops.length - 6} more` : ''}`] : []),
      ...(m.watches.length ? [`watches: ${m.watches.slice(0, 8).map(a => `$${h4(a)}`).join(', ')}${m.watches.length > 8 ? ` and ${m.watches.length - 8} more` : ''}`] : [])] : []),
    ...(r.stopWritten != null ? [r.stopWritten ? 'Debug stops where the run jumps into code the program wrote' : 'Debug does not stop where the run jumps into code the program wrote'] : []),
    ...(r.open ? [`Debug started${r.open.machine === 'c64' ? ', in the whole C64' : r.open.machine === 'memory' ? ', in memory' : ''}${r.open.from != null ? `, from $${h4(r.open.from)}` : ''}${r.open.to != null ? `, run to ${typeof r.open.to === 'number' ? `$${h4(r.open.to)}` : `${r.open.to.file} line ${r.open.to.line}`}` : r.open.go ? ', run to the first breakpoint' : ', stopped at the program\'s first instruction'}`] : []),
    ...(r.commands?.length ? [`the debugger: ${r.commands.slice(0, 8).map(debugCommandText).join(', then ')}${r.commands.length > 8 ? `, and ${r.commands.length - 8} more` : ''}`] : []),
  ];
}

/** the most breakpoints and watches a session has (DEBUG_BREAKS), the commands a run asks of the app's debugger, and
 *  the instructions a session remembers */
export { DEBUG_BREAKS };
export const DEBUG_COMMANDS = 64;
const HISTORY = 256;
const P_START = 0x24;

export interface DebugCtx {
  mem: Uint8Array;
  addr: (where: unknown) => number;
  /** the program's names by address (a disassembly's targets), and by name (a condition's) */
  labels: () => ReadonlyMap<Addr, string>;
  names?: () => ReadonlyMap<string, number>;
  /** where the run does a printing routine of the KERNAL's or BASIC's itself (cpu.call's), and that done */
  traps: Uint8Array;
  trap: (c: Cpu) => void;
  /** an instruction run: counted with the run's others (throws when the run has had its share); the most one run() takes */
  count: (cycles: number) => void;
  limit: () => number;
  /** the registers the run ends with are the last code's */
  regs: (r: { a: number; x: number; y: number; s: number; p: number; pc: number }) => void;
  /** a check a script holds (assembler.check(), assemble()): the check itself, and the project's (null: none) */
  checkOf: (v: unknown) => AsmCheck | null;
  project: () => AsmCheck | null;
  /** what a session in a whole C64 needs (debug.c64): missing, the run is not given one */
  c64?: DebugC64Ctx | null;
}

export function debugApi(data: ScriptDebugData | null, ctx: DebugCtx, asked: (r: ScriptDebugRequest | undefined) => void): Record<string, unknown> {
  const { mem } = ctx;
  const namesNow = (): ReadonlyMap<string, number> => ctx.names?.() ?? new Map();
  /* ---- the app's own debugger ---- */
  const kind: 'assembler' | 'reassembler' | null = data ? data.kind ?? 'assembler' : null;
  let bps = data && kind === 'assembler' ? data.breakpoints.map(b => ({ ...b })) : [];
  const marks: ScriptDebugMarks = { breakpoints: [...(data?.marks?.breakpoints ?? [])], conds: { ...(data?.marks?.conds ?? {}) }, accessStops: (data?.marks?.accessStops ?? []).map(s => ({ ...s })), watches: [...(data?.marks?.watches ?? [])], off: [...(data?.marks?.off ?? [])] };
  let changed = false, marked = false, open: ScriptDebugRequest['open'], written: boolean | undefined;
  const commands: ScriptDebugCommand[] = [];
  const need = (what: string) => { if (!data) throw new Error(`${what}: the app's debugger is not given to this run: it is the re-assembler's or the Assembler's, in a project with a program. debug.start(address) steps code in the script's memory in any project`); };
  const needAsm = (what: string) => { need(what); if (kind !== 'assembler') throw new Error(`${what}: a file and a line are the Assembler's: this project's breakpoints are on addresses (debug.addBreakpoint(address))`); };
  const needReasm = (what: string) => { need(what); if (kind !== 'reassembler') throw new Error(`${what}: this is the re-assembler's: an Assembler project's debugger has breakpoints on lines (debug.addBreakpoint(file, line))`); };
  const request = (): ScriptDebugRequest | undefined => (changed || marked || open || written != null || commands.length ? {
    ...(changed ? { breakpoints: bps.map(b => ({ ...b })) } : {}),
    ...(marked ? { marks: { breakpoints: [...marks.breakpoints], conds: { ...marks.conds }, accessStops: marks.accessStops.map(s => ({ ...s })), watches: [...marks.watches] } } : {}),
    ...(written != null ? { stopWritten: written } : {}), ...(open ? { open } : {}), ...(commands.length ? { commands: commands.map(c => ({ ...c })) } : {}),
  } : undefined);
  const tell = () => asked(request());
  const place = (file: unknown, line: unknown, what: string) => {
    const l = Number(line);
    if (typeof file !== 'string' || !file || !Number.isInteger(l) || l < 1) throw new TypeError(`${what}: a file of the project and a line are wanted ("main.asm", 12)`);
    return { file: file.replace(/\\/g, '/'), line: l };
  };
  const sortBps = () => { bps.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line)); };
  /** an address of the listing: a name, an address, or a cartridge's bank address (a number past $ffff) */
  const listed = (v: unknown): Addr => (typeof v === 'number' && Number.isInteger(v) && v > 0xffff && v < 0x1000_0000 ? v : ctx.addr(v));
  const condOf = (o: unknown, what: string): BreakCond | null => {
    const q = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
    if (q.when != null && typeof q.when !== 'string') throw new TypeError(`${what}: when is an expression as text ("a == $20 && x > 2"): the app's debugger keeps it with the project`);
    const when = typeof q.when === 'string' ? q.when : undefined;
    if (when) { const r = compileCond(when, namesNow()); if ('error' in r) throw new SyntaxError(`${what}: the condition "${when}" cannot be read: ${r.error}`); }
    const every = q.every == null ? undefined : Number(q.every);
    if (every != null && (!Number.isInteger(every) || every < 1)) throw new RangeError(`${what}: every is a whole number, 1 or more (not ${String(q.every)})`);
    return tidyCond({ ...(when ? { when } : {}), ...(every ? { every } : {}) });
  };
  const setCond = (a: Addr, c: BreakCond | null) => { if (c) marks.conds[a] = c; else delete marks.conds[a]; };
  const addMark = (v: unknown, o: unknown, what: string) => {
    const a = listed(v), c = condOf(o, what);
    if (!marks.breakpoints.includes(a)) { marks.breakpoints.push(a); marks.breakpoints.sort((x, y) => x - y); }
    if (o !== undefined) setCond(a, c);
    marked = true;
  };

  /* ---- a session ---- */
  const start = (where: unknown, opts: unknown) => {
    const q = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
    let check: AsmCheck | null = null, entry: Addr;
    const given = ctx.checkOf(where);
    if (given) check = given;
    else if (where == null) { check = ctx.project(); if (!check) throw new Error('debug.start: where the code starts is wanted: an address or a name, or a check (assembler.assemble(text)); in an Assembler project nothing starts the project\'s program'); }
    if (check) {
      if (!check.ok || check.entry == null) throw new Error(`debug.start: the program does not assemble: ${check.problems[0] ? `${check.problems[0].file}${check.problems[0].line ? ` line ${check.problems[0].line}` : ''}: ${check.problems[0].msg}` : 'it has no code'}`);
      for (let a = 0; a < 0x10000; a++) if (check.asm.written[a]) mem[a] = check.asm.mem[a];
      entry = q.at == null ? check.entry : nameOr(check, q.at);
    } else entry = ctx.addr(q.at ?? where);
    const c = check;
    function nameOr(k: AsmCheck | null, v: unknown): Addr { const n = typeof v === 'string' && k ? k.names.get(v) : undefined; return n != null && n >= 0 && n <= 0xffff ? n : ctx.addr(v); }
    const at = (v: unknown) => nameOr(c, v);
    /** the names a condition's expression may use: the program's, and the checked source's own */
    const condNames = (): ReadonlyMap<string, number> => { if (!c) return namesNow(); const m = new Map(namesNow()); for (const [n, v] of c.names) m.set(n, v); return m; };

    interface Break { id: number; addr: Addr; file?: string; line?: number; cond: SessionCond; once: boolean; hits: number; reached: number }
    interface Watch { id: number; addr: Addr; length: number; hits: number }
    interface Access { id: number; addr: Addr; length: number; bits: number; hits: number }
    const breaks: Break[] = [], watches: Watch[] = [], accesses: Access[] = [];
    const breakAt = new Uint8Array(0x10000), watched = new Uint8Array(0x10000), accessMask = new Uint8Array(0x10000);
    let ids = 0, wrote: { addr: Addr; value: number; old: number } | null = null, anyAccess = false, stopWritten = false;
    /** what the code wrote since it started, and since a stop at written code (stopOnWritten) */
    const wroteAt = new Uint8Array(0x10000), fresh = new Uint8Array(0x10000);
    const bus: Bus = {
      read: a => mem[a], fetch: a => mem[a],
      write: (a, v) => { if (watched[a] && !wrote && mem[a] !== v) wrote = { addr: a, value: v, old: mem[a] }; mem[a] = v; wroteAt[a] = 1; fresh[a] = 1; },
    };
    const cpu = new Cpu(bus);
    cpu.a = (Number(q.a ?? 0)) & 0xff; cpu.x = (Number(q.x ?? 0)) & 0xff; cpu.y = (Number(q.y ?? 0)) & 0xff;
    cpu.p = q.p != null ? Number(q.p) & 0xff : P_START | (q.c ? 1 : 0);
    // started like SYS: the return address $ffff on the stack, so its RTS lands at $0000 with the stack empty
    cpu.s = 0xfd; mem[0x1ff] = 0xff; mem[0x1fe] = 0xff; cpu.pc = entry;
    let ended: 'rts' | 'brk' | 'jam' | null = null, instructions = 0, cycles = 0, last: Record<string, unknown> | null = null, lastPc = entry;
    const hist = new Uint16Array(HISTORY); let hn = 0;
    let frames: { from: Addr; to: Addr; s: number }[] = [];
    const ownLimit = q.limit == null ? null : Math.max(1, Number(q.limit) || 1);
    // what the run shows: the last instructions with their registers, where the time went, what ran
    const trace = new RunTrace(), profile = new Profile(), cover = new Uint16Array(0x10000);

    const lineOf = (a: Addr) => (c ? asmLineAt(c, a) : null);
    const label = (a: Addr) => c?.check.labels.get(a) ?? ctx.labels().get(a) ?? null;
    const whereText = (a: Addr) => { const l = lineOf(a), n = label(a); return `$${h4(a)}${n ? ` ${n}` : ''}${l ? ` (${l.file} line ${l.line})` : ''}`; };
    const names = (): ReadonlyMap<Addr, string> => { const m = new Map(ctx.labels()); if (c) for (const [a, n] of c.check.labels) m.set(a, n); return m; };
    const insText = (a: Addr) => disassembleBytes(mem.subarray(a, Math.min(0x10000, a + 3)), a, names())[0]?.text ?? '';

    /** one instruction; false when the code has ended */
    const one = (): boolean => {
      if (ended) return false;
      const pc = cpu.pc;
      hist[hn++ % HISTORY] = pc; lastPc = pc;
      trace.add(pc, mem[pc], mem[(pc + 1) & 0xffff], mem[(pc + 2) & 0xffff], cpu);
      if (ctx.traps[pc]) { ctx.trap(cpu); ctx.count(0); instructions++; while (frames.length && frames[frames.length - 1].s <= cpu.s) frames.pop(); if (cpu.s === 0xff && cpu.pc === 0) { ended = 'rts'; return false; } return true; }
      const s0 = cpu.s, cyc = cpu.step();
      cycles += cyc; instructions++; ctx.count(cyc);
      if (cpu.jammed) { ended = 'jam'; cpu.pc = pc; return false; }
      const op = cpu.lastOp;
      cover[pc] = 0x100 | op; profile.add(pc, cyc, 'own');
      if (op === 0x00) { ended = 'brk'; return false; }
      if (op === 0x20) { frames.push({ from: pc, to: cpu.pc, s: s0 }); profile.call(cpu.pc); }
      else if (op === 0x60 || op === 0x40) {
        if (op === 0x60 && cpu.s === 0xff && cpu.pc === 0) { ended = 'rts'; frames.length = 0; return false; }
        while (frames.length && frames[frames.length - 1].s <= cpu.s) frames.pop();
      } else if (cpu.s > s0) while (frames.length && frames[frames.length - 1].s <= cpu.s) frames.pop();
      return true;
    };
    const stop = (why: string, more: Record<string, unknown> = {}) => {
      const l = lineOf(cpu.pc);
      ctx.regs({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc });
      last = Object.freeze({ why, pc: cpu.pc, line: l ? Object.freeze({ ...l }) : null, where: whereText(cpu.pc), ...(ended ? { ended } : {}), ...more });
      return last;
    };
    const peek = (a: Addr) => mem[a & 0xffff];
    /** on until `done` holds after an instruction, a breakpoint, a watch or a stop on access stops it, it ends, or it
     *  has run `max` */
    const go = (done: (() => boolean) | null, max: number, why: string) => {
      if (ended) return stop('ended');
      const top = Math.max(1, Math.min(max, ownLimit ?? Infinity, ctx.limit()));
      for (let n = 0; n < top; n++) {
        wrote = null;
        if (!one()) return stop('ended');
        if (wrote) { const w = wrote as { addr: Addr; value: number; old: number }, hit = watches.find(x => w.addr >= x.addr && w.addr < x.addr + x.length); if (hit) hit.hits++; return stop('watch', { id: hit?.id ?? null, address: w.addr, value: w.value, old: w.old, by: hist[(hn - 1) % HISTORY] }); }
        if (done?.()) return stop(why);
        // (a jump into code the run wrote: an unpacker handing over; what is written so far is known from here)
        if (stopWritten && entersWritten({ cpu, at: lastPc, freshAt: a => fresh[a & 0xffff] !== 0 })) { fresh.fill(0); return stop('written', { from: lastPc }); }
        if (breakAt[cpu.pc]) {
          for (const b of breaks) {
            if (b.addr !== cpu.pc) continue;
            let ok = true;
            try {
              if (b.cond.cond) ok = !!b.cond.cond({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc, peek, raster: 0, cycle: 0 });
              if (ok && b.cond.fn) ok = !!b.cond.fn(session);
            } catch (e) { throw new Error(`debug: the breakpoint's condition at $${h4(b.addr)} failed: ${e instanceof Error ? e.message : String(e)}`); }
            if (!ok) continue;
            b.reached++;
            if (b.cond.every > 1 && b.reached % b.cond.every) continue;
            b.hits++;
            if (b.once) drop(b.id);
            return stop('breakpoint', { id: b.id, hits: b.hits });
          }
        }
        // (an access that stops it: the instruction that is about to make it is the next one)
        if (anyAccess) {
          const acc = accessOf(peek, cpu);
          if (acc >= 0 && (accessMask[acc & 0xffff] & (acc >> 16))) {
            const a = acc & 0xffff, hit = accesses.find(x => a >= x.addr && a < x.addr + x.length && (x.bits & (acc >> 16)));
            if (hit) hit.hits++;
            return stop('access', { id: hit?.id ?? null, address: a, how: (acc >> 16) === 3 ? 'read and write' : (acc >> 16) === 1 ? 'write' : 'read' });
          }
        }
      }
      return stop('limit', { instructions: top });
    };
    const remask = () => { accessMask.fill(0); for (const x of accesses) for (let a = x.addr; a < x.addr + x.length; a++) accessMask[a] |= x.bits; anyAccess = accesses.length > 0; };
    const drop = (id: number): boolean => {
      const bi = breaks.findIndex(b => b.id === id);
      if (bi >= 0) { const [b] = breaks.splice(bi, 1); if (!breaks.some(x => x.addr === b.addr)) breakAt[b.addr] = 0; return true; }
      const wi = watches.findIndex(w => w.id === id);
      if (wi >= 0) { watches.splice(wi, 1); watched.fill(0); for (const w of watches) watched.fill(1, w.addr, w.addr + w.length); return true; }
      const ai = accesses.findIndex(x => x.id === id);
      if (ai >= 0) { accesses.splice(ai, 1); remask(); return true; }
      return false;
    };
    /** an address, or a file and a line of the source the code was assembled from */
    const target = (a: unknown, b: unknown, what: string): { addr: Addr; file?: string; line?: number } => {
      if (typeof a === 'string' && typeof b === 'number') {
        if (!c) throw new Error(`${what}: a file and a line need the source the code was assembled from: start the session with a check (debug.start(assembler.check()))`);
        const f = c.files.find(x => x === a) ?? c.files.find(x => x.toLowerCase() === a.toLowerCase().replace(/\\/g, '/'));
        const v = f ? asmAddrOf(c, f, b) : null;
        if (v == null) throw new RangeError(`${what}: ${a} line ${b} writes no byte of the program${f ? '' : ` (its files: ${c.files.join(', ')})`}`);
        return { addr: v, file: f!, line: b };
      }
      return { addr: at(a) };
    };
    const full = (what: string) => { if (breaks.length + watches.length + accesses.length >= DEBUG_BREAKS) throw new RangeError(`${what}: a session has ${DEBUG_BREAKS} breakpoints and watches at most`); };
    const addBreak = (t: { addr: Addr; file?: string; line?: number }, o: Record<string, unknown>, what: string) => {
      full(what);
      const b: Break = { id: ++ids, addr: t.addr, ...(t.file ? { file: t.file, line: t.line } : {}), cond: sessionCond(o, condNames(), what), once: !!o.once, hits: 0, reached: 0 };
      breaks.push(b); breakAt[b.addr] = 1;
      return b.id;
    };
    const span = (a: unknown, length: unknown, what: string): [Addr, number] => {
      const s = at(a), n = length == null ? 1 : Number(length);
      if (!Number.isInteger(n) || n < 1 || s + n > 0x10000) throw new RangeError(`${what}: ${String(length)} bytes from $${h4(s)} are not in memory`);
      return [s, n];
    };
    const optsOf = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const reg = (name: 'a' | 'x' | 'y' | 'p', max = 0xff) => ({ enumerable: true, get: () => cpu[name], set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > max) throw new RangeError(`${name.toUpperCase()} is 0 to ${max} (not ${String(v)})`); cpu[name] = n; } });
    /** the states save() and takeSnapshot() gave: each its own copy of the memory and the run */
    interface State { mem: Uint8Array; regs: number[]; ended: 'rts' | 'brk' | 'jam' | null; instructions: number; cycles: number; frames: { from: Addr; to: Addr; s: number }[]; lastPc: Addr }
    const states = new WeakMap<object, State>();
    const stateNow = (): State => ({ mem: mem.slice(), regs: [cpu.a, cpu.x, cpu.y, cpu.s, cpu.p, cpu.pc], ended, instructions, cycles, frames: frames.map(f => ({ ...f })), lastPc });
    const stateBack = (s: State) => {
      mem.set(s.mem);
      [cpu.a, cpu.x, cpu.y, cpu.s, cpu.p, cpu.pc] = s.regs;
      ended = s.ended; instructions = s.instructions; cycles = s.cycles; frames = s.frames.map(f => ({ ...f })); lastPc = s.lastPc;
      ctx.regs({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc });
    };
    const session: Record<string, unknown> = {
      step(n?: unknown) { const k = n == null ? 1 : Number(n); if (!Number.isInteger(k) || k < 1) throw new RangeError(`step: how many instructions, 1 or more (not ${String(n)})`); let left = k; return go(() => --left <= 0, k, 'step'); },
      over() {
        if (ended) return stop('ended');
        const pc = cpu.pc;
        if (mem[pc] !== 0x20) return go(() => true, 1, 'step');
        const s0 = cpu.s, back = (pc + 3) & 0xffff;
        return go(() => cpu.pc === back && cpu.s === s0, Infinity, 'step');
      },
      out() { const s0 = cpu.s; return go(() => (cpu.lastOp === 0x60 || cpu.lastOp === 0x40) && cpu.s > s0, Infinity, 'step'); },
      loop() {
        if (ended) return stop('ended');
        const l = asmLoopAt(peek, cpu.pc);
        if (!l) throw new Error(`loop: $${h4(cpu.pc)} is in no loop: no branch or JMP after it goes back to it or before it, before the code ends (loopAt says so first)`);
        const left = asmLoopLeft(l, cpu.s);
        return go(() => left({ cpu }), Infinity, 'loop');
      },
      run(max?: unknown) { const k = max == null ? Infinity : Number(max); if (!(k >= 1)) throw new RangeError(`run: the most instructions to run, 1 or more (not ${String(max)})`); return go(null, k, 'step'); },
      runFor(n: unknown) { const k = Number(n); if (!(k >= 1)) throw new RangeError(`runFor: how many cycles, 1 or more (not ${String(n)})`); const until = cycles + k; return go(() => cycles >= until, Infinity, 'cycles'); },
      runTo(a: unknown, b?: unknown) { const t = target(a, b, 'runTo'); return go(() => cpu.pc === t.addr, Infinity, 'reached'); },
      breakAt(a: unknown, b?: unknown, o?: unknown) { const line = typeof a === 'string' && typeof b === 'number'; return addBreak(target(a, line ? b : undefined, 'breakAt'), optsOf(line ? o : b), 'breakAt'); },
      watch(a: unknown, length?: unknown) {
        const [s, n] = span(a, length, 'watch');
        full('watch');
        const w: Watch = { id: ++ids, addr: s, length: n, hits: 0 };
        watches.push(w); watched.fill(1, s, s + n);
        return w.id;
      },
      stopOnAccess(a: unknown, length?: unknown, on?: unknown) {
        // (stopOnAccess(address, "read"): one byte)
        const one1 = typeof length === 'string', [s, n] = span(a, one1 ? 1 : length, 'stopOnAccess'), bits = accessBits(one1 ? length : on, 'stopOnAccess');
        full('stopOnAccess');
        const x: Access = { id: ++ids, addr: s, length: n, bits, hits: 0 };
        accesses.push(x); remask();
        return x.id;
      },
      remove(which: unknown) {
        if (typeof which === 'number' && drop(which)) return true;
        // (an address or a name: every breakpoint there)
        let a: Addr; try { a = at(which); } catch { return false; }
        const gone = breaks.filter(b => b.addr === a).map(b => b.id);
        gone.forEach(drop);
        return gone.length > 0;
      },
      clear() { breaks.length = 0; watches.length = 0; accesses.length = 0; breakAt.fill(0); watched.fill(0); remask(); },
      peek: (a: unknown) => mem[at(a)],
      get(a: unknown, length?: unknown) { const s = at(a), n = length == null ? 1 : Number(length); if (!Number.isInteger(n) || n < 0 || s + n > 0x10000) throw new RangeError(`get: ${String(length)} bytes from $${h4(s)} are not in memory`); return mem.slice(s, s + n); },
      poke(a: unknown, v: unknown) {
        const s = at(a), b = v instanceof Uint8Array || Array.isArray(v) ? Array.from(v as ArrayLike<number>) : [Number(v)];
        if (s + b.length > 0x10000) throw new RangeError(`poke: ${b.length} bytes from $${h4(s)} end past $ffff`);
        for (const x of b) if (!Number.isInteger(x) || x < 0 || x > 255) throw new RangeError(`poke: a byte is 0 to 255 (not ${String(x)})`);
        b.forEach((x, i) => { mem[s + i] = x; });
        return b.length;
      },
      stack() { const out: { addr: Addr; value: number }[] = []; for (let a = 0x1ff; a > 0x100 + cpu.s; a--) out.push(Object.freeze({ addr: a, value: mem[a] })); return out; },
      calls() { return frames.map(f => Object.freeze({ from: f.from, to: f.to, returnsTo: (f.from + 3) & 0xffff, line: lineOf(f.from), name: label(f.to) })); },
      code(a?: unknown, count?: unknown) {
        let p = a == null ? cpu.pc : at(a);
        const n = count == null ? 1 : Math.max(1, Math.min(1000, Number(count) || 1)), out: string[] = [], nm = names();
        for (let i = 0; i < n && p < 0x10000; i++) {
          const len = OPC[mem[p]].len, ins = disassembleBytes(mem.subarray(p, Math.min(0x10000, p + len)), p, nm)[0];
          out.push(`$${h4(p)}  ${Array.from(mem.subarray(p, p + ins.n), h2).join(' ').padEnd(8)}  ${ins.text}`);
          p += ins.n;
        }
        return out;
      },
      history(count?: unknown) { const n = Math.max(1, Math.min(HISTORY, hn, count == null ? 16 : Number(count) || 16)), out: number[] = []; for (let i = hn - n; i < hn; i++) out.push(hist[i % HISTORY]); return out; },
      trace(count?: unknown) { return traceRows(trace.last(count == null ? 16 : Math.max(1, Number(count) || 16)), names()); },
      profile() { return profileRows(profile, names(), lineOf, [entry]); },
      resetProfile() { profile.reset(); },
      coverage() { return coverRanges(cover); },
      ran: (a: unknown) => cover[at(a)] !== 0,
      written() { return maskRanges(wroteAt); },
      save() {
        const s = Object.freeze({ pc: cpu.pc, instructions, cycles });
        states.set(s, stateNow());
        return s;
      },
      restore(state: unknown) {
        const s = state && typeof state === 'object' ? states.get(state) : undefined;
        if (!s) throw new TypeError('restore: a state of this session is wanted (what its save() gave)');
        stateBack(s);
      },
      toString: () => `${ended ? `ended (${ended === 'rts' ? 'it returned' : ended === 'brk' ? 'a BRK' : 'a JAM'}) at` : 'at'} ${whereText(cpu.pc)}: A $${h2(cpu.a)} X $${h2(cpu.x)} Y $${h2(cpu.y)} SP $${h2(cpu.s)} P $${h2(cpu.p)}, ${instructions} instruction${instructions === 1 ? '' : 's'}, ${cycles} cycles`,
    };
    Object.defineProperties(session, {
      pc: { enumerable: true, get: () => cpu.pc, set: (v: unknown) => { cpu.pc = at(v); if (ended && ended !== 'jam') ended = null; } },
      a: reg('a'), x: reg('x'), y: reg('y'), p: reg('p'),
      sp: { enumerable: true, get: () => cpu.s, set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new RangeError(`SP is 0 to 255 (not ${String(v)})`); cpu.s = n; } },
      flags: { enumerable: true, get: () => Object.freeze({ n: !!(cpu.p & 0x80), v: !!(cpu.p & 0x40), b: !!(cpu.p & 0x10), d: !!(cpu.p & 8), i: !!(cpu.p & 4), z: !!(cpu.p & 2), c: !!(cpu.p & 1) }) },
      cycles: { enumerable: true, get: () => cycles }, instructions: { enumerable: true, get: () => instructions },
      ended: { enumerable: true, get: () => ended }, stopped: { enumerable: true, get: () => last },
      line: { enumerable: true, get: () => { const l = lineOf(cpu.pc); return l ? Object.freeze({ ...l }) : null; } },
      where: { enumerable: true, get: () => whereText(cpu.pc) },
      next: { enumerable: true, get: () => insText(cpu.pc) },
      entry: { enumerable: true, value: entry },
      machine: { enumerable: true, value: 'memory' },
      loopAt: { enumerable: true, get: () => { const l = asmLoopAt(peek, cpu.pc); return l ? Object.freeze({ from: l.from, at: l.at, end: l.end }) : null; } },
      stopOnWritten: { enumerable: true, get: () => stopWritten, set: (v: unknown) => { stopWritten = !!v; if (stopWritten) fresh.fill(0); } },
      breakpoints: { enumerable: true, get: () => breaks.map(b => Object.freeze({ id: b.id, address: b.addr, file: b.file ?? null, line: b.line ?? null, once: b.once, hits: b.hits, conditional: !!(b.cond.fn || b.cond.cond), when: b.cond.text, every: b.cond.every })) },
      watches: { enumerable: true, get: () => watches.map(w => Object.freeze({ id: w.id, address: w.addr, length: w.length, hits: w.hits })) },
      stops: { enumerable: true, get: () => accesses.map(x => Object.freeze({ id: x.id, address: x.addr, length: x.length, on: accessName(x.bits), hits: x.hits })) },
    });
    sessionSnapshots<State>(session, {
      info: () => ({ regs: { pc: cpu.pc, a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p }, cycles, instructions, seconds: null, raster: null, port: null, mem: mem.slice(), io: null, screen: null, picture: null }),
      where: () => whereText(cpu.pc), keep: stateNow, putBack: s => { stateBack(s); return {}; }, stop, addr: at,
    });
    // the Assembler's breakpoints, for the project's own program
    if (c && data && kind === 'assembler' && q.breakpoints !== false && c === ctx.project()) for (const b of bps) { const a = asmAddrOf(c, b.file, b.line); if (a != null) addBreak({ addr: a, file: b.file, line: b.line }, {}, 'debug.start'); }
    ctx.regs({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc });
    return session;
  };

  const api = {
    assembler: kind === 'assembler',
    project: kind,
    start: (where?: unknown, opts?: unknown) => (where != null && typeof where === 'object' && !ctx.checkOf(where) && opts === undefined ? start(undefined, where) : start(where, opts)),
    c64(where?: unknown, opts?: unknown) {
      if (!ctx.c64) throw new Error('debug.c64: this run is not given a whole C64');
      // (debug.c64({ disk: false }): the program from its start)
      const plain = where != null && typeof where === 'object' && !ctx.checkOf(where) && opts === undefined;
      return c64Session(ctx, ctx.c64, plain ? undefined : where, plain ? where : opts, kind === 'assembler' ? bps : null, kind === 'reassembler' ? marks : null);
    },
    checkCondition(text: unknown) { const r = compileCond(String(text ?? ''), namesNow()); return 'error' in r ? r.error : null; },
    setBreakpoints(list: unknown) {
      need('debug.setBreakpoints');
      if (!Array.isArray(list)) throw new TypeError(`debug.setBreakpoints: a list of ${kind === 'assembler' ? '{ file, line }' : 'addresses (or { address, when, every })'} is wanted`);
      if (kind === 'reassembler') {
        const had = marks.conds;
        marks.breakpoints = []; marks.conds = {};
        for (const b of list) {
          const o = b && typeof b === 'object' ? b as Record<string, unknown> : null, a = listed(o ? o.address : b);
          if (!marks.breakpoints.includes(a)) marks.breakpoints.push(a);
          // (an address alone keeps the condition it had)
          const c = o ? condOf(o, 'debug.setBreakpoints') : had[a] ?? null;
          if (c) marks.conds[a] = c;
        }
        marks.breakpoints.sort((x, y) => x - y); marked = true; tell();
        return;
      }
      const next = list.map(b => place((b as { file: unknown }).file, (b as { line: unknown }).line, 'debug.setBreakpoints'));
      bps = next.filter((b, i) => next.findIndex(x => x.file === b.file && x.line === b.line) === i); sortBps(); changed = true; tell();
    },
    addBreakpoint(file: unknown, line?: unknown) {
      need('debug.addBreakpoint');
      if (kind === 'reassembler') { addMark(file, line, 'debug.addBreakpoint'); tell(); return; }
      const b = place(file, line, 'debug.addBreakpoint'); if (!bps.some(x => x.file === b.file && x.line === b.line)) { bps.push(b); sortBps(); changed = true; tell(); }
    },
    removeBreakpoint(file: unknown, line?: unknown) {
      need('debug.removeBreakpoint');
      if (kind === 'reassembler') { const a = listed(file), n = marks.breakpoints.length; marks.breakpoints = marks.breakpoints.filter(x => x !== a); delete marks.conds[a]; if (marks.breakpoints.length !== n) { marked = true; tell(); } return marks.breakpoints.length !== n; }
      const b = place(file, line, 'debug.removeBreakpoint'), n = bps.length; bps = bps.filter(x => !(x.file === b.file && x.line === b.line)); if (bps.length !== n) { changed = true; tell(); } return bps.length !== n;
    },
    clearBreakpoints(file?: unknown) {
      need('debug.clearBreakpoints');
      if (kind === 'reassembler') { const n = marks.breakpoints.length; marks.breakpoints = []; marks.conds = {}; if (n) { marked = true; tell(); } return n; }
      const n = bps.length; bps = file == null ? [] : bps.filter(x => x.file !== String(file).replace(/\\/g, '/')); if (bps.length !== n) { changed = true; tell(); } return n - bps.length;
    },
    setCondition(a: unknown, cond?: unknown) {
      needReasm('debug.setCondition');
      const at = listed(a);
      if (!marks.breakpoints.includes(at)) throw new RangeError(`debug.setCondition: there is no breakpoint at $${h4(at)}: debug.addBreakpoint(address, { when, every }) sets one with its condition`);
      setCond(at, cond == null ? null : condOf(typeof cond === 'string' ? { when: cond } : cond, 'debug.setCondition')); marked = true; tell();
    },
    addAccessStop(s: unknown, e?: unknown, on?: unknown) {
      needReasm('debug.addAccessStop');
      // (addAccessStop(address, "access"): one byte)
      const one = typeof e === 'string' && /^(write|access|both|read|change)$/i.test(e) && on === undefined;
      const start = listed(s), end = one || e == null ? start + 1 : typeof e === 'number' && e === 0x10000 ? 0x10000 : listed(e);
      if (end <= start) throw new RangeError(`debug.addAccessStop: the end ($${h4(end)}) is not after the start ($${h4(start)}): the end is the address after the last byte`);
      const how = String((one ? e : on) ?? 'write').toLowerCase();
      if (how !== 'write' && how !== 'access' && how !== 'both' && how !== 'read' && how !== 'change') throw new TypeError(`debug.addAccessStop: the app's debugger stops on "write", on "read", on "access" (read or written) or on "change" (after a write that left another value), not "${how}"`);
      marks.accessStops = [...marks.accessStops.filter(x => !(x.start === start && x.end === end)), { start, end, on: how === 'both' ? 'access' as const : how as 'write' | 'access' | 'read' | 'change' }].sort((x, y) => x.start - y.start || x.end - y.end);
      marked = true; tell();
    },
    removeAccessStop(s: unknown, e?: unknown) {
      needReasm('debug.removeAccessStop');
      const start = listed(s), end = e == null ? null : typeof e === 'number' && e === 0x10000 ? 0x10000 : listed(e), n = marks.accessStops.length;
      marks.accessStops = marks.accessStops.filter(x => !(x.start === start && (end == null || x.end === end)));
      if (marks.accessStops.length !== n) { marked = true; tell(); }
      return marks.accessStops.length !== n;
    },
    clearAccessStops() { needReasm('debug.clearAccessStops'); const n = marks.accessStops.length; marks.accessStops = []; if (n) { marked = true; tell(); } return n; },
    addWatch(a: unknown) { needReasm('debug.addWatch'); const at = listed(a); if (!marks.watches.includes(at)) { marks.watches.push(at); marks.watches.sort((x, y) => x - y); marked = true; tell(); } },
    removeWatch(a: unknown) { needReasm('debug.removeWatch'); const at = listed(a), n = marks.watches.length; marks.watches = marks.watches.filter(x => x !== at); if (marks.watches.length !== n) { marked = true; tell(); } return marks.watches.length !== n; },
    clearWatches() { needReasm('debug.clearWatches'); const n = marks.watches.length; marks.watches = []; if (n) { marked = true; tell(); } return n; },
    setStopWritten(on: unknown) { needReasm('debug.setStopWritten'); written = !!on; tell(); },
    open(o?: unknown) {
      need('debug.open');
      const q = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      const m = q.machine == null ? undefined : String(q.machine).toLowerCase();
      if (m != null && m !== 'memory' && m !== 'c64') throw new TypeError(`debug.open: the machine is "memory" (Mimir's 6510) or "c64" (the whole C64), not "${String(q.machine)}"`);
      let from: Addr | undefined, to: Addr | { file: string; line: number } | undefined;
      if (q.from != null) { if (kind !== 'reassembler') throw new Error('debug.open: from (Debug from an address) is the re-assembler\'s: the Assembler\'s Debug starts the program as it is built'); from = listed(q.from); }
      if (q.to != null) {
        const t = q.to as Record<string, unknown>;
        if (kind === 'assembler') { if (!t || typeof t !== 'object') throw new TypeError('debug.open: to is a line of the sources in an Assembler project: { file: "main.asm", line: 12 }'); to = place(t.file, t.line, 'debug.open'); }
        else to = listed(q.to);
      }
      open = { go: !!q.go, ...(m ? { machine: m as 'memory' | 'c64' } : {}), ...(from != null ? { from } : {}), ...(to != null ? { to } : {}) }; tell();
    },
  };
  const live = liveApi(data?.live ?? null, { addr: ctx.addr, labels: ctx.labels, kind, place: (f, l) => place(f, l, 'debug.live.runTo'), snapshots: data?.snapshots ?? [] }, c => {
    need('debug.live');
    if (commands.length >= DEBUG_COMMANDS) throw new RangeError(`debug.live: a run asks ${DEBUG_COMMANDS} things of the app's debugger at most`);
    commands.push(c); tell();
  }, () => commands.map(debugCommandText));
  Object.defineProperties(api, {
    breakpoints: { enumerable: true, get: () => (kind === 'reassembler' ? marks.breakpoints.map(a => Object.freeze({ address: a, when: marks.conds[a]?.when ?? null, every: marks.conds[a]?.every ?? 1 })) : bps.map(b => Object.freeze({ ...b }))) },
    accessStops: { enumerable: true, get: () => marks.accessStops.map(s => Object.freeze({ ...s })) },
    watches: { enumerable: true, get: () => [...marks.watches] },
    stopWritten: { enumerable: true, get: () => written ?? !!data?.stopWritten },
    machine: { enumerable: true, get: () => data?.machine ?? null },
    live: { enumerable: true, value: live },
    requests: { enumerable: true, get: () => { const r = request(); return r ? debugRequestText(r) : []; } },
  });
  return api;
}
