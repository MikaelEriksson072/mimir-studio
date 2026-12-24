/* A program packed or unpacked as it is (spec 13.5u, the file manager's Pack and Unpack): how it starts once it is
 * decrunched, the settings Brokkr packs it with, the names of what is written, and what a run of Brokkr and of Sindri
 * says in a line; and several programs packed into one file. */
import { describe, expect, it } from 'vitest';
import {
  C64_PACKED, C64_UNPACKED, c64NameWith, c64PackedName, c64UnpackedName, diskName, fileOwnName, filePackedName, filePackPrefs, filePackStart, filePackText, filesPackImage, filesPackLook, filesPackPrefs, filesPackStart, filesPackText, fileUnpackedName, fileUnpackText, makeDemo, makePrg, packWithBrokkr, parsePrg, unpackPrg,
} from '../src';

const demo = makeDemo();
/** 10 PRINT"HI": a BASIC program without a SYS */
const HI = makePrg(0x0801, Uint8Array.from([0x0b, 0x08, 0x0a, 0x00, 0x99, 0x22, 0x48, 0x49, 0x22, 0x00, 0x00, 0x00]));

describe('how a program packed as it is starts', () => {
  it('with the SYS of its BASIC line, with RUN, or where it loads', () => {
    expect(filePackStart(demo.prg)).toEqual({ start: 'sys', jmp: null, text: 'the SYS of its BASIC line ($0810)' });
    expect(filePackStart(HI)).toEqual({ start: 'basic', jmp: null, text: 'RUN (a BASIC program)' });
    expect(filePackStart(makePrg(0xc000, new Uint8Array(40).fill(0xea)))).toEqual({ start: 'jmp', jmp: 0xc000, text: 'a jump to where it loads ($c000)' });
    // bytes at $0801 that are no BASIC line: where it loads
    expect(filePackStart(makePrg(0x0801, new Uint8Array(40).fill(0xea)))).toMatchObject({ start: 'jmp', jmp: 0x0801 });
    expect(filePackStart(makePrg(0x0801, new Uint8Array(2)))).toMatchObject({ start: 'jmp', jmp: 0x0801 });
  });

  it('is what Brokkr is told, or the address given', () => {
    expect(filePackPrefs(demo.prg, { format: 'brokkr', effort: 'max' })).toMatchObject({ packer: 'brokkr', mode: 'sfx', format: 'brokkr', effort: 'max', start: 'sys', jmp: null, ranges: null, out: '', dir: '' });
    expect(filePackPrefs(HI, { format: 'exomizer', effort: 'normal' })).toMatchObject({ start: 'basic', jmp: null });
    expect(filePackPrefs(demo.prg, { format: 'fast', effort: 'normal', start: 0x0900 })).toMatchObject({ format: 'fast', start: 'jmp', jmp: 0x0900 });
    expect(filePackPrefs(demo.prg, { format: 'auto', effort: 'normal', start: null })).toMatchObject({ format: 'auto', start: 'sys' });
  });
});

