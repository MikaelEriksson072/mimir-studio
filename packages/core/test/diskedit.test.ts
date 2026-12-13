/* Disk images made and changed (c64/diskedit.ts): a D64, a D71 and a D81 formatted, files added, removed and renamed,
 * the BAM validated, the directory's entries put in another order; the images compared with those VICE's c1541 makes
 * of the same files, when it is there (also files that go on over many tracks and fill the disk). */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiskEdit, diskKindOf, parseD64, readD64File } from '../src';

const C1541 = 'C:/C64/VICE/GTK3VICE-3.10-win64/bin/c1541.exe';
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed * 13 + (i >> 8)) & 0xff);
const A = bytes(3000, 1), B = bytes(700, 2), C = bytes(254, 3), D = bytes(1, 4);

describe.each(['d64', 'd81'] as const)('a %s made and changed', kind => {
  it('is formatted empty, with its name and ID', () => {
    const d = DiskEdit.format(kind, 'test disk', 'ab');
    expect([d.kind, d.name, d.id, d.dosType, d.tracks, d.files, d.free, diskKindOf(d.bytes)]).toEqual(kind === 'd64' ? ['d64', 'TEST DISK', 'AB', '2A', 35, [], 664, 'd64'] : ['d81', 'TEST DISK', 'AB', '3D', 80, [], 3160, 'd81']);
    expect(d.isFree(1, 0)).toBe(true);
    expect(d.isFree(d.dirTrack, 0)).toBe(false);
    expect(() => d.sector(kind === 'd64' ? 36 : 81, 0)).toThrow(/there is no track/);
    expect(() => d.sector(1, kind === 'd64' ? 21 : 40)).toThrow(/there is no track 1 sector/);
  });

  it('adds files, reads them back, removes and renames them', () => {
    const d = DiskEdit.format(kind, 'work', '01'), free = d.free;
    const a = d.add('first', A), b = d.add('second', B, 'SEQ');
    d.add('exact', C); d.add('one', D, 'USR');
    expect([a.name, a.type, a.blocks, a.closed, b.type, b.blocks]).toEqual(['FIRST', 'PRG', 12, true, 'SEQ', 3]);
    expect(d.files.map(f => `${f.name}:${f.type}:${f.blocks}`)).toEqual(['FIRST:PRG:12', 'SECOND:SEQ:3', 'EXACT:PRG:1', 'ONE:USR:1']);
    expect(d.free).toBe(free - 17);
    for (const [n, x] of [['first', A], ['SECOND', B], ['exact', C], ['one', D]] as const) expect(d.read(n)).toEqual(x);
    expect(d.chain(a)).toHaveLength(12);
    expect(d.chain(a)[0]).toEqual(kind === 'd64' ? [17, 0] : [39, 0]);
    expect(d.chain(a)[1]).toEqual(kind === 'd64' ? [17, 10] : [39, 1]);
    // what cannot be added
    expect(() => d.add('first', A)).toThrow('add: "first" is on the disk already');
    expect(() => d.add('a name that is too long', A)).toThrow(/1 to 16 characters/);
    expect(() => d.add('rel', A, 'REL')).toThrow(/a REL file is not made here/);
    expect(() => d.add('big', new Uint8Array(900 * 1024))).toThrow(/needs \d+ blocks and the disk has \d+ free/);
    expect(d.free).toBe(free - 17);
    // removed: its sectors are free again, and the next file takes its place in the directory
    d.remove('first');
    expect(d.free).toBe(free - 5);
    expect(d.find('first')).toBeNull();
    d.rename('second', 'the second');
    d.setFile('the second', { locked: true, type: 'PRG' });
    d.add('third', A);
    expect(d.files.map(f => `${f.name}:${f.type}${f.locked ? '<' : ''}`)).toEqual(['THIRD:PRG', 'THE SECOND:PRG<', 'EXACT:PRG', 'ONE:USR']);
    expect(d.read('third')).toEqual(A);
    expect(() => d.rename('one', 'exact')).toThrow('rename: "exact" is on the disk already');
    expect(() => d.read('nothing')).toThrow('read: no file "nothing" on the disk');
    expect(d.validate()).toEqual([]);
  });

  it('takes more directory sectors as the files need them, and says when the disk is full', () => {
    const d = DiskEdit.format(kind, 'many', '01');
    for (let i = 0; i < 20; i++) d.add(`file ${i}`, bytes(10, i));
    expect(d.files).toHaveLength(20);
    expect(d.files[19].name).toBe('FILE 19');
    expect(d.read('file 17')).toEqual(bytes(10, 17));
    expect(d.validate()).toEqual([]);
    const full = DiskEdit.format(kind, 'full', '01');
    full.add('all', new Uint8Array(full.free * 254));
    expect(full.free).toBe(0);
    expect(() => full.add('more', D)).toThrow('add: "more" needs 1 block and the disk has 0 free');
    expect(full.read('all')).toHaveLength((kind === 'd64' ? 664 : 3160) * 254);
  });

  it('validates: the BAM worked out again from the files', () => {
    const d = DiskEdit.format(kind, 'check', '01');
    d.add('keep', A); d.add('open', B);
    const free = d.free;
    d.allocate(1, 5); d.allocate(2, 6);
    const k = d.find('keep')!, [t, s] = d.chain(k)[3];
    d.release(t, s);
    d.setFile('open', { closed: false });
    const p = d.validate();
    expect(p).toEqual(['"OPEN" was never closed: taken out of the directory', '5 sectors were taken in the BAM and no file has them: free again', '1 sector of the files was free in the BAM: taken']);
    expect(d.free).toBe(free + 3);
    expect(d.files.map(f => f.name)).toEqual(['KEEP']);
    expect(d.validate()).toEqual([]);
  });

  it.runIf(existsSync(C1541))('makes the image c1541 makes of the same files, byte for byte, and c1541 reads its files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mimir-disk-'));
    const c = (...args: string[]) => execFileSync(C1541, args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    writeFileSync(join(dir, 'a.bin'), A); writeFileSync(join(dir, 'b.bin'), B); writeFileSync(join(dir, 'c.bin'), C);
    c('-format', 'test disk,ab', kind, `ref.${kind}`);
    const mine = DiskEdit.format(kind, 'test disk', 'ab');
    expect(Buffer.from(mine.bytes).equals(readFileSync(join(dir, `ref.${kind}`)))).toBe(true);
    c(`ref.${kind}`, '-write', 'a.bin', 'first', '-write', 'b.bin', 'second', '-write', 'c.bin', 'exact');
    mine.add('first', A); mine.add('second', B); mine.add('exact', C);
    const ref = new Uint8Array(readFileSync(join(dir, `ref.${kind}`)));
    // (the bytes after a file's last one, in its last sector, are whatever c1541 had there: zero here)
    const tail = new Uint8Array(ref.length);
    for (const f of mine.files) { const [lt, ls] = mine.chain(f).pop()!, o = mine.offset(lt, ls); tail.fill(1, o + mine.bytes[o + 1] + 1, o + 256); }
    const diff: number[] = [];
    for (let i = 0; i < ref.length && diff.length < 12; i++) if (ref[i] !== mine.bytes[i] && !tail[i]) diff.push(i);
    expect(diff).toEqual([]);
    // and the other way: c1541 lists and reads what was made here, after changes c1541 was not asked to make
    mine.remove('second'); mine.add('later', B, 'SEQ'); mine.rename('exact', 'renamed');
    writeFileSync(join(dir, `mine.${kind}`), mine.bytes);
    const list = c(`mine.${kind}`, '-list');
    expect(list).toMatch(/"first" +prg/);
    expect(list).toMatch(/"later" +seq/);
    expect(list).toMatch(/"renamed" +prg/);
    expect(list).toContain(`${mine.free} blocks free`);
    c(`mine.${kind}`, '-read', 'later,s', 'later.out');
    expect(new Uint8Array(readFileSync(join(dir, 'later.out')))).toEqual(B);
    c(`mine.${kind}`, '-validate');
    expect(Buffer.from(mine.bytes).equals(readFileSync(join(dir, `mine.${kind}`)))).toBe(true);
  });
});

