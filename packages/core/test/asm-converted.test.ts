/* The programs that show what Convert picture made (asm-converted.ts, spec 13.5w): mats of sprites of many shapes and
 * charsets of each mode, in the whole C64 pixel for pixel as the converter says a C64 shows them, while the program goes on
 * with instructions of every length; the same bytes in Kick Assembler and 64tass; a key gives the text screen back. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { asmBlockMarks } from '../src/asm-blocks';
import { charProgram, charSource, matCanShow, matProgram, matSource } from '../src/asm-converted';
import { checkAsm } from '../src/asm-project';
import { CHAR_MODE_LIST, charPixels, convertChars, type CharOptions, type CharPicture } from '../src/c64/picture-chars';
import { convertSprites, matMaxCols, matPixels, matSize, type MatShape, type SpriteMat } from '../src/c64/picture-sprites';
import { matLeft, matTop } from '../src/c64/sprite-mat';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { findC64Roms } from '../src/node';
import type { ScriptLang } from '../src/types';
import { colourfulPicture } from './helpers/picture';

const roms = findC64Roms(), W = 320, H = 200, X0 = 32, Y0 = 51 - VIC_SCREEN.firstLine;
const name = (s: MatShape) => `${s.cols} × ${s.rows}, ${s.hires} hires and ${s.multi} multicolour${s.wide ? ', X-expanded' : ''}${s.tall ? ', Y-expanded' : ''}`;
const shape = (cols: number, rows: number, hires: number, multi: number, wide = false, tall = false): MatShape => ({ cols, rows, hires, multi, wide, tall });

/** a mat whose every sprite has another colour in each row, all of its pixels' colours in it, and shared colours that
 *  change from row to row where a C64 has the time: a write a cycle off is seen */
function strongMat(s: MatShape): SpriteMat {
  const n = s.cols * s.rows * (s.hires + s.multi), sprites = new Uint8Array(n * 64), bg = 0, mc = new Uint8Array(s.rows * 2), first = s.cols * s.rows * s.hires;
  let c = 3;
  for (let k = 0; k < n; k++) {
    c = (c * 5 + 7) % 16;
    const multi = k >= first;
    for (let b = 0; b < 63; b++) if ((b + k) % 3 !== 1) sprites[k * 64 + b] = multi ? [0xe4, 0x1b, 0xb1][b % 3] : [0xf5, 0xaf, 0x3c][b % 3];
    sprites[k * 64 + 63] = (c === bg ? c + 1 : c) | (multi ? 0x80 : 0);
  }
  const mat: SpriteMat = { ...s, sprites, mc, bg };
  if (s.multi) for (let r = 0; r < s.rows; r++) { mc[2 * r] = (r * 3 + 2) & 15; mc[2 * r + 1] = (r * 7 + 5) & 15; }
  if (!matCanShow(mat)) mc.forEach((_, i) => { mc[i] = i & 1 ? 5 : 2; });
  return mat;
}
/** what is seen of a mat on the 320 × 200 pixels inside the border */
function matOnScreen(m: SpriteMat): Uint8Array {
  const px = matPixels(m), { width, height } = matSize(m), kx = m.wide ? 2 : 1, ky = m.tall ? 2 : 1, w = m.cols * 24, top = matTop(m), left = matLeft(m), out = new Uint8Array(W * H).fill(m.bg);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mx = x + 24 - left, my = y + 51 - top;
    if (mx < 0 || my < 0 || mx >= width || my >= height) continue;
    const v = px[Math.floor(my / ky) * w + Math.floor(mx / kx)];
    if (v >= 0) out[y * W + x] = v;
  }
  return out;
}
function charsOnScreen(p: CharPicture): Uint8Array {
  const px = charPixels(p), w = p.cols * 8, h = p.rows * 8, left = Math.floor((40 - p.cols) / 2) * 8, top = Math.floor((25 - p.rows) / 2) * 8, out = new Uint8Array(W * H).fill(p.bgs[0]);
  for (let y = 0; y < h; y++) out.set(px.subarray(y * w, (y + 1) * w), (top + y) * W + left);
  return out;
}
function differing(m: AsmC64, want: Uint8Array): number {
  const p = m.picture();
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p.pixels[(Y0 + y) * p.width + X0 + x] !== want[y * W + x]) n++;
  return n;
}
const checked = (text: string, lang: ScriptLang = 'kickass') => { const c = checkAsm({ 'main.asm': text }, 'main.asm', lang); expect(c.ok, c.problems.map(p => `${p.line}: ${p.msg}`).join('; ')).toBe(true); return c; };
/** a loop of instructions of two to seven cycles: an interrupt comes as late as it can */
const BUSY = ['loop:', '        inc $c000', '        inc $c0ff,x', '        nop', '        lda ($fb),y', '        bit $00', '        jsr sub', '        lda $c123,x', '        pha', '        pla', '        asl $c001,x', '        inx', '        jmp loop', 'sub:    iny', '        rts'].join('\n');
const busy = (text: string, show: string) => { const at = `        jsr ${show}_show\n        rts`; expect(text.split(at).length).toBe(2); return text.replace(at, () => `        jsr ${show}_on\n${BUSY}`); };

