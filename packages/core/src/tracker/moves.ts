/* The movements of a SidTracker pattern (spec 10.10): what the wheels and the knobs of a MIDI device did while the song was
 * played and written, kept beside the pattern's rows and played again with them.
 *
 * A movement is a line through points, straight between two of them, for one thing: the pitch, a vibrato, the pulse width of
 * the pattern's own voice, or the SID's filter. It is there from its first point up to its last, which is where it is over;
 * outside of it the song has its own. Those of one thing are in order, and do not lie over each other.
 *
 * A point has its place in parts of a row, whatever the row lasts: a movement goes along with the tempo. What it is in a
 * frame is worked out from the frame's place in the pattern alone (trkMoveValue), so it is the same however that place was
 * come to: from the row before, from the end of a part that goes round, or in a clip that is started live.
 */

/** a row's parts: nearly every number of frames a row can last goes into it, and so each of them has a place of its own */
export const ROW_PARTS = 5040;

/** What is moved. The pitch in thirty-seconds of a semitone up or down, a vibrato of so many each way, the pulse width up
 *  or down (a voice's); and the filter's: `filter` is its cutoff as it was held by hand, with the resonance beside it, and
 *  `cutoff` and `resonance` are up or down from where the song has them. */
export type TrkMoveKind = 'bend' | 'vibrato' | 'pulse' | 'filter' | 'cutoff' | 'resonance';
export const TRK_MOVE_KINDS: readonly TrkMoveKind[] = ['bend', 'vibrato', 'pulse', 'filter', 'cutoff', 'resonance'];
/** how far each can go: BEND_MAX, PULSE_MAX and CUTOFF_MAX of song.ts */
export const TRK_MOVE_ENDS: Readonly<Record<TrkMoveKind, readonly [number, number]>> = {
  bend: [-1536, 1536], vibrato: [0, 127], pulse: [-4095, 4095], filter: [0, 2047], cutoff: [-2047, 2047], resonance: [-15, 15],
};
/** what is the SID's, not the voice's */
export const trkIsFilterMove = (k: TrkMoveKind): boolean => k === 'filter' || k === 'cutoff' || k === 'resonance';

/** a point: its place (parts of a row from the pattern's beginning) and its value, for `filter` with the resonance (0-15) */
export interface TrkMovePoint { t: number; v: number; r?: number }
export interface TrkMove {
  /** two or more, each later than the one before it */
  points: TrkMovePoint[];
  /** The filter's: what it lets through (1 low, 2 band, 4 high) and the voices that go through it, a bit each. For `cutoff`
   *  and `resonance` that is where the song has no filter of its own. */
  mode?: number; voices?: number;
}
export type TrkMoves = { readonly [K in TrkMoveKind]?: readonly TrkMove[] };

// ---- what they are at a place ---------------------------------------------------------------------------------------
/** the last of them that begins at `t` or before it, -1: none does */
function lastFrom<T>(list: readonly T[], t: number, at: (x: T) => number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at(list[m]) <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}
const starts = (m: TrkMove): number => m.points[0].t, ends = (m: TrkMove): number => m.points[m.points.length - 1].t;
/** The movement that is on at a place (null: none is). */
export function trkMoveAt(list: readonly TrkMove[] | undefined, t: number): TrkMove | null {
  const m = list && list[lastFrom(list, t, starts)];
  return m && t < ends(m) ? m : null;
}
/** the line's height at a place, not rounded */
function height(p: readonly TrkMovePoint[], t: number, of: (q: TrkMovePoint) => number): number {
  const i = Math.max(0, Math.min(p.length - 2, lastFrom(p, t, q => q.t))), a = p[i], b = p[i + 1];
  return of(a) + (of(b) - of(a)) * (t - a.t) / (b.t - a.t);
}
const value = (q: TrkMovePoint): number => q.v, second = (q: TrkMovePoint): number => q.r ?? 0;
/** a movement's value at a place it is on at, whole; and the resonance beside it (`filter`) */
// (never the -0 that half a one under 0 is rounded to)
export const trkMoveValue = (m: TrkMove, t: number): number => Math.round(height(m.points, t, value)) || 0;
export const trkMoveResonance = (m: TrkMove, t: number): number => Math.round(height(m.points, t, second)) || 0;

