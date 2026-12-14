/* A program packed or unpacked as it is (spec 13.5u, the file manager's Pack and Unpack): how it starts once it is
 * decrunched, the settings Brokkr packs it with, the names of what is written, and what a run of Brokkr and of Sindri
 * says in a line. */
import { describe, expect, it } from 'vitest';
import {
  C64_PACKED, C64_UNPACKED, c64NameWith, c64PackedName, c64UnpackedName, diskName, filePackedName, filePackPrefs, filePackStart, filePackText, fileUnpackedName, fileUnpackText, makeDemo, makePrg, packWithBrokkr, parsePrg, unpackPrg,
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
    expect(filePackText({ ok: false, error: 'No room for the decruncher.' }, demo.prg, prefs)).toBe('No room for the decruncher.');
  });

  it('a program that is not packed is said to be, and nothing is saved of it', () => {
    const u = fileUnpackText(unpackPrg(demo.prg));
    expect(u.prg).toBeNull();
    expect(u.text).toMatch(/^not packed: Sindri ran it as it is and it never jumped into code it wrote \(it stopped: /);
  });
});