describe('a D64 read by the readers the rest of Mimir uses', () => {
  it('has the directory and the files parseD64 and readD64File give', () => {
    const d = DiskEdit.format('d64', 'mimir', 'mi');
    d.add('first', A); d.add('second', B, 'SEQ');
    const img = parseD64(d.bytes);
    expect([img.name, img.id, img.dosType, img.tracks, img.freeBlocks, img.files.map(f => `${f.name}:${f.type}:${f.blocks}`)]).toEqual(['MIMIR', 'MI', '2A', 35, 649, ['FIRST:PRG:12', 'SECOND:SEQ:3']]);
    expect(readD64File(d.bytes, img.files[0])).toEqual(A);
    // a 40-track image is read, and written on its first 35 tracks
    const big = new Uint8Array(196608);
    big.set(d.bytes);
    const e = new DiskEdit(big);
    expect([e.tracks, e.free, e.files.length]).toEqual([40, 649, 2]);
    e.add('third', C);
    expect(e.read('third')).toEqual(C);
    expect(e.sector(40, 16)).toHaveLength(256);
    expect(() => new DiskEdit(new Uint8Array(1000))).toThrow(/not a \.d64, \.d71 or \.d81 disk image: 1000 bytes/);
  });
});

describe('a d71 made and changed', () => {
  it('is formatted with both sides in its BAM, track 53 taken whole', () => {
    const d = DiskEdit.format('d71', 'two sides', '71');
    expect([d.kind, d.name, d.id, d.dosType, d.tracks, d.free, diskKindOf(d.bytes), d.bytes.length]).toEqual(['d71', 'TWO SIDES', '71', '2A', 70, 1328, 'd71', 349696]);
    expect([d.sectorsOn(1), d.sectorsOn(35), d.sectorsOn(36), d.sectorsOn(53), d.sectorsOn(70)]).toEqual([21, 17, 21, 19, 17]);
    expect([d.isFree(36, 0), d.isFree(70, 16), d.isFree(53, 0), d.isFree(53, 18), d.freeOn(53), d.freeOn(36)]).toEqual([true, true, false, false, 0, 21]);
    expect(d.sector(18, 0)[3]).toBe(0x80);
    expect(() => d.sector(71, 0)).toThrow(/there is no track 71/);
  });

  it('adds, reads, removes and validates files on both sides', () => {
    const d = DiskEdit.format('d71', 'work', '01');
    const big = bytes(200000, 9);
    d.add('first', A); d.add('big', big); d.add('second', B, 'SEQ');
    expect(d.files.map(f => `${f.name}:${f.type}:${f.blocks}`)).toEqual(['FIRST:PRG:12', 'BIG:PRG:788', 'SECOND:SEQ:3']);
    expect(d.free).toBe(1328 - 803);
    expect(d.read('big')).toEqual(big);
    // the big one goes on from track 17 down to 1, then from 19 up, and over to the other side
    const tracks = [...new Set(d.chain(d.find('big')!).map(([t]) => t))];
    expect([tracks[0], tracks[16], tracks[17], tracks.includes(18), tracks.includes(53), Math.max(...tracks) > 35]).toEqual([17, 1, 19, false, false, true]);
    expect(d.validate()).toEqual([]);
    d.remove('big');
    expect(d.free).toBe(1328 - 15);
    expect(d.validate()).toEqual([]);
    const full = DiskEdit.format('d71', 'full', '01');
    full.add('all', new Uint8Array(1328 * 254));
    expect(full.free).toBe(0);
    expect(full.validate()).toEqual([]);
  });
});

