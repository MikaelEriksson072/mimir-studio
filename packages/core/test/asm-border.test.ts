/* The programs that show a picture with sprites in its borders (asm-border.ts, spec 13.5w): every kind of sprites in every
 * border, in the whole C64 pixel for pixel as borderPixels says a C64 shows them, while the program goes on with
 * instructions of every length; the same bytes in Kick Assembler and 64tass; a key gives the text screen back. And a mat of
 * sprites over the whole screen and its borders, which the same code shows. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { asmBlockMarks } from '../src/asm-blocks';
import { borderProgram, borderSource } from '../src/asm-border';
import { checkAsm } from '../src/asm-project';
import { borderPlan, type BorderLayers, type BorderShape } from '../src/c64/border-plan';
import { borderPixels, convertBordered } from '../src/c64/picture-border';
import { convertSprites } from '../src/c64/picture-sprites';
import { matProgram, matSource } from '../src/asm-converted';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { findC64Roms } from '../src/node';
import type { ScriptLang } from '../src/types';
import { borderStripOf as strip, shapeOf, strongBorder, strongWhole, wholePixels } from './helpers/border';
import { colourfulPicture } from './helpers/picture';

const roms = findC64Roms(), { width: W, height: H } = VIC_SCREEN;
const size = (s: { wide: boolean; tall: boolean }) => `${s.wide ? ', wide' : ''}${s.tall ? ', tall' : ''}`;
const said = (s: BorderShape) => [s.side ? `sides ${s.side.layers}${size(s.side)}` : '', s.ends ? `ends ${s.ends.layers}${size(s.ends)} from ${s.ends.x}` : ''].filter(Boolean).join('; ');

const checked = (text: string, lang: ScriptLang = 'kickass') => { const c = checkAsm({ 'main.asm': text }, 'main.asm', lang); expect(c.ok, c.problems.map(p => `${p.line}: ${p.msg}`).join('; ')).toBe(true); return c; };
/** a loop of instructions of two to seven cycles: an interrupt comes as late as it can */
const BUSY = ['loop:', '        inc $c000', '        inc $c0ff,x', '        nop', '        lda ($fb),y', '        bit $00', '        jsr sub', '        lda $c123,x', '        pha', '        pla', '        asl $c001,x', '        inx', '        jmp loop', 'sub:    iny', '        rts'].join('\n');
const busy = (text: string) => { const at = /        jsr (pic|mat)_show\n        rts/; expect(text.split(at).length).toBe(3); return text.replace(at, (_, x: string) => `        jsr ${x}_on\n${BUSY}`); };
/** where what is shown is not what was said: how many pixels, and the first of them */
function differing(m: AsmC64, want: Uint8Array): { n: number; at: string } {
  const p = m.picture();
  let n = 0, at = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p.pixels[y * W + x] !== want[y * W + x]) { if (n++ < 6) at += ` (${x}, ${y}: line ${y + 16}) ${p.pixels[y * W + x]} for ${want[y * W + x]}`; }
  return { n, at };
}

const L: BorderLayers[] = ['mc', 'hires', 'both'], KINDS = L.flatMap(l => [strip(l, false), strip(l, true)]), SIDES = KINDS.filter(s => s.layers !== 'both' || s.wide);
const SHAPES: BorderShape[] = [
  ...SIDES.map(s => shapeOf(s, null)), ...KINDS.map(s => shapeOf(null, s)), shapeOf(null, strip('mc', false), 60), shapeOf(null, strip('mc', false), 330),
  ...SIDES.flatMap((s, i) => [shapeOf(s, KINDS[i]), shapeOf(s, KINDS[(i + 3) % 6], 70 + 50 * i)]), shapeOf(strip('mc', false), strip('mc', true)), shapeOf(strip('mc', true), strip('mc', true)),
  // (twice as high: alone, and beside such as are not)
  ...SIDES.map(s => shapeOf({ ...s, tall: true }, null)), ...KINDS.map(s => shapeOf(null, { ...s, tall: true })),
  ...SIDES.flatMap((s, i) => [shapeOf({ ...s, tall: true }, { ...KINDS[(i + 1) % 6], tall: true }, 100 + 40 * i), shapeOf({ ...s, tall: true }, KINDS[(i + 2) % 6]), shapeOf(s, { ...KINDS[(i + 4) % 6], tall: true }, 250)]),
];
const WHOLES = [false, true].flatMap(hires => [true, false].map(tall => ({ name: `${hires ? 'hires' : 'multicolour'}${tall ? ', tall' : ''}`, m: strongWhole(hires, tall) })));

