/* The window a script is chosen in (spec 10.7, Skriptväljaren), without its drawing: the scripts and templates as
 * rows, the rows a tab, a language, a category and a search leave, the counts beside them, and where it starts. */
import { describe, expect, it } from 'vitest';
import { JS_TEMPLATES, PY_TEMPLATES, scriptBlockSpec } from '@mimir/core';
import { ownPick, pickList, pickOneKind, pickStart, scriptPickInfo, shortTitle, templatePick, type PickView, type ScriptPick } from '../src/lib/scriptpick';

const own = (name: string, from: 'project' | 'library', code: 'js' | 'py', ...lines: string[]): ScriptPick => { const s = { name, source: lines.join('\n'), code, from }; return ownPick(s, scriptPickInfo(s)); };
const TEMPLATES = [...JS_TEMPLATES, ...PY_TEMPLATES].filter(t => t.code && scriptBlockSpec(t.source, t.code).outputs.length > 0);
const templates = TEMPLATES.map((t, k) => templatePick(t, `+${k}`, scriptPickInfo(t)));
const mine = [
  own('ship', 'project', 'js', '// Draws the player\'s ship.', '// @in frames: byte = 8', '// @out ship: sprite[frames]'),
  own('mirror', 'library', 'py', '# @about Every sprite mirrored.', '# @in source: sprite[] = []', '# @out sprites: sprite[]'),
  own('ramp', 'project', 'js', '// @out ramp: byte[256]'),
  own('font', 'project', 'py', '# @out glyphs: char[64]'),
  own('boxes', 'library', 'js', '// @category screen', '// @out rows: byte[]'),
];
const items = [...mine, ...templates];
const view = (v: Partial<PickView>): PickView => ({ tab: 'own', code: 'js', category: 'all', query: '', ...v });

describe('a script as a row of the window', () => {
  it('says what it does, how it is sorted and what it takes and gives', () => {
    const ship = mine[0];
    expect(ship).toMatchObject({ key: 'ship', tab: 'own', title: 'ship', label: 'ship', code: 'js', from: 'project', about: 'Draws the player\'s ship.', takes: ['frames: byte = 8'], gives: ['ship: sprite[frames]'] });
    expect(ship.sort).toMatchObject({ category: 'sprite', does: 'draws', tag: 'draws sprites' });
    expect(mine[1]).toMatchObject({ about: 'Every sprite mirrored.', code: 'py', from: 'library' });
    expect(mine[1].sort.tag).toBe('changes sprites');
    expect(mine[4].sort).toMatchObject({ category: 'screen', given: true });
  });

  it('a template is called by its title without its kind, and keeps the whole title as its label', () => {
    const star = templates.find(p => p.name === 'anim_star' && p.code === 'js')!;
    expect(star).toMatchObject({ tab: 'template', from: 'template', title: 'Spinning star', label: 'Sprite animation: spinning star' });
    expect(star.key).toMatch(/^\+\d+$/);
    expect(star.sort.category).toBe('sprite');
    expect(star.about).not.toMatch(/of the Assembler|the Inspector/);
    expect(shortTitle('Sine table, for a script block')).toBe('Sine table');
    expect(shortTitle('Char animation: chars scrolled')).toBe('Chars scrolled');
    expect(shortTitle('Waveform')).toBe('Waveform');
    // (every template of a language has a title of its own in its category: the list tells them apart)
    for (const code of ['js', 'py']) {
      const seen = new Set<string>();
      for (const p of templates.filter(x => x.code === code)) { const k = `${p.sort.category}:${p.title}`; expect(seen.has(k), k).toBe(false); seen.add(k); }
    }
  });
});

