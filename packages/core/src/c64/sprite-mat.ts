/* =====================================================================
 * The time a mat of sprites has between two of its rows (spec 13.5w): when each register is written so that no pixel is
 * drawn with a colour of the other row.
 *
 * A mat's rows lie edge to edge, so the eight sprites get their next pictures and colours between a row's last raster
 * line and the line under it. The pictures are one write ($d018: the pointers of the next row are in another screen).
 * A colour register is written after the beam has passed its sprites on the row's last line and before it reaches them
 * on the next; the beam goes from left to right, so the columns are taken in that order, and the last ones are written
 * on the next line, ahead of the beam. $d025 and $d026 colour every multicolour sprite: they are written between the
 * mat's right edge and its left one on the next line.
 *
 * The VIC stops the CPU while it reads the sprites (from cycle 54 of a line, 3 cycles and 2 for each sprite: eight take
 * 19 of a line's 63), just between the two lines, and the mat is shown without bad lines, which would take 40 more.
 * What is left holds the ten writes in every shape but the narrowest and deepest, when they come in the right order and
 * start on the right cycle: matPlan finds them.
 *
 * Cycles are counted from 0 as VicBeam counts them: a cycle's eight pixels begin at x = 8 × cycle − 104 (a sprite's X),
 * and a colour written in a cycle shows from its first pixel, which a C64 with an 8565 draws light grey: the write is in
 * a cycle that begins before the sprite does.
 * ===================================================================== */
import type { MatShape } from './picture-sprites';

/** cycles of a PAL raster line, and the one the VIC stops the CPU in for the sprites (a write goes on for three more) */
export const LINE = 63, STOP = 54;
/** the cycle, counted on from the line's start, the CPU goes on in with `n` sprites on the line */
export const goOn = (n: number): number => STOP + 3 + 2 * n;
/** whether the CPU stands still in cycle t (counted on over the lines) with n sprites on every line */
const stopped = (t: number, n: number): boolean => { const c = ((t % LINE) + LINE) % LINE; return n > 0 && (c >= STOP ? c < goOn(n) : c + LINE < goOn(n)); };

/** An instruction of `cycles` cycles that starts in cycle t (`store`: its last one is a write): the cycle its last one
 *  is done in. */
export function runs(t: number, cycles: number, store: boolean, n: number): number {
  for (let k = 1; ; k++, t++) {
    // (the CPU stops at its first read; a write goes on in the three cycles before the VIC takes the bus)
    while (stopped(t, n) && !(store && k === cycles && ((t % LINE) + LINE) % LINE < STOP + 3 && ((t % LINE) + LINE) % LINE >= STOP)) t++;
    if (k === cycles) return t;
  }
}

/** the X position of a mat's left edge, as the sprites' registers have it: in the middle of the screen, a pixel to the
 *  right of it (so no sprite starts with a cycle: that gives the writes one more) */
export const matLeft = (s: Pick<MatShape, 'cols' | 'wide'>): number => 24 + (320 - s.cols * 24 * (s.wide ? 2 : 1)) / 2 + 1;
/** the raster line of a mat's first row, in the middle of the screen's 200 */
export const matTop = (s: Pick<MatShape, 'rows' | 'tall'>): number => 51 + Math.floor((200 - s.rows * 21 * (s.tall ? 2 : 1)) / 2);

/** a register written between two rows: `own` and the sprite's number (its colour), 'mc1' ($d025), 'mc2' ($d026) or
 *  'pointers' ($d018) */
export type MatReg = { kind: 'own'; n: number } | { kind: 'mc1' | 'mc2' | 'pointers' };
export interface MatWrite {
  reg: MatReg;
  /** the cycle it is written in, from the start of the row's last raster line */
  at: number;
  /** its value waits in a register (the first in A, then X and Y); else it is loaded just before (LDA #) */
  ready: 'a' | 'x' | 'y' | null;
  /** cycles waited before it */
  wait: number;
}
export interface MatPlan { writes: MatWrite[]; /** the cycle the first of them starts in */ from: number; /** the first cycle after the last */ to: number }

