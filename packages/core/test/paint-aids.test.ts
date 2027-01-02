/* The helps with the C64's colours in Paint (spec 10.12), and what is adjusted to them: that there is room for what they make,
 * and that what they say of a picture is so. */
import { describe, expect, it } from 'vitest';
import {
  addFrame, addLayer, adjusted, backAt, C64_RGB, cellHeat, celOf, chance, changeMode, compile, convFrames, copyLayer, effectFrames, extTried, firstOf, layerGrid, layerOf, liftRest, modesTried, newPaint, NONE, PAINT_ADJUST, PAINT_LAYERS_MAX, PAINT_MODE_LIST, PAINT_MODES,
  NO_CHAR, paintView, paletteFrom, pictureInLayer, pictureInMat, putRight, rectSel, setLayer, sharedTried, UNSEEN, withCel, type Cel, type ConvDither, type NewPaint, type PaintDoc, type PaintMode, type Rgba,
} from '../src';

/** a layer drawn in: the colour at each of its pixels, in both of two fields */
function drawn(d: PaintDoc, id: string, at: (x: number, y: number, second: boolean) => number, f = 0): PaintDoc {
  const l = layerOf(d, id)!, c = celOf(d, f, l), g = layerGrid(d, l, c), one = (second: boolean) => Uint8Array.from({ length: g.w * g.h }, (_, i) => at(i % g.w, Math.floor(i / g.w), second));
  return withCel(d, f, id, { ...c, px: one(false), ...(c.px2 ? { px2: one(true) } : {}) });
}
/** how many cells, and sprites, have no room for what is drawn in them; `but`: those are not counted */
const wrong = (d: PaintDoc, f = 0, but = UNSEEN): number => { const c = compile(d, f); return [c.picture?.over, c.chars?.over, ...c.sprites.map(s => s.over)].reduce((n, o) => n + [...(o ?? [])].filter(v => v && v !== UNSEEN && v !== but).length, 0); };
const eq = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean => (!a || !b ? a === b : Buffer.compare(a, b) === 0);
/** how many pixels are others than they were, of those that are asked about (an expect for each of them would take long) */
const others = (now: Uint8Array, was: Uint8Array, of: (i: number) => boolean): number => { let n = 0; for (let i = 0; i < now.length; i++) if (now[i] !== was[i] && of(i)) n++; return n; };
/** a picture with more colours than there is room for, here and there, and holes in it */
function messy(mode: PaintMode, r: () => number, o: Partial<NewPaint> = {}): PaintDoc {
  let d = newPaint({ mode, bg: 6, ...(mode === 'sprites' ? { cols: 3, rows: 2, hires: 1, multi: 1 } : {}), ...o });
  if (mode !== 'sprites') d = addLayer(addLayer(d).doc, { sprites: { x: 30, y: 20, cols: 2, rows: 1, mc: true } }).doc;
  for (const l of d.layers) {
    const { pw } = layerGrid(d, l), many = Array.from({ length: 1000 }, () => [0, 1, 2, 3, 6, 9][Math.floor(r() * 6)]), own = Array.from({ length: 1000 }, () => Math.floor(r() * 16)), holes = r() * 0.6;
    d = drawn(d, l.id, (x, y) => { const k = ((y >> 3) * 40 + Math.floor((x * pw) / 8)) % 1000, n = many[k]; return (!l.sprites && x * pw < firstOf(mode)) || r() < holes || !n ? NONE : (own[k] + Math.floor(r() * n) * 3) % 16; });
  }
  return d;
}
/** a picture of this computer's: colours across, darker downwards, and see-through in a corner */
const photo = (width: number, height: number): Rgba => { const data = new Uint8ClampedArray(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4, h = (x / width) * 6, l = 1 - y / height; for (let k = 0; k < 3; k++) data[o + k] = 255 * l * Math.max(0, Math.min(1, Math.abs(((h + k * 2) % 6) - 3) - 1)); data[o + 3] = x < width / 8 && y < height / 8 ? 0 : 255; } return { width, height, data }; };

