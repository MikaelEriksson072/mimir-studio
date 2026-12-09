/* The list of breakpoints (spec 13.2e): every stop of Mimir's debugger in a tab of the bottom panel (Ctrl+Alt+B). Each
 * can be named, switched off without being removed, gone to and removed; one that is off is drawn hollow in the listing
 * and the debugger runs past it. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { goTo, listing, stubDialogs, toast, waitForListing } from './helpers';

/** 10 SYS2061: X counted to 3 through a routine that stores it in the byte after it, then A printed with the KERNAL's
 *  CHROUT, and back to BASIC
 *    080d ldx #0 / 080f jsr $081c / 0812 cpx #3 / 0814 bne $080f / 0816 lda #$41 / 0818 jsr $ffd2 / 081b rts
 *    081c inx / 081d stx $0821 / 0820 rts / 0821 .byte 0 */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa2, 0x00, 0x20, 0x1c, 0x08, 0xe0, 0x03, 0xd0, 0xf9, 0xa9, 0x41, 0x20, 0xd2, 0xff, 0x60,
  0xe8, 0x8e, 0x21, 0x08, 0x60, 0x00];

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const pcAdr = (page: Page) => listing(page).locator('.row.at-pc .adr');
const rowAt = (page: Page, adr: string) => listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });

