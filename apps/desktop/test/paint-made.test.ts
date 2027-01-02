/* What Convert picture made, in Paint (spec 10.12): a picture of its own, a layer, made again, and what can be none. */
import { describe, expect, it } from 'vitest';
import { addFrame, addLayer, C64_RGB, celOf, compile, layerGrid, newPaint, paintView, setLayer, withCel, type PaintDoc, type Rgba } from '@mimir/core';
import { make } from '../src/lib/convmade';
import { alike, docOfMade, drawnIn, prefsLike, whyNoLayer, withMade, type ToPaint } from '../src/lib/paint-made';
import { convPrefsOf, jobOf, type ConvPrefs } from '../src/lib/picconv';

const img = (w: number, h: number, at: (x: number, y: number) => number): Rgba => { const data = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...C64_RGB[at(i % w, Math.floor(i / w))], 255], i * 4); return { width: w, height: h, data }; };
/** (colours that every cell has room for, in blocks of eight pixels) */
const scene = img(320, 200, (x, y) => { const cx = x >> 3, cy = y >> 3; return cy > 18 ? 5 : (cx - 11) ** 2 + (cy - 7) ** 2 < 14 ? 7 : cx > 24 && cx < 30 && cy > 12 ? 2 : 6; }), other = img(320, 200, (x, y) => ((x >> 3) + (y >> 3) & 4 ? 2 : 6));
const KLA = convPrefsOf(null), plain: ConvPrefs = { ...KLA, picture: { ...KLA.picture, format: 'koala', dither: 'none', bg: null } };
const made = (p: ConvPrefs, name = 'scene', i = scene): ToPaint => ({ name, source: `${name}.png`, bytes: new Uint8Array([1, 2, 3, name.length]), made: make(i, jobOf(p, i, null, null)), how: { prefs: p, area: null, move: null, clear: null } });
const ok = <T,>(r: T | { problem: string }): T => { if ('problem' in (r as object)) throw new Error((r as { problem: string }).problem); return r as T; };
const pen = (d: PaintDoc, id = d.layers[0].id): PaintDoc => { const l = d.layers.find(x => x.id === id)!, g = layerGrid(d, l), px = celOf(d, 0, l).px.slice(); for (let i = 0; i < 30; i++) px[g.w * 4 + 4 + i] = 1; return withCel(d, 0, id, { px }); };
const seen = (d: PaintDoc, f = 0) => paintView(d, compile(d, f), {}).a;

