/* Spindle's cruncher (pack.c of Spindle 3.1 by lft, MIT licence: see tables.ts), the same byte for byte.
 *
 * A piece of memory is crunched to a list of items: literals of up to 64 bytes, copies of 3 to 18 bytes from up to 1024
 * bytes higher, and copies of 2 bytes from up to 127 bytes higher. The items are the cheapest there are (a shortest path
 * from the last byte to the first); of two as cheap, the one with the fewest copies. */
import type { Addr } from '../types';

/** the bit order of the serial transfer: a byte is on the disk as it is sent */
export const SCRAMBLE = Uint8Array.from({ length: 256 }, (_, i) =>
  (i & 1 ? 0 : 0x08) | (i & 2 ? 0 : 0x02) | (i & 4 ? 0 : 0x04) | (i & 8 ? 0 : 0x01) | (i & 0x10 ? 0 : 0x10) | (i & 0x20 ? 0 : 0x20) | (i & 0x40 ? 0 : 0x40) | (i & 0x80));

export interface PackItem {
  literal: boolean;
  /** the copy after it (higher in memory) is too far away for the chain of copies: a new unit starts here */
  far: boolean;
  length: number; offset: number;
  /** where it goes, from the first byte of the piece */
  at: number;
}

const LONG = 1024, SHORT = 127, MOST = 18, LITERALS = 64;

export const itemSize = (i: PackItem): number => (i.literal ? 1 + i.length : i.length === 2 ? 1 : 2);

/** The cheapest items for `data`. */
export function crunch(data: Uint8Array): PackItem[] {
  const n = data.length;
  const cost = new Int32Array(n + 1), copies = new Int32Array(n + 1);
  const len = new Uint8Array(n + 1), off = new Uint16Array(n + 1); // off 0: a literal
  // how many bytes from here on are the same as those `offset` higher, at the byte after this one
  const same = new Uint8Array(LONG + 1);
  for (let pos = n - 1; pos >= 0; pos--) {
    let best = 0x7fffffff, few = 0, bl = 0, bo = 0;
    const lits = Math.min(LITERALS, n - pos);
    for (let l = 1; l <= lits; l++) {
      const c = cost[pos + l] + 8 + l * 8;
      if (c < best || (c === best && copies[pos + l] < few)) { best = c; few = copies[pos + l]; bl = l; bo = 0; }
    }
    // What a copy costs depends on its length alone, so a length is only looked at for the first (nearest) offset that
    // has it. `short`: a copy of 2 has been looked at; `most`: the longest one so far.
    let short = false, most = 2;
    const v = data[pos], far = Math.min(LONG, n - 1 - pos);
    for (let o = 1; o <= far; o++) {
      if (data[pos + o] !== v) { same[o] = 0; continue; }
      const m = same[o] < MOST ? ++same[o] : MOST;
      if (m < 2) continue;
      if (!short && o <= SHORT) {
        short = true;
        const c = cost[pos + 2] + 8, k = copies[pos + 2] + 1;
        if (c < best || (c === best && k < few)) { best = c; few = k; bl = 2; bo = o; }
      }
      for (; most < m; ) {
        most++;
        const c = cost[pos + most] + 16, k = copies[pos + most] + 1;
        if (c < best || (c === best && k < few)) { best = c; few = k; bl = most; bo = o; }
      }
    }
    cost[pos] = best; copies[pos] = few; len[pos] = bl; off[pos] = bo;
  }
  const items: PackItem[] = [];
  let last = -1;
  for (let pos = 0; pos < n; pos += len[pos]) {
    const literal = off[pos] === 0;
    items.push({ literal, far: !literal && last >= 0 && pos >= last + 255, length: len[pos], offset: off[pos], at: pos });
    if (!literal) last = pos;
  }
  return items;
}

/** the bytes items take on the disk, units' headers left out */
export const crunchedSize = (items: readonly PackItem[]): number => items.reduce((n, i) => n + itemSize(i), 0);

/** A piece of a load: bytes for memory in one of the three parts below, in and above the I/O area. */
export interface Piece {
  at: Addr; data: Uint8Array; items: PackItem[]; left: number;
  /** where the head of its chain of copies is written when the next unit has one: a byte of the image; -1: a new chain */
  contAt: number; contAddr: Addr;
}
