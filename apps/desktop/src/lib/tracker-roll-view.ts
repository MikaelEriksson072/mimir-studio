/* How SidTracker's piano roll is laid out (spec 10.10), without a page: which pitch is on which line, how much of the
 * scene and of the keys is seen, where the grid's lines are, what is under the pointer, and lengths in plain words. What
 * is done to the notes is lib/tracker-roll.ts. */
import { NOTE_MAX, noteName, trkGrids, type TrkHeard, type TrkSpan } from '@mimir/core';

/** px: how high the line of a pitch is, at the least and at the most, and that of a sample; and the least a row is wide
 *  while the roll itself says how much of the scene is seen */
export const LINE_MIN = 12, LINE_MAX = 20, LINE_SAMPLE = 28, ROW_MIN = 10;
const within = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** the line of a note, from the top (under 0: a cell moves it over the last key, and it is not drawn), and the note of a line */
export const lineOf = (note: number): number => NOTE_MAX - note;
export const noteAt = (line: number): number => NOTE_MAX - line;
/** a note as it is said: C4, F#3 */
export const sayNote = (note: number): string => noteName(note).replace('-', '');

// ---- how much is seen -----------------------------------------------------------------------------------------------
/** the rows that can be seen at a time: a bar, two, four …, and the whole scene */
export function zooms(rows: number, bar: number): number[] {
  const out: number[] = [];
  for (let n = bar; n < rows; n *= 2) out.push(n);
  return [...out, rows];
}
/** The rows seen when so many bars were asked for; 0: as many as there is room for, with rows that are easy to point at. */
export function seenRows(rows: number, bar: number, width: number, bars: number): number {
  const all = zooms(rows, bar);
  return all.filter(n => (bars > 0 ? n <= bars * bar : width / n >= ROW_MIN)).pop() ?? all[0];
}

export interface RollFit { /** a line's height, px */ h: number; /** the lines over the first one that is seen, with a part of one */ top: number }
/** what is seen of a voice with no notes, in a scene with none: from C-3 to C-6 */
export const NOTHING: readonly number[] = [37, 73];
/** The lines as high as they can be with every note in sight, and those in the middle. When there are too many pitches for
 *  that: all of the voice's own, and as many of the others' as there can be. */
export function fitLines(own: readonly number[], others: readonly number[], height: number): RollFit {
  const inside = (l: readonly number[]) => l.filter(n => n >= 1 && n <= NOTE_MAX), mine = inside(own), rest = inside(others);
  const all = mine.length || rest.length ? [...mine, ...rest] : NOTHING, lo = all.reduce((a, b) => Math.min(a, b)), hi = all.reduce((a, b) => Math.max(a, b));
  const h = within(Math.floor(height / (hi - lo + 3)), LINE_MIN, LINE_MAX), seen = height / h, most = Math.max(0, NOTE_MAX - seen);
  const middle = (a: number, b: number) => within(lineOf((a + b) / 2) + 0.5 - seen / 2, 0, most);
  if (hi - lo + 1 <= seen) return { h, top: middle(lo, hi) };
  const first = mine.length ? mine : all, aim = middle(first.reduce((a, b) => Math.min(a, b)), first.reduce((a, b) => Math.max(a, b)));
  const count = new Map<number, number>();
  for (const n of rest) count.set(lineOf(n), (count.get(lineOf(n)) ?? 0) + 1);
  for (const n of mine) count.set(lineOf(n), (count.get(lineOf(n)) ?? 0) + 10_000);
  let top = aim, best = -1;
  for (let t = 0; t <= Math.ceil(most); t++) {
    const at = Math.min(t, most);
    let n = 0;
    for (const [line, c] of count) if (line >= at - 0.01 && line + 1 <= at + seen + 0.01) n += c;
    if (n > best || (n === best && Math.abs(at - aim) < Math.abs(top - aim))) { best = n; top = at; }
  }
  return { h, top };
}
/** some of the notes are seen, with so many lines over the first one that is and room for `seen` of them */
export const inSight = (notes: readonly number[], top: number, seen: number): boolean => notes.some(n => lineOf(n) + 0.6 >= top && lineOf(n) + 0.4 <= top + seen);
/** px: how far the wheel goes sideways in one go for the view to let go of the song; ms: what is still one go */
const AWAY = 40, ONE_GO = 250;
/** Whether the wheel takes the view away from the song that it goes along with. Up and down is among the keys, and not to
 *  another place in the song: that never does. Sideways it does, but not for the little a finger slips on its way up or down. */
