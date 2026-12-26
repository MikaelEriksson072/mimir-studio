/* The pulse widths of a tune that is listened to (spec 10.10): a curve for each instrument, and which of its notes need one
 * of their own. How far one width is from another is what is heard of it: its first harmonics and how strong it is. A width and
 * what it lacks of a full one sound the same, a few hundredths of one is nearly silence, and in the middle a good deal more or
 * less is hardly heard. With another waveform beside it a pulse lets through what is after its width, which is another sound.
 */
import { curveAt, POINTS_MAX, PULSE_MAX, type TrkCurve } from './song';
import { trkFill, trkFitted, trkLine, trkRounds, trkTurnsOf, type TrkLine, type TrkMeasure, type TrkRound } from './import-curve';
import type { TrkHeardNote, TrkKind, TrkVoiceTrace } from './import-voice';

/** the frames of a note that are looked at: a voice may hold a note for a minute with its width on its way all the time */
const LOOK = 3000;
/** what a handle costs, in frames that sound quite otherwise: this many, or this share of all the instrument is heard in */
const EACH = 0.3, EACH_SHARE = 0.0005;
/** what an instrument more has to put right */
const PRICE = 10;
/** what a frame costs where the width stands still and the tune's is on its way, and the frames it may do so for: many a player
 *  moves it in steps */
const STILL = 0.2, STEP = 7;

// ---- how widths sound -----------------------------------------------------------------------------------------------
const HARMONICS = 14, LEVELS = 257, UNIT = 16;
/** how the widths sound with a waveform: the first harmonics of each, and how far any of them is from any */
interface Sounds { harmonics: Float64Array[]; apart: Float32Array }
const sounds: Sounds[] = [];
/** what a voice's pulse is heard with, as its waveform's bits: 4 by itself, and 1 with the triangle, 2 with the sawtooth;
 *  0 where there is none */
const heardWith = (ctrl: number): number => (ctrl & 0x40 ? (ctrl >> 4) & 7 : 0);
const levelOf = (w: number): number => Math.round(w / UNIT);
function soundsOf(kind: number): Sounds {
  if (sounds[kind]) return sounds[kind];
  // a pulse lets through what is after its width in the period: one level, or the other waveform's
  const n = LEVELS - 1, wave = Float64Array.from({ length: n }, (_, i) => { const x = i * UNIT + UNIT / 2; return ((kind & 1 ? (x < 2048 ? 2 * x : 8190 - 2 * x) : 4095) & (kind & 2 ? x : 4095)) / 4095; });
  const harmonics = Array.from({ length: LEVELS }, () => new Float64Array(HARMONICS)), power = new Float64Array(LEVELS), apart = new Float32Array(LEVELS * LEVELS);
  for (let h = 0; h < HARMONICS; h++) for (let i = n - 1, re = 0, im = 0; i >= 0; i--) {
    const a = 2 * Math.PI * (h + 1) * i / n;
    re += wave[i] * Math.cos(a); im += wave[i] * Math.sin(a); harmonics[i][h] = Math.hypot(re, im) * Math.PI / n;
  }
  for (let i = n - 1, sum = 0, all = 0; i >= 0; i--) { sum += wave[i] / n; all += wave[i] * wave[i] / n; power[i] = all - sum * sum; }
  const most = power.reduce((a, p) => Math.max(a, p), 0), db = Array.from(power, p => 10 * Math.log10(Math.max(1e-3, p / most)));
  for (let a = 0; a < LEVELS; a++) for (let b = 0; b < LEVELS; b++) {
    let d = 0, m = 0;
    for (let h = 0; h < HARMONICS; h++) { d += (harmonics[a][h] - harmonics[b][h]) ** 2; m += harmonics[a][h] ** 2; }
    const x = Math.sqrt(d / Math.max(m, 0.02));
    apart[a * LEVELS + b] = Math.min(2, x * x / (x + 0.05) + Math.max(0, Math.abs(db[a] - db[b]) - 1) / 12);
  }
  return sounds[kind] = { harmonics, apart };
}
/** How far a width sounds from another, 0 as it does, to 2, with this waveform (heardWith). */
function widthsApart(w: number, z: number, kind = 4): number { return soundsOf(kind).apart[levelOf(w) * LEVELS + levelOf(z)]; }
/** how far a width is from another as a number: they go round */
const round = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 4096 - d); };