describe('put right', () => {
  it('nothing is left that there is no room for, in any mode, in the nearest colours or as dots', () => {
    for (const mode of PAINT_MODE_LIST) for (const how of ['near', 'bayer4', 'checker', 'lines', 'noise'] as ('near' | ConvDither)[]) {
      const r = chance(900 + PAINT_MODE_LIST.indexOf(mode)), d = messy(mode, r), before = wrong(d), e = putRight(d, 0, how);
      expect(before, mode).toBeGreaterThan(5);
      expect([mode, how, wrong(e)]).toEqual([mode, how, 0]);
    }
  });
  it('a background for each line, too', () => {
    for (const [mode, format] of [['fli', 'bml'], ['ifli', 'gun']] as const) {
      const r = chance(7), d = { ...messy(mode, r, { format }), bgs: Uint8Array.from({ length: 197 }, () => Math.floor(r() * 16)) };
      for (const how of ['near', 'bayer4'] as const) expect([mode, how, wrong(d) > 5, wrong(putRight(d, 0, how))]).toEqual([mode, how, true, 0]);
    }
  });
  it('what fits is left as it is, and so is what is locked, in another layer or outside of what is asked about', () => {
    for (const mode of ['hires', 'mc', 'text', 'sprites'] as const) {
      const d = messy(mode, chance(3)), [a, b] = d.layers, c = compile(d, 0), one = putRight(d, 0, 'near', b.id), box = putRight(d, 0, 'near', null, { x: 0, y: 0, w: 40, h: 16 });
      expect([mode, eq(celOf(one, 0, a).px, celOf(d, 0, a).px)]).toEqual([mode, true]);
      expect(putRight(setLayer(setLayer(d, a.id, { locked: true }), b.id, { locked: true }), 0, 'near', a.id).frames[0].cels[a.id]).toBe(d.frames[0].cels[a.id]);
      for (const l of [a, b]) { const g = layerGrid(d, l); expect(others(celOf(box, 0, l).px, celOf(d, 0, l).px, i => g.x + (i % g.w) * g.pw >= 40 || g.y + Math.floor(i / g.w) * g.ph >= 16)).toBe(0); }
      if (c.picture) { const { over } = c.picture, { pw } = PAINT_MODES[mode], w = 320 / pw; expect(others(celOf(putRight(d, 0, 'near'), 0, a).px, celOf(d, 0, a).px, i => !over[Math.floor(i / w / 8) * 40 + Math.floor((i % w) * pw / 8)])).toBe(0); }
    }
  });
  it('as sprites on top: not in a charset, nor in a picture with all the layers it can have', () => {
    const many = (d: PaintDoc) => drawn(d, 'l1', (x, y) => (x < 8 && y < 8 ? (x + y) % 5 : NONE));
    expect(liftRest(many(newPaint({ mode: 'text', sheet: true })), 0)).toBeNull();
    let d = many(newPaint({ mode: 'hires' }));
    expect(liftRest(d, 0)).not.toBeNull();
    while (d.layers.length < PAINT_LAYERS_MAX) d = copyLayer(d, 'l1').doc;
    expect(liftRest(d, 0)).toBeNull();
  });
});

