/* The re-assembler's debugger (spec 13.2c): the program the project has, run in Mimir an instruction at a time, as the
 * Assembler's Debug runs a program written there (spec 10.7). It runs in the whole C64 (Sindri with VICE's ROMs: the
 * VIC, the CIAs, interrupts, the keyboard, the disk in drive 8) or in Mimir's 6510 with the program's memory only.
 * A cartridge project runs in the whole C64 from its reset, the cartridge in the expansion port; its banks' code is
 * where the listing has it, at bank addresses (placeOf).
 * The listing shows the instruction it is at, the project's breakpoints (F8 on a line, kept for Shift+F5's debugger
 * too) stop it and its watches are listed with their values; beside the listing are the registers, the flags, the
 * stack and the next instructions, and the C64's screen. Memory and Graphics show the machine's memory as it is.
 *
 * useReasmDebug holds the run and what moves it (Step, Over, Out, Continue, Pause, Stop, and a script's loop()); ReasmDebugBar is its
 * row of buttons, ReasmDebugSide the panel beside the listing. */
import { useEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { create } from 'zustand';
import { CART_KEYS_TRIED, cheatRevert, cheatsApply, pickedSids, type Cheat } from '@mimir/core';
import { cheatWrites } from '../lib/cheatrun';
import { accessKey, compileCond, condStops, DebugNames, condText, type BreakInfo, disassembleBytes, entersWritten, kindInfo, readyConds, tidyCond, writtenAround, type BreakCond, type CondContext, type ReadyCond, type RunFinding, type RunTrace } from '@mimir/core';
import { Modal } from './Modal';
import { profileAddrOf, profileLineOf, type Profile, type ProfileSummary, type RasterSummary } from '@mimir/core';
import { RasterPane } from './AsmRaster';
import { ProfilePane } from './AsmProfile';
import { keepInView, useTracedSince } from '../lib/livecode';
import { usePcFlash } from '../lib/pcflash';
import { asListed, copiedFrom, listedAt, liveBytes, liveLines, liveRangeText, liveSpan, LIVE_CODE, type LiveLine, type LiveListed, loadStopChoices, loadStopText, sameLoadStop, VIC_BANK, type LoadStop, type MediaTimeline, type VicLineUse, type VicSpriteShow, type VicWriteMark } from '@mimir/core';
import { RunBack, VIC_SCREEN, type BackEnd, type BackFrame, type BackStops, type FilmMarks } from '@mimir/core';
import { screenHitText, screenKey, type ScreenHit, type ScreenStop } from '@mimir/core';
import { keepWatchSeen, newWatchState, watchAfter, watchBefore, watchCond, watchNext, watchOnSentence, watchSet, type WatchHit, type WatchSet, type WatchState, AsmC64, asmC64Text, asmEndText, asmLoopAt, asmLoopClosedAt, asmLoopLeft, asmMachineMemory, c64Held, c64Key, C64Pace, C64_TURBO, PAL_CLOCK, cartModeName, crtMode, endedWell, h2, h4, reasmC64, reasmCallSite, reasmDebugProgram, reasmMachine, SPACE,
  type AccessStop, type Addr, type AnalysisResult, type AttachedCart, type AsmC64DiskLoad, type AsmC64TapeLoad, type C64Key, type ReasmDebugProgram, type ReasmDebugProject, type RasterBeam, type Roms, type ScriptMachine, type VicScreen } from '@mimir/core';
import type { MenuItem, ToastKind } from '../lib/types';
import { Icon } from '../lib/icons';
import { cx, errorText, store } from '../lib/util';
import { resetC64, screenCart, useC64Cart } from '../lib/c64cart';
import { soundRun } from '../lib/c64-sound';
import { runScreenSize, useScripts } from '../store/scripts';
import { Splitter } from './Splitter';
import { DebugFoldsCtx, DebugPanel, DebugSection, DebugValue, regsOf, type DebugFolds, type DebugRegs } from './ScriptDebug';
import { cyclesFor, ScriptScreenPanel, useC64Text } from './ScriptScreen';
import type { VicCycles } from '@mimir/core';
import { ScreenEditWindow } from './ScreenEdit';
import { machineScreen, machineScreenWrite, type MachineScreen, type ScreenDocWrite } from '@mimir/core';
import { secondsText, type LoadPlace } from './LoadTimeline';
import { MediaSwitch } from './MediaSwitch';
import { DirSwitch, backKey, unseen, useAltHeld, useDebugDir } from './DebugDir';
import { SNAPS_MOST, SnapshotsButton, debugSnaps, dropDebugSnaps, takeDebugSnap, useDebugSnaps, type DebugSnap } from './DebugSnapshots';

const kr = window.kr;

/** what the re-assembler's Debug runs the program in: the whole C64 (Sindri, VICE's ROMs), or Mimir's 6510 with the
 *  program's memory only */
export type ReasmMachineKind = 'c64' | 'memory';
const KIND_KEY = 'kr.reasmMachine';
/** the joystick the PC's keys are on the C64's screen (0: none, the keys are the keyboard's only) */
export type ReasmJoy = 0 | 1 | 2;
const JOY_KEY = 'kr.reasmJoy';
/** the PC's keys that are a joystick's switches when one is chosen: the arrow keys (and 8 2 4 6 of the number pad) its
 *  directions, Right Ctrl and the number pad's 0 its fire button (bit 0 up, 1 down, 2 left, 3 right, 4 fire) */
const JOY_BITS: Readonly<Record<string, number>> = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, ControlRight: 16, Numpad8: 1, Numpad2: 2, Numpad4: 4, Numpad6: 8, Numpad0: 16 };

/** Debug stops where the run jumps into code the program wrote (an unpacker's hand-over); off until it is asked for */
const WRITTEN_KEY = 'kr.reasmStopWritten';
/** the sections of the panel beside the listing that are folded away (their ids) */
const FOLDS_KEY = 'kr.reasmDbgFolds';
const readFolds = (): ReadonlySet<string> => {
  const v = store.get<unknown>(FOLDS_KEY, null);
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : ['poke']);
};
/** the C64's and the drive's code are followed side by side (the whole C64): the drive's in a column beside the C64's
 *  live code (or the listing); off until it is asked for, and kept */
const FOLLOW_KEY = 'kr.reasmFollow';
const readKind = (): ReasmMachineKind => (store.get<string | null>(KIND_KEY, null) === 'memory' ? 'memory' : 'c64');

/** What changes as the program runs on: the whole C64's picture (`n` tells one from the next; `beam`: where the raster
 *  beam was as it was drawn) and a count of the parts run. Kept apart from the window's own state, so that a run draws
 *  only the panel and the screen beside the listing each frame, not the window. */
const useRun = create<{ pic: { p: VicScreen; n: number; beam: RasterBeam | null; lines: (VicLineUse | null)[]; writes: VicWriteMark[]; sprites: VicSpriteShow[]; cycles: VicCycles | null; media: MediaTimeline | null } | null; tick: number; slow: number; side: SideTab; code: CodeShown; rate: number | null; mark: number; look: LiveLook | null }>(() => ({ pic: null, tick: 0, slow: 0, side: 'regs', code: 'live', rate: null, mark: 0, look: null }));
/** A place of the machine's memory the live code shows in the PC's place: one that was asked for (a click on a write's
 *  dot on the C64 screen) and that the listing does not have, or no longer has as memory does. `why`: what it is, in
 *  words; `stay`: where the run was as it was asked for (stayOf): it is shown until the run moves; `n` tells one
 *  asking from the next (the same place asked for again is scrolled to again). */
interface LiveLook { a: Addr; why: string | null; stay: number; n: number }
/** where a run is, for a place looked at (LiveLook): the PC it stands at, -1 running on */
const stayOf = (d: Debugging, busy: boolean): number => (busy ? -1 : d.m.cpu.pc);
const lookAway = () => { if (useRun.getState().look) useRun.setState({ look: null }); };
/** which of the two a row too narrow for both shows beside the listing: the panel (the registers, the stack, the next
 *  instructions) or the C64's screen. A run in the C64's own time shows the screen, a stop the panel; a click on a tab
 *  picks the other until the next of them. */
type SideTab = 'regs' | 'screen';
const showSide = (side: SideTab) => useRun.setState({ side });
/** which of the two has the listing's place while the program is debugged: the live code (the machine's memory read as
 *  code where its CPU is), or the listing (the program as its files have it, with the names and comments of the
 *  project). Each Debug starts with the live code; the switch in its head (LISTING | LIVE) picks the other, and a
 *  run that comes into memory the listing does not have shows the live code. */
type CodeShown = 'live' | 'listing';
const showCode = (code: CodeShown) => { if (useRun.getState().code !== code) useRun.setState({ code }); };
/** the listing is shown in its place, not the live code: a place of the listing was gone to (Go to, a link, the
 *  sidebar) while the program is debugged. Until LIVE is picked, or the next Debug */
export const showDebugListing = (): void => showCode('listing');
/** the live code is what the listing's place shows while the program is debugged (asked for as a key comes: the
 *  listing's own keys are not the window's while its lines are not in view) */
export const debugCodeLive = (): boolean => useRun.getState().code === 'live';
/** how often what is long to draw is drawn again while the program runs on, in ms (the live code: some hundred lines) */
const SLOW_TICK_MS = 100;
let slowAt = 0;
/** a part of the run is done: `tick` counts each, `slow` at most one every SLOW_TICK_MS */
const ticked = () => { const now = performance.now(), slow = now - slowAt >= SLOW_TICK_MS; if (slow) slowAt = now; useRun.setState(s => ({ tick: s.tick + 1, slow: slow ? s.slow + 1 : s.slow })); };
/** drawn again as a run goes on (each part of it run, each frame of a run in the C64's time): for what shows the
 *  machine as it is beside the listing (the drive's code: ReasmDrive.tsx) */
export const useDebugTick = (): number => useRun(s => s.tick);
/** drawn again as a run goes on, for what shows the machine as it is and is long to draw each frame (the drive's code,
 *  whose rows come and go as the drive's PC moves): each part of a run while it is stepped, at most some ten times a
 *  second while it runs on (`busy`). The stop draws it by the debugger's own state. */
export const useDebugLiveTick = (busy: boolean): number => useRun(s => (busy ? s.slow : s.tick));
/**
 * The debugger's C64 screen, drawn with each picture of a run (useRun's `pic`) apart from the panel it stands beside:
 * the panel, with the registers, the stack and the next instructions, is drawn ten times a second while the run goes
 * on, and what it changes in the page is then not laid out and painted with every picture. `of`: the whole C64
 * (null: a run in memory only, whose text screen is given); its text screen is read as useC64Text has it.
 */
function RunScreenPanel({ of, busy, ...p }: Omit<ComponentProps<typeof ScriptScreenPanel>, 'picture' | 'frame' | 'beam' | 'lines' | 'media' | 'writes' | 'sprites' | 'cycles' | 'rate'> & { of: AsmC64 | null; busy: boolean }) {
  const pic = useRun(s => s.pic), rate = useRun(s => s.rate), text = useC64Text(of, busy);
  return <ScriptScreenPanel {...p} {...(of ? { screen: text } : {})} picture={of ? pic?.p ?? null : null} frame={pic?.n ?? 0} beam={of ? pic?.beam ?? null : null} lines={of ? pic?.lines ?? null : null}
    media={of ? pic?.media ?? null : null} writes={of ? pic?.writes ?? null : null} sprites={of ? pic?.sprites ?? null : null} cycles={of ? pic?.cycles ?? null : null} rate={rate} />;
}
/** drawn again as a run goes on, at most some ten times a second: for what is long to draw (the Cheats tab's lists) */
export const useDebugSlowTick = (): number => useRun(s => s.slow);
/** the C64's screen is what a row too narrow for both shows beside it (the Cheats tab: the game is played there) */
export const showDebugScreen = (): void => showSide('screen');
/** the C64's screen shown beside the listing, with the squares that are watched */
export const showDebugSquares = (): void => { useScripts.getState().setC64({ open: true }); showSide('screen'); };
/** the C64's screen shown with its Watch switch on: the next click on the picture marks a square to watch (spec 13.2g) */
export const markDebugScreen = (): void => { useScripts.getState().setC64({ open: true }); useRun.setState(s => ({ side: 'screen', mark: s.mark + 1 })); };

/** instructions run before the window draws again (Continue, Over, Out and Loop go on in parts) */
const DEBUG_SLICE = 400_000;
/** the bytes of a watchpoint the list of breakpoints shows (and that are compared with what they were) */
export const WATCH_SHOWN = 16;

export interface Debugging {
  m: ScriptMachine | AsmC64;
  p: ReasmDebugProgram;
  /** the registers, and the watched bytes, before the last step: what it changed is marked */
  prev: DebugRegs | null;
  watched: Map<Addr, number> | null;
  /** how many times the run was at each breakpoint with its condition holding (a stop or not: every n-th stops) */
  hits: Map<Addr, number>;
  /** the watchpoints through the run (spec 13.2f): the access the next instruction makes, and what was seen of each
   *  (its reads, its writes, the last write); and the one the run stopped at, while it stands there */
  watch: WatchState;
  watchHit: WatchHit | null;
  /** the square of the screen the run stopped at (spec 13.2g), while it stands there */
  screenHit: ScreenHit | null;
  /** what the whole C64 was given besides the program, in words (the disk in drive 8, the tape in the datasette) */
  has: string[];
  /** the cartridge attached to Mimir's C64 that the machine was started with (spec 13.2h; null: none): another
   *  attached, or this one detached, starts the run anew */
  attach: AttachedCart | null;
  /** where the files have the bytes that are at an address outside them, when the program copied them there (-1: they
   *  are no copy), with the bytes the answer was for (`sig`: asked again when they are others) */
  copies: Map<Addr, { sig: number; from: number }>;
}

/**
 * Where a run is shown (spec 13.2c). `at` is the CPU's address, `addr` what the debugger goes by (the breakpoints,
 * the listing's mark):
 *  - `listing`: the listing's instruction there (a cartridge's bank: its bank address), still what memory has;
 *  - `copy`: memory outside the files that holds a copy of the files' bytes (a mover put its code at $0200 and
 *    jumped to it): `addr` is the instruction it was copied from;
 *  - `live`: RAM the listing does not have, or no longer has as it is (a part the program loaded, code it unpacked
 *    or made, also over its own), or has as data: shown as the memory is now, `addr` is the address itself;
 *  - `rom`: the KERNAL, BASIC, a bank the project does not have.
 */
export interface RunPlace { at: Addr; addr: Addr; kind: 'listing' | 'copy' | 'live' | 'rom' }

function whereOf(d: Debugging, has: (a: Addr) => boolean, a?: Addr): RunPlace {
  const m = d.m, at = (a ?? m.cpu.pc) & 0xffff, listed = placeOf(m, has, at);
  const ram = !(m instanceof AsmC64) || m.m.map[at >> 8] <= 1, peek = (x: Addr) => m.peek(x);
  // the listing has it: a cartridge's ROM and a relocated block's place as they are, the files' own bytes while
  // memory still has them and the listing has an instruction there
  const { written, ops } = d.p.check;
  if (has(listed) && (!ram || listed !== at || !written[at] || (!!ops[at] && asListed(d.p.check, peek, at)))) return { at, addr: listed, kind: 'listing' };
  if (!ram) return { at, addr: listed, kind: 'rom' };
  const sig = peek(at) | (peek((at + 1) & 0xffff) << 8) | (peek((at + 2) & 0xffff) << 16), was = d.copies.get(at);
  let from = was && was.sig === sig ? was.from : -2;
  if (from === -2) { from = copiedFrom(d.p.check, peek, at) ?? -1; d.copies.set(at, { sig, from }); }
  // (a copy of bytes the listing has as an instruction: else the memory is shown as it is)
  return from >= 0 && has(from) && ops[from] ? { at, addr: from, kind: 'copy' } : { at, addr: at, kind: 'live' };
}

/** What a run has shown so far, for its findings (reasmRunFindings): the program it ran, what ran (the machine's own
 *  count, filled as it goes), the machine's memory at its last stop, and the trace of its last instructions (the
 *  machine's own too); `n` tells one stop from the next. It is kept
 *  when the debugger stops, until the next Debug. */
export interface ReasmSeen {
  p: ReasmDebugProgram; cover: Uint16Array; mem: Uint8Array; trace: RunTrace | null; n: number;
  /** where the time went (the machine's own count, filled as it goes), the C64's time it covers (null: memory only),
   *  and the raster time of the last frames (the whole C64; null: memory only) */
  profile: Profile | null; seconds: number | null; raster: RasterSummary | null;
  /** the run is going on (what is here is as of a moment ago) */
  running: boolean;
  /** where the program has had its screen (AsmC64.screensShown; none: memory only), for the sprite pointers' names */
  screens: readonly Addr[];
}

/** the debugger's names with the sprite pointers of the screens the machine has shown (memory only: as they are) */
export const namesOnScreens = (names: ReadonlyMap<Addr, string>, m: unknown): ReadonlyMap<Addr, string> =>
  (names instanceof DebugNames && m instanceof AsmC64 ? names.onScreens(m.screensShown()) : names);

/** the machine's memory for Memory and Graphics, as it is now (a cartridge's ROM where it is mapped: `cart`, and
 *  `space` the listing's space of the bank it shows) */
export interface ReasmLive { mem: Uint8Array; pc: Addr; whole: boolean; running: boolean; n: number; cart: boolean; space: number }

/**
 * Where the listing has the machine's address `a` (its PC when not given): the address itself, or in the whole C64
 * with a cartridge the bank address of the ROM mapped there (AsmC64.here); RAM that the listing has only in the space
 * of the bank shown (a block of that bank relocated to run there) is that space's. `has`: the listing has the address.
 */
export function placeOf(m: ScriptMachine | AsmC64, has: (a: Addr) => boolean, a?: Addr): Addr {
  if (!(m instanceof AsmC64)) return a ?? m.cpu.pc;
  const at = m.here(a);
  if (m.cart && at < SPACE && !has(at)) { const s = m.space; if (s && has(s * SPACE + at)) return s * SPACE + at; }
  return at;
}

export interface ReasmDebugHost {
  A: Pick<AnalysisResult, 'insLen' | 'basics' | 'entry' | 'files'>;
  project: ReasmDebugProject;
  /** the program's names by address (the listing's labels), and any address in words (`loop`, `loop+3`, `$c000`) */
  labels: ReadonlyMap<Addr, string>;
  nameOf: (a: Addr) => string;
  /** an address of the listing as a row shows it: `$8123`, a cartridge's bank with it (`3:$8123`) */
  addrText: (a: Addr) => string;
  /** the names for code in the listing's space `space` (a cartridge's bank: its own names at its addresses, by the
   *  CPU's address) */
  namesIn: (space: number) => ReadonlyMap<Addr, string>;
  breakpoints: ReadonlySet<Addr>;
  /** the list of breakpoints (spec 13.2e): the breakpoints switched off there (they are shown, and no run stops at
   *  them), the stops' names and switches by key, and the list asked for */
  breakOff: ReadonlySet<Addr>;
  breakInfo: Readonly<Record<string, BreakInfo>>;
  onBreakList: () => void;
  /** a breakpoint put on (or taken off) an address the listing has no instruction at: the live code's */
  onBreakpoint: (a: Addr) => void;
  /** the breakpoints in the 1541's code (the project's: addresses of the drive's own memory), and one put on or
   *  taken off */
  driveBreaks: ReadonlySet<number>;
  /** (those of them that are on: what the drive's CPU stops at) */
  driveLive: ReadonlySet<number>;
  onDriveBreak: (a: number) => void;
  /** the breakpoints' conditions (the project's, by address), the names an expression may use, and the dialog for
   *  the one at `a` asked for */
  breakConds: Readonly<Record<number, BreakCond>>;
  names: ReadonlyMap<string, number>;
  onBreakCond: (a: Addr) => void;
  watches: readonly Addr[];
  /** the memory whose access stops the run (the project's), and one of them switched (put in, or taken away) */
  accessStops: readonly AccessStop[];
  /** (those of them that are on: what a run stops at) */
  accessLive: readonly AccessStop[];
  /** the watchpoints as a run follows them (spec 13.2f): the project's, with the bytes of the watch list that have
   *  none; one that is switched off is watched still and never stops (watchedStops) */
  watchStops: readonly AccessStop[];
  onAccessStop: (range: { start: Addr; end: Addr }, on: AccessStop['on']) => void;
  /** the squares of the C64's screen that are watched (spec 13.2g: the project's, one switched off with `off`), and
   *  one marked on the screen: put in, or taken away when it is watched already */
  screenStops: readonly (ScreenStop & { off?: boolean })[];
  onScreenMark: (at: { x: number; y: number }) => void;
  /** the project's cheats (spec 13.2d): the ones that are on are written into the machine's memory as the run goes
   *  (over code where the code they replace is, a freeze each frame), and taken out when they are switched off */
  cheats: readonly Cheat[];
  /** a number or an address as typed in the panel: $hex, %binary, decimal, a name of the program's (`loop+2`) */
  valueOf: (text: string) => number | null;
  /** memory the run wrote, to be a file of the project (`add`) or a project of its own: its bytes from `start`, the
   *  instruction the run jumped to in it (`entry`), and $01 as it was then (the whole C64; null: not known) */
  onTakeMemory: (m: { start: Addr; bytes: Uint8Array; entry: Addr; port: number | null }, add: boolean) => void;
  /** the tape in the datasette now (a .tap; null: none, or a T64, which has no pulses): another put in while the whole
   *  C64 is debugged goes into its datasette */
  tapeNow: Uint8Array | null;
  /** the tape a run of the whole C64 starts with in the datasette, PLAY down, wound to pulse `at` (null: none); asked
   *  for as Debug starts (it may put another in: the one the program's file came from). `asIs`: a snapshot of the
   *  library had its own mounted again: the one in, where it stood then */
  tapeForRun: (asIs?: boolean) => { tap: Uint8Array; at: number } | null;
  /** The tape the program's file is on and where its file starts, when it is a KERNAL file that starts itself as it
   *  loads (it loads over the system's vectors: a boot file whose loader takes over through one of them while the
   *  KERNAL is still reading it): Debug in the whole C64 has the KERNAL load it, LOAD typed at READY. Null: the
   *  program is put in memory and started. Asked for as Debug starts. */
  loadFromTape: () => AsmC64TapeLoad | null;
  /** The disk the program's file is on, when it is a file that starts itself as it loads (it loads over the system's
   *  vectors: BASIC goes on through one of them when the LOAD is done, the KERNAL through another for each byte):
   *  Debug in the whole C64 has the KERNAL load it, LOAD"name",8,1 typed at READY. Null: the program is put in memory
   *  and started. Asked for as Debug starts. */
  loadFromDisk: () => AsmC64DiskLoad | null;
  /** the disk in drive 8 now (null: none): another put in while the whole C64 is debugged goes into its drive, as a
   *  hand changes it */
  disk: Uint8Array | null;
  /** the disk a run of the whole C64 starts with in drive 8; asked for as Debug starts (it may put another in: the one
   *  the program was loaded from), with its name (the one put in is not in `media` yet). `asIs`: the one in,
   *  as a snapshot of the library had it */
  diskForRun: (asIs?: boolean) => { bytes: Uint8Array; name: string | null } | null;
  /** the disks and the tapes mounted, for the buttons beside the C64's screen */
  media: ReasmMedia;
  toast: (msg: string, kind?: ToastKind) => void;
  /** a context menu at the screen's `x`, `y` (the timeline of loads' stops) */
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
  /** the machine's memory at `a` in the Memory tab (memory a load wrote that the listing does not have) */
  onMemory: (a: Addr) => void;
  /** the debugger stopped at this address of the program (or is running for it): the listing shows it */
  onPlace: (a: Addr) => void;
  /** the listing has the address: the files' bytes, and where a relocated block runs */
  has: (a: Addr) => boolean;
}

