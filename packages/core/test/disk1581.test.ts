/* What a 1581 disk has beside programs and sequential files (c64/diskedit.ts, c64/container.ts): relative files, whose
 * side sectors are compared with those a 1581's own ROM writes, partitions, the ones that are formatted as
 * sub-directories, whole sub-directories copied, GEOS files' extra sectors, and images of more than 80 tracks.
 *
 * The two disks in fixtures/disk1581 were written by the 1581's ROM (dos1581-318045-02) in VICE 3.10, from BASIC:
 *   rel-files.d81   "small,l,"+chr$(100), records 1-5 written; "big,l,"+chr$(254), record 1500 written
 *   partitions.d81  "/0:part,"+t/s/blocks+",c": part 1/0 50 blocks, mid 5/7 3, dir 10/0 200; "/0:dir" and "n0:dir,dd"
 * and a file "done" with what the drive answered. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  c64FileOfHost, containerAdd, containerCopies, containerFormatDir, containerKindOf, containerList, containerMakeDir, containerMakePartition, containerNew, containerRead, containerRemove, containerTake,
  DiskEdit, hostFileBytes, hostFileName, sameC64File, type C64File,
} from '../src';

const rom = (name: string): DiskEdit => new DiskEdit(new Uint8Array(gunzipSync(readFileSync(join(__dirname, 'fixtures/disk1581', `${name}.d81.gz`)))));
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed * 13 + (i >> 8)) & 0xff);
const prg = (name: string, n: number, seed = 1): C64File => ({ name, type: 'PRG', data: bytes(n, seed) });
const at = (d: DiskEdit, name: string) => d.find(name)!;
/** the sectors two disks do not have alike */
const unlike = (a: DiskEdit, b: DiskEdit): string[] => { const out: string[] = []; for (let t = 1; t <= 80; t++) for (let s = 0; s < 40; s++) if (!Buffer.from(a.sector(t, s)).equals(Buffer.from(b.sector(t, s)))) out.push(`${t}/${s}`); return out; };
const taken = (d: DiskEdit) => { let n = 0; for (let t = 1; t <= 80; t++) n += 40 - d.freeOn(t); return n; };

