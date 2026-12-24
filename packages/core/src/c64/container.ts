/* What holds C64 files, for the file manager (spec 13.5u): a disk image (.d64, .d71, .d81; a .g64 through its
 * sectors), a tape archive (.t64), a tape (.tap) and a Lynx archive (.lnx), each listed, read and changed the same
 * way. A container is its file's bytes: every change gives the bytes of the changed file, and nothing is kept here.
 *
 * What can be changed:
 *   D64, D71, D81  everything (DiskEdit): files added, removed, renamed, the disk's name, its directory's order
 *   G64            the same, through its sectors: a changed sector's data block is written again where it was, so
 *                  the rest of the tracks (a copy protection's bits) stays. A sector the image has no data block
 *                  for cannot be written, and the change is then refused
 *   T64, LNX       written anew with the files they then hold (programs only in a T64)
 *   TAP            a tape is its pulses: it is written anew only when it holds nothing but files in the KERNAL's own
 *                  format, read without errors (a tape made here is one). A turbo loader's tape is read only: its
 *                  files are copied out of it
 *
 * A file between a container and a PC's folder (hostFileName, c64FileOfHost): a program is `name.prg`, a sequential
 * file `name.seq`, a user file `name.usr`; or, asked for, PC64's .p00/.s00/.u00, which keep the C64 name's bytes. */
import { isG64, writeG64Sectors } from '@mimir/sindri';
import { diskSectors, petsciiName } from './d64';
import { DISK_KINDS, DiskEdit, diskKindOf, diskName, type DiskEntry, type DiskKind } from './diskedit';
import { isLnx, lnxFileBytes, makeLnx, readLnx } from './lnx';
import { isPc64, makePc64, pc64Name, pc64TypeOf, readPc64 } from './pc64';
import { isT64, makeT64, readT64 } from './t64';
import { isTap, makeTap, readTape, type TapeFile } from './tap';

export type ContainerKind = DiskKind | 'g64' | 't64' | 'tap' | 'lnx';
/** the kinds a new, empty one can be made of */
export type NewContainerKind = DiskKind | 't64' | 'tap' | 'lnx';

export const CONTAINER_KINDS: Record<ContainerKind, { label: string; what: string }> = {
  d64: { label: 'D64', what: 'a 1541 disk' },
  d71: { label: 'D71', what: 'a 1571 disk' },
  d81: { label: 'D81', what: 'a 1581 disk' },
  g64: { label: 'G64', what: 'a 1541 disk as its GCR tracks' },
  t64: { label: 'T64', what: 'a tape archive' },
  tap: { label: 'TAP', what: 'a tape' },
  lnx: { label: 'LNX', what: 'a Lynx archive' },
};

/** what a file's name says it holds C64 files as (by its extension); null: a file like any other */
export function containerKindOfName(name: string): ContainerKind | null {
  const m = /\.([a-z0-9]{3})$/i.exec(name), ext = m ? m[1].toLowerCase() : '';
  return ext in CONTAINER_KINDS ? (ext as ContainerKind) : null;
}

/** what bytes are, by what is in them (a disk image by its size); null: none of the kinds */
export function containerKindOf(bytes: Uint8Array): ContainerKind | null {
  if (isG64(bytes)) return 'g64';
  if (isTap(bytes)) return 'tap';
  if (isT64(bytes)) return 't64';
  const disk = diskKindOf(bytes);
  if (disk) return disk;
  return isLnx(bytes) ? 'lnx' : null;
}

export type C64FileType = 'PRG' | 'SEQ' | 'USR' | 'REL' | 'DEL' | 'CBM' | 'DATA';

/** a C64 file on its way between two places: its name (and the name's 16 bytes, where it came from a place that has
 *  them), its type and its bytes (a PRG's with its load address first) */
export interface C64File {
  name: string; raw?: Uint8Array; type: 'PRG' | 'SEQ' | 'USR' | 'DEL'; data: Uint8Array;
  /** the name it had before containerCopies gave it this one */
  copyOf?: string;
}

