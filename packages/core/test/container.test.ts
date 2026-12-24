/* What holds C64 files, for the file manager (c64/container.ts, lnx.ts, pc64.ts, dirart.ts; spec 13.5u): every kind
 * listed, read and changed the same way; Lynx archives and PC64 files read and written; a file between a container
 * and a PC's folder; the directory as a picture. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  c64FileOfHost, containerAdd, containerCopies, containerMakeDir, containerKindOf, containerKindOfName, containerList, containerNew, containerRead, containerRemove, containerRename,
  containerSame, DIR_ART_LINES, dirArtBytes, dirArtCode, dirArtDrawn, dirArtEnd, dirArtIsLine, dirArtKept, dirArtLine, dirArtLines, dirArtLost, dirArtNameCodes, dirArtRow, dirArtScreen, dirArtSpaced, dirArtText, dirArtTwin, DiskEdit,
  hostCopyName, hostFileBytes, hostFileName, isLnx, isPc64, lnxFileBytes, makeLnx, makePc64, makeTap, openDisk, parseD64, pc64Name, pc64TypeOf, readLnx, readPc64,
  readT64, readTape, screenRowText, type C64File, type ContainerKind,
} from '../src';

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed * 13 + (i >> 8)) & 0xff);
/** a program of `n` bytes that loads at `load` */
const prg = (load: number, n: number, seed: number): Uint8Array => { const b = bytes(n + 2, seed); b[0] = load & 255; b[1] = load >> 8; return b; };
const A = prg(0x0801, 3000, 1), B = prg(0xc000, 700, 2), TEXT = bytes(300, 3);
const file = (name: string, data: Uint8Array, type: C64File['type'] = 'PRG'): C64File => ({ name, type, data });

describe('what a file holds, by its name and by its bytes', () => {
  it('knows the kinds', () => {
    expect(['game.d64', 'A.D71', 'x.d81', 'p.g64', 't.T64', 'tape.tap', 'pack.lnx', 'game.prg', 'd64', 'a.d64.bak'].map(containerKindOfName)).toEqual(['d64', 'd71', 'd81', 'g64', 't64', 'tap', 'lnx', null, null, null]);
    for (const kind of ['d64', 'd71', 'd81', 't64', 'tap', 'lnx'] as const) expect(containerKindOf(containerNew(kind, 'new', 'ab'))).toBe(kind);
    expect(containerKindOf(A)).toBeNull();
  });
});