// ---- a line as a curve ----------------------------------------------------------------------------------------------
// (a line's `how`: what the width is heard with, times 256, and by how much it moves a frame, where that is heard)
const measure = (still: number): TrkMeasure => ({
  // (of two ways that sound the same the tune's own is taken)
  slack: (by, frames) => (frames < STEP ? Infinity : Math.abs(by)), cost: (y, z, how, by) => { const moves = how & 255; return widthsApart(y, z, how >> 8) + round(y, z) * 5e-5 + (moves && by * 2 < moves ? still * (1 - by * 2 / moves) : 0); },
  apart: (y, z, how) => widthsApart(y, z, how >> 8) + round(y, z) * 5e-5, far: round, units: (_, near) => near, least: 12, out: (_, __, near) => near, low: 0, high: PULSE_MAX, value: Math.round,
});
const WIDTH = measure(STILL), SWEEP = measure(1);
/** how near the frames of two rounds are: a sweep that turns between two frames may do so in the one or the other */
function nearOf(l: TrkLine, last: number): { near: number; range: number } {
  let lo = Infinity, hi = -Infinity, moved = 0, c = 0;
  for (let t = 0; t <= last; t++) if (l.w[t]) { lo = Math.min(lo, l.y[t]); hi = Math.max(hi, l.y[t]); if (t && l.w[t - 1]) { const d = round(l.y[t], l.y[t - 1]); if (d) { moved += d; c++; } } }
  return { range: hi - lo, near: Math.max(20, (hi - lo) * 0.06, c ? Math.min(200, moved / c * 1.2) : 0) };
}
/** where a line of widths goes round: one that hardly moves does not */
const rounds = (each: number) => (l: TrkLine, last: number): TrkRound[] => { const { near, range } = nearOf(l, last); return range < 24 ? [] : trkRounds(l, last, each, near, WIDTH); };

/** a note's widths where they are heard */
interface Track { note: TrkHeardNote; t: number[]; y: number[]; how: number[] }
const lengthOf = (n: TrkHeardNote): number => Math.max(n.len, n.end - n.from);
/** what each of these widths is heard with, in the frames `at`, and by how much it moves a frame about there, 0 where nothing
 *  is heard of that */
function howOf(y: readonly number[], kinds: readonly number[], at: readonly number[]): number[] {
  const sum = new Float64Array(y.length + 1), last = y.length - 1;
  for (let t = 1; t <= last; t++) sum[t + 1] = sum[t] + round(y[t], y[t - 1]);
  return y.map((_, t) => {
    const a = Math.max(0, t - 6), b = Math.min(last, t + 6), before = t ? (sum[t + 1] - sum[a + 1]) / (at[t] - at[a]) : 0, after = t < last ? (sum[b + 1] - sum[t + 1]) / (at[b] - at[t]) : 0;
    let far = 0;
    for (let u = a; u <= b; u += 2) far = Math.max(far, widthsApart(y[t], y[u], kinds[t]));
    // (it is on its way where it moves both before and after)
    return (kinds[t] << 8) | (far < 0.02 ? 0 : Math.min(255, Math.round(Math.min(before, after))));
  });
}
function trackOf(v: TrkVoiceTrace, n: TrkHeardNote): Track {
  const x: Track = { note: n, t: [], y: [], how: [] }, kinds: number[] = [], len = Math.min(LOOK, lengthOf(n));
  // (its first frame may still have the width of the note before)
  const late = len > 1 && n.from && v.pulse[n.from] === v.pulse[n.from - 1] ? 1 : 0, at = (t: number) => v.pulse[n.from + (t ? t : late)];
  for (let t = 0; t < len; t++) {
    const kind = heardWith(v.ctrl[n.from + t]);
    if (!v.level[n.from + t] || !kind) continue;
    x.t.push(t); x.y.push(at(t)); kinds.push(kind);
  }
  x.how = howOf(x.y, kinds, x.t);
  return x;
}
/** the middle one of these notes at each frame */
function lineOf(tracks: readonly Track[], n: number): TrkLine {
  const all: number[][] = Array.from({ length: n }, () => []), how: number[][] = Array.from({ length: n }, () => []), l = trkLine(n), mid = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  for (const x of tracks) for (let j = 0; j < x.t.length; j++) { all[x.t[j]].push(x.y[j]); how[x.t[j]].push(x.how[j]); }
  // (a middle between two widths is neither)
  all.forEach((a, t) => { if (!a.length) return; l.w[t] = a.length; l.y[t] = mid(a); l.how[t] = mid(how[t]); });
  return trkFill(l);
}
const held = (x: Track, y: ArrayLike<number>): number => { let c = 0; for (let j = 0; j < x.t.length; j++) c += widthsApart(x.y[j], y[x.t[j]], x.how[j] >> 8); return c; };
interface Way { curve: TrkCurve; cost: number }
/** the curve for these notes, and what it costs in all of them */
function wayOf(tracks: readonly Track[], n: number): Way {
  let all = 0;
  for (const x of tracks) all += x.t.length;
  const each = Math.max(EACH, all * EACH_SHARE), { curve } = trkFitted(lineOf(tracks, n), each, WIDTH, rounds(each)), y = new Float64Array(n);
  for (let t = 0; t < n; t++) y[t] = curveAt(curve, t);
  return { curve, cost: tracks.reduce((c, x) => c + held(x, y), 0) + each * curve.points.length };
}

