/* A picture of characters or of sprites in the library as one file with its colours (spec 10.6, Mimirs bildfiler). The user:
 * "har du några förslag på hur man skall göra med färgdata, exempel: vi har konvertera en bild till en charset. Vi lägger till den i library, men
 * $d800- kommer inte med. ... Eget format, båda. En fil per bild för tecken och sprites, med export till vanliga filer." Shown whole,
 * its charset or a layer alone; exported as ordinary files; put in an Assembler project's source with its parts. (That
 * Convert picture saves them: picture-convert.spec.ts.) */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { charRgba, charsetRgba, convertChars, convertSprites, matRgba, writeGfxPic, type CharPicture, type Rgba } from '@mimir/core';
import { expect, test } from './fixtures';
import { stubDialogs, toast, waitForListing } from './helpers';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
/** rings of colours over colours that change across and down it */
const PHOTO: Rgba = (() => {
  const width = 320, height = 200, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const ring = Math.hypot(x - 170, y - 95) % 40 < 20;
    data.set([ring ? 255 - x * 0.8 : y * 1.27, ring ? y * 1.27 : 128 + 127 * Math.sin(x / 17 + y / 9), ring ? x * 0.8 : 255 - y, 255], (y * width + x) * 4);
  }
  return { width, height, data };
})();
const TITLE: CharPicture = convertChars(PHOTO, { mode: 'multi', fit: 'stretch' }).pic, LOGO = convertChars(PHOTO, { mode: 'ecm', cols: 20, rows: 9, fit: 'stretch' }).pic;
const HERO = convertSprites(PHOTO, { cols: 4, rows: 3, hires: 1, multi: 1, fit: 'stretch' }).mat;
const sum = (d: ArrayLike<number>) => { let h = 0; for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0; return h; };
const seen = (cv: Locator) => cv.evaluate((el: HTMLCanvasElement) => { const d = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data; let h = 0; for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0; return h; });
const card = (page: Page, name: string) => page.locator('.lib-tab .lib-card').filter({ has: page.locator('.lib-card-name', { hasText: new RegExp(`^${name}$`) }) });
/** the three pictures in the library's folder, put there by hand */
const fill = (userData: string) => {
  for (const [folder, file, bytes] of [['Chars', 'title.mchr', writeGfxPic({ kind: 'chars', pic: TITLE })], ['Chars', 'logo.mchr', writeGfxPic({ kind: 'chars', pic: LOGO })], ['Sprites', 'hero.mspr', writeGfxPic({ kind: 'sprites', mat: HERO })]] as const) {
    mkdirSync(join(userData, 'library', folder), { recursive: true });
    writeFileSync(join(userData, 'library', folder, file), bytes);
  }
};
/** the message box of the main process answered (0: its first button); what it asked */
const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, r) => {
  const g = globalThis as unknown as { asked?: string[] };
  (dialog as unknown as Record<string, unknown>).showMessageBox = async (...args: unknown[]) => { (g.asked ??= []).push((args[args.length - 1] as { message: string }).message); return { response: r }; };
}, response);
const asked = (app: ElectronApplication) => app.evaluate(() => { const g = globalThis as unknown as { asked?: string[] }, a = g.asked ?? []; g.asked = []; return a; });

