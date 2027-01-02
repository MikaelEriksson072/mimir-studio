/* =====================================================================
 * The Assembler's program run in the whole C64 (spec 10.7, Runs in: Whole C64): Sindri's C64 as it stands at READY
 * with VICE's ROMs, the VIC, the CIAs and their interrupts (and a 1541 when a disk is given), in place of the memory-
 * only machine. The program is put into RAM as LOAD leaves it (the PRG its assembler makes, and a BASIC program's end
 * where RUN keeps its variables) and started as from the READY prompt: RUN typed for its BASIC line, else SYS and its
 * start. The machine stops where the program's first instruction is about to run: the debugger's start. From there it
 * goes an instruction at a time, or on in the C64's own time (a frame at a time) until a breakpoint or a pause; it does
 * not end by itself (a program that returns goes back to BASIC, as on a C64), only a JAM stops it.
 *
 * Its picture is the VIC's as VICE draws it (VicBeam): the VIC's sequencer run cycle by cycle along with the CPU, each
 * write to its registers (and its bank) taken in the cycle it is made in and memory read as it is when the VIC fetches
 * from it, so that raster bars and splits show, bad lines a program brings, moves or keeps away (FLD, FLI, a line
 * buffer shown under charsets switched every eighth line) do what they do in VICE, and sprites are drawn from the
 * pointers, pictures and positions they had as the beam passed (a multiplexer's, sprites in an opened border); the
 * keys pressed go into the keyboard matrix (c64Key says where a key of the PC's keyboard is on the C64's).
 * ===================================================================== */
import { applyIo, C64, Cart, Datasette, disassemble, driveDisk, driveWith, LEN, POWER_ON, readyC64, ROMH, ROML, tapPulses, TYPED_BACK, VIC_BANK_REG, WRITE_CYCLES, type CartImage, type Cpu, type MachineState, type Roms, type StartIo } from '@mimir/sindri';
import type { Addr, ScreenStop } from './types';
import { asmStartLine, type AsmCheck } from './asm-project';
import type { AssembleResult } from './types';
import type { ScriptCheck, ScriptEnd, ScriptRun, StackEntry } from './script';
import { c64TextScreen, type ScriptScreen } from './script-screen';
import { VIC_SCREEN, type RasterBeam, type VicScreen, type VicSpriteShow, type VicWriteMark } from './c64/vicscreen';
import { VicBeam, VIC_BANK, type VicCarry, type VicWrite } from './c64/vic-beam';
import { SidChip, type SidModel } from './c64/sid-chip';
import { mixSids, panSids } from './c64/sid-mix';
import { MORE_SIDS_MAX, programSids } from './c64/program-sids';
import { isPsidAddress } from './c64/psid';
import { ScreenWatch } from './screen-watch';
import { h2, h4 } from './util/hex';
import { RasterLog, rasterSummary, type RasterSource, type RasterSummary } from './asm-raster';
import { linesOf, VicLineLog, type VicLineUse, type VicLinesKept } from './c64/vic-lines';
import { CycleLog, type VicCycles } from './c64/vic-cycles';
import { GFX_BORDER, GFX_DISPLAY, GFX_SEEN, GFX_WORDS, lineGfxOf, type VicLineGfx } from './c64/vic-line-gfx';
import { putWrite, regsPlayed, regsRead, VIC_REG_COUNT, type VicRegsAt } from './c64/vic-regs';
import { Profile, type ProfileWhere } from './asm-profile';
import { MediaLog, type MediaTimeline } from './c64/media-log';
import { C64Past, type PastInput, type PastMark } from './c64/time-travel';
import { keep, putBack, settle, type Memento } from './memento';
import type { SnapshotParts } from './c64/vsf-mimir';
import type { RunTrace } from './run-trace';

/** the PAL C64's clock (cycles a second), its raster lines and cycles a line */
export const PAL_CLOCK = 985_248;
export const PAL_LINES = 312;
export const LINE_CYCLES = 63;
export const FRAME_CYCLES = PAL_LINES * LINE_CYCLES;

/** the marks of writes to the VIC's registers (`ws`, of the frame that began at cycle `frameAt`), each where the
 *  raster beam was and with the instruction that made it, a read-modify-write's two one mark; those from the frame's
 *  cycle `from` on */
function writeMarks(ws: readonly VicWrite[], frameAt: number, before: boolean, from = 0): VicWriteMark[] {
  const out: VicWriteMark[] = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], t = w.at - frameAt;
    if (t < from) continue;
    const n = ws[i + 1], code = w.code ?? 0, pc = (w.ins ?? 0) & 0xffff;
    // (an INC or ASL writes the value it read back, then the new one in the next cycle)
    const rmw = n && n.reg === w.reg && n.ins === w.ins && n.at === w.at + 1;
    // (the bank: what was written to CIA 2, $dd00 or $dd02, besides the bank it gives)
    const p = rmw ? n.port : w.port;
    out.push({
      line: Math.floor(t / LINE_CYCLES), cycle: t % LINE_CYCLES, reg: w.reg, value: rmw ? n.value : w.value, ...(rmw ? { first: w.value } : {}),
      ...(p != null ? { port: { reg: (p >> 8) & 15, value: p & 0xff, ...(rmw && w.port != null ? { first: w.port & 0xff } : {}) } } : {}),
      at: w.ins ?? 0, ins: disassemble(a => (code >> (8 * ((a - pc) & 0xffff))) & 0xff, pc).text, before,
    });
    if (rmw) i++;
  }
  return out;
}

/** What a run backwards' film keeps of a frame besides its picture (AsmC64.frameKept): its raster lines, the writes
 *  to the VIC's registers made in it (`writesAt`: the cycle the frame began at), the sprites drawn, and the raster beam
 *  as the frame was done. */
export interface KeptFrame {
  lines: VicLinesKept | null; writes: readonly VicWrite[]; writesAt: number; sprites: readonly VicSpriteShow[]; beam: RasterBeam;
  /** what the VIC showed on each of its lines (VicBeam.gfx; null: not kept) */
  gfx?: Int32Array | null;
}
/** A kept frame's raster lines, writes and sprites as a run forwards shows those of the last frame drawn whole
 *  (vicLines, vicWrites, vicSprites). */
export function keptMarks(k: KeptFrame): { lines: (VicLineUse | null)[]; writes: VicWriteMark[]; sprites: VicSpriteShow[] } {
  const g = k.gfx;
  return { lines: k.lines ? withGfx(linesOf(k.lines), L => (g ? lineGfxOf(g, L) : null)) : [], writes: writeMarks(k.writes, k.writesAt, false), sprites: [...k.sprites] };
}

/** raster lines with what the VIC showed on each (VicLineUse.gfx) */
const withGfx = (lines: (VicLineUse | null)[], gfx: (L: number) => VicLineGfx | null): (VicLineUse | null)[] => lines.map((u, L) => (u ? { ...u, gfx: gfx(L) } : null));

/** Turbo: the whole C64 run as fast as the computer manages (C64_SPEEDS' last) */
export const C64_TURBO = 0;
/** The speeds a run in the whole C64 can go at (the C64 screen's Speed): shares of the C64's own speed, slower than
 *  it, its own (1) and faster, and C64_TURBO. */
export const C64_SPEEDS: readonly number[] = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, C64_TURBO];
/** a speed kept in the settings, as one of C64_SPEEDS (the C64's own when it is none of them) */
export const c64Speed = (v: unknown): number => (typeof v === 'number' && C64_SPEEDS.includes(v) ? v : 1);
/** a speed in words: '25%', '100%', 'Turbo' */
export const c64SpeedText = (s: number): string => (s === C64_TURBO ? 'Turbo' : `${Math.round(s * 1000) / 10}%`);
/** the longest time between two animation frames that is made up for, in ms (three of the C64's frames): a window that
 *  was busy, or hidden, does not race on */
const PACE_GAP_MS = 60;
/** the part of an animation frame Turbo runs the C64 in, in ms: the rest is the window's, to draw in */
const TURBO_MS = 11;
/** how often the speed the run goes at is measured, in ms */
const PACE_MEASURE_MS = 500;

/**
 * The pace of a run in the whole C64 that is shown as it goes: each animation frame, the C64 runs the cycles the time
 * since the last one is at the speed picked (a share of the C64's own PAL clock; what is left of a cycle, and what the
 * last instruction ran past, is carried over, so 1% of the speed is 1%). Turbo runs whole frames of the C64 until the
 * animation frame's time is used. `rate` is the speed it went at over the last half second, as a share of the C64's
 * (null until measured): at Turbo what the computer manages, else the speed picked unless the computer is too slow.
 */
export class C64Pace {
  private last: number;
  private owed = 0;
  private mAt: number;
  private mCycles = 0;
  rate: number | null = null;
  /** `now`: the clock as the run starts, in ms */
  constructor(now: number) { this.last = now; this.mAt = now; }

  /** One animation frame at `now` ms of the clock (`clock` reads it again as the frame goes, for Turbo): the C64 on at
   *  `speed` (C64_SPEEDS) until `stop` holds or it ends, as runFor. */
  frame(m: Pick<AsmC64, 'runFor' | 'cycles'>, now: number, speed: number, stop: ((m: AsmC64) => boolean) | null, clock: () => number = () => now): 'stopped' | 'ended' | 'more' {
    const dt = Math.max(0, Math.min(PACE_GAP_MS, now - this.last)), c0 = m.cycles;
    this.last = now;
    let r: 'stopped' | 'ended' | 'more' = 'more';
    if (speed === C64_TURBO) {
      this.owed = 0;
      const until = clock() + TURBO_MS;
      do r = m.runFor(FRAME_CYCLES, stop); while (r === 'more' && clock() < until);
    } else {
      this.owed += dt * speed * PAL_CLOCK / 1000;
      const n = Math.floor(this.owed);
      if (n > 0) r = m.runFor(n, stop);
      this.owed -= m.cycles - c0;
    }
    this.mCycles += m.cycles - c0;
    if (now - this.mAt >= PACE_MEASURE_MS) {
      this.rate = this.mCycles * 1000 / ((now - this.mAt) * PAL_CLOCK);
      this.mAt = now; this.mCycles = 0;
    }
    return r;
  }
}

/** the C64's time the start may take (RUN typed at READY, BASIC running the line and its SYS) */
const START_CYCLES = 3 * PAL_CLOCK;
/** the C64's time a LOAD from tape may take, over the time the file's pulses take: the KERNAL's wait at FOUND, and
 *  the time it types and searches */
const LOAD_SPARE = 30 * PAL_CLOCK;
/** how long a tape is out of the datasette while another goes in (changeTape): half a second */
const TAPE_CHANGE = Math.round(PAL_CLOCK / 2);
/** where the KERNAL waits for a key at READY ($e5cd: lda $c6 / sta $cc / sta $0292 / beq $e5cd) */
const READY_WAIT = 0xe5cd;
/** a 1541 for the whole C64: what its CPU runs is kept from here on (Sindri's Drive.ran), for the debugger that shows
 *  the drive's code beside the C64's (c64/drive-live.ts) */
function ranKept<T extends { ran: { op: Uint16Array; times: Uint32Array } | null }>(d: T): T {
  d.ran = { op: new Uint16Array(0x10000), times: new Uint32Array(0x10000) };
  return d;
}

/** over an address: it is in a bank of the cartridge that the listing does not have (AsmC64.here) */
export const NOWHERE = 0x1000_0000;

/** A cartridge for the whole C64's expansion port (the re-assembler's cartridge project, reasm-debug.ts): its image,
 *  and where the listing has each bank's ROM, by the bank's number in Sindri's cartridge (Cart.bankOf of the image's):
 *  the listing's address of ROML's first byte and of ROMH's (-1: the listing has no such ROM in the bank; a bank it
 *  has none of is missing). `ram`: the bytes of RAM that are the program's own (files that are not chips).
 *  `attached`: the cartridge is not the program's own but one attached to the C64 beside it (attach-cart.ts: a
 *  freezer, a fast loader), what it is in words; the listing has none of its banks (`bases` is empty) and the
 *  program is in RAM. The C64 is then taken to READY with it first (cartAtReady: past its start menu) and the program
 *  started there as with nothing in the port; `own`: not so, the start is left to the cartridge (the C64 stands at
 *  its reset with the program in memory, and nothing is typed). */
export interface AsmC64Cart {
  image: CartImage;
  bases: ReadonlyMap<number, { lo: Addr; hi: Addr; ultimax?: Addr }>;
  ram?: Uint8Array | null;
  attached?: string | null;
  own?: boolean;
}

/** how long an attached cartridge has to get to READY by itself, how long a key of its start menu is held down, and
 *  how long it has after the key (the C64's cycles) */
const CART_MENU = 3 * PAL_CLOCK, CART_KEY = Math.round(0.2 * PAL_CLOCK), CART_AFTER = 3 * PAL_CLOCK;
/** The key that leaves a cartridge's start menu for READY, by its hardware type, as measured on real images: F3,
 *  Normal reset, of an Action Replay (5.1, 7.2 and 7.5: READY 0.35 s after it); F7, Exit, of a Super Snapshot 5
 *  (0.65 s). */
const CART_MENU_KEY: Readonly<Record<number, string>> = { 1: 'F3', 20: 'F7' };
/** the keys tried, in this order, for a start menu of a cartridge that has no key above (or whose key did not do it) */
const CART_KEYS = ['F3', 'F7', 'F1', 'RETURN', 'SPACE'];
/** (for what is said when none of them did it) */
export const CART_KEYS_TRIED: readonly string[] = CART_KEYS;
/** what got each cartridge image to READY (null key: nothing was pressed), or 'none': nothing tried did */
const cartWays = new WeakMap<CartImage, { key: string | null } | 'none'>();

/** How an attached cartridge was taken to READY: the key pressed in its start menu (null: none, it got there by
 *  itself). */
export interface CartWay { key: string | null }

/**
 * A C64 powered on with this cartridge in its expansion port and taken to where the KERNAL waits for a key at READY,
 * as a hand does before it types RUN: a cartridge that leaves the start to the C64 gets there by itself; one that
 * shows a start menu (an Action Replay: F1 Configure memory, F3 Normal reset, F5 Utilities, F7 Install fastload) has
 * the key pressed that leaves the menu for READY. The key is the one known for the cartridge's kind, else found by
 * trying (each on a C64 powered on anew), and kept for the image. Null: nothing tried got it to READY (a game, a
 * cartridge whose own prompt is not the KERNAL's).
 */
