/* =====================================================================
 * The C64's limits, cell by cell (spec 10.12): which colours a cell can have, which of those drawn it gets when they are more
 * than there is room for, and its bytes.
 *
 *   hires bitmap   8 × 8 pixels      two colours
 *   multicolour    4 × 8 (two wide)  the background and three
 *   interlace      the same, of both pictures together
 *   FLI            a line of 4 × 8   the background, one that all of the cell has (colour RAM), and two of the line's own
 *   AFLI           a line of 8 × 8   two
 *   characters     8 × 8             the background and one; multicolour: two more that the whole screen shares, and its own one
 *                                    of the first eight; extended: one of four backgrounds and one
 *   a sprite       24 × 21, 12 × 21  one; multicolour: two more that the sprites share
 *
 * When more are drawn, those are taken that the cell is drawn nearest with: each pixel in the colour that is most like its
 * own (Oklab, as picture-convert.ts measures it). So nothing that was drawn is lost, and what a C64 shows is as near as it
 * can be. With weights, some pixels count more than others: that is how a stroke's own pixels win over the cell's, or the
 * other way round (`PaintRule` in compile.ts).
 *
 * `hint`: bytes that are to be kept where they still say the same: the file that was opened, or the frame before.
 * ===================================================================== */
import { CONV_BASE, CONV_MODES, ctxOf, type ConvMode, type ConvPalette, type ConvPicture } from '../c64/picture-convert';
import type { CharMode, CharPicture } from '../c64/picture-chars';
import { CHAR_MODES } from '../c64/picture-chars';
import { NONE } from './doc';

const far = new Map<ConvPalette, Float32Array>();
/** how far the colours of a palette are from each other: at [a * 16 + b], squared */
export function colourDistances(p: ConvPalette): Float32Array {
  let d = far.get(p);
  if (!d) { d = ctxOf({ ...CONV_BASE, palette: p }).D; if (far.size > 60) far.clear(); far.set(p, d); }
  return d;
}
/** how many of the bits of a number below 65536 are set */
export const POP = (() => { const t = new Uint8Array(65536); for (let i = 1; i < t.length; i++) t[i] = t[i >> 1] + (i & 1); return t; })();
/** the numbers of the bits that are set */
export const bitsOf = (m: number): number[] => { const out: number[] = []; for (let c = 0; c < 16; c++) if ((m >> c) & 1) out.push(c); return out; };
const lowest = (m: number): number => 31 - Math.clz32(m & -m);

/** The `n` colours that draw best what there is (`count`: how much of each), beside the ones in `fixed`, which are there
 *  anyway. `need`: the colours asked for that are not fixed; `among`: those that can be had. Masks of colours. */
export function bestColours(count: ArrayLike<number>, need: number, fixed: number, n: number, D: Float32Array, among = 0xffff): { set: number; cost: number } {
  const ask = bitsOf(need), cand = bitsOf((need & ~among ? among : need) & ~fixed), m = ask.length, base = new Float64Array(m), cost = (k: number, j: number) => count[ask[j]] * D[ask[j] * 16 + k];
  for (let j = 0; j < m; j++) { let b = Infinity; for (let k = 0; k < 16; k++) if ((fixed >> k) & 1) b = Math.min(b, cost(k, j)); base[j] = b; }
  if (cand.length <= n) { const set = cand.reduce((s, c) => s | (1 << c), 0); let sum = 0; for (let j = 0; j < m; j++) { let b = base[j]; for (const k of cand) b = Math.min(b, cost(k, j)); sum += b; } return { set, cost: sum }; }
  const rows = cand.map((k) => { const r = new Float64Array(m); for (let j = 0; j < m; j++) r[j] = cost(k, j); return r; });
  let set = 0, least = Infinity;
  const go = (from: number, left: number, at: Float64Array, chosen: number): void => {
    if (!left) { let s = 0; for (let j = 0; j < m; j++) s += at[j]; if (s < least) { least = s; set = chosen; } return; }
    for (let i = from; i <= cand.length - left; i++) {
      const r = rows[i], next = new Float64Array(m);
      for (let j = 0; j < m; j++) next[j] = r[j] < at[j] ? r[j] : at[j];
      go(i + 1, left - 1, next, chosen | (1 << cand[i]));
    }
  };
  go(0, n, base, 0);
  return { set, cost: least };
}
/** The colours of `set` put in `n` places: one that `was` in a place stays there. What is not used keeps what was there. */
function places(set: number, n: number, was: readonly number[] | null, rest = 0): number[] {
  const out = new Array<number>(n).fill(-1);
  let left = set;
  if (was) for (let i = 0; i < n; i++) if ((left >> was[i]) & 1) { out[i] = was[i]; left &= ~(1 << was[i]); }
  for (let i = 0; i < n; i++) if (out[i] < 0 && left) { out[i] = lowest(left); left &= left - 1; }
  for (let i = 0; i < n; i++) if (out[i] < 0) out[i] = was ? was[i] : rest;
  return out;
}
/** the place among `set` of the colour that is most like `c` */
function nearest(c: number, set: ArrayLike<number>, D: Float32Array): number {
  let b = 0;
  for (let i = 0; i < set.length; i++) { if (set[i] === c) return i; if (D[c * 16 + set[i]] < D[c * 16 + set[b]]) b = i; }
  return b;
}
/** how much a pixel counts: its place among the layer's, and which of the two pictures it is in */
export type Weight = (i: number, field: 0 | 1) => number;

