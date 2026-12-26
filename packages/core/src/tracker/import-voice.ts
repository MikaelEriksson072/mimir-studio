/* The voices of a tune that is listened to (spec 10.10): what each of them plays frame by frame, cut into notes, and the
 * notes sorted into instruments by how they sound.
 *
 * A note is a stretch of a voice from the row its gate goes on in to the next one's. What it sounds like is a waveform
 * and a pitch in semitones for each frame, and its envelope. Two notes are of one instrument when these are the same but
 * for the note itself; a drum's pitches are its own whatever the note is. A pitch that moves without a new attack is
 * told apart: vibrato is taken off, a step or a glide to another note at a row is a note of its own that is tied to
 * the one before (`ties`), and the rest is the instrument's.
 */
import { CMD, STEPS_MAX, STEP_FRAMES_MAX, type TrkCurve, type TrkInstrument, type TrkStep } from './song';
import { trkTakeSlides } from './import-slide';

/** a voice's registers over the whole of the tune, one entry a frame */
export interface TrkVoiceTrace {
  n: number;
  ctrl: Uint8Array;
  /** the frequency in semitones over C-0, as the song's table has them once the tune's own tuning is taken off */
  pitch: Float32Array;
  freq: Uint16Array;
  ad: Uint8Array; sr: Uint8Array;
  pulse: Uint16Array;
  /** how often the gate went on since the frame before */
  on: Uint8Array;
  /** through the filter */
  route: Uint8Array;
  /** how loud it is, 0-1, by the SID's own envelope (0 with no waveform, or where its oscillator stands still) */
  level: Float32Array;
  /** 1 where the player keeps the voice silent, with no waveform or with the test bit, though the note's envelope would be
   *  up: an instrument that plays on there is heard where the tune is not */
  still: Uint8Array;
  /** 1 where the player has put the note out by an envelope of nothing, with its gate on: it has as good as no waveform there */
  out: Uint8Array;
  /** the envelope whatever the waveform is: 0-1 */
  env: Float32Array;
}

/** a note on a tie: the row it starts in and its frame, how many semitones over the note it is tied to it lies, and how
 *  many frames it takes to get there and by how much a frame (0: at once). `slides`: it goes there in a straight line and can
 *  take long: it glides to a note, or slides row by row, where the gate is let go (`shift` is no whole number then) */
export interface TrkTie { row: number; frame: number; shift: number; frames: number; by: number; slides?: 'glide' | 'slide' }
export interface TrkHeardNote {
  voice: number;
  row: number;
  /** the frames it is late in its row: a command of the row's says so. (A note a frame off its row is put right on it.) */
  delay: number;
  /** its first frame, the frame after its last, and the frame its gate is let go in (`end` or more: it is held) */
  from: number; end: number; off: number;
  /** frames that say how it sounds: as long as it is heard */
  len: number;
  /** those of them before its gate is let go for the restart of the next note */
  held: number;
  /** for each frame the pitch, with slides taken off */
  pitch: Float32Array;
  /** and in whole semitones with ties and vibrato taken off too, and whether that frame counts */
  tone: Int16Array;
  count: Float32Array;
  ties: TrkTie[];
  /** `at`: of a note that slides, the pitch that its depth is meant for, over C-0: `trkDepth` has it for others */
  vibrato: { speed: number; depth: number; delay: number; at?: number } | null;
  /** how far it is over the song's notes, in semitones: two voices a little apart sound wide. null: its pitch moves, and
   *  says nothing of that */
  fine: number | null;
  ad: number; sr: number; route: boolean;
  /** what the envelope is changed to in rows after its first */
  turns: { row: number; cmd: number; arg: number }[];
  /** the envelope that comes nearest without them */
  plain: { ad: number; sr: number };
  /** the envelope was emptied before it */
  hard: boolean;
  /** it is the rest of a long note that goes on another way: no attack of its own */
  legato: boolean;
  /** what it is played with: an instrument's number (0 the first) and the note's index (0: C-0) */
  ins: number; base: number;
}

const ATTACK_MS = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
/** what is left after a frame of falling, for each of the rates */
const FALL = ATTACK_MS.map(ms => Math.exp(-90 / (3 * ms)));
/** a voice's envelope over time, about: in the frames it has a waveform */
export function trkLevels(ctrl: Uint8Array, ad: Uint8Array, sr: Uint8Array, on: Uint8Array): Float32Array {
  const out = new Float32Array(ctrl.length), s: Env = { v: 0, up: false };
  for (let t = 0; t < ctrl.length; t++) {
    if (on[t]) s.up = true;
    envStep(s, ctrl[t] & 1, ad[t], sr[t], s.up && flipped(s, ctrl, t));
    out[t] = ctrl[t] & 0xf0 && !(ctrl[t] & 8) && s.v > 0.03 ? s.v : 0;
  }
  return out;
}
/** Whether a gate that comes on in a frame finds the envelope at nothing and is gone in the next. Where the attack comes late, as
 *  in most tunes, the SID counts down from 0 then: the note is at full level, and falls from there with its release. */
const flipped = (s: Env, ctrl: Uint8Array, t: number): boolean => s.v < 0.02 && !(ctrl[t + 1] & 1);

/** The semitones a tune's notes lie over the song's table, -0.5 to 0.5: what most of its steady frames say. */
export function trkTuning(voices: readonly { ctrl: Uint8Array; pitch: Float32Array; level: Float32Array }[]): number {
  let x = 0, y = 0;
  for (const v of voices) for (let t = 1; t < v.ctrl.length; t++) {
    if (!v.level[t] || v.ctrl[t] & 0x80 || v.pitch[t] < 12 || Math.abs(v.pitch[t] - v.pitch[t - 1]) > 0.005) continue;
    x += Math.cos(v.pitch[t] * 2 * Math.PI); y += Math.sin(v.pitch[t] * 2 * Math.PI);
  }
  return x || y ? Math.atan2(y, x) / (2 * Math.PI) : 0;
}

// ---- notes ----------------------------------------------------------------------------------------------------------
/** Cuts a voice into notes on the rows. `beside`: the notes that start too far from a row, which stay a part of the one
 *  before. `away`: the frames where the song as it was made of notes before did not go as the tune: their slides are taken out. */
