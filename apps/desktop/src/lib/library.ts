/* The library (spec 10.6) in the app: which blocks can go in it, what a file of it is called and holds, the search, and
 * its pictures. Pure, so the views and the tests share it. */
import { C64_RGB, CONV_FORMATS, CONV_MODES, convFrames, convRgba, instrumentText, libraryFolderOf, libraryFolderOrder, libraryPlace, LIBRARY_INS_FOLDERS, readInstrument, readSong, type TrkInstrument, type TrkSong, readPictureFile, libraryColourRows, libraryHash, libraryTableValues, parsePsid, parseVsf, PICTURE_INFO, pictureFormatOf, pictureFromData, readMimirSnapshot, snapshotVicState, vicScreen, type AsmDataAs, type Block, type BlockKind, type LibraryColors, type LibraryItem, type LibraryKind, type PsidInfo, type Snapshot, type SnapshotNote } from '@mimir/core';
import { builtinFont, gfxImage, pictureImage } from './gfxview';
import { C64, hexRgb } from './palette';
import { isColourBlock } from './colourlines';
import { graphY, seriesOf, type Series } from './datagraph';
import { instrumentWords } from './tracker-instruments';
import { picImage, picWhat, type PicView } from './gfxpic';

/** each kind as the library names it: a folder, one of it, and many */
export const LIB_KIND: Record<LibraryKind, { folder: string; one: string; many: string; icon: 'music' | 'sprite' | 'grid' | 'image' | 'palette' | 'graph' | 'flag' | 'piano' | 'sliders' }> = {
  sid: { folder: 'SIDs', one: 'SID tune', many: 'SID tunes', icon: 'music' },
  sprites: { folder: 'Sprites', one: 'sprite set', many: 'sprite sets', icon: 'sprite' },
  chars: { folder: 'Chars', one: 'charset', many: 'charsets', icon: 'grid' },
  bitmaps: { folder: 'Bitmaps', one: 'bitmap', many: 'bitmaps', icon: 'image' },
  colours: { folder: 'Colour tables', one: 'colour table', many: 'colour tables', icon: 'palette' },
  tables: { folder: 'Tables', one: 'table', many: 'tables', icon: 'graph' },
  snapshots: { folder: 'Snapshots', one: 'snapshot', many: 'snapshots', icon: 'flag' },
  // (their folders are SidTracker and SidTracker\Instruments: core's libraryPlace says where a file is)
  songs: { folder: 'SidTracker songs', one: 'SidTracker song', many: 'SidTracker songs', icon: 'piano' },
  instruments: { folder: 'SidTracker instruments', one: 'instrument', many: 'instruments', icon: 'sliders' },
};

/** what is read of a file of SidTracker's, once for its bytes (null: it is not one) */
const once = <T>(read: (text: string) => T): ((data: Uint8Array) => T | null) => {
  const got = new WeakMap<Uint8Array, T | null>();
  return data => {
    let v = got.get(data);
    if (v === undefined) { try { v = read(new TextDecoder().decode(data)); } catch { v = null; } got.set(data, v); }
    return v;
  };
};
const song = once<TrkSong>(readSong), instrument = once<TrkInstrument>(readInstrument);
/** a song of SidTracker's in the library; null: another kind of item */
export const songInfo = (item: Pick<LibraryItem, 'kind' | 'data'>): TrkSong | null => (item.kind === 'songs' ? song(item.data) : null);
/** an instrument of the library; null: another kind of item */
export const instrumentInfo = (item: Pick<LibraryItem, 'kind' | 'data'>): TrkInstrument | null => (item.kind === 'instruments' ? instrument(item.data) : null);
/** The folders the instruments are sorted in with those in each, in their order: the library's own, also with nothing in
 *  them, and those made by hand. */
