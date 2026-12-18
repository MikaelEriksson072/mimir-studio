/* Mimir's own SID player (spec 8.6): a music block or a .sid of the library played in Mimir itself, with neither
 * VICE nor DeepSID. The tune's C64 (core's TunePlayer: the driver VICE is given, in Sindri's C64, heard through
 * Mimir's SID) runs in a worker of its own (workers/sid-player.worker.ts), and its samples go straight from there to
 * the sound output's thread (workers/sid-out.worklet.js), which asks for them as it plays them. So the tune plays on
 * evenly while the window is busy drawing, analysing or hidden. This file is the part in the window: it starts the
 * two, hands a tune over, and keeps what the player's window shows (components/SidPlayerWindow.tsx). */
import { create } from 'zustand';
import { sidModel, type Roms, type SidModel, type SidPlayerOptions, type TunePlayTime } from '@mimir/core';
import { store } from './util';
import type { SidWorkerIn, SidWorkerOut } from '../workers/sid-player.worker';

/** a tune handed to the player */
export interface PlayerTune {
  name: string;
  /** where it is from, in a few words: `$1000-$1fff of demo.prg`, `the library (Commando.sid)` */
  from: string;
  /** how it plays when that is not init with the song and play each frame, in words; null: it is */
  how: string | null;
  /** the bytes, init and play, as the player's driver takes them */
  tune: SidPlayerOptions;
  /** how many songs it has; null: not known (any of 0-255 can be asked for) */
  songs: number | null;
  /** more to say of it: what its .sid's texts are */
  author?: string; released?: string;
}

/** what the worker said of the tune as it loaded it */
export interface PlayerLoaded { port: number; driver: { start: number; end: number }; warnings: string[]; roms: string; standIn: boolean; frames: boolean }
/** how the tune stands now */
/** (`peak`: how loud what goes to the sound output is, 0-1) */
export interface PlayerNow { seconds: number; regs: Uint8Array; env: [number, number, number]; time: TunePlayTime | null; end: string | null; volumeHz: number; peak: number }

export interface SidPlayerState {
  open: boolean;
  tune: PlayerTune | null;
  song: number;
  /** 'starting': the output and the worker are on their way; 'failed': it could not start (`problem`) */
  status: 'idle' | 'starting' | 'playing' | 'paused' | 'failed';
  /** paused by a run of Mimir's C64 that has its own sound, not by the user */
  byRun: boolean;
  problem: string | null;
  loaded: PlayerLoaded | null;
  now: PlayerNow | null;
  /** the voices not heard, a bit each */
  muted: number;
  /** kept by the app: how loud (0-100), which SID, where the window is (null: where it comes by itself), and whether
   *  it is minimised: a strip with the tune's name, its time and Pause */
  volume: number; model: SidModel; x: number | null; y: number | null; small: boolean;
  set: (p: Partial<SidPlayerState>) => void;
}

const PREFS = 'kr.sidPlayer';
interface Prefs { volume: number; model: SidModel; x: number | null; y: number | null; small: boolean }
const readPrefs = (): Prefs => {
  const v = store.get<Partial<Prefs> | null>(PREFS, null) ?? {};
  const place = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null);
  return { volume: typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.max(0, Math.min(100, Math.round(v.volume))) : 70, model: sidModel(v.model), x: place(v.x), y: place(v.y), small: v.small === true };
};

export const useSidPlayer = create<SidPlayerState>(set => ({
  open: false, tune: null, song: 0, status: 'idle', byRun: false, problem: null, loaded: null, now: null, muted: 0,
  ...readPrefs(),
  set: p => set(p),
}));
const get = useSidPlayer.getState;
const put = (p: Partial<SidPlayerState>) => useSidPlayer.setState(p);
const keep = () => { const s = get(); store.set(PREFS, { volume: s.volume, model: s.model, x: s.x, y: s.y, small: s.small } satisfies Prefs); };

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
      const n = new AudioWorkletNode(c, 'mimir-sid-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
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
}

function told(d: SidWorkerOut): void {
  if (d.gen !== gen) return;
  if (d.t === 'loaded') {
    if (d.problem != null) { failed(d.problem); return; }
    put({ status: get().status === 'paused' ? 'paused' : 'playing',
      loaded: { port: d.port ?? 0x37, driver: d.driver ?? { start: 0, end: 0 }, warnings: d.warnings ?? [], roms: d.roms ?? '', standIn: !!d.standIn, frames: d.frames !== false } });
    return;
  }
  sidScope.samples = d.scope;
  // (the window's texts ten times a second, and at once when the tune stops)
  const t = performance.now(), was = get().now;
  if (t - shownAt < 95 && d.end === (was?.end ?? null)) return;
  shownAt = t;
  put({ now: { seconds: d.seconds, regs: d.regs, env: d.env, time: d.time, end: d.end, volumeHz: d.volumeHz, peak: sidLevel() } });
}

/** the C64's ROMs (VICE's, where Settings → Toolchain has it): asked for once; null: none, the player's stand-ins */
const c64Roms = (): Promise<Roms | null> => roms ??= (window.kr?.c64Roms() ?? Promise.resolve(null)).catch(() => null);

