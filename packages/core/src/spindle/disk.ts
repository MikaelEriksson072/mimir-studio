/* A Spindle disk made (disk.c and compress_job of pack.c, Spindle 3.1 by lft, MIT licence: see tables.ts): the same image
 * as spin.exe writes, byte for byte, and what each of its sectors is for.
 *
 * Loads go on the disk from track 1 on, a batch of sectors at a time, with track 18 left to the directory and the
 * loader. A track that has loads on it is filled with copies of its own sectors, so the drive has less to wait for: they
 * are room the loads can still grow into, but none for files of DOS. What does not fit goes on tracks the disk does not
 * have, so that how much there is too much of is known; there is then no image. */
import type { Addr } from '../types';
import { crunch, crunchedSize, itemSize, SCRAMBLE, type PackItem, type Piece } from './pack';
import { DRIVE_CODE, DRIVE_CODE_ERRORS, ERRORS_NOTICE, STAGE1, STAGE1_RELOC } from './tables';

/** a sector's use: a load's own, a copy that fills the track, the loader, the directory and the boot program, or free */
/** `dos`: of a file for DOS put on the disk beside Spindle's (dos.ts) */
export type SpindleSectorUse = 'load' | 'copy' | 'loader' | 'directory' | 'free' | 'dos';
export interface SpindleSector { use: SpindleSectorUse; /** the load it is of (from 0); -1: none */ load: number }

export interface SpindleBlock { at: Addr; data: Uint8Array }

export interface SpindleDiskOptions {
  /** the disk's name (16 characters) and ID (2) */
  title: string; id: string;
  /** the directory's lines, 16 bytes of PETSCII each, and which of them starts the program */
  dir: Uint8Array[]; dirEntry: number;
  tracks: 35 | 40;
  /** no filling up to a new track before a load that starts near the end of one */
  squeeze: boolean;
  /** the pages of the loader and of its buffer, and the first of its five bytes in the zero page */
  resident: number; buffer: number; zp: number;
  /** where the program starts when the first load is in */
  entry: Addr;
  /** this side's knock code, and the next side's (0: there is none) */
  knock: number; next: number;
  /** how many reads in a hundred fail, to test with */
  errors: number;
}

/** what a side has when it says nothing else */
export const SPINDLE_KNOCK = 0x54464c;
/** the lines a directory has room for */
export const SPINDLE_DIR_LINES = 48;

export interface SpindleLoadSize {
  /** the bytes it loads, what they are crunched to, and the blocks it takes */
  bytes: number; crunched: number; blocks: number;
  /** each of its files' size when crunched */
  files: number[];
  /** its first sector, and the last track it has a sector on */
  track: number; sector: number; lastTrack: number;
}

export interface SpindleImage {
  /** the image; null when the loads do not fit */
  image: Uint8Array | null;
  /** each track's sectors (index 0: track 1) */
  map: SpindleSector[][];
  loads: SpindleLoadSize[];
  /** blocks free: for loads, and for files of DOS */
  free: number; dosFree: number;
  /** blocks there is no room for */
  over: number;
}

const sectorsOn = (t: number): number => (t <= 17 ? 21 : t <= 24 ? 19 : t <= 30 ? 18 : 17);
/** tracks to go on to when the disk is full: no more than 64 KB a load makes sense, so this is plenty */
const VIRTUAL = 400;
/** the drive's buffer for what follows a batch */
const CONT_MAX = 0x50;
/** where the loader is changed for memory under the I/O area (patch-offsets.h) */
const PATCH = { p1: 0x02, p2: 0x12, p3: 0x9c };

const petscii = (c: number): number => (c & 0x80 ? 0x3f : c >= 0x60 ? 0xc0 | (c & 0x1f) : c);
/** a line of text as Spindle has it: capitals are letters, small letters the graphics characters */
export const spindleText = (s: string, fill = 0xa0): Uint8Array => {
  const out = new Uint8Array(16).fill(fill);
  for (let i = 0; i < 16 && i < s.length; i++) { const c = s.charCodeAt(i); out[i] = c > 0xff ? 0x3f : petscii(c); }
  return out;
};

