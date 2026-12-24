/* =====================================================================
 * Disk images made and changed: a 1541 disk (.d64, 35 tracks; one of 40 or 42 is read, and written on its first 35),
 * a 1571 disk (.d71, both sides: 70 tracks) and a 1581 disk (.d81, 80 tracks of 40 sectors). A DiskEdit is an image
 * with its directory, its block availability map (BAM) and its files' sector chains kept in step: a file added takes
 * free sectors as VICE's c1541 picks them (its first on the track nearest the directory's that has a free one; the
 * next 10 sectors on on a 1541, 6 on a 1571, one on a 1581; from a full track on to the next one away from the
 * directory, at the sector the step gives), a file removed gives its sectors back, and validate() works the BAM out
 * again from the files, as the drive's V command.
 *
 * The layouts, as VICE's c1541 writes them (its images and these are the same, byte for byte, for the same files):
 *   D64  18/0  the link to the directory (18/1), "A", then four bytes a track from byte 4: how many sectors are free
 *              and a bit a sector (set: free); the disk's name at $90 (16, padded with $a0), its ID at $a2, "2A" at $a5
 *        18/1… the directory, eight entries a sector, the next sector three on
 *   D71  18/0  as a D64's, with $80 at byte 3 (two sides) and, from $dd, how many sectors are free on each of the
 *              tracks 36-70; 53/0 has their bits, three bytes a track. Track 53 (the directory's on the other side)
 *              is taken whole and has no files
 *   D81  40/0  the link to the directory (40/3), "D", the name at 4, the ID at $16, "3D" at $19
 *        40/1  the BAM of tracks 1-40: the link to 40/2, "D", $bb, the ID, $c0, and from $10 six bytes a track: how
 *              many sectors are free and 40 bits; 40/2 the same for tracks 41-80
 *        40/3… the directory
 *   A 1581's sub-directory is a partition (an entry of type CBM: a run of whole tracks, its first sector and its
 *   blocks in the entry) with the same three things on its own first track: t/0 the header (the link to t/3, "D",
 *   the name, the ID, "3D"), t/1 and t/2 a BAM of all 80 tracks in which only the partition's own are free to
 *   take, t/3… its directory. Track and sector numbers in it are the disk's own. The drive takes a partition for a
 *   sub-directory when it is 120 blocks or more, starts at a sector 0, ends at a track's end and does not hold the
 *   directory track of the directory it is in. A DiskEdit of one (dir(), makeDir()) is the same image seen from
 *   that track: what is written there is on the disk. Any other partition is a run of blocks from any sector on, for a
 *   program's own use (makePartition, readPartition); one that could be a sub-directory is made one by formatting it
 *   (formatDir). An image of 81 to 83 tracks is read: the drive's own BAM has 80, and files are written on those.
 * A relative file (REL) has, beside the chain of its records, side sectors that say where each block of it is: 120 blocks
 *   a side sector (its number at 2, the record length at 3, the six side sectors of its group from 4, the blocks from
 *   16), each linked to the next. A 1541 and a 1571 have one group of six at most; a 1581 has as many as the disk
 *   holds, and a super side sector ($fe at 2, the first side sector of each group from 3) that the entry leads to.
 *   Compared with what a 1581's ROM writes (diskedit.test.ts).
 * A GEOS file has an info block, and one of records (VLIR) an index of chains where another file has its bytes: both
 *   are known as the file's own (removed with it, taken by validate()), and are not made here.
 * A directory entry is 32 bytes: the file's type at 2 ($80 closed, $40 locked; 1 SEQ, 2 PRG, 3 USR, 4 REL, on a 1581
 * 5 CBM, a partition), its first track and sector at 3, its name at 5 (16, padded with $a0), a REL file's side sector at
 * 21 and its record length at 23, its blocks at 30.
 * ===================================================================== */
import { petsciiName } from './d64';

export type DiskKind = 'd64' | 'd71' | 'd81';
export type DiskFileType = 'DEL' | 'SEQ' | 'PRG' | 'USR' | 'REL' | 'CBM';
const TYPES: (DiskFileType | null)[] = ['DEL', 'SEQ', 'PRG', 'USR', 'REL', 'CBM', null, null];

/** a file of the directory */
export interface DiskEntry {
  name: string; raw: Uint8Array; type: DiskFileType; closed: boolean; locked: boolean;
  /** its size in blocks, as the directory says */
  blocks: number;
  track: number; sector: number;
  /** where its entry is in the image */
  at: number;
  /** a REL file's record length, in bytes */
  record?: number;
}

const D64_SIZES: Record<number, number> = { 174848: 35, 175531: 35, 196608: 40, 197376: 40, 205312: 42, 206114: 42 };
const D71_SIZES: readonly number[] = [349696, 351062];
// (80 tracks, or up to 83 as some programs make them; each with a byte a sector of error codes after them, or without)
const D81_SIZES: Record<number, number> = { 819200: 80, 822400: 80, 829440: 81, 832680: 81, 839680: 82, 842960: 82, 849920: 83, 853240: 83 };
/** what kind of image bytes are, by their size: null for none of them */
export const diskKindOf = (b: Uint8Array): DiskKind | null => (D64_SIZES[b.length] ? 'd64' : D71_SIZES.includes(b.length) ? 'd71' : D81_SIZES[b.length] ? 'd81' : null);
/** a new image's size, and how many blocks an empty disk has free */
export const DISK_KINDS: Record<DiskKind, { label: string; size: number; blocks: number; drive: string }> = {
  d64: { label: 'D64', size: 174848, blocks: 664, drive: '1541' },
  d71: { label: 'D71', size: 349696, blocks: 1328, drive: '1571' },
  d81: { label: 'D81', size: 819200, blocks: 3160, drive: '1581' },
};

/** a name as the disk has it: 16 bytes of PETSCII padded with $a0 (letters in upper case, as typed on a C64; an
 *  underscore is the C64's own, the graphics character $a4) */
export function diskName(name: string, n = 16): Uint8Array {
  const out = new Uint8Array(n).fill(0xa0);
  [...name].slice(0, n).forEach((c, i) => {
    const k = c.toUpperCase().charCodeAt(0);
    out[i] = c === '£' ? 0x5c : c === '↑' ? 0x5e : c === '←' ? 0x5f : c === '_' ? 0xa4 : k >= 0x20 && k <= 0x5d ? k : 0x3f;
  });
  return out;
}

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();
const sameRaw = (a: Uint8Array, b: Uint8Array): boolean => a.every((v, i) => v === b[i]);

