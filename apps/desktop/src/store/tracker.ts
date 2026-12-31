/* SidTracker's state (spec 10.10): the song that is open with what can be undone, where the cursor is, how the tracker
 * is set, and (useTrkNow, a store of its own as it changes sixty times a second) how the song that plays stands. It
 * lives beside the tab: the song plays on while another tab is shown. */
import { create } from 'zustand';
import { CMD, NOTE_MAX, NOTE_OFF, NOT_TURNED, newSong, patternNow, tidyRow, trkChannels, trkSameMoves, trkSetRows, trkSpanIn, trkVoices, trkWriteMove, type TrkMoved, type TrkMoveKind, type TrkPattern, type TrkRow, type TrkSong, type TrkSpan, type TrkTurned } from '@mimir/core';
import { trkDo, trkHooks, trkLatency, trkOther, trkSong, trkTell, trkVolume, type TrkNow } from '../lib/tracker-audio';
import { startRows, TRK_STARTS, type TrkStart } from '../lib/tracker-clips';
import { beforeClosing } from '../lib/closing';
import { dropAside, keepSong, keptSong, type TrkAside } from '../lib/tracker-keep';
import { tidyPairs, TURN_WHO, type TrkPair, type TurnWho } from '../lib/tracker-learn';
import { errorText, store } from '../lib/util';

/** the columns of a channel's row: the note, the instrument's two digits, the command, its two digits */
export type TrkCol = 0 | 1 | 2 | 3 | 4 | 5;
export interface TrkCursor { ch: number; row: number; col: TrkCol }
/** the rows and channels marked, from the corner the marking began in to the one it is drawn to */
export interface TrkMark { ch0: number; row0: number; ch1: number; row1: number }
/** what the tracker shows: writing the song in its rows, or as notes on a piano roll, or playing it live */
export type TrkView = 'edit' | 'roll' | 'live';
export const TRK_VIEWS: readonly TrkView[] = ['edit', 'roll', 'live'];

export interface TrkPrefs {
  view: TrkView; volume: number; latency: number; spread: number; octave: number; step: number;
  /** the pattern follows the song as it plays */
  follow: boolean;
  /** live: when a clip starts */
  quantize: TrkStart;
  midi: boolean;
  /** what the wheels, knobs, pads and keys of a MIDI device do, and the voices that are bent by them (lib/tracker-learn.ts) */
  pairs: readonly TrkPair[]; turnWho: TurnWho;
  /** live: a scene goes on to the next one by itself after its rows */
  goOn: boolean;
  /** a ready-made sound is heard as the pointer comes to it */
  hover: boolean;
  /** the metronome clicks on the beats as the song plays, and how loud, 0-100 */
  metronome: boolean; click: number;
  /** the bars counted before the song plays while what is played is written (0: none) */
  countIn: number;
  /** the instrument's and the arrangement's height or width as they were drawn, px */
  sizes: Record<string, number>;
}
/** the most bars that are counted in */
export const COUNT_IN_MAX = 2;
const PREFS = 'kr.tracker';
const DEFAULTS: TrkPrefs = { view: 'edit', volume: 70, latency: 40, spread: 100, octave: 4, step: 1, follow: true, quantize: 'bar', midi: false, pairs: [], turnWho: 'mine', goOn: false, hover: false, metronome: false, click: 60, countIn: 0, sizes: {} };
/** settings as they were kept, here or in a project: what is none, or out of its bounds, is as Mimir comes */
export const tidyPrefs = (v: Partial<Record<keyof TrkPrefs, unknown>>): TrkPrefs => {
  const num = (x: unknown, lo: number, hi: number, or: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : or);
  return {
    view: TRK_VIEWS.find(x => x === v.view) ?? 'edit', volume: num(v.volume, 0, 100, 70), latency: num(v.latency, 10, 200, 40), spread: num(v.spread, 0, 100, 100), octave: num(v.octave, 0, 7, 4), step: num(v.step, 0, 16, 1),
    follow: v.follow !== false, quantize: TRK_STARTS.find(q => q === v.quantize) ?? 'bar', midi: v.midi === true, pairs: tidyPairs(v.pairs), turnWho: TURN_WHO.find(w => w === v.turnWho) ?? 'mine', goOn: v.goOn === true, hover: v.hover === true, metronome: v.metronome === true, click: num(v.click, 0, 100, 60), countIn: num(v.countIn, 0, COUNT_IN_MAX, 0),
    sizes: v.sizes && typeof v.sizes === 'object' ? Object.fromEntries(Object.entries(v.sizes).filter(([, x]) => typeof x === 'number' && Number.isFinite(x))) as Record<string, number> : {},
  };
};
/** Mimir's own: those outside of a SidTracker project. (Whether sounds are heard under the pointer had a place of its own) */
const readPrefs = (): TrkPrefs => tidyPrefs({ hover: store.get<unknown>('kr.tracker.hoverplay', false), ...store.get<Partial<TrkPrefs>>(PREFS, {}) });
/** the settings as they are now */
export const prefsNow = (): TrkPrefs => { const st = trk(); return Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, st[k as keyof TrkPrefs]])) as unknown as TrkPrefs; };

