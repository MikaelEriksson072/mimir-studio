/* The pitch curves of a tune that is listened to (spec 10.10). The instruments have their steps by now, in whole semitones,
 * and a vibrato where most of their notes swing alike. What is left is the pitch between the semitones: a drum that
 * falls, a note that is reached from below, a swing of another shape. Here an instrument gets a curve for it, through
 * the middle one of its notes' pitches at each frame, with as few handles as will do. Steps that only followed a
 * pitch on its way become one, and the curve has the way.
 *
 * A curve costs something for each of its handles, as a step does, and what is wrong in the notes costs more the further off
 * it is: the cheapest of a few ways is taken, so an instrument that is right without a curve has none.
 */
import { BEND_MAX, curveAt, POINTS_MAX, SEGMENT_FRAMES_MAX, STEP_FRAMES_MAX, trkFrequencies, type TrkCurve, type TrkInstrument, type TrkStep } from './song';
import type { TrkHeardNote, TrkKind, TrkVoiceTrace } from './import-voice';

/** the frames of a note that are looked at */
const LOOK = 500;
/** what a handle costs, in frames that are another note: this many, or this share of all the instrument is heard in */
const EACH = 0.6, EACH_SHARE = 0.001;
/** a step, in handles */
const STEP = 0.25;
/** what an instrument more has to put right, in frames that are another note */
const PRICE = 16;
/** the frames a handle may be at that are weighed against each other */
const PLACES_MAX = 72;

/** How far off a pitch may be, in semitones, and cost nothing: more where it goes `by` more than half of one a frame, for
 *  how far a fast fall has come in a frame is not heard as a pitch. */
const FREE = 0.03, free = (by: number): number => FREE + Math.min(0.3, Math.max(0, Math.abs(by) - 0.5) * 0.08);
/** what a frame costs whose pitch is `d` semitones off: one or more when it is another note */
function wrong(d: number, noise: boolean, near = FREE): number {
  const a = Math.abs(d);
  if (noise) return a <= 0.4 ? 0 : a <= 0.5 ? 0.2 : 1;
  return a <= near ? 0 : a <= 0.5 ? (a - near) * 1.3 : 1 + Math.min(1, (a - 0.5) * 0.1);
}

/** a note's pitches where it is heard with its instrument's waveform: the frame, the pitch with its ties taken off, and as it is */
interface Track { note: TrkHeardNote; t: number[]; tied: number[]; own: number[] }
/** the pitches of an instrument's notes at a frame: over the note itself, over C-0; and what a vibrato is there, as a part
 *  of what it is at the note itself: the engine adds the same to the frequency whatever the pitch is */
interface Seen { rel: number[]; own: number[]; gain: number[] }
/** a line through them: the middle one at each frame, how many say so, and where it is noise */
interface Line { y: Float64Array; w: Float64Array; noise: Uint8Array }
interface Fitted { curve: TrkCurve; cost: number }
interface Way { steps: TrkStep[]; loop: number; sway: boolean; curve: TrkCurve | null; loss: number; cost: number }

const middle = (a: number[]): number => { const s = a.slice().sort((x, y) => x - y); return s.length & 1 ? s[s.length >> 1] : (s[s.length >> 1] + s[(s.length >> 1) - 1]) / 2; };

/** which step each frame has, -1: the frame of the test bit */
function stepsAt(test: boolean, steps: readonly TrkStep[], loop: number, n: number): Int16Array {
  const at = new Int16Array(n);
  let k = 0, left = steps[0].frames, t = 0;
  if (test && n) at[t++] = -1;
  for (; t < n; t++) {
    if (!left) { if (k + 1 < steps.length) k++; else if (loop >= 0) k = loop; left = k + 1 < steps.length || loop >= 0 ? steps[k].frames : Infinity; }
    left--; at[t] = k;
  }
  return at;
}
const lengthOf = (n: TrkHeardNote): number => Math.max(n.len, n.end - n.from);
/** `short`: how much lower than a B-7 the SID's highest frequency is, which is the tracker's B-7 (it is what the noise of
 *  a drum often has).
 *  A first frame that still has the frequency of the note before says nothing of the instrument: there it has the pitch
 *  of its step, so that no curve is there without need. */
