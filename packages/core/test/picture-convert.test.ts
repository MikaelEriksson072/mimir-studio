/* Convert picture (spec 13.5w): a picture of this computer's made a C64 picture of each mode, the files of each
 * format, the dithers and the adjustments; and the pictures a browser does not read, decoded. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  C64_RGB, CONV_DITHERS, CONV_FORMATS, CONV_FORMAT_LIST, CONV_MODES, CONV_PALETTES, convAim, convertPicture, convFile, convFileName, convFormatsOf, convFrames, convRgba, decodePicture, isPcPicture, readPicture,
  type ConvFormat, type ConvOptions, type ConvPicture, type Rgba,
} from '../src';

const W = 320, H = 200;
/** a picture of w × h pixels, each the C64 colour (or the red, green and blue) `at` gives */
function img(w: number, h: number, at: (x: number, y: number) => number | readonly [number, number, number]): Rgba {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(x, y), c = typeof v === 'number' ? C64_RGB[v] : v, o = (y * w + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  }
  return { width: w, height: h, data };
}
/** the raster line of a FLI picture whose colours line `y` has: its own, but the last three have the 197th's (the VIC-II
 *  makes no bad line below raster line $f7) */
const fliLine = (y: number) => Math.min(y, 196);
/** numbers that look random, the same each time */
function rng(seed: number) { let s = seed >>> 0; return (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n); }; }
/** `n` different colours of the 16, none of `not` */
function pick(r: (n: number) => number, n: number, not: number[] = []): number[] { const out: number[] = []; while (out.length < n) { const c = r(16); if (!out.includes(c) && !not.includes(c)) out.push(c); } return out; }
const plain = { dither: 'none', fit: 'exact' } as const;
const conv = (i: Rgba, o: Partial<ConvOptions>) => convertPicture(i, o).picture;
/** how many of the 320 × 200 pixels two frames differ in, from column `from` */
const differ = (a: ArrayLike<number>, b: ArrayLike<number>, from = 0) => { let n = 0; for (let y = 0; y < H; y++) for (let x = from; x < W; x++) if (a[y * W + x] !== b[y * W + x]) n++; return n; };

