/* Integration (spec 10.8): the pictures' viewers among the Assembler's templates, built by the real KickAss.jar and
 * 64tass to the bytes Mimir's own check gives, and shown by the real VICE (x64sc) pixel for pixel as the converter says a
 * C64 shows the picture. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install folders). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAsm } from '../src/asm-project';
import { ASM_TEMPLATES, asmTemplateFile } from '../src/asm-templates';
import { CONV_FORMAT_LIST, CONV_FORMATS, convertPicture, convFile, convFrames, type ConvFormat } from '../src/c64/picture-convert';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang, Vfs } from '../src/types';
import { colourfulPicture } from './helpers/picture';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
const W = 320, H = 200;
/** the 16 colours as VICE writes them in a picture (its default palette) */
const VICE_RGB = ['0,0,0', '255,255,255', '175,60,88', '126,243,214', '170,64,245', '98,213,50', '44,61,236', '255,255,70', '183,99,30', '119,83,0', '238,123,149', '98,98,98', '148,148,148', '183,255,134', '115,133,255', '205,205,205'];

const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});

/** a program that shows a picture of the format, built in `dir` with the real assembler, against Mimir's check */
async function build(format: ConvFormat, lang: ScriptLang, dir: string) {
  const p = convertPicture(colourfulPicture(), { format, fit: 'stretch' }).picture, bytes = convFile(p, format), k = lang === 'kickass';
  const t = ASM_TEMPLATES.find(x => x.id === CONV_FORMATS[format].mode)!, pic = `picture.${CONV_FORMATS[format].ext}`;
  const top = k ? ['BasicUpstart2(start)'] : ['        * = $0801', '        .byte $0b, $08, $ea, $07, $9e', '        .text "2061"', '        .byte 0, 0, 0'];
  const vfs: Vfs = { 'main.asm': [...top, 'start:', `        jsr ${t.init}`, '        rts', k ? `#import "${t.file}"` : `        .include "${t.file}"`, ''].join('\n'), [t.file]: asmTemplateFile(t.id, lang, {}, { file: pic, bytes }).text, [pic]: bytes };
  await writeVfs(dir, vfs);
  const prgPath = k ? join(dir, 'out', 'main.prg') : join(dir, 'main.prg');
  if (k) { const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' }); expect(existsSync(prgPath), r.output).toBe(true); }
  else { const r = await run(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], dir); expect(r.code, r.out).toBe(0); }
  const prg = new Uint8Array(await readFile(prgPath)), load = prg[0] | (prg[1] << 8), c = checkAsm(vfs, 'main.asm', lang);
  expect(c.ok, c.problems.map(x => x.msg).join('; ')).toBe(true);
  let differ = 0;
  for (let a = 0; a < 0x10000; a++) if (c.asm.written[a] && prg[a - load + 2] !== c.asm.mem[a]) differ++;
  expect(differ, `${format} ${lang}`).toBe(0);
  return { prgPath, frames: convFrames(p), fli: ['fli', 'afli', 'ifli'].includes(CONV_FORMATS[format].mode) };
}

for (const lang of ['kickass', '64tass'] as const) describe.skipIf(lang === 'kickass' ? !kick : !tass)(`the pictures' templates with the real ${lang === 'kickass' ? 'Kick Assembler' : '64tass'}${vice ? ' and VICE' : ''}`, () => {
  for (const f of CONV_FORMAT_LIST) it.concurrent(`${CONV_FORMATS[f].label} (.${CONV_FORMATS[f].ext})`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-pictures-'));
    try {
      const b = await build(f, lang, dir);
      if (!vice || lang !== 'kickass') return;
      const png = join(dir, 'shot.png');
      const r = await run(vice, ['-config', join(dir, 'vice.ini'), '-default', '-console', '-warp', '-sounddev', 'dummy', '+confirmonexit', '-autostartprgmode', '1', '-limitcycles', '10000000', '-exitscreenshot', png, '-autostart', b.prgPath], dir);
      expect(existsSync(png), `VICE: ${r.code} ${r.out.slice(-400)}`).toBe(true);
      const shot = readPng(new Uint8Array(await readFile(png)));
      expect([shot.width, shot.height]).toEqual([VIC_SCREEN.width, VIC_SCREEN.height]);
      // (a FLI picture's first line is an ordinary bad line: its first 24 pixels are the file's own)
      const n = b.frames.map(fr => Array.from({ length: H }, (_, y) => { let d = 0; for (let x = b.fli && !y ? 25 : 0; x < W; x++) if (shot.pixel(32 + x, 51 - VIC_SCREEN.firstLine + y).join(',') !== VICE_RGB[fr[y * W + x]]) d++; return d; }));
      // (VICE ends in the middle of a frame: two frames shown in turn are the new one down to the beam, the old one below)
      const least = Array.from({ length: H + 1 }, (_, at) => Math.min(...n.map((a, k) => { const o = n[(k + 1) % n.length]; let d = 0; for (let y = 0; y < H; y++) d += y < at ? a[y] : o[y]; return d; })));
      expect(Math.min(...least), `pixels that differ from each frame: ${n.map(a => a.reduce((x, y) => x + y, 0)).join(', ')}`).toBe(0);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }, 120_000);
});
