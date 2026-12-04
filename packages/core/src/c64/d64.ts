/* 1541 disk images (.d64): the directory, free blocks, and the files' bytes along their sector chains.
 * 35, 40 and 42 tracks, with or without the error byte per sector that some images append. A G64 (the tracks as GCR
 * bits, copy protection and all) is read through its standard sectors, which Sindri decodes into a D64 (diskSectors),
 * and a file is written back into either kind in place (writeDiskFile). */
import { g64ToD64, isG64, writeG64Sectors } from '@mimir/sindri';

export type D64FileType = 'DEL' | 'SEQ' | 'PRG' | 'USR' | 'REL';

export interface D64File {
  /** the name as shown in a directory listing (PETSCII to text; trailing shift-spaces dropped) */
  name: string;
  /** the 16 name bytes as stored, $a0-padded */
  raw: Uint8Array;
  type: D64FileType;
  /** false: a "splat" file (`*PRG`) that was never closed */
  closed: boolean;
  locked: boolean;
  /** size in blocks, as the directory says */
  blocks: number;
  /** first sector of the file */
  track: number; sector: number;
  /** the file's sector chain goes on to a track past the image's last one: the disk had more tracks than were copied
   *  into the image (a 40-track disk kept as a 35-track D64). Where it goes on, and how many of its blocks come
   *  before that, in the image (0: it starts past the end) */
  pastEnd?: { track: number; sector: number; blocks: number };
}

export interface D64Image {
  name: string; id: string; dosType: string;
  /** the kind of image: a G64's sectors were decoded from its GCR tracks */
  format: 'D64' | 'G64';
  tracks: 35 | 40 | 42;
  /** the image has an error byte per sector after the data */
  errorInfo: boolean;
  /** "blocks free" as the 1541 counts them (tracks 1-35 without the directory track) */
  freeBlocks: number;
  files: D64File[];
}

const TYPES: (D64FileType | null)[] = ['DEL', 'SEQ', 'PRG', 'USR', 'REL', null, null, null];
const SIZES: Record<number, { tracks: 35 | 40 | 42; errorInfo: boolean }> = {
  174848: { tracks: 35, errorInfo: false }, 175531: { tracks: 35, errorInfo: true },
  196608: { tracks: 40, errorInfo: false }, 197376: { tracks: 40, errorInfo: true },
  205312: { tracks: 42, errorInfo: false }, 206114: { tracks: 42, errorInfo: true },
};
const DIR_TRACK = 18;

export const sectorsOnTrack = (t: number): number => (t <= 17 ? 21 : t <= 24 ? 19 : t <= 30 ? 18 : 17);

/** The offset of a sector in an image of `tracks` tracks (without error bytes). */
export function sectorOffset(t: number, s: number, tracks: number): number {
  if (t < 1 || t > tracks || s < 0 || s >= sectorsOnTrack(t)) throw new Error(`track ${t} sector ${s} is not on the disk`);
  let n = 0;
  for (let i = 1; i < t; i++) n += sectorsOnTrack(i);
  return (n + s) * 256;
}

const sizeInfo = (u8: Uint8Array) => {
  const info = SIZES[u8.length];
  if (!info) throw new Error(`not a .d64 or .g64 disk image: ${u8.length} bytes (a 35-track D64 has 174848)`);
  return info;
};

/** a D64 (by its size) or a G64 (by its signature) */
export const isDiskImage = (u8: Uint8Array): boolean => isG64(u8) || !!SIZES[u8.length];

const decoded = new WeakMap<Uint8Array, Uint8Array>();
/**
 * The sectors of a disk image as a D64: a D64 as it is, a G64's standard sectors decoded from its GCR tracks (with an
 * error byte per sector: a track with no sectors, a copy protection's, reads as errors). Decoded once per image.
 */
