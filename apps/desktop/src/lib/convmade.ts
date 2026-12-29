/* What Convert picture (spec 13.5w) makes of a picture, and the files it is written as. Run in the picture worker; pure,
 * so that the tests run it too. */
import {
  BORDERED, borderAim, borderOpen, borderPixels, borderProgram, borderRgba, borderSource, borderZones, charAim, charPixels, charRgba, charsetRgba, convAim, convertBordered, convertChars, convertPicture, convertSprites, convFile, convFrames, convRgba, GFX_PIC_EXT, matEmpty, matPixels, matRgba, spriteAim, writeGfxPic,
  type BorderPicture, type CharPicture, type ConvFormat, type LibraryColors, type LibraryKind, type Rgba, type SpriteMat,
} from '@mimir/core';
import { charFiles, sourceFile as text, spriteFiles, type MadeFile } from './convouts';
import { borderOpts, type BorderOut, type ConvJob, type ConvPrefs } from './picconv';

/** a picture of `width` × `height` pixels, red, green, blue and opacity a byte each */
export interface Shown { width: number; height: number; data: Uint8ClampedArray }
/** A picture converted: as the C64 shows it (`c64`; two frames blended) and what it aimed at (`aim`, see-through where
 *  nothing is to be drawn), how far off it is, its background and the colours it uses (bit n: colour n). */
export interface Made {
  c64: Shown; aim: Shown; diff: number; bg: number; used: number;
  /** a C64 picture: the colours of its frames' pixels, and its file */
  frames: Uint8Array[]; file: Uint8Array | null;
  /** sprites: the mat, each of its layers alone (see-through where it draws nothing), and how many of them draw nothing */
  mat: SpriteMat | null; layers: Shown[]; empty: number;
  /** characters: the set and its screen, the set as a picture, and how many there were before the limit */
  chars: CharPicture | null; set: Shown | null; asked: number;
  /** a C64 picture with sprites in its borders (`file`: its screen's part alone) */
  border: BorderPicture | null;
}
/** what is made, as its files and the library need it */
export type MadeData = Pick<Made, 'file' | 'mat' | 'chars' | 'border'>;
const shown = (r: Rgba): Shown => ({ width: r.width, height: r.height, data: r.data as Uint8ClampedArray });
const colours = (px: ArrayLike<number>, none: number): number => { let m = 0; for (let i = 0; i < px.length; i++) m |= 1 << (px[i] < 0 ? none : px[i]); return m; };

export function make(img: Rgba, j: ConvJob): Made {
  const none = { frames: [], file: null, mat: null, layers: [], empty: 0, chars: null, set: null, asked: 0, border: null };
  if (j.kind === 'sprites') {
    const { mat, diff } = convertSprites(img, j.opts), p = j.opts.palette, n = mat.hires + mat.multi;
    return { ...none, c64: shown(matRgba(mat, p)), aim: shown(spriteAim(img, j.opts)), diff, bg: mat.bg, used: colours(matPixels(mat), mat.bg), mat, layers: n > 1 ? Array.from({ length: n }, (_, k) => shown(matRgba(mat, p, k, false))) : [], empty: matEmpty(mat) };
  }
  if (j.kind === 'chars') {
    const { pic, asked, diff } = convertChars(img, j.opts), p = j.opts.palette;
    return { ...none, c64: shown(charRgba(pic, p)), aim: shown(charAim(img, j.opts)), diff, bg: pic.bgs[0], used: colours(charPixels(pic), 0), chars: pic, set: shown(charsetRgba(pic, p)), asked };
  }
  if (j.border) {
    const o = borderOpts(j), { made, diff } = convertBordered(img, o), px = borderPixels(made), open = px.filter((_, i) => borderOpen(made.shape, i % BORDERED.width, Math.floor(i / BORDERED.width)));
    return { ...none, c64: shown(borderRgba(made, o.palette)), aim: shown(borderAim(img, o)), diff, bg: made.picture.bg, used: colours(open, 0), file: convFile(made.picture, o.format), border: made };
  }
  const { picture, diff } = convertPicture(img, j.opts), frames = convFrames(picture);
  return { ...none, c64: shown(convRgba(picture, j.opts.palette)), aim: shown(convAim(img, j.opts)), diff, bg: picture.bg, used: frames.reduce((m, f) => m | colours(f, 0), 0), frames, file: convFile(picture, j.opts.format) };
}
/** how far off it is, alone */
export const madeDiff = (img: Rgba, j: ConvJob): number => (j.kind === 'sprites' ? convertSprites(img, j.opts).diff : j.kind === 'chars' ? convertChars(img, j.opts).diff : j.border ? convertBordered(img, borderOpts(j)).diff : convertPicture(img, j.opts).diff);

