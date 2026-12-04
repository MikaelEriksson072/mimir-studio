/* What the whole C64's disk drive and datasette do over time (AsmC64.media): the timeline of loads under its screen
 * in the debugger (spec 10.7). The run is cut into slices of a PAL frame; each slice keeps, for drive 8, whether its
 * motor ran and its LED was lit, the half tracks its head was on, the bytes its CPU read off the head and wrote, and
 * how often it changed its lines on the serial bus (sending the C64 what it read, or answering it); for the
 * datasette, whether its motor ran, the pulses that reached the C64 and where the tape stood. Beside the slices: each
 * sector whose data block the drive's CPU read (the track and sector of the header before it, and whose it is on the
 * disk: a file of its directory, the directory, a chain no file lists), each stretch of the tape the C64 heard (the
 * file of the tape it is in), the KERNAL's LOAD, SAVE, VERIFY and OPEN calls (the file's name, the device, where it
 * loaded to), and the disks and tapes put in and taken out. Times are the C64's cycles since the run started. */
import { decodeGcr, syncEnds, type C64, type Datasette, type Disk } from '@mimir/sindri';
import { petsciiName, sectorOwners, type SectorOwner } from './d64';
import { readTape, tapeFileName } from './tap';

/** the C64's cycles in a slice of the log: a PAL frame (312 lines of 63 cycles) */
export const MEDIA_SLICE = 312 * 63;
/** the 1541's cycles in one of the C64's (1 MHz against PAL's 985248 Hz) */
const DRIVE_RATIO = 1_000_000 / 985_248;
/** bytes of a data block the drive's CPU reads in one pass for the sector to be read (the DOS and a loader read all
 *  325 of its GCR bytes; a header looked at to find the sector wanted is no read of it) */
const SECTOR_READS = 32;
/** a pass over a data block is over when the drive's CPU has read nothing of it for this many of its cycles */
const PASS_GAP = 20_000;
/** a data block's GCR bytes on the track, in bits: 260 bytes as 325 */
const BLOCK_BITS = 325 * 8;
/** at most this many sectors and stretches of tape kept: the first are */
const MAX_RECORDS = 200_000;

type Drive = NonNullable<C64['drive']>;

/** a sector whose data block the drive's CPU read */
export interface MediaSector {
  /** the C64's cycles since the run started of the first byte read of it and of the last */
  at: number; to: number;
  /** the track and the sector its header says */
  track: number; sector: number;
  /** the bytes of its data block read */
  reads: number;
  /** whose it is on the disk the drive had (null: no file's, or a disk whose directory cannot be read) */
  owner: SectorOwner | null;
  /** the disk's name, as the debugger gave it (MediaLog.name) */
  disk: string | null;
}

/** a call of the KERNAL's: LOAD and VERIFY ($FFD5), SAVE ($FFD8), OPEN ($FFC0, to its CLOSE, $FFC3) */
export interface MediaCall {
  kind: 'load' | 'verify' | 'save' | 'open';
  /** the C64's cycles since the run started: the call, and its return (an OPEN's file closed); null: not yet */
  at: number; to: number | null;
  /** the file's name (PETSCII as text), the device ($BA) and the secondary address ($B9); an OPEN's file number */
  name: string; device: number; secondary: number; file?: number;
  /** where it loaded to, or saved from, and the end (exclusive); null: not known (yet) */
  start: number | null; end: number | null;
  /** the error the KERNAL returned (A, with the carry set); null: none, or not returned */
  error: number | null;
  /** it never returned: the stack was taken back past the call (a loader of the program's own took over) */
  gone?: boolean;
}

/** a disk or a tape put in, or taken out (`name` null when the debugger did not name it) */
export interface MediaChange { kind: 'disk' | 'tape'; at: number; name: string | null; out: boolean }

/** a stretch of the tape the C64 heard: the pulses that reached it with the motor on, all in one file of the tape (or
 *  between files, `file` null; `unknown`: in data no format Mimir knows reads) */
export interface MediaTapeSpan {
  at: number; to: number;
  /** the pulses the tape was at, from and to */
  from: number; upto: number;
  file: string | null; unknown?: boolean;
  tape: string | null;
}

