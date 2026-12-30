/* Files for DOS on a disk beside Spindle's (a note, a tune to give away): put in the sectors that are free. */
import { DiskEdit, diskName } from '../c64/diskedit';
import { asmDiskName } from '../asm-disk';
import type { SpindleImage } from './disk';

/** the disk with the files on it, its map with their sectors; and which did not go on, and why */
export function spindleAddDos(disk: SpindleImage, files: readonly { path: string; bytes: Uint8Array }[]): SpindleImage & { dosProblem?: string } {
  if (!files.length || !disk.image) return disk;
  const image = disk.image.slice(), map = disk.map.map(t => t.slice()), d = new DiskEdit(image), before = d.free, bad: string[] = [];
  const taken = (n: string) => d.files.some(x => x.raw.every((v, i) => v === diskName(n)[i]));
  for (const f of files) {
    // (a name the disk has, its directory's lines too, gets the file's extension, or a number)
    const base = asmDiskName(f.path), ext = /\.([^./]+)$/.exec(f.path)?.[1].toUpperCase().slice(0, 8) ?? '';
    let name = base;
    for (let i = ext ? 1 : 2; taken(name) && i < 200; i++) { const end = i === 1 ? `.${ext}` : ` ${i}`; name = base.slice(0, 16 - end.length) + end; }
    try {
      d.add(name, f.bytes, /\.(seq|txt|nfo|diz|md)$/i.test(f.path) ? 'SEQ' : 'PRG', diskName(name));
      const e = d.files.filter(x => x.raw.every((v, i) => v === diskName(name)[i])).pop()!;
      for (const [t, s] of d.chain(e)) map[t - 1][s] = { use: 'dos', load: -1 };
    } catch (e) { bad.push(`${f.path}: ${(e as Error).message}`); }
  }
  const took = before - d.free;
  return { ...disk, image, map, free: disk.free - took, dosFree: disk.dosFree - took, ...(bad.length ? { dosProblem: bad.join('; ') } : {}) };
}