/* the layouts: all eight sprites in one layer and in two, four and eight, each kind, expanded each way, and the ones
 * with the least time to spare (4 × 2 multicolour, 1 × 8 X-expanded) */
const SHAPES: MatShape[] = [
  shape(8, 9, 0, 1), shape(8, 10, 1, 0), shape(4, 10, 0, 2), shape(4, 4, 1, 1), shape(2, 9, 1, 3), shape(2, 4, 0, 4), shape(1, 5, 4, 4), shape(1, 6, 0, 8), shape(3, 4, 0, 2), shape(5, 3, 0, 1),
  shape(7, 9, 0, 1, true), shape(4, 3, 0, 2, true), shape(1, 4, 0, 8, true), shape(8, 5, 0, 1, false, true), shape(3, 4, 1, 1, true, true), shape(8, 1, 0, 1), shape(2, 1, 2, 2, true), shape(1, 1, 1, 0),
];

describe('the program that shows a mat of sprites', () => {
  it('the same bytes in Kick Assembler and 64tass, each kind of sprites a marked block, the code below them', () => {
    for (const s of SHAPES) {
      const m = strongMat(s), at = s.rows > 1 ? 0x4000 : 0x2000, [k, t] = (['kickass', '64tass'] as const).map(l => checked(matSource(m, l, { name: 'cat.png' }), l));
      expect(Buffer.compare(k.asm.prg!, t.asm.prg!), name(s)).toBe(0);
      expect(Buffer.compare(k.asm.mem.subarray(at, at + m.sprites.length), m.sprites), name(s)).toBe(0);
      expect(Math.max(...[...k.names.values()].filter(v => v < at)), name(s)).toBeLessThan(at - 0x100);
      const { marks, warnings } = asmBlockMarks([{ path: 'main.asm', text: matSource(m, 'kickass') }]);
      expect(warnings).toEqual([]);
      expect(marks.map(x => [x.kind, x.props.mc])).toEqual([...(s.hires ? [['sprite', false]] : []), ...(s.multi ? [['sprite', true]] : [])]);
    }
    expect(matSource(strongMat(SHAPES[0]), 'kickass', { name: 'cat.png' }).split('\n')[0]).toBe('// cat.png: 72 sprites made by Mimir Studio\'s Convert picture.');
    expect([...matProgram(strongMat(SHAPES[0])).subarray(0, 2)]).toEqual([0x01, 0x08]);
  });
  it('says so where a C64 has no time for the colours; the converter makes no such mat', () => {
    const s = shape(2, 4, 0, 4), m = strongMat(s);
    m.mc[2] = 9;
    expect(matCanShow(m)).toBe(false);
    expect(() => matSource(m, 'kickass')).toThrow('no time');
    const pic = colourfulPicture(), colors = 0b1000_0100_0100_0101;
    for (const wide of [false, true]) for (let layers = 1; layers <= 8; layers++) for (let cols = 1; cols <= matMaxCols(wide, layers); cols++) for (const hires of new Set([0, 1])) {
      const { mat } = convertSprites(pic, { ...shape(cols, 3, Math.min(hires, layers), layers - Math.min(hires, layers), wide), fit: 'stretch', dither: 'none', colors, bg: 0 });
      expect(matCanShow(mat), name(mat)).toBe(true);
    }
  });

  describe.skipIf(!roms)('in the whole C64', () => {
    for (const s of SHAPES) it(`${name(s)}: every pixel, each frame, while the program goes on`, () => {
      const m = strongMat(s), want = matOnScreen(m), x = new AsmC64(checked(busy(matSource(m, 'kickass'), 'mat')), { roms: roms! });
      x.runFor(FRAME_CYCLES * 8, null);
      const n = x.peek(0xc000);
      for (let f = 0; f < 5; f++) { x.runFor(FRAME_CYCLES, null); expect(differing(x, want), `frame ${f}`).toBe(0); }
      expect(x.peek(0xc000), 'the program goes on').not.toBe(n);
    });
    it('a converted picture is shown as the converter says', () => {
      const { mat } = convertSprites(colourfulPicture(), { cols: 4, rows: 9, hires: 1, multi: 1, fit: 'stretch' }), x = new AsmC64(checked(matSource(mat, 'kickass')), { roms: roms! });
      x.runFor(FRAME_CYCLES * 10, null);
      expect(differing(x, matOnScreen(mat))).toBe(0);
    });
    it.each([[8, 9], [8, 1]])('%i × %i: a key gives the text screen back, its colours and the KERNAL\'s interrupt', (cols, rows) => {
      const m = strongMat(shape(cols, rows, 0, 1)), text = matSource(m, 'kickass', { border: 2 }).replace('        jsr mat_show\n        rts', () => '        jsr mat_show\ndone:   inc $c000\n        jmp done');
      const x = new AsmC64(checked(text), { roms: roms! }), edge = () => { const p = x.picture(); return p.pixels[100 * p.width + 8]; };
      x.runFor(FRAME_CYCLES * 10, null);
      expect(edge()).toBe(2);
      const n = x.peek(0xc000);
      x.runFor(FRAME_CYCLES * 5, null);
      expect(x.peek(0xc000), 'it waits for a key').toBe(n);
      x.setKeys([[7, 4]]);
      x.runFor(FRAME_CYCLES * 6, null);
      x.setKeys([]);
      x.runFor(FRAME_CYCLES * 6, null);
      expect(x.end).toBeNull();
      expect(x.peek(0xc000)).not.toBe(n);
      expect(edge()).toBe(14);
      const p = x.picture();
      for (let y = 0; y < H; y++) for (let k = 0; k < W; k++) if (y > 16 && p.pixels[(Y0 + y) * p.width + X0 + k] !== 6) throw new Error(`the text screen is not blue at ${k} ${y}`);
      expect([x.peek(0x0314), x.peek(0x0315), x.m.vic.regs[0x15], x.m.vic.regs[0x1a] & 1]).toEqual([0x31, 0xea, 0, 0]);
      // (the KERNAL's clock goes on, once a frame)
      const t = x.peek(0xa2);
      x.runFor(FRAME_CYCLES * 10, null);
      expect((x.peek(0xa2) - t) & 0xff).toBeGreaterThan(8);
    });
  });
});