export interface ContainerItem {
  /** its place in the container's order: what read, remove and rename are told */
  id: number;
  name: string;
  /** the name's 16 bytes, padded with $a0 */
  raw: Uint8Array;
  type: C64FileType;
  /** `*`: never closed (a disk's) */
  closed: boolean;
  locked: boolean;
  /** its blocks as the container says them (a disk's directory may say anything), and its bytes as they are read;
   *  null: they cannot be (a broken chain) */
  blocks: number;
  size: number | null;
  /** where a program loads */
  load: number | null;
  /** what is wrong or unusual with it */
  note?: string;
  /** it has bytes that read() gives */
  readable: boolean;
  /** a 1581's sub-directory, gone into as a folder: its first track (what it is known by) and how many it has */
  dir?: { track: number; tracks: number };
  /** a disk's file: the sector it starts at, as its directory entry says (what a drive finds it by) */
  start?: { track: number; sector: number };
}

export interface ContainerList {
  kind: ContainerKind;
  /** `D64: a 1541 disk, 35 tracks` */
  what: string;
  /** the disk's or the tape's own name, and a disk's ID with its DOS type (`01 2A`) */
  title: string; id: string;
  /** blocks free (a disk's) and what an empty one has; null: no such count */
  free: number | null; blocks: number | null;
  items: ContainerItem[];
  /** files can be added, removed and renamed; else why not */
  writable: boolean; why: string | null;
  /** it has a directory whose entries can be put in another order and drawn in (a disk's) */
  directory: boolean;
  /** a 1581 disk: sub-directories can be made in it, and the longest run of whole free tracks one could take */
  dirs?: { most: number };
  /** what is listed is a sub-directory: its first track and its tracks */
  sub?: { track: number; tracks: number };
}

const blocksOf = (n: number): number => Math.max(1, Math.ceil(n / 254));
const padded = (raw: Uint8Array | undefined, name: string): Uint8Array => {
  if (!raw) return diskName(name);
  const out = new Uint8Array(16).fill(0xa0);
  out.set(raw.subarray(0, 16));
  return out;
};
/** a name's bytes with what pads them (shifted spaces, spaces, zeros) off its end */
const trimmed = (raw: Uint8Array): Uint8Array => { let n = raw.length; while (n > 0 && (raw[n - 1] === 0xa0 || raw[n - 1] === 0x20 || raw[n - 1] === 0)) n--; return raw.subarray(0, n); };
const sameName = (a: Uint8Array, b: Uint8Array): boolean => { const x = trimmed(a), y = trimmed(b); return x.length === y.length && x.every((v, i) => v === y[i]); };

/* ---- disks ---- */

/** A disk image opened to be changed: a D64, D71 or D81 as it is, a G64 through its sectors. `done()` gives the
 *  image's bytes with what was changed on `disk` (a G64's changed sectors written back into its tracks). */
export function openDisk(bytes: Uint8Array, dir = 0): { disk: DiskEdit; kind: ContainerKind; done: () => Uint8Array } {
  if (dir) {
    const root = new DiskEdit(bytes.slice());
    return { disk: diskIn(root, dir), kind: root.kind, done: () => root.bytes };
  }
  if (isG64(bytes)) {
    const before = diskSectors(bytes), disk = new DiskEdit(before.slice());
    return {
      disk, kind: 'g64',
      done: () => {
        const writes: { track: number; sector: number; data: Uint8Array }[] = [];
        for (let t = 1; t <= disk.tracks; t++) for (let s = 0; s < disk.sectorsOn(t); s++) {
          const o = disk.offset(t, s);
          for (let i = 0; i < 256; i++) if (disk.bytes[o + i] !== before[o + i]) { writes.push({ track: t, sector: s, data: disk.bytes.slice(o, o + 256) }); break; }
        }
        if (!writes.length) return bytes;
        try { return writeG64Sectors(bytes, writes); } catch (e) {
          throw new Error(`The G64 cannot be changed this way: ${e instanceof Error ? e.message : String(e)}. Copy its files to a D64 and change that`);
        }
      },
    };
  }
  const disk = new DiskEdit(bytes.slice());
  return { disk, kind: disk.kind, done: () => disk.bytes };
}

/** a 1581's sub-directory by its first track (0: the disk's own directory) */
function diskIn(root: DiskEdit, dir: number): DiskEdit {
  if (!dir) return root;
  const sub = root.dirAt(dir);
  if (!sub) throw new Error(`there is no sub-directory from track ${dir} on the disk any more`);
  return sub;
}