class Builder {
  readonly tracks: number;
  /** the image, with the tracks the disk does not have after its own */
  img: Uint8Array;
  readonly start: number[] = [];
  readonly free: Uint8Array[] = [];
  readonly map: SpindleSector[][] = [];
  track = 1; sector = 0; private step = 0;
  /** the record that says which sectors the batch has, and the one after it (bytes of the image; -1: none) */
  private chain = -1; private next: number;
  nextTrack = 18; nextSector = 17;
  readonly seek: ([number, number] | null)[] = Array(64).fill(null);

  constructor(readonly o: SpindleDiskOptions) {
    this.tracks = o.tracks;
    let pos = 0;
    for (let t = 1; t <= VIRTUAL; t++) {
      this.start.push(pos); pos += sectorsOn(t);
      this.free.push(new Uint8Array(sectorsOn(t)).fill(1));
      this.map.push(Array.from({ length: sectorsOn(t) }, () => ({ use: 'free', load: -1 })));
    }
    this.img = new Uint8Array(pos * 256);
    this.next = this.at(18, 17) + 253;
    this.header();
    this.loader();
  }

  at(t: number, s: number): number { return (this.start[t - 1] + s) * 256; }
  sec(t: number, s: number): Uint8Array { const a = this.at(t, s); return this.img.subarray(a, a + 256); }
  private take(t: number, s: number, use: SpindleSectorUse, load = -1) { this.free[t - 1][s] = 0; this.map[t - 1][s] = { use, load }; }

  private header() {
    const bam = this.sec(18, 0), { title, id } = this.o;
    bam.set([18, 1, 0x41]);
    bam.fill(0xa0, 144, 171);
    bam.set(spindleText(title), 144);
    const i2 = (id + '  ').slice(0, 2);
    bam[162] = i2.charCodeAt(0) & 0xff; bam[163] = i2.charCodeAt(1) & 0xff; bam[165] = 0x32; bam[166] = 0x41;
  }

  /** the drive's table to decode what it reads, with its other tables in the gaps */
  private gcr(): Uint8Array {
    const t = new Uint8Array(256).fill(0x99), put = (p: number, v: number) => { t[p & 0xff] = v; };
    [0x0a, 0x0b, 0x12, 0x13, 0x0e, 0x0f, 0x16, 0x17, 0x09, 0x19, 0x1a, 0x1b, 0x0d, 0x1d, 0x1e, 0x15].forEach((e, i) => {
      put(e << 3, i << 4); put((e >> 2) | (e << 6) | 8, i); put(e, i << 4); put((e << 3) + 1, i); put((e >> 1) + 0x79, (i ^ 1) << 4);
      put((e << 1) + 0x40, i); put((e << 1) + 0x80, i | 0x10); put((e >> 3) | (e << 5), i << 4); put(e + 0x20, i);
    });
    put(0x88, 0xe0);
    [0x6c, 0x4c, 0x2c, 0x0c].forEach((v, i) => put(0x44 + i, v));
    [21, 19, 18, 17].forEach((v, i) => put(0xc4 + i, v));
    [7, 7, 7, 6].forEach((v, i) => put(0xbd + i, DRIVE_CODE[0x300 + v]));
    put(0x1f, 0x7f); put(0x20, 0x76); put(0x27, 0x76); put(0x28, 0x7f);
    put(0, 3);
    return t;
  }

  private static turn(b: Uint8Array) { const c = b.slice(); for (let i = 0; i < 256; i++) b[-i & 0xff] = c[i]; }

