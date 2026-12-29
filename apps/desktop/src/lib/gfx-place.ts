/* Where sprites, a charset, a bitmap or a screen are put in the C64's memory (spec 10.7, Flytta grafiken): what a place is
 * worth, in words, and how the VIC, $01 and the sprites' pointers are set there (core asm-gfx-place.ts), for the dialog
 * that moves a block and for Insert block (components/AsmGfxPlace.tsx draws it). */
import { ASM_GFX_RULE, ASM_UNDER_PORT, asmGfxRefusal, h2, h4, type Addr, type AsmGfxKind, type AsmMemoryPart, type AsmUnder, type AsmVicSetup, type AsmVicWith, type SidSpan } from '@mimir/core';
import { partText, spanText } from './music-move';

export const GFX_THE: Record<AsmGfxKind, string> = { sprite: 'the sprites', charset: 'the charset', bitmap: 'the bitmap', screen: 'the screen' };
const ONE: Record<AsmGfxKind, string> = { sprite: 'a sprite', charset: 'a charset', bitmap: 'a bitmap', screen: 'a screen' };
/** what the arrow keys do in the map */
export const GFX_KEYS: Record<AsmGfxKind, string> = {
  sprite: 'The arrow keys move them a sprite (64 bytes), or a row.', charset: 'The arrow keys move it 2 KB, or a row.', bitmap: 'The arrow keys move it 8 KB.', screen: 'The arrow keys move it 1 KB, or a row.',
};

export interface GfxSpot {
  area: SidSpan;
  /** why it cannot be there (null: it can) */
  problem: string | null;
  /** what is to be known about the place, though it can be there */
  notes: string[];
}
const over = (a: SidSpan, s: Addr, e: Addr) => a.start < e && a.end > s;
/** A block of `size` bytes with its first at `to`, among what is in memory. */
export function gfxSpot(kind: AsmGfxKind, size: number, to: Addr, parts: readonly AsmMemoryPart[], vic: number = size): GfxSpot {
  const area = { start: to, end: Math.min(0x10000, to + size) }, notes: string[] = [], { align } = ASM_GFX_RULE[kind], many = kind === 'sprite', no = asmGfxRefusal(kind, size, to, vic);
  let problem: string | null = null;
  if (no?.why === 'align') { const low = Math.floor(to / align) * align; problem = `The VIC reads ${ONE[kind]} from a multiple of $${h4(align)}: $${h4(low)}${low + align + size <= 0x10000 ? ` and $${h4(low + align)} are` : ' is'} the nearest`; }
  else if (no?.why === 'end') problem = `${GFX_THE[kind][0].toUpperCase()}${GFX_THE[kind].slice(1)} would go past $ffff`;
  else if (no?.why === 'low') problem = 'The zero page and the stack are there, which the CPU writes all the time';
  else if (no?.why === 'charrom') problem = `The VIC sees the character ROM at $${h4((to & 0xc000) + 0x1000)}–$${h4((to & 0xc000) + 0x1fff)}, not the memory there`;
  const hit = parts.filter(p => over(area, p.start, p.end)), solid = hit.filter(p => p.kind !== 'used'), used = hit.filter(p => p.kind === 'used');
  if (!problem && solid.length) problem = `${many ? 'They' : 'It'} would lie over ${partText(solid[0])}${solid.length > 1 ? `, and ${solid.length - 1} more` : ''}`;
  if (used.length) notes.push(`The code reads or writes ${spanText(used[0])}${used.length > 1 ? ` and ${used.length - 1} more place${used.length > 2 ? 's' : ''}` : ''} in there as it runs: what it writes there changes ${GFX_THE[kind]}.`);
  if (over(area, 0x0200, 0x0400)) notes.push('The KERNAL\'s workspace is there ($0200–$03ff, its vectors at $0314–$0333): LOAD and RUN write in it before the program starts.');
  if (over(area, 0x0400, 0x0800)) notes.push('The screen the C64 starts with is there: LOAD, RUN and READY. write on it before the program starts, so it does not keep all of the block.');
  if (over(area, 0xd000, 0xe000)) notes.push('LOAD writes a program\'s bytes in the I/O registers there, not in the RAM under them: pack the program (Pack), or copy the bytes there with $01 = $34.');
  else if (area.end > 0xe000 && (parts.some(p => p.kind !== 'used' && p.start < 0xd000))) notes.push('The program\'s file then goes over $d000–$dfff too, and LOAD writes what is between in the VIC, the SID and the CIAs: pack the program (Pack), or load the block as a file of its own.');
  if (area.end > 0xfffa) notes.push('The CPU\'s vectors are at $fffa–$ffff: with the KERNAL switched out, an interrupt goes where the block\'s bytes say.');
  if (!no && (kind === 'bitmap' ? false : (to >> 14) !== ((to + vic - 1) >> 14))) notes.push(`${many ? 'Those' : 'What is'} from $${h4(((area.start >> 14) + 1) * 0x4000)} on ${many ? 'are' : 'is'} in VIC bank ${(area.start >> 14) + 1}: the VIC shows one bank at a time.`);
  return { area, problem, notes };
}
/** the place at an address of the map, kept inside of memory */
export function gfxPlaceAt(kind: AsmGfxKind, size: number, at: Addr): Addr {
  const { align } = ASM_GFX_RULE[kind];
  let to = Math.max(0, Math.floor(at / align) * align);
  while (to > 0 && to + size > 0x10000) to -= align;
  return to;
}
/** and `right` steps and `down` rows from it */
export const gfxStep = (kind: AsmGfxKind, size: number, at: Addr, right: number, down: number): Addr => {
  const { align } = ASM_GFX_RULE[kind], to = Math.floor(at / align) * align + right * align + down * Math.max(0x1000, align);
  return to < 0 || to > 0xffff ? at : gfxPlaceAt(kind, size, to);
};

