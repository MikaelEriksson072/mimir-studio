/* paint_edit (spec 13.11): what an AI client changes in a picture of Paint's beside what it draws in it: its colours and mode, its
 * layers, frames and clips, effects and movements, places with too many colours put right, and brushes and palettes of its own. */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { celOf, compile, convColors, effectFrames, layerGrid, layerOf, mcpPaintEdit, mergeDown, PAINT_EFFECTS, paletteId, reverseFrames, setBack, type McpPaintPlan } from '../src';
import { PNT_EDITS } from '../src/mcp-paint-edit';
import { allOf, Easel, env, rows, where } from './helpers/mcp-paint';

const multi = () => new Easel({ mode: 'mc', bg: 0 }), hires = () => new Easel({ mode: 'hires', bg: 0 }), sprites = () => new Easel({ mode: 'sprites', cols: 2, rows: 2, hires: 1, multi: 1 }), chars = () => new Easel({ mode: 'mctext', cols: 10, rows: 5 });
const names = (e: Easel): string[] => [...e.doc.layers].reverse().map(l => l.name);
/** a mark of its own in each frame, so that one can be told from another */
const marked = async (e: Easel, n: number): Promise<void> => { await e.edit({ do: 'add_frames', count: n - 1, empty: true }); await e.draw(Array.from({ length: n }, (_, i) => ({ do: 'pixels', x: 0, y: 0, rows: [(i + 1).toString(16)], frames: i + 1 }))); };
const order = (e: Easel): string => e.doc.frames.map((_, frame) => rows(e.doc, { frame, w: 1, h: 1 })[0]).join('');

