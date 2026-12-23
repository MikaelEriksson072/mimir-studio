import { describe, expect, it } from 'vitest';
import { STEP_COLORS, kindColor, kindStyle, stepColor, typeTone } from '../src/lib/kindcolor';

describe('the colours of kinds of block and of the steps of a series', () => {
  it('gives each kind of Insert block a colour of its own, and a kind it does not know grey', () => {
    const kinds = ['sprite', 'charset', 'bitmap', 'screen', 'music', 'data', 'table', 'text', 'fill', 'script', 'comment'];
    expect(new Set(kinds.map(kindColor)).size).toBe(kinds.length);
    for (const k of kinds) expect(kindColor(k)).toMatch(/^var\(--[a-z0-9-]+\)$/);
    // the tables of words and of low/high bytes are tables
    expect([kindColor('words'), kindColor('lohi')]).toEqual([kindColor('table'), kindColor('table')]);
    expect(kindColor('nothing-such')).toBe('var(--fg-3)');
    // no kind is code
    expect(kindColor(null)).toBe(kindColor('code'));
    expect(kindStyle('sprite')).toEqual({ '--kind': kindColor('sprite') });
  });

  it('gives the steps of a series a colour each, two next to each other never the same, starting again after the last', () => {
    expect(new Set(STEP_COLORS).size).toBe(STEP_COLORS.length);
    for (let k = 0; k < 20; k++) expect(stepColor(k)).not.toBe(stepColor(k + 1));
    expect(stepColor(STEP_COLORS.length)).toBe(stepColor(0));
    expect(stepColor(0)).toBe('var(--accent)');
  });

  it('says what an input\'s type is, for its colour', () => {
    expect(['byte', 'word', 'sword', 'sbyte', 'number'].map(typeTone)).toEqual(['num', 'num', 'num', 'num', 'num']);
    expect(typeTone('bool')).toBe('bool');
    expect(typeTone('text of over|cut|after')).toBe('text');
    expect(['sprite[]', 'char[]', 'bitmap', 'screen'].map(typeTone)).toEqual(['gfx', 'gfx', 'gfx', 'gfx']);
    expect(['byte[]', 'byte[count]', 'word[STEPS * 2] lohi'].map(typeTone)).toEqual(['table', 'table', 'table']);
    expect(typeTone('text[8]')).toBe('text');
    expect([typeTone(''), typeTone('something')]).toEqual([null, null]);
  });
});
