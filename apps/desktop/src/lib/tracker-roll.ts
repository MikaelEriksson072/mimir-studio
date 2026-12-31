/* SidTracker's piano roll (spec 10.10): the notes of the voice that is picked, drawn, moved, made longer, cut in two and
 * put on the beat, with the mouse (rollDown, rollMove, rollUp: they are given rows and lines, no pixels of the page), the
 * keys (rollKey) and the buttons. What the pattern's rows become is core's (tracker/roll.ts), and what is heard where
 * core's too (tracker/heard.ts); how the roll is laid out is lib/tracker-roll-view.ts.
 *
 * A note is known by the row of the pattern it begins on: `at` has those that are marked. An edit is worked out from the
 * rows as they were when the notes were taken hold of, not from the step before (Run): what they go over comes back as
 * they go on, with the arrow keys as in a drag. What others change meanwhile, a note that is played or the tempo, stays. */
import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { create } from 'zustand';
import {
  CMD, NOTE_MAX, NOTE_OFF, PATTERN_ROWS_MAX, trkBlocks, trkBlocksInstrument, trkChannels, trkClipIn, trkCopyBlocks, trkDoublePattern, trkDrawBlock, trkEffects, trkEraseBlocks, trkHeard, trkJoinBlocks, trkMoveBlocks, trkNewPatternIn, trkPaintBlocks, trkPasteBlocks, trkQuantize, trkResizePattern, trkRingsInto, trkRollIn,
  trkSampleMs, trkSetRows, trkSizeBlocks, trkSpan, trkSpanIn, trkSplitBlock, trkUniquePattern, trkVoices, type TrkBlock, type TrkBlockClip, type TrkClip, type TrkHeard, type TrkLong, type TrkQuantized, type TrkRolled, type TrkRollIn, type TrkRow, type TrkSong,
} from '@mimir/core';
import { do_, edit, editDone, editHeld, firstOf, redo, setPref, trk, TRK_VIEWS, undo, useTracker, useTrkNow, writing, type TrackerState, type TrkView } from '../store/tracker';
import { goes } from './tracker-clips';
import { openPresets, trySound, tryOver } from './tracker-bring';
import { cutAt, gridRows, hitNote, lineBefore, lineOf, noteAt, rollGrids, rowOn, sayLength, sayNote, snap, type RollHit } from './tracker-roll-view';
import type { MovePlace } from './tracker-moves';
import type { FxGrip, FxPlace } from './tracker-roll-fx';
import { cmdOf, goScene, goTo, letFree, notesPasted, pickVoice, sayMoved, sayRows, useTrkEdit, type PopAt } from './tracker-typing';
import { trkChannelName, trkUi } from './tracker-ui';

export type RollTool = 'draw' | 'paint' | 'select' | 'split' | 'erase';
/** What is under the pointer: a note of the voice or its end, by its place among those heard; another voice's; the scene's
 *  row and the line of a free place, and how long a note put there would be. */
export type RollOver = { on: 'note' | 'end'; i: number; cut: number } | { on: 'other'; ch: number; i: number; row: number; line: number; rows: number } | { on: 'free'; row: number; line: number; rows: number };
/** something the foot says once an edit is done, with what can be done about it */
export interface RollSaid { text: string; acts: readonly { label: string; title: string; run: () => void }[] }
export interface RollState {
  tool: RollTool;
  /** the notes that are marked, by the pattern's rows they begin on */
  at: readonly number[];
  /** the rows of the next note (0: a beat), and of the next sample (0: as long as there is of it) */
  len: number; hit: number;
  /** something is held with the mouse */
  held: boolean;
  over: RollOver | null;
  /** the frame that is drawn round notes, in rows of the scene and lines */
  frame: { x0: number; y0: number; x1: number; y1: number } | null;
  said: RollSaid | null;
  /** where Quantize would put the notes it moves, while its button is pointed at */
  ahead: readonly TrkBlock[] | null;
  /** The effect that is picked (lib/tracker-roll-fx.ts): the pattern's row it begins on, -1: none. Its box, open from where it
   *  is on screen; and what of the effects is under the pointer: on the notes, and in the lane under them. `by`: the note whose
   *  knobs stay out though the pointer has left it, on its way to one of them (-1: none). */
  fx: number; box: PopAt | null; grip: FxGrip | null; lane: FxPlace | null; by: number;
  /** what is under the pointer in a lane of the wheels' and knobs' movements, or drawn there (lib/tracker-moves.ts) */
  moves: MovePlace | null;
  /** what is said beside something that is drawn: at a row of the scene and a note, with a part of one */
  tip: { x: number; note: number; text: string } | null;
  /** counts the times another scene, voice or song was shown: what is seen of the keys is chosen anew then; and the songs
   *  that were opened */
  shown: number; opened: number;
  /** the bars over the notes are pointed at */
  bars: boolean;
  /** all of the scene is seen, or a bar of it: it can be seen from no further away, or no closer */
  whole: boolean; near: boolean;
}
export const useRoll = create<RollState>(() => ({ tool: 'draw', at: [], len: 0, hit: 0, held: false, over: null, frame: null, said: null, ahead: null, fx: -1, box: null, grip: null, lane: null, by: -1, moves: null, tip: null, shown: 0, opened: 0, bars: false, whole: true, near: false }));
const roll = useRoll.getState, put = (p: Partial<RollState>): void => useRoll.setState(p);
/** Said at the foot until something else is done, and at most for this long, ms: then it tells again what the mouse does.
 *  What offers something to press stays. */
const SAID = 8000;
export const say = (text: string, acts: RollSaid['acts'] = []): void => {
  const said = { text, acts };
  put({ said });
  if (!acts.length) setTimeout(() => { if (roll().said === said) put({ said: null }); }, SAID);
};
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const sameAt = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const isNote = (r: TrkRow | undefined): boolean => !!r && r.note > 0 && r.note <= NOTE_MAX;
/** `a note`, `3 notes` */
export const sayNotes = (n: number): string => (n === 1 ? 'a note' : `${n} notes`);

// ---- where the roll is ----------------------------------------------------------------------------------------------
/** the pattern in hand, that of the picked channel in the scene (-1: it has none), with the semitones its notes are moved
 *  there and the scene's rows */
export interface RollHere { song: TrkSong; scene: number; ch: number; samples: boolean; pattern: number; moved: number; rows: readonly TrkRow[]; long: number }
export function rollHere({ song, scene, cursor: { ch } }: Pick<TrackerState, 'song' | 'scene' | 'cursor'> = trk()): RollHere {
  const s = song.scenes[scene], cell = s.cells[ch], samples = ch === trkVoices(song);
  return { song, scene, ch, samples, pattern: cell?.pattern ?? -1, moved: samples ? 0 : cell?.transpose ?? 0, rows: cell ? song.patterns[cell.pattern].rows : [], long: s.rows };
}
const heards = new WeakMap<TrkSong, TrkHeard[][][]>(), hows = new WeakMap<TrkSong, TrkRollIn[]>(), blocks = new WeakMap<TrkRollIn, TrkBlock[]>();
/** what is heard of a scene's channels, and what the edits have to know of a pattern's places: both kept with the song */
export function heardIn(song: TrkSong, scene: number): TrkHeard[][] {
  let all = heards.get(song);
  if (!all) heards.set(song, all = []);
  return all[scene] ??= trkHeard(song, scene);
}
export function howIn(song: TrkSong, scene: number, ch: number): TrkRollIn {
  let all = hows.get(song);
  if (!all) hows.set(song, all = []);
  return all[scene * 8 + ch] ??= trkRollIn(song, scene, ch);
}
/** the notes of the pattern in hand */
export function rollBlocks(h = rollHere()): TrkBlock[] {
  const how = howIn(h.song, h.scene, h.ch), had = blocks.get(how);
  if (had) return had;
  const now = trkBlocks(h.rows, how);
  blocks.set(how, now);
  return now;
}
/** the voice's notes as they are heard, and the line one of them is on */
export const own = (h: RollHere): TrkHeard[] => heardIn(h.song, h.scene)[h.ch];
export const onLine = (samples: boolean) => (n: TrkHeard): number => (samples ? n.ins - 1 : lineOf(n.note));
/** the grid the notes are drawn and moved on, and the one Quantize puts them on, in rows */
export const rollGrid = ({ song: { beat, bar }, sizes }: Pick<TrackerState, 'song' | 'sizes'> = trk()): number => gridRows(beat, bar, sizes.rollGrid, 4);
export const rollQuant = ({ song: { beat, bar }, sizes }: Pick<TrackerState, 'song' | 'sizes'> = trk()): number => gridRows(beat, bar, sizes.rollQuant, 2);
export const rollSize = (key: string, value: number): void => setPref('sizes', { ...trk().sizes, [key]: value });
/** the rows the next note is long */
const nextLen = (samples: boolean): number => (samples ? roll().hit || Infinity : roll().len || trk().song.beat);
const setLen = (rows: number, samples: boolean): void => put(samples ? { hit: rows === Infinity ? 0 : rows } : { len: rows });

// ---- what is marked -------------------------------------------------------------------------------------------------
/** what was marked in the song as it was, or the effect that was picked, and in which channel of which scene: there Undo has
 *  it back */
interface Marks { scene: number; ch: number; at: readonly number[]; fx: number }
const marks = new WeakMap<TrkSong, Marks>();
const keepMarks = (at: readonly number[]): void => { const { song, scene, cursor: { ch } } = trk(); marks.set(song, { scene, ch, at, fx: roll().fx }); };
const marksIn = (h: RollHere): Marks | null => { const k = marks.get(h.song) ?? marks.get(firstOf(h.song)); return k && k.scene === h.scene && k.ch === h.ch ? k : null; };
/** (an effect that is picked is let go as notes are marked) */
export function mark(at: readonly number[]): void { put(at.length ? { at, fx: -1, box: null } : { at }); keepMarks(at); }
/** What is marked by something that is held: when that has passed the song as it was, what was marked there before is what
 *  Undo has back (and what is let go in it is kept then: rollUp). */
