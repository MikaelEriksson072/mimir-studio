/* =====================================================================
 * A picture of this computer's, or the part of it marked, made sprites (Convert picture → Sprites, spec 13.5w).
 *
 * The sprites are a mat: `cols` of them side by side and `rows` under each other, edge to edge. The VIC-II has eight,
 * so a raster line has eight at most. The rows below are the same eight used again (a multiplexer; sprite-mat.ts writes
 * the program that shows a mat), with new pictures and new colours in each row.
 *
 * Several layers on the same place give more colours. A hires sprite is 24 × 21 pixels of one colour; a multicolour one
 * 12 × 21 of three, two of them ($d025, $d026) shared by every sprite. Where a sprite draws nothing the one behind it is
 * seen, and behind them all the background ($d021). The hires layers are in front of the multicolour ones: there they
 * can draw a single pixel over a multicolour one, and nothing the other order can show is lost. Columns × layers is
 * eight at most.
 *
 * 1. The picture is fitted to the mat, adjusted and dithered with all the colours allowed (picture-convert.ts).
 * 2. The colours: for every two colours $d025 and $d026 can be, a quick look at how well the sprites can do with them;
 *    for the best of those, each place of the mat gets the colours of its own that draw it best: one layer after
 *    another, then each layer again as long as it gets better. $d025 and $d026 are the same in all of the mat, or a pair
 *    for each row (`byRow`: where a C64 has the time to change them, matRowColours).
 * 3. The picture is dithered again, each pixel with the colours its place got. With layers of both kinds, two pixels
 *    side by side are drawn together: both show the same of the multicolour layers, or a hires pixel in front of it.
 *
 * What is see-through in the picture (and `clear`, a colour of it) is left out of the sprites. With `holes` so is what
 * comes nearest the background's colour, which is a colour more for the picture; without, a figure is drawn whole, and
 * can be moved over anything.
 * ===================================================================== */
import type { Rgba } from './rgb-picture';
import {
  aimed, AS_GOOD, clamp01, CONV_BASE, CONV_PALETTES, costsOf, ctxOf, dithered, edgeColour, GRAIN, hasClear, KERNELS, nearestCounts, reachOf, seenDiff, STEPS, stillSeen, thresholdOf, WB, WG, WR,
  placed, type Aimed, type ConvBase, type ConvClear, type ConvFrame, type ConvPalette, type ConvPlace, type Ctx, type Layer,
} from './picture-convert';
import { matRowColours } from './sprite-mat';
import { BORDERED, WHOLE_TOP, wholePlan } from './border-plan';
import { VIC_SCREEN } from './vicscreen';

/** the sprites a raster line can have */
export const MAT_LINE = 8;
/** the shape of a mat: its sprites across and down, its layers, and whether each pixel is two wide or two high */
export interface MatShape {
  cols: number; rows: number;
  /** layers of one colour in 24 × 21 pixels, in front; and behind them layers of three in 12 × 21 */
  hires: number; multi: number;
  /** X- and Y-expanded */
  wide: boolean; tall: boolean;
  /** over the whole screen and its borders, which are opened (border-plan.ts): eight columns twice as wide, in one layer,
   *  and all the rows there are */
  whole?: boolean;
}
/** the lines of a mat over the whole screen that lie above what is seen of the upper border (its last ones lie below) */
const WHOLE_OVER = VIC_SCREEN.firstLine - WHOLE_TOP;
/** the most columns and rows of a mat, by whether its pixels are doubled: what covers the screen (seven expanded ones are
 *  eight pixels wider than it on each side, ten rows five lines higher at each end) */
export const matMaxCols = (wide: boolean, layers = 1): number => Math.min(wide ? 7 : 8, Math.floor(MAT_LINE / Math.max(1, layers)));
export const matMaxRows = (tall: boolean): number => (tall ? 5 : 10);
/** A shape a C64 can show: whole numbers inside the limits, one layer at least, and the columns there is room for with
 *  its layers. */
export function matShape(s: MatShape): MatShape {
  const count = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));
  const hires = count(s.hires, 0, MAT_LINE), multi = count(s.multi, hires ? 0 : 1, Math.max(hires ? 0 : 1, MAT_LINE - hires)), wide = !!s.wide, tall = !!s.tall;
  if (s.whole) { const z = wholePlan(!multi, tall).zones[0]; return { cols: z.cols, rows: z.rows, hires: z.hires, multi: z.multi, wide: true, tall, whole: true }; }
  return { cols: count(s.cols, 1, matMaxCols(wide, hires + multi)), rows: count(s.rows, 1, matMaxRows(tall)), hires, multi, wide, tall };
}
/** the pixels a mat covers: of the screen, or of the screen with its borders */
export const matSize = (s: MatShape): { width: number; height: number } => (s.whole ? { width: BORDERED.width, height: BORDERED.height } : { width: s.cols * 24 * (s.wide ? 2 : 1), height: s.rows * 21 * (s.tall ? 2 : 1) });

export interface SpriteOptions extends ConvBase, MatShape {
  /** a colour of the picture that is see-through (red, green, blue), and how near it others are too (0 to 1) */
  clear: readonly [number, number, number] | null; near: number;
  /** the colour behind the sprites ($d021); null: the one the picture is drawn best with, or, when that is
   *  hardly worse, one that suits the screen around it: black for a dark picture, or what its edge has most of. Black when
   *  something of the picture is see-through (what is there is not a part of it) or the background no colour of it
   *  (`holes`) */
  bg: number | null;
  /** what is nearest that colour is left out of the sprites */
  holes: boolean;
  /** $d025 and $d026; null: the ones the picture is drawn best with */
  mc1: number | null; mc2: number | null;
  /** a pair of those for each row of the mat */
  byRow: boolean;
  /** a mat over the whole screen: the picture `size` times as large as it is fitted, and moved so many of the screen's pixels from the middle */
  whole: boolean; size: number; x: number; y: number;
}
export const SPRITE_DEFAULTS: SpriteOptions = {
  ...CONV_BASE, luma: 0.6, cols: 8, rows: 9, hires: 0, multi: 1, wide: false, tall: false, clear: null, near: 0.1, bg: null, holes: true, mc1: null, mc2: null, byRow: true, whole: false, size: 1, x: 0, y: 0,
};
/** how much smaller and larger than it is fitted a picture can be made */
export const MOVED_SIZES: readonly [number, number] = [0.1, 8];

