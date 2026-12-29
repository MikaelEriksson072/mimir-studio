/* Convert picture (spec 13.5w), the window's side of it: a picture of this computer's decoded to RGBA; what it is made (a
 * C64 picture, sprites, characters), what that is written as, and how each was last set (kept in localStorage,
 * kr.files.convert). */
import {
  BORDER_DEFAULTS, BORDERED, borderFrame, borderMode, borderMoved, borderPlace, borderRoom, borderShape, borderZones, CHAR_COLS, CHAR_DEFAULTS, CHAR_MODE_LIST, CHAR_ROWS, charFrame, charOptions, CONV_DEFAULTS, CONV_DITHERS, CONV_FITS, CONV_FORMATS, CONV_METRICS, CONV_MODES, CONV_PALETTES, convArea, convFileName, decodePicture, MAT_LINE, matFrame, matMaxCols, matMaxRows,
  matShape, matSize, PC_PICTURE_SIDE, placed, screenFrame, SPRITE_DEFAULTS, spriteOptions, wholeMoved, wholePlace, wholeZone, type BorderAsk, type BorderMove, type BorderOptions, type BorderShape, type BorderZone, type ConvPlace, type CharOptions, type ConvArea, type ConvBase, type ConvFit, type ConvFormat, type ConvFrame, type ConvOptions, type Rgba, type SpriteOptions,
} from '@mimir/core';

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

/** what a picture is made: a C64 picture (a bitmap of one of the modes), sprites, characters */
export type ConvKind = 'picture' | 'sprites' | 'chars';
export const CONV_KINDS: readonly ConvKind[] = ['picture', 'sprites', 'chars'];
/** how a picture is adjusted and its colours are compared: the same whatever it is made */
export type ConvTone = Pick<ConvBase, 'metric' | 'palette' | 'brightness' | 'contrast' | 'saturation' | 'gamma' | 'sharpen' | 'smooth' | 'levels'>;
/** what each kind has of its own. (The part marked is each picture's, and a colour that is see-through that of the pictures
 *  converted now: neither is kept.) */
export type PictureSet = Omit<ConvOptions, keyof ConvTone | 'area'> & { border: BorderSet };
/** A C64 picture that goes on over the border, drawn with sprites there: which borders are opened, the sprites of each, and the
 *  border's colour where it is closed. (Where the picture lies and how large it is, is each picture's own.) */
export interface BorderSet { side: boolean; ends: boolean; sideAs: BorderAsk; endsAs: BorderAsk; color: number }
/** a picture in the middle of what is open, as large as it is fitted */
export const CENTRED: BorderMove = { size: 1, x: 0, y: 0 };
/** how small and how large a picture can be made over the border */
export const MOVE_SIZES: readonly [number, number] = [0.2, 4];
export type BorderJob = Pick<BorderOptions, 'side' | 'ends' | 'border' | keyof BorderMove>;
export type SpriteSet = Omit<SpriteOptions, keyof ConvTone | keyof BorderMove | 'area' | 'clear' | 'fit' | 'whole'> & Follow & { /** over the whole screen and its borders */ whole: boolean };
export type CharSet = Omit<CharOptions, keyof ConvTone | 'area' | 'clear' | 'fit'> & Follow;
/** How sprites and characters take the part marked: `follow`: there are as many of them as it needs, whatever number is set
 *  by hand; and how it is fitted to them, as a picture is to the screen, or 'within': a pixel of it a pixel of theirs when
 *  there is room for that, else made smaller: never larger than it is. */
export type MadeFit = ConvFit | 'within';
interface Follow { follow: boolean; fit: MadeFit }
/** one conversion: what a picture is made, and all it is asked */
export type ConvJob = { kind: 'picture'; opts: ConvOptions; /** with sprites in the border */ border?: BorderJob } | { kind: 'sprites'; opts: SpriteOptions } | { kind: 'chars'; opts: CharOptions };

/** What sprites, characters and a picture with sprites in its borders are written as: a program that shows them, its source, or
 *  the data alone. (Another C64 picture's files are CONV_FORMATS.) */
