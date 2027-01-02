/* Paint's files without a window (spec 10.12): which kind a picture is saved as and why, files as frames of the picture that is
 * open, and the palettes and brushes of the user's own, which are not written over when they could not be read. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileSaveRequest, FileSaveResult } from '../shared/ipc';
import type { PaintBrush, PaintPalette } from '@mimir/core';
const store = { broken: true, palettes: [] as readonly PaintPalette[], brushes: [] as readonly PaintBrush[] };
const read = <T,>(v: T): T => { if (store.broken) throw new Error('it does not answer'); return v; };
vi.mock('../src/lib/paint-keep', () => ({
  keptPaint: async () => ({ kept: null }), keepPaint: async () => undefined, keptBrushes: async () => read(store.brushes), keepBrushes: async (b: readonly PaintBrush[]) => { store.brushes = b; }, keptPalettes: async () => read(store.palettes), keepPalettes: async (p: readonly PaintPalette[]) => { store.palettes = p; },
}));
const asked: FileSaveRequest[] = [], answer: { f: (r: FileSaveRequest) => FileSaveResult | null } = { f: () => null };
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined);
vi.stubGlobal('kr', { onCloseAsked: () => undefined, onClosing: () => undefined, saveFile: async (r: FileSaveRequest) => { asked.push(r); return answer.f(r); } });
const { doPaint, openPaintDoc, paint, loadPaint, setPaint, undoPaint } = await import('../src/store/paint');
const { savePaint, savePaintAs, whyNotC64 } = await import('../src/lib/paint-files');
const { framesOf } = await import('../src/lib/paint-frames');
const { pntUi } = await import('../src/lib/paint-ui');
const { loadPalettes, palettesOf, putPalettes, usePalettes } = await import('../src/lib/paint-palettes');
const { putBrushes } = await import('../src/lib/paint-brushes');
const { addFrame, addLayer, celOf, isPaintFile, newPaint, openPaint, paintBytes, paletteId, setLayer, withCel } = await import('@mimir/core');
type Doc = ReturnType<typeof newPaint>;

const said: string[] = [];
pntUi.toast = (m) => { said.push(m); };
/** a picture with a block of one colour in a cell, so that they can be told apart */
const pic = (c: number, o: Partial<Parameters<typeof newPaint>[0]> = {}): Doc => { const d = newPaint({ mode: 'mc', name: `p${c}`, ...o }), px = celOf(d, 0, d.layers[0]).px.slice(); px.fill(c, 0, 4); return withCel(d, 0, 'l1', { px }); };
const first = (d: Doc, f: number, id = 'l1') => celOf(d, f, d.layers.find(l => l.id === id)!).px[0];
/** the second colour more than a cell has room for */
const full = (d: Doc): Doc => { const px = celOf(d, 0, d.layers[0]).px.slice(); for (let i = 0; i < 4; i++) for (let y = 0; y < 2; y++) px[y * 160 + i] = 1 + i + y * 4; return withCel(d, 0, 'l1', { px }); };
beforeEach(async () => { await loadPaint(); said.length = asked.length = 0; answer.f = () => null; });

describe('what a picture is saved as', () => {
  it('a C64\'s own file, when that has room for all of it; else why it has not', () => {
    const d = pic(2), two = addLayer(d, { name: 'over' }).doc;
    expect([d, two, addFrame(d, 1, 0), setLayer(d, 'l1', { visible: false }), setLayer(two, 'l1', { visible: false }), full(d)].map(whyNotC64)).toEqual([null, 'it has 2 layers', 'it has 2 frames', 'its layer is hidden', 'it has 2 layers', 'one place in it is not as a C64 can show it']);
    const mat = newPaint({ mode: 'sprites', name: 'm', cols: 2, rows: 1, hires: 2 });
    expect([whyNotC64(mat), whyNotC64(setLayer(mat, mat.layers[0].id, { visible: false }))]).toEqual([null, 'one of its layers is hidden']);
  });
  it('written in the file it has, or as what the file is named as: the kinds it can be are offered', async () => {
    openPaintDoc(pic(2), { file: 'town.kla', path: 'C:\\town.kla' });
    answer.f = r => ({ path: r.to ?? `C:\\${r.name}` });
    expect(await savePaint()).toBe(true); expect([asked[0].to, asked[0].kinds, asked[0].bytes.length]).toEqual(['C:\\town.kla', undefined, 10003]);
    answer.f = () => ({ path: 'C:\\new.mpnt' });
    expect(await savePaintAs()).toBe(true); expect([asked[1].name, asked[1].kinds?.map(k => [k.ext, isPaintFile(k.bytes)]), paint().file, paint().doc.name]).toEqual(['town.kla', [['mpnt', true]], 'new.mpnt', 'new']);
    await savePaintAs(); expect([asked[2].name, isPaintFile(asked[2].bytes), asked[2].kinds?.map(k => [k.ext, k.bytes.length])]).toEqual(['new.mpnt', true, [['kla', 10003]]]);
    openPaintDoc(pic(3)); await savePaint(); expect([asked[3].name, asked[3].kinds?.map(k => k.ext)]).toEqual(['p3.mpnt', ['kla']]);
  });
  it('one that has more than its file has room for becomes Paint\'s own, and that is said', async () => {
    openPaintDoc(pic(2), { file: 'town.kla', path: 'C:\\town.kla' }); doPaint('New layer', s => addLayer(s.doc, { name: 'x' }));
    answer.f = () => ({ path: 'C:\\town.mpnt' });
    expect(await savePaint()).toBe(true);
    expect([asked[0].name, asked[0].to, asked[0].title, asked[0].kinds]).toEqual(['town.mpnt', undefined, 'Save the picture as Paint\'s own file: it has 2 layers', []]);
    expect(said).toEqual(['Saved C:\\town.mpnt: Paint\'s own file, as it has 2 layers']);
  });
  it('named as what it cannot be it is not written, and is as unsaved as it was', async () => {
    openPaintDoc(pic(2)); doPaint('New layer', s => addLayer(s.doc, { name: 'x' }));
    answer.f = () => ({ path: 'C:\\x\\town.kla', unwritten: true });
    expect([await savePaintAs(), paint().file, paint().dirty]).toEqual([false, null, true]);
    answer.f = () => ({ path: 'C:\\x\\town.bmp', unwritten: true }); await savePaintAs();
    expect(said).toEqual(['town.kla was not saved: it has 2 layers, and a .kla file has no room for that. Export… writes what is seen as one', 'town.bmp was not saved: this picture is saved as .mpnt. Export… makes the other kinds of file']);
  });
});