function cartAtReady(roms: Roms, image: CartImage): { m: C64; cart: Cart; way: CartWay } | null {
  const known = cartWays.get(image);
  if (known === 'none') return null;
  const ready = (m: C64) => m.cpu.pc === READY_WAIT && m.map[READY_WAIT >> 8] === 3 && !m.ram[0xc6];
  // (an instruction of the bare machine, as Sindri's start-up runs them)
  const until = (m: C64, n: number): boolean => {
    const cpu = m.cpu, to = m.cycles + n;
    while (m.cycles < to) {
      if (ready(m)) return true;
      const iWas = cpu.i;
      m.dmaWait();
      const cycles = cpu.step();
      m.icount++;
      if (cpu.jammed) return false;
      m.advance(cycles);
      if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
      if (m.nmiDue()) m.advance(m.takeNmi());
    }
    return ready(m);
  };
  const go = (key: string | null): { m: C64; cart: Cart; way: CartWay } | null => {
    const m = new C64(roms), cart = new Cart(image);
    m.ram.set(POWER_ON);
    m.attachCart(cart);
    m.reset();
    if (until(m, CART_MENU)) return { m, cart, way: { key: null } };
    const at = key ? C64_KEYS[key] : null;
    if (!at) return null;
    m.input.keys[at[0]] |= 1 << at[1];
    const got = until(m, CART_KEY);
    m.input.keys[at[0]] &= ~(1 << at[1]);
    return got || until(m, CART_AFTER) ? { m, cart, way: { key } } : null;
  };
  // (the key that did it before first: when it does not now, with other ROMs, the keys are tried again)
  const first = known ? known.key : CART_MENU_KEY[image.hw] ?? CART_KEYS[0];
  for (const key of [first, ...CART_KEYS.filter(k => k !== first)]) {
    const r = go(key);
    if (r) { cartWays.set(image, r.way); return r; }
  }
  cartWays.set(image, 'none');
  return null;
}

/** A file of the program's that the whole C64 loads as a C64 does, LOAD typed at READY (AsmC64Options.load): from a
 *  tape (the .tap, the pulse it is wound to and the pulse after the file), or from a disk. */
export type AsmC64Load = AsmC64TapeLoad | AsmC64DiskLoad;
export interface AsmC64TapeLoad { tap: Uint8Array; at: number; to: number }
/**
 * A file the KERNAL loads from the disk in drive 8, LOAD"name",8,1 typed at READY: a file that starts itself as it
 * loads (it loads over the system's vectors: BASIC's main loop goes through $0302 when the LOAD is done, the KERNAL
 * through the STOP vector for each byte of it). `disk`: the image the file is loaded from (the one in the drive as the
 * run starts: the mounted disk, or a copy of it with the file written again from the project's bytes); `name`: the
 * file's name there, in PETSCII with no padding, and `shown`, as a directory shows it; `blocks`: its blocks, which say
 * how long the load may take; `end`: the address after its last byte, where the KERNAL's LOAD ends.
 */
export interface AsmC64DiskLoad { disk: Uint8Array; name: Uint8Array; shown: string; blocks: number; end: Addr }

/** What a run in the whole C64 needs: VICE's ROMs (with the 1541's DOS ROM for a disk), and a disk for drive 8. The
 *  re-assembler's program (reasm-debug.ts) has more: `also`, the files it has besides the PRG (each put in RAM where
 *  it loads, later over earlier); `port` and `io`, $01 and the I/O the program starts in when they are not READY's
 *  (set as its first instruction is about to run); `resume`, a machine to go on from where it was (a VICE snapshot's:
 *  nothing is typed, the `also` files' bytes are put in its RAM, not the program's PRG, which its RAM has as the run
 *  left it, and it stands at the snapshot's PC). */
export interface AsmC64Options {
  roms: Roms; disk?: Uint8Array | null;
  also?: readonly { load: Addr; bytes: Uint8Array }[];
  port?: number | null; io?: StartIo | null;
  resume?: MachineState | null;
  /** with `resume`: the SID's registers as the snapshot has them last written (a snapshot's machine has none) */
  sid?: Uint8Array | null;
  /** The SIDs it has besides the one at $d400, where each is ($d420-$d7e0, $de00-$dfe0; two at most). Missing: those
   *  the program's music is for (programSids: a .sid's header, SidTracker's own player), so that a tune for two SIDs
   *  has both. An empty list: only the one a C64 has, where such a tune's second SID is a mirror of the first. */
  sids?: readonly Addr[] | null;
  /** with `resume`: the picture the screen had (a Mimir snapshot's, VIC_SCREEN's size, a colour a pixel), for the part
   *  of the frame the beam has drawn already: else it is black until the VIC draws it again */
  picture?: Uint8Array | null;
  /** a tape (.tap) for the datasette, PLAY held down, wound to pulse `at` (missing: its start): a program that goes
   *  on loading from tape finds it there. It is put in as the program is about to run its first instruction. */
  tape?: { tap: Uint8Array; at?: number } | null;
  /** The program's file is on this tape (.tap), a KERNAL file that starts itself as it loads (it loads over the
   *  system's vectors: a tape's boot file whose loader takes over through the STOP vector while the KERNAL is still
   *  reading it). The C64 loads it as a C64 does: LOAD typed at READY with the datasette at `at`, PLAY down; the
   *  KERNAL reads the tape's pulses, and the machine stands where the first instruction of the file's bytes is about
   *  to run, in the middle of the KERNAL's LOAD, the tape where it then is. A file that loads and does not start
   *  itself is started as any other (RUN, or SYS and its start), the tape after it. `to`: the pulse after the file,
   *  which says how long the load may take (the tape's time from `at` to there, and half a minute). */
  load?: AsmC64Load | null;
  /** a cartridge in the expansion port: the C64 is powered on with it and started from its reset (nothing is typed),
   *  and stands where the first instruction of the cartridge's ROM is about to run. One attached beside the program
   *  (AsmC64Cart.attached) is taken to READY first, past its start menu, and the program is started there as with
   *  nothing in the port (RUN or SYS typed, or its file loaded); when it does not get to READY, or the start is left
   *  to it (AsmC64Cart.own), the C64 stands at the cartridge's reset with the program in memory. */
  cart?: AsmC64Cart | null;
}

/** What a run in the whole C64 takes of a program: its PRG, the bytes that are its own, where it starts and how (RUN
 *  for a BASIC line, else SYS), its names. An Assembler's check (AsmCheck) is one. */
export interface AsmC64Program {
  ok: boolean;
  entry: Addr | null;
  entryFrom: AsmCheck['entryFrom'];
  asm: Pick<AssembleResult, 'prg' | 'written' | 'sids'>;
  check: ScriptCheck;
}

/** A stop in the drive's code met (AsmC64.driveHit): `pc`, its address in the drive's memory. `late` 0: the drive's CPU
 *  stands at it, before its instruction. Otherwise the drive could not be held there (the C64 was in the middle of an
 *  instruction that reads or writes the serial bus, and the past is not kept to set it back before that instruction):
 *  the drive's cycles run since. */
export interface DriveHit {
  pc: number; late: number;
  /** a step of the drive's alone ended there (driveStep), not a stop in its code met */
  step: boolean;
}

/** A snapshot of the whole C64 (AsmC64.snapshot): the machine it is of and its state then, the C64's cycles since the
 *  program started and the instructions run when it was taken, the PC there, and its place in the past kept then
 *  (null: none was kept). The one who has it keeps it; AsmC64.restore puts the machine back as it has it. */
export interface C64Snapshot {
  readonly of: AsmC64;
  readonly state: Memento;
  readonly cycles: number; readonly n: number; readonly pc: Addr;
  readonly mark: PastMark | null;
}

export class AsmC64 {
  readonly m: C64;
  readonly cpu: Cpu;
  /** the program's labels by address (the debugger's names), its lines */
  check: ScriptCheck;
  /** (the debugger's: the code running is the program's, or the ROMs') */
  readonly inScript = true;
  /** how it ended: only a JAM ends it (null: it goes on) */
  end: ScriptEnd | null = null;
  /** the address of the instruction run last */
  at: Addr;
  /** what was typed at READY to start it ('': nothing, it goes on from a snapshot) */
  readonly typed: string;
  /** the program started itself as the KERNAL loaded its file from tape or disk (AsmC64Options.load): the machine
   *  stands in the middle of that LOAD, or where BASIC went on after it through its vector at $0302 */
  byLoad = false;
  /** the KERNAL could not load the program's file from its tape or disk (why, in words): the machine is one that has the
   *  program put in memory and started instead (reasmC64); null: it was not tried, or went well */
  loadFailed: string | null = null;
  /** where its start's return into BASIC is on the stack */
  private readonly startS: number;
  private readonly c0: number;
  private readonly i0: number;
  /** the instruction count the program started at, and the one the writes were last marked at (wroteAt, freshAt) */
  private readonly w0: number;
  private wmark: number;
  private readonly t0 = Date.now();
  /** each JSR whose return address is on the stack, by the stack pointer before it: the instructions run before it
   *  (where a step back out of the routine goes: outBack) */
  private readonly frames = new Map<number, number>();
  /** the interrupts taken whose return address is on the stack, by the stack pointer before each: the instructions
   *  run before the instruction it was taken after */
  private readonly ints = new Map<number, number>();
  /** with a cartridge: where each of those JSRs was, and the instruction each interrupt came before, as the listing has
   *  it (here()): the bank that was in then may be another than the one that is in now */
  private readonly from: Uint32Array | null = null;
  /** the VIC that draws the picture, taken along with the run cycle by cycle */
  private readonly drawer: VicBeam;
  /** takes a collision the drawing VIC found (VicBeam.collided): its flag of $D019 into the C64's VIC */
  private readonly touched: (flag: number, at: number) => void;
  /** the frame the VIC is drawing: the cycle it started in (line 0, cycle 0), and the writes to its registers and
   *  bank since, each with its cycle (counted as the C64's), for the marks of the writes */
  private frameAt = 0;
  private writes: VicWrite[] = [];
  private lastLine = -1;
  /** the last frame drawn whole: the cycle it started in and the writes made in it (vicWrites) */
  private lastFrameAt = 0;
  private lastWrites: VicWrite[] | null = null;
  /** the VIC's registers (VIC_REG_COUNT, as the program wrote them) and its bank (at VIC_BANK) as the frame the VIC is
   *  drawing began, and as the last one drawn whole began (vicRegsAt); the first frame's are those the run started
   *  with (the writes made in it before the run are not known) */
  private startRegs = new Uint8Array(VIC_BANK + 1);
  private lastStartRegs: Uint8Array | null = null;
  /** the last frame drawn whole, and how many were (the drawer's own count: those it finished in a write too) */
  private frame: VicScreen | null = null;
  drawn = 0;
  /** each interrupt taken since the program started, on the raster (Raster time, asm-raster.ts) */
  readonly raster: RasterLog;
  /** what the VIC took of each raster line of this frame and the one before (vicLines) */
  private readonly lines = new VicLineLog();
  /** what the CPU and the VIC did in each cycle of this frame and the one before (vicCycles), kept while `cyclesOn`.
   *  Not of the machine's state: going back in time leaves it (`foreign`), and it lets go of what it has when the
   *  clock goes another way */
  private readonly cyc = new CycleLog();
  private cycOn = false;
  /** Each cycle of the run is kept for vicCycles (the C64 screen's Cycles view). Off (as a C64 starts): nothing is
   *  kept (keeping them takes a third more of the time a run takes). Turned on, the cycles are kept from the next instruction on. A C64 set back
   *  in time has it as it was then: set it again. */
  get cyclesOn(): boolean { return this.cycOn; }
  set cyclesOn(on: boolean) {
    if (on === this.cycOn && (this.drawer.cycles != null) === on) return;
    this.cycOn = on;
    this.drawer.cycles = on ? this.cyc : null;
    this.cyc.reset();
  }
  /** where the time goes since the program started (or Reset): the cycles at each address (Profile, asm-profile.ts) */
  readonly profile: Profile;
  /** what ran in RAM (the re-assembler's debugger, reasm-debug.ts): at each address an instruction started at, its
   *  opcode with $100 over it (0: none ran there); null: not kept. What ran in a ROM or the I/O is not counted. */
  cover: Uint16Array | null = null;
  /** the last instructions that ran, with the registers each was about to run with, and the interrupts taken before
   *  them (run-trace.ts); null: not kept */
  trace: RunTrace | null = null;
  /** the bytes the program's sources write: an instruction there (RAM, not a ROM over it) is the program's own */
  private written: Uint8Array;
  /** the cartridge in the expansion port (null: none), where the listing has its banks, and the RAM that is the
   *  program's own beside it */
  readonly cart: Cart | null;
  private readonly bases: ReadonlyMap<number, { lo: Addr; hi: Addr; ultimax?: Addr }> | null = null;
  private readonly ramOwn: Uint8Array | null = null;
  /** the cartridge in the port is not the program's own but one attached beside it (AsmC64Cart.attached): what it is,
   *  in words; null: no cartridge, or the program's */
  readonly attached: string | null = null;
  /** How an attached cartridge's C64 started. 'ready': it was taken to READY (`cartWay`: the key pressed in its start
   *  menu) and the program started there as from READY (`typed`); 'own': the start was left to the cartridge
   *  (AsmC64Cart.own); 'stuck': nothing got it to READY. In the last two the C64 stands at the cartridge's reset, or at
   *  READY (`atReady`) when the cartridge does not take the reset, the program in memory and nothing typed. Null: no
   *  cartridge attached. */
  readonly cartStart: 'ready' | 'own' | 'stuck' | null = null;
  readonly cartWay: CartWay | null = null;
  /** an attached cartridge left the start to the C64: the machine stands at READY, not in the cartridge's ROM */
  atReady = false;
  /** How the attached cartridge's C64 started, in words for a debugger's notes (null: none attached). Taken to READY:
   *  `Action Replay V5 (ar.crt) attached, F3 pressed in its start menu`, to go with what was typed there; else the
   *  whole start: `from the reset of … attached to the C64 …, the program in memory and nothing typed`. */
  cartHow(): string | null {
    const c = this.attached;
    if (!c || !this.cartStart) return null;
    if (this.cartStart === 'ready') return `${c} attached${this.cartWay?.key ? `, ${this.cartWay.key} pressed in its start menu` : ''}`;
    const stands = this.atReady ? 'the C64 at READY with' : 'from the reset of';
    return this.cartStart === 'own' ? `${stands} ${c}, attached to the C64 with the start left to it: the program in memory and nothing typed`
      : `${stands} ${c}, attached to the C64, which did not get to READY: the program in memory and nothing typed`;
  }
  /** where the listing has the instruction run last (`at`, or its bank address in a cartridge's bank: here()) */
  atHere: Addr;
  /** the 1541's DOS ROM (null: the ROMs have none, and no disk can go in) */
  private readonly driveRom: Uint8Array | null;
  /** the disk image in drive 8, or the one going in (changeDisk); null: none */
  diskIn: Uint8Array | null;
  /** the tape (.tap) in the datasette, or the one going in (changeTape); null: none */
  tapeIn: Uint8Array | null;
  /** a tape going into the datasette (changeTape): the datasette with it, and the C64's cycle it is in at */
  private tapeDue: { d: Datasette; at: number } | null = null;
  /** what the drive and the datasette did since the program started, and the KERNAL's loads (the timeline under the
   *  screen); null until the program starts */
  media: MediaLog | null = null;
  /** the squares of its screen that are watched (spec 13.2g; setScreenStops): a stop one of them makes is its `hit`,
   *  for a run to find after the instruction. The machine's own: it goes back in time with it. */
  readonly screens: ScreenWatch;
  /** (the instruction running wrote memory: the squares' bytes are looked at after it) */
  private wrote = false;
  /** the run's past kept, so that the machine can be set back in time (keepPast; null: it is not kept) */
  past: C64Past | null = null;
  /** told of each thing done again to a machine set back in time as it runs on (C64Past.due): a debugger's own, as the
   *  disk or the tape it shows mounted, follows */
  onRedo: ((i: PastInput) => void) | null = null;
  /** told when a machine set back in time has something else done to it than was done then (a key, a byte set): what
   *  was recorded after where it stands is let go, the run is a new one from there (C64Past.note) */
  onNewRun: (() => void) | null = null;
  /** what the machine has that is not its own (the program's check, the ROMs, the disk and tape images it was given):
   *  left as it is when the machine is set back */
  private readonly foreign = new WeakSet<object>();
  /** a debugger's stops in the drive's code (setDriveStops) and the one met. Not the machine's own state: a step back
   *  leaves them as they are (`foreign`). `quiet`: no stop holds, as the past is run again. */
  private readonly ds: { stops: Uint8Array; n: number; hit: DriveHit | null; quiet: boolean; stepping: boolean } = { stops: new Uint8Array(0x10000), n: 0, hit: null, quiet: false, stepping: false };