function diskItem(d: DiskEdit, f: DiskEntry, id: number): ContainerItem {
  let size: number | null = null, note: string | undefined, load: number | null = null;
  const art = f.type === 'DEL' && f.track === 0, dir = d.dirOf(f);
  if (dir) note = `a sub-directory: tracks ${dir.track}-${dir.track + dir.tracks - 1}, ${(dir.tracks - 1) * 40} blocks for files`;
  else if (f.type === 'CBM') note = 'a partition of the 1581 that is no sub-directory: its blocks one after the other, not a file';
  else if (art) size = 0;
  else {
    try {
      const chain = d.chain(f);
      if (chain.length) {
        const last = d.sector(...chain[chain.length - 1]);
        size = (chain.length - 1) * 254 + Math.max(0, last[1] - 1);
        const first = d.sector(...chain[0]);
        if (f.type === 'PRG' && size >= 2) load = first[2] | (first[3] << 8);
      } else size = 0;
    } catch (e) { note = e instanceof Error ? e.message : String(e); }
  }
  if (f.type === 'REL' && !note) note = 'a relative file: its records are read as one run of bytes';
  return { id, name: f.name, raw: f.raw, type: f.type, closed: f.closed, locked: f.locked, blocks: f.blocks, size, load, ...(note ? { note } : {}), readable: size != null && f.type !== 'CBM', ...(dir ? { dir } : { start: { track: f.track, sector: f.sector } }) };
}

/* ---- tapes ---- */

const tapeType = (f: TapeFile): C64FileType => (f.type === 'SEQ' ? 'SEQ' : f.type === 'PRG' || f.type === 'BASIC' ? 'PRG' : 'DATA');
const tapeRaw = (f: TapeFile): Uint8Array => {
  const out = new Uint8Array(16).fill(0xa0);
  if (f.raw) out.set(trimmed(f.raw.subarray(0, 16)));
  else out.set(trimmed(diskName(f.name)));
  return out;
};
function tapeItem(f: TapeFile, id: number): ContainerItem {
  const type = tapeType(f), isPrg = type === 'PRG' && f.load != null;
  const notes = [f.format !== 'cbm' && f.format !== 't64' ? `${f.format} format` : '', f.backwards ? 'on the tape\'s other side' : '', ...f.errors, f.note ?? ''].filter(Boolean);
  return {
    id, name: f.name, raw: tapeRaw(f), type, closed: true, locked: false,
    blocks: blocksOf(f.data.length + (isPrg ? 2 : 0)), size: f.type === 'END' ? 0 : f.data.length + (isPrg ? 2 : 0), load: f.load,
    ...(notes.length ? { note: notes.join('; ') } : {}), readable: f.type !== 'END' && f.data.length > 0,
  };
}
/** a tape file's bytes as a file: a program's with its load address first */
function tapeBytes(f: TapeFile): Uint8Array {
  if (tapeType(f) !== 'PRG' || f.load == null) return f.data.slice();
  const out = new Uint8Array(f.data.length + 2);
  out[0] = f.load & 0xff; out[1] = f.load >> 8; out.set(f.data, 2);
  return out;
}

/** why a tape cannot be written anew with other files; null: it can (it holds only KERNAL files read whole) */
function tapeFixed(bytes: Uint8Array): string | null {
  const img = readTape(bytes);
  if (img.unknown.length) return 'the tape has data no format here reads (a turbo loader\'s): written anew it would lose them';
  const odd = img.files.find(f => f.format !== 'cbm' || (f.type !== 'PRG' && f.type !== 'BASIC' && f.type !== 'END') || f.errors.length || f.backwards);
  if (!odd) return null;
  return odd.format !== 'cbm' ? `the tape has files of a turbo loader (${odd.format}): a tape is its pulses, and written anew it would lose them`
    : odd.errors.length ? `"${odd.name}" was not read whole (${odd.errors[0]}): written anew the tape would lose what is there`
    : `"${odd.name}" is a ${odd.type === 'SEQ' ? 'sequential file' : 'file'} the tape is not written anew with`;
}
type TapFile = Parameters<typeof makeTap>[0]['files'][number];
const tapFiles = (bytes: Uint8Array): TapFile[] => readTape(bytes).files.filter(f => f.type !== 'END').map(f => ({
  name: f.name, data: f.data, load: f.saved ?? f.load ?? 0x0801, basic: f.type === 'BASIC',
  ...(f.header ? { header: f.header.subarray(21) } : {}),
}));
const tapEnd = (bytes: Uint8Array): boolean => readTape(bytes).files.some(f => f.type === 'END');

/** a program's name as a tape has it: upper case, the characters a KERNAL header keeps */
const tapeName = (f: C64File): string => (f.raw ? petsciiName(padded(f.raw, f.name)) : f.name).replace(/·/g, ' ').slice(0, 16).toUpperCase();