export function diskSectors(image: Uint8Array): Uint8Array {
  if (!isG64(image)) return image;
  let d = decoded.get(image);
  if (!d) { d = g64ToD64(image); decoded.set(image, d); }
  return d;
}

/** PETSCII name bytes to text: letters, digits and punctuation as they look in upper case mode, other codes as `·`. */
export function petsciiName(raw: Uint8Array): string {
  let end = raw.length;
  while (end > 0 && raw[end - 1] === 0xa0) end--;
  let s = '';
  for (let i = 0; i < end; i++) {
    const b = raw[i];
    s += b >= 0x20 && b <= 0x5b ? String.fromCharCode(b) : b === 0x5d ? ']' : b === 0x5c ? '£' : b === 0x5e ? '↑' : b === 0x5f ? '←'
      : b === 0xa0 ? ' ' : (b >= 0xc1 && b <= 0xda) || (b >= 0x61 && b <= 0x7a) ? String.fromCharCode((b & 0x1f) + 0x60) : '·';
  }
  return s;
}

/** The disk's BAM sector (18/0) and the blocks free as the 1541 counts them (tracks 1-35 without the directory track). */
export function diskBam(u8: Uint8Array): { bam: Uint8Array; freeBlocks: number } {
  const { tracks } = sizeInfo(u8);
  const bam = u8.subarray(sectorOffset(DIR_TRACK, 0, tracks), sectorOffset(DIR_TRACK, 0, tracks) + 256);
  let freeBlocks = 0;
  for (let t = 1; t <= 35; t++) if (t !== DIR_TRACK) freeBlocks += bam[4 * t];
  return { bam, freeBlocks };
}

/** Where the directory's entries are in the image (D64 sectors), in their order: every entry that is not empty or
 *  scratched (its type byte not 0), as a directory listing has them. */
export function directoryEntries(u8: Uint8Array): number[] {
  const { tracks } = sizeInfo(u8);
  const { bam } = diskBam(u8);
  const entries: number[] = [];
  const seen = new Set<number>();
  // the BAM points at the first directory sector; 18/1 when the link is broken
  let t = bam[0] === DIR_TRACK ? bam[0] : DIR_TRACK, s = bam[0] === DIR_TRACK && bam[1] < sectorsOnTrack(DIR_TRACK) ? bam[1] : 1;
  while (t !== 0) {
    const off = sectorOffset(t, s, tracks);
    if (seen.has(off)) break; // a loop in the directory chain
    seen.add(off);
    for (let e = 0; e < 8; e++) if (u8[off + e * 32 + 2] !== 0) entries.push(off + e * 32);
    [t, s] = [u8[off], u8[off + 1]];
    if (t !== 0 && (t > tracks || s >= sectorsOnTrack(t))) break; // a broken link ends the listing
  }
  return entries;
}

/** The file a directory entry is: null for a type the 1541 has no name for (5-7). */
export function directoryFile(u8: Uint8Array, p: number): D64File | null {
  const kind = u8[p + 2], type = TYPES[kind & 7];
  if (!type) return null;
  const raw = u8.slice(p + 5, p + 21);
  return { name: petsciiName(raw), raw, type, closed: !!(kind & 0x80), locked: !!(kind & 0x40), blocks: u8[p + 30] | (u8[p + 31] << 8), track: u8[p + 3], sector: u8[p + 4] };
}

/** The last track a 1541 disk can have data on: the drive's head reaches it, and the biggest D64 holds it. */
const LAST_TRACK = 42;

/** Where a sector chain from `t`/`s` leaves the image: its link to a sector on a track past the image's last one (a
 *  track a 1541 disk can have), with the blocks before it. null when the chain stays in the image or breaks another way. */