function trackOf(v: TrkVoiceTrace, n: TrkHeardNote, i: TrkInstrument, at: Int16Array, short: number): Track {
  const x: Track = { note: n, t: [], tied: [], own: [] };
  let k = 0, up = 0;
  // (it is heard a little longer than its length says, where it is let go for the next one)
  for (let t = 0; t < Math.min(lengthOf(n), at.length); t++) {
    while (k < n.ties.length && n.ties[k].frame + n.ties[k].frames <= t) up = n.ties[k++].shift;
    const late = t === 0 && !n.count[0] && v.level[n.from] > 0, step = i.steps[at[t]];
    if (!(t < n.len ? n.count[t] || late : v.level[n.from + t]) || at[t] < 0 || (v.ctrl[n.from + t] ^ step.wave) & 0xf0) continue;
    let p = late ? step.pitch + (step.abs ? 0 : n.base + i.tune / 32) : v.pitch[n.from + t];
    if (!late && step.pitch + (step.abs ? 0 : n.base) >= 95) p += short;
    x.t.push(t); x.tied.push(p - up); x.own.push(p);
  }
  return x;
}
function seenOf(tracks: readonly Track[], n: number): Seen[] {
  const out: Seen[] = Array.from({ length: n }, () => ({ rel: [], own: [], gain: [] }));
  for (const x of tracks) for (let i = 0; i < x.t.length; i++) { const s = out[x.t[i]]; s.rel.push(x.tied[i] - x.note.base); s.own.push(x.own[i]); s.gain.push(Math.pow(2, (x.note.base - x.own[i]) / 12)); }
  return out;
}
/** what the instrument's vibrato adds at each frame, in semitones, as the engine has it */
function swayOf(v: TrkInstrument['vibrato'], n: number): Float64Array {
  const y = new Float64Array(n), by = v.depth / 32 * (Math.pow(2, 1 / 12) - 1);
  if (!v.speed) return y;
  let left = Math.max(1, v.speed >> 1), up = 1, at = 0;
  for (let t = 1 + v.delay; t < n; t++) { at += up; if (!--left) { left = v.speed; up = -up; } y[t] = 12 * Math.log2(Math.max(0.01, 1 + at * by)); }
  return y;
}

/** what the notes have over these steps (and the vibrato `sway`, which a step with a pitch of its own does not have), in semitones */
const over = (s: Seen, j: number, step: TrkStep, tune: number, sway: number): number => (step.abs ? s.own[j] : s.rel[j] - tune - sway * s.gain[j]) - step.pitch;
function lineOf(seen: readonly Seen[], steps: readonly TrkStep[], at: Int16Array, tune: number, sway: Float64Array | null): Line {
  const n = at.length, l: Line = { y: new Float64Array(n), w: new Float64Array(n), noise: new Uint8Array(n) };
  for (let t = 0; t < n; t++) {
    const s = seen[t];
    if (!s.rel.length) continue;
    const step = steps[at[t]];
    l.w[t] = s.rel.length; l.noise[t] = step.wave & 0x80 ? 1 : 0;
    l.y[t] = middle(s.rel.map((_, j) => over(s, j, step, tune, sway ? sway[t] : 0)));
  }
  return fill(l);
}
/** frames nothing is known of lie between those beside them */
function fill(l: Line): Line {
  let was = -1;
  for (let t = 0; t < l.y.length; t++) if (l.w[t]) { for (let i = was + 1; i < t; i++) l.y[i] = was < 0 ? l.y[t] : l.y[was] + (l.y[t] - l.y[was]) * (i - was) / (t - was); was = t; }
  for (let i = was + 1; i < l.y.length; i++) l.y[i] = was < 0 ? 0 : l.y[was];
  return l;
}
/** what these steps and this curve cost in all the notes */
function lossOf(seen: readonly Seen[], steps: readonly TrkStep[], at: Int16Array, tune: number, sway: Float64Array | null, curve: TrkCurve | null): number {
  let sum = 0;
  for (let t = 0; t < at.length; t++) {
    const s = seen[t];
    if (!s.rel.length) continue;
    const step = steps[at[t]], y = curve ? curveAt(curve, t) / 32 : 0, noise = (step.wave & 0x80) !== 0, near = curve ? free(Math.min(Math.abs(curveAt(curve, t + 1) / 32 - y), t ? Math.abs(y - curveAt(curve, t - 1) / 32) : 1e9)) : FREE;
    for (let j = 0; j < s.rel.length; j++) sum += wrong(over(s, j, step, tune, sway ? sway[t] : 0) - y, noise, near);
  }
  return sum;
}

