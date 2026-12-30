/* SidTracker's edits (spec 10.10): what the editor does to a song (song.ts). Each takes a song and gives a new one that
 * shares all that did not change with the old: only the objects on the way to the change are new, so the views and the
 * engine see by identity what they have to do again, and undo is to keep the old song. An edit that changes nothing
 * gives the very song it was given. All are within song.ts's limits: tidySong has nothing to put right in the result.
 *
 * Patterns, scenes, instruments and samples are given by their place in the song, from 0. A row's `ins` counts from 1:
 * in the voices' channels it is an instrument, in the samples' channel a sample.
 *
 * A selection (TrkRange) is of a scene's channels and rows. A pattern shorter than its scene goes round there, and one
 * pattern can be in several channels: a row that is selected more than once is changed once.
 *
 * What the wheels and the knobs did in a pattern (its movements, moves.ts) belongs to its rows: whole rows that are cleared,
 * copied, moved down or up or cut off take theirs along. A single row that is written anew leaves them as they are.
 */
import {
  CMD, curveAt, emptyRow, INSTRUMENTS_MAX, isEmptyRow, newInstrument, newPattern, newScene, NOTE_MAX, PATTERN_ROWS_MAX, PATTERNS_MAX, POINTS_MAX, PULSE_MAX, SAMPLES_MAX, SCENE_ROWS_MAX, SCENES_MAX,
  SEGMENT_FRAMES_MAX, SPEED_MAX, SPEED_MIN, STEP_FRAMES_MAX, STEPS_MAX, tidyCurve, tidyInstrument, tidyRow, tidySong, trkChannels, trkClock, trkFrame, trkWithMoves,
  type TrkCell, type TrkCurve, type TrkInstrument, type TrkPattern, type TrkPoint, type TrkRow, type TrkSample, type TrkScene, type TrkSong, type TrkStep,
} from './song';
import { ROW_PARTS, TRK_MOVE_KINDS, trkClearMoves, trkCloseMoves, trkMovesPart, trkMovesText, trkOpenMoves, trkPutMoves, trkSameMoves, type TrkMove, type TrkMoveKind, type TrkMoves } from './moves';

/** a number brought into its range, whole (`or`: what stands for no number) */
const fit = (v: number, lo: number, hi: number, or = lo): number => { const n = Number.isFinite(v) ? Math.round(v) : or; return n <= lo ? lo : n > hi ? hi : n || 0; };
const put = <T>(a: readonly T[], i: number, v: T): T[] => { const b = a.slice(); b[i] = v; return b; };
const without = <T>(a: readonly T[], i: number): T[] => a.filter((_, k) => k !== i);
const insert = <T>(a: readonly T[], i: number, v: T): T[] => [...a.slice(0, i), v, ...a.slice(i)];
/** where each one is after one is moved from `from` to `to` */
const movedTo = (from: number, to: number) => (i: number): number => (i === from ? to : i > from && i <= to ? i - 1 : i < from && i >= to ? i + 1 : i);
const move = <T>(a: readonly T[], from: number, to: number): T[] => insert(without(a, from), to, a[from]);
/** a name like this one that is not among these: 'Bass' gives 'Bass 2', and that 'Bass 3' */
export function trkFreeName(name: string, taken: readonly string[]): string {
  const stem = name.replace(/ \d+$/, '');
  if (!stem) return name;
  for (let n = 2; ; n++) { const end = ` ${n}`, t = stem.slice(0, 40 - end.length) + end; if (!taken.includes(t)) return t; }
}

// ---- rows -----------------------------------------------------------------------------------------------------------
const sameRow = (a: TrkRow, b: TrkRow) => a.note === b.note && a.ins === b.ins && a.cmd === b.cmd && a.arg === b.arg;
/** a row as a pattern can have it: a speed out of its range is brought into it, not dropped */
const fitRow = (r: TrkRow): TrkRow => tidyRow(r.cmd === CMD.speed ? { ...r, arg: fit(r.arg, SPEED_MIN, SPEED_MAX) } : r);

/** changes to rows here and there, made into a song at the end; a row that is written twice keeps the first */
class Rows {
  private readonly made = new Map<number, Map<number, TrkRow>>();
  constructor(private readonly song: TrkSong) {}
  /** the row as it was before any change */
  was(pattern: number, row: number): TrkRow { return this.song.patterns[pattern].rows[row]; }
  set(pattern: number, row: number, r: TrkRow): void {
    let p = this.made.get(pattern);
    if (!p) this.made.set(pattern, p = new Map());
    if (!p.has(row)) p.set(row, fitRow(r));
  }
  done(): TrkSong {
    let patterns: TrkPattern[] | null = null;
    for (const [k, changes] of this.made) {
      let rows: TrkRow[] | null = null;
      const old = this.song.patterns[k];
      for (const [i, r] of changes) if (old.rows[i] && !sameRow(old.rows[i], r)) (rows ??= old.rows.slice())[i] = r;
      if (rows) (patterns ??= this.song.patterns.slice())[k] = { ...old, rows };
    }
    return patterns ? { ...this.song, patterns } : this.song;
  }
}
/** A row of a pattern. */
export function trkSetRow(song: TrkSong, pattern: number, row: number, r: TrkRow): TrkSong {
  if (!song.patterns[pattern]?.rows[row]) return song;
  const w = new Rows(song);
  w.set(pattern, row, r);
  return w.done();
}
/** One column of a row. A speed command begins with the song's speed, as it cannot be 0; a letter that is no command
 *  changes nothing. */
export function trkSetRowField(song: TrkSong, pattern: number, row: number, field: keyof TrkRow, value: number): TrkSong {
  const was = song.patterns[pattern]?.rows[row];
  if (!was) return song;
  const r = { ...was, [field]: value };
  if (field === 'cmd') {
    if (value === CMD.speed && (was.arg < SPEED_MIN || was.arg > SPEED_MAX)) r.arg = song.speed[0];
    if (value && !fitRow(r).cmd) return song;
  }
  return trkSetRow(song, pattern, row, r);
}
/** The rows `from` to `to` of a pattern emptied. */
export function trkClearRange(song: TrkSong, pattern: number, from: number, to: number): TrkSong {
  const p = song.patterns[pattern], w = new Rows(song), a = Math.max(0, Math.min(from, to)), b = Math.max(from, to);
  if (p) for (let r = a; r <= Math.min(p.rows.length - 1, b); r++) w.set(pattern, r, emptyRow());
  return p ? trkSetMoves(w.done(), pattern, trkClearMoves(p.moves, a * ROW_PARTS, (b + 1) * ROW_PARTS)) : song;
}
/** the pattern with other rows and other movements; the very song when neither is another one */
const withRows = (song: TrkSong, pattern: number, rows: TrkRow[], moves: TrkMoves | undefined): TrkSong => {
  const p = song.patterns[pattern], same = rows.length === p.rows.length && rows.every((r, i) => sameRow(r, p.rows[i]));
  return trkSetMoves(same ? song : { ...song, patterns: put(song.patterns, pattern, { ...p, rows }) }, pattern, moves);
};
/** An empty row at `row`: those from there move down, the last one is lost (the pattern keeps its length). */
export function trkInsertRow(song: TrkSong, pattern: number, row: number): TrkSong {
  const p = song.patterns[pattern];
  if (!p?.rows[row]) return song;
  return withRows(song, pattern, insert(p.rows, row, emptyRow()).slice(0, p.rows.length), trkClearMoves(trkOpenMoves(p.moves, row * ROW_PARTS, ROW_PARTS), p.rows.length * ROW_PARTS, Infinity));
}
/** The row taken out: those after it move up, and the last is empty. */
export function trkDeleteRow(song: TrkSong, pattern: number, row: number): TrkSong {
  const p = song.patterns[pattern];
  if (!p?.rows[row]) return song;
  return withRows(song, pattern, [...without(p.rows, row), emptyRow()], trkCloseMoves(p.moves, row * ROW_PARTS, ROW_PARTS));
}

