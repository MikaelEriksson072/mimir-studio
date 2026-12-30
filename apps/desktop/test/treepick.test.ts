/* Several files chosen in the Assembler's file list (lib/treepick.ts). */
import { describe, expect, it } from 'vitest';
import type { AsmEntry } from '../shared/ipc';
import { pickOf, pickRange, pickToggle, pickTops } from '../src/lib/treepick';

const paths = ['lib', 'lib/gfx', 'lib/gfx/a.bin', 'lib/gfx/b.bin', 'lib/irq.asm', 'lib/print.asm', 'lib2', 'lib2/x.asm', 'main.asm', 'notes.txt'];
const entries: AsmEntry[] = paths.map(path => ({ path, dir: !path.includes('.'), size: 0, mtime: 0 }));
const toggle = (picked: string[], path: string) => [...pickToggle(new Set(picked), path, entries)].sort();

describe('files picked in the list', () => {
  it('a file is put to them and taken out again', () => {
    expect(toggle(['main.asm'], 'notes.txt')).toEqual(['main.asm', 'notes.txt']);
    expect(toggle(['main.asm', 'notes.txt'], 'main.asm')).toEqual(['notes.txt']);
  });
  it('a folder has what is in it, and not a folder whose name begins the same', () => {
    expect(toggle(['lib/irq.asm', 'lib2/x.asm'], 'lib')).toEqual(['lib', 'lib2/x.asm']);
    expect(pickOf(new Set(['lib']), 'lib/gfx/a.bin')).toBe('lib');
    expect(pickOf(new Set(['lib']), 'lib2/x.asm')).toBeNull();
  });
  it('one taken out of a picked folder leaves the rest of it, never the folder', () => {
    expect(toggle(['lib'], 'lib/irq.asm')).toEqual(['lib/gfx', 'lib/print.asm']);
    expect(toggle(['lib', 'main.asm'], 'lib/gfx/a.bin')).toEqual(['lib/gfx/b.bin', 'lib/irq.asm', 'lib/print.asm', 'main.asm']);
  });
  it('a range either way; a folder it only goes into is not taken', () => {
    expect([...pickRange(paths, 'notes.txt', 'lib2')]).toEqual(['lib2', 'main.asm', 'notes.txt']);
    expect([...pickRange(paths, 'lib', 'lib/gfx/a.bin')]).toEqual(['lib/gfx/a.bin']);
    expect([...pickRange(paths, 'lib/print.asm', 'main.asm')]).toEqual(['lib/print.asm', 'lib2', 'main.asm']);
    expect([...pickRange(paths, 'gone.asm', 'main.asm')]).toEqual(['main.asm']);
  });
  it('what is in a picked folder goes with it', () => {
    expect(pickTops(['lib/irq.asm', 'lib', 'lib/gfx/a.bin', 'lib2/x.asm'])).toEqual(['lib', 'lib2/x.asm']);
  });
});
