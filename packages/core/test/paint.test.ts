/* Paint's documents as a C64 has them (spec 10.12): every format out and in, the limits of each mode, and the rules. */
import { describe, expect, it } from 'vitest';
import {
  addLayer, BACK_LINES, backAt, backsTried, cellReport, changeMode, charPixels, chance, compile, CONV_FORMAT_LIST, CONV_FORMATS, CONV_MODES, convFile, convFrames, colourDistances, layerGrid, liftRest, matPixels, modesTried, mergeDown, newPaint, NONE, NO_CHAR, obey, openPaint,
  PAINT_MODES, paintBytes, paintChars, paintMatOf, paintOfChars, paintOfMat, paintOfPicture, paintPicture, paintView, pictureCel, putRight, resizePaint, readPaint, setBack, setLayer, sharedCharset, sharedTried, spriteLines, spriteRoom, spriteX, spriteY, tidySprites, troubles, UNSEEN, withCel,
  wrongPlaces, writePaint, xOfSprite, yOfSprite, type Cel, type ConvMode, type ConvPicture, type PaintDoc, type PaintMode, type PaintRule, type SpriteMat,
} from '../src';
import { BORDERED } from '../src/c64/border-plan';
import { charsCel, fitPicture } from '../src/paint/cells';
import { vicX } from '../src/paint/show-plan';

const bytes = (n: number, r: () => number, max = 256) => Uint8Array.from({ length: n }, () => Math.floor(r() * max));
function anyPicture(mode: ConvMode, r: () => number, lines = false): ConvPicture {
  const m = CONV_MODES[mode], n = mode === 'fli' || mode === 'afli' || mode === 'ifli' ? 8 : 1, screens = () => Array.from({ length: n }, () => bytes(1000, r)), s = screens();
  return { mode, bitmap: bytes(8000, r), screens: s, color: m.wide ? bytes(1000, r, 16) : new Uint8Array(1000), bg: Math.floor(r() * 16), ...(m.frames === 2 ? { bitmap2: bytes(8000, r), screens2: mode === 'mci' ? s : screens() } : {}), ...(lines ? { bgs: bytes(197, r, 16) } : {}) };
}
/** a drawing in the document's first layer */
const drawn = (d: PaintDoc, f: (x: number, y: number, field: 0 | 1) => number): PaintDoc => { const l = d.layers[0], g = layerGrid(d, l), one = (k: 0 | 1) => Uint8Array.from({ length: g.w * g.h }, (_, i) => f(i % g.w, Math.floor(i / g.w), k)); return withCel(d, 0, l.id, { px: one(0), ...(PAINT_MODES[d.mode].fields === 2 ? { px2: one(1) } : {}) }); };
const BITMAPS: ConvMode[] = ['hires', 'mc', 'fli', 'afli', 'ifli', 'mci'];

