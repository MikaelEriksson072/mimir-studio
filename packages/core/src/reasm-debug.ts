/* =====================================================================
 * The re-assembler's debugger (spec 13.2c): the program a project has, run in Mimir an instruction at a time, as the
 * Assembler's Debug runs a program written there (spec 10.7). The program is the project's files as they are (the
 * patches that are on are in their bytes), each where it loads; it runs in Mimir's 6510 with the program's memory only
 * (reasmMachine: no ROMs or I/O, the KERNAL's printing routines done on the C64 screen), or in the whole C64
 * (reasmC64: Sindri's C64 with VICE's ROMs, the VIC, the CIAs and their interrupts, a disk in drive 8).
 *
 * Where it starts (reasmDebugProgram), the first that holds:
 *  - `from`, an address asked for (Debug from here): SYS and it, typed at READY;
 *  - a VICE snapshot's (.vsf) own PC: the whole C64 goes on from the snapshot's machine (its registers, $01, VIC and
 *    CIAs as they were saved), nothing is typed;
 *  - the project's program start (Project.entryPoint, set by hand or by Unpack), with the $01 and the I/O kept with it;
 *  - the SYS of a BASIC line at $0801: RUN typed at READY, stopped where the SYS goes;
 *  - the start the analysis found, else the first file's first byte: SYS and it.
 * A BASIC program with no SYS has no 6510 code to start in, and a cartridge's banks are not run here.
 * ===================================================================== */
import { vsfMachine, type MachineState, type Roms, type StartIo } from '@mimir/sindri';
import type { AccessStop, Addr, AnalysisResult, BlockKind, Cartridge, FileInput } from './types';
import { findBlock } from './analyze/classify';
import { maskRanges, SCRIPT_LIMIT, ScriptMachine, type ScriptCheck, type StackEntry } from './script';
import { SCREEN_C64, type ScreenSize } from './script-screen';
import { AsmC64, type AsmC64Program } from './asm-c64';
import { OPC } from './cpu/opcodes';
import { RunTrace } from './run-trace';
import { asmProfile, Profile, type ProfileSummary } from './asm-profile';
import { h4 } from './util/hex';

/** how a debugged program starts: RUN typed at READY (its BASIC line's SYS), SYS and its start typed, or a snapshot's
 *  machine gone on with */
export type ReasmStart = 'run' | 'sys' | 'snapshot';

/** The re-assembler's program as a debugger's run takes it. */
export interface ReasmDebugProgram extends AsmC64Program {
  ok: true;
  entry: Addr;
  start: ReasmStart;
  /** the files, each where it loads (later over earlier) */
  files: { load: Addr; bytes: Uint8Array }[];
  /** $01 and the I/O the program starts in at `entry` (the project's, kept with its program start); null: READY's */
  port: number | null;
  io: StartIo | null;
  /** the snapshot's machine to go on from (its PC is `entry`); null: the program starts from READY */
  resume: MachineState | null;
}

/** what of a project says where its program starts */
export interface ReasmDebugProject { entryPoint?: Addr | null; entryPort?: number | null; entryIo?: StartIo | null; cart?: Cartridge | null }

/**
 * The program of an analysed project for a debugger's run, started as said at the top (`from`: at this address
 * instead); `labels`: its names by address, for the debugger's panel. `problem`: why it cannot be debugged, in a
 * sentence.
 */
