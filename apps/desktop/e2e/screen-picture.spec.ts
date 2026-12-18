/* A picture of the C64 screen (spec 10.3): the camera in the screen's head takes the screen as it is and saves it on
 * the computer in the formats the Graphics tab saves a bitmap in: an image (PNG), a Koala Painter or Art Studio
 * picture, the bitmap's bytes and its source. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { dialogOptions, listing, stubDialogs, toast, waitForListing } from './helpers';

/** 10 SYS2061: a multicolour bitmap with all four colours in every cell, then a loop
 *    080d lda #$3b / sta $d011 / lda #$18 / sta $d016 / sta $d018 / lda #0 / sta $d021 / sta $fb / lda #$20 / sta $fc
 *    0825 ldx #$20 / ldy #0 / lda #$1b / 082b sta ($fb),y / iny / bne $082b / inc $fc / dex / bne $082b   (the bitmap
 *    at $2000: every byte %00 01 10 11)
 *    0835 ldx #0 / 0837 lda #$25 / sta $0400,x … $0700,x / lda #7 / sta $d800,x … $db00,x / inx / bne $0837  (red and
 *    green in the screen matrix, yellow in colour RAM, black the background)
 *    0856 jmp $0856 */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x3b, 0x8d, 0x11, 0xd0, 0xa9, 0x18, 0x8d, 0x16, 0xd0, 0x8d, 0x18, 0xd0, 0xa9, 0x00, 0x8d, 0x21, 0xd0, 0x85, 0xfb, 0xa9, 0x20, 0x85, 0xfc,
  0xa2, 0x20, 0xa0, 0x00, 0xa9, 0x1b, 0x91, 0xfb, 0xc8, 0xd0, 0xfb, 0xe6, 0xfc, 0xca, 0xd0, 0xf6,
  0xa2, 0x00, 0xa9, 0x25, 0x9d, 0x00, 0x04, 0x9d, 0x00, 0x05, 0x9d, 0x00, 0x06, 0x9d, 0x00, 0x07,
  0xa9, 0x07, 0x9d, 0x00, 0xd8, 0x9d, 0x00, 0xd9, 0x9d, 0x00, 0xda, 0x9d, 0x00, 0xdb, 0xe8, 0xd0, 0xe1,
  0x4c, 0x56, 0x08];

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const all = (b: Uint8Array, from: number, n: number, v: number) => b.subarray(from, from + n).every(x => x === v);

/** The run paused in the program's loop at $0856, where the bitmap, the screen and colour RAM are all written: a pause
 *  that finds it earlier (the window is quick, the program still draws) runs on and pauses again. */