describe('the program that shows characters', () => {
  const PICS: Partial<CharOptions>[] = [...CHAR_MODE_LIST.map(mode => ({ mode })), { mode: 'multi', cols: 13, rows: 7 }, { mode: 'ecm', cols: 1, rows: 25 }, { mode: 'hires', cols: 40, rows: 3, max: 20 }];
  const of = (o: Partial<CharOptions>) => convertChars(colourfulPicture(), { fit: 'stretch', ...o }).pic;
  it('the same bytes in Kick Assembler and 64tass, the charset at $2000 a marked block', () => {
    for (const o of PICS) {
      const p = of(o), [k, t] = (['kickass', '64tass'] as const).map(l => checked(charSource(p, l), l));
      expect(Buffer.compare(k.asm.prg!, t.asm.prg!)).toBe(0);
      expect(Buffer.compare(k.asm.mem.subarray(0x2000, 0x2000 + p.chars.length), p.chars)).toBe(0);
      const { marks, warnings } = asmBlockMarks([{ path: 'main.asm', text: charSource(p, 'kickass') }]);
      expect(warnings).toEqual([]);
      expect(marks.map(x => x.kind)).toEqual(p.cols === 40 ? ['charset', 'screen'] : ['charset']);
    }
    expect([...charProgram(of(PICS[3])).subarray(0, 2)]).toEqual([0x01, 0x08]);
  });
  describe.skipIf(!roms)('in the whole C64', () => {
    for (const o of PICS) it(`${o.mode}, ${o.cols ?? 40} × ${o.rows ?? 25} cells: every pixel; a key gives the text screen back`, () => {
      const p = of(o), x = new AsmC64(checked(charSource(p, 'kickass', { border: 2 })), { roms: roms! });
      x.runFor(FRAME_CYCLES * 15, null);
      expect(differing(x, charsOnScreen(p))).toBe(0);
      const s = x.picture();
      expect(s.pixels[100 * s.width + 8]).toBe(2);
      x.setKeys([[7, 4]]);
      x.runFor(FRAME_CYCLES * 6, null);
      x.setKeys([]);
      x.runFor(FRAME_CYCLES * 6, null);
      const t = x.picture();
      expect(t.pixels[100 * t.width + 8]).toBe(14);
      expect(new Set(t.pixels.subarray((Y0 + 150) * t.width + X0, (Y0 + 150) * t.width + X0 + W))).toEqual(new Set([6]));
      expect([x.m.vic.regs[0x18] & 0xfe, x.m.vic.regs[0x16] & 0x1f, x.m.vic.regs[0x11] & 0x7f]).toEqual([0x14, 0x08, 0x1b]);
    });
  });
});
