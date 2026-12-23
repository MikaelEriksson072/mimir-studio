/* The templates that show C64 pictures (spec 10.8): a picture converted in Files is the one the viewer of its mode has
 * chosen, shown as a C64 shows it; added, the picture goes in bitmaps/, the call first in the program, and Mimir's C64
 * shows the picture; another picture converted is shown in its place with one click, without a second call or import.
 * A picture picked from a folder too; a file that is no picture of any mode is said to be none. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { asmRunsIn, openCodeLib, stubDialogs, toast } from './helpers';
import { C64_RGB } from '../../../packages/core/src/c64/rgb-picture';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const win = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const conv = (page: Page) => win(page).getByRole('group', { name: 'Convert picture', exact: true });
const tree = (page: Page) => page.getByRole('tree', { name: 'Files' });

test.use({ start: 'none' });

/** eight bars, 320 × 200, of the C64's colours from `first` on: a portable pixmap */
const bars = (first: number) => Buffer.concat([Buffer.from('P6\n320 200\n255\n', 'latin1'), Buffer.from(Array.from({ length: 320 * 200 }, (_, i) => [...C64_RGB[first + (i % 320) / 40 | 0]]).flat())]);
/** the nearest of the C64's colours to a pixel's */
const nearest = (r: number, g: number, b: number) => C64_RGB.map((c, i) => ({ i, d: (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2 })).sort((x, y) => x.d - y.d)[0].i;

/** a picture of `dir` converted in Files, in `mode`, written beside it (`to` library: put in the library instead) */
async function convert(page: Page, dir: string, name: string, mode: string, to: 'file' | 'library' = 'file'): Promise<void> {
  await page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true }).click();
  const left = win(page).getByRole('region', { name: 'Left side' });
  await left.getByRole('button', { name: 'Go to a path' }).click();
  const ask = win(page).getByRole('dialog', { name: 'Go to a folder' });
  await ask.getByRole('textbox').fill(dir);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(ask).toBeHidden();
  const row = win(page).getByRole('listbox', { name: 'Left side files' }).getByRole('option', { name, exact: true });
  await row.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: /Convert picture…/ }).click();
  await conv(page).getByLabel('Graphics mode').selectOption(mode);
  await expect(conv(page).getByRole('img', { name: 'The picture as a C64 shows it' })).toHaveAttribute('data-fresh', 'true');
  await conv(page).getByRole('button', { name: to === 'library' ? 'Add to library' : 'Convert', exact: true }).click();
  const stem = name.replace(/\..*$/, '');
  await expect(toast(page, to === 'library' ? new RegExp(`Added to the library: Bitmaps.${stem}\\.\\w+`) : new RegExp(`${stem}\\.\\w+ is written in `))).toBeVisible();
  await conv(page).getByRole('button', { name: 'Close', exact: true }).click();
  await win(page).getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(win(page)).toBeHidden();
}

