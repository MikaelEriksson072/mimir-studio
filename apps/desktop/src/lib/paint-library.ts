/* A picture of Paint's put in the library (spec 10.6, 10.12), as what programs use of it: a bitmap as its format's file,
 * characters and sprites with their colours, and the sprites over a bitmap beside it, a file a layer. */
import { CONV_FORMATS, fileStem, layerMats, LIBRARY_FOLDERS, libraryStem, paintBytes, paintKind, readLibraryFile, writeGfxPic, type ConvFormat, type LibraryKind } from '@mimir/core';
import { useLibrary } from '../store/library';
import { paint, settlePaint, shownFrame } from '../store/paint';
import { sameInLibrary } from './library';
import { busyWith, pntUi } from './paint-ui';
import { errorText } from './util';

interface Item { kind: LibraryKind; name: string; ext: string; bytes: Uint8Array; format?: ConvFormat }
/** the frame that is shown, as the library keeps such things */
function items(): Item[] {
  const { doc } = paint(), f = shownFrame(), name = (doc.frames.length > 1 ? `${doc.name} ${f + 1}` : doc.name).trim() || 'Picture', kind = paintKind(doc), bytes = paintBytes(doc, f, 'c64');
  if (kind === 'sprites') return [{ kind, name, ext: 'mspr', bytes }];
  return [kind === 'chars' ? { kind, name, ext: 'mchr', bytes } : { kind: 'bitmaps', name, ext: CONV_FORMATS[doc.format!].ext, bytes, format: doc.format! },
    ...layerMats(doc, f).map((m): Item => ({ kind: 'sprites', name: `${name} ${m.name}`, ext: 'mspr', bytes: writeGfxPic({ kind: 'sprites', mat: m.mat }) }))];
}
export async function addPaintToLibrary(): Promise<void> {
  settlePaint();
  const lib = useLibrary.getState(), { file } = paint(), did: string[] = [], had: string[] = [];
  try {
    await busyWith('Adding to the library…', async () => {
      if (!lib.listing) await lib.load();
      // (all of them are looked at before the first is added)
      const all = items().map((it) => { const r = readLibraryFile(it.kind, `x.${it.ext}`, it.bytes); if ('problem' in r) throw new Error(`${it.name}: ${r.problem}`); return { it, r }; });
      for (const { it, r } of all) {
        const same = sameInLibrary(useLibrary.getState().listing?.items ?? [], it.kind, r.pic ? it.bytes : r.data), from = { text: 'Paint', ...(file ? { file } : {}) };
        if (same) { had.push(`${LIBRARY_FOLDERS[it.kind]}\\${same.file}`); continue; }
        const a = await lib.add({ kind: it.kind, stem: libraryStem(it.name, file ? { text: fileStem(file) } : {}), ...(it.format ? { format: it.format } : {}), bytes: it.bytes, entry: { name: it.name, from } });
        did.push(`${LIBRARY_FOLDERS[it.kind]}\\${a.item.file}`);
      }
    });
    if (did.length) pntUi.toast(`Added to the library: ${did.join(', ')}`, 'ok'); else pntUi.toast(`The library has it already: ${had.join(', ')}`, 'info');
  } catch (e) { pntUi.toast(`It was not added to the library: ${errorText(e)}`, 'err'); }
}
