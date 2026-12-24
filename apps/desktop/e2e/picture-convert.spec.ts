/* Convert picture in the file manager (spec 13.5w): a picture of this computer's right-clicked and converted to a C64
 * picture. A picture that is a C64 picture already (bars of the C64's colours) comes out the same, pixel for pixel,
 * and its Koala file holds it; the mode, the file's format, the dither and the colours are chosen while the picture
 * is shown; the file is written beside the picture, on the other side, and into a disk image; several pictures marked
 * are converted at once; Add to library puts them in the library, a FLI picture too; a picture the core decodes itself (a PPM) is read too. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { toast, waitForListing } from './helpers';
import { containerList, containerNew, containerRead } from '../../../packages/core/src/c64/container';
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
