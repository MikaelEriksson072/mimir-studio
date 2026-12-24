/* A run backwards (run-back.ts, spec 10.7 Körning baklänges): the whole C64 goes back to the last moment a run forwards
 * would have stopped at. Checked against the run forwards itself: the same stops, in the other order, and at each the
 * machine a run straight there gets. */
import { describe, expect, it } from 'vitest';
import { AsmC64, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { compileCond, condStops, type CondContext, type ReadyCond } from '../src/break-cond';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64 } from '../src/c64/d64';
import { findC64Roms } from '../src/node';
import { RunBack, type BackCounts, type BackEnd, type BackStops } from '../src/run-back';
import type { AccessStop, ScreenStop } from '../src/types';
import { newWatchState, watchAfter, watchBefore, watchSet, type WatchHit } from '../src/watchpoints';
import { fastLoader } from './helpers/fast-loader';
import { sameState } from './helpers/same-state';

const roms = findC64Roms();

/** a loop that counts in $fb, about 760 rounds a second; every 256th round (three times a second) it counts in $fc */
const SRC = `* = $c000
start:
  lda #0          // c000
  sta $fb         // c002
  sta $fc         // c004
loop:
  inc $fb         // c006
  lda $fb         // c008
  cmp #$40        // c00a
  bne skip        // c00c
  inc $fc         // c00e
skip:
  ldx #0          // c010
delay:
  dex             // c012
  bne delay       // c013
  jmp loop        // c015
`;
const LOOP = 0xc006, RARE = 0xc00e, SKIP = 0xc010;

const sec = (s: number) => Math.round(s * PAL_CLOCK);
const same = (a: AsmC64, b: AsmC64) => sameState(a, b, ['past', 't0']);

/** what a debugger has for a run: its breakpoints with their conditions, its watchpoints, and its counts */
interface Dbg { m: AsmC64; stops: BackStops; counts: BackCounts; conds: Map<number, ReadyCond> }
function dbg(m: AsmC64, breaks: Record<number, { when?: string; every?: number } | null>, watch: AccessStop[] = []): Dbg {
  const conds = new Map<number, ReadyCond>();
  for (const [a, c] of Object.entries(breaks)) {
    if (!c) continue;
    const r = c.when ? compileCond(c.when, new Map()) : null;
    if (r && 'error' in r) throw new Error(r.error);
    conds.set(Number(a), { fn: r ? r.fn : null, every: c.every ?? 1 });
  }
  const ctx = (): CondContext => ({ a: m.cpu.a, x: m.cpu.x, y: m.cpu.y, s: m.cpu.s, p: m.cpu.p, pc: m.cpu.pc, peek: a => m.peek(a), raster: m.m.vic.line, cycle: m.m.vic.lineCycle });
  const stops: BackStops = {
    breakAt: () => (m.cpu.pc in breaks ? { at: m.cpu.pc, cond: conds.get(m.cpu.pc) } : null),
    watch: watch.length ? watchSet(watch) : null, ctx, by: () => m.cpu.pc,
  };
  return { m, stops, counts: { hits: new Map(), watch: newWatchState() }, conds };
}

/** Continue, as a debugger runs it: the instruction it stands at runs without being asked about, then the stops are
 *  asked after each. On until one holds or the C64's time is `until`: the watchpoint that stopped it, 'break', or null. */
function forward(d: Dbg, until: number): WatchHit | 'break' | null {
  const { m, stops: s, counts: c } = d, ws = s.watch, peek = (a: number) => m.peek(a);
  if (ws) watchBefore(ws, c.watch, peek, m.cpu, s.by, s.ctx, false); else c.watch.pending = null;
  let hit: WatchHit | 'break' | null = null;
  m.runUntil(() => {
    if (ws) { const post = watchAfter(ws, c.watch, peek, m.at, s.ctx); if (post) { hit = post; return true; } }
    const b = s.breakAt();
    if (b && condStops(b.cond, s.ctx(), c.hits, b.at)) { hit = 'break'; return true; }
    if (ws) { const pre = watchBefore(ws, c.watch, peek, m.cpu, s.by, s.ctx); if (pre) { hit = pre; return true; } }
    return m.cycles >= until;
  });
  return hit;
}
/** every stop of a run forwards to `until`: the instructions run at each */
function stopsTo(d: Dbg, until: number): number[] {
  const out: number[] = [];
  while (forward(d, until)) out.push(d.m.m.icount);
  return out;
}
/** a run backwards to its end */
const back = (d: Dbg): BackEnd => { const r = new RunBack(d.m, d.counts); for (;;) { const e = r.step(d.stops); if (e) return e; } };

