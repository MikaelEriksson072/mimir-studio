/* What is done by hand in SidTracker's live view (spec 10.10): clips started and stopped, the filter swept, rows held in
 * a loop, the tempo beaten, the set recorded; and what the view shows of it (useLive, useTrkPads). It lies beside the
 * components, as the keys (lib/tracker-keys.ts) and a MIDI keyboard (lib/tracker-midi.ts) do the same things. */
import { create } from 'zustand';
import { trkAddScene, trkChannels, trkNewPatternIn, trkVoices, type TrkSong, type TrkSweep } from '@mimir/core';
import { do_, edit, editDone, launchClip, launchScene, setMuted, setPref, stopSong, trk, useTracker, useTrkNow } from '../store/tracker';
import { trkOpen, trkTell } from './tracker-audio';
import { channelSounds, noPads, padsNow, padState, sceneBegan, somePlays, soundsMoved, speedFor, speedStep, tapped, type TrkPads } from './tracker-clips';
import { keepSide, trkRoom, trkTight, useTrkMcp } from './tracker-mcp';
import { trkUi } from './tracker-ui';

export interface LiveState {
  /** the pad the keys are on: its scene, and its channel (-1: the scene's own button) */
  at: { scene: number; ch: number };
  /** the filter as the hand has it (0-1 across and up), held now or not; it is let go with the button unless it stays */
  x: number; y: number; sweeping: boolean; stays: boolean;
  /** what it lets through (1 low, 2 band, 4 high), and the voices it is for, a bit each (0: all) */
  mode: number; voices: number;
  /** the rows held in a loop (0: none) */
  hold: number;
}
export const useLive = create<LiveState>(() => ({ at: { scene: 0, ch: 0 }, x: 0.45, y: 0.5, sweeping: false, stays: false, mode: 1, voices: 0, hold: 0 }));
const live = useLive.getState;
type Folds = { view: string; sizes: Record<string, number> };
/** Whether the instrument at the foot is folded away: in Edit never; live as it was left, and unless the window is high
 *  until it is asked for, as the pads need the height; in the piano roll, whose notes need it more, until it is asked for. */
export const footOff = (s: Folds): boolean => (s.view === 'live' ? !!(s.sizes.liveFootOff ?? (window.innerHeight < 1000 ? 1 : 0)) : s.view === 'roll' && !!(s.sizes.rollFootOff ?? 1));
export const foldFoot = (off = !footOff(trk())): void => { const { view, sizes } = trk(); if (view !== 'edit') setPref('sizes', { ...sizes, [`${view}FootOff`]: off ? 1 : 0 }); };
/** Whether the piano is folded away: the live view and the piano roll have choices of their own, where it is until it is
 *  asked for (the computer's keys play all the same). */
export const pianoOff = (s: Folds): boolean => !!(s.view === 'edit' ? s.sizes.pianoOff : s.sizes[`${s.view}PianoOff`] ?? 1);
export const foldPiano = (off = !pianoOff(trk())): void => { const { view, sizes } = trk(); setPref('sizes', { ...sizes, [view === 'edit' ? 'pianoOff' : `${view}PianoOff`]: off ? 1 : 0 }); };
/** Whether the scenes at the left are folded to their numbers: the piano roll has a choice of its own, where they are in a
 *  narrow window until they are asked for (the MCP terminal beside them makes it narrower, and folds them in all three
 *  views where it leaves too little room). */
export const isNarrow = (): boolean => trkRoom() < 1240;
export const arrangeOff = (s: Folds, narrow = isNarrow()): boolean => trkTight('arrange', s) || !!(s.view === 'roll' ? s.sizes.rollArrangeOff ?? (narrow ? 1 : 0) : s.sizes.arrangeFolded);
export const foldArrange = (off: boolean): void => { const { view, sizes } = trk(); keepSide('arrange', !off); if (off && trkTight('arrange', trk())) return; setPref('sizes', { ...sizes, [view === 'roll' ? 'rollArrangeOff' : 'arrangeFolded']: off ? 1 : 0 }); };
/** Whether the list of instruments is folded: as it was left, and where the MCP terminal leaves too little room for it. */
export const insOff = (s: Folds): boolean => trkTight('ins', s) || !!s.sizes.insFolded;
/** the same in a part of the tab, which is drawn again as either changes (a selector made anew each time, for what one that
 *  stays the same gave before is kept as long as the tracker's own state is the same) */