describe.each(['d64', 'd71', 'd81', 't64', 'tap', 'lnx'] as const)('a new %s', kind => {
  const disk = kind === 'd64' || kind === 'd71' || kind === 'd81';
  it('is empty, takes files, gives them back, renames and removes them', () => {
    let b = containerNew(kind, 'my disk', 'ab');
    const empty = containerList(b, kind);
    expect([empty.items, empty.writable, empty.why, empty.directory]).toEqual([[], true, null, disk]);
    if (disk) expect([empty.title, empty.id, empty.free, empty.blocks]).toEqual(['MY DISK', 'AB 2A'.replace('2A', kind === 'd81' ? '3D' : '2A'), empty.blocks, kind === 'd64' ? 664 : kind === 'd71' ? 1328 : 3160]);
    if (kind === 't64') expect(empty.title).toBe('MY DISK');

    const add = containerAdd(b, kind, [file('first', A), file('second', B), file('notes', TEXT, 'SEQ')]);
    b = add.bytes;
    if (kind === 't64' || kind === 'tap') {
      // a tape and a tape archive take programs
      expect(add.not).toEqual([`"notes" is a SEQ file: a ${kind.toUpperCase()} takes programs`]);
      expect(add.did).toEqual(['FIRST added', 'SECOND added']);
    } else {
      expect(add.not).toEqual([]);
      expect(add.did).toEqual(['FIRST added, 12 blocks', 'SECOND added, 3 blocks', 'NOTES added, 2 blocks']);
    }
    const list = containerList(b, kind);
    expect(list.items.map(i => `${i.id} ${i.name} ${i.type} ${i.size} ${i.load?.toString(16) ?? '-'} ${i.readable}`)).toEqual([
      '0 FIRST PRG 3002 801 true', '1 SECOND PRG 702 c000 true', ...(kind === 't64' || kind === 'tap' ? [] : ['2 NOTES SEQ 300 - true']),
    ]);
    if (disk) expect(list.free).toBe(list.blocks! - 17);
    expect(containerKindOf(b)).toBe(kind);
    const got = containerRead(b, kind, 1);
    expect([got.name, got.type, got.data]).toEqual(['SECOND', 'PRG', B]);
    expect(containerRead(b, kind, 0).data).toEqual(A);
    if (list.items[2]) expect([containerRead(b, kind, 2).type, containerRead(b, kind, 2).data]).toEqual(['SEQ', TEXT]);
    expect(() => containerRead(b, kind, 9)).toThrow(/there is no file 10 in it/);

    // a name that is there: not added, or it takes the other's place
    expect(containerSame(list, { name: 'second' }).map(i => i.id)).toEqual([1]);
    expect(containerSame(list, { name: 'other' })).toEqual([]);
    const again = containerAdd(b, kind, [file('SECOND', A)]);
    expect([again.did, again.not, again.bytes === b]).toEqual([[], ['"SECOND" is there already'], true]);
    const over = containerAdd(b, kind, [file('second', A)], true);
    expect(over.did[0]).toMatch(/^SECOND replaced/);
    expect(containerList(over.bytes, kind).items.filter(i => i.name === 'SECOND').map(i => i.size)).toEqual([3002]);

    // renamed, and removed
    b = containerRename(b, kind, 1, 'the other one');
    expect(containerList(b, kind).items[1].name).toBe('THE OTHER ONE');
    expect(containerRead(b, kind, 1).data).toEqual(B);
    expect(() => containerRename(b, kind, 1, 'a name that is too long')).toThrow(/1 to 16 characters/);
    const less = containerRemove(b, kind, [0]);
    expect(less.did).toEqual(['FIRST removed']);
    expect(containerList(less.bytes, kind).items.map(i => i.name)).toEqual(['THE OTHER ONE', ...(kind === 't64' || kind === 'tap' ? [] : ['NOTES'])]);
    if (disk) expect(containerList(less.bytes, kind).free).toBe(list.free! + 12);
  });
});

describe('a disk image', () => {
  it('keeps a name\'s bytes from disk to disk, and has two files of one name apart', () => {
    const raw = Uint8Array.from([0x12, 0xc1, 0xc2, 0x92, 0x41, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0]);
    let b = containerAdd(containerNew('d64'), 'd64', [{ name: '??', raw, type: 'PRG', data: A }]).bytes;
    expect(containerList(b, 'd64').items[0].raw).toEqual(raw);
    const moved = containerAdd(containerNew('d81'), 'd81', [containerRead(b, 'd64', 0)]);
    expect(containerList(moved.bytes, 'd81').items[0].raw).toEqual(raw);
    // lines of directory art: entries of one name, each its own
    const { disk, done } = openDisk(b);
    const line = dirArtBytes(dirArtLine(DIR_ART_LINES[0].raw));
    disk.setDirRows([line, ...disk.dirRows, line]);
    b = done();
    const list = containerList(b, 'd64');
    expect(list.items.map(i => `${i.type} ${i.size} ${i.readable}`)).toEqual(['DEL 0 true', 'PRG 3002 true', 'DEL 0 true']);
    expect(containerRead(b, 'd64', 1).data).toEqual(A);
    expect(containerList(containerRemove(b, 'd64', [0]).bytes, 'd64').items.map(i => i.type)).toEqual(['PRG', 'DEL']);
  });

  it('says what does not fit and adds the rest', () => {
    const r = containerAdd(containerNew('d64'), 'd64', [file('big', new Uint8Array(200000)), file('small', B), file('a name far too long!', B)]);
    expect(r.did).toEqual(['SMALL added, 3 blocks']);
    expect(r.not).toEqual(['"big" needs 788 blocks and the disk has 664 free', 'a file\'s name is 1 to 16 characters ("a name far too long!" is 20)']);
  });

  const g64 = fileURLToPath(new URL('../../../fixtures/d64/keytrack-demo.g64', import.meta.url));
  it('changes a G64 through its sectors, the rest of its tracks as they were', () => {
    const img = new Uint8Array(readFileSync(g64));
    const before = containerList(img, 'g64');
    expect(before.kind).toBe('g64');
    const added = containerAdd(img, 'g64', [file('mimir test', B)]);
    expect([added.did, added.not]).toEqual([['MIMIR TEST added, 3 blocks'], []]);
    expect(added.bytes.length).toBe(img.length);
    expect(containerKindOf(added.bytes)).toBe('g64');
    const after = containerList(added.bytes, 'g64');
    expect(after.items.length).toBe(before.items.length + 1);
    expect(containerRead(added.bytes, 'g64', after.items.length - 1).data).toEqual(B);
    expect(parseD64(added.bytes).files.at(-1)!.name).toBe('MIMIR TEST');
  });
});