// ---- the instruments ------------------------------------------------------------------------------------------------
/** whether these notes take the pulse width as the one before left it */
const goesOn = (voices: readonly TrkVoiceTrace[], notes: readonly TrkHeardNote[]): boolean =>
  notes.filter(n => n.from && Math.abs(voices[n.voice].pulse[n.from + Math.min(1, n.len - 1)] - voices[n.voice].pulse[n.from - 1]) < 0x90).length > notes.length * 0.6;
const pulses = (k: TrkKind): boolean => k.ins.steps.some(s => heardWith(s.wave));
/** the notes of an instrument that are heard with a pulse, their longest, and whether they take the width from each other */
function tracksOf(voices: readonly TrkVoiceTrace[], k: TrkKind): { tracks: Track[]; n: number; free: boolean } {
  const tracks = k.notes.map(n => trackOf(voices[n.voice], n)).filter(x => x.t.length), n = tracks.reduce((m, x) => Math.max(m, x.t[x.t.length - 1] + 1), 1);
  return { tracks, n, free: tracks.length > 2 && goesOn(voices, tracks.map(x => x.note)) && tracks.some(x => x.y.some(y => round(y, x.y[0]) > 24)) };
}
/** These notes as so many instruments, `max` at the most, that their widths are heard to go in different ways. */
function parted(tracks: Track[], n: number, max: number): { tracks: Track[]; way: Way }[] {
  const out = [{ tracks, way: null as Way | null }];
  for (let g = 0; g < out.length && out.length < max;) {
    const all = out[g].tracks, whole = lineOf(all, n).y, cost = all.map(x => held(x, whole)), before = cost.reduce((a, c) => a + c, 0);
    if (all.length < 2 || before < PRICE) { g++; continue; }
    const worst = cost.reduce((a, c, j) => (c > cost[a] ? j : a), 0), bad = all.filter((x, j) => cost[j] > x.t.length * 0.1);
    let best: { a: Track[]; b: Track[]; gain: number } | null = null;
    for (const seed of bad.length > 1 && bad.length < all.length ? [bad, [all[worst]]] : [[all[worst]]]) {
      let one: ArrayLike<number> = whole, two: ArrayLike<number> = lineOf(seed, n).y, a: Track[] = [], b: Track[] = [], after = Infinity;
      for (let turn = 0; turn < 4; turn++) {
        const p: Track[] = [], q: Track[] = [];
        let c = 0;
        for (const x of all) { const u = held(x, one), v = held(x, two); if (v < u - 0.01) q.push(x); else p.push(x); c += Math.min(u, v); }
        if (!p.length || !q.length || c > after - 0.5) break;
        a = p; b = q; after = c; one = lineOf(a, n).y; two = lineOf(b, n).y;
      }
      if (a.length && b.length && before - after > PRICE && (!best || before - after > best.gain)) best = { a, b, gain: before - after };
    }
    if (!best) { g++; continue; }
    const a = { tracks: best.a, way: wayOf(best.a, n) }, b = { tracks: best.b, way: wayOf(best.b, n) }, now = out[g].way ??= wayOf(all, n);
    if (a.way.cost + b.way.cost + PRICE >= now.cost) { g++; continue; }
    out.splice(g, 1, a, b);
  }
  return out.map(g => ({ tracks: g.tracks, way: g.way ?? wayOf(g.tracks, n) }));
}

