/* The sound output of Mimir's SID player (lib/sid-player.ts), on the sound output's own thread. It asks the player's
 * worker (workers/sid-player.worker.ts) for samples over a port of their own, as many as it takes to keep TARGET
 * seconds waiting, and plays what comes: the sound output's clock is the one the tune's C64 runs by, and neither the
 * window's thread nor its timers are in the way (a window that is busy, hidden or minimized plays on).
 *
 * Plain JavaScript, loaded as it is (audioWorklet.addModule): it is given
 *   { feed }    the port to the player's worker
 *   { gen }     a new tune or song: what waits of the one before is let go
 *   { paused }  silent, and nothing is asked for
 *   { target }  how much sound is kept waiting, in seconds, ASK to 1 (TARGET when it is not told): less is
 *               heard sooner, and runs dry sooner
 * and the worker answers each { need, gen } with { gen, asked, samples }, or in stereo { gen, asked, samples, right }
 * (`samples` the left side, both as long). SidTracker's worker (workers/tracker.worker.ts) is asked in the same way, and
 * says { cut } when its song is stopped: what waits here is faded out over CUT seconds, and what comes after is new. */
/* global AudioWorkletProcessor, registerProcessor, sampleRate */

/** the sound kept waiting when nothing else is told (s), and the least that is asked for at a time (s): of a short wait
 *  a quarter of it, so that more is asked for before it is empty */
const TARGET = 0.09, ASK = 0.01;
/** how long what waits is still heard when it is cut off (s): a sound that ends at once is a click */
const CUT = 0.005;

class SidOut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.blocks = []; this.head = 0; this.have = 0; this.asked = 0;
    this.gen = 0; this.paused = true; this.started = false; this.feed = null; this.target = TARGET; this.ended = false; this.since = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.feed) { this.feed = d.feed; this.feed.onmessage = x => this.got(x.data); }
      if (d.gen != null) { this.gen = d.gen; this.blocks = []; this.head = 0; this.have = 0; this.asked = 0; this.started = false; }
      if (d.paused != null) this.paused = d.paused;
      if (d.target > 0) this.target = Math.max(ASK, Math.min(1, d.target));
    };
  }

  /** what waits is let go, but for the little of it that is faded out */
  cut() {
    const n = this.paused || !this.started ? 0 : Math.min(this.have, Math.floor(sampleRate * CUT)), left = new Float32Array(n), right = new Float32Array(n);
    let b = 0, h = this.head;
    for (let i = 0; i < n; i++, h++) {
      while (h >= this.blocks[b].left.length) { b++; h = 0; }
      const by = 1 - (i + 1) / n;
      left[i] = this.blocks[b].left[h] * by; right[i] = this.blocks[b].right[h] * by;
    }
    this.blocks = n ? [{ left, right }] : []; this.head = 0; this.have = n; this.ended = true; this.since = 0;
  }

  got(d) {
    if (d.cut) { this.cut(); return; }
    if (d.gen !== this.gen) return;
    this.asked = Math.max(0, this.asked - d.asked);
    // (after a cut it is expected to run dry, until there is enough again)
    if (this.ended && (this.since += d.samples.length) >= Math.floor(sampleRate * this.target) >> 1) this.ended = false;
    if (d.samples.length) { this.blocks.push({ left: d.samples, right: d.right ?? d.samples }); this.have += d.samples.length; }
  }

  process(_inputs, outputs) {
    const [out, other] = outputs[0];
    if (!out || this.paused) return true;
    const n = out.length, target = Math.floor(sampleRate * this.target);
    // (it starts once half of what is kept waiting is there, so that its first blocks do not run dry)
    if (!this.started && this.have >= target >> 1) this.started = true;
    if (this.started) {
      let i = 0;
      while (i < n && this.blocks.length) {
        const { left, right } = this.blocks[0], h = this.head, k = Math.min(n - i, left.length - h);
        out.set(left.subarray(h, h + k), i);
        if (other) other.set(right.subarray(h, h + k), i);
        // (an output of one channel has both sides in it)
        else if (right !== left) for (let j = 0; j < k; j++) out[i + j] = (left[h + j] + right[h + j]) / 2;
        i += k; this.head += k; this.have -= k;
        if (this.head === left.length) { this.blocks.shift(); this.head = 0; }
      }
      // (run dry: the worker is behind, unless it was cut off; it waits for half again)
      if (i < n) { this.started = false; if (!this.ended) this.port.postMessage({ dry: true }); }
    }
    const want = target - this.have - this.asked;
    if (this.feed && want >= Math.min(sampleRate * ASK, target / 4)) { this.asked += want; this.feed.postMessage({ need: want, gen: this.gen }); }
    return true;
  }
}

registerProcessor('mimir-sid-out', SidOut);
