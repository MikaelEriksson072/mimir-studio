/* Colour tables in the re-assembler's listing (spec 10, Färgtabeller i listningen): a colour table (the one the
 * analysis found, and one made with Mark as → Colour table in the Inspector's Type) is drawn as its colours in a box
 * under its header, a row each .byte line, the .byte lines kept under it; the cell under the pointer says its colour, a
 * click picks its byte, a drag over the cells selects them; the Inspector plays its rows; it folds with its block,
 * Ctrl+Z takes the mark back, and with pictures off (Settings → General) the box is gone. */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { goTo, headerRow, listing, statusBar, toast, waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

test('colour tables in the listing: drawn as their colours under the header, a click picks a byte, the Inspector plays them, Mark as → Colour table makes one', async ({ page }) => {
  await waitForListing(page);
  // (the listing is virtualized: the build panel folded, so the rows used below are on screen)
  await page.keyboard.press('Control+j');
  await expect(page.locator('section.bottom')).toHaveClass(/collapsed/);
  const boxes = listing(page).locator('.row.k-colours');
  const insp = page.locator('.inspector');
  await goTo(page, 'colors_0939');

  const found = boxes.filter({ has: page.getByLabel(/^Colours \$0939–\$0948: 2 rows$/) });
  await test.step('the colour table the analysis found: a box under its header, its .byte lines under it', async () => {
    await expect(found).toBeVisible();
    await expect(headerRow(page, '0939')).toContainText('Color table');
    const hdr = (await headerRow(page, '0939').boundingBox())!, box = (await found.boundingBox())!;
    expect(Math.abs(box.y - (hdr.y + hdr.height))).toBeLessThan(2);
    expect(box.height % 20).toBe(0);
    // the .byte lines are there still, with their bytes as cells
    await expect(listing(page).locator('.cell[data-a="2361"]')).toBeVisible();
  });

  await test.step('the cell under the pointer says its colour; a click picks its byte, a drag selects bytes', async () => {
    const canvas = found.locator('canvas'), c = (await canvas.boundingBox())!;
    const cell = c.width / 8, row = c.height / 2;
    const at = (k: number, r: number) => ({ x: c.x + (k + 0.5) * cell, y: c.y + (r + 0.5) * row });
    await page.mouse.move(at(3, 0).x, at(3, 0).y);
    await expect(canvas).toHaveAttribute('title', /· \$093c · row 1 of 2, colour 4\n/);
    await page.mouse.click(at(3, 0).x, at(3, 0).y);
    await expect(statusBar(page)).toContainText('sel $093c–$093c (1 B)');
    await expect(listing(page).locator('.cell[data-a="2364"]')).toHaveClass(/\bcur\b/);
    // the second row is the second .byte line
    await page.mouse.click(at(1, 1).x, at(1, 1).y);
    await expect(statusBar(page)).toContainText('sel $0942–$0942 (1 B)');
    await page.mouse.move(at(0, 0).x, at(0, 0).y);
    await page.mouse.down();
    await page.mouse.move(at(5, 0).x, at(5, 0).y, { steps: 5 });
    await page.mouse.up();
    await expect(statusBar(page)).toContainText('sel $0939–$093e (6 B)');
  });

  await test.step('the Inspector plays its rows, a frame each', async () => {
    const player = insp.getByRole('group', { name: 'The colours played' });
    await expect(player).toBeVisible();
    await expect(insp.getByLabel('What the colours are')).toHaveText('2 rows of 8 colours, a row each line: a frame each row, as the program has them.');
    await expect(player.getByRole('status', { name: 'The frame shown' })).toHaveText(/Frame [12] of 2/);
    await expect(insp.getByRole('combobox', { name: 'Type' })).toHaveValue('colours');
  });

  const made = boxes.filter({ has: page.getByLabel(/^Colours \$0939–\$095f: 5 rows$/) });
  await test.step('Mark as → Colour table in the Inspector\'s Type: the text after the table is one, taken into it (Auto merge), drawn so; it folds with its block; Ctrl+Z takes it back', async () => {
    await goTo(page, '$0949');
    await expect(made).toHaveCount(0);
    await insp.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Colour table' });
    await expect(toast(page, /marked as Colour table/)).toBeVisible();
    await expect(headerRow(page, '0949')).toHaveCount(0);
    await expect(headerRow(page, '0939')).toContainText('Color table · colors_0939 · $0939-$095f (39 bytes)');
    await expect(headerRow(page, '0939').locator('.hdr-user')).toBeVisible();
    await expect(made).toBeVisible();
    await expect(insp.getByRole('group', { name: 'The colours played' })).toBeVisible();
    await shot(page, 'listing-colours');
    await headerRow(page, '0939').getByRole('button', { name: 'Fold block' }).click();
    await expect(made).toHaveCount(0);
    await headerRow(page, '0939').getByRole('button', { name: 'Unfold block' }).click();
    await expect(made).toBeVisible();
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(made).toHaveCount(0);
    await expect(headerRow(page, '0949')).toContainText('Text (PETSCII)');
    await expect(found).toBeVisible();
  });

  await test.step('a selection from a row inside the table over the label where it ends: the Inspector marks it as the same type, and the table goes on there', async () => {
    const button = insp.getByRole('button', { name: 'Mark the selection as Colour table' });
    const canvas = found.locator('canvas'), c = (await canvas.boundingBox())!;
    await page.mouse.click(c.x + c.width / 16, c.y + c.height * 0.75);
    await expect(statusBar(page)).toContainText('sel $0941–$0941 (1 B)');
    await expect(button).toHaveCount(0);
    await listing(page).focus();
    await headerRow(page, '0949').click({ modifiers: ['Shift'] });
    await expect(statusBar(page)).toContainText(/sel \$09(39|41)–\$095f/);
    await button.click();
    await expect(toast(page, /\$0941–\$095f marked as Colour table and merged/)).toBeVisible();
    await expect(headerRow(page, '0949')).toHaveCount(0);
    await expect(headerRow(page, '0941')).toHaveCount(0);
    await expect(headerRow(page, '0939')).toContainText('$0939-$095f (39 bytes)');
    await expect(made).toBeVisible();
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(headerRow(page, '0949')).toContainText('Text (PETSCII)');
  });

  await test.step('with pictures off the boxes are gone; the table is .byte lines', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'General' }).click();
    await page.getByLabel(/Show graphics as pictures in the listing/).uncheck();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(boxes).toHaveCount(0);
    await expect(headerRow(page, '0939')).toContainText('Color table');
  });
});
