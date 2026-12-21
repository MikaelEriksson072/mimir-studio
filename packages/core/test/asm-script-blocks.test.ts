/* Script blocks (spec 10.7): what a script declares it takes and gives (its types, also mixed ones), a block of an
 * Assembler project's source that calls it: its inputs read from the source (numbers, names, tables), the script run,
 * its outputs written as tables, and what keeps a block from doing harm. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import {
  DEFAULT_ASM_FORMAT, asmScriptBlocks, blockBytes, blockNumber, blockValueText, blockRead, blockTypeText, blockValue, blockWorld, checkAsm, parseBlockType, parseBlockWritten, blockFromWritten, runJs, scriptBlockFinish, scriptBlockJob,
  scriptBlockPrepare, scriptBlockRun, scriptBlockSpec, scriptBlockStates, scriptBlockTables, runPy, JS_TEMPLATES, PY_TEMPLATES, asmCurve, asmWaveformBlock, waveformFits, type AsmCurve, type AsmDataAs, type AsmFormatRules, type BlockScript, type ScriptBlockJob, type ScriptBlockPlan, type ScriptEnv, type ScriptLang, type Vfs,
} from '../src';

const lines = (...l: string[]) => l.join('\n');

/* ---- types ---- */

describe('a script block\'s types', () => {
  it('reads numbers, texts, series and records, and writes them back as they are written', () => {
    const same = ['byte', 'sbyte', 'word dec', 'bool', 'number', 'byte[]', 'byte[16]', 'byte[count] bin', 'word[] lohi', 'text[16]', 'textsc zero', 'textsc zero[4]', 'textmix[8][]', 'text bit7',
      '{ x: byte, y: byte, name: textsc[8] }', '{ x: byte, y: byte, handler: word, name: textsc[8] }[]', '{ pos: { x: byte, y: byte }, row: byte[4] dec }[3]', 'byte[4][]'];
    for (const s of same) expect(blockTypeText(parseBlockType(s))).toBe(s);
    expect(blockTypeText(parseBlockType('u8 [ 4 ]'))).toBe('byte[4]');
    expect(blockTypeText(parseBlockType('{x:byte,y:addr}'))).toBe('{ x: byte, y: word }');
    expect(parseBlockType('textsc[8]')).toEqual({ kind: 'text', enc: 'screen', length: 8 });
    expect(parseBlockType('textsc[]')).toEqual({ kind: 'list', of: { kind: 'text', enc: 'screen' } });
  });

  it('says what is wrong with a type', () => {
    const why = (s: string) => { try { parseBlockType(s); return 'ok'; } catch (e) { return (e as Error).message; } };
    expect(why('bytes')).toMatch(/"bytes" is no type/);
    expect(why('byte[')).toMatch(/a series is written/);
    expect(why('{ x: byte, x: word }')).toBe('the field x is there twice');
    expect(why('{ x byte }')).toMatch(/a : and a type are wanted after the field x/);
    expect(why('byte zero')).toMatch(/says how a text ends: this is no text/);
    expect(why('text dec')).toMatch(/says how a number is written: this is a text/);
    expect(why('textsc[8] zero')).toMatch(/a text of a length has no end/);
    expect(why('byte[] lohi')).toBe('lohi is for a series of words: word[] lohi');
    expect(why('number[]')).toMatch(/a number is a value of the script's, not bytes/);
    expect(why('{ n: number }')).toMatch(/not bytes/);
    expect(why('byte[4] foo')).toMatch(/"foo" after the type is not understood/);
    expect(why('byte[70000]')).toMatch(/65536 at most/);
  });

  it('checks a value against its type, and says which value is wrong', () => {
    const t = parseBlockType('{ x: byte, y: sbyte, at: word, name: textsc[4] }[]');
    expect(blockValue(t, [{ x: 1, y: -2, at: 0x1234, name: 'AB' }], 'o')).toEqual([{ x: 1, y: -2, at: 0x1234, name: 'AB' }]);
    const why = (type: string, v: unknown, counts = {}) => { try { blockValue(parseBlockType(type), v, 'o', counts); return 'ok'; } catch (e) { return (e as Error).message; } };
    expect(why('byte', 256)).toBe('o: 256 is not a byte (0 to 255)');
    expect(why('byte', 1.5)).toMatch(/o: 1.5 is not a whole number/);
    expect(why('byte', '1')).toBe('o: "1" is no number');
    expect(why('byte', NaN)).toMatch(/is no number/);
    expect(why('byte[]', [1, 2, 300])).toBe('o[2]: 300 is not a byte (0 to 255)');
    expect(why('byte[]', Uint8Array.of(1, 2))).toBe('ok');
    expect(why('byte[3]', [1, 2])).toBe('o: 2 values, and its type says 3');
    expect(why('byte[count]', [1, 2], { count: 4 })).toBe('o: 2 values, and its type says 4 (the input count)');
    expect(why('byte[count]', [1, 2], {})).toMatch(/as many as the input count says, which is not given/);
    expect(why('{ x: byte, y: byte }[]', [{ x: 1, y: 2 }, { x: 1 }])).toBe('o[1]: the record has no y');
    expect(why('{ x: byte }', { x: 1, z: 2 })).toMatch(/has a field z its type has not/);
    expect(why('{ x: byte }[]', [{ x: -1 }])).toBe('o[0].x: -1 is not a byte (0 to 255)');
    expect(why('textsc[4]', 'HELLO')).toMatch(/has 5 characters: 4 at most/);
    expect(why('textsc', 'h€')).toMatch(/"€" is no character of/);
    expect(why('textsc zero', 'A@B')).toMatch(/@ is 0 in screen codes/);
    expect(why('bool', 2)).toMatch(/is no bool/);
    expect(why('word[] lohi', [0x1234, 70000])).toMatch(/o\[1\]: 70000 is not a word/);
  });

  it('gives a value\'s bytes, and reads them back: words low byte first, texts with their ends, lohi as two tables', () => {
    const round = (type: string, v: unknown) => {
      const t = parseBlockType(type), b = blockBytes(t, v);
      return { bytes: [...b], back: blockRead(t, a => b[a], 0, b.length).value };
    };
    expect(round('{ x: byte, y: sbyte, at: word, name: textsc[4] }[]', [{ x: 1, y: -2, at: 0x1234, name: 'AB' }, { x: 3, y: 4, at: 5, name: 'CDEF' }])).toEqual({
      bytes: [1, 0xfe, 0x34, 0x12, 1, 2, 0x20, 0x20, 3, 4, 5, 0, 3, 4, 5, 6],
      back: [{ x: 1, y: -2, at: 0x1234, name: 'AB  ' }, { x: 3, y: 4, at: 5, name: 'CDEF' }],
    });
    expect(round('textsc zero[]', ['HI', 'YOU'])).toEqual({ bytes: [8, 9, 0, 25, 15, 21, 0], back: ['HI', 'YOU'] });
    expect(round('text length[]', ['HI', ''])).toEqual({ bytes: [2, 0x48, 0x49, 0], back: ['HI', ''] });
    expect(round('text bit7[]', ['HI', 'A'])).toEqual({ bytes: [0x48, 0xc9, 0xc1], back: ['HI', 'A'] });
    expect(round('sword[]', [-1, 258])).toEqual({ bytes: [0xff, 0xff, 2, 1], back: [-1, 258] });
    expect([...blockBytes(parseBlockType('word[] lohi'), [0x1234, 0xabcd])]).toEqual([0x34, 0xcd, 0x12, 0xab]);
    // a table that is not whole records, a text that does not end, a byte that is no character
    const t = parseBlockType('{ x: byte, at: word }[]');
    expect(() => blockRead(t, () => 0, 0, 7)).toThrow('the table has 7 bytes from $0000: not a whole number of 3-byte records');
    expect(() => blockRead(parseBlockType('textsc zero'), () => 1, 0, 4)).toThrow(/has no 0 that ends it before the end of the table/);
    expect(() => blockRead(parseBlockType('text[2]'), () => 0x01, 0, 2)).toThrow(/the byte \$01 at \$0000 is no character of PETSCII/);
    expect(() => blockRead(parseBlockType('byte[8]'), () => 0, 0, 4)).toThrow(/goes past the end of the table/);
  });

  it('reads numbers and values as they are written', () => {
    const names = new Map([['LEN', 16], ['table', 0x0900]]);
    expect(blockNumber('$7f')).toBe(0x7f);
    expect(blockNumber('%1010 + 0x10')).toBe(26);
    expect(blockNumber('LEN * 2 - 1', names)).toBe(31);
    expect(blockNumber('<table+$34', names)).toBe(0x34);
    expect(blockNumber('>table', names)).toBe(9);
    expect(blockNumber('(1 + 2) * 3')).toBe(9);
    expect(blockNumber('1.5')).toBe(1.5);
    expect(() => blockNumber('nothing', names)).toThrow('"nothing" is no label or constant of the program');
    expect(() => blockNumber('1 / 0')).toThrow(/divides by 0/);
    expect(() => blockNumber('1 +')).toThrow(/ends where a value is wanted/);
    const read = (type: string, text: string) => blockFromWritten(parseBlockType(type), parseBlockWritten(text), names);
    expect(read('byte[]', '[1, $ff, LEN, <table]')).toEqual([1, 255, 16, 0]);
    expect(read('{ x: byte, name: textsc[8] }[]', '[{ x: 1, name: "A, B" }, { name: "C", x: LEN }]')).toEqual([{ x: 1, name: 'A, B' }, { name: 'C', x: 16 }]);
    expect(read('bool', 'yes')).toBe(true);
    expect(() => read('byte[]', '[1, 2')).toThrow(/it does not end/);
    expect(() => read('{ x: byte }', '{ y: 1 }')).toThrow(/the record has no field y/);
    expect(() => read('text', 'hello')).toThrow(/a text is wanted, in quotes/);
  });

  it('works out arithmetic where a number is written: the four ways, brackets, remainders, powers, bits and functions', () => {
    const names = new Map([['LEN', 16], ['table', 0x0900], ['min', 7]]);
    const n = (t: string) => blockNumber(t, names);
    // (the user's own example)
    expect(n('255+23*2-(3+4)')).toBe(294);
    expect(n('2 + 3 * 4')).toBe(14);
    expect(n('(2 + 3) * 4')).toBe(20);
    expect(n('10 - 4 - 3')).toBe(3);
    expect(n('-(3+4)*-2')).toBe(14);
    expect(n('7 / 2')).toBe(3.5);
    expect(n('LEN*LEN/4 + ((1))')).toBe(65);
    // the remainder, also where its digits would read as a binary number
    expect(n('10 % 3')).toBe(1);
    expect(n('10%3')).toBe(1);
    expect(n('27%10')).toBe(7);
    expect(n('%10 + 27 % %100')).toBe(5);
    // powers as Python and 64tass have them
    expect(n('2**8')).toBe(256);
    expect(n('-2**2')).toBe(-4);
    expect(n('2**3**2')).toBe(512);
    expect(n('2**-1')).toBe(0.5);
    // bits: they bind less than + and -, & more than ^ more than |
    expect(n('1 << 4')).toBe(16);
    expect(n('1 << LEN - 8')).toBe(256);
    expect(n('$ff00 >> 8')).toBe(0xff);
    expect(n('$f0 | $0f & $03')).toBe(0xf3);
    expect(n('$ff ^ $0f')).toBe(0xf0);
    expect(n('~$0f & $ff')).toBe(0xf0);
    expect(n('$80000000 | 1')).toBe(0x80000001);
    expect(n('< table + $134')).toBe(0x34);
    expect(n('> (table + $134)')).toBe(0x0a);
    // functions; a name of the program before a ( is the function all the same, and by itself the program's
    expect(n('floor(7/2) + ceil(7/2) + round(2.5) + int(-3.7)')).toBe(3 + 4 + 3 - 3);
    expect(n('min(LEN, 4, 9) + max(1, 2) + abs(-3) + min')).toBe(4 + 2 + 3 + 7);
    expect(n('pow(2, 4) + mod(10, 4) + sqrt(81)')).toBe(27);
    expect(n('lo(table + $34) + hi(table)')).toBe(0x34 + 9);
    expect(n('round(127.5 + 127.5 * sin(PI / 2))')).toBe(255);
    expect(n('round(100 * cos(0))')).toBe(100);
    // what is wrong is said
    expect(() => n('1 % 0')).toThrow(/divides by 0/);
    expect(() => n('mod(1, 0)')).toThrow(/divides by 0/);
    expect(() => n('(1 + 2')).toThrow(/a \) is missing/);
    expect(() => n('1 + 2)')).toThrow(/"\)" in "1 \+ 2\)" is not understood/);
    expect(() => n('1.5 & 1')).toThrow(/& in "1.5 & 1" is for whole numbers, and 1.5 is none/);
    expect(() => n('1 << 40')).toThrow(/shifts by 40/);
    expect(() => n('half(2)')).toThrow(/"half" is no function: there are abs, floor, ceil, round, int, sqrt, sin, cos, min, max, pow, mod, lo, hi/);
    expect(() => n('pow(2)')).toThrow(/pow\( \) takes 2 values, and "pow\(2\)" gives it 1/);
    expect(() => n('abs()')).toThrow(/abs\( \) takes one value, and "abs\(\)" gives it none/);
    expect(() => n('sqrt(-1)')).toThrow(/takes the root of -1/);
    expect(() => n('2 ** 5000')).toThrow(/is no number/);
    expect(() => n('1 < 2')).toThrow(/"<" in "1 < 2" is not understood/);
    expect(() => n('3 = 3')).toThrow(/"=" in "3 = 3" is not understood/);
    // in the values of a series and the fields of a record
    const read = (type: string, text: string) => blockFromWritten(parseBlockType(type), parseBlockWritten(text), names);
    expect(read('byte[]', '[1+2, 3*4, (5+6)*2, LEN-1, min(3, 2), 255+23*2-(3+4) & $ff]')).toEqual([3, 12, 22, 15, 2, 38]);
    expect(read('{ x: byte, at: word }[]', '[{ x: 2*3, at: table+2*(1+1) }, { x: max(1, LEN/4), at: 1 << 12 }]')).toEqual([{ x: 6, at: 0x0904 }, { x: 4, at: 0x1000 }]);
    // a whole number is wanted of a byte or a word: a fraction is said with what makes it one; a number keeps it
    expect(() => read('byte', '7/2')).toThrow('7/2 is 3.5, and a byte is a whole number: floor(7/2), round(7/2) or int(7/2) makes it one');
    expect(() => read('word[]', '[1, 10/3]')).toThrow('10/3 is 3.333333, and a word is a whole number');
    expect(read('byte', 'floor(7/2)')).toBe(3);
    expect(read('number', '7/2')).toBe(3.5);
    // and the limits of the type hold for what the arithmetic comes to
    expect(() => blockValue(parseBlockType('byte'), read('byte', '255+23*2-(3+4)'), 'high', {})).toThrow('high: 294 is not a byte (0 to 255)');
    expect(blockValue(parseBlockType('word'), read('word', '255+23*2-(3+4)'), 'count', {})).toBe(294);
  });
});