export function trkVoiceNotes(v: TrkVoiceTrace, voice: number, rows: readonly number[], away: Uint8Array | null = null): { notes: TrkHeardNote[]; beside: number } {
  const starts: { row: number; at: number; delay: number }[] = [];
  let beside = 0, r = 0;
  for (let t = 0; t < v.n; t++) {
    if (!v.on[t]) continue;
    while (r + 1 < rows.length && rows[r + 1] <= t) r++;
    if (t < rows[0] - 2 || r >= rows.length - 1) continue;
    const late = t - rows[r], length = rows[r + 1] - rows[r], last = starts[starts.length - 1];
    // a note between two rows is late in its own: its row's command. The next row's is let go two frames before that row,
    // so this one has to be on before then, unless no note comes there
    let next = t + 1;
    while (next < v.n && next < rows[r + 1] + 2 && !v.on[next]) next++;
    const delay = late > 1 && (late < length - RESTART || (late === length - RESTART && next >= rows[r + 1] + 2)) && !(last && last.row >= r) ? late : 0;
    if (!delay && Math.min(late, length - late) > Math.min(2, (length - 1) >> 1)) beside++;
    // (a second attack within a row, or just before the next one's, is a part of the note's sound)
    const row = !delay && late * 2 > length && r + 2 < rows.length ? r + 1 : r;
    if (last && (last.row >= row || t - last.at < 3)) continue;
    starts.push({ row, at: t, delay });
  }
  // (silenced with no waveform or by the test bit to the end of it is let go too)
  const gone = (c: number) => !(c & 1) || (c & 8) !== 0 || !(c & 0xf0);
  const offAt = (at: number, end: number) => { let off = end; while (off > at && gone(v.ctrl[off - 1])) off--; return off === at ? Math.min(end, at + 1) : off; };
  // how long before a note this player lets the gate go, whatever the length of the note before: told by the long ones
  const gaps = new Map<number, number>();
  let long = 0;
  for (let i = 0; i + 1 < starts.length; i++) {
    const end = starts[i + 1].at, gap = end - offAt(starts[i].at, end);
    if (end - starts[i].at < 9 || v.out[end - gap]) continue;
    long++;
    if (gap && gap <= 4) gaps.set(gap, (gaps.get(gap) ?? 0) + 1);
  }
  const [gap, often] = [...gaps].reduce((a, b) => (b[1] > a[1] ? b : a), [2, 0]), restart = often > long * 0.12 ? Math.max(2, gap) : 2;
  const notes = starts.map((s, i): TrkHeardNote => {
    const end = i + 1 < starts.length ? starts[i + 1].at : v.n;
    const off = offAt(s.at, end);
    // (let go for the few frames before the next note: its restart, not the end of this one)
    const cut = end - off <= (v.out[off] ? 2 : restart) && i + 1 < starts.length, held = Math.max(1, (cut ? off : end) - s.at);
    // (but it is heard a frame or so longer, and with other waveforms than one that goes on)
    let len = held;
    while (s.at + len < end && v.level[s.at + len] > 0) len++;
    const at = Math.min(s.at + 1, s.at + held - 1);
    return {
      voice, row: s.row, delay: s.delay, from: s.at, end, off: cut ? end : off, len, held, pitch: v.pitch, tone: new Int16Array(len), count: new Float32Array(len), ties: [], vibrato: null,
      ad: usual(v.ad, at, Math.min(end, off)), sr: usual(v.sr, at, Math.min(end, off)), route: usual(v.route, at, Math.min(end, off)) === 1,
      turns: [], plain: { ad: 0, sr: 0 }, hard: false, legato: false, fine: null,
      ins: 0, base: 0,
    };
  });
  for (const n of notes) { n.pitch = v.pitch.subarray(n.from, n.from + n.len); if (away) trkTakeSlides(v, n, rows, away); readTone(v, n, rows); }
  const all = notes.flatMap(n => parts(v, n, rows));
  // (a part of a note goes on from the level that the song has there)
  let level = { v: 0, up: true };
  for (const n of all) level = envelope(v, n, rows, n.legato ? level : { v: n.from ? v.env[n.from - 1] : 0, up: true });
  // (the envelope was that of neither note in the frame before, and is down: it was emptied. A note may end with sustain 0
  // and no release as its own: then what it begins with tells it)
  all.forEach((n, i) => { const t = n.from - 1, sr = v.sr[t]; n.hard = i > 0 && !n.legato && !(v.ctrl[t] & 1) && v.env[t] < 0.25 && sr !== all[i - 1].sr && (sr !== n.sr || ((sr & 15) < 2 && sr !== v.sr[Math.min(n.from + 1, n.end - 1)])); });
  return { notes: all, beside };
}
/** an envelope's level, 0-1. `up`: it still rises */
interface Env { v: number; up: boolean }
/** what it does in a frame. Below its sustain it goes on down */
function envStep(s: Env, gate: number, ad: number, sr: number, flips = false): void {
  if (!gate) { s.up = false; s.v *= FALL[sr & 15]; return; }
  // (an attack that is done within the frame leaves the rest of it to the decay)
  let rest = 1;
  if (s.up) {
    const takes = (1 - s.v) * ATTACK_MS[ad >> 4] / 20;
    if (takes > 1) { s.v += 20 / ATTACK_MS[ad >> 4]; return; }
    s.v = 1; s.up = false; rest = 1 - takes;
    if (flips) return;
  }
  s.v = Math.max((sr >> 4) / 15 > s.v ? 0 : (sr >> 4) / 15, s.v * FALL[ad & 15] ** rest);
}
/** how much nearer the envelope has to come for another one than the usual, or a command: in frames at full level, and as a share */
const ENV_LEAST = 0.5, ENV_SHARE = 0.7;
/** The envelope of a note whose player changes it while it sounds (a swell, an accent where the attack is made short in the
 *  middle of the note): the one that comes nearest to what is heard, and in the rows after it a command where the
 *  change is one that is heard. A note with one envelope all through keeps it. `from`: the envelope as it begins; what it
 *  is at its end comes back. */
function envelope(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[], from: Env): Env {
  // (one with slides was not cut into parts that have an envelope each)
  const end = n.from + Math.min(n.held, n.ties.some(t => t.slides) ? 3000 : 400), pairs = new Set<number>();
  for (let t = Math.min(n.from + 1, end - 1); t < end; t++) pairs.add((v.ad[t] << 8) | v.sr[t]);
  // (a part of a note: its own, or that of the whole. One that is let go as it begins has steps with no gate at all, so it does
  // not come down to another level in the frame or two that the tune has it on for)
  const whole = (n.ad << 8) | n.sr, shut = n.legato && n.off - n.from < 3;
  if (n.legato) { const to = Math.max(n.from + 1, Math.min(n.end, n.off)); n.ad = usual(v.ad, n.from, to); n.sr = usual(v.sr, n.from, to); pairs.add(whole); pairs.add((n.ad << 8) | n.sr); }
  const some = (of: (p: number) => number) => [...new Set([...pairs].map(of))].slice(0, 6), ads = some(p => p >> 8), srs = some(p => p & 255);
  const late = trkEarly(n, rows);
  let last = from;
  const flips = from.up && flipped(from, v.ctrl, n.from);
  /** how far the envelope is from the tune's with these, and the commands of rows after the first */
  const cost = (ad: number, sr: number, turns: readonly { row: number; cmd: number; arg: number }[]): number => {
    const s = { ...from };
    let sum = 0, k = 0;
    for (let t = n.from; t < end; t++) {
      if (k < turns.length && t >= rows[turns[k].row] + late) { if (turns[k].cmd === CMD.ad) ad = turns[k].arg; else sr = turns[k].arg; k++; }
      if (t > n.from && v.on[t]) s.up = true;
      envStep(s, shut ? 0 : v.ctrl[t] & 1, ad, sr, t > n.from ? s.up && flipped(s, v.ctrl, t) : flips);
      if (!quiet(v.ctrl[t])) sum += Math.abs(s.v - v.env[t]);
    }
    last = s;
    return sum;
  };
  /** the envelope at the note's end, as it is now */
  const over = (): Env => { cost(n.ad, n.sr, n.turns); return end < n.from + n.held ? { v: v.env[n.from + n.held - 1], up: false } : last; };
  n.plain = { ad: n.ad, sr: n.sr };
  if (pairs.size < 2) return over();
  let now = cost(n.ad, n.sr, []);
  // (one that has the note silent gives way to any that is nearer, however short the note)
  let all = 0;
  for (let t = n.from; t < end; t++) if (!quiet(v.ctrl[t])) all += v.env[t];
  const usually = now, best = { ad: n.ad, sr: n.sr, cost: now * ENV_SHARE }, least = all > 0.2 && usually > all * 0.7 ? 0 : ENV_LEAST;
  for (const ad of ads) for (const sr of srs) { const c = cost(ad, sr, []); if (c < best.cost && c < usually - least) { best.ad = ad; best.sr = sr; best.cost = c; } }
  // with the envelope the note begins with, or that one, and the changes in the rows they are made in
  const turned = (ad: number, sr: number, c: number) => {
    const turns: { row: number; cmd: number; arg: number }[] = [];
    let a = ad, s = sr;
    for (let r = n.row + 1; r < rows.length && rows[r] + late < end - 1 && turns.length < 24; r++) {
      const t = Math.min(end - 1, rows[r] + late + 1);
      if (v.ad[t] === a && v.sr[t] === s) continue;
      let put: { row: number; cmd: number; arg: number } | null = null;
      for (const x of [{ row: r, cmd: CMD.ad, arg: v.ad[t] }, { row: r, cmd: CMD.sr, arg: v.sr[t] }]) {
        if (x.arg === (x.cmd === CMD.ad ? a : s)) continue;
        const y = cost(ad, sr, [...turns, x]);
        if (y < c * 0.85 && y < c - ENV_LEAST) { c = y; put = x; }
      }
      if (!put) continue;
      turns.push(put); if (put.cmd === CMD.ad) a = put.arg; else s = put.arg;
    }
    return { ad, sr, turns, cost: c };
  };
  if (best.ad !== n.ad || best.sr !== n.sr) { n.ad = best.ad; n.sr = best.sr; now = best.cost; n.plain = { ad: n.ad, sr: n.sr }; }
  const t0 = Math.min(n.from + 1, end - 1), ways = [turned(n.ad, n.sr, now)];
  // (a row changes one half of it: the other is what it is to be from the start)
  for (const sr of srs) if (v.ad[t0] !== n.ad || sr !== n.sr) ways.push(turned(v.ad[t0], sr, cost(v.ad[t0], sr, [])));
  const way = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
  if (way.turns.length && way.cost < now * ENV_SHARE && way.cost < now - ENV_LEAST) { n.ad = way.ad; n.sr = way.sr; n.turns = way.turns; }
  return over();
}
/** whether a note's own row has the command of a slide: there is room for no other */
const slidesOff = (n: TrkHeardNote): boolean => n.ties.some(t => t.slides && t.row === n.row);
/** the frames before a row in which the tracker reads it */
const RESTART = 2;
/** the frames from a note to the start of its row as the song plays it: what it is put right by */
export const trkEarly = (n: TrkHeardNote, rows: readonly number[]): number => n.from - rows[n.row] - n.delay;
/** the frames a note goes one way at least before the rest of it is taken for another, when it is the first time */
const SETTLED = 40;
/** Whether a note's pitch, in one waveform, goes from one semitone to others little by little all the time after its
 *  beginning: that is one way to go on, which a pitch curve has, however many semitones it passes. */
