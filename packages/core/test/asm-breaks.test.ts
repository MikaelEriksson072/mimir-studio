/* The watchpoints and the watched squares of an Assembler project (asm-breaks.ts): a watchpoint's place read with the
 * program's names, what is typed into the list, what a project keeps of them, and what a run follows. */
import { describe, expect, it } from 'vitest';
import { asmPlace, asmWatchRows, asmWatchText, asmWatchedStops, createProject, deserializeProject, parseAsmWatch, serializeProject, tidyAsmBreakpoints, tidyAsmScreenStops, tidyAsmWatchpoints, type AsmWatchpoint } from '../src/index';

const names = new Map<string, number>([['score', 0x0900], ['table', 0x0a00], ['table_end', 0x0a0f], ['zp', 0xfb], ['game.lives', 0x0920]]);

describe('a place in an Assembler project\'s memory', () => {
  it('is a name of the program\'s or a number, with numbers and names added and taken away', () => {
    expect(asmPlace('score', names)).toEqual({ addr: 0x0900 });
    expect(asmPlace(' score + 2 ', names)).toEqual({ addr: 0x0902 });
    expect(asmPlace('table-1', names)).toEqual({ addr: 0x09ff });
    expect(asmPlace('table_end-table', names)).toEqual({ addr: 0x0f });
    expect(asmPlace('$d020', names)).toEqual({ addr: 0xd020 });
    expect(asmPlace('0xd020', names)).toEqual({ addr: 0xd020 });
    expect(asmPlace('53280', names)).toEqual({ addr: 0xd020 });
    expect(asmPlace('%11111011', names)).toEqual({ addr: 0xfb });
    expect(asmPlace('game.lives', names)).toEqual({ addr: 0x0920 });
  });
  it('says why it has no address', () => {
    expect(asmPlace('', names)).toMatchObject({ error: expect.stringContaining('No place') });
    expect(asmPlace('lives', names)).toMatchObject({ error: 'The program has no label or constant named lives' });
    expect(asmPlace('score+', names)).toMatchObject({ error: expect.stringContaining('not a place') });
    expect(asmPlace('sco re*2', names)).toMatchObject({ error: expect.stringContaining('not a label or a number') });
    expect(asmPlace('zp-$100', names)).toMatchObject({ error: expect.stringContaining('below $0000') });
    expect(asmPlace('$ffff+1', names)).toMatchObject({ error: expect.stringContaining('past $ffff') });
  });
});

describe('memory to watch as it is typed', () => {
  it('is a byte, a place and a length, or a first and a last place', () => {
    expect(parseAsmWatch('score', names)).toEqual({ at: 'score', len: 1, start: 0x0900 });
    expect(parseAsmWatch(' score + 2 ', names)).toEqual({ at: 'score+2', len: 1, start: 0x0902 });
    expect(parseAsmWatch('table,16', names)).toEqual({ at: 'table', len: 16, start: 0x0a00 });
    expect(parseAsmWatch('table , $10', names)).toEqual({ at: 'table', len: 16, start: 0x0a00 });
    expect(parseAsmWatch('$d020-$d02e', names)).toEqual({ at: '$d020', len: 15, start: 0xd020 });
    expect(parseAsmWatch('table-table_end', names)).toEqual({ at: 'table', len: 16, start: 0x0a00 });
    expect(parseAsmWatch('table+4-table+8', names)).toEqual({ at: 'table+4', len: 5, start: 0x0a04 });
  });
  it('reads a - as taking away when what follows is not a place at or past the first', () => {
    expect(parseAsmWatch('table-1', names)).toEqual({ at: 'table-1', len: 1, start: 0x09ff });
    expect(parseAsmWatch('table_end-table', names)).toEqual({ at: 'table_end-table', len: 1, start: 0x0f });
  });
  it('says what is wrong', () => {
    expect(parseAsmWatch('  ', names)).toMatchObject({ error: expect.stringContaining('Enter a label') });
    expect(parseAsmWatch('lives', names)).toMatchObject({ error: expect.stringContaining('named lives') });
    expect(parseAsmWatch('table,0', names)).toMatchObject({ error: expect.stringContaining('not a length') });
    expect(parseAsmWatch('table,x', names)).toMatchObject({ error: expect.stringContaining('not a length') });
    expect(parseAsmWatch('$fff0,32', names)).toMatchObject({ error: expect.stringContaining('go past $ffff') });
    expect(parseAsmWatch('x'.repeat(81), names)).toMatchObject({ error: expect.stringContaining('at most 80') });
  });
});

