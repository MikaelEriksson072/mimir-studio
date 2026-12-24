/* Projects: a project is a folder of its own, named after it, with its project file `<name>.mimir` and what Mimir
 * writes for it in folders there. The main process and the renderer check a project's name the same way. */

import { isProjectFile, projectFileName } from '@mimir/core';

export { projectFileName };

/** the folders of a project for what Mimir writes: the Kick Assembler export, KickAss.jar's output, the packed file */
export const PROJECT_FOLDERS = { source: 'source', build: 'build', packed: 'packed' } as const;
export type ProjectFolder = keyof typeof PROJECT_FOLDERS;

/** the project file of a folder called `folder` among the files in it (`names`): the one named after the folder (a
 *  `.mimir` before the `.mimir.json` of an older Mimir), else the first there is; undefined: none */
export function projectFileIn(folder: string, names: readonly string[]): string | undefined {
  const own = names.filter(isProjectFile).sort(), low = projectFileName(folder).toLowerCase();
  return own.find(n => n.toLowerCase() === low) ?? own.find(n => n.toLowerCase() === `${low}.json`) ?? own.find(n => !/\.json$/i.test(n)) ?? own[0];
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** What is wrong with `name` as a project's (and its folder's) name, or null when it will do. */
export function projectNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give the project a name';
  if (n.length > 80) return 'The name is longer than 80 characters';
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(n)) return 'A folder name cannot have < > : " / \\ | ? or *'; // eslint-disable-line no-control-regex
  if (/[. ]$/.test(n) || n === '..') return 'A folder name cannot end with a dot or a space';
  if (RESERVED.test(n.replace(/\..*$/, ''))) return `Windows keeps ${n} for a device`;
  return null;
}

/** a project's name, from the path of its project file */
export const projectNameOf = (file: string): string => (file.split(/[\\/]/).pop() ?? file).replace(/\.mimir(\.json)?$|\.json$/i, '');

/** `to` (a path in a folder, with /) as a path from the folder `from` (`../` where it goes up): an Assembler source's
 *  import of a file of its project */
export function relPath(from: string, to: string): string {
  const a = from ? from.split('/') : [], b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}
