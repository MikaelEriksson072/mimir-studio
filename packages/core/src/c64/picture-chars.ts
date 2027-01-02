/* =====================================================================
 * A picture of this computer's, or the part of it marked, made characters (Convert picture → Chars, spec 13.5w): a
 * charset, and a screen of it with its colours.
 *
 *   hires  8 × 8 pixels: the background and a colour of the cell's own (all 16)
 *   multi  4 × 8 pixels: the background, two colours the whole screen shares ($d022, $d023) and one of the cell's own
 *          (0 to 7); a cell can be a hires one too, with a colour of 0 to 7
 *   ecm    8 × 8 pixels: one of four backgrounds ($d021 to $d024) and a colour of the cell's own (all 16); 64 chars
 *
 * What a charset cannot do is have a new picture in every cell: 256 of them (64 in ECM), and a screen has 1000 cells.
 *
 * 1. The picture is fitted to the cells, adjusted and dithered with all the colours allowed (picture-convert.ts).
 * 2. The colours the screen shares: every choice of them is tried, with the best own colour in each cell.
 * 3. The picture is dithered again, each pixel with the colours its cell got. Cells that look the same share a char: an
 *    ordered dither, whose pattern fits the cells, has an even area as one char.
 * 4. More than there is room for: what each cell looks like with each of the chars is worked out, with the own colour
 *    that then suits it best, and the char that is missed least goes, again and again. Then each char left is redrawn
 *    to suit all its cells, and each cell takes the one nearest it, a few times over.
 * Two cells are compared at four scales: their pixels, and the means of 2 × 2, 4 × 4 and all of them, so that the same
 * dither a pixel to the side is nearly the same.
 *
 * What is see-through in the picture is the background ($d021).
 * ===================================================================== */
import type { Rgba } from './rgb-picture';
import { aimed, AS_GOOD, CONV_BASE, convColors, costsOf, ctxOf, dithered, edgeColour, hasClear, seenDiff, wanted, type ConvBase, type ConvClear, type ConvFrame, type ConvPalette, type Ctx, type Layer } from './picture-convert';
import { aimRgba } from './picture-sprites';

export type CharMode = 'hires' | 'multi' | 'ecm';
export const CHAR_MODES: Record<CharMode, { label: string; what: string; /** the most chars a set has */ max: number; /** the colours the whole screen shares, by the registers they are in */ regs: readonly string[] }> = {
  hires: { label: 'Hires', what: '8 × 8 pixels: the background and one colour of the cell\'s own', max: 256, regs: ['$d021'] },
  multi: { label: 'Multicolour', what: '4 × 8 pixels: the background, two colours the whole screen shares and one of the cell\'s own, of the first eight; a cell with fine detail is a hires one', max: 256, regs: ['$d021', '$d022', '$d023'] },
  ecm: { label: 'Extended colour (ECM)', what: '8 × 8 pixels: one of four backgrounds and one colour of the cell\'s own, but only 64 characters', max: 64, regs: ['$d021', '$d022', '$d023', '$d024'] },
};
export const CHAR_MODE_LIST: readonly CharMode[] = ['hires', 'multi', 'ecm'];
/** the cells of the screen */
export const CHAR_COLS = 40, CHAR_ROWS = 25;

export interface CharOptions extends ConvBase {
  mode: CharMode;
  /** the cells it is made of, 40 × 25 at most */
  cols: number; rows: number;
  /** the most chars it may use */
  max: number;
  /** a colour of the picture that is see-through (red, green, blue), and how near it others are too (0 to 1) */
  clear: readonly [number, number, number] | null; near: number;
  /** $d021 to $d024; null: the one the picture is drawn best with ($d021: or the one its edge has most of, when that is
   *  hardly worse; black when something of it is see-through) */
  bgs: readonly (number | null)[];
}
export const CHAR_DEFAULTS: CharOptions = {
  ...CONV_BASE, luma: 0.6, dither: 'bayer4', mode: 'multi', cols: 40, rows: 25, max: 256, clear: null, near: 0.1, bgs: [null, null, null, null],
};

/** A picture made of characters, as a C64 has it in memory. */
export interface CharPicture {
  mode: CharMode; cols: number; rows: number;
  /** eight bytes a char; the empty one first, if there is one */
  chars: Uint8Array;
  /** the screen's codes (ECM: bits 6 and 7 are the background) and colour RAM's nibbles, row by row */
  screen: Uint8Array; color: Uint8Array;
  /** $d021 to $d024 */
  bgs: Uint8Array;
}
export interface CharResult {
  pic: CharPicture;
  /** how many different chars the picture asked for, before the limit */
  asked: number;
  /** how far what is seen is from the picture asked for, as ConvResult has it */
  diff: number;
}

/** The options as they are used: whole cells inside the screen, and no more chars than the mode has. */
export function charOptions(opts: Partial<CharOptions>): CharOptions {
  const o = { ...CHAR_DEFAULTS, ...opts }, whole = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : hi)));
  const mode = CHAR_MODES[o.mode] ? o.mode : 'multi';
  return { ...o, mode, cols: whole(o.cols, 1, CHAR_COLS), rows: whole(o.rows, 1, CHAR_ROWS), max: whole(o.max, 2, CHAR_MODES[mode].max) };
}
/** what the picture is fitted to: the cells */
export const charFrame = (o: Pick<CharOptions, 'cols' | 'rows'>): ConvFrame => ({ w: o.cols * 8, h: o.rows * 8, left: 0, ax: 1, ay: 1, grid: [8, 8] });
const clearOf = (o: CharOptions): ConvClear => ({ key: o.clear, near: o.near });

