/* A set as it is recorded live (spec 10.10), until it is made into scenes (take.ts). The song can be changed while it is
 * played and before it is taken in: a pattern or an instrument that is moved in its list, or taken out by Clean up, has
 * another number then, or none. The rows follow: what was played stays with its own pattern and instrument, and an
 * instrument that is gone from the song is kept with the set, and is put back with its scenes. */
import { patternNow, type TrkTaken } from './engine';
import type { TrkMoved } from './moves-record';
import { trkTakeResult, type TrkTakeOptions, type TrkTakeResult } from './take';
import { INSTRUMENTS_MAX, SAMPLES_MAX, type TrkInstrument, type TrkSample, type TrkSong } from './song';

/** a key as it was pressed (`note` as it sounded, 1-96) or let go (NOTE_OFF; 0: nothing sounded of it any more), and the
 *  row of the set it belongs to; `digi`: on the samples' channel */
export interface TrkHand { row: number; ch: number; note: number; ins: number; digi?: boolean }
/** The rows of a set, the keys that were played, and what was turned, at the set's own rows; and the instruments and samples
 *  it uses that the song has no more: in the rows they are the numbers from GONE on. */
export interface TrkSet { rows: TrkTaken[][]; hand: TrkHand[]; turned: TrkMoved[]; instruments: TrkInstrument[]; samples: TrkSample[] }
export const newSet = (): TrkSet => ({ rows: [], hand: [], turned: [], instruments: [], samples: [] });
const GONE = 256;

/** where each thing of a list is in the list as it is now (-1: it is gone; one that was changed is where it was) */
const places = <T>(was: readonly T[], now: readonly T[]): number[] | null => {
  if (was === now) return null;
  const old = new Set(was), at = was.map((x, i) => (now[i] === x ? i : now.indexOf(x) >= 0 ? now.indexOf(x) : i < now.length && !old.has(now[i]) ? i : -1));
  return at.every((k, i) => k === i) ? null : at;
};

/** The set with the numbers of the song as it is now (`was`: the song its numbers are of; the same set when none moved). */
export function trkSetMoved(set: TrkSet, was: TrkSong, now: TrkSong): TrkSet {
  if (was === now) return set;
  const instruments = [...set.instruments], samples = [...set.samples];
  const ins = places(was.instruments, now.instruments), smp = places(was.samples, now.samples);
  const number = (n: number, digi: boolean): number => {
    const at = digi ? smp : ins;
    if (!n || n >= GONE || !at || at[n - 1] === undefined) return n;
    if (at[n - 1] >= 0) return at[n - 1] + 1;
    const x = (digi ? was.samples : was.instruments)[n - 1], all: (TrkInstrument | TrkSample)[] = digi ? samples : instruments;
    let k = all.indexOf(x);
    if (k < 0) k = all.push(x) - 1;
    return GONE + k;
  };
  const voices = was.patterns === now.patterns ? null : was.patterns.map((_, k) => patternNow(was, now, k, false)), digis = voices && was.patterns.map((_, k) => patternNow(was, now, k, true));
  const moved = !!voices && [voices, digis!].some(a => a.some((k, i) => k !== i));
  if (!ins && !smp && !moved) return set;
  const row = (x: TrkTaken, digi: boolean): TrkTaken => {
    const p = x.cell?.pattern ?? -1, to = p >= 0 && moved ? (digi ? digis! : voices!)[p] ?? -1 : p, n = number(x.played.ins, digi);
    if (to === p && n === x.played.ins) return x;
    // (a pattern that is gone: the cell stays, as it says how the notes were moved)
    return { ...x, cell: x.cell && to !== p ? { ...x.cell, pattern: to } : x.cell, played: n === x.played.ins ? x.played : { ...x.played, ins: n } };
  };
  const rows = set.rows.map(r => { const m = r.map((x, ch) => row(x, ch === r.length - 1)); return m.every((x, i) => x === r[i]) ? r : m; });
  return { rows, turned: set.turned, hand: set.hand.map(h => { const n = number(h.ins, !!h.digi); return n === h.ins ? h : { ...h, ins: n }; }), instruments, samples };
}

/** The set as scenes of the song, with the instruments and samples it needs that are gone put back in their lists.
 *  `without`: how many of them there was no room for (their notes have the first one). */
export function trkSetResult(song: TrkSong, set: TrkSet, how?: TrkTakeOptions): TrkTakeResult & { without: number } {
  const opts = { ...how, turned: set.turned };
  const used = [new Set<number>(), new Set<number>()];
  for (const r of set.rows) r.forEach((x, ch) => { if (x.played.ins >= GONE) used[ch === r.length - 1 ? 1 : 0].add(x.played.ins - GONE); });
  if (!used[0].size && !used[1].size) return { ...trkTakeResult(song, set.rows, opts), without: 0 };
  let without = 0;
  const back = <T>(list: readonly T[], gone: readonly T[], which: Set<number>, most: number) => {
    const all = [...list], to = new Map<number, number>();
    for (const k of which) {
      let at = all.indexOf(gone[k]);
      if (at < 0 && all.length < most) at = all.push(gone[k]) - 1;
      if (at < 0) without++;
      to.set(GONE + k, Math.max(0, at) + 1);
    }
    return { all, to };
  };
  const i = back(song.instruments, set.instruments, used[0], INSTRUMENTS_MAX), s = back(song.samples, set.samples, used[1], SAMPLES_MAX);
  const rows = set.rows.map(r => r.map((x, ch) => { const n = (ch === r.length - 1 ? s : i).to.get(x.played.ins); return n ? { ...x, played: { ...x.played, ins: n } } : x; }));
  const r = trkTakeResult({ ...song, instruments: i.all, samples: s.all }, rows, opts);
  return { ...r, without, ...(r.scenes ? {} : { song }) };
}