/** The order and the cycles of the writes between two rows of a mat of this shape, `mc`: with $d025 and $d026 among them;
 *  null: there is no time for them all. Where there is, each is some cycles from the first and the last it can be in. */
export function matPlan(s: MatShape, mc: boolean): MatPlan | null {
  const key = [s.cols, s.hires + s.multi, s.wide, mc].join('|');
  let plan = plans.get(key);
  for (let spare = 3; plan === undefined && spare >= 0; spare--) plan = planned(s, mc, spare) ?? (spare ? undefined : null);
  plans.set(key, plan!);
  return plan!;
}
const plans = new Map<string, MatPlan | null>();

function planned(s: MatShape, mc: boolean, spare: number): MatPlan | null {
  const layers = s.hires + s.multi, n = s.cols * layers, w = s.wide ? 48 : 24, x0 = matLeft(s);
  // (what is under the border is not seen: the screen is x 24 to 343)
  const first = (x: number) => Math.ceil((Math.min(344, x) + 104) / 8), last = (x: number) => LINE + Math.ceil((Math.max(24, x) + 104) / 8) - 1;
  const ops: { reg: MatReg; a: number; b: number }[] = [];
  for (let col = 0; col < s.cols; col++) for (let l = 0; l < layers; l++) ops.push({ reg: { kind: 'own', n: l * s.cols + col }, a: first(x0 + (col + 1) * w) + spare, b: last(x0 + col * w) - spare });
  if (mc) for (const kind of ['mc1', 'mc2'] as const) ops.push({ reg: { kind }, a: first(x0 + s.cols * w) + spare, b: last(x0) - spare });
  // (after the row's own pointers were read for its last line, before sprite 0's is read for the next)
  ops.push({ reg: { kind: 'pointers' }, a: 13, b: STOP + 2 });
  /* The soonest each set of the writes can be done, with 0 to 3 of their values waiting in registers. The first is one
   * of those: A, which is then free for the ones loaded on the way. */
  const all = (1 << ops.length) - 1, done = new Float64Array((all + 1) * 4).fill(Infinity), from = new Int32Array((all + 1) * 4).fill(-1), at = new Int32Array((all + 1) * 4), waits = new Int32Array((all + 1) * 4);
  done[0] = goOn(n) - LINE > 0 ? goOn(n) - LINE : 0;
  for (let set = 0; set <= all; set++) for (let used = 0; used < 4; used++) {
    const t = done[set * 4 + used];
    if (t === Infinity) continue;
    for (let i = 0; i < ops.length; i++) if (!((set >> i) & 1)) for (let ready = 1; ready >= 0; ready--) {
      if (ready ? used === 3 : set === 0) continue;
      const go = (wait: number) => { let k = t; if (wait) k = runs(k, wait, false, n) + 1; if (!ready) k = runs(k, 2, false, n) + 1; return runs(k, 4, true, n); };
      let wait = 0, write = go(0);
      // (a wait is NOPs: two cycles or more)
      while (write < ops[i].a) { wait = wait ? wait + 1 : 2; write = go(wait); }
      if (write > ops[i].b) continue;
      const next = (set | (1 << i)) * 4 + used + ready;
      if (write + 1 < done[next]) { done[next] = write + 1; from[next] = (set * 4 + used) * 32 + i * 2 + ready; at[next] = write; waits[next] = wait; }
    }
  }
  let end = -1;
  for (let used = 0; used < 4; used++) if (done[all * 4 + used] < Infinity && (end < 0 || done[all * 4 + used] < done[all * 4 + end])) end = used;
  if (end < 0) return null;
  const writes: MatWrite[] = [];
  let state = all * 4 + end;
  while (state >= 4) { const f = from[state]; writes.unshift({ reg: ops[(f & 31) >> 1].reg, at: at[state], ready: f & 1 ? 'a' : null, wait: waits[state] }); state = f >> 5; }
  let k = 0;
  for (const x of writes) if (x.ready) x.ready = (['a', 'x', 'y'] as const)[k++];
  // (the first starts just in time: what it would have waited comes before it)
  writes[0].wait = 0;
  let start = writes[0].at - 3;
  while (runs(start, 4, true, n) > writes[0].at) start--;
  return { writes, from: start, to: writes[writes.length - 1].at + 1 };
}

