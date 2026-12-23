/* Pictures of this computer's that a browser does not read, decoded to RGBA for Convert picture (spec 13.5w): Targa
 * (.tga), PCX, the Amiga's IFF (ILBM and PBM, with extra half-brite and HAM), the portable maps (.ppm, .pgm, .pbm)
 * and baseline TIFF (not compressed, PackBits or LZW; strips). What a browser reads (PNG, JPEG, GIF, BMP, WebP,
 * AVIF, ICO, SVG) the desktop decodes itself.
 *
 * A file is told by how it begins, a Targa by its name (it has no mark of its own). A file of one of these kinds
 * that cannot be read answers with why, in words. */
import type { Rgba } from './rgb-picture';

/** the extensions of pictures a browser decodes, and of those decoded here */
export const PC_PICTURE_BROWSER: readonly string[] = ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'webp', 'avif', 'ico', 'svg'];
export const PC_PICTURE_OWN: readonly string[] = ['tga', 'pcx', 'iff', 'ilbm', 'lbm', 'ham', 'ppm', 'pgm', 'pbm', 'pnm', 'tif', 'tiff'];
export const PC_PICTURE_EXT: readonly string[] = [...PC_PICTURE_BROWSER, ...PC_PICTURE_OWN];
/** whether a file is, by its name, a picture of this computer's that Convert picture reads */
export const isPcPicture = (name: string): boolean => { const m = /\.([^.\\/]+)$/.exec(name); return !!m && PC_PICTURE_EXT.includes(m[1].toLowerCase()); };

/** the most pixels a side of a picture may have */
export const PC_PICTURE_SIDE = 8192;

