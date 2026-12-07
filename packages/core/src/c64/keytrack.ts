/* A key track a disk image was made without, put back (spec 13.5s).
 *
 * A copy protection of 1987-89 (Thalamus' Hunter's Moon, Domark's Licence to Kill, Tengen's Dragon Spirit) fills the
 * tracks past the directory's reach, 36 to 41, with the bit pattern 10101100 over and over and no SYNC mark. The
 * disk's own drive code steps the head there (Hunter's Moon: track 41), reads with no SYNC and compares what comes
 * with $AC (`bvc * / clv / lda $1c01 / cmp #$ac`): 257 bytes of it in a row give the key ($C2) that the program's next
 * part is XORed with. With no SYNC the drive frames the bytes wherever its shift register happens to be, and the
 * track is not a whole number of bytes long, so each turn of the disk comes a bit or more shifted: one of them reads
 * as $AC.
 *
 * A bit copier of the time that found no SYNC on a track did not keep it: the Preservers' image of Hunter's Moon has
 * tracks 36-40 as all 1 bits and 41-42 as nothing at all, so the check finds no key, the menu is left encrypted and
 * BASIC never gets out of linking its lines ($A533). VICE hangs on the image in the same way. The two other disks'
 * images have the tracks.
 *
 * So when a G64's sectors hold the check's code and a track of 36-41 has no data, that track is filled with the
 * pattern as the image is opened. The file is not changed, and the image says what was done.
 */
import { isG64, parseG64 } from '@mimir/sindri';
import { diskSectors, sectorOffset, sectorOwners, sectorsOnTrack } from './d64';
import { h2 } from '../util/hex';

/** the check's read and compare: `lda $1c01 / cmp #$ac`. The disk keeps its drive code XORed with one byte (the page
 *  the code goes to in the drive, on Hunter's Moon), so it is looked for under each */
const CHECK = [0xad, 0x01, 0x1c, 0xc9, 0xac];
/** the tracks the protection fills on a disk that has them all */
const FIRST = 36, LAST = 41;
/** the bytes of the pattern in a stretch, and the stretches of a track: each a bit later than the one before, so
 *  that whatever the drive's framing is, one stretch reads as $AC all through (780 bytes: the check wants 257). A
 *  track of the slowest speed zone holds about 6250 bytes at 300 turns a minute */
const STRETCH = 780, STRETCHES = 8;

/** Where the check's code is in a disk image's sectors (offsets into the sectors as a D64), and the byte each is
 *  XORed with. None: the image is no disk, or has no such check. */
export function keyTrackChecks(image: Uint8Array): { at: number; xor: number }[] {
  let s: Uint8Array;
  try { s = diskSectors(image); } catch { return []; }
  const out: { at: number; xor: number }[] = [];
  for (let i = 0; i + CHECK.length <= s.length; i++) {
    const k = s[i] ^ CHECK[0];
    let ok = true;
    for (let j = 1; j < CHECK.length && ok; j++) if ((s[i + j] ^ CHECK[j]) !== k) ok = false;
    if (ok) out.push({ at: i, xor: k });
  }
  return out;
}

/** A track of the key's bit pattern with no SYNC: `STRETCHES` stretches of $AC bytes, a 1 bit after each. */
export function keyTrack(): Uint8Array {
  const bits: number[] = [];
  for (let k = 0; k < STRETCHES; k++) { for (let i = 0; i < STRETCH; i++) bits.push(1, 0, 1, 0, 1, 1, 0, 0); bits.push(1); }
  while (bits.length & 7) bits.push(1);
  const t = new Uint8Array(bits.length >> 3);
  for (let i = 0; i < bits.length; i++) if (bits[i]) t[i >> 3] |= 0x80 >> (i & 7);
  return t;
}

