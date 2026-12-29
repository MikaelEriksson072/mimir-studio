/* Convert picture in the file manager (spec 13.5w): a picture of this computer's right-clicked and converted to a C64
 * picture. A picture that is a C64 picture already (bars of the C64's colours) comes out the same, pixel for pixel,
 * and its Koala file holds it; the mode, the file's format, the dither and the colours are chosen while the picture
 * is shown; the file is written beside the picture, on the other side, and into a disk image; several pictures marked
 * are converted at once; Add to library puts them in the library, a FLI picture too; a picture the core decodes itself (a PPM) is read too.
 * A part of a picture is marked with the mouse, the keys and as numbers, and only that is converted. The user: "Låt användaren
 * markera en del av bilden som skall konverteras. Lägg också till convert till sprites/chars. Arbeta då efter sprites/chars
 * begränsningar. Sprites skall även arbeta efter tesen multiplex(sprite matta) och flera lager sprites för att uppnå flera
 * färger." Drawings of a sheet come out as sprites and as characters, pixel for pixel, in the files too. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { toast, waitForListing } from './helpers';
import { containerList, containerNew, containerRead } from '../../../packages/core/src/c64/container';
import { matOwn, readGfxPic } from '@mimir/core';
import { C64_RGB } from '../../../packages/core/src/c64/rgb-picture';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const titleButton = (page: Page) => page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true });
const win = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const side = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('region', { name: `${which} side` });
const files = (page: Page, which: 'Left' | 'Right') => win(page).getByRole('listbox', { name: `${which} side files` });
const names = (page: Page, which: 'Left' | 'Right') => files(page, which).getByRole('option').locator('.fm-name');
const command = (page: Page, name: string | RegExp) => win(page).getByRole('toolbar', { name: 'File commands' }).getByRole('button', { name });
const prompt = (page: Page, name: string | RegExp) => win(page).getByRole('dialog', { name });
const row = (list: Locator, name: string) => list.getByRole('option', { name, exact: true });
const conv = (page: Page) => win(page).getByRole('group', { name: 'Convert picture', exact: true });
const c64 = (page: Page) => conv(page).getByRole('img', { name: 'The picture as a C64 shows it' });
const facts = (page: Page) => conv(page).getByLabel('The C64 picture', { exact: true });

async function goTo(page: Page, which: 'Left' | 'Right', path: string): Promise<void> {
  await side(page, which).getByRole('button', { name: 'Go to a path' }).click();
  const ask = prompt(page, 'Go to a folder');
  await ask.getByRole('textbox').fill(path);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(ask).toBeHidden();
}

/** a PNG of w × h pixels, 8 bits of red, green and blue each */
function png(w: number, h: number, px: (x: number, y: number) => readonly [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y), o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** eight bars of the C64's first eight colours, 320 × 200: a multicolour picture as it is */
const BARS = png(320, 200, x => C64_RGB[x / 40 | 0]);
/** a sky, a sun and a hill: colours a C64 does not have */
const PHOTO = png(640, 400, (x, y) => {
  const sun = Math.hypot(x - 470, y - 120) < 60, hill = y > 300 - 60 * Math.sin(x / 110);
  return sun ? [255, 225, 90] : hill ? [30 + (y - 240) / 4 | 0, 120 - (x / 16 | 0), 40] : [40 + y / 4 | 0, 90 + y / 3 | 0, 230 - (y / 5 | 0)];
});
/** a portable pixmap, which the browser does not read: 40 × 30, the left half red, the right half blue */
const PPM = Buffer.concat([Buffer.from('P6\n40 30\n255\n', 'latin1'), Buffer.from(Array.from({ length: 40 * 30 }, (_, i) => (i % 40 < 20 ? [200, 30, 30] : [30, 30, 200])).flat())]);

/** the colours of the C64 picture's canvas, as the C64's colour numbers (-1: not one of them), once it is drawn anew */
async function shown(page: Page): Promise<number[]> {
  await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
  const data = await c64(page).evaluate((cv: HTMLCanvasElement) => Array.from(cv.getContext('2d')!.getImageData(0, 0, 320, 200).data));
  const out: number[] = [];
  for (let i = 0; i < 320 * 200; i++) out.push(C64_RGB.findIndex(c => c[0] === data[i * 4] && c[1] === data[i * 4 + 1] && c[2] === data[i * 4 + 2]));
  return out;
}
/** the colour of a Koala file's pixel (x of 160, y of 200) */
function koalaAt(f: Uint8Array, x: number, y: number): number {
  const cell = (y >> 3) * 40 + (x >> 2), bits = (f[2 + cell * 8 + (y & 7)] >> (6 - (x & 3) * 2)) & 3;
  return bits === 0 ? f[10002] & 15 : bits === 1 ? f[8002 + cell] >> 4 : bits === 2 ? f[8002 + cell] & 15 : f[9002 + cell] & 15;
}

test('Convert picture in the file manager: a picture right-clicked and converted to a C64 picture, the mode, the dither and the colours chosen, written beside it, on the other side and into a disk image', async ({ page, workDir }) => {
  mkdirSync(join(workDir, 'out'));
  writeFileSync(join(workDir, 'bars.png'), BARS);
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  writeFileSync(join(workDir, 'flag.ppm'), PPM);
  writeFileSync(join(workDir, 'out', 'pics.d64'), containerNew('d64', 'PICTURES', 'PC'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', join(workDir, 'out'));

  await test.step('the right button on a picture has Convert picture…, which shows it as a C64 does', async () => {
    await expect(command(page, 'Convert…')).toBeDisabled();
    await row(files(page, 'Left'), 'bars.png').click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toContainText(['Open in Mimir', 'Convert picture…', 'Copy to the other side', 'Move to the other side', 'Rename…', 'Delete…', 'Copy its path', 'Info']);
    await shot(page, 'convert-0-menu');
    await menu.getByRole('menuitem', { name: /Convert picture…/ }).click();
    await expect(conv(page)).toBeVisible();
    await expect(conv(page).locator('.pcv-sub')).toHaveText('bars.png · 320 × 200');
    await expect(conv(page).getByLabel('Graphics mode')).toHaveValue('mc');
    await expect(conv(page).getByLabel('File format')).toHaveValue('koala');
    await expect(facts(page)).toContainText('Koala Painter (.kla), 10003 bytes, loads at $6000');
    // (eight bars of the C64's own colours: the same picture, pixel for pixel)
    const px = await shown(page);
    for (let bar = 0; bar < 8; bar++) for (const y of [0, 99, 199]) for (const x of [0, 20, 39]) expect(px[y * 320 + bar * 40 + x], `bar ${bar}`).toBe(bar);
    await expect(facts(page)).toContainText('8 of the 16 used');
    await expect(facts(page).locator('[data-diff]')).toHaveText('0.00');
    await expect(conv(page).getByLabel('The file\'s name')).toHaveValue('bars.kla');
    await shot(page, 'convert-1-bars');
  });

  await test.step('Convert writes the file beside the picture; a second time it asks before it writes over it', async () => {
    await conv(page).getByRole('button', { name: 'Convert', exact: true }).click();
    await expect(toast(page, /bars\.kla is written in .*: Koala Painter, 10003 bytes, loads at \$6000/)).toBeVisible();
    const f = new Uint8Array(readFileSync(join(workDir, 'bars.kla')));
    expect(f.length).toBe(10003);
    expect([f[0], f[1]]).toEqual([0x00, 0x60]);
    for (let bar = 0; bar < 8; bar++) for (const y of [0, 100, 199]) expect(koalaAt(f, bar * 20 + 7, y), `bar ${bar}`).toBe(bar);
    await conv(page).getByRole('button', { name: 'Convert', exact: true }).click();
    const there = conv(page).getByRole('alertdialog', { name: 'There already' });
    await expect(there).toContainText('bars.kla is there already');
    await there.getByRole('button', { name: 'Write over' }).click();
    await expect(there).toBeHidden();
  });

  await test.step('Close goes back to the files, the cursor on what was written', async () => {
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(conv(page)).toBeHidden();
    await expect(names(page, 'Left')).toHaveText(['..', 'out', 'bars.kla', 'bars.png', 'flag.ppm', 'photo.png']);
    await expect(files(page, 'Left').locator('.fm-row.cur .fm-name')).toHaveText('bars.kla');
  });

  await test.step('Enter on a picture opens it too: a photograph, with the mode, the file and the dither chosen', async () => {
    await row(files(page, 'Left'), 'photo.png').click();
    await files(page, 'Left').press('Enter');
    await expect(conv(page).locator('.pcv-sub')).toHaveText('photo.png · 640 × 400');
    const koala = await shown(page);
    expect(koala.every(c => c >= 0)).toBe(true);
    expect(new Set(koala).size).toBeGreaterThan(5);
    const off = async () => Number(await facts(page).locator('[data-diff]').textContent());
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    const dithered = await off();
    await shot(page, 'convert-2-photo-koala');
    // (no dither is further from the picture)
    await conv(page).getByLabel('Dither', { exact: true }).selectOption('none');
    await expect.poll(async () => { await expect(c64(page)).toHaveAttribute('data-fresh', 'true'); return off(); }).toBeGreaterThan(dithered);
    await expect(conv(page).getByLabel('Strength')).toBeDisabled();
    // (Compare tries them all, and says the nearest)
    await conv(page).getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(conv(page).getByLabel('Dither', { exact: true }).locator('option', { hasText: '(the nearest)' })).toHaveCount(1, { timeout: 30_000 });
    await expect(conv(page).getByLabel('Dither', { exact: true }).locator('option', { hasText: 'off by' })).toHaveCount(12);
    await conv(page).getByRole('button', { name: /Take the nearest/ }).click();
    await expect(conv(page).getByLabel('Dither', { exact: true })).not.toHaveValue('none');

    // FLI: its files, its black background, its three columns
    await conv(page).getByLabel('Graphics mode').selectOption('fli');
    await expect(conv(page).getByLabel('File format').locator('option')).toHaveText(['FLI Designer / FLI Graph (.fli)', 'FLI Graph 2.2 with backgrounds (.bml)']);
    await expect(conv(page).getByLabel('Background colour')).toBeDisabled();
    await expect(conv(page)).toContainText('cannot draw its first three columns');
    await expect(conv(page).getByLabel('The file\'s name')).toHaveValue('photo.fli');
    await expect(facts(page)).toContainText('FLI Designer / FLI Graph (.fli), 17409 bytes, loads at $3C00');
    const fli = await shown(page);
    expect(fli.every(c => c >= 0)).toBe(true);
    await shot(page, 'convert-3-photo-fli');

    // interlaced FLI: two frames, blended here; a setting moved, and the colours it may use
    await conv(page).getByLabel('Graphics mode').selectOption('ifli');
    await expect(conv(page).getByLabel('File format')).toHaveValue('gun');
    await expect(conv(page).getByLabel('Interlace')).toBeVisible();
    await expect(facts(page)).toContainText('Gunpaint (.gun), 33603 bytes, loads at $4000');
    const ifli = await shown(page);
    expect(ifli.some(c => c < 0), 'two frames blended show colours between the C64\'s').toBe(true);
    await shot(page, 'convert-4-photo-ifli');
  });

  await test.step('the colours it may use, and the adjustments: greys only makes a grey picture; Reset puts the settings back', async () => {
    await conv(page).getByLabel('Graphics mode').selectOption('hires');
    await expect(conv(page).getByLabel('File format').locator('option')).toHaveText(['Art Studio (.art)', 'Doodle! (.dd)']);
    await expect(conv(page).getByLabel('Background colour')).toBeDisabled();
    await conv(page).getByRole('button', { name: 'Greys', exact: true }).click();
    const greys = await shown(page);
    expect([...new Set(greys)].sort((a, b) => a - b).every(c => [0, 1, 11, 12, 15].includes(c))).toBe(true);
    await expect(conv(page).getByRole('button', { name: 'red', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await conv(page).getByLabel('Contrast').fill('0.5');
    await expect(conv(page).locator('.pcv-slide.set')).toContainText(['Contrast']);
    await shot(page, 'convert-5-photo-hires-greys');
    await conv(page).getByRole('button', { name: 'Reset' }).click();
    await expect(conv(page).getByRole('button', { name: 'red', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(conv(page).getByLabel('Contrast')).toHaveValue('0');
    await expect(conv(page).getByLabel('Graphics mode')).toHaveValue('hires');
  });

  await test.step('written on the other side, under a name of one\'s own', async () => {
    await conv(page).getByLabel('Where it is written').selectOption('other');
    await conv(page).getByLabel('The file\'s name').fill('sunset.art');
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await conv(page).getByRole('button', { name: 'Convert', exact: true }).click();
    await expect(toast(page, /sunset\.art is written in out: Art Studio, 9009 bytes, loads at \$2000/)).toBeVisible();
    const f = readFileSync(join(workDir, 'out', 'sunset.art'));
    expect(f.length).toBe(9009);
    expect([f[0], f[1]]).toEqual([0x00, 0x20]);
    await page.keyboard.press('Escape');
    await expect(conv(page)).toBeHidden();
    await expect(win(page)).toBeVisible();
    await expect(files(page, 'Right').locator('.fm-row.cur .fm-name')).toHaveText('sunset.art');
  });

  await test.step('several pictures marked: Convert all writes each of them, into the disk image on the other side; a PPM is read too', async () => {
    await row(files(page, 'Right'), 'pics.d64').click();
    await files(page, 'Right').press('Enter');
    await expect(side(page, 'Right').locator('.fm-crumb.last')).toHaveText('pics.d64');
    await files(page, 'Left').focus();
    await row(files(page, 'Left'), 'bars.png').click();
    await row(files(page, 'Left'), 'flag.ppm').click({ modifiers: ['Control'] });
    await row(files(page, 'Left'), 'photo.png').click({ modifiers: ['Control'] });
    await row(files(page, 'Left'), 'bars.png').click({ modifiers: ['Control'] });
    await expect(command(page, 'Convert…')).toBeEnabled();
    await files(page, 'Left').press('Alt+F6');
    await expect(conv(page).getByRole('group', { name: 'The pictures marked' })).toContainText('1 of 3');
    await expect(conv(page).locator('.pcv-sub')).toHaveText('bars.png · 320 × 200');
    // (the settings are kept from the last time: hires, and the other side)
    await expect(conv(page).getByLabel('Graphics mode')).toHaveValue('hires');
    await expect(conv(page).getByLabel('Where it is written')).toHaveValue('other');
    await conv(page).getByLabel('Graphics mode').selectOption('mc');
    await conv(page).getByRole('button', { name: 'The next picture' }).click();
    await expect(conv(page).locator('.pcv-sub')).toHaveText('flag.ppm · 40 × 30');
    const flag = await shown(page);
    // (the left half red, the right half blue, black over and under it: the picture is fitted with its shape kept)
    expect(new Set(flag.filter(c => c !== 0)).size).toBeGreaterThanOrEqual(2);
    await shot(page, 'convert-6-flag');
    await conv(page).getByRole('button', { name: 'Convert all 3' }).click();
    await expect(toast(page, '3 pictures are written in pics.d64 as Koala Painter')).toBeVisible({ timeout: 30_000 });
    const disk = new Uint8Array(readFileSync(join(workDir, 'out', 'pics.d64')));
    const list = containerList(disk, 'd64');
    expect(list.items.map(i => [i.name, i.type, i.load])).toEqual([['BARS.KLA', 'PRG', 0x6000], ['FLAG.KLA', 'PRG', 0x6000], ['PHOTO.KLA', 'PRG', 0x6000]]);
    const bars = containerRead(disk, 'd64', 0).data;
    expect(bars.length).toBe(10003);
    for (let bar = 0; bar < 8; bar++) expect(koalaAt(bars, bar * 20 + 7, 100), `bar ${bar}`).toBe(bar);
    await conv(page).getByRole('button', { name: 'Files', exact: true }).click();
    await expect(names(page, 'Right')).toHaveText(['..', 'BARS.KLA', 'FLAG.KLA', 'PHOTO.KLA']);
    expect(existsSync(join(workDir, 'photo.kla'))).toBe(false);
  });

  await test.step('a file that is no picture has no Convert picture in its menu, and the key says what it takes', async () => {
    await files(page, 'Left').focus();
    await row(files(page, 'Left'), 'bars.kla').click({ button: 'right' });
    await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Info' })).toBeVisible();
    await expect(page.getByRole('menu').getByRole('menuitem', { name: /Convert picture/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(win(page)).toBeVisible();
    await files(page, 'Left').press('Alt+F6');
    await expect(toast(page, /Convert picture takes pictures of this computer's/)).toBeVisible();
  });
});

test('Add to library in Convert picture: the picture goes in the library\'s Bitmaps in its format, nothing beside it; the same one is not added twice; a FLI picture is drawn there too; all the marked ones at once', async ({ page, workDir, userData }) => {
  writeFileSync(join(workDir, 'bars.png'), BARS);
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  const folder = join(userData, 'library', 'Bitmaps');
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  const add = conv(page).getByRole('button', { name: 'Add to library', exact: true });

  await test.step('one picture, as Koala Painter: its file and its entry; again, and the library has it already', async () => {
    await row(files(page, 'Left'), 'bars.png').dblclick();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await add.click();
    await expect(toast(page, 'Added to the library: Bitmaps\\bars.kla')).toBeVisible();
    const f = new Uint8Array(readFileSync(join(folder, 'bars.kla')));
    expect(f.length).toBe(10003);
    for (let bar = 0; bar < 8; bar++) expect(koalaAt(f, bar * 20 + 7, 100), `bar ${bar}`).toBe(bar);
    expect(JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items).toMatchObject([{ kind: 'bitmaps', file: 'bars.kla', name: 'bars', from: { file: 'bars.png' }, mc: true }]);
    expect(existsSync(join(workDir, 'bars.kla'))).toBe(false);
    await expect(add).toBeEnabled();
    await add.click();
    await expect(toast(page, 'The library has this picture already: Bitmaps\\bars.kla')).toBeVisible();
    expect(existsSync(join(folder, 'bars (2).kla'))).toBe(false);
  });

  await test.step('a name of one\'s own, as FLI', async () => {
    await conv(page).getByLabel('Graphics mode').selectOption('fli');
    await conv(page).getByLabel('The file\'s name').fill('Eight bars');
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await shot(page, 'convert-7-library');
    await add.click();
    await expect(toast(page, 'Added to the library: Bitmaps\\bars - Eight bars.fli')).toBeVisible();
    expect(readFileSync(join(folder, 'bars - Eight bars.fli')).length).toBe(17409);
    await conv(page).getByRole('button', { name: 'Files', exact: true }).click();
  });

  await test.step('all the marked ones, in a mode of two frames', async () => {
    await row(files(page, 'Left'), 'bars.png').click();
    await row(files(page, 'Left'), 'photo.png').click({ modifiers: ['Control'] });
    await row(files(page, 'Left'), 'bars.png').click({ modifiers: ['Control'] });
    await files(page, 'Left').press('Alt+F6');
    await conv(page).getByLabel('Graphics mode').selectOption('ifli');
    await conv(page).getByRole('button', { name: 'Add all 2 to library' }).click();
    await expect(toast(page, '2 pictures are added to the library\'s Bitmaps as Gunpaint')).toBeVisible({ timeout: 30_000 });
    expect([existsSync(join(folder, 'bars.gun')), existsSync(join(folder, 'photo.gun'))]).toEqual([true, true]);
    await page.keyboard.press('Escape');
    await win(page).getByRole('button', { name: 'Close', exact: true }).first().click();
  });

  await test.step('the Library tab draws each of them', async () => {
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    const card = (name: string) => page.locator('.lib-card', { hasText: name });
    await expect(page.locator('.lib-card')).toHaveCount(4);
    await expect(card('Eight bars')).toContainText('FLI picture, FLI Designer / FLI Graph');
    await card('Eight bars').click();
    const big = page.locator('canvas.lib-big-bitmap');
    await expect(big).toBeVisible();
    // (bar 5, past the three columns a FLI picture cannot draw)
    const at = await big.evaluate((cv: HTMLCanvasElement) => [...cv.getContext('2d')!.getImageData(5 * 40 + 20, 100, 1, 1).data.slice(0, 3)]);
    expect(at).toEqual([...C64_RGB[5]]);
    await expect(page.locator('.lib-show')).toContainText('FLI Designer / FLI Graph (.fli)');
    await shot(page, 'convert-8-library-tab');
    // (renamed there, it keeps its format)
    await page.locator('.lib-show').getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('textbox', { name: 'Its name' }).fill('Bars');
    await page.keyboard.press('Enter');
    await expect.poll(() => existsSync(join(folder, 'bars.fli'))).toBe(true);
    await expect(page.locator('.lib-show')).toContainText('FLI Designer / FLI Graph (.fli)');
  });
});

test('Convert… in the Tools menu opens Files with only the pictures it converts shown, and folders; the other side shows everything', async ({ page, workDir }) => {
  await waitForListing(page);
  mkdirSync(join(workDir, 'art', 'more'), { recursive: true });
  mkdirSync(join(workDir, 'out'));
  for (const f of ['bars.png', 'old.pcx', 'SCAN.TIF', 'readme.txt', 'game.prg', 'done.kla']) writeFileSync(join(workDir, 'art', f), f === 'bars.png' ? BARS : 'x');
  writeFileSync(join(workDir, 'art', 'more', 'photo.png'), PHOTO);
  writeFileSync(join(workDir, 'art', 'more', 'notes.txt'), 'x');
  writeFileSync(join(workDir, 'art', 'pics.d64'), containerNew('d64', 'PICS', 'PC'));
  const only = (which: 'Left' | 'Right') => side(page, which).getByRole('button', { name: 'Show only pictures' });
  const status = (which: 'Left' | 'Right') => win(page).getByRole('status', { name: `${which} side status` });
  const convert = async () => {
    await page.getByRole('navigation', { name: 'Menus' }).getByRole('button', { name: 'Tools', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Convert…', exact: true }).click();
    await expect(win(page)).toBeVisible();
  };
  const all = ['..', 'more', 'bars.png', 'done.kla', 'game.prg', 'old.pcx', 'pics.d64', 'readme.txt', 'SCAN.TIF'];

  await test.step('Files as its button opens it shows every file', async () => {
    await titleButton(page).click();
    await goTo(page, 'Left', join(workDir, 'art'));
    await goTo(page, 'Right', join(workDir, 'art'));
    await expect(names(page, 'Left')).toHaveText(all);
    await expect(only('Left')).toHaveAttribute('aria-pressed', 'false');
    await win(page).getByRole('button', { name: 'Close' }).click();
  });

  await test.step('Convert… shows only folders and pictures on one side, also in a folder gone into', async () => {
    await convert();
    await expect(only('Left')).toHaveAttribute('aria-pressed', 'true');
    await expect(only('Right')).toHaveAttribute('aria-pressed', 'false');
    await expect(names(page, 'Left')).toHaveText(['..', 'more', 'bars.png', 'old.pcx', 'SCAN.TIF']);
    await expect(names(page, 'Right')).toHaveText(all);
    await expect(status('Left')).toContainText('3 pictures, other files hidden');
    await shot(page, 'convert-9-tools');
    await row(files(page, 'Left'), 'more').dblclick();
    await expect(names(page, 'Left')).toHaveText(['..', 'photo.png']);
  });

  await test.step('a picture is converted from there, and the side still shows pictures alone', async () => {
    await files(page, 'Left').focus();
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await conv(page).getByRole('button', { name: 'Convert', exact: true }).click();
    await expect.poll(() => existsSync(join(workDir, 'art', 'more', 'photo.kla'))).toBe(true);
    await conv(page).getByRole('button', { name: 'Files', exact: true }).click();
    await expect(names(page, 'Left')).toHaveText(['..', 'photo.png']);
    await expect(row(files(page, 'Left'), 'photo.png')).toHaveAttribute('data-cur', 'true');
  });

  await test.step('a folder with no pictures says so; Show every file shows them, and the button hides them again', async () => {
    await goTo(page, 'Left', join(workDir, 'out'));
    await expect(files(page, 'Left')).toContainText('No pictures here that Convert… takes.');
    await files(page, 'Left').getByRole('button', { name: 'Show every file' }).click();
    await expect(only('Left')).toHaveAttribute('aria-pressed', 'false');
    await goTo(page, 'Left', join(workDir, 'art'));
    await expect(names(page, 'Left')).toHaveText(all);
    await row(files(page, 'Left'), 'old.pcx').click();
    await only('Left').click();
    await expect(names(page, 'Left')).toHaveText(['..', 'more', 'bars.png', 'old.pcx', 'SCAN.TIF']);
    await expect(row(files(page, 'Left'), 'old.pcx')).toHaveAttribute('data-cur', 'true');
  });

  await test.step('a side left in a disk image: Convert… takes the side in a folder, or goes to the folder the image is in', async () => {
    // (an image is not a picture: it is gone into with every file shown)
    const into = async (which: 'Left' | 'Right') => {
      await only(which).click();
      await row(files(page, which), 'pics.d64').dblclick();
      await expect(side(page, which).locator('.fm-crumb.last')).toHaveText('pics.d64');
    };
    await into('Left');
    await win(page).getByRole('button', { name: 'Close' }).click();
    await convert();
    await expect(only('Right')).toHaveAttribute('aria-pressed', 'true');
    await expect(names(page, 'Right')).toHaveText(['..', 'more', 'bars.png', 'old.pcx', 'SCAN.TIF']);
    await into('Right');
    await win(page).getByRole('button', { name: 'Close' }).click();
    await convert();
    await expect(only('Left')).toHaveAttribute('aria-pressed', 'true');
    await expect(names(page, 'Left')).toHaveText(['..', 'more', 'bars.png', 'old.pcx', 'SCAN.TIF']);
  });
});

/* ---- a part of a picture; sprites and characters ---- */

/** the part marked, as its four numbers say */
const numbers = (page: Page) => conv(page).getByRole('group', { name: 'The part in numbers' });
const number = (page: Page, name: string) => numbers(page).getByRole('textbox', { name: `${name} of the part`, exact: true });
const PART = ['Left edge', 'Top edge', 'Width', 'Height'] as const;
const marked = async (page: Page): Promise<number[]> => { const out: number[] = []; for (const n of PART) out.push(Number(await number(page, n).inputValue())); return out; };
async function typePart(page: Page, at: readonly number[]): Promise<void> {
  for (const [i, n] of PART.entries()) { await number(page, n).fill(String(at[i])); await number(page, n).press('Enter'); }
  expect(await marked(page)).toEqual(at);
}
/** the mouse pressed on one pixel of the picture itself, and let go on another (`up` false: it is held down there) */
async function dragOver(page: Page, from: readonly [number, number], to: readonly [number, number], size: readonly [number, number], up = true): Promise<void> {
  const b = (await conv(page).locator('.pca-stage').boundingBox())!, at = ([x, y]: readonly [number, number]) => [b.x + ((x + 0.5) * b.width) / size[0], b.y + ((y + 0.5) * b.height) / size[1]] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
  await page.mouse.move(...at(to));
  if (up) await page.mouse.up();
}
/** what is made, as it is shown: its size, and each pixel's C64 colour (-1: nothing is drawn there, or it is not one of them) */
async function pixels(page: Page): Promise<{ w: number; h: number; at: (x: number, y: number) => number }> {
  await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
  const got = await c64(page).evaluate((cv: HTMLCanvasElement) => ({ w: cv.width, h: cv.height, data: Array.from(cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data) }));
  return { w: got.w, h: got.h, at: (x, y) => { const o = (y * got.w + x) * 4; return got.data[o + 3] ? C64_RGB.findIndex(c => c[0] === got.data[o] && c[1] === got.data[o + 1] && c[2] === got.data[o + 2]) : -1; } };
}

/** A sheet of drawings on a colour of its own, 200 × 120. One is at (70, 40), 48 × 42: four sprites' worth, each of them
 *  white, a colour of its own and black, with three lines over it where the sheet is seen. Another is at (140, 60), a
 *  sprite's worth of the same with thin yellow lines on it: a fourth colour, and pixels finer than a multicolour sprite's. */
const SHEET_KEY = [255, 0, 255] as const, OWN = [2, 5, 6, 7];
type Drawing = (x: number, y: number) => number | null;
const drawing: Drawing = (x, y) => (y % 21 < 3 ? null : x % 24 < 8 ? 1 : x % 24 < 16 ? OWN[(y / 21 | 0) * 2 + (x / 24 | 0)] : 0);
const outlined: Drawing = (x, y) => (y > 2 && (x === 3 || x === 12) ? 7 : drawing(x, y));
const SHEET = png(200, 120, (x, y) => {
  const on = (x0: number, y0: number, w: number, h: number) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
  const c = on(70, 40, 48, 42) ? drawing(x - 70, y - 40) : on(140, 60, 24, 21) ? outlined(x - 140, y - 60) : on(0, 0, 40, 30) ? 8 : null;
  return c == null ? SHEET_KEY : C64_RGB[c];
});
/** a drawing as it is shown: every pixel of it, and the background around it and where the sheet is seen */
async function same(page: Page, want: Drawing, w: number, h: number, bg: number): Promise<void> {
  const px = await pixels(page), wrong: string[] = [];
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) if (px.at(x, y) !== ((x < w && y < h ? want(x, y) : null) ?? bg)) wrong.push(`${x},${y}: ${px.at(x, y)}`);
  expect(wrong.slice(0, 5), `${wrong.length} pixels`).toEqual([]);
}
/** the sheet's own colour picked with the pipette */
async function pickSheet(page: Page): Promise<void> {
  await conv(page).getByRole('button', { name: 'See-through colour' }).click();
  await expect(conv(page)).toContainText('Click the see-through colour');
  const b = (await conv(page).locator('.pca-stage').boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.9, b.y + b.height * 0.9);
  await expect(conv(page).getByRole('img', { name: 'The colour that is see-through' })).toHaveAttribute('title', 'Red 255, green 0, blue 255');
}

test('a part of a picture marked in Convert picture, with the mouse, the keys and as numbers: only that is converted, and each picture has its own', async ({ page, workDir }) => {
  writeFileSync(join(workDir, 'bars.png'), BARS);
  writeFileSync(join(workDir, 'more.png'), BARS);
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await row(files(page, 'Left'), 'bars.png').click();
  await row(files(page, 'Left'), 'more.png').click({ modifiers: ['Control'] });
  await row(files(page, 'Left'), 'bars.png').click({ modifiers: ['Control'] });
  await files(page, 'Left').press('Alt+F6');
  const size = [320, 200] as const, stage = conv(page).locator('.pca-stage');
  /** the bars that are seen, from the left */
  const bars = async () => { const px = await pixels(page), out: number[] = []; for (let x = 0; x < px.w; x++) if (px.at(x, 100) !== out[out.length - 1]) out.push(px.at(x, 100)); return out; };

  await test.step('drawn with the mouse: it keeps the shape of the screen, and fills it', async () => {
    expect(await bars()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(conv(page).getByRole('button', { name: 'Whole picture' })).toBeDisabled();
    await dragOver(page, [80, 40], [159, 50], size);
    expect(await marked(page)).toEqual([80, 40, 80, 50]);
    expect(await bars()).toEqual([2, 3]);
    await expect(facts(page).locator('[data-diff]')).toHaveText('0.00');
    await shot(page, 'convert-9-part');
  });

  await test.step('moved by dragging it, and with the arrow keys; Esc during a drag puts it back, and the window stays', async () => {
    await dragOver(page, [100, 60], [140, 60], size);
    expect(await marked(page)).toEqual([120, 40, 80, 50]);
    expect(await bars()).toEqual([3, 4]);
    await stage.press('Shift+ArrowRight');
    await stage.press('ArrowDown');
    expect(await marked(page)).toEqual([128, 41, 80, 50]);
    await dragOver(page, [150, 60], [20, 60], size, false);
    expect((await marked(page))[0]).toBeLessThan(20);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await marked(page)).toEqual([128, 41, 80, 50]);
    await expect(conv(page)).toBeVisible();
  });

  await test.step('pulled at a corner, the corner across staying where it is; without the shape kept, any part', async () => {
    await typePart(page, [80, 40, 80, 50]);
    await dragOver(page, [160, 90], [240, 100], size);
    expect(await marked(page)).toEqual([80, 40, 160, 100]);
    expect(await bars()).toEqual([2, 3, 4, 5]);
    await conv(page).getByLabel('Keep the shape of the C64\'s screen').uncheck();
    await typePart(page, [40, 20, 200, 10]);
    // (all of it fitted: black over and under it)
    const px = await pixels(page);
    expect([px.at(20, 10), px.at(20, 100), px.at(300, 100), px.at(300, 190)]).toEqual([0, 1, 5, 0]);
    await conv(page).getByLabel('Keep the shape of the C64\'s screen').check();
    // (the four numbers are read one at a time: until all of them are the new mark's)
    await expect.poll(async () => { const at = await marked(page); return Math.abs(at[2] / at[3] - 1.6); }).toBeLessThan(0.05);
  });

  await test.step('the wheel makes the picture larger, and a part is marked there too', async () => {
    const zoom = conv(page).getByRole('group', { name: 'Size of the picture itself' }).locator('output'), was = Number.parseInt((await zoom.textContent())!, 10);
    await conv(page).getByRole('button', { name: 'Whole picture' }).click();
    const b = (await conv(page).locator('.pca-view').boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(0, -120);
    await expect.poll(async () => Number.parseInt((await zoom.textContent())!, 10)).toBeGreaterThan(was);
    await dragOver(page, [120, 80], [199, 90], size);
    expect(await marked(page)).toEqual([120, 80, 80, 50]);
    expect(await bars()).toEqual([3, 4]);
    await conv(page).getByRole('button', { name: 'See all' }).click();
    await expect.poll(async () => Number.parseInt((await zoom.textContent())!, 10)).toBe(was);
  });

  await test.step('the next picture has none until it is given one; the same in both, and both written', async () => {
    await conv(page).getByRole('button', { name: 'The next picture' }).click();
    await expect(conv(page).locator('.pcv-sub')).toHaveText('more.png · 320 × 200');
    expect(await marked(page)).toEqual([0, 0, 320, 200]);
    await conv(page).getByRole('button', { name: 'The picture before' }).click();
    await expect(conv(page).locator('.pcv-sub')).toHaveText('bars.png · 320 × 200');
    expect(await marked(page)).toEqual([120, 80, 80, 50]);
    await conv(page).getByRole('button', { name: 'The same in all 2' }).click();
    await pixels(page);
    await conv(page).getByRole('button', { name: 'Convert all 2' }).click();
    await expect(toast(page, /2 pictures are written in .* as Koala Painter/)).toBeVisible({ timeout: 30_000 });
    for (const f of ['bars.kla', 'more.kla']) { const k = new Uint8Array(readFileSync(join(workDir, f))); expect([koalaAt(k, 10, 100), koalaAt(k, 150, 100)], f).toEqual([3, 4]); }
    // (a double-click takes all of the picture)
    await stage.dblclick({ position: { x: 5, y: 5 } });
    expect(await marked(page)).toEqual([0, 0, 320, 200]);
    expect(await bars()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});

test('a picture converted with sprites in its borders: each border opened on its own, the picture dragged over the screen, moved with the keys and made larger, written as a program and as data, and put in the library', async ({ page, workDir, userData }) => {
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  writeFileSync(join(workDir, 'dot.png'), png(384, 272, (x, y) => (Math.abs(x - 192) < 24 && Math.abs(y - 136) < 21 ? C64_RGB[1] : C64_RGB[0])));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  const side = conv(page).getByLabel('Side borders', { exact: true }), ends = conv(page).getByLabel('Upper and lower border', { exact: true }), group = conv(page).getByRole('group', { name: 'Border sprites' });
  /** the C64's colours of the screen with its borders, 384 × 272 (-1: not one of them) */
  const px = async () => {
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    const v = await c64(page).evaluate((cv: HTMLCanvasElement) => ({ w: cv.width, h: cv.height, d: Array.from(cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data) }));
    expect([v.w, v.h]).toEqual([384, 272]);
    return (x: number, y: number) => { const o = (y * 384 + x) * 4; return C64_RGB.findIndex(c => c[0] === v.d[o] && c[1] === v.d[o + 1] && c[2] === v.d[o + 2]); };
  };
  const at = async () => (await c64(page).getAttribute('data-over'))!.split(',').map(Number);

  await test.step('off, there is no border; a side border opened: Mimir draws the screen with its border, the closed one in its colour', async () => {
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    expect(await c64(page).evaluate((cv: HTMLCanvasElement) => [cv.width, cv.height])).toEqual([320, 200]);
    await expect(conv(page).locator('[data-screen]')).toHaveCount(0);
    await side.check();
    await conv(page).getByLabel('Border colour').selectOption('6');
    await expect(conv(page).locator('[data-screen]')).toHaveCount(1);
    await expect(facts(page)).toContainText('40: 40 at the sides, 2560 bytes');
    const p = await px();
    expect([p(5, 5), p(190, 10), p(380, 265)]).toEqual([6, 6, 6]);
    expect(p(190, 100)).not.toBe(6);
    await shot(page, 'convert-20-side-borders');
    await expect(conv(page).getByLabel('The file\'s name')).toHaveValue('photo.prg');
    // (640 × 400 is as wide as the screen when it is as high: nothing of it lies over the sides)
    await expect(group).toContainText('The picture does not reach the side borders');
    await group.getByRole('button', { name: 'fill all that is open' }).click();
    await expect(group).not.toContainText('does not reach the side borders');
    const q = await px();
    expect([q(5, 5), q(5, 40) === 6]).toEqual([6, false]);
    await shot(page, 'convert-20b-filled');
    await conv(page).getByLabel('How the picture is fitted').selectOption('fit');
  });

  await test.step('the upper and lower one on its own, and both', async () => {
    await ends.check();
    await expect(facts(page)).toContainText('28 at the sides, 24 above and below');
    await expect(conv(page).getByLabel('Border colour')).toBeDisabled();
    await conv(page).getByRole('button', { name: 'Grid' }).click();
    await px();
    await shot(page, 'convert-21-all-borders');
    await conv(page).getByRole('button', { name: 'Grid' }).click();
    await side.uncheck();
    await expect(facts(page)).toContainText('28 above and below');
    const p = await px();
    expect([p(5, 136), p(378, 136)]).toEqual([6, 6]);
    const size = conv(page).getByLabel('Upper and lower border: size of the sprites');
    await size.selectOption('24 × 21');
    await expect(group).toContainText('pixels of the picture\'s width are not reached there');
    // (twice as wide and high: half as many rows, and pixels four wide and two high there; the screen's own are as they were)
    await size.selectOption('48 × 42');
    await expect(facts(page)).toContainText('14 above and below, 896 bytes');
    await expect(group).toContainText('in a row above and one below');
    const q = await px();
    for (let x = 48; x < 336; x += 4) for (let y = 4; y < 32; y += 2) expect(new Set([q(x, y), q(x + 3, y), q(x, y + 1), q(x + 3, y + 1)]).size, `${x}, ${y}`).toBe(1);
    await conv(page).getByRole('button', { name: 'Grid' }).click();
    await shot(page, 'convert-21b-twice-as-large');
    await conv(page).getByRole('button', { name: 'Grid' }).click();
    await size.selectOption('');
    await expect(facts(page)).toContainText('28 above and below');
  });

  await test.step('a mode with no time for them says so, and has the picture alone', async () => {
    await conv(page).getByLabel('Graphics mode').selectOption('fli');
    await expect(group).toContainText('leaves a C64 no time for sprites in the border');
    await expect(side).toBeDisabled();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    expect(await c64(page).evaluate((cv: HTMLCanvasElement) => cv.width)).toBe(320);
    await conv(page).getByLabel('Graphics mode').selectOption('mc');
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
  });

  await test.step('dragged: a white box from the middle of the screen into the border; Esc puts one that is held back', async () => {
    await row(files(page, 'Left'), 'dot.png').dblclick();
    await side.check();
    let p = await px();
    expect([p(192, 136), p(150, 136), p(20, 136)]).toEqual([1, 0, 0]);
    const b = (await c64(page).boundingBox())!, k = b.width / 384, x = b.x + 192 * k, y = b.y + 136 * k;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60 * k, y, { steps: 4 });
    await page.mouse.move(x - 160 * k, y - 100 * k, { steps: 4 });
    await expect(conv(page)).toContainText('The picture moved over the screen');
    await expect(c64(page)).toHaveAttribute('data-fresh', 'false');
    expect((await at()).map(v => Math.abs(v))).toEqual([expect.closeTo(160, -0.5), expect.closeTo(100, -0.5), 1]);
    await shot(page, 'convert-22-dragged');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await at()).toEqual([0, 0, 1]);
    await expect(conv(page)).toBeVisible();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 160 * k, y - 100 * k, { steps: 6 });
    await page.mouse.up();
    p = await px();
    const [dx, dy] = await at();
    expect([p(192 + dx, 136 + dy), p(192, 136), p(192 + dx + 34, 136 + dy)]).toEqual([1, 0, 0]);
    expect(192 + dx).toBeLessThan(40);
    await expect(conv(page).getByRole('textbox', { name: 'Moved to the right' })).toHaveValue(String(dx));
  });

  await test.step('pressed and not moved: the picture it aims at; the keys, the numbers, Centre and the size', async () => {
    const was = await at();
    await c64(page).click();
    expect(await at()).toEqual(was);
    await c64(page).press('ArrowRight');
    await c64(page).press('Shift+ArrowDown');
    expect(await at()).toEqual([was[0] + 2, was[1] + 8, 1]);
    await conv(page).getByRole('textbox', { name: 'Moved down' }).fill('-20');
    await conv(page).getByRole('textbox', { name: 'Moved down' }).press('Enter');
    expect(await at()).toEqual([was[0] + 2, -20, 1]);
    await conv(page).getByRole('button', { name: 'Centre', exact: true }).click();
    expect(await at()).toEqual([0, 0, 1]);
    const b = (await c64(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await at())[2]).toBeGreaterThan(1.04);
    await conv(page).getByLabel('Size', { exact: true }).fill('1.5');
    const p = await px();
    expect([p(192 - 34, 136), p(192 - 40, 136)]).toEqual([1, 0]);
    await conv(page).getByRole('button', { name: 'Reset' }).click();
    expect(await at()).toEqual([0, 0, 1]);
    await expect(side).toBeChecked();
  });

  await test.step('written: a program, and the picture with its sprites; in the library both', async () => {
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    const write = conv(page).getByRole('button', { name: 'Convert', exact: true });
    await write.click();
    await expect(toast(page, /photo\.prg is written in .*: the picture with 52 sprites in its borders\. RUN shows it/)).toBeVisible();
    const prg = new Uint8Array(readFileSync(join(workDir, 'photo.prg')));
    expect([prg[0], prg[1], prg.length]).toEqual([0x01, 0x08, 0x8000 - 0x0801 + 2 - (0x8000 - 0x7f40)]);
    await conv(page).getByLabel('What is written').selectOption('data');
    await expect(conv(page)).toContainText('And photo.spr.');
    await write.click();
    await expect(toast(page, /photo\.kla and photo\.spr are written/)).toBeVisible();
    expect([readFileSync(join(workDir, 'photo.kla')).length, readFileSync(join(workDir, 'photo.spr')).length]).toEqual([10003, 52 * 64]);
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, '3 files are added to the library: the picture in Bitmaps, the border\'s sprites in Sprites')).toBeVisible();
    const items = JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items as { kind: string; name: string }[];
    expect(items.map(i => `${i.kind}: ${i.name}`).sort()).toEqual(['bitmaps: photo', 'sprites: photo side borders', 'sprites: photo upper and lower border']);
  });
});

/* The user: "låt användaren välja expanderade sprites både i x och y, beräkna då konverteringen med dubbel pixels. I detta läge kan
 * hela skärmen ha en sprite matta." */
test('Convert picture to a mat of sprites over the whole screen and its borders: twice as large ones, the picture dragged over the screen, written as a program and as the sprites, and put in the library', async ({ page, workDir, userData }) => {
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  writeFileSync(join(workDir, 'dot.png'), png(384, 272, (x, y) => (Math.abs(x - 192) < 24 && Math.abs(y - 136) < 21 ? C64_RGB[1] : C64_RGB[0])));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  const whole = conv(page).getByLabel('Over the whole screen and its borders'), wide = conv(page).getByLabel('Twice as wide'), tall = conv(page).getByLabel('Twice as high'), at = async () => (await c64(page).getAttribute('data-over'))!.split(',').map(Number);
  const px = async () => {
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    const v = await c64(page).evaluate((cv: HTMLCanvasElement) => ({ w: cv.width, h: cv.height, d: Array.from(cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data) }));
    expect([v.w, v.h]).toEqual([384, 272]);
    return (x: number, y: number) => { const o = (y * 384 + x) * 4; return C64_RGB.findIndex(c => c[0] === v.d[o] && c[1] === v.d[o + 1] && c[2] === v.d[o + 2]); };
  };

  await test.step('chosen, the sprites are twice as wide and high, eight by seven, and Mimir shows the screen with its borders', async () => {
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await conv(page).getByRole('radio', { name: 'Sprites' }).click();
    await expect(whole).not.toBeChecked();
    await expect(conv(page).locator('[data-screen]')).toHaveCount(0);
    await whole.check();
    await expect(wide).toBeChecked();
    await expect(wide).toBeDisabled();
    await expect(tall).toBeChecked();
    await expect(conv(page).locator('[data-screen]')).toHaveCount(1);
    await expect(facts(page)).toContainText('56: 8 × 7, 384 × 272 pixels, 3584 bytes');
    await expect(conv(page).getByRole('textbox', { name: 'Columns' })).toHaveCount(0);
    await expect(conv(page).getByLabel('How the picture is fitted')).toHaveValue('fit');
    // (each pixel of a multicolour sprite four of the screen's wide and two high)
    const p = await px();
    for (let x = 0; x < 384; x += 4) for (let y = 0; y < 272; y += 2) if (new Set([p(x, y), p(x + 3, y), p(x, y + 1), p(x + 3, y + 1)]).size > 1) throw new Error(`${x}, ${y}`);
    expect(new Set(Array.from({ length: 96 }, (_, i) => p(i * 4, 200))).size).toBeGreaterThan(1);
    await shot(page, 'convert-40-whole-mat');
    await conv(page).getByRole('button', { name: 'Grid' }).click();
    await shot(page, 'convert-41-whole-mat-no-grid');
    await conv(page).getByRole('button', { name: 'Grid' }).click();
  });

  await test.step('finer: hires, and fourteen rows', async () => {
    await tall.uncheck();
    await expect(facts(page)).toContainText('112: 8 × 14, 384 × 272 pixels, 7168 bytes');
    await conv(page).getByLabel('Kind of sprites').selectOption('hires');
    await px();
    await shot(page, 'convert-42-whole-mat-hires');
    await conv(page).getByLabel('Kind of sprites').selectOption('mc');
    await tall.check();
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
  });

  await test.step('dragged over the screen, and moved with the keys by whole pixels of the sprites', async () => {
    await row(files(page, 'Left'), 'dot.png').dblclick();
    let p = await px();
    expect([p(192, 136), p(150, 136), p(20, 136)]).toEqual([1, 0, 0]);
    const b = (await c64(page).boundingBox())!, k = b.width / 384, x = b.x + 192 * k, y = b.y + 136 * k;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60 * k, y, { steps: 4 });
    await page.mouse.move(x - 172 * k, y - 116 * k, { steps: 4 });
    await expect(conv(page)).toContainText('The picture moved over the screen');
    await shot(page, 'convert-43-whole-mat-dragged');
    await page.mouse.up();
    p = await px();
    const [dx, dy] = await at();
    expect([Math.abs(dx % 4), Math.abs(dy % 2)]).toEqual([0, 0]);
    expect([p(192 + dx, 136 + dy), p(192, 136), p(192 + dx + 34, 136 + dy)]).toEqual([1, 0, 0]);
    expect([192 + dx < 30, 136 + dy < 30]).toEqual([true, true]);
    await c64(page).press('ArrowRight');
    await c64(page).press('ArrowDown');
    expect(await at()).toEqual([dx + 4, dy + 2, 1]);
    await c64(page).press('Shift+ArrowRight');
    expect(await at()).toEqual([dx + 36, dy + 2, 1]);
    await c64(page).press('Home');
    expect(await at()).toEqual([0, 0, 1]);
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
  });

  await test.step('written: a program, and the sprites alone; in the library', async () => {
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    const write = conv(page).getByRole('button', { name: 'Convert', exact: true });
    await write.click();
    await expect(toast(page, /photo\.prg is written in .*: 56 sprites \(the whole screen: 8 × 7\)\. RUN shows them/)).toBeVisible();
    const prg = new Uint8Array(readFileSync(join(workDir, 'photo.prg')));
    expect([prg[0], prg[1]]).toEqual([0x01, 0x08]);
    await conv(page).getByLabel('What is written').selectOption('spr');
    await write.click();
    await expect(toast(page, /photo\.spr is written/)).toBeVisible();
    expect(readFileSync(join(workDir, 'photo.spr')).length).toBe(56 * 64);
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect.poll(() => (existsSync(join(userData, 'library', 'library.json')) ? (JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items as { kind: string; name: string }[]).map(i => `${i.kind}: ${i.name}`) : [])).toEqual(['sprites: photo']);
  });

  await test.step('without it the sprites are as they were counted, on the screen', async () => {
    await whole.uncheck();
    await expect(wide).toBeEnabled();
    await expect(conv(page).locator('[data-screen]')).toHaveCount(0);
    await expect(conv(page).getByRole('textbox', { name: 'Columns' })).toBeVisible();
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
  });
});

test('Convert picture to sprites: a drawing of a sheet marked, its background see-through; as many sprites as it needs, in layers, written as a program, a source and the sprites alone, on a disk image and in the library', async ({ page, workDir, userData }) => {
  mkdirSync(join(workDir, 'out'));
  writeFileSync(join(workDir, 'sheet.png'), SHEET);
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  writeFileSync(join(workDir, 'out', 'gfx.d64'), containerNew('d64', 'GRAPHICS', 'GF'));
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await goTo(page, 'Right', join(workDir, 'out'));
  await row(files(page, 'Right'), 'gfx.d64').dblclick();
  await expect(side(page, 'Right').locator('.fm-crumb.last')).toHaveText('gfx.d64');
  await row(files(page, 'Left'), 'sheet.png').dblclick();
  const field = (name: string) => conv(page).getByRole('textbox', { name, exact: true }), count = () => facts(page).locator('[data-count]');
  const write = conv(page).getByRole('button', { name: 'Convert', exact: true });
  const written = (name: string) => new Uint8Array(readFileSync(join(workDir, name)));

  await test.step('as many sprites as the part needs, a pixel of it a pixel of theirs', async () => {
    await conv(page).getByRole('radio', { name: 'Sprites' }).click();
    // (the whole sheet: 200 pixels are more than eight sprites, so it is made smaller)
    await expect(field('Columns')).toHaveValue('8');
    await typePart(page, [70, 40, 48, 42]);
    await expect(field('Columns')).toHaveValue('2');
    await expect(field('Rows')).toHaveValue('2');
    await pickSheet(page);
    await expect(facts(page)).toContainText('4: 2 × 2, 48 × 42 pixels, 256 bytes');
    await expect(facts(page).locator('[data-diff]')).toHaveText('0.00');
    await conv(page).getByLabel('Background colour').selectOption('14');
    await expect(facts(page)).toContainText('7 of the 16 used, background 14 (light blue)');
    await same(page, drawing, 48, 42, 14);
    await shot(page, 'convert-10-sprites');
  });

  await test.step('the sprites alone: 64 bytes each, white, black and their own colour where they are', async () => {
    await expect(field('The file\'s name')).toHaveValue('sheet.prg');
    await conv(page).getByLabel('What is written').selectOption('spr');
    await expect(field('The file\'s name')).toHaveValue('sheet.spr');
    await write.click();
    await expect(toast(page, /sheet\.spr is written in .*: 4 sprites \(2 × 2\)/)).toBeVisible();
    const f = written('sheet.spr');
    expect(f.length).toBe(256);
    for (let s = 0; s < 4; s++) {
      expect([...f.slice(s * 64, s * 64 + 9)], `sprite ${s}: nothing where the sheet is seen`).toEqual(new Array(9).fill(0));
      const [white, own, black] = f.slice(s * 64 + 9, s * 64 + 12);
      expect([own, new Set([white, black])], `sprite ${s}`).toEqual([0xaa, new Set([0x55, 0xff])]);
      expect([f[s * 64 + 63] & 0x80, f[s * 64 + 63] & 15], `sprite ${s}: multicolour, in its colour`).toEqual([0x80, OWN[s]]);
    }
  });

  await test.step('the program and its source', async () => {
    await conv(page).getByLabel('What is written').selectOption('prg');
    await write.click();
    await expect(toast(page, /sheet\.prg is written in .*: 4 sprites \(2 × 2\)\. RUN shows them/)).toBeVisible();
    expect([...written('sheet.prg').slice(0, 2)]).toEqual([0x01, 0x08]);
    await conv(page).getByLabel('What is written').selectOption('kickass');
    await write.click();
    await expect(toast(page, /sheet\.asm is written in/)).toBeVisible();
    const text = readFileSync(join(workDir, 'sheet.asm'), 'utf8');
    expect(text).toContain('sheet.png: 4 sprites');
    expect(text).toMatch(/^mat_show:/m);
  });

  await test.step('a fourth colour, in thin lines: one layer cannot draw it, a hires one on top of it can; each layer shown alone', async () => {
    await typePart(page, [140, 60, 24, 21]);
    await expect(count()).toHaveText('1');
    await expect(facts(page)).toContainText('nothing has to be multiplexed');
    await pixels(page);
    expect(Number(await facts(page).locator('[data-diff]').textContent())).toBeGreaterThan(0.2);
    await conv(page).getByRole('button', { name: 'Hires layers: one more' }).click();
    await expect(count()).toHaveText('2');
    await expect(facts(page)).toContainText('2: 1 × 1, 2 on top of each other, 24 × 21 pixels');
    await expect(facts(page).locator('[data-diff]')).toHaveText('0.00');
    await same(page, outlined, 24, 21, 14);
    const look = conv(page).getByRole('radiogroup', { name: 'Which layer is shown' });
    await expect(look.getByRole('radio')).toHaveText(['All', '1', '2']);
    // (the one in front: the two lines, and nothing else)
    await look.getByRole('radio', { name: 'Layer 1' }).click();
    const front = await pixels(page), seen = new Set<string>();
    for (let y = 0; y < 21; y++) for (let x = 0; x < 24; x++) if (front.at(x, y) >= 0) seen.add(`${x}: ${front.at(x, y)}`);
    expect([...seen].sort()).toEqual(['12: 7', '3: 7']);
    await look.getByRole('radio', { name: 'All' }).click();
    await shot(page, 'convert-11-sprite-layers');
  });

  await test.step('eight on a line: with four layers there is room for two columns; a number of one\'s own does not follow the part, until it is asked to', async () => {
    await typePart(page, [70, 40, 48, 42]);
    for (let i = 0; i < 2; i++) await conv(page).getByRole('button', { name: 'Multicolour layers: one more' }).click();
    await expect(count()).toHaveText('16');
    await expect(conv(page)).toContainText('8 of 8 on each line');
    await expect(conv(page).getByRole('button', { name: 'Columns: one more' })).toBeDisabled();
    for (let i = 0; i < 2; i++) await conv(page).getByRole('button', { name: 'Multicolour layers: one less' }).click();
    await conv(page).locator('.pcv-mat [data-c="4"][data-r="3"]').click();
    await expect(field('Columns')).toHaveValue('4');
    await expect(field('Rows')).toHaveValue('3');
    await expect(conv(page).getByLabel('Follow the part marked')).not.toBeChecked();
    await expect(facts(page)).toContainText('24: 4 × 3, 2 on top of each other, 96 × 63 pixels');
    // (the drawing on the edges of the sprites, two by two of them, in both layers at most)
    await expect(facts(page)).toContainText(/(16|20) of them draw nothing/);
    await conv(page).getByLabel('Follow the part marked').check();
    await expect(field('Columns')).toHaveValue('2');
    await expect(field('Rows')).toHaveValue('2');
  });

  await test.step('in the library: one file with both layers and their colours', async () => {
    await typePart(page, [140, 60, 24, 21]);
    await expect(count()).toHaveText('2');
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, 'Added to the library: Sprites\\sheet.mspr')).toBeVisible();
    const items = JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items as { kind: string; file: string; name: string }[];
    expect(items.map(i => [i.kind, i.name, i.file])).toEqual([['sprites', 'sheet', 'sheet.mspr']]);
    const p = readGfxPic(new Uint8Array(readFileSync(join(userData, 'library', 'Sprites', 'sheet.mspr'))));
    if ('problem' in p || p.kind !== 'sprites') throw new Error('not sprites');
    const m = p.mat;
    expect([m.cols, m.rows, m.hires, m.multi, m.bg, m.sprites.length]).toEqual([1, 1, 1, 1, 14, 128]);
    expect([matOwn(m, 0), new Set([matOwn(m, 1), ...m.mc])]).toEqual([7, new Set([0, 1, OWN[0]])]);
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, 'The library has these sprites already: Sprites\\sheet.mspr')).toBeVisible();
  });

  await test.step('into a disk image: the sprites with a load address; a source cannot go there', async () => {
    await conv(page).getByLabel('Where it is written').selectOption('other');
    await expect(conv(page)).toContainText('it cannot go into a disk image');
    await expect(write).toBeDisabled();
    await conv(page).getByLabel('What is written').selectOption('spr');
    await expect(c64(page)).toHaveAttribute('data-fresh', 'true');
    await write.click();
    await expect(toast(page, /SHEET\.SPR is written in gfx\.d64/i)).toBeVisible();
    const disk = new Uint8Array(readFileSync(join(workDir, 'out', 'gfx.d64')));
    expect(containerList(disk, 'd64').items.map(i => [i.name, i.type, i.load])).toEqual([['SHEET.SPR', 'PRG', 0x2000]]);
    expect(containerRead(disk, 'd64', 0).data.length).toBe(2 + 2 * 64);
  });

  await test.step('a photograph: a mat of ten rows; what it is made is remembered', async () => {
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(conv(page).getByRole('radio', { name: 'Sprites' })).toHaveAttribute('aria-checked', 'true');
    await expect(count()).toHaveText('24');
    await conv(page).getByRole('button', { name: 'Hires layers: one less' }).click();
    // (640 × 400 in 192 pixels' width: six rows of eight)
    await expect(count()).toHaveText('48');
    await expect(facts(page)).toContainText('8 sprites used 6 times over');
    await conv(page).getByRole('textbox', { name: 'Rows', exact: true }).fill('10');
    await conv(page).getByRole('textbox', { name: 'Rows', exact: true }).press('Enter');
    await conv(page).getByLabel('How the picture is fitted').selectOption('fill');
    await expect(count()).toHaveText('80');
    const px = await pixels(page);
    expect([px.w, px.h]).toEqual([192, 210]);
    await shot(page, 'convert-12-sprite-mat');
  });
});

test('Convert picture to characters: a drawing of a sheet as a charset and its screen, the charset shown, three files written and the picture in the library with its screen and its colours; a photograph keeps to the characters there may be', async ({ page, workDir, userData }) => {
  writeFileSync(join(workDir, 'sheet.png'), SHEET);
  writeFileSync(join(workDir, 'photo.png'), PHOTO);
  await waitForListing(page);
  await titleButton(page).click();
  await goTo(page, 'Left', workDir);
  await row(files(page, 'Left'), 'sheet.png').dblclick();
  const field = (name: string) => conv(page).getByRole('textbox', { name, exact: true }), count = () => facts(page).locator('[data-count]');

  await test.step('the drawing: six by six cells, the same pixel for pixel', async () => {
    await conv(page).getByRole('radio', { name: 'Chars' }).click();
    await typePart(page, [70, 40, 48, 42]);
    await expect(field('Columns')).toHaveValue('6');
    await expect(field('Rows')).toHaveValue('6');
    await pickSheet(page);
    await conv(page).getByLabel('Background colour').selectOption('14');
    await expect(facts(page)).toContainText('6 × 6 cells, 48 × 48 pixels');
    await expect(facts(page).locator('[data-diff]')).toHaveText('0.00');
    // (from the edge of a cell: its 42 lines are the first of the 48)
    await same(page, drawing, 48, 42, 14);
    await shot(page, 'convert-13-chars');
  });

  await test.step('the charset itself, and its three files', async () => {
    const n = Number(await count().textContent());
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(20);
    await conv(page).getByRole('radio', { name: 'Charset' }).click();
    const set = await pixels(page);
    expect([set.w, set.h]).toEqual([256, 8]);
    await conv(page).getByRole('radio', { name: 'Screen' }).click();
    await conv(page).getByLabel('What is written').selectOption('set');
    await expect(field('The file\'s name')).toHaveValue('sheet.64c');
    await expect(conv(page)).toContainText('And sheet.scr and sheet.col.');
    await conv(page).getByRole('button', { name: 'Convert', exact: true }).click();
    await expect(toast(page, new RegExp(`sheet\\.64c, sheet\\.scr and sheet\\.col are written in .*: ${n} characters, 6 × 6 cells`))).toBeVisible();
    const [chars, screen, color] = ['64c', 'scr', 'col'].map(e => new Uint8Array(readFileSync(join(workDir, `sheet.${e}`))));
    expect([chars[0], chars[1], chars.length, screen.length, color.length]).toEqual([0x00, 0x20, 2 + n * 8, 36, 36]);
    expect(Math.max(...screen)).toBe(n - 1);
    // (the second cell of the second row: all of it in its own colour, the pair of bits 11)
    const cell = 6 + 1;
    expect([...chars.slice(2 + screen[cell] * 8, 10 + screen[cell] * 8)]).toEqual(new Array(8).fill(0xff));
    expect(color[cell] & 7).toBe(OWN[0]);
  });

  await test.step('in the library: the charset, its screen and its colours in one file', async () => {
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, 'Added to the library: Chars\\sheet.mchr')).toBeVisible();
    const p = readGfxPic(new Uint8Array(readFileSync(join(userData, 'library', 'Chars', 'sheet.mchr')))), file = (e: string) => new Uint8Array(readFileSync(join(workDir, `sheet.${e}`)));
    if ('problem' in p || p.kind !== 'chars') throw new Error('not characters');
    expect([p.pic.chars, p.pic.screen, p.pic.color]).toEqual([file('64c').slice(2), file('scr'), file('col')]);
    expect(p.pic.bgs[0]).toBe(14);
    await conv(page).getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(toast(page, 'The library has this picture already: Chars\\sheet.mchr')).toBeVisible();
    await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
  });

  await test.step('a photograph: 256 characters at most, 64 with four backgrounds, and as few as one asks for', async () => {
    await row(files(page, 'Left'), 'photo.png').dblclick();
    await expect(field('Columns')).toHaveValue('40');
    await expect(facts(page)).toContainText('of 256');
    await pixels(page);
    const n = Number(await count().textContent()), off = Number(await facts(page).locator('[data-diff]').textContent());
    expect(n).toBeLessThanOrEqual(256);
    await conv(page).getByLabel('Chars at most').fill('24');
    await expect(count()).toHaveText('24');
    await pixels(page);
    expect(Number(await facts(page).locator('[data-diff]').textContent())).toBeGreaterThan(off);
    await conv(page).getByLabel('Character mode').selectOption('ecm');
    await expect(facts(page)).toContainText('24 of 64');
    await expect(conv(page).getByLabel('Shared colour 4')).toBeVisible();
    await shot(page, 'convert-14-photo-chars');
  });
});