/* ---- the colours ---- */

/** the colours a cell is drawn with: what its bits 0 (or %00, %01, %10, %11) show; four of them: a multicolour cell */
type Inks = readonly number[];
interface Chosen { bgs: number[]; cells: Inks[] }

/** the pixels of a cell in a layer `w` wide, `cw` of them across */
function cellOf(w: number, cw: number, cols: number, n: number): Int32Array {
  const cx = n % cols, cy = (n - cx) / cols, out = new Int32Array(cw * 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = (cy * 8 + y) * w + cx * cw + x;
  return out;
}

/** What each cell costs drawn with two colours: with each of 16 as its background, the best colour of `inks` in front
 *  of it. What is see-through costs nothing: it is the background. */
function twoInks(c: Ctx, pc: Float32Array, see: Uint8Array, w: number, cols: number, cells: number, inks: readonly number[]): { cost: Float32Array; ink: Uint8Array } {
  const cost = new Float32Array(cells * 16).fill(Infinity), ink = new Uint8Array(cells * 16), col = Array.from({ length: 16 }, () => new Float32Array(64));
  for (let n = 0; n < cells; n++) {
    const px = cellOf(w, 8, cols, n);
    let m = 0;
    for (let j = 0; j < 64; j++) if (!see[px[j]]) { for (let k = 0; k < 16; k++) col[k][m] = pc[px[j] * 16 + k]; m++; }
    for (const a of c.allowed) {
      const ca = col[a];
      let bc = Infinity, best = inks[0] ?? 0;
      for (const b of inks) {
        const cb = col[b];
        let sum = 0;
        for (let j = 0; j < m && sum < bc; j++) sum += ca[j] < cb[j] ? ca[j] : cb[j];
        if (sum < bc) { bc = sum; best = b; }
      }
      cost[n * 16 + a] = bc; ink[n * 16 + a] = best;
    }
  }
  return { cost, ink };
}
/** the first of the least */
const leastOf = (list: readonly number[], cost: (v: number) => number): number => { let best = list[0], bc = Infinity; for (const v of list) { const x = cost(v); if (x < bc) { bc = x; best = v; } } return best; };

/** how many of the colours the picture asks for most are tried as the shared ones of a multicolour screen */
const SHARED_TRIED = 9;

/** the picture's pixels as cells draw them: which are see-through, and what each costs in each colour */
interface Pixels { l: Layer; see: Uint8Array; pc: Float32Array }
function choose(c: Ctx, o: CharOptions, { l: fine, see, pc }: Pixels, wide: Pixels | null, clear: boolean): Chosen {
  const cells = o.cols * o.rows, low = c.allowed.filter(k => k < 8), given = (k: number) => (o.bgs[k] == null ? null : o.bgs[k]! & 15);
  const back = given(0) ?? (clear ? 0 : null);
  if (o.mode === 'hires') {
    const t = twoInks(c, pc, see, fine.w, o.cols, cells, c.allowed), all = c.allowed;
    let bg = back ?? leastOf(all, k => { let s = 0; for (let n = 0; n < cells; n++) s += t.cost[n * 16 + k]; return s; });
    if (!c.allowed.includes(bg)) { bg = back!; const one = twoInks({ ...c, allowed: [bg] }, pc, see, fine.w, o.cols, cells, c.allowed); return { bgs: [bg], cells: Array.from({ length: cells }, (_, n) => [bg, one.ink[n * 16 + bg]]) }; }
    return { bgs: [bg], cells: Array.from({ length: cells }, (_, n) => [bg, t.ink[n * 16 + bg]]) };
  }
  if (o.mode === 'ecm') {
    const fixed = [back, given(1), given(2), given(3)], must = [...new Set(fixed.filter((v): v is number => v != null))], from = [...new Set([...c.allowed, ...must])];
    const t = twoInks({ ...c, allowed: from }, pc, see, fine.w, o.cols, cells, c.allowed);
    // (a cell with something see-through has the first background)
    const only = new Uint8Array(cells);
    if (clear) for (let n = 0; n < cells; n++) for (const i of cellOf(fine.w, 8, o.cols, n)) if (see[i]) { only[n] = 1; break; }
    const free = from.filter(k => !must.includes(k)), need = Math.min(fixed.filter(v => v == null).length, free.length);
    let best: number[] = [], bc = Infinity;
    const at = (set: readonly number[]) => {
      let s = 0;
      for (let n = 0; n < cells && s < bc; n++) { let v = only[n] && back != null ? t.cost[n * 16 + back] : Infinity; if (!only[n] || back == null) for (let k = 0; k < set.length; k++) { const x = t.cost[n * 16 + set[k]]; if (x < v) v = x; } s += v; }
      if (s < bc) { bc = s; best = [...set]; }
    };
    const pick = (i: number, set: number[]) => { if (set.length === must.length + need) { at(set); return; } for (let k = i; k < free.length; k++) pick(k + 1, [...set, free[k]]); };
    pick(0, must);
    // in their registers: those given in theirs, the one most cells have first
    const uses = new Array<number>(16).fill(0), of = Array.from({ length: cells }, (_, n) => (only[n] && back != null ? back : leastOf(best, k => t.cost[n * 16 + k])));
    for (const k of of) uses[k]++;
    const rest = best.filter(k => !must.includes(k)).sort((a, b) => uses[b] - uses[a] || a - b), bgs = fixed.map(v => v ?? rest.shift() ?? must[0] ?? best[0]);
    return { bgs, cells: of.map((k, n) => [k, t.ink[n * 16 + k]]) };
  }
  /* multicolour: the three shared colours; for each three the cells' own colours, and which of the three is the
   * background (a hires cell has that one and its own) */
  const w = wide!, pw = w.pc, own = low, two = twoInks(c, pc, see, fine.w, o.cols, cells, own.length ? own : [0]);
  // (none of the colours allowed can be a cell's own: there are only the shared ones)
  if (!own.length) two.cost.fill(Infinity);
  // (what two pixels drawn as one lose: how far each is from their mean)
  const lost = new Float32Array(cells), v = new Float32Array(6), count = new Int32Array(cells), cols4: Float32Array[][] = [];
  for (let n = 0; n < cells; n++) {
    const px = cellOf(fine.w, 8, o.cols, n), pp = cellOf(w.l.w, 4, o.cols, n), a = Array.from({ length: 16 }, () => new Float32Array(32));
    for (let j = 0; j < 64; j += 2) {
      const i = px[j], q = i + 1;
      if (see[i] || see[q]) { if (see[i] !== see[q]) lost[n] += c.D[1] / 2; continue; }
      c.space(fine.t[i * 3], fine.t[i * 3 + 1], fine.t[i * 3 + 2], v, 0); c.space(fine.t[q * 3], fine.t[q * 3 + 1], fine.t[q * 3 + 2], v, 3);
      const d0 = v[0] - v[3], d1 = v[1] - v[4], d2 = v[2] - v[5];
      lost[n] += (d0 * d0 + d1 * d1 + d2 * d2) / 2;
    }
    let m = 0;
    for (let j = 0; j < 32; j++) if (!w.see[pp[j]]) { for (let k = 0; k < 16; k++) a[k][m] = 2 * pw[pp[j] * 16 + k]; m++; }
    count[n] = m; cols4[n] = a;
  }
  const fixed = [back, given(1), given(2)], must = [...new Set(fixed.filter((x): x is number => x != null))];
  const px = new Int32Array(w.l.w * w.l.h).map((_, i) => i).filter(i => !w.see[i]), most = wanted(pw, px, c.allowed, must.reduce((m, k) => m | (1 << k), 0), SHARED_TRIED);
  for (const k of c.allowed) if (most.length < 3 && !most.includes(k) && !must.includes(k)) most.push(k);
  // (as many as are not given: two that are given can be the same colour)
  const need = Math.min(fixed.filter(x => x == null).length, most.length);
  let best: { three: number[]; bg: number; own: Uint8Array; hires: Uint8Array } | null = null, bc = Infinity;
  const base = new Float32Array(32), cost4 = new Float32Array(cells), own4 = new Uint8Array(cells);
  const at = (three: readonly number[]) => {
    for (let n = 0; n < cells; n++) {
      const a = cols4[n], m = count[n], c0 = a[three[0]], c1 = a[three[1] ?? three[0]], c2 = a[three[2] ?? three[0]];
      let all = 0;
      for (let j = 0; j < m; j++) { let x = c0[j]; if (c1[j] < x) x = c1[j]; if (c2[j] < x) x = c2[j]; base[j] = x; all += x; }
      let least = all, mine = own[0] ?? 0;
      for (const k of own) { const ck = a[k]; let s = 0; for (let j = 0; j < m && s < least; j++) s += ck[j] < base[j] ? ck[j] : base[j]; if (s < least) { least = s; mine = k; } }
      cost4[n] = least + lost[n]; own4[n] = mine;
    }
    for (const bg of back != null ? [back] : three) {
      let s = 0;
      for (let n = 0; n < cells && s < bc; n++) { const h = two.cost[n * 16 + bg]; s += h < cost4[n] ? h : cost4[n]; }
      if (s < bc) { bc = s; best = { three: [...three], bg, own: own4.slice(), hires: Uint8Array.from({ length: cells }, (_, n) => (two.cost[n * 16 + bg] < cost4[n] ? 1 : 0)) }; }
    }
  };
  const pick = (i: number, set: number[]) => { if (set.length === must.length + need) { at(set); return; } for (let k = i; k < most.length; k++) pick(k + 1, [...set, most[k]]); };
  pick(0, must);
  const b = best! as { three: number[]; bg: number; own: Uint8Array; hires: Uint8Array }, rest = b.three.filter(k => k !== b.bg && k !== given(1) && k !== given(2)).sort((x, y) => x - y);
  const m1 = given(1) ?? rest.shift() ?? b.bg, m2 = given(2) ?? rest.shift() ?? b.bg;
  return { bgs: [b.bg, m1, m2], cells: Array.from({ length: cells }, (_, n) => (b.hires[n] ? [b.bg, two.ink[n * 16 + b.bg]] : [b.bg, m1, m2, own.length ? b.own[n] : b.bg])) };
}

/* ---- as many chars as there is room for ---- */

/** how much each scale two cells are compared at counts: their pixels, the means of 2 × 2, 4 × 4 and 8 × 8 of them */
type Scales = readonly [number, number, number, number];
const DITHERED: Scales = [0.15, 1, 1.5, 2], PLAIN: Scales = [0.7, 1, 0.7, 0.5];

/** 64 pixels of three numbers, as the scales see them: each pixel's own, and the means it is in, by what they count */
function scaled(x: Float32Array, s: Scales, out: Float32Array): void {
  for (let i = 0; i < 192; i++) out[i] = x[i] * s[0];
  for (let k = 1; k < 4; k++) {
    const size = 1 << k, f = s[k] / (size * size);
    for (let by = 0; by < 8; by += size) for (let bx = 0; bx < 8; bx += size) for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let y = by; y < by + size; y++) for (let xx = bx; xx < bx + size; xx++) sum += x[(y * 8 + xx) * 3 + ch];
      sum *= f;
      for (let y = by; y < by + size; y++) for (let xx = bx; xx < bx + size; xx++) out[(y * 8 + xx) * 3 + ch] += sum;
    }
  }
}
const dot = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < 192; i++) s += a[i] * b[i]; return s; };