/** Whether each row of a mat of this shape can have its own $d025 and $d026: with ten colours to change there is no time
 *  for them where seven or eight sprites lie on one or two columns. (One over the whole screen: border-plan.ts has the time.) */
export const matRowColours = (s: MatShape): boolean => s.multi > 0 && (!!s.whole || matPlan(s, true) != null);

/* ---- the interrupt that does it ---- */

/* It comes some lines before the row's last, up to eight cycles late (the instruction it waits for), and later still
 * where the VIC holds the CPU. CIA 2's timer B, 63 cycles round and started on a known cycle of a raster line, tells the
 * cycle: MAT_TIMER less the cycle of the line it is read in, up to cycle 55. What it reads more than in the latest case
 * is waited, a cycle for each: LDA abs,X takes one more when X carries it into the next page. */

/** what the timer reads in cycle 0 of a line */
export const MAT_TIMER = 56;
/** how late the interrupt can come (0 to 7 cycles), a cycle to spare at each end, and the LDAs that wait them out */
export const MAT_LATE = 7, MAT_SPARE = 1, MAT_SLIDE = MAT_LATE + 2 * MAT_SPARE;
/** the cycles of an interrupt up to the handler at $0314, r a read and w a write: the CPU's own seven, the KERNAL's PHA,
 *  TXA, PHA, TYA, PHA, TSX, LDA $0104,X, AND #$10, BEQ, JMP ($0314) */
export const ENTRY = 'rrwwwrr' + 'rrwrrrrwrrrrw' + 'rrrrrrrrrrrrrrrr';

export interface MatTiming {
  plan: MatPlan;
  /** the raster lines before the row's last that the interrupt is on */
  before: number;
  /** cycles waited before the timer is read, and before the first values are loaded */
  lead: number; rest: number;
  /** what is taken from the timer's value: the rest is waited */
  base: number;
}
/** The waits that bring the interrupt before a row's end to its first write on the cycle matPlan has it in, with the
 *  fewest raster lines. */
export function matTiming(s: MatShape, mc: boolean): MatTiming | null {
  const plan = matPlan(s, mc), n = s.cols * (s.hires + s.multi);
  if (!plan) return null;
  const on = (t: number, cycles: number) => (cycles ? runs(t, cycles, false, n) + 1 : t), ready = plan.writes.filter(w => w.ready).length;
  for (let before = 1; before < 8; before++) for (let lead = 0; lead < 64; lead++) {
    if (lead === 1) continue;
    /** the cycle the timer is read in when the interrupt comes so many cycles late */
    const read = Array.from({ length: MAT_LATE + 1 }, (_, late) => {
      let t = on(1, late);
      for (const c of ENTRY) t = runs(t, 1, c === 'w', n) + 1;
      return runs(on(t, lead), 4, false, n);
    });
    const first = read[0], last = read[MAT_LATE];
    // (all in one stretch of a line, or what the timer says is not what is to be waited)
    if (last - first !== MAT_LATE || last % LINE < first % LINE) continue;
    // the timer's value less base in X, waited; the sprites' Y written; the values loaded
    let t = on(last + 1, 6 + 4 * MAT_SLIDE + MAT_SPARE);
    t = on(t, 4);
    for (let i = 0; i < n; i++) t = runs(t, 4, true, n) + 1;
    for (let rest = 0; rest < 64; rest++) {
      if (rest === 1) continue;
      const at = runs(on(t, rest + 2 * ready), 4, true, n) - before * LINE;
      if (at > plan.writes[0].at) break;
      if (at === plan.writes[0].at) return { plan, before, lead, rest, base: MAT_TIMER - (last % LINE) - MAT_SPARE };
    }
  }
  return null;
}
