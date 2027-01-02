/* =====================================================================
 * What is seen of a frame in Paint (spec 10.12), a colour for each of the screen's pixels: the picture as the C64 shows it, or
 * as it was drawn, the border around it, and the sprites over both, each in front of or behind what the VIC has there.
 * ===================================================================== */
import { BORDERED, borderOpen } from '../c64/border-plan';
import { convColors, convFrames, enc, LIN, type ConvPalette } from '../c64/picture-convert';
import { charPixels } from '../c64/picture-chars';
import type { Rgba } from '../c64/rgb-picture';
import { pairOf, type Compiled } from './compile';
import { backAt, NONE, PAINT_MODES, paintField, SCREEN_H, SCREEN_W, type PaintDoc, type PaintField } from './doc';

/** the field's pixels (paintField), a colour each: one picture, or the two a mode shows in turn */
export interface PaintView { field: PaintField; a: Uint8Array; b: Uint8Array | null }
export interface ViewHow {
  /** as it was drawn, and not as a C64 shows it */
  drawn?: boolean;
  /** nothing but the sprites where there is a border that is closed: they are seen there too */
  through?: boolean;
  /** see-through (NONE) where nothing is drawn, and not the background */
  clear?: boolean;
}

/** which pixels of the screen are the picture's own, in front of a sprite that lies behind it: the bits that are not the
 *  background's (in multicolour %00 and %01 are) */
function front(d: PaintDoc, c: Compiled, second: boolean): Uint8Array {
  const { w, h } = d, out = new Uint8Array(w * h), p = c.picture?.picture, t = c.chars?.chars;
  if (p) {
    const wide = PAINT_MODES[d.mode].pw === 2, map = second && p.bitmap2 ? p.bitmap2 : p.bitmap, shift = second ? 1 : 0;
    for (let y = 0; y < h; y++) for (let x = shift; x < w; x++) { const sx = x - shift, b = map[(y >> 3) * 320 + (sx >> 3) * 8 + (y & 7)]; out[y * w + x] = wide ? (b >> (7 - (sx & 6))) & 1 : (b >> (7 - (sx & 7))) & 1; }
  } else if (t) for (let n = 0; n < t.screen.length; n++) {
    const cx = n % t.cols, cy = (n - cx) / t.cols, at = (t.mode === 'ecm' ? t.screen[n] & 63 : t.screen[n]) * 8, multi = t.mode === 'multi' && (t.color[n] & 8) !== 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[(cy * 8 + y) * w + cx * 8 + x] = (t.chars[at + y] >> (multi ? 7 - (x & 6) : 7 - x)) & 1;
  }
  return out;
}

