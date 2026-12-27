/* The effects in SidTracker's piano roll (spec 10.10): the commands of the pattern's rows, seen where the notes are and set
 * there. Those that move the pitch are lines over the notes, with knobs to take hold of (FxGrip); every one of them has a
 * sign on its row in a lane under the notes (FxItem), and a click on that opens a box of its own (TrkRollFx.tsx).
 *
 * As in lib/tracker-roll.ts the mouse is told in rows and lines, a drag is worked out from the rows as they were when
 * something was taken hold of, and what the rows become is core's (tracker/roll.ts). What an effect looks like is
 * lib/tracker-fx.ts. The one that is picked is known by the row of the pattern it begins on (RollState.fx). */
import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { CMD, NOTE_MAX, NOTE_OFF, PATTERN_ROWS_MAX, TRK_COMMANDS, trkClock, trkDrawSlides, trkEffects, trkFrame, trkGlideSpeed, trkNoteAt, trkPutEffects, trkRegisterAt, trkSetRows, trkVoices, type TrkBend, type TrkEffect, type TrkHeard, type TrkRolled, type TrkRollIn, type TrkRow, type TrkSlide, type TrkSong } from '@mimir/core';
import { editDone, trk, type TrackerState } from '../store/tracker';
import { cameTo, FX_UP, fxLines, fxReach, fxShort, fxStep, inRegister, pitchAt, sayBy, sayPitch, swingWay } from './tracker-fx';
import { dragKey, hear, howIn, mark, markFx, onLine, own, rollBeside, rollBlocks, rollGrid, rollHere, rollInstead, rollKey, rollSize, rollUp, say, sayLost, take, target, tell, useRoll, write, type RollHere, type RollMods, type RollPoint, type RollState, type Target } from './tracker-roll';
import { hitNote, sayLength, snap } from './tracker-roll-view';
import { cmdDefault, cmdOf, letFree, sayArg, sayMs, useTrkEdit, type PopAt } from './tracker-typing';

// (looked up as it is asked for: this module and the roll's load each other)
const roll = (): RollState => useRoll.getState(), put = (p: Partial<RollState>): void => useRoll.setState(p);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const isNote = (r: TrkRow | undefined): boolean => !!r && r.note > 0 && r.note < NOTE_OFF;
/** the effects are shown in the roll, or not: a choice that is kept */
export const fxShown = ({ sizes }: Pick<TrackerState, 'sizes'> = trk()): boolean => sizes.rollFx !== 0;
export function showFx(on: boolean): void { put({ fx: -1, box: null, grip: null, lane: null, by: -1, moves: null }); rollSize('rollFx', on ? 1 : 0); }

// ---- the effects of a pattern ---------------------------------------------------------------------------------------
/** An effect as the lane has it: a command, or a slide that goes on over several rows, up to and with `last`. */
export interface FxItem extends TrkEffect { last: number }
const isSlide = (cmd: number): boolean => cmd === CMD.up || cmd === CMD.down;
/** (they are for the note that begins on their row, and nothing without one) */
export const needsNote = (cmd: number): boolean => cmd === CMD.glide || cmd === CMD.late;
const lists = new WeakMap<TrkRollIn, FxItem[]>();
export function fxItems(h = rollHere()): readonly FxItem[] {
  if (h.pattern < 0) return [];
  const how = howIn(h.song, h.scene, h.ch), had = lists.get(how);
  if (had) return had;
  const out: FxItem[] = [];
  for (const e of trkEffects(h.rows, how)) {
    const b = out[out.length - 1];
    if (b && (isSlide(e.cmd) || e.cmd === CMD.glide) && b.cmd === e.cmd && b.of === e.of && b.last + 1 === e.row) { b.last = e.row; b.to = e.to; } else out.push({ ...e, last: e.row });
  }
  lists.set(how, out);
  return out;
}
const listed = (row: number, h = rollHere()): FxItem | undefined => fxItems(h).find(e => e.row <= row && e.last >= row);
export const fxAt = (row: number, h = rollHere()): FxItem | null => (row < 0 ? null : listed(row, h) ?? (row === roll().fx ? ending(row, h) : null));
/** A cut that ends a note as the pattern does is the note's length, and no effect (core's trkEffects). One that comes there in
 *  the hand can still be moved on, and set. */
function ending(row: number, h: RollHere): FxItem | null {
  const r = h.rows[row];
  let of = row;
  while (of >= 0 && !isNote(h.rows[of])) of--;
  return r?.cmd === CMD.cut ? { row, cmd: r.cmd, arg: r.arg, of, to: row + 1, last: row } : null;
}
/** the effects as the lane has them: with the one that is picked, whatever it is */
export function laneItems(h: RollHere, fx: number): readonly FxItem[] { const all = fxItems(h), e = fxAt(fx, h); return e && !all.includes(e) ? [...all, e].sort((a, b) => a.row - b.row) : all; }
const sayEnd = (row = roll().fx): string => (row >= 0 && rollHere().rows[row]?.cmd === CMD.cut && !listed(row) ? 'The note ends here now, as the pattern does' : '');
/** (a note whose end had to give up its row) */
function sayOpen(h: RollHere): string {
  const had = new Set(rollBlocks(h).filter(b => b.open).map(b => b.row));
  return !h.samples && rollBlocks().some(b => b.open && !had.has(b.row)) ? 'The note sounds on past the end now: its last rows are taken' : '';
}
/** the rows of the pattern in hand, or those it would have */
const sizeOf = (h: RollHere): number => h.rows.length || Math.min(PATTERN_ROWS_MAX, h.long);
const frameAt = (how: TrkRollIn, row: number): number => how.each?.[row] ?? how.frames ?? 6;
/** the frames of so many rows from one on, the last with a part of one */
function framesIn(how: TrkRollIn, row: number, rows: number): number {
  let n = 0;
  for (let i = 0; i < rows; i++) n += Math.min(1, rows - i) * frameAt(how, row + i);
  return n;
}
const endOf = (b: TrkBend): readonly [number, number] => b.way[b.way.length - 1];
/** the rows that the commands of a slide or a glide stand on: also those that the scene breaks off before. (Rows that slide the
 *  same way are one slide, as heard.ts has it, also over one with another command) */
function rowsOn(h: RollHere, b: TrkBend): number[] {
  let { last } = b;
  if ((b.round + 1) * sizeOf(h) > h.long) for (let i = last + 1; h.rows[i]?.cmd && !isNote(h.rows[i]) && (h.rows[i].cmd === b.cmd || (h.rows[i].cmd !== CMD.glide && !isSlide(h.rows[i].cmd)) || (isSlide(h.rows[i].cmd) && !h.rows[i].arg)); i++) if (h.rows[i].cmd === b.cmd && h.rows[i].arg) last = i;
  return Array.from({ length: last + 1 - b.row }, (_, i) => b.row + i).filter(r => h.rows[r]?.cmd === b.cmd);
}
const lastOn = (h: RollHere, b: TrkBend): number => Math.max(b.last, ...rowsOn(h, b));
/** What moves the pitch of a note by a command of the pattern, and not of a scene before: in the note's own round, and where it
 *  sounds on into the next one before the row it began on there. */
const its = (n: TrkHeard, b: { row: number; round: number }): boolean => b.row >= 0 && (b.round === n.round || (n.row >= 0 && b.round === n.round + 1 && b.row < n.row));
/** The slides and glides of a note that can be taken hold of. (One that is another in a round before is taken hold of there: the
 *  scene breaks it off here, or its rows are not as long, and how far its commands go is counted by those of the first round) */
const mine = (h: RollHere, n: TrkHeard, b: TrkBend): boolean => {
  if (!its(n, b)) return false;
  if (!mines.has(b)) mines.set(b, !b.round || !own(h).some(m => m.bends.some(x => x.row === b.row && x.round < b.round && its(m, x) && !(isSlide(b.cmd) ? alike(x, b, m.row === n.row) : lastOn(h, b) === b.last))));
  return mines.get(b)!;
};
const mines = new WeakMap<TrkBend, boolean>();
/** a slide takes as many rows as another and goes as far, and (`from`) begins where that does */
function alike(a: TrkBend, b: TrkBend, from: boolean): boolean {
  const [t0, f0] = a.way[0], [t1, f1] = endOf(a), [u0, g0] = b.way[0], [u1, g1] = endOf(b);
  return Math.abs(t1 - t0 - u1 + u0) < 1e-6 && f1 - f0 === g1 - g0 && (!from || f0 === g0);
}
/** the note an effect is heard on, in a round of the pattern if it is there, and which of its slides it is (-1: none) */
function heardOf(h: RollHere, e: FxItem, round = 0): { i: number; k: number } {
  const all = own(h), slide = isSlide(e.cmd), at = (r: number) => all.findIndex(n => n.row === e.of && n.round === r);
  let best = { i: -1, k: -1 }, far = Infinity;
  if (slide || e.cmd === CMD.glide) all.forEach((n, i) => n.bends.forEach((b, k) => {
    if ((b.cmd !== e.cmd && !(slide && isSlide(b.cmd))) || b.row > e.row || !mine(h, n, b)) return;
    const last = lastOn(h, b), off = (last < e.last ? 1000 : 0) + (b.round === round ? 0 : 1 + b.round);
    if (last >= e.row && off < far) { far = off; best = { i, k }; }
  }));
  return best.i >= 0 ? best : { i: at(round) < 0 ? at(0) : at(round), k: -1 };
}
/** The note that sounds on a row of the pattern, and the round it does in: the one that is asked for, or the first (-1: none
 *  does). `tail`: or one that dies away there, for a slide moves the pitch of that as well. */