export const useInsOff = (): boolean => { useTrkMcp(() => trkTight('ins', trk())); return useTracker(s => insOff(s)); };
export const foldIns = (off: boolean): void => { keepSide('ins', !off); if (!off || !trkTight('ins', trk())) setPref('sizes', { ...trk().sizes, insFolded: off ? 1 : 0 }); };
/** Whether the instruments stand at the left, beside the scenes: in all three views, as it is one list. */
export const insLeft = (s: Pick<Folds, 'sizes'>): boolean => !!s.sizes.insLeft;

// ---- which pads play ------------------------------------------------------------------------------------------------
export const useTrkPads = create<TrkPads>(() => noPads(trkChannels(trk().song)));
const pads = useTrkPads.getState;
let recorded = false, began = 0, sounds: readonly number[] = [];
/** the row of the clock the scene that plays began on, and what each channel sounds with or did last (channelSounds):
 *  kept here, so that they are known when the live view is come back to */
export const sceneFrom = (): number => began;
export const soundsNow = (): readonly number[] => sounds;
useTrkNow.subscribe((now, was) => {
  const song = trk().song, p = pads(), next = padsNow(p, now, song, performance.now());
  began = sceneBegan(began, p, next, now); sounds = channelSounds(sounds, now);
  if (next !== p) useTrkPads.setState(next, true);
  // (the set is over when the music is stopped)
  if (recorded && now.mode === 'stop' && was.mode !== 'stop' && now.taken > 0) recordSet(false);
  recorded = now.taken >= 0;
});
// (another song: the hand has nothing of it yet; and the frame of the keys stays on a scene that is there)
useTracker.subscribe((s, was) => {
  if (s.song === was.song) return;
  sounds = soundsMoved(sounds, was.song, s.song);
  const { at } = live(), last = s.song.scenes.length - 1, ch = Math.min(at.ch, trkChannels(s.song) - 1);
  if (!s.past.length && !s.future.length) { sounds = []; useLive.setState({ at: { scene: 0, ch: 0 }, sweeping: false, hold: 0 }); }
  else if (at.scene > last || ch !== at.ch) useLive.setState({ at: { scene: Math.min(at.scene, last), ch } });
});
/** asked for by hand: shown at once, before the worker has answered */
function asked(p: Partial<Pick<TrkPads, 'next'>>, ...chs: [ch: number, want: number][]): void {
  const s = pads(), n = trkChannels(trk().song), fill = (a: readonly number[], or: number) => Array.from({ length: n }, (_, i) => a[i] ?? or);
  const wait = fill(s.wait, -1), want = fill(s.want, -1), at = fill(s.asked, -1e9), t = performance.now();
  for (const [ch, w] of chs) { wait[ch] = w; want[ch] = w; at[ch] = t; }
  useTrkPads.setState({ ...s, row: fill(s.row, -1), wait, want, asked: at, ...p }, true);
}

/** A pad pressed: its clip starts at the next beat, bar …; one that plays is to stop there; one that waits (to start or
 *  to stop) does not after all. An empty one stops the channel, as a scene with nothing there does. */