/** The disks mounted (spec 13.5r) by their file names and the one in drive 8 (-1: none), the tapes and the one in the
 *  datasette; one of them put in, or the next (after the last, the first) */
export interface ReasmMedia {
  disks: readonly string[]; diskAt: number; onDisk: (i: number) => void; onNextDisk: () => void;
  tapes: readonly string[]; tapeAt: number; onTape: (i: number) => void; onNextTape: () => void;
  /** the whole C64 set back in time has this disk in its drive, this tape in its datasette: the one of those mounted
   *  that it is goes in here too (none of them: nothing) */
  onDiskIs: (bytes: Uint8Array) => void; onTapeIs: (bytes: Uint8Array) => void;
}

export interface ReasmDebugger {
  /** debugging; `busy`: running on (Continue, Over a long routine) */
  on: boolean;
  busy: boolean;
  whole: boolean;
  /** running on in the C64's own time (Continue in the whole C64), its screen live: not a run that is over in a
   *  moment (Over, Out, Loop, To cursor) */
  timed: boolean;
  /** the C64's and the drive's code followed side by side (the whole C64; kept for the next Debug too): the drive's
   *  code where its CPU is, in a column beside the C64's live code (which has the listing's place either way) */
  follow: boolean;
  setFollow: (on: boolean) => void;
  /** stopped: the listing's address of the instruction that runs next (null: the listing does not have it); `site`:
   *  with it outside the program's bytes, the JSR of the program whose routine is running (or the instruction an
   *  interrupt came before); `atBp`: on a breakpoint. `place`: where the run is and how it is shown, running or
   *  stopped; `liveAt`: stopped in memory the listing does not have, the address (the live code shows it) */
  pc: Addr | null;
  place: RunPlace | null;
  liveAt: Addr | null;
  site: { at: Addr; by: 'jsr' | 'interrupt' } | null;
  atBp: boolean;
  kind: ReasmMachineKind;
  setKind: (k: ReasmMachineKind) => void;
  live: ReasmLive | null;
  seen: ReasmSeen | null;
  /** the joystick the PC's keys are on the C64's screen (the whole C64; kept for the next Debug too) */
  joy: ReasmJoy;
  setJoy: (j: ReasmJoy) => void;
  /** the run stops where it jumps into code the program wrote (kept for the next Debug too), and where it stopped
   *  for that: the instruction it jumped to and the one that jumped (null: it did not) */
  stopWritten: boolean;
  setStopWritten: (on: boolean) => void;
  entered: { at: Addr; from: Addr } | null;
  /** the whole C64's stops on loads (the timeline's right-click; kept for the next Debug while the window is open): one
   *  put in or taken away, all taken away, and the menu of those that fit a place of the timeline */
  loadStops: readonly LoadStop[];
  switchLoadStop: (s: LoadStop) => void;
  clearLoadStops: () => void;
  loadMenu: (x: number, y: number, at: LoadPlace) => void;
  /** the whole C64 set back (or, in what is recorded, forward) to `cycles` after the run started: a click in the
   *  timeline, with the run's past kept (the C64 screen's Rewind) */
  goToTime: (cycles: number) => void;
  /** the memory the run wrote around where it jumped to, into the project (`add`) or as a project of its own */
  takeMemory: (add: boolean) => void;
  /** start debugging (`from`: at this address instead of the program's start; `go`: and run on to a breakpoint;
   *  `until`: and run on to this address; `as`: in this machine, which Debug is then set to run in) */
  /** `lib`: a snapshot of the library's (spec 10.6; `media`: its disks and tapes are mounted) the Debug goes on from, in the whole C64: the machine as the
   *  snapshot has it, in the place of the program's own start. `o`: as Build & Run starts it (ReasmStartOptions) */
  start: (from?: Addr | null, go?: boolean, until?: Addr | null, as?: ReasmMachineKind, lib?: { vsf: Uint8Array; name: string; media?: boolean }, o?: ReasmStartOptions) => Promise<void>;
  /** the debugger as it is this moment, whatever render the caller is from (a script's requests, done one after the
   *  other: App): the run debugged (null: none), and whether it runs on or is being started */
  now: () => { d: Debugging | null; busy: boolean };
  /** stopped: `n` instructions on (a breakpoint stops it first) */
  steps: (n: number) => void;
  /** run on to the instruction at `a` (not debugging yet: Debug from the start, and on to it) */
  runTo: (a: Addr) => void;
  /** stopped in the whole C64: on until the drive's CPU gets to the instruction at `a` of its own memory (a
   *  breakpoint, the C64's or the drive's, stops it first; Pause too) */
  driveRunTo: (a: number) => void;
  /** stopped in the whole C64: a step of the drive's alone, one instruction of the 1541's CPU, the C64 following in
   *  time (it runs only as far as the drive's instruction needs it to) */
  driveStep: () => void;
  /** stopped in the whole C64: on, fast, to the first instruction on raster `line` (on it now: its next time round);
   *  a breakpoint stops it first */
  runToLine: (line: number) => void;
  /** the code at an address of the machine's shown (`why`: what is there, in words): the listing's instruction where
   *  memory still has it as the listing does (the listing, its cursor on it), else the live code there, in the PC's
   *  place until the run moves. For a write's dot on the C64 screen, whose instruction may be in a part the program
   *  loaded or unpacked */
  showAt: (a: Addr, why?: string | null) => void;
  /** the place the live code shows in the PC's (showAt), while the run stands where it was asked for; null: the PC's */
  look: LiveLook | null;
  /** a Pause stopped the run: the line it stands at is lit for a moment, in the listing and the live code (usePcFlash) */
  pcFlash: boolean;
  /** the profile counts again from where the run is (what ran before is left out) */
  resetProfile: () => void;
  /** stopped: a register given another value (the PC: the instruction that runs next), and bytes written into memory
   *  from `a` on, as the CPU writes them */
  setReg: (reg: keyof DebugRegs, value: number) => void;
  /** stopped: the PC put on the listing's instruction at `a` (a cartridge: one of the bank it shows now) */
  setPcAt: (a: Addr) => void;
  poke: (a: Addr, bytes: readonly number[]) => void;
  /** stopped: what the screen editor drew, written into the machine's screen (spec 10.9: its screen codes where the
   *  VIC has the screen, colour RAM, the border and the background, whatever is banked in) */
  screenWrite: (writes: readonly ScreenDocWrite[]) => void;
  /** the machine's memory as it is this moment, running or stopped (the whole C64: its 64 KB of RAM, whatever is banked
   *  in over it; memory only: the program's memory), for the Cheats tab's search; null: not debugging. And a byte of
   *  it written, running or stopped */
  ram: () => Uint8Array | null;
  pokeRam: (a: Addr, v: number) => void;
  /** what ran so far, by address (the machine's own count; null: not debugging) */
  cover: () => Uint16Array | null;
  step: () => void; over: () => void; out: () => void; loop: () => void; cont: () => void; pause: () => void;
  /** Step back: the whole C64 as it was before the instruction it ran last (its past kept: Rewind), and whether one
   *  can be taken as the run stands */
  back: () => void;
  canBack: boolean;
  /** Over and Out backwards: back over the routine or the interrupt that returned last, and back to before the
   *  routine the PC is in was called (and whether that call is within the past kept) */
  backOver: () => void;
  backOut: () => void;
  /** a step back (so many instructions), back over or back out, for a script (debug.live): done, or why it was not */
  goBack: (how: 'step' | 'over' | 'out', steps?: number) => string | void;
  canBackOut: boolean;
  /** Run back: Continue with the time going the other way (spec 10.7, Körning baklänges). The whole C64 goes back to
   *  the last moment before where it stands at which a run would have stopped: a breakpoint, a watchpoint, a
   *  breakpoint in the drive's code, a stop on loads; with none, to the earliest time the run's past is kept from.
   *  Pause stops it as far back as it has looked. `backward`: it is going on */
  runBack: () => void;
  backward: boolean;
  /** the cartridge in the whole C64's port has a freeze button that works now, and the button pressed: the CPU takes
   *  its NMI after the instruction it is in, and the cartridge has the machine from there */
  canFreeze: boolean;
  freeze: () => void;
  /** the whole C64's reset button pressed: the C64, its 1541 and the cartridge in its port start anew, memory as it
   *  is and nothing typed (AsmC64.reset) */
  reset: () => void;
  /** stop debugging where it is (`quiet`: nothing is said, the program in the window is another now) */
  stop: (quiet?: boolean) => void;
  /** Snapshots (spec 10.7): the whole C64 as it stands kept, running or stopped (`takeSnap`; `snapWhy`: why none can
   *  be taken now, null when one can), and the C64 set back to one (`goSnap`; `lastSnap`: to the one taken last). A
   *  snapshot of a Debug that was stopped takes that Debug up again. `dropSnaps`: all let go (another program in the
   *  window) */
  takeSnap: () => void;
  /** as a script asks for them (debug.live.takeSnapshot, restoreSnapshot): a snapshot taken, with the name it gave
   *  (the snapshot, or why none was taken), and the C64 set back to one (why it was not; null: it was) */
  snapTake: (name?: string) => DebugSnap | string;
  snapGo: (s: DebugSnap) => string | null;
  snapWhy: string | null;
  /** the snapshots taken in this window's project, the newest first */
  snaps: readonly DebugSnap[];
  goSnap: (s: DebugSnap) => void;
  lastSnap: () => void;
  dropSnaps: () => void;
  /** the condition of the breakpoint at `a` as it is now: null when it has none, else whether it holds (an
   *  expression that cannot be read: `error`, and it holds) */
  condNow: (a: Addr) => { holds: boolean; error?: string } | null;
  /** the watchpoint that stops the run before the instruction it stands at (null: none, or the run goes on) */
  watchNext: () => { stop: AccessStop; addr: Addr; how: 'read' | 'write' | 'rmw' } | null;
  /** (the bar and the side panel read these) */
  d: Debugging | null;
  host: ReasmDebugHost;
  c64Keys: (e: React.KeyboardEvent, down: boolean) => void;
  c64Release: () => void;
}

/** How Build & Run starts the program in Mimir's C64 (spec 13.2): `files`, the built files by the project's file where
 *  the scripts that run before Build & Run changed them (null: the file as the project has it); `once`: the machine
 *  start is given (`as`) is for this run only, what Debug runs in stays as it was picked; `byCart`: the run is started
 *  anew because a cartridge was attached to Mimir's C64 or detached (spec 13.2h), which was said then */
export interface ReasmStartOptions {
  files?: readonly ({ load: Addr; bytes: Uint8Array } | null)[] | null;
  once?: boolean;
  byCart?: boolean;
}

/** two cheats write the same bytes */
const samePokes = (a: Cheat, b: Cheat): boolean => a.pokes === b.pokes || (a.pokes.length === b.pokes.length && a.pokes.every((p, i) => p.at === b.pokes[i].at && p.value === b.pokes[i].value && p.was === b.pokes[i].was));

/** where the code at `a` is when it is not the program's: the ROM a C64 has there, or memory the program did not load */
const outside = (a: Addr): string => (a >= 0xe000 ? 'the KERNAL' : a >= 0xa000 && a < 0xc000 ? 'BASIC' : 'memory the program did not load');

