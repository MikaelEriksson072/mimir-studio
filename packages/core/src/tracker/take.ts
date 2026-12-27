/* A live set made into a song (spec 10.10). The engine writes down what each channel played, a row at a time
 * (TrkEngine.take); here those rows become scenes that play the same again: the same notes on the same rows, and so the
 * same registers after every frame.
 *
 * Where a scene may begin: at a bar, counted from where the set begins, and where a channel's clip changes and the bars
 * after that. Of all ways to cut the set there the cheapest is taken: a scene costs something, a pattern that has to be
 * made costs more, and a channel that plays a pattern of the song from its first row, or nothing, costs nothing. That
 * gives few scenes, with the song's own patterns in them. What is left (rows held in a loop, a clip that is in the
 * middle of its pattern when the scene begins) is written out as new patterns, each only once.
 *
 * With `bars` the scenes are whole bars, those the set was played in: a set begun or ended inside a bar, or stopped in
 * one and started again, has the rows that are missing of it, silent, and scenes begin at the bars alone. So a scene of
 * it started as a clip is in step with the others.
 *
 * What the patterns move (moves.ts) is in the rows as it was then, and what was turned by hand comes beside them, at the
 * take's own rows (`turned`): the new patterns have the one with the other over it. A pattern of the song is played as it
 * is only where nothing was turned.
 *
 * The engine's take has not the notes played by hand (the app puts them in: its lib/tracker-take.ts), and not what was
 * done by hand to the speed.
 */
import { ROW_PARTS, trkClearMoves, trkIsFilterMove, trkLaidMoves, TRK_MOVE_KINDS, trkMovesPart, trkMovesText, trkPutMoves, trkSameMoves, type TrkMoves } from './moves';
import type { TrkMoved } from './moves-record';
import { emptyRow, isEmptyRow, NOTE_MAX, NOTE_OFF, PATTERN_ROWS_MAX, PATTERNS_MAX, SCENE_ROWS_MAX, SCENES_MAX, trkChannels, trkShared, trkWithMoves, type TrkCell, type TrkPattern, type TrkRow, type TrkScene, type TrkSong } from './song';
import type { TrkTaken } from './engine';

/** `name`: what the scenes are called, with a number after it. `keep`: the song's scenes stay, and the set comes after
 *  them (else it is the whole arrangement; the song's patterns stay either way). `bars`: whole bars. `turned`: what was
 *  turned by hand, in this order, each channel's rows of the take as one long pattern. */
export interface TrkTakeOptions { name?: string; keep?: boolean; bars?: boolean; turned?: readonly TrkMoved[] }
/** the song, how many scenes and patterns are new in it, the rows of the set that are in it, and those there was no
 *  room for (a song has at most 200 scenes and 200 patterns) */
export interface TrkTakeResult { song: TrkSong; scenes: number; patterns: number; rows: number; lost: number }

/** A row as it sounded: `base` the note with all it was moved by (0-127), NONE or OFF; `moves`: what was moved in it, in
 *  words ('': nothing). */
interface Heard { base: number; ins: number; cmd: number; arg: number; moves: string }
const NONE = -1, OFF = -2;
const SILENT: Heard = { base: NONE, ins: 0, cmd: 0, arg: 0, moves: '' };

const same = (a: Heard, b: Heard) => a.base === b.base && a.ins === b.ins && a.cmd === b.cmd && a.arg === b.arg && a.moves === b.moves;
/** nothing is played in it (it can be moved all the same) */
const nothing = (h: Heard) => h.base === NONE && !h.ins && !h.cmd;
const lone = (h: Heard) => h.base === OFF && !h.ins && !h.cmd;

/** what a channel played, whether a note of it may sound before each row, where it was, and what was moved in all of it */
interface Track { heard: Heard[]; on: Uint8Array; cells: (TrkCell | null)[]; rows: number[]; moved: Int8Array; moves: TrkMoves | undefined }