describe('a relative file', () => {
  it('is read as the 1581\'s ROM wrote it, with all its side sectors', () => {
    const d = rom('rel-files'), small = at(d, 'small'), big = at(d, 'big');
    expect([small.record, small.blocks, d.chain(small).length, d.sideSectors(small).length]).toEqual([100, 4, 2, 2]);
    expect([big.record, big.blocks, d.chain(big).length, d.sideSectors(big).length]).toEqual([254, 1514, 1500, 14]);
    expect(String.fromCharCode(...d.read('small').subarray(100, 109))).toBe('RECORD 2\r');
    expect(d.validate(), 'nothing wrong with it').toEqual([]);
    expect(d.free).toBe(3160 - 4 - 1514 - 1);
  });

  it('is written in the sectors the ROM takes, byte for byte', () => {
    const ref = rom('rel-files'), mine = DiskEdit.format('d81', 'rom', 'r1');
    for (const n of ['small', 'big']) mine.add(n, ref.read(n), 'REL', undefined, { record: at(ref, n).record });
    mine.add('done', ref.read('done'), 'SEQ');
    // (after its last byte, the last block of "small" has what was left in the drive's buffer)
    const [t, s] = ref.chain(at(ref, 'small'))[1];
    expect(ref.sector(t, s)[1]).toBe(0xf7);
    ref.sector(t, s).fill(0, 0xf8);
    expect(unlike(mine, ref)).toEqual([]);
  });

  it.each(['d64', 'd71', 'd81'] as const)('gives all its sectors back when it is removed from a %s, and is right by validate', (kind) => {
    for (const n of [0, 1, 254, 255, 120 * 254, 121 * 254, 122 * 254, 241 * 254]) {
      const d = DiskEdit.format(kind, 'rel', '01'), free = d.free;
      const e = d.add('rel', bytes(n, 3), 'REL', undefined, { record: 127 });
      expect(d.free, `${n} bytes`).toBe(free - e.blocks);
      expect(e.blocks).toBe(DiskEdit.relBlocks(Math.max(127, Math.ceil(n / 127) * 127), kind));
      expect(d.read('rel').subarray(0, n)).toEqual(bytes(n, 3));
      const list = d.sideSectors(e).filter(([t, s]) => d.sector(t, s)[2] !== 0xfe).flatMap(([t, s]) => { const x = d.sector(t, s), out: string[] = []; for (let i = 16; i < 256 && x[i]; i += 2) out.push(`${x[i]}/${x[i + 1]}`); return out; });
      expect(list, 'the side sectors say where every block is').toEqual(d.chain(e).map(c => c.join('/')));
      expect(d.validate()).toEqual([]);
      d.remove('rel');
      expect(d.free).toBe(free);
      expect(d.validate()).toEqual([]);
    }
    expect(() => DiskEdit.format(kind).add('x', bytes(10, 1), 'REL')).toThrow(/not made here without its record length, 1 to 254/);
  });

  it('goes from disk to disk and out to a PC64 file and back with its record length', () => {
    const d = rom('rel-files').bytes, got = containerRead(d, 'd81', 0);
    expect([got.type, got.record, got.item.note]).toEqual(['REL', 100, 'a relative file: 5 records of 100 bytes']);
    const over = containerAdd(containerNew('d64'), 'd64', [got]);
    expect(over.did).toEqual(['SMALL added, 3 blocks']);
    expect(sameC64File(got, containerRead(over.bytes, 'd64', 0))).toBe(true);
    expect(hostFileName(got.item)).toBe('small.r00');
    const back = c64FileOfHost('small.r00', hostFileBytes(got));
    expect([back.type, back.record, back.name]).toEqual(['REL', 100, 'SMALL']);
    expect(back.data).toEqual(got.data);
    expect(containerAdd(containerNew('lnx'), 'lnx', [got]).not[0]).toMatch(/relative file/);
    expect(containerAdd(containerNew('t64'), 't64', [got]).not).toEqual(['"SMALL" is a REL file: a T64 takes programs']);
  });
});

