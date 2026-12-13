/* Lynx archives (.lnx, spec 13.5u): Will Corley's Lynx kept a disk's files in one file, for sending over a modem, and
 * its archives are still around. An archive is a PRG: a one line BASIC program at $0801 that says "USE LYNX TO
 * DISSOLVE THIS FILE", and after its end the directory as text, each field ended with a RETURN ($0d):
 *
 *   ` 1  *LYNX XV  BY WILL CORLEY`   how many blocks (of 254 bytes) the BASIC line and the directory take, and the
 *                                    signature (other versions and Lynx-alikes write other words around "LYNX")
 *   ` 4 `                            how many files
 *   and for each file: its name (16 bytes, padded with $a0), ` 73 ` its blocks, `P` its type (P, S, U, R; D for a
 *   deleted one), for an R (REL) file its record length, and ` 148 ` how many bytes its last block uses, plus one
 *   (the byte a disk's last sector has at 1).
 *
 * The files' bytes follow from the next multiple of 254 bytes, each file padded to whole blocks of 254 (the last one
 * may end where its bytes do). A REL file's blocks are its side sectors first and are listed, not read. */
import { petsciiName } from './d64';

export type LnxType = 'PRG' | 'SEQ' | 'USR' | 'REL' | 'DEL';
export interface LnxFile {
  name: string; raw: Uint8Array; type: LnxType; blocks: number;
  /** where its bytes are in the archive, and how many they are */
  offset: number; size: number;
  /** what is wrong with it: its bytes are not all there */
  note?: string;
}
export interface LnxArchive { signature: string; files: LnxFile[] }

const LETTER: Record<string, LnxType> = { P: 'PRG', S: 'SEQ', U: 'USR', R: 'REL', D: 'DEL' };

/** the BASIC line of an archive Lynx XV writes: 10 POKE53280,0:POKE53281,0:POKE646,PEEK(162):PRINT"…":PRINT"     USE
 *  LYNX TO DISSOLVE THIS FILE":GOTO10, with its load address ($0801) first */
const STUB = Uint8Array.from([
  0x01, 0x08, 0x5b, 0x08, 0x0a, 0x00, 0x97, 0x35, 0x33, 0x32, 0x38, 0x30, 0x2c, 0x30, 0x3a, 0x97,
  0x35, 0x33, 0x32, 0x38, 0x31, 0x2c, 0x30, 0x3a, 0x97, 0x36, 0x34, 0x36, 0x2c, 0xc2, 0x28, 0x31,
  0x36, 0x32, 0x29, 0x3a, 0x99, 0x22, 0x93, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x22,
  0x3a, 0x99, 0x22, 0x20, 0x20, 0x20, 0x20, 0x20, 0x55, 0x53, 0x45, 0x20, 0x4c, 0x59, 0x4e, 0x58,
  0x20, 0x54, 0x4f, 0x20, 0x44, 0x49, 0x53, 0x53, 0x4f, 0x4c, 0x56, 0x45, 0x20, 0x54, 0x48, 0x49,
  0x53, 0x20, 0x46, 0x49, 0x4c, 0x45, 0x22, 0x3a, 0x89, 0x31, 0x30, 0x00, 0x00, 0x00,
]);

/** where the directory's text starts: after the BASIC program's end (its last line's zero and the two of the end),
 *  where "LYNX" is in the line that follows; -1: no Lynx archive */
function directoryAt(u8: Uint8Array): number {
  const top = Math.min(u8.length - 4, 600);
  for (let i = 2; i < top; i++) {
    if (u8[i] !== 0 || u8[i + 1] !== 0 || u8[i + 2] !== 0 || u8[i + 3] !== 0x0d) continue;
    let end = i + 4;
    while (end < u8.length && end < i + 84 && u8[end] !== 0x0d) end++;
    const line = String.fromCharCode(...u8.subarray(i + 4, end)).toUpperCase();
    if (line.includes('LYNX')) return i + 3;
  }
  return -1;
}

/** a Lynx archive, known by its directory: the BASIC line's end, then a line with "LYNX" in it */
export const isLnx = (u8: Uint8Array): boolean => u8.length > 96 && directoryAt(u8) >= 0;

