/* The sound of the whole C64 (spec 13.2m): a program's writes to the SID heard as it runs, the samples taken a frame
 * at a time as a debugger does, the machine the same with the sound and without, and the sound after the machine is
 * set back in time. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();
const RATE = 48_000;

/** a sawtooth at 440 Hz, and after 25 jiffies (0.42 s) at 880 Hz */
const TUNE = `BasicUpstart2(start)
start:
  lda #$0f
  sta $d418
  lda #$45
  sta $d400
  lda #$1d
  sta $d401
  lda #$00
  sta $d405
  lda #$f0
  sta $d406
  lda #$21
  sta $d404
  lda #0
  sta $a2
!wait:
  lda $a2
  cmp #25
  bne !wait-
  lda #$8a
  sta $d400
  lda #$3a
  sta $d401
!loop:
  jmp !loop-
`;

/** the times a second the samples go from under their middle to over it */
function pitch(x: Float32Array): number {
  let mean = 0; for (const v of x) mean += v; mean /= x.length;
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < mean && x[i] >= mean) n++;
  return n * RATE / x.length;
}
/** the machine run on for `seconds` a frame at a time, the sound taken after each: all of it */
function play(m: AsmC64, seconds: number): Float32Array {
  const parts: Float32Array[] = [];
  for (const until = m.cycles + Math.round(seconds * PAL_CLOCK); m.cycles < until;) {
    m.runFor(Math.min(FRAME_CYCLES, until - m.cycles), null);
    const s = m.takeSound();
    if (s) parts.push(s);
  }
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

describe.skipIf(!roms)('the sound of the whole C64', () => {
  const c = checkAsm({ 'main.asm': TUNE }, 'main.asm', 'kickass');
  const mk = () => new AsmC64(c, { roms: roms! });

  it('makes no sound until it is asked for, then the program\'s notes at their pitch, a frame\'s samples at a time', () => {
    expect(c.problems).toEqual([]);
    const m = mk();
    expect(m.soundModel).toBeNull();
    expect(m.takeSound()).toBeNull();
    m.runFor(FRAME_CYCLES, null);
    expect(m.takeSound()).toBeNull();

    m.sound({ rate: RATE, model: 6581 });
    expect(m.soundModel).toBe(6581);
    // (the first asked for: the time before it was not heard)
    expect(m.takeSound()).toEqual(new Float32Array(0));
    const first = play(m, 0.3);
    expect(Math.abs(first.length - 0.3 * RATE)).toBeLessThanOrEqual(2);
    expect(pitch(first.subarray(RATE / 10))).toBeCloseTo(440, -0.7);
    expect(Math.max(...first)).toBeGreaterThan(0.1);
    // the note it changes to
    play(m, 0.2);
    const second = play(m, 0.3);
    expect(pitch(second)).toBeCloseTo(880, -0.7);
    // the model changed as it plays: the same chip goes on
    m.sound({ rate: RATE, model: 8580 });
    expect(m.soundModel).toBe(8580);
    expect(pitch(play(m, 0.25).subarray(RATE / 20))).toBeCloseTo(880, -1);
    // off: nothing more
    m.sound(null);
    m.runFor(FRAME_CYCLES, null);
    expect(m.takeSound()).toBeNull();
  });

  it('a sound asked for in the middle of a tune starts from the registers as they are', () => {
    const m = mk();
    m.runFor(Math.round(0.2 * PAL_CLOCK), null);
    m.sound({ rate: RATE });
    m.takeSound();
    const x = play(m, 0.2);
    expect(pitch(x.subarray(RATE / 20))).toBeCloseTo(440, -1);
  });

  it('time that is not heard (stepped, another speed) makes no samples, and the chip keeps up with the registers', () => {
    const m = mk();
    m.sound({ rate: RATE });
    expect(m.takeSound(false)).toBeNull();
    m.runFor(Math.round(0.7 * PAL_CLOCK), null);
    expect(m.takeSound(false)).toBeNull();
    // heard from here: nothing of the 0.7 s gone, and the note is the one the program has changed to
    expect(m.takeSound()).toEqual(new Float32Array(0));
    const x = play(m, 0.2);
    expect(Math.abs(x.length - 0.2 * RATE)).toBeLessThanOrEqual(2);
    expect(pitch(x.subarray(RATE / 20))).toBeCloseTo(880, -1);
  });

  it('the machine runs the same with the sound and without', () => {
    const a = mk(), b = mk();
    b.sound({ rate: RATE });
    b.takeSound();
    for (let f = 0; f < 40; f++) { a.runFor(FRAME_CYCLES, null); b.runFor(FRAME_CYCLES, null); b.takeSound(); }
    expect([b.cycles, b.cpu.pc, b.m.icount]).toEqual([a.cycles, a.cpu.pc, a.m.icount]);
    expect(Buffer.from(b.m.ram).equals(Buffer.from(a.m.ram))).toBe(true);
    expect([...b.m.sidRegs]).toEqual([...a.m.sidRegs]);
  });

  it('set back in time, it sounds as the machine was then', () => {
    const m = mk();
    m.keepPast(true);
    m.sound({ rate: RATE });
    m.takeSound();
    const from = m.cycles;
    const all = play(m, 1);
    expect(pitch(all.subarray(RATE * 0.7))).toBeCloseTo(880, -0.7);
    // back to 0.1 s in, where the first note plays
    const back = m.goTo(Math.round(0.1 * PAL_CLOCK));
    expect(back).not.toBeNull();
    expect(m.cycles).toBeLessThan(from + Math.round(0.11 * PAL_CLOCK));
    const again = play(m, 0.25);
    expect(Math.abs(again.length - 0.25 * RATE)).toBeLessThanOrEqual(2);
    expect(pitch(again.subarray(RATE / 20))).toBeCloseTo(440, -1);
    // and on into the second note again, as the first time
    play(m, 0.2);
    expect(pitch(play(m, 0.3))).toBeCloseTo(880, -0.7);
    // a step back and steps on: no samples pile up meanwhile for the run that goes on after them
    expect(m.stepBack(3)).toBe(3);
    for (let k = 0; k < 3; k++) m.step();
    m.takeSound(false);
    expect(m.takeSound()).toEqual(new Float32Array(0));
  });
});