describe('files as frames', () => {
  const kla = (c: number) => ({ name: `f${c}.kla`, bytes: paintBytes(pic(c), 0, 'c64'), path: null });
  it('come after the one that is shown, in the order of their names, and the clips go along', async () => {
    const d = addFrame(pic(1), 1, 0, 2);
    openPaintDoc({ ...d, clips: [{ name: 'all', from: 0, to: 2, way: 'loop' }, { name: 'end', from: 2, to: 2, way: 'once' }] }, { frame: 1 });
    await framesOf([kla(5), kla(2), { name: 'not.kla', bytes: new Uint8Array(3), path: null }]);
    expect([paint().doc.frames.map((_, f) => first(paint().doc, f)), paint().frame, paint().doc.clips.map(c => [c.from, c.to]), paint().past.length]).toEqual([[1, 1, 2, 5, 1], 2, [[0, 4], [4, 4]], 1]);
    expect(said[0]).toMatch(/^Not read: not\.kla: /); expect(said[1]).toBe('2 frames are added after frame 2');
    undoPaint(); expect(paint().doc.frames.length).toBe(3);
  });
  it('with layers and clips of their own; those of another mode, and those past the last there is room for, are left out and said', async () => {
    const own = addLayer(pic(6, { name: 'layers' }), { name: 'top' }), px = celOf(own.doc, 0, own.doc.layers[1]).px.slice(); px[0] = 7;
    const two: Doc = { ...addFrame(withCel(own.doc, 0, own.id, { px }), 1, 0), clips: [{ name: 'blink', from: 0, to: 1, way: 'loop' }] }, hires = newPaint({ mode: 'hires', name: 'h' });
    openPaintDoc(addFrame(pic(1), 1, 0, 597));
    expect(paint().doc.frames.length).toBe(598);
    await framesOf([{ name: 'a.mpnt', bytes: paintBytes(two, 0, 'paint'), path: null }, { name: 'b.art', bytes: paintBytes(hires, 0, 'c64'), path: null }, kla(3)]);
    const { doc } = paint(), top = doc.layers.find(l => l.name === 'top')!;
    expect([doc.frames.length, first(doc, 1), first(doc, 1, top.id), first(doc, 3), doc.clips]).toEqual([600, 6, 7, 1, [{ name: 'blink', from: 1, to: 2, way: 'loop' }]]);
    expect(said).toEqual(['1 is left out: of another mode or size, or with too many layers; 1 frame is left out: a picture has 600 at most', '2 frames are added after frame 1']);
  });
  it('another picture that came while they were read gets none of them', async () => {
    openPaintDoc(pic(1)); const wait = framesOf([kla(5)]); openPaintDoc(pic(2)); await wait;
    expect([paint().doc.frames.length, said]).toEqual([1, ['No frames were added: the picture was changed meanwhile']]);
  });
});

describe('palettes and brushes of the user\'s own', () => {
  const rgb = openPaint('x', new Uint8Array()) && Array.from({ length: 16 }, (_, i) => [i * 16, i, 0] as const) as unknown as PaintPalette['rgb'];
  const brush: PaintBrush = { id: 'u:1', name: 'dot', w: 1, h: 1, frames: [Uint8Array.of(1)], step: 'next', spacing: 0, scatter: 0, apart: false };
  it('are not written over while what is kept cannot be read, and are put beside it when it can', async () => {
    store.palettes = [{ name: 'Old', rgb }]; store.brushes = [{ ...brush, id: 'u:0', name: 'old' }];
    await loadPalettes(); await putPalettes([{ name: 'New', rgb }]); await putBrushes([brush]);
    expect([store.palettes.map(p => p.name), store.brushes.map(b => b.name), usePalettes.getState().why]).toEqual([['Old'], ['old'], 'those that are kept cannot be read']);
    expect(said.some(t => /^The brushes could not be kept/.test(t))).toBe(true);
    store.broken = false; await putPalettes(usePalettes.getState().own); await putBrushes([brush]);
    expect([store.palettes.map(p => p.name), store.brushes.map(b => b.name), usePalettes.getState().why]).toEqual([['Old', 'New'], ['old', 'dot'], null]);
  });
  it('two with the same colours are two in the list, and the picture\'s is the one it is called as', () => {
    const own = [{ name: 'One', rgb }, { name: 'Two', rgb }], id = paletteId(own[0]);
    expect([palettesOf(own, id, 'Two').now.name, palettesOf(own, id, '').now.name, palettesOf(own, id, 'Two').list.filter(p => p.id === id).map(p => p.key)]).toEqual(['Two', 'One', ['own:One', 'own:Two']]);
    expect([palettesOf([], id, 'Its').now, palettesOf(own, 'pepto', '').now.own]).toEqual([{ key: 'its', id, name: 'Its', own: true }, false]);
  });
});
setPaint({ tool: 'brush' });