async function pausedInLoop(page: Page): Promise<void> {
  const pause = page.getByRole('button', { name: 'Pause' }).first();
  await expect(async () => {
    if (!(await pause.isVisible())) { await page.keyboard.press('Control+Enter'); await expect(pause).toBeVisible({ timeout: 2000 }); }
    await page.waitForTimeout(150);
    await pause.click({ timeout: 2000 });
    await expect(listing(page).locator('.row.at-pc .adr')).toHaveText('0856', { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
}

test('a picture of the whole C64\'s screen, taken while it runs, is saved as a PNG and as a Koala Painter and an Art Studio picture', async ({ app, page, workDir }) => {
  test.setTimeout(120_000);
  const file = join(workDir, 'mcbitmap.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded mcbitmap.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const camera = screen.getByRole('button', { name: 'Take a picture of the screen' });
  const menu = page.getByRole('menu', { name: 'Save the picture of the screen as' });
  const item = (name: RegExp) => menu.getByRole('menuitem', { name });
  const showScreen = async () => { const tab = page.getByRole('tab', { name: 'C64 screen' }); if (await tab.count()) await tab.click(); };
  /** the camera clicked until the picture is the program's bitmap (the run draws it in its first frames) */
  const take = async () => {
    await expect(async () => {
      if (await menu.isVisible()) await page.keyboard.press('Escape');
      await camera.click();
      await expect(menu).toBeVisible({ timeout: 1000 });
      // (the screen's four colours in each cell: a multicolour picture, Koala Painter's first; hires leaves some out)
      await expect(menu.getByRole('menuitem').nth(1)).toHaveText('Koala Painter picture, multicolour (.kla)', { timeout: 1000 });
      await expect(item(/^Art Studio picture, hires \(\.art\)/)).toContainText('pixels differ', { timeout: 1000 });
    }).toPass({ timeout: 30_000 });
  };

  await test.step('Debug in the whole C64 and run: the camera in the screen\'s head offers the formats, the best first', async () => {
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(listing(page).locator('.row.at-pc .adr')).toHaveText('080d', { timeout: 30_000 });
    await showScreen();
    await page.keyboard.press('Control+Enter');
    await expect(page.getByRole('button', { name: 'Pause' }).first()).toBeVisible();
    // (the picture is taken while it runs, once the program has drawn all of it)
    await pausedInLoop(page);
    await page.keyboard.press('Control+Enter');
    await expect(page.getByRole('button', { name: 'Pause' }).first()).toBeVisible();
    await take();
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Image as shown here (.png)', 'Koala Painter picture, multicolour (.kla)', /^Art Studio picture, hires \(\.art\)/,
      'Bitmap as raw bytes, multicolour (.bin)', 'Bitmap with its load address $2000, multicolour (.prg)', 'Kick Assembler source, .byte rows, multicolour (.asm)',
    ]);
    await expect(menu).toContainText(/Taken at \d\d:\d\d:\d\d/);
    await shot(page, 'screen-picture-1-menu');
  });

  await test.step('as a Koala Painter picture: the bitmap, the screen matrix, colour RAM and the background the program wrote', async () => {
    const out = join(workDir, 'shot.kla');
    await stubDialogs(app, { save: out });
    await item(/^Koala Painter/).click();
    await expect(menu).toBeHidden();
    await expect(toast(page, `Saved ${out} (10003 bytes): the same pixel for pixel`)).toBeVisible();
    const b = readFileSync(out);
    expect(b.length).toBe(10003);
    expect([b[0], b[1]]).toEqual([0x00, 0x60]);
    expect(all(b, 2, 8000, 0x1b)).toBe(true);
    expect(all(b, 8002, 1000, 0x25)).toBe(true);
    expect(all(b, 9002, 1000, 0x07)).toBe(true);
    expect(b[10002]).toBe(0);
    const o = (await dialogOptions(app)).pop()!;
    expect(o.title).toBe('Save the picture of the C64 screen');
    expect(o.defaultPath).toMatch(/c64screen_\d{8}_\d{6}\.kla$/);
  });

  await test.step('as a PNG: the screen as shown, the border with it, 384 × 272', async () => {
    await take();
    const out = join(workDir, 'shot.png');
    await stubDialogs(app, { save: out });
    await item(/^Image as shown here/).click();
    await expect(toast(page, `Saved ${out}`)).toBeVisible();
    const b = readFileSync(out);
    expect([...b.subarray(1, 4)].map(c => String.fromCharCode(c)).join('')).toBe('PNG');
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([384, 272]);
  });

  await test.step('as an Art Studio picture: hires, two colours a cell, and it says how many pixels that leaves out', async () => {
    await take();
    const out = join(workDir, 'shot.art');
    await stubDialogs(app, { save: out });
    await item(/^Art Studio/).click();
    await expect(toast(page, /^Saved .*shot\.art \(9009 bytes\): [\d,]+ of its 64,000 pixels are not the screen's colour \(a hires bitmap's cell of 8 × 8 pixels has two colours\)/)).toBeVisible();
    const b = readFileSync(out);
    expect(b.length).toBe(9009);
    expect([b[0], b[1]]).toEqual([0x00, 0x20]);
  });

  await test.step('as source: the bitmap, the screen matrix, colour RAM and the background under their labels', async () => {
    await take();
    const out = join(workDir, 'shot.asm');
    await stubDialogs(app, { save: out });
    await item(/^Kick Assembler source/).click();
    await expect(toast(page, `Saved ${out}`)).toBeVisible();
    const src = readFileSync(out, 'utf8'), label = /^\/\/ (c64screen_\d{8}_\d{6}): \$2000-\$3f3f, 8000 bytes \(a bitmap\)/.exec(src)?.[1];
    expect(label).toBeTruthy();
    for (const l of ['', '_screen', '_colors', '_background']) expect(src).toContain(`\n${label}${l}:\n`);
    expect(src).toContain(`\n${label}_screen:\n        .byte ${Array(40).fill('$25').join(',')}\n`);
    expect(src).toContain(`\n${label}_background:\n        .byte $00\n`);
  });

  await test.step('a click outside or Esc closes the menu with nothing saved', async () => {
    await take();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(camera).toBeFocused();
    await camera.click();
    await expect(menu).toBeVisible();
    // (a click under the picture, where the menu does not reach)
    await screen.locator('.c64s-keys').click();
    await expect(menu).toBeHidden();
    await page.getByRole('button', { name: 'Pause' }).first().click();
  });
});

test('a picture of a script\'s C64 screen: its text in hires, the same pixel for pixel', async ({ app, page, workDir }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText('screen.border = "black";\nscreen.print("HELLO");\n');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByLabel('Text on the C64 screen')).toContainText('HELLO');
  await screen.getByRole('button', { name: 'Take a picture of the screen' }).click();
  const menu = page.getByRole('menu', { name: 'Save the picture of the screen as' });
  // (a text screen has two colours in a cell: hires first)
  await expect(menu.getByRole('menuitem').nth(1)).toHaveText('Art Studio picture, hires (.art)');
  const out = join(workDir, 'text.art');
  await stubDialogs(app, { save: out });
  await menu.getByRole('menuitem', { name: /^Art Studio/ }).click();
  await expect(toast(page, `Saved ${out} (9009 bytes): the same pixel for pixel`)).toBeVisible();
  const b = readFileSync(out);
  // H on the background: light blue on blue; a cell with no character is the background alone; the border black
  expect(b[2 + 8000]).toBe(0xe6);
  expect(b[2 + 8000 + 39]).toBe(0x66);
  expect(b[2 + 9000]).toBe(0);
});


test('a script takes the debugger\'s C64 screen (debug.live.picture()) and saves it with pictures as a Koala Painter picture and a PNG', async ({ app, page, workDir }) => {
  test.setTimeout(120_000);
  const file = join(workDir, 'mcbitmap.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded mcbitmap.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const editor = page.locator('.scr-editor:visible');
  const printed = page.getByLabel('What the run printed');
  const made = page.getByRole('list', { name: 'Files the run made' });

  await test.step('Debug in the whole C64, run on to the loop and paused: the bitmap is drawn', async () => {
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(listing(page).locator('.row.at-pc .adr')).toHaveText('080d', { timeout: 30_000 });
    await page.keyboard.press('Control+Enter');
    await expect(page.getByRole('button', { name: 'Pause' }).first()).toBeVisible();
    await pausedInLoop(page);
  });

  await test.step('pictures. lists what it has; the script reads the picture, makes it a bitmap and saves it twice', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('pictures.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['save', 'file', 'bitmap', 'compare', 'crop', 'read', 'draw', 'formats']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const p = debug.live.picture(), b = pictures.bitmap(p);',
      'print(p.width, p.height, p.x, p.y, b.mc, b.off, b.background, hex(b.bitmap[0], 2), hex(b.screen[0], 2), b.colorRam[0]);',
      'const k = pictures.save(p, "shot.kla"), png = pictures.save(p, "shot.png");',
      'print(k.format, k.size, k.off, png.format, png.size > 100);',
      'print(pictures.compare(pictures.crop(p), pictures.draw(b)).same);',
    ].join('\n') + '\n');
    await page.locator('button.scr-run:visible').click();
    await expect(printed).toHaveText('384 272 32 35 true 0 0 $1b $25 7\nkoala 10003 0 png true\ntrue', { timeout: 30_000 });
    await expect(made.getByRole('listitem')).toHaveText([/^shot\.kla10003 bytesSave…$/, /^shot\.png\d+ bytesSave…$/]);
  });

  await test.step('Save… writes the Koala Painter picture as the camera does: the bitmap, the screen matrix, colour RAM and the background', async () => {
    const out = join(workDir, 'shot.kla');
    await stubDialogs(app, { save: out });
    await made.getByRole('listitem').first().getByRole('button', { name: 'Save…' }).click();
    await expect.poll(() => { try { return readFileSync(out).length; } catch { return 0; } }, { timeout: 10_000 }).toBe(10003);
    const b = readFileSync(out);
    expect([b[0], b[1]]).toEqual([0x00, 0x60]);
    expect(all(b, 2, 8000, 0x1b)).toBe(true);
    expect(all(b, 8002, 1000, 0x25)).toBe(true);
    expect(all(b, 9002, 1000, 0x07)).toBe(true);
    expect(b[10002]).toBe(0);
    await shot(page, 'screen-picture-3-script');
  });
});
