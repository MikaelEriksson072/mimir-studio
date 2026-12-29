/* =====================================================================
 * Where in the C64's memory sprites, a charset, a bitmap or a screen can be (spec 10.7, Flytta grafiken), and how the
 * VIC and the CPU are set for it there. The VIC sees 16 KB at a time, the bank $dd00 selects, and reads each kind of
 * graphics from a multiple of its own size in it; in banks 0 and 2 it sees the character ROM at $1000-$1fff of the bank
 * and not the RAM there. It never sees the BASIC and KERNAL ROMs or the I/O registers: it reads the RAM under them,
 * whatever $01 says. $01 is only about what the CPU reads and writes there.
 * ===================================================================== */
import type { Addr, BlockKind, ScriptLang } from './types';
import type { AsmMemoryPart } from './asm-music-move';
import type { SidSpan } from './c64/sid-relocate';
import { langIs } from './code-lang';
import { h2, h4 } from './util/hex';

/** the kinds of block the VIC shows */
export type AsmGfxKind = 'sprite' | 'charset' | 'bitmap' | 'screen';
export const isAsmGfxKind = (k: BlockKind | string | null | undefined): k is AsmGfxKind => k === 'sprite' || k === 'charset' || k === 'bitmap' || k === 'screen';
/** what each begins at a multiple of, and the bytes of one that the VIC reads */
export const ASM_GFX_RULE: Record<AsmGfxKind, { align: number; one: number }> = {
  sprite: { align: 0x40, one: 64 }, charset: { align: 0x800, one: 0x800 }, bitmap: { align: 0x2000, one: 8000 }, screen: { align: 0x400, one: 1000 },
};
const VIC_BANK = 0x4000;
/** where the VIC sees the character ROM and not the RAM */
export const VIC_CHAR_ROM: readonly SidSpan[] = [{ start: 0x1000, end: 0x2000 }, { start: 0x9000, end: 0xa000 }];

const over = (s: Addr, e: Addr, from: Addr, to: Addr) => s < to && e > from;
/** the bytes of a block the VIC reads (a bitmap's 8000: a picture's colours after them are the program's) */
const seen = (kind: AsmGfxKind, size: number) => (kind === 'bitmap' ? Math.min(size, 8000) : size);

/** Why the VIC cannot show a block of `size` bytes at `at`, whatever the program has there (null: it can). `vic`: how many
 *  of them it reads (after a picture's charset or sprites come its screen and its colours, which are the program's), here
 *  and in what follows */
export type AsmGfxRefusal = { why: 'align' | 'end' | 'low' | 'charrom' };
export function asmGfxRefusal(kind: AsmGfxKind, size: number, at: Addr, vic: number = size): AsmGfxRefusal | null {
  if (at + size > 0x10000) return { why: 'end' };
  if (at < 0x0200) return { why: 'low' };
  if (at % ASM_GFX_RULE[kind].align) return { why: 'align' };
  const n = seen(kind, vic);
  // (more than a bank of them cannot keep clear of it in one bank)
  if (n <= VIC_BANK && VIC_CHAR_ROM.some(r => over(at, at + n, r.start, r.end))) return { why: 'charrom' };
  return null;
}

/** what the CPU has over the RAM of a place with $01 as the C64 starts ($37): the strictest of it */
export type AsmUnder = 'ram' | 'basic' | 'kernal' | 'io';
export function asmUnder(start: Addr, end: Addr): AsmUnder {
  return over(start, end, 0xd000, 0xe000) ? 'io' : over(start, end, 0xe000, 0x10000) ? 'kernal' : over(start, end, 0xa000, 0xc000) ? 'basic' : 'ram';
}
/** What $01 has to be for the CPU to read the RAM of a place, and to write it (null: any, a write goes to the RAM) */
export const ASM_UNDER_PORT: Record<AsmUnder, { read: number; write: number | null }> = {
  ram: { read: 0x37, write: null }, basic: { read: 0x36, write: null }, kernal: { read: 0x35, write: null }, io: { read: 0x34, write: 0x34 },
};

