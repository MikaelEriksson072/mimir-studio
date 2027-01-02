/* Paint's tools (spec 10.12): lines, shapes and fills, selections, brushes, animation, palettes and its files. */
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import * as core from '../src';
import * as paint from '../src/paint';
import {
  addFrame, brushFrame, builtBrushes, C64_RGB, chance, clearSel, clipRound, convColors, curvePoints, dabPicture, dabTip, effectFrames, ellipsePixels, flipPiece, floodMask, frameAt, gradientAt, gradientStroke, growSel, hexColour, inkAt, inksOf, INK1, invertSel, isConvPalette, joinSel, layerGrid,
  liftPiece, linePixels, mirrored, moveFrames, movePiece, newPaint, NONE, NO_SYMMETRY, ownPalette, PAINT_EFFECTS, PALETTE_FORMATS, PALETTE_TONE, paletteFrom, paletteId, paintBytes, paintGif, paintOfSprites, paintPng, paintSheet, pixelPerfect, playOrder, polygonPixels, putPiece, rampOf, readPaint, readPalette, rectPixels, rectSel,
  removeFrames, selEdges, selOn, shapeSel, straightened, Stroke, strokeCel, tidyBrush, tidyPaint, tipOf, tonedPalette, turnPiece, tweenPiece, tweenSprites, ultimatePaletteFile, UNTOUCHED, wayFrame, withCel, writePaint, writePalette, type Grid, type Ink, type PaintDoc, type Point,
} from '../src';
import { inflate, zlibInflate } from '../src/c64/inflate';
import { zlibDeflate } from '../src/c64/png';

const G: Grid = { w: 40, h: 30, pw: 1, ph: 1, x: 0, y: 0 };
const set = (f: (plot: (x: number, y: number) => void) => void): Set<string> => { const s = new Set<string>(); f((x, y) => s.add(`${x},${y}`)); return s; };
const picture = (w: number, s: Set<string>, h: number) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (s.has(`${x},${y}`) ? '#' : '.')).join(''));

it('nothing of Paint\'s is hidden behind something else of the core\'s with the same name', () => {
  for (const k of Object.keys(paint)) expect((core as Record<string, unknown>)[k], k).toBe((paint as Record<string, unknown>)[k]);
});

