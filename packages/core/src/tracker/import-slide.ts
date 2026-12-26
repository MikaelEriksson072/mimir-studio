/* The slides of a tune that is listened to (spec 10.10): a long stretch of a note in which the frequency goes up or down by
 * the same each frame. An instrument's pitch curve has the short ones, and those of the long ones that the song follows
 * with it. One that it misses is what the slides and glides of a row are for: it is written with them, from the row it
 * starts nearest to until it is there, and for the rest of the import the note stands still in it.
 */
import { CMD, NOTE_MAX, trkFrequencies, type TrkRow } from './song';
import type { TrkHeardNote, TrkTie, TrkVoiceTrace } from './import-voice';

/** a stretch of a note, from one of its frames to another, and what its frequency goes by in a frame */
interface Straight { from: number; to: number; by: number }

/** how far from the line a frame may be, and how far a slide goes at the least, in semitones */
const NEAR = 0.15, LEAST = 1.5;
/** the frames a slide lasts at the least, and as many rows */
const FRAMES = 12, ROWS = 1.5;
/** the frames of it the song has to miss */
const AWAY = 8;

/** the straight stretches of a voice from frame `o` on, `len` frames, of `least` frames or more */
function straight(v: TrkVoiceTrace, o: number, len: number, least: number): Straight[] {
  const f = (t: number) => v.freq[o + t], heard = (t: number) => f(t) > 0 && v.level[o + t] > 0 && !(v.ctrl[o + t] & 0x80), all: Straight[] = [];
  /** the last frame to which a line from `a` on is near all of them */
  const reach = (a: number): number => {
    let down = -Infinity, up = Infinity, t = a + 1;
    for (; t < len && heard(t); t++) {
      const near = f(t) * NEAR * 0.0578 + 1.5, n = t - a;
      down = Math.max(down, (f(t) - near - f(a)) / n); up = Math.min(up, (f(t) + near - f(a)) / n);
      if (down > up) break;
    }
    return t - 1;
  };
  for (let a = 0; a + least < len;) {
    if (!heard(a) || (f(a + 1) === f(a) && f(a + 2) === f(a))) { a++; continue; }
    let to = reach(a);
    if (to - a < least) { a++; continue; }
    // (what is before it may lie on nearly the same line for a frame or two)
    for (let b = a + 1, end = a + 6; b < end; b++) { const e = reach(b); if (e - b > to - a) { a = b; to = e; } }
    const by = (f(to) - f(a)) / (to - a), moves = (t: number) => (f(t + 1) - f(t)) * Math.sign(by) >= Math.abs(by) / 2;
    let from = a;
    while (from < to && !moves(from)) from++;
    while (to > from && !moves(to - 1)) to--;
    if (to - from >= least && Math.abs(v.pitch[o + to] - v.pitch[o + from]) >= LEAST) {
      const l = all[all.length - 1];
      // (one that bends little by little is one all the same)
      if (l && from - l.to <= 2 && by * l.by > 0 && Math.abs(v.pitch[o + from] - v.pitch[o + l.to]) < 1) { l.to = to; l.by = (f(to) - f(l.from)) / (to - l.from); } else all.push({ from, to, by });
    }
    a = Math.max(a + 1, to);
  }
  // it may start and end at another speed: it is all of the way that the pitch goes on so, for a few frames
  all.forEach((s, i) => {
    const goes = (t: number) => { const d = (v.pitch[o + t + 1] - v.pitch[o + t]) * Math.sign(s.by); return heard(t) && heard(t + 1) && d > 0.03 && d < 1.5; }, before = i ? all[i - 1].to : 0, next = i + 1 < all.length ? all[i + 1].from : len - 1;
    for (let k = 0; k < FRAMES && s.from > before && goes(s.from - 1); k++) s.from--;
    for (let k = 0; k < FRAMES && s.to < next && goes(s.to); k++) s.to++;
  });
  return all;
}

/** the speeds a row can say, as far as they are near enough: fours, 255 of them at the most */
const SLOW = 10, FAST = 1020;
/** how far from a note a pitch at rest may be, and how far a slide may start or end from it, in semitones */
const REST = 0.35, STEP = 1.2;
/** Takes the slides out of a note's pitches that the song misses without (`away`: the frames where it does): they are its
 *  first ties, from the frame their row starts in. Each has to be what rows can say, from a note to a note. */
