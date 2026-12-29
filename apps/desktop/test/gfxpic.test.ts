/* A picture of characters or sprites of the library in the app (spec 10.6, Mimirs bildfiler): what is drawn of it and said of it,
 * what is at a place, the ordinary files it is exported as, and what the library and its Import know it again by. */
import { describe, expect, it } from 'vitest';
import { charRgba, charsetRgba, convertChars, convertSprites, gfxPicColors, libraryHash, matOwn, matRgba, matSprite, readLibraryFile, writeGfxPic, type CharOptions, type GfxPic, type LibraryItem, type Rgba, type SpriteOptions } from '@mimir/core';
import { picFiles, picImage, picOuts, picSpot, picViews } from '../src/lib/gfxpic';
import { itemCount, itemImage, itemWhat, LIB_COLORS, pictureFrames, sameInLibrary } from '../src/lib/library';
import { importFiles, importRun } from '../src/lib/library-import';
import { libraryImportSchema } from '../electron/main/schemas';
import type { LibraryAddRequest } from '../shared/ipc';

/** stripes of all colours across shapes: every cell has something else in it */
const img: Rgba = { width: 160, height: 100, data: new Uint8ClampedArray(160 * 100 * 4).map((_, i) => { const x = (i >> 2) % 160, y = Math.floor((i >> 2) / 160); return [(x * 7) & 255, (y * 5 + x) & 255, ((x ^ y) * 3) & 255, 255][i & 3]; }) };
const chars = (o: Partial<CharOptions> = {}): GfxPic => ({ kind: 'chars', pic: convertChars(img, { mode: 'multi', cols: 20, rows: 12, fit: 'stretch', ...o }).pic });
const sprites = (o: Partial<SpriteOptions> = {}): GfxPic => ({ kind: 'sprites', mat: convertSprites(img, { cols: 3, rows: 2, hires: 1, multi: 1, fit: 'stretch', ...o }).mat });
const item = (p: GfxPic, file: string): LibraryItem => { const bytes = writeGfxPic(p), r = readLibraryFile(p.kind, file, bytes); if ('problem' in r) throw new Error(r.problem); return { kind: p.kind, file, name: 'Cat', added: 1, hash: libraryHash(bytes), data: r.data, mc: r.mc, colors: gfxPicColors(p), pic: r.pic }; };
const rgba = (r: { rgba: Uint8ClampedArray }) => [...r.rgba], data = (r: Rgba) => [...r.data];