// ---- a line as a curve ----------------------------------------------------------------------------------------------
/** The frames a handle may be at: those that stand out of the line between the ones beside them. In a long line with much
 *  in it they stand out more. */
function places(l: Line, a: number, b: number, end: number): number[] {
  const value = (t: number) => (t === b ? end : l.y[t]);
  for (let near = 0.025; ; near *= 1.6) {
    const keep = [a, b];
    for (let i = 0; i + 1 < keep.length && keep.length <= PLACES_MAX;) {
      const p = keep[i], q = keep[i + 1], u = value(p), v = value(q);
      let far = 0, at = -1;
      for (let t = p + 1; t < q; t++) { if (!l.w[t]) continue; const d = Math.abs(l.y[t] - (u + (v - u) * (t - p) / (q - p))) - (l.noise[t] ? Math.max(0.35, near) : near); if (d > far) { far = d; at = t; } }
      if (at < 0 && q - p > SEGMENT_FRAMES_MAX) at = (p + q) >> 1;
      if (at < 0) i++; else keep.splice(i + 1, 0, at);
    }
    if (keep.length <= PLACES_MAX) return keep;
  }
}
/** The handles from frame `a` to `b` that cost the least with what is wrong between them; the last has the value `end`.
 *  `held`: the last may be before `b`, and the line stands still from there. */
function through(l: Line, a: number, b: number, end: number, each: number, held: boolean): { at: number[]; cost: number } {
  const k = places(l, a, b, end), m = k.length, best = new Float64Array(m).fill(Infinity), from = new Int16Array(m), value = (t: number) => (t === b ? end : l.y[t]);
  best[0] = each;
  for (let j = 1; j < m; j++) for (let i = j - 1; i >= 0; i--) {
    const p = k[i], q = k[j], u = value(p), v = value(q), near = free((v - u) / (q - p));
    if (q - p > SEGMENT_FRAMES_MAX) break;
    let c = best[i] + each;
    for (let t = p + 1; t < q && c < best[j]; t++) if (l.w[t]) c += l.w[t] * wrong(l.y[t] - (u + (v - u) * (t - p) / (q - p)), l.noise[t] > 0, near);
    if (c < best[j]) { best[j] = c; from[j] = i; }
  }
  let last = m - 1, cost = best[last];
  if (held) for (let j = 0; j < m; j++) {
    let c = best[j];
    for (let t = k[j] + 1; t <= b && c < cost; t++) if (l.w[t]) c += l.w[t] * wrong(l.y[t] - value(k[j]), l.noise[t] > 0);
    if (c < cost) { cost = c; last = j; }
  }
  const at: number[] = [];
  for (let j = last; ; j = from[j]) { at.unshift(k[j]); if (!j) break; }
  return { at, cost };
}
/** Where a line may go round: from a frame, after so many, and the frame it is heard to do so to. (What comes after that,
 *  as when a tie starts the vibrato of the tune's player again, is heard in fewer and fewer notes.) */