/** the blocks a side sector lists, the side sectors of a group, and the groups a 1581's super side sector has room for */
const SIDE_BLOCKS = 120, SIDE_GROUP = 6, SIDE_GROUPS = 126;

export class DiskEdit {
  readonly kind: DiskKind;
  /** the image: its sectors one after the other (and a D64's error bytes after them, when it has them) */
  readonly bytes: Uint8Array;
  readonly tracks: number;
  /** the directory's track, and the tracks the BAM has (a file's sectors are taken there) */
  readonly dirTrack: number;
  private readonly bamTracks: number;
  /** a 1581's sub-directory: its first track and how many tracks it is; null: the disk's own directory */
  readonly part: { track: number; tracks: number } | null;
  /** the tracks a file's sectors are taken on: all the BAM has, a sub-directory's own */
  private readonly lo: number; private readonly hi: number;

  constructor(bytes: Uint8Array, part?: { track: number; tracks: number }) {
    const kind = diskKindOf(bytes);
    if (!kind) throw new Error(`not a .d64, .d71 or .d81 disk image: ${bytes.length} bytes (a D64 has 174848, a D71 349696, a D81 819200)`);
    this.kind = kind; this.bytes = bytes;
    this.tracks = kind === 'd81' ? D81_SIZES[bytes.length] : kind === 'd71' ? 70 : D64_SIZES[bytes.length];
    this.bamTracks = kind === 'd81' ? 80 : kind === 'd71' ? 70 : 35;
    if (part && (kind !== 'd81' || !Number.isInteger(part.track) || !Number.isInteger(part.tracks) || part.track < 1 || part.tracks < 3 || part.track + part.tracks - 1 > 80)) {
      throw new RangeError(`not a sub-directory of a 1581 disk: ${part.tracks} tracks from track ${part.track}`);
    }
    this.part = part ? { track: part.track, tracks: part.tracks } : null;
    this.dirTrack = part ? part.track : kind === 'd81' ? 40 : 18;
    this.lo = part ? part.track : 1;
    this.hi = part ? part.track + part.tracks - 1 : this.bamTracks;
  }

  /** a new, formatted disk: empty, with a name and an ID (two characters) */
  static format(kind: DiskKind, name = '', id = '01'): DiskEdit {
    const d = new DiskEdit(new Uint8Array(DISK_KINDS[kind].size));
    d.formatDisk(name, id);
    return d;
  }

  /* ---- sectors ---- */
  sectorsOn(t: number): number {
    if (this.kind === 'd81') return 40;
    // (a 1571's second side has the first one's zones again)
    const u = this.kind === 'd71' && t > 35 ? t - 35 : t;
    return u <= 17 ? 21 : u <= 24 ? 19 : u <= 30 ? 18 : 17;
  }
  has(t: number, s: number): boolean { return Number.isInteger(t) && Number.isInteger(s) && t >= 1 && t <= this.tracks && s >= 0 && s < this.sectorsOn(t); }
  offset(t: number, s: number): number {
    if (!this.has(t, s)) throw new RangeError(`there is no track ${t} sector ${s} on the disk (tracks 1-${this.tracks}, ${this.kind === 'd81' ? '40 sectors each' : '17 to 21 sectors each'})`);
    if (this.kind === 'd81') return ((t - 1) * 40 + s) * 256;
    let n = 0;
    for (let i = 1; i < t; i++) n += this.sectorsOn(i);
    return (n + s) * 256;
  }
  /** a sector's 256 bytes, in the image: what is written there is on the disk */
  sector(t: number, s: number): Uint8Array { const o = this.offset(t, s); return this.bytes.subarray(o, o + 256); }
  /** how many sectors the disk has */
  get sectors(): number { let n = 0; for (let t = 1; t <= this.tracks; t++) n += this.sectorsOn(t); return n; }

  /* ---- the BAM ---- */
  private get header(): number { return this.offset(this.dirTrack, 0); }
  /** where a track's count of free sectors is in the BAM; -1 for a track the BAM has none for */
  private countAt(t: number): number {
    if (t < 1 || t > this.bamTracks) return -1;
    if (this.kind === 'd81') return this.offset(this.dirTrack, t <= 40 ? 1 : 2) + 0x10 + 6 * ((t - 1) % 40);
    return t > 35 ? this.header + 0xdd + (t - 36) : this.header + 4 * t;
  }
  /** where a track's bits are (set: the sector is free) */
  private bitsAt(t: number): number {
    if (t < 1 || t > this.bamTracks) return -1;
    return this.kind === 'd71' && t > 35 ? this.offset(53, 0) + 3 * (t - 36) : this.countAt(t) + 1;
  }
  isFree(t: number, s: number): boolean {
    const b = this.bitsAt(t);
    return this.has(t, s) && b >= 0 && !!(this.bytes[b + (s >> 3)] & (1 << (s & 7)));
  }
  /** a sector taken (true when it was free) */
  allocate(t: number, s: number): boolean {
    if (!this.isFree(t, s)) { this.offset(t, s); return false; }
    this.bytes[this.bitsAt(t) + (s >> 3)] &= ~(1 << (s & 7)); this.bytes[this.countAt(t)]--;
    return true;
  }
  /** a sector given back (true when it was taken) */
  release(t: number, s: number): boolean {
    const b = this.bitsAt(t);
    this.offset(t, s);
    if (b < 0 || this.isFree(t, s)) return false;
    this.bytes[b + (s >> 3)] |= 1 << (s & 7); this.bytes[this.countAt(t)]++;
    return true;
  }
  /** how many sectors of a track are free */
  freeOn(t: number): number { const b = this.countAt(t); return b < 0 ? 0 : this.bytes[b]; }
  /** "blocks free", as the drive counts them: the directory's track left out */
  get free(): number { let n = 0; for (let t = this.lo; t <= this.hi; t++) if (t !== this.dirTrack) n += this.freeOn(t); return n; }
  /** the blocks an empty one has for files: a disk's, a sub-directory's (its tracks but its first) */
  get room(): number { return this.part ? (this.part.tracks - 1) * 40 : DISK_KINDS[this.kind].blocks; }

