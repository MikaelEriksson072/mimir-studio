import { describe, expect, it } from 'vitest';
import { AsmC64, C64_KEYS, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64 } from '../src/c64/d64';
import { makeTap } from '../src/c64/tap';
import { findC64Roms } from '../src/node';
import { fastLoader } from './helpers/fast-loader';
import { sameState } from './helpers/same-state';

const roms = findC64Roms();

/** LOAD"<name>",<device>,1 with the KERNAL's routines, then a loop that counts in the border */
const loadFrom = (name: string, device: number) => `* = $c000
start:
  lda #1
  ldx #${device}
  ldy #1
  jsr $ffba
  lda #${name.length}
  ldx #<name
  ldy #>name
  jsr $ffbd
  lda #0
  jsr $ffd5
done:
  inc $d020
  jmp done
name:
  .text "${name}"
`;

/** a D64 with the files given, each a PRG at $2000 of `size` bytes */
function diskOf(files: { name: string; size: number }[], id = '01'): Uint8Array {
  const d = DiskEdit.format('d64', 'MEDIA', id);
  for (const f of files) {
    const b = new Uint8Array(2 + f.size);
    b[1] = 0x20;
    for (let i = 0; i < f.size; i++) b[2 + i] = (i * 7 + 1) & 0xff;
    d.add(f.name, b);
  }
  return d.bytes;
}

/** seconds of the C64's time as cycles */
const sec = (s: number) => Math.round(s * PAL_CLOCK);
/** on until the first instruction that ends at or after `cycles` since the program started (as AsmC64.goTo stands) */
const runTo = (m: AsmC64, cycles: number) => { while (m.cycles < cycles) if (!m.step()) break; };
/** something done to a machine at a time */
type Event = [at: number, what: (m: AsmC64) => void];
/** the machine run on to `to`, each event done on the way at its time */
function play(m: AsmC64, events: readonly Event[], to: number): void {
  for (const [at, what] of events) { if (at >= to || at < m.cycles) continue; runTo(m, at); what(m); }
  runTo(m, to);
}
/** (a machine's own past and the clock's time it was made at are not its state) */
const same = (a: AsmC64, b: AsmC64) => sameState(a, b, ['past', 't0']);

