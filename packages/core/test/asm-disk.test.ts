/* Export to a disk image in an Assembler project (spec 10.7): names as a 1541 lists them, how each file goes on at
 * first, the bytes that go on, the image (D64 and D81) read back; c1541 lists and reads what was made, when it is there. */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASM_DISK_INFO, asmDiskBytes, asmDiskDefaults, asmDiskImage, asmDiskName, asmDiskNameProblem, asmDiskSids, asmOnProjectDisk, asmProjectDisk } from '../src/asm-disk';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64, readD64File } from '../src/c64/d64';
import { makePrg } from '../src/c64/prg';
import { makePsid, psidFile } from '../src/c64/psid';
import { writePicture, picture } from '../src/c64/pictures';
import { trkPrgFile } from '../src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, tidySong } from '../src/tracker/song';

const C1541 = 'C:/C64/VICE/GTK3VICE-3.10-win64/bin/c1541.exe';
const enc = (s: string) => new TextEncoder().encode(s);

describe('names on the disk', () => {
  it('from a file\'s name: upper case, 16 characters, nothing DOS reads in a name', () => {
    expect(asmDiskName('data/level_one.bin')).toBe('LEVEL ONE');
    expect(asmDiskName('music/Commando: hi-score?.sid')).toBe('COMMANDO HI-SCOR');
    expect(asmDiskName('a-very-long-file-name-indeed.prg')).toBe('A-VERY-LONG-FILE');
    expect(asmDiskName('@#$.bin')).toBe('FILE');
  });
  it('what is wrong with one', () => {
    expect(asmDiskNameProblem('INTRO')).toBeNull();
    expect(asmDiskNameProblem('')).toBe('a name');
    expect(asmDiskNameProblem('ABCDEFGHIJKLMNOPQ')).toBe('at most 16 characters');
    expect(asmDiskNameProblem('A,B')).toBe('not " * ? = , or :');
    expect(asmDiskNameProblem('@X')).toBe('not @, # or $ first');
    expect(asmDiskNameProblem('intro', ['INTRO'])).toBe('another file has that name');
  });
});

describe('a file on the disk', () => {
  const c = checkAsm({ 'main.asm': 'BasicUpstart2(start)\nstart: rts\n* = $3000 "data"\n.import binary "data/tab.bin"\n', 'data/tab.bin': Uint8Array.of(9, 8, 7, 6, 5) }, 'main.asm', 'kickass');
  it('at first: a program or picture as it is, a .sid\'s music at its address, a text as SEQ, data where the program has it', () => {
    expect(c.problems).toEqual([]);
    expect(asmDiskDefaults('packed/main.prg', makePrg(0x0801, Uint8Array.of(1)), c)).toEqual({ name: 'MAIN', type: 'PRG', how: 'as', at: 0x0801 });
    const kla = writePicture('koala', picture({ mc: true, bitmap: new Uint8Array(8000), screen: new Uint8Array(1000), bg: 0 }));
    expect(asmDiskDefaults('bitmaps/logo.kla', kla, c)).toEqual({ name: 'LOGO', type: 'PRG', how: 'as', at: 0x6000 });
    expect(asmDiskDefaults('music/tune.sid', makePsid(Uint8Array.of(0x60), 0x1000, 0x1000, 0x1003, 'Tune'), c)).toEqual({ name: 'TUNE', type: 'PRG', how: 'music', at: 0x1000 });
    expect(asmDiskDefaults('readme.txt', enc('hi'), c)).toEqual({ name: 'README', type: 'SEQ', how: 'as', at: null });
    expect(asmDiskDefaults('data/tab.bin', Uint8Array.of(9, 8, 7, 6, 5), c)).toEqual({ name: 'TAB', type: 'PRG', how: 'load', at: 0x3000 });
    expect(asmDiskDefaults('data/other.bin', Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), c)).toEqual({ name: 'OTHER', type: 'SEQ', how: 'as', at: null });
  });
  it('its bytes: as they are, after a load address, a .sid\'s music without its header', () => {
    const b = Uint8Array.of(1, 2, 3);
    expect(asmDiskBytes({ how: 'as', at: null }, b)).toEqual(b);
    expect(asmDiskBytes({ how: 'load', at: 0xc000 }, b)).toEqual(Uint8Array.of(0x00, 0xc0, 1, 2, 3));
    expect(asmDiskBytes({ how: 'load', at: null }, b)).toEqual({ problem: 'a load address' });
    expect(asmDiskBytes({ how: 'load', at: 0xfffe }, b)).toEqual({ problem: '3 bytes from $fffe go past $ffff' });
    expect(asmDiskBytes({ how: 'music', at: null }, makePsid(Uint8Array.of(0x60, 0x60), 0x1000, 0x1000, 0x1003, 'Tune'))).toEqual(Uint8Array.of(0x00, 0x10, 0x60, 0x60));
    expect(asmDiskBytes({ how: 'music', at: null }, b)).toEqual({ problem: 'not a PSID or RSID file' });
  });
});

