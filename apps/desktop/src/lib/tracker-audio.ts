/* SidTracker's sound (spec 10.10): the output and the worker that plays the song (workers/tracker.worker.ts), started
 * when something is first to be heard. What the window does goes to the worker as it is done (trkDo); a song that was
 * edited as what changed in it. The sound kept waiting is short, as the tracker is played by hand: `latency` ms, which
 * a slow computer may need more of. */
import { newSet, patternNow, trkPatch, trkSetMoved, type TrkMoved, type TrkMoveKind, type TrkPatch, type TrkPlace, type TrkSet, type TrkSong } from '@mimir/core';
import type { SetHand, TrkDo, TrkNow, TrkWorkerIn, TrkWorkerOut } from '../workers/tracker.worker';
import { sidHush, sidPause, useSidPlayer } from './sid-player';
import { newSound, soundCut, soundPut, type SetSound } from './tracker-record';
import { withHand } from './tracker-take';
import { atWork } from './tracker-clips';

export type { TrkDo, TrkNow } from '../workers/tracker.worker';

export interface TrkSoundHooks {
  /** the output is there, and the worker has the song: how it is played is told now, before the first note */
  opened: () => void;
  now: (n: TrkNow) => void;
  played: (p: { ch: number; note: number; ins: number; place: TrkPlace }) => void;
  /** what the wheels and knobs did, to be written in the song */
  turned: (moves: readonly TrkMoved[]) => void;
  /** the hand is gone from one of the things it turned, and the song has it again; `was`: what it was turned to then */
  letGo: (kind: TrkMoveKind, was: string) => void;
  problem: (text: string) => void;
  /** the player is gone: nothing plays */
  gone: () => void;
}
let hooks: TrkSoundHooks | null = null;
export const trkHooks = (h: TrkSoundHooks): void => { hooks = h; };

let ctx: AudioContext | null = null, node: AudioWorkletNode | null = null, gain: GainNode | null = null, meter: AnalyserNode | null = null, worker: Worker | null = null;
let starting: Promise<boolean> | null = null;
let sent: TrkSong | null = null, volume = 70, latency = 40;
// ---- the set that is recorded ---------------------------------------------------------------------------------------
/** A set as it comes from the worker, its rows and its sound; `other`: another song was opened while it was recorded, so
 *  its rows are not of the one that is open. */
export interface SetTaken { set: TrkSet; sound: SetSound; by: SetHand; other: boolean }
interface Taking { set: TrkSet; sound: SetSound; other: boolean; /** the song before and after each change of its numbers the worker has not come to */ moves: [TrkSong, TrkSong][] }
/** those that are recorded or not all here yet, the first asked for first */
let taking: Taking[] = [];
let setHooks: { over: (t: SetTaken) => void; full: (seconds: number) => void } | null = null;
/** what is done with a set that is over (lib/tracker-set.ts), and when its sound is as long as can be kept */
export const trkSets = (h: { over: (t: SetTaken) => void; full: (seconds: number) => void }): void => { setHooks = h; };
/** whether a set is recorded, or is over and not all here yet: its last bar is played, its last notes die away */
export const trkTaking = (): boolean => taking.length > 0;
/** the set is all here: the notes of the hand in its rows, with the numbers of the song as it is now */
function setOver(by: SetHand): void {
  const t = taking.shift();
  if (!t) return;
  let set: TrkSet = t.set;
  for (const [was, now] of t.moves) set = trkSetMoved(set, was, now);
  setHooks?.over({ set: { ...set, rows: withHand(set.rows, set.hand), hand: [] }, sound: t.sound, by, other: t.other });
}
/** whether a list of the song has its things at other places than before */
const renumbers = (p: TrkPatch, was: TrkSong): boolean => (['instruments', 'samples', 'patterns'] as const).some(k => { const l = p.lists[k]; return !!l && (l.length !== was[k].length || l.some((x, i) => typeof x === 'number' && x !== i)); });