// ---- what was moved ---------------------------------------------------------------------------------------------------
const known = new WeakMap<TrkMoves, string[]>();
/** what is moved in a row of a pattern, in words ('': nothing) */
function movesIn(m: TrkMoves | undefined, row: number): string {
  if (!m) return '';
  let all = known.get(m);
  if (!all) known.set(m, all = []);
  if (all[row] !== undefined) return all[row];
  const x = trkMovesPart(m, row * ROW_PARTS, (row + 1) * ROW_PARTS);
  return all[row] = x ? JSON.stringify(trkMovesText(x)) : '';
}
const NOT_FILTER = TRK_MOVE_KINDS.filter(k => !trkIsFilterMove(k));
const filters = new WeakMap<TrkMoves, TrkMoves | undefined>();
/** a pattern's movements of the filter alone */
function filterOnly(m: TrkMoves): TrkMoves | undefined { if (!filters.has(m)) filters.set(m, trkClearMoves(m, -Infinity, Infinity, NOT_FILTER)); return filters.get(m); }
/** All that was moved on a voice, at the rows of the take as it is now (`from`: which row of it as it was each was, -1: none):
 *  what its patterns had there, and over that what was turned by hand (`by`). In `heard` each row has its own of it. */
function trackMoves(t: Track, row: (r: number) => TrkTaken | undefined, from: readonly number[], by: readonly TrkMoved[]): void {
  const n = from.length, hand = new Uint8Array(n), pieces: { at: number; moves: TrkMoves | undefined }[] = [];
  for (let r = 0; r < n;) {
    const x = row(r), m = x?.moved, first = r++;
    if (!x || !m) continue;
    while (r < n) { const y = row(r), next = y?.moved; if (!next || next.row !== m.row + r - first || (next.of !== m.of && movesIn(next.of, next.row) !== movesIn(m.of, next.row)) || !!y!.quiet !== !!x.quiet) break; r++; }
    // (a voice that was not heard moves the filter all the same)
    pieces.push({ at: first * ROW_PARTS, moves: trkMovesPart(x.quiet ? filterOnly(m.of) : m.of, m.row * ROW_PARTS, (m.row + r - first) * ROW_PARTS) });
  }
  let all = trkLaidMoves(pieces);
  if (by.length) for (let r = 0; r < n;) {
    const first = r++;
    if (from[first] < 0) continue;
    while (r < n && from[r] === from[r - 1] + 1) r++;
    const a = from[first] * ROW_PARTS, b = a + (r - first) * ROW_PARTS, on = first * ROW_PARTS - a;
    for (const x of by) {
      const lo = Math.max(a, x.from), hi = Math.min(b, x.to);
      if (lo >= hi) continue;
      all = trkPutMoves(all, lo + on, hi - lo, x.move ? trkMovesPart({ [x.kind]: [x.move] }, lo, hi) : undefined, [x.kind]);
      hand.fill(1, Math.floor((lo + on) / ROW_PARTS), Math.ceil((hi + on) / ROW_PARTS));
    }
  }
  t.moves = all;
  for (let r = 0; r < n; r++) {
    const x = row(r), has = hand[r] ? movesIn(all, r) : x?.moved ? movesIn(x.quiet ? filterOnly(x.moved.of) : x.moved.of, x.moved.row) : '';
    if (has) t.heard[r] = { ...t.heard[r], moves: has };
  }
}

/** what the song has where a channel was (an empty row: no pattern, or none that is still there) */
const written = (song: TrkSong, x: TrkTaken | undefined): TrkRow => (x?.cell && song.patterns[x.cell.pattern]?.rows[x.row]) || emptyRow();

/** With two speeds a set that came to a stop begins its rows with the long one again, wherever it was: a row with nothing
 *  in it is put in where that would swing the song the other way round from there on. */
