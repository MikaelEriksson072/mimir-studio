/* What the wheels and the knobs do while a SidTracker song plays, made into movements of its patterns (spec 10.10). The
 * engine tells of it a frame at a time (TrkEngine.turning); here the frames become lines (moves.ts), to be written where
 * they were heard: what the song plays there the next time is what the hand did.
 *
 * It begins as a control is moved: one that was turned before that, and is left alone, writes nothing. From there it is
 * written over what was there, and goes on as long as the hand has the control, through the patterns that come. A wheel that
 * goes back by itself says when the hand is gone. A knob does not: it is written on where it was left, for that is what is
 * heard. As the song then comes to a place where this has been written already, or to another pattern that has a movement of
 * its own, and the knob has been still for a second, the hand is thought to have let go of it, and the song has it: what was
 * done in the round before is heard, and is not written over by a knob nobody holds.
 *
 * A note played by hand has what is turned, whenever that was done: it is a part of the sound that is played, and is written
 * with the note, for as long as that is heard. The note is written on a row, and seldom begins just there. What bends it
 * from its beginning begins with the row too, or its first frames would be at another pitch than was played.
 *
 * What is written comes in holds: all that a hand does with a control from when it takes it until it lets go of it, and what
 * each note that is played has of them all. A hold is one step to undo, and as it goes on it is given again whole: when it
 * was undone, or something else was written there, nothing more is to come of it (`drop`).
 */
import type { TrkSweep, TrkTurned, TrkTurnedTo, TrkTurning } from './engine';
import { ROW_PARTS, TRK_MOVE_KINDS, trkFitPoints, trkIsFilterMove, type TrkMove, type TrkMoveKind, type TrkMovePoint } from './moves';

/** A movement to be written in a pattern between two places, over what that has there (null: it is taken away). `hold`: the
 *  number of the one it is a part of. */
export interface TrkMoved { ch: number; pattern: number; kind: TrkMoveKind; from: number; to: number; move: TrkMove | null; hold: number }

/** What the hand has of a thing as it was told to the engine, in words, to see whether it has another since ('': nothing). */
export const trkHandHas = (k: TrkMoveKind, t: Readonly<TrkTurned>, sweep: TrkSweep | null): string => (k === 'filter' ? (sweep ? `${sweep.cutoff} ${sweep.resonance} ${sweep.mode} ${sweep.voices}` : '') : t[k] ? String(t[k]) : '');

/** the frames a control is still until the hand is thought to be gone from it */
const LET_GO = 50;
/** what goes on where a control was left is given again after so many frames: a pattern has what was heard, however long that was */
const STILL = 25;
/** a line of so many frames is over, and the next goes on from it: none is long to work out */
const LONG = 256;
/** What stands still for so many frames is meant to be just there: a pitch the most, for a note that is a little out of tune
 *  is heard; a knob that is turned slowly stands still between its steps. */
const HELD: Readonly<Record<TrkMoveKind, number>> = { bend: 8, vibrato: 8, pulse: 20, filter: 20, cutoff: 20, resonance: 20 };
/** How far a line can be from what was turned: as far as the control goes in one step, as its steps are not what is meant,
 *  or a fortieth of all the way it goes, but within these. That is not heard. */
const NEAR: Readonly<Record<TrkMoveKind, readonly [number, number]>> = { bend: [1, 2], vibrato: [1, 2], pulse: [12, 48], filter: [6, 24], cutoff: [6, 24], resonance: [1, 1] };

/** the line through what was turned, and through every value it stood still at */
function lineOf(all: readonly TrkMovePoint[], kind: TrkMoveKind): TrkMovePoint[] {
  let step = Infinity, lo = Infinity, hi = -Infinity;
  const cuts = [0];
  for (let i = 0, from = 0; i < all.length; i++) {
    const { v } = all[i];
    lo = Math.min(lo, v); hi = Math.max(hi, v);
    if (i && v !== all[i - 1].v) { step = Math.min(step, Math.abs(v - all[i - 1].v)); from = i; }
    if (i === all.length - 1 || all[i + 1].v !== v) if (i - from >= HELD[kind]) cuts.push(from, i);
  }
  cuts.push(all.length - 1);
  const [least, most] = NEAR[kind], near = Math.max(least, Math.min(most, Math.max(step === Infinity ? 0 : step, (hi - lo) / 40))), out: TrkMovePoint[] = [];
  for (let k = 1; k < cuts.length; k++) if (cuts[k] > cuts[k - 1]) out.push(...trkFitPoints(kind, all.slice(cuts[k - 1], cuts[k] + 1), near, 1).slice(out.length ? 1 : 0));
  return out;
}

