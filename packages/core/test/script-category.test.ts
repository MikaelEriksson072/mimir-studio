/* What a script is for, read from the script itself (spec 10.7, Skriptväljaren): its category (sprites, chars,
 * bitmaps, screens, the rest), what it does there, and the order that gives; of the templates and of scripts of the
 * user's own, which no one has given a category. */
import { describe, expect, it } from 'vitest';
import {
  ANIM_JS, ANIM_PY, BITMAP_ANIM_JS, BITMAP_ANIM_PY, CHAR_ANIM_JS, CHAR_ANIM_PY, COLORTABLE_JS, JS_TEMPLATES, PY_TEMPLATES, SCREEN_ANIM_JS, SCREEN_ANIM_PY, SCRIPT_CATEGORIES,
  gfxScriptFits, gfxSourceInput, scriptBlockSpec, scriptCategory, scriptSortCompare, type ScriptSort,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const js = (name: string, ...l: string[]) => scriptCategory({ name, source: lines(...l), code: 'js' });
const py = (name: string, ...l: string[]) => scriptCategory({ name, source: lines(...l), code: 'py' });

describe('the templates are sorted by what they declare', () => {
  it('the animations are in the category of the graphics they make, in JavaScript and Python alike', () => {
    for (const [list, category] of [[ANIM_JS, 'sprite'], [ANIM_PY, 'sprite'], [CHAR_ANIM_JS, 'char'], [CHAR_ANIM_PY, 'char'], [BITMAP_ANIM_JS, 'bitmap'], [BITMAP_ANIM_PY, 'bitmap'], [SCREEN_ANIM_JS, 'screen'], [SCREEN_ANIM_PY, 'screen']] as const) {
      expect(list.length).toBeGreaterThan(4);
      for (const t of list) {
        const s = scriptCategory(t);
        expect(s.category, `${t.name} ${t.code}`).toBe(category);
        expect(s.given, t.name).toBe(false);
        // (one that takes graphics of its kind in changes them, one that takes none draws its own)
        expect(s.does, `${t.name} ${t.code}`).toBe(gfxSourceInput(scriptBlockSpec(t.source, t.code), category) ? 'changes' : 'draws');
        expect(s.why).toMatch(/^its output \w+ is /);
      }
    }
    expect(scriptCategory(ANIM_JS.find(t => t.name === 'anim_star')!)).toMatchObject({ category: 'sprite', does: 'draws', tag: 'draws sprites' });
    expect(scriptCategory(ANIM_JS.find(t => t.name === 'anim_rotate')!)).toMatchObject({ category: 'sprite', does: 'changes', tag: 'changes sprites' });
    expect(scriptCategory(SCREEN_ANIM_PY.find(t => t.name === 'screen_scroll')!)).toMatchObject({ category: 'screen', does: 'changes', tag: 'changes screens' });
  });

  it('every template that gives a block something has its category, and those that give no graphics are the rest', () => {
    const block = [...JS_TEMPLATES, ...PY_TEMPLATES].filter(t => t.code && scriptBlockSpec(t.source, t.code).outputs.length > 0);
    expect(block.length).toBeGreaterThan(60);
    const seen = new Set<string>();
    for (const t of block) {
      const s = scriptCategory(t), gfx = (['sprite', 'char', 'bitmap', 'screen'] as const).filter(g => gfxScriptFits(t, g));
      seen.add(s.category);
      if (gfx.length) expect(gfx, t.name).toContain(s.category);
      else expect(s.category, t.name).toBe('other');
      expect(s.problem, t.name).toBeUndefined();
    }
    expect([...seen].sort()).toEqual([...SCRIPT_CATEGORIES].sort());
    const of = (name: string) => scriptCategory(JS_TEMPLATES.find(t => t.name === name)!);
    expect(of('table_sine')).toMatchObject({ category: 'other', does: 'table', tag: 'table' });
    expect(of('waveform')).toMatchObject({ category: 'other', does: 'table' });
    expect(of('table_records')).toMatchObject({ category: 'other', does: 'records' });
    expect(of('code_unrolled')).toMatchObject({ category: 'other', does: 'code', tag: 'code' });
    expect(scriptCategory(COLORTABLE_JS)).toMatchObject({ category: 'other', does: 'colours', tag: 'colours', why: 'it gives no graphics and takes none' });
  });
});

describe('a script of one\'s own is sorted by what it does', () => {
  it('by the graphics it gives: drawn, or the ones it is given changed', () => {
    expect(js('ship', '// @in frames: byte = 8', '// @out ship: sprite[frames]', 'block.output("ship", [])')).toEqual<ScriptSort>({ category: 'sprite', does: 'draws', tag: 'draws sprites', why: 'its output ship is sprite[frames]', given: false });
    expect(js('mirror', '// @in source: sprite[] = []', '// @out sprites: sprite[]')).toMatchObject({ category: 'sprite', does: 'changes', tag: 'changes sprites' });
    expect(py('font', '# @out glyphs: char[64]', '# @out count: byte')).toMatchObject({ category: 'char', does: 'draws', tag: 'draws chars', why: 'its output glyphs is char[64]' });
    expect(js('logo', '// @out picture: bitmap multicolor', '// @out cycle: byte[]')).toMatchObject({ category: 'bitmap', does: 'draws' });
    expect(py('boxes', '# @in source: screen[] = []', '# @out screens: screen[]', '# @out colorram: byte[] 40 a line')).toMatchObject({ category: 'screen', does: 'changes', tag: 'changes screens' });
    // (an input named before is what a script before it in a series made: alone, the script draws its own)
    expect(js('stars', '// @in before: sprite[] = []', '// @out sprites: sprite[]')).toMatchObject({ category: 'sprite', does: 'draws' });
    // (graphics of two kinds: the first it declares; a table before the graphics does not count)
    expect(js('both', '// @out widths: byte[]', '// @out chars: char[]', '// @out screen: screen')).toMatchObject({ category: 'char', does: 'draws' });
  });

  it('by the graphics it takes in when it gives none, and by its name when it declares none', () => {
    expect(js('widths', '// @in font: char[] = []', '// @out widths: byte[]')).toMatchObject({ category: 'char', does: 'reads', tag: 'reads chars', why: 'its input font takes char[]' });
    expect(js('sprite_path', '// @in steps: byte = 64', '// @out xs: byte[steps]', '// @out ys: byte[steps]')).toMatchObject({ category: 'sprite', does: 'table', tag: 'table', why: 'its name speaks of sprite' });
    expect(js('ScreenColours', '// @out ramp: byte[] colours')).toMatchObject({ category: 'screen', does: 'colours' });
    expect(py('font2widths', '# @out w: byte[]')).toMatchObject({ category: 'char', why: 'its name speaks of font' });
    // (a word inside another is not one: a spritely name, a screenshot)
    expect(js('sprightly', '// @out t: byte[]').category).toBe('other');
    expect(js('screenshot_sizes', '// @out t: byte[]').category).toBe('other');
    // (what it declares wins over its name)
    expect(js('screen_tiles', '// @out tiles: char[]')).toMatchObject({ category: 'char', why: 'its output tiles is char[]' });
  });

  it('the rest by what it gives: a table, colours, records, a text, code, numbers, nothing', () => {
    expect(js('ramp', '// @out ramp: byte[256]')).toEqual<ScriptSort>({ category: 'other', does: 'table', tag: 'table', why: 'it gives no graphics and takes none', given: false });
    expect(js('bars', '// @out bars: byte[] colours').does).toBe('colours');
    expect(js('enemies', '// @out list: { x: byte, y: byte }[]').does).toBe('records');
    expect(js('one', '// @out it: { x: byte, y: byte }').does).toBe('records');
    expect(js('title', '// @out title: textsc').does).toBe('text');
    expect(js('texts', '// @out words: text[]').does).toBe('text');
    expect(js('loop', '// @out code: code').does).toBe('code');
    expect(js('sizes', '// @out count: byte', '// @out total: word')).toMatchObject({ does: 'numbers', tag: 'numbers' });
    // (a number beside a table: the table is what it gives)
    expect(js('sine', '// @out count: word', '// @out sine: byte[count]').does).toBe('table');
    expect(js('dump', 'print(mem.read(0x0801))')).toEqual<ScriptSort>({ category: 'other', does: 'tool', tag: 'no output', why: 'it declares no output', given: false });
  });

  it('the script\'s own line @category says it, whatever it declares', () => {
    const s = js('path', '// @category sprites', '// @out xs: byte[]');
    expect(s).toEqual<ScriptSort>({ category: 'sprite', does: 'table', tag: 'table', why: 'its line @category sprite says so', given: true });
    // (put elsewhere than its graphics: what it does is still said of the graphics it gives)
    expect(py('mix', '# @category screen', '# @out chars: char[]')).toMatchObject({ category: 'screen', does: 'draws', tag: 'draws chars', given: true });
    expect(py('mix', '# @category: charset', '# @out chars: char[]')).toMatchObject({ category: 'char', does: 'draws', given: true });
    expect(js('ship', '// @category other', '// @out ship: sprite[]')).toMatchObject({ category: 'other', does: 'draws', tag: 'draws sprites', given: true });
    expect(js('ship', '// @category other', '// @in source: sprite[] = []', '// @out ship: sprite[]', '// @out n: byte')).toMatchObject({ category: 'other', does: 'numbers', given: true });
    // (a word that is no category: said, and the script is sorted as if the line were not there)
    const bad = js('ship', '// @category tables', '// @out ship: sprite[]');
    expect(bad).toMatchObject({ category: 'sprite', does: 'draws', given: false, problem: '@category tables: a category is sprite, char, bitmap, screen or other' });
    expect(js('x', '// @category', '// @out t: byte[]').problem).toContain('@category (nothing)');
    // (a later line that is one is taken)
    expect(js('x', '// @category nope', '// @category bitmap', '// @out t: byte[]')).toMatchObject({ category: 'bitmap', given: true });
    expect(js('x', '// @category nope', '// @category bitmap', '// @out t: byte[]').problem).toBeUndefined();
  });
});

describe('the order of a list of scripts', () => {
  it('is by category, then by what they do, then by name with its numbers counted', () => {
    const item = (title: string, ...l: string[]) => ({ title, sort: js(title, ...l) });
    const list = [
      item('zeta', '// @out t: byte[]'), item('colours', '// @out c: byte[] colours'), item('Frame10', '// @out s: sprite[]'), item('frame2', '// @out s: sprite[]'),
      item('turn', '// @in source: sprite[] = []', '// @out s: sprite[]'), item('plasma', '// @out s: screen[]'), item('alpha', '// @out t: byte[]'), item('tiles', '// @out c: char[]'),
      item('code', '// @out c: code'), item('logo', '// @out b: bitmap'),
    ];
    expect(list.sort(scriptSortCompare).map(x => x.title)).toEqual(['frame2', 'Frame10', 'turn', 'tiles', 'logo', 'plasma', 'alpha', 'zeta', 'colours', 'code']);
  });
});
