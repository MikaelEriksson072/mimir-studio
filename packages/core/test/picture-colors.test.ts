import { describe, expect, it } from 'vitest';
import { findBitmapColors, findColorRams, findScreens } from '../src/index';

/** a pseudo-random byte source (the same bytes every run) */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 16) & 255; };
}

/** A picture as a paint program leaves it: areas of a few cells with their own three colours, each cell showing some
 *  of them (multicolour: %01 the screen's high nibble, %10 its low one, %11 colour RAM; hires: set bits the high nibble,
 *  clear bits the low one), and the colours a cell does not show left at 0. `every`: every cell shows colour RAM. */
function picture(seed: number, mc = true, every = false): { bitmap: Uint8Array; screen: Uint8Array; color: Uint8Array } {
  const rnd = random(seed), bitmap = new Uint8Array(8000), screen = new Uint8Array(1000), color = new Uint8Array(1000);
  for (let i = 0; i < 1000; i++) {
    const area = (Math.floor(i / 40) >> 2) * 5 + ((i % 40) >> 3);
    const hi = 1 + (area * 7) % 15, lo = 1 + (area * 3 + 5) % 15, c = 1 + (area * 11 + 2) % 15;
    if (mc) {
      const use = (rnd() & 7) | (every ? 4 : 0), pairs = [0, ...(use & 1 ? [1] : []), ...(use & 2 ? [2] : []), ...(use & 4 ? [3] : [])];
      screen[i] = (use & 1 ? hi << 4 : 0) | (use & 2 ? lo : 0); color[i] = use & 4 ? c : 0;
      for (let y = 0; y < 8; y++) { let b = 0; for (let k = 0; k < 4; k++) b = (b << 2) | pairs[y === 0 && k < pairs.length ? k : rnd() % pairs.length]; bitmap[i * 8 + y] = b; }
    } else {
      // a cell in three is all clear bits (its high nibble not shown), one in three all set (its low one not shown)
      const kind = rnd() % 3;
      screen[i] = (kind !== 0 ? hi << 4 : 0) | (kind !== 1 ? lo : 0);
      for (let y = 0; y < 8; y++) bitmap[i * 8 + y] = kind === 0 ? 0 : kind === 1 ? 0xff : (rnd() & 0x7e) | 0x40;
    }
  }
  return { bitmap, screen, color };
}

/** 64 KB of other bytes: random ones, with a stretch of zeros at $7000-$8fff */
function memory(seed = 7): Uint8Array {
  const m = new Uint8Array(0x10000), rnd = random(seed);
  for (let a = 0; a < m.length; a++) m[a] = rnd();
  m.fill(0, 0x7000, 0x9000);
  return m;
}
const all = () => true;

