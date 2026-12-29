/* =====================================================================
 * A picture made of characters, or of sprites, as one file with all of it and its colours (spec 10.6, Mimirs bildfiler): what
 * Convert picture makes (c64/picture-chars.ts, c64/picture-sprites.ts) and the library keeps. A charset alone (.64c) has no
 * place for the screen's codes, colour RAM and the VIC's colours, and sprites alone (.spr) none for how they lie and
 * what $d025 and $d026 are; two or three files side by side come apart. The ordinary files are made from it (Export).
 *
 *   .mchr   a picture of characters        .mspr   a picture of sprites, all its layers
 *
 * The file, its numbers with the low byte first:
 *
 *   0   8   "MIMIRPIC"
 *   8   1   the version of the format: 1
 *   9   1   what it is: "C" characters, "S" sprites
 *   10      its parts, one after the other: 4 letters that name it, 4 bytes its length, its bytes. One with a name
 *           that is not known is passed over, so that more can be added.
 *
 * Characters:  SIZE  cells across, cells down, the mode (0 hires, 1 multicolour, 2 extended colour)
 *              BACK  $d021, $d022, $d023, $d024
 *              CHAR  the charset, 8 bytes a character
 *              SCRN  the screen's codes, a byte a cell, row by row
 *              COLR  colour RAM, a byte a cell
 * Sprites:     SIZE  columns, rows, hires layers, multicolour layers, how (bit 0 X-expanded, bit 1 Y-expanded, bit 2 over
 *                    the whole screen and its borders)
 *              BACK  the colour behind them ($d021)
 *              SHAR  $d025 and $d026 of each row
 *              SPRT  the sprites, 64 bytes each: layer after layer from the front (the hires ones first), row by row; the
 *                    64th byte has the sprite's own colour, and bit 7 set in a multicolour one
 * Pure.
 * ===================================================================== */
import { CHAR_COLS, CHAR_MODE_LIST, CHAR_MODES, CHAR_ROWS, type CharPicture } from './c64/picture-chars';
import { matOwn, matShape, type MatShape, type SpriteMat } from './c64/picture-sprites';
import type { LibraryColors } from './library';

export type GfxPic = { kind: 'chars'; pic: CharPicture } | { kind: 'sprites'; mat: SpriteMat };
/** the extension each is written with */
export const GFX_PIC_EXT = { chars: 'mchr', sprites: 'mspr' } as const;

const MAGIC = [...'MIMIRPIC'].map(c => c.charCodeAt(0)), VERSION = 1, HEAD = MAGIC.length + 2;
const LETTER = { chars: 0x43, sprites: 0x53 } as const, WORD = { chars: 'characters', sprites: 'sprites' } as const;

/** whether the bytes are such a file (of either kind, whatever it is called) */
export const isGfxPic = (b: Uint8Array): boolean => b.length >= HEAD && MAGIC.every((v, i) => b[i] === v);
/** which of the two the bytes say they are; null: neither, or a kind of a later version */
export const gfxPicKind = (b: Uint8Array): GfxPic['kind'] | null => (!isGfxPic(b) ? null : b[9] === LETTER.chars ? 'chars' : b[9] === LETTER.sprites ? 'sprites' : null);

/** The file: the same picture makes the same bytes. */
export function writeGfxPic(p: GfxPic): Uint8Array {
  const parts: [string, ArrayLike<number>][] = p.kind === 'chars' ? [
    ['SIZE', [p.pic.cols, p.pic.rows, CHAR_MODE_LIST.indexOf(p.pic.mode)]],
    ['BACK', [0, 1, 2, 3].map(k => (p.pic.bgs[k] ?? 0) & 15)],
    ['CHAR', p.pic.chars], ['SCRN', p.pic.screen], ['COLR', p.pic.color.map(v => v & 15)],
  ] : [
    ['SIZE', [p.mat.cols, p.mat.rows, p.mat.hires, p.mat.multi, (p.mat.wide ? 1 : 0) | (p.mat.tall ? 2 : 0) | (p.mat.whole ? 4 : 0)]],
    ['BACK', [p.mat.bg & 15]], ['SHAR', p.mat.mc.map(v => v & 15)], ['SPRT', p.mat.sprites],
  ];
  const out = new Uint8Array(HEAD + parts.reduce((n, [, b]) => n + 8 + b.length, 0));
  out.set(MAGIC); out[8] = VERSION; out[9] = LETTER[p.kind];
  let at = HEAD;
  for (const [id, b] of parts) {
    for (let i = 0; i < 4; i++) { out[at + i] = id.charCodeAt(i); out[at + 4 + i] = (b.length >>> (8 * i)) & 0xff; }
    out.set(b, at + 8);
    at += 8 + b.length;
  }
  return out;
}

