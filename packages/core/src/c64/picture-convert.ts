/* =====================================================================
 * A picture of this computer's (a PNG, a JPEG …: decoded to RGBA by the caller, or by picture-decode.ts) made a C64
 * picture, as the file manager's Convert picture does it (spec 13.5w).
 *
 * All of the picture is taken, or the part of it marked (`area`). It is fitted to the C64's 320 × 200 screen, adjusted
 * (levels, brightness, contrast, gamma, saturation, smoothing, sharpening) and taken to a colour space distances are
 * measured in. Then, for the mode asked for:
 *
 *   hires   320 × 200, two colours an 8×8 cell                                     (Art Studio, Doodle!)
 *   mc      160 × 200, the background and three colours a 4×8 cell                 (Koala Painter, Advanced Art Studio)
 *   mci     two multicolour frames shown in turn, the second a pixel to the right  (Drazlace)
 *   fli     160 × 200, the background, a colour a cell and two more a raster line  (FLI Designer / FLI Graph)
 *   afli    320 × 200, two colours a raster line of a cell                         (AFLI-editor)
 *   ifli    two FLI frames shown in turn, the second a pixel to the right          (Gunpaint, Funpaint 2)
 *
 * Colours are compared in a space made for it (Oklab, CIELAB …), but mixed as light is: what a dither passes on, and
 * the mean of two colours or of two frames, is worked out in linear light, so a dithered area is as bright as the
 * picture's.
 *
 * 1. the picture is dithered with all the colours allowed, as if the C64 had no cells (the `ideal`);
 * 2. each cell (each raster line of it in the FLI modes) gets the colours that draw its ideal pixels best: every
 *    combination of the colours its pixels ask for is tried;
 * 3. the picture is dithered again, each pixel with the colours its cell got.
 * Without dithering step 1 is left out: the cells get the colours nearest their pixels.
 *
 * The modes of two frames (the eye sees the mean of the two): the first frame is made as a picture of its own; the
 * second aims at what the first left undone (the picture plus `mix` of the difference), and then the first again at
 * what the second left. What both frames share (colour RAM; in mci the screen too) is the first frame's.
 *
 * The FLI modes cannot draw the first three columns (the VIC-II has no time to read their colours: the FLI bug):
 * the picture is fitted to the 296 pixels right of them. Nor do the last three raster lines get colours of their own
 * (the VIC-II's bad lines end with raster line $f7, the picture's 197th): they have those of the line above them.
 *
 * What is not of a screen's cells (the picture fitted and adjusted, the colour spaces, the dithers, how far off a
 * picture is) is what sprites and characters are made with too (picture-sprites.ts, picture-chars.ts): it works on
 * frames of any size, with pixels wider or higher than the screen's, and knows what of the picture is see-through.
 * ===================================================================== */
import { picture, writePicture } from './pictures';
import { makePrg } from './prg';
import { C64_RGB, type Rgba } from './rgb-picture';

export type ConvMode = 'hires' | 'mc' | 'mci' | 'fli' | 'afli' | 'ifli';
export type ConvFormat = 'koala' | 'ocp' | 'art' | 'doodle' | 'drl' | 'fli' | 'bml' | 'afl' | 'gun' | 'fp2';
export type ConvDither = 'none' | 'floyd' | 'atkinson' | 'jarvis' | 'stucki' | 'sierra' | 'bayer2' | 'bayer4' | 'bayer8' | 'checker' | 'lines' | 'noise';
export type ConvMetric = 'oklab' | 'lab' | 'yuv' | 'rgb';
/** a palette of Mimir's, or one of the user's own (Paint, spec 10.12): # and its 16 colours, six hexadecimal digits each */
export type ConvPalette = 'pepto' | 'colodore' | `#${string}`;
export type ConvFit = 'fit' | 'fill' | 'stretch' | 'exact' | 'double';

export interface ConvModeInfo { label: string; what: string; /** pixels two wide */ wide: boolean; /** two frames shown in turn */ frames: 1 | 2; /** the first three columns cannot be drawn */ bug: boolean }
export const CONV_MODES: Record<ConvMode, ConvModeInfo> = {
  hires: { label: 'Hires', what: '320 × 200, two colours in each 8×8 cell', wide: false, frames: 1, bug: false },
  mc: { label: 'Multicolour', what: '160 × 200, the background and three colours in each 4×8 cell', wide: true, frames: 1, bug: false },
  mci: { label: 'Multicolour interlace', what: 'two multicolour pictures shown in turn, one a pixel to the right of the other: 320 × 200 and mixed colours, and it flickers', wide: true, frames: 2, bug: false },
  fli: { label: 'FLI', what: '160 × 200, the background, a colour for each cell and two more for each raster line of it; the first 24 pixels are not drawn', wide: true, frames: 1, bug: true },
  afli: { label: 'AFLI (hires FLI)', what: '320 × 200, two colours for each raster line of a cell; the first 24 pixels are not drawn', wide: false, frames: 1, bug: true },
  ifli: { label: 'IFLI (interlaced FLI)', what: 'two FLI pictures shown in turn, one a pixel to the right of the other: 320 × 200 and mixed colours, and it flickers; the first 24 pixels are not drawn', wide: true, frames: 2, bug: true },
};
export const CONV_MODE_LIST: readonly ConvMode[] = ['hires', 'mc', 'fli', 'afli', 'ifli', 'mci'];

export interface ConvFormatInfo {
  label: string; ext: string; mode: ConvMode;
  /** where the program that made it loads it, and the file's length, its load address included */
  load: number; size: number;
  /** the file keeps no background: it is black */
  black?: boolean;
}
export const CONV_FORMATS: Record<ConvFormat, ConvFormatInfo> = {
  art: { label: 'Art Studio', ext: 'art', mode: 'hires', load: 0x2000, size: 9009 },
  doodle: { label: 'Doodle!', ext: 'dd', mode: 'hires', load: 0x5c00, size: 9218 },
  koala: { label: 'Koala Painter', ext: 'kla', mode: 'mc', load: 0x6000, size: 10003 },
  ocp: { label: 'Advanced Art Studio', ext: 'ocp', mode: 'mc', load: 0x2000, size: 10018 },
  // $5800 colour RAM, $5c00 screen, $6000 bitmap 1, $7f40 background, $7f42 the second frame's shift, $8000 bitmap 2
  drl: { label: 'Drazlace', ext: 'drl', mode: 'mci', load: 0x5800, size: 18242 },
  // $3c00 colour RAM, $4000 eight screens of 1 KB, $6000 bitmap
  fli: { label: 'FLI Designer / FLI Graph', ext: 'fli', mode: 'fli', load: 0x3c00, size: 17409, black: true },
  // $3b00 a background for each raster line, $3c00 colour RAM, $4000 eight screens, $6000 bitmap
  bml: { label: 'FLI Graph 2.2 with backgrounds', ext: 'bml', mode: 'fli', load: 0x3b00, size: 17474 },
  // $4000 eight screens, $6000 bitmap
  afl: { label: 'AFLI-editor', ext: 'afl', mode: 'afli', load: 0x4000, size: 16385 },
  // $4000 screens 1, $6000 bitmap 1, $7f4f backgrounds, $8000 colour RAM, $8400 screens 2, $a400 bitmap 2
  gun: { label: 'Gunpaint', ext: 'gun', mode: 'ifli', load: 0x4000, size: 33603 },
  // $3ff0 "FUNPAINT (MT) ", $4000 screens 1, $6000 bitmap 1, $8000 colour RAM, $83e8 screens 2, $a3e8 bitmap 2
  fp2: { label: 'Funpaint 2', ext: 'fp2', mode: 'ifli', load: 0x3ff0, size: 33694, black: true },
};
export const CONV_FORMAT_LIST: readonly ConvFormat[] = ['art', 'doodle', 'koala', 'ocp', 'fli', 'bml', 'afl', 'gun', 'fp2', 'drl'];
/** the formats of a mode, the first the one a mode starts with */
export const convFormatsOf = (mode: ConvMode): ConvFormat[] => CONV_FORMAT_LIST.filter(f => CONV_FORMATS[f].mode === mode);
/** "Koala Painter (.kla)" */
export const convFormatName = (f: ConvFormat): string => `${CONV_FORMATS[f].label} (.${CONV_FORMATS[f].ext})`;
/** the name a picture's file gets: the picture's own with the format's extension */
export const convFileName = (source: string, f: ConvFormat): string => `${source.replace(/\.[^.\\/]*$/, '') || 'picture'}.${CONV_FORMATS[f].ext}`;

