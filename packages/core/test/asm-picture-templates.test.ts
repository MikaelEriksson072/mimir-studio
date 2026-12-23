/* The pictures' viewers among the Assembler's templates (asm-picture-templates.ts, spec 10.8): a picture Convert picture
 * makes of every format, shown by its mode's template in the whole C64 pixel for pixel as the converter says a C64 shows
 * it, in Kick Assembler and 64tass; a key gives the text screen back. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { ASM_TEMPLATES, asmTemplateFile } from '../src/asm-templates';
import { isPictureFile, pictureFileFormat, pictureFileMode, readPictureFile } from '../src/asm-picture-templates';
import { checkAsm } from '../src/asm-project';
import { CONV_FORMAT_LIST, CONV_FORMATS, convertPicture, convFile, convFrames, type ConvFormat, type ConvPicture } from '../src/c64/picture-convert';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { findC64Roms } from '../src/node';
import type { ScriptLang } from '../src/types';
import { colourfulPicture } from './helpers/picture';

const roms = findC64Roms();
const W = 320, H = 200, X0 = 32, Y0 = 51 - VIC_SCREEN.firstLine;

const made = new Map<ConvFormat, { p: ConvPicture; file: Uint8Array; frames: Uint8Array[] }>();
function converted(format: ConvFormat) {
  if (!made.has(format)) { const p = convertPicture(colourfulPicture(), { format, fit: 'stretch' }).picture; made.set(format, { p, file: convFile(p, format), frames: convFrames(p) }); }
  return made.get(format)!;
}
/** a program that shows the picture `bytes`, in the format's template, and goes on in its loop */
function program(format: ConvFormat, lang: ScriptLang, bytes = converted(format).file, edit: (s: string) => string = s => s) {
  const id = CONV_FORMATS[format].mode, t = ASM_TEMPLATES.find(x => x.id === id)!, pic = `picture.${CONV_FORMATS[format].ext}`;
  const text = edit(asmTemplateFile(id, lang, { border: 6 }, { file: pic, bytes }).text);
  const c = checkAsm({ 'main.asm': ['* = $1000', 'start:', `        jsr ${t.init}`, 'done:', '        inc $c000', '        jmp done', lang === 'kickass' ? `#import "${t.file}"` : `.include "${t.file}"`, ''].join('\n'), [t.file]: text, [pic]: bytes }, 'main.asm', lang);
  expect(c.ok, `${format} ${lang}: ${c.problems.map(p => `${p.file}:${p.line} ${p.msg}`).join('; ')}`).toBe(true);
  return { c, text, m: () => new AsmC64(c, { roms: roms! }) };
}
/** how many pixels of the picture's 320 × 200 differ from the frame; a FLI picture's first line is an ordinary bad
 *  line: its first 24 pixels are the file's own colours, and are not compared */
function differing(m: AsmC64, frame: Uint8Array, fli: boolean): number {
  const p = m.picture();
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = fli && !y ? 25 : 0; x < W; x++) if (p.pixels[(Y0 + y) * p.width + X0 + x] !== frame[y * W + x]) n++;
  return n;
}

