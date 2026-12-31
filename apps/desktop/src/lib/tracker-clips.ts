/* SidTracker's live view, what is worked out of a song and of how it plays (spec 10.10): which pads play and wait, the
 * clock, the speeds a tempo gives, and the notes the song plays. Pure. */
import { NOTE_MAX, NOTE_OFF, SPEED_MAX, SPEED_MIN, trkClock, trkFrame, type TrkCell, type TrkMode, type TrkPattern, type TrkPlace, type TrkSong } from '@mimir/core';
import { speedOf, swingMax, tempoOf } from './tracker-bar';

/** what is read here of how the song stands (the worker's TrkNow, without the browser's types that come with it) */
export interface ClipsNow {
  mode: TrkMode; scene: number; clock: number; count: number; rowFrames: number; places: readonly (TrkPlace | null)[];
  playing: readonly (TrkCell | null)[]; waiting: readonly (TrkCell | null | undefined)[]; liveScene: number; waitingScene: number;
}

// ---- the clock ------------------------------------------------------------------------------------------------------
/** The row that sounds, counted from the start (the engine has read the next one two frames before it). */
export const soundingRow = (n: Pick<ClipsNow, 'clock' | 'count'>): number => Math.max(0, n.clock - (n.count <= 1 ? 2 : 1));
export interface TrkClockAt { bar: number; beat: number; beats: number; of: number }
/** the bar and the beat from 1, the beats of a bar, and how far into the beat it is (0-1) */
export function clockAt(n: Pick<ClipsNow, 'clock' | 'count' | 'rowFrames'>, song: Pick<TrkSong, 'beat' | 'bar'>): TrkClockAt {
  const r = soundingRow(n), in_ = r % song.bar, done = 1 - (n.count + 1) / Math.max(1, n.rowFrames);
  return { bar: Math.floor(r / song.bar) + 1, beat: Math.floor(in_ / song.beat) + 1, beats: Math.max(1, Math.ceil(song.bar / song.beat)), of: (in_ % song.beat + Math.max(0, Math.min(1, done))) / song.beat };
}
/** When what is pressed starts: at once, or at the next beat, bar or second bar of the song that is open. */
export const TRK_STARTS = ['now', 'beat', 'bar', 'bars2'] as const;
export type TrkStart = typeof TRK_STARTS[number];
/** the rows that is, in a song */
export const startRows = (at: TrkStart, song: Pick<TrkSong, 'beat' | 'bar'>): number => (at === 'now' ? 1 : at === 'beat' ? song.beat : at === 'bar' ? song.bar : song.bar * 2);
/** the rows until what waits starts */
export const rowsToStart = (clock: number, quantize: number): number => (quantize <= 1 ? 0 : (quantize - clock % quantize) % quantize);
/** the beats until it starts, as a pad counts them down: 1 to the very last row (0: at once, nothing is counted) */
export const beatsToStart = (clock: number, quantize: number, beat: number): number => (quantize <= 1 ? 0 : Math.max(1, Math.ceil(rowsToStart(clock, quantize) / beat)));

// ---- the tempo ------------------------------------------------------------------------------------------------------
/** The next speed up (`by` 1, faster) or down: a frame less or more in two rows together, the swing kept as far as it fits. */
export function speedStep(s: readonly [number, number], by: 1 | -1): [number, number] {
  const { total, swing } = tempoOf(s), to = Math.max(SPEED_MIN * 2, Math.min(SPEED_MAX * 2, total - by));
  return speedOf(to, Math.min(swing, swingMax(to)));
}
/** the speed nearest to so many beats a minute */
export const speedFor = (song: Pick<TrkSong, 'clock' | 'beat'>, bpm: number): [number, number] => speedOf(2 * 60 * trkClock(song) / trkFrame(song) / (bpm * song.beat), 0);
/** The tempo beaten on a button: the times of the beats (ms), those of the last go kept, and the beats a minute they
 *  give (0: one more is needed). */
export function tapped(times: readonly number[], now: number): { times: number[]; bpm: number } {
  const last = times[times.length - 1], kept = last !== undefined && now - last < 2000 ? [...times.slice(-7), now] : [now];
  return { times: kept, bpm: kept.length < 2 ? 0 : 60_000 * (kept.length - 1) / (kept[kept.length - 1] - kept[0]) };
}