export function useReasmDebug(host: ReasmDebugHost): ReasmDebugger {
  const h = useRef(host); h.current = host;
  const setC64 = useScripts(s => s.setC64);
  const [kindNow, setKindState] = useState<ReasmMachineKind>(readKind);
  const kind = kindNow;
  const [stopWritten, setStopWrittenState] = useState<boolean>(() => store.get<boolean>(WRITTEN_KEY, false) === true);
  const writtenRef = useRef(stopWritten); writtenRef.current = stopWritten;
  const lookS = useRun(s => s.look);
  const setStopWritten = (on: boolean) => { store.set(WRITTEN_KEY, on); setStopWrittenState(on); };
  const [follow, setFollowState] = useState<boolean>(() => store.get<boolean>(FOLLOW_KEY, false) === true);
  const setFollow = (on: boolean) => { store.set(FOLLOW_KEY, on); setFollowState(on); };
  const [timed, setTimed] = useState(false);
  const [joy, setJoyState] = useState<ReasmJoy>(() => { const v = store.get<number>(JOY_KEY, 0); return v === 1 || v === 2 ? v : 0; });
  const joyRef = useRef(joy); joyRef.current = joy;
  /** the joystick's switches held now */
  const joyHeld = useRef(0);
  const setJoy = (j: ReasmJoy) => {
    // (the other port's switches are let go)
    const m = dbgRef.current?.m;
    if (m instanceof AsmC64) { m.setJoy(1, 0); m.setJoy(2, 0); }
    joyHeld.current = 0;
    store.set(JOY_KEY, j); setJoyState(j);
  };
  const [entered, setEntered] = useState<{ at: Addr; from: Addr } | null>(null);
  const enteredRef = useRef<{ at: Addr; from: Addr } | null>(null);
  // the stops on loads: the run's MediaLog has them as they change (a run going on reads them at its next instruction)
  const [loadStops, setLoadStopsState] = useState<readonly LoadStop[]>([]);
  const loadStopsRef = useRef<readonly LoadStop[]>([]);
  const setLoadStops = (next: readonly LoadStop[]) => {
    loadStopsRef.current = next; setLoadStopsState(next);
    const m = dbgRef.current?.m;
    if (m instanceof AsmC64) m.media?.setStops(next);
  };
  const switchLoadStop = (s: LoadStop) => {
    const cur = loadStopsRef.current, on = cur.some(x => sameLoadStop(x, s));
    setLoadStops(on ? cur.filter(x => !sameLoadStop(x, s)) : [...cur, s]);
    h.current.toast(on ? `The run no longer stops ${loadStopText(s)}` : `The run stops ${loadStopText(s)}${dbgRef.current?.m instanceof AsmC64 ? '' : ' (in the whole C64)'}`, 'info');
  };
  const clearLoadStops = () => setLoadStops([]);
  const loadMenu = (x: number, y: number, at: LoadPlace) => {
    const cur = loadStopsRef.current;
    const items: MenuItem[] = [{ header: 'Stop the run' }, ...loadStopChoices(at).map(s => ({ label: upFirst(loadStopText(s)), checked: cur.some(x => sameLoadStop(x, s)), run: () => switchLoadStop(s) }))];
    const m = dbgRef.current?.m, time = at.time;
    if (m instanceof AsmC64 && m.past && time != null) items.unshift({ label: `Set the C64 ${time > m.cycles ? 'on' : 'back'} to ${secondsText(time)}`, run: () => goToTime(time) }, { sep: true });
    if (cur.length) items.push({ sep: true }, { label: `Take away all ${cur.length} stop${cur.length === 1 ? '' : 's'} on loads`, run: clearLoadStops });
    // (Rewind, as the switch in the screen's Views: the run's past kept, or not)
    if (m instanceof AsmC64) { const st = useScripts.getState(); items.push({ sep: true }, { label: 'Going back in time (Rewind)', checked: st.c64.back, run: () => st.setC64({ back: !st.c64.back }) }); }
    h.current.onMenu(x, y, items);
  };
  /** the run is at an instruction it jumped to in code the program wrote: said, and what is written so far is known
   *  from here (the next hand-over, a second stage's, is found the same way) */
  const handOver = (d: Debugging): boolean => {
    if (!entersWritten(d.m)) return false;
    enteredRef.current = { at: d.m.cpu.pc, from: d.m instanceof AsmC64 ? d.m.atHere : d.m.at };
    d.m.markWrites();
    return true;
  };
  const setKind = (k: ReasmMachineKind) => { store.set(KIND_KEY, k); setKindState(k); };
  const [dbg, setDbg] = useState<Debugging | null>(null);
  // (set only where dbg is set, never from a render: a render of a store's update before React has taken setDbg's would
  // put the old value back, and a run started at once, as Debug from here's, would stop there)
  const dbgRef = useRef<Debugging | null>(null);
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false), pauseReq = useRef(false), starting = useRef(false);
  // (a Pause, not a breakpoint or the end, stopped the run going on: the line it stands at is lit for a moment)
  const byPause = useRef(false), flashes = usePcFlash();
  // (leaving the window's project: the run stops)
  useEffect(() => () => { pauseReq.current = true; dbgRef.current = null; }, []);
  /** VICE's ROMs for the whole C64 (asked for once; null: there are none) */
  const roms = useRef<Roms | null | undefined>(undefined);
  /** the C64's picture shown: stopped (`now`) this frame as far as the beam has got; running, the last frame drawn
   *  whole, or slower than the C64 (`slow`) the picture as the beam draws it, the frame before after the beam */
  const showPic = (m: AsmC64, now: boolean, slow = false) => useRun.setState(s => ({ pic: { p: slow ? m.pictureSoFar() : m.picture(now), n: (s.pic?.n ?? 0) + 1, beam: m.beam(), lines: slow ? m.vicLinesSoFar() : m.vicLines(now), writes: m.vicWrites(now || slow), sprites: slow ? m.vicSpritesSoFar() : m.vicSprites(now), cycles: cyclesFor(m, now || slow), media: m.timeline() } }));
  /** a frame of a run backwards' film (RunBack.picture): the picture the run had drawn then, with its raster lines, the
   *  marks of its writes to the VIC and its sprites' boxes, the raster beam at the film's time in it (RunBack.marks), and
   *  the timeline at its time */
  const showFilm = (m: AsmC64, f: BackFrame, k: FilmMarks | null) => useRun.setState(s => { const t = m.timeline(); return { pic: { p: { width: VIC_SCREEN.width, height: VIC_SCREEN.height, pixels: f.pixels }, n: (s.pic?.n ?? 0) + 1, beam: k?.beam ?? null, lines: k?.lines ?? [], writes: k?.writes ?? [], sprites: k?.sprites ?? [], cycles: null, media: t ? { ...t, at: f.at } : null } }; });
  /** the speed a run in the C64's time goes at, measured (null: none goes on) */
  const showRate = (rate: number | null) => { if (useRun.getState().rate !== rate) useRun.setState({ rate }); };
  const [live, setLive] = useState<ReasmLive | null>(null);
  const [seen, setSeen] = useState<ReasmSeen | null>(null);
  const memOf = (d: Debugging) => (d.m instanceof AsmC64 ? d.m.m.ram.slice() : asmMachineMemory(d.m));
  /** what the debugger goes by for the machine's PC (or its address `a`): the listing's address of it, the one a copy
   *  was made from, else the address itself (whereOf) */
  const at = (m: ScriptMachine | AsmC64, a?: Addr) => { const d = dbgRef.current; return d && d.m === m ? whereOf(d, h.current.has, a).addr : placeOf(m, h.current.has, a); };
  /** what the run has shown as it stands now (each stop, and as it ends) */
  const see = (d: Debugging, mem = memOf(d), running = false) => {
    const cover = d.m.cover; if (!cover) return;
    const whole = d.m instanceof AsmC64 ? d.m : null, names = h.current.labels;
    setSeen(s => ({ p: d.p, cover, mem, trace: d.m.trace, n: (s?.n ?? 0) + 1, profile: d.m.profile, seconds: whole ? whole.seconds : null, raster: whole ? whole.rasterTime(a => names.get(a) ?? null) : null, running, screens: whole ? whole.screensShown() : [] }));
  };
  const liveAt = useRef(0);
  const publishLive = (d: Debugging, running: boolean) => {
    const now = performance.now();
    if (running && now - liveAt.current < 300) return;
    liveAt.current = now;
    // (one attached beside the program is not the listing's: Memory and Graphics show the RAM, where the program is)
    const whole = d.m instanceof AsmC64, mem = memOf(d), c64m = d.m instanceof AsmC64 ? d.m : null, cart = !!c64m?.cart && !c64m.attached;
    // (a cartridge: Memory and Graphics show what the CPU sees, the ROM of the bank shown where it is mapped)
    setLive(l => ({ mem: cart ? c64m!.memory() : mem, pc: d.m.cpu.pc, whole, running, n: (l?.n ?? 0) + 1, cart, space: c64m?.space ?? 0 }));
    // (what the run shows, a few times a second while it goes on)
    see(d, mem, running);
  };
  /** the breakpoints' conditions read into functions (read again when the project's conditions or its names change) */
  const conded = useRef<{ of: Readonly<Record<number, BreakCond>> | null; names: ReadonlyMap<string, number> | null; map: Map<Addr, ReadyCond> }>({ of: null, names: null, map: new Map() });
  const condsOf = () => { const { breakConds, names } = h.current; if (conded.current.of !== breakConds || conded.current.names !== names) conded.current = { of: breakConds, names, map: readyConds(breakConds, names) }; return conded.current.map; };
  /** what a condition reads of the machine as it stands */
  const condCtx = (m: ScriptMachine | AsmC64): CondContext => { const c = m.cpu; return { a: c.a, x: c.x, y: c.y, s: c.s, p: c.p, pc: c.pc, peek: a => m.peek(a), raster: m instanceof AsmC64 ? m.m.vic.line : 0, cycle: m instanceof AsmC64 ? m.m.vic.lineCycle : 0 }; };
  /** the watchpoints ready for a run (made again when the project's change, or the names their conditions use; what a
   *  run saw of one that is gone goes with it) */
  const watching = useRef<{ of: readonly AccessStop[] | null; names: ReadonlyMap<string, number> | null; set: WatchSet | null }>({ of: null, names: null, set: null });
  const watchOf = (d: Debugging | null = dbgRef.current): WatchSet | null => {
    const { watchStops, names } = h.current, w = watching.current;
    if (w.of !== watchStops || w.names !== names) { watching.current = { of: watchStops, names, set: watchSet(watchStops, names) }; if (d) keepWatchSeen(d.watch, watching.current.set); }
    return watching.current.set;
  };
  /** the bytes on the watch list and the first bytes of each watchpoint, as they are now */
  const watchedNow = (d: Debugging) => {
    const out = new Map(h.current.watches.map(a => [a, d.m.peek(a)] as [Addr, number]));
    for (const s of h.current.watchStops) for (let a = s.start; a < Math.min(s.end, s.start + WATCH_SHOWN); a++) if (!out.has(a)) out.set(a, d.m.peek(a));
    return out;
  };
  const before = (d: Debugging) => { d.prev = regsOf(d.m); d.watched = watchedNow(d); d.watchHit = null; d.screenHit = null; };
  /** the access the instruction at the PC makes is kept for the watchpoints (it runs next, without being asked about) */
  const watchArm = (d: Debugging) => {
    const ws = watchOf(d), m = d.m;
    if (ws) watchBefore(ws, d.watch, a => m.peek(a), m.cpu, () => at(m), () => condCtx(m), false); else d.watch.pending = null;
  };
  /** one instruction, the watchpoints following it (a change it made is said where the run stands) */
  const stepOne = (d: Debugging) => {
    watchArm(d);
    const m = d.m, ok = m.step(), ws = watchOf(d);
    if (ws) { const hit = watchAfter(ws, d.watch, a => m.peek(a), m.at, () => condCtx(m)); if (hit) d.watchHit = hit; }
    return ok;
  };
  /** (the run goes on, or is changed by hand: it no longer stands where it jumped into written code) */
  const left = () => { if (enteredRef.current) { enteredRef.current = null; setEntered(null); } };
  /** how a run that ended (or was stopped in the whole C64) stands, in a sentence */
  const endText = (d: Debugging): { text: string; ok: boolean } => {
    const where = (a: Addr) => { const l = at(d.m, a); return d.p.check.written[l] ? h.current.nameOf(l) : null; };
    if (d.m instanceof AsmC64) return { text: asmC64Text(d.m, where), ok: !d.m.end };
    const r = d.m.result();
    return { text: asmEndText(r, where, a => !!d.p.check.written[a]), ok: endedWell(r.end) };
  };
  const finish = (d: Debugging) => {
    setDbg(null); dbgRef.current = null; setLive(null);
    enteredRef.current = null; setEntered(null);
    see(d);
    const { text, ok } = endText(d);
    h.current.toast(text, ok ? 'ok' : 'warn');
    parked(d);
  };
  /** A Debug is left (stopped, ended, or another taken up in its place): where snapshots keep its machine, the past
   *  the machine kept is let go (the memory it took; a snapshot gone to starts it again). */
  const parked = (d: Debugging) => { if (d.m instanceof AsmC64 && debugSnaps('reasm').some(x => x.run === d)) d.m.keepPast(false); };
  // --- breakpoints in the drive's code (the whole C64) ---
  /** the drive's instruction a run goes on to (driveRunTo; null: none), and the stop met that was said */
  const driveTo = useRef<number | null>(null);
  const driveTold = useRef<object | null>(null);
  /** the machine's stops in the drive's code: the project's breakpoints there, and where a run goes on to */
  const driveStopsTo = (m: Debugging['m']) => {
    if (!(m instanceof AsmC64)) return;
    const t = driveTo.current, b = h.current.driveLive;
    m.setDriveStops(t == null ? b : [...b, t]);
  };
  // (one set or removed while it is debugged, or as it runs, is the machine's at once)
  useEffect(() => { const d = dbgRef.current; if (d) driveStopsTo(d.m); }, [dbg, host.driveLive]);
  /** the squares of the screen the whole C64 watches (spec 13.2g): the project's. They are the machine's own, put back
   *  with it when it is set back in time: set again then */
  const screensTo = (m: Debugging['m']) => { if (m instanceof AsmC64) m.setScreenStops(h.current.screenStops); };
  useEffect(() => { const d = dbgRef.current; if (d) { screensTo(d.m); if (!busyRef.current) setTick(t => t + 1); } }, [dbg, host.screenStops]);
  /** the debugger stopped: the listing at its instruction (outside the program, at the one it is running for) */
  const stopped = (d: Debugging) => {
    if (dbgRef.current !== d) return;
    flashes.clear();
    if (d.m.end) { driveTo.current = null; finish(d); return; }
    if (d.m instanceof AsmC64) {
      // (the drive runs behind the C64: caught up, its CPU stands where it is at the C64's cycle, to be read beside it;
      // at a breakpoint of its own it stands there)
      d.m.driveCaughtUp();
      const dh = d.m.driveHit, to = driveTo.current;
      if (to != null) { driveTo.current = null; driveStopsTo(d.m); }
      if (dh && dh !== driveTold.current) {
        driveTold.current = dh;
        // (its code is shown: a breakpoint of the project's met with the drive's column closed)
        if (!follow) setFollow(true);
        const mine = h.current.driveLive.has(dh.pc);
        if (dh.late && dh.step) h.current.toast(`The drive ran ${dh.late} cycle${dh.late === 1 ? '' : 's'} more than the one instruction: the C64 was reading or writing the serial bus then, and the past is not kept to set it back before that. With Rewind on (the C64 screen's head) a step of the drive's is one instruction`, 'warn');
        else if (dh.step) { /* (a step of the drive's: where it stands is seen) */ }
        else if (dh.late) h.current.toast(`Stopped: drive 8 passed ${mine ? 'its breakpoint at ' : ''}$${h4(dh.pc)} ${dh.late} cycle${dh.late === 1 ? '' : 's'} ago. The C64 was reading or writing the serial bus then, and the past is not kept to set it back before that: with Rewind on (the C64 screen's head) the drive stops at the instruction itself`, 'warn');
        else if (mine || to !== dh.pc) h.current.toast(`Stopped: drive 8 is at its breakpoint at $${h4(dh.pc)}, before the instruction there runs`, 'info');
      }
    }
    // (a square of the screen stopped it: said in the panel, and its square lit on the screen)
    if (d.m instanceof AsmC64) { const sh = d.m.screens.takeHit(); if (sh) d.screenHit = sh; }
    // (a stop on loads met: what it was)
    const hit = d.m instanceof AsmC64 ? d.m.media?.takeHit() : null;
    if (hit) h.current.toast(`Stopped: ${hit}`, 'info');
    publishLive(d, false);
    setTick(t => t + 1);
    if (d.m instanceof AsmC64) showPic(d.m, true);
    // (live code where the listing has bytes of its own, data or what was there before: the listing goes there too)
    const w = whereOf(d, h.current.has), place = w.kind === 'listing' || w.kind === 'copy' ? w.addr : w.kind === 'live' ? (h.current.has(w.at) ? w.at : null) : reasmCallSite(d.p, d.m)?.at;
    if (place != null) h.current.onPlace(place);
  };
  // --- the project's cheats in the run (spec 13.2d) ---
  /** the memory a cheat is read from and written into: the whole C64's RAM itself (the code a cheat is written over
   *  may be under a ROM or the I/O at the moment), the program's memory in Mimir's 6510 */
  const cheatIo = (d: Debugging): [(a: Addr) => number, (a: Addr, v: number) => void] => {
    const m = d.m;
    return m instanceof AsmC64 ? [a => m.m.ram[a & 0xffff], (a, v) => m.pokeRam(a, v)] : [a => m.peek(a), (a, v) => m.poke(a, v)];
  };
  /** the cheats that are on, written where they are not (cheatsApply): as each part of a run starts, and each step */
  const applyCheats = (d: Debugging): number => { const list = h.current.cheats; if (!list.length) return 0; const [pk, po] = cheatIo(d); return cheatsApply(list, pk, po); };
  // (a cheat switched off, removed or changed while the program is debugged: the code it replaced is written back,
  // and the ones on now are written in)
  const cheatsWas = useRef(host.cheats);
  useEffect(() => {
    const was = cheatsWas.current, now = host.cheats; cheatsWas.current = now;
    const d = dbgRef.current; if (!d || was === now) return;
    const [pk, po] = cheatIo(d);
    let n = 0;
    for (const c of was) { if (c.off) continue; const next = now.find(x => x.id === c.id); if (!next || next.off || !samePokes(next, c)) n += cheatRevert(c, pk, po); }
    n += cheatsApply(now, pk, po);
    if (n && !busyRef.current) changed(d);
  }, [host.cheats]); // eslint-disable-line react-hooks/exhaustive-deps
  const ram = (): Uint8Array | null => { const d = dbgRef.current; return !d ? null : d.m instanceof AsmC64 ? d.m.m.ram : asmMachineMemory(d.m); };
  const pokeRam = (a: Addr, v: number) => { const d = dbgRef.current; if (!d) return; cheatIo(d)[1](a & 0xffff, v & 0xff); if (!busyRef.current) changed(d); };
  const cover = (): Uint16Array | null => dbgRef.current?.m.cover ?? null;
  const start = async (from: Addr | null = null, andGo = false, until: Addr | null = null, as?: ReasmMachineKind, lib?: { vsf: Uint8Array; name: string; media?: boolean }, o?: ReasmStartOptions) => {
    if (dbgRef.current || starting.current) return;
    // (a new run goes forwards: it has no past to go back in yet)
    useDebugDir.getState().setBack(false);
    const { A: A0, project, labels, toast } = h.current;
    // (a script's Debug in a machine it names: Debug is set to it, as the arrow beside Debug sets it; Build & Run's
    // is for its run only)
    const kind = as ?? kindNow;
    if (as && as !== kindNow && !o?.once) setKind(as);
    // (Build & Run's: the built files the scripts that run before it changed, in the place of the project's)
    const built = o?.files;
    const A = built?.some(Boolean) ? { ...A0, files: A0.files.map((f, i) => { const b = built[i]; return b ? { ...f, load: b.load, bytes: b.bytes } : f; }) } : A0;
    // (a tape's or a disk's boot file that starts itself as it loads: the whole C64 loads it, as a C64 does)
    // (a cartridge attached to Mimir's C64, spec 13.2h: the whole C64 is taken to READY with it in the port, and the
    // program started there as with nothing in it; with the start left to the cartridge the C64 starts from its reset
    // with the program in memory: nothing is typed, and no file is loaded by the KERNAL)
    const attach = kind === 'c64' && !lib ? useC64Cart.getState().cart : null;
    const p = reasmDebugProgram(A, project, lib ? { labels, snapshot: lib.vsf } : { from, labels, attach, load: from == null && kind === 'c64' && !attach?.own ? h.current.loadFromTape() ?? h.current.loadFromDisk() : null });
    if ('problem' in p) { toast(p.problem, 'warn'); return; }
    let m: ScriptMachine | AsmC64;
    const has: string[] = [];
    // (a cartridge runs in the whole C64 whatever Debug is set to run in: memory only has no expansion port)
    if (kind === 'c64' || p.cart) {
      starting.current = true;
      try {
        if (roms.current === undefined) roms.current = (await kr?.c64Roms().catch(() => null)) ?? null;
        if (!roms.current) { toast('Debugging in the whole C64 needs the ROMs of VICE: set VICE in Settings → Toolchain, or debug in memory only (the arrow beside Debug)', 'err'); return; }
        // (the disk in drive 8 when the ROMs have the 1541's: a program that loads more finds it there)
        // (and the tape in the datasette, PLAY down, where the program's file ended on it)
        const forRun = roms.current.drive ? h.current.diskForRun(lib?.media) : null, inDrive = forRun?.bytes ?? null, tape = h.current.tapeForRun(lib?.media);
        tapePos.current = new Map();
        m = reasmC64(p, { roms: roms.current, disk: inDrive, tape, sids: pickedSids(useScripts.getState().c64.sids) });
        // (the disk's and the tape's names, for the timeline of loads)
        const media = h.current.media;
        m.media?.name(inDrive, forRun?.name ?? null);
        m.media?.name(tape?.tap ?? null, media.tapes[media.tapeAt] ?? null);
        m.media?.setStops(loadStopsRef.current);
        // (a run set back in time that goes on puts the disks and tapes in again as they were changed: the Explorer's
        // follow; set before the past is kept, which keeps the machine's fields as they are then)
        const c64 = m;
        m.onRedo = i => { if (!going.current && (i.kind === 'disk' || i.kind === 'tape')) mediaIs(c64); };
        // (a key or a byte set in a run set back while it stands still: the timeline ends where it stands, at once)
        // (while a run backwards goes on: it ends where the machine stands)
        m.onNewRun = () => { if (backRun.current) backCut.current = true; queueMicrotask(() => { if (dbgRef.current?.m === c64 && !busyRef.current) showPic(c64, true); }); };
        // (the run's past kept, to go back in time by the timeline: the C64 screen's Rewind, with its Timeline on)
        const prefs = useScripts.getState().c64;
        m.keepPast(prefs.back && prefs.loads);
        if (inDrive) has.push('the disk in drive 8');
        if (tape) has.push('the tape in the datasette with PLAY down');
        if (lib) toast(`Debugging from ${lib.name}: the C64 as the snapshot has it${inDrive ? ', the disk in a drive just switched on' : ''}${tape && lib.media ? ', the tape where it stood' : ''}`, 'info');
        // (taken to READY and started there: the bar's note says so; else what to do)
        if (m.cartStart === 'stuck') toast(`${m.attached} did not get to READY (Mimir tried ${CART_KEYS_TRIED.join(', ')} in its start): the C64 runs from the cartridge's reset with the program in memory, and nothing is typed. The program is started from the cartridge, or from READY with SYS${p.entry}`, 'warn');
        else if (m.cartStart === 'own' && !o?.byCart) toast(`${m.attached} is attached with the start left to it: the C64 ${m.atReady ? 'started with it in its expansion port and stands at READY (the cartridge does not take the reset)' : 'starts from the cartridge\'s reset'}, the program in memory and nothing typed. The program is started from the cartridge, or from READY with SYS${p.entry}; Start the program at READY and Detach are in the cartridge's menu in the C64 screen's head`, 'info');
        if (m.loadFailed) toast(`The program's file was not loaded from the ${p.load && 'disk' in p.load ? 'disk' : 'tape'} as a C64 loads it: ${m.loadFailed}. It is put in memory and started with ${m.typed} instead`, 'warn');
        setC64({ open: true });
      } catch (e) { toast(errorText(e), 'err'); return; } finally { starting.current = false; }
    } else {
      try { m = reasmMachine(p, runScreenSize()); } catch (e) { toast(errorText(e), 'err'); return; }
    }
    const d: Debugging = { m, p, prev: null, watched: null, hits: new Map(), watch: newWatchState(), watchHit: null, screenHit: null, has, attach: p.cart?.attached ? attach : null, copies: new Map() };
    showSide('regs'); showCode('live'); lookAway();
    setSeen(null);
    setDbg(d); dbgRef.current = d;
    // (the project's cheats that are on: in the program's memory from its first instruction)
    applyCheats(d);
    driveTo.current = null; driveStopsTo(m); screensTo(m);
    stopped(d);
    if (until != null && at(m) !== until) go(() => at(m) === until);
    else if (andGo) go(null, false, m instanceof AsmC64);
  };
  /** on until `stop` holds, a breakpoint's instruction is next, or the run ends; in parts, so the window keeps drawing
   *  (the whole C64 with `inTime`: in the C64's time at the CPU speed picked in its screen's head, slower than it, its own
   *  or Turbo, which can be changed as it goes; its picture drawn each animation frame).
   *  The breakpoints are read as each part starts: one set while it runs stops it. */
  const go = (stop: ((m: Pick<ScriptMachine, 'cpu'>) => boolean) | null, keepPrev = false, inTime = false) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const mach = d.m, peek = (a: Addr) => mach.peek(a);
    // (a stop on loads met before, by a Step: not this run's; nor a square's of the screen)
    if (mach instanceof AsmC64) { mach.media?.takeHit(); mach.screens.takeHit(); }
    /** the run's stops, and with bytes watched for the Cheats tab each instruction read for what it writes */
    const stops = () => {
      const code = codeStops();
      // (a square of the screen that is watched, spec 13.2g: the machine follows them, and one that stops the run
      // leaves its stop there for after the instruction)
      const sw = mach instanceof AsmC64 && mach.screens.stopping ? mach.screens : null;
      const base = !sw ? code : code ? (m: Pick<ScriptMachine, 'cpu'>) => code(m) || sw.hit != null : () => sw.hit != null;
      if (!cheatWrites.watched) return base;
      return (m: Pick<ScriptMachine, 'cpu'>) => { cheatWrites.note(peek, m.cpu); return base ? base(m) : false; };
    };
    const codeStops = () => {
      const bps = h.current.breakpoints, bpOff = h.current.breakOff, ws = watchOf(d), written = writtenRef.current, conds = condsOf();
      // (the whole C64's stops on loads: one met stops the run after the instruction that met it)
      const ml = mach instanceof AsmC64 && mach.media?.stopping ? mach.media : null;
      if (!stop && !bps.size && !ws && !written && !ml) return null;
      // a breakpoint (on the listing's instruction the PC is at): with a condition only when it holds, and every n-th
      // time (the times are counted)
      // (not one switched off in the list of breakpoints)
      const atBreak = () => { if (!bps.size) return false; const l = at(mach); return bps.has(l) && !bpOff.has(l) && condStops(conds.get(l), condCtx(mach), d.hits, l); };
      // (an access that stops it: the instruction that is about to make it is the next one; a hand-over to code the
      // program wrote: the instruction it jumped to)
      // The watchpoints (spec 13.2f): what the instruction that ran did to them is counted first, and a change (or a
      // write whose condition holds) stops the run after it; then the access the next one makes, which stops before it
      if (ws) {
        const ctx = () => condCtx(mach), by = () => at(mach);
        return (m: Pick<ScriptMachine, 'cpu'>) => {
          const post = watchAfter(ws, d.watch, peek, mach.at, ctx);
          if (post) { d.watchHit = post; return true; }
          if ((stop ? stop(m) : false) || atBreak()) return true;
          const pre = watchBefore(ws, d.watch, peek, m.cpu, by, ctx);
          if (pre) { d.watchHit = pre; return true; }
          return (written && handOver(d)) || (ml != null && ml.hit != null);
        };
      }
      if (written) return (m: Pick<ScriptMachine, 'cpu'>) => (stop ? stop(m) : false) || atBreak() || handOver(d) || (ml != null && ml.hit != null);
      if (ml) return (m: Pick<ScriptMachine, 'cpu'>) => (stop ? stop(m) : false) || atBreak() || ml.hit != null;
      return (m: Pick<ScriptMachine, 'cpu'>) => (stop ? stop(m) : false) || atBreak();
    };
    if (!keepPrev) before(d);
    left();
    // (the instruction the run stands at runs first, without being asked about: the watchpoints are told of it)
    watchArm(d);
    pauseReq.current = false; byPause.current = false; busyRef.current = true; setBusy(true);
    const c64m = d.m instanceof AsmC64 ? d.m : null;
    // (the whole C64's sound, heard as it runs on in its time)
    const snd = c64m && inTime ? soundRun(c64m) : null;
    const done = () => {
      snd?.end();
      busyRef.current = false; setBusy(false); setTimed(false); showRate(null); setEntered(enteredRef.current); if (c64m && inTime) showSide('regs'); stopped(d);
      if (byPause.current) { byPause.current = false; if (dbgRef.current === d && !d.m.end) flashes.flash(d.m.cpu.pc); }
    };
    if (c64m && inTime) {
      setTimed(true);
      showSide('screen');
      const pace = new C64Pace(performance.now());
      // (the VIC's frames drawn when the picture was shown last: the C64 makes 50 pictures a second, and a display of
      // 120 Hz has an animation frame more than twice as often. The picture is shown when there is a new one)
      let shownAt = -1;
      const frame = (t: number) => {
        if (dbgRef.current !== d) { snd?.end(); showRate(null); return; }
        if (pauseReq.current) { done(); return; }
        // the C64's time since the last frame at the speed picked (C64Pace: at most three of its frames' time is made
        // up for, so a window that was busy does not race on; Turbo: as many frames as the animation frame has time for)
        const speed = useScripts.getState().c64.speed;
        applyCheats(d);
        const r = pace.frame(c64m, t, speed, stops(), () => performance.now());
        snd?.frame(speed);
        // (slower than the C64: the picture as the beam makes it, each animation frame)
        const slow = speed !== C64_TURBO && speed < 1;
        if (slow || c64m.framesDrawn !== shownAt) { shownAt = c64m.framesDrawn; showPic(c64m, false, slow); }
        showRate(pace.rate); publishLive(d, true);
        // (the frame that ends the run is drawn by its stop: what is lit as run since the last draw is then the part
        // of a frame that ran up to the stop, not the few cycles the drive is caught up by)
        if (r === 'more') { ticked(); requestAnimationFrame(frame); return; }
        done();
      };
      requestAnimationFrame(frame);
      return;
    }
    const part = () => {
      if (dbgRef.current !== d) return;
      if (!pauseReq.current) applyCheats(d);
      const r = pauseReq.current ? 'stopped' : d.m.runUntil(stops(), DEBUG_SLICE);
      if (r === 'more') { if (c64m) showPic(c64m, false); ticked(); publishLive(d, true); setTimeout(part, 0); return; }
      done();
    };
    setTimeout(part, 0);
  };
  const step = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    before(d); left();
    applyCheats(d);
    if (cheatWrites.watched) cheatWrites.note(a => d.m.peek(a), d.m.cpu);
    stepOne(d);
    // (a step into code the program wrote says so too)
    if (writtenRef.current && !d.m.end && handOver(d)) setEntered(enteredRef.current);
    stopped(d);
  };
  const over = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const m = d.m;
    if (m.peek(m.cpu.pc) !== 0x20) {
      // at the branch or JMP that closes a loop (back to it or before it): the loop run to its end as a JSR's routine
      // is, on until the PC has left it (asmLoopClosedAt); the routines it calls and interrupts run as they are, a
      // breakpoint stops it. Anything else is a step
      const l = asmLoopClosedAt(a => m.peek(a), m.cpu.pc);
      if (l) go(asmLoopLeft(l, m.cpu.s)); else step();
      return;
    }
    const s0 = m.cpu.s, back = (m.cpu.pc + 3) & 0xffff;
    before(d); stepOne(d);
    // (ended, back already, or the drive got to a breakpoint of its own before the JSR ran)
    if (m.end || (m.cpu.s === s0 && m.cpu.pc === back) || (m instanceof AsmC64 && m.driveHit)) { stopped(d); return; }
    go(x => x.cpu.s === s0 && x.cpu.pc === back, true);
  };
  const out = () => { const d = dbgRef.current; if (!d || busyRef.current) return; const s0 = d.m.cpu.s; go(x => x.cpu.lastOp === 0x60 && x.cpu.s > s0); };
  const steps = (n: number) => { if (n <= 1) { step(); return; } let left = n; go(() => --left <= 0); };
  const now = () => ({ d: dbgRef.current, busy: busyRef.current || starting.current });
  /** a script's debugger.loop() (the bar has no button of it: Over at the loop's branch runs it to its end): on until
   *  the PC has left the loop it is in (the innermost, asmLoopAt), the routines it calls and interrupts run as they
   *  are; a breakpoint stops it, and a loop with no way out runs on until Pause */
  const loop = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const m = d.m, pc = m.cpu.pc, l = asmLoopAt(a => m.peek(a), pc);
    if (!l) { h.current.toast(`$${h4(pc)} is in no loop: no branch or JMP after it goes back to it or before it, before the code ends`, 'info'); return; }
    go(asmLoopLeft(l, m.cpu.s));
  };
  const cont = () => { const d = dbgRef.current; if (d) go(null, false, d.m instanceof AsmC64); };
  const driveRunTo = (a: number) => {
    const d = dbgRef.current; if (!d || busyRef.current || !(d.m instanceof AsmC64) || !d.m.m.drive) return;
    driveTo.current = a & 0xffff; driveStopsTo(d.m);
    go(null, false, false);
  };
  const driveStep = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    if (!(d.m instanceof AsmC64) || !d.m.driveStep()) { h.current.toast('A step of the drive\'s needs the whole C64 with a 1541 on its bus: Debug in the whole C64, with a disk in drive 8', 'info'); return; }
    before(d); left();
    // (the C64 follows in time: none of its instructions, or the few until the drive's is due)
    d.m.runUntil(null, 512);
    stopped(d);
  };
  /** the machine was changed by hand while it stands: what shows it is drawn again (the listing stays where it is) */
  const changed = (d: Debugging) => { publishLive(d, false); setTick(t => t + 1); if (d.m instanceof AsmC64) showPic(d.m, true); };
  const setReg = (reg: keyof DebugRegs, value: number) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    before(d); left();
    const c = d.m.cpu;
    if (reg === 'pc') {
      // (the whole C64: said to the machine, which keeps what is done to it for going back in time)
      if (d.m instanceof AsmC64) d.m.setReg('pc', value);
      // (memory only: whose code runs follows the PC)
      else { c.pc = value & 0xffff; d.m.inScript = !!d.m.mine[c.pc]; }
      stopped(d);
      return;
    }
    // (bit 5 of the flags is always set)
    if (d.m instanceof AsmC64) d.m.setReg(reg, value);
    else if (reg === 'p') c.p = (value & 0xff) | 0x20; else c[reg] = value & 0xff;
    changed(d);
  };
  const setPcAt = (a: Addr) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const cpu = a % SPACE, m = d.m;
    // (a cartridge: the instruction must be what the CPU has there now, in the bank shown)
    if (m instanceof AsmC64 && m.cart && at(m, cpu) !== a) { h.current.toast(`${h.current.addrText(a)} is not what the CPU has at $${h4(cpu)} now (the cartridge shows bank ${m.cart.bank}): the PC is not moved`, 'warn'); return; }
    setReg('pc', cpu);
  };
  const takeMemory = (add: boolean) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    // (where the run jumped into what it wrote, or where it stands in memory the listing does not have)
    const here = whereOf(d, h.current.has), e = enteredRef.current ?? (here.kind === 'live' ? { at: here.at } : null);
    if (!e) return;
    const r = writtenAround(a => d.m.wroteAt(a), e.at); if (!r) return;
    h.current.onTakeMemory({ start: r.start, bytes: memOf(d).slice(r.start, r.end), entry: e.at, port: d.m instanceof AsmC64 ? d.m.peek(1) : null }, add);
  };
  const resetProfile = () => { const d = dbgRef.current; if (!d?.m.profile) return; if (d.m instanceof AsmC64) d.m.resetProfile(); else d.m.profile.reset(); see(d, memOf(d), busyRef.current); };
  const poke = (a: Addr, bytes: readonly number[]) => {
    const d = dbgRef.current; if (!d || busyRef.current || !bytes.length) return;
    before(d);
    bytes.forEach((b, i) => d.m.poke((a + i) & 0xffff, b & 0xff));
    changed(d);
  };
  const screenWrite = (writes: readonly ScreenDocWrite[]) => {
    const d = dbgRef.current; if (!d || busyRef.current || !writes.length) return;
    before(d);
    machineScreenWrite(d.m, writes);
    changed(d);
  };
  const runTo = (a: Addr) => {
    const d = dbgRef.current;
    if (!d) { void start(null, false, a); return; }
    if (busyRef.current) return;
    const m = d.m;
    if (at(m) === a) { h.current.toast(`The run is at ${h.current.addrText(a)} already: Continue goes on to the next time it gets there, with a breakpoint on it`, 'info'); return; }
    go(() => at(m) === a, false, false);
  };
  const showAt = (a: Addr, why: string | null = null) => {
    const d = dbgRef.current; if (!d) return;
    const has = h.current.has;
    // (a cartridge's bank by its bank address: the listing has it as the chip does)
    const place: RunPlace = a > 0xffff && has(a) ? { at: a & 0xffff, addr: a, kind: 'listing' } : whereOf(d, has, a & 0xffff);
    if (place.kind === 'listing') { lookAway(); h.current.onPlace(place.addr); showCode('listing'); return; }
    useRun.setState(s => ({ code: 'live', look: { a: place.at, why, stay: stayOf(d, busyRef.current), n: (s.look?.n ?? 0) + 1 } }));
  };
  const runToLine = (line: number) => {
    const d = dbgRef.current; if (!d || !(d.m instanceof AsmC64) || busyRef.current) return;
    go(d.m.untilLine(line), false, false);
  };
  const pause = () => { if (busyRef.current) byPause.current = true; pauseReq.current = true; };
  // Going back in time (spec 10.7): the whole C64's past is kept while the C64 screen's Rewind and Loads are on, and a
  // click in the timeline sets the machine back to that time (AsmC64.goTo), running or stopped. The debugger's own in
  // the machine is put right after it (its stops on loads as they are now), and the Explorer's disk and tape follow
  // the machine's.
  const backOn = useScripts(s => s.c64.back && s.c64.loads);
  // The C64 screen's Cycles view turned on or off: the machine keeps each cycle of the run while it is on (showPic
  // tells it), from the next instruction on, and the picture is shown anew with them or without.
  const cyclesOn = useScripts(s => s.c64.cycles);
  useEffect(() => {
    const m = dbgRef.current?.m;
    if (m instanceof AsmC64 && m.cyclesOn !== cyclesOn) showPic(m, !busyRef.current);
  }, [cyclesOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const going = useRef(false);
  const mediaIs = (m: AsmC64) => {
    const { disk, tapeNow, media } = h.current;
    if (m.diskIn && m.diskIn !== disk) media.onDiskIs(m.diskIn);
    if (m.tapeIn && m.tapeIn !== tapeNow) media.onTapeIs(m.tapeIn);
  };
  /** The keys held in the C64 are let go where the run stands, before the machine is set back from there (the keys of
   *  the debugger's own commands, Ctrl and Alt of Ctrl+Alt+Enter with the C64's screen in focus): their release is
   *  not given to a machine set back, since it would let go of what is recorded after where it stands, and a run
   *  forwards over this place again would go on with them held. */
  const keysUp = (m: AsmC64) => { if (m.past && !m.past.back) { m.setKeys([]); m.setJoy(1, 0); m.setJoy(2, 0); } };
  const goToTime = (cycles: number) => {
    const d = dbgRef.current, m = d?.m;
    // (not while a run backwards looks through the past: Pause first)
    if (!d || !(m instanceof AsmC64) || !m.past || backRun.current) return;
    const running = busyRef.current;
    if (!running) { before(d); left(); keysUp(m); }
    going.current = true;
    let at: number | null;
    try { at = m.goTo(cycles); } finally { going.current = false; }
    m.media?.setStops(loadStopsRef.current); m.media?.takeHit(); screensTo(m);
    mediaIs(m);
    if (at != null && at > cycles + PAL_CLOCK / 4) h.current.toast(`The C64 is back at ${secondsText(at)}, the earliest time kept: the older ones were let go for the memory they took`, 'info');
    if (running) { showPic(m, false); return; }
    stopped(d);
  };
  /** Step back: the machine before the instruction it ran last, and the interrupt taken after it (AsmC64.stepBack);
   *  what was recorded after it stays, as when a time is gone to, and Step runs the same instruction again */
  const goBack = (how: 'step' | 'over' | 'out', steps = 1): string | void => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !m || busyRef.current) return;
    if (!(m instanceof AsmC64)) return 'Going back needs the whole C64: this run is in memory only';
    if (!m.past) return 'Going back needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head) or in the right-click menu of the timeline under it, with the Timeline on';
    if (how === 'out' && m.calledAt == null) return 'Nothing to go back out of: the run is in no routine that a JSR called or an interrupt started';
    if (how === 'out' ? !m.canOutBack : !m.canStepBack) return how === 'out' ? 'The routine was called before the earliest time the run\'s past is kept from' : 'No further back: this is the earliest the run\'s past is kept from';
    before(d); left(); keysUp(m);
    going.current = true;
    try { if (how === 'step') m.stepBack(steps); else if (how === 'over') m.overBack(); else m.outBack(); } finally { going.current = false; }
    m.media?.setStops(loadStopsRef.current); m.media?.takeHit(); screensTo(m);
    mediaIs(m);
    stopped(d);
  };
  /** Over backwards: a step back, and over the whole routine or interrupt when the instruction gone back over is its
   *  RTS or RTI (AsmC64.overBack); Out backwards: to before the JSR that called the routine the PC is in, or the
   *  instruction its interrupt was taken after (outBack) */
  const sayBack = (how: 'step' | 'over' | 'out') => { const why = goBack(how); if (why) h.current.toast(why, 'info'); };
  const back = () => sayBack('step'), backOver = () => sayBack('over'), backOut = () => sayBack('out');
  // Run back (spec 10.7, Körning baklänges): Continue with the time going the other way. A search through the run's
  // past (core run-back.ts): the machine is put back a part at a time and each part run again with the stops asked as
  // Continue asks them, so it stops at the last moment before where it stands at which a run forwards would have: a
  // breakpoint that is on with its condition holding, a watchpoint, a breakpoint in the drive's code, a stop on loads.
  // It goes on in parts of a moment each, the window drawing between them (the C64's screen and the timeline go back
  // with the search's film), and Pause stops it where the picture stands. A square of the screen that is watched
  // stops it too (spec 13.2g). The counts of the breakpoints and the watchpoints go back with it. Not asked: the stop where the run jumps into code the program wrote (it goes by a mark the run
  // forwards makes as it stops there).
  const [backward, setBackward] = useState(false);
  const backRun = useRef<RunBack | null>(null), backCut = useRef(false);
  const runBack = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !m || busyRef.current) return;
    const why = !(m instanceof AsmC64) ? 'Running backwards needs the whole C64: this run is in memory only'
      : !m.past ? 'Running backwards needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head) or in the right-click menu of the timeline under it, with the Timeline on'
        : !m.canStepBack ? 'No further back: this is the earliest the run\'s past is kept from' : null;
    if (why || !(m instanceof AsmC64)) { if (why) h.current.toast(why, 'info'); return; }
    before(d); left();
    m.media?.takeHit();
    keysUp(m);
    const search = new RunBack(m, d);
    const ctx = () => condCtx(m), by = () => at(m);
    /** the stops as they are now: one set or switched off while it runs is the next part's */
    const stops = (): BackStops => {
      const bps = h.current.breakpoints, bpOff = h.current.breakOff, conds = condsOf();
      return {
        breakAt: () => { if (!bps.size) return null; const l = at(m); return bps.has(l) && !bpOff.has(l) ? { at: l, cond: conds.get(l) } : null; },
        watch: watchOf(d), ctx, by, drive: m.m.drive ? [...h.current.driveLive] : [],
        // (the stops on loads are in the machine's own log, which is put back with it)
        ready: () => { m.media?.setStops(loadStopsRef.current); screensTo(m); },
      };
    };
    pauseReq.current = false; busyRef.current = true; setBusy(true); setBackward(true);
    backRun.current = search; backCut.current = false;
    // (the screen is what there is to see of it, as while Continue runs; the panel again where it stops)
    showSide('screen');
    going.current = true;
    const ended = (e: BackEnd) => {
      going.current = false; backRun.current = null;
      busyRef.current = false; setBusy(false); setBackward(false);
      m.media?.setStops(loadStopsRef.current); m.media?.takeHit(); screensTo(m); m.screens.takeHit();
      mediaIs(m);
      showSide('regs');
      const now = secondsText(m.cycles), by = `${e.steps.toLocaleString('en-US')} instruction${e.steps === 1 ? '' : 's'}`;
      if (e.why === 'watch') d.watchHit = e.hit;
      if (e.why === 'screen') d.screenHit = e.hit;
      if (e.why === 'break') h.current.toast(`Ran back ${by} to ${now}: the breakpoint at ${h.current.addrText(e.at)}`, 'info');
      else if (e.why === 'watch') h.current.toast(`Ran back ${by} to ${now}: the watchpoint on $${h4(e.hit.addr)}, ${e.hit.after ? 'after' : 'before'} the instruction that ${e.hit.how === 'read' ? 'reads' : e.hit.after ? 'wrote' : 'writes'} it`, 'info');
      else if (e.why === 'screen') h.current.toast(`Ran back ${by} to ${now}: ${screenHitText(e.hit, a => h.current.nameOf(a))}`, 'info');
      else if (e.why === 'load') h.current.toast(`Ran back ${by} to ${now}: ${e.text}`, 'info');
      else if (e.why === 'drive' && !e.held) h.current.toast(`Ran back ${by} to ${now}: drive 8 came to its breakpoint at $${h4(e.pc)} in the C64's next instruction`, 'info');
      else if (e.why === 'start') h.current.toast(e.steps ? `Ran back to ${now}, the earliest time the run's past is kept from: no breakpoint or watchpoint stopped it on the way` : 'No further back: this is the earliest the run\'s past is kept from', 'info');
      else if (e.why === 'paused') h.current.toast(`Paused at ${now}, ${by} back: no breakpoint or watchpoint stopped the run backwards on the way`, 'info');
      stopped(d);
      if (e.why === 'paused' && dbgRef.current === d) flashes.flash(m.cpu.pc);
    };
    // What the screen shows meanwhile is the search's film (RunBack.picture): the frames the run drew, the last first,
    // so the picture goes backwards (the machine's own picture goes forwards through each part looked at). It goes at
    // the CPU speed picked in the screen's head, as Continue does: the search is let on only as far as the film has
    // the C64's time to show (Turbo, and while there is no film yet: as fast as it can).
    let last = performance.now(), owed = 0, pausing = false;
    const part = (t: number) => {
      if (dbgRef.current !== d) { going.current = false; backRun.current = null; setBackward(false); return; }
      let e: BackEnd | null = null;
      try {
        const speed = useScripts.getState().c64.speed, dt = Math.max(0, Math.min(60, t - last)), until = performance.now() + 12;
        last = t;
        const at0 = search.showing, paced = speed !== C64_TURBO && at0 != null && !pausing;
        owed = paced ? Math.min(owed + dt * speed * PAL_CLOCK / 1000, PAL_CLOCK / 10) : 0;
        if (backCut.current) e = search.cut();
        // (a Pause: the machine is run to the frame shown, in parts as the search)
        else if (pauseReq.current && !pausing) { pausing = true; e = search.pause(false); }
        // (a film that begins in this part is not run on in it: the search went on as fast as it could for the rest of the
        // animation frame's time, and the film's first frames were passed unseen. The next one goes on at the speed picked)
        else if (!paced || owed > 0) e = search.step(stops(), () => performance.now() < until && (paced ? at0 - (search.showing ?? at0) < owed : speed === C64_TURBO || pausing || search.showing == null));
        if (paced && !e) owed -= Math.max(0, at0 - (search.showing ?? at0));
      } catch (err) {
        going.current = false; backRun.current = null; busyRef.current = false; setBusy(false); setBackward(false);
        showSide('regs');
        h.current.toast(errorText(err), 'err'); stopped(d);
        return;
      }
      if (e) { ended(e); return; }
      const f = search.picture();
      if (f) showFilm(m, f, search.marks());
      ticked();
      requestAnimationFrame(part);
    };
    requestAnimationFrame(part);
  };
  useEffect(() => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64) || !!m.past === backOn) return;
    m.keepPast(backOn);
    showPic(m, !busyRef.current);
  }, [backOn, dbg]); // eslint-disable-line react-hooks/exhaustive-deps
  const freeze = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64)) return;
    if (!m.freeze()) {
      h.current.toast(!m.canFreeze ? 'The cartridge has no freeze button that works now' : m.cart?.frozen ? 'The cartridge is frozen already: its own software ends the freeze'
        : 'The freeze button does nothing now: the NMI line is held low already (a program that locks the NMI out)', 'warn');
      return;
    }
    // (running, the NMI is taken at once; stopped, by the next instruction that runs)
    if (!busyRef.current) { h.current.toast('The freeze button is pressed: the CPU takes its NMI after the next instruction (Step, or Continue), and the cartridge has the machine from there', 'info'); setTick(t => t + 1); }
  };
  const reset = () => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64)) return;
    const running = busyRef.current;
    if (!running) { before(d); left(); }
    resetC64(m, running, h.current.toast);
    if (!running) changed(d);
  };
  // The disk in drive 8 and the tape in the datasette are the Explorer's (spec 13.5r): another put in while the whole
  // C64 is debugged (its buttons beside the C64's screen, the Explorer's, Alt+N) goes into its drive as a hand changes
  // it (the old one out, the drive empty half a second, the new one in), and into its datasette (PLAY up, half a
  // second, the new tape in with PLAY down, wound to where it was when it last came out of this run)
  const tapePos = useRef(new Map<Uint8Array, number>());
  useEffect(() => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64) || m.diskIn === host.disk) return;
    m.media?.name(host.disk, host.media.disks[host.media.diskAt] ?? null);
    if (!m.changeDisk(host.disk)) { h.current.toast('The ROMs have no 1541 DOS ROM, so no disk can go into the C64\'s drive: it is with VICE (Settings → Toolchain)', 'warn'); return; }
    if (host.disk && !d.has.includes('the disk in drive 8')) d.has.push('the disk in drive 8');
    setTick(t => t + 1);
  }, [host.disk]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const d = dbgRef.current, m = d?.m;
    if (!d || !(m instanceof AsmC64) || m.tapeIn === host.tapeNow) return;
    const old = m.tapeIn, next = host.tapeNow;
    m.media?.name(next, host.media.tapes[host.media.tapeAt] ?? null);
    const was = m.changeTape(next, next ? tapePos.current.get(next) ?? 0 : 0);
    if (old && was != null) tapePos.current.set(old, was);
    if (next && !d.has.includes('the tape in the datasette with PLAY down')) d.has.push('the tape in the datasette with PLAY down');
    setTick(t => t + 1);
  }, [host.tapeNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const heldKeys = useRef(new Map<string, C64Key>());
  const stop = (quiet = false) => {
    pauseReq.current = true;
    const d = dbgRef.current;
    if (!d) return;
    setDbg(null); dbgRef.current = null; busyRef.current = false; setBusy(false); setTimed(false); heldKeys.current.clear(); setLive(null);
    enteredRef.current = null; setEntered(null);
    // (another program in the window: what this run showed is not about it)
    if (quiet) setSeen(null); else see(d);
    if (!quiet) h.current.toast(d.m instanceof AsmC64 ? `Debugging stopped. ${endText(d).text}` : 'Debugging stopped', 'info');
    parked(d);
  };
  // A cartridge attached to Mimir's C64 or detached (spec 13.2h) while the whole C64 is debugged: the run starts anew,
  // from the cartridge's reset or as the program starts without one, and goes on in the C64's time (a C64 is switched
  // off to change its cartridge). A cartridge project's run has its own cartridge, and stays.
  const attachedCart = useC64Cart(s => s.cart);
  useEffect(() => {
    const d = dbgRef.current;
    if (!d || !(d.m instanceof AsmC64) || d.attach === attachedCart || (d.p.cart && !d.p.cart.attached)) return;
    stop(true);
    void start(null, true, null, 'c64', undefined, { once: true, byCart: true });
  }, [attachedCart]); // eslint-disable-line react-hooks/exhaustive-deps
  // Snapshots (spec 10.7, Snapshots): the whole C64 as it stands kept with a name (AsmC64.snapshot), to set it back to
  // later and start from that moment again (restore). They are the window's (DebugSnapshots.tsx), not the run's: a
  // snapshot is there after its Debug is stopped, and going to it takes that Debug up again, its machine put back. With
  // the snapshot still in the run recorded (the timeline), going to it is as a click on its time: what was recorded
  // after it stays; else the run is a new one from it. The debugger's counts (the breakpoints' hits, what the
  // watchpoints saw) are as they were when it was taken.
  type SnapKept = { hits: Map<Addr, number>; seen: WatchState['seen'] };
  const snaps = useDebugSnaps('reasm');
  const snapWhyOf = (d: Debugging | null): string | null =>
    !d ? 'Start Debug first: a snapshot is taken of the C64 that is being debugged'
      : !(d.m instanceof AsmC64) ? 'A snapshot needs the whole C64: this run is in memory only (the arrow beside Stop picks what the next Debug runs in)'
        : backRun.current ? 'Pause the run backwards first' : null;
  /** a snapshot taken (`name`: the name a script gave it, debug.live.takeSnapshot): the snapshot, or why none was */
  const snapTake = (name?: string): DebugSnap | string => {
    const d = dbgRef.current, m = d?.m, why = snapWhyOf(d);
    if (why || !d || !(m instanceof AsmC64)) return why ?? 'Start Debug first';
    // (Ctrl, Shift and Alt of the snapshot's own key, held with the C64's screen in focus, are not held in it)
    const mod = /^(Control|Shift|Alt)/, held = [...heldKeys.current];
    if (!m.past?.back && held.some(([code]) => mod.test(code))) m.setKeys(c64Held(held.filter(([code]) => !mod.test(code)).map(([code, key]) => ({ code, key }))));
    const w = whereOf(d, h.current.has), pc = m.cpu.pc, named = h.current.nameOf(w.addr);
    const tail = w.kind === 'listing' ? (named.startsWith('$') ? '' : named) : w.kind === 'copy' ? `a copy of ${h.current.addrText(w.addr)}` : w.kind === 'rom' ? (pc >= 0xe000 ? 'KERNAL' : pc >= 0xa000 && pc < 0xc000 ? 'BASIC' : 'ROM') : '';
    const where = `$${h4(pc)}${tail ? ` ${tail}` : ''}`;
    const snap = takeDebugSnap<Debugging, SnapKept>('reasm', d, m, { hits: new Map(d.hits), seen: new Map([...d.watch.seen].map(([k, v]) => [k, { ...v }])) }, secondsText(m.cycles), where, name);
    if (!snap) return `There are ${SNAPS_MOST} snapshots, as many as are kept: remove one first (Snapshots, in the debugger's row)`;
    h.current.toast(`${snap.name} taken at ${snap.time}, ${where}: Snapshots in the debugger's row sets the C64 back to it`, 'ok');
    return snap;
  };
  const takeSnap = () => { const r = snapTake(); if (typeof r === 'string') h.current.toast(r, r.startsWith('There are') ? 'warn' : 'info'); };
  /** the C64 set back to a snapshot; why it was not (null: it was) */
  const snapGo = (snap: DebugSnap): string | null => {
    const d = snap.run as Debugging, m = snap.s.of, kept = snap.kept as SnapKept, cur = dbgRef.current;
    if (starting.current) return 'Debug is being started';
    if (backRun.current) return 'Pause the run backwards first';
    const taken = cur !== d;
    if (taken) {
      // a snapshot of another Debug, stopped since: that Debug is taken up again, in the place of the one going on
      if (busyRef.current) return `Pause first: ${snap.name} is of an earlier Debug, which takes the place of the run going on`;
      if (cur) parked(cur);
      useDebugDir.getState().setBack(false);
      showSide('regs'); showCode('live'); lookAway(); setSeen(null);
      enteredRef.current = null; setEntered(null); heldKeys.current.clear(); joyHeld.current = 0;
      driveTo.current = null; driveTold.current = null;
      d.prev = null; d.watched = null; d.watchHit = null; d.screenHit = null;
      setDbg(d); dbgRef.current = d;
      setC64({ open: true });
    }
    const running = busyRef.current;
    if (!running && !taken) { before(d); left(); keysUp(m); }
    going.current = true;
    let how: 'line' | 'new';
    try { how = m.restore(snap.s); } catch (e) { return errorText(e); } finally { going.current = false; }
    // (the debugger's counts of the run are as they were then)
    d.hits.clear(); for (const [a, n] of kept.hits) d.hits.set(a, n);
    d.watch.pending = null; d.watch.seen.clear(); for (const [k, v] of kept.seen) d.watch.seen.set(k, { ...v });
    // (the run's past kept or not as Rewind is now; the debugger's own in the machine as it is now)
    const prefs = useScripts.getState().c64;
    m.keepPast(prefs.back && prefs.loads);
    m.media?.setStops(loadStopsRef.current); m.media?.takeHit(); screensTo(m); driveStopsTo(m);
    mediaIs(m);
    if (taken) applyCheats(d);
    h.current.toast(how === 'line' ? `The C64 is back at ${snap.name}, ${snap.time}. What the run recorded after it stays until something else is done to the C64`
      : `The C64 is back at ${snap.name}, ${snap.time}: the run starts again from it${taken ? ', in the Debug it was taken in' : ''}`, 'info');
    if (running) { showPic(m, false); return null; }
    stopped(d);
    return null;
  };
  const goSnap = (snap: DebugSnap) => { const why = snapGo(snap); if (why && why !== 'Debug is being started') h.current.toast(why, 'info'); };
  const lastSnap = () => { const s = debugSnaps('reasm')[0]; if (s) goSnap(s); else h.current.toast('No snapshot is taken yet: Snapshots in the debugger\'s row, or Ctrl+F9 while the program is debugged in the whole C64', 'info'); };
  const dropSnaps = () => dropDebugSnaps('reasm');
  // (leaving the window's project: its snapshots go with it)
  useEffect(() => () => dropDebugSnaps('reasm'), []);
  // the keys typed on the C64's screen go into its keyboard matrix (the PC's held, each where it is on the C64)
  const c64Keys = (e: React.KeyboardEvent, down: boolean) => {
    const m = dbgRef.current?.m;
    // (a run backwards plays the keys that were pressed then: one pressed now would make the run a new one from there.
    // One let go meanwhile is let go here all the same, or it would be held when the next key is pressed)
    if (backRun.current) {
      if (!down) { heldKeys.current.delete(e.code); joyHeld.current &= ~(JOY_BITS[e.code] ?? 0); }
      return;
    }
    // a joystick's keys first (its fire button is Right Ctrl, which is held with the arrow keys)
    const port = joyRef.current, bit = port ? JOY_BITS[e.code] : 0;
    if (m instanceof AsmC64 && port && bit) {
      e.preventDefault(); e.stopPropagation();
      joyHeld.current = down ? joyHeld.current | bit : joyHeld.current & ~bit;
      m.setJoy(port, joyHeld.current);
      return;
    }
    if (!(m instanceof AsmC64) || e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight' && !/^Key|^Digit/.test(e.code)) return;
    const k = c64Key(e.code, e.key);
    if (!k) return;
    e.preventDefault(); e.stopPropagation();
    if (down) heldKeys.current.set(e.code, k); else heldKeys.current.delete(e.code);
    // (the machine set back in time: Ctrl, Shift or Alt alone is not given to it, which would let go of all that is
    // recorded after where it stands. They are the keys of the debugger's own commands, Ctrl+Enter for one; held with
    // another key they go to the C64 with it)
    if (m.past?.back && /^(Control|Shift|Alt)/.test(e.code)) return;
    m.setKeys(c64Held([...heldKeys.current].map(([code, key]) => ({ code, key }))));
  };
  // (set back in time, the keys held are the ones recorded: let go when a key is pressed there, not by the focus)
  const c64Release = () => { heldKeys.current.clear(); joyHeld.current = 0; const m = dbgRef.current?.m; if (m instanceof AsmC64 && !m.past?.back) { m.setKeys([]); m.setJoy(1, 0); m.setJoy(2, 0); } };

  const condNow = (a: Addr) => {
    const d = dbgRef.current, c = condsOf().get(a);
    if (!d || !c) return null;
    return { holds: !c.fn || !!c.fn({ ...condCtx(d.m), pc: a % SPACE }), ...(c.error ? { error: c.error } : {}) };
  };
  const watchNextNow = () => {
    const d = dbgRef.current, ws = d && !busyRef.current ? watchOf(d) : null;
    return d && ws ? watchNext(ws, a => d.m.peek(a), d.m.cpu, () => condCtx(d.m)) : null;
  };
  const idle = dbg && !busy ? dbg : null;
  const place = dbg ? whereOf(dbg, host.has) : null, shown = !!place && (place.kind === 'listing' || place.kind === 'copy');
  const pc = idle && shown ? place!.addr : null;
  const site = idle && place?.kind === 'rom' ? reasmCallSite(idle.p, idle.m) : null;
  const look = dbg && lookS && lookS.stay === stayOf(dbg, busy) ? lookS : null;
  const pcFlash = !!idle && flashes.lit(idle.m.cpu.pc);
  return {
    on: !!dbg, busy, whole: dbg?.m instanceof AsmC64, timed: busy && timed, follow, setFollow, pc, site, place, liveAt: idle && place?.kind === 'live' ? place.at : null, atBp: !!idle && !!place && host.breakpoints.has(place.addr) && !host.breakOff.has(place.addr), kind, setKind, live, seen, joy, setJoy, stopWritten, setStopWritten, entered, takeMemory,
    loadStops, switchLoadStop, clearLoadStops, loadMenu, goToTime,
    start, now, steps, runTo, driveRunTo, driveStep, runToLine, showAt, look, pcFlash, setReg, setPcAt, poke, screenWrite, ram, pokeRam, cover, condNow, watchNext: watchNextNow, resetProfile, step, over, out, loop, cont, pause, stop, back, backOver, backOut, goBack, runBack, backward: busy && backward, canBack: !!idle && idle.m instanceof AsmC64 && idle.m.canStepBack, canBackOut: !!idle && idle.m instanceof AsmC64 && idle.m.canOutBack, d: dbg, host, c64Keys, c64Release,
    canFreeze: dbg?.m instanceof AsmC64 && dbg.m.canFreeze, freeze, reset,
    takeSnap, snapWhy: snapWhyOf(dbg), snaps, goSnap, lastSnap, dropSnaps, snapTake, snapGo,
  };
}

/** The kinds of place a run is shown at, in a word: the tag of the bar's chip, the live code and the listing under
 *  it, and the machine's memory in Memory and Graphics. Each kind has its colour (`.where-tag.k-…`): the listing's is
 *  the accent's, as the row of its PC; live (the machine's memory, a copy too) its own; a ROM's the call site's. */
export function WhereTag({ kind, children }: { kind: RunPlace['kind'] | 'run'; children: string }) {
  return <span className={`where-tag k-${kind}`}>{children}</span>;
}

/** Where the run is, in the row of buttons (spec 13.2c): the kind of place in a word and its colour, the PC, and what
 *  it is there. One place to look for whether the listing shows what runs: `LISTING $082a`, `COPY $0203 of $082a`,
 *  `LIVE $0303 not in the listing`, `ROM $ffd2 KERNAL`, `RUNNING`. */
function WhereChip({ g, d }: { g: ReasmDebugger; d: Debugging }) {
  const { nameOf, addrText } = g.host, place = g.place, m = d.m;
  const cpu = `$${h4(m.cpu.pc)}`;
  // (a name of the program's for the place, when it has one: `loop+3`)
  const named = (a: Addr) => { const n = nameOf(a); return n.startsWith('$') ? null : n; };
  let kind: RunPlace['kind'] | 'run' = 'run', tag = 'RUNNING', at: string | null = null, tail: string | null = null;
  let title = 'The program is running: Pause stops it where it is, and a breakpoint or a stop on access stops it too';
  if (g.backward) { tag = 'RUNNING BACK'; title = 'The run goes backwards: it looks through its past for the last breakpoint or watchpoint before where it stood, and stops there. The screen shows the pictures of the run, the last first, at the CPU speed picked. Pause stops it where the picture stands'; }
  if (!g.busy && place) {
    kind = place.kind;
    if (place.kind === 'listing') {
      tag = 'LISTING'; at = addrText(place.addr); tail = named(place.addr);
      title = 'The run stands at an instruction the listing has, and memory still has it as the listing shows it: the marked line of the listing runs next';
    } else if (place.kind === 'copy') {
      tag = 'COPY'; at = cpu; tail = `of ${addrText(place.addr)}`;
      title = `The run stands at ${cpu}, in a copy the program made of the listing's ${nameOf(place.addr)}: the listing marks the instruction it was copied from, and breakpoints go by it`;
    } else if (place.kind === 'live') {
      tag = 'LIVE'; at = cpu; tail = 'not in the listing';
      title = `The run stands at ${cpu}, in memory the listing does not have, or no longer has as it is (loaded, unpacked or made by the program): the live code over the listing shows the machine's memory there`;
    } else {
      const cart = m instanceof AsmC64 ? m.cart : null, a = m.cpu.pc;
      tag = 'ROM'; at = cpu; tail = cart && place.addr >= SPACE && m instanceof AsmC64 && m.attached ? 'the cartridge attached' : cart && a >= 0x8000 && place.addr >= SPACE ? 'a bank the project does not have' : a >= 0xe000 ? 'KERNAL' : a >= 0xa000 && a < 0xc000 ? 'BASIC' : null;
      title = `The run stands at ${cpu}, in ROM the project does not have: the listing marks the instruction of the program that called it, or that an interrupt came before`;
    }
  }
  return (
    <span className={`reasm-dbg-where k-${kind}`} role="group" aria-label="Where the run is" title={title}>
      <WhereTag kind={kind}>{tag}</WhereTag>
      {at && <b className="mono">{at}</b>}
      {tail && <span className="reasm-dbg-where-tail">{tail}</span>}
    </span>
  );
}

/** the machine of the run whose row of buttons was last lit up as it came up: a row that comes back (from another
 * tab) in the same run is not lit again */
let litFor: object | null = null;

/** The debugger's row of buttons, above the listing while the program is debugged. It is lit up for a moment as it
 * comes up with a new run, so that it is seen to be there. The buttons are in groups (on and step, step back, run
 * to and stop), with where the run is, how it is debugged and the views as a part of their own, a line between them:
 * a bar too narrow for all of it in one row has the parts that do not fit on a second row, the buttons' keys kept
 * while two rows hold them (spec 13.2c). Continue and Pause share one place as wide as the wider of them, so that
 * the rows do not change as the run starts and stops. */
export function ReasmDebugBar({ g, onToCursor, findings, onFindings, onFollow, onMenu, menuOpen }: { g: ReasmDebugger; onToCursor: () => void; findings: number; onFindings: () => void; onFollow: () => void;
  /** the menu of what Debug runs in, how it stops, the breakpoints and cheats (the listing tab row's ▾, which gives way
   *  to the bar while debugging: spec 14.1, Dubbletter i debuggern) */
  onMenu: (e: ReactMouseEvent<HTMLElement>) => void; menuOpen: boolean }) {
  const { c64, setC64 } = useScripts();
  const d = g.d;
  const machine = d?.m ?? null;
  const [lit, setLit] = useState(0);
  useEffect(() => {
    if (!machine || litFor === machine) return;
    litFor = machine;
    setLit(n => n + 1);
  }, [machine]);
  const alt = useAltHeld(machine instanceof AsmC64);
  const { back: picked, setBack } = useDebugDir();
  if (!d) return null;
  const whole = d.m instanceof AsmC64;
  // the direction the row shows (spec 10.7, Framåt och bakåt): backwards when Backward is picked, while Alt is held and
  // while a run backwards goes on; forwards else
  const back = whole && (picked || alt || g.backward);
  const needs = d.m instanceof AsmC64 && !d.m.past ? 'It needs the run\'s past kept: Rewind in the C64 screen\'s Views (the icon in its head), with the Timeline on' : '';
  const how = d.m instanceof AsmC64
    ? `${d.m.cartStart && d.m.cartStart !== 'ready' ? `the whole C64 ${d.m.cartHow()}` : d.p.start === 'reset' ? 'the whole C64 from its reset, the cartridge in its expansion port' : d.p.start === 'snapshot' ? 'the whole C64, gone on with from the snapshot' : d.m.byLoad && d.p.load && 'disk' in d.p.load ? `the whole C64: ${d.m.typed} typed at READY, and the program's file started itself as the KERNAL loaded it from the disk` : d.m.byLoad ? 'the whole C64: LOAD typed at READY with the tape at the program\'s file, which started itself as the KERNAL loaded it (the rest of the file is still on the tape)' : `the whole C64: ${d.m.typed} typed at READY`}${d.m.cartStart === 'ready' ? `, ${d.m.cartHow()}` : ''}${d.has.length ? `, ${d.has.join(' and ')}` : ''}`
    : 'Mimir\'s 6510, memory only: no ROMs or I/O';
  const written = g.stopWritten ? 'It stops where it jumps into code the program wrote. ' : '';
  return (
    <div className={cx('reasm-dbg-bar', whole && 'whole', back && 'back')} role="group" aria-label="Debugging">
      {lit > 0 && <span key={lit} className="reasm-dbg-lit" aria-hidden="true" />}
      <div className="reasm-dbg-rows">
        <div className={cx('scr-dbg-tools dbg-steps', back && 'back')} role="group" aria-label={back ? 'Back and step back' : 'On and step'}>
          {whole && <DirSwitch back={back} picked={picked} onPick={setBack} onGo={b => (b ? g.runBack() : g.cont())} note={needs || undefined} />}
          <span className="dbg-pair">
            <button className="btn small primary" {...unseen(g.busy || back)} onClick={g.cont} title={whole ? 'Go on in the C64\'s time at the CPU speed picked in its screen\'s head (Speed: slower than a C64, a C64\'s own, or Turbo), the screen beside the listing live, to the next breakpoint or until Pause (Ctrl+Enter). Click the screen and type to use the C64\'s keyboard: Esc is RUN/STOP, Alt is C=, Tab is CTRL' : 'Go on to the end of the run, or to the next breakpoint (Ctrl+Enter)'}><Icon name="play" size={13} /><span className="lbl">Continue</span><kbd>Ctrl+Enter</kbd></button>
            {whole && <button className="btn small primary" {...unseen(g.busy || !back)} disabled={!g.canBack} onClick={g.runBack} title={`Run back: Continue with the time going the other way. The whole C64 goes back to the last moment before this one at which the run would have stopped: a breakpoint (its condition holding), a watchpoint, a breakpoint in the drive's code, a stop on loads; and with none of them, to the earliest time the run's past is kept from. Pause stops it as far back as it has looked. Continue plays the same run again from there${needs ? `. ${needs}` : ''} (${backKey('Ctrl+Enter')})`}><Icon name="playback" size={13} /><span className="lbl">Run back</span><kbd>Ctrl+Enter</kbd></button>}
            <button className="btn small" {...unseen(!g.busy)} onClick={g.pause} title="Stop where it is now, and go on debugging from there"><Icon name="pause" size={13} /><span className="lbl">Pause</span></button>
          </span>
          <span className="dbg-pair">
            <button className="btn small" {...unseen(back)} disabled={g.busy} onClick={g.step} title="Run the next instruction, into a JSR (F8)"><Icon name="stepin" size={13} /><span className="lbl">Step</span><kbd>F8</kbd></button>
            {whole && <button className="btn small" {...unseen(!back)} disabled={g.busy || !g.canBack} onClick={g.back} title={`Step back: the whole C64 as it was before the instruction it ran last, and the interrupt taken after it (its CPU, memory, screen, drive, tape); Step runs it again. What was recorded after it stays until something else is done to the C64${needs ? `. ${needs}` : ''} (${backKey('F8')})`}><Icon name="stepback" size={13} /><span className="lbl">Back</span><kbd>F8</kbd></button>}
          </span>
          <span className="dbg-pair">
            <button className="btn small" {...unseen(back)} disabled={g.busy} onClick={g.over} title="Run the next instruction; a JSR runs until it returns; at the branch or JMP that closes a loop (back to it or before it), the loop to its end: on until it leaves the loop, the routines it calls and interrupts run as they are, a breakpoint or Pause stops it (F6)"><Icon name="stepover" size={13} /><span className="lbl">Over</span><kbd>F6</kbd></button>
            {whole && <button className="btn small" {...unseen(!back)} disabled={g.busy || !g.canBack} onClick={g.backOver} title={`Over, backwards: a step back, and when the instruction gone back over is the RTS of a routine or the RTI of an interrupt, back over all of it, to its JSR or to the instruction the interrupt was taken after${needs ? `. ${needs}` : ''} (${backKey('F6')})`}><Icon name="stepoverback" size={13} /><span className="lbl">Back over</span><kbd>F6</kbd></button>}
          </span>
          <span className="dbg-pair">
            <button className="btn small" {...unseen(back)} disabled={g.busy} onClick={g.out} title="Run until the routine it is in returns (Shift+F6)"><Icon name="stepout" size={13} /><span className="lbl">Out</span><kbd>Shift+F6</kbd></button>
            {whole && <button className="btn small" {...unseen(!back)} disabled={g.busy || !g.canBackOut} onClick={g.backOut} title={`Out, backwards: back to before the routine the PC is in was entered, at the JSR that called it or at the instruction its interrupt was taken after. Grey in the main line, and when the routine was called before the past kept${needs ? `. ${needs}` : ''} (${backKey('Shift+F6')})`}><Icon name="stepoutback" size={13} /><span className="lbl">Back out</span><kbd>Shift+F6</kbd></button>}
          </span>
        </div>
        <div className="scr-dbg-tools" role="group" aria-label="Run to and stop">
          <button className="btn small" disabled={g.busy} onClick={onToCursor} title="Run on to the instruction the listing's cursor is on, without a breakpoint; a breakpoint or a stop on access before it stops the run there (Ctrl+F10)"><Icon name="tocursor" size={13} /><span className="lbl">To cursor</span><kbd>Ctrl+F10</kbd></button>
          {g.canFreeze && <button className="btn small dbg-freeze" onClick={g.freeze} title="Press the cartridge's freeze button: the CPU takes its NMI after the instruction it is in, and the cartridge has the machine from there (its freezer's menu, with Continue). Stopped, the next Step goes into the cartridge's NMI routine"><Icon name="freeze" size={13} /><span className="lbl">Freeze</span></button>}
          {/* (Stop with the ▾ of the tab row's Debug, which gives way while the bar is shown) */}
          <span className="dbg-stop-split">
            <button className="btn small" onClick={() => g.stop()} title="Stop debugging where it is (Ctrl+Shift+F5)"><Icon name="x" size={13} /><span className="lbl">Stop</span></button>
            <button className="btn small dbg-stop-more" aria-label="What Debug runs in" aria-haspopup="menu" aria-expanded={menuOpen} onMouseDown={e => e.stopPropagation()} onClick={onMenu}
              title="What the next Debug runs in, where it stops, the window while debugging, the breakpoints and cheats"><Icon name="down" size={12} /></button>
          </span>
        </div>
        <div className="reasm-dbg-state">
          <WhereChip g={g} d={d} />
          <span className="reasm-dbg-note muted small" role="note" title={`Debugging in ${how}. ${written}A breakpoint is set on the cursor's instruction with Ctrl+F8 or a right-click; the project can be edited as usual, the run keeps the bytes it started with.`}>
            <Icon name="info" size={13} /><span className="reasm-dbg-how" aria-hidden="true">{whole ? 'The whole C64' : '6510, memory only'}</span>
            <span className="sr-only">Debugging in {how}. {written}A breakpoint is set on the cursor's instruction with <kbd>Ctrl+F8</kbd> or a right-click; the project can be edited as usual, the run keeps the bytes it started with.</span>
          </span>
          <span className="grow" />
          {findings > 0 && <button className="btn small ghost reasm-dbg-found" onClick={onFindings} title="What ran that the listing does not have as code (data that ran, code the program copied elsewhere or made): the Debug run tab lists it, with what can be done about each">{findings} finding{findings === 1 ? '' : 's'}</button>}
          <SnapshotsButton by="reasm" run={d} cannot={g.snapWhy} takeKey="Ctrl+F9" onTake={g.takeSnap} onGo={g.goSnap} />
          {whole && <button className={cx('btn small ghost reasm-dbg-follow', g.follow && 'on')} aria-pressed={g.follow} onClick={onFollow}
            title={g.follow ? 'Close the drive\'s code beside the C64\'s' : 'Follow the C64\'s and the drive\'s code side by side: the 1541\'s code beside the C64\'s live code, where its CPU is at the C64\'s cycle (its registers, the head, the serial bus), each step; and while the program runs (Continue) both are live'}><Icon name="split" size={13} /><span className="lbl">C64 + drive</span></button>}
          <button className={cx('btn small ghost reasm-dbg-screen', c64.open && 'on')} aria-pressed={c64.open} onClick={() => { if (!c64.open) showSide('screen'); setC64({ open: !c64.open }); }}
            title={c64.open ? 'Close the C64 screen beside the listing' : `Open the C64 screen beside the listing: what the program shows while it is debugged${whole ? '; what the PC\'s keys are on it (its keyboard, or a joystick) is picked in its head' : ''}`}><Icon name="screen" size={13} /><span className="lbl">C64 screen</span></button>
        </div>
      </div>
    </div>
  );
}