/** Sprites as a mat, as a C64 has them. */
export interface SpriteMat extends MatShape {
  /** 64 bytes a sprite: layer after layer from the front (the hires ones first), in each its rows from the top, in each
   *  row the columns from the left. The 64th byte has the sprite's own colour, and bit 7 set in a multicolour one. */
  sprites: Uint8Array;
  /** $d025 and $d026 of each row */
  mc: Uint8Array;
  /** the colour behind the sprites */
  bg: number;
}
export interface SpriteResult {
  mat: SpriteMat;
  /** how far what is seen is from the picture asked for, as ConvResult has it */
  diff: number;
}
/** the number of the sprite of a layer (from 0, the front one), a row and a column */
export const matSprite = (m: MatShape, layer: number, row: number, col: number): number => (layer * m.rows + row) * m.cols + col;
/** a sprite's own colour, from its 64th byte */
export const matOwn = (m: SpriteMat, n: number): number => m.sprites[n * 64 + 63] & 15;

/* ---- what the pixels cost ---- */

/** among the colours: none, what is behind the sprites is seen */
export const CLEAR = 16;
/** what it costs to draw a pixel that is see-through, and to leave out one that has to be drawn, against black for white */
const DRAWN = 0.5, LEFT = 1;
/** the pixels of a place of the mat in twos (12 × 21 of them), and what each of the two costs in each colour and CLEAR
 *  (`B` null: a multicolour sprite's pixels, one for the two) */
export interface Place { A: Float32Array[]; B: Float32Array[] | null }
export const PAIRS = 12 * 21;

/** the places of the mat, row by row: from what the pixels of the layer cost and which are see-through */
export function placesOf(c: Ctx, l: Layer, see: Uint8Array, cols: number, rows: number, fine: boolean): Place[] {
  const pc = costsOf(c, l), far = Math.max(1e-6, c.D[1]), out: Place[] = [], cw = fine ? 24 : 12;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const side = (dx: number): Float32Array[] => Array.from({ length: 17 }, (_, colour) => {
      const a = new Float32Array(PAIRS);
      for (let y = 0; y < 21; y++) for (let x = 0; x < 12; x++) {
        const i = (r * 21 + y) * l.w + k * cw + (fine ? 2 * x + dx : x);
        a[y * 12 + x] = colour === CLEAR ? (see[i] ? 0 : LEFT * far) : see[i] ? DRAWN * far : pc[i * 16 + colour];
      }
      return a;
    });
    out.push({ A: side(0), B: fine ? side(1) : null });
  }
  return out;
}
/** the places with the background `bg` as a colour of the picture: where it is, nothing is drawn. (An array: the background
 *  behind each of the layer's pixels) */
export function withHoles(places: Place[], bg: number | Uint8Array, see: Uint8Array, w: number, cols: number, fine: boolean): Place[] {
  const cw = fine ? 24 : 12;
  return places.map((p, n) => {
    const col = n % cols, row = (n - col) / cols;
    const side = (a: Float32Array[], dx: number): Float32Array[] => {
      const clear = new Float32Array(PAIRS);
      for (let y = 0; y < 21; y++) for (let x = 0; x < 12; x++) { const i = (row * 21 + y) * w + col * cw + (fine ? 2 * x + dx : x), q = y * 12 + x; clear[q] = see[i] ? 0 : a[typeof bg === 'number' ? bg : bg[i]][q]; }
      return [...a.slice(0, 16), clear];
    };
    return { A: side(p.A, 0), B: p.B && side(p.B, 1) };
  });
}

/* ---- the colours ---- */

/** A quick look at a place: what it costs drawn with the colours `shared` and `n` of its own, taken one after another,
 *  as if every layer's pixels were two wide. */
export function quick(p: Place, shared: readonly number[], n: number, cand: readonly number[], base: Float32Array): number {
  base.fill(Infinity);
  const { A, B } = p;
  for (const s of shared) { const a = A[s], b = B?.[s]; for (let q = 0; q < PAIRS; q++) { const v = b ? a[q] + b[q] : a[q]; if (v < base[q]) base[q] = v; } }
  let cost = 0;
  for (let q = 0; q < PAIRS; q++) cost += base[q];
  for (let k = 0; k < n; k++) {
    let best = -1, bc = cost;
    for (const s of cand) {
      const a = A[s], b = B?.[s];
      let sum = 0;
      for (let q = 0; q < PAIRS && sum < bc; q++) { const v = b ? a[q] + b[q] : a[q]; sum += v < base[q] ? v : base[q]; }
      if (sum < bc) { bc = sum; best = s; }
    }
    if (best < 0) break;
    cost = bc;
    const a = A[best], b = B?.[best];
    for (let q = 0; q < PAIRS; q++) { const v = b ? a[q] + b[q] : a[q]; if (v < base[q]) base[q] = v; }
  }
  return cost;
}

const NONE = new Float32Array(17);
const HA = new Float32Array(PAIRS), HB = new Float32Array(PAIRS), BASE = new Float32Array(PAIRS);
/** The colours of a place's own: one for each hires layer, then one for each multicolour layer, with the colours
 *  `shared` (CLEAR, and $d025 and $d026) there for them all. Each layer's in turn gets the colour that draws the place
 *  best with what the others have, until none gets better. `strange[c]`: what a colour costs besides, for being one the
 *  places around it do not have; `start`: the colours to go on from. */
