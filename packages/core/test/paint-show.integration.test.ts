/* Integration (spec 10.12): the programs that show a picture of Paint's, its layers of sprites, its borders and its animation, built
 * by the real KickAss.jar and 64tass to the bytes of Mimir's own .prg, and shown by the real VICE (x64sc) pixel for pixel as Paint
 * shows them. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install folders). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import { newPaint, paintShow, playOrder, withCel, type PaintDoc, type PaintShow } from '../src/paint';
import { BORDERS, chance, dots, frames, noise, over, screens, stills } from './helpers/paint-show';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
/** the 16 colours as VICE writes them in a picture (its default palette) */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];
const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});

/** animations that are played once: their last frame stands, and is what VICE's picture has */
function once(): [name: string, d: PaintDoc, fast?: boolean][] {
  const r = chance(23), base = (mode: PaintDoc['mode'], more: object = {}, hold = 0.3): PaintDoc => { const d = { ...newPaint({ mode, name: 'a "moving" one', bg: 6, border: 14 }), ...more } as PaintDoc; return withCel(d, 0, 'l1', { px: noise(d, r, hold) }); };
  const end = (d: PaintDoc): PaintDoc => ({ ...d, clips: [{ name: 'once', from: 0, to: d.frames.length - 1, way: 'once' }] });
  return [
    ['an animation: sprites and a few cells', end(frames(over(base('mc'), r, { x: 100, y: 60, cols: 3, rows: 2, mc: true }), 5, 4, (x, f) => withCel(withCel(x, f, 'l2', { px: dots(x, 'l2', r) }), f, 'l1', { px: noise(x, chance(40 + f), 0.02) })))],
    ['an animation: out in the open borders', end(frames(over(base('hires', BORDERS), r, { x: 250, y: 150, cols: 2 }), 7, 2, (x, f) => withCel(x, f, 'l2', { px: x.frames[0].cels.l2.px, x: 250 + f * 9, y: 150 + f * 11 })))],
    ['an animation: characters', end(frames(base('text', {}, 0.1), 4, 3, (x, f) => withCel(x, f, 'l1', { px: noise(x, chance(60 + f), 0.06) })))],
    ['an animation: characters, every frame in memory', end(frames(base('text', {}, 0.2), 12, 3, (x, f) => withCel(x, f, 'l1', { px: noise(x, chance(80 + f), 0.2) }))), true],
  ];
}
interface Shown { name: string; made: PaintShow; screen: Uint8Array }
const SHOWN: Shown[] = [...stills().map(([name, d]) => [name, d, false] as const), ...once()].map(([name, d, fast]) => {
  const order = playOrder(d, d.clips[0] ?? null), made = paintShow(d, { ...order, fast });
  if ('problem' in made) throw new Error(`${name}: ${made.problem}`);
  return { name, made, screen: screens(d, order.frames[order.frames.length - 1])[0] };
});
const inDir = async (fn: (dir: string) => Promise<void>) => { const dir = await mkdtemp(join(tmpdir(), 'mimir-paint-')); try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } };

describe.skipIf(!kick)('with the real Kick Assembler', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    await writeVfs(dir, { 'main.asm': s.made.source('kickass') });
    const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' }), at = join(dir, 'out', 'main.prg');
    expect(existsSync(at), r.output).toBe(true);
    expect(Buffer.compare(await readFile(at), s.made.program())).toBe(0);
  }), 120_000);
});
describe.skipIf(!tass)('with the real 64tass', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    await writeVfs(dir, { 'main.asm': s.made.source('64tass') });
    const r = await run(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], dir);
    expect(r.code, r.out).toBe(0);
    expect(Buffer.compare(await readFile(join(dir, 'main.prg')), s.made.program())).toBe(0);
  }), 60_000);
});
describe.skipIf(!vice)('in the real VICE', () => {
  for (const s of SHOWN) it.concurrent(s.name, () => inDir(async dir => {
    const png = join(dir, 'shot.png'), prg = join(dir, 'show.prg');
    await writeFile(prg, s.made.program());
    const r = await run(vice!, ['-config', join(dir, 'vice.ini'), '-default', '-console', '-warp', '-sounddev', 'dummy', '+confirmonexit', '-autostartprgmode', '1', '-limitcycles', '9000000', '-exitscreenshot', png, '-autostart', prg], dir);
    expect(existsSync(png), `VICE: ${r.code} ${r.out.slice(-400)}`).toBe(true);
    const shot = readPng(new Uint8Array(await readFile(png)));
    let differ = 0, at = '';
    for (let y = 0; y < 272; y++) for (let x = 0; x < 384; x++) { const got = VICE_RGB.indexOf(shot.pixel(x, y).join(',')), want = s.screen[y * 384 + x]; if (got !== want && differ++ < 6) at += ` (${x}, line ${y + 16}) ${got} for ${want}`; }
    // (what there is no time for is counted, and no more than that is otherwise)
    expect(differ, at).toBe(s.made.off);
  }), 120_000);
});
