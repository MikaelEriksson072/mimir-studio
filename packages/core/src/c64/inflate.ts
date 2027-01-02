/* What deflate packed, unpacked (RFC 1951, 1950): the other half of png.ts, for files of Mimir's own that are packed (Paint's,
 * spec 10.12). It does not trust what it reads: a stream that is cut short or goes outside of itself throws. */

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** a Huffman code by the lengths of its codes: how many there are of each length, and the symbols in their order */
interface Huff { count: Uint16Array; symbol: Uint16Array }
function huff(lengths: ArrayLike<number>): Huff {
  const count = new Uint16Array(16), at = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) count[lengths[i]]++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1];
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbol[at[lengths[i]]++] = i;
  return { count, symbol };
}
let fixed: [Huff, Huff] | null = null;
const fixedCodes = (): [Huff, Huff] => (fixed ??= [huff(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), huff(new Array(30).fill(5))]);

/** `b` unpacked: `size` bytes, no more and no less. */
export function inflate(b: Uint8Array, size: number, from = 0): Uint8Array {
  const out = new Uint8Array(size);
  let at = from, acc = 0, n = 0, o = 0;
  const bits = (k: number): number => { while (n < k) { if (at >= b.length) throw new Error('cut short'); acc |= b[at++] << n; n += 8; } const v = acc & ((1 << k) - 1); acc >>>= k; n -= k; return v; };
  const code = (h: Huff): number => { let c = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { c |= bits(1); const k = h.count[l]; if (c - k < first) return h.symbol[i + (c - first)]; i += k; first = (first + k) << 1; c <<= 1; } throw new Error('not a code'); };
  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);
    if (kind === 0) {
      acc = 0; n = 0;
      if (at + 4 > b.length) throw new Error('cut short');
      const len = b[at] | (b[at + 1] << 8);
      at += 4;
      if (at + len > b.length || o + len > size) throw new Error('cut short');
      out.set(b.subarray(at, at + len), o); o += len; at += len;
      continue;
    }
    if (kind === 3) throw new Error('not a block');
    let [lit, dist] = fixedCodes();
    if (kind === 2) {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, lens = new Uint8Array(19), all = new Uint8Array(nl + nd);
      for (let i = 0; i < nc; i++) lens[ORDER[i]] = bits(3);
      const h = huff(lens);
      for (let i = 0; i < nl + nd;) {
        const s = code(h);
        if (s < 16) { all[i++] = s; continue; }
        const v = s === 16 ? (i ? all[i - 1] : NaN) : 0, k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        if (Number.isNaN(v) || i + k > nl + nd) throw new Error('not a code');
        all.fill(v, i, i + k); i += k;
      }
      lit = huff(all.subarray(0, nl)); dist = huff(all.subarray(nl));
    }
    for (;;) {
      const s = code(lit);
      if (s < 256) { if (o >= size) throw new Error('longer than it says'); out[o++] = s; continue; }
      if (s === 256) break;
      if (s > 285) throw new Error('not a length');
      const len = LEN_BASE[s - 257] + bits(LEN_EXTRA[s - 257]), d = code(dist);
      if (d > 29) throw new Error('not a distance');
      const back = DIST_BASE[d] + bits(DIST_EXTRA[d]);
      if (back > o || o + len > size) throw new Error('outside of itself');
      for (let i = 0; i < len; i++, o++) out[o] = out[o - back];
    }
  }
  if (o !== size) throw new Error('shorter than it says');
  return out;
}
/** a zlib stream (png.ts's zlibDeflate) unpacked */
export function zlibInflate(b: Uint8Array, size: number): Uint8Array {
  if (b.length < 6 || (b[0] & 15) !== 8 || ((b[0] << 8) | b[1]) % 31) throw new Error('not packed as it says');
  return inflate(b, size, 2);
}
