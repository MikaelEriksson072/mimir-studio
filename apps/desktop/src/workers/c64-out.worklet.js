/* The sound output of Mimir's C64 (lib/c64-sound.ts), on the sound output's own thread: the samples the whole C64's
 * SID makes, a block for each animation frame the C64 ran in, played as one stream. The blocks were once played as a
 * buffer each, one put after the other at its time; the output put each at the sample frame its time rounded to, and
 * at one join in six or seven a sample was left out or one of silence came between: a click, heard in a loud bright
 * tone (Catch It's Basil part, a sawtooth at 1.1 kHz) several times a second. Here no join is anywhere.
 *
 * The stream is played LEAD behind what has come, which is the room an animation frame that comes late has. The C64 is
 * paced by the window's clock and the output by its own, and frames come unevenly: where more waits than LEAD the
 * stream is read a little faster (at most BEND, which is not heard as a pitch), where less, slower; between the two
 * it is read sample by sample as it came. Sound that runs dry (the window was busy, the computer is too slow for the
 * C64) fades out and starts again, faded in, once LEAD has come again; far too much waiting is let go.
 *
 * The stream has two sides, read at the same place: a C64 with a second SID has its first to the left and that one to
 * the right. With one SID both are the same sound.
 *
 * Plain JavaScript, loaded as it is (audioWorklet.addModule), and a module: C64Stream is the stream alone, for the
 * unit tests. The processor is given
 *   { samples, right } a block (-1 to 1, at the output's rate), `right` when the right side is another sound
 *   { rest }    nothing more comes for now: what waits is let go, and what comes next starts anew
 * and says { dry } each time the stream runs dry. */
/* global AudioWorkletProcessor, registerProcessor, sampleRate */

/** how much waits before the stream plays, and is kept waiting (s) */
export const LEAD = 0.06;
/** more than this waiting (s): the blocks came far faster than they play, what is over LEAD is let go */
export const AHEAD = 0.3;
/** how much faster or slower the stream is read to get back to LEAD, at the most */
export const BEND = 0.03;
/** the reading is bent once what waits is this far from LEAD (s), and goes back to sample by sample within ALIGNED */
const BEND_FROM = 0.008, ALIGNED = 0.002;
/** back from bent, the place read goes to a whole sample again by this much a sample (0.2%: not heard as a pitch),
 *  so that the stream is again played sample for sample as it came, and not between two (which takes off a little of
 *  the treble) */
const SETTLE = 0.002;
/** the fade out as the stream runs dry, and in as it starts again (s) */
const FADE = 0.004;

export class C64Stream {
  /** `rate`: the output's samples a second */
  constructor(rate) {
    this.rate = rate;
    this.buf = new Float32Array(1 << Math.ceil(Math.log2(rate * (AHEAD + 0.5))));
    this.bufR = new Float32Array(this.buf.length);
    this.mask = this.buf.length - 1;
    // what has come (counted from the start), and the place read (with its fraction while the reading is bent)
    this.w = 0; this.r = 0;
    // what waited as the last block came (the stream is read faster or slower by it: what waits in between falls by
    // a frame's block from there, which is no reason to bend)
    this.came = 0;
    this.playing = false; this.bent = false;
    this.lead = Math.round(rate * LEAD);
    // the level faded from as it ran dry (each side's), the fade in's place, the steps of both
    this.tail = 0; this.tailR = 0; this.fadeIn = 1; this.fadeStep = 1 / Math.max(1, Math.round(rate * FADE));
    this.tailMul = Math.exp(-5 / Math.max(1, rate * FADE));
    /** times it ran dry, and what was let go for coming too fast (blocks) */
    this.dry = 0; this.over = 0;
  }

  /** samples waiting to be played */
  get waiting() { return this.w - this.r; }