/** A step to undo, with the song as it was before it (to do again: as it was after it), what it is called, and its number: that
 *  is the same as long as the step is there. */
export interface TrkStep { n: number; song: TrkSong; what: string }

export interface TrackerState extends TrkPrefs {
  song: TrkSong;
  /** the kept song has been looked for (before that nothing is written over it) */
  ready: boolean;
  /** the song's file as it was opened or saved (its name; `path` when it is known), and whether it was changed since */
  name: string | null; path: string | null; dirty: boolean;
  past: TrkStep[]; future: TrkStep[];
  /** the scene that is edited, the cursor in its patterns and what is marked */
  scene: number; cursor: TrkCursor; mark: TrkMark | null;
  /** The rows of a scene, by its place, that go round when it is played in the piano roll, and are written in (none: all of
   *  them). They are picked there (lib/tracker-range.ts), and are no part of the song. */
  ranges: Readonly<Record<number, TrkSpan>>;
  /** the instrument and the sample picked (from 1), and which of the two the designer shows */
  ins: number; sample: number; shows: 'instrument' | 'sample';
  /** what is played by hand is written in the patterns: in the editor (at the cursor, or where the song plays), and live */
  record: boolean; overdub: boolean;
  /** the voices keys are played on, a bit each (0: the cursor's channel) */
  armed: number;
  /** the channels not heard, a bit each */
  muted: number;
  /** by hand, live: semitones the notes are moved */
  transpose: number;
  problem: string | null;
  /** why Mimir cannot keep the song for the next start (null: it does), and songs it kept that it cannot read: they are
   *  put aside, to be saved in files */
  unkept: string | null; aside: readonly TrkAside[];
  set: (p: Partial<TrackerState>) => void;
}

export const useTracker = create<TrackerState>(set => ({
  ...readPrefs(), song: newSong(), ready: false, name: null, path: null, dirty: false, past: [], future: [],
  scene: 0, cursor: { ch: 0, row: 0, col: 0 }, mark: null, ranges: {}, ins: 1, sample: 1, shows: 'instrument', record: true, overdub: false, armed: 0, muted: 0, transpose: 0, problem: null, unkept: null, aside: [],
  set: p => set(p),
}));
export const trk = useTracker.getState;
const put = (p: Partial<TrackerState>) => useTracker.setState(p);

const STOPPED: TrkNow = { mode: 'stop', scene: 0, row: 0, clock: 0, count: 0, rowFrames: 6, speeds: [6, 6], loop: false, ended: false, seconds: 0, sounds: -1, span: null, places: [], playing: [], waiting: [], liveScene: -1, waitingScene: -1, hold: 0, levels: [], regs: [], voices: [], filters: [], sample: -1, sampleOf: -1, hand: [], tried: 0, triedPlace: -1, taken: -1, counting: 0 };
/** how the song that plays stands (read parts of it with a selector: all of it is new sixty times a second) */
export const useTrkNow = create<TrkNow>(() => STOPPED);

// ---- what the worker says -------------------------------------------------------------------------------------------
let waits: TrkNow | null = null;
trkHooks({
  opened: () => trkTell(...settings()),
  now: n => {
    // (once an animation frame; a hidden window has none, and is played from a MIDI keyboard all the same)
    if (typeof document !== 'undefined' && document.hidden) { waits = null; useTrkNow.setState(n, true); }
    else if (!waits) requestAnimationFrame(() => { if (waits) useTrkNow.setState(waits, true); waits = null; }), waits = n;
    else waits = n;
    if (n.ended && n.mode === 'song' && n.levels.every(l => l === 0)) do_({ t: 'stop' });
  },
  played: p => {
    // (a clip that is moved some semitones is written so that it sounds as it was played)
    const at = p.place, note = p.note === NOTE_OFF ? NOTE_OFF : Math.max(1, Math.min(NOTE_MAX, p.note - (useTrkNow.getState().playing[p.ch]?.transpose ?? 0)));
    // (its note was undone with the key still down: there is nothing to let go of)
    if (note === NOTE_OFF) { const d = down.get(p.ch); down.delete(p.ch); if (d?.undone) return; }
    // (how late it is says only when the row's old note began)
    const n = editRow(at.pattern, at.row, r => (note === NOTE_OFF ? (r.note ? r : { ...r, note }) : { ...r, note, ins: p.ins, ...(r.cmd === CMD.late ? { cmd: 0, arg: 0 } : {}) }), 'Notes played', 'played');
    if (note !== NOTE_OFF) if (n) down.set(p.ch, { step: n, undone: false }); else down.delete(p.ch);
  },
  turned: moves => writeTurned(moves),
  letGo: (kind, was) => leaves(kind, was),
  problem: problem => put({ problem }),
  gone: () => { waits = null; holds.clear(); down.clear(); useTrkNow.setState(STOPPED, true); },
});

