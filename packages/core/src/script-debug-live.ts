/* =====================================================================
 * The app's debugger for a JavaScript script (spec 10.3), as `debug.live`: the re-assembler's Debug (13.2c) or the
 * Assembler's (10.7) as it stood when the script started, and what the script asks it to do.
 *
 *   debug.live.on, running       it is debugging; its run goes on (what is read is as of that moment)
 *   project, machine             whose it is ("reassembler", "assembler") and what it runs in ("memory", "c64")
 *   pc, a, x, y, sp, p, flags    the registers; cycles, instructions, seconds (the C64's time; null in memory only)
 *   where, place, line, next     where the run is: in words; { kind: "listing" | "copy" | "live" | "rom", address,
 *                                at }; the line of the source (the Assembler); the instruction that runs next
 *   raster, port, io             the whole C64: { line, cycle, compare, irq }, $01, and the chips ({ vic, sid, colour,
 *                                cia1, cia2 }: their registers with no read's side effect)
 *   mem, peek(a), get(a, n), word(a)   the machine's memory as the CPU sees it (a copy)
 *   stack(), calls()             the stack, and the calls the run is in: { from, to, returnsTo, by, name }
 *   code(address, count)         the memory disassembled
 *   trace(count)                 the last instructions that ran, with their registers
 *   profile()                    where the time went (script-debug-tools.ts)
 *   rasterTime()                 the whole C64: the interrupts' routines on the raster, a frame's share, warnings
 *   findings()                   the re-assembler: what ran that the listing does not have as code
 *   coverage(), ran(address)     what ran
 *   screen()                     the whole C64's text screen, its 25 lines
 *   picture()                    the whole C64's screen as the debugger's C64 screen shows it: { width, height, pixels,
 *                                x, y } (384 × 272, a C64 colour a pixel; running, the last frame drawn whole), for
 *                                pictures.save and the rest (script-pictures.ts); null in memory only
 *   loads(), tape, typed, has    the KERNAL's loads, the datasette, what was typed to start, what the C64 was given
 *   hits                         how many times each breakpoint was reached: { address, hits }
 *   canFreeze, frozen            a cartridge's freeze button
 *   canBack, canBackOut          a step back can be taken, and one out of the routine the PC is in (the whole C64 of
 *                                the re-assembler's Debug or the Assembler's, with its past kept: spec 10.7)
 *
 * What it is asked to do is done when the run has ended well, in order (after debug.open(), when that is asked too):
 *   step(n), over(), out(), loop(), continue(), pause(), stop()
 *   back(n), backOver(), backOut()   steps back in the run: the whole C64 as it was (Back, Back over, Back out)
 *   runTo(address) or runTo(file, line), runToRaster(line)
 *   set(register, value), poke(address, value or bytes), freeze(), resetProfile()
 *   takeSnapshot(name), restoreSnapshot(which), renameSnapshot(which, name), removeSnapshot(which),
 *   clearSnapshots()             the debugger's snapshots (spec 10.7; script-debug-snap.ts): the whole C64 kept as it
 *                                stands, and set back to one (a snapshot of `snapshots`, a name, or nothing: the
 *                                one taken last). Taken of and gone to in a run that goes on too: they wait only for
 *                                a run that what was asked before them started. A name a snapshot has already: that
 *                                one is let go, so a script run again keeps one
 *   commands                     what is asked so far, in words
 *
 *   snapshots, snapshot(which)   the snapshots the debugger has, in the order taken, as they stood when the script
 *                                started: there after Stop too (the re-assembler's), each read as a session's
 * ===================================================================== */