/** what is written as one, and undone as one. `given`: some of it was; `off`: nothing more is written of it */
interface Hold { n: number; given: boolean; off: boolean }
// (no two have the same number, whoever writes them)
let holds = 0;
const newHold = (off = false): Hold => ({ n: ++holds, given: false, off });

/** one stretch of a pattern in which something was turned, a value for each frame */
interface Run {
  /** the number of it, in the order they began */
  n: number; hold: Hold; from: TrkTurning; all: TrkMovePoint[]; to: number;
  /** how many of its frames are to be written, how many have been given to be, and how many there were as it last was turned */
  sure: number; given: number; turned: number;
  /** what comes after the last frame, where the line goes on in another run */
  next?: TrkMovePoint;
}
/** one thing as it is turned on one voice */
interface Lane {
  /** what is written now, what is over and not given yet, and the hold of the last one there was */
  run: Run | null; over: Run[]; hold: Hold | null;
  /** the place that was last told of */
  at: { pattern: number; to: number } | null;
  /** The hold of the hand on the control, and since it began: the parts of patterns that were written, whether it may be gone
   *  (what comes is written only if it is not), and whether it is. And whether it has turned it since the pattern began */
  of: Hold | null; wrote: { pattern: number; from: number; to: number }[]; doubt: boolean; gone: boolean; here: boolean;
}
/** The last note played by hand on a voice: where it is written, and the frames until a moment after that (0: it has begun). */
interface Played { hold: Hold; pattern: number; at: number; left: number }

export class TrkMoveRecorder {
  /** what the hand has of each thing, the frames since it was another, and whether that was before all this (nothing is
   *  known of it before the first frame) */
  private readonly hands = new Map<TrkMoveKind, { has: string; still: number; before: boolean; hold: Hold }>();
  private readonly lanes = new Map<string, Lane>();
  private readonly played = new Map<number, Played>();
  private runs = 0;

  /** `all`: what is turned as it begins is written too, and not only from where it is turned further */
  constructor(private readonly all = false) {}

  /** A note is played by hand on a voice, and is written at this place (parts of a row), so many frames from now. With no
   *  pattern (-1) it is not, and nothing of what it is bent by is either. */
  note(ch: number, pattern: number, at = 0, wait = 0): void { this.played.set(ch, { hold: newHold(pattern < 0), pattern, at, left: wait + 3 }); }

