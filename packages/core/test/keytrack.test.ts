/* A key track a G64 was made without, put back as the image is opened (spec 13.5s): the disk's own drive code reads
 * bytes of $AC with no SYNC on a track of 36-41 that the image has no data for. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseG64, syncEnds } from '@mimir/sindri';
import { AsmC64 } from '../src/asm-c64';
import { diskSectors, makeD64, parseD64, readD64File } from '../src/c64/d64';
import { makePrg } from '../src/c64/prg';
import { keyTrack, keyTrackChecks, repairKeyTrack } from '../src/c64/keytrack';
import { findC64Roms } from '../src/node';
import { toG64 } from './helpers/g64';
import { KEY_XOR, keyCheck, keyDisk, keyDriveCode, keyPrg } from './helpers/keytrack-disk';

const roms = findC64Roms();
const FIXTURE = fileURLToPath(new URL('../../../fixtures/d64/keytrack-demo.g64', import.meta.url));

/** the bytes a drive frames from bit `at` of a track on, round and round */
const framed = (t: Uint8Array, at: number, count: number): number[] => {
  const n = t.length * 8, out: number[] = [];
  for (let i = 0; i < count; i++) {
    let v = 0;
    for (let k = 0; k < 8; k++) { const b = (at + i * 8 + k) % n; v = (v << 1) | ((t[b >> 3] >> (7 - (b & 7))) & 1); }
    out.push(v);
  }
  return out;
};
/** the longest run of `v` in `bytes` */
const longest = (bytes: number[], v: number): number => { let best = 0, run = 0; for (const b of bytes) { run = b === v ? run + 1 : 0; if (run > best) best = run; } return best; };
/** a G64 with only its first `count` half tracks in its tables (a copier that stopped there) */
const shortened = (g64: Uint8Array, count: number): Uint8Array => {
  const g = parseG64(g64), tracks = g.halves.slice(2, 2 + count), head = 12 + count * 8;
  const out = new Uint8Array(head + tracks.reduce((s, t) => s + (t ? t.length + 2 : 0), 0)), dv = new DataView(out.buffer);
  out.set(g64.subarray(0, 9)); out[9] = count; dv.setUint16(10, 7928, true);
  let at = head;
  tracks.forEach((t, i) => {
    if (!t) return;
    dv.setUint32(12 + i * 4, at, true); dv.setUint32(12 + count * 4 + i * 4, 3, true);
    dv.setUint16(at, t.length, true); out.set(t, at + 2); at += t.length + 2;
  });
  return out;
};

describe('the key track\'s bit pattern', () => {
  it('has no SYNC, and reads as $AC for 257 bytes and more whatever the drive\'s framing is', () => {
    const t = keyTrack();
    // (about what a track of the slowest speed zone holds)
    expect(t.length).toBe(6241);
    expect(syncEnds(t)).toEqual([]);
    for (let bit = 0; bit < 8; bit++) expect(longest(framed(t, bit, t.length * 2), 0xac)).toBeGreaterThanOrEqual(700);
    // nothing a 1541 cannot read: never more than two 0 bits in a row
    const bits = framed(t, 0, t.length).map(b => b.toString(2).padStart(8, '0')).join('');
    expect((bits + bits.slice(0, 16)).includes('000')).toBe(false);
  });
});