function evened(song: TrkSong, take: readonly (readonly TrkTaken[])[]): readonly (readonly TrkTaken[])[] {
  if (song.speed[0] === song.speed[1]) return take;
  const out: (readonly TrkTaken[])[] = [];
  take.forEach((t, r) => {
    if (r && t[0]?.odd !== undefined && t[0].odd === take[r - 1][0]?.odd) out.push(t.map(() => ({ cell: null, row: 0, played: emptyRow(), odd: !t[0].odd })));
    out.push(t);
  });
  return out;
}

/** The take as whole bars. Of a bar it begins in the second half of nothing is kept (it was begun for the next one), when
 *  there is a next one; else the rows that are missing are put in, with nothing in them. */
function barred(song: TrkSong, take: readonly (readonly TrkTaken[])[]): readonly (readonly TrkTaken[])[] {
  const at = (r: number): number => take[r][0]?.at ?? r % song.bar, bar = song.bar, out: (readonly TrkTaken[])[] = [];
  /** the rows from `k` to the bar's end: what sounds is let go in the first of them */
  const rest = (k: number, odd: boolean, like: readonly TrkTaken[]) => { for (let i = k; i < bar; i++) out.push(like.map(() => ({ cell: null, row: 0, played: i === k ? { ...emptyRow(), note: NOTE_OFF } : emptyRow(), odd: ((i - k) & 1) === 0 ? odd : !odd }))); };
  const n = take.length, begun = n ? at(0) % bar : 0;
  let r = 0;
  if (begun * 2 >= bar && n > bar - begun) r = bar - begun;
  else for (let i = 0; i < begun; i++) out.push(take[0].map(() => ({ cell: null, row: 0, played: emptyRow(), odd: ((begun - i) & 1) === 0 ? !!take[0][0]?.odd : !take[0][0]?.odd })));
  for (; r < n; r++) {
    // (all was still and the next clip began a bar of its own)
    if (r && at(r) === 0 && at(r - 1) < bar - 1 && out.length % bar) rest(at(r - 1) + 1, !take[r - 1][0]?.odd, take[r]);
    out.push(take[r]);
  }
  if (n && at(n - 1) < bar - 1) rest(at(n - 1) + 1, !take[n - 1][0]?.odd, take[n - 1]);
  return out;
}

/** `after`: something is played before the set, so the channel's instrument is not known where it begins. `from`, `by`: as
 *  trackMoves has them. */
function track(song: TrkSong, take: readonly (readonly TrkTaken[])[], ch: number, digi: boolean, after: boolean, from: readonly number[], by: readonly TrkMoved[]): Track {
  const n = take.length, count = song.instruments.length;
  // (the samples' channel is a row's last, also when the song had another number of SIDs then)
  const row = (r: number): TrkTaken | undefined => { const t = take[r]; return digi ? t[t.length - 1] : ch < t.length - 1 ? t[ch] : undefined; };
  const t: Track = { heard: [], on: new Uint8Array(n + 1), cells: [], rows: [], moved: new Int8Array(n), moves: undefined };
  // the instrument the channel had, and the one it has when only what was heard is played
  let had = 1, has = after ? 0 : 1, on = 0;
  // (the set begins in the middle of a pattern: the rows of it that were played before the set gave the instrument)
  const begun = n ? row(0) : undefined;
  if (begun?.cell) for (let k = begun.row - 1; k >= 0; k--) { const i = song.patterns[begun.cell.pattern]?.rows[k]?.ins; if (i) { had = i; break; } }
  const real = (i: number) => (!digi && i > count ? 1 : i);
  for (let r = 0; r < n; r++) {
    const x = row(r), p = x?.played, cell = x?.cell ?? null, by = digi ? 0 : cell?.transpose ?? 0;
    let h = SILENT;
    t.on[r] = on; t.cells.push(cell); t.rows.push(x?.row ?? 0); t.moved[r] = by;
    if (x?.quiet) {
      const src = written(song, x), note = src.note > 0 && src.note <= NOTE_MAX;
      if (!digi) { if (src.ins) had = src.ins; if (note) had = real(had); }
      const cmd = trkShared(src.cmd) ? src.cmd : 0;
      if (cmd || on) h = { base: on ? OFF : NONE, ins: 0, cmd, arg: cmd ? src.arg : 0, moves: '' };
      on = 0;
    } else if (p && !isEmptyRow(p)) {
      const note = p.note > 0 && p.note <= NOTE_MAX, off = p.note === NOTE_OFF;
      let ins = p.ins;
      if (ins && (!digi || note)) had = has = ins;
      if (note) {
        had = real(had); has = real(has);
        if (had !== has) ins = has = had;
      }
      // (a channel with no pattern lets its note go once more at a scene's start: it says nothing)
      if (!(off && !on && !cell && !ins && !p.cmd)) h = { base: note ? (p.note - 1 + by) & 0x7f : off ? OFF : NONE, ins, cmd: p.cmd, arg: p.cmd ? p.arg : 0, moves: '' };
      if (note) on = 1; else if (off) on = 0;
    }
    t.heard.push(h);
  }
  t.on[n] = on;
  if (!digi) trackMoves(t, row, from, by);
  return t;
}