export function trkTakeSlides(v: TrkVoiceTrace, n: TrkHeardNote, rows: readonly number[], away: Uint8Array): void {
  const missed = (a: number, b: number) => { let c = 0; for (let t = n.from + a; t <= n.from + b; t++) c += away[t] ? 1 : 0; return c; };
  if (missed(0, n.len - 1) < AWAY) return;
  const all = straight(v, n.from, n.len, Math.max(FRAMES, Math.ceil((rows[n.row + 1] - rows[n.row]) * ROWS))), wanted = all.map(s => missed(s.from, s.to) >= AWAY);
  // (those that go on from one another hang together)
  const joins = (i: number) => i > 0 && i < all.length && all[i].from - all[i - 1].to < 3;
  for (let i = 1; i < all.length; i++) if (wanted[i - 1] && joins(i)) wanted[i] = true;
  for (let i = all.length - 1; i > 0; i--) if (wanted[i] && joins(i)) wanted[i - 1] = true;
  // (and what is between two of them is one too: a glide starts from the note the one before it went to)
  wanted.fill(true, Math.max(0, wanted.indexOf(true)), wanted.lastIndexOf(true) + 1);
  const slides = all.filter((_, i) => wanted[i]);
  const p = v.pitch.subarray(n.from, n.from + n.len), at = (r: number) => rows[r] - rows[n.row] - n.delay, on = n.off - n.from, top = NOTE_MAX - 1;
  /** the middle one of the pitches of a few frames, NaN: there are none */
  const middle = (a: number, b: number) => { const x: number[] = []; for (let t = Math.max(0, a); t < Math.min(n.len, b); t++) if (v.level[n.from + t]) x.push(p[t]); return x.length ? x.sort((c, d) => c - d)[x.length >> 1] : NaN; };
  const ties: (TrkTie & { from: number; to: number; base: number; at: number })[] = [];
  let last = n.row - 1;
  for (const s of slides) {
    if (Math.abs(s.by) < SLOW || Math.abs(s.by) > FAST) continue;
    const i = all.indexOf(s), done = i ? all[i - 1].to : 0, way = Math.sign(s.by), was = ties[ties.length - 1];
    // (one that starts where the one before it ends goes on from there, whatever pitch that is)
    const joined = joins(i);
    if (joined && was?.at !== done) continue;
    // (below C-0 nothing is heard)
    let { from, to } = s;
    while (from < to && p[from] < 0) from++;
    while (to > from && p[to] < 0) to--;
    let r = n.row;
    while (r + 2 < rows.length && Math.abs(at(r + 1) - s.from) <= Math.abs(at(r) - s.from)) r++;
    if (r <= last || at(r) > to - FRAMES / 2 || (r === n.row && n.delay)) continue;
    const start = Math.max(0, at(r));
    // where it starts: the pitch before it, or that of the line in its row's first frame
    const before = r === n.row ? p[from] + 12 * Math.log2(Math.max(1, v.freq[n.from + from] - s.by * (from - start)) / v.freq[n.from + from]) : joined ? p[done] : middle(Math.max(done + 1, s.from - 16), s.from);
    if (r > n.row && !(Math.abs(before - p[from]) < STEP)) continue;
    const base = joined ? was.base + was.shift : Math.max(0, Math.min(top, Math.round(before)));
    if (r > n.row && !joined && Math.abs(before - base) > REST) continue;
    // where it goes to: the pitch it rests at. One that ends on its way, or where the next one starts, goes on
    const next = i + 1 < all.length ? all[i + 1].from : n.len, after = next - to > 3 ? middle(to + 1, Math.min(next, to + 17)) : NaN, glide = on > (r === n.row ? at(r + 1) : at(r));
    const goal = Number.isNaN(after) ? p[to] + way * REST : after, end = Math.max(0, Math.min(top, Math.round(goal)));
    if (!Number.isNaN(after) && (Math.abs(after - p[to]) > STEP || (glide && Math.abs(after - end) > REST))) continue;
    const shift = (glide ? end : Number.isNaN(after) ? p[to] : after) - base;
    if (shift * way < 1) continue;
    ties.push({ row: r, frame: start, shift, frames: to - start, by: Math.abs(s.by), slides: glide ? 'glide' : 'slide', from: Math.min(s.from, start), to, base, at: s.to });
    last = r;
  }
  if (!ties.length) return;
  const q = n.pitch = p.slice();
  let up = 0;
  for (const { from, to, base, at: _, ...tie } of ties) {
    const was = up;
    up = tie.shift + base - ties[0].base;
    n.ties.push({ ...tie, shift: up });
    for (let t = from; t < n.len; t++) q[t] = t <= to ? base - was : p[t] - up;
  }
}