export type BorderOut = 'prg' | 'kickass' | '64tass' | 'data';
export type SpriteOut = 'prg' | 'kickass' | '64tass' | 'spr';
export type CharOut = 'prg' | 'kickass' | '64tass' | 'set';
export interface ConvOut<T extends string> { value: T; label: string; what: string; /** the extensions of its files, the one named first */ exts: readonly string[] }
export const SPRITE_OUTS: readonly ConvOut<SpriteOut>[] = [
  { value: 'prg', label: 'Program that shows them (.prg)', what: 'RUN shows the sprites until a key is pressed', exts: ['prg'] },
  { value: 'kickass', label: 'Source for Kick Assembler (.asm)', what: 'the program\'s source, with the sprites in it, to build on', exts: ['asm'] },
  { value: '64tass', label: 'Source for 64tass (.asm)', what: 'the program\'s source, with the sprites in it, to build on', exts: ['asm'] },
  { value: 'spr', label: 'The sprites alone (.spr)', what: '64 bytes a sprite, layer after layer from the front, each row by row; the 64th has its colour, and bit 7 set in a multicolour one', exts: ['spr'] },
];
export const BORDER_OUTS: readonly ConvOut<BorderOut>[] = [
  { value: 'prg', label: 'Program that shows it (.prg)', what: 'RUN opens the border and shows the picture until a key is pressed', exts: ['prg'] },
  { value: 'kickass', label: 'Source for Kick Assembler (.asm)', what: 'the program\'s source, with the picture and the sprites in it, to build on', exts: ['asm'] },
  { value: '64tass', label: 'Source for 64tass (.asm)', what: 'the program\'s source, with the picture and the sprites in it, to build on', exts: ['asm'] },
  { value: 'data', label: 'The picture\'s file and the sprites (.spr)', what: 'the 320 × 200 pixels as the format has them, and the sprites, 64 bytes each: the sides\' rows first, then those above and below; the 64th byte has a sprite\'s own colour. The two shared colours change down the screen: a source has them', exts: ['spr'] },
];
export const CHAR_OUTS: readonly ConvOut<CharOut>[] = [
  { value: 'prg', label: 'Program that shows them (.prg)', what: 'RUN shows the characters until a key is pressed', exts: ['prg'] },
  { value: 'kickass', label: 'Source for Kick Assembler (.asm)', what: 'the program\'s source, with the charset and the screen in it, to build on', exts: ['asm'] },
  { value: '64tass', label: 'Source for 64tass (.asm)', what: 'the program\'s source, with the charset and the screen in it, to build on', exts: ['asm'] },
  { value: 'set', label: 'Charset, screen and colours (.64c .scr .col)', what: 'three files: the charset with its load address, the screen\'s codes and colour RAM\'s, a byte a cell', exts: ['64c', 'scr', 'col'] },
];
export function outOf(p: Pick<ConvPrefs, 'kind' | 'out' | 'picture'>): ConvOut<SpriteOut> | ConvOut<CharOut> | ConvOut<BorderOut> | null {
  if (p.kind === 'sprites') return SPRITE_OUTS.find(o => o.value === p.out.sprites)!;
  if (p.kind === 'chars') return CHAR_OUTS.find(o => o.value === p.out.chars)!;
  if (!hasBorder(p)) return null;
  const o = BORDER_OUTS.find(k => k.value === p.out.border)!;
  return o.value === 'data' ? { ...o, exts: [CONV_FORMATS[p.picture.format].ext, 'spr'] } : o;
}
/** what is made is a picture with sprites in its borders: one is asked for, and the mode has the time for them */
export const hasBorder = (p: Pick<ConvPrefs, 'kind' | 'picture'>): boolean => p.kind === 'picture' && borderMode(CONV_FORMATS[p.picture.format].mode) && (p.picture.border.side || p.picture.border.ends);
/** what is made lies over the screen with its borders, where the picture is moved about: a picture with sprites there, or a
 *  mat of sprites over all of it */
export const liesFree = (p: Pick<ConvPrefs, 'kind' | 'picture' | 'sprites'>): boolean => hasBorder(p) || (p.kind === 'sprites' && p.sprites.whole);

/** how the converter is set: what it makes and how, where it is written, how large the C64's picture is shown (0: as large
 *  as there is room for) and whether two frames are shown in turn (as a C64 does) or blended */