// ---- the movements --------------------------------------------------------------------------------------------------
/** A pattern given these movements in place of its own (undefined: none). */
export function trkSetMoves(song: TrkSong, pattern: number, moves: TrkMoves | undefined): TrkSong {
  const p = song.patterns[pattern];
  return !p || trkSameMoves(p.moves, moves) ? song : { ...song, patterns: put(song.patterns, pattern, trkWithMoves(p, moves)) };
}
/** One thing's movement written between two places of a pattern (parts of a row, ROW_PARTS each), over what it had there:
 *  `move` has its points at their places in the pattern (null: it does nothing there). */
export function trkWriteMove(song: TrkSong, pattern: number, kind: TrkMoveKind, from: number, to: number, move: TrkMove | null): TrkSong {
  const p = song.patterns[pattern], a = Math.max(0, from), b = p ? Math.min(p.rows.length * ROW_PARTS, to) : 0;
  if (!p || a >= b) return song;
  return trkSetMoves(song, pattern, trkPutMoves(p.moves, a, b - a, move ? trkMovesPart({ [kind]: [move] }, a, b) : undefined, [kind]));
}
/** A pattern's movements taken away: all of them, or those of these things. */
export const trkDropMoves = (song: TrkSong, pattern: number, kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): TrkSong => trkSetMoves(song, pattern, trkClearMoves(song.patterns[pattern]?.moves, -Infinity, Infinity, kinds));

// ---- a selection ----------------------------------------------------------------------------------------------------
/** A rectangle of a scene: channels and rows, the last ones with it. */
export interface TrkRange { fromCh: number; toCh: number; fromRow: number; toRow: number }
/** what was copied: the rows of each channel, all as many, and what was moved in them */
export interface TrkClip { channels: TrkRow[][]; moves?: (TrkMoves | undefined)[] }

/** a selection the right way round and inside its scene (null: there is no such scene) */
export function trkFitRange(song: TrkSong, scene: number, r: TrkRange): TrkRange | null {
  const sc = song.scenes[scene], n = trkChannels(song) - 1;
  if (!sc) return null;
  const ch = (v: number) => fit(v, 0, n), row = (v: number) => fit(v, 0, sc.rows - 1);
  return { fromCh: ch(Math.min(r.fromCh, r.toCh)), toCh: ch(Math.max(r.fromCh, r.toCh)), fromRow: row(Math.min(r.fromRow, r.toRow)), toRow: row(Math.max(r.fromRow, r.toRow)) };
}
/** each row of a pattern in a selection, once for each time it is there: its channel, pattern, row there and in the scene */
function* selected(song: TrkSong, scene: number, range: TrkRange): Generator<{ ch: number; pattern: number; row: number; at: number }> {
  const r = trkFitRange(song, scene, range);
  if (!r) return;
  for (let ch = r.fromCh; ch <= r.toCh; ch++) {
    const cell = song.scenes[scene].cells[ch];
    if (cell) for (let at = r.fromRow; at <= r.toRow; at++) yield { ch, pattern: cell.pattern, row: at % song.patterns[cell.pattern].rows.length, at };
  }
}
/** the same as whole stretches: so many rows of a pattern from `row` on, none of them over its end */
function* stretches(song: TrkSong, scene: number, range: TrkRange): Generator<{ ch: number; pattern: number; row: number; rows: number; at: number }> {
  const r = trkFitRange(song, scene, range);
  if (r) for (let ch = r.fromCh; ch <= r.toCh; ch++) {
    const cell = song.scenes[scene].cells[ch], n = cell ? song.patterns[cell.pattern].rows.length : 0;
    if (cell) for (let at = r.fromRow, rows = 0; at <= r.toRow; at += rows) { const row = at % n; rows = Math.min(n - row, r.toRow + 1 - at); yield { ch, pattern: cell.pattern, row, rows, at }; }
  }
}
/** What is selected, to be pasted; a channel without a pattern gives empty rows. */
export function trkCopy(song: TrkSong, scene: number, range: TrkRange): TrkClip {
  const r = trkFitRange(song, scene, range);
  if (!r) return { channels: [] };
  const channels = Array.from({ length: r.toCh - r.fromCh + 1 }, () => Array.from({ length: r.toRow - r.fromRow + 1 }, emptyRow)), moves: (TrkMoves | undefined)[] = channels.map(() => undefined);
  for (const x of selected(song, scene, r)) channels[x.ch - r.fromCh][x.at - r.fromRow] = song.patterns[x.pattern].rows[x.row];
  for (const x of stretches(song, scene, r)) {
    const k = x.ch - r.fromCh, own = song.patterns[x.pattern].moves;
    if (own) moves[k] = trkPutMoves(moves[k], (x.at - r.fromRow) * ROW_PARTS, x.rows * ROW_PARTS, trkMovesPart(own, x.row * ROW_PARTS, (x.row + x.rows) * ROW_PARTS));
  }
  return moves.some(Boolean) ? { channels, moves } : { channels };
}
/** What is selected, emptied. */
export function trkClearSelection(song: TrkSong, scene: number, range: TrkRange): TrkSong {
  const w = new Rows(song);
  for (const x of selected(song, scene, range)) w.set(x.pattern, x.row, emptyRow());
  let s = w.done();
  for (const x of stretches(song, scene, range)) s = trkSetMoves(s, x.pattern, trkClearMoves(s.patterns[x.pattern].moves, x.row * ROW_PARTS, (x.row + x.rows) * ROW_PARTS));
  return s;
}
/** What is selected, copied and then emptied. */
export const trkCut = (song: TrkSong, scene: number, range: TrkRange): { song: TrkSong; clip: TrkClip } => ({ song: trkClearSelection(song, scene, range), clip: trkCopy(song, scene, range) });
/** What was copied, put over the rows from `row` and channel `ch` on, as far as the scene goes. A channel with no
 *  pattern gets a new one when there is something for it. */
