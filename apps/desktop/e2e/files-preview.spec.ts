/* A picture clicked once in the file manager is shown small in a corner of its side (spec 13.5u): the user: "I fil
 * hanteraren, om användaren klickar en gång på ett känt bild format. Visa då en liten förhandsvisning på bilden." This
 * computer's pictures, a C64's (in a disk image and on the C64 Ultimate too) and Mimir's own; no row moves for it, so
 * a double click still opens the picture; the keys take it along. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { C64_RGB, convertPicture, convertSprites, convFile, writeGfxPic, type Rgba } from '@mimir/core';
import { expect, test } from './fixtures';
import { waitForListing } from './helpers';
import { containerAdd, containerNew } from '../../../packages/core/src/c64/container';
import { fakeFtp, type FakeFtp } from '../../../packages/core/test/helpers/fake-ftp';
import { fakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const win = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const side = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('region', { name: `${which} side` });
const files = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('listbox', { name: `${which} side files` });
const row = (list: Locator, name: string) => list.getByRole('option', { name, exact: true });
const preview = (page: Page, name: string) => win(page).getByRole('figure', { name: `Preview of ${name}`, exact: true });
const previews = (page: Page) => win(page).getByRole('figure');

async function goTo(page: Page, which: 'Left' | 'Right', path: string): Promise<void> {
  await side(page, which).getByRole('button', { name: 'Go to a path' }).click();
  const ask = win(page).getByRole('dialog', { name: 'Go to a folder' });
  await ask.getByRole('textbox').fill(path);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(ask).toBeHidden();
}

/** eight bars of the C64's first eight colours: a picture that comes through every step with its colours */
const bars = (w: number, h: number): Rgba => ({ width: w, height: h, data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => ((i & 3) === 3 ? 255 : C64_RGB[Math.floor(((i >> 2) % w) * 8 / w)][i & 3])) });
function png({ width: w, height: h, data }: Rgba): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) raw[y * (w * 3 + 1) + 1 + x * 3 + k] = data[(y * w + x) * 4 + k];
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(body.length, 0); head.write(type, 4, 'latin1');
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** the C64 colours at the middle of eight equal parts of the picture shown, left to right (-1: not one of them) */
const barsShown = async (page: Page, name: string): Promise<number[]> => {
  const px = await preview(page, name).locator('canvas').evaluate((cv: HTMLCanvasElement) => Array.from({ length: 8 }, (_, k) => Array.from(cv.getContext('2d')!.getImageData(Math.floor((k + 0.5) * cv.width / 8), cv.height >> 1, 1, 1).data)));
  return px.map(p => C64_RGB.findIndex(c => c.every((v, k) => Math.abs(v - p[k]) < 3)));
};
const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];
const KOALA = convFile(convertPicture(bars(320, 200), { format: 'koala', dither: 'none' }).picture, 'koala');
const FLI = convFile(convertPicture(bars(320, 200), { format: 'fli', dither: 'none' }).picture, 'fli');

let ftp: FakeFtp;
test.beforeAll(async () => { ftp = await fakeFtp(); process.env.MIMIR_ULTIMATE_FTP_PORT = String(ftp.port); });
test.afterAll(async () => { delete process.env.MIMIR_ULTIMATE_FTP_PORT; await ftp.close(); });

