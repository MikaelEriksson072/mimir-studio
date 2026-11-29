/* =====================================================================
 * A picture of the PC's (a PNG, a GIF, a BMP, a JPEG: decoded to RGBA by the caller) made C64 graphics (Import in the
 * Assembler, spec 10.7): a multicolour or hires bitmap with its screen and colours, sprites, or a charset. Each pixel
 * gets the nearest of the C64's 16 colours (Pepto's palette, the distance weighted as the eye sees it); a bitmap's 8×8
 * cell gets the two colours (hires) or the three besides the background (multicolour) that draw it best, as the VIC-II
 * allows. Sprites and chars are read pixel for pixel: 24×21 and 8×8 cells left to right, top to bottom.
 * ===================================================================== */
import { picture, type C64Picture } from './pictures';

/** a decoded picture: `width` × `height` pixels of 4 bytes, red, green, blue and alpha */
export interface Rgba { width: number; height: number; data: Uint8Array | Uint8ClampedArray }

/** the C64's colours (Pepto), as VICE shows them */
export const C64_RGB: readonly (readonly [number, number, number])[] = [
  [0x00, 0x00, 0x00], [0xff, 0xff, 0xff], [0x68, 0x37, 0x2b], [0x70, 0xa4, 0xb2], [0x6f, 0x3d, 0x86], [0x58, 0x8d, 0x43], [0x35, 0x28, 0x79], [0xb8, 0xc7, 0x6f],
  [0x6f, 0x4f, 0x25], [0x43, 0x39, 0x00], [0x9a, 0x67, 0x59], [0x44, 0x44, 0x44], [0x6c, 0x6c, 0x6c], [0x9a, 0xd2, 0x84], [0x6c, 0x5e, 0xb5], [0x95, 0x95, 0x95],
];

/** how far a colour is from the C64's colour `c` (red, green and blue weighted 2, 4, 3) */
const dist = (r: number, g: number, b: number, c: number): number => {
  const p = C64_RGB[c], dr = r - p[0], dg = g - p[1], db = b - p[2];
  return 2 * dr * dr + 4 * dg * dg + 3 * db * db;
};

/** A grid of samples: the colour of each C64 pixel (r, g, b), or transparent (-1 in r); once read (nearestOf), the
 *  distance of each to each of the 16 colours */
interface Grid { w: number; h: number; rgb: Float32Array; cost?: Float32Array }

/** the image's pixel at (x, y): its colour, or transparent (alpha under half), or outside it */
function pixel(img: Rgba, x: number, y: number): [number, number, number] | null {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null;
  const o = (y * img.width + x) * 4;
  return img.data[o + 3] < 128 ? null : [img.data[o], img.data[o + 1], img.data[o + 2]];
}

/**
 * The image as a w × h grid of C64 pixels, each `aspect` of the display's pixels wide (multicolour: 2), seen on a
 * display of (w × aspect) × h. An image the display's size (or a multicolour one w wide) is read pixel for pixel, a VICE
 * screenshot with its border (384 × 272) without the border; any other is fitted in, its proportions kept, each C64
 * pixel the average of what it covers.
 */
