/* Paint's MCP tools (spec 13.11): what they are called and take, what an AI client sees of the picture, in words, as an image and as
 * pixels it can draw again, what there is to draw with, and what paint_play and paint_file are told to do. What is drawn and changed
 * is in mcp-paint-draw.test.ts and mcp-paint-edit.test.ts. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  builtBrushes, celOf, compile, convColors, MCP_INSTRUCTIONS, MCP_PAINT_STEPS, MCP_PAINT_TOOLS, MCP_TOOLS, mcpCallText, mcpPaintAnswer, mcpPaintCallText, mcpPaintKit, mcpPaintLook, mcpPaintOrder, mcpPaintPicture, mcpPaintShow, mcpPaintWhere, mcpPaintWrong, mcpTool, mixed, newPaint,
  PAINT_EFFECTS, PAINT_MODE_LIST, paletteId, rgbHex, type McpPaintNow, type McpPaintOrder, type NewPaint, type PaintBrush, type PaintDoc,
} from '../src';
import { PNT_DRAWS } from '../src/mcp-paint-draw';
import { PNT_EDITS } from '../src/mcp-paint-edit';
import { allOf, Easel, env, picture, rows } from './helpers/mcp-paint';

const idle: McpPaintNow = { file: null, dirty: false, playing: false }, hires = () => new Easel({ mode: 'hires', bg: 0 }), multi = () => new Easel({ mode: 'mc', bg: 6 });
const hex = (d: PaintDoc, c: number): string => rgbHex(convColors(d.palette)[c]);
const look = (e: Easel, o: unknown = {}) => mcpPaintLook(e.st, o), seen = (e: Easel, o: unknown = {}) => picture(look(e, o).image!);

describe('the tools', () => {
  it('are seven, the last of all: three that read, one that shows, three that change', () => {
    expect(MCP_PAINT_TOOLS.map(t => t.name)).toEqual(['paint_picture', 'paint_look', 'paint_kit', 'paint_draw', 'paint_edit', 'paint_play', 'paint_file']);
    expect(MCP_TOOLS).toHaveLength(33); expect(MCP_TOOLS.slice(26)).toEqual([...MCP_PAINT_TOOLS]);
    expect(MCP_PAINT_TOOLS.filter(t => t.write).map(t => t.name)).toEqual(['paint_draw', 'paint_edit', 'paint_file']); expect(MCP_PAINT_TOOLS.filter(t => t.act).map(t => t.name)).toEqual(['paint_play']);
    for (const t of MCP_PAINT_TOOLS) { expect(t.inputSchema, t.name).toMatchObject({ type: 'object', additionalProperties: false }); expect(t.title).toMatch(/^Paint: /); expect(MCP_INSTRUCTIONS).toContain(t.name); expect(mcpTool(t.name)).toBe(t); }
    // (a client has them all in its context at all times)
    expect(JSON.stringify(MCP_PAINT_TOOLS).length).toBeLessThan(36_000);
  });
  it('say of each thing a step takes what it is, and of nothing that no step takes', () => {
    const common = ['layer', 'frames', 'origin', 'within', 'on', 'into', 'mirror', 'turns', 'center', 'tile', 'drift', 'pattern'], of = (m: Record<string, { takes: readonly string[] }>, more: string[] = []) => [...new Set([...Object.values(m).flatMap(x => [...x.takes]), ...more, 'do'])].sort();
    expect([...MCP_PAINT_STEPS.draw].sort()).toEqual(of(PNT_DRAWS, common)); expect([...MCP_PAINT_STEPS.edit].sort()).toEqual(of(PNT_EDITS));
    const steps = (name: string) => (mcpTool(name)!.inputSchema as unknown as { properties: { steps: { items: { properties: Record<string, { enum?: string[]; description?: string }>; required: string[] } } } }).properties.steps.items;
    expect(steps('paint_draw').properties.do.enum).toEqual(Object.keys(PNT_DRAWS)); expect(steps('paint_edit').properties.do.enum).toEqual(Object.keys(PNT_EDITS)); expect(steps('paint_draw').required).toEqual(['do']);
    for (const k of common) expect((mcpTool('paint_draw')!.inputSchema as unknown as { properties: Record<string, unknown> }).properties, k).toHaveProperty(k);
  });
  it('are named with what they were asked for in the list of calls', () => {
    expect(mcpCallText('paint_draw', { steps: [{ do: 'rect' }, { do: 'rect' }, { do: 'line' }, { do: 'rect' }], reason: 'x' })).toBe('paint_draw: rect × 2, line, rect'); expect(mcpCallText('paint_edit', { undo: true })).toBe('paint_edit: undo');
    expect(mcpPaintCallText('paint_draw', { steps: ['pixels', 'line', 'rect', 'ellipse', 'text', 'flood', 'brush', 'stamp'].map(k => ({ do: k })) })).toBe('paint_draw: pixels, line, rect, ellipse, text, flood and 2 more'); expect(mcpPaintCallText('paint_draw', {})).toBe('paint_draw: nothing'); expect(mcpPaintCallText('paint_draw', { steps: [3, null] })).toBe('paint_draw: ? × 2');
    expect(mcpCallText('paint_file', { do: 'export', as: 'c64', file: 'x.kla', reason: 'y' })).toBe('paint_file: export, c64, x.kla'); expect(mcpCallText('paint_look', { frames: '1-4', grid: true, pixels: false })).toBe('paint_look: frames 1-4, grid'); expect(mcpCallText('paint_picture', {})).toBe('paint_picture');
  });
});

describe('paint_picture', () => {
  it('tells how the picture is put together, and where there are too many colours', async () => {
    const e = multi(); await e.edit([{ do: 'picture', name: 'Ship', border: 14, open_border: 'ends' }, { do: 'add_layer', kind: 'multicolor', name: 'Gull', x: 200, y: -30, colors: '1 11' }, { do: 'add_frames', count: 3, time: 4, clip: 'Fly', way: 'pingpong' }]); await e.draw([{ do: 'rect', layer: 'Layer 1', x: 16, y: 8, w: 16, h: 8, fill: 2, frames: 'all' }, { do: 'pixels', layer: 'Gull', origin: 'sprite 1', rows: ['1234'], frames: 2 }]);
    const t = mcpPaintPicture({ ...e.st, sel: { x: 8, y: 8, w: 2, h: 1, on: Uint8Array.of(1, 0) } }, {}, { file: 'ship.mpnt', dirty: true, playing: true }).text;
    for (const s of ['"Ship", open in Paint: Multicolour (mode mc, format koala: Koala Painter), 320 × 200 pixels.', 'File: ship.mpnt, changed since it was saved.', 'Background ($d021): 6 blue. Border ($d020): 14 light blue, opened above and below for sprites.',
      '* 1 "Gull": multicolour sprites, 1 × 1, at 200,-30, a pixel is 2 × 1 of the screen\'s, colours of its own: 1 white, 11 dark grey; drawn in 200,-30 8 × 1: ', '  2 "Layer 1": drawn in, 160 × 200 pixels, a pixel is 2 × 1 of the screen\'s; drawn in 16,8 16 × 8: 2 red 64',
      '4 frames, 0.34 s in all; frame 2 is shown in Paint, and it is being played. In fiftieths of a second: 1: 5; 2-4: 4.', 'Clips: "Fly" frames 2-4, there and back (pingpong). "Fly" is the one chosen.', 'The user has selected 8,8 2 × 1, a shape of its own:', 'Too much for a C64 in frame 2: 1 sprite with more colours than it can have.']) expect(t).toContain(s);
    const l = mcpPaintPicture(e.st, { layer: 'Gull' }, idle).text; expect(l).toContain('Its sprites are "sprite 1" to "sprite 1", 1 in a row, each 12 × 21 of the layer\'s pixels'); expect(l.split('\n').slice(-3)).toEqual(['  frame 1: at 200,-30; nothing drawn', expect.stringContaining('  frame 2: at 200,-30; drawn in 200,-30 8 × 1: '), '  frames 3-4: at 200,-30; nothing drawn']);
    expect(mcpPaintPicture(e.st, { layer: 3 }, idle)).toEqual({ text: 'layer: there is no layer 3: they are 1 "Gull", 2 "Layer 1"', isError: true });
  });
  it('tells of every kind of picture, and what it is saved in', () => {
    const t = (o: NewPaint, now = idle): string => mcpPaintPicture(new Easel(o).st, {}, now).text;
    for (const mode of PAINT_MODE_LIST) { const s = t({ mode }); expect(s, mode).toContain(`(mode ${mode}`); expect(s).toContain('One frame: no animation.'); expect(s).toContain('Frame 1 has room for all its colours.'); expect(s).not.toMatch(/undefined|NaN|null/); }
    expect(t({ mode: 'mc' })).toContain('It is in no file yet.'); expect(t({ mode: 'mc' }, { ...idle, dirty: true })).toContain('It is in no file yet, and not saved.'); expect(t({ mode: 'mc' }, { ...idle, file: 'a.kla' })).toContain('File: a.kla, saved.');
    expect(t({ mode: 'ecm', sheet: true })).toContain('a charset of 64, 16 in a row, 128 × 32 pixels'); expect(t({ mode: 'mctext', cols: 10, rows: 5 })).toMatch(/80 × 40 pixels, 10 × 5 characters(.|\n)*drawn in, 80 × 40 pixels, 8 × 8 in each character: two and two alike in a multicolour one;/); expect(t({ mode: 'text' })).not.toContain('alike'); expect(t({ mode: 'sprites', cols: 3, rows: 2, wide: true })).toContain('3 × 2 sprites, twice as wide, 144 × 42 pixels'); expect(t({ mode: 'fli' })).toContain('Background ($d021): 0 black (the format keeps no other).');
  });
});

describe('paint_look', () => {
  it('shows the picture as large as there is room for, as the C64 has it or as it was drawn', async () => {
    const e = multi(); await e.draw({ do: 'rect', x: 16, y: 8, w: 8, h: 8, fill: 1 });
    const p = seen(e); expect([p.w, p.h]).toEqual([960, 600]); expect([p.at(0, 0), p.at(48, 24), p.at(71, 47), p.at(72, 24), p.at(47, 24)]).toEqual([hex(e.doc, 6), hex(e.doc, 1), hex(e.doc, 1), hex(e.doc, 6), hex(e.doc, 6)]); expect(look(e).text).toBe('Frame 1 of "Untitled", as the C64 shows it: 0,0 320 × 200 of the screen\'s pixels, each 3 × 3 here.');
    const s = seen(e, { area: '16,8,8,8' }); expect([s.w, s.h]).toEqual([128, 128]); expect([s.at(0, 0), s.at(127, 127)]).toEqual([hex(e.doc, 1), hex(e.doc, 1)]); expect(seen(e, { scale: 1 }).w).toBe(320); expect(seen(e, { border: true, scale: 1 }).w).toBe(384);
    expect(look(e, { scale: 16 })).toEqual({ text: 'scale: 16 makes it 5120 × 3200 pixels, and a side has 2400 at most: 7 here, or an area of it', isError: true }); expect(seen(e, { scale: 7 }).w).toBe(2240); expect(seen(e, { scale: 16, area: '0,0,64,64' }).w).toBe(1024);
    // (a cell with one colour too many: shown in the nearest there is, and with "drawn" as it was drawn)
    await e.draw({ do: 'pixels', x: 40, y: 40, rows: ['1235', '1235'] }); const at = { area: '40,40,8,8', scale: 2 }, c64 = seen(e, at), drawn = seen(e, { ...at, as: 'drawn' }), colours = (q: typeof c64) => [0, 4, 8, 12].map(x => q.at(x, 0)); expect(colours(drawn)).toEqual([1, 2, 3, 5].map(c => hex(e.doc, c))); expect(colours(c64)).not.toEqual(colours(drawn));
    expect(look(e).text).toContain('Too many colours in frame 1: cells 5,5 (across and down from 0, 8 × 8 pixels each).'); expect(look(e, { area: '100,100,20,20' }).text).not.toContain('Too many colours');
  });
  it('with lines at the cells, numbers at the edges, and a red corner where there are too many colours', async () => {
    const e = multi(); await e.draw([{ do: 'rect', x: 40, y: 40, w: 8, h: 8, fill: 1 }, { do: 'pixels', x: 40, y: 40, rows: ['2357'] }]);
    const a = look(e, { grid: true, area: '32,32,32,32' }), p = picture(a.image!), k = 16, left = 2 * 8 + 6, top = 16; expect([p.w, p.h]).toEqual([left + 32 * k, top + 32 * k]); expect(a.text).toContain('the lines are its cells of 8 × 8; a red corner is a place with too many colours');
    const line = [0, 1, 2, 3].map(y => p.at(left + 8 * k, top + 20 + y)); expect(new Set(line)).toEqual(new Set(['#ffffff', '#000000'])); expect(p.at(left + 9 * k + 4, top + 12 * k + 4)).toBe(hex(e.doc, 1)); expect(p.at(left + 16 * k - 2, top + 8 * k + 1)).toBe('#ff2828');
    // the numbers are dots of white in the two edges, and nowhere in the corner between them
    const dots = (x0: number, y0: number, x1: number, y1: number): number => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (p.at(x, y) === '#ffffff') n++; return n; }; expect(dots(left, 0, p.w, top)).toBeGreaterThan(100); expect(dots(0, top, left, p.h)).toBeGreaterThan(100); expect(dots(0, 0, left - 4, top - 4)).toBe(0);
  });
  it('a layer alone, with what is see-through in it', async () => {
    const e = multi(); await e.edit({ do: 'add_layer', kind: 'hires', name: 'Ship', x: 100, y: 50, cols: 2 }); await e.draw({ do: 'rect', layer: 'Ship', origin: 'sprite 2', x: 0, y: 0, w: 4, h: 4, fill: 7 });
    const a = look(e, { layer: 'Ship' }), p = picture(a.image!); expect(a.text).toContain('layer "Ship" alone, as it is drawn (the two greys in squares are see-through): 100,50 48 × 21 of the screen\'s pixels'); expect([p.w, p.h]).toEqual([48 * 16, 21 * 16]); expect(p.at(24 * 16, 0)).toBe(hex(e.doc, 7)); expect(['#5c5c64', '#46464e']).toContain(p.at(0, 0)); expect(new Set([0, 8].map(x => p.at(x, 0))).size).toBe(2);
    await e.edit({ do: 'layer', layer: 'Ship', visible: false }); expect(seen(e, { layer: 'Ship' }).at(24 * 16, 0)).toBe(hex(e.doc, 7)); expect(seen(e, { area: '124,50,4,4' }).at(0, 0)).toBe(hex(e.doc, 6));
  });
  it('the two pictures of an interlace mixed, or each of them', async () => {
    const e = new Easel({ mode: 'mci', bg: 0 }); await e.draw([{ do: 'rect', x: 0, y: 0, w: 32, h: 8, fill: 2, into: 'first' }, { do: 'rect', x: 0, y: 0, w: 32, h: 8, fill: 7, into: 'second' }]); const at = (into: string) => seen(e, { area: '8,0,8,8', into }).at(64, 64);
    expect([at('first'), at('second')]).toEqual([hex(e.doc, 2), hex(e.doc, 7)]); expect(at('both')).toBe(rgbHex(mixed(e.doc.palette, 2, 7)));
  });
  it('several frames as a sheet, each with its number', async () => {
    const e = hires(); await e.edit({ do: 'add_frames', count: 4, clip: 'Go' }); for (let f = 1; f <= 5; f++) await e.draw({ do: 'rect', x: 0, y: 0, w: 320, h: 200, fill: f, frames: f });
    const check = (o: object, frames: number[], w = 320, h = 200): void => { const a = look(e, o), p = picture(a.image!), cols = Number(/(\d+) in a row/.exec(a.text)![1]), k = Number(/each (\d+) × \d+ here/.exec(a.text)?.[1] ?? 1); frames.forEach((f, i) => expect(p.at(6 + (i % cols) * (w * k + 6) + 9, 6 + Math.floor(i / cols) * (h * k + 20) + 14 + 9), `${f}`).toBe(hex(e.doc, f + 1))); expect(Math.max(p.w, p.h)).toBeLessThanOrEqual(1200); };
    check({ frames: 'all' }, [0, 1, 2, 3, 4]); check({ frames: 'go' }, [1, 2, 3, 4]); check({ frames: '2,4', area: '8,8,24,24' }, [1, 3], 24, 24); expect(look(e, { frames: '2,4' }).text).toMatch(/^Frames 2, ?4 of "Untitled"/);
    const many = hires(); await many.edit({ do: 'add_frames', count: 59 }); expect(look(many, { frames: 'all' })).toEqual({ text: 'frames: 60 of them, and 48 are the most that are shown together', isError: true }); const all = look(many, { frames: '1-48' }); expect(all.image).toBeTruthy(); expect(look(many, { frames: '1-48', scale: 16 })).toMatchObject({ isError: true, text: expect.stringContaining('fewer frames, an area, or a smaller scale') });
  });
  it('what a place has and has room for', async () => {
    const e = hires(); await e.edit({ do: 'add_layer', kind: 'hires', name: 'Bird', x: 40, y: 40 }); await e.draw([{ do: 'pixels', layer: 'Layer 1', x: 40, y: 40, rows: ['1123'] }, { do: 'pixels', layer: 'Bird', origin: 'sprite 1', rows: ['7'] }]);
    const a = look(e, { cell: '44,44' }); expect(a.image).toBeUndefined(); expect(a.text).toMatch(/Cell 5, 5 at 40,40, 8 × 8:/); expect(a.text).toMatch(/no room, \d+ pixels? shown as /); expect(a.text).toContain('Sprite 1 of "Bird" at 40,40, 24 × 21'); expect(a.text).toContain('7 yellow: its own, 1 pixel'); expect(look(e, { cell: '100,100' }).text).toContain('Cell 12, 12 at 96,96');
    // (the two colours of multicolour sprites: those all have, or the layer's own)
    await e.edit([{ do: 'picture', sprite_colors: '11 1' }, { do: 'add_layer', kind: 'multicolor', name: 'All', x: 200, y: 40 }, { do: 'add_layer', kind: 'multicolor', name: 'Own', x: 200, y: 100, colors: '0 15' }]);
    expect(look(e, { cell: '204,44', layer: 'All' }).text).toMatch(/11 dark grey: \$d025, all sprites', 0 pixels\n {2}1 white: \$d026, all sprites', 0 pixels/); expect(look(e, { cell: '204,104', layer: 'Own' }).text).toMatch(/0 black: \$d025, this layer's, 0 pixels\n {2}15 light grey: \$d026, this layer's, 0 pixels/); expect(look(e, { cell: '44,44', picture: true }).image).toBeTruthy(); expect(look(e, { cell: '900,1' }).text).toContain('There is no cell and no sprite at 900,1.');
  });
  it('sprites and characters as bytes for a source, and no more than an answer has room for', async () => {
    const e = new Easel({ mode: 'sprites', cols: 1, rows: 1, hires: 1, multi: 1 }); await e.draw([{ do: 'pixels', layer: 'Hires', origin: 'sprite 1', rows: ['7.......7'] }, { do: 'pixels', layer: 'Multicolour', origin: 'sprite 1', rows: [`${e.doc.mc[0].toString(16)}2${e.doc.mc[1].toString(16)}.`] }]);
    expect(look(e, { data: true, layer: 'Hires' }).text).toMatch(/64 bytes each, the last one its colour:\n {2}\/\/ sprite 1, colour 7 yellow\n {2}\.byte \$80,\$80,\$00,(\$00,){12}\$00\n(.*\n){2} {2}\.byte (\$00,){15}\$07$/); const m = look(e, { data: true, layer: 'Multicolour' }).text; expect(m).toContain('.byte $6c,$00,$00'); expect(m).toMatch(/\$82$/); expect(m).toContain(`$d025 is ${e.doc.mc[0]}, $d026 ${e.doc.mc[1]}`);
    const c = new Easel({ mode: 'text', sheet: true }); await c.draw({ do: 'pixels', origin: 'char 1', rows: ['1{8}', '1......1'] }); expect(look(c, { data: true }).text).toContain('  .byte $ff,$81,$00,$00,$00,$00,$00,$00  // $01'); const s = new Easel({ mode: 'text', cols: 4, rows: 2 }); await s.draw({ do: 'rect', x: 8, y: 0, w: 8, h: 8, fill: 5 }); expect(look(s, { data: true }).text).toMatch(/The screen's codes, 4 a row:\n {2}\.byte .*\n {2}\.byte .*\nColour RAM:\n {2}\.byte \$..,\$05,/);
    expect(look(multi(), { data: true }).text).toContain('a bitmap is too much for an answer'); const big = new Easel({ mode: 'text' }); await big.draw({ do: 'spray', points: '0,0 319,199', r: 90, color: 1, dots: 9000 }); expect(look(big, { data: true }).text.length).toBeLessThan(40_000);
  });
  /** the steps of paint_draw that the pixels' text is */
  const again = (t: string): object[] => { const out: { do: string; rows: string[] }[] = []; for (const l of t.split('\n')) { const x = /from x (-?\d+) on/.exec(l), o = /origin "(sprite \d+)"/.exec(l), into = / the (first|second) picture/.exec(l); if (l.startsWith('The ')) continue; if (x || o) out.push({ do: 'pixels', rows: [], ...(x ? { x: Number(x[1]) } : { origin: o![1] }), ...(into ? { into: into[1] } : {}) }); else if (/^ *\d+: /.test(l)) out[out.length - 1].rows.push(l.trim()); } return out; };
  it('pixels that are the same picture when they are drawn again, in every mode', async () => {
    for (const mode of PAINT_MODE_LIST) await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 1e9 }), async (seed) => {
      const size = PAINT_MODE_LIST.indexOf(mode) % 2 ? { cols: 2, rows: 2 } : { cols: 3, rows: 1 }, e = new Easel({ mode, ...size, hires: 1, multi: 1 }), l = e.doc.layers[seed % e.doc.layers.length]; e.st = { ...e.st, layer: l.id };
      let r = seed; const next = (n: number): number => { r = (r * 1103515245 + 12345) & 0x7fffffff; return (r >> 8) % n; }; const cel = celOf(e.doc, 0, l), area = e.doc.mat ? {} : { area: `${next(40) * 8},${next(20) * 8},64,40` };
      const px = cel.px.map(() => (next(3) ? next(16) : 255)), px2 = cel.px2?.map(() => (next(3) ? next(16) : 255)); e.st = { ...e.st, doc: { ...e.doc, frames: [{ ...e.doc.frames[0], cels: { ...e.doc.frames[0].cels, [l.id]: { ...cel, px, ...(px2 ? { px2 } : {}) } } }] } };
      if (e.doc.w < 320 && !e.doc.mat) delete (area as { area?: string }).area;
      const t = look(e, { pixels: true, ...area }).text, steps = again(t), d = new Easel({ mode, ...size, hires: 1, multi: 1 }); expect(steps.length, mode).toBeGreaterThan(0); d.st = { ...d.st, layer: d.doc.layers[seed % d.doc.layers.length].id }; await d.draw(steps); expect(again(look(d, { pixels: true, ...area }).text), mode).toEqual(steps);
      if (!('area' in area)) { expect(rows(d.doc, { layer: l.name })).toEqual(rows(e.doc, { layer: l.name })); if (px2) expect(rows(d.doc, { layer: l.name, second: true })).toEqual(rows(e.doc, { layer: l.name, second: true })); }
    }), { numRuns: 4, seed: 7 });
  }, 40_000);
  it('and says what it cannot show', async () => {
    const e = multi(); expect(look(e, { frames: '9', as: 'x', into: 'first', area: '1,2,3' })).toEqual({ isError: true, text: ['frames: there is no frame 9: there is one frame', 'as: "x" is none of c64, drawn', 'area: "1,2,3": a part is written "x,y,w,h": where it begins, and how wide and high it is', 'into: Multicolour has one picture, and not two in turn'].join('\n') });
    expect(look(e, { area: '900,0,4,4' })).toMatchObject({ isError: true, text: expect.stringContaining('900,0 4 × 4 is outside what there is of the picture') }); expect(look(e, { area: 'selection' })).toMatchObject({ isError: true, text: 'area: nothing is selected in Paint' }); const h = hires(); expect(look(h, { pixels: true }).text).toContain('pixels: they are 64000, and an answer has 40000 at most'); expect(look(h, { pixels: true, area: '0,0,8,2' }).text).toContain('from x 0 on:\n0: ........\n1: ........');
  });
});

