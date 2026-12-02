/* Weak bits: a stretch of a track with no flux changes on it. The 1541's read amplifier turns its gain up over such a
 * stretch and reads noise: bits that differ on every pass, and not the same number of them, as every flux change it
 * thinks it sees restarts its bit clock. A copy protection reads the place twice and wants two answers; a copy has
 * ordinary bits there and gives the same one twice.
 *
 * No D64 holds such a stretch, and a G64 holds what the bit copier happened to read there: Thunder Blade's has the 58
 * bits as zeros, Out Run's has them as the noise of one pass, and Indiana Jones and the Last Crusade's has them cut
 * short to make the track fit. So Sindri puts the stretch back where it knows that a protection looks for it, and the
 * drive (drive.ts) reads it as noise.
 *
 * The one protection it knows is US Gold's (the boot sends B-E:2 0 5 5, the DOS runs sector 5/5, which runs the check
 * in sector 3/0, both EORed with $0f on the disk). The check of its disks from 1987 on runs a job on a sector (32/1 on
 * Out Run, Thunder Blade, Indiana Jones and the Last Crusade and Italy 1990): from the data block's start it reads 332
 * bytes and 7 more, EORs the 3rd to the 5th of those, and wants that to differ between two passes in one of four
 * tries. On the originals the data block's two last bytes and the first bits of the gap after it are the stretch, 58
 * bits; the gap's bytes after it are $55 or $AA by where the noise left the bit clock. */
import { d64ToDisk, sectorsOn, type Disk } from './gcr.ts';
import { g64ToD64, g64ToDisk, isG64, syncEnds, trackSectors } from './g64.ts';

/** the stretch on the originals: it starts 20 bits before the data block's end (its two last bytes, which the DOS does
 *  not check) and is 58 bits long; the gap's 0101 follows, then the next sector's SYNC */
const BEFORE = 20, LENGTH = 58, GAP = 44;

/** how a sector that the DOS runs after US Gold's B-E starts: it decodes the rest of itself */
const STUB = [0xa0, 0x0f, 0xb9, 0x00, 0x03, 0x45, 0x38, 0x45, 0x39, 0x99, 0x00, 0x03, 0xc8, 0xd0, 0xf3];

const find = (b: Uint8Array, p: (number | null)[]): number => {
  for (let a = 0; a + p.length <= b.length; a++) if (p.every((v, k) => v === null || b[a + k] === v)) return a;
  return -1;
};

/**
 * The sector after whose data block US Gold's protection wants weak bits, from the check's own code on the disk (a
 * D64, or a G64's sectors as one); null for a disk without the protection or with one of its older checks (a read
 * error, a byte on track 40), which an image holds.
 */
export function usGoldWeakSector(d64: Uint8Array): { track: number; sector: number } | null {
  const sectorAt = (track: number, sector: number): Uint8Array => {
    let n = sector;
    for (let t = 1; t < track; t++) n += sectorsOn(t);
    return d64.subarray(n * 256, n * 256 + 256);
  };
  if (d64.length < 174848) return null;
  if (find(sectorAt(5, 5).subarray(0, STUB.length), STUB) !== 0) return null;
  const check = sectorAt(3, 0).map(v => v ^ 0x0f);
  // the job: lda #track / ldx #sector / sta $08 / stx $09 / lda #$e0 / sta $01
  const job = find(check, [0xa9, null, 0xa2, null, 0x85, 0x08, 0x86, 0x09, 0xa9, 0xe0, 0x85, 0x01]);
  // what it compares: lda $0502 / eor $0503 / eor $0504 / sta $3b, twice
  if (job < 0 || find(check, [0xad, null, 0x05, 0x4d, null, 0x05, 0x4d, null, 0x05, 0x85, 0x3b]) < 0) return null;
  const track = check[job + 1], sector = check[job + 3];
  return track >= 1 && track <= 42 && sector < sectorsOn(track) ? { track, sector } : null;
}

/**
 * Put a stretch of weak bits after a sector's data block, as the originals have it: from 20 bits before the block's
 * end, 58 bits with no flux (zeros on the track, marked in disk.weak so that the head reads noise there), then a gap
 * of 0101 up to the next sector's SYNC. What the image had between the two (a D64's whole gap, a G64's reading of the
 * stretch) is replaced, so the track is a few bits longer or shorter. False when the sector has no data block here.
 */
export function weakAfter(disk: Disk, track: number, sector: number): boolean {
  const t = disk.halves ? disk.halves[track * 2] : disk.tracks[track];
  if (!t) return false;
  const n = t.length * 8, s = trackSectors(t, track)[sector];
  if (!s || s.dataBit < 0) return false;
  const bit = (i: number): number => (t[i >> 3] >> (7 - (i & 7))) & 1;
  const from = s.dataBit + 325 * 8 - BEFORE;
  // the next SYNC: the first of its 1 bits (the stretch and the gap must not run over the track's end)
  const end = syncEnds(t).filter(e => e > from + BEFORE).sort((a, b) => a - b)[0];
  if (end === undefined || from < 0 || end - from > 1200) return false;
  let sync = end - 1;
  while (sync > from && bit(sync - 1)) sync--;
  if (sync <= from) return false;
  // a gap that keeps the track whole bytes
  const old = sync - from, gap = GAP + ((((old - LENGTH - GAP) % 8) + 8) % 8);
  const out = new Uint8Array((n + LENGTH + gap - old) / 8);
  let o = 0;
  const put = (v: number): void => { if (v) out[o >> 3] |= 0x80 >> (o & 7); o++; };
  for (let i = 0; i < from; i++) put(bit(i));
  for (let i = 0; i < LENGTH; i++) put(0);
  for (let i = 0; i < gap; i++) put(i & 1 ? 0 : 1);
  for (let i = sync; i < n; i++) put(bit(i));
  disk.tracks[track] = out;
  if (disk.halves) disk.halves[track * 2] = out;
  (disk.weak ??= new Map()).set(out, [[from, from + LENGTH]]);
  return true;
}

/**
 * What a disk image cannot hold, put back on the drive's disk: the weak bits that a protection Sindri knows reads.
 * `d64` is the image's sectors. Returns a line for the run's report when it did something.
 */
export function restoreWeakBits(disk: Disk, d64: Uint8Array): string | null {
  const at = usGoldWeakSector(d64);
  if (!at || !weakAfter(disk, at.track, at.sector)) return null;
  return `weak bits after sector ${at.track}/${at.sector} (US Gold's protection reads them twice; no image holds them)`;
}

/**
 * A disk image (a D64 or a G64) as the drive's disk, with what the image cannot hold put back. `d64` is the image's
 * sectors when the caller has them already; `note` a line for the run's report when something was put back.
 */
export function driveDisk(image: Uint8Array, d64?: Uint8Array): { disk: Disk; note: string | null } {
  const g64 = isG64(image), disk = g64 ? g64ToDisk(image) : d64ToDisk(image);
  return { disk, note: restoreWeakBits(disk, d64 ?? (g64 ? g64ToD64(image) : image)) };
}
