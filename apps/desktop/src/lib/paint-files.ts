/* Paint's files (spec 10.12): a picture opened, saved and made anew. Its own file (.mpnt) has all of it; a picture that is no
 * more than what a C64's file holds (one layer, one frame) is saved in the file it came from, as that kind of file. In the
 * desktop app through its dialogs; in a browser a file is picked by the browser and saved as a download. Another picture takes
 * the place of one that is not saved only after asking: the question is a dialog of Paint's own. */
import { compile, isPaintFile, isPcPicture, newPaint, openPaint, PAINT_EXT, PAINT_NAME_MAX, PAINT_OPENS, paintBytes, paintFileName, paintKind, paintOfLibrary, paintSaves, PC_PICTURE_EXT, PICTURE_FILE_EXT, type NewPaint, type PaintDoc } from '@mimir/core';
import { framesOfClip, keepPaintNow, loadPaint, openPaintDoc, paint, paintLost, savedPaint, setPaint, settlePaint, whichPicture } from '../store/paint';
import { askClosing } from './closing';
import { busyWith, closePnt, leaveDock, onlyLooking, pntUi, usePntAsk, type LeaveAsk } from './paint-ui';
import { fitSight } from './paint-view';
import { errorText } from './util';

const kr = typeof window === 'undefined' ? undefined : window.kr;
/** whether this is the desktop app: its dialogs, library and C64 Ultimate are there */
export const pntDesktop = (): boolean => !!kr;
export interface PntPicked { name: string; bytes: Uint8Array; path: string | null }
const failed = (what: string, e: unknown): null => { pntUi.toast(`${what}: ${errorText(e)}`, 'err'); return null; };

/** files picked by the user and read; `extensions` in lower case, without dots */
export async function pickPaintFiles(title: string, what: string, extensions: readonly string[], many = false): Promise<PntPicked[]> {
  if (kr) {
    const r = await kr.pickFiles({ title, from: 'paint', many, filters: [{ name: what, extensions: [...extensions] }] });
    if (r?.skipped.length) throw new Error(`${r.skipped[0]} is larger than a file Mimir reads here`);
    return (r?.files ?? []).map(f => ({ name: f.name, bytes: f.bytes, path: f.path ?? null }));
  }
  return new Promise(done => {
    const i = document.createElement('input');
    i.type = 'file'; i.multiple = many; i.accept = extensions.map(x => `.${x}`).join(',');
    i.onchange = () => { void Promise.all([...i.files ?? []].map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), path: null }))).then(done, () => done([])); };
    i.oncancel = () => done([]);
    i.click();
  });
}
/** A file saved where the user says (in a browser: downloaded). `to`: written there again without asking; `series`: the frames
 *  after it, a file each, numbered; `kinds`: the same as other kinds of file, of which the one is written that the file is named
 *  as (named as none of them, or as another than it is when there are none, nothing is: `unwritten`). Null: the dialog was cancelled. */
export async function savePaintFile(name: string, bytes: Uint8Array, title: string, to: string | null = null, beside?: { ext: string; bytes: Uint8Array }[], series?: Uint8Array[], kinds?: { ext: string; bytes: Uint8Array }[]): Promise<{ name: string; path: string | null; unwritten?: boolean } | null> {
  if (kr) {
    const r = await kr.saveFile({ name, bytes, title, from: 'paint', ...(to ? { to } : {}), ...(beside?.length ? { beside } : {}), ...(series?.length ? { series } : {}), ...(kinds ? { kinds } : {}) });
    return r ? { name: r.path.slice(Math.max(r.path.lastIndexOf('/'), r.path.lastIndexOf('\\')) + 1), path: r.path, ...(r.unwritten ? { unwritten: true } : {}) } : null;
  }
  const stem = name.replace(/\.\w+$/, '');
  for (const f of [{ name, bytes }, ...(beside ?? []).map(b => ({ name: `${stem}.${b.ext}`, bytes: b.bytes })), ...(series ?? []).map((b, i) => ({ name: `${stem.replace(/-0*1$/, '')}-${String(i + 2).padStart(/-(0*1)$/.exec(stem)?.[1].length ?? 1, '0')}.${extOf(name)}`, bytes: b }))]) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([f.bytes.slice()])); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return { name, path: null };
}
const seen = (name: string, path: string | null): void => { if (path) setPaint({ recent: [{ name, path }, ...paint().recent.filter(r => r.path.toLowerCase() !== path.toLowerCase())].slice(0, 12) }); };
export const extOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
export const stemOf = (name: string): string => name.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{1,5}$/i, '') || 'Untitled';