export function pressPad(ch: number, scene: number): void {
  const cell = trk().song.scenes[scene]?.cells[ch] ?? null, state = padState(pads(), ch, scene, !cell);
  useLive.setState({ at: { scene, ch } });
  if (state === 'waiting' || state === 'again' || state === 'stopping') { asked({}, [ch, -1]); do_({ t: 'unqueue', ch }); return; }
  if (state === 'playing') { stopChannel(ch); return; }
  if (!cell) { if (pads().row[ch] >= 0 || pads().wait[ch] >= 0) stopChannel(ch); return; }
  asked({}, [ch, scene]); launchClip(ch, cell);
}
/** An empty clip on a pad that has none; `play`: it is started, and what is played from here goes into it. */
export function makeClip(ch: number, scene: number, play = false): void {
  edit('Make a clip', s => (s.scenes[scene]?.cells[ch] ? s : trkNewPatternIn(s, scene, ch))); editDone();
  useLive.setState({ at: { scene, ch } });
  if (!trk().song.scenes[scene]?.cells[ch]) { trkUi.toast('There is no room for another pattern: a song has 200 at the most.', 'err'); return; }
  if (play) { restartPad(ch, scene); useTracker.setState({ overdub: true, armed: 1 << ch }); }
}
/** one more row of pads, after the last */
export function addScene(): void {
  const n = trk().song.scenes.length;
  edit('Add a scene', s => trkAddScene(s)); editDone();
  if (trk().song.scenes.length === n) trkUi.toast('There is no room for another scene: a song has 200 at the most.', 'err');
  else useLive.setState({ at: { scene: n, ch: Math.max(0, live().at.ch) } });
}
/** the clip from its beginning at the next bar, also when it plays already */
export function restartPad(ch: number, scene: number): void {
  const cell = trk().song.scenes[scene]?.cells[ch];
  if (cell) { asked({}, [ch, scene]); launchClip(ch, cell); }
}
/** A whole scene started (`ch`: where the frame of the keys is then, its own button when it is left out). */
export function pressScene(scene: number, ch = -1): void {
  const s = trk().song.scenes[scene];
  if (!s) return;
  useLive.setState({ at: { scene, ch } });
  asked({ next: scene }, ...s.cells.map((c, ch): [number, number] => [ch, c ? scene : pads().row[ch] >= 0 ? -2 : -1]));
  launchScene(scene);
}
export function stopChannel(ch: number): void {
  if (pads().row[ch] < 0) { if (pads().wait[ch] !== -1) { asked({}, [ch, -1]); do_({ t: 'unqueue', ch }); } return; }
  asked({}, [ch, -2]); launchClip(ch, null);
}
/** every channel stopped where the next clip would start, and silent then (pressed again before that: at once) */
export function stopAll(): void {
  const p = pads(), now = useTrkNow.getState(), n = trkChannels(trk().song), all = Array.from({ length: n }, (_, ch) => ch);
  if (now.mode === 'stop') return;
  if (all.every(ch => !now.playing[ch] || p.wait[ch] === -2)) { stopSong(); return; }
  asked({}, ...all.map((ch): [number, number] => [ch, now.playing[ch] ? -2 : -1]));
  do_(...all.map(ch => ({ t: 'launch', ch, cell: null }) as const), { t: 'ends' });
}
const playing = (): boolean => somePlays(pads(), useTrkNow.getState());
const playHere = (): void => pressScene(Math.min(live().at.scene, trk().song.scenes.length - 1), live().at.ch);
/** the large button of the live view: the scene the keys are on is started, or all is still at once */
export function playStop(): void { if (playing()) stopSong(); else playHere(); }
/** Space, live: with nothing playing the scene the keys are on is started; else all is to stop as with Stop all, at the
 *  next bar, and at once when it is pressed again. A thumb that comes on it by mistake silences nothing. */
export function playOrEnd(): void { if (playing()) stopAll(); else playHere(); }
/** the pad the keys are on moved */
export function movePad(scenes: number, chs: number): void {
  const song = trk().song, { at } = live();
  useLive.setState({ at: { scene: Math.max(0, Math.min(song.scenes.length - 1, at.scene + scenes)), ch: Math.max(-1, Math.min(trkChannels(song) - 1, at.ch + chs)) } });
}
export function pressAt(scene = false): void { const { at } = live(); if (scene || at.ch < 0) pressScene(at.scene, at.ch); else pressPad(at.ch, at.scene); }
/** the sound opened beforehand, so that the first pad is heard as soon as the others */
export const getReady = (): void => { void trkOpen(trk().song); };

