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
import { moreSidsOf, parsePsid } from './c64/psid';
import { MORE_SIDS_MAX, prgSids, programSids } from './c64/program-sids';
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

/** The SIDs besides the C64's own that the music on a disk is for, the lowest address first (two at most): the program's
 *  (`path` null: as `check` finds them, in what its sources take in and in its memory), those a .sid's header says, and
 *  those of SidTracker's player in a file that has its load address. `file`: a file's own bytes, `bytes`: those it puts
 *  on the disk (null: not read yet). */
export function asmDiskSids(files: readonly { path: string | null; file: Uint8Array | null; bytes: Uint8Array | null }[], check: AsmCheck | null): Addr[] {
  const of = (f: (typeof files)[number]): Addr[] => (f.path === null ? (check?.ok ? programSids(check.asm) : []) : [...(f.file ? moreSidsOf(f.file) : []), ...(f.bytes ? prgSids(f.bytes) : [])]);
  return [...new Set(files.flatMap(of))].sort((a, b) => a - b).slice(0, MORE_SIDS_MAX);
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

/** the files of a project's folder that are not put on the project's disk (asmProjectDisk): the project's own file,
 *  disk, tape and cartridge images, snapshots, archives and the PC's programs (sources and text are left out by
 *  ASM_TEXT) */
const NOT_ON_DISK = /\.mimir(\.json)?$|\.(d64|d71|d81|d80|d82|g64|g71|p64|x64|nib|nbz|tap|t64|crt|vsf|zip|7z|gz|rar|lha|exe|dll|jar|com)$/i;

/** a file of the folder goes on the project's disk: data (not a source or a text, nor what NOT_ON_DISK names) */
export const asmOnProjectDisk = (path: string): boolean => !ASM_TEXT.test(path) && !NOT_ON_DISK.test(path);

/** The project's disk, and the names of the files on it (the program's first) and of those left out, with why. */
export interface AsmProjectDisk { bytes: Uint8Array; names: string[]; left: { path: string; why: string }[] }

/**
 * The disk the Assembler's debugger puts in the whole C64's drive 8 when no disk is mounted (spec 10.7, Disken i
 * station 8): the program as Mimir assembles it, named `prgName`, then the project's files that are data, in the order
 * given, each as Export to a disk image puts it on at first (asmDiskDefaults: a program or a picture as it is, a .sid's
 * music at its address, other bytes after the address the program has them at, else as they are). A name another file
 * has gets a number after it; a file that is the program again (its name the program's: the build's own output) is not
 * put on; one that cannot go on so, or does not fit, is left out. A D64, named `diskName`, ID 01.
 */
export function asmProjectDisk(diskName: string, prgName: string, prg: Uint8Array | null, files: readonly { path: string; bytes: Uint8Array }[], check: AsmCheck | null): AsmProjectDisk {
  const d = DiskEdit.format('d64', asmDiskName(`${diskName}.d64`), '01');
  const names: string[] = [], left: { path: string; why: string }[] = [];
  const own = asmDiskName(prgName);
  if (prg && prg.length > 2) { d.add(own, prg); names.push(own); }
  for (const f of files) {
    if (!asmOnProjectDisk(f.path) || !f.bytes.length) continue;
    const at = asmDiskDefaults(f.path, f.bytes, check);
    if (at.name.toUpperCase() === own.toUpperCase()) continue;
    const b = asmDiskBytes(at, f.bytes);
    if ('problem' in b) { left.push({ path: f.path, why: b.problem }); continue; }
    let n = at.name;
    for (let k = 2; names.some(x => x.toUpperCase() === n.toUpperCase()); k++) n = `${at.name.slice(0, 16 - String(k).length - 1).trim()} ${k}`;
    try { d.add(n, b, at.type); names.push(n); } catch (e) { left.push({ path: f.path, why: (e as Error).message.replace(/^add: "[^"]*" /, '') }); }
  }
  return { bytes: d.bytes, names, left };
}