/** The log as the timeline draws it: the slices so far (each array `n` long) and what happened in them. */
export interface MediaTimeline {
  /** the C64's cycles in a slice, the slices, and the C64's cycles since the run started now */
  slice: number; n: number; now: number;
  /** a drive was on the bus, a tape in the datasette, at some time */
  drive: boolean; tape: boolean;
  /** drive 8: bit 0 its motor ran, bit 1 its LED was lit, bit 2 it was there, bit 3 a disk was in it */
  dState: Uint8Array;
  /** the lowest and highest half track its head was on (2 track 1, … 84 track 42; 0: no drive) */
  dLo: Uint8Array; dHi: Uint8Array;
  /** bytes its CPU read off the head, bytes it wrote, changes of its lines on the serial bus */
  dRead: Uint16Array; dWrite: Uint16Array; dBus: Uint16Array;
  /** the datasette: bit 0 its motor ran, bit 1 a tape was in it */
  tState: Uint8Array;
  /** the pulses that reached the C64, and the pulse the tape stood at and its pulses at the slice's end */
  tEdges: Uint16Array; tPos: Uint32Array; tLen: Uint32Array;
  sectors: readonly MediaSector[];
  calls: readonly MediaCall[];
  changes: readonly MediaChange[];
  tapeSpans: readonly MediaTapeSpan[];
}

/** where the data blocks of a track are: each one's first bit (after its SYNC), and the track and the sector of the
 *  header before it */
interface Blocks { starts: number[]; tracks: number[]; sectors: number[]; bits: number }
const blockMaps = new WeakMap<Uint8Array, Blocks>();

/** The data blocks on a track (its GCR bytes), each after a header. Worked out once per track. */
function blocksOf(t: Uint8Array): Blocks {
  let b = blockMaps.get(t);
  if (b) return b;
  const bits = t.length * 8, ends = syncEnds(t);
  const bit = (i: number) => (t[((i % bits) >> 3)] >> (7 - (i & 7))) & 1;
  const first = (at: number) => {
    const g: number[] = [];
    for (let k = 0; k < 10; k++) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bit(at + k * 8 + j); g.push(v); }
    return decodeGcr(g);
  };
  const heads = ends.map(first);
  b = { starts: [], tracks: [], sectors: [], bits };
  for (let k = 0; k < ends.length; k++) {
    const h = heads[(k + ends.length - 1) % ends.length];
    if (heads[k][0] !== 0x07 || ends.length < 2 || h[0] !== 0x08 || h[2] == null || h[3] == null) continue;
    b.starts.push(ends[k]); b.tracks.push(h[3]); b.sectors.push(h[2]);
  }
  blockMaps.set(t, b);
  return b;
}

/** the data block the head is in at bit `at` of the track (its index in Blocks), or -1: a header, a gap */
function blockAt(b: Blocks, at: number): number {
  const s = b.starts;
  if (!s.length) return -1;
  let lo = 0, hi = s.length - 1, k = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (s[mid] <= at) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  if (k >= 0 && at < s[k] + BLOCK_BITS) return k;
  // (the last block of the track going on past its end)
  const last = s.length - 1;
  return s[last] + BLOCK_BITS > b.bits && at < s[last] + BLOCK_BITS - b.bits ? last : -1;
}

/** the files and the stretches of unknown data on a tape image, in tape order (the pulses each is in) */
interface TapeMap { at: number[]; to: number[]; name: (string | null)[]; unknown: boolean[] }
const tapeMaps = new WeakMap<Uint8Array, TapeMap>();
function tapeMapOf(tap: Uint8Array): TapeMap {
  let tm = tapeMaps.get(tap);
  if (tm) return tm;
  const parts: { at: number; to: number; name: string | null; unknown: boolean }[] = [];
  try {
    const img = readTape(tap);
    for (const f of img.files) if (!f.backwards) parts.push({ at: f.at, to: f.to, name: tapeFileName(f), unknown: false });
    for (const u of img.unknown) parts.push({ at: u.at, to: u.to, name: null, unknown: true });
  } catch { /* a tape no file of can be read: the stretches have none */ }
  parts.sort((a, b) => a.at - b.at);
  tm = { at: parts.map(p => p.at), to: parts.map(p => p.to), name: parts.map(p => p.name), unknown: parts.map(p => p.unknown) };
  tapeMaps.set(tap, tm);
  return tm;
}

/** the part of the tape pulse `pos` is in (its index in the TapeMap), or -1: between them */
function tapePartAt(tm: TapeMap, pos: number): number {
  let lo = 0, hi = tm.at.length - 1, k = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (tm.at[mid] <= pos) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  return k >= 0 && pos < tm.to[k] ? k : -1;
}

