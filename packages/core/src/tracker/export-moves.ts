/* The movements of a song's patterns (moves.ts) as the 6510 player plays them (spec 10.10), and read back from there.
 *
 * What a movement is in each frame is known when a song is made into tables, for the rows' lengths are. The player has a
 * lane for each thing that is moved: a value of 24 bits, the lowest of them under what is heard, and what is added to it
 * each frame. A pattern has a stream of bytes that says after how many frames which lane is given another value, another
 * number to add, or is over. The values are the engine's, to the last one, in every frame: where they do not come of adding
 * the same number again and again, the stream has a new piece.
 *
 * The rows of a pattern can last longer in one place of the song than in another (a swing, a speed command): it is a pattern
 * of its own for the player each time. Where the song goes round it can go on in another tempo than it had there first, so
 * its last scenes are followed until they are played as before (trkSongTimes).
 */
import { CMD, type TrkSong } from './song';
import { ROW_PARTS, TRK_MOVE_KINDS, trkFitPoints, trkIsFilterMove, trkMoveAt, trkMoveResonance, trkMoveValue, type TrkMove, type TrkMoveKind, type TrkMovePoint, type TrkMoves } from './moves';

/** The bits of a lane that are under its value. They put it where the player has use for it: the pitch's whole semitones in
 *  the highest byte, the held cutoff as $d415 and $d416 have it, a vibrato's depth and the resonance in the highest byte. */
export const TRK_LANE_UP: Readonly<Record<TrkMoveKind, number>> = { bend: 11, vibrato: 16, pulse: 8, filter: 13, cutoff: 12, resonance: 16 };
/** What a byte of the stream says after the frames there are until it: the lane (its number among those the song has), and
 *  what of it. The bytes of the value come first, then those of what is added (none: nothing is), the lowest first, and then
 *  the filter's: the resonance and the voices as $d417 has them, and the mode as $d418 has it. A lane after the last, that
 *  is over, is for a wait of more frames than a byte can say. */
export const LANE = { which: 7, more: 8, off: 16, value: 32, add: 64, set: 128 } as const;
const ALL = 2 ** 24;

/** the frames each row lasts: of the scenes before the one the song goes round to, and of those from there on, once for each
 *  time they are played in another way; and which of these times comes after the last */
export interface TrkSongTimes { first: number[][]; rounds: number[][][]; back: number }
export function trkSongTimes(song: TrkSong): TrkSongTimes {
  const n = song.scenes.length, loop = song.loop < 0 ? n : song.loop, sets = song.patterns.map(p => p.rows.some(r => r.cmd === CMD.speed));
  let speed: readonly number[] = song.speed, parity = 0;
  const play = (from: number, to: number) => song.scenes.slice(from, to).map(s => {
    const by = s.cells.flatMap(c => (c && sets[c.pattern] ? [song.patterns[c.pattern].rows] : []));
    return Array.from({ length: s.rows }, (_, k) => {
      for (const rows of by) { const r = rows[k % rows.length]; if (r.cmd === CMD.speed) speed = [r.arg, r.arg]; }
      const frames = speed[parity];
      parity ^= 1;
      return frames;
    });
  });
  const first = play(0, loop), rounds: number[][][] = [], seen = new Map<string, number>();
  if (loop === n) return { first, rounds, back: 0 };
  for (;;) {
    const how = speed[0] === speed[1] ? `${speed[0]}` : `${speed.join()} ${parity}`, was = seen.get(how);
    if (was !== undefined) return { first, rounds, back: was };
    seen.set(how, rounds.length);
    rounds.push(play(loop, n));
  }
}

/** What is moved in each frame of a pattern (null: nothing is), its rows so many frames long. `set`: what the filter's have
 *  beside that, two bytes in one number. */
