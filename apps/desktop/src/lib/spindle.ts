/* Spindle in an Assembler project (spec 10.7): what the Assembler tab works out of the project's loads (components/
 * useSpindleWork.ts: their bytes, what is wrong with them, the disks they make) for the tab Spindle to show, and what that
 * tab asks of it. The disks are made in a worker. */
import { create } from 'zustand';
import type { Addr, Roms, SpindleLoadTime, SpindlePlan } from '@mimir/core';
import type { SpindleAsk, SpindleMade, SpindleTold } from '../workers/spindle.worker';

export type { SpindleMade };
/** how a disk that is made is started: not at all, in VICE, in Mimir's C64 (going on, or stopped at the program's first
 *  instruction), on a C64 Ultimate */
export type SpindleThen = 'none' | 'vice' | 'mimir' | 'debug' | 'ultimate';

/** a disk with which of the project's loads each of its own is (the list may have changed since it was made) */
export type SpindleShown = SpindleMade & { of: readonly number[] };
export interface SpindleSideWork {
  plan: SpindlePlan;
  /** the disk of the loads as they are now (null: not made yet, or it cannot be), and one from before while it is made */
  made: SpindleShown | null; old: SpindleShown | null;
}
/** a file of the folder that a load can have */
export interface SpindleChoice { path: string; size: number; source: boolean }
export interface SpindleOutput { name: string; type: string; size: number; at: Addr | null }

interface SpindleActs {
  /** the disks made with the project's assembler, written in the folder, the first side's started */
  build: (then: SpindleThen) => Promise<void>;
  /** Spindle put in the project: around its program, or an example of two parts in files of its own */
  begin: (how: 'mine' | 'demo') => Promise<void>;
  /** files from elsewhere copied into the folder: their paths there */
  takeIn: (files: readonly { name: string; bytes: Uint8Array }[]) => Promise<string[]>;
  /** a file of the project read (for a script of spin's) */
  text: (path: string) => string | null;
  /** the line that imports the macros, at the top of the main source */
  importMacros: () => void;
  /** a side's disk in the drive of the C64 being debugged */
  putIn: (side: number) => void;
  /** a disk shown in the C64's directory, or saved elsewhere */
  save: (side: number) => Promise<void>;
}
interface SpindleState {
  sides: readonly SpindleSideWork[];
  making: boolean;
  /** the folder's files, and those the sources write */
  files: readonly SpindleChoice[]; outputs: readonly SpindleOutput[];
  /** the main source, whether it imports the macros' file, and what in the sources does not go with Spindle */
  main: string | null; imported: boolean;
  source: readonly { file: string; line: number; text: string }[];
  /** what goes on (a build), and the disks made last */
  busy: string | null;
  built: { side: number; path: string }[];
  debugging: boolean;
  /** the loads' times: of which image, one by one as they are measured */
  times: { of: Uint8Array; list: SpindleLoadTime[]; going: boolean; error: string | null } | null;
  acts: SpindleActs | null;
}
const EMPTY: SpindleState = { sides: [], making: false, files: [], outputs: [], main: null, imported: false, source: [], busy: null, built: [], debugging: false, times: null, acts: null };
export const useSpindle = create<SpindleState>(() => EMPTY);
export const spindleGone = () => { stopTimes(); useSpindle.setState(EMPTY, true); };

/* ---- the worker ---- */
let worker: Worker | null = null, count = 0;
const waits = new Map<number, { done: (m: SpindleMade) => void; no: (e: Error) => void }>();
/** a disk made; the ones asked for are made in their order */
export function makeSpindle(disk: NonNullable<SpindlePlan['disk']>, dos: { path: string; bytes: Uint8Array }[]): Promise<SpindleMade> {
  if (!worker) {
    const w = worker = new Worker(new URL('../workers/spindle.worker.ts', import.meta.url), { type: 'module', name: 'mimir-spindle' });
    w.onmessage = (e: MessageEvent<SpindleTold>) => {
      const m = e.data, x = waits.get(m.n);
      waits.delete(m.n);
      if (m.t === 'disk') x?.done(m.made); else if (m.t === 'failed') x?.no(new Error(m.error));
    };
    w.onerror = e => { for (const x of waits.values()) x.no(new Error(e.message || 'the worker stopped')); waits.clear(); w.terminate(); worker = null; };
  }
  const n = ++count, w = worker;
  return new Promise((done, no) => { waits.set(n, { done, no }); w.postMessage({ op: 'disk', n, disk, dos } satisfies SpindleAsk); });
}

let timer: Worker | null = null;
export function stopTimes(): void {
  timer?.terminate(); timer = null;
  useSpindle.setState(s => (s.times?.going ? { times: { ...s.times, going: false } } : {}));
}
/** the loads of a disk timed in Mimir's C64, one after the other (useSpindle's `times`) */
export function timeSpindle(image: Uint8Array, roms: Roms, resident: number, entry: Addr, of: readonly number[]): void {
  stopTimes();
  const w = timer = new Worker(new URL('../workers/spindle.worker.ts', import.meta.url), { type: 'module', name: 'mimir-spindle' });
  useSpindle.setState({ times: { of: image, list: [], going: true, error: null } });
  const over = (error: string | null) => { if (timer !== w) return; w.terminate(); timer = null; useSpindle.setState(s => (s.times ? { times: { ...s.times, going: false, error } } : {})); };
  w.onmessage = (e: MessageEvent<SpindleTold>) => {
    if (timer !== w) return;
    const m = e.data;
    if (m.t === 'time' && m.time.cycles == null) over(`load ${(of[m.i] ?? m.i) + 1} was not done in a minute of the C64's time`);
    else if (m.t === 'time') useSpindle.setState(s => (s.times ? { times: { ...s.times, list: [...s.times.list, m.time] } } : {}));
    else over(m.t === 'failed' ? m.error : null);
  };
  w.onerror = e => over(e.message || 'the worker stopped');
  w.postMessage({ op: 'times', n: 0, image, roms, resident, entry, loads: of.length } satisfies SpindleAsk);
}