describe.skipIf(!roms)('a run backwards', () => {
  const c = checkAsm({ 'main.asm': SRC }, 'main.asm', 'kickass');
  const mk = () => new AsmC64(c, { roms: roms!, disk: null, tape: null });
  const kept = () => { const m = mk(); m.keepPast(true); return m; };
  /** a machine run straight on until `n` instructions have run */
  const straight = (n: number) => { const s = mk(); while (s.m.icount < n) s.step(); return s; };

  it('stops at each breakpoint the run forwards stopped at, the last first, and then at the earliest state kept', () => {
    expect(c.problems).toEqual([]);
    const d = dbg(kept(), { [RARE]: null }), m = d.m, first = m.m.icount;
    const at = stopsTo(d, sec(3));
    expect(at.length).toBeGreaterThanOrEqual(7);
    expect(m.past!.kept).toBeGreaterThanOrEqual(6);
    const end = m.m.icount;
    expect(d.counts.hits.get(RARE)).toBe(at.length);
    for (let i = at.length - 1; i >= 0; i--) {
      const e = back(d);
      expect(e).toMatchObject({ why: 'break', at: RARE });
      expect(m.m.icount).toBe(at[i]);
      expect(m.cpu.pc).toBe(RARE);
      // (the times it was there, as they were then)
      expect(d.counts.hits.get(RARE)).toBe(i + 1);
    }
    // the machine at a stop is the one a run straight there gets
    expect(same(straight(at[0]), m)).toBe(null);
    // nothing before the first one: the earliest state kept, as far back as a step goes
    const e = back(d);
    expect(e).toEqual({ why: 'start', steps: at[0] - first });
    expect(m.m.icount).toBe(first);
    expect(m.canStepBack).toBe(false);
    expect(d.counts.hits.get(RARE)).toBe(0);
    expect(back(d)).toEqual({ why: 'start', steps: 0 });
    expect(same(mk(), m)).toBe(null);
    // what was recorded stays: on from there the run forwards stops at the same instructions again, to where it had got to
    expect(m.past!.back).toBe(true);
    expect(stopsTo(d, sec(3))).toEqual(at);
    expect(m.m.icount).toBe(end);
    expect(m.past!.back).toBe(false);
    expect(same(straight(end), m)).toBe(null);
  }, 120_000);

  it('goes by a breakpoint\'s condition, and by its every n-th time as the run forwards counted them', () => {
    // (the loop's head with $fb at $10: once in 256 rounds; every third of those stops)
    const d = dbg(kept(), { [LOOP]: { when: 'mem($fb) == $10', every: 3 } }), m = d.m;
    const at = stopsTo(d, sec(3));
    expect(at.length).toBeGreaterThanOrEqual(2);
    const held = d.counts.hits.get(LOOP)!;
    expect(held).toBeGreaterThanOrEqual(at.length * 3);
    for (let i = at.length - 1; i >= 0; i--) {
      expect(back(d)).toMatchObject({ why: 'break', at: LOOP });
      expect([m.m.icount, m.cpu.pc, m.peek(0xfb)]).toEqual([at[i], LOOP, 0x10]);
      expect(d.counts.hits.get(LOOP)).toBe((i + 1) * 3);
    }
    // (the two times before the first stop are no third time)
    expect(back(d).why).toBe('start');
    expect(d.counts.hits.get(LOOP)).toBe(0);
    // a breakpoint set after the run: its times were never counted, so every time its condition holds stops
    const late = dbg(m, { [LOOP]: { when: 'mem($fb) == $10', every: 3 } });
    while (m.cycles < sec(3)) m.step();
    for (let k = 0; k < 2; k++) { expect(back(late).why).toBe('break'); expect(m.peek(0xfb)).toBe(0x10); }
    expect(late.counts.hits.get(LOOP) ?? 0).toBe(0);
  }, 120_000);

  it('stops at the watchpoints as the run forwards does: before a write, after a change, with a condition', () => {
    const one = (a: number, on: AccessStop['on'], more: Partial<AccessStop> = {}): AccessStop => ({ start: a, end: a + 1, on, ...more });
    for (const w of [one(0xfc, 'write'), one(0xfc, 'change'), one(0xfc, 'access'), one(0xfc, 'write', { when: 'value == 3 || value == 5' }), one(0xfc, 'change', { every: 2 })]) {
      const d = dbg(kept(), {}, [w]), m = d.m, key = 'a252-253';
      const hits: WatchHit[] = [], at: number[] = [], was: { reads: number; writes: number; hits: number }[] = [];
      for (let h = forward(d, sec(3)); h; h = forward(d, sec(3))) {
        hits.push(h as WatchHit); at.push(m.m.icount);
        const s = d.counts.watch.seen.get(key)!;
        was.push({ reads: s.reads, writes: s.writes, hits: s.hits });
      }
      expect(at.length, w.on).toBeGreaterThanOrEqual(w.when ? 2 : 3);
      const seen = { ...d.counts.watch.seen.get(key)! };
      for (let i = at.length - 1; i >= 0; i--) {
        const e = back(d);
        expect(e.why).toBe('watch');
        if (e.why !== 'watch') continue;
        // the same stop, said the same way: the instruction, before or after it, the value before and after
        expect(e.hit).toEqual(hits[i]);
        expect(m.m.icount).toBe(at[i]);
        // (the first write is the program's own start, the others the loop's)
        expect(m.cpu.pc).toBe(e.hit.after ? (e.hit.by === RARE ? SKIP : LOOP) : e.hit.by);
        expect(m.peek(0xfc)).toBe(e.hit.value);
        // what was seen of it goes back too: its reads, its writes and its times as they were at that stop, and after
        // a write the write itself as its last
        expect(d.counts.watch.seen.get(key)).toMatchObject(was[i]);
        if (e.hit.after) expect(d.counts.watch.seen.get(key)!.last).toEqual({ addr: 0xfc, old: e.hit.old, value: e.hit.value, by: e.hit.by });
      }
      expect(same(straight(at[0]), m)).toBe(null);
      expect(back(d).why).toBe('start');
      expect(d.counts.watch.seen.get(key)).toMatchObject({ reads: 0, writes: 0, hits: 0 });
      expect(d.counts.watch.seen.get(key)!.last).toBeUndefined();
      // and on again the run forwards sees the same
      const again: number[] = [];
      while (forward(d, sec(3))) again.push(m.m.icount);
      expect(again).toEqual(at);
      expect(d.counts.watch.seen.get(key)).toEqual(seen);
    }
  }, 240_000);

  it('takes the breakpoint and the watchpoint that is nearest, and a pause where it has looked', () => {
    const d = dbg(kept(), { [RARE]: { when: 'mem($fc) == 2' } }, [{ start: 0xfc, end: 0xfd, on: 'change', when: 'value == 5' }]), m = d.m;
    const first = m.m.icount;
    while (m.cycles < sec(3)) m.step();
    const end = m.m.icount;
    // paused after a moment's search: the machine stands where it has looked back to, nothing found on the way
    const r = new RunBack(m, d.counts);
    let parts = 0;
    while (parts < 3 && !r.step(d.stops, () => false)) parts++;
    expect(r.end).toBe(null);
    const p = r.pause();
    expect(p.why).toBe('paused');
    expect(m.m.icount).toBe(end - p.steps);
    expect(m.peek(0xfc)).toBeGreaterThan(5);
    expect(same(straight(m.m.icount), m)).toBe(null);
    // on backwards from there: the change to 5 is later than the breakpoint with $fc at 2
    const a = back(d);
    expect(a).toMatchObject({ why: 'watch', hit: { after: true, old: 4, value: 5 } });
    const b = back(d);
    expect(b).toMatchObject({ why: 'break', at: RARE });
    expect([m.cpu.pc, m.peek(0xfc)]).toEqual([RARE, 2]);
    expect(back(d).why).toBe('start');
    expect(m.m.icount).toBe(first);
  }, 120_000);

  it('is cut short where the machine stands when something else is done to it', () => {
    const d = dbg(kept(), { [RARE]: { when: 'mem($fc) == 1' } }), m = d.m;
    while (m.cycles < sec(2)) m.step();
    const r = new RunBack(m, d.counts);
    expect(r.step(d.stops, () => false)).toBe(null);
    m.setJoy(2, 0x10);
    expect(m.past!.back).toBe(false);
    expect(r.cut().why).toBe('cut');
    expect(r.step(d.stops)).toMatchObject({ why: 'cut' });
  }, 120_000);
});