describe('paint_kit', () => {
  const mine: PaintBrush = { ...builtBrushes()[0], id: 'own:1', name: 'Moss', ink: undefined }, dusk = { name: 'Dusk', rgb: convColors('pepto').map(c => [...c]) as never };
  it('has all there is to draw with, or a part of it', () => {
    const e = new Easel({ mode: 'mc' }, env({ brushes: [mine], palettes: [dusk] })), kit = (o: unknown = {}) => mcpPaintKit(o, e.st, e.env_), all = kit().text;
    for (const k of Object.keys(PNT_DRAWS)) expect(all).toContain(`\n- ${k}: `); for (const k of Object.keys(PNT_EDITS)) expect(all).toContain(`\n- ${k}: `); for (const x of PAINT_EFFECTS) expect(all).toContain(`- ${x.value}: `); for (const b of builtBrushes()) expect(all).toContain(`- "${b.name}" (Mimir's)`); for (const m of PAINT_MODE_LIST) expect(all).toContain(`- ${m}: `);
    for (const s of ['"Moss" (the user\'s own)', '"Dusk" (the user\'s own)', 'c64, c64low, Silkscreen', 'HOW A PICTURE IS MADE', '0 black #000000']) expect(all).toContain(s); expect(all).not.toMatch(/undefined|NaN|\bnull\b/); expect(all.length).toBeLessThan(30_000);
    for (const about of ['draw', 'edit', 'modes', 'brushes', 'palettes', 'advice']) { const t = kit({ about }).text; expect(all, about).toContain(t); expect(t.length).toBeLessThan(all.length); } expect(kit({ about: 'fonts' })).toEqual({ isError: true, text: 'about: "fonts" is none of all, draw, edit, modes, brushes, palettes, advice' });
  });
});

