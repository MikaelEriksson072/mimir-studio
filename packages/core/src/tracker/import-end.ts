/* Where a tune that is listened to is over, or begins to come again (spec 10.10), so that nobody has to say how long to
 * listen. Most tunes say it themselves: all of their memory is as it was before (import-record.ts). One in twelve has a
 * counter that goes on for good, or something by chance, and there it is heard. What starts in each frame is set beside
 * what started so much earlier, for every distance there is, from the last frame back: where the two are the same to the
 * end, and each voice sounds as it did too, the tune has gone round. First with the envelopes and the filter, then the
 * notes alone, and last with notes that may be a frame beside and some that are others.
 *
 * A tune is over where nothing new comes: it is silent, or holds its last sound, which many players do for good.
 */
import type { TrkRecording } from './import-record';

/** seconds: nothing new for so long, to the end of what was listened to, is the end; and what there is then of a sound that
 *  is held for good */
const STILL = 30, HELD = 4;
/** seconds, for a tune that takes long to listen to: nothing new for so long is its end (some have a rest of half a minute
 *  in them), and one that is heard again for so long goes round (after a minute of it 5 of 352 tunes went on with
 *  something else, after two none did) */
const STILL_SURE = 60, AGAIN_SURE = 120;
/** the fewest starts that are the same again, and the shortest round, in seconds. `STAYS`: the frames a pitch stays to be a
 *  note of its own in a tune that starts none */
const SAME = 24, ROUND = 2, STAYS = 6;
/** what a start that is another one costs against those that are the same, and how much of that in a row ends the round */
const OTHER = 6, TOO_MANY = 36;
/** the same for the frames in which a voice has another pitch or waveform than a round earlier: one in ten may, and two
 *  seconds of nothing else end it. `BY_CHANCE`: for those where it is heard in one of the two alone. `BESIDE`: so many
 *  frames beside it may be there, as the swing of a vibrato and the steps of an arpeggio that go on over the notes.
 *  `TAIL`: seconds a voice may still have what it played before the round. `VARIED`: the share that is the same in a tune
 *  which leaves much to chance */
const UNLIKE = 9, TOO_LONG = 900, BY_CHANCE = 0.2, BESIDE = 8, TAIL = 4, VARIED = 0.6;

/** frames: what comes from `to` on is what came from `from` on */
export interface TrkRound { from: number; to: number }
export interface TrkTuneEnd {
  /** the frame the tune is over in, null: it plays on to the last one that was listened to */
  over: number | null;
  /** it is over with a sound that it holds for good, and that is to be put out there */
  held: boolean;
  /** where it goes round, null: that was not heard */
  round: TrkRound | null;
}

/** How a tune ends whose memory does not say that it goes round, or says it of a sound that is held. */
export function trkTuneEnd(rec: TrkRecording): TrkTuneEnd {
  const still = stillFrom(rec), on: TrkTuneEnd = { over: null, held: false, round: null };
  const over = (): TrkTuneEnd => ({ over: Math.min(rec.frames, still.at + Math.round(still.sounds ? HELD * rec.rate : 0)), held: still.sounds, round: null });
  // (what has held one sound all along is no tune that is over, but a wind or an engine: it goes round)
  if (rec.loop) return still.sounds && still.at <= rec.loop.from && rec.gates.reduce((n, g) => n + g.subarray(0, still.at * 3).filter(x => x > 0).length, 0) >= SAME ? over() : on;
  if (rec.frames - still.at >= STILL * rec.rate) return over();
  const s = starts(rec);
  return { ...on, round: same(s, true) ?? same(s, false) ?? alike(s) };
}

/** Whether a tune that is still being listened to has been heard for long enough: nothing more will come of it. */
export function trkHeardEnough(rec: TrkRecording): boolean {
  if (rec.frames - stillFrom(rec).at >= STILL_SURE * rec.rate) return true;
  if (rec.frames < AGAIN_SURE * rec.rate) return false;
  const s = starts(rec), round = same(s, true) ?? same(s, false);
  return !!round && rec.frames - round.to >= AGAIN_SURE * rec.rate;
}

/** eighths of a semitone over the lowest pitch there is, from 1 */
const pitch = (freq: number): number => Math.max(0, Math.round(96 * Math.log2(freq / 16))) + 1;
/** What a voice has in a frame: its pitch with its waveform, 0: none that sounds. */
function soundOf(rec: TrkRecording, s: number, v: number, t: number): number {
  const r = rec.regs[s], i = t * 25 + v * 7, wave = r[i + 4], freq = r[i] | (r[i + 1] << 8);
  return wave & 0xf0 && !(wave & 8) && freq ? (pitch(freq) << 4) | (wave >> 4) : 0;
}
/** whether it is heard (samples are played through the volume: what that is at the end of a frame says nothing then) */
const isHeard = (rec: TrkRecording, s: number, v: number, t: number): boolean => rec.levels[s][t * 3 + v] > 5 && (rec.volumeWrites > 400 || (rec.regs[s][t * 25 + 0x18] & 15) > 0);
/** whether two are one sound: the same waveform, and a pitch no more than so many eighths of a semitone off */
const near = (a: number, b: number, off: number): boolean => a === b || (a !== 0 && b !== 0 && (a & 15) === (b & 15) && Math.abs((a >> 4) - (b >> 4)) <= off);