function gridOf(img: Rgba, w: number, h: number, aspect: number): Grid {
  const rgb = new Float32Array(w * h * 3).fill(-1);
  const dw = w * aspect;
  let src = { x: 0, y: 0, w: img.width, h: img.height };
  if (img.width === 384 && img.height === 272 && dw === 320 && h === 200) src = { x: 32, y: 35, w: 320, h: 200 };
  // an image w wide (a multicolour picture drawn a C64 pixel to a pixel): its pixels are as wide as the C64's
  const narrow = aspect > 1 && src.w === w && src.h === h;
  const scale = narrow ? 1 : Math.min(dw / src.w, h / src.h);
  const sw = narrow ? w : dw / scale, sh = h / scale; // the image's pixels the display covers
  const ox = src.x + (src.w - (narrow ? w : sw)) / 2, oy = src.y + (src.h - sh) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // the image's pixels under the C64 pixel: from x0 to x1 (exclusive), y0 to y1
    const fx0 = ox + (narrow ? x : (x * aspect) / scale), fx1 = ox + (narrow ? x + 1 : ((x + 1) * aspect) / scale);
    const fy0 = oy + y / scale, fy1 = oy + (y + 1) / scale;
    const x0 = Math.floor(fx0 + 1e-6), x1 = Math.max(x0 + 1, Math.ceil(fx1 - 1e-6)), y0 = Math.floor(fy0 + 1e-6), y1 = Math.max(y0 + 1, Math.ceil(fy1 - 1e-6));
    let r = 0, g = 0, b = 0, n = 0, t = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const p = pixel(img, xx, yy);
      if (p) { r += p[0]; g += p[1]; b += p[2]; n++; } else t++;
    }
    if (n && n >= t) { const o = (y * w + x) * 3; rgb[o] = r / n; rgb[o + 1] = g / n; rgb[o + 2] = b / n; }
  }
  return { w, h, rgb };
}

/** a grid read pixel for pixel: (w × aspect) × h of the image's pixels from its top left, each C64 pixel the average of
 *  `aspect` of them (an image narrower or lower is transparent past its edge) */
function cellsOf(img: Rgba, w: number, h: number, aspect: number): Grid {
  const rgb = new Float32Array(w * h * 3).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < aspect; k++) { const p = pixel(img, x * aspect + k, y); if (p) { r += p[0]; g += p[1]; b += p[2]; n++; } }
    if (n * 2 >= aspect) { const o = (y * w + x) * 3; rgb[o] = r / n; rgb[o + 1] = g / n; rgb[o + 2] = b / n; }
  }
  return { w, h, rgb };
}

/** the C64 colour nearest to each pixel of the grid (-1: transparent) */
function nearestOf(g: Grid): Int8Array {
  const out = new Int8Array(g.w * g.h), cost = new Float32Array(g.w * g.h * 16);
  for (let i = 0; i < out.length; i++) {
    const r = g.rgb[i * 3];
    if (r < 0) { out[i] = -1; continue; }
    let best = 0, bd = Infinity;
    for (let c = 0; c < 16; c++) { const d = dist(r, g.rgb[i * 3 + 1], g.rgb[i * 3 + 2], c); cost[i * 16 + c] = d; if (d < bd) { bd = d; best = c; } }
    out[i] = best;
  }
  g.cost = cost;
  return out;
}

/** how often each colour is nearest among `idx` (the indices of pixels), the most often first (transparent not counted) */
function byCount(near: Int8Array, idx: Iterable<number>, skip: readonly number[] = []): number[] {
  const n = new Array(16).fill(0);
  for (const i of idx) if (near[i] >= 0) n[near[i]]++;
  return [...n.keys()].filter(c => n[c] && !skip.includes(c)).sort((a, b) => n[b] - n[a] || a - b);
}

/** the cost of drawing pixel i with colour c (a transparent pixel costs nothing in the background, `bg`) */
const costOf = (g: Grid, i: number, c: number, bg: number): number => (g.rgb[i * 3] < 0 ? (c === bg ? 0 : 1e9) : g.cost![i * 16 + c]);

/** the pixels of the cell at column cx, row cy, cw × ch of them */
function cellPixels(g: Grid, cx: number, cy: number, cw: number, ch: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out.push((cy * ch + y) * g.w + cx * cw + x);
  return out;
}

/** each pixel's choice among `colors` (the index of the nearest), and what it costs */
function drawWith(g: Grid, px: readonly number[], colors: readonly number[], bg: number): { pick: number[]; cost: number } {
  const pick: number[] = [];
  let cost = 0;
  for (const i of px) {
    let best = 0, bd = Infinity;
    colors.forEach((c, k) => { const d = costOf(g, i, c, bg); if (d < bd) { bd = d; best = k; } });
    pick.push(best); cost += bd;
  }
  return { pick, cost };
}

