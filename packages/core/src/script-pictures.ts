/* =====================================================================
 * Pictures of the C64's screen for a script (spec 10.3), as `pictures`: what the camera of the C64 screen does
 * (c64/screen-shot.ts), for the pictures a script has: a session's picture() (debug.c64), a snapshot's, the app's
 * debugger's (debug.live.picture()), a machine's of sindri.c64() (m.picture()), or one read from a paint program's file.
 *
 *   a picture                      { width, height, pixels, x, y }: a C64 colour (0-15) a pixel, row by row; x, y the
 *                                  first pixel of the 40 × 25 characters' 320 × 200 (a picture without them: 32, 35
 *                                  in the VIC's, 384 × 272; else the 320 × 200 in its middle)
 *   pictures.bitmap(pic, { mode }) the picture made a C64 bitmap as the camera makes it, each 8 × 8 cell in the colours
 *                                  a bitmap cell can have: { mc, bitmap, screen, colorRam, background, off } (off: the
 *                                  pixels that came out another colour). mode "auto" (the kind that keeps more of it;
 *                                  hires when they keep as much), "multicolour" or "hires". What library.add("bitmaps", …)
 *                                  takes
 *   pictures.file(pic, format, { mode, load, label })
 *                                  the picture as a file's bytes: "png" (as it is, the border with it), "koala", "ocp"
 *                                  (Advanced Art Studio), "art" (Art Studio), "doodle", "bin" and "prg" (the bitmap's
 *                                  8000 bytes; the prg's at `load`, $2000 when not said), "asm" (Kick Assembler source:
 *                                  the bitmap, the screen matrix, colour RAM and the background under `label`'s labels)
 *   pictures.save(pic, name, { format, mode })
 *                                  the file listed under Last run (To the project…, Save…), in the format its name's
 *                                  extension says (.png, .kla, .ocp, .art, .dd, .bin, .prg, .asm) unless `format` does:
 *                                  { name, format, size, off }
 *   pictures.compare(a, b)         what differs between two pictures of the same size: { same, pixels, box, cells,
 *                                  border }: box { x, y, width, height } round the pixels that differ (null: none),
 *                                  cells the characters they are in ({ col, row }, of the 40 × 25), border the ones
 *                                  outside them
 *   pictures.crop(pic, x, y, width, height)
 *                                  a part of a picture; with no part said, the 40 × 25 characters' 320 × 200
 *   pictures.read(bytes, format)   a paint program's file as a picture of 320 × 200 with the bitmap's parts (mc, bitmap,
 *                                  screen, colorRam, background, format); its format by its length and load address
 *                                  when not said
 *   pictures.draw(bitmap)          a bitmap's parts ({ mc, bitmap, screen, colorRam, background }: what
 *                                  pictures.bitmap or a library item gives) drawn: a picture of 320 × 200, the parts
 *                                  with it
 *   pictures.formats               the formats file() writes
 *
 * A picture that has a bitmap's parts with it (read, draw) is saved from them as it is in their kind; any other is made
 * a bitmap first, the camera's way.
 * ===================================================================== */
import { makePrg } from './c64/prg';
import { picture, PICTURE_INFO, readPicture, writePicture, type C64Picture, type PictureFormat } from './c64/pictures';
import { drawPicture, shotCharsAt, shotHires, shotMulticolor, shotPictures, shotPng, shotSource, SHOT_LOAD, type ScreenShot, type ShotPicture } from './c64/screen-shot';

/** the formats pictures.file writes */
export const PICTURE_FILE_FORMATS = ['png', 'koala', 'ocp', 'art', 'doodle', 'bin', 'prg', 'asm'] as const;
type FileFormat = (typeof PICTURE_FILE_FORMATS)[number];
/** a format by a file's extension */
const BY_EXT: Record<string, FileFormat> = { png: 'png', kla: 'koala', koa: 'koala', ocp: 'ocp', mpic: 'ocp', art: 'art', dd: 'doodle', ddl: 'doodle', bin: 'bin', prg: 'prg', asm: 'asm' };
const PAINT: readonly FileFormat[] = ['koala', 'ocp', 'art', 'doodle'];

