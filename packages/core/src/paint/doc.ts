/* =====================================================================
 * What Paint draws in (spec 10.12): a picture of one of the C64's graphics modes, its layers, and its frames when it is
 * animated. It is the colours that were drawn, and not the C64's bytes: compile.ts makes those, and says what a C64 cannot
 * show. A colour is 0 to 15, or NONE where a layer has nothing and what is under it is seen.
 *
 *   picture   a bitmap of 320 × 200 in any of the modes a picture's file can have (c64/picture-convert.ts)
 *   chars     a screen made of characters, or a charset alone (`sheet`: cell n is character n)
 *   sprites   a mat of sprites, edge to edge, in layers on top of each other (c64/picture-sprites.ts)
 *
 * A picture or a screen of characters can have layers of sprites over it, and over its border.
 *
 * Places are the screen's own pixels (320 × 200 of them, or as many as the chars or the sprites cover), from its upper left
 * corner; the border is to the left of and above 0. A layer has pixels of its own size: two wide in multicolour.
 *
 * A document is never changed: each function gives a new one, which shares with the old one all that is the same. So undoing
 * is going back to the one before, and what was worked out for a frame is right as long as the frame is there.
 * ===================================================================== */
import { CHAR_COLS, CHAR_MODES, CHAR_ROWS, type CharMode } from '../c64/picture-chars';
import { CONV_FORMATS, CONV_MODES, convFormatsOf, type ConvFormat, type ConvMode, type ConvPalette } from '../c64/picture-convert';
import { BORDERED, WHOLE_TOP } from '../c64/border-plan';
import { MAT_LINE, matMaxCols, matMaxRows, matShape } from '../c64/picture-sprites';

/** no colour: what is under it is seen */
export const NONE = 255;
/** the screen's pixels */
export const SCREEN_W = 320, SCREEN_H = 200;

export type PaintKind = 'picture' | 'chars' | 'sprites';
export type PaintMode = ConvMode | 'text' | 'mctext' | 'ecm' | 'sprites';
export interface PaintModeInfo {
  kind: PaintKind; label: string; what: string;
  /** how many of the screen's pixels one of a drawn layer's is wide (a layer of sprites has its own) */
  pw: 1 | 2;
  /** two pictures shown in turn, the second a pixel to the right */
  fields: 1 | 2;
  /** the characters' mode */
  char?: CharMode;
}
const bitmap = (m: ConvMode): PaintModeInfo => ({ kind: 'picture', label: CONV_MODES[m].label, what: CONV_MODES[m].what, pw: CONV_MODES[m].wide ? 2 : 1, fields: CONV_MODES[m].frames });
const chars = (m: CharMode, label: string): PaintModeInfo => ({ kind: 'chars', label, what: CHAR_MODES[m].what, pw: 1, fields: 1, char: m });
export const PAINT_MODES: Record<PaintMode, PaintModeInfo> = {
  hires: bitmap('hires'), mc: bitmap('mc'), fli: bitmap('fli'), afli: bitmap('afli'), ifli: bitmap('ifli'), mci: bitmap('mci'),
  text: chars('hires', 'Characters, hires'), mctext: chars('multi', 'Characters, multicolour'), ecm: chars('ecm', 'Characters, extended colour (ECM)'),
  sprites: { kind: 'sprites', label: 'Sprites', what: 'sprites of 24 × 21 pixels edge to edge, in layers on top of each other: a hires one has one colour, a multicolour one three', pw: 1, fields: 1 },
};
export const PAINT_MODE_LIST: readonly PaintMode[] = ['mc', 'hires', 'fli', 'afli', 'ifli', 'mci', 'mctext', 'text', 'ecm', 'sprites'];

/** how the sprites of a layer lie: from the screen's pixel (x, y) on (the border is left of and above 0), edge to edge */
export interface PaintSprites {
  x: number; y: number; cols: number; rows: number;
  /** multicolour: pixels two wide, and two colours that all the sprites share */
  mc: boolean;
  /** each pixel twice as wide, twice as high */
  wide: boolean; tall: boolean;
  /** behind what is drawn in the picture, before its background ($d01b) */
  behind: boolean;
  /** $d025 and $d026 of each of its rows, when they are not the ones all sprites have (over a picture: a mat has them in the
   *  document) */
  pairs?: readonly number[];
}
/** what a layer was converted from, so that it can be done again with other settings: the picture's file, and the settings as
 *  the window has them */
export interface PaintMade { name: string; bytes: Uint8Array; how: string }
export interface PaintLayer {
  id: string; name: string; visible: boolean; locked: boolean;
  /** the same in every frame */
  still: boolean;
  sprites?: PaintSprites;
  made?: PaintMade;
}
/** What a layer has in a frame. `px`: a colour a pixel, row by row; `px2`: the second picture's, in the modes that show two in
 *  turn; `x`, `y`: where a layer of sprites lies in this frame, when not where the layer says. */
export interface Cel { readonly px: Uint8Array; readonly px2?: Uint8Array; readonly x?: number; readonly y?: number }
/** The file a frame was opened from, and its extension: what was not changed is saved with the bytes it had. `file`: of characters
 *  or sprites alone, whose `bytes` are them as a picture, the file itself, after whose first `head` bytes (where it loads) they are:
 *  how many it has, and what is not seen of them, are its own. */
export interface PaintWas { as: string; bytes: Uint8Array; file?: Uint8Array; head?: 0 | 2 }
/** `ticks`: how long it is shown, in fiftieths of a second */
export interface PaintFrame { ticks: number; cels: Readonly<Record<string, Cel>>; was?: PaintWas }
export type ClipWay = 'loop' | 'back' | 'pingpong' | 'once';
/** frames that belong together: a walk, a blink. `to` is the last of them */
export interface PaintClip { name: string; from: number; to: number; way: ClipWay }
export interface PaintMat { cols: number; rows: number; wide: boolean; tall: boolean; /** over the whole screen and its borders */ whole: boolean }

