/* A folder of sources opened as an Assembler project (spec 10.7): Start's Open folder… and Open in Mimir on a source
 * (the file manager, 13.5u) do it alike. The folder's project file is the project (the one named after the folder,
 * else the one there is); a folder without one gets one, written for the assembler its main file looks written for. */
import { ASM_SOURCE, createProject, mainFile, sourceLang, type Settings } from '@mimir/core';
import { projectFileName, projectNameProblem } from '../../shared/projects';
import type { AsmFolder } from '../../shared/ipc';

/** an Assembler project's analysis settings: the normal analysis (the program is known: its code is the code the sources
 *  write), not the deep one a program to re-assemble starts with */
export const ASM_SETTINGS = { deepAnalysis: false } as const;

/** `parent` and `name` joined as Windows (or the folder's own separators) writes them */
export const joinPath = (parent: string, name: string): string => { const sep = parent.includes('/') && !parent.includes('\\') ? '/' : '\\'; return `${parent.replace(/[\\/]+$/, '')}${sep}${name}`; };

/** The project file of a folder opened in the Assembler (`f`, as kr.assemblerOpen lists it): the folder's own, or one
 *  written into it now (`made`), with `settings` and the assembler its main file looks written for */
export async function asmProjectFile(f: AsmFolder, settings: Settings): Promise<{ file: string; made: boolean }> {
  const kr = window.kr;
  if (!kr) throw new Error('The Assembler needs the desktop app');
  const own = f.entries.filter(e => !e.dir && !e.path.includes('/') && /\.mimir\.json$/i.test(e.path));
  const there = own.find(e => e.path.toLowerCase() === projectFileName(f.name).toLowerCase()) ?? own[0];
  const file = joinPath(f.dir, there ? there.path : projectFileName(f.name));
  if (there) return { file, made: false };
  const problem = projectNameProblem(f.name);
  if (problem) throw new Error(`${f.name} cannot be a project's name (${problem}): rename the folder`);
  const sources = f.entries.filter(e => !e.dir && ASM_SOURCE.test(e.path) && e.size <= 1 << 20).slice(0, 200);
  const texts = await Promise.all(sources.map(e => kr.assemblerRead({ dir: f.dir, path: e.path }).then(r => ({ path: e.path, text: r.text ?? '' }), () => ({ path: e.path, text: '' }))));
  const main = mainFile(texts), lang = main ? sourceLang(texts.find(t => t.path === main)?.text ?? '') : 'kickass';
  const project = createProject({ name: f.name, files: [], settings: { ...settings, ...ASM_SETTINGS }, asm: { lang, main: null } });
  await kr.saveProject({ project, path: file });
  return { file, made: true };
}