/** Something done to what plays (it starts the sound the first time). */
export function do_(...what: Parameters<typeof trkDo> extends [TrkSong, ...infer A] ? A : never): void { trkDo(trk().song, ...what); }

// ---- what is turned, written in the song ------------------------------------------------------------------------------
/** The holds of the hand on what it turns that were written (core's TrkMoved), by number: the step to undo each is in, the
 *  pattern it was last written in, by channel, and whether it is `undone`, or drawn over or taken away by somebody: what is
 *  told of it after that is not written, as it is the whole of it once more. `told`: what plays knows. */
const holds = new Map<number, { step: number; kind: TrkMoveKind; at: Map<number, number>; undone: boolean; told: boolean }>();
/** the most of them that are known: those that were written last */
const HOLDS = 64;
/** the keys that are down, by channel, the step that their notes are in, and whether that is undone */
const down = new Map<number, { step: number; undone: boolean }>();
let writes = false;
const written_ = (s: TrkSong, moves: readonly TrkMoved[]): TrkSong => moves.reduce((x, m) => trkWriteMove(x, m.pattern, m.kind, m.from, m.to, m.move), s);
/** What the wheels and knobs did is written in the song. What begins is one step to undo with the notes that are played at that
 *  time; from then on it goes on in that step, however long it lasts and whatever else is done meanwhile. */
function writeTurned(moves: readonly TrkMoved[]): void {
  const by = new Map<number, TrkMoved[]>(), fresh: TrkMoved[] = [];
  for (const m of moves) { const h = holds.get(m.hold); if (!h) fresh.push(m); else if (!h.undone) by.set(h.step, [...(by.get(h.step) ?? []), m]); }
  writes = true;
  const has = (step: number, all: readonly TrkMoved[]) => { for (const m of all) { const h = holds.get(m.hold) ?? { step, kind: m.kind, at: new Map<number, number>(), undone: false, told: false }; h.step = step; h.at.set(m.ch, m.pattern); holds.delete(m.hold); holds.set(m.hold, h); } };
  for (const [step, all] of by) if (goesOn(step, all)) has(step, all); else fresh.push(...all);
  const step = fresh.length ? edit('Wheels and knobs turned', s => written_(s, fresh), 'played') : 0;
  if (step) has(step, fresh);
  writes = false;
  for (const n of holds.keys()) if (holds.size > HOLDS) holds.delete(n); else break;
}
/** The song was changed by something else: where that changed what a hold has written nothing more is written of it, and what
 *  plays is told so. */
function dropHolds(song: TrkSong, was: TrkSong): void {
  if (writes || !holds.size) return;
  for (const h of holds.values()) if (song.patterns !== was.patterns) for (const [ch, k] of h.at) {
    const now = patternNow(was, song, k, false);
    if (now < 0) { h.at.delete(ch); continue; }
    h.at.set(ch, now);
    h.undone ||= !trkSameMoves(was.patterns[k]?.moves, song.patterns[now]?.moves, [h.kind]);
  }
  const over = [...holds].filter(([, h]) => h.undone && !h.told);
  for (const [, h] of over) h.told = true;
  if (over.length) trkTell({ t: 'drop', holds: over.map(([n]) => n) });
}
/** What goes on in a step, though others can have come after it: it is put into the songs that those have too, as if it had
 *  been there as they were done, so that each is undone by itself. (Where the patterns have other numbers it is not: undone to
 *  there, it is as long as it was then.) false: the step is not there any more. */