// ---- parts of them --------------------------------------------------------------------------------------------------
const pointAt = (m: TrkMove, t: number): TrkMovePoint => ({ t, v: trkMoveValue(m, t), ...(m.points[0].r === undefined ? {} : { r: trkMoveResonance(m, t) }) });
/** The movement that a part was cut from. What is written goes on over the one that was there, some rows more each time: cut
 *  from what is left of it, where the line begins at a whole number, that would creep away from where it was. */
const cutFrom = new WeakMap<TrkMove, TrkMove>();
/** the part of a movement that is between two places (null: none of it is) */
function between(m: TrkMove, from: number, to: number): TrkMove | null {
  const a = Math.max(from, starts(m)), b = Math.min(to, ends(m)), all = cutFrom.get(m) ?? m;
  if (a >= b) return null;
  if (a === starts(m) && b === ends(m)) return m;
  const part = { ...m, points: [pointAt(all, a), ...all.points.filter(q => q.t > a && q.t < b), pointAt(all, b)] };
  cutFrom.set(part, all);
  return part;
}
const shifted = (m: TrkMove, by: number): TrkMove => (by ? { ...m, points: m.points.map(q => ({ ...q, t: q.t + by })) } : m);
/** one that goes on from another: from where that is over, at the same height, and with the same filter */
const goesOn = (a: TrkMove, b: TrkMove): boolean => {
  const p = a.points[a.points.length - 1], q = b.points[0];
  return p.t === q.t && p.v === q.v && p.r === q.r && a.mode === b.mode && a.voices === b.voices;
};
/** in order, and those that go on from one another made one */
function inOrder(list: readonly TrkMove[]): TrkMove[] {
  const out: TrkMove[] = [];
  /** the points that were left out of the last line of the last one */
  let gone: TrkMovePoint[] = [];
  for (const m of list.slice().sort((a, b) => starts(a) - starts(b))) {
    const a = out[out.length - 1];
    if (!a || !goesOn(a, m)) { out.push(m); gone = []; continue; }
    // (the point between them is needed only where the line has a corner there; near all that were left out before it, as
    // many small corners one after the other are a bend)
    const p = a.points[a.points.length - 2], q = m.points[0], r = m.points[1], line = [p, r], all = [...gone, q];
    const straight = all.every(x => Math.abs(height(line, x.t, value) - x.v) <= 0.5 && Math.abs(height(line, x.t, second) - second(x)) <= 0.5);
    out[out.length - 1] = { ...a, points: [...a.points.slice(0, -1), ...(straight ? [] : [q]), ...m.points.slice(1)] };
    gone = straight && m.points.length === 2 ? all : [];
  }
  return out;
}
/** each thing's movements made into others; undefined when nothing is left, and the very same when nothing is changed */
function each(m: TrkMoves | undefined, f: (list: readonly TrkMove[], kind: TrkMoveKind) => readonly TrkMove[], kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): TrkMoves | undefined {
  const out: { [K in TrkMoveKind]?: readonly TrkMove[] } = {};
  let any = false, changed = false;
  for (const k of TRK_MOVE_KINDS) {
    const was = m?.[k], now = kinds.includes(k) ? f(was ?? [], k) : was ?? [];
    if (now.length) { out[k] = now; any = true; }
    if (now !== was && (was || now.length)) changed = true;
  }
  return changed ? (any ? out : undefined) : m;
}
const sameMove = (a: TrkMove, b: TrkMove): boolean => a === b || (a.mode === b.mode && a.voices === b.voices && a.points.length === b.points.length && a.points.every((p, i) => { const q = b.points[i]; return p.t === q.t && p.v === q.v && p.r === q.r; }));
/** two patterns' movements are the same: all of them, or those of these things */
export function trkSameMoves(a: TrkMoves | undefined, b: TrkMoves | undefined, kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): boolean {
  return a === b || kinds.every(k => { const x = a?.[k] ?? [], y = b?.[k] ?? []; return x === y || (x.length === y.length && x.every((m, i) => sameMove(m, y[i]))); });
}