// ---- bitmaps ------------------------------------------------------------------------------------------------------
/** the first lines of a cell in the FLI modes that have colours of their own: all, but in the last row line 197 and the three
 *  after it have the same */
const LINES = [0, 1, 2, 3, 4, 5, 6, 7], LAST = [0, 1, 2, 3, 4];

/** A picture's pixels as a layer has them: what its bits say, NONE where the background is seen and where the mode draws
 *  nothing. */
export function pictureCel(p: ConvPicture): { px: Uint8Array; px2?: Uint8Array } {
  const { wide, bug } = CONV_MODES[p.mode], w = wide ? 160 : 320, first = bug ? 3 : 0;
  const field = (bitmap: Uint8Array, screens: Uint8Array[]): Uint8Array => {
    const out = new Uint8Array(w * 200).fill(NONE);
    for (let y = 0; y < 200; y++) for (let cx = first; cx < 40; cx++) {
      const cell = (y >> 3) * 40 + cx, b = bitmap[cell * 8 + (y & 7)], s = screens[screens.length === 8 ? (y > 196 ? 4 : y & 7) : 0][cell];
      if (wide) for (let x = 0; x < 4; x++) { const v = (b >> (6 - 2 * x)) & 3; if (v) out[y * w + cx * 4 + x] = v === 1 ? s >> 4 : v === 2 ? s & 15 : p.color[cell] & 15; }
      else for (let x = 0; x < 8; x++) out[y * w + cx * 8 + x] = (b >> (7 - x)) & 1 ? s >> 4 : s & 15;
    }
    return out;
  };
  return { px: field(p.bitmap, p.screens), ...(p.bitmap2 && p.screens2 ? { px2: field(p.bitmap2, p.screens2) } : {}) };
}
export interface PictureHint { p: ConvPicture; px: Uint8Array; px2?: Uint8Array }

export class PictureCells {
  readonly wide: boolean; readonly first: number; readonly lines: boolean; readonly w: number; readonly cw: number;
  /** the colours of the cell that was solved, in the order its bits name them: one set, or one for each line (the second
   *  picture's after the first's) */
  sets: number[][] = [];
  /** how many more colours it was asked for than it has room for (of its worst line) */
  over = 0;
  private count = new Float64Array(16);
  private rows = Array.from({ length: 16 }, () => new Float64Array(16));
  private need = new Int32Array(16);
  constructor(readonly mode: ConvMode, readonly bg: number, readonly bgs: Uint8Array | null, readonly D: Float32Array, readonly hint: PictureHint | null = null) {
    const m = CONV_MODES[mode];
    this.wide = m.wide; this.first = m.bug ? 3 : 0; this.lines = mode === 'fli' || mode === 'ifli' || mode === 'afli'; this.w = m.wide ? 160 : 320; this.cw = m.wide ? 4 : 8;
  }
  back(y: number): number { return this.bgs ? this.bgs[y > 196 ? 196 : y] & 15 : this.bg; }
  /** the set a line of the cell has */
  setAt(field: 0 | 1, y: number): number[] { return this.sets.length === 1 ? this.sets[0] : this.sets[field * 8 + (y & 7)]; }
  /** the colour `c` is shown in there */
  shown(field: 0 | 1, y: number, c: number): number { const s = this.setAt(field, y); return s[nearest(c, s, this.D)]; }
  private was(cell: number, field: 0 | 1, line: number): number[] | null {
    const p = this.hint?.p;
    if (!p) return null;
    const s = (field ? p.screens2 ?? p.screens : p.screens)[this.lines ? line : 0][cell];
    return this.wide ? [s >> 4, s & 15, p.color[cell] & 15] : [s & 15, s >> 4];
  }