interface Round { from: number; length: number; to: number }
function rounds(l: Line, last: number): Round[] {
  const found: (Round & { good: number })[] = [], sum = new Float64Array(last + 2);
  for (let t = 0; t <= last; t++) sum[t + 1] = sum[t] + l.w[t];
  for (let p = 2; p <= Math.min(160, last * 0.75); p++) {
    let best: (Round & { good: number }) | null = null;
    for (let a = 0; a + p <= last;) {
      let lo = Infinity, hi = -Infinity;
      for (let t = a; t < a + p; t++) if (l.w[t]) { lo = Math.min(lo, l.y[t]); hi = Math.max(hi, l.y[t]); }
      const near = Math.max(0.04, (hi - lo) * 0.22);
      let e = a;
      while (e + p <= last && (!l.w[e] || !l.w[e + p] || Math.abs(l.y[e] - l.y[e + p]) <= near)) e++;
      // (something moves in it, and most of it is heard again)
      if (hi - lo >= 0.06 && e - a >= Math.max(5, p * 0.35)) { const good = sum[e + p] - sum[a] - p; if (!best || good > best.good) best = { from: a, length: p, to: e + p, good }; }
      a = e + 1;
    }
    if (best && !found.some(f => p % f.length === 0 && f.good >= best!.good * 0.95)) found.push(best);
  }
  return found.sort((x, y) => y.good - x.good).slice(0, 5);
}
/** The curve through a line that costs the least, with a place it goes round from where that is cheaper. */
function fitted(l: Line, each: number): Fitted {
  let last = l.y.length - 1;
  while (last > 0 && !l.w[last]) last--;
  const v = (y: number) => Math.max(-BEND_MAX, Math.min(BEND_MAX, Math.round(y * 32))) || 0, found = rounds(l, last);
  for (let price = each; ; price *= 1.5) {
    const one = through(l, 0, last, l.y[last], price, true);
    let best: Fitted = { curve: { points: one.at.map(t => ({ t, v: v(l.y[t]) })), loop: -1 }, cost: one.cost };
    for (const r of found) {
      // each frame of a round is the middle one of all rounds
      const { from, length, to } = r, f: Line = { y: new Float64Array(length + 1), w: new Float64Array(length + 1), noise: new Uint8Array(length + 1) };
      for (let i = 0; i < length; i++) {
        const all: number[] = [];
        for (let t = from + i; t < to; t += length) if (l.w[t]) { all.push(l.y[t]); f.w[i] += l.w[t]; if (l.noise[t]) f.noise[i] = 1; }
        f.y[i] = all.length ? middle(all) : 0;
      }
      fill(f);
      let cost = 0;
      for (let t = from; t <= last; t++) if (l.w[t]) cost += l.w[t] * wrong(l.y[t] - f.y[(t - from) % length], l.noise[t] > 0);
      if (cost >= best.cost) continue;
      const head = from ? through({ ...l, y: Float64Array.from(l.y, (y, t) => (t === from ? f.y[0] : y)) }, 0, from, f.y[0], price, false) : { at: [0], cost: price };
      // (the end of a round is its beginning, or goes on as it went and leaps back)
      for (const end of new Set([f.y[0], length > 2 ? 2 * f.y[length - 1] - f.y[length - 2] : f.y[0]])) {
        const tail = through(f, 0, length, end, price, false), all = cost + head.cost + tail.cost - price;
        if (all < best.cost) best = { curve: { points: [...head.at.map(t => ({ t, v: v(t === from ? f.y[0] : l.y[t]) })), ...tail.at.slice(1).map(t => ({ t: from + t, v: v(t === length ? end : f.y[t]) }))], loop: head.at.length - 1 }, cost: all };
      }
    }
    if (best.curve.points.length <= POINTS_MAX) return best;
  }
}

