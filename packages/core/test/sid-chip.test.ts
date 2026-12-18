/* The SID as it sounds (spec 13.2m): what the chip's samples are, measured as one would with an oscilloscope and a
 * stopwatch: how many, a note's pitch, the envelope's times (the data sheet's), the pulse's width, the filter, the
 * volume register as a sample player, hard sync. */
import { describe, expect, it } from 'vitest';
import { SidChip, sidModel, type SidModel } from '../src/c64/sid-chip';

const CLOCK = 985_248, RATE = 48_000;

/** a chip with the volume up and its registers written at cycle 0 */
function chip(regs: Record<number, number>, model: SidModel = 8580): SidChip {
  const s = new SidChip({ rate: RATE, model });
  s.set(0x18, 0x0f);
  for (const [r, v] of Object.entries(regs)) s.set(Number(r), v);
  return s;
}
/** the samples of `seconds` from where it stands */
function hear(s: SidChip, seconds: number): Float32Array {
  s.run(s.at + Math.round(seconds * CLOCK));
  return s.take();
}
const rms = (x: Float32Array, from = 0): number => { let q = 0; for (let i = from; i < x.length; i++) q += x[i] * x[i]; return Math.sqrt(q / Math.max(1, x.length - from)); };
/** the times a second the samples go from under their middle to over it */
function pitch(x: Float32Array): number {
  let mean = 0; for (const v of x) mean += v; mean /= x.length;
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < mean && x[i] >= mean) n++;
  return n * RATE / x.length;
}
/** a voice's registers: frequency, pulse width, control, attack/decay, sustain/release */
const voice = (i: number, freq: number, ctrl: number, ad = 0x00, sr = 0xf0, pw = 0x800): Record<number, number> => ({
  [i * 7]: freq & 0xff, [i * 7 + 1]: freq >> 8, [i * 7 + 2]: pw & 0xff, [i * 7 + 3]: pw >> 8, [i * 7 + 5]: ad, [i * 7 + 6]: sr, [i * 7 + 4]: ctrl,
});
/** the register value of a frequency in Hz */
const hz = (f: number): number => Math.round(f * 16777216 / CLOCK);

