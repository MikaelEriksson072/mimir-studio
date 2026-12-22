/* The library (spec 10.6) in the app: which blocks can go in it, what a file of it is called and holds, the search, and
 * its pictures. Pure, so the views and the tests share it. */
import { libraryHash, parsePsid, parseVsf, PICTURE_INFO, pictureFormatOf, pictureFromData, readMimirSnapshot, snapshotVicState, vicScreen, type BlockKind, type LibraryColors, type LibraryItem, type LibraryKind, type PsidInfo, type Snapshot, type SnapshotNote } from '@mimir/core';
import { builtinFont, gfxImage, pictureImage } from './gfxview';
import { C64, hexRgb } from './palette';

/** each kind as the library names it: a folder, one of it, and many */
export const LIB_KIND: Record<LibraryKind, { folder: string; one: string; many: string; icon: 'music' | 'sprite' | 'grid' | 'image' | 'flag' }> = {
  sid: { folder: 'SIDs', one: 'SID tune', many: 'SID tunes', icon: 'music' },
  sprites: { folder: 'Sprites', one: 'sprite set', many: 'sprite sets', icon: 'sprite' },
  chars: { folder: 'Chars', one: 'charset', many: 'charsets', icon: 'grid' },
  bitmaps: { folder: 'Bitmaps', one: 'bitmap', many: 'bitmaps', icon: 'image' },
  snapshots: { folder: 'Snapshots', one: 'snapshot', many: 'snapshots', icon: 'flag' },
};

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
export const libraryKindOf = (type: BlockKind): LibraryKind | null => (type === 'music' ? 'sid' : type === 'sprite' ? 'sprites' : type === 'charset' ? 'chars' : type === 'bitmap' ? 'bitmaps' : null);

/** what is drawn of an item: its kind and bytes, and (a picture) whether it is multicolour and its file (the format) */
export type LibraryShown = Pick<LibraryItem, 'kind' | 'data'> & { mc?: boolean; file?: string };

/** the colours the library draws in when an item has none of its own: those of the Graphics tab */
export const LIB_COLORS: LibraryColors = { bg: 0, fg: 1, mc1: 15, mc2: 12 };

/** a .sid's header, when it is one */
export function sidInfo(item: Pick<LibraryItem, 'kind' | 'data'>): PsidInfo | null {
  if (item.kind !== 'sid') return null;
  try { return parsePsid(item.data); } catch { return null; }
}

/** how many sprites or characters an item has (a SID, a bitmap, a snapshot: 1) */
export const itemCount = (item: Pick<LibraryItem, 'kind' | 'data'>): number => (item.kind === 'chars' ? Math.ceil(item.data.length / 8) : item.kind === 'sprites' ? Math.ceil(item.data.length / 64) : 1);

/** the paint program a picture's file is from: "Koala Painter" (null: not a picture, or no file yet) */
export const itemFormat = (item: { kind: LibraryKind; file?: string }): string | null => { const f = item.kind === 'bitmaps' && item.file ? pictureFormatOf(item.file) : null; return f ? PICTURE_INFO[f].label : null; };

/** what an item is, in a few words: "SID tune, 3 songs", "16 sprites", "256 characters", "multicolour, Koala Painter" */
export function itemWhat(item: LibraryShown): string {
  const n = itemCount(item);
  if (item.kind === 'sid') { const s = sidInfo(item); return s ? `${s.rsid ? 'RSID' : 'PSID'}${s.songs > 1 ? `, ${s.songs} songs` : ''}` : 'SID'; }
  if (item.kind === 'bitmaps') { const f = itemFormat(item); return `${item.mc ? 'multicolour' : 'hires'} bitmap${f ? `, ${f}` : ''}`; }
  if (item.kind === 'snapshots') {
    const s = snapInfo(item);
    if (!s) return 'snapshot';
    const at = s.pc != null ? `PC $${s.pc.toString(16).padStart(4, '0')}` : '';
    const time = s.note.seconds != null ? `${s.note.seconds.toFixed(2)} s` : '';
    return [s.mimir ? 'snapshot' : `VICE${s.vice ? ` ${s.vice}` : ''} snapshot`, at, time].filter(Boolean).join(', ');
  }
  return item.kind === 'sprites' ? `${n} sprite${n === 1 ? '' : 's'}` : `${n} character${n === 1 ? '' : 's'}`;
}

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
  const s = sidInfo(item);
  const all = [item.name, item.file, item.from?.text, item.from?.project, item.from?.file, item.from?.disk, s?.author, s?.released, LIB_KIND[item.kind].folder, snapInfo(item)?.note.where, snapMediaText(item.media)].filter(Boolean).join(' ').toLowerCase();
  return words.every(w => all.includes(w));
}

/** the library's items in the order it lists them: the newest first */
export const libraryOrder = (items: readonly LibraryItem[]): LibraryItem[] => [...items].sort((a, b) => b.added - a.added || a.file.localeCompare(b.file));

/** the item of the library with these bytes (sprites and a charset without a load address, a .sid without its texts,
 *  which the dialog writes), when there is one */
export function sameInLibrary(items: readonly LibraryItem[], kind: LibraryKind, data: Uint8Array): LibraryItem | null {
  const hash = libraryHash(kind === 'sid' ? sidBody(data) : data);
  return items.find(i => i.kind === kind && (kind === 'sid' ? libraryHash(sidBody(i.data)) : i.hash) === hash) ?? null;
}
/** a .sid without its three texts (the name, author and released the user may change) */
const sidBody = (sid: Uint8Array) => { const b = sid.slice(); b.fill(0, 0x16, 0x76); return b; };

/** the name DeepSID gets a .sid under (letters, digits, _ . - only), with its hash to keep it apart from other tunes */
export function deepSidName(name: string, sid: Uint8Array): string {
  const stem = name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'tune';
  return `${stem}-${libraryHash(sid).slice(0, 6)}.sid`;
}

/** An item's sprites or characters as an image at 1x, `per` a row (all of them at most, one row when there are fewer),
 *  in its colours; `count` draws only the first so many (a thumbnail). A bitmap is its picture, 320 x 200, in the colours
 *  its file has (`mc` multicolour, `per`, `count` and `colors` are not used). */
export function itemImage(item: Pick<LibraryItem, 'kind' | 'data'>, per: number, mc: boolean, colors: LibraryColors, count?: number): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } {
  if (item.kind === 'bitmaps') return pictureImage(pictureFromData(item.data, mc));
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