  private loader() {
    const { o } = this;
    const boot = STAGE1.slice();
    for (const i of STAGE1_RELOC) {
      const v = STAGE1[i];
      boot[i] = v === 0x02 ? o.resident : v === 0x03 ? o.resident + 1 : v === 0x07 ? o.buffer : v === 0x08 ? (o.entry - 1) >> 8 : v === 0x01 ? o.entry - 1 : v - 0xf4 + o.zp;
    }
    let prg = boot;
    if (o.errors) {
      prg = new Uint8Array(boot.length + ERRORS_NOTICE.length);
      prg.set(boot); prg.set(ERRORS_NOTICE, boot.length);
      [...String(0x801 + boot.length - 2)].forEach((c, i) => { prg[7 + i] = c.charCodeAt(0); });
      prg[11] = 0;
    }
    this.take(18, 0, 'directory');
    for (const s of [2, 3, 5, 6, 11, 12, 17]) this.take(18, s, 'loader');
    const chain = [8, 18, 9, 15].slice(0, Math.max(3, Math.ceil(prg.length / 254)));
    chain.forEach((s, i) => {
      this.take(18, s, 'loader');
      const part = prg.subarray(i * 254, (i + 1) * 254), b = this.sec(18, s), last = i === chain.length - 1;
      b[0] = last ? 0 : 18; b[1] = last ? part.length + 1 : chain[i + 1];
      b.set(part, 2);
    });
    // the directory: a sector for each eight lines
    let last = 0;
    o.dir.slice(0, SPINDLE_DIR_LINES).forEach((l, i) => { if (l[0] !== 0xa0) last = i; });
    const starts = Math.min(o.dirEntry, last);
    for (let i = 0; i < SPINDLE_DIR_LINES / 8; i++) {
      const s = 1 + 3 * i, b = this.sec(18, s);
      this.take(18, s, 'directory');
      for (let j = 0; j < 8 && i * 8 + j <= last; j++) {
        const e = i * 8 + j, d = b.subarray(j * 32 + 2);
        d[0] = 0x80;
        if (e === starts) { d[0] = 0x82; d[1] = 18; d[2] = 8; d[28] = Math.ceil(prg.length / 254); }
        d.set(o.dir[e] ?? new Uint8Array(16).fill(0xa0), 3);
      }
      if (last >= (i + 1) * 8) { b[0] = 18; b[1] = 1 + 3 * (i + 1); } else { b[0] = 0; b[1] = 0xff; break; }
    }
    this.sec(18, 3).set(this.gcr());
    const code = o.errors ? DRIVE_CODE_ERRORS : DRIVE_CODE;
    [12, 2, 11, 17, 5, 6].forEach((s, i) => this.sec(18, s).set(code.subarray(i * 256, i * 256 + 256)));
    const flip = this.sec(18, 5), comm = this.sec(18, 17);
    flip[0xfb] = SCRAMBLE[o.buffer];
    flip[0xff] = o.next >> 16; flip[0xfe] = o.next >> 8; flip[0xfd] = o.next;
    Builder.turn(comm); Builder.turn(flip);
    comm[0xf8] = Math.trunc((o.errors * 256) / 100);
    comm[0xf9] = o.knock >> 16; comm[0xfa] = o.knock >> 8; comm[0xfb] = o.knock;
  }

  /** The next free sector for a load. @returns whether it is on a new track */
  private takeNext(load: number, force: boolean): boolean {
    let fresh = false, count = sectorsOn(this.track);
    for (;;) {
      if (!count-- || force) {
        fresh = true; force = false;
        this.track++;
        if (this.track === 18) this.track++;
        if (this.track > VIRTUAL) throw new Error('the loads are many times what a disk holds');
        this.sector %= sectorsOn(this.track);
        count = sectorsOn(this.track);
      }
      if (this.free[this.track - 1][this.sector]) break;
      this.sector = (this.sector + 1) % sectorsOn(this.track);
    }
    this.take(this.track, this.sector, 'load', load);
    return fresh;
  }

  /** A sector for a load. @returns its place in the image, the last of its bytes to use, and whether a batch starts there */
  alloc(load: number, newJob: boolean, boundary: boolean, newTrack: boolean): { at: number; size: number; batch: boolean } {
    const n = sectorsOn(this.track), k = this.step++;
    this.sector = (this.sector + (k === 0 || k === 2 ? n >> 1 : k === 1 ? (n + 3) >> 2 : 4)) % n;
    const fresh = this.takeNext(load, newTrack), at = this.at(this.track, this.sector);
    const batch = fresh || newJob || boundary;
    if (batch) {
      if (this.next < 0) throw new Error('a load with nothing in it');
      this.chain = this.next; this.next = -1; this.step = 0;
    }
    if (fresh) this.img[this.chain] |= 0x40;
    if (newJob) this.img[this.chain] |= 0x80;
    let size = 255;
    if (this.next < 0) {
      this.nextTrack = this.track; this.nextSector = this.sector;
      this.next = at + 253;
      this.img.fill(0, this.next, this.next + 3);
      this.img[at] |= 0x40;
      size = 252;
    }
    const s = this.sector;
    if (s < 5) this.img[this.chain] |= 0x10 >> s;
    else if (s < 13) this.img[this.chain + 1] |= 0x80 >> (s - 5);
    else this.img[this.chain + 2] |= 0x80 >> (s - 13);
    return { at, size, batch };
  }