describe('where a sprite is, as the VIC counts', () => {
  const one = { cols: 1, rows: 1, mc: false, wide: false, tall: false, behind: false };
  it('24, 50 is the corner of the screen, and 0, 0 is outside the picture', () => {
    expect([spriteX(0), spriteY(0), xOfSprite(24), yOfSprite(50)]).toEqual([24, 50, 0, 0]);
    expect([xOfSprite(0), yOfSprite(0)]).toEqual([-24, -50]);
    // (beside the ninth bit, and in the lower border)
    expect([spriteX(300), spriteY(220)]).toEqual([324, 270]);
  });
  it.each([false, true])('the X a program that shows it writes, wherever one can be seen (twice as wide: %s)', (wide) => {
    const { x0, x1 } = spriteRoom({ ...one, wide });
    for (let x = x0; x <= x1; x++) { expect(spriteX(x, wide)).toBe(vicX(x + BORDERED.left)); expect(xOfSprite(spriteX(x, wide))).toBe(x); }
  });
  it('of several across whose first is not seen it goes on below 0, and is read back all the same', () => {
    const { x0, x1, y0, y1 } = spriteRoom({ ...one, cols: 8, rows: 3 });
    expect([spriteX(x0), spriteX(-57), spriteX(-55)]).toEqual([x0 + 24, -33, 473]);
    for (let x = x0; x <= x1; x++) expect(xOfSprite(spriteX(x))).toBe(x);
    for (let y = y0; y <= y1; y++) expect(yOfSprite(spriteY(y))).toBe(y);
  });
  it('the places there are, are those a layer of them is kept within', () => {
    const r = spriteRoom(one), far = (v: number) => tidySprites({ ...one, x: v, y: v });
    expect([far(-999).x, far(-999).y, far(999).x, far(999).y]).toEqual([r.x0, r.y0, r.x1, r.y1]);
  });
});
describe('a picture\'s file', () => {
  it.each(CONV_FORMAT_LIST)('%s is saved with the bytes it was opened with, whatever they are', (format) => {
    const r = chance(7 + CONV_FORMAT_LIST.indexOf(format)), info = CONV_FORMATS[format], p = anyPicture(info.mode, r, format === 'bml' || format === 'gun');
    if (info.black) p.bg = 0;
    const file = convFile(p, format), d = openPaint(`any.${info.ext}`, file);
    if ('problem' in d) throw new Error(d.problem);
    expect(d.mode).toBe(info.mode);
    expect(d.format).toBe(format);
    expect(Buffer.compare(paintBytes(d, 0, 'c64'), file)).toBe(0);
    const seen = compile(d, 0);
    expect(seen.bad).toBe(0);
    expect(seen.picture!.off ?? seen.picture!.off2).toBeNull();
    // (a pixel changed: that cell alone is another)
    const at = 100 * layerGrid(d, d.layers[0]).w + 40, px = d.frames[0].cels.l1.px.slice();
    px[at] = px[at] === 5 ? 6 : 5;
    const e = withCel(d, 0, 'l1', { ...d.frames[0].cels.l1, px }), q = compile(e, 0).picture!.picture, cell = 12 * 40 + Math.floor(40 / (CONV_MODES[info.mode].wide ? 4 : 8));
    for (let i = 0; i < 8000; i++) if (i >> 3 !== cell) expect(q.bitmap[i]).toBe(p.bitmap[i]);
    for (let i = 0; i < 1000; i++) if (i !== cell) { expect(q.screens[0][i]).toBe(p.screens[0][i]); expect(q.color[i]).toBe(p.color[i]); }
  });
  it('characters and sprites are, too', () => {
    const r = chance(3);
    for (const mode of ['hires', 'multi', 'ecm'] as const) {
      const n = mode === 'ecm' ? 64 : 200, p = { mode, cols: 17, rows: 9, chars: bytes(n * 8, r), screen: Uint8Array.from({ length: 153 }, () => Math.floor(r() * n) | (mode === 'ecm' ? Math.floor(r() * 4) << 6 : 0)), color: bytes(153, r, 16), bgs: bytes(4, r, 16) }, d = paintOfChars(p, 'x'), q = paintChars(d, 0)!;
      expect([...q.screen]).toEqual([...p.screen]); expect([...q.color]).toEqual([...p.color]); expect([...q.chars]).toEqual([...p.chars]);
      expect(compile(d, 0).bad).toBe(0);
      expect([...charsCel(q)]).toEqual([...charsCel(p)]);
    }
    const m: SpriteMat = { cols: 2, rows: 3, hires: 1, multi: 2, wide: false, tall: true, sprites: bytes(2 * 3 * 3 * 64, r), mc: bytes(6, r, 16), bg: 5 };
    for (let i = 0; i < 18; i++) m.sprites[i * 64 + 63] = (m.sprites[i * 64 + 63] & 15) | (i >= 6 ? 0x80 : 0);
    const d = paintOfMat(m, 'x'), q = paintMatOf(d, 0)!;
    expect(d.layers.map(l => l.sprites!.mc)).toEqual([true, true, false]);
    expect([...q.sprites]).toEqual([...m.sprites]); expect([...q.mc]).toEqual([...m.mc]);
    expect([q.cols, q.rows, q.hires, q.multi, q.tall, q.bg]).toEqual([2, 3, 1, 2, true, 5]);
  });
});

