/* Colour tables (spec 10.7, Färgtabeller): the colours' darker and lighter steps, a table's colours and its frames for
 * each effect, the script colortable in JavaScript and Python (the same bytes as colorTableFrames from the same
 * inputs), and the block Insert block → Table → Colours writes: the lines shown before the run are the run's, the
 * program holds the frames, a frame a line. The mark's word colours (`@block table colours=14`, which the editor draws
 * as colours) and the script type's (`byte[] colours size a line`). */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import {
  ASM_COLOURS_ROW_MAX, asmBlockMarks, asmBlockText, asmColoursEdits, asmTypeEdits, asmTypeTarget, blockTypeText, scriptOutColours, parseBlockType, scriptBlockTables, COLOR_DARKER, COLOR_EFFECTS, COLOR_LIGHTER, COLOR_LUMA, COLOR_RAMPS, COLOR_TABLE_DEFAULTS, COLORTABLE_JS, COLORTABLE_PY, JS_TEMPLATES, PY_TEMPLATES, asmColorTableBlock, blockWorld, checkAsm, colorTableColors, colorTableFrames, colortableFits,
  runJs, runPy, scriptBlockFinish, scriptBlockPrepare, scriptBlockRun, scriptBlockSpec, type BlockScript, type ColorTable, type ScriptBlockJob, type ScriptEnv, type ScriptLang, type Vfs,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const env: ScriptEnv = { files: [], names: new Map() };
const ct = (c: Partial<ColorTable>): ColorTable => ({ ...COLOR_TABLE_DEFAULTS, ...c });
const frames = (c: Partial<ColorTable>) => { const r = colorTableFrames(ct(c)); if ('problem' in r) throw new Error(r.problem); return r.frames; };
const problem = (c: Partial<ColorTable>) => { const r = colorTableFrames(ct(c)); return 'problem' in r ? r.problem : 'none'; };

describe('the colours of a colour table', () => {
  it('steps each colour darker to black and lighter to white, by brightness', () => {
    for (let c = 0; c < 16; c++) {
      // (a step darker is never brighter, and every colour gets to black and to white)
      expect(COLOR_LUMA[COLOR_DARKER[c]]).toBeLessThanOrEqual(COLOR_LUMA[c]);
      expect(COLOR_LUMA[COLOR_LIGHTER[c]]).toBeGreaterThanOrEqual(COLOR_LUMA[c]);
      let d = c, l = c;
      for (let k = 0; k < 8; k++) { d = COLOR_DARKER[d]; l = COLOR_LIGHTER[l]; }
      expect([d, l]).toEqual([0, 1]);
    }
    expect(COLOR_RAMPS.every(r => r.colors.every(c => c >= 0 && c <= 15))).toBe(true);
    expect(new Set(COLOR_RAMPS.find(r => r.id === 'luma')!.colors).size).toBe(16);
  });

  it('turns, mirrors, stretches, repeats and makes the table so long', () => {
    expect(colorTableColors(ct({ colors: [6, 14, 3, 1] }))).toEqual([6, 14, 3, 1]);
    expect(colorTableColors(ct({ colors: [6, 14, 3, 1], mirror: true }))).toEqual([6, 14, 3, 1, 3, 14, 6]);
    expect(colorTableColors(ct({ colors: [6, 14, 3], reverse: true, mirror: true }))).toEqual([3, 14, 6, 14, 3]);
    expect(colorTableColors(ct({ colors: [1, 2], stretch: 3 }))).toEqual([1, 1, 1, 2, 2, 2]);
    expect(colorTableColors(ct({ colors: [1, 2], repeat: 3 }))).toEqual([1, 2, 1, 2, 1, 2]);
    expect(colorTableColors(ct({ colors: [1, 2, 3], length: 7 }))).toEqual([1, 2, 3, 1, 2, 3, 1]);
    expect(colorTableColors(ct({ colors: [1, 2, 3], length: 2 }))).toEqual([1, 2]);
    expect(colorTableColors(ct({ colors: [] }))).toEqual({ problem: 'colors: one colour at least' });
    expect(colorTableColors(ct({ colors: [1, 16] }))).toEqual({ problem: 'colors: 16 is no colour: 0 to 15' });
    expect(colorTableColors(ct({ colors: [1], length: 1001 }))).toEqual({ problem: 'the table has 1001 colours: 1000 at most' });
  });

  it('makes frames for each effect, as many as it needs to come round', () => {
    expect(frames({ colors: [1, 2, 3] })).toEqual([[1, 2, 3]]);
    expect(frames({ colors: [1, 2, 3], effect: 'cycle' })).toEqual([[1, 2, 3], [3, 1, 2], [2, 3, 1]]);
    expect(frames({ colors: [1, 2, 3], effect: 'cycle', step: -1 })).toEqual([[1, 2, 3], [2, 3, 1], [3, 1, 2]]);
    // (a step that does not go into the table comes round once it has been round as often as it needs)
    expect(frames({ colors: [1, 2, 3, 4], effect: 'cycle', step: 2 })).toEqual([[1, 2, 3, 4], [3, 4, 1, 2]]);
    expect(frames({ colors: [1, 2, 3, 4, 5, 6], effect: 'cycle', step: 4 }).length).toBe(3);
    expect(frames({ colors: [1, 2, 3], effect: 'pingpong' })).toEqual([[1, 2, 3], [3, 1, 2], [2, 3, 1], [3, 1, 2]]);
    expect(frames({ colors: [1], effect: 'fadeout' })).toEqual([[1], [15], [12], [11], [0]]);
    expect(frames({ colors: [7, 1], effect: 'fadeout' })).toEqual([[7, 1], [10, 15], [8, 12], [2, 11], [9, 0], [0, 0]]);
    expect(frames({ colors: [1], effect: 'fadeout', frames: 3 })).toEqual([[1], [12], [0]]);
    expect(frames({ colors: [1], effect: 'fadein' })).toEqual([[0], [11], [12], [15], [1]]);
    expect(frames({ colors: [0], effect: 'fadewhite' })).toEqual([[0], [11], [12], [15], [1]]);
    expect(frames({ colors: [6], effect: 'flash' })).toEqual([[6], [14], [3], [1], [3], [14]]);
    expect(frames({ colors: [3], effect: 'pulse' })).toEqual([[3], [14], [6], [0], [6], [14]]);
    expect(frames({ colors: [5, 6, 7], effect: 'grow' })).toEqual([[0, 0, 0], [5, 0, 0], [5, 6, 0], [5, 6, 7]]);
    expect(frames({ colors: [5, 6, 7], effect: 'grow', back: 11 })[1]).toEqual([5, 11, 11]);
    // (sparkle: the same seed, the same sparkles)
    const s = frames({ colors: [6, 6, 6, 6, 6, 6, 6, 6], effect: 'sparkle' });
    expect(s.length).toBe(16);
    expect(s.flat().filter(c => c === 1).length).toBeGreaterThan(0);
    expect(s.flat().every(c => c === 1 || c === 6)).toBe(true);
    expect(frames({ colors: [6, 6, 6, 6, 6, 6, 6, 6], effect: 'sparkle' })).toEqual(s);
    expect(frames({ colors: [6, 6, 6, 6, 6, 6, 6, 6], effect: 'sparkle', seed: 2 })).not.toEqual(s);
    // (shine: a light from before the first colour to after the last, three colours each side of its middle)
    const sh = frames({ colors: [6, 6, 6, 6], effect: 'shine' });
    expect(sh.length).toBe(10);
    expect(sh[0]).toEqual([6, 6, 6, 6]);
    expect(sh[3]).toEqual([1, 3, 14, 6]);
    expect(sh[9]).toEqual([6, 6, 6, 6]);
    expect(frames({ colors: [6, 6, 6, 6], effect: 'shine', step: -1 })[3]).toEqual([6, 14, 3, 1]);
  });

  it('says what cannot be', () => {
    expect(problem({ effect: 'spin' as never })).toBe(`there is no effect "spin": ${COLOR_EFFECTS.join(', ')}`);
    expect(problem({ effect: 'cycle', step: 0 })).toBe('step: not 0 for cycle (how many places the colours move a frame)');
    expect(problem({ back: 16, effect: 'grow' })).toBe('back: 16 is no colour: 0 to 15');
    expect(problem({ colors: [1], length: 1000, effect: 'cycle', frames: 70 })).toBe('70 frames of 1000 colours are 70000 bytes: 65536 at most (fewer frames, or a shorter table)');
    expect(problem({ effect: 'rotate' as never })).toBe('none');
  });
});

describe('the script colortable', () => {
  beforeAll(async () => { await loadPython(); });
  const tpl = (code: 'js' | 'py') => (code === 'js' ? COLORTABLE_JS : COLORTABLE_PY);
  const inputsOf = (c: ColorTable) => ({ ...c, colors: [...c.colors] });
  const run = (code: 'js' | 'py', c: ColorTable, outputs = ['colors', 'frames', 'size', 'count']) => {
    const r = (code === 'js' ? runJs : runPy)(env, { source: tpl(code).source, pads: [] }, { block: { inputs: inputsOf(c), outputs } });
    if (r.error) throw new Error(r.error.msg);
    return { out: r.block!.outputs, prints: r.prints };
  };

  for (const code of ['js', 'py'] as const) {
    it(`${code}: declares the colours, the effect and what is done to them, and the table, its frames and their sizes`, () => {
      const t = tpl(code), spec = scriptBlockSpec(t.source, code);
      expect(spec.problems).toEqual([]);
      expect(t.title).toBe('Colour tables, for a script block');
      expect((code === 'js' ? JS_TEMPLATES : PY_TEMPLATES).filter(x => x.name === 'colortable')).toEqual([t]);
      expect(spec.inputs.map(p => `${p.name}: ${p.typeText} = ${p.default}`)).toEqual(['colors: byte[] = [6, 14, 3, 1, 3, 14, 6]', 'effect: text of none|cycle|pingpong|fadeout|fadein|fadewhite|flash|pulse|grow|sparkle|shine = "none"', 'frames: word = 0', 'step: sbyte = 1', 'stretch: byte = 1', 'mirror: bool = false', 'reverse: bool = false',
        'repeat: byte = 1', 'length: word = 0', 'back: byte = 0', 'spark: byte = 1', 'seed: word = 1', 'nibble: text of low|high|both = "low"']);
      expect(spec.outputs.map(p => `${p.name}: ${p.typeText}`)).toEqual(['colors: byte[] colours size a line', 'frames: byte[] colours size a line', 'size: number', 'count: number']);
      expect(colortableFits({ source: t.source, code })).toBe(true);
      const wave = (code === 'js' ? JS_TEMPLATES : PY_TEMPLATES).find(x => x.name === 'waveform')!;
      expect(colortableFits({ source: wave.source, code })).toBe(false);
      // run by itself: every output, from the declarations' values (which are colorTableFrames' own)
      const alone = (code === 'js' ? runJs : runPy)(env, { source: t.source, pads: [] });
      expect(alone.error).toBeUndefined();
      expect(alone.block!.outputs).toEqual({ colors: [6, 14, 3, 1, 3, 14, 6], frames: [6, 14, 3, 1, 3, 14, 6], size: 7, count: 1 });
      expect(alone.prints).toEqual(['7 colours, 1 frame of none: a script block writes them into the source']);
    });
  }

  // the same frames in JavaScript, in Python and in colorTableFrames: every effect, with what is done to the table
  const CASES: Partial<ColorTable>[] = [
    ...COLOR_EFFECTS.map(effect => ({ effect })),
    ...COLOR_EFFECTS.map(effect => ({ effect, colors: [0, 9, 2, 8, 10, 7, 1], mirror: true, stretch: 2 })),
    ...COLOR_EFFECTS.map(effect => ({ effect, colors: [5, 13], frames: 5, step: -2, nibble: 'high' as const })),
    ...COLOR_EFFECTS.map(effect => ({ effect, colors: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0], repeat: 2, length: 40, nibble: 'both' as const, seed: 77, spark: 7, back: 11, step: 3 })),
    { effect: 'cycle', colors: [3], frames: 4 },
    { effect: 'pingpong', colors: [3] },
    { effect: 'flash', colors: [1, 1] },
    { effect: 'pulse', colors: [0, 0] },
    { effect: 'shine', colors: [9, 9, 9], step: 4 },
    { effect: 'fade' as never, colors: [7] },
  ];
  for (const code of ['js', 'py'] as const) {
    it(`${code}: makes the frames colorTableFrames makes`, () => {
      for (const c of CASES) {
        const want = colorTableFrames(ct(c));
        if ('problem' in want) throw new Error(`${JSON.stringify(c)}: ${want.problem}`);
        const put = (v: number) => (c.nibble === 'high' ? v << 4 : c.nibble === 'both' ? (v << 4) | v : v);
        const { out } = run(code, ct(c));
        expect(out, JSON.stringify(c)).toEqual({ colors: want.frames[0].map(put), frames: want.frames.flat().map(put), size: want.frames[0].length, count: want.frames.length });
      }
    });
    it(`${code}: says what cannot be as colorTableFrames does`, () => {
      for (const c of [{ effect: 'spin' }, { effect: 'cycle', step: 0 }, { colors: [] }, { colors: [16] }, { back: 16, effect: 'grow' }, { stretch: 0 }, { colors: [1], length: 1000, effect: 'cycle', frames: 70 }] as Partial<ColorTable>[]) {
        const want = colorTableFrames(ct(c));
        if (!('problem' in want)) throw new Error(JSON.stringify(c));
        const r = (code === 'js' ? runJs : runPy)(env, { source: tpl(code).source, pads: [] }, { block: { inputs: inputsOf(ct(c)), outputs: ['colors'] } });
        expect(r.error?.msg, JSON.stringify(c)).toContain(want.problem);
      }
      const r = (code === 'js' ? runJs : runPy)(env, { source: tpl(code).source, pads: [] }, { block: { inputs: inputsOf(ct({ nibble: 'middle' as never })), outputs: ['colors'] } });
      expect(r.error?.msg).toContain('nibble "middle": low, high or both');
    });
  }

  it('writes only the outputs the block writes, and always how many colours a frame has', () => {
    expect(Object.keys(run('js', ct({ effect: 'cycle' }), ['frames']).out)).toEqual(['frames', 'size']);
    expect(Object.keys(run('js', ct({}), ['colors']).out)).toEqual(['colors', 'size']);
  });
});

