/* The library (spec 10.6): the SID music, sprites, charsets, bitmaps, colour tables and tables of values (a sine, a curve)
 * the user found, the snapshots taken in the debugger, and SidTracker's songs (.mtrk) and instruments (.mins), kept by
 * the app in a folder of their own (a folder for each kind) for every project. The instruments are in SidTracker's own
 * folder, Instruments, in a folder for each kind of sound (Bass, Lead, Drums …): such a file is named with its folder,
 * "Lead/Acid.mins". Each is a file other tools read too (.sid, .spr, .64c, a paint
 * program's picture: .kla, .ocp, .art, .dd, or one of the modes only a picture's viewer shows, FLI and interlace; a table's plain bytes, .bin: library-tables.ts; a snapshot in VICE's format, .vsf: c64/vsf-mimir.ts) with a name that
 * says where it was found ("Comaland side 1 - file25 - music_1000 ($1000-$1fff).sid"); the folder's library.json
 * keeps what the file cannot say: where it was taken from, when, how it is drawn. Files put in the folders by hand are
 * in the library too. Pure: the main process reads and writes the files, the app shows them. */
import type { Addr, ProjectMedia } from './types';
import { tidyMedia } from './project';
import { h4 } from './util/hex';
import { makePrg } from './c64/prg';
import { pictureData, pictureFormatOf, readPicture } from './c64/pictures';
import { CONV_FORMATS, type ConvFormat } from './c64/picture-convert';
import { PICTURE_FILE_EXT, readPictureFile } from './asm-picture-templates';
import { isVsf, parseVsf } from './c64/vsf';
import { GFX_PIC_EXT, gfxPicColors, gfxPicData, gfxPicMc, isGfxPic, readGfxPic, type GfxPic } from './gfx-pic';
import type { AsmDataAs } from './asm-blocks';
import { instrumentText, readInstrument, readSong, songText } from './tracker/song';
import { TRK_INS_KINDS } from './tracker/kinds';