/** The picture a file has, or why it is none. */
export function readGfxPic(b: Uint8Array): GfxPic | { problem: string } {
  if (!isGfxPic(b)) return { problem: 'not a picture of characters or sprites as Mimir writes it' };
  const kind = gfxPicKind(b);
  if (b[8] !== VERSION || !kind) return { problem: `written by a later version of Mimir (${b[8] !== VERSION ? `format ${b[8]}` : 'another kind of picture'})` };
  const parts = new Map<string, Uint8Array>();
  for (let at = HEAD; at < b.length;) {
    if (at + 8 > b.length) return { problem: 'cut short' };
    const id = String.fromCharCode(...b.subarray(at, at + 4)), n = b[at + 4] + b[at + 5] * 0x100 + b[at + 6] * 0x10000 + b[at + 7] * 0x1000000;
    if (at + 8 + n > b.length) return { problem: 'cut short' };
    if (!parts.has(id)) parts.set(id, b.slice(at + 8, at + 8 + n));
    at += 8 + n;
  }
  const size = parts.get('SIZE') ?? new Uint8Array(0), back = parts.get('BACK') ?? new Uint8Array(0);
  const nibbles = (a: Uint8Array) => a.every(v => v < 16);
  if (kind === 'chars') {
    const [cols, rows, m] = size, mode = CHAR_MODE_LIST[m], chars = parts.get('CHAR'), screen = parts.get('SCRN'), color = parts.get('COLR');
    if (size.length < 3 || !mode || cols < 1 || cols > CHAR_COLS || rows < 1 || rows > CHAR_ROWS) return { problem: 'its size is not one a screen has' };
    if (back.length !== 4 || !nibbles(back) || !color || color.length !== cols * rows || !nibbles(color)) return { problem: 'its colours are not whole' };
    if (!chars?.length || chars.length % 8 || chars.length > CHAR_MODES[mode].max * 8) return { problem: 'its charset is not whole' };
    if (!screen || screen.length !== cols * rows) return { problem: 'its screen is not whole' };
    if (screen.some(c => (mode === 'ecm' ? c & 63 : c) * 8 >= chars.length)) return { problem: 'its screen has characters the charset has not' };
    return { kind, pic: { mode, cols, rows, chars, screen, color, bgs: back } };
  }
  const [cols, rows, hires, multi, how] = size, mc = parts.get('SHAR'), sprites = parts.get('SPRT');
  if (size.length < 5) return { problem: 'its size is not one sprites have' };
  const s: MatShape = { cols, rows, hires, multi, wide: (how & 1) !== 0, tall: (how & 2) !== 0, ...(how & 4 ? { whole: true } : {}) }, can = matShape(s);
  if (!cols || !rows || (['cols', 'rows', 'hires', 'multi', 'wide', 'tall'] as const).some(k => can[k] !== s[k])) return { problem: 'its size is not one sprites have' };
  if (back.length !== 1 || !nibbles(back) || !mc || mc.length !== rows * 2 || !nibbles(mc)) return { problem: 'its colours are not whole' };
  if (!sprites || sprites.length !== cols * rows * (hires + multi) * 64) return { problem: 'its sprites are not whole' };
  return { kind, mat: { ...s, sprites, mc, bg: back[0] } };
}

/** its bytes as the C64 reads them, without its colours and its places: the charset, or all the sprites */
export const gfxPicData = (p: GfxPic): Uint8Array => (p.kind === 'chars' ? p.pic.chars : p.mat.sprites);
/** whether all of it is multicolour */
export const gfxPicMc = (p: GfxPic): boolean => (p.kind === 'chars' ? p.pic.mode === 'multi' : !p.mat.hires);

/** the colour most of them have (`none`: there are none) */
const mostOf = (list: readonly number[], none: number): number => { const n = new Array<number>(16).fill(0); for (const c of list) n[c & 15]++; const most = Math.max(...n); return most ? n.indexOf(most) : none; };
/** the numbers of a mat's sprites that draw something (`layer`: of that one alone) */
const drawing = (m: SpriteMat, layer: number | null): number[] => {
  const each = m.cols * m.rows, from = layer == null ? 0 : layer * each, to = layer == null ? m.sprites.length / 64 : from + each;
  return Array.from({ length: to - from }, (_, i) => from + i).filter(n => m.sprites.subarray(n * 64, n * 64 + 63).some(v => v));
};
/** One set of colours for what is drawn without the picture's own, a character or a sprite alone: the shared ones as they
 *  are (of sprites the first row's), and the own colour most of them have. */
