/* Weak bits: the stretch with no flux that US Gold's disk protection reads twice, put back on the drive's disk from
 * the check's own code on the image (weak.ts), and read by the head as noise that differs on every pass (drive.ts).
 * The disk here has the two sectors of the protection that say where the stretch is, not the protection itself. */
import { describe, expect, it } from 'vitest';
import { unpack } from '../src/index.ts';
import { findRoms } from '../src/node.ts';
import { Drive } from '../src/drive.ts';
import { d64ToDisk, type Disk } from '../src/gcr.ts';
import { syncEnds, trackSectors } from '../src/g64.ts';
import { driveDisk, restoreWeakBits, usGoldWeakSector, weakAfter } from '../src/weak.ts';
import { asm, SYS_LINE } from './asm.ts';
import { makeD64 } from './disk.ts';
import { makeG64 } from './g64disk.ts';
import { noise } from './packers.ts';

const roms = findRoms();
const withDrive = !!roms?.drive;

/** how the sector that the DOS runs after B-E starts: it decodes the rest of itself */
const STUB = [0xa0, 0x0f, 0xb9, 0x00, 0x03, 0x45, 0x38, 0x45, 0x39, 0x99, 0x00, 0x03, 0xc8, 0xd0, 0xf3];
/** the check's job on a sector and what it compares, as sector 3/0 holds them (EORed with $0f on the disk) */
const job = (track: number, sector: number): number[] => [0xa9, track, 0xa2, sector, 0x85, 0x08, 0x86, 0x09, 0xa9, 0xe0, 0x85, 0x01];
const COMPARE = [0xad, 0x02, 0x05, 0x4d, 0x03, 0x05, 0x4d, 0x04, 0x05, 0x85, 0x3b];
const sector = (bytes: number[], key = 0): Uint8Array => Uint8Array.from({ length: 256 }, (_, i) => (bytes[i] ?? 0xea) ^ key);

/** a disk with the two sectors, the check on `track`/`sector`; `compare` false for one of the older checks */
const protectedDisk = (track = 32, sec = 1, compare = true): Uint8Array => makeD64([{ name: 'NOISE', prg: noise(150000, 7) }], [
  { track: 5, sector: 5, bytes: sector([...STUB, 0x12, 0x34]) },
  { track: 3, sector: 0, bytes: sector([0x78, ...job(track, sec), 0x58, ...(compare ? COMPARE : []), 0x60], 0x0f) },
]);

const bitOf = (t: Uint8Array, i: number): number => (t[i >> 3] >> (7 - (i & 7))) & 1;

describe('the sector with weak bits after it', () => {
  it('is read from the check on the disk: the job of sector 3/0, when it compares two reads', () => {
    expect(usGoldWeakSector(protectedDisk())).toEqual({ track: 32, sector: 1 });
    expect(usGoldWeakSector(protectedDisk(34, 16))).toEqual({ track: 34, sector: 16 });
  });

  it('is none on a disk without the protection, with one of its older checks, or with a sector no track has', () => {
    expect(usGoldWeakSector(makeD64([{ name: 'NOISE', prg: noise(150000, 7) }]))).toBeNull();
    expect(usGoldWeakSector(protectedDisk(40, 16, false))).toBeNull();
    expect(usGoldWeakSector(protectedDisk(32, 17))).toBeNull();
    const moved = protectedDisk();
    moved[(4 * 21 + 5) * 256] ^= 1;
    expect(usGoldWeakSector(moved)).toBeNull();
  });
});

describe('weak bits put back on a track', () => {
  const d64 = protectedDisk();

  /** the stretch is 58 bits of nothing from 20 bits before the data block's end, then a gap up to the next SYNC */
  const check = (disk: Disk, before: Uint8Array): void => {
    const t = disk.tracks[32]!, at = trackSectors(before, 32)[1].dataBit, from = at + 325 * 8 - 20;
    expect(disk.weak!.get(t)).toEqual([[from, from + 58]]);
    for (let i = 0; i < from; i++) if (bitOf(t, i) !== bitOf(before, i)) throw new Error(`bit ${i} before the stretch changed`);
    for (let i = from; i < from + 58; i++) expect(bitOf(t, i)).toBe(0);
    // the gap: 1010… and then the SYNC of sector 2's header
    const sync = syncEnds(t).filter(e => e > from).sort((a, b) => a - b)[0];
    let ones = sync - 1;
    while (bitOf(t, ones - 1)) ones--;
    expect(ones - (from + 58)).toBeGreaterThanOrEqual(44);
    expect(ones - (from + 58)).toBeLessThan(52);
    for (let i = from + 58; i < ones - 1; i++) expect(bitOf(t, i)).not.toBe(bitOf(t, i + 1));
    // every sector is still there, with the bytes it had: the stretch is in the two bytes after the checksum
    const sectors = trackSectors(t, 32), old = trackSectors(before, 32);
    expect(sectors.map(s => s.error)).toEqual(Array(17).fill(1));
    sectors.forEach((s, k) => expect([...s.data]).toEqual([...old[k].data]));
  };

  it('of a D64: the track is read bit by bit from then on, the other tracks byte by byte as before', () => {
    const disk = d64ToDisk(d64), before = disk.tracks[32]!, other = disk.tracks[31];
    expect(restoreWeakBits(disk, d64)).toBe("weak bits after sector 32/1 (US Gold's protection reads them twice; no image holds them)");
    expect(disk.tracks[32]).not.toBe(before);
    expect(disk.tracks[31]).toBe(other);
    expect(disk.halves).toBeUndefined();
    expect(disk.weak!.size).toBe(1);
    check(disk, before);
  });

  it('of a G64: what the image has between the data block and the next SYNC is replaced', () => {
    // a bit copier's reading of the stretch: the noise of one pass, and a gap cut short
    const plain = d64ToDisk(d64).tracks[32]!, at = trackSectors(plain, 32)[1].dataBit + 325 * 8 - 20;
    const read = plain.slice();
    for (let i = at; i < at + 40; i++) { const m = 0x80 >> (i & 7); if ((i * 7) % 3) read[i >> 3] |= m; else read[i >> 3] &= ~m; }
    const { disk, note } = driveDisk(makeG64(d64, { 64: read }));
    expect(note).toMatch(/^weak bits after sector 32\/1 /);
    expect(disk.halves![64]).toBe(disk.tracks[32]);
    check(disk, plain);
  });

  it('is left alone for a disk without the protection, and for a sector that is not on its track', () => {
    const none = makeD64([{ name: 'NOISE', prg: noise(150000, 7) }]);
    expect(driveDisk(none)).toMatchObject({ note: null });
    expect(driveDisk(none).disk.weak).toBeUndefined();
    expect(driveDisk(makeG64(none)).disk.weak).toBeUndefined();
    const disk = d64ToDisk(d64);
    expect(weakAfter(disk, 36, 1)).toBe(false);
    expect(weakAfter(disk, 32, 17)).toBe(false);
    expect(disk.weak).toBeUndefined();
  });
});