function soundsOn(h: RollHere, row: number, round = 0, tail = false): { i: number; round: number } {
  const size = sizeOf(h), all = h.samples ? [] : own(h);
  for (const r of [round, ...Array.from({ length: Math.ceil(h.long / size) }, (_, k) => k)]) {
    const x = r * size + row;
    let i = all.length - 1;
    while (i >= 0 && !(all[i].at < x + 1 && (tail || all[i].to > x + 1e-6))) i--;
    if (i >= 0 && x < h.long) return { i, round: r };
  }
  return { i: -1, round: 0 };
}
/** the row of the pattern a note is over by, in one of its rounds */
const stopAt = (h: RollHere, n: TrkHeard, round: number): number => clamp(Math.ceil(n.to - round * sizeOf(h) - 1e-6), 1, sizeOf(h));

// ---- the knobs ------------------------------------------------------------------------------------------------------
/** What is taken hold of on the notes. Of a slide its end, its start, or its line, which is all of it; `new`: one that is
 *  not there yet, over the marked note's end; `glide`: where the pitch has come to the note from the one before it; `wave`:
 *  how fast and how deep a vibrato is. */
export type FxGripKind = 'end' | 'start' | 'line' | 'new' | 'glide' | 'wave';
/** `i`: which of the voice's notes, `k`: which of its slides, or vibratos (-1: there is none yet); its place, px from the
 *  scene's start and from the top line. */
export interface FxGrip { kind: FxGripKind; i: number; k: number; x: number; y: number }
/** whether a slide goes on right where another one is over */
const meets = (h: RollHere, n: TrkHeard, a: TrkBend | undefined, b: TrkBend | undefined): boolean => !!a && !!b && mine(h, n, a) && mine(h, n, b) && isSlide(a.cmd) && isSlide(b.cmd) && a.round === b.round && a.last + 1 === b.row;
/** px: how near a knob is taken hold of, and past the end of its note where something else can be meant; how near a line; and
 *  how far over its note one stands that would lie on its end */
const NEAR = 9, NEAR_PAST = 6, NEAR_LINE = 6, OVER = 7;

/** where a new slide of a note goes: over its end, half of it or a beat; null: it has no free row */
function roomFor(h: RollHere, n: TrkHeard): { from: number; to: number } | null {
  const how = howIn(h.song, h.scene, h.ch), to = stopAt(h, n, n.round), base = n.round * sizeOf(h);
  const first = Math.max(n.row, ...n.bends.filter(b => mine(h, n, b) && b.round === n.round).map(b => (b.cmd === CMD.glide ? Math.ceil(endOf(b)[0] - base - 1e-6) : b.last + 1)));
  for (const from of [Math.max(first, to - Math.max(1, Math.min(h.song.beat, Math.ceil((to - n.row) / 2)))), first]) if (from < to && trkDrawSlides(h.rows, [], 0x2000, [{ from, to, f: 0x4000 }], how).rows !== h.rows) return { from, to };
  return null;
}
/** the register a note could be gone to from: that of the one before it, which sounds until it begins (null: there is none,
 *  or it is at the note's pitch already) */
function cameFrom(h: RollHere, i: number): number | null {
  const all = own(h), a = all[i - 1], n = all[i], f = a && n && Math.abs(a.to - n.at) < 0.01 ? pitchAt(a, a.to) : null;
  return f === null || Math.abs(trkNoteAt(f, h.song.clock) - n.note) < 0.1 ? null : f;
}
/** the same for the note on a row, with a glide there already or not: in the first round that has one */
export function glideFrom(h: RollHere, row: number): number | null {
  const all = own(h);
  for (let i = 0; i < all.length; i++) {
    if (all[i].row !== row) continue;
    const b = all[i].bends.find(x => mine(h, all[i], x) && x.cmd === CMD.glide && x.row === row), f = b ? inRegister(b.way[0][1]) : cameFrom(h, i);
    if (f !== null) return f;
  }
  return null;
}
const rooms = new WeakMap<TrkHeard, { from: number; to: number } | null>();
const room = (h: RollHere, n: TrkHeard): { from: number; to: number } | null => { if (!rooms.has(n)) rooms.set(n, roomFor(h, n)); return rooms.get(n)!; };

/** The knobs of a note. `on`: it is pointed at or picked, and all of them are there, not only the ends of its slides;
 *  `marked`: also those for what it does not have yet. */
export function gripsOf(h: RollHere, i: number, px: number, lh: number, on: boolean, marked: boolean): FxGrip[] {
  const n = own(h)[i], out: FxGrip[] = [];
  if (h.samples || !n) return out;
  const { clock } = h.song, size = sizeOf(h), how = howIn(h.song, h.scene, h.ch), y = (note: number) => (NOTE_MAX - note + 0.5) * lh, yOf = (f: number) => y(trkNoteAt(inRegister(f), clock)), bar = y(n.note), inside = (x: number) => Math.min(x, h.long * px - 6), edge = inside(n.to * px);
  /** beside a pitch: over it, or (`under`, or at the top) under it */
  const by = (at: number, under = false) => (under || at < lh / 2 + OVER + 4 ? at + lh / 2 + OVER : at - lh / 2 - OVER);
  n.bends.forEach((b, k) => {
    if (!mine(h, n, b)) return;
    const [t0, f0] = b.way[0], [t1, f1] = endOf(b), x = inside(t1 * px), at = yOf(f1);
    if (b.cmd === CMD.glide) { if (b.row === n.row && on) out.push({ kind: 'glide', i, k, x, y: at }); return; }
    out.push({ kind: 'end', i, k, x, y: Math.abs(x - edge) < 11 && Math.abs(at - bar) < lh * 0.6 ? by(at) : at });
    // (where one slide goes on from another there is one knob for both)
    if (on && !meets(h, n, n.bends[k - 1], b)) out.push({ kind: 'start', i, k, x: t0 * px, y: yOf(f0) });
  });
  if (on) n.swings.forEach((s, k) => { if (!its(n, s) || s.at > n.to - 1e-6) return; const w = swingWay(n, s, clock, frameAt(how, s.row), px, lh); out.push({ kind: 'wave', i, k, x: Math.max(w.x, s.at * px + 5), y: Math.min(w.y, yOf(pitchAt(n, s.at)) - 5) }); });
  if (n.row < 0) return out;
  const cmd = h.rows[n.row]?.cmd ?? 0, was = !out.some(g => g.kind === 'glide') && on && (marked || cmd === CMD.glide) && (!cmd || cmd === CMD.glide) ? cameFrom(h, i) : null;
  // (a glide that is there at once, or could be: at the note's beginning, on the side that it would come from)
  if (was !== null) out.push({ kind: 'glide', i, k: -1, x: n.at * px, y: by(bar, yOf(was) > bar) });
  const last = n.bends[n.bends.length - 1], free = marked && !(last && endOf(last)[0] > n.to - 0.01) ? room(h, n) : null;
  // (one that sounds on into the next round has its rows in this one)
  if (free) { const t = Math.min(n.to, n.round * size + free.to); out.push({ kind: 'new', i, k: -1, x: inside(t * px), y: by(yOf(pitchAt(n, t))) }); }
  return out;
}
/** whether what moves the pitch is an effect of the lane, or some of it */
export const covers = (b: TrkBend, e: FxItem): boolean => b.row >= 0 && b.row <= e.last && b.last >= e.row && (b.cmd === e.cmd || (isSlide(b.cmd) && isSlide(e.cmd)));
/** The notes whose knobs are all there: that under the pointer (`i`), those that are marked or have the picked effect. */
export function awake(h: RollHere, s: Pick<RollState, 'at' | 'fx'>, i: number): Set<number> {
  const out = new Set<number>(), e = fxAt(s.fx, h), one = s.at.length === 1 ? s.at[0] : -1;
  own(h).forEach((n, k) => { if (k === i || (n.row >= 0 && (n.row === one || n.row === e?.of)) || (e && (n.bends.some(b => mine(h, n, b) && covers(b, e)) || n.swings.some(x => x.row === e.row && its(n, x))))) out.add(k); });
  return out;
}
/** all the knobs that are seen */
export function gripsNow(h: RollHere, s: Pick<RollState, 'at' | 'fx'>, i: number, px: number, lh: number): FxGrip[] {
  const on = awake(h, s, i), one = s.at.length === 1 ? s.at[0] : -1;
  return own(h).flatMap((n, k) => (on.has(k) || n.bends.length ? gripsOf(h, k, px, lh, on.has(k), n.row === one) : []));
}
/** the slide whose line is at a place, and (`still`) where the pitch stands still after it, off the note's own line */
function lineAt(h: RollHere, p: RollPoint, still: boolean): FxGrip | null {
  const x = p.x * p.px, y = p.y * p.h, { clock } = h.song;
  let best: FxGrip | null = null, far = NEAR_LINE;
  own(h).forEach((n, i) => {
    if (!n.bends.length || p.x < n.at - 1 || p.x > Math.max(n.to, endOf(n.bends[n.bends.length - 1])[0]) + 1) return;
    for (const l of fxLines(n, clock)) {
      if ((l.still && !still) || !mine(h, n, n.bends[l.bend])) continue;
      for (let j = 1; j < l.way.length; j++) {
        const [ax, an] = l.way[j - 1], [bx, bn] = l.way[j], x0 = ax * p.px, y0 = (NOTE_MAX - an + 0.5) * p.h, dx = bx * p.px - x0, dy = (an - bn) * p.h, u = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(x - x0 - u * dx, y - y0 - u * dy);
        // (over the note itself it is the note that is pointed at)
        if (d < far && Math.abs(an + (bn - an) * u - n.note) > 0.5) { far = d; best = { kind: 'line', i, k: l.bend, x, y }; }
      }
    }
  });
  return best;
}
const able = (): boolean => { const { tool } = roll(); return fxShown() && (tool === 'draw' || tool === 'select'); }, draws = (): boolean => roll().tool === 'draw';
/** what of a grip is there: not only what could be */
const there = (h: RollHere, g: FxGrip): boolean => g.kind !== 'new' && (g.kind !== 'glide' || h.rows[own(h)[g.i].row]?.cmd === CMD.glide);
/** What of the effects is at a place on the notes. `away`: to be taken away. A knob for what is not there yet is in the way of
 *  no note; and with Draw a note can be put where a slide has come to and the pitch stands still. */