/** The frame from which each voice only goes on with the sound it has at the end, or is as silent as there, and whether one
 *  of them sounds. A vibrato is nothing new, nor is what the pulse width and the filter do meanwhile. */
function stillFrom(rec: TrkRecording): { at: number; sounds: boolean } {
  const plays = (s: number, v: number, t: number) => (isHeard(rec, s, v, t) ? soundOf(rec, s, v, t) : 0);
  const end = rec.frames - 1, voices = end < 0 ? [] : rec.regs.flatMap((_r, s) => [0, 1, 2].map(v => ({ s, v, last: plays(s, v, end) })));
  let t = end;
  while (t >= 0 && voices.every(x => near(plays(x.s, x.v, t), x.last, 8))) t--;
  return { at: t + 1, sounds: voices.some(x => x.last) };
}

/** A recording as it is set beside itself. `at`: the frames in which something starts. Of each voice and frame `note` is
 *  what starts there (0: nothing), `env` its envelope, `sound` what it has and `heard` whether that is heard. `filter`: of
 *  each SID and frame the cutoff, what goes through it, and its kind with the volume. */
interface Starts { n: number; rate: number; at: number[]; note: Int32Array[]; env: Uint16Array[]; sound: Int32Array[]; heard: Uint8Array[]; filter: Uint8Array[] }
function starts(rec: TrkRecording): Starts {
  const n = rec.frames, note: Int32Array[] = [], env: Uint16Array[] = [], sound: Int32Array[] = [], heard: Uint8Array[] = [], any = new Uint8Array(n), digi = rec.volumeWrites > 400;
  const filter = rec.regs.map((r, s) => {
    for (let v = 0; v < 3; v++) {
      const x = new Int32Array(n), e = new Uint16Array(n), all = new Int32Array(n), h = new Uint8Array(n);
      for (let t = 0; t < n; t++) {
        all[t] = soundOf(rec, s, v, t); h[t] = isHeard(rec, s, v, t) ? 1 : 0;
        if (!rec.gates[s][t * 3 + v]) continue;
        const i = t * 25 + v * 7, f = r[i] | (r[i + 1] << 8);
        // (a start at no pitch, or with no waveform yet, is one too)
        x[t] = ((f ? pitch(f) : 0) << 5) | (r[i + 4] >> 4) | 16; e[t] = (r[i + 5] << 8) | r[i + 6]; any[t] = 1;
      }
      note.push(x); env.push(e); sound.push(all); heard.push(h);
    }
    const f = new Uint8Array(n * 3);
    for (let t = 0; t < n; t++) { const o = t * 25; if (r[o + 0x17] & 7) { f[t * 3] = r[o + 0x16]; f[t * 3 + 1] = r[o + 0x17]; } if (!digi) f[t * 3 + 2] = r[o + 0x18]; }
    return f;
  });
  // (a tune that hardly starts a note goes from one to the next with its gates on: then these are its starts)
  if (any.reduce((a, b) => a + b, 0) < 2 * SAME) sound.forEach((x, v) => {
    for (let t = 1; t + STAYS <= n; t++) if (x[t] && heard[v][t] && !near(x[t], x[t - 1], 8) && x.subarray(t, t + STAYS).every(y => near(y, x[t], 4))) { note[v][t] = ((x[t] >> 4) << 5) | (x[t] & 15) | 16; any[t] = 1; }
  });
  const at: number[] = [];
  for (let t = 0; t < n; t++) if (any[t]) at.push(t);
  return { n, rate: rec.rate, at, note, env, sound, heard, filter };
}
/** whether two starts are one note: the same waveform, and no more than half a semitone apart */
const sameNote = (a: number, b: number): boolean => a === b || (a !== 0 && b !== 0 && (a & 15) === (b & 15) && Math.abs((a >> 5) - (b >> 5)) <= 4);
/** whether the same starts in two frames. `all`: with the same envelopes, through the same filter */
function like(s: Starts, a: number, b: number, all: boolean): boolean {
  for (let v = 0; v < s.note.length; v++) if (!sameNote(s.note[v][a], s.note[v][b]) || (all && s.note[v][a] && s.env[v][a] !== s.env[v][b])) return false;
  return !all || s.filter.every(f => Math.abs(f[a * 3] - f[b * 3]) <= 8 && f[a * 3 + 1] === f[b * 3 + 1] && f[a * 3 + 2] === f[b * 3 + 2]);
}
/** The frame from which every voice that is heard has the pitch and the waveform it had `p` frames earlier, `to` or later,
 *  and the share of `to` on in which the one that is the least alike has: a voice may go from note to note with its gate
 *  on, and then nothing starts. */
