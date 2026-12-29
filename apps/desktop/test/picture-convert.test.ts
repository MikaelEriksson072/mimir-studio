/* Convert picture (spec 13.5w), the window's side of it: the part of a picture marked with the mouse, the keys and as
 * numbers (lib/picarea.ts); the settings as they are kept, also those from before sprites and characters were there, and
 * the conversion they ask for (lib/picconv.ts); what is made, the files it is written as and what the library is given
 * (lib/convmade.ts). */
import { describe, expect, test } from 'vitest';
import { BORDERED, borderPixels, borderPlace, borderZones, CONV_DEFAULTS, CONV_FORMATS, matRgba, matSize, readGfxPic, readLibraryFile, SPRITE_DEFAULTS, type BorderMove, type ConvArea, type Rgba } from '@mimir/core';
import { libraryItems, make, madeDiff, madeFiles, madeText } from '../src/lib/convmade';
import { convLayout, drawnArea, GRIPS, movedArea, partOf, pulledArea, shapedArea, shownScale, SOURCE_WIDE, typedIn, zoomStep } from '../src/lib/picarea';
import { BORDER_OUTS, borderOpts, bordersMissed, borderSetOf, CONV_PREFS, convLines, endsShort, hasBorder, convPrefsOf, fitShown, fitsOf, jobOf, liesFree, madeName, madeNames, madeShape, madeSize, movedTo, openOf, outOf, overJobOf, overPlace, overStep, shapeOfJob, zonesOfJob, type BorderSet, type ConvPrefs } from '../src/lib/picconv';

const IMG = { width: 640, height: 400 }, SCREEN = 1.6;
const inPicture = (a: ConvArea, img = IMG) => a.x >= 0 && a.y >= 0 && a.w >= 1 && a.h >= 1 && a.x + a.w <= img.width && a.y + a.h <= img.height && [a.x, a.y, a.w, a.h].every(Number.isInteger);
/** the same numbers every time */
const dice = (seed: number) => () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x80000000; };