export interface ConvPrefs {
  kind: ConvKind; tone: ConvTone; picture: PictureSet; sprites: SpriteSet; chars: CharSet;
  out: { sprites: SpriteOut; chars: CharOut; border: BorderOut };
  /** a part marked keeps the shape of what it is made */
  keep: Record<ConvKind, boolean>;
  where: 'here' | 'other'; zoom: 0 | 1 | 2 | 3; flicker: boolean;
  /** lines where the sprites or the cells meet (`picture`: the sprites in its borders) */
  grid: { sprites: boolean; chars: boolean; picture: boolean };
  /** the groups of settings folded away, by their names */
  closed: string[];
}
const KEY = 'kr.files.convert';

const within = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const whole = (v: unknown, lo: number, hi: number, d: number): number => Math.round(within(v, lo, hi, d));
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const colour = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 15 ? v : null);
const bits = (n: number): number => { let c = 0; for (let k = 0; k < 16; k++) c += (n >> k) & 1; return c; };
type Raw = Record<string, unknown>;
const rec = (v: unknown): Raw => (v && typeof v === 'object' ? v as Raw : {});

/* Settings as kept or typed made ones the converter takes: what is not one is the default's. */
export function toneOf(raw: unknown): ConvTone {
  const o = rec(raw), d = CONV_DEFAULTS;
  return {
    metric: oneOf(o.metric, CONV_METRICS.map(f => f.value), d.metric), palette: oneOf(o.palette, Object.keys(CONV_PALETTES) as ConvTone['palette'][], d.palette),
    brightness: within(o.brightness, -1, 1, 0), contrast: within(o.contrast, -1, 1, 0), saturation: within(o.saturation, -1, 1, 0),
    gamma: within(o.gamma, 0.4, 2.5, 1), sharpen: within(o.sharpen, 0, 1, 0), smooth: within(o.smooth, 0, 1, 0), levels: o.levels === true,
  };
}
/** what the three kinds each have: the fit (`fits`: those the kind takes), the dither, the colours */
function ownOf<F extends string>(o: Raw, d: Pick<ConvBase, 'dither' | 'strength' | 'luma' | 'colors'>, fits: readonly F[], fit: F): { fit: F } & Pick<ConvBase, 'dither' | 'strength' | 'luma' | 'colors'> {
  const colors = within(o.colors, 0, 0xffff, d.colors) & 0xffff;
  return { fit: oneOf(o.fit, fits, fit), dither: oneOf(o.dither, CONV_DITHERS.map(f => f.value), d.dither), strength: within(o.strength, 0, 1, d.strength), luma: within(o.luma, 0.25, 4, d.luma), colors: bits(colors) < 2 ? 0xffff : colors };
}
const PICTURE_FITS = CONV_FITS.map(f => f.value), MADE_FITS: readonly MadeFit[] = ['within', ...PICTURE_FITS, 'double'];
/** the ways a picture is fitted to what it is made, as they are said */
export const fitsOf = (kind: ConvKind, free = false): readonly { value: MadeFit; label: string; what: string }[] => (kind === 'picture' ? CONV_FITS : free ? FITS_TO[kind].filter(f => f.value !== 'within') : FITS_TO[kind]);
/** (a mat over the whole screen is all there is room for: its size, or smaller, is all of it) */
export const fitShown = (p: ConvPrefs): MadeFit => (liesFree(p) && p[p.kind].fit === 'within' ? 'fit' : p[p.kind].fit);
const fitsTo = (what: string): { value: MadeFit; label: string; what: string }[] => [
  { value: 'within', label: 'Fit: its size, or smaller', what: `all of it, its shape kept: a pixel of the picture a pixel of the ${what} when there is room for that, else made smaller` },
  { value: 'fit', label: 'Fit: as large as it can be', what: `all of it, its shape kept, made smaller or larger; nothing is drawn where it does not reach` },
  { value: 'fill', label: `Fill: cut to the ${what}`, what: `all the ${what} filled, its shape kept: what does not fit is cut off at both ends` },
  { value: 'stretch', label: 'Stretch', what: `all the ${what} filled with all of it: its shape changes` },
  { value: 'exact', label: 'Pixel for pixel', what: `a pixel of the picture a pixel of the ${what}, from the middle of it: for a drawing that has their size already` },
  { value: 'double', label: 'Pixel for pixel, two wide', what: `a pixel of the picture two of the ${what}, side by side: for a multicolour drawing, whose pixels are two wide` },
];
const FITS_TO = { sprites: fitsTo('sprites'), chars: fitsTo('characters') };
export function pictureSetOf(raw: unknown): PictureSet {
  const o = rec(raw), d = CONV_DEFAULTS;
  return { ...ownOf(o, d, PICTURE_FITS, d.fit), format: oneOf(o.format, Object.keys(CONV_FORMATS) as ConvFormat[], d.format), bg: colour(o.bg), mix: within(o.mix, 0, 1, d.mix), border: borderSetOf(o.border) };
}
export function borderSetOf(raw: unknown): BorderSet {
  const o = rec(raw), ask = (v: unknown, d: BorderAsk): BorderAsk => { const a = rec(v); return { layers: oneOf(a.layers, ['mc', 'hires', 'both'] as const, d.layers), wide: typeof a.wide === 'boolean' ? a.wide : null, tall: a.tall === true }; };
  return { side: o.side === true, ends: o.ends === true, sideAs: ask(o.sideAs, BORDER_DEFAULTS.side!), endsAs: ask(o.endsAs, BORDER_DEFAULTS.ends!), color: colour(o.color) ?? BORDER_DEFAULTS.border };
}
/** (the columns are as they were asked for: with more layers there may be room for fewer, and they are back with fewer
 *  layers) */
