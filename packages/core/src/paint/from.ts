/* =====================================================================
 * What can be opened in Paint (spec 10.12): every picture of a C64's that Mimir knows, as a document. A picture's file, a
 * screen of characters or a mat of sprites is drawn in one layer (a mat's layers each in their own), and keeps the bytes it
 * had where it is not changed. What Convert makes with sprites over the border has a layer for each block of them.
 * ===================================================================== */
import { readPictureFile, pictureFileFormat, PICTURE_FILE_EXT } from '../asm-picture-templates';
import { borderPlan, zoneHigh, zoneSprite } from '../c64/border-plan';
import type { BorderPicture } from '../c64/picture-border';
import { CHAR_MODES, type CharPicture } from '../c64/picture-chars';
import { CONV_FORMATS, CONV_MODES, convFile, convFormatsOf, type ConvFormat, type ConvPalette, type ConvPicture } from '../c64/picture-convert';
import type { SpriteMat } from '../c64/picture-sprites';
import { isPc64, PC64_HEADER } from '../c64/pc64';
import { isPcPicture } from '../c64/picture-decode';
import { pictureFromData } from '../c64/pictures';
import type { Rgba } from '../c64/rgb-picture';
import { isGfxPic, readGfxPic, writeGfxPic } from '../gfx-pic';
import { fileStem, type LibraryItem } from '../library';
import { charsCel, colourDistances, pictureCel, spriteCel } from './cells';
import { matCels } from './compile';
import {
  addLayer, BACK_LINES, backAt, backDrawn, firstOf, layerOf, matRoomFor, newPaint, NONE, PAINT_FRAMES_MAX, PAINT_LAYERS_MAX, PAINT_NAME_MAX, tidySprites,
  type Cel, type Grid, type PaintDoc, type PaintFrame, type PaintLayer, type PaintMode, type PaintWas,
} from './doc';
import { isPaintFile, PAINT_EXT, readPaint } from './file';
import { nearestColour } from './palette';

const most = (px: Uint8Array): number => { const n = new Array<number>(16).fill(0); for (const v of px) if (v !== NONE) n[v]++; return n.indexOf(Math.max(...n)); };

