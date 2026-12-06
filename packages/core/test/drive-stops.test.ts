import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64 } from '../src/c64/d64';
import { findC64Roms } from '../src/node';
import { createProject, deserializeProject, serializeProject } from '../src';
import { fastLoader } from './helpers/fast-loader';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

/** the fast loader's drive code (test/helpers/fast-loader.ts, at $0500): its first instruction, the read of the bus in
 *  the loop that waits for the C64 to turn CLK over, the first instruction after it saw CLK turned, and the write of
 *  a bit to the bus */
const DSTART = 0x0500, DBIT = 0x052d, SEEN = 0x0536, SEND = 0x053e;

/** a disk with FAST (1000 bytes at $4000), the fast loader for it at $c000, and the whole C64 with both */
function loaderRun() {
  const bytes = Uint8Array.from({ length: 1002 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : ((i - 2) * 7 + 3) & 0xff));
  const d = DiskEdit.format('d64', 'STOPS', '01');
  d.add('FAST', bytes);
  const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
  const c = checkAsm({ 'main.asm': fastLoader(fast.track, fast.sector) }, 'main.asm', 'kickass');
  expect(c.problems).toEqual([]);
  const done = [...c.check.labels].find(([, n]) => n === 'done')![0];
  return { m: new AsmC64(c, { roms: roms!, disk: d.bytes }), done, bytes };
}

/** the run to the loader's end with no stop: the C64's cycles it takes */
function plainRun(): number {
  const { m, done } = loaderRun();
  expect(m.runUntil(x => x.cpu.pc === done, 200_000_000)).toBe('stopped');
  return m.cycles;
}

describe('breakpoints in the drive\'s code', () => {
  it('are kept in the project file, sorted, each once, the drive\'s 64 KB only', () => {
    const prg = fromSource('p.prg', '.pc = $c000\n rts\n');
    const project = { ...createProject({ name: 'p', files: [prg] }), driveBreaks: [0x0500, 0xebe7] };
    const saved = JSON.parse(JSON.stringify(serializeProject(project)));
    expect(saved.driveBreaks).toEqual([0x0500, 0xebe7]);
    expect(deserializeProject(saved).driveBreaks).toEqual([0x0500, 0xebe7]);
    expect(deserializeProject({ ...saved, driveBreaks: [0xebe7, 0x0500, 0x0500, 0x10000, -1, 1.5] }).driveBreaks).toEqual([0x0500, 0xebe7]);
    expect(serializeProject(createProject({ name: 'p', files: [prg] }))).not.toHaveProperty('driveBreaks');
  });
});