/** what `pictures` needs of the run it is in */
export interface PicturesContext {
  addr: (where: unknown) => number;
  /** a file the run made, listed under Last run */
  save: (name: string, bytes: Uint8Array) => void;
}

type Mode = 'auto' | 'mc' | 'hires';
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array);
const bytesOf = (v: unknown, what: string): Uint8Array => {
  if (v instanceof Uint8Array) return v;
  if (Array.isArray(v)) return Uint8Array.from(v as number[]);
  throw new TypeError(`${what}: bytes are wanted (a Uint8Array, such as disk.read(…) or what pictures.file gives)`);
};

/** a picture's pixels, checked, and where its 40 × 25 characters are */
function shotOf(v: unknown, what: string): ScreenShot {
  if (!plain(v) || !(v.pixels instanceof Uint8Array) || !Number.isInteger(v.width) || !Number.isInteger(v.height) || (v.width as number) < 1 || (v.height as number) < 1 || (v.width as number) * (v.height as number) !== v.pixels.length)
    throw new TypeError(`${what}: a picture is wanted: { width, height, pixels } (what a session's, a snapshot's or debug.live's picture() gives, or pictures.read)`);
  const w = v.width as number, h = v.height as number, at = shotCharsAt(w, h);
  return { width: w, height: h, pixels: v.pixels, x: Number.isInteger(v.x) ? (v.x as number) : at.x, y: Number.isInteger(v.y) ? (v.y as number) : at.y };
}
/** the bitmap's parts a value has (pictures.bitmap's, read's, draw's, a library item's), or null */
function partsOf(v: unknown): C64Picture | null {
  if (!plain(v) || !(v.bitmap instanceof Uint8Array)) return null;
  const b = (k: string) => (v[k] instanceof Uint8Array ? (v[k] as Uint8Array) : Array.isArray(v[k]) ? Uint8Array.from(v[k] as number[]) : undefined);
  // (colour RAM as Python may write it too: a dict's keys are as written)
  const color = b('colorRam') ?? b('color_ram');
  return picture({ mc: !!v.mc, bitmap: v.bitmap, screen: b('screen') ?? new Uint8Array(1000), ...(color ? { color } : {}), bg: Number(v.background ?? 0) & 15 });
}
const modeOf = (v: unknown, what: string): Mode => {
  if (v == null || v === 'auto') return 'auto';
  if (v === 'mc' || v === 'multicolour' || v === 'multicolor') return 'mc';
  if (v === 'hires') return 'hires';
  throw new RangeError(`${what}: the mode is "auto", "multicolour" or "hires" (not ${JSON.stringify(v)})`);
};
const fileFormatOf = (v: unknown, what: string): FileFormat => {
  const s = typeof v === 'string' ? v.toLowerCase().replace(/^.*\./, '') : '';
  const f = (PICTURE_FILE_FORMATS as readonly string[]).includes(s) ? (s as FileFormat) : BY_EXT[s];
  if (!f) throw new RangeError(`${what}: the format is one of ${PICTURE_FILE_FORMATS.map(x => `"${x}"`).join(', ')} (not ${JSON.stringify(v)})`);
  return f;
};