describe.each(['d64', 'd71', 'd81'] as const)('a %s filled with files that go on over many tracks', kind => {
  it.runIf(existsSync(C1541))('has every file in the sectors c1541 puts it in', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mimir-disk-'));
    const c = (...args: string[]) => execFileSync(C1541, args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const big = bytes(kind === 'd64' ? 60000 : 170000, 5), big2 = bytes(kind === 'd64' ? 95000 : 150000, 6);
    writeFileSync(join(dir, 'a.bin'), A); writeFileSync(join(dir, 'b.bin'), B); writeFileSync(join(dir, 'big.bin'), big); writeFileSync(join(dir, 'big2.bin'), big2);
    c('-format', 'work,01', kind, `ref.${kind}`, '-write', 'a.bin', 'first', '-write', 'big.bin', 'big', '-write', 'big2.bin', 'big2', '-write', 'b.bin', 'last');
    const mine = DiskEdit.format(kind, 'work', '01');
    mine.add('first', A); mine.add('big', big); mine.add('big2', big2); mine.add('last', B);
    const ref = new DiskEdit(new Uint8Array(readFileSync(join(dir, `ref.${kind}`))));
    expect(mine.files.map(f => f.name)).toEqual(ref.files.map(f => f.name));
    for (const [i, f] of ref.files.entries()) expect(mine.chain(mine.files[i]).join(' ')).toBe(ref.chain(f).join(' '));
    expect(mine.free).toBe(ref.free);
    // the same but the bytes after each file's last one, which c1541 leaves as they were in its buffer
    const tail = new Uint8Array(ref.bytes.length);
    for (const f of mine.files) { const [lt, ls] = mine.chain(f).pop()!, o = mine.offset(lt, ls); tail.fill(1, o + mine.bytes[o + 1] + 1, o + 256); }
    const diff: number[] = [];
    for (let i = 0; i < ref.bytes.length && diff.length < 12; i++) if (ref.bytes[i] !== mine.bytes[i] && !tail[i]) diff.push(i);
    expect(diff).toEqual([]);
  });
});