describe('paint_play', () => {
  it('plays, stops, and goes to a frame, a layer, a clip or a part that is selected', async () => {
    const e = multi(), show = (o: object) => mcpPaintShow(e.st, o), wrong = (o: object): string[] => { const r = show(o); return 'problems' in r ? r.problems : []; }; expect(wrong({ do: 'play' })).toEqual(['do: there is one frame, and nothing to play (paint_edit: add_frames)']);
    await e.edit([{ do: 'add_frames', count: 3, clip: 'Walk' }, { do: 'add_layer', name: 'Top' }]); expect(show({ do: 'play' })).toMatchObject({ do: 'play', clip: null, frame: null, layer: null, sel: undefined, text: '' }); expect(show({ do: 'play', clip: 'walk' })).toMatchObject({ clip: 0, text: 'the clip "Walk"' }); expect(show({ do: 'play', clip: 'ALL' })).toMatchObject({ clip: -1, text: 'all the frames' }); expect(show({ do: 'stop' })).toMatchObject({ do: 'stop' });
    const s = show({ do: 'show', frame: 3, layer: 1, select: '10,20,30,8' }); expect(s).toMatchObject({ frame: 2, layer: e.doc.layers[1].id, text: 'frame 3, layer "Top", 10,20 30 × 8 selected', sel: { x: 10, y: 20, w: 30, h: 8 } }); expect('sel' in s && s.sel!.on.every(v => v === 1)).toBe(true); expect(show({ do: 'show', select: 'none' })).toMatchObject({ sel: null, text: 'nothing selected' });
    const p = show({ do: 'show', select: 'M10 10 L30 10 L10 30 Z' }); expect(p).toMatchObject({ sel: { x: 10, y: 10 } }); if ('sel' in p) { expect(p.sel!.w).toBeLessThanOrEqual(22); expect(p.sel!.on.some(v => !v)).toBe(true); }
    expect(wrong({ do: 'show' })).toEqual(['do: show what? frame, layer, clip or select']); expect(wrong({ do: 'show', frame: 9, clip: 'Run', layer: 'x', select: '1,2' })).toEqual(['layer: there is no layer "x": they are 1 "Top", 2 "Layer 1"', 'clip: there is no clip called "Run": "Walk"', 'frame: 9 is outside 1 to 4', expect.stringContaining('select: "1,2": a part is written "x,y,w,h"')]); expect(wrong({ do: 'dance' })).toEqual([expect.stringContaining('do: "dance" is none of play, stop, show')]);
  });
});