describe('the part of a picture marked', () => {
  test('drawn: every pixel touched, whichever way it is drawn, and none outside the picture', () => {
    expect(drawnArea({ x: 10.2, y: 20.7 }, { x: 30.1, y: 40.9 }, IMG, null)).toEqual({ x: 10, y: 20, w: 21, h: 21 });
    expect(drawnArea({ x: 30.1, y: 40.9 }, { x: 10.2, y: 20.7 }, IMG, null)).toEqual({ x: 10, y: 20, w: 21, h: 21 });
    expect(drawnArea({ x: -50, y: -50 }, { x: 900, y: 900 }, IMG, null)).toEqual({ x: 0, y: 0, w: 640, h: 400 });
    expect(drawnArea({ x: 700, y: 20 }, { x: 700, y: 20 }, IMG, null)).toBeNull();
  });
  test('drawn with a shape kept: from where it was begun, to the side it is drawn to, as large as asked for or as there is room for', () => {
    expect(drawnArea({ x: 100, y: 100 }, { x: 260, y: 110 }, IMG, SCREEN)).toEqual({ x: 100, y: 100, w: 160, h: 100 });
    // (the pointer lower than wide: the height decides)
    expect(drawnArea({ x: 100, y: 100 }, { x: 110, y: 200 }, IMG, SCREEN)).toEqual({ x: 100, y: 100, w: 160, h: 100 });
    expect(drawnArea({ x: 300, y: 300 }, { x: 140, y: 290 }, IMG, SCREEN)).toEqual({ x: 140, y: 200, w: 160, h: 100 });
    // (the pixel the pointer is on is in it, as without a shape)
    expect(drawnArea({ x: 80.5, y: 40.5 }, { x: 159.5, y: 50.5 }, IMG, SCREEN)).toEqual({ x: 80, y: 40, w: 80, h: 50 });
    // (no further than the picture's edge, its shape kept)
    const a = drawnArea({ x: 600, y: 100 }, { x: 900, y: 390 }, IMG, SCREEN)!;
    expect(a).toEqual({ x: 600, y: 100, w: 40, h: 25 });
  });
  test('moved, as far as the picture goes', () => {
    const a = { x: 100, y: 100, w: 50, h: 40 };
    expect(movedArea(a, 5.4, -3.6, IMG)).toEqual({ x: 105, y: 96, w: 50, h: 40 });
    expect(movedArea(a, 5000, -5000, IMG)).toEqual({ x: 590, y: 0, w: 50, h: 40 });
  });
  test('pulled at its corners and edges: the others stay', () => {
    const a = { x: 100, y: 100, w: 160, h: 100 };
    expect(pulledArea(a, 'se', { x: 300, y: 250 }, IMG, null)).toEqual({ x: 100, y: 100, w: 200, h: 150 });
    expect(pulledArea(a, 'nw', { x: 120, y: 90 }, IMG, null)).toEqual({ x: 120, y: 90, w: 140, h: 110 });
    expect(pulledArea(a, 'e', { x: 300, y: 5 }, IMG, null)).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    // (past the other side: a pixel is left)
    expect(pulledArea(a, 'w', { x: 900, y: 5 }, IMG, null)).toEqual({ x: 259, y: 100, w: 1, h: 100 });
    // with a shape: the corner across stays, or the middle of the edge across
    expect(pulledArea(a, 'nw', { x: 20, y: 90 }, IMG, SCREEN)).toEqual({ x: 20, y: 50, w: 240, h: 150 });
    expect(pulledArea(a, 'e', { x: 180, y: 0 }, IMG, SCREEN)).toEqual({ x: 100, y: 125, w: 80, h: 50 });
    expect(pulledArea(a, 's', { x: 0, y: 300 }, IMG, SCREEN)).toEqual({ x: 20, y: 100, w: 320, h: 200 });
  });
  test('typed: the corner moves it, smaller where the picture ends; the width and the height change its size from the corner on', () => {
    const a = { x: 100, y: 100, w: 50, h: 40 };
    expect(typedIn(a, 'x', 620, IMG, null)).toEqual({ x: 620, y: 100, w: 20, h: 40 });
    expect(typedIn(a, 'y', 9999, IMG, null)).toEqual({ x: 100, y: 399, w: 50, h: 1 });
    // (from all of the picture, a number at a time in the order they are in)
    const typed = (['x', 'y', 'w', 'h'] as const).reduce((m, k, i) => typedIn(m, k, [70, 40, 48, 42][i], IMG, null), { x: 0, y: 0, w: 640, h: 400 });
    expect(typed).toEqual({ x: 70, y: 40, w: 48, h: 42 });
    expect(typedIn({ x: 0, y: 0, w: 640, h: 400 }, 'x', 320, IMG, SCREEN)).toEqual({ x: 320, y: 0, w: 320, h: 200 });
    expect(typedIn(a, 'y', 7, IMG, null)).toEqual({ x: 100, y: 7, w: 50, h: 40 });
    expect(typedIn(a, 'w', 9999, IMG, null)).toEqual({ x: 100, y: 100, w: 540, h: 40 });
    expect(typedIn(a, 'h', 0, IMG, null)).toEqual({ x: 100, y: 100, w: 50, h: 1 });
    expect(typedIn(a, 'w', 320, IMG, SCREEN)).toEqual({ x: 100, y: 100, w: 320, h: 200 });
    expect(typedIn(a, 'h', 100, IMG, SCREEN)).toEqual({ x: 100, y: 100, w: 160, h: 100 });
    // (all of the picture is no mark)
    expect(partOf({ x: 0, y: 0, w: 640, h: 400 }, IMG)).toBeNull();
    expect(partOf(a, IMG)).toBe(a);
  });
  test('given a shape: about as many pixels about the same middle, and left alone when it has it already', () => {
    const a = { x: 100, y: 100, w: 160, h: 100 };
    expect(shapedArea(a, IMG, SCREEN)).toBe(a);
    const sq = shapedArea(a, IMG, 1);
    expect(sq.w).toBe(sq.h);
    expect(sq.w * sq.h).toBeGreaterThan(15000);
    expect([sq.x + sq.w / 2, sq.y + sq.h / 2]).toEqual([180, 150].map(v => expect.closeTo(v, 0)));
    // (a second time it is the same: nothing goes round and round)
    expect(shapedArea(sq, IMG, 1)).toBe(sq);
  });
  test('whatever is done with it, it is whole pixels inside the picture, with the shape as near as whole pixels come', () => {
    const r = dice(7);
    for (let k = 0; k < 4000; k++) {
      const img = { width: 1 + Math.floor(r() * 900), height: 1 + Math.floor(r() * 700) }, shape = r() < 0.5 ? null : 0.1 + r() * 8, pt = () => ({ x: (r() * 1.4 - 0.2) * img.width, y: (r() * 1.4 - 0.2) * img.height });
      const a = drawnArea(pt(), pt(), img, shape);
      if (!a) continue;
      const list = [a, movedArea(a, r() * 200 - 100, r() * 200 - 100, img), pulledArea(a, GRIPS[Math.floor(r() * 8)], pt(), img, shape), typedIn(a, (['x', 'y', 'w', 'h'] as const)[k & 3], Math.floor(r() * 900), img, shape)];
      if (shape != null) list.push(shapedArea(a, img, shape));
      for (const [i, b] of list.entries()) {
        expect(inPicture(b, img), `${k}: ${i} of ${JSON.stringify({ img, shape, a, b })}`).toBe(true);
        // (one that is a pixel wide or high cannot have every shape)
        if (shape != null && b.w > 1 && b.h > 1) expect(Math.abs(b.w - b.h * shape), `${k}: ${i} of ${JSON.stringify({ img, shape, a, b })}`).toBeLessThanOrEqual((1 + shape) / 2 + 0.01);
      }
      if (shape != null) { const s = shapedArea(a, img, shape); expect(shapedArea(s, img, shape), 'settled').toEqual(s); }
    }
  });
});

describe('how large the pictures are shown', () => {
  test('every pixel a whole number of the screen\'s; one too large for its box is made smaller, or not', () => {
    expect(shownScale({ width: 320, height: 200 }, { width: 700, height: 700 }, 1)).toBe(2);
    expect(shownScale({ width: 320, height: 200 }, { width: 700, height: 700 }, 1.25)).toBeCloseTo(1.6);
    expect(shownScale({ width: 640, height: 400 }, { width: 320, height: 320 }, 1)).toBeCloseTo(0.5);
    expect(shownScale({ width: 640, height: 400 }, { width: 320, height: 320 }, 1, 64, true)).toBe(1);
    expect(shownScale({ width: 24, height: 21 }, { width: 900, height: 900 }, 1, 12, true)).toBe(12);
  });
  test('larger and smaller a step at a time, and never smaller than all of it seen', () => {
    expect(zoomStep(0.5, 1, 0.5, 1, IMG)).toBeCloseTo(2 / 3);
    expect(zoomStep(2, 1, 0.5, 1, IMG)).toBe(3);
    expect(zoomStep(1, -1, 0.5, 1, IMG)).toBeCloseTo(2 / 3);
    expect(zoomStep(2 / 3, -1, 0.5, 1, IMG)).toBeNull();
    expect(zoomStep(0.5, -1, 0.5, 1, IMG)).toBeNull();
    // (a large picture's side stays inside what a browser draws)
    let z: number | null = 0.1;
    for (let k = 0; k < 40; k++) z = zoomStep(z!, 1, 0.1, 1, { width: 4096, height: 4096 });
    expect(z! * 4096).toBeLessThanOrEqual(30000);
  });
  test('the window: beside each other with room for it, under each other without; where the picture is drawn in does not go by the number of sprites', () => {
    const l = convLayout({ width: 996, height: 700 }, false, { width: 320, height: 200 }, 0, 1);
    expect(l.beside).toBe(true);
    expect(l.scale).toBe(2);
    expect(996 - l.right).toBeGreaterThanOrEqual(SOURCE_WIDE);
    expect(convLayout({ width: 560, height: 700 }, false, { width: 320, height: 200 }, 0, 1).beside).toBe(false);
    const at = [[24, 21], [192, 189], [96, 63], [336, 210]].map(([width, height]) => convLayout({ width: 996, height: 700 }, true, { width, height }, 0, 1).right);
    expect(new Set(at).size).toBe(1);
    expect(convLayout({ width: 996, height: 700 }, true, { width: 192, height: 189 }, 3, 1).scale).toBe(3);
  });
});

