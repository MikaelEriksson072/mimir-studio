/* =====================================================================
 * A picture of this computer's made a C64 picture that goes on over the border (Convert picture, spec 13.5w): the screen's
 * 320 × 200 pixels are a hires or a multicolour bitmap, as convertPicture makes it, and what lies over the borders that
 * are opened is drawn with sprites (border-plan.ts says which and where, asm-border.ts shows it).
 *
 * The picture lies freely over the 384 × 272 pixels of the screen and its borders, fitted to all that is open, made larger
 * or smaller and moved. What falls on a border that is closed is not seen.
 *
 * 1. The picture is fitted, moved and adjusted, and dithered with all the colours allowed (picture-convert.ts).
 * 2. The background, the one colour the bitmap and the open border share: each of those the bitmap asks for is tried with
 *    the sprites too. (A hires bitmap has none: behind the sprites is what hiresBack says.)
 * 3. The sprites' colours, as a mat's are chosen (picture-sprites.ts): for each band of rows the pair $d025 and $d026
 *    that suits them, and each sprite's own.
 * 4. Each is dithered again with the colours it got: on every line of a sprite those its registers have there.
 * ===================================================================== */
import type { Rgba } from './rgb-picture';
import { BORDERED, borderOpen, borderPlan, borderStrip, endsAt, sideSprites, zoneHigh, zoneSprite, type BorderPlan, type BorderShape, type BorderStrip, type BorderZone } from './border-plan';
import {
  aimed, backgrounds, CONV_DEFAULTS, CONV_FORMATS, CONV_MODES, CONV_PALETTES, convFrames, costsOf, ctxOf, dithered, frameOf, layerOf, placed, seenDiff, setMap, solve, stillSeen,
  type ConvArea, type ConvFrame, type ConvMode, type ConvOptions, type ConvPalette, type ConvPicture, type ConvPlace, type Ctx, type Layer, type Solved,
} from './picture-convert';
import { CLEAR, inTurn, OTHER, own, PAIRS, PAIRS_TRIED, pairsOf, placesOf, quick, settled, spritesDrawn, withHoles, type Place } from './picture-sprites';

/** a strip as it is asked for: `wide` null: twice as wide where that is what covers the border */
export interface BorderAsk { layers: BorderStrip['layers']; wide: boolean | null; tall: boolean }
/** the picture over the border: `size` 1 as it is fitted, `x` and `y` the pixels it is moved from the middle of what is open */
export interface BorderMove { size: number; x: number; y: number }
export interface BorderOptions extends ConvOptions, BorderMove {
  /** sprites in the left and the right border; in the upper and the lower one (null: that border is closed) */
  side: BorderAsk | null; ends: BorderAsk | null;
  /** the border's colour ($d020), seen where it is closed */
  border: number;
}
export const BORDER_DEFAULTS: BorderOptions = { ...CONV_DEFAULTS, size: 1, x: 0, y: 0, side: { layers: 'mc', wide: null, tall: false }, ends: { layers: 'mc', wide: null, tall: false }, border: 0 };
export const BORDER_SIZES: readonly [number, number] = [0.1, 8];
/** The modes with time left for sprites in the border: FLI takes nearly all of a line's, and a picture of two frames
 *  has them in two of the VIC's banks. */
export const borderMode = (m: ConvMode): boolean => m === 'hires' || m === 'mc';

/** A picture with its borders, as a C64 has it in memory. */
export interface BorderPicture {
  /** the screen's part, hires or multicolour */
  picture: ConvPicture;
  shape: BorderShape;
  /** the sprites of each of the shape's borders (borderZones), 64 bytes each, the 64th with its own colour, and bit 7 set in
   *  a multicolour one */
  sprites: Uint8Array[];
  /** the pairs of $d025 and $d026 (BorderPlan.bands of them) */
  mc: Uint8Array;
  border: number;
}
export interface BorderResult { made: BorderPicture; /** as ConvResult has it, over all that is open */ diff: number }