describe.skipIf(!roms?.drive)('the whole C64 set back in time', () => {
  const disk = diskOf([{ name: 'BIG', size: 3000 }]);
  const c = checkAsm({ 'main.asm': loadFrom('BIG', 8) }, 'main.asm', 'kickass');
  const mk = (o: { disk?: Uint8Array; tape?: Uint8Array } = { disk }) => new AsmC64(c, { roms: roms!, disk: o.disk ?? null, tape: o.tape ? { tap: o.tape } : null });
  const keys: Event[] = [
    [sec(1.5), m => m.setKeys([C64_KEYS.A])], [sec(1.7), m => m.setKeys([])],
    [sec(3), m => m.setJoy(2, 0x10)], [sec(3.2), m => m.setJoy(2, 0)],
  ];

  it('is the machine a run straight to that time gets: the 1541 in the middle of a LOAD, the keys held then', () => {
    expect(c.problems).toEqual([]);
    const a = mk(), b = mk();
    b.keepPast(true);
    play(a, keys, sec(6)); play(b, keys, sec(6));
    // (keeping the past changes nothing of the run)
    expect(same(a, b)).toBe(null);
    expect(b.past!.kept).toBeGreaterThanOrEqual(12);
    // the KERNAL's LOAD is going on, the drive reading
    const t0 = b.timeline()!;
    expect(t0.calls[0]).toMatchObject({ kind: 'load', name: 'BIG', to: null });
    expect(t0.sectors.length).toBeGreaterThan(3);
    expect([t0.at, t0.back]).toEqual([undefined, 0]);
    // (the timeline's lists are the log's own: counted now, before the log is set back with the machine)
    const read = t0.sectors.length, end = t0.now;

    // back to 1.6 s: the A key is held, and all of it is as a run straight there has it
    const at = b.goTo(sec(1.6))!;
    const s = mk();
    play(s, keys, sec(1.6));
    expect(at).toBe(s.cycles);
    expect(same(s, b)).toBe(null);
    expect(b.m.input.keys[C64_KEYS.A[0]]).toBe(1 << C64_KEYS.A[1]);
    // the timeline is the one recorded to its end, with where the machine stands in it
    const t1 = b.timeline()!;
    expect(b.past!.back).toBe(true);
    expect([t1.at, t1.now, t1.back]).toEqual([at, end, 0]);
    expect(t1.sectors.length).toBe(read);
    expect(b.media!.timeline().sectors.length).toBeLessThan(read);
    expect(t1.sectors.filter(x => x.at <= at).length).toBeLessThan(t1.sectors.length);

    // forward in what is recorded: into the middle of a sector's read (the drive's head, its CPU, the bus)
    const mid = b.timeline()!.sectors[3], half = Math.round((mid.at + mid.to) / 2);
    const at2 = b.goTo(half)!;
    const s2 = mk();
    play(s2, keys, half);
    expect(at2).toBe(s2.cycles);
    expect(same(s2, b)).toBe(null);
    expect(b.m.drive!.motorOn).toBe(true);

    // on from there the run plays again as it went, the keys with it, to where it had got to
    runTo(b, sec(6));
    expect(same(a, b)).toBe(null);
    a.step(); b.step();
    expect(b.past!.back).toBe(false);
    expect(same(a, b)).toBe(null);
    expect(b.timeline()!.at).toBeUndefined();
  }, 120_000);

  it('lets what was recorded go when something else is done to the machine, and is a new run from there', () => {
    const b = mk();
    // (the one that shows the run is told when it is a new one)
    let news = 0;
    const told = () => { news++; };
    b.onNewRun = told;
    b.keepPast(true);
    play(b, keys, sec(5));
    const at = b.goTo(sec(2.5))!;
    expect(b.past!.back).toBe(true);
    // (the debugger's own marks leave it: what is written so far is known, the profile counts again)
    b.markWrites(); b.resetProfile();
    expect(b.past!.back).toBe(true);
    // (a key that is as it is: nothing is done)
    b.setKeys([]);
    expect(b.past!.back).toBe(true);
    expect(news).toBe(0);
    b.setKeys([C64_KEYS.SPACE]);
    expect(b.past!.back).toBe(false);
    expect(news).toBe(1);
    const t = b.timeline()!;
    expect([t.at, t.now]).toEqual([undefined, at]);
    runTo(b, sec(4));
    // a run straight there with the same done to it (the joystick at 3 s is not: it was let go with the rest)
    const s = mk();
    s.onNewRun = told;
    play(s, keys, sec(2.5));
    s.markWrites(); s.resetProfile();
    s.setKeys([C64_KEYS.SPACE]);
    runTo(s, sec(4));
    expect(same(s, b)).toBe(null);
    expect(b.m.input.joy2).toBe(0);
    // further back still goes: the states kept before are the run's own
    const back = b.goTo(sec(1.6))!;
    const s2 = mk();
    s2.onNewRun = told;
    play(s2, keys, sec(1.6));
    expect(back).toBe(s2.cycles);
    expect(same(s2, b)).toBe(null);
  }, 120_000);

  it('steps back an instruction at a time: the machine a run straight to the instruction before gets', () => {
    /** a machine run straight to the time, the keys with it, and then on to where `n` instructions have run */
    const straight = (n: number, to = sec(2)) => { const s = mk(); play(s, keys, to); while (s.m.icount < n) s.step(); expect(s.m.icount).toBe(n); return s; };
    const a = mk(), b = mk();
    // (nothing to step back in without the past kept)
    expect([a.canStepBack, a.stepBack()]).toEqual([false, 0]);
    b.keepPast(true);
    const first = b.m.icount;
    expect(b.canStepBack).toBe(false);
    play(a, keys, sec(2.6)); play(b, keys, sec(2.6));
    const n = b.m.icount, end = b.cycles;
    expect(b.canStepBack).toBe(true);
    // one step back: the instruction before, the drive in the middle of the LOAD with it
    expect(b.stepBack()).toBe(1);
    expect(b.m.icount).toBe(n - 1);
    expect(same(straight(n - 1), b)).toBe(null);
    const t = b.timeline()!;
    expect(b.past!.back).toBe(true);
    expect(t.now).toBe(end);
    expect(t.at).toBeLessThan(end);
    // the step forward runs the same instruction again: the run is the one going on, as it was
    b.step();
    expect(b.past!.back).toBe(false);
    expect(same(a, b)).toBe(null);
    // several, and many at once (past a frame: a state is kept near where it lands, and the next steps start there)
    for (let i = 0; i < 3; i++) expect(b.stepBack()).toBe(1);
    expect(same(straight(n - 3), b)).toBe(null);
    expect(b.stepBack(20_000)).toBe(20_000);
    expect(same(straight(n - 20_003), b)).toBe(null);
    expect(b.stepBack()).toBe(1);
    expect(b.stepBack()).toBe(1);
    expect(same(straight(n - 20_005), b)).toBe(null);
    // on from there the run plays again to where it had got to
    runTo(b, sec(2.6));
    expect(b.past!.back).toBe(false);
    expect(same(a, b)).toBe(null);
    // a step back, and something else done to the machine there: a new run from the instruction before
    b.stepBack(5);
    b.setKeys([C64_KEYS.SPACE]);
    expect(b.past!.back).toBe(false);
    const s = straight(n - 5);
    s.setKeys([C64_KEYS.SPACE]);
    expect(same(s, b)).toBe(null);
    expect(b.stepBack(2)).toBe(2);
    expect(same(straight(n - 7), b)).toBe(null);
    // no further back than the earliest state kept
    expect(b.stepBack(1e9)).toBe(n - 7 - first);
    expect([b.m.icount, b.canStepBack, b.stepBack()]).toEqual([first, false, 0]);
    const z = mk();
    expect(same(z, b)).toBe(null);
  }, 120_000);

  it('goes back over a routine and out of one: Over and Out backwards, the routine of a JSR and that of an interrupt', () => {
    // $c000 inc $d020, $c003 jsr sub, $c006 inc $d021, $c009 jmp loop; sub $c00c pha, $c00d jsr inner, $c010 pla,
    // $c011 rts; inner $c012 inc $fb, $c014 rts. The KERNAL's interrupt comes each frame.
    const calls = checkAsm({ 'main.asm': `* = $c000
start:
loop:
  inc $d020
  jsr sub
  inc $d021
  jmp loop
sub:
  pha
  jsr inner
  pla
  rts
inner:
  inc $fb
  rts
` }, 'main.asm', 'kickass');
    expect(calls.problems).toEqual([]);
    const mk2 = () => new AsmC64(calls, { roms: roms!, disk: null, tape: null });
    const straight = (n: number) => { const x = mk2(); while (x.m.icount < n) x.step(); return x; };
    const until = (x: AsmC64, holds: () => boolean) => { let left = 2_000_000; while (!holds() && left-- > 0) x.step(); expect(holds()).toBe(true); };
    const b = mk2();
    expect([b.canOutBack, b.outBack(), b.overBack()]).toEqual([false, 0, 0]);
    b.keepPast(true);
    runTo(b, sec(0.3));
    // after sub returned (its RTS the instruction run last): Over backwards is at the JSR, all of sub gone back over
    until(b, () => b.cpu.pc === 0xc006 && b.cpu.lastOp === 0x60);
    const n = b.m.icount;
    expect(b.overBack()).toBe(7);
    expect(b.cpu.pc).toBe(0xc003);
    expect(same(straight(n - 7), b)).toBe(null);
    // (an instruction that is no return: a step back)
    expect(b.overBack()).toBe(1);
    expect(b.cpu.pc).toBe(0xc000);
    // in the main line no routine was called: no way out backwards
    expect([b.calledAt, b.canOutBack, b.outBack()]).toEqual([null, false, 0]);
    // into inner: Out backwards is at its JSR in sub, and again at sub's in the main line
    until(b, () => b.cpu.pc === 0xc014);
    const inInner = b.m.icount;
    expect(b.canOutBack).toBe(true);
    expect(b.outBack()).toBe(2);
    expect(b.cpu.pc).toBe(0xc00d);
    expect(same(straight(inInner - 2), b)).toBe(null);
    expect(b.outBack()).toBe(2);
    expect(b.cpu.pc).toBe(0xc003);
    expect(same(straight(inInner - 4), b)).toBe(null);
    expect(b.canOutBack).toBe(false);
    // in the interrupt's routine: Out backwards is at the instruction it was taken after, and a step takes it again
    until(b, () => b.cpu.pc >= 0xe000 && b.calledAt != null);
    until(b, () => b.cpu.pc === 0xea31);
    const inIrq = b.m.icount, taken = b.calledAt!;
    expect(b.outBack()).toBe(inIrq - taken);
    expect(b.cpu.pc).toBeLessThan(0xc016);
    expect(b.cpu.pc).toBeGreaterThanOrEqual(0xc000);
    expect(same(straight(taken), b)).toBe(null);
    b.step();
    expect(b.cpu.pc).toBe(0xff48);
    // after the interrupt returned (its RTI run last): Over backwards is there too, all of the interrupt gone back over
    until(b, () => b.cpu.lastOp === 0x40 && b.cpu.pc < 0xd000);
    const after = b.m.icount;
    expect(b.overBack()).toBe(after - taken);
    expect(same(straight(taken), b)).toBe(null);
  }, 120_000);

  it('does again a disk changed, a byte and a register set by hand, at the instruction each was done at', () => {
    const disk2 = diskOf([{ name: 'OTHER', size: 300 }], '02');
    const events: Event[] = [
      [sec(1), m => { m.media!.name(disk2, 'two.d64'); expect(m.changeDisk(disk2)).toBe(true); }],
      [sec(1.4), m => m.poke(0xc100, 0x42)],
      [sec(1.8), m => m.setReg('x', 0x55)],
    ];
    const a = mk(), b = mk();
    b.keepPast(true);
    play(a, events, sec(3)); play(b, events, sec(3));
    expect(same(a, b)).toBe(null);
    b.goTo(sec(0.6));
    expect(b.diskIn).toBe(disk);
    expect(b.m.ram[0xc100]).not.toBe(0x42);
    expect(b.timeline()!.changes).toHaveLength(1);
    expect(b.media!.timeline().changes).toHaveLength(0);
    runTo(b, sec(3));
    expect(b.diskIn).toBe(disk2);
    expect(b.m.ram[0xc100]).toBe(0x42);
    expect(same(a, b)).toBe(null);
    expect(b.media!.timeline().changes).toEqual(a.media!.timeline().changes);
    // a step back to the instruction a register was set at: the machine as it stood there, the register with its value
    const c = mk();
    c.keepPast(true);
    runTo(c, sec(1));
    c.setReg('x', 0x77);
    const n = c.m.icount;
    for (let i = 0; i < 3; i++) c.step();
    expect(c.stepBack(3)).toBe(3);
    expect([c.m.icount, c.cpu.x]).toEqual([n, 0x77]);
    expect(c.stepBack(1)).toBe(1);
    c.step();
    expect([c.m.icount, c.cpu.x]).toEqual([n, 0x77]);
  }, 120_000);

  it('is a fast loader half way through a byte: the drive\'s own code, the C64\'s, the bits between them', () => {
    const d = DiskEdit.format('d64', 'MEDIA', '01');
    d.add('FIRST', Uint8Array.from({ length: 102 }, (_, i) => (i === 1 ? 0x20 : i)));
    d.add('FAST', Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff)));
    const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
    const fc = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector) }, 'main.asm', 'kickass');
    expect(fc.problems).toEqual([]);
    const done = [...fc.check.labels].find(([, n]) => n === 'done')![0];
    const mkf = () => new AsmC64(fc, { roms: roms!, disk: d.bytes });
    const b = mkf();
    b.keepPast(true);
    expect(b.runUntil(x => x.cpu.pc === done, 60_000_000)).toBe('stopped');
    const t = b.timeline()!, mem = t.mems[0];
    expect(mem).toMatchObject({ from: 0x4000, upto: 0x4000 + 1000 });
    const end = b.cycles, half = Math.round((mem.at + mem.to) / 2);
    const at = b.goTo(half)!;
    // half of the file is in memory, the rest not yet; the drive has its own code at $0500 and the motor on
    expect(b.m.ram[0x4000]).toBe(3);
    expect(b.m.ram[0x4000 + 999]).not.toBe((999 * 7 + 3) & 0xff);
    expect([b.m.drive!.ram[0x500], b.m.drive!.motorOn]).toEqual([0x78, true]);
    const s = mkf();
    runTo(s, half);
    expect(at).toBe(s.cycles);
    expect(same(s, b)).toBe(null);
    // and on to the end again: the whole file
    expect(b.goTo(end)).toBe(end);
    expect(b.past!.back).toBe(false);
    expect(b.m.ram[0x4000 + 999]).toBe((999 * 7 + 3) & 0xff);
    expect(b.cpu.pc).toBe(done);
  }, 120_000);

  it('is a tape half way through a file: the datasette where it stood, the KERNAL reading it', () => {
    const tap = makeTap({ files: [{ name: 'TAPED', data: Uint8Array.from({ length: 64 }, (_, i) => i), load: 0x3000 }] });
    const tc = checkAsm({ 'main.asm': loadFrom('TAPED', 1) }, 'main.asm', 'kickass');
    const mkt = () => new AsmC64(tc, { roms: roms!, tape: { tap } });
    const b = mkt();
    b.keepPast(true);
    runTo(b, sec(14));
    const pos = b.tapeAt!.pos;
    expect(pos).toBeGreaterThan(1000);
    const at = b.goTo(sec(9.3))!;
    expect(b.tapeAt!.pos).toBeLessThan(pos);
    const s = mkt();
    runTo(s, sec(9.3));
    expect(at).toBe(s.cycles);
    expect(b.tapeAt).toEqual(s.tapeAt);
    expect(same(s, b)).toBe(null);
  }, 120_000);

  it('keeps its states within a budget: further apart, then the oldest let go', () => {
    const b = mk();
    b.keepPast(true);
    runTo(b, sec(4));
    const full = b.past!.bytes, kept = b.past!.kept;
    expect(kept).toBeGreaterThanOrEqual(8);
    // a budget of what it has now: over it, every other one goes (the first and the last stay)
    b.past!.budget = full;
    runTo(b, sec(6));
    expect(b.past!.kept).toBeLessThan(kept + 4);
    expect(b.past!.bytes).toBeLessThanOrEqual(full);
    expect(b.timeline()!.back).toBe(0);
    const mid = b.goTo(sec(2.3))!;
    const s = mk();
    runTo(s, sec(2.3));
    expect(mid).toBe(s.cycles);
    expect(same(s, b)).toBe(null);
    // far too small a budget: the states are eight seconds apart at the most, then the oldest go, and the run can be
    // set back less far
    b.goTo(sec(6));
    b.past!.budget = 1;
    runTo(b, sec(11));
    expect(b.past!.kept).toBe(2);
    expect(b.timeline()!.back).toBeGreaterThan(0);
    // (going back keeps where the run has got to, and with it the oldest goes again)
    const at = b.goTo(0)!, from = b.timeline()!.back!;
    expect(from).toBeGreaterThan(sec(6));
    expect([at, b.cycles]).toEqual([from, from]);
  }, 120_000);

  it('is off until asked for, and lets go of what it kept when turned off', () => {
    const b = mk();
    expect(b.goTo(0)).toBe(null);
    expect(b.timeline()!.back).toBeUndefined();
    b.keepPast(true);
    runTo(b, sec(2));
    const at = b.goTo(sec(1))!;
    expect(b.timeline()!.now).toBeGreaterThan(at);
    // turned off while set back: the machine stays where it is, the timeline is its own from there
    b.keepPast(false);
    expect(b.past).toBe(null);
    const t = b.timeline()!;
    expect([t.now, t.at, t.back]).toEqual([at, undefined, undefined]);
    expect(b.goTo(0)).toBe(null);
    // turned on in the middle of a run: back to there at the most
    b.keepPast(true);
    runTo(b, sec(1.5));
    expect(b.timeline()!.back).toBe(at);
    expect(b.goTo(0)).toBe(at);
  }, 120_000);
});
