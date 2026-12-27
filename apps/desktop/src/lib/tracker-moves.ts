/* The movements in SidTracker's piano roll (spec 10.10): what the wheels and the knobs did while a pattern was recorded, a
 * lane for each thing they turned, under the notes. Here is how such a lane is laid out, what its values are in words, and
 * what the mouse does in it: with the left button a line is drawn over what is there, and with the right one a movement is
 * taken away, or the part of it that is drawn over. What a movement is is core's (tracker/moves.ts).
 *
 * As in lib/tracker-roll.ts the mouse is told in rows of the scene, and in parts of the lane from its top. A drag is worked
 * out from the movements as they were at the press, not from the step before: what it goes over and leaves comes back. */
import {
  ROW_PARTS, TRK_MOVE_ENDS, TRK_MOVE_KINDS, trkDropMoves, trkFitPoints, trkIsFilterMove, trkMoveAt, trkMoveResonance, trkMoveValue, trkSetMoves, trkWriteMove,
  type SidModel, type TrkMove, type TrkMoveKind, type TrkMovePoint, type TrkPattern, type TrkSong,
} from '@mimir/core';
import { edit, editDone, trk } from '../store/tracker';
import { cutoffHz, hzText } from './tracker-draw';
import { sayBy } from './tracker-fx';
import { dragKey, goView, rollHere, rollUp, take, useRoll, type RollHere, type RollPoint } from './tracker-roll';
import { fxShown, showFx } from './tracker-roll-fx';
import { goScene, letFree } from './tracker-typing';
import type { MenuItem } from './types';

const roll = useRoll.getState, clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// ---- in words -------------------------------------------------------------------------------------------------------
/** what each is called, beside its lane where there is little room, and in a sentence */
export const MOVES: Readonly<Record<TrkMoveKind, { name: string; short: string; the: string }>> = {
  bend: { name: 'Pitch', short: 'Pitch', the: 'the pitch' }, vibrato: { name: 'Vibrato', short: 'Vibrato', the: 'the vibrato' }, pulse: { name: 'Pulse width', short: 'Pulse', the: 'the pulse width' },
  filter: { name: 'Filter', short: 'Filter', the: 'the filter' }, cutoff: { name: 'Cutoff', short: 'Cutoff', the: 'the cutoff' }, resonance: { name: 'Resonance', short: 'Reson.', the: 'the resonance' },
};
/** ... and as one of its movements: `pulse width` */
const plain = (k: TrkMoveKind): string => MOVES[k].name.toLowerCase();
const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
/** a movement's value, as it is said beside the pointer */
export function sayMove(kind: TrkMoveKind, { v, r }: Pick<TrkMovePoint, 'v' | 'r'>, model: SidModel): string {
  switch (kind) {
    case 'bend': { const t = sayBy(v / 32); return `${t} ${t === '+1' || t === '−1' ? 'semitone' : 'semitones'}`; }
    case 'vibrato': return `${Math.round(v / 0.32)} cents`;
    case 'filter': return `${hzText(cutoffHz(v, model))}, resonance ${r ?? 0}`;
    default: return `${signed(Math.round(v / TRK_MOVE_ENDS[kind][1] * 100))} %`;
  }
}
/** the things a pattern has movements of */
export const movesIn = (p: Pick<TrkPattern, 'moves'> | undefined): TrkMoveKind[] => TRK_MOVE_KINDS.filter(k => p?.moves?.[k]?.length);
/** ... in words: `pitch, filter` */
export const sayMoves = (p: Pick<TrkPattern, 'moves'> | undefined): string => movesIn(p).map(plain).join(', ');

// ---- a lane ---------------------------------------------------------------------------------------------------------
/** px: how high a lane is (tracker-fx.css), and what is left free over the line where it is highest, and under it */
export const MOVE_LANE = 32;
const FREE = 3;
/** How far a lane can go: the first of these that has room for what is there. The small bends are the ones that are used. The
 *  line through what was turned can go a little past where the wheel stopped (core's trkFitPoints): `OVER` is still seen */
