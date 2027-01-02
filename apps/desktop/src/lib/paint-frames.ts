/* Frames from files (spec 10.12): C64 pictures one after the other, pictures of this computer, and the pictures of an animated
 * GIF, each a frame after the one that is shown, in the mode the picture has. What is not a C64's is fitted to the picture's size
 * and dithered as Adjust is set (the same engine as Convert picture's), or laid in as it is when it has the right size. */
import { addFrame, celOf, isPcPicture, joinFrames, layerOf, moveFrames, openPaint, PAINT_FRAMES_MAX, PAINT_OPENS, PAINT_TICKS_MAX, PC_PICTURE_EXT, setTicks, withCel, type Cel, type PaintDoc, type Rgba } from '@mimir/core';
import { doPaint, loadPaint, paint, settlePaint, shownFrame, whichPicture } from '../store/paint';
import { extOf, insteadOf, openPaintBytes, opensHere, pickPaintFiles, seenAs, type PntPicked } from './paint-files';
import { celOfPicture } from './paint-adjust';
import { readPcPicture } from './picconv';
import { busyWith, pntUi } from './paint-ui';
import { errorText } from './util';

/** The pictures an animated GIF or WebP holds, each decoded when it is asked for, with its time in fiftieths of a second (null:
 *  the file is one picture). */
export async function stillsOf(f: Pick<PntPicked, 'name' | 'bytes'>): Promise<{ count: number; at: (i: number) => Promise<{ canvas: OffscreenCanvas; ticks: number }>; close: () => void } | null> {
  const ext = extOf(f.name), Decoder = (globalThis as { ImageDecoder?: ImageDecoderLike }).ImageDecoder;
  if (!Decoder || !['gif', 'webp', 'png', 'avif'].includes(ext)) return null;
  const d = new Decoder({ data: f.bytes.slice().buffer, type: `image/${ext}` });
  const count = await d.tracks.ready.then(() => d.tracks.selectedTrack?.frameCount ?? 1, () => 1);
  if (count < 2) { d.close(); return null; }
  return {
    count: Math.min(count, PAINT_FRAMES_MAX), close: () => d.close(),
    at: async i => {
      const { image } = await d.decode({ frameIndex: i }), canvas = new OffscreenCanvas(image.displayWidth, image.displayHeight), ms = (image.duration ?? 100000) / 1000;
      canvas.getContext('2d', { willReadFrequently: true })!.drawImage(image as unknown as CanvasImageSource, 0, 0);
      image.close();
      return { canvas, ticks: Math.max(1, Math.min(PAINT_TICKS_MAX, Math.round(ms / 20))) };
    },
  };
}
/** a picture of this computer as the pictures in it: several in an animated one */
async function picturesOf(f: Pick<PntPicked, 'name' | 'bytes'>): Promise<{ img: Rgba; ticks: number | null }[]> {
  const s = await stillsOf(f).catch(() => null);
  if (s) try {
    const out: { img: Rgba; ticks: number | null }[] = [];
    for (let i = 0; i < s.count; i++) { const { canvas, ticks } = await s.at(i), px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height); out.push({ img: { width: px.width, height: px.height, data: px.data }, ticks }); }
    return out;
  } catch { /* (read as one picture) */ } finally { s.close(); }
  const r = await readPcPicture(f.bytes, f.name);
  if ('problem' in r) throw new Error(`${f.name}: ${r.problem}`);
  return [{ img: r, ticks: null }];
}
interface ImageDecoderLike { new (o: { data: BufferSource; type: string }): { tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } }; decode(o: { frameIndex: number }): Promise<{ image: { displayWidth: number; displayHeight: number; duration: number | null; close(): void } }>; close(): void } }

