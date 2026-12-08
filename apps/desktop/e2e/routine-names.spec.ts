/* Routine names from what the code does (spec 8.9b): the listing calls a routine by what it does, the Inspector's Why
 * says what in the code gave the name, the user's name wins (also when given to another routine), and the setting
 * turns it off. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { goTo, listing, statusBar, stubDialogs, toast, waitForListing } from './helpers';

/** 10 SYS2061: two calls, then a jump to itself
 *    080d jsr $0816 / 0810 jsr $082a / 0813 jmp $0813
 *    0816 ldx #0 / lda #$20 / sta $0400,x / sta $0500,x / sta $0600,x / sta $06e8,x / inx / bne / rts   (spaces over the screen)
 *    082a lda $d012 / cmp #$ff / bne $082a / rts                                                          (a raster line waited for) */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0x20, 0x16, 0x08, 0x20, 0x2a, 0x08, 0x4c, 0x13, 0x08,
  0xa2, 0x00, 0xa9, 0x20, 0x9d, 0x00, 0x04, 0x9d, 0x00, 0x05, 0x9d, 0x00, 0x06, 0x9d, 0xe8, 0x06, 0xe8, 0xd0, 0xf1, 0x60,
  0xad, 0x12, 0xd0, 0xc9, 0xff, 0xd0, 0xf9, 0x60];

test('routines are named by what they do: the listing, the Inspector\'s Why, the user\'s names first, and the setting', async ({ app, page, workDir }) => {
  await waitForListing(page);
  const file = join(workDir, 'names.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded names.prg at $0801')).toBeVisible();
  const why = page.locator('.inspector .why-name');

  await test.step('the calls name the routines, and the Inspector says why', async () => {
    await expect(listing(page)).toContainText('jsr clear_screen');
    await expect(listing(page)).toContainText('jsr wait_raster');
    await goTo(page, 'clear_screen');
    await expect(statusBar(page)).toContainText('$0816 · clear_screen');
    await expect(why).toHaveText('Named clear_screen by what it does: its loop stores $20 to the screen at $0400-$07e7');
    await goTo(page, 'wait_raster');
    await expect(statusBar(page)).toContainText('$082a · wait_raster');
    await expect(why).toHaveText('Named wait_raster by what it does: it reads $d012 (the raster line) in a loop until it is $ff');
  });

  await test.step('the user\'s name wins: given to another routine, the one named by its code has its address name again', async () => {
    await page.keyboard.press('n');
    const input = page.getByLabel('Label at $082a');
    await input.fill('clear_screen');
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(toast(page, 'Renamed to clear_screen; all references updated')).toBeVisible();
    await expect(listing(page)).toContainText('jsr sub_0816');
    await expect(statusBar(page)).toContainText('$082a · clear_screen');
    // the user's name has no Why of its own
    await expect(why).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(listing(page)).toContainText('jsr clear_screen');
    await expect(listing(page)).toContainText('jsr wait_raster');
  });

  await test.step('off in the settings: the address names', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Analysis', exact: true }).click();
    await page.getByLabel('Name routines by what they do').uncheck();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await expect(listing(page)).toContainText('jsr sub_0816');
    await expect(listing(page)).toContainText('jsr sub_082a');
    await goTo(page, '$0816');
    await expect(why).toHaveCount(0);
  });
});