function goesOn(n: number, moves: readonly TrkMoved[]): boolean {
  const st = trk(), at = st.past.findIndex(p => p.n === n), patterns = [...new Set(moves.map(m => m.pattern))];
  if (at < 0) return false;
  // (a pattern that two of the songs have is one in both after this, too)
  const made = new Map<TrkPattern, TrkPattern>();
  const also = (s: TrkSong): TrkSong => {
    let now = s;
    for (const k of patterns) {
      const p = s.patterns[k];
      if (!p) continue;
      let x = made.get(p);
      if (!x) made.set(p, x = written_(s, moves.filter(m => m.pattern === k)).patterns[k]);
      if (x !== p) now = { ...now, patterns: now.patterns.map((y, i) => (i === k ? x : y)) };
    }
    if (now !== s) firsts.set(now, firstOf(s));
    return now;
  };
  /** the steps one after the other, from the one next to this song on, as far as the patterns have the same numbers */
  const all = (steps: readonly TrkStep[], from: number, to: number, by: 1 | -1, song: TrkSong, back: boolean): TrkStep[] => {
    const out = steps.slice();
    for (let i = from, near = song; i !== to; i += by) {
      const s = steps[i].song, [was, now] = back ? [s, near] : [near, s];
      if (!patterns.every(k => patternNow(was, now, k, false) === k)) break;
      out[i] = { ...steps[i], song: also(s) }; near = s;
    }
    return out;
  };
  const song = also(st.song);
  if (song === st.song) return true;
  const last = st.past.length - 1;
  ahead = all(ahead, ahead.length - 1, -1, -1, st.past[last].song, false);
  put({ song, dirty: true, past: all(st.past, last, at, -1, st.song, true), future: all(st.future, st.future.length - 1, -1, -1, st.song, false), ...within(song) });
  told(song, st.song); keepSoon();
  return true;
}
/** The songs of the steps that something was put into since: the ones they were made of. What was marked in those is marked in
 *  these (lib/tracker-roll.ts). */
const firsts = new WeakMap<TrkSong, TrkSong>();
export const firstOf = (s: TrkSong): TrkSong => firsts.get(s) ?? s;

// ---- the song edited ------------------------------------------------------------------------------------------------
const UNDO = 300;
/** the number of the last step */
let steps = 0;
/** the song as it is in its file (or as it was when it was opened): undone back to it, it is saved again */
let saved: TrkSong | null = null;
interface Merging { key: string; at: number }
let merging: Merging | null = null, holding = false, firm = false, keeping = 0;
/** what could be done again before the step that is made while a handle is held: it can still when the step comes to nothing */
let ahead: TrackerState['future'] = [];
/** the `merge` of what is changed by the handle that is held, and the change just before it in what can be undone */
let owner: string | null = null, under: Merging | null = null;
/** the end of the `merge` of what a knob of a MIDI device writes in the song (lib/tracker-turns.ts) */
export const TURNED = ' turned';
/** changes that come while a handle is drawn, and are not the drag's: the notes that are played, the tempo tapped, and what
 *  a knob turns: the other hand is on it */
const beside = (merge: string): boolean => merge === 'played' || merge === 'tempo' || merge.endsWith(TURNED);

/**
 * The song changed: `f` gives the new one (the same object: nothing was done). `what` is what Undo says. Changes with
 * the same `merge` that follow within `gap` ms of each other (a handle dragged, a value turned) are undone as one.
 * The number of the step it is in is given back (0: nothing was done).
 */
export function edit(what: string, f: (s: TrkSong) => TrkSong, merge?: string, gap = 900): number {
  const st = trk(), song = f(st.song), t = performance.now(), on = (m: Merging | null): boolean => !!merge && m?.key === merge && t - m.at < gap;
  if (song === st.song) { if (merging && on(merging)) merging.at = t; return 0; }
  if (holding && owner && merge && merge !== owner && beside(merge) && st.past.length) {
    // (a step of its own under the drag's, which is still the last one, and goes on as one. But where the drag has made a
    // pattern the numbers of the patterns are others without it: then it is a part of the drag's step)
    const past = st.past.slice(), drag = past.pop()!, base = drag.song.patterns.length === st.song.patterns.length ? f(drag.song) : drag.song;
    const own = base !== drag.song;
    if (own) { if (!on(under)) past.push({ n: ++steps, song: drag.song, what }); under = { key: merge, at: t }; }
    // (what could be done again before the drag would do it without this)
    ahead = [];
    const n = own ? past[past.length - 1].n : drag.n;
    put({ song, dirty: true, future: [], past: [...past, { ...drag, song: base }].slice(-UNDO), ...within(song) });
    told(song, st.song); keepSoon();
    return n;
  }
  // (what is held goes on as one step however long the hand rests; the notes that are played are never what is held)
  const same = !!merge && merging?.key === merge && ((holding && merge !== 'played') || t - merging.at < gap) && st.past.length > 0;
  if (holding && merge && merge !== owner && !beside(merge)) { owner = merge; under = same ? null : merging; if (!same) ahead = st.future; }
  merging = merge ? { key: merge, at: t } : null;
  const n = same ? st.past[st.past.length - 1].n : ++steps;
  put({ song, dirty: true, future: [], ...(same ? {} : { past: [...st.past.slice(-UNDO + 1), { n, song: st.song, what }] }), ...within(song) });
  told(song, st.song); keepSoon();
  return n;
}
/** A handle is taken hold of: until editDone what has the same `merge` is one change, however long the hand rests. `f` true:
 *  until editDone(true), whatever else ends meanwhile (a field that is left, a part of the page that goes away). */