const markHeld = (t: Target, at: readonly number[]): void => { if (hold && trk().song === t.was) put({ at }); else mark(at); };
/** An effect picked, by the row it begins on (-1: none): no note is marked then. */
export function markFx(row: number): void { put(row < 0 ? { fx: -1, box: null } : { at: [], fx: row }); if (!hold || trk().song !== hold.t?.was) keepMarks(roll().at); }
export const rollMark = (at: readonly number[]): void => { letFree(); put({ said: null }); mark([...at].sort((a, b) => a - b)); };
/** all the notes that the scene plays of the pattern */
export const rollMarkAll = (): void => { const h = rollHere(); rollMark(rollBlocks(h).filter(b => b.row < h.long).map(b => b.row)); };
/** Nothing but what the patterns move is another: a wheel that is turned while the song plays does that ten times a second. */
const onlyMoved = (a: TrkSong, b: TrkSong): boolean => a.patterns.length === b.patterns.length && (Object.keys(b) as (keyof TrkSong)[]).every(k => k === 'patterns' || a[k] === b[k]) && b.patterns.every((p, i) => p.rows === a.patterns[i].rows);
let mine = false;
const NO_FX = { fx: -1, box: null, grip: null, lane: null, by: -1, moves: null } as const;
useTracker.subscribe((s, p) => {
  if (s.song === p.song && s.scene === p.scene && s.cursor.ch === p.cursor.ch) return;
  const a = rollHere(s), b = rollHere(p), other = !s.past.length && !s.future.length && s.song !== p.song, had = marksIn(a), back = s.song === p.past[p.past.length - 1]?.song || s.song === p.future[p.future.length - 1]?.song;
  // (another voice, scene, song or pattern: nothing is marked there yet, and what is held is let go. A copy of the same rows
  // is not another pattern, nor is the first one a voice gets, but for one with notes that is chosen for it; and none is
  // that Undo took away or brought back)
  const pattern = a.pattern >= 0 && a.pattern !== b.pattern && (b.pattern >= 0 ? a.rows !== b.rows : !back && a.rows.some(isNote));
  if (a.scene !== b.scene || a.ch !== b.ch || other || (!mine && !had && pattern)) { drop(); stood = new WeakMap(); put({ at: [], ...NO_FX, said: null, over: null, ahead: null, shown: roll().shown + 1, ...(other ? { opened: roll().opened + 1, len: 0, hit: 0 } : {}) }); return; }
  if (mine || s.song === p.song || (!back && onlyMoved(s.song, p.song))) return;
  // (nor is one marked that the scene does not come to any more)
  const at = (had?.at ?? (a.pattern === b.pattern || a.rows === b.rows ? roll().at : [])).filter(r => r < a.long && isNote(a.rows[r])), was = roll().fx, fx = had?.fx ?? was;
  put({ said: null, over: null, ahead: null, ...(sameAt(at, roll().at) ? {} : { at }), ...(fx >= 0 && !at.length && a.rows[fx]?.cmd ? { fx, grip: null, lane: null, ...(fx === was ? {} : { box: null }) } : was >= 0 ? NO_FX : { grip: null, lane: null, by: -1 }) });
});

// ---- the pattern given other rows -----------------------------------------------------------------------------------
/** What an edit begins from: the song as it is, and as it is with a pattern for the channel when it had none. While the edit
 *  goes on: `last`, what was made of it, and `theirs`, the rows of the pattern that others have written since, if they have
 *  changed anything in the song. */
export interface Target { was: TrkSong; song: TrkSong; last: TrkSong; pattern: number; rows: readonly TrkRow[]; how: TrkRollIn; theirs?: Map<number, TrkRow> }
/** The song with a pattern for a channel that has none in a scene (the same song: there is no room for one). A note from the
 *  scene before was let go as this one began, where nothing was: it still is. */
export function withPattern(song: TrkSong, scene: number, ch: number): TrkSong {
  const s = trkNewPatternIn(song, scene, ch), p = s.scenes[scene].cells[ch]?.pattern;
  return s === song || p === undefined || ch >= trkVoices(song) || !trkRingsInto(song, scene, ch) ? s : trkSetRows(s, p, s.patterns[p].rows.map((r, i) => (i ? r : { ...r, note: NOTE_OFF })));
}
const FULL = 'There is no room for another pattern: a song has 200 at the most.';
export function target(ch = trk().cursor.ch): Target | null {
  letFree();
  const { song, scene } = trk(), cell = song.scenes[scene].cells[ch], digi = trkVoices(song);
  let s = song;
  if (!cell) {
    s = withPattern(song, scene, ch);
    if (s === song) { trkUi.toast(FULL, 'err'); return null; }
  } else if (song.scenes.some(x => x.cells.some((c, k) => c?.pattern === cell.pattern && (k === digi) !== (ch === digi)))) s = trkUniquePattern(song, scene, ch);
  const { pattern } = s.scenes[scene].cells[ch]!;
  return { was: song, song: s, last: song, pattern, rows: s.patterns[pattern].rows, how: howIn(s, scene, ch) };
}
/** The pattern's rows in the song (`at`: those the notes in hand begin on); when they are those the edit began from, so is
 *  the song. */
export function write(t: Target, { rows, at }: { rows: readonly TrkRow[]; at: readonly number[] }, what: string, merge?: string, gap?: number): void {
  // (others have changed the song since something was marked in it: Undo has back what is marked now)
  if (!marksIn(rollHere())) keepMarks(roll().at);
  mine = true;
  edit(what, s => {
    // (a note that is played, the tempo, a name: what others change meanwhile stays)
    if (s !== t.was && s !== t.last) {
      const theirs = t.theirs ??= new Map<number, TrkRow>(), { rows: had } = t.last.patterns[t.pattern] ?? t.song.patterns[t.pattern];
      s.patterns[t.pattern]?.rows.forEach((r, i) => { if (r !== had[i]) theirs.set(i, r); });
    }
    // (but on its own row a note in hand wins, and what is let go gives way to a note: it is there again when that goes on)
    if (t.theirs) return trkSetRows(s, t.pattern, rows.map((r, i) => { const x = t.theirs!.get(i); return !x || (isNote(r) && (x.note === NOTE_OFF || at.includes(i))) ? r : x; }));
    const n = trkSetRows(t.song, t.pattern, rows);
    return n === t.song ? t.was : n;
  }, merge, gap);
  mine = false;
  t.last = trk().song;
  // (and Redo what is marked in what it has become, if nothing else will be)
  if (!marksIn(rollHere())) keepMarks(roll().at);
}
export const sayLost = (n: number): string => (n ? `${n === 1 ? 'A command had' : `${n} commands had`} no room there and ${n === 1 ? 'is' : 'are'} gone` : '');
/** the pattern changed at once, and what the edit was about marked (`marked`: that instead) */
function change(what: string, f: (rows: readonly TrkRow[], how: TrkRollIn) => TrkRolled, marked?: readonly number[]): TrkRolled | null {
  const t = target();
  if (!t) return null;
  const r = f(t.rows, t.how);
  put({ said: null });
  write(t, r, what); editDone();
  mark(marked ?? r.at);
  if (r.lost) say(sayLost(r.lost));
  return r;
}

/** How long a note is asked to be, where it stood then (`by`). `want`: also past the end (a part of a row more than there
 *  are: it sounds on there), and less than a row: the step back gives what there was. `shut`: as long as that the end only
 *  cuts it, for it was moved there: what is asked over that sounds on. */
interface Asked extends TrkLong { want: number; by: number; shut: number }
const OPEN = 0.25;
/** what is done to the notes that are held: rows on, semitones up (in the samples' channel samples up, and `pitch` those),
 *  and how long each of them is, when that was asked for */
export interface Moves { by: number; up: number; pitch: number; long: readonly Asked[] }
const STILL: Moves = { by: 0, up: 0, pitch: 0, long: [] };
/** Notes that are moved and made longer, over several drags and presses of a key: each is worked out from the rows as they
 *  were at first (`from`), with all that was done since (`sum`). `long`: the rows each of them was heard then; `made`: what
 *  it is now, with how many notes there are more, as copies, and how many commands that have no room there. */
interface Made { rows: readonly TrkRow[]; at: readonly number[]; sum: Moves; lost: number; more: number }
interface Run { no: number; from: Target; copies: boolean; at: readonly number[]; sum: Moves; long: readonly number[]; made: Made; make: (m: Moves) => Made }
/** Where the runs stood, by the rows they had made and the notes that were marked: when these are the pattern's again, by
 *  Undo or Escape too, the run of what is marked goes on from there. And with rows that anybody else has made it is over. */
type Stood = ReadonlyMap<string, { run: Run; made: Made }>;
let stood = new WeakMap<readonly TrkRow[], Stood>(), runs = 0;
/** (in one place in the same rows: notes that are alike can change places, and nothing in the rows does) */
const stand = (rows: readonly TrkRow[], run: Run, made: Made): void => { stood.set(rows, new Map([...stood.get(rows) ?? []].filter(([, x]) => x.run !== run).concat([[made.at.join(), { run, made }]]))); };
const newRun = (t: Target, copies: boolean, at: readonly number[], long: readonly number[], make: Run['make']): Run => ({ no: ++runs, from: t, copies, at, sum: STILL, long, made: { rows: t.rows, at, sum: STILL, lost: 0, more: 0 }, make });
/** what a run has to know of where the pattern is played, but for what its own notes make of that (`rings`) */
const howOf = (h: TrkRollIn): string => JSON.stringify([h.frames, h.last, h.played, h.transpose, ...[h.legato, h.own, h.off].map(x => [...x ?? []])]);
const sameHow = (a: Target, b: Target): boolean => a.song.samples === b.song.samples && a.song.clock === b.song.clock && howOf(a.how) === howOf(b.how);

/** the samples from the lowest line to the highest */
const lanesOf = (song: TrkSong): number[] => song.samples.map((_, i) => song.samples.length - i);
/** the rows a note is heard in the scene, and with a part of one counted as whole */
const heardOf = (b: TrkBlock, { played = Infinity }: TrkRollIn): number => Math.min(b.heard, played > b.row ? played - b.row : Infinity);
export const rowsOf = (b: TrkBlock, how: TrkRollIn): number => Math.max(1, Math.ceil(heardOf(b, how) - 1e-9));
/** the row that what is played of a pattern ends before, seen from one of its rows: that of the scene, or of the pattern */
const stopOf = (t: Target, row: number): number => { const n = t.rows.length, stop = Math.min(n, t.how.played ?? n); return row < stop ? stop : n; };
/** the rows there are of a sample that is over by itself (0: it is no such note), and those when nothing ends it before that:
 *  another one that starts is no end of its own */
const allOf = (b: TrkBlock, how: TrkRollIn): number => { const n = how.lasts?.(b.ins, b.note) ?? Infinity; return n < Infinity ? Math.max(1, Math.ceil(n - 1e-9)) : 0; };
const wholeOf = (b: TrkBlock, { rows, how }: Pick<Target, 'rows' | 'how'>): number => (rowsOf(b, {}) >= allOf(b, how) || (rows[b.row + b.rows]?.note !== NOTE_OFF && !b.cmds.some(c => c.cmd === CMD.cut)) ? allOf(b, how) : 0);
/** the length of a note taken for the next one: a sample that nothing ends, for as long as there is of it */
const lenOf = (b: TrkBlock, h: RollHere, rows: number): void => setLen(h.samples && wholeOf(b, { rows: h.rows, how: howIn(h.song, h.scene, h.ch) }) ? Infinity : rows, h.samples);
/** How long the notes (`at`: where they were) are asked to be where they are now: what the end hid of one is there again as
 *  it is moved from it, and it sounds on only where more is asked than there is room for. */
