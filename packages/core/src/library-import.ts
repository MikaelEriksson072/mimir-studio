/* Files put in the library (spec 10.6, Import): which of its kinds a file from anywhere can be, and the file as the
 * library keeps it. A .sid, a snapshot, a paint program's picture and SidTracker's files say what they are; plain bytes (.bin, .raw, .prg)
 * can be sprites, a charset, colours or a table: they are guessed at, and the app asks. Pure. */
import type { Addr } from './types';
import { gfxPicKind, isGfxPic, readGfxPic, type GfxPic } from './gfx-pic';
import { CONV_FORMATS, type ConvFormat } from './c64/picture-convert';
import { parsePsid } from './c64/psid';
import { isVsf } from './c64/vsf';
import { snapshotNoteOf } from './c64/vsf-mimir';
import { isPictureFile, pictureFileFormat } from './asm-picture-templates';
import { readInstrument } from './tracker/song';
import { trkInstrumentKind } from './tracker/kinds';
import { charsetFile, fileStem, isLibraryTracker, LIBRARY_KINDS, LIBRARY_READS, LIBRARY_UNSORTED, libraryMaxBytes, readLibraryFile, safeFileName, spriteFile, type LibraryEntry, type LibraryKind } from './library';
import { looksLikeColours } from './library-tables';

/** the extensions the library's kinds are read from, once each */
export const LIBRARY_IMPORT_EXT: readonly string[] = [...new Set(LIBRARY_KINDS.flatMap(k => LIBRARY_READS[k]))];
/** where a charset whose file has no load address is said to load (a .64c has one always), as scripts have it */
const CHARS_LOAD = 0x2000;

/** a file for the library: the kind, the name its file gets (an instrument's with the `folder` it is sorted in), its bytes as
 *  the library writes them, and its entry */
export interface LibraryImport { kind: LibraryKind; stem: string; folder?: string; format?: ConvFormat; bytes: Uint8Array; entry: Pick<LibraryEntry, 'name' | 'from'>; /** its bytes as LibraryItem.data has them, to find the same in the library */ data: Uint8Array; mc?: boolean; conv?: ConvFormat; pic?: GfxPic }

const extOf = (file: string) => /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
const PLAIN: readonly LibraryKind[] = ['sprites', 'chars', 'colours', 'tables'];
const isSid = (b: Uint8Array) => (b[0] === 0x50 || b[0] === 0x52) && b[1] === 0x53 && b[2] === 0x49 && b[3] === 0x44;

/** plain bytes without the load address their file has, for the kind they are taken as: a .prg and a .64c have one
 *  always, sprites and a charset in another file when it is 2 bytes longer than whole ones */
function plain(kind: LibraryKind, file: string, bytes: Uint8Array): { data: Uint8Array; load?: Addr } | { problem: string } {
  return readLibraryFile(extOf(file) === 'prg' ? 'tables' : kind, file, bytes);
}

/** what plain bytes most likely are: what the file's name says, else colours, else whole sprites or characters */
function guess(file: string, bytes: Uint8Array): LibraryKind {
  const name = fileStem(file).toLowerCase(), r = plain('sprites', file, bytes), d = 'problem' in r ? bytes : r.data;
  if (/spr/.test(name)) return 'sprites';
  if (/char|chr|font/.test(name)) return 'chars';
  if (/sin|cos|curve|tab/.test(name)) return 'tables';
  if (/colou?r|raster/.test(name) || looksLikeColours(d)) return 'colours';
  if (d.length <= 256) return 'tables';
  if (d.length % 1024 === 0 && d.length <= 2048) return 'chars';
  return d.length % 64 === 0 ? 'sprites' : 'tables';
}

/** The kinds a file can go in the library as, the likeliest first (one: there is nothing to ask), or why it can be none.
 *  `want`: the kind the user looks at, taken without asking when plain bytes are read. */