  solve(cell: number, px: Uint8Array, px2: Uint8Array | undefined, weight?: Weight): void {
    const { cw, w, wide, D } = this, cx = cell % 40, cy = (cell - cx) / 40, fields = px2 ? 2 : 1, at = cy * 8 * w + cx * cw;
    this.over = 0;
    if (!this.lines) {
      const { count, bg } = this;
      count.fill(0);
      let need = 0;
      for (let f = 0; f < fields; f++) { const p = f ? px2! : px; for (let y = 0; y < 8; y++) for (let x = 0; x < cw; x++) { const i = at + y * w + x, c = p[i] === NONE ? bg : p[i]; count[c] += weight ? weight(i, f as 0 | 1) : 1; need |= 1 << c; } }
      const fixed = wide ? 1 << bg : 0, n = wide ? 3 : 2, was = this.was(cell, 0, 0);
      need &= ~fixed;
      if (POP[need] > n) { this.over = POP[need] - n; need = bestColours(count, need, fixed, n, D).set; }
      if (wide) { this.sets = [[bg, ...places(need, 3, was)]]; return; }
      if (was) { this.sets = [places(need, 2, was)]; return; }
      // (bits that are not set: the paper, when the cell has it, or what there is most of. Sprites behind the picture are seen there)
      let lo = lowest(need);
      if ((need >> bg) & 1) lo = bg; else for (const c of bitsOf(need)) if (count[c] > count[lo]) lo = c;
      const hi = need & ~(1 << lo);
      this.sets = [[lo, hi ? lowest(hi) : lo]];
      return;
    }
    /* the FLI modes: what each line asks for */
    const own = cy === 24 ? LAST : LINES, { rows, need } = this, all: number[] = [];
    for (let f = 0; f < fields; f++) for (const y of own) {
      const k = f * 8 + y, count = rows[k], p = f ? px2! : px, last = cy === 24 && y === 4 ? 7 : y, bg = this.back(cy * 8 + y);
      count.fill(0);
      let m = 0;
      for (let l = y; l <= last; l++) for (let x = 0; x < cw; x++) { const i = at + l * w + x, c = p[i] === NONE ? bg : p[i]; count[c] += weight ? weight(i, f as 0 | 1) : 1; m |= 1 << c; }
      need[k] = wide ? m & ~(1 << bg) : m;
      all.push(k);
    }
    const sets = new Array<number[]>(fields * 8), put = (k: number, set: number[]) => { sets[k] = set; if (cy === 24 && (k & 7) === 4) sets[k + 1] = sets[k + 2] = sets[k + 3] = set; };
    if (!wide) {
      for (const k of all) {
        let m = need[k];
        const count = rows[k], bg = this.bg, was = this.was(cell, 0, k);
        if (POP[m] > 2) { this.over = Math.max(this.over, POP[m] - 2); m = bestColours(count, m, 0, 2, D).set; }
        if (was) { put(k, places(m, 2, was)); continue; }
        const lo = (m >> bg) & 1 ? bg : lowest(m), hi = m & ~(1 << lo);
        put(k, [lo, hi ? lowest(hi) : lo]);
      }
      this.sets = sets;
      return;
    }
    /* colour RAM: the one all the lines fit with; else the one they are drawn best with */
    const was = this.was(cell, 0, 0), asked = all.reduce((m, k) => m | need[k], 0);
    let ram = -1;
    const fits = (r: number) => all.every(k => POP[need[k] & ~(1 << r)] <= 2);
    if (was && fits(was[2])) ram = was[2];
    else if (fits(0) && !was) ram = all.every(k => POP[need[k]] <= 2) ? 0 : -1;
    const tries = bitsOf(asked).sort((a, b) => all.filter(k => (need[k] >> b) & 1).length - all.filter(k => (need[k] >> a) & 1).length || a - b);
    if (ram < 0) ram = tries.find(fits) ?? -1;
    if (ram < 0) {
      let least = Infinity;
      for (const r of tries) {
        let sum = 0;
        for (const k of all) { const bg = this.back(cy * 8 + (k & 7)); sum += bestColours(rows[k], need[k] & ~(1 << r), (1 << bg) | (1 << r), 2, D).cost; if (sum >= least) break; }
        if (sum < least) { least = sum; ram = r; }
      }
    }
    for (const k of all) {
      const bg = this.back(cy * 8 + (k & 7)), w2 = this.was(cell, (k >> 3) as 0 | 1, k & 7);
      let m = need[k] & ~(1 << ram);
      if (POP[m] > 2) { this.over = Math.max(this.over, POP[m] - 2); m = bestColours(rows[k], m, (1 << bg) | (1 << ram), 2, D).set; }
      put(k, [bg, ...places(m, 2, w2 && [w2[0], w2[1]]), ram]);
    }
    this.sets = sets;
  }
}

/** What a picture's layers make as a C64 has it. */
export interface PictureFit {
  picture: ConvPicture;
  /** 1 where what is shown is not what was drawn, of each of the two pictures; null: nowhere */
  off: Uint8Array | null; off2: Uint8Array | null;
  /** for each cell how many colours it has too many; UNSEEN: it is drawn in and the mode draws nothing there */
  over: Uint8Array;
}
export const UNSEEN = 255;