  /* ---- the disk's name ---- */
  private get nameAt(): number { return this.header + (this.kind === 'd81' ? 0x04 : 0x90); }
  private get idAt(): number { return this.header + (this.kind === 'd81' ? 0x16 : 0xa2); }
  get name(): string { return petsciiName(this.bytes.subarray(this.nameAt, this.nameAt + 16)); }
  set name(v: string) { this.bytes.set(diskName(v), this.nameAt); }
  get id(): string { return petsciiName(this.bytes.subarray(this.idAt, this.idAt + 2)); }
  set id(v: string) {
    this.bytes.set(diskName(v, 2), this.idAt);
    if (this.kind === 'd81') for (const s of [1, 2]) this.bytes.set(diskName(v, 2), this.offset(this.dirTrack, s) + 4);
  }
  get dosType(): string { const a = this.header + (this.kind === 'd81' ? 0x19 : 0xa5); return petsciiName(this.bytes.subarray(a, a + 2)); }

  /** the disk formatted: every sector empty, a new BAM, an empty directory (a sub-directory: its own tracks) */
  formatDisk(name: string, id: string): void {
    const b = this.bytes, total = this.sectors * 256;
    if (this.part) b.fill(0, this.offset(this.lo, 0), this.offset(this.hi, 39) + 256); else b.fill(0, 0, total);
    if (this.kind !== 'd81') {
      const h = this.header;
      b[h] = 18; b[h + 1] = 1; b[h + 2] = 0x41;
      for (let t = 1; t <= 35; t++) { const n = this.sectorsOn(t), e = h + 4 * t; b[e] = n; b[e + 1] = 0xff; b[e + 2] = 0xff; b[e + 3] = (1 << (n - 16)) - 1; }
      b.fill(0xa0, h + 0x90, h + 0xab);
      b[h + 0xa5] = 0x32; b[h + 0xa6] = 0x41;
      if (this.kind === 'd71') {
        b[h + 3] = 0x80;
        // (the other side: its counts here, its bits in 53/0; track 53 itself is taken whole)
        for (let t = 36; t <= 70; t++) { if (t === 53) continue; const n = this.sectorsOn(t), e = this.bitsAt(t); b[this.countAt(t)] = n; b[e] = 0xff; b[e + 1] = 0xff; b[e + 2] = (1 << (n - 16)) - 1; }
      }
      this.allocate(18, 0); this.allocate(18, 1);
      b[this.offset(18, 1) + 1] = 0xff;
    } else {
      const h = this.header, dt = this.dirTrack;
      b[h] = dt; b[h + 1] = 3; b[h + 2] = 0x44;
      b.fill(0xa0, h + 0x04, h + 0x1d);
      b[h + 0x19] = 0x33; b[h + 0x1a] = 0x44;
      for (const s of [1, 2]) {
        const o = this.offset(dt, s);
        b[o] = s === 1 ? dt : 0; b[o + 1] = s === 1 ? 2 : 0xff; b[o + 2] = 0x44; b[o + 3] = 0xbb; b[o + 6] = 0xc0;
        // (a sub-directory's BAM has all 80 tracks too: those that are not its own have no sector free)
        for (let t = 0; t < 40; t++) { const tr = (s - 1) * 40 + t + 1; if (tr >= this.lo && tr <= this.hi) { b[o + 0x10 + 6 * t] = 40; b.fill(0xff, o + 0x11 + 6 * t, o + 0x16 + 6 * t); } }
      }
      for (const s of [0, 1, 2, 3]) this.allocate(dt, s);
      b[this.offset(dt, 3) + 1] = 0xff;
    }
    this.name = name; this.id = id;
  }

  /* ---- the directory ---- */
  /** the directory's sectors, in their order */
  private dirSectors(): [number, number][] {
    const out: [number, number][] = [], seen = new Set<number>();
    let t = this.dirTrack, s = this.kind === 'd81' ? 3 : 1;
    while (t !== 0 && this.has(t, s) && !seen.has(this.offset(t, s))) {
      seen.add(this.offset(t, s)); out.push([t, s]);
      const o = this.offset(t, s);
      [t, s] = [this.bytes[o], this.bytes[o + 1]];
    }
    return out;
  }
  private entryAt(at: number): DiskEntry | null {
    const b = this.bytes, kind = b[at + 2], type = TYPES[kind & 7];
    if (!kind || !type || (type === 'CBM' && this.kind !== 'd81')) return null;
    const raw = b.slice(at + 5, at + 21);
    return { name: petsciiName(raw), raw, type, closed: !!(kind & 0x80), locked: !!(kind & 0x40), blocks: b[at + 30] | (b[at + 31] << 8), track: b[at + 3], sector: b[at + 4], at, ...(type === 'REL' ? { record: b[at + 23] } : {}) };
  }
  /** the files, as a directory listing has them */
  get files(): DiskEntry[] {
    const out: DiskEntry[] = [];
    for (const [t, s] of this.dirSectors()) for (let e = 0; e < 8; e++) { const f = this.entryAt(this.offset(t, s) + e * 32); if (f) out.push(f); }
    return out;
  }
  find(name: string): DiskEntry | null { return this.files.find(f => same(f.name, name)) ?? null; }
  private need(name: string, what: string): DiskEntry {
    const f = this.find(name);
    if (!f) throw new ReferenceError(`${what}: no file "${name}" on the disk`);
    return f;
  }