const REACH: Readonly<Record<TrkMoveKind, readonly number[]>> = { bend: [64, 160, 384, 768, 1536], vibrato: [16, 32, 64, 127], pulse: [1024, 2048, 4095], filter: [2047], cutoff: [512, 1024, 2047], resonance: [5, 15] };
const OVER = 1.05;
/** the values at a lane's foot and at its top */
export type MoveScale = readonly [lo: number, hi: number];
export function moveScale(kind: TrkMoveKind, list: readonly TrkMove[]): MoveScale {
  let most = 0;
  for (const m of list) for (const p of m.points) most = Math.max(most, Math.abs(p.v));
  const top = REACH[kind].find(x => x * OVER >= most) ?? TRK_MOVE_ENDS[kind][1];
  return [TRK_MOVE_ENDS[kind][0] < 0 ? -top : 0, top];
}
/** px from the lane's top to a value */
export const moveY = (v: number, [lo, hi]: MoveScale): number => FREE + (hi - v) / (hi - lo) * (MOVE_LANE - 2 * FREE);
/** the value at a place, in parts of the lane from its top: near the middle of one that goes both ways it is just that */
export function moveAtY(kind: TrkMoveKind, y: number, s: MoveScale): number {
  const each = (s[1] - s[0]) / (MOVE_LANE - 2 * FREE), v = s[1] - (y * MOVE_LANE - FREE) * each;
  return s[0] < 0 && Math.abs(v) < 1.5 * each ? 0 : clamp(Math.round(v), ...TRK_MOVE_ENDS[kind]);
}
/** a movement as it is drawn, px from the pattern's beginning: its line, what is between that and nothing, and (`filter`)
 *  the resonance's line */
export interface MoveDrawn { line: string; area: string; second: string }
export function drawMove(kind: TrkMoveKind, m: TrkMove, s: MoveScale, px: number): MoveDrawn {
  const x = (p: TrkMovePoint) => (p.t / ROW_PARTS * px).toFixed(1), way = (y: (p: TrkMovePoint) => number) => m.points.map((p, i) => `${i ? 'L' : 'M'}${x(p)} ${y(p).toFixed(1)}`).join('');
  const line = way(p => moveY(p.v, s)), rest = moveY(Math.max(0, s[0]), s).toFixed(1), res: MoveScale = [0, 15];
  return { line, area: `${line}L${x(m.points[m.points.length - 1])} ${rest}L${x(m.points[0])} ${rest}Z`, second: kind === 'filter' ? way(p => moveY(p.r ?? 0, res)) : '' };
}
/** What of a lane is pointed at, or drawn: the scene's row there, with a part of one, and the value (`on`: a movement has it
 *  there). `scale`: the lane's, which stays as it is as long as something is held in it. */
export interface MovePlace { kind: TrkMoveKind; x: number; v: number; r?: number; on: boolean; scale: MoveScale }
const listIn = (h: RollHere, kind: TrkMoveKind): readonly TrkMove[] => h.song.patterns[h.pattern]?.moves?.[kind] ?? [];
/** the lanes that are seen: those of the pattern's movements, and one that something is held in though nothing is left there */
export function moveLanes(h: RollHere, held: TrkMoveKind | null): TrkMoveKind[] {
  const has = movesIn(h.song.patterns[h.pattern]);
  return TRK_MOVE_KINDS.filter(k => has.includes(k) || k === held);
}
const sizeOf = (h: RollHere): number => h.rows.length || h.long;
/** the scene's row the round of the pattern begins on that a place is in */
const roundOf = (h: RollHere, x: number): number => { const row = clamp(Math.floor(x), 0, h.long - 1); return row - row % sizeOf(h); };
const placeAt = (h: RollHere, kind: TrkMoveKind, x: number, scale: MoveScale): MovePlace => {
  const t = clamp(Math.floor((x - roundOf(h, x)) * ROW_PARTS), 0, sizeOf(h) * ROW_PARTS - 1), m = trkMoveAt(listIn(h, kind), t);
  return { kind, x: clamp(x, 0, h.long), v: m ? trkMoveValue(m, t) : 0, ...(m && kind === 'filter' ? { r: trkMoveResonance(m, t) } : {}), on: !!m, scale };
};