function glides(v: TrkVoiceTrace, n: TrkHeardNote): boolean {
  let low = Infinity, high = -Infinity;
  if (n.len > GLIDES_MAX) return false;
  for (let t = 5; t < n.len; t++) {
    if (!n.count[t] || !n.count[t - 1]) continue;
    if ((v.ctrl[n.from + t] ^ v.ctrl[n.from + t - 1]) & 0xf0) return false;
    if (Math.abs(n.pitch[t] - n.pitch[t - 1]) > 0.5 && !n.ties.some(x => x.frame === t)) return false;
    low = Math.min(low, n.tone[t]); high = Math.max(high, n.tone[t]);
  }
  return high > low;
}
/** the frames of such a note at the most: a curve is made of that many */
const GLIDES_MAX = 500;
/** A long note that goes on another way at a row (an arpeggio of another chord, another waveform) as notes of their own,
 *  each but the first without an attack. So a melody goes on also while its last note dies away: there the steps of
 *  these notes keep the gate off. */
function parts(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[]): TrkHeardNote[] {
  const len = n.len, gone = n.off - n.from, late = trkEarly(n, rows), cuts: { row: number; at: number }[] = [];
  if (len <= SETTLED) return [n];
  const one = glides(v, n), same = (a: number, b: number) => (one || n.tone[a] === n.tone[b]) && v.ctrl[n.from + a] >> 4 === v.ctrl[n.from + b] >> 4;
  const look = (settled: number) => {
    let start = 0;
    cuts.length = 0;
    for (let r = n.row + 1; r < rows.length - 1; r++) {
      const b = rows[r] - n.from + late, e = Math.min(len, rows[r + 1] - n.from + late), age = b - start;
      if (b >= len - 2) break;
      if (n.ties.some(t => t.slides && b >= t.frame && b < t.frame + t.frames)) continue;
      if (age < (cuts.length ? Math.min(settled, b > gone ? e - b : 2 * (e - b)) : settled)) continue;
      // the frames it went round in till now: the row goes on so, or not
      const from = Math.max(start + Math.min(6, age >> 1), b - 64);
      let lag = 1, best = 0;
      for (let k = 1; k <= Math.min(48, (b - from) >> 1) && best < 0.95; k++) { let c = 0; for (let t = from + k; t < b; t++) if (same(t, t - k)) c++; const share = c / (b - from - k); if (share > best + 0.05) { best = share; lag = k; } }
      if (best < 0.7) continue;
      let wrong = 0;
      for (let t = b; t < e; t++) if (!same(t, b - lag + (t - b) % lag) && n.count[t]) wrong++;
      if (wrong < Math.max(2, (e - b) * 0.25)) continue;
      cuts.push({ row: r, at: b }); start = b;
    }
  };
  look(SETTLED);
  if (cuts.length) look(16);
  if (!one) longer(v, n, rows, cuts, late);
  if (!cuts.length) return [n];
  const out: TrkHeardNote[] = [];
  for (let i = 0; i <= cuts.length; i++) {
    const a = i ? cuts[i - 1].at : 0, b = i < cuts.length ? cuts[i].at : n.len, last = i === cuts.length;
    // (a step of the pitch in the frames after the cut that belongs to its row is the part's own pitch)
    const past = (t: TrkHeardNote['ties'][number]) => i > 0 && (t.frame <= a || t.row <= cuts[i - 1].row);
    let above = 0;
    for (const t of n.ties) if (past(t)) above = t.shift;
    const up = Math.round(above);
    out.push({
      ...n, turns: [], row: i ? cuts[i - 1].row : n.row, delay: i ? 0 : n.delay, from: n.from + a, end: last ? n.end : n.from + b, off: a >= gone ? (last ? n.end : n.from + b) : b > gone ? n.off : last ? n.off : n.from + b, len: b - a, held: last ? Math.max(1, n.held - a) : b - a, pitch: above ? n.pitch.slice(a, b).map(x => x + above) : n.pitch.subarray(a, b), tone: n.tone.slice(a, b).map(x => x + up), count: n.count.slice(a, b),
      ties: n.ties.filter(t => !past(t) && t.frame < b).map(t => ({ ...t, frame: t.frame - a, shift: t.shift - up })), vibrato: n.vibrato && { ...n.vibrato, delay: i ? 0 : n.vibrato.delay }, hard: n.hard && !i, legato: i > 0,
    });
  }
  return out;
}
/** A stretch between two cuts that goes on in ever new ways has more steps than an instrument, and would stand still from
 *  there on: it is cut every so many rows, as few times as will do. */
function longer(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[], cuts: { row: number; at: number }[], late: number): void {
  const fits = (a: number, b: number) => {
    const wave: number[] = [], tone: number[] = [], to = Math.min(b, a + LOOK);
    for (let t = a; t < to; t++) { wave.push(v.ctrl[n.from + t] & 0xfe); tone.push(n.tone[t]); }
    const { steps, loop } = stepsOf(wave, tone, tone.map(() => false)), p = trkPlayedSteps({ ...blank(n), steps, stepLoop: loop }, b - a);
    let wrong = 0;
    for (let t = a; t < b; t++) if (n.count[t] && (p.tone[t - a] !== n.tone[t] || (p.wave[t - a] ^ v.ctrl[n.from + t]) & 0xf0)) wrong++;
    return wrong < Math.max(12, (b - a) * 0.08);
  };
  const all = [{ row: n.row, at: 0 }, ...cuts], more: { row: number; at: number }[] = [];
  all.forEach((c, i) => {
    const end = i + 1 < all.length ? all[i + 1].at : n.len;
    if (end - c.at <= SETTLED || fits(c.at, end)) return;
    for (let q = 32; q; q >>= 1) {
      const at: { row: number; at: number }[] = [];
      for (let r = c.row + q; r < rows.length - 1 && rows[r] - n.from + late < end - 2; r += q) at.push({ row: r, at: rows[r] - n.from + late });
      if (at.length && [c, ...at].every((x, k) => fits(x.at, k < at.length ? at[k].at : end))) { more.push(...at); return; }
    }
  });
  if (more.length) { cuts.push(...more); cuts.sort((a, b) => a.at - b.at); }
}
/** the value most of these frames have */
function usual(a: Uint8Array, from: number, to: number): number {
  const n = new Map<number, number>();
  let best = a[Math.min(from, a.length - 1)], most = 0;
  for (let t = from; t < Math.min(to, from + 64); t++) { const k = (n.get(a[t]) ?? 0) + 1; n.set(a[t], k); if (k > most) { most = k; best = a[t]; } }
  return best;
}