/** What is between two places taken away. */
export function trkClearMoves(m: TrkMoves | undefined, from: number, to: number, kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): TrkMoves | undefined {
  return each(m, list => (list.some(x => starts(x) < to && ends(x) > from) ? list.flatMap(x => [between(x, -Infinity, from), between(x, to, Infinity)].flatMap(y => (y ? [y] : []))) : list), kinds);
}
/** What is between two places, by itself: it begins at 0. */
export function trkMovesPart(m: TrkMoves | undefined, from: number, to: number): TrkMoves | undefined {
  return from <= 0 && TRK_MOVE_KINDS.every(k => (m?.[k] ?? []).every(x => ends(x) <= to)) ? m : each(m, list => list.flatMap(x => { const y = between(x, from, to); return y ? [shifted(y, -from)] : []; }));
}
/** `piece`, which begins at 0, put at a place over what is there for `length` parts, of all kinds or of these. */
export function trkPutMoves(m: TrkMoves | undefined, at: number, length: number, piece: TrkMoves | undefined, kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): TrkMoves | undefined {
  const left = trkClearMoves(m, at, at + length, kinds);
  const now = each(left, (list, k) => {
    const more = (piece?.[k] ?? []).flatMap(x => { const y = between(x, 0, length); return y ? [shifted(y, at)] : []; });
    return more.length ? inOrder([...list, ...more]) : list;
  }, kinds);
  return trkSameMoves(m, now) ? m : now;
}
/** Pieces that begin at 0 put one after the other, each at its place; none reaches the next one's. */
export function trkLaidMoves(pieces: readonly { at: number; moves: TrkMoves | undefined }[]): TrkMoves | undefined {
  return each(undefined, (_, k) => inOrder(pieces.flatMap(p => (p.moves?.[k] ?? []).map(x => shifted(x, p.at)))));
}
/** Room made at a place, so many parts long: what comes after it is later, and a line that is on there stands still
 *  through it. */
export function trkOpenMoves(m: TrkMoves | undefined, at: number, by: number): TrkMoves | undefined {
  return each(m, list => (list.some(x => ends(x) > at) ? inOrder(list.flatMap(x => {
    if (ends(x) <= at) return [x];
    if (starts(x) >= at) return [shifted(x, by)];
    const before = between(x, -Infinity, at)!, after = shifted(between(x, at, Infinity)!, by), p = after.points[0];
    return [before, { ...x, points: [{ ...p, t: at }, p] }, after];
  })) : list));
}
/** What is from a place on, so many parts of it, taken out: what comes after it is earlier. */
export function trkCloseMoves(m: TrkMoves | undefined, at: number, by: number): TrkMoves | undefined {
  return each(m, list => (list.some(x => ends(x) > at) ? inOrder(list.flatMap(x => [between(x, -Infinity, at), ...[between(x, at + by, Infinity)].map(y => y && shifted(y, -by))].flatMap(y => (y ? [y] : [])))) : list));
}

// ---- a line through what was sampled --------------------------------------------------------------------------------
/** The points of a line that is no further than `off` from any of these (`offR`: for the resonance), as few as it goes on
 *  straight from each; with 0 it is the very number at every one of them. It begins with the first and ends with the last, and
 *  goes nowhere that the thing cannot: at the end of what it can be the line is there, and not a little past it. */
export function trkFitPoints(kind: TrkMoveKind, all: readonly TrkMovePoint[], off: number, offR = off): TrkMovePoint[] {
  const last = all.length - 1, out = all.slice(0, 1), has = all[0]?.r !== undefined;
  /** the ways a line can go from a point and be near enough to those after it, and the whole number it is at then */
  const way = (wide: number, [least, most]: readonly [number, number]) => {
    const w = wide || 0.4999;
    let from = 0, lo = 0, hi = 0;
    return {
      begin(v: number): void { from = v; lo = -Infinity; hi = Infinity; },
      on(d: number, v: number): boolean { lo = Math.max(lo, (v - w - from) / d); hi = Math.min(hi, (v + w - from) / d); return lo <= hi; },
      at(d: number, v: number, end: boolean): number | null { const a = Math.max(least, Math.ceil(from + lo * d - 1e-9)), b = Math.min(most, Math.floor(from + hi * d + 1e-9)); return a > b || (end && (v < a || v > b)) ? null : Math.max(a, Math.min(b, v)); },
    };
  };
  const V = way(off, TRK_MOVE_ENDS[kind]), R = way(offR, [0, 15]);
  for (let i = 0; i < last;) {
    const a = out[out.length - 1];
    let end = i + 1, p = all[end];
    V.begin(a.v); R.begin(a.r ?? 0);
    for (let k = i + 1; k <= last; k++) {
      const q = all[k], d = q.t - a.t;
      if (!V.on(d, q.v) || (has && !R.on(d, q.r ?? 0))) break;
      const v = V.at(d, q.v, k === last), r = has ? R.at(d, q.r ?? 0, k === last) : 0;
      if (v !== null && r !== null) { end = k; p = has ? { t: q.t, v, r } : { t: q.t, v }; }
    }
    out.push(p); i = end;
  }
  return out;
}