export function gripAt(h: RollHere, p: RollPoint, away = false): FxGrip | null {
  if (h.samples || h.pattern < 0) return null;
  const x = p.x * p.px, y = p.y * p.h, all = own(h), draw = draws() && !away, line = lineAt(h, p, !draw), note = hitNote(all, x, Math.floor(p.y), p.px, onLine(false));
  const near = gripsNow(h, roll(), note?.i ?? line?.i ?? roll().by, p.px, p.h).filter(g => there(h, g) || (!away && !note)).map(g => ({ g, d: Math.hypot(g.x - x, g.y - y) + (g.kind === 'start' ? 2 : 0) })).filter(({ g, d }) => d <= (x > g.x && g.x > all[g.i].to * p.px - 1 && (draw || (note && note.i !== g.i)) ? NEAR_PAST : NEAR));
  return near.length ? near.reduce((a, b) => (b.d < a.d ? b : a)).g : line;
}
/** whether a place is by a note or one of its knobs, or on the way from the one to the other */
function byNote(h: RollHere, i: number, p: RollPoint): boolean {
  const n = own(h)[i], { at } = roll();
  if (!n) return false;
  const all = gripsOf(h, i, p.px, p.h, true, n.row >= 0 && at.length === 1 && at[0] === n.row), y = (NOTE_MAX - n.note + 0.5) * p.h, xs = [n.at * p.px, n.to * p.px, ...all.map(g => g.x)], ys = [y, ...all.map(g => g.y)], in_ = (v: number, of: number[]) => v >= Math.min(...of) - NEAR && v <= Math.max(...of) + NEAR;
  return in_(p.x * p.px, xs) && in_(p.y * p.h, ys);
}

// ---- slides, drawn --------------------------------------------------------------------------------------------------
/** An effect picked, by one of its rows (-1: none): a slide that has come to lie by another one is one with that. */
export function pickFx(row: number): void { markFx(row < 0 ? -1 : listed(row)?.row ?? row); }
interface Drawn { from: number; to: number; f: number }
/** and one that is put in a note: the register it goes to can depend on that it begins at */
type Put = Omit<TrkSlide, 'f'> & { f: number | ((from: number) => number) };
/** The rows with what is left of a note's slides, after an edit of one. `off`: the rows whose commands go; `put`: the slide in
 *  the hand as it is now, in a round of the pattern. The others go to where they went, and `next`, the one that went on from
 *  its end, begins there still. Of one that lost some of its rows the rest have the speeds they had, or (`aim`: another
 *  effect is on those rows already) it comes to where it went without them. `set`: rows that have what they are to have
 *  already. `f`: where the one in the hand comes to; `gone`: how many others have nowhere to go now. */
function redraw(h: RollHere, t: Pick<Target, 'rows' | 'how'> & { set?: readonly number[] }, n: TrkHeard, off: readonly number[], put: Put | null = null, round = n.round, next: TrkBend | null = null, aim = false): TrkRolled & { f: number; gone: number } {
  // (the scene's end can break the note off in its last round: what is left out by that is as it is where the note is played first)
  const whole = n.round ? own(h).find(x => x.row === n.row)! : n, slides = n.bends.filter(b => isSlide(b.cmd) && mine(h, n, b));
  if (whole !== n) slides.push(...whole.bends.filter(b => isSlide(b.cmd) && mine(h, whole, b) && !slides.some(x => x.row === b.row)).map(b => ({ ...b, round: b.round - whole.round + n.round })));
  const size = sizeOf(h), here = put ? round * size + put.from : Infinity, gone = new Set([...off, ...(put ? Array.from({ length: put.to - put.from }, (_, i) => put.from + i).filter(r => isSlide(t.rows[r]?.cmd ?? 0)) : [])]);
  const all = slides.filter(b => b !== next).map(b => { const rows = rowsOn(h, b), left = rows.filter(r => !gone.has(r) && !t.set?.includes(r) && t.rows[r].cmd === b.cmd), at = (row: number) => b.round * size + row; return { b, rows, left, at }; });
  // (from the first place on where something is another)
  const first = Math.min(here, ...all.flatMap(({ b, rows, left, at }) => (left.length < rows.length ? [aim ? at(b.row) : at(rows.find(r => !left.includes(r))!)] : [])));
  const list = all.flatMap(({ b, rows, left, at }): { at: number; rows: number[]; s: TrkSlide; whole: boolean }[] => {
    const cmds = left.map(row => ({ row, cmd: b.cmd, arg: t.rows[row].arg })), some = left.length < rows.length, last = rows[rows.length - 1];
    if (some && aim) return [{ at: at(b.row), rows: left, s: { from: b.row, to: last + 1, f: endOf(b)[1] }, whole: true }];
    if (some || (at(b.row) < here && at(last) >= here)) return cmds.map(c => ({ at: at(c.row), rows: [c.row], s: { from: c.row, to: c.row + 1, f: 0, was: { f: null, cmds: [c] } }, whole: false }));
    return [{ at: at(b.row), rows, s: { from: b.row, to: last + 1, f: endOf(b)[1] + waysOf(t, cmds.filter(c => c.row > b.last)), was: { f: b.way[0][1], cmds } }, whole: true }];
  }).filter(x => x.at >= first).sort((a, b) => a.at - b.at);
  const before = list.filter(x => x.at < here).map(x => x.s), after = list.filter(x => x.at >= here).map(x => x.s), f0 = cameTo(n, first), offs = [...(aim ? [] : gone), ...(next ? rowsOn(h, next) : []), ...list.flatMap(x => x.rows)];
  if (next && put) after.unshift({ from: put.to, to: next.last + 1, f: endOf(next)[1] });
  const draw = (l: readonly TrkSlide[]) => trkDrawSlides(t.rows, offs, f0, l, t.how), goal = !put ? 0 : typeof put.f === 'number' ? put.f : put.f(draw(before).f.pop() ?? f0), r = draw([...before, ...(put ? [{ ...put, f: goal }] : []), ...after]);
  return { ...r, f: put ? r.f[before.length] : f0, gone: list.filter(x => x.whole && firstSlide(r.rows, x.s) < 0).length };
}
/** how far some commands of slides go in the register */
const waysOf = ({ how }: Pick<Target, 'how'>, cmds: readonly { row: number; cmd: number; arg: number }[]): number => cmds.reduce((sum, { row, cmd, arg }) => sum + (cmd === CMD.up ? 4 : -4) * frameAt(how, row) * arg, 0);
/** the rows with a slide of a note drawn from a row to another and to a register: the one that is there (`k`), or another (-1) */
const slid = (h: RollHere, t: Pick<Target, 'rows' | 'how'>, n: TrkHeard, k: number, s: Omit<Put, 'f'> & Drawn, joint: TrkBend | null = null) => redraw(h, t, n, k < 0 ? [] : rowsOn(h, n.bends[k]), s, k < 0 ? n.round : n.bends[k].round, joint);
/** The commands of a slide so many rows on, as they stand (undefined: a row lasts longer there, or something else is on one). It
 *  went from a register, and does so there if that is the one it begins at. `over`: what else is there gives way. */
const along = ({ rows, how }: Pick<Target, 'rows' | 'how'>, on: readonly number[], by: number, f: number, over = false): TrkSlide['was'] => (on.every(r => frameAt(how, r) === frameAt(how, r + by) && (over || on.includes(r + by) || !rows[r + by]?.cmd)) ? { f, cmds: on.map(row => ({ row: row + by, cmd: rows[row].cmd, arg: rows[row].arg })) } : undefined);
/** The rows without some of their commands: the slides that are left go to where they went. */
function without(h: RollHere, t: Pick<Target, 'rows' | 'how'>, off: readonly number[]): TrkRolled & { gone: number } {
  const done = new Set<number>();
  let r = trkPutEffects(t.rows, off.filter(x => !isSlide(t.rows[x].cmd)).map(row => ({ row, cmd: 0, arg: 0 })), t.how), gone = 0;
  for (const n of h.samples ? [] : own(h)) {
    const rows = n.bends.flatMap(b => (isSlide(b.cmd) && mine(h, n, b) ? rowsOn(h, b).filter(x => off.includes(x) && !done.has(x)) : []));
    if (!rows.length) continue;
    const x = redraw(h, { rows: r.rows, how: t.how }, n, rows);
    r = x; gone += x.gone; rows.forEach(k => done.add(k));
  }
  // (those that nothing is heard of)
  return { ...trkPutEffects(r.rows, off.filter(x => isSlide(t.rows[x].cmd) && !done.has(x)).map(row => ({ row, cmd: 0, arg: 0 })), t.how), gone };
}
const sayNowhere = (n: number): string => (n ? `${n === 1 ? 'A slide after it has' : `${n} slides after it have`} nowhere to go now, and ${n === 1 ? 'is' : 'are'} gone` : '');
const firstSlide = (rows: readonly TrkRow[], { from, to }: Pick<Drawn, 'from' | 'to'>): number => { for (let i = from; i < to; i++) if (isSlide(rows[i]?.cmd ?? 0)) return i; return -1; };
/** the register of a note as the song has it, or of one between two */
const registerOf = (t: Pick<Target, 'song' | 'how'>, note: number): number => (Number.isInteger(note) && t.how.freq ? t.how.freq[note - 1] : trkRegisterAt(note, t.song.clock));
/** the note a register is, with a part of one; and the register so many semitones from another: a note's own, where it comes near one */
const noteIn = ({ song }: Pick<Target, 'song'>, f: number): number => trkNoteAt(inRegister(f), song.clock);
function bySemis(t: Pick<Target, 'song' | 'how'>, f: number, by: number): number {
  const to = clamp(noteIn(t, f) + by, 1, NOTE_MAX), near = Math.round(to);
  return f - inRegister(f) + registerOf(t, Math.abs(to - near) < 0.1 ? near : to);
}
/** The rows a slide can be drawn in, in its round of the pattern: from where the one before it is over to where the next one
 *  begins, or the note ends. */