/** a picture as a document: `file` the file it is from, its bytes kept */
export function paintOfPicture(p: ConvPicture, o: { name: string; format?: ConvFormat; was?: PaintWas; border?: number; palette?: ConvPalette }): PaintDoc {
  const cel = pictureCel(p), d = newPaint({ mode: p.mode, name: o.name, format: o.format, palette: o.palette }), { wide } = CONV_MODES[p.mode], lines = p.bgs && p.bgs.some(v => v !== p.bgs![0]);
  return { ...d, bg: wide ? p.bg & 15 : most(cel.px), border: (o.border ?? (wide ? p.bg : 0)) & 15, bgs: lines ? p.bgs!.slice(0, BACK_LINES) : null, frames: [{ ...d.frames[0], cels: { l1: cel }, ...(o.was ? { was: o.was } : {}) }] };
}
export function paintOfChars(p: CharPicture, name: string, palette?: ConvPalette): PaintDoc {
  const mode: PaintMode = p.mode === 'multi' ? 'mctext' : p.mode === 'ecm' ? 'ecm' : 'text', d = newPaint({ mode, name, cols: p.cols, rows: p.rows, palette });
  return { ...d, bg: p.bgs[0] & 15, ext: [p.bgs[1] & 15, p.bgs[2] & 15, p.bgs[3] & 15], frames: [{ ...d.frames[0], cels: { l1: { px: charsCel(p) } }, was: { as: 'mchr', bytes: writeGfxPic({ kind: 'chars', pic: p }) } }] };
}
export interface PaintColours { bg: number; fg: number; mc1: number; mc2: number }
/** the file that characters or sprites alone are from, and how many bytes come before them in it: where it loads */
export interface PaintSource { bytes: Uint8Array; head: 0 | 2 }
/** a frame's part of such a file: `n` bytes from `at` on, with the address those load at */
function partOf(s: PaintSource | undefined, at: number, n: number): Pick<PaintWas, 'file' | 'head'> {
  if (!s) return {};
  const { bytes, head } = s, load = (bytes[0] + bytes[1] * 256 + at) & 0xffff;
  return { file: Uint8Array.from([...(head ? [load & 255, load >> 8] : []), ...bytes.subarray(head + at, head + at + n)]), head };
}
/** a charset as a document, a character in each of its cells: a frame for every 256 of them */
export function paintOfCharset(data: Uint8Array, o: { name: string; mc: boolean; colours?: PaintColours; palette?: ConvPalette; file?: PaintSource }): PaintDoc {
  const c = o.colours ?? { bg: 0, fg: 1, mc1: 11, mc2: 12 }, mode = o.mc ? 'multi' : 'hires', d = newPaint({ mode: o.mc ? 'mctext' : 'text', name: o.name, sheet: true, palette: o.palette }), max = CHAR_MODES[mode].max, frames: PaintFrame[] = [];
  for (let at = 0; at < Math.max(1, data.length) && frames.length < PAINT_FRAMES_MAX; at += max * 8) {
    const chars = new Uint8Array(max * 8);
    chars.set(data.subarray(at, at + max * 8));
    const pic: CharPicture = { mode, cols: 16, rows: max / 16, chars, screen: Uint8Array.from({ length: max }, (_, i) => i), color: new Uint8Array(max).fill(o.mc ? (c.fg & 7) | 8 : c.fg), bgs: Uint8Array.of(c.bg, c.mc1, c.mc2, 15) };
    frames.push({ ticks: d.frames[0].ticks, cels: { l1: { px: charsCel(pic) } }, was: { as: 'mchr', bytes: writeGfxPic({ kind: 'chars', pic }), ...partOf(o.file, at, max * 8) } });
  }
  return { ...d, bg: c.bg, ext: [c.mc1, c.mc2, 15], frames };
}
export function paintOfMat(m: SpriteMat, name: string, palette?: ConvPalette): PaintDoc {
  const d = newPaint({ mode: 'sprites', name, cols: m.cols, rows: m.rows, hires: m.hires, multi: m.multi, wide: m.wide, tall: m.tall, whole: !!m.whole, palette }), cels = matCels(m), n = cels.length, byRow = m.mc.some((v, i) => v !== m.mc[i & 1]);
  return { ...d, bg: m.bg & 15, mc: byRow ? [...m.mc] : [m.mc[0] & 15, m.mc[1] & 15], frames: [{ ...d.frames[0], cels: Object.fromEntries(d.layers.map((l, i) => [l.id, { px: cels[n - 1 - i] }])), was: { as: 'mspr', bytes: writeGfxPic({ kind: 'sprites', mat: m }) } }] };
}
/** Sprites of 64 bytes as a document: side by side, or (`apart`) a frame each. One whose 64th byte has a colour, as SpritePad
 *  writes them, has that. */
export function paintOfSprites(data: Uint8Array, o: { name: string; mc: boolean | null; colours?: PaintColours; apart?: boolean; palette?: ConvPalette; file?: PaintSource }): PaintDoc {
  const c = o.colours ?? { bg: 0, fg: 1, mc1: 11, mc2: 12 }, n = Math.max(1, Math.ceil((data.length - 62) / 64)), b = new Uint8Array(n * 64);
  b.set(data.subarray(0, n * 64));
  const last = (i: number) => b[i * 64 + 63], coloured = Array.from({ length: n }, (_, i) => last(i)).some(v => v), mc = o.mc ?? (coloured && Array.from({ length: n }, (_, i) => last(i)).filter(v => v & 0x80).length * 2 >= n);
  const cols = o.apart ? 1 : Math.min(8, n), rows = o.apart ? 1 : Math.min(10, Math.ceil(n / cols)), each = cols * rows, d = newPaint({ mode: 'sprites', name: o.name, cols, rows, hires: mc ? 0 : 1, multi: mc ? 1 : 0, palette: o.palette }), frames: PaintFrame[] = [], cw = mc ? 12 : 24, w = cols * cw;
  for (let at = 0; at < n && frames.length < PAINT_FRAMES_MAX; at += each) {
    const px = new Uint8Array(w * rows * 21).fill(NONE), part = new Uint8Array(each * 64);
    for (let i = 0; i < each; i++) { const own = at + i < n && coloured ? last(at + i) & 15 : c.fg; if (at + i < n) part.set(b.subarray((at + i) * 64, (at + i) * 64 + 64), i * 64); part[i * 64 + 63] = own | (mc ? 0x80 : 0); spriteCel(part, i * 64, mc, own, c.mc1, c.mc2, px, Math.floor(i / cols) * 21 * w + (i % cols) * cw, w); }
    frames.push({ ticks: d.frames[0].ticks, cels: { l1: { px } }, was: { as: 'mspr', bytes: writeGfxPic({ kind: 'sprites', mat: { cols, rows, hires: mc ? 0 : 1, multi: mc ? 1 : 0, wide: false, tall: false, sprites: part, mc: Uint8Array.from({ length: rows * 2 }, (_, i) => (i & 1 ? c.mc2 : c.mc1)), bg: c.bg } }), ...partOf(o.file, at * 64, each * 64) } });
  }
  return { ...d, bg: c.bg, mc: [c.mc1, c.mc2], frames };
}