export type LibraryKind = 'sid' | 'sprites' | 'chars' | 'bitmaps' | 'colours' | 'tables' | 'snapshots' | 'songs' | 'instruments';
export const LIBRARY_KINDS: readonly LibraryKind[] = ['sid', 'sprites', 'chars', 'bitmaps', 'colours', 'tables', 'snapshots', 'songs', 'instruments'];
/** each kind's folder in the library (SidTracker's instruments are in its songs' one) */
export const LIBRARY_FOLDERS: Record<LibraryKind, string> = { sid: 'SIDs', sprites: 'Sprites', chars: 'Chars', bitmaps: 'Bitmaps', colours: 'Colour tables', tables: 'Tables', snapshots: 'Snapshots', songs: 'SidTracker', instruments: 'SidTracker/Instruments' };
/** SidTracker's songs and instruments: the two kinds of the library's SidTracker tab */
export const isLibraryTracker = (k: string): k is 'songs' | 'instruments' => k === 'songs' || k === 'instruments';
/** the folder of the instruments whose kind cannot be told */
export const LIBRARY_UNSORTED = 'Unsorted';
/** the folders the instruments are sorted in, in the order they are shown; one made there by hand is shown after them */
export const LIBRARY_INS_FOLDERS: readonly string[] = [...TRK_INS_KINDS, LIBRARY_UNSORTED];
/** the folder an instrument's file is in; one put beside the folders by hand is not sorted */
export const libraryFolderOf = (file: string): string => { const i = file.indexOf('/'); return i < 0 ? LIBRARY_UNSORTED : file.slice(0, i); };
/** a folder by its name as the library writes it, whatever the case it has on the disk ("lead" is Lead) */
export const libraryFolderName = (name: string): string => LIBRARY_INS_FOLDERS.find(f => f.toLowerCase() === name.toLowerCase()) ?? name;
/** the folders' names in their order, those made by hand last, by name */
export const libraryFolderOrder = (a: string, b: string): number => { const at = (f: string) => { const i = LIBRARY_INS_FOLDERS.indexOf(f); return i < 0 ? LIBRARY_INS_FOLDERS.length : i; }; return at(a) - at(b) || a.localeCompare(b); };
/** where a file is in the library's folder, as Windows writes it: "SidTracker\Instruments\Lead\Acid.mins" */
export const libraryPlace = (kind: LibraryKind, file: string): string => `${LIBRARY_FOLDERS[kind]}/${file}`.replace(/\//g, '\\');
/** the extension a file is written with: a PSID/RSID, raw sprites (64 bytes each), a charset with its load address, a
 *  picture in the format chosen (Settings → General → Library; Koala Painter's here), a table's bytes as they are */
export const LIBRARY_EXT: Record<LibraryKind, string> = { sid: 'sid', sprites: 'spr', chars: '64c', bitmaps: 'kla', colours: 'bin', tables: 'bin', snapshots: 'vsf', songs: 'mtrk', instruments: 'mins' };
/** the extensions read in each folder (also files put there by hand) */
export const LIBRARY_READS: Record<LibraryKind, readonly string[]> = { sid: ['sid'], sprites: ['spr', GFX_PIC_EXT.sprites, 'bin', 'raw'], chars: ['64c', GFX_PIC_EXT.chars, 'chr', 'bin', 'raw'], bitmaps: Object.values(PICTURE_FILE_EXT).flat(), colours: ['bin', 'raw', 'prg'], tables: ['bin', 'raw', 'prg'], snapshots: ['vsf'], songs: ['mtrk'], instruments: ['mins'] };
/** the extension a file of the kind is written with: a bitmap's is its format's, that of a picture of characters or sprites
 *  Mimir's own (`bytes`: the file's) */
export const libraryExt = (kind: LibraryKind, format?: ConvFormat, bytes?: Uint8Array): string => (kind === 'bitmaps' && format ? CONV_FORMATS[format].ext : (kind === 'chars' || kind === 'sprites') && bytes && isGfxPic(bytes) ? GFX_PIC_EXT[kind] : LIBRARY_EXT[kind]);
/** the index in the library's folder */
export const LIBRARY_INDEX = 'library.json';
/** the largest file read: a .sid of all 64 KB with its header */
export const LIBRARY_MAX_BYTES = 0x10000 + 0x7c + 2;
/** the largest snapshot read: the C64 and the picture Mimir writes are some 120 KB; one of VICE's can have its ROMs,
 *  its drives and the disks in them too */
export const LIBRARY_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;
/** the largest song of SidTracker's read, as large as a file it opens: its samples are in it as they were recorded */
export const LIBRARY_SONG_MAX_BYTES = 16 * 1024 * 1024;
/** the largest file of a kind */
export const libraryMaxBytes = (kind: LibraryKind): number => (kind === 'snapshots' ? LIBRARY_SNAPSHOT_MAX_BYTES : kind === 'songs' ? LIBRARY_SONG_MAX_BYTES : LIBRARY_MAX_BYTES);
/** the most colours a row (a frame) of a colour table has */
export const LIBRARY_ROW_MAX = 4096;
/** the longest name a file gets (without its extension and a " (2)"): the folder's path comes in front of it */
export const LIBRARY_STEM_MAX = 140;

/** C64 colour numbers: the background (00), the colours of the pairs 01 and 10, and a set pixel (hires) or 11 */
export interface LibraryColors { bg: number; fg: number; mc1: number; mc2: number }

/** where the bytes were taken from */
export interface LibrarySource {
  /** what the file's name says about it, as the user left it ("Comaland side 1 - file25") */
  text?: string;
  /** the project, the file the bytes were in (a PRG, a snapshot), the disk or tape the file was opened from */
  project?: string;
  file?: string;
  disk?: string;
  /** where the bytes were in memory (end excluded) */
  start?: Addr;
  end?: Addr;
}

/** a sample player with nothing to call each frame (an RSID): what VICE's player needs to play it again */
export interface LibraryDigi { nmi: boolean; hz: number; irq?: { handler: Addr; kernal: boolean } }

/** The disk and tape images that were mounted when a snapshot was taken (as a project keeps them, spec 13.5t: their
 *  files' paths, which one was in drive 8 and in the datasette), and the pulse the tape stood at (`tapePos`): a
 *  snapshot of the library has them mounted again as it is opened */
export interface LibraryMedia extends ProjectMedia { tapePos?: number }

/** what library.json keeps of a file: its name in the library, when it was added, its bytes' hash (a file renamed by
 *  hand is found again by it), where it was taken from, and how it is drawn or played */
export interface LibraryEntry {
  kind: LibraryKind;
  /** the file's name in its kind's folder; an instrument's with the folder it is sorted in ("Lead/Acid.mins") */
  file: string;
  name: string;
  added: number;
  hash: string;
  from?: LibrarySource;
  /** sprites and charsets: multicolour, and the colours they are drawn in (a bitmap: multicolour as its format is) */
  mc?: boolean;
  colors?: LibraryColors;
  /** SIDs: a sample player's interrupt (VICE's player starts its timers again) and what its init writes */
  digi?: LibraryDigi;
  busy?: [Addr, Addr][];
  /** a colour table: how many colours a row has, a frame of an animation each (missing: it is one row) */
  row?: number;
  /** a table: its bytes are words (the low byte first), or are to be written as a table of low bytes and one of high
   *  bytes (its data words too); missing: bytes */
  as?: AsmDataAs;
  /** a snapshot: the disks and tapes mounted when it was taken (paths of this computer: not in the .vsf itself) */
  media?: LibraryMedia;
}

/** a file of the library as the app gets it: its entry (made up from the file for one put there by hand, `own`), its
 *  bytes (a .sid whole, sprites and a charset without a load address, a picture as pictureData has it whatever its
 *  format, and one in a FLI or interlace mode whole, `conv` its format) and the load address a file had */
export interface LibraryItem extends LibraryEntry {
  data: Uint8Array;
  load?: Addr;
  /** a picture that is more than a bitmap, a screen and colour RAM (FLI, AFLI, two frames in turn): `data` is its file */
  conv?: ConvFormat;
  /** a charset or sprites that are a picture (gfx-pic.ts): how they lie and all their colours. `data` is the charset, or
   *  the sprites, alone; `mc` and `colors` are for those, as the picture has them */
  pic?: GfxPic;
  own?: boolean;
}

/** a file found in a kind's folder */
export interface LibraryFile { kind: LibraryKind; file: string; bytes: Uint8Array; mtime: number }

/** FNV-1a of the bytes, 8 hex digits: the same bytes added again are found in the library */
export function libraryHash(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const v of bytes) h = Math.imul(h ^ v, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** A file name Windows (and every other system) takes: no \ / : * ? " < > | or control characters (each becomes _),
 *  spaces run together, no dot or space at the end, no - or . first (taken for an option or hidden), not a device's
 *  name, at most `max` characters; nothing left is "untitled". */
export function safeFileName(s: string, max = LIBRARY_STEM_MAX): string {
  // eslint-disable-next-line no-control-regex
  let t = s.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-.\s]+/, '');
  if (t.length > max) t = t.slice(0, max);
  t = t.replace(/[.\s]+$/, '');
  if (!t) return 'untitled';
  return RESERVED.test(t) ? `_${t}` : t;
}