describe('the settings', () => {
  test('nothing kept: a picture, as it was before there was anything else; sprites and characters follow the part', () => {
    const p = convPrefsOf(null);
    expect(p.kind).toBe('picture');
    const job = jobOf(p, IMG, null, null);
    expect(job).toEqual({ kind: 'picture', opts: { ...CONV_DEFAULTS } });
    expect([p.sprites.follow, p.chars.follow, p.sprites.fit, p.chars.fit]).toEqual([true, true, 'within', 'within']);
    expect(p).toEqual(convPrefsOf(JSON.parse(JSON.stringify(p))));
  });
  test('those kept by an earlier version are the picture\'s', () => {
    const p = convPrefsOf({ opts: { format: 'gun', fit: 'fill', dither: 'atkinson', strength: 0.5, contrast: 0.3, metric: 'lab', palette: 'colodore', bg: 6, colors: 0x00ff, mix: 0.4 }, where: 'other', zoom: 3, flicker: true });
    expect(jobOf(p, IMG, null, null).opts).toEqual({ ...CONV_DEFAULTS, format: 'gun', fit: 'fill', dither: 'atkinson', strength: 0.5, contrast: 0.3, metric: 'lab', palette: 'colodore', bg: 6, colors: 0x00ff, mix: 0.4 });
    // (how large it is shown is as there is room now)
    expect([p.where, p.zoom, p.flicker]).toEqual(['other', 0, true]);
  });
  test('what is no setting is the default\'s', () => {
    const bad = convPrefsOf({ kind: 'films', tone: { gamma: 99, metric: 7, contrast: 'x' }, picture: { format: 'png', colors: 1, bg: 16, fit: 'within' }, sprites: { cols: 99, rows: -3, hires: 7, multi: 7, near: 5, fit: 'nope', bg: 2.5 }, chars: { mode: 'x', bgs: [1, 99, null, 'a'], max: 1000 }, out: { sprites: 'exe' }, grid: 4, zoom: 9, closed: [1, 'Dither'] });
    expect(bad.kind).toBe('picture');
    expect(bad.tone.gamma).toBe(2.5);
    expect([bad.tone.metric, bad.tone.contrast]).toEqual([CONV_DEFAULTS.metric, 0]);
    expect([bad.picture.format, bad.picture.colors, bad.picture.bg, bad.picture.fit]).toEqual([CONV_DEFAULTS.format, 0xffff, null, 'fit']);
    expect([bad.sprites.cols, bad.sprites.rows, bad.sprites.near, bad.sprites.fit, bad.sprites.bg]).toEqual([8, 1, 1, 'within', null]);
    // (eight layers at most)
    expect(bad.sprites.hires + bad.sprites.multi).toBe(8);
    expect([bad.chars.mode, bad.chars.max, bad.chars.bgs]).toEqual(['multi', 256, [1, null, null, null]]);
    expect([bad.out.sprites, bad.grid, bad.zoom, bad.closed]).toEqual(['prg', { sprites: true, chars: false, picture: false }, 0, ['Dither']]);
  });
  test('the settings each kind has are its own; how the picture is adjusted is the same for all of them', () => {
    const p: ConvPrefs = { ...CONV_PREFS, tone: { ...CONV_PREFS.tone, contrast: 0.25 }, picture: { ...CONV_PREFS.picture, dither: 'none' }, sprites: { ...CONV_PREFS.sprites, dither: 'bayer2' } };
    const of = (kind: ConvPrefs['kind']) => jobOf({ ...p, kind }, IMG, null, [1, 2, 3]).opts;
    expect([of('picture'), of('sprites'), of('chars')].map(o => o.contrast)).toEqual([0.25, 0.25, 0.25]);
    expect([of('picture'), of('sprites'), of('chars')].map(o => o.dither)).toEqual(['none', 'bayer2', 'bayer4']);
    expect(of('sprites')).toMatchObject({ clear: [1, 2, 3] });
    expect(of('sprites')).not.toHaveProperty('follow');
  });
  test('a fit is said by every kind, and each has the ones it takes', () => {
    expect(fitsOf('picture').map(f => f.value)).toEqual(['fit', 'fill', 'stretch', 'exact']);
    expect(fitsOf('sprites').map(f => f.value)).toEqual(['within', 'fit', 'fill', 'stretch', 'exact', 'double']);
    expect(fitsOf('chars').every(f => !f.what.includes('sprites'))).toBe(true);
  });
});