/** the semitones from a pattern's note to one that sounded, as a cell can have them (null: it cannot) */
const between = (from: number, to: number): number | null => { const d = (to - from) & 0x7f, s = d > 63 ? d - 128 : d; return s >= -48 && s <= 48 ? s : null; };

/** How many rows from `s` on a pattern going round plays what was heard (up to `max`), and moved by what. */
function match({ rows, moves }: TrkPattern, t: Track, s: number, max: number, digi: boolean, or: number): { rows: number; by: number } {
  let by: number | null = null, i = 0;
  for (; i < max; i++) {
    const a = rows[i % rows.length], h = t.heard[s + i];
    if (a.ins !== h.ins || a.cmd !== h.cmd || (a.cmd && a.arg !== h.arg) || h.moves !== movesIn(moves, i % rows.length)) break;
    if (!a.note) { if (h.base !== NONE) break; continue; }
    if (a.note === NOTE_OFF) { if (h.base !== OFF) break; continue; }
    if (h.base < 0) break;
    const d = digi ? (a.note - 1 === h.base ? 0 : null) : between(a.note - 1, h.base);
    if (d === null || (by !== null && d !== by)) break;
    by = d;
  }
  return { rows: i, by: by ?? or };
}

/** The semitones a new pattern's cell is moved by so that all these notes can be written in it; null: there are none. */
function moveFor(bases: readonly number[], like: number): number | null {
  const fits = (by: number) => bases.every(b => ((b - by) & 0x7f) < NOTE_MAX);
  if (fits(like)) return like;
  for (let k = 0; k <= 48; k++) { if (fits(k)) return k; if (fits(-k)) return -k; }
  return null;
}

/** a note as a pattern can have it: one above its highest is some octaves lower */
const inPattern = (n: number): number => (n < NOTE_MAX ? n : n - 12 * Math.ceil((n - NOTE_MAX + 1) / 12));