function pastImageEnd(u8: Uint8Array, tracks: number, t: number, s: number): D64File['pastEnd'] | null {
  const seen = new Set<number>();
  for (let blocks = 0; t !== 0; blocks++) {
    if (t > tracks) return t <= LAST_TRACK && s < sectorsOnTrack(t) ? { track: t, sector: s, blocks } : null;
    if (t < 1 || s >= sectorsOnTrack(t)) return null;
    const off = sectorOffset(t, s, tracks);
    if (seen.has(off)) return null;
    seen.add(off);
    [t, s] = [u8[off], u8[off + 1]];
  }
  return null;
}

/** Why a file that goes on past the image's end cannot be read: where it goes on and how much of it is there. */
export function pastEndText(f: Pick<D64File, 'name' | 'track' | 'sector'> & { blocks?: number }, at: NonNullable<D64File['pastEnd']>, tracks: number): string {
  const blocks = (n: number) => `${n} block${n === 1 ? '' : 's'}`;
  const here = at.blocks ? `${f.blocks ? `${at.blocks} of its ${blocks(f.blocks)}` : blocks(at.blocks)} ${at.blocks === 1 ? 'is' : 'are'} here and the rest is not`
    : f.blocks ? `none of its ${blocks(f.blocks)} ${f.blocks === 1 ? 'is' : 'are'} here` : 'none of it is here';
  return `"${f.name}" ${at.blocks ? 'goes on' : 'starts'} at track ${at.track} sector ${at.sector}, past the end of this ${tracks}-track image: `
    + `the disk had more tracks than were copied into the image, so ${here}. Another copy of the release may have it whole`;
}

/** Read the directory of a .d64 image (or a .g64's, through its decoded sectors). */
export function parseD64(image: Uint8Array): D64Image {
  const u8 = diskSectors(image);
  const { tracks, errorInfo } = sizeInfo(u8);
  const { bam, freeBlocks } = diskBam(u8);
  const files = directoryEntries(u8).map(p => directoryFile(u8, p)).filter((f): f is D64File => f != null);
  for (const f of files) {
    const at = f.track ? pastImageEnd(u8, tracks, f.track, f.sector) : null;
    if (at) f.pastEnd = at;
  }
  const text = (a: number, n: number) => petsciiName(bam.subarray(a, a + n));
  return { name: text(0x90, 16), id: text(0xa2, 2), dosType: text(0xa5, 2), format: u8 === image ? 'D64' : 'G64', tracks, errorInfo, freeBlocks, files };
}

/** A file's sectors along its chain: where each is in the D64 and how many of its bytes are the file's. */
function fileChain(u8: Uint8Array, f: Pick<D64File, 'name' | 'track' | 'sector'> & { blocks?: number }): { track: number; sector: number; off: number; used: number }[] {
  const { tracks } = sizeInfo(u8);
  const chain: { track: number; sector: number; off: number; used: number }[] = [];
  const seen = new Set<number>();
  let t = f.track, s = f.sector;
  if (t === 0) throw new Error(`"${f.name}" has no data on the disk`);
  while (t !== 0) {
    if (t > tracks && t <= LAST_TRACK && s < sectorsOnTrack(t)) throw new Error(pastEndText(f, { track: t, sector: s, blocks: chain.length }, tracks));
    const off = sectorOffset(t, s, tracks);
    if (seen.has(off)) throw new Error(`"${f.name}": its sector chain loops back to track ${t} sector ${s}`);
    seen.add(off);
    const [nt, ns] = [u8[off], u8[off + 1]];
    // the last sector: the second byte is the index of its last used byte
    chain.push({ track: t, sector: s, off, used: (nt === 0 ? Math.max(1, ns) + 1 : 256) - 2 });
    [t, s] = [nt, ns];
  }
  return chain;
}

/** A sector chain no directory entry starts: its sectors in order, and the second byte of the last one. */
export interface LooseChain {
  track: number; sector: number;
  sectors: { track: number; sector: number }[];
  /** the last sector's second byte: DOS has the index of its last byte there, some loaders (EA's) the number of bytes */
  last: number;
}

