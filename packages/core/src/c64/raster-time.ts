/* =====================================================================
 * Writes put on their cycles (spec 13.5w, 10.12): a program that goes along with the beam, made of the writes there are and
 * the cycles each can be in. The VIC takes the bus from the CPU on a bad line and for the sprites; what is left is told here
 * cycle by cycle, and each write comes where there is the time for it. With a side border open there is one more on every
 * line, always on the same cycle, and one that undoes it.
 *
 * Cycles are counted from 0, as sprite-mat.ts counts them; a time is the raster line × 63 + the cycle.
 * ===================================================================== */
import { ENTRY, LINE, MAT_LATE, MAT_SLIDE, MAT_SPARE, MAT_TIMER } from './sprite-mat';

/** a register, what it is written with (V: a number, or something of the picture's), and what that does */
export interface RasterPoke<V> { reg: number; value: V; note: string }
/** One step of the program: `wait` cycles, then a poke (LDA # and STA; `held`: A has the value already, STA alone), or
 *  40 columns off (STX $d016; DEC where sprite 0 would stop an STX) or on again (STY; `slow`: with an STA that takes a cycle
 *  more, which a bad line can need; A was given the value with a `load`). `ldx` and `lda` give X and A a `value`, `stx` pokes
 *  what X has, and `x38` gives it the 38 columns' value again. `side`: 40 columns off and on again in a routine of its own, with
 *  `nops` of the NOPs that it begins with (Paint's: show-plan.ts). `at`: when it is written. */
export interface RasterStep<V> { op: 'poke' | 'off' | 'dec' | 'on' | 'slow' | 'load' | 'ldx' | 'lda' | 'stx' | 'x38' | 'side'; wait: number; at: number; held?: boolean; poke?: RasterPoke<V>; value?: V; nops?: number }
/** What an interrupt does: it comes on `line`, waits `lead` cycles before it reads the timer, takes `base` from it to
 *  wait for the rest (as the mat's does; `slide`: with so many instructions, where it is not the mat's number of them), and goes
 *  on with the steps, each on its cycle. */
export interface RasterPart<V> { line: number; lead: number; base: number; slide?: number; steps: RasterStep<V>[]; /** the time after the last */ end: number }
/** there is no time for something; `line`: because of the side border, which is to be opened on that one; `after`: the line it was
 *  opened on before, where the 40 columns are still to come back; `left`: pokes that there was no time for */
export class RasterError<T = { from: number; to: number }> extends Error { constructor(message: string, readonly line: number | null = null, readonly after: number | null = null, readonly left: readonly T[] = []) { super(message); } }
/** a poke with its time: not before `from`, not after `to`, best by `due`; never where `busy` */
export interface RasterTask<V> { poke: RasterPoke<V>; from: number; to: number; due: number; busy?: (t: number) => boolean }
/** two pokes right after the side is opened on a line, by that line, with their values in X and A since before that: none of
 *  them before `from`, and both before `to` */
export type RasterFirsts<V> = Map<number, { pokes: RasterPoke<V>[]; from: number; to: number }>;

/** the cycle a side border is opened in, and those 40 columns can come back in: after it on the line, or on the next
 *  before that is looked at again */
const OPEN = 55, BACK: readonly [number, number] = [OPEN + 2, LINE + OPEN - 3];
const every = (n: number, from: number, step: number) => Array.from({ length: n }, (_, i) => from + i * step);

/** The CPU's time on the cycles of a frame. `taken`: those where a read has to wait for the VIC; `same`: two values are one
 *  number, which A has still; `firsts`: pokes on their own place after a side is opened; `x38`: X is given its value again
 *  after those; `near`: sprites can be on where an interrupt comes, and make it more or less late than the seven cycles. */