/** A copy of the G64 with these whole tracks' bytes (`set`: track → bytes, at speed zone 0), the rest as it was. */
function withTracks(b: Uint8Array, set: ReadonlyMap<number, Uint8Array>): Uint8Array {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), g = parseG64(b);
  const was = b[9], count = Math.max(was, ...[...set.keys()].map(t => t * 2 - 1));
  const size = Math.max(dv.getUint16(10, true), ...[...set.values()].map(t => t.length));
  const tracks: (Uint8Array | null)[] = [], speeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const half = i + 2, mine = half & 1 ? undefined : set.get(half >> 1);
    tracks.push(mine ?? g.halves[half] ?? null);
    speeds.push(mine ? 0 : i < was ? dv.getUint32(12 + was * 4 + i * 4, true) : 0);
  }
  const out = new Uint8Array(12 + count * 8 + tracks.filter(Boolean).length * (2 + size));
  const ov = new DataView(out.buffer);
  out.set(b.subarray(0, 9));
  out[9] = count;
  ov.setUint16(10, size, true);
  let at = 12 + count * 8;
  tracks.forEach((t, i) => {
    ov.setUint32(12 + count * 4 + i * 4, speeds[i], true);
    if (!t) return;
    ov.setUint32(12 + i * 4, at, true);
    ov.setUint16(at, t.length, true);
    out.set(t, at + 2);
    at += 2 + size;
  });
  return out;
}

/**
 * A G64 whose own code looks for the key on a track the image has no data for, with that track filled in: the bit
 * pattern of $AC bytes with no SYNC, on each track of 36-41 that is not there at all or is nothing but zero bytes
 * (a track with anything else on it is left as it is). Null: nothing to repair (no G64, no such check on the disk,
 * the tracks are there, or the image gives a speed for each byte of a track: not seen with this protection).
 * `note`: what was missing and what was done, in a sentence; `tracks`: the tracks filled.
 */
export function repairKeyTrack(image: Uint8Array, name = 'The image'): { bytes: Uint8Array; note: string; tracks: number[] } | null {
  if (!isG64(image)) return null;
  let g: ReturnType<typeof parseG64>;
  try { g = parseG64(image); } catch { return null; }
  const empty = (t: number) => { const h = g.halves[t * 2]; return !h || h.every(v => v === 0); };
  const tracks: number[] = [];
  for (let t = FIRST; t <= LAST; t++) if (empty(t)) tracks.push(t);
  if (!tracks.length) return null;
  const checks = keyTrackChecks(image);
  if (!checks.length) return null;
  const dv = new DataView(image.buffer, image.byteOffset, image.byteLength);
  for (let i = 0; i < image[9]; i++) if (dv.getUint32(12 + image[9] * 4 + i * 4, true) > 3) return null;
  const fill = keyTrack();
  const bytes = withTracks(image, new Map(tracks.map(t => [t, fill])));
  // whose sector the check is in (a file of the directory, most often)
  const { at, xor } = checks[0];
  let where = '';
  const sectors = diskSectors(image), count = sectors.length < 196608 ? 35 : sectors.length < 205312 ? 40 : 42;
  for (let t = 1; t <= count && !where; t++) for (let s = 0; s < sectorsOnTrack(t); s++) {
    const off = sectorOffset(t, s, count);
    if (at < off || at >= off + 256) continue;
    const o = sectorOwners(image).get(t * 256 + s);
    // (a name's padding is shown as dots)
    where = o?.kind === 'file' ? ` in the file ${o.name.replace(/[\s·]+$/, '')}` : ` in track ${t} sector ${s}`;
    break;
  }
  const list = tracks.length === 1 ? `track ${tracks[0]}` : `tracks ${tracks.slice(0, -1).join(', ')} and ${tracks[tracks.length - 1]}`;
  return {
    bytes, tracks,
    note: `${name} has no data on ${list}, where the disk's own drive code looks for its key: bytes of $AC read with no SYNC (lda $1c01 / cmp #$ac${where}${xor ? `, kept XORed with $${h2(xor)}` : ''}). ` +
      `The copy the image was made from did not keep ${tracks.length === 1 ? 'the track' : 'them'}. ${tracks.length === 1 ? 'It is' : 'They are'} filled with that bit pattern as the image is opened, so the program gets its key as from the original disk; the file is not changed`,
  };
}