describe('the picture', () => {
  it('has another name, background, border and shared colours, and its border opened', async () => {
    const e = multi(), p = await e.edit({ do: 'picture', name: 'Ship', background: 6, border: 'light blue', sprite_colors: '1 11', open_border: 'ends' });
    expect([e.doc.name, e.doc.bg, e.doc.border, e.doc.mc, e.doc.ends, e.doc.side]).toEqual(['Ship', 6, 14, [1, 11], true, false]);
    expect(p.lines).toEqual(['picture: called "Ship", background 6 blue, border 14 light blue, sprites share 1 white, 11 dark grey, the border opened above and below for sprites']);
    const c = chars(); await c.edit({ do: 'picture', shared: '11 12' }); expect(c.doc.ext.slice(0, 2)).toEqual([11, 12]);
    expect(await e.wrong('edit', [{ do: 'picture', shared: '1 2', lines: '1,2' }, { do: 'picture' }, { do: 'picture', background: 'none' }, { do: 'picture', border: 16, colour: 3 }])).toEqual([
      'step 1 (picture): lines: they are for background', expect.stringContaining('step 1 (picture): shared: '), 'step 2 (picture): picture: what of it? name, background, border, shared, sprite_colors or open_border', 'step 3 (picture): background: it has to be a colour, and not "none"', expect.stringContaining('step 4 (picture): picture takes no "colour"'), 'step 4 (picture): border: 16 is no colour: they are 0 to 15']);
    const s = sprites(); expect(await s.wrong('edit', [{ do: 'picture', border: 1, sprite_colors: '1 2 3' }])).toEqual([expect.stringContaining('border: this picture has none'), expect.stringContaining('two for all of them, or two for each of the 2 rows')]); await s.edit({ do: 'picture', sprite_colors: '1 2 3 4' }); expect(s.doc.mc).toEqual([1, 2, 3, 4]);
  });
  it('has a background for some lines alone where its format has one for each', async () => {
    const e = new Easel({ mode: 'fli' }); await e.edit([{ do: 'mode', format: 'bml' }, { do: 'picture', background: 3 }, { do: 'picture', background: 5, lines: '40,20' }]);
    expect(e.doc.bgs).toEqual(setBack({ ...e.doc, bgs: null, bg: 3 }, 5, { y: 40, h: 20 }).bgs); expect(await multi().wrong('edit', [{ do: 'picture', background: 5, lines: '40,20' }])).toEqual([expect.stringContaining('have a background for each line')]);
  });
  it('is in another mode or format, and no larger or smaller than it can be', async () => {
    const e = multi(); await e.draw({ do: 'rect', x: 0, y: 0, w: 80, h: 80, fill: 2 });
    const p = await e.edit({ do: 'mode', mode: 'hires' }); expect(e.doc.mode).toBe('hires'); expect(p.lines[0]).toMatch(/^mode: Hires/i); expect(where(e.doc, 2).size).toBe(6400);
    expect(await e.wrong('edit', [{ do: 'mode', mode: 'ifli', format: 'koala' }, { do: 'mode', mode: 'sprites' }, { do: 'size', cols: 3 }])).toEqual([expect.stringContaining('format: "koala" is none of'), expect.stringContaining('mode: "sprites" is none of'), expect.stringContaining('a bitmap is 320 × 200')]);
    const c = chars(); await c.edit([{ do: 'size', cols: 12, rows: 6 }, { do: 'mode', mode: 'ecm' }]); expect([c.doc.w, c.doc.h, c.doc.mode]).toEqual([96, 48, 'ecm']); expect(await c.wrong('edit', [{ do: 'mode', mode: 'mc' }, { do: 'size', cols: 41 }, { do: 'size', wide: true }])).toEqual([expect.stringContaining('is a whole screen, and this is 12 × 6 characters'), expect.stringContaining('cols: 41 is outside 1 to 40'), expect.stringContaining('they are sprites\'')]);
    const s = sprites(); await s.edit({ do: 'size', cols: 3, rows: 1, tall: true }); expect(s.doc.mat).toMatchObject({ cols: 3, rows: 1, tall: true, wide: false }); expect(await s.wrong('edit', [{ do: 'mode', mode: 'mc' }, { do: 'size', cols: 5 }])).toEqual([expect.stringContaining('a picture of sprites is always one'), expect.stringContaining('cols: 5 is outside 1 to 4')]);
    // (what a step makes is not there for those after it when it is wrong: that is said, where it is wrong)
    const after = '. (The steps after it were looked at without it: what is wrong in them can come of that)', made = [{ do: 'add_layer', kind: 'hires', name: 'Ship', color: 9 }, { do: 'layer', layer: 'Ship', behind: true }];
    expect(await e.wrong('edit', made)).toEqual([expect.stringMatching(/^step 1 \(add_layer\): add_layer takes no "color".*can come of that\)$/), expect.stringMatching(/^step 2 \(layer\): layer: there is no layer "Ship"/)]); expect((await e.wrong('edit', made.slice(0, 1)))[0]).not.toContain(after);
    expect((await e.wrong('edit', [{ do: 'add_sprites' }, made[1]]))[0]).toContain(after); expect((await e.wrong('edit', [{ do: 'layer', visible: 'no' }, { do: 'effect', effect: 'bounce' }])).join()).not.toContain(after);
  });
  it('has another palette: one there is, or a new one that is kept with a name', async () => {
    const mine = { name: 'Dusk', rgb: convColors('pepto').map((c, i) => (i === 6 ? [32, 48, 80] : [...c])) as never }, e = new Easel({ mode: 'mc' }, env({ palettes: [mine] }));
    await e.edit({ do: 'palette', name: 'dusk' }); expect([e.doc.palette, e.doc.paletteName]).toEqual([paletteId(mine), 'Dusk']);
    await e.edit({ do: 'palette', name: 'colodore' }); expect(e.doc.palette).toBe('colodore');
    const p = await e.edit({ do: 'palette', name: 'Night', rgb: '6=#203050 14=8090c0', saturation: 0.2 }); expect(p.palettes.map(x => x.name)).toEqual(['Night']); expect(e.doc.palette).toBe(paletteId(p.palettes[0])); expect(e.doc.paletteName).toBe('Night'); expect(convColors(e.doc.palette)[6]).not.toEqual(convColors('colodore')[6]);
    const q = await e.edit({ do: 'palette', rgb: Array.from({ length: 16 }, (_, i) => `#${(i * 0x111111).toString(16).padStart(6, '0')}`) }); expect(q.palettes).toEqual([]); expect(convColors(e.doc.palette)[15]).toEqual([255, 255, 255]); expect(convColors(e.doc.palette)[3]).toEqual([51, 51, 51]);
    expect(await e.wrong('edit', [{ do: 'palette' }, { do: 'palette', name: 'Mist' }, { do: 'palette', name: 'Dusk', hue: 0.1 }, { do: 'palette', rgb: '#000000 #ffffff' }, { do: 'palette', rgb: '16=#000000' }, { do: 'palette', warmth: 3 }])).toEqual([
      expect.stringContaining('which? name, or rgb'), expect.stringContaining('there is no palette "Mist"'), expect.stringContaining('there is a palette called "Dusk" already'), expect.stringContaining('there are 2'), expect.stringContaining('"16=#000000"'), expect.stringContaining('warmth: 3 is outside -1 to 1')]);
  });
});