/** A free stretch of memory the block can be in: `start`-`end` is what it can take there, `to` where it begins first */
export interface AsmGfxRoom extends SidSpan { to: Addr; bank: number; under: AsmUnder }
/** The places the VIC can show a block of `size` bytes from with nothing of `parts` in them, from $0800 up: each address
 *  it can begin at is in one of them. A stretch is in one bank, and all of it is alike to the CPU; bitmaps are one
 *  each. */
export function asmGfxRooms(kind: AsmGfxKind, size: number, parts: readonly SidSpan[], vic: number = size): AsmGfxRoom[] {
  const { align } = ASM_GFX_RULE[kind], n = seen(kind, vic), out: AsmGfxRoom[] = [];
  if (size <= 0) return out;
  // (how many bytes from each address on are free)
  const free = new Uint32Array(0x10001), taken = new Uint8Array(0x10000);
  taken.fill(1, 0, 0x0800);
  // (the CPU's vectors: with the KERNAL switched out they are a program's)
  taken.fill(1, 0xfffa);
  for (const p of parts) taken.fill(1, p.start, p.end);
  for (let a = 0xffff; a >= 0; a--) free[a] = taken[a] ? 0 : free[a + 1] + 1;
  let last: AsmGfxRoom | null = null;
  for (let a = Math.ceil(0x0800 / align) * align; a + size <= 0x10000; a += align) {
    const bank = a >> 14;
    if (free[a] < size || asmGfxRefusal(kind, size, a, vic) || (n <= VIC_BANK && (a + n - 1) >> 14 !== bank)) { last = null; continue; }
    // (by its first byte: where one goes over from RAM to what is under a ROM is said of the place itself)
    const under = asmUnder(a, align < 0x2000 ? a + 1 : a + size);
    if (last && align < 0x2000 && last.bank === bank && last.under === under) { last.end = a + size; continue; }
    if (last) last.end = Math.min(last.end, a);
    out.push(last = { start: a, end: a + size, to: a, bank, under });
  }
  return out;
}

/* ---- how the VIC is set for it ---- */

/** What the VIC shows a block with, or could: the screen a charset is drawn by, the charset a screen's codes are of */
export interface AsmVicWith {
  /** `rom`: the character ROM's (at the address the VIC has it at); `own`: the C64's own screen; `free`: nothing is there
   *  yet, but it has room there */
  kind: 'screen' | 'charset' | 'bitmap' | 'rom' | 'own' | 'free';
  /** what it is as graphics */
  as: 'screen' | 'charset' | 'bitmap';
  at: Addr; name: string;
  /** $d018 for the two (with sprites: only the screen's bits, 4-7), $d011 with the bitmap mode off or on */
  d018: number; d011: number;
}
export interface AsmVicSetup {
  kind: AsmGfxKind; at: Addr;
  bank: number; base: Addr;
  /** bits 0-1 of $dd00 */
  dd00: number;
  /** the bits of $d018 the block's place decides, and what they are (null: sprites have none) */
  d018: { mask: number; bits: number } | null;
  /** sprites: the pointers of the first and the last one */
  pointers: { first: number; last: number; count: number } | null;
  /** $d016 (null: the block does not say if it is multicolour) */
  d016: number | null;
  under: AsmUnder;
  /** what it can be shown with, in the bank */
  with: AsmVicWith[];
}

const offOf = (a: Addr) => a & 0x3fff;
/** a screen's bits of $d018, a charset's, a bitmap's */
const SCREEN_BITS = (a: Addr) => (offOf(a) >> 10) << 4, CHAR_BITS = (a: Addr) => (offOf(a) >> 11) << 1, BITMAP_BITS = (a: Addr) => (offOf(a) >> 13) << 3;
const bitsOf = { screen: SCREEN_BITS, charset: CHAR_BITS, bitmap: BITMAP_BITS };
export const ASM_D018_MASK = { screen: 0xf0, charset: 0x0e, bitmap: 0x08 } as const;

/**
 * How the VIC is set to show a block at `at`: its bank, $d018 with each screen (or charset, or bitmap) the program has in
 * that bank, the sprites' pointers, the mode. With none there it says the first place one has room in. `mc`: the block is
 * multicolour (null: it is not said).
 */
