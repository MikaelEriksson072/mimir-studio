/* What Paint keeps by itself (spec 10.12), in the browser's database, as it is more than localStorage takes: the picture that is
 * open, written a moment after each change, so that it is there again when Mimir is started, saved in a file or not; and the
 * user's own brushes and palettes. A picture that cannot be read (a newer Mimir's) is put aside as it was. */
import { ownPalette, tidyBrush, tidyPaint, type Colors16, type PaintBrush, type PaintDoc, type PaintPalette } from '@mimir/core';
import { errorText } from './util';

const DB = 'mimir-paint', STORE = 'kept';
/** `path`: the file it was opened from or saved in, on this computer */
export interface PaintKept { doc: PaintDoc; file: string | null; path: string | null; dirty: boolean; frame: number; layer: string }

const open = (): Promise<IDBDatabase> => new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error ?? new Error('the database could not be opened'));
});
const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error ?? new Error('the database could not be used')); });
async function kept<T>(f: (s: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    const t = db.transaction(STORE, 'readwrite'), over = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error('the database could not be written')); });
    // (what is asked for can fail before the end of it is waited for)
    over.catch(() => undefined);
    const r = await f(t.objectStore(STORE));
    await over;
    return r;
  } finally { db.close(); }
}

export const keepPaint = (k: PaintKept): Promise<void> => kept(async s => { await done(s.put(k, 'picture')); });
/** the picture that was open (null: there is none); `problem`: it could not be read, and is put aside */
export const keptPaint = (): Promise<{ kept: PaintKept | null; problem?: string }> => kept(async (s) => {
  const v = await done(s.get('picture')) as Partial<PaintKept> | undefined;
  if (!v) return { kept: null };
  let doc: PaintDoc | null = null, why = 'it is not a picture that this Mimir knows';
  try { doc = tidyPaint(v.doc); } catch (e) { why = errorText(e); }
  if (doc) return { kept: { doc, file: typeof v.file === 'string' ? v.file : null, path: typeof v.path === 'string' ? v.path : null, dirty: v.dirty === true, frame: typeof v.frame === 'number' ? v.frame : 0, layer: typeof v.layer === 'string' ? v.layer : '' } };
  await done(s.put(v, `aside ${Date.now()}`)); await done(s.delete('picture'));
  return { kept: null, problem: `The picture that was open in Paint the last time could not be read (${why}). It is put aside, and nothing of it is lost` };
});

/** the user's own brushes, and palettes: those that can be read */
export const keepBrushes = (all: readonly PaintBrush[]): Promise<void> => kept(async s => { await done(s.put(all, 'brushes')); });
export const keptBrushes = (): Promise<PaintBrush[]> => kept(async (s) => { const v = await done(s.get('brushes')) as unknown; return Array.isArray(v) ? v.flatMap(b => { const t = tidyBrush(b); return t ? [t] : []; }) : []; });
export const keepPalettes = (all: readonly PaintPalette[]): Promise<void> => kept(async s => { await done(s.put(all, 'palettes')); });
export const keptPalettes = (): Promise<PaintPalette[]> => kept(async (s) => {
  const v = await done(s.get('palettes')) as unknown, ok = (rgb: unknown): rgb is Colors16 => Array.isArray(rgb) && rgb.length === 16 && rgb.every(c => Array.isArray(c) && c.length === 3 && c.every(x => Number.isInteger(x) && x >= 0 && x <= 255));
  // (the name of one that the converter knows it by is made of its colours: it has to be able to)
  return Array.isArray(v) ? (v as { name?: unknown; rgb?: unknown }[]).flatMap(p => (p && typeof p.name === 'string' && ok(p.rgb) && ownPalette(p.rgb) ? [{ name: p.name.slice(0, 60), rgb: p.rgb }] : [])) : [];
});
