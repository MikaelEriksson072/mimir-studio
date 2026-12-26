/* The .sid file (PSID and RSID, versions 1 to 4), read and written. A header of $76 bytes (version 1) or $7c (from 2
 * on), its numbers with the high byte first, then the tune's bytes, with their load address in front when the header has 0
 * there. What the header says beside where init and play are:
 *  - the speed bits, one a song: 0, play is called once a frame; 1, by CIA 1's timer A, which init may set (as it is
 *    left by the KERNAL else: 60 a second). An RSID sets up its own interrupts and has none of them
 *  - from version 2 on: the flags (the clock and the SID model the tune was made for), and the pages of memory it
 *    leaves free for a player's driver
 *  - version 3: a second SID and its address, version 4: a third
 * Its three texts are 32 bytes each in Windows-1252, with a 0 after them only when they are shorter. */
import type { Addr } from '../types';
import { h4 } from '../util/hex';

export type PsidClock = 'unknown' | 'pal' | 'ntsc' | 'both';
export type PsidModel = 'unknown' | 6581 | 8580 | 'both';
/** a SID of a tune: where it is, and the model it was made for (of the second and third 'unknown': as the first) */
export interface PsidChip { address: Addr; model: PsidModel }

/** where the first SID is */
export const SID_ADDRESS = 0xd400;
/** the header's length from version 2 on, and version 1's */
const HEADER = 0x7c, HEADER_1 = 0x76;
const CLOCKS: readonly PsidClock[] = ['unknown', 'pal', 'ntsc', 'both'], MODELS: readonly PsidModel[] = ['unknown', 6581, 8580, 'both'];

/** PSID v2 file: 0x7C byte header + load address + data. `rsid`: an RSID file instead (a real C64's environment: init
 *  starts the interrupts that play, play is 0), as a sample player needs. */
/** `song`: the song init gets first in A (0: the first); the file has that many songs and one more, or `count` when
 *  there are more. (Its flags are the same for every tune, PAL and 6581; psidFile says what the tune was made for.) */
export function makePsid(data: Uint8Array, load: Addr, init: Addr, play: Addr, name?: string, rsid = false, song = 0, count = 0): Uint8Array {
  const out = new Uint8Array(0x7c + 2 + data.length);
  const be16 = (o: number, v: number) => { out[o] = (v >> 8) & 0xff; out[o + 1] = v & 0xff; };
  out.set(rsid ? [0x52, 0x53, 0x49, 0x44] : [0x50, 0x53, 0x49, 0x44], 0);
  be16(4, 2); be16(6, 0x7c); be16(8, 0); be16(0x0a, init); be16(0x0c, play); be16(0x0e, Math.min(256, Math.max(count, (song & 0xff) + 1))); be16(0x10, (song & 0xff) + 1);
  const str = (o: number, s: string) => { for (let i = 0; i < 31 && i < s.length; i++) out[o + i] = s.charCodeAt(i) & 0x7f; };
  str(0x16, name || 'Ripped music'); str(0x36, '<?>'); str(0x56, 'Ripped with Mimir Studio');
  be16(0x76, 0x14);
  out[0x7c] = load & 0xff; out[0x7d] = load >> 8;
  out.set(data, 0x7e);
  return out;
}

// ---- the texts ------------------------------------------------------------------------------------------------------
/** Windows-1252's $80-$9f (the rest is Latin-1); the five it has nothing at stay as they are */
const CP1252 = '\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178';
/** a text as the header has it: 32 bytes at most; a letter it does not have without its accent, else ? */
export function psidText(s: string): Uint8Array {
  const one = (c: string): number => { const k = c.codePointAt(0)!, i = CP1252.indexOf(c); return i >= 0 ? 0x80 + i : k >= 0x20 && k < 0x7f || k >= 0xa0 && k <= 0xff ? k : -1; };
  return Uint8Array.from([...s.normalize('NFC')].map(c => { const v = one(c); return v >= 0 ? v : Math.max(0x3f, one(c.normalize('NFD')[0])); }).slice(0, 32));
}
export function psidTextOf(b: Uint8Array): string {
  let s = '';
  for (const v of b) { if (!v) break; s += v >= 0x80 && v < 0xa0 ? CP1252[v - 0x80] : String.fromCharCode(v); }
  return s;
}

// ---- a second and a third SID -----------------------------------------------------------------------------------------
/** whether a second or third SID can be at an address: $d420-$d7e0 and $de00-$dfe0, each $20 */
export const isPsidAddress = (a: number): boolean => (a & 0x1f) === 0 && ((a >= 0xd420 && a <= 0xd7e0) || (a >= 0xde00 && a <= 0xdfe0));