export function spriteSetOf(raw: unknown): SpriteSet {
  const o = rec(raw), d = SPRITE_DEFAULTS, over = o.whole === true, wide = over || o.wide === true, tall = o.tall === true;
  const s = matShape({ cols: 1, rows: 1, hires: whole(o.hires, 0, MAT_LINE, d.hires), multi: whole(o.multi, 0, MAT_LINE, d.multi), wide, tall });
  return {
    ...ownOf(o, d, MADE_FITS, 'within'), follow: o.follow !== false, cols: whole(o.cols, 1, MAT_LINE, d.cols), rows: whole(o.rows, 1, matMaxRows(false), d.rows), hires: s.hires, multi: s.multi, wide, tall, whole: over,
    near: within(o.near, 0, 1, d.near), bg: colour(o.bg), holes: o.holes !== false, mc1: colour(o.mc1), mc2: colour(o.mc2), byRow: o.byRow !== false,
  };
}
export function charSetOf(raw: unknown): CharSet {
  const o = rec(raw), d = CHAR_DEFAULTS, bgs = Array.isArray(o.bgs) ? o.bgs : [];
  return {
    ...ownOf(o, d, MADE_FITS, 'within'), follow: o.follow !== false, mode: oneOf(o.mode, CHAR_MODE_LIST, d.mode), cols: whole(o.cols, 1, CHAR_COLS, d.cols), rows: whole(o.rows, 1, CHAR_ROWS, d.rows), max: whole(o.max, 2, 256, d.max),
    near: within(o.near, 0, 1, d.near), bgs: [0, 1, 2, 3].map(k => colour(bgs[k])),
  };
}

export function convPrefsOf(raw: unknown): ConvPrefs {
  // (before sprites and characters it was the picture's options alone, `opts`)
  const o = rec(raw), old = rec(o.opts), was = o.opts != null, out = rec(o.out), keep = rec(o.keep);
  return {
    kind: oneOf(o.kind, CONV_KINDS, 'picture'), tone: toneOf(was ? old : o.tone), picture: pictureSetOf(was ? old : o.picture), sprites: spriteSetOf(o.sprites), chars: charSetOf(o.chars),
    out: { sprites: oneOf(out.sprites, SPRITE_OUTS.map(x => x.value), 'prg'), chars: oneOf(out.chars, CHAR_OUTS.map(x => x.value), 'prg'), border: oneOf(out.border, BORDER_OUTS.map(x => x.value), 'prg') },
    keep: { picture: keep.picture !== false, sprites: keep.sprites === true, chars: keep.chars === true },
    where: o.where === 'other' ? 'other' : 'here', zoom: !was && (o.zoom === 1 || o.zoom === 2 || o.zoom === 3) ? o.zoom : 0, flicker: o.flicker === true,
    // (24 × 21 pixels are few lines; 8 × 8 are many, and they hide what they are over)
    grid: { sprites: rec(o.grid).sprites !== false, chars: rec(o.grid).chars === true, picture: rec(o.grid).picture === true },
    closed: Array.isArray(o.closed) ? o.closed.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
  };
}
export const CONV_PREFS: ConvPrefs = convPrefsOf(null);