/** the frames a vibrato goes one way at the most */
const SWING_MAX = 63;
/** a note's pitches: how long its arpeggio is, its vibrato taken off, its ties found */
function readTone(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[]): void {
  const len = n.len, p = n.pitch, o = n.from;
  for (let t = 0; t < len; t++) n.count[t] = v.level[o + t] ? 1 : 0;
  // (the gate goes on a frame before the pitch is there: that frame still has the note before)
  if (len > 1 && o && v.freq[o] === v.freq[o - 1] && v.freq[o] !== v.freq[o + 1]) n.count[0] = 0;
  const lag = arpeggio(v, n), flat = p.slice();
  const turns: number[] = [];
  const sizes: number[] = [];
  let first = -1;
  // each place of the arpeggio by itself: a run of pitches that move little by little (a slide stands still by now: it is no part of them)
  const slid = new Uint8Array(len);
  for (const x of n.ties) slid.fill(1, x.frame, x.frame + x.frames + 1);
  for (let k = 0; k < lag; k++) for (let a = k; a < len;) {
    let b = a + lag;
    while (b < len && slid[b] === slid[b - lag] && Math.abs(p[b] - p[b - lag]) < 0.75 && v.ctrl[o + b] >> 4 === v.ctrl[o + b - lag] >> 4) b += lag;
    const m = Math.round((b - a) / lag);
    if (m >= 6) {
      const x = (i: number) => p[a + i * lag], at: number[] = [];
      let dir = 0, edge = x(0);
      for (let i = 1; i < m; i++) {
        const d = x(i) - x(i - 1), s = d > 0.004 ? 1 : d < -0.004 ? -1 : 0;
        if (s && dir && s !== dir) { const size = Math.abs(x(i - 1) - edge); if (size > 0.03) { at.push(i - 1); if (at.length > 1) sizes.push(n.ties.length ? size * Math.pow(2, (v.pitch[o + a + (i - 1) * lag] - v.pitch[o + first]) / 12) : size); } edge = x(i - 1); }
        if (s) { if (!dir && first < 0) first = a + (i - 1) * lag; dir = s; }
      }
      // (beside a slide, a pitch that turns now and then does not swing)
      if (at.length >= 2 && (!n.ties.length || (at[at.length - 1] - at[0]) * lag <= SWING_MAX * (at.length - 1))) {
        for (let i = 1; i < at.length; i++) turns.push((at[i] - at[i - 1]) * lag);
        // the middle of the swing: the mean over the whole of one, less at the ends
        const w = Math.max(1, Math.round((at[at.length - 1] - at[0]) / (at.length - 1)));
        for (let i = 0; i < m; i++) { const h = Math.min(w, i, m - 1 - i); let s = 0; for (let j = i - h; j <= i + h; j++) s += x(j); flat[a + i * lag] = i < at[0] && i + w < m ? Math.min(Math.max(s / (2 * h + 1), flat[a + i * lag] - 1), flat[a + i * lag] + 1) : s / (2 * h + 1); }
      }
    }
    a = b;
  }
  if (turns.length && sizes.length) {
    turns.sort((a, b) => a - b);
    const speed = turns[turns.length >> 1], delay = Math.max(0, Math.min(255, first)), depth = Math.round(sizes.reduce((x, y) => x + y, 0) / sizes.length * 32 / speed);
    if (speed >= 2 && speed <= SWING_MAX) {
      // (in a slide it stays the same in the frequency, which is another size at each pitch)
      if (n.ties.length) n.vibrato = { speed, depth: middle(sizes) * 32 / speed, delay, at: v.pitch[o + first] };
      else if (depth >= 1) n.vibrato = { speed, depth: Math.min(15, depth), delay };
    }
  }
  // whole semitones, each kept until the pitch is clearly nearer to another
  for (let t = 0; t < len; t++) {
    const was = t >= lag ? n.tone[t - lag] : t ? n.tone[t - 1] : NaN, f = flat[t];
    n.tone[t] = Math.abs(f - was) < 0.62 ? was : Math.max(-16, Math.round(f));
  }
  // (its frames that stand still, or come again as they were in its arpeggio; nearly all of them have to be the same way off)
  const off: number[] = [];
  let heard = 0;
  for (let t = lag; t < len; t++) if (n.count[t] && !slid[t] && !(v.ctrl[o + t] & 0x80)) { heard++; if (Math.abs(p[t] - p[t - lag]) < 0.004) off.push(p[t] - n.tone[t]); }
  if (off.length > 1 && off.length * 2 >= heard) { const m = middle(off); if (off.filter(x => Math.abs(x - m) < 0.05).length >= off.length * 0.8) n.fine = m; }
  findTies(v, n, rows, flat, lag);
}
/** how far over its first pitch a note is by its ties at frame `t`: as it is heard, or (`set`) the note that the tracker takes
 *  the size of a vibrato from, which is where a glide goes to from its start on, and a slide leaves as it was */
