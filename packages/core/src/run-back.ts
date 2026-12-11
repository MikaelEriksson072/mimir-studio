/* =====================================================================
 * A run backwards (spec 10.7, Körning baklänges): Continue with the time going the other way. The whole C64 goes back
 * to the last moment before where it stands at which a run forwards would have stopped: at a breakpoint whose
 * condition holds, at a watchpoint (before the instruction that reads or writes it, or after the one that changed
 * it), at a breakpoint in the 1541's code, at a stop on loads; and where there is none, to the earliest state the
 * run's past is kept from.
 *
 * Nothing runs backwards. The past is kept as states of the whole machine at times (C64Past), and the machine is
 * deterministic, so the search goes back a part at a time: the machine is put back as the state kept before the part
 * has it and run on to where the part ends, the same instructions as then, and after each one the breakpoints and the
 * watchpoints are asked as a run forwards asks them (watchAfter, the breakpoint, watchBefore: watchpoints.ts and
 * break-cond.ts, the same functions). The last time one of them holds in the part is where the run backwards stops;
 * a part with none is gone back over, and the part before it is next. The machine is then run from the part's start
 * to that instruction once more, and stands there as a step back leaves it: what was recorded after it stays, and
 * Continue plays it again.
 *
 * The counts a debugger keeps go back with it: the times a breakpoint's condition held and the reads and writes of a
 * watchpoint that the search went back over are taken from them. A stop that holds only every n-th time goes by that
 * count as it was then, so the run backwards stops where the run forwards stopped; where the count is used up (the
 * times before the breakpoint was set, or stepped over by hand), every time stops.
 *
 * A breakpoint in the drive's code is found by what the drive's CPU ran (Drive.ran): the instruction of the C64's in
 * which the drive came to it. The machine is put back before that instruction and run on with the stop set in the
 * drive (AsmC64.setDriveStops, the debugger's own), which holds the drive before its instruction as a run forwards
 * does.
 *
 * It is done in parts of a moment each (step), so that a window goes on drawing and a Pause is taken.
 *
 * What a window draws meanwhile is the film of it (picture): each part is run forwards, so the machine's own picture
 * goes forwards through a part and then jumps back to the part before, and an animation seen that way flies on, is
 * gone and comes back. The frames the VIC drew whole in a part are kept as the part is looked at, and while the part
 * before it is looked at they are shown last first, as far through them as the search is through its part: the
 * picture goes backwards, a part behind the search. A Pause lands at the frame shown, which is where the search was
 * seen to be (everything after it has been looked at).
 * ===================================================================== */
import { FRAME_CYCLES, keptMarks, LINE_CYCLES, type AsmC64, type KeptFrame } from './asm-c64';
import type { RasterBeam, VicSpriteShow, VicWriteMark } from './c64/vicscreen';
import type { VicLineUse } from './c64/vic-lines';
import type { CondContext, ReadyCond } from './break-cond';
import type { ScreenHit } from './screen-watch';
import type { Addr } from './types';
import { newWatchState, watchAfter, watchBefore, watchEachTime, type WatchHit, type WatchSet, type WatchState } from './watchpoints';

/** what stops a run backwards, as the debugger has it (asked for as each part of the search starts) */
export interface BackStops {
  /** the breakpoint on the instruction the machine stands at: the address its times are counted by, and its condition
   *  (null: there is none, or it is switched off) */
  breakAt: () => { at: Addr; cond: ReadyCond | undefined } | null;
  /** the watchpoints (null: none) */
  watch: WatchSet | null;
  /** what a condition reads of the machine as it stands, and the listing's address of the instruction at its PC */
  ctx: () => CondContext;
  by: () => Addr;
  /** the breakpoints in the drive's code, addresses of the drive's own memory (they are the machine's stops there too:
   *  AsmC64.setDriveStops) */
  drive?: readonly number[];
  /** the machine was put back as a state kept has it: what the debugger keeps in the machine is put right (its stops
   *  on loads, as they are now) */
  ready?: () => void;
}

