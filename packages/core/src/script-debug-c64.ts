/* =====================================================================
 * A debugger's session in a whole C64 for a JavaScript script (spec 10.3), as `debug.c64`: the machine the app's
 * debuggers run a program in (AsmC64: Sindri's C64 with VICE's ROMs, the VIC drawn cycle by cycle, the disk drive and
 * the datasette), the script's own, with what those debuggers show of a run.
 *
 *   debug.c64(where, { at, disk, tape, tapeAt, breakpoints, limit })   `where`: nothing (the project's program from
 *       its start: RUN or SYS typed at READY, a snapshot gone on from, a cartridge from the C64's reset), an address or
 *       a name (the program from there), or a check (assembler.check(), assembler.assemble(text)); disk and tape: an
 *       image's bytes, or false for none (not given: the ones mounted); breakpoints: false leaves the app's out;
 *       limit: the most cycles one run takes (20 million when not said); rewind: false keeps no past (no step back)
 *   a session: pc, a, x, y, sp, p (all set too), flags, cycles, instructions, seconds, raster ({ line, cycle,
 *     compare, irq }), port ($01), typed, entry, ended, stopped, line, where, place, next, machine ("c64")
 *     step(n), over(), out(), loop(), run(cycles), runFor(cycles), runFrames(n), runSeconds(s),
 *     runTo(address) or runTo(file, line), runToRaster(line)   each gives why it stopped: { why: "step" | "reached" |
 *       "loop" | "raster" | "cycles" | "breakpoint" | "watch" | "access" | "written" | "ended" | "limit", pc, line,
 *       where, raster, cycle, seconds, … }
 *     back(n), backOver(), backOut()   back in the run, the whole C64 as it was (AsmC64's past, spec 10.7): n
 *       instructions; a step, and over the routine or the interrupt whose RTS or RTI it goes back over; to before the
 *       call of the routine the PC is in. Each gives { why: "back", steps, pc, … }: steps 0 when it goes no further
 *       back (canBack, canBackOut say so first). The run made again from there is the same one, the keys with it,
 *       until something else is done to the machine. The session's own breakpoints and their counts are not set back
 *     breakAt, watch, stopOnAccess, stopOnWritten, remove, clear, breakpoints, watches, stops   as debug.start's
 *       session has them; a condition's expression has raster and cycle too ("raster >= 100")
 *     peek(address), get(address, length) (as the CPU sees memory now), poke(address, value or bytes) (as the CPU
 *     writes), ram (the C64's RAM itself), memory() (the 64 KB as the CPU sees them, a copy), io (the chips with no
 *     read's side effect: { vic, sid, colour, cia1, cia2 }; peek gives 0 for a register)
 *     stack(), calls(), code(address, count), history(count), trace(count), loopAt
 *     profile(), resetProfile(), rasterTime(), coverage(), ran(address), written(), findings()
 *     screen() (the text screen's 25 lines), picture() ({ width, height, pixels }: the VIC's picture, a C64 colour a
 *     pixel), sprites(), vicLines(), vicWrites()
 *     type(text), keys(names), press(names, frames), joystick(port, what)
 *     insertDisk(bytes or null), insertTape(bytes or null, at), disk, tape, loads()
 *     freeze(), canFreeze, frozen
 *     rewind (the past is kept), canBack, canBackOut
 *     takeSnapshot(name), restoreSnapshot(which, { replay }), snapshots, snapshot(which), removeSnapshot(which),
 *     clearSnapshots()   the whole C64 kept as it stands, with a name, and set back to it (script-debug-snap.ts): its
 *       CPU, memory, the VIC and its picture, the CIAs, the drive and the disk under its head, the datasette. The
 *       session's own breakpoints and their counts are not set back
 *
 * The C64 is the script's own: what runs in it changes nothing of the program or of the script's memory. The cycles
 * it runs are counted with Sindri's (sindri.c64): a script has 1,200 million in all (the ones a step back runs again
 * to get where it lands are not counted). What the script does to the machine goes through AsmC64's own methods, so
 * that the past has it; bytes written into `ram` itself are the one thing it does not know of.
 * ===================================================================== */
