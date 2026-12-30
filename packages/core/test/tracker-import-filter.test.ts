/* The kinds of filter that frames of a note have of their own, in an imported tune's steps (tracker/import-filter.ts). */
import { describe, expect, it } from 'vitest';
import { FILTER_LOOK, trkFilteredSteps, trkFilterFrames, trkFilterKinds } from '../src/tracker/import-filter';
import { newInstrument, STEPS_MAX, trkStepFilter, type TrkInstrument, type TrkStep } from '../src/tracker/song';

const step = (frames: number, wave: number, pitch = 0): TrkStep => ({ frames, wave, pitch, abs: false });
const ins = (steps: TrkStep[], stepLoop = -1, test = false): TrkInstrument => { const i = newInstrument(); return { ...i, steps, stepLoop, test, filter: { ...i.filter, use: 'own' } }; };
/** what the steps play in each frame of a note: waveform, pitch and the filter's kind; the frame of the test bit is the first step's too */
function played(i: TrkInstrument, frames: number): string[] {
  const out: string[] = [], say = (s: TrkStep) => out.push(`${s.wave.toString(16)} ${s.pitch}/${trkStepFilter(i, s)}`);
  let k = 0, left = i.steps[0].frames;
  if (i.test) say(i.steps[0]);
  while (out.length < frames) {
    if (!left) { if (k + 1 < i.steps.length) k++; else if (i.stepLoop >= 0) k = i.stepLoop; left = i.steps[k].frames; }
    say(i.steps[k]);
    if (left && (k + 1 < i.steps.length || i.stepLoop >= 0)) left--;
  }
  return out;
}
/** the same with these kinds. (The frame of the test bit has the first step's: nothing is heard in it.) */
const withKinds = (i: TrkInstrument, frames: number, kinds: number[]) => played(i, frames).map((x, t) => x.replace(/\/.*/, `/${kinds[i.test && !t ? 1 : t] ?? 0}`));

describe('a filter of their own for some frames of a note', () => {
  it('cuts the steps there, and leaves what they play as it was', () => {
    const cases: [string, TrkInstrument, number[]][] = [
      ['a held step', ins([step(1, 0x41)]), [0, 2]],
      ['the first frame', ins([step(1, 0x81, 12), step(1, 0x41)]), [2]],
      ['a step in its middle', ins([step(6, 0x81), step(1, 0x41)]), [0, 0, 2, 2]],
      ['with the test bit', ins([step(1, 0x81), step(3, 0x41), step(1, 0x40)], -1, true), [0, 0, 4]],
      ['the frame of the test bit', ins([step(2, 0x81), step(1, 0x41)], -1, true), [1, 0, 0]],
      ['steps that go round', ins([step(1, 0x41), step(1, 0x41, 4), step(1, 0x41, 7)], 0), [0, 2]],
      ['a later round of them', ins([step(1, 0x81), step(1, 0x41, 4), step(2, 0x41, 7)], 1), [0, 0, 0, 0, 2, 0, 0, 3]],
      ['the end of a round', ins([step(1, 0x41), step(1, 0x41, 4), step(1, 0x41, 7)], 0), [0, 0, 2]],
      ['before the round', ins([step(4, 0x81), step(1, 0x41, 4), step(1, 0x41, 7)], 1), [0, 2]],
      ['one step that goes round', ins([step(2, 0x41)], 0), [0, 2, 0, 2]],
    ];
    for (const [name, i, kinds] of cases) {
      const made = trkFilteredSteps(i, kinds);
      expect(made, name).not.toBeNull();
      expect(played({ ...i, ...made! }, 60), name).toEqual(withKinds(i, 60, kinds));
      expect(made!.steps.every(s => s.frames > 0) && made!.stepLoop < made!.steps.length, name).toBe(true);
    }
  });

  it('does so for any steps', () => {
    let a = 1;
    const n = (lo: number, hi: number) => { a = (Math.imul(a, 1103515245) + 12345) >>> 0; return lo + ((a >>> 8) % (hi - lo + 1)); };
    let done = 0;
    for (let k = 0; k < 3000; k++) {
      const steps = Array.from({ length: n(1, 6) }, () => step(n(1, 5), [0x41, 0x81, 0x11][n(0, 2)], n(0, 3))), i = ins(steps, n(-1, steps.length - 1), n(0, 1) === 1), kinds = Array.from({ length: n(1, 20) }, () => (n(0, 2) ? 0 : n(1, 7)));
      const made = trkFilteredSteps(i, kinds);
      if (!made) continue;
      done++;
      expect(played({ ...i, ...made }, 80), JSON.stringify({ i: i.steps, loop: i.stepLoop, test: i.test, kinds })).toEqual(withKinds(i, 80, kinds));
    }
    expect(done).toBeGreaterThan(2500);
  });

  it('is left out when there is no room for the steps', () => {
    const kinds = Array.from({ length: FILTER_LOOK }, (_x, t) => (t % 2 ? 2 : 1));
    expect(trkFilteredSteps(ins([step(254, 0x41)]), kinds)?.steps.length ?? 0).toBeLessThanOrEqual(STEPS_MAX);
    const many = Array.from({ length: STEPS_MAX }, (_x, k) => step(3, 0x41, k % 40));
    expect(trkFilteredSteps(ins(many), [0, 2])).toBeNull();
  });

  it('is what most of the notes have in a frame, and nothing where little is gained', () => {
    const f = trkFilterFrames(8);
    f[1].gain[2] = 9; f[1].right[1] = 2; // nine notes with band pass, two with the low pass there is
    f[2].gain[2] = 4; f[2].right[1] = 30; // four of 34
    f[4].right[1] = 30;
    expect(trkFilterKinds(f)).toEqual([-1, 2]);
    const few = trkFilterFrames(8); few[1].gain[2] = 2;
    expect(trkFilterKinds(few)).toBeNull();
    expect(trkFilterKinds(trkFilterFrames(8))).toBeNull();
  });

  it('goes on in a frame of the same step in which nothing is heard, and not into another step', () => {
    expect(trkFilteredSteps(ins([step(1, 0x11), step(4, 0x81), step(1, 0x41)]), [0, 2, -1, 2])!.steps).toEqual([step(1, 0x11), { ...step(3, 0x81), filter: 2 }, step(1, 0x81), step(1, 0x41)]);
    expect(trkFilteredSteps(ins([step(1, 0x81), step(3, 0), step(1, 0x81)]), [2, -1, -1, -1, 2])!.steps).toEqual([{ ...step(1, 0x81), filter: 2 }, step(3, 0), { ...step(1, 0x81), filter: 2 }, step(1, 0x81)]);
  });
});
