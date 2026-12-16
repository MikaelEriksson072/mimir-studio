/* =====================================================================
 * The whole C64 set back in time (AsmC64.past; spec 10.7, Tillbaka i tiden): a click in the timeline under its screen
 * puts the machine back as it was at that time, all of it: the CPU, memory, the VIC and its picture, the CIAs, the
 * 1541 with its own CPU, its RAM, its head and the disk under it (a loader half way through a sector), the datasette
 * and where its tape stood, a cartridge, and the debugger's own logs (the trace, the profile, raster time, the
 * timeline).
 *
 * How: while the run goes on, the state of the whole machine is kept at times (memento.ts: each one costs what changed
 * since the one before), half a second apart at first. Going to a time puts back the last state kept at or before it
 * and runs on from there to the time itself, with what was done to the machine since (the keys and the joystick, a
 * disk or a tape changed, the freeze button, a byte or a register set by hand) done again at the instruction it was
 * done at. The machine is deterministic, so that is the run as it was.
 *
 * What was recorded after the time gone to is kept: the timeline goes on showing it, and a click further on goes
 * there (the run going on from an earlier time plays the same again, the keys with it). It is let go the moment
 * something else is done to the machine than was done then: a key, the joystick, a disk, a byte set. From there the
 * run is a new one.
 *
 * A step back (stepBack) is the same by instructions: the state kept before it put back and the run made again up to
 * the instruction before the one it stood at. So that the next step back is as quick, a state is kept a frame or so
 * before where it lands (one at a time, beside the others), and the steps back after it start from there.
 *
 * The states kept have a budget of memory. When they are over it, every other one is let go and they are kept twice as
 * far apart; when they are eight seconds apart, the oldest go instead, and the run can be set back less far.
 *
 * A snapshot (AsmC64.snapshot, spec 10.7 Snapshots) is a state of the machine the one who took it keeps, outside the
 * budget. Its place in what is recorded is marked here (mark): while the run recorded still goes through that place,
 * the machine is put back as the snapshot has it with what was recorded after it kept, as a time gone to (toMark). A
 * mark the run no longer goes through (something else was done to the machine before it) is let go.
 * ===================================================================== */
import type { AsmC64 } from '../asm-c64';
import { keep, ownBytes, putBack, type Memento } from '../memento';
import type { MediaTimeline } from './media-log';

/** the C64's cycles in a second (PAL) */
const SECOND = 985_248;
/** the time between two states kept, at first and at the most (C64 cycles) */
const EVERY = SECOND / 2, EVERY_MOST = 8 * SECOND;
/** the memory the states kept may take (bytes) */
export const PAST_BUDGET = 128 * 1024 * 1024;
/** a step back keeps a state this many instructions before where it lands, when none is nearer (about a frame) */
const NEAR = 6000;

/** something done to the machine from outside, between two instructions */
export type PastInput =
  | { kind: 'keys'; keys: readonly (readonly [number, number])[] }
  | { kind: 'joy'; port: 1 | 2; bits: number }
  | { kind: 'disk'; image: Uint8Array | null }
  | { kind: 'tape'; tap: Uint8Array | null; at: number }
  | { kind: 'freeze' }
  /** the C64's reset button (AsmC64.reset) */
  | { kind: 'reset' }
  | { kind: 'poke'; a: number; v: number }
  /** a byte of the RAM itself, whatever is banked in over it (a cheat's) */
  | { kind: 'ram'; a: number; v: number }
  /** a byte of the 1541's RAM ($0000-$07ff), written by hand (a debugger's: the drive's code edited where it stands) */
  | { kind: 'drive'; a: number; v: number }
  /** a byte of the I/O itself, whatever is banked in at $d000-$dfff (the screen editor's: colour RAM, the VIC) */
  | { kind: 'io'; a: number; v: number }
  | { kind: 'reg'; reg: 'a' | 'x' | 'y' | 's' | 'p' | 'pc'; value: number }
  /** the debugger's own: what is written so far is known (markWrites), the profile counts again */
  | { kind: 'mark' }
  | { kind: 'profile' };

