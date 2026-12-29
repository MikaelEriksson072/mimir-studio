/* A picture converted with sprites in its borders (picture-border.ts, spec 13.5w): where it lies and is moved, which
 * sprites it gets, pictures of sprites' colours kept as they are, what a closed border shows, and the plan of writes. */
import { describe, expect, it } from 'vitest';
import {
  BORDER_DEFAULTS, BORDERED, borderAim, borderBusy, borderCount, borderMode, borderMoved, borderOpen, borderPixels, borderPlace, borderPlan, borderRgba, borderShape, C64_RGB, CONV_PALETTES, convertBordered, convertPicture, convRgba, zoneSprite,
  type BorderAsk, type BorderOptions, type BorderStrip, type Rgba,
} from '../src';
import { shapeOf } from './helpers/border';
import { colourfulPicture } from './helpers/picture';

const { width: W, height: H, left: LEFT, top: TOP } = BORDERED;
/** a picture of w × h pixels, each the C64 colour `at` gives */
function img(w: number, h: number, at: (x: number, y: number) => number): Rgba {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...C64_RGB[at(x, y)], 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}
const opts = (o: Partial<BorderOptions>): BorderOptions => ({ ...BORDER_DEFAULTS, ...o });
const mc: BorderAsk = { layers: 'mc', wide: null, tall: false }, plain = { dither: 'none', fit: 'exact', luma: 1 } as const;
const wrong = (px: Uint8Array, at: (x: number, y: number) => number, where: (x: number, y: number) => boolean = () => true) => { let n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (where(x, y) && px[y * W + x] !== at(x, y)) n++; return n; };

describe('where the picture lies over the screen and its borders', () => {
  const big = { width: 768, height: 544 };
  it('is fitted to all that is open, from the middle of it', () => {
    const at = (o: Partial<BorderOptions>, i = big) => { const p = borderPlace(i, opts(o)); return [p.dx, p.dy, p.dw, p.dh]; };
    expect(at({})).toEqual([0, 0, 384, 272]);
    expect(at({ ends: null, fit: 'stretch' })).toEqual([0, TOP, 384, 200]);
    expect(at({ side: null, fit: 'stretch' })).toEqual([LEFT, 0, 320, 272]);
    expect(at({ size: 0.5 })).toEqual([96, 68, 192, 136]);
    expect(at({ size: 0.5, x: -40, y: 30 })).toEqual([56, 98, 192, 136]);
    // (a drawing of the C64's own size lies on the screen, not half a cell beside it)
    const own = at({ fit: 'exact' }, { width: 320, height: 200 });
    expect([(own[0] - LEFT) % 8, (own[1] - TOP) % 8, own[2], own[3]]).toEqual([0, 0, 320, 200]);
  });
  it('is moved no further than some of it is still seen', () => {
    const o = opts({ size: 0.5 });
    for (const [x, y] of [[9999, 9999], [-9999, -9999], [9999, -9999]]) {
      const to = borderMoved(big, o, { x, y }), p = borderPlace(big, { ...o, ...to });
      expect([p.dx < W && p.dx + p.dw > 0, p.dy < H && p.dy + p.dh > 0]).toEqual([true, true]);
      expect(Math.min(W, p.dx + p.dw) - Math.max(0, p.dx)).toBe(16);
      expect(Math.min(H, p.dy + p.dh) - Math.max(0, p.dy)).toBe(16);
    }
    expect(borderMoved(big, o, { x: 12.4, y: -7 })).toEqual({ x: 12, y: -7 });
  });
  it('gets narrow sprites where they cover it, else twice as wide ones, the rows above and below around its middle', () => {
    const shape = (o: Partial<BorderOptions>) => borderShape(big, opts(o));
    expect(shape({ ends: null }).side).toEqual({ layers: 'mc', wide: false, tall: false });
    expect(shape({ side: null }).ends).toMatchObject({ wide: true });
    expect(shape({})).toMatchObject({ side: { wide: true }, ends: { wide: true, x: 48 } });
    expect(shape({ side: { layers: 'both', wide: false, tall: false }, ends: null }).side).toEqual({ layers: 'both', wide: true, tall: false });
    const small = shape({ side: null, size: 0.4, x: 60 }), p = borderPlace(big, opts({ side: null, size: 0.4, x: 60 }));
    expect(small.ends!.wide).toBe(false);
    expect(Math.abs(small.ends!.x + 96 - (p.dx + p.dw / 2))).toBeLessThanOrEqual(2);
    expect([borderBusy(shape({})), borderBusy(shape({ side: null })), borderBusy(shape({ ends: null }))]).toEqual([{ side: 2, ends: 8 }, { side: 0, ends: 7 }, { side: 4, ends: 0 }]);
  });
});