const longAt = (t: Target, at: readonly number[], long: readonly Asked[], by: number): readonly TrkLong[] => long.map((x, i) => (x.by === by ? x : { rows: Math.max(1, Math.round(x.want)), open: x.open && x.want > stopOf(t, at[i] + by) - at[i] - by }));
/** how far notes went, for there may have been no room for all of it */
function went(was: readonly TrkBlock[], r: TrkRolled, how: TrkRollIn, lanes: readonly number[] | undefined): Pick<Moves, 'by' | 'up' | 'pitch'> {
  const a = was[0], b = trkBlocks(r.rows, how).find(x => x.row === r.at[0]);
  return a && b ? { by: b.row - a.row, up: lanes ? lanes.indexOf(b.ins) - lanes.indexOf(a.ins) : b.note - a.note, pitch: lanes ? b.note - a.note : 0 } : STILL;
}
/** the run the marked notes are in, or a new one */
function runOf(t: Target, at: readonly number[]): Run {
  const k = stood.get(t.rows)?.get(at.join());
  if (k && k.run.from.pattern === t.pattern && sameHow(k.run.from, t)) return Object.assign(k.run, { at: k.made.at, sum: k.made.sum, made: k.made });
  const { rows, how } = t, was = trkBlocks(rows, how).filter(b => at.includes(b.row)), lanes = how.samples ? lanesOf(t.song) : undefined;
  const run = newRun(t, false, at, was.map(b => wholeOf(b, t) || rowsOf(b, how)), m => {
    const r = trkMoveBlocks(rows, at, { ...m, long: longAt(t, at, m.long, m.by), lanes }, how);
    return { rows: r.rows, at: r.at, lost: r.lost, more: 0, sum: { ...m, ...went(was, r, how, lanes) } };
  });
  stand(rows, run, run.made);
  return run;
}
/** How long each of the notes of a run is asked to be when they are made longer, all by as many rows. `lead`: the one whose
 *  end is held, which is as long as it is seen. `seen`: what is hidden of all of them, by the next note or the end, is not
 *  counted, so that a step back is seen. */
function lengths(t: Target, r: Run, lead = -1): (longer: number, seen?: boolean) => Asked[] {
  const now = new Map(trkBlocks(t.rows, t.how).map(b => [b.row, b])), { by, long } = r.sum;
  const each = r.at.map((row, i) => {
    // (a sample that is not over by the end sounds on there by itself)
    const b = now.get(row), whole = b ? wholeOf(b, t) : 0, on = !!b && (b.open || (whole > 0 && b.heard > stopOf(t, row) - row - 1e-9)), seen = b ? rowsOf(b, t.how) + (on ? OPEN : 0) : 1, had = row === lead ? undefined : long[i];
    const want = row === lead ? seen : had ? had.want : whole || (on ? seen : Math.max(r.long[i], seen));
    return { row, all: b ? allOf(b, t.how) : 0, on, seen, want, shut: row === lead ? 0 : on ? had?.shut ?? 0 : Math.max(want, had?.by === by ? had.shut : 0) };
  });
  const over = each.map(x => x.want - x.seen), hid = Math.max(0, Math.min(...over)) + Math.min(0, Math.max(...over));
  return (longer, seen) => each.map(x => {
    const want = x.want - (seen ? hid : 0) + (x.row === lead ? longer : Math.round(longer)), room = stopOf(t, x.row) - x.row, shut = !seen ? x.shut : hid > 0 ? x.shut - hid : Math.min(x.shut, room);
    // (a sample that is asked for as far as past the end is as long as there is of it)
    const open = want > room && (want > shut || (x.on && longer > 0));
    return { want: open && want < room + 1 ? Math.max(want, x.all) : want, by, shut, rows: clamp(Math.round(want), 1, room), open };
  });
}
/** Notes that were copied, put in from a row: `over`: in place of all that begins where they go, or only of what begins on
 *  the very rows. They can be moved on, and what they went over is there again: the ones they are a copy of too. */
function runOfClip(t: Target, row: number, clip: TrkBlockClip, over: boolean): Run {
  const { rows, how } = t, c = trkClipIn(clip, how), end = row < (how.played ?? rows.length) ? Math.min(rows.length, how.played ?? rows.length) : rows.length, kept = c.blocks.filter(b => row + b.row < end), lanes = how.samples ? lanesOf(t.song) : undefined, moved = how.transpose ?? 0;
  const last = kept[kept.length - 1]?.row ?? 0, notes = kept.map(b => b.note), low = Math.min(...notes), high = Math.max(...notes), lows = kept.map(b => lanes?.indexOf(b.ins) ?? 0);
  return newRun(t, true, [], kept.map(b => b.rows), m => {
    const by = clamp(m.by, -row, end - 1 - last - row), pitch = lanes ? clamp(m.pitch, 1 - low, NOTE_MAX - high) : 0, up = lanes ? clamp(m.up, -Math.min(...lows), lanes.length - 1 - Math.max(...lows)) : clamp(m.up, Math.min(0, Math.max(1, 1 - moved) - low), Math.max(0, Math.min(NOTE_MAX, NOTE_MAX - moved) - high));
    if (!over && !by && !up && !pitch && !m.long.length) return { rows, at: kept.map(b => row + b.row), lost: 0, more: 0, sum: STILL };
    const some = kept.map(b => ({ ...b, ...(lanes ? { ins: lanes[lanes.indexOf(b.ins) + up] ?? b.ins, note: b.note + pitch } : { note: b.note + up }) }));
    const a = trkPasteBlocks(rows, row + by, { ...c, blocks: some, rows: over ? c.rows : 0 }, how), r = m.long.length ? trkMoveBlocks(a.rows, a.at, { long: longAt(t, kept.map(b => row + b.row), m.long, by) }, how) : a;
    return { rows: r.rows, at: r.at, lost: a.lost, more: kept.length, sum: { ...m, by, up, pitch } };
  });
}
/** A run gone on to where it is asked to; false: nothing is changed in the song by that. */
function go(t: Target, r: Run, m: Moves, what: string, merge: string, gap?: number): boolean {
  const a = r.make(m), { song } = trk(), s = song === t.was ? t.song : song, on = trkSetRows(s, t.pattern, a.rows) !== s;
  if (on) write(t, a, what, merge, gap);
  Object.assign(r, { at: a.at, made: a, sum: a.sum });
  // (a note that comes to where one like it was, and that one to where it came from: the song is the same, but it is the
  // other that is marked, and that goes on)
  if (!on && sameAt(a.at, roll().at)) return false;
  stands(t, r);
  markHeld(t, a.at);
  return on;
}
/** A run stands where it has come to, but not in what others have written since. And copies that lie on what they are copies
 *  of are none: they are the notes themselves. */
function stands(t: Target, r: Run): void {
  const { song } = trk(), { rows } = song.patterns[t.pattern] ?? {};
  if (rows && song === t.last && !t.theirs && !(r.copies && t === r.from && rows === t.rows)) stand(rows, r, r.made);
}
/** a step of a key or a button: rows on, semitones up (or samples, and `pitch` those), rows longer */
export interface Step { by?: number; up?: number; pitch?: number; longer?: number }
/** What a step makes of a run: all of it or nothing (null), so that the step back brings the notes home. But a step to the
 *  side that has no room is as long as to where all of them stand on the grid, if there is such a place. */
function stepped(t: Target, r: Run, { by = 0, up = 0, pitch = 0, longer = 0 }: Step): Moves | null {
  const { sum, at } = r;
  if (longer) { const to = lengths(t, r); return [false, true].map(seen => ({ ...sum, long: to(longer, seen) })).find(m => trkSetRows(t.song, t.pattern, r.make(m).rows) !== t.song) ?? null; }
  const first = at[0], last = at[at.length - 1], stop = stopOf(t, last), grid = Math.abs(by), short = by < 0 ? -first : lineBefore(stop - 1, grid || 1) - last;
  const on = first + by >= 0 && last + by < stop ? by : short * by > 0 && at.every(x => (x + short) % grid === 0) ? short : 0, m = { ...sum, by: sum.by + on, up: sum.up + up, pitch: sum.pitch + pitch }, a = r.make(m).sum;
  return (on || up || pitch) && a.by === m.by && a.up === m.up && a.pitch === m.pitch ? m : null;
}
/** why a step was not taken */
function noStep(t: Target, r: Run, { by = 0, up = 0, pitch = 0, longer = 0 }: Step): string {
  const { at } = r, { beat, bar } = t.song, last = at[at.length - 1], moved = t.how.transpose ?? 0, one = at.length === 1, { samples } = t.how, turn = samples ? pitch : up;
  if (by && (by < 0 ? at[0] : stopOf(t, last) - 1 - last) > 0) return `No room for a step of ${sayLength(Math.abs(by), beat, bar)} to the ${by < 0 ? 'left' : 'right'}: a finer grid has shorter ones`;
  if (by) return `${one ? 'It' : `The ${by < 0 ? 'first' : 'last'} of them`} is ${by < 0 ? 'at the start' : 'in the last row'} already`;
  if (turn) { const end = turn > 0 ? Math.min(NOTE_MAX, NOTE_MAX + moved) : Math.max(1, 1 + moved); return `${sayNote(end)} is the ${turn > 0 ? 'highest' : 'lowest'} note${end > 1 && end < NOTE_MAX ? ` here: the scene plays this pattern ${sayMoved(moved)}` : ''}`; }
  if (up) return `There is no sample ${up > 0 ? 'above' : 'below'} ${one ? 'it' : 'one of them'}`;
  if (longer < 0) return 'No note is shorter than a row';
  const all = trkBlocks(t.rows, t.how), held = all.filter(b => at.includes(b.row)), next = one ? all[all.indexOf(held[0]) + 1] : undefined;
  if (held.every(b => b.open)) return `${one ? 'It sounds' : 'They sound'} on past the end already`;
  return !one ? 'No room for them to be longer' : next && next.row - held[0].row <= rowsOf(held[0], t.how) ? 'The next note begins there' : samples ? 'That is all there is of the sample' : 'No room for it to be longer';
}
/** The marked notes moved, turned higher or made longer by a step of a key or a button: all steps of a kind that follow
 *  each other are undone as one. */
