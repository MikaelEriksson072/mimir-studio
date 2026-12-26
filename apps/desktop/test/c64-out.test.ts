/* The stream the sound of Mimir's C64 is played as (workers/c64-out.worklet.js): blocks as they come from the
 * animation frames, read by the output 128 samples at a time, with no join to be heard anywhere. */
import { describe, expect, it } from 'vitest';
import { AHEAD, BEND, C64Stream, LEAD } from '../src/workers/c64-out.worklet.js';

const RATE = 48000, QUANTUM = 128;
/** a loud tone of 1102 Hz (the pitch of Catch It's Basil part, where the old joins clicked), sample `i`: a sine, so that
 *  any sample left out, put between or jumped to is a step bigger than its own */
const tone = (i: number) => 0.6 * Math.sin(2 * Math.PI * ((i * 1102 / RATE) % 1));

/** The stream fed as the C64 runs: an animation frame every `frameMs` of the window's clock (`speed`: that clock
 *  against the output's), each a block of the C64's time since the last frame, at most 60 ms of it as C64Pace runs
 *  (PACE_GAP_MS: after a longer wait the C64 is behind); the output reading it as it plays. What it played, and what
 *  was waiting at each frame. `gaps`: frames that do not come (by number): the window was busy. */
function run(o: { seconds: number; frameMs?: number; speed?: number | ((f: number) => number); jitter?: number; gaps?: (f: number) => boolean; rest?: number }) {
  const s = new C64Stream(RATE), frameMs = o.frameMs ?? 1000 / 60;
  const speedAt = (f: number) => typeof o.speed === 'function' ? o.speed(f) : o.speed ?? 1;
  const played: number[] = [], waiting: number[] = [];
  let made = 0, owed = 0, f = 0, nextFrame = 0, since = 0;
  const out = new Float32Array(QUANTUM);
  for (let t = 0; t < o.seconds * RATE; t += QUANTUM) {
    // the frames that come before this quantum is asked for
    while (nextFrame <= t) {
      const jitter = o.jitter ? (((f * 7919) % 11) - 5) / 5 * o.jitter : 0;
      since += frameMs + jitter;
      if (!o.gaps?.(f)) {
        owed += Math.min(60, since) / 1000 * RATE * speedAt(f);
        since = 0;
        const n = Math.floor(owed);
        owed -= n;
        if (n) { const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = tone(made + i); made += n; s.push(b); }
      }
      if (o.rest != null && f === o.rest) s.rest();
      waiting.push(s.waiting);
      f++;
      nextFrame += frameMs / 1000 * RATE;
    }
    s.fill(out);
    played.push(...out);
  }
  return { s, played, waiting };
}

/** the biggest step from one sample to the next */
const biggestStep = (v: number[], from = 1) => {
  let m = 0;
  for (let i = from; i < v.length; i++) m = Math.max(m, Math.abs(v[i] - v[i - 1]));
  return m;
};
/** the tone changes by 0.6 * 2π * 1102 / 48000 = 0.087 a sample at the most */
const RISE = 0.6 * 2 * Math.PI * 1102 / RATE;