describe('convertBordered', () => {
  it('keeps a picture of the colours the sprites have as it is, over all four borders', () => {
    // (a colour for each sprite's place at most beside the background, the rows' own lines as they lie on the screen)
    const at = (x: number, y: number) => ((x >> 2) % 7 < 3 ? 6 : x < 192 ? 14 : 3), { made, diff } = convertBordered(img(W, H, at), { ...plain, bg: 6 });
    expect(wrong(borderPixels(made), at)).toBe(0);
    expect(diff).toBeLessThan(0.01);
    expect(made.picture.mode).toBe('mc');
  });
  it('is the picture alone on the screen, as it is converted without borders', () => {
    const src = colourfulPicture(), o = { format: 'koala', fit: 'exact', bg: 6, dither: 'bayer4' } as const, { made } = convertBordered(src, o), { picture } = convertPicture(src, o);
    expect(made.picture.bitmap).toEqual(picture.bitmap);
    expect(made.picture.screens).toEqual(picture.screens);
    const a = borderRgba(made), b = convRgba(picture);
    expect([a.width, a.height]).toEqual([384, 272]);
    for (let y = 0; y < 200; y++) expect(a.data.subarray(((TOP + y) * W + LEFT) * 4, ((TOP + y) * W + LEFT + 320) * 4)).toEqual(b.data.subarray(y * 1280, (y + 1) * 1280));
  });
  it('shows the border where it is closed, and has no sprites there', () => {
    const src = img(W, H, x => (x & 32 ? 1 : 5));
    for (const [o, zones] of [[{ side: null }, ['ends']], [{ ends: null }, ['side']]] as const) {
      const { made } = convertBordered(src, { ...o, border: 9, fit: 'stretch' }), px = borderPixels(made);
      expect(borderPlan(made.shape).zones.map(z => z.what)).toEqual(zones);
      expect(made.sprites.length).toBe(1);
      expect(wrong(px, () => 9, (x, y) => !borderOpen(made.shape, x, y))).toBe(0);
      expect(wrong(borderPixels({ ...made, border: 2 }), () => 2, (x, y) => !borderOpen(made.shape, x, y))).toBe(0);
      const aim = borderAim(src, { ...o, border: 9 }), shut = o.side === null ? 4 * (100 * W) : 0, rgb = CONV_PALETTES[BORDER_DEFAULTS.palette].rgb[9];
      expect([...aim.data.subarray(shut, shut + 3)]).toEqual([...rgb]);
    }
  });
  it('moved, the picture is in another place and the sprites with it', () => {
    const dot = img(40, 30, () => 1), px = (x: number, y: number) => borderPixels(convertBordered(dot, { ...plain, x, y }).made);
    for (const [x, y] of [[0, 0], [-170, 0], [170, -120], [0, 120]]) {
      const p = borderPlace(dot, opts({ ...plain, x, y })), inside = (a: number, b: number) => a >= p.dx && a < p.dx + p.dw && b >= p.dy && b < p.dy + p.dh;
      expect(wrong(px(x, y), (a, b) => (inside(a, b) ? 1 : 0)), `${x}, ${y}`).toBeLessThanOrEqual(2 * p.dh);
    }
    expect(borderCount(convertBordered(dot, plain).made).empty).toBe(borderCount(convertBordered(dot, plain).made).all);
  });
  it('a hires picture: what is behind the sprites at the sides is a colour of its last cells, black above and below', () => {
    const src = img(W, 200, (x, y) => ((x ^ y) & 1 ? 6 : 14)), { made } = convertBordered(src, { ...plain, format: 'art', side: { layers: 'hires', wide: false, tall: false }, ends: null }), px = borderPixels(made);
    expect(wrong(px, (x, y) => ((x ^ (y - TOP)) & 1 ? 6 : 14), (x, y) => borderOpen(made.shape, x, y))).toBe(0);
    const none = borderPixels({ ...made, sprites: made.sprites.map(s => s.map((v, i) => (i % 64 === 63 ? v : 0))) });
    for (let row = 0; row < 25; row++) expect([none[(TOP + row * 8 + 3) * W + 370], none[(TOP + row * 8 + 4) * W + 5]]).toEqual([made.picture.screens[0][row * 40 + 39] & 15, made.picture.screens[0][row * 40 + 39] & 15]);
  });
  it('twice as high: two lines of the sprites are one, worked out from both, and there are half as many of them', () => {
    const big = { layers: 'mc', wide: true, tall: true } as const, low = { ...big, tall: false }, src = colourfulPicture(), of = (side: BorderAsk, ends: BorderAsk) => convertBordered(src, { fit: 'stretch', side, ends });
    const a = of(big, big), b = of(low, low), px = borderPixels(a.made);
    expect([borderCount(a.made).all, borderCount(b.made).all]).toEqual([14 + 12, 28 + 24]);
    for (let line = 17; line < 287; line += 2) for (let x = 0; x < W; x++) if (x < LEFT || x >= LEFT + 320 || line < 51 || line > 250) expect(px[(line - 16) * W + x]).toBe(px[(line - 15) * W + x]);
    expect(b.diff).toBeLessThan(a.diff);
    // (lines of black and white in turn are what lies between them, not the one or the other; the border opens within the first two)
    const grey = convertBordered(img(W, H, (_, y) => (y & 1 ? 1 : 0)), { ...plain, side: { ...big }, ends: null }), seen = new Set<number>();
    borderPixels(grey.made).forEach((c, i) => { const x = i % W, y = Math.floor(i / W); if (x < LEFT && y > TOP + 1 && y < TOP + 200) seen.add(c); });
    expect([...seen].filter(c => c === 0 || c === 1)).toEqual([]);
  });
  it('has each colour allowed, and no other, in the bitmap and the sprites', () => {
    const colors = (1 << 0) | (1 << 6) | (1 << 14) | (1 << 3) | (1 << 1);
    for (const layers of ['mc', 'hires', 'both'] as const) for (const format of ['koala', 'art'] as const) {
      const { made } = convertBordered(colourfulPicture(), { format, colors, fit: 'stretch', side: { layers, wide: null, tall: false }, ends: { layers, wide: null, tall: false } });
      expect([...new Set(borderPixels(made))].filter(c => !((colors >> c) & 1))).toEqual([]);
      for (const [i, z] of borderPlan(made.shape).zones.entries()) for (let l = 0; l < z.hires + z.multi; l++) for (let r = 0; r < z.rows; r++) for (let k = 0; k < z.cols; k++) expect(made.sprites[i][zoneSprite(z, l, r, k) * 64 + 63] >> 7).toBe(l < z.hires ? 0 : 1);
    }
  });
  it('more sprites draw it better, and the modes with no time for them are refused', () => {
    const src = colourfulPicture(), off = (o: Partial<BorderOptions>) => convertBordered(src, { fit: 'stretch', ...o }).diff;
    expect(off({ ends: null })).toBeLessThan(off({ ends: null, side: { layers: 'mc', wide: true, tall: false } }));
    expect((['hires', 'mc', 'fli', 'afli', 'ifli', 'mci'] as const).map(borderMode)).toEqual([true, true, false, false, false, false]);
    expect(() => convertBordered(src, { format: 'fli' as never })).toThrow();
  });
});

describe('borderPlan', () => {
  const kinds: BorderStrip[] = (['mc', 'hires', 'both'] as const).flatMap(layers => [false, true].map(wide => ({ layers, wide, tall: false })));
  it('finds the time for every write, whatever the sprites and wherever the rows above and below are', () => {
    for (const side of [null, ...kinds.filter(k => k.layers !== 'both' || k.wide)]) for (const [i, ends] of [null, ...kinds].entries()) {
      if (!side && !ends) continue;
      for (const middle of ends ? [40, 100 + 17 * i, 340] : [0]) {
        const p = borderPlan(shapeOf(side, ends, middle));
        // (done before the first interrupt of the next frame, and the colours a row has its own but for a line or two)
        expect(p.parts[p.parts.length - 1].end / 63).toBeLessThan(296);
        for (const [zi, z] of p.zones.entries()) for (const [row, line] of z.lines.entries()) for (let l = 0; l < z.hires + z.multi; l++) for (let col = 0; col < z.cols; col++) {
          let off = 0;
          for (let y = 0; y < 21; y++) if (line + y >= 16 && line + y < (ends ? 288 : 251) && p.ownAt(zi, l, col, line + y) !== row) off++;
          expect(off).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