/** the `n` colours of `candidates` that draw the pixels best with `fixed` (each tried with every other) */
function bestSet(g: Grid, px: readonly number[], candidates: readonly number[], n: number, fixed: readonly number[], bg: number): number[] {
  const cand = candidates.slice(0, 8);
  if (cand.length <= n) return [...cand, ...new Array(n - cand.length).fill(fixed[0] ?? 0)];
  let best: number[] = cand.slice(0, n), bc = Infinity;
  const pick = (from: number, set: number[]) => {
    if (set.length === n) { const c = drawWith(g, px, [...fixed, ...set], bg).cost; if (c < bc) { bc = c; best = [...set]; } return; }
    for (let k = from; k < cand.length; k++) pick(k + 1, [...set, cand[k]]);
  };
  pick(0, []);
  return best;
}

/** A picture of the image: 320 × 200 hires (two colours an 8×8 cell, from the screen) or 160 × 200 multicolour (the
 *  background and three colours a 4×8 cell, from the screen and colour RAM). */
export function rgbPicture(img: Rgba, mc: boolean): C64Picture {
  const w = mc ? 160 : 320, cw = mc ? 4 : 8;
  const g = gridOf(img, w, 200, mc ? 2 : 1), near = nearestOf(g);
  const bitmap = new Uint8Array(8000), screen = new Uint8Array(1000), color = new Uint8Array(1000);
  const cells = [...Array(1000).keys()].map(c => cellPixels(g, c % 40, Math.floor(c / 40), cw, 8));
  if (!mc) {
    cells.forEach((px, c) => {
      const [a, b] = bestSet(g, px, byCount(near, px), 2, [], 0);
      const { pick } = drawWith(g, px, [b, a], 0);
      // (a 1 bit draws the screen's upper nibble, a 0 its lower one)
      screen[c] = (a << 4) | b;
      for (let y = 0; y < 8; y++) { let v = 0; for (let x = 0; x < 8; x++) v |= pick[y * 8 + x] << (7 - x); bitmap[c * 8 + y] = v; }
    });
    return picture({ mc: false, bitmap, screen, bg: 0 });
  }
  // the background: of the colours most used, the one the picture is drawn best with
  const all = byCount(near, near.keys());
  let bg = all[0] ?? 0, best = Infinity;
  const sets = new Map<number, number[][]>();
  for (const b of all.slice(0, 4).concat(all.length ? [] : [0])) {
    let total = 0;
    const s = cells.map(px => { const set = bestSet(g, px, byCount(near, px, [b]), 3, [b], b); total += drawWith(g, px, [b, ...set], b).cost; return set; });
    sets.set(b, s);
    if (total < best) { best = total; bg = b; }
  }
  const chosen = sets.get(bg)!;
  cells.forEach((px, c) => {
    const [s1, s2, cr] = chosen[c];
    const { pick } = drawWith(g, px, [bg, s1, s2, cr], bg);
    // 01: the screen's upper nibble, 10: its lower one, 11: colour RAM
    screen[c] = (s1 << 4) | s2; color[c] = cr;
    for (let y = 0; y < 8; y++) { let v = 0; for (let x = 0; x < 4; x++) v |= pick[y * 4 + x] << (6 - 2 * x); bitmap[c * 8 + y] = v; }
  });
  return picture({ mc: true, bitmap, screen, color, bg });
}

/** what the image makes as sprites or chars: the bytes, how many, in how many columns and rows of the image */
export interface RgbCells { bytes: Uint8Array; count: number; cols: number; rows: number; bg: number; colors: number[] }

