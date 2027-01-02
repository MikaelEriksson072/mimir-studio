/* The user's own brushes in Paint (spec 10.12): made of what is selected, in one frame or in all of a clip, where it becomes a
 * brush that moves, or of several pictures beside each other; kept by Mimir between starts. */
import { brushOf, celOf, layerGrid, layerOf, liftPiece, newBrushId, type BrushStep, type PaintBrush, type PaintSel } from '@mimir/core';
import { framesOfClip, paint, setPaint, settlePaint, shownFrame } from '../store/paint';
import { useBrushes } from './paint-draw';
import { keepBrushes, keptBrushes } from './paint-keep';
import { pntUi } from './paint-ui';
import { errorText } from './util';

let asked: Promise<void> | null = null, read = false;
/** those that are kept, with what was made before they were read; when they could not be, they are asked for again the next time */
export const loadBrushes = (): Promise<void> => asked ??= keptBrushes().then((own) => { read = true; useBrushes.setState(s => ({ own: [...own.filter(b => !s.own.some(x => x.id === b.id)), ...s.own] })); }, () => { asked = null; });
/** all of the user's own, from now on (nothing is written over those that could not be read) */
export async function putBrushes(own: readonly PaintBrush[]): Promise<void> {
  useBrushes.setState({ own });
  try { if (!read) { await loadBrushes(); if (!read) throw new Error('those that are kept cannot be read'); } await keepBrushes(useBrushes.getState().own); } catch (e) { pntUi.toast(`The brushes could not be kept: ${errorText(e)}`, 'err'); }
}
export interface NewBrush { name: string; of: 'frame' | 'clip' | 'cells'; across: number; down: number; step: BrushStep; spacing: number; scatter: number; apart: boolean }
/** the brush that what is selected makes, as it is asked for, or why it makes none */
export function brushFromSel(o: NewBrush, sel: PaintSel | null = paint().sel): PaintBrush | { problem: string } {
  const st = paint(), l = layerOf(st.doc, st.layer);
  if (!l) return { problem: 'there is no layer' };
  const [a, b] = framesOfClip(st), all = o.of === 'clip' ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [shownFrame()];
  const pieces = all.flatMap((f) => { const c = celOf(st.doc, f, l), p = liftPiece(c, layerGrid(st.doc, l, c), sel); return p ? [p] : []; });
  if (!pieces.length) return { problem: sel ? 'there is nothing drawn in what is selected' : 'there is nothing drawn in this layer' };
  return brushOf(pieces, { id: newBrushId(), name: o.name, step: o.step, spacing: o.spacing, scatter: o.scatter, apart: o.apart }, o.of === 'cells' ? o : null, sel);
}
/** kept, and drawn with from now on */
export async function addBrush(b: PaintBrush): Promise<void> { settlePaint(); await loadBrushes(); await putBrushes([...useBrushes.getState().own.filter(x => x.id !== b.id), b]); setPaint({ brush: b.id, tool: 'brush', brushInk: false }); }
export async function removeBrush(id: string): Promise<void> { await putBrushes(useBrushes.getState().own.filter(b => b.id !== id)); if (paint().brush === id) setPaint({ brush: null }); }
export const changeBrush = (id: string, p: Partial<PaintBrush>): Promise<void> => putBrushes(useBrushes.getState().own.map(b => (b.id === id ? { ...b, ...p } : b)));
/** what is selected drawn with at once, as it is: Ctrl+B */
export async function quickBrush(): Promise<void> {
  settlePaint();
  const own = useBrushes.getState().own, n = own.length + 1, b = brushFromSel({ name: `Brush ${n}`, of: 'frame', across: 1, down: 1, step: 'next', spacing: 0, scatter: 0, apart: false });
  if ('problem' in b) { pntUi.toast(`No brush was made: ${b.problem}`, 'info'); return; }
  await addBrush(b);
  pntUi.toast('What is selected is the brush now. It is kept among your own brushes', 'ok');
}
