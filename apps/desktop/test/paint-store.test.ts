/* Paint's picture in the store (spec 10.12): what can be undone and for how long, what is only tried or not done yet, what is kept
 * for the next start, and what becomes of it when another picture comes while something is waited for. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaintKept } from '../src/lib/paint-keep';
const kept: PaintKept[] = [], disk = { full: false };
vi.mock('../src/lib/paint-keep', () => ({
  keptPaint: async () => ({ kept: null }), keepPaint: async (k: PaintKept) => { if (disk.full) throw new Error('the disk is full'); kept.push(k); }, keptBrushes: async () => [], keepBrushes: async () => undefined, keptPalettes: async () => [], keepPalettes: async () => undefined,
}));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined);
const { atFrame, doPaint, editPaint, framesInto, keepPaintNow, loadPaint, markFrames, openPaintDoc, paint, paintLost, redoPaint, savedPaint, setPaint, settled, settlePaint, settleWith, trialOf, undoPaint, UNDO_BYTES, unsettlePaint, usePaintLive, whichPicture } = await import('../src/store/paint');
const { addFrame, newPaint, setLayer, setTicks } = await import('@mimir/core');
type Doc = ReturnType<typeof newPaint>;

const pic = (name = 'p', frames = 1): Doc => { const d = newPaint({ mode: 'mc', name }); return frames > 1 ? addFrame(d, 1, 0, frames - 1) : d; };
/** something drawn in every frame: so many bytes each (no one reads them here) */
const drawn = (d: Doc, bytes: number): Doc => ({ ...d, frames: d.frames.map(f => ({ ...f, cels: { ...f.cels, l1: { px: { length: bytes } as Uint8Array } } })) });
const back = (c: number) => doPaint(`to ${c}`, s => ({ ...s.doc, bg: c }));
beforeEach(async () => { await loadPaint(); disk.full = false; openPaintDoc(pic()); kept.length = 0; });

describe('what can be undone', () => {
  it('as many steps as there are, and as many as their pixels have room for', () => {
    for (let i = 0; i < 450; i++) back(i % 2 ? 3 : 5);
    expect(paint().past.length).toBe(400);
    openPaintDoc(pic('long', 100));
    const one = Math.floor(UNDO_BYTES / 1000);
    for (let i = 0; i < 20; i++) editPaint(`${i}`, drawn(paint().doc, one));
    // (each step is a hundred frames: a tenth of what there is room for; the first has nothing to remember)
    expect([paint().past.length, paint().past[paint().past.length - 1].what]).toEqual([10, '19']);
    for (let i = 0; i < 30; i++) undoPaint();
    expect([paint().past.length, paint().future.length]).toEqual([0, 10]);
  });
  it('a step alone that is larger than all there is room for is one all the same', () => {
    const d = drawn(pic('l', 4), UNDO_BYTES);
    openPaintDoc(d); editPaint('all', drawn(d, 8));
    expect(paint().past.length).toBe(1);
    undoPaint(); expect(paint().doc.frames[3].cels.l1.px.length).toBe(UNDO_BYTES);
  });
  it('the name is its file\'s, whatever it was when the step was done', () => {
    openPaintDoc(pic('Untitled')); back(2);
    const { doc } = paint();
    savedPaint('town.mpnt', 'C:\\town.mpnt', doc, { ...doc, name: 'town' });
    expect([paint().doc.name, paint().dirty]).toEqual(['town', false]);
    undoPaint(); expect([paint().doc.name, paint().doc.bg, paint().dirty]).toEqual(['town', 0, true]);
    redoPaint(); expect([paint().doc.name, paint().doc.bg]).toEqual(['town', 2]);
  });
});