/** the runs of numbers that go on by `step`: [first, how many] */
const runs = (a: readonly number[], step: number): [number, number][] => { const out: [number, number][] = []; a.forEach((v, i) => { if (i && v === a[i - 1] + step) out[out.length - 1][1]++; else out.push([i, 1]); }); return out; };
/** A picture with sprites over its border as a document: the picture, and a layer for each block of sprites that lie edge to
 *  edge. */
export function paintOfBorder(p: BorderPicture, o: { name: string; format?: ConvFormat; palette?: ConvPalette }): PaintDoc {
  // (with its bytes: what is behind the sprites at the right of a hires picture is the second colour of its last cells)
  const format = o.format ?? convFormatsOf(p.picture.mode)[0], base = paintOfPicture(p.picture, { ...o, format, was: { as: CONV_FORMATS[format].ext, bytes: convFile(p.picture, format) } }), plan = borderPlan(p.shape), layers = [...base.layers], cels: Record<string, Cel> = { ...base.frames[0].cels };
  const back: { l: PaintDoc['layers'][number]; px: Uint8Array }[] = [], D = colourDistances(base.palette);
  plan.zones.forEach((z, zi) => {
    for (let layer = 0; layer < z.hires + z.multi; layer++) for (const [c0, cols] of runs(z.xs, z.wide ? 48 : 24)) for (const [r0, rows] of runs(z.lines, zoneHigh(z))) {
      const mc = layer >= z.hires, cw = mc ? 12 : 24, w = cols * cw, px = new Uint8Array(w * rows * 21).fill(NONE), pairs: number[] = [];
      for (let r = 0; r < rows; r++) {
        const band = z.bands[r0 + r], m1 = p.mc[band * 2] & 15, m2 = p.mc[band * 2 + 1] & 15;
        pairs.push(m1, m2);
        for (let c = 0; c < cols; c++) {
          const at = zoneSprite(z, layer, r0 + r, c0 + c) * 64, own = p.sprites[zi][at + 63] & 15, to = r * 21 * w + c * cw;
          spriteCel(p.sprites[zi], at, mc, own, m1, m2, px, to, w);
          // (on a line where a register comes too late, or too soon, the sprite was drawn for what is there instead: the nearest it has itself)
          for (let y = 0; y < 21; y++) {
            const line = z.lines[r0 + r] + y * (z.tall ? 2 : 1), o = p.sprites[zi][zoneSprite(z, layer, plan.ownAt(zi, layer, c0 + c, line), c0 + c) * 64 + 63] & 15;
            const a = mc ? p.mc[plan.pairAt('mc1', zi, c0 + c, line) * 2] & 15 : m1, b = mc ? p.mc[plan.pairAt('mc2', zi, c0 + c, line) * 2 + 1] & 15 : m2;
            if (!mc || (o === own && a === m1 && b === m2)) continue;
            const seen = new Uint8Array(12).fill(NONE), one = new Uint8Array(64), has = [m1, own, m2];
            one.set(p.sprites[zi].subarray(at + y * 3, at + y * 3 + 3));
            spriteCel(one, 0, true, o, a, b, seen, 0, 12);
            for (let x = 0; x < 12; x++) if (seen[x] !== NONE) px[to + y * w + x] = has.reduce((n, v) => (D[seen[x] * 16 + v] < D[seen[x] * 16 + n] ? v : n));
          }
        }
      }
      const where = z.what === 'side' ? (z.xs[c0] < 100 ? 'Left' : 'Right') : z.lines[r0] < 51 ? 'Above' : 'Below', both = z.hires && z.multi ? (mc ? ', multicolour' : ', hires') : '';
      const sprites = tidySprites({ x: z.xs[c0] - 32, y: z.lines[r0] - 51, cols, rows, mc, wide: z.wide, tall: z.tall, behind: false, ...(mc ? { pairs } : {}) });
      back.push({ l: { id: '', name: `${where}${both}`, visible: true, locked: false, still: false, sprites }, px });
    }
  });
  // (the last is furthest back)
  back.reverse().forEach((b, i) => { const id = `l${i + 2}`; layers.push({ ...b.l, id }); cels[id] = { px: b.px }; });
  const first = back.find(b => b.l.sprites?.pairs)?.l.sprites!.pairs;
  return { ...base, border: p.border & 15, side: !!p.shape.side, ends: !!p.shape.ends, mc: first ? first.slice(0, 2) : base.mc, layers, frames: [{ ...base.frames[0], cels }] };
}