export function rollNudge(d: Step): void {
  const { at } = roll(), t = at.length && !roll().held ? target() : null;
  if (!t) return;
  const r = runOf(t, at), kind = d.by ? 'by' : d.longer ? 'longer' : 'up', m = stepped(t, r, d);
  put({ said: null });
  if (!m) { tell(noStep(t, r, d)); return; }
  go(t, r, m, `${d.by ? 'Move' : d.longer ? (d.longer > 0 ? 'Lengthen' : 'Shorten') : 'Transpose'} ${sayNotes(at.length)}`, `roll ${r.no} ${kind}`, Infinity);
  tell(!!d.by && sayOver(r), sayLost(r.made.lost));
  const h = rollHere(), b = rollBlocks(h).find(x => x.row === r.at[0]);
  if (b && kind === 'up') hear(b.note + h.moved, b.ins);
  if (b && kind === 'longer') lenOf(b, h, rowsOf(b, t.how));
  see(r.at);
}

// ---- heard ----------------------------------------------------------------------------------------------------------
/** how long a note is heard as it is drawn, clicked or turned, ms */
const HEARD = 360;
/** A note heard beside what plays: the pitch as it sounds, and an instrument (in the samples' channel a sample). `ms` 0:
 *  until tryOver. */
export function hear(note: number, ins: number, ms = HEARD, samples = rollHere().samples): void {
  const { song } = trk();
  if (note < 1 || note > NOTE_MAX) return;
  if (!samples) { const instrument = song.instruments[ins - 1] ?? song.instruments[0]; trySound({ instrument }, note, ms); return; }
  const sample = song.samples[ins - 1];
  if (!sample) return;
  trySound({ sample }, note);
  if (ms) tryOver(sample.loop >= 0 ? ms : trkSampleMs(song, ins, note));
}

// ---- what the buttons and the keys do -------------------------------------------------------------------------------
/** The view brought to some notes when none of them is in it, and to the line; and scrolled by some lines (the page says
 *  how: TrkRollGrid.tsx). */
let see: (at: readonly number[]) => void = () => undefined, seeLine: () => void = () => undefined, scroll: (lines: number) => void = () => undefined, noteAtPage: () => PopAt | null = () => null;
export function rollPage(p: { see: typeof see; line: typeof seeLine; scroll: typeof scroll; place: typeof noteAtPage }): void { ({ see, scroll } = p); seeLine = p.line; noteAtPage = p.place; }

export const rollErase = (at = roll().at): void => { if (at.length) change(at.length === 1 ? 'Take away a note' : `Take away ${at.length} notes`, (rows, how) => trkEraseBlocks(rows, at, how), roll().at.filter(r => !at.includes(r))); };
export const rollInstrument = (n: number): void => { const { at } = roll(); if (at.length) change(rollHere().samples ? 'Another sample' : 'Another instrument', (rows, how) => trkBlocksInstrument(rows, at, n, how)); };
export const rollJoin = (): void => {
  const { at } = roll(), r = at.length > 1 ? change(`Join ${at.length} notes`, (rows, how) => trkJoinBlocks(rows, at, how)) : null;
  if (r && r.at.length > 1) say(`${r.at.length === at.length ? 'Nothing was joined' : `Joined to ${r.at.length} notes`}: there are notes between them that are not marked`);
};
/** each of the marked notes as long as to the next one */
export const rollFill = (): void => { const { at } = roll(); if (at.length) change('Fill the gaps', (rows, how) => trkSizeBlocks(rows, at, null, how)); };

/** What was put where others had to go for it (the voice plays one note at a time): `3 notes in place of one that was there`.
 *  `more`: how many of them there are more than before. */
function sayGone(t: Target, r: { rows: readonly TrkRow[]; at: readonly number[] }, more = r.at.length): string {
  const n = r.at.length, gone = t.rows.filter(isNote).length + more - r.rows.filter(isNote).length;
  return gone > 0 ? `${n === 1 ? 'A note' : `${n} notes`} in place of ${gone === 1 ? 'one that was' : `${gone} that were`} there` : '';
}
/** the same of notes that were moved or copied, where they are now */
const sayOver = ({ from, made }: Run): string => sayGone(from, made, made.more);
/** what is said of an edit, each thing in a sentence of its own (in Edit, where there is no foot that says it, beside the page) */
export function tell(...words: (string | false)[]): void {
  const text = words.filter(Boolean).join('. ');
  if (text) if (trk().view === 'roll') say(text); else trkUi.toast(text, 'info');
}
/** what ends first where the voice's notes are: the scene, or the pattern when the scene has all of it */
const ender = (h: RollHere): string => (h.long < h.rows.length ? 'scene' : 'pattern');
/** the marked notes copied, for here and for Edit */
export function rollCopy(): boolean {
  const { at } = roll(), h = rollHere();
  if (!at.length) { trkUi.toast('Mark notes first: with Select, or Ctrl+drag a frame round them.', 'info'); return false; }
  useTrkEdit.setState({ notes: trkCopyBlocks(h.rows, at, howIn(h.song, h.scene, h.ch)), sampled: h.samples, clip: null });
  return true;
}
/** Rows that were copied in Edit, as notes that stand in them where they stood, with the pitches that are written; a note
 *  that no instrument is named before in them has `named`. */
function rowsAsNotes({ channels: [rows] }: TrkClip, named: number, h: RollHere): TrkBlockClip {
  const first = rows.findIndex(isNote), said = rows.findIndex(r => r.ins && (!h.samples || isNote(r))), all = named && (said < 0 || said > first) ? rows.map((r, i) => (i === first ? { ...r, ins: named } : r)) : rows;
  const { freq, frames } = howIn(h.song, h.scene, h.ch), c = trkCopyBlocks(all, all.flatMap((r, i) => (isNote(r) ? [i] : [])), { samples: h.samples, freq, frames, transpose: h.moved });
  return { ...c, moved: h.moved, rows: rows.length, blocks: c.blocks.map(b => ({ ...b, row: b.row + first })) };
}
export const rollCut = (): void => { if (rollCopy()) rollErase(); };
/** What was copied put at the line, and the line after it: once more, and it goes on in the same time. */
export function rollPaste(at?: number): void {
  const { notes, clip, named, sampled } = useTrkEdit.getState(), h = rollHere(), { song: { beat, bar }, cursor } = trk();
  if (!clip && !notes) { trkUi.toast('Nothing is copied yet: mark notes and press Ctrl+C.', 'info'); return; }
  if (sampled !== h.samples) { trkUi.toast(h.samples ? 'What is copied are notes of a voice: they cannot be samples.' : 'What is copied are samples: a voice cannot play them.', 'info'); return; }
  const c = notes ?? rowsAsNotes(clip!, named, h), all = c.blocks.length;
  if (!all) { trkUi.toast('There are no notes in what is copied.', 'info'); return; }
  const line = at ?? cursor.row, t = target();
  if (!t) return;
  const span = notes ? trkSpan(c.rows, beat, bar) : c.rows, r = runOfClip(t, line % t.rows.length, c, true), late = `before the ${ender(h)}'s end`;
  put({ said: null });
  if (!r.long.length) { tell(`${all === 1 ? 'The note has no' : `None of the ${all} notes has`} room ${late}`); return; }
  const did = go(t, r, STILL, `Paste ${sayNotes(all)}`, `roll ${r.no} paste`), n = r.at.length, others = notes ? 0 : clip!.channels.length - 1;
  // (a copy sounds as what it is a copy of, but where the scene moves the pattern too far for that)
  const to = trkClipIn(c, t.how).blocks, off = h.samples ? 0 : c.blocks.map((b, i) => to[i].note + h.moved - b.note - c.moved).find(x => x) ?? 0;
  editDone(); mark(r.at);
  tell(did && sayOver(r), n < all && `${all - n} of ${all} notes had no room ${late}`, !!off && `${n === 1 ? 'It sounds' : 'They sound'} ${sayMoved(off)} than what was copied: the scene plays this pattern ${sayMoved(h.moved)}`, sayLost(r.made.lost), others > 0 && `Only the first of the ${others + 1} channels that are copied is put here`);
  goLine(line + span < h.long ? line + span : line); see(r.at);
}
notesPasted(rollPaste);
/** A scene made longer, and the pattern that is drawn in it when that is shorter than the scene is then: a copy of its own
 *  where another place would hear the rows it gets, which are empty (null: there is no room for a copy). */
export function longerScene(song: TrkSong, scene: number, ch: number, rows: number): TrkSong | null {
  const s = { ...song, scenes: song.scenes.map((x, i) => (i === scene ? { ...x, rows } : x)) }, p = song.scenes[scene].cells[ch]?.pattern, had = p === undefined ? rows : song.patterns[p].rows.length;
  if (had >= rows) return s;
  const heard = s.scenes.some((x, i) => x.rows > had && x.cells.some((c, k) => c?.pattern === p && (i !== scene || k !== ch))), own = heard ? trkUniquePattern(s, scene, ch) : s;
  return heard && own === s ? null : trkResizePattern(own, own.scenes[scene].cells[ch]!.pattern, rows);
}
function growScene(rows: number): boolean {
  const { song, scene, ch } = rollHere(), s = longerScene(song, scene, ch, rows);
  if (!s) { trkUi.toast(FULL, 'err'); return false; }
  keepMarks(roll().at); put({ said: null });
  mine = true; edit('A longer scene', () => s); mine = false;
  mark(roll().at);
  return true;
}
/** What can be done for more room when there is no more: the scene twice as long, with the pattern; or a pattern that goes
 *  round in the scene twice as long, so that its repeat is notes of its own. */
function roomier({ rows, long, pattern, song: { beat, bar } }: RollHere, then: () => void): RollSaid['acts'] {
  const n = 2 * Math.min(rows.length, long);
  if (n > PATTERN_ROWS_MAX) return [];
  if (rows.length < long) return [{ label: 'Double the pattern', title: `${sayRows(n)}, the same twice: the second time can be another then`, run: () => { put({ said: null }); edit('Double a pattern', s => trkDoublePattern(s, pattern)); } }];
  return [{ label: `Make it ${sayLength(n, beat, bar)}`, title: 'The scene twice as long. The other voices go round in it', run: () => { if (growScene(n)) then(); } }];
}
/** The pattern in hand was made longer: when that is longer than its scene, the scene does not play all of it. */
export function rollLonger(): void {
  const { rows: { length: n }, long, song: { beat, bar } } = rollHere();
  if (trk().view === 'roll' && n > long) say(`The pattern has ${sayRows(n)}, and the scene plays ${long} of them`, [{ label: `Make the scene ${sayLength(n, beat, bar)}`, title: 'All of the pattern is played. The other voices go round in the scene', run: () => growScene(n) }]);
}
/** The marked notes once more after themselves, in the same place of the beat or the bar. `had`: what was to be copied, and
 *  where, before there was room for it: a note that sounds on past the end is longer now. */
