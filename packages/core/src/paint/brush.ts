/* =====================================================================
 * Brushes in Paint (spec 10.12): a small picture, or several that are shown after each other, put down where the pointer goes.
 *
 * A brush that is animated has a picture for each of its steps. Which one is put down is the brush's own affair (`step`): the
 * next one each time, any one, the one for the way the pointer goes, or the one for the frame that is drawn in. With the
 * last, one stroke over all the frames of an animation leaves something that moves: fire, rain, a star that twinkles.
 *
 * Its pixels are colours, or stand for the colours that are chosen and their shades (INK …), so a fire is blue when it is
 * drawn in blue. Before one is chosen for it, each of Mimir's has a colour of its own (`ink`): fire is orange, water blue. They are made here, as many pictures of each as are asked for, and the last goes into the first.
 * ===================================================================== */
import type { ConvPalette } from '../c64/picture-convert';
import { shaded } from './palette';
import { NONE } from './doc';
import { fieldGrid, type Stroke } from './draw';

/** a brush's pixel that stands for a colour: the first one chosen, the second, and lighter and darker shades of the first */
export const INK1 = 16, INK2 = 17, LIGHT1 = 18, LIGHT2 = 19, DARK1 = 20, DARK2 = 21;
export type BrushStep = 'next' | 'random' | 'way' | 'frame';
export const BRUSH_STEPS: readonly { value: BrushStep; label: string; what: string }[] = [
  { value: 'frame', label: 'With the animation', what: 'the picture for the frame that is drawn in: drawn in all the frames at once it moves' },
  { value: 'next', label: 'One after another', what: 'the next picture each time it is put down' },
  { value: 'random', label: 'Any of them', what: 'one of the pictures by chance' },
  { value: 'way', label: 'By direction', what: 'the picture for the way the pointer goes, the first for right and on with the clock' },
];
export interface PaintBrush {
  id: string; name: string;
  /** of the screen's pixels */
  w: number; h: number;
  /** a picture for each step, w × h pixels: a colour, one that stands for one, or NONE */
  frames: readonly Uint8Array[];
  step: BrushStep;
  /** the screen's pixels between two of them; 0: as the pointer goes */
  spacing: number;
  /** how far from the pointer it can land */
  scatter: number;
  /** each one begins at a step of its own, so that they do not move alike */
  apart: boolean;
  /** the colour that its pixels stand for the shades of, until another is chosen for it: Mimir's own have one */
  ink?: number;
}
export const BRUSH_MAX = 128, BRUSH_FRAMES_MAX = 64;

/** the colours a brush's pixels stand for */
export function inksOf(p: ConvPalette, a: number, b: number, row?: readonly number[] | null): Uint8Array {
  const t = new Uint8Array(256).map((_, i) => i), s = (n: number) => (a === NONE ? NONE : shaded(p, a, n, row));
  t[INK1] = a; t[INK2] = b; t[LIGHT1] = s(1); t[LIGHT2] = s(2); t[DARK1] = s(-1); t[DARK2] = s(-2);
  return t;
}
/** all of a brush in the colour chosen */
export const oneInk = (a: number): Uint8Array => new Uint8Array(256).fill(a, 0, NONE).fill(NONE, NONE);
/** `fields`: the pictures shown in turn that it is put in (both, when nothing is said) */
export interface DabHow { fx?: boolean; fy?: boolean; scale?: number; fields?: readonly (0 | 1)[] }
/** A brush's picture put down with its middle at (x, y) of the screen. */
export function dabPicture(s: Stroke, w: number, h: number, px: Uint8Array, x: number, y: number, inks: Uint8Array, o: DabHow = {}): void {
  const k = o.scale ?? 1, W = w * k, H = h * k, left = Math.round(x - W / 2), top = Math.round(y - H / 2);
  for (const f of o.fields ?? (s.b ? [0, 1] as const : [0] as const)) {
    const g = fieldGrid(s.g, f);
    const gx0 = Math.max(0, Math.floor((left - g.x) / g.pw)), gx1 = Math.min(g.w, Math.ceil((left + W - g.x) / g.pw)), gy0 = Math.max(0, Math.floor((top - g.y) / g.ph)), gy1 = Math.min(g.h, Math.ceil((top + H - g.y) / g.ph));
    for (let gy = gy0; gy < gy1; gy++) {
      let v = Math.floor((g.y + gy * g.ph + (g.ph >> 1) - top) / k);
      if (v < 0 || v >= h) continue;
      if (o.fy) v = h - 1 - v;
      for (let gx = gx0; gx < gx1; gx++) {
        let u = Math.floor((g.x + gx * g.pw - left) / k);
        // (a layer with pixels two wide: the one of the two that has something)
        const r = (t: number) => { if (t < 0 || t >= w) return NONE; return px[v * w + (o.fx ? w - 1 - t : t)]; };
        let c = r(u);
        for (let n = 1; c === NONE && n < g.pw; n++) { u = Math.floor((g.x + gx * g.pw + n - left) / k); c = r(u); }
        if (c === NONE) continue;
        const q = inks[c];
        if (q !== NONE) s.one(f, gx, gy, q);
      }
    }
  }
}
/** which of `n` pictures a frame gets, so that the last of `frames` goes into the first: the steps are gone through a whole
 *  number of times */