test('a picture converted in Files is shown by the template of its mode: chosen, added with its picture, the call first in the program, shown by Mimir\'s C64; another in its place; one picked from a folder', async ({ workDir: work, app, page }) => {
  test.setTimeout(180_000);
  const dir = join(work, 'show'), pics = join(work, 'pics');
  mkdirSync(dir); mkdirSync(pics);
  writeFileSync(join(dir, 'main.asm'), ['// show: pictures', '', 'BasicUpstart2(start)', '', 'start:  rts', ''].join('\n'));
  writeFileSync(join(pics, 'low.ppm'), bars(0));
  writeFileSync(join(pics, 'high.ppm'), bars(8));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openCodeLib(page);
  await page.getByRole('tablist', { name: 'Libraries' }).getByRole('tab', { name: /^Templates\s*11/ }).click();
  const list = page.getByRole('list', { name: 'The templates' }), editor = page.locator('.scr-editor');
  const picture = list.getByRole('combobox', { name: 'Picture' });
  const chosen = picture.locator('option:checked');
  const lines = (text: RegExp) => editor.locator('.view-line', { hasText: text });
  const drawn = () => list.locator('canvas.at-picture').evaluate((cv: HTMLCanvasElement) => { const c = cv.getContext('2d')!; return Array.from({ length: 8 }, (_, b) => [...c.getImageData(b * 40 + 20, 100, 1, 1).data.slice(0, 3)]); }).then(px => px.map(p => nearest(p[0], p[1], p[2])));

  await test.step('nothing converted yet: the viewer says so, and where pictures come from', async () => {
    await list.getByRole('button', { name: /^Multicolour picture/ }).click();
    await expect(list.getByRole('button', { name: 'Add to the project' })).toBeDisabled();
    await expect(list.getByRole('list', { name: 'What stops it' })).toContainText(/picture yet: convert one in Files \(Convert picture…\), or choose a file: .*\.kla/);
  });

  await test.step('one converted in Files is the one chosen, shown as a C64 shows it', async () => {
    await convert(page, pics, 'low.ppm', 'mc');
    await expect(chosen).toHaveText(`low.kla (converted in Files: pics)`);
    expect(await drawn()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(list).toContainText('Koala Painter');
    await expect(list.getByLabel('The file it adds')).toContainText('low.kla');
    await shot(page, 'picture-template-1');
  });

  await test.step('added: the picture in bitmaps/, the call first in the program, which assembles', async () => {
    await list.getByRole('button', { name: 'Add to the project' }).click();
    await expect(toast(page, /show_multicolour\.asm added with bitmaps\/low\.kla, main\.asm imports it, jsr mc_show put in first in the program/)).toBeVisible();
    expect(readFileSync(join(dir, 'bitmaps', 'low.kla'))).toEqual(readFileSync(join(pics, 'low.kla')));
    await expect(lines(/^start:\s+jsr\smc_show$/)).toHaveCount(1);
    await expect(lines(/^\s+rts$/)).toHaveCount(1);
    await expect(chosen).toHaveText('bitmaps/low.kla (the project\'s)');
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 15_000 });
    await expect(tree(page).getByRole('treeitem', { name: 'show_multicolour.asm' })).toBeVisible();
  });

  await test.step('another converted is shown in its place: the file written anew, one call and one import still', async () => {
    await convert(page, pics, 'high.ppm', 'mc');
    await expect(chosen).toHaveText(`high.kla (converted in Files: pics)`);
    expect(await drawn()).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    await list.getByRole('button', { name: 'Show this picture instead' }).click();
    await expect(toast(page, /show_multicolour\.asm shows bitmaps\/high\.kla now/)).toBeVisible();
    await expect.poll(() => readFileSync(join(dir, 'show_multicolour.asm'), 'utf8')).toContain('bitmaps/high.kla');
    expect(existsSync(join(dir, 'bitmaps', 'high.kla'))).toBe(true);
    await expect(lines(/jsr\smc_show$/)).toHaveCount(1);
    await expect(lines(/^#import\s"show_multicolour\.asm"$/)).toHaveCount(1);
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 15_000 });
    await expect(chosen).toHaveText('bitmaps/high.kla (the project\'s)');
  });

  await test.step('a FLI picture picked from a folder, in the viewer of FLI; a file that is no picture is said to be none', async () => {
    await convert(page, pics, 'low.ppm', 'fli');
    await list.locator('button[aria-expanded="true"]').click();
    await list.getByRole('button', { name: /^FLI picture/ }).click();
    await expect(chosen).toHaveText(`low.fli (converted in Files: pics)`);
    // (named as a program: what it holds says what it is)
    writeFileSync(join(pics, 'named.prg'), readFileSync(join(pics, 'low.fli')));
    writeFileSync(join(pics, 'notes.prg'), 'no picture');
    await stubDialogs(app, { open: [join(pics, 'notes.prg')] });
    await list.getByRole('button', { name: 'File…' }).click();
    await expect(toast(page, /notes\.prg/)).toBeVisible();
    await expect(chosen).toHaveText(`low.fli (converted in Files: pics)`);
    await stubDialogs(app, { open: [join(pics, 'named.prg')] });
    await list.getByRole('button', { name: 'File…' }).click();
    await expect(chosen).toHaveText('named.prg (picked: pics)');
    await expect(list.getByRole('button', { name: 'Add to the project' })).toBeEnabled();
  });

  await test.step('a FLI picture put in the library from Convert picture is the one chosen, and drawn', async () => {
    await convert(page, pics, 'high.ppm', 'fli', 'library');
    expect(existsSync(join(pics, 'high.fli'))).toBe(false);
    await expect(chosen).toHaveText('high (the library\'s)');
    // (the bars are fitted beside the three columns a FLI picture cannot draw: the last is still the last)
    expect((await drawn())[7]).toBe(15);
    await expect(list.getByRole('button', { name: 'Add to the project' })).toBeEnabled();
  });

  await test.step('Run: Mimir\'s C64 shows the picture', async () => {
    const vice = 'C:\\C64\\VICE';
    const roms = !!process.env.C64_ROMS || (() => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } })();
    const jar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
    test.skip(!roms || !jar || !existsSync(jar), 'needs VICE\'s ROMs and KickAss.jar');
    await asmRunsIn(page, 'c64');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /^Mimir's C64 runs main\.prg/)).toBeVisible({ timeout: 60_000 });
    const tab = page.getByRole('tab', { name: 'C64 screen' });
    if (await tab.count()) await tab.click();
    const canvas = page.getByRole('region', { name: 'C64 screen' }).locator('canvas').first();
    // (a bar's colours in the middle of the picture, 32 pixels of border left of it)
    await expect.poll(async () => (await canvas.evaluate((cv: HTMLCanvasElement) => { const c = cv.getContext('2d')!, k = cv.width / 384; return Array.from({ length: 8 }, (_, b) => [...c.getImageData((32 + b * 40 + 20) * k, 136 * k, 1, 1).data.slice(0, 3)]); })).map(p => nearest(p[0], p[1], p[2])), { timeout: 30_000 }).toEqual([8, 9, 10, 11, 12, 13, 14, 15]);
    await shot(page, 'picture-template-2-run');
    await page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: 'Stop' }).click();
  });
});