// ---- the pads -------------------------------------------------------------------------------------------------------
/** For each channel the scene whose clip plays (-1: none) and whose clip waits (-1: none, -2: it is to stop); the scene
 *  that plays and that waits; and what was last asked for by hand, with when (the worker's answer is on its way). */
export interface TrkPads { row: number[]; wait: number[]; scene: number; next: number; want: number[]; asked: number[] }
export const noPads = (n: number): TrkPads => ({ row: Array(n).fill(-1), wait: Array(n).fill(-1), scene: -1, next: -1, want: Array(n).fill(-1), asked: Array(n).fill(-1e9) });
export type PadState = 'empty' | 'still' | 'playing' | 'waiting' | 'stopping' | 'again';
/** how long what was asked for is shown before the worker has said that it is so, ms */
const ANSWER = 200;
const sameCell = (a: TrkCell | null | undefined, b: TrkCell | null | undefined) => !!a && !!b && a.pattern === b.pattern && a.transpose === b.transpose;

/** Which pads play and wait now. The engine tells a clip by its pattern, and one pattern is often in several scenes:
 *  the pad is the one that was started, or that of the scene that plays. The same object when nothing is new. */
export function padsNow(was: TrkPads, now: Pick<ClipsNow, 'mode' | 'scene' | 'playing' | 'waiting' | 'liveScene' | 'waitingScene'>, song: TrkSong, t: number): TrkPads {
  const n = song.scenes[0]?.cells.length ?? 0, row: number[] = [], wait: number[] = [], want = was.want.slice(0, n), asked = was.asked.slice(0, n);
  const live = now.mode === 'live', scene = live ? now.liveScene : now.mode === 'song' ? now.scene : -1;
  const find = (ch: number, cell: TrkCell, ...first: number[]) => {
    for (const i of first) if (i >= 0 && sameCell(song.scenes[i]?.cells[ch], cell)) return i;
    return song.scenes.findIndex(s => sameCell(s.cells[ch], cell));
  };
  for (let ch = 0; ch < n; ch++) {
    while (want.length <= ch) { want.push(-1); asked.push(-1e9); }
    const p = now.playing[ch], w = live ? now.waiting[ch] : undefined, hurry = t - asked[ch] < ANSWER;
    const had = was.row[ch] ?? -1, waited = was.wait[ch] ?? -1;
    // (what waited has started: the pad it was started from)
    const started = w === undefined && waited >= 0;
    row.push(!p ? -1 : now.mode === 'song' ? find(ch, p, scene) : started ? find(ch, p, want[ch], scene, had) : was.scene !== scene ? find(ch, p, scene, had) : find(ch, p, had, scene));
    if (w === null) wait.push(p ? -2 : -1);
    else if (w) wait.push(find(ch, w, want[ch], now.waitingScene));
    else if (hurry && waited === want[ch] && (waited === -2 ? !!p : waited >= 0 && !sameCell(p, song.scenes[waited]?.cells[ch]))) wait.push(waited);
    else wait.push(-1);
  }
  const plays = scene >= 0 && (now.mode === 'song' || row.some(r => r === scene)) ? scene : -1, next = live ? now.waitingScene : -1;
  const like = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  if (like(row, was.row) && like(wait, was.wait) && plays === was.scene && next === was.next) return was;
  return { row, wait, scene: plays, next, want, asked };
}
export function padState(p: TrkPads, ch: number, scene: number, empty: boolean): PadState {
  if (empty) return 'empty';
  const on = p.row[ch] === scene;
  if (p.wait[ch] === scene) return on ? 'again' : 'waiting';
  return on ? (p.wait[ch] === -2 ? 'stopping' : 'playing') : 'still';
}

/** Whether something plays or waits to start (when all clips are stopped the clock goes on, with nothing on it; a scene
 *  with nothing in it plays: it is a rest). */
export const somePlays = (p: Pick<TrkPads, 'wait'>, now: Pick<ClipsNow, 'mode' | 'playing' | 'waiting' | 'liveScene' | 'waitingScene'>): boolean =>
  p.wait.some(w => w >= 0) || now.mode === 'song' || (now.mode === 'live' && (now.liveScene >= 0 || now.waitingScene >= 0 || now.playing.some(c => c) || now.waiting.some(c => c)));
