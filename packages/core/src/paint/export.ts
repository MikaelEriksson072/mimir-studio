/* =====================================================================
 * What Paint saves (spec 10.12): a frame as the file a C64's programs have such pictures in, the bytes alone, and pictures for
 * this computer: PNG, a sheet of all the frames, an animated GIF.
 * ===================================================================== */
import { CONV_FORMATS, convColors, convFile, type ConvPalette, type ConvPicture } from '../c64/picture-convert';
import { pngColours } from '../c64/png';
import { charsetFile, safeFileName, spriteFile } from '../library';
import { writeGfxPic } from '../gfx-pic';
import type { CharPicture } from '../c64/picture-chars';
import { fitChars, colourDistances } from './cells';
import { matMaxCols, matMaxRows, matShape, type SpriteMat } from '../c64/picture-sprites';
import { BORDERED, WHOLE_TOP } from '../c64/border-plan';
import { charBacks, compile, flatten, pairOf, paintMatOf, wasData, wasPicture, type Compiled } from './compile';
import { NONE, PAINT_MODES, paintField, paintKind, type PaintDoc, type PaintLayer, type PaintWas } from './doc';
import { PAINT_EXT, writePaint } from './file';
import { BORDER_BYTE } from './from';
import { writeGif } from './gif';
import { animLayers, spriteAnimOf } from './sprite-anim';
import { SPRITE_ANIM_EXT, writeSpriteAnim } from '../sprite-anim-file';
import { mixed, paintView, type PaintView } from './view';

/** a way to save a frame, or all of them */
export interface PaintSave { id: string; label: string; what: string; ext: string; /** all the frames in one file */ all?: boolean }
/** a part of a layer of sprites that a file of them can have: from a column and a row on */
interface LayerPart { id: string; name: string; col: number; row: number; cols: number; rows: number; whole: boolean }
/** A layer of sprites as files of them have it: all of it, or, when it has more rows than those can have (or columns, of sprites
 *  twice as wide), in parts. One that lies over the whole screen and its borders is one of those. */