  leftOnTrack(): number { return this.free[this.track - 1].reduce((a, b) => a + b, 0); }

  close() {
    this.img.set([0xa0, 0x80, 0x00], this.next);
    this.sec(18, 17)[253] &= 0x7f;
    const table = this.sec(18, 6);
    for (let i = 0; i < 64; i++) {
      const [t, s] = this.seek[i] ?? [this.nextTrack, this.nextSector];
      table[0x80 + i] = t * 2; table[0xc0 + i] = s;
    }
    Builder.turn(table);
    for (let t = 1; t <= this.tracks; t++) {
      if (t === 18) continue;
      for (let s = 0; s < sectorsOn(t); s++) this.img[this.at(t, s)] |= s;
      this.pad(t);
    }
  }

  /** fills a track that has loads on it with copies of its sectors */
  private pad(t: number) {
    const size = sectorsOn(t), free = this.free[t - 1];
    let n = size - free.reduce((a, b) => a + b, 0);
    if (!n || n >= size) return;
    for (let more = true; more;) {
      more = false;
      // the step and the track's size have no factor in common
      if (size === 18) { n |= 1; if (n === 3 || n === 9) n += 2; } else if (size === 21) { if (n === 3 || n === 7) n++; }
      for (let s = 0; s < size; s++) {
        if (free[s]) { more = true; continue; }
        for (let i = 1; i < size; i++) {
          const to = (s + i * n) % size;
          if (free[to]) { this.sec(t, to).set(this.sec(t, s)); this.take(t, to, 'copy', this.map[t - 1][s].load); break; }
        }
      }
    }
  }

  finish(): Pick<SpindleImage, 'image' | 'free' | 'dosFree' | 'over' | 'map'> {
    let free = 0, copies = 0, over = 0;
    const bam = this.sec(18, 0);
    for (let t = 1; t <= this.tracks; t++) {
      const bits = [0, 0, 0, 0];
      this.free[t - 1].forEach((f, s) => {
        if (f) { bits[0]++; bits[1 + (s >> 3)] |= 1 << (s & 7); if (t !== 18) free++; } else if (this.map[t - 1][s].use === 'copy') copies++;
      });
      bam.set(bits, t <= 35 ? 4 * t : 0xc0 + 4 * (t - 36));
    }
    for (let t = this.tracks + 1; t <= VIRTUAL; t++) over += this.free[t - 1].reduce((n, f) => n + 1 - f, 0);
    return {
      image: over ? null : this.img.slice(0, this.start[this.tracks] * 256),
      map: this.map.slice(0, this.tracks), free: free + copies, dosFree: free, over,
    };
  }
}

/* ---- a load's items put in sectors ---- */

/** the end of a sector (or of the drive's buffer) that is filled from its last byte down: `at` + `left` is the next byte */
interface Tail { at: number; left: number }

const FAR = 0xff;

/** Puts as many of a piece's items as fit in `room` bytes in `out`, from the last one left. The head of a new chain of
 *  copies goes to the index sector. @returns the unit's length without the byte that says it (0: nothing fits) */