/**
 * The sector chains on a disk that the directory does not list: a loader's own files, or a scratched file's sectors.
 * A chain starts at a sector no other sector links to, and every sector on it reads (a G64's error byte), is off the
 * directory track and in no listed file, and links on to another such sector or ends it (track 0). In disk order.
 */
export function looseChains(image: Uint8Array): LooseChain[] {
  const u8 = diskSectors(image);
  const { tracks, errorInfo } = sizeInfo(u8);
  let total = 0;
  for (let t = 1; t <= tracks; t++) total += sectorsOnTrack(t);
  const index = (t: number, s: number) => sectorOffset(t, s, tracks) >> 8;
  const taken = new Uint8Array(total);
  for (let s = 0; s < sectorsOnTrack(DIR_TRACK); s++) taken[index(DIR_TRACK, s)] = 1;
  for (const f of parseD64(image).files) {
    let t = f.track, s = f.sector;
    for (let n = 0; t && n < total; n++) {
      if (t > tracks || s >= sectorsOnTrack(t) || taken[index(t, s)] === 2) break;
      taken[index(t, s)] = 2;
      const o = sectorOffset(t, s, tracks);
      [t, s] = [u8[o], u8[o + 1]];
    }
  }
  // a sector that reads and is no one else's; its link: the next sector's index, -1 at the end, -2 when it is not one
  const free = (t: number, s: number) => !taken[index(t, s)] && (!errorInfo || u8[total * 256 + index(t, s)] <= 1);
  const next = new Int32Array(total).fill(-2), into = new Uint8Array(total), where: [number, number][] = [];
  for (let t = 1; t <= tracks; t++) for (let s = 0; s < sectorsOnTrack(t); s++) {
    where.push([t, s]);
    if (!free(t, s)) continue;
    const o = sectorOffset(t, s, tracks), nt = u8[o], ns = u8[o + 1];
    if (nt === 0) { if (ns >= 1) next[index(t, s)] = -1; }
    else if (nt <= tracks && ns < sectorsOnTrack(nt) && free(nt, ns)) { next[index(t, s)] = index(nt, ns); into[index(nt, ns)]++; }
  }
  const out: LooseChain[] = [];
  for (let i = 0; i < total; i++) {
    if (next[i] === -2 || into[i]) continue;
    const sectors: { track: number; sector: number }[] = [];
    const seen = new Set<number>();
    let j = i;
    for (;;) {
      seen.add(j);
      sectors.push({ track: where[j][0], sector: where[j][1] });
      if (next[j] < 0 || seen.has(next[j])) break;
      j = next[j];
    }
    if (next[j] !== -1) continue; // it runs into a sector that is not one, or back on itself
    out.push({ track: where[i][0], sector: where[i][1], sectors, last: u8[(j << 8) + 1] });
  }
  return out;
}

/** Whose a sector of a disk is: a file the directory lists (its name, and which of its blocks it is), the directory
 *  (the BAM at 18/0, the directory's own sectors), or a sector chain no file lists (looseChains: named by where it
 *  starts). */
export interface SectorOwner {
  kind: 'file' | 'bam' | 'directory' | 'chain';
  /** the file's name; a chain's start as "17/0"; '' for the BAM and the directory */
  name: string;
  /** the block it is in the file or the chain (from 1), and how many there are */
  block: number;
  blocks: number;
}

/** The owner of each sector of a disk image (track × 256 + sector), as its directory and its sector chains say; an
 *  image that is no disk has none. Worked out once per image. */