describe('a 1581 disk image\'s sub-directories', () => {
  it('are made, listed as what is gone into, and take, give, rename and lose files as the disk itself', () => {
    let b = containerNew('d81', 'big', 'ab');
    b = containerAdd(b, 'd81', [file('root file', A)]).bytes;
    expect(containerList(b, 'd81').dirs, 'tracks 41-80: the file is on track 39').toEqual({ most: 40, run: 1600 });
    const made = containerMakeDir(b, 'd81', 'games', 10);
    b = made.bytes;
    expect([made.track, made.name]).toEqual([71, 'GAMES']);
    const root = containerList(b, 'd81'), sub = root.items[1];
    expect([sub.name, sub.type, sub.blocks, sub.dir, sub.readable, sub.note]).toEqual(['GAMES', 'CBM', 400, { track: 71, tracks: 10 }, false, 'a sub-directory: tracks 71-80, 360 blocks for files']);
    expect([root.free, root.sub, root.dirs]).toEqual([3160 - 12 - 400, undefined, { most: 38, run: 1520 }]);
    expect(() => containerRead(b, 'd81', 1)).toThrow(/"GAMES" is a sub-directory: go into it and copy its files/);
    // in it: by the track it starts at
    const empty = containerList(b, 'd81', 71);
    expect([empty.what, empty.title, empty.id, empty.free, empty.blocks, empty.items, empty.sub, empty.dirs, empty.directory]).toEqual(['a sub-directory of a 1581 disk: tracks 71-80', 'GAMES', 'AB 3D', 360, 360, [], { track: 71, tracks: 10 }, { most: 9, run: 360 }, true]);
    const add = containerAdd(b, 'd81', [file('first', A), file('notes', TEXT, 'SEQ')], false, 71);
    b = add.bytes;
    expect(add.did).toEqual(['FIRST added, 12 blocks', 'NOTES added, 2 blocks']);
    expect(containerList(b, 'd81', 71).items.map(i => `${i.name} ${i.type} ${i.size}`)).toEqual(['FIRST PRG 3002', 'NOTES SEQ 300']);
    expect(containerRead(b, 'd81', 0, 71).data).toEqual(A);
    expect(containerList(b, 'd81').items.map(i => i.name), 'the disk\'s own directory does not have them').toEqual(['ROOT FILE', 'GAMES']);
    b = containerRename(b, 'd81', 1, 'readme', undefined, 71);
    const gone = containerRemove(b, 'd81', [0], 71);
    b = gone.bytes;
    expect([gone.did, containerList(b, 'd81', 71).items.map(i => i.name), containerList(b, 'd81', 71).free]).toEqual([['FIRST removed'], ['README'], 358]);
    // one inside it; a file does not take a sub-directory's place, and the directory is changed there too
    b = containerMakeDir(b, 'd81', 'deep', 3, 71).bytes;
    expect(containerList(b, 'd81', 78).what).toBe('a sub-directory of a 1581 disk: tracks 78-80');
    expect(containerAdd(b, 'd81', [file('deep', A)], true, 71).not).toEqual(['"deep": a sub-directory has that name']);
    const d = openDisk(b, 71);
    d.disk.setDirRows([...d.disk.dirRows].reverse());
    b = d.done();
    // (DEEP took the entry FIRST left empty, before README: now the other way round)
    expect(containerList(b, 'd81', 71).items.map(i => i.name)).toEqual(['README', 'DEEP']);
    // removed with all that is in it
    const all = containerRemove(b, 'd81', [1]);
    expect(all.did).toEqual(['GAMES removed with all that was in it: 400 blocks free again']);
    expect([containerList(all.bytes, 'd81').items.map(i => i.name), containerList(all.bytes, 'd81').free]).toEqual([['ROOT FILE'], 3160 - 12]);
    expect(() => containerList(all.bytes, 'd81', 71)).toThrow(/there is no sub-directory from track 71 on the disk any more/);
  });

  it('are a 1581 disk\'s alone, and say what there is no room for', () => {
    for (const kind of ['d64', 'd71', 't64', 'lnx'] as const) {
      expect(() => containerMakeDir(containerNew(kind), kind, 'x', 3)).toThrow(/Only a 1581 disk \(\.d81\) has sub-directories/);
      expect(containerList(containerNew(kind), kind).dirs).toBeUndefined();
    }
    expect(() => containerList(containerNew('t64'), 't64', 5)).toThrow(/T64 has no sub-directories/);
    const b = containerNew('d81');
    expect(() => containerMakeDir(b, 'd81', 'x', 2)).toThrow(/^A sub-directory is 3 tracks \(120 blocks\) or more/);
    expect(() => containerMakeDir(b, 'd81', 'x', 41)).toThrow(/^No 41 whole tracks next to each other are free \(the longest free run is 40 tracks: 1600 blocks\)/);
  });
});