/** Instruments whose notes have pulse widths that go in different ways, as so many instruments, `max` in all: where it is
 *  heard, also in one note alone that is long enough. One whose notes take the width from each other has one that goes on
 *  over them (`sweep`), where that is nearer as the song plays it: it goes on only from one note of an instrument to the next. */
export function trkPulseSplit(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], max: number): void {
  const before = new Map<TrkHeardNote, TrkHeardNote>(), last: TrkHeardNote[] = [];
  for (const n of kinds.flatMap(k => k.notes).sort((a, b) => a.from - b.from)) { if (last[n.voice]) before.set(n, last[n.voice]); last[n.voice] = n; }
  for (const k of [...kinds]) {
    if (k.notes.length < 2 || !pulses(k)) continue;
    const { tracks, n, free } = tracksOf(voices, k);
    if (!tracks.length) continue;
    let out = parted(tracks, n, max - kinds.length + 1), sweep: TrkCurve | undefined;
    if (free) {
      const line = sweepOf(voices, k);
      /** what the line costs in each of these notes, as the song plays it: it goes on from the one note to the next, and starts anew after any other */
      const played = (some: readonly Track[]): number[] => {
        const mine = new Set(some.map(x => x.note)), ages = new Map<TrkHeardNote, number>();
        for (const x of k.notes.filter(x => mine.has(x)).sort((a, b) => a.from - b.from)) { const b = before.get(x); ages.set(x, b && ages.has(b) ? ages.get(b)! + b.end - b.from : 0); }
        return some.map(x => off(x, line, ages.get(x.note)!));
      };
      const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0), own = (groups: typeof out) => sum(groups.map(g => PRICE + sum(g.tracks.map(x => off(x, g.way.curve, 0)))));
      let least = own(out) - PRICE;
      const all = played(tracks), odd = tracks.filter((x, j) => all[j] > PRICE && all[j] > x.t.length * 0.1), rest = tracks.filter(x => !odd.includes(x));
      if (sum(all) < least) { least = sum(all); out = [{ tracks, way: out[0].way }]; sweep = line; }
      // (a note that is long enough to be heard by itself may be one of another kind)
      if (odd.length && rest.length > 1 && kinds.length < max) {
        const groups = parted(odd, n, max - kinds.length), cost = own(groups) + sum(played(rest));
        if (cost < least) { out = [{ tracks: rest, way: out[0].way }, ...groups]; sweep = line; }
      }
    }
    if (!sweep) out.sort((a, b) => b.tracks.length - a.tracks.length);
    const was = { ...k }, some = new Set(tracks.map(x => x.note)), mute = k.notes.filter(x => !some.has(x));
    out.forEach((g, i) => { const notes = g.tracks.map(x => x.note); if (!i) k.notes = [...notes, ...mute]; else kinds.push({ ...was, ins: { ...was.ins }, notes, like: was.like ?? k }); });
    k.sweep = sweep;
  }
}

/** The pulse widths of an instrument: one that goes on over the notes, or the notes' own where that is nearer by now. (An
 *  instrument that was parted since may have the notes of others between its own: it starts anew after those.) */