import type { Addr, BasicInfo, Block, FileInput, RelocInfo } from './types';
import { findSys, type C64, type Roms } from '@mimir/sindri';
import { AsmC64, C64_KEYS, FRAME_CYCLES, PAL_CLOCK, type AsmC64Program, type C64Snapshot } from './asm-c64';
import { asmAddrOf, asmLineAt, type AsmCheck } from './asm-project';
import { asmLoopAt, asmLoopLeft } from './asm-loop';
import { accessKey, breakKey } from './break-list';
import { OPC } from './cpu/opcodes';
import { accessOf, asListed, copiedFrom, entersWritten, reasmC64, reasmDebugProgram, reasmRunFindings, type ReasmDebugProgram, type ReasmDebugProject } from './reasm-debug';
import { RunTrace } from './run-trace';
import { disassembleBytes, maskRanges } from './script';
import type { DebugCtx, ScriptDebugMarks } from './script-debug';
import { sessionSnapshots, snapshotInfo } from './script-debug-snap';
import { accessBits, accessName, coverRanges, DEBUG_BREAKS, profileRows, sessionCond, traceRows, type SessionCond } from './script-debug-tools';
import { c64IoState, c64ScreenLines, SINDRI_BUDGET, SINDRI_RUN_CYCLES } from './script-sindri';
import { h2, h4 } from './util/hex';

/** The re-assembler's program as the app has it analysed, for a session in a whole C64: what the app's own Debug
 *  starts it from (reasmDebugProgram) and reads its run's findings by (structured data: it goes to the worker). */
export interface ScriptDebugProgram {
  insLen: Uint8Array;
  basics: BasicInfo[];
  entry: Addr | null;
  blocks: Block[];
  relocs: RelocInfo[];
  files: FileInput[];
  project: ReasmDebugProject;
}

/** what a session in a whole C64 needs of the run */
export interface DebugC64Ctx {
  /** VICE's ROMs (null: the run has none, and no C64) */
  roms: Roms | null;
  /** the mounted disk and tape (a .tap, and the pulse it is wound to) */
  disk: Uint8Array | null;
  tape: { tap: Uint8Array; at?: number } | null;
  /** the re-assembler's program (null: not given; the files as the run has them are started then) */
  program: ScriptDebugProgram | null;
  files: readonly { load: Addr; bytes: Uint8Array }[];
  /** the cycles the run may still run in a C64 (Sindri's and these together) */
  budget: { left: number };
}

/** the C64 of a session, for screen.show(session) */
const machines = new WeakMap<object, C64>();
export const debugC64Machine = (v: unknown): C64 | null => (v && typeof v === 'object' ? machines.get(v) ?? null : null);

const JOY: Readonly<Record<string, number>> = { up: 1, down: 2, left: 4, right: 8, fire: 16 };