/** (the debugger's own marks change nothing the program sees: done in a run set back, what was recorded stays) */
const soft = (i: PastInput): boolean => i.kind === 'mark' || i.kind === 'profile';

/** a state kept: the C64's cycle it is of and the instructions run before it, the things done to the machine before it
 *  (how many of the log), and the bytes it has that the one before it has not */
interface Point { at: number; n: number; done: number; state: Memento; own: number }

/** A place in what is recorded that a snapshot was taken at (C64Past.mark): the C64's cycle, the instructions run
 *  before it, and how many of the things done to the machine were done before it. */
export interface PastMark { at: number; n: number; done: number }

export class C64Past {
  private readonly points: Point[] = [];
  /** what was done to the machine, each with the instruction count it was done at (before that instruction ran) */
  private readonly log: { n: number; i: PastInput }[] = [];
  /** set back in time: the C64's cycle what is recorded goes on to, the next of the log to do again, and the timeline
   *  as it was at that end (null: the run has none) */
  private end: number | null = null;
  private next = 0;
  private ahead: MediaTimeline | null = null;
  /** the state kept for steps back: shortly before where the last one landed (null: none) */
  private near: Point | null = null;
  /** the places snapshots were taken at that the run recorded still goes through */
  private readonly marks = new Set<PastMark>();
  private every = EVERY;
  private total = 0;
  /** the memory the states kept may take */
  budget = PAST_BUDGET;

  /** `c`: the machine; `leave`: what it has that is not its own (and this) */
  constructor(private readonly c: AsmC64, private readonly leave: (o: object) => boolean) {}
  /** the first state kept: the machine as it is now (once the machine has this as its past) */
  start(): void { this.point(); }

  /** the machine is set back in time: what was recorded goes on after where it stands */
  get back(): boolean { return this.end != null; }
  /** the C64's cycle the earliest state kept is of: as far back as it can be set */
  get from(): number { return this.points[0].at; }
  /** the C64's cycle what is recorded goes on to (the machine's own, unless it is set back) */
  get upTo(): number { return this.end ?? this.c.m.cycles; }
  /** the timeline as recorded to its end, while the machine is set back (null: it is not, or the run has none) */
  get timeline(): MediaTimeline | null { return this.ahead; }
  /** the states kept, and the bytes they take */
  get kept(): number { return this.points.length; }
  get bytes(): number { return this.total; }

  /** the state of the machine as it is now, kept (none is when one of this very cycle is) */
  private point(): void {
    const at = this.c.m.cycles, ps = this.points;
    let k = ps.length;
    while (k > 0 && ps[k - 1].at > at) k--;
    if (k > 0 && ps[k - 1].at === at && ps[k - 1].done === this.done) return;
    const before = k > 0 ? ps[k - 1].state : null, state = keep(this.c, before, this.leave);
    ps.splice(k, 0, { at, n: this.c.m.icount, done: this.done, state, own: state.bytes });
    this.total += state.bytes;
    if (this.total > this.budget) this.fit();
  }

  /** how many of the log are done as the machine stands */
  private get done(): number { return this.end == null ? this.log.length : this.next; }

  /** over the budget: every other state let go and the time between them doubled, or the oldest let go */
  private fit(): void {
    const ps = this.points;
    while (this.total > this.budget && ps.length > 2) {
      if (this.every < EVERY_MOST) {
        this.every *= 2;
        const stay: Point[] = [ps[0]];
        for (let i = 1; i < ps.length; i++) {
          // (the last one stays, and one that would leave more than the time between them)
          if (i === ps.length - 1 || ps[i + 1].at - stay[stay.length - 1].at > this.every) stay.push(ps[i]);
        }
        this.set(stay);
      } else this.set(ps.slice(1));
    }
  }

  /** the states kept are these (in time order): what each has of its own counted again where the one before it is another */
  private set(stay: Point[]): void {
    const ps = this.points;
    let k = 0;
    for (let i = 0; i < stay.length; i++) {
      while (ps[k] !== stay[i]) k++;
      const was = k > 0 ? ps[k - 1] : null, now = i > 0 ? stay[i - 1] : null;
      if (was !== now) stay[i].own = ownBytes(stay[i].state, now?.state ?? null);
    }
    ps.length = 0; ps.push(...stay);
    this.total = ps.reduce((a, p) => a + p.own, 0);
  }