function between(h: RollHere, n: TrkHeard, k: number): { lo: number; hi: number } {
  const b = k < 0 ? null : n.bends[k], round = b?.round ?? n.round, all = n.bends.filter(x => mine(h, n, x) && x.round === round), at = b ? all.indexOf(b) : all.length, before = all.slice(0, at).filter(x => isSlide(x.cmd)), after = all[at + 1];
  return { lo: Math.max(0, n.round === round ? n.row : 0, ...before.map(x => x.last + 1)), hi: after ? after.row : Math.max(stopAt(h, n, round), b ? b.last + 1 : 0) };
}
/** Where a slide came to, when that is not where it was asked to go: the rows are too few for so far, or it is no nearer than the
 *  slowest slide goes. All of it in notes. */
const sayCame = (came: number, asked: number, start: number): string => (Math.abs(came - asked) > 0.4 ? `It comes to ${sayPitch(came)}: ${Math.abs(asked - start) > Math.abs(came - start) ? 'there is no time for more in so few rows' : 'a slide is no slower than that'}` : '');
const sayFar = (n: TrkHeard, note: number): string => `${sayPitch(note)}  ${sayBy(note - n.note)}`;
/** (what is held is drawn as what it has become: the slide that begins on a row now) */
function become(g: FxGrip, kind: FxGripKind, row: number, round: number): TrkBend | null {
  const h = rollHere(), n = own(h)[g.i], k = n ? n.bends.findIndex(b => mine(h, n, b) && b.round === round && b.row <= row && b.last >= row) : -1;
  if (k < 0) return null;
  if (roll().grip?.k !== k || roll().grip?.kind !== kind) put({ grip: { ...g, kind, k } });
  return n.bends[k];
}

/** A slide taken hold of: by its end it goes higher or lower, and is over sooner or later; by its start it begins sooner or
 *  later; by its line all of it goes along, or higher or lower. */
function holdSlide(h: RollHere, g: FxGrip, from: RollPoint, m0: RollMods, before: Before): void {
  const n = own(h)[g.i], b = g.k < 0 ? null : n.bends[g.k], free = b ? null : room(h, n), t = target(), merge = dragKey(), draw = draws();
  if (!t || (!b && !free)) return;
  const round = b ? b.round : n.round, base = round * sizeOf(h), f0 = b ? endOf(b)[1] : cameTo(n, base + free!.from), at: Drawn = b ? { from: b.row, to: b.last + 1, f: f0 } : { ...free!, f: f0 }, turns = f0 - inRegister(f0), high = noteIn(t, f0), start = b ? noteIn(t, b.way[0][1]) : high, { lo, hi: most } = between(h, n, g.k);
  /** the slide that goes on from its end, which comes along with that */
  const next = b && g.kind === 'end' && meets(h, n, b, n.bends[g.k + 1]) ? n.bends[g.k + 1] : null, hi = next ? next.last : most;
  let now = at, wide = false, tall = false, made: (TrkRolled & { f: number; gone: number }) | null = null, sounds = Math.round(high);
  take(from, t, before.at, (p, m) => {
    const dx = p.x - from.x, dy = p.y - from.y, grid = m.alt ? 1 : rollGrid(), only = g.kind === 'start';
    // (over a note's end the next one can be drawn as well: a slide goes up or down first, a note to the right)
    if (!b && draw && !wide && !tall && dx > 0 && dx * p.px > 2 * Math.abs(dy * p.h)) { rollInstead(p, m); return; }
    // (it goes the way the pointer went first; the other way too once that has gone a whole step)
    if (!wide && !tall) { wide = only || Math.abs(dx * p.px) >= Math.abs(dy * p.h); tall = !wide; }
    if (Math.abs(dx) >= Math.max(1, grid / 2) && Math.abs(dx * p.px) >= 9) wide = true;
    if (!only && Math.abs(dy) >= 1) tall = true;
    const note = clamp(m.alt ? high - dy : Math.round(high) - Math.round(dy), 1, NOTE_MAX), f = tall && (m.alt || Math.round(dy)) ? turns + registerOf(t, note) : f0;
    let { from: a, to: z } = at;
    if (wide && only) a = clamp(snap(a + dx, grid, a), lo, z - 1);
    else if (wide && g.kind === 'line') { const by = clamp(snap(a + dx, grid, a) - a, lo - a, hi - z); a += by; z += by; } else if (wide) { z = clamp(snap(z + dx, grid, z), (b ? a : lo) + 1, hi); a = Math.min(a, z - 1); }
    if (a === now.from && z === now.to && f === now.f) return;
    now = { from: a, to: z, f };
    // (where it was it is as it was, whatever the speeds of its rows)
    const none = !b && f === f0, r = made = none || (a === at.from && z === at.to && f === f0) ? { rows: t.rows, at: [], lost: 0, f: f0, gone: 0 } : slid(h, t, n, g.k, { ...now, late: only, was: b && f === f0 && z - a === at.to - at.from ? along(t, rowsOn(h, b), a - at.from, b.way[0][1]) : undefined }, next), row = none ? -1 : firstSlide(r.rows, now), came = noteIn(t, r.f);
    write(t, r, b ? 'Change a slide' : 'Draw a slide', merge);
    pickFx(row);
    const is = become(g, g.kind === 'new' ? 'end' : g.kind, row, round);
    put({ tip: { x: is ? (only ? is.way[0] : endOf(is))[0] : base + (only ? a : z), note: came, text: only ? sayLength(z - (row < 0 ? a : row), h.song.beat, h.song.bar) : row < 0 && f === f0 ? 'No slide' : sayFar(n, came) } });
    if (Math.round(came) !== sounds) { sounds = Math.round(came); hear(sounds, n.ins); }
  }, (far, off) => {
    // (with Draw a click there is for the next note)
    if (!far && !b && !off) { put({ grip: null }); if (draw) rollBeside(from, m0); else say('Drag it up or down: the note slides there'); }
    if (!far || !made) return;
    tell(roll().fx < 0 && b !== null && 'It goes nowhere now: the slide is gone', sayCame(noteIn(t, made.f), noteIn(t, now.f), start), sayNowhere(made.gone), sayLost(made.lost));
    if (roll().fx < 0 && !b) mark(before.at);
  }, before.fx, true);
}
/** A glide taken hold of where it has come to its note: the note before goes on into this one, and takes so long. */
function holdGlide(h: RollHere, g: FxGrip, from: RollPoint, m0: RollMods, before: Before): void {
  const n = own(h)[g.i], b = g.k < 0 ? null : n.bends[g.k], was = b ? inRegister(b.way[0][1]) : cameFrom(h, g.i), t = target(), merge = dragKey(), { row } = n, draw = draws();
  if (!t || was === null) return;
  const { how } = t, had = t.rows[row].cmd === CMD.glide, way = was - registerOf(t, n.note), base = n.round * sizeOf(h), x0 = b ? endOf(b)[0] : n.at, most = n.to - n.at;
  // (rows after the first that give it another speed: it has one then)
  const off = b ? Array.from({ length: Math.max(0, b.last - row) }, (_, i) => row + 1 + i).filter(r => t.rows[r].cmd === CMD.glide) : [];
  let now = had ? t.rows[row].arg : -1, back = had, begun = had;
  take(from, t, before.at, (p, m) => {
    // (one that is not there yet is drawn to the right; any other way it is a note that is drawn)
    if (!begun && draw && Math.abs((p.y - from.y) * p.h) > (p.x - from.x) * p.px) { rollInstead(p, m); return; }
    begun = true;
    const x = x0 + p.x - from.x, to = m.alt ? x : snap(x, rollGrid(), x0), rows = clamp(to - n.at, 0, most), frames = framesIn(how, row, rows), home = !!b && Math.abs(to - x0) < 1e-6, arg = home ? t.rows[row].arg : frames < 0.5 && !had ? -1 : trkGlideSpeed(way, frames);
    if (arg === now && home === back) return;
    now = arg; back = home;
    write(t, arg < 0 || home ? { rows: t.rows, at: [] } : trkPutEffects(t.rows, [...off.map(r => ({ row: r, cmd: 0, arg: 0 })), { row, cmd: CMD.glide, arg }], how), had ? 'Change a glide' : 'Draw a glide', merge);
    pickFx(arg < 0 ? -1 : row);
    put({ tip: { x: base + row + rows, note: n.note, text: arg < 0 ? 'No glide' : arg ? sayTime(h, frames) : 'at once' } });
  }, (far, off) => {
    if (far) tell(sayKept(h, row), sayUncut(h, row)); else if (!had && !off) { put({ grip: null }); if (draw) rollBeside(from, m0); else say('Drag it to the right: the pitch glides here from the note before'); }
    if (far && roll().fx < 0) mark(before.at);
  }, before.fx, true);
}
/** a note that is glided to goes on with the sound of the one before it, whatever its own row names (`h`: before that) */
function sayKept(h: RollHere, row: number): string {
  const of = (x: RollHere) => rollBlocks(x).find(b => b.row === row)?.ins ?? 0, now = of(rollHere());
  return !h.samples && now !== of(h) && fxAt(row)?.cmd === CMD.glide ? `It goes on with the sound of the note before: ${h.song.instruments[now - 1]?.name || `instrument ${now}`}` : '';
}
/** a cut that the note before it never came to went as that one was tied to this (core's Roll.put) */
function sayUncut(h: RollHere, row: number): string {
  const cuts = (rows: readonly TrkRow[]) => rows.filter(r => r.cmd === CMD.cut).length;
  return !h.samples && h.rows[row]?.cmd !== CMD.cut && fxAt(row)?.cmd === CMD.glide && cuts(h.rows) > cuts(rollHere().rows) ? 'The cut before it is gone: it would have ended this note too' : '';
}
/** a vibrato taken hold of at its first top: up and down how deep it is, sideways how slow */
function holdWave(h: RollHere, g: FxGrip, from: RollPoint, before: Before): void {
  const n = own(h)[g.i], s = n.swings[g.k], t = target(), merge = dragKey();
  if (!t) return;
  const { row } = s, { arg } = t.rows[row], base = s.round * sizeOf(h);
  let now = arg, wide = false, tall = false;
  take(from, t, before.at, p => {
    const dx = (p.x - from.x) * p.px, dy = (p.y - from.y) * p.h;
    if (!wide && !tall) { wide = Math.abs(dx) > Math.abs(dy); tall = !wide; }
    if (Math.abs(dx) >= 18) wide = true;
    if (Math.abs(dy) >= 18) tall = true;
    const to = (clamp((arg >> 4) + (wide ? Math.round(dx / 9) : 0), 1, 15) << 4) | clamp((arg & 15) - (tall ? Math.round(dy / 9) : 0), 1, 15);
    if (to === now) return;
    now = to;
    write(t, trkPutEffects(t.rows, [{ row, cmd: CMD.vibrato, arg: to }], t.how), 'Change a vibrato', merge);
    pickFx(row);
    put({ tip: { x: base + row, note: n.note + 0.5, text: sayArg(CMD.vibrato, to, h.song) } });
  }, undefined, before.fx, true);
}
/** so many frames, in ms */
const sayTime = ({ song }: RollHere, frames: number): string => sayMs(frames * 1000 * trkFrame(song) / trkClock(song));
/** A slide that is set by the keys and in its box, over the steps that follow each other. Each is worked out from the rows as
 *  they were before the first (`h`), by what has been asked for since: the row it is over by, and the register it goes to. So
 *  a step back brings back what there was, also where it could not go as far as was asked. `song`: what the last one made. */