/** a file's name without its folder and extension */
export const fileStem = (name: string): string => name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || name;

/** a name as the source's names are compared: letters and digits only, any case ("INTRO 3 V1.0" = "intro_3_v1_0") */
const sameName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** What a file's name says about where the bytes were taken from: the disk (or tape) the file came from, the file and
 *  the project, each once (one whose name another already holds is left out, whatever its spaces, dots and
 *  underscores: the project "Comaland" with its disk "Comaland side 1", the project "INTRO 3 V1.0" with its file
 *  "INTRO_3_V1_0.prg"), extensions left out: "Comaland side 1 - file25_1000". */
export function librarySourceText(from: LibrarySource): string {
  const parts: string[] = [];
  // (a disk's and a file's extension left out, .d64 or .prg, not the ".0" of a version: a project's name has none)
  for (const [p, file] of [[from.disk, true], [from.file, true], [from.project, false]] as const) {
    const t = p ? (file ? p.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z][A-Za-z0-9]{0,3}$/, '') : p).replace(/\s+/g, ' ').trim() : '';
    const low = sameName(t);
    if (!low) continue;
    // one that holds an earlier one, or is it, takes its place (the project "Comaland II" after the file "Comaland", the
    // project's name for the file's)
    const i = parts.findIndex(q => low.includes(sameName(q)));
    if (i >= 0) { parts.splice(i, 1, t); continue; }
    if (!parts.some(q => sameName(q).includes(low))) parts.push(t);
  }
  return parts.join(' - ');
}

/** the bytes' addresses as a file name has them: "$1000-$1fff" */
export const libraryRange = (start?: Addr, end?: Addr): string => (start != null && end != null && end > start ? `$${h4(start)}-$${h4(end - 1)}` : '');

/** The name a file gets in the library, without its extension: where it was taken from, its name and its addresses,
 *  "Comaland side 1 - file25_1000 - music_1000 ($1000-$1fff)". A name that is the source already is not said twice. */
export function libraryStem(name: string, from: LibrarySource = {}): string {
  const where = (from.text ?? librarySourceText(from)).trim(), what = name.trim();
  const range = libraryRange(from.start, from.end);
  const head = [where, what].filter((p, i, a) => p && (i === 0 || p.toLowerCase() !== a[0].toLowerCase())).join(' - ');
  // the addresses are kept when the rest is cut to fit
  const tail = range ? ` (${range})` : '';
  return safeFileName(`${safeFileName(head || 'untitled', LIBRARY_STEM_MAX - tail.length)}${tail}`);
}

/** `stem` with the kind's extension, made unique among `taken` (a folder's files, any case): "… (2).sid" */
export function uniqueLibraryName(stem: string, ext: string, taken: Iterable<string>): string {
  const low = new Set([...taken].map(t => t.toLowerCase()));
  let name = `${stem}.${ext}`;
  for (let n = 2; low.has(name.toLowerCase()); n++) name = `${stem} (${n}).${ext}`;
  return name;
}

