/* The worker of Mimir's own SID player (spec 8.6, lib/sid-player.ts): the tune's C64 (core's TunePlayer) off the UI
 * thread. The sound output's worklet (sid-out.worklet.js) asks it for samples over a port of their own, and the C64
 * runs as far as that takes: the sound output's clock paces it. The window is told how the tune stands some twenty
 * times a second: its time, the SID's registers, the voices' envelopes, the time play took, the last of the sound. A
 * tune for two or three SIDs is played in stereo. */
import { TunePlayer, type Roms, type SidModel, type SidPlayerOptions, type TunePlayTime } from '@mimir/core';

/** the sound sent with each state, for the window's picture of it (samples) */
const SCOPE = 1024;
/** the least time between two states told (ms) */
const TELL_MS = 45;

export type SidWorkerIn =
  | { t: 'load'; gen: number; tune: SidPlayerOptions; roms: Roms | null; rate: number; models: SidModel[]; muted: number; feed?: MessagePort }
  | { t: 'model'; models: SidModel[] }
  | { t: 'mute'; muted: number }
  | { t: 'stop' };

export interface SidWorkerLoaded {
  t: 'loaded'; gen: number;
  /** why it cannot play (the driver could not be made); else what plays */
  problem?: string;
  port?: number; driver?: { start: number; end: number }; warnings?: string[]; roms?: string; standIn?: boolean;
  /** play is called each frame (false: a sample player whose init starts what plays) */
  frames?: boolean;
  /** how many SIDs it plays on */
  sids?: number;
}
export interface SidWorkerState {
  t: 'state'; gen: number;
  /** `regs`: each SID's $00-$18 one after the other; `env`: each voice's envelope, three a SID */
  seconds: number; regs: Uint8Array; env: number[];
  time: TunePlayTime | null; end: string | null;
  /** writes to the volume register a second, of late: samples played through it */
  volumeHz: number;
  /** the last of the sound (-1 to 1) */
  scope: Float32Array;
}
export type SidWorkerOut = SidWorkerLoaded | SidWorkerState;

let player: TunePlayer | null = null;
let gen = -1, rate = 48_000;
let feed: MessagePort | null = null;
const recent = new Float32Array(SCOPE);
let told = 0, volAt = 0, volWas = 0, volumeHz = 0;

const post = (m: SidWorkerOut, transfer: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

/** the sound just made, kept for the window's picture of it (of two sides what is between them) */
function heard(left: Float32Array, right: Float32Array): void {
  const n = left.length, k = Math.min(n, SCOPE);
  if (k < SCOPE) recent.copyWithin(0, k);
  for (let i = 0, a = n - k, b = SCOPE - k; i < k; i++) recent[b + i] = left === right ? left[a + i] : (left[a + i] + right[a + i]) / 2;
}

function tell(force = false): void {
  const p = player;
  if (!p) return;
  const now = performance.now();
  if (!force && now - told < TELL_MS) return;
  told = now;
  // (the volume register's writes a second, over the last half second or more of the tune)
  const s = p.seconds;
  if (s - volAt >= 0.5) { volumeHz = Math.round((p.volumeWrites - volWas) / (s - volAt)); volAt = s; volWas = p.volumeWrites; }
  const t = p.playTime, regs = new Uint8Array(p.sids * p.regs.length);
  for (let i = 0; i < p.sids; i++) regs.set(p.regsOf(i), i * p.regs.length);
  post({ t: 'state', gen, seconds: s, regs, env: Array.from({ length: p.sids * 3 }, (_, i) => p.level(i)), time: t ? { ...t } : null, end: p.end, volumeHz, scope: recent.slice() });
}

function need(n: number, g: number): void {
  const p = player;
  if (!feed) return;
  // (asked for a tune that is not the one here, one still on its way: answered with nothing, so that it asks again)
  if (!p || g !== gen) { feed.postMessage({ gen: g, asked: n, samples: new Float32Array(0) }); return; }
  const { left, right } = p.runStereo(Math.ceil(Math.min(n, rate) * p.clock / rate));
  // (kept before it is handed over: the samples go with the message)
  heard(left, right);
  if (left === right) feed.postMessage({ gen: g, asked: n, samples: left }, [left.buffer]);
  else feed.postMessage({ gen: g, asked: n, samples: left, right }, [left.buffer, right.buffer]);
  tell();
}

self.onmessage = (e: MessageEvent<SidWorkerIn>) => {
  const d = e.data;
  if (d.t === 'load') {
    if (d.feed) { feed = d.feed; feed.onmessage = (x: MessageEvent<{ need: number; gen: number }>) => need(x.data.need, x.data.gen); }
    gen = d.gen; rate = d.rate; player = null;
    recent.fill(0); told = 0; volAt = 0; volWas = 0; volumeHz = 0;
    try {
      const p = new TunePlayer(d.tune, { rate: d.rate, models: d.models, roms: d.roms });
      p.muted = d.muted;
      player = p;
      post({ t: 'loaded', gen, port: p.port, driver: p.player.driver, warnings: p.player.warnings, roms: p.roms, standIn: p.standIn, frames: p.playTime != null, sids: p.sids });
      tell(true);
    } catch (err) {
      post({ t: 'loaded', gen, problem: err instanceof Error ? err.message : String(err) });
    }
  } else if (d.t === 'model') { if (player) player.models = d.models; }
  else if (d.t === 'mute') { if (player) player.muted = d.muted; }
  else if (d.t === 'stop') { player = null; gen = -1; }
};