test('a picture of characters and one of sprites: whole in their own colours, their charset and layers, what is where, exported as ordinary files', async ({ app, page, userData, workDir }) => {
  fill(userData);
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  const show = page.locator('.lib-show'), big = show.locator('canvas.lib-big-pic'), tab = page.locator('.lib-tab');

  await test.step('the cards have the pictures as they are, not a row of characters', async () => {
    await expect(card(page, 'title')).toContainText(`40 × 25 characters, multicolour, ${TITLE.chars.length / 8} in the set`);
    expect(await seen(card(page, 'title').locator('canvas'))).toBe(sum(charRgba(TITLE).data));
    expect(await seen(card(page, 'logo').locator('canvas'))).toBe(sum(charRgba(LOGO).data));
    await expect(card(page, 'hero')).toContainText('4 × 3 sprites in 2 layers, hires over multicolour');
    expect(await seen(card(page, 'hero').locator('canvas'))).toBe(sum(matRgba(HERO).data));
    await tab.getByRole('tab', { name: /^Chars/ }).click();
    await shot(page, 'library-gfx-1-cards');
  });

  await test.step('characters: the picture, its charset, the character of a cell with its colour; no colours to choose', async () => {
    await card(page, 'title').click();
    expect(await seen(big)).toBe(sum(charRgba(TITLE).data));
    await expect(show.getByRole('checkbox', { name: 'Multicolor' })).toHaveCount(0);
    const box = (await big.boundingBox())!;
    await big.click({ position: { x: box.width * (7.5 / 40), y: box.height * (3.5 / 25) } });
    const k = TITLE.screen[3 * 40 + 7];
    await expect(show.getByRole('status')).toContainText(`Row 4, column 8: char $${k.toString(16).padStart(2, '0')}`);
    await shot(page, 'library-gfx-2-chars');
    await show.getByRole('radio', { name: 'Charset' }).click();
    expect(await seen(big)).toBe(sum(charsetRgba(TITLE).data));
    await expect(show.getByRole('status')).toHaveCount(0);
    await shot(page, 'library-gfx-3-charset');
  });

  await test.step('in its real size', async () => {
    await show.getByRole('button', { name: 'Real size' }).click();
    const real = page.getByRole('dialog', { name: 'title as a C64 shows it' });
    expect(await seen(real.getByRole('img'))).toBe(sum(charRgba(TITLE).data));
    await page.keyboard.press('Escape');
    await expect(real).toBeHidden();
    await expect(show).toBeVisible();
  });

  await test.step('exported: the charset, the screen and the colours as three files; those there already are asked about', async () => {
    const out = join(workDir, 'out');
    mkdirSync(out);
    await answer(app, 1);
    await stubDialogs(app, { save: join(out, 'cat.64c') });
    await show.getByLabel('What it is exported as').selectOption('set');
    await show.getByRole('button', { name: 'Export…' }).click();
    await expect(toast(page, /^Exported .*cat\.64c, cat\.scr, cat\.col$/)).toBeVisible();
    const has = () => ['64c', 'scr', 'col'].map(e => [...readFileSync(join(out, `cat.${e}`))]);
    expect(has()).toEqual([[0x00, 0x20, ...TITLE.chars], [...TITLE.screen], [...TITLE.color]]);
    expect(await asked(app)).toEqual([]);
    writeFileSync(join(out, 'cat.scr'), 'mine');
    writeFileSync(join(out, 'cat.64c'), 'mine too');
    await show.getByRole('button', { name: 'Export…' }).click();
    await expect.poll(() => asked(app)).toEqual(['cat.scr and cat.col are there already. Replace them?']);
    // (No: nothing is written, the first file neither)
    expect(['64c', 'scr'].map(e => readFileSync(join(out, `cat.${e}`), 'utf8'))).toEqual(['mine too', 'mine']);
    await answer(app, 0);
    await show.getByRole('button', { name: 'Export…' }).click();
    await expect.poll(() => has()[1].length).toBe(1000);
    expect(has()[0].length).toBe(2 + TITLE.chars.length);
    // the program that shows it, and a source
    await stubDialogs(app, { save: join(out, 'cat.prg') });
    await show.getByLabel('What it is exported as').selectOption('prg');
    await show.getByRole('button', { name: 'Export…' }).click();
    await expect.poll(() => existsSync(join(out, 'cat.prg'))).toBe(true);
    expect([...readFileSync(join(out, 'cat.prg')).subarray(0, 2)]).toEqual([1, 8]);
  });

  await test.step('sprites: a layer alone, the sprite of a place, the layer exported', async () => {
    await tab.getByRole('tab', { name: /^Sprites/ }).click();
    await card(page, 'hero').click();
    expect(await seen(big)).toBe(sum(matRgba(HERO).data));
    // (what was exported last, a program, is what this one starts with)
    await expect(show.getByLabel('What it is exported as')).toHaveValue('prg');
    await show.getByRole('radio', { name: 'Layer 2' }).click();
    expect(await seen(big)).toBe(sum(matRgba(HERO, 'pepto', 1).data));
    const box = (await big.boundingBox())!;
    await big.click({ position: { x: box.width * (1.5 / 4), y: box.height * (2.5 / 3) } });
    await expect(show.getByRole('status')).toContainText('Row 3, column 2, layer 2: sprite $15');
    await shot(page, 'library-gfx-4-sprites');
    await stubDialogs(app, { save: join(workDir, 'out', 'back.spr') });
    await show.getByLabel('What it is exported as').selectOption('layer');
    await show.getByRole('button', { name: 'Export…' }).click();
    await expect.poll(() => existsSync(join(workDir, 'out', 'back.spr'))).toBe(true);
    expect([...readFileSync(join(workDir, 'out', 'back.spr'))]).toEqual([...HERO.sprites.slice(12 * 64)]);
  });

  await test.step('renamed, and imported again: known by all of its file', async () => {
    await show.getByRole('button', { name: 'Rename' }).click();
    await show.getByLabel('Its name').fill('Viking');
    await page.keyboard.press('Enter');
    await expect(toast(page, 'Renamed: Sprites\\Viking.mspr')).toBeVisible();
    const from = join(workDir, 'hero.mspr'), other = join(workDir, 'other.mspr');
    writeFileSync(from, writeGfxPic({ kind: 'sprites', mat: HERO }));
    writeFileSync(other, writeGfxPic({ kind: 'sprites', mat: { ...HERO, bg: (HERO.bg + 1) & 15 } }));
    await stubDialogs(app, { open: [from, other] });
    await tab.getByRole('button', { name: 'Import…' }).click();
    await expect(toast(page, 'Imported to the library: 1 sprite set. In the library already: hero.mspr')).toBeVisible();
    await expect(card(page, 'other')).toContainText('4 × 3 sprites in 2 layers');
  });
});