/** whether a name can be that of a folder the instruments are sorted in */
export const isLibraryFolderName = (name: string): boolean => name.length <= 60 && safeFileName(name, 60) === name;

/** whether `file` is a plain file name the kind's folder reads (no folder in it, but the one an instrument is sorted in) */
export function isLibraryFileName(kind: LibraryKind, file: string): boolean {
  const cut = kind === 'instruments' ? file.indexOf('/') : -1;
  if (cut >= 0) return isLibraryFolderName(file.slice(0, cut)) && !file.includes('/', cut + 1) && isLibraryFileName(kind, file.slice(cut + 1));
  if (!file || file.length > 255 || /[\\/:*?"<>|]/.test(file) || file === '.' || file === '..' || /^[.\s]/.test(file)) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(file)) return false;
  const ext = /\.([^.]+)$/.exec(file)?.[1].toLowerCase();
  return !!ext && LIBRARY_READS[kind].includes(ext);
}

/** a charset as a .64c file: a PRG, its load address first */
export const charsetFile = (bytes: Uint8Array, load: Addr): Uint8Array => makePrg(load, bytes);

/** sprites as a .spr file: 64 bytes each, a last one that is not whole filled up with zeros */
export function spriteFile(bytes: Uint8Array): Uint8Array {
  const n = Math.max(1, Math.ceil(bytes.length / 64)) * 64;
  if (n === bytes.length) return bytes.slice();
  const out = new Uint8Array(n);
  out.set(bytes);
  return out;
}

/** Latin-1, as a PSID's texts are; what is not is ? */
const latin1 = (s: string) => [...s].map(c => { const k = c.codePointAt(0)!; return k >= 0x20 && k <= 0xff && (k < 0x7f || k >= 0xa0) ? k : 0x3f; });

/** A .sid with its three texts (name, author, released: 31 characters each, Latin-1) set; those not given stay. */
export function sidWithTexts(sid: Uint8Array, t: { name?: string; author?: string; released?: string }): Uint8Array {
  const out = sid.slice();
  const put = (o: number, s?: string) => {
    if (s == null) return;
    out.fill(0, o, o + 32);
    latin1(s.trim()).slice(0, 31).forEach((k, i) => { out[o + i] = k; });
  };
  put(0x16, t.name); put(0x36, t.author); put(0x56, t.released);
  return out;
}

const isSid = (u8: Uint8Array) => u8.length >= 0x7e && ((u8[0] === 0x50 || u8[0] === 0x52) && u8[1] === 0x53 && u8[2] === 0x49 && u8[3] === 0x44);

/** What a file of the library holds: a .sid whole (a PSID or RSID), sprites and a charset without the load address a
 *  file has (a .64c always; another when its length is 2 more than whole sprites or characters), a picture as
 *  pictureData has it (`mc` as its format is, by its extension) or, in a FLI or interlace mode, whole with its format
 *  (`conv`), a picture of characters or sprites (.mchr, .mspr) as the charset or the sprites with the picture (`pic`), a
 *  snapshot whole (a C64's, in VICE's format), a song and an instrument of SidTracker's whole, with the `name` they have
 *  in them; or why it is not one. */
export function readLibraryFile(kind: LibraryKind, file: string, bytes: Uint8Array): { data: Uint8Array; load?: Addr; mc?: boolean; conv?: ConvFormat; pic?: GfxPic; name?: string } | { problem: string } {
  if (!bytes.length) return { problem: 'empty' };
  if (isLibraryTracker(kind)) {
    if (bytes.length > libraryMaxBytes(kind)) return { problem: `${bytes.length} bytes, more than ${kind === 'songs' ? 'SidTracker opens' : 'an instrument has'}` };
    try { const t = new TextDecoder().decode(bytes); return { data: bytes, name: (kind === 'songs' ? readSong(t).title : readInstrument(t).name).trim() }; } catch (e) { return { problem: e instanceof Error ? e.message : String(e) }; }
  }
  if (kind === 'snapshots') {
    if (bytes.length > LIBRARY_SNAPSHOT_MAX_BYTES) return { problem: `${bytes.length} bytes, more than a snapshot of a C64 is` };
    if (!isVsf(bytes)) return { problem: 'not a VICE snapshot' };
    try { parseVsf(bytes, file); } catch (e) { return { problem: e instanceof Error ? e.message : String(e) }; }
    return { data: bytes };
  }
  if (bytes.length > LIBRARY_MAX_BYTES) return { problem: `${bytes.length} bytes, more than a C64 holds` };
  if (kind === 'sid') return isSid(bytes) ? { data: bytes } : { problem: 'not a PSID or RSID file' };
  if (kind === 'bitmaps') {
    const f = pictureFormatOf(file);
    if (!f) {
      const w = readPictureFile(file, bytes);
      return 'problem' in w ? w : { data: bytes, mc: CONV_FORMATS[w.format].mode !== 'afli', conv: w.format };
    }
    const p = readPicture(f, bytes);
    return 'problem' in p ? p : { data: pictureData(p), mc: p.mc };
  }
  if (kind === 'colours' || kind === 'tables') {
    // (plain bytes: only a .prg says that it has a load address)
    if (!/\.prg$/i.test(file)) return { data: bytes };
    return bytes.length < 3 ? { problem: 'no bytes after the load address' } : { data: bytes.slice(2), load: bytes[0] | (bytes[1] << 8) };
  }
  if (isGfxPic(bytes) || file.toLowerCase().endsWith(`.${GFX_PIC_EXT[kind]}`)) {
    const p = readGfxPic(bytes);
    if ('problem' in p) return p;
    return p.kind === kind ? { data: gfxPicData(p), mc: gfxPicMc(p), pic: p } : { problem: `a picture of ${p.kind === 'chars' ? 'characters, not of sprites' : 'sprites, not of characters'}` };
  }
  const unit = kind === 'chars' ? 8 : 64;
  const withLoad = (kind === 'chars' && /\.64c$/i.test(file)) || (bytes.length > 2 && bytes.length % unit === 2);
  if (withLoad) {
    if (bytes.length < 3) return { problem: 'no bytes after the load address' };
    return { data: bytes.slice(2), load: bytes[0] | (bytes[1] << 8) };
  }
  return { data: bytes };
}

/** a song's or an instrument's file with another name in it (a song's title) */
export function trackerFileNamed(kind: 'songs' | 'instruments', data: Uint8Array, name: string): Uint8Array {
  const t = new TextDecoder().decode(data);
  return new TextEncoder().encode(kind === 'songs' ? songText({ ...readSong(t), title: name.slice(0, 32).trim() }) : instrumentText({ ...readInstrument(t), name: name.slice(0, 40).trim() }));
}

/** What an item is known again by, the hash of its bytes as the library has them (LibraryItem.data): those of a picture of
 *  characters or sprites are the whole file's, as two can have the same charset. */
export const libraryItemHash = (r: { data: Uint8Array; pic?: GfxPic }, bytes: Uint8Array): string => libraryHash(r.pic ? bytes : r.data);

const isByte = (v: unknown, max = 0xff): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const str = (v: unknown, max = 400): string | undefined => (typeof v === 'string' && v.length <= max ? v : undefined);

function readSource(v: unknown): LibrarySource | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>, s: LibrarySource = {};
  for (const k of ['text', 'project', 'file', 'disk'] as const) { const t = str(o[k]); if (t != null) s[k] = t; }
  if (isByte(o.start, 0xffff) && isByte(o.end, 0x10000) && (o.end as number) > (o.start as number)) { s.start = o.start; s.end = o.end as number; }
  return Object.keys(s).length ? s : undefined;
}

function readColors(v: unknown): LibraryColors | undefined {
  const o = v as Partial<LibraryColors> | null;
  return o && typeof o === 'object' && isByte(o.bg, 15) && isByte(o.fg, 15) && isByte(o.mc1, 15) && isByte(o.mc2, 15) ? { bg: o.bg, fg: o.fg, mc1: o.mc1, mc2: o.mc2 } : undefined;
}

function readDigi(v: unknown): LibraryDigi | undefined {
  const o = v as Partial<LibraryDigi> | null;
  if (!o || typeof o !== 'object' || typeof o.nmi !== 'boolean' || !Number.isFinite(o.hz)) return undefined;
  const irq = o.irq && isByte(o.irq.handler, 0xffff) && typeof o.irq.kernal === 'boolean' ? { handler: o.irq.handler, kernal: o.irq.kernal } : undefined;
  return { nmi: o.nmi, hz: Number(o.hz), ...(irq ? { irq } : {}) };
}

/** a snapshot's disks and tapes as they are kept (tidyMedia, and where the tape stood); undefined with none */
export function tidyLibraryMedia(v: unknown): LibraryMedia | undefined {
  const m = tidyMedia(v), pos = (v as LibraryMedia | null | undefined)?.tapePos;
  return m && { ...m, ...(m.tapes && Number.isInteger(pos) && pos! >= 0 ? { tapePos: pos } : {}) };
}

/** a colour table's row and how a table's values are written, those of an entry that are (its kind's only) */
export function tidyLibraryTable(kind: LibraryKind, v: { row?: unknown; as?: unknown }): Pick<LibraryEntry, 'row' | 'as'> {
  return {
    ...(kind === 'colours' && isByte(v.row, LIBRARY_ROW_MAX) && v.row > 0 ? { row: v.row } : {}),
    ...(kind === 'tables' && (v.as === 'words' || v.as === 'lohi') ? { as: v.as } : {}),
  };
}

/** library.json's entries, those that are entries (anything else in it left out) */
export function readLibraryIndex(v: unknown): LibraryEntry[] {
  const items = v && typeof v === 'object' && Array.isArray((v as { items?: unknown }).items) ? (v as { items: unknown[] }).items : [];
  const out: LibraryEntry[] = [];
  for (const x of items) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const kind = LIBRARY_KINDS.find(k => k === o.kind);
    const file = str(o.file, 255), name = str(o.name), hash = str(o.hash, 16);
    if (!kind || !file || !isLibraryFileName(kind, file) || name == null || !hash) continue;
    const from = readSource(o.from), colors = readColors(o.colors), digi = readDigi(o.digi), media = kind === 'snapshots' ? tidyLibraryMedia(o.media) : undefined;
    const busy = Array.isArray(o.busy) ? o.busy.filter((r): r is [Addr, Addr] => Array.isArray(r) && r.length === 2 && isByte(r[0], 0xffff) && isByte(r[1], 0x10000) && r[1] > r[0]) : [];
    out.push({ kind, file, name, added: Number.isFinite(o.added) ? Number(o.added) : 0, hash,
      ...(from ? { from } : {}), ...(typeof o.mc === 'boolean' ? { mc: o.mc } : {}), ...(colors ? { colors } : {}), ...(digi ? { digi } : {}), ...(busy.length ? { busy } : {}), ...tidyLibraryTable(kind, o), ...(media ? { media } : {}) });
  }
  return out;
}