/** what a channel needs in a scene that begins at a row, for each length: nothing, or a new pattern of so many rows */
interface Need { free: number; fits: number; round: Uint16Array }
function need(song: TrkSong, t: Track, s: number, max: number, digi: boolean): Need {
  const h = t.heard;
  // no pattern: nothing sounds, or what does is let go in the first row, and nothing is moved
  let none = 0;
  if ((!t.on[s] || lone(h[s])) && !h[s].moves) { if (nothing(h[s]) || lone(h[s])) none = 1; while (none && none < max && nothing(h[s + none]) && !h[s + none].moves) none++; }
  const cell = t.cells[s], own = cell && song.patterns[cell.pattern];
  const free = Math.max(none, own ? match(own, t, s, max, digi, 0).rows : 0);
  // how long all the notes can be in one pattern
  const bases: number[] = [], seen = new Set<number>();
  let fits = max;
  if (!digi) for (let i = 0; i < max; i++) {
    const b = h[s + i].base;
    if (b < 0 || seen.has(b)) continue;
    seen.add(b); bases.push(b);
    if (moveFor(bases, t.moved[s + i]) === null) { fits = i; break; }
  }
  // the rows after which it goes round, for each length
  const round = new Uint16Array(max + 1), back = new Uint16Array(max + 1);
  if (max) round[1] = 1;
  for (let i = 1, k = 0; i < max; i++) {
    while (k && !same(h[s + i], h[s + k])) k = back[k];
    if (same(h[s + i], h[s + k])) k++;
    back[i + 1] = k; round[i + 1] = i + 1 - k;
  }
  return { free, fits, round };
}
/** the length of a new pattern that goes round after `p` rows, in a scene of `n`: whole bars when it can be */
function lengthFor(p: number, n: number, bar: number): number {
  if (p >= n) return n;
  for (let m = p; m <= Math.min(n - 1, PATTERN_ROWS_MAX); m += p) if (m % bar === 0) return m;
  return n <= PATTERN_ROWS_MAX ? n : p;
}

/** Where the set begins and ends: without the bars and rows in which nothing is played and nothing sounds. */
function extent(song: TrkSong, tracks: readonly Track[], n: number): { start: number; end: number } | null {
  const empty = (r: number) => tracks.every(t => nothing(t.heard[r])), on = (r: number) => tracks.some(t => t.on[r]);
  let first = 0, last = n - 1;
  while (first < n && empty(first)) first++;
  if (first === n) return null;
  while (empty(last)) last--;
  // back to where the clips began (a pattern may begin with empty rows), then on by bars to where they all begin again
  const clips = (r: number) => tracks.some(t => t.cells[r]);
  let start = first;
  while (start > 0 && clips(start) && clips(start - 1)) start--;
  // (an even row stays an even one when the two are not as long)
  const step = song.bar % 2 && song.speed[0] !== song.speed[1] ? song.bar * 2 : song.bar;
  for (let r = start + Math.floor((first - start) / step) * step; r > start; r -= step) if (tracks.every(t => !t.cells[r] || !t.rows[r])) { start = r; break; }
  // a note that sounds is played out
  if (on(last + 1)) return { start, end: n };
  // a clip that goes on goes on to the end of its bar; one that was stopped lets go of its note, as the song's end does
  let end = last + 1;
  if (clips(last)) while (end < n && (end - start) % song.bar && clips(end)) end++;
  else if (last > start && tracks.every(t => nothing(t.heard[last]) || lone(t.heard[last]))) end = last;
  return { start, end };
}

/** the rows a scene may begin at, in order, with the end as the last */
function places(song: TrkSong, tracks: readonly Track[], start: number, end: number, whole: boolean): number[] {
  const at = new Set<number>([end]), bar = song.bar;
  const bars = (from: number, to: number) => { for (let r = from; r < to; r += bar) at.add(r); };
  bars(start, end);
  if (!whole) for (const t of tracks) {
    const changes: number[] = [];
    for (let r = start + 1; r < end; r++) {
      const a = t.cells[r - 1], b = t.cells[r], len = b ? song.patterns[b.pattern]?.rows.length ?? 1 : 1;
      if (a?.pattern !== b?.pattern || a?.transpose !== b?.transpose) { changes.push(r); continue; }
      // the same clip from its beginning again, and not only for a few rows of it
      if (!b || t.rows[r] || t.rows[r] === (t.rows[r - 1] + 1) % len) continue;
      let k = 1;
      while (k < bar && r + k < end && t.rows[r + k] === k % len) k++;
      if (k === bar) changes.push(r);
    }
    changes.forEach((r, i) => bars(r, changes[i + 1] ?? end));
  }
  return [...at].sort((a, b) => a - b);
}