export function trkAbove(n: TrkHeardNote, t: number, set = false): number {
  let up = 0;
  for (const x of n.ties) if (set ? x.slides !== 'slide' && x.frame <= t : x.frame + x.frames <= t) up = x.shift;
  return up;
}
/** the depth of a vibrato of its own that is set at frame `t` of a note */
export function trkDepth(n: TrkHeardNote, t: number): number {
  const { depth, at } = n.vibrato!;
  return Math.min(15, at === undefined ? depth : Math.round(depth * Math.pow(2, (at - n.base - trkAbove(n, t, true)) / 12)));
}
/** the frames after which a note's pitches come again, 1: it has no arpeggio */
function arpeggio(v: TrkVoiceTrace, n: TrkHeardNote): number {
  const p = n.pitch, o = n.from, len = n.len, from = Math.min(6, len >> 1);
  let best = 1, most = 0;
  for (let k = 1; k <= Math.min(24, (len - from) >> 1); k++) {
    let c = 0, same = 0;
    for (let t = from + k; t < len; t++) { c++; if (Math.abs(p[t] - p[t - k]) < 0.75 && (v.ctrl[o + t] ^ v.ctrl[o + t - k]) < 16) same++; }
    if (c && same / c > most + 0.08) { most = same / c; best = k; }
    if (most > 0.93) break;
  }
  return best;
}
/** the frames a glide to another note may last: what goes on for longer is a slide */
const GLIDE_MAX = 64;
/** steps and glides to another note at a row, with the gate still on */
function findTies(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[], flat: Float32Array, lag: number): void {
  const len = Math.min(n.len, n.off - n.from), late = trkEarly(n, rows), tone = n.tone, p = n.pitch, slides = n.ties;
  let there = 0;
  n.ties = [];
  for (let r = n.row + 1; r < rows.length - 1; r++) {
    const b = rows[r] - n.from + late;
    if (b >= len - 1) break;
    // (on its way to a note it does not leave for another one)
    if (b < 3 || b < there || slides.some(t => t.row === r || (b >= t.frame - 1 && b <= t.frame + t.frames))) continue;
    const size = Math.max(lag, Math.min(rows[r + 1] - rows[r], len - b));
    let done = false;
    for (const x of [0, -1, 1, 2]) {
      const c = b + x;
      if (c - lag < 1 || c + Math.max(lag, 2) > len) continue;
      const d = tone[c] - tone[c - lag];
      // (a pitch that goes there little by little does not step)
      if (!d || Math.abs(d) > 48 || Math.abs(p[c] - p[c - lag]) < Math.abs(d) / 2) continue;
      let same = true;
      for (let j = 0; j < Math.min(size, len - c) && same; j++) same = tone[c + j] - tone[c + (j % lag) - lag] === d;
      for (let j = 1; j <= Math.max(2, lag) && same; j++) same = c - j - lag < 0 || tone[c - j] === tone[c - j - lag];
      if (!same || v.ctrl[n.from + c] >> 4 !== v.ctrl[n.from + c - lag] >> 4) continue;
      n.ties.push({ row: r, frame: c, shift: d, frames: 0, by: 0 });
      for (let t = c; t < n.len; t++) tone[t] -= d;
      done = true;
      break;
    }
    if (done || lag > 1) continue;
    // a glide: the pitch leaves its place about here, goes one way and comes to rest
    let c = b - 1;
    while (c < b + 3 && c + 1 < len && Math.abs(flat[c + 1] - flat[c]) < 0.03) c++;
    if (c >= b + 3 || c + 1 >= len) continue;
    const dir = Math.sign(flat[c + 1] - flat[c]);
    // (a drum that falls has been on its way since before)
    if (c && (flat[c] - flat[c - 1]) * dir > 0.3) continue;
    let e = c + 1;
    while (e + 1 < len && (flat[e + 1] - flat[e]) * dir > 0.012 && Math.abs(flat[e + 1] - flat[e]) < 4) e++;
    const d = Math.round(flat[e] - flat[c]), frames = e - c;
    if (!d || Math.abs(d) > 48 || Math.abs(flat[e] - flat[c] - d) > 0.35 || frames < 2 || c < 3) continue;
    let rest = 0;
    while (e + rest + 1 < len && Math.abs(flat[e + rest + 1] - flat[e]) < 0.4) rest++;
    if (rest < 4 && e + rest + 1 < len) continue;
    // (one that is on its way yet as the note is let go stays where it got to: that is no note it goes to)
    if (rest < 2 || frames > GLIDE_MAX || e + 1 >= n.held) continue;
    // (what is smoothed over a vibrato is still on its way where the pitch itself is there at once)
    const f = v.freq[n.from + e], step = Math.abs(p[c] - flat[e]) < 0.5;
    if (!step) there = e;
    n.ties.push({ row: r, frame: c, shift: d, frames: step ? 0 : frames, by: step ? 0 : Math.max(Math.abs(f - v.freq[n.from + c]), Math.abs(f * (1 - Math.pow(2, -d / 12)))) / frames });
    for (let t = c; t < n.len; t++) { if (t > c && t < e) { if (!step) n.count[t] = 0; tone[t] = tone[c - 1]; } else if (t >= e) tone[t] -= d; }
  }
  // (so far each step says how far it goes, and the slides where they get to without the steps)
  n.ties = [...slides, ...n.ties].sort((a, b) => a.frame - b.frame);
  let slid = 0, more = 0;
  for (const t of n.ties) { if (t.slides) slid = t.shift; else more += t.shift; t.shift = slid + more; }
}

// ---- instruments ----------------------------------------------------------------------------------------------------
/** the frames of a note that are compared */
const LOOK = 240;
/** An instrument while it is made: what its steps come to frame by frame, and the notes that have it. `like`: the one
 *  whose notes by chance have an attack it has: which they are is another matter each time the tune goes round.
 *  `sways`: it has a pitch curve and no vibrato: what its notes have of one is in the curve, or in a command of the note's.
 *  `sweep`: a pulse width that goes on over its notes. */
export interface TrkKind { ins: TrkInstrument; wave: Uint8Array; tone: Int16Array; abs: Uint8Array; notes: TrkHeardNote[]; route: boolean; low: number; like?: TrkKind; sways?: boolean; sweep?: TrkCurve }

/** the steps of an instrument as they are heard, the frame of the test bit first */
export function trkPlayedSteps(i: TrkInstrument, n: number): { wave: Uint8Array; tone: Int16Array; abs: Uint8Array } {
  const wave = new Uint8Array(n), tone = new Int16Array(n), abs = new Uint8Array(n);
  let k = 0, left = i.steps[0].frames + (i.test ? 1 : 0);
  for (let t = 0; t < n; t++) {
    if (t && !left) { if (k + 1 < i.steps.length) k++; else if (i.stepLoop >= 0) k = i.stepLoop; else left = n; if (!left) left = i.steps[k].frames; }
    if (left) left--;
    wave[t] = i.steps[k].wave; tone[t] = i.steps[k].pitch; abs[t] = i.steps[k].abs ? 1 : 0;
  }
  if (i.test && n) wave[0] = 0x09;
  return { wave, tone, abs };
}

interface Fit { cost: number; base: number }
/** How badly a note is played with these steps, 0 (as it is) to 1 and over, and as which note. */
function fit(v: TrkVoiceTrace, n: TrkHeardNote, k: { wave: Uint8Array; tone: Int16Array; abs: Uint8Array; low: number }, loose: boolean): Fit {
  const len = Math.min(n.len, k.wave.length, LOOK), votes = new Map<number, number>();
  let base = n.tone[0] - k.tone[0], most = 0;
  for (let t = 0; t < len; t++) if (n.count[t] && !k.abs[t]) {
    const d = n.tone[t] - k.tone[t], c = (votes.get(d) ?? 0) + (((k.wave[t] ^ v.ctrl[n.from + t]) & 0xf0) === 0 ? 1 : 0.2);
    votes.set(d, c);
    if (c > most) { most = c; base = d; }
  }
  if (!most) base = 48;
  let best = costAs(v, n, k, loose, len, base = Math.max(0, Math.min(95, base)));
  // (a frame of noise says as much as the one frame of the note after it: the note is the one that fits better)
  if (best) for (const [d, c] of votes) if (c >= most && d !== base && d >= 0 && d <= 95) { const x = costAs(v, n, k, loose, len, d); if (x < best) { best = x; base = d; } }
  return { cost: best, base };
}
/** the same as the note `base` */
function costAs(v: TrkVoiceTrace, n: TrkHeardNote, k: { wave: Uint8Array; tone: Int16Array; abs: Uint8Array; low: number }, loose: boolean, len: number, base: number): number {
  let sum = 0, bad = 0, open = 0;
  // (one that is not heard at all, a gate that goes on with no waveform, is silent all through)
  const mute = !n.count.includes(1);
  for (let t = 0; t < len; t++) {
    const c = v.ctrl[n.from + t];
    if (n.legato && n.from + t < n.off && !(c & 1) && k.wave[t] & 1) open++;
    const still = v.still[n.from + t] || (mute && quiet(c)), w = n.count[t] ? (t < 6 ? 2.5 : 1) : t < 3 ? 0.5 : still ? 1 : 0;
    if (!w) continue;
    // (kept silent: only an instrument that sounds there is wrong. That it is silent too says nothing of the frames that
    // are heard, and must not make their faults look small)
    if (still && (mute || t >= 3)) { if (!quiet(k.wave[t])) { sum += w; bad += w; } continue; }
    sum += w;
    // (one with no attack has the gate of its steps; what the row lets go is let go whatever they have)
    if ((c ^ k.wave[t]) & (n.legato && n.from + t < n.off ? 0xf7 : 0xf6)) bad += w;
    else if (k.abs[t] ? n.tone[t] !== k.tone[t] : n.tone[t] !== k.tone[t] + base) bad += loose && n.tone[t] === k.tone[t] + k.low && t < 24 ? w * 0.1 : w;
  }
  // (what dies away in the tune must not be held up: nothing of its pitch and its waveform makes good for that)
  return (sum ? bad / sum : 0) + (open > 3 ? 1 : 0);
}
/** the frames a note is heard in and an instrument is silent */
function hushed(n: TrkHeardNote, k: { wave: Uint8Array }): number {
  let c = 0;
  for (let t = Math.min(n.len, k.wave.length, LOOK) - 1; t >= 0; t--) if (n.count[t] && quiet(k.wave[t])) c++;
  return c;
}
/** the frames a note has its gate on in and an instrument has let it go: nothing in a row holds it there */
function dropped(v: TrkVoiceTrace, n: TrkHeardNote, k: { wave: Uint8Array }): number {
  let c = 0;
  if (!n.legato) for (let t = Math.min(n.off - n.from, n.len, k.wave.length) - 1; t >= 0; t--) if (v.ctrl[n.from + t] & 1 && !(k.wave[t] & 1)) c++;
  return c;
}
/** how far a note's envelope is from an instrument's, 0-2 */
function envApart(n: TrkHeardNote, k: { ins: TrkInstrument }): number {
  const a = (x: number, y: number) => (Math.abs((x >> 4) - (y >> 4)) + Math.abs((x & 15) - (y & 15))) / 30;
  return a(n.ad, k.ins.ad) + a(n.sr, k.ins.sr);
}
/** what a different envelope or way through the filter counts */
function apart(n: TrkHeardNote, k: { ins: TrkInstrument; route: boolean }): number {
  return (n.ad === k.ins.ad && n.sr === k.ins.sr ? 0 : 0.13 + 0.3 * envApart(n, k)) + (n.route === k.route ? 0 : 0.12) + (n.legato === (k.ins.restart === 'legato') ? 0 : 1);
}