export function c64Session(ctx: DebugCtx, c: DebugC64Ctx, where: unknown, opts: unknown, asmBps: readonly { file: string; line: number }[] | null, marks: ScriptDebugMarks | null): Record<string, unknown> {
  const q = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
  if (!c.roms) throw new Error('debug.c64: a whole C64 needs the ROM files of VICE (Settings → Toolchain): this run has none. debug.start(address) steps code in the script\'s memory without them');
  const image = (v: unknown, mounted: Uint8Array | null, what: string): Uint8Array | null => {
    if (v === undefined) return mounted;
    if (v === false || v === null) return null;
    if (v instanceof Uint8Array) return v;
    throw new TypeError(`debug.c64: ${what} is an image's bytes (a Uint8Array), or false for none`);
  };
  // (the mounted disk only with the 1541's DOS ROM: without it the C64 has no drive)
  const disk = image(q.disk, c.roms.drive ? c.disk : null, 'disk'), tap = image(q.tape, c.tape?.tap ?? null, 'tape');
  const tape = tap ? { tap, at: q.tapeAt != null ? Math.max(0, Number(q.tapeAt) || 0) : q.tape === undefined ? c.tape?.at ?? 0 : 0 } : null;

  /* ---- the program ---- */
  const given = ctx.checkOf(where);
  const from = given ? q.at : where ?? q.at;
  let src: AsmCheck | null = given ?? (asmBps ? ctx.project() : null);
  let reasm: ReasmDebugProgram | null = null, m: AsmC64;
  const listed = (v: unknown): Addr => {
    if (typeof v === 'number' && Number.isInteger(v) && v > 0xffff && v < 0x1000_0000) return v;
    const n = typeof v === 'string' && src ? src.names.get(v) : undefined;
    return n != null && n >= 0 && n <= 0xffff ? n : ctx.addr(v);
  };
  if (src) {
    if (!src.ok || src.entry == null) throw new Error(`debug.c64: the program does not assemble: ${src.problems[0] ? `${src.problems[0].file}${src.problems[0].line ? ` line ${src.problems[0].line}` : ''}: ${src.problems[0].msg}` : 'it has no code'}`);
    const prog: AsmC64Program = from == null ? src : { ...src, entry: listed(from), entryFrom: 'label' };
    m = new AsmC64(prog, { roms: c.roms, disk, tape });
    m.cover = new Uint16Array(prog.asm.written.length);
    m.trace = new RunTrace();
  } else {
    src = null;
    const g = c.program, cart = !!g?.files.some(f => f.chip != null);
    // the files as the script's memory has them now (what it wrote is run); a cartridge's as the app has them
    const files: FileInput[] = g
      ? g.files.map(f => (cart || f.load + f.bytes.length > 0x10000 ? f : { ...f, bytes: ctx.mem.slice(f.load, f.load + f.bytes.length) }))
      : c.files.map((f, i) => ({ name: `file ${i + 1}`, load: f.load, bytes: ctx.mem.slice(f.load, Math.min(0x10000, f.load + f.bytes.length)) }));
    let A: Pick<ScriptDebugProgram, 'insLen' | 'basics' | 'entry'>;
    if (g) A = g;
    else {
      // (no analysis: every byte may start an instruction; a BASIC line's SYS as the C64 reads it)
      const sys = files.some(f => f.load === 0x0801) ? findSys(a => ctx.mem[a & 0xffff]) : null;
      A = { insLen: new Uint8Array(0x10000).fill(1), entry: null, basics: sys != null ? [{ start: 0x0801, end: 0x0801, lines: [], sys, sysLine: null, upstart: false }] : [] };
    }
    const p = reasmDebugProgram({ ...A, files }, g?.project ?? {}, { from: from == null ? null : listed(from), labels: ctx.labels() });
    if ('problem' in p) throw new Error(`debug.c64: ${p.problem}`);
    reasm = p;
    m = reasmC64(p, { roms: c.roms, disk, tape });
  }
  // (the run's past, for the steps back: kept from where the program starts)
  if (q.rewind !== false) m.keepPast(true);
  const check = src, cpu = m.cpu, vic = m.m.vic, entry = cpu.pc;
  const cap = q.limit == null ? SINDRI_RUN_CYCLES : Math.max(1, Number(q.limit) || 1);
  const condNames = (): ReadonlyMap<string, number> => { const base = ctx.names?.() ?? new Map<string, number>(); if (!check) return base; const n = new Map(base); for (const [k, v] of check.names) n.set(k, v); return n; };

  /* ---- where the run is ---- */
  const peek = (a: Addr) => m.peek(a);
  /** the listing's address of the PC (a cartridge's bank address) */
  const here = (): Addr => (m.cart ? m.here() : cpu.pc);
  const lineOf = (a: Addr) => (check && a <= 0xffff ? asmLineAt(check, a) : null);
  const label = (a: Addr) => m.check.labels.get(a) ?? (a <= 0xffff ? ctx.labels().get(a) : undefined) ?? null;
  const hx = (a: Addr) => (a > 0xffff ? a.toString(16) : h4(a));
  const whereText = (a: Addr = here()) => { const l = lineOf(a), n = label(a); return `$${hx(a)}${n ? ` ${n}` : ''}${l ? ` (${l.file} line ${l.line})` : ''}`; };
  const names = (): ReadonlyMap<Addr, string> => { const n = new Map(ctx.labels()); for (const [a, v] of m.check.labels) if (a <= 0xffff) n.set(a, v); return n; };
  const insAt = (a: Addr) => { const b = [peek(a), peek((a + 1) & 0xffff), peek((a + 2) & 0xffff)].slice(0, OPC[peek(a)].len); return { bytes: b, text: disassembleBytes(b, a, names())[0]?.text ?? '' }; };
  const has = (a: Addr) => a >= 0 && a < m.check.written.length && !!m.check.written[a];
  const placeOf = () => {
    const pc = cpu.pc, at = m.here(pc), ram = m.m.map[pc >> 8] <= 1, { ops } = m.check;
    if (has(at) && (!ram || at !== pc || (!!ops[pc] && asListed(m.check, peek, pc)))) return Object.freeze({ kind: 'listing', address: at, at: pc });
    if (!ram) return Object.freeze({ kind: 'rom', address: at, at: pc });
    const f = copiedFrom(m.check, peek, pc);
    return f != null && has(f) && ops[f] ? Object.freeze({ kind: 'copy', address: f, at: pc }) : Object.freeze({ kind: 'live', address: pc, at: pc });
  };

  /* ---- what stops it ---- */
  interface Break { id: number; addr: Addr; file?: string; line?: number; cond: SessionCond; once: boolean; hits: number; reached: number }
  interface Watch { id: number; addr: Addr; length: number; hits: number; was: Uint8Array }
  interface Access { id: number; addr: Addr; length: number; bits: number; hits: number }
  const breaks: Break[] = [], watches: Watch[] = [], accesses: Access[] = [];
  const breakAt = new Set<Addr>(), accessMask = new Uint8Array(0x10000);
  let ids = 0, stopWritten = false, last: Record<string, unknown> | null = null;
  const ram = m.m.ram;

  const stop = (why: string, more: Record<string, unknown> = {}) => {
    const a = here(), l = lineOf(a);
    last = Object.freeze({ why, pc: cpu.pc, line: l ? Object.freeze({ ...l }) : null, where: whereText(a), raster: vic.line, cycle: vic.lineCycle, seconds: m.seconds, ...(m.end ? { ended: m.end } : {}), ...more });
    return last;
  };
  /** on until `done` holds after an instruction, a breakpoint, a watch or a stop on access stops it, it ends, or it
   *  has run `max` cycles (the run's cycles left at most) */
  const go = (done: (() => boolean) | null, why: string, max = cap) => {
    if (m.end) return stop('ended');
    if (c.budget.left <= 0) throw new Error(`debug.c64: the script has run all the cycles a script may run in a C64 (${SINDRI_BUDGET.toLocaleString('en-US')})`);
    const c0 = m.m.cycles, until = c0 + Math.min(max, c.budget.left);
    for (const w of watches) w.was.set(ram.subarray(w.addr, w.addr + w.length));
    try {
      for (;;) {
        if (!m.step()) return stop('ended');
        for (const w of watches) {
          for (let i = 0; i < w.length; i++) {
            if (ram[w.addr + i] === w.was[i]) continue;
            const old = w.was[i];
            w.hits++;
            return stop('watch', { id: w.id, address: w.addr + i, value: ram[w.addr + i], old, by: m.at });
          }
        }
        if (done?.()) return stop(why);
        // (a jump into code the run wrote: an unpacker handing over; what is written so far is known from here)
        if (stopWritten && entersWritten(m)) { m.markWrites(); return stop('written', { from: m.at }); }
        if (breakAt.size) {
          const a = here();
          if (breakAt.has(a)) {
            for (const b of breaks) {
              if (b.addr !== a) continue;
              let ok = true;
              try {
                if (b.cond.cond) ok = !!b.cond.cond({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc, peek, raster: vic.line, cycle: vic.lineCycle });
                if (ok && b.cond.fn) ok = !!b.cond.fn(session);
              } catch (e) { throw new Error(`debug: the breakpoint's condition at $${hx(b.addr)} failed: ${e instanceof Error ? e.message : String(e)}`); }
              if (!ok) continue;
              b.reached++;
              if (b.cond.every > 1 && b.reached % b.cond.every) continue;
              b.hits++;
              if (b.once) drop(b.id);
              return stop('breakpoint', { id: b.id, hits: b.hits });
            }
          }
        }
        // (an access that stops it: the instruction that is about to make it is the next one)
        if (accesses.length) {
          const acc = accessOf(peek, cpu);
          if (acc >= 0 && (accessMask[acc & 0xffff] & (acc >> 16))) {
            const a = acc & 0xffff, hit = accesses.find(x => a >= x.addr && a < x.addr + x.length && (x.bits & (acc >> 16)));
            if (hit) hit.hits++;
            return stop('access', { id: hit?.id ?? null, address: a, how: (acc >> 16) === 3 ? 'read and write' : (acc >> 16) === 1 ? 'write' : 'read' });
          }
        }
        if (m.m.cycles >= until) return stop('limit', { cycles: m.m.cycles - c0 });
      }
    } finally { c.budget.left -= m.m.cycles - c0; }
  };
  const timed = (cycles: number) => { const until = m.m.cycles + cycles; return go(() => m.m.cycles >= until, 'cycles', Infinity); };
  const remask = () => { accessMask.fill(0); for (const x of accesses) for (let a = x.addr; a < x.addr + x.length; a++) accessMask[a] |= x.bits; };
  const drop = (id: number): boolean => {
    const bi = breaks.findIndex(b => b.id === id);
    if (bi >= 0) { const [b] = breaks.splice(bi, 1); if (!breaks.some(x => x.addr === b.addr)) breakAt.delete(b.addr); return true; }
    const wi = watches.findIndex(w => w.id === id);
    if (wi >= 0) { watches.splice(wi, 1); return true; }
    const ai = accesses.findIndex(x => x.id === id);
    if (ai >= 0) { accesses.splice(ai, 1); remask(); return true; }
    return false;
  };
  /** an address, or a file and a line of the source the program was assembled from */
  const target = (a: unknown, b: unknown, what: string): { addr: Addr; file?: string; line?: number } => {
    if (typeof a === 'string' && typeof b === 'number') {
      if (!check) throw new Error(`${what}: a file and a line need the source the program was assembled from (an Assembler project, or a check): this program has addresses and names`);
      const f = check.files.find(x => x === a) ?? check.files.find(x => x.toLowerCase() === a.toLowerCase().replace(/\\/g, '/'));
      const v = f ? asmAddrOf(check, f, b) : null;
      if (v == null) throw new RangeError(`${what}: ${a} line ${b} writes no byte of the program${f ? '' : ` (its files: ${check.files.join(', ')})`}`);
      return { addr: v, file: f!, line: b };
    }
    return { addr: listed(a) };
  };
  const full = (what: string) => { if (breaks.length + watches.length + accesses.length >= DEBUG_BREAKS) throw new RangeError(`${what}: a session has ${DEBUG_BREAKS} breakpoints and watches at most`); };
  const addBreak = (t: { addr: Addr; file?: string; line?: number }, o: Record<string, unknown>, what: string) => {
    full(what);
    const b: Break = { id: ++ids, addr: t.addr, ...(t.file ? { file: t.file, line: t.line } : {}), cond: sessionCond(o, condNames(), what), once: !!o.once, hits: 0, reached: 0 };
    breaks.push(b); breakAt.add(b.addr);
    return b.id;
  };
  const span = (a: unknown, length: unknown, what: string): [Addr, number] => {
    const s = ctx.addr(typeof a === 'string' && check?.names.has(a) ? check.names.get(a) : a), n = length == null ? 1 : Number(length);
    if (!Number.isInteger(n) || n < 1 || s + n > 0x10000) throw new RangeError(`${what}: ${String(length)} bytes from $${h4(s)} are not in memory`);
    return [s, n];
  };
  const cpuAddr = (v: unknown): Addr => listed(v) & 0xffff;
  const optsOf = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const count = (v: unknown, what: string, most = Infinity): number => { const k = Number(v); if (!(k > 0) || k > most) throw new RangeError(`${what} (not ${String(v)})`); return k; };
  const reg = (name: 'a' | 'x' | 'y') => ({ enumerable: true, get: () => cpu[name], set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new RangeError(`${name.toUpperCase()} is 0 to 255 (not ${String(v)})`); m.setReg(name, n); } });
  /** back in the run: the steps gone back (0: no further back), and where the machine stands now */
  const goBack = (what: string, f: () => number) => {
    if (!m.past) throw new Error(`${what}: this session keeps no past: debug.c64(…, { rewind: false }) started it so (rewind says so first)`);
    return stop('back', { steps: f() });
  };
  const keysOf = (v: unknown, what: string): (readonly [number, number])[] => {
    const list = v == null ? [] : Array.isArray(v) ? v : [v];
    return list.map(k => {
      const n = String(k), key = C64_KEYS[n] ?? C64_KEYS[n.toUpperCase()] ?? (n === ' ' ? C64_KEYS.SPACE : undefined);
      if (!key) throw new RangeError(`${what}: "${n}" is no key of the C64's keyboard (its keys: ${Object.keys(C64_KEYS).join(' ')})`);
      return key;
    });
  };

  const session: Record<string, unknown> = {
    step(n?: unknown) { const k = n == null ? 1 : Number(n); if (!Number.isInteger(k) || k < 1) throw new RangeError(`step: how many instructions, 1 or more (not ${String(n)})`); let left = k; return go(() => --left <= 0, 'step'); },
    over() {
      if (m.end) return stop('ended');
      const pc = cpu.pc;
      if (peek(pc) !== 0x20) return go(() => true, 'step');
      const s0 = cpu.s, back = (pc + 3) & 0xffff;
      return go(() => cpu.pc === back && cpu.s === s0, 'step');
    },
    out() { const s0 = cpu.s; return go(() => (cpu.lastOp === 0x60 || cpu.lastOp === 0x40) && cpu.s > s0, 'step'); },
    back(n?: unknown) { const k = n == null ? 1 : Number(n); if (!Number.isInteger(k) || k < 1) throw new RangeError(`back: how many instructions, 1 or more (not ${String(n)})`); return goBack('back', () => m.stepBack(k)); },
    backOver() { return goBack('backOver', () => m.overBack()); },
    backOut() { return goBack('backOut', () => m.outBack()); },
    loop() {
      if (m.end) return stop('ended');
      const l = asmLoopAt(peek, cpu.pc);
      if (!l) throw new Error(`loop: $${h4(cpu.pc)} is in no loop: no branch or JMP after it goes back to it or before it, before the code ends (loopAt says so first)`);
      const left = asmLoopLeft(l, cpu.s);
      return go(() => left(m), 'loop');
    },
    run(max?: unknown) { return go(null, 'step', max == null ? cap : count(max, 'run: the most cycles to run, 1 or more')); },
    runFor(n: unknown) { return timed(count(n, 'runFor: how many cycles, 1 or more')); },
    runFrames(n?: unknown) { return timed((n == null ? 1 : count(n, 'runFrames: how many frames, more than 0')) * FRAME_CYCLES); },
    runSeconds(s: unknown) { return timed(Math.ceil(count(s, 'runSeconds: how many seconds of the C64\'s time, more than 0') * PAL_CLOCK)); },
    runTo(a: unknown, b?: unknown) { const t = target(a, b, 'runTo'); return go(() => here() === t.addr, 'reached'); },
    runToRaster(line: unknown) { const l = Number(line); if (!Number.isInteger(l) || l < 0 || l > 311) throw new RangeError(`runToRaster: a raster line is 0 to 311 (not ${String(line)})`); return go(m.untilLine(l), 'raster'); },
    breakAt(a: unknown, b?: unknown, o?: unknown) { const line = typeof a === 'string' && typeof b === 'number'; return addBreak(target(a, line ? b : undefined, 'breakAt'), optsOf(line ? o : b), 'breakAt'); },
    watch(a: unknown, length?: unknown) {
      const [s, n] = span(a, length, 'watch');
      full('watch');
      const w: Watch = { id: ++ids, addr: s, length: n, hits: 0, was: ram.slice(s, s + n) };
      watches.push(w);
      return w.id;
    },
    stopOnAccess(a: unknown, length?: unknown, on?: unknown) {
      const one = typeof length === 'string', [s, n] = span(a, one ? 1 : length, 'stopOnAccess'), bits = accessBits(one ? length : on, 'stopOnAccess');
      full('stopOnAccess');
      const x: Access = { id: ++ids, addr: s, length: n, bits, hits: 0 };
      accesses.push(x); remask();
      return x.id;
    },
    remove(which: unknown) {
      if (typeof which === 'number' && which <= ids && drop(which)) return true;
      let a: Addr; try { a = listed(which); } catch { return false; }
      const gone = breaks.filter(b => b.addr === a).map(b => b.id);
      gone.forEach(drop);
      return gone.length > 0;
    },
    clear() { breaks.length = 0; watches.length = 0; accesses.length = 0; breakAt.clear(); remask(); },
    peek: (a: unknown) => m.peek(cpuAddr(a)),
    get(a: unknown, length?: unknown) {
      const s = cpuAddr(a), n = length == null ? 1 : Number(length);
      if (!Number.isInteger(n) || n < 0 || s + n > 0x10000) throw new RangeError(`get: ${String(length)} bytes from $${h4(s)} are not in memory`);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = m.peek(s + i);
      return out;
    },
    poke(a: unknown, v: unknown) {
      const s = cpuAddr(a), b = v instanceof Uint8Array || Array.isArray(v) ? Array.from(v as ArrayLike<number>) : [Number(v)];
      if (s + b.length > 0x10000) throw new RangeError(`poke: ${b.length} bytes from $${h4(s)} end past $ffff`);
      for (const x of b) if (!Number.isInteger(x) || x < 0 || x > 255) throw new RangeError(`poke: a byte is 0 to 255 (not ${String(x)})`);
      b.forEach((x, i) => { m.poke(s + i, x); });
      return b.length;
    },
    memory: () => m.memory(),
    stack: () => m.stack().map(e => Object.freeze({ addr: e.addr, value: e.value, ...(e.ret ? { returnsTo: e.ret.to, by: e.ret.by === 'program' ? 'jsr' : e.ret.by } : {}) })),
    calls() {
      return m.stack().filter(e => e.ret && e.ret.by !== 'start').map(e => {
        const to = e.ret!.to, jsr = e.ret!.by !== 'interrupt', from = jsr ? (to - 3) & 0xffff : null;
        const dest = from != null && peek(from) === 0x20 ? peek((from + 1) & 0xffff) | (peek((from + 2) & 0xffff) << 8) : null;
        return Object.freeze({ from, to: dest, returnsTo: to, by: jsr ? 'jsr' : 'interrupt', line: from != null ? lineOf(m.here(from)) : null, name: dest != null ? label(m.here(dest)) : null });
      });
    },
    code(a?: unknown, n?: unknown) {
      let p = a == null ? cpu.pc : cpuAddr(a);
      const k = n == null ? 1 : Math.max(1, Math.min(1000, Number(n) || 1)), out: string[] = [];
      for (let i = 0; i < k && p < 0x10000; i++) { const ins = insAt(p); out.push(`$${h4(p)}  ${ins.bytes.map(h2).join(' ').padEnd(8)}  ${ins.text}`); p += ins.bytes.length; }
      return out;
    },
    history(n?: unknown) { return m.trace!.last(Math.max(1, Math.min(256, n == null ? 16 : Number(n) || 16))).map(e => e.pc); },
    trace(n?: unknown) { return traceRows(m.trace!.last(n == null ? 16 : Math.max(1, Number(n) || 16)), names()); },
    profile() { return profileRows(m.profile, m.check.labels.size ? new Map([...ctx.labels(), ...m.check.labels]) : ctx.labels(), lineOf, [entry, ...m.rasterTime().routines.map(r => r.addr)]); },
    resetProfile() { m.resetProfile(); },
    rasterTime: () => m.rasterTime(label),
    coverage: () => coverRanges(m.cover!),
    ran: (a: unknown) => m.cover![listed(a)] !== 0,
    written() { const mask = new Uint8Array(0x10000); for (let a = 0; a < 0x10000; a++) if (m.wroteAt(a)) mask[a] = 1; return maskRanges(mask); },
    findings: () => (reasm && c.program ? reasmRunFindings(reasm, m.cover!, m.memory(), c.program).map(f => Object.freeze({ ...f })) : []),
    screen: () => c64ScreenLines(m.m),
    picture() { const p = m.picture(true); return { width: p.width, height: p.height, pixels: p.pixels.slice() }; },
    sprites: () => m.vicSprites(true).map(s => Object.freeze({ ...s })),
    vicLines: () => m.vicLines(true).map(u => (u ? Object.freeze({ ...u, gfx: u.gfx ? Object.freeze({ ...u.gfx }) : null }) : null)),
    vicWrites: () => m.vicWrites(true).map(w => Object.freeze({ ...w })),
    type(text: unknown) {
      const keys = [...String(text)].map(ch => (ch === '\r' || ch === '\n' ? 0x0d : ch.toUpperCase().charCodeAt(0) & 0xff)).slice(0, 10);
      // (as the CPU writes: the past has them)
      keys.forEach((k, i) => { m.poke(0x0277 + i, k); }); m.poke(0xc6, keys.length);
      return keys.length;
    },
    keys(list?: unknown) { m.setKeys(keysOf(list, 'keys')); },
    press(list: unknown, frames?: unknown) {
      const keys = keysOf(list, 'press'), n = frames == null ? 5 : count(frames, 'press: how many frames the keys are held, more than 0');
      m.setKeys(keys);
      try { return timed(n * FRAME_CYCLES); } finally { m.setKeys([]); }
    },
    joystick(port: unknown, what?: unknown) {
      const p = Number(port);
      if (p !== 1 && p !== 2) throw new RangeError(`joystick: the port is 1 or 2 (not ${String(port)})`);
      let bits = 0;
      if (typeof what === 'number') bits = what & 0x1f;
      else if (what && typeof what === 'object') { for (const k of Object.keys(JOY)) if ((what as Record<string, unknown>)[k]) bits |= JOY[k]; }
      else for (const k of String(what ?? '').toLowerCase().split(/[\s,+]+/).filter(Boolean)) { if (!(k in JOY)) throw new RangeError(`joystick: "${k}" is none of up, down, left, right, fire`); bits |= JOY[k]; }
      m.setJoy(p, bits);
    },
    insertDisk(bytes: unknown) {
      if (bytes != null && !(bytes instanceof Uint8Array)) throw new TypeError('insertDisk: a disk image\'s bytes are wanted (a Uint8Array), or null to take the disk out');
      if (!m.changeDisk((bytes as Uint8Array | null) ?? null)) throw new Error('insertDisk: the ROMs have no 1541 DOS ROM, so the C64 has no drive: it is with VICE (Settings → Toolchain)');
    },
    insertTape(bytes: unknown, at?: unknown) {
      if (bytes != null && !(bytes instanceof Uint8Array)) throw new TypeError('insertTape: a tape\'s bytes are wanted (a .tap, a Uint8Array), or null to take the tape out');
      return m.changeTape((bytes as Uint8Array | null) ?? null, at == null ? 0 : Math.max(0, Number(at) || 0));
    },
    loads: () => (m.media ? m.media.timeline(m.m.cycles).calls.map(k => Object.freeze({ ...k })) : []),
    freeze() { return m.freeze(); },
    toString: () => `the whole C64 ${m.end ? `ended (${m.end}) at` : 'at'} ${whereText()}: A $${h2(cpu.a)} X $${h2(cpu.x)} Y $${h2(cpu.y)} SP $${h2(cpu.s)} P $${h2(cpu.p)}, raster line ${vic.line} cycle ${vic.lineCycle}, ${m.seconds.toFixed(2)} s`,
  };
  Object.defineProperties(session, {
    pc: { enumerable: true, get: () => cpu.pc, set: (v: unknown) => { m.setReg('pc', cpuAddr(v)); } },
    a: reg('a'), x: reg('x'), y: reg('y'),
    // (bit 5 of the flags is always set)
    p: { enumerable: true, get: () => cpu.p, set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new RangeError(`P is 0 to 255 (not ${String(v)})`); m.setReg('p', n); } },
    sp: { enumerable: true, get: () => cpu.s, set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 0xff) throw new RangeError(`SP is 0 to 255 (not ${String(v)})`); m.setReg('s', n); } },
    flags: { enumerable: true, get: () => Object.freeze({ n: !!(cpu.p & 0x80), v: !!(cpu.p & 0x40), b: !!(cpu.p & 0x10), d: !!(cpu.p & 8), i: !!(cpu.p & 4), z: !!(cpu.p & 2), c: !!(cpu.p & 1) }) },
    cycles: { enumerable: true, get: () => m.cycles }, instructions: { enumerable: true, get: () => m.instructions }, seconds: { enumerable: true, get: () => m.seconds },
    raster: { enumerable: true, get: () => Object.freeze({ ...m.beam() }) },
    port: { enumerable: true, get: () => m.peek(1) },
    io: { enumerable: true, get: () => c64IoState(m.m) },
    ram: { enumerable: true, value: ram },
    typed: { enumerable: true, value: m.typed }, loadFailed: { enumerable: true, get: () => m.loadFailed },
    entry: { enumerable: true, value: entry },
    ended: { enumerable: true, get: () => m.end }, stopped: { enumerable: true, get: () => last },
    line: { enumerable: true, get: () => { const l = lineOf(here()); return l ? Object.freeze({ ...l }) : null; } },
    where: { enumerable: true, get: () => whereText() },
    place: { enumerable: true, get: placeOf },
    next: { enumerable: true, get: () => insAt(cpu.pc).text },
    machine: { enumerable: true, value: 'c64' },
    loopAt: { enumerable: true, get: () => { const l = asmLoopAt(peek, cpu.pc); return l ? Object.freeze({ from: l.from, at: l.at, end: l.end }) : null; } },
    stopOnWritten: { enumerable: true, get: () => stopWritten, set: (v: unknown) => { stopWritten = !!v; if (stopWritten) m.markWrites(); } },
    breakpoints: { enumerable: true, get: () => breaks.map(b => Object.freeze({ id: b.id, address: b.addr, file: b.file ?? null, line: b.line ?? null, once: b.once, hits: b.hits, conditional: !!(b.cond.fn || b.cond.cond), when: b.cond.text, every: b.cond.every })) },
    watches: { enumerable: true, get: () => watches.map(w => Object.freeze({ id: w.id, address: w.addr, length: w.length, hits: w.hits })) },
    stops: { enumerable: true, get: () => accesses.map(x => Object.freeze({ id: x.id, address: x.addr, length: x.length, on: accessName(x.bits), hits: x.hits })) },
    disk: { enumerable: true, get: () => !!m.diskIn },
    tape: { enumerable: true, get: () => { const t = m.tapeAt; return t ? Object.freeze({ ...t }) : null; } },
    canFreeze: { enumerable: true, get: () => m.canFreeze }, frozen: { enumerable: true, get: () => !!m.cart?.frozen },
    rewind: { enumerable: true, get: () => !!m.past },
    canBack: { enumerable: true, get: () => !!m.past?.canStepBack },
    canBackOut: { enumerable: true, get: () => { const n = m.calledAt; return !!m.past && n != null && n >= m.past.first && n < m.m.icount; } },
  });
  // the app's own breakpoints: the Assembler's for the project's own program, the re-assembler's with their conditions
  // and its stops on access
  if (q.breakpoints !== false) {
    if (asmBps && check && check === ctx.project()) for (const b of asmBps) { const a = asmAddrOf(check, b.file, b.line); if (a != null) addBreak({ addr: a, file: b.file, line: b.line }, {}, 'debug.c64'); }
    if (marks && reasm) {
      // (not the ones switched off in the list of breakpoints)
      const off = new Set(marks.off ?? []);
      for (const a of marks.breakpoints) { if (off.has(breakKey(a))) continue; const k = marks.conds[a]; try { addBreak({ addr: a }, { ...(k?.when ? { when: k.when } : {}), ...(k?.every ? { every: k.every } : {}) }, 'debug.c64'); } catch { addBreak({ addr: a }, {}, 'debug.c64'); } }
      // (a watchpoint that never stops is none here; one on a change, or with a condition, stops before the write)
      for (const s of marks.accessStops) if (s.on !== 'none' && !off.has(accessKey(s)) && s.start >= 0 && s.end <= 0x10000 && breaks.length + accesses.length < DEBUG_BREAKS) { accesses.push({ id: ++ids, addr: s.start, length: s.end - s.start, bits: s.on === 'access' ? 3 : s.on === 'read' ? 2 : 1, hits: 0 }); }
      remask();
    }
  }
  // snapshots: the whole machine kept (AsmC64.snapshot), and set back to: as a new run from it, or (replay) as the
  // app's debugger goes to one, within the run recorded when it still goes through it
  sessionSnapshots<C64Snapshot>(session, {
    info: () => snapshotInfo(m), where: () => whereText(),
    keep: before => m.snapshot(before),
    putBack: (s, o) => ({ how: m.restore(o.replay ? s : { ...s, mark: null }) }),
    stop, addr: cpuAddr,
  });
  machines.set(session, m.m);
  return session;
}