describe('a G64 made without the key track its own drive code looks for', () => {
  it('has the check found in its sectors, under the byte the program keeps its drive code XORed with', () => {
    const disk = keyDisk();
    const found = keyTrackChecks(disk);
    expect(found).toHaveLength(1);
    expect(found[0].xor).toBe(KEY_XOR);
    // (where the program has the drive's `lda $1c01 / cmp #$ac`)
    const code = keyDriveCode(), at = [...code.keys()].find(i => code[i] === (0xad ^ KEY_XOR) && code[i + 1] === (0x01 ^ KEY_XOR) && code[i + 2] === (0x1c ^ KEY_XOR) && code[i + 3] === (0xc9 ^ KEY_XOR))!;
    expect([...diskSectors(disk).subarray(found[0].at, found[0].at + 5)]).toEqual([...code.subarray(at, at + 5)]);
    // a disk with no such code has none
    expect(keyTrackChecks(makeD64({ name: 'PLAIN', files: [{ name: 'A', data: makePrg(0x0801, new Uint8Array(600)) }] }))).toEqual([]);
    expect(keyTrackChecks(new Uint8Array(10))).toEqual([]);
  });

  it('gets the track back: track 41, nothing but zero bytes on the image, is the key\'s pattern, and everything else is as it was', () => {
    const disk = keyDisk(), before = disk.slice();
    const r = repairKeyTrack(disk, 'key.g64')!;
    expect(r.tracks).toEqual([41]);
    expect(r.note).toBe('key.g64 has no data on track 41, where the disk\'s own drive code looks for its key: bytes of $AC read with no SYNC (lda $1c01 / cmp #$ac in the file BOOT, kept XORed with $05). '
      + 'The copy the image was made from did not keep the track. It is filled with that bit pattern as the image is opened, so the program gets its key as from the original disk; the file is not changed');
    // what was given is not changed
    expect(disk).toEqual(before);
    const was = parseG64(disk), now = parseG64(r.bytes);
    expect(now.halves[82]).toEqual(keyTrack());
    expect(now.speeds[82]).toBe(0);
    for (let h = 2; h < 86; h++) if (h !== 82) { expect(now.halves[h] ?? null).toEqual(was.halves[h] ?? null); expect(now.speeds[h]).toBe(was.speeds[h]); }
    // (track 42, as empty, is not one the protection uses; tracks 36-40, all 1 bits, are data of a kind and stay)
    expect(now.halves[84]!.every(v => v === 0)).toBe(true);
    expect(now.halves[72]!.every(v => v === 0xff)).toBe(true);
    // the files are the same, and a repaired image has nothing more to repair
    expect(diskSectors(r.bytes)).toEqual(diskSectors(disk));
    expect([...readD64File(r.bytes, parseD64(r.bytes).files[0])]).toEqual([...keyPrg()]);
    expect(repairKeyTrack(r.bytes)).toBeNull();
  });

  it('gets a track the image does not have at all, also past the tracks its tables have', () => {
    // no track 41 in the tables' 84 half tracks
    const absent = keyDisk({ 82: null });
    expect(parseG64(absent).halves[82]).toBeNull();
    const a = repairKeyTrack(absent)!;
    expect(a.tracks).toEqual([41]);
    expect(parseG64(a.bytes).halves[82]).toEqual(keyTrack());
    // tables of 80 half tracks (the copier stopped at track 40.5): they are made longer
    const short = shortened(keyDisk(), 80);
    expect(short[9]).toBe(80);
    const s = repairKeyTrack(short)!, g = parseG64(s.bytes);
    expect([s.tracks, s.bytes[9]]).toEqual([[41], 81]);
    expect(g.halves[82]).toEqual(keyTrack());
    expect(diskSectors(s.bytes)).toEqual(diskSectors(short));
    for (let h = 2; h < 82; h++) expect(g.halves[h] ?? null).toEqual(parseG64(short).halves[h] ?? null);
    // each empty track of 36-41 is filled, and said
    const three = repairKeyTrack(keyDisk({ 72: null, 76: new Uint8Array(7000) }))!;
    expect(three.tracks).toEqual([36, 38, 41]);
    expect(three.note).toContain('has no data on tracks 36, 38 and 41,');
    expect(three.note).toContain('did not keep them. They are filled');
  });

  it('is left as it is when the track is there, when the disk has no such check, and when it is no G64', () => {
    // the track with the key, or with anything else on it
    expect(repairKeyTrack(keyDisk({ 82: keyTrack() }))).toBeNull();
    expect(repairKeyTrack(keyDisk({ 82: new Uint8Array(6250).fill(0x55) }))).toBeNull();
    // an empty track 41 and no check on the disk
    const plain = makeD64({ name: 'PLAIN', files: [{ name: 'A', data: makePrg(0x0801, new Uint8Array(600)) }] });
    expect(repairKeyTrack(toG64(plain, { 82: new Uint8Array(7142) }))).toBeNull();
    expect(repairKeyTrack(toG64(plain))).toBeNull();
    // the check on a D64: it has no tracks to fill
    const d64 = makeD64({ name: 'KEY TRACK', id: 'KT', files: [{ name: 'BOOT', data: keyPrg() }] });
    expect(keyTrackChecks(d64)).toHaveLength(1);
    expect(repairKeyTrack(d64)).toBeNull();
    expect(repairKeyTrack(new Uint8Array(100))).toBeNull();
  });

  it('is fixtures/d64/keytrack-demo.g64, which the e2e tests mount', () => {
    const disk = keyDisk();
    if (process.env.WRITE_FIXTURES) writeFileSync(FIXTURE, disk);
    expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(disk);
  });
});

describe.skipIf(!roms?.drive)('the disk\'s own check in the whole C64 with a 1541', () => {
  const run = (disk: Uint8Array) => {
    const c = keyCheck(), done = [...c.check.labels].find(([, n]) => n === 'done')![0];
    const m = new AsmC64(c, { roms: roms!, disk });
    const end = m.runUntil(x => x.cpu.pc === done, 60_000_000);
    const text = [...m.text().codes.subarray(0, 400)].map(v => ((v & 0x7f) < 27 && (v & 0x7f) > 0 ? String.fromCharCode(64 + (v & 0x7f)) : ' ')).join('');
    return { end, border: m.text().border, text, key: m.m.drive!.ram[0x05ff], track: m.m.drive!.halftrack / 2 };
  };

  it('finds no key on the image as it is, and its key on the image with the track put back', () => {
    const disk = keyDisk();
    const without = run(disk);
    expect([without.end, without.border, without.key]).toEqual(['stopped', 2, 0]);
    expect(without.text).toContain('NO KEY');
    const whole = run(repairKeyTrack(disk)!.bytes);
    expect([whole.end, whole.border, whole.key]).toEqual(['stopped', 5, 0xc2]);
    expect(whole.text).toContain('KEY FOUND');
    // (the head is back on the directory's track)
    expect(whole.track).toBe(18);
  });
});
