/* Convert picture → Sprites (spec 13.5w): the shapes a C64 can show, pictures made of sprites' colours kept as they are,
 * layers for more colours, what is see-through, and the part of a picture that is marked. */
import { describe, expect, it } from 'vitest';
import {
  C64_RGB, convertSprites, matEmpty, matMaxCols, matMaxRows, matOwn, matPixels, matRgba, matRowColours, matShape, matSize, matSprite, SPRITE_DEFAULTS, spriteAim, spriteOptions, wholePlace, type Rgba, type SpriteMat, type SpriteOptions,
} from '../src';
import { wholePlan } from '../src/c64/border-plan';
import { colourfulPicture } from './helpers/picture';

/** a picture of w × h pixels, each the C64 colour (or the red, green, blue and opacity) `at` gives; null: see-through */
function img(w: number, h: number, at: (x: number, y: number) => number | readonly number[] | null): Rgba {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(x, y), c = v === null ? [0, 0, 0, 0] : typeof v === 'number' ? C64_RGB[v] : v, o = (y * w + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3] ?? 255;
  }
  return { width: w, height: h, data };
}
/** numbers that look random, the same each time */
function rng(seed: number) { let s = seed >>> 0; return (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n); }; }
/** `n` different colours of the 16, none of `not` */
function pick(r: (n: number) => number, n: number, not: number[] = []): number[] { const out: number[] = []; while (out.length < n) { const c = r(16); if (!out.includes(c) && !not.includes(c)) out.push(c); } return out; }
const plain = { dither: 'none', fit: 'exact', luma: 1 } as const;
/** how many pixels of the mat are not the colour `at` gives (null: nothing is drawn there) */
function wrong(m: SpriteMat, at: (x: number, y: number) => number | null): number {
  const px = matPixels(m), w = m.cols * 24;
  let n = 0;
  for (let i = 0; i < px.length; i++) { const v = at(i % w, Math.floor(i / w)); if (v === null ? px[i] >= 0 : (px[i] < 0 ? m.bg : px[i]) !== v) n++; }
  return n;
}

describe('the shape of a mat', () => {
  it('has eight sprites on a raster line at most: more layers, fewer columns', () => {
    expect([1, 2, 3, 4, 5, 8].map(l => matMaxCols(false, l))).toEqual([8, 4, 2, 2, 1, 1]);
    expect([1, 2, 3, 4].map(l => matMaxCols(true, l))).toEqual([7, 4, 2, 2]);
    expect([matMaxRows(false), matMaxRows(true)]).toEqual([10, 5]);
    for (let cols = 0; cols < 12; cols++) for (let hires = 0; hires < 10; hires++) for (let multi = 0; multi < 10; multi++) for (const wide of [false, true]) {
      const s = matShape({ cols, rows: 99, hires, multi, wide, tall: wide }), layers = s.hires + s.multi;
      expect(layers).toBeGreaterThan(0);
      expect(s.cols * layers).toBeLessThanOrEqual(8);
      expect(s.cols).toBeGreaterThan(0);
      expect(s.rows).toBe(wide ? 5 : 10);
      if (cols > 0 && cols * (hires + multi) <= (wide ? 7 : 8) && hires + multi > 0) expect([s.cols, s.hires, s.multi]).toEqual([cols, hires, multi]);
    }
    expect(matShape({ cols: NaN, rows: 2.6, hires: 0, multi: 0, wide: false, tall: false })).toEqual({ cols: 1, rows: 3, hires: 0, multi: 1, wide: false, tall: false });
  });
  it('covers 24 × 21 pixels a sprite, twice that expanded', () => {
    const s = { cols: 3, rows: 2, hires: 0, multi: 1, wide: false, tall: false };
    expect(matSize(s)).toEqual({ width: 72, height: 42 });
    expect(matSize({ ...s, wide: true })).toEqual({ width: 144, height: 42 });
    expect(matSize({ ...s, tall: true })).toEqual({ width: 72, height: 84 });
  });
  it('has the two shared colours changed for each row where a C64 has the time', () => {
    const shape = (cols: number, multi: number) => ({ cols, rows: 4, hires: 0, multi, wide: false, tall: false });
    expect([[8, 1], [4, 1], [4, 2], [3, 2], [2, 2], [1, 6]].map(([c, m]) => matRowColours(shape(c, m)))).toEqual(Array(6).fill(true));
    expect([[2, 4], [1, 7], [1, 8]].map(([c, m]) => matRowColours(shape(c, m)))).toEqual([false, false, false]);
    expect(spriteOptions({ ...shape(2, 4) }).byRow).toBe(false);
    expect(spriteOptions({ ...shape(2, 2) }).byRow).toBe(true);
    expect(spriteOptions({ ...shape(2, 2), rows: 1 }).byRow).toBe(false);
    expect(spriteOptions({ ...shape(2, 2), mc1: 3, mc2: 4 }).byRow).toBe(false);
  });
});