/** how far from the tune's pitch a slide may be at the end of a row before it gets another speed, in semitones */
const OFF = 0.12;
/** A slide in the rows of its note up to `count`, from frequency `pos` on: a slide of the note's own row and glides from
 *  there on, or, where the gate is let go before, a slide in each of its rows. What comes back is the frequency it ends at.
 *  `detune`: what the tune's frequencies are in the song, `own`: how much higher the instrument has its notes. */
export function trkWriteSlide(line: TrkRow[], v: TrkVoiceTrace, n: TrkHeardNote, tie: TrkTie, pos: number, rows: readonly number[], count: number, detune: number, own: number, clock: 'pal' | 'ntsc'): number {
  const f = trkFrequencies(clock), to = tie.frame + tie.frames, at = (r: number) => rows[r] - rows[n.row] - n.delay, note = Math.max(0, Math.min(NOTE_MAX - 1, n.base + Math.round(tie.shift)));
  const end = tie.slides === 'glide' ? f[note] * own : v.freq[n.from + to] * detune, way = Math.sign(end - pos), want = (t: number) => (t >= to ? end : v.freq[n.from + t] * detune);
  const semi = (a: number, b: number) => Math.abs(12 * Math.log2(Math.max(1, a) / Math.max(1, b))), speed = (by: number) => Math.max(0, Math.min(255, Math.round(by * way / 4)));
  /** where a glide is after a row with this speed, and how far from the tune */
  const goes = (x: number, by: number, r: number) => { const y = x + way * by * 4 * (rows[r + 1] - rows[r]); return (end - y) * way < 0 ? end : y; }, off = (x: number, r: number) => semi(x, want(at(r + 1)));
  /** The speed with which it is near the tune for the most rows from row `r` on: one that is right at the end of each row by
   *  itself would go too fast and too slow by turns. */
  const best = (r: number): number => {
    let arg = 1, most = -1, least = Infinity;
    const tried = new Set<number>();
    for (let q = r + 1; q <= count; q += Math.max(1, (q - r) >> 1)) {
      const t = Math.min(at(q), to), by = (want(t) - pos) * way / 4 / Math.max(1, t - at(r));
      for (const x of [Math.floor(by), Math.ceil(by)]) {
        const a = Math.max(1, Math.min(255, x));
        if (tried.has(a)) continue;
        tried.add(a);
        let y = pos, k = r, sum = 0;
        for (; k < count && at(k) < to; k++) { y = goes(y, a, k); const d = off(y, k); if (d > OFF) break; sum += d; }
        const mean = k > r ? sum / (k - r) : off(goes(pos, a, r), r);
        if (k > most || (k === most && mean < least)) { most = k; least = mean; arg = a; }
      }
      if (at(q) >= to) break;
    }
    return arg;
  };
  let arg = 0, on = false;
  for (let r = tie.row; r < count && (at(r) < to || (tie.slides === 'glide' && !on)); r++) {
    const a = at(r), size = rows[r + 1] - rows[r], c = line[r];
    if (r > tie.row && c.note) break;
    if (tie.slides === 'slide' || r === n.row) {
      if (c.cmd) continue;
      // (a frequency has sixteen bits: one more step would go round)
      const by = Math.min(speed((want(a + size) - pos) / size), Math.floor(Math.max(0, way > 0 ? 0xffff - pos : pos) / 4 / size));
      if (by) line[r] = { ...c, cmd: way > 0 ? CMD.up : CMD.down, arg: by };
      pos += way * by * 4 * size;
      continue;
    }
    if (!on) { on = true; arg = best(r); line[r] = { note: note + 1, ins: 0, cmd: CMD.glide, arg }; }
    else if (!c.cmd && off(goes(pos, arg, r), r) > OFF) {
      const by = best(r);
      if (by !== arg && off(goes(pos, by, r), r) < off(goes(pos, arg, r), r)) { arg = by; line[r] = { ...c, cmd: CMD.glide, arg }; }
    }
    pos = goes(pos, arg, r);
  }
  return pos;
}
