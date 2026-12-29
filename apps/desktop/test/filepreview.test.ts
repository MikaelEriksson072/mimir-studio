/* The small picture of the file manager (spec 13.5u): which rows are pictures, what is read, how large it is shown. (What
 * the browser decodes, a PNG or a JPEG, is in e2e/files-preview.spec.ts.) */
import { describe, expect, it } from 'vitest';
import { CONV_FORMAT_LIST, CONV_FORMATS, convertChars, convertPicture, convertSprites, convFile, convRgba, matRgba, writeGfxPic, type Rgba } from '@mimir/core';
import type { FmEntry } from '../shared/ipc';
import { c64Preview, filePreview, PREVIEW_MAX, PREVIEW_MAX_FTP, previewBy, previewSize, previewTooLarge } from '../src/lib/filepreview';

const file = (name: string, size: number | null = 5000, more: Partial<FmEntry> = {}): FmEntry => ({ id: name, name, kind: 'file', size, modified: 1, ...more });
const c64 = (name: string, size: number, load: number, more: Partial<FmEntry> = {}): FmEntry => ({ id: `0:${name}`, name, kind: 'c64', type: 'PRG', size, load, modified: null, readable: true, ...more });
const img: Rgba = { width: 160, height: 100, data: new Uint8ClampedArray(160 * 100 * 4).map((_, i) => { const x = (i >> 2) % 160, y = Math.floor((i >> 2) / 160); return [(x * 7) & 255, (y * 5 + x) & 255, ((x ^ y) * 3) & 255, 255][i & 3]; }) };

describe('the picture under the cursor in the file manager', () => {
  it('knows a picture by its name: this computer\'s, a C64 paint program\'s, Mimir\'s own', () => {
    expect(['a.png', 'B.JPG', 'c.webp', 'd.svg', 'e.iff', 'f.tif', 'g.kla', 'H.KOA', 'i.ocp', 'j.art', 'k.dd', 'l.fli', 'm.gun', 'n.fp2', 'o.drl', 'p.mchr', 'q.mspr'].map(n => previewBy(file(n)))).toEqual(Array(17).fill('name'));
    expect(['a.prg', 'b.sid', 'c.asm', 'd.txt', 'png', 'e.png.zip', 'f'].map(n => previewBy(file(n)))).toEqual(Array(7).fill(null));
  });
  it('and by the length of a paint program\'s file, in a disk image with where it loads', () => {
    expect([previewBy(file('pic.prg', 10003)), previewBy(file('noname', 17409)), previewBy(file('pic.prg', 10002))]).toEqual(['size', 'size', null]);
    expect([previewBy(c64('PIC A', 10003, 0x6000)), previewBy(c64('LOGO.KLA', 12, 0x0801)), previewBy(c64('GAME', 10003, 0x0801)), previewBy(c64('PIC A', 10003, 0x6000, { type: 'SEQ' }))]).toEqual(['size', 'name', null, null]);
  });
  it('leaves folders, disk images, empty files and those that cannot be read alone', () => {
    expect([file('pics.png', null, { kind: 'dir' }), file('x.d64', 174848, { holds: 'd64' }), file('empty.png', 0), c64('SUB', 10003, 0x6000, { sub: '1:00' }), c64('PIC', 10003, 0x6000, { readable: false })].map(previewBy)).toEqual(Array(5).fill(null));
  });
  it('reads less over the network than of this computer\'s', () => {
    expect(previewTooLarge({ size: PREVIEW_MAX }, 'pc')).toBeNull();
    expect(previewTooLarge({ size: PREVIEW_MAX + 1 }, 'pc')).toBe('more than 16 MB');
    expect(previewTooLarge({ size: PREVIEW_MAX_FTP }, 'ult')).toBeNull();
    expect(previewTooLarge({ size: PREVIEW_MAX_FTP + 1 }, 'ult')).toMatch(/^more than 1 MB, too much to fetch/);
  });

  it('shows every format Convert picture writes as a C64 shows it, under its name or another', () => {
    for (const format of CONV_FORMAT_LIST) {
      const p = convertPicture(img, { format }).picture, bytes = convFile(p, format), want = [...convRgba(p).data];
      for (const name of [`x.${CONV_FORMATS[format].ext}`, 'PIC A']) {
        const got = c64Preview(name, bytes);
        if (!got || 'problem' in got) throw new Error(`${format} as ${name}: ${got?.problem ?? 'nothing'}`);
        expect([got.img.width, got.img.height, got.c64, got.what.startsWith(CONV_FORMATS[format].label)]).toEqual([320, 200, true, true]);
        expect([...got.img.data].every((v, i) => v === want[i]), `${format} as ${name}`).toBe(true);
      }
    }
  }, 60_000);
  it('shows Mimir\'s own of characters and sprites whole', () => {
    const mat = convertSprites(img, { cols: 3, rows: 2, hires: 1, multi: 1, fit: 'stretch' }).mat, got = c64Preview('s.mspr', writeGfxPic({ kind: 'sprites', mat }));
    expect(got).toMatchObject({ c64: true, what: '3 × 2 sprites in 2 layers, hires over multicolour', img: { width: 72, height: 42 } });
    expect([...(got as { img: Rgba }).img.data]).toEqual([...matRgba(mat).data]);
    const { pic } = convertChars(img, { mode: 'multi', cols: 20, rows: 12, fit: 'stretch' });
    expect(c64Preview('c.mchr', writeGfxPic({ kind: 'chars', pic }))).toMatchObject({ img: { width: 160, height: 96 } });
  });
  it('says why a file with a picture\'s name is not shown, and nothing of one that only has the length of one', async () => {
    expect(await filePreview('x.kla', new Uint8Array(100), 'name')).toEqual({ problem: expect.stringContaining('too short') });
    expect(await filePreview('x.mchr', new Uint8Array(100), 'name')).toEqual({ problem: expect.any(String) });
    expect(await filePreview('x.prg', new Uint8Array(10003), 'size')).toBeNull();
    // (a PNG's name, but not what the listing went by: a program in a disk image)
    expect(await filePreview('X.PNG', new Uint8Array(10003), 'size')).toBeNull();
  });
  it('shows a picture the core reads itself, with its size', async () => {
    const ppm = Uint8Array.from([...new TextEncoder().encode('P6\n4 2\n255\n'), ...Array.from({ length: 24 }, (_, i) => i * 10)]);
    expect(await filePreview('flag.ppm', ppm, 'name')).toMatchObject({ what: '4 × 2 pixels', c64: false, img: { width: 4, height: 2 } });
  });

  it('is shown in whole pixels of the display when there is room, never more than three times its size, else made smaller in its shape', () => {
    const room = { w: 256, h: 192 };
    expect(previewSize(320, 200, room, 1.5)).toEqual({ w: 320, h: 200, sharp: true });
    expect(previewSize(320, 200, room, 1)).toEqual({ w: 256, h: 160, sharp: false });
    expect(previewSize(72, 42, room, 1)).toEqual({ w: 216, h: 126, sharp: true });
    expect(previewSize(16, 16, room, 2)).toEqual({ w: 96, h: 96, sharp: true });
    expect(previewSize(4000, 3000, room, 2)).toEqual({ w: 512, h: 384, sharp: false });
    expect(previewSize(10, 5000, room, 1)).toEqual({ w: 1, h: 192, sharp: false });
  });
});
