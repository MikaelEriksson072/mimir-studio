/* The Cheats tab (spec 13.2d): the mode for finding cheats in a game. Its memory is searched as it runs in the whole
 * C64, the code that writes the byte found is listed with what can be written over it, the cheat is switched on and
 * off in the run, copied as POKEs and made a patch of the files. */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { listing, listingRows, openSection, stubDialogs, toast, waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** 10 SYS2061: a game of three lives, shown as a digit in the screen's corner. A life is lost each time the byte at
 *  $0830 is set (the test's hand); out of lives, it reads the collisions and starts over with three.
 *    080d lda #3 / 080f sta $082f
 *    0812 lda $082f / 0815 ora #$30 / 0817 sta $0400 / 081a lda $0830 / 081d beq $0812
 *    081f lda #0 / 0821 sta $0830 / 0824 dec $082f / 0827 bne $0812 / 0829 lda $d01e / 082c jmp $080d
 *    082f lives / 0830 the trigger */
const GAME = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x03, 0x8d, 0x2f, 0x08, 0xad, 0x2f, 0x08, 0x09, 0x30, 0x8d, 0x00, 0x04, 0xad, 0x30, 0x08, 0xf0, 0xf3, 0xa9, 0x00, 0x8d, 0x30, 0x08,
  0xce, 0x2f, 0x08, 0xd0, 0xe9, 0xad, 0x1e, 0xd0, 0x4c, 0x0d, 0x08, 0x00, 0x00];

test('the Cheats tab: the counts of the listing\'s code, the memory of the game searched as it runs until the byte of its lives is left, the instruction that takes them written over, the cheat switched off and on, a freeze, POKEs, and a patch', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'lives.prg');
  writeFileSync(file, Uint8Array.from(GAME));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded lives.prg at $0801')).toBeVisible();
  await waitForListing(page);

  const cheats = page.getByRole('region', { name: 'Cheats', exact: true });
  const search = cheats.getByRole('region', { name: 'Search the memory' });
  const code = cheats.getByRole('region', { name: 'The code that writes it' });
  const scan = cheats.getByRole('region', { name: 'Found in the code' });
  const list = cheats.getByRole('region', { name: 'Cheats of the project' });
  const hits = search.getByRole('table', { name: 'Bytes left by the search' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  /** the byte at `adr` looked at in the code's pane, and given the value `v` there */
  const look = async (adr: string) => { await code.getByRole('textbox', { name: 'Address to look at' }).fill(adr); await code.getByRole('button', { name: 'Look' }).click(); await expect(code.getByRole('heading')).toContainText(adr); };
  /** a life taken: the trigger set by hand, and read (and cleared) by the game */
  const hit = async () => {
    await look('$0830');
    await code.getByRole('button', { name: 'The byte at $0830' }).click();
    const field = code.getByRole('textbox', { name: 'The byte at $0830' });
    await field.fill('01');
    await field.press('Enter');
    await expect(code.locator('.cheat-now')).toContainText('= 00');
  };
  const searchFor = async (n: number) => {
    await search.getByRole('combobox', { name: 'What to search for' }).selectOption({ label: 'The number shown is' });
    await search.getByRole('textbox', { name: 'Value' }).fill(String(n));
    await search.getByRole('button', { name: 'Search', exact: true }).click();
  };
  const livesRow = hits.getByRole('row', { name: /\$082f/ });

  await test.step('the tab is opened from the command palette, and lists the counts of the listing\'s code without a run', async () => {
    await expect(page.getByRole('tab', { name: 'Cheats' })).toHaveCount(0);
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command', exact: true });
    await q.fill('Cheats: find cheats');
    await q.press('Enter');
    await expect(page.getByRole('tab', { name: 'Cheats' })).toHaveAttribute('aria-selected', 'true');
    await expect(cheats.getByRole('status').first()).toContainText('The game is not running');
    await expect(scan.getByRole('heading')).toContainText('from the listing');
    const counts = scan.getByRole('table', { name: 'Counts found in the code' });
    await expect(counts.getByRole('row', { name: /\$082f/ })).toContainText('Lives? Set to 3, counted down in one place, with a branch on it');
    await expect(counts.getByRole('row', { name: /\$082f/ })).toContainText('$0824');
    await expect(scan.getByRole('list', { name: 'Collision reads' })).toContainText('lda $d01e');
    await expect(search).toContainText('The search reads the memory of the game as it runs');
    await expect(list).toContainText('None yet');
    await shot(page, 'cheats-1-listing');
  });

  await test.step('Start the game: it runs in the whole C64, its screen beside the tab', async () => {
    await cheats.getByRole('button', { name: 'Start the game' }).click();
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(cheats.getByRole('status').first()).toContainText('The game is running in the whole C64');
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(scan.getByRole('heading')).toContainText('from the run\'s memory');
  });

  await test.step('the number shown is 3, then 2, then 1: the byte of the lives and its digit on the screen are left', async () => {
    // (searching against the search before needs one)
    await search.getByRole('textbox', { name: 'Value' }).fill('x');
    await search.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(search.getByRole('alert')).toContainText('The value is a number');
    await searchFor(3);
    await expect(search.getByRole('status')).toContainText(/bytes left · the number shown is 3: [\d,]+/);
    await hit();
    await searchFor(2);
    await hit();
    await searchFor(1);
    await expect(search.getByRole('status')).toContainText(/the number shown is 3: [\d,]+ → the number shown is 2: \d+ → the number shown is 1: \d+/);
    await expect(livesRow).toContainText('as shown');
    await expect(hits.getByRole('row', { name: /\$0400/ })).toContainText('as its digit');
    expect(await hits.getByRole('row').count()).toBeLessThanOrEqual(8);
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('01');
    // Undo takes the last search back, and the same search leaves the byte of the lives again (the game runs on: a
    // byte of the stack may hold the number at one moment and not at the next, so the count is not compared)
    await search.getByRole('button', { name: 'Undo' }).click();
    await expect(search.getByRole('status')).not.toContainText('the number shown is 1');
    await searchFor(1);
    await expect(search.getByRole('status')).toContainText(/the number shown is 2: \d+ → the number shown is 1: \d+/);
    await expect(livesRow).toContainText('as shown');
    expect(await hits.getByRole('row').count()).toBeLessThanOrEqual(8);
    await shot(page, 'cheats-2-search');
  });

  await test.step('the byte looked at: the instructions that write it, with what can be written over each', async () => {
    await livesRow.getByRole('button', { name: '$082f', exact: true }).click();
    await expect(code.getByRole('heading')).toContainText('$082f');
    const writers = code.getByRole('list', { name: 'Instructions that write it' });
    const dec = writers.locator('.cheat-writer', { hasText: 'dec $082f' });
    await expect(dec).toContainText('$0824');
    // (seen in the run: the search had few bytes left when the second life went)
    await expect(dec).toContainText(/ran ×[12]/);
    await expect(dec.getByRole('button', { name: 'Never counted down' }).first()).toBeVisible();
    await expect(dec.locator('.cheat-offers li').first()).toContainText('lda $082f');
    await expect(dec.locator('.cheat-offers li').first()).not.toContainText('to be tried');
    await expect(dec.locator('.cheat-offers li').last()).toContainText('nop / nop / nop');
    await expect(dec.locator('.cheat-offers li').last()).toContainText('to be tried');
    // the store that sets it: another number of lives to start with
    await expect(writers.locator('.cheat-writer', { hasText: 'sta $082f' }).getByRole('button', { name: 'Starts at 9 in place of 3' })).toBeVisible();
  });

  await test.step('Unlimited: the cheat is written into the run, and no life is lost', async () => {
    await code.getByRole('button', { name: 'Unlimited' }).click();
    const item = list.getByRole('listitem').filter({ hasText: 'Unlimited var_082f' });
    await expect(item).toContainText('in the run');
    await expect(item).toContainText('$0824: ce → ad');
    await expect(list.getByRole('heading')).toContainText('1 of 1 on');
    await hit();
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('01');
    await hit();
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('01');
    // with the cheat on, the code is still read as the game's own: the count is found in the run's memory, and the
    // instruction that takes a life is listed with what can be written over it
    await scan.getByRole('button', { name: 'Scan again' }).click();
    await expect(scan.getByRole('heading')).toContainText('read from the run\'s memory');
    await expect(scan.getByRole('table', { name: 'Counts found in the code' }).getByRole('row', { name: /\$082f/ })).toContainText('Lives?');
    await livesRow.getByRole('button', { name: '$082f', exact: true }).click();
    const dec = code.getByRole('list', { name: 'Instructions that write it' }).locator('.cheat-writer', { hasText: 'dec $082f' });
    await expect(dec.locator('.cheat-offers li').first()).toContainText('lda $082f');
    // (the same recipe again makes no second cheat)
    await code.getByRole('button', { name: 'Unlimited' }).click();
    await expect(list.getByRole('heading')).toContainText('1 of 1 on');
    await shot(page, 'cheats-3-on');
  });

  await test.step('switched off, the game\'s own code is back: the last life goes, and the game starts over with three', async () => {
    await list.getByRole('checkbox', { name: 'Cheat Unlimited var_082f' }).uncheck();
    const item = list.getByRole('listitem').filter({ hasText: 'Unlimited var_082f' });
    await expect(item.locator('.cheat-state')).toHaveText('off');
    // (drawn as wide as the list: its name beside its buttons, not under them)
    const wide = await item.evaluate(e => e.getBoundingClientRect().width / e.parentElement!.getBoundingClientRect().width);
    expect(wide).toBeGreaterThan(0.95);
    await hit();
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('03');
  });

  await test.step('Freeze holds the byte at its value; the cheats are copied as POKEs', async () => {
    await livesRow.getByRole('button', { name: 'Freeze' }).click();
    const frozen = list.getByRole('listitem').filter({ hasText: 'var_082f held at 3' });
    await expect(frozen.locator('.cheat-state')).toHaveText('held');
    await hit();
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('03');
    await list.getByRole('button', { name: 'Copy as POKEs' }).click();
    await expect(toast(page, 'Copied 2 cheats as POKEs')).toBeVisible();
    const text = (await app.evaluate(({ clipboard: c }) => c.readText())).replace(/\r\n/g, '\n');
    expect(text).toBe('REM UNLIMITED VAR_082F\nPOKE 2084,173\nREM $0824: ce -> ad\n\nREM VAR_082F HELD AT 3 (HELD AT THE VALUE WHILE IT IS ON)\nPOKE 2095,3\nREM $082f: 03');
    // the freeze removed: the byte is the game's again
    await list.getByRole('button', { name: 'Remove the cheat var_082f held at 3' }).click();
    await expect(frozen).toHaveCount(0);
    await hit();
    await expect(livesRow.getByRole('button', { name: 'The byte at $082f' })).toHaveText('02');
  });

  await test.step('with the run stopped the cheat is made a patch of the files', async () => {
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toHaveCount(0);
    const item = list.getByRole('listitem').filter({ hasText: 'Unlimited var_082f' });
    await expect(item.locator('.cheat-state')).toHaveText('the files have the code');
    await item.getByRole('button', { name: 'Make a patch' }).click();
    await expect(toast(page, /Unlimited var_082f is written into the files as the patch cheat_0824/)).toBeVisible();
    await expect(list).toContainText('None yet');
    // (the project has no cheat any more, but the tab was opened: it stays in the row)
    await expect(page.getByRole('tab', { name: 'Cheats' })).toBeVisible();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await waitForListing(page);
    await expect(listing(page).locator('.row.patched')).toHaveCount(1);
    const rows = await listingRows(page);
    expect(rows.find(r => r.adr === '0824')?.text).toMatch(/^lda /);
    await openSection(page, 'Patches');
    await expect(page.getByRole('list', { name: 'Patches' }).getByRole('listitem')).toHaveText([/cheat_0824/]);
    await shot(page, 'cheats-4-patch');
  });
});

/** 10 SYS2061: money in two bytes, 1000 to start with, the low byte first. 100 is taken each time the byte at $0842
 *  is set (the test's hand); with none left it starts over with 1000.
 *    080d lda #$e8 / 080f sta $0840 / 0812 lda #$03 / 0814 sta $0841
 *    0817 lda $0842 / 081a beq $0817 / 081c lda #0 / 081e sta $0842
 *    0821 sec / 0822 lda $0840 / 0825 sbc #$64 / 0827 sta $0840 / 082a lda $0841 / 082d sbc #$00 / 082f sta $0841
 *    0832 ora $0840 / 0835 bne $0817 / 0837 jmp $080d
 *    0840 money, 0841 its high byte / 0842 the trigger */
const WIDE = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0xe8, 0x8d, 0x40, 0x08, 0xa9, 0x03, 0x8d, 0x41, 0x08, 0xad, 0x42, 0x08, 0xf0, 0xfb, 0xa9, 0x00, 0x8d, 0x42, 0x08,
  0x38, 0xad, 0x40, 0x08, 0xe9, 0x64, 0x8d, 0x40, 0x08, 0xad, 0x41, 0x08, 0xe9, 0x00, 0x8d, 0x41, 0x08,
  0x0d, 0x40, 0x08, 0xd0, 0xe0, 0x4c, 0x0d, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

test('the Cheats tab searches for values of 16 bits: money in two bytes followed down to its pair, the code that writes each byte, Unlimited and Freeze for both, and the value set', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'money.prg');
  writeFileSync(file, Uint8Array.from(WIDE));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded money.prg at $0801')).toBeVisible();
  await waitForListing(page);

  const cheats = page.getByRole('region', { name: 'Cheats', exact: true });
  const search = cheats.getByRole('region', { name: 'Search the memory' });
  const code = cheats.getByRole('region', { name: 'The code that writes it' });
  const list = cheats.getByRole('region', { name: 'Cheats of the project' });
  const hits = search.getByRole('table', { name: 'Bytes left by the search' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const size = search.getByRole('combobox', { name: 'Size of the value' });
  const row = hits.getByRole('row', { name: /\$0840-\$0841/ });
  const money = row.getByRole('button', { name: 'The value at $0840-$0841' });
  /** 100 taken: the trigger set by hand, and read (and cleared) by the game */
  const buy = async () => {
    await code.getByRole('textbox', { name: 'Address to look at' }).fill('$0842');
    await code.getByRole('button', { name: 'Look' }).click();
    await expect(code.getByRole('heading')).toContainText('$0842');
    await code.getByRole('button', { name: 'The byte at $0842' }).click();
    const field = code.getByRole('textbox', { name: 'The byte at $0842' });
    await field.fill('01');
    await field.press('Enter');
    await expect(code.locator('.cheat-now')).toContainText('= 00');
  };
  const searchFor = async (n: number) => {
    await search.getByRole('combobox', { name: 'What to search for' }).selectOption({ label: 'The number shown is' });
    await search.getByRole('textbox', { name: 'Value' }).fill(String(n));
    await search.getByRole('button', { name: 'Search', exact: true }).click();
  };

  await test.step('the game is started, and a search for bytes cannot take a number above 255', async () => {
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command', exact: true });
    await q.fill('Cheats: find cheats');
    await q.press('Enter');
    await cheats.getByRole('button', { name: 'Start the game' }).click();
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(size).toHaveValue('1');
    await expect(search).toContainText('is in two bytes: pick 16 bits');
    await searchFor(1000);
    await expect(search.getByRole('alert')).toContainText('from 0 to 255');
  });

  await test.step('16 bits: the number shown is 1000, 900, 800, and the pair of bytes that holds it is left', async () => {
    await size.selectOption({ label: '16 bits' });
    await expect(search).toContainText('Two bytes beside each other are followed');
    await search.getByRole('textbox', { name: 'Value' }).fill('70000');
    await search.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(search.getByRole('alert')).toContainText('a number from 0 to 65535');
    await searchFor(1000);
    await expect(search.getByRole('status')).toContainText(/pairs? of bytes left · the number shown is 1000: [\d,]+/);
    // (a search keeps the size it started with)
    await expect(size).toBeDisabled();
    await buy();
    await searchFor(900);
    await buy();
    await searchFor(800);
    await expect(search.getByRole('status')).toContainText(/the number shown is 1000: [\d,]+ → the number shown is 900: \d+ → the number shown is 800: \d+/);
    await expect(row).toContainText('low byte first');
    await expect(money).toHaveText('0320');
    await expect(row).toContainText('800');
    await expect(row.getByRole('cell').nth(3)).toHaveText('03e8');
    expect(await hits.getByRole('row').count()).toBeLessThanOrEqual(4);
    // 100 less than at the search before
    await buy();
    await search.getByRole('combobox', { name: 'What to search for' }).selectOption({ label: 'Decreased by' });
    await search.getByRole('textbox', { name: 'Value' }).fill('100');
    await search.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(search.getByRole('status')).toContainText(/decreased by 100: \d+/);
    await expect(money).toHaveText('02bc');
    await shot(page, 'cheats-5-wide');
  });

  await test.step('the pair looked at: the code that writes its low byte and its high one', async () => {
    await row.getByRole('button', { name: '$0840-$0841', exact: true }).click();
    await expect(code.getByRole('heading')).toContainText('$0840');
    const bytes = code.getByRole('group', { name: 'The two bytes of the value' });
    await expect(bytes).toContainText('02bc');
    await expect(bytes).toContainText('700');
    await expect(bytes.getByRole('button', { name: 'Low byte $0840' })).toHaveAttribute('aria-pressed', 'true');
    const writers = code.getByRole('list', { name: 'Instructions that write it' });
    const low = writers.locator('.cheat-writer', { hasText: 'sta $0840' }).filter({ hasText: '$0827' });
    await expect(low).toContainText(/ran ×\d/);
    await expect(low.locator('.cheat-offers li').first()).toContainText('sbc #$00');
    await expect(low.getByRole('button', { name: 'Nothing is taken from it' })).toBeVisible();
    await bytes.getByRole('button', { name: 'High byte $0841' }).click();
    await expect(code.getByRole('heading')).toContainText('$0841');
    await expect(bytes.getByRole('button', { name: 'High byte $0841' })).toHaveAttribute('aria-pressed', 'true');
    await expect(writers.locator('.cheat-writer', { hasText: 'sta $0841' }).filter({ hasText: '$082f' })).toBeVisible();
    await expect(row).toHaveClass(/\bon\b/);
  });

  await test.step('Unlimited holds the value by what takes from its low byte; Freeze holds both bytes', async () => {
    await code.getByRole('button', { name: 'Unlimited' }).click();
    const item = list.getByRole('listitem').filter({ hasText: 'Unlimited var_0840' });
    await expect(item).toContainText('in the run');
    // (the SBC #100 alone: the borrow's SBC #0 and the stores of the high byte are left)
    await expect(item.locator('.cheat-poke')).toHaveText([/\$0826: 64 → 00/]);
    await buy();
    await expect(money).toHaveText('02bc');
    await list.getByRole('checkbox', { name: 'Cheat Unlimited var_0840' }).uncheck();
    await buy();
    await expect(money).toHaveText('0258');
    await row.getByRole('button', { name: 'Freeze' }).click();
    const frozen = list.getByRole('listitem').filter({ hasText: 'var_0840 held at 600' });
    await expect(frozen.locator('.cheat-state')).toHaveText('held');
    await expect(frozen.locator('.cheat-poke')).toHaveText([/\$0840 = 58/, /\$0841 = 02/]);
    await buy();
    await expect(money).toHaveText('0258');
    await list.getByRole('button', { name: 'Remove the cheat var_0840 held at 600' }).click();
    await expect(frozen).toHaveCount(0);
    await buy();
    await expect(money).toHaveText('01f4');
    await shot(page, 'cheats-6-wide-cheats');
  });

  await test.step('the value is set in the row, both bytes of it; a new search can be for bytes again', async () => {
    await money.click();
    const field = row.getByRole('textbox', { name: 'The value at $0840-$0841' });
    await field.fill('270f');
    await field.press('Enter');
    await expect(money).toHaveText('270f');
    await expect(row).toContainText('9999');
    await buy();
    await expect(money).toHaveText('26ab');
    await search.getByRole('button', { name: 'New search' }).click();
    await expect(size).toBeEnabled();
    await expect(size).toHaveValue('2');
    await size.selectOption({ label: '8 bits' });
    await expect(search).toContainText('With a number on the screen');
  });
});
