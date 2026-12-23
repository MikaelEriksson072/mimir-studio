/* Convert picture (spec 13.5w), the window's side of it: a picture of this computer's decoded to RGBA, and how the
 * converter was last set (kept in localStorage, kr.files.convert). */
import { CONV_DEFAULTS, CONV_DITHERS, CONV_FITS, CONV_FORMATS, CONV_METRICS, CONV_PALETTES, decodePicture, PC_PICTURE_SIDE, type ConvOptions, type Rgba } from '@mimir/core';

/** the most pixels a side of a picture the browser decoded is kept with: a larger one is made smaller first */
const SIDE = 4096;
/** a drawing with no pixels of its own (SVG) is drawn at least this large on its longer side */
const SVG_SIDE = 1280;

function drawn(src: CanvasImageSource, w: number, h: number, scale: number): Rgba | null {
  const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  const cv = new OffscreenCanvas(cw, ch), ctx = cv.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, cw, ch);
  const d = ctx.getImageData(0, 0, cw, ch);
  return { width: cw, height: ch, data: d.data };
}

const isSvg = (bytes: Uint8Array, name: string): boolean => /\.svg$/i.test(name) || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 600)));

/**
 * A picture of this computer's as RGBA: what the browser reads (PNG, JPEG, GIF, BMP, WebP, AVIF, ICO, SVG), and what
 * the core reads itself (TIFF, IFF, Targa, PCX, the portable maps). A picture with more than 4096 pixels a side is
 * made smaller; `problem`: why it is not read, in words.
 */
export async function readPcPicture(bytes: Uint8Array, name: string): Promise<Rgba | { problem: string }> {
  const own = decodePicture(bytes, name);
  if (own) return own;
  const blob = (type?: string) => new Blob([bytes as Uint8Array<ArrayBuffer>], type ? { type } : undefined);
  try {
    if (isSvg(bytes, name)) {
      const url = URL.createObjectURL(blob('image/svg+xml'));
      try {
        const im = new Image();
        im.src = url;
        await im.decode();
        const w = im.naturalWidth || 320, h = im.naturalHeight || 200, long = Math.max(w, h);
        return drawn(im, w, h, long < SVG_SIDE ? SVG_SIDE / long : long > SIDE ? SIDE / long : 1) ?? { problem: 'it could not be drawn' };
      } finally { URL.revokeObjectURL(url); }
    }
    const bmp = await createImageBitmap(blob());
    try {
      const long = Math.max(bmp.width, bmp.height);
      if (long > PC_PICTURE_SIDE * 2) return { problem: `${bmp.width} × ${bmp.height} pixels: more than ${PC_PICTURE_SIDE * 2} a side` };
      return drawn(bmp, bmp.width, bmp.height, long > SIDE ? SIDE / long : 1) ?? { problem: 'it could not be drawn' };
    } finally { bmp.close(); }
  } catch {
    return { problem: 'it is not a picture Mimir reads (PNG, JPEG, GIF, BMP, WebP, AVIF, ICO, SVG, TIFF, IFF, Targa, PCX, PPM)' };
  }
}

/** how the converter is set: its options, where what it makes is written, how large the C64's picture is shown and
 *  whether two frames are shown in turn (as a C64 does) or blended */
export interface ConvPrefs { opts: ConvOptions; where: 'here' | 'other'; zoom: 1 | 2 | 3; flicker: boolean }
export const CONV_PREFS: ConvPrefs = { opts: CONV_DEFAULTS, where: 'here', zoom: 2, flicker: false };
const KEY = 'kr.files.convert';

const within = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const bits = (n: number): number => { let c = 0; for (let k = 0; k < 16; k++) c += (n >> k) & 1; return c; };

/** options as kept or typed made ones the converter takes: what is not one is the default's */
export function convOptionsOf(raw: unknown): ConvOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, d = CONV_DEFAULTS;
  const colors = within(o.colors, 0, 0xffff, d.colors) & 0xffff;
  return {
    format: oneOf(o.format, Object.keys(CONV_FORMATS) as ConvOptions['format'][], d.format),
    fit: oneOf(o.fit, CONV_FITS.map(f => f.value), d.fit),
    dither: oneOf(o.dither, CONV_DITHERS.map(f => f.value), d.dither),
    strength: within(o.strength, 0, 1, d.strength),
    metric: oneOf(o.metric, CONV_METRICS.map(f => f.value), d.metric),
    palette: oneOf(o.palette, Object.keys(CONV_PALETTES) as ConvOptions['palette'][], d.palette),
    luma: within(o.luma, 0.25, 4, d.luma),
    bg: typeof o.bg === 'number' && Number.isInteger(o.bg) && o.bg >= 0 && o.bg <= 15 ? o.bg : null,
    colors: bits(colors) < 2 ? 0xffff : colors,
    brightness: within(o.brightness, -1, 1, 0), contrast: within(o.contrast, -1, 1, 0), saturation: within(o.saturation, -1, 1, 0),
    gamma: within(o.gamma, 0.4, 2.5, 1), sharpen: within(o.sharpen, 0, 1, 0), smooth: within(o.smooth, 0, 1, 0),
    levels: o.levels === true, mix: within(o.mix, 0, 1, d.mix),
  };
}

export function convPrefsOf(raw: unknown): ConvPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { opts: convOptionsOf(o.opts), where: o.where === 'other' ? 'other' : 'here', zoom: o.zoom === 1 || o.zoom === 3 ? o.zoom : 2, flicker: o.flicker === true };
}

export function keptConvPrefs(): ConvPrefs {
  try { return convPrefsOf(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return convPrefsOf(null); }
}
export function keepConvPrefs(p: ConvPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* not kept */ }
}
