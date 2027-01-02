/* PNG files of pictures in the C64's colours (a script's pictures.file(pic, "png"), spec 10.3): a palette image of
 * 4 bits a pixel, its rows compressed with deflate (fixed Huffman codes, LZ77 with hash chains), as zlib wants it.
 * The scripts' worker has no canvas to make one with, so it is made here. */

/** CRC-32 (ISO 3309, as PNG's chunks have it) */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(b: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** Adler-32 (zlib's) */
function adler32(b: Uint8Array): number {
  let a = 1, s = 0;
  for (let i = 0; i < b.length; i += 3800) {
    const e = Math.min(b.length, i + 3800);
    for (let j = i; j < e; j++) { a += b[j]; s += a; }
    a %= 65521; s %= 65521;
  }
  return ((s << 16) | a) >>> 0;
}

/** bits written to bytes the way deflate wants them: the first bit the lowest of a byte */
class BitOut {
  bytes: number[] = [];
  private acc = 0;
  private n = 0;
  put(v: number, k: number): void {
    this.acc |= v << this.n; this.n += k;
    while (this.n >= 8) { this.bytes.push(this.acc & 0xff); this.acc >>>= 8; this.n -= 8; }
  }
  /** a Huffman code, its first bit the highest */
  code(c: number, k: number): void { let r = 0; for (let i = 0; i < k; i++) r |= ((c >> i) & 1) << (k - 1 - i); this.put(r, k); }
  end(): Uint8Array { if (this.n) this.bytes.push(this.acc & 0xff); this.acc = 0; this.n = 0; return Uint8Array.from(this.bytes); }
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/** the last of the bases at or below v */
const baseOf = (bases: readonly number[], v: number): number => { let i = bases.length - 1; while (bases[i] > v) i--; return i; };

/** a literal or a length's symbol (0-287) in the fixed Huffman code */
function symbol(o: BitOut, s: number): void {
  if (s < 144) o.code(0x30 + s, 8);
  else if (s < 256) o.code(0x190 + s - 144, 9);
  else if (s < 280) o.code(s - 256, 7);
  else o.code(0xc0 + s - 280, 8);
}

const WINDOW = 32768, MIN = 3, MAX = 258, CHAIN = 48;

/** `data` compressed as a zlib stream: one deflate block of fixed Huffman codes. */
export function zlibDeflate(data: Uint8Array): Uint8Array {
  const o = new BitOut();
  o.put(0x78, 8); o.put(0x01, 8);
  // the last block (1), fixed codes (01)
  o.put(1, 1); o.put(1, 2);
  const head = new Int32Array(1 << 15).fill(-1), prev = new Int32Array(data.length);
  const hash = (i: number) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 0x7fff;
  const insert = (i: number) => { if (i + 2 < data.length) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
  let i = 0;
  while (i < data.length) {
    let best = 0, dist = 0;
    if (i + MIN <= data.length) {
      const most = Math.min(MAX, data.length - i);
      for (let j = head[hash(i)], n = 0; j >= 0 && i - j <= WINDOW && n < CHAIN; j = prev[j], n++) {
        if (data[j + best] !== data[i + best]) continue;
        let k = 0;
        while (k < most && data[j + k] === data[i + k]) k++;
        if (k > best) { best = k; dist = i - j; if (k === most) break; }
      }
    }
    if (best >= MIN) {
      const l = baseOf(LEN_BASE, best), d = baseOf(DIST_BASE, dist);
      symbol(o, 257 + l); if (LEN_EXTRA[l]) o.put(best - LEN_BASE[l], LEN_EXTRA[l]);
      o.code(d, 5); if (DIST_EXTRA[d]) o.put(dist - DIST_BASE[d], DIST_EXTRA[d]);
      for (let k = 0; k < best; k++) insert(i + k);
      i += best;
    } else { symbol(o, data[i]); insert(i); i++; }
  }
  symbol(o, 256);
  const body = o.end(), a = adler32(data), out = new Uint8Array(body.length + 4);
  out.set(body);
  out[body.length] = a >>> 24; out[body.length + 1] = (a >>> 16) & 0xff; out[body.length + 2] = (a >>> 8) & 0xff; out[body.length + 3] = a & 0xff;
  return out;
}

const be32 = (v: number) => [v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
function chunk(type: string, data: Uint8Array | number[]): number[] {
  const body = Uint8Array.from([...type].map(c => c.charCodeAt(0)).concat([...data]));
  return [...be32(data.length), ...body, ...be32(crc32(body))];
}

/** The same with as many as 256 colours, and one of them see-through (`clear`, an index of the palette): a byte a pixel when
 *  they are more than 16. */
export function pngColours(width: number, height: number, pixels: Uint8Array, palette: readonly (readonly [number, number, number])[], clear: number | null = null): Uint8Array {
  if (palette.length < 1 || palette.length > 256) throw new RangeError('a PNG with a palette has 1-256 colours');
  const four = palette.length <= 16, row = 1 + (four ? (width + 1) >> 1 : width), raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (four) raw[y * row + 1 + (x >> 1)] |= (pixels[y * width + x] & 15) << (x & 1 ? 0 : 4); else raw[y * row + 1 + x] = pixels[y * width + x];
  const ihdr = [...be32(width), ...be32(height), four ? 4 : 8, 3, 0, 0, 0];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('PLTE', palette.flatMap(c => [...c])), ...(clear == null ? [] : chunk('tRNS', Array.from({ length: clear + 1 }, (_, i) => (i === clear ? 0 : 255)))), ...chunk('IDAT', zlibDeflate(raw)), ...chunk('IEND', [])]);
}

/**
 * A PNG of `pixels` (an index of `palette` each, row by row; 16 colours at the most): 4 bits a pixel, the rows
 * unfiltered, deflated.
 */
export function pngIndexed(width: number, height: number, pixels: Uint8Array, palette: readonly (readonly [number, number, number])[]): Uint8Array {
  if (palette.length < 1 || palette.length > 16) throw new RangeError('a PNG of 4 bits a pixel has 1-16 colours');
  const row = 1 + ((width + 1) >> 1), raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[y * row + 1 + (x >> 1)] |= (pixels[y * width + x] & 15) << (x & 1 ? 0 : 4);
  const ihdr = [...be32(width), ...be32(height), 4, 3, 0, 0, 0];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('PLTE', palette.flatMap(c => [...c])), ...chunk('IDAT', zlibDeflate(raw)), ...chunk('IEND', [])]);
}