interface SlideRun { no: number; h: RollHere; i: number; k: number; to: number; f: number; song: TrkSong; fx: number }
let slideRun: SlideRun | null = null;
function slideRunOf(h: RollHere, e: FxItem): SlideRun | null {
  if (slideRun?.song === h.song && slideRun.fx === e.row && slideRun.h.scene === h.scene && slideRun.h.ch === h.ch) return slideRun;
  const { i, k } = isSlide(e.cmd) ? heardOf(h, e) : { i: -1, k: -1 }, b = k < 0 ? null : own(h)[i].bends[k];
  return b && { no: ++runs, h, i, k, to: b.last + 1, f: endOf(b)[1], song: h.song, fx: e.row };
}
/** The picked slide made another: `up` steps of a semitone (the first an octave with `big`) as far as it takes for it to go
 *  another way, `longer` by some rows; or as its box says, so many semitones from where it begins, or so many rows long. */
function setSlide(e: FxItem, { up = 0, big = false, longer = 0, by, rows }: { up?: number; big?: boolean; longer?: number; by?: number; rows?: number }): void {
  const now = rollHere(), s = slideRunOf(now, e), t = s ? target() : null;
  if (!s || !t) return;
  const { h, i, k } = s, n = own(h)[i], b = n.bends[k], from = b.row, [, f0] = b.way[0], start = noteIn(t, f0), { hi } = between(h, n, k), was = trkSetRows(t.song, t.pattern, now.rows), keys = up !== 0 || longer !== 0;
  let { to, f } = s, r: (TrkRolled & { f: number; gone: number }) | null = null, why = '';
  /** the rows with it so (null: nothing is another by that, or nothing would be heard of it) */
  const made = (z: number, goal: number) => {
    const x = z === b.last + 1 && goal === endOf(b)[1] ? { rows: h.rows, at: [], lost: 0, f: goal, gone: 0 } : slid(h, { rows: h.rows, how: t.how }, n, k, { from, to: z, f: goal });
    return firstSlide(x.rows, { from, to: z }) < 0 || trkSetRows(t.song, t.pattern, x.rows) === was ? null : x;
  }, came = (): string => { const x = fxSlide(now, e); return x ? `It comes to ${sayPitch(x.to)}: ` : ''; };
  if (up) {
    const at = noteIn(t, s.f);
    let note = up > 0 ? Math.floor(at + 0.1) : Math.ceil(at - 0.1);
    for (let j = 0; j < 36 && !r; j++) {
      note = big && !j ? clamp(note + 12 * up, 1, NOTE_MAX) : note + up;
      // (not to where it begins, for that is no slide: past that it goes the other way)
      if (Math.abs(note - start) < 0.3) note += up;
      if (note < 1 || note > NOTE_MAX) break;
      f = s.f - inRegister(s.f) + registerOf(t, note); r = made(to, f);
    }
    if (!r) why = `${came()}${note < 1 || note > NOTE_MAX ? `there is no ${up > 0 ? 'higher' : 'lower'} note` : 'there is no time for more in so few rows'}`;
  } else if (longer) {
    for (let z = to; !r;) { const next = clamp(z + longer, from + 1, hi); if (next === z) break; z = next; r = made(z, f); if (r) to = z; }
    if (!r) why = longer < 0 ? 'No slide is shorter than a row' : s.to >= hi ? 'No room for it to be longer' : `${came()}a slide that is longer goes further`;
  } else {
    if (by !== undefined) f = bySemis(t, f0, by);
    if (rows !== undefined) to = clamp(from + rows, from + 1, hi);
    r = made(to, f);
    if (!r && by !== undefined && fxSlide(now, e) && Math.abs(fxSlide(now, e)!.to - noteIn(t, f)) > 0.4) why = `${came()}${Math.abs(by) > Math.abs(fxSlide(now, e)!.by) ? 'a longer slide goes further' : 'a slide is no slower than that'}`;
  }
  put({ said: null });
  if (r) {
    write(t, r, keys && longer ? 'Length of a slide' : keys ? `Change: ${nameOf(e.cmd).toLowerCase()}` : 'Change a slide', keys ? `fx ${s.no} ${longer ? 'longer' : 'up'}` : undefined, keys ? Infinity : undefined);
    if (!keys) editDone();
    pickFx(firstSlide(r.rows, { from, to }));
    slideRun = { ...s, to, f, song: trk().song, fx: roll().fx };
    if (!longer) hear(clamp(Math.round(noteIn(t, r.f)), 1, NOTE_MAX), n.ins);
    // (what was asked for in the box is where it goes when it is made longer)
  } else if (by !== undefined) slideRun = { ...s, f, song: now.song, fx: e.row };
  tell(why, rows !== undefined && from + rows > hi && (hi < stopAt(h, n, b.round) ? 'The next one begins there' : 'The note ends there'), !!r && sayCame(noteIn(t, r.f), noteIn(t, f), start), !!r && sayNowhere(r.gone));
}
/** The picked slide made another, by its box: so many semitones from where it begins, or so many rows long. */
export function slideSet(to: { by?: number; rows?: number }): void { const e = fxAt(roll().fx); if (e && !roll().held) setSlide(e, to); }
/** The picked glide made to take so many rows (0: it is there at once). */
export function glideSet(rows: number): void {
  const h = rollHere(), e = fxAt(roll().fx, h), was = e?.cmd === CMD.glide ? glideFrom(h, e.row) : null, n = own(h).find(x => x.row === e?.row), t = was === null || !n ? null : target();
  if (!e || !t || !n || was === null) return;
  put({ said: null });
  write(t, trkPutEffects(t.rows, [...rowsWith(t.rows, e).slice(1).map(none), { row: e.row, cmd: CMD.glide, arg: speedOf(t, was, n, rows) }], t.how), 'Change a glide'); editDone();
}
/** the speed a glide has that takes so many rows from a register to a note (0: it is there at once) */
const speedOf = (t: Pick<Target, 'song' | 'how'>, was: number, n: TrkHeard, rows: number): number => (rows ? trkGlideSpeed(was - registerOf(t, n.note), framesIn(t.how, n.row, rows)) : 0);
/** Which of some numbers of semitones a slide goes, and of rows a glide takes, as near as the SID comes to it (-1: none of
 *  them): low notes have few steps, and a glide has a speed that is no fraction. */
export function semisNow(h: RollHere, e: FxItem, of: readonly number[]): number {
  const s = fxSlide(h, e), { i, k } = heardOf(h, e);
  if (!s) return -1;
  // (it ends within half of what its slowest row can do, which is 4 for each frame: so much of a semitone there)
  const how = howIn(h.song, h.scene, h.ch), least = Math.min(...rowsWith(h.rows, e).map(r => frameAt(how, r))), by = Math.abs(s.by), off = 0.13 + 2 * least / (inRegister(endOf(own(h)[i].bends[k])[1]) * 0.0595);
  return nearest(of.filter(v => Math.abs(v - by) < off), by);
}
export function glideNow(h: RollHere, e: FxItem, of: readonly number[]): number {
  const s = fxSlide(h, e), was = glideFrom(h, e.row), n = own(h).find(x => x.row === e.row), t = { song: h.song, how: howIn(h.song, h.scene, h.ch) };
  return !e.arg ? 0 : !s || was === null || !n ? -1 : nearest(of.filter(v => v && (Math.abs(v - s.rows) < 0.13 || speedOf(t, was, n, v) === e.arg)), s.rows);
}
const nearest = (of: readonly number[], to: number): number => of.reduce((a, b) => (a < 0 || Math.abs(b - to) < Math.abs(a - to) ? b : a), -1);
/** an effect's value set, by the sliders at the foot: that of a slide on all of its rows (and of a cut that is a note's end).
 *  It is the number that is set here, and no other row has another by that. */