/** the watched addresses with their values now; what the last step changed is marked */
function WatchRows({ g, d }: { g: ReasmDebugger; d: Debugging }) {
  const { watches, nameOf, accessStops, onAccessStop } = g.host;
  /** the stop on the watched byte alone, if it has one */
  const stopOn = (a: Addr) => { const on = accessStops.find(s => s.start === a && s.end === a + 1)?.on; return on && on !== 'none' ? on : null; };
  return (
    <table className="dbg-stack reasm-dbg-watch" aria-label="Watch">
      <tbody>{watches.map(a => {
        const v = d.m.peek(a), was = d.watched?.get(a);
        return <tr key={a} className={cx(was != null && was !== v && 'chg')}><td className="mono">${h4(a)}</td><td className="mono">{g.busy ? h2(v) : <DebugValue text={h2(v)} label={`The byte at $${h4(a)}`} max={0xff} parse={t => g.host.valueOf(/^[0-9a-f]{1,2}$/i.test(t.trim()) ? `$${t.trim()}` : t)} onSet={x => g.poke(a, [x])} />}</td><td className="dbg-note">{nameOf(a)}{was != null && was !== v ? <span className="dim"> was {h2(was)}</span> : null}</td>
          <td><button className={cx('dbg-stop-btn', stopOn(a) && 'on')} aria-pressed={!!stopOn(a)} aria-label={`Stop when $${h4(a)} is written`} onClick={() => onAccessStop({ start: a, end: a + 1 }, stopOn(a) ?? 'write')}
            title={stopOn(a) ? `$${h4(a)} stops the run ${watchOnSentence(stopOn(a)!)}: a click takes the stop away` : `Stop the run before an instruction writes $${h4(a)}`}>W</button></td></tr>;
      })}</tbody>
    </table>
  );
}