import type { Addr } from './types';
import { AsmC64 } from './asm-c64';
import { asmMachineMemory } from './asm-project';
import type { RasterSummary } from './asm-raster';
import type { MediaCall } from './c64/media-log';
import type { RasterBeam } from './c64/vicscreen';
import { shotCharsAt } from './c64/screen-shot';
import { OPC } from './cpu/opcodes';
import type { RunFinding } from './reasm-debug';
import type { TraceEntry } from './run-trace';
import { disassembleBytes, type ScriptMachine, type StackEntry } from './script';
import { snapshotIdOf, snapshotName, snapshotView, type ScriptDebugSnap } from './script-debug-snap';
import { coverRanges, traceRows, type ScriptProfile } from './script-debug-tools';
import { c64IoState, c64ScreenLines, type ScriptC64Io } from './script-sindri';
import { h2, h4 } from './util/hex';

/** where a debugger's run is: the listing's instruction, a copy of one, memory the listing does not have, a ROM */
export interface ScriptDebugPlace { kind: 'listing' | 'copy' | 'live' | 'rom'; address: Addr; at: Addr }

/** The app's debugger as it stands, for a script (structured data: it goes to the script's worker). */
export interface ScriptDebugLive {
  in: 'assembler' | 'reassembler'; machine: 'memory' | 'c64'; running: boolean;
  ended: string | null;
  regs: { pc: number; a: number; x: number; y: number; s: number; p: number };
  cycles: number; instructions: number; seconds: number | null;
  place: ScriptDebugPlace | null; line: { file: string; line: number } | null; where: string;
  mem: Uint8Array;
  stack: StackEntry[];
  beam: RasterBeam | null; port: number | null; io: ScriptC64Io | null;
  trace: TraceEntry[];
  cover: { start: Addr; end: Addr }[];
  profile: ScriptProfile | null;
  raster: RasterSummary | null;
  findings: RunFinding[];
  screen: string[] | null;
  /** the whole C64's picture as its screen shows it (running: the last frame drawn whole) */
  picture: { width: number; height: number; pixels: Uint8Array } | null;
  typed: string | null; has: string[];
  canFreeze: boolean; frozen: boolean;
  tape: { pos: number; length: number; motor: boolean } | null;
  loads: MediaCall[];
  hits: [Addr, number][];
  /** a step back can be taken, and one out of the routine the PC is in (the whole C64 with its past kept) */
  canBack: boolean; canBackOut: boolean;
}

/** What a script asks of a debugger that is on, each done when the one before it has stopped. */
export type ScriptDebugCommand =
  | { do: 'step'; n: number } | { do: 'over' } | { do: 'out' } | { do: 'loop' } | { do: 'continue' } | { do: 'pause' } | { do: 'stop' }
  | { do: 'back'; n: number } | { do: 'backOver' } | { do: 'backOut' }
  | { do: 'runTo'; at: Addr } | { do: 'runToLine'; file: string; line: number } | { do: 'runToRaster'; line: number }
  | { do: 'set'; reg: 'pc' | 'a' | 'x' | 'y' | 's' | 'p'; value: number } | { do: 'poke'; at: Addr; bytes: number[] }
  | { do: 'freeze' } | { do: 'resetProfile' }
  /** the debugger's snapshots: one taken (named so), the C64 set back to one, one named anew, one or all let go. Which
   *  one: the app's number of it (`id`: one the script was given), else the one taken last with the name, else the
   *  one taken last */
  | { do: 'snapshot'; name?: string } | { do: 'toSnapshot'; id?: number; name?: string }
  | { do: 'nameSnapshot'; id?: number; name: string; to: string } | { do: 'dropSnapshot'; id?: number; name: string } | { do: 'clearSnapshots' };

/** the commands that are about the snapshots: done in a run that goes on too, some with the debugger off */
export const isSnapshotCommand = (c: ScriptDebugCommand): boolean => c.do === 'snapshot' || c.do === 'toSnapshot' || c.do === 'nameSnapshot' || c.do === 'dropSnapshot' || c.do === 'clearSnapshots';

