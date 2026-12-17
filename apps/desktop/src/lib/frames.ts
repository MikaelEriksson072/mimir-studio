/* The frames of a block of graphics, for the Inspector's player in an Assembler project (spec 10.7, Ramarna spelas
 * i inspektorn): the pictures a program shows one after another, from the block's bytes as the check has them. Sprites:
 * a sprite a frame. A charset: a tile of cols × rows chars a frame, its chars row by row (the char animations' frames),
 * each char in its colour from the tile's colours when there are some (a tile for each frame, or one for all).
 * Screens: a screen of 1000 codes a frame, drawn with the character ROM, in the colours of its colour RAM when there is
 * one. A bitmap: one picture, a frame for each step of its colour cycle (the bitmap animations': $d021, the screen's
 * byte, colour RAM's). Each frame is its pixels as C64 colours (0-15), as wide as a hires picture of it (a multicolour
 * pixel two). Pure, so the tests share it. */
import type { BlockGfx } from '@mimir/core';
import type { GfxColors } from './gfxview';

/** a frame: `w` × `h` pixels, each a C64 colour */
export interface Frame { w: number; h: number; px: Uint8Array }

/** how a block's frames are drawn: multicolour or not, the colours of the bit pairs (00 bg, 01 mc1, 10 mc2, 11 and a
 *  hires pixel set fg), a charset's tile, a bitmap's colour cycle (steps of 3 bytes), a screen's colour RAM (or a
 *  charset's: its tile's colours) and the character set it is drawn with (2 KB: 256 chars of 8 bytes), and how many
 *  frames there are when that is known */
export interface FrameLook {
  mc: boolean; colors: GfxColors;
  tile?: { cols: number; rows: number };
  cycle?: ArrayLike<number> | null;
  colorram?: ArrayLike<number> | null;
  font?: Uint8Array | null;
  /** how many frames the block has, as its script says (its count): no more are drawn. A screen's colour RAM is the
   *  frames' one after another when it has 1000 colours for each, else its first 1000 are all the frames'; a charset's
   *  the same with a tile's chars in place of 1000 (multicolour: a colour of 8 or more makes its char multicolour, in
   *  the colour's low three bits, a lower one hires) */
  limit?: number | null;
}

/** the most frames made (a charset of 256 chars a char a frame) */
export const MAX_FRAMES = 256;