const { width: BW, height: BH, left: LEFT, top: TOP } = BORDERED, W = 320, H = 200;
/** $d021: the background of a multicolour picture, and of the border where it is open and no sprite is; a hires one has none */
export const borderBack = (p: Pick<BorderPicture, 'picture'>): number => (p.picture.mode === 'hires' ? 0 : p.picture.bg);
/** What a hires picture's open border is behind the sprites: black above and below; at the sides the VIC goes on with the
 *  colour of the last cell of the line for bits that are not set (its screen byte's low nibble), up to where the next line's
 *  first cell begins. `ends`: that colour of each of the 25 rows. (Under the screen: as at its right.) */
const hiresBack = (ends: ArrayLike<number>, x: number, y: number): number => { const at = y - TOP - (x < LEFT ? 1 : 0); return at < 0 || at >= H ? 0 : ends[at >> 3] & 15; };
const lastCells = (screen: Uint8Array): number[] => Array.from({ length: 25 }, (_, row) => screen[row * 40 + 39] & 15);
const inScreen = (x: number, y: number) => x >= LEFT && x < LEFT + W && y >= TOP && y < TOP + H;

/** the part of the bordered picture that is open: what the picture is fitted to */
export const borderRoom = (o: { side: unknown; ends: unknown }): ConvArea => ({ x: o.side ? 0 : LEFT, y: o.ends ? 0 : TOP, w: o.side ? BW : W, h: o.ends ? BH : H });
/** what the picture is fitted to: the screen and its borders */
export function borderFrame(o: Pick<BorderOptions, 'side' | 'ends' | 'size' | 'x' | 'y' | 'format'>): ConvFrame {
  const size = Math.min(BORDER_SIZES[1], Math.max(BORDER_SIZES[0], o.size || 1));
  return { w: BW, h: BH, left: 0, ax: 1, ay: 1, grid: [8, 8], narrow: 160, free: { room: borderRoom(o), size, x: Math.round(o.x), y: Math.round(o.y), step: CONV_MODES[CONV_FORMATS[o.format].mode].wide ? 2 : 1, cells: [LEFT, TOP] } };
}
/** Where the picture (its size) lies: the part `area` of it over dx, dy, dw × dh of the bordered picture's pixels. */
export const borderPlace = (img: { width: number; height: number }, o: BorderOptions): ConvPlace => placed(img, o.fit, o.area, borderFrame(o));
/** a move that leaves some of the picture where it is seen */
export const borderMoved = (img: { width: number; height: number }, o: BorderOptions, to: { x: number; y: number }): { x: number; y: number } => stillSeen(borderPlace(img, { ...o, x: 0, y: 0 }), borderRoom(o), to);

/** The sprites a picture lying there gets: a strip left to choose is twice as wide where narrow ones would not cover the
 *  picture, and the rows above and below are around the middle of it. */
export function borderShape(img: { width: number; height: number }, o: BorderOptions): BorderShape {
  const side = o.side && borderStrip({ layers: o.side.layers, wide: o.side.wide ?? (!!o.ends && 8 - 4 < 6), tall: o.side.tall }, true);
  if (!o.ends) return { side, ends: null };
  const p = borderPlace(img, o), room = side ? [48, 336] : [LEFT, LEFT + W], a = Math.max(room[0], p.dx), b = Math.min(room[1], p.dx + p.dw), middle = b > a ? (a + b) / 2 : BW / 2;
  const strip = (wide: boolean): BorderStrip => ({ layers: o.ends!.layers, wide, tall: o.ends!.tall });
  const wide = o.ends.wide ?? endsAt(strip(false), side, middle).width < b - a, ends = strip(wide);
  return { side, ends: { ...ends, x: endsAt(ends, side, middle).x } };
}

/* ---- the conversion ---- */

/** a border's sprites as a layer to draw: its pixels' light, and which are not to be drawn (under the closed border, over
 *  the screen, past what is seen) */