describe('convertPicture: pictures the C64 can show are kept as they are', () => {
  it('hires: any two colours in each 8×8 cell', () => {
    const r = rng(1), cells = Array.from({ length: 1000 }, () => pick(r, 2)), bit = Array.from({ length: W * H }, () => r(2));
    const at = (x: number, y: number) => cells[(y >> 3) * 40 + (x >> 3)][bit[y * W + x]];
    const p = conv(img(W, H, at), { ...plain, format: 'art' });
    expect(p.mode).toBe('hires');
    expect(p.screens.length).toBe(1);
    expect(differ(convFrames(p)[0], Array.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W))))).toBe(0);
    expect(convertPicture(img(W, H, at), { ...plain, format: 'doodle' }).diff).toBe(0);
  });

  it('multicolour: the background and three colours in each 4×8 cell, the background found', () => {
    const r = rng(2), bg = 6, cells = Array.from({ length: 1000 }, () => [bg, ...pick(r, 3, [bg])]), two = Array.from({ length: 160 * H }, () => r(4));
    const at = (x: number, y: number) => cells[(y >> 3) * 40 + (x >> 2)][two[y * 160 + x]];
    // (a picture 160 wide: its pixels are two of the C64's wide)
    const res = convertPicture(img(160, H, at), { ...plain, format: 'koala' }), p = res.picture;
    expect(p.bg).toBe(bg);
    expect(res.diff).toBe(0);
    expect(differ(convFrames(p)[0], Array.from({ length: W * H }, (_, i) => at((i % W) >> 1, Math.floor(i / W))))).toBe(0);
    // a background asked for is the one it gets, and the picture is then not the same
    const other = convertPicture(img(160, H, at), { ...plain, format: 'koala', bg: 1 });
    expect(other.picture.bg).toBe(1);
    expect(other.diff).toBeGreaterThan(0);
  });

  it('FLI: a colour a cell and two more for each raster line of it, right of the first three columns', () => {
    const r = rng(3), bg = 0, ram = Array.from({ length: 1000 }, () => pick(r, 1, [bg])[0]);
    const line = Array.from({ length: 8000 }, (_, k) => [bg, ...pick(r, 2, [bg, ram[k >> 3]]), ram[k >> 3]]), two = Array.from({ length: 160 * H }, () => r(4));
    const at = (x: number, y: number) => line[((y >> 3) * 40 + (x >> 2)) * 8 + (fliLine(y) & 7)][two[y * 160 + x]];
    for (const format of ['fli', 'bml'] as const) {
      const res = convertPicture(img(160, H, at), { ...plain, format }), p = res.picture;
      expect(p.screens.length).toBe(8);
      expect(p.bg).toBe(bg);
      expect(res.diff).toBe(0);
      const f = convFrames(p)[0];
      expect(differ(f, Array.from({ length: W * H }, (_, i) => at((i % W) >> 1, Math.floor(i / W))), 24)).toBe(0);
      // the first three columns: nothing in the bitmap, so the background
      for (let y = 0; y < H; y++) for (let x = 0; x < 24; x++) expect(f[y * W + x]).toBe(bg);
    }
  });

  it('FLI: a picture fitted beside the first three columns has them black when black draws it as well', () => {
    // (light blue all over: as the background it would be a light blue bar left of the picture, where nothing is drawn)
    const res = convertPicture(img(W, H, () => 14), { dither: 'none', fit: 'fill', format: 'bml' }), f = convFrames(res.picture)[0];
    expect(res.picture.bg).toBe(0);
    expect(res.diff).toBe(0);
    for (let y = 0; y < H; y += 7) { for (let x = 0; x < 24; x++) expect(f[y * W + x]).toBe(0); for (let x = 24; x < W; x += 5) expect(f[y * W + x]).toBe(14); }
    // taken pixel for pixel it is a C64's own picture, and keeps the background it has
    expect(convertPicture(img(W, H, () => 14), { dither: 'none', fit: 'exact', format: 'bml' }).picture.bg).toBe(14);
    // and a background that is chosen is the one
    expect(convertPicture(img(W, H, () => 14), { dither: 'none', fit: 'fill', format: 'bml', bg: 14 }).picture.bg).toBe(14);
  });

  it('AFLI: two colours for each raster line of a cell; the first three columns are light grey', () => {
    const r = rng(4), line = Array.from({ length: 8000 }, () => pick(r, 2)), bit = Array.from({ length: W * H }, () => r(2));
    const at = (x: number, y: number) => line[((y >> 3) * 40 + (x >> 3)) * 8 + (fliLine(y) & 7)][bit[y * W + x]];
    const res = convertPicture(img(W, H, at), { ...plain, format: 'afl' }), f = convFrames(res.picture)[0];
    expect(res.diff).toBe(0);
    expect(differ(f, Array.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W))), 24)).toBe(0);
    // (the first line's bad line comes by itself, and in time: what the screen has there, which is 0)
    expect([f[0], f[23]]).toEqual([0, 0]);
    expect(f[W]).toBe(15);
    expect(f[199 * W + 23]).toBe(15);
  });

  it('the FLI modes: the last three raster lines have the colours of the 197th, in the file too', () => {
    const r = rng(5), noise = Array.from({ length: W * H }, () => r(16)), at = (x: number, y: number) => noise[y * W + x];
    for (const format of CONV_FORMAT_LIST.filter(f => CONV_MODES[CONV_FORMATS[f].mode].bug)) {
      const p = conv(img(W, H, at), { ...plain, format });
      for (const s of [p.screens, p.screens2 ?? p.screens]) for (const k of [5, 6, 7]) expect([...s[k].subarray(960)], `${format} ${k}`).toEqual([...s[4].subarray(960)]);
      expect([...p.screens[5].subarray(920, 960)], format).not.toEqual([...p.screens[4].subarray(920, 960)]);
    }
  });

  it('a screen of one colour is that colour in every mode, with every dither', () => {
    for (const format of CONV_FORMAT_LIST) for (const dither of ['none', 'floyd', 'bayer4'] as const) for (const colour of [0, 5, 14]) {
      const res = convertPicture(img(8, 8, () => colour), { format, dither, fit: 'stretch' }), info = CONV_MODES[CONV_FORMATS[format].mode];
      expect(res.diff, `${format} ${dither} ${colour}`).toBe(0);
      for (const f of convFrames(res.picture)) for (let y = 0; y < H; y += 7) for (let x = (info.bug ? 24 : 0) + info.frames - 1; x < W; x += 3) expect(f[y * W + x], `${format} ${dither} ${colour} at ${x},${y}`).toBe(colour);
    }
  });
});