  /** the SIDs that make the sound, the one at $d400 first and one for each of `sids` (sound; none: no sound is made),
   *  and whether the time the machine runs is heard (takeSound). Not the machine's own state: the chips only listen,
   *  and going back in time leaves them (`foreign`); they then read their registers from the machine's as they are
   *  there (quietly). */
  private readonly snd: { chips: SidChip[]; heard: boolean } = { chips: [], heard: false };
  /** the SIDs it has besides the one at $d400: where each is (AsmC64Options.sids), and those its program's music is for */
  readonly sids: readonly Addr[]; readonly musicSids: readonly Addr[];

  constructor(c: AsmC64Program, o: AsmC64Options) {
    if (!c.ok || c.entry == null) throw new Error('The program does not assemble in Mimir, so it cannot run in the C64.');
    let m: C64 | null;
    // (a cartridge attached beside the program: the C64 at READY with it, past its start menu, where the program is
    // started as with nothing in the port)
    const synced = o.cart?.attached && !o.cart.own && !o.resume ? cartAtReady(o.roms, o.cart.image) : null;
    if (o.cart) {
      this.bases = o.cart.bases; this.ramOwn = o.cart.ram ?? new Uint8Array(0x10000); this.from = new Uint32Array(0x100);
      this.attached = o.cart.attached ?? null;
      if (this.attached) this.cartStart = synced ? 'ready' : o.cart.own ? 'own' : 'stuck';
      if (synced) { m = synced.m; this.cart = synced.cart; this.cartWay = synced.way; }
      else {
        // a C64 powered on with the cartridge in its port: its reset runs the KERNAL's start-up, which finds the
        // cartridge (CBM80 at $8004), or the cartridge's own reset vector does (Ultimax)
        m = new C64(o.roms);
        m.ram.set(POWER_ON);
        this.cart = new Cart(o.cart.image);
        m.attachCart(this.cart);
        m.reset();
      }
    } else { m = readyC64(o.roms); this.cart = null; }
    // (the start is the cartridge's: from its reset, nothing typed)
    const byCart = !!o.cart && !synced;
    if (!m) throw new Error('The C64 did not start with these ROMs: a run in the whole C64 needs the ROM files of VICE (Settings → Toolchain).');
    this.profile = new Profile(c.asm.written.length);
    const tapeLoad = o.load && 'tap' in o.load ? o.load : null, diskLoad = o.load && 'disk' in o.load ? o.load : null;
    // (a file the KERNAL loads from the disk: the image it is loaded from is the one in the drive)
    const inDrive = diskLoad?.disk ?? o.disk;
    if (inDrive) {
      if (!o.roms.drive) throw new Error('The ROMs have no 1541 DOS ROM, so the disk cannot be used: it is with VICE (Settings → Toolchain).');
      m.attachDrive(ranKept(driveWith(o.roms.drive, inDrive)));
    }
    // (a snapshot's machine: its RAM, registers, VIC and CIAs as they were saved)
    if (o.resume) { m.restore(o.resume); if (o.sid) m.sidRegs.set(o.sid.subarray(0, m.sidRegs.length)); }
    // (more SIDs than the C64's own, for a tune made for them)
    this.musicSids = programSids({ mem: c.check.mem, written: c.check.written, sids: c.asm.sids });
    this.sids = (o.sids ?? this.musicSids).filter(isPsidAddress).slice(0, MORE_SIDS_MAX);
    if (this.sids.length) m.setExtraSids(this.sids);
    this.m = m; this.cpu = m.cpu; this.check = c.check;
    this.driveRom = o.roms.drive ?? null;
    // (the disk the host mounted is the one it knows the drive's by, also when the drive has a copy with the file
    // written again)
    this.diskIn = o.disk ?? diskLoad?.disk ?? null;
    this.tapeIn = tapeLoad?.tap ?? o.tape?.tap ?? null;
    this.written = c.asm.written;
    for (const x of [this.ds, this.ds.stops, this.snd, c.check, c.asm.written, o.roms.basic, o.roms.kernal, o.roms.chargen, o.roms.drive, o.cart?.bases, this.ramOwn, this.diskIn, inDrive, this.tapeIn]) if (x) this.foreign.add(x);
    // the VIC that draws the picture, from where the beam is now with the registers as they are: before each write to
    // memory it does its own of that cycle, and it takes each write to its registers in the cycle it is made in
    this.frameAt = m.cycles - (m.vic.line * LINE_CYCLES + m.vic.lineCycle);
    // (the registers as written: $D012 is the raster interrupt's line, which Sindri keeps as the compare)
    this.startRegs.set(m.vic.regs.subarray(0, VIC_REG_COUNT)); this.startRegs[0x12] = m.vic.compare & 0xff; this.startRegs[VIC_BANK] = m.vicBank;
    const regs = new Uint8Array(VIC_BANK + 1);
    regs.set(m.vic.regs.subarray(0, 0x40)); regs[VIC_BANK] = m.vicBank;
    // (a VICE snapshot says what its VIC was in: an opened border, the line buffer, the sprites on their way)
    const z = o.resume?.vic.screen;
    const carry: VicCarry | null = z ? {
      vborder: z.vborder, mainBorder: z.mainBorder, display: !z.idle, rc: z.rc, vmlCode: z.screen, vmlColor: z.colors, pcByte: 0xff,
      vc: z.vc, vcbase: z.vcbase, vmli: z.vmli, den: z.den,
      sprites: { dma: z.sprites.dma, display: z.sprites.display, exp: z.sprites.flop, mc: Uint8Array.from(z.sprites.mc), mcBase: Uint8Array.from(z.sprites.base), ptr: Uint8Array.from(z.sprites.pointer), data: Int32Array.from(z.sprites.data) },
    } : null;
    const drawer = this.drawer = new VicBeam({ ram: m.ram, color: m.color, chars: m.chargen }, regs, { clock: m.cycles, line: m.vic.line, cycle: m.vic.lineCycle }, carry);
    this.foreign.add(this.cyc);
    // (a snapshot's picture above the beam, which was drawn before it was taken)
    if (o.resume && o.picture?.length === drawer.pixels.length) drawer.pixels.set(o.picture);
    this.screens = new ScreenWatch({ ram: m.ram, color: m.color });
    m.onMemWrite = at => { drawer.touch(at); this.wrote = true; };
    // the SIDs that make the sound are given each write to their registers in the cycle it is made in. A machine run
    // again quietly (set back in time) is not heard: the chips take the registers as they then are
    m.onSidWrite = (reg, value, at, chip) => {
      const snd = this.snd, sid = snd.chips[chip];
      if (!sid || this.ds.quiet) return;
      if (snd.heard) sid.write(reg, value, at); else sid.set(reg, value);
    };
    // (the writes kept with the instruction that made each, for the marks of the writes; $d012, $d019 and $d01a for
    // the marks only)
    m.onVicWrite = (reg, value, at, pc, port) => {
      if (reg !== VIC_BANK_REG && reg >= 0x2f) return;
      const ip = this.at, code = m.peek(ip) | (m.peek((ip + 1) & 0xffff) << 8) | (m.peek((ip + 2) & 0xffff) << 16);
      const markOnly = reg === 0x12 || reg === 0x19 || reg === 0x1a;
      this.writes.push({ at, reg: reg === VIC_BANK_REG ? VIC_BANK : reg, value, pc, ins: this.atHere, code, markOnly: markOnly || undefined, ...(port != null ? { port } : {}) });
      if (!markOnly) drawer.write(at, reg === VIC_BANK_REG ? VIC_BANK : reg, value, m.ram[pc & 0xffff]);
    };
    // The sprites' collisions are the drawing VIC's, which has the pixels: a read of $D01E or $D01F gets them as they
    // are in its cycle, and their flags of $D019 (with $D01A, the IRQ) are raised as the VIC finds them (touched, after
    // each instruction), so before a read of $D019 too
    this.touched = (flag, at) => m.collided(flag, at);
    m.onVicRead = (reg, at) => {
      drawer.run(at); drawer.collided(this.touched);
      return reg === 0x19 ? null : drawer.readCollisions(at, reg);
    };
    // (where nothing drives the bus, $DE00-$DFFF with no cartridge and colour RAM's top four bits, the CPU reads the
    // byte the VIC fetched in the first half of the cycle: the drawing VIC's, which fetches as the VIC does)
    m.onOpenBus = at => drawer.openBus(at);
    // (the start's interrupts logged too, then left out: a new log from the program's first instruction)
    this.raster = new RasterLog(m.cycles, m.vic.line, m.vic.lineCycle);
    // the program as LOAD leaves it: the PRG its assembler makes (the gaps between its parts zeros), not over the CPU's
    // port at $0000-$0001
    const prg = c.asm.prg, load = prg && prg.length > 2 ? prg[0] | (prg[1] << 8) : 0;
    let end = 0;
    const put = (at: Addr, bytes: Uint8Array) => {
      const from = Math.max(0, 2 - at);
      m.ram.set(bytes.subarray(from, Math.max(from, 0x10000 - at)), at + from);
    };
    // The re-assembler's files started with SYS are put where they load once the SYS has got to their start, not
    // before it is typed: a file can have its bytes where BASIC and the KERNAL work as the line is typed (an unpacked
    // game from $0326 up has its own bytes over the KERNAL's vectors at $0326-$0333, and the first character printed
    // went through CHROUT's vector into them: the SYS never got to the start). A snapshot's files and a cartridge's
    // are in memory as the machine starts, and a BASIC line is there for RUN to read.
    const held = !!o.also && !o.resume && !byCart && c.entryFrom !== 'basic';
    // The zero page as the LOAD that got the program into memory left it, which RUN and SYS leave alone: on a C64 no
    // program is in memory without one. Above all the device it came from in $ba: a loader of the program's own asks
    // it which drive to send its drive code to (Next Level's silences each drive from 8 to 11 that is not
    // the one in $ba and installs itself in that one: with the 0 the KERNAL's reset leaves there it silenced drive 8
    // and waited for device 0 for ever). From the drive, device 8, as LOAD"*",8,1 leaves it in VICE: the status EOI,
    // the serial bus's flags and last bytes, the name's length and where BASIC kept it (the top of its strings), file
    // 1 on channel $60, and the start BASIC gave the KERNAL; from a tape with no disk in the drive, device 1 alone. Put
    // before the program's files, so that a file with bytes of its own there keeps them.
    if (!o.resume && !byCart && !o.load) {
      if (o.tape && !o.disk) m.ram[0xba] = 1;
      else {
        const basic = o.also?.find(f => f.load === 0x0801)?.bytes, bytes = prg && prg.length > 2 ? prg : basic ?? o.also?.[0]?.bytes;
        m.ram[0x90] = 0x40; m.ram[0x94] = 0x40; m.ram[0x95] = 0xff; m.ram[0xa3] = 0x40;
        if (bytes?.length) m.ram[0xa4] = bytes[bytes.length - 1];
        m.ram[0xb7] = 1; m.ram[0xb8] = 1; m.ram[0xb9] = 0x60; m.ram[0xba] = 8;
        m.ram[0xbb] = 0xff; m.ram[0xbc] = 0x9f; m.ram[0x9fff] = 0x2a;
        m.ram[0xc3] = 0x01; m.ram[0xc4] = 0x08;
      }
    }
    // (a snapshot's machine has the program in its memory as the run left it: a build put over it would take back what
    // the run counted and wrote into the program's own bytes; the re-assembler's files are, which carry its patches)
    if (prg && prg.length > 2) { if (!held && !o.resume) put(load, prg.subarray(2)); end = Math.min(0x10000, load + prg.length - 2); }
    // (the re-assembler's other files, each where it loads)
    let basicEnd = load === 0x0801 ? end : 0;
    for (const f of o.also ?? []) { if (!held) put(f.load, f.bytes); if (f.load === 0x0801) basicEnd = Math.min(0x10000, f.load + f.bytes.length); }
    // a snapshot's machine goes on from where it was: nothing is typed, its PC is the debugger's start
    if (o.resume) {
      this.typed = '';
      this.startS = -8;
      // (the count from 1: a byte never written has 0)
      m.icount++;
      this.c0 = m.cycles; this.i0 = m.icount; this.at = this.atHere = this.cpu.pc;
      this.w0 = this.wmark = m.icount;
      this.putTape(o);
      this.startMedia();
      return;
    }
    // a cartridge: from the reset on to the first instruction of its ROM
    if (byCart) {
      this.typed = '';
      this.startS = -8;
      m.icount++;
      this.c0 = m.cycles; this.i0 = m.icount; this.at = this.atHere = this.cpu.pc;
      const inCart = () => { const k = m.map[this.cpu.pc >> 8]; return k === ROML || k === ROMH; };
      // (one attached beside the program that does not take the reset, a freezer that waits for its button: the C64
      // starts as it does with nothing in the port, and stands where the KERNAL waits for a key at READY)
      const atReady = () => !!this.attached && this.cpu.pc === READY_WAIT && m.map[READY_WAIT >> 8] === 3;
      while (!inCart()) {
        if (atReady()) { this.atReady = true; break; }
        if (m.cycles - this.c0 > START_CYCLES) throw new Error(`The cartridge did not start: ${START_CYCLES / PAL_CLOCK} seconds of the C64's time after its reset the CPU had not run an instruction of the cartridge's ROM (it was at $${h4(this.cpu.pc)}). The KERNAL starts a cartridge that has CBM80 at $8004, an Ultimax cartridge has the reset vector itself.`);
        if (!this.step()) throw new Error(`The C64 jammed at $${h4(this.at)} before the cartridge started.`);
      }
      this.frames.clear(); this.ints.clear();
      this.c0 = m.cycles; this.i0 = m.icount;
      this.raster = new RasterLog(m.cycles, m.vic.line, m.vic.lineCycle);
      this.profile.reset();
      this.w0 = this.wmark = m.icount;
      this.putTape(o);
      this.startMedia();
      return;
    }
    // a file that starts itself as it loads from tape or disk: LOAD typed at READY, the KERNAL reading the tape's
    // pulses or taking the file from the drive over the serial bus, on until an instruction of the file's bytes is
    // about to run, or READY is back (the file loaded and did not start)
    let loaded = false;
    if (o.load && !byCart) {
      const text = (s: string) => [...s].map(ch => ch.charCodeAt(0));
      let limit = LOAD_SPARE, d: Datasette | null = null, keys: number[], line = 'LOAD';
      if (tapeLoad) {
        const pulses = tapPulses(tapeLoad.tap);
        d = new Datasette(settle(pulses));
        for (let i = Math.max(0, tapeLoad.at); i < Math.min(tapeLoad.to, pulses.length); i++) limit += pulses[i];
        d.seek(tapeLoad.at);
        m.tape = d;
        d.motor = (m.ddr & m.port & 0x20) === 0;
        keys = [...text('LOAD'), 0x0d];
      } else {
        // (the KERNAL's own serial LOAD takes about 400 bytes a second: a second for each block is well over it; a
        // byte of the name that typing does not give back is typed as ?, which the drive takes for any character)
        limit += diskLoad!.blocks * PAL_CLOCK;
        keys = [...text('LOAD"'), ...[...diskLoad!.name].map(b => (TYPED_BACK[b] ? b : 0x3f)), ...text('",8,1'), 0x0d];
        line = `LOAD"${diskLoad!.shown}",8,1`;
      }
      // (the keyboard's buffer holds ten keys: the line's next ten each time the screen editor has taken the last)
      const feed = () => { const n = Math.min(10, keys.length); m.ram.set(keys.splice(0, n), 0x0277); m.ram[0xc6] = n; };
      feed();
      m.icount++;
      this.c0 = m.cycles; this.i0 = m.icount; this.at = this.atHere = this.cpu.pc;
      const own = () => { const pc = this.cpu.pc; return m.map[pc >> 8] <= 1 && !!this.written[pc]; };
      const waits = () => this.cpu.pc === READY_WAIT && m.ram[0xc6] === 0;
      const ready = () => waits() && !keys.length && m.cycles - this.c0 > PAL_CLOCK;
      while (!own() && !ready()) {
        if (keys.length && waits()) feed();
        if (m.cycles - this.c0 > limit) throw new Error(`the KERNAL had not loaded it after ${Math.round(limit / PAL_CLOCK)} seconds of the C64's time (it was at $${h4(this.cpu.pc)}${d ? `, the tape at pulse ${d.pos}` : ''})`);
        if (!this.step()) throw new Error(`the C64 jammed at $${h4(this.at)} as the KERNAL loaded it`);
      }
      // (READY back after a LOAD from the disk: the file is in memory when the KERNAL's LOAD ended after its last byte
      // with no error, else the drive did not have it, or the load broke off)
      if (diskLoad && !own()) {
        const end = m.ram[0xae] | (m.ram[0xaf] << 8), st = m.ram[0x90];
        if (end !== (diskLoad.end & 0xffff) || (st & 0xbf)) throw new Error(`${line} at READY did not get it into memory (the KERNAL's LOAD ended at $${h4(end)} with the status $${h2(st)}: the file ends at $${h4(diskLoad.end & 0xffff)})`);
      }
      if (own()) {
        this.typed = line;
        this.byLoad = true;
        this.startS = -8;
        this.frames.clear(); this.ints.clear();
        this.c0 = m.cycles; this.i0 = m.icount;
        this.raster = new RasterLog(m.cycles, m.vic.line, m.vic.lineCycle);
        this.profile.reset();
        this.w0 = this.wmark = m.icount;
        this.startMedia();
        return;
      }
      loaded = true;
    }
    // a BASIC program's end, where LOAD puts it: RUN keeps its variables after the program
    if (basicEnd) for (const p of [0x2d, 0x2f, 0x31, 0xae]) { m.ram[p] = basicEnd & 0xff; m.ram[p + 1] = (basicEnd >> 8) & 0xff; }
    // started as from READY: RUN for its BASIC line, else SYS and its start; stopped where its first instruction is
    const line = asmStartLine(c);
    this.typed = loaded ? `${diskLoad ? `LOAD"${diskLoad.shown}",8,1` : 'LOAD'}, then ${line}` : line;
    const keys = [...`${line}\r`].map(ch => (ch === '\r' ? 0x0d : ch.charCodeAt(0)));
    m.ram.set(keys, 0x0277); m.ram[0xc6] = keys.length;
    m.icount++;
    this.c0 = m.cycles; this.i0 = m.icount; this.at = this.atHere = this.cpu.pc;
    while (this.cpu.pc !== c.entry) {
      if (m.cycles - this.c0 > START_CYCLES) throw new Error(`The program did not start: ${this.typed} was typed at READY, and after ${START_CYCLES / PAL_CLOCK} seconds of the C64's time it had not got to $${h4(c.entry)} (it was at $${h4(this.cpu.pc)}).`);
      if (!this.step()) throw new Error(`The C64 jammed at $${h4(this.at)} before the program started.`);
    }
    // a start with SYS: the files' bytes now, so that none of them is what BASIC and the KERNAL wrote as the line was
    // typed (READY. and the SYS line on the screen, the keyboard's buffer), as Sindri's own start puts them back; then
    // $01 and the I/O it starts in
    // (not the stack in use, which holds the SYS's return into BASIC)
    if (held && o.also) {
      const used = 0x101 + this.cpu.s, stack = m.ram.slice(used, 0x200);
      if (prg && prg.length > 2) put(load, prg.subarray(2));
      for (const f of o.also) put(f.load, f.bytes);
      m.ram.set(stack, used);
    }
    if (o.io) applyIo(m, o.io);
    if (o.port != null) m.write(1, o.port & 0xff);
    this.frames.clear(); this.ints.clear();
    this.startS = this.cpu.s;
    this.c0 = m.cycles; this.i0 = m.icount;
    this.raster = new RasterLog(m.cycles, m.vic.line, m.vic.lineCycle);
    this.profile.reset();
    this.w0 = this.wmark = m.icount;
    this.putTape(o);
    this.startMedia();
  }