describe('the program that shows a picture with sprites in its borders', () => {
  it('the shapes there can be have a plan that is in time', () => {
    const both = (l: typeof KINDS) => l.flatMap(s => [s, { ...s, tall: true }]);
    const all = new Map<string, BorderShape>(both(SIDES).map(s => [JSON.stringify(s), shapeOf(s, null)]));
    for (const side of [null, ...both(SIDES)]) for (const ends of both(KINDS)) for (let middle = 0; middle <= W; middle++) { const s = shapeOf(side, ends, middle); all.set(JSON.stringify(s), s); }
    // (a write that does not fit throws: it is never left out, or written late. One in 61 here; all of them take minutes)
    expect(all.size).toBe(9390);
    for (const [i, s] of [...all.values()].entries()) if (i % 61 === 3) expect(borderPlan(s).parts.length, said(s)).toBeGreaterThan(0);
  }, 120_000);
  it('the same bytes in Kick Assembler and 64tass, its data as marked blocks, the code below them', () => {
    for (const [i, s] of SHAPES.entries()) {
      if (i % 3) continue;
      const m = strongBorder(s, i & 1 ? 'hires' : 'mc'), [k, t] = (['kickass', '64tass'] as const).map(l => checked(borderSource(m, l, { name: 'cat.png' }), l)), plan = borderPlan(s);
      expect(Buffer.compare(k.asm.prg!, t.asm.prg!), said(s)).toBe(0);
      expect(Buffer.compare(k.asm.mem.subarray(0x6000, 0x7f40), m.picture.bitmap)).toBe(0);
      expect(Math.max(...[...k.names.values()].filter(v => v < 0x4000)), said(s)).toBeLessThan(0x3f00);
      const { marks, warnings } = asmBlockMarks([{ path: 'main.asm', text: borderSource(m, 'kickass') }]);
      expect(warnings).toEqual([]);
      expect(marks.map(x => x.kind)).toEqual(['screen', ...plan.zones.flatMap(z => Array<string>(z.hires + z.multi).fill('sprite')), 'bitmap']);
    }
    expect([...borderProgram(strongBorder(SHAPES[0], 'mc')).subarray(0, 2)]).toEqual([0x01, 0x08]);
  });
  it('and so has a mat over the whole screen, the code below its pointers', () => {
    for (const { name, m } of WHOLES) {
      const [k, t] = (['kickass', '64tass'] as const).map(l => checked(matSource(m, l, { name: 'cat.png' }), l)), { marks, warnings } = asmBlockMarks([{ path: 'main.asm', text: matSource(m, 'kickass') }]);
      expect(Buffer.compare(k.asm.prg!, t.asm.prg!), name).toBe(0);
      expect(Buffer.compare(matProgram(m, { name: 'cat.png' }), k.asm.prg!), name).toBe(0);
      expect(Buffer.compare(k.asm.mem.subarray(0x4800, 0x4800 + m.sprites.length), m.sprites), name).toBe(0);
      expect(Math.max(...[...k.names.values()].filter(v => v < 0x4000)), name).toBeLessThan(0x3f00);
      expect([warnings, marks.map(x => x.kind)], name).toEqual([[], ['sprite']]);
    }
  });

  describe.skipIf(!roms)('in the whole C64', () => {
    for (const [i, s] of SHAPES.entries()) it(`${said(s)}: every pixel, each frame, while the program goes on`, () => {
      const m = strongBorder(s, i & 1 ? 'hires' : 'mc'), want = borderPixels(m), x = new AsmC64(checked(busy(borderSource(m, 'kickass'))), { roms: roms! });
      x.runFor(FRAME_CYCLES * 9, null);
      const n = x.peek(0xc000);
      for (let f = 0; f < 4; f++) { x.runFor(FRAME_CYCLES, null); const d = differing(x, want); expect(d.n, `frame ${f}: ${d.at}`).toBe(0); }
      expect(x.peek(0xc000), 'the program goes on').not.toBe(n);
    });
    for (const { name, m } of WHOLES) it(`a mat over the whole screen, ${name}: every pixel, each frame`, () => {
      const want = wholePixels(m), x = new AsmC64(checked(busy(matSource(m, 'kickass', { border: 2 }))), { roms: roms! });
      x.runFor(FRAME_CYCLES * 9, null);
      const n = x.peek(0xc000);
      for (let f = 0; f < 4; f++) { x.runFor(FRAME_CYCLES, null); const d = differing(x, want); expect(d.n, `frame ${f}: ${d.at}`).toBe(0); }
      expect(x.peek(0xc000), 'the program goes on').not.toBe(n);
    });
    it('a picture converted to one is shown as the converter says', () => {
      for (const o of [{ multi: 1, hires: 0, tall: true }, { multi: 1, hires: 0, tall: false, size: 1.4, x: 30, y: -21 }, { multi: 0, hires: 1, tall: true, bg: 6, holes: false }, { multi: 1, hires: 0, tall: true, bg: 3, holes: false }]) {
        const { mat } = convertSprites(colourfulPicture(), { ...o, whole: true, fit: 'fill' }), x = new AsmC64(checked(matSource(mat, 'kickass')), { roms: roms! });
        x.runFor(FRAME_CYCLES * 10, null);
        const d = differing(x, wholePixels(mat));
        expect(d.n, d.at).toBe(0);
      }
    });
    it('a converted picture is shown as the converter says', () => {
      const big = { layers: 'mc', wide: true, tall: true } as const, two = { layers: 'both', wide: true, tall: true } as const;
      for (const o of [{ format: 'koala' }, { format: 'art', ends: null }, { format: 'koala', side: null, size: 0.6, x: 50 }, { format: 'koala', side: big, ends: big }, { format: 'art', side: two, ends: two }] as const) {
        const { made } = convertBordered(colourfulPicture(), o), x = new AsmC64(checked(borderSource(made, 'kickass')), { roms: roms! });
        x.runFor(FRAME_CYCLES * 10, null);
        const d = differing(x, borderPixels(made));
        expect(d.n, d.at).toBe(0);
      }
    });
    it('a key gives the text screen back, its colours and the KERNAL\'s interrupt', () => {
      for (const s of [SHAPES[1], SHAPES[8], SHAPES[SHAPES.length - 1], strongWhole(false, true), strongWhole(true, false)]) {
        const mat = 'mc' in s, name = mat ? 'whole' : said(s), text = (mat ? matSource(s, 'kickass', { border: 2 }) : borderSource(strongBorder(s, 'mc'), 'kickass')).replace(/        jsr (pic|mat)_show\n        rts/, l => l.replace('        rts', 'done:   inc $c000\n        jmp done')), x = new AsmC64(checked(text), { roms: roms! }), want = mat ? wholePixels(s) : borderPixels(strongBorder(s, 'mc'));
        x.runFor(FRAME_CYCLES * 12, null);
        const n = x.peek(0xc000);
        x.setKeys([[7, 2]]);
        // (a key that is no character is held: the KERNAL's longest scan leaves the picture as it is)
        for (let f = 0; f < 4; f++) { x.runFor(FRAME_CYCLES, null); const d = differing(x, want); expect(d.n, `${name}, a key held: ${d.at}`).toBe(0); }
        x.setKeys([[7, 4]]);
        x.runFor(FRAME_CYCLES * 6, null);
        x.setKeys([]);
        x.runFor(FRAME_CYCLES * 6, null);
        expect(x.end).toBeNull();
        expect(x.peek(0xc000)).not.toBe(n);
        const p = x.picture();
        expect([p.pixels[100 * W + 8], p.pixels[8 * W + 100], p.pixels[200 * W + 200]]).toEqual([14, 14, 6]);
        expect([x.peek(0x0314), x.peek(0x0315), x.m.vic.regs[0x15], x.m.vic.regs[0x1a] & 1, x.m.vic.regs[0x18] & 0xfe, x.m.vic.regs[0x16] & 0x1f]).toEqual([0x31, 0xea, 0, 0, 0x14, 0x08]);
      }
    });
  });
});
