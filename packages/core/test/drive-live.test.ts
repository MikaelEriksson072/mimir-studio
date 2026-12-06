import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64 } from '../src/c64/d64';
import { busLineText, driveLiveLines, driveNow, drivePeek, liveSpan } from '../src/c64/drive-live';
import { findC64Roms } from '../src/node';
import { fastLoader } from './helpers/fast-loader';

const roms = findC64Roms();

/** a disk with FAST (1000 bytes at $4000), the fast loader for it at $c000, and the whole C64 with both */
function loaderRun() {
  const bytes = Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff));
  const d = DiskEdit.format('d64', 'LIVE', '01');
  d.add('FAST', bytes);
  const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
  const c = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector) }, 'main.asm', 'kickass');
  expect(c.problems).toEqual([]);
  const done = [...c.check.labels].find(([, n]) => n === 'done')![0];
  return { m: new AsmC64(c, { roms: roms!, disk: d.bytes }), done, bytes };
}

describe('the addresses shown around a PC', () => {
  it('are the page before its page and two after, the same for every PC of a page', () => {
    expect(liveSpan(0x0512)).toEqual({ from: 0x0400, to: 0x0800 });
    expect(liveSpan(0x05ff)).toEqual(liveSpan(0x0500));
    expect(liveSpan(0x0042)).toEqual({ from: 0, to: 0x300 });
    expect(liveSpan(0xfff0)).toEqual({ from: 0xfe00, to: 0x10000 });
  });
});

describe('a serial bus line in words', () => {
  it('says who pulls it low', () => {
    expect(busLineText({ low: false, c64: false, drive: false })).toBe('high');
    expect(busLineText({ low: true, c64: true, drive: false })).toBe('low (C64)');
    expect(busLineText({ low: true, c64: false, drive: true })).toBe('low (drive)');
    expect(busLineText({ low: true, c64: true, drive: true })).toBe('low (C64 + drive)');
  });
});

describe.skipIf(!roms?.drive)('the 1541 followed beside the whole C64', () => {
  it('stands in the DOS\'s idle loop before the program asks it for anything, its lines the DOS ROM\'s', () => {
    const { m } = loaderRun();
    const d = m.driveCaughtUp()!;
    expect(d.ran).not.toBeNull();
    // (nothing is asked of the drive yet, the program's first instruction is next: the DOS waits in its idle loop)
    const now = driveNow(m.driveCaughtUp()!);
    expect(now.part).toBe('idle');
    expect(now.where).toBe('the DOS\'s idle loop');
    expect(now.disk).toBe(true);
    expect(now.track).toBeGreaterThanOrEqual(17);
    expect(now.track).toBeLessThanOrEqual(19);
    expect(now.jammed).toBe(false);
    const lines = driveLiveLines(d);
    const at = lines.find(l => l.a === now.pc)!;
    expect(at).toMatchObject({ data: false });
    // (what the idle loop ran in this time is marked as run, with how often)
    expect(lines.some(l => l.ran && l.times > 1)).toBe(true);
    expect(lines.every(l => l.a >= 0xea00 && l.a < 0xef00)).toBe(true);
    // (the routines of the DOS it calls are named as the ROM's)
    expect(lines.some(l => l.note?.startsWith('1541 ROM: '))).toBe(true);
    // the ROM reads as it is, a VIA's register as 0, the RAM's mirror as the RAM
    expect(drivePeek(d, 0xfffc)).toBe(d.rom[0x3ffc]);
    expect(drivePeek(d, 0x1800)).toBe(0);
    d.ram[0x303] = 0x5a;
    expect(drivePeek(d, 0x2303)).toBe(0x5a);
  });

  it('is caught up with the C64 at each instruction: its own code at $0500 as it sends the file, the bus\'s register named', () => {
    const { m, done, bytes } = loaderRun();
    // on until the drive's CPU is in its own code (the M-E ran it), an instruction of the C64's at a time
    let steps = 0;
    while (steps < 40_000_000 && (m.driveCaughtUp()!.cpu.pc >= 0x1800 || m.driveCaughtUp()!.cpu.pc < 0x0500)) { m.step(); steps++; }
    const d = m.driveCaughtUp()!;
    let now = driveNow(d);
    expect(now.part).toBe('own');
    expect(now.pc).toBeGreaterThanOrEqual(0x500);
    expect(now.pc).toBeLessThan(0x600);
    // its lines: from the page before its code, the instruction at $0500 the code's first, the one at the PC there
    let lines = driveLiveLines(d);
    expect(lines[0].a).toBe(0x400);
    expect(lines.find(l => l.a === 0x500)).toMatchObject({ text: 'sei', ran: true, times: 1, data: false });
    expect(lines.find(l => l.a === now.pc)).toMatchObject({ data: false });
    // the drive is no further than the C64: a step of the C64's moves it on a few of its own cycles
    const before = d.cycles;
    m.step();
    m.driveCaughtUp();
    expect(d.cycles - before).toBeLessThanOrEqual(10);
    // on while it sends: the loop that waits for CLK reads VIA 1's port B, and ran the most
    m.runUntil(x => x.m.ram[0x4000 + 300] === bytes[2 + 300], 60_000_000);
    m.driveCaughtUp();
    now = driveNow(d);
    expect(now.part).toBe('own');
    expect(now.motor).toBe(true);
    lines = driveLiveLines(d);
    const hot = lines.reduce((a, b) => (b.times > a.times ? b : a));
    expect(hot.times).toBeGreaterThan(1000);
    const reads = lines.filter(l => l.text === 'lda $1800' || l.text === 'bit $1800');
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every(l => l.note === 'VIA1_PB: serial bus')).toBe(true);
    expect(lines.filter(l => l.text === 'sta $1800').some(l => l.ran)).toBe(true);
    // the bus as it stands: each line's level is what the two sides make it
    for (const l of [now.atn, now.clk, now.data]) expect(l.low).toBe(l.c64 || l.drive);
    // catching the drive up at every instruction changed nothing of the run: the file is in as the loader puts it
    expect(m.runUntil(x => x.cpu.pc === done, 80_000_000)).toBe('stopped');
    expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
  });

  it('goes back with the whole C64: a step back puts the drive\'s counts back too', () => {
    const { m } = loaderRun();
    m.keepPast(true);
    let steps = 0;
    while (steps < 40_000_000 && (m.driveCaughtUp()!.cpu.pc >= 0x1800 || m.driveCaughtUp()!.cpu.pc < 0x0500)) { m.step(); steps++; }
    for (let i = 0; i < 2000; i++) m.step();
    const d = m.driveCaughtUp()!, total = () => d.ran!.times.subarray(0x500, 0x600).reduce((a, b) => a + b, 0);
    const then = total();
    for (let i = 0; i < 500; i++) m.step();
    m.driveCaughtUp();
    expect(total()).toBeGreaterThan(then);
    expect(m.stepBack(500)).toBe(500);
    m.driveCaughtUp();
    expect(total()).toBe(then);
  });
});