  /** the log of the drive's and the datasette's work from the program's start (media) */
  private startMedia(): void {
    const ml = this.media = new MediaLog(this.c0), m = this.m;
    // (what the CPU reads of the CIAs: a load's bytes, followed to where they are stored)
    m.onCiaRead = a => ml.flow.ciaRead(m, a);
    ml.diskIs(m.drive?.disk, this.diskIn);
    ml.tapeIs(m.tape, this.tapeIn);
    ml.sample(m);
  }

  /** the tape into the datasette with PLAY down, wound to where it is to go on (the motor as $01 has it now) */
  private putTape(o: AsmC64Options): void {
    // (a file the KERNAL loaded from the tape: the tape is in already, where the load left it)
    if (!o.tape || (o.load && 'tap' in o.load)) return;
    const m = this.m, d = new Datasette(settle(tapPulses(o.tape.tap)));
    d.seek(o.tape.at ?? 0);
    m.tape = d;
    d.motor = (m.ddr & m.port & 0x20) === 0;
  }

  /** The 1541 on the serial bus (null: none), caught up with the C64: its CPU where a real drive's would be at the
   *  C64's cycle now (it runs behind the C64, up to a raster line), so that the two are read side by side. The drive
   *  runs the same instructions as it would have, only now. */
  driveCaughtUp(): NonNullable<C64['drive']> | null {
    const d = this.m.drive, ds = this.ds;
    // (held at a stop that was said: it stays there until the C64 runs on, whatever the stops are now)
    if (d && ds.hit && !ds.hit.late && d.stopHit >= 0) return d;
    if (d) {
      const st = ds.n ? ds.stops : null;
      if (d.stops !== st) d.stops = st;
      this.m.syncDrive();
      // (it got to a stop of its own on the way: it stands there, a little behind the C64, and that is said)
      if (d.stopHit >= 0 && !ds.hit) { ds.hit = { pc: d.stopHit, late: 0, step: d.stopStep }; ds.stepping = false; d.stepIn = -1; }
    }
    return d;
  }

  /**
   * The stops in the drive's code: a debugger's breakpoints there, addresses of the drive's own memory (its RAM with
   * the code a loader sent it, its DOS ROM). step() runs no instruction of the C64's when the drive's CPU gets to one
   * first: the drive stands before the instruction there, the C64 before its own, and driveHit says which stop
   * (runUntil and runFor then return 'stopped'). The drive is caught up with the C64 before each of the C64's
   * instructions for it, and held where it gets to a stop; it may stand a few cycles behind the C64 there, as it runs
   * behind it anyway. A stop it gets to in the middle of a C64 instruction that reads or writes the serial bus cannot
   * hold it (the C64 needs the drive at that cycle): with the past kept, the C64 is set back before that instruction
   * and the drive run on to the stop alone, so it stands at it with the C64's instruction still to run, a few cycles
   * ahead of the C64, where nothing the C64 does has reached it yet; with no past kept, the stop is said late
   * (DriveHit.late), the drive past it. The next step lets the drive go.
   */
  setDriveStops(at: Iterable<number>): void {
    const ds = this.ds;
    ds.stops.fill(0); ds.n = 0;
    for (const a of at) if (!ds.stops[a & 0xffff]) { ds.stops[a & 0xffff] = 1; ds.n++; }
  }
  /** the stop in the drive's code the last step met (null: none): it ran no instruction of the C64's, unless `late` */
  get driveHit(): DriveHit | null { return this.ds.hit; }

  /**
   * A step of the drive's alone, asked for: the 1541's CPU runs one instruction (or takes an interrupt) and is held
   * before the next, as at a stop in its code, with the C64 following in time. Run on after it (runUntil(null), a few
   * instructions of the C64's at the most) until driveHit says the step is done (`step`): the C64 runs only as far as
   * the drive's instruction needs it to, and not at all where the drive stands behind it or, set back before an
   * instruction that reads or writes the serial bus, has cycles left before the C64's access. A stop in the drive's
   * code is met first where the instruction the drive stands at is not the one it was held at. False: no drive, or
   * the run has ended.
   */
  driveStep(): boolean {
    const d = this.m.drive;
    if (!d || this.end) return false;
    this.ds.stepping = true;
    d.stepIn = 1;
    return true;
  }

  /** the past run again (a step back, a time gone to): no stop in the drive's code holds, and none is met after it */
  private quietly<T>(f: () => T): T {
    const ds = this.ds;
    ds.quiet = true;
    try { return f(); }
    finally { ds.quiet = false; this.syncSids(); ds.hit = null; ds.stepping = false; this.screens.hit = null; const d = this.m.drive; if (d) { d.stopHit = -1; d.stopMissed = -1; d.stepIn = -1; } }
  }

  /** the chips that make the sound take their registers as the machine has them now */
  private syncSids(): void {
    const m = this.m;
    this.snd.chips.forEach((c, i) => c.sync(i ? m.extraSids[i - 1].regs : m.sidRegs, m.cycles));
  }

  /**
   * The sound of the machine made from now on (spec 13.2m): a SID that is given the program's writes to $d400-$d418
   * as they are made and makes `rate` samples a second of them, as the `model` sounds (SidChip), and one more for each
   * of its other SIDs (`sids`). It starts from the registers as they are (a tune that is playing goes on at its next
   * note). null: no sound is made, which costs nothing. The chips only listen: the machine runs the same with them
   * and without.
   */
  sound(o: { rate: number; model?: SidModel } | null): void {
    const snd = this.snd, one = snd.chips[0];
    if (!o) { snd.chips = []; return; }
    if (one && one.rate === o.rate) { if (o.model && one.model !== o.model) for (const c of snd.chips) c.setModel(o.model); return; }
    snd.chips = [0, ...this.sids].map(() => new SidChip({ rate: o.rate, model: o.model, at: this.m.cycles }));
    this.syncSids();
    snd.heard = false;
  }
  /** the model of the SIDs that make the sound (null: no sound is made) */
  get soundModel(): SidModel | null { return this.snd.chips[0]?.model ?? null; }

  /**
   * The samples of the sound for the C64's time gone since they were last taken (-1 to 1, at sound()'s rate), and the
   * time from here on is heard: its writes to the SID are taken in their cycles. `heard` false: none are made for the
   * time gone (null), nor for the time from here on until they are asked for again: a machine that is stepped, or
   * runs at another speed than a C64's, has no sound to play, and the chip only keeps its registers. null with no
   * sound made.
   */
  takeSound(heard = true): Float32Array | null {
    const s = this.takeChips(heard);
    return s && mixSids(s);
  }
  /** As takeSound, for two sides: the first SID to the left and the second to the right, as the SID player and SidTracker
   *  play a tune for two (c64/sid-mix.ts). With one SID they are the same sound (the same array). */
  takeStereo(heard = true): { left: Float32Array; right: Float32Array } | null {
    const s = this.takeChips(heard);
    return s && panSids(s);
  }
  /** each chip's samples for the time gone (takeSound) */
  private takeChips(heard: boolean): Float32Array[] | null {
    const snd = this.snd, chips = snd.chips;
    if (!chips.length) return null;
    const now = this.m.cycles, was = snd.heard;
    snd.heard = heard;
    if (!heard || !was) { for (const c of chips) c.skip(now); return heard ? chips.map(() => new Float32Array(0)) : null; }
    return chips.map(c => { c.run(now); return c.take(); });
  }

