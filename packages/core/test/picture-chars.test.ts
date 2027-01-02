/* Convert picture → Chars (spec 13.5w): pictures a charset can show kept as they are in each mode, no more chars than
 * there is room for, the colours a cell can have, and what is see-through. */
import { describe, expect, it } from 'vitest';
import { C64_RGB, CHAR_MODE_LIST, CHAR_MODES, charAim, charOptions, charPixels, charRgba, charsetRgba, convertChars, type CharMode, type CharOptions, type CharPicture, type Rgba } from '../src';
import { colourfulPicture } from './helpers/picture';

/** a picture of w × h pixels, each the C64 colour (or the red, green and blue) `at` gives; null: see-through */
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
const plain = { dither: 'none', fit: 'exact', luma: 1 } as const;
/** a screen of random chars, `n` of them, as a C64 has it: the first one empty */
function random(mode: CharMode, seed: number, cols: number, rows: number, n: number, bgs: number[]): CharPicture {
  const r = rng(seed), cells = cols * rows, chars = Uint8Array.from({ length: n * 8 }, (_, i) => (i < 8 ? 0 : r(256))), screen = new Uint8Array(cells), color = new Uint8Array(cells);
  for (let i = 0; i < cells; i++) {
    screen[i] = i < n ? i : r(n);
    if (mode === 'ecm') { const b = r(4); screen[i] |= b << 6; do color[i] = r(16); while (color[i] === bgs[b]); }
    else if (mode === 'hires') { do color[i] = r(16); while (color[i] === bgs[0]); }
    else { do color[i] = r(16); while (bgs.includes(color[i] & 7)); }
  }
  return { mode, cols, rows, chars, screen, color, bgs: Uint8Array.from({ length: 4 }, (_, k) => bgs[k] ?? 0) };
}
/** how many pixels two of them differ in */
const differ = (a: CharPicture, b: CharPicture) => { const x = charPixels(a), y = charPixels(b); expect(x.length).toBe(y.length); let n = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) n++; return n; };

describe('convertChars: pictures a charset can show are kept as they are', () => {
  it.each([['hires', 256, [6]], ['multi', 256, [11, 12, 15]], ['ecm', 64, [0, 6, 11, 14]]] as const)('%s, with as many chars as there are', (mode, n, bgs) => {
    const was = random(mode, 5, 40, 25, n, [...bgs]), { pic, asked, diff } = convertChars(charRgba(was), { ...plain, mode });
    expect(differ(pic, was)).toBe(0);
    expect(diff).toBe(0);
    // (ECM: a cell of two backgrounds can be drawn the other way round, with a char more)
    if (mode !== 'ecm') expect(asked).toBeLessThanOrEqual(n);
    expect(pic.chars.length).toBe(Math.min(asked, CHAR_MODES[mode].max) * 8);
    expect(pic.bgs[0] === bgs[0] || mode === 'ecm').toBe(true);
    if (mode === 'multi') expect(new Set(pic.color.map(c => c >> 3)).size, 'hires cells and multicolour ones').toBe(2);
    if (mode === 'ecm') expect(new Set(pic.screen.map(c => c >> 6)).size).toBe(4);
  });
  it('a part of the screen: the cells asked for, the empty char the first', () => {
    const was = random('multi', 9, 7, 5, 20, [0, 11, 12]), { pic } = convertChars(charRgba(was), { ...plain, mode: 'multi', cols: 7, rows: 5 });
    expect([pic.cols, pic.rows, pic.screen.length, pic.color.length]).toEqual([7, 5, 35, 35]);
    expect(differ(pic, was)).toBe(0);
    expect([...pic.chars.subarray(0, 8)]).toEqual(Array(8).fill(0));
  });
  it('a drawing in two-wide pixels is taken pixel for pixel', () => {
    const was = random('multi', 11, 10, 5, 30, [0, 11, 12]);
    for (let i = 0; i < was.color.length; i++) was.color[i] |= 8;
    const px = charPixels(was), { pic } = convertChars(img(40, 40, (x, y) => px[y * 80 + 2 * x]), { ...plain, fit: 'double', mode: 'multi', cols: 10, rows: 5 });
    expect(differ(pic, was)).toBe(0);
  });
});

