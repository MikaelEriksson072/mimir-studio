/* A cartridge as an Assembler project's result (spec 10.7, Cartridge): what the Assembler tab works out of it
 * (components/useCartWork.ts: what is in which bank, what is wrong with it, the .crt) for the tab Cartridge to show, and
 * what that tab asks of it. It is worked out in a worker. */
import { create } from 'zustand';
import type { AsmCheck, CartBytes, CartName, CartPlan, CartProfileKey, CartProject } from '@mimir/core';
import type { PartChoice, PartOutput } from '../components/PartsView';
import type { CartAsk, CartTold } from '../workers/cart.worker';

/** how a cartridge that is made is started: not at all, in VICE, in Mimir's C64 (going on, or stopped where the program
 *  starts), on a C64 Ultimate */
export type CartThen = 'none' | 'vice' | 'mimir' | 'debug' | 'ultimate';

interface CartActs {
  /** the cartridge made with the project's assembler, written in the folder, and started */
  build: (then: CartThen) => Promise<void>;
  /** the project's program made a cartridge */
  begin: (profile: CartProfileKey) => Promise<void>;
  /** files from elsewhere copied into the folder: their paths there */
  takeIn: (files: readonly { name: string; bytes: Uint8Array }[]) => Promise<string[]>;
  /** the line that imports the names and the macros, at the top of the main source */
  importMacros: () => void;
  /** built, and saved elsewhere */
  save: () => Promise<void>;
}
interface CartState {
  /** what the cartridge comes to, and of which settings that is (they may have changed since) */
  plan: CartPlan | null; of: CartProject | null;
  making: boolean;
  /** the folder's files, and those the sources write */
  files: readonly PartChoice[]; outputs: readonly PartOutput[];
  /** the main source, and whether it imports the file with the names and the macros, or has no use for it */
  main: string | null; imported: boolean;
  /** the names the sources can use (LEVEL1_AT, PART2_show): also those that are not in the file, for nobody uses them yet */
  names: ReadonlyMap<string, CartName>;
  /** those the sources use */
  uses: readonly string[];
  /** the sources beside the program that run where they lie in the cartridge, as they are assembled */
  rom: readonly AsmCheck[];
  /** what goes on (a build), and the cartridge made last */
  busy: string | null; built: string | null;
  debugging: boolean;
  acts: CartActs | null;
}
const EMPTY: CartState = { plan: null, of: null, making: false, files: [], outputs: [], main: null, imported: true, names: new Map(), uses: [], rom: [], busy: null, built: null, debugging: false, acts: null };
export const useCart = create<CartState>(() => EMPTY);
export const cartGone = () => useCart.setState(EMPTY, true);

/* ---- the worker ---- */
let worker: Worker | null = null, count = 0;
const waits = new Map<number, { done: (p: CartPlan) => void; no: (e: Error) => void }>();
/** what a cartridge project comes to; `files`: what each path of it is read as */
export function makeCart(p: CartProject, files: [string, CartBytes][]): Promise<CartPlan> {
  if (!worker) {
    const w = worker = new Worker(new URL('../workers/cart.worker.ts', import.meta.url), { type: 'module', name: 'mimir-cartridge' });
    w.onmessage = (e: MessageEvent<CartTold>) => {
      const m = e.data, x = waits.get(m.n);
      waits.delete(m.n);
      if ('plan' in m) x?.done(m.plan); else x?.no(new Error(m.error));
    };
    w.onerror = e => { for (const x of waits.values()) x.no(new Error(e.message || 'the worker stopped')); waits.clear(); w.terminate(); worker = null; };
  }
  const n = ++count, w = worker;
  return new Promise((done, no) => { waits.set(n, { done, no }); w.postMessage({ n, p, files } satisfies CartAsk); });
}