/** the picture as a bitmap of the mode: its own parts when it has them in that kind, else its pixels made one */
function bitmapOf(v: unknown, mode: Mode, what: string): ShotPicture {
  const parts = partsOf(v);
  if (parts && (mode === 'auto' || (mode === 'mc') === parts.mc)) return { pic: parts, off: 0 };
  // (its pixels; parts alone, of the other kind: drawn first)
  const s: ScreenShot = plain(v) && v.pixels instanceof Uint8Array ? shotOf(v, what) : parts ? { width: 320, height: 200, pixels: drawPicture(parts), x: 0, y: 0 } : shotOf(v, what);
  if (mode === 'mc') return shotMulticolor(s);
  if (mode === 'hires') return shotHires(s);
  const both = shotPictures(s);
  return both[both.best];
}
const bitmapOut = (p: ShotPicture) => ({ mc: p.pic.mc, bitmap: p.pic.bitmap.slice(), screen: p.pic.screen.slice(), colorRam: p.pic.color.slice(), background: p.pic.bg, off: p.off });
const pictureOut = (width: number, height: number, pixels: Uint8Array, x: number, y: number) => ({ width, height, pixels, x, y });
/** a picture of 320 × 200 drawn from a bitmap's parts, the parts with it */
const drawn = (p: C64Picture, format?: PictureFormat) => ({ ...pictureOut(320, 200, drawPicture(p), 0, 0), mc: p.mc, bitmap: p.bitmap.slice(), screen: p.screen.slice(), colorRam: p.color.slice(), background: p.bg, ...(format ? { format } : {}) });

/** a label made of a file's name: letters, digits and _, not first a digit */
const labelOf = (v: unknown): string => { const s = String(v ?? 'picture').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'picture'; return /^[0-9]/.test(s) ? `pic_${s}` : s; };

/** the paint program a file is from: by its length, else by its load address */
function guessFormat(b: Uint8Array): PictureFormat | null {
  const bySize = (Object.keys(PICTURE_INFO) as PictureFormat[]).find(f => PICTURE_INFO[f].size === b.length);
  if (bySize) return bySize;
  const load = b.length >= 2 ? b[0] | (b[1] << 8) : -1;
  if (load === 0x6000) return 'koala';
  if (load === 0x5c00) return 'doodle';
  if (load === 0x2000) return b.length >= PICTURE_INFO.ocp.size ? 'ocp' : 'art';
  return null;
}