export function debugCommandText(c: ScriptDebugCommand): string {
  switch (c.do) {
    case 'step': return c.n === 1 ? 'step' : `step ${c.n} instructions`;
    case 'over': return 'step over';
    case 'out': return 'step out';
    case 'loop': return 'run the loop to its end';
    case 'back': return c.n === 1 ? 'step back' : `step back ${c.n} instructions`;
    case 'backOver': return 'step back over';
    case 'backOut': return 'step back out';
    case 'continue': return 'continue';
    case 'pause': return 'pause';
    case 'stop': return 'stop debugging';
    case 'runTo': return `run to $${h4(c.at)}`;
    case 'runToLine': return `run to ${c.file} line ${c.line}`;
    case 'runToRaster': return `run to raster line ${c.line}`;
    case 'set': return `${c.reg === 's' ? 'SP' : c.reg.toUpperCase()} = $${c.reg === 'pc' ? h4(c.value) : h2(c.value)}`;
    case 'poke': return `$${h4(c.at)} = ${c.bytes.slice(0, 4).map(b => `$${h2(b)}`).join(' ')}${c.bytes.length > 4 ? ` … (${c.bytes.length} bytes)` : ''}`;
    case 'freeze': return 'press the freeze button';
    case 'resetProfile': return 'count the profile anew';
    case 'snapshot': return c.name ? `take the snapshot "${c.name}"` : 'take a snapshot';
    case 'toSnapshot': return c.name ? `set the C64 back to the snapshot "${c.name}"` : 'set the C64 back to the snapshot taken last';
    case 'nameSnapshot': return `name the snapshot "${c.name}" "${c.to}"`;
    case 'dropSnapshot': return `let the snapshot "${c.name}" go`;
    case 'clearSnapshots': return 'let every snapshot go';
  }
}

/**
 * A debugger's machine as it stands, for a script: what the machine itself knows. The debugger that has it says the
 * rest (`o`): whose it is, whether it runs, where the run is shown, the profile as its panel has it, the findings.
 */
export function debugLiveData(m: ScriptMachine | AsmC64, o: Pick<ScriptDebugLive, 'in' | 'running' | 'place' | 'line' | 'where'> & Partial<Pick<ScriptDebugLive, 'profile' | 'findings' | 'has' | 'hits'>> & { name?: (a: Addr) => string | null }): ScriptDebugLive {
  const whole = m instanceof AsmC64 ? m : null, cpu = m.cpu;
  return {
    in: o.in, machine: whole ? 'c64' : 'memory', running: o.running, ended: m.end ?? null,
    regs: { pc: cpu.pc, a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p },
    cycles: m.cycles, instructions: m.instructions, seconds: whole ? whole.seconds : null,
    place: o.place, line: o.line, where: o.where,
    mem: whole ? whole.memory() : asmMachineMemory(m as ScriptMachine),
    stack: m.stack(),
    beam: whole ? whole.beam() : null, port: whole ? whole.peek(1) : null, io: whole ? c64IoState(whole.m) : null,
    trace: m.trace ? m.trace.last() : [],
    cover: m.cover ? coverRanges(m.cover) : [],
    profile: o.profile ?? null,
    raster: whole ? whole.rasterTime(o.name) : null,
    findings: o.findings ?? [],
    screen: whole ? c64ScreenLines(whole.m) : null,
    picture: whole ? (p => ({ width: p.width, height: p.height, pixels: p.pixels.slice() }))(whole.picture(!o.running)) : null,
    typed: whole ? whole.typed : null, has: o.has ?? [],
    canFreeze: !!whole?.canFreeze, frozen: !!whole?.cart?.frozen,
    tape: whole ? whole.tapeAt : null,
    loads: whole?.media ? whole.media.timeline(whole.m.cycles).calls.map(c => ({ ...c })) : [],
    hits: o.hits ?? [],
    canBack: !!whole?.canStepBack, canBackOut: !!whole?.canOutBack,
  };
}

export interface LiveCtx {
  addr: (where: unknown) => number;
  labels: () => ReadonlyMap<Addr, string>;
  kind: 'assembler' | 'reassembler' | null;
  place: (file: unknown, line: unknown) => { file: string; line: number };
  /** the debugger's snapshots, in the order taken */
  snapshots?: readonly ScriptDebugSnap[];
}