class Bad extends Error {}
const bad = (why: string): never => { throw new Bad(why); };
const sized = (w: number, h: number): Rgba => {
  if (!(w > 0 && h > 0)) bad('it has no pixels');
  if (w > PC_PICTURE_SIDE || h > PC_PICTURE_SIDE) bad(`${w} × ${h} pixels: more than ${PC_PICTURE_SIDE} a side`);
  const data = new Uint8Array(w * h * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
};
const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

/** PackBits (the Amiga's ByteRun1): n in 0-127 copies n+1 bytes, -1 to -127 repeats the next one 1-n times */
function packBits(src: Uint8Array, at: number, end: number, out: Uint8Array): number {
  let o = 0;
  while (o < out.length && at < end) {
    const n = src[at++];
    if (n < 128) { for (let k = 0; k <= n && o < out.length && at < end; k++) out[o++] = src[at++]; }
    else if (n > 128) { const v = src[at++]; for (let k = 257 - n; k > 0 && o < out.length; k--) out[o++] = v; }
  }
  return at;
}

/* ---- Targa ---- */

function tga(b: Uint8Array): Rgba {
  if (b.length < 18) bad('too short');
  const idLen = b[0], mapType = b[1], type = b[2], mapFirst = b[3] | (b[4] << 8), mapLen = b[5] | (b[6] << 8), mapBits = b[7];
  const w = b[12] | (b[13] << 8), h = b[14] | (b[15] << 8), bpp = b[16], desc = b[17], kind = type & 7, rle = (type & 8) !== 0;
  if (![1, 2, 3].includes(kind) || type > 11 || ![8, 15, 16, 24, 32].includes(bpp)) bad(`a kind of Targa (type ${type}, ${bpp} bits) that is not read`);
  const img = sized(w, h), size = (bpp + 7) >> 3, mapSize = (mapBits + 7) >> 3;
  let at = 18 + idLen;
  const map = at;
  if (mapType) at += mapLen * mapSize;
  /** a colour of `n` bytes at `p` */
  const rgba = (p: number, n: number): [number, number, number, number] => {
    if (n === 2) { const v = b[p] | (b[p + 1] << 8); return [((v >> 10) & 31) * 255 / 31, ((v >> 5) & 31) * 255 / 31, (v & 31) * 255 / 31, 255]; }
    return [b[p + 2], b[p + 1], b[p], n === 4 ? b[p + 3] : 255];
  };
  const px = new Uint8Array(size);
  let alpha = false, run = 0, raw = 0;
  for (let i = 0; i < w * h; i++) {
    if (rle) {
      if (!run && !raw) { const n = b[at++]; if (n & 128) { run = (n & 127) + 1; px.set(b.subarray(at, at + size)); at += size; } else raw = n + 1; }
      if (run) run--; else { px.set(b.subarray(at, at + size)); at += size; raw--; }
    } else { px.set(b.subarray(at, at + size)); at += size; }
    if (at > b.length) bad('it ends before its pixels do');
    let c: [number, number, number, number];
    if (kind === 1) { const k = (size === 2 ? px[0] | (px[1] << 8) : px[0]) - mapFirst; c = k >= 0 && k < mapLen ? rgba(map + k * mapSize, mapSize) : [0, 0, 0, 255]; }
    else if (kind === 3) c = [px[0], px[0], px[0], size === 2 ? px[1] : 255];
    else { const v = [...px]; c = size === 2 ? [((v[1] >> 2) & 31) * 255 / 31, (((v[1] & 3) << 3) | (v[0] >> 5)) * 255 / 31, (v[0] & 31) * 255 / 31, 255] : [v[2], v[1], v[0], size === 4 ? v[3] : 255]; }
    const x = desc & 16 ? w - 1 - (i % w) : i % w, y = desc & 32 ? Math.floor(i / w) : h - 1 - Math.floor(i / w), o = (y * w + x) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = c[3];
    if (c[3]) alpha = true;
  }
  // (32 bits with every alpha zero: a file that never set it)
  if (!alpha) for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  return img;
}

/* ---- PCX ---- */

function pcx(b: Uint8Array): Rgba {
  if (b.length < 128) bad('too short');
  const bits = b[3], w = (b[8] | (b[9] << 8)) - (b[4] | (b[5] << 8)) + 1, h = (b[10] | (b[11] << 8)) - (b[6] | (b[7] << 8)) + 1, planes = b[65], line = b[66] | (b[67] << 8);
  const img = sized(w, h), row = new Uint8Array(planes * line);
  if (!((bits === 8 && (planes === 1 || planes === 3 || planes === 4)) || (bits === 1 && planes >= 1 && planes <= 4) || ((bits === 2 || bits === 4) && planes === 1))) bad(`a kind of PCX (${bits} bits, ${planes} planes) that is not read`);
  // 256 colours: after the pixels, behind a byte $0c
  const pal = bits === 8 && planes === 1 && b.length >= 128 + 769 && b[b.length - 769] === 12 ? b.subarray(b.length - 768) : b.subarray(16, 64);
  const mono = bits === 1 && planes === 1 && b.subarray(16, 22).every(v => v === 0);
  let at = 128;
  for (let y = 0; y < h; y++) {
    for (let o = 0; o < row.length;) {
      if (at >= b.length) bad('it ends before its pixels do');
      const v = b[at++];
      if (b[2] === 1 && v >= 0xc0) { const val = b[at++]; for (let k = v & 0x3f; k > 0 && o < row.length; k--) row[o++] = val; } else row[o++] = v;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (bits === 8 && planes >= 3) { img.data[o] = row[x]; img.data[o + 1] = row[line + x]; img.data[o + 2] = row[2 * line + x]; continue; }
      let k = 0;
      if (bits === 8) k = row[x];
      else if (planes === 1) k = (row[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
      else for (let p = 0; p < planes; p++) k |= ((row[p * line + (x >> 3)] >> (7 - (x & 7))) & 1) << p;
      if (mono) { img.data[o] = img.data[o + 1] = img.data[o + 2] = k ? 255 : 0; continue; }
      img.data[o] = pal[k * 3] ?? 0; img.data[o + 1] = pal[k * 3 + 1] ?? 0; img.data[o + 2] = pal[k * 3 + 2] ?? 0;
    }
  }
  return img;
}

/* ---- IFF: ILBM and PBM ---- */

function iff(b: Uint8Array): Rgba {
  const be16 = (p: number) => (b[p] << 8) | b[p + 1], be32 = (p: number) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  const form = ascii(b, 8, 4);
  if (form !== 'ILBM' && form !== 'PBM ') bad(`an IFF file of the kind ${form.trim()}, not a picture (ILBM)`);
  let w = 0, h = 0, planes = 0, masking = 0, comp = 0, camg = 0, cmap: Uint8Array | null = null, body: [number, number] | null = null;
  for (let at = 12; at + 8 <= b.length;) {
    const id = ascii(b, at, 4), len = be32(at + 4), p = at + 8;
    if (id === 'BMHD') { w = be16(p); h = be16(p + 2); planes = b[p + 8]; masking = b[p + 9]; comp = b[p + 10]; }
    else if (id === 'CMAP') cmap = b.subarray(p, p + len);
    else if (id === 'CAMG') camg = be32(p);
    else if (id === 'BODY') { body = [p, Math.min(b.length, p + len)]; break; }
    at = p + len + (len & 1);
  }
  if (!body || !planes) bad('it has no picture in it (no BMHD and BODY)');
  if (comp > 1) bad('it is packed in a way that is not read');
  const img = sized(w, h);
  const pbm = form === 'PBM ', rowBytes = pbm ? (w + 1) & ~1 : ((w + 15) >> 4) << 1, depth = pbm ? 1 : planes + (masking === 1 ? 1 : 0);
  const row = new Uint8Array(rowBytes * depth);
  const ham = !pbm && (camg & 0x800) !== 0 && (planes === 6 || planes === 8), ehb = !pbm && (planes === 6 && !ham && (camg & 0x80 || (cmap?.length ?? 0) <= 96));
  const col = (k: number, c: number): number => (ehb && k >= 32 ? (cmap?.[(k - 32) * 3 + c] ?? 0) >> 1 : cmap ? cmap[k * 3 + c] ?? 0 : (k * 255) / Math.max(1, (1 << Math.min(8, planes)) - 1));
  let at = body![0];
  for (let y = 0; y < h; y++) {
    if (comp) at = packBits(b, at, body![1], row); else { row.set(b.subarray(at, Math.min(body![1], at + row.length))); at += row.length; }
    let r = 0, g = 0, bl = 0;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let k = 0;
      if (pbm) k = row[x]; else for (let p = 0; p < planes; p++) k += ((row[p * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1) * 2 ** p;
      if (planes === 24 && !pbm) { r = k & 255; g = (k >> 8) & 255; bl = (k >> 16) & 255; }
      else if (ham) {
        // hold and modify: the upper two bits keep the pixel before and change one of red, green and blue
        const data = planes - 2, ctl = k >> data, v = k & ((1 << data) - 1), full = data === 4 ? v * 17 : (v << 2) | (v >> 4);
        if (ctl === 0) { r = col(v, 0); g = col(v, 1); bl = col(v, 2); } else if (ctl === 1) bl = full; else if (ctl === 2) r = full; else g = full;
      } else { r = col(k, 0); g = col(k, 1); bl = col(k, 2); }
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = bl;
    }
  }
  return img;
}

/* ---- portable maps ---- */

function pnm(b: Uint8Array): Rgba {
  const kind = b[1] - 48;
  let at = 2;
  const num = (): number => {
    for (;;) {
      while (at < b.length && (b[at] === 32 || (b[at] >= 9 && b[at] <= 13))) at++;
      if (b[at] !== 35) break;
      while (at < b.length && b[at] !== 10) at++;
    }
    let n = 0, any = false;
    while (at < b.length && b[at] >= 48 && b[at] <= 57) { n = n * 10 + b[at++] - 48; any = true; }
    if (!any) bad('a number is missing in it');
    return n;
  };
  const w = num(), h = num(), max = kind === 1 || kind === 4 ? 1 : num(), img = sized(w, h), ch = kind === 3 || kind === 6 ? 3 : 1;
  if (max < 1 || max > 65535) bad('its largest value is not 1 to 65535');
  if (kind >= 4) at++;
  const need = kind === 4 ? ((w + 7) >> 3) * h : kind > 4 ? w * h * ch * (max > 255 ? 2 : 1) : 0;
  if (at + need > b.length) bad('it ends before its pixels do');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let v: number;
    if (c >= ch) v = img.data[(y * w + x) * 4];
    else if (kind === 4) v = (b[at + y * ((w + 7) >> 3) + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
    else if (kind === 1) { while (at < b.length && b[at] !== 48 && b[at] !== 49) at++; v = b[at++] === 49 ? 0 : 255; }
    else if (kind < 4) v = Math.min(255, Math.round((num() * 255) / max));
    else if (max > 255) { v = Math.min(255, Math.round((((b[at] << 8) | b[at + 1]) * 255) / max)); at += 2; }
    else v = Math.min(255, Math.round((b[at++] * 255) / max));
    img.data[(y * w + x) * 4 + c] = v;
  }
  return img;
}

/* ---- TIFF ---- */

/** TIFF's LZW: codes of 9 to 12 bits, the upper bits first, 256 clears the table and 257 ends */
function tiffLzw(src: Uint8Array, out: Uint8Array): void {
  const prefix = new Int32Array(4096), last = new Uint8Array(4096), stack = new Uint8Array(4096);
  let bits = 9, next = 258, old = -1, o = 0, acc = 0, have = 0, at = 0;
  for (;;) {
    while (have < bits) { if (at >= src.length) return; acc = ((acc << 8) | src[at++]) >>> 0; have += 8; }
    const code = (acc >>> (have - bits)) & ((1 << bits) - 1);
    have -= bits; acc &= (1 << have) - 1;
    if (code === 257) return;
    if (code === 256) { bits = 9; next = 258; old = -1; continue; }
    let n = 0, k = code;
    if (old < 0) { if (code > 255) bad('its LZW data is broken'); }
    else if (code >= next) { if (code !== next) bad('its LZW data is broken'); k = old; n = 1; }
    while (k > 255) { stack[n++] = last[k]; k = prefix[k]; }
    stack[n++] = k;
    if (old >= 0 && code >= next) stack[0] = k;
    for (let j = n - 1; j >= 0 && o < out.length; j--) out[o++] = stack[j];
    if (old >= 0 && next < 4096) { prefix[next] = old; last[next] = k; next++; }
    // (the code grows a code early: TIFF's way)
    if (next >= (1 << bits) - 1 && bits < 12) bits++;
    old = code;
    if (o >= out.length) return;
  }
}

function tiff(b: Uint8Array): Rgba {
  const le = b[0] === 0x49;
  const u16 = (p: number) => (le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
  const u32 = (p: number) => (le ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0 : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0);
  const ifd = u32(4);
  if (ifd + 2 > b.length) bad('it has no directory');
  const tags = new Map<number, number[]>();
  for (let k = 0, n = u16(ifd); k < n; k++) {
    const p = ifd + 2 + k * 12, tag = u16(p), type = u16(p + 2), count = u32(p + 4), size = type === 3 ? 2 : type === 4 ? 4 : type === 1 || type === 2 ? 1 : 0;
    if (!size || p + 12 > b.length) continue;
    const from = count * size <= 4 ? p + 8 : u32(p + 8), vals: number[] = [];
    if (count > 0x40000 || from + count * size > b.length) continue;
    for (let i = 0; i < count; i++) vals.push(size === 2 ? u16(from + i * 2) : size === 4 ? u32(from + i * 4) : b[from + i]);
    tags.set(tag, vals);
  }
  const one = (tag: number, or: number) => tags.get(tag)?.[0] ?? or;
  const w = one(256, 0), h = one(257, 0), bits = one(258, 1), comp = one(259, 1), photo = one(262, 1), spp = one(277, 1), rows = Math.min(h, one(278, h)) || h, pred = one(317, 1);
  const offs = tags.get(273), counts = tags.get(279), map = tags.get(320), extra = tags.get(338);
  if (tags.has(322) || !offs) bad('it is kept in tiles, which is not read');
  if (comp !== 1 && comp !== 5 && comp !== 32773) bad(comp === 6 || comp === 7 ? 'it is a JPEG inside a TIFF, which is not read' : comp === 8 || comp === 32946 ? 'it is packed with Deflate, which is not read: save it without, or with LZW' : `it is packed in a way (${comp}) that is not read`);
  if (one(284, 1) !== 1 && spp > 1) bad('its colours are kept in planes, which is not read');
  if (![1, 4, 8, 16].includes(bits) || (tags.get(258) ?? []).some(v => v !== bits)) bad(`${bits} bits a sample is not read`);
  if (photo > 3) bad('its colours are of a kind (CMYK, YCbCr …) that is not read');
  const img = sized(w, h), bps = bits >> 3 || 1, rowBytes = bits < 8 ? (w * spp * bits + 7) >> 3 : w * spp * bps;
  for (let s = 0; s < offs!.length; s++) {
    const y0 = s * rows, n = Math.min(rows, h - y0);
    if (n <= 0) break;
    const end = Math.min(b.length, offs![s] + (counts?.[s] ?? b.length)), strip = new Uint8Array(rowBytes * n), src = b.subarray(offs![s], end);
    if (comp === 1) strip.set(src.subarray(0, strip.length)); else if (comp === 5) tiffLzw(src, strip); else packBits(src, 0, src.length, strip);
    // (the predictor: each sample is the difference from the one before it in its row)
    if (pred === 2 && bits === 8) for (let y = 0; y < n; y++) for (let x = spp; x < w * spp; x++) strip[y * rowBytes + x] += strip[y * rowBytes + x - spp];
    const val = (y: number, i: number): number => {
      if (bits === 8) return strip[y * rowBytes + i];
      if (bits === 16) return strip[y * rowBytes + i * 2 + (le ? 1 : 0)];
      const v = (strip[y * rowBytes + ((i * bits) >> 3)] >> (8 - bits - ((i * bits) & 7))) & ((1 << bits) - 1);
      return photo === 3 ? v : (v * 255) / ((1 << bits) - 1);
    };
    for (let y = 0; y < n; y++) for (let x = 0; x < w; x++) {
      const o = ((y0 + y) * w + x) * 4, v = val(y, x * spp);
      if (photo === 3) { const size = map ? map.length / 3 : 0; for (let c = 0; c < 3; c++) img.data[o + c] = (map?.[c * size + v] ?? 0) >> 8; }
      else if (photo === 2 && spp >= 3) { img.data[o] = v; img.data[o + 1] = val(y, x * spp + 1); img.data[o + 2] = val(y, x * spp + 2); if (spp > 3 && extra?.[0]) img.data[o + 3] = val(y, x * spp + 3); }
      else { const g = photo === 0 ? 255 - v : v; img.data[o] = img.data[o + 1] = img.data[o + 2] = g; if (spp > 1 && extra?.[0]) img.data[o + 3] = val(y, x * spp + 1); }
    }
  }
  return img;
}

/** The picture in a file that is not one a browser reads, by how the file begins (a Targa: by its name). null: none
 *  of the kinds read here; `problem`: one of them, and why it could not be read. */
export function decodePicture(bytes: Uint8Array, name = ''): Rgba | { problem: string } | null {
  const b = bytes, ext = /\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  let what = '', read: ((b: Uint8Array) => Rgba) | null = null;
  if (b.length >= 8 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 42))) { what = 'TIFF'; read = tiff; }
  else if (b.length >= 12 && ascii(b, 0, 4) === 'FORM') { what = 'IFF'; read = iff; }
  else if (b.length >= 3 && b[0] === 0x50 && b[1] >= 0x31 && b[1] <= 0x36 && (b[2] === 10 || b[2] === 13 || b[2] === 32 || b[2] === 9 || b[2] === 35)) { what = 'portable map'; read = pnm; }
  else if (b.length >= 128 && b[0] === 10 && b[1] <= 5 && b[2] <= 1 && (ext === 'pcx' || [1, 2, 4, 8].includes(b[3]))) { what = 'PCX'; read = pcx; }
  else if (ext === 'tga') { what = 'Targa'; read = tga; }
  if (!read) return null;
  try { return read(b); } catch (e) {
    if (e instanceof Bad) return { problem: `${name || 'It'} is a ${what} picture, but ${e.message}` };
    return { problem: `${name || 'It'} is a ${what} picture that could not be read (${e instanceof Error ? e.message : String(e)})` };
  }
}