interface Strip {
  z: BorderZone; l: Layer; see: Uint8Array; fine: boolean; plain: Place[];
  /** pixels of the picture one of the layer's is wide, and high */
  unit: number; down: number;
}
/** the colour behind each of a strip's pixels, by the pixel of the bordered picture it is */
function backOf(s: Strip, at: (x: number, y: number) => number): Uint8Array {
  const { w, h } = s.l, cw = s.fine ? 24 : 12, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = at(s.z.xs[Math.floor(x / cw)] + (x % cw) * s.unit, s.z.lines[Math.floor(y / 21)] - 16 + (y % 21) * s.down);
  return out;
}
function stripOf(c: Ctx, S: Float32Array, z: BorderZone, shape: BorderShape): Strip {
  const fine = z.hires > 0, unit = (z.wide ? 2 : 1) * (fine ? 1 : 2), down = z.tall ? 2 : 1, cw = fine ? 24 : 12, w = z.cols * cw, h = z.rows * 21, t = new Float32Array(w * h * 3), see = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = Math.floor(y / 21), col = Math.floor(x / cw), py = z.lines[row] - 16 + (y - row * 21) * down, px = z.xs[col] + (x - col * cw) * unit, o = (y * w + x) * 3;
    let n = 0;
    for (let k = 0; k < unit * down; k++) {
      const u = px + (k % unit), v = py + Math.floor(k / unit);
      if (v < 0 || v >= BH || u < 0 || u >= BW || inScreen(u, v) || !borderOpen(shape, u, v)) continue;
      const i = (v * BW + u) * 3;
      t[o] += S[i]; t[o + 1] += S[i + 1]; t[o + 2] += S[i + 2]; n++;
    }
    if (n) { t[o] /= n; t[o + 1] /= n; t[o + 2] /= n; } else see[y * w + x] = 1;
  }
  const l: Layer = { w, h, t };
  return { z, l, see, fine, unit, down, plain: placesOf(c, l, see, z.cols, z.rows, fine) };
}

/** the colours of all the sprites with one background (`backs`: what is behind each strip's pixels): the pairs, each border's own colours (by row, column and layer) */
interface Inks { pairs: [number, number][]; own: number[][][]; cost: number }
function inksOf(c: Ctx, strips: Strip[], bands: number, bg: number, backs: Uint8Array[]): Inks {
  const all = c.allowed, places = strips.map((s, i) => withHoles(s.plain, backs[i], s.see, s.l.w, s.z.cols, s.fine)), base = new Float32Array(PAIRS);
  const blank = strips.map(s => s.plain.map((p) => { for (let q = 0; q < PAIRS; q++) if (p.A[CLEAR][q] || p.B?.[CLEAR][q]) return false; return true; }));
  const got: Inks = { pairs: [], own: strips.map(s => new Array<number[]>(s.plain.length)), cost: 0 };
  for (let b = 0; b < bands; b++) {
    /** the band's sprites that draw anything */
    const mine = strips.flatMap((s, si) => s.plain.map((_, i) => i).filter(i => s.z.bands[Math.floor(i / s.z.cols)] === b).map(i => ({ si, i, p: places[si][i], hires: s.z.hires, multi: s.z.multi, none: blank[si][i], each: (s.unit * s.down) / 2 })));
    const drawn = mine.filter(m => !m.none), shared = (m: { multi: number }, two: readonly [number, number]) => (m.multi ? [CLEAR, two[0], two[1]] : [CLEAR]);
    const inFull = (two: readonly [number, number]) => { const o = drawn.map(m => own(m.p, shared(m, two), m.hires, m.multi, all)); return { o, cost: o.reduce((a, r, k) => a + r.cost * drawn[k].each, 0) }; };
    const mixed = drawn.filter(m => m.multi), pairs = mixed.length ? pairsOf(all, null, null) : [[all[0], all[1]] as [number, number]];
    const looked = pairs.length > 1 ? pairs.map(two => mixed.reduce((a, m) => a + m.each * quick(m.p, shared(m, two), m.hires + m.multi, all, base), 0)) : [0];
    let least = Infinity, best = inFull(pairs[0]), two = pairs[0];
    // (the band above's again when it is as good: where a colour changes a line of a sprite can have to do without it)
    const above = b && pairs.length > 1 ? pairs.findIndex(k => k.every(v => got.pairs[b - 1].includes(v))) : -1, tries = [...looked.keys()].sort((x, y) => looked[x] - looked[y] || x - y).slice(0, PAIRS_TRIED);
    if (above >= 0 && !tries.includes(above)) tries.push(above);
    for (const i of tries) { const r = inFull(pairs[i]), cost = r.cost * (i === above ? OTHER : 1); if (cost < least) { least = cost; best = r; two = pairs[i]; } }
    got.pairs.push(two); got.cost += best.cost;
    drawn.forEach((m, k) => { got.own[m.si][m.i] = best.o[k].own; });
    for (const m of mine) if (m.none) got.own[m.si][m.i] = new Array<number>(m.hires + m.multi).fill(bg);
  }
  inTurn(got.pairs);
  return got;
}

