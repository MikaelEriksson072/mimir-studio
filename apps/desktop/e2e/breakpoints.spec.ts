/* The list of breakpoints (spec 13.2e): every stop of Mimir's debugger in a tab of the bottom panel (Ctrl+Alt+B). Each
 * can be named, switched off without being removed, gone to and removed; one that is off is drawn hollow in the listing
 * and the debugger runs past it. And the watchpoints in it (spec 13.2f): a byte or a range that is watched, its value
 * in its row, and what of it stops the run. */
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
    await expect(list).toContainText('No breakpoints or watchpoints yet');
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
    await expect(row('a2081-2082').getByRole('combobox', { name: 'What stops at $0821' })).toHaveValue('write');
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
    // a watchpoint: on writes only, or on reads too
    const when = row('a2081-2082').getByRole('combobox', { name: 'What stops at $0821' });
    await when.selectOption('access');
    await expect(toast(page, 'Mimir\'s Debug stops before an instruction reads or writes $0821')).toBeVisible();
    await expect(when).toHaveValue('access');
    await when.selectOption('write');
    await expect(when).toHaveValue('write');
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
    await row('a2081-2082').getByRole('button', { name: 'Remove the watchpoint on $0821' }).click();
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
    await expect(list).toContainText('No breakpoints or watchpoints yet');
    await expect(listing(page).locator('.row.bp')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    await expect(row(0x081c)).toContainText('Count up');
    await expect(rowAt(page, '081c').locator('.bp-tag')).toHaveText('break Count up');
  });
});