export function reasmDebugProgram(A: Pick<AnalysisResult, 'insLen' | 'basics' | 'entry'> & { files: readonly FileInput[] }, project: ReasmDebugProject,
  o: { from?: Addr | null; labels?: ReadonlyMap<Addr, string> } = {}): ReasmDebugProgram | { problem: string } {
  if (project.cart || A.files.some(f => f.chip != null)) return { problem: 'A cartridge\'s banks are not debugged in Mimir: Build & Run (F5) starts the cartridge in VICE, Shift+F5 in a debugger' };
  if (!A.files.length) return { problem: 'There is no program to debug: open a PRG or a snapshot first' };
  const mem = new Uint8Array(0x10000), written = new Uint8Array(0x10000);
  const files = A.files.map(f => ({ load: f.load, bytes: f.bytes }));
  for (const f of files) {
    const n = Math.max(0, Math.min(f.bytes.length, 0x10000 - f.load));
    mem.set(f.bytes.subarray(0, n), f.load); written.fill(1, f.load, f.load + n);
  }
  const ours = (a: Addr | null | undefined): a is Addr => a != null && a >= 0 && a < 0x10000 && !!written[a];
  const vsf = A.files.find(f => f.vsf)?.vsf ?? null;
  let resume: MachineState | null = null;
  if (vsf) {
    try { resume = vsfMachine(vsf); } catch (e) { return { problem: `The snapshot cannot be gone on from: ${e instanceof Error ? e.message : String(e)}` }; }
  }
  let entry: Addr | null = null, start: ReasmStart = 'sys', port: number | null = null, io: StartIo | null = null;
  const basic = A.basics.find(b => b.start === 0x0801 && ours(b.sys));
  if (o.from != null) {
    if (!ours(o.from)) return { problem: `$${h4(o.from & 0xffff)} is not in the program's bytes: a run starts at one of its instructions` };
    entry = o.from;
    if (resume) { resume = { ...resume, cpu: { ...resume.cpu, pc: entry } }; start = 'snapshot'; }
  } else if (resume) { entry = resume.cpu.pc & 0xffff; start = 'snapshot'; }
  else if (ours(project.entryPoint)) { entry = project.entryPoint; port = project.entryPort ?? null; io = project.entryIo ?? null; }
  else if (basic) { entry = basic.sys!; start = 'run'; }
  else if (A.basics.some(b => b.start === A.files[0].load)) return { problem: 'The program is BASIC with no SYS into its machine code: there is no 6510 code to start in (put the cursor on an instruction and use Debug from here)' };
  else if (ours(A.entry)) entry = A.entry;
  else if (ours(A.files[0].load)) entry = A.files[0].load;
  if (entry == null) return { problem: 'The program has no bytes to run' };
  // where its instructions start, as the listing has them (the analysis's code)
  const ops = new Uint8Array(0x10000);
  for (let a = 0; a < 0x10000; a++) if (written[a] && A.insLen[a]) ops[a] = 1;
  const code = maskRanges(written), bytes = code.reduce((n, r) => n + r.end - r.start, 0);
  const labels = new Map<Addr, string>();
  for (const [a, n] of o.labels ?? []) if (a >= 0 && a < 0x10000 && written[a]) labels.set(a, n);
  const check: ScriptCheck = {
    ok: true, problems: [], entry, code, bytes, place: 'own', prints: [],
    mem, written, lines: new Int32Array(0x10000), starts: ops, ops, labels, uses: [], access: [], actions: [],
  };
  return { ok: true, entry, entryFrom: start === 'run' ? 'basic' : 'label', start, asm: { prg: null, written }, check, files, port, io, resume };
}

/**
 * The program in Mimir's 6510, memory only (as the Assembler's asmMachine): its bytes are the run's own memory, which
 * every code sees. A snapshot's run starts with the registers it was saved with.
 */
export function reasmMachine(p: ReasmDebugProgram, screen: Partial<ScreenSize> = SCREEN_C64, limit = SCRIPT_LIMIT): ScriptMachine {
  if (!p.check.written[p.entry]) throw new Error(`The run starts at $${h4(p.entry)}, which is not in the program's bytes (${p.entry >= 0xe000 ? 'the KERNAL' : p.entry >= 0xa000 && p.entry < 0xc000 ? 'BASIC' : 'not opened'}): memory only has no ROMs, run it in the whole C64.`);
  const m = new ScriptMachine({ files: [], names: new Map() }, { source: '', pads: [] }, p.check, limit, screen);
  for (let a = 0; a < 0x10000; a++) if (m.mine[a]) m.mine[a] = 2;
  if (p.resume) { const c = p.resume.cpu; m.cpu.a = c.a; m.cpu.x = c.x; m.cpu.y = c.y; m.cpu.p = c.p | 0x20; if (p.check.written[0x100 + c.s]) m.cpu.s = c.s; }
  m.cover = new Uint16Array(0x10000);
  m.trace = new RunTrace();
  m.profile = new Profile();
  return m;
}

/** The program in the whole C64 (AsmC64): loaded and started from READY as `p.start` says, stopped before its first
 *  instruction; a snapshot's goes on from its machine. `disk`: the disk in drive 8 (the ROMs must have the 1541's). */