export interface PaintDoc {
  name: string; mode: PaintMode;
  /** the screen's pixels it covers */
  w: number; h: number;
  /** the file a picture is saved as */
  format: ConvFormat | null;
  /** chars: a charset, and not a screen */
  sheet: boolean;
  /** $d021 and $d020 */
  bg: number; border: number;
  /** a background for each raster line (FLI), in place of `bg` */
  bgs: Uint8Array | null;
  /** $d022 to $d024: chars' */
  ext: readonly [number, number, number];
  /** $d025 and $d026: of all the sprites, or, in a mat, of each of its rows */
  mc: readonly number[];
  /** the borders that are opened for the sprites in them: at the sides; above and below */
  side: boolean; ends: boolean;
  mat: PaintMat | null;
  palette: ConvPalette; paletteName: string;
  /** from the back to the front */
  layers: readonly PaintLayer[];
  frames: readonly PaintFrame[];
  clips: readonly PaintClip[];
}
export const PAINT_LAYERS_MAX = 40, PAINT_FRAMES_MAX = 600, PAINT_TICKS = 5, PAINT_TICKS_MAX = 500, PAINT_NAME_MAX = 60;
/** the most rows of sprites a layer over a picture has: from the first line of the border above to the last of the one below */
export const OVER_ROWS_MAX = 14;

export const paintKind = (d: Pick<PaintDoc, 'mode'>): PaintKind => PAINT_MODES[d.mode].kind;
export const fieldsOf = (d: Pick<PaintDoc, 'mode'>): 1 | 2 => PAINT_MODES[d.mode].fields;

/** the pixels of a layer: w × h of them, each pw × ph of the screen's, from the screen's (x, y) on */
export interface Grid { w: number; h: number; pw: number; ph: number; x: number; y: number }
export function layerGrid(d: PaintDoc, l: PaintLayer, cel?: Cel | null): Grid {
  const s = l.sprites;
  if (s) return { w: s.cols * (s.mc ? 12 : 24), h: s.rows * 21, pw: (s.mc ? 2 : 1) * (s.wide ? 2 : 1), ph: s.tall ? 2 : 1, x: cel?.x ?? s.x, y: cel?.y ?? s.y };
  const { pw } = PAINT_MODES[d.mode];
  return { w: d.w / pw, h: d.h, pw, ph: 1, x: 0, y: 0 };
}
/** What is seen of it in the window: the screen with its border, where there is one; else what it covers. */
export interface PaintField { x: number; y: number; w: number; h: number; border: boolean }
export function paintField(d: PaintDoc): PaintField {
  const whole = d.mat ? d.mat.whole : d.w === SCREEN_W && d.h === SCREEN_H && !d.sheet;
  return whole ? { x: -BORDERED.left, y: -BORDERED.top, w: BORDERED.width, h: BORDERED.height, border: true } : { x: 0, y: 0, w: d.w, h: d.h, border: false };
}
/** the colour behind all of it on a line of the screen */
export const backAt = (d: Pick<PaintDoc, 'bg' | 'bgs'>, y: number): number => (d.bgs ? d.bgs[Math.max(0, Math.min(d.bgs.length - 1, y))] & 15 : d.bg);

// ---- cels ---------------------------------------------------------------------------------------------------------
const blanks = new Map<number, Uint8Array>();
/** n pixels with nothing in them: always the same ones, so nothing may be written in them */
export function blankPixels(n: number): Uint8Array {
  let b = blanks.get(n);
  if (!b) { b = new Uint8Array(n).fill(NONE); blanks.set(n, b); }
  return b;
}
export const isBlank = (px: Uint8Array): boolean => { if (px === blanks.get(px.length)) return true; for (let i = 0; i < px.length; i++) if (px[i] !== NONE) return false; return true; };
/** a layer's cel in a frame; one that is not there has nothing in it */
export function celOf(d: PaintDoc, f: number, l: PaintLayer): Cel {
  const c = d.frames[f]?.cels[l.id];
  if (c) return c;
  const g = layerGrid(d, l), px = blankPixels(g.w * g.h);
  return fieldsOf(d) === 2 && !l.sprites ? { px, px2: px } : { px };
}
/** `f` done once to pixels that several frames have: they have the same ones afterwards too */
function once(f: (px: Uint8Array) => Uint8Array): (px: Uint8Array) => Uint8Array {
  const had = new Map<Uint8Array, Uint8Array>();
  return (px) => { let r = had.get(px); if (!r) had.set(px, r = f(px)); return r; };
}
export const layerOf = (d: PaintDoc, id: string | null | undefined): PaintLayer | undefined => d.layers.find(l => l.id === id);
/** a cel put in a frame, or in all of them when the layer is the same in every one */
export function withCel(d: PaintDoc, f: number, id: string, cel: Cel): PaintDoc {
  const still = layerOf(d, id)?.still;
  return { ...d, frames: d.frames.map((x, i) => (i === f || still ? { ...x, cels: { ...x.cels, [id]: cel } } : x)) };
}
/** several at once: [frame, cel] */
export function withCels(d: PaintDoc, id: string, cels: readonly (readonly [number, Cel])[]): PaintDoc {
  if (layerOf(d, id)?.still) return cels.length ? withCel(d, cels[0][0], id, cels[cels.length - 1][1]) : d;
  const by = new Map(cels);
  return { ...d, frames: d.frames.map((x, i) => { const c = by.get(i); return c ? { ...x, cels: { ...x.cels, [id]: c } } : x; }) };
}

