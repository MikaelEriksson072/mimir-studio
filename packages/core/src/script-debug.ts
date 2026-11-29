/* =====================================================================
 * A debugger for a JavaScript script (spec 10.3), as `debug`: code started, stepped and run to breakpoints in the
 * script's own memory (as cpu.call runs it), with the lines of the source it was assembled from when it has them; and
 * the Assembler's own debugger asked for: its breakpoints set, its Debug started.
 *
 *   debug.start(where, { at, a, x, y, p, c, breakpoints, limit })   a session: `where` is an address or a name (code
 *       in the script's memory), a check (assembler.check(), assembler.assemble(text): its bytes are put in the
 *       script's memory and it starts where a run of it starts), or nothing in an Assembler project (the project's
 *       program, with the Assembler's breakpoints set)
 *   a session: pc, a, x, y, sp, p (all set too), flags, cycles, instructions, ended, stopped, line, where, next
 *     step(n), over(), out(), run(max), runTo(address) or runTo(file, line)   each gives why it stopped:
 *       { why: "step" | "breakpoint" | "watch" | "ended" | "limit", pc, line, … }
 *     breakAt(address) or breakAt(file, line), with { when, once }; watch(address, length); remove(id), clear();
 *     breakpoints, watches
 *     peek(address), get(address, length), poke(address, value or bytes), stack(), calls(), code(address, count),
 *     history(count)
 *   debug.assembler              true in an Assembler project: its debugger is there to ask
 *   debug.breakpoints, machine   the Assembler's breakpoints: { file, line }; where its Debug runs ("memory", "c64")
 *   debug.setBreakpoints(list), debug.addBreakpoint(file, line), debug.removeBreakpoint(file, line), debug.clearBreakpoints()
 *   debug.open({ go, machine })  start the Assembler's Debug when the run has ended well
 *
 * A session runs in the script's memory: what the code writes is there for the script to read, and goes into the
 * program as what a script writes does. The Assembler's breakpoints and its Debug are the app's: asked for, and done
 * when the run has ended well; safe mode only says so.
 * ===================================================================== */
import type { Addr } from './types';
import { Cpu, type Bus } from '@mimir/sindri';
import { asmAddrOf, asmLineAt, type AsmCheck } from './asm-project';
import { OPC } from './cpu/opcodes';
import { disassembleBytes } from './script';
import { h2, h4 } from './util/hex';

/** the Assembler's debugger as a script is given it (null: the project is not an Assembler project) */
export interface ScriptDebugData { breakpoints: { file: string; line: number }[]; machine: 'memory' | 'c64' }
/** what a script asked of the Assembler's debugger: its breakpoints (all of them, as they are to be) and its start */
export interface ScriptDebugRequest { breakpoints?: { file: string; line: number }[]; open?: { go: boolean; machine?: 'memory' | 'c64' } }

export function debugRequestText(r: ScriptDebugRequest): string[] {
  return [
    ...(r.breakpoints ? [r.breakpoints.length ? `breakpoints: ${r.breakpoints.slice(0, 8).map(b => `${b.file} line ${b.line}`).join(', ')}${r.breakpoints.length > 8 ? ` and ${r.breakpoints.length - 8} more` : ''}` : 'breakpoints: none'] : []),
    ...(r.open ? [`Debug started in the Assembler${r.open.machine === 'c64' ? ', in the whole C64' : r.open.machine === 'memory' ? ', in memory' : ''}${r.open.go ? ', run to the first breakpoint' : ', stopped at the program\'s first instruction'}`] : []),
  ];
}

/** the most breakpoints and watches a session has, and the instructions it remembers */
export const DEBUG_BREAKS = 256;
const HISTORY = 256;
const P_START = 0x24;

export interface DebugCtx {
  mem: Uint8Array;
  addr: (where: unknown) => number;
  /** the program's names by address (a disassembly's targets) */
  labels: () => ReadonlyMap<Addr, string>;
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
}