  /** A frame of the song: what was told of it, and what the hand has turned (TrkEngine.inHand). `stays`: the things that
   *  are turned by what stays where it is left. Those of them are given back that the hand has let go of. */
  frame(told: readonly TrkTurning[], hand: Partial<Record<TrkMoveKind, TrkTurnedTo>>, stays: ReadonlySet<TrkMoveKind> = NONE): TrkMoveKind[] {
    const now = new Set<Lane>(), gone = new Map<TrkMoveKind, boolean>();
    for (const k of TRK_MOVE_KINDS) {
      const has = text(hand[k]), h = this.hands.get(k);
      if (!h) { this.hands.set(k, { has, still: 0, before: !!has && !this.all, hold: newHold() }); continue; }
      if (has === h.has) { h.still++; continue; }
      // (taken hold of, or once more after the song had it again on some voice)
      if (!h.has || [...this.lanes].some(([id, l]) => l.gone && kindOf(id) === k)) h.hold = newHold();
      h.has = has; h.still = 0; h.before = false;
    }
    for (const x of told) {
      const h = this.hands.get(x.kind)!, own = x.off === undefined, under = x.off === x.ch, main = own || under ? null : this.lanes.get(`${x.off} ${x.kind}`);
      const id = `${x.ch} ${x.kind}${own ? '' : ` ${x.off}`}`, l = this.lanes.get(id) ?? newLane();
      let hold = h.hold, late = 0;
      if (x.mine || under) {
        // (a note that is not written has nothing here)
        const n = this.played.get(x.ch);
        if (!n) continue;
        if (n.left) late = n.pattern === x.pattern ? x.t - n.at : -1;
        // (played before its row: what is heard till that begins goes with what was there before the note)
        if (n.hold.off || (late >= 0 && late < ROW_PARTS)) hold = n.hold; else if (l.run) { hold = l.run.hold; late = 0; } else continue;
      }
      // (what gives way to the filter in another pattern does so as far as that is written)
      else if (main !== null) { if (!main?.run) continue; hold = main.run.hold; }
      else if (h.before) continue;
      if (hold.off) continue;
      /** it goes with a note, however long the hand has been still */
      const note = own && hold !== h.hold;
      const back = !l.at || l.at.pattern !== x.pattern || x.t < l.at.to, jump = back || x.t !== l.at!.to;
      this.lanes.set(id, l); now.add(l);
      if (l.of !== h.hold) { l.of = h.hold; l.wrote = []; l.doubt = l.gone = false; }
      if (back) l.here = false;
      if (own && !h.still) { l.here = true; l.doubt = false; if (l.run) l.run.sure = l.run.all.length; }
      if (main) l.doubt = main.doubt;
      if (l.run && (jump || l.run.hold !== hold || l.run.all.length >= LONG || l.run.from.mode !== x.mode || l.run.from.voices !== x.voices)) this.close(l, jump ? undefined : x);
      l.at = { pattern: x.pattern, to: x.to };
      // The hand can be gone from it, and has been here before: the pattern begins anew, or comes to where that was written.
      // Or it has not been in this pattern, which has a movement of its own there
      if (own && !note && !l.gone && stays.has(x.kind) && h.still > 0) {
        l.doubt ||= (!l.here && !!x.over) || l.wrote.some(w => w.pattern === x.pattern && (back || (x.t >= w.from && x.t < w.to)));
        if (l.doubt && h.still >= LET_GO) { this.close(l); l.gone = true; }
      }
      const over = l.gone && !note;
      if (own) gone.set(x.kind, (gone.get(x.kind) ?? true) && over);
      if (over) continue;
      if (!l.run) {
        l.run = { n: ++this.runs, hold, from: x, all: [], to: x.t, sure: 0, given: 0, turned: 1 }; l.hold = hold;
        // (played after its row had begun: what bends it begins there)
        if (late > 0) l.run.all.push(point(x, x.t - late));
      }
      const r = l.run, was = r.all[r.all.length - 1];
      if (!was || was.v !== x.v || was.r !== x.r) r.turned = r.all.length + 1;
      r.all.push(point(x, x.t)); r.to = x.to;
      if (note || !l.doubt) r.sure = r.all.length;
    }
    for (const [id, l] of this.lanes) if (!now.has(l)) {
      if (l.run && !this.hands.get(kindOf(id))!.still) l.run.sure = l.run.all.length;
      this.close(l);
    }
    for (const n of this.played.values()) if (n.left) n.left--;
    return [...gone].flatMap(([k, all]) => (all ? [k] : []));
  }

  /** What is to be written in the song now, in this order: what was turned since the last time, and what is over. `over`:
   *  all is, for the song is stopped or nothing is recorded any more. */
  take(over = false): TrkMoved[] {
    const all: Run[] = [];
    for (const l of this.lanes.values()) {
      if (over) this.close(l);
      all.push(...l.over.splice(0).filter(r => r.sure > r.given || r.next));
      if (l.run && l.run.sure > l.run.given && (l.run.turned > l.run.given || l.run.sure - l.run.given >= STILL)) all.push(l.run);
    }
    if (over) { this.lanes.clear(); this.played.clear(); }
    return all.sort((a, b) => a.n - b.n).map(r => { r.hold.given = true; r.given = r.sure; return moved(r, r.sure); });
  }
  /** the things that are turned and written: some of it is given already, or is to be */
  get kinds(): Set<TrkMoveKind> { return new Set([...this.lanes].flatMap(([id, l]) => (id.split(' ').length < 3 && !l.gone && (l.hold?.given || l.run || l.over.length) ? [kindOf(id)] : []))); }