/** A picture made one with sprites in its borders. Options left out are BORDER_DEFAULTS'; the format is one of a mode that
 *  can have them (borderMode). */
export function convertBordered(img: Rgba, opts: Partial<BorderOptions> = {}): BorderResult {
  const o: BorderOptions = { ...BORDER_DEFAULTS, ...opts }, mode = CONV_FORMATS[o.format].mode, m = CONV_MODES[mode];
  if (!borderMode(mode)) throw new Error(`${m.label} leaves no time for sprites in the border`);
  const c = ctxOf(o), a = aimed(img, o, borderFrame(o), true), S = a.g, shape = borderShape(img, o), plan = borderPlan(shape);
  /* the screen's part, and the sprites' */
  const T = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) T.set(S.subarray(((TOP + y) * BW + LEFT) * 3, ((TOP + y) * BW + LEFT + W) * 3), y * W * 3);
  const la = layerOf(T, m.wide, 0), pca = costsOf(c, la), strips = plan.zones.map(z => stripOf(c, S, z, shape));
  const tries = !m.wide ? [0] : o.bg != null ? [o.bg & 15] : backgrounds(c, pca, la.w * la.h);
  if (m.wide && o.bg == null && c.allowed.includes(0) && !tries.includes(0)) tries.push(0);
  let bg = tries[0], sa: Solved | null = null, inks: Inks | null = null, backs: Uint8Array[] = [], least = Infinity;
  for (const b of tries) {
    const s = solve(c, mode, la, pca, b), last = m.wide ? null : shape.side ? sideCells(c, S, s) : new Array<number>(25).fill(0);
    const mine = strips.map(k => backOf(k, last ? (x, y) => hiresBack(last, x, y) : () => b)), k = inksOf(c, strips, plan.bands, b, mine), cost = s.cost + k.cost;
    if (cost < least) { least = cost; bg = b; sa = s; inks = k; backs = mine; }
  }
  const map = setMap(m.wide, false), f = frameOf(mode, sa!, dithered(c, la, sa!.sets, map)), picture: ConvPicture = { mode, bitmap: f.bitmap, screens: f.screens, color: f.color, bg };

  const sprites = strips.map((s, si) => stripDrawn(c, s, si, plan, inks!, backs[si])), made: BorderPicture = { picture, shape, sprites, mc: Uint8Array.from(inks!.pairs.flat()), border: o.border & 15 };
  /* how far off it is, where it is open */
  const px = borderPixels(made), seen = new Float32Array(BW * BH * 3), open = new Float32Array(BW * BH);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const i = y * BW + x; open[i] = borderOpen(shape, x, y) ? 1 : 0; for (let k = 0; k < 3; k++) seen[i * 3 + k] = c.L[px[i] * 3 + k]; }
  return { made, diff: seenDiff(c, S, seen, BW, a.rect, open) };
}
/** A hires picture's last cells have their two colours the way round that suits the open side border: the one of the bits
 *  that are not set is seen there, behind the sprites. The colour of each row. */