export const editHeld = (f?: unknown): void => { holding = true; firm = f === true; owner = null; };
export const handleHeld = (): boolean => holding;
/** the same song, or one where patterns were written and have been put back as they were */
const asBefore = (a: TrkSong, b: TrkSong): boolean => a === b || (a.patterns.length === b.patterns.length && (Object.keys(b) as (keyof TrkSong)[]).every(k => k === 'patterns' || a[k] === b[k]) && b.patterns.every((p, i) => p.name === a.patterns[i].name && trkSameMoves(p.moves, a.patterns[i].moves) && trkSetRows(a, i, p.rows) === a));
/** The end of a drag: what comes next is undone by itself. One that ended where it began has done nothing: there is no
 *  step to undo. */
export function editDone(f?: unknown): void {
  if (firm && f !== true) return;
  const { song, past, future } = trk(), step = past[past.length - 1];
  if (holding && owner && step && asBefore(step.song, song)) put({ song: step.song, past: past.slice(0, -1), dirty: step.song !== saved, ...(future.length ? {} : { future: ahead }) });
  merging = owner = null; holding = firm = false; ahead = [];
}
export function undo(): void {
  const st = trk(), p = st.past[st.past.length - 1];
  if (!p) return;
  merging = owner = null;
  put({ song: p.song, dirty: p.song !== saved, past: st.past.slice(0, -1), future: [...st.future, { ...p, song: st.song }], ...within(p.song) });
  // (what is still turned or held of it is not written any more: that would do some of it again)
  for (const h of holds.values()) if (h.step === p.n) h.undone = true;
  for (const d of down.values()) if (d.step === p.n) d.undone = true;
  told(p.song, st.song); keepSoon();
}
export function redo(): void {
  const st = trk(), p = st.future[st.future.length - 1];
  if (!p) return;
  merging = owner = null;
  put({ song: p.song, dirty: p.song !== saved, future: st.future.slice(0, -1), past: [...st.past, { ...p, song: st.song }], ...within(p.song) });
  for (const d of down.values()) if (d.step === p.n) d.undone = false;
  told(p.song, st.song); keepSoon();
}
/** the song told to what plays, with another number of SIDs which channels are not heard now, and with another bar when a clip starts */
function told(song: TrkSong, was: TrkSong): void {
  const { muted, quantize } = trk(), rows = startRows(quantize, song);
  dropHolds(song, was);
  trkSong(song);
  if (song.sids !== was.sids) trkTell({ t: 'mute', mask: muted });
  if (rows !== startRows(quantize, was)) trkTell({ t: 'quantize', rows });
}
/** a bit for each channel, with another number of SIDs: the samples' is the last, and the second SID's voices have none */
const channelBits = (bits: number, was: TrkSong, now: TrkSong): number => (bits & 7) | (((bits >> trkVoices(was)) & 1) << trkVoices(now));
/** what is marked, as far as the scene has rows (null: it has none of them) */
function markWithin(m: TrkMark | null, rows: number): TrkMark | null {
  if (!m || Math.max(m.row0, m.row1) < rows) return m;
  return Math.min(m.row0, m.row1) >= rows ? null : { ...m, row0: Math.min(m.row0, rows - 1), row1: Math.min(m.row1, rows - 1) };
}
/** The rows that go round stay with their scenes, wherever these are now, as in what plays (core's TrkEngine): one that was
 *  changed has its place, and what was deleted had them. */