export class MediaLog {
  /** the C64's cycle the run started at */
  readonly c0: number;
  private n = 0;
  private now = 0;
  private dState = new Uint8Array(256);
  private dLo = new Uint8Array(256);
  private dHi = new Uint8Array(256);
  private dRead = new Uint16Array(256);
  private dWrite = new Uint16Array(256);
  private dBus = new Uint16Array(256);
  private tState = new Uint8Array(256);
  private tEdges = new Uint16Array(256);
  private tPos = new Uint32Array(256);
  private tLen = new Uint32Array(256);
  private readonly sectors: MediaSector[] = [];
  private readonly calls: MediaCall[] = [];
  private readonly changes: MediaChange[] = [];
  private readonly spans: MediaTapeSpan[] = [];
  /** (each tape stretch's datasette and part of the tape, to go on with it) */
  private readonly spanKeys: { d: Datasette; part: number }[] = [];
  private hadDrive = false;
  private hadTape = false;
  /** the drive and the datasette watched, and their counts at the last look */
  private drive: Drive | null = null;
  private tape: Datasette | null = null;
  private reads = 0;
  private readsWas = 0;
  private wroteWas = 0;
  private busWas = 0;
  private edgesWas = 0;
  /** the C64's cycle and the drive's at the last look (the drive caught up with the C64): a drive cycle as a C64's */
  private pairC = 0;
  private pairD = 0;
  /** the data block the drive's CPU reads now: the track, the block, the bytes read and when, the sector once it is one */
  private pass: { t: Uint8Array; k: number; n: number; first: number; last: number; disk: Disk | null; rec: MediaSector | null } | null = null;
  /** the KERNAL calls not returned from yet, with the stack pointer they were made with; the files OPEN opened */
  private readonly open: { c: MediaCall; s: number }[] = [];
  private readonly opened = new Map<number, MediaCall>();
  /** the image each disk and tape in the drive and the datasette is from, and the names the debugger gave them */
  private readonly disks = new WeakMap<Disk, Uint8Array>();
  private readonly tapes = new WeakMap<Datasette, Uint8Array>();
  private readonly names = new WeakMap<Uint8Array, string>();

  constructor(c0: number) { this.c0 = c0; }

  /** The name a disk or tape image goes by in the log (the debugger's: its file's). */
  name(image: Uint8Array | null, name: string | null): void { if (image && name) this.names.set(image, name); }

  /** the disk in the drive (Sindri's GCR disk) is this image */
  diskIs(disk: Disk | null | undefined, image: Uint8Array | null): void { if (disk && image) this.disks.set(disk, image); }
  /** the tape in this datasette is this image */
  tapeIs(d: Datasette | null | undefined, tap: Uint8Array | null): void { if (d && tap) this.tapes.set(d, tap); }

  /** A disk or a tape put in (`image`), or taken out (null), at the C64's cycle `at`. */
  change(kind: 'disk' | 'tape', image: Uint8Array | null, at: number): void {
    this.changes.push({ kind, at: Math.max(0, at - this.c0), name: image ? this.names.get(image) ?? null : null, out: !image });
  }

  /** whether a KERNAL call is under way (after each instruction: returned) */
  get calling(): boolean { return this.open.length > 0; }

  /** Looked at on each raster line: the drive's state (caught up with the C64) and the datasette's into this slice. */
  sample(m: C64): void {
    const t = m.cycles - this.c0;
    if (t < 0) return;
    const i = Math.floor(t / MEDIA_SLICE);
    if (i >= this.n) this.grow(i + 1);
    this.now = t;
    const d = m.drive;
    if (d) {
      if (d !== this.drive) this.watch(d, m);
      m.syncDrive();
      this.pairC = m.cycles; this.pairD = d.cycles;
      this.dState[i] |= 4 | (d.motorOn ? 1 : 0) | (d.ledOn ? 2 : 0) | (d.disk ? 8 : 0);
      const h = d.halftrack;
      if (!this.dLo[i] || h < this.dLo[i]) this.dLo[i] = h;
      if (h > this.dHi[i]) this.dHi[i] = h;
      add(this.dRead, i, this.reads - this.readsWas); this.readsWas = this.reads;
      add(this.dWrite, i, d.bytesWritten - this.wroteWas); this.wroteWas = d.bytesWritten;
      add(this.dBus, i, d.busChanges - this.busWas); this.busWas = d.busChanges;
      this.hadDrive = true;
    }
    const tp = m.tape;
    if (tp) {
      if (tp !== this.tape) { this.tape = tp; this.edgesWas = tp.edges; }
      this.tState[i] |= 2 | (tp.motor ? 1 : 0);
      const e = tp.edges - this.edgesWas;
      this.edgesWas = tp.edges;
      if (e > 0) { add(this.tEdges, i, e); this.heard(tp, t); }
      this.tPos[i] = tp.pos; this.tLen[i] = tp.length;
      this.hadTape = true;
    }
  }