/** the song before and after each change of its patterns' numbers the worker has not come to: what it tells has the old ones */
let renumbered: [TrkSong, TrkSong][] = [];
/** the output is still while nothing sounds */
let asleep = false, silentAt = 0;
/** the times the sound ran dry since it began (the computer was behind) */
export const trkDry = { count: 0 };

const loud = (v: number) => (v / 100) ** 2;
const send = (m: TrkWorkerIn, t: Transferable[] = []) => worker?.postMessage(m, t);

/** The output and the worker with the song, once; false: there is no sound (said through the hooks). */
export function trkOpen(song: TrkSong): Promise<boolean> {
  return starting ??= (async () => {
    let c: AudioContext | null = null;
    try {
      c = new AudioContext({ latencyHint: 'interactive' });
      await c.audioWorklet.addModule(new URL('../workers/sid-out.worklet.js', import.meta.url));
      const n = new AudioWorkletNode(c, 'mimir-sid-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      n.port.onmessage = (e: MessageEvent<{ dry?: boolean }>) => { if (e.data.dry && !asleep) trkDry.count++; };
      const g = c.createGain(), a = c.createAnalyser();
      g.gain.value = loud(volume); a.fftSize = 2048;
      n.connect(g); g.connect(a); a.connect(c.destination);
      const ch = new MessageChannel();
      n.port.postMessage({ feed: ch.port1 }, [ch.port1]);
      const w = new Worker(new URL('../workers/tracker.worker.ts', import.meta.url), { type: 'module', name: 'mimir-sidtracker' });
      w.onmessage = (e: MessageEvent<TrkWorkerOut>) => told(e.data);
      // (an error as it plays is the worker's to mend: with this one there is no worker, and the next thing done makes another)
      w.onerror = e => { shut(); hooks?.problem(`SidTracker's player stopped: ${e.message || 'an error in it'}`); };
      ctx = c; node = n; gain = g; meter = a; worker = w;
      sent = song;
      send({ t: 'open', song, rate: c.sampleRate, feed: ch.port2 }, [ch.port2]);
      n.port.postMessage({ gen: 1, paused: false, target: latency / 1000 });
      hooks?.opened();
      // (not waited for: what is done meanwhile would come before what is done now)
      if (c.state !== 'running') void c.resume().catch(() => undefined);
      return true;
    } catch (e) {
      starting = null;
      void c?.close().catch(() => undefined);
      hooks?.problem(`The sound output could not be opened: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  })();
}

/** the output and the worker let go: the next thing done opens them again */
function shut(): void {
  worker?.terminate(); void ctx?.close().catch(() => undefined);
  ctx = null; node = null; gain = null; meter = null; worker = null; starting = null; sent = null; asleep = false; untaken = 0; renumbered = [];
  // (the set that was recorded is there as far as it had come)
  while (taking.length) setOver({ tempo: false });
  if (playing) { playing = false; sidHush(false); }
  hooks?.gone();
}

let playing = false;
/** songs opened that the worker has not taken yet: the places and the notes it tells of are those of the song before */
let untaken = 0;
function told(d: TrkWorkerOut): void {
  if (d.t === 'other') { untaken = Math.max(0, untaken - 1); return; }
  if (untaken && (d.t === 'now' || d.t === 'played' || d.t === 'turned')) return;
  if (d.t === 'played') { hooks?.played(d); return; }
  if (d.t === 'turned') {
    const moves = d.moves.flatMap(m => { const pattern = renumbered.reduce((k, [was, now]) => (k < 0 ? k : patternNow(was, now, k, false)), m.pattern); return pattern < 0 ? [] : [{ ...m, pattern }]; });
    if (moves.length) hooks?.turned(moves);
    return;
  }
  if (d.t === 'letgo') { hooks?.letGo(d.kind, d.was); return; }
  if (d.t === 'take') {
    const s = taking[0]?.set;
    if (!s) return;
    for (const r of d.rows) s.rows.push(r);
    for (const h of d.hand) s.hand.push(h);
    for (const m of d.turned) s.turned.push(m);
    if (d.over) { const { sound } = taking[0]; s.rows.length = Math.min(s.rows.length, d.over.rows); soundCut(sound, d.over.still - sound.rate); setOver(d.over); }
    return;
  }
  if (d.t === 'sound') { if (taking[0]) soundPut(taking[0].sound, d.block); return; }
  if (d.t === 'full') { if (taking[0]) { taking[0].sound.full = true; setHooks?.full(taking[0].sound.samples / taking[0].sound.rate); } return; }
  if (d.t === 'moved') { renumbered.shift(); const t = d.set ? taking[0] : undefined, m = t?.moves.shift(); if (m) t!.set = trkSetMoved(t!.set, m[0], m[1]); return; }
  if (d.t === 'problem') { hooks?.problem(`SidTracker's player had an error and stopped (${d.text}). Play starts it again`); return; }
  // (not a clock that goes on with every clip stopped)
  const on = atWork(d.now);
  // (a tune in the SID player is paused, and stays so: Stop here is silence. A run of Mimir's C64 is silent meanwhile)
  if (on !== playing) { playing = on; if (on) sidPause(true); sidHush(on); }
  // (stopped and died away: the output rests until the next thing is done)
  const t = performance.now();
  // (a set that is recorded has its pauses too)
  if (on || taking.length || d.now.levels.some(l => l > 0) || d.now.sample >= 0 || d.now.tried > 0 || d.now.triedPlace >= 0) silentAt = t;
  else if (!asleep && t - silentAt > 1500) { asleep = true; node?.port.postMessage({ paused: true }); }
  hooks?.now(d.now);
}
// (a tune started in the SID player is the one that is to be heard)
useSidPlayer.subscribe((s, was) => { if (s.status === 'playing' && was.status !== 'playing' && playing) send({ t: 'stop' }); });

/** the songs that were opened: what was done to one as the output was opened is not done to the next */
let others = 0;
/** Something done to what plays. `song`: the song as it is now, for an output that is not open yet. */
export function trkDo(song: TrkSong, ...what: TrkDo[]): void {
  const go = () => { trkSong(song); silentAt = performance.now(); if (asleep) { asleep = false; node?.port.postMessage({ paused: false }); } for (const d of what) { if (d.t === 'take' && d.on) taking.push({ set: newSet(), sound: newSound(ctx?.sampleRate ?? 48_000), other: false, moves: [] }); send(d); } };
  if (worker) { if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined); go(); } else { const at = others; void trkOpen(song).then(ok => { if (ok && at === others) go(); }); }
}
/** How it is played, told to what plays; with no sound open yet it is told as something is first played. */
export function trkTell(...what: TrkDo[]): void { for (const d of what) send(d); }
/** The song was changed: what plays goes on with it. */
export function trkSong(song: TrkSong): void {
  if (!worker || !sent || sent === song) return;
  const patch = trkPatch(sent, song), moved = renumbers(patch, sent);
  if (moved) { renumbered.push([sent, song]); for (const t of taking) if (!t.other) t.moves.push([sent, song]); }
  send({ t: 'song', patch, ...(moved ? { moved } : {}) });
  sent = song;
}
/** another song: what plays stops */
export function trkOther(song: TrkSong): void { others++; if (worker) { for (const t of taking) t.other = true; sent = song; untaken++; send({ t: 'whole', song }); } }
export function trkVolume(v: number): void { volume = v; if (gain) gain.gain.value = loud(v); }
export function trkLatency(ms: number): void { latency = ms; node?.port.postMessage({ target: ms / 1000 }); }
/** the last of the sound, for the picture of it (false: none is made) */
export function trkScope(into: Float32Array<ArrayBuffer>): boolean { if (!meter || asleep) return false; meter.getFloatTimeDomainData(into); return true; }
