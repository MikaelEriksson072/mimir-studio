/* =====================================================================
 * A program packed or unpacked as it is, where it lies (spec 13.5u, the file manager's Pack and Unpack): Brokkr makes
 * a self-extracting file of a PRG, Sindri runs a packed one and saves the program it leaves. Here: how such a file
 * starts once it has decrunched, the settings Brokkr packs it with, the names of what is written, and what a run of
 * either says in a line. Several programs can be packed into one file: each is put where it loads, in one piece of
 * memory (filesPackImage), and the file that comes of it loads them all and starts one. Pure: the main process runs
 * Brokkr and Sindri (each in a worker thread) and writes the files.
 * ===================================================================== */
import { findSys } from '@mimir/brokkr';
import type { BrokkrPack } from './brokkr';
import { DEFAULT_PACK, mergeRanges, packFileName, packImage, packOutName } from './pack';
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
  const s = startOf(prg), load = prg[0] | (prg[1] << 8);
  if (s.start === 'sys') return { start: 'sys', jmp: null, text: `the SYS of its BASIC line ($${h4(s.sys)})` };
  if (s.start === 'basic') return { start: 'basic', jmp: null, text: 'RUN (a BASIC program)' };
  return { start: 'jmp', jmp: load, text: `a jump to where it loads ($${h4(load)})` };
}

/** what the memory a PRG fills has at $0801: a BASIC line with a SYS (and where it goes), a BASIC program, or neither */
function startOf(prg: Uint8Array): { start: 'sys'; sys: number } | { start: 'basic' } | { start: 'jmp' } {
  const load = prg[0] | (prg[1] << 8), end = load + prg.length - 2;
  if (load <= 0x0801 && end > 0x0805) {
    const peek = (a: number): number => (a >= load && a < end ? prg[a - load + 2] : 0);
    const sys = findSys(peek);
    if (sys != null) return { start: 'sys', sys };
    // a BASIC program: the first line's link points to the next line, behind the byte that ends the first
    const link = peek(0x0801) | (peek(0x0802) << 8);
    if (link > 0x0805 && link < end && peek(link - 1) === 0) return { start: 'basic' };
  }
  return { start: 'jmp' };
}

/** Several PRGs as the one piece of memory a single packed file holds: `prg` (its load address first) is `start` to
 *  `end` (exclusive), with `zeros` bytes between the programs that none of them fills; `overlaps`: the bytes two of
 *  them (`a` before `b` in the order given) both fill, where the later one's are. */
export interface FilesImage { prg: Uint8Array; start: number; end: number; zeros: number; overlaps: { a: number; b: number; start: number; end: number }[] }

/** The memory several PRGs fill when each is loaded where it belongs, in the order given: a later one's bytes are over
 *  an earlier one's where they overlap (as loading them one after the other leaves them), and what lies between them
 *  is zeros. */
export function filesPackImage(prgs: readonly Uint8Array[]): FilesImage {
  const parts = prgs.map(p => ({ start: p[0] | (p[1] << 8), bytes: p.subarray(2) }));
  const image = packImage(parts) ?? { start: 0, bytes: new Uint8Array(0) };
  const prg = new Uint8Array(image.bytes.length + 2);
  prg[0] = image.start & 0xff; prg[1] = (image.start >> 8) & 0xff;
  prg.set(image.bytes, 2);
  const filled = mergeRanges(parts.map(p => ({ start: p.start, end: p.start + p.bytes.length }))).reduce((n, r) => n + r.end - r.start, 0);
  const overlaps: FilesImage['overlaps'] = [];
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) {
    const start = Math.max(parts[a].start, parts[b].start), end = Math.min(parts[a].start + parts[a].bytes.length, parts[b].start + parts[b].bytes.length);
    if (end > start) overlaps.push({ a, b, start, end });
  }
  return { prg, start: image.start, end: image.start + image.bytes.length, zeros: image.bytes.length - filled, overlaps };
}