// ---- new ones -----------------------------------------------------------------------------------------------------
const whole = (v: number | undefined, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
export interface NewPaint {
  mode: PaintMode; name?: string; format?: ConvFormat | null;
  /** chars and sprites: how many across and down */
  cols?: number; rows?: number;
  sheet?: boolean;
  wide?: boolean; tall?: boolean; whole?: boolean;
  /** sprites: the layers it begins with, hires ones in front */
  hires?: number; multi?: number;
  bg?: number; border?: number; palette?: ConvPalette; paletteName?: string;
}
/** the shape a mat of sprites can have: as many columns as there is room for with its layers */
export function paintMat(o: { cols?: number; rows?: number; wide?: boolean; tall?: boolean; whole?: boolean; hires?: number; multi?: number }): PaintMat & { hires: number; multi: number } {
  const s = matShape({ cols: o.cols ?? 1, rows: o.rows ?? 1, hires: o.hires ?? 0, multi: o.multi ?? (o.hires ? 0 : 1), wide: !!o.wide, tall: !!o.tall, whole: !!o.whole });
  return { cols: s.cols, rows: s.rows, wide: s.wide, tall: s.tall, whole: !!s.whole, hires: s.hires, multi: s.multi };
}
/** where the sprites of a mat lie: from the corner, or over the whole screen from the raster line the first of them begins on */
const matAt = (m: PaintMat): { x: number; y: number } => (m.whole ? { x: -BORDERED.left, y: WHOLE_TOP - 51 } : { x: 0, y: 0 });
const matSprites = (m: PaintMat, mc: boolean): PaintSprites => ({ ...matAt(m), cols: m.cols, rows: m.rows, mc, wide: m.wide, tall: m.tall, behind: false });
const matRoom = (m: PaintMat): { w: number; h: number } => (m.whole ? { w: SCREEN_W, h: SCREEN_H } : { w: m.cols * 24 * (m.wide ? 2 : 1), h: m.rows * 21 * (m.tall ? 2 : 1) });

export function newPaint(o: NewPaint): PaintDoc {
  const info = PAINT_MODES[o.mode], base = {
    name: (o.name ?? 'Untitled').slice(0, PAINT_NAME_MAX), mode: o.mode, sheet: false, bg: (o.bg ?? 0) & 15, border: (o.border ?? 0) & 15, bgs: null, ext: [11, 12, 15] as const, mc: [11, 1], side: false, ends: false, mat: null, format: null,
    palette: o.palette ?? 'pepto', paletteName: o.paletteName ?? '', clips: [], frames: [{ ticks: PAINT_TICKS, cels: {} }],
  };
  const drawing: PaintLayer = { id: 'l1', name: 'Layer 1', visible: true, locked: false, still: false };
  if (info.kind === 'picture') {
    const mode = o.mode as ConvMode, all = convFormatsOf(mode);
    return keptBack({ ...base, w: SCREEN_W, h: SCREEN_H, format: o.format && all.includes(o.format) ? o.format : all[0], layers: [drawing] });
  }
  if (info.kind === 'chars') {
    const sheet = !!o.sheet, max = CHAR_MODES[info.char!].max, cols = sheet ? 16 : whole(o.cols, 1, CHAR_COLS, CHAR_COLS), rows = sheet ? max / 16 : whole(o.rows, 1, CHAR_ROWS, CHAR_ROWS);
    return { ...base, w: cols * 8, h: rows * 8, sheet, layers: [drawing] };
  }
  const { hires, multi, ...mat } = paintMat(o), layers: PaintLayer[] = [];
  for (let k = 0; k < multi; k++) layers.push({ ...drawing, id: `l${layers.length + 1}`, name: multi + hires > 1 ? `Multicolour ${multi > 1 ? k + 1 : ''}`.trim() : 'Sprites', sprites: matSprites(mat, true) });
  for (let k = 0; k < hires; k++) layers.push({ ...drawing, id: `l${layers.length + 1}`, name: multi + hires > 1 ? `Hires ${hires > 1 ? k + 1 : ''}`.trim() : 'Sprites', sprites: matSprites(mat, false) });
  return { ...base, ...matRoom(mat), mat, layers };
}

// ---- layers -------------------------------------------------------------------------------------------------------
const newId = (d: PaintDoc): string => { let n = d.layers.length + 1; while (d.layers.some(l => l.id === `l${n}`)) n++; return `l${n}`; };
const freeName = (d: PaintDoc, stem: string): string => { let n = 1; while (d.layers.some(l => l.name === `${stem} ${n}`)) n++; return `${stem} ${n}`; };
/** Sprites lie over the picture: in front of the drawn layers. In a mat the hires ones are in front of the multicolour ones, as
 *  its programs have them. The order is kept otherwise. */
export function layerOrder(d: PaintDoc, layers: readonly PaintLayer[]): readonly PaintLayer[] {
  const rank = (l: PaintLayer): number => (!l.sprites ? 0 : d.mat ? (l.sprites.mc ? 1 : 2) : 1), sorted = layers.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map(x => x.l);
  return sorted.every((l, i) => l === layers[i]) ? layers : sorted;
}
const withLayers = (d: PaintDoc, layers: readonly PaintLayer[]): PaintDoc => ({ ...d, layers: layerOrder(d, layers) });
/** how many more layers of sprites a mat has room for */
export const matRoomFor = (d: PaintDoc): number => (!d.mat ? 0 : d.mat.whole ? 1 - d.layers.length : Math.floor(MAT_LINE / d.mat.cols) - d.layers.length);

/** A new layer in front of `over` (or of all). `sprites`: one of sprites, as it says. It is the last of the two answers. */
export function addLayer(d: PaintDoc, o: { name?: string; sprites?: Partial<PaintSprites>; over?: string | null } = {}): { doc: PaintDoc; id: string } {
  const id = newId(d);
  let sprites: PaintSprites | undefined;
  if (d.mat) sprites = matSprites(d.mat, o.sprites?.mc ?? true);
  else if (o.sprites) sprites = tidySprites({ x: 0, y: 0, cols: 1, rows: 1, mc: false, wide: false, tall: false, behind: false, ...o.sprites });
  const l: PaintLayer = { id, name: (o.name ?? freeName(d, sprites ? (d.mat ? (sprites.mc ? 'Multicolour' : 'Hires') : 'Sprites') : 'Layer')).slice(0, PAINT_NAME_MAX), visible: true, locked: false, still: false, ...(sprites ? { sprites } : {}) };
  const i = d.layers.findIndex(x => x.id === o.over), at = i < 0 ? d.layers.length : i + 1;
  return { doc: withLayers(d, [...d.layers.slice(0, at), l, ...d.layers.slice(at)]), id };
}
/** the places a layer of sprites can lie at, as the screen counts: some of it is over the screen or its border */
export function spriteRoom(s: Pick<PaintSprites, 'cols' | 'rows' | 'wide' | 'tall'>): { x0: number; x1: number; y0: number; y1: number } {
  const w = s.cols * 24 * (s.wide ? 2 : 1), h = s.rows * 21 * (s.tall ? 2 : 1);
  return { x0: -BORDERED.left - w + 8, x1: BORDERED.width - BORDERED.left - 8, y0: -BORDERED.top - h + 8, y1: BORDERED.height - BORDERED.top - 8 };
}
/* A sprite's place as the VIC counts it, and as the user reads and types it: the screen's upper left corner is 24, 50, so that one
 * at 0, 0 is hidden outside the picture. Left of 0 a PAL VIC counts down from 503, the last of its 504 places on a line: the
 * outermost eight pixels of the border at the left are 496 to 503. */
const VIC_X = 24, VIC_Y = 50, VIC_LINE = 504;
/** the VIC's X of a sprite whose left edge is at the screen's `x`. (Left of all that is seen, where the first of several across can
 *  be, no X has it: it is below 0 then.) */
export const spriteX = (x: number, wide = false): number => (x < -VIC_X && x + (wide ? 48 : 24) > -BORDERED.left ? x + VIC_X + VIC_LINE : x + VIC_X);
/** and the screen's of the VIC's: what is further to the right than any sprite is seen is at the left */
export const xOfSprite = (X: number): number => (X > (BORDERED.width + VIC_LINE - 48) / 2 ? X - VIC_LINE : X) - VIC_X;
/** The VIC's Y of a sprite whose first line is the screen's `y`. From 256 on, in the lower border, $d001 has it less 256. */
export const spriteY = (y: number): number => y + VIC_Y;
export const yOfSprite = (Y: number): number => Y - VIC_Y;
/** sprites as a C64 can show them: whole numbers, eight across at most, and some of them over the screen or its border */
export function tidySprites(s: PaintSprites): PaintSprites {
  const cols = whole(s.cols, 1, MAT_LINE, 1), rows = whole(s.rows, 1, OVER_ROWS_MAX, 1), r = spriteRoom({ cols, rows, wide: !!s.wide, tall: !!s.tall });
  return { ...(s.mc && s.pairs?.length ? { pairs: Array.from({ length: rows * 2 }, (_, i) => (s.pairs![i] ?? s.pairs![i & 1]) & 15) } : {}), cols, rows, mc: !!s.mc, wide: !!s.wide, tall: !!s.tall, behind: !!s.behind, x: whole(s.x, r.x0, r.x1, 0), y: whole(s.y, r.y0, r.y1, 0) };
}
export function removeLayer(d: PaintDoc, id: string): PaintDoc {
  if (d.layers.length < 2) return d;
  return { ...d, layers: d.layers.filter(l => l.id !== id), frames: d.frames.map(f => { if (!f.cels[id]) return f; const { [id]: _, ...cels } = f.cels; return { ...f, cels }; }) };
}
/** something of a layer changed. Another shape of its sprites keeps what is drawn where it still is */
export function setLayer(d: PaintDoc, id: string, p: Partial<Omit<PaintLayer, 'id' | 'sprites'>> & { sprites?: Partial<PaintSprites> }, frame = 0): PaintDoc {
  const l = layerOf(d, id);
  if (!l) return d;
  const sprites = l.sprites && p.sprites ? (d.mat ? { ...l.sprites, mc: p.sprites.mc ?? l.sprites.mc } : tidySprites({ ...l.sprites, ...p.sprites })) : l.sprites, next: PaintLayer = { ...l, ...p, ...(p.name != null ? { name: p.name.slice(0, PAINT_NAME_MAX) } : {}), sprites };
  if (!sprites) delete next.sprites;
  let { frames } = d;
  if (sprites && (sprites.cols !== l.sprites!.cols || sprites.rows !== l.sprites!.rows || sprites.mc !== l.sprites!.mc)) { const to = once(px => reshaped(px, l.sprites!, sprites)); frames = frames.map(f => { const c = f.cels[id]; return c ? { ...f, cels: { ...f.cels, [id]: { ...c, px: to(c.px) } } } : f; }); }
  // (made the same in every frame: as the frame that is shown has it)
  if (next.still && !l.still) { const c = frames[frame]?.cels[id]; frames = frames.map((f) => { const { [id]: _, ...rest } = f.cels; return { ...f, cels: c ? { ...rest, [id]: c } : rest }; }); }
  return withLayers({ ...d, frames }, d.layers.map(x => (x.id === id ? next : x)));
}
/** the pixels of sprites when there are others of them, or their pixels have another width */
function reshaped(px: Uint8Array, a: PaintSprites, b: PaintSprites): Uint8Array {
  const aw = a.cols * (a.mc ? 12 : 24), bw = b.cols * (b.mc ? 12 : 24), bh = b.rows * 21, out = new Uint8Array(bw * bh).fill(NONE);
  for (let y = 0; y < Math.min(a.rows * 21, bh); y++) for (let x = 0; x < bw; x++) {
    const sx = a.mc === b.mc ? x : a.mc ? x >> 1 : x * 2;
    if (sx >= aw) continue;
    const v = px[y * aw + sx];
    // (two pixels made one: the one that is drawn, when only one of them is)
    out[y * bw + x] = !a.mc && b.mc && v === NONE ? px[y * aw + sx + 1] : v;
  }
  return out;
}
/** a layer moved to a place among the others, from the back */
export function moveLayer(d: PaintDoc, id: string, to: number): PaintDoc {
  const l = layerOf(d, id);
  if (!l) return d;
  const rest = d.layers.filter(x => x !== l), at = Math.max(0, Math.min(rest.length, to));
  return withLayers(d, [...rest.slice(0, at), l, ...rest.slice(at)]);
}
/** a layer once more, in front of itself (a picture that has all the layers it can have stays as it is) */
export function copyLayer(d: PaintDoc, id: string): { doc: PaintDoc; id: string } {
  const l = layerOf(d, id);
  if (!l || d.layers.length >= PAINT_LAYERS_MAX) return { doc: d, id };
  const n = newId(d), i = d.layers.indexOf(l), made: PaintLayer = { ...l, id: n, name: `${l.name} copy`.slice(0, PAINT_NAME_MAX), ...(l.sprites ? { sprites: { ...l.sprites } } : {}) };
  return { doc: withLayers({ ...d, frames: d.frames.map(f => (f.cels[id] ? { ...f, cels: { ...f.cels, [n]: f.cels[id] } } : f)) }, [...d.layers.slice(0, i + 1), made, ...d.layers.slice(i + 1)]), id: n };
}
/** What is drawn over on pixels of another size: for each of `to`'s pixels the one of `from` that lies there, and of several the
 *  first that is drawn; NONE where there is none. */
export function regrid(px: Uint8Array, from: Grid, to: Grid): Uint8Array {
  const out = new Uint8Array(to.w * to.h).fill(NONE), nx = Math.max(1, Math.floor(to.pw / from.pw)), ny = Math.max(1, Math.floor(to.ph / from.ph));
  for (let y = 0; y < to.h; y++) for (let x = 0; x < to.w; x++) {
    const sx = Math.floor((to.x + x * to.pw - from.x) / from.pw), sy = Math.floor((to.y + y * to.ph - from.y) / from.ph);
    let v = NONE;
    for (let j = 0; j < ny && v === NONE; j++) for (let i = 0; i < nx && v === NONE; i++) if (sx + i >= 0 && sx + i < from.w && sy + j >= 0 && sy + j < from.h) v = px[(sy + j) * from.w + sx + i];
    out[y * to.w + x] = v;
  }
  return out;
}

// ---- two layers made one ------------------------------------------------------------------------------------------
/** what is drawn of a cel, in the screen's pixels; null: nothing */
function drawnBox(px: Uint8Array, g: Grid): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = g.w, y0 = -1, x1 = 0, y1 = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (px[y * g.w + x] !== NONE) { if (y0 < 0) y0 = y; y1 = y + 1; if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; }
  return y0 < 0 ? null : { x0: g.x + x0 * g.pw, y0: g.y + y0 * g.ph, x1: g.x + x1 * g.pw, y1: g.y + y1 * g.ph };
}
/** How many more sprites a layer of them (`down`) needs at each side to have room for what is drawn in another, in all the frames.
 *  Whole ones: each of those it has is the same sprite afterwards, with the same colour. */