function unit(b: Builder, out: Uint8Array, room: number, index: Tail, p: Piece): { size: number; tail: number } {
  let size = 4, i = p.left - 1;
  for (; i >= 0; i--) {
    const k = itemSize(p.items[i]);
    if (size + k > room) break;
    size += k;
    if (p.items[i].far) { i--; break; }
  }
  i++;
  let left = room - size;
  if (i === p.left || left < 0) return { size: 0, tail: -1 };
  let extra = 0;
  if (left >= 2 && i > 0 && p.items[i - 1].literal) {
    // the end of the literal before it fills the unit up
    extra = Math.min(p.items[i - 1].length - 1, left - 1);
    p.items[i - 1].length -= extra;
    size += 1 + extra;
  }
  const from = p.items[i].at - extra, dest = p.at + from;
  let u = 0;
  out[u++] = dest >> 8; out[u++] = dest & 0xff; u++;
  const literal = (at: number, n: number) => { out[u++] = 0xc0 | (n - 1); for (let k = 0; k < n; k++) out[u++] = p.data[at + k]; };
  if (extra) literal(from, extra);
  let head = -1, tail = -1;
  for (let j = i; j < p.left; j++) {
    const it = p.items[j];
    if (it.literal) { literal(it.at, it.length); continue; }
    head = p.at + it.at;
    if (tail < 0) tail = head;
    if (it.length === 2) out[u++] = it.offset;
    else { out[u++] = 0x80 | ((it.length - 3) << 2) | ((it.offset - 1) >> 8); out[u++] = (it.offset - 1) & 0xff; }
  }
  if (head >= 0) {
    if (p.contAt >= 0 && p.contAddr - head <= FAR) b.img[p.contAt] = SCRAMBLE[head & 0xff];
    else push(b, index, [SCRAMBLE[head >> 8], SCRAMBLE[head & 0xff], 2]);
  }
  out[2] = tail >= 0 ? tail & 0xff : 0;
  p.left = i;
  return { size: u, tail };
}

/** bytes put before what a sector's end already has */
function push(b: Builder, t: Tail, bytes: readonly number[]) {
  if (t.left < bytes.length) throw new Error('Spindle: no room in the index sector');
  t.left -= bytes.length;
  b.img.set(bytes, t.at + t.left);
}

/** what a piece's items would take in the index sector: more than `max` when they do not fit */
function sizeLeft(p: Piece, max: number): { size: number; index: number } {
  if (!p.left) return { size: 0, index: 0 };
  let size = 4, head = -1;
  for (let j = 0; j < p.left && size <= max; j++) {
    const it = p.items[j];
    size += itemSize(it);
    if (!it.literal) head = p.at + it.at;
    if (it.far) size = max + 1;
  }
  if (head >= 0 && (p.contAt < 0 || p.contAddr - head > FAR)) return { size: size + 3, index: 3 };
  return { size, index: 0 };
}

/** a byte of the loader changed when this is decrunched, or (`late`) after all the rest */
function poke(b: Builder, t: Tail, offset: number, value: number, late: boolean) {
  const at = [SCRAMBLE[b.o.resident], SCRAMBLE[offset]];
  push(b, t, late ? [...at, SCRAMBLE[value], SCRAMBLE[0x01], 4] : [...at, SCRAMBLE[0x00], SCRAMBLE[0xc0], SCRAMBLE[value], 5]);
}
const shadowOn = (b: Builder, t: Tail) => { poke(b, t, PATCH.p3, 0xc6, false); poke(b, t, PATCH.p1, 0xe6, true); poke(b, t, PATCH.p2, 0xc6, true); };
const shadowOff = (b: Builder, t: Tail) => { poke(b, t, PATCH.p3, 0x80, true); poke(b, t, PATCH.p1, 0x80, true); poke(b, t, PATCH.p2, 0x80, true); };

/** crunched pieces of bytes met before, so that a disk made again after a small change takes no time */
export type CrunchCache = Map<string, PackItem[]>;
function keyOf(d: Uint8Array): string {
  let a = 0x811c9dc5, c = 0x1b873593;
  for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193); c = Math.imul(c + d[i], 0x5bd1e995) ^ (c >>> 13); }
  return `${d.length}:${a >>> 0}:${c >>> 0}`;
}