describe('how many sprites and characters a part needs', () => {
  const p = CONV_PREFS, spr = (o: Partial<ConvPrefs['sprites']>): ConvPrefs => ({ ...p, sprites: { ...p.sprites, ...o } }), chr = (o: Partial<ConvPrefs['chars']>): ConvPrefs => ({ ...p, chars: { ...p.chars, ...o } });
  test('a small part: a pixel of it a pixel of theirs, and no more of them than it takes', () => {
    expect(madeShape('sprites', p, { w: 48, h: 42 })).toEqual({ cols: 2, rows: 2, fit: 'exact' });
    expect(madeShape('sprites', p, { w: 49, h: 43 })).toEqual({ cols: 3, rows: 3, fit: 'exact' });
    expect(madeShape('sprites', p, { w: 192, h: 210 })).toEqual({ cols: 8, rows: 10, fit: 'exact' });
    expect(madeShape('chars', p, { w: 9, h: 8 })).toEqual({ cols: 2, rows: 1, fit: 'exact' });
    expect(madeShape('chars', p, { w: 320, h: 200 })).toEqual({ cols: 40, rows: 25, fit: 'exact' });
  });
  test('a larger one is made smaller, its shape kept: as many of them as there can be', () => {
    expect(madeShape('sprites', p, { w: 509, h: 318 })).toEqual({ cols: 8, rows: 6, fit: 'fit' });
    expect(madeShape('sprites', spr({ hires: 1 }), { w: 509, h: 318 })).toEqual({ cols: 4, rows: 3, fit: 'fit' });
    expect(madeShape('sprites', spr({ hires: 2, multi: 2 }), { w: 509, h: 318 })).toEqual({ cols: 2, rows: 2, fit: 'fit' });
    // (a high one: its rows are all of them)
    expect(madeShape('sprites', p, { w: 300, h: 900 })).toEqual({ cols: 3, rows: 10, fit: 'fit' });
    expect(madeShape('chars', p, { w: 640, h: 400 })).toEqual({ cols: 40, rows: 25, fit: 'fit' });
    expect(madeShape('chars', p, { w: 727, h: 727 })).toEqual({ cols: 25, rows: 25, fit: 'fit' });
  });
  test('expanded: twice as large on the screen, five rows and seven columns at most; expanded one way it keeps its shape', () => {
    expect(madeShape('sprites', spr({ wide: true, tall: true }), { w: 640, h: 400 })).toEqual({ cols: 7, rows: 5, fit: 'fit' });
    expect(madeShape('sprites', spr({ wide: true, tall: true }), { w: 48, h: 42 })).toEqual({ cols: 2, rows: 2, fit: 'exact' });
    const s = madeShape('sprites', spr({ wide: true }), { w: 48, h: 42 });
    expect(s.fit).toBe('fit');
    expect(s.cols * 48 / (s.rows * 21)).toBeCloseTo(48 / 42, 0);
  });
  test('the other fits, and a number set by hand', () => {
    expect(madeShape('sprites', spr({ fit: 'double' }), { w: 24, h: 42 })).toEqual({ cols: 2, rows: 2, fit: 'double' });
    expect(madeShape('sprites', spr({ fit: 'exact' }), { w: 5000, h: 5000 })).toEqual({ cols: 8, rows: 10, fit: 'exact' });
    expect(madeShape('sprites', spr({ fit: 'fit' }), { w: 48, h: 42 })).toEqual({ cols: 8, rows: 8, fit: 'fit' });
    expect(madeShape('sprites', spr({ follow: false, cols: 3, rows: 4 }), { w: 48, h: 42 })).toEqual({ cols: 3, rows: 4, fit: 'exact' });
    expect(madeShape('sprites', spr({ follow: false, cols: 3, rows: 4 }), { w: 480, h: 42 })).toEqual({ cols: 3, rows: 4, fit: 'fit' });
    // (columns asked for that there is no room for: they are back with fewer layers)
    expect(madeShape('sprites', spr({ follow: false, cols: 8, rows: 4, hires: 1 }), { w: 480, h: 42 }).cols).toBe(4);
    expect(madeShape('chars', chr({ follow: false, cols: 12, rows: 9, fit: 'stretch' }), { w: 480, h: 42 })).toEqual({ cols: 12, rows: 9, fit: 'stretch' });
  });
  test('whatever part and layers there are, the conversion takes the shape as it is given', () => {
    const r = dice(3);
    for (let k = 0; k < 2000; k++) {
      const hires = Math.floor(r() * 4), multi = Math.floor(r() * 5), q = convPrefsOf({ sprites: { hires, multi, wide: r() < 0.3, tall: r() < 0.3, follow: r() < 0.7, cols: 1 + Math.floor(r() * 8), rows: 1 + Math.floor(r() * 10), fit: fitsOf('sprites')[Math.floor(r() * 6)].value } });
      const img = { width: 1 + Math.floor(r() * 2000), height: 1 + Math.floor(r() * 2000) }, shape = madeShape('sprites', q, { w: img.width, h: img.height }), j = jobOf({ ...q, kind: 'sprites' }, img, null, null);
      expect(j.kind === 'sprites' && [j.opts.cols, j.opts.rows, j.opts.fit]).toEqual([shape.cols, shape.rows, shape.fit]);
      const size = madeSize(j);
      expect(size.width).toBeLessThanOrEqual(336);
      expect(size.height).toBeLessThanOrEqual(210);
      expect((j.kind === 'sprites' ? j.opts.hires + j.opts.multi : 0) * shape.cols).toBeLessThanOrEqual(8);
    }
  });
});

describe('the lines over the part marked', () => {
  test('where the sprites meet, in the picture\'s pixels', () => {
    const area = { x: 100, y: 50, w: 96, h: 63 }, j = jobOf({ ...CONV_PREFS, kind: 'sprites' }, IMG, area, null);
    expect(convLines(j, IMG)).toEqual({ x: [124, 148, 172], y: [71, 92], used: area });
    // (twice as large: every other pixel)
    const twice = { x: 100, y: 50, w: 384, h: 252 }, k = jobOf({ ...CONV_PREFS, kind: 'sprites' }, IMG, twice, null), l = convLines(k, IMG);
    expect(l.x).toEqual([1, 2, 3, 4, 5, 6, 7].map(i => 100 + i * 48));
    expect(l.y).toEqual([1, 2, 3, 4, 5].map(i => 50 + i * 42));
  });
  test('a C64 picture has none; what is cut off is outside what is used', () => {
    const j = jobOf(CONV_PREFS, IMG, null, null);
    expect(convLines(j, IMG)).toEqual({ x: [], y: [], used: { x: 0, y: 0, w: 640, h: 400 } });
    const fill = jobOf({ ...CONV_PREFS, picture: { ...CONV_PREFS.picture, fit: 'fill' } }, { width: 400, height: 400 }, null, null);
    expect(convLines(fill, { width: 400, height: 400 }).used).toEqual({ x: 0, y: 75, w: 400, h: 250 });
  });
});

