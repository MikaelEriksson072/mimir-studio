/* Integration (spec 10.6, 10.7): the blocks Insert block writes of a picture of characters or sprites, as lines and read from a
 * file of the project, built by the real KickAss.jar and 64tass to the bytes Mimir's own assembler makes, and shown by the
 * real VICE (x64sc) from their labels, pixel for pixel as the picture is. Runs what is found (KICKASS_JAR, JAVA, TASS64,
 * VICE env vars or the usual install folders). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAsm } from '../src/asm-project';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { gfxPicBytes } from '../src/gfx-pic';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang } from '../src/types';
import { showProgram, SHOWN, shownScreen } from './helpers/gfx-pic-show';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
/** the 16 colours as VICE writes them in a picture (its default palette) */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];
const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});
const inDir = async (fn: (dir: string) => Promise<void>) => { const dir = await mkdtemp(join(tmpdir(), 'mimir-gfxpic-')); try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } };
const files = (s: (typeof SHOWN)[number], lang: ScriptLang, file: boolean) => ({ 'main.asm': showProgram(s.pic, lang, file ? 'pic.bin' : null), 'pic.bin': gfxPicBytes(s.pic, {}) });
const own = (s: (typeof SHOWN)[number]) => checkAsm(files(s, 'kickass', false), 'main.asm', 'kickass').asm.prg!;

describe.skipIf(!kick)('with the real Kick Assembler', () => {
  for (const s of SHOWN) for (const file of [false, true]) it.concurrent(`${s.name}${file ? ', from a file' : ''}`, () => inDir(async dir => {
    await writeVfs(dir, files(s, 'kickass', file));
    const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' }), at = join(dir, 'out', 'main.prg');
    expect(existsSync(at), r.output).toBe(true);
    expect(Buffer.compare(await readFile(at), own(s))).toBe(0);
  }), 120_000);
});
describe.skipIf(!tass)('with the real 64tass', () => {
  for (const s of SHOWN) for (const file of [false, true]) it.concurrent(`${s.name}${file ? ', from a file' : ''}`, () => inDir(async dir => {
    await writeVfs(dir, files(s, '64tass', file));
    const r = await run(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], dir);
    expect(r.code, r.out).toBe(0);
    expect(Buffer.compare(await readFile(join(dir, 'main.prg')), own(s))).toBe(0);
  }), 60_000);
});
describe.skipIf(!vice)('in the real VICE', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    const png = join(dir, 'shot.png'), prg = join(dir, 'show.prg');
    await writeFile(prg, own(s));
    const r = await run(vice!, ['-config', join(dir, 'vice.ini'), '-default', '-console', '-warp', '-sounddev', 'dummy', '+confirmonexit', '-autostartprgmode', '1', '-limitcycles', '9000000', '-exitscreenshot', png, '-autostart', prg], dir);
    expect(existsSync(png), `VICE: ${r.code} ${r.out.slice(-400)}`).toBe(true);
    const shot = readPng(new Uint8Array(await readFile(png))), want = shownScreen(s.pic);
    expect([shot.width, shot.height]).toEqual([VIC_SCREEN.width, VIC_SCREEN.height]);
    let differ = 0;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) if (shot.pixel(32 + x, 51 - VIC_SCREEN.firstLine + y).join(',') !== VICE_RGB[want[y * 320 + x]]) differ++;
    expect(differ).toBe(0);
  }), 120_000);
});