describe('the limits', () => {
  it('a drawing that fits is shown as it was drawn, in every mode', () => {
    const r = chance(99);
    for (const mode of BITMAPS) {
      const wide = CONV_MODES[mode].wide, cw = wide ? 4 : 8, bg = 6, pick = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 16));
      /* colours each cell may have, and each of its lines */
      const own = Array.from({ length: 1000 }, () => pick(3)), line = Array.from({ length: 16000 }, () => pick(2));
      const d = drawn({ ...newPaint({ mode }), bg }, (x, y, k) => {
        const cx = Math.floor(x / cw), cell = (y >> 3) * 40 + cx, l = cell * 16 + k * 8 + (y > 196 ? 4 : y & 7);
        if (CONV_MODES[mode].bug && cx < 3) return NONE;
        const set = mode === 'hires' ? own[cell].slice(0, 2) : mode === 'afli' ? line[l] : mode === 'mc' || mode === 'mci' ? [NONE, ...own[cell]] : [NONE, own[cell][0], ...line[l]];
        return set[Math.floor(r() * set.length)];
      });
      const c = compile(d, 0), fit = c.picture!;
      expect(c.bad, mode).toBe(0);
      expect(fit.off ?? fit.off2, mode).toBeNull();
      const back = pictureCel(fit.picture), cel = d.frames[0].cels.l1, same = (a: Uint8Array, b: Uint8Array) => a.every((v, i) => (v === NONE ? bg : v) === (b[i] === NONE ? bg : b[i]));
      expect(same(cel.px, back.px), mode).toBe(true);
      if (cel.px2) expect(same(cel.px2, back.px2!), mode).toBe(true);
    }
  });
  it('a cell with too many colours is shown in the best ones, and says so', () => {
    const d = drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, (x, y) => (x < 4 && y < 8 ? [2, 5, 7, 14, 10][y > 6 ? 4 : y % 4] : NONE)), c = compile(d, 0), D = colourDistances('pepto');
    expect(c.picture!.over[0]).toBe(2);
    expect(c.bad).toBe(1);
    const shown = pictureCel(c.picture!.picture).px, set = new Set<number>([0]);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) set.add(shown[y * 160 + x] === NONE ? 0 : shown[y * 160 + x]);
    expect(set.size).toBe(4);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) { const v = d.frames[0].cels.l1.px[y * 160 + x], s = shown[y * 160 + x]; expect(Math.min(...[...set].map(k => D[v * 16 + k]))).toBe(D[v * 16 + (s === NONE ? 0 : s)]); expect(c.picture!.off![y * 160 + x]).toBe(+(v !== s)); }
    // (every choice of three of what is drawn: none is better)
    let least = Infinity;
    const cost = (s: number[]) => { let n = 0; for (let y = 0; y < 8; y++) n += 4 * Math.min(...s.map(k => D[[2, 5, 7, 14, 10][y > 6 ? 4 : y % 4] * 16 + k])); return n; };
    for (const a of [2, 5, 7, 14, 10]) for (const b of [2, 5, 7, 14, 10]) for (const e of [2, 5, 7, 14, 10]) least = Math.min(least, cost([0, a, b, e]));
    expect(cost([...set])).toBeCloseTo(least, 6);
    expect(troubles(d, c)).toEqual(['1 cell with more colours than there is room for']);
    const q = cellReport(d, 0, 'l1', 3, 3)!;
    expect(q.what).toBe('Cell 0, 0');
    expect(q.lost.length).toBe(2);
    expect(wrongPlaces(d, c)).toEqual([{ x: 0, y: 0, w: 8, h: 8, layer: null }]);
  });
  it('what a cell of characters and a sprite have: a colour of its own that nothing is drawn in is room for one more', () => {
    const d = drawn({ ...newPaint({ mode: 'mctext' }), bg: 0 }, (x, y) => (x >= 8 && x < 16 && y < 8 ? 2 : NONE)), at = (x: number) => cellReport(d, 0, 'l1', x, 3)!;
    expect(at(3)).toMatchObject({ free: 1, note: '', lost: [] }); expect(at(3).info).toMatch(/^character 0, (multicolour|hires)$/); expect(at(3).slots.every(s => s.shared)).toBe(true);
    expect(at(10)).toMatchObject({ free: 0, note: '', lost: [] }); expect(at(10).info).toMatch(/^character 1, (multicolour|hires)$/); expect(at(10).slots.find(s => !s.shared)).toMatchObject({ colour: 2, pixels: 64 });
    const s = newPaint({ mode: 'sprites' }), l = s.layers[s.layers.length - 1].id; expect(cellReport(s, 0, l, 5, 5)).toMatchObject({ what: 'Sprite 1', free: 1, note: '', info: '' }); expect(cellReport(s, 0, l, 5, 5)!.slots.some(q => q.where === 'its own')).toBe(false);
  });
  it('FLI\'s first columns are not drawn, and its last lines are one', () => {
    const d = drawn({ ...newPaint({ mode: 'fli' }), bg: 0 }, (x, y) => (x === 2 && y === 9 ? 5 : x === 20 && y >= 196 ? y - 195 : NONE)), c = compile(d, 0);
    expect(c.picture!.over[40]).toBe(UNSEEN);
    expect(c.picture!.off![9 * 160 + 2]).toBe(1);
    expect(c.picture!.over[24 * 40 + 5]).toBe(1);
  });
  it('interlace has its colours together in MCI, and two pictures of its own in IFLI', () => {
    const two = (mode: PaintMode) => compile(drawn({ ...newPaint({ mode }), bg: 0 }, (x, y, k) => (x >= 40 && x < 44 && y < 8 ? (k ? [1, 2, 3] : [4, 5, 6])[y % 3] : NONE)), 0);
    expect(two('mci').picture!.over[10]).toBe(3);
    expect(two('ifli').bad).toBe(0);
  });
  it('characters: one of the first eight in multicolour, four backgrounds in ECM, and as many as there are', () => {
    const d = drawn({ ...newPaint({ mode: 'mctext' }), bg: 0, ext: [11, 12, 15] }, (x, y) => (x < 8 ? [0, 11, 12, 7][(x >> 1) & 3] : x < 16 ? (x & 1 ? 5 : 0) : x < 24 ? (x & 2 ? 10 : 0) : 0)), c = compile(d, 0).chars!;
    expect([...c.over.slice(0, 3)]).toEqual([0, 0, 1]);
    expect(c.chars.color[0]).toBe(7 | 8);
    expect(c.chars.color[1]).toBe(5);
    const e = drawn({ ...newPaint({ mode: 'ecm' }), bg: 0, ext: [2, 5, 6] }, (x, y) => (x < 32 ? ((x + y) & 1 ? [0, 2, 5, 6][x >> 3] : 7) : NONE)), k = compile(e, 0).chars!;
    expect([...k.chars.screen.slice(0, 4)].map(v => v >> 6)).toEqual([0, 1, 2, 3]);
    expect(k.over.every(v => v === 0)).toBe(true);
    // (the same dots in all four, and an empty one)
    expect(k.used).toBe(2);
    const r = chance(5), many = drawn(newPaint({ mode: 'text' }), () => (r() > 0.5 ? 1 : NONE)), m = compile(many, 0).chars!;
    expect(m.used).toBe(1000);
    expect(m.chars.chars.length).toBe(2048);
    expect(m.over.filter(v => v === NO_CHAR).length).toBe(1000 - 256);
  });
  it('a screen of characters keeps the codes of what was not changed', () => {
    const r = chance(8), p = { mode: 'hires' as const, cols: 40, rows: 25, chars: bytes(100 * 8, r), screen: bytes(1000, r, 90), color: bytes(1000, r, 16), bgs: Uint8Array.of(0, 0, 0, 0) }, d = paintOfChars(p, 'x'), px = d.frames[0].cels.l1.px.slice();
    px[0] = px[0] === NONE ? p.color[0] : NONE;
    const q = paintChars(withCel(d, 0, 'l1', { px }), 0)!;
    expect([...q.screen.slice(1)]).toEqual([...p.screen.slice(1)]);
    // (the new one goes past the file's own, which are all there still)
    expect(q.screen[0]).toBe(100);
    expect([...q.chars.slice(0, 800)]).toEqual([...p.chars]);
  });
  it('sprites: one colour each, and two that they share', () => {
    const d = drawn({ ...newPaint({ mode: 'sprites', cols: 2, rows: 1, multi: 1 }), mc: [11, 1] }, (x, y) => (x < 12 ? [NONE, 11, 1, 5][x & 3] : [NONE, 11, 2, 2, 3][x % 5])), s = compile(d, 0).sprites[0];
    expect([...s.over]).toEqual([0, 1]);
    expect(s.sprites[63]).toBe(0x85);
    // (six red and two cyan: the red is the nearer to the dark grey they share)
    const D = colourDistances('pepto'), cost = (own: number) => [2, 2, 2, 2, 2, 2, 3, 3].reduce((n, c) => n + Math.min(...[11, 1, own].map(k => D[c * 16 + k])), 0);
    expect(s.sprites[127] & 15).toBe(cost(2) < cost(3) ? 2 : 3);
    expect(sharedTried({ ...d, mc: [4, 6] }, [0])!.bad).toBeLessThanOrEqual(2);
  });
});