function partsOf(d: PaintDoc, l: PaintLayer): LayerPart[] {
  const s = l.sprites!, all = matShape({ cols: 1, rows: 1, hires: s.mc ? 0 : 1, multi: s.mc ? 1 : 0, wide: s.wide, tall: s.tall, whole: true }), at = (v: number | undefined, or: number, is: number): boolean => (v ?? or) === is;
  if (s.wide && s.cols === all.cols && s.rows === all.rows && d.frames.every(({ cels: { [l.id]: c } }) => at(c?.x, s.x, -BORDERED.left) && at(c?.y, s.y, WHOLE_TOP - 51))) return [{ id: l.id, name: l.name, col: 0, row: 0, cols: s.cols, rows: s.rows, whole: true }];
  const mc = matMaxCols(s.wide), mr = matMaxRows(s.tall), out: LayerPart[] = [], of = (w: string, from: number, n: number, max: number): string => (n === max ? '' : n > 1 ? `, ${w}s ${from + 1} to ${from + n}` : `, ${w} ${from + 1}`);
  for (let row = 0; row < s.rows; row += mr) for (let col = 0; col < s.cols; col += mc) {
    const cols = Math.min(mc, s.cols - col), rows = Math.min(mr, s.rows - row);
    out.push({ id: out.length ? `${l.id}.${out.length + 1}` : l.id, name: `${l.name}${of('row', row, rows, s.rows)}${of('column', col, cols, s.cols)}`, col, row, cols, rows, whole: false });
  }
  return out;
}
/** The sprites' animation for the macro SpriteAnim: of all the layers of sprites that are seen, and, over a picture, of each by itself. */
function animSaves(d: PaintDoc): PaintSave[] {
  const layers = animLayers(d), what = 'all the frames and clips, for your own program: the macro SpriteAnim plays it', save = (id: string, label: string): PaintSave => ({ id, label, what, ext: SPRITE_ANIM_EXT, all: true });
  return !layers.length ? [] : [save('anim', 'Sprite animation'), ...(d.mat || layers.length < 2 ? [] : layers.map(l => save(`anim:${l.id}`, `Sprite animation of ${l.name}`)))];
}
/** the files the C64's pictures are kept in, that this one can be saved as */
export function paintSaves(d: PaintDoc): PaintSave[] {
  const kind = paintKind(d), own: PaintSave = { id: 'paint', label: 'Paint', what: 'all of it: the layers, the frames, the palette', ext: PAINT_EXT, all: true };
  const over = d.mat ? [] : d.layers.filter(l => l.sprites && l.visible).reverse().flatMap(l => partsOf(d, l).map((p, _i, all): PaintSave => ({ id: `layer:${p.id}`, label: `Sprites of ${p.name}`, what: `the sprites of this layer${all.length > 1 ? ' that one file has room for' : ''}, how they lie and their colours in one file`, ext: 'mspr' })));
  if (kind === 'picture') { const f = CONV_FORMATS[d.format!]; return [own, { id: 'c64', label: f.label, what: `the picture as a C64 program reads it${over.length ? ', without its sprites' : ''}`, ext: f.ext }, ...over, ...animSaves(d)]; }
  if (kind === 'chars') return [own, { id: 'c64', label: 'Mimir\'s picture of characters', what: 'the charset, the screen and all its colours in one file', ext: 'mchr' }, { id: 'chars', label: 'Charset', what: 'the characters alone, 8 bytes each, with a load address', ext: '64c' }, ...(d.sheet ? [] : [{ id: 'screen', label: 'Screen', what: 'the codes, a byte a cell', ext: 'scr' }, { id: 'colours', label: 'Colour RAM', what: 'a colour a cell', ext: 'col' }]), ...over, ...animSaves(d)];
  return [own, { id: 'c64', label: 'Mimir\'s picture of sprites', what: 'the sprites, how they lie and all their colours in one file', ext: 'mspr' }, { id: 'sprites', label: 'Sprites', what: '64 bytes each, the last one with its colour', ext: 'spr' }, ...animSaves(d)];
}
/** A frame's picture as a file. What else there was in the one it was opened from (a program's own bytes, and what nothing
 *  reads) is there still: a picture that was not changed is saved as the file it was. */
function pictureFile(d: PaintDoc, f: number, c: Compiled): Uint8Array {
  const format = d.format!, file = (p: ConvPicture, border: number) => { const b = convFile(p, format), at = BORDER_BYTE[format]; if (at != null) b[at] = border; return b; }, now = file(c.picture!.picture, d.border), w = d.frames[f].was, was = wasPicture(w);
  if (!w || was?.format !== format) return now;
  const at = BORDER_BYTE[format], old = file(was.picture, at != null && at < w.bytes.length ? w.bytes[at] & 15 : 0), out = new Uint8Array(Math.max(now.length, w.bytes.length));
  for (let i = 0; i < out.length; i++) out[i] = i < w.bytes.length && (i >= now.length || now[i] === old[i]) ? w.bytes[i] : now[i];
  return out;
}
/** the layers of sprites over a picture, from the front, each as a mat of its own (or several: partsOf): what has only the one
 *  layer's colours */
export function layerMats(d: PaintDoc, f: number): { id: string; name: string; mat: SpriteMat }[] {
  if (d.mat) return [];
  return [...compile(d, f).sprites].reverse().flatMap(({ layer, sprites }) => partsOf(d, layer).map(({ id, name, col, row, cols, rows, whole }) => {
    const s = layer.sprites!, mc = new Uint8Array(rows * 2), own = new Uint8Array(cols * rows * 64);
    for (let r = 0; r < rows; r++) {
      const [a, b] = pairOf(d, layer, row + r);
      mc[r * 2] = a; mc[r * 2 + 1] = b;
      own.set(sprites.subarray(((row + r) * s.cols + col) * 64, ((row + r) * s.cols + col + cols) * 64), r * cols * 64);
    }
    return { id, name, mat: { cols, rows, hires: s.mc ? 0 : 1, multi: s.mc ? 1 : 0, wide: s.wide, tall: s.tall, ...(whole ? { whole } : {}), sprites: own, mc, bg: d.bg } };
  }));
}
/** Characters or sprites (`now`, `each` bytes one) as the file they were opened from: where it loads and how many it has are its
 *  own, as long as nothing is drawn in those after them, and so is every byte that is what it was then. (A sprite's 64th, which
 *  some programs keep its colour in and others nothing, is another only when its colour is.) */