describe.skipIf(!roms?.drive)('stops in the drive\'s code, in the whole C64', () => {
  it('holds the drive before the instruction at a stop, in the DOS ROM and in the code a loader sent it, and the C64 before its own', () => {
    const { m, done, bytes } = loaderRun();
    // (the past kept, as a debugger keeps it: the drive stands at a stop it got to in the middle of the C64's
    // instruction too, as the M-E that starts the loader's code)
    m.keepPast(true);
    const d = m.m.drive!;
    expect(m.driveHit).toBeNull();
    // the DOS's idle loop: the drive gets there at once, and the C64 runs nothing more
    m.setDriveStops([0xebe7]);
    const n0 = m.instructions;
    expect(m.runUntil(null, 1_000_000)).toBe('stopped');
    expect(m.driveHit).toEqual({ pc: 0xebe7, late: 0 });
    expect(d.cpu.pc).toBe(0xebe7);
    expect(m.instructions - n0).toBeLessThan(20_000);
    // the loader's own code: not run yet as the drive stands at its first instruction
    m.setDriveStops([DSTART]);
    expect(m.runUntil(null, 200_000_000)).toBe('stopped');
    expect(m.driveHit).toEqual({ pc: DSTART, late: 0 });
    expect(d.cpu.pc).toBe(DSTART);
    expect(d.ran!.times[DSTART]).toBe(0);
    // caught up with the C64 as a debugger does at a stop, it stays there
    m.driveCaughtUp();
    expect(d.cpu.pc).toBe(DSTART);
    expect(d.ran!.times[DSTART]).toBe(0);
    // a step of the C64's lets it go: the instruction it was held at runs, once
    const at = m.instructions;
    m.step();
    expect(m.driveHit).toBeNull();
    expect(m.instructions).toBe(at + 1);
    m.driveCaughtUp();
    expect(d.ran!.times[DSTART]).toBe(1);
    // no stops: the run goes on to its end, the file in memory as the loader puts it
    m.setDriveStops([]);
    expect(m.runUntil(x => x.cpu.pc === done, 200_000_000)).toBe('stopped');
    expect(m.driveHit).toBeNull();
    expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
  });

  it('holds it at every pass of a loop the two sides talk in, with the past kept, and the run is the one it was', () => {
    const plain = plainRun();
    for (const stop of [DBIT, SEEN, SEND]) {
      const { m, done, bytes } = loaderRun();
      m.keepPast(true);
      const d = m.m.drive!;
      m.setDriveStops([stop]);
      // each time the drive gets there it stands before the instruction, which has run once for each time before:
      // none was passed, also where the C64 was in the middle of a read or a write of the bus
      for (let hit = 0; hit < 400; hit++) {
        expect(m.runUntil(null, 200_000_000)).toBe('stopped');
        expect(m.driveHit).toEqual({ pc: stop, late: 0 });
        expect(d.cpu.pc).toBe(stop);
        expect(d.ran!.times[stop]).toBe(hit);
        // (caught up with the C64 as a debugger does at a stop, it stays there)
        m.driveCaughtUp();
        expect(d.cpu.pc).toBe(stop);
        expect(d.ran!.times[stop]).toBe(hit);
      }
      m.setDriveStops([]);
      expect(m.runUntil(x => x.cpu.pc === done, 200_000_000)).toBe('stopped');
      expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
      // the stops moved nothing in time: the loader ends at the cycle it ends at with none
      expect(m.cycles).toBe(plain);
    }
  });

  it('with no past kept, says a stop late where the C64 needed the drive on the bus, and the run is still the one it was', () => {
    const plain = plainRun();
    const { m, done, bytes } = loaderRun();
    const d = m.m.drive!;
    m.setDriveStops([DBIT]);
    let exact = 0, late = 0;
    for (let hit = 0; hit < 600; hit++) {
      expect(m.runUntil(null, 200_000_000)).toBe('stopped');
      const h = m.driveHit!;
      expect(h.pc).toBe(DBIT);
      if (h.late) { late++; expect(h.late).toBeLessThan(64); expect(d.ran!.times[DBIT]).toBeGreaterThan(0); }
      else { exact++; expect(d.cpu.pc).toBe(DBIT); }
    }
    expect(exact).toBeGreaterThan(0);
    // (the C64 writes CLK while the drive is in this loop: some of its passes are in the middle of that write)
    expect(late).toBeGreaterThan(0);
    m.setDriveStops([]);
    expect(m.runUntil(x => x.cpu.pc === done, 200_000_000)).toBe('stopped');
    expect([...m.m.ram.subarray(0x4000, 0x4000 + 1000)]).toEqual([...bytes.subarray(2)]);
    expect(m.cycles).toBe(plain);
  });

  it('is left as it is by a step back, which no stop holds: the run made again stops where it stopped', () => {
    const { m } = loaderRun();
    m.keepPast(true);
    const d = m.m.drive!;
    m.setDriveStops([SEEN]);
    for (let hit = 0; hit < 20; hit++) expect(m.runUntil(null, 200_000_000)).toBe('stopped');
    const c64 = m.m.cycles, drive = d.cycles, n = m.instructions, times = d.ran!.times[SEEN];
    expect(m.driveHit).toEqual({ pc: SEEN, late: 0 });
    // back over stops the drive passed on the way here: the count is the steps asked for
    expect(m.stepBack(300)).toBe(300);
    expect(m.instructions).toBe(n - 300);
    expect(m.driveHit).toBeNull();
    expect(d.ran!.times[SEEN]).toBeLessThan(times);
    // on again: the stops are still set, and the twentieth is met where it was met
    let last = 0;
    while (d.ran!.times[SEEN] < times || !m.driveHit) { expect(m.runUntil(null, 200_000_000)).toBe('stopped'); if (++last > 100) break; }
    expect(m.driveHit).toEqual({ pc: SEEN, late: 0 });
    expect(d.ran!.times[SEEN]).toBe(times);
    expect(m.m.cycles).toBe(c64);
    expect(d.cycles).toBe(drive);
    expect(m.instructions).toBe(n);
  });
});
