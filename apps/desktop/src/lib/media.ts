/* The disk and tape images a project has mounted again as it opens (spec 13.5t): which ones, in which order, and which
 * goes into drive 8 and into the datasette. */
import { tidyMedia, tidyOrigin, type Project, type ProjectMedia } from '@mimir/core';

/** the images a project wants mounted: their paths in the order they are mounted, and the one that goes in */
export interface MediaWanted { disks: string[]; disk: string | null; tapes: string[]; tape: string | null }

/** one kind's: `own`, the images the project's files were opened from (in the files' order); `kept`, the ones that
 *  were mounted when the project was worked on last, and which of them was in */
function wanted(own: string[], kept: string[], at: number): { list: string[]; now: string | null } {
  // the files' own images are among the ones kept (as they are unless another image was mounted in their place since):
  // the images as they were, the one that was in still in
  if (own.every(p => kept.includes(p))) return { list: kept, now: kept[at] ?? kept[0] ?? null };
  // another image was mounted in their place since: the files' own first, the first file's in, the others after them
  const list = [...own, ...kept.filter(p => !own.includes(p))];
  return { list, now: list[0] ?? null };
}

/**
 * What a project opened again has mounted: the images that were mounted when it was worked on last (Project.media), and
 * the ones its files were opened from (LoadedFile.from) when those are not among them: a disk mounted since to look at
 * something else took their place, and the project's own disk is the one its program loads from. null: none.
 */
export function mediaWanted(p: Pick<Project, 'files' | 'media'>): MediaWanted | null {
  const m: ProjectMedia = tidyMedia(p.media) ?? {};
  const own = (kind: 'disk' | 'tape') => [...new Set(p.files.map(f => tidyOrigin(f.from)).map(o => (o && kind in o ? (o as Record<string, unknown>)[kind] as string : null)).filter((x): x is string => !!x))];
  const d = wanted(own('disk'), m.disks ?? [], m.disk ?? 0), t = wanted(own('tape'), m.tapes ?? [], m.tape ?? 0);
  if (!d.list.length && !t.list.length) return null;
  return { disks: d.list, disk: d.now, tapes: t.list, tape: t.now };
}

/** the images `want` asks for are the ones mounted, in that order, with the same ones in drive 8 and in the datasette */
export function mediaIsIn(want: MediaWanted, disks: readonly { path: string | null }[], disk: { path: string | null } | null, tapes: readonly { path: string | null }[], tape: { path: string | null } | null): boolean {
  const same = (paths: string[], now: string | null, set: readonly { path: string | null }[], cur: { path: string | null } | null) =>
    set.length === paths.length && set.every((e, i) => e.path === paths[i]) && (cur?.path ?? null) === now;
  return same(want.disks, want.disk, disks, disk) && same(want.tapes, want.tape, tapes, tape);
}

/** The images mounted as a project keeps them (Project.media): the ones with a file of their own (one dropped on the
 *  window has none), and which is in drive 8 and in the datasette. undefined: none */
export function mediaKept(disks: readonly { path: string | null }[], disk: { path: string | null } | null, tapes: readonly { path: string | null }[], tape: { path: string | null } | null): ProjectMedia | undefined {
  const paths = (set: readonly { path: string | null }[]) => [...new Set(set.map(e => e.path).filter((x): x is string => !!x))];
  const dp = paths(disks), tp = paths(tapes);
  return tidyMedia({ disks: dp, disk: Math.max(0, dp.indexOf(disk?.path ?? '')), tapes: tp, tape: Math.max(0, tp.indexOf(tape?.path ?? '')) });
}