const spanText = (s: { start: Addr; end: Addr }) => `$${h4(s.start)}${s.end - s.start > 1 ? `-$${h4(s.end - 1)}` : ''}`;

/** The breakpoints: each with its condition (a click on it, or on the pen, opens the dialog that changes it), whether
 *  it holds now, and how many times the run was at it with its condition holding. A click on the address shows it in
 *  the listing. */
function BreakRows({ g, d }: { g: ReasmDebugger; d: Debugging }) {
  const { breakpoints, breakOff, breakInfo, breakConds, nameOf, addrText, onPlace, onBreakCond, onBreakList } = g.host;
  if (!breakpoints.size) return null;
  const list = [...breakpoints].sort((a, b) => a - b);
  return (
    <DebugSection id="breaks" title="Breakpoints" count={list.length}>
      <table className="dbg-stack reasm-dbg-breaks" aria-label="Breakpoints">
        <tbody>{list.map(a => {
          const c = tidyCond(breakConds[a]), now = c && !g.busy ? g.condNow(a) : null, n = d.hits.get(a) ?? 0, off = breakOff.has(a), name = breakInfo[a]?.name;
          return (
            <tr key={a} className={cx(off && 'bp-off')} title={off ? 'Switched off in the list of breakpoints: the run goes past it' : undefined}>
              <td className="mono"><button className="addr-link" title={`Show ${nameOf(a)} in the listing`} onClick={() => { onPlace(a); if (g.host.has(a)) showCode('listing'); }}>{addrText(a)}</button></td>
              <td className="dbg-note">{c
                ? <button className={cx('dbg-cond', now && !now.holds && 'off', now?.error && 'bad')} onClick={() => onBreakCond(a)} title={now?.error ? `The condition cannot be read (${now.error}): the breakpoint stops every time. A click changes it` : `${now ? (now.holds ? 'It holds now. ' : 'It does not hold now. ') : ''}A click changes the condition`}>{condText(c)}</button>
                : <span className="dim">{name ?? nameOf(a)}</span>}{c && name && <span className="dim"> · {name}</span>}{off && <span className="dim"> · off</span>}{n > 0 && <span className="dim" title={`The run was here ${n} time${n === 1 ? '' : 's'}${c ? ' with the condition holding' : ''}`}> ×{n}</span>}</td>
              <td><button className="dbg-stop-btn" aria-label={`Condition of the breakpoint at $${h4(a)}`} title={c ? 'Change or remove the condition' : 'Give the breakpoint a condition: stop only when an expression holds, or every n-th time'} onClick={() => onBreakCond(a)}>{c ? '✎' : 'if'}</button></td>
            </tr>);
        })}</tbody>
      </table>
      <button className="btn small reasm-dbg-list" onClick={onBreakList} title="The list of every stop of the debugger's in the bottom panel: name them, switch them off without removing them, go to them, remove them (Ctrl+Alt+B)">The list…</button>
    </DebugSection>
  );
}

