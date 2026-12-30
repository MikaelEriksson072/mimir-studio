/* The kinds of filter that a tune which is listened to has for some frames of a note only (spec 10.10): a drum that is
 * heard for a frame through band pass over a bass with low pass. A row's command says what the filter lets through for as
 * long as nothing else does, and an instrument for all of a note; a step says it for its own frames.
 */
import { STEP_FRAMES_MAX, STEPS_MAX, type TrkInstrument, type TrkStep } from './song';

/** the frames of a note that are looked at */
export const FILTER_LOOK = 48;
/** what a frame that sounds through the filter in some notes is worth: so many more right than wrong */
const LEAST = 3;

/** What the filter has let through in one frame of an instrument's notes: how often the tune has had each kind there where
 *  the song had another one (`gain`), and how often the song was right (`right`, by the tune's kind). */
export interface TrkFilterFrame { gain: Float64Array; right: Float64Array }
export const trkFilterFrames = (n = FILTER_LOOK): TrkFilterFrame[] => Array.from({ length: n }, () => ({ gain: new Float64Array(8), right: new Float64Array(8) }));

/** The kind each frame of an instrument should have of its own, 0: none, -1: nothing is heard there. null: there is nothing
 *  to gain. */
export function trkFilterKinds(frames: readonly TrkFilterFrame[]): number[] | null {
  let sum = 0;
  const kinds = frames.map(f => {
    if (!f.gain.some(x => x) && !f.right.some(x => x)) return -1;
    // (one of its own is as wrong for the notes whose kind is another, and were right without it)
    const all = f.right.reduce((a, b) => a + b, 0);
    let kind = 0, most = 0;
    for (let m = 1; m < 8; m++) { const x = f.gain[m] - (all - f.right[m]); if (x > most) { most = x; kind = m; } }
    sum += most;
    return kind;
  });
  if (sum < LEAST) return null;
  while (kinds[kinds.length - 1] <= 0) kinds.pop();
  return kinds;
}

/** An instrument's steps cut where the kind of its frames changes. Steps that go round are written out as far as the kinds
 *  go, and then go round as they did. null: there is no room for that. */
export function trkFilteredSteps(i: Pick<TrkInstrument, 'test' | 'steps' | 'stepLoop'>, kinds: readonly number[]): Pick<TrkInstrument, 'steps' | 'stepLoop'> | null {
  const { steps, stepLoop } = i, out: TrkStep[] = [], end = steps.length - 1;
  // (the frame with the test bit is the first step's too, before its own)
  let k = 0, left = steps[0].frames, round = false;
  for (let t = i.test ? 1 : 0; t < kinds.length; t++) {
    if (!left) { if (k < end) k++; else if (stepLoop >= 0) { k = stepLoop; round = true; } left = steps[k].frames; }
    const held = k === end && stepLoop < 0, { filter: _, ...bare } = steps[k], last = out[out.length - 1];
    // (a frame in which nothing is heard goes with the one before it in its step: a step less)
    const kind = kinds[t] >= 0 ? kinds[t] : left < steps[k].frames ? last?.filter ?? 0 : 0;
    if (last && (last.filter ?? 0) === kind && last.wave === bare.wave && last.pitch === bare.pitch && last.abs === bare.abs && last.frames < STEP_FRAMES_MAX) last.frames++;
    else out.push({ ...bare, frames: 1, ...(kind ? { filter: kind } : {}) });
    if (!held) left--;
  }
  const rest = [...(left ? [{ ...steps[k], frames: left }] : []), ...steps.slice(k + 1)], into = stepLoop >= 0 && (round || stepLoop <= k);
  // (a round that has begun is written to its end, and once more by itself: that one goes round. The steps that do are
  // the last ones either way)
  const all = [...out, ...rest, ...(into ? steps.slice(stepLoop) : [])];
  return all.length > STEPS_MAX ? null : { steps: all, stepLoop: stepLoop < 0 ? -1 : all.length - (end + 1 - stepLoop) };
}