// ---- steps that follow a pitch on its way ---------------------------------------------------------------------------
/** The steps with each run of one waveform made one step where a curve says its pitches for less. */
function joined(seen: readonly Seen[], i: TrkInstrument, at: Int16Array, sway: Float64Array | null, each: number): { steps: TrkStep[]; loop: number } | null {
  const { steps, stepLoop: loop } = i, n = at.length, tune = i.tune / 32, out: TrkStep[] = [];
  // the first frame each step has, and the frames of its first time round
  const first = new Int32Array(steps.length + 1).fill(-1);
  for (let t = 0; t < n; t++) if (at[t] >= 0 && first[at[t]] < 0) first[at[t]] = t;
  let start = i.test ? 1 : 0;
  for (let k = 0; k < steps.length; k++) { if (first[k] < 0) first[k] = start; start = first[k] + steps[k].frames; }
  first[steps.length] = start;
  const round = loop >= 0 ? start - first[loop] : 0;
  let to = -1, some = false;
  for (let a = 0; a < steps.length;) {
    if (a === loop) to = out.length;
    let b = a + 1;
    while (b < steps.length && b !== loop && steps[b].wave === steps[a].wave) b++;
    const from = first[a], end = b === steps.length && loop < 0 ? n : Math.min(n, first[b]);
    const group = b - a > 1 && end - from > 1 ? one(from, end, a, b) : null;
    if (group) { some = true; out.push(...group); } else out.push(...steps.slice(a, b));
    a = b;
  }
  if (!some) return null;
  return { steps: out, loop: to >= 0 && to < out.length - 1 ? to : -1 };

  function one(from: number, end: number, a: number, b: number): TrkStep[] | null {
    const size = end - from, held = b === steps.length && loop < 0, noise = (steps[a].wave & 0x80) !== 0;
    // (a step of a round is heard in each of them, one before it once)
    const again = loop >= 0 && a >= loop ? round : 0, frames = (t: number): Seen[] => { const all: Seen[] = []; for (let u = from + t; u < n; u += again || n) all.push(seen[u]); return all; };
    const line = (step: (t: number) => TrkStep): { l: Line; loss: number } => {
      const l: Line = { y: new Float64Array(size), w: new Float64Array(size), noise: new Uint8Array(size).fill(noise ? 1 : 0) };
      let loss = 0;
      for (let t = 0; t < size; t++) {
        const s = step(t), all: number[] = [];
        frames(t).forEach((x, r) => x.rel.forEach((_, j) => all.push(over(x, j, s, tune, sway ? sway[from + t + r * again] : 0))));
        if (!all.length) continue;
        l.w[t] = all.length; l.y[t] = middle(all);
        for (const y of all) loss += wrong(y - l.y[t], noise);
      }
      return { l: fill(l), loss };
    };
    const kept = line(t => steps[at[from + t]]);
    let known = 0;
    for (const w of kept.l.w) known += w;
    if (!known) return null;
    const keep = kept.loss + fitted(kept.l, each).cost + each * STEP * (b - a);
    let best: TrkStep | null = null, least = keep * 0.98;
    const own = steps.slice(a, b).reduce((s, x) => s + (x.abs ? x.frames : -x.frames), 0) > 0;
    for (const abs of own ? [true, false] : [false, true]) {
      const x = line(() => ({ frames: 1, wave: steps[a].wave, pitch: 0, abs }));
      // the pitch it rests at: the one most of its frames have, a late one of several
      const votes = new Map<number, number>();
      for (let t = 0; t < size; t++) if (x.l.w[t]) { const p = Math.round(x.l.y[t]); votes.set(p, (votes.get(p) ?? 0) + Math.sqrt(x.l.w[t]) * (1 + t / size)); }
      const from = abs ? 0 : -48, to = abs ? 95 : 48, rest = Math.max(from, Math.min(to, [...votes].reduce((p, q) => (q[1] > p[1] ? q : p))[0]));
      // (or the nearest one from which a curve reaches more of them)
      const beyond = (p: number): number => x.l.y.reduce((c, y, t) => (Math.abs(y - p) > BEND_MAX / 32 + 0.5 ? c + x.l.w[t] : c), 0);
      let pitch = rest, out = beyond(rest);
      for (let d = 1; out && d <= to - from; d++) for (const p of [rest - d, rest + d]) if (p >= from && p <= to) { const c = beyond(p); if (c < out) { out = c; pitch = p; } }
      for (let t = 0; t < size; t++) x.l.y[t] -= pitch;
      const cost = x.loss + fitted(x.l, each).cost + out + each * STEP;
      // (where both cost the same it stays what most of them were)
      if (cost < least - 1e-6) { least = cost; best = { frames: 1, wave: steps[a].wave, pitch, abs }; }
    }
    if (!best) return null;
    const all: TrkStep[] = [], total = steps.slice(a, b).reduce((s, x) => s + x.frames, 0);
    if (held) return [best];
    for (let left = total; left > 0; left -= STEP_FRAMES_MAX) all.push({ ...best, frames: Math.min(left, STEP_FRAMES_MAX) });
    return all;
  }
}

// ---- the instruments ------------------------------------------------------------------------------------------------
/** The cheapest way to have the pitches of these notes: the steps as they are, or with a curve, with the vibrato or
 *  without it, and with the steps that only follow a pitch made one. */
