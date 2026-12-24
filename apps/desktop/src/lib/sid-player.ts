/* Mimir's own SID player (spec 8.6): a music block or a .sid of the library played in Mimir itself, with neither
 * VICE nor DeepSID. The tune's C64 (core's TunePlayer: the driver VICE is given, in Sindri's C64, heard through
 * Mimir's SID) runs in a worker of its own (workers/sid-player.worker.ts), and its samples go straight from there to
 * the sound output's thread (workers/sid-out.worklet.js), which asks for them as it plays them. So the tune plays on
 * evenly while the window is busy drawing, analysing or hidden. This file is the part in the window: it starts the
 * two, hands a tune over, and keeps what the player's window shows (components/SidPlayerWindow.tsx). */
import { create } from 'zustand';
import type { LibraryItem, LibraryPlaylist, Roms, TunePlayTime } from '@mimir/core';
import { AUTO_OFF, autoNext, nextDue, playlistTunes, quietNow, sidModelPick, STOPPED_MS, stepOf, tuneModels, tuneSong, type PlayerList, type PlayerTune, type SidModelPick } from './player-tune';
export { AUTO_NEXT, autoNextName, playlistTunes, tuneOfLibrary, type PlayerList, type PlayerTune, type SidModelPick } from './player-tune';
import { store } from './util';
import type { SidWorkerIn, SidWorkerOut } from '../workers/sid-player.worker';

/** what the worker said of the tune as it loaded it */
export interface PlayerLoaded { port: number; driver: { start: number; end: number }; warnings: string[]; roms: string; standIn: boolean; frames: boolean; sids: number }
/** how the tune stands now */
/** (`regs`: $19 registers a SID, one after the other; `env`: three envelopes a SID; `peak`: how loud what goes to the
 *  sound output is, 0-1) */
export interface PlayerNow { seconds: number; regs: Uint8Array; env: number[]; time: TunePlayTime | null; end: string | null; volumeHz: number; peak: number }

export interface SidPlayerState {
  open: boolean;
  tune: PlayerTune | null;
  /** the tunes the tune that plays is one of (the arrows: the next, the one before); null: it was played by itself */
  list: PlayerList | null;
  song: number;
  /** 'starting': the output and the worker are on their way; 'failed': it could not start (`problem`) */
  status: 'idle' | 'starting' | 'playing' | 'paused' | 'failed';
  /** paused by a run of Mimir's C64 that has its own sound, not by the user */
  byRun: boolean;
  problem: string | null;
  loaded: PlayerLoaded | null;
  now: PlayerNow | null;
  /** the voices not heard, a bit each (three a SID) */
  muted: number;
  /** kept by the app: how loud (0-100), which SID, where the window is (null: where it comes by itself), and whether
   *  it is minimised: a strip with the tune's name, its time and Pause */
  volume: number; model: SidModelPick; x: number | null; y: number | null; small: boolean;
  /** where the strip is: a place of its own, so that minimising the window and showing it whole again put each back
   *  where it was left (null: where the whole window is) */
  sx: number | null; sy: number | null;
  /** when the next tune of the list is played by itself (AUTO_NEXT of lib/player-tune.ts: never, when the tune is
   *  silent, or after so many seconds too) */
  auto: number;
  /** The sound of Mimir's C64 (a run in the Assembler's or the re-assembler's debugger) is muted while a tune plays
   *  here: the tune is the one heard. Off, a run that is heard pauses the tune, which goes on when the run stops. */
  quietRuns: boolean;
  set: (p: Partial<SidPlayerState>) => void;
}

const PREFS = 'kr.sidPlayer';
interface Prefs { volume: number; model: SidModelPick; x: number | null; y: number | null; small: boolean; sx: number | null; sy: number | null; auto: number; quietRuns: boolean }
const readPrefs = (): Prefs => {
  const v = store.get<Partial<Prefs> | null>(PREFS, null) ?? {};
  const place = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null);
  return { volume: typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.max(0, Math.min(100, Math.round(v.volume))) : 70, model: sidModelPick(v.model), x: place(v.x), y: place(v.y), small: v.small === true, auto: autoNext(v.auto), quietRuns: v.quietRuns === true, sx: place(v.sx), sy: place(v.sy) };
};

export const useSidPlayer = create<SidPlayerState>(set => ({
  open: false, tune: null, list: null, song: 0, status: 'idle', byRun: false, problem: null, loaded: null, now: null, muted: 0,
  ...readPrefs(),
  set: p => set(p),
}));
const get = useSidPlayer.getState;
const put = (p: Partial<SidPlayerState>) => useSidPlayer.setState(p);
const keep = () => { const s = get(); store.set(PREFS, { volume: s.volume, model: s.model, x: s.x, y: s.y, small: s.small, sx: s.sx, sy: s.sy, auto: s.auto, quietRuns: s.quietRuns } satisfies Prefs); };