describe('a partition', () => {
  it('is read as the 1581\'s ROM made it, and is a sub-directory only when it is one', () => {
    const b = rom('partitions').bytes, l = containerList(b, 'd81');
    expect(l.items.map(i => [i.name, i.type, i.blocks, !!i.dir, !!i.formattable])).toEqual([
      ['PART', 'CBM', 50, false, false], ['MID', 'CBM', 3, false, false], ['DIR', 'CBM', 200, true, false], ['DONE', 'SEQ', 1, false, false],
    ]);
    expect([l.items[0].size, l.items[1].size]).toEqual([12800, 768]);
    expect(l.items[1].note).toBe('a partition: 3 blocks, track 5 sector 7 to track 5 sector 9, kept from the files for a program\'s own use');
    expect(new DiskEdit(b.slice()).validate()).toEqual([]);
  });

  it('is made, and formatted as a sub-directory, byte for byte as the ROM does', () => {
    const ref = rom('partitions'), mine = DiskEdit.format('d81', 'rom', 'r1');
    mine.makePartition('part', 50, { from: [1, 0] });
    mine.makePartition('mid', 3, { from: [5, 7] });
    const dir = mine.makePartition('dir', 200, { from: [10, 0] });
    expect(mine.dirOf(dir), 'not formatted yet').toBeNull();
    expect(containerList(mine.bytes, 'd81').items[2]).toMatchObject({ formattable: true, readable: true });
    mine.formatDir(dir, undefined, 'dd');
    mine.add('done', ref.read('done'), 'SEQ');
    // (the drive writes $00 $02 at the start of a new partition; here its blocks are left as they are, so that one can
    // be put around a boot sector that is there)
    expect(unlike(mine, ref)).toEqual(['1/0', '5/7']);
    expect([ref.sector(1, 0), ref.sector(5, 7)].map(x => [...x].findIndex(v => v !== 0))).toEqual([1, 1]);
    ref.sector(1, 0).fill(0); ref.sector(5, 7).fill(0);
    expect(unlike(mine, ref)).toEqual([]);
  });

  it('is put where there is room, says what there is none for, and gives its blocks back', () => {
    let b = containerNew('d81', 'x', '01');
    expect(containerList(b, 'd81').dirs).toEqual({ most: 40, run: 1600 });
    const a = containerMakePartition(b, 'd81', 'boot', 1, [1, 0]);
    expect([a.track, a.sector]).toEqual([1, 0]);
    b = containerMakePartition(a.bytes, 'd81', 'odd', 50).bytes;
    const c = containerMakePartition(b, 'd81', 'whole', 120);
    expect([c.track, c.sector], 'of a sub-directory\'s size: at a track\'s start').toEqual([76, 0]);
    expect(containerList(c.bytes, 'd81').items.map(i => i.formattable ?? false)).toEqual([false, false, true]);
    expect(() => containerMakePartition(c.bytes, 'd81', 'y', 2, [1, 0])).toThrow(/^2 blocks from track 1 sector 0 are not free \(the first of them is taken\)/);
    expect(() => containerMakePartition(c.bytes, 'd81', 'y', 2, [39, 39])).toThrow(/\(1 are\)/);
    expect(() => containerMakePartition(c.bytes, 'd81', 'y', 1, [40, 20])).toThrow(/^Track 40 is the directory's own/);
    expect(() => containerMakePartition(c.bytes, 'd81', 'y', 1, [81, 0])).toThrow(/no track 81 sector 0 to start at/);
    expect(() => containerMakePartition(c.bytes, 'd81', 'y', 1601)).toThrow(/^No 1601 blocks next to each other are free/);
    expect(() => containerMakePartition(c.bytes, 'd81', 'odd', 1)).toThrow(/"odd" is on the disk already/);
    expect(() => containerMakePartition(containerNew('d64'), 'd64', 'y', 1)).toThrow(/Only a 1581 disk/);
    expect(() => containerFormatDir(c.bytes, 'd81', 1)).toThrow(/"ODD" cannot be a sub-directory/);
    const f = containerFormatDir(c.bytes, 'd81', 2);
    expect([f.name, f.track, f.tracks, containerList(f.bytes, 'd81', 76).title]).toEqual(['WHOLE', 76, 3, 'WHOLE']);
    const gone = containerRemove(f.bytes, 'd81', [0, 1, 2]);
    expect(containerList(gone.bytes, 'd81').free).toBe(3160);
    expect(new DiskEdit(gone.bytes).validate()).toEqual([]);
  });

  it('goes to another disk and out to a .cbm file and back, block for block', () => {
    const d = DiskEdit.format('d81', 'x', '01');
    d.makePartition('data', 45, { data: bytes(45 * 256, 9) });
    const got = containerRead(d.bytes, 'd81', 0);
    expect([got.type, got.data.length, hostFileName(got.item), hostFileName(got.item, 'pc64')]).toEqual(['CBM', 45 * 256, 'DATA.cbm', 'DATA.cbm']);
    const f = c64FileOfHost('DATA.cbm', hostFileBytes(got, 'pc64'));
    const two = containerAdd(containerNew('d81'), 'd81', [f]);
    expect([two.did, containerRead(two.bytes, 'd81', 0).data]).toEqual([['DATA added, 45 blocks'], bytes(45 * 256, 9)]);
    expect(containerAdd(containerNew('d64'), 'd64', [got]).not).toEqual(['"DATA" is a partition: only a 1581 disk (.d81) has them']);
    expect(c64FileOfHost('odd.cbm', bytes(100, 1)).type).toBe('PRG');
  });
});

describe('a whole sub-directory', () => {
  /** a disk with GAMES (10 tracks): two files of one name, a locked one, a REL, a line of art, a partition, and DEEP in it */
  const made = () => {
    let b = containerMakeDir(containerNew('d81', 'one', '01'), 'd81', 'games', 10).bytes;
    b = containerAdd(b, 'd81', [prg('first', 3000), { name: 'rec', type: 'REL', data: bytes(1000, 4), record: 50 }], false, 71).bytes;
    b = containerMakeDir(b, 'd81', 'deep', 3, 71).bytes;
    b = containerAdd(b, 'd81', [prg('inner', 500, 7)], false, 78).bytes;
    b = containerMakePartition(b, 'd81', 'part', 45, undefined, 71).bytes;
    b = containerAdd(b, 'd81', [prg('last', 700, 5)], false, 71).bytes;
    const d = new DiskEdit(b).dirAt(71)!;
    d.addRow(Uint8Array.from([0x80, 0, 0, ...new Array<number>(16).fill(0xc0), ...new Array<number>(9).fill(0), 7, 0]));
    d.setFile('last', { locked: true });
    d.renameRaw(d.find('last')!, d.find('first')!.raw);
    d.rawName = Uint8Array.from(d.rawName, (v, i) => (i === 0 ? 0xc1 : v));
    return d.bytes;
  };

  it('is copied to another disk as it was: order, art, locks, records, partitions and what is in it', () => {
    const b = made(), got = containerTake(b, 'd81', 0);
    expect(got.lost).toEqual([]);
    expect(got.file.dir!.files.map(f => f.dir ? 'dir' : f.type)).toEqual(['PRG', 'REL', 'dir', 'CBM', 'PRG', 'DEL']);
    const over = containerAdd(containerNew('d81', 'two', '02'), 'd81', [prg('other', 20), got.file]);
    expect(over).toMatchObject({ did: ['OTHER added, 1 block', 'GAMES added, a sub-directory of 10 tracks with 6 files'], not: [] });
    const back = containerTake(over.bytes, 'd81', 1);
    expect(sameC64File(back.file, got.file)).toBe(true);
    const track = containerList(over.bytes, 'd81').items[1].dir!.track, there = new DiskEdit(over.bytes).dirAt(track)!, here = new DiskEdit(b).dirAt(71)!;
    expect(there.rawName).toEqual(here.rawName);
    // (each entry but for where it is on the disk)
    const rows = (d: DiskEdit) => d.dirRows.map(r => { const x = [...r]; x[1] = x[2] = x[19] = x[20] = 0; return x; });
    expect(rows(there)).toEqual(rows(here));
    expect([there.free, there.validate(), new DiskEdit(over.bytes.slice()).validate()]).toEqual([here.free, [], []]);
    // and beside itself, with a name of its own
    const again = containerAdd(b, 'd81', containerCopies(containerList(b, 'd81'), [got.file]));
    expect([again.not, containerList(again.bytes, 'd81').items.map(i => i.name.replace('·', '_'))]).toEqual([[], ['GAMES', 'GAMES_COPY']]);
  });

  it('takes fewer tracks where there is no run as long as it was, and is refused whole where there is no room', () => {
    const got = containerTake(made(), 'd81', 0).file, d = DiskEdit.format('d81', 'full', '01');
    // (1 of its own, 3 of DEEP, 12 + 6 + 45 + 3 blocks: 6 tracks)
    d.makePartition('a', 39 * 40, { from: [1, 0] }); d.makePartition('b', 34 * 40, { from: [41, 0] });
    const six = containerAdd(d.bytes, 'd81', [got]);
    expect(six.did).toEqual(['GAMES added, a sub-directory of 6 tracks with 6 files']);
    expect(sameC64File(containerTake(six.bytes, 'd81', 2).file, got)).toBe(true);
    const e = DiskEdit.format('d81', 'full', '01');
    e.makePartition('a', 39 * 40, { from: [1, 0] }); e.makePartition('b', 35 * 40, { from: [41, 0] });
    const none = containerAdd(e.bytes, 'd81', [got, prg('small', 10)]);
    expect([none.not, none.did]).toEqual([['"GAMES" takes 6 whole tracks next to each other as a sub-directory, and the longest free run is 5'], ['SMALL added, 1 block']]);
    expect(taken(new DiskEdit(none.bytes))).toBe(taken(e) + 1);
    expect(containerAdd(containerNew('d64'), 'd64', [got]).not).toEqual(['"GAMES" is a sub-directory: only a 1581 disk (.d81) has them']);
    expect(containerAdd(containerNew('tap'), 'tap', [got]).not).toEqual(['"GAMES" is a sub-directory: only a 1581 disk (.d81) has them']);
  });

  it('is made of a folder\'s files, as many tracks as they take', () => {
    const f: C64File = { name: 'stuff', type: 'CBM', data: new Uint8Array(0), dir: { files: [prg('a', 254 * 100), { name: 'sub', type: 'CBM', data: new Uint8Array(0), dir: { files: [prg('b', 10)] } }] } };
    const r = containerAdd(containerNew('d81'), 'd81', [f]);
    expect(r.did).toEqual(['STUFF added, a sub-directory of 7 tracks with 2 files']);
    expect(hostFileName(containerList(r.bytes, 'd81').items[0])).toBe('STUFF');
  });

  it('says what of it cannot be read', () => {
    const b = made(), d = new DiskEdit(b).dirAt(71)!, f = d.files[0];
    d.sector(f.track, f.sector)[0] = 99;
    const got = containerTake(b, 'd81', 0);
    expect([got.lost, got.file.dir!.files.length]).toEqual([[expect.stringMatching(/^GAMES \/ "FIRST" cannot be read: .*track 99/)], 5]);
  });
});

describe('a GEOS file', () => {
  it('keeps its info block and its records through validate, gives them back, and is not copied in part', () => {
    const d = DiskEdit.format('d81', 'geos', '01'), free = d.free;
    const e = d.add('note', bytes(200, 1), 'USR'), info = d.add('info', bytes(254, 2)), one = d.add('one', bytes(600, 3));
    const i = d.sector(info.track, info.sector), index = d.sector(e.track, e.sector), b = d.bytes;
    i.set([0, 0xff, 3, 21, 0xbf]);
    index.fill(0); index.set([0, 0xff, one.track, one.sector, 0, 0xff]);
    b[e.at + 21] = info.track; b[e.at + 22] = info.sector; b[e.at + 23] = 1; b[e.at + 24] = 7;
    b[info.at + 2] = 0; b[one.at + 2] = 0;
    expect(d.geosOf(d.files[0])).toBe('vlir');
    expect(d.validate()).toEqual([]);
    expect(d.free).toBe(free - 5);
    expect(containerList(b, 'd81').items[0]).toMatchObject({ readable: false, geos: 'vlir' });
    expect(() => containerRead(b, 'd81', 0)).toThrow(/GEOS file of records/);
    d.removeEntry(d.files[0]);
    expect(d.free).toBe(free);
  });
});

describe('an image of more than 80 tracks', () => {
  it.each([[81, 829440], [81, 832680], [82, 839680], [82, 842960], [83, 849920], [83, 853240]])('of %i tracks (%i bytes) is a D81, written on the 80 its BAM has', (tracks, size) => {
    const b = new Uint8Array(size);
    b.set(containerNew('d81', 'long', '01'));
    expect([containerKindOf(b), new DiskEdit(b).tracks]).toEqual(['d81', tracks]);
    const r = containerAdd(b, 'd81', [prg('a', 1000)]);
    expect([r.bytes.length, containerList(r.bytes, 'd81').free, containerRead(r.bytes, 'd81', 0).data]).toEqual([size, 3156, bytes(1000, 1)]);
    expect(containerMakeDir(b, 'd81', 'x', 3).track).toBe(78);
  });
});