export function asmVicSetup(kind: AsmGfxKind, size: number, at: Addr, parts: readonly AsmMemoryPart[], mc: boolean | null = null, vic: number = size): AsmVicSetup {
  const bank = at >> 14, base = bank * VIC_BANK, end = Math.min(0x10000, at + size), own = { start: at, end };
  const visible = (k: 'screen' | 'charset' | 'bitmap', a: Addr) => a >> 14 === bank && !asmGfxRefusal(k, k === 'charset' ? 8 : ASM_GFX_RULE[k].one, a);
  const list: AsmVicWith[] = [], want: ('screen' | 'charset' | 'bitmap')[] = kind === 'screen' ? ['charset', 'bitmap'] : ['screen'];
  const add = (how: AsmVicWith['kind'], as: AsmVicWith['as'], a: Addr, name: string) => {
    if (list.some(x => x.at === a && x.as === as)) return;
    const bits = bitsOf[as](a) | (kind === 'sprite' ? 0 : bitsOf[kind](at));
    list.push({ kind: how, as, at: a, name, d018: bits, d011: kind === 'bitmap' || as === 'bitmap' ? 0x3b : 0x1b });
  };
  for (const p of parts) for (const k of want) if (p.kind === k && visible(k, p.start) && !over(p.start, p.end, at, end)) add(k, k, p.start, p.name);
  const bank0 = bank === 0 && !over(0x0400, 0x07e8, at, end);
  if (kind === 'screen') { if (bank === 0 || bank === 2) { add('rom', 'charset', base + 0x1000, 'capitals and graphics'); add('rom', 'charset', base + 0x1800, 'lower and upper case'); } }
  else if (!list.length && bank0) add('own', 'screen', 0x0400, '');
  if (!list.length) {
    const k = want[0], rooms = asmGfxRooms(k, k === 'screen' ? 0x400 : 0x800, [...parts, own]).filter(r => r.bank === bank).sort((x, y) => Number(x.under === 'io') - Number(y.under === 'io'));
    if (rooms.length) add('free', k, rooms[0].to, '');
  }
  const count = Math.ceil(vic / 64), first = offOf(at) >> 6;
  return {
    kind, at, bank, base, dd00: 3 - bank,
    d018: kind === 'sprite' ? null : { mask: ASM_D018_MASK[kind], bits: bitsOf[kind](at) },
    pointers: kind === 'sprite' ? { first, last: (first + count - 1) & 0xff, count } : null,
    d016: mc == null || kind === 'sprite' ? null : mc ? 0xd8 : 0xc8,
    under: asmUnder(at, end), with: list,
  };
}

/** The lines that set the VIC so (`with`: what the block is shown with; null: it is not said), for the assembler `lang`.
 *  `name`: the block's label, for the sprites' pointer (null: its number). */
export function asmVicCode(s: AsmVicSetup, w: AsmVicWith | null, lang: ScriptLang): string {
  const cm = langIs(lang) === '64tass' ? ';' : '//', out: string[] = [];
  const L = (code: string, note = '') => out.push(`        ${note ? `${code.padEnd(20)}${cm} ${note}` : code}`);
  L('lda $dd00', `VIC bank ${s.bank}: $${h4(s.base)}-$${h4(s.base + VIC_BANK - 1)}`);
  L('and #%11111100');
  if (s.dd00) L(`ora #%${s.dd00.toString(2).padStart(8, '0')}`);
  L('sta $dd00');
  if (w && s.kind !== 'sprite') {
    const mine = `${s.kind} $${h4(s.at)}`, other = `${w.as} $${h4(w.at)}`;
    L(`lda #$${h2(w.d018)}`, s.kind === 'screen' ? `${mine}, ${other}` : `${other}, ${mine}`); L('sta $d018');
    L(`lda #$${h2(w.d011)}`, w.d011 & 0x20 ? 'bitmap mode' : 'text mode'); L('sta $d011');
  }
  if (s.d016 != null) { L(`lda #$${h2(s.d016)}`, s.d016 & 0x10 ? 'multicolour' : 'hires'); L('sta $d016'); }
  if (s.pointers && w) { L(`lda #$${h2(s.pointers.first)}`, `sprite 0 shows $${h4(s.at)}`); L(`sta $${h4(w.at + 0x3f8)}`); }
  return `${out.join('\n')}\n`;
}