function roomFor(d: PaintDoc, up: PaintLayer, down: PaintLayer): { l: number; t: number; r: number; b: number } {
  const out = { l: 0, t: 0, r: 0, b: 0 }, seen = new Set<string>(), num = new Map<Uint8Array, number>(), no = (px: Uint8Array): number => { let n = num.get(px); if (n == null) num.set(px, n = num.size); return n; };
  d.frames.forEach((_, k) => {
    const a = celOf(d, k, up), ga = layerGrid(d, up, a), gb = layerGrid(d, down, celOf(d, k, down)), key = [no(a.px), ga.x - gb.x, ga.y - gb.y].join();
    if (seen.has(key)) return;
    seen.add(key);
    const q = drawnBox(a.px, ga), w = (down.sprites!.mc ? 12 : 24) * gb.pw, h = 21 * gb.ph;
    if (!q) return;
    out.l = Math.max(out.l, Math.ceil((gb.x - q.x0) / w)); out.t = Math.max(out.t, Math.ceil((gb.y - q.y0) / h));
    out.r = Math.max(out.r, Math.ceil((q.x1 - gb.x - gb.w * gb.pw) / w)); out.b = Math.max(out.b, Math.ceil((q.y1 - gb.y - gb.h * gb.ph) / h));
  });
  return out;
}
/** Why a layer cannot be put into the one under it, as the end of a sentence; null: it can. */
export function mergeProblem(d: PaintDoc, id: string): string | null {
  const i = d.layers.findIndex(l => l.id === id), up = d.layers[i], down = d.layers[i - 1];
  if (!up || !down) return 'there is none under it';
  for (const l of [up, down]) if (!l.visible || l.locked) return `‘${l.name}’ is ${l.visible ? 'locked' : 'not shown'}`;
  if (!up.sprites || !down.sprites) return null;
  if (up.sprites.behind !== down.sprites.behind) return 'one of them is behind what is drawn in the picture, and the other before it';
  const s = down.sprites, { l, t, r, b } = roomFor(d, up, down), cols = s.cols + l + r, rows = s.rows + t + b;
  return cols > MAT_LINE || rows > OVER_ROWS_MAX ? `both together are ${cols} × ${rows} sprites, and a layer has ${MAT_LINE} × ${OVER_ROWS_MAX} at most` : null;
}
/** A layer put into the one under it, in every frame. Of sprites that go into the picture what lies over the screen: `lost` is how
 *  many of their pixels do not, in the frame that has most of them. Two layers of sprites: the lower one gets as many more as
 *  there is need for. (What cannot be done stays as it is: mergeProblem says why.) */