// (`tape`: a .tap in the datasette with PLAY down, wound to `at`: a program that goes on loading from tape finds it)
export function reasmC64(p: ReasmDebugProgram, o: { roms: Roms; disk?: Uint8Array | null; tape?: { tap: Uint8Array; at?: number } | null }): AsmC64 {
  const m = new AsmC64(p, { roms: o.roms, disk: o.disk ?? null, tape: o.tape ?? null, also: p.files, port: p.port, io: p.io, resume: p.resume });
  // (from its first instruction: the start from READY ran before this)
  m.cover = new Uint16Array(0x10000);
  m.trace = new RunTrace();
  return m;
}

/**
 * Where a run whose program counter is outside the program's instructions (the KERNAL's CHROUT, BASIC, code it copied
 * elsewhere) is in them: the innermost JSR of the program whose routine is running, or the instruction an interrupt
 * came before (the whole C64). From the stack's return addresses, a JSR's checked to be one. Null: none of them.
 */
export function reasmCallSite(p: Pick<ReasmDebugProgram, 'check'>, m: { stack(): StackEntry[]; peek(a: Addr): number }): { at: Addr; by: 'jsr' | 'interrupt' } | null {
  const stack = m.stack();
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i].ret;
    if (!r || r.by === 'start') continue;
    const by = r.by === 'interrupt' ? 'interrupt' : 'jsr', at = by === 'jsr' ? (r.to - 3) & 0xffff : r.to & 0xffff;
    if (by === 'jsr' && m.peek(at) !== 0x20) continue;
    if (p.check.written[at]) return { at, by };
  }
  return null;
}

/* ---- memory whose access stops the debugger (Project.accessStops) ---- */

/** the bits of accessOf's number over the address: the instruction writes the byte, reads it */
export const ACCESS_WRITE = 0x10000;
export const ACCESS_READ = 0x20000;

/**
 * The byte of memory the instruction at the program counter is about to read or write, from its addressing mode and
 * the registers as they are now: the address with ACCESS_WRITE and ACCESS_READ over it (a read-modify-write as INC has
 * both), or -1 when it reads and writes none (implied, immediate, a branch, a jump; the stack's pushes and pulls are
 * not counted). `peek`: a byte as the CPU sees it.
 */
export function accessOf(peek: (a: Addr) => number, cpu: { pc: number; x: number; y: number }): number {
  const pc = cpu.pc, o = OPC[peek(pc) & 0xff];
  if (!o.access) return -1;
  const lo = peek((pc + 1) & 0xffff);
  let a: number;
  switch (o.mode) {
    case 'zp': a = lo; break;
    case 'zpx': a = (lo + cpu.x) & 0xff; break;
    case 'zpy': a = (lo + cpu.y) & 0xff; break;
    case 'abs': a = lo | (peek((pc + 2) & 0xffff) << 8); break;
    case 'abx': a = ((lo | (peek((pc + 2) & 0xffff) << 8)) + cpu.x) & 0xffff; break;
    case 'aby': a = ((lo | (peek((pc + 2) & 0xffff) << 8)) + cpu.y) & 0xffff; break;
    case 'izx': { const p = (lo + cpu.x) & 0xff; a = peek(p) | (peek((p + 1) & 0xff) << 8); break; }
    case 'izy': a = ((peek(lo) | (peek((lo + 1) & 0xff) << 8)) + cpu.y) & 0xffff; break;
    default: return -1;
  }
  return a | (o.access === 'read' ? ACCESS_READ : o.access === 'write' ? ACCESS_WRITE : ACCESS_WRITE | ACCESS_READ);
}

/** Which access of each byte stops the debugger: ACCESS_WRITE >> 16 (1) and ACCESS_READ >> 16 (2) per address; null
 *  when nothing does. */
export function accessMask(stops: readonly AccessStop[]): Uint8Array | null {
  if (!stops.length) return null;
  const m = new Uint8Array(0x10000);
  for (const s of stops) for (let a = Math.max(0, s.start); a < Math.min(0x10000, s.end); a++) m[a] |= s.on === 'access' ? 3 : 1;
  return m;
}

