/* Adjust and dither in Paint (spec 10.12), the window's side of it: how it was last set, its work in a thread of its own, and a
 * picture of this computer's made a cel of the layer that is drawn in. */
import * as Comlink from 'comlink';
import { CONV_DITHERS, CONV_METRICS, layerOf, PAINT_ADJUST, withCels, type Cel, type PaintAdjust, type PaintDoc, type PaintSel, type Rgba } from '@mimir/core';
import { doPaint, paint, whichPicture } from '../store/paint';
import type { PaintWork } from '../workers/paint.worker';
import { mayChange } from './paint-draw';
import { busyWith, pntUi, usePntBusy } from './paint-ui';
import { errorText } from './util';

let work: Comlink.Remote<PaintWork> | null = null;
export const paintWork = (): Comlink.Remote<PaintWork> => work ??= Comlink.wrap<PaintWork>(new Worker(new URL('../workers/paint.worker.ts', import.meta.url), { type: 'module' }));
/** the document with one of its frames alone: what the thread is sent */
export const oneFrame = (d: PaintDoc, f: number): PaintDoc => ({ ...d, frames: [{ ...d.frames[f], cels: { ...Object.fromEntries(d.layers.flatMap(l => { const c = d.frames[l.still ? 0 : f].cels[l.id]; return c ? [[l.id, c]] : []; })) } }], clips: [] });
/** the document with some of its frames alone, in this order (a layer that is the same in every frame is in the first) */
export function framesOnly(d: PaintDoc, frames: readonly number[]): PaintDoc {
  const still = Object.fromEntries(d.layers.flatMap(l => (l.still && d.frames[0].cels[l.id] ? [[l.id, d.frames[0].cels[l.id]]] : [])));
  return { ...d, clips: [], frames: frames.map((f, i) => (i ? d.frames[f] : { ...d.frames[f], cels: { ...d.frames[f].cels, ...still } })) };
}

const KEY = 'kr.paint.adjust';
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** the dither, its strength, how colours are compared and whether the C64's limits are kept: these are kept between starts */
export function keptAdjust(): PaintAdjust {
  let o: Record<string, unknown> = {};
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v && typeof v === 'object') o = v as Record<string, unknown>; } catch { /* as it is at first */ }
  const d = PAINT_ADJUST;
  return { ...d, dither: CONV_DITHERS.some(x => x.value === o.dither) ? o.dither as PaintAdjust['dither'] : d.dither, strength: num(o.strength, 0, 1, d.strength), metric: CONV_METRICS.some(x => x.value === o.metric) ? o.metric as PaintAdjust['metric'] : d.metric, luma: num(o.luma, 0.25, 4, d.luma), limits: o.limits !== false };
}
export function keepAdjust(a: PaintAdjust): void { try { localStorage.setItem(KEY, JSON.stringify({ dither: a.dither, strength: a.strength, metric: a.metric, luma: a.luma, limits: a.limits })); } catch { /* not kept */ } }

/** A layer adjusted in some frames, one after the other in the thread: a step to undo. What was drawn in them meanwhile is not
 *  written over. */
export async function adjustIn(frames: readonly number[], id: string, sel: PaintSel | null, how: PaintAdjust): Promise<void> {
  const { doc } = paint(), of = whichPicture(), cels: [number, Cel][] = [], name = layerOf(doc, id)?.name ?? 'the layer';
  try {
    await busyWith('Adjusting…', async () => {
      for (const [i, f] of frames.entries()) {
        if (i) usePntBusy.setState({ what: `Adjusting… ${i + 1} of ${frames.length}` });
        const cel = await paintWork().adjusted(oneFrame(doc, f), 0, id, sel, how);
        if (cel) cels.push([f, cel]);
      }
    });
  } catch (e) { pntUi.toast(`It could not be adjusted: ${errorText(e)}`, 'err'); return; }
  const now = paint().doc, l = layerOf(now, id);
  if (of !== whichPicture() || !l || now.frames.length !== doc.frames.length || frames.some(f => now.frames[f].cels[id] !== doc.frames[f].cels[id])) { pntUi.toast('Nothing was adjusted: the picture was changed meanwhile', 'warn'); return; }
  if (!cels.length) { pntUi.toast(`Nothing is drawn in ${name}${frames.length > 1 ? ' in these frames' : ''}`, 'info'); return; }
  if (mayChange(l)) doPaint('Adjust', s => withCels(s.doc, id, cels));
}

/** a picture of this computer's as a cel of a layer: as it is when it has the layer's size, else fitted to it */
export async function celOfPicture(img: Rgba, d: PaintDoc, layer: string, f: number, how: PaintAdjust = keptAdjust()): Promise<Cel> {
  const same = img.width === d.w && img.height === d.h;
  return paintWork().inLayer(img, oneFrame(d, f), layer, 0, { ...how, fit: same ? 'exact' : 'fit', area: null });
}