/** cells of the image (cw × ch C64 pixels, each `aspect` pixels of the image wide), at most `max` of them */
function cellGrid(img: Rgba, cw: number, ch: number, aspect: number, max: number) {
  const cols = Math.max(1, Math.ceil(img.width / (cw * aspect))), rows = Math.max(1, Math.ceil(img.height / ch));
  const g = cellsOf(img, cols * cw, rows * ch, aspect);
  return { g, near: nearestOf(g), cols, rows, count: Math.min(max, cols * rows) };
}

/** Sprites of the image: 24 × 21 pixels each (multicolour: 12 × 21 of two pixels, or of one in an image as wide as 12 a
 *  sprite), the background the colour used most (transparent pixels are background); the 64th byte has the sprite's
 *  colour and, multicolour, bit 7 set (as SpritePad keeps them). At most 256. */
export function rgbSprites(img: Rgba, mc: boolean): RgbCells {
  const single = mc && img.width % 24 !== 0 && img.width % 12 === 0;
  const { g, near, cols, rows, count } = cellGrid(img, mc ? 12 : 24, 21, mc && !single ? 2 : 1, 256);
  const cw = mc ? 12 : 24, all = byCount(near, near.keys());
  const bg = near.includes(-1) ? (all.find(c => c === 0) ?? 0) : all[0] ?? 0;
  const others = all.filter(c => c !== bg);
  // multicolour: $d025 and $d026 the two colours used most besides the background, each sprite's own the next
  const [m1, m2] = [others[0] ?? 1, others[1] ?? others[0] ?? 1];
  const bytes = new Uint8Array(count * 64);
  for (let s = 0; s < count; s++) {
    const px = cellPixels(g, s % cols, Math.floor(s / cols), cw, 21);
    const own = byCount(near, px, mc ? [bg, m1, m2] : [bg])[0] ?? (mc ? others[2] ?? m1 : others[0] ?? 1);
    const { pick } = drawWith(g, px, mc ? [bg, m1, own, m2] : [bg, own], bg);
    for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) {
      const v = pick[y * cw + x], bit = mc ? (cw - 1 - x) * 2 : cw - 1 - x;
      bytes[s * 64 + y * 3 + 2 - (bit >> 3)] |= v << (bit & 7);
    }
    bytes[s * 64 + 63] = own | (mc ? 0x80 : 0);
  }
  return { bytes, count, cols, rows, bg, colors: mc ? [bg, m1, m2] : [bg] };
}

/** A charset of the image: 8 × 8 pixels a char (multicolour: 4 × 8 of two pixels), at most 256, the background the colour
 *  used most; multicolour, $d022 and $d023 the next two, each char's own colour (colour RAM, 0-7) the one it uses most
 *  besides them. */
export function rgbCharset(img: Rgba, mc: boolean): RgbCells {
  const { g, near, cols, rows, count } = cellGrid(img, mc ? 4 : 8, 8, mc ? 2 : 1, 256);
  const cw = mc ? 4 : 8, all = byCount(near, near.keys());
  const bg = all[0] ?? 0, others = all.filter(c => c !== bg);
  const [m1, m2] = [others[0] ?? 1, others[1] ?? others[0] ?? 1];
  const bytes = new Uint8Array(count * 8);
  for (let ch = 0; ch < count; ch++) {
    const px = cellPixels(g, ch % cols, Math.floor(ch / cols), cw, 8);
    const own = mc ? (byCount(near, px, [bg, m1, m2]).find(c => c < 8) ?? 1) : byCount(near, px, [bg])[0] ?? 1;
    const { pick } = drawWith(g, px, mc ? [bg, m1, m2, own] : [bg, own], bg);
    for (let y = 0; y < 8; y++) { let v = 0; for (let x = 0; x < cw; x++) v |= pick[y * cw + x] << (mc ? 6 - 2 * x : 7 - x); bytes[ch * 8 + y] = v; }
  }
  return { bytes, count, cols, rows, bg, colors: mc ? [bg, m1, m2] : [bg] };
}