export const CONV_DITHERS: { value: ConvDither; label: string; what: string }[] = [
  { value: 'none', label: 'None', what: 'each pixel the nearest colour its cell has' },
  { value: 'floyd', label: 'Floyd–Steinberg', what: 'error diffusion: what a pixel is off by goes to its neighbours' },
  { value: 'atkinson', label: 'Atkinson', what: 'error diffusion that lets a quarter of the error go: cleaner, more contrast' },
  { value: 'jarvis', label: 'Jarvis, Judice and Ninke', what: 'error diffusion over twelve neighbours: smoother, softer' },
  { value: 'stucki', label: 'Stucki', what: 'error diffusion over twelve neighbours, a little sharper than Jarvis' },
  { value: 'sierra', label: 'Sierra Lite', what: 'error diffusion over three neighbours: the least it can be' },
  { value: 'bayer2', label: 'Ordered 2×2', what: 'a fixed pattern of 2×2 pixels: five levels between two colours' },
  { value: 'bayer4', label: 'Ordered 4×4', what: 'a fixed pattern of 4×4 pixels: 17 levels between two colours' },
  { value: 'bayer8', label: 'Ordered 8×8', what: 'a fixed pattern of 8×8 pixels: 65 levels between two colours' },
  { value: 'checker', label: 'Checkerboard', what: 'two colours are mixed as a checkerboard, or not at all: as pictures are drawn by hand' },
  { value: 'lines', label: 'Raster lines', what: 'two colours are mixed as every other raster line: a PAL screen blends them' },
  { value: 'noise', label: 'Noise', what: 'a pattern with no order to see' },
];
export const CONV_METRICS: { value: ConvMetric; label: string; what: string }[] = [
  { value: 'oklab', label: 'Oklab', what: 'colours compared as the eye sees them (Oklab)' },
  { value: 'lab', label: 'CIELAB', what: 'colours compared as the eye sees them (CIE L*a*b*)' },
  { value: 'yuv', label: 'YUV', what: 'brightness and the two colour signals of a PAL picture' },
  { value: 'rgb', label: 'RGB', what: 'red, green and blue compared as numbers' },
];
export const CONV_FITS: { value: ConvFit; label: string; what: string }[] = [
  { value: 'fit', label: 'Fit: all of it', what: 'all of the picture, its shape kept, black where it does not reach' },
  { value: 'fill', label: 'Fill: cut to the screen', what: 'the whole screen filled, its shape kept: what does not fit is cut off at both ends' },
  { value: 'stretch', label: 'Stretch', what: 'the whole screen filled with all of the picture: its shape changes' },
  { value: 'exact', label: 'Pixel for pixel', what: 'a pixel of the picture a pixel of the C64 (two for a picture 160 wide or narrower), in the middle of the screen' },
];
/** Colodore's colours (colodore.com, as it starts) */
const COLODORE: readonly (readonly [number, number, number])[] = [
  [0x00, 0x00, 0x00], [0xff, 0xff, 0xff], [0x81, 0x33, 0x38], [0x75, 0xce, 0xc8], [0x8e, 0x3c, 0x97], [0x56, 0xac, 0x4d], [0x2e, 0x2c, 0x9b], [0xed, 0xf1, 0x71],
  [0x8e, 0x50, 0x29], [0x55, 0x38, 0x00], [0xc4, 0x6c, 0x71], [0x4a, 0x4a, 0x4a], [0x7b, 0x7b, 0x7b], [0xa9, 0xff, 0x9f], [0x70, 0x6d, 0xeb], [0xb2, 0xb2, 0xb2],
];
/** the C64's 16 colours, each red, green and blue */
export type Colors16 = readonly (readonly [number, number, number])[];
export const CONV_PALETTES: Record<'pepto' | 'colodore', { label: string; rgb: Colors16 }> = {
  pepto: { label: 'Pepto (as Mimir and VICE show them)', rgb: C64_RGB },
  colodore: { label: 'Colodore', rgb: COLODORE },
};
const OWN = /^#[0-9a-f]{96}$/, owns = new Map<string, Colors16>();
/** whether `v` names a palette: one of Mimir's, or 16 colours of somebody's own */
export const isConvPalette = (v: unknown): v is ConvPalette => typeof v === 'string' && (Object.hasOwn(CONV_PALETTES, v) || OWN.test(v));
/** the colours of a palette (one that is none: Pepto's) */
export function convColors(p: ConvPalette): Colors16 {
  if (p[0] !== '#') return CONV_PALETTES[p as 'pepto']?.rgb ?? C64_RGB;
  let c = owns.get(p);
  if (!c) { if (!OWN.test(p)) return C64_RGB; c = Array.from({ length: 16 }, (_, i) => [0, 2, 4].map(k => parseInt(p.slice(1 + i * 6 + k, 3 + i * 6 + k), 16)) as unknown as readonly [number, number, number]); owns.set(p, c); }
  return c;
}
/** 16 colours as the name of a palette */
export const ownPalette = (rgb: Colors16): ConvPalette => `#${Array.from({ length: 16 }, (_, i) => [0, 1, 2].map(k => Math.max(0, Math.min(255, Math.round(rgb[i]?.[k] ?? 0))).toString(16).padStart(2, '0')).join('')).join('')}`;

/** a part of a picture, in its pixels: from column x and row y on, w × h of them */
export interface ConvArea { x: number; y: number; w: number; h: number }
/** The part marked in a picture, in whole pixels and inside it, one pixel at least; none marked: all of the picture. */
export function convArea(img: { width: number; height: number }, a?: ConvArea | null): ConvArea {
  const W = Math.max(1, img.width), H = Math.max(1, img.height);
  if (!a) return { x: 0, y: 0, w: W, h: H };
  const x = Math.max(0, Math.min(W - 1, Math.round(a.x))), y = Math.max(0, Math.min(H - 1, Math.round(a.y)));
  return { x, y, w: Math.max(1, Math.min(W, Math.round(a.x + a.w)) - x), h: Math.max(1, Math.min(H, Math.round(a.y + a.h)) - y) };
}

/** What every conversion of a picture is asked: which part of it, how it is fitted and adjusted, how colours are
 *  compared and dithered. */
export interface ConvBase {
  /** the part of the picture that is converted; null: all of it */
  area: ConvArea | null;
  fit: ConvFit;
  dither: ConvDither;
  /** how much of the dither: 0 (none) to 1 */
  strength: number;
  metric: ConvMetric;
  palette: ConvPalette;
  /** how much brightness counts beside colour when two colours are compared: 1 as the colour space has it, 0.25 to 4 */
  luma: number;
  /** the colours the picture may use: bit n set for colour n (fewer than two: all of them) */
  colors: number;
  /** -1 to 1 each, 0 as it is */
  brightness: number; contrast: number; saturation: number;
  /** 0.4 to 2.5, 1 as it is: above 1 the middle tones get brighter */
  gamma: number;
  /** 0 to 1 */
  sharpen: number; smooth: number;
  /** the darkest of the picture made black and the brightest white */
  levels: boolean;
}
export interface ConvOptions extends ConvBase {
  format: ConvFormat;
  /** the background ($d021) of the modes that have one; null: the one the picture is drawn best with */
  bg: number | null;
  /** two frames: how much the second makes up for what the first is off by, 0 to 1 (more: more colours, more flicker) */
  mix: number;
}
export const CONV_BASE: ConvBase = {
  area: null, fit: 'fit', dither: 'floyd', strength: 0.75, metric: 'oklab', palette: 'pepto', luma: 1, colors: 0xffff,
  brightness: 0, contrast: 0, saturation: 0, gamma: 1, sharpen: 0, smooth: 0, levels: false,
};
export const CONV_DEFAULTS: ConvOptions = { ...CONV_BASE, format: 'koala', bg: null, mix: 0.6 };

/** A converted picture, as the C64 has it in memory. */
export interface ConvPicture {
  mode: ConvMode;
  /** 8000 bytes; `bitmap2`: the second frame's, shown a pixel to the right */
  bitmap: Uint8Array; bitmap2?: Uint8Array;
  /** screens of 1000 bytes: one, or eight in the FLI modes (one for each raster line of a cell) */
  screens: Uint8Array[]; screens2?: Uint8Array[];
  /** colour RAM, 1000 nibbles (the multicolour modes) */
  color: Uint8Array;
  bg: number;
  /** a background for each raster line, 197 of them (a FLI file of another program's; missing: `bg` on every one) */
  bgs?: Uint8Array;
}
export interface ConvResult {
  picture: ConvPicture;
  /** how far what the C64 shows is from the picture asked for: the mean distance of a pixel, 0 (the same) to 100
   *  (black for white) */
  diff: number;
}

const W = 320, H = 200, N = W * H, COLS = 40, BUG = 3;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const enc = (l: number): number => (l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055);
/** a byte of red, green or blue as linear light, 0 to 1 */
export const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255));