/** the SIDs besides the first that a file's header says its tune is for; none when it is no .sid */
export function moreSidsOf(file: Uint8Array): Addr[] {
  if (file.length < HEADER_1 || !(file[0] === 0x50 || file[0] === 0x52) || file[1] !== 0x53 || file[2] !== 0x49 || file[3] !== 0x44) return [];
  try { return parsePsid(file).sids.slice(1).map(s => s.address); } catch { return []; }
}

export interface PsidFile {
  /** the tune's bytes and where they go */
  data: Uint8Array; load: Addr;
  /** init 0: where it loads. play 0: init starts what plays (always so in an RSID) */
  init: Addr; play: Addr;
  title: string; author: string; released: string;
  /** a real C64's environment: init starts the interrupts that play */
  rsid?: boolean;
  /** how many songs (1), and the one it starts with (1: the first) */
  songs?: number; startSong?: number;
  /** a bit a song (bit 0 the first, bit 31 that and all after it): play is called by CIA 1's timer, not each frame */
  speed?: number;
  clock?: PsidClock;
  /** the SIDs it plays on, the first at $d400 (not given: that one, its model unknown); one to three */
  sids?: { address: Addr; model?: PsidModel }[];
  /** the free pages a player may put its driver in: the first (0: all the tune does not load over, $ff: none) and
   *  how many */
  startPage?: number; pageLength?: number;
}

/** A .sid file of a tune, with all its header says: version 2, 3 with a second SID and 4 with a third. Throws with what
 *  is wrong when a player could not read it back as it was meant. */
export function psidFile(o: PsidFile): Uint8Array {
  const rsid = o.rsid === true, songs = o.songs ?? 1, start = o.startSong ?? 1, sids = o.sids?.length ? o.sids : [{ address: SID_ADDRESS }];
  const end = o.load + o.data.length;
  if (!o.data.length) throw new Error('a .sid needs the tune\'s bytes: there are none');
  if (!Number.isInteger(o.load) || o.load < 0 || end > 0x10000) throw new Error('the tune\'s bytes run past $ffff');
  for (const [what, a] of [['init', o.init], ['play', o.play]] as const) if (!Number.isInteger(a) || a < 0 || a > 0xffff) throw new Error(`${what} is no address ($0000-$ffff)`);
  if (rsid && o.play) throw new Error('an RSID has no play: its init starts the interrupts that play');
  if (rsid && o.load < 0x07e8) throw new Error(`an RSID loads from $07e8 on, not at $${h4(o.load)}`);
  // (init is called with the ROMs in; players refuse an RSID whose init is under them, or not in its bytes)
  const init = o.init || o.load;
  if (rsid && (init < o.load || init >= end || (init >= 0xa000 && init < 0xc000) || init >= 0xd000)) throw new Error(`an RSID's init is in its bytes, out of $a000-$bfff and $d000-$ffff, not at $${h4(init)}`);
  if (!Number.isInteger(songs) || songs < 1 || songs > 256) throw new Error('a .sid has 1 to 256 songs');
  if (!Number.isInteger(start) || start < 1 || start > songs) throw new Error(`the song it starts with is one of its ${songs}`);
  if (sids.length > 3) throw new Error('a .sid has three SIDs at most');
  if (sids[0].address !== SID_ADDRESS) throw new Error('the first SID is at $d400');
  sids.slice(1).forEach((s, i) => {
    if (!isPsidAddress(s.address)) throw new Error(`SID ${i + 2} cannot be at $${h4(s.address)}: $d420-$d7e0 or $de00-$dfe0, each $20`);
    if (sids.findIndex(t => t.address === s.address) !== i + 1) throw new Error(`two SIDs are at $${h4(s.address)}`);
  });
  const out = new Uint8Array(HEADER + 2 + o.data.length);
  const be16 = (at: number, v: number) => { out[at] = (v >> 8) & 0xff; out[at + 1] = v & 0xff; };
  out.set([rsid ? 0x52 : 0x50, 0x53, 0x49, 0x44], 0);
  be16(4, 1 + sids.length); be16(6, HEADER); be16(0x0a, o.init); be16(0x0c, o.play); be16(0x0e, songs); be16(0x10, start);
  const speed = rsid ? 0 : (o.speed ?? 0) >>> 0;
  be16(0x12, speed >>> 16); be16(0x14, speed & 0xffff);
  out.set(psidText(o.title), 0x16); out.set(psidText(o.author), 0x36); out.set(psidText(o.released), 0x56);
  const model = (i: number) => Math.max(0, MODELS.indexOf(sids[i]?.model ?? 'unknown'));
  be16(0x76, (Math.max(0, CLOCKS.indexOf(o.clock ?? 'unknown')) << 2) | (model(0) << 4) | (model(1) << 6) | (model(2) << 8));
  const page = (o.startPage ?? 0) & 0xff;
  out[0x78] = page; out[0x79] = page === 0 || page === 0xff ? 0 : (o.pageLength ?? 0) & 0xff;
  out[0x7a] = sids[1] ? (sids[1].address >> 4) & 0xff : 0;
  out[0x7b] = sids[2] ? (sids[2].address >> 4) & 0xff : 0;
  out[HEADER] = o.load & 0xff; out[HEADER + 1] = o.load >> 8;
  out.set(o.data, HEADER + 2);
  return out;
}