describe('what is not done yet', () => {
  it('is put down by whatever else is done, and left by Undo, which does no more than that', () => {
    const did: string[] = [], mine = { put: () => did.push('put'), drop: () => did.push('drop') };
    back(4); settleWith(mine); expect(usePaintLive.getState().held).toBe(true);
    undoPaint(); expect([did, paint().doc.bg, usePaintLive.getState().held]).toEqual([['drop'], 4, false]);
    settleWith(mine); back(5); expect(did).toEqual(['drop', 'put']);
    settleWith(mine); atFrame(0); expect(did).toEqual(['drop', 'put', 'put']);
    // (one that is done by itself is nobody's any more, and does not take another's place)
    const other = { put: () => did.push('other'), drop: () => undefined };
    settleWith(other); settled(mine); settlePaint(); expect(did[did.length - 1]).toBe('other');
  });
  it('what is only tried is seen, and no part of the picture: it is not kept before it is', async () => {
    openPaintDoc(pic('a', 3)); back(1); const was = paint().doc;
    const t = trialOf(), mine = { put: t.drop, drop: t.drop, tried: t.base }, tried = { ...was, bg: 9 };
    settleWith(mine); t.show('Effect', { doc: tried }); await keepPaintNow();
    expect([paint().doc.bg, kept[kept.length - 1].doc]).toEqual([9, was]);
    // (other frames are looked at meanwhile)
    markFrames(0, 2); atFrame(1); expect(paint().doc.bg).toBe(9);
    settled(mine); t.keep(); await keepPaintNow();
    expect([kept[kept.length - 1].doc, paint().past.length]).toEqual([tried, 2]);
  });
  it('tried, and something else is done: that is done with the picture as it was', () => {
    const t = trialOf(); settleWith({ put: t.drop, drop: t.drop, tried: t.base });
    t.show('Effect', { doc: { ...t.base.doc, border: 7 } }); back(2);
    expect([paint().doc.border, paint().doc.bg, paint().past.length]).toEqual([t.base.doc.border, 2, 1]);
    expect(unsettlePaint()).toBe(false);
  });
});

describe('another picture in its place', () => {
  it('is not the one whose file was written meanwhile', () => {
    back(3); const { doc } = paint(), of = whichPicture();
    openPaintDoc(pic('second'), { file: 'second.mpnt', path: 'C:\\second.mpnt' }); back(4);
    savedPaint('first.mpnt', 'C:\\first.mpnt', doc, { ...doc, name: 'first' }, of);
    expect([paint().file, paint().doc.name, paint().dirty]).toEqual(['second.mpnt', 'second', true]);
  });
  it('has the middle that strokes are mirrored around in its own middle', () => {
    setPaint({ sym: { x: true, y: false, turns: 1, cx: 40, cy: 30 } });
    openPaintDoc(newPaint({ mode: 'sprites', name: 's', cols: 2, rows: 1 })); expect([paint().sym.cx, paint().sym.cy, paint().sym.x]).toEqual([24, 10.5, true]);
    openPaintDoc(pic()); expect([paint().sym.cx, paint().sym.cy]).toEqual([160, 100]);
  });
});

describe('kept for the next start', () => {
  it('and when it cannot be, that is known', async () => {
    back(6); disk.full = true; await keepPaintNow();
    expect(paintLost()).toBe('the disk is full');
    disk.full = false; await keepPaintNow(); expect(paintLost()).toBeNull();
  });
});

describe('the frames that something goes into', () => {
  it('the one that is shown, or all of the clip; along them goes a stroke of the brush alone', () => {
    openPaintDoc({ ...setTicks(pic('a', 6), 0, 5, 4), clips: [{ name: 'walk', from: 1, to: 3, way: 'loop' }] });
    atFrame(2); setPaint({ onto: 'this', tool: 'brush' }); expect(framesInto()).toEqual([2]);
    setPaint({ onto: 'clip' }); expect(framesInto()).toEqual([0, 1, 2, 3, 4, 5]);
    setPaint({ onto: 'along' }); expect([framesInto(), framesInto(paint(), true)]).toEqual([[2], [0, 1, 2, 3, 4, 5]]);
    setPaint({ tool: 'line' }); expect(framesInto(paint(), true)).toEqual([2]);
    setPaint({ onto: 'clip' }); doPaint('still', s => setLayer(s.doc, 'l1', { still: true })); expect(framesInto()).toEqual([2]);
    setPaint({ onto: 'this' });
  });
});