describe('the C64\'s sound played as one stream', () => {
  it('starts once LEAD has come and then plays the blocks sample for sample as they came, the joins and all, at 50, 60, 120 and 144 frames a second', () => {
    for (const fps of [60, 50, 120, 144]) {
      const { s, played } = run({ seconds: 3, frameMs: 1000 / fps });
      const lead = Math.round(RATE * LEAD);
      // silent until LEAD waits, then the tone
      const first = played.findIndex(v => v !== 0);
      expect(first).toBeGreaterThan(lead - 1000);
      expect(first).toBeLessThan(lead + 2 * QUANTUM + 1000);
      // (after the fade in, every sample is the one that came, in order: nothing left out or put between)
      const start = first + 400;
      const offset = (() => { for (let k = 0; k < RATE; k++) if (played.slice(start, start + 64).every((v, j) => Math.abs(v - tone(k + j)) < 1e-6)) return k - start; return null; })();
      expect(offset).not.toBeNull();
      let wrong = 0;
      for (let i = start; i < played.length; i++) if (Math.abs(played[i] - tone(i + offset!)) > 1e-6) wrong++;
      expect(wrong).toBe(0);
      expect(s.dry).toBe(0);
    }
  });

  it('keeps LEAD waiting when the window\'s clock runs faster or slower than the output\'s, with no step bigger than the tone\'s own', () => {
    for (const speed of [1.01, 0.99, 1.002]) {
      const { s, played, waiting } = run({ seconds: 20, speed, jitter: 4 });
      // (after the first seconds what waits is near LEAD, never far from it)
      const late = waiting.slice(60 * 5);
      expect(Math.max(...late) / RATE).toBeLessThan(LEAD + 0.03);
      expect(Math.min(...late) / RATE).toBeGreaterThan(LEAD - 0.03);
      expect(s.dry).toBe(0);
      expect(s.over).toBe(0);
      // (read a little faster or slower the tone changes a little faster or slower, by BEND at the most)
      expect(biggestStep(played, RATE)).toBeLessThan(RISE * (1 + BEND) + 1e-6);
    }
  });

  it('once the window\'s clock keeps pace again, the stream goes back to being played sample for sample as it came', () => {
    // 1% fast for four seconds (it is read bent), then in step: the place read settles on whole samples again
    const { s, played } = run({ seconds: 10, speed: f => f < 240 ? 1.01 : 1 });
    expect(s.dry).toBe(0);
    expect(biggestStep(played, RATE)).toBeLessThan(RISE * (1 + BEND) + 1e-6);
    const start = 8 * RATE;
    const offset = (() => { for (let k = 0; k < 12 * RATE; k++) if (played.slice(start, start + 64).every((v, j) => Math.abs(v - tone(k + j)) < 1e-6)) return k - start; return null; })();
    expect(offset).not.toBeNull();
    let wrong = 0;
    for (let i = start; i < played.length; i++) if (Math.abs(played[i] - tone(i + offset!)) > 1e-6) wrong++;
    expect(wrong).toBe(0);
  });

  it('frames that come unevenly (a 50 ms one now and then) are taken up by LEAD: nothing runs dry', () => {
    const { s, played } = run({ seconds: 10, jitter: 6, gaps: f => f % 97 === 50 || f % 97 === 51 });
    expect(s.dry).toBe(0);
    expect(biggestStep(played, RATE)).toBeLessThan(RISE * (1 + BEND) + 1e-6);
  });

  it('runs dry when the frames stop coming: faded out, counted once, and faded in again once LEAD has come', () => {
    // a quarter of a second with no frames (the window busy), from the third second
    const { s, played } = run({ seconds: 6, gaps: f => f >= 180 && f < 195 });
    expect(s.dry).toBe(1);
    // no step anywhere bigger than the tone's own, the fade out and in too
    expect(biggestStep(played)).toBeLessThan(RISE * (1 + BEND) + 1e-6);
    // silent for a while in the middle, and sounding again after it
    const quiet = played.slice(3.12 * RATE, 3.22 * RATE);
    expect(Math.max(...quiet.map(Math.abs))).toBeLessThan(1e-3);
    expect(Math.max(...played.slice(5 * RATE).map(Math.abs))).toBeGreaterThan(0.5);
  });

  it('rest lets go of what waits without counting it as run dry; what comes next starts anew, faded in', () => {
    const { s, played } = run({ seconds: 4, rest: 120 });
    expect(s.dry).toBe(0);
    expect(biggestStep(played)).toBeLessThan(RISE * (1 + BEND) + 1e-6);
    expect(Math.max(...played.slice(3 * RATE).map(Math.abs))).toBeGreaterThan(0.5);
  });

  it('has two sides, each sample for sample as it came, and one block for both where they are the same', () => {
    const s = new C64Stream(RATE), n = RATE / 100, left: number[] = [], right: number[] = [], l = new Float32Array(QUANTUM), r = new Float32Array(QUANTUM);
    // the tone to the left, half as loud and turned over to the right; after a second the same on both sides
    for (let b = 0; b < 200; b++) {
      const x = Float32Array.from({ length: n }, (_, i) => tone(b * n + i));
      if (b < 100) s.push(x, x.map(v => -v / 2)); else s.push(x);
      while (left.length < (b - 6) * n) { s.fill(l, r); left.push(...l); right.push(...r); }
    }
    expect(s.dry).toBe(0);
    const mid = left.slice(0.3 * RATE, 0.8 * RATE), other = right.slice(0.3 * RATE, 0.8 * RATE);
    expect(Math.max(...mid.map(Math.abs))).toBeGreaterThan(0.55);
    expect(Math.max(...mid.map((v, i) => Math.abs(other[i] + v / 2)))).toBeLessThan(1e-6);
    const end = left.slice(1.3 * RATE), same = right.slice(1.3 * RATE);
    expect(Math.max(...end.map(Math.abs))).toBeGreaterThan(0.55);
    expect(end).toEqual(same);
  });

  it('lets go of what is over LEAD when far more than AHEAD has come at once', () => {
    const s = new C64Stream(RATE);
    s.push(new Float32Array(Math.round(RATE * AHEAD * 0.9)).fill(0.1));
    expect(s.over).toBe(0);
    s.push(new Float32Array(Math.round(RATE * 0.2)).fill(0.1));
    expect(s.over).toBe(1);
    expect(s.waiting).toBe(Math.round(RATE * LEAD));
    // (a block longer than all that may wait: its end, LEAD of it)
    const t = new C64Stream(RATE);
    t.push(new Float32Array(RATE * 2));
    expect(t.waiting).toBe(Math.round(RATE * LEAD));
  });
});