export interface PsidInfo {
  location: Addr;
  init: Addr;
  play: Addr;
  size: number;
  songs: number;
  startSong: number;
  name: string;
  author: string;
  /** the third text: the year and the group or publisher, as the HVSC writes it */
  released: string;
  /** an RSID: a real C64's environment, init starts the interrupts that play */
  rsid: boolean;
  data: Uint8Array;
  /** the header's version, 1-4 */
  version: number;
  /** the speed bits as the header has them (cia reads them) */
  speed: number;
  /** whether play of a song (0: the first) is called by CIA 1's timer, not each frame; the songs after the 32nd as
   *  that one. (Not one of the object's own keys: a copy of it, and what is sent to a worker, has the numbers alone.) */
  readonly cia: (song: number) => boolean;
  /** the flags as the header has them (0 in version 1, which has none) */
  flags: number;
  /** the data is a Compute!'s Sidplayer song (.mus): its player is not in the file */
  mus: boolean;
  /** an RSID whose tune is a BASIC program: RUN starts it, not init */
  basic: boolean;
  /** what it was made for */
  clock: PsidClock;
  /** the SIDs it plays on: the first at $d400, a second and a third when the header has a valid address of them */
  sids: PsidChip[];
  /** the free pages for a player's driver: the first (0: all it does not load over, $ff: none) and how many */
  startPage: number; pageLength: number;
}

/** What a .sid file's header says, and the tune's bytes. Throws when it is no such file, or cut short before them. */
export function parsePsid(u8: Uint8Array): PsidInfo {
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (u8.length < HEADER_1 || (magic !== 'PSID' && magic !== 'RSID')) throw new Error('not a PSID/RSID file');
  const be = (o: number) => (u8[o] << 8) | u8[o + 1];
  const rsid = magic === 'RSID', version = be(4), off = be(6);
  if (off < HEADER_1) throw new Error(`a damaged PSID/RSID file: its data would start in its header (at $${h4(off)})`);
  let load = be(8), data = u8.subarray(off);
  if (load === 0) { load = data[0] | (data[1] << 8); data = data.subarray(2); }
  if (!data.length) throw new Error('a PSID/RSID file cut short: it ends before the tune\'s bytes');
  const str = (o: number) => psidTextOf(u8.subarray(o, o + 32));
  // (what version 1 does not have, and what a header shorter than it says cannot have)
  const full = version >= 2 && off >= HEADER && u8.length >= HEADER, flags = full ? be(0x76) : 0;
  const speed = ((be(0x12) << 16) | be(0x14)) >>> 0, model = (shift: number) => MODELS[(flags >> shift) & 3];
  const sids: PsidChip[] = [{ address: SID_ADDRESS, model: model(4) }];
  for (const [least, at, shift] of [[3, 0x7a, 6], [4, 0x7b, 8]]) {
    const address = 0xd000 | (u8[at] << 4);
    if (full && version >= least && isPsidAddress(address) && !sids.some(s => s.address === address)) sids.push({ address, model: model(shift) });
  }
  const info = {
    location: load, init: be(0x0a) || load, play: be(0x0c), size: data.length, songs: be(0x0e), startSong: be(0x10), name: str(0x16), author: str(0x36), released: str(0x56), rsid, data,
    version, speed, flags, mus: (flags & 1) !== 0, basic: rsid && (flags & 2) !== 0, clock: CLOCKS[(flags >> 2) & 3], sids,
    startPage: full ? u8[0x78] : 0, pageLength: full ? u8[0x79] : 0,
  };
  const cia = (song: number): boolean => !rsid && ((speed >>> Math.max(0, Math.min(31, song))) & 1) !== 0;
  return Object.defineProperty(info, 'cia', { value: cia }) as typeof info & { cia: typeof cia };
}
