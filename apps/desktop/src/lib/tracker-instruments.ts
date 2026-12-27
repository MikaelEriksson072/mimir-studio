/* SidTracker's list of instruments (spec 10.10): the small picture of what an instrument sounds like, and which of them
 * sound now. The picture is not a measurement: it is the instrument's steps as the waveforms they have, one after the
 * other under its envelope, so that a drum, a chord, a soft pad and a sharp lead are told apart at a glance. Pure. */
import { curveAt, trkChannels, WAVE, type TrkInstrument, type TrkSample, type TrkSong } from '@mimir/core';
import { sampleHeight, samplePeaks } from './tracker-samples';

/** the waveforms a step has, by name (for what is said of an instrument) */
export function waveName(wave: number): string {
  const w = [wave & WAVE.tri && 'triangle', wave & WAVE.saw && 'sawtooth', wave & WAVE.pulse && 'pulse', wave & WAVE.noise && 'noise'].filter(Boolean).join(' and ');
  return `${w || 'no waveform'}${wave & WAVE.sync ? ', synchronised' : ''}${wave & WAVE.ring ? ', ring modulated' : ''}`;
}
/** an instrument in a few words: its waveforms, and whether it goes through the filter */
export function instrumentWords(i: TrkInstrument): string {
  const names = [...new Set(i.steps.map(s => waveName(s.wave)))];
  return `${names.slice(0, 3).join(', then ')}${names.length > 3 ? ' and more' : ''}${i.filter.use === 'off' ? '' : ', through the filter'}`;
}

/** a cycle's height at a phase of 0-1, for the waveforms drawn; two together are the lower of them, as on the SID */
function cycle(wave: number, phase: number, duty: number, x: number): number {
  if (wave & WAVE.test || !(wave & 0xf0)) return 0;
  // (noise: the same each time it is drawn)
  if (wave & WAVE.noise) { const n = Math.sin((Math.floor(x / 1.1) + 1) * 127.1) * 43758.5453; return (n - Math.floor(n)) * 2 - 1; }
  let v = 1;
  if (wave & WAVE.tri) v = Math.min(v, phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4);
  if (wave & WAVE.saw) v = Math.min(v, phase * 2 - 1);
  if (wave & WAVE.pulse) v = Math.min(v, phase < duty ? 1 : -1);
  return v;
}
/** the envelope at a place of the picture, 0-1 of its width: attack, decay, the held part, and the release at the end */
export function pictureEnvelope(ad: number, sr: number, u: number): number {
  const s = (sr >> 4) / 15, a = (ad >> 4) / 15 * 0.4, d = (0.1 + (ad & 15) / 15 * 0.5) * (s < 0.05 ? 1.6 : 1), r = 0.06 + (sr & 15) / 15 * 0.3;
  const held = (x: number) => (a > 0 && x < a ? x / a : s + (1 - s) * Math.exp(-(x - a) / d * 4));
  const off = 1 - r;
  if (u < off || s < 0.05) return held(u);
  return held(off) * Math.max(0, 1 - (u - off) / r) ** 1.6;
}
/** The picture of an instrument, `w` by `h`: an SVG path. (What is quiet is drawn larger than it is, as the ear has it:
 *  the fall of a drum is seen.) */