describe('layers', () => {
  it('are put in, named, hidden, locked, moved, copied and taken away', async () => {
    const e = multi();
    await e.edit([{ do: 'add_layer', name: 'Sky' }, { do: 'add_layer', name: 'Sea', over: 'Layer 1' }]); expect(names(e)).toEqual(['Sky', 'Sea', 'Layer 1']); expect(layerOf(e.doc, e.st.layer)!.name).toBe('Sea');
    await e.edit([{ do: 'layer', layer: 1, name: 'Air', visible: false }, { do: 'layer', layer: 'Sea', locked: true }]); expect(e.doc.layers.find(l => l.name === 'Air')!.visible).toBe(false); expect(e.doc.layers.find(l => l.name === 'Sea')!.locked).toBe(true);
    await e.edit([{ do: 'move_layer', layer: 'Layer 1', to: 1 }, { do: 'copy_layer', layer: 'Air', name: 'Air 2' }]); expect(names(e)).toEqual(['Layer 1', 'Air 2', 'Air', 'Sea']);
    expect(await e.wrong('edit', [{ do: 'delete_layer', layer: 'Sea' }, { do: 'delete_layer' }, { do: 'add_layer', name: 'air' }, { do: 'layer', layer: 'Air', name: 'Sea' }, { do: 'layer', layer: 'Sea', still: true }, { do: 'layer', layer: 'Air' }, { do: 'layer', layer: 'Air', x: 3 }, { do: 'move_layer', layer: 1, to: 5 }])).toEqual([
      expect.stringContaining('"Sea" is locked'), expect.stringContaining('layer: which one?'), expect.stringContaining('there is a layer called "air" already'), expect.stringContaining('there is a layer called "Sea" already'), expect.stringContaining('"Sea" is locked'), expect.stringContaining('what of it?'), expect.stringContaining('"Air" is drawn in, and has no sprites'), expect.stringContaining('to: 5 is outside 1 to 4')]);
    await e.edit([{ do: 'layer', layer: 'Sea', locked: false }, { do: 'delete_layer', layer: 'Sea' }, { do: 'delete_layer', layer: 'Air' }, { do: 'delete_layer', layer: 'Air 2' }]); expect(names(e)).toEqual(['Layer 1']); expect(await e.wrong('edit', [{ do: 'delete_layer', layer: 1 }])).toEqual([expect.stringContaining('it is the only one')]);
  });
  it('of sprites have a place, a shape and colours, and a place of their own in some frames', async () => {
    const e = multi(), p = await e.edit([{ do: 'add_layer', kind: 'multicolor', name: 'Gull', x: 200, y: -30, cols: 2 }, { do: 'add_frames', count: 3 }, { do: 'layer', layer: 'Gull', x: 60, frames: '2-3' }]), at = () => [0, 1, 2, 3].map((f) => { const l = e.doc.layers.find(x => x.name === 'Gull')!, g = layerGrid(e.doc, l, celOf(e.doc, f, l)); return [g.x, g.y]; });
    expect(p.notes.join()).toContain('reaches into the border, which is closed'); expect(at()).toEqual([[200, -30], [60, -30], [60, -30], [200, -30]]);
    await e.edit({ do: 'layer', layer: 'Gull', y: 10 }); expect(at()).toEqual([[200, 10], [60, 10], [60, 10], [200, 10]]); await e.edit({ do: 'layer', layer: 'Gull', x: 90 }); expect(at()).toEqual([[90, 10], [90, 10], [90, 10], [90, 10]]);
    await e.edit({ do: 'layer', layer: 'Gull', multicolor: false, tall: true, behind: true }); expect(e.doc.layers.find(l => l.name === 'Gull')!.sprites).toMatchObject({ mc: false, tall: true, behind: true, cols: 2 });
    await e.edit([{ do: 'layer', layer: 'Gull', multicolor: true, colors: '3 4' }]); expect(e.doc.layers.find(l => l.name === 'Gull')!.sprites!.pairs).toEqual([3, 4]); await e.edit({ do: 'layer', layer: 'Gull', colors: 'shared' }); expect(e.doc.layers.find(l => l.name === 'Gull')!.sprites!.pairs).toBeUndefined();
    expect(await e.wrong('edit', [{ do: 'layer', layer: 'Gull', frames: 2 }, { do: 'layer', layer: 'Gull', multicolor: false, colors: '1 2' }, { do: 'layer', layer: 'Gull', x: 9999 }, { do: 'add_layer', kind: 'drawing', x: 3, colors: '1 2' }, { do: 'add_layer', kind: 'hires', colors: '1 2' }])).toEqual([expect.stringContaining('frames: they are for x and y'), expect.stringContaining('hires sprites share none'), expect.stringContaining('x: 9999 is outside'), expect.stringContaining('x, colors: they are for sprites'), expect.stringContaining('colors: hires sprites share none')]);
    await e.edit({ do: 'add_layer', kind: 'multicolor', name: 'Flag', rows: 2, colors: '1 2 3 4' }); expect(e.doc.layers.find(l => l.name === 'Flag')!.sprites!.pairs).toEqual([1, 2, 3, 4]);
    const s = sprites(); expect(await s.wrong('edit', [{ do: 'layer', layer: 'Hires', x: 3 }, { do: 'add_layer', kind: 'drawing' }, { do: 'add_layer', x: 3 }])).toEqual([expect.stringContaining('lie on each other, all alike'), expect.stringContaining('nothing but sprites'), expect.stringContaining('lie on each other, all alike')]); await s.edit([{ do: 'size', cols: 4 }]); expect(await s.wrong('edit', [{ do: 'add_layer', kind: 'hires' }])).toEqual([expect.stringContaining('eight sprites on a line')]);
  });
  it('are merged into the one behind them, as Paint does it, in every frame', async () => {
    const e = multi(); await marked(e, 3); await e.edit({ do: 'add_layer', name: 'Over' }); await e.draw({ do: 'rect', layer: 'Over', frames: '1-2', x: 20, y: 20, w: 8, h: 8, fill: 9 });
    const was = e.doc, over = was.layers.find(l => l.name === 'Over')!; await e.edit({ do: 'merge_down', layer: 'Over' });
    expect(names(e)).toEqual(['Layer 1']); expect(order(e)).toBe('123'); expect([0, 1, 2].map(frame => where(e.doc, 9, { frame }).size)).toEqual([32, 32, 0]); expect(allOf(e.doc)).toBe(allOf(mergeDown(was, over.id).doc)); expect(await e.wrong('edit', [{ do: 'merge_down', layer: 1 }])).toEqual([expect.stringContaining('it cannot be merged')]);
  });
});

