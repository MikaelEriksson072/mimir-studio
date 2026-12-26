/* The SIDs of Mimir's C64 as the Sound box has them (spec 13.2m): which ones the C64 that runs has, or the next start
 * gets, and what is said of them. */
import { pickedSids, type SidsPick } from '@mimir/core';

/** what a whole C64 has besides the SID at $D400: the one that runs (null: none does), and what its program's music is for */
export interface ScreenSids { now: readonly number[] | null; music: readonly number[] }

const upper = (a: number) => `$${a.toString(16).toUpperCase()}`;
/** SIDs in words, the first with them: "$D400 and $D420" */
export const sidsNamed = (more: readonly number[]): string => {
  const all = [0xd400, ...more].map(upper);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : `${all[0]} alone`;
};
/** what is said of a .sid that is for more SIDs than one: "for two SIDs, $D400 and $D420"; '': it is for one */
export const tuneSidsText = (sids: readonly { address: number }[]): string =>
  (sids.length > 1 ? `for ${sids.length === 2 ? 'two' : 'three'} SIDs, ${sidsNamed(sids.slice(1).map(s => s.address))}` : '');
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** the line under the choice of SIDs */
export function sidsSay(s: ScreenSids, pick: SidsPick): string {
  const next = pickedSids(pick) ?? s.music;
  if (s.now && !same(s.now, next)) return `From the next start: ${sidsNamed(next)}. The C64 that runs has ${sidsNamed(s.now)}`;
  const lacks = s.music.filter(a => !next.includes(a));
  if (lacks.length) return `${sidsNamed(next)}: the music is for ${sidsNamed(s.music)}, and what it plays there is not heard as it was made`;
  return next.length === 2 ? `${sidsNamed(next)}: to the left, to the right and in the middle` : next.length ? `${sidsNamed(next)}: the first is heard to the left, the second to the right` : `${sidsNamed(next)}, as in a C64`;
}
