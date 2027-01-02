/* Convert picture opened from Paint, and what it made put there (spec 10.12). The pictures are this computer's: one, several, or
 * those an animated GIF holds, which can be the frames of one picture. */
import { fileStem, joinFrames, paintField, PC_PICTURE_EXT, setTicks, type PaintLayer, type PaintMade } from '@mimir/core';
import { doPaint, paint, settlePaint } from '../store/paint';
import { insteadOf, pickPaintFiles, type PntPicked } from './paint-files';
import { leftOut, stillsOf } from './paint-frames';
import { docOfMade, drawnIn, prefsLike, sharing, withMade, type ConvHow, type PutAs, type ToPaint } from './paint-made';
import { paletteNameOf } from './paint-palettes';
import { closePnt, openPnt, pntUi, usePntDialog } from './paint-ui';
import { convPrefsOf, keepConvPrefs, keptConvPrefs, readPcPicture, type ConvPrefs } from './picconv';
import { errorText } from './util';

/** what the window is opened on: the pictures, each read when it is asked for; `again`: what a layer was made of, made anew */
export interface ConvertAsk {
  list: { id: string; name: string }[];
  read: (id: string) => Promise<Uint8Array | null>;
  /** how long each is shown, for those of an animated picture (known when it has been read) */
  ticks: Map<string, number>;
  start: ConvHow;
  again: PaintMade | null;
}
const START = { area: null, move: null, clear: null };
/** how it was last set from here (the file manager's has its own) */
const KEY = 'kr.paint.convert';
export const keepPaintConv = (p: ConvPrefs): void => keepConvPrefs(p, KEY);
/** the pictures in the files, one after the other: an animated one has several */
async function listOf(files: readonly Pick<PntPicked, 'name' | 'bytes'>[]): Promise<Pick<ConvertAsk, 'list' | 'read' | 'ticks'> & { close: () => void }> {
  const list: ConvertAsk['list'] = [], get = new Map<string, () => Promise<Uint8Array>>(), ticks = new Map<string, number>(), ends: (() => void)[] = [];
  for (const [k, f] of files.entries()) {
    const s = await stillsOf(f).catch(() => null);
    if (!s) { list.push({ id: `${k}`, name: f.name }); get.set(`${k}`, () => Promise.resolve(f.bytes)); continue; }
    ends.push(s.close);
    for (let i = 0; i < s.count; i++) {
      const id = `${k}.${i}`;
      list.push({ id, name: `${fileStem(f.name)} ${i + 1}.png` });
      get.set(id, async () => { const { canvas, ticks: n } = await s.at(i); ticks.set(id, n); return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); });
    }
  }
  return { list, ticks, read: async id => get.get(id)?.() ?? null, close: () => ends.forEach(f => f()) };
}
/** Convert picture opened on files (none: they are picked), or on what a layer was made of */
export async function convertForPaint(files: readonly Pick<PntPicked, 'name' | 'bytes'>[] | null, again: PaintMade | null = null): Promise<void> {
  try {
    const from = files ?? await pickPaintFiles('Convert pictures for the C64', 'Pictures of this computer', PC_PICTURE_EXT, true);
    if (!from.length) return;
    settlePaint();
    let start: ConvHow = { ...START, prefs: prefsLike(keptConvPrefs(KEY), paint().doc) };
    if (again) try { const h = JSON.parse(again.how) as ConvHow, p = convPrefsOf(h.prefs), { doc } = paint(); start = { prefs: drawnIn(doc, again) ? sharing(p, doc) : p, area: h.area ?? null, move: h.move ?? null, clear: h.clear ?? null }; } catch { /* (as the picture that is open is) */ }
    const { close, ...pictures } = await listOf([...from].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))), ask: ConvertAsk = { ...pictures, start, again };
    openPnt('convert', ask);
    const stop = usePntDialog.subscribe(s => { if (s.of !== ask) { stop(); close(); } });
  } catch (e) { pntUi.toast(`The picture was not opened: ${errorText(e)}`, 'err'); }
}
pntUi.convert = files => void convertForPaint(files);
export const convertAgain = (l: PaintLayer): void => { if (l.made) void convertForPaint([l.made], l.made); };

/** a picture is kept with its layer as it is when it is small, else as large as a C64's picture can have use for */
const KEEP_BYTES = 1_200_000, KEEP_SIDE = 1600;
export async function keptSource(t: ToPaint): Promise<ToPaint> {
  if (!t.bytes || t.bytes.length <= KEEP_BYTES) return t;
  try {
    const img = await readPcPicture(t.bytes, t.source);
    if ('problem' in img) return { ...t, bytes: null };
    const k = Math.min(1, KEEP_SIDE / Math.max(img.width, img.height)), c = new OffscreenCanvas(img.width, img.height), s = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data) as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
    const g = s.getContext('2d')!;
    g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, s.width, s.height);
    const bytes = new Uint8Array(await (await s.convertToBlob({ type: 'image/webp', quality: 0.93 })).arrayBuffer()), a = t.how.area;
    return { ...t, bytes, source: `${fileStem(t.source)}.webp`, how: { ...t.how, area: a && { x: a.x * k, y: a.y * k, w: a.w * k, h: a.h * k } } };
  } catch { return { ...t, bytes: null }; }
}
/** what was made put in the picture that is open, or opened as one of its own; whether it is there now */
export async function putInPaint(as: PutAs, list: readonly ToPaint[], again: PaintMade | null = null): Promise<boolean> {
  try {
    settlePaint();
    if (as === 'layer') {
      const t = await keptSource(list[0]), st = paint(), r = withMade(st.doc, st.layer, t, again);
      if ('problem' in r) { pntUi.toast(`It cannot be a layer of this picture: ${r.problem}`, 'warn'); return false; }
      closePnt();
      doPaint(again ? 'Convert it again' : 'Convert a picture', () => r);
      pntUi.toast(`${t.name} is ${again ? 'made again' : 'a layer of the picture'}${st.doc.frames.length > 1 ? ', the same in every frame' : ''}`, 'ok');
      return true;
    }
    const docs = (as === 'new' ? [await keptSource(list[0])] : list).map(docOfMade), { doc: all, left, cut } = joinFrames(docs), out = leftOut(left, cut), name = paletteNameOf(all.palette);
    const doc = list.reduce((d, t, i) => (as === 'frames' && t.ticks ? setTicks(d, i, i, t.ticks) : d), { ...all, name: as === 'frames' ? list[0].name.replace(/[ _-]*\d+$/, '') || all.name : all.name, ...(name ? { paletteName: name } : {}) });
    if (!await insteadOf('the converted picture', doc, { dirty: true })) return false;
    const f = paintField(doc);
    pntUi.toast(as === 'frames' ? `${doc.frames.length} frames${out ? `; ${out}` : ''}` : `${doc.name} is in Paint, ${f.w} × ${f.h}`, out ? 'warn' : 'ok');
    return true;
  } catch (e) { pntUi.toast(`It could not be put in Paint: ${errorText(e)}`, 'err'); return false; }
}