/** where the two formats that keep the border's colour have it */
export const BORDER_BYTE: Partial<Record<ConvFormat, number>> = { art: 9002, ocp: 9002 };
/** the files Paint opens as they are: what an Open dialog shows */
export const PAINT_OPENS: readonly string[] = [PAINT_EXT, ...new Set(Object.values(PICTURE_FILE_EXT).flat()), 'mchr', 'mspr', 'spr', '64c', 'chr'];
/** what Paint does with a file, by its name: it is opened, or it is a picture of this computer's and converted first (null: neither) */
export const paintTakes = (name: string): 'picture' | 'convert' | null => (PAINT_OPENS.includes(/\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? '') ? 'picture' : isPcPicture(name) ? 'convert' : null);
/** A file as a document, or why it is none. (A PC picture is not read here: it is converted.) */
export function openPaint(file: string, bytes: Uint8Array, o: { palette?: ConvPalette; mc?: boolean | null; apart?: boolean; colours?: PaintColours } = {}): PaintDoc | { problem: string } {
  const name = fileStem(file), ext = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '';
  // (a file of a C64's disk as PC64 keeps it: what the C64 has of it follows a header)
  if (isPc64(bytes)) bytes = bytes.subarray(PC64_HEADER);
  if (!bytes.length) return { problem: 'it is empty' };
  // (a picture is called as its file is, whatever that was when it was saved)
  if (isPaintFile(bytes)) { const d = readPaint(bytes); return 'problem' in d ? d : { ...d, name: name.slice(0, PAINT_NAME_MAX) || d.name }; }
  if (isGfxPic(bytes)) { const p = readGfxPic(bytes); return 'problem' in p ? p : p.kind === 'chars' ? paintOfChars(p.pic, name, o.palette) : paintOfMat(p.mat, name, o.palette); }
  if (ext === '64c' || ext === 'chr') {
    const head = ext === '64c' || bytes.length % 8 === 2 ? 2 : 0, data = bytes.subarray(head);
    return data.length < 8 || data.length > 0x10000 ? { problem: 'it has no characters' } : paintOfCharset(data, { name, mc: !!o.mc, colours: o.colours, palette: o.palette, file: { bytes, head } });
  }
  // (with the address they load at; the last of them may be without its 64th byte)
  if (ext === 'spr') { const head = [1, 2].includes(bytes.length % 64) ? 2 : 0, data = bytes.subarray(head); return data.length < 63 || data.length > 0x10000 ? { problem: 'it has no sprites' } : paintOfSprites(data, { name, mc: o.mc ?? null, colours: o.colours, apart: o.apart, palette: o.palette, file: { bytes, head } }); }
  // (by its name, else by its length and where it loads: most pictures on a C64's disk are programs called anything)
  const got = pictureFileFormat(file, bytes), p = 'problem' in got ? got : readPictureFile(file, bytes);
  if ('problem' in p) return PAINT_OPENS.includes(ext) ? p : { problem: `it is no picture of a C64's that Mimir knows: ${[...PAINT_OPENS].slice(0, 6).map(e => `.${e}`).join(', ')} and others` };
  return paintOfPicture(p.picture, { name, format: p.format, was: { as: CONV_FORMATS[p.format].ext, bytes }, border: p.format in BORDER_BYTE ? bytes[BORDER_BYTE[p.format]!] : undefined, palette: o.palette });
}
/** whether a program of a disk's may be a picture, by how many blocks it has: it is looked at when it is opened */
const BLOCKS = new Set(Object.values(CONV_FORMATS).map(f => Math.ceil(f.size / 254)));
export const maybePicture = (blocks: number | null | undefined): boolean => blocks != null && BLOCKS.has(blocks);