export function rollDuplicate(had?: { clip: TrkBlockClip; to: number }): void {
  const { at } = roll(), h = rollHere(), { beat, bar } = h.song, t = at.length ? target() : null;
  if (!t) return;
  const c = had?.clip ?? trkCopyBlocks(t.rows, at, t.how), to = had?.to ?? at[0] + trkSpan(c.rows, beat, bar), end = at[0] < h.long ? Math.min(h.long, t.rows.length) : t.rows.length;
  if (to + c.blocks[c.blocks.length - 1].row >= end) {
    say(`No room for a copy: ${to >= end ? `the ${ender(h)} ends here` : `it would go past the ${ender(h)}'s end`}`, at[0] < h.long ? roomier(h, () => rollDuplicate({ clip: c, to })) : []);
    return;
  }
  const r = runOfClip(t, to, c, true);
  put({ said: null });
  const did = go(t, r, STILL, `Duplicate ${sayNotes(at.length)}`, `roll ${r.no} copy`);
  editDone(); mark(r.at);
  tell(did && sayOver(r), sayLost(r.made.lost));
  // (a scene that was made longer for it is drawn first)
  if (had) requestAnimationFrame(() => see(r.at)); else see(r.at);
}

/** What Quantize does with a grid: the marked notes when there are several, else all the voice's that the scene plays. */
export function rollQuantized(grid: number, h = rollHere(), at = roll().at): TrkQuantized {
  return trkQuantize(h.rows, at.length > 1 ? at : rollBlocks(h).filter(b => b.row < h.long).map(b => b.row), grid, howIn(h.song, h.scene, h.ch));
}
const gridName = (rows: number): string => { const { beat, bar } = trk().song; return rollGrids(beat, bar).find(g => g.rows === rows)?.name ?? `${rows} rows`; };
/** the grid's name in a sentence: on the beat, on ½ beat, on the bar */
const onGrid = (rows: number): string => { const n = gridName(rows); return /^(Beat|Bar)$/.test(n) ? `the ${n.toLowerCase()}` : n; };
/** The notes put on the beat: on the grid that is given, which is the one that is taken the next time. */
export function rollQuantize(grid = rollQuant()): void {
  const h = rollHere(), { at } = roll(), marked = at.length > 1, one = marked ? -1 : rollBlocks(h).findIndex(b => b.row === at[0]);
  if (grid !== rollQuant()) rollSize('rollQuant', grid);
  put({ ahead: null });
  if (h.pattern < 0 || !rollBlocks(h).some(b => b.row < h.long)) { say(`${trkChannelName(h.ch, trkChannels(h.song))} has no notes to put on the beat`); return; }
  const q = rollQuantized(grid), rest = q.left - q.past, taken = `another note is on ${rest === 1 ? 'its' : 'their'} line`, late = `the ${ender(h)} ends before the next line`, why = !q.past ? taken : !rest ? late : `for ${rest} ${taken}, for ${q.past} ${late}`;
  if (!q.moved) {
    // (what another grid would do, so that the button is never dead)
    const { beat, bar } = h.song, next = q.left ? undefined : rollGrids(beat, bar).filter(g => g.rows > grid).map(g => ({ ...g, n: rollQuantized(g.rows).moved })).find(g => g.n);
    say(q.left ? `${q.left === 1 ? 'A note stays' : `${q.left} notes stay`} beside ${onGrid(grid)}: ${why}` : `${marked ? 'The marked notes' : 'All notes'} are on ${onGrid(grid)} already${next ? `. ${next.name} would move ${next.n}` : ''}`,
      next ? [{ label: next.name, title: `Put them on ${onGrid(next.rows)}`, run: () => rollQuantize(next.rows) }] : []);
    return;
  }
  change(`Quantize to ${onGrid(grid)}`, () => q, marked ? q.at : q.at.slice(one, one + 1));
  tell(`${q.moved === 1 ? '1 note' : `${q.moved} notes`} put on ${onGrid(grid)}`, q.left > 0 && `${q.left} stayed: ${why}`, sayLost(q.lost));
}
/** where Quantize would put the notes, shown while its button is pointed at (null: not any more) */
export function rollAhead(grid: number | null): void {
  if (grid === null) { if (roll().ahead) put({ ahead: null }); return; }
  const h = rollHere(), { at } = roll();
  if (h.pattern < 0) return;
  const q = rollQuantized(grid), all = at.length > 1 ? at : rollBlocks(h).filter(b => b.row < h.long).map(b => b.row), to = new Set(q.at.filter((r, i) => r !== all[i]));
  put({ ahead: trkBlocks(q.rows, howIn(h.song, h.scene, h.ch)).filter(b => to.has(b.row)) });
}

// ---- the line, and notes from the keys ------------------------------------------------------------------------------
/** the line put at a row of the scene: the notes that are played on the keys begin there, and Shift+Space plays from it */
/** the line is on the screen */
export const rollToLine = (): void => seeLine();
export const goLine = (row: number): void => { const { cursor, song, scene } = trk(); goTo({ ...cursor, col: 0, row: clamp(row, 0, song.scenes[scene].rows - 1) }); };
/** said of a pitch that cannot be written, for the scene moves the pattern */
const sayUnwritten = (note: number, moved: number): void => say(`${sayNote(note)} cannot be written here: the scene plays this pattern ${sayMoved(moved)}`);
/** A note from the note keys with the song stopped: drawn at the line, which goes on by its length. */
export function rollType(note: number): void {
  const h = rollHere(), { cursor, ins, sample, song } = trk();
  if (roll().held || !writing() || goes(useTrkNow.getState()) || (h.samples && !song.samples[sample - 1])) return;
  const t = target();
  if (!t) return;
  const row = cursor.row % t.rows.length, len = nextLen(h.samples), at = note - (t.how.transpose ?? 0);
  if (at < 1 || at > NOTE_MAX) { sayUnwritten(note, t.how.transpose ?? 0); return; }
  const r = trkDrawBlock(t.rows, { row, rows: len, note: at, ins: h.samples ? sample : ins }, t.how), over = trkBlocks(t.rows, t.how).find(b => b.row === row);
  put({ said: null });
  write(t, r, 'Write a note'); editDone(); mark([]);
  if (over && (h.samples ? over.ins !== sample : over.note !== at)) say(sayGone(t, r));
  const step = len === Infinity ? song.beat : len;
  goLine(rowOn(cursor.row, step, h.long, trkSpanIn(trk().ranges[h.scene], h.long))); see([row]); seeLine();
}
/** the note that sounds at the line ends there; while the song plays, where that is */
function endNote(): void {
  if (!writing()) return;
  const h = rollHere(), { cursor } = trk();
  if (goes(useTrkNow.getState())) { do_({ t: 'off', ch: h.ch, note: 0, write: true }); return; }
  const n = own(h).find(x => x.at < cursor.row + (x.row < 0 ? 1 : 0) && x.to > cursor.row), size = h.rows.length;
  if (!n || !size) return;
  // (one that sounds on from before the pattern, or from its round before this one, is let go where the line is)
  if (n.row < 0 || Math.floor(cursor.row / size) > n.round) letGoAt(cursor.row % size);
  else change('End a note', (rows, how) => trkSizeBlocks(rows, [n.row], cursor.row - Math.floor(n.at), how), []);
}
/** what sounds is let go in a row of the pattern where no note begins */
const letGoAt = (row: number): void => { change('End a note', rows => ({ rows: rows.map((r, i) => (i !== row || r.note ? r : { ...r, note: NOTE_OFF })), at: [], lost: 0 })); };
/** the note before the line taken away, and the line put where it began */
function backOne(): void {
  const h = rollHere(), { cursor } = trk(), n = own(h).filter(x => x.row >= 0 && x.at < cursor.row).pop();
  if (!n) return;
  rollErase([n.row]); goLine(Math.floor(n.at)); seeLine();
}

// ---- the mouse ------------------------------------------------------------------------------------------------------
/** a place in the roll: rows of the scene and lines from the top, both with a part of one, and how large they are, px */
export interface RollPoint { x: number; y: number; px: number; h: number }
export interface RollMods { shift: boolean; ctrl: boolean; alt: boolean }
/** What is held until the button is let go. `far`: the pointer has gone on from where it was pressed: until then it is a click.
 *  `stood`: the runs that stood in the pattern's rows as they were. `fixed`: it is worked out from what was heard as it was
 *  pressed. `end` is told whether it went `far`, and whether nobody let it go (`off`): then no click is meant by it. `back`: what
 *  is not in the rows of `t` is put back as it was. */
interface Hold { from: RollPoint; far: boolean; marks: readonly number[]; fx: number; t: Target | null; stood: Stood | undefined; fixed: boolean; move: (p: RollPoint, m: RollMods) => void; end: (far: boolean, off: boolean) => void; back?: () => void }
let hold: Hold | null = null, drags = 0, menu = false;
/** px the pointer goes before something is dragged */
const FAR = 4;
/** the name of a drag: all that is written under it is one step to undo */
export const dragKey = (): string => `roll drag ${++drags}`;
/** something is taken hold of: before the first change that is made with it, so that it is one step to undo from there on */
export function take(from: RollPoint, t: Target | null, was: readonly number[], move: Hold['move'], end: Hold['end'] = () => undefined, fx = roll().fx, fixed = false, back?: Hold['back']): void {
  hold = { from, far: false, marks: was, fx, t, stood: t ? stood.get(t.rows) : undefined, fixed, move, end, back };
  editHeld(true); put({ held: true, over: null });
}
const hit = (h: RollHere, p: RollPoint): RollHit | null => hitNote(own(h), p.x * p.px, Math.floor(p.y), p.px, onLine(h.samples));
/** Where a press at a place puts a note: the row of the pattern and the scene's row its round begins on, its pitch as it is
 *  written, and its sound (null: there is no such note there). */
function spot(h: RollHere, p: RollPoint, grid: number): { row: number; from: number; note: number; ins: number } | null {
  const n = h.rows.length || Math.min(PATTERN_ROWS_MAX, h.long), x = clamp(Math.floor(p.x), 0, h.long - 1), line = Math.floor(p.y), row = lineBefore(x % n, grid), from = x - x % n;
  if (h.samples) return h.song.samples[line] ? { row, from, note: 49, ins: line + 1 } : null;
  const heard = noteAt(line), note = heard - h.moved;
  return heard >= 1 && heard <= NOTE_MAX && note >= 1 && note <= NOTE_MAX ? { row, from, note, ins: trk().ins } : null;
}
/** a press where there can be no note, though there is a line for its pitch: why is said */
function noSpot(h: RollHere, p: RollPoint): void { const note = noteAt(Math.floor(p.y)); if (!h.samples && note >= 1 && note <= NOTE_MAX) sayUnwritten(note, h.moved); }
/** the note's instrument picked, and its length for the next one */
function pick(h: RollHere, n: TrkHeard): void {
  const st = trk(), b = rollBlocks(h).find(x => x.row === n.row), how = howIn(h.song, h.scene, h.ch);
  if (!b) return;
  if (h.samples) { if (h.song.samples[b.ins - 1]) st.set({ sample: b.ins, shows: 'sample' }); } else if (h.song.instruments[b.ins - 1]) st.set({ ins: b.ins, shows: 'instrument' });
  // (one that goes on into what is played next has no length of its own)
  const rows = rowsOf(b, how);
  lenOf(b, h, b.open ? Math.min(rows, h.song.bar) : rows);
}

/** some rows on, or back, in whole steps of the grid, as many as the first and the last of the notes have room for */
function inSteps(by: number, grid: number, first: number, last: number, stop: number): number {
  let n = by;
  if (by > 0) while (n > 0 && last + n >= stop) n -= grid; else while (n < 0 && first + n < 0) n += grid;
  return n * by > 0 ? n : 0;
}
/** A press on a note: it is marked, and drawn along with all that are when it is one of those; with Shift a copy is. */
function holdNotes(h: RollHere, n: TrkHeard, from: RollPoint, m0: RollMods): void {
  const before = roll().at, r = n.row, there = before.includes(r), copies = m0.shift, grid = rollGrid();
  const at = there ? before : [r];
  if (!copies && !there) mark(at);
  pick(h, n); hear(n.note, n.ins);
  const t = target(), merge = `roll drag ${++drags}`;
  if (!t) return;
  let r0: Run | null = null, base = t.rows, start = STILL, wide = false, tall = false, asked = '0 0', pitch = 0;
  take(from, t, before, (p, m) => {
    const dx = p.x - from.x, dy = p.y - from.y, g = m.alt ? 1 : grid;
    if (!r0 || base !== t.rows) {
      base = t.rows; wide = Math.abs(dx * p.px) >= Math.abs(dy * p.h); tall = !wide;
      r0 = copies ? runOfClip(t, at[0], trkCopyBlocks(t.rows, at, t.how), false) : runOf(t, at);
      start = r0.sum;
    }
    // (it goes the way the pointer went first; the other way too once that has gone a whole step)
    if (Math.abs(dx) >= Math.max(1, g / 2)) wide = true;
    if (Math.abs(dy) >= 1) tall = true;
    const by = wide ? inSteps(snap(r + dx, g, r) - r, g, at[0], at[at.length - 1], stopOf(t, at[at.length - 1])) : 0, up = tall ? -Math.round(dy) : 0, ask = `${by} ${up}`;
    if (ask === asked) return;
    asked = ask;
    go(t, r0, { ...start, by: start.by + by, up: start.up + up }, `${copies ? 'Copy' : 'Move'} ${sayNotes(at.length)}`, merge);
    if (up !== pitch) { pitch = up; const x = own(rollHere()).find(y => y.row === r + r0!.sum.by - start.by); if (x) hear(x.note, x.ins); }
  }, far => {
    if (far) { if (r0 && asked !== '0 0') { stands(t, r0); tell(sayOver(r0), sayLost(r0.made.lost)); } return; }
    if (copies) mark(there ? before.filter(x => x !== r) : [...before, r].sort((a, b) => a - b)); else mark([r]);
  });
}
/** A press on a note's right end: it is as long as it is drawn, and all that are marked by as much. Past the pattern's end
 *  it goes on into what is played next. `beside`: what a click does where the end is taken hold of outside the note. */
function holdEnd(h: RollHere, n: TrkHeard, from: RollPoint, beside?: () => void): void {
  const before = roll().at, r = n.row, at = before.includes(r) ? before : [r], grid = rollGrid(), mine = () => { if (at !== before) mark(at); pick(h, n); };
  if (!beside) mine();
  const t = target(), merge = `roll drag ${++drags}`, b = rollBlocks(h).find(x => x.row === r);
  if (!t || !b) return;
  // (all in rows of the pattern; one that sounds on past the end has a part of a row more, and is drawn back a little to end there)
  const seen = rowsOf(b, t.how), to = r + seen, end = stopOf(t, r), off = to - from.x;
  let r0: Run | null = null, base = t.rows, start = STILL, grow: ReturnType<typeof lengths> | null = null, out = b.open, len = seen + (out ? OPEN : 0);
  const was = len;
  take(from, t, before, (p, m) => {
    const g = m.alt ? 1 : grid, x = p.x + off;
    out = x > end + (out ? -Math.min(1, g / 4) : Math.min(1, g / 2));
    const now = out ? end - r + OPEN : Math.max(1, Math.min(end, snap(x, g, to)) - r);
    if (!r0 || base !== t.rows) { if (beside) mine(); base = t.rows; r0 = runOf(t, at); start = r0.sum; grow = lengths(t, r0, r); }
    if (now === len) return;
    len = now;
    go(t, r0, { ...start, long: grow!(len - was) }, `Length of ${sayNotes(at.length)}`, merge);
    const k = rollHere(), it = rollBlocks(k).find(y => y.row === r);
    if (it) lenOf(it, k, Math.min(len, end - r));
  }, (far, off) => { if (far) { if (r0 && len !== was) tell(sayLost(r0.made.lost)); } else if (beside) { if (!off) beside(); } else { mark([r]); hear(n.note, n.ins); } });
}
/** The effects that went with what was in a place, as a note was put there: said where effects are seen. */
function sayGoneFx(t: Target): string {
  if (trk().sizes.rollFx === 0) return '';
  const h = rollHere(), now = new Set(trkEffects(h.rows, howIn(h.song, h.scene, h.ch)).map(e => `${e.row} ${e.cmd}`)), gone = [...new Set(trkEffects(t.rows, t.how).filter(e => !now.has(`${e.row} ${e.cmd}`)).map(e => cmdOf(e.cmd)?.name))];
  return gone.length ? `${gone.length === 1 ? 'An effect that was there is' : 'Effects that were there are'} gone: ${gone.join(', ')}` : '';
}
/** A press where nothing is: a note as long as the last one, longer or shorter as it is drawn sideways, or higher or lower. */
function holdNew(h: RollHere, from: RollPoint, m0: RollMods): void {
  const before = roll().at, grid = m0.alt ? 1 : rollGrid(), s = spot(h, from, grid);
  // (several are marked: the first press lets go of them, and a note is not put by mistake)
  if (before.length > 1) { mark([]); take(from, null, before, () => undefined); return; }
  if (!s) { noSpot(h, from); return; }
  const t = target(), merge = `roll drag ${++drags}`;
  if (!t) return;
  if (h.samples) trk().set({ sample: s.ins, shows: 'sample' });
  const { row, ins } = s, long = nextLen(h.samples), moved = t.how.transpose ?? 0, over = trkBlocks(t.rows, t.how).find(b => b.row === row);
  let len = long, note = s.note, way = '';
  const draw = () => { const r = trkDrawBlock(t.rows, { row, rows: len, note, ins }, t.how); write(t, r, 'Draw a note', merge); markHeld(t, r.at); };
  take(from, t, before, (p, m) => {
    const g = m.alt ? 1 : grid, dx = (p.x - from.x) * p.px, dy = (p.y - from.y) * p.h, was = `${len} ${note}`;
    if (!way) {
      // (not before the pointer has left the place that was pressed: a hand that shakes draws the note it meant)
      const out = p.x < s.from + row || p.x >= s.from + row + grid || Math.floor(p.y) !== Math.floor(from.y);
      if (!out) return;
      way = h.samples || Math.abs(dx) >= Math.abs(dy) ? 'long' : 'high';
    }
    if (way === 'long') len = Math.max(g, Math.ceil((p.x - s.from) / g - 1e-9) * g - row); else note = clamp(noteAt(Math.floor(p.y)) - moved, Math.max(1, 1 - moved), Math.min(NOTE_MAX, NOTE_MAX - moved));
    if (`${len} ${note}` === was) return;
    draw();
    if (way === 'high') hear(note + moved, ins);
  }, () => {
    // (drawn out past the end it is as long as to there)
    if (way === 'long') setLen(Math.min(len, stopOf(t, row) - row), h.samples);
    goLine(s.from + row + rowsOf(rollBlocks().find(b => b.row === row) ?? { heard: 1 } as TrkBlock, {}));
    if (!over || (!h.samples && over.note === note)) { tell(sayGoneFx(t)); return; }
    if (!h.samples) { if (over.note !== note) took(t, { row, note, ins, at: s.from + row }, over.note); } else if (over.ins !== ins) say(`Samples are played one at a time: ${sampleName(h, ins)} took the place of ${sampleName(h, over.ins)}`);
  });
  draw(); hear(note + moved, ins);
}
const sampleName = (h: RollHere, n: number): string => h.song.samples[n - 1]?.name || `sample ${n}`;
/** A note put on every line of the grid that is passed, all of the pitch that was pressed. In a voice they take the place
 *  of what is there; the samples that are there stay, so that hats can be drawn over a beat. */
function holdPaint(h: RollHere, from: RollPoint, m0: RollMods): void {
  const before = roll().at, grid = m0.alt ? 1 : rollGrid(), s = spot(h, from, grid);
  if (!s) { noSpot(h, from); return; }
  const t = target(), merge = `roll drag ${++drags}`;
  if (!t) return;
  if (h.samples) trk().set({ sample: s.ins, shows: 'sample' });
  const rows = Math.min(nextLen(h.samples), h.samples ? Infinity : grid);
  let last = -1, made: TrkRolled = { rows: t.rows, at: [], lost: 0 };
  const paint = (to: number) => {
    if (to === last) return;
    last = to;
    made = trkPaintBlocks(t.rows, { ...s, rows }, grid, to, t.how);
    write(t, made, 'Paint notes', merge); markHeld(t, made.at);
  };
  take(from, t, before, p => paint(lineBefore(clamp(Math.floor(p.x) - s.from, 0, t.rows.length - 1), grid)), () => {
    if (!h.samples) { tell(sayGone(t, made), sayGoneFx(t)); return; }
    const stay = trkBlocks(t.rows, t.how).filter(b => b.row < h.long && b.row >= Math.min(s.row, last) && b.row <= Math.max(s.row, last) && b.row % grid === 0).length;
    if (stay) say(`Samples are played one at a time, so ${stay === 1 ? 'the one that was there stays' : `the ${stay} that were there stay`}`);
  });
  paint(s.row); hear(s.note + (t.how.transpose ?? 0), s.ins);
}
/** notes taken away, those the pointer goes over too */
function holdErase(h: RollHere, from: RollPoint, first: TrkHeard | null): void {
  const before = roll().at, gone = new Set<number>(), notes = own(h), t = h.pattern < 0 ? null : target(), merge = `roll drag ${++drags}`;
  const erase = (n: TrkHeard | null) => {
    if (!t || !n || n.row < 0 || gone.has(n.row)) return;
    gone.add(n.row);
    write(t, trkEraseBlocks(t.rows, [...gone], t.how), 'Take away notes', merge); mark(before.filter(r => !gone.has(r)));
  };
  let at = from;
  take(from, t, before, p => {
    // (a quick hand leaves out no note between two places it was at)
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(p.x - at.x) * p.px / 3, Math.abs(p.y - at.y) * p.h / 3)));
    for (let i = 1; i <= n; i++) { const q = { ...p, x: at.x + (p.x - at.x) * i / n, y: at.y + (p.y - at.y) * i / n }, x = hitNote(notes, q.x * q.px, Math.floor(q.y), q.px, onLine(h.samples)); if (x && !x.end) erase(notes[x.i]); else if (x && notes[x.i].to > q.x) erase(notes[x.i]); }
    at = p;
  });
  erase(first);
}
/** A frame drawn round notes marks them; `n`: the note that was pressed, for a click that is no drag. */
function holdFrame(h: RollHere, from: RollPoint, m0: RollMods, n: TrkHeard | null): void {
  const before = roll().at, keep = m0.shift ? before : [], notes = own(h), line = onLine(h.samples);
  take(from, null, before, p => {
    const x0 = Math.min(from.x, p.x), x1 = Math.max(from.x, p.x), y0 = Math.min(from.y, p.y), y1 = Math.max(from.y, p.y);
    const inside = notes.filter(k => k.row >= 0 && k.at < x1 && Math.max(k.to, k.at + 0.2) > x0 && line(k) < y1 && line(k) + 1 > y0).map(k => k.row), at = [...new Set([...keep, ...inside])].sort((a, b) => a - b);
    put({ frame: { x0, y0, x1, y1 } });
    if (!sameAt(at, roll().at)) mark(at);
  }, far => {
    if (far) return;
    if (n) mark(before.includes(n.row) ? before.filter(r => r !== n.row) : [...before, n.row].sort((a, b) => a - b)); else if (!m0.shift) mark([]);
  });
}
/** a note cut in two at the grid's line nearest to the pointer */
function split(h: RollHere, n: TrkHeard, p: RollPoint, grid: number): void {
  const x = cutAt(p.x, n.at, n.to, grid), from = Math.floor(n.at) - n.row;
  if (!x) { say('This note is one row long: there is nothing to cut'); return; }
  change('Cut a note in two', (rows, how) => trkSplitBlock(rows, n.row, x - from, how));
}

