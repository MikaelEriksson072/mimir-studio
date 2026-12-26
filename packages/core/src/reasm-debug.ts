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
 * A BASIC program with no SYS has no 6510 code to start in.
 *
 * A file that starts itself as it loads (it loads over the system's vectors at $028f-$0333) is not put in memory and
 * started: the whole C64 loads it as a C64 does, LOAD typed at READY, from its tape (reasmTapeLoad) or from its disk
 * (reasmDiskLoad), and the debugger stands at the first of its instructions that runs.
 *
 * A cartridge project (Project.cart, its chips the files) runs in the whole C64 only, with the cartridge in the
 * expansion port (Sindri's Cart: the kinds it has, cart.ts) and from the C64's reset: the KERNAL's start-up finds the
 * cartridge, or an Ultimax cartridge's own reset vector does, and the debugger stands where the first instruction of
 * its ROM is about to run. The image is the project's with its chips as the files have them now. The banks share
 * addresses, so the run's places are the listing's: an address in a bank is its bank address (spaces.ts), which
 * AsmC64.here gives for the CPU's address as memory is mapped. The program's maps (ScriptCheck's mem, written, ops)
 * are as long as the listing's spaces then, and what ran, the trace and the profile are kept by bank address.
 *
 * A cartridge attached to Mimir's C64 (attach-cart.ts, spec 13.2h: an Action Replay beside a game) is not the
 * project's: the whole C64 is powered on with it in its port and taken to READY, past the cartridge's start menu, and
 * the program is started there as with nothing in the port (RUN or SYS typed, its file loaded). With the start left
 * to the cartridge (AttachedCart.own), and when nothing gets it to READY, the C64 starts from the cartridge's reset
 * with the program's files in memory where they load: nothing is typed, the program is started from the cartridge
 * (its fast loader, its monitor) or from READY by hand. The listing has none of the cartridge's ROM.
 * ===================================================================== */
import { Cart, CART_TYPES, vsfMachine, type MachineState, type Roms, type StartIo } from '@mimir/sindri';
import type { AccessStop, Addr, AnalysisResult, BlockKind, Cartridge, FileInput } from './types';
import { findBlock } from './analyze/classify';
import { disassembleBytes, maskRanges, SCRIPT_LIMIT, ScriptMachine, type ScriptCheck, type StackEntry } from './script';
import { SCREEN_C64, type ScreenSize } from './script-screen';
import { AsmC64, type AsmC64Cart, type AsmC64DiskLoad, type AsmC64Load, type AsmC64Options, type AsmC64Program, type AsmC64TapeLoad } from './asm-c64';
import { crtTypeName, parseCrt, rebuildCrt, type Crt } from './c64/crt';
import { attachedCartFor, type AttachedCart } from './attach-cart';
import { fileSpaces, SPACE } from './spaces';
import { OPC } from './cpu/opcodes';
import { RunTrace } from './run-trace';
import { asmProfile, Profile, type ProfileSummary } from './asm-profile';
import { h2, h4 } from './util/hex';
import { ioSummary } from './sindri';
import { readTape, replaceTapeFile, type TapeFile } from './c64/tap';
import { readD64File, writeDiskFile, type D64File } from './c64/d64';
import { makePrg } from './c64/prg';
import { parseVsf } from './c64/vsf';
import { withMimirState } from './c64/vsf-mimir';
import { snapshotPicture } from './asm-snapshot';

/** the cartridges whose one 8 KB chip of a bank shows as ROML and as ROMH: Ocean, Action Replay, Atomic Power, Retro
 *  Replay, the Action Replays MK2 to MK4, Freeze Frame, Snapshot 64, and an Expert's RAM (Sindri's cart.ts) */
const MIRRORED: ReadonlySet<number> = new Set([5, 1, 9, 36, 50, 35, 30, 45, 47, 6]);

/** how a debugged program starts: RUN typed at READY (its BASIC line's SYS), SYS and its start typed, a snapshot's
 *  machine gone on with, or the C64's reset with the project's cartridge in its port */
export type ReasmStart = 'run' | 'sys' | 'snapshot' | 'reset';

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
  /** with `resume`: the SID's registers as the snapshot has them (null: it has none) */
  sid: Uint8Array | null;
  /** with `resume`: the picture the screen had, a Mimir snapshot's (snapshotPicture; missing or null: none) */
  picture?: Uint8Array | null;
  /** the tape or the disk the program's file is on, a file that starts itself as it loads (AsmC64Options.load): the
   *  whole C64 loads it with LOAD, and stands at the first of its instructions that runs; null: it is put in memory */
  load: AsmC64Load | null;
  /** a cartridge project's cartridge, for the whole C64's expansion port (`files` are then the files that are not
   *  chips, `entry` where the cartridge is read to start: the machine finds the real one); or one attached to the C64
   *  beside the program (`cart.attached`: `files` are the program's, `entry` where the program would start); null:
   *  none */
  cart: AsmC64Cart | null;
}

/** what of a project says where its program starts */
export interface ReasmDebugProject { entryPoint?: Addr | null; entryPort?: number | null; entryIo?: StartIo | null; cart?: Cartridge | null }

/**
 * The program of an analysed project for a debugger's run, started as said at the top (`from`: at this address
 * instead); `labels`: its names by address, for the debugger's panel. `problem`: why it cannot be debugged, in a
 * sentence.
 */
export function reasmDebugProgram(A: Pick<AnalysisResult, 'insLen' | 'basics' | 'entry'> & { files: readonly FileInput[] }, project: ReasmDebugProject,
  o: { from?: Addr | null; labels?: ReadonlyMap<Addr, string>; load?: AsmC64Load | null; snapshot?: Uint8Array | null; attach?: AttachedCart | null } = {}): ReasmDebugProgram | { problem: string } {
  // (a cartridge attached to the C64, `attach`: not with a cartridge project, whose own is in the port, nor with a
  // snapshot of the library's to go on from. With the start left to the cartridge the C64 starts from its reset, so
  // not at an address asked for; a project that is a snapshot has no start at READY, so its start is the cartridge's)
  const attached = o.attach && !o.snapshot && !A.files.some(f => f.chip != null) ? o.attach : null;
  const attach = attached && !attached.own && A.files.some(f => f.vsf) ? { ...attached, own: true } : attached;
  if (attach?.own && o.from != null) return { problem: `${attach.text} is attached to Mimir's C64 with the start left to the cartridge: the C64 starts from the cartridge's reset, not at an address. Let Mimir start the program at READY (the cartridge's menu in the C64 screen's head), or detach it, to debug from here` };
  if (o.snapshot && A.files.some(f => f.chip != null)) return { problem: 'A cartridge starts from the C64\'s reset: a snapshot has no cartridge in it to go on in' };
  if (A.files.some(f => f.chip != null)) return project.cart ? cartProgram(A, project.cart, o) : { problem: 'The project\'s files are chips of a cartridge, but it has no cartridge image to run them in' };
  if (!A.files.length) return { problem: 'There is no program to debug: open a PRG or a snapshot first' };
  const mem = new Uint8Array(0x10000), written = new Uint8Array(0x10000);
  const files = A.files.map(f => ({ load: f.load, bytes: f.bytes }));
  for (const f of files) {
    const n = Math.max(0, Math.min(f.bytes.length, 0x10000 - f.load));
    mem.set(f.bytes.subarray(0, n), f.load); written.fill(1, f.load, f.load + n);
  }
  const ours = (a: Addr | null | undefined): a is Addr => a != null && a >= 0 && a < 0x10000 && !!written[a];
  // (a snapshot of the library's the Debug is to go on from, o.snapshot: the C64 as it has it, in the place of the
  // project's own start; the project's files are then not put in its memory, which is the snapshot's)
  const vsf = o.snapshot ?? A.files.find(f => f.vsf)?.vsf ?? null;
  let resume: MachineState | null = null, sid: Uint8Array | null = null, picture: Uint8Array | null = null;
  if (vsf && !attach) {
    try { resume = withMimirState(vsfMachine(vsf), vsf); sid = parseVsf(vsf).sid; picture = snapshotPicture(vsf); } catch (e) { return { problem: `The snapshot cannot be gone on from: ${e instanceof Error ? e.message : String(e)}` }; }
  }
  let entry: Addr | null = null, start: ReasmStart = 'sys', port: number | null = null, io: StartIo | null = null;
  const basic = A.basics.find(b => b.start === 0x0801 && ours(b.sys));
  if (o.from != null && !o.snapshot) {
    if (!ours(o.from)) return { problem: `$${h4(o.from & 0xffff)} is not in the program's bytes: a run starts at one of its instructions` };
    entry = o.from;
    if (resume) { resume = { ...resume, cpu: { ...resume.cpu, pc: entry } }; start = 'snapshot'; }
  } else if (resume) { entry = resume.cpu.pc & 0xffff; start = 'snapshot'; }
  else if (ours(project.entryPoint)) { entry = project.entryPoint; port = project.entryPort ?? null; io = project.entryIo ?? null; }
  else if (basic) { entry = basic.sys!; start = 'run'; }
  else if (attach?.own) entry = A.files[0].load;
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
  // (a file the KERNAL loads from its tape or its disk: not when the start is asked for, a snapshot's, or the project's own)
  const load = o.load && o.from == null && !resume && !ours(project.entryPoint) ? o.load : null;
  // a cartridge attached with the start left to it: the C64 with it in its port and the program's files in memory,
  // from its reset (nothing is typed, no file is loaded by the KERNAL, $01 and the I/O are the reset's)
  if (attach?.own) return { ok: true, entry, entryFrom: 'label', start: 'reset', asm: { prg: null, written }, check, files, port: null, io: null, resume: null, sid: null, cart: attachedCartFor(attach, written), load: null };
  // (one attached that Mimir takes to READY: the program is started there as with nothing in the port)
  return { ok: true, entry, entryFrom: start === 'run' ? 'basic' : 'label', start, asm: { prg: null, written }, check, files: o.snapshot ? [] : files, port, io, resume, sid, picture, cart: attach ? attachedCartFor(attach, written) : null, load };
}

/** A cartridge project's program: the cartridge for the C64's port, and the listing's maps by bank address. */
function cartProgram(A: Pick<AnalysisResult, 'insLen'> & { files: readonly FileInput[] }, cart: Cartridge,
  o: { from?: Addr | null; labels?: ReadonlyMap<Addr, string> }): ReasmDebugProgram | { problem: string } {
  if (o.from != null) return { problem: 'A cartridge starts from the C64\'s reset, not at an address: Run to here (Ctrl+F10) starts it and runs on to the instruction' };
  let crt: Crt, image: Crt;
  try {
    crt = parseCrt(cart.crt, cart.name);
    // the image with the project's chips as they are now (the patches that are on)
    image = parseCrt(rebuildCrt(crt, new Map(A.files.flatMap(f => (f.chip != null ? [[f.chip, f.bytes] as [number, Uint8Array]] : [])))).crt, cart.name);
  } catch (e) { return { problem: `The cartridge image cannot be read: ${e instanceof Error ? e.message : String(e)}` }; }
  if (!CART_TYPES.has(crt.hw)) return { problem: `Mimir's C64 has no cartridge of this kind (${crtTypeName(crt.hw)}): Build & Run (F5) starts the cartridge in VICE, Shift+F5 in a debugger` };
  const layout = fileSpaces({ files: A.files, cart });
  const size = Math.max(SPACE, A.insLen.length);
  const mem = new Uint8Array(size), written = new Uint8Array(size), ram = new Uint8Array(SPACE);
  const files: { load: Addr; bytes: Uint8Array }[] = [];
  const bases = new Map<number, { lo: Addr; hi: Addr }>();
  A.files.forEach((f, i) => {
    const off = (layout?.spaces[i] ?? 0) * SPACE, n = Math.max(0, Math.min(f.bytes.length, SPACE - f.load));
    if (off + f.load + n > size) return;
    mem.set(f.bytes.subarray(0, n), off + f.load); written.fill(1, off + f.load, off + f.load + n);
    const chip = f.chip != null ? crt.chips[f.chip] : undefined;
    // (a file that is no chip is in RAM as the C64 is powered on)
    if (!chip) { files.push({ load: f.load, bytes: f.bytes }); ram.fill(1, f.load, f.load + n); return; }
    const key = Cart.bankOf(crt.hw, chip.bank), b = bases.get(key) ?? { lo: -1, hi: -1 };
    // a chip from $8000 is ROML, and past its first 8 KB ROMH too; one at $a000 (or $e000, where an Ultimax
    // cartridge's boot bank has it) is ROMH
    if (f.load < 0xa000) { b.lo = off + 0x8000; if (f.load + n > 0xa000) b.hi = off + 0xa000; }
    else b.hi = off + (f.load >= 0xe000 ? 0xe000 : 0xa000);
    bases.set(key, b);
  });
  // (an Ocean cartridge, an Action Replay and its kin show a bank's one chip as ROML and as ROMH)
  if (MIRRORED.has(crt.hw)) for (const b of bases.values()) { if (b.hi < 0) b.hi = b.lo; if (b.lo < 0) b.lo = b.hi; }
  // where the cartridge is read to start (for the program's entry: the machine runs from reset and finds it): an
  // Ultimax cartridge's reset vector, else CBM80's start vector at $8000
  const boot = bases.get(Cart.bankOf(crt.hw, Math.min(...crt.chips.map(c => c.bank))));
  const inBoot = (a: Addr): Addr => (a >= 0x8000 && a < 0xa000 && boot && boot.lo >= 0 ? boot.lo + (a & 0x1fff) : a >= 0xa000 && a < 0xc000 && boot && boot.hi >= 0 ? boot.hi + (a & 0x1fff) : a >= 0xe000 && boot && boot.hi >= 0 ? boot.hi + (a & 0x1fff) : a);
  const word = (at: Addr) => mem[at] | (mem[at + 1] << 8);
  let entry: Addr = boot && boot.lo >= 0 ? boot.lo : boot && boot.hi >= 0 ? boot.hi : 0x8000;
  if (boot && boot.hi >= 0 && (boot.hi & 0xffff) === 0xe000 && written[boot.hi + 0x1ffc]) entry = inBoot(word(boot.hi + 0x1ffc));
  else if (boot && boot.lo >= 0 && [0xc3, 0xc2, 0xcd, 0x38, 0x30].every((v, k) => mem[boot.lo + 4 + k] === v)) entry = inBoot(word(boot.lo));
  const ops = new Uint8Array(size);
  for (let a = 0; a < size; a++) if (written[a] && A.insLen[a]) ops[a] = 1;
  const code = maskRanges(written, 0, size), bytes = code.reduce((n, r) => n + r.end - r.start, 0);
  const labels = new Map<Addr, string>();
  for (const [a, n] of o.labels ?? []) if (a >= 0 && a < size && written[a]) labels.set(a, n);
  const check: ScriptCheck = {
    ok: true, problems: [], entry, code, bytes, place: 'own', prints: [],
    mem, written, lines: new Int32Array(size), starts: ops, ops, labels, uses: [], access: [], actions: [],
  };
  return {
    ok: true, entry, entryFrom: 'label', start: 'reset', asm: { prg: null, written }, check, files, port: null, io: null, resume: null, sid: null, load: null,
    cart: { image: { hw: image.hw, exrom: image.exrom, game: image.game, chips: image.chips.map(c => ({ bank: c.bank, load: c.load, bytes: c.data })) }, bases, ram },
  };
}

/**
 * The program in Mimir's 6510, memory only (as the Assembler's asmMachine): its bytes are the run's own memory, which
 * every code sees. A snapshot's run starts with the registers it was saved with.
 */
export function reasmMachine(p: ReasmDebugProgram, screen: Partial<ScreenSize> = SCREEN_C64, limit = SCRIPT_LIMIT): ScriptMachine {
  if (p.cart) throw new Error('A cartridge runs in the whole C64: memory only has no expansion port, and no reset to start the cartridge from.');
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
/** Whether a file that loads at `load` starts itself as the KERNAL loads it, so that the whole C64 has it loaded with
 *  LOAD (reasmTapeLoad, reasmDiskLoad): it loads over the system's vectors ($028f-$0333), or, from a disk (`disk`),
 *  over the stack page up to where the LOAD's own return address is ($01f8/$01f9). */
export function startsAsItLoads(program: Pick<FileInput, 'load' | 'bytes'>, disk: boolean): boolean {
  const end = program.load + program.bytes.length;
  return (program.load < 0x0334 && end > 0x028f) || (disk && program.load < 0x01f8 && end > 0x01f9);
}

/**
 * How Mimir's C64 starts the project's program when Build & Run runs it there or Debug in the whole C64 starts (spec
 * 13.2, 10.7), in a sentence for the Explorer's Program start beside VICE's: the start reasmDebugProgram picks.
 * `load`: what is typed at READY when the program's first file starts itself as it loads from its disk or tape (the
 * one Debug would load it from): LOAD"name",8,1 for a disk, LOAD for a tape; null: none. `warn`: it cannot be started.
 */
export function reasmStartText(A: Pick<AnalysisResult, 'insLen' | 'basics' | 'entry'> & { files: readonly FileInput[] }, project: ReasmDebugProject,
  load: string | null, attach: AttachedCart | null = null): { text: string; warn?: boolean } {
  const p = reasmDebugProgram(A, project, { attach });
  if ('problem' in p) return { text: `Mimir's C64 cannot start it: ${p.problem}`, warn: true };
  if (p.cart?.attached && p.cart.own) return { text: `Mimir's C64 is switched on with ${p.cart.attached} attached and the program in memory, and starts from the cartridge's reset: nothing is typed` };
  // (a cartridge attached that Mimir takes to READY: then as with nothing in the port)
  const with_ = (text: string) => ({ text: p.cart?.attached ? text.replace(/^Mimir's C64 /, () => `Mimir's C64 is switched on with ${p.cart!.attached} attached and gets it to READY, past the cartridge's start menu; there it `) : text });
  if (p.start === 'reset') return { text: 'Mimir\'s C64 is switched on with the cartridge in its expansion port and starts it from the reset' };
  if (p.start === 'snapshot') return { text: `Mimir's C64 goes on from the snapshot as it was taken, at $${h4(p.entry)}` };
  const own = project.entryPoint != null && project.entryPoint >= 0 && project.entryPoint < 0x10000 && !!p.check.written[project.entryPoint];
  if (load && !own) return with_(`Mimir's C64 types ${load} at READY${load.startsWith('LOAD"') ? '' : ' with the tape wound to the file'}, and the file starts itself as the KERNAL loads it`);
  if (p.start === 'run') return with_(`Mimir's C64 puts it in memory as LOAD leaves it and types RUN at READY (the BASIC line's SYS ${p.entry})`);
  const then = [p.io ? `the I/O it started in (${ioSummary(p.io)}${p.io.color ? ', the colour RAM' : ''})` : null, p.port != null && p.port !== 0x37 ? `$01 = $${h2(p.port)}` : null].filter(Boolean);
  return with_(`Mimir's C64 puts it in memory and types SYS${p.entry} at READY${then.length ? `; at $${h4(p.entry)} it sets ${then.join(' and ')}` : ''}`);
}

/**
 * The tape the debugger's whole C64 loads the program's first file from, LOAD typed at READY (ReasmDebugProgram.load),
 * or null when the file is put in memory and started.
 *
 * It is loaded when it is a KERNAL file of the tape that loads over the system's vectors ($028f-$0333): a boot file
 * whose loader takes over through one of them (the STOP vector, which the KERNAL goes through all the time it loads)
 * while the KERNAL is still reading the file. Put in memory and started with SYS, such a loader starts with the tape
 * past its own file, in a machine that is not in the middle of a LOAD, and finds nothing of what it waits for.
 *
 * `tape`: the tape in the datasette (its bytes and files); `file`: the tape's file the program's first file came from;
 * `program`: that file as the project has it now; `header`: the file's header as the project has it (the tape
 * buffer, when it is in the project as a file of its own). While the project's bytes are the tape's, the tape is
 * played as it is from the end of the file before; else the file is written again from the project's bytes (a
 * patch), as Build & Run does, and is the first on its tape.
 */
export function reasmTapeLoad(tape: { bytes: Uint8Array; files: readonly TapeFile[] }, file: TapeFile, program: Pick<FileInput, 'load' | 'bytes'>,
  header: Pick<FileInput, 'bytes'> | null): AsmC64TapeLoad | null {
  if (file.format !== 'cbm' || !file.header) return null;
  if (!startsAsItLoads(program, false)) return null;
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  if (program.load === file.load && same(program.bytes, file.data) && (!header || same(header.bytes, file.header))) {
    const i = tape.files.indexOf(file);
    return { tap: tape.bytes, at: i > 0 ? tape.files[i - 1].to : 0, to: file.to };
  }
  const h = header && header.bytes.length === 192 ? header.bytes.slice() : file.header.slice(), end = program.load + program.bytes.length;
  h[1] = program.load & 0xff; h[2] = program.load >> 8; h[3] = end & 0xff; h[4] = (end >> 8) & 0xff;
  // (the file written again is its tape's first: a 10 second leader, then its header and data twice)
  const again = replaceTapeFile(tape.bytes, file, h, program.bytes);
  return { tap: again, at: 0, to: readTape(again).files[0]?.to ?? 0x20000 };
}

/**
 * The disk the debugger's whole C64 loads the program's first file from, LOAD"name",8,1 typed at READY
 * (ReasmDebugProgram.load), or null when the file is put in memory and started.
 *
 * It is loaded when it is a program file of the disk that loads over the system's vectors ($028f-$0333): a boot file
 * that starts itself through one of them, most often BASIC's main loop vector at $0302, which BASIC goes through when
 * the LOAD is done (Ocean's Miami Vice: one file of three blocks at $0302, its code from $0330), or the STOP vector,
 * which the KERNAL goes through for each byte it takes. Such a file has no start a SYS can go to: its first bytes are
 * the vectors, and the code they lead to wants the machine as the LOAD left it.
 *
 * And when it loads over the stack page's $01f8/$01f9, where the return address of the LOAD typed at READY is: a boot
 * file that fills the stack with one address, which the KERNAL's LOAD returns to when it is done (Licence to Kill and
 * Dragon Spirit: BOOT from $0100, 257 bytes of $02, the code at $0203). Started with SYS at its first byte, the fill
 * ran as code.
 *
 * `disk`: the image in the drive; `file`: the disk's file the program's first file came from; `program`: that file as
 * the project has it now. While the project's bytes are the disk's, the disk is used as it is; else the file is
 * written again along its own sectors in a copy of the disk (a patch), as Build & Run does, and null when the bytes
 * do not fill the blocks the file has there.
 */
export function reasmDiskLoad(disk: Uint8Array, file: Pick<D64File, 'name' | 'raw' | 'type' | 'blocks' | 'track' | 'sector'>, program: Pick<FileInput, 'load' | 'bytes'>): AsmC64DiskLoad | null {
  if (file.type !== 'PRG' || !file.track) return null;
  const end = program.load + program.bytes.length;
  if (!startsAsItLoads(program, true)) return null;
  // (the name as the directory has it, without its padding of shifted spaces)
  let n = file.raw.length;
  while (n > 0 && file.raw[n - 1] === 0xa0) n--;
  if (!n) return null;
  const prg = makePrg(program.load, program.bytes);
  let image = disk;
  try {
    const there = readD64File(disk, file);
    if (!(there.length === prg.length && there.every((v, i) => v === prg[i]))) image = writeDiskFile(disk, file, prg);
  } catch { return null; }
  return { disk: image, name: file.raw.slice(0, n), shown: file.name, blocks: Math.max(1, file.blocks), end };
}

export function reasmC64(p: ReasmDebugProgram, o: { roms: Roms; disk?: Uint8Array | null; tape?: { tap: Uint8Array; at?: number } | null; sids?: AsmC64Options['sids'] }): AsmC64 {
  const options = { roms: o.roms, disk: o.disk ?? null, tape: o.tape ?? null, sids: o.sids ?? null, also: p.files, port: p.port, io: p.io, resume: p.resume, sid: p.sid, picture: p.picture ?? null, cart: p.cart };
  // a file the KERNAL is to load from its tape or its disk: when that does not get it into memory (a file whose bytes
  // over the system's vectors are not ones a C64 survives: the load jams, or never ends; a disk whose file the drive
  // does not find), the program is put in memory and started as any other, and the machine says why. A disk's needs
  // the 1541's DOS ROM: without it the program is started as before.
  let m: AsmC64;
  if (p.load && ('tap' in p.load || o.roms.drive)) {
    try { m = new AsmC64(p, { ...options, load: p.load }); }
    catch (e) { m = new AsmC64(p, options); m.loadFailed = e instanceof Error ? e.message : String(e); }
  } else m = new AsmC64(p, options);
  // (from its first instruction: the start from READY ran before this; a cartridge's banks by bank address)
  m.cover = new Uint16Array(p.check.written.length);
  m.trace = new RunTrace();
  return m;
}

/**
 * Where a run whose program counter is outside the program's instructions (the KERNAL's CHROUT, BASIC, code it copied
 * elsewhere) is in them: the innermost JSR of the program whose routine is running, or the instruction an interrupt
 * came before (the whole C64). From the stack's return addresses, a JSR's checked to be one. Null: none of them.
 * `at` is the listing's address (in a cartridge's bank, the bank address as memory is mapped now: m.here).
 */
export function reasmCallSite(p: Pick<ReasmDebugProgram, 'check'>, m: { stack(): StackEntry[]; peek(a: Addr): number; here?(a: Addr): Addr }): { at: Addr; by: 'jsr' | 'interrupt' } | null {
  const stack = m.stack();
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i].ret;
    if (!r || r.by === 'start') continue;
    const by = r.by === 'interrupt' ? 'interrupt' : 'jsr', cpu = by === 'jsr' ? (r.to - 3) & 0xffff : r.to & 0xffff;
    if (by === 'jsr' && m.peek(cpu) !== 0x20) continue;
    const at = m.here ? m.here(cpu) : cpu;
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

/** Which access of each byte stops the debugger before it: ACCESS_WRITE >> 16 (1) and ACCESS_READ >> 16 (2) per
 *  address; null when nothing does. (A stop on a change is one on a write here, one that never stops is none; the
 *  watchpoints' conditions and their stops after a write are watchpoints.ts's.) */
export function accessMask(stops: readonly AccessStop[]): Uint8Array | null {
  const m = new Uint8Array(0x10000);
  let any = false;
  for (const s of stops) {
    const bits = s.on === 'access' ? 3 : s.on === 'read' ? 2 : s.on === 'none' ? 0 : 1;
    if (!bits) continue;
    for (let a = Math.max(0, s.start); a < Math.min(0x10000, s.end); a++) { m[a] |= bits; any = true; }
  }
  return any ? m : null;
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
 *  (in place of one with the same range, whose condition it keeps unless it never stops), sorted by start. */
export function toggleAccessStop(stops: readonly AccessStop[], range: { start: Addr; end: Addr }, on: AccessStop['on']): AccessStop[] {
  const same = (s: AccessStop) => s.start === range.start && s.end === range.end;
  const had = stops.find(same), rest = stops.filter(s => !same(s));
  const cond = had && on !== 'none' ? { ...(had.when ? { when: had.when } : {}), ...(had.every ? { every: had.every } : {}) } : {};
  return had?.on === on ? rest : [...rest, { start: range.start, end: range.end, on, ...cond }].sort((a, b) => a.start - b.start || a.end - b.end);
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
export function reasmRunFindings(p: Pick<ReasmDebugProgram, 'check'> & { cart?: AsmC64Cart | null }, cover: Uint16Array, mem: Uint8Array,
  A: Pick<AnalysisResult, 'insLen' | 'blocks' | 'relocs'>): RunFinding[] {
  const { written, mem: loaded } = p.check, size = cover.length;
  // each byte of an instruction that ran: 1 the files' own where the listing has no instruction, 2 not the files'
  // (a cartridge's banks by bank address: an instruction ends in its own 64 KB)
  const cls = new Uint8Array(size);
  for (let a = 0; a < size; a++) {
    const c = cover[a];
    if (!c) continue;
    const op = c & 0xff, end = Math.min((Math.floor(a / SPACE) + 1) * SPACE, a + OPC[op].len);
    if (written[a] && loaded[a] === op) {
      if (A.insLen[a]) continue;
      const b = findBlock(A.blocks, a);
      if (!b || b.type === 'code') continue;
      cls.fill(1, a, end);
    } else if (!A.relocs.some(x => { const to = a < SPACE ? x.to % SPACE : x.to; return a >= to && a < to + (x.end - x.start); })) {
      for (let k = a; k < end; k++) if (cls[k] !== 1) cls[k] = 2;
    }
  }
  const out: RunFinding[] = [];
  for (let a = 0; a < size; a++) {
    const k = cls[a];
    if (!k) continue;
    const start = a;
    // (a run of code in data ends with its block: the next block has its own type)
    const stop = k === 1 ? findBlock(A.blocks, start)?.end ?? size : size;
    while (a < stop && cls[a] === k) a++;
    const end = a; a--;
    // (an instruction that reaches past its block's end into no block at all: the bytes there are no block's to mark)
    if (k === 1) { const b = findBlock(A.blocks, start); if (b) out.push({ kind: 'code', start, end, type: b.type }); continue; }
    if (end - start < RAN_MIN) continue;
    const from = findBytes(loaded, written, mem, start, end);
    // (in a cartridge project the RAM the files have is the files that are not chips: a bank's ROM is over it)
    out.push(from != null ? { kind: 'copied', start, end, from } : { kind: 'written', start, end, over: !!(p.cart ? p.cart.ram?.[start] : written[start]) });
  }
  return out;
}

/** where the files have the bytes `mem` has at start..end (somewhere else than there), or null */
function findBytes(loaded: Uint8Array, written: Uint8Array, mem: Uint8Array, start: Addr, end: Addr): Addr | null {
  const n = end - start, first = mem[start];
  for (let a = 0; a + n <= loaded.length; a++) {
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
export const profileAddrOf = (line: number): Addr => Math.max(0, line - 1);

/**
 * The profile of a debugger's run of the re-assembler's program (the machines' `profile`), summed up as the
 * Assembler's is (asmProfile): by instruction (a line of the summary is one instruction of the files' bytes, its line
 * number profileLineOf of its address) and by routine, from one of `routines` (the addresses routines start at, with
 * their names) to the next. Code that is not the files' own bytes (a ROM, code the program copied or made) is in the
 * summary's totals only.
 */
export function reasmProfile(p: Pick<ReasmDebugProgram, 'check'>, profile: Profile, routines: ReadonlyMap<Addr, string>): ProfileSummary {
  const { written } = p.check, size = written.length, fileOf = new Uint16Array(size), lines = new Int32Array(size);
  for (let a = 0; a < size; a++) if (written[a]) { fileOf[a] = 1; lines[a] = profileLineOf(a); }
  const labels = new Map<Addr, string>();
  for (const [a, n] of routines) if (a >= 0 && a < size && written[a]) labels.set(a, n);
  return asmProfile({ files: [PROFILE_LISTING], fileOf, asm: { written, lines }, check: { labels } }, profile);
}

/* ---- where a run is shown (spec 13.2c): the listing, a copy of the listing's bytes, or memory as it is ---- */

/**
 * The instruction the machine has at `at` is the one the listing has at `listed`: its bytes in memory (the opcode and
 * what follows it) are the files' bytes there. A program that loads its next part over itself, or unpacks over its own
 * code, leaves the listing with instructions that are no longer what runs.
 */
export function asListed(check: Pick<ScriptCheck, 'mem' | 'written'>, peek: (a: Addr) => number, at: Addr, listed: Addr = at): boolean {
  const { mem, written } = check;
  if (listed < 0 || listed >= written.length || !written[listed]) return false;
  const n = OPC[mem[listed]].len;
  for (let k = 0; k < n; k++) if (listed + k >= written.length || !written[listed + k] || mem[listed + k] !== (peek((at + k) & 0xffff) & 0xff)) return false;
  return true;
}

/**
 * Where the files have the bytes the machine has around `at`, when the program copied them there (a mover that puts
 * its depacker at $0200 and jumps to it): the address in the files of the byte that is at `at`, or null. The longest
 * run of bytes around `at` that the files have somewhere else counts, when it is RAN_MIN bytes or more and has the
 * whole instruction at `at` in it.
 */
export function copiedFrom(check: Pick<ScriptCheck, 'mem' | 'written'>, peek: (a: Addr) => number, at: Addr): Addr | null {
  const { mem, written } = check, first = peek(at) & 0xff, need = OPC[first].len;
  let best = -1, most = 0;
  for (let a = 0; a < written.length; a++) {
    if (!written[a] || mem[a] !== first || a === at) continue;
    let fwd = 1, back = 0;
    while (a + fwd < written.length && at + fwd < 0x10000 && written[a + fwd] && mem[a + fwd] === (peek(at + fwd) & 0xff) && fwd < 0x400) fwd++;
    if (fwd < need) continue;
    while (a - back - 1 >= 0 && at - back - 1 >= 0 && written[a - back - 1] && mem[a - back - 1] === (peek(at - back - 1) & 0xff) && back < 0x400) back++;
    if (fwd + back > most) { most = fwd + back; best = a; }
  }
  return most >= RAN_MIN ? best : null;
}

/** What the listing has at an address of the machine's memory, for the live code: nothing it can say (0: the listing
 *  does not have the address, or memory no longer has the files' bytes there), an instruction starting there
 *  (LIVE_CODE), or data (LIVE_DATA) */
export type LiveListed = 0 | 1 | 2;
export const LIVE_CODE = 1, LIVE_DATA = 2;
/** how many bytes of the listing's data a line of the live code has */
export const LIVE_DATA_ROW = 8;

/** how many bytes on each side of a byte of data the program changed say whether it is still data (listedAt) */
const LIVE_DATA_NEAR = 4;

/**
 * What the listing has at `listed` (its address of the machine's `at`), as far as memory still has it: an instruction
 * whose bytes are the files' (asListed), or a byte of data. Data is still data when it is the files' byte, and when
 * the program changed it but most of the bytes around it (LIVE_DATA_NEAR on each side) are the files': a variable.
 * Where the bytes around it are others too, the program put something else there (it unpacked or loaded over its
 * data), and the live code reads it as memory has it, as it does an instruction's operand bytes and an instruction
 * the program changed: those are 0.
 */
export function listedAt(check: Pick<ScriptCheck, 'mem' | 'written' | 'ops'>, peek: (a: Addr) => number, at: Addr, listed: Addr = at): LiveListed {
  const { mem, written, ops } = check;
  if (listed < 0 || listed >= written.length || !written[listed]) return 0;
  if (ops[listed]) return asListed(check, peek, at, listed) ? LIVE_CODE : 0;
  // (inside an instruction of the listing's: no data)
  for (let k = 1; k <= 2 && listed - k >= 0; k++) if (ops[listed - k] && written[listed - k] && OPC[mem[listed - k]].len > k) return 0;
  if (mem[listed] === (peek(at & 0xffff) & 0xff)) return LIVE_DATA;
  let same = 0, other = 0;
  for (let k = -LIVE_DATA_NEAR; k <= LIVE_DATA_NEAR; k++) {
    const l = listed + k;
    if (!k || l < 0 || l >= written.length || !written[l]) continue;
    if (mem[l] === (peek((at + k) & 0xffff) & 0xff)) same++; else other++;
  }
  return same > other ? LIVE_DATA : 0;
}

/** A line of the machine's memory read as code (liveLines): an instruction, or a byte that is none (`data`). `ran`:
 *  the run executed an instruction that starts here. */
export interface LiveLine { a: Addr; n: number; bytes: number[]; text: string; ill: boolean; data: boolean; ran: boolean }

/**
 * The machine's memory from `from` to `to` (excluded) read as code, for the debugger when the run is where the
 * listing has nothing (a part the program loaded, code it unpacked or made): an instruction a line, read from one
 * instruction to the next, and made to agree with what the run shows: the instructions that ran (`cover`, the
 * machines') and the one at `pc` start a line, and bytes left before one of them that are no whole instruction are
 * bytes. `names`: for the addresses the instructions use. `listed`: what the listing has at an address whose bytes
 * memory still has as the files do (listedAt): an instruction it has starts a line too, and its data is bytes, up to
 * LIVE_DATA_ROW of them a line, unless the run made instructions of them.
 */
export function liveLines(peek: (a: Addr) => number, cover: Uint16Array | null, pc: Addr, from: Addr, to: Addr, names?: ReadonlyMap<Addr, string>, listed?: (a: Addr) => LiveListed): LiveLine[] {
  const lo = Math.max(0, from), hi = Math.min(0x10000, to), out: LiveLine[] = [];
  const ran = (a: Addr) => !!cover && a < cover.length && cover[a] !== 0 && (cover[a] & 0xff) === (peek(a) & 0xff);
  const starts = (a: Addr) => a === pc || ran(a) || (!!listed && listed(a) === LIVE_CODE);
  const hex = (b: number) => `$${b.toString(16).padStart(2, '0')}`;
  for (let a = lo; a < hi;) {
    if (listed && a !== pc && !ran(a) && listed(a) === LIVE_DATA) {
      const bytes = [peek(a) & 0xff];
      while (bytes.length < LIVE_DATA_ROW && a + bytes.length < hi && !starts(a + bytes.length) && listed(a + bytes.length) === LIVE_DATA) bytes.push(peek(a + bytes.length) & 0xff);
      out.push({ a, n: bytes.length, bytes, text: `.byte ${bytes.map(hex).join(', ')}`, ill: false, data: true, ran: false });
      a += bytes.length;
      continue;
    }
    const op = peek(a) & 0xff, n = OPC[op].len;
    // (an instruction that is known to start inside this one: these bytes are none)
    let inside = false;
    for (let k = 1; k < n; k++) if (a + k < hi && starts(a + k)) { inside = true; break; }
    if (inside || a + n > hi) {
      out.push({ a, n: 1, bytes: [op], text: `.byte $${op.toString(16).padStart(2, '0')}`, ill: false, data: true, ran: false });
      a++;
      continue;
    }
    const bytes = Array.from({ length: n }, (_, k) => peek(a + k) & 0xff);
    const d = disassembleBytes(bytes, a, names)[0];
    out.push({ a, n, bytes, text: d.text, ill: d.ill, data: false, ran: ran(a) });
    a += n;
  }
  return out;
}