/** The frames of a block of graphics of kind `gfx`, from its bytes: none when there is not a whole one. */
export function blockFrames(gfx: BlockGfx, bytes: Uint8Array, look: FrameLook): Frame[] {
  const out: Frame[] = [], most = Math.max(0, Math.min(MAX_FRAMES, look.limit ?? MAX_FRAMES));
  const pair = (c: GfxColors) => [c.bg, c.mc1, c.mc2, c.fg];
  // a picture of `w` × `h` hires pixels whose bit pairs (or bits) `bit(x, y)` gives, in the colours `c`
  const draw = (w: number, h: number, mc: boolean, c: GfxColors, bits: (x: number, y: number) => number): Frame => {
    const px = new Uint8Array(w * h), p = pair(c);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = mc ? p[bits(x >> 1, y)] : bits(x, y) ? c.fg : c.bg;
    return { w, h, px };
  };
  // bit `x` of a row byte (hires), or bit pair `x` (multicolour)
  const of = (b: number, x: number, mc: boolean) => (mc ? (b >> (6 - 2 * x)) & 3 : (b >> (7 - x)) & 1);
  switch (gfx) {
    case 'sprite': {
      // (a sprite's 64th byte is not drawn: the last one may lack it)
      const n = Math.min(most, Math.floor((bytes.length + 1) / 64));
      for (let f = 0; f < n; f++) out.push(draw(24, 21, look.mc, look.colors, (x, y) => of(bytes[f * 64 + y * 3 + (look.mc ? x >> 2 : x >> 3)], look.mc ? x & 3 : x & 7, look.mc)));
      break;
    }
    case 'char': {
      const cols = Math.max(1, look.tile?.cols ?? 1), rows = Math.max(1, look.tile?.rows ?? 1), per = cols * rows;
      const n = Math.min(most, Math.floor(bytes.length / 8 / per)), wide = look.mc ? 4 : 8, ram = look.colorram;
      if (!ram || ram.length < per) {
        for (let f = 0; f < n; f++) out.push(draw(8 * cols, 8 * rows, look.mc, look.colors, (x, y) => of(bytes[(f * per + (y >> 3) * cols + Math.floor(x / wide)) * 8 + (y & 7)], x % wide, look.mc)));
        break;
      }
      // each char in its colour: the frame's tile of colours, or the one for all
      const each = n > 1 && ram.length >= per * n, w = 8 * cols, h = 8 * rows, c = look.colors;
      for (let f = 0; f < n; f++) {
        const px = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const cell = (y >> 3) * cols + (x >> 3), b = bytes[(f * per + cell) * 8 + (y & 7)], col = ram[(each ? f * per : 0) + cell] & 15;
          px[y * w + x] = look.mc && col & 8 ? [c.bg, c.mc1, c.mc2, col & 7][of(b, (x & 7) >> 1, true)] : of(b, x & 7, false) ? (look.mc ? col & 7 : col) : c.bg;
        }
        out.push({ w, h, px });
      }
      break;
    }
    case 'bitmap': {
      if (bytes.length < 8000) break;
      const bits = (x: number, y: number) => of(bytes[(y >> 3) * 320 + (look.mc ? x >> 2 : x >> 3) * 8 + (y & 7)], look.mc ? x & 3 : x & 7, look.mc);
      const c = look.cycle, steps = c ? Math.floor(c.length / 3) : 0;
      // its colour cycle: each step the background ($d021), the screen's byte (01 high, 10 low) and colour RAM's (11);
      // hires: the screen's byte alone (1 high, 0 low)
      const step = (s: number): GfxColors => look.mc ? { bg: c![3 * s] & 15, mc1: c![3 * s + 1] >> 4, mc2: c![3 * s + 1] & 15, fg: c![3 * s + 2] & 15 } : { bg: c![3 * s + 1] & 15, fg: c![3 * s + 1] >> 4, mc1: 0, mc2: 0 };
      if (steps >= 2) for (let s = 0; s < Math.min(most, steps); s++) out.push(draw(320, 200, look.mc, step(s), bits));
      else out.push(draw(320, 200, look.mc, look.colors, bits));
      break;
    }
    case 'screen': {
      const n = Math.min(most, Math.floor(bytes.length / 1000)), font = look.font, ram = look.colorram;
      if (!font) break;
      // (a colour RAM for each frame, or one for all)
      const each = !!ram && n > 1 && ram.length >= 1000 * n;
      for (let f = 0; f < n; f++) {
        const px = new Uint8Array(320 * 200), from = each ? 1000 * f : 0;
        for (let i = 0; i < 1000; i++) {
          const code = bytes[f * 1000 + i], fg = ram && ram.length >= 1000 ? ram[from + i] & 15 : look.colors.fg, cx = (i % 40) * 8, cy = Math.floor(i / 40) * 8;
          for (let y = 0; y < 8; y++) { const row = font[code * 8 + y]; for (let x = 0; x < 8; x++) px[(cy + y) * 320 + cx + x] = (row >> (7 - x)) & 1 ? fg : look.colors.bg; }
        }
        out.push({ w: 320, h: 200, px });
      }
      break;
    }
  }
  return out;
}

/** How many bytes an output of a script block writes from its label's address `at`: those one after another that
 *  lines of the block in `file` write (after its head, `head`, to its last line, `last`). */
export function outputLength(c: { files: readonly string[]; fileOf: ArrayLike<number>; asm: { written: ArrayLike<number | boolean>; lines: ArrayLike<number> } }, file: string, at: number, head: number, last: number, most = 0x10000): number {
  let n = 0;
  for (let a = at; a < 0x10000 && n < most; a++, n++) {
    const f = c.fileOf[a], l = c.asm.lines[a];
    if (!c.asm.written[a] || !f || c.files[f - 1] !== file || l <= head || l > last) break;
  }
  return n;
}

/** a number as an input of a script reads (12, $0c, %1100), else null */
export function inputNumber(s: string | undefined | null): number | null {
  if (s == null) return null;
  const t = s.trim(), v = /^\$[0-9a-f]+$/i.test(t) ? parseInt(t.slice(1), 16) : /^%[01]+$/.test(t) ? parseInt(t.slice(1), 2) : /^-?\d+$/.test(t) ? Number(t) : NaN;
  return Number.isFinite(v) ? v : null;
}

/** how long a frame is shown: a number of the C64's frames (50 a second, PAL) */
export const FRAME_SPEEDS = [1, 2, 3, 4, 6, 8, 12, 16, 25, 50] as const;