/** Another voice's note under the pointer: the one that is on top. The voices whose notes are not shown are left out. */
function otherAt(h: RollHere, p: RollPoint): { ch: number; i: number } | null {
  if (h.samples) return null;
  const all = heardIn(h.song, h.scene), hide = trk().sizes.rollHide ?? 0;
  for (let ch = trkVoices(h.song) - 1; ch >= 0; ch--) { const x = ch === h.ch || hide & (1 << ch) ? null : hitNote(all[ch], p.x * p.px, Math.floor(p.y), p.px, onLine(false)); if (x && all[ch][x.i].to > p.x) return { ch, i: x.i }; }
  return null;
}
/** a voice's note clicked: that voice is the one in hand, and the note is marked */
function goOther(h: RollHere, o: { ch: number; i: number }): void {
  const n = heardIn(h.song, h.scene)[o.ch][o.i];
  pickVoice(o.ch);
  if (n.row >= 0) mark([n.row]);
  hear(n.note, n.ins);
}
/** a note that began in a scene before this one: what can be done about it is said */
function begunBefore(h: RollHere, n: TrkHeard): void {
  const { name } = h.song.scenes[n.from] ?? {}, there = name ? `${n.from + 1} ${name}` : `scene ${n.from + 1}`;
  hear(n.note, n.ins);
  say(`${sayNote(n.note)} began in ${there} and sounds on into this scene`, [
    { label: 'Go there', title: `The scene it begins in: ${there}`, run: () => goScene(n.from) },
    ...(h.pattern < 0 ? [] : [{ label: 'End it here', title: 'It is let go as this scene begins', run: () => letGoAt(0) }]),
  ]);
}