/** Read a Lynx archive's directory. Throws in words when it is none, or its directory breaks off. */
export function readLnx(u8: Uint8Array): LnxArchive {
  let p = directoryAt(u8);
  if (p < 0) throw new Error('not a Lynx archive: no directory with "LYNX" in its first line follows a BASIC line');
  /** the next field: the bytes up to a RETURN */
  const field = (what: string): Uint8Array => {
    if (u8[p] === 0x0d) p++;
    const from = p;
    while (p < u8.length && u8[p] !== 0x0d) p++;
    if (p >= u8.length) throw new Error(`the Lynx archive's directory breaks off (in ${what})`);
    return u8.subarray(from, p);
  };
  const text = (b: Uint8Array) => String.fromCharCode(...b).trim();
  const number = (what: string): number => {
    const t = text(field(what)), n = Number.parseInt(t, 10);
    if (!Number.isFinite(n) || n < 0) throw new Error(`the Lynx archive's directory has "${t}" where ${what} is a number`);
    return n;
  };
  const first = text(field('its first line'));
  const m = /^(\d+)\s*(.*)$/.exec(first);
  if (!m) throw new Error(`the Lynx archive's directory does not start with how many blocks it takes ("${first}")`);
  const dirBlocks = Number.parseInt(m[1], 10), count = number('the number of files');
  if (count > 1000) throw new Error(`the Lynx archive says it has ${count} files`);
  const files: LnxFile[] = [];
  let offset = dirBlocks * 254;
  for (let i = 0; i < count; i++) {
    if (u8[p] === 0x0d) p++;
    // (a name is 16 bytes whatever they are: a RETURN can be one of them)
    if (p + 16 > u8.length) throw new Error(`the Lynx archive's directory breaks off (in the name of file ${i + 1})`);
    const raw = u8.slice(p, p + 16);
    p += 16;
    const blocks = number(`the blocks of file ${i + 1}`);
    const letter = text(field(`the type of file ${i + 1}`)).toUpperCase().slice(0, 1), type = LETTER[letter];
    if (!type) throw new Error(`the Lynx archive's file ${i + 1} has the type "${letter}" (P, S, U and R are known)`);
    if (type === 'REL') number(`the record length of file ${i + 1}`);
    // (some Lynx-alikes leave the last block's count out for the last file: then it is whole)
    let last = 255;
    try { last = number(`the last block's length of file ${i + 1}`); } catch (e) { if (i + 1 < count) throw e; }
    const size = blocks === 0 ? 0 : (blocks - 1) * 254 + Math.max(0, Math.min(255, last) - 1);
    const have = Math.max(0, Math.min(size, u8.length - offset));
    files.push({ name: petsciiName(raw), raw, type, blocks, offset, size: have, ...(have < size ? { note: `the archive ends ${size - have} byte${size - have === 1 ? '' : 's'} before this file does` } : {}) });
    offset += blocks * 254;
  }
  return { signature: m[2].trim(), files };
}

/** a file's bytes (a PRG's with its load address first) */
export const lnxFileBytes = (u8: Uint8Array, f: Pick<LnxFile, 'offset' | 'size'>): Uint8Array => u8.slice(f.offset, f.offset + f.size);

/** Write a Lynx archive (as Lynx XV does) with these files in this order: `raw` a name's 16 bytes padded with $a0. */
export function makeLnx(files: readonly { raw: Uint8Array; type: Exclude<LnxType, 'REL' | 'DEL'>; data: Uint8Array }[]): Uint8Array {
  const dir: number[] = [];
  const line = (s: string) => { for (const c of s) dir.push(c.charCodeAt(0)); dir.push(0x0d); };
  const entries: number[] = [];
  for (const f of files) {
    if (f.raw.length !== 16) throw new RangeError('a name in a Lynx archive is 16 bytes, padded with $a0');
    const blocks = Math.max(1, Math.ceil(f.data.length / 254)), last = f.data.length - (blocks - 1) * 254 + 1;
    entries.push(...f.raw, 0x0d);
    for (const s of [` ${blocks} `, f.type[0], ` ${last} `]) { for (const c of s) entries.push(c.charCodeAt(0)); entries.push(0x0d); }
  }
  // the directory's own blocks are in its first line: worked out with the line as long as it gets
  let dirBlocks = 1;
  for (;;) {
    dir.length = 0;
    dir.push(0x0d);
    line(` ${dirBlocks}  *LYNX XV  BY WILL CORLEY`);
    line(` ${files.length} `);
    if (STUB.length + dir.length + entries.length <= dirBlocks * 254) break;
    dirBlocks++;
  }
  const blocksOf = (n: number) => Math.max(1, Math.ceil(n / 254));
  const total = dirBlocks * 254 + files.reduce((a, f, i) => a + (i + 1 < files.length ? blocksOf(f.data.length) * 254 : f.data.length), 0);
  const out = new Uint8Array(total);
  out.set(STUB, 0); out.set(dir, STUB.length); out.set(entries, STUB.length + dir.length);
  let p = dirBlocks * 254;
  for (const f of files) { out.set(f.data, p); p += blocksOf(f.data.length) * 254; }
  return out;
}