/** cells that look the same: what they are drawn as, and with it as the scales see it (`t`) */
interface Look { cells: number[]; /** what every pixel is, in the space colours are compared in */ x: Float32Array; t: Float32Array; xx: number }
/** a char, and the kinds of cells it is for: drawn with two colours (hires, ecm), with four */
interface Char { b: Uint8Array; two: boolean; four: boolean }
/** a char for a cell: its number and the colours it is drawn with */
interface Fit { char: number; inks: Inks; cost: number }

/** The chars, and how well each suits each look: the squared distance with the best own colour. */
class Fitter {
  private readonly P: Float32Array;
  private readonly w: number;
  /** each own colour less each background, and its square: four numbers an ink, one background after another */
  private readonly d: Float64Array;
  constructor(c: Ctx, private readonly mode: CharMode, private readonly bgs: readonly number[], private readonly s: Scales, private readonly inks: readonly number[]) {
    const P = this.P = c.P;
    this.w = s[0] + s[1] + s[2] + s[3];
    this.d = Float64Array.from(bgs.flatMap(b => inks.flatMap(k => { const e = [0, 1, 2].map(i => P[k * 3 + i] - P[b * 3 + i]); return [...e, e[0] * e[0] + e[1] * e[1] + e[2] * e[2]]; })));
  }