  /** a block that came (`right`: the right side's, when it is another sound) */
  push(s, right = s) {
    // (a block longer than all that may wait: its end)
    if (s.length > this.rate * AHEAD) { right = right.subarray(s.length - this.lead); s = s.subarray(s.length - this.lead); }
    const n = s.length;
    if (!n) return;
    // (far too much waiting: what is over LEAD is let go, the stream goes on from there)
    if (this.w + n - this.r > this.rate * AHEAD) { this.over++; this.r = Math.max(this.r, this.w + n - this.lead); }
    const buf = this.buf, bufR = this.bufR, mask = this.mask;
    let w = this.w;
    for (let i = 0; i < n; i++) { const at = (w + i) & mask; buf[at] = s[i]; bufR[at] = right[i]; }
    this.w = w + n;
    this.came = this.w - this.r;
  }

  /** nothing more comes for now: what waits is let go (faded out), what comes next starts anew */
  rest() {
    if (this.playing) { this.tail = this.last(this.buf); this.tailR = this.last(this.bufR); }
    this.r = this.w; this.playing = false; this.bent = false;
  }

  /** the sample the stream is at, of a side */
  last(buf) {
    const i = Math.floor(this.r), f = this.r - i, mask = this.mask;
    return f ? buf[(i - 1) & mask] * (1 - f) + buf[i & mask] * f : buf[(i - 1) & mask];
  }

  /** `out` filled with what plays next (`right`: with the right side's); true when the stream ran dry in it */
  fill(out, right = null) {
    const n = out.length, buf = this.buf, bufR = this.bufR, mask = this.mask;
    let dry = false, k = 0, v = 0, u = 0;
    while (k < n) {
      if (!this.playing) {
        // (silent, the last level fading out, until LEAD has come)
        // (it starts LEAD behind what has come: what came before that is let go)
        if (this.waiting >= this.lead) { this.playing = true; this.fadeIn = 0; this.r = this.w - this.lead; this.came = this.lead; continue; }
        for (; k < n; k++) { out[k] = this.tail; if (right) right[k] = this.tailR; this.tail *= this.tailMul; this.tailR *= this.tailMul; }
        break;
      }
      // how fast it is read: from what waits against LEAD
      const off = (this.came - this.lead) / this.rate;
      if (!this.bent && Math.abs(off) >= BEND_FROM) this.bent = true;
      else if (this.bent && Math.abs(off) < ALIGNED) this.bent = false;
      const step = this.bent ? 1 + Math.max(-BEND, Math.min(BEND, off * 0.5)) : 1;
      // (read at the place, between two samples while bent: the one before it and it)
      for (; k < n; k++) {
        const i = Math.floor(this.r), f = this.r - i;
        if (i + (f ? 1 : 0) >= this.w) break;
        v = f ? buf[i & mask] * (1 - f) + buf[(i + 1) & mask] * f : buf[i & mask];
        u = f ? bufR[i & mask] * (1 - f) + bufR[(i + 1) & mask] * f : bufR[i & mask];
        if (this.fadeIn < 1) { v *= this.fadeIn; u *= this.fadeIn; this.fadeIn = Math.min(1, this.fadeIn + this.fadeStep); }
        out[k] = v;
        if (right) right[k] = u;
        // (the step is looked at again every 128 samples, as the output asks for them)
        if (this.bent || !f) this.r += step;
        else {
          const to = f < 0.5 ? -Math.min(SETTLE, f) : Math.min(SETTLE, 1 - f);
          this.r += 1 + to;
          if (to === -f || to === 1 - f) this.r = Math.round(this.r);
        }
      }
      if (k < n) {
        // run dry: from the last sample, faded out
        this.tail = k ? v : this.last(buf); this.tailR = k ? u : this.last(bufR);
        this.r = Math.min(this.r, this.w);
        this.playing = false; this.bent = false; this.dry++; dry = true;
      }
    }
    return dry;
  }
}

if (typeof registerProcessor === 'function') {
  class C64Out extends AudioWorkletProcessor {
    constructor() {
      super();
      this.stream = new C64Stream(sampleRate);
      this.port.onmessage = e => {
        const d = e.data;
        if (d.samples) this.stream.push(d.samples, d.right || d.samples);
        if (d.rest) this.stream.rest();
      };
    }

    process(_inputs, outputs) {
      const [out, right] = outputs[0];
      if (out && this.stream.fill(out, right)) this.port.postMessage({ dry: true });
      return true;
    }
  }
  registerProcessor('mimir-c64-out', C64Out);
}