export function trkPulseOf(voices: readonly TrkVoiceTrace[], k: TrkKind): void {
  const { tracks, n } = tracksOf(voices, k), own = tracks.length ? wayOf(tracks, n).curve : null, line = k.sweep;
  if (line && own) {
    const ages = new Map<TrkHeardNote, number>();
    let b: TrkHeardNote | null = null;
    for (const x of [...k.notes].sort((p, q) => p.voice - q.voice || p.from - q.from)) { ages.set(x, b && b.voice === x.voice && b.end === x.from ? ages.get(b)! + b.end - b.from : 0); b = x; }
    if (tracks.reduce((s, x) => s + off(x, own, 0) - off(x, line, ages.get(x.note)!), 0) < 0) k.sweep = undefined;
  }
  k.ins.pulseGoesOn = !!k.sweep;
  if (k.sweep ?? own) k.ins.pulse = (k.sweep ?? own)!;
}
/** how far a note is from a curve that is `age` frames old as it starts */
const off = (x: Track, c: TrkCurve, age: number): number => heardApart(x.y, x.how.map(h => h >> 8), x.t.map(t => curveAt(c, age + t)));
/** the pulse width that goes on over the notes of an instrument: that of the longest stretch of a voice that is its own */
function sweepOf(voices: readonly TrkVoiceTrace[], k: TrkKind): TrkCurve {
  let from = 0, to = 0, voice = 0;
  for (const v of new Set(k.notes.map(x => x.voice))) {
    const all = k.notes.filter(x => x.voice === v).sort((a, b) => a.from - b.from);
    for (let i = 0; i < all.length; i++) {
      let j = i;
      while (j + 1 < all.length && all[j + 1].from === all[j].end && all[j].end - all[i].from < 1500) j++;
      const end = Math.min(all[j].end, all[i].from + 1500);
      if (end - all[i].from > to - from) { from = all[i].from; to = end; voice = v; }
      i = j;
    }
  }
  return sweep(Array.from(voices[voice].pulse.subarray(from, to)), Array.from(voices[voice].ctrl.subarray(from, to), c => heardWith(c) || 4));
}
/** A stretch of a pulse width that goes on over the notes, as a curve that goes on for ever. Where it does not come round to the
 *  frame, as one that starts again at some of the notes, it is the piece of it that sounds the most like all of it: from one
 *  turn to another where it is at the same place and goes the same way, else there and back. */
function sweep(y: number[], kinds: number[]): TrkCurve {
  const every = y.map((_, t) => t), how = howOf(y, kinds, every), line = (at: number[]): TrkLine => { const l = trkLine(at.length); at.forEach((t, i) => { l.y[i] = y[t]; l.how[i] = how[t]; }); l.w.fill(1); return l; };
  const l = line(every), last = y.length - 1, first = trkFitted(l, EACH, SWEEP, rounds(EACH)).curve, { near, range } = nearOf(l, last);
  if (range < 24) return first;
  const cost = (c: TrkCurve) => heardApart(y, kinds, every.map(t => curveAt(c, t))) + EACH * 0.25 * c.points.length;
  // (one that moves to its end does not stand still after it)
  let best = first, least = first.loop < 0 && l.how.subarray(Math.max(0, last - 40)).some(x => x & 255) ? Infinity : cost(first);
  const whole = (at: number[]) => { const c = trkFitted(line(at), EACH, SWEEP, () => [{ from: 0, length: at.length - 1, to: at.length - 1 }], true).curve, x = cost(c); if (x < least) { least = x; best = c; } };
  const at = [...trkTurnsOf(y, last, () => near), last], way = (i: number) => Math.sign(y[at[i + 1]] - y[at[i]]), pieces: [number, number][] = [];
  for (let i = 0; i + 1 < at.length; i++) for (let k = i + 2; k + 1 < at.length && k - i < POINTS_MAX - 2; k++) if (round(y[at[i]], y[at[k]]) <= near * 1.5 && way(i) === way(k)) { pieces.push([at[i], at[k]]); break; }
  // (the longest ones, and some of all)
  pieces.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  for (const [a, b] of pieces.filter((_, i) => i < 6 || i % Math.ceil(pieces.length / 10) === 0)) whole(every.slice(a, b + 1));
  if (least > y.length * 0.1) { const some = at.length > 11 ? every.slice(0, at[10] + 1) : every; if (some.length > 3) whole([...some, ...some.slice(0, -1).reverse()]); }
  return best;
}

// ---- widths of a note's own -----------------------------------------------------------------------------------------
/** the frames over which a sound is one to the ear */
const WINDOW = 50;
/** How far a stretch of widths is from another one: how far each frame is, and how far a second of them is heard to be. A
 *  sweep that is the same but for where it is has nearly the same sound over a second; one that stands still has not. */