/* ---- what a script declares, and `block` in its run ---- */

const SINE = lines(
  '// @about A table from another: each value doubled, and how many there are',
  '// @in  scale: byte = 2            // what each value is multiplied by',
  '// @in  source: byte[] = [1, 2, 3] // the table to start from',
  '// @out doubled: byte[]            // the values, multiplied',
  '// @out count: number              // how many there are',
  'block.output("doubled", block.inputs.source.map(v => v * block.inputs.scale));',
  'block.output("count", block.inputs.source.length);',
  'print(block.run, block.input("scale"));',
);
const env: ScriptEnv = { files: [], names: new Map() };
const script = (source: string) => ({ id: 's', name: 's', lang: 'kickass' as const, code: 'js' as const, source, pads: [] });

describe('what a script declares', () => {
  it('reads its inputs and outputs, their types, values and comments', () => {
    const s = scriptBlockSpec(SINE, 'js');
    expect(s.about).toBe('A table from another: each value doubled, and how many there are');
    expect(s.inputs.map(p => [p.name, p.typeText, p.default, p.comment, p.line])).toEqual([['scale', 'byte', '2', 'what each value is multiplied by', 2], ['source', 'byte[]', '[1, 2, 3]', 'the table to start from', 3]]);
    expect(s.outputs.map(p => [p.name, p.typeText, p.comment])).toEqual([['doubled', 'byte[]', 'the values, multiplied'], ['count', 'number', 'how many there are']]);
    expect(s.problems).toEqual([]);
    // Python's comments, a text with the comment's sign in it, a count by an input's name
    const py = scriptBlockSpec(lines('# @in n: word = 4 # how many', '# @in title: textsc = "A # B"', '# @out t: byte[n]'), 'py');
    expect(py.inputs.map(p => [p.name, p.default, p.comment])).toEqual([['n', '4', 'how many'], ['title', '"A # B"', '']]);
    expect(py.problems).toEqual([]);
  });

  it('says which declarations are not read', () => {
    const s = scriptBlockSpec(lines('// @in a: bytes', '// @in b', '// @in c: byte', '// @in c: word', '// @out d: byte[m]', '// @out e: byte = 4'), 'js');
    expect(s.problems.map(p => `${p.line}: ${p.msg}`)).toEqual([
      expect.stringMatching(/^1: the input a: "bytes" is no type/), expect.stringMatching(/^2: @in: write @in name: type/), '4: the input c is declared twice',
      '6: the output e has a value after its type: an output is what the script gives', '5: d: "m" in its type is no input that is a number (declare it: @in m: word = 16)',
    ]);
  });

  it('gives a run the declarations\' own values, and takes its outputs checked', () => {
    const r = runJs(env, script(SINE));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['false 2']);
    expect(r.block).toEqual({ outputs: { doubled: [2, 4, 6], count: 3 } });
    // a block's values in place of them
    const b = runJs(env, script(SINE), { block: { inputs: { scale: 3, source: [10, 20] } } });
    expect(b.prints).toEqual(['true 3']);
    expect(b.block).toEqual({ outputs: { doubled: [30, 60], count: 2 } });
  });

  it('stops a run that gives an output its type does not hold, at the script\'s line', () => {
    const r = runJs(env, script(SINE), { block: { inputs: { scale: 200, source: [1, 2] } } });
    expect(r.error).toEqual({ msg: 'TypeError: block.output: doubled[1]: 400 is not a byte (0 to 255) (the output doubled is byte[])', line: 6 });
    expect(r.block).toBeUndefined();
    expect(runJs(env, script('block.output("x", 1)')).error?.msg).toMatch(/the script declares no output "x": a line \/\/ @out name: type declares one/);
    expect(runJs(env, script(lines('// @out x: byte', 'block.input("y")'))).error?.msg).toMatch(/the script declares no input "y"/);
  });
});

/* ---- a block in the source ---- */

const SOURCE = lines(
  'BasicUpstart2(start)',
  '.const SCALE = 3',
  'start:  ldx #0',
  '        lda doubled,x',
  '        rts',
  '// @block data',
  'ramp:',
  '        .byte 1, 2, 3, 4',
  '// @end',
  'other:  .byte 9, 9',
  '// @script double',
  '// @in  scale  = SCALE',
  '// @in  source = ramp',
  '// @out doubled = doubled',
  '// @out count   = RAMP_LEN',
  '// @endscript',
  'after:  .byte $aa',
  '',
);
const DOUBLE: BlockScript = { name: 'double', source: SINE, code: 'js' };

/** a block run as the app runs it: its inputs read, the script run with them, its outputs finished (once more with
 *  the inputs the sources with the block in them give, when those are others) */
function runBlock(source: string, s: BlockScript, o: { lang?: ScriptLang; change?: (job: ScriptBlockJob) => ScriptBlockJob; more?: Vfs } = {}): { plan: ScriptBlockPlan; job: ScriptBlockJob } {
  const lang = o.lang ?? 'kickass', vfs: Vfs = { 'main.asm': source, ...o.more };
  const files = Object.entries(vfs).filter(([, v]) => typeof v === 'string').map(([path, text]) => ({ path, text: text as string }));
  const check = checkAsm(vfs, 'main.asm', lang), world = blockWorld(check, files, lang);
  const block = asmScriptBlocks(files).blocks.find(b => b.script === s.name)!;
  let job = scriptBlockJob(world, block, s);
  if (o.change) job = o.change(job);
  let prep = scriptBlockPrepare(job), plan: ScriptBlockPlan | null = null;
  for (let round = 0; round < 2; round++) {
    if (prep.problems.length) return { plan: scriptBlockFinish(job, prep, null, { vfs, main: 'main.asm' }), job };
    const r = runJs({ files: [], names: new Map(check.names) }, { source: s.source, pads: [] }, { block: { inputs: prep.inputs } });
    plan = scriptBlockFinish(job, prep, r.block ?? null, { vfs, main: 'main.asm' }, r.error ? `the script stopped${r.error.line ? ` on its line ${r.error.line}` : ''}: ${r.error.msg}` : null);
    if (!plan.again) break;
    prep = plan.again;
  }
  return { plan: plan!, job };
}