export function instrumentPath(i: TrkInstrument, w: number, h: number): string {
  const mid = h / 2, top = mid - 1, once = i.stepLoop < 0, way = once && i.bend.points.some(p => p.v) ? i.bend.points[i.bend.points.length - 1].t : 0;
  // (the steps, or the way the pitch curve goes over them, take some two thirds of the width when they are played once,
  // else they go round; none is thinner than a line can show)
  const frames = Math.max(way, i.steps.reduce((n, s) => n + s.frames, 0)), px = Math.max(2.4, Math.min(8, w * (once ? 0.65 : 0.5) / frames));
  let n = 0, left = i.steps[0].frames * px, phase = 0, out = '', was = Infinity;
  const STEP = 0.5;
  for (let x = 0; x <= w; x += STEP) {
    while (left <= 0) {
      if (n + 1 < i.steps.length) n++; else if (once) { left = Infinity; break; } else n = i.stepLoop;
      left = Math.min(i.steps[n].frames, once ? 12 : 6) * px;
      phase = 0;
    }
    if (once && n === i.steps.length - 1) left = Infinity;
    const s = i.steps[n], semis = (s.abs ? s.pitch - 48 : s.pitch) + curveAt(i.bend, x / px) / 32, period = Math.max(3.2, Math.min(16, 8 * Math.pow(2, -semis / 24)));
    const duty = Math.max(0.12, Math.min(0.88, curveAt(i.pulse, x / px) / 4096));
    const y = mid - cycle(s.wave, phase % 1, duty, x) * top * Math.max(0, pictureEnvelope(i.ad, i.sr, x / w)) ** 0.55, t = Math.round(y * 10) / 10;
    if (t !== was || x + STEP > w) out += `${out ? 'L' : 'M'}${Math.round(x * 10) / 10} ${t}`;
    was = t; phase += STEP / period; left -= STEP;
  }
  return out;
}
/** The picture of a sample: the part that is played, filled. */
export function samplePath(s: TrkSample, w: number, h: number): string {
  const n = Math.max(1, Math.floor(w)), { lo, hi } = samplePeaks(s.pcm, s.from, s.to, n), mid = h / 2;
  const y = (v: number) => Math.round((mid - Math.max(-1, Math.min(1, sampleHeight(v, s.gain))) * (mid - 0.5)) * 10) / 10;
  let up = '', down = '';
  for (let i = 0; i < n; i++) { up += `${i ? 'L' : 'M'}${i} ${Math.min(mid - 0.4, y(hi[i]))}`; down = `L${i} ${Math.max(mid + 0.4, y(lo[i]))}${down}`; }
  return `${up}${down}Z`;
}

/** what of `now` tells which sounds are heard */
export interface Heard { levels: number[]; places: ({ pattern: number; row: number } | null)[]; hand: number[]; sampleOf: number }
/** The voice each instrument that sounds is on (its number from 1): what is played by hand, else the last one the
 *  voice's pattern names at its place or before it (a pattern goes round, so on from its end). */
export function soundingInstruments(song: TrkSong, now: Heard): Map<number, number> {
  const out = new Map<number, number>(), voices = trkChannels(song) - 1;
  for (let v = 0; v < voices; v++) {
    if (!now.levels[v]) continue;
    let ins = now.hand[v] ?? 0;
    const at = now.places[v], rows = at && song.patterns[at.pattern]?.rows;
    if (!ins && at && rows) for (let k = 0; k < rows.length && !ins; k++) ins = rows[(at.row - k + rows.length) % rows.length].ins;
    if (ins && !out.has(ins)) out.set(ins, v);
  }
  return out;
}

// ---- several marked --------------------------------------------------------------------------------------------------
/** the numbers from `a` to `b`, whichever is the first */
export const numbersTo = (a: number, b: number): number[] => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);
/** `marks` with `n` put in it or taken out. The first one is marked with the one that is picked, as a list of files has
 *  it; what is left alone, or nothing, is no mark. */
export function markToggled(marks: readonly number[], picked: number, n: number): number[] {
  const was = marks.length ? marks : [picked], to = was.includes(n) ? was.filter(x => x !== n) : [...was, n];
  return to.length > 1 ? to.sort((a, b) => a - b) : [];
}
/** The marks (numbers from 1) after the list has changed: each goes with its instrument where that has moved, one that
 *  was only changed keeps its number, and one that is gone has none. */
export function marksIn<T>(was: readonly T[], now: readonly T[], marks: readonly number[]): readonly number[] {
  if (was === now || !marks.length) return marks;
  // (another song has none of them, however many it has)
  const same = was.length === now.length && now.some(x => was.includes(x));
  const to = marks.map(n => { const at = now.indexOf(was[n - 1]); return at >= 0 ? at + 1 : same && !was.includes(now[n - 1]) ? n : 0; }).filter(n => n > 0);
  return to.length > 1 ? to.sort((a, b) => a - b) : [];
}