describe('shapes', () => {
  it('lines go from end to end without holes', () => {
    for (const [a, b, c, d] of [[0, 0, 9, 3], [9, 3, 0, 0], [2, 9, 2, 1], [5, 5, 5, 5], [0, 7, 7, 0]]) { const at: Point[] = []; linePixels(a, b, c, d, (x, y) => at.push([x, y])); expect(at[0]).toEqual([a, b]); expect(at[at.length - 1]).toEqual([c, d]); expect(at.length).toBe(Math.max(Math.abs(c - a), Math.abs(d - b)) + 1); for (let i = 1; i < at.length; i++) expect(Math.max(Math.abs(at[i][0] - at[i - 1][0]), Math.abs(at[i][1] - at[i - 1][1]))).toBe(1); }
  });
  it('ellipses are the same on both sides, and their edge goes all the way round', () => {
    for (const [w, h] of [[9, 9], [10, 7], [3, 3], [1, 5], [24, 11], [2, 2], [17, 4]]) {
      const edge = set(p => ellipsePixels(2, 2, 1 + w, 1 + h, false, p)), all = set(p => ellipsePixels(2, 2, 1 + w, 1 + h, true, p));
      for (const k of all) { const [x, y] = k.split(',').map(Number); expect(all.has(`${3 + w - x},${y}`)).toBe(true); expect(all.has(`${x},${3 + h - y}`)).toBe(true); }
      for (const k of edge) expect(all.has(k)).toBe(true);
      // (what is inside is not reached from outside: the edge has no holes)
      const px = new Uint8Array(40 * 30); for (const k of edge) { const [x, y] = k.split(',').map(Number); px[y * 40 + x] = 1; }
      const out = floodMask(40, 30, px, null, 0, 0);
      for (const k of all) { const [x, y] = k.split(',').map(Number); expect(out[y * 40 + x], `${w}x${h} ${k}`).toBe(0); }
      expect(Math.max(...[...all].map(k => +k.split(',')[0]))).toBe(1 + w); expect(Math.max(...[...all].map(k => +k.split(',')[1]))).toBe(1 + h);
    }
    expect(picture(9, set(p => ellipsePixels(0, 0, 8, 8, false, p)), 9)).toEqual(['..#####..', '.#.....#.', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '.#.....#.', '..#####..']);
  });
  it('rectangles, with round corners too, and shapes of corners', () => {
    expect(set(p => rectPixels(5, 4, 1, 1, false, p)).size).toBe(14); expect(set(p => rectPixels(1, 1, 5, 4, true, p)).size).toBe(20);
    const r = set(p => rectPixels(0, 0, 11, 9, true, p, 3)); expect(r.has('0,0')).toBe(false); expect(r.has('0,5')).toBe(true); expect(r.has('5,0')).toBe(true);
    const t = set(p => polygonPixels([[0, 0], [10, 0], [0, 10]], true, p)); expect(t.has('2,2')).toBe(true); expect(t.has('9,9')).toBe(false); expect(t.has('10,0')).toBe(true);
  });
  it('a curve begins and ends where it should', () => { const c = curvePoints([0, 0], [10, 0], [10, 20], [20, 20]); expect(c[0]).toEqual([0, 0]); expect(c[c.length - 1]).toEqual([20, 20]); });
  it('a path without corners, and lines held straight', () => {
    expect(pixelPerfect([[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]])).toEqual([[0, 0], [1, 1], [2, 2]]);
    expect(pixelPerfect([[0, 0], [1, 0], [2, 0], [3, 0]])).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    expect(straightened(0, 0, 10, 1)).toEqual([10, 0]); expect(straightened(0, 0, 10, 9)).toEqual([10, 10]); expect(straightened(0, 0, 10, 4)).toEqual([9, 3]); expect(straightened(0, 0, 10, 5)).toEqual([10, 5]); expect(straightened(0, 0, -3, 20)).toEqual([0, 20]);
  });
  it('a tip is as large as it says, on pixels two wide too', () => {
    for (const n of [1, 2, 3, 4, 7, 16]) { const t = tipOf('round', n, G); expect([t.w, t.h]).toEqual([n, n]); expect(t.on[t.oy * t.w + t.ox]).toBe(1); const w = tipOf('round', n, { pw: 2, ph: 1 }); expect([w.w, w.h]).toEqual([Math.max(1, Math.round(n / 2)), n]); }
    expect([...tipOf('round', 3, G).on]).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0]);
  });
  it('a fill goes as far as the colour, and not through a corner unless it may', () => {
    const px = new Uint8Array(25); for (const i of [2, 6, 8, 10, 14]) px[i] = 1;
    const a = floodMask(5, 5, px, null, 0, 0), b = floodMask(5, 5, px, null, 0, 0, { corners: true });
    expect([...a].reduce((n, v) => n + v, 0)).toBe(3); expect([...b].reduce((n, v) => n + v, 0)).toBe(20);
    expect([...floodMask(5, 5, px, null, 2, 0, { all: true })].reduce((n, v) => n + v, 0)).toBe(5);
  });
});