describe('convertChars: as many chars as there is room for', () => {
  const pic = colourfulPicture(), of = (o: Partial<CharOptions>) => convertChars(pic, { fit: 'stretch', ...o });
  it.each(CHAR_MODE_LIST)('%s: the most a set has, and fewer when asked; the fewer, the farther from the picture', (mode) => {
    const most = CHAR_MODES[mode].max, r = [most, most / 2, most / 8].map(max => of({ mode, max }));
    expect(r[0].asked).toBeGreaterThan(most);
    r.forEach((x, k) => expect(x.pic.chars.length / 8).toBeLessThanOrEqual([most, most / 2, most / 8][k]));
    expect(r[0].pic.chars.length / 8).toBeGreaterThan(most * 0.9);
    expect(r[2].diff).toBeGreaterThan(r[0].diff);
    for (const x of r) { const mask = mode === 'ecm' ? 63 : 255; expect(Math.max(...x.pic.screen.map(c => c & mask))).toBeLessThan(x.pic.chars.length / 8); }
    // (no two alike, and every one used)
    const seen = Array.from({ length: r[0].pic.chars.length / 8 }, (_, k) => r[0].pic.chars.subarray(k * 8, k * 8 + 8).join());
    expect(new Set(seen).size).toBe(seen.length);
    expect(new Set(r[0].pic.screen.map(c => c & (mode === 'ecm' ? 63 : 255))).size).toBeGreaterThanOrEqual(seen.length - 1);
  });
  it('asked for more than a set has: that many', () => {
    expect(charOptions({ mode: 'ecm', max: 256 }).max).toBe(64);
    expect(charOptions({ mode: 'hires', max: 999, cols: 99, rows: 0 })).toMatchObject({ max: 256, cols: 40, rows: 1 });
    expect(charOptions({ mode: 'odd' as CharMode, max: 0 })).toMatchObject({ mode: 'multi', max: 2 });
    expect(of({ mode: 'ecm', max: 256 }).pic.chars.length).toBeLessThanOrEqual(64 * 8);
  });
  it('an even area dithered in order is one char; the error handed on makes more of them', () => {
    const grey = (v: number) => [v, v, v], two = img(320, 200, x => grey(x < 160 ? 90 : 128));
    for (const mode of CHAR_MODE_LIST) { const { asked } = convertChars(two, { mode, fit: 'exact' }); expect(asked, mode).toBeLessThanOrEqual(3); }
    expect(convertChars(two, { mode: 'hires', fit: 'exact', dither: 'floyd' }).asked).toBeGreaterThan(3);
  });
});