describe('a picture with sprites in its borders', () => {
  const over = (border: Partial<BorderSet>, o: Partial<ConvPrefs['picture']> = {}): ConvPrefs => ({ ...CONV_PREFS, picture: { ...CONV_PREFS.picture, ...o, border: { ...CONV_PREFS.picture.border, ...border } } });
  const img = { width: 96, height: 68 }, pic: Rgba = { ...img, data: Uint8ClampedArray.from({ length: 96 * 68 * 4 }, (_, i) => ((i & 3) === 3 ? 255 : (i >> 2) % 96 < 48 ? 200 : 60)) };
  test('off at first; each border has a switch of its own, and what is kept of them is taken as it can be', () => {
    expect(hasBorder(CONV_PREFS)).toBe(false);
    expect(jobOf(CONV_PREFS, img, null, null)).not.toHaveProperty('border');
    expect(borderSetOf({ side: 1, ends: true, sideAs: { layers: 'x', wide: 2, tall: 1 }, endsAs: { layers: 'both', wide: false, tall: true }, color: 16 })).toEqual({ side: false, ends: true, sideAs: { layers: 'mc', wide: null, tall: false }, endsAs: { layers: 'both', wide: false, tall: true }, color: 0 });
    const side = jobOf(over({ side: true }), img, null, null, { size: 0.5, x: 8, y: -3 });
    expect(side).toMatchObject({ kind: 'picture', border: { side: { layers: 'mc' }, ends: null, size: 0.5, x: 8, y: -3 } });
    expect(side.opts).not.toHaveProperty('border');
    expect(jobOf(over({ ends: true, color: 6 }), img, null, null)).toMatchObject({ border: { side: null, ends: { layers: 'mc' }, border: 6, size: 1, x: 0, y: 0 } });
    // (the modes that leave no time for them, and what is no C64 picture)
    for (const format of Object.keys(CONV_FORMATS) as (keyof typeof CONV_FORMATS)[]) expect(hasBorder(over({ side: true }, { format })), format).toBe(['mc', 'hires'].includes(CONV_FORMATS[format].mode));
    expect(hasBorder({ ...over({ side: true }), kind: 'sprites' })).toBe(false);
  });
  test('the shape a mark keeps is that of what is open, and what is not seen of the picture is outside what is used', () => {
    const size = (b: Partial<BorderSet>) => madeSize(jobOf(over(b), img, null, null));
    expect([size({}), size({ side: true }), size({ ends: true }), size({ side: true, ends: true })]).toEqual([[320, 200], [384, 200], [320, 272], [384, 272]].map(([width, height]) => ({ width, height })));
    const j = jobOf(over({ side: true, ends: true }), img, null, null), used = (x: number, y: number, size = 1) => convLines(jobOf(over({ side: true, ends: true }), img, null, null, { size, x, y }), img).used;
    expect(convLines(j, img)).toEqual({ x: [], y: [], used: { x: 0, y: 0, w: 96, h: 68 } });
    expect(used(-192, 0)).toEqual({ x: 48, y: 0, w: 48, h: 68 });
    expect(used(0, 68)).toEqual({ x: 0, y: 0, w: 96, h: 51 });
    expect(used(0, 0, 2)).toEqual({ x: 24, y: 17, w: 48, h: 34 });
  });
  test('how much of its width the rows above and below do not reach', () => {
    const short = (b: Partial<BorderSet>, size = 1) => endsShort(jobOf(over({ ends: true, ...b }), img, null, null, { size, x: 0, y: 0 }), img);
    expect(short({})).toBe(0);
    expect(short({ side: true })).toBe(0);
    expect(short({ side: true, endsAs: { layers: 'both', wide: null, tall: false } })).toBe(288 - 3 * 48);
    expect(short({ endsAs: { layers: 'mc', wide: false, tall: false } })).toBe(320 - 8 * 24);
    expect(short({ endsAs: { layers: 'mc', wide: false, tall: false } }, 0.4)).toBe(0);
    expect(endsShort(jobOf(over({ side: true }), img, null, null), img)).toBe(0);
  });
  test('a border that is opened and nothing lies over is said', () => {
    const wide = { width: 640, height: 400 }, of = (b: Partial<BorderSet>, size = 1, x = 0, fit: ConvPrefs['picture']['fit'] = 'fit') => bordersMissed(jobOf(over(b, { fit }), wide, null, null, { size, x, y: 0 }), wide);
    expect(of({ side: true })).toEqual({ side: true, ends: false });
    expect(of({ side: true }, 1, 8)).toEqual({ side: false, ends: false });
    expect(of({ side: true }, 1, 0, 'fill')).toEqual({ side: false, ends: false });
    expect(of({ side: true, ends: true })).toEqual({ side: false, ends: false });
    expect(of({ side: true, ends: true }, 0.5)).toEqual({ side: true, ends: true });
    expect(of({})).toEqual({ side: false, ends: false });
  });
  test('what is made: the screen with its border, the picture aimed at there, the colours that are seen', () => {
    const j = jobOf(over({ side: true, ends: true }), img, null, null, { size: 0.5, x: 90, y: 60 }), m = make(pic, j);
    expect([m.c64.width, m.c64.height, m.aim.width, m.aim.height]).toEqual([384, 272, 384, 272]);
    expect(m.diff).toBeCloseTo(madeDiff(pic, j), 6);
    expect(m.border!.shape).toEqual(shapeOfJob(j, img));
    const px = borderPixels(m.border!), p = j.kind === 'picture' ? borderPlace(img, borderOpts(j)) : null, mid = Math.round(p!.dy + p!.dh / 2);
    // (light at its left, dark at its right, and nothing beside it)
    expect(new Set([px[mid * BORDERED.width + p!.dx - 12], px[8 * BORDERED.width + 40]])).toEqual(new Set([0]));
    expect(px[mid * BORDERED.width + p!.dx + 20]).not.toBe(px[mid * BORDERED.width + p!.dx + p!.dw - 20]);
    // (a closed border's colour is not one the picture uses)
    expect((make(pic, jobOf(over({ side: true, color: 4 }, { colors: 0x9801 }), img, null, null)).used >> 4) & 1).toBe(0);
    expect(madeText(m)).toBe(`the picture with ${m.border!.sprites.reduce((n, s) => n + s.length / 64, 0)} sprites in its borders`);
  });
  test('its files: the program, its sources, or the picture and the sprites; and what the library is given', () => {
    const p = over({ side: true, ends: true, sideAs: { layers: 'both', wide: null, tall: false } }), m = make(pic, jobOf(p, img, null, null)), of = (border: ConvPrefs['out']['border']) => madeFiles(m, { ...p.out, border }, 'cat.png');
    expect(BORDER_OUTS.map(o => madeName('cat.png', { ...p, out: { ...p.out, border: o.value } }))).toEqual(['cat.prg', 'cat.asm', 'cat.asm', 'cat.kla']);
    expect(outOf({ ...p, out: { ...p.out, border: 'data' } })!.exts).toEqual(['kla', 'spr']);
    expect(outOf(CONV_PREFS)).toBeNull();
    const [prg] = of('prg'), data = of('data'), all = m.border!.sprites.reduce((n, s) => n + s.length, 0);
    expect([prg.bytes[0], prg.bytes[1], prg.load]).toEqual([0x01, 0x08, undefined]);
    expect(new TextDecoder().decode(of('kickass')[0].bytes)).toContain('cat.png');
    expect(new TextDecoder().decode(of('64tass')[0].bytes)).not.toMatch(/^\s*BasicUpstart2/m);
    expect(data.map(f => [f.bytes.length, f.load])).toEqual([[10003, undefined], [all, 0x4800]]);
    const items = libraryItems(m, 'cat', 'koala', 'kla'), zones = borderZones(m.border!.shape);
    expect(items[0]).toEqual({ kind: 'bitmaps', name: 'cat', bytes: m.file, ext: 'kla', format: 'koala' });
    for (const it of items.slice(1)) { expect(it.name).toMatch(/^cat (side borders|upper and lower border)( in front| behind)?$/); expect(it.bytes.length).toBe(64 * (it.name.includes('side') ? zones[0].rows * zones[0].cols : zones[1].rows * zones[1].cols)); }
    expect(items.length).toBeGreaterThan(1);
  });
  test('sprites twice as high: half as many rows of them, and all the rest as with the others', () => {
    const big = { layers: 'mc', wide: true, tall: true } as const, p = over({ side: true, ends: true, sideAs: big, endsAs: big }), j = jobOf(p, img, null, null), m = make(pic, j), z = zonesOfJob(j, img);
    expect(z).toEqual(borderZones(m.border!.shape));
    expect(z.map(s => [s.what, s.wide, s.tall, s.rows])).toEqual([['side', true, true, 7], ['ends', true, true, 2]]);
    expect(zonesOfJob(jobOf(over({ side: true, ends: true }), img, null, null), img).map(s => [s.what, s.tall, s.rows])).toEqual([['side', false, 14], ['ends', false, 4]]);
    expect(madeText(m)).toBe('the picture with 26 sprites in its borders');
    expect(m.border!.sprites.map(s => s.length / 64)).toEqual([14, 12]);
  });
  test('the window gives a screen with its borders the room for twice its size', () => {
    expect(convLayout({ width: 1400, height: 900 }, false, { width: 384, height: 272 }, 0, 1, true)).toEqual({ beside: true, right: 770, scale: 2 });
    expect(convLayout({ width: 996, height: 700 }, false, { width: 384, height: 272 }, 0, 1, true).right).toBeLessThanOrEqual(996 - SOURCE_WIDE - 14);
  });
});