export function trkPaste(song: TrkSong, scene: number, ch: number, row: number, clip: TrkClip): TrkSong {
  const sc = song.scenes[scene];
  if (!sc || ch < 0 || row < 0) return song;
  let s = song;
  const last = trkChannels(song) - 1, left = Math.max(0, sc.rows - row);
  /** the movements copied from a channel, where they are to be put in one (the samples have no use for them) */
  const moves = (k: number) => (ch + k < last ? trkMovesPart(clip.moves?.[k], 0, left * ROW_PARTS) : undefined);
  clip.channels.forEach((rows, k) => { if (ch + k <= last && !sc.cells[ch + k] && (moves(k) || rows.some((r, i) => i < left && !isEmptyRow(r)))) s = trkNewPatternIn(s, scene, ch + k); });
  const w = new Rows(s);
  clip.channels.forEach((rows, k) => {
    const cell = s.scenes[scene].cells[ch + k];
    if (cell) rows.forEach((r, i) => { if (row + i < sc.rows) w.set(cell.pattern, (row + i) % s.patterns[cell.pattern].rows.length, r); });
  });
  s = w.done();
  const done = new Set<number>();
  clip.channels.forEach((rows, k) => {
    const cell = s.scenes[scene].cells[ch + k];
    if (!cell || done.has(cell.pattern)) return;
    done.add(cell.pattern);
    // (once round the pattern: after that they are the same rows again, and the first are the ones that are kept)
    const n = s.patterns[cell.pattern].rows.length, all = Math.min(rows.length, left, n), from = moves(k);
    for (let i = 0, count = 0; i < all; i += count) {
      const at = (row + i) % n;
      count = Math.min(n - at, all - i);
      s = trkSetMoves(s, cell.pattern, trkPutMoves(s.patterns[cell.pattern].moves, at * ROW_PARTS, count * ROW_PARTS, trkMovesPart(from, i * ROW_PARTS, (i + count) * ROW_PARTS)));
    }
  });
  return s;
}
/** The selected notes moved by semitones; one that would leave the range stays at its end. */
export function trkTranspose(song: TrkSong, scene: number, range: TrkRange, semitones: number): TrkSong {
  const w = new Rows(song);
  for (const x of selected(song, scene, range)) { const r = w.was(x.pattern, x.row); if (r.note && r.note <= NOTE_MAX) w.set(x.pattern, x.row, { ...r, note: fit(r.note + semitones, 1, NOTE_MAX) }); }
  return w.done();
}
/** the commands whose argument is two numbers of four bits */
const TWO: readonly number[] = [CMD.vibrato, CMD.ad, CMD.sr, CMD.filter];
/** In each selected channel the argument goes in even steps from the first command to the last, when the two are the
 *  same command: the rows between that have none get it, one that has another keeps it. */
export function trkInterpolate(song: TrkSong, scene: number, range: TrkRange): TrkSong {
  const w = new Rows(song), chs = new Map<number, { pattern: number; row: number; at: number }[]>();
  for (const x of selected(song, scene, range)) chs.set(x.ch, [...(chs.get(x.ch) ?? []), x]);
  for (const all of chs.values()) {
    // (once round the pattern: after that they are the same rows again)
    const xs = all.slice(0, song.patterns[all[0].pattern].rows.length), have = xs.filter(x => w.was(x.pattern, x.row).cmd);
    if (have.length < 2) continue;
    const a = have[0], b = have[have.length - 1], from = w.was(a.pattern, a.row), to = w.was(b.pattern, b.row);
    if (from.cmd !== to.cmd) continue;
    for (const x of xs) {
      const r = w.was(x.pattern, x.row);
      if (x.at <= a.at || x.at >= b.at || (r.cmd && r.cmd !== from.cmd)) continue;
      const f = (x.at - a.at) / (b.at - a.at), mix = (p: number, q: number) => Math.round(p + (q - p) * f);
      const arg = TWO.includes(from.cmd) ? (mix(from.arg >> 4, to.arg >> 4) << 4) | mix(from.arg & 15, to.arg & 15) : mix(from.arg, to.arg);
      w.set(x.pattern, x.row, { ...r, cmd: from.cmd, arg });
    }
  }
  return w.done();
}
/** The selected notes given an instrument (from 1; 0: the one before). In the samples' channel it is a sample's number,
 *  so that channel is left as it is unless it alone is selected. */
export function trkSetInstrument(song: TrkSong, scene: number, range: TrkRange, ins: number): TrkSong {
  const w = new Rows(song), r = trkFitRange(song, scene, range), last = trkChannels(song) - 1;
  if (!r) return song;
  for (const x of selected(song, scene, r)) {
    const was = w.was(x.pattern, x.row);
    if (was.note && was.note <= NOTE_MAX && (x.ch < last || r.fromCh === last)) w.set(x.pattern, x.row, { ...was, ins });
  }
  return w.done();
}

// ---- patterns -------------------------------------------------------------------------------------------------------
/** A pattern of another length (1-128): cut off at its end, or longer with empty rows or with its own again. */
export function trkResizePattern(song: TrkSong, pattern: number, length: number, fill: 'empty' | 'repeat' = 'empty'): TrkSong {
  const p = song.patterns[pattern], n = fit(length, 1, PATTERN_ROWS_MAX);
  if (!p || n === p.rows.length) return song;
  const { rows } = p, own = rows.length * ROW_PARTS;
  let moves = n < rows.length ? trkClearMoves(p.moves, n * ROW_PARTS, Infinity) : p.moves;
  if (fill === 'repeat' && p.moves) for (let at = own; at < n * ROW_PARTS; at += own) moves = trkPutMoves(moves, at, Math.min(own, n * ROW_PARTS - at), p.moves);
  return withRows(song, pattern, n < rows.length ? rows.slice(0, n) : [...rows, ...Array.from({ length: n - rows.length }, (_, i) => (fill === 'repeat' ? rows[i % rows.length] : emptyRow()))], moves);
}
/** A pattern twice as long, the same twice (up to 128 rows). */
export const trkDoublePattern = (song: TrkSong, pattern: number): TrkSong => trkResizePattern(song, pattern, (song.patterns[pattern]?.rows.length ?? 0) * 2, 'repeat');

const withCell = (song: TrkSong, scene: number, ch: number, cell: TrkCell | null): TrkSong => ({ ...song, scenes: put(song.scenes, scene, { ...song.scenes[scene], cells: put(song.scenes[scene].cells, ch, cell) }) });
const isCell = (song: TrkSong, scene: number, ch: number) => !!song.scenes[scene] && ch >= 0 && ch < trkChannels(song);
/** A new empty pattern for a channel of a scene, as long as the scene (up to 128 rows). It is the song's last one; a song
 *  that has 200 patterns is given back as it was. */
