/* SidTracker heard (spec 10.10): the engine's frames (engine.ts) written to Mimir's SIDs (c64/sid-chip.ts) at the
 * cycles the 6510 player writes them, and the samples through the first SID's volume register between them. It is what
 * runs in the tracker's worker, and what a song is made into a WAV with. */
import { SidChip } from '../c64/sid-chip';
import { TrkEngine } from './engine';
import { samplePeriod, sampleNibbles, trkClock, trkFrame, type TrkSample, type TrkSong } from './song';

/** the cycle of a frame a SID's first register is written in, and the cycles between two writes and two voices */
const FIRST = 260, WRITE = 9, VOICE = 220, SID = 900;
/** A voice's registers in the order the player writes them. The gate comes before the envelope: two frames earlier the
 *  envelope was emptied with its fastest rates, and a slower release written before the gate would let its counter run
 *  past the attack's, which then has to go all the way round (the SID's delay of up to 33 ms before a note). */
const ORDER = [0, 1, 2, 3, 4, 5, 6];

/** how loud a SID is: three voices at their loudest, and the filter's resonance, fit in -1 to 1 */
const GAIN = 0.21;

export interface TrkSound { left: Float32Array; right: Float32Array }

export class TrkPlayer {
  readonly engine: TrkEngine;
  private chips: SidChip[] = [];
  private at = 0;
  private next = 0;
  private frames = 0;
  /** the channels that are not heard, a bit each */
  private mutes = 0;
  // the sample that plays
  private data: { data: Uint8Array; loop: number } | null = null;
  private serial = -1; private pos = 0; private due = 0; private period = 0; private nibble = -1;
  /** live: all of it is silent once the last clip has stopped (Stop all) */
  ends = false;
  /** done after each frame of the engine: what the hand turned in it is written down then */
  after: (() => void) | null = null;
  private readonly made = new WeakMap<TrkSample, { data: Uint8Array; loop: number }>();

  constructor(song: TrkSong, private readonly rate: number) {
    this.engine = new TrkEngine(song);
    this.makeChips();
  }

  private makeChips(): void {
    const s = this.engine.song;
    this.chips = Array.from({ length: s.sids }, (_, i) => new SidChip({ rate: this.rate, model: s.models[i], clock: trkClock(s), at: this.at, gain: GAIN }));
    this.setMuted(this.mutes);
  }
  setSong(song: TrkSong): void {
    const was = this.engine.song, n = this.engine.digi.sample;
    this.engine.setSong(song);
    // (what was still to be written of the frame was for the SIDs that were there)
    if (was.sids !== song.sids || was.clock !== song.clock) { this.makeChips(); this.writes.length = 0; this.next = this.at; }
    else song.models.forEach((m, i) => { if (this.chips[i] && this.chips[i].model !== m) this.chips[i].setModel(m); });
    const d = this.engine.digi;
    if (n >= 0 && d.sample >= 0 && was.samples[n] !== song.samples[d.sample]) { this.data = song.samples[d.sample] ? this.nibbles(song.samples[d.sample]) : null; this.pitch(); }
  }
  /** the channels not heard, a bit each: they play on in silence, and are heard again where they are then */
  setMuted(mask: number): void {
    this.mutes = mask; this.engine.muted = mask;
    this.chips.forEach((c, i) => { c.muted = (mask >> (i * 3)) & 7; });
  }
  /** the samples are not heard: the volume register has the song's volume all the time */
  private get noSamples(): boolean { return (this.mutes >> this.engine.voices & 1) === 1; }
  /** a voice's envelope now, 0-255 */
  level(voice: number): number { return this.chips[(voice / 3) | 0]?.level(voice % 3) ?? 0; }
  get seconds(): number { return this.at / trkClock(this.engine.song); }
  /** the frames played since it was made */
  get ticks(): number { return this.frames; }
  /** the part of the sample that plays that is over, 0-1 (-1: none plays) */
  get samplePlace(): number { return this.data && this.engine.digi.sample >= 0 ? this.pos / Math.max(1, this.data.data.length) : -1; }

  /** What sounds is over now, however long its release: every voice, but those a key holds, and the sample. */
  hush(): void {
    const e = this.engine;
    let voices = 0;
    for (let v = 0; v < e.voices; v++) if (!e.isHeld(v)) voices |= 1 << v;
    this.chips.forEach((c, i) => c.cut((voices >> (i * 3)) & 7));
    // (a note the frame was to begin is not begun)
    for (const w of this.writes) if (w[1] < 0x15 && w[1] % 7 === 4 && voices & (1 << (w[0] * 3 + (w[1] / 7 | 0)))) w[2] &= 0xfe;
    if (this.data && !e.isHeld(e.voices)) { this.data = null; this.nibble = -1; e.sampleOver(this.serial); this.chips[0].write(0x18, e.regs[0][0x18], this.at); }
  }

  private nibbles(s: TrkSample): { data: Uint8Array; loop: number } {
    let d = this.made.get(s);
    if (!d) this.made.set(s, d = sampleNibbles(s));
    return d;
  }
  private pitch(): void {
    const d = this.engine.digi, s = this.engine.song.samples[d.sample];
    if (s) this.period = samplePeriod(s.rate, d.note, trkClock(this.engine.song));
  }

