/* What the Cheats tab keeps while the window is open (spec 13.2d): the search of the memory as it stands, the address
 * looked at, the code read and its scan, and the writes of the run that the debugger notes as it goes (cheatWrites:
 * ReasmDebug gives it the CPU before each instruction while bytes are watched). Kept apart from the tab, so that it
 * is all there when the tab is come back to. */
import { create } from 'zustand';
import { CheatSearch, CheatWrites, type Addr, type CheatScan, type CheatTestHow } from '@mimir/core';

/** the writes of the run to the watched bytes: the search's bytes when few are left, and the address looked at */
export const cheatWrites = new CheatWrites();

/** how many bytes left by the search are watched for writes at most (each instruction of the run is then read for
 *  what it writes) */
export const CHEAT_WATCH_MOST = 64;

interface CheatRun {
  search: CheatSearch;
  /** the address looked at (the code that writes it, the recipes); null: none */
  sel: Addr | null;
  /** the test and the value of the search form */
  how: CheatTestHow; value: string;
  /** the code read (cheatCode) and its scan, and what they were read from: a run's memory, or the listing */
  code: Uint8Array | null; scan: CheatScan | null; from: 'run' | 'listing' | null;
  /** what the search belongs to: the run's machine (null: none) */
  of: object | null;
  /** counts up with each change of the search, so that what shows it is drawn again */
  n: number;
}

export const useCheatRun = create<CheatRun>(() => ({ search: new CheatSearch(), sel: null, how: 'shown', value: '', code: null, scan: null, from: null, of: null, n: 0 }));

/** the search and what was read are as new: another run, or another program in the window */
export function cheatRunReset(of: object | null): void {
  cheatWrites.watch([]); cheatWrites.clear();
  useCheatRun.setState(s => ({ search: new CheatSearch(), sel: null, how: 'shown', code: null, scan: null, from: null, of, n: s.n + 1 }));
}

/** the bytes the run notes the writes of: the address looked at, and what the search has left when that is few */
export function cheatWatchNow(): void {
  const { search, sel } = useCheatRun.getState(), at = new Set<Addr>();
  if (sel != null) at.add(sel);
  if (search.started && search.count <= CHEAT_WATCH_MOST) for (const h of search.list(CHEAT_WATCH_MOST)) at.add(h.addr);
  cheatWrites.watch(at);
}