function soundsAlike(s: Starts, p: number, to: number): { to: number; share: number } {
  let from = to, share = 1;
  s.sound.forEach((x, v) => {
    const heard = s.heard[v], line = s.note[v], own = line.subarray(to, to + Math.round(TAIL * s.rate)).findIndex(a => a > 0), first = to + Math.max(0, own);
    let score = 0, top = 0, at = s.n, right = 0, all = 0, over = false;
    for (let t = s.n - 1; t >= first; t--) {
      if (!heard[t] && !heard[t - p]) { if (!over && score >= top) at = t; continue; }
      const now = x[t];
      let is = near(now, x[t - p], 4);
      for (let k = 1; !is && k <= BESIDE; k++) is = (t - p >= k && near(now, x[t - p - k], 4)) || (t - p + k < s.n && near(now, x[t - p + k], 4));
      all++;
      if (is && heard[t] === heard[t - p]) { right++; if (!over && ++score >= top) { top = score; at = t; } } else if (!over && (score -= is ? BY_CHANCE : UNLIKE) < top - TOO_LONG) over = true;
    }
    // (an attack or two by chance where it begins are in the round too)
    if (over || score < top - UNLIKE) from = Math.max(from, at);
    if (all) share = Math.min(share, right / all);
  });
  return { to: from, share };
}

/** The round that ends first of those after which all is the same again to the last frame: for half a round, or 25 seconds
 *  of a long one. One start in a hundred may be another. */
function same(s: Starts, all: boolean): TrkRound | null {
  const { n, at } = s, sec = s.rate, least = (p: number) => Math.max(12.5 * sec, Math.min(25 * sec, p / 2));
  let best: TrkRound | null = null;
  for (let p = Math.round(ROUND * sec); p < n - 12.5 * sec && (!best || p < best.to); p++) {
    // from the last frame back: what starts there, or started a round earlier. `to`: as far as it is the same
    let i = at.length - 1, j = i, some = 0, to = p;
    const wrong: number[] = [];
    while (j >= 0 && at[j] + p >= n) j--;
    for (;;) {
      const a = i >= 0 ? at[i] : -1, b = j >= 0 ? at[j] + p : -1, t = Math.max(a, b);
      if (t < p) break;
      if (a === t) i--;
      if (b === t) j--;
      if (like(s, t, t - p, all)) some++;
      else { wrong.push(t); if (wrong.length > 1 + some * 0.01) { to = t + 1; break; } }
    }
    // (one that is another where the round begins is before it)
    while (wrong.length && wrong[wrong.length - 1] < to + 2 * sec) to = Math.max(to, wrong.pop()! + 1);
    if (some < SAME || n - to < least(p) || (best && to >= best.to)) continue;
    to = soundsAlike(s, p, to).to;
    if (n - to >= least(p) && (!best || to < best.to)) best = { from: to - p, to };
  }
  return best;
}

/** The same for a tune whose notes come a frame earlier or later in each round, as its player is not called once a frame,
 *  or of which some are left to chance: the round of which the most is right, when it is heard again for a minute and for
 *  half of it at least. */
function alike(s: Starts): TrkRound | null {
  const { n, note } = s, sec = s.rate, flat: number[] = [], least = (p: number) => Math.max(60 * sec, p / 2);
  for (const t of s.at) for (let v = 0; v < note.length; v++) if (note[v][t]) flat.push(t * 8 + v);
  /** how well a voice has this start in a frame: 1, a little less for the frame beside it, 0: it does not */
  const has = (x: Int32Array, a: number, t: number): number => (sameNote(a, x[t]) ? 1 : (t > 0 && sameNote(a, x[t - 1])) || (t + 1 < n && sameNote(a, x[t + 1])) ? 0.9 : 0);
  let best: TrkRound | null = null, most = 0, varied: TrkRound | null = null, mostVaried = 0;
  for (let p = Math.round(ROUND * sec); p < n - 60 * sec; p++) {
    let i = flat.length - 1, j = i, score = 0, top = 0, some = 0, to = n;
    while (j >= 0 && (flat[j] >> 3) + p >= n) j--;
    for (;;) {
      const a = i >= 0 ? flat[i] : -1, b = j >= 0 ? flat[j] + p * 8 : -1, x = Math.max(a, b), t = x >> 3, line = note[x & 7];
      if (x < p * 8) break;
      let right: number;
      if (a === x) { i--; if (b === x) j--; right = has(line, line[t], t - p); } else { j--; right = has(line, line[t - p], t); if (right) continue; }
      if (right) { some++; score += right; if (score > top) { top = score; to = t; } } else if ((score -= OTHER) < top - TOO_MANY) break;
    }
    if (some < SAME || n - to < least(p) || top <= Math.min(most, mostVaried) * 1.01) continue;
    const is = soundsAlike(s, p, to);
    if (top > most * 1.01 && n - is.to >= least(p)) { most = top; best = { from: is.to - p, to: is.to }; }
    if (top > mostVaried * 1.01 && is.share >= VARIED) { mostVaried = top; varied = { from: to - p, to }; }
  }
  return best ?? varied;
}