describe('a colour table as a block of the script colortable', () => {
  beforeAll(async () => { await loadPython(); });
  const sources = (text: string) => ({ vfs: { 'main.asm': text } as Vfs, main: 'main.asm' });
  const SRC = (lang: ScriptLang) => (lang === '64tass' ? lines('* = $1000', 'start   rts', '', 'after   .byte 1', '') : lines('* = $1000', 'start:  rts', '', 'after:  .byte 1', ''));
  const TABLES: Partial<ColorTable>[] = [
    { colors: [6, 14, 3, 1], mirror: true },
    { colors: [0, 9, 2, 8, 10, 7, 1], effect: 'cycle' },
    { colors: [1, 3, 14, 6], effect: 'fadeout', stretch: 2 },
    { colors: [2, 8, 7, 13, 5, 3, 14, 6, 4], effect: 'shine', step: -1, nibble: 'high' },
    { colors: [11, 12, 15, 1], effect: 'sparkle', frames: 4, seed: 9 },
    { colors: Array.from({ length: 70 }, (_, i) => i & 15), effect: 'pingpong', frames: 3 },
  ];
  for (const code of ['js', 'py'] as const) for (const lang of ['kickass', '64tass'] as const) {
    it(`${code}, ${lang}: the block's run is the block shown before, and the program holds its frames`, async () => {
      const t = code === 'js' ? COLORTABLE_JS : COLORTABLE_PY, s: BlockScript = { name: 'colortable', source: t.source, code }, text = SRC(lang);
      const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
      for (const c of TABLES) {
        const b = asmColorTableBlock(ct(c), 'bar');
        if ('problem' in b) throw new Error(b.problem);
        const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: s, ins: b.ins, outs: b.outs };
        const prep = scriptBlockPrepare(job), draft = scriptBlockFinish(job, prep, b.gives, sources(text), null, true);
        expect(draft.problems, JSON.stringify(c)).toEqual([]);
        expect(draft.warnings, JSON.stringify(c)).toEqual([]);
        const { plan } = await scriptBlockRun(job, sources(text), inputs => {
          const r = (code === 'js' ? runJs : runPy)(env, { source: s.source, pads: [] }, { block: { inputs, outputs: Object.keys(b.outs) } });
          return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
        });
        expect(plan.problems, JSON.stringify(c)).toEqual([]);
        expect(plan.warnings, JSON.stringify(c)).toEqual([]);
        expect(plan.text, JSON.stringify(c)).toBe(draft.text);
        const ch = checkAsm({ 'main.asm': plan.newText }, 'main.asm', lang), at = ch.names.get('bar')!;
        const want = (c.effect ?? 'none') === 'none' ? b.gives.outputs.colors as number[] : b.gives.outputs.frames as number[];
        expect([...ch.asm.mem.subarray(at, at + want.length)], JSON.stringify(c)).toEqual(want);
        expect(ch.names.get('bar_size'), JSON.stringify(c)).toBe(b.frames[0].length);
        if ((c.effect ?? 'none') !== 'none') expect(ch.names.get('bar_count'), JSON.stringify(c)).toBe(b.frames.length);
        // (the frames: one a line, as many colours a line as a frame has, 64 at most)
        if ((c.effect ?? 'none') !== 'none') {
          const rows = plan.text.split('\n').filter(l => /^\s+\.byte /.test(l)).map(l => l.split(',').length);
          const n = b.frames[0].length;
          expect(n <= 64 ? rows : rows.slice(0, 1), JSON.stringify(c)).toEqual(n <= 64 ? rows.map(() => n) : [64]);
        }
      }
    });
  }

  it('is written with the colours, the effect and what is not the script\'s own value', () => {
    const b = asmColorTableBlock(ct({ colors: [6, 14, 3, 1], effect: 'cycle', stretch: 2, step: -1 }), 'bar');
    if ('problem' in b) throw new Error(b.problem);
    expect([b.ins, b.outs]).toEqual([{ colors: '[6, 14, 3, 1]', effect: '"cycle"', step: '-1', stretch: '2' }, { frames: 'bar', size: 'bar_size', count: 'bar_count' }]);
    const n = asmColorTableBlock(ct({ colors: [1, 2], nibble: 'high' }), 'tab');
    if ('problem' in n) throw new Error(n.problem);
    expect([n.ins, n.outs, n.gives.outputs.colors]).toEqual([{ colors: '[1, 2]', effect: '"none"', nibble: '"high"' }, { colors: 'tab', size: 'tab_size' }, [0x10, 0x20]]);
    expect(asmColorTableBlock(ct({ colors: [17] }), 'x')).toEqual({ problem: 'colors: 17 is no colour: 0 to 15' });
    const text = SRC('kickass'), files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: { name: 'colortable', source: COLORTABLE_JS.source, code: 'js' }, ins: b.ins, outs: b.outs };
    const draft = scriptBlockFinish(job, scriptBlockPrepare(job), b.gives, sources(text), null, true);
    expect(draft.text.split('\n').slice(0, 17)).toEqual(['// @script colortable', '// @in  colors  = [6, 14, 3, 1]', '// @in  effect  = "cycle"', '// @in  step    = -1', '// @in  stretch = 2', '// @out frames  = bar', '// @out size    = bar_size', '// @out count   = bar_count',
      expect.stringMatching(/^\/\/ @generated [0-9a-f]{8} [0-9a-f]{8} - Mimir wrote the lines/), '// @block table colours=8', 'bar:', '        // frames: byte[] colours size a line · every frame, one after the other, a frame a line',
      '        .byte $06, $06, $0e, $0e, $03, $03, $01, $01', '        .byte $06, $0e, $0e, $03, $03, $01, $01, $06', '        .byte $0e, $0e, $03, $03, $01, $01, $06, $06', '        .byte $0e, $03, $03, $01, $01, $06, $06, $0e', '        .byte $03, $03, $01, $01, $06, $06, $0e, $0e']);
  });

  it('lays an output out by an output that is a number, and says when a type names none', () => {
    expect(scriptBlockSpec(lines('// @out t: byte[] size a line', '// @out size: number'), 'js').problems).toEqual([]);
    expect(scriptBlockSpec(lines('// @out t: byte[] rows a line'), 'js').problems.map(x => x.msg)).toEqual(['t: "rows" in its type is no input that is a number (declare it: @in rows: word = 16), or an output that is one (@out rows: number)']);
    // (a count is an input's still)
    expect(scriptBlockSpec(lines('// @out t: byte[size]', '// @out size: number'), 'js').problems.map(x => x.msg)).toEqual(['t: "size" in its type is no input that is a number (declare it: @in size: word = 16)']);
  });
});

