/* paint_draw (spec 13.11): what an AI client draws in Paint. Each step draws what it says, where it says and nowhere else; all of
 * a call is made or nothing; and what is wrong is said, all of it. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { celOf, curvePoints, ellipsePixels, layerOf, linePixels, NONE, rectPixels, shaded, type Point } from '../src';
import { PNT_DRAWS } from '../src/mcp-paint-draw';
import { allOf, Easel, env, rows, where } from './helpers/mcp-paint';

const set = (f: (plot: (x: number, y: number) => void) => void): Set<string> => { const s = new Set<string>(); f((x, y) => s.add(`${x},${y}`)); return s; };
const hires = () => new Easel({ mode: 'hires', bg: 0 }), multi = () => new Easel({ mode: 'mc', bg: 0 }), sprites = () => new Easel({ mode: 'sprites', cols: 2, rows: 2, hires: 1, multi: 1 });

describe('pixels', () => {
  it('are drawn as they are written, and "?" and stamp leave what is there', async () => {
    const e = hires();
    await e.draw({ do: 'pixels', x: 8, y: 16, rows: ['12f', '.30', '4.A'] });
    expect(rows(e.doc, { x: 7, y: 15, w: 5, h: 5 })).toEqual(['.....', '.12f.', '..30.', '.4.a.', '.....']);
    await e.draw({ do: 'pixels', x: 8, y: 16, rows: '?6.\n???\n777' });
    expect(rows(e.doc, { x: 8, y: 16, w: 3, h: 3 })).toEqual(['16.', '.30', '777']);
    await e.draw({ do: 'pixels', at: '8,16 20,16', rows: ['.1.'], stamp: true });
    expect(rows(e.doc, { x: 8, y: 16, w: 3, h: 1 })).toEqual(['11.']); expect(rows(e.doc, { x: 20, y: 16, w: 3, h: 1 })).toEqual(['.1.']);
  });
  it('may be numbered and say a colour many times over, and rows that do not fit together are said', async () => {
    const e = hires();
    await e.draw({ do: 'pixels', x: 0, rows: ['90: 3{4}', '91: .{2}5{2}'] });
    expect(rows(e.doc, { x: 0, y: 90, w: 5, h: 2 })).toEqual(['3333.', '..55.']);
    expect(await e.wrong('draw', [{ do: 'pixels', x: 0, rows: ['90: 3333', '92: 3333'] }])).toEqual(['step 1 (pixels): rows: row 2 of the rows is numbered 92, and is 91 when they are counted: there is one too few before it']);
    expect(await e.wrong('draw', [{ do: 'pixels', x: 0, y: 0, rows: ['333', '3333', '333', '33g', '3 3', '3{2'] }])).toEqual([
      'step 1 (pixels): rows: row 4: "g" is no pixel: 0-9 and a-f are colours, "." nothing, "?" as it is', 'step 1 (pixels): rows: row 5: a space is no pixel: "." is one with nothing in it', 'step 1 (pixels): rows: row 6: "{" is not closed: "3{12}" is twelve pixels of colour 3']);
    expect(await e.wrong('draw', [{ do: 'pixels', x: 0, y: 0, rows: ['333', '3333', '333'] }])).toEqual(['step 1 (pixels): rows: row 2 has 4 pixels, and the others have 3']);
    expect((await e.wrong('draw', [{ do: 'pixels', rows: ['3'] }]))[0]).toContain('where do the rows begin?');
  });
  it('are a sprite\'s own from its corner, and nothing goes outside of it', async () => {
    const e = sprites();
    await e.draw([{ do: 'pixels', layer: 'Hires', origin: 'sprite 4', rows: ['1{24}', ...Array.from({ length: 20 }, () => `1${'.'.repeat(22)}1`)] }, { do: 'pixels', layer: 'Multicolour', origin: 'sprite 2', x: 9, y: 19, rows: ['123', '321'] }]);
    expect(rows(e.doc, { layer: 'Hires', x: 23, y: 20, w: 25, h: 3 })).toEqual(['.'.repeat(25), `.${'1'.repeat(24)}`, `.1${'.'.repeat(22)}1`]);
    expect(rows(e.doc, { layer: 'Multicolour', x: 20, y: 18, w: 4, h: 4 })).toEqual(['....', '.123', '.321', '....']);
    expect(await e.wrong('draw', [{ do: 'pixels', layer: 'Multicolour', origin: 'sprite 1', x: 10, rows: ['123'] }])).toEqual(['step 1 (pixels): rows: 3 × 1 pixels from 10,0 do not fit in sprite 1, which has 12 × 21 (its pixels are two wide)']);
    // (how large the cell is, for the one who wrote rows that are too short for it)
    expect((await e.draw({ do: 'pixels', layer: 'Multicolour', origin: 'sprite 1', rows: ['123'] })).lines).toEqual(['pixels: 3 × 1 pixels at 0,0 in sprite 1 (12 × 21) — 3 pixels in "Multicolour"']);
    expect(await e.wrong('draw', [{ do: 'pixels', layer: 'Hires', origin: 'sprite 5', rows: ['1'] }])).toEqual(['step 1 (pixels): origin: there is no sprite 5: "Hires" has 1 to 4, 2 in a row']);
    // (a shape that is larger than the sprite it is counted from is cut at its edge)
    await e.draw({ do: 'rect', layer: 'Hires', origin: 'sprite 1', x: -5, y: -5, w: 60, h: 60, fill: 2 });
    expect(where(e.doc, 2, { layer: 'Hires' }).size).toBe(24 * 21); expect(where(e.doc, 2, { layer: 'Hires' }).has('24,0')).toBe(false);
  });
  it('are a character\'s in a charset, and a cell\'s in a picture', async () => {
    const e = new Easel({ mode: 'text', sheet: true }), cols = e.doc.w / 8;
    await e.draw([{ do: 'pixels', origin: 'char 65', rows: ['.11.', '1..1'] }, { do: 'pixels', origin: `char $${(cols + 2).toString(16)}`, rows: ['3'] }]);
    expect(rows(e.doc, { x: (65 % cols) * 8, y: Math.floor(65 / cols) * 8, w: 4, h: 2 })).toEqual(['.11.', '1..1']); expect(where(e.doc, 3)).toEqual(new Set(['16,8']));
    const m = multi();
    await m.draw({ do: 'pixels', origin: 'cell 3,2', x: 1, y: 7, rows: ['12'] });
    expect(where(m.doc, 1)).toEqual(new Set(['13,23']));
    expect(await m.wrong('draw', ['cell 40,0', 'char 3', 'sprite 1', 'corner'].map(origin => ({ do: 'line', origin, points: '0,0', color: 1 })))).toEqual([
      expect.stringContaining('there is no cell 40,0: "Layer 1" has 40 across and 25 down'), expect.stringContaining('this is no charset'), expect.stringContaining('"Layer 1" has no sprites'), expect.stringContaining('"corner": "screen", "layer"')]);
  });
});

describe('lines and shapes', () => {
  it('are the pixels that Paint\'s own tools draw', async () => {
    const e = hires();
    await e.draw([{ do: 'line', points: '10,20 90,47 60,60', color: 1 }, { do: 'rect', x: 100, y: 20, w: 30, h: 15, color: 2 }, { do: 'ellipse', x: 150, y: 20, w: 31, h: 21, color: 3 }, { do: 'ellipse', cx: 220, cy: 40, r: 12, fill: 4 }, { do: 'rect', x: 10, y: 100, w: 40, h: 30, round: 6, fill: 5 }]);
    expect(where(e.doc, 1)).toEqual(set((p) => { linePixels(10, 20, 90, 47, p); linePixels(90, 47, 60, 60, p); })); expect(where(e.doc, 2)).toEqual(set(p => rectPixels(100, 20, 129, 34, false, p)));
    expect(where(e.doc, 3)).toEqual(set(p => ellipsePixels(150, 20, 180, 40, false, p))); expect(where(e.doc, 4)).toEqual(set(p => ellipsePixels(208, 28, 232, 52, true, p))); expect(where(e.doc, 5)).toEqual(set(p => rectPixels(10, 100, 49, 129, true, p, 6)));
  });
  it('are round on the screen where a pixel is two wide', async () => {
    const e = multi();
    await e.draw({ do: 'ellipse', cx: 100, cy: 100, r: 20, fill: 7 });
    const at = [...where(e.doc, 7)].map(k => k.split(',').map(Number)), xs = at.map(p => p[0]), ys = at.map(p => p[1]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([80, 120]); expect(Math.min(...xs) * 2).toBeGreaterThanOrEqual(79); expect(Math.max(...xs) * 2 + 1).toBeLessThanOrEqual(121); expect((Math.max(...xs) - Math.min(...xs) + 1) * 2).toBeGreaterThanOrEqual(40);
    // (20 and 21 of the screen are the same pixel)
    for (const x of [20, 21]) { const m = multi(); await m.draw({ do: 'line', points: `${x},5`, color: 1 }); expect(where(m.doc, 1)).toEqual(new Set(['10,5'])); }
  });
  it('have an inside and a line of their own, and are turned', async () => {
    const e = hires();
    await e.draw([{ do: 'rect', x: 20, y: 20, w: 20, h: 10, fill: 6, color: 1, size: 3 }, { do: 'rect', x: 100, y: 20, w: 20, h: 10, turn: 90, fill: 2 }, { do: 'polygon', points: '200,20 230,20 215,40', fill: 5, color: 7 }, { do: 'star', cx: 50, cy: 100, r: 20, fill: 8 }, { do: 'arrow', points: '100,100 140,100', color: 3, size: 4 }]);
    // (a thick line is drawn with a round tip, as Paint draws it)
    expect(rows(e.doc, { x: 19, y: 19, w: 4, h: 4 })).toEqual(['.111', '1111', '1111', '1116']);
    const turned = [...where(e.doc, 2)].map(k => k.split(',').map(Number));
    expect([Math.min(...turned.map(p => p[0])), Math.max(...turned.map(p => p[0])), Math.min(...turned.map(p => p[1])), Math.max(...turned.map(p => p[1]))]).toEqual([105, 114, 15, 34]); expect(turned).toHaveLength(200);
    expect(where(e.doc, 7)).toEqual(set((p) => { linePixels(200, 20, 230, 20, p); linePixels(230, 20, 215, 40, p); linePixels(215, 40, 200, 20, p); })); expect(where(e.doc, 5).has('215,30')).toBe(true);
    expect(where(e.doc, 8).has('50,80')).toBe(true); expect(where(e.doc, 8).has('50,100')).toBe(true); expect(where(e.doc, 8).has('32,82')).toBe(false);
    expect(where(e.doc, 3).has('140,100')).toBe(true); expect(where(e.doc, 3).has('102,100')).toBe(true); expect(where(e.doc, 3).has('102,110')).toBe(false);
  });
  it('take paths as in an SVG: lines, curves and arcs, from where they are or from the corner, and with holes', async () => {
    const e = hires(), poly = (...at: Point[]) => set((p) => { for (let i = 1; i < at.length; i++) linePixels(Math.round(at[i - 1][0]), Math.round(at[i - 1][1]), Math.round(at[i][0]), Math.round(at[i][1]), p); });
    await e.draw([{ do: 'path', d: 'M10 10 L40 10 40 30 Z', color: 1 }, { do: 'path', d: 'm60,10 h30 v20 h-30z', color: 2 }, { do: 'path', d: 'M10 60 C20 40 50 40 60 60', color: 3 }, { do: 'path', d: 'M0 0 Q 15-30 30 0 T 60 0', x: 100, y: 60, color: 4 }]);
    expect(where(e.doc, 1)).toEqual(poly([10, 10], [40, 10], [40, 30], [10, 10])); expect(where(e.doc, 2)).toEqual(poly([60, 10], [90, 10], [90, 30], [60, 30], [60, 10])); expect(where(e.doc, 3)).toEqual(poly(...curvePoints([10, 60], [20, 40], [50, 40], [60, 60])));
    const wave = [...where(e.doc, 4)].map(k => k.split(',').map(Number));
    expect([Math.min(...wave.map(p => p[1])), Math.max(...wave.map(p => p[1]))]).toEqual([45, 75]); expect([Math.min(...wave.map(p => p[0])), Math.max(...wave.map(p => p[0]))]).toEqual([100, 160]);
    // two half circles are a circle
    const a = hires(), b = hires();
    await a.draw({ do: 'path', d: 'M30 50 A20 20 0 0 1 70 50 A20 20 0 0 1 30 50 Z', fill: 1 }); await b.draw({ do: 'ellipse', cx: 50, cy: 50, r: 20, fill: 1 });
    const [p, q] = [where(a.doc, 1), where(b.doc, 1)]; expect([...p].filter(k => !q.has(k)).length + [...q].filter(k => !p.has(k)).length).toBeLessThan(40); expect(p.size).toBeGreaterThan(1200);
    const ring = 'M0 0 H40 V40 H0 Z M10 10 H30 V30 H10 Z', c = hires();
    await c.draw([{ do: 'path', d: ring, x: 10, y: 10, fill: 1 }, { do: 'path', d: ring, x: 100, y: 10, fill: 2, holes: true }, { do: 'path', d: ring, x: 200, y: 10, fill: 3, scale: '2,1' }]);
    expect(where(c.doc, 1).size).toBe(41 * 41); expect(where(c.doc, 2).has('120,30')).toBe(false); expect(where(c.doc, 2).has('105,30')).toBe(true); expect(where(c.doc, 3).has('280,50')).toBe(true); expect(where(c.doc, 3).has('281,50')).toBe(false);
    for (const [d, why] of [['10 10 L3 3', 'begins with M'], ['M10 10 L3', 'too few numbers'], ['M10 10 X3 3', 'cannot be read'], ['M1 1 A3 3 0 2 1 9 9', 'too few numbers']] as const) expect((await c.wrong('draw', [{ do: 'path', d, fill: 1 }]))[0], d).toContain(why);
  });
  it('are drawn with dots of two colours, half or a part of each', async () => {
    const e = hires();
    await e.draw([{ do: 'rect', x: 0, y: 0, w: 64, h: 64, fill: '6+14' }, { do: 'rect', x: 64, y: 0, w: 64, h: 64, fill: 'blue + light blue:25' }, { do: 'rect', x: 128, y: 0, w: 64, h: 64, fill: '2+10', pattern: 'checker' }]);
    const n = (c: number, x: number) => [...where(e.doc, c)].filter(k => { const q = Number(k.split(',')[0]); return q >= x && q < x + 64; }).length;
    expect([n(6, 0), n(14, 0)]).toEqual([2048, 2048]); expect([n(6, 64), n(14, 64)]).toEqual([3072, 1024]); expect(rows(e.doc, { x: 128, y: 0, w: 4, h: 2 }).map(r => [...new Set(r)].length)).toEqual([2, 2]);
    expect(await e.wrong('draw', [{ do: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '6+14:120' }, { do: 'rect', x: 0, y: 0, w: 1, h: 1, fill: '6+mauve' }])).toEqual(['step 1 (rect): fill: 120 % of a colour: 0 to 100', expect.stringContaining('step 2 (rect): fill: "mauve" is no colour: 0 to 15, a name (black, white')]);
  });
});

describe('fills', () => {
  it('fill the area of one colour, over corners when that is said, everywhere, and as it is seen', async () => {
    const e = hires();
    await e.draw([{ do: 'rect', x: 10, y: 10, w: 20, h: 20, color: 1 }, { do: 'flood', x: 15, y: 15, color: 5 }]);
    expect(where(e.doc, 5).size).toBe(18 * 18);
    const d = hires();
    await d.draw([{ do: 'line', points: '0,20 20,0', color: 1 }, { do: 'flood', x: 2, y: 2, color: 5 }]);
    expect(where(d.doc, 5).size).toBe((20 * 21) / 2);
    await d.draw([{ do: 'clear', on: 5 }, { do: 'flood', x: 2, y: 2, color: 7, diagonal: true }]); expect(where(d.doc, 7).size).toBe(64000 - 21); expect(where(d.doc, 5).size).toBe(0);
    await d.draw({ do: 'flood', x: 300, y: 190, color: 3, within: '100,100,10,10' }); expect(where(d.doc, 3).size).toBe(0);
    await d.draw({ do: 'flood', x: 105, y: 105, color: 3, within: '100,100,10,10' }); expect(where(d.doc, 3).size).toBe(100);
    await d.draw({ do: 'flood', x: 1, y: 1, color: 4, all: true }); expect(where(d.doc, 4).size).toBe(64000 - 21 - 100);
    // (what is seen: of the layer behind it too)
    await e.edit({ do: 'add_layer', name: 'Over' }); await e.draw({ do: 'flood', layer: 'Over', x: 15, y: 15, color: 8, seen: true }); expect(where(e.doc, 8, { layer: 'Over' }).size).toBe(18 * 18);
  });
  it('run from one colour into another, through the shades between them', async () => {
    const e = hires();
    await e.draw({ do: 'gradient', points: '0,0 0,199', colors: '0 1', shades: true });
    const row = (y: number) => [...new Set(rows(e.doc, { y, h: 1 })[0])].sort().join('');
    expect(row(0)).toBe('0'); expect(row(199)).toBe('1'); expect(new Set(rows(e.doc).join('')).size).toBeGreaterThan(3);
    await e.draw({ do: 'gradient', points: '100,0 200,0', colors: 'red, yellow', pattern: 'none', within: '0,50,320,10' });
    expect(rows(e.doc, { y: 52, h: 1 })[0]).toBe('2'.repeat(151) + '7'.repeat(169)); expect(rows(e.doc, { y: 60, h: 1 })[0]).not.toContain('7');
    await e.draw([{ do: 'rect', x: 100, y: 100, w: 20, h: 20, fill: 3 }, { do: 'gradient', points: '100,0 120,0', colors: '5 13', flood: '110,110' }]);
    expect(where(e.doc, 3).size).toBe(0); expect(rows(e.doc, { x: 100, y: 110, w: 20, h: 1 })[0]).toMatch(/^5.*d$/);
  });
  it('a brush\'s picture over and over', async () => {
    const e = hires();
    await e.draw({ do: 'flood', x: 0, y: 0, brush: 'Bricks' });
    const r = rows(e.doc, { w: 64, h: 64 }).join('');
    expect(new Set(r).size).toBeGreaterThan(1);
  });
});

describe('text and brushes', () => {
  it('a text has its corner where it is said, in each place, and as large as it is asked for', async () => {
    const e = hires();
    const p = await e.draw([{ do: 'text', text: 'A B', x: 10, y: 20, color: 1 }, { do: 'text', text: 'A\nB', at: '100,20 200,20', color: 2, size: 16 }]);
    expect(p.lines).toEqual([expect.stringContaining('text: "A B" at 10,20, 24 × 8 of the screen\'s pixels, in 1 white'), expect.stringContaining('16 × 32 of the screen\'s pixels, in 2 red')]);
    expect(rows(e.doc, { x: 9, y: 19, w: 26, h: 2 })).toEqual(['.'.repeat(26), `.${'1'.repeat(6)}${'.'.repeat(10)}${'1'.repeat(6)}${'.'.repeat(3)}`]);
    expect(where(e.doc, 2).size).toBe(2 * 2 * 12 * 14); expect(where(e.doc, 2).has('100,36')).toBe(true);
    expect(await e.wrong('draw', [{ do: 'text', text: ' ', x: 1, y: 1, color: 1 }, { do: 'text', text: 'A', x: 1, y: 1, color: 1, font: 'Comic' }, { do: 'text', text: 'A'.repeat(401), x: 1, y: 1, color: 1 }])).toEqual(['step 1 (text): text: it is empty', 'step 2 (text): font: there is no font "Comic" here: c64, c64low, Silkscreen', 'step 3 (text): text: 401 characters: 400 at most']);
  });
  it('a stroke of a brush is the same each time, and another with another seed', async () => {
    const of = async (seed?: number) => { const e = multi(); await e.draw({ do: 'brush', brush: 'grass', points: '20,100 200,100', ...(seed ? { seed } : {}) }); return rows(e.doc).join('\n'); };
    const a = await of(); expect(await of()).toBe(a); expect(await of(7)).not.toBe(a); expect(/[0-9a-f]/.test(a)).toBe(true);
    const e = multi(), plain = { do: 'stamp', brush: 'Clouds', x: 100, y: 50 };
    await e.draw(plain); const before = rows(e.doc); await e.draw({ ...plain, nth: 1 }); expect(rows(e.doc)).toEqual(before);
    expect((await e.wrong('draw', [{ do: 'stamp', brush: 'Dragon', x: 1, y: 1 }, { do: 'brush', points: '1,1' }])).map(t => t.slice(0, 52))).toEqual(['step 1 (stamp): brush: "Dragon" is no brush: they are', 'step 2 (brush): brush: which one? "Fire", "Smoke", "'].map(t => t.slice(0, 52)));
  });
  it('an animated brush moves over the frames, and along takes it on its way', async () => {
    const e = multi();
    await e.edit({ do: 'add_frames', count: 3 });
    await e.draw({ do: 'brush', brush: 'Fire', points: '100,100', frames: 'all' });
    expect(new Set([0, 1, 2, 3].map(frame => rows(e.doc, { frame }).join(''))).size).toBeGreaterThan(1);
    const s = hires();
    await s.edit({ do: 'add_frames', count: 3 });
    await s.draw({ do: 'brush', brush: 'Star', points: '30,50 270,50', along: true, frames: 'all' }).catch(async () => s.draw({ do: 'brush', brush: 'Fire', points: '30,50 270,50', along: true, frames: 'all' }));
    const mid = [0, 1, 2, 3].map(frame => { const at = rows(s.doc, { frame }).flatMap(r => [...r].flatMap((c, x) => (c === '.' ? [] : [x]))); return at.reduce((p, q) => p + q, 0) / at.length; });
    [30, 110, 190, 270].forEach((x, i) => expect(Math.abs(mid[i] - x)).toBeLessThan(12));
  });
  it('dots of a spray lie within its reach', async () => {
    const e = hires();
    await e.draw({ do: 'spray', points: '100,100', r: 12, color: 1, dots: 300 });
    const at = [...where(e.doc, 1)].map(k => k.split(',').map(Number));
    expect(at.length).toBeGreaterThan(150); for (const [x, y] of at) expect(Math.hypot(x - 100, y - 100)).toBeLessThan(13.5);
  });
});

describe('what is there made another', () => {
  it('lighter and darker by the palette\'s shades, recoloured all at once, pulled along and taken away', async () => {
    const e = hires();
    await e.draw([{ do: 'rect', x: 0, y: 0, w: 10, h: 10, fill: 6 }, { do: 'rect', x: 10, y: 0, w: 10, h: 10, fill: 2 }]);
    const was = e.doc.palette;
    await e.draw({ do: 'shade', by: 1, within: '0,0,10,10' }); expect(rows(e.doc, { w: 12, h: 1 })[0]).toBe(`${shaded(was, 6, 1, null).toString(16).repeat(10)}22`);
    await e.draw({ do: 'shade', by: -1, points: '15,5', size: 4, colors: '0 2 10' }); expect(rows(e.doc, { x: 15, y: 5, w: 1, h: 1 })).toEqual(['0']); expect(rows(e.doc, { x: 10, y: 0, w: 1, h: 1 })).toEqual(['2']);
    const r = hires();
    await r.draw([{ do: 'pixels', x: 0, y: 0, rows: ['1234.'] }, { do: 'recolor', map: '1>2 2>1 3>none none>6', within: '0,0,5,1' }]); expect(rows(r.doc, { w: 6, h: 1 })).toEqual(['21.46.']);
    await r.draw({ do: 'clear', within: '1,0,1,1' }); expect(rows(r.doc, { w: 6, h: 1 })).toEqual(['2..46.']);
    expect(await r.wrong('draw', [{ do: 'recolor', map: '1>2 1>3 4' }, { do: 'shade', by: 0 }])).toEqual(['step 1 (recolor): map: 1 white becomes two colours: once each', 'step 1 (recolor): map: "4": one colour becomes another, as "6>14"', 'step 2 (shade): by: 0 changes nothing: 1 is a shade lighter, -1 a shade darker']);
    const s = hires();
    await s.draw([{ do: 'rect', x: 20, y: 20, w: 10, h: 10, fill: 1 }, { do: 'smear', points: '24,25 40,25', size: 6 }]); expect(where(s.doc, 1).size).toBeGreaterThan(110);
  });
  it('a piece is copied and moved, turned over, turned and made larger, from another layer and another frame', async () => {
    const e = hires(), L = ['12', '3.', '4.'];
    await e.draw([{ do: 'pixels', x: 10, y: 10, rows: L }, { do: 'piece', from: '10,10,2,3', at: '20,10 30,10' }, { do: 'piece', from: '10,10,2,3', x: 40, y: 10, flip: 'left-right' }, { do: 'piece', from: '10,10,2,3', x: 50, y: 10, flip: 'up-down' }, { do: 'piece', from: '10,10,2,3', x: 60, y: 10, scale: 2 }, { do: 'piece', from: '10,10,2,3', x: 80, y: 10, turn: 90 }]);
    for (const x of [10, 20, 30]) expect(rows(e.doc, { x, y: 10, w: 2, h: 3 })).toEqual(L);
    expect(rows(e.doc, { x: 40, y: 10, w: 2, h: 3 })).toEqual(['21', '.3', '.4']); expect(rows(e.doc, { x: 50, y: 10, w: 2, h: 3 })).toEqual(['4.', '3.', '12']); expect(rows(e.doc, { x: 60, y: 10, w: 4, h: 6 })).toEqual(['1122', '1122', '33..', '33..', '44..', '44..']);
    expect(rows(e.doc, { x: 80, y: 10, w: 3, h: 2 })).toEqual(['431', '..2']);
    await e.draw({ do: 'piece', from: '10,10,2,3', x: 11, y: 11, move: true }); expect(rows(e.doc, { x: 10, y: 10, w: 4, h: 5 })).toEqual(['....', '.12.', '.3..', '.4..', '....']);
    await e.edit([{ do: 'add_layer', name: 'Over' }, { do: 'add_frames', empty: true }]);
    await e.draw({ do: 'piece', layer: 'Over', frames: 2, from: '20,10,2,3', from_layer: 'Layer 1', from_frame: 1, x: 0, y: 0 }); expect(rows(e.doc, { layer: 'Over', frame: 1, w: 2, h: 3 })).toEqual(L); expect(rows(e.doc, { layer: 'Over', frame: 0, w: 2, h: 3 })).toEqual(['..', '..', '..']);
    expect(await e.wrong('draw', [{ do: 'piece', from: '1,1,2,2', x: 1, y: 1, move: true, from_frame: 1 }, { do: 'piece', from: '1,1', x: 1, y: 1 }])).toEqual([expect.stringContaining('it is moved within its layer and its frame'), expect.stringContaining('from: "1,1": a part is written "x,y,w,h"')]);
  });
  it('a picture of the computer\'s goes where it is said, in the C64\'s colours', async () => {
    const e = multi();
    await e.draw({ do: 'picture', svg: '<svg/>' });
    expect(rows(e.doc, { x: 80, y: 100, w: 1, h: 1 })).toEqual(['1']); expect(rows(e.doc, { x: 80, y: 25, w: 1, h: 1 })).toEqual(['2']); expect(rows(e.doc, { x: 2, y: 2, w: 1, h: 1 })).toEqual(['.']);
    const s = multi();
    await s.draw({ do: 'picture', data: Buffer.from('anything').toString('base64'), x: 0, y: 0, w: 64, h: 40, dither: 'none' });
    const at = rows(s.doc).flatMap((r, y) => [...r].flatMap((c, x) => (c === '.' ? [] : [[x * 2, y]]))); expect(Math.max(...at.map(p => p[0]))).toBeLessThan(64); expect(Math.max(...at.map(p => p[1]))).toBeLessThan(40); expect(at.length).toBeGreaterThan(300);
    expect(await s.wrong('draw', [{ do: 'picture' }, { do: 'picture', svg: '<svg/>', data: 'x' }, { do: 'picture', data: '§§' }])).toEqual([expect.stringContaining('svg, data: one of them'), expect.stringContaining('svg, data: one of them'), 'step 3 (picture): data: it is no base64']);
    const bad = new Easel({ mode: 'mc' }, env({ decode: async () => ({ problem: 'it is no picture' }) })); expect(await bad.wrong('draw', [{ do: 'picture', svg: 'x' }])).toEqual(['step 1 (picture): svg: it is no picture']);
    // all the layers of a picture of sprites have it together
    const m = sprites(); await m.draw({ do: 'picture', svg: '<svg/>', layer: 'all' }); expect(['Hires', 'Multicolour'].some(layer => rows(m.doc, { layer }).join('').replace(/\./g, '').length > 50)).toBe(true);
  });
});

describe('where a step draws', () => {
  it('within a part, a path or the selection, and only on what is asked for', async () => {
    const e = hires();
    await e.draw({ do: 'rect', x: 0, y: 0, w: 320, h: 200, fill: 6, within: 'M10 10 L30 10 L10 30 Z' }); expect(where(e.doc, 6).has('11,11')).toBe(true); expect(where(e.doc, 6).has('29,29')).toBe(false); expect(where(e.doc, 6).size).toBe(231);
    await e.draw([{ do: 'rect', x: 0, y: 0, w: 320, h: 200, fill: 1, on: 'drawn' }, { do: 'rect', x: 0, y: 0, w: 40, h: 1, fill: 2, on: 'empty' }]); expect(where(e.doc, 1).size).toBe(231); expect(where(e.doc, 2).size).toBe(40);
    await e.draw({ do: 'rect', x: 0, y: 0, w: 320, h: 200, fill: 3, on: 1 }); expect(where(e.doc, 3).size).toBe(231); expect(where(e.doc, 2).size).toBe(40);
    expect(await e.wrong('draw', [{ do: 'clear', within: 'selection' }])).toEqual(['step 1 (clear): within: nothing is selected in Paint']);
    e.st = { ...e.st, sel: { x: 0, y: 0, w: 2, h: 1, on: Uint8Array.of(1, 0) } }; await e.draw({ do: 'line', points: '0,0 9,0', color: 9, within: 'selection' }); expect(where(e.doc, 9)).toEqual(new Set(['0,0']));
  });
  it('mirrored, turned around a place, and a little further in each frame', async () => {
    const e = hires(), at = async (o: object): Promise<Set<string>> => { const h = hires(); await h.draw({ do: 'line', points: '10,20', color: 1, ...o }); return where(h.doc, 1); };
    expect(await at({ mirror: 'left-right' })).toEqual(new Set(['10,20', '309,20'])); expect(await at({ mirror: 'both' })).toEqual(new Set(['10,20', '309,20', '10,179', '309,179'])); expect(await at({ mirror: 'up-down', center: '0,30' })).toEqual(new Set(['10,20', '10,40']));
    expect(await at({ turns: 4, center: '20,20' })).toEqual(new Set(['10,20', '20,10', '30,20', '20,30']));
    await e.edit({ do: 'add_frames', count: 2 }); await e.draw({ do: 'line', points: '10,20', color: 1, drift: '5,-2', frames: 'all' });
    expect([0, 1, 2].map(frame => [...where(e.doc, 1, { frame })])).toEqual([['10,20'], ['15,18'], ['20,16']]);
  });
  it('and what goes out at one side comes in at the other: of the picture, and of a cell', async () => {
    const at = async (o: object) => { const h = hires(); await h.draw({ do: 'line', color: 1, tile: true, ...o }); return where(h.doc, 1); };
    expect(await at({ points: '-3,20' })).toEqual(new Set(['317,20'])); expect(await at({ points: '318,20 322,20' })).toEqual(new Set(['318,20', '319,20', '0,20', '1,20', '2,20'])); expect(await at({ points: '5,201' })).toEqual(new Set(['5,1']));
    expect(await at({ points: '7,7 9,9', origin: 'cell 2,1' })).toEqual(new Set(['23,15', '16,8', '17,9'])); expect(await at({ points: '-3,20', mirror: 'left-right' })).toEqual(new Set(['317,20', '2,20']));
    const e = hires(); await e.draw([{ do: 'pixels', x: 318, y: 199, rows: ['123', '456'] }, { do: 'rect', x: -2, y: 50, w: 4, h: 2, fill: 7 }, { do: 'ellipse', cx: 0, cy: 100, r: 3, fill: 8 }], { tile: true });
    expect(rows(e.doc, { x: 318, y: 199, w: 2, h: 1 })).toEqual(['12']); expect(rows(e.doc, { w: 1, h: 1 })).toEqual(['6']); expect(where(e.doc, 7)).toEqual(new Set(['0,50', '1,50', '318,50', '319,50', '0,51', '1,51', '318,51', '319,51'])); expect(where(e.doc, 8).has('317,100')).toBe(true); expect(where(e.doc, 8).has('3,100')).toBe(true); expect(where(e.doc, 8).size).toBe(37);
    // a piece that is moved leaves nothing where it was
    const p = hires(); await p.draw([{ do: 'rect', x: 100, y: 100, w: 4, h: 1, fill: 5 }, { do: 'piece', from: '100,100,4,1', x: 318, y: 100, move: true, tile: true }]); expect(where(p.doc, 5)).toEqual(new Set(['318,100', '319,100', '0,100', '1,100']));
    expect(await hires().wrong('draw', [{ do: 'flood', x: 1, y: 1, color: 1, tile: true }])).toEqual([expect.stringContaining('flood takes no "tile"')]);
    // (dots lie as they do without it)
    const a = new Easel({ mode: 'sprites', cols: 1, rows: 1, hires: 1, multi: 0 }), b = new Easel({ mode: 'sprites', cols: 1, rows: 1, hires: 1, multi: 0 }), dots = { do: 'rect', x: 2, y: 2, w: 20, h: 17, fill: '6+14:30' }; await a.draw(dots); await b.draw({ ...dots, tile: true }); expect(rows(b.doc)).toEqual(rows(a.doc));
  });
  it('in every frame a little further on', async () => {
    const e = hires();
    await e.edit({ do: 'add_frames', count: 2 }); await e.draw({ do: 'rect', x: 10, y: 20, w: 2, h: 1, fill: 1, drift: '-6,0', tile: true, frames: '1-3' });
    expect([0, 1, 2].map(frame => [...where(e.doc, 1, { frame })])).toEqual([['10,20', '11,20'], ['4,20', '5,20'], ['318,20', '319,20']]);
  });
  it('in the one or the other of two pictures that are shown in turn', async () => {
    const e = new Easel({ mode: 'mci' });
    await e.draw([{ do: 'rect', x: 0, y: 0, w: 8, h: 1, fill: 1 }, { do: 'rect', x: 0, y: 1, w: 8, h: 1, fill: 2, into: 'first' }, { do: 'rect', x: 0, y: 2, w: 8, h: 1, fill: 3, into: 'second' }]);
    expect(rows(e.doc, { w: 4, h: 3 })).toEqual(['1111', '2222', '....']); expect(rows(e.doc, { w: 4, h: 3, second: true })).toEqual(['1111', '....', '3333']);
    expect(await hires().wrong('draw', [{ do: 'line', points: '1,1', color: 1, into: 'first' }])).toEqual([expect.stringContaining('has one picture, and not two in turn')]);
  });
  it('in the layers and frames that are named, by number from the front or by name', async () => {
    const e = hires();
    await e.edit([{ do: 'add_layer', name: 'Sky' }, { do: 'add_frames', count: 3, clip: 'Loop', at: 2 }]);
    await e.draw([{ do: 'line', points: '1,1', color: 1, layer: 1, frames: '1,3' }, { do: 'line', points: '2,1', color: 2, layer: 'layer 1', frames: 'loop' }]);
    expect([0, 1, 2, 3].map(frame => where(e.doc, 1, { layer: 'Sky', frame }).size)).toEqual([1, 0, 1, 0]); expect([0, 1, 2, 3].map(frame => where(e.doc, 2, { layer: 'Layer 1', frame }).size)).toEqual([0, 1, 1, 1]);
    expect(e.plan!.frames).toEqual([0, 1, 2, 3]);
    // what is said for the call goes for every step that does not say its own
    await e.draw([{ do: 'line', points: '5,5', color: 7 }, { do: 'line', points: '5,5', color: 7, layer: 'Layer 1', frames: 2 }], { layer: 'Sky', frames: 4 }); expect(where(e.doc, 7, { layer: 'Sky', frame: 3 }).size).toBe(1); expect(where(e.doc, 7, { layer: 'Layer 1', frame: 1 }).size).toBe(1); expect(where(e.doc, 7, { layer: 'Layer 1', frame: 3 }).size).toBe(0);
    await e.edit([{ do: 'layer', layer: 'Sky', locked: true }, { do: 'layer', layer: 'Layer 1', visible: false }]);
    expect(await e.wrong('draw', [{ do: 'clear', layer: 'Sky' }, { do: 'clear', layer: 2 }, { do: 'clear', layer: 3 }, { do: 'clear', layer: 'all' }, { do: 'clear', layer: 1, frames: '3-9' }])).toEqual(['step 1 (clear): "Sky" is locked (paint_edit: layer, locked false)', 'step 2 (clear): "Layer 1" is hidden (paint_edit: layer, visible true)', 'step 3 (clear): layer: there is no layer 3: they are 1 "Sky", 2 "Layer 1"', 'step 4 (clear): layer: all of them are locked or hidden', expect.stringContaining('frames: there is no frame 9: there are 4 frames'), 'step 5 (clear): "Sky" is locked (paint_edit: layer, locked false)']);
  });
  it('the frames that had the same have the same afterwards too, and those that are not named are as they were', async () => {
    const e = hires();
    await e.edit({ do: 'add_frames', count: 9 }); const was = e.doc, l = was.layers[0];
    await e.draw({ do: 'rect', x: 0, y: 0, w: 9, h: 9, fill: 1, frames: '1-8' });
    const px = e.doc.frames.map((_, f) => celOf(e.doc, f, l).px); expect(new Set(px.slice(0, 8)).size).toBe(1); expect(e.doc.frames[9]).toBe(was.frames[9]); expect(px[8]).toBe(celOf(was, 8, l).px);
  });
});

describe('a call', () => {
  it('is all or nothing, says all that is wrong, and never writes in the picture it was given', async () => {
    const e = hires(); await e.draw({ do: 'rect', x: 0, y: 0, w: 99, h: 99, fill: '1+2' });
    const was = e.doc, all = allOf(was);
    const wrong = await e.wrong('draw', { steps: [{ do: 'rect', x: 1, y: 2, w: 3 }, { do: 'rectangle' }, { do: 'line', points: '1,2 3', color: 77, fill: 2 }, { do: 'rect', x: 0, y: 0, w: 320, h: 200, fill: 5 }, { do: 'ellipse', cx: 1, cy: 2 }], rule: 'sometimes' });
    expect(wrong).toEqual(['rule: "sometimes" is none of free, near, new, keep', 'step 1 (rect): h: it has to be said', 'step 1 (rect): fill, color: one of them has to be said: fill is its inside, color its line', expect.stringContaining('step 2: do: "rectangle" is none of pixels, line, rect'), expect.stringContaining('step 3 (line): line takes no "fill"'), 'step 3 (line): points: 3 numbers: each place has two, as "10,20 30,40"', 'step 3 (line): color: 77 is no colour: they are 0 to 15', 'step 5 (ellipse): fill, color: one of them has to be said: fill is its inside, color its line', 'step 5 (ellipse): r: how large? r, or rx and ry']);
    await e.draw([{ do: 'shade', by: 2 }, { do: 'recolor', map: '1>none' }, { do: 'clear', within: '0,0,5,5' }, { do: 'smear', points: '5,5 50,50' }, { do: 'piece', from: '0,0,40,40', x: 5, y: 5, move: true }]);
    expect(allOf(was)).toBe(all); expect(e.doc).not.toBe(was);
    expect(await e.wrong('draw', [{ do: 'rect', layer: 'Sky', x: 1, y: 1, w: 5, fill: 'mauve', frames: 3 }])).toEqual(['step 1 (rect): layer: there is no layer "Sky": they are 1 "Layer 1"', 'step 1 (rect): frames: there is no frame 3: there is one frame', 'step 1 (rect): h: it has to be said', expect.stringContaining('step 1 (rect): fill: "mauve" is no colour')]);
    expect(await e.wrong('draw', {})).toEqual([expect.stringContaining('steps: a list')]); expect(await e.wrong('draw', null)).toHaveLength(1); expect(await e.wrong('draw', { steps: Array.from({ length: 201 }, () => ({ do: 'clear' })) })).toEqual([expect.stringContaining('201 of them, and 200 at most')]);
  });
  it('that changes nothing is none, and says why', async () => {
    const e = hires(), p = await e.draw([{ do: 'clear' }, { do: 'rect', x: 400, y: 0, w: 5, h: 5, fill: 1 }]);
    expect(p.lines).toEqual([]); expect(p.doc).toBe(e.doc); expect(p.notes).toEqual(['step 1 (clear) changed nothing: it was as asked already, or what it may draw on (within, on) has nothing there', 'step 2 (rect) changed nothing: all of it is outside the layer']);
    expect((await e.draw({ do: 'rect', x: 310, y: 0, w: 20, h: 1, fill: 1 })).notes).toEqual(['step 1 (rect): 10 pixels outside the layer are not drawn']);
  });
  it('says where there are too many colours, and a rule keeps to those there is room for', async () => {
    const e = hires(), cell = { do: 'pixels', x: 0, y: 0, rows: ['1234567'] }, p = await e.draw(cell);
    expect(p.notes.join('\n')).toMatch(/1 cell.*\n.*All that is drawn is kept/s); expect(p.notes.join()).not.toContain('paint_'); // (the user reads them in the dialog)
    expect(rows(e.doc, { w: 7, h: 1 })).toEqual(['1234567']);
    const near = hires(); const q = await near.draw(cell, { rule: 'near' }); expect(new Set(rows(near.doc, { w: 7, h: 1 })[0]).size).toBeLessThanOrEqual(2); expect(q.notes).toEqual([]);
    const stop = hires(); await stop.draw({ do: 'pixels', x: 0, y: 0, rows: ['12'] }); await stop.draw({ do: 'pixels', x: 2, y: 0, rows: ['3'] }, { rule: 'keep' }); expect(rows(stop.doc, { w: 3, h: 1 })).toEqual(['12.']);
    const win = hires(); await win.draw({ do: 'pixels', x: 0, y: 0, rows: ['1122'] }); await win.draw({ do: 'pixels', x: 4, y: 0, rows: ['3333'] }, { rule: 'new' }); expect(rows(win.doc, { x: 4, w: 4, h: 1 })).toEqual(['3333']); expect(new Set(rows(win.doc, { w: 8, h: 1 })[0]).size).toBe(2);
  });
  it('has a limit to what it asks for', async () => {
    const e = hires(); await e.edit({ do: 'add_frames', count: 99 });
    expect(await e.wrong('draw', { steps: Array.from({ length: 61 }, () => ({ do: 'line', points: '1,1', color: 1 })), frames: 'all' })).toEqual([expect.stringContaining('6000 is the most in a call')]);
  });
  it('of anything at all is read or refused, and never throws or writes over what is there', async () => {
    const docs = [hires(), multi(), sprites(), new Easel({ mode: 'ifli' }), new Easel({ mode: 'mctext', cols: 5, rows: 4 }), new Easel({ mode: 'ecm', sheet: true })];
    for (const d of docs) await d.edit({ do: 'add_frames', count: 2 });
    /** what each of them is meant to have, and now and then anything */
    const word = fc.constantFrom('1,1', '2,2,30,20', 'M1 1 L20 3 9 30 Z', 'sprite 1', 'char 3', 'selection', 'all', '6+14:30', '3>4', 'x', ''), value = fc.oneof(word, fc.integer({ min: -40, max: 340 }), fc.double({ min: -3, max: 30, noNaN: true }), fc.boolean(), fc.constant(['12.', '3?4']), fc.constant(null), fc.constant({}));
    const num = (min: number, max: number) => fc.integer({ min, max }), at = fc.tuple(num(-10, 330), num(-10, 210)).map(p => p.join()), places = (n: number) => fc.array(at, { minLength: n, maxLength: 5 }).map(p => p.join(' ')), ink = fc.oneof(num(0, 15), fc.constantFrom('none', '6+14', '2+10:30')), box = fc.tuple(num(-5, 300), num(-5, 190), num(1, 60), num(1, 60)).map(p => p.join());
    const good: Record<string, fc.Arbitrary<unknown>> = {
      rows: fc.constantFrom(['12.', '3?4'], ['.{4}', '1{4}'], ['0: f']), x: num(-10, 330), y: num(-10, 210), w: num(1, 200), h: num(1, 150), cx: num(-10, 330), cy: num(-10, 210), r: num(0, 60), at: places(1), points: fc.oneof(places(3), fc.tuple(at, at).map(p => p.join(' '))), color: ink, fill: ink, size: num(1, 9), tip: fc.constantFrom('round', 'square'), round: num(0, 20), turn: num(-90, 400), d: fc.constantFrom('M1 1 L20 3 9 30 Z', 'm5 5 q20 9 30 50 t9 9', 'M0 0 A9 5 20 1 0 30 30'), holes: fc.boolean(), stamp: fc.boolean(),
      scale: num(1, 3), corners: num(3, 9), inner: fc.double({ min: 0.1, max: 1, noNaN: true }), brush: fc.constantFrom('Fire', 'Bricks', 'grass', 'Clouds'), seed: num(0, 99), along: fc.boolean(), nth: fc.constant(1), all: fc.boolean(), diagonal: fc.boolean(), seen: fc.boolean(), colors: fc.constantFrom('6 14', 'black, white, none', [1, 2, 3]), shades: fc.boolean(), shape: fc.constantFrom('linear', 'radial'), strength: fc.double({ min: 0, max: 1, noNaN: true }), flood: at, text: fc.constantFrom('A', 'AB\nC'), font: fc.constant('c64'), bold: fc.boolean(), dots: num(1, 200), by: num(-3, 3), map: fc.constantFrom('3>4', 'none>6 1>none'), from: box,
      from_layer: fc.constant(1), from_frame: num(1, 3), flip: fc.constantFrom('left-right', 'both'), move: fc.boolean(), svg: fc.constant('<svg/>'), fit: fc.constantFrom('fit', 'fill', 'stretch'), dither: fc.constantFrom('none', 'bayer4', 'floyd'), layer: fc.constant(1), frames: fc.constantFrom('all', 2, '1-2'), origin: fc.constantFrom('layer', 'screen', 'cell 1,1', 'sprite 1'), within: fc.oneof(box, fc.constant('M1 1 L60 3 9 90 Z')), on: fc.constantFrom('drawn', 'empty', 3), into: fc.constant('both'), mirror: fc.constantFrom('left-right', 'both'), turns: num(1, 5), center: at, tile: fc.boolean(), drift: at, pattern: fc.constantFrom('bayer2', 'checker'),
    }, of = (k: string) => (good[k] ? fc.oneof({ weight: 30, arbitrary: good[k] }, { weight: 1, arbitrary: value }) : fc.constant(undefined)), common = ['layer', 'frames', 'origin', 'within', 'on', 'into', 'mirror', 'turns', 'center', 'tile', 'drift', 'pattern'];
    /** what one has to have; of the rest some */
    const needs: Record<string, string[]> = { pixels: ['rows', 'x', 'y'], line: ['points', 'color'], rect: ['x', 'y', 'w', 'h', 'fill'], ellipse: ['cx', 'cy', 'r', 'fill'], polygon: ['points', 'fill'], path: ['d', 'color'], star: ['cx', 'cy', 'r', 'fill'], arrow: ['color'], flood: ['x', 'y', 'color'], gradient: ['colors'], text: ['text', 'x', 'y', 'color'], brush: ['brush', 'points'], stamp: ['brush', 'x', 'y'], spray: ['points', 'r', 'color'], shade: [], smear: ['points'], recolor: ['map'], clear: [], piece: ['from', 'x', 'y'], picture: ['svg'] };
    expect(Object.keys(needs)).toEqual(Object.keys(PNT_DRAWS));
    const some = ['size', 'round', 'turn', 'scale', 'holes', 'seed', 'all', 'diagonal', 'seen', 'strength', 'flip', 'move', 'fit', 'dither', 'shades', 'shape', 'by', 'colors', 'along', 'from_layer', 'from_frame', 'stamp'];
    const step = fc.constantFrom(...Object.keys(PNT_DRAWS)).chain((k) => {
      const must = needs[k], may = [...some.filter(t => PNT_DRAWS[k].takes.includes(t) && !must.includes(t)), ...common.filter(t => !PNT_DRAWS[k].not?.includes(t))], two = ['arrow', 'gradient'].includes(k) ? { points: fc.tuple(at, at).map(p => p.join(' ')) } : {};
      return fc.subarray(may, { maxLength: Math.min(3, may.length) }).chain(more => fc.record({ do: fc.constant(k), ...Object.fromEntries([...must, ...more].map(t => [t, of(t)])), ...two } as Record<string, fc.Arbitrary<unknown>>));
    });
    let made = 0;
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: docs.length - 1 }), fc.array(step, { minLength: 1, maxLength: 3 }), async (i, steps) => {
      const e = new Easel(docs[i].doc), was = allOf(e.doc), r = await e.wrong('draw', steps);
      if (!r.length) { made++; await e.draw(steps); }
      expect(allOf(docs[i].doc)).toBe(was);
      for (const f of e.doc.frames) for (const l of e.doc.layers) { const c = f.cels[l.id]; if (c) for (const v of c.px) if (v > 15 && v !== NONE) throw new Error(`a pixel of ${v}`); }
      expect(layerOf(e.doc, e.st.layer)).toBeTruthy();
    }), { numRuns: 200, seed: 20270102 });
    expect(made).toBeGreaterThan(50);
  }, 60_000);
});