/** a frame the VIC drew whole in a part that was looked at: the instructions run and the C64's cycles since the run
 *  started (AsmC64.cycles) as it was done, its picture (VIC_SCREEN), and what else is shown of it (AsmC64.frameKept:
 *  its raster lines, the writes to the VIC's registers, the sprites, the raster beam) */
export interface BackFrame { n: number; at: number; pixels: Uint8Array; kept: KeptFrame }
/** what the C64's screen shows of the frame of the film shown besides its picture, as a run forwards shows them of the
 *  last frame drawn whole (RunBack.marks) */
export interface FilmMarks { beam: RasterBeam; lines: (VicLineUse | null)[]; writes: VicWriteMark[]; sprites: VicSpriteShow[] }
/** the frames kept of a part at most: a part longer than that has every other one, every fourth … (the longest part
 *  the past keeps is eight seconds, 400 frames: 42 MB of pictures, for as long as the film of it is shown) */
const FRAMES_MOST = 450;

/** what a debugger counts through a run: the times each breakpoint's condition held, and what was seen of each
 *  watchpoint. A run backwards takes from them what it went back over. */
export interface BackCounts { hits: Map<Addr, number>; watch: WatchState }

/** How a run backwards ended, and the instructions it went back (`steps`): at a breakpoint (its address as counted),
 *  at a watchpoint (as a run forwards says it), at a square of the screen that is watched (its stop, as the machine
 *  left it), at a stop on loads (what it was), with the drive at a breakpoint in
 *  its code (`held`: it stands before the instruction there, and AsmC64.driveHit says so); at the earliest state kept, nothing
 *  having stopped it (`start`); paused, as far back as it had looked; or cut short where the machine stood, something
 *  else having been done to it. */
export type BackEnd =
  | { why: 'break'; steps: number; at: Addr }
  | { why: 'watch'; steps: number; hit: WatchHit }
  | { why: 'screen'; steps: number; hit: ScreenHit }
  | { why: 'load'; steps: number; text: string }
  | { why: 'drive'; steps: number; pc: number; held: boolean }
  | { why: 'start' | 'paused' | 'cut'; steps: number };

/** a stop that held in the part looked at: after `n` instructions, every `every`-th time of `key`'s (null: each time) */
interface Found { n: number; every: number; key: string | null; end: { why: 'break'; at: Addr } | { why: 'watch'; hit: WatchHit } | { why: 'screen'; hit: ScreenHit } | { why: 'load'; text: string } | { why: 'drive'; pc: number } | { why: 'paused' } }

/** the instructions run where the machine is put for a stop found: at it; for one in the drive's code, before the
 *  instruction of the C64's in which the drive came to it */
const at = (f: Found): number => (f.end.why === 'drive' ? f.n - 1 : f.n);

const newCounts = (): BackCounts => ({ hits: new Map(), watch: newWatchState() });
/** `a` with `b` added (`sign` 1) or taken from it (-1) */
function add(a: BackCounts, b: BackCounts, sign: 1 | -1): void {
  for (const [at, n] of b.hits) a.hits.set(at, (a.hits.get(at) ?? 0) + sign * n);
  for (const [key, s] of b.watch.seen) {
    let t = a.watch.seen.get(key);
    if (!t) a.watch.seen.set(key, t = { reads: 0, writes: 0, hits: 0 });
    t.reads += sign * s.reads; t.writes += sign * s.writes; t.hits += sign * s.hits;
  }
}