/** the memory whose access stops the run, each with what stops it and a button that takes it away */
function StopRows({ g }: { g: ReasmDebugger }) {
  const { accessLive, breakInfo, onAccessStop, nameOf } = g.host;
  // (a watchpoint that never stops is in the list of breakpoints only)
  const accessStops = g.host.accessStops.filter(s => s.on !== 'none');
  if (!accessStops.length) return null;
  return (
    <DebugSection id="stops" title="Stops on access" count={accessStops.length}>
      <table className="dbg-stack reasm-dbg-stops" aria-label="Stops on access">
        <tbody>{accessStops.map(s => <tr key={`${s.start}-${s.end}`} className={cx(!accessLive.includes(s) && 'bp-off')}>
          <td className="mono">{spanText(s)}</td>
          <td className="dbg-note" title={watchCond(s) ? `Only ${condText(watchCond(s)!)}` : undefined}>{s.on === 'access' ? 'read or written' : s.on === 'read' ? 'read' : s.on === 'change' ? 'changed' : 'written'}{watchCond(s) ? ' if…' : ''}<span className="dim"> · {breakInfo[accessKey(s)]?.name ?? nameOf(s.start)}{accessLive.includes(s) ? '' : ' · off'}</span></td>
          <td><button className="dbg-stop-btn" aria-label={`Remove the stop on ${spanText(s)}`} title="Take this stop away" onClick={() => onAccessStop(s, s.on)}>×</button></td>
        </tr>)}</tbody>
      </table>
    </DebugSection>
  );
}

/** the stops on loads (the timeline's right-click), each with a button that takes it away */
function LoadStopRows({ g }: { g: ReasmDebugger }) {
  return <LoadStopList stops={g.loadStops} onSwitch={g.switchLoadStop} onClear={g.clearLoadStops} />;
}

/** the stops on loads of a debugger of the whole C64, the re-assembler's or the Assembler's (the timeline's
 *  right-click): each with a button that takes it away, and one that takes them all away */
export function LoadStopList({ stops: loadStops, onSwitch: switchLoadStop, onClear: clearLoadStops }: { stops: readonly LoadStop[]; onSwitch: (s: LoadStop) => void; onClear: () => void }) {
  if (!loadStops.length) return null;
  return (
    <DebugSection id="loadstops" title="Stops on loads" count={loadStops.length}>
      <table className="dbg-stack reasm-dbg-stops" aria-label="Stops on loads">
        <tbody>{loadStops.map(s => <tr key={loadStopText(s)}>
          <td className="dbg-note">{upFirst(loadStopText(s))}</td>
          <td><button className="dbg-stop-btn" aria-label={`Remove the stop ${loadStopText(s)}`} title="Take this stop away" onClick={() => switchLoadStop(s)}>×</button></td>
        </tr>)}</tbody>
      </table>
      {loadStops.length > 1 && <button className="btn small" onClick={clearLoadStops}>Take all away</button>}
    </DebugSection>
  );
}

/** a sentence's first letter in capitals */
const upFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** Memory written by hand while the run stands: an address (or a name) and the bytes to put there, the first at the
 *  address and the rest after it. They are written as the CPU writes them: in the whole C64 a hardware register takes
 *  them when the I/O is banked in. */
function PokeForm({ g }: { g: ReasmDebugger }) {
  const [at, setAt] = useState(''), [bytes, setBytes] = useState(''), [bad, setBad] = useState<string | null>(null);
  const { valueOf } = g.host;
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const a = valueOf(at);
    if (a == null) { setBad('The address is $hex, a number or a name of the program'); return; }
    const parts = bytes.trim().split(/[\s,]+/).filter(Boolean);
    // (bytes are typed as in the panel: two hex digits need no $)
    const vs = parts.map(t => valueOf(/^[0-9a-f]{1,2}$/i.test(t) ? `$${t}` : t));
    if (!vs.length || vs.some(v => v == null || v > 0xff)) { setBad('The bytes are hex ($01 or 01), each a byte, with spaces between'); return; }
    setBad(null);
    g.poke(a, vs as number[]);
    setBytes('');
  };
  return (
    <DebugSection id="poke" title="Change memory">
      <form className="reasm-dbg-poke" aria-label="Change memory" onSubmit={go}>
        <input className="mono" aria-label="Address to write at" placeholder="$d020 or a name" value={at} spellCheck={false} disabled={g.busy} onChange={e => { setAt(e.target.value); setBad(null); }} onKeyDown={e => e.stopPropagation()} />
        <input className="mono" aria-label="Bytes to write" placeholder="00 01 …" value={bytes} spellCheck={false} disabled={g.busy} onChange={e => { setBytes(e.target.value); setBad(null); }} onKeyDown={e => e.stopPropagation()} />
        <button className="btn small" type="submit" disabled={g.busy || !at.trim() || !bytes.trim()} title="Write the bytes into the machine's memory from the address on, as the CPU writes them (the run goes on with them; the project's files are not changed)">Write</button>
      </form>
      {bad && <p className="reasm-dbg-poke-bad small" role="alert">{bad}</p>}
    </DebugSection>
  );
}

/** Beside the listing while the program is debugged: where the run is, the registers, the flags, the watches, the stack
 *  and the next instructions; and the C64's screen (the whole C64's picture as its VIC draws it, the keys typed on it
 *  going to its keyboard, or with a joystick picked in its head to the joystick). In a row too narrow for the three
 *  the panel and the screen are tabs (Registers | C64 screen), one of them at a time: a run in the C64's own time shows
 *  the screen, its stop the panel (useRun's `side`). `rowWidth`: the width the listing and these share. */
export function ReasmDebugSide({ g, names: plain, rowWidth }: { g: ReasmDebugger; names: ReadonlyMap<Addr, string>; rowWidth: () => number }) {
  const { c64, setC64 } = useScripts();
  // (the cartridge attached to Mimir's C64, for the screen's head: spec 13.2h)
  const cartState = useC64Cart();
  // the panel's sections fold, and which are closed is kept (Change memory is, until it is opened)
  const [closed, setClosed] = useState<ReadonlySet<string>>(readFolds);
  const folds = useMemo<DebugFolds>(() => ({
    closed,
    toggle: id => { const n = new Set(closed); if (!n.delete(id)) n.add(id); store.set(FOLDS_KEY, [...n]); setClosed(n); },
  }), [closed]);
  // (drawn again as the run goes on: each part of a run that is stepped, ten times a second while it runs on; the
  // screen with each picture, in RunScreenPanel)
  useDebugLiveTick(g.busy);
  const side = useRun(s => s.side), markReq = useRun(s => s.mark);
  // the screen editor (spec 10.9), open on the machine's screen as it stood when its pencil was clicked
  const [screenEd, setScreenEd] = useState<MachineScreen | null>(null);
  const d = g.d;
  useEffect(() => { if (!d) setScreenEd(null); }, [d]);
  if (!d) return null;
  const { nameOf, addrText, labels, toast, watches } = g.host;
  // the tabs' keys: the arrows go to the other tab, as in a row of tabs
  const tabKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    showSide(side === 'regs' ? 'screen' : 'regs');
    const tabs = e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs?.[side === 'regs' ? 1 : 0]?.focus();
  };
  // (`pc`: where the listing has the instruction, a bank address in a cartridge's bank; `cpc`: the CPU's own PC)
  const place = g.place, m = d.m, cpc = m.cpu.pc, pc = place ? place.addr : placeOf(m, g.host.has), own = !!place && (place.kind === 'listing' || place.kind === 'copy');
  const cart = m instanceof AsmC64 ? m.cart : null;
  // a cartridge: the names of the bank it shows (the banks share addresses)
  const names = cart && m instanceof AsmC64 ? g.host.namesIn(m.space) : plain, shownNames = namesOnScreens(names, m);
  const named = (a: Addr) => { const n = nameOf(a); return n.startsWith('$') ? n : `${n} (${addrText(a)})`; };
  const out = cart && pc >= SPACE && !own && m instanceof AsmC64 && m.attached ? `the cartridge attached (${m.attached})` : cart && cpc >= 0x8000 && pc >= SPACE && !own ? 'a bank of the cartridge the project does not have' : outside(cpc);
  const at = own ? (place!.kind === 'copy' ? `At $${h4(cpc)}, in a copy the program made of ${named(pc)}: the listing marks the instruction it was copied from` : named(pc))
    : place?.kind === 'live' ? `At ${names.get(cpc) ? `${names.get(cpc)} ($${h4(cpc)})` : `$${h4(cpc)}`}, in memory the listing does not have${m.wroteAt(cpc) ? ': the program put it there (loaded, unpacked or made)' : ''}. The live code over the listing shows it`
    : g.site ? `At ${names.get(cpc) ? `${names.get(cpc)} ($${h4(cpc)})` : `$${h4(cpc)}`} in ${out}, ${g.site.by === 'jsr' ? `inside the JSR at ${named(g.site.at)}` : `in an interrupt that came before ${named(g.site.at)}`}`
    : `At ${names.get(cpc) ? `${names.get(cpc)} ($${h4(cpc)})` : `$${h4(cpc)}`}, in ${out}`;
  // (what the cartridge shows now: its bank, and the memory map its EXROM and GAME lines give)
  // (a freezer: frozen, it holds the NMI line low until its software ends it; its RAM can be in the ROM's place)
  const where = cart ? `${at} · the cartridge shows bank ${cart.bank}, ${cartModeName(crtMode(cart.exrom, cart.game))}${cart.ramAtLo ? ', its RAM at $8000' : cart.ramAtHi ? ', its RAM at $a000' : ''}${cart.frozen ? ', frozen' : ''}` : at;
  // the instruction that runs next makes an access that stops the run: said (it stopped before it, or was stepped to)
  // (or a watchpoint stopped it after the instruction that wrote: a change, or a write whose condition holds)
  const wh = g.busy ? null : d.watchHit, sh = g.busy ? null : d.screenHit, acc = g.busy || wh?.after || sh ? null : g.watchNext();
  const watchIf = (s: AccessStop) => { const c = watchCond(s); return c ? `, ${condText(c)}` : ''; };
  // at a breakpoint whose condition does not hold now (stepped onto it): said so, not as a stop at it
  const bpName = g.atBp ? g.host.breakInfo[pc]?.name : undefined;
  const cond = g.atBp ? tidyCond(g.host.breakConds[pc]) : null, condHolds = cond ? g.condNow(pc)?.holds !== false : true;
  const ent = g.busy ? null : g.entered;
  const wrote = ent ? writtenAround(a => m.wroteAt(a), ent.at) : null;
  const noteOf = ent ? `Stopped where the run jumped into code the program wrote: ${named(ent.at)}, from ${named(ent.from)}` : null;
  const note = noteOf ?? (cond && !condHolds ? `At the breakpoint on ${addrText(pc)}, which does not stop the run now: its condition (${condText(cond)}) does not hold` : null) ?? (wh?.after ? `Stopped after ${named(wh.by)} ${wh.how === 'rmw' ? 'changed' : 'wrote'} ${named(wh.addr)}: it was $${h2(wh.old)} and is $${h2(wh.value)} now. ${spanText(wh.stop)} stops the run ${watchOnSentence(wh.stop.on)}${watchIf(wh.stop)}` : null)
    ?? (sh ? `${screenHitText(sh, named)}. It stops the run ${sh.stop.on === 'drawn' ? 'when the picture in it is drawn changed' : 'at a write to a byte it is drawn from'} (the list of breakpoints, Ctrl+Alt+B)` : null)
    ?? (acc ? `Stopped before it ${acc.how === 'read' ? 'reads' : acc.how === 'write' ? 'writes' : 'reads and writes'} ${named(acc.addr)}: ${spanText(acc.stop)} stops the run ${watchOnSentence(acc.stop.on)}${watchIf(acc.stop)}` : null);
  return (
    <div className={cx('reasm-dbg-side', c64.open && `t-${side}`)}>
      {c64.open && <div className="tabs small reasm-dbg-side-tabs" role="tablist" aria-label="Beside the listing">
        <button role="tab" aria-selected={side === 'regs'} tabIndex={side === 'regs' ? 0 : -1} className={cx('tab', side === 'regs' && 'on')} onClick={() => showSide('regs')} onKeyDown={tabKey}
          title="The registers, the flags, the watches, the stack and the next instructions. A stop of a run in the C64's own time shows them">Registers</button>
        <button role="tab" aria-selected={side === 'screen'} tabIndex={side === 'screen' ? 0 : -1} className={cx('tab', side === 'screen' && 'on')} onClick={() => showSide('screen')} onKeyDown={tabKey}
          title="The C64's screen: what the program shows. Continue in the whole C64 shows it while the program runs">C64 screen</button>
      </div>}
      <DebugFoldsCtx.Provider value={folds}>
      <DebugPanel dense m={m} prev={d.prev} names={shownNames} busy={g.busy} atBp={g.atBp && condHolds ? `${bpName ? `“${bpName}”, ` : ''}the instruction at ${addrText(pc)}${cond ? ` (${condText(cond)})` : ''}` : null} where={where} note={note} more={<>{ent && wrote && <div className="reasm-dbg-entered" role="group" aria-label="Code the program wrote">
          <p className="small">The run wrote <b className="mono">{spanText(wrote)}</b> ({(wrote.end - wrote.start).toLocaleString('en-US')} bytes) around it. As a file it is re-assembled like any program, its start where the run jumped to. Debugging ends.</p>
          <div className="reasm-dbg-entered-btns">
            <button className="btn small" onClick={() => g.takeMemory(true)} title="The memory as a file of this project, beside the files it has: the analysis reads the code where the run jumped to">Add to this project</button>
            <button className="btn small" onClick={() => g.takeMemory(false)} title="The memory as a program of its own, in a project of its own, its start the instruction the run jumped to">Open as a new project</button>
          </div>
        </div>}<BreakRows g={g} d={d} /><StopRows g={g} /><LoadStopRows g={g} /><PokeForm g={g} /></>} onReg={g.setReg} parse={g.host.valueOf}
        lineOf={a => { const l = placeOf(m, g.host.has, a); return d.p.check.written[l] ? labels.get(l) ?? null : null; }} watch={watches.length ? <WatchRows g={g} d={d} /> : null} />
      </DebugFoldsCtx.Provider>
      {c64.open && <>
        <Splitter dir="v" onDrag={dx => setC64({ width: Math.max(240, Math.min(rowWidth() - 500, useScripts.getState().c64.width - dx)) })} />
        <div className="scr-screen-col" style={{ width: c64.width }}>
          <RunScreenPanel of={m instanceof AsmC64 ? m : null} busy={g.busy} screen={m instanceof AsmC64 ? null : m.screen.state()} live extended={c64.extended} zoom={c64.zoom} mag={c64.mag} size={c64.size}
            loadsOn={c64.loads} onLoadsOn={v => setC64({ loads: v })} lanes={c64.lanes} onLanes={l => setC64({ lanes: l })} onLoadAddr={a => { if (g.host.has(a)) { g.host.onPlace(a); showCode('listing'); } else g.host.onMemory(a); }} onLoadMenu={g.loadMenu}
            backOn={c64.back} onBackOn={v => setC64({ back: v })} onLoadGo={m instanceof AsmC64 && m.past ? g.goToTime : null}
            writesOn={c64.writes} onWritesOn={v => setC64({ writes: v })} writeWhere={a => { const n = g.host.nameOf(a); return n.startsWith('$') ? null : n; }} onWrite={(a, w) => g.showAt(a, `the ${w.ins} that wrote ${w.reg === VIC_BANK ? '$DD00' : `$${h4(0xd000 + w.reg).toUpperCase()}`} on line ${w.line}, cycle ${w.cycle}${w.before ? ' of the frame before' : ''}`)}
            spritesOn={c64.sprites} onSpritesOn={v => setC64({ sprites: v })}
            cyclesOn={c64.cycles} onCyclesOn={v => setC64({ cycles: v })} onCycleCode={(a, where) => g.showAt(a, `the instruction that ran on ${where}`)}
            squares={m instanceof AsmC64 ? g.host.screenStops.map(s => ({ x: s.x, y: s.y, on: s.on, off: s.off, hit: !g.busy && d.screenHit?.key === screenKey(s), name: g.host.breakInfo[screenKey(s)]?.name })) : null}
            onSquare={m instanceof AsmC64 ? g.host.onScreenMark : null} markReq={markReq}
            raster={c64.raster} onRaster={v => setC64({ raster: v })} onRasterLine={m instanceof AsmC64 && !g.busy ? g.runToLine : null} regsAt={m instanceof AsmC64 && !g.busy ? (l, c) => m.vicRegsAt(l, c, true) : null}
            speed={c64.speed} onSpeed={v => setC64({ speed: v })}
            sound={!m || m instanceof AsmC64 ? c64 : null} onSound={p => setC64(p)} sids={m instanceof AsmC64 ? { now: m.sids, music: m.musicSids } : null}
            bar={m instanceof AsmC64 && (g.host.media.disks.length > 1 || g.host.media.tapes.length > 1) ? <MediaBar media={g.host.media} /> : null}
            cart={m instanceof AsmC64 ? screenCart(cartState, { toast, own: d.p.cart && !d.p.cart.attached ? g.host.project.cart?.name ?? 'the project\'s cartridge' : null, canFreeze: g.canFreeze, onFreeze: g.freeze, canReset: true, onReset: g.reset }) : null}
            tools={m instanceof AsmC64 ? <select className="reasm-dbg-joy" aria-label="Keys on the C64 screen" value={g.joy} onChange={e => g.setJoy(Number(e.target.value) as ReasmJoy)}
              title="What the PC's keys are when the C64's screen has the focus: its keyboard, or with a joystick the arrow keys (or 8 2 4 6 on the number pad) its directions and Right Ctrl (or 0 on the number pad) its fire button; the other keys stay the keyboard's. Most games read the joystick in port 2">
              <option value={0}>Keyboard</option><option value={2}>Joystick 2</option><option value={1}>Joystick 1</option>
            </select> : null}
            keys={m instanceof AsmC64 ? { onKey: g.c64Keys, onBlur: g.c64Release, ...(g.busy ? { hint: 'Click the screen and type: the keys go to the C64\'s keyboard.', more: `Esc is RUN/STOP, Alt is C=, Tab is CTRL.${g.joy ? ` The arrow keys are the joystick in port ${g.joy}, Right Ctrl its fire button.` : ''}` }
              : { hint: `Stopped on raster line ${m.m.vic.line}, cycle ${m.m.vic.lineCycle}.`, more: 'The picture down to that line is this frame\'s, below it the VIC\'s registers as they are now. Continue (Ctrl+Enter) runs the C64; click the screen and type for its keyboard.' }) } : null}
            onExtended={v => setC64({ extended: v })} onZoom={z => setC64({ zoom: z })} onMag={x => setC64({ mag: x })} onSize={sz => setC64({ size: sz })}
            edit={{ run: () => setScreenEd(machineScreen(m)), why: g.busy ? 'Edit the screen: pause the run first (the screen editor writes into the machine while it stands still)' : null,
              title: m instanceof AsmC64 ? 'Edit the screen: the screen editor on the C64\'s screen as it stands, the 40 × 25 characters where the VIC has them and their colours. What is drawn there is written into the C64\'s memory as it is drawn (the screen, colour RAM, $D020, $D021), and Continue runs on with it'
                : 'Edit the screen: the screen editor on the run\'s screen as it stands. What is drawn there is written into the run\'s memory as it is drawn ($0400, $D800, $D020, $D021)' }}
            onCopy={t => void navigator.clipboard.writeText(t).then(() => toast('Copied the screen\'s text', 'ok'))} onClose={() => setC64({ open: false })} toast={toast} />
        </div>
      </>}
      {screenEd && <ScreenEditWindow what={m instanceof AsmC64 ? 'the C64\'s screen, as the debugger stands' : 'the run\'s screen, as the debugger stands'} doc={screenEd.doc} codesAt={screenEd.codesAt} colorsAt={screenEd.colorsAt}
        note={screenEd.bitmap ? 'The VIC shows a bitmap now ($D011 bit 5): the screen\'s bytes are the bitmap\'s colours, drawn here as characters.' : screenEd.doc.font ? 'The characters are the program\'s own, from where $D018 has the character set.' : null}
        live={w => g.screenWrite(w)} lang={(g.host.project as { settings?: { assembler?: string } }).settings?.assembler === '64tass' ? '64tass' : 'kickass'} toast={toast} onClose={() => setScreenEd(null)} />}
    </div>
  );
}