export function brushFrame(n: number, frame: number, frames: number, from = 0): number {
  const rounds = Math.max(1, Math.round(frames / n));
  return (((Math.floor((frame * rounds * n) / Math.max(1, frames)) + from) % n) + n) % n;
}
/** the picture for the way the pointer goes: the first to the right, and on with the clock */
export const wayFrame = (n: number, dx: number, dy: number): number => (((Math.round((Math.atan2(dy, dx) / (2 * Math.PI)) * n)) % n) + n) % n;

/** numbers by chance, the same ones for the same seed */
export function chance(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- Mimir's own --------------------------------------------------------------------------------------------------
type Draw = (put: (x: number, y: number, c: number) => void, t: number, k: number, n: number) => void;
const made = (w: number, h: number, n: number, draw: Draw): Uint8Array[] => Array.from({ length: n }, (_, k) => {
  const px = new Uint8Array(w * h).fill(NONE);
  draw((x, y, c) => { const ix = Math.round(x), iy = Math.round(y); if (ix >= 0 && iy >= 0 && ix < w && iy < h) px[iy * w + ix] = c; }, k / n, k, n);
  return px;
});
const wrap = (v: number, n: number) => ((v % n) + n) % n;
const ring = (put: (x: number, y: number, c: number) => void, cx: number, cy: number, r: number, c: number, squash = 1) => { const n = Math.max(8, Math.ceil(r * 7)); for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI; put(cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash, c); } };
/** a seed for each of a brush's little things */
const each = <T,>(n: number, seed: number, f: (r: () => number, i: number) => T): T[] => { const r = chance(seed); return Array.from({ length: n }, (_, i) => f(r, i)); };