export const UNDER_SAID: Record<AsmUnder, string> = { ram: '', basic: 'under BASIC', kernal: 'under the KERNAL', io: 'under the I/O' };

/* ---- how it is set there ---- */

/** what the block is shown with, in a few words: "the screen level, $4400" */
export function vicWithText(w: AsmVicWith): string {
  const at = `$${h4(w.at)}`;
  switch (w.kind) {
    case 'rom': return `the ROM's ${w.name}, ${at}`;
    case 'own': return `the C64's own screen, ${at}`;
    case 'free': return `a ${w.as} at ${at} (free)`;
    default: return `the ${w.as}${w.name ? ` ${w.name}` : ''}, ${at}`;
  }
}
/** one register of the C64 and what it has to be */
export interface VicRow { reg: string; value: string; bits: string; said: string }
const bin = (v: number, known = 0xff) => `%${Array.from({ length: 8 }, (_, i) => (known & (0x80 >> i) ? (v & (0x80 >> i) ? '1' : '0') : 'x')).join('')}`;
/** The registers for a block at a place, shown with `w` (null: the program has nothing there to show it with). `shown`:
 *  the banks the program selects now. */
export function vicRows(s: AsmVicSetup, w: AsmVicWith | null, shown: readonly number[]): VicRow[] {
  const rows: VicRow[] = [], port = ASM_UNDER_PORT[s.under];
  rows.push({ reg: '$dd00', value: `bank ${s.bank}`, bits: bin(s.dd00, 3), said: `The VIC sees $${h4(s.base)}–$${h4(s.base + 0x3fff)}${shown.includes(s.bank) ? (shown.length === 1 ? ', as the program has it' : ', one of the banks the program shows') : `. The program shows bank ${shown.join(' and ')} now`}. Bits 2–7 are the serial bus's` });
  if (s.kind === 'sprite') { if (w) rows.push({ reg: '$d018', value: '', bits: bin(w.d018, 0xf0), said: `The screen at $${h4(w.at)}, whose pointers the sprites have` }); }
  else rows.push({ reg: '$d018', value: w ? `$${h2(w.d018)}` : '', bits: w ? bin(w.d018, s.kind === 'bitmap' || w.as === 'bitmap' ? 0xf8 : 0xfe) : bin(s.d018!.bits, s.d018!.mask), said: w ? `${GFX_THE[s.kind][0].toUpperCase()}${GFX_THE[s.kind].slice(1)} at $${h4(s.at)} with ${vicWithText(w)}` : `${GFX_THE[s.kind][0].toUpperCase()}${GFX_THE[s.kind].slice(1)} at $${h4(s.at)}` });
  if (s.pointers) {
    const p = s.pointers;
    rows.push({ reg: w ? `$${h4(w.at + 0x3f8)}–$${h4(w.at + 0x3ff).slice(2)}` : 'pointers', value: `$${h2(p.first)}${p.count > 1 ? `–$${h2(p.last)}` : ''}`, bits: '', said: `The pointers of sprites 0–7: $${h2(p.first)} is ${p.count > 1 ? 'the first one' : 'it'}, at $${h4(s.base)} + $${h2(p.first)} × 64` });
  }
  if (w && s.kind !== 'sprite') rows.push({ reg: '$d011', value: `$${h2(w.d011)}`, bits: bin(w.d011 & 0x60, 0x60), said: w.d011 & 0x20 ? 'Bitmap mode' : 'Text mode' });
  if (s.d016 != null) rows.push({ reg: '$d016', value: `$${h2(s.d016)}`, bits: bin(s.d016 & 0x10, 0x10), said: s.d016 & 0x10 ? 'Multicolour' : 'Hires' });
  rows.push({ reg: '$01', value: `$${h2(port.read)}`, bits: bin(port.read & 7, 7), said: {
    ram: 'As the C64 starts: the CPU reads and writes the bytes. The VIC sees them whatever it is',
    basic: 'For the CPU to read the bytes: BASIC\'s ROM is over them. It writes them, and the VIC sees them, whatever it is',
    kernal: 'For the CPU to read the bytes: the KERNAL\'s ROM is over them (with an interrupt vector of the program\'s own at $fffe). It writes them, and the VIC sees them, whatever it is',
    io: 'For the CPU to read or write the bytes, with the interrupts off (sei): the I/O registers are over them. $35 again after it. The VIC sees them whatever it is',
  }[s.under] });
  return rows;
}