describe('convertPicture: dithers, colours and adjustments', () => {
  // (a grey that is half of white's light: a dither mixes colours as light)
  const grey = img(64, 40, () => [188, 188, 188]);
  /** the share of white among the pixels of a black and white hires picture */
  const white = (p: ConvPicture) => { const f = convFrames(p)[0]; let n = 0; for (const c of f) if (c === 1) n++; return n / f.length; };

  it('every dither mixes black and white to a grey; none takes the nearest', () => {
    for (const d of CONV_DITHERS) {
      const p = conv(grey, { format: 'art', dither: d.value, strength: 1, colors: 0b11, fit: 'stretch', metric: 'rgb' });
      if (d.value === 'none') expect([0, 1]).toContain(white(p));
      else { expect(white(p), d.value).toBeGreaterThan(0.4); expect(white(p), d.value).toBeLessThan(0.6); }
    }
    // no strength: no dither
    expect([0, 1]).toContain(white(conv(grey, { format: 'art', dither: 'floyd', strength: 0, colors: 0b11, fit: 'stretch' })));
    // the patterns of hand-drawn pictures: a checkerboard, and every other raster line
    const check = convFrames(conv(grey, { format: 'art', dither: 'checker', strength: 1, colors: 0b11, fit: 'stretch', metric: 'rgb' }))[0];
    const lines = convFrames(conv(grey, { format: 'art', dither: 'lines', strength: 1, colors: 0b11, fit: 'stretch', metric: 'rgb' }))[0];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { expect(check[y * W + x]).toBe(check[0] ^ ((x + y) & 1)); expect(lines[y * W + x]).toBe(lines[0] ^ (y & 1)); }
  });

  it('uses only the colours allowed, and the format\'s own background', () => {
    const r = rng(5), noise = img(160, 100, () => [r(256), r(256), r(256)]), greys = (1 << 0) | (1 << 1) | (1 << 11) | (1 << 12) | (1 << 15);
    for (const format of ['art', 'koala', 'bml', 'gun', 'drl'] as const) {
      const p = conv(noise, { format, colors: greys, fit: 'stretch' });
      for (const f of convFrames(p)) expect([...new Set(f)].every(c => [0, 1, 11, 12, 15].includes(c)), format).toBe(true);
    }
    // FLI Designer's and Funpaint's files keep no background: it is black, whatever is asked for
    expect(conv(noise, { format: 'fli', bg: 3 }).bg).toBe(0);
    expect(conv(noise, { format: 'fp2', bg: 3 }).bg).toBe(0);
    expect(conv(noise, { format: 'bml', bg: 3 }).bg).toBe(3);
  });

  it('a dither comes nearer a smooth picture than none, and two frames nearer than one', () => {
    const ramp = img(W, H, (x, y) => [x * 255 / 319, y * 255 / 199, 128]), greys = img(W, H, x => [x * 255 / 319, x * 255 / 319, x * 255 / 319]);
    const d = (o: Partial<ConvOptions>) => { const f = convRgba(conv(greys, o)), b = blur(f); let s = 0; for (let i = 0; i < b.length; i++) s += Math.abs(b[i] - goal[i]); return s / b.length; };
    /** the picture as an eye a little way off sees it: the mean of the light of each 8×8 block */
    const light = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4 * 255;
    const blur = (p: Rgba) => { const o: number[] = []; for (let by = 0; by < 25; by++) for (let bx = 3; bx < 40; bx++) for (let c = 0; c < 3; c++) { let s = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) s += light(p.data[((by * 8 + y) * W + bx * 8 + x) * 4 + c]); o.push(s / 64); } return o; };
    const goal = blur(convAim(greys, { format: 'fli', fit: 'stretch' }));
    const none = d({ format: 'fli', dither: 'none', fit: 'stretch' }), fs = d({ format: 'fli', dither: 'floyd', strength: 1, fit: 'stretch' });
    expect(fs).toBeLessThan(none * 0.5);
    // and the number a conversion gives for how far it is off says so too
    expect(convertPicture(ramp, { format: 'koala', dither: 'floyd', strength: 1, fit: 'stretch' }).diff).toBeLessThan(convertPicture(ramp, { format: 'koala', dither: 'none', fit: 'stretch' }).diff);
    // a quarter of white's light is a white pixel in four, not the half that the numbers of a screen's grey would give
    const dark = convFrames(conv(img(64, 40, () => [137, 137, 137]), { format: 'art', dither: 'floyd', strength: 1, colors: 0b11, fit: 'stretch' }))[0];
    expect(dark.reduce((n, c) => n + c, 0) / dark.length).toBeGreaterThan(0.2);
    expect(dark.reduce((n, c) => n + c, 0) / dark.length).toBeLessThan(0.3);
    const one = convertPicture(ramp, { format: 'fli', dither: 'none', fit: 'stretch' }).diff, two = convertPicture(ramp, { format: 'fp2', dither: 'none', fit: 'stretch', mix: 1 }).diff;
    expect(two).toBeLessThan(one * 0.9);
    // the second frame is another picture than the first
    const [a, b] = convFrames(conv(ramp, { format: 'fp2', dither: 'none', fit: 'stretch', mix: 1 }));
    expect(differ(a, b, 24)).toBeGreaterThan(5000);
  });

  it('fits the picture to the screen: all of it, cut, stretched or pixel for pixel', () => {
    const tall = img(100, 200, () => 1), lit = (o: Partial<ConvOptions>) => { const a = convAim(tall, o); let n = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] > 128) n++; return n; };
    expect(lit({ fit: 'fit' })).toBe(100 * 200);
    expect(lit({ fit: 'fill' })).toBe(W * H);
    expect(lit({ fit: 'stretch' })).toBe(W * H);
    // (a picture 160 wide or narrower: two pixels of the C64 for each)
    expect(lit({ fit: 'exact' })).toBe(200 * 200);
    // a FLI mode's picture is right of the first 24 pixels
    const a = convAim(tall, { fit: 'stretch', format: 'fli' });
    expect(a.data[23 * 4]).toBe(0);
    expect(a.data[24 * 4]).toBe(255);
    // what is transparent is black
    const clear = img(8, 8, () => 1);
    for (let i = 3; i < clear.data.length; i += 4) clear.data[i] = 0;
    expect(convAim(clear, { fit: 'stretch' }).data[0]).toBe(0);
  });

  it('adjusts the picture before it is converted', () => {
    const ramp = img(256, 1, x => [x, x, x]), mean = (o: Partial<ConvOptions>) => { const a = convAim(ramp, { fit: 'stretch', ...o }); let s = 0; for (let i = 0; i < a.data.length; i += 4) s += a.data[i]; return s / (a.data.length / 4); };
    const m = mean({});
    expect(m).toBeGreaterThan(120); expect(m).toBeLessThan(135);
    expect(mean({ brightness: 0.4 })).toBeGreaterThan(m + 20);
    expect(mean({ brightness: -0.4 })).toBeLessThan(m - 20);
    expect(mean({ gamma: 2 })).toBeGreaterThan(m + 20);
    // contrast: the dark darker and the bright brighter
    const c = convAim(ramp, { fit: 'stretch', contrast: 0.5 }), plainAim = convAim(ramp, { fit: 'stretch' });
    expect(c.data[40 * 4]).toBeLessThan(plainAim.data[40 * 4]);
    expect(c.data[280 * 4]).toBeGreaterThan(plainAim.data[280 * 4]);
    // levels: a dull picture gets its black and its white
    const dull = img(256, 1, x => [80 + x / 4, 80 + x / 4, 80 + x / 4]), l = convAim(dull, { fit: 'stretch', levels: true });
    expect(l.data[0]).toBeLessThan(10);
    expect(l.data[319 * 4]).toBeGreaterThan(245);
    // saturation: none makes it grey
    const red = convAim(img(4, 4, () => [200, 40, 40]), { fit: 'stretch', saturation: -1 });
    expect(Math.abs(red.data[0] - red.data[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(red.data[1] - red.data[2])).toBeLessThanOrEqual(1);
    // sharpening makes an edge steeper, smoothing softer
    const edge = img(W, H, x => (x < 160 ? [90, 90, 90] : [170, 170, 170]));
    expect(convAim(edge, { fit: 'stretch', sharpen: 1 }).data[160 * 4]).toBeGreaterThan(170);
    expect(convAim(edge, { fit: 'stretch', smooth: 1 }).data[160 * 4]).toBeLessThan(170);
  });

  it('compares colours in each colour space, and shows them in each palette', () => {
    const r = rng(6), noise = img(80, 50, () => [r(256), r(256), r(256)]);
    for (const metric of ['oklab', 'lab', 'yuv', 'rgb'] as const) expect(convertPicture(noise, { metric, fit: 'stretch' }).diff).toBeGreaterThan(0);
    const p = conv(img(8, 8, () => 2), { fit: 'stretch' });
    expect([...convRgba(p, 'pepto').data.subarray(0, 4)]).toEqual([...C64_RGB[2], 255]);
    expect([...convRgba(p, 'colodore').data.subarray(0, 4)]).toEqual([...CONV_PALETTES.colodore.rgb[2], 255]);
    // a picture in Colodore's colours is found with Colodore's palette
    const colodore = img(8, 8, () => CONV_PALETTES.colodore.rgb[10]);
    expect(convFrames(conv(colodore, { fit: 'stretch', palette: 'colodore', dither: 'none' }))[0][0]).toBe(10);
  });
});

