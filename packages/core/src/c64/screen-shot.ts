/* A picture taken of the C64 screen (spec 10.3, "Ta en bild av skärmen"): what the screen shows, a C64 colour a pixel,
 * made a bitmap picture as a paint program keeps it, so that it is saved in the formats the Graphics tab saves a bitmap
 * in (Koala Painter, Art Studio, the bitmap's bytes, Kick Assembler source). The bitmap is the 320 × 200 pixels of the
 * 40 × 25 characters (the border is left out), each 8 × 8 cell given the colours a bitmap cell can have:
 *
 * - hires: two, the set bits' in the high nibble of its screen code and the clear bits' in the low one;
 * - multicolour: pixels twice as wide, the background ($d021, the same in every cell) and three of the cell's own (%01 the
 *   screen code's high nibble, %10 its low one, %11 colour RAM).
 *
 * A screen whose cells have no more colours than that (a hires or multicolour bitmap, a text screen in hires) is the same
 * picture pixel for pixel; where a cell has more (sprites over it, a raster split in it) the colours nearest to those
 * left out are taken, and the pixels that then differ are counted. */
import { BITMAP_SIZE, gfxSource, SCREEN_SIZE } from './gfxfiles';
import { picture, type C64Picture } from './pictures';
import { pngIndexed } from './png';
import { C64_RGB } from './rgb-picture';
import { h2 } from '../util/hex';

/** what the screen shows: a C64 colour (0-15) a pixel, row by row; `x`, `y` the first pixel of the 40 × 25 characters */
export interface ScreenShot {
  width: number;
  height: number;
  pixels: Uint8Array;
  x: number;
  y: number;
}

/** a picture made of a screen shot, and how many of its 64 000 pixels are not the screen's colour */
export interface ShotPicture {
  pic: C64Picture;
  off: number;
}

/** how far colour a is from colour b (the colours as the app draws them, VICE's; red, green and blue weighed as the
 *  eye sees them); 0 only for the same colour */
const D: readonly (readonly number[])[] = C64_RGB.map(([r, g, b]) => C64_RGB.map(([R, G, B]) => 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2));
/** which of the colours `p` is nearest to colour c (the first of those as near) */
const near = (c: number, p: readonly number[]): number => { let best = 0, bd = Infinity; for (let i = 0; i < p.length; i++) { const d = D[c][p[i]]; if (d < bd) { bd = d; best = i; } } return best; };

const W = 320, H = 200, COLS = 40, ROWS = 25;

/** the shot's pixel at x, y of the 320 × 200 (0 past its edge) */
const pixelOf = (s: ScreenShot) => (x: number, y: number): number => {
  const sx = s.x + x, sy = s.y + y;
  return sx >= 0 && sy >= 0 && sx < s.width && sy < s.height ? s.pixels[sy * s.width + sx] & 15 : 0;
};

/** the border's colour: the one most of the pixels round the 320 × 200 have (the first pixel's with none) */
export function shotBorder(s: ScreenShot): number {
  const n = new Array<number>(16).fill(0);
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    if (x >= s.x && x < s.x + W && y >= s.y && y < s.y + H) continue;
    n[s.pixels[y * s.width + x] & 15]++;
  }
  const most = n.indexOf(Math.max(...n));
  return n[most] ? most : (s.pixels[0] ?? 0) & 15;
}

/** the colours of a set (`n` the count of each), the most common first */
const byCount = (n: readonly number[]): number[] => n.map((c, i) => [c, i]).filter(([c]) => c > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i);

/**
 * The screen as a hires bitmap: each cell's two colours those of its pixels that leave the fewest of them far from
 * their own (the more common one the clear bits'), the border Art Studio's border.
 */