export function own(p: Place, shared: readonly number[], hires: number, multi: number, cand: readonly number[], strange: ArrayLike<number> = NONE, start: readonly number[] | null = null): { own: number[]; cost: number } {
  const { A, B } = p, n = hires + multi, got = start ? [...start] : new Array<number>(n).fill(-1);
  // (the multicolour layers first: they draw most, and what they cannot is the hires ones')
  const order = [...Array(n).keys()].map(k => (k + hires) % n);
  let cost = Infinity;
  for (let round = 0; round < 5; round++) {
    let better = false;
    for (const k of order) {
      HA.fill(Infinity); HB.fill(Infinity);
      for (let j = 0; j < hires; j++) if (j !== k && got[j] >= 0) { const a = A[got[j]], b = B![got[j]]; for (let q = 0; q < PAIRS; q++) { if (a[q] < HA[q]) HA[q] = a[q]; if (b[q] < HB[q]) HB[q] = b[q]; } }
      const behind = [...shared, ...got.filter((v, j) => j >= hires && j !== k && v >= 0)];
      let best = got[k], bc = Infinity;
      if (k >= hires) {
        BASE.fill(Infinity);
        for (const s of behind) { const a = A[s], b = B?.[s]; for (let q = 0; q < PAIRS; q++) { const v = b ? Math.min(a[q], HA[q]) + Math.min(b[q], HB[q]) : a[q]; if (v < BASE[q]) BASE[q] = v; } }
        for (const s of cand) {
          const a = A[s], b = B?.[s];
          let sum = strange[s];
          for (let q = 0; q < PAIRS && sum < bc; q++) { const v = b ? Math.min(a[q], HA[q]) + Math.min(b[q], HB[q]) : a[q]; sum += v < BASE[q] ? v : BASE[q]; }
          if (sum < bc) { bc = sum; best = s; }
        }
      } else for (const s of cand) {
        const a = A[s], b = B![s];
        let sum = strange[s];
        for (let q = 0; q < PAIRS && sum < bc; q++) {
          const ha = a[q] < HA[q] ? a[q] : HA[q], hb = b[q] < HB[q] ? b[q] : HB[q];
          let v = Infinity;
          for (let m = 0; m < behind.length; m++) { const va = A[behind[m]][q], vb = B![behind[m]][q], t = (va < ha ? va : ha) + (vb < hb ? vb : hb); if (t < v) v = t; }
          sum += v;
        }
        if (sum < bc) { bc = sum; best = s; }
      }
      // (what the place costs with the colours it has now is what this layer's costs with its own)
      if (best !== got[k]) { got[k] = best; better = true; }
      cost = bc;
    }
    if (!better || n === 1) break;
  }
  return { own: got, cost };
}

/** the pairs of colours $d025 and $d026 can be */
export function pairsOf(allowed: readonly number[], mc1: number | null, mc2: number | null): [number, number][] {
  if (mc1 != null && mc2 != null) return [[mc1, mc2]];
  if (mc1 != null) return allowed.filter(c => c !== mc1).map(c => [mc1, c]);
  if (mc2 != null) return allowed.filter(c => c !== mc2).map(c => [c, mc2]);
  const out: [number, number][] = [];
  for (let i = 0; i < allowed.length; i++) for (let j = i + 1; j < allowed.length; j++) out.push([allowed[i], allowed[j]]);
  return out;
}
/** The pairs of rows under each other, each the way round that lets a colour the row above it has too be in the same
 *  register: it is there all the time then. */
export function inTurn(pairs: [number, number][]): void {
  for (let r = 1; r < pairs.length; r++) { const [a, b] = pairs[r], [p, q] = pairs[r - 1]; if (+(a === p) + +(b === q) < +(b === p) + +(a === q)) pairs[r] = [b, a]; }
}
/** how many of the pairs a quick look finds best are worked out in full */
export const PAIRS_TRIED = 6;
/** how much a colour costs that a place beside does not have, as a share of what the places cost; and how much better a
 *  row's own $d025 and $d026 have to be than the ones of the row above it */
const STRANGE = 0.04;
export const OTHER = 0.98;

/** The places' own colours again, each with those of the places around it known: where a colour the neighbours have is
 *  nearly as good it is taken, so that a figure drawn by several sprites keeps its colours from one to the next. `mc`:
 *  each row's shared colours; `joined`: whether a row goes on where the one above it ends (missing: all do). */
export function settled(places: Place[], got: number[][], mc: readonly (readonly [number, number])[], o: Pick<MatShape, 'cols' | 'rows' | 'hires' | 'multi'>, cand: readonly number[], mean: number, joined: (row: number) => boolean = () => true): number[][] {
  const { cols, rows, hires, multi } = o, out = got.map(g => [...g]), strange = new Float32Array(17);
  if (cols * rows < 2) return out;
  for (let round = 0; round < 3; round++) {
    let same = true;
    for (let i = 0; i < places.length; i++) {
      const col = i % cols, row = (i - col) / cols, near = [col ? i - 1 : -1, col < cols - 1 ? i + 1 : -1, row && joined(row) ? i - cols : -1, row < rows - 1 && joined(row + 1) ? i + cols : -1].filter(k => k >= 0);
      strange.fill(0);
      for (const c of cand) for (const k of near) if (!out[k].includes(c) && !(multi && mc[Math.floor(k / cols)].includes(c))) strange[c] += STRANGE * mean;
      const g = own(places[i], multi ? [CLEAR, ...mc[row]] : [CLEAR], hires, multi, cand, strange, out[i]).own;
      if (g.some((v, k) => v !== out[i][k])) { same = false; out[i] = g; }
    }
    if (same) break;
  }
  return out;
}