export function trkNewPatternIn(song: TrkSong, scene: number, ch: number): TrkSong {
  if (!isCell(song, scene, ch) || song.patterns.length >= PATTERNS_MAX) return song;
  return withCell({ ...song, patterns: [...song.patterns, newPattern(Math.min(PATTERN_ROWS_MAX, song.scenes[scene].rows))] }, scene, ch, { pattern: song.patterns.length, transpose: 0 });
}
/** A copy of a pattern, as the song's last. */
export function trkClonePattern(song: TrkSong, pattern: number): TrkSong {
  const p = song.patterns[pattern];
  if (!p || song.patterns.length >= PATTERNS_MAX) return song;
  return { ...song, patterns: [...song.patterns, { ...p, name: trkFreeName(p.name, song.patterns.map(x => x.name)) }] };
}
/** A cell's pattern made its own: when other cells have it too, the cell gets a copy. */
export function trkUniquePattern(song: TrkSong, scene: number, ch: number): TrkSong {
  const cell = song.scenes[scene]?.cells[ch];
  if (!cell || song.patterns.length >= PATTERNS_MAX || song.scenes.reduce((n, s) => n + s.cells.filter(c => c?.pattern === cell.pattern).length, 0) < 2) return song;
  return withCell(trkClonePattern(song, cell.pattern), scene, ch, { ...cell, pattern: song.patterns.length });
}
/** A pattern for a channel of a scene (null: none). The cell keeps the semitones it was moved, unless some are given. */
export function trkAssignPattern(song: TrkSong, scene: number, ch: number, pattern: number | null, transpose?: number): TrkSong {
  if (!isCell(song, scene, ch) || (pattern !== null && !song.patterns[pattern])) return song;
  const was = song.scenes[scene].cells[ch], by = fit(transpose ?? was?.transpose ?? 0, -48, 48, 0);
  if (pattern === null ? !was : was?.pattern === pattern && was.transpose === by) return song;
  return withCell(song, scene, ch, pattern === null ? null : { pattern, transpose: by });
}
/** A cell's notes moved so many semitones more (up to 48 from the pattern's). */
export function trkTransposeCell(song: TrkSong, scene: number, ch: number, semitones: number): TrkSong {
  const cell = song.scenes[scene]?.cells[ch];
  return cell ? trkAssignPattern(song, scene, ch, cell.pattern, cell.transpose + semitones) : song;
}
/** the scenes with other numbers for their patterns (-1: that one is gone, and its cells have none) */
function cellsTo(song: TrkSong, to: (pattern: number) => number): TrkScene[] {
  const cell = (c: TrkCell | null): TrkCell | null => { const k = c ? to(c.pattern) : -1; return !c || k < 0 ? null : k === c.pattern ? c : { ...c, pattern: k }; };
  const scenes = song.scenes.map(s => { const cells = s.cells.map(cell); return cells.some((c, i) => c !== s.cells[i]) ? { ...s, cells } : s; });
  return scenes.some((s, i) => s !== song.scenes[i]) ? scenes : song.scenes;
}
/** an empty pattern without a name, as a new one is */
const isBare = (p: TrkPattern): boolean => !p.name && !p.moves && p.rows.every(isEmptyRow);
/** The patterns no scene has, by their places. (A song has a pattern: an empty one without a name that is the only one there
 *  is does not count.) */
export function trkUnusedPatterns(song: TrkSong): number[] {
  const { voices, samples } = played(song);
  return song.patterns.length === 1 && isBare(song.patterns[0]) ? [] : song.patterns.flatMap((_, k) => (voices.has(k) || samples.has(k) ? [] : [k]));
}
/** Patterns taken out of the song, and out of every scene that has them; those after them are numbered after it. When none
 *  is left there is a new empty one, as a song has at least that: in the channel `at` of its scene when that is given, so
 *  that there is something to write in. */
export function trkDeletePatterns(song: TrkSong, which: readonly number[], at?: { scene: number; ch: number }): TrkSong {
  const gone = new Set(which.filter(k => song.patterns[k]));
  if (!gone.size) return song;
  let n = 0;
  const to = song.patterns.map((_, k) => (gone.has(k) ? -1 : n++)), s = { ...song, patterns: song.patterns.filter((_, k) => !gone.has(k)), scenes: cellsTo(song, k => to[k]) };
  if (n) return s;
  const made = at && isCell(s, at.scene, at.ch) ? trkNewPatternIn(s, at.scene, at.ch) : { ...s, patterns: [newPattern()] };
  // (an empty pattern in the place of an empty one)
  const [was] = song.patterns, same = song.patterns.length === 1 && isBare(was) && was.rows.length === made.patterns[0].rows.length
    && made.scenes.every((x, i) => x.cells.every((c, ch) => { const o = song.scenes[i].cells[ch]; return c && o ? c.transpose === o.transpose : c === o; }));
  return same ? song : made;
}

// ---- scenes ---------------------------------------------------------------------------------------------------------
/** An empty scene at a place of the arrangement (after the last, when none is given). The song goes round to the same
 *  scene as before, here and in the edits below. */
export function trkAddScene(song: TrkSong, at = song.scenes.length, rows = song.scenes[song.scenes.length - 1].rows): TrkSong {
  if (song.scenes.length >= SCENES_MAX) return song;
  const names = song.scenes.map(s => s.name), i = fit(at, 0, song.scenes.length), first = `Scene ${song.scenes.length + 1}`;
  return withScene(song, i, newScene(song, fit(rows, 1, SCENE_ROWS_MAX), names.includes(first) ? trkFreeName(first, names) : first));
}
const withScene = (song: TrkSong, i: number, s: TrkScene): TrkSong => ({ ...song, scenes: insert(song.scenes, i, s), loop: song.loop >= i ? song.loop + 1 : song.loop });
/** The same scene again, after it. It has the same patterns, or (`own`) copies of them, so that what is written in the one
 *  is not heard in the other; a pattern two of its channels have is copied once. Without room for all the copies nothing is
 *  done. */
export function trkDuplicateScene(song: TrkSong, scene: number, own = false): TrkSong {
  const s = song.scenes[scene], copies = new Map<number, number>();
  if (!s || song.scenes.length >= SCENES_MAX) return song;
  if (own) for (const c of s.cells) if (c && !copies.has(c.pattern)) copies.set(c.pattern, song.patterns.length + copies.size);
  if (song.patterns.length + copies.size > PATTERNS_MAX) return song;
  let made = song;
  for (const k of copies.keys()) made = trkClonePattern(made, k);
  const cells = own ? s.cells.map(c => c && { ...c, pattern: copies.get(c.pattern)! }) : s.cells;
  return withScene(made, scene + 1, { ...s, cells, name: trkFreeName(s.name, song.scenes.map(x => x.name)) });
}
/** A scene without any pattern in it (they stay in the song). */
export function trkEmptyScene(song: TrkSong, scene: number): TrkSong {
  const s = song.scenes[scene];
  return s?.cells.some(c => c) ? { ...song, scenes: put(song.scenes, scene, { ...s, cells: s.cells.map(() => null) }) } : song;
}
/** A scene taken out (its patterns stay). The last one there is stays. Where the song went round to it, it goes round to
 *  the one that takes its place. */