/** library.json as it is written */
export const libraryIndexJson = (entries: readonly LibraryEntry[]): string => JSON.stringify({ version: 1, items: entries }, null, 1);

const key = (kind: LibraryKind, file: string) => `${kind}/${file.toLowerCase()}`;

/**
 * The library as the folders hold it: each file with its entry, found by its name, or (a file renamed by hand) by its
 * bytes' hash among the entries whose file is gone; a file with no entry is one put there by hand (`own`), named after
 * the file (a song and an instrument by the name in them), added when it was last written. Entries whose file is gone
 * are dropped from the index. Files that are not of their kind (a .bin that is no charset) are left out. `unread`: what is
 * there and cannot be read now, as another program holds it: a file, or a folder ('' a kind's own, 'Lead/' one of the
 * instruments'). It gives no items, and no entry is dropped whose file it may be. `changed`: the index is not as it was read.
 */
export function libraryItems(index: readonly LibraryEntry[], files: readonly LibraryFile[], unread: readonly Pick<LibraryEntry, 'kind' | 'file'>[] = []): { items: LibraryItem[]; index: LibraryEntry[]; changed: boolean } {
  const byFile = new Map(index.map(e => [key(e.kind, e.file), e]));
  const present = new Set(files.map(f => key(f.kind, f.file)));
  const held = (e: LibraryEntry) => unread.some(u => { const k = key(u.kind, u.file); return k.endsWith('/') ? key(e.kind, e.file).startsWith(k) : key(e.kind, e.file) === k; });
  const away = index.filter(e => !present.has(key(e.kind, e.file)));
  // entries whose file is not there any more, by their hash: a file renamed by hand finds its entry again
  const lost = away.filter(e => !held(e));
  const items: LibraryItem[] = [], next: LibraryEntry[] = [];
  let changed = false;
  for (const f of files) {
    const r = readLibraryFile(f.kind, f.file, f.bytes);
    let e = byFile.get(key(f.kind, f.file));
    // (a file with an entry may be half of what it will be, as another program writes it: its entry stays)
    if ('problem' in r) { if (e) next.push(e); continue; }
    const hash = libraryItemHash(r, f.bytes);
    if (!e) {
      const i = lost.findIndex(x => x.kind === f.kind && x.hash === hash);
      if (i >= 0) { e = { ...lost[i], file: f.file }; lost.splice(i, 1); changed = true; }
    }
    // (a song SidTracker has saved there again, or an instrument written anew: it is called what it is called now)
    if (e && e.hash !== hash) { e = { ...e, hash, ...(r.name ? { name: r.name } : {}) }; changed = true; }
    // (a picture is multicolour as its format is, and one of characters or sprites has its colours in it)
    const mc = { ...(r.mc != null ? { mc: r.mc } : {}), ...(r.conv ? { conv: r.conv } : {}), ...(r.pic ? { pic: r.pic, colors: gfxPicColors(r.pic) } : {}) };
    if (e) {
      next.push(e);
      items.push({ ...e, data: r.data, ...(r.load != null ? { load: r.load } : {}), ...mc });
    } else items.push({ kind: f.kind, file: f.file, name: r.name || fileStem(f.file), added: f.mtime, hash, data: r.data, ...(r.load != null ? { load: r.load } : {}), ...mc, own: true });
  }
  // (a file that cannot be read and has no entry may be one of the lost, renamed by hand)
  next.push(...away.filter(held), ...lost.filter(e => unread.some(u => u.kind === e.kind && !byFile.has(key(u.kind, u.file)))));
  if (next.length !== index.length) changed = true;
  return { items, index: next, changed };
}