/** whether there is no note of the voice in hand at a place */
export const rollFree = (p: RollPoint): boolean => !hit(rollHere(), p);
/** A press in the roll, with the left button (0) or the right (2). */
export function rollDown(p: RollPoint, button: number, m: RollMods): void {
  if (hold || (button !== 0 && button !== 2)) return;
  letFree();
  put({ said: null, fx: -1 });
  press(p, button, m);
  // (nothing is held: what was under the pointer may have another place now)
  if (!hold) put({ over: null });
}
function press(p: RollPoint, button: number, m: RollMods): void {
  const h = rollHere(), at = hit(h, p), n = at ? own(h)[at.i] : null, { tool } = roll();
  if (n && n.row < 0) { begunBefore(h, n); return; }
  if (button === 2) { menu = !n; holdErase(h, p, n); return; }
  if (m.ctrl) holdFrame(h, p, m, n);
  else if (tool === 'erase') holdErase(h, p, n);
  else if (tool === 'paint') holdPaint(h, p, m);
  else if (tool === 'split') { if (n) split(h, n, p, m.alt ? 1 : rollGrid()); }
  else if (n) {
    // (just past a note a click is for the place it is at: a note is put there, or what is marked is let go)
    if (at!.end && !m.shift) holdEnd(h, n, p, at!.past && (() => rollBeside(p, m))); else holdNotes(h, n, p, m);
  }
  else if (tool === 'select') { const o = otherAt(h, p); if (o && !m.shift) goOther(h, o); else holdFrame(h, p, m, null); }
  else holdNew(h, p, m);
}
/** A click for the place it is at, though something else could have been taken hold of there: a note is put, or (with Select)
 *  what is marked is let go. */
export function rollBeside(p: RollPoint, m: RollMods): void { if (roll().tool === 'select') mark([]); else { holdNew(rollHere(), p, m); rollUp(); } }
/** What is held is none of it, but a new note from where it was pressed, drawn on to where the pointer is. */
export function rollInstead(p: RollPoint, m: RollMods): void {
  const h = hold;
  if (!h) return;
  hold = null;
  settled(h); put({ grip: null });
  holdNew(rollHere(), h.from, m); rollMove(p, m);
}
/** the pointer moved, or (`still`) the notes under it did: then what is only pressed stays where it is */
export function rollMove(p: RollPoint, m: RollMods, still = false): void {
  if (!hold || (still && !hold.far)) return;
  if (!hold.far && Math.hypot((p.x - hold.from.x) * p.px, (p.y - hold.from.y) * p.h) < FAR) return;
  // (the song was changed since the press, and nothing is written yet: it goes on from what there is now. Once it has begun
  // it does so only where the pattern it is for is still to be made: that has another number then)
  const { t } = hold, { song } = trk();
  if (t && t.last === t.was && t.song === t.was && song !== t.was && onlyMoved(song, t.was)) t.was = t.song = t.last = song;
  if (hold.fixed && hold.t && hold.t.last === hold.t.was && trk().song !== hold.t.was) { rollCancel(); return; }
  if (hold.t && hold.t.last === hold.t.was && trk().song !== hold.t.was && (!hold.far || hold.t.song !== hold.t.was)) { Object.assign(hold.t, target()); hold.stood = stood.get(hold.t.rows); }
  hold.far = true; menu = false;
  hold.move(p, m);
}
/** the button let go (`off`: nobody did, the pointer is another window's now) */
export function rollUp(off = false): void {
  const h = hold;
  if (!h) return;
  hold = null;
  settled(h);
  h.end(h.far, off);
  mark(roll().at);
}
/** what is held put back where it was */
export function rollCancel(): void {
  const h = hold;
  if (!h) return;
  hold = null;
  if (h.t && h.t.last !== h.t.was) write(h.t, { rows: h.t.rows, at: [] }, '', `roll drag ${drags}`);
  h.back?.();
  settled(h);
  put({ fx: h.fx });
  mark(h.marks);
}
/** Nothing is held any more. In the rows as they were, to which Undo and Escape go, the runs stand where they did, whatever
 *  was passed on the way. */
function settled(h: Hold): void {
  editDone(true); put({ held: false, frame: null, tip: null });
  if (h.t) if (h.stood) stood.set(h.t.rows, h.stood); else stood.delete(h.t.rows);
}
/** (another scene or voice is shown: what was held is left where it is) */
function drop(): void { if (!hold) return; hold = null; editDone(true); put({ held: false, frame: null, tip: null }); }
/** whether the right button was pressed where nothing is, and let go there: the menu is for that */
export const rollMenu = (): boolean => { const on = menu; menu = false; if (on && hold) rollUp(); return on; };

/** What is under the pointer, for the foot's words and the note that is outlined there (null: it has left the roll). */
export function rollOver(p: RollPoint | null, m: RollMods = { shift: false, ctrl: false, alt: false }): void {
  const was = roll().over;
  if (hold || !p) { if (was && !hold) put({ over: null }); return; }
  const h = rollHere(), grid = m.alt ? 1 : rollGrid(), x = hit(h, p), { tool } = roll();
  let now: RollOver | null = null;
  if (x) { const n = own(h)[x.i]; now = { on: x.end && n.row >= 0 ? 'end' : 'note', i: x.i, cut: tool === 'split' && n.row >= 0 ? cutAt(p.x, n.at, n.to, grid) : 0 }; } else {
    const s = spot(h, p, grid), o = otherAt(h, p);
    if (s) {
      const free = { row: s.from + s.row, line: Math.floor(p.y), rows: tool === 'paint' && !h.samples ? Math.min(grid, nextLen(false)) : roomFor(h, s) };
      now = o ? { on: 'other', ...o, ...free } : { on: 'free', ...free };
    }
  }
  if (JSON.stringify(now) !== JSON.stringify(was)) put({ over: now });
}
/** how long a note would be that is put at a place: to the next one, or to the end */
function roomFor(h: RollHere, s: { row: number; note: number; ins: number }): number {
  const all = h.pattern < 0 ? [] : rollBlocks(h), next = all.find(b => b.row > s.row)?.row ?? Infinity, end = s.row < h.long ? h.long : Infinity, len = nextLen(h.samples);
  const lasts = h.samples ? howIn(h.song, h.scene, h.ch).lasts?.(s.ins, s.note) ?? Infinity : Infinity;
  return Math.min(len, lasts, next - s.row, end - s.row, (h.rows.length || h.long) - s.row);
}
/** a double click on a note that goes on from the one before it, or that the next one goes on from: all of them marked */
export function rollDouble(p: RollPoint): void {
  const h = rollHere(), x = hit(h, p), n = x && own(h)[x.i];
  if (!n || n.row < 0) return;
  const all = rollBlocks(h), i = all.findIndex(b => b.row === n.row);
  let a = i, b = i;
  while (a > 0 && all[a].tied) a--;
  while (all[b + 1]?.tied) b++;
  if (b > a) mark(all.slice(a, b + 1).map(k => k.row));
}