/** the colours of a mat: $d025 and $d026 of each row, each place's own */
interface Chosen { mc: [number, number][]; own: number[][]; cost: number }
function choose(c: Ctx, places: Place[], o: SpriteOptions, byRow: boolean): Chosen {
  const { cols, rows, hires, multi } = o, n = hires + multi, all = c.allowed;
  const shared = (m: readonly [number, number]) => [CLEAR, m[0], m[1]];
  /** a row's places worked out in full with the pair m */
  const row = (r: number, m: readonly [number, number]) => { const got = places.slice(r * cols, (r + 1) * cols).map(p => own(p, multi ? shared(m) : [CLEAR], hires, multi, all)); return { got, cost: got.reduce((a, g) => a + g.cost, 0) }; };
  const out: Chosen = { mc: [], own: [], cost: 0 };
  const put = (m: [number, number], w: { got: { own: number[] }[]; cost: number }) => { out.mc.push(m); out.own.push(...w.got.map(g => g.own)); out.cost += w.cost; };
  if (!multi) { for (let r = 0; r < rows; r++) put([0, 0], row(r, [0, 0])); return out; }
  const pairs = pairsOf(all, o.mc1, o.mc2), base = new Float32Array(PAIRS);
  // (looked[row][pair])
  const looked = Array.from({ length: rows }, (_, r) => pairs.map(m => { let s = 0; for (let k = 0; k < cols; k++) s += quick(places[r * cols + k], shared(m), n, all, base); return s; }));
  const best = (cost: readonly number[]) => [...cost.keys()].sort((a, b) => cost[a] - cost[b] || a - b).slice(0, PAIRS_TRIED);
  if (byRow) {
    for (let r = 0; r < rows; r++) {
      let least = Infinity, at = pairs[0], got = null as ReturnType<typeof row> | null;
      const above = r ? pairs.indexOf(out.mc[r - 1]) : -1, tries = best(looked[r]);
      if (above >= 0 && !tries.includes(above)) tries.push(above);
      for (const i of tries) { const w = row(r, pairs[i]), cost = w.cost * (i === above ? OTHER : 1); if (cost < least) { least = cost; got = w; at = pairs[i]; } }
      put(at, got!);
    }
    if (o.whole && o.mc1 == null && o.mc2 == null) inTurn(out.mc);
    return out;
  }
  let least = Infinity, at = pairs[0], got: ReturnType<typeof row>[] = [];
  for (const i of best(pairs.map((_, k) => looked.reduce((s, l) => s + l[k], 0)))) {
    const w = Array.from({ length: rows }, (_, r) => row(r, pairs[i])), cost = w.reduce((s, x) => s + x.cost, 0);
    if (cost < least) { least = cost; got = w; at = pairs[i]; }
  }
  got.forEach(w => put(at, w));
  return out;
}

/* ---- drawn with layers of both kinds ---- */

/** The picture drawn two pixels at a time: `wide[p]` which of the place's `V` the multicolour layers show there (0:
 *  nothing), `hi[i]` the hires layer that draws the pixel in front of it (1 the first; 0: none). V[0] is the background's
 *  colour, seen where nothing is drawn; `see` marks what is see-through. `high`: the lines a place has. */