/** A frame as it is seen. */
export function paintView(d: PaintDoc, c: Compiled, o: ViewHow = {}): PaintView {
  const field = paintField(d), { w: W, h: H } = field, info = PAINT_MODES[d.mode], two = info.fields === 2, sw = d.mat ? 0 : d.w, sh = d.mat ? 0 : d.h;
  const paper = o.clear ? NONE : d.bg;
  /* the screen's own pixels */
  const screens: Uint8Array[] = o.drawn ? [] : c.picture ? convFrames(c.picture.picture) : c.chars ? [charPixels(c.chars.chars)] : [];
  if (screens.length && o.clear) screens.forEach((scr, k) => { const px = k ? c.flat!.px2 ?? c.flat!.px : c.flat!.px, { pw } = info, w = d.w / pw; for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (x < k || px[y * w + (pw === 2 ? (x - k) >> 1 : x - k)] === NONE) scr[y * d.w + x] = NONE; });
  else if (!screens.length && c.flat) for (let k = 0; k < (two ? 2 : 1); k++) {
    const px = k ? c.flat.px2 ?? c.flat.px : c.flat.px, { pw } = info, w = d.w / pw, out = new Uint8Array(d.w * d.h);
    for (let y = 0; y < d.h; y++) { const back = o.clear ? NONE : backAt(d, y); for (let x = 0; x < d.w; x++) { const sx = x - k, v = sx < 0 ? NONE : px[y * w + (pw === 2 ? sx >> 1 : sx)]; out[y * d.w + x] = v === NONE ? back : v; } }
    screens.push(out);
  }
  const some = d.layers.some(l => l.visible && l.sprites), behind = !o.drawn && c.sprites.some(s => s.layer.sprites!.behind), open = { side: d.side || d.mat?.whole || null, ends: d.ends || d.mat?.whole || null };
  /* what is behind the sprites in a border that is open: the background of a mode that has one; of hires black, and at the
   * sides the colour that the last cell of the line has for bits that are not set */
  const hires = c.picture && info.pw === 1 ? c.picture.picture : null;
  const inBorder = (x: number, y: number): number => {
    if (!field.border) return paper;
    if (!borderOpen(open, x + BORDERED.left, y + BORDERED.top)) return d.border;
    if (!hires) return d.bg;
    const at = y - (x < 0 ? 1 : 0);
    return at < 0 || at >= SCREEN_H || (x >= 0 && x < SCREEN_W) ? 0 : hires.screens[hires.screens.length === 8 ? at & 7 : 0][(at >> 3) * 40 + 39] & 15;
  };
  const made = (k: 0 | 1): Uint8Array => {
    const out = new Uint8Array(W * H), scr = screens[k] ?? screens[0];
    for (let y = 0; y < H; y++) {
      const sy = y + field.y;
      for (let x = 0; x < W; x++) { const sx = x + field.x; out[y * W + x] = sx >= 0 && sx < sw && sy >= 0 && sy < sh ? scr[sy * sw + sx] : inBorder(sx, sy); }
    }
    if (!some) return out;
    /* the sprites, from the front: of two on a pixel the one in front is drawn, and that one alone is or is not behind the
     * picture */
    const seen = new Uint8Array(W * H), mask = behind ? front(d, c, k === 1) : null;
    for (let n = c.sprites.length - 1; n >= 0; n--) {
      const { grid: g, cel, layer, sprites } = c.sprites[n], s = layer.sprites!, cw = s.mc ? 12 : 24;
      for (let gy = 0; gy < g.h; gy++) {
        const row = Math.floor(gy / 21), [m1, m2] = pairOf(d, layer, row);
        for (let gx = 0; gx < g.w; gx++) {
          let v = cel.px[gy * g.w + gx];
          if (v === NONE) continue;
          if (!o.drawn) {
            const at = (row * s.cols + Math.floor(gx / cw)) * 64, ix = gx % cw, b = sprites[at + (gy % 21) * 3 + (ix >> (s.mc ? 2 : 3))], own = sprites[at + 63] & 15, q = s.mc ? (b >> (6 - 2 * (ix & 3))) & 3 : (b >> (7 - (ix & 7))) & 1;
            if (!q) continue;
            v = s.mc ? (q === 1 ? m1 : q === 2 ? own : m2) : own;
          }
          for (let dy = 0; dy < g.ph; dy++) {
            const sy = g.y + gy * g.ph + dy, y = sy - field.y;
            if (y < 0 || y >= H) continue;
            for (let dx = 0; dx < g.pw; dx++) {
              const sx = g.x + gx * g.pw + dx, x = sx - field.x;
              if (x < 0 || x >= W || seen[y * W + x]) continue;
              const inside = sx >= 0 && sx < SCREEN_W && sy >= 0 && sy < SCREEN_H;
              if (field.border && !o.through && !inside && !borderOpen(open, sx + BORDERED.left, sy + BORDERED.top)) continue;
              seen[y * W + x] = 1;
              if (s.behind && mask && sx >= 0 && sx < sw && sy >= 0 && sy < sh && mask[sy * sw + sx]) continue;
              out[y * W + x] = v;
            }
          }
        }
      }
    }
    return out;
  };
  return { field, a: made(0), b: two ? made(1) : null };
}

// ---- its light ----------------------------------------------------------------------------------------------------
const tables = new Map<ConvPalette, Uint32Array>();
/** every two colours of a palette mixed as light, as a picture's pixels in memory (red first): at [a * 16 + b] */
export function mixTable(p: ConvPalette): Uint32Array {
  let t = tables.get(p);
  if (!t) {
    const rgb = convColors(p);
    t = new Uint32Array(256);
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) { const c = [0, 1, 2].map(k => (a === b ? rgb[a][k] : Math.round(enc((LIN[rgb[a][k]] + LIN[rgb[b][k]]) / 2) * 255))); t[a * 16 + b] = ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0; }
    if (tables.size > 60) tables.clear();
    tables.set(p, t);
  }
  return t;
}
/** the red, green and blue of two colours mixed */
export const mixed = (p: ConvPalette, a: number, b: number): [number, number, number] => { const v = mixTable(p)[a * 16 + b]; return [v & 255, (v >> 8) & 255, (v >> 16) & 255]; };
/** The view as a picture: `which` of the two in turn (0, 1), or both as the eye mixes them. NONE is see-through. */
export function viewRgba(v: PaintView, palette: ConvPalette, which: 0 | 1 | null = null): Rgba {
  const t = mixTable(palette), data = new Uint8ClampedArray(v.a.length * 4), out = new Uint32Array(data.buffer), a = which === 1 && v.b ? v.b : v.a, b = which == null && v.b ? v.b : a;
  for (let i = 0; i < out.length; i++) if (a[i] !== NONE) out[i] = t[a[i] * 16 + (b[i] === NONE ? a[i] : b[i])];
  return { width: v.field.w, height: v.field.h, data };
}