export function mergeDown(d: PaintDoc, id: string): { doc: PaintDoc; id: string; lost: number } {
  const i = d.layers.findIndex(l => l.id === id), up = d.layers[i], down = d.layers[i - 1];
  if (mergeProblem(d, id)) return { doc: d, id, lost: 0 };
  const s = down.sprites, more = s && up.sprites ? roomFor(d, up, down) : { l: 0, t: 0, r: 0, b: 0 }, grown = more.l + more.t + more.r + more.b > 0, still = up.still && down.still;
  let sprites = s;
  if (s && grown) {
    const w = 24 * (s.wide ? 2 : 1), h = 21 * (s.tall ? 2 : 1), cols = s.cols + more.l + more.r, rows = s.rows + more.t + more.b, x = s.x - more.l * w, y = s.y - more.t * h, u = up.sprites!, uh = 21 * (u.tall ? 2 : 1);
    const pair = (q: PaintSprites, row: number): number[] => { const n = Math.max(0, Math.min(q.rows - 1, row)); return q.pairs ? [q.pairs[n * 2], q.pairs[n * 2 + 1]] : [d.mc[0], d.mc[1]]; };
    // (a row that only the upper one has is in the colours it has there)
    const pairs = s.mc && (s.pairs || u.pairs) ? Array.from({ length: rows }, (_, r) => (r >= more.t && r < more.t + s.rows || !u.mc ? pair(s, r - more.t) : pair(u, Math.floor((y + r * h + h / 2 - u.y) / uh)))).flat() : undefined;
    sprites = { ...s, x, y, cols, rows, ...(pairs ? { pairs } : {}) };
  }
  const num = new Map<Uint8Array, number>(), no = (px: Uint8Array | undefined): number => { if (!px) return -1; let n = num.get(px); if (n == null) num.set(px, n = num.size); return n; }, made = new Map<string, { cel: Cel; lost: number }>(), drawn = d.layers.filter(l => !l.sprites && l.visible);
  let lost = 0;
  const frames = d.frames.map((f, k) => {
    const a = celOf(d, k, up), b = celOf(d, k, down), ga = layerGrid(d, up, a), gb = layerGrid(d, down, b), behind = !!up.sprites?.behind && !s, key = [no(a.px), no(a.px2), no(b.px), no(b.px2), ga.x - gb.x, ga.y - gb.y, ...(behind ? drawn.flatMap(l => { const c = celOf(d, k, l); return [no(c.px), no(c.px2)]; }) : [])].join();
    let r = made.get(key);
    if (!r) {
      const to: Grid = s && grown ? { ...gb, x: gb.x - more.l * (gb.w / s.cols) * gb.pw, y: gb.y - more.t * 21 * gb.ph, w: (gb.w / s.cols) * sprites!.cols, h: 21 * sprites!.rows } : gb;
      const over = (x: Uint8Array, y: Uint8Array, second: boolean): Uint8Array => {
        // (the second of two pictures lies a pixel to the right)
        const at = second ? { ...to, x: to.x + 1 } : to, t = !up.sprites ? x : regrid(x, ga, at), out = grown ? regrid(y, gb, to) : y.slice();
        for (let n = 0; n < out.length; n++) {
          if (t[n] === NONE) continue;
          if (behind) { const back = backAt(d, Math.floor(n / to.w)); if (drawn.some(l => { const c = celOf(d, k, l), v = (second ? c.px2 ?? c.px : c.px)[n]; return v !== NONE && v !== back; })) continue; }
          out[n] = t[n];
        }
        return out;
      };
      let off = 0;
      if (up.sprites && !s) for (let n = 0; n < a.px.length; n++) if (a.px[n] !== NONE) { const px = n % ga.w, x = ga.x + px * ga.pw, y = ga.y + ((n - px) / ga.w) * ga.ph; if (x + ga.pw <= 0 || y + ga.ph <= 0 || x >= d.w || y >= d.h) off++; }
      made.set(key, r = { cel: { px: over(a.px, b.px, false), ...(b.px2 ? { px2: over(up.sprites ? a.px : a.px2 ?? a.px, b.px2, true) } : {}) }, lost: off });
    }
    lost = Math.max(lost, r.lost);
    const { [up.id]: _, ...rest } = f.cels, place = b.x != null || b.y != null ? { x: gb.x - (sprites && s ? s.x - sprites.x : 0), y: gb.y - (sprites && s ? s.y - sprites.y : 0) } : {};
    return { ...f, cels: { ...rest, [down.id]: { ...r.cel, ...place } } };
  });
  const { made: _made, ...plain } = down;
  return { doc: { ...d, frames, layers: d.layers.filter(l => l !== up).map(l => (l === down ? { ...plain, still, ...(sprites ? { sprites } : {}) } : l)) }, id: down.id, lost };
}

