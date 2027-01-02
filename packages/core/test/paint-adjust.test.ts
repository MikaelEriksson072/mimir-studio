import { describe, expect, it } from 'vitest';
import { addLayer, adjusted, celOf, compile, convColors, isGfxPic, layerMats, layerOf, layerRgba, newPaint, NONE, PAINT_ADJUST, PAINT_MODE_LIST, paintBytes, paintSaves, pictureInLayer, pictureInMat, readGfxPic, rectSel, withCel, type PaintDoc, type Rgba } from '../src';

/** two colours in every cell, drawn in the first layer */
function two(d: PaintDoc, a: number, b: number): PaintDoc {
  const l = d.layers[0], c = celOf(d, 0, l), w = c.px.length / (d.mat ? d.h : d.h), px = c.px.map((_, i) => ((Math.floor(i / w) >> 1) & 1 ? a : b));
  return withCel(d, 0, l.id, { px, ...(c.px2 ? { px2: px.slice() } : {}) });
}
/** a picture that goes from black to white across */
const grey = (width: number, height: number, clear = 0): Rgba => { const data = new Uint8ClampedArray(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4, v = Math.round((x * 255) / (width - 1)); data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = x < clear ? 0 : 255; } return { width, height, data }; };

describe('adjust and dither', () => {
  it('leaves what the C64 has room for as it is when nothing is asked', () => {
    for (const mode of PAINT_MODE_LIST) {
      const d = two(newPaint({ mode, bg: 0, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 0, multi: 1 } : {}) }), 0, 1), l = d.layers[0], was = celOf(d, 0, l);
      for (const limits of [true, false]) {
        const now = adjusted(d, 0, l.id, null, { ...PAINT_ADJUST, dither: 'none', limits })!;
        // (what a FLI picture cannot draw is not what is asked about)
        const w = was.px.length / d.h, from = ['fli', 'afli', 'ifli'].includes(mode) ? (w * 3) / 40 : 0, off = now.px.filter((v, i) => i % w >= from && v !== was.px[i]).length;
        expect([mode, limits, off]).toEqual([mode, limits, 0]);
      }
    }
  });
  it('draws what comes out as the background in the colour of the background, and leaves nothing as it was', () => {
    for (const mode of PAINT_MODE_LIST) for (const bg of [0, 6]) for (const limits of [true, false]) {
      let d = newPaint({ mode, bg, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 1, multi: 0 } : {}) });
      const l = d.layers[0], c = celOf(d, 0, l), w = c.px.length / d.h, from = ['fli', 'afli', 'ifli'].includes(mode) ? (w * 3) / 40 : 0, top = (i: number) => i < (c.px.length >> 1);
      // (a red band, with nothing under it)
      d = withCel(d, 0, l.id, { px: c.px.map((_, i) => (top(i) ? 2 : NONE)), ...(c.px2 ? { px2: c.px.map((_, i) => (top(i) ? 2 : NONE)) } : {}) });
      const now = adjusted(d, 0, l.id, null, { ...PAINT_ADJUST, dither: 'none', limits, brightness: -1 })!;
      for (const px of [now.px, now.px2]) if (px) expect([mode, bg, limits, new Set([...px].filter((_, i) => top(i) && i % w >= from)), new Set([...px].filter((_, i) => !top(i)))]).toEqual([mode, bg, limits, new Set([0]), new Set([NONE])]);
    }
  });
  it('changes only what is selected, and nothing where nothing is drawn', () => {
    let d = two(newPaint({ mode: 'hires', bg: 0 }), 11, 12);
    const px = celOf(d, 0, d.layers[0]).px.slice();
    px.fill(NONE, 0, 320 * 8);
    d = withCel(d, 0, 'l1', { px });
    const now = adjusted(d, 0, 'l1', rectSel(0, 0, 160, 200), { ...PAINT_ADJUST, dither: 'none', brightness: 1 })!.px;
    expect(now.subarray(0, 320 * 8).every(v => v === NONE)).toBe(true);
    expect(now[320 * 100 + 300]).toBe(px[320 * 100 + 300]);
    expect(now[320 * 100 + 20]).toBe(1);
    expect(adjusted(d, 0, 'l1', rectSel(0, 0, 100, 8), PAINT_ADJUST)).toBeNull();
  });
  it('dithers with the colours that are allowed', () => {
    const d = newPaint({ mode: 'hires' }), px = pictureInLayer(grey(320, 200), d, 'l1', 0, { ...PAINT_ADJUST, dither: 'bayer4', strength: 1, colors: 0b11, limits: false }).px;
    const share = (x0: number, x1: number) => { let n = 0; for (let y = 0; y < 200; y++) for (let x = x0; x < x1; x++) n += px[y * 320 + x]; return n / (200 * (x1 - x0)); };
    expect(new Set(px)).toEqual(new Set([0, 1]));
    expect(share(0, 40)).toBeLessThan(0.1); expect(share(280, 320)).toBeGreaterThan(0.75); expect(share(140, 180)).toBeGreaterThan(share(60, 100));
  });
  it('uses no colour that is left out, though all the characters or the sprites share it', () => {
    for (const mode of ['mctext', 'ecm', 'sprites'] as const) {
      const d = { ...two(newPaint({ mode, bg: 0, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 0, multi: 1 } : {}) }), 12, 15), mc: [11, 1] }, px = adjusted(d, 0, d.layers[0].id, null, { ...PAINT_ADJUST, dither: 'bayer4', colors: (1 << 0) | (1 << 1) | (1 << 15) })!.px;
      // (a sprite has no black here: it has its own colour and white)
      expect([mode, [...new Set(px)].filter(c => ![0, 1, 15].includes(c)), new Set(px).size > 1]).toEqual([mode, [], mode !== 'sprites']);
    }
  });
  it('draws a picture of the computer in a layer of every mode, within its limits, and nothing where it is see-through', () => {
    for (const mode of PAINT_MODE_LIST) {
      const d = newPaint({ mode, bg: 0, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 1, multi: 0 } : {}) }), { w, h } = mode === 'sprites' ? { w: 48, h: 42 } : d;
      const cel = pictureInLayer(grey(w, h, Math.floor(w / 4)), d, d.layers[0].id, 0, { ...PAINT_ADJUST, dither: 'floyd' }), row = cel.px.length / h, at = (x: number) => cel.px[Math.floor(h / 2) * row + Math.floor((x * row) / w)];
      expect([mode, at(w / 8)]).toEqual([mode, NONE]); expect(at(w - 2)).not.toBe(NONE);
      const c = compile(withCel(d, 0, d.layers[0].id, cel), 0);
      if (!['fli', 'afli', 'ifli'].includes(mode)) expect([mode, c.bad]).toEqual([mode, 0]);
    }
  });
  it('draws one in all the layers of a mat of sprites', () => {
    const d = newPaint({ mode: 'sprites', cols: 2, rows: 2, hires: 1, multi: 1, bg: 0 }), cels = pictureInMat(grey(48, 42), d, { ...PAINT_ADJUST, fit: 'fit' });
    expect(Object.keys(cels).sort()).toEqual(d.layers.map(l => l.id).sort());
    expect(d.layers.map(l => cels[l.id].px.length)).toEqual(d.layers.map(l => (l.sprites!.mc ? 24 : 48) * 42));
    expect(Object.values(cels).some(c => c.px.some(v => v !== NONE))).toBe(true);
  });
  it('makes a picture of what is drawn in the colours of its palette, two fields mixed', () => {
    const d = newPaint({ mode: 'mci', palette: 'colodore' }), c = celOf(d, 0, d.layers[0]), px = c.px.slice().fill(1), px2 = c.px2!.slice().fill(0), img = layerRgba(d, layerOf(d, 'l1')!, { px, px2 }), [a, b] = [convColors('colodore')[1], convColors('colodore')[0]];
    expect([img.width, img.height]).toEqual([320, 200]);
    expect(img.data[800]).toBeGreaterThan(b[0]); expect(img.data[800]).toBeLessThan(a[0]);
  });
});
describe('characters with four backgrounds', () => {
  it('are drawn either way round when that saves characters', () => {
    // (64 patterns, each in the two colours, and each once more with the colours the other way round)
    const d = newPaint({ mode: 'ecm', bg: 0, cols: 16, rows: 8 }), w = 128, px = celOf(d, 0, d.layers[0]).px.slice(), [a, b] = d.ext;
    for (let c = 0; c < 128; c++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = (Math.floor(c / 16) * 8 + y) * w + (c % 16) * 8 + x, on = (((c & 63) * 37 + 11) >> ((x + y * 3) % 7)) & 1; px[i] = (on === 1) === c < 64 ? a : b; }
    const made = compile(withCel(d, 0, 'l1', { px }), 0);
    expect(made.bad).toBe(0); expect(made.chars!.off).toBeNull(); expect(made.chars!.used).toBeLessThanOrEqual(64);
  });
});
describe('layers of sprites as files of their own', () => {
  it('have their sprites and their colours', () => {
    const base = newPaint({ mode: 'mc' }), { doc, id } = addLayer(base, { name: 'Ship', sprites: { x: 10, y: 20, cols: 2, rows: 1, mc: true, pairs: [5, 6] } }), l = layerOf(doc, id)!, c = celOf(doc, 0, l), px = c.px.slice();
    px[0] = 5; px[1] = 7; px[12] = 6;
    const d = withCel(doc, 0, id, { ...c, px }), [m] = layerMats(d, 0);
    expect([m.name, m.mat.cols, m.mat.rows, m.mat.multi, [...m.mat.mc]]).toEqual(['Ship', 2, 1, 1, [5, 6]]);
    expect(m.mat.sprites[63]).toBe(0x87);
    const ids = paintSaves(d).map(s => s.id), bytes = paintBytes(d, 0, `layer:${id}`), got = readGfxPic(bytes);
    expect(ids).toEqual(['paint', 'c64', `layer:${id}`, 'anim']);
    expect(isGfxPic(bytes)).toBe(true); expect('kind' in got && got.kind).toBe('sprites');
    expect(paintSaves(base).map(s => s.id)).toEqual(['paint', 'c64']);
  });
});