/* ---- the same for every kind ---- */

/** What a container holds. Throws in words when its bytes are not what `kind` says. */
export function containerList(bytes: Uint8Array, kind: ContainerKind, dir = 0): ContainerList {
  const base = { kind, id: '', free: null as number | null, blocks: null as number | null, directory: false };
  if (kind === 'd64' || kind === 'd71' || kind === 'd81' || kind === 'g64') {
    const root = kind === 'g64' ? new DiskEdit(diskSectors(bytes)) : new DiskEdit(bytes);
    if (kind !== 'g64' && root.kind !== kind) throw new Error(`not a .${kind}: its ${bytes.length} bytes are a ${root.kind.toUpperCase()}'s`);
    const disk = diskIn(root, dir), part = disk.part;
    return {
      ...base, what: part ? `a sub-directory of a 1581 disk: tracks ${part.track}-${part.track + part.tracks - 1}` : `${CONTAINER_KINDS[kind].label}: ${CONTAINER_KINDS[kind].what}, ${disk.tracks} tracks`,
      title: disk.name, id: `${disk.id} ${disk.dosType}`, free: disk.free, blocks: disk.room,
      items: disk.files.map((f, i) => diskItem(disk, f, i)), writable: true, why: null, directory: true,
      ...(disk.kind === 'd81' ? { dirs: { most: disk.freeTracks[1] } } : {}), ...(part ? { sub: part } : {}),
    };
  }
  if (dir) throw new Error(`${CONTAINER_KINDS[kind].label} has no sub-directories: those are a 1581 disk's`);
  if (kind === 't64') {
    const img = readT64(bytes);
    return {
      ...base, what: `T64: a tape archive (${img.t64!.signature})`, title: img.t64!.name,
      items: img.files.map(tapeItem), writable: true, why: null,
    };
  }
  if (kind === 'tap') {
    const img = readTape(bytes), why = tapeFixed(bytes);
    return {
      ...base, what: `TAP: a tape, ${Math.round(img.seconds)} s${img.unknown.length ? `, with ${img.unknown.length} stretch${img.unknown.length === 1 ? '' : 'es'} of data no format here reads` : ''}`, title: '',
      items: img.files.map(tapeItem), writable: !why, why: why ? `Read only: ${why}. Its files are copied out of it` : null,
    };
  }
  const lnx = readLnx(bytes);
  return {
    ...base, what: `LNX: a Lynx archive (${lnx.signature || 'Lynx'})`, title: '',
    items: lnx.files.map((f, id) => ({
      id, name: f.name, raw: f.raw, type: f.type, closed: true, locked: false, blocks: f.blocks, size: f.size,
      load: f.type === 'PRG' && f.size >= 2 ? bytes[f.offset] | (bytes[f.offset + 1] << 8) : null,
      ...(f.type === 'REL' ? { note: 'a relative file: its side sectors and records as one run of bytes' } : f.note ? { note: f.note } : {}), readable: f.type !== 'DEL',
    })),
    writable: true, why: null,
  };
}

/** A file read out of a container, by its place (ContainerItem.id). */
export function containerRead(bytes: Uint8Array, kind: ContainerKind, id: number, dir = 0): C64File & { item: ContainerItem } {
  const list = containerList(bytes, kind, dir), item = list.items[id];
  if (!item) throw new RangeError(`there is no file ${id + 1} in it (it has ${list.items.length})`);
  if (item.dir) throw new Error(`"${item.name}" is a sub-directory: go into it and copy its files`);
  if (!item.readable) throw new Error(`"${item.name}" cannot be read${item.note ? `: ${item.note}` : ''}`);
  const type = item.type === 'SEQ' || item.type === 'USR' || item.type === 'DEL' ? item.type : item.type === 'DATA' || item.type === 'REL' ? 'SEQ' : 'PRG';
  let data: Uint8Array;
  if (kind === 'd64' || kind === 'd71' || kind === 'd81' || kind === 'g64') {
    const disk = diskIn(new DiskEdit(kind === 'g64' ? diskSectors(bytes) : bytes), dir);
    data = disk.readEntry(disk.files[id]);
  } else if (kind === 't64') data = tapeBytes(readT64(bytes).files[id]);
  else if (kind === 'tap') data = tapeBytes(readTape(bytes).files[id]);
  else data = lnxFileBytes(bytes, readLnx(bytes).files[id]);
  return { name: item.name, raw: item.raw, type, data, item };
}