describe('the names of what Pack and Unpack write', () => {
  it('in a folder: -brokkr and -unpacked, the name made safe', () => {
    expect(filePackedName('game.prg')).toBe('game-brokkr.prg');
    expect(filePackedName('My Game.PRG')).toBe('My Game-brokkr.prg');
    expect(filePackedName('a/b?.prg')).toBe('a_b_-brokkr.prg');
    expect(fileUnpackedName('game-brokkr.prg')).toBe('game-brokkr-unpacked.prg');
    expect(fileUnpackedName('game-unpacked.prg')).toBe('game-unpacked_2.prg');
    expect(fileUnpackedName('GAME')).toBe('GAME-unpacked.prg');
  });

  it('a name of one\'s own: a file name with .prg in a folder, 1 to 16 characters in an image', () => {
    expect(fileOwnName('  game ', false)).toEqual({ name: 'game.prg' });
    expect(fileOwnName('Game.PRG', false)).toEqual({ name: 'Game.PRG' });
    expect(fileOwnName('my game v1.2', false)).toEqual({ name: 'my game v1.2.prg' });
    for (const bad of ['', '   ', '..', 'a/b', 'a\\b', 'c:x', 'what?', 'a*b', 'a|b', '<a>']) expect(fileOwnName(bad, false), bad).toEqual({ error: 'A file\'s name cannot be empty or have any of \\ / : * ? " < > | in it' });
    expect(fileOwnName('game.', false)).toEqual({ error: 'A file\'s name cannot end with a dot' });
    expect(fileOwnName('x'.repeat(201), false)).toEqual({ error: 'A file\'s name is at most 200 characters' });
    // in an image the name is the C64's: any characters, 16 at most, and no .prg is put after it
    expect(fileOwnName(' GAME/+3 ', true)).toEqual({ name: 'GAME/+3' });
    expect(fileOwnName('ABCDEFGHIJKLMNOP', true)).toEqual({ name: 'ABCDEFGHIJKLMNOP' });
    expect(fileOwnName('ABCDEFGHIJKLMNOPQ', true)).toEqual({ error: 'A C64 file\'s name is 16 characters at most: this is 17' });
    expect(fileOwnName('  ', true)).toEqual({ error: 'A C64 file\'s name is 1 to 16 characters' });
  });

  it('inside a disk image or a tape: the name in 16 characters, cut to make room', () => {
    expect(c64NameWith({ name: 'GAME' }, C64_PACKED)).toEqual({ name: 'GAME.BRK' });
    expect(c64NameWith({ name: 'LONGFILENAME1234' }, C64_PACKED)).toEqual({ name: 'LONGFILENAME.BRK' });
    expect(c64NameWith({ name: 'THE GAME    PART' }, C64_UNPACKED)).toEqual({ name: 'THE GAME.UNP' });
    // the name's own bytes stay as they are: graphics characters, and the padding is not part of the name
    const raw = diskName('GAME');
    raw[1] = 0xc2;
    const r = c64NameWith({ name: 'G·ME', raw }, C64_UNPACKED);
    expect(r.name).toBe('G·ME.UNP');
    expect([...r.raw!]).toEqual([0x47, 0xc2, 0x4d, 0x45, 0x2e, 0x55, 0x4e, 0x50, ...new Array<number>(8).fill(0xa0)]);
    const long = c64NameWith({ name: 'ABCDEFGHIJKLMNOP', raw: diskName('ABCDEFGHIJKLMNOP') }, C64_PACKED);
    expect(String.fromCharCode(...long.raw!)).toBe('ABCDEFGHIJKL.BRK');
    // the packed one of an unpacked file, and the other way: the ending is changed, not added to
    expect(c64UnpackedName({ name: 'RASTER-DEMO.BRK' })).toEqual({ name: 'RASTER-DEMO.UNP' });
    expect(c64PackedName({ name: 'game.unp' })).toEqual({ name: 'game.BRK' });
    const back = c64UnpackedName({ name: 'RASTER-DEMO.BRK', raw: diskName('RASTER-DEMO.BRK') });
    expect(String.fromCharCode(...back.raw!.subarray(0, 15))).toBe('RASTER-DEMO.UNP');
    expect(back.raw![15]).toBe(0xa0);
    // packed again it is not its own name's: .BRK after .BRK; a name that is only the ending stays
    expect(c64PackedName({ name: 'GAME.BRK' })).toEqual({ name: 'GAME.BRK.BRK' });
    expect(c64UnpackedName({ name: '.BRK' })).toEqual({ name: '.BRK.UNP' });
  });
});