export function trkDeleteScene(song: TrkSong, scene: number): TrkSong {
  if (!song.scenes[scene] || song.scenes.length < 2) return song;
  return { ...song, scenes: without(song.scenes, scene), loop: Math.min(song.scenes.length - 2, song.loop > scene ? song.loop - 1 : song.loop) };
}
/** All scenes taken out: there is one again, empty and as long as the first one was. (The patterns stay, in no scene.) */
export function trkDeleteScenes(song: TrkSong): TrkSong {
  const [first] = song.scenes, name = 'Scene 1';
  if (song.scenes.length === 1 && first.name === name && first.cells.every(c => !c)) return song;
  return { ...song, scenes: [newScene(song, first.rows, name)], loop: Math.min(0, song.loop) };
}
/** A scene moved to another place: `to` is the place it has afterwards. */
export function trkMoveScene(song: TrkSong, from: number, to: number): TrkSong {
  const t = fit(to, 0, song.scenes.length - 1);
  if (!song.scenes[from] || t === from) return song;
  return { ...song, scenes: move(song.scenes, from, t), loop: movedTo(from, t)(song.loop) };
}

// ---- instruments and samples ----------------------------------------------------------------------------------------
/** which patterns the voices play, and which the samples' channel */
function played(song: TrkSong): { voices: Set<number>; samples: Set<number> } {
  const voices = new Set<number>(), samples = new Set<number>(), last = trkChannels(song) - 1;
  for (const s of song.scenes) s.cells.forEach((c, ch) => { if (c) (ch === last ? samples : voices).add(c.pattern); });
  return { voices, samples };
}
/** what is used how much: a pattern in how many cells, an instrument and a sample by how many notes of the patterns (a
 *  note without a number has the one before it in its pattern), each pattern counted once */
export interface TrkUses { patterns: number[]; instruments: number[]; samples: number[] }
export function trkCountUses(song: TrkSong): TrkUses {
  const patterns = song.patterns.map(() => 0), instruments = song.instruments.map(() => 0), samples = song.samples.map(() => 0);
  for (const s of song.scenes) for (const c of s.cells) if (c) patterns[c.pattern]++;
  const by = played(song);
  song.patterns.forEach((p, k) => {
    // (a pattern that is nowhere counts as a voice's)
    const to = [...(by.voices.has(k) || !by.samples.has(k) ? [instruments] : []), ...(by.samples.has(k) ? [samples] : [])];
    let ins = 0;
    for (const r of p.rows) { if (r.ins) ins = r.ins; if (r.note && r.note <= NOTE_MAX) for (const t of to) if (ins && ins <= t.length) t[ins - 1]++; }
  });
  return { patterns, instruments, samples };
}
/** The rows' numbers changed to go with a list that has changed. A pattern that both the voices and the samples' channel
 *  play is made two first, as the number is an instrument in the one and a sample in the other. */
function renumber(song: TrkSong, what: 'instruments' | 'samples', to: (n: number) => number): TrkSong {
  const by = played(song), last = trkChannels(song) - 1, patterns = song.patterns.slice(), own = new Map<number, number>();
  const change = (p: TrkPattern): TrkPattern => {
    let rows: TrkRow[] | null = null;
    p.rows.forEach((r, i) => { const n = r.ins ? fit(to(r.ins), 0, INSTRUMENTS_MAX) : 0; if (n !== r.ins) (rows ??= p.rows.slice())[i] = { ...r, ins: n }; });
    return rows ? { ...p, rows } : p;
  };
  song.patterns.forEach((p, k) => {
    const voices = by.voices.has(k) || !by.samples.has(k), samples = by.samples.has(k);
    if (what === 'instruments' ? !voices : !samples) return;
    const q = change(p);
    if (q === p) return;
    if (!voices || !samples) { patterns[k] = q; return; }
    // (no room for a second one: the voices' numbers are the ones that are right)
    if (patterns.length >= PATTERNS_MAX) { if (what === 'instruments') patterns[k] = q; return; }
    own.set(k, patterns.length);
    if (what === 'instruments') { patterns.push(p); patterns[k] = q; } else patterns.push(q);
  });
  const scenes = !own.size ? song.scenes : song.scenes.map(s => { const c = s.cells[last]; return c && own.has(c.pattern) ? { ...s, cells: put(s.cells, last, { ...c, pattern: own.get(c.pattern)! }) } : s; });
  return patterns.length > song.patterns.length || patterns.some((p, k) => p !== song.patterns[k]) ? { ...song, patterns, scenes } : song;
}
const taken = (n: number) => (k: number): number => (k === n ? 0 : k > n ? k - 1 : k);

/** An instrument more, as the last. */
export const trkAddInstrument = (song: TrkSong, ins: TrkInstrument = newInstrument()): TrkSong => (song.instruments.length >= INSTRUMENTS_MAX ? song : { ...song, instruments: [...song.instruments, tidyInstrument(ins)] });
/** A copy of an instrument, as the last (so no row's number changes). */
export function trkDuplicateInstrument(song: TrkSong, i: number): TrkSong {
  const x = song.instruments[i];
  return x && song.instruments.length < INSTRUMENTS_MAX ? { ...song, instruments: [...song.instruments, { ...x, name: trkFreeName(x.name, song.instruments.map(y => y.name)) }] } : song;
}
/** An instrument taken out, the rows numbered after it. `used`: the notes that had it; they stay, without a number, and
 *  are played with the instrument their channel has. The last one there is stays. */
export function trkDeleteInstrument(song: TrkSong, i: number): { song: TrkSong; used: number } {
  if (!song.instruments[i]) return { song, used: 0 };
  const used = trkCountUses(song).instruments[i];
  return { song: song.instruments.length < 2 ? song : { ...renumber(song, 'instruments', taken(i + 1)), instruments: without(song.instruments, i) }, used };
}
/** An instrument moved to another place, the rows numbered after it. (A note before any number in its channel is played
 *  with whichever is the first.) */