const LANGS: ScriptLang[] = ['kickass', '64tass'];
describe('the pictures\' templates', () => {
  it('know a picture\'s format by its extension, else by its length and where it loads; packed or cut short ones are said', () => {
    for (const f of CONV_FORMAT_LIST) {
      const { file } = converted(f);
      expect(pictureFileFormat(`a.${CONV_FORMATS[f].ext.toUpperCase()}`, file)).toEqual({ format: f });
      expect(pictureFileFormat('picture.prg', file)).toEqual({ format: f });
      expect(isPictureFile(`x/y.${CONV_FORMATS[f].ext}`)).toBe(true);
      expect(pictureFileFormat(`a.${CONV_FORMATS[f].ext}`, file.subarray(0, 5000))).toMatchObject({ problem: expect.stringContaining('too short') });
    }
    expect(isPictureFile('kla')).toBe(false);
    expect(pictureFileFormat('a.prg', new Uint8Array(100))).toMatchObject({ problem: expect.stringContaining('no picture file') });
    const packed = converted('fp2').file.slice(); packed[16] = 1;
    expect(pictureFileFormat('a.fp2', packed)).toMatchObject({ problem: expect.stringContaining('packed') });
  });

  it('read a picture\'s file as the converter wrote it', () => {
    for (const f of CONV_FORMAT_LIST) {
      const { file, frames } = converted(f), r = readPictureFile(`a.${CONV_FORMATS[f].ext}`, file);
      if ('problem' in r) throw new Error(r.problem);
      expect(r.format).toBe(f);
      const got = convFrames(r.picture);
      expect(got.length, f).toBe(frames.length);
      got.forEach((g, k) => expect(Buffer.compare(g, frames[k]), `${f} ${k}`).toBe(0));
      expect(pictureFileMode(`a.${CONV_FORMATS[f].ext}`)).toBe(CONV_FORMATS[f].mode);
      expect(pictureFileMode('a', file)).toBe(CONV_FORMATS[f].mode);
    }
    expect(pictureFileMode('a.sid', new Uint8Array(20))).toBeNull();
  });

  it('refuse a picture of another mode, naming the template that shows it, and none at all', () => {
    expect(() => asmTemplateFile('mc', 'kickass', {}, { file: 'a.fli', bytes: converted('fli').file })).toThrow('a.fli is shown by another template: FLI picture');
    expect(() => asmTemplateFile('mc', 'kickass')).toThrow('Choose the picture');
  });

  it('each format in both languages: the same bytes, and what is imported after the file goes on after its code', () => {
    for (const f of CONV_FORMAT_LIST) {
      const [k, s] = LANGS.map(l => program(f, l).c);
      let differ = 0;
      for (let a = 0; a < 0x10000; a++) if ((k.asm.written[a] || s.asm.written[a]) && s.asm.mem[a] !== k.asm.mem[a]) differ++;
      expect(differ, f).toBe(0);
      expect(k.names.get(`${CONV_FORMATS[f].mode}_next`)!, f).toBeLessThan(0x2200);
    }
  });

  describe.skipIf(!roms)('in the whole C64', () => {
    it.each(['bml', 'gun'] as const)('a background of its own on each raster line (.%s), as other programs\' files have', (f) => {
      const file = converted(f).file.slice();
      // (FLI Graph 2.2: from the file's start; Gunpaint: 177 after the first bitmap, 20 more after the second's first screen)
      for (let y = 0; y < 197; y++) file[f === 'bml' ? 2 + y : y < 177 ? 0x3f51 + y : 0x47ea + y - 177] = (y * 7) & 15;
      const r = readPictureFile(`a.${f}`, file);
      if ('problem' in r) throw new Error(r.problem);
      const frames = convFrames(r.picture), x = program(f, 'kickass', file).m();
      expect(new Set(Array.from({ length: 197 }, (_, y) => frames[0][y * W])).size).toBe(16);
      x.runFor(FRAME_CYCLES * 40, null);
      for (let k = 0; k < 4; k++) { x.runFor(FRAME_CYCLES, null); expect(Math.min(...frames.map(fr => differing(x, fr, true)))).toBe(0); }
    });

    for (const f of CONV_FORMAT_LIST) it(`${CONV_FORMATS[f].label} (.${CONV_FORMATS[f].ext}): every pixel as the converter shows it, each frame; a key gives the text screen back`, () => {
      const { frames } = converted(f), fli = ['fli', 'afli', 'ifli'].includes(CONV_FORMATS[f].mode);
      const { m } = program(f, 'kickass'), x = m(), count = () => x.peek(0xc000);
      x.runFor(FRAME_CYCLES * 40, null);
      const seen: number[] = [], n0 = count();
      for (let k = 0; k < 8; k++) {
        x.runFor(FRAME_CYCLES, null);
        const d = frames.map(fr => differing(x, fr, fli));
        expect(Math.min(...d), `frame ${k}: ${d.join(' ')}`).toBe(0);
        seen.push(d.indexOf(0));
      }
      // (two frames: in turn)
      expect(seen).toEqual(frames.length === 2 ? seen.map((_, k) => (k + seen[0]) & 1) : Array(8).fill(0));
      const p = x.picture();
      expect(p.pixels[100 * p.width + 8]).toBe(6);
      expect(count(), 'it waits for a key').toBe(n0);

      // SPACE: the text screen, and the program goes on
      x.setKeys([[7, 4]]);
      x.runFor(FRAME_CYCLES * 6, null);
      x.setKeys([]);
      x.runFor(FRAME_CYCLES * 6, null);
      expect(x.end).toBeNull();
      expect(count()).not.toBe(n0);
      const t = x.picture();
      expect(new Set(t.pixels.subarray((Y0 + 100) * t.width + X0, (Y0 + 100) * t.width + X0 + W))).toEqual(new Set([6]));
      expect(t.pixels[100 * t.width + 8]).toBe(14);
      expect([x.peek(0x0314), x.peek(0x0315)]).toEqual([0x31, 0xea]);
    });
  });
});