export type TrkLaneFrames = Partial<Record<TrkMoveKind, { v: (number | null)[]; set: number[] }>>;
/** the place of each frame of rows that last so long, in parts of a row */
export const trkFramePlaces = (lens: readonly number[]): number[] => lens.flatMap((n, row) => Array.from({ length: n }, (_, f) => row * ROW_PARTS + Math.floor(f * ROW_PARTS / n)));
/** ... of a voice of the SID `sid` (null: nothing is moved in them) */
export function trkLaneFrames(m: TrkMoves, lens: readonly number[], sid: number): TrkLaneFrames | null {
  const places = trkFramePlaces(lens), out: TrkLaneFrames = {};
  let any = false;
  for (const k of TRK_MOVE_KINDS) {
    if (!m[k]) continue;
    const v: (number | null)[] = [], set: number[] = [], filter = trkIsFilterMove(k);
    for (const t of places) {
      const x = trkMoveAt(m[k], t);
      v.push(x ? trkMoveValue(x, t) : null);
      set.push(x && filter ? ((k === 'filter' ? trkMoveResonance(x, t) << 4 : 0) | (((x.voices ?? 63) >> (sid * 3)) & 7)) << 8 | (x.mode ?? 1) << 4 : 0);
    }
    if (v.some(x => x !== null)) { out[k] = { v, set }; any = true; }
  }
  return any ? out : null;
}

/** a piece of a lane: from a frame on, with a value of its own or the one it has come to, and what is added in each frame
 *  after that */
interface Piece { at: number; lane: number; off?: boolean; value?: number; add?: number; set?: number }
function pieces(v: readonly (number | null)[], set: readonly number[], kind: TrkMoveKind, lane: number): Piece[] {
  const one = 2 ** TRK_LANE_UP[kind], out: Piece[] = [], filter = trkIsFilterMove(kind);
  /** how far the frames go on as they are to be from the value `a` in frame `i`, and what is to be added for that */
  const reach = (a: number, i: number, end: number): { to: number; add: number } => {
    let lo = -Infinity, hi = Infinity, to = i;
    for (let k = i + 1; k < end; k++) {
      const want = v[k]! * one - a, l = Math.max(lo, Math.ceil(want / (k - i))), h = Math.min(hi, Math.floor((want + one - 1) / (k - i)));
      if (l > h) break;
      lo = l; hi = h; to = k;
    }
    return { to, add: to === i || (lo <= 0 && hi >= 0) ? 0 : Math.round((lo + hi) / 2) };
  };
  // (`now`: the value it has come to in frame i, `step`: what is added for that, `last`: the frame of the last piece)
  let on = false, now = 0, step = 0, last = -1;
  for (let i = 0; i < v.length;) {
    if (v[i] === null) { if (on) out.push({ at: i, lane, off: true }); on = false; i++; continue; }
    let end = i + 1;
    while (end < v.length && v[end] !== null && set[end] === set[i]) end++;
    // where the line has a corner something else is added from there on; else the piece has a value of its own
    const ways = [0.5, 0, 0.25, 0.75, 1 - 1 / one].map(x => { const from = v[i]! * one + Math.floor(x * one); return { at: i, from, own: true, ...reach(from, i, end) }; });
    if (on && Math.floor(now / one) === v[i]) ways.push({ at: i, from: now, own: false, ...reach(now, i, end) });
    if (on && last < i - 1 && set[i - 1] === set[i]) { const x = reach(now - step, i - 1, end); if (x.to >= i) ways.push({ at: i - 1, from: now - step, own: false, ...x }); }
    const cost = (x: typeof ways[number]) => (2 + (x.own ? 3 : 0) + (x.add ? 3 : 0)) / (x.to - i + 1), p = ways.reduce((x, y) => (cost(y) < cost(x) ? y : x));
    out.push({ at: p.at, lane, ...(p.own ? { value: p.from } : {}), ...(p.add ? { add: p.add } : {}), ...(filter && (!on || (p.at === i && set[i] !== set[i - 1])) ? { set: set[i] } : {}) });
    on = true; last = p.at; step = p.add; now = p.from + p.add * (p.to + 1 - p.at); i = p.to + 1;
  }
  return out;
}
/** The stream of a pattern: its lanes' pieces, `kinds` being those the song has. */
export function trkMoveStream(frames: TrkLaneFrames, kinds: readonly TrkMoveKind[]): number[] {
  const all = kinds.flatMap((k, lane) => { const x = frames[k]; return x ? pieces(x.v, x.set, k, lane) : []; }).sort((a, b) => a.at - b.at || a.lane - b.lane), out: number[] = [];
  const low = (v: number) => { for (let k = 0; k < 24; k += 8) out.push(Math.floor(v / 2 ** k) & 255); };
  let last = -1;
  all.forEach((p, i) => {
    if (p.at !== last) { let wait = p.at - last; for (; wait > 255; wait -= 255) out.push(255, kinds.length | LANE.off); out.push(wait); last = p.at; }
    out.push(p.lane | (all[i + 1]?.at === p.at ? LANE.more : 0) | (p.off ? LANE.off : 0) | (p.value !== undefined ? LANE.value : 0) | (p.add ? LANE.add : 0) | (p.set !== undefined ? LANE.set : 0));
    if (p.value !== undefined) low(p.value);
    if (p.add) low(p.add);
    if (p.set !== undefined) out.push(p.set >> 8, p.set & 255);
  });
  out.push(0);
  return out;
}