function wayOf(i: TrkInstrument, tracks: readonly Track[], at: Int16Array): Way {
  const n = at.length, seen = seenOf(tracks, n), tune = i.tune / 32, steps = i.steps, loop = i.stepLoop;
  let all = 0;
  for (const s of seen) all += s.rel.length;
  const each = Math.max(EACH, all * EACH_SHARE), sway = i.vibrato.speed ? swayOf(i.vibrato, n) : null;
  let best: Way = { steps, loop, sway: sway !== null, curve: null, loss: lossOf(seen, steps, at, tune, sway, null), cost: 0 };
  best.cost = best.loss + each * (STEP * steps.length + (sway ? 1 : 0));
  if (all < 2) return best;
  for (const swing of sway ? [true, false] : [false]) {
    const by = swing ? sway : null, same = { steps, loop }, less = joined(seen, i, at, by, each);
    for (const s of less ? [same, less] : [same]) {
      const on = s === less ? stepsAt(i.test, s.steps, s.loop, n) : at, { curve } = fitted(lineOf(seen, s.steps, on, tune, by), each), loss = lossOf(seen, s.steps, on, tune, by, curve);
      const cost = loss + each * (STEP * s.steps.length + curve.points.length + (swing ? 1 : 0));
      if (cost < best.cost) best = { ...s, sway: swing, curve, loss, cost };
    }
  }
  return best;
}

/** Notes of an instrument whose pitches go in different ways (with a vibrato and without, a fall and a slide), in as many
 *  groups as are worth an instrument each. */
function groupsOf(i: TrkInstrument, tracks: Track[], at: Int16Array, room: number): { tracks: Track[]; way: Way }[] {
  const n = at.length, tune = i.tune / 32, own = new Uint8Array(n), noise = new Uint8Array(n), out = [{ tracks, way: wayOf(i, tracks, at) }];
  for (let t = 0; t < n; t++) if (at[t] >= 0) { own[t] = i.steps[at[t]].abs ? 1 : 0; noise[t] = i.steps[at[t]].wave & 0x80 ? 1 : 0; }
  /** the middle one of these notes at each frame */
  const line = (some: readonly Track[]): Float64Array => {
    const all: number[][] = Array.from({ length: n }, () => []), l: Line = { y: new Float64Array(n), w: new Float64Array(n), noise };
    for (const x of some) for (let j = 0; j < x.t.length; j++) { const t = x.t[j]; all[t].push(own[t] ? x.own[j] : x.tied[j] - x.note.base - tune); }
    all.forEach((a, t) => { if (a.length) { l.w[t] = a.length; l.y[t] = middle(a); } });
    return fill(l).y;
  };
  /** what a note costs whose pitches are held against a line */
  const held = (x: Track, y: Float64Array): number => x.t.reduce((c, t, j) => c + wrong((own[t] ? x.own[j] : x.tied[j] - x.note.base - tune) - y[t], noise[t] > 0), 0);
  for (let g = 0; g < out.length && out.length < room;) {
    const all = out[g].tracks, whole = line(all), cost = all.map(x => held(x, whole)), other = cost.map((c, j) => c > Math.max(1.2, all[j].t.length * 0.05)), bad = all.filter((_, j) => other[j]);
    if (all.length < 2 || cost.reduce((a, c, j) => (other[j] ? a + c : a), 0) < PRICE) { g++; continue; }
    const worst = cost.reduce((a, c, j) => (c > cost[a] ? j : a), 0), before = cost.reduce((a, c) => a + c, 0);
    let best: { a: Track[]; b: Track[]; gain: number } | null = null;
    for (const seed of bad.length > 1 ? [bad, [all[worst]]] : [bad]) {
      let one = whole, two = line(seed), a: Track[] = [], b: Track[] = [], after = Infinity;
      for (let turn = 0; turn < 4; turn++) {
        a = []; b = []; let c = 0;
        for (const x of all) { const p = held(x, one), q = held(x, two); if (q < p - 0.01) b.push(x); else a.push(x); c += Math.min(p, q); }
        if (!a.length || !b.length || c > after - 0.5) break;
        after = c; one = line(a); two = line(b);
      }
      if (a.length && b.length && before - after > PRICE && (!best || before - after > best.gain)) best = { a, b, gain: before - after };
    }
    if (!best) { g++; continue; }
    const a = { tracks: best.a, way: wayOf(i, best.a, at) }, b = { tracks: best.b, way: wayOf(i, best.b, at) };
    if (a.way.cost + b.way.cost + PRICE >= out[g].way.cost) { g++; continue; }
    out.splice(g, 1, a, b);
  }
  return out;
}