describe.each(['d64', 'd71', 'd81'] as const)('the directory of a %s as it is written', kind => {
  it('has its entries put in another order, lines with no file put in between, and names of any bytes', () => {
    const d = DiskEdit.format(kind, 'art', '01');
    d.add('first', A); d.add('second', B); d.add('third', C);
    const rows = d.dirRows;
    expect(rows.map(r => r.length)).toEqual([30, 30, 30]);
    expect([rows[0][0], rows[0][28], String.fromCharCode(...rows[0].subarray(3, 8))]).toEqual([0x82, 12, 'FIRST']);
    // a line of no file (a closed DEL of no blocks) first, the files the other way round, a line between them
    const line = new Uint8Array(30);
    line[0] = 0x80; line.fill(0xc0, 3, 19);
    d.setDirRows([line, rows[2], rows[1], line, rows[0]]);
    expect(d.files.map(f => `${f.name}:${f.type}:${f.blocks}:${f.track}`).map(s => s.replace(/:\d+$/, ''))).toEqual(['················:DEL:0', 'THIRD:PRG:1', 'SECOND:PRG:3', '················:DEL:0', 'FIRST:PRG:12']);
    expect(d.read('first')).toEqual(A);
    expect(d.readEntry(d.files[2])).toEqual(B);
    // validate leaves the lines and their blocks alone, and the BAM was right
    const shown = d.dirRows[0].slice();
    shown[28] = 99;
    d.setDirRows([shown, ...d.dirRows.slice(1)]);
    expect(d.validate()).toEqual([]);
    expect(d.files[0].blocks).toBe(99);
    // one of two files with the same name is read and removed by its entry
    const twice = d.files[3];
    d.removeEntry(twice);
    expect(d.files.map(f => f.name)).toEqual(['················', 'THIRD', 'SECOND', 'FIRST']);
    // a name's 16 bytes as they are, and a file added with such a name
    const raw = Uint8Array.from([0x12, 0x05, 0x41, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0]);
    d.renameRaw(d.files[1], raw);
    expect(d.files[1].raw).toEqual(raw);
    expect(() => d.add('x', D, 'PRG', raw)).toThrow(/is on the disk already/);
    raw[0] = 0x13;
    expect(d.add('x', D, 'PRG', raw).raw).toEqual(raw);
    expect(d.validate()).toEqual([]);
  });

  it('takes more sectors of the directory\'s track as the entries need them, and says when there is no room', () => {
    const d = DiskEdit.format(kind, 'many', '01'), free = d.free;
    const line = (n: number) => { const r = new Uint8Array(30); r[0] = 0x80; r.fill(0xa0, 3, 19); r[3] = 0x30 + (n % 10); r[28] = n & 255; return r; };
    expect(d.dirRoom).toBe(kind === 'd81' ? 296 : 144);
    d.setDirRows(Array.from({ length: 30 }, (_, i) => line(i)));
    expect(d.files).toHaveLength(30);
    expect(d.files[29].blocks).toBe(29);
    // (the directory's track is not counted in the blocks free)
    expect(d.free).toBe(free);
    expect(d.validate()).toEqual([]);
    d.setDirRows(Array.from({ length: d.dirRoom }, (_, i) => line(i)));
    expect(d.files).toHaveLength(d.dirRoom);
    expect(() => d.setDirRows(Array.from({ length: d.dirRoom + 1 }, (_, i) => line(i)))).toThrow(/has room for/);
    expect(() => d.setDirRows([new Uint8Array(29)])).toThrow(/30 bytes/);
    d.setDirRows([line(1)]);
    expect(d.files).toHaveLength(1);
  });
});