/* The user: "låt användaren välja expanderade sprites både i x och y, beräkna då konverteringen med dubbel pixels. I detta läge
 * kan hela skärmen ha en sprite matta." */
describe('a mat of sprites over the whole screen and its borders', () => {
  const img = { width: 96, height: 68 }, pic: Rgba = { ...img, data: Uint8ClampedArray.from({ length: 96 * 68 * 4 }, (_, i) => ((i & 3) === 3 ? 255 : (i >> 2) % 96 < 48 ? 200 : 60)) };
  const mat = (o: Partial<ConvPrefs['sprites']> = {}): ConvPrefs => ({ ...CONV_PREFS, kind: 'sprites', sprites: { ...CONV_PREFS.sprites, whole: true, wide: true, tall: true, ...o } });
  const job = (p: ConvPrefs, move?: BorderMove) => overJobOf(jobOf(p, img, null, null, move))!;
  test('off at first; what is kept of it is taken as it can be: always twice as wide, and one layer when it is drawn', () => {
    expect(CONV_PREFS.sprites.whole).toBe(false);
    expect([liesFree(CONV_PREFS), liesFree({ ...CONV_PREFS, kind: 'sprites' }), liesFree(mat()), liesFree({ ...mat(), kind: 'chars' })]).toEqual([false, false, true, false]);
    expect(overJobOf(jobOf({ ...CONV_PREFS, kind: 'sprites' }, img, null, null))).toBeNull();
    expect(convPrefsOf({ sprites: { whole: true, wide: false, tall: false } }).sprites).toMatchObject({ whole: true, wide: true, tall: false });
    expect(convPrefsOf({ sprites: { whole: 'yes' } }).sprites).toMatchObject({ whole: false, wide: false });
    expect(convPrefsOf(JSON.parse(JSON.stringify(mat())))).toEqual(mat());
    // (there are as many as there is room for: a small picture is not left small in the middle, and the list does not say so)
    expect(fitsOf('sprites', true).map(f => f.value)).toEqual(['fit', 'fill', 'stretch', 'exact', 'double']);
    expect([fitShown(mat()), fitShown(mat({ fit: 'fill' })), fitShown({ ...CONV_PREFS, kind: 'sprites' }), madeShape('sprites', mat(), { w: 24, h: 21 }).fit]).toEqual(['fit', 'fill', 'within', 'fit']);
    const m = make(pic, job(mat({ hires: 2, multi: 3 }))).mat!;
    expect([m.cols, m.rows, m.hires + m.multi]).toEqual([8, 7, 1]);
  });
  test('eight across and seven or fourteen down, whatever part is marked; its files have all of them', () => {
    for (const [tall, rows] of [[true, 7], [false, 14]] as const) {
      const p = mat({ tall }), j = job(p), m = make(pic, j);
      expect(madeShape('sprites', p, { w: 10, h: 300 })).toMatchObject({ cols: 8, rows });
      expect(madeSize(j)).toEqual({ width: BORDERED.width, height: BORDERED.height });
      expect([m.c64.width, m.c64.height, m.aim.width, m.aim.height, m.layers.length]).toEqual([384, 272, 384, 272, 0]);
      expect(m.diff).toBeCloseTo(madeDiff(pic, j), 6);
      expect(madeText(m)).toBe(`${8 * rows} sprites (the whole screen: 8 × ${rows})`);
      expect(zonesOfJob(j, img).map(z => [z.what, z.cols, z.rows, z.wide, z.tall])).toEqual([['mat', 8, rows, true, tall]]);
      const of = (sprites: ConvPrefs['out']['sprites']) => madeFiles(m, { ...p.out, sprites }, 'cat.png')[0];
      expect(of('spr').bytes.length).toBe(8 * rows * 64);
      expect([...of('prg').bytes.subarray(0, 2)]).toEqual([0x01, 0x08]);
      expect(new TextDecoder().decode(of('kickass').bytes)).toContain('cat.png');
      const items = libraryItems(m, 'cat', 'koala', 'kla');
      expect(items.map(i => [i.kind, i.name, i.ext])).toEqual([['sprites', 'cat', 'mspr']]);
      expect(readGfxPic(items[0].bytes)).toEqual({ kind: 'sprites', mat: m.mat });
    }
  });
  test('the picture lies as it is moved: by whole pixels of the sprites, some of it always seen; what is past the edge is not used', () => {
    const j = job(mat()), fine = job(mat({ hires: 1, multi: 0, tall: false }));
    expect([overStep(j), overStep(fine)]).toEqual([[4, 2], [2, 1]]);
    expect(openOf(j)).toEqual({ side: true, ends: true, border: 0 });
    expect(movedTo(j, img, { size: 1, x: 9, y: 5 })).toEqual({ size: 1, x: 8, y: 6 });
    expect(movedTo(fine, img, { size: 0.501, x: 9.2, y: 5 })).toEqual({ size: 0.5, x: 10, y: 5 });
    for (const [x, y] of [[-5000, -5000], [5000, 5000]]) for (const size of [0.2, 1, 4]) {
      const m = movedTo(j, img, { size, x, y }), p = overPlace(j, img, m);
      expect(p.dx < 384 && p.dx + p.dw > 0 && p.dy < 272 && p.dy + p.dh > 0, `${size}`).toBe(true);
    }
    expect(convLines(j, img).used).toEqual({ x: 0, y: 0, w: 96, h: 68 });
    expect(convLines(job(mat(), { size: 1, x: -192, y: 0 }), img).used).toEqual({ x: 48, y: 0, w: 48, h: 68 });
    // (light at its left and dark at its right, and it goes with the move)
    const px = make(pic, job(mat(), { size: 0.5, x: 100, y: 0 })).c64.data, at = (x: number) => px.subarray((136 * BORDERED.width + x) * 4, (136 * BORDERED.width + x) * 4 + 3).join();
    expect(at(292 - 20)).not.toBe(at(292 + 20));
    expect([at(20), at(150)]).toEqual([at(8), at(8)]);
  });
});