  /** the pixels of a char drawn with the colours */
  draw(char: Uint8Array, inks: Inks, out: Float32Array): void {
    const P = this.P;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = inks.length > 2 ? (char[y] >> (6 - (x & 6))) & 3 : (char[y] >> (7 - x)) & 1, k = inks[v] * 3, o = (y * 8 + x) * 3;
      out[o] = P[k]; out[o + 1] = P[k + 1]; out[o + 2] = P[k + 2];
    }
  }
  look(char: Uint8Array, inks: Inks): Look {
    const x = new Float32Array(192), t = new Float32Array(192);
    this.draw(char, inks, x); scaled(x, this.s, t);
    return { cells: [], x, t, xx: dot(x, t) };
  }

  /* What a char costs a look is |X − Y|² at the scales, Y the char drawn: X·X' − 2 Y·X' + Y·Y'. Y is the shared colours
   * where the char has them, and its own where it has that: Y·X' is a sum over the char's eight bytes, read from a table
   * made for the look, and what Y·Y' takes of the char is worked out once for it. */
  private chars: readonly Char[] = [];
  /** of each char with two colours: how many of its bits are set, and these with themselves */
  private hi = new Float64Array(0);
  /** with four: the shared colours in it with themselves, its own colour's pixels with them (3) and with themselves */
  private mc = new Float64Array(0);
  set(chars: readonly Char[]): void {
    this.chars = chars; this.hi = new Float64Array(chars.length * 2); this.mc = new Float64Array(chars.length * 5);
    const m = new Float32Array(192), t = new Float32Array(192), k = new Float32Array(192), own = new Uint8Array(64), { P, bgs } = this;
    chars.forEach(({ b, two, four }, n) => {
      if (two) {
        let bits = 0;
        for (let i = 0; i < 64; i++) { const on = (b[i >> 3] >> (7 - (i & 7))) & 1; bits += on; m[i * 3] = m[i * 3 + 1] = m[i * 3 + 2] = on; }
        scaled(m, this.s, t);
        this.hi[n * 2] = bits; this.hi[n * 2 + 1] = dot(m, t) / 3;
      }
      if (!four) return;
      // (Y without the own colour, which is counted from the background: that is what is there)
      for (let i = 0; i < 64; i++) { const v = (b[i >> 3] >> (6 - (i & 6))) & 3, p = bgs[v === 3 ? 0 : v] * 3; own[i] = v === 3 ? 1 : 0; for (let ch = 0; ch < 3; ch++) { k[i * 3 + ch] = P[p + ch]; m[i * 3 + ch] = own[i]; } }
      scaled(k, this.s, t);
      let k0 = 0, k1 = 0, k2 = 0;
      for (let i = 0; i < 64; i++) if (own[i]) { k0 += t[i * 3]; k1 += t[i * 3 + 1]; k2 += t[i * 3 + 2]; }
      const o = n * 5;
      this.mc[o] = dot(k, t); this.mc[o + 1] = k0; this.mc[o + 2] = k1; this.mc[o + 3] = k2;
      scaled(m, this.s, t);
      this.mc[o + 4] = dot(m, t) / 3;
    });
  }

  private readonly th = new Float32Array(8 * 256 * 3);
  private readonly tm = new Float32Array(8 * 256 * 4);
  /** the best of the chars for a look, with its colours; what every one costs it is written at out[at…] */
  costs(l: Look, out: Float32Array | null = null, at = 0): Fit {
    const { P, bgs, th, tm, w, chars, hi, mc, d } = this, X = l.t, B = this.mode === 'ecm' ? 4 : 1, multi = this.mode === 'multi', inks = this.inks.length;
    // (a table's entry is the one without its lowest bit, or two, and what that pixel adds)
    for (let y = 0; y < 8; y++) for (let v = 1; v < 256; v++) {
      const o = (y * 256 + v) * 3, was = (y * 256 + (v & (v - 1))) * 3, p = (y * 8 + 7 - (31 - Math.clz32(v & -v))) * 3;
      th[o] = th[was] + X[p]; th[o + 1] = th[was + 1] + X[p + 1]; th[o + 2] = th[was + 2] + X[p + 2];
    }
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < 192; i += 3) { s0 += X[i]; s1 += X[i + 1]; s2 += X[i + 2]; }
    const back = [0, 1, 2, 3].map(b => { const p = (bgs[b] ?? bgs[0]) * 3; return l.xx - 2 * (P[p] * s0 + P[p + 1] * s1 + P[p + 2] * s2) + 64 * w * (P[p] * P[p] + P[p + 1] * P[p + 1] + P[p + 2] * P[p + 2]); });
    if (multi) {
      const e = [1, 2].map(k => [0, 1, 2].map(i => P[bgs[k] * 3 + i] - P[bgs[0] * 3 + i]));
      for (let y = 0; y < 8; y++) for (let v = 1; v < 256; v++) {
        const x = (31 - Math.clz32(v & -v)) >> 1, k = (v >> (2 * x)) & 3, o = (y * 256 + v) * 4, was = (y * 256 + (v & ~(3 << (2 * x)))) * 4, p = (y * 8 + 6 - 2 * x) * 3;
        const x0 = X[p] + X[p + 3], x1 = X[p + 1] + X[p + 4], x2 = X[p + 2] + X[p + 5];
        if (k === 3) { tm[o] = tm[was]; tm[o + 1] = tm[was + 1] + x0; tm[o + 2] = tm[was + 2] + x1; tm[o + 3] = tm[was + 3] + x2; }
        else { const q = e[k - 1]; tm[o] = tm[was] + q[0] * x0 + q[1] * x1 + q[2] * x2; tm[o + 1] = tm[was + 1]; tm[o + 2] = tm[was + 2]; tm[o + 3] = tm[was + 3]; }
      }
    }
    const sum = P[bgs[0] * 3] * s0 + P[bgs[0] * 3 + 1] * s1 + P[bgs[0] * 3 + 2] * s2;
    let best = 0, bc = Infinity, bi = 0, four = false;
    for (let n = 0; n < chars.length; n++) {
      const ch = chars[n], b = ch.b;
      let least = Infinity, li = 0, lf = false;
      if (ch.two) {
        let g0 = 0, g1 = 0, g2 = 0;
        for (let y = 0; y < 8; y++) { const o = (y * 256 + b[y]) * 3; g0 += th[o]; g1 += th[o + 1]; g2 += th[o + 2]; }
        const bits = w * hi[n * 2], q = hi[n * 2 + 1];
        for (let k = 0, i = 0; k < B; k++) {
          const p = bgs[k] * 3, v0 = 2 * (bits * P[p] - g0), v1 = 2 * (bits * P[p + 1] - g1), v2 = 2 * (bits * P[p + 2] - g2), f = back[k];
          for (let j = 0; j < inks; j++, i++) { const cost = f + d[i * 4] * v0 + d[i * 4 + 1] * v1 + d[i * 4 + 2] * v2 + d[i * 4 + 3] * q; if (cost < least) { least = cost; li = i; } }
        }
      }
      if (ch.four) {
        let ky = sum, h0 = 0, h1 = 0, h2 = 0;
        for (let y = 0; y < 8; y++) { const o = (y * 256 + b[y]) * 4; ky += tm[o]; h0 += tm[o + 1]; h1 += tm[o + 2]; h2 += tm[o + 3]; }
        const m = n * 5, f = l.xx - 2 * ky + mc[m], v0 = 2 * (mc[m + 1] - h0), v1 = 2 * (mc[m + 2] - h1), v2 = 2 * (mc[m + 3] - h2), q = mc[m + 4];
        for (let i = 0; i < inks; i++) { const cost = f + d[i * 4] * v0 + d[i * 4 + 1] * v1 + d[i * 4 + 2] * v2 + d[i * 4 + 3] * q; if (cost < least) { least = cost; li = i; lf = true; } }
      }
      if (out) out[at + n] = least;
      if (least < bc) { bc = least; best = n; bi = li; four = lf; }
    }
    const ink = this.inks[bi % inks];
    return { char: best, inks: four ? [bgs[0], bgs[1], bgs[2], ink] : [bgs[Math.floor(bi / inks)], ink], cost: Math.max(0, bc) };
  }

  /** a char redrawn to suit the looks that have it, each with its colours: every pixel in turn what they are all nearest
   *  with, until none changes */
  redraw(char: Uint8Array, uses: readonly { look: Look; inks: Inks }[]): Uint8Array {
    const ch = char.slice(), { P, s } = this, multi = uses[0].inks.length > 2;
    if (uses.some(u => (u.inks.length > 2) !== multi)) return ch;
    // (what each is off by, as the scales see it)
    const off = uses.map(u => { const y = new Float32Array(192), t = new Float32Array(192); this.draw(ch, u.inks, y); for (let i = 0; i < 192; i++) y[i] = u.look.x[i] - y[i]; scaled(y, s, t); return t; });
    const wide = multi ? 2 : 1, f = [1, 4, 16, 64].map((n, k) => s[k] / n);
    for (let round = 0; round < 4; round++) {
      let same = true;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += wide) {
        const shift = multi ? 6 - x : 7 - x, was = (ch[y] >> shift) & (multi ? 3 : 1);
        let best = was, bd = -1e-9;
        for (let v = 0; v < (multi ? 4 : 2); v++) {
          if (v === was) continue;
          let d = 0;
          for (let u = 0; u < uses.length; u++) {
            const k = uses[u].inks, a = k[was] * 3, b = k[v] * 3, e0 = P[b] - P[a], e1 = P[b + 1] - P[a + 1], e2 = P[b + 2] - P[a + 2], n = uses[u].look.cells.length, ee = e0 * e0 + e1 * e1 + e2 * e2;
            let g = 0;
            for (let q = 0; q < wide; q++) { const o = (y * 8 + x + q) * 3; g += e0 * off[u][o] + e1 * off[u][o + 1] + e2 * off[u][o + 2]; }
            // (two pixels side by side are in the same mean at every scale but their own)
            d += n * (-2 * g + ee * (wide === 1 ? f[0] + f[1] + f[2] + f[3] : 2 * f[0] + 4 * (f[1] + f[2] + f[3])));
          }
          if (d < bd) { bd = d; best = v; }
        }
        if (best === was) continue;
        same = false;
        for (let u = 0; u < uses.length; u++) {
          const k = uses[u].inks, a = k[was] * 3, b = k[best] * 3, t = off[u];
          for (let i = 0; i < 3; i++) {
            const e = P[b + i] - P[a + i];
            for (let q = 0; q < wide; q++) t[(y * 8 + x + q) * 3 + i] -= e * f[0];
            for (let z = 1; z < 4; z++) { const size = 1 << z, by = y & -size, bx = x & -size, g = wide * e * f[z]; for (let yy = by; yy < by + size; yy++) for (let xx = bx; xx < bx + size; xx++) t[(yy * 8 + xx) * 3 + i] -= g; }
          }
        }
        ch[y] = (ch[y] & ~((multi ? 3 : 1) << shift)) | (best << shift);
      }
      if (same) break;
    }
    return ch;
  }
}