describe('the rules', () => {
  const four = (): PaintDoc => drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, (x, y) => (x < 4 && y < 8 ? [2, 5, 14, 14][y & 3] : NONE)), box = { x0: 0, y0: 0, x1: 4, y1: 8 };
  const stroke = (d: PaintDoc, c: number): Cel => { const px = d.frames[0].cels.l1.px.slice(); for (let x = 0; x < 4; x++) px[7 * 160 + x] = c; return { px }; };
  const after = (rule: PaintRule, c = 7) => { const d = four(), was = d.frames[0].cels.l1, cel = obey(d, 0, 'l1', was, stroke(d, c), rule, box); return { d, cel, over: compile(withCel(d, 0, 'l1', cel), 0).bad, row: [...cel.px.slice(7 * 160, 7 * 160 + 4)], was }; };
  it('what fits is left alone', () => { for (const rule of ['free', 'near', 'new', 'keep'] as const) { const r = after(rule, 2); expect(r.row).toEqual([2, 2, 2, 2]); expect(r.over).toBe(0); } });
  it('best fit keeps what is drawn', () => { const r = after('free'); expect(r.row).toEqual([7, 7, 7, 7]); expect(r.over).toBe(1); });
  it('nearest: the new pixels take a colour of the cell\'s', () => { const r = after('near'); expect(r.over).toBe(0); expect([0, 2, 5, 14]).toContain(r.row[0]); for (let y = 0; y < 7; y++) expect(r.cel.px[y * 160]).toBe(r.was.px[y * 160]); });
  it('new colour wins: another colour goes', () => { const r = after('new'); expect(r.over).toBe(0); expect(r.row).toEqual([7, 7, 7, 7]); expect(new Set(r.cel.px.slice(0, 4 * 1).length ? [0, 1, 2, 3, 4, 5, 6].map(y => r.cel.px[y * 160]) : []).size).toBe(2); });
  it('do not draw: what has no room is as it was', () => { const r = after('keep'); expect(r.over).toBe(0); expect(r.row).toEqual([14, 14, 14, 14]); });
  it('in every mode none leaves a cell that does not fit, when it fitted before', () => {
    const r = chance(4);
    for (const mode of ['hires', 'mc', 'fli', 'afli', 'ifli', 'mci', 'text', 'mctext', 'ecm', 'sprites'] as PaintMode[]) for (const rule of ['near', 'new', 'keep'] as const) {
      const blank = { ...newPaint({ mode, cols: 4, rows: 3, multi: 1 }), bg: 0 }, l = blank.layers[0], g = layerGrid(blank, l);
      // (some strokes, each put right by the rule)
      let d = blank;
      for (let n = 0; n < 12; n++) {
        const was = d.frames[0].cels[l.id] ?? { px: new Uint8Array(g.w * g.h).fill(NONE), ...(PAINT_MODES[mode].fields === 2 ? { px2: new Uint8Array(g.w * g.h).fill(NONE) } : {}) }, px = was.px.slice(), px2 = was.px2?.slice(), c = Math.floor(r() * 16), x0 = 24 + Math.floor(r() * 6), y0 = Math.floor(r() * 10), x1 = Math.min(g.w, x0 + 10), y1 = Math.min(g.h, y0 + 9);
        // (multicolour characters: two pixels at a time, as its pen draws them)
        for (let y = y0; y < y1; y++) for (let x = mode === 'mctext' ? x0 & ~1 : x0; x < (mode === 'mctext' ? x1 & ~1 : x1); x++) if ((x + y) % 3) { px[y * g.w + x] = c; if (px2) px2[y * g.w + x] = (c + 3) & 15; }
        if (mode === 'mctext') for (let i = 0; i < px.length; i += 2) px[i + 1] = px[i];
        const box = { x0: x0 & ~1, y0, x1: x1 + 1, y1 }, cel = obey(d, 0, l.id, was, { px, ...(px2 ? { px2 } : {}) }, rule, box);
        d = withCel(d, 0, l.id, cel);
        const c2 = compile(d, 0);
        expect(c2.bad, `${mode} ${rule} ${n}`).toBe(0);
      }
    }
  });
});