export function instrumentFolders(items: readonly LibraryItem[]): { folder: string; list: LibraryItem[] }[] {
  const by = new Map<string, LibraryItem[]>(LIBRARY_INS_FOLDERS.map(f => [f, []]));
  for (const i of items) if (i.kind === 'instruments') { const f = libraryFolderOf(i.file); by.set(f, [...by.get(f) ?? [], i]); }
  return [...by].map(([folder, list]) => ({ folder, list })).sort((a, b) => libraryFolderOrder(a.folder, b.folder));
}
/** where a song of the library is on this computer (`dir`: the library's folder) */
export const songPath = (dir: string, file: string): string => `${dir.replace(/[\\/]+$/, '')}\\${libraryPlace('songs', file)}`;
/** "3 scenes" */
export const many = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What a snapshot of the library is (a .vsf: one the debugger's Snapshots saved, or one of VICE's put in the folder):
 *  where its CPU and its raster beam stood, $01, what it says of itself (`note`; a snapshot of VICE's: nothing), the
 *  VICE that wrote it, and the picture its screen had (`picture`: the frame as the debugger's VIC drew it; a snapshot
 *  of VICE's: drawn from its registers of that moment, with Mimir's own letters for the character ROM). Null: not a
 *  snapshot Mimir reads. */
export interface SnapInfo {
  pc: number | null; a: number; x: number; y: number; sp: number; status: number;
  port: number; line: number | null; cycle: number | null;
  note: SnapshotNote; mimir: boolean; vice: string | null; machine: string;
  picture: { width: number; height: number; pixels: Uint8Array } | null;
}
const snaps = new WeakMap<Uint8Array, SnapInfo | null>();
/** Mimir's letters where the VIC reads the character ROM: the upper case set and its reverse, twice */
let letters: Uint8Array | null = null;
const lettersRom = () => { if (!letters) { letters = new Uint8Array(0x1000); letters.set(builtinFont()); letters.set(builtinFont(), 0x800); } return letters; };
function drawn(s: Snapshot): SnapInfo['picture'] {
  const st = snapshotVicState(s);
  if (!st || !s.vic) return null;
  try { return vicScreen(st, s.ram, s.vic.colorRam, lettersRom()); } catch { return null; }
}
export function snapInfo(item: Pick<LibraryItem, 'kind' | 'data'>): SnapInfo | null {
  if (item.kind !== 'snapshots') return null;
  if (snaps.has(item.data)) return snaps.get(item.data)!;
  let info: SnapInfo | null = null;
  try {
    const s = parseVsf(item.data), own = readMimirSnapshot(item.data), c = s.cpu;
    info = { pc: c?.pc ?? null, a: c?.a ?? 0, x: c?.x ?? 0, y: c?.y ?? 0, sp: c?.sp ?? 0, status: c?.status ?? 0, port: s.port.data, line: s.vic?.line ?? null, cycle: s.vic?.cycle ?? null,
      note: own?.note ?? {}, mimir: !!own, vice: s.vice, machine: s.machine, picture: own?.picture ?? drawn(s) };
  } catch { info = null; }
  snaps.set(item.data, info);
  return info;
}

/** the library a block of this type goes in: music, sprite data, a charset and a bitmap (null: none) */
/** a kind that Paint opens (spec 10.12) */
export const isPaintable = (k: LibraryKind | null): boolean => k === 'sprites' || k === 'chars' || k === 'bitmaps';
export const libraryKindOf = (type: BlockKind): LibraryKind | null => (type === 'music' ? 'sid' : type === 'sprite' ? 'sprites' : type === 'charset' ? 'chars' : type === 'bitmap' ? 'bitmaps' : null);

/** the library a block of values goes in (Add to library's table: spec 10.6, Färgtabeller och tabeller): a colour table
 *  among the colour tables, a table, words and a low/high table among the tables (null: it is no table; data can be
 *  added as one too, when it is asked for) */
export const libraryTableKindOf = (b: Pick<Block, 'type' | 'props'> | null | undefined): 'colours' | 'tables' | null =>
  (!b ? null : isColourBlock(b) ? 'colours' : b.type === 'table' || b.type === 'words' || b.type === 'lohi' ? 'tables' : null);

/** what is drawn of an item: its kind and bytes, (a picture) whether it is multicolour and its file (the format), the
 *  picture a charset or sprites are (then that is what is drawn), and a table's row or how its values are written */
export type LibraryShown = Pick<LibraryItem, 'kind' | 'data' | 'conv' | 'pic'> & { mc?: boolean; file?: string; row?: number; as?: AsmDataAs };

/** the colours the library draws in when an item has none of its own: those of the Graphics tab */
export const LIB_COLORS: LibraryColors = { bg: 0, fg: 1, mc1: 15, mc2: 12 };

/** a .sid's header, when it is one */
export function sidInfo(item: Pick<LibraryItem, 'kind' | 'data'>): PsidInfo | null {
  if (item.kind !== 'sid') return null;
  try { return parsePsid(item.data); } catch { return null; }
}

/** how many sprites or characters an item has (anything else: 1) */
export const itemCount = (item: Pick<LibraryItem, 'kind' | 'data'>): number => (item.kind === 'chars' ? Math.ceil(item.data.length / 8) : item.kind === 'sprites' ? Math.ceil(item.data.length / 64) : 1);

/** the paint program a picture's file is from: "Koala Painter" (null: not a picture, or no file yet) */
export const itemFormat = (item: { kind: LibraryKind; file?: string; conv?: LibraryItem['conv'] }): string | null => { if (item.conv) return CONV_FORMATS[item.conv].label; const f = item.kind === 'bitmaps' && item.file ? pictureFormatOf(item.file) : null; return f ? PICTURE_INFO[f].label : null; };

/** what an item is, in a few words: "SID tune, 3 songs", "16 sprites", "256 characters", "multicolour, Koala Painter" */
export function itemWhat(item: LibraryShown): string {
  if (item.pic) return picWhat(item.pic);
  const n = itemCount(item);
  if (item.kind === 'sid') { const s = sidInfo(item); return s ? `${s.rsid ? 'RSID' : 'PSID'}${s.songs > 1 ? `, ${s.songs} songs` : ''}` : 'SID'; }
  if (item.kind === 'bitmaps') { const f = itemFormat(item); return `${item.conv ? `${CONV_MODES[CONV_FORMATS[item.conv].mode].label} picture` : `${item.mc ? 'multicolour' : 'hires'} bitmap`}${f ? `, ${f}` : ''}`; }
  if (item.kind === 'snapshots') {
    const s = snapInfo(item);
    if (!s) return 'snapshot';
    const at = s.pc != null ? `PC $${s.pc.toString(16).padStart(4, '0')}` : '';
    const time = s.note.seconds != null ? `${s.note.seconds.toFixed(2)} s` : '';
    return [s.mimir ? 'snapshot' : `VICE${s.vice ? ` ${s.vice}` : ''} snapshot`, at, time].filter(Boolean).join(', ');
  }
  if (item.kind === 'songs') { const t = songInfo(item); return t ? `${many(t.scenes.length, 'scene')}, ${many(t.instruments.length, 'instrument')}` : 'song'; }
  if (item.kind === 'instruments') { const i = instrumentInfo(item); return i ? instrumentWords(i) : 'instrument'; }
  if (item.kind === 'colours') {
    const rows = libraryColourRows(item), c = rows[0]?.length ?? 0, word = `${c} colour${c === 1 ? '' : 's'}`;
    return rows.length > 1 ? `${rows.length} frames of ${word}` : word;
  }
  if (item.kind === 'tables') {
    const v = libraryTableValues(item), one = (item.as ?? 'bytes') === 'bytes', word = one ? 'byte' : item.as === 'lohi' ? 'value' : 'word';
    const s = tableSeries(item), hex = (x: number) => `$${x.toString(16).padStart(one ? 2 : 4, '0')}`;
    const span = !v.length ? '' : s?.signed ? `, ${s.min} to ${s.max}` : (([lo, hi]) => (lo === hi ? `, all ${hex(lo)}` : `, ${hex(lo)} to ${hex(hi)}`))([v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]);
    return `${v.length} ${word}${v.length === 1 ? '' : 's'}${item.as === 'lohi' ? ' in low/high tables' : ''}${span}`;
  }
  return item.kind === 'sprites' ? `${n} sprite${n === 1 ? '' : 's'}` : `${n} character${n === 1 ? '' : 's'}`;
}

/** a table's values as a graph draws them (null: fewer than a graph has, or one value only) */
export const tableSeries = (item: { data: Uint8Array; as?: AsmDataAs }): Series | null => {
  const one = (item.as ?? 'bytes') === 'bytes';
  return seriesOf(libraryTableValues(item), 0, 1, one ? 8 : 16, one ? 'bytes' : 'words');
};

/** where an item was taken from, as a line: its source's text and its addresses */
export function itemFrom(item: Pick<LibraryItem, 'from' | 'own'>): string {
  if (item.own) return 'put in the folder by hand';
  const f = item.from;
  if (!f) return '';
  const range = f.start != null && f.end != null ? `$${f.start.toString(16).padStart(4, '0')}-$${(f.end - 1).toString(16).padStart(4, '0')}` : '';
  return [f.text, range].filter(Boolean).join(' · ');
}

/** the disks and tapes a snapshot has mounted again, as a line: "game_b.d64 in drive 8 (game_a.d64 with it)" */
export function snapMediaText(m: LibraryItem['media']): string {
  const name = (p: string) => p.replace(/^.*[\\/]/, '');
  const kind = (set: string[] | undefined, at: number | undefined, where: string) => {
    if (!set?.length) return '';
    const now = set[at ?? 0] ?? set[0], rest = set.filter(p => p !== now).map(name);
    return `${name(now)} in ${where}${rest.length ? ` (${rest.join(', ')} with it)` : ''}`;
  };
  return [kind(m?.disks, m?.disk, 'drive 8'), kind(m?.tapes, m?.tape, 'the datasette')].filter(Boolean).join(', ');
}

/** whether the search's words are all in the item's name, file, source or what it is (any case) */
export function libraryMatches(item: LibraryItem, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const s = sidInfo(item) ?? songInfo(item);
  const all = [item.name, item.file, item.from?.text, item.from?.project, item.from?.file, item.from?.disk, s?.author, s?.released, LIB_KIND[item.kind].folder, snapInfo(item)?.note.where, snapMediaText(item.media)].filter(Boolean).join(' ').toLowerCase();
  return words.every(w => all.includes(w));
}

/** the library's items in the order it lists them: the newest first */
export const libraryOrder = (items: readonly LibraryItem[]): LibraryItem[] => [...items].sort((a, b) => b.added - a.added || a.file.localeCompare(b.file));

/** the item of the library with these bytes (sprites and a charset without a load address, all of the file of one that is a
 *  picture, a .sid without its texts, which the dialog writes, an instrument without its name: the same sound), when
 *  there is one */
export function sameInLibrary(items: readonly LibraryItem[], kind: LibraryKind, data: Uint8Array): LibraryItem | null {
  const of = kind === 'sid' ? (d: Uint8Array) => libraryHash(sidBody(d)) : kind === 'instruments' ? (d: Uint8Array) => insBody(d) : null, hash = of ? of(data) : libraryHash(data);
  return items.find(i => i.kind === kind && (of ? of(i.data) : i.hash) === hash) ?? null;
}
/** an instrument's sound as text, whatever it is called */
export function insBody(data: Uint8Array): string {
  let b = bodies.get(data);
  if (b === undefined) { const i = instrument(data); b = i ? instrumentText({ ...i, name: '' }) : libraryHash(data); bodies.set(data, b); }
  return b;
}
/** (worked out once: every instrument that is marked is compared with every one the library has) */
const bodies = new WeakMap<Uint8Array, string>();
/** a .sid without its three texts (the name, author and released the user may change) */
const sidBody = (sid: Uint8Array) => { const b = sid.slice(); b.fill(0, 0x16, 0x76); return b; };

/** the name DeepSID gets a .sid under (letters, digits, _ . - only), with its hash to keep it apart from other tunes */
export function deepSidName(name: string, sid: Uint8Array): string {
  const stem = name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'tune';
  return `${stem}-${libraryHash(sid).slice(0, 6)}.sid`;
}

/** An item's sprites or characters as an image at 1x, `per` a row (all of them at most, one row when there are fewer),
 *  in its colours; `count` draws only the first so many (a thumbnail). A bitmap is its picture, 320 x 200, in the colours
 *  its file has, two frames in turn blended (`mc` multicolour, `per`, `count` and `colors` are not used). A colour table is its colours, a row of
 *  cells each row, and a table its curve, TABLE_PIC wide at most (to be shown at 1x). A charset or sprites that are a
 *  picture are that picture, or what `view` says of it, in its own colours. */
export function itemImage(item: LibraryShown, per: number, mc: boolean, colors: LibraryColors, count?: number, view: PicView = 'all'): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } {
  if (item.pic) return picImage(item.pic, view);
  if (item.conv) {
    const r = readPictureFile(`x.${CONV_FORMATS[item.conv].ext}`, item.data), img = 'problem' in r ? null : convRgba(r.picture);
    return img ? { width: img.width, height: img.height, rgba: new Uint8ClampedArray(img.data) } : { width: 320, height: 200, rgba: new Uint8ClampedArray(320 * 200 * 4) };
  }
  if (item.kind === 'bitmaps') return pictureImage(pictureFromData(item.data, mc));
  if (item.kind === 'colours') return coloursImage(item);
  if (item.kind === 'tables') return tableImage(item);
  if (item.kind === 'snapshots') {
    const p = snapInfo(item)?.picture ?? { width: 8, height: 6, pixels: new Uint8Array(48) };
    const rgba = new Uint8ClampedArray(p.width * p.height * 4), rgb = C64.map(hexRgb);
    for (let i = 0; i < p.pixels.length; i++) { const c = rgb[p.pixels[i] & 15], o = i * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; }
    return { width: p.width, height: p.height, rgba };
  }
  const unit = item.kind === 'sprites' ? 64 : 8;
  const end = count != null ? Math.min(item.data.length, count * unit) : item.data.length;
  return gfxImage(item.kind === 'sprites' ? 'sprites' : 'chars', item.data, 0, Math.max(end, 1), mc, colors, { per });
}

