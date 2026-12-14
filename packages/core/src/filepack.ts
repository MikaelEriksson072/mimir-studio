/* =====================================================================
 * A program packed or unpacked as it is, where it lies (spec 13.5u, the file manager's Pack and Unpack): Brokkr makes
 * a self-extracting file of a PRG, Sindri runs a packed one and saves the program it leaves. Here: how such a file
 * starts once it has decrunched, the settings Brokkr packs it with, the names of what is written, and what a run of
 * either says in a line. Pure: the main process runs Brokkr and Sindri (each in a worker thread) and writes the files.
 * ===================================================================== */
import { findSys } from '@mimir/brokkr';
import type { BrokkrPack } from './brokkr';
import { DEFAULT_PACK, packFileName, packOutName } from './pack';
import { notPacked, packerNames, unpackedName, type UnpackRun } from './sindri';
import type { PackEffort, PackFormat, PackPrefs, PackStart } from './types';
import { h2, h4 } from './util/hex';

/** how the file manager packs: Brokkr's format and effort, and where the program starts after decrunching (none: as
 *  filePackStart finds it) */
export interface FilePackChoice { format: PackFormat; effort: PackEffort; start?: number | null }

/** the most a PRG is: its load address and all of the C64's memory */
export const PRG_MAX = 0x10002;

/**
 * How a PRG (load address first) starts once it is in memory: with the SYS of the BASIC line it has at $0801, with RUN
 * when it is a BASIC program without one, else with a jump to where it loads. `text`: that in words.
 */
export function filePackStart(prg: Uint8Array): { start: PackStart; jmp: number | null; text: string } {
  const load = prg[0] | (prg[1] << 8), end = load + prg.length - 2;
  if (load <= 0x0801 && end > 0x0805) {
    const peek = (a: number): number => (a >= load && a < end ? prg[a - load + 2] : 0);
    const sys = findSys(peek);
    if (sys != null) return { start: 'sys', jmp: null, text: `the SYS of its BASIC line ($${h4(sys)})` };
    // a BASIC program: the first line's link points to the next line, behind the byte that ends the first
    const link = peek(0x0801) | (peek(0x0802) << 8);
    if (link > 0x0805 && link < end && peek(link - 1) === 0) return { start: 'basic', jmp: null, text: 'RUN (a BASIC program)' };
  }
  return { start: 'jmp', jmp: load, text: `a jump to where it loads ($${h4(load)})` };
}

/** Brokkr's settings for a PRG packed as it is: a self-extracting file, started as filePackStart says (or at
 *  `choice.start`), everything else Brokkr's own choice. */
export function filePackPrefs(prg: Uint8Array, choice: FilePackChoice): PackPrefs {
  const s = choice.start != null ? { start: 'jmp' as const, jmp: choice.start & 0xffff } : filePackStart(prg);
  return { ...DEFAULT_PACK, packer: 'brokkr', mode: 'sfx', format: choice.format, effort: choice.effort, start: s.start, jmp: s.jmp };
}

/** The PC file names of what Pack and Unpack make of the file `name` (`game.prg`, or a name without .prg):
 *  `game-brokkr.prg` and `game-unpacked.prg` (unpacked again: `game-unpacked_2.prg`). */
export const filePackedName = (name: string): string => packOutName({ ...DEFAULT_PACK, packer: 'brokkr', mode: 'sfx' }, name);
// (the name made safe as the packed one's is: no character a file system refuses)
export const fileUnpackedName = (name: string): string => unpackedName(packFileName(name));

/** what a C64 file's name ends with when it is the packed or the unpacked one of another, inside a disk image or a
 *  tape, where a name has 16 characters */
export const C64_PACKED = '.BRK';
export const C64_UNPACKED = '.UNP';

/**
 * A C64 file's name with `suffix` after it, in 16 characters: the name is cut to make room (`LONGFILENAME1234` and
 * `.BRK`: `LONGFILENAME.BRK`). With the name's own bytes (`raw`, padded with $a0) the bytes are kept as they are and
 * the suffix's put after them, so a name drawn in PETSCII graphics stays that. A name that ends with one of `drop`
 * has that taken off first (`GAME.BRK` unpacked is `GAME.UNP`, not `GAME.BRK.UNP`).
 */