describe('adjusted to the colours there is room for', () => {
  /** a picture that fits, with one more layer over it */
  function two(mode: PaintMode, r: () => number): { d: PaintDoc; low: string; top: string } {
    const d = newPaint({ mode, bg: 0, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 0, multi: 2 } : {}) }), low = d.layers[0].id, a = mode === 'sprites' ? { doc: d, id: d.layers[1].id } : addLayer(d), own = Array.from({ length: 1000 }, () => 1 + Math.floor(r() * 7)), { pw } = layerGrid(a.doc, a.doc.layers[0]);
    const under = drawn(a.doc, low, (x, y) => (mode !== 'sprites' && x * pw >= firstOf(mode) && (x >> 1) % 3 === 0 ? own[((y >> 3) * 40 + Math.floor((x * pw) / 8)) % 1000] : NONE));
    return { d: drawn(under, a.id, (x, y) => (x * pw >= firstOf(mode) && (x + y) % 5 ? 1 + ((x >> 4) + (y >> 4)) % 7 : NONE)), low, top: a.id };
  }
  it('there is room for what comes out, beside what is under it and what is not selected', () => {
    for (const mode of PAINT_MODE_LIST) for (const dither of ['none', 'bayer4', 'floyd'] as ConvDither[]) {
      const { d, low, top } = two(mode, chance(50)), l = layerOf(d, top)!, was = celOf(d, 0, l), sel = rectSel(21, 11, 200, 90)!, how = { ...PAINT_ADJUST, dither, limits: true };
      for (const s of [null, sel]) {
        const cel = adjusted(d, 0, top, s, { ...how, brightness: 0.15, saturation: 0.3 })!, e = withCel(d, 0, top, cel), g = layerGrid(d, l, was);
        // (what did not fit before is not asked about: here everything may, as the layer is made anew where it is adjusted)
        if (!s) expect([mode, dither, wrong(e)]).toEqual([mode, dither, 0]);
        expect(eq(celOf(e, 0, layerOf(e, low)!).px, celOf(d, 0, layerOf(d, low)!).px)).toBe(true);
        expect([mode, others(cel.px, was.px, (i) => { const x = g.x + (i % g.w) * g.pw, y = g.y + Math.floor(i / g.w) * g.ph; return was.px[i] === NONE || (!!s && (x + g.pw <= s.x || y + g.ph <= s.y || x >= s.x + s.w || y >= s.y + s.h)); })]).toEqual([mode, 0]);
      }
    }
  });
  it('a picture of this computer\'s in a layer, and in the sprites of a mat', () => {
    for (const mode of PAINT_MODE_LIST) {
      const { d, top } = two(mode, chance(51)), g = layerGrid(d, layerOf(d, top)!), img = photo(g.w * g.pw, g.h), how = { ...PAINT_ADJUST, dither: 'bayer4' as const, limits: true };
      const cel = pictureInLayer(img, d, top, 0, how), e = withCel(d, 0, top, cel);
      // (a few cells can be one character too many, when the layer under it has some of its own)
      expect([mode, wrong(e, 0, NO_CHAR), wrong(e) < 4]).toEqual([mode, 0, true]);
      expect([...cel.px].filter(v => v === NONE).length, mode).toBeGreaterThan(0);
      const one = newPaint({ mode, bg: 2, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 1, multi: 0 } : {}) });
      expect([mode, wrong(withCel(one, 0, 'l1', pictureInLayer(photo(one.w, one.h), one, 'l1', 0, how)))]).toEqual([mode, 0]);
    }
    // (rows that share other colours each)
    const m = { ...newPaint({ mode: 'sprites', cols: 3, rows: 3, hires: 1, multi: 1 }), mc: [2, 7, 5, 13, 6, 14] }, made = pictureInMat(photo(72, 63), m, { ...PAINT_ADJUST, limits: true, dither: 'bayer4' });
    expect(wrong(m.layers.reduce((e, l) => withCel(e, 0, l.id, made[l.id]), m as PaintDoc))).toBe(0);
  });
  it('sprites whose rows share other colours each, and more of them than a file has room for', () => {
    const r = chance(4);
    for (const rows of [2, 4, 13]) for (const limits of [true]) {
      const a = addLayer(newPaint({ mode: 'mc' }), { sprites: { x: 0, y: 0, cols: 2, rows, mc: true, pairs: Array.from({ length: rows * 2 }, () => Math.floor(r() * 16)) } }), d = drawn(a.doc, a.id, (x, y) => ((x >> 2) + (y >> 2)) % 16), cel = adjusted(d, 0, a.id, null, { ...PAINT_ADJUST, limits, dither: 'bayer4' })!, e = withCel(d, 0, a.id, cel);
      expect([rows, wrong(d) > 0, wrong(e)]).toEqual([rows, true, 0]);
      expect(cel.px.length).toBe(24 * rows * 21);
    }
  });
});

describe('what the helps say', () => {
  it('is how many sprites have too many colours, with the two they share and with the best', () => {
    const r = chance(12);
    for (let t = 0; t < 6; t++) {
      let d = addFrame(newPaint({ mode: 'sprites', cols: 2, rows: 2, multi: 2 }), 1, null);
      const set = Array.from({ length: 4 }, () => Math.floor(r() * 16));
      for (const f of [0, 1]) for (const l of d.layers) { const few = Array.from({ length: 4 }, () => 1 + Math.floor(r() * 4)); d = drawn(d, l.id, (x, y) => (r() < 0.7 ? NONE : set[Math.floor(r() * few[Math.floor(y / 21) * 2 + Math.floor(x / 12)])]), f); }
      const s = sharedTried(d, [0, 1])!, count = (e: PaintDoc) => wrong(e, 0) + wrong(e, 1);
      expect(s.now).toBe(count(d));
      expect(s.bad).toBe(count({ ...d, mc: s.mc }));
      expect(s.bad).toBeLessThanOrEqual(s.now);
      // (and no two are better)
      for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) expect(count({ ...d, mc: [a, b] })).toBeGreaterThanOrEqual(s.bad);
    }
  });
  it('is how many characters do, with the colours they share and with the best', () => {
    for (const mode of ['mctext', 'ecm'] as const) {
      const r = chance(13);
      for (let t = 0; t < 8; t++) {
        const few = Array.from({ length: 50 }, () => 1 + Math.floor(r() * 3)), set = Array.from({ length: 4 }, () => Math.floor(r() * 16)), fine = Array.from({ length: 50 }, () => r() < 0.3);
        let d = newPaint({ mode, cols: 10, rows: 5, bg: Math.floor(r() * 16) }), last = 0;
        d = drawn(d, 'l1', (x, y) => { const k = (y >> 3) * 10 + (x >> 3); if (fine[k] || mode === 'ecm' || !(x & 1)) last = r() < 0.5 ? NONE : set[Math.floor(r() * few[k])]; return last; });
        const e = extTried(d, 0)!;
        expect([mode, t, e.now]).toEqual([mode, t, wrong(d)]);
        expect([mode, t, e.bad]).toEqual([mode, t, wrong({ ...d, ext: e.ext })]);
        expect(e.bad).toBeLessThanOrEqual(e.now);
      }
    }
  });
  it('is how many characters a charset loses when the mode has fewer', () => {
    const d = drawn(newPaint({ mode: 'text', sheet: true }), 'l1', (x, y) => ([3, 64, 100, 255].includes((y >> 3) * 16 + (x >> 3)) ? 1 : NONE)), of = (m: PaintMode) => modesTried(d, 0).find(t => t.mode === m)!;
    expect([of('ecm').lost, of('ecm').bad]).toEqual([3, 0]);
    expect([of('mctext').lost, of('mctext').bad]).toEqual([0, 0]);
  });
  it('is how full a cell is, with the background of its own lines', () => {
    const bgs = new Uint8Array(197).fill(6).fill(2, 100), d: PaintDoc = { ...drawn(newPaint({ mode: 'fli', format: 'bml' }), 'l1', x => (x >= 12 && x % 4 < 2 ? 2 : NONE)), bgs }, h = cellHeat(d, 0)!;
    expect([backAt(d, 0), backAt(d, 120)]).toEqual([6, 2]);
    // (red on blue above, and red alone where the background is red)
    expect([h.n[10], h.n[20 * 40 + 10]]).toEqual([2, 1]);
  });
  it('is as it is drawn when a picture of another mode was there before', () => {
    const r = chance(6), a = messy('hires', r), b = messy('mc', r);
    for (const [d, h] of [[a, b], [b, a], [changeMode(a, 'mci'), a], [changeMode(b, 'ifli'), b]]) { const x = compile(d, 0, { hint: compile(h, 0) }), y = compile(d, 0); expect(x.bad).toBe(y.bad); const q = convFrames(y.picture!.picture); convFrames(x.picture!.picture).forEach((v, k) => expect(eq(v, q[k])).toBe(true)); }
  });
});