/** `prev`: a picture made with the same settings, and of what: a cell that is drawn the same is not worked out again */
export function fitPicture(mode: ConvMode, flat: { px: Uint8Array; px2?: Uint8Array }, bg: number, bgs: Uint8Array | null, D: Float32Array, hint: PictureHint | null = null, prev: { flat: { px: Uint8Array; px2?: Uint8Array }; fit: PictureFit } | null = null): PictureFit {
  const h = hint && hint.p.mode === mode ? hint : null, hp = h?.p, s = new PictureCells(mode, bg, bgs, D, h), { wide, first, lines, w, cw } = s, two = CONV_MODES[mode].frames === 2, n8 = lines ? 8 : 1;
  const px = flat.px, px2 = two ? flat.px2 ?? flat.px : undefined, screens = () => Array.from({ length: n8 }, () => new Uint8Array(1000));
  const p: ConvPicture = { mode, bitmap: new Uint8Array(8000), screens: screens(), color: new Uint8Array(1000), bg, ...(bgs && lines && wide ? { bgs } : {}), ...(two ? { bitmap2: new Uint8Array(8000), screens2: screens() } : {}) };
  const over = new Uint8Array(1000), code = new Uint8Array(16), off: (Uint8Array | null)[] = [null, null];
  const mark = (f: number, i: number) => { (off[f] ??= new Uint8Array(px.length))[i] = 1; };
  const was = prev?.fit.picture, offs = prev ? [prev.fit.off, prev.fit.off2] : [];
  for (let cell = 0; cell < 1000; cell++) {
    const cx = cell % 40, cy = (cell - cx) / 40, at = cy * 8 * w + cx * cw;
    let kept = !!was;
    for (let f = 0; f < (two ? 2 : 1) && kept; f++) {
      const a = f ? px2! : px, b = f ? prev!.flat.px2 ?? prev!.flat.px : prev!.flat.px;
      if (a !== b) for (let y = 0; y < 8 && kept; y++) for (let i = at + y * w, n = i + cw; i < n; i++) if (a[i] !== b[i]) { kept = false; break; }
    }
    if (kept) {
      for (let y = 0; y < 8; y++) { p.bitmap[cell * 8 + y] = was!.bitmap[cell * 8 + y]; if (two) p.bitmap2![cell * 8 + y] = was!.bitmap2![cell * 8 + y]; }
      for (let k = 0; k < n8; k++) { p.screens[k][cell] = was!.screens[k][cell]; if (two) p.screens2![k][cell] = was!.screens2![k][cell]; }
      p.color[cell] = was!.color[cell];
      over[cell] = prev!.fit.over[cell];
      for (let f = 0; f < (two ? 2 : 1); f++) { const o = offs[f]; if (o) for (let y = 0; y < 8; y++) for (let i = at + y * w, n = i + cw; i < n; i++) if (o[i]) mark(f, i); }
      continue;
    }
    let same = !!h;
    for (let f = 0; f < (two ? 2 : 1) && same; f++) {
      const a = f ? px2! : px, b = f ? h!.px2 ?? h!.px : h!.px;
      if (a !== b) for (let y = 0; y < 8 && same; y++) for (let x = 0; x < cw; x++) if (a[at + y * w + x] !== b[at + y * w + x]) { same = false; break; }
    }
    if (same) {
      for (let y = 0; y < 8; y++) { p.bitmap[cell * 8 + y] = hp!.bitmap[cell * 8 + y]; if (two) p.bitmap2![cell * 8 + y] = (hp!.bitmap2 ?? hp!.bitmap)[cell * 8 + y]; }
      for (let k = 0; k < n8; k++) { p.screens[k][cell] = hp!.screens[k][cell]; if (two) p.screens2![k][cell] = (hp!.screens2 ?? hp!.screens)[k][cell]; }
      p.color[cell] = hp!.color[cell];
      continue;
    }
    if (cx < first) {
      for (let f = 0; f < (two ? 2 : 1); f++) { const a = f ? px2! : px; for (let y = 0; y < 8; y++) for (let x = 0; x < cw; x++) if (a[at + y * w + x] !== NONE) { mark(f, at + y * w + x); over[cell] = UNSEEN; } }
      continue;
    }
    s.solve(cell, px, px2);
    over[cell] = s.over;
    for (let f = 0; f < (two ? 2 : 1); f++) {
      const a = f ? px2! : px, map = f ? p.bitmap2! : p.bitmap, scr = f ? p.screens2! : p.screens;
      let set = s.setAt(f as 0 | 1, 0), known = 0;
      for (let y = 0; y < 8; y++) {
        const back = s.back(cy * 8 + y);
        if (lines) { const t = s.setAt(f as 0 | 1, y); if (t !== set) { set = t; known = 0; } }
        let b = 0;
        for (let x = 0; x < cw; x++) {
          const i = at + y * w + x, v = a[i], c = v === NONE ? back : v;
          if (!((known >> c) & 1)) { code[c] = nearest(c, set, D); known |= 1 << c; }
          const k = code[c];
          if (v !== NONE && set[k] !== c) mark(f, i);
          b |= wide ? k << (6 - 2 * x) : k << (7 - x);
        }
        map[cell * 8 + y] = b;
        if (lines || y === 0) scr[lines ? y : 0][cell] = wide ? (set[1] << 4) | set[2] : (set[1] << 4) | set[0];
      }
      if (wide) p.color[cell] = set[3];
    }
  }
  return { picture: p, off: off[0], off2: off[1], over };
}