/** what of several pictures could be no frames of one, said (null: all of them are) */
export const leftOut = (left: number, cut: number): string | null => [left ? `${left} ${left === 1 ? 'is' : 'are'} left out: of another mode or size, or with too many layers` : '', cut ? `${cut} ${cut === 1 ? 'frame is' : 'frames are'} left out: a picture has ${PAINT_FRAMES_MAX} at most` : ''].filter(Boolean).join('; ') || null;
/** files as frames after the one that is shown */
export async function addFilesAsFrames(): Promise<void> {
  let files: PntPicked[];
  try { files = await pickPaintFiles('Frames from files', 'Pictures', [...PAINT_OPENS, 'prg', ...PC_PICTURE_EXT], true); } catch (e) { pntUi.toast(`The files were not read: ${errorText(e)}`, 'err'); return; }
  if (files.length) await framesOf(files);
}
const byName = (files: readonly PntPicked[]): PntPicked[] => [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
/** Files opened together (dropped on the tab, or marked in Files): one as it is, several of a C64's as the frames of one picture,
 *  and those of this computer in Convert picture. `into`: they are frames of the picture that is there. */
export async function openPaintFiles(files: readonly PntPicked[], into = false): Promise<void> {
  const pc = files.filter(f => isPcPicture(f.name) && !opensHere(f.name, f.bytes)), own = byName(files.filter(f => !pc.includes(f)));
  await loadPaint();
  if (into) { await framesOf(files); return; }
  if (!own.length) { pntUi.convert?.(pc); return; }
  if (own.length === 1) await openPaintBytes(own[0].name, own[0].bytes, own[0].path);
  else {
    const not: string[] = [], docs = own.flatMap((f) => { const d = openPaint(f.name, f.bytes, { palette: paint().doc.palette }); if ('problem' in d) { not.push(`${f.name}: ${d.problem}`); return []; } return [d]; });
    if (not.length) pntUi.toast(`Not opened: ${not.slice(0, 3).join('; ')}${not.length > 3 ? ` and ${not.length - 3} more` : ''}`, 'err');
    if (!docs.length) return;
    const { doc, left, cut } = joinFrames(docs), out = leftOut(left, cut);
    if (!await insteadOf('these pictures', seenAs(doc), { dirty: docs.length > 1 })) return;
    pntUi.toast(`${doc.frames.length} ${doc.frames.length === 1 ? 'picture is' : 'pictures are the frames of one'}${out ? `; ${out}` : ''}`, out ? 'warn' : 'ok');
  }
  if (pc.length) pntUi.toast(`${pc.length === 1 ? `${pc[0].name} is a picture` : `${pc.length} of them are pictures`} of this computer: Convert… makes ${pc.length === 1 ? 'it a C64\'s' : 'them a C64\'s'}`, 'info');
}
export async function framesOf(files: readonly PntPicked[]): Promise<void> {
  settlePaint();
  const list = byName(files), not: string[] = [], { doc, layer } = paint(), of = whichPicture(), at = shownFrame();
  /** whole pictures of the mode this one is, and cels for the layer that is drawn in */
  const whole: PaintDoc[] = [], cels: { cel: Cel; ticks: number | null }[] = [];
  try {
    await busyWith('Reading the files…', async () => {
      for (const f of list) {
        try {
          if (!isPcPicture(f.name) || opensHere(f.name, f.bytes)) { const d = openPaint(f.name, f.bytes, { palette: doc.palette }); if ('problem' in d) throw new Error(d.problem); whole.push(d); }
          else for (const p of await picturesOf(f)) cels.push({ cel: await celOfPicture(p.img, doc, layer, at), ticks: p.ticks });
        } catch (e) { not.push(`${f.name}: ${errorText(e)}`); }
      }
    });
  } catch (e) { pntUi.toast(`The files were not read: ${errorText(e)}`, 'err'); return; }
  if (not.length) pntUi.toast(`Not read: ${not.slice(0, 3).join('; ')}${not.length > 3 ? ` and ${not.length - 3} more` : ''}`, 'err');
  if (!whole.length && !cels.length) return;
  let left = 0, cut = 0, n = 0, after = at;
  // (while they were read another picture can have come, or this one been made something else)
  const fits = (d: PaintDoc): boolean => of === whichPicture() && d.mode === doc.mode && d.w === doc.w && d.h === doc.h && !!layerOf(d, layer);
  if (!fits(paint().doc)) { pntUi.toast('No frames were added: the picture was changed meanwhile', 'warn'); return; }
  doPaint('Frames from files', (st) => {
    const had = st.doc.frames.length, j = joinFrames([st.doc, ...whole]), l = layerOf(j.doc, layer)!, room = PAINT_FRAMES_MAX - j.doc.frames.length, own = cels.slice(0, room), from = j.doc.frames.length;
    let d = j.doc;
    left = j.left; cut = j.cut + cels.length - own.length; n = from - had + own.length;
    if (!n) return null;
    if (own.length) {
      // (a layer that is the same in every frame is where the files' pictures cannot be: they are in a frame each)
      if (l.still) d = { ...d, layers: d.layers.map(x => (x.id === layer ? { ...x, still: false } : x)), frames: d.frames.map(f => ({ ...f, cels: { ...f.cels, [layer]: celOf(st.doc, 0, l) } })) };
      d = addFrame(d, from, null, own.length);
      own.forEach((c, k) => { d = withCel(d, from + k, layer, c.cel); if (c.ticks) d = setTicks(d, from + k, from + k, c.ticks); });
    }
    after = Math.min(at, had - 1);
    return { doc: moveFrames(d, had, d.frames.length - 1, after + 1), frame: after + 1 };
  });
  const out = leftOut(left, cut);
  if (out) pntUi.toast(out.replace(/^./, c => c.toUpperCase()), 'warn');
  if (n) pntUi.toast(`${n} ${n === 1 ? 'frame is' : 'frames are'} added after frame ${after + 1}`, 'ok');
}