function rangesIn(ranges: TrackerState['ranges'], was: TrkSong['scenes'], now: TrkSong['scenes']): TrackerState['ranges'] {
  if (was === now || !Object.keys(ranges).length) return ranges;
  const out: Record<number, TrkSpan> = {};
  for (const [k, s] of Object.entries(ranges)) { const i = now[+k] === was[+k] ? +k : now.indexOf(was[+k]); if (i >= 0) out[i] = s; else if (was.length === now.length) out[+k] = s; }
  return out;
}
/** the cursor and what is picked, inside the song as it is now */
function within(song: TrkSong): Partial<TrackerState> {
  const st = trk(), scene = Math.min(st.scene, song.scenes.length - 1), ch = Math.min(st.cursor.ch, trkChannels(song) - 1), row = Math.min(st.cursor.row, song.scenes[scene].rows - 1);
  return {
    scene, ranges: rangesIn(st.ranges, st.song.scenes, song.scenes), cursor: ch === st.cursor.ch && row === st.cursor.row ? st.cursor : { ...st.cursor, ch, row }, mark: scene === st.scene && song.sids === st.song.sids ? markWithin(st.mark, song.scenes[scene].rows) : null,
    ins: Math.max(1, Math.min(st.ins, song.instruments.length)), sample: Math.max(1, Math.min(st.sample, song.samples.length)),
    ...(st.shows === 'sample' && !song.samples.length ? { shows: 'instrument' as const } : {}),
    ...(song.sids !== st.song.sids ? { muted: channelBits(st.muted, st.song, song), armed: channelBits(st.armed, st.song, song) } : {}),
  };
}
/** one row of a pattern changed */
export function editRow(pattern: number, row: number, f: (r: TrkRow) => TrkRow, what = 'Edit a row', merge?: string): number {
  return edit(what, s => {
    const p = s.patterns[pattern], r = p?.rows[row];
    if (!r) return s;
    const n = tidyRow(f(r));
    if (n.note === r.note && n.ins === r.ins && n.cmd === r.cmd && n.arg === r.arg) return s;
    return { ...s, patterns: s.patterns.map((x, i) => (i === pattern ? { ...p, rows: p.rows.map((y, k) => (k === row ? n : y)) } : x)) };
  }, merge);
}
/** the pattern a row of a scene's channel is written in, and its row there (null: the channel has none there) */
export function placeIn(s: TrkSong, scene: number, ch: number, row: number): { pattern: number; row: number } | null {
  const c = s.scenes[scene]?.cells[ch];
  return c ? { pattern: c.pattern, row: row % s.patterns[c.pattern].rows.length } : null;
}

/** Another song in the tracker (opened, new, made from a .sid): what plays stops, and there is nothing to undo. */
export function openTrkSong(song: TrkSong, name: string | null = null, dirty = false, path: string | null = null): void {
  merging = owner = null; saved = dirty ? null : song; holds.clear(); down.clear();
  put({ song, name, path, dirty, past: [], future: [], scene: 0, cursor: { ch: 0, row: 0, col: 0 }, mark: null, ranges: {}, ins: 1, sample: 1, shows: 'instrument', muted: 0, armed: trk().song.sids === song.sids ? trk().armed : channelBits(trk().armed, trk().song, song), transpose: 0, problem: null });
  waits = null; useTrkNow.setState(STOPPED, true);
  trkOther(song); trkTell({ t: 'quantize', rows: startRows(trk().quantize, song) }, { t: 'mute', mask: 0 }, { t: 'transpose', by: 0 }, { t: 'sweep', sweep: null }); turn(NOT_TURNED); keepSoon();
}
/** the song is in its file (`song`: as it was written; it can have been changed meanwhile) */
export function savedTrkSong(name: string, path: string | null, song: TrkSong = trk().song): void { saved = song; put({ name, path, dirty: trk().song !== song }); keepSoon(); }
/** the song's file has another name or place now, and the song is as it was */
export function trkFileIs(name: string, path: string): void { put({ name, path }); keepSoon(); }

function keepSoon(): void {
  clearTimeout(keeping);
  keeping = window.setTimeout(() => void keepNow(), 400);
}
/** the writing that goes on: the next waits for it, so that the last change is what is kept */
let kept: Promise<void> = Promise.resolve();
/** Where the song and the settings are kept while a SidTracker project is open (lib/tracker-project.ts), in place of
 *  Mimir's own storage. `song` puts the song in its file; `prefs` is told that a setting is another. */
export interface TrkKeeper { song: () => Promise<void>; prefs: () => void }
let keeper: TrkKeeper | null = null;
/** the kept song has been looked for: before that nothing is written over it */
let found = false;
/** the song kept as it is now, when it was changed since it was kept (at once: the window closes) */
export function keepNow(): Promise<void> {
  if (!keeping) return kept;
  clearTimeout(keeping); keeping = 0;
  return kept = kept.then(() => {
    const st = trk();
    if (keeper) return keeper.song().then(() => { if (trk().unkept) put({ unkept: null }); }, (e: unknown) => notKept(`This song is not saved in the project: ${errorText(e)}`, e));
    return found ? keepSong({ song: st.song, name: st.name, dirty: st.dirty, path: st.path }, !seen).then(aside => {
      seen = true;
      put({ unkept: null, ...(aside ? { aside } : {}) });
    }, (e: unknown) => notKept(`This song is not kept for the next start: ${errorText(e)}. Save it to a file`, e)) : undefined;
  });
}
beforeClosing(keepNow);
/** Mimir could not keep the song, or could not look for the one kept: said once, until it can again */
function notKept(text: string, e: unknown): void { put({ ...(trk().unkept ? {} : { problem: text }), unkept: errorText(e) }); }
/** what was kept the last time has been looked at (not: it is put aside when this one is kept, not written over) */
let seen = true, looked: Promise<void> | null = null;
/** the song that was open the last time, looked for once; and a project that is opened or left, waited for */
export const loadKept = async (first: () => TrkSong): Promise<void> => { await lookKept(first); await going; };
const lookKept = (first: () => TrkSong): Promise<void> => looked ??= keptSong().then(({ kept: k, aside, problem }) => {
  const song = k?.song ?? first();
  if (!trk().past.length) { saved = k?.dirty ? null : song; put({ song, name: k?.name ?? null, dirty: k?.dirty ?? false, path: k?.path ?? null }); }
  found = true;
  put({ ready: !turning, aside, ...(problem ? { problem } : {}) });
}, (e: unknown) => {
  seen = false; found = true;
  if (!trk().past.length) { saved = first(); put({ song: saved }); }
  put({ ready: !turning });
  notKept(`The song that was open the last time could not be looked for: ${errorText(e)}. Until that works Mimir keeps no song for the next start: save yours to a file`, e);
});
/** the song kept once more, though nothing was changed since it was, or since that went wrong */
export const trkSaveNow = (): Promise<void> => { keepSoon(); return keepNow(); };