describe('a script block in the source', () => {
  it('is read from its lines: the script, the inputs as written, the outputs\' labels', () => {
    const { blocks, warnings } = asmScriptBlocks([{ path: 'main.asm', text: SOURCE }]);
    expect(warnings).toEqual([]);
    expect(blocks).toEqual([{
      file: 'main.asm', line: 11, script: 'double', then: [], ins: [{ name: 'scale', value: 'SCALE', line: 12 }, { name: 'source', value: 'ramp', line: 13 }],
      outs: [{ name: 'doubled', label: 'doubled', line: 14 }, { name: 'count', label: 'RAMP_LEN', line: 15 }], made: null, head: 15, end: 16, last: 16, loose: false,
    }]);
    const odd = asmScriptBlocks([{ path: 'a.asm', text: lines('; @script "Sine table"', '; @in a', '; @in a = 1', '; @in a = 2', '; @out t', '; @script two', '; @endscript', '; @endscript', '; @out x = y') }]);
    expect(odd.blocks.map(b => [b.script, b.line, b.end, b.ins.length, b.outs.map(x => x.label).join()])).toEqual([['Sine table', 1, null, 1, 't'], ['two', 6, 7, 0, '']]);
    expect(odd.warnings.map(w => `${w.line}: ${w.msg}`)).toEqual([
      '2: @in: write @in name = value', '4: @in: a is given twice: the first one counts', '6: a @script before the @endscript of the one on line 1: that one has no end',
      '8: @endscript without a @script before it', '9: @out outside a script block (a // @script line starts one)',
    ]);
  });

  it('reads its inputs from the program: a constant by its name, a table to its end', () => {
    const vfs = { 'main.asm': SOURCE }, check = checkAsm(vfs, 'main.asm', 'kickass');
    // (the code names a table the block has not made yet: the program does not assemble, and its names are read all the same)
    expect(check.ok).toBe(false);
    const world = blockWorld(check, [{ path: 'main.asm', text: SOURCE }], 'kickass');
    const prep = scriptBlockPrepare(scriptBlockJob(world, asmScriptBlocks(world.files).blocks[0], DOUBLE));
    expect(prep.problems).toEqual([]);
    expect(prep.inputs).toEqual({ scale: 3, source: [1, 2, 3, 4] });
    expect(prep.info.map(i => [i.name, i.type, i.text, i.shown, i.from?.label, i.from?.bytes])).toEqual([['scale', 'byte', 'SCALE', '$03', undefined, undefined], ['source', 'byte[]', 'ramp', '4 values: $01, $02, $03, $04', 'ramp', 4]]);
  });

  it('takes arithmetic in an input: a number worked out, with what it comes to; a table from so many bytes on, so many values of it', () => {
    const vfs = { 'main.asm': SOURCE }, check = checkAsm(vfs, 'main.asm', 'kickass');
    const world = blockWorld(check, [{ path: 'main.asm', text: SOURCE }], 'kickass');
    const job = scriptBlockJob(world, asmScriptBlocks(world.files).blocks[0], DOUBLE);
    const prep = (ins: Record<string, string>) => scriptBlockPrepare({ ...job, ins });
    let p = prep({ scale: '255+23*2-(3+4) - 290', source: 'ramp + 2*(2-1)' });
    expect(p.problems).toEqual([]);
    expect(p.inputs).toEqual({ scale: 4, source: [3, 4] });
    expect(p.info.map(i => [i.name, i.shown, i.calc, i.from?.bytes])).toEqual([['scale', '$04', '4', undefined], ['source', '2 values: $03, $04', undefined, 2]]);
    p = prep({ scale: '(SCALE + 1) * 2', source: 'ramp[SCALE - 1]' });
    expect(p.inputs).toEqual({ scale: 8, source: [1, 2] });
    expect(p.info[0].calc).toBe('8');
    // a name alone says what it is; a number written as it is has nothing to work out
    expect(prep({ scale: 'SCALE', source: 'ramp' }).info[0].calc).toBe('3');
    expect(prep({ scale: '$03', source: 'ramp' }).info[0].calc).toBeUndefined();
    expect(prep({ scale: '3', source: '[1*1, 2*2, 3*3]' }).inputs).toEqual({ scale: 3, source: [1, 4, 9] });
    // what the arithmetic comes to is checked as any value
    expect(prep({ scale: '255+23*2-(3+4)', source: 'ramp' }).problems).toEqual(['the input scale: 294 is not a byte (0 to 255)']);
    expect(prep({ scale: 'SCALE / 2', source: 'ramp' }).problems).toEqual(['the input scale: SCALE / 2 is 1.5, and a byte is a whole number: floor(SCALE / 2), round(SCALE / 2) or int(SCALE / 2) makes it one']);
    expect(prep({ scale: '2 * (3', source: 'ramp' }).problems).toEqual(['the input scale: a ) is missing in "2 * (3"']);
    // a table's label is added to or taken from, nothing else
    expect(prep({ scale: '1', source: 'ramp * 2' }).problems).toEqual(['the input source: "ramp * 2" is no table of the source: after its label a + or a - and how many bytes on (ramp+4)']);
    expect(prep({ scale: '1', source: 'ramp[1.5]' }).problems[0]).toMatch(/so many values are a whole number/);
  });

  it('writes the script\'s outputs as tables with their labels, and checks the sources with them in', () => {
    const { plan } = runBlock(SOURCE, DOUBLE);
    expect(plan.problems).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.outputs).toEqual([{ name: 'doubled', label: 'doubled', type: 'byte[]', what: '4 bytes' }, { name: 'count', label: 'RAMP_LEN', type: 'number', what: 'the constant RAMP_LEN = $04' }]);
    expect(plan.edit).toEqual({ from: 11, to: 16 });
    expect(plan.verified).toMatch(/^with the block in them the sources assemble \(\d+ bytes\), and the table holds and the constant is what the script gave$/);
    const out = plan.text.split('\n');
    expect(out.slice(0, 5)).toEqual(['// @script double', '// @in  scale   = SCALE', '// @in  source  = ramp', '// @out doubled = doubled', '// @out count   = RAMP_LEN']);
    expect(out[5]).toMatch(/^\/\/ @generated [0-9a-f]{8} [0-9a-f]{8} - Mimir wrote the lines down to @endscript/);
    expect(out.slice(6)).toEqual([
      '// @block data', 'doubled:', '        // doubled: byte[] · the values, multiplied', '        .byte $03, $06, $09, $0c', '// @end',
      expect.stringMatching(/^\.const RAMP_LEN = \$04 +\/\/ count: number · how many there are$/), '// @endscript', '',
    ]);
    // the program with the block: the table where its label is, the line after the block untouched
    const c = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    expect([...c.asm.mem.subarray(c.names.get('doubled')!, c.names.get('doubled')! + 4)]).toEqual([3, 6, 9, 12]);
    expect(c.names.get('RAMP_LEN')).toBe(4);
    expect(c.asm.mem[c.names.get('after')!]).toBe(0xaa);
    // run again as it stands: the same lines
    const again = runBlock(plan.newText, DOUBLE);
    expect(again.plan.ok).toBe(true);
    expect(again.plan.newText).toBe(plan.newText);
    expect(again.plan.edited).toBe(false);
  });

  it('writes mixed types: records with numbers, words and texts, texts with their ends, words as low and high tables', () => {
    const MIXED: BlockScript = { name: 'mixed', code: 'js', source: lines(
      '// @in  enemies: { x: byte, y: sbyte, handler: word, name: textsc[6] }[]',
      '// @in  words: word[] lohi',
      '// @out sorted: { x: byte, y: sbyte, handler: word, name: textsc[6] }[]',
      '// @out names: textsc zero[]',
      '// @out rows: word[] lohi',
      '// @out first: { x: byte dec, flags: byte bin }',
      'const e = [...block.inputs.enemies].sort((a, b) => a.x - b.x);',
      'block.output("sorted", e);',
      'block.output("names", e.map(r => r.name.trim()));',
      'block.output("rows", block.inputs.words.map(w => w + 1));',
      'block.output("first", { x: e[0].x, flags: 5 });',
    ) };
    const src = lines(
      '* = $1000', 'start:  rts', 'fire:   rts',
      'enemies:',
      '        .byte 20, $fe', '        .word fire', '        .text "ghost "',
      '        .byte 10, 2', '        .word start', '        .text "bat   "',
      'tab_lo: .byte <$0400, <$0428',
      'tab_hi: .byte >$0400, >$0428',
      '// @script mixed', '// @in enemies = enemies', '// @in words = tab', '// @out sorted = sorted', '// @out names = names', '// @out rows = rows', '// @out first = first', '// @endscript', '',
    );
    const { plan } = runBlock(src, MIXED);
    expect(plan.problems).toEqual([]);
    expect(plan.outputs.map(o => o.what)).toEqual(['2 records of 10 bytes, 20 bytes', '2 texts, 10 bytes', 'two tables of 2 bytes', 'a record, 2 bytes']);
    const text = plan.text;
    expect(text).toContain(lines(
      'sorted:',
      '        // sorted: { x: byte, y: sbyte, handler: word, name: textsc[6] }[]',
      '        .byte $0a, $02                          // 0: x, y',
      '        .word $1000                             //    handler',
      '        .byte $02, $01, $14, $20, $20, $20      //    name "BAT   "',
      '        .byte $14, $fe                          // 1: x, y',
      '        .word $1001                             //    handler',
      '        .byte $07, $08, $0f, $13, $14, $20      //    name "GHOST "',
    ));
    expect(text).toContain(lines('// @block text screen', 'names:', '        // names: textsc zero[]'));
    expect(text).toContain(lines('        .encoding "screencode_upper"', '        .text "BAT"', '        .byte 0                                 // the end of the text'));
    expect(text).toContain('        .encoding "screencode_mixed"            // as before the block');
    expect(text).toContain(lines('rows_lo:', '        // rows: word[] lohi', '        .byte <$0401, <$0429', 'rows_hi:', '        .byte >$0401, >$0429'));
    expect(text).toMatch(/\.byte 10, %00000101 +\/\/ x, flags/);
    const c = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    expect([...c.asm.mem.subarray(c.names.get('names')!, c.names.get('names')! + 10)]).toEqual([2, 1, 20, 0, 7, 8, 15, 19, 20, 0]);
  });

  it('does the same in 64tass', () => {
    const src = lines('* = $1000', 'start   rts', 'ramp    .byte 1, 2, 3', '; @script double', '; @in source = ramp', '; @out doubled = twice', '; @out count = N', '; @endscript', '');
    const { plan } = runBlock(src, DOUBLE, { lang: '64tass' });
    expect(plan.problems).toEqual([]);
    expect(plan.text).toContain(lines('; @block data', 'twice', '        ; doubled: byte[] · the values, multiplied', '        .byte $02, $04, $06', '; @end'));
    expect(plan.text).toMatch(/^N = \$03 +; count: number/m);
    expect(plan.verified).toMatch(/the sources assemble/);
  });

  it('gives the tables the editor folds: .byte and .word lines under a label, more than one line of them', () => {
    const src = lines(
      '* = $1000', 'start:  rts',
      '// @script make',
      '// @out wave = wave',
      '// @generated 00000000 00000000 - Mimir wrote the lines down to @endscript',
      '// @block data',
      'wave:',
      '        // wave: byte[] · the values',
      '        .byte $00, $01, $02, $03, $04, $05, $06, $07',
      '        .byte $08, $09, $0a, $0b, $0c, $0d, $0e, $0f',
      '        .byte $10, $11',
      '// @end',
      '// @block table',
      'rows_lo:',
      '        // rows: word[] lohi',
      '        .byte <$0400, <$0428, <$0450, <$0478, <$04a0, <$04c8, <$04f0, <$0518',
      '        .byte <$0540, <$0568',
      'rows_hi:',
      '        .byte >$0400, >$0428, >$0450, >$0478, >$04a0, >$04c8, >$04f0, >$0518',
      '        .byte >$0540, >$0568',
      '// @end',
      '// @block words',
      'ptrs:',
      '        // ptrs: word[]',
      '        .word $1000, $1001',
      '        .word $1002',
      '// @end',
      '// @block data',
      'one:',
      '        // one: byte[] · a line only',
      '        .byte $01, $02',
      '// @end',
      '// @block text screen',
      'names:',
      '        .text "BAT"',
      '        .text "CAT"',
      '// @end',
      '// @block sprite',
      'ship:',
      '        .byte %00000000, %00000000, %00000000',
      '        .byte %00000000, %00000000, %00000000',
      '// @end',
      '// @block data',
      'moved:',
      '        .byte $01',
      '.byte $02',
      '        .byte $03',
      '// @end',
      '.const N = $12                                  // count: number',
      '// @endscript',
      '// @script later',
      '// @out wave = later',
      '// @endscript',
      'by_hand:',
      '        .byte 1, 2',
      '        .byte 3, 4',
      '',
    );
    // (the sprite is a picture in the editor, the texts are .text, `one` has one line, a line of `moved` is at the
    //  start of its own; the block not run and the table outside a block are not the script's)
    expect(scriptBlockTables(src)).toEqual([
      { label: 'wave', line: 7, end: 11 }, { label: 'rows_lo', line: 14, end: 17 }, { label: 'rows_hi', line: 18, end: 20 }, { label: 'ptrs', line: 23, end: 26 },
    ]);
    expect(scriptBlockTables(src.replace(/\n/g, '\r\n'))).toEqual(scriptBlockTables(src));
    // a block as a run writes it, in both assemblers
    const MANY: BlockScript = { name: 'many', code: 'js', source: lines('// @out steps: byte[]', 'block.output("steps", Array.from({ length: 20 }, (_, i) => i * 3));') };
    for (const lang of ['kickass', '64tass'] as const) {
      const cm = lang === '64tass' ? ';' : '//';
      const { plan } = runBlock(lines('* = $1000', lang === '64tass' ? 'start   rts' : 'start:  rts', `${cm} @script many`, `${cm} @out steps = steps`, `${cm} @endscript`, ''), MANY, { lang });
      expect(plan.problems).toEqual([]);
      const t = plan.newText.split('\n'), at = t.findIndex(l => /^steps:?$/.test(l)) + 1;
      expect(scriptBlockTables(plan.newText)).toEqual([{ label: 'steps', line: at, end: at + 4 }]);
      expect(t.slice(at + 1, at + 4).every(l => /^ +\.byte /.test(l))).toBe(true);
    }
  });
});

/* ---- what keeps a block from doing harm ---- */