/** a border that has the next colour each frame (set at raster line 255), and a count of the frames in $fb */
const FILM = `* = $c000
start:
  sei             // c000
  lda #0          // c001
  sta $fb         // c003
frame:
  lda #$ff        // c005
wait:
  cmp $d012       // c007
  bne wait        // c00a
  inc $d020       // c00c
  inc $fb         // c00f
leave:
  cmp $d012       // c011
  beq leave       // c014
  jmp frame       // c016
`;
const COUNTED = 0xc011;

/** as FILM, and the screen turned off and on at each frame (DEN, bit 4 of $D011): every other frame has no bad lines */
const BLINK = `* = $c000
start:
  sei             // c000
  lda #0          // c001
  sta $fb         // c003
frame:
  lda #$ff        // c005
wait:
  cmp $d012       // c007
  bne wait        // c00a
  inc $d020       // c00c
  lda $d011       // c00f
  eor #$10        // c012
  sta $d011       // c014
  inc $fb         // c017
  lda #$ff        // c019
leave:
  cmp $d012       // c01b
  beq leave       // c01e
  jmp frame       // c020
`;

describe.skipIf(!roms)('a run backwards, its film', () => {
  const c = checkAsm({ 'main.asm': FILM }, 'main.asm', 'kickass');
  const mk = () => new AsmC64(c, { roms: roms!, disk: null, tape: null });
  const kept = () => { const m = mk(); m.keepPast(true); return m; };
  const straight = (n: number) => { const s = mk(); while (s.m.icount < n) s.step(); return s; };
  /** the run forwards to `until`: each frame the VIC drew whole, by the instructions run as it was done */
  function filmed(m: AsmC64, until: number): Map<number, Uint8Array> {
    const frames = new Map<number, Uint8Array>();
    let drawn = m.framesDrawn;
    while (m.cycles < until) { m.step(); if (m.framesDrawn !== drawn) { drawn = m.framesDrawn; frames.set(m.m.icount, m.lastFrame!); } }
    return frames;
  }
  const eq = (a: Uint8Array | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
  /** the border's colour in a picture */
  const border = (p: Uint8Array) => p[5 * 384 + 5];

  it('shows the frames the run drew, the last first: the picture goes backwards while the search goes on', () => {
    expect(c.problems).toEqual([]);
    const d = dbg(kept(), {}), m = d.m, first = m.m.icount;
    const frames = filmed(m, sec(4));
    expect(frames.size).toBeGreaterThan(190);
    const r = new RunBack(m, d.counts), shown: number[] = [];
    let e: BackEnd | null = null;
    // (a moment of the search at a time, as a window does it, and the frame it would draw after each)
    while (!(e = r.step(d.stops, () => false))) {
      const f = r.picture();
      if (!f) continue;
      // the frame is one the run forwards drew then, pixel for pixel, and never a later one than the one before it
      expect(eq(frames.get(f.n), f.pixels)).toBe(true);
      if (shown.length) expect(f.n).toBeLessThanOrEqual(shown[shown.length - 1]);
      if (f.n !== shown[shown.length - 1]) shown.push(f.n);
    }
    expect(e!.why).toBe('start');
    expect(m.m.icount).toBe(first);
    // most of the frames are seen (all but those of the earliest part, which the search ends in), and each is the
    // colour before the one shown before it: the border counts down
    expect(shown.length).toBeGreaterThan(frames.size * 0.7);
    const all = [...frames.keys()];
    for (let i = 1; i < shown.length; i++) {
      const a = all.indexOf(shown[i - 1]), b = all.indexOf(shown[i]);
      // (none is left out, at the seam of two parts either: the frame before, each time)
      expect(a - b).toBe(1);
      expect((border(frames.get(shown[i - 1])!) - border(frames.get(shown[i])!) + 16) % 16).toBe((a - b) % 16);
    }
  }, 240_000);

  it('shows with each frame its raster lines, the writes to the VIC and the sprites as the run forwards showed them of that frame, and the raster beam going up the frame as the film goes back', () => {
    const b = checkAsm({ 'main.asm': BLINK }, 'main.asm', 'kickass');
    expect(b.problems).toEqual([]);
    const d = dbg(new AsmC64(b, { roms: roms!, disk: null, tape: null }), {}), m = d.m;
    m.keepPast(true);
    // (the run forwards: as each frame is done, what Continue shows of the last frame drawn whole; its lines once the
    // next instruction has begun in the new frame, as they are when Continue shows them)
    const marks = new Map<number, { lines: ReturnType<AsmC64['vicLines']>; writes: ReturnType<AsmC64['vicWrites']>; sprites: ReturnType<AsmC64['vicSprites']> }>();
    let drawn = m.framesDrawn, done: number | null = null;
    while (m.cycles < sec(2)) {
      m.step();
      if (done != null) { marks.get(done)!.lines = m.vicLines(false); done = null; }
      if (m.framesDrawn !== drawn) { drawn = m.framesDrawn; done = m.m.icount; marks.set(done, { lines: [], writes: m.vicWrites(false), sprites: m.vicSprites(false) }); }
    }
    if (done != null) marks.delete(done);
    expect(marks.size).toBeGreaterThan(90);
    const r = new RunBack(m, d.counts);
    let e: BackEnd | null = null, seen = 0, last = null as { n: number; line: number } | null, moved = 0;
    const bad: { n: number; bad: number }[] = [];
    while (!(e = r.step(d.stops, () => false))) {
      const f = r.picture(), k = r.marks();
      if (!f) { expect(k).toBe(null); continue; }
      const then = marks.get(f.n);
      if (!then) continue;
      seen++;
      expect(k!.lines).toEqual(then.lines);
      expect(k!.writes).toEqual(then.writes);
      expect(k!.sprites).toEqual(then.sprites);
      // (the program's frame: the screen's 25 bad lines or none, its two writes at line 255)
      if (bad[bad.length - 1]?.n !== f.n) bad.push({ n: f.n, bad: k!.lines.filter(u => u?.bad).length });
      // (what the VIC showed on the lines too: the screen's 200 rows of pixels, or none and the border with the screen off)
      const shownRows = k!.lines.filter(u => u?.gfx?.display && !u.gfx.border).length;
      expect(shownRows).toBe(k!.lines.filter(u => u?.bad).length * 8);
      expect(k!.lines[30]?.gfx?.border).toBe(true);
      expect(k!.writes).toMatchObject([{ reg: 0x20, line: 255, ins: 'inc $d020' }, { reg: 0x11, line: 255, ins: 'sta $d011' }]);
      // the beam is in the frame, its raster interrupt's line the frame's; while one frame is shown it goes up
      expect(k!.beam.line).toBeGreaterThanOrEqual(0);
      expect(k!.beam.line).toBeLessThan(312);
      expect(k!.beam.compare).toBe(f.kept.beam.compare);
      if (last?.n === f.n) { expect(k!.beam.line).toBeLessThanOrEqual(last.line); if (k!.beam.line < last.line) moved++; }
      last = { n: f.n, line: k!.beam.line };
    }
    expect(e!.why).toBe('start');
    expect(seen).toBeGreaterThan(50);
    expect(moved).toBeGreaterThan(10);
    // the frames shown one after another: the screen on in every other one
    const counts = bad.map(x => x.bad);
    expect(new Set(counts)).toEqual(new Set([0, 25]));
    for (let i = 1; i < counts.length; i++) expect(counts[i] + counts[i - 1]).toBe(25);
  }, 240_000);

  it('pauses where the film shows it: the machine stands at the frame shown, with the counts as they were there', () => {
    const d = dbg(kept(), { [COUNTED]: null }, [{ start: 0xfb, end: 0xfc, on: 'none' }]), m = d.m;
    // (the run forwards, its breakpoint counted and not stopped at, and the counts as they were after each instruction)
    const key = d.stops.watch!.list[0].key;
    const frames = new Map<number, { hits: number; writes: number; count: number }>();
    {
      const { stops: s, counts: k } = d, ws = s.watch!, peek = (a: number) => m.peek(a);
      watchBefore(ws, k.watch, peek, m.cpu, s.by, s.ctx, false);
      let drawn = m.framesDrawn;
      while (m.cycles < sec(4)) {
        m.step();
        watchAfter(ws, k.watch, peek, m.at, s.ctx);
        if (m.cpu.pc === COUNTED) k.hits.set(COUNTED, (k.hits.get(COUNTED) ?? 0) + 1);
        watchBefore(ws, k.watch, peek, m.cpu, s.by, s.ctx, false);
        if (m.framesDrawn !== drawn) { drawn = m.framesDrawn; frames.set(m.m.icount, { hits: k.hits.get(COUNTED) ?? 0, writes: k.watch.seen.get(key)?.writes ?? 0, count: m.peek(0xfb) }); }
      }
    }
    expect(frames.size).toBeGreaterThan(190);
    const end = m.m.icount;
    // the breakpoint is off for the run backwards (a breakpoint switched off: it is counted by nobody), the watchpoint
    // is watched only
    const stops: BackStops = { ...d.stops, breakAt: () => null };
    const r = new RunBack(m, d.counts);
    let n = 0, parts = 0;
    while (parts < 40 && !r.step(stops, () => (++n & 7) !== 0)) parts++;
    const f = r.picture()!;
    expect(f).not.toBe(null);
    expect(f.n).toBeLessThan(end);
    // paused in parts, as a window does it: step goes on to the frame
    let p = r.pause(false);
    while (!p) p = r.step(stops, () => (++n & 7) !== 0);
    expect(p).toEqual({ why: 'paused', steps: end - f.n });
    expect(m.m.icount).toBe(f.n);
    expect(same(straight(f.n), m)).toBe(null);
    const then = frames.get(f.n)!;
    expect(m.peek(0xfb)).toBe(then.count);
    expect(d.counts.watch.seen.get(key)?.writes).toBe(then.writes);
    // (the breakpoint's count is its own: nothing of it was gone back over with it off)
    expect(d.counts.hits.get(COUNTED)).toBe(frames.get([...frames.keys()].pop()!)!.hits);
    // and on backwards from there with the breakpoint on: the last time before the frame, and its count as it was
    const b = back(d);
    expect(b).toMatchObject({ why: 'break', at: COUNTED });
    expect(m.m.icount).toBeLessThan(f.n);
    expect(m.peek(0xfb)).toBe(then.count);
  }, 240_000);
});

/** a digit printed in the screen's top right corner three times a second, one less each time (as screen-watch.test.ts) */
const LIVES = `* = $c000
start:
  lda #$39        // c000
  sta $fb         // c002
loop:
  lda $fb         // c004
  sta $0427       // c006: the digit, column 39 of row 0
  jsr delay       // c009
  dec $fb         // c00c
  jmp loop        // c00e
delay:
  ldy #0
d1:
  ldx #0
d2:
  dex
  bne d2
  dey
  bne d1
  rts
`;

describe.skipIf(!roms)('a run backwards, a square of the screen watched', () => {
  const c = checkAsm({ 'main.asm': LIVES }, 'main.asm', 'kickass');
  const mk = () => new AsmC64(c, { roms: roms!, disk: null, tape: null });
  const straight = (n: number) => { const s = mk(); while (s.m.icount < n) s.step(); return s; };

  for (const on of ['write', 'drawn'] as const) {
    it(`stops where the run forwards stopped at the square (${on}), the last first, with what was seen of it then`, () => {
      expect(c.problems).toEqual([]);
      const square: ScreenStop = { x: 32 + 8 * 39, y: 35, on }, key = 's344-35';
      const m = mk();
      m.keepPast(true);
      m.setScreenStops([square]);
      const d = dbg(m, {});
      const stops: BackStops = { ...d.stops, ready: () => m.setScreenStops([square]) };
      // the run forwards: each stop of the square, and what was seen of it there
      const at: { n: number; digit: number; seen: unknown }[] = [];
      for (;;) {
        m.screens.takeHit();
        m.runUntil(() => m.screens.hit != null || m.cycles >= sec(2));
        const h = m.screens.takeHit();
        if (!h) break;
        expect(h.how).toBe(on);
        at.push({ n: m.m.icount, digit: m.peek(0x0427), seen: structuredClone(m.screens.seen.get(key)) });
      }
      expect(at.length).toBeGreaterThanOrEqual(5);
      for (let i = at.length - 1; i >= 0; i--) {
        const r = new RunBack(m, d.counts);
        let e: BackEnd | null = null;
        while (!e) e = r.step(stops);
        expect(e).toMatchObject({ why: 'screen', hit: { key, how: on } });
        expect(m.m.icount).toBe(at[i].n);
        expect(m.peek(0x0427)).toBe(at[i].digit);
        expect(m.screens.seen.get(key)).toEqual(at[i].seen);
      }
      // (the machine at the first stop is the one a run straight there gets, but for what follows the square)
      expect(sameState(straight(at[0].n), m, ['past', 't0', 'screens', 'probe'])).toBe(null);
      const r = new RunBack(m, d.counts);
      expect(r.step(stops)).toMatchObject({ why: 'start' });
    }, 120_000);
  }
});

/** the fast loader's drive code (test/helpers/fast-loader.ts, at $0500): the read of the bus in the loop that waits for
 *  the C64 to turn CLK over, the first instruction after it saw CLK turned, and the write of a bit to the bus */
const DBIT = 0x052d, SEEN = 0x0536, SEND = 0x053e;

describe.skipIf(!roms?.drive)('a run backwards, the 1541 with it', () => {
  /** a disk with FAST (1000 bytes at $4000), the fast loader for it at $c000, and the whole C64 with both */
  function loaderRun() {
    const bytes = Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff));
    const d = DiskEdit.format('d64', 'BACK', '01');
    d.add('FAST', bytes);
    const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
    const c = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector) }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    return new AsmC64(c, { roms: roms!, disk: d.bytes });
  }

  it('stops with the drive at a breakpoint in its code, held before the instruction as the run forwards held it', () => {
    for (const stop of [SEEN, SEND, DBIT]) {
      const m = loaderRun(), d = dbg(m, {});
      d.stops.drive = [stop];
      m.keepPast(true);
      const drive = m.m.drive!;
      m.setDriveStops([stop]);
      // the run forwards: the drive held at each pass, the C64 where it stood then
      const at: number[] = [];
      for (let hit = 0; hit < 40; hit++) {
        expect(m.runUntil(null, 200_000_000)).toBe('stopped');
        expect(drive.ran!.times[stop]).toBe(hit);
        at.push(m.m.icount);
      }
      // backwards: the pass before, and the one before that, the drive before its instruction each time
      for (let hit = 38; hit >= 30; hit--) {
        const e = back(d);
        expect(e, `${stop.toString(16)} pass ${hit}`).toMatchObject({ why: 'drive', pc: stop, held: true });
        expect(m.driveHit).toMatchObject({ pc: stop, late: 0 });
        expect(drive.cpu.pc).toBe(stop);
        expect(drive.ran!.times[stop]).toBe(hit);
        expect(m.m.icount).toBe(at[hit]);
      }
      // and on again from there the run forwards holds it at the next pass
      expect(m.runUntil(null, 200_000_000)).toBe('stopped');
      expect(drive.ran!.times[stop]).toBe(31);
      expect(m.m.icount).toBe(at[31]);
    }
  }, 240_000);
});