describe('what Convert made, in Paint', () => {
  it('as a picture of its own: what the file shows, and the picture it came from', () => {
    const t = made(plain), d = docOfMade(t), l = d.layers[0], g = layerGrid(d, l);
    expect([d.name, d.mode, d.format, d.layers.length, l.made?.name]).toEqual(['scene', 'mc', 'koala', 1, 'scene.png']);
    expect(JSON.parse(l.made!.how).prefs.picture.format).toBe('koala');
    expect([d.frames[0].cels[l.id].px[60 * g.w + 44], d.frames[0].cels[l.id].px[190 * g.w + 3]]).toEqual([7, 5]);
  });
  it('as the first thing in an empty picture it is its layer, with its background; over something else it is a layer more', () => {
    const d = newPaint({ mode: 'mc', name: 'mine' }), a = ok(withMade(d, 'l1', made(plain)));
    expect([a.doc.name, a.doc.layers.map(l => l.name), a.layer, a.doc.bg]).toEqual(['mine', ['scene'], 'l1', docOfMade(made(plain)).bg]);
    const e = pen(a.doc), b = ok(withMade(e, 'l1', made({ ...plain, picture: { ...plain.picture, bg: e.bg } }, 'over', other)));
    expect([b.doc.layers.map(l => l.name), b.layer, b.doc.bg]).toEqual([['scene', 'over'], 'l2', e.bg]);
    expect(b.doc.frames[0].cels.l1).toBe(e.frames[0].cels.l1);
  });
  it('made again it takes the old one\'s place, and nothing else is another', () => {
    const t = made(plain), a = ok(withMade(newPaint({ mode: 'mc', name: 'm' }), 'l1', t)), n = addLayer(a.doc, { name: 'on top', over: 'l1' }), d = { ...pen(n.doc, n.id) };
    const named = { ...d, layers: d.layers.map(l => (l.id === 'l1' ? { ...l, name: 'The sea', visible: false } : l)) }, was = named.layers[0].made!;
    const r = ok(withMade(named, n.id, made({ ...plain, picture: { ...plain.picture, bg: d.bg } }, 'scene', other), was));
    expect(r.doc.layers.map(l => [l.name, l.visible])).toEqual([['The sea', false], ['on top', true]]);
    expect(r.doc.frames[0].cels[n.id]).toBe(d.frames[0].cels[n.id]);
    expect(r.doc.layers[0].made?.how).not.toBe(was.how);
  });
  it('in an animation it is the same in every frame', () => {
    const d = addFrame(pen(newPaint({ mode: 'mc', name: 'm' })), 1, 0, 2), r = ok(withMade(d, 'l1', made({ ...plain, picture: { ...plain.picture, bg: 0 } })));
    expect([r.doc.frames.length, r.doc.layers.find(l => l.id === r.layer)!.still]).toEqual([3, true]);
    expect(seen(r.doc, 2)[95 * 384 + 32 + 88]).toBe(7);
  });
  it('in an animation with nothing in it, its empty layer is the same in every frame then; made again in one that is not, it is in each', () => {
    const d = addFrame(newPaint({ mode: 'mc', name: 'm' }), 1, 0, 2), a = ok(withMade(d, 'l1', made(plain))).doc;
    expect([a.layers.map(l => [l.id, l.still]), seen(a, 2)[95 * 384 + 32 + 88]]).toEqual([[['l1', true]], 7]);
    const loose = setLayer(a, 'l1', { still: false }), b = ok(withMade(loose, 'l1', made(plain, 'scene', other), a.layers[0].made!)).doc;
    expect([b.layers.map(l => [l.name, l.still]), [0, 1, 2].map(f => seen(b, f)[35 * 384 + 32])]).toEqual([[['scene', false]], [6, 6, 6]]);
  });
  it('made again, each layer of sprites has the name and the places of the one it comes in the place of', () => {
    const p: ConvPrefs = { ...plain, picture: { ...plain.picture, border: { ...plain.picture.border, side: true, ends: true } } }, wide = img(384, 272, (x, y) => ((x >> 4) + (y >> 4)) & 1 ? 6 : 14), t = made(p, 'wide', wide);
    const a = ok(withMade(newPaint({ mode: 'mc', name: 'm' }), 'l1', t)).doc, own = a.layers.filter(l => l.sprites), names = new Map(own.map((l, i) => [l.id, `sprites ${i}`]));
    const named = { ...a, layers: a.layers.map(l => ({ ...l, name: names.get(l.id) ?? 'the picture' })) }, last = own[own.length - 1], moved = withCel(named, 0, last.id, { ...celOf(named, 0, last), x: -20, y: -30 });
    const b = ok(withMade(moved, 'l1', t, last.made!)).doc, now = b.layers.filter(l => l.sprites);
    expect(own.length).toBeGreaterThan(1);
    expect(b.layers.map(l => l.name)).toEqual(moved.layers.map(l => l.name));
    expect(now.map(l => { const c = b.frames[0].cels[l.id]; return [c.x, c.y]; })).toEqual(own.map(l => (l === last ? [-20, -30] : [undefined, undefined])));
  });
  it('sprites over the border come as layers that lie where they were made for', () => {
    const p: ConvPrefs = { ...plain, picture: { ...plain.picture, border: { ...plain.picture.border, side: true, ends: true } } }, wide = img(384, 272, (x, y) => ((x >> 4) + (y >> 4)) & 1 ? 6 : 14), t = made(p, 'wide', wide);
    const own = docOfMade(t), r = ok(withMade(pen(newPaint({ mode: 'mc', name: 'm' })), 'l1', t));
    expect([own.side, own.ends, own.layers.length > 2]).toEqual([true, true, true]);
    expect([r.doc.side, r.doc.ends, r.doc.layers.filter(l => l.sprites).map(l => [l.sprites!.x, l.sprites!.y])]).toEqual([true, true, own.layers.filter(l => l.sprites).map(l => [l.sprites!.x, l.sprites!.y])]);
  });
});
describe('what can be a layer', () => {
  const d = pen({ ...newPaint({ mode: 'mc', name: 'Town' }), bg: 6 });
  it('has the mode and the shared colours of the picture, and the settings made like it do', () => {
    expect(whyNoLayer({ ...plain, picture: { ...plain.picture, format: 'art' } }, d)).toMatch(/Town is Multicolour/);
    expect(whyNoLayer(plain, d)).toBe('the background of Town is 6, blue');
    for (const mode of ['mc', 'hires', 'fli', 'afli', 'mci', 'mctext', 'text', 'ecm'] as const) {
      const q = pen({ ...newPaint({ mode, name: 'x' }), bg: 6, ext: [2, 7, 5] }), p = prefsLike(plain, q);
      expect([mode, whyNoLayer(p, q)]).toEqual([mode, null]);
    }
    const mat = newPaint({ mode: 'sprites', name: 'mat', cols: 4, rows: 3 }), p = prefsLike(plain, mat);
    expect([p.kind, p.sprites.cols, p.sprites.rows, whyNoLayer(p, mat)]).toEqual(['sprites', 4, 3, null]);
    expect(whyNoLayer({ ...p, sprites: { ...p.sprites, cols: 5 } }, mat)).toBe('mat has 4 × 3 sprites');
  });
  it('an empty picture takes any background, and so does one whose only drawing it replaces', () => {
    expect(whyNoLayer(plain, newPaint({ mode: 'mc', name: 'e' }))).toBeNull();
    const a = ok(withMade(newPaint({ mode: 'mc', name: 'm' }), 'l1', made(plain))).doc;
    expect([drawnIn(a), drawnIn(a, a.layers[0].made!), whyNoLayer(plain, a, a.layers[0].made!)]).toEqual([true, false, null]);
    expect(prefsLike({ ...plain, picture: { ...plain.picture, bg: 3 } }, newPaint({ mode: 'mc', name: 'e' })).picture.bg).toBeNull();
  });
  it('another size or mode is said, and leaves the picture as it is', () => {
    expect(withMade(pen(newPaint({ mode: 'hires', name: 'h' })), 'l1', made(plain))).toMatchObject({ problem: expect.stringMatching(/another mode \(Multicolour\)/) });
    expect(withMade(newPaint({ mode: 'sprites', name: 'mat', cols: 2, rows: 2 }), 'l1', made({ ...plain, kind: 'sprites', sprites: { ...plain.sprites, cols: 4, rows: 2 } }))).toHaveProperty('problem');
  });
  it('the frames of one have the first one\'s shared colours', () => {
    const first = docOfMade(made(plain));
    expect(alike(plain, first).picture.bg).toBe(first.bg);
    expect(alike(plain, null)).toBe(plain);
    expect(alike({ ...plain, kind: 'sprites' }, null).sprites.byRow).toBe(false);
  });
});