describe('frames and clips', () => {
  it('are copies or empty, at their place, with a time and a clip', async () => {
    const e = multi(); await e.draw({ do: 'pixels', x: 0, y: 0, rows: ['7'] });
    const p = await e.edit({ do: 'add_frames', count: 3, time: 8, clip: 'Sail', way: 'pingpong' }); expect(order(e)).toBe('7777'); expect(e.doc.frames.map(f => f.ticks)).toEqual([5, 8, 8, 8]); expect(e.doc.clips).toEqual([{ name: 'Sail', from: 1, to: 3, way: 'pingpong' }]); expect([e.st.clip, e.st.frame]).toEqual([0, 1]); expect(p.frames).toEqual([1, 2, 3]);
    await e.edit({ do: 'add_frames', at: 1, empty: true }); expect(order(e)).toBe('.7777'); expect(e.doc.clips[0]).toMatchObject({ from: 2, to: 4 });
    await e.edit([{ do: 'time', time: 10 }, { do: 'time', frames: '1,3', time: 2 }]); expect(e.doc.frames.map(f => f.ticks)).toEqual([2, 10, 2, 10, 10]);
    expect(await e.wrong('edit', [{ do: 'add_frames', count: 600 }, { do: 'add_frames', at: 9 }, { do: 'add_frames', clip: 'sail' }, { do: 'add_frames', empty: true, copy_of: 1 }, { do: 'time', time: 0 }])).toEqual([expect.stringContaining('there would be 605 frames'), expect.stringContaining('at: 9 is outside 1 to 6'), expect.stringContaining('there is a clip called "sail" already'), expect.stringContaining('a copy or empty'), expect.stringContaining('time: 0 is outside')]);
  });
  it('are moved, turned around and taken away', async () => {
    const e = multi(); await marked(e, 8); expect(order(e)).toBe('12345678');
    await e.edit({ do: 'move_frames', frames: '5-8', to: 1 }); expect(order(e)).toBe('56781234'); expect(e.st.frame).toBe(0); await e.edit({ do: 'move_frames', frames: '1-2', to: 7 }); expect(order(e)).toBe('78123456'); await e.edit({ do: 'move_frames', frames: 1, to: 2 }); expect(order(e)).toBe('87123456');
    const was = e.doc; await e.edit({ do: 'reverse_frames', frames: '3-8' }); expect(order(e)).toBe('87654321'); expect(allOf(e.doc)).toBe(allOf(reverseFrames(was, 2, 7))); await e.edit({ do: 'reverse_frames' }); expect(order(e)).toBe('12345678');
    await e.edit({ do: 'delete_frames', frames: '2,4,8' }); expect(order(e)).toBe('13567');
    expect(await e.wrong('edit', [{ do: 'delete_frames', frames: 'all' }, { do: 'delete_frames' }, { do: 'move_frames', frames: '1,3', to: 1 }, { do: 'move_frames', frames: '1-3', to: 4 }, { do: 'reverse_frames', frames: 2 }])).toEqual([expect.stringContaining('they are all there are'), expect.stringContaining('which ones?'), expect.stringContaining('the frames have to follow each other'), expect.stringContaining('to: 4 is outside 1 to 3'), expect.stringContaining('one frame has no other order')]);
  });
  it('the frame that is shown stays the one it is when others before it go', async () => {
    const e = multi(); await marked(e, 6); e.st = { ...e.st, frame: 4 }; await e.edit({ do: 'delete_frames', frames: '1-2' }); expect(e.st.frame).toBe(2); expect(rows(e.doc, { frame: e.st.frame, w: 1, h: 1 })).toEqual(['5']);
  });
  it('clips are made, changed, renamed and taken away, and go with their frames', async () => {
    const e = multi(); await marked(e, 6); await e.edit([{ do: 'clip', name: 'Walk', frames: '1-4' }, { do: 'clip', name: 'Jump', frames: '5-6', way: 'once' }]); expect(e.st.clip).toBe(1);
    await e.edit({ do: 'clip', name: 'walk', way: 'back', rename: 'Run' }); expect(e.doc.clips).toEqual([{ name: 'Run', from: 0, to: 3, way: 'back' }, { name: 'Jump', from: 4, to: 5, way: 'once' }]); await e.edit({ do: 'clip', name: 'Run', frames: '2-3' }); expect(e.doc.clips[0]).toEqual({ name: 'Run', from: 1, to: 2, way: 'back' });
    expect(await e.wrong('edit', [{ do: 'clip', name: 'Fly' }, { do: 'clip', name: 'Run', rename: 'Jump' }, { do: 'clip', name: 'Run', way: 'round' }, { do: 'delete_clip', name: 'Fly' }, { do: 'clip', name: 'Fly', frames: '1,3' }])).toEqual([expect.stringContaining('there is no clip called "Fly": which frames'), expect.stringContaining('there is a clip called "Jump" already'), expect.stringContaining('way: "round" is none of'), expect.stringContaining('there is no clip called "Fly": "Run", "Jump"'), expect.stringContaining('have to follow each other')]);
    const p = await e.edit({ do: 'delete_frames', frames: 'Jump' }); expect(e.doc.clips.map(c => c.name)).toEqual(['Run']); expect(p.notes.join()).toContain('1 clip had no frames left and is gone'); await e.edit({ do: 'delete_clip', name: 'run' }); expect(e.doc.clips).toEqual([]); expect(e.st.clip).toBe(-1); expect(order(e)).toBe('1234');
  });
});