/** ... and what it says of `n` frames; `byte`: the next one of the stream. */
export function trkReadStream(byte: () => number, kinds: readonly TrkMoveKind[], n: number): TrkLaneFrames {
  const state = [...kinds, null].map(() => ({ on: false, now: 0, add: 0, set: 0 })), out = kinds.map(() => ({ v: [] as (number | null)[], set: [] as number[] }));
  const low = () => { let v = 0; for (let k = 0; k < 24; k += 8) v += byte() * 2 ** k; return v; };
  let wait = byte();
  for (let f = 0; f < n; f++) {
    for (const s of state) s.now = (s.now + s.add) % ALL;
    if (wait && !--wait) {
      for (let what = LANE.more as number; what & LANE.more;) {
        what = byte();
        const s = state[what & LANE.which];
        if (!s) throw new Error('no such lane');
        s.on = !(what & LANE.off);
        if (!s.on) continue;
        if (what & LANE.value) s.now = low();
        s.add = what & LANE.add ? low() : 0;
        if (what & LANE.set) { s.set = byte() << 8; s.set |= byte(); }
      }
      wait = byte();
    }
    kinds.forEach((k, i) => {
      const s = state[i], v = k !== 'filter' && s.now >= ALL / 2 ? s.now - ALL : s.now;
      out[i].v.push(s.on ? Math.floor(v / 2 ** TRK_LANE_UP[k]) : null); out[i].set.push(s.on ? s.set : 0);
    });
  }
  const made: TrkLaneFrames = {};
  kinds.forEach((k, i) => { if (out[i].v.some(x => x !== null)) made[k] = out[i]; });
  return made;
}
/** What is moved in each frame as movements again, which are the same numbers in every one of them. `places`: where each
 *  frame is, `end`: the end of the pattern. */
export function trkMovesOfFrames(frames: TrkLaneFrames, places: readonly number[], end: number): TrkMoves | undefined {
  const out: { [K in TrkMoveKind]?: TrkMove[] } = {};
  for (const k of TRK_MOVE_KINDS) {
    const x = frames[k], list: TrkMove[] = [];
    if (!x) continue;
    /** the filter's mode and voices, without the resonance */
    const how = (f: number) => x.set[f] & 0x07ff;
    for (let i = 0; i < x.v.length;) {
      if (x.v[i] === null) { i++; continue; }
      let to = i + 1;
      while (to < x.v.length && x.v[to] !== null && how(to) === how(i)) to++;
      const point = (f: number, t: number): TrkMovePoint => ({ t, v: x.v[f]!, ...(k === 'filter' ? { r: x.set[f] >> 12 } : {}) }), all = Array.from({ length: to - i }, (_, f) => point(i + f, places[i + f]));
      const route = (x.set[i] >> 8) & 7;
      all.push(point(to - 1, places[to] ?? end));
      list.push({ points: trkFitPoints(k, all, 0), ...(trkIsFilterMove(k) ? { mode: (x.set[i] >> 4) & 7, voices: route | (route << 3) } : {}) });
      i = to;
    }
    if (list.length) out[k] = list;
  }
  return Object.keys(out).length ? out : undefined;
}
