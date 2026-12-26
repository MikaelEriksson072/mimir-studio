/* Curves drawn through what is heard of a tune (spec 10.10): the pitch curves of the instruments (import-bend.ts), their
 * pulse widths (import-pulse.ts) and their cutoffs (import-cutoff.ts). A line has a value for each frame, and how many notes
 * say so. The curve through it is the cheapest one: a handle costs something, and a frame costs more the further off it is
 * heard to be.
 */
import { POINTS_MAX, SEGMENT_FRAMES_MAX, type TrkCurve } from './song';

/** a line through the notes of an instrument: the middle one at each frame, how many notes say so, and what is to be known of
 *  the frame: 1 where it is noise (a pitch), or what it is heard with and by how much it moves a frame (a pulse width) */
export interface TrkLine { y: Float64Array; w: Float64Array; how: Uint16Array }
/** what the values of a line are, and what it costs to have others */
export interface TrkMeasure {
  /** what is let by, or added, where a curve goes `by` a frame for so many frames; `cost` gets it */
  slack(by: number, frames: number): number;
  /** what a frame costs whose value is `y` where the curve has `z` */
  cost(y: number, z: number, how: number, slack: number): number;
  /** what one costs that is `y` where most of the rounds have `z` */
  apart(y: number, z: number, how: number): number;
  /** how far a value is from the same one of another round, and how many steps so much is at a value */
  far(y: number, z: number): number; units(y: number, near: number): number;
  /** how far a frame has to stand out of a line to be a place for a handle: the least, and in such a frame */
  least: number; out(y: number, how: number, near: number): number;
  /** the least and the most a value may be, and one of them as a handle has it */
  low: number; high: number; value(y: number): number;
}
/** Where a line may go round: from a frame, after so many, and the frame it is heard to do so to. (What comes after that,
 *  as when a tie starts the vibrato of the tune's player again, is heard in fewer and fewer notes.) */
export interface TrkRound { from: number; length: number; to: number }
export interface TrkFitted { curve: TrkCurve; cost: number }

/** the frames a handle may be at that are weighed against each other */
const PLACES_MAX = 72;

export const trkLine = (n: number): TrkLine => ({ y: new Float64Array(n), w: new Float64Array(n), how: new Uint16Array(n) });
/** the middle one of some values */
export const trkMiddle = (a: readonly number[]): number => { const s = a.slice().sort((x, y) => x - y); return s.length & 1 ? s[s.length >> 1] : (s[s.length >> 1] + s[(s.length >> 1) - 1]) / 2; };
/** frames nothing is known of lie between those beside them */
export function trkFill(l: TrkLine): TrkLine {
  let was = -1;
  for (let t = 0; t < l.y.length; t++) if (l.w[t]) { for (let i = was + 1; i < t; i++) l.y[i] = was < 0 ? l.y[t] : l.y[was] + (l.y[t] - l.y[was]) * (i - was) / (t - was); was = t; }
  for (let i = was + 1; i < l.y.length; i++) l.y[i] = was < 0 ? 0 : l.y[was];
  return l;
}

/** The frames a handle may be at: those that stand out of the line between the ones beside them. In a long line with much
 *  in it they stand out more. */
function places(l: TrkLine, a: number, b: number, end: number, m: TrkMeasure): number[] {
  const value = (t: number) => (t === b ? end : l.y[t]);
  for (let near = m.least; ; near *= 1.6) {
    const keep = [a, b];
    for (let i = 0; i + 1 < keep.length && keep.length <= PLACES_MAX;) {
      const p = keep[i], q = keep[i + 1], u = value(p), v = value(q);
      let far = 0, at = -1;
      for (let t = p + 1; t < q; t++) { if (!l.w[t]) continue; const d = Math.abs(l.y[t] - (u + (v - u) * (t - p) / (q - p))) - m.out(l.y[t], l.how[t], near); if (d > far) { far = d; at = t; } }
      if (at < 0 && q - p > SEGMENT_FRAMES_MAX) at = (p + q) >> 1;
      if (at < 0) i++; else keep.splice(i + 1, 0, at);
    }
    if (keep.length <= PLACES_MAX) return keep;
  }
}
/** The handles from frame `a` to `b` that cost the least with what is wrong between them; the last has the value `end`.
 *  `held`: the last may be before `b`, and the line stands still from there. */
function through(l: TrkLine, a: number, b: number, end: number, each: number, held: boolean, m: TrkMeasure): { at: number[]; cost: number } {
  const k = places(l, a, b, end, m), n = k.length, best = new Float64Array(n).fill(Infinity), from = new Int16Array(n), value = (t: number) => (t === b ? end : l.y[t]);
  best[0] = each;
  for (let j = 1; j < n; j++) for (let i = j - 1; i >= 0; i--) {
    const p = k[i], q = k[j], u = value(p), v = value(q), slack = m.slack((v - u) / (q - p), q - p);
    if (q - p > SEGMENT_FRAMES_MAX) break;
    let c = best[i] + each;
    for (let t = p + 1; t < q && c < best[j]; t++) if (l.w[t]) c += l.w[t] * m.cost(l.y[t], u + (v - u) * (t - p) / (q - p), l.how[t], slack);
    if (c < best[j]) { best[j] = c; from[j] = i; }
  }
  let last = n - 1, cost = best[last];
  if (held) for (let j = 0; j < n; j++) {
    const still = m.slack(0, b - k[j]);
    let c = best[j];
    for (let t = k[j] + 1; t <= b && c < cost; t++) if (l.w[t]) c += l.w[t] * m.cost(l.y[t], value(k[j]), l.how[t], still);
    if (c < cost) { cost = c; last = j; }
  }
  const at: number[] = [];
  for (let j = last; ; j = from[j]) { at.unshift(k[j]); if (!j) break; }
  return { at, cost };
}
/** The curve through a line that costs the least, with a place it goes round from where that is cheaper: one of those that
 *  `rounds` finds. `must`: it goes round, whatever that costs. */