describe('what goes over frames', () => {
  it('an effect is the one Paint has, over the frames it names', async () => {
    for (const x of PAINT_EFFECTS) {
      const e = hires(); await e.edit({ do: 'add_frames', count: 5 }); await e.draw({ do: 'rect', x: 40, y: 40, w: 32, h: 24, fill: '2+7', frames: 'all' });
      const was = e.doc, l = was.layers[0]; await e.edit({ do: 'effect', effect: x.value, frames: '1-6', ...(x.value === 'cycle' ? { colors: '2 7' } : {}) });
      expect(allOf(e.doc), x.value).toBe(allOf(effectFrames(was, l.id, 0, 5, x.value, { amount: x.amount?.start ?? 0, dx: 1, dy: 0, rounds: 1, colours: x.value === 'cycle' ? [2, 7] : x.colours ? [1] : [], ease: 'even' }, null)));
    }
    const e = hires(); expect(await e.wrong('edit', [{ do: 'effect', effect: 'bob' }])).toEqual([expect.stringContaining('it goes over two frames at least')]); await e.edit({ do: 'add_frames', count: 3 }); expect(await e.wrong('edit', [{ do: 'effect', effect: 'sparkle' }, { do: 'effect', effect: 'bob', colors: '1 2' }, { do: 'effect', effect: 'cycle' }])).toEqual([expect.stringContaining('effect: "sparkle" is none of'), expect.stringContaining('colors: bob has none'), expect.stringContaining('colors: which colours?')]);
  });
  it('sprites move themselves, and what is drawn is moved in the layer', async () => {
    const e = multi(); await e.edit([{ do: 'add_layer', kind: 'hires', name: 'Ship', x: 10, y: 50 }, { do: 'add_frames', count: 4 }, { do: 'move', layer: 'Ship', dx: 40, dy: -8 }]); const l = e.doc.layers.find(x => x.name === 'Ship')!; expect([0, 1, 2, 3, 4].map((f) => { const g = layerGrid(e.doc, l, celOf(e.doc, f, l)); return [g.x, g.y]; })).toEqual([[10, 50], [20, 48], [30, 46], [40, 44], [50, 42]]);
    const d = hires(); await d.edit({ do: 'add_frames', count: 2 }); await d.draw([{ do: 'rect', x: 10, y: 10, w: 4, h: 4, fill: 1, frames: 1 }, { do: 'rect', x: 100, y: 10, w: 4, h: 4, fill: 2, frames: 1 }]); await d.edit({ do: 'move', dx: 20, within: '0,0,50,50', frames: 'all' });
    expect([0, 1, 2].map(frame => Math.min(...[...where(d.doc, 1, { frame })].map(k => Number(k.split(',')[0]))))).toEqual([10, 20, 30]); expect(where(d.doc, 2, { frame: 0 }).size).toBe(16);
    expect(await d.wrong('edit', [{ do: 'move' }, { do: 'move', dx: 3, within: '200,100,10,10' }, { do: 'move', dx: 3, frames: 1 }])).toEqual([expect.stringContaining('where to?'), expect.stringContaining('nothing is drawn there in frame 1'), expect.stringContaining('over two frames at least')]);
  });
});