describe('what is seen', () => {
  it('the screen is the picture\'s, and the border around it', () => {
    const r = chance(12);
    for (const mode of BITMAPS) {
      const p = anyPicture(mode, r), d = { ...paintOfPicture(p, { name: 'x' }), border: 9 }, v = paintView(d, compile(d, 0)), frames = convFrames(paintPicture(d, 0)!);
      expect([v.field.w, v.field.h]).toEqual([384, 272]);
      for (let y = 0; y < 200; y += 7) for (let x = 0; x < 320; x++) { expect(v.a[(y + 35) * 384 + x + 32]).toBe(frames[0][y * 320 + x]); if (frames[1]) expect(v.b![(y + 35) * 384 + x + 32]).toBe(frames[1][y * 320 + x]); }
      expect(v.a[0]).toBe(9);
      // (a hint keeps the file's bytes, so it is the file's picture that is seen)
      expect(convFrames(p)[0].every((c, i) => c === frames[0][i] || (CONV_MODES[mode].bug && i % 320 < 24))).toBe(true);
    }
  });
  it('sprites lie over the picture, or behind what is drawn in it, and are seen in a border that is open', () => {
    let d = drawn({ ...newPaint({ mode: 'mc' }), bg: 6, border: 14 }, (x, y) => (x < 4 ? 2 : x < 8 ? 5 : NONE));
    const a = addLayer(d, { sprites: { x: -10, y: 0, cols: 1, rows: 1, mc: false, wide: false, tall: false } });
    d = withCel(a.doc, 0, a.id, { px: new Uint8Array(504).fill(1) });
    const at = (k: PaintDoc, x: number, y: number) => { const v = paintView(k, compile(k, 0)); return v.a[(y + 35) * 384 + x + 32]; };
    expect(at(d, 2, 5)).toBe(1); expect(at(d, -5, 5)).toBe(14);
    expect(at({ ...d, side: true }, -5, 5)).toBe(1); expect(at({ ...d, side: true }, -20, 5)).toBe(6);
    const b = setLayer(d, a.id, { sprites: { behind: true } }), bits = compile(b, 0).picture!.picture.bitmap[0];
    // (%01 is the background's for the sprites, %10 and %11 are the picture's)
    expect(at(b, 2, 5)).toBe(bits >> 6 === 1 ? 1 : 2);
  });
  it('a mat looks as the sprites it makes', () => {
    const r = chance(20), m: SpriteMat = { cols: 3, rows: 2, hires: 1, multi: 1, wide: true, tall: false, sprites: bytes(12 * 64, r), mc: bytes(4, r, 16), bg: 4 };
    for (let i = 0; i < 12; i++) m.sprites[i * 64 + 63] = (m.sprites[i * 64 + 63] & 15) | (i >= 6 ? 0x80 : 0);
    const d = paintOfMat(m, 'x'), v = paintView(d, compile(d, 0)), px = matPixels(m);
    expect([v.field.w, v.field.h]).toEqual([144, 42]);
    for (let y = 0; y < 42; y++) for (let x = 0; x < 144; x++) { const q = px[y * 72 + (x >> 1)]; expect(v.a[y * 144 + x]).toBe(q < 0 ? 4 : q); }
  });
});

