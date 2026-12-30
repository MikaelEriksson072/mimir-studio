/* The lines of a directory from a file, as spin reads them (make_dirart of util.c, Spindle 3.1 by lft, MIT licence: see
 * tables.ts): another disk's directory, a screen saved from $0400, or a text (Charcoal's files are screens too). */
import { DISK_KINDS } from '../c64/diskedit';
import { SPINDLE_DIR_LINES, spindleText } from './disk';

const at18 = (s: number): number => (17 * 21 + s) * 256;

function fromScreen(c: number): number {
  const s = c & 0x7f, k = s & 0xe0;
  return k === 0 ? 0x40 | (s & 0x1f) : k === 0x20 ? s : k === 0x40 ? 0xc0 | (s & 0x1f) : 0xa0 | (s & 0x1f);
}

export function spindleArt(b: Uint8Array): { lines: Uint8Array[] } | { problem: string } {
  const lines: Uint8Array[] = [];
  if (b.length >= DISK_KINDS.d64.size && b[at18(0)] === 18) {
    // the names of the disk's files
    let s = b[at18(0) + 1], t = 18;
    for (let n = 0; t === 18 && n < 19 && s < 19 && lines.length < SPINDLE_DIR_LINES; n++) {
      const o = at18(s);
      for (let i = 0; i < 8 && lines.length < SPINDLE_DIR_LINES; i++) if (b[o + i * 32 + 2]) lines.push(b.slice(o + i * 32 + 5, o + i * 32 + 21));
      t = b[o]; s = b[o + 1];
    }
  } else if (b[0] === 0) {
    if (b.length < 1002) return { problem: 'it is no text, no disk image and no saved screen (1000 bytes after its load address)' };
    for (let n = 0; n < 25; n++) {
      const row = b.subarray(2 + n * 40, 2 + n * 40 + 16);
      lines.push(row.every(c => c === 0x20) ? new Uint8Array(16).fill(0xa0) : Uint8Array.from(row, fromScreen));
    }
  } else {
    const text = String.fromCharCode(...b.subarray(0, 20000)).split(/\r\n|\r|\n/);
    if (text[text.length - 1] === '') text.pop();
    if (text.length > SPINDLE_DIR_LINES) return { problem: `it has ${text.length} lines, and a directory has room for ${SPINDLE_DIR_LINES}` };
    for (const l of text) lines.push(spindleText(l));
  }
  while (lines.length > 1 && lines[lines.length - 1].every(c => c === 0xa0)) lines.pop();
  return { lines };
}