export function rasterTime<V>(taken: Uint8Array, o: { same: (a: V, b: V) => boolean; firsts?: RasterFirsts<V>; x38?: boolean; near?: boolean }) {
  const firsts: RasterFirsts<V> = o.firsts ?? new Map();
  /** cycles run from t on, r a read and w a write: the one the last is done in */
  const run = (t: number, cycles: string): number => { let at = t; for (const c of cycles) { if (c === 'r') while (taken[t]) t++; at = t++; } return at; };
  // (the cycles that are free, and how many of them there are before each: a wait is so many of them, however long it is)
  const free: number[] = [], before = new Uint32Array(taken.length + 1);
  for (let k = 0; k < taken.length; k++) { if (!taken[k]) free.push(k); before[k + 1] = free.length; }
  const waited = (t: number, n: number): number => { if (!n) return t; const k = before[Math.min(t, taken.length)] + n - 1; return k < free.length ? free[k] + 1 : Infinity; };

  /** the waits that take an interrupt's lateness out, and the time all is steady from */
  function synced(line: number): { lead: number; base: number; slide?: number; t: number } {
    let best: { lead: number; base: number; slide: number; t: number } | null = null;
    for (let lead = 0; lead < 64; lead++) {
      if (lead === 1) continue;
      // (what is left of the instruction it waits for stands still with the VIC too, so the lateness stays what it was)
      const read = every(MAT_LATE + 1, 0, 1).map(late => run(waited(run(waited(line * LINE + 1, late), ENTRY) + 1, lead), 'rrrr')), a = o.near ? Math.min(...read) : read[0], b = o.near ? Math.max(...read) : read[MAT_LATE];
      if (o.near) {
        // (those that come as the sprites are read wait for the same cycle, and one that is writing then is ahead of them)
        const slide = b - a + 2 * MAT_SPARE, ends = read.map(at => waited(at + 1, 6 + 4 * slide + MAT_SPARE + b - at));
        if (slide > 24 || Math.floor(a / LINE) !== Math.floor(b / LINE) || b % LINE > 50 || ends.some(t => t !== ends[0])) continue;
        const t = waited(ends[0], 4);
        if (!best || t < best.t) best = { lead, base: MAT_TIMER - (b % LINE) - MAT_SPARE, slide, t };
        continue;
      }
      if (b - a !== MAT_LATE || b % LINE < a % LINE || b % LINE > 50) continue;
      // (the timer's value less base in X, waited; and X and Y with $d016's two values)
      return { lead, base: MAT_TIMER - (b % LINE) - MAT_SPARE, t: waited(b + 1, 6 + 4 * MAT_SLIDE + MAT_SPARE + 4) };
    }
    if (best) return best;
    throw new RasterError('no time to read the timer');
  }

  /** the tasks put in order, each on the first cycle it can be in, between the writes that open the sides */
  function stepped(list: readonly RasterTask<V>[], lines: readonly number[], t: number): { steps: RasterStep<V>[]; end: number } {
    const steps: RasterStep<V>[] = [], left = [...list].sort((a, b) => a.due - b.due || a.from - b.from);
    /** what A has: a value, or 40 columns' for `slow` */
    let held: V | 'on' | null = null, k = 0, on: { from: number; to: number } | null = null;
    const same = (a: V | 'on' | null, b: V) => a !== 'on' && a != null && o.same(a, b);
    /** the write that opens the side on line k, or the wait for it to land on its cycle (null: it is too late for it) */
    const offOf = (i: number) => (firsts.has(lines[i]) || taken[lines[i] * LINE + 54] && !(taken[lines[i] * LINE + 53] && taken[lines[i] * LINE + 52]) ? 'dec' : 'off') as 'dec' | 'off';
    const waitFor = (from: number, i: number): number | null => {
      if (i >= lines.length) return Infinity;
      const aim = lines[i] * LINE + OPEN, cycles = offOf(i) === 'dec' ? 'rrrrww' : 'rrrw';
      for (let w = Math.max(0, before[aim] - before[Math.min(from, aim)] - 8); ; w++) { if (w === 1) continue; const at = run(waited(from, w), cycles); if (at === aim) return w; if (at > aim) return null; }
    };
    /** the write of 40 columns again from `from` on, with the time left to open line i; `slow`: the longer one */
    const onAgain = (from: number, by: { from: number; to: number }, i: number, slow: boolean): number | null => {
      for (let w = 0; ; w++) { if (w === 1) continue; const at = run(waited(from, w), slow ? 'rrrrw' : 'rrrw'); if (at > by.to) return null; if (at >= by.from && waitFor(at + 1, i) != null) return w; }
    };
    const backAt = (i: number) => ({ from: lines[i] * LINE + BACK[0], to: lines[i] * LINE + BACK[1] });
    /** the lines whose 40 columns only the longer write brings back in time for the next: A has to have them before */
    const slow = lines.map((_, i) => i + 1 < lines.length && onAgain(lines[i] * LINE + OPEN + 1, backAt(i), i + 1, false) == null);
    /** from `from` on, with `a` in A, there is the time for all that has to be done for line k */
    const inTime = (from: number, a: typeof held): boolean => {
      if (on) { const s = slow[k - 1], w = s && a !== 'on' ? null : onAgain(from, on, k, s); if (w == null) return false; from = run(waited(from, w), s ? 'rrrrw' : 'rrrw') + 1; }
      return opened(from, a) != null;
    };
    /** the wait there is before line k's side is opened, with what A and X have to be given before that */
    const opened = (from: number, a: typeof held): number | null => waitFor(firsts.has(lines[k]) ? run(from, 'rrrr') + 1 : slow[k] && a !== 'on' ? run(from, 'rr') + 1 : from, k);
    while (left.length || k < lines.length || on) {
      const last = opened(t, 'on');
      if (last == null) throw new RasterError(`no time to open the border on line ${lines[k]}`, lines[k]);
      let found = null as { step: RasterStep<V>; next: number; i: number } | null;
      for (let w = 0; !found && w <= Math.min(last, 40 * LINE); w++) {
        if (w === 1) continue;
        const from = waited(t, w);
        /** the first of the tasks that can be done now (`urgent`: only one that soon cannot) */
        const task = (urgent: boolean) => {
          for (let i = 0; i < left.length; i++) {
            const x = left[i];
            if (x.from > from + 3 * LINE || (urgent && x.to > from + 24)) continue;
            const kept = same(held, x.poke.value), at = run(from, kept ? 'rrrw' : 'rrrrrw');
            if (at < x.from || at > x.to || x.busy?.(at) || !inTime(at + 1, kept ? held : x.poke.value)) continue;
            found = { step: { op: 'poke', wait: w, at, poke: x.poke, ...(kept ? { held: true } : {}) }, next: at + 1, i };
            return;
          }
        };
        task(true);
        if (!found && on) {
          const s = slow[k - 1], at = run(from, s ? 'rrrrw' : 'rrrw');
          if (at >= on.from && at <= on.to && waitFor(at + 1, k) != null) found = { step: { op: s ? 'slow' : 'on', wait: w, at }, next: at + 1, i: -1 };
        }
        if (!found) task(false);
      }
      if (found) {
        steps.push(found.step); t = found.next;
        if (found.i < 0) on = null; else { held = found.step.poke!.value; left.splice(found.i, 1); }
        continue;
      }
      if (slow[k] && held !== 'on') { const at = run(t, 'rr'); steps.push({ op: 'load', wait: 0, at }); t = at + 1; held = 'on'; continue; }
      if (on) throw new RasterError(`no time for 40 columns again before line ${lines[k]}`, lines[k] ?? null, lines[k - 1]);
      if (k >= lines.length) throw new RasterError(`no time for ${left.map(x => x.poke.note || `$${x.poke.reg.toString(16)}`).join(', ')}`, null, null, left);
      const at = lines[k] * LINE + OPEN, two = firsts.get(lines[k]);
      if (two) {
        // (X is free for it: this line is opened with DEC)
        const x = run(t, 'rr'), a = run(x + 1, 'rr');
        steps.push({ op: 'ldx', wait: 0, at: x, value: two.pokes[0].value }, { op: 'lda', wait: 0, at: a, value: two.pokes[1].value });
      }
      steps.push({ op: offOf(k), wait: last, at });
      t = at + 1; on = backAt(k); k++;
      if (two) {
        let w = 0;
        while (w === 1 || run(waited(t, w), 'rrrw') < two.from) w++;
        const x = run(waited(t, w), 'rrrw'), a = run(x + 1, 'rrrw');
        if (a >= two.to) throw new RasterError(`no time for the shared colours after line ${lines[k - 1]}`);
        steps.push({ op: 'stx', wait: w, at: x, poke: two.pokes[0] }, { op: 'poke', held: true, wait: 0, at: a, poke: two.pokes[1] });
        t = a + 1; held = two.pokes[1].value;
        if (o.x38) { const back = run(t, 'rr'); steps.push({ op: 'x38', wait: 0, at: back }); t = back + 1; }
      }
    }
    return { steps, end: t };
  }
  return { run, waited, synced, stepped };
}