// ---- the mouse ------------------------------------------------------------------------------------------------------
/** what is under the pointer in a lane (null: it has left it) */
export function movesOver(p: RollPoint | null, kind: TrkMoveKind): void {
  if (roll().held) return;
  const h = rollHere(), list = listIn(h, kind), now = p && list.length ? placeAt(h, kind, p.x, moveScale(kind, list)) : null, was = roll().moves;
  if (now || was) useRoll.setState({ moves: now, lane: null, grip: null, over: null });
}
/** the pattern as it was at a press, but for what others have changed in it since, with a movement put between two places */
function written(s: TrkSong, pattern: number, kind: TrkMoveKind, was: readonly TrkMove[], from = 0, to = 0, move: TrkMove | null = null): TrkSong {
  const { [kind]: _, ...rest } = s.patterns[pattern]?.moves ?? {}, moves = { ...rest, ...(was.length ? { [kind]: was } : {}) };
  return trkWriteMove(trkSetMoves(s, pattern, Object.keys(moves).length ? moves : undefined), pattern, kind, from, to, move);
}
/** the right button was pressed where a lane has nothing, and let go there: the menu is for that */
let asked: TrkMoveKind | null = null;
export const movesAsked = (): TrkMoveKind | null => { if (roll().held) rollUp(); const k = asked; asked = null; return k; };
/** the movement a place is in, or the nearest one */
const nearest = (list: readonly TrkMove[], t: number): TrkMove | undefined => {
  const far = (m: TrkMove) => Math.max(0, m.points[0].t - t, t - m.points[m.points.length - 1].t);
  return list.reduce<TrkMove | undefined>((a, b) => (a && far(a) <= far(b) ? a : b), undefined);
};
/** A press in a lane with the left button (0) or the right (2). */
export function movesDown(p: RollPoint, kind: TrkMoveKind, button: number): void {
  if (roll().held || (button !== 0 && button !== 2)) return;
  letFree(); useRoll.setState({ said: null, grip: null, over: null, lane: null }); asked = null;
  const h = rollHere(), was = listIn(h, kind), scale = moveScale(kind, was), first = roundOf(h, p.x), size = Math.min(sizeOf(h), h.long - first), wide = size * p.px, away = button === 2 || roll().tool === 'erase', merge = dragKey(), { pattern } = h;
  if (pattern < 0) return;
  const what = away ? 'Take away a movement' : `Draw a ${plain(kind)} movement`, put = (f: (s: TrkSong) => TrkSong) => edit(what, f, merge);
  /** the px of the round that the pointer is at, as wide as they were at the press, and the place in the pattern that is */
  const col = (q: RollPoint): number => Math.round(clamp((q.x - first) * p.px, 0, wide)), at = (c: number): number => clamp(Math.round(c / p.px * ROW_PARTS), 0, size * ROW_PARTS);
  const row = clamp(Math.floor(p.x - first), 0, size - 1) * ROW_PARTS, one = nearest(was, at(col(p)));
  /** (a line that is drawn has the resonance that was there, and goes on with the filter as it was) */
  const point = (t: number, v: number): TrkMovePoint => {
    if (kind !== 'filter') return { t, v };
    const m = nearest(was, t), end = m && m.points[m.points.length - 1];
    return { t, v, r: m && end ? (t >= end.t ? end.r ?? 0 : trkMoveResonance(m, Math.max(t, m.points[0].t))) : 8 };
  }, made = (points: TrkMovePoint[]): TrkMove => ({ points, ...(trkIsFilterMove(kind) ? { mode: one?.mode ?? 1, voices: one?.voices ?? 63 } : {}) });
  /** the values drawn so far, by px of the round: where it is drawn over again the last one is there */
  const drawn = new Map<number, number>(), near = 0.6 * (scale[1] - scale[0]) / (MOVE_LANE - 2 * FREE);
  let last = { c: col(p), v: moveAtY(kind, p.y, scale) }, lo = last.c, hi = last.c;
  drawn.set(last.c, last.v);
  const onRow = (s: TrkSong, v: number): TrkSong => written(s, pattern, kind, was, row, row + ROW_PARTS, made([point(row, v), point(row + ROW_PARTS, v)]));
  const show = (q: RollPoint, v: number): void => { const h = rollHere(), there = placeAt(h, kind, clamp(q.x, first, first + size - 0.001), scale); useRoll.setState({ moves: away ? there : { ...there, v, on: true } }); };
  show(p, last.v);
  take(p, null, roll().at, q => {
    const c = col(q), v = moveAtY(kind, q.y, scale), by = Math.sign(c - last.c);
    for (let k = last.c; k !== c; k += by) drawn.set(k + by, Math.round(last.v + (v - last.v) * (k + by - last.c) / (c - last.c)));
    drawn.set(c, v); last = { c, v }; lo = Math.min(lo, c); hi = Math.max(hi, c);
    if (hi > lo) {
      const from = at(lo), to = at(hi), points = away ? [] : trkFitPoints(kind, Array.from({ length: hi - lo + 1 }, (_, i) => point(at(lo + i), drawn.get(lo + i)!)), near, 1);
      put(s => written(s, pattern, kind, was, from, to, away ? null : made(points)));
    } else if (!away) put(s => onRow(s, v));
    show(q, v);
  }, (far, off) => {
    // (a click, or no way to either side: the value on that row, or the whole movement away)
    if (lo === hi && !off && (away || !far)) {
      const m = away ? trkMoveAt(was, at(col(p))) : null;
      if (m) put(s => written(s, pattern, kind, was.filter(x => x !== m))); else if (away) asked = button === 2 ? kind : null; else put(s => onRow(s, last.v));
      editDone(true);
    }
    useRoll.setState({ moves: null });
  }, undefined, false, () => { put(s => written(s, pattern, kind, was)); useRoll.setState({ moves: null }); });
}
/** what the mouse does in a lane, for the line at the foot */
export function movesHint(at: MovePlace | null, tool: string): string {
  if (!at) return '';
  const { the } = MOVES[at.kind];
  return tool === 'erase' ? `Click: take the movement away. Drag: a part of it` : `Drag: draw ${the}. Right button: take a movement away, or drag it over a part of one`;
}