describe('a stroke', () => {
  const cel = { px: new Uint8Array(G.w * G.h).fill(NONE) };
  it('is put on the layer where it may be', () => {
    const s = new Stroke(G, false), ink = inkAt({ a: 5, b: null, share: 0.5, pattern: 'bayer4' }, false);
    dabTip(s, tipOf('square', 4, G), 10, 10, ink);
    const c = strokeCel(cel, s); expect([...c.px].filter(v => v === 5).length).toBe(16); expect(cel.px.every(v => v === NONE)).toBe(true);
    expect(strokeCel(cel, s, { lock: true })).toBe(cel); expect([...strokeCel(c, s, { under: true }).px]).toEqual([...c.px]);
    const sel = new Uint8Array(G.w * G.h); sel[10 * 40 + 10] = 1; expect([...strokeCel(cel, s, { sel }).px].filter(v => v === 5).length).toBe(1);
    s.clear(); expect(s.empty).toBe(true); expect(s.a.every(v => v === UNTOUCHED)).toBe(true);
  });
  it('an ink of two colours has as much of each as it says', () => {
    const count = (k: Ink) => { const f = inkAt(k, false); let n = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (f(x, y, 0) === 7) n++; return n; };
    expect(count({ a: 2, b: 7, share: 0.25, pattern: 'bayer8' })).toBe(16); expect(count({ a: 2, b: 7, share: 0.5, pattern: 'bayer4' })).toBe(32); expect(count({ a: 2, b: 7, share: 0.5, pattern: 'checker' })).toBe(32);
    const f = inkAt({ a: 2, b: 7, share: 0.5, pattern: 'fields' }, true); expect([f(3, 3, 0), f(3, 3, 1)]).toEqual([2, 7]);
  });
  it('a gradient goes from the first colour to the last', () => {
    const s = new Stroke(G, false); gradientStroke(s, null, gradientAt('linear', [3, 0], [37, 0]), [0, 11, 12, 15, 1], 'bayer4');
    expect(s.a[0]).toBe(0); expect(s.a[39]).toBe(1); const row = [...s.a.slice(0, 40)]; expect(new Set(row).size).toBe(5);
    const two = new Stroke(G, true); gradientStroke(two, null, gradientAt('linear', [0, 0], [40, 0]), [0, 1], 'none'); expect([two.a[0], two.b![0], two.a[20], two.b![20], two.a[39], two.b![39]]).toEqual([0, 0, 0, 1, 1, 1]);
    for (const k of ['radial', 'angle', 'diamond', 'mirror'] as const) { const g = gradientAt(k, [20, 15], [30, 15]); expect(g(20, 15)).toBe(0); for (let x = 0; x < 40; x += 3) { expect(g(x, 9)).toBeGreaterThanOrEqual(0); expect(g(x, 9)).toBeLessThanOrEqual(1); } }
  });
  it('mirrors', () => { expect(mirrored(NO_SYMMETRY, 10, 20).length).toBe(1); expect(mirrored({ x: true, y: true, turns: 1, cx: 100, cy: 50 }, 10, 20).map(p => [p.x, p.y])).toEqual([[10, 20], [10, 80], [190, 20], [190, 80]]); expect(mirrored({ x: false, y: false, turns: 4, cx: 0, cy: 0 }, 10, 0).map(p => [Math.round(p.x) + 0, Math.round(p.y) + 0])).toEqual([[10, 0], [0, 10], [-10, 0], [0, -10]]); });
});

describe('selections', () => {
  it('are joined, turned inside out, and made larger', () => {
    const a = rectSel(0, 0, 10, 10)!, b = rectSel(5, 5, 10, 10)!, n = (s: ReturnType<typeof joinSel>) => s?.on.reduce((x, v) => x + v, 0) ?? 0;
    expect([n(joinSel(a, b, 'add')), n(joinSel(a, b, 'less')), n(joinSel(a, b, 'both')), n(joinSel(a, a, 'less'))]).toEqual([175, 75, 25, 0]);
    expect(n(invertSel(a, { x: 0, y: 0, w: 20, h: 10 }))).toBe(100); expect(n(growSel(a, 1))).toBe(140); expect(n(growSel(a, -2))).toBe(36); expect(growSel(a, -5)).toBeNull();
    expect(selEdges(a).sort()).toEqual([[0, 0, 0, 10], [0, 0, 10, 0], [0, 10, 10, 10], [10, 0, 10, 10]]);
    const w: Grid = { w: 20, h: 20, pw: 2, ph: 1, x: 0, y: 0 }, s = shapeSel(w, 'rect', [[2, 3], [4, 5]])!; expect([s.x, s.y, s.w, s.h]).toEqual([4, 3, 6, 3]); expect(selOn(s, w)!.reduce((x, v) => x + v, 0)).toBe(9);
  });
  it('what is cut out and put back is as it was; turned four times, too', () => {
    const r = chance(2), cel = { px: Uint8Array.from({ length: G.w * G.h }, () => (r() > 0.4 ? Math.floor(r() * 16) : NONE)) }, s = rectSel(5, 6, 12, 9)!, p = liftPiece(cel, G, s)!;
    expect([...putPiece(clearSel(cel, G, s), G, p).px]).toEqual([...cel.px]);
    let t = p; for (let i = 0; i < 4; i++) t = turnPiece(t, { sx: 1, sy: 1, turn: Math.PI / 2, slant: 0 }); expect([...t.px]).toEqual([...p.px]); expect([t.g.w, t.g.h]).toEqual([p.g.w, p.g.h]);
    expect([...flipPiece(flipPiece(p, true), true).px]).toEqual([...p.px]);
    const big = turnPiece(p, { sx: 2, sy: 2, turn: 0, slant: 0 }); expect([big.g.w, big.g.h]).toEqual([p.g.w * 2, p.g.h * 2]); expect(big.px[3 * big.g.w + 5]).toBe(p.px[1 * p.g.w + 2]);
    expect(movePiece(p, 3, -2).g).toMatchObject({ x: p.g.x + 3, y: p.g.y - 2 });
  });
});

