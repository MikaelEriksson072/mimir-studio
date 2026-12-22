/* Directory art (spec 13.5u): a disk's directory as a picture. What LOAD"$",8 and LIST show is the directory's
 * entries in their order, each with its blocks, its name's 16 bytes and its type; so lines are drawn with entries
 * that have no file behind them (a DEL of no blocks, its name made of PETSCII graphics), the real files are put where
 * the picture wants them, and a name's bytes can be any at all. Here: an entry taken apart and put together, a new
 * line, ready-made lines, a typed text as a name's bytes, and the screen a C64 shows of it all (dirlist.ts). */
import { directoryProgramOf, listScreen, type DirScreen } from './dirlist';
import { petsciiToScreen } from './monitor';

/** the types a directory entry can have, by the number in its type byte: 5 is a partition on a 1581 only */
export const DIR_TYPES = ['DEL', 'SEQ', 'PRG', 'USR', 'REL', 'CBM'] as const;

/** a directory entry, taken apart (its 30 bytes: DiskEdit.dirRows) */
export interface DirArtRow {
  /** the name's 16 bytes, padded with $a0 */
  raw: Uint8Array;
  /** 0-7: DEL SEQ PRG USR REL, 5 a 1581's partition, 6 and 7 none the drive knows */
  type: number;
  closed: boolean; locked: boolean;
  /** the blocks the listing shows: the directory's own number, whatever the file takes */
  blocks: number;
  /** where its file starts; track 0: no file behind it */
  track: number; sector: number;
  /** the nine bytes between the name and the blocks: a REL file's side sector and record length, GEOS's */
  rest: Uint8Array;
}

export function dirArtRow(bytes: Uint8Array): DirArtRow {
  return {
    raw: bytes.slice(3, 19), type: bytes[0] & 7, closed: !!(bytes[0] & 0x80), locked: !!(bytes[0] & 0x40),
    blocks: bytes[28] | (bytes[29] << 8), track: bytes[1], sector: bytes[2], rest: bytes.slice(19, 28),
  };
}

export function dirArtBytes(r: DirArtRow): Uint8Array {
  const out = new Uint8Array(30);
  // (a type byte of 0 is an empty entry, so a DEL that is neither closed nor locked cannot be written: it is closed)
  out[0] = (r.type & 7) | (r.closed ? 0x80 : 0) | (r.locked ? 0x40 : 0);
  if (!out[0]) out[0] = 0x80;
  out[1] = r.track; out[2] = r.sector;
  out.set(r.raw.subarray(0, 16), 3);
  out.set(r.rest.subarray(0, 9), 19);
  out[28] = r.blocks & 0xff; out[29] = (r.blocks >> 8) & 0xff;
  return out;
}

/** an entry with no file behind it: a line of the picture */
export const dirArtIsLine = (r: Pick<DirArtRow, 'track'>): boolean => r.track === 0;

/** a new line: a closed DEL of no blocks with these 16 bytes as its name */
export const dirArtLine = (raw: Uint8Array): DirArtRow => {
  const name = new Uint8Array(16).fill(0xa0);
  name.set(raw.subarray(0, 16));
  return { raw: name, type: 0, closed: true, locked: false, blocks: 0, track: 0, sector: 0, rest: new Uint8Array(9) };
};

const fill = (b: number) => new Uint8Array(16).fill(b);
const framed = (left: number, mid: number, right: number) => { const r = fill(mid); r[0] = left; r[15] = right; return r; };

/** ready-made lines, in PETSCII graphics of the upper case character set */
export const DIR_ART_LINES: readonly { id: string; label: string; raw: Uint8Array }[] = [
  { id: 'line', label: 'A line', raw: fill(0xc0) },
  { id: 'double', label: 'Equals signs', raw: fill(0x3d) },
  { id: 'dashes', label: 'Dashes', raw: fill(0x2d) },
  { id: 'stars', label: 'Stars', raw: fill(0x2a) },
  { id: 'low', label: 'A line at the bottom', raw: fill(0xa4) },
  { id: 'high', label: 'A line at the top', raw: fill(0xa3) },
  { id: 'checker', label: 'Chequered', raw: fill(0xa6) },
  { id: 'top', label: 'A box\'s top', raw: framed(0xb0, 0xc0, 0xae) },
  { id: 'sides', label: 'A box\'s sides', raw: framed(0xdd, 0x20, 0xdd) },
  { id: 'bottom', label: 'A box\'s bottom', raw: framed(0xad, 0xc0, 0xbd) },
  { id: 'round-top', label: 'A rounded box\'s top', raw: framed(0xd5, 0xc0, 0xc9) },
  { id: 'round-bottom', label: 'A rounded box\'s bottom', raw: framed(0xca, 0xc0, 0xcb) },
  { id: 'blank', label: 'An empty line', raw: fill(0x20) },
];

/** The PETSCII code of a character typed on a PC, as the C64's keyboard gives it in the upper case character set:
 *  a letter its capital, a letter typed with Shift the graphics character of that key ($c1-$da); null: no key. */
export function dirArtCode(ch: string): number | null {
  if (ch.length !== 1) return ch === '£' ? 0x5c : null;
  const c = ch.charCodeAt(0);
  if (c >= 0x61 && c <= 0x7a) return c - 0x20;
  if (c >= 0x41 && c <= 0x5a) return c + 0x80;
  if (c >= 0x20 && c <= 0x3f) return c;
  return ch === '@' ? 0x40 : ch === '[' ? 0x5b : ch === ']' ? 0x5d : ch === '£' ? 0x5c : ch === '^' || ch === '↑' ? 0x5e : ch === '←' || ch === '_' ? 0x5f
    : ch === '|' ? 0xdd : ch === '~' ? 0xa6 : null;
}