/**
 * How several PRGs packed into one file start once they are all in memory: with the SYS of the BASIC line they leave
 * at $0801, with RUN when that is a BASIC program without one, else with a jump to where the first of them loads.
 */
export function filesPackStart(prgs: readonly Uint8Array[]): { start: PackStart; jmp: number | null; text: string } {
  const s = startOf(filesPackImage(prgs).prg), load = prgs.length ? prgs[0][0] | (prgs[0][1] << 8) : 0;
  if (s.start === 'sys') return { start: 'sys', jmp: null, text: `the SYS of the BASIC line at $0801 ($${h4(s.sys)})` };
  if (s.start === 'basic') return { start: 'basic', jmp: null, text: 'RUN (a BASIC program is at $0801)' };
  return { start: 'jmp', jmp: load, text: `a jump to where the first of them loads ($${h4(load)})` };
}

/** One of several programs packed into one file, as the file manager's dialog lists it before the pack: where it
 *  loads (`end` exclusive), and what starting it means: the SYS of its own BASIC line (`at`: where that goes), where
 *  it loads (`at`), or RUN for a BASIC program without a SYS (`at` null: no address starts it). */
export interface FilesLookProgram { name: string; load: number; end: number; what: 'sys' | 'basic' | 'load'; at: number | null }

/** What several programs come to as one file, before anything is packed: the memory they fill and the zeros between
 *  them, how the file starts when nothing else is said (filesPackStart), each program with the address that starts
 *  it, and the bytes two of them both fill (`a` before `b`: `b`'s are there). */
export interface FilesLook { start: number; end: number; zeros: number; auto: { start: PackStart; jmp: number | null; text: string }; programs: FilesLookProgram[]; overlaps: FilesImage['overlaps'] }

export function filesPackLook(files: readonly { name: string; prg: Uint8Array }[]): FilesLook {
  const prgs = files.map(f => f.prg), img = filesPackImage(prgs);
  return {
    start: img.start, end: img.end, zeros: img.zeros, auto: filesPackStart(prgs), overlaps: img.overlaps,
    programs: files.map((f) => {
      const load = f.prg[0] | (f.prg[1] << 8), s = startOf(f.prg);
      return { name: f.name, load, end: load + f.prg.length - 2, what: s.start === 'sys' ? 'sys' : s.start === 'basic' ? 'basic' : 'load', at: s.start === 'sys' ? s.sys : s.start === 'basic' ? null : load };
    }),
  };
}

/** Brokkr's settings for a PRG packed as it is: a self-extracting file, started as filePackStart says (or at
 *  `choice.start`), everything else Brokkr's own choice. */
export function filePackPrefs(prg: Uint8Array, choice: FilePackChoice): PackPrefs {
  const s = choice.start != null ? { start: 'jmp' as const, jmp: choice.start & 0xffff } : filePackStart(prg);
  return { ...DEFAULT_PACK, packer: 'brokkr', mode: 'sfx', format: choice.format, effort: choice.effort, start: s.start, jmp: s.jmp };
}

/** Brokkr's settings for several PRGs packed into one self-extracting file, started as filesPackStart says (or at
 *  `choice.start`). */
export function filesPackPrefs(prgs: readonly Uint8Array[], choice: FilePackChoice): PackPrefs {
  const s = choice.start != null ? { start: 'jmp' as const, jmp: choice.start & 0xffff } : filesPackStart(prgs);
  return { ...DEFAULT_PACK, packer: 'brokkr', mode: 'sfx', format: choice.format, effort: choice.effort, start: s.start, jmp: s.jmp };
}

/** The PC file names of what Pack and Unpack make of the file `name` (`game.prg`, or a name without .prg):
 *  `game-brokkr.prg` and `game-unpacked.prg` (unpacked again: `game-unpacked_2.prg`). */
export const filePackedName = (name: string): string => packOutName({ ...DEFAULT_PACK, packer: 'brokkr', mode: 'sfx' }, name);
// (the name made safe as the packed one's is: no character a file system refuses)
export const fileUnpackedName = (name: string): string => unpackedName(packFileName(name));