/* ---- the picture fitted to what it becomes ---- */

/** What a picture is fitted to: w × h pixels, each `ax` × `ay` of the screen's (a multicolour pixel is two wide), the
 *  first `left` columns left alone. Taken pixel for pixel, the picture starts on a multiple of `grid` pixels (across, down), and one
 *  `narrow` pixels wide or less is a multicolour drawing: each of its pixels is two wide. */
export interface ConvFrame {
  w: number; h: number; left: number; ax: number; ay: number; grid: readonly [number, number]; narrow?: number;
  /** The picture lies freely over the frame (border sprites, picture-border.ts): fitted to the part `room` of it, made `size`
   *  times as large, moved `x` and `y` pixels from the middle of it, in steps of `step` pixels across; none of it is cut
   *  but by the frame's edges. Taken pixel for pixel it starts on a cell of the screen, if there is one: its top left is
   *  `cells`. */
  free?: { room: ConvArea; size: number; x: number; y: number; step: number; cells?: readonly [number, number] };
}
/** the C64's screen, the first `left` columns left alone */
export const screenFrame = (left: number): ConvFrame => ({ w: W, h: H, left, ax: 1, ay: 1, grid: [8, 8], narrow: 160 });
/** What of a picture is left see-through: what is transparent in it, and with `key` that colour too, and those near it:
 *  `near` 0 only the colour itself, 1 every one. (Without a ConvClear, what is transparent is black.) */
export interface ConvClear { key: readonly [number, number, number] | null; near: number }
/** where the picture lands: columns x0 to x1 (exclusive), rows y0 to y1 */
export interface Rect { x0: number; y0: number; x1: number; y1: number }
interface Fitted { key: string; lin: Float32Array; rect: Rect; cover: Float32Array | null }
const fits = new WeakMap<object, Fitted>();
/** the distance from black to white in red, green and blue */
const RGB_FAR = 255 * Math.sqrt(3);

/** Where a picture's part lands in a frame, and what of it: the part (sx, sy, sw, sh) of the picture is drawn over (dx, dy,
 *  dw, dh) of the screen's pixels. */
export interface ConvPlace { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }
export function placed(img: { width: number; height: number }, fit: ConvFit, area: ConvArea | null, fr: ConvFrame): ConvPlace {
  const p = convArea(img, area), { ax, ay } = fr, left = fr.left * ax, sa = fr.w * ax, ah = fr.h * ay, aw = sa - left;
  if (fr.free) {
    const { room, size, step, cells } = fr.free, own = fit === 'exact' || fit === 'double', s = own ? ay : fit === 'fill' ? Math.max(room.w / p.w, room.h / p.h) : Math.min(room.w / p.w, room.h / p.h);
    const kx = own && (fit === 'double' || Math.max(1, img.width) <= (fr.narrow ?? 0)) ? 2 * ax : own ? ax : s, whole = (v: number, by: number) => Math.max(by, by * Math.round(v / by));
    const dw = whole((fit === 'stretch' ? room.w : p.w * kx) * size, step), dh = whole((fit === 'stretch' ? room.h : p.h * s) * size, ay);
    let dx = room.x + (room.w - dw) / 2, dy = room.y + (room.h - dh) / 2;
    if (cells && own && size === 1 && dw <= W && dh <= H) { dx = cells[0] + 8 * Math.floor((dx - cells[0]) / 8); dy = cells[1] + 8 * Math.floor((dy - cells[1]) / 8); }
    return { sx: p.x, sy: p.y, sw: p.w, sh: p.h, dx: step * Math.floor((dx + fr.free.x) / step), dy: ay * Math.floor((dy + fr.free.y) / ay), dw, dh };
  }
  let sx = p.x, sy = p.y, sw = p.w, sh = p.h, dx = left, dy = 0, dw = aw, dh = ah;
  if (fit === 'exact' || fit === 'double') {
    const kx = ax * (fit === 'double' || Math.max(1, img.width) <= (fr.narrow ?? 0) ? 2 : 1);
    dw = Math.min(sa, p.w * kx); dh = Math.min(ah, p.h * ay); sw = dw / kx; sh = dh / ay;
    sx = p.x + Math.floor((p.w - sw) / 2); sy = p.y + Math.floor((p.h - sh) / 2);
    // (in the middle, on a cell's edge, or a sprite's, so that a drawing made for the C64 keeps its cells and its sprites)
    const [gx, gy] = fr.grid;
    dx = Math.floor((sa - dw) / (2 * ax * gx)) * ax * gx; dy = Math.floor((ah - dh) / (2 * ay * gy)) * ay * gy;
  } else if (fit === 'fit') {
    const s = Math.min(aw / p.w, ah / p.h);
    dw = Math.max(1, Math.round(p.w * s)); dh = Math.max(1, Math.round(p.h * s));
    dx = left + Math.floor((aw - dw) / 2); dy = Math.floor((ah - dh) / 2);
  } else if (fit === 'fill') {
    const s = Math.max(aw / p.w, ah / p.h);
    sw = aw / s; sh = ah / s; sx = p.x + (p.w - sw) / 2; sy = p.y + (p.h - sh) / 2;
  }
  return { sx, sy, sw, sh, dx, dy, dw, dh };
}
/** A move of a picture that lies freely, at `p` before it, that leaves some of it in `room`: at least 16 of its pixels, or all
 *  it has, each way. */
export function stillSeen(p: ConvPlace, room: ConvArea, to: { x: number; y: number }): { x: number; y: number } {
  const hold = (at: number, n: number, from: number, size: number, v: number) => { const k = Math.min(16, n); return Math.max(from + k - n - at, Math.min(from + size - k - at, Math.round(v))); };
  return { x: hold(p.dx, p.dw, room.x, room.w, to.x), y: hold(p.dy, p.dh, room.y, room.h, to.y) };
}

/** The picture's part `area` as w × h pixels of linear light (red, green, blue: 0 to 1), each the mean of what it
 *  covers of the picture; black where the picture does not reach. With `clear`, `cover` has how much of each pixel is
 *  drawn (0 to 1; under a half: it is see-through), and its light is the mean of that. Kept for the picture's next
 *  conversion. */
function fitted(img: Rgba, fit: ConvFit, area: ConvArea | null, fr: ConvFrame, clear: ConvClear | null): Fitted {
  const p = convArea(img, area), id = [fit, p.x, p.y, p.w, p.h, img.width, img.height, fr.w, fr.h, fr.left, fr.ax, fr.ay, fr.grid, fr.free ? JSON.stringify(fr.free) : '', clear ? `${clear.key}/${clear.near}` : '-'].join('|'), was = fits.get(img.data);
  if (was && was.key === id) return was;
  const out = new Float32Array(fr.w * fr.h * 3), cover = clear ? new Float32Array(fr.w * fr.h) : null, { ax, ay } = fr, iw = Math.max(1, img.width);
  const { sx, sy, sw, sh, dx, dy, dw, dh } = placed(img, fit, area, fr);
  const kx = sw / dw, ky = sh / dh, d = img.data, ex = p.x + p.w, ey = p.y + p.h, full = ax * kx * ay * ky;
  // (what lies past the frame's edges is not drawn)
  const inside = (v: number, n: number) => Math.max(0, Math.min(n, v)), rect: Rect = { x0: inside(Math.floor(dx / ax), fr.w), y0: inside(Math.floor(dy / ay), fr.h), x1: inside(Math.ceil((dx + dw) / ax), fr.w), y1: inside(Math.ceil((dy + dh) / ay), fr.h) };
  const key = clear?.key ?? null, k0 = key ? key[0] : 0, k1 = key ? key[1] : 0, k2 = key ? key[2] : 0, far = key ? Math.pow(Math.min(1, Math.max(0, clear!.near)) * RGB_FAR, 2) : -1;
  for (let y = rect.y0; y < rect.y1; y++) {
    const v0 = sy + (Math.max(dy, y * ay) - dy) * ky, v1 = Math.min(ey, sy + (Math.min(dy + dh, (y + 1) * ay) - dy) * ky), ya = Math.max(p.y, Math.floor(v0)), yb = Math.min(ey, Math.ceil(v1));
    for (let x = rect.x0; x < rect.x1; x++) {
      const u0 = sx + (Math.max(dx, x * ax) - dx) * kx, u1 = Math.min(ex, sx + (Math.min(dx + dw, (x + 1) * ax) - dx) * kx), xa = Math.max(p.x, Math.floor(u0)), xb = Math.min(ex, Math.ceil(u1));
      let r = 0, g = 0, b = 0, n = 0, seen = 0;
      for (let yy = ya; yy < yb; yy++) {
        const wy = Math.min(yy + 1, v1) - Math.max(yy, v0);
        if (wy <= 0) continue;
        for (let xx = xa; xx < xb; xx++) {
          const wt = (Math.min(xx + 1, u1) - Math.max(xx, u0)) * wy;
          if (wt <= 0) continue;
          const o = (yy * iw + xx) * 4;
          n += wt;
          if (key) { const e0 = d[o] - k0, e1 = d[o + 1] - k1, e2 = d[o + 2] - k2; if (e0 * e0 + e1 * e1 + e2 * e2 <= far) continue; }
          const a = wt * d[o + 3] / 255;
          r += LIN[d[o]] * a; g += LIN[d[o + 1]] * a; b += LIN[d[o + 2]] * a; seen += a;
        }
      }
      const by = cover ? seen : n, i = y * fr.w + x;
      if (by > 0) { out[i * 3] = r / by; out[i * 3 + 1] = g / by; out[i * 3 + 2] = b / by; }
      if (cover) cover[i] = seen / full;
    }
  }
  const f: Fitted = { key: id, lin: out, rect, cover };
  fits.set(img.data, f);
  return f;
}

