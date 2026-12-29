/* The part of a picture marked in Convert picture (spec 13.5w): drawn with the mouse, moved, pulled at an edge or a corner,
 * or kept in a shape (the C64 screen's, the sprites'). A mark is in the picture's whole pixels and inside it, a pixel at
 * least. And how large the two pictures are shown: in whole pixels of this computer's screen, so that every pixel of a
 * C64's is as wide as the next. Pure, so that the window and the tests share it. */
import type { ConvArea } from '@mimir/core';

export interface Size { width: number; height: number }
export interface Pt { x: number; y: number }
/** the corners and edges a mark is pulled at */
export type Grip = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const GRIPS: readonly Grip[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** the largest w × h of a shape (w / h; null: w and h as they are) inside W × H, whole pixels */
function inside(w: number, h: number, shape: number | null, W: number, H: number): { w: number; h: number } {
  if (shape == null) return { w: clamp(Math.round(w), 1, W), h: clamp(Math.round(h), 1, H) };
  // (a pixel wide and a pixel high at least, and still its shape)
  const wide = Math.min(Math.max(w, 1, shape), W, H * shape);
  return { w: clamp(Math.round(wide), 1, W), h: clamp(Math.round(wide / shape), 1, H) };
}

/** A mark drawn from one place to another (in the picture's pixels, parts of them too): every pixel touched. With a shape
 *  it is as large as the place drawn to asks for, from the first place on. Null: nothing was drawn. */
export function drawnArea(from: Pt, to: Pt, img: Size, shape: number | null): ConvArea | null {
  const W = img.width, H = img.height, a = { x: clamp(from.x, 0, W), y: clamp(from.y, 0, H) }, b = { x: clamp(to.x, 0, W), y: clamp(to.y, 0, H) };
  if (a.x === b.x && a.y === b.y) return null;
  if (shape == null) {
    const x = Math.floor(Math.min(a.x, b.x)), y = Math.floor(Math.min(a.y, b.y));
    return { x: Math.min(x, W - 1), y: Math.min(y, H - 1), w: clamp(Math.ceil(Math.max(a.x, b.x)) - x, 1, W), h: clamp(Math.ceil(Math.max(a.y, b.y)) - y, 1, H) };
  }
  // (it grows from the pixel it was begun on, to the side it is drawn to, as far as the picture goes there)
  const left = to.x < from.x, up = to.y < from.y, ox = left ? Math.ceil(a.x) : Math.floor(a.x), oy = up ? Math.ceil(a.y) : Math.floor(a.y);
  const s = inside(Math.max(Math.ceil(Math.abs(to.x - ox)), Math.ceil(Math.abs(to.y - oy)) * shape), 0, shape, Math.max(1, left ? ox : W - ox), Math.max(1, up ? oy : H - oy));
  return { x: clamp(left ? ox - s.w : ox, 0, W - s.w), y: clamp(up ? oy - s.h : oy, 0, H - s.h), w: s.w, h: s.h };
}

/** a mark moved by so many pixels, as far as the picture goes */
export const movedArea = (a: ConvArea, dx: number, dy: number, img: Size): ConvArea => ({ ...a, x: clamp(Math.round(a.x + dx), 0, Math.max(0, img.width - a.w)), y: clamp(Math.round(a.y + dy), 0, Math.max(0, img.height - a.h)) });

/** A mark pulled at a corner or an edge to a place. With a shape a corner keeps the corner across from it where it is, and
 *  an edge the middle of the edge across. */
export function pulledArea(a: ConvArea, grip: Grip, to: Pt, img: Size, shape: number | null): ConvArea {
  const x1 = a.x + a.w, y1 = a.y + a.h, west = grip.includes('w'), east = grip.includes('e'), north = grip[0] === 'n', south = grip[0] === 's';
  if (shape == null) {
    const l = west ? clamp(Math.round(to.x), 0, x1 - 1) : a.x, r = east ? clamp(Math.round(to.x), a.x + 1, img.width) : x1, t = north ? clamp(Math.round(to.y), 0, y1 - 1) : a.y, b = south ? clamp(Math.round(to.y), a.y + 1, img.height) : y1;
    return { x: l, y: t, w: r - l, h: b - t };
  }
  const w = west ? x1 - to.x : east ? to.x - a.x : 0, h = north ? y1 - to.y : south ? to.y - a.y : 0, want = Math.max(1, (west || east) && (north || south) ? Math.max(w, h * shape) : w || h * shape);
  // (the room there is: to the picture's edge on the side pulled, on both sides of the middle across it)
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2, roomX = west ? x1 : east ? img.width - a.x : 2 * Math.min(cx, img.width - cx), roomY = north ? y1 : south ? img.height - a.y : 2 * Math.min(cy, img.height - cy);
  const s = inside(want, 0, shape, Math.max(1, Math.floor(roomX)), Math.max(1, Math.floor(roomY)));
  return {
    x: clamp(west ? x1 - s.w : east ? a.x : Math.round(cx - s.w / 2), 0, img.width - s.w), y: clamp(north ? y1 - s.h : south ? a.y : Math.round(cy - s.h / 2), 0, img.height - s.h), w: s.w, h: s.h,
  };
}

/** A mark made the shape asked for: as many pixels as before about the same middle, less where the picture ends. */
export function shapedArea(a: ConvArea, img: Size, shape: number): ConvArea {
  // (one that has the shape already is left as it is: both its sizes are whole pixels)
  if (Math.abs(a.w - a.h * shape) <= (1 + shape) / 2 + 1e-6) return a;
  const s = inside(Math.sqrt(a.w * a.h * shape), 0, shape, img.width, img.height);
  return { x: clamp(Math.round(a.x + (a.w - s.w) / 2), 0, img.width - s.w), y: clamp(Math.round(a.y + (a.h - s.h) / 2), 0, img.height - s.h), w: s.w, h: s.h };
}

/** A mark with one of its numbers typed. Its corner's move it, and it gets smaller where the picture ends: the corner is where
 *  it was typed. Its width and height change its size from that corner on, and with a shape the other one goes with them. */
export function typedIn(a: ConvArea, k: 'x' | 'y' | 'w' | 'h', v: number, img: Size, shape: number | null): ConvArea {
  if (k === 'x' || k === 'y') {
    const x = k === 'x' ? clamp(Math.round(v), 0, img.width - 1) : a.x, y = k === 'y' ? clamp(Math.round(v), 0, img.height - 1) : a.y, w = img.width - x, h = img.height - y;
    return { x, y, ...(a.w <= w && a.h <= h ? { w: a.w, h: a.h } : inside(a.w, a.h, shape, w, h)) };
  }
  const W = Math.max(1, img.width - a.x), H = Math.max(1, img.height - a.y);
  return { ...a, ...(shape == null ? inside(k === 'w' ? v : a.w, k === 'h' ? v : a.h, null, W, H) : inside(k === 'w' ? v : v * shape, 0, shape, W, H)) };
}
/** a mark of all of the picture is none */
export const partOf = (a: ConvArea, img: Size): ConvArea | null => (a.w >= img.width && a.h >= img.height ? null : a);

/** How large a picture is shown in a box: so many times its size that each of its pixels is a whole number of the
 *  screen's (`dpr` of them to a pixel of the window's), as large as it fits, `most` at most; one that is too large for the
 *  box at its own size is shown smaller, `whole` or not. */
export function shownScale(pic: Size, box: Size, dpr: number, most = 64, whole = false): number {
  const d = dpr > 0 ? dpr : 1, s = Math.min(box.width / Math.max(1, pic.width), box.height / Math.max(1, pic.height), most), k = Math.floor(s * d + 1e-6);
  if (k >= d || whole) return Math.max(1, k) / d;
  return Math.max(0.01, Math.min(1, s));
}

/** the sizes a picture is shown in, as pixels of the screen to one of its */
const SIZES: readonly number[] = [1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
/** The next size larger (1) or smaller (-1) than `scale`, never so large that a side of the picture is more than 30000
 *  pixels. Null: as large as all of it is seen in the window (`fitted`), which nothing is smaller than. */
export function zoomStep(scale: number, dir: 1 | -1, fitted: number, dpr: number, pic: Size): number | null {
  const d = dpr > 0 ? dpr : 1, now = scale * d, most = Math.max(fitted * d, 30000 / Math.max(1, pic.width, pic.height));
  const next = dir > 0 ? SIZES.find(z => z > now * 1.001 && z <= most) ?? now : [...SIZES].reverse().find(z => z < now * 0.999) ?? now;
  return next / d <= fitted * 1.001 ? null : next / d;
}

/** the least room the picture itself has beside what it is made (px), and under it in a narrow window */
export const SOURCE_WIDE = 320, SOURCE_HIGH = 260;
/** what is over and under a picture made: its caption, the buttons for what is shown, the facts */
const ROUND_IT = 190;
/** How the window's room is shared: the picture itself at the left and what it is made at the right (`right`: how wide), or
 *  under it in a narrow window; and how large what is made is shown (`zoom` 0: as large as there is room for). A screen has
 *  room for twice its size as soon as there is; sprites are smaller, and leave more to the picture. It goes by the room and
 *  the kind alone, never by how many sprites there are: the picture a part is drawn in stays where it is. `border`: a screen
 *  with its borders, 384 pixels wide. */
export function convLayout(room: Size, sprites: boolean, made: Size, zoom: 0 | 1 | 2 | 3, dpr: number, border = false): { beside: boolean; right: number; scale: number } {
  const beside = room.width >= SOURCE_WIDE * 2 + 40, most = room.width - SOURCE_WIDE - 14;
  const right = beside ? Math.floor(Math.min(most, sprites ? Math.max(400, room.width * 0.42) : Math.max(border ? 770 : 642, room.width * 0.55))) : room.width;
  const box = { width: Math.max(1, right - 2), height: Math.max(1, room.height - (beside ? ROUND_IT : SOURCE_HIGH + 60)) };
  return { beside, right, scale: zoom || shownScale(made, box, dpr, 12, true) };
}