describe('a tape', () => {
  it('with a turbo loader\'s data, or a file read with errors, is read only: its files are copied out', () => {
    const tap = makeTap({ files: [{ name: 'boot', data: bytes(100, 1), load: 0x0801, basic: true }] });
    // pulses no format reads, after the file
    const more = new Uint8Array(tap.length + 4000);
    more.set(tap);
    for (let i = tap.length; i < more.length; i++) more[i] = i % 3 ? 0x1a : 0x28;
    const size = more.length - 20;
    more[16] = size & 255; more[17] = (size >> 8) & 255; more[18] = (size >> 16) & 255;
    const list = containerList(more, 'tap');
    if (readTape(more).unknown.length) {
      expect(list.writable).toBe(false);
      expect(list.why).toMatch(/^Read only: the tape has data no format here reads/);
      expect(() => containerAdd(more, 'tap', [file('x', A)])).toThrow(/Nothing can be added to this tape/);
      expect(() => containerRemove(more, 'tap', [0])).toThrow(/Nothing can be removed from this tape/);
    }
    expect(containerRead(more, 'tap', 0).data.subarray(2)).toEqual(bytes(100, 1));
  });

  it('made here keeps a BASIC program as one and its end-of-tape marker', () => {
    const tap = makeTap({ files: [{ name: 'boot', data: bytes(100, 1), load: 0x0801, basic: true }], endOfTape: true });
    const b = containerAdd(tap, 'tap', [file('game', A)]).bytes;
    const img = readTape(b);
    expect(img.files.map(f => `${f.name.trim()} ${f.type}`)).toEqual(['BOOT BASIC', 'GAME PRG', '(no name) END']);
    expect(containerList(b, 'tap').items.map(i => `${i.name.trim()} ${i.type} ${i.readable}`)).toEqual(['BOOT PRG true', 'GAME PRG true', '(no name) DATA false']);
  });

  it('archive (T64) keeps its files\' entries when one is added', () => {
    const b = containerAdd(containerNew('t64', 'tape'), 't64', [file('one', A), file('two', B)]).bytes;
    const img = readT64(b);
    expect(img.files.map(f => [f.name, f.load, f.data.length, f.t64!.fileType])).toEqual([['ONE', 0x0801, 3000, 0x82], ['TWO', 0xc000, 700, 0x82]]);
    expect(img.t64!.name).toBe('TAPE');
  });
});

