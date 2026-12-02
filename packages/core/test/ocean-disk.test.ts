/* Ocean's disk loader (c64/ocean-disk.ts, spec 13.5q): the disk read at mount (the boot over the vectors and the file
 * it loads, the loader's version, the files the loader loads by name, the sector its copy protection reads and what
 * the image has there, a game's own copy of the loader), and the loader in a file (analyze/loaders.ts): named by its
 * boot, its check and the second version's own routines, its drive code re-assembled at $0600; the first version's
 * drive code and routines alone, which other publishers' disks have too, are the Software Turbo. The disks are made here
 * (helpers/ocean-disk.ts). */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze, DEFAULT_SETTINGS, driveCode, makeD64, parseD64, readD64File, readOceanDisk, type LoaderFinding } from '../src';
import { oceanBoot, oceanD64, oceanLoaderFile } from './helpers/ocean-disk';

const GAME = Uint8Array.from([0x0d, 0x08, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08]);
const found = (name: string, load: number, bytes: Uint8Array): LoaderFinding[] => analyze({ name, files: [{ name: name + '.prg', load, bytes }] }).loaders;
// (the KERNAL's own loading, which the boot and the first version call, is found beside it)
const ids = (l: LoaderFinding[]) => l.filter(x => x.id !== 'kernal').map(x => `${x.id}${x.sure === 'likely' ? '?' : ''}`);