/** the same for an instrument that is to go: one half of the envelope can be a command of the note's, but not of one whose
 *  row has a command already: how late the note is, or when it is let go in its own row, where the instrument does not
 *  let it go */
function mended(v: TrkVoiceTrace, n: TrkHeardNote, k: { ins: TrkInstrument; route: boolean; wave: Uint8Array }, rows: readonly number[]): number {
  const a = n.ad !== k.ins.ad, s = n.sr !== k.ins.sr, taken = n.delay > 0 || (n.off < Math.min(n.end, rows[n.row + 1]) && (k.wave[n.off - n.from] & 1) !== 0);
  if (n.legato !== (k.ins.restart === 'legato') || dropped(v, n, k) > 3) return 1;
  return (a && s) || ((a || s) && slidesOff(n)) ? apart(n, k) : (a || s ? (taken ? 0.08 + 0.5 * envApart(n, k) : 0.03) : 0) + (n.route === k.route ? 0 : 0.12);
}

/** notes that are the same to the frame: they are looked at once, and have one instrument */
interface Group { notes: TrkHeardNote[]; kind: TrkKind | null }
/** the most sounds that are told apart before the nearest are made one: a tune with more of them is noise */
const KINDS_MAX = 300;
/** Sorts the notes into instruments, `max` at most, and gives each note its instrument and its base. `forced`: some that
 *  are not alike had to be made one. */
export function trkSortNotes(voices: readonly TrkVoiceTrace[], notes: readonly TrkHeardNote[], max: number, rows: readonly number[]): { kinds: TrkKind[]; forced: boolean } {
  const same = new Map<string, Group>();
  for (const n of notes) {
    let key = `${n.ad} ${n.sr} ${n.route ? 1 : 0} ${n.legato ? 1 : 0} ${n.delay || slidesOff(n) ? 1 : 0} ${n.len}`;
    const v = voices[n.voice], low = n.tone[Math.min(n.len - 1, 8)];
    // (one with no attack has the gate of its steps: one that dies away is another than one that is held)
    for (let t = 0; t < Math.min(n.len, LOOK); t++) key += String.fromCharCode(32 + (v.ctrl[n.from + t] & (n.legato && n.from + t < n.off ? 0xff : 0xfe)), 200 + n.tone[t] - (t < 12 ? 0 : low), n.count[t] ? 1 : 0);
    const g = same.get(key);
    if (g) g.notes.push(n); else same.set(key, { notes: [n], kind: null });
  }
  // the longest and the most played first: they say what an instrument is, the others are held against them
  const weight = (g: Group) => g.notes[0].len * Math.sqrt(g.notes.length), groups = [...same.values()].sort((a, b) => weight(b) - weight(a));
  let kinds: TrkKind[] = [];
  const raw = (n: TrkHeardNote): TrkKind => {
    const v = voices[n.voice], len = Math.min(n.len, LOOK);
    const k: TrkKind = { ins: blank(n), wave: new Uint8Array(len), tone: new Int16Array(len), abs: new Uint8Array(len), notes: [], route: n.route, low: 0 };
    const low = k.low = tonic(n);
    for (let t = 0; t < len; t++) { k.wave[t] = v.ctrl[n.from + t]; k.tone[t] = n.tone[t] - low; }
    return k;
  };
  const give = (g: Group, k: TrkKind, base: number) => { g.kind = k; for (const n of g.notes) { n.base = base; k.notes.push(n); } };
  /** the instrument that plays these notes best, null: none within `limit` */
  const nearest = (g: Group, limit: number, loose: boolean, more: (n: TrkHeardNote, k: TrkKind) => number, not: TrkKind | null = null): { kind: TrkKind; cost: number; base: number } | null => {
    const n = g.notes[0], v = voices[n.voice];
    let best: { kind: TrkKind; cost: number; base: number } | null = null, cost = limit;
    for (const k of kinds) {
      if (k === not) continue;
      const m = more(n, k);
      if (m >= cost) continue;
      const f = fit(v, n, k, loose);
      if (f.cost + m < cost) { cost = f.cost + m; best = { kind: k, cost, base: f.base }; }
    }
    return best;
  };
  for (const g of groups) {
    const near = nearest(g, kinds.length < KINDS_MAX ? 0.1 : Infinity, true, apart);
    if (near) { give(g, near.kind, near.base); continue; }
    const k = raw(g.notes[0]);
    kinds.push(k); give(g, k, tonic(g.notes[0]));
  }
  const found = kinds.length;
  const settle = (which: readonly TrkKind[] = kinds) => { for (const k of which) { makeSteps(voices, k); Object.assign(k, trkPlayedSteps(k.ins, LOOK)); } };
  // (one that none of them plays, now that they are what most of their notes do, is an instrument of its own: a drum's
  // pitches that others only happened to have, an arpeggio of another chord)
  const deal = (): TrkKind[] => {
    const fresh: TrkKind[] = [];
    for (const k of kinds) k.notes = [];
    for (const g of groups) {
      const n = g.notes[0], near = nearest(g, Infinity, false, (n, k) => apart(n, k) + (g.kind === k ? 0 : 0.01))!, wrong = near.cost - apart(n, near.kind);
      if (wrong < 0.4 || wrong * Math.min(n.len, LOOK) * Math.min(4, g.notes.length) < 8 || kinds.length >= KINDS_MAX) { give(g, near.kind, near.base); continue; }
      const k = raw(n);
      kinds.push(k); fresh.push(k); give(g, k, tonic(n));
    }
    kinds = kinds.filter(k => k.notes.length);
    return fresh;
  };
  settle(); deal(); settle(); settle(deal());
  // too many, or one that another plays nearly as well: the one that is missed least goes. (The instruments do not
  // change any more: what each group would have instead is looked for again only when that one is gone)
  let forced = found >= KINDS_MAX;
  const instead = new Map<Group, { kind: TrkKind; cost: number; base: number; more: number }>();
  while (kinds.length > 1) {
    const lost = new Map(kinds.map(k => [k, { more: 0, all: 0 }]));
    for (const g of groups) {
      const n = g.notes[0], k = g.kind!, v = voices[n.voice];
      let x = instead.get(g);
      if (x === undefined) {
        const near = nearest(g, Infinity, false, (n, k) => mended(v, n, k, rows), k)!;
        // (one that is silent where the note is heard does not play it nearly as well, however short that is)
        const cut = hushed(n, near.kind) > hushed(n, k) + 2 ? 1 : 0;
        x = { ...near, more: cut + Math.max(0, near.cost - fit(v, n, k, false).cost - mended(v, n, k, rows)) };
        instead.set(g, x);
      }
      const l = lost.get(k)!, w = Math.min(n.len, LOOK) * g.notes.length;
      l.more += x.more * w; l.all += w;
    }
    const [gone, l] = [...lost].reduce((a, b) => (b[1].more < a[1].more ? b : a)), share = l.more / l.all;
    if (!(share < 0.05 && l.more < 80) && !(share < 0.35 && l.more < 12)) { if (kinds.length <= max) break; forced = true; }
    kinds = kinds.filter(k => k !== gone);
    for (const g of groups) if (g.kind === gone) { const x = instead.get(g)!; give(g, x.kind, x.base); instead.delete(g); } else if (instead.get(g)!.kind === gone) instead.delete(g);
  }
  kinds.sort((a, b) => b.notes.length - a.notes.length);
  kinds.forEach((k, i) => { for (const n of k.notes) n.ins = i; });
  return { kinds, forced };
}
const blank = (n: TrkHeardNote): TrkInstrument => ({
  name: '', ad: n.ad, sr: n.sr, restart: n.legato ? 'legato' : 'hard', test: false, steps: [{ frames: 1, wave: 0x41, pitch: 0, abs: false }], stepLoop: -1,
  pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 }, pulseGoesOn: false, tune: 0, bend: { points: [{ t: 0, v: 0 }], loop: -1 }, vibrato: { speed: 0, depth: 3, delay: 0 },
  filter: { use: 'off', mode: 1, resonance: 0, cutoff: { points: [{ t: 0, v: 0x400 }], loop: -1 } },
});
/** the pitch a note is named after: the one most of its later frames have, the lowest of several */
function tonic(n: TrkHeardNote): number {
  const votes = new Map<number, number>(), from = n.len > 12 ? 6 : 0;
  for (let t = from; t < Math.min(n.len, LOOK); t++) if (n.count[t]) votes.set(n.tone[t], (votes.get(n.tone[t]) ?? 0) + 1);
  if (!votes.size) for (let t = 0; t < Math.min(n.len, LOOK); t++) votes.set(n.tone[t], (votes.get(n.tone[t]) ?? 0) + 1);
  const most = Math.max(...votes.values());
  return Math.max(0, Math.min(95, Math.min(...[...votes].filter(([, c]) => c >= most * 0.7).map(([t]) => t))));
}