function sideCells(c: Ctx, S: Float32Array, s: Solved): number[] {
  const w = 2 * LEFT, t = new Float32Array(w * H * 3);
  for (let y = 0; y < H; y++) { const right = ((TOP + y) * BW + LEFT + W) * 3, left = (Math.min(BH - 1, TOP + y + 1) * BW) * 3; t.set(S.subarray(left, left + LEFT * 3), y * w * 3); t.set(S.subarray(right, right + LEFT * 3), (y * w + LEFT) * 3); }
  const pc = costsOf(c, { w, h: H, t });
  return Array.from({ length: 25 }, (_, row) => {
    const at = row * 40 + 39, [a, b] = s.sets[at], sum = [0, 0];
    for (let i = row * 8 * w; i < (row + 1) * 8 * w; i++) { sum[0] += pc[i * 16 + a]; sum[1] += pc[i * 16 + b]; }
    if (sum[1] < sum[0]) s.sets[at] = [b, a];
    return s.sets[at][0];
  });
}
function stripDrawn(c: Ctx, s: Strip, si: number, plan: BorderPlan, inks: Inks, back: Uint8Array): Uint8Array {
  const { z } = s, high = zoneHigh(z), places = withHoles(s.plain, back, s.see, s.l.w, z.cols, s.fine), pairs = z.bands.map(b => inks.pairs[b]);
  const mine = settled(places, inks.own[si], pairs, z, c.allowed, inks.cost / Math.max(1, inks.own.flat().length), r => z.lines[r] === z.lines[r - 1] + high);
  /** a layer's colour on a line of a place: another row's where the register has that, and where it has two the one behind it
   *  (`none`), which is not drawn; and so for a shared one */
  const ink = (row: number, y: number, col: number, layer: number, none: number) => { const c = plan.ownOn(si, layer, col, row, y).map(r => mine[r * z.cols + col][layer]); return c.every(v => v === c[0]) ? c[0] : none; };
  const two = (row: number, y: number, col: number, k: 0 | 1, none: number) => { const c = plan.pairOn(k ? 'mc2' : 'mc1', si, col, row, y).map(b => inks.pairs[b][k]); return c.every(v => v === c[0]) ? c[0] : none; };
  const cw = s.fine ? 24 : 12, out = new Uint8Array((z.hires + z.multi) * z.rows * z.cols * 64);
  // (those that lie against each other are drawn as one; a dither's rest is not to go from the right border to the left one,
  // or from above the screen to below it)
  const runs = (n: number, joined: (i: number) => boolean) => { const r: [number, number][] = []; for (let i = 0; i < n; i++) { if (i && joined(i)) r[r.length - 1][1]++; else r.push([i, 1]); } return r; };
  for (const [row0, rows] of runs(z.rows, i => z.lines[i] === z.lines[i - 1] + high)) for (const [col0, cols] of runs(z.cols, i => z.xs[i] === z.xs[i - 1] + (z.wide ? 48 : 24))) {
    const V: number[][] = [], Hi: number[][] = [], w = cols * cw, h = rows * 21, t = new Float32Array(w * h * 3), see = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = row0 + Math.floor(y / 21), from = (row0 * 21 + y) * s.l.w + col0 * cw;
      t.set(s.l.t.subarray(from * 3, (from + w) * 3), y * w * 3); see.set(s.see.subarray(from, from + w), y * w);
      for (let col = col0; col < col0 + cols; col++) {
        const none = back[from + (col - col0) * cw], of = (k: number, n: number) => Array.from({ length: n }, (_, i) => ink(row, y % 21, col, k + i, none));
        V.push([none, ...(z.multi ? [two(row, y % 21, col, 0, none), two(row, y % 21, col, 1, none)] : []), ...of(z.hires, z.multi)]);
        Hi.push(of(0, z.hires));
      }
    }
    const part = spritesDrawn(c, { w, h, t }, see, V, Hi, { cols, rows, hires: z.hires, multi: z.multi }, true, 1);
    for (let layer = 0; layer < z.hires + z.multi; layer++) for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { const at = ((layer * rows + r) * cols + k) * 64; out.set(part.subarray(at, at + 64), zoneSprite(z, layer, row0 + r, col0 + k) * 64); }
  }
  mine.forEach((k, i) => k.forEach((v, layer) => { out[zoneSprite(z, layer, Math.floor(i / z.cols), i % z.cols) * 64 + 63] = v | (layer < z.hires ? 0 : 0x80); }));
  return out;
}