// ---- characters ---------------------------------------------------------------------------------------------------
/** a picture of characters' pixels as a layer has them: NONE where the background ($d021) is seen */
export function charsCel(p: CharPicture): Uint8Array {
  const w = p.cols * 8, out = new Uint8Array(w * p.rows * 8).fill(NONE);
  for (let n = 0; n < p.screen.length; n++) {
    const cx = n % p.cols, cy = (n - cx) / p.cols, code = p.screen[n], at = (p.mode === 'ecm' ? code & 63 : code) * 8, which = p.mode === 'ecm' ? code >> 6 : 0, col = p.color[n] & 15, multi = p.mode === 'multi' && (col & 8) !== 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const b = p.chars[at + y];
      let v: number;
      if (multi) { const k = (b >> (6 - (x & 6))) & 3; v = k === 3 ? col & 7 : k ? p.bgs[k] & 15 : NONE; } else v = (b >> (7 - x)) & 1 ? col : which ? p.bgs[which] & 15 : NONE;
      out[(cy * 8 + y) * w + cx * 8 + x] = v;
    }
  }
  return out;
}
/** a character cell solved: how it is drawn (`multi`: in pixels two wide), its background and its own colour */
export interface CharCell { multi: boolean; which: number; own: number; over: number }
export class CharCells {
  private count = new Float64Array(16);
  constructor(readonly mode: CharMode, readonly bgs: readonly number[], readonly D: Float32Array) {}
  /** the cell whose first pixel is `at` in rows of `w`. `was`: what it had, kept where it does as well */
  solve(px: Uint8Array, at: number, w: number, was: { multi: boolean; which: number; own: number } | null, weight?: Weight): CharCell {
    const { count, D, mode } = this, bg = this.bgs[0];
    count.fill(0);
    let need = 0, pairs = true;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = at + y * w + x, v = px[i], c = v === NONE ? bg : v; count[c] += weight ? weight(i, 0) : 1; need |= 1 << c; if ((x & 1) && v !== px[i - 1] && (v === NONE ? bg : v) !== (px[i - 1] === NONE ? bg : px[i - 1])) pairs = false; }
    const own = (left: number, d: number) => (left ? lowest(left) : d);
    if (mode === 'hires') {
      const left = need & ~(1 << bg);
      if (POP[left] < 2) return { multi: false, which: 0, own: own(left, was?.own ?? 1), over: 0 };
      return { multi: false, which: 0, own: lowest(bestColours(count, left, 1 << bg, 1, D).set), over: POP[left] - 1 };
    }
    if (mode === 'ecm') {
      const order = was ? [was.which, ...[0, 1, 2, 3].filter(k => k !== was.which)] : [0, 1, 2, 3], fit = order.find(k => POP[need & ~(1 << this.bgs[k])] < 2);
      if (fit != null) return { multi: false, which: fit, own: own(need & ~(1 << this.bgs[fit]), was?.own ?? 1), over: 0 };
      let best: CharCell | null = null, least = Infinity;
      for (const k of order) { const r = bestColours(count, need & ~(1 << this.bgs[k]), 1 << this.bgs[k], 1, D); if (r.cost < least) { least = r.cost; best = { multi: false, which: k, own: lowest(r.set), over: POP[need & ~(1 << this.bgs[k])] - 1 }; } }
      return best!;
    }
    /* multicolour: a cell of pixels two wide with the three the screen shares, or a hires one with the background alone */
    const shared = (1 << bg) | (1 << this.bgs[1]) | (1 << this.bgs[2]), fine = need & ~(1 << bg), wide = need & ~shared, low = (m: number) => !(m & 0xff00);
    const fits = { fine: POP[fine] < 2 && low(fine), wide: pairs && POP[wide] < 2 && low(wide) };
    if (fits.wide && !(was && !was.multi && fits.fine)) return { multi: true, which: 0, own: own(wide, was && was.multi ? was.own : 0), over: 0 };
    if (fits.fine) return { multi: false, which: 0, own: own(fine, was && !was.multi ? was.own : 1), over: 0 };
    const f = bestColours(count, fine, 1 << bg, 1, D, 0xff);
    /* (each pair in one colour: what its two pixels cost in it) */
    let least = Infinity, mine = 0;
    for (let c = 0; c < 8; c++) { let sum = 0; for (let y = 0; y < 8 && sum < least; y++) for (let x = 0; x < 8; x += 2) sum += this.pair(px, at + y * w + x, c, weight).cost; if (sum < least) { least = sum; mine = c; } }
    const over = Math.max(1, Math.min(POP[fine], POP[wide]) - 1);
    return f.cost < least ? { multi: false, which: 0, own: lowest(f.set), over } : { multi: true, which: 0, own: mine, over };
  }
  /** the bits of a pixel two wide at `i`, when the cell's own colour is `own`, and what it costs */
  pair(px: Uint8Array, i: number, own: number, weight?: Weight): { k: number; cost: number } {
    const { D, bgs } = this, a = px[i] === NONE ? bgs[0] : px[i], b = px[i + 1] === NONE ? bgs[0] : px[i + 1], wa = weight ? weight(i, 0) : 1, wb = weight ? weight(i + 1, 0) : 1;
    let k = 0, cost = Infinity;
    for (let q = 0; q < 4; q++) { const c = q === 3 ? own : bgs[q], v = wa * D[a * 16 + c] + wb * D[b * 16 + c]; if (v < cost) { cost = v; k = q; } }
    return { k, cost };
  }
  /** the colour a pixel is shown in, in a cell that was solved */
  shown(px: Uint8Array, i: number, s: CharCell, weight?: Weight): number {
    if (s.multi) { const e = i & ~1, { k } = this.pair(px, e, s.own, weight); return k === 3 ? s.own : this.bgs[k]; }
    const c = px[i] === NONE ? this.bgs[0] : px[i], bg = this.bgs[s.which];
    return this.D[c * 16 + bg] <= this.D[c * 16 + s.own] ? bg : s.own;
  }
  /** its eight bytes */
  bytes(px: Uint8Array, at: number, w: number, s: CharCell, out: Uint8Array): void {
    for (let y = 0; y < 8; y++) {
      let b = 0;
      if (s.multi) for (let x = 0; x < 8; x += 2) b |= this.pair(px, at + y * w + x, s.own).k << (6 - x);
      else for (let x = 0; x < 8; x++) { const v = px[at + y * w + x], c = v === NONE ? this.bgs[0] : v, bg = this.bgs[s.which]; if (this.D[c * 16 + bg] > this.D[c * 16 + s.own]) b |= 0x80 >> x; }
      out[y] = b;
    }
  }
}
export interface CharsHint { p: CharPicture; px: Uint8Array }
/** What a screen of characters' layers make. */
export interface CharsFit {
  chars: CharPicture;
  off: Uint8Array | null;
  /** for each cell how many colours it has too many; NO_CHAR: there is no character left for it */
  over: Uint8Array;
  /** how many different characters it needs, and how many there are */
  used: number; max: number;
  /** how each cell was solved, and its eight bytes, for the next time */
  cells: (CharCell | null)[]; raw: Uint8Array;
}
export const NO_CHAR = 254;
const ONES = POP;

