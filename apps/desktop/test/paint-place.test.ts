/* Where a layer's sprites are, pointed out in Paint's picture (spec 10.12): they follow the pointer and stay where it is let go, in
 * one step and in all the frames that are drawn in, and whatever else is done meanwhile leaves them where they were. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/paint-keep', () => ({ keptPaint: async () => ({ kept: null }), keepPaint: async () => undefined, keptBrushes: async () => [], keepBrushes: async () => undefined, keptPalettes: async () => [], keepPalettes: async () => undefined }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined);
const { atLayer, live, loadPaint, openPaintDoc, overOf, paint, setPaint, undoPaint } = await import('../src/store/paint');
const { isPlacing, placeAway, placeByPointer, placeHand, placeSprites } = await import('../src/lib/paint-float');
const { handNow } = await import('../src/lib/paint-hands');
const { pntUi } = await import('../src/lib/paint-ui');
const { addFrame, addLayer, celOf, layerGrid, layerOf, newPaint, setLayer, withCel } = await import('@mimir/core');
type Doc = ReturnType<typeof newPaint>;

const at = (x: number, y: number, right = false) => ({ x, y, right, shift: false, ctrl: false, alt: false, press: null });
/** where the sprites are in each frame, as the picture has them */
const where = (): number[][] => { const { doc } = paint(), l = layerOf(doc, 'l2')!; return doc.frames.map((_, f) => { const g = layerGrid(doc, l, celOf(doc, f, l)); return [g.x, g.y]; }); };
function open(frames = 1): void { const d = addLayer(newPaint({ mode: 'mc', name: 'p' }), { sprites: { x: 100, y: 60, mc: true } }).doc as Doc; openPaintDoc(frames > 1 ? addFrame(d, 1, 0, frames - 1) : d, { layer: 'l2' }); }
beforeEach(async () => { await loadPaint(); setPaint({ tool: 'brush', snap: false, onto: 'this' }); open(); });

describe('the sprites\' place pointed out', () => {
  it('they follow the pointer with their corner at it, and the VIC\'s numbers are said; let go they stay, as one step', () => {
    placeByPointer();
    expect([isPlacing(), handNow()]).toEqual([true, placeHand]);
    placeHand.over!(at(40.9, 30.2));
    expect([live().guide?.text, live().guide?.place, overOf(0)?.cel.x, overOf(0)?.cel.y]).toEqual(['X 64, Y 80', [40, 30], 40, 30]);
    expect([where(), paint().past.length]).toEqual([[[100, 60]], 0]);
    placeHand.down(at(40, 30)); placeHand.move!(at(-23.5, -34.5), []); placeHand.up!(at(-23.5, -34.5));
    expect([where(), paint().past.map(s => s.what), isPlacing(), live().over, live().guide, live().held]).toEqual([[[-24, -35]], ['Move sprites'], false, null, null, false]);
    expect(handNow()).not.toBe(placeHand);
    undoPaint(); expect(where()).toEqual([[100, 60]]);
  });
  it('in all the frames that are drawn in, each as far to the side', () => {
    open(3);
    const l = layerOf(paint().doc, 'l2')!;
    openPaintDoc(withCel(paint().doc, 2, 'l2', { ...celOf(paint().doc, 2, l), x: 120, y: 50 }), { layer: 'l2' });
    placeByPointer(); placeHand.down(at(10, 20)); placeHand.up!(at(10, 20));
    expect(where()).toEqual([[10, 20], [100, 60], [120, 50]]);
    undoPaint(); setPaint({ onto: 'clip' });
    placeByPointer(); placeHand.down(at(10, 20)); placeHand.up!(at(10, 20));
    expect(where()).toEqual([[10, 20], [10, 20], [30, 10]]);
  });
  it('at the corner of a cell while the tools keep to those, and never where nothing of them is seen', () => {
    setPaint({ snap: true }); placeByPointer(); placeHand.down(at(47.9, 33)); placeHand.up!(at(47.9, 33));
    expect(where()).toEqual([[40, 32]]);
    setPaint({ snap: false }); placeByPointer(); placeHand.down(at(-400, 900)); placeHand.up!(at(-400, 900));
    expect(where()).toEqual([[-48, 229]]);
  });
  it.each<[string, () => void]>([
    ['Esc', () => placeHand.cancel!()], ['the right button', () => { placeHand.down(at(1, 1, true)); placeHand.up!(at(1, 1, true)); }], ['the button once more', placeByPointer], ['Undo', undoPaint], ['another tool', () => setPaint({ tool: 'fill' })], ['another layer', () => atLayer('l1')],
  ])('%s leaves it, with the sprites where they were and nothing else undone', (_what, leave) => {
    placeSprites(90, null);
    placeByPointer(); placeHand.over!(at(5, 5)); leave();
    expect([isPlacing(), where(), paint().past.length, live().over, live().guide, live().held]).toEqual([false, [[90, 60]], 1, null, null, false]);
  });
  it('a pointer that goes out of the picture takes them back to where they are, and it goes on when it comes in again', () => {
    placeByPointer(); placeHand.over!(at(5, 5)); placeAway();
    expect([isPlacing(), live().over]).toEqual([true, null]);
    placeHand.over!(at(6, 7)); expect(live().guide?.place).toEqual([6, 7]);
  });
  it('not of a layer that is locked, which is said, nor of one that is drawn in', () => {
    const said: string[] = [], { toast } = pntUi;
    pntUi.toast = (m) => { said.push(m); };
    try {
      openPaintDoc(setLayer(paint().doc, 'l2', { locked: true }), { layer: 'l2' }); placeByPointer();
      expect([isPlacing(), said.length]).toEqual([false, 1]);
      atLayer('l1'); placeByPointer(); expect(isPlacing()).toBe(false);
    } finally { pntUi.toast = toast; }
  });
});