  /** a file's sectors along its chain (a partition's: its blocks one after the other) */
  chain(f: Pick<DiskEntry, 'name' | 'track' | 'sector'> & Partial<Pick<DiskEntry, 'type' | 'blocks'>>): [number, number][] {
    const out: [number, number][] = [], seen = new Set<number>();
    let t = f.track, s = f.sector;
    if (f.type === 'CBM') {
      for (let n = 0; n < (f.blocks ?? 0) && this.has(t, s); n++) { out.push([t, s]); if (++s >= this.sectorsOn(t)) { s = 0; t++; } }
      return out;
    }
    while (t !== 0) {
      if (!this.has(t, s)) throw new Error(`"${f.name}": its sector chain goes to track ${t} sector ${s}, which is not on the disk`);
      const o = this.offset(t, s);
      if (seen.has(o)) throw new Error(`"${f.name}": its sector chain loops back to track ${t} sector ${s}`);
      seen.add(o); out.push([t, s]);
      [t, s] = [this.bytes[o], this.bytes[o + 1]];
    }
    return out;
  }
  /** a REL file's side sectors, a 1581's super side sector first, as far as they are linked */
  sideSectors(f: DiskEntry): [number, number][] {
    if (f.type !== 'REL') return [];
    const out: [number, number][] = [], seen = new Set<number>();
    let t = this.bytes[f.at + 21], s = this.bytes[f.at + 22];
    while (t !== 0 && this.has(t, s) && !seen.has(this.offset(t, s))) {
      seen.add(this.offset(t, s)); out.push([t, s]);
      const o = this.offset(t, s);
      [t, s] = [this.bytes[o], this.bytes[o + 1]];
    }
    return out;
  }
  /** a GEOS file: `vlir`, its records each a chain of its own; null: a file like any other (its info block says) */
  geosOf(f: DiskEntry): 'sequential' | 'vlir' | null {
    const b = this.bytes, t = b[f.at + 21], s = b[f.at + 22];
    if (f.type === 'REL' || f.type === 'CBM' || !b[f.at + 24] || b[f.at + 23] > 1 || t === 0 || !this.has(t, s)) return null;
    const o = this.offset(t, s);
    return b[o] === 0 && b[o + 2] === 3 && b[o + 3] === 21 && b[o + 4] === 0xbf ? (b[f.at + 23] ? 'vlir' : 'sequential') : null;
  }
  /** the sectors a file has beside its chain: a REL file's side sectors, a GEOS file's info block and its records */
  private beside(f: DiskEntry): [number, number][] {
    if (f.type === 'REL') return this.sideSectors(f);
    const geos = this.geosOf(f);
    if (!geos) return [];
    const out: [number, number][] = [[this.bytes[f.at + 21], this.bytes[f.at + 22]]];
    if (geos === 'vlir' && this.has(f.track, f.sector)) {
      const index = this.sector(f.track, f.sector);
      for (let i = 2; i < 256 && (index[i] || index[i + 1]); i += 2) if (index[i]) out.push(...this.chainSoFar({ track: index[i], sector: index[i + 1] }));
    }
    return out;
  }
  /** a chain as far as it goes: to its end, or to where it leaves the disk or comes back on itself */
  private chainSoFar(f: Pick<DiskEntry, 'track' | 'sector'>): [number, number][] {
    const out: [number, number][] = [], seen = new Set<number>();
    let t = f.track, s = f.sector;
    while (t !== 0 && this.has(t, s) && !seen.has(this.offset(t, s))) { seen.add(this.offset(t, s)); out.push([t, s]); const o = this.offset(t, s); [t, s] = [this.bytes[o], this.bytes[o + 1]]; }
    return out;
  }
  /** a partition's bytes: its blocks one after the other, all 256 bytes of each */
  readPartition(f: DiskEntry): Uint8Array {
    const c = this.chain(f);
    if (f.type !== 'CBM' || c.length !== f.blocks) throw new Error(f.type === 'CBM' ? `"${f.name}": its ${f.blocks} blocks from track ${f.track} sector ${f.sector} go off the disk` : `"${f.name}" is no partition`);
    const out = new Uint8Array(c.length * 256);
    c.forEach(([t, s], i) => out.set(this.sector(t, s), i * 256));
    return out;
  }
  /** a file's bytes (a PRG's with its load address first) */
  read(name: string): Uint8Array { return this.readEntry(this.need(name, 'read')); }
  /** the same by its entry: two files of a disk may have one name */
  readEntry(f: DiskEntry): Uint8Array {
    if (f.type === 'CBM') throw new Error(`"${f.name}" is a partition, not a file: its sectors are read one by one`);
    const c = this.chain(f), parts: Uint8Array[] = [];
    c.forEach(([t, s], i) => { const sec = this.sector(t, s); parts.push(sec.subarray(2, i === c.length - 1 ? Math.max(2, sec[1] + 1) : 256)); });
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let p = 0;
    for (const x of parts) { out.set(x, p); p += x.length; }
    return out;
  }

  /** the next free sector for a file whose last one was `prev` (null: its first), taken; null when the disk is full */
  private nextSector(prev: [number, number] | null): [number, number] | null {
    const onTrack = (t: number, from: number): number => { const n = this.sectorsOn(t); for (let i = 0; i < n; i++) { const s = (from + i) % n; if (this.isFree(t, s)) return s; } return -1; };
    const take = (t: number, from: number): [number, number] | null => {
      const got = this.freeOn(t) > 0 ? onTrack(t, from) : -1;
      if (got < 0) return null;
      this.allocate(t, got);
      return [t, got];
    };
    if (!prev) {
      // a file's first sector: on the track nearest the directory's that has one free (below it before above it)
      for (let d = 1; d < this.bamTracks; d++) for (const t of [this.dirTrack - d, this.dirTrack + d]) {
        const got = t >= this.lo && t <= this.hi ? take(t, 0) : null;
        if (got) return got;
      }
      return null;
    }
    // the next one: a step on along the track (past its end: from its start again, one less on a 1541 and a 1571)
    const step = this.kind === 'd81' ? 1 : this.kind === 'd71' ? 6 : 10;
    const stepped = (t: number): number => {
      const n = this.sectorsOn(t);
      let s = prev[1] + step;
      if (s >= n) { s -= n; if (s > 0 && this.kind !== 'd81') s--; }
      return s;
    };
    // then the tracks on, away from the directory, at that sector; and when that side is full the other one's from
    // the directory out, a step from sector 0
    const down: number[] = [], up: number[] = [];
    for (let t = Math.min(prev[0], this.dirTrack) - 1; t >= this.lo; t--) down.push(t);
    for (let t = Math.max(prev[0], this.dirTrack) + 1; t <= this.hi; t++) up.push(t);
    const [on, other] = prev[0] < this.dirTrack ? [down, up] : [up, down];
    for (const t of [prev[0], ...on]) { const got = take(t, stepped(t)); if (got) return got; }
    for (const t of other) { const got = take(t, step); if (got) return got; }
    return null;
  }
  /** a free entry of the directory, a new directory sector taken for it when all are full; null when there is no room */
  private freeEntry(): number | null {
    const dir = this.dirSectors();
    for (const [t, s] of dir) for (let e = 0; e < 8; e++) { const at = this.offset(t, s) + e * 32; if (!this.bytes[at + 2]) return at; }
    const [lt, ls] = dir[dir.length - 1], n = this.sectorsOn(this.dirTrack), step = this.kind === 'd81' ? 1 : 3;
    if (lt !== this.dirTrack) return null;
    for (let i = 0; i < n; i++) {
      const s = (ls + step + i) % n;
      if (!this.isFree(this.dirTrack, s)) continue;
      this.allocate(this.dirTrack, s);
      const o = this.offset(this.dirTrack, s), last = this.offset(lt, ls);
      this.bytes.fill(0, o, o + 256); this.bytes[o + 1] = 0xff;
      this.bytes[last] = this.dirTrack; this.bytes[last + 1] = s;
      return o;
    }
    return null;
  }

