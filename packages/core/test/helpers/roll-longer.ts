/* A step of the length in SidTracker's piano roll, as the app does it (lib/tracker-roll.ts), for the tests of the roll. */
import { trkBlocks, trkMoveBlocks, type TrkMoved, type TrkRolled, type TrkRollIn } from '../../src/tracker/roll';
import type { TrkRow } from '../../src/tracker/song';

/** each of the blocks so many rows longer than it is heard, and moved: past the end it is open, and one that is open does not get longer */
export const longer = (r: readonly TrkRow[], at: readonly number[], n: number, how: TrkRollIn = {}, m: TrkMoved = {}): TrkRolled => trkMoveBlocks(r, at, { ...m, long: trkBlocks(r, how).filter(b => at.includes(b.row)).map(b => {
  const stop = Math.min(r.length, how.played ?? r.length), most = (b.row < stop ? stop : r.length) - b.row, to = Math.max(1, Math.ceil(Math.min(b.heard, most) - 1e-9) + n);
  return !n || (b.open && n > 0) ? null : { rows: Math.min(to, most), open: to > most };
}) }, how);