export function sectorOwners(image: Uint8Array): ReadonlyMap<number, SectorOwner> {
  let out = owners.get(image);
  if (out) return out;
  out = new Map<number, SectorOwner>();
  owners.set(image, out);
  try {
    const u8 = diskSectors(image), { tracks } = sizeInfo(u8);
    const chain = (t: number, s: number): [number, number][] => {
      const at: [number, number][] = [], seen = new Set<number>();
      while (t !== 0 && t <= tracks && s < sectorsOnTrack(t) && !seen.has(t * 256 + s)) {
        seen.add(t * 256 + s);
        at.push([t, s]);
        const off = sectorOffset(t, s, tracks);
        [t, s] = [u8[off], u8[off + 1]];
      }
      return at;
    };
    const put = (ts: [number, number][], kind: SectorOwner['kind'], name: string) =>
      ts.forEach(([t, s], i) => { if (!out!.has(t * 256 + s)) out!.set(t * 256 + s, { kind, name, block: i + 1, blocks: ts.length }); });
    put([[DIR_TRACK, 0]], 'bam', '');
    const { bam } = diskBam(u8);
    put(chain(DIR_TRACK, bam[0] === DIR_TRACK && bam[1] < sectorsOnTrack(DIR_TRACK) ? bam[1] : 1), 'directory', '');
    for (const f of parseD64(image).files) if (f.track) put(chain(f.track, f.sector), 'file', f.name);
    for (const c of looseChains(image)) put(c.sectors.map(x => [x.track, x.sector]), 'chain', `${c.track}/${c.sector}`);
  } catch { /* not a disk the directory of can be read: no owners */ }
  return out;
}
const owners = new WeakMap<Uint8Array, Map<number, SectorOwner>>();

/** The bytes of a file (for a PRG, its load address first), following its sector chain. */
export function readD64File(image: Uint8Array, f: Pick<D64File, 'name' | 'track' | 'sector'>): Uint8Array {
  const u8 = diskSectors(image);
  const chain = fileChain(u8, f);
  const out = new Uint8Array(chain.reduce((n, c) => n + c.used, 0));
  let p = 0;
  for (const c of chain) { out.set(u8.subarray(c.off + 2, c.off + 2 + c.used), p); p += c.used; }
  return out;
}

/**
 * A copy of the disk image with the file's bytes replaced along its own sector chain (a D64's sectors, or a G64's data
 * blocks encoded again in place, so the rest of its tracks stays as it was: a copy protection's too). The bytes must
 * fill as many blocks as the file has on the disk; the last one's length byte follows them.
 */
export function writeDiskFile(image: Uint8Array, f: Pick<D64File, 'name' | 'track' | 'sector'>, data: Uint8Array): Uint8Array {
  const u8 = diskSectors(image);
  const chain = fileChain(u8, f);
  const need = Math.max(1, Math.ceil(data.length / 254));
  if (need !== chain.length) throw new Error(`"${f.name}" is ${chain.length} block${chain.length === 1 ? '' : 's'} on the disk, and ${data.length} bytes need ${need}`);
  const writes = chain.map((c, k) => {
    const sector = u8.slice(c.off, c.off + 256), part = data.subarray(k * 254, k * 254 + 254);
    sector.set(part, 2);
    if (k === chain.length - 1) { sector[1] = part.length + 1; sector.fill(0, 2 + part.length); }
    return { track: c.track, sector: c.sector, data: sector };
  });
  if (isG64(image)) return writeG64Sectors(image, writes);
  const out = image.slice(), { tracks } = sizeInfo(out);
  for (const w of writes) out.set(w.data, sectorOffset(w.track, w.sector, tracks));
  return out;
}