// ---- playlists (spec 10.6): lists of the library's SIDs, in an order of the user's, played one after the other in Mimir's
// own SID player (its arrows: the next tune, the one before). Kept in a file of their own in the library's folder, so
// that an index written again never touches them.

/** the playlists' file in the library's folder */
export const LIBRARY_PLAYLISTS = 'playlists.json';
export const PLAYLISTS_MAX = 200;
export const PLAYLIST_TUNES_MAX = 2000;
export const PLAYLIST_NAME_MAX = 80;

/** A tune of a playlist: a .sid of the library's SIDs by its file's name there, with its bytes' hash (a file renamed by
 *  hand is found again by it), and the song to start (0: the first; not given: the one the .sid starts with). */
export interface PlaylistTune { file: string; hash: string; song?: number }
/** a playlist: its name (one of a name, whatever its case) and its tunes in order; a tune can be in it more than once */
export interface LibraryPlaylist { name: string; tunes: PlaylistTune[] }

/** a name as a playlist has it: spaces run together, none at the ends, at most PLAYLIST_NAME_MAX characters */
// eslint-disable-next-line no-control-regex
export const playlistName = (s: string): string => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PLAYLIST_NAME_MAX).trim();
const sameList = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** the playlist of a name, whatever its case */
export const playlistOf = (lists: readonly LibraryPlaylist[], name: string): LibraryPlaylist | undefined => lists.find(l => sameList(l.name, name));

