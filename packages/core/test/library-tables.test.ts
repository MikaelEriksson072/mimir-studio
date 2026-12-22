/* The library's colour tables and tables (spec 10.6, Färgtabeller och tabeller): what their files hold, what library.json
 * keeps of them, and their lines for an Assembler source. */
import { describe, expect, it } from 'vitest';
import {
  asmBlockMarks, checkAsm, isLibraryFileName, libraryColourRows, libraryHash, libraryIndexJson, libraryTableText, libraryTableValues, lohiWords, looksLikeColours, readLibraryFile, readLibraryIndex,
  tidyLibraryTable, LIBRARY_ROW_MAX, type LibraryEntry,
} from '../src';

const sine = Uint8Array.from({ length: 256 }, (_, i) => Math.round(127.5 + 127.5 * Math.sin((i / 256) * Math.PI * 2)));
const bars = Uint8Array.of(6, 14, 3, 1, 3, 14, 6, 14, 3, 1, 3, 14, 6, 6);
const assembled = (text: string, lang: 'kickass' | '64tass') => {
  const c = checkAsm({ 'main.asm': `* = $1000\n${text}` }, 'main.asm', lang);
  expect(c.problems).toEqual([]);
  return { c, mem: c.asm.mem };
};

describe('the files of the tables', () => {
  it('are the bytes as they are; only a .prg has a load address', () => {
    expect(readLibraryFile('tables', 'sine.bin', sine)).toEqual({ data: sine });
    // (a table that starts as a load address would is not cut)
    expect(readLibraryFile('colours', 'bars.bin', Uint8Array.of(0, 0x20, 1, 2))).toEqual({ data: Uint8Array.of(0, 0x20, 1, 2) });
    expect(readLibraryFile('tables', 'sine.prg', Uint8Array.of(0, 0x20, 1, 2))).toEqual({ data: Uint8Array.of(1, 2), load: 0x2000 });
    expect(readLibraryFile('tables', 'sine.prg', Uint8Array.of(0, 0x20))).toHaveProperty('problem');
    expect(isLibraryFileName('colours', 'bars.bin')).toBe(true);
    expect(isLibraryFileName('colours', 'bars.sid')).toBe(false);
  });

  it('are what library.json says they are, as far as it reads', () => {
    const e: LibraryEntry[] = [
      { kind: 'colours', file: 'bars.bin', name: 'Bars', added: 1, hash: libraryHash(bars), row: 7 },
      { kind: 'tables', file: 'rows.bin', name: 'Rows', added: 2, hash: libraryHash(sine), as: 'lohi' },
    ];
    expect(readLibraryIndex(JSON.parse(libraryIndexJson(e)))).toEqual(e);
    // (a row of a table, words of colours, and what is no row: left out)
    expect(tidyLibraryTable('tables', { row: 7, as: 'words' })).toEqual({ as: 'words' });
    expect(tidyLibraryTable('colours', { row: 7, as: 'words' })).toEqual({ row: 7 });
    for (const row of [0, -1, 1.5, LIBRARY_ROW_MAX + 1, '7', null]) expect(tidyLibraryTable('colours', { row })).toEqual({});
    expect(tidyLibraryTable('tables', { as: 'bytes' })).toEqual({});
    expect(tidyLibraryTable('sprites', { row: 7, as: 'words' })).toEqual({});
  });
});

describe('what a table is', () => {
  it('has its colours in rows, of the low nibble or the high one', () => {
    expect(libraryColourRows({ data: bars, row: 7 })).toEqual([[6, 14, 3, 1, 3, 14, 6], [14, 3, 1, 3, 14, 6, 6]]);
    expect(libraryColourRows({ data: bars })).toHaveLength(1);
    expect(libraryColourRows({ data: Uint8Array.of(0x60, 0xe0, 0) })).toEqual([[6, 14, 0]]);
    expect(libraryColourRows({ data: Uint8Array.of(1, 2, 3), row: 2 })).toEqual([[1, 2], [3]]);
    expect(looksLikeColours(bars)).toBe(true);
    expect(looksLikeColours(sine)).toBe(false);
    expect(looksLikeColours(new Uint8Array(8))).toBe(false);
  });

  it('has bytes or words as values', () => {
    expect(libraryTableValues({ data: Uint8Array.of(1, 2, 3) })).toEqual([1, 2, 3]);
    expect(libraryTableValues({ data: Uint8Array.of(0, 4, 0x28, 4, 9), as: 'words' })).toEqual([0x400, 0x428]);
    expect(lohiWords(Uint8Array.of(0, 0x28), Uint8Array.of(4, 5))).toEqual(Uint8Array.of(0, 4, 0x28, 5));
  });
});

describe('its lines for a source', () => {
  for (const lang of ['kickass', '64tass'] as const) {
    it(`give the bytes back (${lang})`, () => {
      const t = libraryTableText({ kind: 'tables', name: 'A sine, 256', data: sine }, lang);
      const { c, mem } = assembled(t, lang);
      expect(mem.slice(0x1000, 0x1100)).toEqual(sine);
      expect(asmBlockMarks([{ path: 'main.asm', text: t }]).marks[0]).toMatchObject({ kind: 'table' });
      expect([...c.names.keys()].some(n => /sine/i.test(n))).toBe(true);

      const col = libraryTableText({ kind: 'colours', name: 'bars', data: bars, row: 7 }, lang);
      expect(assembled(col, lang).mem.slice(0x1000, 0x1000 + bars.length)).toEqual(bars);
      expect(col).toMatch(/@block table colours=7/);
      expect(asmBlockMarks([{ path: 'main.asm', text: col }]).marks[0]).toMatchObject({ kind: 'table', props: { colours: { row: 7 } } });
      expect(col.split('\n').filter(l => /\.byte/.test(l))).toHaveLength(2);

      const words = Uint8Array.of(0, 4, 0x28, 4, 0x50, 5);
      expect(assembled(libraryTableText({ kind: 'tables', name: 'rows', data: words, as: 'words' }, lang), lang).mem.slice(0x1000, 0x1006)).toEqual(words);
      const lohi = assembled(libraryTableText({ kind: 'tables', name: 'rows', data: words, as: 'lohi' }, lang), lang);
      expect(lohi.mem.slice(0x1000, 0x1006)).toEqual(Uint8Array.of(0, 0x28, 0x50, 4, 4, 5));
      expect([lohi.c.names.get('rows_lo'), lohi.c.names.get('rows_hi')]).toEqual([0x1000, 0x1003]);
    });
  }
});