describe('convertSprites: pictures sprites can show are kept as they are', () => {
  it('hires: the background and one colour in each 24 × 21 pixels', () => {
    const r = rng(1), own = Array.from({ length: 24 }, () => pick(r, 1, [6])[0]), bit = Array.from({ length: 96 * 126 }, () => r(2)), at = (x: number, y: number) => (bit[y * 96 + x] ? own[Math.floor(y / 21) * 4 + Math.floor(x / 24)] : 6);
    const { mat, diff } = convertSprites(img(96, 126, at), { ...plain, cols: 4, rows: 6, hires: 1, multi: 0 });
    expect(mat.sprites.length).toBe(24 * 64);
    expect(mat.bg).toBe(6);
    expect(wrong(mat, at)).toBe(0);
    expect(diff).toBe(0);
    expect(Array.from({ length: 24 }, (_, n) => matOwn(mat, n))).toEqual(own);
    expect(mat.sprites.filter((_, i) => i % 64 === 63).every(b => !(b & 0x80))).toBe(true);
  });
  it('multicolour: two more colours, the same in all of the mat or in each row', () => {
    for (const byRow of [false, true]) {
      const r = rng(byRow ? 3 : 2), rows = Array.from({ length: 5 }, () => pick(r, 2, [0])), own = Array.from({ length: 40 }, (_, n) => pick(r, 1, [0, ...rows[byRow ? Math.floor(n / 8) : 0]])[0]), bit = Array.from({ length: 96 * 105 }, () => r(4));
      const at = (x: number, y: number) => { const row = Math.floor(y / 21), v = bit[y * 96 + (x >> 1)]; return v === 0 ? 0 : v === 3 ? own[row * 8 + Math.floor(x / 24)] : rows[byRow ? row : 0][v - 1]; };
      const { mat, diff } = convertSprites(img(192, 105, at), { ...plain, cols: 8, rows: 5, byRow });
      expect(wrong(mat, at)).toBe(0);
      expect(diff).toBe(0);
      expect(mat.sprites.filter((_, i) => i % 64 === 63).every(b => (b & 0x80) !== 0)).toBe(true);
      expect(new Set(Array.from({ length: 5 }, (_, k) => `${mat.mc[2 * k]} ${mat.mc[2 * k + 1]}`)).size).toBe(byRow ? 5 : 1);
    }
  });
  it('two layers of multicolour: four colours and the background in each place', () => {
    const r = rng(4), shared = pick(r, 2, [11]), own = Array.from({ length: 6 }, () => pick(r, 2, [11, ...shared])), bit = Array.from({ length: 36 * 42 }, () => r(5));
    const at = (x: number, y: number) => { const v = bit[y * 36 + (x >> 1)], n = Math.floor(y / 21) * 3 + Math.floor(x / 24); return v === 0 ? 11 : v < 3 ? shared[v - 1] : own[n][v - 3]; };
    const { mat } = convertSprites(img(72, 42, at), { ...plain, cols: 3, rows: 2, multi: 2 });
    expect(mat.sprites.length).toBe(12 * 64);
    expect(wrong(mat, at)).toBe(0);
  });
  it('a hires layer in front of a multicolour one draws single pixels', () => {
    // a picture of two-wide pixels, with single ones of a colour of its own in front
    const at = (x: number, y: number) => ((x * 7 + y * 5) % 11 === 0 ? 1 : [0, 2, 8, 7][((x >> 1) + y * 3) & 3]);
    const both = convertSprites(img(48, 42, at), { ...plain, cols: 2, rows: 2, hires: 1, multi: 1 }), multi = convertSprites(img(48, 42, at), { ...plain, cols: 2, rows: 2, multi: 1 });
    expect(wrong(both.mat, at)).toBe(0);
    expect(both.diff).toBe(0);
    expect(wrong(multi.mat, at)).toBeGreaterThan(100);
    expect(matOwn(both.mat, 0)).toBe(1);
  });
  it('expanded: a pixel of the picture is one of the sprites\', which covers two of the screen\'s each way', () => {
    const at = (x: number, y: number) => ((x + y) & 1 ? 5 : 0), shape = { cols: 2, rows: 2, hires: 1, multi: 0, wide: true, tall: true }, { mat } = convertSprites(img(48, 42, at), { ...plain, ...shape });
    expect(wrong(mat, at)).toBe(0);
    const shown = matRgba(mat);
    expect([shown.width, shown.height]).toEqual([96, 84]);
    for (let y = 0; y < 84; y++) for (let x = 0; x < 96; x++) if (shown.data[(y * 96 + x) * 4 + 1] !== C64_RGB[at(x >> 1, y >> 1)][1]) throw new Error(`${x} ${y}`);
    // (a picture as large as the mat is on the screen, fitted to it: two of its pixels one of the sprites')
    expect(wrong(convertSprites(img(96, 84, (x, y) => at(x >> 1, y >> 1)), { ...plain, ...shape, fit: 'fit' }).mat, at)).toBe(0);
  });
  it('a drawing in the C64\'s two-wide pixels is taken pixel for pixel', () => {
    const r = rng(5), bit = Array.from({ length: 12 * 21 }, () => [0, 2, 7, 10][r(4)]), { mat } = convertSprites(img(12, 21, (x, y) => bit[y * 12 + x]), { ...plain, fit: 'double', cols: 1, rows: 1 });
    expect(wrong(mat, (x, y) => bit[y * 12 + (x >> 1)])).toBe(0);
  });
});

