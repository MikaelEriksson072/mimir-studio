/* Export to a disk image in an Assembler project (spec 10.7): names as a 1541 lists them, how each file goes on at
 * first, the bytes that go on, the image (D64 and D81) read back; c1541 lists and reads what was made, when it is there. */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASM_DISK_INFO, asmDiskBytes, asmDiskDefaults, asmDiskImage, asmDiskName, asmDiskNameProblem } from '../src/asm-disk';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { parseD64, readD64File } from '../src/c64/d64';
import { makePrg } from '../src/c64/prg';
import { makePsid } from '../src/c64/psid';
import { writePicture, picture } from '../src/c64/pictures';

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