function drawnInTwos(c: Ctx, l: Layer, see: Uint8Array, V: readonly number[][], H: readonly number[][], cols: number, holes: boolean, high: number): { wide: Uint8Array; hi: Uint8Array } {
  const { w, h, t } = l, { P, L, M, D } = c, far = Math.max(1e-6, D[1]), half = w / 2, wide = new Uint8Array(half * h), hi = new Uint8Array(w * h);
  const s = Math.min(1, Math.max(0, c.o.strength)), how = s > 0 ? c.o.dither : 'none', kern = KERNELS[how];
  const place = (x: number, y: number) => Math.floor(y / high) * cols + Math.floor(x / 24);
  const all = V.map((v, n) => [...v, ...H[n]]), sp = new Float32Array(3);
  if (how === 'none' || kern) {
    const e = kern ? new Float32Array(w * h * 3) : null, k10 = kern?.find(k => k[0] === 1 && k[1] === 0)?.[2] ?? 0;
    const t1 = new Float32Array(3), t2 = new Float32Array(3), q = new Float32Array(3);
    /** the pixel's light with the error handed to it, held back as `dithered` does, and more[] beside it */
    const aim = (i: number, set: number[], more: Float32Array | null, out: Float32Array) => {
      out[0] = t[i * 3]; out[1] = t[i * 3 + 1]; out[2] = t[i * 3 + 2];
      if (!e) return;
      let e0 = (e[i * 3] + (more ? more[0] * k10 : 0)) * s, e1 = (e[i * 3 + 1] + (more ? more[1] * k10 : 0)) * s, e2 = (e[i * 3 + 2] + (more ? more[2] * k10 : 0)) * s;
      const max = reachOf(c, set), lum = WR * e0 + WG * e1 + WB * e2, k = lum > max ? max / lum : lum < -max ? -max / lum : 1;
      const c0 = e0 - lum, c1 = e1 - lum, c2 = e2 - lum, m = c0 * c0 + c1 * c1 + c2 * c2, f = m > max * max ? max / Math.sqrt(m) : 1;
      e0 = lum * k + c0 * f; e1 = lum * k + c1 * f; e2 = lum * k + c2 * f;
      out[0] = clamp01(out[0] + e0); out[1] = clamp01(out[1] + e1); out[2] = clamp01(out[2] + e2);
    };
    /** what a pixel costs drawn with each of a place's V, then each of its H */
    const costs = (i: number, set: number[], at: Float32Array, out: Float64Array) => {
      if (see[i]) { for (let k = 0; k < set.length; k++) out[k] = k === 0 ? 0 : DRAWN * far; return; }
      c.space(at[0], at[1], at[2], sp, 0);
      for (let k = 0; k < set.length; k++) { const p = set[k] * 3, d0 = sp[0] - P[p], d1 = sp[1] - P[p + 1], d2 = sp[2] - P[p + 2]; out[k] = k === 0 && !holes ? LEFT * far : d0 * d0 + d1 * d1 + d2 * d2; }
    };
    const ca = new Float64Array(32), cb = new Float64Array(32);
    for (let y = 0; y < h; y++) {
      const rev = !!e && (y & 1) === 1;
      for (let j = 0; j < half; j++) {
        const pair = rev ? half - 1 - j : j, x1 = rev ? 2 * pair + 1 : 2 * pair, x2 = rev ? 2 * pair : 2 * pair + 1, i1 = y * w + x1, i2 = y * w + x2;
        if (see[i1] && see[i2]) continue;
        const at = place(x1, y), set = all[at], nv = V[at].length;
        aim(i1, set, null, t1); costs(i1, set, t1, ca);
        // (the best hires colour in front of the first pixel)
        let h1 = -1;
        for (let k = nv; k < set.length; k++) if (h1 < 0 || ca[k] < ca[h1]) h1 = k;
        let bv = 0, ba = 0, bb = 0, bc = Infinity, last = -1;
        for (let v = 0; v < nv; v++) {
          const a = h1 >= 0 && ca[h1] < ca[v] ? h1 : v;
          if (a !== last) {
            // (what the first is off by goes on to the second)
            for (let k = 0; k < 3; k++) q[k] = see[i1] ? 0 : t1[k] - L[set[a] * 3 + k];
            aim(i2, set, q, t2); costs(i2, set, t2, cb); last = a;
          }
          let b = v;
          for (let k = nv; k < set.length; k++) if (cb[k] < cb[b]) b = k;
          const cost = ca[a] + cb[b];
          if (cost < bc) { bc = cost; bv = v; ba = a; bb = b; }
        }
        // (nothing behind two hires pixels)
        wide[y * half + pair] = ba >= nv && bb >= nv ? 0 : bv;
        hi[i1] = ba >= nv ? ba - nv + 1 : 0; hi[i2] = bb >= nv ? bb - nv + 1 : 0;
        if (!e) continue;
        for (let one = 0; one < 2; one++) {
          const i = one ? i2 : i1, x = one ? x2 : x1, col = set[one ? bb : ba] * 3;
          if (see[i]) continue;
          if (one) { for (let k = 0; k < 3; k++) q[k] = see[i1] ? 0 : t1[k] - L[set[ba] * 3 + k]; aim(i2, set, q, t2); }
          const at2 = one ? t2 : t1, q0 = at2[0] - L[col], q1 = at2[1] - L[col + 1], q2 = at2[2] - L[col + 2];
          for (let k = 0; k < kern!.length; k++) {
            const xx = x + (rev ? -kern![k][0] : kern![k][0]), yy = y + kern![k][1];
            if (xx < 0 || xx >= w || yy >= h) continue;
            const g = (yy * w + xx) * 3, wt = kern![k][2];
            e[g] += q0 * wt; e[g + 1] += q1 * wt; e[g + 2] += q2 * wt;
          }
        }
      }
    }
    return { wide, hi };
  }
  /* An ordered dither: the two pixels together mix two of V as one wide pixel does, or each mixes, of one of V and the
   * hires colours, the two that come nearest it: whichever of these is the least off (with the grain counted, as
   * `dithered` counts it). */
  const thr = thresholdOf(how), at = new Float32Array(6);
  /** where on the way from colour a to colour b the light lies, in STEPS steps */
  const step = (r: number, g: number, b: number, a: number, k: number): number => {
    const pa = a * 3, pb = k * 3, x0 = L[pb] - L[pa], x1 = L[pb + 1] - L[pa + 1], x2 = L[pb + 2] - L[pa + 2], len = WR * x0 * x0 + WG * x1 * x1 + WB * x2 * x2;
    return len < 1e-9 ? 0 : Math.max(0, Math.min(STEPS, Math.round((STEPS * (WR * (r - L[pa]) * x0 + WG * (g - L[pa + 1]) * x1 + WB * (b - L[pa + 2]) * x2)) / len)));
  };
  const off = (o: number, a: number, b: number, q: number): number => { const m = ((a * 16 + b) * (STEPS + 1) + q) * 3, d0 = at[o] - M[m], d1 = at[o + 1] - M[m + 1], d2 = at[o + 2] - M[m + 2]; return d0 * d0 + d1 * d1 + d2 * d2; };
  const grain = (a: number, b: number, q: number): number => (q <= 0 || q >= STEPS ? 0 : GRAIN * (Math.abs(q / STEPS - 0.5) + 0.5) * D[a * 16 + b]);
  const take = (x: number, y: number, q: number): boolean => 0.5 + (thr(x, y) - 0.5) * s < q / STEPS;
  for (let y = 0; y < h; y++) for (let pair = 0; pair < half; pair++) {
    const i1 = y * w + 2 * pair, i2 = i1 + 1, s1 = see[i1] === 1, s2 = see[i2] === 1;
    if (s1 && s2) continue;
    const n = place(2 * pair, y), v = V[n], hs = H[n], o1 = i1 * 3, o2 = i2 * 3;
    c.space(t[o1], t[o1 + 1], t[o1 + 2], at, 0); c.space(t[o2], t[o2 + 1], t[o2 + 2], at, 3);
    /** what one of V alone costs a pixel */
    const plain = (k: number, clear: boolean, o: number) => (clear ? (k === 0 ? 0 : DRAWN * far) : k === 0 && !holes ? LEFT * far : off(o, v[k], v[k], 0));
    const mr = (t[o1] + t[o2]) / 2, mg = (t[o1 + 1] + t[o2 + 1]) / 2, mb = (t[o1 + 2] + t[o2 + 2]) / 2, edge = s1 || s2;
    let bc = Infinity, ba = 0, bb = 0, bq = 0, front = false;
    for (let a = 0; a < v.length; a++) {
      const one = plain(a, s1, 0) + plain(a, s2, 3);
      if (one < bc) { bc = one; ba = bb = a; bq = 0; }
      // (at the edge of what is see-through, and with the background no colour of the picture, nothing is mixed with it)
      if (edge || (a === 0 && !holes)) continue;
      for (let b = a + 1; b < v.length; b++) {
        const q = step(mr, mg, mb, v[a], v[b]);
        if (q <= 0 || q >= STEPS) continue;
        const cost = off(0, v[a], v[b], q) + off(3, v[a], v[b], q) + 2 * grain(v[a], v[b], q);
        if (cost < bc) { bc = cost; ba = a; bb = b; bq = q; }
      }
    }
    /** a pixel's best two of V's k and the hires colours: [cost, first, second, step], places in the list [k, ...hires] */
    const best = (k: number, clear: boolean, o: number, r: number, g: number, b: number): [number, number, number, number] => {
      let got: [number, number, number, number] = [plain(k, clear, o), 0, 0, 0];
      if (clear) return got;
      for (let i = 0; i < hs.length; i++) {
        const d = off(o, hs[i], hs[i], 0);
        if (d < got[0]) got = [d, i + 1, i + 1, 0];
        for (let j = -1; j < i; j++) {
          if (j < 0 && k === 0 && !holes) continue;
          const from = j < 0 ? v[k] : hs[j], q = step(r, g, b, from, hs[i]);
          if (q <= 0 || q >= STEPS) continue;
          const cost = off(o, from, hs[i], q) + grain(from, hs[i], q);
          if (cost < got[0]) got = [cost, j + 1, i + 1, q];
        }
      }
      return got;
    };
    let f1: [number, number, number, number] = [0, 0, 0, 0], f2 = f1, fk = 0;
    for (let k = 0; k < v.length; k++) {
      const x = best(k, s1, 0, t[o1], t[o1 + 1], t[o1 + 2]), z = best(k, s2, 3, t[o2], t[o2 + 1], t[o2 + 2]);
      if (x[0] + z[0] < bc - 1e-9) { bc = x[0] + z[0]; front = true; f1 = x; f2 = z; fk = k; }
    }
    if (!front) { wide[y * half + pair] = bq && take(pair, y, bq) ? bb : ba; continue; }
    const p1 = take(2 * pair, y, f1[3]) ? f1[2] : f1[1], p2 = take(2 * pair + 1, y, f2[3]) ? f2[2] : f2[1];
    hi[i1] = p1; hi[i2] = p2; wide[y * half + pair] = p1 && p2 ? 0 : fk;
  }
  return { wide, hi };
}