  /** how many blocks bytes take as a file */
  static blocksFor(length: number): number { return Math.max(1, Math.ceil(length / 254)); }

  /** how many blocks a REL file of so many bytes takes: its records', its side sectors and a 1581's super side sector */
  static relBlocks(length: number, kind: DiskKind): number {
    const data = DiskEdit.blocksFor(length);
    return data + Math.ceil(data / SIDE_BLOCKS) + (kind === 'd81' ? 1 : 0);
  }

  /** a file added: its bytes (a PRG's with its load address first) in free sectors, and its entry in the directory.
   *  `raw`: the name's 16 bytes as another disk has them (padded with $a0), kept as they are: graphics, colours and
   *  all; `name` is then what the file is called in what is said. `record`: a REL file's record length, 1 to 254 (its
   *  bytes are its records one after the other). `again`: a name the directory has already is no reason not to */
  add(name: string, data: Uint8Array, type: DiskFileType = 'PRG', raw?: Uint8Array, o: { record?: number; again?: boolean } = {}): DiskEntry {
    const n = [...name].length;
    if (!raw && (n < 1 || n > 16)) throw new RangeError(`add: a file's name is 1 to 16 characters ("${name}" is ${n})`);
    if (raw && raw.length !== 16) throw new RangeError(`add: a name's bytes are 16, padded with $a0 (${raw.length} were given)`);
    if (type === 'CBM') throw new TypeError('add: a CBM file is not made here: it is a partition (makePartition, makeDir)');
    const record = type === 'REL' ? o.record ?? 0 : 0;
    if (type === 'REL' && (!Number.isInteger(record) || record < 1 || record > 254)) throw new TypeError('add: a REL file is not made here without its record length, 1 to 254 bytes');
    if (!o.again && (raw ? this.files.some(f => sameRaw(f.raw, raw)) : this.find(name))) throw new RangeError(`add: "${name}" is on the disk already (remove it first, or give this one another name)`);
    if (type === 'REL' && (!data.length || data.length % record)) {
      // (whole records, as the drive has them: one that was never written is $ff and zeros)
      const whole = new Uint8Array(Math.max(1, Math.ceil(data.length / record)) * record);
      if (!data.length) whole[0] = 0xff;
      whole.set(data); data = whole;
    }
    const blocks = DiskEdit.blocksFor(data.length), need = type === 'REL' ? DiskEdit.relBlocks(data.length, this.kind) : blocks;
    if (type === 'REL' && blocks > SIDE_BLOCKS * SIDE_GROUP * (this.kind === 'd81' ? SIDE_GROUPS : 1)) throw new RangeError(`add: "${name}" has ${blocks} blocks of records, and a REL file has ${SIDE_BLOCKS * SIDE_GROUP} at most on a ${DISK_KINDS[this.kind].drive}'s disk`);
    if (need > this.free) throw new RangeError(`add: "${name}" needs ${need} block${need === 1 ? '' : 's'} and the disk has ${this.free} free`);
    const keep = this.bytes.slice();
    const entry = this.freeEntry();
    if (entry == null) { this.bytes.set(keep); throw new RangeError(`add: the directory is full (${this.files.length} files)`); }
    const chain: [number, number][] = [], sides: [number, number][] = [];
    let last: [number, number] | null = null, top: [number, number] | null = null;
    const next = (): [number, number] => {
      const s = this.nextSector(last);
      if (!s) { this.bytes.set(keep); throw new RangeError(`add: "${name}" needs ${need} blocks and the disk is full`); }
      return last = s;
    };
    for (let i = 0; i < blocks; i++) {
      chain.push(next());
      // (a side sector where the 1581's own ROM takes it: after the first block, then two blocks into the next 120)
      if (type === 'REL' && (i === 0 || (i > SIDE_BLOCKS && i % SIDE_BLOCKS === 1) || (i === blocks - 1 && i % SIDE_BLOCKS === 0))) {
        sides.push(next());
        if (i === 0 && this.kind === 'd81') top = next();
      }
    }
    chain.forEach(([t, s], i) => {
      const sec = this.sector(t, s), part = data.subarray(i * 254, i * 254 + 254);
      sec.fill(0);
      if (i + 1 < chain.length) { sec[0] = chain[i + 1][0]; sec[1] = chain[i + 1][1]; } else { sec[0] = 0; sec[1] = part.length + 1; }
      sec.set(part, 2);
    });
    const b = this.bytes;
    // (the link of a directory sector, its first two bytes, is not part of an entry)
    b.fill(0, entry + 2, entry + 32);
    b[entry + 2] = 0x80 | TYPES.indexOf(type);
    b[entry + 3] = chain[0][0]; b[entry + 4] = chain[0][1];
    b.set(raw ?? diskName(name), entry + 5);
    if (type === 'REL') {
      sides.forEach(([t, s], k) => {
        const sec = this.sector(t, s), group = k - (k % SIDE_GROUP), mine = chain.slice(k * SIDE_BLOCKS, (k + 1) * SIDE_BLOCKS), on = sides[k + 1];
        sec.fill(0);
        sec[0] = on ? on[0] : 0; sec[1] = on ? on[1] : 15 + 2 * mine.length;
        sec[2] = k % SIDE_GROUP; sec[3] = record;
        sides.slice(group, group + SIDE_GROUP).forEach((p, i) => sec.set(p, 4 + 2 * i));
        mine.forEach((p, i) => sec.set(p, 16 + 2 * i));
      });
      if (top) {
        const sec = this.sector(...top);
        sec.fill(0);
        sec.set(sides[0]); sec[2] = 0xfe;
        for (let k = 0; k < sides.length; k += SIDE_GROUP) sec.set(sides[k], 3 + 2 * (k / SIDE_GROUP));
      }
      b.set(top ?? sides[0], entry + 21); b[entry + 23] = record;
    }
    b[entry + 30] = need & 0xff; b[entry + 31] = need >> 8;
    return this.entryAt(entry)!;
  }