export function shotHires(s: ScreenShot): ShotPicture {
  const at = pixelOf(s);
  const bitmap = new Uint8Array(BITMAP_SIZE), screen = new Uint8Array(SCREEN_SIZE);
  let off = 0;
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    const n = new Array<number>(16).fill(0);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) n[at(cx * 8 + x, cy * 8 + y)]++;
    const has = byCount(n);
    // the pair that leaves the least far from the screen's colours (the two most common first, so a tie keeps them)
    let bg = has[0], fg = has[1] ?? has[0], best = Infinity;
    for (let i = 0; i < has.length && best > 0; i++) for (let j = i + 1; j < Math.max(has.length, i + 2) && best > 0; j++) {
      const a = has[i], b = has[j] ?? a;
      let e = 0;
      for (const c of has) e += n[c] * Math.min(D[c][a], D[c][b]);
      if (e < best) { best = e; bg = a; fg = b; }
    }
    screen[cy * COLS + cx] = (fg << 4) | bg;
    for (let y = 0; y < 8; y++) {
      let bits = 0;
      for (let x = 0; x < 8; x++) {
        const c = at(cx * 8 + x, cy * 8 + y), set = fg !== bg && near(c, [bg, fg]) === 1;
        if (set) bits |= 0x80 >> x;
        if ((set ? fg : bg) !== c) off++;
      }
      bitmap[cy * 320 + cx * 8 + y] = bits;
    }
  }
  return { pic: picture({ mc: false, bitmap, screen, bg: shotBorder(s) }), off };
}

/** a multicolour cell's 32 double-wide pixels: the two colours of each, and how many of each pair there are */
interface McCell { pairs: Map<number, number>; n: number[] }

/** what a cell's double-wide pixels cost with the colours `p`: each the one of them nearest to both of its pixels */
const pairCost = (cell: McCell, p: readonly number[]): number => {
  let e = 0;
  for (const [k, m] of cell.pairs) { const l = k >> 4, r = k & 15; let b = Infinity; for (const c of p) b = Math.min(b, D[l][c] + D[r][c]); e += m * b; }
  return e;
};

/** the three colours (or fewer, when the cell has fewer) the cell's own besides the background `bg`, and what is left far */
const cellColours = (cell: McCell, bg: number): { own: number[]; cost: number } => {
  // (the six most common are tried: a cell with more is not shown right whatever is picked)
  const has = byCount(cell.n).filter(c => c !== bg).slice(0, 6);
  if (has.length <= 3) return { own: has, cost: pairCost(cell, [bg, ...has]) };
  let own = has.slice(0, 3), cost = Infinity;
  for (let i = 0; i < has.length; i++) for (let j = i + 1; j < has.length; j++) for (let k = j + 1; k < has.length; k++) {
    const p = [has[i], has[j], has[k]], e = pairCost(cell, [bg, ...p]);
    if (e < cost) { cost = e; own = p; }
  }
  return { own, cost };
};

/**
 * The screen as a multicolour bitmap: the background the colour that leaves the fewest pixels far from their own with
 * the three best colours of each cell beside it (a tie: the most common), each double-wide pixel the colour of its cell
 * nearest to both of the screen's pixels it covers.
 */
export function shotMulticolor(s: ScreenShot): ShotPicture {
  const at = pixelOf(s);
  const cells: McCell[] = [], all = new Array<number>(16).fill(0);
  for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
    const pairs = new Map<number, number>(), n = new Array<number>(16).fill(0);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) {
      const l = at(cx * 8 + x, cy * 8 + y), r = at(cx * 8 + x + 1, cy * 8 + y), k = (l << 4) | r;
      pairs.set(k, (pairs.get(k) ?? 0) + 1); n[l]++; n[r]++; all[l]++; all[r]++;
    }
    cells.push({ pairs, n });
  }
  // the background: tried in order of how common it is, so that a tie keeps the most common
  let bg = 0, best = Infinity;
  for (const g of [...byCount(all), ...Array.from({ length: 16 }, (_, i) => i).filter(i => !all[i])]) {
    let e = 0;
    for (const cell of cells) { e += cellColours(cell, g).cost; if (e >= best) break; }
    if (e < best) { best = e; bg = g; }
    if (best === 0) break;
  }
  const bitmap = new Uint8Array(BITMAP_SIZE), screen = new Uint8Array(SCREEN_SIZE), color = new Uint8Array(SCREEN_SIZE);
  let off = 0;
  cells.forEach((cell, i) => {
    const { own } = cellColours(cell, bg);
    // (a cell with fewer colours: the ones left are its last, so nothing is drawn in a colour it does not have)
    const c1 = own[0] ?? bg, c2 = own[1] ?? c1, c3 = own[2] ?? c2, p = [bg, c1, c2, c3];
    screen[i] = (c1 << 4) | c2; color[i] = c3;
    const cx = i % COLS, cy = (i / COLS) | 0;
    for (let y = 0; y < 8; y++) {
      let bits = 0;
      for (let x = 0; x < 8; x += 2) {
        const l = at(cx * 8 + x, cy * 8 + y), r = at(cx * 8 + x + 1, cy * 8 + y);
        let q = 0, qd = Infinity;
        for (let j = 0; j < 4; j++) { const d = D[l][p[j]] + D[r][p[j]]; if (d < qd) { qd = d; q = j; } }
        bits |= q << (6 - x);
        if (p[q] !== l) off++;
        if (p[q] !== r) off++;
      }
      bitmap[cy * 320 + cx * 8 + y] = bits;
    }
  });
  return { pic: picture({ mc: true, bitmap, screen, color, bg }), off };
}

