/* What runs of the program showed, in the analysis (spec 8.11j, Project.ran): the debugger's run taken in with the Debug
 * run tab's button, Sindri's from the palette, the code only a run found tagged in the listing and said in the Inspector,
 * and the runs left out again. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { goTo, listing, statusBar, stubDialogs, toast, waitForListing } from './helpers';

/** 10 SYS2061: the routine at $081f is jumped to through a vector the program adds up, which the analysis does not
 *  follow, so the listing has it as data
 *    080d lda #$1b / 080f clc / 0810 adc #4 / 0812 sta $081d / 0815 lda #$08 / 0817 sta $081e / 081a jmp ($081d)
 *    081d .word 0 / 081f inc $d020 / 0822 rts */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x1b, 0x18, 0x69, 0x04, 0x8d, 0x1d, 0x08, 0xa9, 0x08, 0x8d, 0x1e, 0x08, 0x6c, 0x1d, 0x08, 0x00, 0x00,
  0xee, 0x20, 0xd0, 0x60];

const row = (page: Page, adr: string) => listing(page).locator('.row:not(.hdr):not(.k-lbl)', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
const ranTag = (page: Page) => listing(page).locator('.zp-tag.ran-tag');

test('what a run ran in the analysis: the debugger\'s run taken in from the Debug run tab, the code only it found tagged and said in the Inspector, left out again; Sindri\'s run from the palette', async ({ app, page, workDir }) => {
  const file = join(workDir, 'vec.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded vec.prg at $0801')).toBeVisible();
  await waitForListing(page);
  // the analysis alone: the routine is data
  await goTo(page, '081f');
  await expect(row(page, '081d').first()).toHaveClass(/\bk-dat\b/);
  await expect(row(page, '081f')).toHaveCount(0);
  await expect(ranTag(page)).toHaveCount(0);

  const tab = page.getByRole('tab', { name: /^Debug run/ });
  const use = page.getByRole('button', { name: 'Use what ran in the analysis' });
  await test.step('the debugger\'s run to its end: the Debug run tab has the routine, and its button takes what ran into the analysis', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await page.getByRole('menuitemcheckbox', { name: /memory only/ }).click();
    await page.keyboard.press('Control+F5');
    await expect(listing(page).locator('.row.at-pc .adr')).toHaveText('080d');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(toast(page, /^Returned with an RTS/)).toBeVisible();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const rows = page.getByRole('table', { name: 'Findings of the debugger\'s run' }).locator('tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText('$081f–$0822');
    await use.click();
    await expect(toast(page, /^The analysis takes in what the debugger's run \(memory only\) showed: 9 instruction starts that ran are code/)).toBeVisible();
  });

  await test.step('the listing has the routine as code with a label of its own and the tag that a run found it', async () => {
    await goTo(page, '081f');
    await expect(row(page, '081f').filter({ hasText: 'inc' })).toHaveCount(1);
    await expect(listing(page)).toContainText('ran_081f');
    await expect(ranTag(page)).toHaveCount(1);
    await expect(row(page, '081f').locator('.zp-tag.ran-tag')).toHaveText('ran');
    await expect(row(page, '081f').locator('.zp-tag.ran-tag')).toHaveAttribute('title', /^Nothing traced reaches this instruction: a run of the program ran it, so it is code \(the debugger's run \(memory only\)\)/);
    // the code before it ran too, and is traced as it was
    await expect(row(page, '080d').filter({ hasText: 'lda' }).locator('.zp-tag.ran-tag')).toHaveCount(0);
  });

  const notice = page.locator('.insp-col .ran-notice');
  await test.step('the Inspector says what the run showed of the block at the cursor', async () => {
    await expect(page.locator('.insp-col')).toBeVisible();
    await expect(notice).toContainText('Nothing traced reaches $081f: the debugger\'s run (memory only) ran it, so it is code.');
    await expect(notice).toContainText('2 instructions in it ran in the debugger\'s run (memory only).');
    await goTo(page, '0810');
    await expect(notice).toContainText('instructions in it ran in the debugger\'s run (memory only).');
    await expect(notice).not.toContainText('Nothing traced reaches');
  });

  await test.step('Leave out here takes the run out of the block alone, and Remove the runs out of the analysis', async () => {
    await goTo(page, '081f');
    await notice.getByRole('button', { name: 'Leave out here' }).click();
    await expect(toast(page, /^\$081f-\$0822 are analysed by their bytes alone/)).toBeVisible();
    await expect(ranTag(page)).toHaveCount(0);
    await expect(row(page, '081f')).toHaveCount(0);
    // the code at the start is still known to have run
    await goTo(page, '0810');
    await expect(notice).toContainText('ran in the debugger\'s run (memory only)');
    await notice.getByRole('button', { name: 'Remove the runs' }).click();
    await expect(toast(page, /^The analysis goes by the bytes alone again: what the debugger's run \(memory only\) showed is out of it/)).toBeVisible();
    await expect(notice).toHaveCount(0);
    // undone, it is back
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expect(notice).toContainText('ran in the debugger\'s run (memory only)');
    await page.keyboard.press('Control+z');
    await goTo(page, '081f');
    await expect(ranTag(page)).toHaveCount(1);
  });

  await test.step('Sindri\'s run of the file from the palette: the same routine, said to be from Sindri\'s run', async () => {
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('remove what runs showed');
    await page.keyboard.press('Enter');
    await expect(ranTag(page)).toHaveCount(0);
    await page.keyboard.press('Control+Shift+p');
    await palette.getByRole('textbox').fill('sindri\'s run of vec.prg');
    await expect(palette).toContainText('Use Sindri\'s run of vec.prg in the analysis');
    await page.keyboard.press('Enter');
    await expect(toast(page, /^The analysis takes in what Sindri's run of vec\.prg showed: 9 instruction starts that ran are code/)).toBeVisible();
    await goTo(page, '081f');
    await expect(row(page, '081f').locator('.zp-tag.ran-tag')).toHaveAttribute('title', /\(Sindri's run of vec\.prg\)/);
    await expect(notice).toContainText('Nothing traced reaches $081f: Sindri\'s run of vec.prg ran it, so it is code.');
  });
});

test('Unpack takes Sindri\'s run of the program it saved into the analysis: the toast says so, the palette can take it out, and the round trip still holds', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
  await page.keyboard.press('Control+o');
  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('packed-demo.prg is packed.');
  // the packed file is not seeded: Sindri's run of it is the unpacker's, not the program's
  await expect(bar).toContainText(/Sindri peels off 2 layers/, { timeout: 30_000 });
  await expect(toast(page, /^The analysis takes in what/)).toHaveCount(0);
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked packed-demo.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
  await expect(toast(page, /^The analysis takes in what Sindri's run of packed-demo-unpacked\.prg showed: \d+ instruction starts that ran are code/)).toBeVisible({ timeout: 30_000 });
  // the seed is a part of what Unpack made: no change of its own to ask about when another file is opened
  await expect(page.getByRole('button', { name: 'No project', exact: true })).toBeVisible();
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  await page.keyboard.press('Control+Shift+p');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox').fill('remove what runs showed');
  await expect(palette).toContainText('Remove what runs showed from the analysis (Sindri\'s run of packed-demo-unpacked.prg)');
  await page.keyboard.press('Enter');
  await expect(toast(page, /^The analysis goes by the bytes alone again: what Sindri's run of packed-demo-unpacked\.prg showed is out of it/)).toBeVisible();
});