/** the looks of a picture's cells: those drawn the same with the same colours are one */
function looksOf(f: Fitter, drawn: readonly Uint8Array[], cells: readonly Inks[]): Look[] {
  const got = new Map<string, Look>();
  drawn.forEach((ch, n) => { const key = `${ch.join()}|${cells[n].join()}`; let l = got.get(key); if (!l) { l = f.look(ch, cells[n]); got.set(key, l); } l.cells.push(n); });
  return [...got.values()];
}
/** The cells drawn with `room` chars at most (the empty one among them, and first, when `empty`): the char and the
 *  colours of each. */
function squeeze(f: Fitter, drawn: readonly Uint8Array[], cells: readonly Inks[], room: number, empty: boolean): { char: Uint8Array; inks: Inks }[] {
  const looks = looksOf(f, drawn, cells), many = cells.some(k => k.length > 2);
  const unique = (list: readonly Char[]): Char[] => {
    const m = new Map<string, Char>();
    if (empty) m.set(BLANK, { b: new Uint8Array(8), two: true, four: many });
    for (const c of list) { const k = c.b.join(), was = m.get(k); if (!was) m.set(k, { ...c }); else { was.two ||= c.two; was.four ||= c.four; } }
    return [...m.values()];
  };
  let chars = unique(drawn.map((b, i) => ({ b, two: cells[i].length < 3, four: cells[i].length > 2 })));
  const n = chars.length, on = new Uint8Array(n).fill(1), cost = new Float32Array(looks.length * n);
  f.set(chars);
  looks.forEach((l, i) => f.costs(l, cost, i * n));
  /* the best and the next best char of each look, and what it would cost to be without each char */
  const first = new Int32Array(looks.length), second = new Int32Array(looks.length), miss = new Float64Array(n);
  const rank = (i: number) => { let a = -1, b = -1; for (let k = 0; k < n; k++) if (on[k]) { const v = cost[i * n + k]; if (a < 0 || v < cost[i * n + a]) { b = a; a = k; } else if (b < 0 || v < cost[i * n + b]) b = k; } first[i] = a; second[i] = b; };
  const count = (i: number, sign: number) => { if (second[i] >= 0) miss[first[i]] += sign * looks[i].cells.length * (cost[i * n + second[i]] - cost[i * n + first[i]]); };
  looks.forEach((_, i) => { rank(i); count(i, 1); });
  for (let left = n; left > room; left--) {
    let out = -1;
    for (let k = empty ? 1 : 0; k < n; k++) if (on[k] && (out < 0 || miss[k] < miss[out])) out = k;
    on[out] = 0;
    for (let i = 0; i < looks.length; i++) if (first[i] === out || second[i] === out) { count(i, -1); rank(i); count(i, 1); }
  }
  chars = chars.filter((_, k) => on[k]);
  let fits: Fit[] = [];
  const total = () => looks.reduce((s, l, i) => s + l.cells.length * fits[i].cost, 0), assign = () => { f.set(chars); fits = looks.map(l => f.costs(l)); };
  assign();
  for (let round = 0; round < 4; round++) {
    const wasChars = chars, wasFits = fits, was = total(), uses = chars.map(() => [] as { look: Look; inks: Inks }[]);
    looks.forEach((l, i) => uses[fits[i].char].push({ look: l, inks: fits[i].inks }));
    chars = unique(chars.map((c, k) => (uses[k].length && !(empty && k === 0) ? { ...c, b: f.redraw(c.b, uses[k]) } : c)));
    assign();
    if (total() >= was * 0.999) { if (total() > was) { chars = wasChars; fits = wasFits; } break; }
  }
  const out = new Array<{ char: Uint8Array; inks: Inks }>(drawn.length);
  looks.forEach((l, i) => { for (const k of l.cells) out[k] = { char: chars[fits[i].char].b, inks: fits[i].inks }; });
  return out;
}
const BLANK = new Uint8Array(8).join();