describe('a Lynx archive', () => {
  it('is written as Lynx XV writes it and read back', () => {
    const raw = (s: string) => { const r = new Uint8Array(16).fill(0xa0); r.set([...s].map(c => c.charCodeAt(0))); return r; };
    const lnx = makeLnx([{ raw: raw('FIRST'), type: 'PRG', data: A }, { raw: raw('NOTES'), type: 'SEQ', data: TEXT }, { raw: raw('EXACT'), type: 'USR', data: bytes(254, 9) }]);
    expect(isLnx(lnx)).toBe(true);
    // a PRG at $0801 whose BASIC line says what to do with it, then the directory as text
    expect([lnx[0], lnx[1]]).toEqual([0x01, 0x08]);
    expect(String.fromCharCode(...lnx.subarray(0x38, 0x56))).toBe('USE LYNX TO DISSOLVE THIS FILE');
    expect(String.fromCharCode(...lnx.subarray(0x5e, 0x80))).toBe('\r 1  *LYNX XV  BY WILL CORLEY\r 3 \r');
    const a = readLnx(lnx);
    expect(a.signature).toBe('*LYNX XV  BY WILL CORLEY');
    expect(a.files.map(f => `${f.name} ${f.type} ${f.blocks} ${f.offset} ${f.size}`)).toEqual(['FIRST PRG 12 254 3002', 'NOTES SEQ 2 3302 300', 'EXACT USR 1 3810 254']);
    expect(lnxFileBytes(lnx, a.files[0])).toEqual(A);
    expect(lnxFileBytes(lnx, a.files[2])).toEqual(bytes(254, 9));
    // the last file ends where its bytes do
    expect(lnx.length).toBe(3810 + 254);
    // a directory of many files takes more blocks, and says so in its first line
    const many = makeLnx(Array.from({ length: 30 }, (_, i) => ({ raw: raw(`FILE ${i}`), type: 'PRG' as const, data: bytes(10 + i, i) })));
    const m = readLnx(many);
    expect([m.files.length, m.files[0].offset, m.files[29].name, lnxFileBytes(many, m.files[29])]).toEqual([30, 4 * 254, 'FILE 29', bytes(39, 29)]);
  });

  it('that is none, or breaks off, is said in words', () => {
    expect(isLnx(A)).toBe(false);
    expect(() => readLnx(A)).toThrow(/not a Lynx archive/);
    const lnx = makeLnx([{ raw: new Uint8Array(16).fill(0x41), type: 'PRG', data: A }]);
    expect(() => readLnx(lnx.subarray(0, 0x86))).toThrow(/breaks off/);
    // an archive cut short: the file is listed with the bytes that are there
    const cut = readLnx(lnx.subarray(0, 1000));
    expect([cut.files[0].size, cut.files[0].note]).toEqual([746, 'the archive ends 2256 bytes before this file does']);
  });
});

describe('a PC64 file (.p00)', () => {
  it('keeps the C64 name behind its header', () => {
    const raw = Uint8Array.from([0x47, 0x41, 0x4d, 0x45, 0x20, 0xc1, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0]);
    const p = makePc64(raw, A);
    expect([isPc64(p), p.length, String.fromCharCode(...p.subarray(0, 7)), p[7], p[14], p[25]]).toEqual([true, A.length + 26, 'C64File', 0, 0, 0]);
    const f = readPc64(p);
    expect([f.raw, f.data, f.name]).toEqual([raw, A, 'GAME a']);
    expect(isPc64(A)).toBe(false);
    expect(['game.p00', 'TEXT.S01', 'x.u99', 'r.r00', 'game.prg', 'a.p0', 'a.p000'].map(pc64TypeOf)).toEqual(['PRG', 'SEQ', 'USR', 'REL', null, null, null]);
    expect(pc64Name('The Last Ninja', 'PRG')).toBe('thelastn.p00');
    expect(pc64Name('The Last Ninja', 'SEQ', new Set(['thelastn.s00', 'thelastn.s01']))).toBe('thelastn.s02');
    expect(pc64Name('···', 'PRG')).toBe('file.p00');
  });
});

describe('a file between a container and a PC\'s folder', () => {
  it('gets a PC name by its type, and a C64 name and type by its PC name', () => {
    const taken = new Set<string>();
    expect(hostFileName({ name: 'GAME', type: 'PRG' }, 'plain', taken)).toBe('GAME.prg');
    expect(hostFileName({ name: 'GAME', type: 'PRG' }, 'plain', taken)).toBe('GAME (2).prg');
    expect(hostFileName({ name: 'A/B:C?', type: 'SEQ' })).toBe('A_B_C_.seq');
    expect(hostFileName({ name: '················', type: 'DEL' })).toBe('________________.del');
    expect(hostFileName({ name: '  ...', type: 'USR' })).toBe('file.usr');
    expect(hostFileName({ name: 'GAME', type: 'PRG' }, 'pc64', taken)).toBe('game.p00');
    expect(hostFileName({ name: 'GAME', type: 'PRG' }, 'pc64', taken)).toBe('game.p01');

    expect(c64FileOfHost('game.prg', A)).toEqual({ name: 'game', type: 'PRG', data: A, cut: false });
    expect(c64FileOfHost('Notes.SEQ', TEXT)).toMatchObject({ name: 'Notes', type: 'SEQ' });
    expect(c64FileOfHost('music.sid', A)).toMatchObject({ name: 'music.sid', type: 'PRG' });
    expect(c64FileOfHost('a very long file name.prg', A)).toMatchObject({ name: 'a very long file', cut: true });
    const raw = new Uint8Array(16).fill(0xa0);
    raw.set([0x12, 0x41]);
    const p00 = hostFileBytes({ name: '?', raw, type: 'PRG', data: A }, 'pc64');
    expect(c64FileOfHost('x.p00', p00)).toMatchObject({ raw, type: 'PRG', data: A });
    // a .p00 by its name only is a program like any other
    expect(c64FileOfHost('x.p00', A)).toMatchObject({ name: 'x.p00', type: 'PRG', data: A });
    expect(hostFileBytes({ name: 'a', type: 'PRG', data: A })).toBe(A);
  });
});