function readTune(v: unknown): PlaylistTune | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const file = str(o.file, 255), hash = str(o.hash, 16);
  if (!file || !isLibraryFileName('sid', file) || !hash) return null;
  return { file, hash, ...(isByte(o.song) ? { song: o.song } : {}) };
}

/** playlists.json's playlists, those that are playlists (anything else in it left out; a name twice: the first) */
export function readPlaylists(v: unknown): LibraryPlaylist[] {
  const all = v && typeof v === 'object' && Array.isArray((v as { playlists?: unknown }).playlists) ? (v as { playlists: unknown[] }).playlists : Array.isArray(v) ? v as unknown[] : [];
  const out: LibraryPlaylist[] = [];
  for (const x of all) {
    if (out.length >= PLAYLISTS_MAX) break;
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const name = typeof o.name === 'string' ? playlistName(o.name) : '';
    if (!name || playlistOf(out, name)) continue;
    const tunes = (Array.isArray(o.tunes) ? o.tunes : []).map(readTune).filter((t): t is PlaylistTune => !!t).slice(0, PLAYLIST_TUNES_MAX);
    out.push({ name, tunes });
  }
  return out;
}

/** playlists.json as it is written */
export const playlistsJson = (lists: readonly LibraryPlaylist[]): string => JSON.stringify({ version: 1, playlists: lists }, null, 1);

/**
 * The playlists as the library's SIDs are now: a tune whose file is there keeps it (its hash as the file's is now); one
 * whose file is gone takes the file that has its bytes (renamed by hand), when there is one. A tune whose file is
 * nowhere stays as it is: the list is the user's work, and the file may come back (the app shows it as gone, and it
 * can be taken out there). `changed`: the playlists are not as they were given.
 */
export function playlistsNow(lists: readonly LibraryPlaylist[], sids: readonly Pick<LibraryEntry, 'file' | 'hash'>[]): { playlists: LibraryPlaylist[]; changed: boolean } {
  const byFile = new Map(sids.map(i => [i.file.toLowerCase(), i]));
  let changed = false;
  const playlists = lists.map(l => ({ name: l.name, tunes: l.tunes.map(t => {
    const there = byFile.get(t.file.toLowerCase()) ?? sids.find(i => i.hash === t.hash);
    if (!there || (there.file === t.file && there.hash === t.hash)) return t;
    changed = true;
    return { ...t, file: there.file, hash: there.hash };
  }) }));
  return { playlists, changed };
}

/** a name no playlist has yet: "Playlist 1", "Playlist 2" … */
export function newPlaylistName(lists: readonly LibraryPlaylist[]): string {
  for (let n = 1; ; n++) if (!playlistOf(lists, `Playlist ${n}`)) return `Playlist ${n}`;
}