/* ---- the conversion ---- */

/** A picture made characters. Options left out are CHAR_DEFAULTS'. */
export function convertChars(img: Rgba, opts: Partial<CharOptions> = {}): CharResult {
  const o = charOptions(opts), { cols, rows, mode } = o, c = ctxOf(o), w = cols * 8, h = rows * 8, n = w * h, cells = cols * rows;
  const a = aimed(img, o, charFrame(o), true, clearOf(o)), S = a.g, cover = a.cover!, fine: Layer = { w, h, t: S }, see = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (cover[i] < 0.5) see[i] = 1;
  // (whole cells beside the picture are not of it: see-through, as what is transparent in it. Less than a cell, where its
  // size is no whole number of them, is the background whatever colour that is)
  const r = a.rect, clear = hasClear(a, w) || Math.max(r.x0, r.y0, w - r.x1, h - r.y1) >= 8;
  const single: Pixels = { l: fine, see, pc: costsOf(c, fine) };
  let wide: Pixels | null = null;
  if (mode === 'multi') {
    const m = n / 2, l: Layer = { w: w / 2, h, t: new Float32Array(m * 3) }, s = new Uint8Array(m);
    for (let i = 0; i < m; i++) { const x = cover[2 * i], y = cover[2 * i + 1], both = x + y; s[i] = both < 1 ? 1 : 0; for (let k = 0; k < 3; k++) l.t[i * 3 + k] = both > 0 ? (S[6 * i + k] * x + S[6 * i + 3 + k] * y) / both : 0; }
    wide = { l, see: s, pc: costsOf(c, l) };
  }
  const best = drawnWith(choose(c, o, single, wide, clear)), edge = o.bgs[0] == null && !clear ? edgeColour(c, fine, see) : null;
  if (edge == null || edge === best.pic.bgs[0]) return best;
  const other = drawnWith(choose(c, { ...o, bgs: [edge, ...o.bgs.slice(1)] }, single, wide, clear));
  return other.diff <= best.diff * AS_GOOD ? other : best;

  /** the characters with those colours */
  function drawnWith(got: Chosen): CharResult {
    const bg = got.bgs[0];
    /* drawn, each cell with its colours: the multicolour ones two pixels at a time */
    const drawn = Array.from({ length: cells }, () => new Uint8Array(8));
    const draw = (l: Layer, s: Uint8Array, cw: number, inks: number) => {
      const sets: ArrayLike<number>[] = [...got.cells.map(k => (k.length === inks ? k : [bg])), [bg]], of = new Int32Array(l.w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < l.w; x++) of[y * l.w + x] = s[y * l.w + x] ? cells : (y >> 3) * cols + Math.floor(x / cw);
      const idx = dithered(c, l, sets, of);
      for (let y = 0; y < h; y++) for (let x = 0; x < l.w; x++) {
        const i = y * l.w + x, cell = (y >> 3) * cols + Math.floor(x / cw), k = got.cells[cell];
        if (k.length !== inks || s[i]) continue;
        const v = Math.max(0, k.indexOf(idx[i])), at = x % cw;
        drawn[cell][y & 7] |= inks > 2 ? v << (6 - 2 * at) : v << (7 - at);
      }
    };
    draw(fine, see, 8, 2);
    if (wide) draw(wide.l, wide.see, 4, 4);

    /* the chars: those there are, the empty one first (it is needed around a picture smaller than the screen) */
    const around = cols < CHAR_COLS || rows < CHAR_ROWS, key = (b: Uint8Array) => b.join();
    const different = new Set(drawn.map(key)), empty = around || different.has(BLANK);
    if (empty) different.add(BLANK);
    // (a multicolour cell's own colour is one of the first eight; none of them allowed: the background again)
    const low = c.allowed.filter(k => k < 8), inks = mode !== 'multi' ? c.allowed : low.length ? low : [bg], f = new Fitter(c, mode, got.bgs, o.dither !== 'none' && o.strength > 0 ? DITHERED : PLAIN, inks);
    let list: { char: Uint8Array; inks: Inks }[] = drawn.map((char, i) => ({ char, inks: got.cells[i] }));
    if (different.size > o.max) list = squeeze(f, drawn, got.cells, o.max, empty);

    const order = new Map<string, number>(), chars: number[] = [];
    const number = (b: Uint8Array) => { const k = key(b); let at = order.get(k); if (at == null) { at = order.size; order.set(k, at); chars.push(...b); } return at; };
    if (empty) number(new Uint8Array(8));
    const screen = new Uint8Array(cells), color = new Uint8Array(cells);
    list.forEach((x, i) => {
      screen[i] = number(x.char) | (mode === 'ecm' ? Math.max(0, got.bgs.indexOf(x.inks[0])) << 6 : 0);
      color[i] = x.inks.length > 2 ? (x.inks[3] & 7) | 8 : x.inks[1];
    });
    const pic: CharPicture = { mode, cols, rows, chars: Uint8Array.from(chars), screen, color, bgs: Uint8Array.from({ length: 4 }, (_, k) => got.bgs[k] ?? 0) };

    const px = charPixels(pic), shown = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = px[i] * 3; shown[i * 3] = c.L[k]; shown[i * 3 + 1] = c.L[k + 1]; shown[i * 3 + 2] = c.L[k + 2]; }
    return { pic, asked: different.size, diff: seenDiff(c, S, shown, w, a.rect, cover) };
  }
}

