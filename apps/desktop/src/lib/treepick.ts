/* Several files and folders chosen in the Assembler's file list (spec 10.7, Flera filer valda): the paths picked, and what
 * Ctrl+click, Shift+click and a delete make of them. A folder picked has all that is in it: its rows are shown as
 * picked too, so the rows lit are always those a delete takes. */
import type { AsmEntry } from '../../shared/ipc';

const up = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const inside = (path: string, folder: string) => path.startsWith(`${folder}/`);

/** the picked path that has `path`: itself, or the picked folder it is in (null: it is not picked) */
export function pickOf(picked: ReadonlySet<string>, path: string): string | null {
  for (let p = path; p; p = up(p)) if (picked.has(p)) return p;
  return null;
}

/** the paths without those in a folder that is among them: each is deleted once, with its folder */
export const pickTops = (paths: Iterable<string>): string[] => { const all = new Set(paths); return [...all].filter(p => pickOf(all, up(p)) == null); };

/** `path` put to the picked ones, or taken from them. One taken out of a picked folder leaves the rest of that folder
 *  picked, and the folder itself no longer. */
export function pickToggle(picked: ReadonlySet<string>, path: string, entries: readonly AsmEntry[]): Set<string> {
  const by = pickOf(picked, path), next = new Set(picked);
  if (by == null) { for (const p of picked) if (inside(p, path)) next.delete(p); return next.add(path); }
  next.delete(by);
  // (the folders on the way down to it go too: what else each of them holds stays)
  if (by !== path) for (const e of entries) if (e.path !== path && inside(e.path, by) && inside(path, up(e.path)) && !inside(path, e.path)) next.add(e.path);
  return next;
}

/** the rows from `from` to `to` (paths in the order shown) picked. A folder the range only goes into, with one of its
 *  ends in it, is not: it would take rows outside the range along. */
export function pickRange(rows: readonly string[], from: string, to: string): Set<string> {
  const b = rows.indexOf(to), a = rows.includes(from) ? rows.indexOf(from) : b;
  if (b < 0) return new Set();
  return new Set(pickTops(rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter(p => !inside(from, p) && !inside(to, p))));
}