describe('a bitmap\'s colours looked for in memory', () => {
  it('a Koala Painter picture loaded whole: its screen and colour RAM beside the bitmap, with the background', () => {
    const m = memory(), p = picture(1);
    m.set(p.bitmap, 0x6000); m.set(p.screen, 0x7f40); m.set(p.color, 0x8328); m[0x8710] = 6;
    const f = findBitmapColors(m, 0x6000, true, all);
    expect(f.colors[0]).toMatchObject({ at: 0x8328, by: 'koala', screen: 0x7f40, bg: 6, fits: true });
    expect(f.screens[0]).toMatchObject({ at: 0x7f40, fits: true });
    expect(f.colors[0].fit).toBeGreaterThan(0.5);
  });

  it('the parts apart in memory, the colour RAM saved from $d800 with anything in its high nibbles: found by their bytes', () => {
    const m = memory(), p = picture(2), rnd = random(99);
    m.set(p.bitmap, 0x2000); m.set(p.screen, 0x9123); m.set(p.color.map(v => v | (rnd() & 0xf0)), 0x4567);
    const f = findBitmapColors(m, 0x2000, true, all);
    expect(f.colors[0]).toMatchObject({ at: 0x4567, by: 'bytes', fits: true });
    expect(f.screens[0]).toMatchObject({ at: 0x9123, by: 'bytes', fits: true });
    // the screen is not offered as colour RAM, nor the colour RAM as a screen
    expect(f.colors.some(c => Math.abs(c.at - 0x9123) < 1000)).toBe(false);
    expect(f.screens.some(s => Math.abs(s.at - 0x4567) < 1000)).toBe(false);
    // the place after the bitmap, where a paint program's file has its screen, comes last: its bytes do not fit
    expect(f.screens.at(-1)).toMatchObject({ at: 0x3f40, by: 'koala', fits: false });
    // in a stretch of zeros the byte they start at is found too
    const z = memory(); z.set(p.bitmap, 0x2000); z.set(p.screen, 0x7300); z.set(p.color, 0x7800);
    const g = findBitmapColors(z, 0x2000, true, all);
    expect(g.colors[0]).toMatchObject({ at: 0x7800, by: 'bytes' });
    expect(g.screens[0]).toMatchObject({ at: 0x7300, by: 'bytes' });
  });

  it('a paint program\'s order kept where the bitmap was moved: the colour RAM right after the screen', () => {
    const m = memory(), p = picture(3);
    m.set(p.bitmap, 0x2000); m.set(p.screen, 0xa000); m.set(p.color, 0xa3e8);
    const f = findBitmapColors(m, 0x2000, true, all);
    expect(f.colors[0]).toMatchObject({ at: 0xa3e8, by: 'beside', screen: 0xa000 });
    expect(f.screens[0]).toMatchObject({ at: 0xa000, by: 'beside' });
    // Advanced Art Studio's: the background, 14 unused bytes of zeros, then colour RAM
    const o = memory(); o.set(p.bitmap, 0x2000); o.set(p.screen, 0xa000); o.fill(0, 0xa3e8, 0xa3f8); o.set(p.color, 0xa3f8);
    expect(findBitmapColors(o, 0x2000, true, all).colors[0]).toMatchObject({ at: 0xa3f8, by: 'beside', screen: 0xa000 });
  });

  it('a bitmap where every cell shows colour RAM cannot tell: the colours are found by their bytes alone, or after the screen', () => {
    const p = picture(4, true, true);
    const m = memory(); m.set(p.bitmap, 0x2000); m.set(p.screen, 0x9123); m.set(p.color, 0x4567);
    const f = findBitmapColors(m, 0x2000, true, all);
    expect(f.screens[0]).toMatchObject({ at: 0x9123, by: 'bytes' });
    // (nothing in the high nibbles, going on over cells: somewhere in the table, not its first byte for sure)
    expect(f.colors).toHaveLength(1);
    expect(Math.abs(f.colors[0].at - 0x4567)).toBeLessThan(100);
    expect(f.colors[0]).toMatchObject({ by: 'bytes', fit: 0 });
    // with anything in the high nibbles the bytes alone do not say
    const rnd = random(5), d = memory(); d.set(p.bitmap, 0x2000); d.set(p.screen, 0x9123); d.set(p.color.map(v => v | (rnd() & 0xf0)), 0x4567);
    expect(findBitmapColors(d, 0x2000, true, all).colors).toEqual([]);
    // but right after the screen they are taken
    const b = memory(); b.set(p.bitmap, 0x2000); b.set(p.screen, 0xa000); b.set(p.color.map(v => v | (rnd() & 0xf0)), 0xa3e8);
    expect(findBitmapColors(b, 0x2000, true, all).colors[0]).toMatchObject({ at: 0xa3e8, by: 'beside', fits: false });
  });

  it('a table the program copies to $d800 comes before places found by their bytes, the one with the most colours first', () => {
    const m = memory(), p = picture(6);
    m.set(p.bitmap, 0x2000); m.set(p.color, 0x4567); m.set(p.color.subarray(0, 80), 0xb000);
    const f = findColorRams(m, 0x2000, all, { copies: [0xb000, 0x4567, 0xc000] });
    expect(f.map(c => [c.at, c.by, c.fits])).toEqual([[0x4567, 'copy', true], [0xb000, 'copy', false]]);
    // a table that does not fit still comes first: the program copies it there, which says more than its bytes
    const g = findColorRams(m, 0x2000, all, { copies: [0xb000] });
    expect(g.map(c => [c.at, c.by, c.fits])).toEqual([[0xb000, 'copy', false], [0x4567, 'bytes', true]]);
  });

  it('a hires bitmap: its screen after it (Art Studio), before it (Doodle!), one the analysis knows, or found by its bytes; no colour RAM', () => {
    const p = picture(8, false);
    const a = memory(); a.set(p.bitmap, 0x2000); a.set(p.screen, 0x3f40);
    const f = findBitmapColors(a, 0x2000, false, all);
    expect(f.colors).toEqual([]);
    expect(f.screens.map(s => [s.at, s.by, s.fits])).toEqual([[0x3f40, 'art', true], [0x1c00, 'doodle', false]]);
    const d = memory(); d.set(p.bitmap, 0x6000); d.set(p.screen, 0x5c00);
    expect(findScreens(d, 0x6000, false, all).map(s => [s.at, s.by, s.fits])).toEqual([[0x5c00, 'doodle', true], [0x7f40, 'art', false]]);
    const v = memory(); v.set(p.bitmap, 0x6000); v.set(p.screen, 0x4400);
    expect(findScreens(v, 0x6000, false, all, { screens: [0x0400, 0x4400] })[0]).toMatchObject({ at: 0x4400, by: 'vic', fits: true });
    const b = memory(); b.set(p.bitmap, 0x2000); b.set(p.screen, 0x9123);
    expect(findScreens(b, 0x2000, false, all)[0]).toMatchObject({ at: 0x9123, by: 'bytes' });
  });

  it('a logo: only its character rows count, and its tables have only those rows', () => {
    // rows 8-13 of the picture, the rest of the bitmap empty; the tables are 240 bytes each, with other bytes around
    const p = picture(10), m = memory(), from = 8 * 40, to = 14 * 40;
    m.fill(0, 0x2000, 0x2000 + 8000); m.set(p.bitmap.subarray(from * 8, to * 8), 0x2000 + from * 8);
    m.set(p.screen.subarray(from, to), 0x9123); m.set(p.color.subarray(from, to), 0x4567);
    const f = findBitmapColors(m, 0x2000, true, all);
    // the address is where cell 0 would be, as $d800 is to colour RAM: 8 rows before the table
    expect(f.colors.map(c => [c.at, c.by])).toEqual([[0x4567 - from, 'bytes']]);
    expect(f.screens[0]).toMatchObject({ at: 0x9123 - from, by: 'bytes' });
    // bytes loaded for those rows are enough: nothing before or after the table
    const l = findBitmapColors(m, 0x2000, true, a => (a >= 0x2000 && a < 0x4000) || (a >= 0x4567 && a < 0x4567 + 240) || (a >= 0x9123 && a < 0x9123 + 240));
    expect(l.colors.map(c => c.at)).toEqual([0x4567 - from]);
    expect(l.screens[0].at).toBe(0x9123 - from);
    // a fill that ends where the logo's rows are has no tie to its cells (the whole screen's cells would say it had)
    const z = memory(); z.fill(0, 0x2000, 0x2000 + 8000); z.set(p.bitmap.subarray(from * 8, to * 8), 0x2000 + from * 8);
    z.fill(0xff, 0x7000, 0x7000 + 14 * 40);
    expect(findBitmapColors(z, 0x2000, true, all)).toMatchObject({ colors: [], screens: [{ at: 0x3f40, fits: false }] });
  });

  it('only loaded bytes are looked at, and memory with no picture gives nothing found by its bytes', () => {
    const m = memory(), p = picture(9);
    m.set(p.bitmap, 0x2000); m.set(p.screen, 0x9123); m.set(p.color, 0x4567);
    const f = findBitmapColors(m, 0x2000, true, a => a < 0x4000 || a >= 0x9000);
    expect(f.colors).toEqual([]);
    expect(f.screens[0]).toMatchObject({ at: 0x9123 });
    // other bytes taken for a bitmap: no colours, and for a screen only the place after it, which does not fit
    const n = findBitmapColors(m, 0xa000, true, all);
    expect(n.colors).toEqual([]);
    expect(n.screens.map(s => [s.at, s.fits])).toEqual([[0xbf40, false]]);
  });
});
