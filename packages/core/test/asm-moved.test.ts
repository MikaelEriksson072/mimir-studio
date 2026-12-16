import { describe, expect, it } from 'vitest';
import { AsmC64 } from '../src/asm-c64';
import { asmDriveCode, asmRunLineAt, asmRunOf, checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64 } from '../src/c64/d64';
import { driveLiveLines } from '../src/c64/drive-live';
import { findC64Roms } from '../src/node';
import { fastLoader } from './helpers/fast-loader';

const roms = findC64Roms();

const KICK = `* = $c000
  lda #1
drive:
.pseudopc $0500 {
dstart:
  inc $0300
  jmp dstart
}
copy:
.pseudopc $0340 {
  rts
}
  rts
`;

describe('code a .pseudopc or .logical block puts elsewhere than it runs (the drive\'s code in the Assembler\'s debugger)', () => {
  it('Kick Assembler: the runs of such bytes, where each byte runs, and an instruction\'s line by where it runs and its bytes', () => {
    const c = checkAsm({ 'main.asm': KICK }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    expect(c.asm.moved).toEqual([{ at: 0xc002, run: 0x0500, len: 6 }, { at: 0xc008, run: 0x0340, len: 1 }]);
    expect(asmRunOf(c, 0xc002)).toBe(0x0500);
    expect(asmRunOf(c, 0xc005)).toBe(0x0503);
    expect(asmRunOf(c, 0xc008)).toBe(0x0340);
    // (bytes that run where they are)
    expect(asmRunOf(c, 0xc000)).toBeNull();
    expect(asmRunOf(c, 0xc009)).toBeNull();
    expect(asmRunLineAt(c, 0x0500, [0xee, 0x00, 0x03])).toEqual({ file: 'main.asm', line: 6, at: 0xc002 });
    expect(asmRunLineAt(c, 0x0503, [0x4c, 0x00, 0x05])).toEqual({ file: 'main.asm', line: 7, at: 0xc005 });
    // (other bytes there: the drive got its code from elsewhere, or it was written over)
    expect(asmRunLineAt(c, 0x0500, [0xce, 0x00, 0x03])).toBeNull();
    // (not the first byte of an instruction, nor an address no block runs at)
    expect(asmRunLineAt(c, 0x0501, [0x00, 0x03])).toBeNull();
    expect(asmRunLineAt(c, 0x0600, [0xee, 0x00, 0x03])).toBeNull();
  });

  it('tells two blocks that run at the same address apart by their bytes (a loader\'s stages)', () => {
    const c = checkAsm({ 'main.asm': `* = $c000
.pseudopc $0500 {
  inc $0300
}
.pseudopc $0500 {
  dec $0300
}
` }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    expect(c.asm.moved).toEqual([{ at: 0xc000, run: 0x0500, len: 3 }, { at: 0xc003, run: 0x0500, len: 3 }]);
    expect(asmRunLineAt(c, 0x0500, [0xee, 0x00, 0x03])?.line).toBe(3);
    expect(asmRunLineAt(c, 0x0500, [0xce, 0x00, 0x03])?.line).toBe(6);
  });

  it('64tass: .logical … .here, in an imported file too', () => {
    const c = checkAsm({
      'main.asm': `* = $c000
  lda #1
  .include "drive.asm"
`,
      'drive.asm': `  .logical $0500
dstart  inc $0300
  jmp dstart
  .here
`,
    }, 'main.asm', '64tass');
    expect(c.problems).toEqual([]);
    expect(c.asm.moved).toEqual([{ at: 0xc002, run: 0x0500, len: 6 }]);
    expect(asmRunLineAt(c, 0x0503, [0x4c, 0x00, 0x05])).toEqual({ file: 'drive.asm', line: 3, at: 0xc005 });
  });

  it('has none when no block moves code', () => {
    const c = checkAsm({ 'main.asm': '* = $c000\n  inc $d020\n  rts\n' }, 'main.asm', 'kickass');
    expect(c.asm.moved).toBeUndefined();
    expect(asmRunLineAt(c, 0xc000, [0xee, 0x20, 0xd0])).toBeNull();
  });

  it('the program\'s drive code as it is built: the blocks that run in the 1541\'s RAM, a row per statement with where it runs, its bytes and its line', () => {
    const c = checkAsm({ 'main.asm': KICK }, 'main.asm', 'kickass');
    const blocks = asmDriveCode(c);
    expect(blocks.map(b => [b.run, b.at, b.len])).toEqual([[0x0500, 0xc002, 6], [0x0340, 0xc008, 1]]);
    expect(blocks[0].rows).toEqual([
      { run: 0x0500, at: 0xc002, bytes: [0xee, 0x00, 0x03], file: 'main.asm', line: 6, code: true },
      { run: 0x0503, at: 0xc005, bytes: [0x4c, 0x00, 0x05], file: 'main.asm', line: 7, code: true },
    ]);
    expect(blocks[1].rows).toEqual([{ run: 0x0340, at: 0xc008, bytes: [0x60], file: 'main.asm', line: 11, code: true }]);
    // (a block that runs at the end given or above is not the drive's: code copied to its place in the C64)
    expect(asmDriveCode(c, 0x0400).map(b => b.run)).toEqual([0x0340]);
    expect(asmDriveCode(checkAsm({ 'main.asm': '* = $c000\n  inc $d020\n' }, 'main.asm', 'kickass'))).toEqual([]);
  });

  it('a row per statement: data with all its bytes, a line a loop writes again a row each time, a macro\'s statements on the line that calls it', () => {
    const c = checkAsm({ 'main.asm': `* = $c000
.macro Two() {
  nop
  nop
}
.pseudopc $0600 {
  .byte 1, 2, 3
  .for (var i = 0; i < 2; i++) { inc $0300 }
  Two()
}
` }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const rows = asmDriveCode(c)[0].rows;
    expect(rows.map(r => [r.run, r.bytes.length, r.line, r.code])).toEqual([
      [0x0600, 3, 7, false], [0x0603, 3, 8, true], [0x0606, 3, 8, true], [0x0609, 1, 9, true], [0x060a, 1, 9, true],
    ]);
    expect(rows[0].bytes).toEqual([1, 2, 3]);
  });

  it('64tass: two stages sent to the same address are two blocks', () => {
    const c = checkAsm({ 'main.asm': `* = $c000
  .logical $0500
stage1  inc $0300
  .here
  .logical $0500
stage2  dec $0300
  rts
  .here
` }, 'main.asm', '64tass');
    expect(c.problems).toEqual([]);
    const b = asmDriveCode(c);
    expect(b.map(x => [x.run, x.at, x.rows.map(r => r.line)])).toEqual([[0x0500, 0xc000, [3]], [0x0500, 0xc003, [6, 7]]]);
  });
});

describe.skipIf(!roms?.drive)('the drive\'s code in the whole C64 by its lines in the sources', () => {
  /** a disk with FAST, and the whole C64 with the fast loader that sends its drive code to $0500 */
  function loaderRun() {
    const d = DiskEdit.format('d64', 'MOVED', '01');
    d.add('FAST', Uint8Array.from({ length: 802 }, (_, i) => (i === 0 ? 0x00 : i === 1 ? 0x40 : i & 0xff)));
    const fast = parseD64(d.bytes).files.find(x => x.name === 'FAST')!;
    const text = fastLoader(fast.track, fast.sector);
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    return { m: new AsmC64(c, { roms: roms!, disk: d.bytes }), c, lines: text.split('\n') };
  }

  it('finds the line of the instruction the drive\'s PC is at in its own code, and none once the code is written over', () => {
    const { m, c, lines } = loaderRun();
    let steps = 0;
    while (steps < 40_000_000 && (m.driveCaughtUp()!.cpu.pc >= 0x1800 || m.driveCaughtUp()!.cpu.pc < 0x0500)) { m.step(); steps++; }
    const d = m.driveCaughtUp()!, pc = d.cpu.pc;
    const row = driveLiveLines(d).find(l => l.a === pc)!;
    const at = asmRunLineAt(c, pc, row.bytes)!;
    expect(at.file).toBe('main.asm');
    // (a line of the drive's code: after .pseudopc $0500 { and before its })
    const open = lines.findIndex(l => l.startsWith('.pseudopc $0500')) + 1, close = lines.indexOf('}', open) + 1;
    expect(at.line).toBeGreaterThan(open);
    expect(at.line).toBeLessThan(close);
    expect(asmRunOf(c, at.at)).toBe(pc);
    // every instruction of the drive's code the column shows is at a line of it
    const own = driveLiveLines(d).filter(l => !l.data && l.a >= 0x0500 && l.a < 0x0500 + c.asm.moved![0].len);
    expect(own.length).toBeGreaterThan(20);
    expect(own.every(l => { const x = asmRunLineAt(c, l.a, l.bytes); return !!x && x.line > open && x.line < close; })).toBe(true);
    // written over by hand (the debugger's edit): that instruction is at no line any more
    expect(m.drivePoke(pc, 0xea)).toBe(true);
    expect(d.ram[pc & 0x7ff]).toBe(0xea);
    const now = driveLiveLines(d).find(l => l.a === pc)!;
    expect(asmRunLineAt(c, pc, now.bytes)).toBeNull();
    // (not the drive's RAM: its VIAs, its ROM)
    expect(m.drivePoke(0x1800, 0)).toBe(false);
    expect(m.drivePoke(0xc000, 0)).toBe(false);
  });

  it('keeps a byte written into the drive\'s RAM by hand for going back in time: gone before it, there again after it', () => {
    const { m } = loaderRun();
    m.keepPast(true);
    for (let i = 0; i < 20_000; i++) m.step();
    const d = m.driveCaughtUp()!, was = d.ram[0x0400], t0 = m.cycles;
    expect(was).not.toBe(0x5a);
    expect(m.drivePoke(0x0400, 0x5a)).toBe(true);
    for (let i = 0; i < 20_000; i++) m.step();
    const t1 = m.cycles;
    expect(m.driveCaughtUp()!.ram[0x0400]).toBe(0x5a);
    // back before the byte was written: the drive's RAM as it was
    m.goTo(t0 - 5_000);
    expect(m.cycles).toBeLessThan(t0);
    expect(m.driveCaughtUp()!.ram[0x0400]).toBe(was);
    // and on past it again: written again where it was
    m.goTo(t1);
    expect(m.driveCaughtUp()!.ram[0x0400]).toBe(0x5a);
  });
});