test('a picture clicked once in the file manager is shown small in a corner of its side, and a double click still opens it', async ({ page, workDir }) => {
  const at = join(workDir, 'pics');
  mkdirSync(at);
  writeFileSync(join(at, 'bars.png'), png(bars(640, 400)));
  writeFileSync(join(at, 'broken.png'), Buffer.from('no picture at all'));
  writeFileSync(join(at, 'bars.kla'), KOALA);
  writeFileSync(join(at, 'bars.fli'), FLI);
  writeFileSync(join(at, 'hidden.prg'), KOALA);
  writeFileSync(join(at, 'other.prg'), new Uint8Array(KOALA.length));
  writeFileSync(join(at, 'mat.mspr'), writeGfxPic({ kind: 'sprites', mat: convertSprites(bars(96, 42), { cols: 4, rows: 2, hires: 0, multi: 1, fit: 'stretch' }).mat }));
  for (let i = 0; i < 60; i++) writeFileSync(join(at, `z${String(i).padStart(2, '0')}.txt`), 'text');
  writeFileSync(join(at, 'zz-last.png'), png(bars(64, 32)));
  let disk = containerNew('d64', 'PICTURES', 'PC');
  disk = containerAdd(disk, 'd64', [{ name: 'BARS', type: 'PRG', data: KOALA }, { name: 'GAME', type: 'PRG', data: Uint8Array.from([1, 8, 0, 0, 0]) }]).bytes;
  writeFileSync(join(at, 'pics.d64'), disk);
  await waitForListing(page);
  await page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true }).click();
  await goTo(page, 'Left', at);
  await goTo(page, 'Right', at);
  const left = files(page, 'Left'), right = files(page, 'Right');

  await test.step('one click on a PNG: the picture, its name and its size, in the side clicked; the row is where it was', async () => {
    await expect(row(left, 'bars.png')).toBeVisible();
    await expect(previews(page)).toHaveCount(0);
    const before = await row(left, 'bars.png').boundingBox();
    await row(left, 'bars.png').locator('.fm-name').click();
    await expect(preview(page, 'bars.png')).toContainText('640 × 400 pixels');
    expect(await barsShown(page, 'bars.png')).toEqual(EIGHT);
    expect(await row(left, 'bars.png').boundingBox()).toEqual(before);
    await expect(side(page, 'Left').getByRole('figure')).toHaveCount(1);
    await expect(previews(page)).toHaveCount(1);
    const pic = (await preview(page, 'bars.png').locator('canvas').boundingBox())!;
    expect(pic.width / pic.height).toBeCloseTo(1.6, 1);
    expect(pic.width).toBeLessThanOrEqual(257);
    await shot(page, 'preview-1-png');
  });

  await test.step('C64 pictures as a C64 shows them, by name or by what they hold; a file that is none has nothing', async () => {
    await row(left, 'bars.kla').locator('.fm-name').click();
    await expect(preview(page, 'bars.kla')).toContainText('Koala Painter, Multicolour');
    expect(await barsShown(page, 'bars.kla')).toEqual(EIGHT);
    await shot(page, 'preview-2-koala');
    await row(left, 'bars.fli').locator('.fm-name').click();
    await expect(preview(page, 'bars.fli')).toContainText('FLI Designer');
    await row(left, 'hidden.prg').locator('.fm-name').click();
    await expect(preview(page, 'hidden.prg')).toContainText('Koala Painter');
    await expect(previews(page)).toHaveCount(1);
    await row(left, 'mat.mspr').locator('.fm-name').click();
    await expect(preview(page, 'mat.mspr')).toContainText('4 × 2 sprites');
    await row(left, 'other.prg').locator('.fm-name').click();
    await expect(previews(page)).toHaveCount(0);
  });

  await test.step('the arrow keys take it along; a file that is no picture in spite of its name says so', async () => {
    await row(left, 'bars.kla').locator('.fm-name').click();
    await expect(preview(page, 'bars.kla')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(preview(page, 'bars.png')).toBeVisible();
    await expect(previews(page)).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await expect(preview(page, 'broken.png')).toContainText('Not shown: it is not a picture Mimir reads');
    await expect(preview(page, 'broken.png').locator('canvas')).toHaveCount(0);
    await page.keyboard.press('Home');
    await expect(previews(page)).toHaveCount(0);
  });

  await test.step('a click on the picture puts it away, the list keeps the keyboard; the row pressed again shows it again', async () => {
    await row(left, 'bars.png').locator('.fm-name').click();
    await preview(page, 'bars.png').click();
    await expect(previews(page)).toHaveCount(0);
    await expect(left).toBeFocused();
    await expect(row(left, 'bars.png')).toHaveClass(/cur/);
    await row(left, 'bars.png').locator('.fm-name').click();
    await expect(preview(page, 'bars.png')).toBeVisible();
  });

  await test.step('a row at the foot of the list has it in the upper corner: the row is not covered', async () => {
    await page.keyboard.press('End');
    await expect(preview(page, 'zz-last.png')).toContainText('64 × 32 pixels');
    const clear = async () => { const r = (await row(left, 'zz-last.png').boundingBox())!, c = (await preview(page, 'zz-last.png').boundingBox())!; return c.y + c.height <= r.y; };
    await expect.poll(clear).toBe(true);
    await shot(page, 'preview-3-foot');
  });

  await test.step('in a disk image, on the other side: a program that is a picture', async () => {
    await row(right, 'pics.d64').dblclick();
    await expect(row(right, 'BARS')).toBeVisible();
    await expect(previews(page)).toHaveCount(0);
    await row(right, 'BARS').locator('.fm-name').click();
    await expect(side(page, 'Right').getByRole('figure', { name: 'Preview of BARS' })).toContainText('Koala Painter');
    expect(await barsShown(page, 'BARS')).toEqual(EIGHT);
    await expect(previews(page)).toHaveCount(1);
    await shot(page, 'preview-4-disk');
    await row(right, 'GAME').locator('.fm-name').click();
    await expect(previews(page)).toHaveCount(0);
  });

  await test.step('two clicks, the picture there after the first: Convert picture as before', async () => {
    await page.keyboard.press('Tab');
    await page.keyboard.press('Home');
    await row(left, 'bars.png').locator('.fm-name').click();
    await expect(preview(page, 'bars.png')).toBeVisible();
    await row(left, 'bars.png').locator('.fm-name').dblclick();
    await expect(win(page).getByRole('group', { name: 'Convert picture', exact: true })).toBeVisible();
    await expect(previews(page)).toHaveCount(0);
  });
});

test('a picture on the C64 Ultimate is shown too, but a large one is not fetched for it', async ({ page }) => {
  const fake = await fakeUltimate();
  ftp.files.clear(); ftp.dirs.clear();
  ftp.dirs.add('/Usb0');
  ftp.files.set('/Usb0/bars.kla', KOALA);
  ftp.files.set('/Usb0/photo.jpg', new Uint8Array(1024 * 1024 + 1));
  try {
    await waitForListing(page);
    await page.evaluate(host => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ ultimateHost: host }), `http://${fake.address}/`);
    await page.reload();
    await waitForListing(page);
    await page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true }).click();
    await goTo(page, 'Left', '/Usb0');
    await row(files(page, 'Left'), 'bars.kla').locator('.fm-name').click();
    await expect(preview(page, 'bars.kla')).toContainText('Koala Painter');
    expect(await barsShown(page, 'bars.kla')).toEqual(EIGHT);
    await row(files(page, 'Left'), 'photo.jpg').locator('.fm-name').click();
    await expect(preview(page, 'photo.jpg')).toContainText('Not shown: more than 1 MB');
    expect(ftp.log.filter(l => l.startsWith('RETR'))).toEqual(['RETR /Usb0/bars.kla']);
  } finally { await fake.close(); }
});