/** the music goes, or is counted in: what is played by hand is not written at the cursor then */
export const goes = (now: { mode: ClipsNow['mode']; counting?: number }): boolean => now.mode !== 'stop' || !!now.counting;
/** Whether the tracker is at work, as the bar and the tab show it: not when all clips are stopped and only the clock goes on
 *  (unless the set is recorded, which that is a part of). */
export const atWork = (now: Pick<ClipsNow, 'mode' | 'playing' | 'waiting' | 'liveScene' | 'waitingScene'> & { taken: number; counting?: number }): boolean => goes(now) && now.mode === 'stop' || (now.mode === 'live' && now.taken >= 0) || somePlays({ wait: [] }, now);
/** The row of the clock the scene that plays began on: `from` as it was, or the row that is read as it starts or starts
 *  again. A song that was gone live with has its clock from the scene's first row. */
export function sceneBegan(from: number, was: Pick<TrkPads, 'scene' | 'next'>, is: Pick<TrkPads, 'scene' | 'next'>, now: Pick<ClipsNow, 'mode' | 'clock'>): number {
  if (now.mode !== 'live' || is.scene < 0) return 0;
  return is.scene !== was.scene || (was.next === is.scene && is.next < 0) ? Math.max(0, now.clock - 1) : from;
}

// ---- what sounds ----------------------------------------------------------------------------------------------------
/** the notes the song itself plays on each channel, from the rows that sound (0: none is held); `was` goes on */
export function songNotes(was: readonly number[], now: Pick<ClipsNow, 'mode' | 'places' | 'playing' | 'count'>, song: TrkSong): number[] {
  return now.places.map((p, ch) => {
    const r = p && song.patterns[p.pattern]?.rows[p.row];
    if (now.mode === 'stop' || !now.playing[ch]) return 0;
    if (!r || !r.note) return was[ch] ?? 0;
    return r.note === NOTE_OFF ? 0 : Math.max(1, Math.min(NOTE_MAX, r.note + (ch === now.places.length - 1 ? 0 : now.playing[ch]!.transpose)));
  });
}

/** What each channel sounds with, its number from 1: a voice's instrument, played by hand or by its pattern, and the
 *  samples' sample, last. While a channel is silent it is what sounded there last (0: nothing has yet). */
export function channelSounds(was: readonly number[], now: { levels: readonly number[]; voices: readonly { ins: number }[]; hand: readonly number[]; sampleOf: number }): number[] {
  const n = now.levels.length, had = was.length === n + 1 ? was : [];
  if (!n) return [...was];
  return [...now.levels.map((l, v) => (l > 0 ? now.hand[v] || now.voices[v]?.ins : 0) || (had[v] ?? 0)), now.sampleOf >= 0 ? now.sampleOf + 1 : had[n] ?? 0];
}
/** the same with the numbers of the song as it is now: what was moved in its list is found again, what is gone was nothing */
export function soundsMoved(sounds: readonly number[], was: Pick<TrkSong, 'instruments' | 'samples'>, now: Pick<TrkSong, 'instruments' | 'samples'>): readonly number[] {
  const at = (n: number, a: readonly unknown[], b: readonly unknown[]): number => {
    if (!n || a === b || a[n - 1] === b[n - 1]) return n;
    const k = b.indexOf(a[n - 1]);
    // (one that was changed is a new one in the old one's place)
    return k >= 0 ? k + 1 : b[n - 1] && !a.includes(b[n - 1]) ? n : 0;
  };
  const r = sounds.map((n, i) => (i === sounds.length - 1 ? at(n, was.samples, now.samples) : at(n, was.instruments, now.instruments)));
  return r.some((n, i) => n !== sounds[i]) ? r : sounds;
}
/** the instruments (in the samples' channel the samples) a pattern's notes have, in the order they come */
export const patternSounds = (p: TrkPattern | undefined): number[] => [...new Set((p?.rows ?? []).filter(r => r.note > 0 && r.note <= NOTE_MAX && r.ins > 0).map(r => r.ins))];

/** how many waves are drawn for a pitch: more the higher it is, and never so many that they run together */
export const wavesShown = (hz: number): number => Math.max(1, Math.min(14, 1.4 * Math.pow(Math.max(1, hz) / 55, 0.62)));