  /** These are not in the song any more, or something else is written where they were: nothing more is given of them. */
  drop(holds: readonly number[]): void {
    const off = (h: Hold): boolean => holds.includes(h.n);
    let note = false;
    for (const l of this.lanes.values()) { l.over = l.over.filter(r => !off(r.hold)); if (l.run && off(l.run.hold)) l.run = null; }
    for (const n of this.played.values()) if (off(n.hold)) n.hold.off = note = true;
    // (a wheel that has bent a note alone, which is gone now, does not go on after it)
    for (const [k, h] of this.hands) if (off(h.hold) || (note && h.has && !h.hold.given && !trkIsFilterMove(k))) h.hold.off = true;
  }
  /** the things the hand has turned that nothing more is written of, as that was dropped */
  get dropped(): TrkMoveKind[] { return [...this.hands].flatMap(([k, h]) => (h.has && h.hold.off ? [k] : [])); }

  /** The patterns have other numbers now (-1: it is not there any more). What goes on is given again from its beginning. */
  renumbered(to: (pattern: number) => number): void {
    const at = <T extends { pattern: number }>(x: T): T[] => { const pattern = x.pattern < 0 ? -1 : to(x.pattern); return pattern < 0 ? [] : [{ ...x, pattern }]; };
    for (const l of this.lanes.values()) {
      const runs = (all: readonly Run[]): Run[] => all.flatMap(r => at(r.from).map(from => ({ ...r, from, given: 0 })));
      l.over = runs(l.over); l.run = runs(l.run ? [l.run] : [])[0] ?? null; l.at = at(l.at ?? { pattern: -1, to: 0 })[0] ?? null; l.wrote = l.wrote.flatMap(at);
    }
    for (const [ch, n] of this.played) { const now = at(n)[0]; if (now) this.played.set(ch, now); else n.hold.off = true; }
  }
  /** a run is over; `next`: the line goes on in the one that comes, from this */
  private close(l: Lane, next?: TrkTurning): void {
    const r = l.run;
    l.run = null;
    if (!r || !r.sure) return;
    if (next && r.sure === r.all.length && r.from.mode === next.mode && r.from.voices === next.voices) r.next = point(next, next.t);
    l.over.push(r); l.wrote.push({ pattern: r.from.pattern, from: r.all[0].t, to: r.sure < r.all.length ? r.all[r.sure].t : r.to });
  }
}
const NONE: ReadonlySet<TrkMoveKind> = new Set();
const kindOf = (lane: string): TrkMoveKind => lane.split(' ')[1] as TrkMoveKind;
const text = (x: TrkTurnedTo | undefined): string => (x ? `${x.v} ${x.r} ${x.mode} ${x.voices}` : '');
const point = (x: TrkTurnedTo, t: number): TrkMovePoint => ({ t, v: x.v, ...(x.r === undefined ? {} : { r: x.r }) });
const newLane = (): Lane => ({ run: null, over: [], hold: null, at: null, of: null, wrote: [], doubt: false, gone: false, here: false });
/** the first `n` frames of a run as what is to be written */
function moved(r: Run, n: number): TrkMoved {
  const { ch, pattern, kind, mode, voices, off } = r.from, all = r.all.slice(0, n), to = n < r.all.length ? r.all[n].t : r.to, it = { ch, pattern, kind, from: all[0].t, to, hold: r.hold.n };
  // (a wheel that is back where it rests: the movement is over as it comes there, and what the pattern had is so till the
  // hand is thought to be gone, for it was not heard)
  let rest = off === undefined ? n : 0;
  while (kind !== 'filter' && rest && !all[rest - 1].v) rest--;
  if (!rest) return { ...it, move: null };
  const end: TrkMovePoint = rest < n ? all[rest] : r.next && n === r.all.length ? r.next : { ...all[n - 1], t: to };
  return { ...it, move: { points: lineOf([...all.slice(0, rest), end], kind), ...(mode === undefined ? {} : { mode }), ...(voices === undefined ? {} : { voices }) } };
}