/**
 * A name typed for the one file a Pack or an Unpack writes, in place of the name it would get. In a folder: a file
 * name without a folder in it or a character a file system refuses, with `.prg` put after it when it does not end so.
 * Inside a disk image or a tape (`inside`): a C64 name of 1 to 16 characters. `error` says what is wrong with it.
 */
export function fileOwnName(typed: string, inside: boolean): { name: string } | { error: string } {
  const n = typed.trim();
  if (inside) {
    const len = [...n].length;
    return len >= 1 && len <= 16 ? { name: n } : { error: len ? `A C64 file's name is 16 characters at most: this is ${len}` : 'A C64 file\'s name is 1 to 16 characters' };
  }
  // eslint-disable-next-line no-control-regex
  if (!n || n === '.' || n === '..' || /[\\/:*?"<>|\u0000-\u001f]/.test(n)) return { error: 'A file\'s name cannot be empty or have any of \\ / : * ? " < > | in it' };
  if (n.endsWith('.')) return { error: 'A file\'s name cannot end with a dot' };
  if (n.length > 200) return { error: 'A file\'s name is at most 200 characters' };
  return { name: /\.prg$/i.test(n) ? n : `${n}.prg` };
}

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
  const start = prefs.start === 'jmp' ? `a jump to $${h4(prefs.jmp ?? 0)}` : prefs.start === 'basic' ? 'RUN' : 'the SYS of its BASIC line';
  return `${prg.length} bytes packed to ${r.prg.length} (${(100 * r.prg.length / prg.length).toFixed(1)} %), ${formatText(r, prefs)}; it starts with ${start}, and was decrunched to the same bytes in Brokkr's emulated C64`;
}

/** the format a pack took, in words */
function formatText(r: Pick<BrokkrPack, 'tried'>, prefs: PackPrefs): string {
  const taken = r.tried?.find(t => t.taken)?.format ?? (prefs.format === 'auto' ? 'exomizer' : prefs.format);
  return `${taken === 'brokkr' ? "Brokkr's own format" : taken === 'fast' ? "Brokkr's fast format" : "Exomizer's format"}${prefs.format === 'auto' ? ' (the smallest)' : ''}`;
}

/** What Brokkr made of several files packed into one, in a line: their bytes and the one file's, the memory it fills
 *  (with what lies between the programs, and whose bytes are where two overlap), the format and how it starts; or why
 *  it made none. */
export function filesPackText(r: Pick<BrokkrPack, 'ok' | 'prg' | 'error' | 'tried' | 'check'>, files: readonly { name: string; prg: Uint8Array }[], prefs: PackPrefs): string {
  if (!r.ok || !r.prg) return r.error ?? 'Brokkr made no file';
  const img = filesPackImage(files.map(f => f.prg)), sum = files.reduce((n, f) => n + f.prg.length, 0);
  const span = (a: number, b: number): string => `$${h4(a)}-$${h4(b - 1)}`;
  const over = img.overlaps.slice(0, 3).map(o => `${files[o.a].name} and ${files[o.b].name} both fill ${span(o.start, o.end)}, where the bytes are ${files[o.b].name}'s`);
  if (img.overlaps.length > 3) over.push(`${img.overlaps.length - 3} more overlap`);
  const start = prefs.start === 'jmp' ? `a jump to $${h4(prefs.jmp ?? 0)}` : prefs.start === 'basic' ? 'RUN' : 'the SYS of the BASIC line at $0801';
  return `${files.length} programs, ${sum} bytes, packed into one file of ${r.prg.length} (${(100 * r.prg.length / sum).toFixed(1)} %): they fill ${span(img.start, img.end)}`
    + `${img.zeros ? `, with ${img.zeros} ${img.zeros === 1 ? 'byte' : 'bytes'} between them that ${img.zeros === 1 ? 'is zero' : 'are zeros'}` : ''}${over.length ? `; ${over.join('; ')}` : ''}; ${formatText(r, prefs)}; `
    + `it starts with ${start}, and was decrunched to the same bytes in Brokkr's emulated C64`;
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