export function trkMoveInstrument(song: TrkSong, from: number, to: number): TrkSong {
  const t = fit(to, 0, song.instruments.length - 1);
  if (!song.instruments[from] || t === from) return song;
  return { ...renumber(song, 'instruments', n => movedTo(from, t)(n - 1) + 1), instruments: move(song.instruments, from, t) };
}
/** A sample more, as the last. */
export const trkAddSample = (song: TrkSong, sample: TrkSample): TrkSong => (song.samples.length >= SAMPLES_MAX ? song : { ...song, samples: [...song.samples, tidySong({ samples: [sample] }).samples[0]] });
/** A copy of a sample, as the last; the two share the sound itself. */
export function trkDuplicateSample(song: TrkSong, i: number): TrkSong {
  const x = song.samples[i];
  return x && song.samples.length < SAMPLES_MAX ? { ...song, samples: [...song.samples, { ...x, name: trkFreeName(x.name, song.samples.map(y => y.name)) }] } : song;
}
/** A sample taken out, as an instrument is. */
export function trkDeleteSample(song: TrkSong, i: number): { song: TrkSong; used: number } {
  if (!song.samples[i]) return { song, used: 0 };
  const used = trkCountUses(song).samples[i];
  return { song: { ...renumber(song, 'samples', taken(i + 1)), samples: without(song.samples, i) }, used };
}
/** A sample moved to another place, the rows numbered after it. */
export function trkMoveSample(song: TrkSong, from: number, to: number): TrkSong {
  const t = fit(to, 0, song.samples.length - 1);
  if (!song.samples[from] || t === from) return song;
  return { ...renumber(song, 'samples', n => movedTo(from, t)(n - 1) + 1), samples: move(song.samples, from, t) };
}

// ---- the tempo ------------------------------------------------------------------------------------------------------
/** The frames of an even and an odd row whose sum is `total`, the even one made `swing` frames longer and the odd one as
 *  much shorter. A C64 plays a row in whole frames, so an odd sum makes the even rows a frame longer by itself. */
export function trkSpeedOf(total: number, swing: number): [number, number] {
  const t = Math.max(SPEED_MIN * 2, Math.min(SPEED_MAX * 2, Math.round(total)));
  const even = Math.min(SPEED_MAX, t - SPEED_MIN, Math.ceil(t / 2) + Math.max(0, Math.round(swing)));
  return [even, t - even];
}
/** a speed taken apart again: the two rows' frames together, and the swing that was asked for (never below 0) */
export const trkTempoOf = (speed: readonly [number, number]): { total: number; swing: number } => {
  const total = speed[0] + speed[1];
  return { total, swing: Math.max(0, speed[0] - Math.ceil(total / 2)) };
};

// ---- the whole song -------------------------------------------------------------------------------------------------
/** One SID or two. The samples' channel stays the last. `dropped`: the second SID's cells that are gone with it (their
 *  patterns stay in the song). */
export function trkSetSids(song: TrkSong, sids: 1 | 2): { song: TrkSong; dropped: number } {
  if (sids === song.sids) return { song, dropped: 0 };
  let dropped = 0;
  const scenes = song.scenes.map(s => {
    if (sids === 1) dropped += s.cells.slice(3, 6).filter(c => c).length;
    return { ...s, cells: [...s.cells.slice(0, 3), ...(sids === 2 ? [null, null, null] : []), s.cells[s.cells.length - 1]] };
  });
  return { song: { ...song, sids, scenes }, dropped };
}
/** How the second SID doubles the first: the semitones its voices are over the first one's (0: the same), null when it
 *  has a pattern of its own somewhere or nothing at all is doubled. */
export function trkDoubled(song: TrkSong): number | null {
  if (song.sids !== 2) return null;
  let by: number | null = null;
  for (const { cells } of song.scenes) for (let v = 0; v < 3; v++) {
    const a = cells[v], b = cells[v + 3];
    if (!a !== !b || (a && b && a.pattern !== b.pattern)) return null;
    if (!a || !b) continue;
    if (by !== null && by !== b.transpose - a.transpose) return null;
    by = b.transpose - a.transpose;
  }
  return by;
}
/** The first SID doubled on the second: the same patterns for the voices 4-6 in every scene, `semitones` higher or lower
 *  (all of them as far as the highest and the lowest have room), over what those voices had. A song with one SID is
 *  given back as it is. */
export function trkDoubleSid(song: TrkSong, semitones = 0): TrkSong {
  if (song.sids !== 2) return song;
  const by = fit(semitones, -48, 48, 0), moved = song.scenes.flatMap(s => s.cells.slice(0, 3).flatMap(c => (c ? [c.transpose] : [])));
  const room = moved.length ? Math.max(-48 - Math.min(...moved), Math.min(48 - Math.max(...moved), by)) : 0;
  let changed = false;
  const scenes = song.scenes.map(s => {
    const two = s.cells.slice(0, 3).map((c, v): TrkCell | null => { const was = s.cells[v + 3], t = c ? c.transpose + room : 0; return !c ? null : was?.pattern === c.pattern && was.transpose === t ? was : { pattern: c.pattern, transpose: t }; });
    if (two.every((c, v) => c === s.cells[v + 3])) return s;
    changed = true;
    return { ...s, cells: [...s.cells.slice(0, 3), ...two, s.cells[s.cells.length - 1]] };
  });
  return changed ? { ...song, scenes } : song;
}
/** what a clean-up took away: patterns in no scene, patterns the same as another one, instruments no row has */
export interface TrkCleaned { song: TrkSong; patterns: number; duplicates: number; instruments: number }
/** Unused patterns, patterns that are the same as another, and unused instruments taken away. It sounds as before. */
export function trkCleanUp(song: TrkSong): TrkCleaned {
  const by = played(song), used = (k: number) => by.voices.has(k) || by.samples.has(k);
  const none = !song.patterns.some((_, k) => used(k)), patterns: TrkPattern[] = [], to = new Map<number, number>(), seen = new Map<string, number>();
  let unused = 0, duplicates = 0;
  song.patterns.forEach((p, k) => {
    // (a song has a pattern, if only an unused one)
    if (!used(k) && !(none && !k)) { unused++; return; }
    // (with numbers in it a pattern of the samples' channel is another one than a voice's)
    const kind = p.rows.some(r => r.ins) && !by.voices.has(k) ? 's' : 'v', key = kind + p.rows.map(r => `${r.note},${r.ins},${r.cmd},${r.arg}`).join(' ') + (p.moves ? JSON.stringify(trkMovesText(p.moves)) : ''), old = seen.get(key);
    if (old !== undefined) { duplicates++; to.set(k, old); return; }
    seen.set(key, patterns.length); to.set(k, patterns.length); patterns.push(p);
  });
  let s = song;
  if (unused || duplicates) s = { ...song, patterns, scenes: cellsTo(song, k => to.get(k)!) };
  // the instruments: the first is also that of a note before any number, and of a number there is no instrument for
  const n = song.instruments.length, has = new Set<number>(), voices = played(s).voices;
  s.patterns.forEach((p, k) => {
    if (!voices.has(k)) return;
    let ins = 0;
    for (const r of p.rows) { if (r.ins) { ins = r.ins; has.add(ins > n ? 1 : ins); } else if (!ins && r.note && r.note <= NOTE_MAX) has.add(1); }
  });
  if (!has.size) has.add(1);
  const gone = n - has.size;
  if (gone) {
    const at = new Map([...has].sort((a, b) => a - b).map((k, i) => [k, i + 1]));
    s = { ...renumber(s, 'instruments', k => (k > n ? k - gone : at.get(k) ?? 0)), instruments: song.instruments.filter((_, i) => has.has(i + 1)) };
  }
  return { song: s, patterns: unused, duplicates, instruments: gone };
}