/** More characters than there are of four backgrounds (ECM): a cell whose two colours are both backgrounds can be drawn either
 *  way round, and one in a background's colour alone as the empty character. Each is drawn as one that is there already, or as
 *  the one most of them can be. */
function eitherWay(px: Uint8Array, w: number, cols: number, bgs: readonly number[], o: { bytes: Uint8Array; screen: Uint8Array; color: Uint8Array; stay: Uint8Array; cells: (CharCell | null)[]; over: Uint8Array }, max: number): void {
  const n = o.screen.length, text = (b: Uint8Array, at: number) => { let k = ''; for (let y = 0; y < 8; y++) k += String.fromCharCode(b[at + y]); return k; }, keys = Array.from({ length: n }, (_, c) => text(o.bytes, c * 8));
  if (new Set(keys).size <= max) return;
  const have = new Set<string>(), could = new Map<string, number>(), ways: { which: number; own: number; key: string }[][] = [];
  for (let c = 0; c < n; c++) {
    const at = Math.floor(c / cols) * 8 * w + (c % cols) * 8, cell = o.cells[c], list: { which: number; own: number; key: string }[] = [];
    if (cell && !o.stay[c] && !cell.over) {
      let need = 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = px[at + y * w + x]; need |= 1 << (v === NONE ? bgs[0] : v); }
      for (let k = 0; k < 4; k++) {
        const left = need & ~(1 << bgs[k]), b = new Uint8Array(8);
        if (POP[left] > 1 || (left === need && POP[need] > 1)) continue;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = px[at + y * w + x]; if ((v === NONE ? bgs[0] : v) !== bgs[k]) b[y] |= 0x80 >> x; }
        list.push({ which: k, own: left ? lowest(left) : cell.own, key: text(b, 0) });
      }
    }
    ways.push(list);
    if (list.length < 2) have.add(keys[c]); else for (const k of new Set(list.map(q => q.key))) could.set(k, (could.get(k) ?? 0) + 1);
  }
  // (those most cells can be first, so that the rest find them there)
  for (const c of [...ways.keys()].filter(i => ways[i].length > 1).sort((a, b) => Math.max(...ways[b].map(q => could.get(q.key)!)) - Math.max(...ways[a].map(q => could.get(q.key)!)))) {
    const to = ways[c].find(q => have.has(q.key)) ?? ways[c].reduce((a, b) => (could.get(b.key)! > could.get(a.key)! ? b : a));
    have.add(to.key);
    o.cells[c] = { multi: false, which: to.which, own: to.own, over: 0 }; o.color[c] = to.own; o.screen[c] = to.which << 6;
    for (let y = 0; y < 8; y++) o.bytes[c * 8 + y] = to.key.charCodeAt(y);
  }
}
/** The characters of a screen: cells that look the same share one. `sheet`: a charset, where each cell is the character of its
 *  number. Characters that are still right keep their codes (`hint`). */