// ---- frames -------------------------------------------------------------------------------------------------------
/** the clips after frames were put in or taken out: `at` the first place, `n` how many (below 0: taken out) */
function clipsMoved(clips: readonly PaintClip[], at: number, n: number): PaintClip[] {
  return clips.flatMap((c) => {
    if (n >= 0) return [{ ...c, from: c.from >= at ? c.from + n : c.from, to: c.to >= at ? c.to + n : c.to }];
    const gone = (v: number) => Math.max(0, Math.min(-n, v - at)), from = c.from - gone(c.from), to = c.to + 1 - gone(c.to + 1) - 1;
    return to >= from ? [{ ...c, from, to }] : [];
  });
}
/** A frame put in at `at`: a copy of `of`, or (null) an empty one, in which only the layers that are still are there. */
export function addFrame(d: PaintDoc, at: number, of: number | null, n = 1): PaintDoc {
  if (d.frames.length + n > PAINT_FRAMES_MAX) return d;
  const near = d.frames[Math.max(0, Math.min(d.frames.length - 1, of ?? at - 1))], still = Object.fromEntries(d.layers.filter(l => l.still && near.cels[l.id]).map(l => [l.id, near.cels[l.id]]));
  const made: PaintFrame = of != null ? { ...d.frames[of] } : { ticks: near.ticks, cels: still };
  return { ...d, frames: [...d.frames.slice(0, at), ...Array.from({ length: n }, () => ({ ...made })), ...d.frames.slice(at)], clips: clipsMoved(d.clips, at, n) };
}
export function removeFrames(d: PaintDoc, from: number, to: number): PaintDoc {
  const n = to - from + 1;
  if (n < 1 || n >= d.frames.length) return d;
  return { ...d, frames: [...d.frames.slice(0, from), ...d.frames.slice(to + 1)], clips: clipsMoved(d.clips, from, -n) };
}
/** Frames moved: those from `from` to `to` go before the one that is at `at`. A clip goes with its frames: with all of them, or
 *  with those of them that stay when a part is taken out of it; what is put down between two of its frames is in it. */