/** a blur of the picture's part of a frame `w` pixels wide: 1-2-1 across, then down, the edge's pixels repeated (what is
 *  see-through is an edge too) */
export function blurred(g: Float32Array, r: Rect, w: number, cover: Float32Array | null = null): Float32Array {
  const t = new Float32Array(g.length), out = new Float32Array(g), row = w * 3;
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    const i = y * w + x, o = i * 3;
    let a = x > r.x0 ? o - 3 : o, b = x < r.x1 - 1 ? o + 3 : o;
    if (cover) { if (a !== o && cover[i - 1] < 0.5) a = o; if (b !== o && cover[i + 1] < 0.5) b = o; }
    for (let c = 0; c < 3; c++) t[o + c] = (g[a + c] + 2 * g[o + c] + g[b + c]) / 4;
  }
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    const i = y * w + x, o = i * 3;
    let a = y > r.y0 ? o - row : o, b = y < r.y1 - 1 ? o + row : o;
    if (cover) { if (a !== o && cover[i - w] < 0.5) a = o; if (b !== o && cover[i + w] < 0.5) b = o; }
    for (let c = 0; c < 3; c++) out[o + c] = (t[a + c] + 2 * t[o + c] + t[b + c]) / 4;
  }
  return out;
}

/** The picture a conversion aims at: fitted and adjusted, w × h pixels of red, green and blue as a screen has them
 *  (0 to 1; `light`: as linear light), where it landed, and how much of each pixel is drawn (null: all of every one). */
export interface Aimed { g: Float32Array; rect: Rect; cover: Float32Array | null }
export function aimed(img: Rgba, o: ConvBase, fr: ConvFrame, light = false, clear: ConvClear | null = null): Aimed {
  const f = fitted(img, o.fit, o.area, fr, clear), r = f.rect, w = fr.w, cover = f.cover, g = new Float32Array(f.lin.length);
  for (let i = 0; i < g.length; i++) g[i] = enc(f.lin[i]);
  const each = (fn: (o: number) => void) => { for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) if (!cover || cover[y * w + x] > 0) fn((y * w + x) * 3); };
  const lum = (i: number) => 0.299 * g[i] + 0.587 * g[i + 1] + 0.114 * g[i + 2];
  if (o.levels) {
    // the darkest and the brightest half per cent are let go
    const hist = new Uint32Array(256);
    let n = 0;
    each((i) => { hist[Math.round(clamp01(lum(i)) * 255)]++; n++; });
    let lo = 0, hi = 255;
    for (let s = 0; lo < 255 && (s += hist[lo]) <= n * 0.005;) lo++;
    for (let s = 0; hi > 0 && (s += hist[hi]) <= n * 0.005;) hi--;
    if (hi - lo > 8) { const a = lo / 255, k = 255 / (hi - lo); each((i) => { for (let c = 0; c < 3; c++) g[i + c] = (g[i + c] - a) * k; }); }
  }
  const br = o.brightness * 0.5, co = o.contrast >= 0 ? 1 + 2 * o.contrast : 1 + o.contrast, ga = 1 / Math.min(2.5, Math.max(0.4, o.gamma || 1)), sa = 1 + o.saturation;
  if (br || co !== 1 || ga !== 1 || sa !== 1) each((i) => {
    for (let c = 0; c < 3; c++) { let v = clamp01((g[i + c] - 0.5) * co + 0.5 + br); if (ga !== 1) v = Math.pow(v, ga); g[i + c] = v; }
    if (sa !== 1) { const y = lum(i); for (let c = 0; c < 3; c++) g[i + c] = y + (g[i + c] - y) * sa; }
  });
  if (o.smooth > 0) { const b = blurred(blurred(g, r, w, cover), r, w, cover), a = Math.min(1, o.smooth); each((i) => { for (let c = 0; c < 3; c++) g[i + c] += (b[i + c] - g[i + c]) * a; }); }
  if (o.sharpen > 0) { const b = blurred(g, r, w, cover), a = 2 * Math.min(1, o.sharpen); each((i) => { for (let c = 0; c < 3; c++) g[i + c] += (g[i + c] - b[i + c]) * a; }); }
  each((i) => { for (let c = 0; c < 3; c++) g[i + c] = light ? lin(clamp01(g[i + c])) : clamp01(g[i + c]); });
  return { g, rect: r, cover };
}

/* ---- colours as distances are measured between them ---- */

/** a colour (red, green and blue as linear light, 0 to 1) written at out[o…o+2] in the space distances are measured
 *  in: brightness first (black 0, white 1 before `luma`), then two axes of colour */
type Space = (r: number, g: number, b: number, out: Float32Array, o: number) => void;
function spaceOf(metric: ConvMetric, luma: number): Space {
  const k = Math.min(4, Math.max(0.25, luma || 1));
  if (metric === 'rgb') return (R, G, B, out, o) => { const r = enc(R), g = enc(G), b = enc(B); out[o] = k * (r + g + b) / 3; out[o + 1] = (r - g) / Math.sqrt(6); out[o + 2] = (r + g - 2 * b) / Math.sqrt(18); };
  if (metric === 'yuv') return (R, G, B, out, o) => { const r = enc(R), g = enc(G), b = enc(B), y = 0.299 * r + 0.587 * g + 0.114 * b; out[o] = k * y; out[o + 1] = 0.492 * (b - y); out[o + 2] = 0.877 * (r - y); };
  if (metric === 'lab') {
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return (R, G, B, out, o) => {
      const fx = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047), fy = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B), fz = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883);
      out[o] = k * (1.16 * fy - 0.16); out[o + 1] = 5 * (fx - fy); out[o + 2] = 2 * (fy - fz);
    };
  }
  // (Oklab takes the darkest colours for brighter than they are seen: a grey of 30 in 255 would be nearer the C64's
  // dark grey than black. Its brightness is put right as its maker did for Okhsl (Ottosson's Lr), which has black, a
  // dark grey and a middle grey as far apart as CIELAB has them)
  const K1 = 0.206, K2 = 0.03, K3 = (1 + K1) / (1 + K2);
  const toe = (v: number): number => { const t = K3 * v - K1; return 0.5 * (t + Math.sqrt(t * t + 4 * K2 * K3 * Math.max(0, v))); };
  return (R, G, B, out, o) => {
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    out[o] = k * toe(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s); out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s; out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  };
}

/** the steps between two colours an ordered dither mixes them in */
export const STEPS = 16;
/** what a conversion works with: the palette as light (`L`) and in the space (`P`), the squared distances between
 *  its colours there (`D`), every two of them mixed as light in STEPS steps, in the space (`M`: at
 *  ((a * 16 + b) * (STEPS + 1) + step) * 3), and the colours allowed */
export interface Ctx {
  o: ConvBase; space: Space;
  L: Float32Array; P: Float32Array; D: Float32Array; M: Float32Array;
  allowed: number[];
}
export function ctxOf(o: ConvBase): Ctx {
  const rgb = convColors(o.palette), space = spaceOf(o.metric, o.luma);
  const L = new Float32Array(48), P = new Float32Array(48), D = new Float32Array(256), M = new Float32Array(256 * (STEPS + 1) * 3);
  for (let c = 0; c < 16; c++) { for (let k = 0; k < 3; k++) L[c * 3 + k] = LIN[rgb[c][k]]; space(L[c * 3], L[c * 3 + 1], L[c * 3 + 2], P, c * 3); }
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
    const d0 = P[a * 3] - P[b * 3], d1 = P[a * 3 + 1] - P[b * 3 + 1], d2 = P[a * 3 + 2] - P[b * 3 + 2];
    D[a * 16 + b] = d0 * d0 + d1 * d1 + d2 * d2;
    for (let q = 0; q <= STEPS; q++) { const m = (k: number) => L[a * 3 + k] + (L[b * 3 + k] - L[a * 3 + k]) * q / STEPS; space(m(0), m(1), m(2), M, ((a * 16 + b) * (STEPS + 1) + q) * 3); }
  }
  let allowed = [...Array(16).keys()].filter(c => (o.colors >> c) & 1);
  if (allowed.length < 2) allowed = [...Array(16).keys()];
  return { o, space, L, P, D, M, allowed };
}