/** A host file name for a disk file: the name with characters Windows does not allow replaced, plus `.prg` for programs. */
export function d64FileName(f: Pick<D64File, 'name' | 'type'>): string {
  // eslint-disable-next-line no-control-regex
  const base = f.name.replace(/[<>:"/\\|?*\u0000-\u001f·]/g, '_').replace(/[. ]+$/, '').trim() || 'file';
  return `${base}.${f.type.toLowerCase()}`;
}

/**
 * Write a 35-track image with these files (closed, one after another from track 1, skipping the directory track).
 * Names are taken as PETSCII upper case (ASCII letters, digits, punctuation).
 */
export function makeD64(o: { name: string; id?: string; files: { name: string; type?: D64FileType; data: Uint8Array }[] }): Uint8Array {
  const tracks = 35, u8 = new Uint8Array(174848);
  const used = new Set<string>();
  const bamOff = sectorOffset(DIR_TRACK, 0, tracks);
  const petscii = (s: string, n: number) => { const b = new Uint8Array(n).fill(0xa0); for (let i = 0; i < Math.min(n, s.length); i++) b[i] = s.toUpperCase().charCodeAt(i) & 0x7f; return b; };
  const take = (t: number, s: number) => { used.add(`${t}/${s}`); return sectorOffset(t, s, tracks); };
  let ft = 1, fs = 0;
  const nextData = (): [number, number] => {
    for (;;) {
      if (ft === DIR_TRACK) { ft++; fs = 0; }
      if (ft > tracks) throw new Error('the files do not fit on a 35-track disk');
      if (fs < sectorsOnTrack(ft)) return [ft, fs++];
      ft++; fs = 0;
    }
  };
  // directory sectors 18/1, 18/4, 18/7 …: 8 entries each
  const dirSectors: number[] = [];
  for (let i = 0; i < Math.max(1, Math.ceil(o.files.length / 8)); i++) dirSectors.push(1 + 3 * i);
  if (dirSectors[dirSectors.length - 1] >= sectorsOnTrack(DIR_TRACK)) throw new Error('too many files for the directory track');
  o.files.forEach((f, i) => {
    const chain: [number, number][] = [];
    for (let p = 0; p === 0 || p < f.data.length; p += 254) chain.push(nextData());
    chain.forEach(([t, s], k) => {
      const off = take(t, s), part = f.data.subarray(k * 254, k * 254 + 254);
      if (k + 1 < chain.length) { u8[off] = chain[k + 1][0]; u8[off + 1] = chain[k + 1][1]; } else { u8[off] = 0; u8[off + 1] = part.length + 1; }
      u8.set(part, off + 2);
    });
    const d = take(DIR_TRACK, dirSectors[i >> 3]) + (i & 7) * 32;
    u8[d + 2] = 0x80 | TYPES.indexOf(f.type ?? 'PRG');
    u8[d + 3] = chain[0][0]; u8[d + 4] = chain[0][1];
    u8.set(petscii(f.name, 16), d + 5);
    u8[d + 30] = chain.length & 0xff; u8[d + 31] = chain.length >> 8;
  });
  dirSectors.forEach((s, i) => {
    const off = take(DIR_TRACK, s);
    if (i + 1 < dirSectors.length) { u8[off] = DIR_TRACK; u8[off + 1] = dirSectors[i + 1]; } else { u8[off] = 0; u8[off + 1] = 0xff; }
  });
  take(DIR_TRACK, 0);
  u8[bamOff] = DIR_TRACK; u8[bamOff + 1] = 1; u8[bamOff + 2] = 0x41;
  for (let t = 1; t <= tracks; t++) {
    let free = 0, bits = 0;
    for (let s = 0; s < sectorsOnTrack(t); s++) if (!used.has(`${t}/${s}`)) { free++; bits |= 1 << s; }
    u8[bamOff + 4 * t] = free; u8[bamOff + 4 * t + 1] = bits & 0xff; u8[bamOff + 4 * t + 2] = (bits >> 8) & 0xff; u8[bamOff + 4 * t + 3] = bits >> 16;
  }
  u8.set(petscii(o.name, 16), bamOff + 0x90);
  u8[bamOff + 0xa0] = 0xa0; u8[bamOff + 0xa1] = 0xa0;
  u8.set(petscii(o.id ?? '01', 2), bamOff + 0xa2);
  u8[bamOff + 0xa4] = 0xa0; u8[bamOff + 0xa5] = 0x32; u8[bamOff + 0xa6] = 0x41;
  for (let i = 0xa7; i <= 0xaa; i++) u8[bamOff + i] = 0xa0;
  return u8;
}