/** the items a file would take the place of: the ones with its name (a name's bytes where both have them) */
export function containerSame(list: ContainerList, f: Pick<C64File, 'name' | 'raw'>): ContainerItem[] {
  const raw = padded(f.raw, f.name);
  return list.items.filter(i => sameName(i.raw, raw));
}

/** what a copy's name has after it when its name is there already: a PC file's before its extension */
export const COPY_SUFFIX = '_copy';

/** The PC name a copy of `name` gets where that name is there already: `game.prg` is `game_copy.prg`, then
 *  `game_copy2.prg` (a folder's has it last). `taken`: the names there are, in lower case; the new one is added. */
export function hostCopyName(name: string, taken: Set<string>, folder = false): string {
  const ext = folder ? '' : /[^.](\.[^.\s]+)$/.exec(name)?.[1] ?? '', stem = name.slice(0, name.length - ext.length);
  let out = `${stem}${COPY_SUFFIX}${ext}`;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${stem}${COPY_SUFFIX}${n}${ext}`;
  taken.add(out.toLowerCase());
  return out;
}

/**
 * Files on their way into a container, each with a name nothing has there: one whose name is there already (or that
 * a file before it has) gets `_COPY` after it, then `_COPY2`, the name cut to make room in its 16 characters. The
 * name's bytes stay as they are, and the underscore is the C64's own ($a4); a tape's header has a space for it, as for
 * every graphics character. A line drawn in a directory (a DEL with no file behind it) keeps its name.
 */
export function containerCopies(list: ContainerList, files: readonly C64File[]): C64File[] {
  const tap = list.kind === 'tap';
  const key = (f: C64File): string => (tap ? tapeName(f).trimEnd().toUpperCase() : trimmed(padded(f.raw, f.name)).join());
  const taken = new Set(list.items.map(i => (tap ? i.name.trimEnd().toUpperCase() : trimmed(i.raw).join())));
  // (the names that are free are kept first, so a copy's new name is none of them)
  const free = files.map((f) => { const k = key(f); if (taken.has(k)) return false; taken.add(k); return true; });
  return files.map((f, i) => {
    if (free[i] || (f.type === 'DEL' && !f.data.length)) return f;
    const base = trimmed(padded(f.raw, f.name));
    for (let n = 1; ; n++) {
      const text = `${COPY_SUFFIX.slice(1).toUpperCase()}${n > 1 ? n : ''}`, stem = trimmed(base.subarray(0, 15 - text.length));
      const raw = new Uint8Array(16).fill(0xa0);
      raw.set([...stem, tap ? 0x20 : 0xa4, ...[...text].map(c => c.charCodeAt(0))]);
      const out: C64File = { ...f, name: `${petsciiName(stem)}${tap ? ' ' : '_'}${text}`, raw, copyOf: f.name }, k = key(out);
      if (!taken.has(k)) { taken.add(k); return out; }
    }
  });
}

export interface ContainerChange {
  bytes: Uint8Array;
  /** what was done, a line each (`FIRST added, 12 blocks`), and what was not, with why */
  did: string[]; not: string[];
}

/**
 * Files added. A file whose name is there already takes that file's place with `replace`, else it is not added (said
 * in `not`). A file that does not fit, or that the container has no place for (a sequential file in a T64), is
 * said in `not` and the others go in.
 */
export function containerAdd(bytes: Uint8Array, kind: ContainerKind, files: readonly C64File[], replace = false, dir = 0): ContainerChange {
  const did: string[] = [], not: string[] = [];
  const blocks = (n: number) => `${n} block${n === 1 ? '' : 's'}`;
  const went = (f: C64File, name: string, over: boolean) => (f.copyOf != null ? `${f.copyOf} added as ${f.name}` : `${name} ${over ? 'replaced' : 'added'}`);
  if (kind === 'd64' || kind === 'd71' || kind === 'd81' || kind === 'g64') {
    const { disk, done } = openDisk(bytes, dir);
    for (const f of files) {
      const raw = padded(f.raw, f.name);
      try {
        const there = disk.files.filter(e => sameName(e.raw, raw));
        if (there.length && !replace) { not.push(`"${f.name}" is there already`); continue; }
        // (a file does not take a partition's place: that would be all the partition holds, gone)
        if (there.some(e => e.type === 'CBM')) { not.push(`"${f.name}": a ${there.some(e => disk.dirOf(e)) ? 'sub-directory' : 'partition'} has that name`); continue; }
        const keep = disk.bytes.slice();
        for (const e of there) disk.removeEntry(e);
        try {
          const e = disk.add(f.name || '?', f.data, f.type, f.raw ? raw : undefined);
          did.push(`${went(f, e.name, there.length > 0)}, ${blocks(e.blocks)}`);
        } catch (e) { disk.bytes.set(keep); throw e; }
      } catch (e) { not.push((e instanceof Error ? e.message : String(e)).replace(/^add: /, '')); }
    }
    return { bytes: did.length ? done() : bytes, did, not };
  }
  const programs = files.filter(f => {
    if (kind === 'lnx') return true;
    if (f.type !== 'PRG') { not.push(`"${f.name}" is a ${f.type} file: a ${CONTAINER_KINDS[kind].label} takes programs`); return false; }
    if (f.data.length < 3) { not.push(`"${f.name}" has no bytes after its load address`); return false; }
    return true;
  });
  if (kind === 't64') {
    const list = readT64(bytes);
    let now = list.files.map(f => ({ name: f.name, raw: f.raw, load: f.load ?? 0, data: f.data, fileType: f.t64!.fileType, type: f.t64!.type }));
    for (const f of programs) {
      const raw = Uint8Array.from(trimmed(padded(f.raw, f.name))), full = new Uint8Array(16).fill(0x20);
      full.set(raw);
      const there = now.filter(e => sameName(e.raw ?? diskName(e.name), full));
      if (there.length && !replace) { not.push(`"${f.name}" is there already`); continue; }
      now = now.filter(e => !there.includes(e));
      now.push({ name: f.name, raw: full, load: f.data[0] | (f.data[1] << 8), data: f.data.subarray(2), fileType: 0x82, type: 1 });
      did.push(went(f, petsciiName(padded(f.raw, f.name)), there.length > 0));
    }
    return { bytes: did.length ? makeT64({ raw: list.t64!.raw, files: now }) : bytes, did, not };
  }
  if (kind === 'tap') {
    const why = tapeFixed(bytes);
    if (why) throw new Error(`Nothing can be added to this tape: ${why}`);
    let now = tapFiles(bytes);
    for (const f of programs) {
      const name = tapeName(f), there = now.filter(e => e.name.trimEnd().toUpperCase() === name.trimEnd().toUpperCase());
      if (there.length && !replace) { not.push(`"${f.name}" is there already`); continue; }
      now = now.filter(e => !there.includes(e));
      now.push({ name, data: f.data.subarray(2), load: f.data[0] | (f.data[1] << 8), basic: false });
      did.push(went(f, name, there.length > 0));
    }
    return { bytes: did.length ? makeTap({ files: now, endOfTape: tapEnd(bytes) }) : bytes, did, not };
  }
  const lnx = readLnx(bytes);
  let now = lnx.files.filter(f => f.type !== 'REL' && f.type !== 'DEL').map(f => ({ raw: f.raw, type: f.type as 'PRG' | 'SEQ' | 'USR', data: lnxFileBytes(bytes, f) }));
  const lost = lnx.files.length - now.length;
  for (const f of programs) {
    if (f.type === 'DEL') { not.push(`"${f.name}" is a DEL file: a Lynx archive has none`); continue; }
    const raw = padded(f.raw, f.name), there = now.filter(e => sameName(e.raw, raw));
    if (there.length && !replace) { not.push(`"${f.name}" is there already`); continue; }
    now = now.filter(e => !there.includes(e));
    now.push({ raw, type: f.type, data: f.data });
    did.push(`${went(f, petsciiName(raw), there.length > 0)}, ${blocks(blocksOf(f.data.length))}`);
  }
  if (did.length && lost) throw new Error(`The archive has ${lost} relative file${lost === 1 ? '' : 's'}, which would be lost when it is written anew: nothing was changed`);
  return { bytes: did.length ? makeLnx(now) : bytes, did, not };
}

/** Files taken out, by their places. */
export function containerRemove(bytes: Uint8Array, kind: ContainerKind, ids: readonly number[], dir = 0): ContainerChange {
  const did: string[] = [], not: string[] = [], gone = new Set(ids);
  if (kind === 'd64' || kind === 'd71' || kind === 'd81' || kind === 'g64') {
    const { disk, done } = openDisk(bytes, dir), files = disk.files;
    for (const id of ids) {
      const f = files[id];
      if (!f) { not.push(`there is no file ${id + 1}`); continue; }
      // (a partition's blocks are its own run of sectors: given back to the directory it is in, with all it held)
      const sub = disk.dirOf(f);
      disk.removeEntry(f);
      did.push(f.type === 'CBM' ? `${f.name} removed with all that was in it: ${f.blocks} blocks free again${sub ? '' : ' (a partition)'}` : `${f.name} removed`);
    }
    return { bytes: did.length ? done() : bytes, did, not };
  }
  if (kind === 't64') {
    const list = readT64(bytes);
    const keep = list.files.filter((f, i) => { if (gone.has(i)) did.push(`${f.name} removed`); return !gone.has(i); });
    return { bytes: did.length ? makeT64({ raw: list.t64!.raw, files: keep.map(f => ({ name: f.name, raw: f.raw, load: f.load ?? 0, data: f.data, fileType: f.t64!.fileType, type: f.t64!.type })) }) : bytes, did, not };
  }
  if (kind === 'tap') {
    const why = tapeFixed(bytes);
    if (why) throw new Error(`Nothing can be removed from this tape: ${why}`);
    const img = readTape(bytes), real = img.files.filter(f => f.type !== 'END');
    const keep = tapFiles(bytes).filter((_f, i) => { const at = img.files.indexOf(real[i]); if (gone.has(at)) did.push(`${real[i].name} removed`); return !gone.has(at); });
    return { bytes: did.length ? makeTap({ files: keep, endOfTape: tapEnd(bytes) }) : bytes, did, not };
  }
  const lnx = readLnx(bytes);
  const keep = lnx.files.filter((f, i) => { if (gone.has(i)) did.push(`${f.name} removed`); return !gone.has(i); });
  const odd = keep.find(f => f.type === 'REL' || f.type === 'DEL');
  if (did.length && odd) throw new Error(`The archive has the ${odd.type} file "${odd.name}", which would be lost when it is written anew: nothing was changed`);
  return { bytes: did.length ? makeLnx(keep.map(f => ({ raw: f.raw, type: f.type as 'PRG' | 'SEQ' | 'USR', data: lnxFileBytes(bytes, f) }))) : bytes, did, not };
}

/** A file given another name: as typed (`to`, upper case PETSCII), or as its 16 bytes (`raw`). */
export function containerRename(bytes: Uint8Array, kind: ContainerKind, id: number, to: string, raw?: Uint8Array, dir = 0): Uint8Array {
  const n = [...to].length;
  if (!raw && (n < 1 || n > 16)) throw new RangeError(`A C64 file's name is 1 to 16 characters ("${to}" is ${n})`);
  const name = padded(raw, to);
  if (kind === 'd64' || kind === 'd71' || kind === 'd81' || kind === 'g64') {
    const { disk, done } = openDisk(bytes, dir), f = disk.files[id];
    if (!f) throw new RangeError(`there is no file ${id + 1} on the disk`);
    if (disk.files.some(e => e.at !== f.at && sameName(e.raw, name))) throw new RangeError(`"${petsciiName(name)}" is on the disk already`);
    disk.renameRaw(f, name);
    return done();
  }
  if (kind === 't64') {
    const list = readT64(bytes);
    if (!list.files[id]) throw new RangeError(`there is no file ${id + 1} in the archive`);
    const spaced = new Uint8Array(16).fill(0x20);
    spaced.set(trimmed(name));
    return makeT64({ raw: list.t64!.raw, files: list.files.map((f, i) => ({ name: f.name, raw: i === id ? spaced : f.raw, load: f.load ?? 0, data: f.data, fileType: f.t64!.fileType, type: f.t64!.type })) });
  }
  if (kind === 'tap') {
    const why = tapeFixed(bytes);
    if (why) throw new Error(`A file of this tape cannot be renamed: ${why}`);
    const img = readTape(bytes), real = img.files.filter(f => f.type !== 'END'), at = real.indexOf(img.files[id]);
    if (at < 0) throw new RangeError(`there is no file ${id + 1} on the tape`);
    return makeTap({ files: tapFiles(bytes).map((f, i) => (i === at ? { ...f, name: petsciiName(name).replace(/·/g, ' ') } : f)), endOfTape: tapEnd(bytes) });
  }
  const lnx = readLnx(bytes);
  if (!lnx.files[id]) throw new RangeError(`there is no file ${id + 1} in the archive`);
  const odd = lnx.files.find(f => f.type === 'REL' || f.type === 'DEL');
  if (odd) throw new Error(`The archive has the ${odd.type} file "${odd.name}", which would be lost when it is written anew: nothing was changed`);
  return makeLnx(lnx.files.map((f, i) => ({ raw: i === id ? name : f.raw, type: f.type as 'PRG' | 'SEQ' | 'USR', data: lnxFileBytes(bytes, f) })));
}