interface Made { id: string; name: string; ink: number; w: number; h: number; n: number; spacing: number; scatter?: number; apart?: boolean; step?: BrushStep; draw: Draw }
const sparkle: Draw = (put, t) => {
  const r = Math.round(4 * Math.sin(t * Math.PI)), c = 5;
  for (let i = -r; i <= r; i++) { const k = Math.abs(i), q = k === 0 ? LIGHT2 : k < r * 0.6 ? LIGHT1 : INK1; put(c + i, c, q); put(c, c + i, q); }
  if (r > 2) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) put(c + a, c + b, INK1);
  if (!r) put(c, c, DARK1);
};
const flames = each(26, 11, r => ({ x: r(), a: r(), s: 0.7 + r() * 0.6, d: r() * 2 - 1, l: r() }));
const fire: Draw = (put, t) => {
  const w = 16, h = 24;
  for (const f of flames) {
    const a = wrap(t + f.a, 1), y = h - 2 - a * (h - 5) * f.s, wide = Math.sin(Math.PI * Math.min(1, a * 1.15 + 0.12)) * (1 - a) + 0.12, x = w / 2 + (f.x - 0.5) * 11 * (1 - a * 0.75) + Math.sin((a + f.l) * 6.28) * 1.4 * f.d, r = Math.max(0, wide * 3.1);
    const c = a < 0.18 ? LIGHT2 : a < 0.38 ? LIGHT1 : a < 0.62 ? INK1 : a < 0.84 ? DARK1 : DARK2;
    for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) if (i * i + j * j * 0.5 <= r * r) put(x + i, y + j, c);
  }
};
const puffs = each(7, 5, (r, i) => ({ x: r() * 2 - 1, a: (i + r() * 0.5) / 7, d: r() * 2 - 1 }));
const smoke: Draw = (put, t) => {
  for (const p of [...puffs].sort((a, b) => wrap(t + b.a, 1) - wrap(t + a.a, 1))) {
    const a = wrap(t + p.a, 1), r = 1 + a * 4.6, x = 12 + p.x * 2 + Math.sin((a + p.d) * 5) * 2.4 * a, y = 25 - a * 20;
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const q = i * i + j * j; if (q > r * r || (a > 0.55 && ((Math.round(x) + i + Math.round(y) + j) & 1)) || (a > 0.82 && ((Math.round(y) + j) & 1))) continue; put(x + i, y + j, i + j < -r * 0.5 ? LIGHT1 : i + j > r * 0.7 ? DARK1 : INK1); }
  }
};
const drops = each(9, 3, r => ({ x: r() * 16, a: r(), v: r() > 0.5 ? 2 : 1, l: 3 + Math.floor(r() * 4) }));
const rain: Draw = (put, t) => { for (const d of drops) { const y = wrap(d.a + t * d.v, 1) * 24; for (let i = 0; i < d.l; i++) put(wrap(d.x - (y + i) / 4, 16), wrap(y + i, 24), i === d.l - 1 ? LIGHT1 : d.v === 1 ? DARK1 : INK1); } };
const flakes = each(10, 9, r => ({ x: r() * 16, a: r(), big: r() > 0.7, d: r() * 6.28 }));
const snow: Draw = (put, t) => { for (const f of flakes) { const y = wrap(f.a + t, 1) * 24, x = wrap(f.x + Math.sin(t * 6.28 + f.d) * 1.6, 16); put(x, y, INK1); if (f.big) { put(wrap(x + 1, 16), y, INK1); put(x, wrap(y + 1, 24), INK1); put(wrap(x + 1, 16), wrap(y + 1, 24), DARK1); } } };
const points = each(9, 21, r => ({ x: 1 + r() * 21, y: 1 + r() * 21, a: r(), big: r() > 0.72 }));
const stars: Draw = (put, t) => { for (const s of points) { const a = Math.abs(Math.sin((t + s.a) * Math.PI)), c = a > 0.8 ? LIGHT2 : a > 0.5 ? LIGHT1 : a > 0.22 ? INK1 : DARK1; put(s.x, s.y, c); if (s.big && a > 0.6) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(s.x + i, s.y + j, INK1); } };
const bubbles = each(5, 17, (r, i) => ({ x: 4 + r() * 12, a: (i + r() * 0.6) / 5, r: 1.2 + r() * 2.2, d: r() * 6.28 }));
const bubble: Draw = (put, t) => { for (const b of bubbles) { const a = wrap(t + b.a, 1), x = b.x + Math.sin(a * 9 + b.d) * 1.5, y = 25 - a * 23; if (a > 0.92) { ring(put, x, y, b.r + 1.6, LIGHT1); continue; } const r = b.r * (0.5 + a * 0.6); ring(put, x, y, r, INK1); put(x - r * 0.4, y - r * 0.5, LIGHT2); } };
const sparks = each(34, 8, r => ({ a: r() * 6.28, v: 0.35 + r() * 0.65, l: r() }));
const blast: Draw = (put, t, k, n) => {
  const u = k / Math.max(1, n - 1), c = 16;
  if (u < 0.45) { const r = 2 + u * 20; for (let j = -12; j <= 12; j++) for (let i = -12; i <= 12; i++) { const q = Math.hypot(i, j) / r; if (q <= 1) put(c + i, c + j, q < 0.35 - u ? LIGHT2 : q < 0.65 - u * 0.5 ? LIGHT1 : q < 0.9 ? INK1 : DARK1); } }
  for (const s of sparks) { const r = (1 - (1 - u) * (1 - u)) * 15 * s.v; if (u > 0.55 + s.l * 0.45) continue; put(c + Math.cos(s.a) * r, c + Math.sin(s.a) * r + u * u * 3, u < 0.35 ? LIGHT1 : u < 0.65 ? INK1 : DARK1); }
};
const waves: Draw = (put, t) => { for (let x = 0; x < 24; x++) { const y = 4 + Math.sin((x / 24 + t) * 2 * Math.PI) * 2 + Math.sin((x / 12 - t) * 2 * Math.PI) * 0.9; put(x, y, LIGHT1); for (let j = 1; y + j < 12; j++) put(x, y + j, j === 1 ? INK1 : j < 5 ? ((x + j) & 1 && j > 2 ? DARK1 : INK1) : DARK1); } };
const blades = each(13, 4, r => ({ x: 1.5 + r() * 21, h: 5 + r() * 9, d: r() * 0.12, c: r() }));
const grass: Draw = (put, t) => { for (const b of blades) for (let i = 0; i <= b.h; i++) { const q = i / b.h, x = b.x + Math.sin((t + b.d) * 2 * Math.PI) * 2.6 * q * q; put(x, 15 - i, q > 0.72 ? LIGHT1 : b.c > 0.5 ? INK1 : DARK1); } };
const ripples: Draw = (put, t) => { for (let i = 0; i < 3; i++) { const a = wrap(t + i / 3, 1); ring(put, 16, 8, 1 + a * 14, a < 0.35 ? LIGHT1 : a < 0.7 ? INK1 : DARK1, 0.45); } };
const bolt: Draw = (put, _t, k) => { const r = chance(100 + k); let x = 8; for (let y = 0; y < 32; y++) { x = Math.max(2, Math.min(13, x + Math.round(r() * 4 - 2))); put(x, y, LIGHT2); put(x + 1, y, INK1); put(x - 1, y, r() > 0.5 ? INK1 : DARK1); if (r() > 0.88) { let bx = x; for (let i = 1; i < 6; i++) { bx += r() > 0.5 ? 1 : -1; put(bx + i, y + i, INK1); } } } };
const petals = each(7, 31, r => ({ x: r() * 24, a: r(), d: r() * 6.28, c: r() }));
const leaves: Draw = (put, t) => { for (const p of petals) { const y = wrap(p.a + t, 1) * 24, s = Math.sin(t * 6.28 * 2 + p.d), x = wrap(p.x + s * 2.5, 24), c = p.c > 0.6 ? LIGHT1 : p.c > 0.3 ? INK1 : DARK1; put(x, y, c); put(wrap(x + 1, 24), wrap(y + (s > 0 ? 1 : 0), 24), c); if (Math.abs(s) < 0.6) put(wrap(x + 2, 24), y, c); } };
const heart: Draw = (put, t) => { const r = 4.2 + Math.max(0, Math.sin(t * 2 * Math.PI)) * 1.6 + Math.max(0, Math.sin(t * 2 * Math.PI - 1.6)) * 0.8; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const u = (x - 7.5) / r, v = -(y - 7) / r, q = u * u + v * v - 0.9; if (q * q * q - u * u * v * v * v <= 0) put(x, y, u < -0.35 && v > 0.35 ? LIGHT1 : q > -0.25 && v < 0 ? DARK1 : INK1); } };
/* ones with a single picture, and ones whose pictures are to be mixed by chance */
const spots = (seed: number, w: number, n: number): Draw => (put, _t, k) => { const r = chance(seed + k * 77); for (let i = 0; i < n; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * (w / 2 - 1); put(w / 2 + Math.cos(a) * q, w / 2 + Math.sin(a) * q, r() > 0.8 ? LIGHT1 : r() > 0.7 ? DARK1 : INK1); } };
const tuft: Draw = (put, _t, k) => { const r = chance(60 + k); for (let i = 0; i < 5; i++) { const x = 2 + r() * 8, h = 3 + r() * 6, s = r() * 3 - 1.5; for (let j = 0; j <= h; j++) put(x + (s * j * j) / (h * h), 10 - j, j > h * 0.7 ? LIGHT1 : j < 2 ? DARK1 : INK1); } };
const leaf: Draw = (put, _t, k) => { const a = (k / 4) * Math.PI + 0.4; for (let i = -4; i <= 4; i += 0.5) for (let j = -2; j <= 2; j += 0.5) if (Math.abs(j) <= 2 * Math.cos((i / 4.4) * 1.57)) put(5 + i * Math.cos(a) - j * Math.sin(a), 5 + i * Math.sin(a) + j * Math.cos(a), Math.abs(j) < 0.5 ? LIGHT1 : j > 0.9 ? DARK1 : INK1); };
const brick: Draw = (put) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const row = y >> 2 >> 1, u = (x + (row & 1 ? 4 : 0)) & 7, v = y & 7; put(x, y, v === 7 || u === 7 ? DARK2 : v === 0 || u === 0 ? LIGHT1 : v === 6 || u === 6 ? DARK1 : INK1); } };
const cloud: Draw = (put, _t, k) => { const r = chance(200 + k), balls = Array.from({ length: 6 }, () => [5 + r() * 14, 7 + r() * 3, 2.5 + r() * 3]); for (const [x, y, q] of balls) for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const d = Math.hypot(i, j * 1.15); if (d <= q) put(x + i, y + j, j < -q * 0.35 ? LIGHT1 : j > q * 0.45 ? DARK1 : INK1); } };