describe('help with the colours', () => {
  const messy = () => { const r = chance(31); return drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, (x, y) => (x < 40 && y < 40 ? [0, 2, 8, 10, 7, 9][Math.floor(r() * 6)] : 3)); };
  it('puts right what does not fit: in the nearest colour, or as dots', () => {
    for (const how of ['near', 'bayer4', 'checker'] as const) { const d = putRight(messy(), 0, how), c = compile(d, 0); expect(compile(messy(), 0).bad).toBe(50); expect(c.bad, how).toBe(0); expect(c.picture!.off).toBeNull(); }
  });
  it('tries every background and mode', () => {
    const all = backsTried(messy(), 0)!, modes = modesTried(messy(), 0), bad = (m: PaintMode) => modes.find(k => k.mode === m)!.bad;
    expect(all.length).toBe(16);
    expect(Math.min(...all)).toBeLessThanOrEqual(all[0]);
    expect(all[3]).toBe(50);
    expect(bad('mc')).toBe(50);
    expect(bad('fli')).toBeLessThan(50);
    expect(bad('hires')).toBe(50);
  });
  it('lifts what is left into sprites that lie right on it', () => {
    const d = drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, (x, y) => (x >= 20 && x < 40 && y >= 16 && y < 32 ? [2, 5, 14, 7][(x + y) & 3] : NONE)), c = compile(d, 0), q = liftRest(d, 0)!;
    expect(c.bad).toBeGreaterThan(0);
    expect(q.left).toBe(0);
    const seen = paintView(q.doc, compile(q.doc, 0)), was = paintView(d, c, { drawn: true });
    expect(seen.a.every((v, i) => v === was.a[i])).toBe(true);
    expect(spriteLines(q.doc, 0).most).toBeGreaterThan(0);
  });
  it('a mode is changed to another and the drawing with it', () => {
    const d = drawn({ ...newPaint({ mode: 'hires' }), bg: 0 }, (x, y) => (x < 100 ? x & 15 : NONE)), m = changeMode(d, 'mc'), back = changeMode(m, 'hires');
    expect(m.frames[0].cels.l1.px.length).toBe(32000);
    expect(back.frames[0].cels.l1.px[4]).toBe(4); expect(back.frames[0].cels.l1.px[5]).toBe(4);
    expect(changeMode(m, 'mci').frames[0].cels.l1.px2).toBe(changeMode(m, 'mci').frames[0].cels.l1.px);
    expect(changeMode(d, 'text').mode).toBe('text');
    expect(changeMode(newPaint({ mode: 'text', cols: 20, rows: 10 }), 'mc').mode).toBe('text');
  });
});