  /** A frame of the C64 is done (AsmC64, after the instruction that ended it): a state is kept when it is time. */
  frame(): void {
    if (this.end != null) return;
    const last = this.points[this.points.length - 1];
    if (this.c.m.cycles - last.at >= this.every) this.point();
  }

  /** Something was done to the machine just now (AsmC64's own methods say so): it is in the log, and a run set back
   *  is from here on a new one (what was recorded after now is let go). */
  note(i: PastInput): void {
    const n = this.c.m.icount;
    if (this.end != null) {
      if (soft(i)) {
        const nx = this.log[this.next];
        // (the same mark as was made here then: done; or done again already, as the machine got here)
        if (nx && nx.n === n && nx.i.kind === i.kind) { this.next++; return; }
        for (let k = this.next - 1; k >= 0 && this.log[k].n === n; k--) if (this.log[k].i.kind === i.kind) return;
        const now = this.c.m.cycles;
        this.log.splice(this.next, 0, { n, i });
        for (const p of this.points) if (p.at > now || p.done > this.next) p.done++;
        for (const k of this.marks) if (k.at > now || k.done > this.next) k.done++;
        const nr = this.near;
        if (nr && (nr.at > now || nr.done > this.next)) nr.done++;
        this.next++;
        return;
      }
      this.cut();
    }
    this.log.push({ n, i });
  }

  /** what was recorded after where the machine stands is let go: the run goes on as a new one */
  private cut(): void {
    const now = this.c.m.cycles, ps = this.points;
    let k = ps.length;
    while (k > 1 && (ps[k - 1].at > now || ps[k - 1].done > this.next)) k--;
    for (let i = k; i < ps.length; i++) this.total -= ps[i].own;
    ps.length = k;
    if (this.near && (this.near.at > now || this.near.done > this.next)) this.near = null;
    for (const k of this.marks) if (k.at > now || k.done > this.next) this.marks.delete(k);
    this.log.length = this.next;
    this.end = null; this.ahead = null;
    this.c.onNewRun?.();
  }

  /** A machine set back, where it stands between two instructions: what was done to it there then is done again (so
   *  it is the machine as it stood before the next instruction ran, a register set by hand with its value); at the
   *  end of what is recorded the run is the one going on. */
  due(): void {
    const c = this.c, n = c.m.icount, log = this.log;
    while (this.next < log.length && log[this.next].n <= n) { const i = log[this.next++].i; c.redo(i); c.onRedo?.(i); }
    if (this.next >= log.length && c.m.cycles >= this.end!) { this.end = null; this.ahead = null; }
  }

  /**
   * The machine as it was at the C64's cycle `at` (its own count, not since the run started): no earlier than the
   * earliest state kept and no later than what is recorded. The first instruction that ends at or after `at` is the
   * last one run. Returns the cycle it stands at.
   */
  goTo(at: number): number {
    const c = this.c, m = c.m, ps = this.points;
    this.hold();
    const to = Math.max(this.from, Math.min(this.end!, at));
    let k = ps.length - 1;
    while (k > 0 && ps[k].at > to) k--;
    // (on from where it stands when that is nearer than the state kept)
    if (!(m.cycles <= to && m.cycles >= ps[k].at)) { putBack(ps[k].state); this.next = ps[k].done; }
    while (m.cycles < to && c.step()) { /* on to the time itself */ }
    // (kept, when no state is near: the next time gone to around here is there at once)
    if (this.end != null && !ps.some(p => Math.abs(p.at - m.cycles) < this.every / 2)) this.point();
    if (this.end != null) this.due();
    return m.cycles;
  }

  /** The state kept last at or before where the machine stands: what a snapshot taken now shares most with. */
  get latest(): Memento {
    const ps = this.points, now = this.c.m.cycles;
    let k = ps.length - 1;
    while (k > 0 && ps[k].at > now) k--;
    return ps[k].state;
  }