describe('too many colours', () => {
  const full = async (e: Easel): Promise<Easel> => { await e.draw([{ do: 'pixels', x: 0, y: 0, rows: ['1234', '5671'] }, { do: 'rect', x: 40, y: 40, w: 16, h: 16, fill: 2 }]); return e; }, bad = (e: Easel, f = 0) => compile(e.doc, f).bad;
  it('are put right in the colours there are, or in dots of two', async () => {
    for (const how of ['near', 'bayer4', 'checker']) { const e = await full(hires()); expect(bad(e)).toBe(1); const p = await e.edit({ do: 'fix', how }); expect(bad(e), how).toBe(0); expect(p.lines[0]).toBe(`fix: 1 of 1 place with too many colours put right in frame 1 (${how})`); expect(where(e.doc, 2).size).toBeGreaterThanOrEqual(256); }
    const e = await full(hires()); await e.edit({ do: 'fix', how: 'near', within: '100,100,20,20' }); expect(bad(e)).toBe(1); const none = hires(), q = await none.edit({ do: 'fix', how: 'near' }); expect(q.lines).toEqual([]);
  });
  it('have what there is no room for on top as sprites, and nothing of the picture is lost', async () => {
    const e = hires(); await e.draw([{ do: 'rect', x: 100, y: 80, w: 24, h: 16, fill: 6 }, { do: 'pixels', x: 104, y: 84, rows: ['1111', '7777', '2222'] }]); const before = compile(e.doc, 0), p = await e.edit({ do: 'fix', how: 'sprites' });
    expect(before.bad).toBe(1); expect(compile(e.doc, 0).bad).toBeLessThanOrEqual(before.bad); expect(e.doc.layers.length).toBe(2); expect(e.doc.layers.some(l => l.sprites)).toBe(true); expect(p.lines[0]).toMatch(/^fix: .*sprites \d+ × \d+.* on top, "/); expect(layerOf(e.doc, e.st.layer)!.sprites).toBeTruthy();
    expect(await hires().wrong('edit', [{ do: 'fix', how: 'sprites' }])).toEqual([expect.stringContaining('no cell of the picture has too many colours')]); expect(await sprites().wrong('edit', [{ do: 'fix', how: 'sprites' }, { do: 'fix', how: 'background' }])).toEqual([expect.stringContaining('sprites lie over a whole screen'), expect.stringContaining('how: ')]);
  });
  it('are fewer with another background, or other shared colours', async () => {
    const e = multi(); await e.draw(Array.from({ length: 8 }, (_, i) => ({ do: 'pixels', origin: `cell ${i * 2},3`, rows: ['123', '123'] }))); expect(bad(e)).toBe(0); await e.draw(Array.from({ length: 8 }, (_, i) => ({ do: 'pixels', origin: `cell ${i * 2},3`, y: 4, rows: ['7'] }))); expect(bad(e)).toBe(8);
    const p = await e.edit({ do: 'fix', how: 'background' }); expect(bad(e)).toBe(0); expect([1, 2, 3, 7]).toContain(e.doc.bg); expect(p.lines[0]).toMatch(/^fix: background \d+ .*: 0 places with too many colours, and there were 8$/); const q0 = await e.edit({ do: 'fix', how: 'background' }); expect(q0.lines).toEqual([]); expect(q0.notes.join()).toContain('no background is better');
    // (two and two alike, as a multicolour character has them; 9 and 10 are not among the eight a character has of its own)
    const c = chars(); await c.draw({ do: 'pixels', x: 0, y: 0, rows: Array.from({ length: 40 }, () => '99aa'.repeat(20)) }); expect(bad(c)).toBe(50); const q = await c.edit({ do: 'fix', how: 'shared' }); expect(bad(c)).toBe(0); expect(c.doc.ext.slice(0, 2)).toEqual([9, 10]); expect(q.lines[0]).toContain('characters share 9 brown, 10 light red');
    expect(await multi().wrong('edit', [{ do: 'fix', how: 'shared' }, { do: 'fix', how: 'magic' }, { do: 'fix', how: 'background', frames: '1' }])).toEqual([expect.stringContaining('nothing in this picture shares colours'), expect.stringContaining('how: "magic" is none of near, ')]);
  });
  it('a layer is made again lighter and with a dither', async () => {
    const e = multi(); await e.draw({ do: 'rect', x: 0, y: 0, w: 64, h: 64, fill: 11 }); const p = await e.edit({ do: 'adjust', dither: 'bayer4', brightness: 0.15 }); expect(where(e.doc, 11).size).toBeLessThan(32 * 64); expect(p.lines[0]).toBe('adjust: "Layer 1", frame 1: dither bayer4, brightness 0.15'); expect(await multi().wrong('edit', [{ do: 'adjust' }])).toEqual([expect.stringContaining('nothing is drawn in "Layer 1" there')]);
  });
});

describe('brushes of its own', () => {
  it('are made of a part, of several frames, or of pictures beside each other, and drawn with afterwards', async () => {
    const e = hires(); await e.edit({ do: 'add_frames', count: 2 }); await e.draw([{ do: 'pixels', x: 10, y: 10, rows: ['123', '.5.'], frames: 1 }, { do: 'pixels', x: 10, y: 10, rows: ['321', '.5.'], frames: 2 }, { do: 'pixels', x: 10, y: 10, rows: ['777', '.5.'], frames: 3 }]);
    const was = e.doc, p: McpPaintPlan = await e.edit([{ do: 'brush', name: 'Leaf', from: '10,10,3,2', frames: 1 }, { do: 'brush', name: 'Spin', from: '10,10,3,2', frames: 'all' }, { do: 'brush', name: 'Two', from: '10,10,2,2', frames: 1, across: 2 }]);
    expect(p.doc).toBe(was); expect(p.frames).toEqual([]); expect(p.brushes.map(b => [b.name, b.w, b.h, b.frames.length])).toEqual([['Leaf', 3, 2, 1], ['Spin', 3, 2, 3], ['Two', 1, 2, 2]]);
    const d = new Easel({ mode: 'hires' }, env({ brushes: p.brushes })); await d.draw([{ do: 'stamp', brush: 'leaf', x: 50, y: 50 }, { do: 'stamp', brush: 'Spin', x: 80, y: 50, nth: 3 }]); expect(where(d.doc, 2).size).toBe(1); expect(where(d.doc, 7).size).toBe(3);
    expect(await d.wrong('edit', [{ do: 'brush', name: 'Leaf', from: '10,10,3,2' }, { do: 'brush', name: 'Air', from: '200,10,3,2' }, { do: 'brush', name: 'Air' }])).toEqual([expect.stringContaining('there is a brush called "Leaf" already'), expect.stringContaining('nothing is drawn in 200,10 3 × 2'), expect.stringContaining('from: which part?')]);
  });
});

describe('a call', () => {
  it('goes on from what the step before it left, is all or nothing, and leaves what it was given as it was', async () => {
    const e = multi(); await e.draw({ do: 'rect', x: 0, y: 0, w: 50, h: 50, fill: '2+3' }); const was = e.doc, all = allOf(was);
    expect(await e.wrong('edit', [{ do: 'add_layer', name: 'New' }, { do: 'layer', layer: 'New', visible: false }, { do: 'paint' }, { do: 'layer', layer: 'Old', visible: false }])).toEqual([expect.stringContaining('step 3: do: "paint" is none of picture, mode'), 'step 4 (layer): layer: there is no layer "Old": they are 1 "New", 2 "Layer 1"']);
    await e.edit([{ do: 'add_frames', count: 3 }, { do: 'effect', effect: 'shake' }, { do: 'add_layer', kind: 'hires' }, { do: 'mode', mode: 'hires' }, { do: 'fix', how: 'near', frames: 'all' }, { do: 'merge_down' }]); expect(allOf(was)).toBe(all); expect(e.doc.frames).toHaveLength(4);
  });
  it('that changes nothing is none', async () => { const e = multi(), p = await e.edit([{ do: 'picture', border: 0 }, { do: 'palette', name: e.doc.palette }, { do: 'layer', layer: 1, visible: true }]); expect(p.lines).toEqual([]); expect(p.doc).toBe(e.doc); });
  it('of anything at all is read or refused, never throws, and a picture that comes of it can be shown', async () => {
    const docs = [hires(), multi(), sprites(), new Easel({ mode: 'ifli' }), chars(), new Easel({ mode: 'ecm', sheet: true })];
    for (const d of docs) { await d.edit([{ do: 'add_frames', count: 3, clip: 'Run' }, ...(d.doc.mat ? [] : [{ do: 'copy_layer', name: 'Over' }])]); await d.draw([{ do: 'rect', x: 0, y: 0, w: 30, h: 20, fill: '2+7', frames: 'all' }]); }
    const num = (min: number, max: number) => fc.integer({ min, max }), name = fc.constantFrom('Run', 'Over', 'Layer 1', 'New', 'Hires'), good: Record<string, fc.Arbitrary<unknown>> = {
      name, layer: fc.oneof(name, num(1, 3)), over: num(1, 2), background: num(0, 15), border: num(0, 15), lines: fc.constant('10,20'), shared: fc.constantFrom('1 2', '1 2 3'), sprite_colors: fc.constant('4 5'), open_border: fc.constantFrom('all', 'none', 'ends', 'sides'), mode: fc.constantFrom('mc', 'hires', 'fli', 'afli', 'mci', 'mctext', 'text', 'ecm'), format: fc.constantFrom('koala', 'bml'), cols: num(1, 9), rows: num(1, 6), rgb: fc.constant('6=#203050'), hue: fc.constant(0.1), kind: fc.constantFrom('drawing', 'hires', 'multicolor'), x: num(-50, 340), y: num(-50, 220),
      visible: fc.boolean(), locked: fc.boolean(), still: fc.boolean(), wide: fc.boolean(), tall: fc.boolean(), behind: fc.boolean(), multicolor: fc.boolean(), colors: fc.constantFrom('1 2', 'shared', '2 7 1'), frames: fc.constantFrom('all', '1-2', 2, 'Run', '1,3'), to: num(1, 4), at: num(1, 5), count: num(1, 4), copy_of: num(1, 4), empty: fc.boolean(), time: num(1, 20), clip: fc.constantFrom('Jump', 'Fall'), way: fc.constantFrom('loop', 'back', 'right', 'up'), rename: fc.constant('Walk'), effect: fc.constantFrom(...PAINT_EFFECTS.map(x => x.value)), within: fc.constantFrom('0,0,20,20', 'M0 0 L20 0 0 20 Z'), amount: num(1, 8), rounds: num(1, 3), ease: fc.constantFrom('in', 'inout', 'even'), dx: num(-30, 30), dy: num(-30, 30), turn: num(-90, 180), size: fc.constantFrom(0.5, 2), keep: fc.boolean(),
      how: fc.constantFrom('near', 'bayer4', 'sprites', 'background', 'shared'), dither: fc.constantFrom('none', 'bayer4'), brightness: fc.constant(0.1), from: fc.constant('0,0,16,8'), across: num(1, 2), down: num(1, 2), step: fc.constantFrom('next', 'frame', 'random'),
    }, junk = fc.constantFrom<unknown>(null, 'x', '', -1, 1e9, [], {}, true), of = (k: string) => fc.oneof({ weight: 25, arbitrary: good[k] ?? fc.constant(undefined) }, { weight: 1, arbitrary: junk });
    const needs: Record<string, string[]> = { layer: ['layer'], delete_layer: ['layer'], delete_frames: ['frames'], move_frames: ['frames', 'to'], move_layer: ['to'], time: ['time'], clip: ['name', 'frames'], delete_clip: ['name'], effect: ['effect'], move: ['dx'], fix: ['how'], brush: ['name', 'from'] }, step = fc.constantFrom(...Object.keys(PNT_EDITS)).map(k => [k, PNT_EDITS[k].takes.filter(t => !needs[k]?.includes(t))] as const).chain(([k, may]) => fc.subarray(may, { maxLength: Math.min(3, may.length) }).chain(more => fc.record({ do: fc.constant(k), ...Object.fromEntries([...(needs[k] ?? []), ...more].map(t => [t, of(t)])) } as Record<string, fc.Arbitrary<unknown>>)));
    let made = 0; const kinds = new Set<string>();
    await fc.assert(fc.asyncProperty(num(0, docs.length - 1), fc.array(step, { minLength: 1, maxLength: 3 }), async (i, steps) => {
      const st = docs[i].st, was = allOf(st.doc), r = await mcpPaintEdit(st, { steps }, docs[i].env_); expect(allOf(st.doc)).toBe(was);
      if ('problems' in r) { expect(r.problems.length).toBeGreaterThan(0); return; }
      made++; for (const s of steps) kinds.add(String(s.do));
      expect(layerOf(r.doc, r.layer)).toBeTruthy(); expect(r.doc.frames[r.frame]).toBeTruthy(); expect(r.clip).toBeLessThan(r.doc.clips.length); for (const c of r.doc.clips) { expect(c.from).toBeGreaterThanOrEqual(0); expect(c.to).toBeLessThan(r.doc.frames.length); expect(c.to).toBeGreaterThanOrEqual(c.from); }
      for (const f of r.frames) expect(r.doc.frames[f]).toBeTruthy();
      compile(r.doc, r.frame); for (const l of r.doc.layers) for (const f of r.doc.frames) { const c = f.cels[l.id]; if (!c) continue; const g = layerGrid(r.doc, l, c); expect(c.px.length).toBe(g.w * g.h); if (c.px2) expect(c.px2.length).toBe(g.w * g.h); }
    }), { numRuns: 300, seed: 20270102 });
    expect(made).toBeGreaterThan(60); expect(kinds.size).toBeGreaterThan(15);
  }, 90_000);
});
