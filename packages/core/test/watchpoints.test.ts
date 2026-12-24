/* Watchpoints (spec 13.2f): memory a run is followed through (reads, writes, the last write), and what of it stops the
 * run: a write or a read before its instruction, a change or a write with a condition after it. */
import { describe, expect, it } from 'vitest';
import { analyze, compileCond, createProject, keepWatchSeen, newWatchState, reasmDebugProgram, reasmMachine, tidyWatch, watchAfter, watchBefore, watchByteText, watchBytesText, watchCond, watchCondError, watchNext, watchOnText, watchSet, watchStopsAfter, WATCH_ONS,
  type AccessStop, type CondContext, type WatchHit, type WatchSet, type WatchState } from '../src';
import { fromSource } from './helpers/programs';

/** a loop of four rounds: X counted into $c100, read back, $c101 counted up, 5 stored into $c102 each round */
const PRG = fromSource('watch.prg', `.pc = $c000
start:  ldx #0          // c000
loop:   inx             // c002
        stx $c100       // c003
        lda $c100       // c006
        inc $c101       // c009
        lda #5          // c00c
        sta $c102       // c00e
        cpx #4          // c011
        bne loop        // c013
        rts             // c015
`);

const machine = () => {
  const p = reasmDebugProgram(analyze(createProject({ name: 'p', files: [PRG] })), { entryPoint: 0xc000 });
  if ('problem' in p) throw new Error(p.problem);
  return reasmMachine(p);
};
type M = ReturnType<typeof machine>;
const ctxOf = (m: M) => (): CondContext => ({ a: m.cpu.a, x: m.cpu.x, y: m.cpu.y, s: m.cpu.s, p: m.cpu.p, pc: m.cpu.pc, peek: a => m.peek(a), raster: 0, cycle: 0 });
/** on as a debugger runs: the instruction it stands at runs without being asked about, then each is asked about after
 *  it ran and the next before it does */
const go = (m: M, set: WatchSet, st: WatchState, max = 10_000): WatchHit | 'ended' | 'more' => {
  const peek = (a: number) => m.peek(a), ctx = ctxOf(m);
  watchBefore(set, st, peek, m.cpu, () => m.cpu.pc, ctx, false);
  let hit: WatchHit | null = null;
  const r = m.runUntil(x => { hit = watchAfter(set, st, peek, m.at, ctx) ?? watchBefore(set, st, peek, x.cpu, () => x.cpu.pc, ctx); return !!hit; }, max);
  return hit ?? (r === 'stopped' ? 'more' : r);
};
const setOf = (...stops: AccessStop[]) => watchSet(stops)!;
const one = (a: number, on: AccessStop['on'], more: Partial<AccessStop> = {}): AccessStop => ({ start: a, end: a + 1, on, ...more });