export function keptConvPrefs(): ConvPrefs {
  try { return convPrefsOf(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return convPrefsOf(null); }
}
export function keepConvPrefs(p: ConvPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* not kept */ }
}

/** a colour of the picture that is see-through, as red, green and blue */
export type ConvKey = readonly [number, number, number];
/** How many sprites or cells there are for a part w × h of a picture, and how it is fitted to them: the number that is
 *  set, or, following the part, as many as it needs. A pixel for each of its own is what 'exact' and 'double' ask for, and
 *  'within' when there is room; else they are as many as there can be of the part's shape. */
export function madeShape(kind: 'sprites' | 'chars', p: Pick<ConvPrefs, 'sprites' | 'chars'>, part: { w: number; h: number }): { cols: number; rows: number; fit: ConvFit } {
  const own = p[kind], s = p.sprites, spr = kind === 'sprites';
  if (spr && s.whole) {
    // (all of it: fitted to what is seen of the screen and its borders)
    const m = matShape(s);
    return { cols: m.cols, rows: m.rows, fit: own.fit === 'within' ? 'fit' : own.fit };
  }
  const cw = spr ? 24 : 8, ch = spr ? 21 : 8, ax = spr && s.wide ? 2 : 1, ay = spr && s.tall ? 2 : 1;
  const C = spr ? matMaxCols(s.wide, s.hires + s.multi) : CHAR_COLS, R = spr ? matMaxRows(s.tall) : CHAR_ROWS, cols = Math.min(own.cols, C), rows = Math.min(own.rows, R);
  // (pixels expanded one way only would change its shape)
  const room = own.follow ? { w: C * cw, h: R * ch } : { w: cols * cw, h: rows * ch }, as = ax === ay && part.w <= room.w && part.h <= room.h, fit: ConvFit = own.fit === 'within' ? (as ? 'exact' : 'fit') : own.fit;
  if (!own.follow) return { cols, rows, fit };
  const to = (v: number, most: number) => Math.max(1, Math.min(most, v));
  if (fit === 'exact' || fit === 'double') return { cols: to(Math.ceil((part.w * (fit === 'double' ? 2 : 1)) / cw), C), rows: to(Math.ceil(part.h / ch), R), fit };
  // (as wide as there can be, or as high, whichever the part comes to first. All of it seen: a sprite more rather than
  // all of it smaller; filled or stretched: the number that is nearest)
  const k = Math.min((C * cw * ax) / part.w, (R * ch * ay) / part.h), n = (v: number) => (fit === 'fit' ? Math.ceil(v - 0.04) : Math.round(v));
  return { cols: to(n((part.w * k) / (cw * ax)), C), rows: to(n((part.h * k) / (ch * ay)), R), fit };
}
/** The conversion the settings ask for, of a picture (its size) with this part marked (null: all of it), this colour
 *  see-through, and lying so over the screen's border when it has sprites there, or is a mat over all of it. */