describe('the SID as it sounds', () => {
  it('makes the output\'s samples for the C64\'s time gone, whatever parts it is run in', () => {
    const whole = chip(voice(0, hz(440), 0x21)), parts = chip(voice(0, hz(440), 0x21));
    whole.run(CLOCK);
    for (let at = 0, k = 1; at < CLOCK; k++) { at = Math.min(CLOCK, at + 1 + (k * 7919) % 613); parts.run(at); }
    const a = whole.take(), b = parts.take();
    expect(Math.abs(a.length - RATE)).toBeLessThanOrEqual(1);
    expect(b.length).toBe(a.length);
    expect([...b]).toEqual([...a]);
    // (taken: none left; time that stands still makes none)
    expect(whole.take().length).toBe(0);
    whole.run(whole.at);
    expect(whole.take().length).toBe(0);
  });

  it('plays a note at the pitch of its frequency register: sawtooth, triangle and pulse', () => {
    for (const [ctrl, f] of [[0x21, 440], [0x11, 261.6], [0x41, 1000], [0x21, 55], [0x41, 3520]] as const) {
      const x = hear(chip(voice(1, hz(f), ctrl)), 2);
      expect(pitch(x.subarray(RATE >> 1)), `$${ctrl.toString(16)} at ${f} Hz`).toBeCloseTo(f, f < 100 ? 0 : -0.5);
      expect(rms(x, RATE >> 1)).toBeGreaterThan(0.1);
    }
  });

  it('is silent with the volume at 0, with no gate, and with the test bit held', () => {
    expect(rms(hear(chip({ ...voice(0, hz(440), 0x21), 0x18: 0x00 }), 0.5))).toBe(0);
    expect(rms(hear(chip(voice(0, hz(440), 0x20)), 0.5))).toBeLessThan(1e-6);
    // (the test bit: the oscillator stands still, so what is heard is a level, which the board's high-pass takes away)
    expect(rms(hear(chip(voice(0, hz(440), 0x29)), 0.5), RATE >> 2)).toBeLessThan(0.02);
  });

  it('the envelope takes the data sheet\'s times: attack, decay to the sustain level, release', () => {
    // attack 8 is 100 ms to the top
    const s = chip(voice(0, hz(440), 0x21, 0x80, 0xf9));
    s.run(Math.round(0.090 * CLOCK));
    expect(s.level(0)).toBeGreaterThan(200);
    expect(s.level(0)).toBeLessThan(255);
    s.run(Math.round(0.102 * CLOCK));
    expect(s.level(0)).toBe(255);
    // release 9 is 750 ms to nothing, fast at first and slower the lower it is
    const off = s.at;
    s.write(4, 0x20, off);
    s.run(off + Math.round(0.165 * CLOCK));
    expect(s.level(0)).toBeLessThan(0x5d + 4);
    expect(s.level(0)).toBeGreaterThan(0x5d - 8);
    s.run(off + Math.round(0.70 * CLOCK));
    expect(s.level(0)).toBeGreaterThan(0);
    s.run(off + Math.round(0.76 * CLOCK));
    expect(s.level(0)).toBe(0);
    s.run(off + CLOCK);
    expect(s.level(0)).toBe(0);
    // attack 0 (2 ms), decay 0 (6 ms) down to sustain 8, where it stays
    const d = chip(voice(2, hz(440), 0x21, 0x00, 0x80));
    d.run(Math.round(0.0024 * CLOCK));
    expect(d.level(2)).toBeGreaterThan(0x88);
    d.run(Math.round(0.02 * CLOCK));
    expect(d.level(2)).toBe(0x88);
    d.run(CLOCK);
    expect(d.level(2)).toBe(0x88);
    // (the gate on again from where the release has got to: up from there)
    d.write(18, 0x20, d.at);
    d.run(d.at + 2000);
    const low = d.level(2);
    expect(low).toBeLessThan(0x88);
    d.write(18, 0x21, d.at);
    d.run(d.at + 30);
    expect(d.level(2)).toBeGreaterThan(low);
  });

  it('a pulse is high for the share of the time its width says', () => {
    for (const [pw, high] of [[0x800, 0.5], [0x400, 0.75], [0xc00, 0.25]] as const) {
      const x = hear(chip(voice(0, hz(200), 0x41, 0x00, 0xf0, pw)), 1).subarray(RATE >> 1);
      let mid = 0, n = 0;
      const top = Math.max(...x), bottom = Math.min(...x);
      mid = (top + bottom) / 2;
      for (const v of x) if (v > mid) n++;
      expect(n / x.length, `width $${pw.toString(16)}`).toBeCloseTo(high, 1);
    }
  });

  it('noise is not a tone: no two stretches of it are alike', () => {
    const x = hear(chip(voice(0, hz(3800), 0x81)), 1).subarray(RATE >> 1);
    expect(rms(x)).toBeGreaterThan(0.05);
    for (const lag of [37, 100, 480, 2400]) {
      let same = 0, all = 0;
      for (let i = 0; i + lag < x.length; i++) { same += x[i] * x[i + lag]; all += x[i] * x[i]; }
      expect(Math.abs(same / all), `lag ${lag}`).toBeLessThan(0.15);
    }
  });

  it('the filter: a low-pass takes a high note away, a high-pass a low one, and a voice not routed is left alone', () => {
    for (const model of [6581, 8580] as const) {
      const cutoff = (v: number) => ({ 0x15: v & 7, 0x16: v >> 3 });
      const plain = rms(hear(chip(voice(0, hz(3000), 0x21), model), 0.5), RATE >> 2);
      const low = rms(hear(chip({ ...voice(0, hz(3000), 0x21), ...cutoff(model === 6581 ? 0x100 : 0x40), 0x17: 0x01, 0x18: 0x1f }, model), 0.5), RATE >> 2);
      const past = rms(hear(chip({ ...voice(0, hz(3000), 0x21), ...cutoff(0x40), 0x17: 0x02, 0x18: 0x1f }, model), 0.5), RATE >> 2);
      expect(low, `${model} low-pass`).toBeLessThan(plain / 5);
      expect(past, `${model} not routed`).toBeCloseTo(plain, 2);
      const deep = rms(hear(chip(voice(0, hz(110), 0x11), model), 0.5), RATE >> 2);
      const high = rms(hear(chip({ ...voice(0, hz(110), 0x11), ...cutoff(0x7ff), 0x17: 0x01, 0x18: 0x4f }, model), 0.5), RATE >> 2);
      expect(high, `${model} high-pass`).toBeLessThan(deep / 5);
      // (open, a low-pass lets the note through)
      const open = rms(hear(chip({ ...voice(0, hz(440), 0x21), ...cutoff(0x7ff), 0x17: 0x01, 0x18: 0x1f }, model), 0.5), RATE >> 2);
      expect(open, `${model} open`).toBeGreaterThan(rms(hear(chip(voice(0, hz(440), 0x21), model), 0.5), RATE >> 2) * 0.7);
    }
  });

  it('the resonance lifts what is at the cutoff (the 8580\'s register 111 is 1 kHz), and stays within bounds', () => {
    const at = (res: number) => rms(hear(chip({ ...voice(0, hz(1000), 0x21), 0x15: 111 & 7, 0x16: 111 >> 3, 0x17: (res << 4) | 1, 0x18: 0x2f }), 0.5), RATE >> 2);
    expect(at(15)).toBeGreaterThan(at(0) * 1.5);
    expect(Math.max(...hear(chip({ ...voice(0, hz(1000), 0x41), ...voice(1, hz(1010), 0x41), ...voice(2, hz(990), 0x41), 0x16: 0x14, 0x17: 0xf7, 0x18: 0x7f }, 6581), 1).map(Math.abs))).toBeLessThanOrEqual(1);
  });

  it('voice 3 is turned off by bit 7 of the volume register, unless it goes through the filter', () => {
    const on = rms(hear(chip(voice(2, hz(440), 0x21)), 0.3), RATE >> 3);
    expect(on).toBeGreaterThan(0.1);
    expect(rms(hear(chip({ ...voice(2, hz(440), 0x21), 0x18: 0x8f }), 0.3), RATE >> 3)).toBeLessThan(1e-6);
    expect(rms(hear(chip({ ...voice(2, hz(440), 0x21), 0x16: 0xff, 0x17: 0x04, 0x18: 0x9f }), 0.3), RATE >> 3)).toBeGreaterThan(on * 0.5);
    // (the other voices are not)
    expect(rms(hear(chip({ ...voice(0, hz(440), 0x21), 0x18: 0x8f }), 0.3), RATE >> 3)).toBeCloseTo(on, 2);
  });

  it('a sample played through the volume register is loud on a 6581 and faint on an 8580', () => {
    const digi = (model: SidModel) => {
      const s = chip({}, model);
      // (a square of 500 Hz written into the volume, no voice sounding)
      for (let k = 0; k < 500; k++) s.write(0x18, k & 1 ? 0x0f : 0x00, k * 985);
      return rms(s.take(), RATE >> 3);
    };
    const old = digi(6581), late = digi(8580);
    expect(old).toBeGreaterThan(0.3);
    expect(late).toBeLessThan(old / 3);
    expect(late).toBeGreaterThan(0);
  });

  it('hard sync: a voice starts again each time the one before it comes round, so it repeats at that voice\'s pace', () => {
    // voice 2 synced to voice 1 at 480 Hz (100 samples a round), itself at a pitch that does not fit in it
    const period = RATE / 480;
    const alike = (ctrl: number) => {
      const x = hear(chip({ ...voice(0, hz(480), 0x00), ...voice(1, hz(1130), ctrl) }), 1).subarray(RATE >> 1);
      let diff = 0, all = 0;
      for (let i = 0; i + period < x.length; i++) { diff += (x[i] - x[i + period]) ** 2; all += x[i] * x[i]; }
      return diff / all;
    };
    expect(alike(0x23)).toBeLessThan(0.05);
    expect(alike(0x21)).toBeGreaterThan(0.5);
  });

  it('ring modulation: the triangle of a voice turned over by the voice before it sounds at their sum and difference', () => {
    const plain = hear(chip({ ...voice(0, hz(300), 0x00), ...voice(1, hz(1000), 0x11) }), 1).subarray(RATE >> 1);
    const ring = hear(chip({ ...voice(0, hz(300), 0x00), ...voice(1, hz(1000), 0x15) }), 1).subarray(RATE >> 1);
    expect(pitch(plain)).toBeCloseTo(1000, -1);
    expect(Math.abs(pitch(ring) - 1000)).toBeGreaterThan(100);
  });

  it('follows a machine set back in time (sync) and makes nothing for time not heard (skip)', () => {
    const s = chip(voice(0, hz(440), 0x21));
    s.run(50_000);
    s.skip(2_000_000);
    expect(s.take().length).toBe(0);
    expect(s.at).toBe(2_000_000);
    // the registers of another time: the note is off there, the level it had falls from where it is
    const regs = new Uint8Array(0x20);
    regs[0x18] = 0x0f; regs[1] = 0x20; regs[6] = 0xf0; regs[4] = 0x20;
    const level = s.level(0);
    s.sync(regs, 100_000);
    expect(s.at).toBe(100_000);
    expect([...s.regs.subarray(0, 7)]).toEqual([0, 0x20, 0, 0, 0x20, 0, 0xf0]);
    s.run(110_000);
    expect(s.level(0)).toBeLessThan(level);
    expect(s.take().length).toBeGreaterThan(400);
    // (a time before where it stands, with no word of it: it goes on from there)
    s.run(90_000);
    expect(s.at).toBe(90_000);
  });

  it('the model kept in the settings is one of the two', () => {
    expect(sidModel(6581)).toBe(6581);
    expect(sidModel(8580)).toBe(8580);
    expect(sidModel('6581')).toBe(8580);
    expect(sidModel(undefined)).toBe(8580);
  });
});