describe.skipIf(!withDrive)('the head over weak bits', () => {
  // the check's read, as US Gold's drive code does it: a job on the sector runs this in buffer 1; the DOS finds the
  // sector's data block, then 332 bytes pass and the next 7 are kept at $0500
  const code = asm(`
* = $0400
       jsr $f50a
       ldy #$00
sk1:   bvc *
       clv
       dey
       bne sk1
       ldy #76
sk2:   bvc *
       clv
       dey
       bne sk2
keep:  bvc *
       clv
       lda $1c01
       sta $0500,y
       iny
       cpy #$07
       bne keep
       lda #$01
       jmp $f969
`);

  /** the 7 bytes of `passes` reads of the place after sector 32/1, one job each */
  const reads = (disk: Disk, passes: number): string[] => {
    const d = new Drive(roms!.drive!);
    while (d.cycles < 2_500_000) d.step();
    d.insert(disk);
    // the disk's ID, as the DOS has it after it read the directory
    d.ram[0x12] = 0x55; d.ram[0x13] = 0x54;
    const out: string[] = [];
    for (let k = 0; k < passes; k++) {
      d.ram.set(code.prg.subarray(2), 0x0400);
      d.ram.fill(0, 0x500, 0x508);
      d.ram[0x08] = 32; d.ram[0x09] = 1; d.ram[0x01] = 0xe0;
      const start = d.cycles;
      while (d.ram[1] >= 0x80 && d.cycles - start < 4_000_000) d.step();
      expect(d.ram[1], `job ${k}`).toBe(1);
      out.push([...d.ram.subarray(0x500, 0x507)].map(v => v.toString(16).padStart(2, '0')).join(' '));
    }
    return out;
  };
  const d64 = protectedDisk();

  it('reads the same bytes on every pass where the disk has its ordinary gap', () => {
    const got = reads(d64ToDisk(d64), 4);
    expect(new Set(got).size).toBe(1);
    expect(reads(driveDisk(makeG64(makeD64([{ name: 'NOISE', prg: noise(150000, 7) }]))).disk, 3).length).toBe(3);
  });

  it('reads noise there, other bytes on other passes, which is what the protection looks for', () => {
    for (const image of [d64, makeG64(d64)]) {
      const got = reads(driveDisk(image).disk, 8);
      // the three bytes the check EORs: more than one answer in a few passes
      const sums = got.map(g => g.split(' ').slice(2, 5).reduce((a, b) => a ^ parseInt(b, 16), 0));
      expect(new Set(sums).size, got.join(' | ')).toBeGreaterThan(1);
    }
  });

  it('reads the sectors of the track as before, the one before the stretch too', () => {
    const d = new Drive(roms!.drive!);
    while (d.cycles < 2_500_000) d.step();
    d.insert(driveDisk(d64).disk);
    for (const s of [0, 1, 2, 16]) {
      d.ram[0x06] = 32; d.ram[0x07] = s; d.ram[0x00] = 0x80;
      const start = d.cycles;
      while (d.ram[0] >= 0x80 && d.cycles - start < 3_000_000) d.step();
      expect(d.ram[0], `sector ${s}`).toBe(1);
      const at = (17 * 21 + 7 * 19 + 6 * 18 + 17 + s) * 256;
      expect([...d.ram.subarray(0x300, 0x400)]).toEqual([...d64.subarray(at, at + 256)]);
    }
  });

  it('says in the run\'s report that it put the bits back', () => {
    const boot = asm(`${SYS_LINE}
loop:  inc $d020
       jmp loop
`);
    const r = unpack(boot.prg, { roms, disk: d64, maxCycles: 3_000_000 });
    expect(r.drive).toMatch(/^1541 with "TEST DISK" UT, weak bits after sector 32\/1 \(US Gold's protection reads them twice; no image holds them\), \d+ bytes read$/);
    expect(unpack(boot.prg, { roms, disk: makeD64([]), maxCycles: 3_000_000 }).drive).toMatch(/^1541 with "TEST DISK" UT, \d+ bytes read$/);
  });
});