/** `pictures` for a script's run. */
export function picturesApi(ctx: PicturesContext): Record<string, unknown> {
  /** the picture as a file of the format, and the pixels it left out */
  const file = (v: unknown, format: FileFormat, o: Record<string, unknown>, what: string): { bytes: Uint8Array; off: number } => {
    if (format === 'png') {
      const parts = partsOf(v);
      const s = plain(v) && v.pixels instanceof Uint8Array ? shotOf(v, what) : parts ? { width: 320, height: 200, pixels: drawPicture(parts) } : shotOf(v, what);
      return { bytes: shotPng(s), off: 0 };
    }
    if (PAINT.includes(format)) {
      const f = format as PictureFormat, b = bitmapOf(v, PICTURE_INFO[f].mc ? 'mc' : 'hires', what);
      return { bytes: writePicture(f, b.pic), off: b.off };
    }
    const b = bitmapOf(v, modeOf(o.mode, what), what);
    if (format === 'bin') return { bytes: b.pic.bitmap.slice(), off: b.off };
    if (format === 'prg') {
      const load = o.load == null ? SHOT_LOAD : ctx.addr(o.load);
      if (load + 8000 > 0x10000) throw new RangeError(`${what}: a bitmap loaded at $${load.toString(16)} goes past $ffff`);
      return { bytes: makePrg(load, b.pic.bitmap), off: b.off };
    }
    return { bytes: new TextEncoder().encode(shotSource(labelOf(o.label), b.pic)), off: b.off };
  };
  const opts = (v: unknown): Record<string, unknown> => (plain(v) ? v : {});
  return {
    formats: [...PICTURE_FILE_FORMATS],
    bitmap(pic: unknown, o?: unknown) { return bitmapOut(bitmapOf(pic, modeOf(opts(o).mode, 'pictures.bitmap'), 'pictures.bitmap')); },
    file(pic: unknown, format: unknown, o?: unknown): Uint8Array { return file(pic, fileFormatOf(format, 'pictures.file'), opts(o), 'pictures.file').bytes; },
    save(pic: unknown, name: unknown, o?: unknown) {
      const k = opts(o), n = String(name ?? '').trim();
      if (!n) throw new TypeError('pictures.save: a file name is wanted ("title.png")');
      const ext = /\.([^.]+)$/.exec(n)?.[1].toLowerCase() ?? '';
      if (k.format == null && !BY_EXT[ext]) throw new RangeError(`pictures.save: "${n}" has no extension that says the format (.png, .kla, .ocp, .art, .dd, .bin, .prg, .asm): give { format }`);
      const format = fileFormatOf(k.format ?? ext, 'pictures.save'), r = file(pic, format, { label: n, ...k }, 'pictures.save');
      ctx.save(n, r.bytes);
      return { name: n, format, size: r.bytes.length, off: r.off };
    },
    compare(a: unknown, b: unknown) {
      const A = shotOf(a, 'pictures.compare'), B = shotOf(b, 'pictures.compare');
      if (A.width !== B.width || A.height !== B.height) throw new RangeError(`pictures.compare: the pictures are ${A.width} × ${A.height} and ${B.width} × ${B.height}: crop() them to the same size`);
      let n = 0, border = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      const cells = new Set<number>();
      for (let y = 0; y < A.height; y++) for (let x = 0; x < A.width; x++) {
        const i = y * A.width + x;
        if ((A.pixels[i] & 15) === (B.pixels[i] & 15)) continue;
        n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        const cx = x - A.x, cy = y - A.y;
        if (cx >= 0 && cy >= 0 && cx < 320 && cy < 200) cells.add((cy >> 3) * 40 + (cx >> 3)); else border++;
      }
      return {
        same: n === 0, pixels: n, box: n ? { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } : null,
        cells: [...cells].sort((p, q) => p - q).map(c => ({ col: c % 40, row: Math.floor(c / 40) })), border,
      };
    },
    crop(pic: unknown, x?: unknown, y?: unknown, width?: unknown, height?: unknown) {
      const s = shotOf(pic, 'pictures.crop');
      const at = x == null ? { x: s.x, y: s.y, w: 320, h: 200 } : { x: Number(x), y: Number(y ?? 0), w: Number(width ?? s.width - Number(x)), h: Number(height ?? s.height - Number(y ?? 0)) };
      if (![at.x, at.y, at.w, at.h].every(Number.isInteger) || at.x < 0 || at.y < 0 || at.w < 1 || at.h < 1 || at.x + at.w > s.width || at.y + at.h > s.height)
        throw new RangeError(`pictures.crop: ${at.w} × ${at.h} at ${at.x}, ${at.y} is not inside the picture (${s.width} × ${s.height})`);
      const px = new Uint8Array(at.w * at.h);
      for (let r = 0; r < at.h; r++) px.set(s.pixels.subarray((at.y + r) * s.width + at.x, (at.y + r) * s.width + at.x + at.w), r * at.w);
      return pictureOut(at.w, at.h, px, s.x - at.x, s.y - at.y);
    },
    read(bytes: unknown, format?: unknown) {
      const b = bytesOf(bytes, 'pictures.read');
      let f: PictureFormat | null;
      if (format == null) f = guessFormat(b);
      else {
        const g = fileFormatOf(format, 'pictures.read');
        if (!PAINT.includes(g)) throw new RangeError(`pictures.read: a paint program's file is read: "koala", "ocp", "art" or "doodle" (not ${JSON.stringify(format)})`);
        f = g as PictureFormat;
      }
      if (!f) throw new RangeError(`pictures.read: ${b.length} bytes are no paint program's file by their length or load address: give its format ("koala", "ocp", "art", "doodle")`);
      const r = readPicture(f, b);
      if ('problem' in r) throw new RangeError(`pictures.read: ${r.problem}`);
      return drawn(r, f);
    },
    draw(bitmap: unknown) {
      const p = partsOf(bitmap);
      if (!p) throw new TypeError('pictures.draw: a bitmap\'s parts are wanted: { mc, bitmap, screen, colorRam, background } (what pictures.bitmap gives)');
      return drawn(p);
    },
  };
}