describe('brushes', () => {
  it('Mimir\'s own have something in every picture, and go round without a jump in any number of frames', () => {
    expect(builtBrushes().length).toBeGreaterThan(15);
    for (const b of builtBrushes()) { expect(b.frames.every(f => f.length === b.w * b.h)).toBe(true); expect(b.frames.filter(f => f.some(v => v !== NONE)).length, b.name).toBeGreaterThanOrEqual(b.frames.length - 1); }
    for (const [n, len] of [[8, 8], [8, 16], [8, 6], [12, 8], [6, 50]]) { const seen = Array.from({ length: len }, (_, k) => brushFrame(n, k, len)); expect(seen[0]).toBe(0); expect(brushFrame(n, len, len)).toBe(0); for (let i = 1; i < len; i++) { const step = (seen[i] - seen[i - 1] + n) % n; expect(step).toBeLessThanOrEqual(Math.ceil(n / len) + 1); } }
    expect([wayFrame(8, 1, 0), wayFrame(8, 0, 1), wayFrame(8, -1, 0), wayFrame(8, 0, -1), wayFrame(4, -1, 0)]).toEqual([0, 2, 4, 6, 2]);
  });
  it('Mimir\'s have a colour of their own, which one that is copied keeps', () => {
    expect(builtBrushes().every(b => Number.isInteger(b.ink) && b.ink! >= 0 && b.ink! < 16)).toBe(true);
    const fire = builtBrushes()[0]; expect(tidyBrush({ ...fire, id: 'u:1' })!.ink).toBe(8); expect(tidyBrush({ ...fire, ink: 99 })).not.toHaveProperty('ink'); expect(tidyBrush({ ...fire, ink: undefined })).not.toHaveProperty('ink');
  });
  it('are drawn in the colour that is chosen and its shades', () => {
    const t = inksOf('pepto', 6, 1); expect([t[3], t[INK1], t[17], t[18], t[20]]).toEqual([3, 6, 1, 14, 0]);
    const s = new Stroke(G, false); dabPicture(s, 2, 2, Uint8Array.of(INK1, NONE, 3, INK1), 10, 10, t); expect([s.a[9 * 40 + 9], s.a[9 * 40 + 10], s.a[10 * 40 + 9], s.a[10 * 40 + 10]]).toEqual([6, UNTOUCHED, 3, 6]);
  });
});