describe('a copy where its name is there already', () => {
  it('gets _copy before a PC file\'s extension, a number when that is there too', () => {
    const taken = new Set(['game.prg', 'game_copy3.prg']);
    expect(['game.prg', 'GAME.prg', 'game.prg'].map(n => hostCopyName(n, taken))).toEqual(['game_copy.prg', 'GAME_copy2.prg', 'game_copy4.prg']);
    expect(['notes', '.config', 'a.b.d64', 'Mr. Do'].map(n => hostCopyName(n, new Set()))).toEqual(['notes_copy', '.config_copy', 'a.b_copy.d64', 'Mr. Do_copy']);
    expect(hostCopyName('v1.2', new Set(), true)).toBe('v1.2_copy');
  });

  it.each(['d64', 'd71', 'd81', 't64', 'tap', 'lnx'] as const)('gets _COPY in a %s, within its 16 characters, and what is there stays', (kind) => {
    let b = containerAdd(containerNew(kind), kind, [file('GAME', A), file('LONGFILENAME1234', A)]).bytes;
    for (let n = 0; n < 2; n++) {
      const files = containerCopies(containerList(b, kind), [file('GAME', B), file('LONGFILENAME1234', B), file(`NEW${n}`, B)]);
      const c = containerAdd(b, kind, files);
      expect(c.not).toEqual([]);
      expect(c.did[0]).toMatch(kind === 'tap' ? /^GAME added as GAME COPY2?/ : /^GAME added as GAME_COPY2?/);
      b = c.bytes;
    }
    const list = containerList(b, kind), _ = kind === 'tap' ? ' ' : '·';
    expect(list.items.map(i => i.name)).toEqual(['GAME', 'LONGFILENAME1234', `GAME${_}COPY`, `LONGFILENAM${_}COPY`, 'NEW0', `GAME${_}COPY2`, `LONGFILENA${_}COPY2`, 'NEW1']);
    expect(containerRead(b, kind, 0).data).toEqual(A);
    expect(containerRead(b, kind, 2).data).toEqual(B);
    // (the underscore is the C64's own, and one in a PC's file name again)
    if (kind !== 'tap') { expect(list.items[2].raw[4]).toBe(0xa4); expect(hostFileName(list.items[2])).toBe('GAME_COPY.prg'); }
  });

  it('is none of the names on their way, keeps drawn bytes, and leaves a drawn line\'s name', () => {
    const raw = Uint8Array.from([0xc1, 0x12, 0xdf, ...new Array(13).fill(0xa0)]), line: C64File = { name: '--', type: 'DEL', data: new Uint8Array(0) };
    const b = containerAdd(containerNew('d64'), 'd64', [file('GAME', A), { name: '?', raw, type: 'PRG', data: A }, line]).bytes, list = containerList(b, 'd64');
    const out = containerCopies(list, [file('GAME', B), file('GAME_COPY', B), { name: '?', raw, type: 'PRG', data: B }, line, file('NEW', B), file('NEW', A)]);
    expect(out.map(f => f.name)).toEqual(['GAME_COPY2', 'GAME_COPY', 'a··_COPY', '--', 'NEW', 'NEW_COPY']);
    expect([...out[2].raw!]).toEqual([0xc1, 0x12, 0xdf, 0xa4, 0x43, 0x4f, 0x50, 0x59, ...new Array(8).fill(0xa0)]);
  });
});