export class RunBack {
  /** the instructions run where the search started, and the count every state after which has been looked at */
  private readonly top: number;
  private upTo: number;
  /** the part being looked at: the count it starts at (null: none is), what was counted in it, the stops that held in
   *  it and the stops it is asked */
  private from: number | null = null;
  private part = newCounts();
  private found: Found[] = [];
  private stops: BackStops | null = null;
  private each: { of: WatchSet | null; set: WatchSet | null; every: Map<string, number> } = { of: null, set: null, every: new Map() };
  /** the times the drive's CPU has started the instruction at each of its breakpoints, as the machine stands */
  private ran: number[] = [];
  /** the stop the search lands at, the machine being run to it from its part's start, and what is counted on the way */
  private land: Found | null = null;
  private before = newCounts();
  /** what was counted in what is gone back over */
  private readonly gone = newCounts();
  private n = 0;
  /** the film: the frames of the part looked at so far (every `stride`-th of them), the frames shown (those of the
   *  part looked at before, or of this one while the machine is run to a stop found in it), the one shown and its
   *  place among them, and how far through them the search is: the machine going from `from` to `to` instructions
   *  run shows the frames from `hi` back to `lo` */
  private shots: BackFrame[] = [];
  private stride = 1;
  private drawn = -1;
  private nth_ = 0;
  private film: BackFrame[] = [];
  private filmEnd = 0;
  private fi = 0;
  private shown: BackFrame | null = null;
  /** the marks of the frame shown, made of what it keeps as it is first shown */
  private marked: { of: BackFrame; lines: (VicLineUse | null)[]; writes: VicWriteMark[]; sprites: VicSpriteShow[] } | null = null;
  private aim: { from: number; to: number; lo: number; hi: number } | null = null;
  private readonly peek = (a: Addr): number => this.m.peek(a);
  /** how it ended (null: it goes on) */
  end: BackEnd | null = null;

  /** `m`: the whole C64, its past kept; `counts`: the debugger's counts of the run, which go back with it */
  constructor(private readonly m: AsmC64, private readonly counts: BackCounts) { this.top = this.upTo = m.m.icount; }

  /** the instructions gone back so far (to where the machine will stand if it is paused now) */
  get steps(): number { return this.top - this.upTo; }

  /**
   * On with the search while `more` says so (it is asked every thousand instructions or so, and between two parts):
   * how it ended, or null when it goes on (call again). `stops` are taken as a part starts.
   */
  step(stops: BackStops, more: () => boolean = () => true): BackEnd | null {
    const m = this.m;
    while (!this.end) {
      if (this.land) {
        const t = this.before;
        if (!m.backOn(at(this.land), () => { this.look(t, null); return this.on(more); })) return null;
        return this.landed(this.land);
      }
      if (this.from == null) {
        const from = m.backStart(this.upTo);
        if (from == null) return this.finish('start');
        this.from = from; this.part = newCounts(); this.found = []; this.stops = stops;
        this.shots = []; this.stride = 1; this.nth_ = 0; this.drawn = m.framesDrawn;
        this.aim = this.film.length ? { from, to: this.upTo, lo: this.upTo, hi: this.filmEnd } : null;
        if (this.each.of !== stops.watch) this.each = stops.watch ? { of: stops.watch, ...watchEachTime(stops.watch) } : { of: null, set: null, every: new Map() };
        stops.ready?.();
        this.arm(this.part);
      }
      const t = this.part, found = this.found;
      if (!m.backOn(this.upTo, () => { this.look(t, found); return this.on(more); })) return null;
      const land = this.pick();
      if (land) {
        // (at the part's very end: the machine stands there)
        if (at(land) >= m.m.icount) { this.before = this.part; return this.landed(land); }
        m.backStart(at(land) + 1);
        this.land = land; this.before = newCounts();
        // (the part's own frames are shown from its end back to the stop, as the machine is run to it)
        this.film = this.shots; this.shots = []; this.fi = this.film.length - 1;
        this.aim = { from: m.m.icount, to: at(land), lo: at(land), hi: this.upTo };
        this.stops!.ready?.();
        this.arm(this.before);
        continue;
      }
      add(this.gone, this.part, 1);
      // (the part's frames are the film now: its last one is the frame before the earliest of the film before it)
      this.film = this.shots; this.shots = []; this.filmEnd = this.upTo; this.fi = this.film.length - 1; this.aim = null;
      if (this.film.length) this.shown = this.film[this.fi];
      this.upTo = this.from; this.from = null;
      if (!more()) return null;
    }
    return this.end;
  }