describe('what a project keeps of them', () => {
  const list: AsmWatchpoint[] = [
    { at: ' score ', on: 'change', when: ' value > old ', every: 1, name: '  The   score ', off: true },
    { at: 'table', len: 16, on: 'none', when: 'value == 1', off: true },
    { at: 'score', len: 1, on: 'write' },
    { at: '', on: 'write' },
    { at: 'zp', len: 2.5, on: 'peek' as never },
  ];
  it('tidies the watchpoints: no blanks, each once, no condition or off on one that never stops', () => {
    expect(tidyAsmWatchpoints(list)).toEqual([
      { at: 'score', on: 'change', when: 'value > old', name: 'The score', off: true },
      { at: 'table', len: 16, on: 'none' },
      { at: 'zp', on: 'write' },
    ]);
    expect(tidyAsmWatchpoints(null)).toEqual([]);
    expect(tidyAsmWatchpoints(Array.from({ length: 100 }, (_, i) => ({ at: `$${i}`, on: 'write' as const }))).length).toBe(64);
  });
  it('tidies the squares with their names and off', () => {
    expect(tidyAsmScreenStops([{ x: 40, y: 43, on: 'write', name: ' The  ship ', off: true }, { x: 32, y: 35, on: 'none', off: true }, { x: -1, y: 0, on: 'write' }, { x: 40, y: 43, on: 'drawn' }])).toEqual([
      { x: 32, y: 35, on: 'none' },
      { x: 40, y: 43, on: 'drawn' },
    ]);
    expect(tidyAsmScreenStops([{ x: 40, y: 43, on: 'write', name: ' The  ship ', off: true }])).toEqual([{ x: 40, y: 43, on: 'write', name: 'The ship', off: true }]);
  });
  it('writes them to the project file and reads them back', () => {
    const p = createProject({ name: 'game', files: [], asm: { lang: 'kickass', main: 'main.asm', watchpoints: list, screenStops: [{ x: 40, y: 43, on: 'write', name: 'Ship' }] } });
    expect(p.asm?.watchpoints?.length).toBe(3);
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(back.asm?.watchpoints).toEqual(p.asm?.watchpoints);
    expect(back.asm?.screenStops).toEqual([{ x: 40, y: 43, on: 'write', name: 'Ship' }]);
    // (a project with none has no lists)
    const none = createProject({ name: 'game', files: [], asm: { lang: 'kickass', breakpoints: [], watchpoints: [], screenStops: [] } });
    expect(none.asm).toEqual({ lang: 'kickass', main: null });
  });
});

describe('the breakpoints on lines a project keeps', () => {
  it('are a file and a line each, once, by file and line, with a name, off and a condition where they have them', () => {
    expect(tidyAsmBreakpoints([
      { file: 'src\\irq.asm', line: 40, off: true },
      { file: 'main.asm', line: 12, name: '  The loop ', when: ' x == 3 ', every: 2 },
      { file: 'main.asm', line: 3, off: false, every: 1, when: '' },
      { file: 'main.asm', line: 12, name: 'Again' },
      { file: '', line: 1 }, { file: 'main.asm', line: 0 }, { file: 'main.asm', line: 1.5 },
      null as never, { file: 7 as never, line: 2 },
    ])).toEqual([
      { file: 'main.asm', line: 3 },
      { file: 'main.asm', line: 12, name: 'The loop', when: 'x == 3', every: 2 },
      { file: 'src/irq.asm', line: 40, off: true },
    ]);
    expect(tidyAsmBreakpoints(null)).toEqual([]);
    expect(tidyAsmBreakpoints(Array.from({ length: 300 }, (_, i) => ({ file: 'main.asm', line: i + 1 }))).length).toBe(256);
  });
  it('are written to the project file and read back', () => {
    const p = createProject({ name: 'game', files: [], asm: { lang: 'kickass', main: 'main.asm', breakpoints: [{ file: 'main.asm', line: 12, name: 'The loop', when: 'x == 3' }, { file: 'main.asm', line: 4, off: true }] } });
    expect(p.asm?.breakpoints).toEqual([{ file: 'main.asm', line: 4, off: true }, { file: 'main.asm', line: 12, name: 'The loop', when: 'x == 3' }]);
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(back.asm?.breakpoints).toEqual(p.asm?.breakpoints);
  });
});

describe('the watchpoints read with the program\'s names', () => {
  const list = tidyAsmWatchpoints([
    { at: 'score', on: 'change', when: 'value > old' },
    { at: 'table', len: 16, on: 'write', off: true },
    { at: 'lives', on: 'write' },
    { at: '$0900', on: 'read' },
    { at: '$fff0', len: 32, on: 'write' },
    { at: 'zp', len: 2, on: 'none' },
  ]);
  it('are where their names are now, and one that is nowhere or on another\'s memory says so', () => {
    const rows = asmWatchRows(list, names);
    expect(rows.map(r => [r.key, r.start, r.end, r.error && r.error.slice(0, 24)])).toEqual([
      ['a2304-2305', 0x0900, 0x0901, null],
      ['a2560-2576', 0x0a00, 0x0a10, null],
      ['w?lives,1', null, 0, 'The program has no label'],
      ['w?$0900,1', 0x0900, 0x0901, 'Another watchpoint above'],
      ['w?$fff0,32', null, 0, '32 bytes from $fff0 go p'],
      ['a251-253', 0xfb, 0xfd, null],
    ]);
    expect(rows.map(r => r.i)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(asmWatchText(list[0])).toBe('score');
    expect(asmWatchText(list[1])).toBe('table,16');
  });
  it('follow their labels as the code moves', () => {
    const moved = new Map(names).set('score', 0x0910).set('lives', 0x0930);
    expect(asmWatchRows(list, moved).slice(0, 4).map(r => [r.key, r.error])).toEqual([['a2320-2321', null], ['a2560-2576', null], ['a2352-2353', null], ['a2304-2305', null]]);
  });
  it('give a run the ones that are somewhere: one switched off is watched still and never stops', () => {
    expect(asmWatchedStops(asmWatchRows(list, names))).toEqual([
      { start: 0x0900, end: 0x0901, on: 'change', when: 'value > old' },
      { start: 0x0a00, end: 0x0a10, on: 'none' },
      { start: 0xfb, end: 0xfd, on: 'none' },
    ]);
    expect(asmWatchedStops(asmWatchRows(undefined, names))).toEqual([]);
  });
});