export function moveFrames(d: PaintDoc, from: number, to: number, at: number): PaintDoc {
  if (at >= from && at <= to + 1) return d;
  const part = d.frames.slice(from, to + 1), rest = [...d.frames.slice(0, from), ...d.frames.slice(to + 1)], n = part.length, k = at > to ? at - n : at;
  const now = (f: number): number => { if (f >= from && f <= to) return f - from + k; const r = f > to ? f - n : f; return r >= k ? r + n : r; };
  const clips = d.clips.map((c) => {
    // (to another place in the same clip: it has the same frames, in another order)
    if (from >= c.from && to <= c.to && at >= c.from && at <= c.to + 1) return c;
    const all = from <= c.from && to >= c.to;
    return { ...c, from: now(all || c.from < from || c.from > to ? c.from : to + 1), to: now(all || c.to < from || c.to > to ? c.to : from - 1) };
  });
  return { ...d, frames: [...rest.slice(0, k), ...part, ...rest.slice(k)], clips };
}
/** frames in the other order; a clip that is all among them is where its frames are then */
export const reverseFrames = (d: PaintDoc, from: number, to: number): PaintDoc => ({
  ...d, frames: [...d.frames.slice(0, from), ...d.frames.slice(from, to + 1).reverse(), ...d.frames.slice(to + 1)], clips: d.clips.map(c => (c.from >= from && c.to <= to ? { ...c, from: from + to - c.to, to: from + to - c.from } : c)),
});
export const setTicks = (d: PaintDoc, from: number, to: number, ticks: number): PaintDoc => { const t = whole(ticks, 1, PAINT_TICKS_MAX, PAINT_TICKS); return { ...d, frames: d.frames.map((f, i) => (i >= from && i <= to && f.ticks !== t ? { ...f, ticks: t } : f)) }; };
/** the frames a clip shows, one round of it in their order */
export function clipRound(c: Pick<PaintClip, 'from' | 'to' | 'way'>): number[] {
  const up = Array.from({ length: c.to - c.from + 1 }, (_, i) => c.from + i);
  return c.way === 'back' ? up.reverse() : c.way === 'pingpong' && up.length > 2 ? [...up, ...up.slice(1, -1).reverse()] : up;
}
/** how long frames are shown, in fiftieths of a second */
export const ticksOf = (d: PaintDoc, frames: readonly number[]): number => frames.reduce((n, f) => n + (d.frames[f]?.ticks ?? 0), 0);

// ---- another size, another mode -----------------------------------------------------------------------------------
/** A screen of chars, or a mat of sprites, with more or fewer of them: what is drawn stays where it is. */
export function resizePaint(d: PaintDoc, cols: number, rows: number): PaintDoc {
  const info = PAINT_MODES[d.mode];
  if (info.kind === 'chars' && !d.sheet) {
    const w = whole(cols, 1, CHAR_COLS, CHAR_COLS) * 8, h = whole(rows, 1, CHAR_ROWS, CHAR_ROWS) * 8, from: Grid = { w: d.w, h: d.h, pw: 1, ph: 1, x: 0, y: 0 }, to: Grid = { ...from, w, h };
    const layers = new Set(d.layers.filter(l => !l.sprites).map(l => l.id)), cut = once(px => regrid(px, from, to));
    return { ...d, w, h, frames: d.frames.map(f => ({ ticks: f.ticks, cels: Object.fromEntries(Object.entries(f.cels).map(([id, c]) => [id, layers.has(id) ? { ...c, px: cut(c.px) } : c])) })) };
  }
  if (!d.mat || d.mat.whole) return d;
  const mat = { ...d.mat, cols: whole(cols, 1, matMaxCols(d.mat.wide, d.layers.length), 1), rows: whole(rows, 1, matMaxRows(d.mat.tall), 1) };
  return reshapeMat(d, mat);
}
/** a mat with another shape; `mc` has a pair for each row when it had */
export function reshapeMat(d: PaintDoc, mat: PaintMat): PaintDoc {
  const to = new Map(d.layers.map(l => [l.id, once(px => reshaped(px, l.sprites!, matSprites(mat, l.sprites!.mc)))])), pairs = d.mc.length > 2 ? Array.from({ length: mat.rows * 2 }, (_, i) => d.mc[i] ?? d.mc[i & 1]) : d.mc;
  return {
    ...d, ...matRoom(mat), mat, mc: pairs, layers: d.layers.map(l => ({ ...l, sprites: matSprites(mat, l.sprites!.mc) })),
    frames: d.frames.map(f => ({ ...f, cels: Object.fromEntries(Object.entries(f.cels).map(([id, c]) => [id, { px: to.get(id)!(c.px) }])) })),
  };
}

/** What is seen of the background drawn in its colour, in a picture that gets another one: on the lines of the screen where that
 *  (`to`) is not the same, in the lowest of the layers that are seen. `from`: the first of the screen's pixels across that can be
 *  drawn in. */