/* ---- what a C64 shows ---- */

/** The colour of each of the picture's pixels, 8 × 8 a cell, as the VIC-II draws it. */
export function charPixels(p: CharPicture): Uint8Array {
  const w = p.cols * 8, out = new Uint8Array(w * p.rows * 8);
  for (let n = 0; n < p.screen.length; n++) {
    const cx = n % p.cols, cy = (n - cx) / p.cols, code = p.screen[n], at = (p.mode === 'ecm' ? code & 63 : code) * 8, bg = p.bgs[p.mode === 'ecm' ? code >> 6 : 0], col = p.color[n] & 15, multi = p.mode === 'multi' && (col & 8) !== 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const b = p.chars[at + y];
      let v: number;
      if (multi) { const k = (b >> (6 - (x & 6))) & 3; v = k === 3 ? col & 7 : p.bgs[k]; } else v = (b >> (7 - x)) & 1 ? col : bg;
      out[(cy * 8 + y) * w + cx * 8 + x] = v;
    }
  }
  return out;
}
/** The picture the characters make, a pixel for a pixel. */
export function charRgba(p: CharPicture, palette: ConvPalette = 'pepto'): Rgba {
  return inkRgba(charPixels(p), p.cols * 8, p.rows * 8, palette);
}
/** The charset as a picture, `across` chars a row: each as the screen has it first (its colours), the rest of the last row
 *  the background. */