export function wheelAway(): (e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'shiftKey' | 'timeStamp'>) => boolean {
  let gone = 0, then = -Infinity;
  return ({ deltaX, deltaY, shiftKey, timeStamp }) => {
    // (with Shift the wheel goes sideways, whichever of the two the browser says)
    const [x, y] = shiftKey && !deltaX ? [deltaY, 0] : [deltaX, deltaY];
    if (timeStamp - then > ONE_GO) gone = 0;
    then = timeStamp;
    if (Math.abs(x) > Math.abs(y)) gone += x;
    return Math.abs(gone) >= AWAY;
  };
}
/** a channel's bit among those whose notes are not shown behind: the samples have the same one with two SIDs as with one */
export const hideBit = (ch: number, voices: number): number => 1 << (ch === voices ? 7 : ch);
/** The row the view begins at once the row that sounds has come near its right edge, or is not in it: a page on, from the
 *  bar that row is in. */
export function pageFor(row: number, left: number, seen: number, rows: number, bar: number): number {
  if (seen >= rows) return 0;
  return row >= left && row < left + seen * 7 / 8 ? left : Math.min(rows - seen, Math.floor(row / bar) * bar);
}

// ---- the grid -------------------------------------------------------------------------------------------------------
const PARTS: Record<string, string> = { '1/2': '½', '1/3': '⅓', '1/4': '¼', '1/5': '⅕', '1/6': '⅙', '1/8': '⅛' };
/** the grids of a song's beat, as they are shown */
export const rollGrids = (beat: number, bar: number): { rows: number; name: string }[] => trkGrids(beat, bar).map(g => ({ rows: g.rows, name: g.name.replace(/^1\/\d+/, x => PARTS[x] ?? x) }));
/** The grid that was chosen, in rows, and where the song's beat has no such one the next finer; with none chosen that of
 *  so many to the beat. */
export function gridRows(beat: number, bar: number, kept: number | undefined, parts: number): number {
  const all = trkGrids(beat, bar).map(g => g.rows), want = kept ?? beat / parts;
  return all.filter(r => r <= want).pop() ?? all[0];
}
/** the grid's line at a row or before it */
export const lineBefore = (row: number, grid: number): number => Math.floor(row / grid + 1e-9) * grid;
/** the row so many after one, where notes are written one after the other: round in the part that goes round, if it is in it */
export function rowOn(row: number, by: number, rows: number, part: TrkSpan | null): number {
  const { from, to } = part && row >= part.from && row < part.to ? part : { from: 0, to: rows };
  return from + (row + by - from) % (to - from);
}
/** the place nearest to `x` of the grid's lines and of `own`, where it was */
export function snap(x: number, grid: number, own?: number): number {
  const line = Math.round(x / grid) * grid;
  return own !== undefined && Math.abs(own - x) <= Math.abs(line - x) ? own : line;
}
/** where a note is cut in two that sounds from one row to another: the grid's line inside it nearest to `x`, or a row's
 *  when it has no such line (0: it is a row long, there is nothing to cut) */
export function cutAt(x: number, from: number, to: number, grid: number): number {
  for (const g of [grid, 1]) {
    const first = Math.floor(from / g + 1e-9) * g + g, last = Math.ceil(to / g - 1e-9) * g - g;
    if (first <= last) return within(Math.round(x / g) * g, first, last);
  }
  return 0;
}
/** a length in words, by the song's beat: ½ beat, 1 beat, 2¼ beats, 2 bars, and where the beat has no such part 5 rows */
export function sayLength(rows: number, beat: number, bar: number): string {
  const n = (k: number, what: string) => `${k} ${what}${k === 1 ? '' : 's'}`, whole = Math.floor(rows / beat), over = rows % beat;
  if (rows >= bar && rows % bar === 0) return n(rows / bar, 'bar');
  if (!over) return n(whole, 'beat');
  const part = over * 4 === beat * 3 ? '¾' : over * 3 === beat * 2 ? '⅔' : beat % over === 0 ? PARTS[`1/${beat / over}`] : undefined;
  return part ? `${whole || ''}${part} beat${whole ? 's' : ''}` : n(rows, 'row');
}

// ---- what is under the pointer --------------------------------------------------------------------------------------
/** px: how much of a note's end is taken hold of to make it longer, inside it and past it; and how wide a short one is */
const END_IN = 7, END_OUT = 4;
export const NOTE_LEAST = 4;
export interface RollHit { /** which of the notes */ i: number; /** its right end */ end: boolean; /** the end, but past it: a click there is beside the note */ past?: true }
/** The note at a place, `x` px from the scene's start, on a line; where two touch, the end is the first one's. */
export function hitNote(notes: readonly TrkHeard[], x: number, line: number, px: number, on: (n: TrkHeard) => number): RollHit | null {
  let past: RollHit | null = null;
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (on(n) !== line) continue;
    const a = n.at * px, b = Math.max(a + NOTE_LEAST, n.to * px);
    if (x >= a && x < b) return { i, end: x >= b - Math.min(END_IN, (b - a) / 3) };
    if (x >= b && x < b + END_OUT) past = { i, end: true, past: true };
  }
  return past;
}