describe('a script block\'s safeguards', () => {
  const why = (p: ScriptBlockPlan) => p.problems.join(' | ');
  const withBlock = (head: string[], before: string[] = []) => lines('* = $1000', 'start:  rts', 'ramp:   .byte 1, 2, 3, 4', 'next:   .byte 7, 8', ...before, ...head, '// @endscript', '');

  it('reads a table to its end, not past it, unless the block says how many', () => {
    const FOUR: BlockScript = { name: 'six', code: 'js', source: lines('// @in source: byte[6]', '// @out copy: byte[]', 'block.output("copy", block.inputs.source);') };
    const short = runBlock(withBlock(['// @script six', '// @in source = ramp', '// @out copy = copy']), FOUR);
    expect(short.plan.ok).toBe(false);
    expect(why(short.plan)).toMatch(/the input source: a byte at \$1005 goes past the end of the table \(\$1004 is its last byte\): the table ramp has 4 bytes \(to the next label, the end of its block or the first instruction\); ramp\[n\] reads n values on past that/);
    const said = runBlock(withBlock(['// @script six', '// @in source = ramp[6]', '// @out copy = copy']), FOUR);
    expect(why(said.plan)).toBe('');
    expect(said.plan.text).toContain('.byte $01, $02, $03, $04, $07, $08');
    // an offset, and code that is no table
    const ANY: BlockScript = { name: 'any', code: 'js', source: lines('// @in source: byte[]', '// @out copy: byte[]', 'block.output("copy", block.inputs.source);') };
    expect(runBlock(withBlock(['// @script any', '// @in source = ramp+2', '// @out copy = copy']), ANY).plan.text).toContain('.byte $03, $04\n');
    expect(why(runBlock(withBlock(['// @script any', '// @in source = start', '// @out copy = copy']), ANY).plan)).toMatch(/start is code, not a table: start\[16\] reads 16 values from it all the same/);
    expect(why(runBlock(withBlock(['// @script any', '// @in source = nowhere', '// @out copy = copy']), ANY).plan)).toMatch(/"nowhere" is no label of the program/);
  });

  it('checks an input against its type before the script runs', () => {
    const s: BlockScript = { name: 'typed', code: 'js', source: lines('// @in n: byte', '// @in recs: { a: byte, b: word }[]', '// @out t: byte[]', 'throw new Error("it ran");') };
    const p = runBlock(withBlock(['// @script typed', '// @in n = 300', '// @in recs = ramp', '// @out t = t']), s).plan;
    expect(p.problems).toEqual([
      'the input n: 300 is not a byte (0 to 255)',
      'the input recs: the table has 4 bytes from $1001: not a whole number of 3-byte records',
    ]);
    expect(p.text).toBe('');
    const none = runBlock(withBlock(['// @script typed', '// @in zz = 1', '// @out t = t', '// @out q = q']), s).plan;
    expect(none.problems).toEqual(expect.arrayContaining(['the script has no input "zz" (it has n, recs)', 'the input n: it has no value (the script gives it none either)', 'the script has no output "q" (it has t)']));
  });

  it('writes nothing when an output is wrong or missing, or the script stops', () => {
    const big: BlockScript = { name: 'big', code: 'js', source: lines('// @out t: byte[]', '// @out u: byte[]', 'block.output("t", [1, 2, 999]);') };
    const p = runBlock(withBlock(['// @script big', '// @out t = t', '// @out u = u']), big).plan;
    expect(p.ok).toBe(false);
    expect(p.problems).toEqual(['the script stopped on its line 3: TypeError: block.output: t[2]: 999 is not a byte (0 to 255) (the output t is byte[])']);
    expect(p.newText).toBe(withBlock(['// @script big', '// @out t = t', '// @out u = u']));
    const half: BlockScript = { name: 'half', code: 'js', source: lines('// @out t: byte[]', '// @out u: byte[]', 'block.output("t", [1]);') };
    expect(runBlock(withBlock(['// @script half', '// @out t = t', '// @out u = u']), half).plan.problems).toEqual(['the script gave no output u: block.output("u", …) gives it']);
  });

  it('gives an output a label only when the sources have none of that name', () => {
    const one: BlockScript = { name: 'one', code: 'js', source: lines('// @out t: byte[]', '// @out w: word[] lohi', 'block.output("t", [1]); block.output("w", [2]);') };
    expect(why(runBlock(withBlock(['// @script one', '// @out t = ramp', '// @out w = w']), one).plan)).toBe('the output t: the sources have the name ramp already (main.asm line 3). The block writes that label itself, with its table under it: give the output a name the sources do not have, or take that line away');
    expect(why(runBlock(withBlock(['// @script one', '// @out t = lda', '// @out w = w']), one).plan)).toMatch(/"lda" is no label/);
    expect(why(runBlock(withBlock(['// @script one', '// @out t = t', '// @out w = w']), one, { change: j => ({ ...j, outs: { t: 'q_lo', w: 'q' } }) }).plan)).toBe('the output w: the label q_lo is another output\'s too');
    expect(why(runBlock(withBlock(['// @script one', '// @out t = t', '// @out w = w'], ['w_hi:   .byte 0']), one).plan)).toBe('the output w: the sources have the name w_hi already (main.asm line 5). The block writes that label itself, with its table under it: give the output a name the sources do not have, or take that line away');
    // its own labels are its own: a block run again keeps them
    const first = runBlock(withBlock(['// @script one', '// @out t = t', '// @out w = w']), one).plan;
    expect(first.ok).toBe(true);
    expect(runBlock(first.newText, one).plan.ok).toBe(true);
  });

  it('never reads what the block itself writes', () => {
    const grow: BlockScript = { name: 'grow', code: 'js', source: lines('// @in source: byte[]', '// @out t: byte[]', 'block.output("t", [...block.inputs.source, 1]);') };
    const first = runBlock(withBlock(['// @script grow', '// @in source = ramp', '// @out t = t']), grow).plan;
    expect(first.ok).toBe(true);
    const self = runBlock(first.newText.replace('@in  source = ramp', '@in  source = t'), grow).plan;
    expect(why(self)).toMatch(/the input source: the byte at \$[0-9a-f]{4} is written by the block itself \(line \d+\): an input cannot be what the block makes/);
  });

  it('writes nothing when the sources would not assemble with the block, or the lines would not make the script\'s bytes', () => {
    // a label the code after the block uses changes its meaning: an instruction's operand no longer fits
    const s: BlockScript = { name: 'k', code: 'js', source: lines('// @out k: number', 'block.output("k", 4096);') };
    const src = lines('* = $1000', 'start:  lda #K', '        rts', '// @script k', '// @out k = K', '// @endscript', '');
    const p = runBlock(src, s).plan;
    // (KickAss takes the low byte of an immediate value: the program assembles, and the constant is what the script gave)
    expect(p.ok).toBe(true);
    const bad = runBlock(lines('* = $1000', 'start:  rts', '.const t = 5', '// @script grow2', '// @out t = u', '// @endscript', 'u: .byte 1', ''), { name: 'grow2', code: 'js', source: lines('// @out t: byte[]', 'block.output("t", [1]);') }).plan;
    expect(why(bad)).toBe('the output t: the sources have the name u already (main.asm line 7). The block writes that label itself, with its table under it: give the output a name the sources do not have, or take that line away');
    // the trial itself: a program that assembled, and does not with the block
    const clash: BlockScript = { name: 'clash', code: 'js', source: lines('// @out t: byte[]', 'block.output("t", [1]);') };
    const p2 = runBlock(lines('* = $1000', 'start:  rts', '#import "lib.asm"', '// @script clash', '// @out t = hidden', '// @endscript', ''), clash, { more: { 'lib.asm': 'hidden: .byte 0\n' } }).plan;
    expect(p2.ok).toBe(false);
    expect(why(p2)).toMatch(/the sources have the name hidden already \(lib\.asm line 1\)|with the block in them the sources do not assemble/);
  });

  it('works inside a part that has a name, and says where it is when its names would not be the program\'s', () => {
    // (the report: a sine table wanted with the caret inside a { }: "the label sine_2 is not in the program")
    const s: BlockScript = { name: 'sine', code: 'js', source: lines('// @out sine: byte[]', '// @out size: number', 'block.output("sine", [1, 2, 3]); block.output("size", 3);') };
    const block = (c = '//') => ['@script sine', '@out sine = sine_2', '@out size = size_2', '@endscript'].map(l => `${c} ${l}`);
    const kick = (open: string[], close = ['}']) => runBlock(lines('* = $1000', 'start:  rts', ...open, ...block(), ...close, ''), s).plan;
    const tass = (open: string[], close: string[]) => runBlock(lines('* = $1000', 'start   rts', ...open, ...block(';'), ...close, ''), s, { lang: '64tass' }).plan;
    // a scope with a name: the table is there, under the scope's name
    const scope = kick(['main: {', '        lda #0'], ['        rts', '}']);
    expect(why(scope)).toBe('');
    expect(scope.ok).toBe(true);
    expect(scope.warnings).toEqual(['the block is inside the { } that main.asm line 3 starts ("main: {"): lines outside it reach its names as main.sine_2, main.size_2']);
    expect(scope.within).toEqual({ line: 3, text: 'main: {', close: 10 });
    expect(checkAsm({ 'main.asm': scope.newText }, 'main.asm', 'kickass').names.get('main.sine_2')).toBe(0x1003);
    // run again where it is: the same
    expect(runBlock(scope.newText, s).plan.ok).toBe(true);
    const named = tass(['tab     .block'], ['        .bend']);
    expect(named.ok).toBe(true);
    expect(named.warnings).toEqual(['the block is inside the part that main.asm line 3 starts ("tab     .block"): lines outside it reach its names as tab.sine_2, tab.size_2']);
    // at the top level nothing is said of it
    const top = runBlock(lines('* = $1000', 'start:  rts', 'main: {', '        rts', '}', ...block(), ''), s).plan;
    expect(top.ok).toBe(true);
    expect(top.warnings).toEqual([]);
    expect(top.within).toBeNull();
    // a macro and an .if that is false: the lines are not assembled
    const out = 'Move the block to lines outside it (below line 8, which ends it). Nothing is written';
    expect(why(kick(['.macro wait() {']))).toBe(`the block is inside the { } that main.asm line 3 starts (".macro wait() {"), and its lines are not assembled there (a macro's lines are assembled where the macro is used, an .if's when it is true): the label sine_2, the constant size_2 would not be names of the program. ${out}`);
    expect(why(kick(['.if (false) {']))).toMatch(/inside the \{ \} that main\.asm line 3 starts \("\.if \(false\) \{"\), and its lines are not assembled there/);
    expect(why(tass(['wait    .macro'], ['        .endm']))).toMatch(/inside the part that main\.asm line 3 starts \("wait    \.macro"\), and its lines are not assembled there/);
    expect(why(tass(['        .if 0'], ['        .fi']))).toMatch(/and its lines are not assembled there/);
    // a { } with no name: assembled, and its names are its own
    expect(why(kick(['.if (true) {']))).toBe(`the block is inside the { } that main.asm line 3 starts (".if (true) {"), and a name written there is known only to the lines inside it: the label sine_2, the constant size_2 would not be names of the program. ${out}`);
    expect(why(kick(['/* { */ {', '        // }'], ['}']))).toMatch(/inside the \{ \} that main\.asm line 3 starts \("\/\* \{ \*\/ \{"\).*\(below line 9, which ends it\)/);
    // 64tass leaves a .proc out that no line uses
    expect(why(tass(['tab     .proc'], ['        .pend']))).toBe('the bytes of sine_2 are not in the program: the block is inside the part that main.asm line 3 starts ("tab     .proc"), which the assembler leaves out (64tass assembles a .proc only when a line uses it). Move the block to lines outside it (below line 8, which ends it). Nothing is written');
    expect(tass(['tab     .proc'], ['        .pend', '        lda tab.sine_2']).ok).toBe(true);
    // a segment that is no part of the program's file
    expect(why(runBlock(lines('.segmentdef Data [start=$2000]', '* = $1000', 'start:  rts', '.segment Data', ...block(), ''), s).plan)).toBe('the bytes of sine_2 are not in the program: the lines are where the assembler writes no bytes of the program (a segment that is not part of the program\'s file). Nothing is written');
    // (the plan is not one to write)
    expect(kick(['.macro wait() {']).ok).toBe(false);
  });

  it('says how a block stands: not run, as its inputs make it, stale, changed by hand, broken', () => {
    const state = (text: string, scripts: BlockScript[] = [DOUBLE]) => {
      const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
      return scriptBlockStates(world, asmScriptBlocks(files).blocks, n => scripts.find(s => s.name === n) ?? null).map(s => `${s.state}: ${s.msg}`);
    };
    const src = lines('* = $1000', 'start:  rts', '.const SCALE = 3', 'ramp:   .byte 1, 2, 3, 4', '// @script double', '// @in scale = SCALE', '// @in source = ramp', '// @out doubled = doubled', '// @endscript', '');
    expect(state(src)).toEqual(['new: it has not been run yet']);
    expect(state(src, [])).toEqual(['broken: no script is called "double" (JavaScript or Python, in the project or the library)']);
    const done = runBlock(src, DOUBLE).plan.newText;
    expect(state(done)).toEqual(['ok: as its script and its inputs make it']);
    // the table it reads changed, the constant changed, the script changed
    expect(state(done.replace('.byte 1, 2, 3, 4', '.byte 1, 2, 3, 5'))).toEqual(['stale: the script "double" or an input of the block has changed since it was run: run it again']);
    expect(state(done.replace('SCALE = 3', 'SCALE = 4'))[0]).toMatch(/^stale/);
    expect(state(done, [{ ...DOUBLE, source: `${SINE}\n// changed` }])[0]).toMatch(/^stale/);
    // a line of its own changed by hand
    expect(state(done.replace('$03, $06, $09, $0c', '$03, $06, $09, $0d'))).toEqual(['edited: its lines were changed by hand since the script wrote them: running it writes them again']);
    expect(runBlock(done.replace('$03, $06, $09, $0c', '$03, $06, $09, $0d'), DOUBLE).plan.edited).toBe(true);
    // lines only laid out anew are the same lines
    expect(state(done.replace('        .byte $03, $06, $09, $0c', '    .byte   $03,$06,  $09, $0c   '))).toEqual(['ok: as its script and its inputs make it']);
    // an input that cannot be read
    expect(state(done.replace('@in  source  = ramp', '@in  source  = nowhere'))[0]).toMatch(/^broken: the input source: "nowhere" is no label of the program/);
    expect(state(done.replace('// @endscript\n', ''))[0]).toBe('broken: the block has no @endscript');
  });
});