describe('the rows a view leaves', () => {
  it('the tab Your scripts: in groups by category, in each those that draw before those that change, and the counts', () => {
    const l = pickList(items, view({}));
    expect(l.groups.map(g => [g.category, g.rows.map(p => p.name)])).toEqual([['sprite', ['ship', 'mirror']], ['char', ['font']], ['screen', ['boxes']], ['other', ['ramp']]]);
    expect(l.rows.map(p => p.name)).toEqual(['ship', 'mirror', 'font', 'boxes', 'ramp']);
    expect(l.counts).toEqual({ all: 5, sprite: 2, char: 1, bitmap: 0, screen: 1, other: 1 });
    expect(l.tabs).toEqual({ own: 5, template: templates.filter(p => p.code === 'js').length });
    expect(pickList(items, view({ category: 'sprite' })).rows.map(p => p.name)).toEqual(['ship', 'mirror']);
    // (the counts are of the tab, whatever category is shown)
    expect(pickList(items, view({ category: 'sprite' })).counts.all).toBe(5);
    expect(pickList(items, view({ category: 'bitmap' })).rows).toEqual([]);
  });

  it('the tab Templates: one language at a time, every category with its animations', () => {
    const js = pickList(items, view({ tab: 'template' })), py = pickList(items, view({ tab: 'template', code: 'py' }));
    expect(js.rows.every(p => p.tab === 'template' && p.code === 'js')).toBe(true);
    expect(py.rows.every(p => p.code === 'py')).toBe(true);
    expect(js.rows.length).toBe(py.rows.length);
    expect(js.groups.map(g => g.category)).toEqual(['sprite', 'char', 'bitmap', 'screen', 'other']);
    expect(js.counts.sprite).toBe(11);
    expect(js.counts.all).toBe(js.counts.sprite + js.counts.char + js.counts.bitmap + js.counts.screen + js.counts.other);
    expect(js.groups.find(g => g.category === 'other')!.rows.map(p => p.name)).toEqual(expect.arrayContaining(['table_sine', 'waveform', 'colortable', 'table_records', 'code_unrolled']));
    // (in a category: the ones that draw first, each kind by name)
    const sprites = js.groups[0].rows, firstChange = sprites.findIndex(p => p.sort.does === 'changes');
    expect(firstChange).toBeGreaterThan(0);
    expect(sprites.slice(firstChange).every(p => p.sort.does === 'changes')).toBe(true);
    expect(sprites.slice(0, firstChange).map(p => p.title)).toEqual([...sprites.slice(0, firstChange).map(p => p.title)].sort((a, b) => a.localeCompare(b)));
  });

  it('a search: every word typed, in the name, what it does or how it is sorted; the counts follow it', () => {
    expect(pickList(items, view({ query: 'mirror' })).rows.map(p => p.name)).toEqual(['mirror']);
    expect(pickList(items, view({ query: 'SPRITES draws' })).rows.map(p => p.name)).toEqual(['ship']);
    expect(pickList(items, view({ query: 'python' })).rows.map(p => p.name)).toEqual(['mirror', 'font']);
    expect(pickList(items, view({ query: 'library' })).rows.map(p => p.name)).toEqual(['mirror', 'boxes']);
    const l = pickList(items, view({ query: 'star' }));
    expect(l.rows).toEqual([]);
    expect(l.counts.all).toBe(0);
    // (the other tab's count says where there is something)
    expect(l.tabs.own).toBe(0);
    expect(l.tabs.template).toBeGreaterThan(0);
    expect(pickList(items, view({ tab: 'template', query: 'spinning star' })).rows.map(p => p.name)).toEqual(['anim_star']);
    expect(pickList(items, view({ tab: 'template', query: 'spinning star', category: 'char' })).rows).toEqual([]);
    expect(pickList(items, view({ query: 'nothing such' })).groups).toEqual([]);
  });

  it('a script of the project before the library\'s of the same name and kind', () => {
    const two = [own('wave', 'library', 'js', '// @out t: byte[]'), own('wave', 'project', 'js', '// @out t: byte[]')];
    expect(pickList(two, view({})).rows.map(p => p.from)).toEqual(['project', 'library']);
  });
});

describe('a window with scripts of one kind', () => {
  const sprites = items.filter(p => p.sort.category === 'sprite');
  it('is known by all it offers, both tabs: one of another kind is enough for the categories', () => {
    expect(new Set(sprites.map(p => p.tab)).size).toBe(2);
    expect(pickOneKind(sprites)).toBe(true);
    expect(pickOneKind([])).toBe(true);
    expect(pickOneKind(items)).toBe(false);
    // (one's own are all sprites, a template is not)
    expect(pickOneKind([mine[0], mine[1], templates.find(p => p.sort.category === 'char')!])).toBe(false);
  });
  it('starts with every category: there is none to choose', () => {
    expect(pickStart(sprites, null, { tab: 'own', code: 'js', category: 'sprite' }).category).toBe('all');
  });
});

describe('where the window starts', () => {
  const last = { tab: 'template', code: 'py', category: 'char' } as const;
  it('at the script chosen now: its tab, its language, every category', () => {
    expect(pickStart(items, 'mirror', last)).toEqual({ tab: 'own', code: 'py', category: 'all', query: '' });
    const star = templates.find(p => p.name === 'anim_star' && p.code === 'js')!;
    expect(pickStart(items, star.key, last)).toEqual({ tab: 'template', code: 'js', category: 'all', query: '' });
  });

  it('else where it was left, in a tab and a category that have something', () => {
    expect(pickStart(items, null, last)).toEqual({ tab: 'template', code: 'py', category: 'char', query: '' });
    expect(pickStart(items, 'no such script', last)).toEqual({ tab: 'template', code: 'py', category: 'char', query: '' });
    // (no templates: the tab Your scripts; a category of it with nothing: all of them)
    expect(pickStart(mine, null, last)).toEqual({ tab: 'own', code: 'py', category: 'char', query: '' });
    expect(pickStart(mine, null, { tab: 'template', code: 'js', category: 'bitmap' })).toEqual({ tab: 'own', code: 'js', category: 'all', query: '' });
    // (no script of one's own: the templates; templates in one language only: that one)
    expect(pickStart(templates, null, { tab: 'own', code: 'js', category: 'all' }).tab).toBe('template');
    expect(pickStart(templates.filter(p => p.code === 'py'), null, { tab: 'template', code: 'js', category: 'all' }).code).toBe('py');
    expect(pickStart([], null, { tab: 'own', code: 'js', category: 'sprite' })).toEqual({ tab: 'template', code: 'js', category: 'all', query: '' });
  });
});