const BUILT: readonly Made[] = [
  { id: 'fire', ink: 8, name: 'Fire', w: 16, h: 24, n: 8, spacing: 8, apart: true, draw: fire }, { id: 'smoke', ink: 12, name: 'Smoke', w: 24, h: 28, n: 12, spacing: 14, apart: true, draw: smoke },
  { id: 'rain', ink: 14, name: 'Rain', w: 16, h: 24, n: 8, spacing: 16, draw: rain }, { id: 'snow', ink: 1, name: 'Snow', w: 16, h: 24, n: 12, spacing: 16, draw: snow },
  { id: 'sparkle', ink: 7, name: 'Sparkle', w: 11, h: 11, n: 8, spacing: 12, scatter: 6, apart: true, draw: sparkle }, { id: 'stars', ink: 15, name: 'Stars', w: 24, h: 24, n: 8, spacing: 24, apart: true, draw: stars },
  { id: 'bubbles', ink: 3, name: 'Bubbles', w: 20, h: 28, n: 12, spacing: 18, apart: true, draw: bubble }, { id: 'blast', ink: 8, name: 'Explosion', w: 32, h: 32, n: 8, spacing: 30, draw: blast },
  { id: 'waves', ink: 14, name: 'Water', w: 24, h: 12, n: 8, spacing: 24, draw: waves }, { id: 'ripples', ink: 14, name: 'Ripples', w: 32, h: 16, n: 9, spacing: 30, apart: true, draw: ripples },
  { id: 'grass', ink: 5, name: 'Grass in the wind', w: 24, h: 16, n: 8, spacing: 18, draw: grass }, { id: 'leaves', ink: 8, name: 'Falling leaves', w: 24, h: 24, n: 12, spacing: 24, draw: leaves },
  { id: 'bolt', ink: 3, name: 'Lightning', w: 16, h: 32, n: 6, spacing: 16, apart: true, draw: bolt }, { id: 'heart', ink: 2, name: 'Heartbeat', w: 16, h: 16, n: 8, spacing: 18, draw: heart },
  { id: 'dust', ink: 12, name: 'Dust', w: 16, h: 16, n: 8, spacing: 5, step: 'random', draw: spots(40, 16, 12) }, { id: 'tuft', ink: 5, name: 'Grass', w: 12, h: 12, n: 6, spacing: 7, step: 'random', draw: tuft },
  { id: 'leaf', ink: 5, name: 'Leaves', w: 11, h: 11, n: 8, spacing: 7, scatter: 5, step: 'random', draw: leaf }, { id: 'cloud', ink: 15, name: 'Clouds', w: 24, h: 16, n: 4, spacing: 12, step: 'random', draw: cloud },
  { id: 'bricks', ink: 2, name: 'Bricks', w: 16, h: 16, n: 1, spacing: 16, step: 'next', draw: brick },
];
let all: PaintBrush[] | null = null;
/** Mimir's own brushes */
export function builtBrushes(): readonly PaintBrush[] { return all ??= BUILT.map(b => ({ id: `m:${b.id}`, name: b.name, w: b.w, h: b.h, frames: made(b.w, b.h, b.n, b.draw), step: b.step ?? 'frame', spacing: b.spacing, scatter: b.scatter ?? 0, apart: !!b.apart, ink: b.ink })); }
/** a brush that came from a file or from what is kept: whole, or null */
export function tidyBrush(v: unknown): PaintBrush | null {
  const b = v as Partial<PaintBrush> | null, num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : d);
  if (!b || typeof b.id !== 'string' || typeof b.name !== 'string' || !Array.isArray(b.frames) || !b.frames.length || b.frames.length > BRUSH_FRAMES_MAX) return null;
  const w = num(b.w, 0, BRUSH_MAX, 0), h = num(b.h, 0, BRUSH_MAX, 0);
  if (!w || !h || b.frames.some(f => !(f instanceof Uint8Array) || f.length !== w * h)) return null;
  return { id: b.id, name: b.name.slice(0, 60), w, h, frames: b.frames, step: BRUSH_STEPS.some(s => s.value === b.step) ? b.step! : 'next', spacing: num(b.spacing, 0, 400, 0), scatter: num(b.scatter, 0, 200, 0), apart: !!b.apart, ...(Number.isInteger(b.ink) && b.ink! >= 0 && b.ink! < 16 ? { ink: b.ink } : {}) };
}