/** the instruction about to run (accessOf's number) makes an access that stops the debugger */
export const accessStops = (mask: Uint8Array, access: number): boolean => access >= 0 && (mask[access & 0xffff] & (access >> 16)) !== 0;

/** What the instruction at the program counter is about to do to memory, for the debugger's panel: the address, and
 *  whether it reads it, writes it or both. Null: it reads and writes none. */
export function nextAccess(peek: (a: Addr) => number, cpu: { pc: number; x: number; y: number }): { addr: Addr; how: 'read' | 'write' | 'rmw' } | null {
  const n = accessOf(peek, cpu);
  if (n < 0) return null;
  return { addr: n & 0xffff, how: (n & ACCESS_WRITE) && (n & ACCESS_READ) ? 'rmw' : n & ACCESS_WRITE ? 'write' : 'read' };
}

/** The project's stops on access with `range` switched: taken away when it is there as it is (`on` too), else put in
 *  (in place of one with the same range), sorted by start. */
export function toggleAccessStop(stops: readonly AccessStop[], range: { start: Addr; end: Addr }, on: AccessStop['on']): AccessStop[] {
  const same = (s: AccessStop) => s.start === range.start && s.end === range.end;
  const had = stops.find(same), rest = stops.filter(s => !same(s));
  return had?.on === on ? rest : [...rest, { start: range.start, end: range.end, on }].sort((a, b) => a.start - b.start || a.end - b.end);
}

/* ---- what a run shows of the program that the analysis did not find (spec 13.2c) ---- */

/**
 * What a debugger's run found that the listing does not have, each with what can be done about it:
 *  - `code`: bytes of the files ran as instructions where the listing has data (a block of another type): they can
 *    be marked as code;
 *  - `copied`: instructions ran outside the files (or over their bytes) that are the same bytes as the files have at
 *    `from`: the program copied them there, and they can be relocated to be read where they run;
 *  - `written`: instructions ran that are in no file (the program made them: unpacked, generated, or code it changed
 *    over its own, `over`). Nothing in the project is the code, so there is nothing to mark.
 * `start`..`end` (end excluded): the bytes of the instructions that ran, next to each other.
 */
export type RunFinding =
  | { kind: 'code'; start: Addr; end: Addr; type: BlockKind }
  | { kind: 'copied'; start: Addr; end: Addr; from: Addr }
  | { kind: 'written'; start: Addr; end: Addr; over: boolean };

/** the fewest bytes of code that ran outside the files that count (fewer: an opcode the program changes as it runs) */
const RAN_MIN = 8;

/**
 * A run's findings: `cover` is what ran (the machines' `cover`), `mem` the machine's memory as it is now, `A` the
 * analysis as it is now (what was marked or relocated since is no finding any more). An instruction of the files' own
 * bytes that the listing has as an instruction is nothing new; one in a code block at another place than the listing's
 * instructions (a BIT that skips, code that overlaps) is left alone; code where a relocated block runs is the listing's.
 */
export function reasmRunFindings(p: Pick<ReasmDebugProgram, 'check'>, cover: Uint16Array, mem: Uint8Array,
  A: Pick<AnalysisResult, 'insLen' | 'blocks' | 'relocs'>): RunFinding[] {
  const { written, mem: loaded } = p.check;
  // each byte of an instruction that ran: 1 the files' own where the listing has no instruction, 2 not the files'
  const cls = new Uint8Array(0x10000);
  for (let a = 0; a < 0x10000; a++) {
    const c = cover[a];
    if (!c) continue;
    const op = c & 0xff, end = Math.min(0x10000, a + OPC[op].len);
    if (written[a] && loaded[a] === op) {
      if (A.insLen[a]) continue;
      const b = findBlock(A.blocks, a);
      if (!b || b.type === 'code') continue;
      cls.fill(1, a, end);
    } else if (!A.relocs.some(x => a >= x.to && a < x.to + (x.end - x.start))) {
      for (let k = a; k < end; k++) if (cls[k] !== 1) cls[k] = 2;
    }
  }
  const out: RunFinding[] = [];
  for (let a = 0; a < 0x10000; a++) {
    const k = cls[a];
    if (!k) continue;
    const start = a;
    // (a run of code in data ends with its block: the next block has its own type)
    const stop = k === 1 ? findBlock(A.blocks, start)?.end ?? 0x10000 : 0x10000;
    while (a < stop && cls[a] === k) a++;
    const end = a; a--;
    if (k === 1) { out.push({ kind: 'code', start, end, type: findBlock(A.blocks, start)!.type }); continue; }
    if (end - start < RAN_MIN) continue;
    const from = findBytes(loaded, written, mem, start, end);
    out.push(from != null ? { kind: 'copied', start, end, from } : { kind: 'written', start, end, over: !!written[start] });
  }
  return out;
}