test('the list of breakpoints: every stop of the debugger\'s in a tab of the bottom panel, named, switched off and on, gone to and removed; the debugger runs past one that is off', async ({ app, page, workDir }) => {
  const file = join(workDir, 'count.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const rows = table.locator('tbody tr');
  const row = (key: number | string) => table.locator(`tbody tr[data-key="${key}"]`);
  const tab = page.getByRole('tab', { name: /^Breakpoints/ });

  await test.step('the tab is there with no breakpoint, and says how one is set', async () => {
    await tab.click();
    await expect(list).toContainText('No breakpoints yet');
    await expect(list).toContainText('0 stops');
  });

  await test.step('breakpoints set in the listing are its rows; Ctrl+Alt+B shows the list with the keyboard on the row of the cursor\'s line', async () => {
    await page.getByRole('tab', { name: 'Analysis log' }).click();
    await goTo(page, '081c');
    await page.keyboard.press('F8');
    await expect(toast(page, 'Breakpoint at $081c')).toBeVisible();
    await goTo(page, '0816');
    await page.keyboard.press('F8');
    await expect(toast(page, 'Breakpoint at $0816')).toBeVisible();
    await page.keyboard.press('Control+Alt+b');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(rows).toHaveCount(2);
    await expect(tab).toContainText('2');
    await expect(table.locator('tbody tr:focus')).toHaveAttribute('data-key', String(0x0816));
    // each row: its address, where that is in words, and the instruction there
    await expect(row(0x0816)).toContainText('$0816');
    await expect(row(0x0816)).toContainText('lda #$41');
    await expect(row(0x081c)).toContainText('inx');
    await expect(row(0x0816)).toContainText('every time');
    await expect(row(0x0816)).toHaveClass(/\bcur\b/);
  });

  await test.step('a name: written in the row (F2, or a click on it), shown in the listing\'s mark, undone with Ctrl+Z', async () => {
    await page.keyboard.press('ArrowUp');
    await expect(table.locator('tbody tr:focus')).toHaveAttribute('data-key', String(0x0816));
    await page.keyboard.press('ArrowDown');
    await expect(table.locator('tbody tr:focus')).toHaveAttribute('data-key', String(0x081c));
    await page.keyboard.press('F2');
    const field = list.getByRole('textbox', { name: 'Name of the breakpoint at $081c' });
    await expect(field).toBeFocused();
    await field.fill('Count up');
    await field.press('Enter');
    await expect(toast(page, 'The breakpoint at $081c is named "Count up"')).toBeVisible();
    await expect(row(0x081c).getByRole('button', { name: 'Name of the breakpoint at $081c: Count up' })).toBeVisible();
    // (the keyboard is back on the row)
    await expect(table.locator('tbody tr:focus')).toHaveAttribute('data-key', String(0x081c));
    await expect(rowAt(page, '081c').locator('.bp-tag')).toHaveText('break Count up');
    // Esc leaves the name as it was
    await row(0x081c).getByRole('button', { name: /^Name of the breakpoint at \$081c/ }).click();
    await field.fill('Something else');
    await field.press('Escape');
    await expect(row(0x081c)).toContainText('Count up');
    await page.keyboard.press('Control+z');
    await expect(row(0x081c).getByRole('button', { name: 'Give the breakpoint at $081c a name' })).toBeVisible();
    await page.keyboard.press('Control+y');
    await expect(row(0x081c)).toContainText('Count up');
  });

  await test.step('stops typed into the list: a stop on a write, a breakpoint in the drive\'s code, and why a text is not an address', async () => {
    const kind = list.getByRole('combobox', { name: 'What the new stop is' }), adr = list.getByRole('textbox', { name: 'Address of the new stop' });
    await adr.fill('nowhere');
    await adr.press('Enter');
    await expect(list.getByRole('alert')).toContainText('Enter one hex address like $0810, or a label');
    await adr.fill('$0801');
    await adr.press('Enter');
    await expect(list.getByRole('alert')).toContainText('is data in the listing');
    await adr.fill('081c');
    await adr.press('Enter');
    await expect(list.getByRole('alert')).toContainText('There is already a breakpoint at $081c');
    await kind.selectOption('write');
    await adr.fill('$0821');
    await adr.press('Enter');
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(row('a2081-2082')).toContainText('when written');
    await kind.selectOption('drive');
    await adr.fill('0500');
    await adr.press('Enter');
    await expect(row('d1280')).toContainText('1541');
    await expect(rows).toHaveCount(4);
    await expect(list).toContainText('4 stops');
    // the filter: by name, by address, by kind
    const filter = list.getByRole('textbox', { name: 'Filter the breakpoints' });
    await filter.fill('count');
    await expect(rows).toHaveCount(1);
    await expect(list).toContainText('1 shown');
    await filter.fill('1541');
    await expect(rows).toHaveCount(1);
    await expect(row('d1280')).toBeVisible();
    await filter.press('Escape');
    await expect(rows).toHaveCount(4);
    // a stop on access: on writes only, or on reads too
    await row('a2081-2082').getByRole('button', { name: 'What stops at $0821' }).click();
    await expect(row('a2081-2082')).toContainText('when read or written');
    await row('a2081-2082').getByRole('button', { name: 'What stops at $0821' }).click();
    await expect(row('a2081-2082')).toContainText('when written');
  });

  await test.step('switched off, a stop stays in the list and in the listing, hollow', async () => {
    await row(0x081c).getByRole('checkbox', { name: 'the breakpoint at $081c is on' }).uncheck();
    await expect(toast(page, 'The breakpoint at $081c is switched off')).toBeVisible();
    await expect(row(0x081c)).toHaveClass(/\boff\b/);
    await expect(list).toContainText('1 off');
    await expect(rowAt(page, '081c')).toHaveClass(/\bbp-off\b/);
    await expect(rowAt(page, '081c').locator('.bp-tag')).toHaveText('break off Count up');
    // Space on a row switches it too: the stop on the write
    await row('a2081-2082').focus();
    await page.keyboard.press('Space');
    await expect(row('a2081-2082')).toHaveClass(/\boff\b/);
    await expect(list).toContainText('2 off');
    await shot(page, 'breakpoints-1-list');
  });

  await test.step('the debugger runs past the stops that are off, and stops at the one that is on: its row says the run is there, and how many times', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await page.getByRole('menuitemcheckbox', { name: /memory only/ }).click();
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('Control+Enter');
    // (three times through the routine with its breakpoint and its stop on the write off)
    await expect(pcAdr(page)).toHaveText('0816');
    await expect(row(0x0816)).toHaveClass(/\bhere\b/);
    await expect(row(0x0816)).toContainText('×1');
    await expect(row(0x081c)).not.toContainText('×');
    await shot(page, 'breakpoints-2-debug');
    // the debugger's own panel says which are off, and has a way to the list
    const panel = page.getByRole('complementary', { name: 'Debugger' });
    await expect(panel.getByRole('table', { name: 'Breakpoints' })).toContainText('Count up');
    await expect(panel.getByRole('table', { name: 'Breakpoints' }).locator('tr.bp-off')).toHaveCount(1);
    await expect(panel.getByRole('button', { name: 'The list…' })).toBeVisible();
    await page.keyboard.press('Control+Shift+F5');
    await expect(pcAdr(page)).toHaveCount(0);
  });

  await test.step('All on: the breakpoint stops the next run, each time through the routine', async () => {
    await list.getByRole('button', { name: 'All on' }).click();
    await expect(table.locator('tbody tr.off')).toHaveCount(0);
    await expect(rowAt(page, '081c')).not.toHaveClass(/\bbp-off\b/);
    // (the stop on the write would stop it first: removed with its row's button)
    await row('a2081-2082').getByRole('button', { name: 'Remove the stop on $0821' }).click();
    await expect(rows).toHaveCount(3);
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('Control+Enter');
    await expect(pcAdr(page)).toHaveText('081c');
    await expect(row(0x081c)).toHaveClass(/\bhere\b/);
    await page.keyboard.press('Control+Enter');
    await expect(row(0x081c)).toContainText('×2');
    await page.keyboard.press('Control+Shift+F5');
    await expect(pcAdr(page)).toHaveCount(0);
  });

  await test.step('a click on the address, or Enter on the row, goes there in the listing', async () => {
    await row(0x0816).getByRole('button', { name: '$0816', exact: true }).click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0816');
    await row(0x081c).focus();
    await page.keyboard.press('Enter');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('081c');
    await expect(row(0x081c)).toHaveClass(/\bcur\b/);
  });

  await test.step('Del removes a row and keeps the keyboard in the list; Remove all empties it, and Ctrl+Z brings the stops back with their names', async () => {
    await row('d1280').focus();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The drive\'s breakpoint at $0500 removed')).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(table.locator('tbody tr:focus')).toHaveAttribute('data-key', String(0x081c));
    await list.getByRole('button', { name: 'Remove all' }).click();
    await expect(list).toContainText('No breakpoints yet');
    await expect(listing(page).locator('.row.bp')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    await expect(row(0x081c)).toContainText('Count up');
    await expect(rowAt(page, '081c').locator('.bp-tag')).toHaveText('break Count up');
  });
});