// ---- one note at a time ---------------------------------------------------------------------------------------------
/** the pitch that is written in a channel for one that is to sound there (0: it cannot have it) */
const writtenIn = (song: TrkSong, scene: number, ch: number, note: number): number => { const n = note - (song.scenes[scene].cells[ch]?.transpose ?? 0); return n >= 1 && n <= NOTE_MAX ? n : 0; };
/** a voice that is silent in some rows of a scene and can have a note there, the next one after `ch` first (-1: there is none) */
function silent(song: TrkSong, scene: number, ch: number, from: number, to: number, note: number): number {
  const n = trkVoices(song), all = heardIn(song, scene);
  for (let i = 1; i < n; i++) { const k = (ch + i) % n; if (writtenIn(song, scene, k, note) && all[k].every(x => x.to <= from || x.at >= to)) return k; }
  return -1;
}
/** A note that was drawn where another one of the voice began took its place: why that is is said, and what can be done:
 *  the new one in a voice that is silent there, and the old one back; or a chord as one sound. */
function took(t: Target, b: { row: number; note: number; ins: number; at: number }, old: number): void {
  const st = trk(), { song, scene, cursor: { ch } } = st, n = trkChannels(song), moved = t.how.transpose ?? 0, rows = rowsOf(rollBlocks().find(x => x.row === b.row) ?? { heard: 1 } as TrkBlock, {}), k = silent(t.was, scene, ch, b.at, b.at + rows, b.note + moved), name = sayNote(b.note + moved);
  say(`${trkChannelName(ch, n)} plays one note at a time: ${name} took the place of ${sayNote(old + moved)}`, [
    ...(k < 0 ? [] : [{
      label: `${name} to ${trkChannelName(k, n)}`, title: `${sayNote(old + moved)} is there again, and ${name} sounds with it, in ${trkChannelName(k, n)}`,
      run: () => {
        if (trk().song !== song) return;
        undo();
        const to = target(k);
        // (there is no room for a pattern for it: it stays where it was)
        if (!to) { redo(); return; }
        write(to, trkDrawBlock(to.rows, { row: b.at % to.rows.length, rows, note: writtenIn(to.song, scene, k, b.note + moved), ins: b.ins }, to.how), `Draw a note in ${trkChannelName(k, n)}`); editDone();
        say(`${name} is in ${trkChannelName(k, n)}`);
      },
    }]),
    { label: 'Chord sounds…', title: 'One voice plays a chord as a sound of its own: the ready-made ones', run: () => openPresets('Chord') },
  ]);
}

// ---- the keys -------------------------------------------------------------------------------------------------------
/** the lengths the next note can have, by the song's beat: rows and parts of a beat, beats, and bars */
export function nextLengths(beat: number, bar: number): number[] {
  const under = [1, 2, 3, 4, 6, 8, 12, ...[3, 4, 6, 8, 9].map(k => beat * k / 12)].filter(n => n < beat), over = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].map(k => beat * k);
  return [...new Set([...under, ...over, ...[1, 2, 4, 8].map(k => bar * k)])].filter(n => Number.isInteger(n) && n <= PATTERN_ROWS_MAX).sort((a, b) => a - b);
}
/** The length of the next note a step on. A sample's that is as long as the longest of them is all there is of it. */
export function stepLen(by: number): void {
  const h = rollHere(), now = nextLen(h.samples), { lasts } = howIn(h.song, h.scene, h.ch), most = h.samples ? Math.min(h.long, Math.max(1, ...h.song.samples.map((_, i) => lasts?.(i + 1, 49) ?? 0))) : Infinity;
  const all = nextLengths(h.song.beat, h.song.bar), next = by > 0 ? all.find(n => n > now) : all.filter(n => n < Math.min(now, most)).pop();
  if (by > 0 && h.samples && (next ?? Infinity) >= most) setLen(Infinity, true); else if (next) setLen(next, h.samples);
}
/** the list of commands at the marked note */
export function rollCommands(at = noteAtPage()): void {
  const h = rollHere(), row = roll().at[0];
  if (at && row !== undefined && h.pattern >= 0) { letFree(); useTrkEdit.setState({ commands: { ...at, place: { pattern: h.pattern, row } } }); }
}
export const setTool = (tool: RollTool): void => put({ tool, over: null, grip: null, said: null });
/** A key pressed in the piano roll. True: it was for the roll, and is done. */
export function rollKey(e: RKeyboardEvent): boolean {
  if (!act(e)) return false;
  e.preventDefault(); e.stopPropagation();
  return true;
}
function act(e: RKeyboardEvent): boolean {
  const st = trk(), { at, held } = roll(), ctrl = e.ctrlKey || e.metaKey, grid = rollGrid(), some = at.length > 0;
  // (what is held with the mouse is put back; the song can be stopped and started, and all else waits)
  if (held) { if (e.key === 'Escape' || (ctrl && e.key.toLowerCase() === 'z')) rollCancel(); return e.key !== ' '; }
  if (e.altKey) return false;
  const up = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0, on = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (ctrl) {
    if (up) { rollNudge({ up: up * (e.shiftKey && !rollHere().samples ? 12 : 1) }); return true; }
    if (e.key === 'PageUp' || e.key === 'PageDown') { goScene(st.scene + (e.key === 'PageUp' ? -1 : 1)); return true; }
    if (e.shiftKey) return false;
    switch (e.key.toLowerCase()) {
      case 'a': rollMarkAll(); return true;
      case 'c': rollCopy(); return true;
      case 'x': rollCut(); return true;
      case 'v': if (!e.repeat) rollPaste(); return true;
      case 'd': if (!e.repeat) rollDuplicate(); return true;
      case 'q': if (!e.repeat) rollQuantize(); return true;
      default: return false;
    }
  }
  if (up) { if (some) rollNudge({ up: up * (e.shiftKey && !rollHere().samples ? 12 : 1) }); else scroll(-up); return true; }
  if (on) {
    if (some) rollNudge(e.shiftKey ? { longer: on * grid } : { by: on * grid });
    else if (e.shiftKey) stepLen(on);
    else { goLine(on > 0 ? Math.max(st.cursor.row, Math.min(lineBefore(st.cursor.row, grid) + grid, lineBefore(rollHere().long - 1, grid))) : lineBefore(st.cursor.row - 1, grid)); seeLine(); }
    return true;
  }
  switch (e.key) {
    case 'PageUp': scroll(-12); return true;
    case 'PageDown': scroll(12); return true;
    case 'Home': goLine(0); seeLine(); return true;
    case 'End': goLine(lineBefore(rollHere().long - 1, grid)); seeLine(); return true;
    case 'Tab': { const n = trkChannels(st.song); pickVoice((st.cursor.ch + (e.shiftKey ? n - 1 : 1)) % n); return true; }
    case 'Delete': rollErase(); return true;
    case 'Backspace': if (some) rollErase(); else backOne(); return true;
    case 'Enter': if (at.length === 1) rollCommands(); return true;
    case 'Escape': {
      const { tool, said } = roll();
      put({ said: null });
      if (some) mark([]);
      // (with Select the marks go first; what Paint, Split and Erase leave marked nobody has chosen, and Draw is back at once)
      if (tool === 'draw' || (some && tool === 'select')) return some || !!said;
      setTool('draw'); return true;
    }
    case '=': endNote(); return true;
  }
  if (e.code === 'CapsLock' || (e.code === 'Digit1' && !e.shiftKey)) { if (!e.repeat) endNote(); return true; }
  return false;
}

// ---- the views ------------------------------------------------------------------------------------------------------
/** Another of the tab's three views; not while a note is held. A box that is open is closed. */
export function goView(view: TrkView): void {
  if (hold) return;
  useTrkEdit.setState({ picker: null, commands: null, naming: null });
  if (view === 'roll') put({ tool: 'draw', said: null, over: null, ahead: null, ...NO_FX });
  // (where a clip is edited from the live view: in the one of the two that was used last)
  if (view !== 'live') rollSize('writer', view === 'roll' ? 1 : 0);
  setPref('view', view);
}
export const writerView = (): TrkView => (trk().sizes.writer ? 'roll' : 'edit');
export const nextView = (by: 1 | -1): void => goView(TRK_VIEWS[(TRK_VIEWS.indexOf(trk().view) + by + TRK_VIEWS.length) % TRK_VIEWS.length]);

// ---- in plain words -------------------------------------------------------------------------------------------------
/** what the mouse does with what is under it, with the tool that is in hand */
export function rollHint(s: Pick<RollState, 'tool' | 'over' | 'len' | 'hit' | 'at'>, h: RollHere): string {
  const { tool, over: o } = s, { beat, bar } = h.song, all = heardIn(h.song, h.scene);
  if (!o) return '';
  const mine = o.on === 'note' || o.on === 'end', n = mine ? all[h.ch]?.[o.i] : undefined, who = o.on === 'other' ? all[o.ch]?.[o.i] : undefined, sound = (i: number) => h.song.instruments[i - 1]?.name || 'no name';
  const said = who && o.on === 'other' ? `${trkChannelName(o.ch, trkChannels(h.song))}: ${sayNote(who.note)}, ${sound(who.ins)}. ` : '';
  if (n && n.row < 0) return `${sayNote(n.note)} began in scene ${n.from + 1}`;
  switch (tool) {
    case 'erase': return n ? 'Click: take it away. Drag: all it goes over' : 'Drag over notes to take them away';
    case 'split': return !n ? 'Point at a note to cut it in two' : o.on !== 'other' && o.on !== 'free' && o.cut ? 'Click: cut it in two here' : 'One row long: there is nothing to cut';
    case 'paint': return h.samples ? 'Drag: the sample on every free line of the grid' : `${said}Drag: a note on every line of the grid`;
    case 'select': if (!n) return who ? `${said}Click: go to that voice` : 'Drag a frame round notes to mark them'; break;
    default: if (!n) {
      if (s.at.length > 1) return `${said}Click: unmark`;
      if (h.samples) return 'Click: the sample starts here';
      return `${said}Click: a note of ${sayLength(s.len || beat, beat, bar)}. Drag: longer, or another pitch`;
    }
  }
  return o.on === 'end' ? 'Drag: longer or shorter' : 'Drag: move. Shift+drag: copy. Right button: delete';
}