/** where the files have the bytes `mem` has at start..end (somewhere else than there), or null */
function findBytes(loaded: Uint8Array, written: Uint8Array, mem: Uint8Array, start: Addr, end: Addr): Addr | null {
  const n = end - start, first = mem[start];
  for (let a = 0; a + n <= 0x10000; a++) {
    if (loaded[a] !== first || !written[a] || a === start) continue;
    let k = 1;
    while (k < n && written[a + k] && loaded[a + k] === mem[start + k]) k++;
    if (k === n) return a;
  }
  return null;
}

/* ---- code the program wrote (spec 13.2c): the run stopped where it jumps into it ---- */

/**
 * The run is about to run an instruction it jumped to (not the one after the last one) at a byte written since the
 * writes were last marked, from code that was not written since: the program hands over to code it wrote, as an
 * unpacker does to what it unpacked, or a loader to what it loaded. Code that only changes an instruction it then runs
 * into is not that (no jump), nor is a jump inside the written code. The machines' `markWrites()` says that what is
 * written so far is known, so that the next hand-over (a second stage) is found the same way.
 */
export function entersWritten(m: { cpu: { pc: number; lastOp: number }; at: Addr; freshAt(a: Addr): boolean }): boolean {
  const pc = m.cpu.pc;
  if (!m.freshAt(pc)) return false;
  return pc !== ((m.at + OPC[m.cpu.lastOp & 0xff].len) & 0xffff) && !m.freshAt(m.at);
}

/** The stretch of memory the run wrote around `at`: the written bytes next to each other, over gaps of at most `gap`
 *  bytes it did not write; null when it did not write `at`. */
export function writtenAround(wrote: (a: Addr) => boolean, at: Addr, gap = 4): { start: Addr; end: Addr } | null {
  if (!wrote(at)) return null;
  let start = at, end = at + 1;
  for (let a = at - 1, miss = 0; a >= 0 && miss <= gap; a--) { if (wrote(a)) { start = a; miss = 0; } else miss++; }
  for (let a = at + 1, miss = 0; a < 0x10000 && miss <= gap; a++) { if (wrote(a)) { end = a + 1; miss = 0; } else miss++; }
  return { start, end };
}

/* ---- where the time goes (spec 13.2c): the Assembler's profile, by the listing's instructions and routines ---- */

/** the name the profile's lines have for their file: the listing has no files, an instruction is its address */
export const PROFILE_LISTING = 'listing';
/** an instruction's address as the profile's line number, and back (a line number is 1 or more) */
export const profileLineOf = (a: Addr): number => a + 1;
export const profileAddrOf = (line: number): Addr => (line - 1) & 0xffff;

/**
 * The profile of a debugger's run of the re-assembler's program (the machines' `profile`), summed up as the
 * Assembler's is (asmProfile): by instruction (a line of the summary is one instruction of the files' bytes, its line
 * number profileLineOf of its address) and by routine, from one of `routines` (the addresses routines start at, with
 * their names) to the next. Code that is not the files' own bytes (a ROM, code the program copied or made) is in the
 * summary's totals only.
 */
export function reasmProfile(p: Pick<ReasmDebugProgram, 'check'>, profile: Profile, routines: ReadonlyMap<Addr, string>): ProfileSummary {
  const { written } = p.check, fileOf = new Uint16Array(0x10000), lines = new Int32Array(0x10000);
  for (let a = 0; a < 0x10000; a++) if (written[a]) { fileOf[a] = 1; lines[a] = profileLineOf(a); }
  const labels = new Map<Addr, string>();
  for (const [a, n] of routines) if (a >= 0 && a < 0x10000 && written[a]) labels.set(a, n);
  return asmProfile({ files: [PROFILE_LISTING], fileOf, asm: { written, lines }, check: { labels } }, profile);
}