export function fxArg(row: number, arg: number): void {
  const h = rollHere(), e = fxAt(row, h) ?? ending(row, h), t = e ? target() : null;
  if (!e || !t) return;
  write(t, trkPutEffects(t.rows, rowsWith(t.rows, e).map(r => ({ row: r, cmd: e.cmd, arg })), t.how), `Change: ${nameOf(e.cmd).toLowerCase()}`, `fx arg ${h.pattern} ${e.row}`);
}

/** what was marked, or picked, before a press: Escape goes back to that */
type Before = Pick<RollState, 'at' | 'fx'>;
/** the effect that a knob or a line is of */
const itsEffect = (h: RollHere, g: FxGrip): FxItem | null => { const n = own(h)[g.i]; return fxAt(g.kind === 'wave' ? n.swings[g.k].row : g.k < 0 ? n.row : n.bends[g.k].row, h); };
/** A press on the notes with the left button (0) or the right (2): true, it was on something of an effect. */
export function fxDown(p: RollPoint, button: number, m: RollMods): boolean {
  if (roll().held || !fxShown() || m.ctrl || m.shift || (button !== 0 && button !== 2)) return false;
  // (a slide is taken away by its end or its line; a knob for what is not there yet is not in the way of the note)
  const away = button === 2 || roll().tool === 'erase', h = rollHere(), g = able() || away ? gripAt(h, p, away) : null;
  if (!g) return false;
  letFree(); put({ said: null, grip: g, over: null, lane: null }); pressed = Math.floor(p.x);
  if (away) { const e = itsEffect(h, g); if (e) fxErase(e, g.k >= 0 && g.kind !== 'wave' ? lastOn(h, own(h)[g.i].bends[g.k]) : e.last); put({ grip: null }); return true; }
  // (what is there already is picked by the press)
  const { at, fx } = roll(), e = there(h, g) ? itsEffect(h, g) : null;
  if (e) pickFx(e.row);
  if (g.kind === 'glide' || (g.k >= 0 && g.kind === 'line' && own(h)[g.i].bends[g.k].cmd === CMD.glide)) holdGlide(h, g, p, m, { at, fx }); else if (g.kind === 'wave') holdWave(h, g, p, { at, fx }); else holdSlide(h, g, p, m, { at, fx });
  return true;
}
/** what of the effects is under the pointer (null: it has left the notes); true: there is something */
export function fxOver(p: RollPoint | null, m: RollMods = { shift: false, ctrl: false, alt: false }): boolean {
  if (roll().held) return false;
  const h = rollHere(), note = p && able() && !h.samples ? hitNote(own(h), p.x * p.px, Math.floor(p.y), p.px, onLine(false)) : null, had = roll().by, by = !p || !able() ? -1 : note ? note.i : byNote(h, had, p) ? had : -1;
  if (by !== had) put({ by });
  const away = roll().tool === 'erase', g = p && !m.ctrl && !m.shift && (able() || (away && fxShown())) ? gripAt(h, p, away) : null, was = roll().grip;
  if (g?.kind !== was?.kind || g?.i !== was?.i || g?.k !== was?.k) put({ grip: g });
  if (roll().lane || roll().moves) put({ lane: null, moves: null });
  return !!g;
}
/** a double click on a slide opens its box */
export function fxDouble(p: RollPoint, at: PopAt): boolean {
  const h = rollHere(), g = able() ? gripAt(h, p) : null, e = g && there(h, g) ? itsEffect(h, g) : null;
  if (e) { pickFx(e.row); put({ box: at }); }
  return !!g;
}

// ---- the lane -------------------------------------------------------------------------------------------------------
/** a place in the lane: the row of the pattern, the scene's row that is here, and what is there (`item`: the pattern's row
 *  it begins on, -1: the row is free) */
export interface FxPlace { row: number; x: number; item: number }
/** px: how wide a sign is, and one there is little room for; and the least that a sign has room in */
export const SIGN = 16, SIGN_SMALL = 12, SIGN_LEAST = 11;
/** how wide an effect's sign is drawn, by the px there are to the next one (0: a stroke) */
export const signIn = (free: number): number => (free >= SIGN + 1 ? SIGN : free >= SIGN_LEAST ? SIGN_SMALL : 0);
/** (a sign is wider than its row where the rows are narrow: it is the sign that is pointed at) */
export function laneAt(h: RollHere, p: Pick<RollPoint, 'x' | 'px'>): FxPlace {
  const x = clamp(Math.floor(p.x), 0, h.long - 1), size = sizeOf(h), row = x % size, all = laneItems(h, roll().fx);
  let i = -1;
  all.forEach((e, k) => { if (e.row <= row) i = k; });
  const e = all[i], on = e && (e.last >= row || (clamp(p.x, 0, h.long) - (x - row) - e.row) * p.px < signIn(((all[i + 1]?.row ?? size) - e.row) * p.px));
  return { row, x, item: on ? e.row : -1 };
}
/** the box, or the list of effects, opened from where a row is on screen (the page says where): in the round of the pattern
 *  that is nearest to where something was pressed last, a row of the scene */
let place: (row: number, near: number) => PopAt | null = () => null, freeAt: FxPlace | null = null, pressed = 0;
export const fxPage = (f: typeof place): void => { place = f; };
export function openFx(row: number): void { const at = place(row, pressed); if (at && fxAt(row)) { pickFx(row); put({ box: at }); } }
/** The list of effects for a row, and what is chosen in it is put there and picked, whatever notes are marked. */
export function newFx(row: number, at = place(row, pressed)): void { if (at) { letFree(); put({ box: null }); useTrkEdit.setState({ commands: { ...at, place: { pattern: rollHere().pattern, row, pick: true } } }); } }

/** The effect's commands so many rows on. A slide goes as many semitones from the pitch there is where it comes, and the other
 *  slides go to where they went. `over`: the commands it takes the place of. */
function moved(h: RollHere, t: Pick<Target, 'song' | 'rows' | 'how'>, e: FxItem, by: number, round = 0): TrkRolled & { over: number[]; gone: number } {
  const { rows, how } = t, all = h.samples ? [] : own(h), off = rowsWith(rows, e);
  // (what a glide has on the rows after its note goes no further than to the next one)
  const far = off.findIndex((r, j) => !rows[r + by] || (e.cmd === CMD.glide && j > 0 && isNote(rows[r + by]))), on = off.slice(0, far < 0 ? off.length : far).map(r => r + by);
  const over = by ? on.filter(r => !off.includes(r) && listed(r, h)).map(r => rows[r].cmd) : [];
  const cmds = (at: readonly number[]) => at.map(r => ({ row: r, cmd: rows[r - by].cmd, arg: rows[r - by].arg }));
  if (!by || !off.length) return { rows, at: [], lost: 0, over, gone: 0 };
  let r: TrkRolled = trkPutEffects(rows, [...off, ...on.filter(r => !isSlide(rows[r].cmd))].map(none), how), gone = 0, set: readonly number[] = [];
  /** a note's slides, with what goes and what is put; false: that comes to nothing there, and is not done */
  const lay = (n: TrkHeard, off: readonly number[], put: Put | null = null, round?: number, aim = false): boolean => {
    const x = redraw(h, { rows: r.rows, how, set }, n, off, put, round, null, aim);
    if (put && firstSlide(x.rows, put) < 0) return false;
    r = x; gone += x.gone;
    return true;
  };
  if (!isSlide(e.cmd)) {
    r = trkPutEffects(r.rows, cmds(on), how);
    // (a slide that gives up a row for it comes to where it went all the same)
    const n = all.find(x => x.bends.some(y => isSlide(y.cmd) && mine(h, x, y) && rowsOn(h, y).some(z => on.includes(z))));
    if (n) lay(n, on, null, 0, true);
    return { ...r, over, gone };
  }
  const { i, k } = heardOf(h, e, round), a = all[k < 0 ? -1 : i], b = a?.bends[k], parts: { n: TrkHeard | undefined; round: number; at: number[] }[] = [];
  // (it can come to lie over the beginning of a note, or before the first. The note it is on is one in all its rounds)
  for (const row of on) {
    const x = soundsOn(h, row, b?.round ?? round, true), y = all[x.i], it = a && y && a.row >= 0 && y.row === a.row ? a : y, no = it === y ? x.round : x.round - y.round + a.round, p = parts[parts.length - 1];
    if (p && p.n === it && p.round === no) p.at.push(row); else parts.push({ n: it, round: no, at: [row] });
  }
  if (a && !parts.some(p => p.n === a)) lay(a, off);
  for (const { n, round, at } of parts) {
    if (!n) { r = trkPutEffects(r.rows, cmds(at), how); set = [...set, ...at]; continue; }
    const s = { from: at[0], to: at[at.length - 1] + 1, f: 0 }, rest = n === a ? [...off, ...at] : at;
    if (a && b && parts.length === 1) {
      const base = b.round * sizeOf(h), f0 = cameTo(a, base + e.row), f1 = cameTo(a, base + e.last + 1), semis = noteIn(t, f1) - noteIn(t, f0);
      // (one that goes round the register goes as it is, wherever that is, and so does one so small that it is none there)
      if (Math.floor(f0 / 0x10000) === Math.floor(f1 / 0x10000) && lay(n, rest, { ...s, f: f => bySemis(t, f, semis), was: along(t, off, by, f0, true) }, round)) continue;
    }
    lay(n, rest, { ...s, was: { f: null, cmds: cmds(at) } }, round); set = [...set, ...at];
  }
  return { ...r, over, gone };
}
/** what an effect was put in place of */
const sayTook = (over: readonly number[]): string => (over.length ? `It took the place of: ${[...new Set(over)].map(nameOf).join(', ')}` : '');
/** How far an effect can go to be as near as can be to so many rows from where it is: one that is for a note's beginning goes
 *  from one of those to another. */