/** The steps of an instrument from the notes that have it: frame by frame what most of them do. `gate`: the frame the
 *  instrument itself lets the gate go in, the same after most of the notes. */
function makeSteps(voices: readonly TrkVoiceTrace[], k: TrkKind, gate = letGo(k.notes)): void {
  const longest = Math.max(...k.notes.map(n => n.len)), len = Math.min(LOOK, longest);
  const at = (n: TrkHeardNote, t: number) => voices[n.voice].ctrl[n.from + t];
  let test = 0;
  for (const n of k.notes) if ((at(n, 0) & 0xf8) === 0x08 && n.len > 1) test++;
  const first = test * 2 > k.notes.length ? 1 : 0;
  const wave: number[] = [], tone: number[] = [], abs: boolean[] = [];
  let sure = 0;
  for (let t = first; t < Math.max(first + 1, len); t++) {
    const w = new Map<number, number>(), r = new Map<number, number>(), a = new Map<number, number>();
    let some = 0;
    // (the gate is told by the notes that have theirs yet: one that is let go for the next one sounds on for some frames)
    const held = [0, 0], add = (m: Map<number, number>, key: number, c: number) => m.set(key, (m.get(key) ?? 0) + c);
    for (const n of k.notes) {
      if (t >= n.len) continue;
      const on = n.from + t < n.off && t < n.held, c = (n.count[t] || 0.05) * (on || t >= gate ? 1 : 0.3);
      // (where the player keeps all of them silent the instrument has a step for it; one that is heard says more)
      const s = voices[n.voice].still[n.from + t] ? Math.max(c, 0.21 / k.notes.length) : c;
      some += s; add(w, at(n, t) & 0xfe, s); if (on) held[at(n, t) & 1] += s; add(r, n.tone[t] - n.base, c); add(a, n.tone[t], c);
    }
    if (some < 0.01) { if (!wave.length) { wave.push(0x41); tone.push(0); abs.push(false); } continue; }
    const top = (m: Map<number, number>) => [...m].reduce((x, y) => (y[1] > x[1] ? y : x)), x = top(w)[0] | (held[0] <= held[1] ? 1 : 0), [rel, rc] = top(r), [own, ac] = top(a);
    const fixed = ac > rc * 1.05 || (ac >= rc && (x & 0x80) !== 0);
    wave.push(t >= gate ? x & 0xfe : x); tone.push(fixed ? own : rel); abs.push(fixed && own >= 0 && own <= 95);
    if (fixed && !abs[abs.length - 1]) tone[tone.length - 1] = rel;
    if (some > 0.2) sure = wave.length;
  }
  // (what no note is heard to do at its end says nothing; of those that are hardly heard at all their beginning counts)
  const n = Math.max(1, sure, k.notes.some(n => n.count.includes(1)) ? 0 : Math.min(3, wave.length));
  wave.length = Math.min(wave.length, n); tone.length = wave.length; abs.length = wave.length;
  // an instrument of one pitch all through is its note, whatever it plays with
  if (abs.every((x, i) => x && tone[i] === tone[0]) ) { const p = tone[0]; for (const m of k.notes) m.base = p; tone.fill(0); abs.fill(false); }
  for (let i = 0; i < tone.length; i++) if (!abs[i]) tone[i] = Math.max(-48, Math.min(48, tone[i]));
  const { steps, loop } = stepsOf(wave, tone, abs);
  k.ins = { ...k.ins, test: first === 1, steps, stepLoop: loop, ad: most(k.notes, x => x.ad), sr: most(k.notes, x => x.sr) };
  k.route = most(k.notes, x => (x.route ? 1 : 0)) === 1;
}
function most(notes: readonly TrkHeardNote[], of: (n: TrkHeardNote) => number): number {
  const m = new Map<number, number>();
  for (const n of notes) m.set(of(n), (m.get(of(n)) ?? 0) + 1);
  return [...m].reduce((x, y) => (y[1] > x[1] ? y : x))[0];
}
/** the frame after which most of an instrument's notes have their gate let go though they last longer, Infinity: none */
function letGo(notes: readonly TrkHeardNote[]): number {
  const m = new Map<number, number>();
  let held = 0;
  for (const n of notes) if (n.off < n.end) m.set(n.off - n.from, (m.get(n.off - n.from) ?? 0) + 1);
  if (!m.size) return Infinity;
  const [at, c] = [...m].reduce((x, y) => (y[1] > x[1] ? y : x));
  for (const n of notes) if (n.end - n.from > at + 4 && n.off - n.from !== at) held++;
  // (of one or two notes it says nothing: the pattern may have let them go)
  return c >= 3 && c > held * 3 && new Set(notes.filter(n => n.off - n.from === at).map(n => n.end - n.from)).size + (at < 5 ? 1 : 0) >= 2 ? at : Infinity;
}
/** The notes of an instrument that lets its gate go after one frame which have an attack by chance: most of the others have
 *  none, for the SID's rate counter was past the attack's rate as the gate went on. */