describe('convertChars: colours and what is see-through', () => {
  const pic = colourfulPicture();
  it('the backgrounds chosen are kept, the others found; a multicolour cell\'s own colour is one of the first eight', () => {
    const m = convertChars(pic, { fit: 'stretch', mode: 'multi', bgs: [6, null, 1, null] }).pic;
    expect([m.bgs[0], m.bgs[2]]).toEqual([6, 1]);
    expect(m.bgs[1]).not.toBe(6);
    // (the same colour given for two of them, or for all: a cell's own colour does the rest)
    for (const bgs of [[0, 0, 0, 0], [0, 11, 11, 0], [0, 0, 11, 0]]) { const s = convertChars(img(320, 200, x => (x < 160 ? 0 : 1)), { fit: 'stretch', mode: 'multi', dither: 'none', bgs }).pic; expect([...new Set(charPixels(s))].sort(), bgs.join()).toEqual([0, 1]); expect([...s.bgs.subarray(0, 3)]).toEqual(bgs.slice(0, 3)); }
    const e = convertChars(pic, { fit: 'stretch', mode: 'ecm', bgs: [null, 5, null, 9] }).pic;
    expect([e.bgs[1], e.bgs[3]]).toEqual([5, 9]);
    expect(new Set(e.bgs).size).toBe(4);
    expect(convertChars(pic, { fit: 'stretch', mode: 'hires', bgs: [13] }).pic.bgs[0]).toBe(13);
  });
  it('uses only the colours allowed', () => {
    const may = [0, 2, 7, 10], colors = may.reduce((m, c) => m | (1 << c), 0);
    for (const mode of CHAR_MODE_LIST) for (const c of new Set(charPixels(convertChars(pic, { fit: 'stretch', mode, colors, max: 40 }).pic))) expect(may, mode).toContain(c);
    // (none of the first eight allowed: the cells have the shared colours only)
    const high = [8, 9, 12, 15];
    for (const c of new Set(charPixels(convertChars(pic, { fit: 'stretch', mode: 'multi', colors: high.reduce((m, k) => m | (1 << k), 0) }).pic))) expect(high).toContain(c);
  });
  it('what is see-through is the background, black unless another is chosen', () => {
    const disc = img(80, 80, (x, y) => ((x - 40) ** 2 + (y - 40) ** 2 < 900 ? [2, 10, 7][y % 3] : null));
    for (const mode of CHAR_MODE_LIST) for (const bg of [null, 6]) {
      const { pic: p } = convertChars(disc, { ...plain, mode, cols: 10, rows: 10, bgs: [bg] }), px = charPixels(p);
      expect(p.bgs[0]).toBe(bg ?? 0);
      for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) if ((x - 40) ** 2 + (y - 40) ** 2 > 1000 && px[y * 80 + x] !== (bg ?? 0)) throw new Error(`${mode}: ${px[y * 80 + x]} at ${x} ${y}`);
      expect(p.screen[0]).toBe(0);
    }
    const aim = charAim(disc, { ...plain, cols: 10, rows: 10 });
    expect([aim.width, aim.height, aim.data[3], aim.data[(40 * 80 + 40) * 4 + 3]]).toEqual([80, 80, 0, 255]);
  });
  it('a sky is the background all around what is in it; whole cells beside a picture are black', () => {
    // (a shaded ball in light blue, 132 pixels wide: no whole number of cells)
    const SKY = 14, far = (x: number, y: number) => (x - 60) ** 2 + (y - 52) ** 2;
    const ball = img(132, 104, (x, y) => (far(x, y) < 1500 ? [235 - x, 60 + y, 40] : SKY));
    const at = (mode: CharMode, o: Partial<CharOptions>) => convertChars(ball, { mode, fit: 'fit', luma: 1, cols: 17, rows: 13, ...o });
    for (const mode of ['multi', 'ecm'] as const) {
      const p = at(mode, {}).pic, px = charPixels(p), w = 17 * 8;
      expect(p.bgs[0], mode).toBe(14);
      // (to the last pixel of the cells, and beside the ball in the cells that have some of it)
      let other = 0;
      for (let y = 0; y < 104; y++) for (let x = 0; x < w; x++) if (far(x - 2, y) > 1800 && px[y * w + x] !== 14) other++;
      expect(other, mode).toBe(0);
      expect(at(mode, { cols: 25 }).pic.bgs[0], mode).toBe(0);
      expect(at(mode, { bgs: [6] }).pic.bgs[0], mode).toBe(6);
    }
    // (a hires cell has no other colour the ball's cells share: without it the ball is much further off, and it is kept)
    const best = at('hires', {}), sky = at('hires', { bgs: [14] });
    expect(best.pic.bgs[0]).not.toBe(14);
    expect(sky.diff).toBeGreaterThan(best.diff * 1.03);
  });
  it('only the part marked is converted', () => {
    const big = img(200, 100, (x, y) => (x >= 90 && x < 130 && y >= 21 && y < 61 ? ((x ^ y) & 4 ? 2 : 7) : 5)), { pic: p } = convertChars(big, { ...plain, area: { x: 90, y: 21, w: 40, h: 40 }, mode: 'hires', cols: 5, rows: 5 });
    expect([...new Set(charPixels(p))].sort()).toEqual([2, 7]);
  });
});

describe('the charset as a picture', () => {
  it('each char as the screen has it first, the rest the background', () => {
    const p = random('multi', 3, 10, 4, 34, [0, 11, 12]), s = charsetRgba(p), px = charPixels(p), rgb = (x: number, y: number) => [...s.data.slice((y * s.width + x) * 4, (y * s.width + x) * 4 + 3)];
    expect([s.width, s.height]).toEqual([256, 16]);
    for (let k = 0; k < 34; k++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) expect(rgb((k % 32) * 8 + x, Math.floor(k / 32) * 8 + y)).toEqual([...C64_RGB[px[(Math.floor(k / 10) * 8 + y) * 80 + (k % 10) * 8 + x]]]);
    expect(rgb(200, 12)).toEqual([...C64_RGB[0]]);
  });
});