/** the last of the sound, for the window's picture of it (not React's: it changes twenty times a second) */
export const sidScope: { samples: Float32Array | null } = { samples: null };

// ---- the sound output and the worker --------------------------------------------------------------------------------
let ctx: AudioContext | null = null, node: AudioWorkletNode | null = null, gain: GainNode | null = null, meter: AnalyserNode | null = null;
const metered = new Float32Array(1024);
let worker: Worker | null = null;
/** the worker's end of the port between it and the output, until it has been handed over */
let feed: MessagePort | null = null;
let starting: Promise<string | null> | null = null;
let roms: Promise<Roms | null> | null = null;
/** each tune or song started has a number of its own: what is told of an earlier one is let go */
let gen = 0;
let shownAt = 0;
/** the tune's time when it went silent (null: it sounds), and the tune (its `gen`) whose stop the next one waits for */
let quietFrom: number | null = null, stoppedGen = 0;

/** The tune stopped or could not be played: the next one of its list in a moment, when the player goes on by itself. */
function afterStop(): void {
  const g = gen;
  if (stoppedGen === g || get().auto === AUTO_OFF || !stepOf(get().list, 1)) return;
  stoppedGen = g;
  setTimeout(() => { if (gen === g && get().auto !== AUTO_OFF && get().status !== 'paused') sidStep(1); }, STOPPED_MS);
}

/** how loud what goes to the sound output is now, 0-1: its loudest sample of the last moments */
export function sidLevel(): number {
  if (!meter || get().status !== 'playing') return 0;
  meter.getFloatTimeDomainData(metered);
  let peak = 0;
  for (let i = 0; i < metered.length; i += 2) { const v = Math.abs(metered[i]); if (v > peak) peak = v; }
  return Math.min(1, peak);
}

const loudness = (volume: number) => { const v = Math.max(0, Math.min(100, volume)) / 100; return v * v; };