// ---- another picture ----------------------------------------------------------------------------------------------
/** Whether another picture may take this one's place: at once when it is saved, else as the question is answered. */
export async function mayLeave(what: string): Promise<boolean> {
  await loadPaint();
  // (an effect that is only looked at is no part of the picture)
  if (onlyLooking()) leaveDock();
  settlePaint();
  if (!paint().dirty) return true;
  usePntAsk.getState().ask?.answer('cancel');
  const a = await new Promise<'save' | 'drop' | 'cancel'>(done => {
    const ask: LeaveAsk = { what, answer: (x) => { if (usePntAsk.getState().ask === ask) usePntAsk.setState({ ask: null }); done(x); } };
    usePntAsk.setState({ ask });
  });
  return a === 'drop' || (a === 'save' && await savePaint());
}
/** a picture in place of the one that is there, after asking; true: it is there now */
export async function insteadOf(what: string, doc: PaintDoc, o: { file?: string | null; path?: string | null; dirty?: boolean } = {}): Promise<boolean> {
  if (!await mayLeave(what)) return false;
  closePnt();
  openPaintDoc(doc, o);
  fitSight();
  seen(o.file ?? '', o.path ?? null);
  return true;
}
export const makePaint = (o: NewPaint): Promise<boolean> => insteadOf('a new picture', newPaint(o));

/** whether a file is one that Paint opens as it is */
export const opensHere = (name: string, bytes?: Uint8Array): boolean => (bytes ? isPaintFile(bytes) : false) || PAINT_OPENS.includes(extOf(name));
/** a picture with no palette of its own is shown in the colours the one before was */
export const seenAs = (d: PaintDoc): PaintDoc => { const { palette, paletteName } = paint().doc; return d.palette === palette && !d.paletteName ? { ...d, paletteName } : d; };
/** something of the library's, or of a program's (its sprites, a charset, a bitmap), as a picture of its own */
export async function openPaintThing(it: Parameters<typeof paintOfLibrary>[0]): Promise<boolean> {
  await loadPaint();
  const d = paintOfLibrary(it, paint().doc.palette);
  if ('problem' in d) { pntUi.toast(`${it.name} was not opened in Paint: ${d.problem}`, 'err'); return false; }
  if (!await insteadOf(it.name, seenAs(d))) return false;
  pntUi.toast(`${d.name} is in Paint, as a picture of its own`, 'ok');
  return true;
}
/** A file's bytes opened as what they are: a picture of Paint's or of a C64's; one of this computer goes to Convert picture. */
export async function openPaintBytes(name: string, bytes: Uint8Array, path: string | null = null): Promise<boolean> {
  if (!opensHere(name, bytes) && isPcPicture(name)) { if (pntUi.convert) { pntUi.convert([{ name, bytes }]); return true; } }
  await loadPaint();
  const d = openPaint(name, bytes, { palette: paint().doc.palette });
  if ('problem' in d) { pntUi.toast(`${name} was not opened: ${d.problem}`, 'err'); return false; }
  if (!await insteadOf(name, seenAs(d), { file: name, path })) return false;
  pntUi.toast(`Opened ${name}`, 'ok');
  return true;
}
export async function openPaintFile(): Promise<boolean> {
  try {
    const [f] = await pickPaintFiles('Open a picture in Paint', 'Pictures, sprites and characters', [...PAINT_OPENS, 'prg', ...PC_PICTURE_EXT]);
    return f ? await openPaintBytes(f.name, f.bytes, f.path) : false;
  } catch (e) { return !!failed('The picture was not opened', e); }
}
export async function openPaintRecent(r: { name: string; path: string }): Promise<boolean> {
  if (!kr) return false;
  const cut = Math.max(r.path.lastIndexOf('/'), r.path.lastIndexOf('\\')), dir = r.path.slice(0, cut);
  const got = await kr.files({ op: 'read', at: { dev: 'pc', path: dir.endsWith(':') ? `${dir}\\` : dir }, id: r.path.slice(cut + 1) }).catch((e: unknown) => ({ ok: false as const, error: errorText(e) }));
  if (!got.ok || !got.bytes) { setPaint({ recent: paint().recent.filter(x => x.path !== r.path) }); pntUi.toast(`${r.name} is not in ${dir} any more: it is taken off the list`, 'warn'); return false; }
  return openPaintBytes(r.name, got.bytes, r.path);
}

// ---- saved --------------------------------------------------------------------------------------------------------
/** What a C64's own file has no room for in the picture, as the end of "it is Paint's own file:" (null: such a file has all
 *  there is of it): more frames or layers than its kind has, one that is hidden, and what the C64 shows in other colours. */