  /** The frame of the film to show now (null: none yet, the picture stays as it was when the search started): the
   *  picture going backwards, each frame the one the VIC was drawing at its time. */
  picture(): BackFrame | null {
    const f = this.film, n = this.where();
    if (n != null) {
      // (the frame that was being drawn then: the first done at or after it. The last frame a part drew is done with
      // the part's last instruction, so each frame of a film is shown as long as the others)
      let i = Math.min(this.fi, f.length - 1);
      while (i > 0 && f[i - 1].n >= n) i--;
      this.fi = i; this.shown = f[i];
    }
    return this.shown;
  }

  /** What the frame shown has besides its picture, as a run forwards shows them of the last frame drawn whole: its
   *  raster lines (bad lines, sprite fetches, the CPU's waits), the marks of the writes to the VIC's registers and the
   *  sprites drawn in it, and the raster beam where it was at the time the film stands at, in that frame (null: no
   *  frame is shown). After picture(), which picks the frame. */
  marks(): FilmMarks | null {
    const s = this.shown;
    if (!s) return null;
    let k = this.marked;
    if (k?.of !== s) k = this.marked = { of: s, ...keptMarks(s.kept) };
    return { beam: this.beamAt(s), lines: k.lines, writes: k.writes, sprites: k.sprites };
  }

  /** the raster beam at the time the film stands at, in frame `s`: from the frame's top at the time of the frame of the
   *  film before it down to its end at its own, as far as the time is between them (instructions run); at its end when
   *  no film goes. The beam goes up the frame as the film goes back. Its raster interrupt's line is the frame's. */
  private beamAt(s: BackFrame): RasterBeam {
    const f = this.film, i = f[this.fi] === s ? this.fi : -1, n = this.where();
    const prev = i > 0 ? f[i - 1].n : i === 0 && f.length > 1 ? s.n - (f[1].n - f[0].n) : null;
    const part = n == null || prev == null || s.n <= prev ? 1 : Math.min(1, Math.max(0, (n - prev) / (s.n - prev)));
    const into = Math.min(FRAME_CYCLES - 1, Math.floor(part * FRAME_CYCLES));
    return { ...s.kept.beam, line: Math.floor(into / LINE_CYCLES), cycle: into % LINE_CYCLES };
  }

  /** how far back the film is: the instructions that had run at the time it shows (null: no film goes now) */
  private where(): number | null {
    const a = this.aim;
    if (!a || !this.film.length) return null;
    const cur = this.m.m.icount, part = a.to > a.from ? Math.min(1, Math.max(0, (cur - a.from) / (a.to - a.from))) : 1;
    return a.hi - part * (a.hi - a.lo);
  }

  /** The C64's time the film stands at (its cycles since the run started, as BackFrame.at; null: no film goes now):
   *  it goes back as the search goes on, so a window that lets the search on only as far as this has gone back by the
   *  C64's time it has to show shows the film at a speed of its choice. */
  get showing(): number | null {
    const f = this.film, n = this.where();
    if (n == null || f.length < 2) return null;
    const p = f[0], q = f[f.length - 1];
    return q.n > p.n ? p.at + (n - p.n) * (q.at - p.at) / (q.n - p.n) : null;
  }

  /** The search is stopped: the machine stands where the film shows it (the frame shown: all after it has been looked
   *  at, and no stop was found there), or with no frame shown yet as far back as it has looked; a stop it was being
   *  run to is where it stands. `now` false: the machine is not run there in this call when that takes a part's time
   *  (null then: step goes on with it, and ends it). */
  pause(): BackEnd;
  pause(now: boolean): BackEnd | null;
  pause(now = true): BackEnd | null {
    if (this.end) return this.end;
    const m = this.m;
    if (!this.land) {
      const s = this.picture();
      if (!s || !this.stops || s.n < this.upTo) {
        // (a part half looked at: its end is as far back as all was looked at)
        if (this.from != null) { m.backOn(this.upTo, () => true); this.from = null; }
        return this.finish('paused');
      }
      // (from the state kept where all was looked at, on to the frame: what is counted on the way is not gone back over)
      const from = m.backStart(this.upTo + 1) ?? m.m.icount;
      this.land = { n: Math.max(s.n, from), every: 1, key: null, end: { why: 'paused' } };
      this.from = null; this.before = newCounts(); this.aim = null;
      this.stops.ready?.();
      this.arm(this.before);
    }
    if (!now) return null;
    const t = this.before;
    m.backOn(at(this.land), () => { this.look(t, null); return true; });
    return this.landed(this.land);
  }