/**
 * A tune played from its start, with `song` (0: the first; not given: the one it starts with). The player's window
 * opens; what cannot be played is said there.
 */
export async function sidPlay(t: PlayerTune, song: number = t.tune.song ?? 0): Promise<void> {
  const g = ++gen;
  sidScope.samples = null;
  // (another tune is heard whole: the voices muted were the last tune's; another song of the same tune keeps them)
  put({ open: true, tune: t, song, status: 'starting', byRun: false, problem: null, loaded: null, now: null, ...(get().tune === t ? {} : { muted: 0 }) });
  const [problem, r] = await Promise.all([start(), c64Roms()]);
  if (g !== gen) return;
  if (problem || !ctx || !node) { put({ status: 'failed', problem: problem ?? 'the sound output is not there' }); return; }
  if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
  if (g !== gen) return;
  const s = get();
  node.port.postMessage({ gen: g, paused: false });
  const port = feed; feed = null;
  send({ t: 'load', gen: g, tune: { ...t.tune, song }, roms: r, rate: ctx.sampleRate, model: s.model, muted: s.muted, ...(port ? { feed: port } : {}) }, port ? [port] : []);
}

/** the tune held still, or let go on */
export function sidPause(on: boolean, byRun = false): void {
  const s = get();
  if (on ? s.status !== 'playing' && s.status !== 'starting' : s.status !== 'paused') return;
  node?.port.postMessage({ paused: on });
  if (!on && ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  put({ status: on ? 'paused' : 'playing', byRun: on && byRun });
}

/** a run of Mimir's C64 that has its own sound starts: the tune gives way (the window says so, Play lets it go on) */
export function sidGiveWay(): void { if (get().status === 'playing') sidPause(true, true); }

/** the song it has started again, or another song */
export function sidSong(song: number): void {
  const s = get();
  if (!s.tune) return;
  const max = (s.tune.songs ?? 256) - 1;
  void sidPlay(s.tune, Math.max(0, Math.min(max, song)));
}

/** the window closed: the tune stops */
export function sidClose(): void {
  gen++;
  node?.port.postMessage({ gen, paused: true });
  send({ t: 'stop' });
  void ctx?.suspend().catch(() => undefined);
  sidScope.samples = null;
  put({ open: false, tune: null, status: 'idle', byRun: false, problem: null, loaded: null, now: null });
}

export function sidVolume(volume: number): void {
  const v = Math.max(0, Math.min(100, Math.round(volume)));
  if (gain) gain.gain.value = loudness(v);
  put({ volume: v }); keep();
}
export function sidSetModel(model: SidModel): void { put({ model }); keep(); send({ t: 'model', model }); }
export function sidMute(muted: number): void { put({ muted: muted & 7 }); send({ t: 'mute', muted: muted & 7 }); }
export function sidMoved(x: number, y: number): void { put({ x, y }); keep(); }
/** the window minimised (a strip: the tune plays on), or whole again */
export function sidSmall(small: boolean): void { put({ small }); keep(); }

/** a time as the player shows it: 0:07, 12:34 */
export const playerTime = (seconds: number): string => { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const WAVES = ['tri', 'saw', 'pulse', 'noise'];
/** a voice as its seven registers have it, in words */
export interface VoiceShown { hz: number; note: string; wave: string; gate: boolean; sync: boolean; ring: boolean; test: boolean; pulse: number | null; ad: number; sr: number }
export function voiceShown(regs: Uint8Array, voice: number): VoiceShown {
  const k = voice * 7, f = regs[k] | (regs[k + 1] << 8), c = regs[k + 4];
  const hz = f * 985_248 / 16_777_216, n = Math.round(12 * Math.log2(hz / 440) + 57);
  return { hz, note: f && n >= 0 && n < 120 ? `${NOTES[n % 12]}${Math.floor(n / 12)}` : '---', wave: WAVES.filter((_w, i) => c & (0x10 << i)).join('+') || 'none',
    gate: (c & 1) !== 0, sync: (c & 2) !== 0, ring: (c & 4) !== 0, test: (c & 8) !== 0, pulse: c & 0x40 ? ((regs[k + 2] | (regs[k + 3] << 8)) & 0xfff) / 4095 : null, ad: regs[k + 5], sr: regs[k + 6] };
}
/** the filter and the volume as $d415-$d418 have them */
export function filterShown(regs: Uint8Array): { cutoff: number; resonance: number; voices: number[]; modes: string[]; volume: number; voice3Off: boolean } {
  const m = regs[0x18];
  return { cutoff: (regs[0x15] & 7) | (regs[0x16] << 3), resonance: regs[0x17] >> 4, voices: [0, 1, 2].filter(i => regs[0x17] & (1 << i)).map(i => i + 1),
    modes: [m & 0x10 ? 'low-pass' : '', m & 0x20 ? 'band-pass' : '', m & 0x40 ? 'high-pass' : ''].filter(Boolean), volume: m & 15, voice3Off: (m & 0x80) !== 0 };
}