/** the screen as both kinds of bitmap, and the one that keeps more of it (hires when they keep as much) */
export function shotPictures(s: ScreenShot): { hires: ShotPicture; mc: ShotPicture; best: 'hires' | 'mc' } {
  const hires = shotHires(s), mc = shotMulticolor(s);
  return { hires, mc, best: mc.off < hires.off ? 'mc' : 'hires' };
}

/** "the same pixel for pixel" or how many pixels are not */
export const shotOffText = (off: number): string => (off ? `${off.toLocaleString('en-US')} of its 64,000 pixels ${off === 1 ? 'is' : 'are'} not the screen's colour` : 'the same pixel for pixel');

/** the load address the bitmap is saved with (.prg) and said to be at in its source */
export const SHOT_LOAD = 0x2000;

/**
 * The picture as Kick Assembler source: the bitmap (gfxSource's rows, a cell a row), then the screen matrix (a row of 40
 * a line), colour RAM (multicolour) and the background, each under a label of its own.
 */
export function shotSource(label: string, p: C64Picture): string {
  const rows = (b: Uint8Array) => Array.from({ length: ROWS }, (_, r) => `        .byte ${[...b.subarray(r * COLS, r * COLS + COLS)].map(v => `$${h2(v)}`).join(',')}`);
  const out = [gfxSource('bitmap', label, SHOT_LOAD, p.bitmap).trimEnd(), '',
    p.mc ? '// the screen matrix: the high nibble is the colour of a cell\'s %01 pixels, the low one of its %10 pixels' : '// the screen matrix: the high nibble is the colour of a cell\'s set bits, the low one of its clear bits',
    `${label}_screen:`, ...rows(p.screen)];
  if (p.mc) out.push('', '// colour RAM, the colour of each cell\'s %11 pixels: copied to $d800', `${label}_colors:`, ...rows(p.color),
    '', '// the background, the %00 pixels: $d021', `${label}_background:`, `        .byte $${h2(p.bg)}`);
  else out.push('', '// the border', `${label}_border:`, `        .byte $${h2(p.bg)}`);
  return out.join('\n') + '\n';
}

/** A bitmap picture's 320 × 200 pixels as the VIC draws it in its mode: a C64 colour (0-15) each, row by row (a hires
 *  one's clear and set bits the low and the high nibble of its cell's screen code; a multicolour one's %00 the
 *  background, %01 and %10 the high and the low nibble, %11 colour RAM). */
export function drawPicture(p: C64Picture): Uint8Array {
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const cell = (y >> 3) * COLS + (x >> 3), g = p.bitmap[(y >> 3) * 320 + (x >> 3) * 8 + (y & 7)], s = p.screen[cell];
    px[y * W + x] = p.mc ? [p.bg & 15, s >> 4, s & 15, p.color[cell] & 15][(g >> (6 - (x & 6))) & 3] : (g >> (7 - (x & 7))) & 1 ? s >> 4 : s & 15;
  }
  return px;
}

/** where the 40 × 25 characters are in a picture of `width` × `height` that does not say: the VIC's picture (384 ×
 *  272) has them at line 51 and pixel 24 of the VIC's; any other has them in its middle */
export const shotCharsAt = (width: number, height: number): { x: number; y: number } =>
  width === 384 && height === 272 ? { x: 32, y: 35 } : { x: Math.max(0, (width - W) >> 1), y: Math.max(0, (height - H) >> 1) };

/** A picture as a PNG file: its pixels in the C64's colours as the app draws them (VICE's), 4 bits each. */
export const shotPng = (s: Pick<ScreenShot, 'width' | 'height' | 'pixels'>): Uint8Array => pngIndexed(s.width, s.height, s.pixels, C64_RGB);