  /** Something else was done to the machine while the search went on (a key, a disk: what was recorded after where it
   *  stands is let go, C64Past): it ends where the machine stands. */
  cut(): BackEnd {
    if (!this.end) { this.settle(null); this.end = { why: 'cut', steps: this.top - this.m.m.icount }; }
    return this.end;
  }

  private on(more: () => boolean): boolean { return (++this.n & 0x3ff) !== 0 || more(); }

  /** the access the instruction the machine stands at makes is kept for the watchpoints: it runs without being asked
   *  about (it was, as the last of the part before) */
  private arm(t: BackCounts): void {
    const ws = this.each.set, s = this.stops!;
    if (ws) watchBefore(ws, t.watch, this.peek, this.m.cpu, s.by, s.ctx, false);
    if (s.drive?.length) { this.ran = s.drive.map(() => -1); this.m.driveRan(s.drive, this.ran); }
  }

  /** a frame the VIC drew whole since the last look is kept for the film */
  private shoot(): void {
    const m = this.m, k = m.framesDrawn;
    if (k === this.drawn) return;
    this.drawn = k;
    const pixels = m.lastFrame;
    if (!pixels || this.nth_++ % this.stride) return;
    this.shots.push({ n: m.m.icount, at: m.cycles, pixels, kept: m.frameKept() });
    if (this.shots.length > FRAMES_MOST) { this.shots = this.shots.filter((_, i) => i % 2 === 0); this.stride *= 2; this.nth_ = 0; }
  }

  /** After an instruction ran again: the stops asked as a run forwards asks them, each that holds counted in `t` and
   *  put in `found` (null: only counted). */
  private look(t: BackCounts, found: Found[] | null): void {
    const m = this.m, s = this.stops!, ws = this.each.set, n = m.m.icount;
    if (found) this.shoot();
    if (ws) {
      const post = watchAfter(ws, t.watch, this.peek, m.at, s.ctx);
      if (post && found) found.push({ n, every: this.each.every.get(post.key) ?? 1, key: `w${post.key}`, end: { why: 'watch', hit: post } });
    }
    const b = s.breakAt();
    if (b && (!b.cond?.fn || b.cond.fn(s.ctx()))) {
      t.hits.set(b.at, (t.hits.get(b.at) ?? 0) + 1);
      if (found) found.push({ n, every: b.cond?.every ?? 1, key: `b${b.at}`, end: { why: 'break', at: b.at } });
    }
    if (ws) {
      const pre = watchBefore(ws, t.watch, this.peek, m.cpu, s.by, s.ctx);
      if (pre) {
        if (found) found.push({ n, every: this.each.every.get(pre.key) ?? 1, key: `w${pre.key}`, end: { why: 'watch', hit: pre } });
        // (the run goes on over it here: its access is kept, as a run that goes on from the stop keeps it)
        watchBefore(ws, t.watch, this.peek, m.cpu, s.by, s.ctx, false);
      }
    }
    if (s.drive?.length) {
      const i = m.driveRan(s.drive, this.ran);
      if (i >= 0 && found) found.push({ n, every: 1, key: null, end: { why: 'drive', pc: s.drive[i] & 0xffff } });
    }
    // (a square of the screen that is watched: the machine follows them, and leaves a stop of one there)
    const sh = m.screens.takeHit();
    if (sh && found) found.push({ n, every: 1, key: null, end: { why: 'screen', hit: sh } });
    const ml = m.media;
    if (ml && ml.hit != null) { const text = ml.takeHit()!; if (found) found.push({ n, every: 1, key: null, end: { why: 'load', text } }); }
  }