describe('paint_file', () => {
  const order = (e: Easel, o: object): McpPaintOrder => { const r = mcpPaintOrder(e.st, o, []); if ('problems' in r) throw new Error(r.problems.join('\n')); return r; }, wrong = (e: Easel, o: object): string[] => { const r = mcpPaintOrder(e.st, o, []); return 'problems' in r ? r.problems : []; };
  it('makes a picture of every mode, with what is asked for', () => {
    const e = multi(), made = (o: object): PaintDoc => { const r = order(e, { do: 'new', ...o }); if (r.do !== 'new') throw new Error(r.do); return r.doc; };
    for (const mode of PAINT_MODE_LIST) expect(made({ mode }).mode).toBe(mode); expect(made({})).toMatchObject({ mode: 'mc', name: 'Untitled', w: 320, h: 200, bg: 0, palette: e.doc.palette }); expect(made({ mode: 'hires', name: 'Map', border: 'red', open_border: 'all', palette: 'colodore' })).toMatchObject({ name: 'Map', border: 2, ends: true, side: true, palette: 'colodore' });
    expect(made({ mode: 'sprites', cols: 2, rows: 3, hires: 2, multicolor: 1, tall: true }).layers.map(l => l.sprites!.mc)).toEqual([true, false, false]); expect(made({ mode: 'sprites', multicolor: 2 }).layers).toHaveLength(2); expect(made({ mode: 'sprites' }).mat).toMatchObject({ cols: 3, rows: 2 }); expect(made({ mode: 'ecm', charset: true })).toMatchObject({ sheet: true, w: 128, h: 32 }); expect(made({ mode: 'mctext', cols: 20, rows: 4 })).toMatchObject({ w: 160, h: 32 }); expect(made({ mode: 'hires', format: 'doodle' }).format).toBe('doodle');
    const r = mcpPaintOrder(e.st, { do: 'new', palette: 'dusk' }, [{ name: 'Dusk', rgb: convColors('colodore').map(c => [...c]) as never }]); expect(r).toMatchObject({ doc: { paletteName: 'Dusk', palette: paletteId({ name: 'Dusk', rgb: convColors('colodore').map(c => [...c]) as never }) } });
    expect(wrong(e, { do: 'new', mode: 'mc', cols: 3, charset: true, hires: 1, format: 'doodle', palette: 'Mist' })).toEqual([expect.stringContaining('cols: it is for characters and sprites, and not for mc'), expect.stringContaining('charset: it is for characters, and not for mc'), expect.stringContaining('hires: it is for sprites, and not for mc'), expect.stringContaining('format: "doodle" is none of'), expect.stringContaining('palette: there is none called "Mist"')]);
    expect(wrong(e, { do: 'new', mode: 'fli', background: 3 })).toEqual([expect.stringContaining('keeps none, and it is black then')]); expect(wrong(e, { do: 'new', mode: 'sprites', hires: 0, multicolor: 0 })).toEqual(['hires, multicolor: one layer at least']); expect(wrong(e, { do: 'new', mode: 'sprites', border: 1, open_border: 'all' })).toEqual([expect.stringContaining('border: this picture has none'), expect.stringContaining('open_border: ')]); expect(wrong(e, { do: 'new', mode: 'mctext', charset: true, cols: 4 })).toEqual([expect.stringContaining('cols: a charset has as many characters as its mode')]);
  });
  it('opens what the library, the program, the Assembler project or the user has', () => {
    const e = multi(); expect(order(e, { do: 'open' })).toEqual({ do: 'open', from: 'user', name: '', item: null }); expect(order(e, { do: 'open', from: 'library', name: 'Dragon' })).toMatchObject({ from: 'library', name: 'Dragon' }); expect(order(e, { do: 'open', address: '$2000', multicolor: true })).toEqual({ do: 'open', from: 'program', name: '', item: { address: '$2000', multicolor: true } });
    expect(wrong(e, { do: 'open', from: 'library' })).toEqual(['name: the name of the library\'s item']); expect(wrong(e, { do: 'open', from: 'assembler' })).toEqual([expect.stringContaining('name: the file, as asm_read lists it')]); expect(wrong(e, { do: 'open', from: 'program' })).toEqual([expect.stringContaining('address: where the graphics are')]); expect(wrong(e, { do: 'open', from: 'user', name: 'C:\\secret.txt', screen: '$400' })).toEqual([expect.stringContaining('name: the user picks the file'), 'screen: it is for from: "program"']);
  });
  it('exports what the mode has, into the project\'s folder or where the user says', async () => {
    const e = multi(); expect(order(e, { do: 'export' })).toMatchObject({ as: 'c64', ids: ['c64'], ext: 'kla', file: '', replace: false, how: { frames: [0] } }); expect(order(e, { do: 'export', as: 'c64', file: 'gfx\\title', replace: true })).toMatchObject({ file: 'gfx/title.kla', replace: true }); expect(order(e, { do: 'export', file: 'Title.KOA' })).toMatchObject({ file: 'Title.KOA' }); expect(order(e, { do: 'export', as: 'kickass', file: 'show.s' })).toMatchObject({ file: 'show.s', ext: 'asm' });
    for (const file of ['../x.kla', 'a/../../x.kla', '/x.kla', 'C:\\x.kla', 'c:x.kla', '\\\\pc\\x.kla', '.git/x.kla', 'a/.GIT/x.kla', 'a//x.kla', 'a/', './x.kla', 'x?.kla', 'CON:']) expect(wrong(e, { do: 'export', file }), file).toEqual([expect.stringContaining('is no file in the project\'s folder')]);
    expect(order(e, { do: 'export', file: 'a\u0000b\n.kla' })).toMatchObject({ file: expect.stringMatching(/^[\w ]+\.kla$/) });
    for (const file of ['x.exe', 'x.bat', 'x.js', 'x.kla.cmd', 'x.prg', 'x.asm']) expect(wrong(e, { do: 'export', file }), file).toEqual([expect.stringMatching(/^file: a \.\w+ file is none of these: \.kla, \.koa$/)]);
    expect(wrong(e, { do: 'export', as: 'chars', replace: true })).toEqual(['replace: it is for file', expect.stringContaining('as: Multicolour has no chars: c64, prg, kickass, 64tass, png, gif, sheet')]); expect(wrong(e, { do: 'export', as: 'c64', scale: 3 })).toEqual([expect.stringContaining('scale: it is for a PNG or a GIF')]); expect(wrong(e, { do: 'save', file: 'x.kla' })).toEqual(['save takes no file']);
    await e.edit([{ do: 'add_layer', kind: 'hires', name: 'Gull' }, { do: 'add_frames', count: 4, clip: 'Fly', way: 'pingpong' }]); expect(order(e, { do: 'export', as: 'layer', layer: 'Gull' })).toMatchObject({ as: 'layer', ext: 'mspr', label: 'the sprites of "Gull"' }); expect(wrong(e, { do: 'export', as: 'layer', layer: 'Layer 1' })).toEqual([expect.stringContaining('"Layer 1" has no sprites')]); expect(wrong(e, { do: 'export', as: 'png', layer: 'Gull' })).toEqual(['layer: it is for as: "layer" and "animation"']);
    // what moves is the clip that is chosen as it goes, unless frames are named
    expect(order(e, { do: 'export', as: 'gif', scale: 3, clear: true, border: true })).toMatchObject({ how: { frames: [1, 2, 3, 4, 3, 2], scale: 3, clear: true, border: true, loop: true } }); expect(order(e, { do: 'vice', frames: '2-3', loop: false })).toMatchObject({ how: { frames: [1, 2], loop: false } }); expect(order(e, { do: 'ultimate', frames: 'fly' })).toMatchObject({ how: { frames: [1, 2, 3, 4, 3, 2] } }); expect(order(e, { do: 'export', as: 'png' })).toMatchObject({ how: { frames: [1] } });
    expect(order(e, { do: 'export', as: 'prg', fast: true })).toMatchObject({ how: { fast: true } }); expect(order(e, { do: 'vice' })).toMatchObject({ how: { fast: false } }); expect(wrong(e, { do: 'export', as: 'gif', fast: true })).toEqual([expect.stringContaining('fast: it is for a program or its source')]);
    const c = new Easel({ mode: 'mctext', cols: 10, rows: 4 }); expect(['chars', 'screen', 'colors'].map(as => order(c, { do: 'export', as })).map(o => (o.do === 'export' ? `${o.ids[0]} ${o.ext}` : ''))).toEqual(['chars 64c', expect.stringContaining('screen '), expect.stringContaining('colours ')]); const s = new Easel({ mode: 'sprites' }); expect(order(s, { do: 'export', as: 'sprites', file: 'a.bin' })).toMatchObject({ file: 'a.bin', ext: 'spr' }); expect(wrong(s, { do: 'export', as: 'layer' })).toEqual([expect.stringContaining('are saved together')]);
    expect(order(e, { do: 'palette' })).toEqual({ do: 'palette', to: 'vpl', keep: false }); expect(order(e, { do: 'palette', as: 'ultimate', keep: true })).toEqual({ do: 'palette', to: 'ultimate', keep: true }); expect(wrong(e, { do: 'palette', keep: true })).toEqual(['keep: it is for as: "ultimate"']); expect(wrong(e, { do: 'burn' })).toEqual([expect.stringContaining('do: "burn" is none of new, open')]);
  });
  it('exports the animation of the sprites for a program\'s own code, of all its layers or of one, and says why there is none', async () => {
    const e = multi(), anim = (o: object = {}) => ({ do: 'export', as: 'animation', ...o });
    expect(wrong(e, anim())).toEqual(['as: it has no sprites that are seen: an animation is of sprites']);
    await e.edit([{ do: 'add_layer', kind: 'hires', name: 'Gull' }, { do: 'add_frames', count: 4, clip: 'Fly', way: 'pingpong' }]);
    expect(wrong(e, anim())).toEqual(['as: there is no sprite animation in it: there is nothing drawn in its sprites']);
    await e.draw({ do: 'rect', x: 0, y: 0, w: 4, h: 4, color: 'white' }, { layer: 'Gull', origin: 'layer' });
    expect(order(e, anim())).toMatchObject({ as: 'animation', ids: ['anim'], ext: 'msan', file: '', label: 'a sprite animation', how: { frames: [0] } });
    expect(order(e, anim({ file: 'sprites/gull', replace: true }))).toMatchObject({ file: 'sprites/gull.msan', replace: true });
    expect(wrong(e, anim({ file: 'gull.spr' }))).toEqual([expect.stringMatching(/^file: a \.spr file is none of these: \.msan/)]);
    // (one layer of sprites: it is the same animation by its name)
    expect(order(e, anim({ layer: 'Gull' }))).toMatchObject({ ids: ['anim'], label: 'a sprite animation of "Gull"' });
    expect(wrong(e, anim({ layer: 'Layer 1' }))).toEqual(['layer: "Layer 1" has no sprites']);
    expect(wrong(e, anim({ frames: '1-2' }))).toEqual([expect.stringMatching(/^frames: an animation has all of them/)]);
    await e.edit([{ do: 'add_layer', kind: 'hires', name: 'Fish' }]);
    await e.draw({ do: 'rect', x: 0, y: 0, w: 4, h: 4, color: 'red' }, { layer: 'Fish', origin: 'layer' });
    const fish = e.doc.layers.find(l => l.name === 'Fish')!.id;
    expect(order(e, anim({ layer: 'Fish' }))).toMatchObject({ ids: [`anim:${fish}`], ext: 'msan', label: 'a sprite animation of "Fish"' });
    expect(wrong(new Easel({ mode: 'sprites', cols: 3, rows: 3 }), anim({ layer: 1 }))).toHaveLength(1);
    expect(wrong(e, { do: 'export', as: 'chars' })).toEqual([expect.stringContaining('has no chars: c64, layer, animation, prg')]);
  });
  it('of anything at all is read or refused, and a file never leaves the folder', () => {
    const e = new Easel({ mode: 'mc' }), any = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
    fc.assert(fc.property(fc.record({ do: fc.constantFrom('new', 'open', 'export', 'save', 'vice', 'palette', 'x'), as: fc.oneof(fc.constantFrom('c64', 'png', 'prg', 'layer', 'animation'), any), mode: fc.oneof(fc.constantFrom(...PAINT_MODE_LIST), any), frames: any, file: fc.oneof(fc.constantFrom('a.kla', 'b/c'), fc.string(), fc.stringOf(fc.constantFrom('.', '/', '\\', ':', 'a', 'k', '~'), { maxLength: 9 })), name: any, cols: any, background: any, scale: any }, { requiredKeys: ['do'] }), (o) => {
      const r = mcpPaintOrder(e.st, o, []); if ('problems' in r) { expect(r.problems.length).toBeGreaterThan(0); return; } if (r.do === 'export' && r.file) { expect(r.file).not.toMatch(/^[/\\]|^\w:|(^|\/)\.\.?(\/|$)|\\/); expect(r.file).toMatch(/\.[a-z0-9]+$/i); } if (r.do === 'new') compile(r.doc, 0);
    }), { numRuns: 600 });
  });
});