test.describe('in an Assembler project', () => {
  test.use({ start: 'none' });
  test('Insert block puts a picture\'s parts in as blocks with labels: characters with their screen and colours, the sprites of a layer, at a place of the memory', async ({ app, page, userData, workDir }) => {
    fill(userData);
    const dir = join(workDir, 'pics'), file = join(dir, 'main.asm');
    mkdirSync(dir);
    writeFileSync(file, ['BasicUpstart2(start)', '* = $0810 "Program"', 'start:  lda #1', '        jmp start', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    const check = page.locator('.scr-check'), disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    await expect(check).toContainText('Ready');
    const insert = page.getByRole('dialog', { name: 'Insert block' }), what = insert.getByRole('group', { name: 'What of the picture' });
    const end = async () => { await page.locator('.scr-editor .inputarea').focus(); await page.keyboard.press('Control+End'); };

    await test.step('from the Library tab: the characters, their screen and their colours', async () => {
      await end();
      await page.getByRole('tab', { name: 'Library', exact: true }).click();
      await card(page, 'title').click();
      await page.locator('.lib-detail').getByRole('button', { name: 'Insert in the source…' }).click();
      await expect(insert.getByRole('radio', { name: 'Charset', exact: true })).toBeChecked();
      await expect(insert.locator('.lib-row')).toHaveCount(2);
      await expect(insert.locator('.lib-row[aria-selected="true"]')).toContainText('40 × 25 characters');
      await expect(insert.getByLabel('What the block is')).toContainText(`${TITLE.chars.length / 8} chars`);
      await expect(insert.getByLabel('What the block is')).toContainText('and the screen and its colours');
      await expect(insert.getByRole('checkbox', { name: 'Multicolour' })).toHaveCount(0);
      expect(await seen(insert.locator('.ab-what canvas'))).toBe(sum(charRgba(TITLE).data));
      await shot(page, 'library-gfx-5-insert');
      await what.getByRole('checkbox').uncheck();
      expect(await seen(insert.locator('.ab-what canvas'))).toBe(sum(charsetRgba(TITLE).data));
      await expect(insert.getByLabel('What the block is')).not.toContainText('screen');
      await what.getByRole('checkbox').check();
      await insert.getByRole('button', { name: 'Insert at…' }).click();
      const at = page.getByRole('dialog', { name: /^Insert the charset title at…/ });
      await expect(at).toContainText('The charset takes 2.0 KB, with 2.0 KB of its screen and colours after it, and goes in main.asm');
      await at.getByRole('textbox', { name: 'Begins at' }).fill('$2000');
      await shot(page, 'library-gfx-6-insert-at');
      await at.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect(insert).toBeHidden();
      await expect.poll(disk).toMatch(/\/\/ @block charset multicolor\ntitle:\n/);
      const text = disk();
      for (const l of ['// @block screen\ntitle_screen:\n', '// @block screen\ntitle_screen_colors:\n', '.label title_screen_background = ', '.label title_screen_bg1 = ', '.label title_screen_bg2 = ']) expect(text).toContain(l);
      await expect(check).toContainText('Ready');
    });

    await test.step('the screen editor opens it, its characters in its colours', async () => {
      const n = disk().split('\n').indexOf('title_screen:');
      await page.locator('.scr-editor .inputarea').focus();
      await page.keyboard.press('Control+g');
      await page.keyboard.type(String(n + 1));
      await page.keyboard.press('Enter');
      await page.locator('.asm-toolbar').getByRole('button', { name: 'Screen editor' }).click();
      const win = page.getByRole('dialog', { name: 'Screen editor' });
      await expect(win).toBeVisible();
      await expect(win.getByLabel('Screen mode')).toHaveValue('mc');
      // (its own characters: the ROM's two sets are not to choose between)
      await expect(win.getByRole('checkbox', { name: 'Lower case set' })).toBeDisabled();
      expect(await seen(win.locator('canvas').first())).toBe(sum(charRgba(TITLE).data));
      await shot(page, 'library-gfx-7-screen-editor');
      await page.keyboard.press('Escape');
      await expect(win).toBeHidden();
    });

    await test.step('one layer of the sprites with their colours, as a file of the project; its labels are the block\'s own', async () => {
      await end();
      await page.getByRole('button', { name: 'Insert block' }).click();
      await insert.getByRole('radio', { name: 'Sprites', exact: true }).click();
      await insert.getByRole('radio', { name: 'From the library' }).check();
      await insert.locator('.lib-row').filter({ hasText: 'hero' }).click();
      await what.getByLabel('Layer').selectOption('1');
      await expect(insert.getByLabel('What the block is')).toContainText('12 sprites');
      expect(await seen(insert.locator('.ab-what canvas'))).toBe(sum(matRgba(HERO, 'pepto', 1).data));
      await insert.getByRole('radio', { name: /^A file of the project/ }).check();
      await expect(insert).toContainText('sprites/hero.bin');
      await shot(page, 'library-gfx-8-insert-layer');
      await insert.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect.poll(disk).toContain('.import binary "sprites/hero.bin", 0, 768');
      expect(disk()).toMatch(/\/\/ @block sprite multicolor\nhero:/);
      expect(disk()).toMatch(/\/\/ @block data colours=4\nhero_colors:\n/);
      await expect(check).toContainText('Ready');
      const bytes = readFileSync(join(dir, 'sprites', 'hero.bin'));
      expect([...bytes.subarray(0, 768)]).toEqual([...HERO.sprites.slice(768)]);
      expect([...bytes.subarray(768, 780)]).toEqual(Array.from({ length: 12 }, (_, i) => HERO.sprites[768 + i * 64 + 63] & 15));
    });
  });
});
