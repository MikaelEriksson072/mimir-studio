/* What Paint opens (spec 10.12): pictures by what they are, the library's, several as frames, and a picture laid on pixel for pixel. */
import { describe, expect, it } from 'vitest';
import {
  addLayer, BORDERED, borderPixels, borderPlan, BORDER_DEFAULTS, C64_RGB, celOf, chance, compile, CONV_FORMATS, convertBordered, convFile, hiddenInBorder, joinFrames, layerGrid, maybePicture, newPaint, NONE, openPaint, paintBytes, paintOfBorder, paintOfCharset,
  paintOfLibrary, paintOfSprites, paintTakes, paintView, pictureData, pictureFromData, pixelsOf, putRight, withCel, wrongPlaces, type ConvPicture, type PaintDoc, type Rgba,
} from '../src';

const ok = <T,>(d: T | { problem: string }): T => { if (d && typeof d === 'object' && 'problem' in d) throw new Error(d.problem); return d as T; };
const bytes = (n: number, r: () => number, max = 256) => Uint8Array.from({ length: n }, () => Math.floor(r() * max));
const any = (r: () => number): ConvPicture => ({ mode: 'mc', bitmap: bytes(8000, r), screens: [bytes(1000, r)], color: bytes(1000, r, 16), bg: 6 });