  /** Where the machine stands is marked, for a snapshot taken now (AsmC64.snapshot). */
  mark(): PastMark {
    const k: PastMark = { at: this.c.m.cycles, n: this.c.m.icount, done: this.done };
    this.marks.add(k);
    return k;
  }

  /**
   * The machine put back as a snapshot has it (`state`, taken at the mark `k`), within what is recorded: what was
   * recorded after it stays, as when a time is gone to, and the past before it too. False, with nothing done, when the
   * run recorded no longer goes through the mark (something else was done to the machine before it), or the states
   * kept no longer reach back to it. What was done to the machine by hand at the very instruction of the snapshot,
   * after it was taken, is not the snapshot's: the run is then a new one from there.
   */
  toMark(k: PastMark, state: Memento): boolean {
    if (!this.marks.has(k) || k.at < this.from) return false;
    this.hold();
    putBack(state); this.next = k.done;
    const log = this.log;
    if (this.next < log.length && log[this.next].n <= k.n) this.cut();
    else if (this.next >= log.length && this.c.m.cycles >= this.end!) { this.end = null; this.ahead = null; }
    return true;
  }

  /** where the run has got to is kept, to go on to again: the machine is set back from here on (it may be already) */
  private hold(): void {
    if (this.end != null) return;
    const c = this.c, m = c.m;
    this.point();
    this.end = m.cycles; this.next = this.log.length;
    this.ahead = c.media ? c.media.timeline(m.cycles, true) : null;
  }

  /** the machine can be stepped back: the earliest state kept is before where it stands */
  get canStepBack(): boolean { return this.c.m.icount > this.points[0].n; }
  /** the instructions run before the earliest state kept: as far back as a step goes */
  get first(): number { return this.points[0].n; }
  /** The machine as it was when `n` instructions had run (stepBack by the count): fewer than now, no fewer than
   *  `first`. Returns the steps gone back, 0 for a count it does not go back to. */
  backTo(n: number): number {
    const now = this.c.m.icount;
    return n < now && n >= this.first ? this.stepBack(now - n) : 0;
  }

  /**
   * A part of a search backwards (AsmC64.backStart, a run backwards): the machine put back as the latest state kept of
   * fewer than `n` instructions has it, for the caller to run on from there to `n` again, the same instructions as
   * then, and look at each. What was recorded after it stays, as when a step back is taken. Returns the instructions
   * run before that state (the machine's count now); null: no state kept is before `n`, and the machine stands as it
   * stood.
   */
  partBefore(n: number): number | null {
    const ps = this.points;
    this.hold();
    let k = ps.length - 1;
    while (k >= 0 && ps[k].n >= n) k--;
    if (k < 0) return null;
    putBack(ps[k].state); this.next = ps[k].done;
    return this.c.m.icount;
  }

  /**
   * The machine as it was `steps` instructions ago (AsmC64.step's: an instruction and the interrupt taken after it):
   * before the last one it ran, for one. What was recorded after it stays, as when a time is gone to. Returns the steps
   * gone back: fewer than asked for where the earliest state kept is nearer, 0 when the machine stands at it.
   */
  stepBack(steps = 1): number {
    const c = this.c, m = c.m, ps = this.points, from = m.icount;
    const to = Math.max(ps[0].n, from - Math.max(1, steps));
    if (to >= from) return 0;
    this.hold();
    let k = ps.length - 1;
    while (k > 0 && ps[k].n > to) k--;
    let p = ps[k];
    const nr = this.near;
    if (nr && nr.n <= to && nr.n >= p.n) p = nr;
    putBack(p.state); this.next = p.done;
    if (to - m.icount > NEAR) {
      // (far from it: a state kept shortly before, for the steps back that follow)
      while (m.icount < to - NEAR && c.step()) { /* on */ }
      this.near = { at: m.cycles, n: m.icount, done: this.next, state: keep(c, ps[k].state, this.leave), own: 0 };
    }
    while (m.icount < to && c.step()) { /* on to the instruction itself */ }
    // (what was done to the machine by hand where it lands, done again)
    const back = from - m.icount;
    this.due();
    return back;
  }
}