// ---- curves ---------------------------------------------------------------------------------------------------------
/** A curve's handle moved to a frame and a value. It does not pass its neighbours, and the first stays at frame 0.
 *  `shift`: those after it move along in time. */
export function trkMovePoint(curve: TrkCurve, i: number, t: number, v: number, max: number, opts: { shift?: boolean; min?: number } = {}): TrkCurve {
  const p = curve.points, was = p[i], before = p[i - 1], after = p[i + 1];
  if (!was) return curve;
  let at = 0;
  if (before) {
    const free = !after || opts.shift, lo = free ? before.t + 1 : Math.max(before.t + 1, after.t - SEGMENT_FRAMES_MAX), hi = free ? before.t + SEGMENT_FRAMES_MAX : Math.min(before.t + SEGMENT_FRAMES_MAX, after.t - 1);
    at = fit(t, lo, hi, was.t);
  }
  const value = fit(v, opts.min ?? 0, max, was.v), by = at - was.t;
  if (!by && value === was.v) return curve;
  return { ...curve, points: p.map((q, k) => (k === i ? { t: at, v: value } : k > i && by && opts.shift ? { t: q.t + by, v: q.v } : q)) };
}
/** A handle more, at a frame that has none (else the curve is as it was). Without a value it is put on the curve, which
 *  keeps its shape. After the last handle it makes the curve longer. */
export function trkAddPoint(curve: TrkCurve, t: number, v?: number, max = PULSE_MAX, min = 0): TrkCurve {
  const p = curve.points, at = fit(t, 0, p[p.length - 1].t + SEGMENT_FRAMES_MAX), i = p.findIndex(q => q.t >= at), k = i < 0 ? p.length : i;
  if (p.length >= POINTS_MAX || p[k]?.t === at) return curve;
  return { points: insert(p, k, { t: at, v: fit(v ?? curveAt({ ...curve, loop: -1 }, at), min, max) }), loop: curve.loop >= k ? curve.loop + 1 : curve.loop };
}
/** A handle taken out (not the first). Two that are then further apart than a segment can be are brought together. */
export function trkRemovePoint(curve: TrkCurve, i: number): TrkCurve {
  if (i < 1 || !curve.points[i]) return curve;
  return tidyCurve({ points: without(curve.points, i), loop: curve.loop > i ? curve.loop - 1 : curve.loop }, 0xffff, 0, -0xffff);
}
/** The handle a curve goes on from after its last one (-1, or one that cannot be: it stays at the last one's value). */
export function trkSetLoop(curve: TrkCurve, i: number): TrkCurve {
  const loop = curve.points[i + 1] ? i : -1;
  return loop === curve.loop ? curve : { ...curve, loop };
}
export type TrkShape = 'flat' | 'rise' | 'fall' | 'triangle' | 'saw' | 'pluck' | 'random';
export const TRK_SHAPES: readonly TrkShape[] = ['flat', 'rise', 'fall', 'triangle', 'saw', 'pluck', 'random'];
/** A curve of a known shape, so many frames long (up to 5000), between two values. `flat`: `hi` all along; `saw`: up, and
 *  back in the last frame; `pluck`: from `hi` down, fast at first; `random`: another one for each `seed`. `loop`: round
 *  from its beginning. `max`, `min`: the most and the least a value can be (the cutoff's are 0x7ff and 0). */
export function trkShapeCurve(kind: TrkShape, frames: number, lo: number, hi: number, loop: boolean, opts: { seed?: number; max?: number; min?: number } = {}): TrkCurve {
  const n = fit(frames, 1, 5000), max = opts.max ?? PULSE_MAX, min = opts.min ?? 0, a = fit(lo, min, max), b = fit(hi, min, max);
  let shape: [number, number][];
  switch (kind) {
    case 'flat': shape = [[0, b]]; break;
    case 'rise': shape = [[0, a], [n, b]]; break;
    case 'fall': shape = [[0, b], [n, a]]; break;
    case 'triangle': shape = [[0, a], [n / 2, b], [n, a]]; break;
    case 'saw': shape = [[0, a], [n - 1, b], [n, a]]; break;
    case 'pluck': shape = [0, 1 / 8, 1 / 4, 1 / 2, 1].map(x => [x * n, a + (b - a) * (Math.exp(-5 * x) - Math.exp(-5) * x)]); break;
    case 'random': {
      const parts = Math.max(Math.min(16, n), Math.ceil(n / SEGMENT_FRAMES_MAX));
      let x = Math.imul(fit(opts.seed ?? 1, 0, 0x7fffffff) + 1, 0x9e3779b1) | 1;
      const next = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 0xffffffff; };
      shape = Array.from({ length: parts + 1 }, (_, i) => [i * n / parts, a + (b - a) * next()]);
      if (loop) shape[parts][1] = shape[0][1];
    }
  }
  const points: TrkPoint[] = [];
  for (const [x, y] of shape) {
    const last = points[points.length - 1], t = Math.round(x), v = fit(y, min, max);
    if (!last) { points.push({ t: 0, v }); continue; }
    if (t <= last.t) continue;
    // (longer than a segment can be: handles on the way)
    const parts = Math.ceil((t - last.t) / SEGMENT_FRAMES_MAX);
    for (let k = 1; k <= parts; k++) points.push({ t: last.t + Math.round((t - last.t) * k / parts), v: Math.round(last.v + (v - last.v) * k / parts) });
  }
  return { points, loop: loop && points.length > 1 ? 0 : -1 };
}