describe('convertSprites: a drawing smaller than the mat', () => {
  it('pixel for pixel it is on a sprite\'s edge, near the middle: a drawing made of sprites is as many sprites', () => {
    // (two by one sprites, each in colours of its own, in a mat of six by four: at the third column and the second row)
    const at = (x: number, y: number) => (y < 2 || y > 18 ? null : x < 24 ? [2, 7][(x >> 1) & 1] : [5, 1][(x >> 2) & 1]), key = [250, 0, 250] as const;
    const pic = img(48, 21, (x, y) => at(x, y) ?? key);
    for (const wide of [false, true]) {
      const { mat, diff } = convertSprites(pic, { ...plain, cols: 6, rows: 4, bg: 0, clear: key, near: 0, wide });
      expect(diff).toBeCloseTo(0, 5);
      expect(matEmpty(mat)).toBe(22);
      expect(wrong(mat, (x, y) => (x >= 48 && x < 96 && y >= 21 && y < 42 ? at(x - 48, y - 21) : null))).toBe(0);
    }
  });
});

describe('convertSprites: layers, colours and limits', () => {
  const pic = colourfulPicture(), of = (o: Partial<SpriteOptions>) => convertSprites(pic, { fit: 'stretch', cols: 2, rows: 4, multi: 1, ...o });
  it('each layer more comes nearer the picture', () => {
    const multi = [1, 2, 3, 4].map(m => of({ multi: m, byRow: false }).diff), hires = [1, 2, 3, 4].map(h => of({ hires: h, multi: 0 }).diff);
    for (const d of [multi, hires]) for (let k = 1; k < 4; k++) expect(d[k], d.join(' ')).toBeLessThan(d[k - 1]);
    expect(of({ hires: 1 }).diff).toBeLessThan(multi[0]);
  });
  it('colours of its own in each row come nearer than the same in all', () => {
    expect(of({ byRow: true }).diff).toBeLessThan(of({ byRow: false }).diff);
    const { mat } = of({ byRow: false });
    expect(new Set(Array.from({ length: 4 }, (_, r) => `${mat.mc[2 * r]} ${mat.mc[2 * r + 1]}`)).size).toBe(1);
  });
  it('uses the colours allowed, and those chosen for the background and the shared ones', () => {
    const { mat } = of({ colors: (1 << 0) | (1 << 2) | (1 << 7) | (1 << 14), multi: 2 }), used = new Set(matPixels(mat));
    for (const c of used) expect([-1, 0, 2, 7, 14]).toContain(c);
    const set = of({ bg: 6, mc1: 11, mc2: 12, multi: 2 }).mat;
    expect(set.bg).toBe(6);
    expect([...set.mc]).toEqual([11, 12, 11, 12, 11, 12, 11, 12]);
    const one = of({ mc1: 5 }).mat;
    expect([0, 1, 2, 3].map(r => one.mc[2 * r])).toEqual([5, 5, 5, 5]);
    expect(Math.max(...one.mc.filter((_, i) => i & 1))).not.toBe(5);
  });
  it('a sky is the background, so that it goes on around the sprites; the sprites draw only what is in it', () => {
    const SKY = 14, far = (x: number, y: number) => (x - 48) ** 2 + (y - 42) ** 2, ball = img(96, 84, (x, y) => (far(x, y) < 1000 ? [235 - x, 60 + y, 40] : SKY));
    for (const layers of [{ hires: 0, multi: 1 }, { hires: 1, multi: 1 }, { hires: 2, multi: 0 }]) {
      const { mat } = convertSprites(ball, { cols: 4, rows: 4, ...layers }), px = matPixels(mat);
      expect(mat.bg).toBe(14);
      for (let y = 0; y < 84; y++) for (let x = 0; x < 96; x++) if (far(x, y) > 1300) expect(px[y * 96 + x]).toBe(-1);
    }
  });
  it('a dark picture is on black though another background would be a little nearer; a light one has the colour it is drawn best with', () => {
    const warm = (g: number) => img(96, 84, (x, y) => { const v = g * (0.5 + 0.5 * Math.sin(x / 9) * Math.cos(y / 11)); return [v, v * 0.7, v * 0.35]; });
    const made = (g: number, bg: number | null = null) => convertSprites(warm(g), { cols: 4, rows: 4, bg }), dark = made(140), brown = made(140, 9);
    expect(dark.mat.bg).toBe(0);
    expect(brown.diff).toBeLessThan(dark.diff);
    expect(dark.diff).toBeLessThan(brown.diff * 1.04);
    expect(made(200).mat.bg).not.toBe(0);
  });
  it('every dither draws; what the mat shows is what its bytes say', () => {
    for (const dither of ['none', 'floyd', 'atkinson', 'bayer4', 'checker', 'noise'] as const) for (const [hires, multi] of [[0, 2], [1, 1], [2, 0]]) {
      const { mat, diff } = of({ dither, hires, multi });
      expect(diff).toBeGreaterThan(0);
      expect(diff).toBeLessThan(16);
      expect(mat.sprites.length).toBe(16 * 64);
      const all = matPixels(mat), front = matPixels(mat, 0), back = matPixels(mat, 1);
      for (let i = 0; i < all.length; i++) if (all[i] !== (front[i] >= 0 ? front[i] : back[i])) throw new Error(`${dither} ${i}`);
    }
  });
  it('a number of the sprites is in front of the higher ones', () => {
    const m: SpriteMat = { cols: 1, rows: 1, hires: 1, multi: 1, wide: false, tall: false, sprites: new Uint8Array(128), mc: Uint8Array.of(3, 4), bg: 9 };
    m.sprites[0] = 0b01000000; m.sprites[63] = 1; m.sprites[64] = 0b01101100; m.sprites[127] = 0x82;
    expect([...matPixels(m).slice(0, 10)]).toEqual([3, 1, 2, 2, 4, 4, -1, -1, -1, -1]);
    expect(matSprite(m, 1, 0, 0)).toBe(1);
    expect(matEmpty(m)).toBe(0);
    expect(matEmpty({ ...m, sprites: new Uint8Array(128) })).toBe(2);
    const bare = matRgba(m, 'pepto', null, false);
    expect([bare.data[3], bare.data[6 * 4 + 3]]).toEqual([255, 0]);
  });
});