  /** The stop of the part looked at that the search lands at: the last that holds before where the search started,
   *  and of those after the same instruction the one a run forwards asks first. Null: none. */
  private pick(): Found | null {
    const later = new Map<string, number>();
    let land: Found | null = null;
    for (let i = this.found.length - 1; i >= 0; i--) {
      const f = this.found[i];
      if (land && f.n !== land.n) break;
      const after = f.key ? later.get(f.key) ?? 0 : 0;
      if (f.n < this.top && (f.every <= 1 || this.nth(f, after))) land = f;
      if (f.key) later.set(f.key, after + 1);
    }
    return land;
  }

  /** a stop that holds every n-th time only: whether this was such a time, `after` more of its times coming after it
   *  in the part (by the debugger's count, less what is gone back over; a count used up: every time is) */
  private nth(f: Found, after: number): boolean {
    const c = this.counts, g = this.gone, e = f.end;
    const now = e.why === 'break' ? (c.hits.get(e.at) ?? 0) - (g.hits.get(e.at) ?? 0)
      : e.why === 'watch' ? (c.watch.seen.get(e.hit.key)?.hits ?? 0) - (g.watch.seen.get(e.hit.key)?.hits ?? 0) : 0;
    const n = now - after;
    return n <= 0 || n % f.every === 0;
  }

  /** the machine stands at the stop `f`: what came after it in its part is gone back over too */
  private landed(f: Found): BackEnd {
    const e = f.end;
    // (a pause: its part was gone back over whole before, and what came before the frame it lands at is not)
    if (e.why !== 'paused') add(this.gone, this.part, 1);
    add(this.gone, this.before, -1);
    this.settle(this.before);
    this.aim = null;
    // (a write that stopped it after its instruction is the watchpoint's last write, as a run forwards has it)
    if (e.why === 'watch' && e.hit.after) {
      const st = this.counts.watch.seen, h = e.hit;
      let s = st.get(h.key);
      if (!s) st.set(h.key, s = { reads: 0, writes: 0, hits: 0 });
      s.last = { addr: h.addr, old: h.old, value: h.value, by: h.by };
    }
    this.land = null; this.from = null;
    if (e.why === 'drive') {
      // (on with the stop set in the drive: it holds the drive before its instruction, as in a run forwards)
      const m = this.m, held = m.runUntil(null, 8) === 'stopped' && m.driveHit?.pc === e.pc;
      return this.end = { ...e, held, steps: this.top - m.m.icount };
    }
    return this.end = { ...e, steps: this.top - this.m.m.icount };
  }

  /** it ends with no stop found: the machine as far back as was looked at (the earliest state kept, or where it was
   *  paused) */
  private finish(why: 'start' | 'paused'): BackEnd {
    const m = this.m, now = m.m.icount;
    if (now > this.upTo) m.stepBack(now - this.upTo);
    this.settle(null);
    return this.end = { why, steps: this.top - m.m.icount };
  }

  /** The debugger's counts as they were where the machine stands now: what is gone back over taken from them. A
   *  watchpoint's last write is the last one before it in the part it stands in (`before`), or not known. */
  private settle(before: BackCounts | null): void {
    const c = this.counts, g = this.gone;
    for (const [at, n] of g.hits) { const was = c.hits.get(at); if (was != null && n > 0) c.hits.set(at, Math.max(0, was - n)); }
    for (const [key, s] of g.watch.seen) {
      const was = c.watch.seen.get(key);
      if (!was) continue;
      was.reads = Math.max(0, was.reads - s.reads); was.writes = Math.max(0, was.writes - s.writes); was.hits = Math.max(0, was.hits - s.hits);
      if (s.writes > 0) { const last = before?.watch.seen.get(key)?.last; if (last) was.last = last; else delete was.last; }
    }
    c.watch.pending = null;
    g.hits.clear(); g.watch.seen.clear();
  }
}
