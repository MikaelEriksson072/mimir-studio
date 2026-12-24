import { describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli';

const capture = (cwd: string) => {
  const lines: string[] = [];
  return { lines, io: { out: (s: string) => lines.push(s), err: (s: string) => lines.push(`ERR ${s}`), cwd } };
};

describe('mimir CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mimir-cli-test-'));

  it('writes the demo, analyses, verifies and exports it', async () => {
    let c = capture(dir);
    expect(await main(['demo', '-o', 'demo.prg'], c.io)).toBe(0);

    c = capture(dir);
    expect(await main(['analyse', 'demo.prg'], c.io)).toBe(0);
    expect(c.lines.join('\n')).toMatch(/\$1000-\$[0-9a-f]{4} {2}Music \(SID\)/);

    c = capture(dir);
    expect(await main(['analyse', 'demo.prg', '--deep'], c.io)).toBe(0);
    expect(c.lines.join('\n')).toMatch(/^\[ok {2}\] Deep analysis: \d+ → \d+ problems? in \d rounds?/m);

    c = capture(dir);
    expect(await main(['verify', 'demo.prg', '--set', 'hwInclude=inline'], c.io)).toBe(0);
    expect(c.lines[0]).toMatch(/^OK {3}demo\.asm: 12287\/12287 bytes identical/);

    c = capture(dir);
    expect(await main(['export', 'demo.prg', '-o', 'out', '--name', 'raster'], c.io)).toBe(0);
    const files = readdirSync(join(dir, 'out'), { recursive: true }).map(String).map(f => f.replace(/\\/g, '/')).sort();
    expect(files).toEqual(expect.arrayContaining(['demo.asm', 'build.bat', 'build.sh', 'README.md', 'raster.mimir', 'include/c64-hardware.asm', 'music/music_1000.sid', 'gfx/charset_3000.bin', 'original/demo.prg', 'out/demo.prg']));
    expect(readFileSync(join(dir, 'out', 'out', 'demo.prg'))).toEqual(readFileSync(join(dir, 'demo.prg')));

    c = capture(dir);
    expect(await main(['analyse', 'out/raster.mimir', '--json'], c.io)).toBe(0);
    expect(JSON.parse(c.lines.join('\n')).entry).toBe(0x0810);
    expect(JSON.parse(c.lines.join('\n')).packing).toEqual([null]);
    // (a project file of an older Mimir)
    copyFileSync(join(dir, 'out/raster.mimir'), join(dir, 'raster.mimir.json'));
    c = capture(dir);
    expect(await main(['analyse', 'raster.mimir.json', '--json'], c.io)).toBe(0);
    expect(JSON.parse(c.lines.join('\n')).entry).toBe(0x0810);
  });

  it('analyses a cartridge (every bank, or one of them), verifies the image rebuilt and exports it', async () => {
    const crt = join(__dirname, '../../../fixtures/crt/mimir-demo.crt');
    let c = capture(dir);
    expect(await main(['analyse', crt], c.io)).toBe(0);
    expect(c.lines).toContain('[ok  ] Cartridge: "CBM80" at $8004, cold start $8009, warm start $8034');
    expect(c.lines.join('\n')).toMatch(/\$8000-\$8003 {2}Word table {4}cart_vectors/);

    c = capture(dir);
    expect(await main(['verify', crt], c.io)).toBe(0);
    // every bank, each a space of its own (13.9b)
    expect(c.lines).toEqual(['OK   bank00_8000.asm: 8192/8192 bytes identical to bank00_8000.prg (built-in assembler)', 'OK   bank01_8000.asm: 8192/8192 bytes identical to bank01_8000.prg (built-in assembler)', 'OK   mimir-demo.crt: 16480/16480 bytes identical to mimir-demo.crt (the cartridge rebuilt from the chips)']);

    c = capture(dir);
    expect(await main(['export', crt, '--bank', '1', '-o', 'cart'], c.io)).toBe(0);
    const files = readdirSync(join(dir, 'cart'), { recursive: true }).map(String).map(f => f.replace(/\\/g, '/'));
    expect(files).toEqual(expect.arrayContaining(['bank01_8000.asm', 'mimir-demo.crt.asm', 'banks/bank00_8000.bin', 'out/mimir-demo.crt', 'original/mimir-demo.crt', 'mimir-demo.mimir']));
    expect(readFileSync(join(dir, 'cart', 'out', 'mimir-demo.crt'))).toEqual(readFileSync(crt));

    c = capture(dir);
    expect(await main(['analyse', crt, '--bank', '7'], c.io)).toBe(2);
    expect(c.lines).toEqual(['ERR mimir: mimir-demo.crt has no bank 7']);
  });

  it('opens a cartridge image cut short repaired, and says what was wrong with it', async () => {
    // an 8 KB ROM under a header for 16 KB: EXROM and GAME low, a CHIP of $4000 bytes, the file ends after 8 KB of them
    const image = new Uint8Array(0x50 + 0x2000).fill(0xea, 0x50);
    const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) image[at + i] = s.charCodeAt(i); };
    text(0, 'C64 CARTRIDGE   '); image[0x13] = 0x40; image[0x14] = 1;
    text(0x40, 'CHIP'); image[0x46] = 0x40; image[0x47] = 0x10; image[0x4c] = 0x80; image[0x4e] = 0x40;
    image.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30, 0xee, 0x20, 0xd0, 0x4c, 0x09, 0x80], 0x50);
    writeFileSync(join(dir, 'cut.crt'), image);
    let c = capture(dir);
    expect(await main(['verify', 'cut.crt'], c.io)).toBe(0);
    expect(c.lines[0]).toMatch(/^ERR warning: cut\.crt says its CHIP packet 0 holds 16 KB, but the file ends after 8 KB of them: it is opened with the 8 KB it has, as the 8K cartridge it is/);
    expect(c.lines.slice(1)).toEqual(['OK   bank00_8000.asm: 8192/8192 bytes identical to bank00_8000.prg (built-in assembler)', 'OK   cut.crt: 8272/8272 bytes identical to cut.crt (the cartridge rebuilt from the chips)']);
    // the export writes the corrected image: an 8K cartridge (GAME high, a CHIP of $2000 bytes)
    c = capture(dir);
    expect(await main(['export', 'cut.crt', '-o', 'cutout'], c.io)).toBe(0);
    const out = readFileSync(join(dir, 'cutout', 'out', 'cut.crt'));
    expect([out.length, out[0x19], out[0x46], out[0x47], out[0x4e], out[0x4f]]).toEqual([0x2050, 1, 0x20, 0x10, 0x20, 0x00]);
  });

  it('says when a PRG is packed', async () => {
    const packed = join(__dirname, '../../../fixtures/prg/packed-demo.prg');
    let c = capture(dir);
    expect(await main(['analyse', packed], c.io)).toBe(0);
    expect(c.lines.join('\n')).toMatch(/\[pack\] packed-demo\.prg is packed: \d+% of the file looks compressed .* Unpack it \(mimir unpack packed-demo\.prg\)/);
    c = capture(dir);
    expect(await main(['analyse', packed, '--json'], c.io)).toBe(0);
    expect(JSON.parse(c.lines.join('\n')).packing[0]).toMatchObject({ verdict: 'packed', decruncher: 0x080d, signature: null });
  });

  it('unpacks a packed PRG with Sindri and prints its layers', async () => {
    const packed = join(__dirname, '../../../fixtures/prg/packed-demo.prg');
    let c = capture(dir);
    expect(await main(['unpack', packed, '-o', 'unpacked.prg', '--no-roms'], c.io)).toBe(0);
    expect(c.lines.join('\n')).toMatch(/^packed-demo\.prg: \$0801-\$390c \(12\.3 KB\), 10 SYS2061\nROMs: stand-ins \(no ROM files\)\nlayer 0  \$080d  start  /);
    expect(c.lines.join('\n')).toContain('layer 2  $0810  jmp from $036f  program');
    expect(c.lines.at(-1)).toBe(`Wrote ${join(dir, 'unpacked.prg')} (12289 bytes, start $0810)`);
    c = capture(dir);
    expect(await main(['analyse', 'unpacked.prg', '--json'], c.io)).toBe(0);
    expect(JSON.parse(c.lines.join('\n'))).toMatchObject({ entry: 0x0810, packing: [null] });
    // the demo itself is not packed: nothing is written
    c = capture(dir);
    expect(await main(['unpack', 'unpacked.prg', '-o', 'again.prg'], c.io)).toBe(1);
    expect(c.lines.join('\n').split('\n').at(-1)).toBe('not packed: it ran as it is and never jumped into code it wrote');
    expect(existsSync(join(dir, 'again.prg'))).toBe(false);
  });

  it('unpacks a D64\'s first PRG with the disk in the drive', async () => {
    const disk = join(__dirname, '../../../fixtures/d64/mimir-demo.d64');
    const c = capture(dir);
    expect(await main(['unpack', disk, '--file', 'sprite', '-o', 'sprite.prg'], c.io)).toBe(1);
    expect(c.lines.join('\n')).toMatch(/^mimir-demo\.d64: "SPRITE": \$c000-/);
    c.lines.length = 0;
    expect(await main(['unpack', disk, '--file', 'nothing'], c.io)).toBe(2);
    expect(c.lines).toEqual(['ERR no PRG named "nothing" on mimir-demo.d64']);
  });

  it('opens a G64 made without the key track its drive code looks for with the track put back, and says so', async () => {
    // fixtures/d64/keytrack-demo.g64 (packages/core/test/keytrack.test.ts): track 41 nothing but zero bytes, and a
    // program whose drive code wants bytes of $AC there
    const disk = join(__dirname, '../../../fixtures/d64/keytrack-demo.g64');
    const c = capture(dir);
    expect(await main(['unpack', disk, '--no-roms'], c.io)).toBe(1);
    expect(c.lines[0]).toMatch(/^ERR warning: keytrack-demo\.g64 has no data on track 41, where the disk's own drive code looks for its key: bytes of \$AC read with no SYNC \(lda \$1c01 \/ cmp #\$ac in the file BOOT, kept XORed with \$05\)\. .* filled with that bit pattern as the image is opened, .*; the file is not changed$/);
    expect(c.lines.slice(1).join('\n')).toMatch(/^keytrack-demo\.g64: "BOOT": \$0801-/);
    // a disk with nothing to put back is opened with no warning
    c.lines.length = 0;
    await main(['unpack', join(__dirname, '../../../fixtures/d64/paraprotect-demo.g64'), '--no-roms'], c.io);
    expect(c.lines.some(l => l.startsWith('ERR warning:'))).toBe(false);
  });

  it('unpacks a TAP\'s first program with the tape in the datasette: its loader reads the next file', async () => {
    const tape = join(__dirname, '../../../fixtures/tap/mimir-demo.tap');
    const c = capture(dir);
    expect(await main(['unpack', tape, '-o', 'from-tape.prg', '--no-roms'], c.io)).toBe(0);
    const out = c.lines.join('\n');
    expect(out).toMatch(/^mimir-demo\.tap: "MIMIR TAPE": \$02a7-\$0303/);
    expect(out).toMatch(/Tape: datasette: the tape stood after the file \([\d.]+ s\), played [\d.]+ s/);
    expect(c.lines.at(-1)).toBe(`Wrote ${join(dir, 'from-tape.prg')} (12289 bytes, start $0810)`);
    c.lines.length = 0;
    expect(await main(['unpack', tape, '--file', 'nothing'], c.io)).toBe(2);
    expect(c.lines).toEqual(['ERR no program named "nothing" on mimir-demo.tap']);
  });

  it('unpacks a T64\'s first program with the T64 in the datasette: its LOAD from the tape reads the next file', async () => {
    const tape = join(__dirname, '../../../fixtures/t64/mimir-demo.t64');
    const c = capture(dir);
    expect(await main(['unpack', tape, '-o', 'from-t64.prg', '--no-roms'], c.io)).toBe(0);
    const out = c.lines.join('\n');
    expect(out).toMatch(/^mimir-demo\.t64: "MIMIR BOOT": \$0801-/);
    expect(out).toContain('Tape: datasette: a T64 of 3 files, the tape stood after the file (before file 2), now before file 3');
    // (the tape buffer at $033c holds the demo's header after LOAD, as a TAP's KERNAL LOAD leaves it too)
    expect(out).toContain('saved layer 2: $033c-$37ff');
    expect(c.lines.at(-1)).toBe(`Wrote ${join(dir, 'from-t64.prg')} (13510 bytes, start $0810)`);
    c.lines.length = 0;
    // a file picked by its name: the sine table is no program that starts
    expect(await main(['unpack', tape, '--file', 'mimir s*', '-o', 'sine.prg', '--no-roms'], c.io)).toBe(1);
    expect(c.lines[0]).toMatch(/^mimir-demo\.t64: "MIMIR SINE": \$4000-\$41ff/);
  });

  it('measures the analysis against what the program did when it ran, and counts the problems by kind', async () => {
    let c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms'], c.io)).toBe(0);
    expect(c.lines.slice(0, 5).join('\n')).toMatch(new RegExp([
      String.raw`^demo\.prg \(the run: settled after [\d.]+ s\)`,
      String.raw`  ran (\d+) instruction starts: 100\.0 % found, 0 out of step, 0 as data`,
      String.raw`  read \d+ bytes as data only: 0 as code \(0 of them copied to run elsewhere\)`,
      String.raw`  \d+ bytes of code: [\d.]+ % not touched by the run`,
      '  0 problems$',
    ].join('\n')));
    expect(c.lines.slice(-5, -4)).toEqual(['1 program']);
    c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms', '--json'], c.io)).toBe(0);
    const j = JSON.parse(c.lines.join('\n'));
    expect(j.files[0]).toMatchObject({ file: 'demo.prg', stop: 'settled', missed: 0, outOfStep: 0, problems: {} });
    expect(j.total.ran).toBe(j.files[0].found);
    expect(j.codes.jam).toBe('a code path reaches a JAM opcode');
    // the deep analysis: its problems gone, solved or decided, and its decisions against the run
    c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms', '--deep'], c.io)).toBe(0);
    expect(c.lines).toContain('  deep: 0 problems gone, 0 solved and 0 decided; 0 new');
    expect(c.lines).toContain('  deep decisions that ran: 0 of 0 guesses left out, 0 of 0 sides left out, 0 of 0 routines taken to be put in place at run time');
    c = capture(dir);
    expect(await main(['measure', 'nothing-here'], c.io)).toBe(2);
  });

  it('measures the analysis seeded from a run: from the whole run all of it is found, and from a part of it what the part did not see is measured apart', async () => {
    let c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms', '--seed', '1'], c.io)).toBe(0);
    expect(c.lines).toContainEqual(expect.stringMatching(/^ {2}seed: [1-9]\d* instruction starts and \d+ bytes only read, from a run of [\d.]+ s$/));
    expect(c.lines).toContainEqual(expect.stringMatching(/^ {2}seeded: 100\.0 % found, 0 out of step, 0 as data; 0 bytes only read as code; \d+ problems$/));
    // all the run saw is in the seed: nothing is left to measure apart
    expect(c.lines).toContainEqual(expect.stringMatching(/^ {2}not in the seed: ran 0 instruction starts: .* \(0 and 0 as data\)$/));
    c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms', '--seed', '0.01', '--json'], c.io)).toBe(0);
    const j = JSON.parse(c.lines.join('\n'));
    const s = j.files[0].seed;
    expect(s.starts).toBeGreaterThan(0);
    expect(s.seeded.ran).toBe(j.files[0].ran);
    // what the short run did not see, measured with and without the seed
    expect(s.unseenStatic.ran).toBe(s.unseenSeeded.ran);
    expect(s.unseenStatic.ran).toBeLessThan(j.files[0].ran);
    expect(j.total.seed.starts).toBe(s.starts);
    c = capture(dir);
    expect(await main(['measure', 'demo.prg', '--no-roms', '--seed', '2'], c.io)).toBe(2);
    expect(c.lines).toContainEqual(expect.stringMatching(/^ERR --seed takes the part of the run/));
  });

  it('counts the disks each loader\'s reader takes in a folder', async () => {
    const fixtures = join(__dirname, '../../../fixtures/d64');
    let c = capture(fixtures);
    expect(await main(['disks', '.', '--list'], c.io)).toBe(0);
    const out = c.lines.join('\n');
    expect(out).toMatch(/^covert {7}covert-demo\.d64: version 2, 3 files packed \(Exomizer 1\/2, Exomizer 3, Pucrunch\), 1 load call read from the code; found by files, laid out by makedisk$/m);
    expect(out).toMatch(/^krill {8}krill-demo\.d64: 2 of 3 files packed with its ZX0$/m);
    expect(out).toMatch(/^covert +1 disks, +1 different$/m);
    expect(out).toMatch(/^\d+ disk images$/m);
    c = capture(fixtures);
    expect(await main(['disks', 'covert-demo.d64', '--json'], c.io)).toBe(0);
    expect(JSON.parse(c.lines.join('\n')).readers).toContainEqual({ reader: 'covert', disks: 1, different: 1 });
  });

  it('rejects unknown settings and commands', async () => {
    let c = capture(dir);
    expect(await main(['verify', 'demo.prg', '--set', 'nope=1'], c.io)).toBe(2);
    c = capture(dir);
    expect(await main(['frobnicate'], c.io)).toBe(2);
  });
});