describe('convertSprites: over the whole screen and its borders', () => {
  const whole = { whole: true, tall: true } as const, opts = (o: Partial<SpriteOptions>): SpriteOptions => ({ ...SPRITE_DEFAULTS, ...whole, ...o });
  it('is eight columns of sprites twice as wide, in one layer, and all the rows there are', () => {
    expect(matShape({ cols: 3, rows: 2, hires: 2, multi: 2, wide: false, tall: true, whole: true })).toEqual({ cols: 8, rows: 7, hires: 0, multi: 1, wide: true, tall: true, whole: true });
    expect(matShape({ cols: 3, rows: 2, hires: 1, multi: 0, wide: true, tall: false, whole: true })).toEqual({ cols: 8, rows: 14, hires: 1, multi: 0, wide: true, tall: false, whole: true });
    expect(matSize(matShape(opts({})))).toEqual({ width: 384, height: 272 });
    const r = matRgba(convertSprites(colourfulPicture(), whole).mat), a = spriteAim(colourfulPicture(), whole);
    expect([r.width, r.height, a.width, a.height]).toEqual([384, 272, 384, 272]);
  });
  it('the picture is fitted to what is seen of it, made larger or smaller, and moved in steps of the sprites\' pixels', () => {
    const at = (o: Partial<SpriteOptions>, i = { width: 768, height: 544 }) => { const p = wholePlace(i, opts(o)); return [p.dx, p.dy, p.dw, p.dh]; };
    expect(at({ fit: 'fit' })).toEqual([0, 0, 384, 272]);
    expect(at({ fit: 'fit', size: 0.5 })).toEqual([96, 68, 192, 136]);
    expect(at({ fit: 'fit', size: 0.5, x: 9, y: -7 })).toEqual([104, 60, 192, 136]);
    expect(at({ fit: 'fit', size: 0.5, x: 7, y: -7, hires: 1, multi: 0, tall: false })).toEqual([102, 61, 192, 136]);
    // (pixel for pixel: one of the picture's is one of the sprites', two of the screen's each way)
    expect(at({ fit: 'exact' }, { width: 100, height: 60 })).toEqual([92, 76, 200, 120]);
    expect(at({ fit: 'double' }, { width: 80, height: 60 })).toEqual([32, 76, 320, 120]);
  });
  it('a picture its sprites can show is there pixel for pixel, each two of the screen\'s wide and high, from edge to edge', () => {
    // (its rows are 21 of its lines each, and the first starts three above what is seen: a colour of its own in each sprite)
    for (const [hires, seed] of [[1, 3], [0, 4]] as const) {
      const r = rng(seed), own = Array.from({ length: 56 }, () => pick(r, 1, [6, 1, 2])[0]), src = img(192, 136, (x, y) => { const p = own[Math.floor((y + 3) / 21) * 8 + Math.floor(x / 24)]; return hires ? ((x * 3 + y) % 5 < 2 ? p : 6) : [6, 1, p, 2][((x >> 1) + y) & 3]; });
      const { mat } = convertSprites(src, { ...plain, ...whole, hires, multi: 1 - hires, bg: 6, mc1: 1, mc2: 2 }), px = matRgba(mat), plan = wholePlan(!!hires, true);
      let off = 0;
      /** a line of the sprites that does without a shared colour, as it changes there */
      const without = (x: number, y: number) => { const l = (y >> 1) + 3, at = [Math.floor(x / 48), Math.floor(l / 21), l % 21] as const; return !hires && (plan.pairOn('mc1', 0, ...at).length > 1 || plan.pairOn('mc2', 0, ...at).length > 1); };
      for (let y = 0; y < 272; y++) for (let x = 0; x < 384; x++) { const o = (y * 384 + x) * 4, s = ((y >> 1) * 192 + (x >> 1)) * 4; if (!without(x, y) && (px.data[o] !== src.data[s] || px.data[o + 1] !== src.data[s + 1] || px.data[o + 2] !== src.data[s + 2])) off++; }
      expect(off, `hires ${hires}`).toBe(0);
    }
  });
  it('a colour that changes under a sprite is not drawn with on that line, with the background a colour of the picture or not', () => {
    for (const holes of [true, false]) for (const tall of [true, false]) {
      const { mat } = convertSprites(colourfulPicture(), { whole: true, tall, fit: 'fill', bg: 0, holes }), plan = wholePlan(false, tall);
      let looked = 0;
      for (let row = 0; row < mat.rows; row++) for (let col = 0; col < 8; col++) for (let y = 0; y < 21; y++) for (const [k, bits] of [['mc1', 1], ['mc2', 3]] as const) {
        const there = plan.pairOn(k, 0, col, row, y).map(b => mat.mc[2 * b + (bits >> 1)]);
        // (below what is seen the next frame's are written)
        if (there.every(c => c === there[0]) || plan.zones[0].lines[row] + y * (tall ? 2 : 1) >= 288) continue;
        looked++;
        // (one or two sprites at the left, on one line of a row)
        expect([col < 2, y === 0]).toEqual([true, true]);
        const at = matSprite(mat, 0, row, col) * 64 + 3 * y;
        for (let x = 0; x < 12; x++) expect((mat.sprites[at + (x >> 2)] >> (6 - 2 * (x & 3))) & 3).not.toBe(bits);
      }
      expect(looked).toBeGreaterThan(0);
    }
  });
  it('nothing is drawn past what is seen; twice as high they have half the bytes', () => {
    const [a, b] = [true, false].map(tall => convertSprites(colourfulPicture(), { whole: true, tall, fit: 'fill' }));
    expect([a.mat.sprites.length, b.mat.sprites.length]).toEqual([56 * 64, 112 * 64]);
    for (const { mat } of [a, b]) { const w = 192, px = matPixels(mat), ky = mat.tall ? 2 : 1; for (let i = 0; i < px.length; i++) { const y = Math.floor(i / w) * ky; if (y < 6 || y >= 278) expect(px[i]).toBe(-1); } }
    // (a pair of shared colours for each row, as there is the time)
    expect(new Set(Array.from({ length: 7 }, (_, r) => `${a.mat.mc[2 * r]} ${a.mat.mc[2 * r + 1]}`)).size).toBeGreaterThan(1);
  });
});