/** The layer drawn by sprites with the colours their places have: 64 bytes a sprite, in a mat's order, the 64th left
 *  alone. `V` and `H`: for each place the colours of the multicolour layers (the background's first, then the shared two,
 *  if any, then each layer's own) and of the hires ones; a place is a column of `high` lines, all 21 of a sprite's or fewer.
 *  (-1: a colour that is not to be had there; with layers of one kind) */
export function spritesDrawn(c: Ctx, l: Layer, see: Uint8Array, V: readonly number[][], H: readonly number[][], s: Pick<MatShape, 'cols' | 'rows' | 'hires' | 'multi'>, holes: boolean, high = 21): Uint8Array {
  const { cols, rows, hires, multi } = s, fine = hires > 0, w = cols * 24, h = rows * 21, lw = l.w, sprites = new Uint8Array((hires + multi) * rows * cols * 64);
  const bit = (layer: number, x: number, y: number, v: number) => {
    const col = Math.floor(x / 24), row = Math.floor(y / 21), sx = x - col * 24, at = ((layer * rows + row) * cols + col) * 64 + (y - row * 21) * 3 + (sx >> 3);
    sprites[at] |= layer < hires ? v << (7 - (sx & 7)) : v << (6 - (sx & 6));
  };
  /** a wide pixel of the multicolour layers: 1 $d025, 2 $d026, 3 on: the layers' own colours (0: nothing) */
  const multiAt = (v: number, x: number, y: number) => { if (v === 1) bit(hires, x, y, 1); else if (v === 2) bit(hires, x, y, 3); else if (v > 2) bit(hires + v - 3, x, y, 2); };
  if (fine && multi) {
    const d = drawnInTwos(c, l, see, V, H, cols, holes, high);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!(x & 1)) multiAt(d.wide[y * (w / 2) + (x >> 1)], x, y);
      const k = d.hi[y * w + x];
      if (k) bit(k - 1, x, y, 1);
    }
    return sprites;
  }
  // (a set of colours for each place, each with its number among them all, and one for what is see-through: a pixel that is
  // not drawn)
  const codes = V.map((v, i) => [...v, ...H[i]].map((colour, code) => ({ colour, code })).filter(k => k.colour >= 0 && (holes || k.code > 0))), lists = codes.map((k, i) => (k.length ? k.map(x => x.colour) : [V[i][0]])), sets: number[][] = [...lists, [V[0][0]]], of = new Int32Array(lw * h), pw = fine ? 24 : 12;
  for (let y = 0; y < h; y++) for (let x = 0; x < lw; x++) of[y * lw + x] = see[y * lw + x] ? lists.length : Math.floor(y / high) * cols + Math.floor(x / pw);
  const idx = dithered(c, l, sets, of);
  for (let y = 0; y < h; y++) for (let x = 0; x < lw; x++) {
    const i = y * lw + x, list = lists[of[i]];
    if (!list) continue;
    const k = codes[of[i]][list.indexOf(idx[i])]?.code ?? 0;
    if (k <= 0) continue;
    if (fine) bit(k - 1, x, y, 1); else multiAt(k, 2 * x, y);
  }
  return sprites;
}

/* ---- the conversion ---- */

/** What the picture is fitted to: the mat in hires pixels. Over the whole screen it lies freely, in steps of a pixel of the
 *  sprites, and is fitted to what is seen. */