describe('layers and frames', () => {
  it('a layer is put into the one under it, sprites too', () => {
    let d = drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, (x, y) => (y < 50 ? 2 : NONE));
    const a = addLayer(d), g = layerGrid(a.doc, a.doc.layers[1]);
    d = withCel(a.doc, 0, a.id, { px: new Uint8Array(g.w * g.h).map((_, i) => (i % g.w < 10 ? 5 : NONE)) });
    const s = addLayer(d, { sprites: { x: 100, y: 10, cols: 1, rows: 1, mc: false, wide: true, tall: false } });
    d = withCel(s.doc, 0, s.id, { px: new Uint8Array(504).fill(7) });
    const before = paintView(d, compile(d, 0), { drawn: true }), m = mergeDown(mergeDown(d, s.id).doc, a.id);
    expect(m.doc.layers.length).toBe(1);
    expect(paintView(m.doc, compile(m.doc, 0), { drawn: true }).a.every((v, i) => v === before.a[i])).toBe(true);
  });
  it('a background of its own on some lines, where the file keeps one a line, and black where it keeps none', () => {
    const gun = setBack(newPaint({ mode: 'ifli', format: 'gun', bg: 6 }), 2, { y: 40, h: 8 });
    expect([gun.bg, gun.bgs!.length, backAt(gun, 39), backAt(gun, 40), backAt(gun, 47), backAt(gun, 48)]).toEqual([6, BACK_LINES, 6, 2, 2, 6]);
    // it is seen so, is in the file, and is there when Paint's own is opened again
    const v = paintView(gun, compile(gun, 0)), at = (y: number) => v.a[(y - v.field.y) * v.field.w + 200 - v.field.x];
    expect([39, 40, 47, 48].map(at)).toEqual([6, 2, 2, 6]);
    const back = openPaint('a.gun', paintBytes(gun, 0, 'c64'), {}) as PaintDoc, own = readPaint(writePaint(gun)) as PaintDoc;
    for (const d of [back, own]) expect([0, 39, 40, 47, 48, BACK_LINES - 1].map(y => backAt(d, y))).toEqual([6, 6, 2, 2, 6, 6]);
    // one colour for all of it takes them away
    expect(setBack(gun, 5)).toMatchObject({ bg: 5, bgs: null });
    for (const format of ['fli', 'fp2'] as const) {
      const info = CONV_FORMATS[format], d = newPaint({ mode: info.mode, format, bg: 6 });
      expect([d.bg, setBack(d, 3).bg, setBack(d, 3, { y: 0, h: 8 }).bgs], format).toEqual([0, 0, null]);
      // a picture that is made one of them gets it too
      expect(changeMode(newPaint({ mode: 'mc', bg: 6 }), info.mode, format).bg, format).toBe(0);
    }
  });
  it('a screen of another size keeps what is drawn, and sprites of another shape', () => {
    const d = drawn(newPaint({ mode: 'text', cols: 10, rows: 5 }), (x, y) => (x + y) & 15), b = resizePaint(d, 12, 4);
    expect([b.w, b.h]).toEqual([96, 32]);
    expect(b.frames[0].cels.l1.px[96 + 3]).toBe(4);
    expect(b.frames[0].cels.l1.px[90]).toBe(NONE);
    const s = drawn(newPaint({ mode: 'sprites', cols: 2, rows: 1, multi: 1 }), (x, y) => (x < 12 ? 3 : 4)), h = setLayer(s, 'l1', { sprites: { mc: false } });
    expect(h.frames[0].cels.l1.px.length).toBe(48 * 21);
    expect([...h.frames[0].cels.l1.px.slice(22, 26)]).toEqual([3, 3, 4, 4]);
  });
  it('frames that share a charset', () => {
    let d = newPaint({ mode: 'text', cols: 4, rows: 2 });
    d = { ...d, frames: [0, 1, 2].map(k => ({ ticks: 5, cels: { l1: { px: new Uint8Array(32 * 16).map((_, i) => (i % 32 < 8 * (k + 1) && i < 256 ? 1 : NONE)) } } })) };
    const s = sharedCharset(d, [0, 1, 2]);
    expect(s.used).toBe(2);
    s.pics.forEach((p, k) => expect([...charPixels(p)]).toEqual([...charPixels(paintChars(d, k)!)]));
  });
  it('a picture after another keeps its bytes where they are the same', () => {
    const r = chance(40), d = drawn({ ...newPaint({ mode: 'mc' }), bg: 0 }, () => [NONE, 2, 5][Math.floor(r() * 3)]), a = compile(d, 0), px = d.frames[0].cels.l1.px.slice();
    px[500] = 9;
    const b = compile(withCel(d, 0, 'l1', { px }), 0, { hint: a });
    let n = 0;
    for (let i = 0; i < 8000; i++) if (a.picture!.picture.bitmap[i] !== b.picture!.picture.bitmap[i]) n++;
    expect(n).toBeLessThanOrEqual(1);
    expect(fitPicture('mc', { px }, 0, null, colourDistances('pepto')).over[0]).toBe(0);
  });
});