  /** a stop in the drive's code passed in the middle of the instruction step() just ran (the C64 read or wrote the
   *  serial bus): the C64 set back before that instruction and the drive run on to the stop, or the stop said late */
  private drivePassed(pc: number, at: number, step: boolean): void {
    const ds = this.ds, p = this.past;
    ds.stepping = false;
    if (p?.canStepBack) {
      ds.quiet = true;
      let back = 0;
      try { back = p.stepBack(1); } finally { ds.quiet = false; this.syncSids(); }
      const d = this.m.drive;
      if (back && d) {
        // (the same instructions as it ran then, to the one the stop is at: the stops before it, in the same
        // instruction of the C64's, were held at before)
        d.stops = ds.n ? ds.stops : null; d.stopMissed = -1; d.stepIn = -1;
        d.holdAt(at);
        ds.hit = { pc: d.stopHit, late: 0, step };
        return;
      }
    }
    const d = this.m.drive;
    if (d) d.stepIn = -1;
    ds.hit = { pc, late: d ? Math.max(1, Math.round(d.cycles - at)) : 1, step };
  }

  /** the tape in the datasette: the pulse it is at, how many it has, and whether the motor runs; null: none */
  get tapeAt(): { pos: number; length: number; motor: boolean } | null {
    const t = this.m.tape;
    return t ? { pos: t.pos, length: t.length, motor: t.motor } : null;
  }

  /**
   * Another disk into drive 8, as a hand changes it (Sindri's Drive.change: the one in it slides out past the write
   * protect sensor, the drive stands empty half a second, the new one slides in), when a game or a demo asks for its
   * next disk or side; null: the disk is taken out, the drive left empty. A C64 that had no drive gets one, with the
   * disk in it. False when the ROMs have no 1541 DOS ROM (nothing changes).
   */
  changeDisk(image: Uint8Array | null): boolean {
    if (image === this.diskIn) return true;
    if (!this.m.drive && image && !this.driveRom) return false;
    this.putDisk(image);
    this.past?.note({ kind: 'disk', image });
    return true;
  }
  private putDisk(image: Uint8Array | null): void {
    const m = this.m;
    if (image) this.foreign.add(image);
    if (!m.drive) {
      if (image) {
        const d = ranKept(driveWith(this.driveRom!, image));
        m.attachDrive(d);
        this.media?.diskIs(d.disk, image);
      }
    } else {
      // (the drive caught up with the C64 first: the change starts now, in its time too)
      m.syncDrive();
      const disk = image ? driveDisk(image).disk : null;
      this.media?.diskIs(disk, image);
      m.drive.change(disk);
    }
    this.diskIn = image;
    this.media?.change('disk', image, m.cycles);
  }

  /**
   * Another tape into the datasette, as a hand changes it: the one in it comes out at once (PLAY up: the sense line
   * goes high), and the new one goes in half a second later, wound to pulse `at`, with PLAY down; null: the tape is
   * taken out, the datasette left empty. The pulse the tape taken out was at is returned (null: none was in), so that
   * it can go back in where it was.
   */
  changeTape(tap: Uint8Array | null, at = 0): number | null {
    const m = this.m, was = m.tape ? m.tape.pos : this.tapeDue ? this.tapeDue.d.pos : null;
    this.putTapeIn(tap, at);
    this.past?.note({ kind: 'tape', tap, at });
    return was;
  }
  private putTapeIn(tap: Uint8Array | null, at: number): void {
    const m = this.m;
    if (tap) this.foreign.add(tap);
    m.tape = null;
    this.tapeDue = null;
    this.tapeIn = tap;
    if (tap) {
      const d = new Datasette(settle(tapPulses(tap)));
      d.seek(at);
      this.tapeDue = { d, at: m.cycles + TAPE_CHANGE };
      this.media?.tapeIs(d, tap);
    }
    this.media?.change('tape', tap, m.cycles);
  }

  /** the tape going in (changeTape) is in once its time has come: PLAY down, the motor as $01 has it now */
  private tapeIntoDatasette(): void {
    const due = this.tapeDue!, m = this.m;
    if (m.cycles < due.at) return;
    this.tapeDue = null;
    m.tape = due.d;
    due.d.motor = (m.ddr & m.port & 0x20) === 0;
  }

  /** the cartridge in the port has a freeze button that works now */
  get canFreeze(): boolean { return !!this.cart?.canFreeze; }
  /** The cartridge's freeze button (Sindri's C64.freeze): the CPU takes its NMI after the instruction it is in, and
   *  the cartridge has the machine from there. False when nothing happens (no freezer, frozen already, or the NMI
   *  line held low). */
  freeze(): boolean {
    if (!this.m.freeze()) return false;
    this.past?.note({ kind: 'freeze' });
    return true;
  }

  /** how many times the C64's reset button was pressed since the program started (reset) */
  resets = 0;
  /**
   * The C64's reset button: its reset line pulled low (Sindri's C64.reset: the processor port all inputs, so every ROM
   * in view, and the CPU at the reset vector), with what else hangs on that line. The two CIAs: their interrupts off
   * and flags gone, their timers stopped, their ports inputs (the VIC back in bank 0). The 1541, whose CPU starts at
   * its own reset vector (a loader's code in the drive is over). And the cartridge in the expansion port, which starts
   * anew: an Action Replay comes with its start menu, a cartridge with CBM80 is started by the KERNAL. RAM stays as
   * it is, so the program is still in memory, and nothing is typed: the KERNAL's start-up ends at READY with nothing
   * in the port (BASIC's cold start zeroes $0801/$0802: SYS starts a program there, RUN finds no line). A jam is over.
   */
  reset(): void {
    this.resetNow();
    this.past?.note({ kind: 'reset' });
  }
  private resetNow(): void {
    const m = this.m;
    for (const cia of [0xdc00, 0xdd00]) {
      m.write(cia + 0x0d, 0x7f); m.write(cia + 0x0e, 0); m.write(cia + 0x0f, 0);
      m.write(cia + 2, 0); m.write(cia + 3, 0);
    }
    m.cia1.icr = 0; m.cia2.icr = 0;
    if (m.drive) { m.syncDrive(); m.drive.reset(); }
    m.reset();
    this.cpu.jammed = false; this.end = null;
    this.frames.clear(); this.ints.clear();
    this.atReady = false;
    this.resets++;
  }

  /** a joystick's switches held: bit 0 up, 1 down, 2 left, 3 right, 4 fire; port 2 is the one most games read */
  setJoy(port: 1 | 2, bits: number): void {
    const i = this.m.input;
    if ((port === 1 ? i.joy1 : i.joy2) === (bits & 0x1f)) return;
    this.joyIs(port, bits);
    this.past?.note({ kind: 'joy', port, bits });
  }
  private joyIs(port: 1 | 2, bits: number): void { if (port === 1) this.m.input.joy1 = bits & 0x1f; else this.m.input.joy2 = bits & 0x1f; this.m.inputChanged(); }

  /**
   * The run's past kept from now on (`on`), so that the machine can be set back in time (goTo): the state of the whole
   * machine at times, and what is done to it between them (C64Past). Off: what was kept is let go, and a machine set
   * back stays where it is. It costs memory (up to C64Past's budget) and a little time each half second of the C64's.
   */
  keepPast(on: boolean): void {
    if (on === !!this.past) return;
    if (!on) { this.past = null; return; }
    this.past = new C64Past(this, o => o === this.past || this.foreign.has(o));
    this.past.start();
  }

  /**
   * The whole machine as it was `cycles` after the program started (the timeline's time): the CPU, memory, the VIC and
   * its picture, the CIAs, the drive and the disk under its head, the datasette, a cartridge, and the run's logs. No
   * earlier than the past kept goes back, no later than what is recorded. What was recorded after that time stays (the
   * timeline shows it, and the run going on from here plays it again) until something else is done to the machine.
   * Returns the cycles since the program started it stands at; null: the past is not kept.
   */
  goTo(cycles: number): number | null {
    const p = this.past;
    if (!p) return null;
    return this.quietly(() => p.goTo(this.c0 + Math.max(0, cycles))) - this.c0;
  }

  /**
   * A snapshot of the whole machine as it stands (spec 10.7, Snapshots): all that going back in time puts back (the
   * CPU, memory, the VIC and its picture, the CIAs, the drive and the disk under its head, the datasette and where its
   * tape stands, a cartridge, the run's logs), for restore() to put back whenever it is asked, whatever the run did
   * meanwhile. The one who took it keeps it: it is not of the past kept, and takes none of its budget. `share`: a
   * snapshot of this machine taken before (what did not change since is shared with it, when no past is kept to
   * share with). Taken between two instructions, running or stopped.
   */
  snapshot(share: C64Snapshot | null = null): C64Snapshot {
    const p = this.past;
    const state = keep(this, p?.latest ?? (share?.of === this ? share.state : null), o => o === this.past || this.foreign.has(o));
    return { of: this, state, cycles: this.cycles, n: this.m.icount, pc: this.cpu.pc, mark: p ? p.mark() : null };
  }

  /**
   * The machine as a snapshot of it has it (snapshot). With the past kept and the snapshot's place still in the run
   * recorded: as a time gone to, what was recorded after it stays (the run going on plays it again) and the past
   * before it too ('line'). Else the machine is put back and the run is a new one from there ('new'): a past kept
   * starts again at the snapshot. A snapshot of another machine is refused.
   */
  restore(s: C64Snapshot): 'line' | 'new' {
    if (s.of !== this) throw new Error('The snapshot is of another run of the C64.');
    return this.quietly(() => {
      const p = this.past;
      if (p && s.mark && p.toMark(s.mark, s.state)) return 'line';
      // (the machine's fields are as they were then: the past it had, which may be another, and the host's hooks)
      const { onRedo, onNewRun } = this;
      putBack(s.state);
      this.onRedo = onRedo; this.onNewRun = onNewRun; this.past = null;
      if (p) { this.keepPast(true); onNewRun?.(); }
      return 'new';
    });
  }

  /** A step back can be taken (stepBack): the past is kept and reaches before where the machine stands. */
  get canStepBack(): boolean { return !!this.past && !this.end && this.past.canStepBack; }

  /**
   * The whole machine as it was `steps` instructions ago (one: before the instruction it ran last, with the interrupt
   * taken after it undone too), as goTo sets it back to a time: what was recorded after it stays, and step() runs the
   * same instruction again. Returns the steps gone back: 0 when the past is not kept or does not reach further back.
   */
  stepBack(steps = 1): number { const p = this.past; return p ? this.quietly(() => p.stepBack(steps)) : 0; }

  /**
   * Over, backwards: a step back, and where the instruction gone back over is the RTS of a routine the program called
   * or the RTI of an interrupt, back over all of it: to before its JSR, or before the instruction the interrupt was
   * taken after (as Over runs a JSR until it returns). A routine entered before the past kept, or in another way than
   * by a JSR, is stepped into at its end. Returns the steps gone back (0: none can be taken).
   */
  overBack(): number {
    const p = this.past, from = this.m.icount;
    if (!p) return 0;
    return this.quietly(() => {
      if (!p.stepBack(1)) return 0;
      const s = this.cpu.s, op = this.m.peekCode(this.cpu.pc);
      const n = op === 0x60 ? this.frames.get((s + 2) & 0xff) : op === 0x40 ? this.ints.get((s + 3) & 0xff) : undefined;
      if (n != null) p.backTo(n);
      return from - this.m.icount;
    });
  }

  /** The instructions run before the routine the PC is in was entered: before the JSR that called it, or before the
   *  instruction its interrupt was taken after (the innermost whose return address is on the stack; null: none is). */
  get calledAt(): number | null {
    for (let s = this.cpu.s + 1; s <= 0xff; s++) {
      const i = this.ints.get(s);
      if (i != null && s - 2 > this.cpu.s) return i;
      const f = this.frames.get(s);
      if (f != null && s - 1 > this.cpu.s) return f;
    }
    return null;
  }

  /** how many interrupts are being served: their return addresses are on the stack */
  get serving(): number { let n = 0; for (const s of this.ints.keys()) if (s - 2 > this.cpu.s) n++; return n; }

  /** Out can be taken backwards (outBack): the routine the PC is in was entered within the past kept. */
  get canOutBack(): boolean { const n = this.calledAt; return !!this.past && !this.end && n != null && n >= this.past.first && n < this.m.icount; }

  /**
   * Out, backwards: the machine as it was before the routine the PC is in was entered, at the JSR that called it, or
   * at the instruction an interrupt was taken after (as Out runs until the routine returns). Returns the steps gone
   * back: 0 when the PC is in no routine that was called, or it was entered before the past kept.
   */
  outBack(): number {
    const n = this.calledAt, p = this.past;
    return p && n != null ? this.quietly(() => p.backTo(n)) : 0;
  }

  /**
   * A run backwards is a search (run-back.ts, RunBack): the past is run again a part at a time, each part from a state
   * kept to where the part after it started, and every instruction of it looked at. backStart puts the machine back as
   * the latest state kept of fewer than `upTo` instructions (the machine's own count, m.icount) has it, and returns
   * that state's count; null: none is kept before it, or the past is not kept (the machine stands as it stood).
   * backOn runs it on from there, the same instructions as then, `each` called after every one, until `upTo`
   * instructions have run (true) or `each` says false (false: backOn again goes on from there). No stop in the
   * drive's code holds on the way.
   */
  backStart(upTo: number): number | null { const p = this.past; return p ? this.quietly(() => p.partBefore(upTo)) : null; }
  backOn(upTo: number, each: () => boolean): boolean {
    return this.quietly(() => {
      const m = this.m;
      while (m.icount < upTo) { if (!this.step()) return true; if (!each()) return m.icount >= upTo; }
      return true;
    });
  }

  /**
   * For a search in the past run again (backOn's `each`): the drive caught up with the C64, no stop in its code
   * holding, and the first of the drive's addresses `at` (its index) where its CPU has started an instruction another
   * number of times than `seen` has for it, which is brought up to date; -1: none, or there is no drive. So a run
   * backwards knows the instruction of the C64's in which the drive came to one of its breakpoints.
   */
  driveRan(at: readonly number[], seen: number[]): number {
    const d = this.m.drive, t = d?.ran?.times;
    if (!d || !t) return -1;
    if (d.stops) d.stops = null;
    this.m.syncDrive();
    let first = -1;
    for (let i = 0; i < at.length; i++) { const n = t[at[i] & 0xffff]; if (n !== seen[i]) { if (first < 0) first = i; seen[i] = n; } }
    return first;
  }