export function matFrame(o: MatShape & Partial<Pick<SpriteOptions, 'size' | 'x' | 'y'>>): ConvFrame {
  const s = o.whole ? matShape(o) : o, f: ConvFrame = { w: s.cols * 24, h: s.rows * 21, left: 0, ax: s.wide ? 2 : 1, ay: s.tall ? 2 : 1, grid: [24, 21] };
  if (!s.whole) return f;
  const size = Math.min(MOVED_SIZES[1], Math.max(MOVED_SIZES[0], o.size || 1));
  return { ...f, free: { room: { x: 0, y: WHOLE_OVER, w: BORDERED.width, h: BORDERED.height }, size, x: Math.round(o.x ?? 0), y: Math.round(o.y ?? 0), step: s.hires ? 2 : 4 } };
}
/** Where a picture (its size) lies over the screen and its borders, with a mat over all of it: the part `area` of it over
 *  dx, dy, dw × dh of their pixels. */
export function wholePlace(img: { width: number; height: number }, o: SpriteOptions): ConvPlace { const p = placed(img, o.fit, o.area, matFrame(o)); return { ...p, dy: p.dy - WHOLE_OVER }; }
/** a move there that leaves some of the picture where it is seen */
export const wholeMoved = (img: { width: number; height: number }, o: SpriteOptions, to: { x: number; y: number }): { x: number; y: number } => stillSeen(wholePlace(img, { ...o, x: 0, y: 0 }), { x: 0, y: 0, w: BORDERED.width, h: BORDERED.height }, to);
const clearOf = (o: SpriteOptions): ConvClear => ({ key: o.clear, near: o.near });

/** The options as they are used: the shape one a C64 can show, and a pair of colours for each row only where it has the
 *  time for it. */
export function spriteOptions(opts: Partial<SpriteOptions>): SpriteOptions {
  const o = { ...SPRITE_DEFAULTS, ...opts }, s = matShape(o);
  return { ...o, ...s, whole: !!s.whole, byRow: o.byRow && s.multi > 0 && s.rows > 1 && (o.mc1 == null || o.mc2 == null) && matRowColours(s) };
}

/** A picture made the sprites of a mat. Options left out are SPRITE_DEFAULTS'. */
export function convertSprites(img: Rgba, opts: Partial<SpriteOptions> = {}): SpriteResult {
  const o = spriteOptions(opts), { cols, rows, hires, multi } = o, c = ctxOf(o), fine = hires > 0, w = cols * 24, h = rows * 21;
  const a = aimed(img, o, matFrame(o), true, clearOf(o)), S = a.g, n = w * h;
  /* the pixels the sprites draw with: hires ones, or two together */
  const lw = fine ? w : w / 2, l: Layer = { w: lw, h, t: fine ? S : new Float32Array(lw * h * 3) }, see = new Uint8Array(lw * h), cover = a.cover!;
  if (fine) for (let i = 0; i < n; i++) see[i] = cover[i] < 0.5 ? 1 : 0;
  else for (let i = 0; i < lw * h; i++) {
    const x = cover[2 * i], y = cover[2 * i + 1], both = x + y;
    see[i] = both < 1 ? 1 : 0;
    for (let k = 0; k < 3; k++) l.t[i * 3 + k] = both > 0 ? (S[6 * i + k] * x + S[6 * i + 3 + k] * y) / both : 0;
  }
  // (the rows of a mat over the whole screen that go on past what is seen)
  if (o.whole) for (let y = 0, ky = o.tall ? 2 : 1; y < h; y++) if (y * ky < WHOLE_OVER || y * ky >= WHOLE_OVER + BORDERED.height) see.fill(1, y * lw, (y + 1) * lw);
  const plain = placesOf(c, l, see, cols, rows, fine);
  /* the colours, with the background that lets the picture be drawn best */
  const free = o.bg == null && o.holes && !hasClear(a, w), most = free ? behind(c, l, see) : [];
  /** the ones that suit the screen around it: black for a picture with much black in it, and the one its edge has most of */
  const suit = free ? [...most.filter(k => k === 0), edgeColour(c, l, see) ?? 0] : [], bgs = free ? [...new Set([...most, ...suit])] : [o.bg != null ? o.bg & 15 : 0];
  const tried = bgs.map(bg => { const places = o.holes ? withHoles(plain, bg, see, lw, cols, fine) : plain; return { bg, places, got: choose(c, places, o, o.byRow) }; });
  const best = tried.reduce((a, b) => (b.got.cost < a.got.cost ? b : a)), done = drawnWith(best);
  for (const bg of suit) {
    if (bg === best.bg) break;
    const other = drawnWith(tried.find(t => t.bg === bg)!);
    if (other.diff <= done.diff * AS_GOOD) return other;
  }
  return done;

  /** the sprites with those colours */
  function drawnWith({ bg, places, got }: (typeof tried)[number]): SpriteResult {
    const { mc } = got, mine = settled(places, got.own, mc, o, c.allowed, got.cost / (cols * rows));
    const shape: MatShape = matShape(o), plan = o.whole ? wholePlan(fine, o.tall) : null;
    const V: number[][] = [], H: number[][] = [];
    if (!plan) mine.forEach((m, i) => { V.push([bg, ...(multi ? mc[Math.floor(i / cols)] : []), ...m.slice(hires)]); H.push(m.slice(0, hires)); });
    // (over the whole screen a row's colours are not all there from its first line: on every line those its sprites have)
    else for (let y = 0; y < h; y++) for (let col = 0; col < cols; col++) {
      const row = Math.floor(y / 21), one = (c: number[]) => (c.every(v => v === c[0]) ? c[0] : -1), ink = one(plan.ownOn(0, 0, col, row, y % 21).map(r => mine[r * cols + col][0])), two = (['mc1', 'mc2'] as const).map((k, n) => one(plan.pairOn(k, 0, col, row, y % 21).map(b => mc[b][n])));
      V.push(fine ? [bg] : [bg, ...two, ink]); H.push(fine ? [ink] : []);
    }
    const sprites = spritesDrawn(c, l, see, V, H, shape, o.holes, plan ? 1 : 21);
    mine.forEach((m, i) => { const col = i % cols, row = (i - col) / cols; m.forEach((v, layer) => { sprites[matSprite(shape, layer, row, col) * 64 + 63] = v | (layer < hires ? 0 : 0x80); }); });
    const mat: SpriteMat = { ...shape, sprites, mc: Uint8Array.from(mc.flat()), bg };

    /* how far off it is */
    const px = matPixels(mat), shown = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = (px[i] < 0 ? bg : px[i]) * 3; shown[i * 3] = c.L[k]; shown[i * 3 + 1] = c.L[k + 1]; shown[i * 3 + 2] = c.L[k + 2]; }
    // (past what is seen nothing is missed)
    const over = o.whole ? Float32Array.from(cover, (v, i) => { const y = Math.floor(i / w) * (o.tall ? 2 : 1); return y < WHOLE_OVER || y >= WHOLE_OVER + BORDERED.height ? 0 : v; }) : cover;
    return { mat, diff: seenDiff(c, S, shown, w, a.rect, over) };
  }
}