describe('animation', () => {
  const four = (): PaintDoc => { let d = newPaint({ mode: 'mc' }); for (let i = 1; i < 4; i++) d = addFrame(d, i, null); return { ...d, frames: d.frames.map((f, i) => ({ ...f, ticks: i + 1, cels: { l1: { px: new Uint8Array(32000).fill(NONE).map((v, k) => (k === i ? i + 1 : v)) } } })), clips: [{ name: 'a', from: 1, to: 2, way: 'loop' }] }; };
  it('frames are put in, taken out and moved, and the clips with them', () => {
    const d = four(); expect(addFrame(d, 1, 0).clips[0]).toMatchObject({ from: 2, to: 3 }); expect(addFrame(d, 2, 0).clips[0]).toMatchObject({ from: 1, to: 3 }); expect(removeFrames(d, 1, 1).clips[0]).toMatchObject({ from: 1, to: 1 }); expect(removeFrames(d, 1, 2).clips).toEqual([]);
    expect(moveFrames(d, 0, 0, 4).frames.map(f => f.ticks)).toEqual([2, 3, 4, 1]); expect(moveFrames(d, 2, 3, 0).frames.map(f => f.ticks)).toEqual([3, 4, 1, 2]); expect(removeFrames(d, 0, 3)).toBe(d);
  });
  it('each is shown as long as it says', () => {
    const d = four(), o = playOrder(d, null); expect(Array.from({ length: 11 }, (_, t) => frameAt(d, o.frames, t, true))).toEqual([0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 0]); expect(frameAt(d, o.frames, 99, false)).toBe(3);
    expect(clipRound({ from: 1, to: 4, way: 'pingpong' })).toEqual([1, 2, 3, 4, 3, 2]); expect(clipRound({ from: 1, to: 3, way: 'back' })).toEqual([3, 2, 1]);
  });
  it('something moved over the frames, and sprites', () => {
    const d = four(), a = withCel(d, 0, 'l1', { px: new Uint8Array(32000).fill(NONE).map((v, k) => (k === 10 * 160 + 10 ? 7 : v)) }), m = tweenPiece(a, 'l1', 0, 3, rectSel(20, 10, 2, 1), { dx: 12, dy: 3, ease: 'even' });
    m.frames.forEach((f, i) => expect(f.cels.l1.px[(10 + i) * 160 + 10 + 2 * i], `${i}`).toBe(7)); expect(m.frames[3].cels.l1.px[10 * 160 + 10]).toBe(NONE);
    const s = core.addLayer(d, { sprites: { x: 0, y: 0, cols: 1, rows: 1 } }), px = new Uint8Array(504).fill(1), e = withCel(withCel(s.doc, 0, s.id, { px, x: 0, y: 0 }), 3, s.id, { px, x: 30, y: -9 }), t = tweenSprites(e, s.id, 0, 3, 'even'); expect(t.frames.map(f => [f.cels[s.id].x, f.cels[s.id].y])).toEqual([[0, 0], [10, -3], [20, -6], [30, -9]]);
  });
  it('every effect makes a layer for each frame, of as many pixels', () => {
    const r = chance(1), d = { ...four(), frames: four().frames.map(f => ({ ...f, cels: { l1: { px: Uint8Array.from({ length: 32000 }, (_, i) => ((i % 160) < 40 && i < 160 * 40 ? Math.floor(r() * 16) : NONE)) } } })) };
    for (const e of PAINT_EFFECTS) { const o = { amount: e.amount?.start ?? 1, dx: 1, dy: 0, rounds: 1, colours: [2, 8, 7], ease: 'even' as const }, x = effectFrames(d, 'l1', 0, 3, e.value, o); for (const f of x.frames) { expect(f.cels.l1.px.length).toBe(32000); expect(f.cels.l1.px.every(v => v < 16 || v === NONE), e.value).toBe(true); } }
    const roll = effectFrames({ ...d, frames: [0, 1, 2, 3].map(() => d.frames[0]) }, 'l1', 0, 3, 'roll', { amount: 1, dx: 1, dy: 0, rounds: 1, colours: [], ease: 'even' }); expect(roll.frames[2].cels.l1.px[80]).toBe(d.frames[0].cels.l1.px[0]);
    const cyc = effectFrames({ ...d, frames: [0, 1, 2].map(() => d.frames[0]) }, 'l1', 0, 2, 'cycle', { amount: 1, dx: 0, dy: 0, rounds: 1, colours: [2, 8, 7], ease: 'even' }), at = d.frames[0].cels.l1.px.indexOf(2); expect(cyc.frames.map(f => f.cels.l1.px[at])).toEqual([2, 8, 7]);
  });
});