/** A new, empty sub-directory of so many tracks in a 1581 disk's directory (`dir`: in the sub-directory from that
 *  track). Gives the image and the track the new one starts at. */
export function containerMakeDir(bytes: Uint8Array, kind: ContainerKind, name: string, tracks: number, dir = 0): { bytes: Uint8Array; track: number; name: string } {
  if (kind !== 'd81') throw new Error(`Only a 1581 disk (.d81) has sub-directories: ${CONTAINER_KINDS[kind].label} has none`);
  const { disk, done } = openDisk(bytes, dir);
  try {
    const e = disk.makeDir(name, tracks);
    return { bytes: done(), track: e.track, name: e.name };
  } catch (e) { throw new Error((e instanceof Error ? e.message : String(e)).replace(/^makeDir: /, '').replace(/^./, c => c.toUpperCase())); }
}

/** A new, empty one: a formatted disk with a name and an ID, an archive or a tape with no files. */
export function containerNew(kind: NewContainerKind, name = '', id = '01'): Uint8Array {
  if (kind === 't64') return makeT64({ name, files: [] });
  if (kind === 'tap') return makeTap({ files: [] });
  if (kind === 'lnx') return makeLnx([]);
  return DiskEdit.format(kind, name, id).bytes;
}

/* ---- between a container and a PC's folder ---- */