/** the set read: its rows, each channel, and where it begins and ends (null: nothing is played in it) */
function readTake(song: TrkSong, played: readonly (readonly TrkTaken[])[], opts: TrkTakeOptions): { take: readonly (readonly TrkTaken[])[]; tracks: Track[]; part: { start: number; end: number } | null } {
  const take = evened(song, opts.bars ? barred(song, played) : played), n = trkChannels(song), bar = song.bar;
  // (the rows that were put in had nothing before)
  const was = new Map(played.map((r, i) => [r, i])), from = take.map(r => was.get(r) ?? -1);
  const tracks = Array.from({ length: n }, (_, ch) => track(song, take, ch, ch === n - 1, !!opts.keep, from, opts.turned?.filter(x => x.ch === ch) ?? [])), part = extent(song, tracks, take.length);
  if (!part || !opts.bars) return { take, tracks, part };
  return { take, tracks, part: { start: Math.floor(part.start / bar) * bar, end: Math.min(take.length, Math.ceil(part.end / bar) * bar) } };
}
/** the rows a set has as scenes, without making them (0: nothing is played in it) */
export function trkTakeRows(song: TrkSong, played: readonly (readonly TrkTaken[])[], opts: TrkTakeOptions = {}): number { const { part } = readTake(song, played, opts); return part ? part.end - part.start : 0; }