export function c64NameWith(f: { name: string; raw?: Uint8Array }, suffix: string, drop: readonly string[] = []): { name: string; raw?: Uint8Array } {
  const room = Math.max(0, 16 - suffix.length);
  let base = f.name.replace(/ +$/, '');
  const off = drop.find(d => base.length > d.length && base.toUpperCase().endsWith(d.toUpperCase()));
  if (off) base = base.slice(0, -off.length);
  const name = `${[...base].slice(0, room).join('').replace(/ +$/, '')}${suffix}`;
  if (!f.raw) return { name };
  let n = Math.min(f.raw.length, 16);
  while (n > 0 && (f.raw[n - 1] === 0xa0 || f.raw[n - 1] === 0)) n--;
  const gone = drop.find(d => n > d.length && [...d].every((c, i) => f.raw![n - d.length + i] === (c.toUpperCase().charCodeAt(0) & 0x7f)));
  if (gone) n -= gone.length;
  n = Math.min(n, room);
  const raw = new Uint8Array(16).fill(0xa0);
  raw.set(f.raw.subarray(0, n));
  [...suffix].slice(0, 16 - n).forEach((c, i) => { raw[n + i] = c.toUpperCase().charCodeAt(0) & 0x7f; });
  return { name, raw };
}

/** the C64 names of the packed and of the unpacked file of a C64 file: `GAME.BRK`, `GAME.UNP` (each of the other) */
export const c64PackedName = (f: { name: string; raw?: Uint8Array }): { name: string; raw?: Uint8Array } => c64NameWith(f, C64_PACKED, [C64_UNPACKED]);
export const c64UnpackedName = (f: { name: string; raw?: Uint8Array }): { name: string; raw?: Uint8Array } => c64NameWith(f, C64_UNPACKED, [C64_PACKED]);

/** What Brokkr made of a file, in a line: its bytes before and after, the format taken and how it starts; or why it
 *  made none. */
export function filePackText(r: Pick<BrokkrPack, 'ok' | 'prg' | 'error' | 'tried' | 'check'>, prg: Uint8Array, prefs: PackPrefs): string {
  if (!r.ok || !r.prg) return r.error ?? 'Brokkr made no file';
  const taken = r.tried?.find(t => t.taken)?.format ?? (prefs.format === 'auto' ? 'exomizer' : prefs.format);
  const format = taken === 'brokkr' ? "Brokkr's own format" : taken === 'fast' ? "Brokkr's fast format" : "Exomizer's format";
  const start = prefs.start === 'jmp' ? `a jump to $${h4(prefs.jmp ?? 0)}` : prefs.start === 'basic' ? 'RUN' : 'the SYS of its BASIC line';
  return `${prg.length} bytes packed to ${r.prg.length} (${(100 * r.prg.length / prg.length).toFixed(1)} %), ${format}${prefs.format === 'auto' ? ' (the smallest)' : ''}; it starts with ${start}, and was decrunched to the same bytes in Brokkr's emulated C64`;
}

/** What Sindri made of a file: the program it saved (`prg`, load address first) with the packers peeled off and how
 *  the program starts, or why there is none to save (not packed, nothing came off). */
export function fileUnpackText(run: UnpackRun): { prg: Uint8Array | null; text: string } {
  const stop = `${run.stop.reason}${run.stop.detail ? `, ${run.stop.detail}` : ''}`;
  if (notPacked(run)) return { prg: null, text: `not packed: Sindri ran it as it is and it never jumped into code it wrote (it stopped: ${stop})` };
  const s = run.saved;
  if (!run.unpacked || !s) return { prg: null, text: `nothing unpacked itself: Sindri peeled off no layer (it stopped: ${stop})` };
  const port = s.port !== 0x37 ? `, with $01 = $${h2(s.port)}` : '';
  const start = s.basic ? `RUN (SYS ${s.entry} = $${h4(s.entry)})` : `SYS ${s.entry} ($${h4(s.entry)})${port}`;
  return { prg: s.prg, text: `${packerNames(run) ?? 'an unknown packer'} peeled off: $${h4(s.start)}-$${h4(s.end)}, ${s.prg.length - 2} bytes; start it with ${start}` };
}