export type { MadeFile };
/** The files of what is made, in the order of the extensions its ConvOut names. `name`: the picture's, for the comment at
 *  the top of a source. */
export function madeFiles(m: MadeData, out: ConvPrefs['out'], name: string): MadeFile[] {
  if (m.mat) return spriteFiles(m.mat, out.sprites, name);
  if (m.chars) return charFiles(m.chars, out.chars, name);
  if (m.border && m.file) return borderFiles(m.border, m.file, out.border, name);
  return m.file ? [{ bytes: m.file }] : [];
}
const joined = (list: readonly Uint8Array[]): Uint8Array => { const out = new Uint8Array(list.reduce((n, s) => n + s.length, 0)); let at = 0; for (const s of list) { out.set(s, at); at += s.length; } return out; };
function borderFiles(p: BorderPicture, file: Uint8Array, out: BorderOut, name: string): MadeFile[] {
  if (out === 'data') return [{ bytes: file }, { bytes: joined(p.sprites), load: 0x4800 }];
  return out === 'prg' ? [{ bytes: borderProgram(p, { name }) }] : text(borderSource(p, out, { name }));
}

/** An item of the library what is made is kept as: a C64 picture in its format; sprites and characters each as one file of
 *  Mimir's own with all their colours (core's gfx-pic.ts); a border's sprites a layer at a time (a layer is all hires or
 *  all multicolour, as the library's sprites are). `colors`: how the library draws the last. */
export interface MadeItem { kind: LibraryKind; name: string; bytes: Uint8Array; ext: string; format?: ConvFormat; mc?: boolean; colors?: LibraryColors }
/** the colour most of them have */
const mostOf = (list: readonly number[], none: number): number => { const n = new Array<number>(16).fill(0); for (const c of list) n[c & 15]++; const most = Math.max(...n); return most ? n.indexOf(most) : none; };
export function libraryItems(m: MadeData, name: string, format: ConvFormat, ext: string): MadeItem[] {
  // (sprites with nothing drawn in them are nothing to keep)
  if (m.mat) return matEmpty(m.mat) * 64 === m.mat.sprites.length ? [] : [{ kind: 'sprites', name, bytes: writeGfxPic({ kind: 'sprites', mat: m.mat }), ext: GFX_PIC_EXT.sprites }];
  if (m.chars) return [{ kind: 'chars', name, bytes: writeGfxPic({ kind: 'chars', pic: m.chars }), ext: GFX_PIC_EXT.chars }];
  const picture: MadeItem[] = m.file ? [{ kind: 'bitmaps', name, bytes: m.file, ext, format }] : [], p = m.border;
  if (p) for (const [i, z] of borderZones(p.shape).entries()) for (const [from, to, mc] of [[0, z.hires, false], [z.hires, z.hires + z.multi, true]] as const) {
    // (a border's sprites a layer at a time, as a mat's are)
    const each = z.rows * z.cols * 64, bytes = p.sprites[i].slice(from * each, to * each);
    const own = Array.from({ length: bytes.length / 64 }, (_, n) => n).filter(n => bytes.subarray(n * 64, n * 64 + 63).some(v => v)).map(n => bytes[n * 64 + 63] & 15);
    if (own.length) picture.push({ kind: 'sprites', name: `${name} ${z.what === 'side' ? 'side borders' : 'upper and lower border'}${z.hires && z.multi ? (mc ? ' behind' : ' in front') : ''}`, bytes, ext: 'spr', mc, colors: { bg: p.picture.bg, fg: mostOf(own, 1), mc1: p.mc[0], mc2: p.mc[1] } });
  }
  return picture;
}
/** what is made, said in a few words */
export function madeText(m: Pick<Made, 'mat' | 'chars' | 'border'>): string {
  if (m.mat) { const s = m.mat, n = m.mat.sprites.length / 64; return `${n} ${n === 1 ? 'sprite' : 'sprites'} (${s.whole ? 'the whole screen: ' : ''}${s.cols} × ${s.rows}${s.hires + s.multi > 1 ? ` in ${s.hires + s.multi} layers` : ''})`; }
  if (m.chars) { const n = m.chars.chars.length / 8; return `${n} ${n === 1 ? 'character' : 'characters'}, ${m.chars.cols} × ${m.chars.rows} cells`; }
  if (m.border) { const n = m.border.sprites.reduce((a, s) => a + s.length / 64, 0); return `the picture with ${n} sprites in its border${m.border.shape.side && m.border.shape.ends ? 's' : ''}`; }
  return '';
}