describe('watchpoints', () => {
  it('stop before the instruction that writes, each time', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'write'));
    const h = go(m, set, st) as WatchHit;
    expect(h).toMatchObject({ key: 'a49408-49409', addr: 0xc100, how: 'write', after: false, by: 0xc003, old: 0 });
    expect(m.cpu.pc).toBe(0xc003);
    expect(m.peek(0xc100)).toBe(0);
    // on from the stop: the write itself does not stop again, the next round's does
    expect(go(m, set, st)).toMatchObject({ by: 0xc003, old: 1 });
    expect(m.cpu.x).toBe(2);
    expect(st.seen.get(h.key)).toEqual({ reads: 1, writes: 1, hits: 2, last: { addr: 0xc100, old: 0, value: 1, by: 0xc003 } });
  });

  it('stop before a read, not before a write, when they are on reads', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'read'));
    expect(go(m, set, st)).toMatchObject({ how: 'read', after: false, by: 0xc006, value: 1 });
    expect(m.cpu.pc).toBe(0xc006);
    // (a read-modify-write reads its byte)
    const st2 = newWatchState(), m2 = machine();
    expect(go(m2, setOf(one(0xc101, 'read')), st2)).toMatchObject({ how: 'rmw', by: 0xc009 });
  });

  it('stop before either when they are on any access', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'access'));
    expect(go(m, set, st)).toMatchObject({ how: 'write', by: 0xc003 });
    expect(go(m, set, st)).toMatchObject({ how: 'read', by: 0xc006 });
    expect(go(m, set, st)).toMatchObject({ how: 'write', by: 0xc003, old: 1 });
  });

  it('stop after the instruction that left another value, and not at a write of the same value', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc102, 'change'));
    // the first store of 5 changes it (it was 0): the run stands after the store
    expect(go(m, set, st)).toMatchObject({ addr: 0xc102, how: 'write', after: true, by: 0xc00e, old: 0, value: 5 });
    expect(m.cpu.pc).toBe(0xc011);
    // every other round stores the same 5: the run ends without another stop, and all four writes were seen
    expect(go(m, set, st)).toBe('ended');
    expect(st.seen.get('a49410-49411')).toEqual({ reads: 0, writes: 4, hits: 1, last: { addr: 0xc102, old: 5, value: 5, by: 0xc00e } });
    // an inc changes its byte each round
    const m2 = machine(), st2 = newWatchState(), set2 = setOf(one(0xc101, 'change'));
    expect(go(m2, set2, st2)).toMatchObject({ how: 'rmw', after: true, old: 0, value: 1 });
    expect(go(m2, set2, st2)).toMatchObject({ old: 1, value: 2 });
  });

  it('stop only when the condition holds: a write is asked about after it, with the value it left', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'write', { when: 'value == 3' }));
    expect(watchStopsAfter(set.list[0].s)).toBe(true);
    expect(go(m, set, st)).toMatchObject({ after: true, by: 0xc003, old: 2, value: 3 });
    expect(m.cpu.x).toBe(3);
    expect(go(m, set, st)).toBe('ended');
    // old, addr and the registers are there too
    const m2 = machine(), st2 = newWatchState();
    expect(go(m2, setOf({ start: 0xc100, end: 0xc103, on: 'write', when: 'addr == $c101 && value > old && x >= 2' }), st2)).toMatchObject({ addr: 0xc101, old: 1, value: 2 });
    // a read's condition is asked before the read, with the value there
    const m3 = machine(), st3 = newWatchState();
    expect(go(m3, setOf(one(0xc100, 'read', { when: 'value >= 2' })), st3)).toMatchObject({ after: false, by: 0xc006, value: 2 });
  });

  it('stop every n-th time only', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'write', { every: 3 }));
    expect(go(m, set, st)).toMatchObject({ after: false, old: 2 });
    expect(m.cpu.x).toBe(3);
    expect(go(m, set, st)).toBe('ended');
    expect(st.seen.get('a49408-49409')!.hits).toBe(4);
  });

  it('follow memory that never stops the run: a range, with the writes of each of its bytes counted', () => {
    const m = machine(), st = newWatchState(), set = setOf({ start: 0xc100, end: 0xc103, on: 'none' });
    expect(go(m, set, st)).toBe('ended');
    expect(st.seen.get('a49408-49411')).toEqual({ reads: 8, writes: 12, hits: 0, last: { addr: 0xc102, old: 5, value: 5, by: 0xc00e } });
    expect([m.peek(0xc100), m.peek(0xc101), m.peek(0xc102)]).toEqual([4, 4, 5]);
  });

  it('say which of them the instruction the run stands at would stop at', () => {
    const m = machine(), set = setOf(one(0xc100, 'write'), one(0xc101, 'read', { when: 'value == 9' }));
    const ctx = ctxOf(m), peek = (a: number) => m.peek(a);
    m.runUntil(x => x.cpu.pc === 0xc003, 100);
    expect(watchNext(set, peek, m.cpu, ctx)).toMatchObject({ addr: 0xc100, how: 'write' });
    m.runUntil(x => x.cpu.pc === 0xc009, 100);
    // (its condition does not hold: $c101 is 0)
    expect(watchNext(set, peek, m.cpu, ctx)).toBeNull();
    m.runUntil(x => x.cpu.pc === 0xc00c, 100);
    expect(watchNext(set, peek, m.cpu, ctx)).toBeNull();
  });

  it('do not count an access when another instruction ran in its place', () => {
    const m = machine(), st = newWatchState(), set = setOf(one(0xc100, 'none'));
    const ctx = ctxOf(m), peek = (a: number) => m.peek(a);
    m.runUntil(x => x.cpu.pc === 0xc003, 100);
    watchBefore(set, st, peek, m.cpu, () => 0xc003, ctx, false);
    expect(st.pending).toMatchObject({ addr: 0xc100, wr: true, rd: false });
    // (the instruction run last is the INX at $c002, not the store)
    expect(watchAfter(set, st, peek, m.at, ctx)).toBeNull();
    expect(st.seen.size).toBe(0);
    expect(st.pending).toBeNull();
  });

  it('read a condition with value, old and addr, which a breakpoint\'s does not have', () => {
    expect('fn' in compileCond('value == 1 && old != addr', new Map(), true)).toBe(true);
    expect(compileCond('value == 1')).toEqual({ error: '"value" is a watchpoint\'s: a breakpoint has the registers, the flags and mem(address)' });
    // (a program's name spelled so is the program's in a breakpoint's condition)
    const r = compileCond('value == $c000', new Map([['value', 0xc000]]));
    expect('fn' in r && r.fn({ a: 0, x: 0, y: 0, s: 0, p: 0, pc: 0, peek: () => 0, raster: 0, cycle: 0 })).toBe(1);
    // one that cannot be read holds, and is said
    const set = setOf(one(0xc100, 'write', { when: 'value ==' }));
    expect(watchCondError(set, 'a49408-49409')).toBe('The condition ends where a value is expected');
    expect(watchCondError(set, 'a1-2')).toBeNull();
    const m = machine();
    expect(go(m, set, newWatchState())).toMatchObject({ after: false, by: 0xc003 });
  });

  it('are kept tidy, and said in words', () => {
    expect(tidyWatch({ start: 1, end: 2, on: 'none', when: 'value == 1', every: 3 })).toEqual({ start: 1, end: 2, on: 'none' });
    expect(tidyWatch({ start: 1, end: 2, on: 'change', when: '  value == 1 ', every: 1 })).toEqual({ start: 1, end: 2, on: 'change', when: 'value == 1' });
    expect(watchCond({ every: 4 })).toEqual({ every: 4 });
    expect(watchCond({})).toBeNull();
    expect(WATCH_ONS.map(watchOnText)).toEqual(['when written', 'when read', 'when read or written', 'when it changes', 'never: watched only']);
    expect(watchStopsAfter({ on: 'write' })).toBe(false);
    expect(watchStopsAfter({ on: 'read', when: 'value' })).toBe(false);
    expect(watchStopsAfter({ on: 'change' })).toBe(true);
    expect(watchByteText(0x41)).toBe('$41 · 65 · %01000001 · "A"');
    expect(watchByteText(0x05)).toBe('$05 · 5 · %00000101');
    expect(watchBytesText([1, 2, 255])).toBe('01 02 ff');
    expect(watchBytesText(Uint8Array.from([1, 2, 3, 4]), 2)).toBe('01 02 …');
    expect(watchSet([])).toBeNull();
    const st = newWatchState();
    st.seen.set('a1-2', { reads: 1, writes: 0, hits: 0 }); st.seen.set('a5-6', { reads: 0, writes: 2, hits: 0 });
    keepWatchSeen(st, setOf(one(5, 'none')));
    expect([...st.seen.keys()]).toEqual(['a5-6']);
  });
});
