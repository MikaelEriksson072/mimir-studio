/* The alternatives of a script block's input (spec 10.7, Alternativ i en lista): a type that names the values it is
 * meant to be (`text of over|cut|after`, `byte of 1|2|4|8`), which an input's field offers as a list, as it does a
 * bool's true and false; which of them a value written is; what a block's inputs say of them; and the templates that
 * name theirs. */
import { describe, expect, it } from 'vitest';
import {
  ANIM_JS, ANIM_PY, COLORTABLE_JS, COLORTABLE_PY, COLOR_EFFECTS, JS_TEMPLATES, PY_TEMPLATES, asmScriptBlocks, blockChoiceOf, blockChoices, blockTypeText, blockValue, blockWorld, checkAsm, parseBlockType,
  scriptBlockJob, scriptBlockPrepare, scriptBlockSpec, type BlockScript,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const fails = (text: string) => { try { parseBlockType(text); return ''; } catch (e) { return (e as Error).message; } };

describe('a type that names the values it is meant to be', () => {
  it('is read and written back: words for a text, whole numbers for a number', () => {
    expect(parseBlockType('text of over|cut|after')).toEqual({ kind: 'text', enc: 'petscii', choices: ['over', 'cut', 'after'] });
    expect(parseBlockType('byte of 1|2|4|8')).toEqual({ kind: 'num', of: 'byte', choices: [1, 2, 4, 8] });
    expect(parseBlockType('sbyte dec of -1 | 0 | 1')).toEqual({ kind: 'num', of: 'sbyte', fmt: 'dec', choices: [-1, 0, 1] });
    expect(parseBlockType('number of 50|60')).toEqual({ kind: 'num', of: 'number', choices: [50, 60] });
    // (one alone, a word with digits and _, a text of a length)
    expect(parseBlockType('textsc[8] of mode_7')).toEqual({ kind: 'text', enc: 'screen', length: 8, choices: ['mode_7'] });
    for (const t of ['text of over|cut|after', 'byte of 1|2|4|8', 'sbyte dec of -1|0|1', 'textsc[8] of mode_7', 'word of 256|512']) expect(blockTypeText(parseBlockType(t)), t).toBe(t);
  });

  it('says what is wrong with it', () => {
    expect(fails('bool of true|false')).toContain('"of" names the values a text or a number can be (text of over|cut|after, byte of 1|2|4): this is a bool, which is true or false');
    expect(fails('byte[] of 1|2')).toContain('this is a series');
    expect(fails('sprite of a|b')).toContain('this is a sprite');
    expect(fails('text of')).toContain('a value is wanted after of: text of over|cut|after');
    expect(fails('text of over|')).toContain('a value is wanted after |');
    expect(fails('text of over|over')).toContain('over is named twice');
    expect(fails('text of over|"cut"')).toContain('is no word a text can be');
    expect(fails('byte of 1|x')).toContain('"x" is no number it can be: whole numbers in decimal (byte of 1|2|4)');
    expect(fails('byte of 1|300')).toContain('300 is not a byte (0 to 255)');
    expect(fails('byte of -1')).toContain('-1 is not a byte (0 to 255)');
    expect(fails('text of a|b of c')).toContain('the values it can be are named twice');
    // (a whole input's or output's only)
    expect(fails('text of a|b[]')).toContain('the values named after "of" are for a whole input or output');
    expect(fails('{ how: text of a|b }')).toContain('the values named after "of" are for a whole input or output');
  });

  it('is an offer, not a rule: another value is still that type\'s (the script says what it takes)', () => {
    expect(blockValue(parseBlockType('text of over|cut|after'), 'under', 'join')).toBe('under');
    expect(blockValue(parseBlockType('byte of 1|2|4'), 3, 'step')).toBe(3);
  });
});

describe('the list an input\'s field offers', () => {
  const bool = parseBlockType('bool'), join = parseBlockType('text of over|cut|after'), step = parseBlockType('byte of 1|2|4|8');

  it('is a bool\'s true and false, and the values a type names, each as it is written for the input', () => {
    expect(blockChoices(bool)).toEqual([{ value: 'true', label: 'true' }, { value: 'false', label: 'false' }]);
    expect(blockChoices(join)).toEqual([{ value: '"over"', label: 'over' }, { value: '"cut"', label: 'cut' }, { value: '"after"', label: 'after' }]);
    expect(blockChoices(step)).toEqual([{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '4', label: '4' }, { value: '8', label: '8' }]);
    for (const t of ['byte', 'text', 'byte[]', 'sprite[]', 'text[8]', '{ x: byte }']) expect(blockChoices(parseBlockType(t)), t).toBeNull();
  });

  it('knows which of them a value written is, however it is written; a name or another value is none', () => {
    expect(blockChoiceOf(bool, 'true')?.value).toBe('true');
    expect(blockChoiceOf(bool, ' false ')?.value).toBe('false');
    expect(blockChoiceOf(bool, 'FALSE')).toBeNull();   // (a name, as the values are read)
    expect(blockChoiceOf(bool, '1')?.value).toBe('true');
    expect(blockChoiceOf(bool, 'MULTI')).toBeNull();
    expect(blockChoiceOf(bool, '2')).toBeNull();
    expect(blockChoiceOf(join, '"cut"')?.label).toBe('cut');
    expect(blockChoiceOf(join, '"under"')).toBeNull();
    expect(blockChoiceOf(join, 'cut')).toBeNull();
    expect(blockChoiceOf(step, '$04')?.value).toBe('4');
    expect(blockChoiceOf(step, '2+2')?.value).toBe('4');
    expect(blockChoiceOf(step, '3')).toBeNull();
    expect(blockChoiceOf(step, 'STEP')).toBeNull();
    expect(blockChoiceOf(step, '')).toBeNull();
    expect(blockChoiceOf(parseBlockType('byte'), '4')).toBeNull();
  });
});

const PICK: BlockScript = { name: 'pick', code: 'js', source: lines(
  '// @about A table of a value, so many times',
  '// @in  mirror: bool = false                      // the table the other way round',
  '// @in  how:    text of over|cut|after = "over"   // how it is joined',
  '// @in  step:   byte of 1|2|4|8 = 2               // how far apart',
  '// @in  count:  byte = 4                          // how many',
  '// @out table:  byte[]                            // the values',
  'block.output("table", new Array(block.inputs.count).fill(block.inputs.step));',
) };
const SRC = (ins: string[]) => lines('BasicUpstart2(start)', '.const MULTI = 1', 'start:  rts', '// @script pick', ...ins, '// @out table = table', '// @endscript', '');

describe('a block\'s inputs', () => {
  const info = (ins: string[]) => {
    const text = SRC(ins), world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text }], 'kickass');
    const prep = scriptBlockPrepare(scriptBlockJob(world, asmScriptBlocks(world.files).blocks[0], PICK));
    return { rows: prep.info.map(i => [i.name, i.given, i.text, i.choices?.map(c => c.label).join(' ') ?? null, i.choice ?? null, i.own ?? null]), problems: prep.problems };
  };

  it('declare them: the type as it is written, the value when none is given', () => {
    const spec = scriptBlockSpec(PICK.source, 'js');
    expect(spec.problems).toEqual([]);
    expect(spec.inputs.map(p => [p.name, p.typeText, p.default])).toEqual([['mirror', 'bool', 'false'], ['how', 'text of over|cut|after', '"over"'], ['step', 'byte of 1|2|4|8', '2'], ['count', 'byte', '4']]);
    // (Python's comments too)
    expect(scriptBlockSpec('# @in how: text of over|cut = "cut"  # how\n', 'py').inputs.map(p => [p.typeText, p.default, p.comment])).toEqual([['text of over|cut', '"cut"', 'how']]);
  });

  it('say their alternatives, which of them is written, and the script\'s own value as the list says it', () => {
    // none given: each the script's own, which is one of them
    expect(info([])).toEqual({ problems: [], rows: [
      ['mirror', false, 'false', 'true false', 'false', 'false'], ['how', false, '"over"', 'over cut after', '"over"', 'over'], ['step', false, '2', '1 2 4 8', '2', '2'], ['count', false, '4', null, null, null],
    ] });
    // given: one of them; a name of the program and another value are none of them, and are read as before
    const given = info(['// @in mirror = MULTI', '// @in how = "after"', '// @in step = 3']);
    expect(given.problems).toEqual([]);
    expect(given.rows.slice(0, 3)).toEqual([['mirror', true, 'MULTI', 'true false', null, 'false'], ['how', true, '"after"', 'over cut after', '"after"', 'over'], ['step', true, '3', '1 2 4 8', null, '2']]);
  });
});