  /** The timeline of loads now (MediaLog.timeline; null: the program has not started). With the past kept: `back`, how
   *  far back the machine can be set; and set back, the timeline as recorded to its end, with `at` where the machine
   *  stands in it. */
  timeline(): MediaTimeline | null {
    const ml = this.media, p = this.past;
    if (!ml) return null;
    if (!p) return ml.timeline(this.m.cycles);
    const back = Math.max(0, p.from - this.c0), ahead = p.timeline;
    return ahead ? { ...ahead, at: this.cycles, back } : { ...ml.timeline(this.m.cycles), back };
  }

  /** Something done to the machine then, done again (C64Past, as a machine set back in time runs on). */
  redo(i: PastInput): void {
    switch (i.kind) {
      case 'keys': this.keysAre(i.keys); break;
      case 'joy': this.joyIs(i.port, i.bits); break;
      case 'disk': this.putDisk(i.image); break;
      case 'tape': this.putTapeIn(i.tap, i.at); break;
      case 'freeze': this.m.freeze(); break;
      case 'reset': this.resetNow(); break;
      case 'poke': this.m.write(i.a, i.v); break;
      case 'ram': this.m.ram[i.a] = i.v; break;
      // (the drive caught up with the C64 first, as a debugger had it when the byte was written)
      case 'drive': { this.m.syncDrive(); const d = this.m.drive; if (d) d.ram[i.a & 0x7ff] = i.v; break; }
      case 'io': this.ioIs(i.a, i.v); break;
      case 'reg': this.cpu[i.reg] = i.value; break;
      case 'mark': this.wmark = this.m.icount; break;
      case 'profile': this.profile.reset(); break;
    }
  }

  /** a register of the CPU given another value by hand (a debugger's; `p`: bit 5 is always set) */
  setReg(reg: 'a' | 'x' | 'y' | 's' | 'p' | 'pc', value: number): void {
    const v = reg === 'pc' ? value & 0xffff : reg === 'p' ? (value & 0xff) | 0x20 : value & 0xff;
    this.cpu[reg] = v;
    this.past?.note({ kind: 'reg', reg, value: v });
  }

  /** the profile counts again from where the run is */
  resetProfile(): void { this.profile.reset(); this.past?.note({ kind: 'profile' }); }

  /** what asked for the IRQ the CPU takes now: the VIC's raster compare, a sprite collision or its light pen, CIA 1 */
  private irqSource(): RasterSource {
    // (also one its own instruction acknowledged as it came: C64.irqBy)
    const f = this.m.irqBy;
    return f & 1 ? 'raster' : f & 6 ? 'sprite' : f & 8 ? 'lightpen' : 'cia1';
  }

  /** the instruction at `pc` is the program's (its sources write the byte, and the CPU sees RAM there, not a ROM) */
  private ownAt(pc: Addr): boolean { return this.whereAt(pc) === 'own'; }

  /** where the code at `pc` is: the program's own (RAM its sources write), the KERNAL's or BASIC's ROM, other RAM */
  private whereAt(pc: Addr): ProfileWhere {
    const a = pc & 0xffff, k = this.m.map[a >> 8];
    // (Sindri's memory map: 0 RAM, 1 the zero page, 2 BASIC, 3 KERNAL, 4 the character ROM, 5 I/O, 6 and 7 a
    // cartridge's ROML and ROMH)
    if (k <= 1) return (this.ramOwn ?? this.written)[a] ? 'own' : 'other';
    if (k === ROML || k === ROMH) return this.written[this.here(a)] ? 'own' : 'other';
    return k === 3 ? 'kernal' : k === 2 ? 'basic' : 'other';
  }

  /**
   * Where the listing has the CPU's address `a` as memory is mapped now (the PC when not given): the address itself,
   * or, with a cartridge's ROM there, the bank address the listing has that byte of the bank shown at (a bank is a
   * space of the listing: spaces.ts). A bank the listing does not have gives the address with NOWHERE over it.
   */
  here(a: Addr = this.cpu.pc): Addr {
    const c = this.cart;
    if (!c) return a;
    const k = this.m.map[a >> 8];
    if (k !== ROML && k !== ROMH) return a;
    // (a freezer's RAM in the ROM's place: what runs there is in no chip)
    if (k === ROML ? c.ramAtLo : c.ramAtHi) return NOWHERE + a;
    const b = this.bases!.get(c.bank), base = b ? (k === ROML ? b.lo : a >= 0xe000 && b.ultimax != null ? b.ultimax : b.hi) : -1;
    return base < 0 ? NOWHERE + a : base + (a & 0x1fff);
  }

  /** the cartridge's bank that the CPU sees at `a` as memory is mapped now; null: no ROM of a cartridge is there */
  romBank(a: Addr = this.cpu.pc): number | null {
    const c = this.cart, k = this.m.map[(a & 0xffff) >> 8];
    return c && (k === ROML ? !c.ramAtLo : k === ROMH && !c.ramAtHi) ? c.bank : null;
  }

  /** the listing's space of the bank the cartridge shows now (0: its first bank, no cartridge, or a bank the listing
   *  does not have) */
  get space(): number {
    const b = this.cart ? this.bases!.get(this.cart.bank) : undefined;
    return b ? Math.floor(Math.max(b.lo, b.hi, 0) / 0x10000) : 0;
  }

  /** instructions and cycles since the program started */
  get instructions(): number { return this.m.icount - this.i0; }
  get cycles(): number { return this.m.cycles - this.c0; }
  /** seconds of the C64's time since it started */
  get seconds(): number { return this.cycles / PAL_CLOCK; }

  /** Run one instruction (and an interrupt that is due); false once it has ended (a JAM). */
  step(): boolean {
    if (this.end) return false;
    // (stops in the drive's code: the drive caught up with the C64, and held at one it gets to; the C64's instruction
    // is not run then. One it was held at and that was said is let go first)
    const dr = this.m.drive, ds = this.ds;
    if (dr) {
      const st = ds.n && !ds.quiet ? ds.stops : null;
      if (dr.stops !== st) dr.stops = st;
      // (the past run again: a step of the drive's that was asked for then is not this run's)
      if (ds.quiet) { if (dr.stepIn >= 0) dr.stepIn = -1; }
      else if (!ds.stepping && dr.stepIn >= 0) dr.stepIn = -1;
      if (st || (ds.stepping && !ds.quiet)) {
        if (ds.hit) { ds.hit = null; dr.stopHit = -1; }
        dr.stopMissed = -1;
        this.m.syncDrive();
        if (dr.stopHit >= 0) {
          // (a stop in its code met before the step was done: the step is not taken)
          ds.hit = { pc: dr.stopHit, late: 0, step: dr.stopStep };
          ds.stepping = false; dr.stepIn = -1;
          return true;
        }
      } else {
        // (no stops any more: one it is held at lets it go)
        if (ds.hit) ds.hit = null;
        if (dr.stopHit >= 0) dr.stopHit = -1;
      }
    }
    // (set back in time: what was done to the machine then, at this instruction, done again)
    if (this.past?.back) this.past.due();
    const m = this.m, cpu = this.cpu, s0 = cpu.s, x0 = cpu.x, y0 = cpu.y, iWas = cpu.i, c0 = m.cycles;
    // (where the instruction is, as memory is mapped before it runs: it may change the map, or a cartridge's bank)
    const pc = cpu.pc, at = this.cart ? this.here(pc) : pc, where = this.whereAt(pc), k0 = m.map[pc >> 8];
    this.at = pc; this.atHere = at;
    // (the KERNAL's LOAD, SAVE, OPEN and CLOSE, and LOAD's LOADING, for the log of loads)
    const ml = this.media;
    if (ml && pc >= 0xf5d2 && k0 === 3 && (pc === 0xffd5 || pc === 0xffd8 || pc === 0xffc0 || pc === 0xffc3 || pc === 0xf5d2)) ml.kernal(m, pc);
    // (code in a CIA's registers, a timer as the JMP of an NMI routine, is traced as the CPU fetches it)
    if (this.trace) this.trace.add(at, m.peekCode(pc), m.peekCode((pc + 1) & 0xffff, 1), m.peekCode((pc + 2) & 0xffff, 2), cpu);
    // (BA as the VIC has it for the rest of the line, and the cycles the CPU waits for it: vicLines)
    const v = m.vic, wl = v.line, wc = v.lineCycle, w0 = m.cycles, cyc = this.cycOn ? this.cyc : null;
    this.lines.at(v);
    m.dmaWait();
    const held = m.cycles !== w0;
    if (held) this.lines.waited(wl, wc, m.cycles - w0);
    // (the cycles' log: the instruction's bytes as they are before it runs, which it may write over)
    let code = 0;
    if (cyc) {
      cyc.at(w0, wl, wc);
      const op0 = m.peekCode(pc), len = LEN[op0];
      code = len === 1 ? op0 : op0 | (m.peekCode((pc + 1) & 0xffff, 1) << 8) | (len === 3 ? m.peekCode((pc + 2) & 0xffff, 2) << 16 : 0);
    }
    const n = cpu.step();
    m.icount++;
    if (cpu.jammed) { this.end = 'jam'; return false; }
    // (each of its cycles, and those it stood still in for the VIC, where they fell: vicCycles)
    if (cyc) cyc.ran(pc, at, code, n, WRITE_CYCLES[code & 0xff], this.raster.inside, held ? m.baWaitAt : null);
    m.advance(n);
    // (sprites that touched in the instruction's cycles: their flags, and the IRQ they ask for, before it is looked for)
    this.drawer.run(m.cycles); this.drawer.collided(this.touched);
    const op = cpu.lastOp, r = this.raster;
    // (a load's bytes moved by the instruction: where they end up in memory)
    const fl = ml?.flow;
    if (fl && (fl.active || fl.src)) fl.after(m, cpu, pc, x0, y0, s0);
    if (ml?.calling) ml.returned(m, op);
    // (what ran: in RAM by its address, in a cartridge's ROM that the listing has by its bank address)
    if (this.cover) { if (k0 <= 1) this.cover[pc] = 0x100 | op; else if ((k0 === ROML || k0 === ROMH) && where === 'own') this.cover[at] = 0x100 | op; }
    // (the profile: the instruction's cycles, with those the VIC held it up; raster time: one run in an interrupt, the
    // interrupts taken and returned from)
    this.profile.add(at, m.cycles - c0, where);
    if (r.busy) r.ran(at, where === 'own', m.cycles);
    if (op === 0x20) { this.pushed(s0, 2); this.frames.set(s0, m.icount - 1); if (this.from) this.from[s0] = at; this.profile.call(this.here()); }
    else if (op === 0x60) this.frames.delete(cpu.s);
    else if (op === 0x40) { this.ints.delete(cpu.s); r.returned(cpu.s, m.cycles); }
    if (m.irqDue() && !(op === 0x40 ? cpu.i : iWas)) {
      const source = this.irqSource(), asked = m.irqSince, s = cpu.s, t = m.cycles;
      if (fl?.active) fl.interrupted(s);
      cyc?.at(t, v.line, v.lineCycle);
      if (this.from) this.from[s] = this.here();
      this.pushed(s, 3); this.ints.set(s, m.icount - 1); m.advance(this.waitForVic(() => m.takeIrq()));
      // (an NMI that came in the sequence's first cycles took it over: it went to the NMI's routine)
      const nmi = m.hijacked;
      cyc?.interrupt(nmi, cpu.pc, this.here(), m.baWaited ? m.baWaitAt : null);
      this.trace?.mark(nmi ? 2 : 1);
      // (its 7 cycles to the routine it goes to)
      this.profile.add(this.here(), m.cycles - t, this.whereAt(cpu.pc), false);
      if (nmi) r.taken('nmi', 'cia2', this.here(), s, m.cycles, m.nmiSince, null);
      else r.taken('irq', source, this.here(), s, m.cycles, asked, source === 'raster' ? m.vic.compare : null);
    }
    if (m.nmiDue()) {
      const asked = m.nmiSince, s = cpu.s, t = m.cycles;
      if (fl?.active) fl.interrupted(s);
      cyc?.at(t, v.line, v.lineCycle);
      if (this.from) this.from[s] = this.here();
      this.pushed(s, 3); this.ints.set(s, m.icount - 1); m.advance(this.waitForVic(() => m.takeNmi()));
      cyc?.interrupt(true, cpu.pc, this.here(), m.baWaited ? m.baWaitAt : null);
      this.trace?.mark(2);
      this.profile.add(this.here(), m.cycles - t, this.whereAt(cpu.pc), false);
      r.taken('nmi', 'cia2', this.here(), s, m.cycles, asked, null);
    }
    // (a stop on the KERNAL's LOAD as it is called: met before its first instruction runs)
    if (ml?.callStops && cpu.pc === 0xffd5 && m.map[0xff] === 3) ml.callDue(m);
    this.tick();
    // (set back in time: what was done to the machine by hand after this instruction then is done again now, so that
    // it stands as it stood; at the end of what is recorded the run is the one going on again)
    if (this.past?.back) this.past.due();
    if (dr && !ds.quiet) {
      if (dr.stopMissed >= 0) this.drivePassed(dr.stopMissed, dr.missedAt, dr.missedStep);
      // (held as it was caught up after the instruction, at the end of a raster line or of the instruction's own
      // access to the bus: it stands there, a little behind the C64, and that is said now)
      else if (dr.stopHit >= 0 && !ds.hit && (dr.stops || ds.stepping)) { ds.hit = { pc: dr.stopHit, late: 0, step: dr.stopStep }; ds.stepping = false; dr.stepIn = -1; }
    }
    return true;
  }

  /** `n` bytes pushed from the stack pointer `s` down: the returns that were there are gone (code that left the stack
   *  another way than RTS or RTI, as an interrupt handler that never returns, leaves them behind) */
  private pushed(s: number, n: number): void {
    for (let i = 0; i < n; i++) { this.frames.delete((s - i) & 0xff); this.ints.delete((s - i) & 0xff); }
    this.raster.dropped(s, n);
  }

  /** the raster time of the last frames (the interrupts' routines named by `name`) */
  rasterTime(name: (a: Addr) => string | null = () => null): RasterSummary {
    return rasterSummary(this.raster.spans, this.raster.frameAt(this.m.cycles), name);
  }

  /** `wait` lets the cycles pass the CPU waits for BA before an instruction or an interrupt (and returns the
   *  interrupt's): the line's BA as the VIC has it now, and the wait, kept for vicLines */
  private waitForVic(wait: () => number): number {
    const m = this.m, v = m.vic;
    this.lines.at(v);
    const line = v.line, cycle = v.lineCycle, n = wait();
    // (the cycles it waited for BA, not those of the sequence that passed as it was taken)
    if (m.baWaited) this.lines.waited(line, cycle, m.baWaited);
    return n;
  }