const listOr = (lists: readonly LibraryPlaylist[], name: string): number => {
  const i = lists.findIndex(l => sameList(l.name, name));
  if (i < 0) throw new Error(`There is no playlist "${name}"`);
  return i;
};
const withList = (lists: readonly LibraryPlaylist[], name: string, fn: (l: LibraryPlaylist) => LibraryPlaylist): LibraryPlaylist[] => {
  const i = listOr(lists, name);
  return lists.map((l, k) => (k === i ? fn(l) : l));
};

/** a new, empty playlist last; an Error says why not (no name, a name there is, too many) */
export function addPlaylist(lists: readonly LibraryPlaylist[], name: string): LibraryPlaylist[] {
  const n = playlistName(name);
  if (!n) throw new Error('A playlist needs a name');
  if (playlistOf(lists, n)) throw new Error(`There is a playlist "${playlistOf(lists, n)!.name}" already`);
  if (lists.length >= PLAYLISTS_MAX) throw new Error(`The library has ${PLAYLISTS_MAX} playlists, the most it keeps`);
  return [...lists, { name: n, tunes: [] }];
}
export function renamePlaylist(lists: readonly LibraryPlaylist[], name: string, to: string): LibraryPlaylist[] {
  const n = playlistName(to), i = listOr(lists, name);
  if (!n) throw new Error('A playlist needs a name');
  const other = lists.findIndex(l => sameList(l.name, n));
  if (other >= 0 && other !== i) throw new Error(`There is a playlist "${lists[other].name}" already`);
  return lists.map((l, k) => (k === i ? { ...l, name: n } : l));
}
export const removePlaylist = (lists: readonly LibraryPlaylist[], name: string): LibraryPlaylist[] => { const i = listOr(lists, name); return lists.filter((_l, k) => k !== i); };

const sameTune = (a: PlaylistTune, b: PlaylistTune) => a.file.toLowerCase() === b.file.toLowerCase() && (a.song ?? -1) === (b.song ?? -1);
/** tunes put last in a playlist, those it does not have already (the same file with the same song); `added`: how many */
export function addPlaylistTunes(lists: readonly LibraryPlaylist[], name: string, tunes: readonly PlaylistTune[]): { playlists: LibraryPlaylist[]; added: number } {
  let added = 0;
  const playlists = withList(lists, name, l => {
    const next = l.tunes.slice();
    for (const t of tunes) {
      if (next.some(x => sameTune(x, t))) continue;
      if (next.length >= PLAYLIST_TUNES_MAX) throw new Error(`The playlist has ${PLAYLIST_TUNES_MAX} tunes, the most it keeps`);
      next.push({ file: t.file, hash: t.hash, ...(t.song != null ? { song: t.song } : {}) });
      added++;
    }
    return { ...l, tunes: next };
  });
  return { playlists, added };
}
/** the tune at `index` taken out of a playlist */
export const removePlaylistTune = (lists: readonly LibraryPlaylist[], name: string, index: number): LibraryPlaylist[] => withList(lists, name, l => ({ ...l, tunes: l.tunes.filter((_t, i) => i !== index) }));
/** the tune at `from` moved to `to` in a playlist (both in it, else nothing is moved) */
export function movePlaylistTune(lists: readonly LibraryPlaylist[], name: string, from: number, to: number): LibraryPlaylist[] {
  return withList(lists, name, l => {
    if (from === to || from < 0 || to < 0 || from >= l.tunes.length || to >= l.tunes.length) return l;
    const tunes = l.tunes.slice(), [t] = tunes.splice(from, 1);
    tunes.splice(to, 0, t);
    return { ...l, tunes };
  });
}
/** a file of the library's SIDs under another name or with other bytes (renamed in the app): the playlists' tunes follow */
export const playlistsFileChanged = (lists: readonly LibraryPlaylist[], was: string, file: string, hash: string): LibraryPlaylist[] =>
  lists.map(l => (l.tunes.some(t => t.file.toLowerCase() === was.toLowerCase()) ? { ...l, tunes: l.tunes.map(t => (t.file.toLowerCase() === was.toLowerCase() ? { ...t, file, hash } : t)) } : l));
/** a file of the library's SIDs moved to the Recycle Bin in the app: its tunes are taken out of the playlists */
export const playlistsFileRemoved = (lists: readonly LibraryPlaylist[], file: string): LibraryPlaylist[] =>
  lists.map(l => (l.tunes.some(t => t.file.toLowerCase() === file.toLowerCase()) ? { ...l, tunes: l.tunes.filter(t => t.file.toLowerCase() !== file.toLowerCase()) } : l));