describe('the templates', () => {
  const choicesOf = (source: string, code: 'js' | 'py', name: string) => { const p = scriptBlockSpec(source, code).inputs.find(x => x.name === name); return p ? blockChoices(p.type)?.map(c => c.label) ?? null : undefined; };
  const tpl = (list: readonly { name: string; source: string }[], name: string) => list.find(t => t.name === name)!.source;

  it('name the values of their inputs that are one of a few words, in JavaScript and in Python alike', () => {
    for (const [js, py] of [[ANIM_JS, ANIM_PY]] as const) for (const name of ['anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk'].filter(n => js.some(t => t.name === n))) {
      expect(choicesOf(tpl(js, name), 'js', 'join'), name).toEqual(['over', 'cut', 'after']);
      expect(choicesOf(tpl(py, name), 'py', 'join'), name).toEqual(['over', 'cut', 'after']);
    }
    expect(ANIM_JS.filter(t => choicesOf(t.source, 'js', 'join')).length).toBe(5);
    for (const [list, code] of [[JS_TEMPLATES, 'js'], [PY_TEMPLATES, 'py']] as const) {
      const wave = tpl(list, 'waveform');
      expect(choicesOf(wave, code, 'shape'), code).toHaveLength(24);
      expect(choicesOf(wave, code, 'shape')!.slice(0, 4), code).toEqual(['sine', 'cosine', 'triangle', 'saw']);
      expect(choicesOf(wave, code, 'envelope'), code).toEqual(['none', 'attack', 'decay', 'swell', 'damp']);
      expect(choicesOf(wave, code, 'rounding'), code).toEqual(['round', 'floor', 'ceil']);
    }
    for (const [t, code] of [[COLORTABLE_JS, 'js'], [COLORTABLE_PY, 'py']] as const) {
      expect(choicesOf(t.source, code, 'effect'), code).toEqual([...COLOR_EFFECTS]);
      expect(choicesOf(t.source, code, 'nibble'), code).toEqual(['low', 'high', 'both']);
    }
    // a bool is a list as it is: the multicolor of the ones that take graphics in
    expect(choicesOf(tpl(ANIM_JS, 'anim_invert'), 'js', 'multicolor')).toEqual(['true', 'false']);
    // every template still declares what it declared, without a problem
    for (const t of [...JS_TEMPLATES, ...PY_TEMPLATES]) expect(scriptBlockSpec(t.source, t.code).problems, `${t.name} (${t.code})`).toEqual([]);
  });
});