describe('what is made of a part, and of little', () => {
  const how = { amount: 1, dx: 1, dy: 0, rounds: 1, colours: [], ease: 'even' as const };
  it('what is selected goes round in itself, and only as far as the picture', () => {
    const r = chance(1), one = drawn(newPaint({ mode: 'hires' }), 'l1', () => Math.floor(r() * 16)), d = addFrame(one, 1, 0, 6), was = celOf(d, 0, d.layers[0]).px, count = (px: Uint8Array, x0: number, x1: number, y: number) => [...px.subarray(y * 320 + x0, y * 320 + x1)].sort((a, b) => a - b).join();
    for (const [x, w, x0, x1] of [[-16, 48, 0, 32], [300, 40, 300, 320], [40, 30, 40, 70]] as const) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
      const e = effectFrames(d, 'l1', 0, 6, 'roll', { ...how, dx, dy }, rectSel(x, 10, w, 20)!);
      e.frames.forEach((f, k) => {
        const { px } = f.cels.l1 as Cel;
        expect(others(px, was, i => i % 320 < x0 || i % 320 >= x1 || i < 3200 || i >= 9600)).toBe(0);
        if (dx) for (let y = 10; y < 30; y++) expect(count(px, x0, x1, y)).toBe(count(was, x0, x1, y));
        if (k && k < 6) expect(eq(px, was)).toBe(false);
      });
    }
  });
  it('a palette of a picture with few colours has those, and the rest as they were', () => {
    const img: Rgba = { width: 32, height: 32, data: new Uint8ClampedArray(4096) };
    for (let k = 0; k < 1024; k++) img.data.set(k % 32 < 16 ? [200, 30, 40, 255] : [240, 240, 230, 255], k * 4);
    const p = paletteFrom(img, C64_RGB), kept = p.filter((c, i) => c.every((v, k) => v === C64_RGB[i][k])).length;
    expect(kept).toBe(14);
    expect(p).toContainEqual([200, 30, 40]);
    expect(p[1]).toEqual([240, 240, 230]);
  });
  it('a picture without its background is as the C64 shows it where it is drawn, and nothing else', () => {
    for (const mode of PAINT_MODE_LIST) {
      const d = messy(mode, chance(77)), c = compile(d, 0), bare = { ...d, layers: d.layers.filter(l => !l.sprites || d.mat) } as PaintDoc, a = paintView(bare, compile(bare, 0), { clear: true }), full = paintView(bare, compile(bare, 0), {}), flat = c.flat, { pw } = PAINT_MODES[mode];
      if (!flat) continue;
      for (let y = 0; y < d.h; y += 3) for (let x = 0; x < d.w; x++) {
        const i = (y - a.field.y) * a.field.w + x - a.field.x, px = flat.px[y * (d.w / pw) + Math.floor(x / pw)];
        if (a.a[i] !== (px === NONE ? NONE : full.a[i])) expect([mode, x, y, a.a[i]]).toEqual([mode, x, y, px === NONE ? NONE : full.a[i]]);
      }
    }
  });
});