  /** a drive to watch (the first, or one put on the bus since): its counts from now, its head's reads told */
  private watch(d: Drive, m: C64): void {
    if (this.drive) this.drive.onHeadRead = null;
    this.drive = d;
    this.readsWas = this.reads; this.wroteWas = d.bytesWritten; this.busWas = d.busChanges;
    this.pairC = m.cycles; this.pairD = d.cycles;
    this.pass = null;
    d.onHeadRead = () => this.headRead(d);
  }

  /** the drive's CPU reads the byte under the head: a byte of a sector's data block, or of a header or a gap */
  private headRead(d: Drive): void {
    this.reads++;
    const t = d.underHead;
    if (!t) return;
    const b = blocksOf(t), k = blockAt(b, d.headBit);
    if (k < 0) return;
    const now = d.cycles, p = this.pass;
    if (p && p.t === t && p.k === k && now - p.last < PASS_GAP) {
      p.n++; p.last = now;
      if (p.rec) { p.rec.reads = p.n; p.rec.to = this.c64At(now); }
      else if (p.n >= SECTOR_READS && this.sectors.length < MAX_RECORDS) {
        const image = p.disk ? this.disks.get(p.disk) ?? null : null, track = b.tracks[k], sector = b.sectors[k];
        p.rec = {
          at: this.c64At(p.first), to: this.c64At(now), track, sector, reads: p.n,
          owner: image ? sectorOwners(image).get(track * 256 + sector) ?? null : null, disk: image ? this.names.get(image) ?? null : null,
        };
        this.sectors.push(p.rec);
      }
      return;
    }
    this.pass = { t, k, n: 1, first: now, last: now, disk: d.disk, rec: null };
  }

  /** a drive cycle as the C64's cycles since the run started */
  private c64At(driveCycles: number): number { return Math.max(0, Math.round(this.pairC + (driveCycles - this.pairD) / DRIVE_RATIO - this.c0)); }

  /** pulses reached the C64: the stretch of the tape it heard goes on, or a new one starts (another part of the tape) */
  private heard(tp: Datasette, t: number): void {
    const tap = this.tapes.get(tp) ?? null, tm = tap ? tapeMapOf(tap) : null;
    // (the pulse heard last)
    const pos = Math.max(0, tp.pos - 1), part = tm ? tapePartAt(tm, pos) : -1;
    const last = this.spans.length - 1, key = this.spanKeys[last];
    if (key && key.d === tp && key.part === part && t - this.spans[last].to < 2 * MEDIA_SLICE) {
      this.spans[last].to = t; this.spans[last].upto = tp.pos;
      return;
    }
    if (this.spans.length >= MAX_RECORDS) return;
    this.spans.push({ at: t, to: t, from: pos, upto: tp.pos, file: tm && part >= 0 ? tm.name[part] : null, ...(tm && part >= 0 && tm.unknown[part] ? { unknown: true } : {}), tape: tap ? this.names.get(tap) ?? null : null });
    this.spanKeys.push({ d: tp, part });
  }