test('watchpoints in the list of breakpoints: a byte and a range watched, their values in their rows, and the run stopped when a value changes or a condition on it holds', async ({ app, page, workDir }) => {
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
  const row = (key: string) => table.locator(`tbody tr[data-key="${key}"]`);
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), adr = list.getByRole('textbox', { name: 'Address of the new stop' });
  const BYTE = 'a2081-2082', RANGE = 'a2080-2082';
  const value = (key: string) => row(key).locator('.break-value');
  const panel = page.getByRole('complementary', { name: 'Debugger' });

  await test.step('a byte that is watched only: its value as the program has it, nothing to switch off, a mark in the listing', async () => {
    await page.keyboard.press('Control+Alt+b');
    await kind.selectOption('watch');
    await adr.fill('$0821');
    await adr.press('Enter');
    await expect(toast(page, '$0821 is watched')).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(row(BYTE).locator('.break-kind')).toHaveText('watch');
    await expect(row(BYTE).getByRole('combobox', { name: 'What stops at $0821' })).toHaveValue('none');
    await expect(row(BYTE).getByRole('checkbox')).toBeDisabled();
    await expect(value(BYTE).locator('.break-byte')).toHaveText(['00']);
    await expect(list).toContainText('0 stops');
    await expect(list).toContainText('1 watched only');
    await expect(listing(page).locator('.watch-tag')).toHaveText('watch');
    // (the same byte again: it is there already)
    await adr.fill('$0821');
    await adr.press('Enter');
    await expect(list.getByRole('alert')).toContainText('$0821 is watched already');
    await adr.press('Escape');
  });

  await test.step('a range that stops the run when its value changes: its bytes, and the two as a number', async () => {
    await kind.selectOption('change');
    await adr.fill('$0820-$0821');
    await adr.press('Enter');
    await expect(toast(page, 'Mimir\'s Debug (Ctrl+F5) stops after an instruction that changes $0820-$0821')).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(row(RANGE).getByRole('combobox', { name: 'What stops at $0820-$0821' })).toHaveValue('change');
    await expect(value(RANGE).locator('.break-byte')).toHaveText(['60', '00']);
    await expect(value(RANGE)).toContainText('= $0060');
    await expect(list).toContainText('1 stop');
    await expect(listing(page).locator('.stop-tag')).toHaveText(['stop: change', 'stop: change']);
    await row(RANGE).getByRole('button', { name: 'Give the watchpoint on $0820-$0821 a name' }).click();
    const field = list.getByRole('textbox', { name: 'Name of the watchpoint on $0820-$0821' });
    await field.fill('Counter');
    await field.press('Enter');
    await expect(row(RANGE)).toContainText('Counter');
    await shot(page, 'watchpoints-1-list');
  });

  await test.step('the run stops after the instruction that changed it: the row says who wrote it, what it was, and how often', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await page.getByRole('menuitemcheckbox', { name: /memory only/ }).click();
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('Control+Enter');
    // (the store at $081d ran: the run stands at the RTS after it)
    await expect(pcAdr(page)).toHaveText('0820');
    await expect(panel).toContainText('Stopped after');
    await expect(panel).toContainText('it was $00 and is $01 now');
    await expect(panel).toContainText('$0820-$0821 stops the run when its value changes');
    await expect(row(RANGE)).toHaveClass(/\bhere\b/);
    await expect(value(RANGE).locator('.break-byte')).toHaveText(['60', '01']);
    await expect(value(RANGE).locator('.break-byte.chg')).toHaveText(['01']);
    await expect(row(RANGE).locator('.break-hits')).toHaveText('1w 0r');
    await expect(row(BYTE).locator('.break-hits')).toHaveText('1w 0r');
    await expect(value(BYTE)).toContainText('was 00');
    // the instruction that wrote it last: a click shows it
    await value(RANGE).locator('.break-writer').click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('081d');
    await shot(page, 'watchpoints-2-changed');
  });

  await test.step('a watched byte is changed in its row while the run stands', async () => {
    await row(BYTE).getByRole('button', { name: 'The byte at $0821' }).click();
    const edit = row(BYTE).getByRole('textbox', { name: 'The byte at $0821' });
    await edit.fill('7f');
    await edit.press('Enter');
    await expect(value(BYTE).getByRole('button', { name: 'The byte at $0821' })).toHaveText('7f');
    await expect(value(RANGE).locator('.break-byte')).toHaveText(['60', '7f']);
  });

  await test.step('on a write with a condition on the value: the run stops after the write that makes it hold', async () => {
    const when = row(RANGE).getByRole('combobox', { name: 'What stops at $0820-$0821' });
    await when.selectOption('write');
    await expect(when).toHaveValue('write');
    await row(RANGE).getByRole('button', { name: 'Condition of the watchpoint on $0820-$0821' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Watchpoint condition: $0820-$0821');
    await dialog.getByLabel('Stop when').fill('value ==');
    await expect(dialog.getByRole('alert')).toContainText('The condition ends where a value is expected');
    await dialog.getByLabel('Stop when').fill('value == 3 && old == 2');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(row(RANGE)).toContainText('when value == 3 && old == 2');
    await expect(row(RANGE)).toContainText('Counter');
    await page.keyboard.press('Control+Enter');
    // (the writes of 2 went by: X is 3)
    await expect(pcAdr(page)).toHaveText('0820');
    await expect(panel).toContainText('it was $02 and is $03 now');
    await expect(value(RANGE).locator('.break-byte')).toHaveText(['60', '03']);
    await expect(row(RANGE).locator('.break-hits')).toHaveText('3w 0r');
    await shot(page, 'watchpoints-3-condition');
    await page.keyboard.press('Control+Shift+F5');
    await expect(pcAdr(page)).toHaveCount(0);
  });

  await test.step('before a write, when it has no condition; switched off, the run goes past it and it is watched still', async () => {
    await row(RANGE).getByRole('button', { name: 'Condition of the watchpoint on $0820-$0821' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove the condition' }).click();
    await expect(row(RANGE).getByRole('button', { name: 'Condition of the watchpoint on $0820-$0821' })).toHaveText('if…');
    await goTo(page, '0816');
    await page.keyboard.press('F8');
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('Control+Enter');
    await expect(pcAdr(page)).toHaveText('081d');
    await expect(panel).toContainText('Stopped before it writes');
    await expect(panel).toContainText('$0820-$0821 stops the run when it is written');
    await row(RANGE).getByRole('checkbox', { name: 'the watchpoint on $0820-$0821 is on' }).uncheck();
    await expect(row(RANGE)).toHaveClass(/\boff\b/);
    await page.keyboard.press('Control+Enter');
    // (on to the breakpoint after the loop: all three writes seen, none of them a stop)
    await expect(pcAdr(page)).toHaveText('0816');
    await expect(row(RANGE).locator('.break-hits')).toHaveText('3w 0r');
    await expect(value(RANGE).locator('.break-byte')).toHaveText(['60', '03']);
    await page.keyboard.press('Control+Shift+F5');
    await expect(pcAdr(page)).toHaveCount(0);
  });

  await test.step('Del removes a watchpoint with its mark in the listing, and Ctrl+Z brings it back', async () => {
    await row(BYTE).focus();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The watchpoint on $0821 removed')).toBeVisible();
    await expect(row(BYTE)).toHaveCount(0);
    await expect(listing(page).locator('.watch-tag')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(row(BYTE)).toHaveCount(1);
    await expect(row(BYTE).getByRole('combobox', { name: 'What stops at $0821' })).toHaveValue('none');
  });

  await test.step('from the listing: a right-click on the byte has the watchpoints under Block, and the row follows', async () => {
    const block = async () => {
      await goTo(page, '0821');
      await listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^0821$/ }) }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Block', exact: true }).hover();
    };
    await block();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Watch $0821 in the list of breakpoints' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemcheckbox', { name: 'Stop when $0821 is read', exact: true }).click();
    await expect(toast(page, /stops before an instruction reads \$0821/)).toBeVisible();
    await expect(row(BYTE).getByRole('combobox', { name: 'What stops at $0821' })).toHaveValue('read');
    await expect(row(BYTE).getByRole('checkbox', { name: 'the watchpoint on $0821 is on' })).toBeChecked();
    await block();
    await page.getByRole('menuitemcheckbox', { name: 'Stop when $0821 changes' }).click();
    await expect(toast(page, 'stops after an instruction that changes $0821')).toBeVisible();
    await expect(row(BYTE).getByRole('combobox', { name: 'What stops at $0821' })).toHaveValue('change');
    // the same choice again takes the watchpoint away
    await block();
    await page.getByRole('menuitemcheckbox', { name: 'Stop when $0821 changes' }).click();
    await expect(row(BYTE)).toHaveCount(0);
  });
});
