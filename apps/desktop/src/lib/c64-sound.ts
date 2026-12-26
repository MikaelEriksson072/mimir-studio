/* The sound of Mimir's C64 played (spec 13.2m): the samples the whole C64's SID makes (core's SidChip, at the sound
 * output's own rate; with a second SID in it, the first's to the left and that one's to the right), a block for each
 * animation frame the C64 ran in, handed to the sound output's thread (workers/c64-out.worklet.js), which plays them as
 * one stream a moment after they came (LEAD): the room an animation frame that comes late has. There the stream is
 * read a little faster or slower to keep LEAD (the C64 is paced by the computer's clock, the output by its own), fades
 * out where it runs dry and in as it starts again.
 *
 * (The blocks were once played as an AudioBufferSource each, put one after the other at their times: the output put
 * each at the sample frame its time rounded to, and at one join in six or seven a sample was left out or one of
 * silence came between, a click several times a second in a loud bright tone.) */

import type { AsmC64 } from '@mimir/core';
import { useScripts } from '../store/scripts';
import { sidGiveWay, sidOverRun, sidRunOver } from './sid-player';

export class C64SoundOut {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  /** the stream's player on the output's thread (null until its module is loaded) */
  private node: AudioWorkletNode | null = null;
  private vol = -1;
  /** blocks played, and the times the stream ran dry and started anew, since it opened */
  blocks = 0;
  dry = 0;
  /** the last blocks' loudest sample (0-1), and when the last block came (performance.now) */
  private peak = 0;
  private cameAt = 0;

  /** the output's samples a second (the output is opened) */
  get rate(): number { return this.open()?.sampleRate ?? 48000; }

  /** how loud what is played now is, 0-1 (0: nothing is played) */
  get level(): number { return performance.now() - this.cameAt < 250 ? this.peak : 0; }
  /** blocks are coming: a C64 that runs is heard */
  get playing(): boolean { return performance.now() - this.cameAt < 250; }

  /** a block of samples (-1 to 1, at `rate`), played at the `volume` 0-100; `right`: the right side's, when it is
   *  another sound (the samples are the left's then). The block is handed over (its buffer is the output's from then
   *  on). Before the stream's player is there (the first moment after the output opens) it is not played. */
  push(samples: Float32Array, volume: number, right: Float32Array = samples): void {
    const ctx = this.open(), gain = this.gain, n = samples.length;
    if (!ctx || !gain || !n) return;
    if (volume !== this.vol) { this.vol = volume; const v = Math.max(0, Math.min(100, volume)) / 100; gain.gain.value = v * v; }
    let peak = 0;
    for (let i = 0; i < n; i += 8) { const a = Math.max(Math.abs(samples[i]), Math.abs(right[i])); if (a > peak) peak = a; }
    this.peak = Math.max(peak, this.peak * 0.85); this.cameAt = performance.now();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const node = this.node;
    if (!node) return;
    // (a block that is a part of a bigger buffer is copied: only its own buffer is handed over)
    const own = (s: Float32Array) => (s.byteOffset === 0 && s.byteLength === s.buffer.byteLength ? s : s.slice());
    const left = own(samples);
    if (right === samples) node.port.postMessage({ samples: left }, [left.buffer as ArrayBuffer]);
    else { const r = own(right); node.port.postMessage({ samples: left, right: r }, [left.buffer as ArrayBuffer, r.buffer as ArrayBuffer]); }
    this.blocks++;
  }

  /** The output opened, if it is not: before the first block, so that the run does not wait for it (opening it and
   *  loading the stream's player take some 65 ms the first time). */
  warm(): void { this.open(); }

  /** nothing more comes for now (the C64 stopped): what comes next starts anew, and is not counted as run dry */
  rest(): void { this.node?.port.postMessage({ rest: true }); this.peak = 0; this.cameAt = 0; }

  private open(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      this.ctx = ctx; this.gain = gain; this.vol = -1;
      ctx.audioWorklet.addModule(new URL('../workers/c64-out.worklet.js', import.meta.url)).then(() => {
        const node = new AudioWorkletNode(ctx, 'mimir-c64-out', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        node.port.onmessage = (e: MessageEvent<{ dry?: boolean }>) => { if (e.data.dry) this.dry++; };
        node.connect(gain);
        this.node = node;
      }).catch(() => undefined);
    } catch { this.ctx = null; this.gain = null; }
    return this.ctx;
  }
}

/** the one sound output of Mimir's C64: the Assembler's debugger and the re-assembler's share it, one runs at a time */
export const c64Sound = new C64SoundOut();

/** a run goes on that is silent: SidTracker plays, or Mimir's SID player has muted it (its button: the tune that plays
 *  there is the one heard) */
let hushed: ReturnType<typeof sidOverRun> = null;

/** what is said of the sound now, for the head's box: playing, or why nothing is heard (`hushed`: what is heard in its
 *  place, the SID player's tune or SidTracker's song) */
export interface SoundNow { playing: boolean; level: number; rate: number; hushed: 'tracker' | 'player' | null }
export const soundNow = (): SoundNow => ({ playing: c64Sound.playing, level: c64Sound.level, rate: c64Sound.blocks ? c64Sound.rate : 0, hushed });

/**
 * The sound of a whole C64 as it runs on in its time: `frame` after each animation frame's run takes the samples of
 * the time gone and plays them, by the C64 screen's settings as they are then (Sound on, its volume, the SID's
 * model); `end` when the run stops. Heard at the C64's own speed only (`speed` 1): slower or faster, and stepped, the
 * chip just keeps up with the registers. With Sound off the machine has no chip, which costs nothing.
 *
 * A tune in Mimir's SID player and the run are not heard together: the tune gives way to a run that is heard and
 * goes on when the run stops (or its Sound is turned off); with the player's own button the run is the one muted,
 * for as long as a tune plays there. While SidTracker plays the run is the one muted.
 */
export function soundRun(m: AsmC64): { frame: (speed: number) => void; end: () => void } {
  let heard = false;
  /** the run is heard from now on, or not any more: the player's tune gives way to it, and comes back after it */
  const hear = (on: boolean) => { if (on === heard) return; heard = on; if (on) sidGiveWay(); else sidRunOver(); };
  // (the sound output is open before the run starts to count its time; the C64 screen's panel has opened it already)
  if (useScripts.getState().c64.sound) c64Sound.warm();
  return {
    frame: speed => {
      const p = useScripts.getState().c64;
      if (!p.sound) { if (m.soundModel != null) { m.sound(null); c64Sound.rest(); } hushed = null; hear(false); return; }
      m.sound({ rate: c64Sound.rate, model: p.sid });
      // the player's tune is the one heard: the chip just keeps up with the registers, as at another speed
      const over = sidOverRun(), now = !over && speed === 1;
      if (over !== hushed) { hushed = over; if (over) c64Sound.rest(); }
      hear(now);
      const s = m.takeStereo(now);
      if (s?.left.length) c64Sound.push(s.left, p.volume, s.right);
    },
    end: () => { m.takeSound(false); c64Sound.rest(); hushed = null; hear(false); },
  };
}