/** A text as a name's 16 bytes, padded with $a0: its letters in upper case (as typed without Shift), what the C64
 *  has no key for as a space. `centre`: put in the middle of the 16, with spaces before it. */
export function dirArtText(text: string, centre = false): Uint8Array {
  const codes = [...text].slice(0, 16).map(ch => { const c = ch.charCodeAt(0); return c >= 0x41 && c <= 0x5a ? c : dirArtCode(ch) ?? 0x20; });
  const out = new Uint8Array(16).fill(0xa0), lead = centre ? Math.floor((16 - codes.length) / 2) : 0;
  out.fill(0x20, 0, lead);
  out.set(codes, lead);
  return out;
}

/* ---- what the drive does to a name in the listing ----
 * The 1541 builds an entry's line from the name's 16 bytes (its ROM at $C783-$C7A8): the first shifted space ($a0)
 * or quote is where the name ends and gets the closing quote, and every byte after it is listed too, but with bit 7
 * cleared (LDA #$7F, AND), since LIST would take such a byte outside the quotes for a BASIC word. So a graphics
 * character from $c0-$df after the name's end lists as a letter ($c2 as B), and the shifted space as a space. The
 * same shapes are at $60-$7f, which have no bit 7 and list as they are. The disk's ID stands outside the quotes
 * altogether, and the drive sends it as it is: there LIST does write a byte with bit 7 as a BASIC word. */

/** where the listing ends an entry's name: its first shifted space or quote; 16 with neither */
export const dirArtEnd = (raw: ArrayLike<number>): number => {
  for (let i = 0; i < raw.length; i++) if (raw[i] === 0xa0 || raw[i] === 0x22) return i;
  return raw.length;
};

/** The places in an entry's name that the listing shows as another character than the one written: after the name's
 *  end, every byte with bit 7 but the shifted space. `id`: the disk's ID, where it is every such byte but π. */
export function dirArtLost(raw: ArrayLike<number>, id = false): number[] {
  const out: number[] = [], end = id ? -1 : dirArtEnd(raw);
  for (let i = end + 1; i < raw.length; i++) if (raw[i] >= 0x80 && raw[i] !== 0xa0 && !(id && raw[i] === 0xff)) out.push(i);
  return out;
}

/** the code with no bit 7 that is drawn as this one: $c0-$df have $60-$7f, π $7e; null: there is none ($a1-$bf) */
export const dirArtTwin = (b: number): number | null => (b < 0x80 ? b : b >= 0xc0 && b <= 0xdf ? b - 0x60 : b === 0xff ? 0x7e : null);

/** The same picture with the name's end where it is: what the listing would change becomes its twin with no bit 7,
 *  where it has one. */
export function dirArtKept(raw: Uint8Array, id = false): Uint8Array {
  const out = raw.slice();
  for (const i of dirArtLost(raw, id)) out[i] = dirArtTwin(raw[i]) ?? raw[i];
  return out;
}

/** The same picture with the name as long as what is written: the shifted spaces before its last character become
 *  spaces, so nothing stands after the name's end (LOAD then wants all of it, or a *). */
export function dirArtSpaced(raw: Uint8Array): Uint8Array {
  const out = raw.slice();
  let last = out.length - 1;
  while (last >= 0 && out[last] === 0xa0) last--;
  for (let i = 0; i < last; i++) if (out[i] === 0xa0) out[i] = 0x20;
  return out;
}

/** An entry's name as a picture's line: the screen codes of its 16 places as the listing shows them, without the quotes
 *  round it. Up to the name's end a control code is the reversed character quote mode shows; after it bit 7 is cleared
 *  and a control code, which prints nothing there, is a space. */
export function dirArtNameCodes(raw: ArrayLike<number>): Uint8Array {
  const end = dirArtEnd(raw), out = new Uint8Array(16).fill(0x20);
  for (let i = 0; i < Math.min(16, raw.length); i++) {
    if (i === end && raw[i] === 0xa0) continue;
    const b = i > end ? raw[i] & 0x7f : raw[i];
    out[i] = petsciiToScreen(b) ?? (i > end ? 0x20 : b < 0x20 ? b | 0x80 : (b - 0x40) | 0x80);
  }
  return out;
}

/** A name with a graphics character in it that is one in both character sets, so the directory has art in it. The
 *  shifted letters alone ($c1-$da) do not count: they are the capitals of a name in upper and lower case. */
export const dirArtDrawn = (raw: ArrayLike<number>): boolean =>
  Array.from(raw).some(b => b === 0x60 || (b >= 0x7b && b < 0x80) || (b > 0xa0 && b <= 0xc0) || b >= 0xdb);

/** a text's lines as lines of the picture (empty ones too), 16 characters of each */
export const dirArtLines = (text: string, centre = false): DirArtRow[] =>
  text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => dirArtLine(l.trim() ? dirArtText(centre ? l.trim() : l, centre) : fill(0x20)));

/** The screen a C64 shows of a directory (LOAD"$",8 and LIST): the disk's name (16 bytes) and its ID with the DOS
 *  type (5), the entries, the blocks free. An entry's part of the screen says which row it is. */
export const dirArtScreen = (o: { name: Uint8Array; id: Uint8Array; rows: readonly DirArtRow[]; free: number }): DirScreen =>
  listScreen(directoryProgramOf({ name: o.name, id: o.id, rows: o.rows.map(dirArtBytes), free: o.free }));