/** The output and the worker started, once; why they could not be, else null. */
function start(): Promise<string | null> {
  return starting ??= (async () => {
    try {
      const c = new AudioContext({ latencyHint: 'playback' });
      await c.audioWorklet.addModule(new URL('../workers/sid-out.worklet.js', import.meta.url));
      const n = new AudioWorkletNode(c, 'mimir-sid-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      const g = c.createGain();
      g.gain.value = loudness(get().volume);
      // (what goes to the sound output is what the window's level shows)
      const a = c.createAnalyser();
      a.fftSize = metered.length;
      n.connect(g); g.connect(a); a.connect(c.destination);
      const ch = new MessageChannel();
      n.port.postMessage({ feed: ch.port1 }, [ch.port1]);
      feed = ch.port2;
      const w = new Worker(new URL('../workers/sid-player.worker.ts', import.meta.url), { type: 'module', name: 'mimir-sid-player' });
      w.onmessage = (e: MessageEvent<SidWorkerOut>) => told(e.data);
      w.onerror = e => { if (get().status !== 'idle') failed(`the player's worker stopped: ${e.message || 'an error in it'}`); };
      ctx = c; node = n; gain = g; meter = a; worker = w;
      return null;
    } catch (e) {
      starting = null;
      return `the sound output could not be opened: ${e instanceof Error ? e.message : String(e)}`;
    }
  })();
}

const send = (m: SidWorkerIn, transfer: Transferable[] = []) => worker?.postMessage(m, transfer);
function failed(problem: string): void {
  node?.port.postMessage({ paused: true });
  put({ status: 'failed', problem });
  afterStop();
}

function told(d: SidWorkerOut): void {
  if (d.gen !== gen) return;
  if (d.t === 'loaded') {
    if (d.problem != null) { failed(d.problem); return; }
    put({ status: get().status === 'paused' ? 'paused' : 'playing',
      loaded: { port: d.port ?? 0x37, driver: d.driver ?? { start: 0, end: 0 }, warnings: d.warnings ?? [], roms: d.roms ?? '', standIn: !!d.standIn, frames: d.frames !== false, sids: d.sids ?? 1 } });
    return;
  }
  sidScope.samples = d.scope;
  // the next tune of the list by itself: the tune has played its time, has been silent a while, or stopped
  const s = get();
  if (s.list && s.auto !== AUTO_OFF && s.status === 'playing') {
    if (d.end != null) afterStop();
    else {
      quietFrom = quietNow(d) ? quietFrom ?? d.seconds : null;
      if (nextDue(s.auto, d.seconds, quietFrom == null ? 0 : d.seconds - quietFrom) && stepOf(s.list, 1)) { sidStep(1); return; }
    }
  }
  // (the window's texts ten times a second, and at once when the tune stops)
  const t = performance.now(), was = get().now;
  if (t - shownAt < 95 && d.end === (was?.end ?? null)) return;
  shownAt = t;
  put({ now: { seconds: d.seconds, regs: d.regs, env: d.env, time: d.time, end: d.end, volumeHz: d.volumeHz, peak: sidLevel() } });
}

/** the C64's ROMs (VICE's, where Settings → Toolchain has it): asked for once; null: none, the player's stand-ins */
export const c64Roms = (): Promise<Roms | null> => roms ??= (window.kr?.c64Roms() ?? Promise.resolve(null)).catch(() => null);

/**
 * A tune played from its start, with `song` (0: the first; not given: the one it starts with). The player's window
 * opens; what cannot be played is said there.
 */
export function sidPlay(t: PlayerTune, song: number = t.tune.song ?? 0): Promise<void> {
  // (another song of the tune that plays, or the same from its start: the tunes it is one of stay)
  return begin(t, song, get().tune === t ? get().list : null);
}

async function begin(t: PlayerTune, song: number, list: PlayerList | null): Promise<void> {
  const g = ++gen;
  sidScope.samples = null;
  quietFrom = null;
  // (another tune is heard whole: the voices muted were the last tune's; another song of the same tune keeps them)
  put({ open: true, tune: t, list, song, status: 'starting', byRun: false, problem: null, loaded: null, now: null, ...(get().tune === t ? {} : { muted: 0 }) });
  if (t.problem) { send({ t: 'stop' }); failed(t.problem); return; }
  const [problem, r] = await Promise.all([start(), c64Roms()]);
  if (g !== gen) return;
  if (problem || !ctx || !node) { put({ status: 'failed', problem: problem ?? 'the sound output is not there' }); return; }
  if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
  if (g !== gen) return;
  const s = get();
  node.port.postMessage({ gen: g, paused: false });
  const port = feed; feed = null;
  send({ t: 'load', gen: g, tune: tuneSong(t, song), roms: r, rate: ctx.sampleRate, models: tuneModels(t, s.model), muted: s.muted, ...(port ? { feed: port } : {}) }, port ? [port] : []);
}

/** the tune held still, or let go on */
export function sidPause(on: boolean, byRun = false): void {
  const s = get();
  // (one that a run holds stays paused after the run too)
  if (on && !byRun && s.status === 'paused' && s.byRun) { clearTimeout(backTimer); put({ byRun: false }); return; }
  if (on ? s.status !== 'playing' && s.status !== 'starting' : s.status !== 'paused') return;
  node?.port.postMessage({ paused: on });
  if (!on && ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  put({ status: on ? 'paused' : 'playing', byRun: on && byRun });
}

/** so long after the run it gave way to stopped the tune goes on: a run that starts again at once (a breakpoint
 *  passed, Continue) leaves it paused */
export const RUN_OVER_MS = 500;
let backTimer = 0;

/** SidTracker plays: a run of Mimir's C64 is silent meanwhile, as a song or a set that goes on is not to stop for one */
let trackerPlays = false;
export function sidHush(on: boolean): void {
  trackerPlays = on;
  // (a tune a run held is not to go on over the tracker as that run ends: it stays paused)
  if (on) { clearTimeout(backTimer); if (get().byRun) put({ byRun: false }); }
}

/** whether a run of Mimir's C64 is to be silent now, and for what: SidTracker plays, or its sound is muted here and a
 *  tune plays */
export const sidOverRun = (): 'tracker' | 'player' | null => { const s = get(); return trackerPlays ? 'tracker' : s.quietRuns && (s.status === 'playing' || s.status === 'starting') ? 'player' : null; };

/** a run of Mimir's C64 is heard from now on: the tune gives way (the window says so; Play lets it go on over the run) */
export function sidGiveWay(): void {
  clearTimeout(backTimer);
  if (get().status === 'playing') sidPause(true, true);
}

/** the run the tune gave way to is not heard any more (it stopped, or its sound was turned off): the tune goes on in
 *  a moment, when it is still the run that holds it (not after a Pause by hand) */
export function sidRunOver(): void {
  clearTimeout(backTimer);
  if (!get().byRun) return;
  backTimer = window.setTimeout(() => { const s = get(); if (s.byRun && s.status === 'paused') sidPause(false); }, RUN_OVER_MS);
}

/** the sound of Mimir's C64 muted while a tune plays here, or heard again (the tune then gives way to a run). A tune
 *  a run holds goes on at once when the runs are muted. */
export function sidQuietRuns(on: boolean): void {
  put({ quietRuns: on });
  keep();
  if (on && get().byRun && get().status === 'paused') { clearTimeout(backTimer); sidPause(false); }
}

/** the song it has started again, or another song */
export function sidSong(song: number): void {
  const s = get();
  if (!s.tune) return;
  const max = (s.tune.songs ?? 256) - 1;
  void sidPlay(s.tune, Math.max(0, Math.min(max, song)));
}

/**
 * Tunes played one after the other as the user asks (the player's arrows): `tunes` under `name` (a playlist's, or
 * "Library"), the one at `at` from its start. With none nothing is played.
 */
export function sidPlayList(name: string, tunes: readonly PlayerTune[], at = 0): Promise<void> {
  if (!tunes.length) return Promise.resolve();
  const i = Math.max(0, Math.min(tunes.length - 1, at));
  return begin(tunes[i], tunes[i].tune.song ?? 0, { name, tunes: tunes.slice(), at: i });
}

/** the next tune of the list that plays (`by` 1) or the one before (-1); at its ends nothing */
export function sidStep(by: number): void {
  const l = stepOf(get().list, by);
  if (l) void begin(l.tunes[l.at], l.tunes[l.at].tune.song ?? 0, l);
}

/** a playlist played in Mimir's own SID player from the tune at `from`; false: none of its tunes can be played */
export function playPlaylist(list: LibraryPlaylist, items: readonly LibraryItem[], from = 0): boolean {
  const { tunes, at } = playlistTunes(list, items, from);
  if (!tunes.length) return false;
  void sidPlayList(list.name, tunes, at);
  return true;
}

/** the window closed: the tune stops */
export function sidClose(): void {
  gen++;
  node?.port.postMessage({ gen, paused: true });
  send({ t: 'stop' });
  void ctx?.suspend().catch(() => undefined);
  sidScope.samples = null;
  put({ open: false, tune: null, list: null, status: 'idle', byRun: false, problem: null, loaded: null, now: null });
}

export function sidVolume(volume: number): void {
  const v = Math.max(0, Math.min(100, Math.round(volume)));
  if (gain) gain.gain.value = loudness(v);
  put({ volume: v }); keep();
}
export function sidSetModel(model: SidModelPick): void { put({ model }); keep(); send({ t: 'model', models: tuneModels(get().tune, model) }); }
/** the voices not heard, a bit each: 0-2 the first SID's, 3-5 the second's, 6-8 the third's */
export function sidMute(muted: number): void { put({ muted: muted & 0x1ff }); send({ t: 'mute', muted: muted & 0x1ff }); }
/** the window moved: the strip's place when it is minimised, else the whole window's */
export function sidMoved(x: number, y: number): void { put(get().small ? { sx: x, sy: y } : { x, y }); keep(); }
/** when the next tune of the list is played by itself (one of AUTO_NEXT) */
export function sidAuto(auto: number): void { put({ auto: autoNext(auto) }); quietFrom = null; keep(); }
/** the window minimised (a strip: the tune plays on), or whole again */
export function sidSmall(small: boolean): void { put({ small }); keep(); }

/** a time as the player shows it: 0:07, 12:34 */
export const playerTime = (seconds: number): string => { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const WAVES = ['tri', 'saw', 'pulse', 'noise'];
/** a voice as its seven registers have it, in words */
export interface VoiceShown { hz: number; note: string; wave: string; gate: boolean; sync: boolean; ring: boolean; test: boolean; pulse: number | null; ad: number; sr: number }
/** (`ntsc`: heard at an NTSC C64's clock) */
export function voiceShown(regs: Uint8Array, voice: number, ntsc = false): VoiceShown {
  const k = voice * 7, f = regs[k] | (regs[k + 1] << 8), c = regs[k + 4];
  const hz = f * (ntsc ? 1_022_727 : 985_248) / 16_777_216, n = Math.round(12 * Math.log2(hz / 440) + 57);
  return { hz, note: f && n >= 0 && n < 120 ? `${NOTES[n % 12]}${Math.floor(n / 12)}` : '---', wave: WAVES.filter((_w, i) => c & (0x10 << i)).join('+') || 'none',
    gate: (c & 1) !== 0, sync: (c & 2) !== 0, ring: (c & 4) !== 0, test: (c & 8) !== 0, pulse: c & 0x40 ? ((regs[k + 2] | (regs[k + 3] << 8)) & 0xfff) / 4095 : null, ad: regs[k + 5], sr: regs[k + 6] };
}
/** the filter and the volume as $d415-$d418 have them */
export function filterShown(regs: Uint8Array): { cutoff: number; resonance: number; voices: number[]; modes: string[]; volume: number; voice3Off: boolean } {
  const m = regs[0x18];
  return { cutoff: (regs[0x15] & 7) | (regs[0x16] << 3), resonance: regs[0x17] >> 4, voices: [0, 1, 2].filter(i => regs[0x17] & (1 << i)).map(i => i + 1),
    modes: [m & 0x10 ? 'low-pass' : '', m & 0x20 ? 'band-pass' : '', m & 0x40 ? 'high-pass' : ''].filter(Boolean), volume: m & 15, voice3Off: (m & 0x80) !== 0 };
}
