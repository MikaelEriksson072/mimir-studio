/* A picture taken of the C64 screen (spec 10.3): the screen's pixels made a hires or a multicolour bitmap, the same
 * picture pixel for pixel when its cells have no more colours than a bitmap cell, the pixels that differ counted when
 * they have; and the picture saved as a paint program's file and as source. */
import { describe, expect, it } from 'vitest';
import { picture, readPicture, shotBorder, shotHires, shotMulticolor, shotPictures, shotSource, writePicture, type C64Picture, type ScreenShot } from '../src';

const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i) & 255);

/** a picture's 320 × 200 pixels as the VIC draws a bitmap in its mode */
function draw(p: C64Picture): Uint8Array {
  const px = new Uint8Array(320 * 200);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) {
    const cell = (y >> 3) * 40 + (x >> 3), g = p.bitmap[(y >> 3) * 320 + (x >> 3) * 8 + (y & 7)], s = p.screen[cell];
    if (p.mc) {
      const pair = (g >> (6 - (x & 6))) & 3;
      px[y * 320 + x] = [p.bg, s >> 4, s & 15, p.color[cell] & 15][pair];
    } else px[y * 320 + x] = (g >> (7 - (x & 7))) & 1 ? s >> 4 : s & 15;
  }
  return px;
}

/** the pixels in a screen as the C64 screen shows them: 384 × 272, the border round them */
function shot(px: Uint8Array, border = 14, at = { x: 32, y: 35 }): ScreenShot {
  const s = { width: 384, height: 272, pixels: new Uint8Array(384 * 272).fill(border), ...at };
  for (let y = 0; y < 200; y++) s.pixels.set(px.subarray(y * 320, y * 320 + 320), (at.y + y) * 384 + at.x);
  return s;
}

const mcPic = () => picture({ mc: true, bitmap: bytes(8000, i => i * 7 + (i >> 5)), screen: bytes(1000, i => i * 13), color: bytes(1000, i => i * 3), bg: 6 });
const hiPic = () => picture({ mc: false, bitmap: bytes(8000, i => i * 3 + (i >> 4)), screen: bytes(1000, i => i * 5 + 1), bg: 0 });

describe('a picture of the C64 screen', () => {
  it('makes a hires bitmap of a hires picture, the same pixel for pixel', () => {
    const px = draw(hiPic()), r = shotHires(shot(px));
    expect(r.off).toBe(0);
    expect(r.pic.mc).toBe(false);
    expect(draw(r.pic)).toEqual(px);
    // the border is Art Studio's
    expect(r.pic.bg).toBe(14);
  });

  it('makes a multicolour bitmap of a multicolour picture, the same pixel for pixel, its background found', () => {
    const px = draw(mcPic()), r = shotMulticolor(shot(px));
    expect(r.off).toBe(0);
    expect(r.pic.mc).toBe(true);
    expect(r.pic.bg).toBe(6);
    expect(draw(r.pic)).toEqual(px);
  });

  it('picks the kind that keeps more of the screen', () => {
    const mc = shotPictures(shot(draw(mcPic())));
    expect(mc.best).toBe('mc');
    expect(mc.mc.off).toBe(0);
    expect(mc.hires.off).toBeGreaterThan(0);
    const hi = shotPictures(shot(draw(hiPic())));
    expect(hi.best).toBe('hires');
    expect(hi.mc.off).toBeGreaterThan(0);
    // a screen of one colour is both: hires
    expect(shotPictures(shot(new Uint8Array(64000).fill(6))).best).toBe('hires');
  });

  it('counts the pixels a cell has more colours for than a bitmap cell', () => {
    const px = draw(hiPic());
    // a third colour in cell 0 and in cell 41, a pixel each: the rest of each cell as it was
    const third = (cell: number) => { const s = hiPic().screen[cell]; return [...Array(16).keys()].find(c => c !== s >> 4 && c !== (s & 15))!; };
    px[3] = third(0);
    px[8 * 320 + 9] = third(41);
    const r = shotHires(shot(px)), back = draw(r.pic);
    expect(r.off).toBe(2);
    expect(back.reduce((n, c, i) => n + (c !== px[i] ? 1 : 0), 0)).toBe(2);
    // a fifth colour in a multicolour cell that has four (a double-wide pixel of it)
    const mpx = draw(mcPic()), colours = (cell: number) => new Set(Array.from({ length: 64 }, (_, i) => mpx[((cell / 40 | 0) * 8 + (i >> 3)) * 320 + (cell % 40) * 8 + (i & 7)]));
    const cell = [...Array(1000).keys()].find(c => colours(c).size === 4)!, at = ((cell / 40 | 0) * 8) * 320 + (cell % 40) * 8;
    mpx[at] = mpx[at + 1] = [...Array(16).keys()].find(c => !colours(cell).has(c))!;
    const m = shotMulticolor(shot(mpx));
    expect(m.off).toBe(2);
    expect(m.pic.bg).toBe(6);
  });

  it('takes the 40 × 25 characters where they are in the screen, and the border round them', () => {
    const px = draw(hiPic()), s = shot(px, 2, { x: 32, y: 36 });
    expect(shotBorder(s)).toBe(2);
    expect(draw(shotHires(s).pic)).toEqual(px);
  });

  it('is saved as a paint program keeps it, and read back the same', () => {
    const { mc, hires } = shotPictures(shot(draw(mcPic())));
    for (const f of ['koala', 'ocp'] as const) expect(draw(readPicture(f, writePicture(f, mc.pic)) as C64Picture)).toEqual(draw(mc.pic));
    for (const f of ['art', 'doodle'] as const) expect(draw(readPicture(f, writePicture(f, hires.pic)) as C64Picture)).toEqual(draw(hires.pic));
  });

  it('writes Kick Assembler source with the bitmap, the screen and the colours under their labels', () => {
    const mc = shotMulticolor(shot(draw(mcPic()))).pic, src = shotSource('shot', mc);
    for (const l of ['shot:', 'shot_screen:', 'shot_colors:', 'shot_background:']) expect(src).toContain(`\n${l}\n`);
    expect(src).toContain('$2000-$3f3f, 8000 bytes (a bitmap)');
    const screen = src.split('shot_screen:\n')[1].split('\n').slice(0, 25);
    expect(screen.every(l => l.startsWith('        .byte ') && l.split(',').length === 40)).toBe(true);
    expect(screen[0]).toBe(`        .byte ${[...mc.screen.subarray(0, 40)].map(v => `$${v.toString(16).padStart(2, '0')}`).join(',')}`);
    const hi = shotSource('pic', shotHires(shot(draw(hiPic()))).pic);
    expect(hi).toContain('\npic_border:\n');
    expect(hi).not.toContain('pic_colors');
  });
});