// ---- a project ------------------------------------------------------------------------------------------------------
/** What is in SidTracker outside of projects, while one is open: as it was, with what can be undone. It is there again when
 *  the project is left. */
type Outside = Pick<TrackerState, 'song' | 'name' | 'path' | 'dirty' | 'past' | 'future' | 'scene' | 'cursor' | 'ranges' | 'ins' | 'sample' | 'shows' | 'muted' | 'armed' | 'transpose' | 'record' | 'overdub' | 'unkept'> & { saved: TrkSong | null };
let outside: Outside | null = null;
/** the song outside of the project that is open (null: no project is), for the question before the window closes */
export const outsideSong = (): Outside | null => outside;
/** how many projects are being opened or left now, one after the other, and the last of them */
let turning = 0, going: Promise<unknown> = Promise.resolve();
/** One after the other: `f` finds what the project has, and gives what puts it here. What is here until then is kept where it
 *  belongs, and nothing is changed meanwhile (the tab shows nothing: `ready`). */
export function trkTurnTo(f: () => Promise<() => void>): Promise<void> {
  turning++; put({ ready: false });
  const p = going.catch(() => undefined).then(async () => {
    await lookKept(newSong);
    try { const go = await f(); while (keeping) await keepNow(); await kept; go(); } finally { turning--; put({ ready: !turning && found }); }
  });
  going = p.catch(() => undefined);
  return p;
}
/** What is kept goes to a project from now on, with its settings, or to Mimir's own storage again (null), with the song and the
 *  settings that were here. A project's song is put here after it (openTrkSong). */
export function trkKeptIn(k: TrkKeeper | null, prefs?: Partial<Record<keyof TrkPrefs, unknown>>): void {
  if (k && !outside) { const { song, name, path, dirty, past, future, scene, cursor, ranges, ins, sample, shows, muted, armed, transpose, record, overdub, unkept } = trk(); outside = { song, name, path, dirty, past, future, scene, cursor, ranges, ins, sample, shows, muted, armed, transpose, record, overdub, unkept, saved }; }
  keeper = k;
  putPrefs(k ? tidyPrefs(prefs ?? {}) : readPrefs());
  if (k || !outside) return;
  const { saved: was, ...o } = outside;
  outside = null;
  openTrkSong(o.song, o.name, o.dirty, o.path); saved = was; put(o);
  trkTell({ t: 'mute', mask: o.muted }, { t: 'transpose', by: o.transpose });
}
/** what is no part of the song that was put here, as it was the last time it was worked with */
export function trkPlaced(p: Pick<TrackerState, 'ranges' | 'muted' | 'armed' | 'transpose'>): void {
  put(p); trkTell({ t: 'mute', mask: p.muted }, { t: 'transpose', by: p.transpose });
}
/** the metronome, as what plays is told of it */
const clickLoud = () => (trk().click / 100) ** 2;
const clicks = () => ({ t: 'metronome', loud: trk().metronome ? clickLoud() : 0 }) as const;
function putPrefs(p: TrkPrefs): void {
  put(p);
  trkVolume(p.volume); trkLatency(p.latency);
  trkTell({ t: 'spread', spread: p.spread / 100 }, { t: 'quantize', rows: startRows(p.quantize, trk().song) }, { t: 'follow', on: p.goOn }, clicks());
}
/** the first song that was put aside is in a file now */
export async function asideSaved(): Promise<void> { put({ aside: trk().aside.slice(1) }); await dropAside().catch(() => undefined); }