/** A picture's frames as a C64 shows them, 320 × 200 pixels each (one of characters or sprites as large as it is): one, or the two an interlaced picture shows in turn (the
 *  second drawn a pixel to the right). Empty: its file is not read. */
export function pictureFrames(item: LibraryShown): Uint8ClampedArray<ArrayBuffer>[] {
  if (!item.conv) return [itemImage(item, 1, !!item.mc, LIB_COLORS).rgba];
  const r = readPictureFile(`x.${CONV_FORMATS[item.conv].ext}`, item.data);
  if ('problem' in r) return [];
  return convFrames(r.picture).map((f) => {
    const rgba = new Uint8ClampedArray(f.length * 4);
    for (let i = 0; i < f.length; i++) { const c = C64_RGB[f[i]], o = i * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255; }
    return rgba;
  });
}

/** how large a colour table's and a table's picture is at most, in pixels */
export const TABLE_PIC = { width: 192, height: 64 } as const;
/** a colour table drawn: a cell each colour, a row each frame (one row wrapped at 32 colours) */
function coloursImage(item: LibraryShown): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } {
  let rows = libraryColourRows(item);
  if (rows.length === 1 && rows[0].length > 32) rows = Array.from({ length: Math.ceil(rows[0].length / 32) }, (_, i) => rows[0].slice(i * 32, i * 32 + 32));
  const cols = Math.max(1, ...rows.map(r => r.length)), n = Math.max(1, Math.min(rows.length, TABLE_PIC.height));
  // (more colours a row than there are pixels: every so many of them)
  const cw = Math.max(1, Math.min(16, Math.floor(TABLE_PIC.width / cols))), ch = Math.max(1, Math.min(16, Math.floor(TABLE_PIC.height / n)));
  const width = Math.min(TABLE_PIC.width, cols * cw), height = n * ch, rgba = new Uint8ClampedArray(width * height * 4), rgb = C64.map(hexRgb);
  for (let y = 0; y < height; y++) {
    const row = rows[Math.floor(Math.floor(y / ch) * rows.length / n)] ?? [];
    for (let x = 0; x < width; x++) {
      const v = row[cols * cw > width ? Math.floor(x * cols / width) : Math.floor(x / cw)];
      if (v == null) continue;
      const c = rgb[v], o = (y * width + x) * 4;
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
    }
  }
  return { width, height, rgba };
}
/** a table drawn: its values as a curve from left to right, the lowest at the foot (signed when it reads so) */
function tableImage(item: LibraryShown): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } {
  const { width, height } = TABLE_PIC, rgba = new Uint8ClampedArray(width * height * 4), s = tableSeries(item);
  const v = s ? Array.from(s.values) : libraryTableValues(item), n = v.length;
  if (!n) return { width, height, rgba };
  const lo = v.reduce((a, b) => Math.min(a, b)), hi = v.reduce((a, b) => Math.max(a, b));
  const y = (x: number) => Math.round(s ? graphY(s, x, height) : hi === lo ? height / 2 : 3 + ((hi - x) / (hi - lo)) * (height - 6));
  let was: number | null = null;
  for (let x = 0; x < width; x++) {
    // (the values under the pixel: one, or the lowest and the highest of several; joined to the pixel before)
    const a = Math.min(n - 1, Math.floor(x * n / width)), b = Math.max(a + 1, Math.min(n, Math.floor((x + 1) * n / width)));
    let top = Infinity, foot = -Infinity;
    for (let k = a; k < b; k++) { const p = y(v[k]); top = Math.min(top, p); foot = Math.max(foot, p); }
    if (was != null) { top = Math.min(top, was); foot = Math.max(foot, was); }
    was = y(v[b - 1]);
    for (let p = Math.max(0, top - 1); p <= Math.min(height - 1, foot); p++) { const o = (p * width + x) * 4; rgba[o] = 0x8f; rgba[o + 1] = 0xd6; rgba[o + 2] = 0xb4; rgba[o + 3] = 255; }
  }
  return { width, height, rgba };
}