export function libraryImportKinds(file: string, bytes: Uint8Array, want?: LibraryKind | null): { kinds: LibraryKind[] } | { problem: string } {
  const ext = extOf(file);
  if (!bytes.length) return { problem: 'empty' };
  const only = (kind: LibraryKind) => { const r = readLibraryFile(kind, file, bytes); return 'problem' in r ? r : { kinds: [kind] }; };
  // (what the bytes say of themselves goes before the name)
  if (isVsf(bytes) || ext === 'vsf') return only('snapshots');
  if (isSid(bytes) || ext === 'sid') return only('sid');
  // (a picture of characters or sprites, of a version Mimir reads or not)
  if (isGfxPic(bytes)) { const kind = gfxPicKind(bytes); return kind ? only(kind) : { problem: (readGfxPic(bytes) as { problem: string }).problem }; }
  if (isPictureFile(file)) return only('bitmaps');
  if (ext === 'mtrk') return only('songs');
  if (ext === 'mins') return only('instruments');
  if (!LIBRARY_IMPORT_EXT.includes(ext)) return { problem: 'not a kind of file the library keeps' };
  if (ext === 'spr' || ext === 'mspr') return only('sprites');
  if (ext === '64c' || ext === 'chr' || ext === 'mchr') return only('chars');
  const r = plain('tables', file, bytes);
  if ('problem' in r) return r;
  // a paint program's picture saved under another name: its length and load address are its format's
  const picture = 'format' in pictureFileFormat(file, bytes);
  const can: LibraryKind[] = picture ? ['bitmaps', ...PLAIN] : [...PLAIN];
  if (want && can.includes(want)) return { kinds: [want] };
  const first = picture ? 'bitmaps' : guess(file, bytes);
  return { kinds: [first, ...can.filter(k => k !== first)] };
}

/** The file as the library keeps it when it is taken as `kind`: named as the file is (a tune, a snapshot, a song and an
 *  instrument by the name in them; the instrument in the folder its name and its sound say), sprites and a table without a load address, a charset with one, a picture in the format it has. */
export function libraryImport(kind: LibraryKind, file: string, bytes: Uint8Array): LibraryImport | { problem: string } {
  const base = file.replace(/^.*[\\/]/, '');
  const made = (o: Pick<LibraryImport, 'bytes' | 'data' | 'format' | 'mc' | 'conv' | 'pic' | 'folder'>, name = '', load?: Addr): LibraryImport | { problem: string } => {
    if (o.bytes.length > libraryMaxBytes(kind)) return { problem: `${o.bytes.length} bytes, more than a C64 holds` };
    const end = (load ?? 0) + o.data.length;
    // (`text`: nothing said of where it was taken from, so that a new name is the file's whole name)
    const from = { text: '', file: base.slice(0, 400), ...(load != null && end <= 0x10000 ? { start: load, end } : {}) };
    return { kind, stem: safeFileName(fileStem(base)), entry: { name: (name || fileStem(base)).slice(0, 200), from }, ...o };
  };
  if (kind === 'bitmaps') {
    const f = pictureFileFormat(base, bytes);
    if ('problem' in f) return f;
    const r = readLibraryFile(kind, `x.${CONV_FORMATS[f.format].ext}`, bytes);
    return 'problem' in r ? r : made({ bytes, data: r.data, format: f.format, ...(r.mc != null ? { mc: r.mc } : {}), ...(r.conv ? { conv: r.conv } : {}) });
  }
  if (kind === 'sid' || kind === 'snapshots') {
    const r = readLibraryFile(kind, base, bytes);
    return 'problem' in r ? r : made({ bytes, data: r.data }, kind === 'sid' ? sidName(bytes) : snapshotNoteOf(bytes).name);
  }
  if (isLibraryTracker(kind)) {
    const r = readLibraryFile(kind, base, bytes);
    if ('problem' in r) return r;
    return made({ bytes, data: r.data, ...(kind === 'instruments' ? { folder: trkInstrumentKind(readInstrument(new TextDecoder().decode(bytes))) ?? LIBRARY_UNSORTED } : {}) }, r.name);
  }
  if (isGfxPic(bytes)) {
    const g = readLibraryFile(kind, base, bytes);
    return 'problem' in g ? g : made({ bytes, data: g.data, ...(g.mc != null ? { mc: g.mc } : {}), ...(g.pic ? { pic: g.pic } : {}) });
  }
  const r = plain(kind, base, bytes);
  if ('problem' in r) return r;
  if (kind === 'chars') return made({ bytes: charsetFile(r.data, r.load ?? CHARS_LOAD), data: r.data }, '', r.load);
  const data = kind === 'sprites' ? spriteFile(r.data) : r.data;
  return made({ bytes: data, data }, '', r.load);
}

/** the title in a .sid ("<?>": it has none) */
function sidName(bytes: Uint8Array): string {
  try { const n = parsePsid(bytes).name.trim(); return n === '<?>' ? '' : n; } catch { return ''; }
}