export function whyNotC64(d: PaintDoc): string | null {
  const mat = paintKind(d) === 'sprites', n = d.layers.length;
  if (d.frames.length > 1) return `it has ${d.frames.length} frames`;
  if (!mat && n > 1) return `it has ${n} layers`;
  if (d.layers.some(l => !l.visible)) return n > 1 ? 'one of its layers is hidden' : 'its layer is hidden';
  if (!mat && d.layers[0].sprites) return 'there are sprites alone in it';
  if (d.clips.length) return 'it has a clip';
  const { bad } = compile(d, 0);
  return bad ? `${bad === 1 ? 'one place' : `${bad} places`} in it ${bad === 1 ? 'is' : 'are'} not as a C64 can show ${bad === 1 ? 'it' : 'them'}` : null;
}
/** the kinds of file that have all of it (of paintSaves): the one its file is now first */
function kindsOf(d: PaintDoc, file: string | null, why: string | null): { id: string; ext: string }[] {
  const own = { id: 'paint', ext: PAINT_EXT }, ext = file ? extOf(file) : '';
  if (why) return [own];
  const saves = paintSaves(d).filter(s => !s.all), c64 = saves.find(s => s.id === 'c64')!, now = !ext || ext === PAINT_EXT ? null : d.format && PICTURE_FILE_EXT[d.format].includes(ext) ? { id: 'c64', ext } : saves.find(s => s.ext === ext) ?? null;
  return [...(now ? [{ id: now.id, ext }] : []), own, ...(now?.id === 'c64' ? [] : [{ id: 'c64', ext: c64.ext }])];
}
async function save(as: boolean): Promise<boolean> {
  await loadPaint();
  settlePaint();
  const { doc, file, path } = paint(), of = whichPicture(), why = whyNotC64(doc), all = kindsOf(doc, file, why), { ext } = all[0], was = file ? extOf(file) : '';
  // (it came from a C64's file, which has no room for all of it any more: it becomes Paint's own, and that is said)
  const own = why && was !== PAINT_EXT && PAINT_OPENS.includes(was) ? why : null;
  try {
    const same = !as && path && extOf(path) === ext ? path : null, name = file && was === ext ? file : file ? `${stemOf(file)}.${ext}` : paintFileName(doc, ext);
    const [first, ...kinds] = await busyWith('Saving…', async () => (same ? all.slice(0, 1) : all).map(k => ({ ext: k.ext, bytes: paintBytes(doc, 0, k.id) })));
    const r = await savePaintFile(name, first.bytes, `Save the picture${own ? ` as Paint's own file: ${own}` : ''}`, same, undefined, undefined, same ? undefined : kinds);
    if (!r) return false;
    if (r.unwritten) {
      const x = extOf(r.name), names = all.map(k => `.${k.ext}`);
      pntUi.toast(why && x !== PAINT_EXT && PAINT_OPENS.includes(x) ? `${r.name} was not saved: ${why}, and a .${x} file has no room for that. Export… writes what is seen as one` : `${r.name} was not saved: this picture is saved as ${names.join(' or ')}. Export… makes the other kinds of file`, 'err');
      return false;
    }
    // (the picture is called as its file is)
    const called = stemOf(r.name).slice(0, PAINT_NAME_MAX);
    savedPaint(r.name, r.path, doc, doc.name === called ? doc : { ...doc, name: called }, of);
    seen(r.name, r.path);
    pntUi.toast(`Saved ${r.path ?? r.name}${own ? `: Paint's own file, as ${own}` : ''}`, 'ok');
    return true;
  } catch (e) { return !!failed('The picture was not saved', e); }
}
export const savePaint = (): Promise<boolean> => save(false);
export const savePaintAs = (): Promise<boolean> => save(true);

/** the frames that are exported together: those marked, else the clip's */
export const framesToSave = (): number[] => { const st = paint(), [a, b] = st.marked ? [Math.min(...st.marked), Math.max(...st.marked)] : framesOfClip(st); return Array.from({ length: b - a + 1 }, (_, i) => a + i); };

// ---- kept ---------------------------------------------------------------------------------------------------------
// (the picture is kept between starts: the window asks about it only when that cannot be done, or takes too long)
askClosing(async () => {
  settlePaint();
  await Promise.race([keepPaintNow(), new Promise<void>((r) => { setTimeout(r, 1500); })]);
  const why = paintLost();
  return why ? { what: `The picture in Paint${paint().file ? `, ${paint().file},` : ''}`, why, save: savePaint } : null;
});