// ---- how the tracker is set -----------------------------------------------------------------------------------------
/** a setting changed: kept, and told to what plays */
export function setPref<K extends keyof TrkPrefs>(key: K, value: TrkPrefs[K]): void {
  put({ [key]: value } as Partial<TrackerState>);
  const st = trk();
  if (keeper) keeper.prefs(); else store.set(PREFS, prefsNow());
  if (key === 'volume') trkVolume(st.volume);
  else if (key === 'latency') trkLatency(st.latency);
  else if (key === 'spread') trkTell({ t: 'spread', spread: st.spread / 100 });
  else if (key === 'quantize') trkTell({ t: 'quantize', rows: startRows(st.quantize, st.song) });
  else if (key === 'metronome' || key === 'click') trkTell(clicks());
  else if (key === 'goOn') trkTell({ t: 'follow', on: st.goOn });
}
trkVolume(trk().volume); trkLatency(trk().latency);

/** What the wheels and knobs of a MIDI device have turned (lib/tracker-turns.ts). It is no part of the state: a wheel says
 *  where it is a hundred times a second, and nothing is drawn by this. */
let turned: Readonly<TrkTurned> = NOT_TURNED;
export const turnedNow = (): Readonly<TrkTurned> => turned;
export function turn(t: Readonly<TrkTurned>): void { if (t === turned) return; turned = t; trkTell({ t: 'turn', turned: t }); }

/** Whether what is turned is written in the song as that plays, the voice whose pattern has the filter then, and the things that
 *  are turned by what stays where it is left (lib/tracker-turns.ts says it). */
export interface TurnsWritten { on: boolean; ch: number; stays: readonly TrkMoveKind[] }
let written: TurnsWritten = { on: false, ch: 0, stays: [] };
export function turnsWritten(w: TurnsWritten): void { if (w.on === written.on && w.ch === written.ch && w.stays.join() === written.stays.join()) return; written = w; trkTell({ t: 'writes', ...w }); }
let leaves: (kind: TrkMoveKind, was: string) => void = () => undefined;
/** `f` runs as the hand is thought to be gone from a thing it turned, or what it did is in the song */
export const onLeft = (f: typeof leaves): void => { leaves = f; };

/** whether what is played by hand is written now */
export const writing = (): boolean => { const st = trk(); return st.view === 'live' ? st.overdub : st.record; };
/** the channels not heard */
export function setMuted(mask: number): void { put({ muted: mask }); trkTell({ t: 'mute', mask }); }
/** one channel alone, or all again when it is alone already */
export function solo(ch: number): void {
  const all = (1 << trkChannels(trk().song)) - 1, alone = all & ~(1 << ch);
  setMuted(trk().muted === alone ? 0 : alone);
}

// ---- the transport --------------------------------------------------------------------------------------------------
const settings = () => { const st = trk(); return [{ t: 'quantize', rows: startRows(st.quantize, st.song) }, { t: 'spread', spread: st.spread / 100 }, { t: 'mute', mask: st.muted }, { t: 'transpose', by: st.transpose }, { t: 'turn', turned }, { t: 'writes', ...written }, { t: 'follow', on: st.goOn }, clicks()] as const; };
/** The song from its beginning, from the scene that is edited, or that scene alone round and round. `range`: only the rows of
 *  it that were picked for that, if some were. While what is played is written the bars are counted first that are set for it
 *  (`counted` false: they are not, for it is only to be heard). */
export function playSong(from: 'start' | 'scene' | 'cursor' | 'loop' | 'range' = 'start', counted = true): void {
  const st = trk(), span = from === 'range' ? trkSpanIn(st.ranges[st.scene], st.song.scenes[st.scene].rows) : null;
  do_(...settings(), { t: 'play', scene: from === 'start' ? 0 : st.scene, row: from === 'cursor' ? st.cursor.row : span?.from ?? 0, loop: from === 'loop' || from === 'range', span: span && st.ranges[st.scene], ...(counted && st.countIn && st.view !== 'live' && st.record ? { count: { bars: st.countIn, loud: clickLoud() } } : {}) });
}
/** The rows of a scene that go round (null: all of them): in what plays too, if that is the scene that goes round there. */
export function setRange(scene: number, span: TrkSpan | null): void {
  const { [scene]: _, ...ranges } = trk().ranges;
  put({ ranges: span ? { ...ranges, [scene]: span } : ranges });
  trkTell({ t: 'span', scene, span });
}
/** the scene that plays goes round, or the song goes on after it (`range`: the rows of it go round that were picked) */
export function loopSong(on: boolean, range = false): void { const { scene } = useTrkNow.getState(); do_({ t: 'loop', on }, { t: 'span', scene, span: on && range ? trk().ranges[scene] ?? null : null }); }
export const stopSong = (): void => do_({ t: 'stop' });
export function launchClip(ch: number, cell: TrkSong['scenes'][number]['cells'][number]): void { do_(...settings(), { t: 'launch', ch, cell }); }
export function launchScene(scene: number): void { do_(...settings(), { t: 'scene', scene }); }