  /* ---- the directory as it is written: its entries in their order (directory art, files put in another order) ---- */
  /** how many entries the directory has room for: eight a sector of its track (but the header's, and a 1581's BAM) */
  get dirRoom(): number { return (this.sectorsOn(this.dirTrack) - (this.kind === 'd81' ? 3 : 1)) * 8; }
  /** the directory's entries that are not empty, in their order, each as its 30 bytes: the type (with $80 closed and
   *  $40 locked), the first track and sector, the name's 16 bytes, what a REL or a GEOS file keeps, the blocks */
  get dirRows(): Uint8Array[] {
    const out: Uint8Array[] = [];
    for (const [t, s] of this.dirSectors()) for (let e = 0; e < 8; e++) { const at = this.offset(t, s) + e * 32; if (this.bytes[at + 2]) out.push(this.bytes.slice(at + 2, at + 32)); }
    return out;
  }
  /** an entry added as its 30 bytes are (dirRows): a line of directory art, with no file behind it */
  addRow(row: Uint8Array): DiskEntry {
    if (row.length !== 30 || !row[0]) throw new RangeError('add: a directory entry is 30 bytes, its type first');
    const at = this.freeEntry();
    if (at == null) throw new RangeError(`add: the directory is full (${this.files.length} files)`);
    this.bytes.set(row, at + 2);
    return this.entryAt(at)!;
  }
  /** The directory written with these entries in this order (each its 30 bytes, as dirRows gives them): an entry
   *  moved, one put in between with no file behind it (a line of directory art: a DEL of no blocks), a name's bytes
   *  changed. Sectors of the directory's track are taken as the entries need them; the files' own sectors are not
   *  touched, so an entry left out leaves its file's sectors taken until validate() frees them. */
  setDirRows(rows: readonly Uint8Array[]): void {
    if (rows.some(r => r.length !== 30)) throw new RangeError('a directory entry is 30 bytes: its type, track and sector, its name, and its blocks last');
    if (rows.length > this.dirRoom) throw new RangeError(`the directory has room for ${this.dirRoom} entries (${rows.length} were given)`);
    const keep = this.bytes.slice();
    const dir = this.dirSectors(), n = this.sectorsOn(this.dirTrack), step = this.kind === 'd81' ? 1 : 3;
    while (dir.length * 8 < rows.length) {
      const [lt, ls] = dir[dir.length - 1];
      let got = -1;
      for (let i = 0; i < n && got < 0 && lt === this.dirTrack; i++) { const s = (ls + step + i) % n; if (this.isFree(this.dirTrack, s)) got = s; }
      if (got < 0) { this.bytes.set(keep); throw new RangeError(`the directory's track has no free sector for more than ${dir.length * 8} entries`); }
      this.allocate(this.dirTrack, got);
      const o = this.offset(this.dirTrack, got), last = this.offset(lt, ls);
      this.bytes.fill(0, o, o + 256); this.bytes[o + 1] = 0xff;
      this.bytes[last] = this.dirTrack; this.bytes[last + 1] = got;
      dir.push([this.dirTrack, got]);
    }
    dir.forEach(([t, s], k) => {
      for (let e = 0; e < 8; e++) {
        const at = this.offset(t, s) + e * 32, row = rows[k * 8 + e];
        this.bytes.fill(0, at + 2, at + 32);
        if (row) this.bytes.set(row, at + 2);
      }
    });
  }