function addLoad(b: Builder, blocks: readonly SpindleBlock[], load: number, cache: CrunchCache | null): SpindleLoadSize {
  // each block in up to three pieces; those under the I/O area ($d000-$dfff) after all the others
  const plain: Piece[] = [], under: Piece[] = [], files: number[] = [];
  for (const { at, data } of blocks) {
    let done = 0, sum = 0;
    while (done < data.length) {
      const a = at + done, stop = a < 0xd000 ? 0xd000 : a < 0xe000 ? 0xe000 : 0x10000;
      const part = data.subarray(done, Math.min(data.length, done + stop - a));
      const key = cache ? keyOf(part) : '';
      let items = cache?.get(key);
      if (!items) { items = crunch(part); cache?.set(key, items); }
      sum += crunchedSize(items);
      ((a & 0xf000) === 0xd000 ? under : plain).push({ at: a, data: part, items: items.map(i => ({ ...i })), left: items.length, contAt: -1, contAddr: 0 });
      done += part.length;
    }
    files.push(sum);
  }
  const pieces = [...plain, ...under], crunched = files.reduce((n, f) => n + f, 0);
  const total = Math.ceil(crunched / 252);
  const first = b.alloc(load, true, false, !b.o.squeeze && total > 6 && b.leftOnTrack() < 4);
  const size: SpindleLoadSize = { bytes: blocks.reduce((n, x) => n + x.data.length, 0), crunched, blocks: 1, files, track: b.track, sector: b.sector, lastTrack: b.track };
  let index: Tail = { at: first.at + 1, left: first.size }, on = false, p = 0;
  const buf = new Uint8Array(256);
  const cont = () => 255 - index.left;
  for (;;) {
    // all that is left in the index sector, if it fits
    let need = under.length ? (on ? 15 : 31) : 0, idx = cont() + need;
    for (let i = p; i < pieces.length && need <= index.left; i++) { const r = sizeLeft(pieces[i], index.left - need); need += r.size; idx += r.index; }
    if (need <= index.left && idx <= CONT_MAX) {
      const units: number[] = [];
      for (let i = p; i < pieces.length; i++) {
        if (!pieces[i].left) continue;
        const u = unit(b, buf, 256 - units.length, index, pieces[i]);
        if (!u.size) throw new Error('Spindle: a unit that should fit does not');
        for (let k = 0; k < u.size; k++) units.push(SCRAMBLE[buf[k]]);
        units.push(u.size);
      }
      if (under.length) { shadowOff(b, index); if (!on) shadowOn(b, index); }
      push(b, index, units);
      break;
    }
    const s = b.alloc(load, false, cont() >= CONT_MAX || (p >= plain.length && !on), false);
    size.blocks++; size.lastTrack = b.track;
    // `out.at` + `out.left` is the last byte to write, as the sector's first byte is its number
    let out: Tail = { at: s.at, left: s.size };
    if (s.batch) {
      for (let i = p; i < pieces.length; i++) pieces[i].contAt = -1;
      if (under.length && !on) { shadowOn(b, index); on = true; }
      const old = index;
      index = { at: s.at + 1, left: s.size };
      out = { at: old.at - 1, left: old.left };
    }
    while (out.left >= 5 && cont() <= CONT_MAX) {
      while (p < pieces.length && !pieces[p].left) p++;
      if (!(p < plain.length || (p < pieces.length && on))) break;
      const u = unit(b, buf, out.left === 255 ? 256 : out.left, index, pieces[p]);
      if (!u.size) break;
      if (u.size === 255) b.img[out.at] |= 0x80; else b.img[out.at + out.left--] = u.size;
      for (let k = u.size - 1; k >= 0; k--) b.img[out.at + out.left--] = SCRAMBLE[buf[k]];
      // the unit after it (lower in memory) writes where its chain of copies goes on, in this one's third byte
      pieces[p].contAt = u.tail >= 0 ? out.at + out.left + 3 : -1;
      pieces[p].contAddr = u.tail;
    }
  }
  return size;
}

/** Makes a disk of loads: each is what one call of the loader puts in memory, in order. `labels[i]`: the numbers (0-63) a
 *  seek goes to load i with. */
export function spindleDisk(o: SpindleDiskOptions, loads: readonly (readonly SpindleBlock[])[], labels: readonly (readonly number[])[] = [], cache: CrunchCache | null = null): SpindleImage {
  const b = new Builder(o);
  const sizes = loads.map((l, i) => {
    for (const n of labels[i] ?? []) b.seek[n] = [b.nextTrack, b.nextSector];
    return addLoad(b, l, i, cache);
  });
  b.close();
  return { ...b.finish(), loads: sizes };
}