export function charsetRgba(p: CharPicture, palette: ConvPalette = 'pepto', across = 32): Rgba {
  const count = p.chars.length / 8, rows = Math.max(1, Math.ceil(count / across)), screen = new Uint8Array(rows * across), color = new Uint8Array(rows * across), mask = p.mode === 'ecm' ? 63 : 255;
  for (let n = p.screen.length - 1; n >= 0; n--) { const k = p.screen[n] & mask; screen[k] = p.screen[n]; color[k] = p.color[n]; }
  // (past the last one: nothing is drawn, whatever the first char is)
  const px = charPixels({ ...p, cols: across, rows, screen, color }), w = across * 8;
  for (let k = count; k < rows * across; k++) for (let y = 0; y < 8; y++) px.fill(p.bgs[0], ((Math.floor(k / across) * 8 + y) * w) + (k % across) * 8, ((Math.floor(k / across) * 8 + y) * w) + (k % across) * 8 + 8);
  return inkRgba(px, w, rows * 8, palette);
}
function inkRgba(px: Uint8Array, width: number, height: number, palette: ConvPalette): Rgba {
  const rgb = convColors(palette), data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < px.length; i++) { const k = rgb[px[i]]; data[i * 4] = k[0]; data[i * 4 + 1] = k[1]; data[i * 4 + 2] = k[2]; data[i * 4 + 3] = 255; }
  return { width, height, data };
}
/** The picture the characters are made after: the part marked, fitted to the cells and adjusted, before any of the C64's
 *  limits; see-through where nothing is to be drawn. */
export function charAim(img: Rgba, opts: Partial<CharOptions> = {}): Rgba {
  const o = charOptions(opts);
  return aimRgba(aimed(img, o, charFrame(o), false, clearOf(o)), o.cols * 8, o.rows * 8, 1, 1);
}