export function jobOf(p: ConvPrefs, img: { width: number; height: number }, area: ConvArea | null, clear: ConvKey | null, move: BorderMove = CENTRED): ConvJob {
  if (p.kind === 'picture') {
    const { border: b, ...own } = p.picture, opts: ConvOptions = { ...p.tone, ...own, area };
    return hasBorder(p) ? { kind: 'picture', opts, border: { side: b.side ? b.sideAs : null, ends: b.ends ? b.endsAs : null, border: b.color, ...move } } : { kind: 'picture', opts };
  }
  const shape = madeShape(p.kind, p, convArea(img, area));
  if (p.kind === 'sprites') { const { follow: _, ...own } = p.sprites; return { kind: 'sprites', opts: spriteOptions({ ...p.tone, ...own, ...shape, area, clear, ...(own.whole ? move : {}) }) }; }
  const { follow: _, ...own } = p.chars;
  return { kind: 'chars', opts: charOptions({ ...p.tone, ...own, ...shape, area, clear }) };
}
/** the pixels of the screen what is made covers (a FLI picture: past the columns it cannot draw) */
export function madeSize(j: ConvJob): { width: number; height: number } {
  if (j.kind === 'sprites') return matSize(j.opts);
  if (j.kind === 'chars') return { width: j.opts.cols * 8, height: j.opts.rows * 8 };
  if (j.border) { const r = borderRoom(j.border); return { width: r.w, height: r.h }; }
  return { width: CONV_MODES[CONV_FORMATS[j.opts.format].mode].bug ? 296 : 320, height: 200 };
}
/** the options of a picture with sprites in its borders */
export const borderOpts = (j: ConvJob & { kind: 'picture' }): BorderOptions => ({ ...BORDER_DEFAULTS, ...j.opts, ...j.border });
/** a conversion that lies over the screen with its borders (liesFree) */
export type OverJob = (ConvJob & { kind: 'picture'; border?: BorderJob }) | (ConvJob & { kind: 'sprites' });
export const overJobOf = (j: ConvJob): OverJob | null => ((j.kind === 'picture' && j.border) || (j.kind === 'sprites' && j.opts.whole) ? j as OverJob : null);
/** the borders of the screen that are open for one, and their colour where they are not */
export const openOf = (j: OverJob): { side: boolean; ends: boolean; border: number } => (j.kind === 'sprites' ? { side: true, ends: true, border: 0 } : { side: !!j.border?.side, ends: !!j.border?.ends, border: j.border?.border ?? 0 });
/** where the picture lies there, moved so */
export const overPlace = (j: OverJob, img: { width: number; height: number }, m: BorderMove): ConvPlace => (j.kind === 'sprites' ? wholePlace(img, { ...j.opts, ...m }) : borderPlace(img, { ...borderOpts(j), ...m }));
/** the pixels of what is made it is moved by at a time: whole ones, across and down */
export function overStep(j: OverJob): readonly [number, number] {
  if (j.kind === 'sprites') { const s = matShape(j.opts); return [s.hires ? 2 : 4, s.tall ? 2 : 1]; }
  return [CONV_MODES[CONV_FORMATS[j.opts.format].mode].wide ? 2 : 1, 1];
}
/** a move as it can be: a size there is, whole pixels, and some of the picture still seen */
export function movedTo(j: OverJob, img: { width: number; height: number }, m: BorderMove): BorderMove {
  const [bx, by] = overStep(j), size = Math.min(MOVE_SIZES[1], Math.max(MOVE_SIZES[0], Math.round(m.size * 100) / 100)), to = { x: bx * Math.round(m.x / bx), y: by * Math.round(m.y / by) };
  return { size, ...(j.kind === 'sprites' ? wholeMoved(img, { ...j.opts, size }, to) : borderMoved(img, { ...borderOpts(j), size }, to)) };
}
/** which sprites it gets, for a picture of this size */
export const shapeOfJob = (j: ConvJob, img: { width: number; height: number }): BorderShape | null => (j.kind === 'picture' && j.border ? borderShape(img, borderOpts(j)) : null);
/** where the sprites are that lie over the screen with its borders */
export function zonesOfJob(j: ConvJob, img: { width: number; height: number }): BorderZone[] {
  if (j.kind === 'sprites') { const s = matShape(j.opts); return j.opts.whole ? [wholeZone(s.hires > 0, s.tall)] : []; }
  const s = shapeOfJob(j, img);
  return s ? borderZones(s) : [];
}
/** how many pixels of the picture's width the rows above and below do not reach: with fewer sprites left than it takes */
export function endsShort(j: ConvJob, img: { width: number; height: number }): number {
  const s = shapeOfJob(j, img), z = s?.ends && borderZones(s).find(k => k.what === 'ends');
  if (!z || j.kind !== 'picture' || !j.border) return 0;
  // (the sides' sprites go all the way up and down: 48 pixels on each side)
  const p = borderPlace(img, borderOpts(j)), lo = Math.max(p.dx, s.side ? 48 : BORDERED.left), hi = Math.min(p.dx + p.dw, s.side ? 336 : BORDERED.left + 320), a = z.xs[0], b = a + z.cols * (z.wide ? 48 : 24);
  return Math.max(0, hi - lo) - Math.max(0, Math.min(hi, b) - Math.max(lo, a));
}
/** the borders that are opened and nothing of the picture lies over */
export function bordersMissed(j: ConvJob, img: { width: number; height: number }): { side: boolean; ends: boolean } {
  if (j.kind !== 'picture' || !j.border) return { side: false, ends: false };
  const p = borderPlace(img, borderOpts(j)), { left, top } = BORDERED;
  return { side: !!j.border.side && p.dx >= left && p.dx + p.dw <= left + 320, ends: !!j.border.ends && p.dy >= top && p.dy + p.dh <= top + 200 };
}
export const frameOfJob = (j: ConvJob): ConvFrame => (j.kind === 'sprites' ? matFrame(j.opts) : j.kind === 'chars' ? charFrame(j.opts) : j.border ? borderFrame(borderOpts(j)) : screenFrame(CONV_MODES[CONV_FORMATS[j.opts.format].mode].bug ? 3 : 0));
/** Where the sprites or the cells meet over the part of a picture that is converted, in the picture's pixels (a C64
 *  picture: none), and what of the part is drawn: less than it where it is cut to fit. */