const EXT: Record<string, C64File['type']> = { prg: 'PRG', seq: 'SEQ', usr: 'USR', del: 'DEL' };

/** The PC file name of a C64 file: its name with what Windows does not allow replaced and `.prg`, `.seq` or `.usr`
 *  by its type (`pc64`: PC64's name, `.p00`); a name `taken` has already (in lower case) gets ` (2)`, and is added. */
export function hostFileName(f: Pick<ContainerItem, 'name' | 'type'>, how: 'plain' | 'pc64' = 'plain', taken?: Set<string>): string {
  const type = f.type === 'SEQ' || f.type === 'USR' || f.type === 'REL' ? f.type : f.type === 'DEL' ? 'DEL' : f.type === 'DATA' ? 'SEQ' : 'PRG';
  let out: string;
  if (how === 'pc64') out = pc64Name(f.name, type === 'DEL' ? 'PRG' : type, taken);
  else {
    // eslint-disable-next-line no-control-regex
    const base = f.name.replace(/[<>:"/\\|?*\u0000-\u001f·]/g, '_').replace(/[. ]+$/, '').replace(/^ +/, '') || 'file';
    const ext = f.type === 'DATA' ? 'bin' : type.toLowerCase();
    out = `${base}.${ext}`;
    for (let n = 2; taken?.has(out.toLowerCase()); n++) out = `${base} (${n}).${ext}`;
  }
  taken?.add(out.toLowerCase());
  return out;
}

/** a C64 file as the bytes of a PC file: as they are, or behind PC64's header with the name's bytes */
export const hostFileBytes = (f: C64File, how: 'plain' | 'pc64' = 'plain'): Uint8Array => (how === 'pc64' ? makePc64(padded(f.raw, f.name), f.data) : f.data);

/**
 * The C64 file a PC file is: a PC64 file (.p00, .s00, .u00) with the name its header has; else its type by its
 * extension (.prg, .seq, .usr, .del, which is left off the name; any other is a program with its whole name) and its
 * name cut to 16 characters. `cut`: the name was longer.
 */
export function c64FileOfHost(name: string, bytes: Uint8Array): C64File & { cut: boolean } {
  const pc = pc64TypeOf(name);
  if (pc && isPc64(bytes)) {
    const f = readPc64(bytes);
    return { name: f.name, raw: f.raw, type: pc === 'REL' ? 'SEQ' : pc, data: f.data, cut: false };
  }
  const m = /^(.*)\.([a-z0-9]+)$/i.exec(name), type = m ? EXT[m[2].toLowerCase()] : undefined;
  const base = (type && m ? m[1] : name) || name;
  const chars = [...base];
  return { name: chars.slice(0, 16).join(''), type: type ?? 'PRG', data: bytes, cut: chars.length > 16 };
}
