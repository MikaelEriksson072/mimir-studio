/* Integration (spec 13.5w): the programs that show a picture with sprites in its borders, built by the real KickAss.jar and
 * 64tass to the bytes of Mimir's own .prg, and shown by the real VICE (x64sc) pixel for pixel as borderPixels says a C64
 * shows them, the borders with them. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install
 * folders). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { borderProgram, borderSource } from '../src/asm-border';
import { borderPixels, convertBordered, type BorderPicture } from '../src/c64/picture-border';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang } from '../src/types';
import { matProgram, matSource } from '../src/asm-converted';
import { convertSprites, type SpriteMat } from '../src/c64/picture-sprites';
import { borderStripOf as strip, shapeOf, strongBorder, strongWhole, wholePixels } from './helpers/border';
import { colourfulPicture } from './helpers/picture';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
/** the 16 colours as VICE writes them in a picture (its default palette) */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];
const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});


interface Shown { name: string; source: (l: ScriptLang) => string; prg: () => Uint8Array; screen: () => Uint8Array }
const shown = (name: string, m: BorderPicture): Shown => ({ name, source: l => borderSource(m, l, { name: 'a "picture".png' }), prg: () => borderProgram(m, { name: 'a "picture".png' }), screen: () => borderPixels(m) });
const whole = (name: string, m: SpriteMat): Shown => ({ name, source: l => matSource(m, l, { name: 'a "picture".png' }), prg: () => matProgram(m, { name: 'a "picture".png' }), screen: () => wholePixels(m) });
const big = { layers: 'mc', wide: true, tall: true } as const;
const SHOWN: Shown[] = [
  shown('sides, multicolour', strongBorder(shapeOf(strip('mc', false), null), 'mc')),
  shown('sides, hires over multicolour, a hires picture', strongBorder(shapeOf(strip('both', true), null), 'hires')),
  shown('above and below, multicolour', strongBorder(shapeOf(null, strip('mc', true)), 'mc')),
  shown('above and below, hires over multicolour, a hires picture', strongBorder(shapeOf(null, strip('both', false), 90), 'hires')),
  shown('all four, multicolour twice as wide', strongBorder(shapeOf(strip('mc', true), strip('mc', true)), 'mc')),
  shown('all four, two layers and one, a hires picture', strongBorder(shapeOf(strip('both', true), strip('hires', false), 250), 'hires')),
  shown('all four, four narrow ones at the sides', strongBorder(shapeOf(strip('mc', false), strip('both', true)), 'mc')),
  shown('sides, twice as high', strongBorder(shapeOf(strip('mc', false, true), null), 'mc')),
  shown('above and below, twice as wide and high, a hires picture', strongBorder(shapeOf(null, strip('mc', true, true)), 'hires')),
  shown('all four, twice as wide and high', strongBorder(shapeOf(strip('mc', true, true), strip('mc', true, true)), 'mc')),
  shown('all four, only the sides twice as high, a hires picture', strongBorder(shapeOf(strip('both', true, true), strip('hires', true), 200), 'hires')),
  shown('all four, only the ends twice as high', strongBorder(shapeOf(strip('mc', false), strip('mc', true, true)), 'mc')),
  ...[false, true].flatMap(hires => [true, false].map(tall => whole(`the whole screen, ${hires ? 'hires' : 'multicolour'}${tall ? ', twice as high' : ''}`, strongWhole(hires, tall)))),
  whole('a converted picture over the whole screen', convertSprites(colourfulPicture(), { whole: true, tall: true, fit: 'fill', size: 1.1, y: 12 }).mat),
  shown('a converted picture, its borders twice as wide and high', convertBordered(colourfulPicture(), { format: 'koala', side: big, ends: big }).made),
  shown('a converted picture', convertBordered(colourfulPicture(), { format: 'koala' }).made),
  shown('a converted hires picture', convertBordered(colourfulPicture(), { format: 'art', side: { layers: 'hires', wide: null, tall: false }, ends: { layers: 'both', wide: null, tall: false }, size: 1.2, y: -20, border: 11 }).made),
];
const inDir = async (fn: (dir: string) => Promise<void>) => { const dir = await mkdtemp(join(tmpdir(), 'mimir-converted-')); try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } };


describe.skipIf(!kick)('with the real Kick Assembler', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    await writeVfs(dir, { 'main.asm': s.source('kickass') });
    const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' }), at = join(dir, 'out', 'main.prg');
    expect(existsSync(at), r.output).toBe(true);
    expect(Buffer.compare(await readFile(at), s.prg())).toBe(0);
  }), 120_000);
});
describe.skipIf(!tass)('with the real 64tass', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    await writeVfs(dir, { 'main.asm': s.source('64tass') });
    const r = await run(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], dir);
    expect(r.code, r.out).toBe(0);
    expect(Buffer.compare(await readFile(join(dir, 'main.prg')), s.prg())).toBe(0);
  }), 60_000);
});
describe.skipIf(!vice)('in the real VICE', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    const png = join(dir, 'shot.png'), prg = join(dir, 'show.prg');
    await writeFile(prg, s.prg());
    const r = await run(vice!, ['-config', join(dir, 'vice.ini'), '-default', '-console', '-warp', '-sounddev', 'dummy', '+confirmonexit', '-autostartprgmode', '1', '-limitcycles', '9000000', '-exitscreenshot', png, '-autostart', prg], dir);
    expect(existsSync(png), `VICE: ${r.code} ${r.out.slice(-400)}`).toBe(true);
    const shot = readPng(new Uint8Array(await readFile(png))), want = s.screen();
    expect([shot.width, shot.height]).toEqual([VIC_SCREEN.width, VIC_SCREEN.height]);
    const w = VIC_SCREEN.width, got = (x: number, y: number) => VICE_RGB.indexOf(shot.pixel(x, y).join(','));
    let differ = 0, at = '';
    for (let y = 0; y < VIC_SCREEN.height; y++) for (let x = 0; x < w; x++) if (got(x, y) !== want[y * w + x] && differ++ < 6) at += ` (${x}, ${y}) ${got(x, y)} for ${want[y * w + x]}`;
    expect(differ, at).toBe(0);
  }), 120_000);
});