const REGS: Readonly<Record<string, 'pc' | 'a' | 'x' | 'y' | 's' | 'p'>> = { pc: 'pc', a: 'a', x: 'x', y: 'y', s: 's', sp: 's', p: 'p' };

/** `debug.live`: the state (`d`; null: the app's debugger is not on) and the commands, each given to `push`. */
export function liveApi(d: ScriptDebugLive | null, ctx: LiveCtx, push: (c: ScriptDebugCommand) => void, said: () => string[]): Record<string, unknown> {
  const need = (what: string): ScriptDebugLive => { if (!d) throw new Error(`debug.live.${what}: the app's debugger was not on when the script started (debug.live.on says so; debug.open() starts it)`); return d; };
  const at = (v: unknown): Addr => ctx.addr(v);
  const names = () => ctx.labels();
  const byte = (v: unknown, what: string): number => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 255) throw new RangeError(`debug.live.${what}: a byte is 0 to 255 (not ${String(v)})`); return n; };
  // (its snapshots are there with the debugger off too: the re-assembler's outlive Stop)
  const snaps = (ctx.snapshots ?? []).map(s => snapshotView(s, { name: s.name, where: s.where, id: s.id, time: s.time, earlier: s.earlier }, at));
  /** which snapshot a command is about: one the script was given (the app's number of it, with its name), or a name:
   *  one taken before, or one the same run asks to be taken */
  const snapRef = (which: unknown, what: string): { id?: number; name: string } => {
    if (typeof which === 'string') { const name = snapshotName(which); if (name) return { name }; }
    const id = snapshotIdOf(which);
    if (id == null) throw new TypeError(`debug.live.${what}: which snapshot is wanted: one of debug.live.snapshots, or a snapshot's name`);
    return { id, name: String((which as { name: unknown }).name) };
  };
  const api: Record<string, unknown> = {
    peek: (a: unknown) => need('peek').mem[at(a)],
    get(a: unknown, length?: unknown) { const m = need('get').mem, s = at(a), n = length == null ? 1 : Number(length); if (!Number.isInteger(n) || n < 0 || s + n > 0x10000) throw new RangeError(`debug.live.get: ${String(length)} bytes from $${h4(s)} are not in memory`); return m.slice(s, s + n); },
    word(a: unknown) { const m = need('word').mem, s = at(a); return m[s] | (m[(s + 1) & 0xffff] << 8); },
    stack: () => (d ? d.stack.map(e => Object.freeze({ addr: e.addr, value: e.value, ...(e.ret ? { returnsTo: e.ret.to, by: e.ret.by } : {}) })) : []),
    // (as a session's: the JSR that made the call and where it went, read from the memory as it stands)
    calls: () => (d ? d.stack.filter(e => e.ret && e.ret.by !== 'start').map(e => {
      const to = e.ret!.to, jsr = e.ret!.by !== 'interrupt', from = jsr ? (to - 3) & 0xffff : null, m = d.mem;
      const dest = from != null && m[from] === 0x20 ? m[(from + 1) & 0xffff] | (m[(from + 2) & 0xffff] << 8) : null;
      return Object.freeze({ from, to: dest, returnsTo: to, by: jsr ? 'jsr' : 'interrupt', name: dest != null ? names().get(dest) ?? null : null });
    }) : []),
    code(a?: unknown, count?: unknown) {
      const m = need('code').mem;
      let p = a == null ? d!.regs.pc : at(a);
      const n = count == null ? 1 : Math.max(1, Math.min(1000, Number(count) || 1)), out: string[] = [], nm = names();
      for (let i = 0; i < n && p < 0x10000; i++) {
        const len = OPC[m[p]].len, ins = disassembleBytes(m.subarray(p, Math.min(0x10000, p + len)), p, nm)[0];
        out.push(`$${h4(p)}  ${Array.from(m.subarray(p, p + ins.n), h2).join(' ').padEnd(8)}  ${ins.text}`);
        p += ins.n;
      }
      return out;
    },
    trace(count?: unknown) { if (!d) return []; const n = count == null ? 16 : Math.max(1, Number(count) || 16); return traceRows(d.trace.slice(-n), names()); },
    profile: () => d?.profile ?? null,
    rasterTime: () => d?.raster ?? null,
    findings: () => (d ? d.findings.map(f => Object.freeze({ ...f })) : []),
    coverage: () => (d ? d.cover.map(r => Object.freeze({ ...r })) : []),
    ran(a: unknown) { const x = at(a); return !!d && d.cover.some(r => x >= r.start && x < r.end); },
    screen: () => (d?.screen ? [...d.screen] : null),
    picture: () => (d?.picture ? { width: d.picture.width, height: d.picture.height, pixels: d.picture.pixels.slice(), ...shotCharsAt(d.picture.width, d.picture.height) } : null),
    loads: () => (d ? d.loads.map(c => Object.freeze({ ...c })) : []),
    /* ---- what it is asked to do ---- */
    step(n?: unknown) { const k = n == null ? 1 : Number(n); if (!Number.isInteger(k) || k < 1 || k > 100_000) throw new RangeError(`debug.live.step: how many instructions, 1 to 100000 (not ${String(n)})`); push({ do: 'step', n: k }); },
    over() { push({ do: 'over' }); }, out() { push({ do: 'out' }); }, loop() { push({ do: 'loop' }); },
    back(n?: unknown) { const k = n == null ? 1 : Number(n); if (!Number.isInteger(k) || k < 1 || k > 100_000_000) throw new RangeError(`debug.live.back: how many instructions, 1 to 100000000 (not ${String(n)})`); push({ do: 'back', n: k }); },
    backOver() { push({ do: 'backOver' }); }, backOut() { push({ do: 'backOut' }); },
    continue() { push({ do: 'continue' }); }, pause() { push({ do: 'pause' }); }, stop() { push({ do: 'stop' }); },
    runTo(a: unknown, line?: unknown) {
      if (typeof a === 'string' && typeof line === 'number') {
        if (ctx.kind !== 'assembler') throw new Error('debug.live.runTo: a file and a line are the Assembler\'s: this project\'s debugger runs to an address (or a name)');
        push({ do: 'runToLine', ...ctx.place(a, line) });
      } else push({ do: 'runTo', at: typeof a === 'number' && Number.isInteger(a) && a > 0xffff && a < 0x1000_0000 ? a : at(a) });
    },
    runToRaster(line: unknown) { const l = Number(line); if (!Number.isInteger(l) || l < 0 || l > 311) throw new RangeError(`debug.live.runToRaster: a raster line is 0 to 311 (not ${String(line)})`); push({ do: 'runToRaster', line: l }); },
    set(reg: unknown, value: unknown) {
      const r = REGS[String(reg).toLowerCase()];
      if (!r) throw new TypeError(`debug.live.set: the registers are pc, a, x, y, sp and p (not "${String(reg)}")`);
      const v = r === 'pc' ? at(value) : byte(value, 'set');
      push({ do: 'set', reg: r, value: v });
    },
    poke(a: unknown, v: unknown) {
      const s = at(a), b = v instanceof Uint8Array || Array.isArray(v) ? Array.from(v as ArrayLike<number>) : [v as number];
      if (!b.length || b.length > 0x10000 || s + b.length > 0x10000) throw new RangeError(`debug.live.poke: ${b.length} bytes from $${h4(s)} are not in memory`);
      push({ do: 'poke', at: s, bytes: b.map(x => byte(x, 'poke')) });
    },
    freeze() { push({ do: 'freeze' }); },
    resetProfile() { push({ do: 'resetProfile' }); },
    /* ---- its snapshots ---- */
    snapshot: (which?: unknown) => (which == null ? snaps[snaps.length - 1] : typeof which === 'string' ? [...snaps].reverse().find(s => s.name === snapshotName(which)) : snaps.find(s => s === which)) ?? null,
    takeSnapshot(name?: unknown) {
      if (name != null && typeof name !== 'string') throw new TypeError(`debug.live.takeSnapshot: a snapshot's name is a text (not ${String(name)})`);
      const n = snapshotName(name);
      push({ do: 'snapshot', ...(n ? { name: n } : {}) });
    },
    restoreSnapshot(which?: unknown) { push({ do: 'toSnapshot', ...(which == null ? {} : snapRef(which, 'restoreSnapshot')) }); },
    renameSnapshot(which: unknown, name: unknown) {
      const to = typeof name === 'string' ? snapshotName(name) : '';
      if (!to) throw new TypeError('debug.live.renameSnapshot: the new name is wanted, a text: renameSnapshot(which, "before the boss")');
      push({ do: 'nameSnapshot', ...snapRef(which, 'renameSnapshot'), to });
    },
    removeSnapshot(which: unknown) { push({ do: 'dropSnapshot', ...snapRef(which, 'removeSnapshot') }); },
    clearSnapshots() { push({ do: 'clearSnapshots' }); },
    toString: () => (d ? `${d.in === 'assembler' ? 'the Assembler\'s' : 'the re-assembler\'s'} debugger, ${d.machine === 'c64' ? 'the whole C64' : 'memory only'}, ${d.running ? 'running' : 'stopped'} at ${d.where}` : 'the app\'s debugger is not on'),
  };
  const get = (name: string, f: () => unknown) => Object.defineProperty(api, name, { enumerable: true, get: f });
  get('on', () => !!d); get('running', () => !!d?.running);
  get('project', () => d?.in ?? ctx.kind); get('machine', () => d?.machine ?? null);
  get('pc', () => d?.regs.pc ?? null); get('a', () => d?.regs.a ?? null); get('x', () => d?.regs.x ?? null); get('y', () => d?.regs.y ?? null);
  get('sp', () => d?.regs.s ?? null); get('p', () => d?.regs.p ?? null);
  get('flags', () => { if (!d) return null; const p = d.regs.p; return Object.freeze({ n: !!(p & 0x80), v: !!(p & 0x40), b: !!(p & 0x10), d: !!(p & 8), i: !!(p & 4), z: !!(p & 2), c: !!(p & 1) }); });
  get('cycles', () => d?.cycles ?? null); get('instructions', () => d?.instructions ?? null); get('seconds', () => d?.seconds ?? null);
  get('ended', () => d?.ended ?? null);
  get('where', () => d?.where ?? null); get('place', () => (d?.place ? Object.freeze({ ...d.place }) : null)); get('line', () => (d?.line ? Object.freeze({ ...d.line }) : null));
  get('next', () => (d ? disassembleBytes(d.mem.subarray(d.regs.pc, Math.min(0x10000, d.regs.pc + 3)), d.regs.pc, names())[0]?.text ?? '' : null));
  get('raster', () => (d?.beam ? Object.freeze({ ...d.beam }) : null)); get('port', () => d?.port ?? null);
  get('mem', () => d?.mem ?? null); get('io', () => d?.io ?? null);
  get('typed', () => d?.typed ?? null); get('has', () => (d ? [...d.has] : []));
  get('tape', () => (d?.tape ? Object.freeze({ ...d.tape }) : null));
  get('canFreeze', () => !!d?.canFreeze); get('frozen', () => !!d?.frozen);
  get('canBack', () => !!d?.canBack); get('canBackOut', () => !!d?.canBackOut);
  get('hits', () => (d ? d.hits.map(([address, hits]) => Object.freeze({ address, hits })) : []));
  get('commands', () => said());
  get('snapshots', () => [...snaps]);
  return api;
}