/* ---- what a C64 shows ---- */

/** The picture with its borders as the VIC-II draws it: the colour of each of its 384 × 272 pixels. */
export function borderPixels(p: BorderPicture): Uint8Array {
  const out = new Uint8Array(BW * BH), last = lastCells(p.picture.screens[0]), plan = borderPlan(p.shape), [screen] = convFrames(p.picture);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) out[y * BW + x] = inScreen(x, y) ? screen[(y - TOP) * W + x - LEFT] : !borderOpen(p.shape, x, y) ? p.border : p.picture.mode === 'hires' ? hiresBack(last, x, y) : p.picture.bg;
  // (from the back: the sides' sprites have the higher numbers, and in each border the front layer the lower ones)
  plan.zones.forEach((z, zi) => {
    const kx = z.wide ? 2 : 1, ky = z.tall ? 2 : 1;
    for (let layer = z.hires + z.multi - 1; layer >= 0; layer--) for (let row = 0; row < z.rows; row++) for (let col = 0; col < z.cols; col++) {
      const at = zoneSprite(z, layer, row, col) * 64, data = p.sprites[zi];
      for (let l = 0; l < 21 * ky; l++) {
        const y = Math.floor(l / ky), line = z.lines[row] + l, py = line - 16;
        if (py < 0 || py >= BH) continue;
        const mine = data[zoneSprite(z, layer, plan.ownAt(zi, layer, col, line), col) * 64 + 63] & 15;
        const m1 = p.mc[2 * plan.pairAt('mc1', zi, col, line)], m2 = p.mc[2 * plan.pairAt('mc2', zi, col, line) + 1];
        for (let x = 0; x < 24; x++) {
          const b = data[at + y * 3 + (x >> 3)], v = layer < z.hires ? ((b >> (7 - (x & 7))) & 1) * 2 : (b >> (6 - (x & 6))) & 3;
          if (!v) continue;
          for (let k = 0; k < kx; k++) { const px = z.xs[col] + x * kx + k; if (px >= 0 && px < BW && borderOpen(p.shape, px, py)) out[py * BW + px] = v === 2 ? mine : v === 1 ? m1 : m2; }
        }
      }
    }
  });
  return out;
}
/** That as a picture. */
export function borderRgba(p: BorderPicture, palette: ConvPalette = 'pepto'): Rgba {
  const px = borderPixels(p), rgb = CONV_PALETTES[palette].rgb, data = new Uint8ClampedArray(px.length * 4);
  for (let i = 0; i < px.length; i++) { const c = rgb[px[i]]; data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255; }
  return { width: BW, height: BH, data };
}
/** The picture a conversion aims at, lying over the screen and its borders and adjusted, before any of the C64's limits;
 *  the border's colour where that is closed. */
export function borderAim(img: Rgba, opts: Partial<BorderOptions> = {}): Rgba {
  const o: BorderOptions = { ...BORDER_DEFAULTS, ...opts }, { g } = aimed(img, o, borderFrame(o)), shut = CONV_PALETTES[o.palette].rgb[o.border & 15], data = new Uint8ClampedArray(BW * BH * 4);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const i = y * BW + x, open = borderOpen(o, x, y); for (let k = 0; k < 3; k++) data[i * 4 + k] = open ? Math.round(g[i * 3 + k] * 255) : shut[k]; data[i * 4 + 3] = 255; }
  return { width: BW, height: BH, data };
}
/** how many sprites there are, and how many of them draw nothing */
export function borderCount(p: BorderPicture): { all: number; empty: number } {
  let all = 0, empty = 0;
  for (const s of p.sprites) for (let i = 0; i < s.length; i += 64) { all++; if (s.subarray(i, i + 63).every(v => v === 0)) empty++; }
  return { all, empty };
}
/** how many sprites a raster line has at the sides, and above and below */
export const borderBusy = (s: BorderShape): { side: number; ends: number } => {
  const side = sideSprites(s.side), z = s.ends ? borderPlan(s).zones.find(k => k.what === 'ends') : null;
  return { side, ends: z ? z.cols * (z.hires + z.multi) + side : 0 };
};