// ---- steps ----------------------------------------------------------------------------------------------------------
/** what has steps: an instrument, or the two fields of it */
export interface TrkStepped { steps: TrkStep[]; stepLoop: number }
function withStep<T extends TrkStepped>(x: T, i: number, change: Partial<TrkStep>): T {
  const was = x.steps[i];
  if (!was) return x;
  const s = fitStep({ ...was, ...change });
  return s.frames === was.frames && s.wave === was.wave && s.pitch === was.pitch && s.abs === was.abs && s.filter === was.filter ? x : { ...x, steps: put(x.steps, i, s) };
}
const fitStep = (s: TrkStep): TrkStep => ({ frames: fit(s.frames, 1, STEP_FRAMES_MAX), wave: fit(s.wave, 0, 255), pitch: s.abs ? fit(s.pitch, 0, 95, 48) : fit(s.pitch, -48, 48, 0), abs: s.abs, ...(s.filter ? { filter: fit(s.filter, 0, 7) } : {}) });
/** What the filter lets through while a step lasts (1 low, 2 band, 4 high; 0: the step does not say it). */
export const trkSetStepFilter = <T extends TrkStepped>(x: T, i: number, filter: number): T => withStep(x, i, { filter });
/** A step's waveform, as $d404 has it (bit 0: the gate follows the note). */
export const trkSetStepWave = <T extends TrkStepped>(x: T, i: number, wave: number): T => withStep(x, i, { wave });
/** A step's pitch: semitones from the note, or with `abs` a note of its own (0-95). Without `abs` it stays what it was. */
export const trkSetStepPitch = <T extends TrkStepped>(x: T, i: number, pitch: number, abs?: boolean): T => withStep(x, i, abs === undefined ? { pitch } : { pitch, abs });
/** The frames a step lasts (1-254). */
export const trkSetStepFrames = <T extends TrkStepped>(x: T, i: number, frames: number): T => withStep(x, i, { frames });
/** A step more, at a place (after the last at most); without one given it is as the step before it. The step the steps
 *  go round to stays the same one, here and below. */
export function trkInsertStep<T extends TrkStepped>(x: T, at: number, step?: TrkStep): T {
  const i = fit(at, 0, x.steps.length);
  if (x.steps.length >= STEPS_MAX) return x;
  return { ...x, steps: insert(x.steps, i, fitStep(step ?? x.steps[Math.max(0, i - 1)])), stepLoop: x.stepLoop >= i ? x.stepLoop + 1 : x.stepLoop };
}
/** A step taken out; the last one there is stays. */
export function trkRemoveStep<T extends TrkStepped>(x: T, i: number): T {
  if (!x.steps[i] || x.steps.length < 2) return x;
  return { ...x, steps: without(x.steps, i), stepLoop: Math.min(x.steps.length - 2, x.stepLoop > i ? x.stepLoop - 1 : x.stepLoop) };
}
/** A step moved: `to` is the place it has afterwards. */
export function trkMoveStep<T extends TrkStepped>(x: T, from: number, to: number): T {
  const t = fit(to, 0, x.steps.length - 1);
  return !x.steps[from] || t === from ? x : { ...x, steps: move(x.steps, from, t), stepLoop: movedTo(from, t)(x.stepLoop) };
}
/** The step it goes on from after the last (-1, or one there is not: the last one is held). */
export function trkSetStepLoop<T extends TrkStepped>(x: T, i: number): T {
  const loop = x.steps[i] ? i : -1;
  return loop === x.stepLoop ? x : { ...x, stepLoop: loop };
}
/** A chord as steps, a note of it after the other (go round from step 0 to have it go on). */
export const trkStepsFromChord = (semitones: readonly number[], framesEach: number, wave: number): TrkStep[] =>
  (semitones.length ? semitones : [0]).slice(0, STEPS_MAX).map(pitch => fitStep({ frames: framesEach, wave, pitch, abs: false }));

// ---- the envelope ---------------------------------------------------------------------------------------------------
/** what attack 0-15 lasts from nothing to full, and decay and release 0-15 from full to nothing, in milliseconds, as the
 *  SID's papers have it (for a clock of 1 MHz; a PAL C64 is one and a half percent slower) */
export const TRK_ATTACK_MS: readonly number[] = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
export const TRK_DECAY_MS: readonly number[] = [6, 24, 48, 72, 114, 168, 204, 240, 300, 750, 1500, 2400, 3000, 9000, 15_000, 24_000];
/** the cycles between two steps of the envelope (c64/sid-chip.ts has them too) */
const RATE = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
/** the levels at which the way down becomes slower, and how many times slower it is from there */
const SLOWER: readonly (readonly [number, number])[] = [[255, 1], [93, 2], [54, 4], [26, 8], [14, 16], [6, 30], [0, 1]];

const nearest = (ms: number, table: readonly number[]): number => {
  // (as the ear and a handle have it: twice as long is as far as half as long)
  const far = (x: number) => Math.abs(Math.log(x / Math.max(0.1, ms || 0)));
  return table.reduce((best, x, i) => (far(x) < far(table[best]) ? i : best), 0);
};
/** the attack, and the decay or release, whose time is nearest to so many milliseconds */
export const trkNearestAttack = (ms: number): number => nearest(ms, TRK_ATTACK_MS);
export const trkNearestDecay = (ms: number): number => nearest(ms, TRK_DECAY_MS);

/** A point of an envelope: when, and how loud (0-1). `at`: the end of the attack, of the decay, where the gate is let
 *  go, and where it is silent: what a handle is put on. (A decay to full sustain has no point of its own.) */
export interface TrkLevel { ms: number; level: number; at?: 'peak' | 'sustain' | 'off' | 'end' }
/** The envelope of a note whose gate is held for so many frames, to be drawn with straight lines between its points: the
 *  attack is straight, and the way down has a point wherever the SID makes it slower. A gate let go before the attack or
 *  the decay is over cuts them off there. */
export function trkAdsrLevels(ad: number, sr: number, holdFrames: number, clock: 'pal' | 'ntsc' = 'pal'): TrkLevel[] {
  const cycle = 1000 / trkClock({ clock }), hold = Math.max(0, holdFrames) * trkFrame({ clock }) * cycle;
  const step = (r: number) => RATE[r & 15] * cycle, sustain = ((sr >> 4) & 15) * 17;
  const out: TrkLevel[] = [{ ms: 0, level: 0 }];
  const add = (ms: number, level: number, at?: TrkLevel['at']) => out.push(at ? { ms, level: level / 255, at } : { ms, level: level / 255 });
  let ms = 0, level = 0;
  /** down to a level or to a time; `rising`: it was on its way up, and is as slow as where it last passed */
  const down = (to: number, until: number, rate: number, rising: boolean, at: TrkLevel['at']) => {
    let up = rising;
    while (level > to && ms < until) {
      const k = SLOWER.findIndex((_, i) => level > SLOWER[i + 1][0]), goal = Math.max(to, SLOWER[k + 1][0]);
      const each = step(rate) * SLOWER[up && level < SLOWER[k][0] ? k + 1 : k][1], t = (level - goal) * each;
      up = false;
      if (ms + t > until) { level -= (until - ms) / each; ms = until; return; }
      ms += t; level = goal;
      add(ms, level, level === to ? at : undefined);
    }
  };
  const attack = 255 * step(ad >> 4);
  const rising = hold < attack;
  if (rising) { ms = hold; level = 255 * hold / attack; }
  else { ms = attack; level = 255; add(ms, level, 'peak'); down(sustain, hold, ad & 15, false, 'sustain'); }
  if (hold > 0) { ms = hold; add(ms, level, 'off'); }
  down(0, Infinity, sr & 15, rising, 'end');
  if (out[out.length - 1].at !== 'end') out[out.length - 1] = { ...out[out.length - 1], at: 'end' };
  return out;
}