function asOpened(now: Uint8Array, was: PaintWas, shape: string, each: number): Uint8Array {
  const file = was.file!, head = was.head ?? 0, old = wasData(was), same = old && old.shape === shape && old.data.length === now.length ? old.data : null, n = file.length - head;
  let end = same ? n : now.length;
  if (same) for (let i = now.length - 1; i >= n; i--) if (now[i] !== same[i]) { end = Math.ceil((i + 1) / each) * each; break; }
  const out = new Uint8Array(head + end);
  out.set(file.subarray(0, head));
  for (let i = 0; i < end; i++) out[head + i] = same && i < n && now[i] === same[i] ? file[head + i] : now[i];
  return out;
}
/** a frame as such a file */
export function paintBytes(d: PaintDoc, f: number, id: string): Uint8Array {
  if (id === 'paint') return writePaint(d);
  if (id === 'anim' || id.startsWith('anim:')) { const a = spriteAnimOf(d, id.slice(5) || null); if ('problem' in a) throw new Error(`There is no sprite animation in it: ${a.problem}`); return writeSpriteAnim(a); }
  if (id.startsWith('layer:')) { const m = layerMats(d, f).find(x => `layer:${x.id}` === id); if (!m) throw new Error('there is no such layer'); return writeGfxPic({ kind: 'sprites', mat: m.mat }); }
  const c = compile(d, f), { was } = d.frames[f];
  if (c.picture) return pictureFile(d, f, c);
  if (c.chars) { const p = c.chars.chars; return id === 'chars' ? (d.sheet && was?.file ? asOpened(p.chars, was, '', 8) : charsetFile(p.chars, 0x3800)) : id === 'screen' ? p.screen.slice() : id === 'colours' ? p.color.slice() : writeGfxPic({ kind: 'chars', pic: p }); }
  const m = paintMatOf(d, f)!;
  return id === 'sprites' ? (was?.file ? asOpened(m.sprites, was, [m.cols, m.rows, m.hires + m.multi].join(), 64) : spriteFile(m.sprites)) : writeGfxPic({ kind: 'sprites', mat: m });
}
/** a frame's file name: the document's, and its number when there are several */
export const paintFileName = (d: PaintDoc, ext: string, f: number | null = null): string => `${safeFileName(d.name) || 'picture'}${f == null ? '' : `-${String(f + 1).padStart(String(d.frames.length).length, '0')}`}.${ext}`;

/** Screens of characters with one charset for all of them: as one tall screen, so that what looks the same in two frames is one
 *  character. null: there are more than a charset has. */
export function sharedCharset(d: PaintDoc, frames: readonly number[]): { pics: CharPicture[]; used: number; max: number; over: number } {
  const info = PAINT_MODES[d.mode], cols = d.w / 8, rows = d.h / 8, each = d.w * d.h, px = new Uint8Array(each * frames.length);
  frames.forEach((f, i) => px.set(flatten(d, f).px, i * each));
  const r = fitChars(info.char!, px, cols, rows * frames.length, false, charBacks(d), colourDistances(d.palette)), n = cols * rows;
  return { used: r.used, max: r.max, over: Math.max(0, r.used - r.max), pics: frames.map((_, i) => ({ ...r.chars, cols, rows, screen: r.chars.screen.slice(i * n, (i + 1) * n), color: r.chars.color.slice(i * n, (i + 1) * n) })) };
}