describe('palettes', () => {
  const own = C64_RGB.map(([r, g, b]) => [255 - r, g, (b + 40) & 255] as const);
  it('are read as they were written, in every format', () => {
    for (const f of PALETTE_FORMATS) { const p = readPalette(`My own.${f.value}`, writePalette({ name: 'My own', rgb: own }, f.value)); if ('problem' in p) throw new Error(`${f.value}: ${p.problem}`); expect(p.rgb.map(c => [...c])).toEqual(own.map(c => [...c])); expect(p.name).toBe('My own'); }
  });
  it('VICE\'s own, with a fourth number and notes, and what is none', () => {
    const t = (s: string) => new TextEncoder().encode(s), rows = own.map(c => c.map(v => v.toString(16)).join(' ') + ' e # note').join('\r\n'), p = readPalette('a.vpl', t(`# VICE\r\n\r\n${rows}\r\n`)); expect('rgb' in p && p.rgb[3]).toEqual(own[3]);
    expect(readPalette('a.vpl', t('00 00 00\n'))).toMatchObject({ problem: 'it has 1 colour, and a C64 has 16' }); expect(readPalette('a.txt', t('hello'))).toHaveProperty('problem'); expect(readPalette('a.act', new Uint8Array(5))).toHaveProperty('problem');
    const vpl = new TextDecoder().decode(writePalette({ name: 'x', rgb: own }, 'vpl')).split('\n').filter(l => l && !l.startsWith('#')); expect(vpl.length).toBe(16); for (const l of vpl) expect(l).toMatch(/^[0-9A-F]{2} [0-9A-F]{2} [0-9A-F]{2}$/);
  });
  it('one of the user\'s own is a name that the converter knows', () => {
    const k = ownPalette(own); expect(isConvPalette(k)).toBe(true); expect(convColors(k).map(c => [...c])).toEqual(own.map(c => [...c])); expect(paletteId({ name: '', rgb: C64_RGB })).toBe('pepto'); expect(isConvPalette('#12')).toBe(false); expect(convColors('#12')).toBe(C64_RGB); expect(isConvPalette('toString')).toBe(false);
    expect(hexColour('#fa0')).toEqual([255, 170, 0]); expect(hexColour('12')).toBeNull();
    for (let c = 0; c < 16; c++) for (const p of ['pepto', k] as const) { const r = rampOf(p, c); expect(r).toContain(c); expect(new Set(r).size).toBe(r.length); }
  });
  it('is changed as a whole, or made for a picture', () => {
    expect(tonedPalette(C64_RGB, PALETTE_TONE).every((c, i) => c.every((v, k) => Math.abs(v - C64_RGB[i][k]) < 2))).toBe(true); expect(tonedPalette(C64_RGB, { ...PALETTE_TONE, saturation: -1 }).every(c => Math.max(...c) - Math.min(...c) < 3)).toBe(true);
    const data = new Uint8ClampedArray(64 * 64 * 4); for (let i = 0; i < 4096; i++) { const k = (i % 64) >> 2; data.set([k * 17, 255 - k * 9, k * 3, 255], i * 4); } const p = paletteFrom({ width: 64, height: 64, data }); expect(p.length).toBe(16); expect(new Set(p.map(c => c.join())).size).toBe(16); for (const c of p) expect(Array.from({ length: 16 }, (_, k) => [k * 17, 255 - k * 9, k * 3].join())).toContain(c.join());
  });
  it('a name the Ultimate takes', () => { expect(ultimatePaletteFile('Mina färger №1')).toBe('mina_farger_no1.vpl'); expect(ultimatePaletteFile('..')).toBe('palette.vpl'); expect(ultimatePaletteFile('x'.repeat(99)).length).toBe(30); });
});

