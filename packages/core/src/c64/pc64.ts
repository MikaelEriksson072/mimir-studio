/* PC64's files (.p00, .s00, .u00, .r00; spec 13.5u): a C64 file on a PC's disk with its own name kept. The emulator
 * PC64 wrote each file of a disk as a file of its own, its PC name made of the C64 name's letters (eight at most) and
 * an extension that says the type (P, S, U or R) with a number for names that came out alike. The file starts with a
 * header of 26 bytes: "C64File" and a zero, the C64 name's 16 bytes padded with zeros and a zero after them, and a REL
 * file's record length; the file's bytes follow (a PRG's with its load address first). */
import { petsciiName } from './d64';

const MAGIC = [0x43, 0x36, 0x34, 0x46, 0x69, 0x6c, 0x65, 0x00];
export const PC64_HEADER = 26;
export type Pc64Type = 'PRG' | 'SEQ' | 'USR' | 'REL';
const BY_LETTER: Record<string, Pc64Type> = { p: 'PRG', s: 'SEQ', u: 'USR', r: 'REL' };

/** the type a PC64 file's name gives (`game.p00`, `text.s03`); null for another name */
export function pc64TypeOf(name: string): Pc64Type | null {
  const m = /\.([psur])\d\d$/i.exec(name);
  return m ? BY_LETTER[m[1].toLowerCase()] : null;
}

/** a PC64 file by its header ("C64File") */
export const isPc64 = (u8: Uint8Array): boolean => u8.length >= PC64_HEADER && MAGIC.every((v, i) => u8[i] === v);

/** A PC64 file's C64 name (its 16 bytes padded with $a0, as a disk has them) and its bytes. */
export function readPc64(u8: Uint8Array): { name: string; raw: Uint8Array; record: number; data: Uint8Array } {
  if (!isPc64(u8)) throw new Error('not a PC64 file: it does not start with "C64File"');
  const raw = new Uint8Array(16).fill(0xa0);
  for (let i = 0; i < 16 && u8[8 + i] !== 0; i++) raw[i] = u8[8 + i];
  return { name: petsciiName(raw), raw, record: u8[25], data: u8.slice(PC64_HEADER) };
}

/** A PC64 file of these bytes: `raw` the C64 name's 16 bytes (padded with $a0 or zeros). */
export function makePc64(raw: Uint8Array, data: Uint8Array, record = 0): Uint8Array {
  const out = new Uint8Array(PC64_HEADER + data.length);
  out.set(MAGIC, 0);
  let end = Math.min(16, raw.length);
  while (end > 0 && (raw[end - 1] === 0xa0 || raw[end - 1] === 0)) end--;
  out.set(raw.subarray(0, end), 8);
  out[25] = record & 0xff;
  out.set(data, PC64_HEADER);
  return out;
}

/** The PC name PC64 gives a file: the C64 name's letters and digits (others left out, eight at most; `file` when
 *  none is left), then `.p00` by its type, the number counted up while `taken` (lower case names) has it. */
export function pc64Name(name: string, type: Pc64Type, taken?: ReadonlySet<string>): string {
  const base = (name.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 8) || 'file').toLowerCase(), letter = type[0].toLowerCase();
  for (let n = 0; n < 100; n++) {
    const full = `${base}.${letter}${String(n).padStart(2, '0')}`;
    if (!taken?.has(full)) return full;
  }
  return `${base}.${letter}99`;
}
