/* =====================================================================
 * A disk image of an Assembler project's files (spec 10.7, Export to a disk image): the program its sources make and any
 * of the folder's files on a D64 (a 1541's, 664 blocks) or a D81 (a 1581's, 3160 blocks), in the order chosen, each with
 * the name the disk lists it by and its type (PRG, SEQ, USR). A file goes on as it is, with a load address put in front
 * of its bytes (where the program has them when it loads them, `asmDataAt`, or one typed in), or (a .sid) as its music
 * without the header, a PRG at the address it plays from. DiskEdit writes the image as VICE's c1541 does.
 * ===================================================================== */
import type { Addr } from './types';
import type { AsmCheck } from './asm-project';
import { ASM_TEXT } from './asm-project';
import { asmDataAt } from './asm-export';
import { DiskEdit, type DiskKind } from './c64/diskedit';
import { makePrg } from './c64/prg';
import { parsePsid } from './c64/psid';
import { pictureFormatOf } from './c64/pictures';
import { h4 } from './util/hex';

export type AsmDiskType = 'PRG' | 'SEQ' | 'USR';
/** how a file's bytes go on the disk: as they are, after a load address, or (a .sid) its music without the header */
export type AsmDiskHow = 'as' | 'load' | 'music';
/** a file for the disk: the name the disk lists it by, its type, how its bytes go on, the load address put in front */
export interface AsmDiskFile { name: string; type: AsmDiskType; how: AsmDiskHow; at: Addr | null }

/** what each kind of disk holds, in blocks, and its directory's files */
export const ASM_DISK_INFO: Record<DiskKind, { label: string; blocks: number; files: number }> = {
  d64: { label: 'D64 (a 1541 disk)', blocks: 664, files: 144 },
  d71: { label: 'D71 (a 1571 disk)', blocks: 1328, files: 144 },
  d81: { label: 'D81 (a 1581 disk)', blocks: 3160, files: 296 },
};

/** the blocks a file of `n` bytes takes on the disk (254 of its bytes in each) */
export const asmDiskBlocks = (n: number): number => DiskEdit.blocksFor(n);

/** A name as a 1541 lists it: in upper case, at most 16 characters, without what DOS reads in a name (" , : * ? = @ #
 *  at the start), from a file's name (its folders and extension left out). */
export function asmDiskName(s: string, n = 16): string {
  const t = s.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toUpperCase().replace(/[_]+/g, ' ').replace(/[^\x20-\x5d]|["*?=,:]/g, '').replace(/^[@#$ ]+/, '').replace(/\s+/g, ' ').trim();
  return t.slice(0, n).trim() || 'FILE';
}

/** what is wrong with a name for the disk (null: nothing): one to 16 characters, none DOS reads, not another file's */
export function asmDiskNameProblem(name: string, others: readonly string[] = []): string | null {
  if (!name.trim()) return 'a name';
  if ([...name].length > 16) return 'at most 16 characters';
  if (/["*?=,:]/.test(name)) return 'not " * ? = , or :';
  if (/^[@#$]/.test(name)) return 'not @, # or $ first';
  if ([...name].some(c => { const k = c.toUpperCase().charCodeAt(0); return k < 0x20 || k > 0x5d; })) return 'letters, digits, spaces and !"#$%&\'()+-./;<>[] only';
  if (others.some(o => o.toUpperCase() === name.toUpperCase())) return 'another file has that name';
  return null;
}

/** the files whose bytes start with their load address, by their extension: programs, pictures, .64c charsets */
const HAS_LOAD = /\.(prg|p00|64c|koa)$/i;

/** How a file of the project goes on the disk at first: its name; a program or picture as it is (a PRG: it has its
 *  load address); a .sid's music at its address; a text or a source as it is (SEQ); other bytes after the address the
 *  program has them at (`check`, when the sources load them there once), else as they are (SEQ). */
export function asmDiskDefaults(path: string, bytes: Uint8Array, check: AsmCheck | null): AsmDiskFile {
  const name = asmDiskName(path);
  if (HAS_LOAD.test(path) || pictureFormatOf(path)) return { name, type: 'PRG', how: 'as', at: bytes.length >= 2 ? bytes[0] | (bytes[1] << 8) : null };
  if (/\.sid$/i.test(path)) {
    try { const s = parsePsid(bytes); return { name, type: 'PRG', how: 'music', at: s.location }; } catch { /* not a .sid: as data */ }
  }
  if (ASM_TEXT.test(path)) return { name, type: 'SEQ', how: 'as', at: null };
  const at = check ? asmDataAt(check, bytes) : null;
  return at != null ? { name, type: 'PRG', how: 'load', at } : { name, type: 'SEQ', how: 'as', at: null };
}

/** The bytes a file puts on the disk, or why it cannot go on so. */
export function asmDiskBytes(f: Pick<AsmDiskFile, 'how' | 'at'>, bytes: Uint8Array): Uint8Array | { problem: string } {
  if (f.how === 'music') {
    try { const s = parsePsid(bytes); return makePrg(s.location, s.data); } catch { return { problem: 'not a PSID or RSID file' }; }
  }
  if (f.how === 'load') {
    if (f.at == null) return { problem: 'a load address' };
    if (f.at + bytes.length > 0x10000) return { problem: `${bytes.length} bytes from $${h4(f.at)} go past $ffff` };
    return makePrg(f.at, bytes);
  }
  return bytes;
}

/** A disk image with the files on it in their order, and how many blocks are used and free; or what does not fit. */
export function asmDiskImage(kind: DiskKind, name: string, id: string, files: readonly { name: string; type: AsmDiskType; bytes: Uint8Array }[]): { bytes: Uint8Array; used: number; free: number } | { problem: string } {
  const d = DiskEdit.format(kind, name, id);
  const all = d.free;
  for (const f of files) {
    try { d.add(f.name, f.bytes, f.type); } catch (e) { return { problem: (e as Error).message.replace(/^add: /, '') }; }
  }
  return { bytes: d.bytes, used: all - d.free, free: d.free };
}