describe('a program packed with Brokkr and unpacked with Sindri, as the file manager does', () => {
  it('packs the demo, says what it came to, and Sindri gives the demo back', async () => {
    const prefs = filePackPrefs(demo.prg, { format: 'exomizer', effort: 'normal' });
    const packed = await packWithBrokkr([{ name: 'raster-demo.prg', prg: demo.prg }], prefs);
    expect(packed.error).toBeUndefined();
    expect(packed.prg!.length).toBeLessThan(demo.prg.length);
    expect(filePackText(packed, demo.prg, prefs)).toBe(`${demo.prg.length} bytes packed to ${packed.prg!.length} (${(100 * packed.prg!.length / demo.prg.length).toFixed(1)} %), Exomizer's format; it starts with the SYS of its BASIC line, and was decrunched to the same bytes in Brokkr's emulated C64`);

    const u = fileUnpackText(unpackPrg(packed.prg!));
    expect(u.text).toMatch(/^Brokkr \/ Exomizer format \(stage 1\) → Brokkr \/ Exomizer format \(depacker\) peeled off: \$[0-9a-f]{4}-\$[0-9a-f]{4}, \d+ bytes; start it with SYS 2064 \(\$0810\)$/);
    const f = parsePrg('demo', demo.prg), out = parsePrg('out', u.prg!);
    expect(out.load).toBeLessThanOrEqual(f.load);
    expect(out.bytes.subarray(f.load - out.load, f.load - out.load + f.bytes.length)).toEqual(f.bytes);
  });

  it('format auto says the format taken; a pack that fails says why', async () => {
    const prefs = filePackPrefs(demo.prg, { format: 'auto', effort: 'normal' });
    const packed = await packWithBrokkr([{ name: 'raster-demo.prg', prg: demo.prg }], prefs);
    expect(packed.error).toBeUndefined();
    const taken = packed.tried!.find(t => t.taken)!.format;
    expect(filePackText(packed, demo.prg, prefs)).toContain(`${taken === 'brokkr' ? "Brokkr's own format" : taken === 'fast' ? "Brokkr's fast format" : "Exomizer's format"} (the smallest)`);
    // a jump address given is said
    const at = filePackPrefs(demo.prg, { format: 'fast', effort: 'normal', start: 0x0810 });
    expect(filePackText(await packWithBrokkr([{ name: 'raster-demo.prg', prg: demo.prg }], at), demo.prg, at)).toContain("Brokkr's fast format; it starts with a jump to $0810");
    expect(filePackText({ ok: false, error: 'No room for the decruncher.', check: null }, demo.prg, prefs)).toBe('No room for the decruncher.');
  });

  it('a program that is not packed is said to be, and nothing is saved of it', () => {
    const u = fileUnpackText(unpackPrg(demo.prg));
    expect(u.prg).toBeNull();
    expect(u.text).toMatch(/^not packed: Sindri ran it as it is and it never jumped into code it wrote \(it stopped: /);
  });
});

describe('several programs packed into one file', () => {
  const fill = (at: number, n: number, v: number) => makePrg(at, new Uint8Array(n).fill(v));
  /** a table that is not all one byte, so that it is seen to be in place */
  const table = (at: number, n: number) => makePrg(at, Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff));

  it('are one piece of memory: each where it loads, the later one over the earlier, zeros between', () => {
    const img = filesPackImage([fill(0x1000, 0x20, 1), fill(0x1010, 0x20, 2), fill(0x1040, 0x10, 3)]);
    expect([img.start, img.end, img.zeros]).toEqual([0x1000, 0x1050, 0x10]);
    expect(img.overlaps).toEqual([{ a: 0, b: 1, start: 0x1010, end: 0x1020 }]);
    expect([img.prg[0], img.prg[1], img.prg.length]).toEqual([0x00, 0x10, 0x52]);
    const at = (a: number) => img.prg[a - 0x1000 + 2];
    expect([at(0x100f), at(0x1010), at(0x102f), at(0x1030), at(0x103f), at(0x1040), at(0x104f)]).toEqual([1, 2, 2, 0, 0, 3, 3]);
    // the order is what says whose bytes are there
    expect(filesPackImage([fill(0x1010, 0x20, 2), fill(0x1000, 0x20, 1)]).prg[0x1010 - 0x1000 + 2]).toBe(1);
    // one program is itself; none is nothing
    expect(filesPackImage([demo.prg])).toMatchObject({ prg: demo.prg, zeros: 0, overlaps: [] });
    expect(filesPackImage([])).toMatchObject({ start: 0, end: 0, zeros: 0 });
  });

  it('start with the BASIC line they leave at $0801, else where the first of them loads', () => {
    expect(filesPackStart([table(0xc000, 64), demo.prg])).toEqual({ start: 'sys', jmp: null, text: 'the SYS of the BASIC line at $0801 ($0810)' });
    expect(filesPackStart([HI, table(0xc000, 64)])).toEqual({ start: 'basic', jmp: null, text: 'RUN (a BASIC program is at $0801)' });
    expect(filesPackStart([table(0xc000, 64), table(0x4000, 64)])).toEqual({ start: 'jmp', jmp: 0xc000, text: 'a jump to where the first of them loads ($c000)' });
    // a later program over the BASIC line: the line is gone, and so is its SYS
    expect(filesPackStart([demo.prg, fill(0x0801, 0x20, 0xea)])).toMatchObject({ start: 'jmp', jmp: 0x0801 });
    expect(filesPackPrefs([table(0xc000, 64), demo.prg], { format: 'brokkr', effort: 'fast' })).toMatchObject({ packer: 'brokkr', mode: 'sfx', format: 'brokkr', effort: 'fast', start: 'sys', jmp: null, ranges: null });
    expect(filesPackPrefs([table(0xc000, 64), table(0x4000, 64)], { format: 'exomizer', effort: 'normal' })).toMatchObject({ start: 'jmp', jmp: 0xc000 });
    expect(filesPackPrefs([table(0xc000, 64), demo.prg], { format: 'exomizer', effort: 'normal', start: 0x4000 })).toMatchObject({ start: 'jmp', jmp: 0x4000 });
  });

  it('are looked at before the pack: the memory they fill, what starts each, and where two overlap', () => {
    const look = filesPackLook([{ name: 'chars', prg: table(0x4000, 0x200) }, { name: 'demo', prg: demo.prg }, { name: 'hi', prg: HI }, { name: 'patch', prg: fill(0x41f0, 0x20, 0xea) }]);
    expect([look.start, look.end]).toEqual([0x0801, 0x4210]);
    expect(look.zeros).toBe(0x4000 - (0x0801 + demo.prg.length - 2));
    expect(look.programs).toEqual([
      { name: 'chars', load: 0x4000, end: 0x4200, what: 'load', at: 0x4000 },
      { name: 'demo', load: 0x0801, end: 0x0801 + demo.prg.length - 2, what: 'sys', at: 0x0810 },
      { name: 'hi', load: 0x0801, end: 0x080d, what: 'basic', at: null },
      { name: 'patch', load: 0x41f0, end: 0x4210, what: 'load', at: 0x41f0 },
    ]);
    // the BASIC program lies over the demo's line: together they RUN it, and both overlaps are said
    expect(look.auto).toEqual({ start: 'basic', jmp: null, text: 'RUN (a BASIC program is at $0801)' });
    expect(look.overlaps).toEqual([{ a: 0, b: 3, start: 0x41f0, end: 0x4200 }, { a: 1, b: 2, start: 0x0801, end: 0x080d }]);
    expect(filesPackLook([{ name: 'chars', prg: table(0x4000, 0x200) }, { name: 'demo', prg: demo.prg }])).toMatchObject({ zeros: 0x4000 - (0x0801 + demo.prg.length - 2), overlaps: [], auto: { start: 'sys', text: 'the SYS of the BASIC line at $0801 ($0810)' } });
    expect(filesPackLook([])).toEqual({ start: 0, end: 0, zeros: 0, auto: { start: 'jmp', jmp: 0, text: 'a jump to where the first of them loads ($0000)' }, programs: [], overlaps: [] });
  });

  it('Brokkr packs the demo and two tables into one file, and Sindri gives all three back in place', async () => {
    const files = [{ name: 'raster-demo.prg', prg: demo.prg }, { name: 'chars.prg', prg: table(0x4000, 0x200) }, { name: 'music.prg', prg: table(0xc000, 0x100) }];
    const prgs = files.map(f => f.prg), prefs = filesPackPrefs(prgs, { format: 'exomizer', effort: 'normal' });
    const packed = await packWithBrokkr(files, prefs);
    expect(packed.error).toBeUndefined();
    const sum = prgs.reduce((n, p) => n + p.length, 0), end = 0x0801 + demo.prg.length - 2, zeros = 0x4000 - end + (0xc000 - 0x4200);
    expect(packed.prg!.length).toBeLessThan(sum);
    expect(filesPackText(packed, files, prefs)).toBe(`3 programs, ${sum} bytes, packed into one file of ${packed.prg!.length} (${(100 * packed.prg!.length / sum).toFixed(1)} %): they fill $0801-$c0ff, with ${zeros} bytes between them that are zeros; Exomizer's format; it starts with the SYS of the BASIC line at $0801, and was decrunched to the same bytes in Brokkr's emulated C64`);

    const u = fileUnpackText(unpackPrg(packed.prg!));
    expect(u.text).toMatch(/ peeled off: \$[0-9a-f]{4}-\$c0ff, \d+ bytes; start it with SYS 2064 \(\$0810\)$/);
    const out = parsePrg('out', u.prg!);
    for (const f of files) {
      const p = parsePrg(f.name, f.prg);
      expect(out.load, f.name).toBeLessThanOrEqual(p.load);
      expect(out.bytes.subarray(p.load - out.load, p.load - out.load + p.bytes.length), f.name).toEqual(p.bytes);
    }
  });

  it('says whose bytes are where two overlap, the start given, and why a pack failed', async () => {
    const files = [{ name: 'A', prg: table(0x2000, 0x100) }, { name: 'B', prg: fill(0x20f0, 0x20, 0xea) }, { name: 'C', prg: fill(0x2110, 1, 0x60) }];
    const prefs = filesPackPrefs(files.map(f => f.prg), { format: 'fast', effort: 'normal', start: 0x20f0 });
    const packed = await packWithBrokkr(files, prefs);
    expect(packed.error).toBeUndefined();
    expect(filesPackText(packed, files, prefs)).toBe(`3 programs, ${0x102 + 0x22 + 3} bytes, packed into one file of ${packed.prg!.length} (${(100 * packed.prg!.length / (0x102 + 0x22 + 3)).toFixed(1)} %): they fill $2000-$2110; A and B both fill $20f0-$20ff, where the bytes are B's; Brokkr's fast format; it starts with a jump to $20f0, and was decrunched to the same bytes in Brokkr's emulated C64`);
    expect(filesPackText({ ok: false, error: 'No room for the decruncher.', check: null }, files, prefs)).toBe('No room for the decruncher.');
  });
});