export function trkFitted(l: TrkLine, each: number, m: TrkMeasure, rounds: (l: TrkLine, last: number) => TrkRound[], must = false): TrkFitted {
  let last = l.y.length - 1;
  while (last > 0 && !l.w[last]) last--;
  const found = rounds(l, last);
  for (let price = each; ; price *= 1.5) {
    const one = through(l, 0, last, l.y[last], price, true, m);
    let best: TrkFitted = { curve: { points: one.at.map(t => ({ t, v: m.value(l.y[t]) })), loop: -1 }, cost: must ? Infinity : one.cost };
    for (const r of found) {
      // each frame of a round is the middle one of all rounds
      const { from, length, to } = r, f = trkLine(length + 1);
      for (let i = 0; i < length; i++) {
        const all: number[] = [];
        for (let t = from + i; t < to; t += length) if (l.w[t]) { all.push(l.y[t]); f.w[i] += l.w[t]; f.how[i] = Math.max(f.how[i], l.how[t]); }
        f.y[i] = all.length ? trkMiddle(all) : 0;
      }
      trkFill(f);
      let cost = 0;
      for (let t = from; t <= last; t++) if (l.w[t]) cost += l.w[t] * m.apart(l.y[t], f.y[(t - from) % length], l.how[t]);
      if (cost >= best.cost) continue;
      const head = from ? through({ ...l, y: Float64Array.from(l.y, (y, t) => (t === from ? f.y[0] : y)) }, 0, from, f.y[0], price, false, m) : { at: [0], cost: price };
      // (the end of a round is its beginning, or goes on as it went and leaps back)
      for (const end of new Set([f.y[0], length > 2 ? Math.max(m.low, Math.min(m.high, 2 * f.y[length - 1] - f.y[length - 2])) : f.y[0]])) {
        const tail = through(f, 0, length, end, price, false, m), all = cost + head.cost + tail.cost - price;
        if (all < best.cost) best = { curve: { points: [...head.at.map(t => ({ t, v: m.value(t === from ? f.y[0] : l.y[t]) })), ...tail.at.slice(1).map(t => ({ t: from + t, v: m.value(t === length ? end : f.y[t]) }))], loop: head.at.length - 1 }, cost: all };
      }
    }
    if (best.curve.points.length <= POINTS_MAX) return best;
  }
}

// ---- where a line goes round ------------------------------------------------------------------------------------------
/** the frames in which a line turns, or goes on another way, as far as it has to be near it */
export function trkTurnsOf(y: ArrayLike<number>, last: number, near: (y: number) => number): number[] {
  const at = [0];
  let from = 0, up = Infinity, down = -Infinity;
  for (let t = 1; t <= last; t++) {
    // (the slopes a line from the last turn may have and be near all frames since)
    const n = t - from, by = near(y[t]), a = (y[t] - y[from] - by) / n, b = (y[t] - y[from] + by) / n;
    down = Math.max(down, a); up = Math.min(up, b);
    if (down > up) { from = t - 1; at.push(from); down = y[t] - y[from] - by; up = down + 2 * by; }
  }
  return at;
}
/** the frames a round takes at the most */
const ROUND_MAX = 1000;
/** Where a line goes round, its rounds `near` each other. The length has to be right to the frame, as a sweep goes on for a
 *  whole tune, and what comes before it and in it has to have room in a curve: so each place is weighed by what is wrong
 *  after it and by the turns up to there. */
export function trkRounds(l: TrkLine, last: number, each: number, near: number, m: TrkMeasure): TrkRound[] {
  const { y, w } = l, found: (TrkRound & { cost: number })[] = [];
  // the handles it takes to come to each frame
  const turns = new Uint16Array(last + 2);
  for (const t of trkTurnsOf(y, last, v => m.units(v, near))) if (t) turns[t]++;
  for (let t = 1; t <= last + 1; t++) turns[t] += turns[t - 1];
  for (let p = 4; p <= Math.min(ROUND_MAX, last * 0.8); p++) {
    let best: (TrkRound & { cost: number }) | null = null, tried = 0;
    for (let a = 0; a + p <= last && tried < 4;) {
      let e = a;
      while (e + p <= last && m.far(y[e], y[e + p]) <= near) e++;
      if (e - a >= Math.max(6, p * 0.25)) {
        tried++;
        let cost = (turns[a + p] + 1) * each + Math.max(0, turns[a + p] - POINTS_MAX + 2) * 1e3;
        const least = best?.cost ?? Infinity;
        for (let t = a + p; t <= last && cost < least; t++) if (w[t]) cost += w[t] * m.apart(y[t], y[a + (t - a) % p], l.how[t]);
        if (cost < least) best = { from: a, length: p, to: e + p, cost };
      }
      a = e + 1;
    }
    if (best) found.push(best);
  }
  found.sort((a, b) => a.cost - b.cost);
  const out: TrkRound[] = [];
  for (const f of found) if (out.length < 6 && !out.some(o => Math.abs(o.length - f.length) < 3 && Math.abs(o.from - f.from) < 16)) out.push(f);
  return out;
}
