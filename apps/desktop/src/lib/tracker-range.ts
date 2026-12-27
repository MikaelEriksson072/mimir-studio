/* The rows of a scene that go round by themselves (spec 10.10): the part of it that is played and written in, picked on the
 * bars over the piano roll with the left button (where it begins) and the right one (where it ends). It is no part of the
 * song: how it is played is core's (TrkSpan), and where it is kept the store's (`ranges`). */
import { trkSpanIn, type TrkSong, type TrkSpan } from '@mimir/core';
import { setRange, trk, type TrackerState } from '../store/tracker';
import { barBeat } from './tracker-bar';
import { goLine, rollGrid, say } from './tracker-roll';
import { lineBefore, sayLength } from './tracker-roll-view';

/** px: how near a beat's line a press on the bars is on it */
const NEAR = 6;
/** The row a place on the bars stands for, `x` px from the scene's start: the beat's line that it is on, or else the grid's
 *  line before it, and the nearest one for an end, which is a line and no row. A bar's number is that bar's first row, over
 *  however many rows it is written (`number`: the pointer has been pressed there, and not drawn there). */
export function barsRow(x: number, px: number, { rows, bar, beat }: { rows: number; bar: number; beat: number }, o: { grid: number; end: boolean; number: boolean }): number {
  const i = Math.floor(x / px / bar), near = Math.min(NEAR, beat * px / 4);
  if (o.number && x >= 0 && i * bar < rows && x - i * bar * px < 5 + 7 * `${i + 1}`.length) return i * bar;
  const lines = [i * bar, (i + 1) * bar, Math.round(x / px / beat) * beat, rows].filter(r => r <= rows && Math.abs(r * px - x) <= near).sort((a, b) => Math.abs(a * px - x) - Math.abs(b * px - x));
  const row = lines.length ? lines[0] : o.end ? Math.round(x / px / o.grid) * o.grid : lineBefore(x / px, o.grid);
  return Math.max(0, Math.min(o.end ? rows : rows - 1, row));
}
/** The part with another start. An end that is not after it any more is the scene's end. (null: all of the scene) */
export function withStart(s: TrkSpan | null, row: number): TrkSpan | null { const to = s && s.to > row ? s.to : Infinity; return row > 0 || to < Infinity ? { from: Math.max(0, row), to } : null; }
/** and with another end: a start that is not before it is the scene's. No row is before the first one: that is no end. */
export function withEnd(s: TrkSpan | null, row: number, rows: number): TrkSpan | null {
  if (row <= 0) return s;
  const from = s && s.from < row ? s.from : 0, to = row >= rows ? Infinity : row;
  return from > 0 || to < Infinity ? { from, to } : null;
}

/** the part of the scene that is shown (null: all of it) */
export const rangeNow = ({ ranges, scene, song }: Pick<TrackerState, 'ranges' | 'scene' | 'song'> = trk()): TrkSpan | null => trkSpanIn(ranges[scene], song.scenes[scene].rows);
/** in words, by the song's bars: bar 2, bars 2 to 3, 2.3 to 4.1 (6 beats) */
export function sayRange(s: TrkSpan, rows: number, { bar, beat }: Pick<TrkSong, 'bar' | 'beat'>): string {
  const a = s.from / bar + 1, b = s.to / bar;
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b ? `bar ${a}` : `bars ${a} to ${b}`;
  return `${barBeat(s.from, { bar, beat })} to ${s.to >= rows ? 'the end' : barBeat(s.to, { bar, beat })} (${sayLength(s.to - s.from, beat, bar)})`;
}
const told = (): void => { const st = trk(), s = rangeNow(st); say(s ? `Space plays ${sayRange(s, st.song.scenes[st.scene].rows, st.song)} round and round` : 'Space plays all of the scene round and round'); };

/** what was there as the button was pressed: what is drawn is worked out from that, and drawn back it is as it was */
export interface BarsHeld { end: boolean; was: TrkSpan | null; line: number }
export const barsHeld = (end: boolean): BarsHeld => { const st = trk(); return { end, was: st.ranges[st.scene] ?? null, line: st.cursor.row }; };
/** The bars pressed, or drawn along, at `x` px: the part begins there, and the line is put there too; or it ends there, and a
 *  line that is outside of it is put where it begins. */
export function barsTo(h: BarsHeld, x: number, px: number, number: boolean, alone: boolean): void {
  const st = trk(), { rows } = st.song.scenes[st.scene], row = barsRow(x, px, { ...st.song, rows }, { grid: alone ? 1 : rollGrid(), end: h.end, number });
  const now = h.end ? withEnd(h.was, row, rows) : withStart(h.was, row), had = st.ranges[st.scene] ?? null;
  if (now?.from !== had?.from || now?.to !== had?.to) { setRange(st.scene, now); told(); }
  const s = rangeNow(), line = !h.end ? row : s && (h.line < s.from || h.line >= s.to) ? s.from : h.line;
  if (line !== trk().cursor.row) goLine(line);
}
/** all of the scene goes round again */
export function noRange(): void { setRange(trk().scene, null); told(); }