describe('the SIDs the music on the disk is for', () => {
  const sid = (...more: number[]) => psidFile({ data: Uint8Array.of(0x60, 0x60), load: 0x1000, init: 0x1000, play: 0x1001, title: 'T', author: '', released: '', sids: [0xd400, ...more].map(address => ({ address })) });
  const both = sid(0xd420), files = { 'music/both.sid': both, 'music/one.sid': sid() };
  const program = (name: string) => checkAsm({ 'main.asm': `BasicUpstart2(start)\nstart: rts\n* = $1000\n.var m = LoadSid("music/${name}.sid")\n.fill m.size, m.getData(i)\n`, ...files }, 'main.asm', 'kickass');
  /** a file as the export has it: its own bytes, and those it puts on the disk */
  const on = (path: string, file: Uint8Array, how: 'as' | 'music' = 'as') => { const b = asmDiskBytes({ how, at: null }, file); return { path, file, bytes: b instanceof Uint8Array ? b : null }; };
  const prog = { path: null, file: null, bytes: null };
  it('are those the program\'s sources take in, when the program is on it', () => {
    const c = program('both');
    expect(c.problems).toEqual([]);
    expect(asmDiskSids([prog], c)).toEqual([0xd420]);
    expect(asmDiskSids([on('readme.txt', enc('hi'))], c)).toEqual([]);
    expect(asmDiskSids([prog], program('one'))).toEqual([]);
    expect(asmDiskSids([prog], null)).toEqual([]);
  });
  it('and those of the music files on it, with their header or without, the two lowest of them all', () => {
    const c = program('both');
    expect(asmDiskSids([on('music/both.sid', both, 'music')], null)).toEqual([0xd420]);
    expect(asmDiskSids([on('music/both.sid', both)], null)).toEqual([0xd420]);
    expect(asmDiskSids([prog, on('far.sid', sid(0xde00), 'music')], c)).toEqual([0xd420, 0xde00]);
    expect(asmDiskSids([on('far.sid', sid(0xde00), 'music'), on('x.sid', sid(0xd500, 0xd520), 'music'), prog], c)).toEqual([0xd420, 0xd500]);
    // a program SidTracker made has no header: its player says it (a new song's second SID is where VICE has one)
    const p = newPattern(16); p.rows[0] = rowOf('A-3 01 ...');
    const song = tidySong({ ...newSong(), sids: 2, instruments: [newInstrument()], patterns: [p], scenes: [{ name: '', rows: 16, cells: [{ pattern: 0, transpose: 0 }, null, null, { pattern: 0, transpose: 0 }, null, null, null] }] });
    expect(asmDiskSids([on('song.prg', trkPrgFile(song))], null)).toEqual([0xde00]);
    expect(asmDiskSids([on('song.prg', trkPrgFile({ ...song, address2: 0xd420 }))], null)).toEqual([0xd420]);
    // (a file that is not read yet)
    expect(asmDiskSids([{ path: 'music/both.sid', file: null, bytes: null }], null)).toEqual([]);
  });
});