/** the backgrounds worth trying: the colours most of the pixels drawn are nearest, three at most */
function behind(c: Ctx, l: Layer, see: Uint8Array): number[] { const n = nearestCounts(c, l, see); return c.allowed.filter(k => n[k] > 0).sort((a, b) => n[b] - n[a] || a - b).slice(0, 3); }

/* ---- what a C64 shows ---- */

/** The mat as the VIC-II draws it: the colour of each of its 24 × `cols` by 21 × `rows` pixels, -1 where no sprite
 *  draws. `only`: that layer alone (0 the front one). */
export function matPixels(m: SpriteMat, only: number | null = null): Int8Array {
  const w = m.cols * 24, h = m.rows * 21, out = new Int8Array(w * h).fill(-1), layers = m.hires + m.multi, plan = m.whole ? wholePlan(m.hires > 0, m.tall) : null;
  // (from the back: a sprite of a lower number is in front)
  for (let layer = layers - 1; layer >= 0; layer--) {
    if (only != null && layer !== only) continue;
    for (let row = 0; row < m.rows; row++) for (let col = 0; col < m.cols; col++) {
      const n = matSprite(m, layer, row, col), at = n * 64;
      for (let y = 0; y < 21; y++) {
        // (the rows whose colours are there on this line)
        const line = plan ? plan.zones[0].lines[row] + y * (m.tall ? 2 : 1) : 0, r = plan ? plan.ownAt(0, 0, col, line) : row, r1 = plan ? plan.pairAt('mc1', 0, col, line) : row, r2 = plan ? plan.pairAt('mc2', 0, col, line) : row;
        const mine = r === row ? matOwn(m, n) : matOwn(m, matSprite(m, layer, r, col));
        for (let x = 0; x < 24; x++) {
          const b = m.sprites[at + y * 3 + (x >> 3)];
          let v = -1;
          if (layer < m.hires) { if ((b >> (7 - (x & 7))) & 1) v = mine; }
          else { const k = (b >> (6 - (x & 6))) & 3; if (k) v = k === 1 ? m.mc[r1 * 2] : k === 3 ? m.mc[r2 * 2 + 1] : mine; }
          if (v >= 0) out[(row * 21 + y) * w + col * 24 + x] = v;
        }
      }
    }
  }
  return out;
}

/** The mat as a picture of the screen's pixels (an expanded one's twice as wide or high; one over the whole screen as much
 *  as is seen of it): see-through where no sprite draws, or with `behind` the background there. */
export function matRgba(m: SpriteMat, palette: ConvPalette = 'pepto', only: number | null = null, behindToo = true): Rgba {
  const px = matPixels(m, only), kx = m.wide ? 2 : 1, ky = m.tall ? 2 : 1, w = m.cols * 24, { width, height } = matSize(m), rgb = CONV_PALETTES[palette].rgb, data = new Uint8ClampedArray(width * height * 4), over = m.whole ? WHOLE_OVER : 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const v = px[Math.floor((y + over) / ky) * w + Math.floor(x / kx)], o = (y * width + x) * 4;
    if (v < 0 && !behindToo) continue;
    const c = rgb[v < 0 ? m.bg : v];
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  }
  return { width, height, data };
}

/** a picture fitted and adjusted, `kx` × `ky` of the screen's pixels each of its own, see-through where it is; `from`,
 *  `lines`: those of its lines */
export function aimRgba(a: Aimed, w: number, h: number, kx: number, ky: number, from = 0, lines = h * ky): Rgba {
  const width = w * kx, height = lines, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = Math.floor((y + from) / ky) * w + Math.floor(x / kx), o = (y * width + x) * 4;
    for (let k = 0; k < 3; k++) data[o + k] = Math.round(a.g[i * 3 + k] * 255);
    data[o + 3] = a.cover && a.cover[i] < 0.5 ? 0 : 255;
  }
  return { width, height, data };
}
/** The picture the sprites are made after: the part marked, fitted to the mat and adjusted, before any of the C64's
 *  limits; see-through where nothing is to be drawn. */
export function spriteAim(img: Rgba, opts: Partial<SpriteOptions> = {}): Rgba {
  const o = spriteOptions(opts);
  return aimRgba(aimed(img, o, matFrame(o), false, clearOf(o)), o.cols * 24, o.rows * 21, o.wide ? 2 : 1, o.tall ? 2 : 1, ...(o.whole ? [WHOLE_OVER, BORDERED.height] as const : []));
}

/** how many of the mat's sprites draw nothing */
export const matEmpty = (m: SpriteMat): number => { let n = 0; for (let i = 0; i < m.sprites.length; i += 64) if (m.sprites.subarray(i, i + 63).every(v => v === 0)) n++; return n; };