/** a red ring on green, 48 × 42, see-through outside a circle */
const ring = (): Rgba => {
  const width = 48, height = 42, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const d = Math.hypot(x - 23.5, y - 20.5), o = (y * width + x) * 4; data.set(d > 20 ? [0, 0, 0, 0] : d > 12 ? [0x68, 0x37, 0x2b, 255] : [0x58, 0x8d, 0x43, 255], o); }
  return { width, height, data } as Rgba;
};

describe('what is made, and its files', () => {
  const img = ring(), prefs = (o: Partial<ConvPrefs>): ConvPrefs => ({ ...CONV_PREFS, ...o });
  test('the names go with what is made and what it is written as', () => {
    const p = CONV_PREFS;
    expect(madeName('cat.png', p)).toBe('cat.kla');
    expect(madeName('my.cat.png', { ...p, kind: 'sprites' })).toBe('my.cat.prg');
    expect(madeName('cat.png', { ...p, kind: 'sprites', out: { ...p.out, sprites: '64tass' } })).toBe('cat.asm');
    expect(madeName('cat.png', { ...p, kind: 'chars', out: { ...p.out, chars: 'set' } })).toBe('cat.64c');
    expect(madeNames('cat.64c', ['64c', 'scr', 'col'])).toEqual(['cat.64c', 'cat.scr', 'cat.col']);
    expect(madeNames('cat', ['64c', 'scr', 'col'])).toEqual(['cat', 'cat.scr', 'cat.col']);
  });
  test('sprites: two by two, their colours, and what draws nothing left see-through', () => {
    const j = jobOf(prefs({ kind: 'sprites' }), img, null, null), m = make(img, j);
    expect([m.mat!.cols, m.mat!.rows, m.empty]).toEqual([2, 2, 0]);
    expect([m.c64.width, m.c64.height, m.aim.width, m.aim.height]).toEqual([48, 42, 48, 42]);
    expect(m.diff).toBeCloseTo(madeDiff(img, j), 6);
    expect((m.used >> 2) & 1).toBe(1);
    expect((m.used >> 5) & 1).toBe(1);
    // (nothing is aimed at in the corners)
    expect(m.aim.data[3]).toBe(0);
    expect(madeText(m)).toBe('4 sprites (2 × 2)');
    expect(m.layers).toEqual([]);
    const two = make(img, jobOf(prefs({ kind: 'sprites', sprites: { ...CONV_PREFS.sprites, hires: 1 } }), img, null, null));
    expect(two.layers.length).toBe(2);
    expect(two.layers.every(l => l.width === 48 && l.height === 42)).toBe(true);
    // (the layers on top of each other are what is seen)
    const all = new Uint8ClampedArray(two.c64.data.length), bg = matRgba({ ...two.mat!, sprites: new Uint8Array(two.mat!.sprites.length) }).data;
    for (let i = 0; i < all.length; i += 4) { const from = two.layers.find(l => l.data[i + 3])?.data ?? bg; for (let c = 0; c < 4; c++) all[i + c] = from[i + c]; }
    expect(all).toEqual(two.c64.data);
    expect(madeText(two)).toBe('8 sprites (2 × 2 in 2 layers)');
  });
  test('sprites\' files: the program, its sources, and the sprites alone', () => {
    const p = prefs({ kind: 'sprites' }), m = make(img, jobOf(p, img, null, null)), of = (sprites: ConvPrefs['out']['sprites']) => madeFiles(m, { ...p.out, sprites }, 'ring.png');
    const [prg] = of('prg');
    expect([prg.bytes[0], prg.bytes[1], prg.load]).toEqual([0x01, 0x08, undefined]);
    const text = (l: 'kickass' | '64tass') => new TextDecoder().decode(of(l)[0].bytes);
    expect(text('kickass')).toContain('ring.png');
    expect(text('kickass')).toContain('BasicUpstart2');
    expect(text('64tass')).not.toMatch(/^\s*BasicUpstart2/m);
    expect(of('spr')).toEqual([{ bytes: m.mat!.sprites, load: 0x2000 }]);
    expect(m.mat!.sprites.length).toBe(4 * 64);
  });
  test('characters: the cells the part needs, the charset as a picture, and their three files', () => {
    const p = prefs({ kind: 'chars' }), j = jobOf(p, img, null, null), m = make(img, j);
    expect([m.chars!.cols, m.chars!.rows]).toEqual([6, 6]);
    expect([m.c64.width, m.c64.height]).toEqual([48, 48]);
    expect(m.set!.width).toBe(256);
    expect(m.asked * 8).toBeGreaterThanOrEqual(m.chars!.chars.length);
    const set = madeFiles(m, { ...p.out, chars: 'set' }, 'ring.png');
    expect(set.map(f => [f.bytes.length, f.load])).toEqual([[m.chars!.chars.length + 2, undefined], [36, 0x0400], [36, 0xd800]]);
    expect([...set[0].bytes.slice(0, 2)]).toEqual([0x00, 0x20]);
    expect(madeText(m)).toBe(`${m.chars!.chars.length / 8} characters, 6 × 6 cells`);
  });
  test('a C64 picture: its file, and two frames where there are two', () => {
    const m = make(img, jobOf(prefs({ picture: { ...CONV_PREFS.picture, format: 'gun' } }), img, null, null));
    expect([m.file!.length, m.frames.length, m.mat, m.chars]).toEqual([33603, 2, null, null]);
    expect(madeFiles(m, CONV_PREFS.out, 'x')).toEqual([{ bytes: m.file }]);
  });
  test('the library: a picture in its format; sprites, all their layers, and characters as one file each with their colours', () => {
    const two = make(img, jobOf(prefs({ kind: 'sprites', sprites: { ...CONV_PREFS.sprites, hires: 1 } }), img, null, null)), items = libraryItems(two, 'ring', 'koala', 'kla');
    expect(items.map(i => [i.kind, i.name, i.ext, i.mc, i.colors])).toEqual([['sprites', 'ring', 'mspr', undefined, undefined]]);
    const r = readLibraryFile('sprites', 'ring.mspr', items[0].bytes);
    expect(r).toMatchObject({ mc: false, pic: { kind: 'sprites', mat: two.mat } });
    expect('data' in r && r.data).toEqual(two.mat!.sprites);
    // nothing drawn in them: nothing to keep
    expect(libraryItems({ ...two, mat: { ...two.mat!, sprites: new Uint8Array(two.mat!.sprites.length) } }, 'ring', 'koala', 'kla')).toEqual([]);
    const c = make(img, jobOf(prefs({ kind: 'chars' }), img, null, null)), sets = libraryItems(c, 'ring', 'koala', 'kla'), rd = readLibraryFile('chars', 'ring.mchr', sets[0].bytes);
    expect(sets.map(i => [i.kind, i.name, i.ext])).toEqual([['chars', 'ring', 'mchr']]);
    expect(rd).toMatchObject({ mc: true, pic: { kind: 'chars', pic: c.chars } });
    expect('data' in rd && rd.data).toEqual(c.chars!.chars);
    const pic = make(img, jobOf(CONV_PREFS, img, null, null));
    expect(libraryItems(pic, 'ring', 'koala', 'kla')).toEqual([{ kind: 'bitmaps', name: 'ring', bytes: pic.file, ext: 'kla', format: 'koala' }]);
  });
  test('the mat is as large as the job says', () => {
    const j = jobOf(prefs({ kind: 'sprites', sprites: { ...CONV_PREFS.sprites, follow: false, cols: 3, rows: 2, wide: true } }), img, null, null);
    expect(madeSize(j)).toEqual(matSize({ ...SPRITE_DEFAULTS, cols: 3, rows: 2, wide: true }));
    expect([make(img, j).c64.width, make(img, j).c64.height]).toEqual([144, 42]);
  });
});