/* ---- dithering ---- */

/** a picture to draw: w × h pixels of linear light */
export interface Layer { w: number; h: number; t: Float32Array }

export const KERNELS: Partial<Record<ConvDither, readonly (readonly [number, number, number])[]>> = {
  floyd: [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
  atkinson: [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]],
  jarvis: [[1, 0, 7 / 48], [2, 0, 5 / 48], [-2, 1, 3 / 48], [-1, 1, 5 / 48], [0, 1, 7 / 48], [1, 1, 5 / 48], [2, 1, 3 / 48], [-2, 2, 1 / 48], [-1, 2, 3 / 48], [0, 2, 5 / 48], [1, 2, 3 / 48], [2, 2, 1 / 48]],
  stucki: [[1, 0, 8 / 42], [2, 0, 4 / 42], [-2, 1, 2 / 42], [-1, 1, 4 / 42], [0, 1, 8 / 42], [1, 1, 4 / 42], [2, 1, 2 / 42], [-2, 2, 1 / 42], [-1, 2, 2 / 42], [0, 2, 4 / 42], [1, 2, 2 / 42], [2, 2, 1 / 42]],
  sierra: [[1, 0, 2 / 4], [-1, 1, 1 / 4], [0, 1, 1 / 4]],
};
/** a Bayer matrix of n × n (a power of two): the order its places are filled in, as thresholds between 0 and 1 */
function bayer(n: number): Float32Array {
  let m = [0], size = 1;
  while (size < n) {
    const next = new Array<number>(4 * size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = 4 * m[y * size + x];
      next[y * 2 * size + x] = v; next[y * 2 * size + x + size] = v + 2; next[(y + size) * 2 * size + x] = v + 3; next[(y + size) * 2 * size + x + size] = v + 1;
    }
    m = next; size *= 2;
  }
  return Float32Array.from(m, v => (v + 0.5) / (n * n));
}
const BAYER = { bayer2: bayer(2), bayer4: bayer(4), bayer8: bayer(8) };
/** the threshold of an ordered dither at a pixel, between 0 and 1 */
export function thresholdOf(d: ConvDither): (x: number, y: number) => number {
  if (d === 'bayer2' || d === 'bayer4' || d === 'bayer8') { const m = BAYER[d], n = d === 'bayer2' ? 2 : d === 'bayer4' ? 4 : 8; return (x, y) => m[(y & (n - 1)) * n + (x & (n - 1))]; }
  if (d === 'checker') return (x, y) => ((x + y) & 1 ? 0.75 : 0.25);
  if (d === 'lines') return (_x, y) => (y & 1 ? 0.75 : 0.25);
  // (interleaved gradient noise)
  return (x, y) => { const v = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1); return Math.min(0.999, Math.max(0.001, v - Math.floor(v))); };
}
/** how much a dither's grain counts beside being off in colour, when an ordered dither picks the two colours to mix */
export const GRAIN = 0.1;

/** how much red, green and blue are of the brightness of light */
export const WR = 0.2126, WG = 0.7152, WB = 0.0722;

/** half the most two colours of a set differ, as light: more error than that a pixel is not handed, so what its
 *  cell's colours cannot draw does not pile up and spill into the cells beside it */
const reaches = new WeakMap<object, number>();
export function reachOf(c: Ctx, set: ArrayLike<number>): number {
  let r = reaches.get(set);
  if (r != null) return r;
  r = 0;
  for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) {
    const a = set[i] * 3, b = set[j] * 3, d = Math.hypot(c.L[a] - c.L[b], c.L[a + 1] - c.L[b + 1], c.L[a + 2] - c.L[b + 2]);
    if (d > r) r = d;
  }
  r = r / 2 + 0.02;
  reaches.set(set, r);
  return r;
}

/**
 * The layer drawn with the palette: for each pixel the colour chosen among those of its set (`sets[setOf[i]]`; a set
 * of one colour is a pixel that is not drawn: it takes that colour and passes nothing on). Error diffusion goes
 * down the rows, to the right and to the left in turn: a pixel takes the colour nearest it in the space, and what it
 * is off by as light goes to its neighbours. An ordered dither mixes, at each pixel, the two colours of the set whose
 * mix as light comes nearest it, as much of each as it takes.
 */
export function dithered(c: Ctx, l: Layer, sets: ArrayLike<number>[], setOf: Int32Array): Uint8Array {
  const { w, h, t } = l, n = w * h, out = new Uint8Array(n), { P, D, L, M } = c, v = new Float32Array(3);
  const s = Math.min(1, Math.max(0, c.o.strength)), how = s > 0 ? c.o.dither : 'none', kern = KERNELS[how];
  if (how === 'none' || kern) {
    const e = kern ? new Float32Array(n * 3) : null;
    for (let y = 0; y < h; y++) {
      const rev = !!e && (y & 1) === 1;
      for (let j = 0; j < w; j++) {
        const x = rev ? w - 1 - j : j, i = y * w + x, set = sets[setOf[i]];
        if (set.length === 1) { out[i] = set[0]; continue; }
        let r = t[i * 3], g = t[i * 3 + 1], b = t[i * 3 + 2];
        if (e) {
          let e0 = e[i * 3] * s, e1 = e[i * 3 + 1] * s, e2 = e[i * 3 + 2] * s;
          // (what is off in brightness and what is off in colour are held back each on its own: a colour the palette
          // does not have, a clear blue drawn with greys, is off in colour at every pixel, and that must not take the
          // room of the brightness, which the dither can draw)
          const max = reachOf(c, set), lum = WR * e0 + WG * e1 + WB * e2, k = lum > max ? max / lum : lum < -max ? -max / lum : 1;
          const c0 = e0 - lum, c1 = e1 - lum, c2 = e2 - lum, m = c0 * c0 + c1 * c1 + c2 * c2, f = m > max * max ? max / Math.sqrt(m) : 1;
          e0 = lum * k + c0 * f; e1 = lum * k + c1 * f; e2 = lum * k + c2 * f;
          r = clamp01(r + e0); g = clamp01(g + e1); b = clamp01(b + e2);
        }
        c.space(r, g, b, v, 0);
        let best = set[0], bd = Infinity;
        for (let k = 0; k < set.length; k++) {
          const p = set[k] * 3, d0 = v[0] - P[p], d1 = v[1] - P[p + 1], d2 = v[2] - P[p + 2], dd = d0 * d0 + d1 * d1 + d2 * d2;
          if (dd < bd) { bd = dd; best = set[k]; }
        }
        out[i] = best;
        if (!e) continue;
        const q0 = r - L[best * 3], q1 = g - L[best * 3 + 1], q2 = b - L[best * 3 + 2];
        for (let k = 0; k < kern!.length; k++) {
          const xx = x + (rev ? -kern![k][0] : kern![k][0]), yy = y + kern![k][1];
          if (xx < 0 || xx >= w || yy >= h) continue;
          const o = (yy * w + xx) * 3, wt = kern![k][2];
          e[o] += q0 * wt; e[o + 1] += q1 * wt; e[o + 2] += q2 * wt;
        }
      }
    }
    return out;
  }
  const thr = thresholdOf(how);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, set = sets[setOf[i]];
    if (set.length === 1) { out[i] = set[0]; continue; }
    const r = t[i * 3], g = t[i * 3 + 1], b = t[i * 3 + 2];
    c.space(r, g, b, v, 0);
    let ba = set[0], bb = set[0], bq = 0, bc = Infinity;
    for (let m = 0; m < set.length; m++) {
      const a = set[m], pa = a * 3, d0 = v[0] - P[pa], d1 = v[1] - P[pa + 1], d2 = v[2] - P[pa + 2], da = d0 * d0 + d1 * d1 + d2 * d2;
      if (da < bc) { bc = da; ba = bb = a; bq = 0; }
      for (let k = m + 1; k < set.length; k++) {
        const bk = set[k], pb = bk * 3;
        if (bk === a) continue;
        // how much of the second it takes: where the pixel lies between the two as light, each of red, green and
        // blue counted as much as it is of the brightness (a colour the palette does not have lies beside the line
        // between the two: it is drawn as bright as it is)
        const x0 = L[pb] - L[pa], x1 = L[pb + 1] - L[pa + 1], x2 = L[pb + 2] - L[pa + 2], len = WR * x0 * x0 + WG * x1 * x1 + WB * x2 * x2;
        if (len < 1e-9) continue;
        const step = Math.round((STEPS * (WR * (r - L[pa]) * x0 + WG * (g - L[pa + 1]) * x1 + WB * (b - L[pa + 2]) * x2)) / len);
        if (step <= 0 || step >= STEPS) continue;
        const mo = ((a * 16 + bk) * (STEPS + 1) + step) * 3, m0 = v[0] - M[mo], m1 = v[1] - M[mo + 1], m2 = v[2] - M[mo + 2], q = step / STEPS;
        // (the grain: two colours far apart show as a pattern, and a few pixels of one among many of the other show
        // most, as dots; half of each is the calmest a mix gets)
        const err = m0 * m0 + m1 * m1 + m2 * m2 + GRAIN * (Math.abs(q - 0.5) + 0.5) * D[a * 16 + bk];
        if (err < bc) { bc = err; ba = a; bb = bk; bq = q; }
      }
    }
    out[i] = 0.5 + (thr(x, y) - 0.5) * s < bq ? bb : ba;
  }
  return out;
}