describe('the directory as a picture', () => {
  it('takes an entry apart and puts it together', () => {
    const d = DiskEdit.format('d64', 'art', '01');
    d.add('game', A);
    d.setFile('game', { locked: true });
    const bytes30 = d.dirRows[0], row = dirArtRow(bytes30);
    expect([row.type, row.closed, row.locked, row.blocks, row.track, row.sector, String.fromCharCode(...row.raw.subarray(0, 4)), dirArtIsLine(row)]).toEqual([2, true, true, 12, 17, 0, 'GAME', false]);
    expect(dirArtBytes(row)).toEqual(bytes30);
    const line = dirArtLine(Uint8Array.of(0x2d, 0x2d));
    expect([dirArtIsLine(line), dirArtBytes(line)[0], [...line.raw.subarray(0, 4)]]).toEqual([true, 0x80, [0x2d, 0x2d, 0xa0, 0xa0]]);
    // an entry that is neither closed nor locked would be an empty one: it is closed
    expect(dirArtBytes({ ...line, closed: false })[0]).toBe(0x80);
  });

  it('has a typed text as a name\'s bytes, as the C64\'s keyboard gives them', () => {
    expect(['a', 'A', '1', ' ', '@', '£', '|', 'é'].map(dirArtCode)).toEqual([0x41, 0xc1, 0x31, 0x20, 0x40, 0x5c, 0xdd, null]);
    expect([...dirArtText('Hi!')]).toEqual([0x48, 0x49, 0x21, ...new Array<number>(13).fill(0xa0)]);
    expect([...dirArtText('mimir', true)].slice(0, 11)).toEqual([0x20, 0x20, 0x20, 0x20, 0x20, 0x4d, 0x49, 0x4d, 0x49, 0x52, 0xa0]);
    const lines = dirArtLines('one\n\n  two\n');
    expect(lines.map(l => String.fromCharCode(...l.raw).replace(/\xa0/g, '.'))).toEqual(['ONE.............', '                ', '  TWO...........']);
    expect(DIR_ART_LINES.every(l => l.raw.length === 16)).toBe(true);
  });

  it('is shown as a C64 lists it', () => {
    const d = DiskEdit.format('d81', 'my disk', 'ab');
    d.add('game', A);
    const rows = [dirArtLine(DIR_ART_LINES.find(l => l.id === 'dashes')!.raw), ...d.dirRows.map(dirArtRow), { ...dirArtLine(dirArtText('by me', true)), blocks: 64, type: 3 }];
    const screen = dirArtScreen({ name: d.rawName, id: d.rawId, rows, free: d.free });
    const text = screen.rows.map(r => screenRowText(r));
    expect(text).toContain('0    "----------------" DEL');
    expect(text).toContain('12   "GAME"             PRG');
    expect(text).toContain('64   "     BY ME"       USR');
    expect(text).toContain('3148 BLOCKS FREE.');
    expect(text.some(t => /"MY DISK         " AB 3D/.test(t))).toBe(true);
    // each entry's rows say which entry they are
    const parts = screen.rows.map(r => screen.parts[r.part]).filter(p => p.kind === 'entry').map(p => (p.kind === 'entry' ? p.file : -1));
    expect(parts).toEqual([0, 1, 2]);
  });

  it('says what a 1541 lists as other characters after a name\'s end, and keeps the picture two ways', () => {
    // a file's name with a bar before it and one in the last place, the shifted spaces of its padding between:
    // the drive ends the name at the first of them and clears bit 7 of what follows, so the last bar lists as B
    const raw = Uint8Array.of(0xc2, 0x49, 0x27, 0x4d, 0x20, 0x42, 0x41, 0x43, 0x4b, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xc2);
    const d = DiskEdit.format('d64', 'art', '2a');
    // the screen codes of an entry's line, from its opening quote: 18 places
    const listed = (r: Uint8Array, id = d.rawId): number[] => {
      const s = dirArtScreen({ name: d.rawName, id, rows: [{ ...dirArtLine(r), blocks: 46, type: 2 }], free: 618 });
      const row = s.rows.find(x => s.parts[x.part].kind === 'entry')!;
      return [...row.codes.subarray(5, 23)];
    };
    const BAR = 0x42, QUOTE = 0x22, B = 0x02;
    expect([dirArtEnd(raw), dirArtLost(raw)]).toEqual([9, [15]]);
    expect(listed(raw)).toEqual([QUOTE, BAR, 0x09, 0x27, 0x0d, 0x20, 0x02, 0x01, 0x03, 0x0b, QUOTE, 0x20, 0x20, 0x20, 0x20, 0x20, B, 0x20]);
    // the bar's twin with no bit 7 ($62) is listed as the bar, the name ending where it did
    const kept = dirArtKept(raw);
    expect([kept[15], dirArtEnd(kept), dirArtLost(kept)]).toEqual([0x62, 9, []]);
    expect(listed(kept)).toEqual([QUOTE, BAR, 0x09, 0x27, 0x0d, 0x20, 0x02, 0x01, 0x03, 0x0b, QUOTE, 0x20, 0x20, 0x20, 0x20, 0x20, BAR, 0x20]);
    // or spaces in place of the shifted ones: the name is all 16, with the closing quote after the bar
    const spaced = dirArtSpaced(raw);
    expect([[...spaced.subarray(9)], dirArtEnd(spaced), dirArtLost(spaced)]).toEqual([[0x20, 0x20, 0x20, 0x20, 0x20, 0x20, 0xc2], 16, []]);
    expect(listed(spaced)).toEqual([QUOTE, BAR, 0x09, 0x27, 0x0d, 0x20, 0x02, 0x01, 0x03, 0x0b, 0x20, 0x20, 0x20, 0x20, 0x20, 0x20, BAR, QUOTE]);
    // only $c0-$df (and pi) have such a twin; a quote ends a name as a shifted space does; padding alone loses nothing
    expect([0xc0, 0xdf, 0xff, 0x41, 0xa1, 0xbf, 0x92].map(dirArtTwin)).toEqual([0x60, 0x7f, 0x7e, 0x41, null, null, null]);
    const mixed = Uint8Array.of(0x41, 0x22, 0xc1, 0xa6, 0xa0, 0x42, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0);
    expect([dirArtEnd(mixed), dirArtLost(mixed), [...dirArtKept(mixed).subarray(0, 4)], dirArtLost(dirArtKept(mixed))]).toEqual([1, [2, 3], [0x41, 0x22, 0x61, 0xa6], [3]]);
    expect([dirArtLost(dirArtText('game')), dirArtLost(dirArtSpaced(dirArtText('game'))), [...dirArtSpaced(dirArtText('game'))]]).toEqual([[], [], [...dirArtText('game')]]);
    expect(DIR_ART_LINES.every(l => dirArtLost(l.raw).length === 0)).toBe(true);
    // the disk's ID stands outside the quotes with its bytes as they are: LIST writes one with bit 7 as a BASIC
    // word ($c1 is ATN), and its twin as the character
    const id = Uint8Array.of(0x31, 0xc1, 0xa0, 0x32, 0x41);
    expect(dirArtLost(id, true)).toEqual([1]);
    const header = (i: Uint8Array) => screenRowText(dirArtScreen({ name: d.rawName, id: i, rows: [], free: 664 }).rows[0]);
    expect(header(id)).toContain('1ATN 2A');
    expect([[...dirArtKept(id, true)], dirArtLost(dirArtKept(id, true), true)]).toEqual([[0x31, 0x61, 0xa0, 0x32, 0x41], []]);
    expect(header(dirArtKept(id, true))).not.toContain('ATN');
  });

  it('a name as a line of the picture: the characters the listing shows in its 16 places', () => {
    const hex = (t: string) => Uint8Array.from(t.match(/../g)!, h => Number.parseInt(h, 16));
    // two lines of a demo's directory (the second with a control code in the quotes), a name with characters after its end
    const names = [hex('bfbea4a4a4d720bea42ea4a4a4bfbfbf'), hex('bfaa2099cad2b4b0c9aab45b2927cdac'), hex('47414d45a020c2a6c0a0a0a0a0a0a0a0'), dirArtText('game')];
    for (const raw of names) {
      const row = dirArtScreen({ name: dirArtText('x'), id: dirArtText('1').subarray(0, 5), rows: [dirArtLine(raw)], free: 0 }).rows[1];
      const from = row.codes.indexOf(0x22) + 1, shown = [...row.codes.subarray(from, from + 16)], end = dirArtEnd(raw);
      if (end < 16) { expect(shown[end]).toBe(0x22); shown[end] = 0x20; } // (the quote that closes the name is not drawn)
      expect([...dirArtNameCodes(raw)]).toEqual(shown);
    }
    // art: a graphics character of both character sets; names in upper and lower case, or with a control code, are none
    expect([...names, Uint8Array.of(0xc7, 0x41, 0x4d, 0x45, 0xa0), Uint8Array.of(0x12, 0x41), Uint8Array.of(0xc0), Uint8Array.of(0xff)].map(dirArtDrawn))
      .toEqual([true, true, true, false, false, false, true, true]);
  });
});