/* ---- a block run from its inputs to its lines, and the scripts Mimir comes with ---- */

describe('a script block run', () => {
  const sources = (text: string) => ({ vfs: { 'main.asm': text } as Vfs, main: 'main.asm' });
  const jobOf = (text: string, s: BlockScript, lang: ScriptLang = 'kickass') => {
    const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
    return scriptBlockJob(world, asmScriptBlocks(files).blocks[0], s);
  };
  const js = (s: BlockScript) => (inputs: Record<string, unknown>) => { const r = runJs(env, script(s.source), { block: { inputs } }); return { block: r.block ?? null, problem: r.error ? r.error.msg : null }; };

  it('runs the script once more when the sources with the block in them give an input another value', async () => {
    // the input is the address of a label after the block: the block's own table moves it
    const s: BlockScript = { name: 'where', code: 'js', source: lines('// @in at: word', '// @out t: word[]', 'block.output("t", [block.inputs.at, 1, 2]);') };
    const src = lines('* = $1000', 'start:  rts', '// @script where', '// @in at = after', '// @out t = t', '// @endscript', 'after:  .byte 1', '');
    const { plan, runs } = await scriptBlockRun(jobOf(src, s), sources(src), js(s));
    expect(plan.problems).toEqual([]);
    expect(runs).toBe(2);
    expect(plan.ok).toBe(true);
    // (the table is six bytes: after is at $1007 with it in)
    expect(plan.text).toContain('.word $1007, $0001, $0002');
    const c = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(c.names.get('after')).toBe(0x1007);
    // nothing is run while an input is wrong
    let ran = 0;
    const none = await scriptBlockRun(jobOf(src.replace('= after', '= nowhere'), s), sources(src), () => { ran++; return {}; });
    expect([none.plan.ok, none.runs, ran]).toEqual([false, 0, 0]);
  });

  it('does not write a block that does not settle', async () => {
    // as many values as the label after the block is far away: each run moves it further
    const s: BlockScript = { name: 'grows', code: 'js', source: lines('// @in n: word', '// @out t: byte[]', 'block.output("t", new Array(block.inputs.n & 0xff).fill(0));') };
    const src = lines('* = $1000', 'start:  rts', '// @script grows', '// @in n = after - start', '// @out t = t', '// @endscript', 'after:  .byte 1', '');
    const { plan, runs } = await scriptBlockRun(jobOf(src, s), sources(src), js(s));
    expect(runs).toBe(3);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join()).toMatch(/the block does not settle/);
  });

  describe('with the templates', () => {
    beforeAll(async () => { await loadPython(); });
    const SRC = (cm: string, label: (n: string) => string, script: string, head: string[]) => lines(
      '* = $1000', `${label('start')}  rts`, `${label('enemies')}`,
      '        .byte 80, 60, 2', '        .text "ghost   "', '        .byte 24, 120, $ff', '        .text "bat     "', '        .byte 50, 9, 0', '        .text "spider  "',
      `${cm} @script ${script}`, ...head.map(h => `${cm} ${h}`), `${cm} @endscript`, '');
    for (const code of ['js', 'py'] as const) {
      const list = code === 'js' ? JS_TEMPLATES : PY_TEMPLATES;
      const runIt = (s: BlockScript) => (inputs: Record<string, unknown>) => {
        const r = (code === 'js' ? runJs : runPy)(env, { source: s.source, pads: [] }, { block: { inputs } });
        return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
      };
      it(`${code}: the sine table is as many bytes as the block asks for, with its size as a constant`, async () => {
        const t = list.find(x => x.name === 'table_sine')!, s: BlockScript = { name: t.name, source: t.source, code };
        const spec = scriptBlockSpec(t.source, code);
        expect(spec.problems).toEqual([]);
        expect([spec.inputs.map(p => `${p.name}: ${p.typeText} = ${p.default}`), spec.outputs.map(p => `${p.name}: ${p.typeText}`)]).toEqual([['count: word = 256', 'low: byte = 0', 'high: byte = 255'], ['sine: byte[count]', 'size: number']]);
        const src = SRC('//', n => `${n}:`, 'table_sine', ['@in count = 8', '@in high = 100', '@out sine = sin8', '@out size = SIN_LEN']);
        const { plan } = await scriptBlockRun(jobOf(src, s), sources(src), runIt(s));
        expect(plan.problems).toEqual([]);
        expect(plan.text).toContain('        .byte $32, $55, $64, $55, $32, $0f, $00, $0f');
        expect(plan.text).toMatch(/^\.const SIN_LEN = \$08 /m);
        // run by itself it gives the table its declarations ask for
        const alone = (code === 'js' ? runJs : runPy)(env, { source: t.source, pads: [] });
        expect(alone.error).toBeUndefined();
        expect((alone.block!.outputs.sine as number[]).length).toBe(256);
        expect(alone.prints).toEqual(['256 values from 0 to 255: a script block writes them into the source']);
      });

      it(`${code}: records of mixed types are read from a table of the source, sorted, and written with their names`, async () => {
        const t = list.find(x => x.name === 'table_records')!, s: BlockScript = { name: t.name, source: t.source, code };
        expect(scriptBlockSpec(t.source, code).problems).toEqual([]);
        for (const lang of ['kickass', '64tass'] as const) {
          const tass = lang === '64tass';
          const src = SRC(tass ? ';' : '//', n => (tass ? n : `${n}:`), 'table_records', ['@in records = enemies', '@out sorted = by_x', '@out names = enemy_names', '@out starts = name_at'])
            .replace(/\.text "(\w+) *"/g, (m, w: string) => (tass ? `.byte ${[...w.padEnd(8)].map(ch => (ch === ' ' ? 32 : ch.charCodeAt(0) - 96)).join(', ')}` : m));
          const { plan } = await scriptBlockRun(jobOf(src, s, lang), sources(src), runIt(s));
          expect(plan.problems, lang).toEqual([]);
          expect(plan.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['by_x: 3 records of 11 bytes, 33 bytes', 'enemy_names: 3 texts, 17 bytes', 'name_at: two tables of 3 bytes']);
          const c = checkAsm({ 'main.asm': plan.newText }, 'main.asm', lang);
          expect(c.ok, lang).toBe(true);
          const at = (n: string, len: number) => [...c.asm.mem.subarray(c.names.get(n)!, c.names.get(n)! + len)];
          // bat (x 24), spider (50), ghost (80)
          expect(at('by_x', 11)).toEqual([24, 120, 0xff, 2, 1, 20, 32, 32, 32, 32, 32]);
          expect(at('by_x', 33).filter((_, k) => k % 11 === 0)).toEqual([24, 50, 80]);
          expect(at('enemy_names', 17)).toEqual([2, 1, 20, 0, 19, 16, 9, 4, 5, 18, 0, 7, 8, 15, 19, 20, 0]);
          expect([at('name_at_lo', 3), at('name_at_hi', 3)]).toEqual([[0, 4, 11], [0, 0, 0]]);
        }
      });
    }
  });
});

/* ---- an output that is code ---- */