describe.each(['d64', 'd81'] as const)('a %s of the files', kind => {
  const prog = makePrg(0x0801, Uint8Array.from({ length: 600 }, (_, i) => i & 255)), data = makePrg(0xc000, Uint8Array.of(0x42, 0x43)), text = enc('HELLO');
  const files = [{ name: 'GAME', type: 'PRG' as const, bytes: prog }, { name: 'DATA', type: 'PRG' as const, bytes: data }, { name: 'README', type: 'SEQ' as const, bytes: text }];
  it('has them in their order, with their types, and says the blocks used and free', () => {
    const r = asmDiskImage(kind, 'my disk', 'md', files);
    expect('bytes' in r && [r.used, r.free]).toEqual([3 + 1 + 1, ASM_DISK_INFO[kind].blocks - 5]);
    if (!('bytes' in r)) return;
    const d = new DiskEdit(r.bytes);
    expect([d.name, d.id]).toEqual(['MY DISK', 'MD']);
    expect(d.files.map(f => [f.name, f.type, f.blocks])).toEqual([['GAME', 'PRG', 3], ['DATA', 'PRG', 1], ['README', 'SEQ', 1]]);
    expect(d.read('GAME')).toEqual(prog);
    expect(d.read('README')).toEqual(text);
    if (kind === 'd64') expect(readD64File(r.bytes, parseD64(r.bytes).files[1])).toEqual(data);
  });
  it('says what does not fit or is named twice', () => {
    expect(asmDiskImage(kind, 'x', '01', [files[0], { ...files[1], name: 'game' }])).toEqual({ problem: '"game" is on the disk already (remove it first, or give this one another name)' });
    const big = new Uint8Array(254 * (ASM_DISK_INFO[kind].blocks + 1));
    expect(asmDiskImage(kind, 'x', '01', [{ name: 'BIG', type: 'SEQ', bytes: big }])).toEqual({ problem: `"BIG" needs ${ASM_DISK_INFO[kind].blocks + 1} blocks and the disk has ${ASM_DISK_INFO[kind].blocks} free` });
  });
  it.runIf(existsSync(C1541))('c1541 lists it and reads its files back', () => {
    const r = asmDiskImage(kind, 'my disk', 'md', files);
    if (!('bytes' in r)) throw new Error(r.problem);
    const dir = mkdtempSync(join(tmpdir(), 'mimir-asmdisk-'));
    writeFileSync(join(dir, `d.${kind}`), r.bytes);
    const c = (...args: string[]) => execFileSync(C1541, args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const list = c(`d.${kind}`, '-list');
    expect(list).toMatch(/"my disk +" +md/);
    expect(list).toMatch(/3 +"game" +prg/);
    expect(list).toMatch(/1 +"data" +prg/);
    expect(list).toMatch(/1 +"readme" +seq/);
    expect(list).toContain(`${r.free} blocks free`);
    c(`d.${kind}`, '-read', 'data', 'data.out', '-read', 'readme,s', 'readme.out');
    expect(new Uint8Array(readFileSync(join(dir, 'data.out')))).toEqual(data);
    expect(new Uint8Array(readFileSync(join(dir, 'readme.out')))).toEqual(text);
  });
});

describe('the project\'s disk (the Assembler\'s debugger, drive 8 with no disk mounted)', () => {
  const c = checkAsm({ 'main.asm': 'BasicUpstart2(start)\nstart: rts\n* = $3000 "data"\n.import binary "data/tab.bin"\n', 'data/tab.bin': Uint8Array.of(9, 8, 7, 6, 5) }, 'main.asm', 'kickass');
  const prg = c.asm.prg!;
  it('has the program first, then the data files as Export to a disk image puts them on', () => {
    const files = [
      { path: 'data/tab.bin', bytes: Uint8Array.of(9, 8, 7, 6, 5) },
      { path: 'main.asm', bytes: enc('start: rts') },
      { path: 'notes.txt', bytes: enc('hello') },
      { path: 'gfx/logo.prg', bytes: makePrg(0x2000, Uint8Array.of(1, 2, 3)) },
      { path: 'level.raw', bytes: Uint8Array.of(7, 7) },
      { path: 'out/main.prg', bytes: prg },
      { path: 'game.d64', bytes: new Uint8Array(174848) },
      { path: 'game.mimir', bytes: enc('{}') },
      { path: 'data2/tab.bin', bytes: Uint8Array.of(1) },
    ];
    const r = asmProjectDisk('my.game', 'main', prg, files, c);
    expect(r.names).toEqual(['MAIN', 'TAB', 'LOGO', 'LEVEL', 'TAB 2']);
    expect(r.left).toEqual([]);
    const d = new DiskEdit(r.bytes);
    expect(d.name).toBe('MY.GAME');
    expect(d.files.map(f => [f.name, f.type])).toEqual([['MAIN', 'PRG'], ['TAB', 'PRG'], ['LOGO', 'PRG'], ['LEVEL', 'SEQ'], ['TAB 2', 'SEQ']]);
    expect(d.read('MAIN')).toEqual(prg);
    // (data the program has at $3000: after that load address, as the export puts it on)
    expect(d.read('TAB')).toEqual(makePrg(0x3000, Uint8Array.of(9, 8, 7, 6, 5)));
    expect(d.read('LEVEL')).toEqual(Uint8Array.of(7, 7));
  });
  it('leaves out what does not fit, and what cannot go on as its defaults say', () => {
    const big = new Uint8Array(254 * 700).fill(1);
    // (the program, $0801-$3004, takes 41 blocks)
    const r = asmProjectDisk('x', 'main', prg, [{ path: 'big.bin', bytes: big }, { path: 'tune.sid', bytes: enc('not a sid at all, really') }, { path: 'small.bin', bytes: Uint8Array.of(1) }], c);
    expect(r.names).toEqual(['MAIN', 'TUNE', 'SMALL']);
    expect(r.left).toEqual([{ path: 'big.bin', why: 'needs 700 blocks and the disk has 623 free' }]);
  });
  it('is the files alone when the program does not assemble', () => {
    const r = asmProjectDisk('x', 'main', null, [{ path: 'a.bin', bytes: Uint8Array.of(1) }], null);
    expect(r.names).toEqual(['A']);
  });
  it('knows the files that go on: data, not sources, texts, images or the project\'s file', () => {
    expect(['a.bin', 'b.prg', 'c.sid', 'd.kla', 'e'].map(asmOnProjectDisk)).toEqual([true, true, true, true, true]);
    expect(['m.asm', 'm.s', 'r.md', 'x.txt', 'g.d64', 'g.G64', 't.tap', 'c.crt', 's.vsf', 'p.mimir', 'p.mimir.json'].map(asmOnProjectDisk)).toEqual(Array(11).fill(false));
  });
});