/** A live set as the song's arrangement, with what became of it. */
export function trkTakeResult(song: TrkSong, played: readonly (readonly TrkTaken[])[], opts: TrkTakeOptions = {}): TrkTakeResult {
  const { take, tracks, part } = readTake(song, played, opts), n = trkChannels(song), digi = (ch: number) => ch === n - 1, bar = song.bar;
  if (!part) return { song, scenes: 0, patterns: 0, rows: 0, lost: 0 };
  const at = places(song, tracks, part.start, part.end, !!opts.bars), last = at.length - 1;
  const needs = at.slice(0, last).map(s => tracks.map((t, ch) => need(song, t, s, Math.min(SCENE_ROWS_MAX, part.end - s), digi(ch))));

  const name = (opts.name?.trim() || 'Take').slice(0, 24).trim(), old = opts.keep ? song.scenes : [];
  let number = 0;
  for (const s of old) if (s.name.startsWith(`${name} `) && /^\d{1,9}$/.test(s.name.slice(name.length + 1))) number = Math.max(number, Number(s.name.slice(name.length + 1)));

  /** where the scenes begin when one costs so much: the cheapest way through all the places */
  const cuts = (scene: number): number[] => {
    const cost = new Float64Array(last + 1).fill(Infinity), to = new Int32Array(last + 1);
    cost[last] = 0;
    for (let i = last - 1; i >= 0; i--) for (let j = i + 1; j <= last && at[j] - at[i] <= SCENE_ROWS_MAX; j++) {
      const rows = at[j] - at[i];
      let c = scene + cost[j];
      for (const x of needs[i]) {
        if (rows <= x.free) continue;
        const m = lengthFor(x.round[rows], rows, bar);
        // (notes too far apart for one pattern: the shortest scene there can be, for something has to be made of them)
        c += rows > x.fits || m > PATTERN_ROWS_MAX ? (j === i + 1 ? 1e6 : Infinity) : 12 + m / 8;
      }
      // (of two as cheap the one with the longer scene first)
      if (c < Infinity && c <= cost[i]) { cost[i] = c; to[i] = j; }
    }
    const out = [0];
    while (out[out.length - 1] < last) out.push(to[out[out.length - 1]]);
    return out;
  };
  /** the scenes of these cuts, until there is no room for more */
  const build = (cut: readonly number[]): TrkTakeResult => {
    const patterns: TrkPattern[] = [...song.patterns], scenes: TrkScene[] = [...old];
    let end = part.start;
    for (let k = 0; k + 1 < cut.length && scenes.length < SCENES_MAX; k++) {
      const s = at[cut[k]], rows = at[cut[k + 1]] - s, title = `${name} ${number + k + 1}`, before = patterns.length;
      const cells = tracks.map((t, ch): TrkCell | null | undefined => {
        const own = t.cells[s], x = needs[cut[k]][ch];
        const has = (p: number, or: number): TrkCell | null => { const m = match(patterns[p], t, s, rows, digi(ch), or); return m.rows === rows ? { pattern: p, transpose: m.by } : null; };
        if (rows <= x.free) return own && patterns[own.pattern] ? has(own.pattern, own.transpose) : null;
        // (a pattern that is there already, not longer than the scene: the start of a longer one would be there by chance)
        for (let p = 0; p < patterns.length; p++) if (patterns[p].rows.length <= rows || p >= song.patterns.length) { const c = has(p, 0); if (c) return c; }
        if (patterns.length >= PATTERNS_MAX) return undefined;
        const long = lengthFor(x.round[rows], rows, bar), part = t.heard.slice(s, s + long), first = part.findIndex(h => h.base >= 0);
        const by = digi(ch) ? 0 : moveFor([...new Set(part.map(h => h.base).filter(b => b >= 0))], first < 0 ? 0 : t.moved[s + first]) ?? 0;
        const p = trkWithMoves({ name: `${title} ${digi(ch) ? 'samples' : `voice ${ch + 1}`}`, rows: part.map(h => ({ note: h.base === NONE ? 0 : h.base === OFF ? NOTE_OFF : inPattern((h.base - by) & 0x7f) + 1, ins: h.ins, cmd: h.cmd, arg: h.arg })) }, trkMovesPart(t.moves, s * ROW_PARTS, (s + long) * ROW_PARTS));
        // (a line that is cut can be off by one from there on: the same rows with that are another pattern above, and are found here)
        const twin = p.moves ? patterns.findIndex(x => trkSameMoves(x.moves, p.moves) && x.rows.length === long && x.rows.every((r, i) => { const q = p.rows[i]; return r.note === q.note && r.ins === q.ins && r.cmd === q.cmd && r.arg === q.arg; })) : -1;
        if (twin >= 0) return { pattern: twin, transpose: by };
        patterns.push(p);
        return { pattern: patterns.length - 1, transpose: by };
      });
      if (cells.includes(undefined)) { patterns.length = before; break; }
      scenes.push({ name: title, rows, cells: cells as (TrkCell | null)[] });
      end = s + rows;
    }
    const made = scenes.length - old.length;
    // (the set ends as it ended: the song does not go round after it. One that began on a short row begins with it)
    const speed: [number, number] = take[part.start][0]?.odd ? [song.speed[1], song.speed[0]] : song.speed;
    return { song: made ? { ...song, patterns: patterns.length > song.patterns.length ? patterns : song.patterns, scenes, ...(opts.keep ? {} : { loop: -1, speed }) } : song, scenes: made, patterns: patterns.length - song.patterns.length, rows: end - part.start, lost: part.end - end };
  };
  let best: TrkTakeResult | null = null;
  // (no room: with fewer new patterns, then with fewer scenes)
  for (const scene of [3, 1, 20, 100, 1000]) {
    const r = build(cuts(scene));
    if (!best || r.lost < best.lost) best = r;
    if (!best.lost) break;
  }
  return best!;
}

/** A live set (TrkEngine.take) as the song's arrangement: new scenes, 'Take 1', 'Take 2' …, that play it again. With
 *  nothing in the set it is the song as it was. */
export const trkSongFromTake = (song: TrkSong, take: readonly (readonly TrkTaken[])[], opts?: TrkTakeOptions): TrkSong => trkTakeResult(song, take, opts).song;