describe("Ocean's disk loader on a disk", () => {
  it('reads the first version: the boot through CHROUT, the loader file, the game it starts, the error its check wants', () => {
    const p = readOceanDisk(oceanD64({ version: 1, game: GAME, start: 0x4800 }))!;
    expect(p).not.toBeNull();
    expect(p.version).toBe(1);
    expect(p.boot).toMatchObject({ name: 'LOADER', load: 0x0314, end: 0x03ff, blocks: 1, start: 0x0363, loads: 'F' });
    expect(p.loader).toMatchObject({ name: 'F', load: 0x4000 });
    expect(p.drive).toEqual({ at: 0x0600, start: 0x06d5 });
    expect(p.check).toEqual({ track: 22, sector: 10, error: 23, passes: true });
    expect(p.loads).toEqual([{ name: 'GAME', found: true }]);
    expect(p.start).toBe(0x4800);
    expect(p.copies).toEqual([]);
    expect(p.summary).toBe(`Ocean's disk loader (the first version): "LOADER" starts through CHROUT's vector ($0363) and loads "F", which loads "GAME" and starts it at $4800; its copy protection's sector 22/10 has the read error it wants on this image (error 23)`);
  });

  it('reads the second version: a picture and the game by the names in the loader, and the file that keeps the loader', () => {
    const p = readOceanDisk(oceanD64({ version: 2, game: GAME, copy: true }))!;
    expect(p.version).toBe(2);
    expect(p.boot).toMatchObject({ name: 'LOADER', load: 0x0316, start: 0x0363, loads: 'F' });
    expect(p.loader).toMatchObject({ name: 'F', load: 0x1000 });
    expect(p.drive).toEqual({ at: 0x0600, start: 0x06cc });
    expect(p.loads).toEqual([{ name: 'PICCY', found: true }, { name: 'GAME', found: true }]);
    expect(p.start).toBeNull();
    expect(p.copies).toEqual(['LAY']);
    expect(p.summary).toBe(`Ocean's disk loader (the second version): "LOADER" starts through CHROUT's vector ($0363) and loads "F", which loads "PICCY" and "GAME"; its copy protection's sector 22/10 has the read error it wants on this image (error 23); "LAY" keeps the loader too`);
  });

  it('says that the check has no error to find on an image without error bytes, or with none at its sector', () => {
    const plain = readOceanDisk(oceanD64({ version: 2, game: GAME, error: null }))!;
    expect(plain.check).toEqual({ track: 22, sector: 10, error: 0, passes: false });
    expect(plain.summary).toContain("; its copy protection's sector 22/10 reads without an error on this image, which has no error bytes: the loader stops at its check, unless a crack has it go round the check");
    const none = readOceanDisk(oceanD64({ version: 2, game: GAME, error: 1 }))!;
    expect(none.check).toEqual({ track: 22, sector: 10, error: 0, passes: false });
    expect(none.summary).toContain("sector 22/10 reads without an error on this image: the loader stops at its check");
    // another error of the 2x kind answers with "2" as well: a header that is not found (error 20)
    expect(readOceanDisk(oceanD64({ version: 1, game: GAME, error: 2 }))!.check).toMatchObject({ error: 20, passes: true });
  });

  it('finds the loader with no boot, and the files it loads by a name with * or padded with spaces', () => {
    // a crack's disk: the loader file under the game's name, with no boot of Ocean's
    const p = readOceanDisk(oceanD64({ version: 2, game: GAME, boot: false, error: null }))!;
    expect(p.boot).toBeNull();
    expect(p.summary).toMatch(/^Ocean's disk loader \(the second version\): the loader is in "F", which loads "PICCY" and "GAME"/);
    // a second side: only the game's own copy of the loader, with no check, loading a level that is on the disk by
    // "A*" and one that is not
    const copy = oceanLoaderFile({ version: 2, load: 0x4400, loads: ['A*', 'B   ', 'ZZ'], check: false });
    const prg = (load: number, b: Uint8Array) => Uint8Array.from([load & 0xff, load >> 8, ...b]);
    const side = readOceanDisk(makeD64({ name: 'SIDE 2', files: [{ name: 'LAY', data: prg(copy.load, copy.bytes) }, { name: 'ALPHA', data: GAME }, { name: 'B', data: GAME }] }))!;
    expect(side.check).toBeNull();
    expect(side.loads).toEqual([{ name: 'A*', found: true }, { name: 'B', found: true }, { name: 'ZZ', found: false }]);
    expect(side.summary).toBe(`Ocean's disk loader (the second version): the loader is in "LAY", which loads "A*" and "B" and "ZZ" (not on the disk)`);
  });

  it('holds the loader in the boot itself where the boot has it, and names at most three of the files that keep it', () => {
    // The Untouchables: no loader file, the second version in the file that loads over the vectors
    const f = oceanLoaderFile({ version: 2, load: 0x0316, loads: ['GAME'], check: false });
    const prg = (load: number, b: Uint8Array) => Uint8Array.from([load & 0xff, load >> 8, ...b]);
    const copies = ['L1', 'L2', 'L3', 'L4', 'L5'].map(name => ({ name, data: prg(0x4400, oceanLoaderFile({ version: 2, load: 0x4400, loads: [], check: false }).bytes) }));
    const p = readOceanDisk(makeD64({ name: 'IN THE BOOT', files: [{ name: 'LOADER', data: prg(f.load, f.bytes) }, { name: 'GAME', data: GAME }, ...copies] }))!;
    expect(p.loader.name).toBe('LOADER');
    expect(p.copies).toEqual(['L1', 'L2', 'L3', 'L4', 'L5']);
    expect(p.summary).toBe(`Ocean's disk loader (the second version): "LOADER" loads over the KERNAL's vectors and holds the loader, which loads "GAME"; "L1", "L2", "L3" and 2 more keep the loader too`);
  });

  it("is not a disk with only the first version's drive code and routines, which other publishers' loaders have too", () => {
    // (Firebird's turbo, Heartland: the same drive code and receive loop under a menu of their own, with no check)
    const f = oceanLoaderFile({ version: 1, load: 0xc000, loads: ['GAME'], check: false });
    const prg = (load: number, b: Uint8Array) => Uint8Array.from([load & 0xff, load >> 8, ...b]);
    expect(readOceanDisk(makeD64({ name: 'TURBO', files: [{ name: 'MENU', data: prg(f.load, f.bytes) }, { name: 'GAME', data: GAME }] }))).toBeNull();
    expect(readOceanDisk(makeD64({ name: 'PLAIN', files: [{ name: 'GAME', data: GAME }] }))).toBeNull();
  });
});

describe("Ocean's disk loader in a file", () => {
  it('is named by its check in the loader file, both versions, with the drive code as code for the 1541 at $0600', () => {
    for (const version of [1, 2] as const) {
      const f = oceanLoaderFile({ version, loads: ['GAME'] });
      const l = found('f', f.load, f.bytes);
      expect(ids(l)).toEqual(['oceandisk']);
      expect(l[0].name).toBe("Ocean's disk loader (Ocean/Imagine)");
      const drive = l[0].parts.find(p => p.role === 'drivecode')!;
      expect([drive.start, drive.end]).toEqual([f.drive, f.drive + (version === 1 ? 0xfc : 0xf3)]);
      expect(drive.what).toContain(`code for the 1541 at $0600 (the ${version === 1 ? 'first' : 'second'} version)`);
      // the part for the stack page whole, not cut at the receive loop in it
      const stack = l[0].parts.find(p => p.role === 'resident' && p.start === f.stack)!;
      expect(stack.end).toBe(f.stack + (version === 1 ? 0xe7 : 0xd8));
      // the Drive code tab has it at its own address
      const A = analyze({ name: 'f', files: [{ name: 'f.prg', load: f.load, bytes: f.bytes }] });
      const D = driveCode(A, DEFAULT_SETTINGS, 'f.prg')!;
      expect(D.segments.map(g => g.run)).toContain(0x0600);
      expect(D.check.ok).toBe(true);
    }
  });

  it('is named by the boot file, and by the second version alone in a game that keeps it', () => {
    const b = oceanBoot({ version: 2, loads: 'F', to: 0x1000 });
    const boot = found('loader', b.load, b.bytes);
    expect(ids(boot)).toEqual(['oceandisk']);
    expect(boot[0].parts.some(p => p.role === 'install' && p.start === 0x0363)).toBe(true);
    const copy = oceanLoaderFile({ version: 2, load: 0x4400, loads: ['A'], check: false });
    expect(ids(found('lay', copy.load, copy.bytes))).toEqual(['oceandisk']);
  });

  it("is not named by the first version's drive code and routines alone: they are the Software Turbo, whose parts Ocean's takes", () => {
    // (Firebird's menus, Heartland, Spindizzy: the same drive code and receive with no check and no boot of Ocean's)
    const f = oceanLoaderFile({ version: 1, load: 0xc000, loads: ['GAME'], check: false });
    const l = found('menu', f.load, f.bytes);
    expect(ids(l)).toEqual(['softwareturbo']);
    const drive = l[0].parts.find(p => p.role === 'drivecode')!;
    expect([drive.start, drive.end]).toEqual([f.drive, f.drive + 0xfc]);
    expect(drive.what).toMatch(/^code for the 1541 at \$0600: a job that has the DOS find the sector's header/);
    const A = analyze({ name: 'menu', files: [{ name: 'menu.prg', load: f.load, bytes: f.bytes }] });
    const D = driveCode(A, DEFAULT_SETTINGS, 'menu.prg')!;
    expect(D.segments.map(g => g.run)).toContain(0x0600);
    expect(D.check.ok).toBe(true);
    // with Ocean's check the same code is Ocean's first version, in Ocean's own words, and no part is there twice
    const o = found('f', 0x4000, oceanLoaderFile({ version: 1, loads: ['GAME'] }).bytes);
    expect(ids(o)).toEqual(['oceandisk']);
    expect(o[0].parts.some(p => /Software Turbo/.test(p.what))).toBe(false);
    expect(o[0].parts.every((p, i) => i === 0 || p.start >= o[0].parts[i - 1].end)).toBe(true);
  });
});

describe("the Ocean's disk loader fixture", () => {
  it('is fixtures/d64/ocean-demo.d64, which the e2e tests mount: the second version, a picture, the raster demo, a copy', () => {
    const demo = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/prg/raster-demo.prg')));
    const disk = oceanD64({ version: 2, game: demo, copy: true });
    const path = join(__dirname, '../../../fixtures/d64/ocean-demo.d64');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, disk);
    expect(new Uint8Array(readFileSync(path))).toEqual(disk);
    const img = parseD64(disk);
    expect(img.files.map(f => f.name)).toEqual(['LOADER', 'F', 'PICCY', 'GAME', 'LAY']);
    expect(readD64File(disk, img.files[3])).toEqual(demo);
    expect(readOceanDisk(disk)!.summary).toBe(`Ocean's disk loader (the second version): "LOADER" starts through CHROUT's vector ($0363) and loads "F", which loads "PICCY" and "GAME"; its copy protection's sector 22/10 has the read error it wants on this image (error 23); "LAY" keeps the loader too`);
  });
});