  /** What the VIC took of each raster line (0-311) from the CPU: its bad lines and sprite fetches (BA low) and the
   *  cycles the CPU waited for it. Running, the last frame the VIC drew whole (as picture()); stopped (`now`), this
   *  frame above the raster beam's line and the frame before from there on (VicLineUse.before). With each, what the
   *  VIC showed on the line (VicLineUse.gfx) as picture() has it: stopped, the lines the beam has not got to as the C64
   *  stands now (VicLineGfx.ahead). */
  vicLines(now = false): (VicLineUse | null)[] {
    const d = this.drawer, lines = this.lines.lines(now ? this.m.vic.line : null);
    if (!now) { const g = d.gfx(true); return withGfx(lines, L => lineGfxOf(g, L)); }
    const ahead = d.clone();
    ahead.finish();
    const g = ahead.gfx(true), line = d.line, cycle = d.cycle;
    // (a line's graphics are taken at its cycle 15)
    return withGfx(lines, L => lineGfxOf(g, L, L > line || (L === line && cycle <= 15) ? 'ahead' : null));
  }

  /** The raster lines as pictureSoFar has them: this frame's down to the raster beam, the frame before's from its line
   *  on (VicLineUse.before, and VicLineGfx.before for what the VIC showed on them). */
  vicLinesSoFar(): (VicLineUse | null)[] {
    const d = this.drawer, now = d.gfx(false), last = d.gfx(true), line = d.line, cycle = d.cycle;
    return withGfx(this.lines.lines(this.m.vic.line), L => (L < line || (L === line && cycle > 15) ? lineGfxOf(now, L) : lineGfxOf(last, L, 'before')));
  }

  /** What the CPU and the VIC did in each cycle of each raster line of a frame (vic-cycles.ts, cycleSay puts a cycle
   *  in words), kept while `cyclesOn` (null: it is off): running, of the last frame done whole (as picture()); stopped
   *  (`now`), of this frame before the raster beam and of the frame before from the beam on (VicCycles.beam). A cycle
   *  that passed before it was turned on has nothing. */
  vicCycles(now = false): VicCycles | null {
    if (!this.cycOn) return null;
    const v = this.m.vic;
    return this.cyc.frame(now ? v.line * LINE_CYCLES + v.lineCycle : null);
  }

  /** The writes to the VIC's registers (and its bank) of a frame, each where the raster beam was and with the
   *  instruction that made it (a read-modify-write's two one mark): running, the last frame drawn whole (as picture());
   *  stopped (`now`), this frame's, and the frame before's after the beam (VicWriteMark.before). */
  vicWrites(now = false): VicWriteMark[] {
    const last = this.lastWrites;
    if (!now) return last ? writeMarks(last, this.lastFrameAt, false) : [];
    const v = this.m.vic;
    return [...writeMarks(this.writes, this.frameAt, false), ...(last ? writeMarks(last, this.lastFrameAt, true, v.line * LINE_CYCLES + v.lineCycle) : [])];
  }

  /** The colours of the last frame drawn whole (the screen editor's, spec 10.9): $D020-$D024 as the frame began, and
   *  its writes to them in order, each where the raster beam was and with the instruction that made it. Null: no
   *  frame is drawn whole yet. */
  vicColours(): { start: Uint8Array; writes: VicWriteMark[] } | null {
    const last = this.lastWrites, start = this.lastStartRegs;
    if (!last || !start) return null;
    return { start: start.slice(0x20, 0x25), writes: writeMarks(last, this.lastFrameAt, false).filter(w => w.reg >= 0x20 && w.reg <= 0x24) };
  }

  /**
   * The VIC's registers at a place of the frame shown (spec 10.7, VIC-registren på en plats): raster line `line`, cycle
   * `cycle` of it. Running, the last frame drawn whole (as picture()); stopped (`now`), the frame the beam is drawing
   * before the beam, and past it the registers as they are now (picture(true) draws that part as the C64 stands now).
   * What the program had written to each register there (the writes made in the place's cycle too), what a read gives
   * there, the bank, and the last write to each before it. The light pen's latches, the interrupt flags and the
   * collisions are as the VIC has them now (VIC_NOW_REGS).
   */
  vicRegsAt(line: number, cycle: number, now = false): VicRegsAt {
    const v = this.m.vic, place = line * LINE_CYCLES + cycle, beam = v.line * LINE_CYCLES + v.lineCycle;
    const when: VicRegsAt['when'] = !now ? 'last' : place < beam ? 'frame' : 'ahead';
    const last = when === 'last' && this.lastWrites && this.lastStartRegs;
    const start = last ? this.lastStartRegs! : this.startRegs, ws = last ? this.lastWrites! : this.writes, at = last ? this.lastFrameAt : this.frameAt;
    // (ahead of the beam: all the frame's writes so far, the registers as they are now)
    const upTo = when === 'ahead' ? Infinity : place;
    const played = regsPlayed(start, ws, at, upTo), written = played.slice(0, VIC_REG_COUNT);
    const nowRegs = { 0x13: v.regs[0x13], 0x14: v.regs[0x14], 0x19: v.read(0x19), 0x1e: v.regs[0x1e], 0x1f: v.regs[0x1f] };
    for (const k of [0x13, 0x14, 0x19, 0x1e, 0x1f] as const) written[k] = nowRegs[k];
    // (the last write to each register up to the place, marked alone: a read-modify-write's two together)
    const lastAt = new Map<number, number>();
    for (let i = 0; i < ws.length && ws[i].at - at <= upTo; i++) lastAt.set(ws[i].reg, i);
    const set = new Map<number, VicWriteMark>();
    for (const [reg, i] of lastAt) {
      const p = ws[i - 1], rmw = !!p && p.reg === reg && p.ins === ws[i].ins && p.at + 1 === ws[i].at;
      set.set(reg, writeMarks(ws.slice(rmw ? i - 1 : i, i + 1), at, false)[0]);
    }
    return { line, cycle, when, written, read: regsRead(written, line, nowRegs), bank: played[VIC_BANK] & 3, set };
  }

  /** What a run backwards' film keeps of the frame the VIC has just drawn whole, besides its picture (lastFrame): its
   *  raster lines, the writes to the VIC's registers and the sprites drawn in it, and the raster beam as it is now,
   *  just past the frame's end. Taken in the instruction the frame ended in, as RunBack takes its frames. */
  frameKept(): KeptFrame {
    return { lines: this.lines.done(this.m.vic.line), writes: this.lastWrites ?? [], writesAt: this.lastFrameAt, sprites: this.drawer.shown, beam: this.beam(), gfx: this.drawer.gfx(true).slice() };
  }


  /** the screens the frames drawn whole have shown rows of, a byte each: 64 of 1 KB (screensShown) */
  private readonly screensSeen = new Uint8Array(64);

  /** Where the program has had its screen: the 1 KB the VIC reads it from now ($D018 and the bank), and those the frames
   *  drawn so far have shown rows of (a screen split, two screens shown in turn). In order. */
  screensShown(): Addr[] {
    const v = this.m, now = (v.vicBank << 4) | (v.vic.regs[0x18] >> 4), out: Addr[] = [];
    this.screensSeen.forEach((on, i) => { if (on || i === now) out.push(i * 0x400); });
    return out;
  }

  /** the screens the last frame's lines showed (each line's record: $D018 and the bank its graphics were fetched with) */
  private seeScreens(): void {
    const g = this.drawer.gfx(true);
    for (let o = 0; o < g.length; o += GFX_WORDS) {
      const a = g[o];
      if ((a & (GFX_SEEN | GFX_DISPLAY | GFX_BORDER)) === (GFX_SEEN | GFX_DISPLAY)) this.screensSeen[((a >> 20) & 15) | (((a >> 24) & 3) << 4)] = 1;
    }
  }

  /** after an instruction: the VIC's cycles up to now drawn; a new frame: the writes of the one before kept for
   *  their marks */
  private tick(): void {
    const m = this.m, d = this.drawer;
    d.run(m.cycles);
    // (the collision registers as a read would find them now, for a look at the VIC's registers)
    d.collided(this.touched); m.vic.regs[0x1e] = d.spriteSprite; m.vic.regs[0x1f] = d.spriteGraphics;
    // (the squares of the screen that are watched: the bytes they are drawn from after an instruction that wrote
    // memory, and their pixels as a frame is drawn whole)
    const sw = this.screens;
    if (this.wrote) { this.wrote = false; if (sw.armed) sw.after(this.atHere); }
    if (sw.armed && d.frames !== this.drawn) sw.frameDone(d.frame!, d.shown);
    // (a write of the instruction draws the VIC up to its cycle first: a frame can have ended there, before this; when
    // that was not counted, a program that writes as each frame ends, as Incoherent Nightmare's zoom does, kept the
    // picture of the frame before it began)
    if (d.frames !== this.drawn) { this.frame = { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: d.frame! }; this.drawn = d.frames; this.seeScreens(); this.media?.frameDone(d.frame!, m.cycles); }
    const line = m.vic.line;
    if (line === this.lastLine) return;
    if (this.tapeDue) this.tapeIntoDatasette();
    this.media?.sample(m);
    const wrapped = line < this.lastLine;
    if (wrapped) {
      const at = m.cycles - (line * LINE_CYCLES + m.vic.lineCycle);
      const n = this.writes.findIndex(w => w.at >= at), done = n < 0 ? this.writes : this.writes.slice(0, n);
      this.lastWrites = done; this.lastFrameAt = this.frameAt;
      // (the registers the new frame began with: the old one's with its writes)
      const start = this.startRegs.slice();
      for (const w of done) putWrite(start, w);
      this.lastStartRegs = this.startRegs; this.startRegs = start;
      this.writes = n < 0 ? [] : this.writes.slice(n);
      this.frameAt = at;
    }
    this.lastLine = line;
    // (the past kept: the whole machine's state, when it is time for one)
    if (wrapped) this.past?.frame();
  }

  /** The C64 as it stands, for a snapshot's file (c64/vsf-mimir.ts, writeSnapshot): the machine's state, the SID's
   *  registers, what the drawing VIC is in, and the picture the screen has now. The drive, the datasette and a
   *  cartridge are not of it. */
  fileParts(): SnapshotParts {
    const pic = this.picture(true);
    return { state: this.m.save(), sid: this.m.sidRegs.slice(), vic: this.drawer.now(), picture: { width: pic.width, height: pic.height, pixels: pic.pixels.slice() } };
  }

  /** The VIC's picture: running, the last frame drawn whole; stopped (`now`), this frame as the VIC drew it as far as
   *  the raster beam has got, and on from there with the registers and the memory as they are now (what a step
   *  changed shows at once). */
  picture(now = false): VicScreen {
    if (!now && this.frame) return this.frame;
    return { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: this.drawer.clone().finish() };
  }

  /** The frames the VIC has drawn whole so far, and the last of them (null: none yet; it is not written to again): for
   *  what keeps each frame as it is done (RunBack's film). */
  get framesDrawn(): number { return this.drawn; }
  get lastFrame(): Uint8Array | null { return this.frame?.pixels ?? null; }

  /** The picture as a screen has it while the beam draws: this frame down to the raster beam, and after the beam the
   *  frame before, which the beam has not drawn over yet. A run slower than the C64 shows it, so that the picture is
   *  seen being made. */
  pictureSoFar(): VicScreen {
    return { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: this.drawer.pixels.slice() };
  }

  /** Where the sprites were drawn in the picture (VicSpriteShow: a box each time a sprite's DMA starts, so a sprite
   *  used again further down has one for each), as picture() has it: running, the last frame drawn whole; stopped
   *  (`now`), this frame as the VIC drew it as far as the raster beam and on from there as it is now. */
  vicSprites(now = false): VicSpriteShow[] {
    if (!now && this.frame) return this.drawer.shown;
    const d = this.drawer.clone();
    d.finish();
    return d.shown;
  }

  /** The sprites as pictureSoFar has them: this frame's down to the raster beam (as far as they are drawn), and the
   *  frame before's below its line (`before`, the part above the beam's line left out). */
  vicSpritesSoFar(): VicSpriteShow[] {
    const d = this.drawer, row = d.line - VIC_SCREEN.firstLine, out = d.showing.map(s => ({ ...s }));
    for (const s of d.shown) {
      const top = Math.max(s.y, row + 1), h = s.y + s.h - top;
      if (h > 0) out.push({ ...s, y: top, h, before: true });
    }
    return out;
  }

  /** where the raster beam is now: the line $D012 reads (its ninth bit in bit 7 of $D011) and the cycle of it the C64
   *  has got to, which picture(true) is drawn up to (beamPixel: where that is in the picture); and the raster
   *  interrupt's line written to $D012 (and bit 7 of $D011), and whether $D01A enables it */
  beam(): RasterBeam { const v = this.m.vic; return { line: v.line, cycle: v.lineCycle, compare: v.compare, irq: (v.regs[0x1a] & 1) !== 0 }; }

  /** a stop for runUntil: it holds after the first instruction that leaves the raster beam on `line` (0-311), once
   *  the beam has been on another line, so that from the line it is on now it holds on that line's next time round, a
   *  frame on (a debugger's run to a raster line) */
  untilLine(line: number): () => boolean {
    const vic = this.m.vic;
    let away = vic.line !== line;
    return () => {
      if (vic.line !== line) { away = true; return false; }
      return away;
    };
  }

  /** the text screen the VIC shows (its characters and colours), for the screen's text */
  text(): ScriptScreen { return c64TextScreen(this.m, true); }

  /**
   * On until `stop` holds after an instruction, it ends, or `max` instructions have run: 'stopped', 'ended' or 'more'
   * (call again to go on).
   */
  runUntil(stop: ((m: AsmC64) => boolean) | null, max = Infinity): 'stopped' | 'ended' | 'more' {
    const ds = this.ds, m = this.m;
    for (let n = 0; n < max; n++) {
      const n0 = m.icount;
      if (!this.step()) return 'ended';
      // (a stop in the drive's code met before the C64's instruction ran, or with it set back before it: `stop` is
      // not asked about an instruction that did not run)
      if (m.icount <= n0) { if (ds.hit) return 'stopped'; continue; }
      if (stop?.(this) || ds.hit) return 'stopped';
    }
    return 'more';
  }

