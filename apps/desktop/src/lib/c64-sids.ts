/* The SIDs of Mimir's C64 as the Sound box has them (spec 13.2m): which ones the C64 that runs has, or the next start
 * gets, and what is said of them. */
import { pickedSids, viceArgsWithSids, type SidsPick } from '@mimir/core';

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

/** where VICE has its second SID and its third until it is told otherwise (Sid2AddressStart, Sid3AddressStart) */
const VICE_SIDS = [0xde00, 0xdf00];
/** what is set in VICE's own window (Settings → Audio → SID in VICE 3.10) for SIDs besides the C64's own: how many extra
 *  ones, and each one's name there and address, with where VICE has it at first when that is another place */
export const viceSidSettings = (more: readonly number[]): { extra: number; at: { name: string; address: string; first: string | null }[] } =>
  ({ extra: more.length, at: more.map((a, i) => ({ name: `SID #${i + 2}`, address: upper(a), first: VICE_SIDS[i] === a ? null : upper(VICE_SIDS[i]) })) });
/** what is heard of music for more SIDs in a C64 without them: below $d800 they are the first one again, and all is played
 *  on that one; at $de00 and up there is nothing */
export const withoutSids = (more: readonly number[]): string =>
  (more.some(a => a < 0xd800) ? 'all the voices play on one SID, and it sounds wrong' : `what ${more.length > 1 ? 'the other SIDs play' : 'the second SID plays'} is not heard`);
/** what a release as a cartridge does with music for a SID at $de00-$deff, where the cartridge has its register too (core
 *  programCartridge's Magic Desk; null: no SID is there, and all is well). Tried in VICE 3.10: silent with the music at
 *  $8000, right with BASIC's ROM out, and right with the second SID at $d420 or $df00. */
export const cartridgeSays = (more: readonly number[]): string | null => {
  const a = more.find(x => x >= 0xde00 && x < 0xdf00);
  return a == null ? null : `The cartridge's own register is at $DE00–$DEFF, and the music has a SID there (${upper(a)}): as it plays, the cartridge's ROM comes in at $8000–$9FFF. If the program has something there, turn BASIC's ROM off in it ($01 = $36), or give that SID another address.`;
};
/** which SIDs a VICE that Mimir starts has: those the music is for, or what the user's own arguments (Settings') say */
export const viceStartSays = (more: readonly number[], viceArgs: string): string =>
  (viceArgsWithSids(viceArgs, more) !== viceArgs.trim() ? 'Started from here, VICE has them.' : 'Started from here, VICE has the SIDs your Extra VICE arguments say (Settings → Toolchain).');

/** the line under the choice of SIDs */
export function sidsSay(s: ScreenSids, pick: SidsPick): string {
  const next = pickedSids(pick) ?? s.music;
  if (s.now && !same(s.now, next)) return `From the next start: ${sidsNamed(next)}. The C64 that runs has ${sidsNamed(s.now)}`;
  const lacks = s.music.filter(a => !next.includes(a));
  if (lacks.length) return `${sidsNamed(next)}: the music is for ${sidsNamed(s.music)}, and what it plays there is not heard as it was made`;
  return next.length === 2 ? `${sidsNamed(next)}: to the left, to the right and in the middle` : next.length ? `${sidsNamed(next)}: the first is heard to the left, the second to the right` : `${sidsNamed(next)}, as in a C64`;
}