/* ---- the colours of the cells ---- */

/** what each pixel of a layer costs drawn with each of the 16 colours (16 numbers a pixel): with a dither, how far
 *  each colour is from the one the pixel has in the layer dithered with all the colours allowed; without, how far it
 *  is from the pixel itself */
export function costsOf(c: Ctx, l: Layer): Float32Array {
  const n = l.w * l.h, pc = new Float32Array(n * 16), { P, D } = c;
  if (c.o.dither !== 'none' && c.o.strength > 0) {
    const ideal = dithered(c, l, [c.allowed], n <= N ? ZEROS.subarray(0, n) : new Int32Array(n));
    for (let i = 0; i < n; i++) pc.set(D.subarray(ideal[i] * 16, ideal[i] * 16 + 16), i * 16);
    return pc;
  }
  const v = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    c.space(l.t[i * 3], l.t[i * 3 + 1], l.t[i * 3 + 2], v, 0);
    for (let k = 0; k < 16; k++) { const d0 = v[0] - P[k * 3], d1 = v[1] - P[k * 3 + 1], d2 = v[2] - P[k * 3 + 2]; pc[i * 16 + k] = d0 * d0 + d1 * d1 + d2 * d2; }
  }
  return pc;
}
const ZEROS = new Int32Array(N);

/** the colours worth trying for the pixels `px`: among those allowed and not in `skip` (a mask), the ones that are the
 *  cheapest or the next cheapest of a pixel, those asked for most first, `max` at most */
export function wanted(pc: Float32Array, px: ArrayLike<number>, allowed: readonly number[], skip: number, max: number): number[] {
  const score = new Array<number>(16).fill(0);
  for (let j = 0; j < px.length; j++) {
    const o = px[j] * 16;
    let a = -1, b = -1;
    for (const k of allowed) {
      if ((skip >> k) & 1) continue;
      if (a < 0 || pc[o + k] < pc[o + a]) { b = a; a = k; } else if (b < 0 || pc[o + k] < pc[o + b]) b = k;
    }
    if (a >= 0) score[a] += 2;
    if (b >= 0) score[b] += 1;
  }
  return [...score.keys()].filter(k => score[k] > 0).sort((a, b) => score[b] - score[a] || a - b).slice(0, max);
}

/** The `n` (2 or 3) of `cand` that draw the pixels `px` cheapest, with the colours `fixed` there for every pixel too:
 *  every combination is tried. Fewer candidates than asked for: the first of them (else `fill`) again. */
function cheapest(pc: Float32Array, px: ArrayLike<number>, cand: readonly number[], n: 2 | 3, fixed: readonly number[], fill: number): { set: number[]; cost: number } {
  const m = px.length, base = new Float32Array(m).fill(Infinity);
  for (let j = 0; j < m; j++) for (const f of fixed) { const v = pc[px[j] * 16 + f]; if (v < base[j]) base[j] = v; }
  const col = cand.map((k) => { const a = new Float32Array(m); for (let j = 0; j < m; j++) a[j] = pc[px[j] * 16 + k]; return a; });
  const pad = (set: number[]) => { while (set.length < n) set.push(set[0] ?? fill); return set; };
  if (cand.length <= n) {
    let cost = 0;
    for (let j = 0; j < m; j++) { let v = base[j]; for (const a of col) if (a[j] < v) v = a[j]; cost += v; }
    return { set: pad([...cand]), cost };
  }
  let best: number[] = [], bc = Infinity;
  for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++) {
    const ca = col[a], cb = col[b];
    if (n === 2) {
      let cost = 0;
      for (let j = 0; j < m && cost < bc; j++) { let v = base[j]; if (ca[j] < v) v = ca[j]; if (cb[j] < v) v = cb[j]; cost += v; }
      if (cost < bc) { bc = cost; best = [cand[a], cand[b]]; }
      continue;
    }
    for (let d = b + 1; d < cand.length; d++) {
      const cd = col[d];
      let cost = 0;
      for (let j = 0; j < m && cost < bc; j++) { let v = base[j]; if (ca[j] < v) v = ca[j]; if (cb[j] < v) v = cb[j]; if (cd[j] < v) v = cd[j]; cost += v; }
      if (cost < bc) { bc = cost; best = [cand[a], cand[b], cand[d]]; }
    }
  }
  return { set: best, cost: bc };
}

/** the pixels of a layer's cell: column cx, row cy, cw × ch of them from row `from` of the cell */
function cellPx(w: number, cx: number, cy: number, cw: number, from = 0, rows = 8): Int32Array {
  const out = new Int32Array(cw * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = (cy * 8 + from + y) * w + cx * cw + x;
  return out;
}

/** the colours of a frame: a set for each cell (`lines` false) or for each raster line of each cell, in the order the
 *  bitmap's bits name them (multicolour: background, screen high, screen low, colour RAM; hires: screen low, screen
 *  high); a cell that is not drawn has the background alone. `cost`: what the frame costs drawn with them */
export interface Solved { sets: number[][]; lines: boolean; cost: number }

/** the first column a mode draws */
const firstCol = (mode: ConvMode): number => (CONV_MODES[mode].bug ? BUG : 0);
/** how many raster lines share the colours of line `y` of a cell in row `cy` in the FLI modes: one, but the picture's
 *  197th and the three after it, which are past the VIC-II's last bad line */
const fliRun = (cy: number, y: number): number => (cy === 24 && y === 4 ? 4 : 1);

/** A frame's colours, for the layer and what its pixels cost. `bg`: the background (the multicolour modes); `given`:
 *  the colours another frame has set (colour RAM in ifli, every cell's set in mci) */
export function solve(c: Ctx, mode: ConvMode, l: Layer, pc: Float32Array, bg: number, given?: Solved): Solved {
  const wide = CONV_MODES[mode].wide, cw = wide ? 4 : 8, first = firstCol(mode), fli = mode === 'fli' || mode === 'ifli', sets: number[][] = [];
  let cost = 0;
  if (mode === 'mci' && given) return given;
  for (let cell = 0; cell < 1000; cell++) {
    const cx = cell % COLS, cy = (cell - cx) / COLS;
    if (cx < first) { for (let k = fli || mode === 'afli' ? 8 : 1; k > 0; k--) sets.push([wide ? bg : 0]); continue; }
    if (mode === 'hires') {
      const px = cellPx(l.w, cx, cy, cw), r = cheapest(pc, px, wanted(pc, px, c.allowed, 0, 8), 2, [], c.allowed[0]);
      sets.push(r.set); cost += r.cost;
    } else if (mode === 'afli') {
      for (let y = 0; y < 8;) {
        const run = fliRun(cy, y), px = cellPx(l.w, cx, cy, cw, y, run), r = cheapest(pc, px, wanted(pc, px, c.allowed, 0, 6), 2, [], c.allowed[0]);
        for (let k = 0; k < run; k++, y++) sets.push(r.set);
        cost += r.cost;
      }
    } else if (!fli) {
      const px = cellPx(l.w, cx, cy, cw), r = cheapest(pc, px, wanted(pc, px, c.allowed, 1 << bg, 8), 3, [bg], bg);
      sets.push([bg, ...r.set]); cost += r.cost;
    } else {
      // colour RAM: each colour the cell asks for tried, with the two colours each raster line then draws best with
      const px = cellPx(l.w, cx, cy, cw), rams = given ? [given.sets[cell * 8][3] ?? bg] : wanted(pc, px, c.allowed, 1 << bg, 16);
      if (!rams.length) rams.push(bg);
      let best: number[][] = [], bc = Infinity;
      for (const ram of rams) {
        const rows: number[][] = [];
        let total = 0;
        for (let y = 0; y < 8 && total < bc;) {
          const run = fliRun(cy, y), lp = cellPx(l.w, cx, cy, cw, y, run), r = cheapest(pc, lp, wanted(pc, lp, c.allowed, (1 << bg) | (1 << ram), 6), 2, [bg, ram], ram);
          for (let k = 0; k < run; k++, y++) rows.push([bg, r.set[0], r.set[1], ram]);
          total += r.cost;
        }
        if (total < bc) { bc = total; best = rows; }
      }
      sets.push(...best); cost += bc;
    }
  }
  return { sets, lines: fli || mode === 'afli', cost };
}

/** for each pixel of a frame's layer, the number of its set in a Solved */
const setMaps = new Map<string, Int32Array>();
export function setMap(wide: boolean, lines: boolean): Int32Array {
  const key = `${wide}|${lines}`, was = setMaps.get(key);
  if (was) return was;
  const w = wide ? 160 : 320, m = new Int32Array(w * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const cell = (y >> 3) * COLS + (x >> (wide ? 2 : 3)); m[y * w + x] = lines ? cell * 8 + (y & 7) : cell; }
  setMaps.set(key, m);
  return m;
}

/** a frame as the C64 has it: the bitmap and the screens of the colours chosen, colour RAM of the multicolour modes */
interface Frame { bitmap: Uint8Array; screens: Uint8Array[]; color: Uint8Array }
export function frameOf(mode: ConvMode, s: Solved, idx: Uint8Array): Frame {
  const wide = CONV_MODES[mode].wide, w = wide ? 160 : 320, map = setMap(wide, s.lines), first = firstCol(mode);
  const bitmap = new Uint8Array(8000), screens = Array.from({ length: s.lines ? 8 : 1 }, () => new Uint8Array(1000)), color = new Uint8Array(1000);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, cell = (y >> 3) * COLS + (x >> (wide ? 2 : 3));
    if (cell % COLS < first) continue;
    const set = s.sets[map[i]], v = Math.max(0, set.indexOf(idx[i]));
    bitmap[cell * 8 + (y & 7)] |= wide ? v << (6 - 2 * (x & 3)) : v << (7 - (x & 7));
  }
  for (let cell = 0; cell < 1000; cell++) {
    if (cell % COLS < first) continue;
    for (let k = 0; k < screens.length; k++) {
      const set = s.sets[s.lines ? cell * 8 + k : cell];
      screens[k][cell] = wide ? (set[1] << 4) | set[2] : (set[1] << 4) | set[0];
      if (wide) color[cell] = set[3];
    }
  }
  return { bitmap, screens, color };
}