// ---- put right, and as text -----------------------------------------------------------------------------------------
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const whole = (v: unknown, lo: number, hi: number, or: number): number => { const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : or; return n <= lo ? lo : n > hi ? hi : n || 0; };
/** the most points a pattern's line has: one for each frame of the longest pattern there can be, and one more */
const POINTS = 128 * 63 + 1;
/** Anything read as the movements of a pattern of so many rows: those that lie over an earlier one, or outside of the
 *  pattern, cut off (undefined: there are none). */
export function trkTidyMoves(v: unknown, rows: number): TrkMoves | undefined {
  const o = rec(v), end = rows * ROW_PARTS, raw: { [K in TrkMoveKind]?: TrkMove[] } = {};
  let any = false;
  for (const k of TRK_MOVE_KINDS) {
    const [lo, hi] = TRK_MOVE_ENDS[k], list: TrkMove[] = [];
    let from = 0, left = POINTS;
    const all = (Array.isArray(o[k]) ? o[k] as unknown[] : []).map(rec).map(m => {
      const points: TrkMovePoint[] = [];
      for (const p of (Array.isArray(m.points) ? m.points as unknown[] : []).slice(0, POINTS).map(rec).map(p => ({ t: whole(p.t, 0, 256 * ROW_PARTS, 0), v: whole(p.v, lo, hi, 0), ...(k === 'filter' ? { r: whole(p.r, 0, 15, 0) } : {}) })).sort((a, b) => a.t - b.t)) if (!points.length || p.t > points[points.length - 1].t) points.push(p);
      return { points, ...(trkIsFilterMove(k) ? { mode: whole(m.mode, 0, 7, 1), voices: whole(m.voices, 0, 63, 63) } : {}) };
    }).filter(m => m.points.length > 1).sort((a, b) => starts(a) - starts(b));
    for (const m of all) {
      const x = between(m, from, end);
      if (!x || x.points.length > left) continue;
      list.push(x); from = ends(x); left -= x.points.length;
    }
    if (list.length) { raw[k] = list; any = true; }
  }
  return any ? raw : undefined;
}
/** a place as it is written: the row, and the part of it with as many decimals as say which it is */
const placeText = (t: number): string => String(Number((t / ROW_PARTS).toFixed(4)));
/** The movements as they are in a song's file, each a line of text: `0:0 1.5:24 3:0` (a row and the value there), for the
 *  filter `mode=1 voices=7 0:1024/8 4:2047/8`. */
export function trkMovesText(m: TrkMoves): Partial<Record<TrkMoveKind, string[]>> {
  const out: Partial<Record<TrkMoveKind, string[]>> = {};
  for (const k of TRK_MOVE_KINDS) if (m[k]?.length) out[k] = m[k]!.map(x => [...(x.mode === undefined ? [] : [`mode=${x.mode}`]), ...(x.voices === undefined ? [] : [`voices=${x.voices}`]), ...x.points.map(p => `${placeText(p.t)}:${p.v}${p.r === undefined ? '' : `/${p.r}`}`)].join(' '));
  return out;
}
/** ... read again, to be put right by trkTidyMoves */
export function trkReadMoves(v: unknown): Record<string, unknown> {
  const o = rec(v), out: Record<string, unknown> = {};
  for (const k of TRK_MOVE_KINDS) if (Array.isArray(o[k])) out[k] = (o[k] as unknown[]).map(line => {
    const m: { points: TrkMovePoint[]; mode?: number; voices?: number } = { points: [] };
    for (const word of String(line).trim().split(/\s+/)) {
      const at = /^(\d+(?:\.\d+)?):(-?\d+)(?:\/(\d+))?$/.exec(word), set = /^(mode|voices)=(\d+)$/.exec(word);
      if (at) m.points.push({ t: Math.round(Number(at[1]) * ROW_PARTS), v: Number(at[2]), ...(at[3] === undefined ? {} : { r: Number(at[3]) }) });
      else if (set) m[set[1] as 'mode' | 'voices'] = Number(set[2]);
    }
    return m;
  });
  return out;
}