describe('the word colours: a block of colours, drawn as colours in the editor', () => {
  it('is read from a mark: a row a line, or rows of so many', () => {
    const src = lines('// @block table colours', 'a: .byte 1, 2', '// @end', '; @block data colors=14', 'b: .byte 3', '; @end', '// @block table colours=0 // a note', 'c: .byte 4', '// @end', '// @block table', 'd: .byte 5', '// @end');
    const { marks, warnings } = asmBlockMarks([{ path: 'm.asm', text: src }]);
    expect(marks.map(m => [m.kind, m.props.colours])).toEqual([['table', {}], ['data', { row: 14 }], ['table', {}], ['table', undefined]]);
    expect(warnings.map(w => [w.line, w.msg])).toEqual([[7, `@block: colours=0: 1 to ${ASM_COLOURS_ROW_MAX} colours a row`]]);
    expect(asmBlockMarks([{ path: 'm.asm', text: '// @block table colourful' }]).warnings[0].msg).toContain('(multicolor, hires, init=$xxxx, play=$xxxx, petscii, screen, colours, colours=14)');
  });

  it('is kept when the Inspector makes data a table and back, and goes with another type', () => {
    const src = lines('// @block table colours=14 // the bar', 'bar: .byte 6, 14', '// @end');
    const t = { file: 'm.asm', from: 1, to: 3, kind: 'table' as const, markLine: 1, endLine: 3 };
    expect(asmTypeEdits(src, t, 'data', 'kickass')).toEqual([{ line: 1, text: '// @block data colours=14 // the bar' }]);
    expect(asmTypeEdits(src, t, 'sprite', 'kickass')).toEqual([{ line: 1, text: '// @block sprite // the bar' }]);
  });

  it('is put on a mark and taken off by the Inspector\'s Colours, its other words and its comment kept', () => {
    const src = lines('// @block table // the bar', 'bar: .byte 6, 14', '// @end', '; @block data colours=14, other', 'b: .byte 1', '; @end', '// @block sprite', 'c: .fill 64, 0', '// @end');
    const { marks } = asmBlockMarks([{ path: 'm.asm', text: src }]);
    const at = (line: number) => asmTypeTarget(src, 'm.asm', line, null, marks)!;
    expect(asmColoursEdits(src, at(2), true)).toEqual([{ line: 1, text: '// @block table colours // the bar' }]);
    expect(asmColoursEdits(src, at(2), false)).toEqual([]);
    expect(asmColoursEdits(src, at(5), false)).toEqual([{ line: 4, text: '; @block data, other' }]);
    expect(asmColoursEdits(src, at(5), true)).toEqual([]);
    // (a sprite's mark, and lines with no mark: none)
    expect(asmColoursEdits(src, at(8), true)).toEqual([]);
    expect(asmColoursEdits('a: .byte 1', { file: 'm.asm', from: 1, to: 1, kind: null, markLine: null, endLine: null }, true)).toEqual([]);
  });

  it('is put in a script\'s output by the Inspector\'s Colours: a copy of colortable from before it (byte[] table) and back', () => {
    // (the lines of the template as it was put in projects on 2026-12-19 before colours, JavaScript and Python)
    const js = ['// @in  stretch: byte = 1 // each colour so many times', '// @out colors:  byte[] table             // the table: the first frame', '// @out frames:  byte[] table size a line // every frame, one after the other, a frame a line', '// @out size:    number                  // how many colours a frame has', 'block.output("frames", [])'].join('\n');
    const made = scriptOutColours(js, 'js', 'frames', true)!;
    expect(made.split('\n')[2]).toBe('// @out frames:  byte[] colours size a line // every frame, one after the other, a frame a line');
    expect(made.split('\n').filter((_, i) => i !== 2)).toEqual(js.split('\n').filter((_, i) => i !== 2));
    expect(scriptBlockSpec(made, 'js').outputs.find(o => o.name === 'frames')!.typeText).toBe('byte[] colours size a line');
    // (the comment kept where it was while there is room: two spaces fewer before it)
    expect(scriptOutColours(js, 'js', 'colors', true)!.split('\n')[1]).toBe('// @out colors:  byte[] colours           // the table: the first frame');
    // (and back: table again; the same source when the type says so already)
    // (the comment two spaces further on then: one space was all there was before it)
    expect(scriptOutColours(made, 'js', 'frames', false)).toBe(js.replace('size a line // every', 'size a line   // every'));
    expect(scriptOutColours(made, 'js', 'frames', true)).toBe(made);
    // (Python's comment, CRLF, a series with a count and no word table)
    const py = '# @out frames: byte[count] # the frames\r\n# @out size: number\r\n';
    expect(scriptOutColours(py, 'py', 'frames', true)).toBe('# @out frames: byte[count] colours # the frames\r\n# @out size: number\r\n');
    // (no such output, an output that is no series of bytes: null)
    expect(scriptOutColours(js, 'js', 'nothing', true)).toBeNull();
    expect(scriptOutColours(js, 'js', 'size', true)).toBeNull();
    expect(scriptOutColours('// @out w: word[] // words', 'js', 'w', true)).toBeNull();
  });

  it('is in the Inspector\'s target with the caret in the block (so it plays its frames), with its number', () => {
    const src = lines('// @block table colours=14', 'bar: .byte 6, 14', '// @end', '// @block data colours', 'b: .byte 1', '// @end', '// @block table', 'c: .byte 2', '// @end');
    const { marks } = asmBlockMarks([{ path: 'm.asm', text: src }]);
    expect(asmTypeTarget(src, 'm.asm', 2, null, marks)).toMatchObject({ from: 2, to: 2, kind: 'table', markLine: 1, colours: { row: 14 } });
    expect(asmTypeTarget(src, 'm.asm', 5, null, marks)).toMatchObject({ kind: 'data', markLine: 4, colours: {} });
    expect(asmTypeTarget(src, 'm.asm', 8, null, marks)?.colours).toBeUndefined();
  });

  it('is a script type for a series of bytes, written as a block marked colours (rows of as many as a line says)', () => {
    expect(blockTypeText(parseBlockType('byte[] colours size a line'))).toBe('byte[] colours size a line');
    expect(blockTypeText(parseBlockType('byte[16] table colors'))).toBe('byte[16] table colours');
    expect(() => parseBlockType('word[] colours')).toThrow('colours is for a series of bytes: byte[] colours');
    expect(() => parseBlockType('byte colours')).toThrow('colours is for a series of bytes: byte[] colours');
    expect(() => parseBlockType('byte[] colours colours')).toThrow('colours is said twice');
    expect(() => parseBlockType('{ c: byte[] colours }')).toThrow('colours is for a whole input or output');
    // (Insert block's values: the word on the mark, the lines as many a line as they are given)
    const b = asmBlockText({ kind: 'table', lang: '64tass', name: 'bar', bytes: new Uint8Array(0), at: null, values: ['$06', '$0e', '$03'], per: 2, colours: 3 });
    expect(b.text.split('\n').slice(0, 4)).toEqual(['; @block table colours=3', 'bar', '        .byte $06, $0e', '        .byte $03']);
    expect(asmBlockText({ kind: 'data', lang: 'kickass', name: 'c', bytes: new Uint8Array([1]), at: null, colours: true }).text.split('\n')[0]).toBe('// @block data colours');
  });

  it('marks a colortable block colours, as many a row as a frame has (more than a line\'s 64), and its tables say so', () => {
    // (100 colours, no effect: one row of 100, written 64 a line)
    const b = asmColorTableBlock(ct({ colors: [6, 14, 3, 1], stretch: 25 }), 'bar');
    if ('problem' in b) throw new Error(b.problem);
    const text = lines('* = $1000', 'start:  rts', '', 'after:  .byte 1', ''), files = [{ path: 'main.asm', text }];
    const world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: { name: 'colortable', source: COLORTABLE_JS.source, code: 'js' }, ins: b.ins, outs: b.outs };
    const draft = scriptBlockFinish(job, scriptBlockPrepare(job), b.gives, { vfs: { 'main.asm': text } as Vfs, main: 'main.asm' }, null, true);
    expect(draft.problems).toEqual([]);
    const out = draft.text.split('\n'), at = out.indexOf('// @block table colours=100');
    expect(at).toBeGreaterThan(0);
    expect(out[at + 1]).toBe('bar:');
    expect(out.slice(at + 3, at + 5).map(l => l.split(',').length)).toEqual([64, 36]);
    expect(scriptBlockTables(draft.text)).toEqual([{ label: 'bar', line: at + 2, end: at + 5, colours: true }]);
    // (a table not marked colours says nothing of them)
    expect(scriptBlockTables(draft.text.replace('// @block table colours=100', '// @block table')).map(t => t.colours)).toEqual([undefined]);
  });
});