  /** a file taken off the disk: its sectors are free again, its entry empty (as the drive's S command) */
  remove(name: string): DiskEntry { return this.removeEntry(this.need(name, 'remove')); }
  /** the same by its entry. A file whose chain is broken gives back its sectors as far as the chain goes */
  removeEntry(f: DiskEntry): DiskEntry {
    const chain = f.type === 'CBM' ? this.chain(f) : [...this.chainSoFar(f), ...this.beside(f)];
    // (the directory's own sectors and the header's are no file's to give back: an entry of directory art may point there)
    const own = new Set(this.dirSectors().map(([t, s]) => this.offset(t, s)));
    own.add(this.header);
    if (this.kind === 'd81') for (const s of [1, 2]) own.add(this.offset(this.dirTrack, s));
    for (const [t, s] of chain) if (!own.has(this.offset(t, s))) this.release(t, s);
    this.bytes[f.at + 2] = 0;
    return f;
  }
  /* ---- a 1581's sub-directories ---- */
  /** The tracks of a partition the drive takes for a sub-directory, when it is one that has been formatted: 120
   *  blocks or more, from a sector 0 to a track's end, inside this directory's own tracks and not over its directory
   *  track, with a header on its first track that leads to its directory. null: a partition like any other, or a file. */
  dirOf(f: Pick<DiskEntry, 'type' | 'track' | 'sector' | 'blocks'>): { track: number; tracks: number } | null {
    const part = this.partOf(f);
    if (!part) return null;
    const h = this.sector(part.track, 0), bam = this.sector(part.track, 1);
    return h[0] === part.track && h[1] === 3 && h[2] === 0x44 && bam[0] === part.track && bam[1] === 2 ? part : null;
  }
  /** the tracks of a partition the drive would take for a sub-directory once it is formatted; null: any other */
  partOf(f: Pick<DiskEntry, 'type' | 'track' | 'sector' | 'blocks'>): { track: number; tracks: number } | null {
    if (this.kind !== 'd81' || f.type !== 'CBM' || f.sector !== 0 || f.blocks < 120 || f.blocks % 40) return null;
    const tracks = f.blocks / 40, last = f.track + tracks - 1;
    if (f.track < this.lo || last > this.hi || (this.dirTrack >= f.track && this.dirTrack <= last)) return null;
    return { track: f.track, tracks };
  }
  /** A partition formatted as an empty sub-directory (the drive's N command in it), with the entry's name and the
   *  disk's ID unless others are given: what it held is gone. */
  formatDir(f: DiskEntry, name?: Uint8Array, id = this.id): DiskEdit {
    const part = this.partOf(f);
    if (!part) throw new Error(`"${f.name}" cannot be a sub-directory: that is a partition of 120 blocks or more, from a sector 0 to a track's end`);
    const sub = new DiskEdit(this.bytes, part);
    sub.formatDisk('', id);
    sub.rawName = name ?? f.raw;
    return sub;
  }
  /** a sub-directory, as a disk of its own: the same image, seen from the partition's first track */
  dir(f: Pick<DiskEntry, 'name' | 'type' | 'track' | 'sector' | 'blocks'>): DiskEdit {
    const part = this.dirOf(f);
    if (!part) throw new Error(`"${f.name}" is not a sub-directory${f.type === 'CBM' ? ': the partition is not formatted as one (120 blocks or more of whole tracks, with a header and a directory on its first track)' : ''}`);
    return new DiskEdit(this.bytes, part);
  }
  /** The sub-directory whose first track this is, looked for in this directory and in those inside it; null: none.
   *  (A sub-directory is known by its first track: that stays, whatever is added or removed around it.) */
  dirAt(track: number): DiskEdit | null {
    for (const f of this.files) {
      const part = this.dirOf(f);
      if (!part) continue;
      if (part.track === track) return new DiskEdit(this.bytes, part);
      if (track > part.track && track < part.track + part.tracks) return new DiskEdit(this.bytes, part).dirAt(track);
    }
    return null;
  }
  /** the longest run of whole free tracks a sub-directory could be made on: [first track, how many]; [0, 0]: none */
  get freeTracks(): [number, number] {
    let best: [number, number] = [0, 0], run = 0;
    for (let t = this.lo; t <= this.hi + 1; t++) {
      if (t <= this.hi && t !== this.dirTrack && this.freeOn(t) === 40) { run++; continue; }
      if (run >= best[1] && run > 0) best = [t - run, run];
      run = 0;
    }
    return best;
  }
  /**
   * A new, empty sub-directory of so many tracks (3 or more; 40 blocks each, the first of them its own directory's):
   * a partition on whole free tracks, the last such run that is long enough (away from where the files are put, which
   * is next to the directory track), taken in this directory's BAM, entered as a CBM entry and formatted.
   * `raw`: the name's 16 bytes as they are.
   */
  makeDir(name: string, tracks: number, raw?: Uint8Array, again = false): DiskEntry {
    const n = [...name].length;
    if (this.kind !== 'd81') throw new TypeError('makeDir: only a 1581 disk (.d81) has sub-directories');
    if (!raw && (n < 1 || n > 16)) throw new RangeError(`makeDir: a sub-directory's name is 1 to 16 characters ("${name}" is ${n})`);
    if (raw && raw.length !== 16) throw new RangeError(`makeDir: a name's bytes are 16, padded with $a0 (${raw.length} were given)`);
    if (!Number.isInteger(tracks) || tracks < 3) throw new RangeError(`makeDir: a sub-directory is 3 tracks (120 blocks) or more (${tracks} were asked for)`);
    if (!again && (raw ? this.files.some(f => sameRaw(f.raw, raw)) : this.find(name))) throw new RangeError(`makeDir: "${name}" is on the disk already`);
    let first = 0;
    for (let t = this.hi - tracks + 1; t >= this.lo && !first; t--) {
      let ok = true;
      for (let k = 0; k < tracks && ok; k++) ok = t + k !== this.dirTrack && this.freeOn(t + k) === 40;
      if (ok) first = t;
    }
    if (!first) {
      const [, most] = this.freeTracks;
      throw new RangeError(`makeDir: no ${tracks} whole tracks next to each other are free (${most >= 3 ? `the longest free run is ${most} tracks: ${most * 40} blocks` : 'there is no run of 3 free tracks, the least a sub-directory takes'})`);
    }
    const keep = this.bytes.slice();
    const entry = this.partitionEntry([first, 0], tracks * 40, raw ?? diskName(name));
    if (!entry) { this.bytes.set(keep); throw new RangeError(`makeDir: the directory is full (${this.files.length} files)`); }
    // (its own name: the entry's, as the drive's N command in the partition would be given)
    this.formatDir(entry);
    return entry;
  }
  /** a partition's blocks taken and its entry written; null: the directory is full */
  private partitionEntry(from: [number, number], blocks: number, raw: Uint8Array): DiskEntry | null {
    const entry = this.freeEntry(), b = this.bytes;
    if (entry == null) return null;
    let [t, s] = from;
    for (let n = 0; n < blocks; n++) { this.allocate(t, s); if (++s >= 40) { s = 0; t++; } }
    b.fill(0, entry + 2, entry + 32);
    b[entry + 2] = 0x80 | TYPES.indexOf('CBM');
    b[entry + 3] = from[0]; b[entry + 4] = from[1];
    b.set(raw, entry + 5);
    b[entry + 30] = blocks & 0xff; b[entry + 31] = blocks >> 8;
    return this.entryAt(entry);
  }
  /** the free blocks next to each other from a sector on, over the tracks' ends; the directory's own track has none */
  private runFrom(t: number, s: number): number {
    let n = 0;
    while (t >= this.lo && t <= this.hi && t !== this.dirTrack && this.isFree(t, s)) { n++; if (++s >= 40) { s = 0; t++; } }
    return n;
  }
  /** the longest run of free blocks a partition could be made on */
  get freeRun(): number {
    let best = 0;
    for (let i = (this.lo - 1) * 40; i < this.hi * 40;) { const n = this.runFrom(Math.floor(i / 40) + 1, i % 40); best = Math.max(best, n); i += n + 1; }
    return best;
  }
  /**
   * A new partition of a 1581 disk: so many free blocks next to each other, kept from the files for a program's own use
   * (what is on them is left as it is). `from`: the track and sector it starts at; none: the last run it fits in, at a
   * track's start when it is of a sub-directory's size. `data`: what is written on it, 256 bytes a block.
   */
  makePartition(name: string, blocks: number, o: { from?: [number, number]; raw?: Uint8Array; data?: Uint8Array; again?: boolean } = {}): DiskEntry {
    const n = [...name].length, raw = o.raw;
    if (this.kind !== 'd81') throw new TypeError('makePartition: only a 1581 disk (.d81) has partitions');
    if (!raw && (n < 1 || n > 16)) throw new RangeError(`makePartition: a partition's name is 1 to 16 characters ("${name}" is ${n})`);
    if (raw && raw.length !== 16) throw new RangeError(`makePartition: a name's bytes are 16, padded with $a0 (${raw.length} were given)`);
    if (!Number.isInteger(blocks) || blocks < 1) throw new RangeError(`makePartition: a partition is 1 block or more (${blocks} were asked for)`);
    if (!o.again && (raw ? this.files.some(f => sameRaw(f.raw, raw)) : this.find(name))) throw new RangeError(`makePartition: "${name}" is on the disk already`);
    let from: [number, number] | null = null;
    if (o.from) {
      const [t, s] = o.from;
      if (!this.has(t, s) || t < this.lo || t > this.hi) throw new RangeError(`makePartition: there is no track ${t} sector ${s} to start at (tracks ${this.lo}-${this.hi}, sectors 0-39)`);
      if (t === this.dirTrack) throw new RangeError(`makePartition: track ${t} is the directory's own`);
      const run = this.runFrom(t, s);
      if (run < blocks) throw new RangeError(`makePartition: ${blocks} block${blocks === 1 ? '' : 's'} from track ${t} sector ${s} ${blocks === 1 ? 'is' : 'are'} not free (${run ? `${run} are` : 'the first of them is taken'})`);
      from = [t, s];
    } else {
      for (const step of blocks >= 120 && blocks % 40 === 0 ? [40, 1] : [1]) {
        for (let i = this.hi * 40 - blocks; i >= (this.lo - 1) * 40 && !from; i--) {
          if (i % step) continue;
          const t = Math.floor(i / 40) + 1, s = i % 40;
          if (this.isFree(t, s) && this.runFrom(t, s) >= blocks) from = [t, s];
        }
      }
      if (!from) throw new RangeError(`makePartition: no ${blocks} blocks next to each other are free (the longest free run is ${this.freeRun})`);
    }
    const keep = this.bytes.slice(), entry = this.partitionEntry(from, blocks, raw ?? diskName(name));
    if (!entry) { this.bytes.set(keep); throw new RangeError(`makePartition: the directory is full (${this.files.length} files)`); }
    if (o.data) this.chain(entry).forEach(([t, s], i) => { const sec = this.sector(t, s); sec.fill(0); sec.set(o.data!.subarray(i * 256, i * 256 + 256)); });
    return entry;
  }

