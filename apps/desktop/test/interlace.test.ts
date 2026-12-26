/* The two frames of an interlaced picture in turn (lib/interlace.ts, spec 10.6). */
import { describe, expect, it } from 'vitest';
import { interlaceClock, PAL_FRAMES, refreshesPerFrame } from '../src/lib/interlace';

/** the frame shown at each of `n` refreshes `ms` apart (`late`: refreshes that never came) */
const turns = (n: number, ms: number, late: number[] = []) => {
  const clock = interlaceClock(), out: number[] = [];
  let rate = 0;
  for (let i = 0; i < n; i++) if (!late.includes(i)) { const c = clock(1000 + i * ms); out.push(c.frame); rate = c.rate; }
  return { out, rate };
};
/** how many refreshes in a row each frame was held for */
const held = (f: number[]) => f.join('').match(/0+|1+/g)!.map(s => s.length);

describe('the frames of an interlaced picture in turn', () => {
  it('holds each for the whole number of refreshes nearest a PAL C64\'s frame', () => {
    expect(PAL_FRAMES).toBeCloseTo(50.12, 2);
    expect([30, 50, 60, 75, 100, 120, 144, 165, 240].map(refreshesPerFrame)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 5]);
    expect(refreshesPerFrame(0)).toBe(1);
  });

  it('holds both for as long, at 60, 120 and 144 a second: no slow pulse', () => {
    for (const [hz, each] of [[60, 1], [120, 2], [144, 3]]) {
      const { out, rate } = turns(300, 1000 / hz), h = held(out).slice(3, -1);
      expect(new Set(h), `${hz} Hz`).toEqual(new Set([each]));
      expect(rate).toBeCloseTo(hz / each, 1);
    }
  });

  it('goes on in turn after refreshes that were missed, and measures none while the window was hidden', () => {
    const { out, rate } = turns(200, 1000 / 120, [80, 81, 120]);
    expect(new Set(held(out).slice(3, -1))).toEqual(new Set([2]));
    expect(rate).toBeCloseTo(60, 1);
    const clock = interlaceClock();
    for (let i = 0; i < 40; i++) clock(i * 1000 / 60);
    expect(clock(90_000).rate).toBeCloseTo(60, 1);
  });
});
