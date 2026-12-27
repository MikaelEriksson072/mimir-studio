/* What changed in a song (spec 10.10), for the tracker's worker: it plays while the song is edited, and is told only
 * the parts that are new. What did not change stays the same object there, which is how the engine knows that a note
 * that sounds has not been touched, and a sample is not sent again for each note written. */
import type { TrkSong } from './song';

const LISTS = ['instruments', 'samples', 'patterns', 'scenes'] as const;
type ListKey = typeof LISTS[number];
/** a list as it is now: each a number (that one of the list before) or what is new */
type ListPatch = (number | { v: unknown })[];
export interface TrkPatch { set: Partial<TrkSong>; lists: Partial<Record<ListKey, ListPatch>> }

export function trkPatch(was: TrkSong, now: TrkSong): TrkPatch {
  const p: TrkPatch = { set: {}, lists: {} };
  for (const k of Object.keys(now) as (keyof TrkSong)[]) {
    if (was[k] === now[k]) continue;
    if (!(LISTS as readonly string[]).includes(k)) { (p.set as Record<string, unknown>)[k] = now[k]; continue; }
    const a = was[k as ListKey] as readonly unknown[], at = new Map(a.map((x, i) => [x, i]));
    p.lists[k as ListKey] = (now[k as ListKey] as readonly unknown[]).map((x, i) => (a[i] === x ? i : at.get(x) ?? { v: x }));
  }
  return p;
}
/** a thing that came as a copy, with the parts of it that are as they were the same objects again */
function kept<T>(was: T, now: T): T {
  if (JSON.stringify(was) === JSON.stringify(now)) return was;
  if (!was || !now || typeof was !== 'object' || typeof now !== 'object' || Array.isArray(now)) return now;
  const out = { ...now };
  for (const k of Object.keys(now) as (keyof T)[]) out[k] = kept(was[k], now[k]);
  return out;
}
export function trkPatched(was: TrkSong, p: TrkPatch): TrkSong {
  const s: TrkSong = { ...was, ...p.set };
  for (const k of LISTS) { const l = p.lists[k]; if (l) (s as unknown as Record<string, unknown>)[k] = l.map(x => (typeof x === 'number' ? (was[k] as readonly unknown[])[x] : x.v)); }
  // (an instrument is changed by its handles while it sounds: only the curve that was drawn is new. And the movements of a
  // pattern are written while its notes sound: its rows are the same ones still)
  if (p.lists.instruments) s.instruments = s.instruments.map((x, i) => (typeof p.lists.instruments![i] === 'number' || !was.instruments[i] ? x : kept(was.instruments[i], x)));
  if (p.lists.patterns) s.patterns = s.patterns.map((x, i) => (typeof p.lists.patterns![i] === 'number' || !was.patterns[i] || !(x.moves || was.patterns[i].moves) ? x : kept(was.patterns[i], x)));
  return s;
}