/** What the C64 shows of a frame: the colour of each of its 320 × 200 pixels. `shift`: the frame is drawn so many
 *  pixels to the right ($d016), the background in the columns it leaves. In the FLI modes' first three columns the
 *  VIC-II reads $ff for the screen: light grey whatever the bitmap has, but the background where a multicolour
 *  bitmap has %00 (not on the first line, whose bad line is one that comes by itself and in time); and the last three
 *  lines have the colours of the 197th. */
function shown(mode: ConvMode, f: Frame, one: number, shift = 0, bgs?: Uint8Array): Uint8Array {
  const out = new Uint8Array(N), wide = CONV_MODES[mode].wide, first = firstCol(mode), eight = f.screens.length === 8;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = x - shift, bg = bgs ? bgs[Math.min(y, 196)] & 15 : one;
    if (sx < 0) { out[y * W + x] = bg; continue; }
    const cell = (y >> 3) * COLS + (sx >> 3), byte = f.bitmap[cell * 8 + (y & 7)], bug = y > 0 && (sx >> 3) < first;
    const scr = bug ? 0xff : f.screens[eight ? (y > 196 ? 4 : y & 7) : 0][cell];
    if (wide) { const v = (byte >> (~sx & 6)) & 3; out[y * W + x] = v === 0 ? bg : v === 1 ? scr >> 4 : v === 2 ? scr & 15 : bug ? 15 : f.color[cell]; }
    else out[y * W + x] = (byte >> (~sx & 7)) & 1 ? scr >> 4 : scr & 15;
  }
  return out;
}

/** The colours of the picture's 320 × 200 pixels as the C64 shows them: one frame, or the two of a mode that shows
 *  two in turn (the second a pixel to the right). */
export function convFrames(p: ConvPicture): Uint8Array[] {
  const a = shown(p.mode, { bitmap: p.bitmap, screens: p.screens, color: p.color }, p.bg, 0, p.bgs);
  return p.bitmap2 && p.screens2 ? [a, shown(p.mode, { bitmap: p.bitmap2, screens: p.screens2, color: p.color }, p.bg, 1, p.bgs)] : [a];
}

/** The picture as the C64 shows it, 320 × 200: two frames shown in turn are the mean of their light. */
export function convRgba(p: ConvPicture, palette: ConvPalette = 'pepto'): Rgba {
  const rgb = convColors(palette), [a, b] = convFrames(p), data = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const ca = rgb[a[i]], cb = b ? rgb[b[i]] : ca;
    for (let k = 0; k < 3; k++) data[i * 4 + k] = ca === cb ? ca[k] : Math.round(enc((LIN[ca[k]] + LIN[cb[k]]) / 2) * 255);
    data[i * 4 + 3] = 255;
  }
  return { width: W, height: H, data };
}

/** The picture a conversion aims at, 320 × 200: fitted to the screen and adjusted, before any of the C64's limits. */
export function convAim(img: Rgba, opts: Partial<ConvOptions> = {}): Rgba {
  const o = { ...CONV_DEFAULTS, ...opts }, g = aimed(img, o, screenFrame(firstCol(CONV_FORMATS[o.format].mode) * 8)).g, data = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(g[i * 3 + k] * 255); data[i * 4 + 3] = 255; }
  return { width: W, height: H, data };
}

/** a frame's layer of the screen `S` (320 × 200 pixels of light): the screen itself, or 160 pixels two wide, each the
 *  mean of its two (`shift` 1: of the frame a pixel to the right, whose last pixel has its right half off the screen) */
export function layerOf(S: Float32Array, wide: boolean, shift: number): Layer {
  if (!wide) return { w: W, h: H, t: S };
  const t = new Float32Array(160 * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < 160; x++) {
    const a = (y * W + 2 * x + shift) * 3, b = 2 * x + shift + 1 < W ? a + 3 : a, o = (y * 160 + x) * 3;
    t[o] = (S[a] + S[b]) / 2; t[o + 1] = (S[a + 1] + S[b + 1]) / 2; t[o + 2] = (S[a + 2] + S[b + 2]) / 2;
  }
  return { w: 160, h: H, t };
}

/** How far what is `seen` is from what was wanted (both pixels of light, `w` a row), in the part `r`: both as an eye a
 *  little way off sees them, each pixel run together with its neighbours; the mean distance of a pixel, 0 (the same) to
 *  100 (black for white). What is see-through (`cover`) is not counted. */
export function seenDiff(c: Ctx, want: Float32Array, seen: Float32Array, w: number, r: Rect, cover: Float32Array | null = null): number {
  const a = blurred(blurred(want, r, w, cover), r, w, cover), b = blurred(blurred(seen, r, w, cover), r, w, cover), v = new Float32Array(6);
  let sum = 0, n = 0;
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    const i = (y * w + x) * 3;
    if (cover && cover[y * w + x] < 0.5) continue;
    c.space(a[i], a[i + 1], a[i + 2], v, 0); c.space(b[i], b[i + 1], b[i + 2], v, 3);
    sum += Math.hypot(v[0] - v[3], v[1] - v[4], v[2] - v[5]); n++;
  }
  return n ? Math.round((10000 * sum) / n) / 100 : 0;
}

/* What sprites and characters are made of a picture has the background ($d021) around it too, all over the screen. So one
 * that suits the screen is taken when the picture is hardly further off than with the best one: the colour the picture's
 * edge has most of (a sky goes on around what is in it), or black for a dark one. */

/** how much further off is hardly further off */
export const AS_GOOD = 1.03;
/** Of how many of a layer's pixels each colour is the nearest of those allowed. `see`: which are see-through, and not
 *  counted; `edge`: the first and the last one drawn in each row and column alone. */