export function fitChars(mode: CharMode, px: Uint8Array, cols: number, rows: number, sheet: boolean, bgs: readonly number[], D: Float32Array, hint: CharsHint | null = null, prev: { px: Uint8Array; fit: CharsFit } | null = null): CharsFit {
  const s = new CharCells(mode, bgs, D), w = cols * 8, n = cols * rows, max = CHAR_MODES[mode].max, mask = mode === 'ecm' ? 63 : 255;
  const h = hint && hint.p.mode === mode && hint.p.cols === cols && hint.p.rows === rows ? hint : null, screen = new Uint8Array(n), color = new Uint8Array(n), over = new Uint8Array(n), bytes = new Uint8Array(n * 8), stay = new Uint8Array(n), cells = new Array<CharCell | null>(n).fill(null);
  for (let c = 0; c < n; c++) {
    const cx = c % cols, at = ((c - cx) / cols) * 8 * w + cx * 8;
    let same = !!h && [1, 2, 3].every(k => mode === 'hires' || (mode === 'multi' && k === 3) || (h.p.bgs[k] & 15) === bgs[k]);
    if (same && px !== h!.px) for (let y = 0; y < 8 && same; y++) for (let x = 0; x < 8; x++) if (px[at + y * w + x] !== h!.px[at + y * w + x]) { same = false; break; }
    if (same) { screen[c] = h!.p.screen[c]; color[c] = h!.p.color[c]; stay[c] = 1; bytes.set(h!.p.chars.subarray((screen[c] & mask) * 8, (screen[c] & mask) * 8 + 8), c * 8); continue; }
    const done = prev?.fit.cells[c];
    let kept = !!done;
    if (kept && px !== prev!.px) for (let y = 0; y < 8 && kept; y++) for (let i = at + y * w, e = i + 8; i < e; i++) if (px[i] !== prev!.px[i]) { kept = false; break; }
    const hc = h ? h.p.color[c] & 15 : 0, was = h ? { multi: mode === 'multi' && (hc & 8) !== 0, which: mode === 'ecm' ? h.p.screen[c] >> 6 : 0, own: mode === 'multi' ? hc & 7 : hc } : null;
    const r = kept ? done! : s.solve(px, at, w, was);
    cells[c] = r;
    over[c] = r.over;
    if (kept) bytes.set(prev!.fit.raw.subarray(c * 8, c * 8 + 8), c * 8); else s.bytes(px, at, w, r, bytes.subarray(c * 8, c * 8 + 8));
    color[c] = r.multi ? r.own | 8 : r.own;
    screen[c] = r.which << 6;
  }
  if (mode === 'ecm' && !sheet) eitherWay(px, w, cols, bgs, { bytes, screen, color, stay, cells, over }, max);
  let chars: Uint8Array, used = n;
  if (sheet) { chars = bytes; for (let c = 0; c < n; c++) screen[c] = (screen[c] & ~mask) | c; }
  else {
    const key = (c: number) => { let k = ''; for (let y = 0; y < 8; y++) k += String.fromCharCode(bytes[c * 8 + y]); return k; }, code = new Map<string, number>(), keys: string[] = [], uses = new Map<string, number>();
    const set = new Uint8Array(max * 8), taken = new Uint8Array(max);
    let size = 0;
    if (h) { set.set(h.p.chars.subarray(0, max * 8)); size = Math.min(max, h.p.chars.length / 8); }
    for (let c = 0; c < n; c++) { const k = key(c); keys.push(k); uses.set(k, (uses.get(k) ?? 0) + 1); if (stay[c] && !code.has(k)) code.set(k, screen[c] & mask); if (stay[c]) taken[screen[c] & mask] = 1; }
    // (a character of the file's that no cell has: still there for one that looks the same)
    if (h) for (let k = 0; k < size; k++) { const t = String.fromCharCode(...set.subarray(k * 8, k * 8 + 8)); if (uses.has(t) && !code.has(t)) { code.set(t, k); taken[k] = 1; } }
    const blank = '\0'.repeat(8), left = [...uses.keys()].filter(k => !code.has(k));
    used = uses.size;
    // (past the file's characters first, then those of it that no cell has; the empty one first of all)
    const free: number[] = [];
    for (let k = size; k < max; k++) free.push(k);
    for (let k = 0; k < size; k++) if (!taken[k]) free.push(k);
    const fit = left.length <= free.length ? left : [...left].sort((a, b) => (b === blank ? 1e9 : uses.get(b)!) - (a === blank ? 1e9 : uses.get(a)!)).slice(0, free.length), inSet = new Set(fit), order = left.filter(k => inSet.has(k));
    if (order.includes(blank)) { order.splice(order.indexOf(blank), 1); order.unshift(blank); }
    order.forEach((k, i) => { const at = free[i]; code.set(k, at); taken[at] = 1; for (let y = 0; y < 8; y++) set[at * 8 + y] = k.charCodeAt(y); size = Math.max(size, at + 1); });
    for (let c = 0; c < n; c++) {
      if (stay[c]) continue;
      let k = code.get(keys[c]);
      if (k == null) {
        // (no room: the one that looks most like it)
        let least = 65;
        k = 0;
        for (let q = 0; q < size; q++) { let d = 0; for (let y = 0; y < 8; y++) d += ONES[set[q * 8 + y] ^ bytes[c * 8 + y]]; if (d < least) { least = d; k = q; } }
        over[c] = NO_CHAR;
      }
      screen[c] = (screen[c] & ~mask) | k;
    }
    chars = set.slice(0, Math.max(1, size) * 8);
  }
  const pic: CharPicture = { mode, cols, rows, chars, screen, color, bgs: Uint8Array.from([0, 1, 2, 3], k => (bgs[k] ?? 0) & 15) };
  let off: Uint8Array | null = null;
  const seen = charsCel(pic), bg = bgs[0];
  for (let i = 0; i < px.length; i++) if ((px[i] === NONE ? bg : px[i]) !== (seen[i] === NONE ? bg : seen[i])) (off ??= new Uint8Array(px.length))[i] = 1;
  return { chars: pic, off, over, used, max, cells, raw: sheet ? bytes.slice() : bytes };
}