/** The disks and the tapes mounted, over the whole C64's screen while it is debugged (spec 13.5r): with two or more of
 *  either, a button for each and Next; a click puts it into the C64's drive 8 (or its datasette) as a hand changes it,
 *  when the program asks for its next disk. */
function MediaBar({ media }: { media: ReasmMedia }) {
  const disks = media.disks.length > 1, tapes = media.tapes.length > 1;
  return <>
    {disks && <MediaSwitch kind="disk" names={media.disks} at={media.diskAt} onPut={media.onDisk} onNext={media.onNextDisk} />}
    {tapes && <MediaSwitch kind="tape" names={media.tapes} at={media.tapeAt} onPut={media.onTape} onNext={media.onNextTape} />}
  </>;
}

/** how high a line of the live code is (debugger.css: .reasm-live-code's line height; its lines do not wrap) */
const LIVE_ROW_PX = 20;

/** Where the lines selected in the live code go (spec 13.2c, Spara markerad levande kod): the re-assembler's code
 *  library, a file as source (.asm) or as the debugger shows them (.txt), the clipboard as either; `table`: their bytes
 *  to the library (Library tab) as a colour table or a table */
export type LiveSaveTo = 'library' | 'table' | 'asm' | 'txt' | 'copy' | 'copy-shown';

/**
 * The live code (spec 13.2c): what the listing's place shows while the program is debugged, the machine's memory
 * around the PC read as code (liveLines: made to agree with the instructions that ran, and where memory still has the
 * files' bytes with what the listing has there: its instructions start a line, its data is bytes), the line that runs
 * next marked. It is the code as the machine has it now, wherever the run is: in the program as the listing has it, in
 * a copy the program made of it, in a part it loaded, unpacked or made, in a ROM, and as the program runs on (read
 * again each time it is drawn, the instructions that ran since lit). A click in the margin puts a breakpoint on the
 * address (kept with the project's), a double click runs on to the line. What the run wrote around a place the
 * listing does not have can be made a file: of this project, or a project of its own (debugging ends).
 * It has the whole place of the listing, so that one of the two is in view at a time: the switch in its head (LISTING |
 * LIVE) shows the listing, the re-assembler's code, instead, with the head left over it. Each Debug starts with the
 * live code, and a run that comes into memory the listing does not have shows it.
 * A place that was asked for (g.showAt: a click on a write's dot on the C64 screen) and that the listing does not have
 * as memory does is shown in the PC's place, its line marked and the head saying what it is, until the run moves or
 * Show the PC is clicked.
 * Lines are selected as in the listing (a press and a drag over them, Shift+click to the other end, Ctrl+A all of
 * them), and what is selected is saved (spec 13.2c, Spara markerad levande kod): the right-click menu and the head's
 * Save button put it in the re-assembler's code library, in a file as source (.asm) or as shown with its addresses and
 * bytes (.txt), or on the clipboard as either (Ctrl+C: as source). The host makes the text (`onSave`).
 */
export function ReasmLiveCode({ g, names: plain, cursor, onMemory, onSave }: { g: ReasmDebugger; names: ReadonlyMap<Addr, string>; cursor: Addr | null; onMemory: (a: Addr) => void; onSave: (lines: LiveLine[], to: LiveSaveTo) => void }) {
  // (drawn again as the program runs on, some ten times a second: a stop draws it through the debugger's own state)
  useRun(s => s.slow);
  const view = useRun(s => s.code), setView = showCode;
  const d = g.d, c64 = d?.m instanceof AsmC64 ? d.m : null;
  // where the run is: running on (`run`: read again as it goes), else the kind of place it stands at (whereOf)
  const run = !!d && g.busy, place = g.place, names = namesOnScreens(plain, c64);
  const at = d ? d.m.cpu.pc : null;
  const kind: RunPlace['kind'] | 'run' = run || !place ? 'run' : place.kind;
  const row = useRef<HTMLTableRowElement | null>(null), box = useRef<HTMLDivElement | null>(null);
  // (the run came into memory the listing does not have: the live code is what is shown)
  const inLive = !!d && kind === 'live';
  useEffect(() => { if (inLive) showCode('live'); }, [inLive]);
  // (a place asked for is shown in the PC's place, while the run stands where it was asked for)
  const look = d ? g.look : null, lookN = useRef(0);
  // (the PC's line in view: the lines stay where they are while it is among them, step after step and as the program
  // runs; when it leaves them it is put a third of the way down, the code that runs next under it. A place asked for
  // is put there each time it is asked for)
  /** how high the lines' box is (as it was drawn last): what there is room for of them */
  const boxH = useRef(1200);
  useEffect(() => {
    const asked = !!look && look.n !== lookN.current;
    lookN.current = look?.n ?? 0;
    keepInView(row.current, box.current, asked, 1 / 3);
    if (box.current) boxH.current = box.current.clientHeight || boxH.current;
  }, [at, d, view, run, look]);
  // (the instructions that ran since the lines were drawn last are lit: one after a step, the loop a run is in)
  const lit = useTracedSince(d ? d.m.trace : null);
  // the lines selected: from the line a press started on to the one the pointer is on (or a Shift+click), kept by their
  // addresses, so that they stay selected as the lines are read again (a step, the program running on)
  const [pick, setPick] = useState<{ a: Addr; b: Addr } | null>(null);
  const drag = useRef(false);
  useEffect(() => { const up = () => { drag.current = false; }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up); }, []);
  // (another Debug: its memory is another's)
  const mach = d ? d.m : null;
  useEffect(() => { setPick(null); }, [mach]);
  if (!d || at == null) return null;
  const m = d.m, { breakpoints, breakOff, onBreakpoint, has, addrText } = g.host, check = d.p.check, peek = (a: Addr) => m.peek(a);
  // (a copy: its lines are the listing's, as far from them as the PC is from the instruction it was copied from)
  const off = kind === 'copy' && place ? place.addr - place.at : 0;
  /** what the listing has at the machine's address `a`, where memory still has the files' bytes */
  const listed = (a: Addr): LiveListed => listedAt(check, peek, a, placeOf(m, has, a)) || (off ? listedAt(check, peek, a, a + off) : 0);
  /** (the place asked for starts a line: an instruction ran there) */
  const listedOr = look ? (a: Addr): LiveListed => (a === look.a ? LIVE_CODE : listed(a)) : listed;
  /** the address a breakpoint on the line at `a` is kept by: the listing's (a cartridge's bank by its bank address,
   *  a copy's line by the instruction it was copied from), else the address itself */
  const breakAt = (a: Addr): Addr => {
    if (kind === 'live') return a;
    const l = placeOf(m, has, a);
    return off && !has(l) && listedAt(check, peek, a, a + off) === LIVE_CODE ? a + off : l;
  };
  /** the menu of a line (right-click): what the listing's menu has for the debugger, on the machine's own address */
  const menu = (e: { preventDefault: () => void; clientX: number; clientY: number }, l: LiveLine) => {
    e.preventDefault();
    const ba = breakAt(l.a), bp = breakpoints.has(ba), listedHere = has(ba), adr = `$${h4(l.a)}`, still = !g.busy;
    // (a line outside the lines selected: it is the one selected now)
    const mine = picked.some(x => x.a === l.a) ? picked : [l];
    if (mine !== picked) setPick({ a: l.a, b: l.a });
    if (listedHere && still) g.host.onPlace(ba);
    const items: MenuItem[] = [{ header: `Live code at ${adr}` }];
    if (!l.data) {
      items.push({ label: bp ? `Remove the breakpoint (${adr})` : `Breakpoint here (${adr})`, run: () => onBreakpoint(ba) });
      // (a condition is kept on an instruction of the listing's)
      if (ba < check.ops.length && check.ops[ba]) items.push({ label: 'Breakpoint with a condition…', run: () => g.host.onBreakCond(ba) });
      if (still && l.a !== at) {
        items.push({ label: `Run to here (${adr})`, run: () => g.runTo(ba) });
        items.push({ label: `Set the PC here (${adr}): this instruction runs next`, run: () => g.setReg('pc', l.a) });
      }
      items.push({ sep: true });
    }
    if (listedHere) items.push({ label: 'Show in the listing', run: () => { g.host.onPlace(ba); showCode('listing'); } });
    items.push({ label: 'Show in Memory', run: () => onMemory(l.a) });
    items.push({ sep: true }, ...saveItems(mine));
    g.host.onMenu(e.clientX, e.clientY, items);
  };
  /** what the lines selected are saved as: the items of the right-click menu and of the head's Save button */
  const saveItems = (ls: LiveLine[]): MenuItem[] => {
    const n = ls.length, what = n === 1 ? 'the line' : `the ${n} lines`, bytes = liveBytes(ls);
    return [
      { header: `${n === 1 ? '1 line' : `${n} lines`} selected · ${liveRangeText(ls)} · ${bytes} byte${bytes === 1 ? '' : 's'}` },
      { label: `Add ${what} to the re-assembler code library…`, icon: 'codelib', run: () => onSave(ls, 'library') },
      { label: `Add the ${bytes} byte${bytes === 1 ? '' : 's'} to the library as a table…`, icon: 'library', run: () => onSave(ls, 'table') },
      { label: `Save ${what} as source (.asm)…`, icon: 'download', run: () => onSave(ls, 'asm') },
      { label: `Save ${what} as shown, with addresses and bytes (.txt)…`, run: () => onSave(ls, 'txt') },
      { label: `Copy ${what} as source`, key: 'Ctrl+C', icon: 'copy', run: () => onSave(ls, 'copy') },
      { label: `Copy ${what} as shown, with addresses and bytes`, run: () => onSave(ls, 'copy-shown') },
    ];
  };
  // (the lines are those of the PC's page and the pages around it, so a step or a loop does not move them)
  const span = liveSpan(look ? look.a : at);
  const lines = view === 'live' ? liveLines(peek, m.cover, at, span.from, span.to, names, listedOr) : [];
  // While the program runs, only the lines round the one marked are drawn: as many as the box has room for above it
  // and below it, and some more; the rest are room left empty (a row as high as they are), so the lines stand where
  // they stood. The lines are read again ten times a second as it runs, some thousand of them when the run is in other
  // pages than before, and the marked line is kept in view: all of them made and laid out each time took the running
  // C64's time (a frame in three seconds over 40 ms in a demo). Stopped, all the lines are there, to scroll through.
  let first = 0, last = lines.length;
  if (run) {
    const marked = look ? look.a : at, k = lines.findIndex(l => l.a <= marked && marked < l.a + Math.max(1, l.n));
    const reach = Math.ceil(boxH.current / LIVE_ROW_PX) + 12;
    if (k >= 0) { first = Math.max(0, k - reach); last = Math.min(lines.length, k + reach + 1); }
  }
  const pickLo = pick ? Math.min(pick.a, pick.b) : -1, pickHi = pick ? Math.max(pick.a, pick.b) : -1;
  const picked = pick ? lines.filter(l => l.a >= pickLo && l.a <= pickHi) : [];
  /** the keys of the lines: Ctrl+C copies those selected as source, Ctrl+A selects all that are shown, Esc none */
  const keys = (e: React.KeyboardEvent) => {
    const ctrl = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey, k = e.key.toLowerCase();
    if (ctrl && k === 'c' && picked.length) { e.preventDefault(); e.stopPropagation(); onSave(picked, 'copy'); }
    else if (ctrl && k === 'a' && lines.length) { e.preventDefault(); e.stopPropagation(); setPick({ a: lines[0].a, b: lines[lines.length - 1].a }); }
    else if (e.key === 'Escape' && pick) { e.stopPropagation(); setPick(null); }
  };
  const wrote = kind === 'live' ? writtenAround(a => m.wroteAt(a), at) : null;
  // (a cartridge attached to Mimir's C64, spec 13.2h: its ROM where it is mapped, the KERNAL's place in Ultimax mode too)
  const inRom = m instanceof AsmC64 && m.attached && m.here(at) >= SPACE ? 'the cartridge attached' : at >= 0xe000 ? 'the KERNAL' : at >= 0xa000 && at < 0xc000 ? 'BASIC' : 'a ROM';
  const name = names.get(at), named = name ? <span className="dim"> · {name}</span> : null, pc = <b className="mono">${h4(at)}</b>;
  const LISTED = 'The lines below are the listing, the re-assembler\'s code: the program as its files have it, with the project\'s names, comments and blocks.';
  const head: Record<typeof kind, [live: ReactNode, liveTitle: string, listing: ReactNode, listingTitle: string]> = {
    run: [<>The {c64 ? 'C64\'s' : 'machine\'s'} code, live: at {pc}{named}</>,
      'The code where the CPU is, read from the machine\'s memory again and again as the program runs: the line marked is where it was when the lines were drawn, the lines lit are instructions it ran since (the last 1024). Pause stops it there',
      <>The listing, the program as its files have it: the program is running, now at {pc}</>,
      `${LISTED} It does not move as the program runs. LIVE shows the code where the CPU is`],
    listing: [<>Live code at {pc}, in the listing{named}</>,
      'The machine\'s memory where the run stands, read as code as it is now. The listing has this place, and memory still has it as the listing does: where it does, instructions start where the listing\'s do and its data is shown as bytes. LISTING shows the listing itself',
      <>The listing, the program as its files have it: the run is here, at {pc}</>,
      `${LISTED} The line marked runs next. LIVE shows the machine's memory there, read as code`],
    copy: [<>Live code at {pc}, a copy of the listing's <b className="mono">{place ? addrText(place.addr) : ''}</b>{named}</>,
      'The run stands in a copy the program made of code the listing has: the lines below are the machine\'s memory where the copy is, read as code. A breakpoint on a line of the copy is kept on the listing\'s instruction it was copied from. LISTING shows that instruction marked',
      <>The listing, the program as its files have it: the run is at {pc}, in a copy of the line marked</>,
      `${LISTED} The run stands in a copy the program made of the line marked. LIVE shows the machine's memory where the copy is`],
    rom: [<>The {c64 ? 'C64\'s' : 'machine\'s'} code at {pc}, in {inRom}{named}</>,
      'The run stands in ROM, which the listing does not have: the lines below are the ROM as the C64 has it there, read as code. The listing marks the instruction of the program that called it, or that an interrupt came before',
      <>The listing, the program as its files have it: the run is not here but at {pc}, in {inRom}</>,
      `${LISTED} The instruction that called the ROM is marked. LIVE shows the ROM's code where the run stands`],
    live: [<>Live code at {pc}, not in the listing{wrote ? <>: the program put <b className="mono">{spanText(wrote)}</b> there ({(wrote.end - wrote.start).toLocaleString('en-US')} bytes)</> : null}</>,
      'The run stands in memory the listing does not have, or no longer has as it is: a part the program loaded, code it unpacked, copied or made. The lines below are the machine\'s memory as it is now, read as code from the instructions that ran',
      <>The listing, the program as its files have it: the run is not here but at {pc}, in live code</>,
      `${LISTED} The run stands in memory the listing does not have, which LIVE shows`],
  };
  const [liveText, liveTitle, listingText, listingTitle] = look
    ? [<>Live code at <b className="mono">${h4(look.a)}</b>{look.why ? <>: {look.why}</> : null}{names.get(look.a) ? <span className="dim"> · {names.get(look.a)}</span> : null}<span className="dim"> · {run ? 'the program is running' : <>the run stands at ${h4(at)}</>}</span></>,
      'The machine\'s memory at the place asked for, read as code as it is now: the line marked is the instruction there. The listing does not have it as memory does (a part the program loaded, code it unpacked, copied or made, a ROM). It is shown until the run moves (a step, Continue); Show the PC shows the code where the run is',
      head[kind][2], head[kind][3]] as const
    : head[kind];
  return (
    <section className={cx('reasm-live', view === 'live' ? 'over' : 'under', `k-${kind}`)} aria-label="Live code">
      <div className="reasm-live-head">
        <div className="reasm-live-pick" role="radiogroup" aria-label="Shown in the listing's place">
          <button type="button" role="radio" aria-checked={view === 'listing'} className={cx('k-listing', view === 'listing' && 'on')} onClick={() => setView('listing')} title={`Show the listing, the re-assembler's code: the program as its files have it, with the project's names, comments and blocks${kind === 'run' ? '. It does not move as the program runs' : kind === 'listing' || kind === 'copy' ? '' : '. The run is not there now'}`}>LISTING</button>
          <button type="button" role="radio" aria-checked={view === 'live'} className={cx('k-live', view === 'live' && 'on')} onClick={() => setView('live')} title={kind === 'run' ? 'Show the code where the CPU is, as the program runs: the machine\'s memory, read as code' : 'Show the live code: the machine\'s memory where the run stands, read as code'}>LIVE</button>
        </div>
        <span className="small" title={view === 'live' ? liveTitle : listingTitle}>{view === 'live' ? liveText : listingText}</span>
        <span className="grow" />
        {view === 'live' && picked.length > 1 && <button className="btn small reasm-live-save" aria-haspopup="menu" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); g.host.onMenu(r.left, r.bottom + 2, saveItems(picked)); }} title={`The ${picked.length} lines selected (${liveRangeText(picked)}): to the re-assembler's code library, to a file as source (.asm) or as shown with addresses and bytes (.txt), or to the clipboard. The same is in the lines' right-click menu; Ctrl+C copies them as source`}><Icon name="download" size={13} /> Save {picked.length} lines</button>}
        {look && view === 'live' && <button className="btn small ghost" onClick={lookAway} title="Show the live code where the run is again: the line that runs next">Show the PC</button>}
        {(kind !== 'run' || look) && <button className="btn small ghost" onClick={() => onMemory(look ? look.a : at)} title="Show this address in Memory, which has the machine's memory while the program is debugged">Show in Memory</button>}
        {wrote && <button className="btn small" onClick={() => g.takeMemory(true)} title="The memory the run wrote around here as a file of this project, beside the files it has: the analysis reads the code from where the run stands. Debugging ends">Add to this project</button>}
        {wrote && <button className="btn small" onClick={() => g.takeMemory(false)} title="The memory the run wrote around here as a program of its own, in a project of its own, its start where the run stands. Debugging ends">Open as a new project</button>}
      </div>
      {view === 'live' && <div className="reasm-live-code" ref={box} tabIndex={0} onKeyDown={keys}>
        <table aria-label="The machine's memory as code"><tbody>
          {first > 0 && <tr className="live-gap" aria-hidden="true" style={{ height: first * LIVE_ROW_PX }}><td colSpan={4} /></tr>}
          {(first > 0 || last < lines.length ? lines.slice(first, last) : lines).map(l => {
            // (a breakpoint is the listing's where the listing has the address: a cartridge's bank by its bank address)
            const ba = breakAt(l.a), bp = breakpoints.has(ba), listedHere = has(ba);
            return (
              <tr key={l.a} ref={l.a === (look ? look.a : at) ? row : undefined} aria-current={look && l.a === look.a ? 'location' : undefined} className={cx('live-row', look && l.a === look.a && 'look', l.a === at && 'at-pc', l.a === at && bp && !breakOff.has(ba) && 'at-pc-bp', l.a === at && !look && g.pcFlash && 'pc-flash', l.data && 'data', l.ran && 'ran', !l.data && lit.has(c64 ? c64.here(l.a) : l.a) && 'lit', listedHere && cursor != null && cursor >= ba && cursor < ba + l.n && 'cur', pick && l.a >= pickLo && l.a <= pickHi && 'pick')}
                aria-selected={pick && l.a >= pickLo && l.a <= pickHi ? true : undefined}
                // (a press selects the line and a drag the lines to where the pointer is; Shift: from the line selected first)
                onMouseDown={e => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; if (e.shiftKey && pick) setPick({ a: pick.a, b: l.a }); else { setPick({ a: l.a, b: l.a }); drag.current = true; } }}
                onMouseEnter={e => { if (drag.current && e.buttons & 1) setPick(p => (p && p.b !== l.a ? { a: p.a, b: l.a } : p)); }}
                // (a line the listing has: the listing's cursor goes there, for the keys that go by it and the inspector)
                onClick={e => { if (listedHere && !g.busy && !e.shiftKey) g.host.onPlace(ba); }} onContextMenu={e => menu(e, l)}
                onDoubleClick={() => { if (!l.data && l.a !== at && !g.busy) g.runTo(ba); }} title={l.data || g.busy ? undefined : l.a === at ? 'This instruction runs next' : 'Double-click: run on to this instruction'}>
                <td className="live-bp">{!l.data && <button className={cx('live-bp-btn', bp && 'on', bp && breakOff.has(ba) && 'off')} aria-pressed={bp} aria-label={`Breakpoint at $${h4(l.a)}`} title={bp ? breakOff.has(ba) ? 'Remove the breakpoint (it is switched off in the list of breakpoints: the run goes past it)' : 'Remove the breakpoint' : 'Set a breakpoint here: the run stops when it gets to this address'} onClick={e => { e.stopPropagation(); onBreakpoint(ba); }} />}</td>
                <td className="live-adr">{h4(l.a)}</td>
                <td className="live-bytes">{l.bytes.length > 3 ? `${l.bytes.slice(0, 3).map(b => h2(b)).join(' ')}…` : l.bytes.map(b => h2(b)).join(' ')}</td>
                <td className={cx('live-text', l.ill && 'ill')}>{l.text}{names.get(l.a) ? <span className="dim"> · {names.get(l.a)}</span> : null}</td>
              </tr>);
          })}
          {last < lines.length && <tr className="live-gap" aria-hidden="true" style={{ height: (lines.length - last) * LIVE_ROW_PX }}><td colSpan={4} /></tr>}
        </tbody></table>
      </div>}
    </section>
  );
}