export function gfxPicColors(p: GfxPic): LibraryColors {
  if (p.kind === 'sprites') { const m = p.mat; return { bg: m.bg, fg: mostOf(drawing(m, null).map(n => matOwn(m, n)), 1), mc1: m.mc[0], mc2: m.mc[1] }; }
  const c = p.pic, mc = c.mode === 'multi';
  // (a multicolour cell's own colour is the low three bits; one with bit 3 clear is hires)
  return { bg: c.bgs[0], fg: mostOf([...c.color].filter(v => !mc || v & 8).map(v => (mc ? v & 7 : v)), 1), mc1: c.bgs[1], mc2: c.bgs[2] };
}

/* ---- in a source (Insert block) ---- */

/** What goes in a source of such a picture: all of it, or (`alone`) the charset without the screen's codes and the colours,
 *  the sprites without their colours; of sprites those of one layer (from 0, the front one) or of all. */
export interface GfxPicParts { layer?: number | null; alone?: boolean }
/** The sprites a source gets: those of a kind together, hires before multicolour, `first` the number of the first. */
export function gfxPicRuns(m: SpriteMat, layer: number | null): { mc: boolean; first: number; count: number }[] {
  const each = m.cols * m.rows;
  if (layer != null) return [{ mc: layer >= m.hires, first: layer * each, count: each }];
  return [{ mc: false, first: 0, count: m.hires * each }, { mc: true, first: m.hires * each, count: m.multi * each }].filter(r => r.count);
}
/** each sprite's own colour, a byte each, in their order */
export const gfxPicOwn = (m: SpriteMat, layer: number | null): Uint8Array => { const n = m.cols * m.rows, from = (layer ?? 0) * n; return Uint8Array.from({ length: layer == null ? m.sprites.length / 64 : n }, (_, i) => matOwn(m, from + i)); };
/** whether $d025 and $d026 are others in some row than in the first */
export const gfxPicByRow = (m: SpriteMat): boolean => m.multi > 0 && m.mc.some((v, i) => v !== m.mc[i & 1]);
/** The names its parts get in a source, that of the picture first (asm-blocks.ts writes them) */
export function gfxPicNames(p: GfxPic, parts: GfxPicParts, name: string): string[] {
  if (p.kind === 'chars') {
    const { mode, cols, rows } = p.pic;
    return [name, ...(parts.alone ? [] : ['screen', 'screen_colors', 'screen_background', ...(mode === 'hires' ? [] : mode === 'multi' ? ['screen_bg1', 'screen_bg2'] : ['screen_bg1', 'screen_bg2', 'screen_bg3']), ...(cols === CHAR_COLS && rows === CHAR_ROWS ? [] : ['cols', 'rows'])]).map(s => `${name}_${s}`)];
  }
  const runs = gfxPicRuns(p.mat, parts.layer ?? null), multi = runs.some(r => r.mc);
  return [name, ...[...(runs.length > 1 ? ['multi'] : []), 'cols', 'rows', ...(parts.alone ? [] : ['colors', 'bg', ...(!multi ? [] : gfxPicByRow(p.mat) ? ['shared'] : ['mc1', 'mc2'])])].map(s => `${name}_${s}`)];
}
/** The bytes that go in the source, one after the other: the charset, the screen, colour RAM; or the sprites, their own
 *  colours, and $d025 and $d026 of each row where they change. */
export function gfxPicBytes(p: GfxPic, parts: GfxPicParts): Uint8Array {
  const list: Uint8Array[] = [];
  if (p.kind === 'chars') list.push(p.pic.chars, ...(parts.alone ? [] : [p.pic.screen, p.pic.color]));
  else {
    const m = p.mat, layer = parts.layer ?? null, runs = gfxPicRuns(m, layer);
    list.push(...runs.map(r => m.sprites.subarray(r.first * 64, (r.first + r.count) * 64)));
    if (!parts.alone) list.push(gfxPicOwn(m, layer), ...(gfxPicByRow(m) && runs.some(r => r.mc) ? [m.mc] : []));
  }
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of list) { out.set(b, at); at += b.length; }
  return out;
}
