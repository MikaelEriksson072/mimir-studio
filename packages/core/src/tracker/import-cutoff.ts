/* The filter cutoffs of a tune that is listened to (spec 10.10): a curve for each instrument that goes through the filter. How
 * far one cutoff is from another is what is heard of it, in octaves: the lower it is the less it takes to move it by one, and
 * the 6581 has them on a bent curve.
 */
import { cutoffHz, type SidModel } from '../c64/sid-chip';
import { trkFill, trkFitted, trkLine, trkRounds, type TrkMeasure } from './import-curve';
import { trkLate, type TrkHeardNote, type TrkVoiceTrace } from './import-voice';
import { CUTOFF_MAX, type TrkCurve } from './song';

/** what a handle costs, in frames that sound quite otherwise: this many, or this share of all the instrument is heard in */
const EACH = 0.3, EACH_SHARE = 0.0005;
/** below the lowest notes one cutoff is as another, Hz */
const LOWEST = 30;

/** a chip's cutoffs in octaves, and how many steps of the register an eighth of one is at each */
interface Heard { octave: Float32Array; eighth: Float32Array }
const chips = new Map<SidModel, Heard>();
function heardOf(model: SidModel): Heard {
  let h = chips.get(model);
  if (!h) {
    const octave = Float32Array.from({ length: CUTOFF_MAX + 1 }, (_, c) => Math.log2(Math.max(LOWEST, cutoffHz(c, model))));
    const eighth = octave.map((_, c) => { const a = Math.max(0, c - 1), b = Math.min(CUTOFF_MAX, c + 1), up = (octave[b] - octave[a]) / (b - a); return Math.min(64, 0.125 / Math.max(1e-4, up)); });
    chips.set(model, h = { octave, eighth });
  }
  return h;
}
/** How far a cutoff is heard to be from another, 0 as it is, to 2. */
export function trkCutoffsApart(y: number, z: number, model: SidModel): number { return apartBy(heardOf(model).octave, y, z); }
function apartBy(octave: Float32Array, y: number, z: number): number { const d = Math.abs(octave[Math.round(y)] - octave[Math.round(z)]); return Math.min(2, d * d / (d + 0.1)); }
function measure({ octave, eighth }: Heard): TrkMeasure {
  const apart = (y: number, z: number) => apartBy(octave, y, z), units = (y: number, near: number) => near * 8 * eighth[Math.round(y)];
  return { slack: () => 0, cost: apart, apart, far: (y, z) => Math.abs(octave[Math.round(y)] - octave[Math.round(z)]), units, least: 0.05, out: (y, _, near) => units(y, near), low: 0, high: CUTOFF_MAX, value: Math.round };
}

/** the frames of a note that are looked at */
const LOOK = 3000;
/** the first frame of the notes has a cutoff of its own when it is the same in this share of them, for all that was before */
const FIRST = 0.8;
/** The curve through the cutoffs of an instrument's notes, where something is heard through the filter: also another voice,
 *  for they share it. `of` has the cutoffs of a note's SID. */
export function trkCutoffOf(notes: readonly TrkHeardNote[], voices: readonly TrkVoiceTrace[], of: (n: TrkHeardNote) => Uint16Array, model: SidModel): TrkCurve {
  const through = (n: TrkHeardNote, t: number) => { const a = n.voice - n.voice % 3; for (let v = a; v < Math.min(a + 3, voices.length); v++) if (voices[v].route[t] && voices[v].level[t]) return true; return false; };
  const l = trkLine(Math.min(LOOK, Math.max(...notes.map(n => n.len)))), heard = heardOf(model), m = measure(heard), { octave } = heard;
  let all = 0;
  // (a middle between two of them is neither)
  const middle = (v: number[]): number => v.sort((a, b) => a - b)[v.length >> 1];
  for (let t = 0; t < l.y.length; t++) {
    const at = notes.filter(n => t < n.len && through(n, n.from + t));
    if (!at.length) continue;
    l.w[t] = at.length; l.y[t] = middle(at.map(n => trkLate(of(n), n, t))); all += at.length;
    // (what the filter still has from the note before is no part of this one, unless the notes before all leave it there:
    // a drum that opens the filter a frame after it starts, and has closed it when the next one does)
    if (!t) { const own = at.map(n => of(n)[n.from]), y = middle(own); if (own.filter(x => apartBy(octave, x, y) < 0.15).length >= own.length * FIRST) l.y[0] = y; }
  }
  if (!all) { l.w[0] = 1; l.y[0] = trkLate(of(notes[0]), notes[0], 0); }
  trkFill(l);
  const each = Math.max(EACH, all * EACH_SHARE);
  return trkFitted(l, each, m, (x, last) => {
    // (how near the frames of two rounds are: a swing that turns between two frames may do so in the one or the other)
    let moved = 0, c = 0, lo = Infinity, hi = -Infinity;
    for (let t = 0; t <= last; t++) if (x.w[t]) { const o = octave[x.y[t]]; lo = Math.min(lo, o); hi = Math.max(hi, o); if (t && x.w[t - 1] && x.y[t] !== x.y[t - 1]) { moved += Math.abs(o - octave[x.y[t - 1]]); c++; } }
    return hi - lo < 0.1 ? [] : trkRounds(x, last, each, Math.max(0.1, (hi - lo) * 0.06, c ? Math.min(0.5, moved / c * 1.2) : 0), m);
  }).curve;
}