  /** On for `cycles` of the C64's time (a frame's worth, in the C64's own time), or until `stop` holds or it ends. */
  runFor(cycles: number, stop: ((m: AsmC64) => boolean) | null): 'stopped' | 'ended' | 'more' {
    const until = this.m.cycles + cycles;
    const ds = this.ds, m = this.m;
    while (m.cycles < until) {
      const n0 = m.icount;
      if (!this.step()) return 'ended';
      if (m.icount <= n0) { if (ds.hit) return 'stopped'; continue; }
      if (stop?.(this) || ds.hit) return 'stopped';
    }
    return 'more';
  }

  /** the program wrote the byte at `a` in RAM since it started (a debugger: code the program wrote); freshAt: since
   *  markWrites() was last called (or since its start), which says that what is written so far is known. From Sindri's
   *  own count: the instruction that wrote each byte last. */
  /** From here on the names, the lines and the bytes that are the program's own are `c`'s: a machine started with a
   *  loader's boot program, which then brings the program itself (Spindle). */
  isRunning(c: Pick<AsmC64Program, 'asm' | 'check'>): void { this.check = c.check; this.written = c.asm.written; this.foreign.add(c.check); this.foreign.add(c.asm.written); }
  wroteAt(a: Addr): boolean { return this.m.wtime[a & 0xffff] >= this.w0; }
  freshAt(a: Addr): boolean { return this.m.wtime[a & 0xffff] >= this.wmark; }
  markWrites(): void { this.wmark = this.m.icount; this.past?.note({ kind: 'mark' }); }

  /** a byte written as the CPU writes it now (a debugger's change of memory): into the I/O where it is banked in (a
   *  VIC register changes the picture from the cycle it stands at), else into RAM, under a ROM too */
  poke(a: Addr, v: number): void { this.m.write(a & 0xffff, v & 0xff); this.wrote = false; this.screens.poked(a & 0xffff); this.past?.note({ kind: 'poke', a: a & 0xffff, v: v & 0xff }); }
  /** a byte of the RAM itself written by hand, whatever is banked in over it (a cheat's: the code it is written over may
   *  be under a ROM or the I/O when it is written) */
  /** A byte of the 1541's RAM ($0000-$07ff, and its mirrors up to $17ff) given another value by hand: a debugger's, the
   *  drive's code edited where it stands (caught up with the C64, driveCaughtUp). Kept for going back in time. False:
   *  no drive, or `a` is not its RAM. */
  drivePoke(a: Addr, v: number): boolean {
    const d = this.m.drive;
    if (!d || (a & 0xffff) >= 0x1800) return false;
    d.ram[a & 0x7ff] = v & 0xff;
    this.past?.note({ kind: 'drive', a: a & 0x7ff, v: v & 0xff });
    return true;
  }
  pokeRam(a: Addr, v: number): void { this.m.ram[a & 0xffff] = v & 0xff; this.screens.poked(a & 0xffff); this.past?.note({ kind: 'ram', a: a & 0xffff, v: v & 0xff }); }
  /** a byte of the I/O itself written by hand, whatever is banked in at $d000-$dfff when it is written (the screen
   *  editor's: a colour of colour RAM, a register of the VIC, while the program has RAM or the character ROM there).
   *  A VIC register changes the picture from the cycle the beam stands at. Other I/O is written as poke writes it. */
  pokeIo(a: Addr, v: number): void { this.ioIs(a & 0xffff, v & 0xff); this.past?.note({ kind: 'io', a: a & 0xffff, v: v & 0xff }); }
  private ioIs(a: Addr, v: number): void {
    const m = this.m;
    if (a >= 0xd800 && a < 0xdc00) m.color[a & 0x3ff] = v & 15;
    else if (a >= 0xd000 && a < 0xd400) { m.vic.write(a & 0x3f, v, 0); m.onVicWrite?.(a & 0x3f, v, m.cycles, this.cpu.pc); }
    else m.write(a, v);
    this.wrote = false; this.screens.poked(a);
  }

  /** The squares of the screen that are watched from now on (spec 13.2g; `off`: switched off, followed and never a
   *  stop). A debugger's: set again after the machine is set back in time, which puts them back as they were then. */
  setScreenStops(stops: readonly (ScreenStop & { off?: boolean })[]): void {
    const sw = this.screens, fresh = sw.set(stops, this.drawer.frame);
    this.drawer.probe = sw.armed ? sw : null;
    // (a new square: the bytes it is drawn from as a frame with the registers and the memory as they are now reads
    // them, until the run's own VIC has read them: a write in the square's first frame is one of its then)
    if (fresh) { const ahead = this.drawer.clone(); ahead.probe = sw; ahead.finish(); ahead.finish(); }
  }
  /** a byte as the CPU sees it now (the ROMs and the I/O where they are banked in) */
  peek(a: Addr): number { return this.m.peek(a & 0xffff); }
  /** the 64 KB as the CPU sees them now: the RAM, with a cartridge's ROM where it is mapped (the bank it shows) */
  memory(): Uint8Array {
    const m = this.m, mem = m.ram.slice();
    if (this.cart) for (let p = 0x80; p < 0x100; p++) { const k = m.map[p]; if (k === ROML || k === ROMH) for (let a = p << 8, e = a + 0x100; a < e; a++) mem[a] = m.peek(a); }
    return mem;
  }
  /** the program's line at an address (the debugger names lines by file itself: asmLineAt) */
  lineAt(pc: Addr = this.cpu.pc): number | null { return this.check.lines[pc & 0xffff] || null; }
  callLine(): number | null { return null; }

  /** the stack from its top down to the stack pointer: the return into BASIC its start has, the JSRs' returns and the
   *  interrupts' (their return addresses and the flags under them) */
  stack(): StackEntry[] {
    const out: StackEntry[] = [], ram = this.m.ram, from = (s: number) => (this.from ? { from: this.from[s] } : {});
    for (let s = 0xff; s > this.cpu.s; s--) {
      const value = ram[0x100 + s];
      if (this.ints.has(s) && s - 2 > this.cpu.s) {
        out.push({ addr: 0x100 + s, value, ret: { to: (value << 8) | ram[0x100 + s - 1], by: 'interrupt', ...from(s) } });
        out.push({ addr: 0x100 + s - 1, value: ram[0x100 + s - 1], low: true });
        out.push({ addr: 0x100 + s - 2, value: ram[0x100 + s - 2], flags: true });
        s -= 2;
        continue;
      }
      const by = s === this.startS + 2 ? 'start' : this.frames.has(s) ? 'program' : null;
      if (by && s - 1 > this.cpu.s) {
        out.push({ addr: 0x100 + s, value, ret: { to: (((value << 8) | ram[0x100 + s - 1]) + 1) & 0xffff, by, ...(by === 'program' ? from(s) : {}) } });
        out.push({ addr: 0x100 + s - 1, value: ram[0x100 + s - 1], low: true });
        s--;
      } else out.push({ addr: 0x100 + s, value });
    }
    return out;
  }

  /** the keys held down, by where they are in the keyboard matrix: [column (CIA 1 port A bit), row (port B bit)] */
  setKeys(keys: readonly (readonly [number, number])[]): void {
    const k = this.m.input.keys, next = new Uint8Array(8);
    for (const [c, r] of keys) next[c & 7] |= 1 << (r & 7);
    if (next.every((v, i) => v === k[i])) return;
    this.keysAre(keys);
    this.past?.note({ kind: 'keys', keys: keys.map(([c, r]) => [c, r] as const) });
  }
  private keysAre(keys: readonly (readonly [number, number])[]): void {
    const k = this.m.input.keys;
    k.fill(0);
    for (const [c, r] of keys) k[c & 7] |= 1 << (r & 7);
    // (port 1's fire button and a key of PB4's row are the light pen's line too)
    this.m.inputChanged();
  }

  /** the run as it stands: how far it got, its registers, its memory and its screen */
  result(): ScriptRun {
    const cpu = this.cpu, mem = this.m.ram.slice();
    return {
      end: this.end ?? 'stop', at: this.end ? this.at : cpu.pc, instructions: this.instructions, cycles: this.cycles,
      regs: { a: cpu.a, x: cpu.x, y: cpu.y, s: cpu.s, p: cpu.p, pc: cpu.pc }, pads: [], changes: [], other: 0, mem, own: mem, ms: Date.now() - this.t0,
      screen: this.text(),
    };
  }
}

/** How a run in the whole C64 stands, in a sentence; `where` names an address's line. */
export function asmC64Text(m: Pick<AsmC64, 'end' | 'at' | 'cpu' | 'instructions' | 'cycles' | 'seconds'>, where: (a: Addr) => string | null): string {
  const pc = m.end ? m.at : m.cpu.pc, w = where(pc);
  const n = `${m.instructions.toLocaleString('en-US')} instruction${m.instructions === 1 ? '' : 's'}, ${m.cycles.toLocaleString('en-US')} cycles (${m.seconds.toFixed(2)} s of the C64's time)`;
  if (m.end === 'jam') return `The CPU jammed at $${h4(pc)}${w ? ` (${w})` : ''} after ${n}: did the code run into data?`;
  return `Stopped at $${h4(pc)}${w ? ` (${w})` : pc >= 0xa000 && pc < 0xc000 ? ' in BASIC' : pc >= 0xe000 ? ' in the KERNAL' : ''} after ${n}.`;
}

/** where a key of the C64's keyboard is in its matrix: [column (CIA 1 port A bit), row (port B bit)] */
export const C64_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  DEL: [0, 0], RETURN: [0, 1], RIGHT: [0, 2], F7: [0, 3], F1: [0, 4], F3: [0, 5], F5: [0, 6], DOWN: [0, 7],
  3: [1, 0], W: [1, 1], A: [1, 2], 4: [1, 3], Z: [1, 4], S: [1, 5], E: [1, 6], LSHIFT: [1, 7],
  5: [2, 0], R: [2, 1], D: [2, 2], 6: [2, 3], C: [2, 4], F: [2, 5], T: [2, 6], X: [2, 7],
  7: [3, 0], Y: [3, 1], G: [3, 2], 8: [3, 3], B: [3, 4], H: [3, 5], U: [3, 6], V: [3, 7],
  9: [4, 0], I: [4, 1], J: [4, 2], 0: [4, 3], M: [4, 4], K: [4, 5], O: [4, 6], N: [4, 7],
  '+': [5, 0], P: [5, 1], L: [5, 2], '-': [5, 3], '.': [5, 4], ':': [5, 5], '@': [5, 6], ',': [5, 7],
  '£': [6, 0], '*': [6, 1], ';': [6, 2], HOME: [6, 3], RSHIFT: [6, 4], '=': [6, 5], '↑': [6, 6], '/': [6, 7],
  1: [7, 0], '←': [7, 1], CTRL: [7, 2], 2: [7, 3], SPACE: [7, 4], CBM: [7, 5], Q: [7, 6], STOP: [7, 7],
};

/** A key of the PC's keyboard on the C64's: the C64 keys it holds down, and `shift` when it says whether SHIFT is held
 *  with them (a character the C64 has elsewhere: `"` is SHIFT and 2) rather than the PC's own Shift keys. */
export interface C64Key { keys: (readonly [number, number])[]; shift?: boolean }

/** the characters typed on the PC that the C64 has on a key of its own, with or without SHIFT */
const SYMBOLS: Readonly<Record<string, [string, boolean]>> = {
  '+': ['+', false], '-': ['-', false], '.': ['.', false], ',': [',', false], ':': [':', false], ';': [';', false], '=': ['=', false],
  '/': ['/', false], '*': ['*', false], '@': ['@', false], '£': ['£', false], '^': ['↑', false],
  '!': ['1', true], '"': ['2', true], '#': ['3', true], $: ['4', true], '%': ['5', true], '&': ['6', true], "'": ['7', true], '(': ['8', true], ')': ['9', true],
  '<': [',', true], '>': ['.', true], '?': ['/', true], '[': [':', true], ']': [';', true],
};

/**
 * Where a key of the PC's keyboard (a KeyboardEvent's `code` and `key`) is on the C64's, as VICE's own mapping has it:
 * letters, digits, Space, Return (Enter), INST/DEL (Backspace; Insert is SHIFT and it), CLR/HOME (Home), RUN/STOP (Esc),
 * CTRL (Ctrl, Tab), C= (Alt), the Shift keys, the cursor keys (left and up are SHIFT and right and down), F1-F8 (F2 is
 * SHIFT and F1 …), and the punctuation by the character it types. null: the C64 has no such key.
 */
export function c64Key(code: string, key: string): C64Key | null {
  const k = (name: string) => C64_KEYS[name];
  const one = (name: string, shift?: boolean): C64Key => ({ keys: [k(name)], ...(shift == null ? {} : { shift }) });
  if (/^Key[A-Z]$/.test(code)) return one(code.slice(3));
  if (/^(Digit|Numpad)[0-9]$/.test(code)) return one(code.slice(-1));
  switch (code) {
    case 'Space': return one('SPACE');
    case 'Enter': case 'NumpadEnter': return one('RETURN');
    case 'Backspace': case 'Delete': return one('DEL');
    case 'Insert': return one('DEL', true);
    case 'Home': return one('HOME');
    case 'Escape': return one('STOP');
    case 'ControlLeft': case 'ControlRight': case 'Tab': return one('CTRL');
    case 'AltLeft': return one('CBM');
    case 'ShiftLeft': return one('LSHIFT');
    case 'ShiftRight': return one('RSHIFT');
    case 'ArrowRight': return one('RIGHT', false);
    case 'ArrowLeft': return one('RIGHT', true);
    case 'ArrowDown': return one('DOWN', false);
    case 'ArrowUp': return one('DOWN', true);
    case 'F1': case 'F3': case 'F5': case 'F7': return one(code, false);
    case 'F2': case 'F4': case 'F6': case 'F8': return one(`F${+code.slice(1) - 1}`, true);
  }
  const s = SYMBOLS[key];
  return s ? one(s[0], s[1]) : null;
}

/**
 * The C64 keys held down for the PC's keys held down now (by their `code`, each with what c64Key gave): SHIFT held as
 * the PC's Shift keys say, unless a key held says otherwise (the last one pressed wins).
 */
export function c64Held(held: readonly { code: string; key: C64Key }[]): (readonly [number, number])[] {
  let shift: boolean | undefined;
  for (const h of held) if (h.key.shift != null) shift = h.key.shift;
  const out: (readonly [number, number])[] = [];
  const shiftKeys = new Set([C64_KEYS.LSHIFT, C64_KEYS.RSHIFT]);
  for (const h of held) for (const kk of h.key.keys) if (!shiftKeys.has(kk) || shift == null) out.push(kk);
  if (shift) out.push(C64_KEYS.LSHIFT);
  return out;
}
