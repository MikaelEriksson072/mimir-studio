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
import type { Addr, AnalysisResult, Cartridge, FileInput } from './types';
import { maskRanges, SCRIPT_LIMIT, ScriptMachine, type ScriptCheck, type StackEntry } from './script';
import { SCREEN_C64, type ScreenSize } from './script-screen';
import { AsmC64, type AsmC64Program } from './asm-c64';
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
  return m;
}

/** The program in the whole C64 (AsmC64): loaded and started from READY as `p.start` says, stopped before its first
 *  instruction; a snapshot's goes on from its machine. `disk`: the disk in drive 8 (the ROMs must have the 1541's). */
export function reasmC64(p: ReasmDebugProgram, o: { roms: Roms; disk?: Uint8Array | null }): AsmC64 {
  return new AsmC64(p, { roms: o.roms, disk: o.disk ?? null, also: p.files, port: p.port, io: p.io, resume: p.resume });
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