export function convLines(j: ConvJob, img: { width: number; height: number }): { x: number[]; y: number[]; used: ConvArea } {
  const over = overJobOf(j);
  if (over) {
    // (what lies where the border is closed, or past what a screen shows, is not drawn)
    const p = overPlace(over, img, over.kind === 'sprites' ? over.opts : over.border!), r = borderRoom(openOf(over)), cut = (s: number, n: number, d: number, m: number, lo: number, room: number): [number, number] => { const k = n / m, a = Math.max(d, lo), b = Math.min(d + m, lo + room); return b > a ? [s + (a - d) * k, (b - a) * k] : [s, 0]; };
    const [x, w] = cut(p.sx, p.sw, p.dx, p.dw, r.x, r.w), [y, h] = cut(p.sy, p.sh, p.dy, p.dh, r.y, r.h);
    return { x: [], y: [], used: { x, y, w, h } };
  }
  const f = frameOfJob(j), part = convArea(img, j.opts.area), p = placed(img, j.opts.fit, j.opts.area, f), cw = j.kind === 'sprites' ? 24 : 8, ch = j.kind === 'sprites' ? 21 : 8;
  const along = (n: number, step: number, a: number, d: number, k: number, s: number, lo: number, hi: number) => (j.kind === 'picture' ? [] : Array.from({ length: Math.max(0, Math.ceil(n / step) - 1) }, (_, i) => s + ((i + 1) * step * a - d) * k).filter(v => v > lo + 1e-6 && v < hi - 1e-6));
  return {
    x: along(f.w, cw, f.ax, p.dx, p.sw / p.dw, p.sx, part.x, part.x + part.w), y: along(f.h, ch, f.ay, p.dy, p.sh / p.dh, p.sy, part.y, part.y + part.h),
    used: { x: p.sx, y: p.sy, w: p.sw, h: p.sh },
  };
}

/** the name of what is made of a picture: the picture's own, with the extension of the (first) file */
export function madeName(source: string, p: Pick<ConvPrefs, 'kind' | 'out' | 'picture'>): string {
  const out = outOf(p);
  return out ? `${source.replace(/\.[^.\\/]*$/, '') || 'picture'}.${out.exts[0]}` : convFileName(source, p.picture.format);
}
/** the names of all its files, from the name of the first: "cat.64c", "cat.scr", "cat.col" */
export function madeNames(first: string, exts: readonly string[]): string[] {
  const own = first.toLowerCase().endsWith(`.${exts[0]}`) ? first.slice(0, -exts[0].length - 1) : first;
  return exts.map((e, i) => (i ? `${own}.${e}` : first));
}