  /** a file's name set to these 16 bytes (padded with $a0), whatever they are */
  renameRaw(f: DiskEntry, raw: Uint8Array): void {
    if (raw.length !== 16) throw new RangeError(`rename: a name's bytes are 16, padded with $a0 (${raw.length} were given)`);
    this.bytes.set(raw, f.at + 5);
  }
  /** the disk's name as its 16 bytes, and its ID with the DOS type as the five a directory listing shows */
  get rawName(): Uint8Array { return this.bytes.slice(this.nameAt, this.nameAt + 16); }
  set rawName(v: Uint8Array) { if (v.length !== 16) throw new RangeError('a disk\'s name is 16 bytes, padded with $a0'); this.bytes.set(v, this.nameAt); }
  get rawId(): Uint8Array { return this.bytes.slice(this.idAt, this.idAt + 5); }
  set rawId(v: Uint8Array) { if (v.length !== 5) throw new RangeError('a disk\'s ID is 5 bytes as a listing shows it: the ID, a shifted space, the DOS type'); this.bytes.set(v, this.idAt); }
  rename(name: string, to: string): void {
    const f = this.need(name, 'rename'), n = [...to].length;
    if (n < 1 || n > 16) throw new RangeError(`rename: a file's name is 1 to 16 characters ("${to}" is ${n})`);
    const other = this.find(to);
    if (other && other.at !== f.at) throw new RangeError(`rename: "${to}" is on the disk already`);
    this.bytes.set(diskName(to), f.at + 5);
  }
  /** a file locked (`<` in a listing: the drive does not scratch it) or not, and of a type */
  setFile(name: string, o: { locked?: boolean; type?: DiskFileType; closed?: boolean }): void {
    const f = this.need(name, 'file'), b = this.bytes;
    if (o.locked != null) b[f.at + 2] = o.locked ? b[f.at + 2] | 0x40 : b[f.at + 2] & ~0x40;
    if (o.closed != null) b[f.at + 2] = o.closed ? b[f.at + 2] | 0x80 : b[f.at + 2] & ~0x80;
    if (o.type) {
      if (o.type === 'CBM' || o.type === 'REL') throw new TypeError(`a file is not made a ${o.type} file here`);
      b[f.at + 2] = (b[f.at + 2] & 0xf8) | TYPES.indexOf(o.type);
    }
  }

  /**
   * The BAM worked out again from what is on the disk, as the drive's V command: every sector free but the header's,
   * the BAM's, the directory's and those of the closed files; a file that was never closed is taken out of the
   * directory. Gives what was wrong: sectors the BAM had as taken that no file has, sectors of a file it had as free,
   * files whose chain is broken (they are left as they are, their sectors taken as far as the chain goes).
   */
  validate(): string[] {
    const problems: string[] = [];
    const was = new Set<number>();
    for (let t = this.lo; t <= this.hi; t++) for (let s = 0; s < this.sectorsOn(t); s++) if (!this.isFree(t, s)) was.add(this.offset(t, s));
    for (let t = this.lo; t <= this.hi; t++) for (let s = 0; s < this.sectorsOn(t); s++) this.release(t, s);
    const now = new Set<number>();
    const take = (t: number, s: number) => { if (t >= this.lo && t <= this.hi) { this.allocate(t, s); now.add(this.offset(t, s)); } };
    take(this.dirTrack, 0);
    if (this.kind === 'd81') { take(this.dirTrack, 1); take(this.dirTrack, 2); }
    if (this.kind === 'd71') for (let s = 0; s < this.sectorsOn(53); s++) take(53, s);
    for (const [t, s] of this.dirSectors()) take(t, s);
    for (const f of this.files) {
      // (a line of directory art: an entry with no file behind it, and the blocks it shows are its own business)
      if (f.type === 'DEL' && f.track === 0) continue;
      if (!f.closed) { this.bytes[f.at + 2] = 0; problems.push(`"${f.name}" was never closed: taken out of the directory`); continue; }
      let c: [number, number][] = [];
      try { c = this.chain(f); } catch (e) {
        problems.push((e as Error).message);
        // (as far as it goes)
        c = this.chainSoFar(f);
      }
      // (a REL file's side sectors, a GEOS file's info block and records: the file's own too)
      const data = c.length, more = this.beside(f), geos = this.geosOf(f) != null;
      if (f.type === 'REL' && more.length !== DiskEdit.relBlocks(data * 254, this.kind) - data) problems.push(`"${f.name}" is a relative file whose side sectors do not say where all its ${data} blocks are`);
      c = [...c, ...more];
      for (const [t, s] of c) { if (now.has(this.offset(t, s)) && t >= this.lo && t <= this.hi) problems.push(`"${f.name}" has track ${t} sector ${s}, which another file has too`); take(t, s); }
      if (f.type !== 'CBM' && !geos && c.length !== f.blocks) { this.bytes[f.at + 30] = c.length & 0xff; this.bytes[f.at + 31] = c.length >> 8; problems.push(`"${f.name}" is ${c.length} block${c.length === 1 ? '' : 's'}, the directory said ${f.blocks}`); }
    }
    const lost = [...was].filter(o => !now.has(o)).length, found = [...now].filter(o => !was.has(o)).length;
    if (lost) problems.push(`${lost} sector${lost === 1 ? ' was' : 's were'} taken in the BAM and no file has ${lost === 1 ? 'it' : 'them'}: free again`);
    if (found) problems.push(`${found} sector${found === 1 ? '' : 's'} of the files ${found === 1 ? 'was' : 'were'} free in the BAM: taken`);
    return problems;
  }
}