describe('convFile: the picture as a file of each format', () => {
  const r = rng(7), noise = img(160, 100, () => [r(256), r(256), r(256)]);
  const made = (format: ConvFormat) => { const p = conv(noise, { format, fit: 'stretch', bg: 5 }); return { p, f: convFile(p, format) }; };
  /** what a viewer shows of a file, read as RECOIL reads it: the bitmap, the screens, colour RAM and the background at
   *  their places in the file */
  const view = (f: Uint8Array, wide: boolean, bitmap: number, screen: number, eight: boolean, color: number, bg: (y: number) => number, shift = 0) => {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = x - shift;
      if (sx < 0) { out[y * W + x] = bg(y); continue; }
      const cell = (y >> 3) * 40 + (sx >> 3), byte = f[bitmap + cell * 8 + (y & 7)], scr = f[screen + (eight ? (y & 7) << 10 : 0) + cell];
      if (wide) { const v = (byte >> (~sx & 6)) & 3; out[y * W + x] = v === 0 ? bg(y) : v === 1 ? scr >> 4 : v === 2 ? scr & 15 : f[color + cell] & 15; }
      else out[y * W + x] = (byte >> (~sx & 7)) & 1 ? scr >> 4 : scr & 15;
    }
    return out;
  };

  it('has each format\'s length and load address', () => {
    for (const format of CONV_FORMAT_LIST) {
      const { f } = made(format), info = CONV_FORMATS[format];
      expect(f.length, format).toBe(info.size);
      expect(f[0] | (f[1] << 8), format).toBe(info.load);
    }
    expect(() => convFile(made('koala').p, 'fli')).toThrow(/FLI/);
    expect(convFormatsOf('ifli')).toEqual(['gun', 'fp2']);
    expect(convFileName('holiday.photo.png', 'gun')).toBe('holiday.photo.gun');
    expect(convFileName('noext', 'koala')).toBe('noext.kla');
  });

  it('Koala Painter, Advanced Art Studio, Art Studio and Doodle! read back as the picture', () => {
    for (const format of ['koala', 'ocp', 'art', 'doodle'] as const) {
      const { p, f } = made(format), back = readPicture(format, f);
      if ('problem' in back) throw new Error(back.problem);
      expect(back.bitmap).toEqual(p.bitmap);
      expect(back.screen).toEqual(p.screens[0]);
      if (back.mc) { expect(back.color).toEqual(p.color); expect(back.bg).toBe(5); }
    }
  });

  it('FLI Designer: colour RAM, eight screens and the bitmap from $3c00', () => {
    const p = conv(noise, { format: 'fli', fit: 'stretch' }), f = convFile(p, 'fli');
    expect(differ(view(f, true, 0x2402, 0x402, true, 2, () => 0), convFrames(p)[0], 24)).toBe(0);
  });

  it('FLI Graph 2.2: a background for each raster line, then as FLI Designer, from $3b00', () => {
    const { p, f } = made('bml');
    expect([...f.subarray(2, 2 + 200)].every(v => v === 5)).toBe(true);
    expect(differ(view(f, true, 0x2502, 0x502, true, 0x102, y => f[2 + y]), convFrames(p)[0], 24)).toBe(0);
  });

  it('AFLI-editor: eight screens and the bitmap from $4000', () => {
    const { p, f } = made('afl');
    expect(differ(view(f, false, 0x2002, 2, true, 0, () => 0), convFrames(p)[0], 24)).toBe(0);
  });

  it('Gunpaint: two frames, colour RAM between them, its name and a background for each raster line', () => {
    const { p, f } = made('gun'), bg = (y: number) => f[y < 177 ? 0x3f51 + y : y < 197 ? 0x47ea - 177 + y : 0x47fd];
    expect(String.fromCharCode(...f.subarray(0x3ea, 0x3fa))).toBe('GUNPAINT (JZ)   ');
    for (let y = 0; y < 200; y++) expect(bg(y)).toBe(5);
    const [a, b] = convFrames(p);
    expect(differ(view(f, true, 0x2002, 2, true, 0x4002, bg), a, 24)).toBe(0);
    expect(differ(view(f, true, 0x6402, 0x4402, true, 0x4002, bg, 1), b, 25)).toBe(0);
    // (the name lies in the 24 bytes a screen does not use, the backgrounds after a bitmap's 8000 and a screen's 1000)
    expect(p.screens.every(s => s.length === 1000) && p.bitmap.length === 8000).toBe(true);
  });

  it('Funpaint 2: its name, not packed, two frames and colour RAM from $3ff0', () => {
    const p = conv(noise, { format: 'fp2', fit: 'stretch' }), f = convFile(p, 'fp2'), [a, b] = convFrames(p);
    expect(String.fromCharCode(...f.subarray(2, 16))).toBe('FUNPAINT (MT) ');
    expect(f[16]).toBe(0);
    expect(differ(view(f, true, 0x2012, 0x12, true, 0x4012, () => 0), a, 24)).toBe(0);
    expect(differ(view(f, true, 0x63fa, 0x43fa, true, 0x4012, () => 0, 1), b, 25)).toBe(0);
  });

  it('Drazlace: colour RAM, one screen, two bitmaps, the background and the second frame\'s shift from $5800', () => {
    const { p, f } = made('drl'), [a, b] = convFrames(p);
    expect(f[0x2742]).toBe(5);
    expect(f[0x2744]).toBe(1);
    expect(differ(view(f, true, 0x802, 0x402, false, 2, () => 5), a)).toBe(0);
    expect(differ(view(f, true, 0x2802, 0x402, false, 2, () => 5, 1), b)).toBe(0);
  });
});

