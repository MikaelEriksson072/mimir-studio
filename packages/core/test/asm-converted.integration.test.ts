/* Integration (spec 13.5w): the programs that show what Convert picture made of sprites and characters, built by the real
 * KickAss.jar and 64tass to the bytes of Mimir's own .prg, and shown by the real VICE (x64sc) pixel for pixel as the
 * converter says a C64 shows them. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install
 * folders). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { charProgram, charSource, matProgram, matSource } from '../src/asm-converted';
import { charPixels, convertChars } from '../src/c64/picture-chars';
import { convertSprites, matPixels, matSize, type SpriteOptions } from '../src/c64/picture-sprites';
import { matLeft, matTop } from '../src/c64/sprite-mat';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang } from '../src/types';
import { colourfulPicture } from './helpers/picture';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
const W = 320, H = 200;
/** the 16 colours as VICE writes them in a picture (its default palette) */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];
const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});

/** what is shown: its source in each language, its .prg, and the 320 × 200 pixels inside the border */
interface Shown { name: string; source: (l: ScriptLang) => string; prg: () => Uint8Array; screen: () => Uint8Array }
const mats: Partial<SpriteOptions>[] = [
  { cols: 8, rows: 9, multi: 1 }, { cols: 4, rows: 9, hires: 1, multi: 1 }, { cols: 4, rows: 10, multi: 2 }, { cols: 2, rows: 4, multi: 4 }, { cols: 1, rows: 4, multi: 8, wide: true }, { cols: 7, rows: 5, multi: 1, wide: true, tall: true }, { cols: 8, rows: 1, hires: 1, multi: 0 },
];
const SHOWN: Shown[] = [
  ...mats.map((o): Shown => {
    const { mat: m } = convertSprites(colourfulPicture(), { hires: 0, fit: 'stretch', ...o });
    return {
      name: `sprites, ${m.cols} × ${m.rows}, ${m.hires} hires and ${m.multi} multicolour${m.wide ? ', expanded' : ''}`, source: l => matSource(m, l, { name: 'a "picture".png' }), prg: () => matProgram(m, { name: 'a "picture".png' }),
      screen: () => {
        const px = matPixels(m), { width, height } = matSize(m), out = new Uint8Array(W * H).fill(m.bg);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const mx = x + 24 - matLeft(m), my = y + 51 - matTop(m), v = mx < 0 || my < 0 || mx >= width || my >= height ? -1 : px[Math.floor(my / (m.tall ? 2 : 1)) * m.cols * 24 + Math.floor(mx / (m.wide ? 2 : 1))]; if (v >= 0) out[y * W + x] = v; }
        return out;
      },
    };
  }),
  ...(['hires', 'multi', 'ecm'] as const).map((mode): Shown => {
    const { pic: p } = convertChars(colourfulPicture(), { mode, fit: 'stretch', ...(mode === 'multi' ? { cols: 30, rows: 11 } : {}) }), w = p.cols * 8, left = (40 - p.cols) * 4, top = Math.floor((25 - p.rows) / 2) * 8;
    return {
      name: `characters, ${mode}, ${p.cols} × ${p.rows}`, source: l => charSource(p, l), prg: () => charProgram(p),
      screen: () => { const px = charPixels(p), out = new Uint8Array(W * H).fill(p.bgs[0]); for (let y = 0; y < p.rows * 8; y++) out.set(px.subarray(y * w, (y + 1) * w), (top + y) * W + left); return out; },
    };
  }),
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
    let differ = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (shot.pixel(32 + x, 51 - VIC_SCREEN.firstLine + y).join(',') !== VICE_RGB[want[y * W + x]]) differ++;
    expect(differ).toBe(0);
  }), 120_000);
});
