/* What the Cheats tab keeps while the window is open (spec 13.2d): the search of the memory as it stands, the address
 * looked at, the code read and its scan, and the writes of the run that the debugger notes as it goes (cheatWrites:
 * ReasmDebug gives it the CPU before each instruction while bytes are watched). Kept apart from the tab, so that it
 * is all there when the tab is come back to. */
import { create } from 'zustand';
import { CheatSearch, CheatWrites, cheatHitBytes, type Addr, type CheatScan, type CheatTestHow } from '@mimir/core';

/** the writes of the run to the watched bytes: the search's bytes when few are left, and the address looked at */
export const cheatWrites = new CheatWrites();

/** how many bytes (pairs, of a search for 16 bits) left by the search are watched for writes at most (each instruction
 *  of the run is then read for what it writes) */
export const CHEAT_WATCH_MOST = 64;

/** a value of two bytes: where its low byte is, and its high one */
export interface CheatPair { lo: Addr; hi: Addr }

interface CheatRun {
  search: CheatSearch;
  /** what the search form searches for: bytes, or values of 16 bits (pairs of bytes). The search has it from its start */
  size: 1 | 2;
  /** the address looked at (the code that writes it, the recipes); null: none */
  sel: Addr | null;
  /** the value of two bytes the address looked at is a byte of (a pair the search left); null: a byte by itself */
  pair: CheatPair | null;
  /** the test and the value of the search form */
  how: CheatTestHow; value: string;
  /** the code read (cheatCode) and its scan, and what they were read from: a run's memory, or the listing */
  code: Uint8Array | null; scan: CheatScan | null; from: 'run' | 'listing' | null;
  /** what the search belongs to: the run's machine (null: none) */
  of: object | null;
  /** counts up with each change of the search, so that what shows it is drawn again */
  n: number;
}

export const useCheatRun = create<CheatRun>(() => ({ search: new CheatSearch(), size: 1, sel: null, pair: null, how: 'shown', value: '', code: null, scan: null, from: null, of: null, n: 0 }));

/** the search and what was read are as new: another run, or another program in the window (the size searched for is
 *  kept) */
export function cheatRunReset(of: object | null): void {
  cheatWrites.watch([]); cheatWrites.clear();
  useCheatRun.setState(s => ({ search: new CheatSearch(0, 0x10000, s.size), sel: null, pair: null, how: 'shown', code: null, scan: null, from: null, of, n: s.n + 1 }));
}

/** the size the next search is for (a search that has started keeps its own: it is started over) */
export function cheatRunSize(size: 1 | 2): void {
  useCheatRun.setState(s => ({ size, search: new CheatSearch(0, 0x10000, size), how: 'shown', n: s.n + 1 }));
  cheatWatchNow();
}

/** the bytes the run notes the writes of: the address looked at (both bytes of a value of two), and what the search
 *  has left when that is few */
export function cheatWatchNow(): void {
  const { search, sel, pair } = useCheatRun.getState(), at = new Set<Addr>();
  if (sel != null) at.add(sel);
  if (pair) { at.add(pair.lo); at.add(pair.hi); }
  if (search.started && search.count <= CHEAT_WATCH_MOST) for (const h of search.list(CHEAT_WATCH_MOST)) for (const a of cheatHitBytes(h)) at.add(a);
  cheatWrites.watch(at);
}