describe('a file is opened as what it is', () => {
  it('by its name, or by its length and where it loads when it is called something else', () => {
    const kla = convFile(any(chance(1)), 'koala');
    for (const name of ['any.kla', 'TITLE PICTURE', 'title.prg', 'pic.v2']) {
      const d = ok(openPaint(name, kla));
      expect([name, d.mode, d.format, d.frames[0].was?.as]).toEqual([name, 'mc', 'koala', 'kla']);
      expect(Buffer.compare(paintBytes(d, 0, 'c64'), kla)).toBe(0);
    }
    expect(openPaint('game.prg', bytes(5000, chance(2)))).toMatchObject({ problem: expect.stringMatching(/no picture of a C64's/) });
    expect(openPaint('short.kla', kla.slice(0, 900))).toHaveProperty('problem');
  });
  it('a program of a disk\'s may be one by its length', () => {
    expect([maybePicture(Math.ceil(CONV_FORMATS.koala.size / 254)), maybePicture(40), maybePicture(37), maybePicture(3), maybePicture(null)]).toEqual([true, true, true, false, false]);
    expect(['a.kla', 'A.MPNT', 'x.64c', 'photo.JPG', 'game.prg', 'noext'].map(paintTakes)).toEqual(['picture', 'picture', 'picture', 'convert', null, null]);
  });
});
describe('what the library has', () => {
  it('a bitmap with its screen and colours', () => {
    const p = any(chance(4)), data = pictureData({ mc: true, bitmap: p.bitmap, screen: p.screens[0], color: p.color, bg: p.bg }), d = ok(paintOfLibrary({ kind: 'bitmaps', name: 'Title', file: 'Title.kla', data, mc: true }));
    expect([d.name, d.mode, d.format, d.bg]).toEqual(['Title', 'mc', 'koala', 6]);
    const back = pictureFromData(data, true), k = ok(openPaint('x.kla', paintBytes(d, 0, 'c64')));
    expect(Buffer.compare(paintBytes(k, 0, 'c64').slice(2, 8002), back.bitmap)).toBe(0);
  });
  it('a converted one by its file, and characters and sprites in their colours', () => {
    const d = ok(paintOfLibrary({ kind: 'bitmaps', name: 'Two words', file: 'Two words.fli', data: convFile({ ...any(chance(5)), mode: 'fli', screens: Array.from({ length: 8 }, () => bytes(1000, chance(6))) }, 'fli'), conv: 'fli', mc: true }));
    expect([d.name, d.mode, d.format]).toEqual(['Two words', 'fli', 'fli']);
    const colors = { bg: 6, fg: 1, mc1: 11, mc2: 12 }, chars = ok(paintOfLibrary({ kind: 'chars', name: 'Font', data: bytes(2048, chance(7)), colors }));
    expect([chars.sheet, chars.mode, chars.bg]).toEqual([true, 'text', 6]);
    const spr = ok(paintOfLibrary({ kind: 'sprites', name: 'Ship', data: bytes(128, chance(8)), mc: true, colors }));
    expect([spr.mode, spr.mc, spr.layers[0].sprites!.mc]).toEqual(['sprites', [11, 12], true]);
    expect(paintOfLibrary({ kind: 'songs' as never, name: 'x', data: new Uint8Array(3) })).toEqual({ problem: 'it is no picture' });
  });
  it('characters and sprites that are drawn come back as the same bytes', () => {
    const data = bytes(64 * 6, chance(9)).map((v, i) => (i % 64 === 63 ? 0 : v)), mono = ok(paintOfSprites(data, { name: 's', mc: null, apart: false }) as PaintDoc);
    expect(Buffer.compare(ok(paintBytes(mono, 0, 'sprites')).slice(0, 63), data.slice(0, 63))).toBe(0);
    const font = bytes(2048, chance(10)), d = ok(paintOfCharset(font, { name: 'f', mc: false }) as PaintDoc);
    expect(Buffer.compare(paintBytes(d, 0, 'chars').slice(-2048), font)).toBe(0);
  });
});
describe('a picture with sprites in its borders', () => {
  const { width: W, height: H } = BORDERED;
  const img: Rgba = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.data.set([...C64_RGB[[0, 6, 14, 3, 1, 7, 10, 2][(Math.floor(x / 20) + Math.floor(y / 17)) & 7]], 255], (y * W + x) * 4);
  it.each([
    ['mc', { layers: 'mc' }, { layers: 'mc' }], ['hires', { layers: 'hires' }, null], ['mc', null, { layers: 'both' }], ['hires', { layers: 'both' }, { layers: 'hires' }],
  ] as const)('%s with %j at the sides and %j above and below: its layers lie so that the picture is the same', (mode, side, ends) => {
    const ask = (a: typeof side | typeof ends) => a && { layers: a.layers, wide: null, tall: false };
    const { made } = convertBordered(img, { ...BORDER_DEFAULTS, format: mode === 'mc' ? 'koala' : 'art', side: ask(side), ends: ask(ends), dither: 'floyd', border: 11 } as never), d = paintOfBorder(made, { name: 'b', format: mode === 'mc' ? 'koala' : 'art' });
    expect([d.side, d.ends, d.border]).toEqual([!!side, !!ends, 11]);
    const seen = paintView(d, compile(d, 0), {}), want = borderPixels(made);
    // (where a sprite's colour is the next row's for a line, as the program writes it, the layer has the nearest of its own)
    const plan = borderPlan(made.shape), late = new Set<number>();
    plan.zones.forEach((z, zi) => z.lines.forEach((l, r) => { for (let y = 0; y < 21; y++) for (let col = 0; col < z.cols; col++) { for (let k = 0; k < z.hires + z.multi; k++) if (plan.ownAt(zi, k, col, l + y) !== r) late.add(l + y - 16); for (const m of ['mc1', 'mc2'] as const) if (z.multi && plan.pairAt(m, zi, col, l + y) !== z.bands[r]) late.add(l + y - 16); } }));
    let off = 0, there = 0;
    for (let i = 0; i < want.length; i++) if (seen.a[i] !== want[i]) { if (late.has(Math.floor(i / W))) there++; else off++; }
    expect([seen.field.w, seen.field.h, off]).toEqual([W, H, 0]);
    expect(there).toBeLessThan(W * H * 0.008);
    expect(hiddenInBorder(d, compile(d, 0)).n).toBe(0);
  });
  it('a sprite in a border that is closed is said not to be seen there', () => {
    const a = addLayer(newPaint({ mode: 'mc', name: 'x' }), { name: 's', sprites: { x: -30, y: -25, cols: 2, rows: 1, mc: false, wide: false, tall: false, behind: false } }), d = withCel(a.doc, 0, a.id, { px: new Uint8Array(48 * 21).fill(1) });
    expect(hiddenInBorder(d, compile(d, 0))).toEqual({ n: 2, side: true, ends: true });
    expect(hiddenInBorder({ ...d, side: true }, compile({ ...d, side: true }, 0))).toEqual({ n: 2, side: false, ends: true });
    expect(hiddenInBorder({ ...d, side: true, ends: true }, compile(d, 0)).n).toBe(0);
  });
});
describe('several pictures, and a picture laid on as it is', () => {
  const plain = (mode: 'mc' | 'hires', c: number): PaintDoc => { const d = newPaint({ mode, name: `c${c}` }), g = layerGrid(d, d.layers[0]); return withCel(d, 0, d.layers[0].id, { px: new Uint8Array(g.w * g.h).fill(c) }); };
  it('are the frames of one when they are alike', () => {
    const { doc, left } = joinFrames([plain('mc', 2), plain('mc', 5), plain('hires', 1), plain('mc', 7)]);
    expect([doc.name, left, doc.frames.map(f => f.cels[doc.layers[0].id].px[0])]).toEqual(['c2', 1, [2, 5, 7]]);
  });
  it('a pixel for each pixel, in the nearest colour, and nothing where it is see-through', () => {
    const d = newPaint({ mode: 'hires', name: 'x' }), g = layerGrid(d, d.layers[0]), img: Rgba = { width: 3, height: 1, data: Uint8Array.from([...C64_RGB[7], 255, 0, 0, 0, 0, 250, 252, 249, 255]) };
    const px = pixelsOf(img, g, 'pepto', 10, 4);
    expect([...px.subarray(4 * g.w + 9, 4 * g.w + 14)]).toEqual([NONE, 7, NONE, 1, NONE]);
    expect(px.filter(v => v !== NONE).length).toBe(2);
  });
  it('only what is marked is put right', () => {
    const d = newPaint({ mode: 'hires', name: 'x' }), g = layerGrid(d, d.layers[0]), px = new Uint8Array(g.w * g.h).fill(0);
    for (const [x, y] of [[8, 8], [80, 80]]) for (let i = 0; i < 64; i++) px[(y + (i >> 3)) * g.w + x + (i & 7)] = [1, 2, 5][i % 3];
    const e = withCel(d, 0, d.layers[0].id, { px }), n = (q: PaintDoc) => wrongPlaces(q, compile(q, 0)).map(w => [w.x, w.y]);
    expect(n(e)).toEqual([[8, 8], [80, 80]]);
    const one = putRight(e, 0, 'near', null, { x: 80, y: 80, w: 8, h: 8 });
    expect(n(one)).toEqual([[8, 8]]);
    expect([...celOf(one, 0, one.layers[0]).px.subarray(8 * g.w + 8, 8 * g.w + 16)]).toEqual([...px.subarray(8 * g.w + 8, 8 * g.w + 16)]);
    expect(n(putRight(e, 0, 'near'))).toEqual([]);
  });
});