export function nearestCounts(c: Ctx, l: Layer, see: Uint8Array, edge = false): number[] {
  const { w, h, t } = l, count = new Array<number>(16).fill(0), v = new Float32Array(3);
  const add = (i: number) => {
    c.space(t[i * 3], t[i * 3 + 1], t[i * 3 + 2], v, 0);
    let best = c.allowed[0], bd = Infinity;
    for (const k of c.allowed) { const d0 = v[0] - c.P[k * 3], d1 = v[1] - c.P[k * 3 + 1], d2 = v[2] - c.P[k * 3 + 2], d = d0 * d0 + d1 * d1 + d2 * d2; if (d < bd) { bd = d; best = k; } }
    count[best]++;
  };
  if (!edge) { for (let i = 0; i < w * h; i++) if (!see[i]) add(i); return count; }
  const ends = (n: number, at: (k: number) => number) => { let a = 0, b = n - 1; while (a < n && see[at(a)]) a++; while (b > a && see[at(b)]) b--; if (a < n) add(at(a)); if (b > a) add(at(b)); };
  for (let y = 0; y < h; y++) ends(w, x => y * w + x);
  for (let x = 0; x < w; x++) ends(h, y => y * w + x);
  return count;
}
/** the colour the edge of what is drawn has most of (null: nothing is drawn) */
export function edgeColour(c: Ctx, l: Layer, see: Uint8Array): number | null { const n = nearestCounts(c, l, see, true), most = Math.max(...n); return most ? n.indexOf(most) : null; }
/** whether something of the picture is see-through (more than a hundredth of where it lies) */
export function hasClear(a: Aimed, w: number): boolean {
  const r = a.rect;
  let n = 0;
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) if (a.cover![y * w + x] < 0.5) n++;
  return n * 100 > (r.x1 - r.x0) * (r.y1 - r.y0);
}

/** the backgrounds worth trying: the colours most pixels are nearest, four at most */
export function backgrounds(c: Ctx, pc: Float32Array, n: number): number[] {
  const count = new Array<number>(16).fill(0);
  for (let i = 0; i < n; i++) { let best = c.allowed[0]; for (const k of c.allowed) if (pc[i * 16 + k] < pc[i * 16 + best]) best = k; count[best]++; }
  return c.allowed.filter(k => count[k] > 0).sort((a, b) => count[b] - count[a] || a - b).slice(0, 4);
}

/**
 * The picture converted. Options left out are CONV_DEFAULTS'.
 */
export function convertPicture(img: Rgba, opts: Partial<ConvOptions> = {}): ConvResult {
  const o: ConvOptions = { ...CONV_DEFAULTS, ...opts }, info = CONV_FORMATS[o.format] ?? CONV_FORMATS.koala, mode = info.mode, m = CONV_MODES[mode];
  const c = ctxOf(o), first = firstCol(mode), S = aimed(img, o, screenFrame(first * 8), true).g;

  /* the first frame, with the background that draws it best */
  const la = layerOf(S, m.wide, 0), pca = costsOf(c, la);
  let bg = 0, sa: Solved | null = null;
  if (m.wide) {
    const set = info.black ? [0] : o.bg != null && o.bg >= 0 && o.bg < 16 ? [o.bg] : null, tries = set ?? backgrounds(c, pca, la.w * la.h);
    // (a FLI picture's first three columns show the background alone, and the picture is fitted beside them: black is
    // tried too, and what a background is off by there counts with the rest, so that a bar of another colour beside
    // the picture has to be worth it. A picture taken pixel for pixel is a C64's own and keeps its background)
    const bar = first > 0 && !set && o.fit !== 'exact';
    if (bar && c.allowed.includes(0) && !tries.includes(0)) tries.push(0);
    const edge = (b: number): number => { let s = 0; if (bar) for (let y = 0; y < H; y++) for (let x = 0; x < first * 4; x++) s += pca[(y * la.w + x) * 16 + b]; return s; };
    let least = Infinity;
    for (const b of tries.length ? tries : [0]) { const s = solve(c, mode, la, pca, b), cost = s.cost + edge(b); if (cost < least) { least = cost; sa = s; bg = b; } }
  }
  sa ??= solve(c, mode, la, pca, 0);
  const map = setMap(m.wide, sa.lines);
  let fa = frameOf(mode, sa, dithered(c, la, sa.sets, map)), fb: Frame | null = null;

  if (m.frames === 2) {
    /** the screen a frame aims at when the other shows `other`: the picture, and `mix` of what the two would be off
     *  by as a pair were this frame the picture too. Left of column `from` the other frame draws nothing: there this
     *  frame aims at the picture alone */
    const mix = Math.min(1, Math.max(0, o.mix));
    const aim = (other: Uint8Array, from: number): Float32Array => {
      const t = new Float32Array(S);
      for (let y = 0; y < H; y++) for (let x = from; x < W; x++) { const i = y * W + x; for (let k = 0; k < 3; k++) t[i * 3 + k] = clamp01(t[i * 3 + k] + mix * (S[i * 3 + k] - c.L[other[i] * 3 + k])); }
      return t;
    };
    const lb = layerOf(aim(shown(mode, fa, bg), first * 8), true, 1), sb = solve(c, mode, lb, costsOf(c, lb), bg, sa);
    fb = frameOf(mode, sb, dithered(c, lb, sb.sets, map));
    const l2 = layerOf(aim(shown(mode, fb, bg, 1), first * 8 + 1), true, 0), s2 = solve(c, mode, l2, costsOf(c, l2), bg, sa);
    fa = frameOf(mode, s2, dithered(c, l2, s2.sets, map));
  }

  const p: ConvPicture = { mode, bitmap: fa.bitmap, screens: fa.screens, color: fa.color, bg, ...(fb ? { bitmap2: fb.bitmap, screens2: fb.screens } : {}) };
  /* how far off it is, where the mode draws (two frames: where both do) */
  const [a, b] = convFrames(p), seen = new Float32Array(N * 3), all: Rect = { x0: first * 8 + m.frames - 1, y0: 0, x1: W, y1: H };
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) seen[i * 3 + k] = b ? (c.L[a[i] * 3 + k] + c.L[b[i] * 3 + k]) / 2 : c.L[a[i] * 3 + k];
  return { picture: p, diff: seenDiff(c, S, seen, W, all) };
}

/* ---- the picture as a file ---- */

/** The picture as a file of the format (a PRG: its load address first). The format is one of the picture's mode. */
export function convFile(p: ConvPicture, format: ConvFormat): Uint8Array {
  const info = CONV_FORMATS[format];
  if (info.mode !== p.mode) throw new Error(`${info.label} keeps ${CONV_MODES[info.mode].label} pictures, not ${CONV_MODES[p.mode].label}`);
  if (format === 'koala' || format === 'ocp' || format === 'art' || format === 'doodle') return writePicture(format, picture({ mc: p.mode === 'mc', bitmap: p.bitmap, screen: p.screens[0], color: p.color, bg: p.bg }));
  const body = new Uint8Array(info.size - 2), bg = p.bg & 15;
  const put = (b: Uint8Array, at: number) => body.set(b, at);
  /** eight screens, a kilobyte apart */
  const screens = (s: Uint8Array[], at: number) => s.forEach((b, k) => put(b, at + k * 0x400));
  const text = (s: string, at: number) => { for (let i = 0; i < s.length; i++) body[at + i] = s.charCodeAt(i); };
  switch (format) {
    case 'drl': put(p.color, 0); put(p.screens[0], 0x400); put(p.bitmap, 0x800); body[0x2740] = bg; body[0x2742] = 1; put(p.bitmap2!, 0x2800); break;
    case 'fli': put(p.color, 0); screens(p.screens, 0x400); put(p.bitmap, 0x2400); break;
    case 'bml': body.fill(bg, 0, 0x100); if (p.bgs) put(p.bgs.subarray(0, 197), 0); put(p.color, 0x100); screens(p.screens, 0x500); put(p.bitmap, 0x2500); break;
    case 'afl': screens(p.screens, 0); put(p.bitmap, 0x2000); break;
    case 'gun':
      screens(p.screens, 0); text('GUNPAINT (JZ)   ', 0x3e8); put(p.bitmap, 0x2000);
      // (the background of each raster line: 177 after the first bitmap, 20 after the second frame's first screen)
      body.fill(bg, 0x3f4f, 0x4000); put(p.color, 0x4000); screens(p.screens2!, 0x4400); body.fill(bg, 0x47e8, 0x47fc); put(p.bitmap2!, 0x6400);
      if (p.bgs) { put(p.bgs.subarray(0, 177), 0x3f4f); put(p.bgs.subarray(177, 197), 0x47e8); }
      break;
    case 'fp2': text('FUNPAINT (MT) ', 0); screens(p.screens, 0x10); put(p.bitmap, 0x2010); put(p.color, 0x4010); screens(p.screens2!, 0x43f8); put(p.bitmap2!, 0x63f8); break;
  }
  return makePrg(info.load, body);
}