describe('a picture of characters or sprites', () => {
  it('is drawn whole in its own colours, whatever colours the library would draw a charset in; its charset and its layers alone', () => {
    const c = chars(), s = sprites();
    if (c.kind !== 'chars' || s.kind !== 'sprites') throw new Error();
    expect(rgba(itemImage(item(c, 'c.mchr'), 16, false, LIB_COLORS, 64))).toEqual(data(charRgba(c.pic)));
    expect(rgba(itemImage(item(c, 'c.mchr'), 16, false, LIB_COLORS, 64, 'set'))).toEqual(data(charsetRgba(c.pic)));
    expect(rgba(itemImage(item(s, 's.mspr'), 4, true, LIB_COLORS))).toEqual(data(matRgba(s.mat)));
    expect(rgba(picImage(s, 1))).toEqual(data(matRgba(s.mat, 'pepto', 1)));
    expect(rgba(picImage(s, 0))).not.toEqual(rgba(picImage(s, 1)));
    expect([picImage(s, 'all').width, picImage(s, 'all').height, pictureFrames(item(s, 's.mspr'))[0].length]).toEqual([72, 42, 72 * 42 * 4]);
    expect(picViews(c).map(v => v.view)).toEqual(['all', 'set']);
    expect(picViews(s).map(v => [v.view, v.label])).toEqual([['all', 'Picture'], [0, 'Layer 1'], [1, 'Layer 2']]);
    expect(picViews(sprites({ hires: 0 })).map(v => v.view)).toEqual(['all']);
  });
  it('says what it is', () => {
    const n = itemCount(item(chars(), 'c.mchr'));
    expect(itemWhat(item(chars(), 'c.mchr'))).toBe(`20 × 12 characters, multicolour, ${n} in the set`);
    expect(itemWhat(item(sprites(), 's.mspr'))).toBe('3 × 2 sprites in 2 layers, hires over multicolour');
    expect(itemWhat(item(sprites({ hires: 0, wide: true, tall: true }), 's.mspr'))).toBe('3 × 2 sprites, multicolour, twice as wide and as high');
    expect(itemWhat(item(sprites({ hires: 0, whole: true, tall: true }), 's.mspr'))).toBe('8 × 7 sprites, multicolour, twice as wide and as high, over the whole screen');
  });
  it('says what is where it is clicked: the character of the cell with its colour, the sprite that draws there', () => {
    for (const mode of ['hires', 'multi', 'ecm'] as const) {
      const p = chars({ mode });
      if (p.kind !== 'chars') throw new Error();
      const c = p.pic, mask = mode === 'ecm' ? 63 : 255, cell = 3 * 20 + 7, k = c.screen[cell] & mask;
      expect(picSpot(p, 'all', 7 * 8 + 3, 3 * 8 + 5)).toMatchObject({ at: k * 8, bytes: c.chars.subarray(k * 8, k * 8 + 8), title: expect.stringMatching(/^Row 4, column 8: char \$/) });
      expect(picSpot(p, 'set', (k % 32) * 8 + 1, Math.floor(k / 32) * 8)).toMatchObject({ at: k * 8 });
      // (past the last character of the set, and outside the picture)
      expect(picSpot(p, 'set', 31 * 8, 40 * 8)).toBeNull();
      for (const [x, y] of [[-1, 0], [160, 0], [0, 96]]) expect(picSpot(p, 'all', x, y)).toBeNull();
    }
    for (const o of [{}, { wide: true, tall: true }, { hires: 0, whole: true, tall: true }] as Partial<SpriteOptions>[]) {
      const p = sprites(o);
      if (p.kind !== 'sprites') throw new Error();
      // (the colour it says is the pixel's, where that is the sprite's own)
      const m = p.mat, all = picImage(p, 'all'), front = picImage(p, 0);
      let hires = 0;
      for (let y = 0; y < all.height; y += 5) for (let x = 0; x < all.width; x += 7) {
        const s = picSpot(p, 'all', x, y)!, n = s.at / 64, layer = Math.floor(n / (m.cols * m.rows));
        expect(s.bytes).toEqual(m.sprites.subarray(n * 64, n * 64 + 64));
        expect(picSpot(p, 0, x, y)!.at / 64).toBeLessThan(m.cols * m.rows);
        if (layer < m.hires) { hires++; const o4 = (y * all.width + x) * 4; expect([...all.rgba.subarray(o4, o4 + 3)]).toEqual([...front.rgba.subarray(o4, o4 + 3)]); }
      }
      if (m.hires) expect(hires).toBeGreaterThan(0);
      expect(picSpot(p, 'all', all.width, 0)).toBeNull();
    }
    const p = sprites({ hires: 0 });
    if (p.kind === 'sprites') expect(picSpot(p, 'all', 30, 25)).toMatchObject({ at: matSprite(p.mat, 0, 1, 1) * 64, color: expect.stringMatching(/, multicolour$/) });
    if (p.kind === 'sprites') expect(matOwn(p.mat, 4)).toBeLessThan(16);
  });
  it('is exported as Convert picture writes it, under one name; a layer that is shown alone too', () => {
    const c = chars(), s = sprites();
    if (c.kind !== 'chars' || s.kind !== 'sprites') throw new Error();
    expect(picOuts(c, 'all').map(o => o.value)).toEqual(['prg', 'kickass', '64tass', 'set']);
    const set = picFiles(c, 'set', 'all', 'Cat 1.5');
    expect(set.map(f => [f.name, f.bytes.length])).toEqual([['Cat 1.5.64c', c.pic.chars.length + 2], ['Cat 1.5.scr', 240], ['Cat 1.5.col', 240]]);
    expect([set[0].bytes.slice(2), set[1].bytes, set[2].bytes]).toEqual([c.pic.chars, c.pic.screen, c.pic.color]);
    expect(picOuts(s, 'all').map(o => o.value)).toEqual(['prg', 'kickass', '64tass', 'spr']);
    expect(picOuts(s, 1).at(-1)).toMatchObject({ value: 'layer', label: 'Layer 2 alone (.spr)' });
    expect(picFiles(s, 'spr', 1, 'Cat')).toEqual([{ name: 'Cat.spr', bytes: s.mat.sprites }]);
    expect(picFiles(s, 'layer', 1, 'Cat')).toEqual([{ name: 'Cat layer 2.spr', bytes: s.mat.sprites.slice(6 * 64) }]);
    for (const p of [c, s]) {
      expect([...picFiles(p, 'prg', 'all', 'Cat')[0].bytes.subarray(0, 2)]).toEqual([1, 8]);
      expect(new TextDecoder().decode(picFiles(p, 'kickass', 'all', 'Cat')[0].bytes)).toMatch(/^\/\/ Cat/);
      expect(picFiles(p, '64tass', 'all', 'Cat')[0].name).toBe('Cat.asm');
    }
  });
  it('is known again by all of its file: another with the same charset is another', async () => {
    const c = chars();
    if (c.kind !== 'chars') throw new Error();
    const other: GfxPic = { kind: 'chars', pic: { ...c.pic, color: c.pic.color.map(v => v ^ 1) } }, have = item(c, 'c.mchr');
    expect(sameInLibrary([have], 'chars', writeGfxPic(c))).toBe(have);
    for (const b of [writeGfxPic(other), c.pic.chars]) expect(sameInLibrary([have], 'chars', b)).toBeNull();
    const { files, problems } = importFiles([{ name: 'cat.mchr', bytes: writeGfxPic(c) }, { name: 'other.mchr', bytes: writeGfxPic(other) }, { name: 'again.bin', bytes: writeGfxPic(other) }, { name: 's.mspr', bytes: writeGfxPic(sprites()) }, { name: 'bad.mspr', bytes: new Uint8Array(64) }], null);
    expect(files.map(f => f.kinds)).toEqual([['chars'], ['chars'], ['chars'], ['sprites']]);
    expect(problems).toEqual([{ name: 'bad.mspr', problem: 'not a picture of characters or sprites as Mimir writes it' }]);
    const sent: LibraryAddRequest[] = [];
    const r = await importRun(files, [have], async items => { sent.push(...items); return { added: items.map(i => ({ kind: i.kind, file: i.stem })), failed: [], listing: { dir: '', exists: true, items: [], playlists: [] } }; });
    expect([r.same, r.added.map(a => a.file)]).toEqual([['cat.mchr', 'again.bin'], ['other', 's']]);
    // (all of the file goes in, and nothing but plain data is sent)
    expect(sent.map(s => s.bytes)).toEqual([writeGfxPic(other), writeGfxPic(sprites())]);
    expect(libraryImportSchema.safeParse({ items: sent }).success).toBe(true);
    expect(sent.every(s => !('pic' in s))).toBe(true);
  });
});
