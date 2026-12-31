/* A folder with no project file opened in the Assembler (lib/asmopen.ts, spec 10.7): the project file written into it,
 * for the assembler its main file is written for, or the settings' when nothing in it tells. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type AssemblerId, type Project } from '@mimir/core';
import { asmProjectFile } from '../src/lib/asmopen';
import type { AsmFolder } from '../shared/ipc';

/** the language of the project written for a folder with these sources, when new projects are for `assembler` */
async function langOfFolder(sources: Record<string, string>, assembler: AssemblerId): Promise<string | undefined> {
  const saved: Project[] = [];
  vi.stubGlobal('window', { kr: {
    assemblerRead: async ({ path }: { path: string }) => ({ text: sources[path] }),
    saveProject: async ({ project }: { project: Project }) => { saved.push(project); },
  } });
  const folder = { dir: 'C:\\work\\small', name: 'small', entries: Object.entries(sources).map(([path, text]) => ({ path, dir: false, size: text.length, mtime: 1 })) } as unknown as AsmFolder;
  expect(await asmProjectFile(folder, { ...DEFAULT_SETTINGS, assembler })).toMatchObject({ made: true });
  expect(saved).toHaveLength(1);
  return saved[0].asm?.lang;
}

describe('the project of a folder opened in the Assembler', () => {
  afterEach(() => vi.unstubAllGlobals());
  const CODE = 'start:\n        inc $d020\n        jmp start\n';

  it('is for the assembler its main file is written for, whichever new projects are for', async () => {
    for (const assembler of ['kick', '64tass'] as const) {
      expect(await langOfFolder({ 'main.asm': `* = $1000 "Main"\n${CODE}` }, assembler)).toBe('kickass');
      expect(await langOfFolder({ 'main.asm': `*=$1000\n; the border\n${CODE}` }, assembler)).toBe('64tass');
      // (not one beside it)
      expect(await langOfFolder({ 'main.asm': `.pc = $1000 "Main"\n${CODE}`, 'old/other.asm': '; not used\nstart   rts\n' }, assembler)).toBe('kickass');
    }
  });

  it('is for the one new projects are for when nothing tells, and in a folder with no source', async () => {
    for (const [assembler, lang] of [['kick', 'kickass'], ['64tass', '64tass']] as const) {
      expect(await langOfFolder({ 'main.asm': `* = $1000\n${CODE}` }, assembler)).toBe(lang);
      expect(await langOfFolder({}, assembler)).toBe(lang);
    }
  });
});