// ---- the filter -----------------------------------------------------------------------------------------------------
const CUT = 0x7ff;
export const voicesFiltered = (): number => { const all = (1 << trkVoices(trk().song)) - 1; return live().voices & all || all; };
export const cutoffAt = (x: number): number => Math.round(Math.max(0, Math.min(1, x)) * CUT);
export const resonanceAt = (y: number): number => Math.round(Math.max(0, Math.min(1, y)) * 15);
const sweep = (): TrkSweep => { const l = live(); return { cutoff: cutoffAt(l.x), resonance: resonanceAt(l.y), mode: l.mode, voices: voicesFiltered() }; };
/** the filter as the hand has it (null: the song has its own) */
export const sweepIs = (): TrkSweep | null => (live().sweeping ? sweep() : null);
function sweepNow(): void { do_({ t: 'sweep', sweep: sweep() }); }
/** the filter taken by hand (`y` left out: the resonance as it was) */
export function sweepTo(x: number, y = live().y): void { useLive.setState({ x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), sweeping: true }); sweepNow(); }
/** let go: the song has its own filter again, unless it is to stay (`now`: also then) */
export function sweepOff(now = false): void {
  if (!live().sweeping || (live().stays && !now)) return;
  useLive.setState({ sweeping: false }); do_({ t: 'sweep', sweep: null });
}
export function setStays(on: boolean): void { useLive.setState({ stays: on }); if (!on) sweepOff(true); }
export function setSweep(p: Partial<Pick<LiveState, 'mode' | 'voices'>>): void { useLive.setState(p); if (live().sweeping) sweepNow(); }

// ---- rows held, transposing, the tempo ------------------------------------------------------------------------------
export function holdRows(rows: number): void {
  if (live().hold === rows) return;
  useLive.setState({ hold: rows });
  if (rows ? useTrkNow.getState().mode !== 'stop' : true) do_({ t: 'hold', rows });
}
export function transposeTo(by: number): void {
  const to = Math.max(-12, Math.min(12, by));
  if (to === trk().transpose) return;
  useTracker.setState({ transpose: to }); trkTell({ t: 'transpose', by: to });
}
/** the frames of an even and an odd row as they are now: those that play, or the song's */
export const speedsNow = (song: TrkSong, now = useTrkNow.getState()): readonly [number, number] => (now.mode === 'stop' ? song.speed : now.speeds);
function setSpeeds(s: [number, number], gap?: number): void {
  // (the song has it too, so that it is there the next time it is started; what plays may have had another from a command)
  edit('Tempo', x => (x.speed[0] === s[0] && x.speed[1] === s[1] ? x : { ...x, speed: s }), 'tempo', gap);
  trkTell({ t: 'speed', even: s[0], odd: s[1] });
}
export const faster = (by: 1 | -1): void => setSpeeds(speedStep(speedsNow(trk().song), by));
let taps: number[] = [];
/** a beat of the tempo; the beats a minute that were beaten (0: one more is needed) */
export function tap(at = performance.now()): number {
  const r = tapped(taps, at);
  taps = r.times;
  // (however slowly it is beaten it is one change, until no more beats come)
  if (r.bpm) setSpeeds(speedFor(trk().song, r.bpm), 2000);
  return r.bpm;
}

// ---- hush, and the set recorded -------------------------------------------------------------------------------------
let hush: () => void = () => undefined;
/** how the notes held by hand are let go, and all that is turned (lib/tracker-keys.ts) */
export const onHush = (f: () => void): void => { hush = f; };
/** Everything still, at once, and nothing left as the hand had it: the notes held, the filter, the loop, the pitch, and
 *  what the wheels and knobs have turned. */
export function panic(): void { hush(); holdRows(0); sweepOff(true); transposeTo(0); stopSong(); editDone(); }
export function toggleMute(ch: number): void { if (ch < trkChannels(trk().song)) setMuted(trk().muted ^ (1 << ch)); }

/** The set is recorded from here, or is over (what becomes of it then: lib/tracker-set.ts). */
export function recordSet(on = useTrkNow.getState().taken < 0): void { do_({ t: 'take', on }); }