/** What the library keeps of pictures, characters and sprites (library.ts), or is to be given of a program's, as a document. */
export function paintOfLibrary(it: Pick<LibraryItem, 'kind' | 'name' | 'data' | 'mc' | 'colors' | 'conv' | 'pic'> & { file?: string }, palette?: ConvPalette): PaintDoc | { problem: string } {
  const name = it.name.trim() || fileStem(it.file ?? '') || 'Untitled', o = { name, colours: it.colors, palette };
  if (it.pic) return it.pic.kind === 'chars' ? paintOfChars(it.pic.pic, name, palette) : paintOfMat(it.pic.mat, name, palette);
  if (it.conv) { const d = openPaint(`x.${CONV_FORMATS[it.conv].ext}`, it.data, { palette }); return 'problem' in d ? d : { ...d, name }; }
  if (it.kind === 'chars') return paintOfCharset(it.data, { ...o, mc: !!it.mc });
  if (it.kind === 'sprites') return paintOfSprites(it.data, { ...o, mc: it.mc ?? null });
  if (it.kind !== 'bitmaps') return { problem: 'it is no picture' };
  const p = pictureFromData(it.data, !!it.mc), formats = convFormatsOf(p.mc ? 'mc' : 'hires'), ext = /\.([^.\\/]+)$/.exec(it.file ?? '')?.[1].toLowerCase() ?? '', format = formats.find(f => PICTURE_FILE_EXT[f].includes(ext) && !(CONV_FORMATS[f].black && p.bg)) ?? formats[0];
  const d = openPaint(`x.${CONV_FORMATS[format].ext}`, convFile({ mode: p.mc ? 'mc' : 'hires', bitmap: p.bitmap, screens: [p.screen], color: p.color, bg: p.bg }, format), { palette });
  return 'problem' in d ? d : { ...d, name };
}

/** whether what is drawn in one layer can be in the other: both are drawn ones, or they have sprites of the same kind */
const alikeLayers = (a: PaintLayer, b: PaintLayer): boolean => a.visible === b.visible && (a.sprites && b.sprites ? (['cols', 'rows', 'mc', 'wide', 'tall', 'behind'] as const).every(k => a.sprites![k] === b.sprites![k]) && String(a.sprites.pairs ?? '') === String(b.sprites.pairs ?? '') : !a.sprites && !b.sprites);
/** which of a picture's layers each of another's goes into: those that are alike, in the order they lie in, and as many as can */
function matchedLayers(a: readonly PaintLayer[], b: readonly PaintLayer[]): Map<string, string> {
  const n = Array.from({ length: a.length + 1 }, () => new Uint8Array(b.length + 1)), out = new Map<string, string>();
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = Math.max(n[i + 1][j], n[i][j + 1], alikeLayers(a[i], b[j]) ? n[i + 1][j + 1] + 1 : 0);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (alikeLayers(a[i], b[j]) && n[i][j] === n[i + 1][j + 1] + 1) out.set(b[j++].id, a[i++].id);
    else if (n[i + 1][j] >= n[i][j + 1]) i++; else j++;
  }
  return out;
}
/** Several pictures as the frames of one: those of the first one's mode and size. Each of their layers is in the first one's that
 *  is like it, or in one more; a background that is another than the first one's is drawn where it is seen; and their clips come
 *  with them. `left`: how many of the pictures are of another mode or size, or have more layers than there is room for; `cut`: how
 *  many frames there was no room for. */