function heardApart(a: ArrayLike<number>, kinds: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  const parts = Math.max(1, Math.round(a.length / WINDOW)), x = new Float64Array(HARMONICS), y = new Float64Array(HARMONICS);
  for (let k = 0; k < parts; k++) {
    const from = Math.round(k * a.length / parts), to = Math.round((k + 1) * a.length / parts), c = to - from;
    if (!c) continue;
    x.fill(0); y.fill(0);
    let px = 0, py = 0;
    for (let i = from; i < to; i++) { const { harmonics } = soundsOf(kinds[i]), p = harmonics[levelOf(a[i])], q = harmonics[levelOf(b[i])]; sum += widthsApart(a[i], b[i], kinds[i]); for (let h = 0; h < HARMONICS; h++) { x[h] += p[h]; y[h] += q[h]; px += p[h] * p[h]; py += q[h] * q[h]; } }
    let d = 0, mx = 0, my = 0;
    for (let h = 0; h < HARMONICS; h++) { x[h] /= c; y[h] /= c; d += (x[h] - y[h]) ** 2; mx += x[h] * x[h]; my += y[h] * y[h]; }
    // how much each of them changes in the stretch, and how strong it is
    const least = 0.02, far = Math.sqrt(d / Math.max(mx, least)), move = (p: number, m: number) => Math.sqrt(Math.max(0, p / c - m) / Math.max(m, least)), lost = move(px, mx) - move(py, my), db = Math.abs(10 * Math.log10(Math.max(px / c, least / 10) / Math.max(py / c, least / 10)));
    sum += c * Math.min(2, far * far / (far + 0.12) + Math.max(0, db - 1) / 12 + (lost > 0 ? lost * 0.6 : -lost * 0.3));
  }
  return sum;
}
/** what a command of a note's own has to put right at least, and the share of what is wrong without it that may be left */
const HOLD = 3, HOLD_SHARE = 0.6;
/** The notes whose width is better held by a command, and at what: one that hardly moves in the note and is another than
 *  the instrument has there. `free`: whether a note's row has room for a command. */
export function trkPulseHolds(voices: readonly TrkVoiceTrace[], kinds: readonly TrkKind[], notes: readonly TrkHeardNote[], rows: readonly number[], free: (n: TrkHeardNote) => boolean): Map<TrkHeardNote, number> {
  const out = new Map<TrkHeardNote, number>();
  voices.forEach((v, voice) => {
    const all = notes.filter(n => n.voice === voice).sort((a, b) => a.from - b.from), at = (n: TrkHeardNote) => rows[n.row] + n.delay;
    // the widths that are heard of each note, and in which frame after its start in the song
    const heard = all.map((n, i) => { const t: number[] = [], y: number[] = [], how: number[] = [], end = i + 1 < all.length ? at(all[i + 1]) : n.end; for (let u = Math.max(0, at(n)); u < Math.min(end, v.n, at(n) + LOOK); u++) if (v.level[u] && heardWith(v.ctrl[u])) { t.push(u - at(n)); y.push(v.pulse[u]); how.push(heardWith(v.ctrl[u])); } return { t, y, how }; });
    /** the instrument whose curve goes on, and the frames it has gone */
    interface Now { ins: number; age: number }
    const begin = (n: TrkHeardNote, was: Now): number => (kinds[n.ins].ins.pulseGoesOn && was.ins === n.ins ? was.age : 0);
    const lasts = (i: number): number => (i + 1 < all.length ? at(all[i + 1]) - at(all[i]) : 0);
    const played = (i: number, was: Now): number => { const { t, y, how } = heard[i], c = kinds[all[i].ins].ins.pulse, age = begin(all[i], was); return heardApart(y, how, t.map(k => curveAt(c, age + k))); };
    let now: Now = { ins: -1, age: 0 };
    all.forEach((n, i) => {
      const { y, how } = heard[i], next: Now = { ins: n.ins, age: begin(n, now) + lasts(i) };
      if (y.length > 2 && free(n)) {
        const is = played(i, now), need = Math.min(HOLD, Math.max(0.5, y.length * 0.15));
        if (is >= need) {
          const s = y.slice().sort((a, b) => a - b), some = new Set([0.5, 0.3, 0.7].map(q => Math.min(255, Math.round(s[Math.floor((s.length - 1) * q)] / 16))));
          let best = -1, least = Infinity;
          for (const arg of some) { const c = heardApart(y, how, y.map(() => arg * 16)); if (c < least) { least = c; best = arg; } }
          if (least < is * HOLD_SHARE && is - least >= need * 0.8) { out.set(n, best); now = { ins: -1, age: 0 }; return; }
        }
      }
      now = next;
    });
  });
  return out;
}