export function debugApi(data: ScriptDebugData | null, ctx: DebugCtx, asked: (r: ScriptDebugRequest | undefined) => void): Record<string, unknown> {
  const { mem } = ctx;
  /* ---- the Assembler's own debugger ---- */
  let bps = data ? data.breakpoints.map(b => ({ ...b })) : [];
  let changed = false, open: ScriptDebugRequest['open'];
  const need = (what: string) => { if (!data) throw new Error(`${what}: this is not an Assembler project: its debugger is the Assembler's. debug.start(address) steps code in the script's memory in any project`); };
  const tell = () => asked(changed || open ? { ...(changed ? { breakpoints: bps.map(b => ({ ...b })) } : {}), ...(open ? { open } : {}) } : undefined);
  const place = (file: unknown, line: unknown, what: string) => {
    const l = Number(line);
    if (typeof file !== 'string' || !file || !Number.isInteger(l) || l < 1) throw new TypeError(`${what}: a file of the project and a line are wanted ("main.asm", 12)`);
    return { file: file.replace(/\\/g, '/'), line: l };
  };
  const sortBps = () => { bps.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line)); };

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

    interface Break { id: number; addr: Addr; file?: string; line?: number; when?: (s: unknown) => unknown; once: boolean; hits: number }
    interface Watch { id: number; addr: Addr; length: number; hits: number }
    const breaks: Break[] = [], watches: Watch[] = [];
    const breakAt = new Uint8Array(0x10000), watched = new Uint8Array(0x10000);
    let ids = 0, wrote: { addr: Addr; value: number; old: number } | null = null;
    const bus: Bus = {
      read: a => mem[a], fetch: a => mem[a],
      write: (a, v) => { if (watched[a] && !wrote && mem[a] !== v) wrote = { addr: a, value: v, old: mem[a] }; mem[a] = v; },
    };
    const cpu = new Cpu(bus);
    cpu.a = (Number(q.a ?? 0)) & 0xff; cpu.x = (Number(q.x ?? 0)) & 0xff; cpu.y = (Number(q.y ?? 0)) & 0xff;
    cpu.p = q.p != null ? Number(q.p) & 0xff : P_START | (q.c ? 1 : 0);
    // started like SYS: the return address $ffff on the stack, so its RTS lands at $0000 with the stack empty
    cpu.s = 0xfd; mem[0x1ff] = 0xff; mem[0x1fe] = 0xff; cpu.pc = entry;
    let ended: 'rts' | 'brk' | 'jam' | null = null, instructions = 0, cycles = 0, last: Record<string, unknown> | null = null;
    const hist = new Uint16Array(HISTORY); let hn = 0;
    const frames: { from: Addr; to: Addr; s: number }[] = [];
    const ownLimit = q.limit == null ? null : Math.max(1, Number(q.limit) || 1);

    const lineOf = (a: Addr) => (c ? asmLineAt(c, a) : null);
    const label = (a: Addr) => c?.check.labels.get(a) ?? ctx.labels().get(a) ?? null;
    const whereText = (a: Addr) => { const l = lineOf(a), n = label(a); return `$${h4(a)}${n ? ` ${n}` : ''}${l ? ` (${l.file} line ${l.line})` : ''}`; };
    const names = (): ReadonlyMap<Addr, string> => { const m = new Map(ctx.labels()); if (c) for (const [a, n] of c.check.labels) m.set(a, n); return m; };
    const insText = (a: Addr) => disassembleBytes(mem.subarray(a, Math.min(0x10000, a + 3)), a, names())[0]?.text ?? '';

    /** one instruction; false when the code has ended */
    const one = (): boolean => {
      if (ended) return false;
      const pc = cpu.pc;
      hist[hn++ % HISTORY] = pc;
      if (ctx.traps[pc]) { ctx.trap(cpu); ctx.count(0); instructions++; while (frames.length && frames[frames.length - 1].s <= cpu.s) frames.pop(); if (cpu.s === 0xff && cpu.pc === 0) { ended = 'rts'; return false; } return true; }
      const s0 = cpu.s, cyc = cpu.step();
      cycles += cyc; instructions++; ctx.count(cyc);
      if (cpu.jammed) { ended = 'jam'; cpu.pc = pc; return false; }
      const op = cpu.lastOp;
      if (op === 0x00) { ended = 'brk'; return false; }
      if (op === 0x20) frames.push({ from: pc, to: cpu.pc, s: s0 });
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
    /** on until `done` holds after an instruction, a breakpoint or a watch stops it, it ends, or it has run `max` */
    const go = (done: (() => boolean) | null, max: number, why: string) => {
      if (ended) return stop('ended');
      const top = Math.max(1, Math.min(max, ownLimit ?? Infinity, ctx.limit()));
      for (let n = 0; n < top; n++) {
        wrote = null;
        if (!one()) return stop('ended');
        if (wrote) { const w = wrote as { addr: Addr; value: number; old: number }, hit = watches.find(x => w.addr >= x.addr && w.addr < x.addr + x.length); if (hit) hit.hits++; return stop('watch', { id: hit?.id ?? null, address: w.addr, value: w.value, old: w.old, by: hist[(hn - 1) % HISTORY] }); }
        if (done?.()) return stop(why);
        if (breakAt[cpu.pc]) {
          for (const b of breaks) {
            if (b.addr !== cpu.pc) continue;
            let ok = true;
            if (b.when) { try { ok = !!b.when(session); } catch (e) { throw new Error(`debug: the breakpoint's condition at $${h4(b.addr)} failed: ${e instanceof Error ? e.message : String(e)}`); } }
            if (!ok) continue;
            b.hits++;
            if (b.once) drop(b.id);
            return stop('breakpoint', { id: b.id, hits: b.hits });
          }
        }
      }
      return stop('limit', { instructions: top });
    };
    const drop = (id: number): boolean => {
      const bi = breaks.findIndex(b => b.id === id);
      if (bi >= 0) { const [b] = breaks.splice(bi, 1); if (!breaks.some(x => x.addr === b.addr)) breakAt[b.addr] = 0; return true; }
      const wi = watches.findIndex(w => w.id === id);
      if (wi >= 0) { watches.splice(wi, 1); watched.fill(0); for (const w of watches) watched.fill(1, w.addr, w.addr + w.length); return true; }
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
    const addBreak = (t: { addr: Addr; file?: string; line?: number }, o: Record<string, unknown>, what: string) => {
      if (breaks.length + watches.length >= DEBUG_BREAKS) throw new RangeError(`${what}: a session has ${DEBUG_BREAKS} breakpoints and watches at most`);
      if (o.when != null && typeof o.when !== 'function') throw new TypeError(`${what}: when is a function of the session: s => s.a === 0`);
      const b: Break = { id: ++ids, addr: t.addr, ...(t.file ? { file: t.file, line: t.line } : {}), ...(o.when ? { when: o.when as Break['when'] } : {}), once: !!o.once, hits: 0 };
      breaks.push(b); breakAt[b.addr] = 1;
      return b.id;
    };
    const optsOf = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const reg = (name: 'a' | 'x' | 'y' | 'p', max = 0xff) => ({ enumerable: true, get: () => cpu[name], set: (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > max) throw new RangeError(`${name.toUpperCase()} is 0 to ${max} (not ${String(v)})`); cpu[name] = n; } });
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
      run(max?: unknown) { const k = max == null ? Infinity : Number(max); if (!(k >= 1)) throw new RangeError(`run: the most instructions to run, 1 or more (not ${String(max)})`); return go(null, k, 'step'); },
      runTo(a: unknown, b?: unknown) { const t = target(a, b, 'runTo'); return go(() => cpu.pc === t.addr, Infinity, 'reached'); },
      breakAt(a: unknown, b?: unknown, o?: unknown) { const line = typeof a === 'string' && typeof b === 'number'; return addBreak(target(a, line ? b : undefined, 'breakAt'), optsOf(line ? o : b), 'breakAt'); },
      watch(a: unknown, length?: unknown) {
        const s = at(a), n = length == null ? 1 : Number(length);
        if (!Number.isInteger(n) || n < 1 || s + n > 0x10000) throw new RangeError(`watch: ${String(length)} bytes from $${h4(s)} are not in memory`);
        if (breaks.length + watches.length >= DEBUG_BREAKS) throw new RangeError(`watch: a session has ${DEBUG_BREAKS} breakpoints and watches at most`);
        const w: Watch = { id: ++ids, addr: s, length: n, hits: 0 };
        watches.push(w); watched.fill(1, s, s + n);
        return w.id;
      },
      remove(which: unknown) {
        if (typeof which === 'number' && drop(which)) return true;
        // (an address or a name: every breakpoint there)
        let a: Addr; try { a = at(which); } catch { return false; }
        const gone = breaks.filter(b => b.addr === a).map(b => b.id);
        gone.forEach(drop);
        return gone.length > 0;
      },
      clear() { breaks.length = 0; watches.length = 0; breakAt.fill(0); watched.fill(0); },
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
      breakpoints: { enumerable: true, get: () => breaks.map(b => Object.freeze({ id: b.id, address: b.addr, file: b.file ?? null, line: b.line ?? null, once: b.once, hits: b.hits, conditional: !!b.when })) },
      watches: { enumerable: true, get: () => watches.map(w => Object.freeze({ id: w.id, address: w.addr, length: w.length, hits: w.hits })) },
    });
    // the Assembler's breakpoints, for the project's own program
    if (c && data && q.breakpoints !== false && c === ctx.project()) for (const b of bps) { const a = asmAddrOf(c, b.file, b.line); if (a != null) addBreak({ addr: a, file: b.file, line: b.line }, {}, 'debug.start'); }
    ctx.regs({ a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc });
    return session;
  };

  const api = {
    assembler: !!data,
    start: (where?: unknown, opts?: unknown) => (where != null && typeof where === 'object' && !ctx.checkOf(where) && opts === undefined ? start(undefined, where) : start(where, opts)),
    setBreakpoints(list: unknown) {
      need('debug.setBreakpoints');
      if (!Array.isArray(list)) throw new TypeError('debug.setBreakpoints: a list of { file, line } is wanted');
      const next = list.map(b => place((b as { file: unknown }).file, (b as { line: unknown }).line, 'debug.setBreakpoints'));
      bps = next.filter((b, i) => next.findIndex(x => x.file === b.file && x.line === b.line) === i); sortBps(); changed = true; tell();
    },
    addBreakpoint(file: unknown, line: unknown) { need('debug.addBreakpoint'); const b = place(file, line, 'debug.addBreakpoint'); if (!bps.some(x => x.file === b.file && x.line === b.line)) { bps.push(b); sortBps(); changed = true; tell(); } },
    removeBreakpoint(file: unknown, line: unknown) { need('debug.removeBreakpoint'); const b = place(file, line, 'debug.removeBreakpoint'), n = bps.length; bps = bps.filter(x => !(x.file === b.file && x.line === b.line)); if (bps.length !== n) { changed = true; tell(); } return bps.length !== n; },
    clearBreakpoints(file?: unknown) { need('debug.clearBreakpoints'); const n = bps.length; bps = file == null ? [] : bps.filter(x => x.file !== String(file).replace(/\\/g, '/')); if (bps.length !== n) { changed = true; tell(); } return n - bps.length; },
    open(o?: unknown) {
      need('debug.open');
      const q = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      const m = q.machine == null ? undefined : String(q.machine).toLowerCase();
      if (m != null && m !== 'memory' && m !== 'c64') throw new TypeError(`debug.open: the machine is "memory" (Mimir's 6510) or "c64" (the whole C64), not "${String(q.machine)}"`);
      open = { go: !!q.go, ...(m ? { machine: m as 'memory' | 'c64' } : {}) }; tell();
    },
  };
  Object.defineProperties(api, {
    breakpoints: { enumerable: true, get: () => bps.map(b => Object.freeze({ ...b })) },
    machine: { enumerable: true, get: () => data?.machine ?? null },
  });
  return api;
}