/**
 * The Debug run tab of the bottom panel (spec 13.2c): what the debugger's run showed that the listing does not have, as
 * the analysis is now. Data that ran is marked as code with a click; code the program copied elsewhere is relocated
 * (the Relocate dialog, with where it is loaded and where it ran); code the program made is in no file, and is shown
 * in Memory while the run is on. `on`: the debugger is still on (the findings are as of its last stop).
 */
export function ReasmRunPanel({ findings, on, nameOf, fmt, onNavigate, onMarkCode, onRelocate, onMemory, onUseRun }: {
  findings: readonly RunFinding[]; on: boolean; nameOf: (a: Addr) => string; fmt: (a: Addr) => string; onNavigate: (a: Addr) => void;
  onMarkCode: (f: RunFinding & { kind: 'code' }) => void; onRelocate: (f: RunFinding & { kind: 'copied' }) => void; onMemory: (a: Addr) => void;
  /** take every instruction the run ran in the program's bytes into the analysis (spec 8.11j); missing: it cannot be */
  onUseRun?: (() => void) | null;
}) {
  const span = (a: Addr, e: Addr) => `${fmt(a)}${e - a > 1 ? `–$${h4(e - 1)}` : ''}`;
  const link = (a: Addr, text: string) => <button className="addr-link" title={nameOf(a)} onClick={e => { e.stopPropagation(); onNavigate(a); }}>{text}</button>;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const n = findings.length;
  return (
    <div className="xref relocs reasm-run">
      <div className="xref-head">{n} finding{n === 1 ? '' : 's'} from the debugger's run
        <span className="muted"> · what ran that the listing does not have as code{on ? ', as of the run\'s last stop' : ''}. A run shows only the code it got to: what did not run is not said to be data</span>
        {onUseRun && <button className="btn small reasm-run-use" onClick={onUseRun} title="Every instruction the run ran in the program's bytes as they are loaded goes into the analysis: it traces that code first, as the run ran it, ahead of its guesses, and the project keeps it (the Inspector says which code ran; Remove what runs showed takes it out again)">Use what ran in the analysis</button>}</div>
      {n > 0 ? (
        <table className="tbl" aria-label="Findings of the debugger's run"><thead><tr><th>Ran at</th><th>Bytes</th><th>What it is</th><th /></tr></thead><tbody>
          {findings.map(f => (
            <tr key={`${f.kind}-${f.start}`} onClick={() => (f.kind === 'code' ? onNavigate(f.start) : f.kind === 'copied' ? onNavigate(f.from) : on ? onMemory(f.start) : undefined)}>
              <td className="mono">{f.kind === 'code' ? link(f.start, span(f.start, f.end)) : span(f.start, f.end)}</td>
              <td className="mono">{f.end - f.start}</td>
              <td>{f.kind === 'code' ? <>Code: the listing has it as {kindInfo(f.type).label.toLowerCase()} <span className="muted">· {nameOf(f.start)}</span></>
                : f.kind === 'copied' ? <>Code the program copied there: the bytes the file has at {link(f.from, span(f.from, f.from + f.end - f.start))} <span className="muted">· {nameOf(f.from)}</span></>
                : <>Code the program made{f.over ? ', over bytes of the file' : ''}: in no file as it ran <span className="muted">· unpacked, generated or changed as it runs</span></>}</td>
              <td className="row-actions" onClick={stop}>
                {f.kind === 'code' && <button className="btn small" onClick={() => onMarkCode(f)} title={`Mark ${span(f.start, f.end)} as code: the analysis reads it as instructions, and follows them from there`}>Mark as code</button>}
                {f.kind === 'copied' && <button className="btn small" onClick={() => onRelocate(f)} title={`Relocate ${span(f.from, f.from + f.end - f.start)} to run at $${h4(f.start)}: the analysis then reads the bytes where they run`}>Relocate…</button>}
                {f.kind === 'written' && on && <button className="btn small ghost" onClick={() => onMemory(f.start)} title="Show the code in Memory, which has the machine's memory while the program is debugged">Show in Memory</button>}
              </td>
            </tr>
          ))}
        </tbody></table>
      ) : <div className="empty small">Nothing new: every instruction that ran {on ? 'so far ' : ''}is code in the listing.</div>}
    </div>
  );
}

const FLAG_LETTERS = 'NV-BDIZC';
/** how many instructions the Trace tab shows until all are asked for */
const TRACE_SHOWN = 200;

/** an instruction of the trace in the listing's colours: the mnemonic, numbers, names and the rest of the operand */
function TraceIns({ text, ill }: { text: string; ill: boolean }) {
  const sp = text.indexOf(' ');
  const mn = sp < 0 ? text : text.slice(0, sp);
  // (the operand: #$20, $d020, a name, and what is around them: ( ) , x y)
  const parts = sp < 0 ? [] : text.slice(sp + 1).match(/[#(),]|[^#(),]+/g) ?? [];
  const kind = (s: string, i: number) => (s === '#' || /^\$[0-9a-f]+$/i.test(s) ? 'syn-num'
    : /^[(),]$/.test(s) || (/^[xy]$/.test(s) && parts[i - 1] === ',') ? 'syn-p' : 'syn-label');
  return (
    <>
      <span className={ill ? 'syn-ill' : 'syn-mn'}>{mn}</span>{parts.length ? ' ' : ''}
      {parts.map((s, i) => <span key={i} className={kind(s, i)}>{s}</span>)}
    </>
  );
}

/** the flags as letters, those set in capitals and the others as dots; a flag the instruction before changed is marked */
function TraceFlags({ p, was }: { p: number; was: number | null }) {
  return <>{[...FLAG_LETTERS].map((f, i) => {
    // (bit 5 is no flag: always dim)
    const bit = 0x80 >> i, set = (p & bit) !== 0;
    return <span key={i} className={cx(set && bit !== 0x20 ? 'fl-on' : 'fl-off', bit !== 0x20 && was != null && ((was ^ p) & bit) !== 0 && 'fl-chg')}>{set ? f : '.'}</span>;
  })}</>;
}

/**
 * The Trace tab of the bottom panel (spec 13.2c): the last instructions the run made, the oldest first, each with the
 * registers it was about to run with (what the one before it changed is marked), so that how the run got to where it
 * stands can be read back. An instruction an interrupt was taken before is the handler's first, and says so. A click
 * on one of the program's goes to it in the listing. `on`: the debugger is on (the trace is as of its last stop).
 * The columns have widths of their own (a long name or instruction is cut short, its whole text in the tooltip), so the
 * rows that come with each stop do not move them sideways.
 */
export function ReasmTracePanel({ trace, n, on, names, namesIn, fmt, inProgram, onNavigate }: {
  trace: RunTrace; n: number; on: boolean; names: ReadonlyMap<Addr, string>; namesIn: (space: number) => ReadonlyMap<Addr, string>; fmt: (a: Addr) => string;
  inProgram: (a: Addr) => boolean; onNavigate: (a: Addr) => void;
}) {
  const [all, setAll] = useState(false);
  const rows = trace.last(all ? trace.size : TRACE_SHOWN + 1);
  // (one more than shown is read: the first row's marks need the one before it)
  const shown = all || rows.length <= TRACE_SHOWN ? rows : rows.slice(1);
  const before = (i: number) => rows[rows.indexOf(shown[i]) - 1];
  const end = useRef<HTMLTableRowElement | null>(null);
  // the last row in view: the box the panel scrolls in is scrolled down to it, never sideways
  useEffect(() => {
    const row = end.current;
    let box = row?.parentElement ?? null;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!row || !box) return;
    const below = row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (below > 0) box.scrollTop += below;
  }, [n, all]);
  const have = trace.length;
  return (
    <div className="xref relocs reasm-trace">
      <div className="xref-head">{shown.length === have ? `The last ${have.toLocaleString('en-US')} instruction${have === 1 ? '' : 's'} of the run` : `The last ${shown.length} of the ${have.toLocaleString('en-US')} instructions kept`}
        <span className="muted"> · of {trace.count.toLocaleString('en-US')} in all, the oldest first; the registers are as each was about to run{on ? ', as of the run\'s last stop' : ''}</span>
        {have > TRACE_SHOWN && <button className="btn small reloc-new" onClick={() => setAll(v => !v)}>{all ? `Show the last ${TRACE_SHOWN}` : `Show all ${have.toLocaleString('en-US')}`}</button>}</div>
      {shown.length > 0 ? (
        <table className="tbl trace-tbl" aria-label="Trace of the run">
          <colgroup><col className="tc-n" /><col className="tc-at" /><col className="tc-ins" /><col className="tc-r" /><col className="tc-r" /><col className="tc-r" /><col className="tc-r" /><col className="tc-p" /><col /></colgroup>
          <thead><tr><th className="tc-num">#</th><th>At</th><th>Instruction</th><th className="reg">A</th><th className="reg">X</th><th className="reg">Y</th><th className="reg">S</th><th>Flags</th><th /></tr></thead><tbody>
          {shown.map((t, i) => {
            // (an instruction of a cartridge's bank is at its bank address: read at the CPU's, with the bank's names)
            const was = before(i), ins = disassembleBytes([t.op, t.b1, t.b2], t.pc % SPACE, t.pc < SPACE ? names : namesIn(Math.floor(t.pc / SPACE)))[0];
            const text = ins?.text ?? '';
            const c = (k: 'a' | 'x' | 'y' | 's') => cx('mono reg', was && was[k] !== t[k] && 'chg');
            const own = inProgram(t.pc), adr = own ? fmt(t.pc) : `$${h4(t.pc)}`, name = names.get(t.pc);
            const last = i === shown.length - 1;
            return (
              <tr key={t.n} ref={last ? end : undefined} className={cx(t.n % 2 === 1 && 'odd', t.irq !== 0 && 'trace-irq', !own && 'trace-out', last && 'trace-last')} onClick={() => { if (own) onNavigate(t.pc); }}>
                <td className="mono tc-num">{t.n.toLocaleString('en-US')}</td>
                <td className="mono" title={name ? `${adr} ${name}` : undefined}>{own ? <button className="addr-link" onClick={e => { e.stopPropagation(); onNavigate(t.pc); }}>{adr}</button> : <span className="trace-adr">{adr}</span>}{name ? <span className="trace-name"> {name}</span> : null}</td>
                <td className="mono" title={text.length > 28 ? text : undefined}>
                  {t.irq ? <span className={cx('trace-tag', t.irq === 2 && 'nmi')} title={`${t.irq === 2 ? 'An NMI' : 'An IRQ'} was taken before this instruction: it is the first of the interrupt's routine`}>{t.irq === 2 ? 'NMI' : 'IRQ'}</span> : null}
                  <TraceIns text={text} ill={ins?.ill ?? false} /></td>
                <td className={c('a')}>{h2(t.a)}</td><td className={c('x')}>{h2(t.x)}</td><td className={c('y')}>{h2(t.y)}</td><td className={c('s')}>{h2(t.s)}</td>
                <td className="mono trace-flags"><TraceFlags p={t.p} was={was ? was.p : null} /></td>
                <td />
              </tr>);
          })}
        </tbody></table>
      ) : <div className="empty small">No instruction has run yet: Step (F8) or Continue (Ctrl+Enter).</div>}
    </div>
  );
}

/**
 * The condition of a breakpoint (spec 13.2c): the expression that must hold for Mimir's debugger to stop there, and
 * every n-th time. The expression is read as it is typed, and what is wrong with it is said; Save keeps it with the
 * breakpoint in the project (the breakpoint is set when it is not), Remove the condition makes it a plain one.
 */
export function BreakCondModal({ addr, name, cond, names, watch, place, onSave, onClose }: {
  addr: Addr; name: string; cond: BreakCond | null; names: ReadonlyMap<string, number>; onSave: (c: BreakCond | null) => void; onClose: () => void;
  /** the breakpoint is on a line of a source (an Assembler project's, `main.asm:12`): said in the address's place,
   *  `name` then what the text says of it (the line, with its address when it has code) */
  place?: string;
  /** the condition is a watchpoint's (spec 13.2f; `name`: its bytes, `$d020-$d021`): what of it stops the run */
  watch?: AccessStop['on'];
}) {
  const [when, setWhen] = useState(cond?.when ?? '');
  const [every, setEvery] = useState(cond?.every && cond.every > 1 ? String(cond.every) : '');
  const read = compileCond(when, names, !!watch);
  const n = every.trim() ? Number(every.trim()) : 1;
  const everyBad = !Number.isInteger(n) || n < 1 || n > 1_000_000_000;
  const error = 'error' in read ? read.error : everyBad ? 'Every: a whole number, 1 or more (1 is every time)' : null;
  const next = error ? null : tidyCond({ when, every: n });
  const go = () => { if (!error) onSave(next); };
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  return (
    <Modal title={watch ? `Watchpoint condition: ${name}` : `Breakpoint condition: ${place ?? `$${h4(addr)}`}`} onClose={onClose}>
      <div className="modal-body merge-range break-cond">
        {watch ? <p className="muted small">Mimir's Debug stops on <span className="mono">{name}</span> {watchOnSentence(watch)} only when this holds. <span className="mono">value</span> is the byte's value ({watch === 'read' ? 'the one about to be read' : watch === 'change' ? 'the new one' : 'the one written, or about to be read'}), <span className="mono">old</span> what it was before the write, <span className="mono">addr</span> the byte's address.{watch === 'write' || watch === 'access' ? ' With an expression, a write stops the run after its instruction: the value it writes is not known before.' : ''}</p>
          : <p className="muted small">Mimir's Debug stops at <span className="mono">{place || name === `$${h4(addr)}` ? name : `${name} ($${h4(addr)})`}</span> only when this holds as the instruction is about to run. A debugger started with Shift+F5 gets the breakpoint without it.</p>}
        <label className="field"><span>Stop when</span><input id="cond-when" className="mono" value={when} spellCheck={false} autoFocus onChange={e => setWhen(e.target.value)} onKeyDown={enter} placeholder={watch ? 'value == $05' : 'a == $20 && x < 3'} aria-invalid={'error' in read} /></label>
        <label className="field"><span>Every</span><input id="cond-every" className="mono" value={every} spellCheck={false} inputMode="numeric" onChange={e => setEvery(e.target.value)} onKeyDown={enter} placeholder="1" aria-invalid={everyBad} /></label>
        {error ? <div className="err-text small" role="alert">{error}</div>
          : <div className="merge-sum"><p className="small">{next ? <>Stops <b>{condText(next)}</b>.</> : watch ? 'No condition: it stops every time.' : 'No condition: it stops every time the run gets there.'}</p></div>}
        <p className="muted small">In the expression: the registers <span className="mono">a x y s p pc</span>, the flags <span className="mono">n v b d i z c</span>, <span className="mono">mem($d012)</span> or <span className="mono">[$d012]</span> for a byte and <span className="mono">word($fb)</span> for two, <span className="mono">raster</span> and <span className="mono">cycle</span> (the whole C64), numbers (<span className="mono">$20 %1010 32</span>) and the program's names; <span className="mono">== != &lt; &lt;= &gt; &gt;= && || ! + - * &amp; | ^ &lt;&lt; &gt;&gt; ( )</span>. Every: the n-th time it holds, counted from when Debug starts.</p>
      </div>
      <div className="modal-foot">
        {cond && <button className="btn" onClick={() => onSave(null)} title={watch ? 'The watchpoint stays, and stops every time' : 'The breakpoint stays, and stops every time'}>Remove the condition</button>}
        <span className="grow" /><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!!error} onClick={go}>Save</button>
      </div>
    </Modal>
  );
}

/** the debugger's tabs in the bottom panel */
export type ReasmDebugTab = 'run' | 'trace' | 'raster' | 'profile';

/**
 * The Debugger tab of the bottom panel (spec 13.2c): what a debugger's run leaves to read, under tabs of its own. Debug
 * run: what ran that the listing does not have as code; Trace: the last instructions; Raster time: each interrupt of a
 * run in the whole C64 on the raster (the Assembler's, spec 10.7); Profile: where the time went, by routine and by
 * instruction (the Assembler's too). They are as of the run's last stop, a few times a second while it goes on, and
 * stay until the next Debug.
 */
export function ReasmDebugTabs({ tab, onTab, seen, findings, profile, on, names: plain, namesIn: plainIn, fmt, nameOf, inProgram, onNavigate, onMarkCode, onRelocate, onMemory, onResetProfile, onUseRun }: {
  tab: ReasmDebugTab; onTab: (t: ReasmDebugTab) => void; seen: ReasmSeen; findings: readonly RunFinding[]; profile: ProfileSummary | null; on: boolean;
  /** `names`: the names by the listing's address (a bank's by its bank address); `namesIn`: those for a space's code,
   *  by the CPU's address; `fmt`: an address of the listing as a row shows it */
  names: ReadonlyMap<Addr, string>; namesIn: (space: number) => ReadonlyMap<Addr, string>; fmt: (a: Addr) => string;
  nameOf: (a: Addr) => string; inProgram: (a: Addr) => boolean; onNavigate: (a: Addr) => void;
  onMarkCode: (f: RunFinding & { kind: 'code' }) => void; onRelocate: (f: RunFinding & { kind: 'copied' }) => void; onMemory: (a: Addr) => void; onResetProfile: (() => void) | null;
  onUseRun?: (() => void) | null;
}) {
  const tabs: [ReasmDebugTab, string, number | null][] = [['run', 'Debug run', findings.length], ['trace', 'Trace', seen.trace?.length ?? 0], ['raster', 'Raster time', seen.raster ? seen.raster.routines.length : null], ['profile', 'Profile', null]];
  const shown = tabs.some(([k]) => k === tab) ? tab : 'run';
  const mem = seen.p.check.mem;
  const onScreens = (n: ReadonlyMap<Addr, string>) => (n instanceof DebugNames ? n.onScreens(seen.screens) : n);
  const names = onScreens(plain), namesIn = (space: number) => onScreens(plainIn(space));
  const goLine = (_file: string, line: number) => onNavigate(profileAddrOf(line));
  const showText = (_file: string, line: number) => `Show ${nameOf(profileAddrOf(line))} in the listing`;
  return (
    <div className="reasm-dbg-tabs">
      <div className="tabs small reasm-dbg-tablist" role="tablist" aria-label="The debugger's run">
        {tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={shown === k} className={cx('tab', shown === k && 'on')} onClick={() => onTab(k)}>{label}{n != null && <span className="count">{n}</span>}</button>)}
      </div>
      {shown === 'run' && <ReasmRunPanel findings={findings} on={on} nameOf={nameOf} fmt={fmt} onNavigate={onNavigate} onMarkCode={onMarkCode} onRelocate={onRelocate} onMemory={onMemory} onUseRun={onUseRun} />}
      {shown === 'trace' && (seen.trace ? <ReasmTracePanel trace={seen.trace} n={seen.n} on={on} names={names} namesIn={namesIn} fmt={fmt} inProgram={inProgram} onNavigate={onNavigate} /> : <div className="empty small">This run kept no trace.</div>)}
      {shown === 'raster' && (seen.raster
        ? <RasterPane view={{ summary: seen.raster, live: seen.running, name: a => names.get(a) ?? null, lineOf: a => (inProgram(a) ? { file: nameOf(a), line: profileLineOf(a) } : null), showText }} onGo={goLine} />
        : <div className="empty small">Raster time is measured in the whole C64: the arrow beside Debug picks what Debug runs in. Each interrupt's routine then shows here with the raster lines and the cycles it takes.</div>)}
      {shown === 'profile' && (profile
        ? <ProfilePane heat={null} onHeat={() => { }} onGo={goLine} view={{
          summary: profile, live: seen.running, seconds: seen.seconds, onReset: on ? onResetProfile : null, lineHead: 'Instruction', showText,
          lineLabel: (_f, line) => fmt(profileAddrOf(line)),
          code: (_f, line) => { const a = profileAddrOf(line); return disassembleBytes([mem[a], mem[a + 1] ?? 0, mem[a + 2] ?? 0], a % SPACE, a < SPACE ? names : namesIn(Math.floor(a / SPACE)))[0]?.text ?? ''; },
        }} />
        : <div className="empty small">Nothing was counted in this run.</div>)}
    </div>
  );
}