describe('a 1581 disk\'s sub-directories', () => {
  it('makes one on whole free tracks, as a partition with its own header, BAM and directory', () => {
    const d = DiskEdit.format('d81', 'root', 'r1');
    d.add('first', A);
    const free = d.free, e = d.makeDir('games', 10);
    expect([e.type, e.track, e.sector, e.blocks, e.closed]).toEqual(['CBM', 71, 0, 400, true]);
    expect(d.free).toBe(free - 400);
    expect(d.dirOf(e)).toEqual({ track: 71, tracks: 10 });
    const s = d.dir(e);
    // (its blocks free are its tracks but the first, which is its directory's: as the disk's own count leaves out track 40)
    expect([s.name, s.id, s.dosType, s.free, s.room, s.dirTrack, s.part, s.files]).toEqual(['GAMES', 'R1', '3D', 360, 360, 71, { track: 71, tracks: 10 }, []]);
    expect([...s.sector(71, 0).subarray(0, 3)], 'the header leads to the directory').toEqual([71, 3, 0x44]);
    expect([...s.sector(71, 1).subarray(0, 4)], 'the BAM\'s first sector').toEqual([71, 2, 0x44, 0xbb]);
    expect([s.isFree(71, 3), s.isFree(71, 4), s.isFree(72, 0), s.isFree(70, 0), s.isFree(1, 0)], 'only its own tracks are free to take').toEqual([false, true, true, false, false]);
    // files go into it, on its own tracks, and the disk's own directory does not see them
    s.add('inside', bytes(60000, 7)); s.add('more', B, 'SEQ');
    expect(s.files.map(f => `${f.name} ${f.type} ${f.blocks}`)).toEqual(['INSIDE PRG 237', 'MORE SEQ 3']);
    expect(s.read('inside')).toEqual(bytes(60000, 7));
    expect(s.files.flatMap(f => s.chain(f)).every(([t]) => t >= 72 && t <= 80)).toBe(true);
    expect([s.free, d.free, d.files.map(f => f.name)]).toEqual([120, free - 400, ['FIRST', 'GAMES']]);
    expect(() => s.add('too big', bytes(254 * 121, 1))).toThrow(/needs 121 blocks and the disk has 120 free/);
    expect([s.validate(), d.validate()]).toEqual([[], []]);
    expect([s.free, d.free]).toEqual([120, free - 400]);
    // the same image seen again: the sub-directory is found by its entry, and by its first track
    const again = new DiskEdit(d.bytes.slice());
    expect(again.dir(again.find('games')!).files.map(f => f.name)).toEqual(['INSIDE', 'MORE']);
    expect(again.dirAt(71)?.name).toBe('GAMES');
    expect([again.dirAt(72), again.dirAt(40)]).toEqual([null, null]);
  });

  it('has sub-directories inside one, and gives a removed one\'s tracks back', () => {
    const d = DiskEdit.format('d81', 'root', 'r1');
    const outer = d.dir(d.makeDir('outer', 20));
    expect(outer.part).toEqual({ track: 61, tracks: 20 });
    const inner = outer.dir(outer.makeDir('inner', 3));
    expect([inner.part, inner.free, outer.free]).toEqual([{ track: 78, tracks: 3 }, 80, 19 * 40 - 120]);
    inner.add('deep', C);
    expect(d.dirAt(78)?.files.map(f => f.name)).toEqual(['DEEP']);
    expect(d.dirAt(61)?.files.map(f => `${f.name} ${f.type}`)).toEqual(['INNER CBM']);
    expect([d.validate(), outer.validate(), inner.validate()]).toEqual([[], [], []]);
    // (the directory's own track is never part of one: the outer one has 19 tracks to give, of which 3 are taken)
    expect(outer.freeTracks).toEqual([62, 16]);
    expect(() => outer.makeDir('more', 17)).toThrow(/no 17 whole tracks next to each other are free \(the longest free run is 16 tracks: 640 blocks\)/);
    outer.removeEntry(outer.find('inner')!);
    expect([outer.free, outer.files, outer.freeTracks]).toEqual([19 * 40, [], [62, 19]]);
    const free = d.free;
    d.removeEntry(d.find('outer')!);
    expect([d.free, d.files]).toEqual([free + 800, []]);
  });

  it('says what cannot be one', () => {
    const d = DiskEdit.format('d81', 'root', 'r1');
    expect(() => d.makeDir('x', 2)).toThrow(/3 tracks \(120 blocks\) or more/);
    expect(() => d.makeDir('seventeen letters', 3)).toThrow(/1 to 16 characters/);
    expect(() => DiskEdit.format('d64').makeDir('x', 3)).toThrow(/only a 1581 disk/);
    d.makeDir('one', 3);
    expect(() => d.makeDir('one', 3)).toThrow(/is on the disk already/);
    // the disk's own tracks on each side of track 40: 39 below, 37 left above
    expect(d.freeTracks).toEqual([1, 39]);
    expect(() => d.makeDir('wide', 40)).toThrow(/the longest free run is 39 tracks/);
    // a partition that was never formatted as one is a partition like any other, and a file is none
    const e = d.find('one')!;
    d.sector(e.track, 0).fill(0, 0, 3);
    expect(d.dirOf(d.find('one')!)).toBeNull();
    expect(() => d.dir(d.find('one')!)).toThrow(/the partition is not formatted as one/);
    const f = d.add('file', A);
    expect(d.dirOf(f)).toBeNull();
    expect(() => d.dir(f)).toThrow(/"FILE" is not a sub-directory$/);
  });

  it.runIf(existsSync(C1541))('is the sub-directory VICE formats, and has every file in the sectors c1541 puts it in', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mimir-disk-'));
    const c = (...args: string[]) => execFileSync(C1541, args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/\x1b\[[0-9;]*m/g, '');
    const big = bytes(60000, 5), big2 = bytes(40000, 6);
    writeFileSync(join(dir, 'a.bin'), A); writeFileSync(join(dir, 'b.bin'), B); writeFileSync(join(dir, 'big.bin'), big); writeFileSync(join(dir, 'big2.bin'), big2);
    const mine = DiskEdit.format('d81', 'work', '01');
    mine.add('first', A);
    const sub = mine.dir(mine.makeDir('sub', 12));
    // the partition formatted again by VICE's drive (N in the selected partition): the same bytes
    writeFileSync(join(dir, 'ref.d81'), mine.bytes);
    expect(c('-attach', 'ref.d81', '-@', '/0:sub', '-@', 'n0:sub,01')).toMatch(/SELECTED PARTITION,\s*69,\s*80/);
    expect(Buffer.from(readFileSync(join(dir, 'ref.d81'))).equals(Buffer.from(mine.bytes))).toBe(true);
    // files written there by c1541, and here: the same sectors, the same blocks free, the same after its validate
    const out = c('-attach', 'ref.d81', '-@', '/0:sub', '-write', 'a.bin', 'first', '-write', 'big.bin', 'big', '-write', 'big2.bin', 'big2', '-write', 'b.bin', 'last', '-validate', '-dir');
    sub.add('first', A); sub.add('big', big); sub.add('big2', big2); sub.add('last', B);
    expect(out).toContain(`${sub.free} blocks free.`);
    const ref = new DiskEdit(new Uint8Array(readFileSync(join(dir, 'ref.d81')))), rsub = ref.dir(ref.find('sub')!);
    expect(rsub.files.map(f => f.name)).toEqual(['FIRST', 'BIG', 'BIG2', 'LAST']);
    for (const [i, f] of rsub.files.entries()) expect(sub.chain(sub.files[i]).join(' ')).toBe(rsub.chain(f).join(' '));
    expect([rsub.free, ref.free]).toEqual([sub.free, mine.free]);
    for (const s of [0, 1, 2]) expect([...rsub.sector(69, s)], `track 69 sector ${s}`).toEqual([...sub.sector(69, s)]);
    for (const s of [1, 2]) expect([...ref.sector(40, s)], `the disk's own BAM, sector ${s}`).toEqual([...mine.sector(40, s)]);
    // and c1541 reads what was added here to its own image's sub-directory
    rsub.add('mine', C);
    writeFileSync(join(dir, 'ref.d81'), ref.bytes);
    c('-attach', 'ref.d81', '-@', '/0:sub', '-read', 'mine', 'mine.bin');
    expect(new Uint8Array(readFileSync(join(dir, 'mine.bin')))).toEqual(C);
  });
});