describe('decodePicture: pictures a browser does not read', () => {
  const rgb = (p: Rgba, x: number, y: number) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];
  const ok = (r: ReturnType<typeof decodePicture>): Rgba => { if (!r || 'problem' in r) throw new Error(r ? r.problem : 'not a picture'); return r; };
  const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
  const be = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * (bytes - 1 - i))) & 255);

  it('knows a picture by its name', () => {
    for (const n of ['a.png', 'B.JPG', 'c.jpeg', 'd.gif', 'e.bmp', 'f.webp', 'g.tga', 'h.pcx', 'i.iff', 'j.lbm', 'k.ppm', 'l.tif', 'm.TIFF', 'n.avif']) expect(isPcPicture(n), n).toBe(true);
    for (const n of ['a.prg', 'b.kla', 'c.d64', 'png', 'd.txt']) expect(isPcPicture(n), n).toBe(false);
    expect(decodePicture(text('not a picture at all'), 'x.png')).toBeNull();
  });

  it('TIFF: not packed and LZW, as Windows writes them', () => {
    const want = (x: number, y: number) => (x < 20 && y < 10 ? [200, 30, 30] : [(x * 37 + y * 11) & 255, ((x * 5) ^ (y * 9)) & 255, (x * y) & 255]);
    for (const name of ['pattern-none.tif', 'pattern-lzw.tif']) {
      const p = ok(decodePicture(new Uint8Array(readFileSync(join(__dirname, '..', '..', '..', 'fixtures', 'pictures', name))), name));
      expect([p.width, p.height]).toEqual([40, 30]);
      for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) expect(rgb(p, x, y), `${name} ${x},${y}`).toEqual(want(x, y));
    }
    const jpeg = Uint8Array.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 4, 0, 0, 1, 3, 0, 1, 0, 0, 0, 4, 0, 0, 0, 1, 1, 3, 0, 1, 0, 0, 0, 4, 0, 0, 0, 3, 1, 3, 0, 1, 0, 0, 0, 7, 0, 0, 0, 17, 1, 4, 0, 1, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0]);
    expect(decodePicture(jpeg, 'x.tif')).toEqual({ problem: expect.stringMatching(/JPEG inside a TIFF/) });
  });

  it('Targa: true colour from the bottom up, run lengths, a colour map', () => {
    // 2 × 2, 24 bits, not packed, bottom row first: blue, green / red, white
    const plainTga = Uint8Array.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 24, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
    const p = ok(decodePicture(plainTga, 'a.tga'));
    expect([rgb(p, 0, 0), rgb(p, 1, 0), rgb(p, 0, 1), rgb(p, 1, 1)]).toEqual([[255, 0, 0], [255, 255, 255], [0, 0, 255], [0, 255, 0]]);
    // 4 × 1, 32 bits, packed, top row first: three of one colour, then one
    const rle = Uint8Array.from([0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 1, 0, 32, 0x28, 0x82, 10, 20, 30, 255, 0x00, 1, 2, 3, 255]);
    const q = ok(decodePicture(rle, 'b.tga'));
    expect([rgb(q, 0, 0), rgb(q, 2, 0), rgb(q, 3, 0)]).toEqual([[30, 20, 10], [30, 20, 10], [3, 2, 1]]);
    // 2 × 1, a map of two colours of 24 bits
    const mapped = Uint8Array.from([0, 1, 1, 0, 0, 2, 0, 24, 0, 0, 0, 0, 2, 0, 1, 0, 8, 0x20, 1, 2, 3, 4, 5, 6, 1, 0]);
    const m = ok(decodePicture(mapped, 'c.tga'));
    expect([rgb(m, 0, 0), rgb(m, 1, 0)]).toEqual([[6, 5, 4], [3, 2, 1]]);
    expect(decodePicture(Uint8Array.from([0, 0, 2]), 'd.tga')).toEqual({ problem: expect.stringMatching(/too short/) });
  });

  it('PCX: 256 colours with run lengths and the palette at the end', () => {
    const head = new Uint8Array(128);
    head.set([10, 5, 1, 8, 0, 0, 0, 0, 3, 0, 1, 0]); head[65] = 1; head[66] = 4;
    const pal = new Uint8Array(769);
    pal[0] = 12; pal.set([10, 20, 30], 1 + 3); pal.set([200, 100, 50], 1 + 2 * 3); pal.set([1, 2, 3], 1 + 0xc5 * 3);
    // row 0: four of colour 1; row 1: 2, 2, then colour $c5 (as a run of one, since it reads as a count)
    const p = ok(decodePicture(Uint8Array.from([...head, 0xc4, 1, 0xc2, 2, 0xc1, 0xc5, 0, ...pal]), 'a.pcx'));
    expect([p.width, p.height]).toEqual([4, 2]);
    expect([rgb(p, 0, 0), rgb(p, 3, 0), rgb(p, 1, 1), rgb(p, 2, 1), rgb(p, 3, 1)]).toEqual([[10, 20, 30], [10, 20, 30], [200, 100, 50], [1, 2, 3], [0, 0, 0]]);
  });

  it('IFF: an ILBM of two planes packed with ByteRun1, and extra colours held and modified', () => {
    const chunk = (id: string, d: number[]) => [...text(id), ...be(d.length, 4), ...d, ...(d.length & 1 ? [0] : [])];
    const form = (kind: string, chunks: number[][]) => { const body = [...text(kind), ...chunks.flat()]; return Uint8Array.from([...text('FORM'), ...be(body.length, 4), ...body]); };
    const bmhd = (w: number, h: number, planes: number, comp: number) => chunk('BMHD', [...be(w, 2), ...be(h, 2), 0, 0, 0, 0, planes, 0, comp, 0, 0, 0, 1, 1, ...be(w, 2), ...be(h, 2)]);
    const cmap = chunk('CMAP', [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    // 16 × 2: row 0 is colours 0,1,2,3 four pixels each; row 1 all colour 3. Plane 0 then plane 1, two bytes a row
    const body = chunk('BODY', [1, 0x0f, 0x0f, 1, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff]);
    const p = ok(decodePicture(form('ILBM', [bmhd(16, 2, 2, 1), cmap, body]), 'a.iff'));
    expect([rgb(p, 0, 0), rgb(p, 4, 0), rgb(p, 8, 0), rgb(p, 12, 0), rgb(p, 5, 1)]).toEqual([[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 255]]);
    // HAM6, 16 × 1, not packed: colour 1 (red), then blue set to $f (magenta), then green set to $8
    const px = [1, 0x1f, 0x38, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], planes = Array.from({ length: 6 }, (_, pl) => { let v = 0; for (let x = 0; x < 16; x++) v |= ((px[x] >> pl) & 1) << (15 - x); return be(v, 2); }).flat();
    const h = ok(decodePicture(form('ILBM', [bmhd(16, 1, 6, 0), cmap, chunk('CAMG', be(0x800, 4)), chunk('BODY', planes)]), 'b.ham'));
    expect([rgb(h, 0, 0), rgb(h, 1, 0), rgb(h, 2, 0), rgb(h, 3, 0)]).toEqual([[255, 0, 0], [255, 0, 255], [255, 136, 255], [0, 0, 0]]);
    expect(decodePicture(form('8SVX', []), 'c.iff')).toEqual({ problem: expect.stringMatching(/not a picture/) });
  });

  it('portable maps: text and bytes, colours, greys and bits', () => {
    const p3 = ok(decodePicture(text('P3\n# a comment\n2 1\n15\n15 0 0  0 15 15\n'), 'a.ppm'));
    expect([rgb(p3, 0, 0), rgb(p3, 1, 0)]).toEqual([[255, 0, 0], [0, 255, 255]]);
    const p6 = ok(decodePicture(Uint8Array.from([...text('P6 2 1 255\n'), 1, 2, 3, 4, 5, 6]), 'b.ppm'));
    expect([rgb(p6, 0, 0), rgb(p6, 1, 0)]).toEqual([[1, 2, 3], [4, 5, 6]]);
    const p5 = ok(decodePicture(Uint8Array.from([...text('P5\n3 1\n255\n'), 0, 128, 255]), 'c.pgm'));
    expect([rgb(p5, 0, 0), rgb(p5, 1, 0), rgb(p5, 2, 0)]).toEqual([[0, 0, 0], [128, 128, 128], [255, 255, 255]]);
    const p4 = ok(decodePicture(Uint8Array.from([...text('P4\n9 2\n'), 0x80, 0x80, 0x00, 0x00]), 'd.pbm'));
    expect([rgb(p4, 0, 0), rgb(p4, 1, 0), rgb(p4, 8, 0), rgb(p4, 0, 1)]).toEqual([[0, 0, 0], [255, 255, 255], [0, 0, 0], [255, 255, 255]]);
    const p1 = ok(decodePicture(text('P1\n3 1\n101\n'), 'e.pbm'));
    expect([rgb(p1, 0, 0), rgb(p1, 1, 0), rgb(p1, 2, 0)]).toEqual([[0, 0, 0], [255, 255, 255], [0, 0, 0]]);
    expect(decodePicture(text('P6 2 2 255\n12'), 'f.ppm')).toEqual({ problem: expect.stringMatching(/ends before/) });
  });
});