// ---- pictures for this computer -----------------------------------------------------------------------------------
export interface PictureHow {
  /** so many times as large */
  scale: number;
  /** with the border around it, where there is one */
  border: boolean;
  /** see-through where nothing is drawn */
  clear: boolean;
}
/** the colours of a view: the sixteen, and the mixes of two that are in it */
class Inks {
  rgb: [number, number, number][] = []; private at = new Map<number, number>();
  constructor(private palette: ConvPalette, clear: boolean) { if (clear) this.rgb.push([0, 0, 0]); for (let c = 0; c < 16; c++) { this.at.set(c * 17, this.rgb.length); this.rgb.push([...convColors(palette)[c]]); } }
  of(a: number, b: number): number { const k = a <= b ? a * 16 + b : b * 16 + a; let n = this.at.get(k); if (n == null) { n = this.rgb.length; this.rgb.push(mixed(this.palette, a, b)); this.at.set(k, n); } return n; }
}
function drawn(v: PaintView, o: PictureHow, inks: Inks): { w: number; h: number; px: Uint8Array } {
  const { field } = v, cut = field.border && !o.border, x0 = cut ? -field.x : 0, y0 = cut ? -field.y : 0, w = cut ? 320 : field.w, h = cut ? 200 : field.h, k = o.scale, px = new Uint8Array(w * k * h * k);
  for (let y = 0; y < h; y++) {
    const row = y * k * w * k;
    for (let x = 0; x < w; x++) { const i = (y + y0) * field.w + x + x0, a = v.a[i], b = v.b ? v.b[i] : a, c = a === NONE && b === NONE ? 0 : inks.of(a === NONE ? b : a, b === NONE ? a : b); for (let q = 0; q < k; q++) px[row + x * k + q] = c; }
    for (let q = 1; q < k; q++) px.copyWithin(row + q * w * k, row, row + w * k);
  }
  return { w: w * k, h: h * k, px };
}
const viewOf = (d: PaintDoc, f: number, o: PictureHow) => paintView(d, compile(d, f), { clear: o.clear });
/** a frame as a PNG, in the colours of its palette */
export function paintPng(d: PaintDoc, f: number, o: PictureHow): Uint8Array {
  const inks = new Inks(d.palette, o.clear), r = drawn(viewOf(d, f, o), o, inks);
  return pngColours(r.w, r.h, r.px, inks.rgb, o.clear ? 0 : null);
}
/** the most pixels a sheet can have: what there is memory for */
const SHEET_MAX = 1e8;
/** the frames beside each other as a PNG, `across` of them in a row */
export function paintSheet(d: PaintDoc, frames: readonly number[], o: PictureHow & { across: number }): Uint8Array {
  const field = paintField(d), part = field.border && !o.border ? { w: 320, h: 200 } : field, size = part.w * part.h * o.scale * o.scale * frames.length;
  if (size > SHEET_MAX) throw new Error(`${frames.length} frames of ${(part.w * o.scale).toLocaleString('en')} × ${(part.h * o.scale).toLocaleString('en')} pixels are more than one picture has room for: fewer of them, or each less large`);
  const inks = new Inks(d.palette, o.clear), all = frames.map(f => drawn(viewOf(d, f, o), o, inks)), { w, h } = all[0], cols = Math.max(1, Math.min(o.across, all.length)), rows = Math.ceil(all.length / cols), W = w * cols, px = new Uint8Array(W * h * rows).fill(o.clear ? 0 : inks.of(d.bg, d.bg));
  all.forEach((r, i) => { const x = (i % cols) * w, y = Math.floor(i / cols) * h; for (let k = 0; k < h; k++) px.set(r.px.subarray(k * w, (k + 1) * w), (y + k) * W + x); });
  return pngColours(W, h * rows, px, inks.rgb, o.clear ? 0 : null);
}
/** the frames as an animated GIF, each as long as it is shown */
export function paintGif(d: PaintDoc, frames: readonly number[], o: PictureHow & { loop: boolean }): Uint8Array {
  const inks = new Inks(d.palette, o.clear), all = frames.map(f => ({ r: drawn(viewOf(d, f, o), { ...o, scale: 1 }, inks), ticks: d.frames[f].ticks }));
  return writeGif(all[0].r.w, all[0].r.h, all.map(a => ({ px: a.r.px, ticks: a.ticks })), inks.rgb, { clear: o.clear ? 0 : null, loop: o.loop, scale: o.scale });
}