describe('files', () => {
  it('what zlib packs is unpacked, and what is broken is not', () => {
    const r = chance(6), some = [new Uint8Array(0), new Uint8Array(70000).fill(7), Uint8Array.from({ length: 5000 }, () => Math.floor(r() * 256)), Uint8Array.from({ length: 30000 }, (_, i) => (i * i) >> 7)];
    for (const b of some) { for (const level of [0, 1, 6, 9]) expect(Buffer.compare(inflate(zlib.deflateRawSync(b, { level }), b.length), b)).toBe(0); expect(Buffer.compare(zlibInflate(zlibDeflate(b), b.length), b)).toBe(0); }
    const z = zlibDeflate(some[3]); expect(() => zlibInflate(z.subarray(0, 50), 30000)).toThrow(); expect(() => zlibInflate(z, 29999)).toThrow(); expect(() => zlibInflate(z, 30001)).toThrow();
  });
  const docs = (): PaintDoc[] => {
    const r = chance(77), some = (d: PaintDoc): PaintDoc => ({ ...d, frames: d.frames.map(f => ({ ...f, cels: Object.fromEntries(d.layers.map((l) => { const g = layerGrid(d, l), px = () => Uint8Array.from({ length: g.w * g.h }, () => (r() > 0.5 ? NONE : Math.floor(r() * 16))); return [l.id, { px: px(), ...(d.mode === 'mci' ? { px2: px() } : {}) }]; })) })) });
    return [some(newPaint({ mode: 'mc', name: 'Räv', palette: ownPalette(C64_RGB.map(c => [c[2], c[1], c[0]] as const)) })), some(addFrame(newPaint({ mode: 'mci' }), 1, null)), some(newPaint({ mode: 'text', cols: 12, rows: 7 })), some(newPaint({ mode: 'ecm', sheet: true })), some(newPaint({ mode: 'sprites', cols: 3, rows: 2, hires: 1, multi: 1, tall: true })), some(newPaint({ mode: 'sprites', whole: true, multi: 1 })), some(core.addLayer(newPaint({ mode: 'hires' }), { sprites: { x: -20, y: 190, cols: 2, rows: 1, mc: true, pairs: [1, 2] } }).doc), paintOfSprites(new Uint8Array(640).fill(3), { name: 's', mc: true, apart: true })];
  };
  it('Paint\'s own has all of the document', () => { for (const d of docs()) { const b = writePaint(d), e = readPaint(b); expect(e, d.mode).toEqual(d); expect(Buffer.compare(writePaint(e as PaintDoc), b)).toBe(0); } });
  it('what is not whole is not opened, and nothing of it throws', () => {
    const r = chance(13), d = docs()[6], b = writePaint(d); expect(readPaint(b.subarray(0, 40))).toHaveProperty('problem'); expect(readPaint(new Uint8Array(99))).toHaveProperty('problem'); expect(tidyPaint(null)).toBeNull(); expect(tidyPaint({ mode: 'mc', layers: [], frames: [] })).toBeNull();
    for (let i = 0; i < 150; i++) { const c = b.slice(); for (let k = 0; k < 4; k++) c[9 + Math.floor(r() * (i < 100 ? 900 : c.length - 9))] = Math.floor(r() * 256); const e = readPaint(c); if (!('problem' in e)) { core.compile(e, 0); expect(e.frames.length).toBe(1); } }
    const h = JSON.parse(JSON.stringify({ ...d, layers: d.layers, frames: [] })) as Record<string, unknown>; for (const bad of [{ w: 1e9 }, { layers: [{ id: '../x' }] }, { frames: [{ ticks: 1, cels: { l1: { px: new Uint8Array(3) } } }] }]) expect(tidyPaint({ ...h, frames: [{ ticks: 1, cels: {} }], ...bad }) === null || 'w' in bad).toBe(true);
  });
  /** a GIF's frames, one on the other, as the palette's indexes */
  function readGif(b: Uint8Array): { w: number; h: number; frames: { px: Uint8Array; cs: number }[] } {
    const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8); let at = 13 + 3 * (2 << (b[10] & 7)); const frames: { px: Uint8Array; cs: number }[] = [], now = new Uint8Array(w * h); let cs = 0, clear = -1;
    for (;;) {
      if (b[at] === 0x3b) return { w, h, frames };
      if (b[at] === 0x21) { if (b[at + 1] === 0xf9) { cs = b[at + 4] | (b[at + 5] << 8); clear = b[at + 3] & 1 ? b[at + 6] : -1; } at += 2; while (b[at]) at += b[at] + 1; at++; continue; }
      const x0 = b[at + 1] | (b[at + 2] << 8), y0 = b[at + 3] | (b[at + 4] << 8), fw = b[at + 5] | (b[at + 6] << 8), fh = b[at + 7] | (b[at + 8] << 8), bits = b[at + 10]; at += 11; const data: number[] = []; while (b[at]) { data.push(...b.subarray(at + 1, at + 1 + b[at])); at += b[at] + 1; } at++;
      const out: number[] = [], clr = 1 << bits; let size = bits + 1, acc = 0, n = 0, i = 0, dict: number[][] = [], old: number[] | null = null; const reset = () => { dict = Array.from({ length: clr + 2 }, (_, k) => [k]); size = bits + 1; old = null; }; reset();
      for (;;) { while (n < size) { acc |= data[i++] << n; n += 8; } const c = acc & ((1 << size) - 1); acc >>>= size; n -= size; if (c === clr) { reset(); continue; } if (c === clr + 1) break; const e: number[] = dict[c] ?? [...old!, old![0]]; if (old) { dict.push([...old, e[0]]); if (dict.length === 1 << size && size < 12) size++; } out.push(...e); old = e; }
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { const v = out[y * fw + x]; if (v !== clear) now[(y0 + y) * w + x0 + x] = v; }
      frames.push({ px: now.slice(), cs });
    }
  }
  it('a GIF has the frames as they are seen', () => {
    const r = chance(9); let d = newPaint({ mode: 'sprites', cols: 2, rows: 2, multi: 1, bg: 6 }); for (let i = 1; i < 5; i++) d = addFrame(d, i, null);
    d = { ...d, frames: d.frames.map((f, i) => ({ ...f, ticks: 3 + i, cels: i === 3 ? d.frames[2].cels : { l1: { px: Uint8Array.from({ length: 24 * 42 }, () => (r() > 0.6 ? NONE : [11, 1, 5][Math.floor(r() * 3)])) } } })) };
    const g = readGif(paintGif(d, [0, 1, 2, 3, 4], { scale: 2, border: true, clear: false, loop: true })); expect([g.w, g.h, g.frames.length]).toEqual([96, 84, 5]); expect(g.frames.map(f => f.cs)).toEqual([6, 8, 10, 12, 14]);
    g.frames.forEach((f, k) => { const v = core.paintView(d, core.compile(d, k)); for (let y = 0; y < 84; y++) for (let x = 0; x < 96; x++) expect(f.px[y * 96 + x]).toBe(v.a[(y >> 1) * 48 + (x >> 1)]); });
  });
  it('a PNG of a frame, and of all of them', () => {
    const d = docs()[1], png = Buffer.from(paintPng(d, 0, { scale: 1, border: true, clear: false })), idat = png.indexOf('IDAT'), n = png.readUInt32BE(idat - 4), raw = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + n)), plte = png.indexOf('PLTE') + 4, v = core.paintView(d, core.compile(d, 0)), t = core.mixTable(d.palette);
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24]]).toEqual([384, 272, 8]);
    for (let y = 0; y < 272; y += 9) for (let x = 0; x < 384; x++) { const k = raw[y * 385 + 1 + x], rgb = t[v.a[y * 384 + x] * 16 + v.b![y * 384 + x]]; expect([...png.subarray(plte + k * 3, plte + k * 3 + 3)]).toEqual([rgb & 255, (rgb >> 8) & 255, (rgb >> 16) & 255]); }
    const s = Buffer.from(paintSheet(docs()[7], [0, 1, 2, 3, 4], { scale: 1, border: false, clear: true, across: 3 })); expect([s.readUInt32BE(16), s.readUInt32BE(20)]).toEqual([72, 42]); expect(s.indexOf('tRNS')).toBeGreaterThan(0);
  });
  it('saved and opened again as what a C64 has it as', () => { for (const d of docs()) for (const s of core.paintSaves(d)) { const a = s.id.startsWith('anim') ? core.spriteAnimOf(d, s.id.slice(5) || null) : null; if (a && 'problem' in a) { expect(() => paintBytes(d, 0, s.id), d.mode).toThrow(a.problem); continue; } const b = paintBytes(d, 0, s.id); expect(b.length, `${d.mode} ${s.id}`).toBeGreaterThan(0); if (s.id === 'c64') { const e = core.openPaint(`x.${s.ext}`, b); if ('problem' in e) throw new Error(e.problem); expect(Buffer.compare(paintBytes(e, 0, 'c64'), b)).toBe(0); } } });
});