describe('convertSprites: what is see-through', () => {
  // a disc of three colours, see-through around it, a black eye in it
  const inside = (x: number, y: number) => (x - 24) ** 2 + (y - 21) ** 2 < 300, disc = (x: number, y: number) => (inside(x, y) ? ((x - 24) ** 2 + (y - 21) ** 2 < 16 ? 0 : [2, 10, 7][Math.floor(y / 14) % 3]) : null);
  it('what is transparent is not drawn, and the background is black there', () => {
    const { mat } = convertSprites(img(48, 42, disc), { ...plain, cols: 2, rows: 2, multi: 2 }), px = matPixels(mat);
    expect(mat.bg).toBe(0);
    let holes = 0, drawnOut = 0;
    for (let y = 0; y < 42; y++) for (let x = 0; x < 48; x++) { const all = inside(x, y) && inside(x ^ 1, y), none = !inside(x, y) && !inside(x ^ 1, y); if (none && px[y * 48 + x] >= 0) drawnOut++; if (all && px[y * 48 + x] < 0) holes++; }
    expect(drawnOut).toBe(0);
    // (the eye has the background's colour: it is left out)
    expect(holes).toBeGreaterThan(20);
  });
  it('a figure drawn whole has no holes in it: what is black is drawn', () => {
    const { mat } = convertSprites(img(48, 42, disc), { ...plain, cols: 2, rows: 2, multi: 2, holes: false }), px = matPixels(mat);
    for (let y = 0; y < 42; y++) for (let x = 0; x < 48; x++) if (inside(x, y) && inside(x ^ 1, y)) { if (px[y * 48 + x] < 0) throw new Error(`a hole at ${x} ${y}`); }
    expect(px[21 * 48 + 24]).toBe(0);
  });
  it('a colour of the picture can be the see-through one, and those near it', () => {
    const pic = img(48, 42, (x, y) => (inside(x, y) ? 2 : (x + y) & 1 ? [255, 0, 255] : [245, 8, 250])), drawn = (near: number) => matPixels(convertSprites(pic, { ...plain, cols: 2, rows: 2, hires: 1, multi: 0, clear: [255, 0, 255], near, bg: 0, colors: 0xffff }).mat).filter(v => v >= 0).length;
    const figure = Array.from({ length: 48 * 42 }, (_, i) => inside(i % 48, Math.floor(i / 48))).filter(Boolean).length;
    expect(drawn(0.1)).toBe(figure);
    expect(drawn(0)).toBeGreaterThan(figure + 200);
    const aim = spriteAim(pic, { ...plain, cols: 2, rows: 2, clear: [255, 0, 255], near: 0.1 });
    expect([aim.width, aim.height, aim.data[3], aim.data[(21 * 48 + 24) * 4 + 3]]).toEqual([48, 42, 0, 255]);
  });
});

describe('convertSprites: a part of the picture', () => {
  it('only the part marked is converted, whatever is around it', () => {
    const at = (x: number, y: number) => ((x >> 1) + y) % 3 === 0 ? 2 : ((x >> 1) + y) % 3 === 1 ? 7 : 0, area = { x: 60, y: 33, w: 48, h: 42 };
    const pic = img(200, 120, (x, y) => (x >= 60 && x < 108 && y >= 33 && y < 75 ? at(x - 60, y - 33) : 5));
    const { mat, diff } = convertSprites(pic, { ...plain, area, cols: 2, rows: 2 });
    expect(wrong(mat, at)).toBe(0);
    expect(diff).toBe(0);
    // (stretched to a mat of another shape it is still that part alone)
    const other = convertSprites(pic, { ...plain, area, fit: 'stretch', cols: 5, rows: 1 }).mat;
    expect([...new Set(matPixels(other))].filter(c => c === 5)).toEqual([]);
  });
});
