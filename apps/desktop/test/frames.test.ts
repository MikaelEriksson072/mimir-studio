/* The frames of a block of graphics the Inspector's player plays in an Assembler project (lib/frames.ts, spec 10.7):
 * sprites a frame each, chars a tile each, a bitmap's colour steps, screens with the character set and colour RAM. */
import { describe, expect, it } from 'vitest';
import { blockFrames, inputNumber, MAX_FRAMES, outputLength } from '../src/lib/frames';

const COLORS = { bg: 6, fg: 1, mc1: 14, mc2: 7 };
const at = (f: { w: number; px: Uint8Array }, x: number, y: number) => f.px[y * f.w + x];

describe('the frames of a block of graphics', () => {
  it('makes a frame of each sprite, the last without its 64th byte too, hires or multicolour', () => {
    const b = new Uint8Array(3 * 64 - 1);
    b[0] = 0x80; // sprite 0: its first pixel
    b[64 + 3 * 20 + 2] = 0x01; // sprite 1: its last pixel
    b[128] = 0b01_10_11_00; // sprite 2: bit pairs 01, 10, 11, 00
    const hi = blockFrames('sprite', b, { mc: false, colors: COLORS });
    expect(hi.map(f => [f.w, f.h])).toEqual([[24, 21], [24, 21], [24, 21]]);
    expect([at(hi[0], 0, 0), at(hi[0], 1, 0), at(hi[1], 23, 20), at(hi[1], 0, 0)]).toEqual([1, 6, 1, 6]);
    // multicolour: a pair two pixels wide, 01 mc1, 10 mc2, 11 fg
    const mc = blockFrames('sprite', b, { mc: true, colors: COLORS })[2];
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(x => at(mc, x, 0))).toEqual([14, 14, 7, 7, 1, 1, 6, 6]);
  });

  it('makes no more frames than the script\'s count says, and none of a part of one', () => {
    expect(blockFrames('sprite', new Uint8Array(4 * 64), { mc: false, colors: COLORS, limit: 2 })).toHaveLength(2);
    expect(blockFrames('sprite', new Uint8Array(62), { mc: false, colors: COLORS })).toHaveLength(0);
    expect(blockFrames('char', new Uint8Array(300 * 8), { mc: false, colors: COLORS })).toHaveLength(MAX_FRAMES);
  });

  it('makes a frame of each tile of chars, its chars row by row', () => {
    // 4 chars as 2 frames of 2 × 1: the second frame's right char has its top row set
    const b = new Uint8Array(4 * 8);
    b[3 * 8] = 0xff;
    const f = blockFrames('char', b, { mc: false, colors: COLORS, tile: { cols: 2, rows: 1 } });
    expect(f.map(x => [x.w, x.h])).toEqual([[16, 8], [16, 8]]);
    expect([at(f[1], 7, 0), at(f[1], 8, 0), at(f[1], 15, 0), at(f[1], 8, 1), at(f[0], 8, 0)]).toEqual([6, 1, 1, 6, 6]);
    // 2 × 2: the third char is the first of the second row
    const g = blockFrames('char', b.map((_, i) => (i === 2 * 8 ? 0x80 : 0)), { mc: false, colors: COLORS, tile: { cols: 2, rows: 2 } });
    expect(g).toHaveLength(1);
    expect([g[0].w, g[0].h, at(g[0], 0, 8), at(g[0], 0, 0)]).toEqual([16, 16, 1, 6]);
  });

  it('draws each char in its colour: a tile of colours for each frame, or one for all; multicolour 8 and more', () => {
    // 2 frames of 2 × 1 chars, all set
    const b = new Uint8Array(4 * 8).fill(0xff);
    const each = blockFrames('char', b, { mc: false, colors: COLORS, tile: { cols: 2, rows: 1 }, colorram: [2, 5, 7, 3] });
    expect([at(each[0], 0, 0), at(each[0], 8, 0), at(each[1], 0, 0), at(each[1], 15, 7)]).toEqual([2, 5, 7, 3]);
    // a tile for all the frames
    const all = blockFrames('char', b, { mc: false, colors: COLORS, tile: { cols: 2, rows: 1 }, colorram: [2, 5] });
    expect([at(all[0], 0, 0), at(all[1], 8, 0)]).toEqual([2, 5]);
    // fewer than a tile: the block's colours
    expect(at(blockFrames('char', b, { mc: false, colors: COLORS, tile: { cols: 2, rows: 1 }, colorram: [2] })[0], 0, 0)).toBe(1);
    // multicolour: 8 and more is a multicolour char (11 in the colour's low three bits), less a hires one
    const pairs = new Uint8Array(2 * 8).fill(0b00011011);
    const mc = blockFrames('char', pairs, { mc: true, colors: COLORS, tile: { cols: 2, rows: 1 }, colorram: [8 + 5, 2] })[0];
    expect([0, 2, 4, 6].map(x => at(mc, x, 0))).toEqual([6, 14, 7, 5]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(x => at(mc, 8 + x, 0))).toEqual([6, 6, 6, 2, 2, 6, 2, 2]);
  });

  it('makes a frame of a bitmap for each step of its colour cycle, else one', () => {
    const b = new Uint8Array(8000);
    b[0] = 0b00_01_10_11; // the first cell's first row: pairs 00, 01, 10, 11
    const cycle = [0, 0x6e, 3, 3, 0x06, 14, 14, 0x30, 6, 6, 0xe3, 0];
    const f = blockFrames('bitmap', b, { mc: true, colors: COLORS, cycle });
    expect(f).toHaveLength(4);
    // step 0: $d021 0, 01 the screen's high nibble 6, 10 its low nibble 14, 11 colour RAM 3
    expect([0, 2, 4, 6].map(x => at(f[0], x, 0))).toEqual([0, 6, 14, 3]);
    expect([0, 2, 4, 6].map(x => at(f[3], x, 0))).toEqual([6, 14, 3, 0]);
    // hires with the cycle: the screen's byte alone (1 high nibble, 0 low)
    const h = blockFrames('bitmap', b.map((_, i) => (i === 0 ? 0x80 : 0)), { mc: false, colors: COLORS, cycle });
    expect([at(h[0], 0, 0), at(h[0], 1, 0)]).toEqual([6, 14]);
    expect(blockFrames('bitmap', b, { mc: true, colors: COLORS })).toHaveLength(1);
    expect(blockFrames('bitmap', b.subarray(0, 7999), { mc: true, colors: COLORS })).toHaveLength(0);
  });

  it('draws each screen with the character set, in its colour RAM\'s colours when it has them', () => {
    const font = new Uint8Array(0x800);
    font.fill(0xff, 8, 16); // char 1: all set
    const b = new Uint8Array(2000);
    b[0] = 1; b[1000 + 39] = 1;
    const ram = new Uint8Array(1000).fill(5);
    ram[0] = 2;
    const f = blockFrames('screen', b, { mc: false, colors: { bg: 6, fg: 14, mc1: 0, mc2: 0 }, font, colorram: ram });
    expect(f.map(x => [x.w, x.h])).toEqual([[320, 200], [320, 200]]);
    expect([at(f[0], 0, 0), at(f[0], 7, 7), at(f[0], 8, 0), at(f[1], 312, 0), at(f[1], 0, 0)]).toEqual([2, 2, 6, 5, 6]);
    // without colour RAM: the colours given
    expect(at(blockFrames('screen', b, { mc: false, colors: { bg: 6, fg: 14, mc1: 0, mc2: 0 }, font })[0], 0, 0)).toBe(14);
    // a colour RAM for each frame: the second frame in its own
    const two = new Uint8Array(2000).fill(5);
    two[1000 + 39] = 7;
    const g = blockFrames('screen', b, { mc: false, colors: { bg: 6, fg: 14, mc1: 0, mc2: 0 }, font, colorram: two });
    expect([at(g[0], 0, 0), at(g[1], 312, 0)]).toEqual([5, 7]);
    // no character set yet: nothing drawn
    expect(blockFrames('screen', b, { mc: false, colors: COLORS })).toHaveLength(0);
  });

  it('counts the bytes an output of a script block writes: those its lines write one after another', () => {
    const written = new Uint8Array(0x10000), lines = new Uint16Array(0x10000), fileOf = new Uint16Array(0x10000);
    // main.asm lines 20 to 29 write $4000-$4009, line 31 (after the block) $400a, other.asm $5000
    for (let i = 0; i < 10; i++) { written[0x4000 + i] = 1; lines[0x4000 + i] = 20 + i; fileOf[0x4000 + i] = 1; }
    written[0x400a] = 1; lines[0x400a] = 31; fileOf[0x400a] = 1;
    written[0x5000] = 1; lines[0x5000] = 22; fileOf[0x5000] = 2;
    const c = { files: ['main.asm', 'other.asm'], fileOf, asm: { written, lines } };
    expect(outputLength(c, 'main.asm', 0x4000, 10, 30)).toBe(10);
    expect(outputLength(c, 'main.asm', 0x4004, 10, 30, 3)).toBe(3);
    expect(outputLength(c, 'main.asm', 0x4000, 22, 30)).toBe(0);
    expect(outputLength(c, 'other.asm', 0x5000, 10, 30)).toBe(1);
    expect(outputLength(c, 'main.asm', 0x5000, 10, 30)).toBe(0);
  });

  it('reads an input\'s number as the script reads it', () => {
    expect(['2', ' $0c ', '%101', '-3', 'x', '', '1.5'].map(inputNumber)).toEqual([2, 12, 5, -3, null, null, null]);
    expect(inputNumber(undefined)).toBe(null);
  });
});
