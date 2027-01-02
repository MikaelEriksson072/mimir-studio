/* Animated GIFs (GIF89a) of Paint's frames (spec 10.12): a palette for all of them, each frame whole or the part of it that is
 * new, LZW packed. A frame's time is in hundredths of a second: two for each of a C64's screens. */

class Bytes {
  b = new Uint8Array(1 << 16); n = 0;
  put(...v: number[]): void { if (this.n + v.length > this.b.length) { const t = new Uint8Array(this.b.length * 2 + v.length); t.set(this.b); this.b = t; } for (const x of v) this.b[this.n++] = x; }
  word(v: number): void { this.put(v & 255, (v >> 8) & 255); }
  end(): Uint8Array { return this.b.slice(0, this.n); }
}
/** the pixels packed, in blocks of 255 bytes */
function lzw(o: Bytes, px: Uint8Array, bits: number): void {
  const clear = 1 << bits, end = clear + 1, block: number[] = [];
  let size = bits + 1, next = end + 1, acc = 0, n = 0, codes = new Map<number, number>();
  const byte = (v: number) => { block.push(v); if (block.length === 255) { o.put(255, ...block); block.length = 0; } };
  const code = (c: number) => { acc |= c << n; n += size; while (n >= 8) { byte(acc & 255); acc >>>= 8; n -= 8; } };
  o.put(bits);
  code(clear);
  let was = px[0];
  for (let i = 1; i < px.length; i++) {
    const key = (was << 8) | px[i], had = codes.get(key);
    if (had != null) { was = had; continue; }
    code(was);
    if (next === 4096) { code(clear); codes = new Map(); next = end + 1; size = bits + 1; }
    else { codes.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    was = px[i];
  }
  code(was); code(end);
  if (n) byte(acc & 255);
  if (block.length) o.put(block.length, ...block);
  o.put(0);
}
export interface GifFrame { px: Uint8Array; /** fiftieths of a second */ ticks: number }
/** An animated GIF: `px` an index of `palette` a pixel; `clear`: the one that is see-through; `loop`: it begins again; `scale`: each
 *  pixel so many times as large (it is made so a frame at a time: all of them together can be very large). */
export function writeGif(width: number, height: number, frames: readonly GifFrame[], palette: readonly (readonly [number, number, number])[], o: { clear?: number | null; loop?: boolean; scale?: number } = {}): Uint8Array {
  // (one index more, for what is the same as in the frame before)
  const z = Math.max(1, Math.round(o.scale ?? 1)), clear = o.clear ?? null, skip = clear ?? (palette.length < 256 ? palette.length : null), all = palette.length + (clear == null && skip != null ? 1 : 0);
  let bits = 2;
  while (1 << bits < all) bits++;
  const out = new Bytes();
  out.put(...[...'GIF89a'].map(c => c.charCodeAt(0)));
  out.word(width * z); out.word(height * z); out.put(0x80 | 0x70 | (bits - 1), 0, 0);
  for (let i = 0; i < 1 << bits; i++) out.put(...(palette[i] ?? [0, 0, 0]));
  if (frames.length > 1 && o.loop !== false) out.put(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  let before: Uint8Array | null = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = width, y1 = height;
    const same = clear == null && before;
    if (same) {
      x0 = width; y0 = height; x1 = 0; y1 = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (f.px[y * width + x] !== before![y * width + x]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; y1 = y + 1; }
      if (x1 <= x0) { x0 = y0 = 0; x1 = y1 = 1; }
    }
    const w = x1 - x0, h = y1 - y0, zw = w * z, px = new Uint8Array(zw * h * z);
    for (let y = 0; y < h; y++) {
      const row = y * z * zw;
      for (let x = 0; x < w; x++) { const i = (y0 + y) * width + x0 + x; px.fill(same && skip != null && f.px[i] === before![i] ? skip : f.px[i], row + x * z, row + x * z + z); }
      for (let q = 1; q < z; q++) px.copyWithin(row + q * zw, row, row + zw);
    }
    // (what is see-through is put back before the next frame; else a frame stays and the next is drawn on it)
    out.put(0x21, 0xf9, 4, ((clear != null ? 2 : 1) << 2) | (skip != null && (clear != null || same) ? 1 : 0)); out.word(Math.max(2, f.ticks * 2)); out.put(skip ?? 0, 0);
    out.put(0x2c); out.word(x0 * z); out.word(y0 * z); out.word(zw); out.word(h * z); out.put(0);
    lzw(out, px, bits);
    before = f.px;
  }
  out.put(0x3b);
  return out.end();
}