export function joinFrames(list: readonly PaintDoc[]): { doc: PaintDoc; left: number; cut: number } {
  const [a, ...rest] = list, mat = (d: PaintDoc): string => (d.mat ? [d.mat.cols, d.mat.rows, d.mat.wide, d.mat.tall, d.mat.whole].join() : '');
  let doc = a, left = 0, cut = 0;
  for (const b of rest) {
    const room = PAINT_FRAMES_MAX - doc.frames.length;
    if (b.mode !== a.mode || b.w !== a.w || b.h !== a.h || b.sheet !== a.sheet || mat(b) !== mat(a)) { left++; continue; }
    if (room < 1) { cut += b.frames.length; continue; }
    const d = a.mat ? b : backDrawn(b, y => backAt(a, y), firstOf(a.mode)), to = matchedLayers(doc.layers, d.layers);
    let next: PaintDoc | null = doc, last: string | null = null;
    for (const l of d.layers) {
      const has: string | undefined = to.get(l.id);
      if (has) { last = has; continue; }
      if (next.layers.length >= PAINT_LAYERS_MAX || (next.mat && matRoomFor(next) < 1)) { next = null; break; }
      const n: { doc: PaintDoc; id: string } = addLayer(next, { name: l.name, over: last, ...(l.sprites ? { sprites: l.sprites } : {}) });
      next = { ...n.doc, layers: n.doc.layers.map(k => (k.id === n.id ? { ...k, visible: l.visible } : k)) };
      to.set(l.id, last = n.id);
    }
    if (!next) { left++; continue; }
    const into: PaintDoc = next, at = into.frames.length, used = new Set(to.values());
    /* (a layer that is the same in every frame: in these too when none of theirs is drawn in it, and else no longer that) */
    const still = Object.fromEntries(into.layers.flatMap(l => { const c = into.frames[0].cels[l.id]; return l.still && !used.has(l.id) && c ? [[l.id, c]] : []; }));
    const frames = d.frames.slice(0, room).map((f): PaintFrame => ({
      ...f, cels: { ...still, ...Object.fromEntries(d.layers.flatMap((l) => {
        const c = f.cels[l.id], k = layerOf(into, to.get(l.id))!, s = l.sprites;
        return !c ? [] : [[k.id, s && !a.mat && (c.x != null || c.y != null || s.x !== k.sprites!.x || s.y !== k.sprites!.y) ? { ...c, x: c.x ?? s.x, y: c.y ?? s.y } : c]];
      })) },
    }));
    cut += d.frames.length - frames.length;
    doc = {
      ...into, layers: into.layers.map(l => (l.still && used.has(l.id) ? { ...l, still: false } : l)), frames: [...into.frames, ...frames],
      clips: [...into.clips, ...d.clips.flatMap(c => (c.from < frames.length ? [{ ...c, from: at + c.from, to: at + Math.min(c.to, frames.length - 1) }] : []))],
    };
  }
  return { doc, left, cut };
}

/** A picture of this computer's laid on a layer's pixels as it is, one for one, from the screen's (x, y) on: each in the colour
 *  of the palette that is nearest, and nothing where it is see-through. */
export function pixelsOf(img: Rgba, g: Grid, palette: ConvPalette, x = 0, y = 0): Uint8Array {
  const out = new Uint8Array(g.w * g.h).fill(NONE), known = new Map<number, number>(), { data, width, height } = img;
  for (let gy = 0; gy < g.h; gy++) for (let gx = 0; gx < g.w; gx++) {
    const sx = g.x + gx * g.pw - x, sy = g.y + gy * g.ph - y;
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
    const o = (sy * width + sx) * 4;
    if (data[o + 3] < 128) continue;
    const k = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    let c = known.get(k);
    if (c == null) { c = nearestColour(palette, data[o], data[o + 1], data[o + 2]); known.set(k, c); }
    out[gy * g.w + gx] = c;
  }
  return out;
}
/** the formats a picture of this mode can be kept in, the first the one a new one gets */
export const formatsOf = (mode: PaintMode): readonly ConvFormat[] => (mode in CONV_MODES ? convFormatsOf(mode as never) : []);
export const formatLabel = (f: ConvFormat): string => CONV_FORMATS[f].label;