  private frame(): void {
    const e = this.engine, t = this.at;
    e.tick(); this.frames++; this.after?.();
    const d = e.digi;
    if (d.serial !== this.serial) {
      this.serial = d.serial; this.pos = 0; this.nibble = -1;
      this.data = d.sample >= 0 ? this.nibbles(e.song.samples[d.sample]) : null;
      if (this.data && !this.data.data.length) { this.data = null; e.sampleOver(d.serial); }
      this.pitch(); this.due = t + FIRST;
    }
    this.chips.forEach((c, i) => {
      const r = e.regs[i];
      let at = t + FIRST + i * SID;
      for (let v = 0; v < 3; v++, at += VOICE) {
        const o = v * 7;
        if (e.retrigger & (1 << (i * 3 + v))) this.writes.push([i, o + 4, r[o + 4] & 0xfe, at - WRITE]);
        ORDER.forEach((k, n) => this.writes.push([i, o + k, r[o + k], at + n * WRITE]));
      }
      for (let k = 0x15; k < 0x19; k++) this.writes.push([i, k, r[k], at + (k - 0x15) * WRITE]);
    });
    e.retrigger = 0;
    if (this.ends && e.over) { this.ends = false; this.hush(); }
  }
  /** the writes of the frame that are not made yet: which SID, register, value, cycle */
  private writes: [number, number, number, number][] = [];

  /** the sound of `cycles` more of the C64's time */
  run(cycles: number, spread = 1): TrkSound {
    const until = this.at + Math.max(0, Math.round(cycles));
    while (this.at < until) {
      if (this.at >= this.next) { this.frame(); this.next = this.at + trkFrame(this.engine.song); }
      const to = Math.min(until, this.next);
      this.until(to);
      this.at = to;
    }
    const s = this.chips.map(c => { c.run(until); return c.take(); });
    if (s.length === 1) return { left: s[0], right: s[0] };
    // (two SIDs: the first to the left, the second to the right, as far apart as `spread` says)
    const n = Math.min(s[0].length, s[1].length), left = new Float32Array(n), right = new Float32Array(n), far = 0.5 + spread * 0.35, near = 1 - far;
    for (let i = 0; i < n; i++) { left[i] = s[0][i] * far + s[1][i] * near; right[i] = s[1][i] * far + s[0][i] * near; }
    return { left, right };
  }
  /** the writes up to a cycle, with those of the sample between them in the order they come */
  private until(to: number): void {
    const w = this.writes;
    let n = 0;
    for (;;) {
      const at = n < w.length ? w[n][3] : Infinity, dig = this.data ? this.due : Infinity;
      if (Math.min(at, dig) >= to) break;
      if (dig < at) { this.sampleOn(); continue; }
      const [i, r, v] = w[n++];
      this.chips[i].write(r, r === 0x18 && i === 0 && this.data && this.nibble >= 0 && !this.noSamples ? (v & 0xf0) | this.nibble : v, at);
    }
    if (n) w.splice(0, n);
  }
  private sampleOn(): void {
    const d = this.data!, e = this.engine, high = e.regs[0][0x18] & 0xf0;
    if (this.pos >= d.data.length) {
      if (d.loop < 0) { this.data = null; this.nibble = -1; e.sampleOver(this.serial); this.chips[0].write(0x18, e.regs[0][0x18], this.due); return; }
      this.pos = d.loop;
    }
    this.nibble = d.data[this.pos++];
    this.chips[0].write(0x18, this.noSamples ? e.regs[0][0x18] : high | this.nibble, this.due);
    this.due += this.period;
  }
}

/** A song from its start as sound, until it ends or for so many seconds. */
export function songSound(song: TrkSong, rate: number, seconds: number): TrkSound {
  const p = new TrkPlayer(song, rate), step = trkClock(song) / 4, parts: TrkSound[] = [];
  p.engine.play();
  let tail = 4;
  for (let t = 0; t < seconds * 4 && tail; t++) { parts.push(p.run(step)); if (p.engine.ended) tail--; }
  const n = parts.reduce((k, x) => k + x.left.length, 0), left = new Float32Array(n), right = new Float32Array(n);
  let at = 0;
  for (const x of parts) { left.set(x.left, at); right.set(x.right, at); at += x.left.length; }
  return { left, right };
}
/** the 44 bytes a WAV file of 16 bits begins with: `n` samples of `ch` channels follow */
export function wavHead(rate: number, ch: number, n: number): Uint8Array {
  const out = new Uint8Array(44), d = new DataView(out.buffer);
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) out[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); d.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * ch * 2, true);
  return out;
}
/** sound as a WAV file, 16 bits */
export function wavFile(s: TrkSound, rate: number, stereo: boolean): Uint8Array {
  const ch = stereo ? 2 : 1, n = s.left.length, out = new Uint8Array(44 + n * ch * 2), d = new DataView(out.buffer);
  out.set(wavHead(rate, ch, n));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) d.setInt16(o, Math.round(Math.max(-1, Math.min(1, (c ? s.right : s.left)[i])) * 32767), true);
  return out;
}