export function backDrawn(d: PaintDoc, to: (y: number) => number, from = 0): PaintDoc {
  const lines = Array.from({ length: d.h }, (_, y) => backAt(d, y) !== (to(y) & 15)), low = d.layers.find(l => !l.sprites && l.visible);
  if (!low || !lines.includes(true)) return d;
  const { pw } = PAINT_MODES[d.mode], w = d.w / pw, x0 = from / pw, fill = once(px => px.map((v, i) => { const x = i % w, y = (i - x) / w; return v === NONE && x >= x0 && lines[y] ? backAt(d, y) : v; }));
  return { ...d, frames: d.frames.map((f, k) => { const c = celOf(d, k, low); return { ...f, cels: { ...f.cels, [low.id]: { ...c, px: fill(c.px), ...(c.px2 ? { px2: fill(c.px2) } : {}) } } }; }) };
}
/** how many of the screen's pixels at the left a mode cannot draw in */
export const firstOf = (mode: PaintMode): number => (PAINT_MODES[mode].kind === 'picture' && CONV_MODES[mode as ConvMode].bug ? 24 : 0);
/** A picture, a screen of chars or a charset in another mode of its size (a charset: as many characters as that has, the first
 *  ones). Pixels made two wide take the colour most of them have (the left one's, of two different ones); two pictures in turn
 *  made one are mixed as a checkerboard. `format`: the file it is then; when none is said, one that keeps its background. One
 *  that does not has that drawn in the picture. */
export function changeMode(d: PaintDoc, mode: PaintMode, format?: ConvFormat | null): PaintDoc {
  const a = PAINT_MODES[d.mode], b = PAINT_MODES[mode];
  if (a.kind === 'sprites' || b.kind === 'sprites') return d;
  if (b.kind === 'picture' && (d.w !== SCREEN_W || d.h !== SCREEN_H || d.sheet)) return d;
  const all = b.kind === 'picture' ? convFormatsOf(mode as ConvMode) : [], same = [format, d.format].find(f => f && all.includes(f)) ?? ((d.bg || d.bgs) && all.find(f => !CONV_FORMATS[f].black)) ?? all[0];
  const h = d.sheet ? CHAR_MODES[b.char!].max / 2 : d.h, next = keptBack({ ...d, mode, h, format: same || all[0] || null, bgs: b.kind === 'picture' ? d.bgs : null }), from = backDrawn(d, y => backAt(next, y), firstOf(mode));
  const drawn = new Set(d.layers.filter(l => !l.sprites).map(l => l.id)), aw = d.w / a.pw, bw = d.w / b.pw;
  const across = once((px) => {
    if (aw === bw && h === d.h) return px;
    const out = new Uint8Array(bw * h).fill(NONE);
    for (let y = 0; y < Math.min(h, d.h); y++) for (let x = 0; x < bw; x++) {
      if (aw <= bw) { out[y * bw + x] = px[y * aw + (aw < bw ? x >> 1 : x)]; continue; }
      const l = px[y * aw + 2 * x], r = px[y * aw + 2 * x + 1];
      out[y * bw + x] = l === NONE ? r : l;
    }
    return out;
  }), mixes = new Map<Uint8Array, Map<Uint8Array, Uint8Array>>();
  const mixed = (p: Uint8Array, q: Uint8Array): Uint8Array => { let m = mixes.get(p); if (!m) mixes.set(p, m = new Map()); let r = m.get(q); if (!r) m.set(q, r = Uint8Array.from(p, (v, i) => ((i % aw) + Math.floor(i / aw)) & 1 ? q[i] : v)); return r; };
  const cel = (c: Cel): Cel => {
    const px = across(a.fields === 2 && b.fields === 1 && c.px2 && c.px2 !== c.px ? mixed(c.px, c.px2) : c.px);
    return { px, ...(b.fields === 2 ? { px2: c.px2 && a.fields === 2 ? across(c.px2) : px } : {}) };
  };
  return { ...next, frames: from.frames.map(f => ({ ticks: f.ticks, cels: Object.fromEntries(Object.entries(f.cels).map(([id, c]) => [id, drawn.has(id) ? cel(c) : c])) })) };
}
/** the formats a picture can be saved in: those of its mode */
export const paintFormats = (d: PaintDoc): readonly ConvFormat[] => (paintKind(d) === 'picture' ? convFormatsOf(d.mode as ConvMode) : []);
/** the file's format has one background for the whole picture, and it is black */
export const blackOnly = (d: PaintDoc): boolean => !!d.format && !!CONV_FORMATS[d.format].black;
/** the format keeps a background for each raster line */
export const lineBacks = (d: PaintDoc): boolean => d.format === 'bml' || d.format === 'gun';
/** how many lines have one of their own in such a format: the VIC-II's last bad line is the 197th, and the three after it have
 *  its */
export const BACK_LINES = 197;
/** the background as far as the picture's file keeps it: black where it keeps none, and one for each line only where it has them */
const keptBack = (d: PaintDoc): PaintDoc => (blackOnly(d) ? (d.bg || d.bgs ? { ...d, bg: 0, bgs: null } : d) : d.bgs && !lineBacks(d) ? { ...d, bgs: null } : d);
/** another background: of the lines `at` alone in a format that has one for each */
export function setBack(d: PaintDoc, c: number, at?: { y: number; h: number } | null): PaintDoc {
  if (blackOnly(d)) return d;
  if (!lineBacks(d) || !at) return { ...d, bg: c & 15, bgs: null };
  const from = Math.min(at.y, BACK_LINES - 1), bgs = Uint8Array.from({ length: BACK_LINES }, (_, y) => (y >= from && y < at.y + at.h ? c & 15 : backAt(d, y)));
  return bgs.every(v => v === bgs[0]) ? { ...d, bg: bgs[0], bgs: null } : { ...d, bgs };
}