function wayTo(rows: readonly TrkRow[], e: FxItem, by: number, h: RollHere): number {
  const all = needsNote(e.cmd) && isNote(rows[e.row]) ? notesOf(rows, h).map(r => r - e.row) : null;
  return all ? all.reduce((a, b) => (Math.abs(b - by) < Math.abs(a - by) ? b : a), 0) : clamp(by, -e.row, Math.max(0, Math.min(rows.length, h.long) - 1 - e.last));
}
/** the rows that notes begin on, of those that the scene plays */
const notesOf = (rows: readonly TrkRow[], { long }: RollHere): number[] => rows.flatMap((r, i) => (isNote(r) && i < long ? [i] : []));
/** An effect's value so many steps up or down: a slide's end so many semitones, all the others as their value goes. */
function turned(t: Target, h: RollHere, e: FxItem, by: number, big = false, round = 0): TrkRolled & { gone?: number } {
  const { i, k } = heardOf(h, e, round), n = own(h)[i];
  if (isSlide(e.cmd) && k >= 0) {
    const b = n.bends[k], f = endOf(b)[1], to = clamp(Math.round(noteIn(t, f)) + by, 1, NOTE_MAX);
    return slid(h, t, n, k, { from: b.row, to: b.last + 1, f: f - inRegister(f) + registerOf(t, to) });
  }
  const way = e.cmd === CMD.down ? -by : by;
  return trkPutEffects(t.rows, rowsWith(t.rows, e).map(row => ({ row, cmd: e.cmd, arg: fxStep(e.cmd, t.rows[row].arg, way, big) })), t.how);
}
/** (a slide that was turned over can go the other way now, and a row of it can be gone: where it begins) */
const still = (rows: readonly TrkRow[], e: FxItem): number => (isSlide(e.cmd) ? firstSlide(rows, { from: e.row, to: e.last + 1 }) : rows[e.row]?.cmd ? e.row : -1);

/** An effect of the lane taken hold of: drawn along it comes to another row, up or down it has more or less of its value; a
 *  click opens its box. */
function holdItem(h: RollHere, at: FxPlace, from: RollPoint, shut: boolean): void {
  const e = fxAt(at.item, h)!, t = target(), merge = dragKey(), { size, name } = { size: sizeOf(h), name: nameOf(e.cmd) }, { at: marked, fx } = roll(), round = Math.floor(at.x / size);
  if (!t) return;
  let way = '', now = 0, over: readonly number[] = [], gone = 0;
  pickFx(e.row);
  take(from, t, marked, (p, m) => {
    const dx = p.x - from.x, dy = (p.y - from.y) * p.h, grid = m.alt ? 1 : rollGrid();
    if (!way) way = Math.abs(dx * p.px) >= Math.abs(dy) ? 'along' : 'up';
    const to = way === 'along' ? wayTo(t.rows, e, snap(e.row + dx, needsNote(e.cmd) ? 1 : grid, e.row) - e.row, h) : Math.round(-dy / (isSlide(e.cmd) ? 8 : fxReach(e.cmd)));
    if (to === now) return;
    now = to;
    const on = way === 'along' ? moved(h, t, e, to, round) : null, r: TrkRolled & { gone?: number } = on ?? (to ? turned(t, h, e, to, false, round) : { rows: t.rows, at: [], lost: 0 });
    over = on?.over ?? []; gone = r.gone ?? 0;
    write(t, r, on ? 'Move an effect' : `Change: ${name.toLowerCase()}`, merge);
    pickFx(way === 'along' ? (isSlide(e.cmd) ? firstSlide(r.rows, { from: e.row + to, to: e.last + to + 1 }) : e.row + to) : still(r.rows, e));
  }, (far, off) => { if (!far) { if (!shut && !off) openFx(e.row); } else if (roll().fx < 0) say('It goes nowhere now: the slide is gone'); else tell(sayTook(over), sayKept(h, e.row + now), sayUncut(h, e.row + now), sayNowhere(gone), sayEnd(), sayOpen(h)); }, fx, true);
}
/** effects taken away, those the pointer goes over too */
function holdWipe(h: RollHere, at: FxPlace, from: RollPoint, menu: boolean): void {
  const t = h.pattern < 0 ? null : target(), merge = dragKey(), gone = new Map<number, FxItem>(), { at: marked, fx } = roll(), all = laneItems(h, fx);
  pickFx(-1);
  let nowhere = 0;
  const wipe = (row: number) => {
    const e = row < 0 ? undefined : all.find(x => x.row <= row && x.last >= row);
    if (!t || !e || gone.has(e.row)) return;
    if (!listed(e.row, h)) { say(ENDS); return; }
    gone.set(e.row, e);
    const r = without(h, t, [...gone.values()].flatMap(x => rowsWith(t.rows, x)));
    nowhere = r.gone;
    write(t, r, 'Take away effects', merge);
  };
  let x = from.x;
  take(from, t, marked, p => {
    const n = Math.max(1, Math.ceil(Math.abs(p.x - x) * p.px / 3));
    for (let i = 1; i <= n; i++) wipe(laneAt(h, { x: x + (p.x - x) * i / n, px: p.px }).item);
    x = p.x; freeAt = null;
  }, () => tell(sayNowhere(nowhere)), fx, true);
  freeAt = menu && at.item < 0 ? at : null;
  wipe(at.item);
}
/** the rows an effect has its command on (`last`: also those of its slide on the other side of another one); and one with none */
const rowsWith = (rows: readonly TrkRow[], e: FxItem, last = e.last): number[] => Array.from({ length: last - e.row + 1 }, (_, i) => e.row + i).filter(r => rows[r]?.cmd === e.cmd);
const none = (row: number): { row: number; cmd: number; arg: number } => ({ row, cmd: 0, arg: 0 });
/** said of a cut that is a note's end, and no effect that can be taken away */
const ENDS = 'This cut is where the note ends, as the pattern does: drag the note’s end for another length';
/** An effect taken away. The slides after one go to where they went. */
export function fxErase(e: FxItem, last = e.last): void {
  const h = rollHere(), t = target();
  if (!t) return;
  put({ said: null });
  if (!listed(e.row, h)) { say(ENDS); return; }
  const r = without(h, t, rowsWith(t.rows, e, last));
  write(t, r, `Take away: ${nameOf(e.cmd).toLowerCase()}`); editDone();
  pickFx(-1);
  tell(sayNowhere(r.gone));
}
/** A press in the lane. `away`: it has put a box away, which is not opened again by it. */
export function laneDown(p: RollPoint, button: number, away = false): void {
  const { held, tool } = roll();
  if (held || (button !== 0 && button !== 2)) return;
  letFree(); put({ said: null, grip: null, over: null });
  const h = rollHere(), at = laneAt(h, p);
  freeAt = null; pressed = at.x;
  if (button === 2 || tool === 'erase') holdWipe(h, at, p, button === 2); else if (at.item >= 0) holdItem(h, at, p, away && at.item === fxAt(roll().fx, h)?.row);
  else { const { at: marked, fx } = roll(); pickFx(-1); take(p, null, marked, () => undefined, (far, off) => { if (!far && !off) newFx(at.row); }, fx); }
}
/** A double click in the lane: its second press has put away what the first one opened, and that is to be there. */
export function laneDouble(p: RollPoint): void {
  const { held, tool, box } = roll();
  if (held || tool === 'erase' || box || useTrkEdit.getState().commands) return;
  const { item, row } = laneAt(rollHere(), p);
  if (item >= 0) openFx(item); else newFx(row);
}
export function laneOver(p: RollPoint | null): void {
  if (roll().held) return;
  const now = p && laneAt(rollHere(), p), was = roll().lane;
  if (now?.x !== was?.x || now?.item !== was?.item) put({ lane: now, grip: null, over: null, moves: null });
}
/** whether the right button was pressed where the lane is free, and let go there: the menu is for that row */
export const laneMenu = (): FxPlace | null => { const at = freeAt; if (at && roll().held) rollUp(); freeAt = null; return at; };

/** What is chosen in the list for a row (0: nothing). A slide goes over a beat, or as long as the one it takes the place of;
 *  a glide takes two rows. The effect is picked then, and its box opens; but (`pick` false) a note that is marked stays so,
 *  where it was chosen for that. */
export function fxChoose(row: number, cmd: number, pick = roll().at.length === 0): void {
  const t = target(), h = rollHere(), e = fxAt(row, h);
  if (!t || (e && e.cmd === cmd)) { if (e && pick) openFx(e.row); return; }
  if (!cmd && !listed(row, h)) { if (h.rows[row]?.cmd === CMD.cut) say(ENDS); return; }
  const start = e ? e.row : row, off = e ? rowsWith(t.rows, e) : [], { i, round } = soundsOn(h, start, 0, isSlide(cmd)), n = own(h)[i];
  let r: (TrkRolled & { gone?: number }) | null = null;
  if (isSlide(cmd) && n) {
    const by = cmd === CMD.up ? 2 : -2, next = Math.min(...n.bends.filter(b => mine(h, n, b) && b.round === round && isSlide(b.cmd) && b.row > (e?.last ?? start)).map(b => b.row)), to = Math.min(next, Math.max(start + 1, Math.min(stopAt(h, n, round), start + (e && isSlide(e.cmd) ? e.last - e.row + 1 : h.song.beat))));
    const x = redraw(h, t, n, off, { from: start, to, f: f => f - inRegister(f) + registerOf(t, clamp(Math.round(noteIn(t, f)) + by, 1, NOTE_MAX)) }, round);
    if (firstSlide(x.rows, { from: start, to }) >= 0) r = x;
  } else if (cmd === CMD.glide && n && n.row === start) { const was = cameFrom(h, i); if (was !== null) r = trkPutEffects(t.rows, [...off.map(none), { row: start, cmd, arg: trkGlideSpeed(was - registerOf(t, n.note), framesIn(t.how, start, Math.min(2, (n.to - n.at) / 2))) }], t.how); }
  if (!r) { const x = without(h, t, off); r = cmd ? { ...trkPutEffects(x.rows, [{ row: start, cmd, arg: cmdDefault(cmd, t.song) }], t.how), gone: x.gone } : x; }
  put({ said: null, box: null, lane: null });
  write(t, r, cmd ? `Put: ${nameOf(cmd).toLowerCase()}` : 'Take away an effect'); editDone();
  if (pick) pickFx(!cmd ? -1 : isSlide(cmd) ? firstSlide(r.rows, { from: start, to: r.rows.length }) : start);
  tell(!!cmd && sayEnd(start), sayKept(h, start), sayUncut(h, start), sayNowhere(r.gone ?? 0), sayOpen(h));
  // (the lane shows it first)
  const { fx } = roll();
  if (pick && fx >= 0) requestAnimationFrame(() => { if (roll().fx === fx) openFx(fx); });
}
const nameOf = (cmd: number): string => cmdOf(cmd)?.name ?? '';

