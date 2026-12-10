/* Snapshots of the whole C64 (AsmC64.snapshot / restore; spec 10.7, Snapshots): the machine put back as it was when
 * one was taken is the machine a run straight to that time gets, whatever was done meanwhile; within the run recorded
 * the past before it and what was recorded after it stay, else the run is a new one from the snapshot. */
import { describe, expect, it } from 'vitest';
import { AsmC64, C64_KEYS, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { findC64Roms } from '../src/node';
import { sameState } from './helpers/same-state';

const roms = findC64Roms();

/** LOAD"BIG",8,1 with the KERNAL's routines, then a loop that counts in the border */
const source = `* = $c000
start:
  lda #1
  ldx #8
  ldy #1
  jsr $ffba
  lda #3
  ldx #<name
  ldy #>name
  jsr $ffbd
  lda #0
  jsr $ffd5
done:
  inc $d020
  jmp done
name:
  .text "BIG"
`;

function disk(): Uint8Array {
  const d = DiskEdit.format('d64', 'MEDIA', '01');
  const b = new Uint8Array(2 + 3000);
  b[1] = 0x20;
  for (let i = 0; i < 3000; i++) b[2 + i] = (i * 7 + 1) & 0xff;
  d.add('BIG', b);
  return d.bytes;
}

const sec = (s: number) => Math.round(s * PAL_CLOCK);
const runTo = (m: AsmC64, cycles: number) => { while (m.cycles < cycles) if (!m.step()) break; };
type Event = [at: number, what: (m: AsmC64) => void];
function play(m: AsmC64, events: readonly Event[], to: number): void {
  for (const [at, what] of events) { if (at >= to || at < m.cycles) continue; runTo(m, at); what(m); }
  runTo(m, to);
}
/** (a machine's own past, the clock's time it was made at and the test's hook are not its state) */
const same = (a: AsmC64, b: AsmC64) => sameState(a, b, ['past', 't0', 'onNewRun']);

describe.skipIf(!roms?.drive)('snapshots of the whole C64', () => {
  const image = disk();
  const c = checkAsm({ 'main.asm': source }, 'main.asm', 'kickass');
  const mk = () => new AsmC64(c, { roms: roms!, disk: image, tape: null });
  const keys: Event[] = [
    [sec(1.5), m => m.setKeys([C64_KEYS.A])], [sec(1.7), m => m.setKeys([])],
    [sec(3), m => m.setJoy(2, 0x10)], [sec(3.2), m => m.setJoy(2, 0)],
  ];

  it('puts the machine back within the run recorded: the past before it and what was recorded after it stay', () => {
    expect(c.problems).toEqual([]);
    const a = mk(), b = mk();
    let news = 0;
    b.onNewRun = () => { news++; };
    b.keepPast(true);
    // the snapshot: the drive in the middle of the LOAD, the A key held
    play(b, keys, sec(1.6));
    const s = b.snapshot();
    expect([s.of, s.cycles, s.n, s.pc]).toEqual([b, b.cycles, b.m.icount, b.cpu.pc]);
    expect(s.mark).not.toBeNull();
    const then = mk();
    play(then, keys, sec(1.6));
    expect(same(then, b)).toBe(null);
    // (taking it changes nothing of the run)
    play(a, keys, sec(5)); play(b, keys, sec(5));
    expect(same(a, b)).toBe(null);

    expect(b.restore(s)).toBe('line');
    expect(same(then, b)).toBe(null);
    expect(b.m.input.keys[C64_KEYS.A[0]]).toBe(1 << C64_KEYS.A[1]);
    expect(news).toBe(0);
    // what was recorded after it is there: the timeline goes on to 5 s, and the run plays it again, the keys with it
    expect(b.past!.back).toBe(true);
    expect(b.timeline()!.now).toBe(a.cycles);
    // the past before it too: a step back from the snapshot
    expect(b.canStepBack).toBe(true);
    expect(b.stepBack(3)).toBe(3);
    expect(b.m.icount).toBe(s.n - 3);
    runTo(b, sec(5));
    expect(same(a, b)).toBe(null);
    a.step(); b.step();
    expect(b.past!.back).toBe(false);
    expect(same(a, b)).toBe(null);

    // again, from a run set back to before it, and from one set back to after it
    b.goTo(sec(0.5));
    expect(b.restore(s)).toBe('line');
    expect(same(then, b)).toBe(null);
    b.goTo(sec(4));
    expect(b.restore(s)).toBe('line');
    expect(same(then, b)).toBe(null);
    // (a snapshot taken where the run stands, restored there: nothing is set back)
    runTo(b, a.cycles);
    const here = b.snapshot();
    expect(b.restore(here)).toBe('line');
    expect(b.past!.back).toBe(false);
    expect(same(a, b)).toBe(null);
  }, 120_000);

  it('is a new run from the snapshot when the run recorded no longer goes through it', () => {
    const b = mk();
    let news = 0;
    b.onNewRun = () => { news++; };
    b.keepPast(true);
    play(b, keys, sec(2.5));
    const s = b.snapshot();
    const then = mk();
    play(then, keys, sec(2.5));
    play(b, keys, sec(4));
    // something else done to the machine before the snapshot's time: the run recorded is another from there
    b.goTo(sec(2));
    b.setKeys([C64_KEYS.SPACE]);
    expect(news).toBe(1);
    runTo(b, sec(3));
    expect(b.restore(s)).toBe('new');
    expect(news).toBe(2);
    expect(same(then, b)).toBe(null);
    // the past starts again at the snapshot: no step back from it, and the run goes on as the first did from there
    expect(b.past).not.toBeNull();
    expect(b.past!.back).toBe(false);
    expect(b.canStepBack).toBe(false);
    expect(b.timeline()!.back).toBe(s.cycles);
    play(then, keys, sec(4)); play(b, keys, sec(4));
    expect(same(then, b)).toBe(null);
    expect(b.stepBack(2)).toBe(2);
    // and the same snapshot once more, now within the new run's past
    expect(b.restore(s)).toBe('new');
    runTo(b, sec(3));
    const again = b.snapshot();
    runTo(b, sec(3.5));
    expect(b.restore(again)).toBe('line');
  }, 120_000);

  it('is the snapshot as taken when something was done to the machine at its instruction after it', () => {
    const b = mk();
    b.keepPast(true);
    runTo(b, sec(1));
    const s = b.snapshot();
    const then = mk();
    runTo(then, sec(1));
    // (a byte set by hand where the snapshot was taken, and the run on from there)
    b.poke(0x4000, 0x5a);
    runTo(b, sec(2));
    expect(b.peek(0x4000)).toBe(0x5a);
    expect(b.restore(s)).toBe('line');
    expect(b.peek(0x4000)).not.toBe(0x5a);
    expect(same(then, b)).toBe(null);
    // the run with the byte is let go: from the snapshot it is a new one, the past before it kept
    expect(b.past!.back).toBe(false);
    expect(b.canStepBack).toBe(true);
    runTo(then, sec(2)); runTo(b, sec(2));
    expect(same(then, b)).toBe(null);
  }, 120_000);

  it('works with no past kept, and with the past switched on or off meanwhile', () => {
    const b = mk();
    play(b, keys, sec(1.6));
    const s = b.snapshot();
    expect(s.mark).toBeNull();
    const then = mk();
    play(then, keys, sec(1.6));
    play(b, keys, sec(3));
    expect(b.restore(s)).toBe('new');
    expect(b.past).toBeNull();
    expect(same(then, b)).toBe(null);
    // a second one shares what did not change with the first
    runTo(b, sec(1.7));
    const s2 = b.snapshot(s);
    expect(s2.state.bytes).toBeLessThan(s.state.bytes / 4);
    // the past switched on after it was taken: the run starts again at the snapshot, with its past kept from there
    b.keepPast(true);
    runTo(b, sec(3));
    expect(b.restore(s)).toBe('new');
    expect(b.past).not.toBeNull();
    expect(same(then, b)).toBe(null);
    expect(b.canStepBack).toBe(false);
    runTo(b, sec(2));
    expect(b.stepBack(1)).toBe(1);
    // taken with the past kept, restored with it off
    const s3 = b.snapshot();
    const n3 = b.m.icount;
    runTo(b, sec(2.5));
    b.keepPast(false);
    expect(b.restore(s3)).toBe('new');
    expect(b.past).toBeNull();
    expect(b.m.icount).toBe(n3);
    // a snapshot of another machine is refused
    expect(() => mk().restore(s)).toThrow('another run');
  }, 120_000);
});
