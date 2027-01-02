/* The user's own brushes in Paint (spec 10.12): made of what is selected, in one frame or in all of a clip, where it becomes a
 * brush that moves, or of several pictures beside each other; kept by Mimir between starts. */
import { BRUSH_FRAMES_MAX, BRUSH_MAX, celOf, layerGrid, layerOf, liftPiece, NONE, tidyBrush, type BrushStep, type PaintBrush, type PaintSel, type Piece } from '@mimir/core';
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
/** a piece on the screen's pixels, in a box */
function spread(p: Piece, b: { x: number; y: number; w: number; h: number }): Uint8Array {
  const out = new Uint8Array(b.w * b.h).fill(NONE), { g } = p;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) { const sx = Math.floor((b.x + x - g.x) / g.pw), sy = Math.floor((b.y + y - g.y) / g.ph); if (sx >= 0 && sy >= 0 && sx < g.w && sy < g.h) out[y * b.w + x] = p.px[sy * g.w + sx]; }
  return out;
}
/** the brush that what is selected makes, as it is asked for, or why it makes none */
export function brushFromSel(o: NewBrush, sel: PaintSel | null = paint().sel): PaintBrush | { problem: string } {
  const st = paint(), l = layerOf(st.doc, st.layer);
  if (!l) return { problem: 'there is no layer' };
  const [a, b] = framesOfClip(st), all = o.of === 'clip' ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [shownFrame()];
  const pieces = all.flatMap((f) => { const c = celOf(st.doc, f, l), p = liftPiece(c, layerGrid(st.doc, l, c), sel); return p ? [p] : []; });
  if (!pieces.length) return { problem: sel ? 'there is nothing drawn in what is selected' : 'there is nothing drawn in this layer' };
  // (pictures beside each other are as large as the selection is divided, drawn to its edge or not)
  const gs = pieces.map(p => p.g), x0 = o.of === 'cells' && sel ? sel.x : Math.min(...gs.map(g => g.x)), y0 = o.of === 'cells' && sel ? sel.y : Math.min(...gs.map(g => g.y)), x1 = o.of === 'cells' && sel ? sel.x + sel.w : Math.max(...gs.map(g => g.x + g.w * g.pw)), y1 = o.of === 'cells' && sel ? sel.y + sel.h : Math.max(...gs.map(g => g.y + g.h * g.ph));
  const across = o.of === 'cells' ? o.across : 1, down = o.of === 'cells' ? o.down : 1, w = Math.floor((x1 - x0) / across), h = Math.floor((y1 - y0) / down);
  if (w < 1 || h < 1) return { problem: 'it has fewer pixels than pictures' };
  if (w > BRUSH_MAX || h > BRUSH_MAX) return { problem: `a brush is ${BRUSH_MAX} × ${BRUSH_MAX} pixels at most, and this is ${w} × ${h}` };
  const frames = o.of === 'cells' ? Array.from({ length: across * down }, (_, n) => spread(pieces[0], { x: x0 + (n % across) * w, y: y0 + Math.floor(n / across) * h, w, h })) : pieces.slice(0, BRUSH_FRAMES_MAX).map(p => spread(p, { x: x0, y: y0, w, h }));
  const made = tidyBrush({ id: `u:${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, name: o.name.trim() || 'Own brush', w, h, frames: frames.slice(0, BRUSH_FRAMES_MAX), step: o.step, spacing: o.spacing, scatter: o.scatter, apart: o.apart });
  return made ?? { problem: 'it could not be made' };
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