// ---- the picked one, by the keys and the buttons --------------------------------------------------------------------
/** Steps of a key that follow each other: each is worked out from the rows as they were before the first, so that what an
 *  effect goes over comes back as it goes on, and all of them are one step to undo. */
interface Steps { no: number; kind: string; h: RollHere; rows: readonly TrkRow[]; e: FxItem; sum: number; last: readonly TrkRow[]; fx: number }
// (those of a slide that change where it goes, and how long it takes: SlideRun)
let steps: Steps | null = null, runs = 0;
function stepsOf(kind: string, t: Target, e: FxItem): Steps {
  if (!steps || steps.kind !== kind || steps.last !== t.rows || steps.fx !== roll().fx) steps = { no: ++runs, kind, h: rollHere(), rows: t.rows, e, sum: 0, last: t.rows, fx: e.row };
  return steps;
}
/** The picked effect some rows on (`by`), its value up or down, or a slide longer; a glide takes longer then. */
export function fxNudge({ by = 0, up = 0, longer = 0, big = false }: { by?: number; up?: number; longer?: number; big?: boolean }): void {
  const h = rollHere(), e = fxAt(roll().fx, h), t = e && !roll().held ? target() : null;
  if (!e || !t) return;
  put({ said: null });
  if (by) {
    const s = stepsOf('along', t, e), to = wayTo(s.rows, s.e, s.sum + by, h), all = needsNote(s.e.cmd) && isNote(s.rows[s.e.row]) ? notesOf(s.rows, h).map(i => i - s.e.row).filter(i => (i - s.sum) * by > 0) : null, on = all ? (by > 0 ? all[0] : all[all.length - 1]) ?? s.sum : to;
    if (on === s.sum) { say(by < 0 ? 'It is on the first row already' : 'It is on the last row already'); return; }
    const r = moved(s.h, { ...t, rows: s.rows }, s.e, on), row = isSlide(e.cmd) ? firstSlide(r.rows, { from: s.e.row + on, to: s.e.last + on + 1 }) : s.e.row + on;
    write(t, r, 'Move an effect', `fx ${s.no} along`, Infinity);
    pickFx(row); steps = { ...s, sum: on, last: rowsNow(), fx: roll().fx };
    tell(sayTook(r.over), sayKept(s.h, row), sayUncut(s.h, row), sayNowhere(r.gone), sayEnd(), sayOpen(s.h));
    return;
  }
  if (isSlide(e.cmd) && heardOf(h, e).k >= 0) { setSlide(e, { up, big, longer }); return; }
  if (longer) {
    const x = e.cmd === CMD.glide ? glideFrom(h, e.row) : null, n = own(h).find(k => k.row === e.row);
    if (x === null || !n) { say(e.cmd === CMD.glide ? 'There is no other pitch before it to glide from' : isSlide(e.cmd) ? 'No note sounds here: it has only a speed' : 'Only slides and glides have a length'); return; }
    const grid = Math.abs(longer), had = e.arg ? fxSlide(h, e)?.rows ?? 0 : 0, to = clamp((longer > 0 ? Math.floor(had / grid + 0.13) : Math.ceil(had / grid - 0.13)) * grid + longer, 0, Math.ceil(n.to - n.at));
    if (longer < 0 && !e.arg) say('The pitch is there at once already'); else glideSet(to);
    return;
  }
  const s = stepsOf('up', t, e);
  write(t, turned(t, h, e, up, big), `Change: ${nameOf(e.cmd).toLowerCase()}`, `fx ${s.no} ${s.kind}`, Infinity);
  pickFx(e.row); steps = { ...s, last: rowsNow(), fx: roll().fx };
  tell(sayEnd());
}
const rowsNow = (): readonly TrkRow[] => rollHere().rows;
/** A key pressed in the piano roll: the picked effect's first, then the notes'. */
export function rollKeys(e: RKeyboardEvent): boolean {
  if (!fxKey(e)) return rollKey(e);
  e.preventDefault(); e.stopPropagation();
  return true;
}
function fxKey(e: RKeyboardEvent): boolean {
  const { fx, held } = roll(), it = held || !fxShown() ? null : fxAt(fx);
  if (!it || e.ctrlKey || e.metaKey || e.altKey) return false;
  const up = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0, on = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, grid = rollGrid();
  if (up) fxNudge({ up, big: e.shiftKey }); else if (on) fxNudge(e.shiftKey ? { longer: on * grid } : { by: on * grid });
  else if (e.key === 'Delete' || e.key === 'Backspace') fxErase(it); else if (e.key === 'Enter') openFx(it.row); else if (e.key === 'Escape') { pickFx(-1); put({ said: null }); } else return false;
  return true;
}

// ---- in plain words -------------------------------------------------------------------------------------------------
/** A slide as it is heard, in a round of the pattern if it is there: from a pitch to another, how far that is, and over how many
 *  rows (null: nothing is heard of it). */
export function fxSlide(h: RollHere, e: FxItem, round = 0): { from: number; to: number; by: number; rows: number; frames: number } | null {
  const { i, k } = heardOf(h, e, round);
  if (k < 0) return null;
  const b = own(h)[i].bends[k], at = (f: number) => trkNoteAt(inRegister(f), h.song.clock), from = at(b.way[0][1]), to = at(endOf(b)[1]), rows = endOf(b)[0] - b.way[0][0];
  return { from, to, by: to - from, rows, frames: framesIn(howIn(h.song, h.scene, h.ch), Math.max(0, b.row), rows) };
}
/** an effect's value in words */
export function sayFx(h: RollHere, e: FxItem): string {
  const s = e.cmd <= CMD.glide ? fxSlide(h, e) : null;
  if (!s) return e.cmd === CMD.glide && !e.arg ? 'at once' : sayArg(e.cmd, e.arg, h.song);
  return e.cmd === CMD.glide ? `${sayPitch(s.from)} to ${sayPitch(s.to)} in ${sayTime(h, s.frames)}` : `${sayPitch(s.from)} to ${sayPitch(s.to)}`;
}
/** and beside its sign */
export function fxBeside(h: RollHere, e: FxItem): string { const s = isSlide(e.cmd) ? fxSlide(h, e) : null; return s ? sayBy(s.by) : fxShort(e.cmd, e.arg, h.song, h.ch); }
/** what the mouse does with what of the effects is under it ('': there is nothing) */
export function fxHint({ grip: g, lane, tool }: Pick<RollState, 'grip' | 'lane' | 'tool'>, h: RollHere): string {
  const click = tool === 'draw' ? '. Click: a note here' : '';
  if (lane) {
    const e = fxAt(lane.item, h);
    if (!e) return tool === 'erase' ? 'Drag over effects to take them away' : 'Click: an effect on this row';
    const [up, down] = FX_UP[e.cmd] ?? ['more', 'less'], what = `${nameOf(e.cmd)}: ${sayFx(h, e)}`;
    return tool === 'erase' ? `${what}. Click: take it away` : `${what}. Click: set it. Drag: along, or up and down (${up}, ${down})`;
  }
  if (g && tool === 'erase') return `Click: take the ${g.kind === 'wave' ? 'vibrato' : g.kind === 'glide' || own(h)[g.i]?.bends[g.k]?.cmd === CMD.glide ? 'glide' : 'slide'} away`;
  switch (g?.kind) {
    case 'end': return 'Drag: the slide to another pitch, or over sooner or later. Alt: between the notes';
    case 'start': return 'Drag: the slide begins sooner or later';
    case 'line': return own(h)[g.i]?.bends[g.k]?.cmd === CMD.glide ? 'Drag: the glide takes longer or shorter. Right button: delete' : 'Drag: the slide higher or lower, or along. Right button: delete';
    case 'new': return `Drag up or down: the note slides there${click}`;
    case 'glide': return h.rows[own(h)[g.i]?.row]?.cmd === CMD.glide ? 'Drag: the glide takes longer or shorter. Far left: at once' : `Drag to the right: the pitch glides here from the note before${click}`;
    case 'wave': return 'Drag: up and down how deep the vibrato is, sideways how slow';
    default: return '';
  }
}
/** the commands a row of the pattern can have: some are only for a row that a note begins on, and the samples know a few */
export function fxFor(h: RollHere, row: number): number[] {
  const drums = h.ch === trkVoices(h.song);
  return TRK_COMMANDS.map(c => c.cmd).filter(c => (drums ? c === CMD.volume || c === CMD.cut || c === CMD.speed : !needsNote(c) || isNote(h.rows[row])));
}