export function trkByChance(k: TrkKind, struck: (n: TrkHeardNote) => boolean): Set<TrkHeardNote> {
  const some = new Set<TrkHeardNote>();
  if (k.ins.restart === 'legato' || letGo(k.notes) !== 1) return some;
  let none = 0;
  for (const n of k.notes) if (Math.min(n.off - n.from, n.held) < 2) { if (struck(n)) some.add(n); else none++; }
  return none > some.size ? some : new Set();
}
/** An instrument that lets its gate go early, and some of whose notes have it on for longer: those are instruments of
 *  their own. A frame more can be all there is to hear: the SID may take 33 ms to begin an attack after a slow release, so
 *  a note of one frame often has none, and one of two frames always has. (A note let go sooner is cut in its row.)
 *  `struck`: a note of one frame that had its attack all the same, where most of the instrument's have none. It is loud in
 *  the tune, so it gets the gate of two frames that makes sure of it. A late note let go in its own row cannot be cut
 *  there, for the row says that it is late: its instrument lets its gate go. */
export function trkGates(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], max: number, rows: readonly number[], struck: (n: TrkHeardNote) => boolean = () => false): void {
  for (const k of [...kinds]) {
    if (k.ins.restart === 'legato') continue;
    const wave = trkPlayedSteps(k.ins, LOOK).wave, of = new Map<number, TrkHeardNote[]>();
    for (const n of k.notes) { const at = n.off - n.from; if ((n.delay || slidesOff(n)) && n.off < n.end && n.off < rows[n.row + 1] - 1 && at < LOOK && wave[at] & 1) of.set(at, [...(of.get(at) ?? []), n]); }
    for (const [at, notes] of of) {
      if (kinds.length >= max || notes.length === k.notes.length) continue;
      const x: TrkKind = { ...k, ins: { ...k.ins }, notes, like: k.like ?? k };
      makeSteps(voices, x, at); Object.assign(x, trkPlayedSteps(x.ins, LOOK));
      k.notes = k.notes.filter(n => !notes.includes(n)); kinds.push(x);
    }
  }
  for (const k of [...kinds]) {
    const lucky = trkByChance(k, struck);
    const gate = k.ins.restart === 'legato' ? Infinity : letGo(k.notes);
    if (gate === Infinity) continue;
    // (one that is let go just before the next note is held to there, says its `off`: its `held` is what it was on for)
    const on = (n: TrkHeardNote) => { const t = Math.min(n.off - n.from, n.held); return t < 2 && lucky.has(n) ? 2 : t; }, longer = k.notes.filter(n => on(n) - gate >= Math.max(1, gate * 0.25)), of = new Map<number, TrkHeardNote[]>();
    for (const n of longer) of.set(on(n), [...(of.get(on(n)) ?? []), n]);
    // what is lost of these notes: enough to be heard, of one alone a second
    const lost = (notes: readonly TrkHeardNote[]) => notes.reduce((s, n) => s + on(n) - gate, 0), worth = (notes: readonly TrkHeardNote[]) => lost(notes) >= 50 || (notes.length > 1 && (gate < 3 || lost(notes) >= 25));
    const groups = [...of].sort((a, b) => b[1].length - a[1].length), rest: TrkHeardNote[] = [];
    const own = (notes: TrkHeardNote[], at: number) => {
      if (kinds.length >= max || !worth(notes)) return;
      const x: TrkKind = { ...k, ins: { ...k.ins }, notes }, bases = notes.map(n => n.base);
      const cost = (y: TrkKind) => notes.reduce((s, n) => s + fit(voices[n.voice], n, y, false).cost, 0), was = cost(k);
      // (those that are held to the next note are let go by it)
      makeSteps(voices, x, notes.every(n => n.off >= n.end) ? Infinity : at); Object.assign(x, trkPlayedSteps(x.ins, LOOK));
      // (the steps of so few notes can be further from them than those of all: the notes stay where they are then)
      if (cost(x) > was + 0.005 * notes.length) { notes.forEach((n, i) => { n.base = bases[i]; }); return; }
      // (one with its attack by chance is on for the two frames then: its row does not cut it)
      if (notes.some(n => lucky.has(n))) x.like = k;
      for (const n of notes) if (lucky.has(n)) n.off = Math.max(n.off, Math.min(n.from + 2, n.end));
      k.notes = k.notes.filter(n => !notes.includes(n));
      kinds.push(x);
    };
    // (many lengths: the pattern has them, and lets the notes go)
    for (const [at, notes] of groups) if (notes.length >= Math.max(3, longer.length * 0.2)) own(notes, at); else rest.push(...notes);
    own(rest, Infinity);
  }
}
/** a control register nothing is heard with: no waveform, or the test bit */
const quiet = (c: number): boolean => !(c & 0xf0) || (c & 8) !== 0;
/** frames as steps, with the place they go round from when they do */
function stepsOf(wave: number[], tone: number[], abs: boolean[]): { steps: TrkStep[]; loop: number } {
  const n = wave.length, same = (a: number, b: number) => wave[a] === wave[b] && tone[a] === tone[b] && abs[a] === abs[b];
  const runs = (from: number, to: number): TrkStep[] => {
    const s: TrkStep[] = [];
    for (let t = from; t < to; t++) {
      const l = s[s.length - 1];
      if (l && t > from && same(t, t - 1) && l.frames < STEP_FRAMES_MAX) l.frames++; else s.push({ frames: 1, wave: wave[t], pitch: tone[t], abs: abs[t] });
    }
    return s;
  };
  // held at the end
  let tail = n - 1;
  while (tail > 0 && same(tail - 1, n - 1)) tail--;
  let best = runs(0, tail + 1), loop = -1, cost = best.length;
  for (let p = 2; p <= Math.min(96, n - 2); p++) {
    let from = n - p;
    while (from > 0 && same(from - 1, from - 1 + p)) from--;
    const again = n - p - from;
    if (again < 2 || again < p * 0.5) continue;
    const a = runs(0, from), b = runs(from, from + p), c = a.length + b.length + 0.5;
    if (b.length > 1 && c < cost && a.length + b.length <= STEPS_MAX) { cost = c; best = [...a, ...b]; loop = a.length; }
  }
  // (too many with the silence they end in: they go round without it, and the note is let go in its row)
  if (best.length > STEPS_MAX && tail > 0 && quiet(wave[n - 1])) return stepsOf(wave.slice(0, tail), tone.slice(0, tail), abs.slice(0, tail));
  if (best.length > STEPS_MAX) { best = best.slice(0, STEPS_MAX); loop = -1; }
  return { steps: best, loop };
}

// ---- curves ---------------------------------------------------------------------------------------------------------
/** the middle one of a few values */
const middle = (a: number[]): number => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

/** a note's value at a frame; at its first the one after it, when that one still is as the note before left it */
export const trkLate = (a: Uint16Array, n: TrkHeardNote, t: number): number => a[n.from + (!t && n.len > 1 && n.from && a[n.from] === a[n.from - 1] ? 1 : t)];
/** the line most of the notes follow, and the share of their frames that are near it */
export function shared(notes: readonly TrkHeardNote[], value: (n: TrkHeardNote, t: number) => number, near: number, same = (y: number, z: number) => Math.abs(y - z) <= near): { y: number[]; alike: number } {
  const len = Math.min(1000, Math.max(...notes.map(n => n.len))), y: number[] = [];
  const some = notes.length > 160 ? notes.filter((_, i) => i % Math.ceil(notes.length / 160) === 0) : notes;
  let all = 0, good = 0;
  for (let t = 0; t < len; t++) {
    const v = some.filter(n => t < n.len).map(n => value(n, t));
    if (!v.length) { y.push(y[y.length - 1] ?? value(notes[0], 0)); continue; }
    const m = middle(v.slice());
    y.push(m);
    for (const x of v) { all++; if (same(x, m)) good++; }
  }
  return { y, alike: all ? good / all : 1 };
}