describe('a script block that gives code', () => {
  const sources = (text: string) => ({ vfs: { 'main.asm': text } as Vfs, main: 'main.asm' });
  /** a block of `src` run with the script `source` (JavaScript, or Python with `code`) */
  const run = (src: string, source: string, o: { lang?: ScriptLang; format?: AsmFormatRules; code?: 'js' | 'py' } = {}) => {
    const lang = o.lang ?? 'kickass', s: BlockScript = { name: 'gen', source, code: o.code ?? 'js' };
    const files = [{ path: 'main.asm', text: src }], check = checkAsm({ 'main.asm': src }, 'main.asm', lang);
    const job = scriptBlockJob(blockWorld(check, files, lang, o.format), asmScriptBlocks(files).blocks[0], s);
    const prep = scriptBlockPrepare(job);
    const r = (o.code === 'py' ? runPy : runJs)({ files: [], names: new Map(check.names) }, { source, pads: [] }, { block: { inputs: prep.inputs, assembler: lang === '64tass' ? '64tass' : 'kickass' } });
    return scriptBlockFinish(job, prep, r.block ?? null, sources(src), r.error ? `the script stopped: ${r.error.msg}` : null);
  };
  const KICK = lines('* = $1000', 'start:  jsr copy', '        rts', '// @script gen', '// @in count = 4', '// @out copy = copy', '// @endscript', 'after:  .byte 1', '');
  const TASS = lines('* = $1000', 'start   jsr copy', '        rts', '; @script gen', '; @in count = 4', '; @out copy = copy', '; @endscript', 'after   .byte 1', '');
  const gives = (value: string, more = '') => lines('// @in count: byte = 3', '// @out copy: code // copies', more, `block.output("copy", ${value});`);
  const mem = (text: string, lang: ScriptLang, name: string, len: number) => { const c = checkAsm({ 'main.asm': text }, 'main.asm', lang), a = c.names.get(name)!; return [...c.asm.mem.subarray(a, a + len)]; };

  it('is a type of its own: an output only, the whole of it', () => {
    expect(blockTypeText(parseBlockType('code'))).toBe('code');
    expect(blockTypeText(parseBlockType('asm'))).toBe('code');
    expect(() => parseBlockType('code[]')).toThrow(/after code is not understood: code is a whole output/);
    expect(() => parseBlockType('code zero')).toThrow(/after code is not understood/);
    expect(() => parseBlockType('{ a: code }')).toThrow('code is a whole output, not a part of a series or a record');
    const spec = scriptBlockSpec(lines('// @in a: code', '// @out b: code // the routine'), 'js');
    expect(spec.problems).toEqual([{ line: 1, msg: 'the input a: code is what a script gives (@out a: code): an input that is text or byte[] takes a text or bytes' }]);
    expect(spec.outputs.map(p => [p.name, p.typeText, p.comment])).toEqual([['b', 'code', 'the routine']]);
  });

  it('takes lines of source, bytes, or both: a text is its lines, the bytes that follow each other are one run', () => {
    const t = parseBlockType('code'), v = (x: unknown) => blockValue(t, x, 'copy');
    expect(v('lda #0\nsta $d020\n')).toEqual(['lda #0', 'sta $d020']);
    expect(v(['lda #0  ', 'rts'])).toEqual(['lda #0', 'rts']);
    expect(v([0xa9, 0x00, 0x60])).toEqual([[0xa9, 0x00, 0x60]]);
    expect(v(Uint8Array.of(0xea, 0x60))).toEqual([[0xea, 0x60]]);
    expect(v(['lda #0', [0xea], [0xea, 0x60], 'done:\r\n  rts', 0x60, Uint8Array.of(1)])).toEqual(['lda #0', [0xea, 0xea, 0x60], 'done:', '  rts', [0x60, 1]]);
    expect(blockValueText(t, v(['lda #0', [0xea, 0x60]]))).toBe('1 line and 2 bytes of code');
    expect(() => v([0xa9, 256])).toThrow('copy[1]: 256 is no byte of code (0 to 255)');
    expect(() => v(['rts', [1.5]])).toThrow('copy[1][0]: 1.5 is no byte of code (0 to 255)');
    expect(() => v(['rts', { x: 1 }])).toThrow(/copy\[1\]: .* is no byte of code/);
    expect(() => v(42)).toThrow(/copy: 42 is no code: lines of source \(a text, or a list of texts\), bytes \(a list of numbers\), or a list of both/);
    expect(() => v([])).toThrow('copy: the code is empty');
    expect(() => v(['', '  '])).toThrow('copy: the code is empty');
    expect(() => v('lda #0\u0000')).toThrow(/a line of the code has a character that is none of a source \(code 0\)/);
    expect(() => v('x'.repeat(401))).toThrow(/a line of the code has 401 characters: 400 at most/);
    // a script is told at once, at its line
    const r = runJs(env, script(lines('// @out c: code', 'block.output("c", [300]);')));
    expect(r.error?.msg).toBe('TypeError: block.output: c[0]: 300 is no byte of code (0 to 255) (the output c is code)');
    expect(r.error?.line).toBe(2);
    expect(runJs(env, script(lines('// @out c: code', 'print(block.assembler);', 'block.output("c", "rts");'))).prints).toEqual(['kickass']);
  });

  it('writes the script\'s lines under the output\'s label, laid out, and its bytes as the instructions they are', () => {
    const value = '[...["ldx #0", "loop:", "lda $0400,x", "sta $0428,x // on", "inx", "cpx #" + block.inputs.count, "bne loop"], [0xa2, 0x05, 0xca, 0xd0, 0xfd, 0xad, 0xfb, 0x00, 0x0b, 0xf0, 0x01, 0xea, 0x60]]';
    const plan = run(KICK, gives(value));
    expect(plan.problems).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(plan.text.split('\n').slice(4, -2)).toEqual([
      'copy:',
      '        // copy: code · copies',
      '        ldx #0',
      'loop:',
      '        lda $0400,x',
      '        sta $0428,x                     // on',
      '        inx',
      '        cpx #4',
      '        bne loop',
      // the bytes: a branch to an instruction of theirs goes to a label, what an assembler would write otherwise are bytes
      '        ldx #$05',
      'copy_1:',
      '        dex',
      '        bne copy_1',
      '        .byte $ad, $fb, $00             // lda $00fb, with its address as two bytes',
      '        .byte $0b                       // not one of the 6510\'s documented instructions',
      '        beq copy_2',
      '        nop',
      'copy_2:',
      '        rts',
    ]);
    expect(plan.outputs).toEqual([{ name: 'copy', label: 'copy', type: 'code', what: 'code: 7 lines and 13 bytes as instructions, 26 bytes in the program' }]);
    expect(plan.verified).toBe('with the block in them the sources assemble (31 bytes), the code is 26 bytes, with the bytes the script gave where its lines are');
    expect(mem(plan.newText, 'kickass', 'copy', 26)).toEqual([0xa2, 0, 0xbd, 0, 4, 0x9d, 0x28, 4, 0xe8, 0xe0, 4, 0xd0, 0xf5, 0xa2, 5, 0xca, 0xd0, 0xfd, 0xad, 0xfb, 0, 0x0b, 0xf0, 1, 0xea, 0x60]);
    // the block is as its script and inputs make it, and a run again writes the same lines (the labels of its own
    // lines are not taken)
    const files = [{ path: 'main.asm', text: plan.newText }], check = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(scriptBlockStates(blockWorld(check, files, 'kickass'), asmScriptBlocks(files).blocks, () => ({ name: 'gen', source: gives(value), code: 'js' })).map(s => s.state)).toEqual(['ok']);
    const again = run(plan.newText, gives(value));
    expect(again.problems).toEqual([]);
    expect(again.text).toBe(plan.text);
    expect(again.newText).toBe(plan.newText);
  });

  it('does the same in 64tass, where a label has no colon and ; starts a comment', () => {
    const plan = run(TASS, gives('[...["ldx #0", "loop", "lda $0400,x ; on", "inx", "bne loop"], [0xca, 0xd0, 0xfd, 0xf0, 0x7f, 0x60]]'), { lang: '64tass' });
    expect(plan.problems).toEqual([]);
    expect(plan.text.split('\n').slice(4, -2)).toEqual([
      'copy',
      '        ; copy: code · copies',
      '        ldx #0',
      'loop',
      '        lda $0400,x                     ; on',
      '        inx',
      '        bne loop',
      'copy_1',
      '        dex',
      '        bne copy_1',
      // a branch out of the bytes goes by its distance
      '        beq *+129',
      '        rts',
    ]);
    expect(mem(plan.newText, '64tass', 'copy', 14)).toEqual([0xa2, 0, 0xbd, 0, 4, 0xe8, 0xd0, 0xfa, 0xca, 0xd0, 0xfd, 0xf0, 0x7f, 0x60]);
  });

  it('writes bytes alone: the label is at the first of them, a branch back out of them by its distance, the bytes cut short said', () => {
    const plan = run(KICK, gives('[0xd0, 0xfc, 0xea, 0x4c, 0x00, 0x10, 0xad, 0x20]'));
    expect(plan.problems).toEqual([]);
    expect(plan.text.split('\n').slice(4, -2)).toEqual([
      'copy:',
      '        // copy: code · copies',
      '        bne *-2',
      '        nop',
      '        jmp $1000',
      '        .byte $ad, $20                  // lda, cut short: the bytes end in it',
    ]);
    expect(plan.outputs[0].what).toBe('code: 8 bytes as instructions, 8 bytes in the program');
    expect(mem(plan.newText, 'kickass', 'copy', 8)).toEqual([0xd0, 0xfc, 0xea, 0x4c, 0x00, 0x10, 0xad, 0x20]);
  });

  it('lays the code out by the rules it is given, which are the user\'s for format assist', () => {
    const plan = run(KICK, gives('["LDX #$0a", "again: dex", "bne again", [0x60]]'), { format: { ...DEFAULT_ASM_FORMAT, code: 4, label: 'own', commentLine: 'code', hex: 'upper' } });
    expect(plan.problems).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(plan.text.split('\n').slice(4, -2)).toEqual(['copy:', '    // copy: code · copies', '    ldx #$0A', 'again:', '    dex', '    bne again', '    rts']);
    expect(mem(plan.newText, 'kickass', 'copy', 6)).toEqual([0xa2, 0x0a, 0xca, 0xd0, 0xfd, 0x60]);
  });

  it('writes a table and code of one script, each checked', () => {
    const s = lines('// @out tab: byte[]', '// @out show: code', 'block.output("tab", [1, 2, 3]);', 'block.output("show", ["ldx #2", "next:", "lda tab,x", "sta $0400,x", "dex", "bpl next", "rts"]);');
    const src = lines('* = $1000', 'start:  jsr show', '        rts', '// @script gen', '// @out tab = tab', '// @out show = show', '// @endscript', '');
    const plan = run(src, s);
    expect(plan.problems).toEqual([]);
    expect(plan.verified).toBe('with the block in them the sources assemble (19 bytes), and the table holds what the script gave; the code is 12 bytes');
    expect(plan.text).toContain(lines('// @block data', 'tab:', '        // tab: byte[]', '        .byte $01, $02, $03', '// @end', 'show:', '        // show: code', '        ldx #2', 'next:', '        lda tab,x'));
  });

  it('refuses a line that would move, or read another way, the lines after the block, or bring in files', () => {
    const no = (line: string, lang: ScriptLang = 'kickass') => { const plan = run(lang === 'kickass' ? KICK : TASS, gives(JSON.stringify(['nop', line])), { lang }); expect(plan.ok, line).toBe(false); expect(plan.text, line).toBe(''); return plan.problems.join('\n'); };
    expect(no('*=$c000')).toBe('the output copy: the line "*=$c000" sets where the code goes (*=): a block\'s code goes where the block is');
    expect(no('lbl: * = $c000')).toMatch(/sets where the code goes/);
    expect(no('.pc = $c000 "there"')).toMatch(/has \.pc: a block's code cannot change where or how the lines after it are assembled, or bring in or write files/);
    expect(no('#import "other.asm"')).toMatch(/has #import: a block's code has no lines for the preprocessor/);
    expect(no('  #define DEBUG')).toMatch(/has #define/);
    expect(no('.segment Data')).toMatch(/has \.segment:/);
    expect(no('.encoding "petscii_upper"')).toMatch(/has \.encoding:/);
    expect(no('.file [name="x.prg", segments="Code"]')).toMatch(/has \.file:/);
    expect(no('.import source "x.asm"')).toMatch(/has \.import source:/);
    expect(no('nop /* and so on')).toMatch(/has a \/\* \*\/ comment/);
    expect(no('rts // @endscript')).toMatch(/has a mark of the blocks/);
    expect(no('// @in count = 9')).toMatch(/has a mark of the blocks/);
    expect(no('.end', '64tass')).toMatch(/has \.end:/);
    expect(no('.enc "screen"', '64tass')).toMatch(/has \.enc:/);
    expect(no('.include "other.asm"', '64tass')).toMatch(/has \.include:/);
    expect(no('.comment', '64tass')).toMatch(/has \.comment:/);
    expect(no('nop ; @generated 00000000 00000000', '64tass')).toMatch(/has a mark of the blocks/);
    // what only looks like one is taken: in a text, in a comment, a longer word, a product
    const yes = (ls: string[], lang: ScriptLang = 'kickass') => expect(run(lang === 'kickass' ? KICK : TASS, gives(JSON.stringify(ls)), { lang }).problems, ls.join(' | ')).toEqual([]);
    yes(['.text "*= .pc #import {"', 'lda #2*3 // *= .segment', '.var twice = 2 * 3', '.print "/* " + twice']);
    yes(['.text "*= .end .proc"', 'lda #2*3 ; .enc .end', '.if 1', 'nop', '.endif', '.align 4'], '64tass');
  });

  it('refuses code that opens what it does not close, which would take in the lines after the block', () => {
    const no = (ls: string[], lang: ScriptLang = 'kickass') => { const plan = run(lang === 'kickass' ? KICK : TASS, gives(JSON.stringify(ls)), { lang }); expect(plan.ok).toBe(false); return plan.problems.join('\n'); };
    expect(no(['.if (true) {', 'nop'])).toBe('the output copy: the code has a { it does not close: it would take in the lines after the block');
    expect(no(['nop', '}'])).toBe('the output copy: the line "}" has a } for a { the code did not write: it would take in the lines after the block');
    expect(no(['.macro Two() {', '.if (true) {', 'nop'])).toMatch(/the code has 2 { it does not close/);
    expect(no(['.proc inner', 'nop'], '64tass')).toBe('the output copy: the code starts a block (.proc, .if, .macro …) it does not end: it would take in the lines after the block');
    expect(no(['nop', '.pend'], '64tass')).toMatch(/the line "\.pend" ends a block the code did not start/);
    // closed, it is code as any
    const kick = run(KICK, gives(JSON.stringify(['.for (var i = 0; i < 3; i++) {', 'lda $0400 + i', 'sta $0428 + i', '}', 'rts // a } in a comment'])));
    expect(kick.problems).toEqual([]);
    expect(kick.text).toContain(lines('        .for (var i = 0; i < 3; i++) {', '            lda $0400 + i', '            sta $0428 + i', '        }'));
    expect(mem(kick.newText, 'kickass', 'copy', 7)).toEqual([0xad, 0, 4, 0x8d, 0x28, 4, 0xad]);
    const tass = run(TASS, gives(JSON.stringify(['.for i = 0, i < 2, i += 1', 'lda $0400 + i', '.next', 'rts'])), { lang: '64tass' });
    expect(tass.problems).toEqual([]);
    expect(mem(tass.newText, '64tass', 'copy', 7)).toEqual([0xad, 0, 4, 0xad, 1, 4, 0x60]);
  });

  it('gives the code\'s labels names the sources do not have, and refuses a script\'s lines that define one they have', () => {
    // copy_1 is a label of the source: the bytes' label is the next free one
    const src = KICK.replace('after:  .byte 1', 'copy_1: .byte 1');
    const plan = run(src, gives('[0xca, 0xd0, 0xfd, 0x60]'));
    expect(plan.problems).toEqual([]);
    expect(plan.text).toContain(lines('copy_2:', '        dex', '        bne copy_2', '        rts'));
    expect(run(KICK, gives('["after: nop", "rts"]')).problems).toEqual(['the output copy: its code defines after, which the sources have already (main.asm line 8)']);
    expect(run(KICK, gives('["copy: nop", "rts"]')).problems).toEqual(['the output copy: the code defines copy, which is the output\'s own label (the block writes it before the code)']);
    expect(run(KICK, gives('["copy_1: nop", [0xca, 0xd0, 0xfd]]')).problems).toEqual(['the output copy: the code defines copy_1, which is a label the block gives the code\'s bytes']);
    // two outputs of one block
    const two = lines('// @out one: code', '// @out two: code', 'block.output("one", ["same: nop", "rts"]);', 'block.output("two", ["same: nop", "rts"]);');
    expect(run(lines('* = $1000', 'start:  rts', '// @script gen', '// @out one = one', '// @out two = two', '// @endscript', ''), two).problems).toEqual(['the output two: its code defines same, which is the label of an output of the block']);
  });

  it('writes nothing when the sources do not assemble with the code in them', () => {
    // (the source calls the code before the block has written it: it does not assemble without the block)
    const plan = run(KICK, gives('["lda #nowhere", "rts"]'));
    expect(plan.ok).toBe(false);
    expect(plan.problems.join()).toMatch(/^the block's own lines do not assemble \(its line 7: .*nowhere.*\): nothing is written$/);
    // a source that assembled before
    const whole = KICK.replace('jsr copy', 'nop');
    expect(run(whole, gives('["lda #1 2 3"]')).problems.join()).toMatch(/^with the block in them the sources do not assemble \(main\.asm line 10: .*\): nothing is written$/);
    expect(run(whole, gives('["lda #1", "rts"]')).problems).toEqual([]);
  });

  describe('with the template', () => {
    beforeAll(async () => { await loadPython(); });
    for (const code of ['js', 'py'] as const) {
      it(`${code}: a copy written out, as lines with the assembler's comments and the rts as its byte`, () => {
        const t = (code === 'js' ? JS_TEMPLATES : PY_TEMPLATES).find(x => x.name === 'code_unrolled')!;
        const spec = scriptBlockSpec(t.source, code);
        expect(spec.problems).toEqual([]);
        expect([spec.inputs.map(p => `${p.name}: ${p.typeText} = ${p.default}`), spec.outputs.map(p => `${p.name}: ${p.typeText}`)]).toEqual([['src: word = $0400', 'dst: word = $0428', 'count: byte = 8'], ['copy: code']]);
        for (const lang of ['kickass', '64tass'] as const) {
          const tass = lang === '64tass', cm = tass ? ';' : '//';
          const src = (tass ? TASS : KICK).replace(`${cm} @in count = 4`, lines(`${cm} @in src = $0400 + 1`, `${cm} @in dst = $0400 + 40*2`, `${cm} @in count = 2`));
          const plan = run(src, t.source, { lang, code });
          expect(plan.problems, lang).toEqual([]);
          expect(plan.text.split('\n').slice(6, -2), lang).toEqual([
            tass ? 'copy' : 'copy:',
            `        ${cm} copy: code · the code: jsr to its label`,
            `        lda $0401                       ${cm} byte 0`,
            '        sta $0450',
            `        lda $0402                       ${cm} byte 1`,
            '        sta $0451',
            '        rts',
          ]);
          expect(plan.verified, lang).toBe('with the block in them the sources assemble (18 bytes), the code is 13 bytes, with the bytes the script gave where its lines are');
        }
        const alone = (code === 'js' ? runJs : runPy)(env, { source: t.source, pads: [] });
        expect(alone.error).toBeUndefined();
        expect(alone.prints).toEqual(['8 bytes copied by 16 instructions: a script block writes them into the source']);
      });
    }
  });
});

/* ---- the waveform script: a curve's table (Insert block → Table → A curve) ---- */

describe('a table of a curve as a block of the waveform script', () => {
  beforeAll(async () => { await loadPython(); });
  const sources = (text: string) => ({ vfs: { 'main.asm': text } as Vfs, main: 'main.asm' });
  const SRC = (lang: ScriptLang) => (lang === '64tass' ? lines('* = $1000', 'start   rts', '', 'after   .byte 1', '') : lines('* = $1000', 'start:  rts', '', 'after:  .byte 1', ''));
  const DEFAULTS = { shape: 'sine', count: 16, low: 0, high: 100, waves: 1, phase: 0, duty: 50, slope: 25, harmonics: [100, 0, 33, 0, 20], envelope: 'none', steps: 0, noise: 0, seed: 1, rounding: 'round', invert: false, reverse: false, mirror: false, overshoot: false };
  const tpl = (code: 'js' | 'py') => (code === 'js' ? JS_TEMPLATES : PY_TEMPLATES).find(t => t.name === 'waveform')!;
  /** the script run as a block runs it: these inputs, these outputs written */
  const wave = (code: 'js' | 'py', inputs: Partial<typeof DEFAULTS>, outputs: string[] = ['wave']) =>
    (code === 'js' ? runJs : runPy)(env, { source: tpl(code).source, pads: [] }, { block: { inputs: { ...DEFAULTS, ...inputs }, outputs } });
  const values = (code: 'js' | 'py', inputs: Partial<typeof DEFAULTS>, output = 'wave') => {
    const r = wave(code, inputs, [output]);
    if (r.error) throw new Error(r.error.msg);
    return r.block!.outputs[output] as number[];
  };

  it('has a type word for a series that is a table, and tells a script which outputs the block writes', () => {
    expect(blockTypeText(parseBlockType('byte[16] table'))).toBe('byte[16] table');
    expect(blockTypeText(parseBlockType('sword[count] dec table'))).toBe('sword[count] dec table');
    expect(parseBlockType('byte[] table')).toEqual({ kind: 'list', of: { kind: 'num', of: 'byte' }, table: true });
    const why = (s: string) => { try { parseBlockType(s); return 'ok'; } catch (e) { return (e as Error).message; } };
    expect(why('byte table')).toBe('table is for a series of numbers: byte[] table, word[16] table');
    expect(why('text[] table')).toBe('table is for a series of numbers: byte[] table, word[16] table');
    expect(why('word[] lohi table')).toBe('a series that is lohi is two tables already: table is for one');
    expect(why('word[] table lohi')).toBe('a series that is lohi is two tables already: table is for one');
    expect(why('{ t: byte[] table }')).toBe('table is for a whole input or output, not inside a series or a record');
    const src = lines('// @out a: byte[]', '// @out b: byte[]', 'print(block.writes("a"), block.writes("b"));');
    expect(runJs(env, script(src), { block: { inputs: {}, outputs: ['a'] } }).prints).toEqual(['true false']);
    expect(runJs(env, script(src), { block: { inputs: {} } }).prints).toEqual(['true true']);
    expect(runJs(env, script(src)).prints).toEqual(['true true']);
    expect(runJs(env, script(lines('// @out a: byte[]', 'block.writes("c");'))).error?.msg).toBe('ReferenceError: block.writes: the script declares no output "c" (it has a)');
  });

  it('has a type word for how many numbers of a series an output writes a line, and writes them so', () => {
    expect(blockTypeText(parseBlockType('byte[] 40 a line'))).toBe('byte[] 40 a line');
    expect(blockTypeText(parseBlockType('byte[16] dec table 4 A Line'))).toBe('byte[16] dec table 4 a line');
    expect(parseBlockType('word[] lohi 16 a line')).toEqual({ kind: 'list', of: { kind: 'num', of: 'word' }, lohi: true, line: 16 });
    const why = (s: string) => { try { parseBlockType(s); return 'ok'; } catch (e) { return (e as Error).message; } };
    expect(why('byte 40 a line')).toBe('40 a line is for a series of numbers: byte[] 40 a line');
    expect(why('text[] 40 a line')).toBe('40 a line is for a series of numbers: byte[] 40 a line');
    expect(why('byte[] 0 a line')).toBe('0 a line: 1 to 64 numbers a line');
    expect(why('byte[] 65 a line')).toBe('65 a line: 1 to 64 numbers a line');
    expect(why('byte[] 4 a line 8 a line')).toBe('how many a line is said twice');
    expect(why('{ t: byte[] 4 a line }')).toBe('a line\'s numbers are said for a whole input or output, not inside a series or a record');
    expect(why('byte[] 40')).toBe('"40" after the type is not understood');
    expect(why('code 40 a line')).toMatch(/after code is not understood/);
    // written 40 a line, the last line what is left
    const s: BlockScript = { name: 't', code: 'js', source: lines('// @out t: byte[] 4 a line', 'block.output("t", [1, 2, 3, 4, 5, 6]);') };
    const text = lines('* = $1000', 'start:  rts', '// @script t', '// @out t = tab', '// @endscript', '');
    const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    const job = scriptBlockJob(world, asmScriptBlocks(files).blocks[0], s), prep = scriptBlockPrepare(job);
    const plan = scriptBlockFinish(job, prep, runJs(env, script(s.source), { block: { inputs: {} } }).block!, sources(text));
    expect(plan.problems).toEqual([]);
    expect(plan.text).toContain(lines('// @block data', 'tab:', '        // t: byte[] 4 a line', '        .byte $01, $02, $03, $04', '        .byte $05, $06', '// @end'));

    // as many a line as an input says: a number input, and not itself
    expect(parseBlockType('byte[] cols a line')).toEqual({ kind: 'list', of: { kind: 'num', of: 'byte' }, line: 'cols' });
    expect(blockTypeText(parseBlockType('byte[] cols A Line'))).toBe('byte[] cols a line');
    expect(scriptBlockSpec(lines('// @in cols: byte = 3', '// @out t: byte[] cols a line'), 'js').problems).toEqual([]);
    expect(scriptBlockSpec(lines('// @in cols: text = "3"', '// @out t: byte[] cols a line'), 'js').problems.map(x => x.msg)).toEqual(['t: "cols" in its type is no input that is a number (declare it: @in cols: word = 16), or an output that is one (@out cols: number)']);
    expect(scriptBlockSpec('// @out t: byte[] rows a line', 'js').problems.map(x => x.msg)).toEqual(['t: "rows" in its type is no input that is a number (declare it: @in rows: word = 16), or an output that is one (@out rows: number)']);
    // 3 a line from the input; one of 100 writes 64 a line
    const by = (cols: number) => {
      const sc: BlockScript = { name: 'u', code: 'js', source: lines('// @in cols: byte = 3', '// @out t: byte[] cols a line', 'block.output("t", Array.from({ length: 130 }, (_, i) => i & 7));') };
      const tx = lines('* = $1000', 'start:  rts', '// @script u', `// @in cols = ${cols}`, '// @out t = tab', '// @endscript', '');
      const fl = [{ path: 'main.asm', text: tx }], wd = blockWorld(checkAsm({ 'main.asm': tx }, 'main.asm', 'kickass'), fl, 'kickass');
      const jb = scriptBlockJob(wd, asmScriptBlocks(fl).blocks[0], sc), pr = scriptBlockPrepare(jb);
      const pl = scriptBlockFinish(jb, pr, runJs(env, script(sc.source), { block: { inputs: pr.inputs } }).block!, sources(tx));
      return pl.text.split('\n').filter(l => /^\s+\.byte /.test(l)).map(l => l.split(',').length);
    };
    expect(by(3).slice(0, 2)).toEqual([3, 3]);
    expect(by(3).length).toBe(44);
    expect(by(100)).toEqual([64, 64, 2]);
  });

  it('writes an output that is a table as a block marked table', () => {
    const s: BlockScript = { name: 't', code: 'js', source: lines('// @out t: byte[3] table', 'block.output("t", [1, 2, 3]);') };
    const text = lines('* = $1000', 'start:  rts', '// @script t', '// @out t = tab', '// @endscript', '');
    const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    const job = scriptBlockJob(world, asmScriptBlocks(files).blocks[0], s), prep = scriptBlockPrepare(job);
    const plan = scriptBlockFinish(job, prep, runJs(env, script(s.source), { block: { inputs: {} } }).block!, sources(text));
    expect(plan.problems).toEqual([]);
    expect(plan.text).toContain(lines('// @block table', 'tab:', '        // t: byte[3] table', '        .byte $01, $02, $03', '// @end'));
  });

  for (const code of ['js', 'py'] as const) {
    it(`${code}: declares its shapes' inputs and the table as bytes, words and low/high tables`, () => {
      const t = tpl(code), spec = scriptBlockSpec(t.source, code);
      expect(t.title).toBe('Waveforms, for a script block');
      expect(spec.problems).toEqual([]);
      expect(spec.inputs.map(p => `${p.name}: ${p.typeText} = ${p.default}`)).toEqual(['shape: text of sine|cosine|triangle|saw|sawdown|square|trapezoid|harmonics|noise|bounce|halfwave|bump|parabola|circle|bell|sinc|exp|log|smooth|easein|easeout|easeinout|ball|elastic = "sine"', 'count: word = 256', 'low: number = 0', 'high: number = 255', 'waves: number = 1', 'phase: number = 0', 'duty: number = 50', 'slope: number = 25',
        'harmonics: sbyte[] = [100, 0, 33, 0, 20]', 'envelope: text of none|attack|decay|swell|damp = "none"', 'steps: word = 0', 'noise: number = 0', 'seed: word = 1', 'rounding: text of round|floor|ceil = "round"', 'invert: bool = false', 'reverse: bool = false', 'mirror: bool = false', 'overshoot: bool = false']);
      expect(spec.outputs.map(p => `${p.name}: ${p.typeText}`)).toEqual(['wave: byte[count] table', 'words: word[count]', 'lohi: word[count] lohi', 'size: number']);
      expect(waveformFits({ name: 'waveform', source: t.source, code })).toBe(true);
      const sine = (code === 'js' ? JS_TEMPLATES : PY_TEMPLATES).find(x => x.name === 'table_sine')!;
      expect(waveformFits({ name: 'table_sine', source: sine.source, code })).toBe(false);
      // run by itself: every output, from the declarations' values
      const alone = (code === 'js' ? runJs : runPy)(env, { source: t.source, pads: [] });
      expect(alone.error).toBeUndefined();
      expect(Object.keys(alone.block!.outputs)).toEqual(['wave', 'words', 'lohi', 'size']);
      expect((alone.block!.outputs.wave as number[]).slice(0, 4)).toEqual([128, 131, 134, 137]);
      expect(alone.prints).toEqual(['256 values of sine, 0 to 255: a script block writes them into the source']);
    });
  }

  it('makes each shape the same in JavaScript and Python, with every input', () => {
    const shapes = ['sine', 'cosine', 'triangle', 'saw', 'sawdown', 'square', 'trapezoid', 'harmonics', 'noise', 'bounce', 'halfwave', 'bump', 'parabola', 'circle', 'bell', 'sinc', 'exp', 'log', 'smooth', 'easein', 'easeout', 'easeinout', 'ball', 'elastic'];
    const more: Partial<typeof DEFAULTS>[] = [{}, { count: 64, waves: 2.5, phase: 45 }, { invert: true, envelope: 'damp' }, { reverse: true, mirror: true, steps: 5 }, { noise: 20, seed: 7, rounding: 'floor' },
      { low: -100, high: 100, rounding: 'ceil', envelope: 'swell' }, { duty: 30, slope: 10, harmonics: [100, -50, 25], overshoot: true, envelope: 'attack' }];
    for (const shape of shapes) for (const m of more) {
      const inputs = { ...m, shape };
      expect(values('py', inputs), `${shape} ${JSON.stringify(m)}`).toEqual(values('js', inputs));
    }
    expect(values('py', { shape: 'sine', count: 1000, low: -1000, high: 30000 }, 'words')).toEqual(values('js', { shape: 'sine', count: 1000, low: -1000, high: 30000 }, 'words'));
  });

  it('makes the shapes, and turns, mirrors, steps, damps and adds noise to them', () => {
    const v = (i: Partial<typeof DEFAULTS>) => values('js', { count: 8, ...i });
    expect(v({ shape: 'saw' })).toEqual([0, 13, 25, 38, 50, 63, 75, 88]);
    expect(v({ shape: 'sawdown' })).toEqual([100, 88, 75, 63, 50, 38, 25, 13]);
    expect(v({ shape: 'saw', invert: true })).toEqual(v({ shape: 'sawdown' }));
    expect(v({ shape: 'square', duty: 25 })).toEqual([100, 100, 0, 0, 0, 0, 0, 0]);
    expect(v({ shape: 'Pulse', duty: 25 })).toEqual([100, 100, 0, 0, 0, 0, 0, 0]);
    expect(v({ shape: 'trapezoid', duty: 50, slope: 0 })).toEqual(v({ shape: 'square' }));
    expect(v({ shape: 'trapezoid', duty: 50, slope: 50 })).toEqual(v({ shape: 'triangle' }));
    expect(v({ shape: 'sine', phase: 90 })).toEqual(v({ shape: 'cosine' }));
    expect(v({ shape: 'HALFSINES' })).toEqual(v({ shape: 'bounce' }));
    expect(v({ shape: 'saw', reverse: true })).toEqual([88, 75, 63, 50, 38, 25, 13, 0]);
    expect(v({ shape: 'saw', mirror: true })).toEqual([0, 13, 25, 38, 38, 25, 13, 0]);
    expect(v({ shape: 'saw', steps: 3 })).toEqual([0, 0, 50, 50, 50, 50, 100, 100]);
    expect(v({ shape: 'saw', rounding: 'floor' })).toEqual([0, 12, 25, 37, 50, 62, 75, 87]);
    expect(v({ shape: 'saw', rounding: 'ceil' })).toEqual([0, 13, 25, 38, 50, 63, 75, 88]);
    // an envelope draws a swing to the middle, a hump to low
    expect(v({ shape: 'sine', envelope: 'decay' }).at(-1)).toBe(50);
    expect(v({ shape: 'bounce', envelope: 'decay' }).at(-1)).toBe(0);
    expect(v({ shape: 'square', envelope: 'attack' })[0]).toBe(50);
    // noise: the same seed, the same noise
    expect(v({ shape: 'sine', noise: 30, seed: 5 })).toEqual(v({ shape: 'sine', noise: 30, seed: 5 }));
    expect(v({ shape: 'sine', noise: 30, seed: 5 })).not.toEqual(v({ shape: 'sine', noise: 30, seed: 6 }));
    // past high it stops there, unless overshoot
    expect(Math.max(...v({ shape: 'elastic', count: 32 }))).toBe(100);
    expect(Math.max(...v({ shape: 'elastic', count: 32, overshoot: true }))).toBeGreaterThan(100);
    // harmonics go from low to high
    const h = v({ shape: 'harmonics', count: 64 });
    expect([Math.min(...h), Math.max(...h)]).toEqual([0, 100]);
    // signed: each value its two's complement
    expect(values('js', { shape: 'square', count: 4, low: -2, high: 2 })).toEqual([2, 2, 0xfe, 0xfe]);
    expect(values('js', { shape: 'square', count: 4, low: -2, high: 2 }, 'words')).toEqual([2, 2, 0xfffe, 0xfffe]);
  });

  it('says what it cannot make, and makes only the outputs the block writes', () => {
    const msg = (i: Partial<typeof DEFAULTS>, outputs?: string[]) => wave('js', i, outputs).error?.msg;
    expect(msg({ shape: 'wobble' })).toMatch(/^Error: there is no shape "wobble": sine, cosine, triangle, saw, sawdown, square, trapezoid, harmonics, noise, bounce/);
    expect(msg({ envelope: 'up' })).toBe('Error: there is no envelope "up": none, attack, decay, swell, damp');
    expect(msg({ rounding: 'half' })).toBe('Error: rounding "half": round, floor or ceil');
    expect(msg({ count: 0 })).toBe('Error: a table has 1 value at least');
    expect(msg({ waves: 0 })).toBe('Error: waves 0: more than 0');
    expect(msg({ shape: 'trapezoid', duty: 50, slope: 60 })).toBe('Error: a trapezoid of duty 50 and slope 60: the slope 0 to the duty, the two 100 at most together');
    expect(msg({ high: 300 })).toBe('Error: the values go from 0 to 300, and a byte holds 0 to 255: write the table as words (the output words or lohi), or give low and high that fit');
    expect(msg({ low: -10, high: 200 })).toBe('Error: the values go from -10 to 200, and a byte holds -128 to 127: write the table as words (the output words or lohi), or give low and high that fit');
    expect(wave('py', { high: 300 }).error?.msg).toBe('ValueError: the values go from 0 to 300, and a byte holds 0 to 255: write the table as words (the output words or lohi), or give low and high that fit');
    expect(msg({ high: 300 }, ['words'])).toBeUndefined();
    for (const code of ['js', 'py'] as const) {
      expect(Object.keys(wave(code, {}, ['lohi']).block!.outputs)).toEqual(['lohi']);
      expect(Object.keys(wave(code, {}, ['wave', 'size']).block!.outputs)).toEqual(['wave', 'size']);
    }
  });

  // the curves Insert block makes: the block's lines before the script has run (what asmCurve works out) are the lines
  // of its run, and the program holds asmCurve's bytes
  const CURVES: { c: AsmCurve; as: AsmDataAs }[] = [
    { c: { shape: 'sine', count: 256, low: 0, high: 255, waves: 1 }, as: 'bytes' },
    { c: { shape: 'cosine', count: 64, low: 0, high: 320, waves: 2 }, as: 'words' },
    { c: { shape: 'bounce', count: 40, low: 50, high: 229, waves: 3 }, as: 'bytes' },
    { c: { shape: 'triangle', count: 48, low: 0, high: 199, waves: 1.5 }, as: 'bytes' },
    { c: { shape: 'sine', count: 100, low: -100, high: 100, waves: 1 }, as: 'bytes' },
    { c: { shape: 'sine', count: 32, low: 24, high: 320, waves: 1 }, as: 'lohi' },
    { c: { shape: 'triangle', count: 25, low: -1000, high: 1000, waves: 0.5 }, as: 'words' },
    { c: { shape: 'bounce', count: 30, low: -300, high: 300, waves: 1 }, as: 'lohi' },
    { c: { shape: 'sine', count: 63, low: 1, high: 127, waves: 0.25 }, as: 'bytes' },
  ];
  for (const code of ['js', 'py'] as const) for (const lang of ['kickass', '64tass'] as const) {
    it(`${code}, ${lang}: a curve's block run is the block shown before, and holds asmCurve's bytes`, async () => {
      const t = tpl(code), s: BlockScript = { name: 'waveform', source: t.source, code }, text = SRC(lang);
      const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
      for (const { c, as } of CURVES) {
        const b = asmWaveformBlock(c, as, 'curve', lang);
        if ('problem' in b) throw new Error(b.problem);
        const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: s, ins: b.ins, outs: b.outs };
        const prep = scriptBlockPrepare(job), draft = scriptBlockFinish(job, prep, b.gives, sources(text), null, true);
        expect(draft.problems, JSON.stringify(c)).toEqual([]);
        const { plan } = await scriptBlockRun(job, sources(text), (inputs) => {
          const r = (code === 'js' ? runJs : runPy)(env, { source: s.source, pads: [] }, { block: { inputs, outputs: [b.output] } });
          return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
        });
        expect(plan.problems, JSON.stringify(c)).toEqual([]);
        expect(plan.ok).toBe(true);
        expect(plan.text, JSON.stringify(c)).toBe(draft.text);
        const ch = checkAsm({ 'main.asm': plan.newText }, 'main.asm', lang), r = asmCurve(c, as, lang);
        if ('problem' in r) throw new Error(r.problem);
        const at = (n: string, len: number) => [...ch.asm.mem.subarray(ch.names.get(n)!, ch.names.get(n)! + len)];
        if (as === 'lohi') expect([...at('curve_lo', c.count), ...at('curve_hi', c.count)], JSON.stringify(c)).toEqual([...r.bytes]);
        else expect(at('curve', r.bytes.length), JSON.stringify(c)).toEqual([...r.bytes]);
      }
    });
  }

  it('is written with the curve\'s inputs and the output for how the values are written', () => {
    const b = asmWaveformBlock({ shape: 'sine', count: 16, low: 0, high: 100, waves: 1 }, 'bytes', 'sine', 'kickass');
    if ('problem' in b) throw new Error(b.problem);
    expect([b.ins, b.outs, b.output]).toEqual([{ shape: '"sine"', count: '16', low: '0', high: '100', waves: '1' }, { wave: 'sine' }, 'wave']);
    expect(b.gives.outputs.wave).toEqual([50, 69, 85, 96, 100, 96, 85, 69, 50, 31, 15, 4, 0, 4, 15, 31]);
    const w = asmWaveformBlock({ shape: 'bounce', count: 4, low: -2, high: 300, waves: 1 }, 'lohi', 'b', 'kickass');
    if ('problem' in w) throw new Error(w.problem);
    expect([w.outs, w.gives.outputs.lohi]).toEqual([{ lohi: 'b' }, [0xfffe, 212, 300, 212]]);
    expect(asmWaveformBlock({ shape: 'sine', count: 16, low: 0, high: 300, waves: 1 }, 'bytes', 's', 'kickass')).toEqual({ problem: 'a byte holds -128 to 127 (signed) or 0 to 255: 300 does not fit' });
    const text = SRC('kickass'), files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: { name: 'waveform', source: tpl('js').source, code: 'js' }, ins: b.ins, outs: b.outs };
    const draft = scriptBlockFinish(job, scriptBlockPrepare(job), b.gives, sources(text), null, true);
    expect(draft.text.split('\n').slice(0, 13)).toEqual(['// @script waveform', '// @in  shape = "sine"', '// @in  count = 16', '// @in  low   = 0', '// @in  high  = 100', '// @in  waves = 1', '// @out wave  = sine',
      expect.stringMatching(/^\/\/ @generated [0-9a-f]{8} [0-9a-f]{8} - Mimir wrote the lines/), '// @block table', 'sine:', '        // wave: byte[count] table · the table as bytes', '        .byte $32, $45, $55, $60, $64, $60, $55, $45', '        .byte $32, $1f, $0f, $04, $00, $04, $0f, $1f']);
    expect(draft.verified).toBeNull();
  });
});