/** From which of these frames on a note's own vibrato is to be heard over the pitch curve of its instrument, which does not
 *  swing there and in the tune the pitch does (whatever way it goes in a frame). -1: from none of them. */
export function trkSwayFrom(v: TrkVoiceTrace, n: TrkHeardNote, i: TrkInstrument, starts: readonly number[]): number {
  if (!n.vibrato || !starts.length) return -1;
  const len = Math.min(LOOK, lengthOf(n)), turn = n.vibrato.speed * 2, at = stepsAt(i.test, i.steps, i.stepLoop, len), x = trackOf(v, n, i, at, 0), y = new Float64Array(len).fill(NaN);
  const bend = Float64Array.from(y, (_, t) => curveAt(i.bend, t) / 32), sway = swayOf({ ...n.vibrato, delay: 0 }, len);
  x.t.forEach((t, j) => { const s = i.steps[at[t]]; if (!s.abs && !(s.wave & 0x80)) y[t] = x.tied[j] - s.pitch; });
  /** how far a pitch goes in the frames of one turn from `a` on */
  const swing = (a: number, pitch: (t: number) => number): number => {
    let lo = Infinity, hi = -Infinity;
    for (let t = a; t < Math.min(len, a + turn); t++) if (!Number.isNaN(y[t])) { const p = pitch(t); lo = Math.min(lo, p); hi = Math.max(hi, p); }
    return hi < lo ? 0 : hi - lo;
  };
  const turns: { a: number; is: number; has: number }[] = [];
  for (let a = Math.min(starts[0], n.vibrato.delay); a + turn <= len; a += turn) if (!n.ties.some(t => t.frame < a + turn && t.frame + t.frames >= a)) turns.push({ a, is: swing(a, t => y[t]), has: swing(a, t => bend[t]) });
  const off = (from: number) => turns.reduce((s, { a, is }) => s + Math.abs(is - swing(a, t => bend[t] + (t > from ? sway[t - from] : 0))), 0);
  let best = -1, least = off(Infinity) * 0.8;
  starts.forEach((from, k) => {
    let is = 0, has = 0;
    for (const t of turns) if (t.a >= from) { is += t.is; has += t.has; }
    const o = has < is / 2 ? off(from) : Infinity;
    if (o < least) { least = o; best = k; }
  });
  return best;
}

/** The pitch curves of the instruments, where they have a use for one. One whose notes go in ways that are clearly others
 *  becomes several, `max` in all. */
export function trkBendsOf(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], max: number, clock: 'pal' | 'ntsc'): void {
  const f = trkFrequencies(clock), short = 1 - 12 * Math.log2(f[95] / f[94]);
  for (const k of [...kinds]) {
    if (!k.notes.length || k.ins.steps.every(s => !(s.wave & 0xf0) || s.wave & 8)) continue;
    const n = Math.min(LOOK, Math.max(...k.notes.map(lengthOf))), at = stepsAt(k.ins.test, k.ins.steps, k.ins.stepLoop, n);
    const groups = groupsOf(k.ins, k.notes.map(x => trackOf(voices[x.voice], x, k.ins, at, short)), at, 1 + max - kinds.length).sort((a, b) => b.tracks.length - a.tracks.length), was = { ...k };
    groups.forEach((g, j) => {
      const x = j ? { ...was, ins: { ...was.ins }, like: was.like ?? k } : k;
      const { steps, loop, curve, sway } = g.way;
      x.notes = g.tracks.map(t => t.note);
      if (curve) { x.ins = { ...was.ins, steps, stepLoop: loop, bend: curve, vibrato: sway || !was.ins.vibrato.speed ? was.ins.vibrato : { ...was.ins.vibrato, speed: 0 } }; x.sways = !sway; }
      if (j) kinds.push(x);
    });
  }
}