// ---- the menus ------------------------------------------------------------------------------------------------------
const takesAway = (k: TrkMoveKind): string => `Take away the ${plain(k)} movements`, TAKES_ALL = 'Take away all movements';
/** movements of a pattern taken away, all or of some things */
export function dropMoves(pattern: number, kinds: readonly TrkMoveKind[] = TRK_MOVE_KINDS): void {
  edit(kinds.length === 1 ? takesAway(kinds[0]) : TAKES_ALL, s => trkDropMoves(s, pattern, kinds)); editDone();
}
/** What can be done with a pattern's movements (nothing, if it has none): seen in the piano roll, if that is not where they
 *  are seen, and taken away. */
export function movesItems(scene: number, ch: number): MenuItem[] {
  const st = trk(), pattern = st.song.scenes[scene]?.cells[ch]?.pattern ?? -1, p = st.song.patterns[pattern], kinds = movesIn(p);
  if (!kinds.length) return [];
  const seen = st.view === 'roll' && st.scene === scene && st.cursor.ch === ch && fxShown();
  return [{ label: `Movements: ${sayMoves(p)}`, icon: 'moves', children: [
    ...(seen ? [] : [{ label: 'See them in the piano roll', icon: 'piano', run: () => { goScene(scene, ch); if (!fxShown()) showFx(true); goView('roll'); } }, { sep: true }] as MenuItem[]),
    ...kinds.map((k): MenuItem => ({ label: takesAway(k), icon: 'trash', run: () => dropMoves(pattern, [k]) })),
    ...(kinds.length > 1 ? [{ label: TAKES_ALL, icon: 'trash', run: () => dropMoves(pattern) }] as MenuItem[] : []),
  ] }];
}