// ---- sprites ------------------------------------------------------------------------------------------------------
/** a sprite's bits as its pixels: `mc1`, `mc2` what the sprites share */
export function spriteCel(b: Uint8Array, at: number, mc: boolean, own: number, mc1: number, mc2: number, out: Uint8Array, to: number, w: number): void {
  for (let y = 0; y < 21; y++) for (let x = 0; x < (mc ? 12 : 24); x++) {
    const v = b[at + y * 3 + (x >> (mc ? 2 : 3))];
    if (mc) { const k = (v >> (6 - 2 * (x & 3))) & 3; if (k) out[to + y * w + x] = k === 1 ? mc1 : k === 2 ? own : mc2; } else if ((v >> (7 - (x & 7))) & 1) out[to + y * w + x] = own;
  }
}
/** the own colour of a sprite, and how many it has too many */
export function spriteOwn(count: ArrayLike<number>, need: number, shared: number, was: number, D: Float32Array): { own: number; over: number } {
  const left = need & ~shared;
  if (!left) return { own: was, over: 0 };
  if (POP[left] === 1) return { own: lowest(left), over: 0 };
  return { own: lowest(bestColours(count, left, shared, 1, D).set), over: POP[left] - 1 };
}
/** What a layer of sprites makes: 64 bytes each, row by row, the last with its own colour and bit 7 set in a multicolour one. */
export interface SpritesFit { sprites: Uint8Array; off: Uint8Array | null; over: Uint8Array }
/** sprites that are there already, and what they draw: one that is to draw the same is the same one. `row`: whether that is so in a
 *  row of them (when not said: in all) */
export interface SpritesHint { b: Uint8Array; px: Uint8Array; row?: (r: number) => boolean }
export function fitSprites(px: Uint8Array, cols: number, rows: number, mc: boolean, pair: (row: number) => readonly [number, number], D: Float32Array, hint: SpritesHint | null = null): SpritesFit {
  const cw = mc ? 12 : 24, w = cols * cw, n = cols * rows, sprites = new Uint8Array(n * 64), over = new Uint8Array(n), count = new Float64Array(16);
  let off: Uint8Array | null = null;
  for (let k = 0; k < n; k++) {
    const col = k % cols, row = (k - col) / cols, at = row * 21 * w + col * cw, [m1, m2] = pair(row);
    if (hint && hint.px.length === px.length && (!hint.row || hint.row(row))) {
      let same = true;
      for (let y = 0; y < 21 && same; y++) for (let x = 0; x < cw; x++) if (px[at + y * w + x] !== hint.px[at + y * w + x]) { same = false; break; }
      if (same) { sprites.set(hint.b.subarray(k * 64, k * 64 + 64), k * 64); continue; }
    }
    count.fill(0);
    let need = 0;
    for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) { const v = px[at + y * w + x]; if (v !== NONE) { count[v]++; need |= 1 << v; } }
    const r = spriteOwn(count, need, mc ? (1 << m1) | (1 << m2) : 0, hint ? hint.b[k * 64 + 63] & 15 : 1, D), set = [m1, r.own, m2];
    over[k] = r.over;
    for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) {
      const i = at + y * w + x, v = px[i];
      if (v === NONE) continue;
      const q = mc ? nearest(v, set, D) : 1, c = mc ? set[q] : r.own;
      if (c !== v) (off ??= new Uint8Array(px.length))[i] = 1;
      sprites[k * 64 + y * 3 + (x >> (mc ? 2 : 3))] |= mc ? (q + 1) << (6 - 2 * (x & 3)) : 0x80 >> (x & 7);
    }
    sprites[k * 64 + 63] = r.own | (mc ? 0x80 : 0);
  }
  return { sprites, off, over };
}