describe('the answer', () => {
  it('says what was done and shows the picture, or why nothing was', async () => {
    const e = multi(), was = e.doc, p = await e.draw({ do: 'rect', x: 0, y: 0, w: 8, h: 8, fill: 1 }), a = mcpPaintAnswer(p, 'done', was); expect(a.isError).toBeUndefined(); expect(a.text.split('\n')).toEqual(['Done in Paint, as one step the user can undo there (Ctrl+Z):', expect.stringMatching(/^- rect: /), expect.stringMatching(/^In the picture: frame 1 of "Untitled", as the C64 shows it: 0,0 320 × 200/), 'It is not saved in a file until the user or paint_file saves it.']); expect(picture(a.image!).at(0, 0)).toBe(hex(e.doc, 1));
    for (const [how, text] of [['declined', 'The user declined it in Mimir: nothing was changed.'], ['unanswered', 'The user did not answer in Mimir in time'], ['changed', 'The picture was changed in Paint while this was made ready'], ['readonly', 'Mimir is set to let MCP clients read only']] as const) { const n = mcpPaintAnswer(p, how, was); expect(n.isError).toBe(true); expect(n.image).toBeUndefined(); expect(n.text).toContain(text); expect(n.text).toContain('What was asked for:\n- rect: '); }
    const quiet = await e.draw({ do: 'rect', x: 0, y: 0, w: 8, h: 8, fill: 2 }, { picture: false }); expect(mcpPaintAnswer(quiet, 'done', was).image).toBeUndefined(); const none = await e.draw({ do: 'clear', within: '100,100,8,8' }); expect(mcpPaintAnswer(none, 'done', e.doc)).toEqual({ text: expect.stringMatching(/^There was nothing to change: the picture is as asked already\.\nWorth knowing:\n- step 1 \(clear\)/) });
    const full = hires(), two = mcpPaintAnswer(await full.draw({ do: 'pixels', x: 0, y: 0, rows: ['1234'] }), 'done', full.doc).text; expect(two).toMatch(/Worth knowing:\n- .*1 cell.*\n- All that is drawn is kept, .* room for\. paint_look shows where \(and cell what one has\), paint_edit's fix puts it right\n/);
    const b = await e.edit({ do: 'brush', name: 'Dot', from: '0,0,8,8' }), t = mcpPaintAnswer(b, 'done', e.doc); expect(t.text).toContain('Done in Paint (the picture itself is as it was):'); expect(t.text).toContain('Kept among the user\'s own brushes: "Dot".'); expect(t.text).not.toContain('not saved in a file');
    expect(mcpPaintWrong(['a', 'b'])).toEqual({ isError: true, text: 'Nothing was changed: 2 things are wrong in the call. Put them right and send all of it again:\n- a\n- b' });
  });
  it('shows twelve of many frames, and says where the change is', async () => {
    const e = hires(); await e.edit({ do: 'add_frames', count: 29 }); const was = e.doc, p = await e.draw({ do: 'line', points: '5,5 90,90', color: 1, drift: '3,0', frames: 'all' }), a = mcpPaintAnswer(p, 'done', was); expect(a.text).toContain('(12 of the 30 that were changed)'); expect(a.image).toBeTruthy(); expect(mcpPaintWhere(p)).toBe('in every frame');
    expect(mcpPaintWhere(await e.draw({ do: 'line', points: '9,5', color: 2, frames: '3-5' }))).toBe('in frames 3-5'); expect(mcpPaintWhere(await hires().draw({ do: 'line', points: '9,5', color: 2 }))).toBe('');
  });
});

it('a picture is never written over by what looks at it', async () => {
  const e = new Easel({ mode: 'mci' }); await e.draw({ do: 'gradient', points: '0,0 300,100', colors: '6 14 3 1' }); const all = allOf(e.doc); for (const o of [{}, { grid: true }, { pixels: true, area: '0,0,80,80' }, { cell: '4,4' }, { layer: 1 }, { border: true, as: 'drawn' }]) look(e, o); mcpPaintPicture(e.st, {}, idle); mcpPaintKit({}, e.st, e.env_); expect(allOf(e.doc)).toBe(all); expect(newPaint({ mode: 'mc' }).frames).toHaveLength(1);
});
