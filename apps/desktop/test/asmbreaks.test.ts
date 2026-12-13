/* The list of breakpoints of an Assembler project (lib/asmbreaks.ts): its rows from the breakpoints on lines, the
 * watchpoints and the watched squares, and a breakpoint typed into the list. */
import { describe, expect, it } from 'vitest';
import { asmWatchRows, type AsmWatchpoint } from '@mimir/core';
import { asmBreakKey, asmBreakPlace, asmBreakRows, asmWatchSpan, parseAsmBreakPlace, type AsmLineBreak } from '../src/lib/asmbreaks';

const names = new Map<string, number>([['score', 0x0900], ['table', 0x0a00]]);
const watch: AsmWatchpoint[] = [
  { at: 'score', on: 'change', when: 'value > old', name: 'The score' },
  { at: 'table', len: 16, on: 'write', off: true },
  { at: 'lives', on: 'write' },
  { at: '$d020', on: 'none', off: true },
];
const breaks: AsmLineBreak[] = [
  { file: 'src/irq.asm', line: 40, info: { off: true }, addr: 0x0900 },
  { file: 'main.asm', line: 12, info: { name: 'The loop', when: 'x == 3', every: 2 }, addr: 0x0810 },
  { file: 'main.asm', line: 3, info: undefined, addr: null },
];

describe('the rows of an Assembler project\'s list of breakpoints', () => {
  const { rows, src } = asmBreakRows({ breaks, watch: asmWatchRows(watch, names), screens: [{ x: 40, y: 43, on: 'write', name: 'Ship', off: true }, { x: 32, y: 35, on: 'none', off: true }] });
  it('has the breakpoints by file and line, then the watchpoints in their order, then the squares', () => {
    expect(rows.map(r => [r.kind, r.key, r.addr, r.end, r.name, r.off])).toEqual([
      ['code', 'lmain.asm:3', -1, 0, '', false],
      ['code', 'lmain.asm:12', 0x0810, 0x0811, 'The loop', false],
      ['code', 'lsrc/irq.asm:40', 0x0900, 0x0901, '', true],
      ['access', 'a2304-2305', 0x0900, 0x0901, 'The score', false],
      ['access', 'a2560-2576', 0x0a00, 0x0a10, '', true],
      ['access', 'w?lives,1', -1, 0, '', false],
      ['access', 'a53280-53281', 0xd020, 0xd021, '', false],
      ['screen', 's40-43', 0, 0, 'Ship', true],
      ['screen', 's32-35', 0, 0, '', false],
    ]);
  });
  it('has each one\'s condition, what of a watchpoint stops the run, and none of either on one that never stops', () => {
    expect(rows[1].cond).toEqual({ when: 'x == 3', every: 2 });
    expect(rows[0].cond).toBeNull();
    expect(rows[3]).toMatchObject({ on: 'change', cond: { when: 'value > old' } });
    expect(rows[6]).toMatchObject({ on: 'none', cond: null, off: false });
    expect(rows[7].shot).toBe('write');
    expect(rows[8]).toMatchObject({ shot: 'none', off: false });
  });
  it('says what each row is a row of', () => {
    expect(src.get(asmBreakKey('main.asm', 12))).toEqual({ t: 'line', file: 'main.asm', line: 12 });
    expect(src.get('a2560-2576')).toEqual({ t: 'watch', i: 1 });
    expect(src.get('w?lives,1')).toEqual({ t: 'watch', i: 2 });
    expect(src.get('s40-43')).toEqual({ t: 'screen', x: 40, y: 43 });
    expect(src.size).toBe(rows.length);
  });
  it('writes a watchpoint as its place is kept, and a breakpoint as its file and line', () => {
    const w = asmWatchRows(watch, names);
    expect(asmWatchSpan(w, 'a2304-2305')).toBe('score');
    expect(asmWatchSpan(w, 'a2560-2576')).toBe('table,16');
    expect(asmWatchSpan(w, 'w?lives,1')).toBe('lives');
    expect(asmWatchSpan(w, 'a1-2')).toBeNull();
    expect(asmBreakPlace({ file: 'src/irq.asm', line: 40 })).toBe('src/irq.asm:40');
  });
});

describe('a breakpoint typed into the list', () => {
  const files = ['main.asm', 'src/irq.asm', 'src/Sound.asm', 'lib/irq.asm'];
  const label = (n: string) => (n === 'loop' ? { file: 'main.asm', line: 12 } : n === 'CHROUT' ? null : undefined);
  it('is a file and a line, the file by its path or by its name when only one has it', () => {
    expect(parseAsmBreakPlace('main.asm:12', files, label)).toEqual({ file: 'main.asm', line: 12 });
    expect(parseAsmBreakPlace(' src/irq.asm : 40 ', files, label)).toEqual({ file: 'src/irq.asm', line: 40 });
    expect(parseAsmBreakPlace('src\\irq.asm 40', files, label)).toEqual({ file: 'src/irq.asm', line: 40 });
    expect(parseAsmBreakPlace('sound.asm:7', files, label)).toEqual({ file: 'src/Sound.asm', line: 7 });
    expect(parseAsmBreakPlace('MAIN.ASM:1', files, label)).toEqual({ file: 'main.asm', line: 1 });
  });
  it('or a label of the program, on the line it is at', () => {
    expect(parseAsmBreakPlace('loop', files, label)).toEqual({ file: 'main.asm', line: 12 });
  });
  it('says why there is none', () => {
    expect(parseAsmBreakPlace('', files, label)).toMatchObject({ error: expect.stringContaining('Enter a file and a line') });
    expect(parseAsmBreakPlace('other.asm:3', files, label)).toMatchObject({ error: 'The project has no source named other.asm' });
    expect(parseAsmBreakPlace('irq.asm:3', files, label)).toMatchObject({ error: expect.stringContaining('2 files are named irq.asm') });
    expect(parseAsmBreakPlace('main.asm:0', files, label)).toMatchObject({ error: 'Lines are counted from 1' });
    expect(parseAsmBreakPlace('nowhere', files, label)).toMatchObject({ error: 'The program has no label named nowhere' });
    expect(parseAsmBreakPlace('CHROUT', files, label)).toMatchObject({ error: expect.stringContaining('at no line of the project\'s sources') });
    expect(parseAsmBreakPlace('$0810', files, label)).toMatchObject({ error: expect.stringContaining('is not a file and a line') });
  });
});
