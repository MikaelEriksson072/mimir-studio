/* The sound of a C64 Ultimate played as it comes (spec 13.2j): blocks of stereo samples (the device's audio
 * stream, some 20 ms each) put one after the other on the computer's sound output. The output runs at the stream's
 * own rate (47983 samples a second on a PAL machine), so nothing is resampled block by block. The device's clock
 * and the computer's are two: where the blocks come faster than they are played, one is left out now and then;
 * where they run dry, the next starts a moment later. That is heard as a click, seldom. */

/** how far ahead of now a block is put when playing starts or has run dry (s): room for the network's unevenness */
const LEAD = 0.08;
/** more than this ahead (s): the blocks came faster than they play, the one that came is left out */
const AHEAD = 0.4;

export class UltimateSoundOut {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private rate = 0;
  private next = 0;
  private on = true;
  /** blocks played, and blocks left out, since the start */
  blocks = 0;
  skipped = 0;

  /** a block: left and right in turn, `rate` samples a second each */
  push(samples: Int16Array, rate: number): void {
    if (!this.ctx || this.rate !== rate) this.open(rate);
    const ctx = this.ctx, gain = this.gain;
    if (!ctx || !gain) return;
    const n = samples.length >> 1;
    if (!n) return;
    const now = ctx.currentTime;
    if (this.next < now + 0.01) this.next = now + LEAD;
    else if (this.next > now + AHEAD) { this.skipped++; return; }
    const buf = ctx.createBuffer(2, n, rate);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { l[i] = samples[i * 2] / 32768; r[i] = samples[i * 2 + 1] / 32768; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    src.start(this.next);
    this.next += n / rate;
    this.blocks++;
  }

  /** heard or not: the blocks are taken either way, so that turning it on is at once */
  setOn(on: boolean): void { this.on = on; if (this.gain) this.gain.gain.value = on ? 1 : 0; }

  private open(rate: number): void {
    this.close();
    try {
      let ctx: AudioContext;
      // (an output that cannot run at the stream's rate runs at its own: the blocks are then resampled one by one)
      try { ctx = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' }); } catch { ctx = new AudioContext(); }
      const gain = ctx.createGain();
      gain.gain.value = this.on ? 1 : 0;
      gain.connect(ctx.destination);
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      this.ctx = ctx; this.gain = gain; this.rate = rate; this.next = 0;
    } catch { this.ctx = null; this.gain = null; }
  }

  close(): void {
    const ctx = this.ctx;
    this.ctx = null; this.gain = null; this.rate = 0; this.next = 0;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}