  /**
   * The CPU is about to run the KERNAL's code at `pc`: LOAD ($FFD5: A 0 a load, else a verify; X/Y where a load with
   * secondary address 0 goes), SAVE ($FFD8: from the address in the zero page A points at to X/Y), OPEN ($FFC0) or
   * CLOSE ($FFC3, the file in A), with the name ($B7 long at $BB/$BC), the device ($BA) and the secondary address
   * ($B9) as SETNAM and SETLFS set them; or the LOAD's LOADING message ($F5D2), by which the address it loads to is
   * known ($AE/$AF from a drive, $C1/$C2 from the tape).
   */
  kernal(m: C64, pc: number): void {
    const cpu = m.cpu, at = m.cycles - this.c0;
    if (pc === 0xf5d2) {
      const o = this.open[this.open.length - 1]?.c;
      if (o && (o.kind === 'load' || o.kind === 'verify') && o.end == null) {
        if (o.device < 4) o.start = m.peek(0xc1) | (m.peek(0xc2) << 8);
        else if (o.secondary !== 0) o.start = m.peek(0xae) | (m.peek(0xaf) << 8);
      }
      return;
    }
    if (pc === 0xffc3) {
      const c = this.opened.get(cpu.a);
      if (c) { c.to = at; this.opened.delete(cpu.a); }
      return;
    }
    const len = m.peek(0xb7), p = m.peek(0xbb) | (m.peek(0xbc) << 8), raw = new Uint8Array(Math.min(len, 64));
    for (let i = 0; i < raw.length; i++) raw[i] = m.peek((p + i) & 0xffff);
    const name = petsciiName(raw), device = m.peek(0xba), secondary = m.peek(0xb9);
    if (pc === 0xffc0) {
      const file = m.peek(0xb8), c: MediaCall = { kind: 'open', at, to: null, name, device, secondary, file, start: null, end: null, error: null };
      if (this.calls.length < MAX_RECORDS) this.calls.push(c);
      this.opened.set(file, c);
      return;
    }
    const save = pc === 0xffd8, z = cpu.a;
    const c: MediaCall = {
      kind: save ? 'save' : cpu.a ? 'verify' : 'load', at, to: null, name, device, secondary,
      start: save ? m.peek(z) | (m.peek((z + 1) & 0xff) << 8) : secondary === 0 && device >= 4 ? cpu.x | (cpu.y << 8) : null,
      end: save ? cpu.x | (cpu.y << 8) : null, error: null,
    };
    if (this.calls.length < MAX_RECORDS) this.calls.push(c);
    this.open.push({ c, s: cpu.s });
  }

  /** After an instruction (opcode `op`) while a call is under way: the RTS back from it (the end it loaded to in X/Y,
   *  the carry set on an error, its number in A), or the stack taken back past it (it never returns) */
  returned(m: C64, op: number): void {
    const cpu = m.cpu, o = this.open[this.open.length - 1], at = m.cycles - this.c0;
    if (op === 0x60 && cpu.s === o.s + 2) {
      this.open.pop();
      o.c.to = at;
      if (cpu.c) o.c.error = cpu.a;
      else if (o.c.kind !== 'save') o.c.end = cpu.x | (cpu.y << 8);
    } else if (cpu.s > o.s + 2) {
      this.open.pop();
      o.c.to = at; o.c.gone = true;
    }
  }

  /** The log so far, for the timeline, up to the C64's cycle `at` (the machine's now; the arrays are the log's own:
   *  read them before the run goes on). */
  timeline(at = this.c0 + this.now): MediaTimeline {
    const now = Math.max(this.now, at - this.c0);
    if (Math.floor(now / MEDIA_SLICE) >= this.n) this.grow(Math.floor(now / MEDIA_SLICE) + 1);
    const n = this.n;
    return {
      slice: MEDIA_SLICE, n, now, drive: this.hadDrive, tape: this.hadTape,
      dState: this.dState.subarray(0, n), dLo: this.dLo.subarray(0, n), dHi: this.dHi.subarray(0, n),
      dRead: this.dRead.subarray(0, n), dWrite: this.dWrite.subarray(0, n), dBus: this.dBus.subarray(0, n),
      tState: this.tState.subarray(0, n), tEdges: this.tEdges.subarray(0, n), tPos: this.tPos.subarray(0, n), tLen: this.tLen.subarray(0, n),
      sectors: this.sectors, calls: this.calls, changes: this.changes, tapeSpans: this.spans,
    };
  }

  /** room for `n` slices (the arrays twice as long when they are full) */
  private grow(n: number): void {
    if (n > this.dState.length) {
      const size = Math.max(n, this.dState.length * 2);
      const more = <T extends Uint8Array | Uint16Array | Uint32Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(size); b.set(a); return b; };
      this.dState = more(this.dState); this.dLo = more(this.dLo); this.dHi = more(this.dHi);
      this.dRead = more(this.dRead); this.dWrite = more(this.dWrite); this.dBus = more(this.dBus);
      this.tState = more(this.tState); this.tEdges = more(this.tEdges); this.tPos = more(this.tPos); this.tLen = more(this.tLen);
    }
    this.n = n;
  }
}

/** a count into a slice, kept at the most a Uint16 holds */
function add(a: Uint16Array, i: number, v: number): void { if (v > 0) a[i] = Math.min(0xffff, a[i] + v); }

/** The time of a slice or a cycle count in seconds, as the timeline says it (PAL: 985248 cycles a second). */
export const mediaSeconds = (cycles: number): number => cycles / 985_248;
