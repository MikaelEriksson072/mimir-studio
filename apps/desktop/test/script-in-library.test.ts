/* How a script a script block calls stands with the script library, and what the menu and the Inspector say (spec 10.7,
 * Skriptblock → Till biblioteket). */
import { describe, expect, it } from 'vitest';
import { scriptInLibrary, scriptLibraryLabel, scriptNeeds } from '../src/lib/scriptdash';

describe('a script block\'s script and the library', () => {
  const s = (name: string, source: string, code: string | undefined = 'js') => ({ name, source, code });
  it('is new, there with other code, or there as it is', () => {
    const mine = [s('sine', 'a\n'), s('wave', 'b'), s('star', 'c'), s('asm', 'rts', '')], lib = [s('Wave', 'other'), s('star', 'c\r\n'), s('kept', 'd')];
    expect(['sine', 'wave', 'star', 'kept', 'gone'].map(n => scriptInLibrary(n, mine, lib))).toEqual(['new', 'other', 'same', 'same', null]);
    // (an assembler script is no script block's)
    expect(scriptInLibrary('asm', mine, lib)).toBeNull();
    // (the same text in the other language is another script)
    expect(scriptInLibrary('star', [s('star', 'c', 'py')], lib)).toBe('other');
  });
  it('is said so', () => {
    expect((['new', 'other', 'same'] as const).map(x => scriptLibraryLabel('sine', x))).toEqual(['Add the script sine to the library', 'Update the script sine in the library', 'The script sine is in the library']);
  });
  it('needs the names of the program it names that the user gave', () => {
    expect(scriptNeeds('names.get("score"); names.get(\'lives\'); x("score"); y("other")', new Set(['score', 'lives']))).toEqual(['score', 'lives']);
  });
});
