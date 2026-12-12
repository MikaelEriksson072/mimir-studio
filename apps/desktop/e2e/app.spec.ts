/* End-to-end flows in the real Electron app (spec 16 "UI"): the demo listing, rename (N), mark as
 * bytes (D), verify (F7), undo/redo, selecting large ranges (G with a range, Shift+click on headers,
 * dragging) that merge the blocks inside, and open/save/export with Electron's file dialogs stubbed.
 * Build & Run (F5) is not covered: it starts VICE. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, emptySections, fromBuildMenu, fromFileMenu, fromSubmenu, goTo, expectFiles, headerRow, inProject, inViewBox, listing, listingColumn, listingRows, listingView, occurrences, openSection, statusBar, stubDialogs, toast, waitForListing, type ListingRow } from './helpers';

const OLD = 'var_092d';
const NEW = 'sine_pos';
/** a tab of the output under a script's editor (Init, Watch, In the program, Scratchpads, Last run, Problems) shown */
const outTab = async (page: Page, name: 'Settings' | 'Init' | 'Watch' | 'In the program' | 'Scratchpads' | 'Last run' | 'Problems') => {
  const tab = page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: new RegExp(`^${name}`) });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
};

test('shows the analysed demo listing', async ({ app, page }) => {
  expect(await app.evaluate(({ app: electronApp }) => electronApp.isPackaged), 'packaged app').toBe(!!process.env.MIMIR_E2E_EXE);
  await expect(page).toHaveTitle('Mimir Studio');
  await waitForListing(page);
  await expect(page.locator('.welcome')).toContainText('raster-demo.prg is analysed');
  // the cursor starts on the entry point
  await expect(statusBar(page)).toContainText('$0810 · start · Code');
  await expect(statusBar(page)).toContainText('round-trip not verified');

  const rows = await listingRows(page);
  const text = rows.map(r => r.text).join('\n');
  expect(text).toContain('BasicUpstart2(start)');
  expect(text).toContain('jsr sub_0866');
  expect(text).toContain('.text "MIMIR STUDIO DEMO    "');
  expect(rows.filter(r => r.hdr).length).toBeGreaterThan(10);
});

test('rename, mark as bytes, verify, undo and redo', async ({ page }) => {
  await waitForListing(page);
  const refs = occurrences(await listingRows(page), OLD);
  // block header, label definition, `ldx var_092d` and `inc var_092d`
  expect(refs).toBeGreaterThanOrEqual(4);

  await test.step('N renames a label and every reference', async () => {
    await goTo(page, OLD);
    await expect(statusBar(page)).toContainText(`$092d · ${OLD}`);
    await page.keyboard.press('n');
    const input = page.getByLabel('Label at $092d');
    await expect(input).toHaveValue(OLD);
    await input.fill(NEW);
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(toast(page, `Renamed to ${NEW}; all references updated`)).toBeVisible();
    await expect(statusBar(page)).toContainText(`$092d · ${NEW}`);

    const rows = await listingRows(page);
    expect(occurrences(rows, OLD)).toBe(0);
    expect(occurrences(rows, NEW)).toBe(refs);

    // X: the cross-reference panel lists the referencing instructions with the new name
    await page.keyboard.press('x');
    const xref = page.locator('.xref');
    await expect(xref.locator('.xref-head')).toContainText(`References to ${NEW}`);
    const instructions = xref.locator('tbody tr td:nth-child(3)');
    await expect(instructions).toHaveText([`ldx ${NEW}`, `inc ${NEW}`]);
  });

  await test.step('Shift+Down selects a range and D marks it as bytes', async () => {
    // fx_091e is a jump-table routine: lda SID_OSC3 / and #$0f / sta COLOR_RAM+999 / rts
    await goTo(page, 'fx_091e');
    expect(rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda SID_OSC3/);
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown');
    await expect(statusBar(page)).toContainText('sel $091e–$0925 (8 B)');
    await page.keyboard.press('d');
    await expect(toast(page, '$091e–$0925 marked as Bytes (.byte)')).toBeVisible();
    await expect(userHeader(page, '091e')).toBeVisible();

    const rows = await listingRows(page);
    expect(headerAt(rows, '091e')).toMatchObject({ chip: 'Data', user: true });
    expect(rowAt(rows, '091e')?.text).toMatch(/^\.byte \$ad, \$1b, \$d4, \$29, \$0f/);
  });

  await test.step('F7 verifies the round-trip', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(toast(page, 'Round-trip verified')).toBeVisible();
    const build = page.locator('.bottom .build');
    await expect(build).toContainText('built-in verifier: byte-identical');
    await expect(build).toContainText('Round-trip OK: 12287 / 12287 bytes identical to raster-demo.prg');
    await expect(build).not.toContainText('FAILED');
    const withKick = (await statusBar(page).textContent())?.includes('with KickAss.jar');
    test.info().annotations.push({ type: 'verifier', description: withKick ? 'built-in assembler and KickAss.jar' : 'built-in assembler only (KickAss.jar not configured)' });
  });

  await test.step('Ctrl+Z undoes the mark, then the rename', async () => {
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    const redo = page.getByRole('button', { name: 'Redo', exact: true });
    const markLabel = 'Undo: Mark $091e-$0925 as Bytes (.byte) (Ctrl+Z)';
    await expect(undo).toHaveAttribute('title', markLabel);
    await expect(redo).toBeDisabled();

    await page.keyboard.press('Control+z');
    await expect(undo).toHaveAttribute('title', `Undo: Rename $092d to ${NEW} (Ctrl+Z)`);
    await expect(userHeader(page, '091e')).toHaveCount(0);
    // the verification belongs to the edited output, so it is stale now
    await expect(statusBar(page)).toContainText('round-trip not verified');

    await page.keyboard.press('Control+z');
    await expect(undo).toHaveAttribute('title', 'Nothing to undo');
    await expect(redo).toBeEnabled();
    let rows = await listingRows(page);
    expect(occurrences(rows, NEW)).toBe(0);
    expect(occurrences(rows, OLD)).toBe(refs);
    expect(headerAt(rows, '091e')).toMatchObject({ chip: 'Code', user: false });
    expect(rowAt(rows, '091e')?.text).toMatch(/^lda SID_OSC3/);

    await test.step('Ctrl+Y redoes both', async () => {
      await page.keyboard.press('Control+y');
      await expect(undo).toHaveAttribute('title', `Undo: Rename $092d to ${NEW} (Ctrl+Z)`);
      await page.keyboard.press('Control+y');
      await expect(undo).toHaveAttribute('title', markLabel);
      await expect(redo).toBeDisabled();
      rows = await listingRows(page);
      expect(occurrences(rows, OLD)).toBe(0);
      expect(occurrences(rows, NEW)).toBe(refs);
      expect(headerAt(rows, '091e')).toMatchObject({ chip: 'Data', user: true });
      // the output is the verified one again
      await expect(statusBar(page)).toContainText('✓ round-trip verified');
    });
  });
});

test('select large ranges and merge the blocks inside them into one', async ({ page }) => {
  await waitForListing(page);
  const headersIn = (rows: ListingRow[], from: number, to: number) => rows.filter(r => r.hdr && parseInt(r.adr, 16) >= from && parseInt(r.adr, 16) < to);

  await test.step('G with a range selects it, and marking merges the blocks inside', async () => {
    // two blocks whose type the user set, inside $0939-$0ab4
    await goTo(page, '$0949-$0950');
    await expect(statusBar(page)).toContainText('sel $0949–$0950 (8 B)');
    await page.keyboard.press('d');
    await expect(headerRow(page, '0949').locator('.hdr-user')).toBeVisible();
    await goTo(page, '$0960-$096f');
    await page.keyboard.press('w');
    await expect(headerRow(page, '0960').locator('.hdr-user')).toBeVisible();
    const before = headersIn(await listingRows(page), 0x0939, 0x0ab5);
    expect(before.length).toBeGreaterThan(4);

    await goTo(page, 'colors_0939-$0ab4');
    await expect(statusBar(page)).toContainText('sel $0939–$0ab4 (380 B)');
    await page.keyboard.press('d');
    await expect(toast(page, `$0939–$0ab4 marked as Bytes (.byte), merging ${before.length} blocks into one`)).toBeVisible();
    await expect(headerRow(page, '0960')).toHaveCount(0);
    const after = headersIn(await listingRows(page), 0x0939, 0x0ab5);
    expect(after).toEqual([expect.objectContaining({ adr: '0939', chip: 'Data', user: true })]);
    expect(after[0].text).toContain('$0939-$0ab4 (380 bytes)');

    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Shift+click on block headers selects whole blocks', async () => {
    await page.keyboard.press('Control+z');
    // the listing is virtualized: collapse the build panel so every header used below is on screen
    await page.keyboard.press('Control+j');
    await expect(page.locator('section.bottom')).toHaveClass(/collapsed/);
    await goTo(page, '$0951');
    await headerRow(page, '0949').click();
    await expect(statusBar(page)).toContainText('sel $0949–$0950 (8 B)');
    await headerRow(page, '0970').click({ modifiers: ['Shift'] });
    await expect(statusBar(page)).toContainText('sel $0949–$0984 (60 B)');
    for (const adr of ['0949', '0951', '0960', '0970']) await expect(headerRow(page, adr)).toHaveClass(/\bsel\b/);
  });

  await test.step('dragging from one block header to another selects both blocks and everything between', async () => {
    await headerRow(page, '0951').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const from = (await headerRow(page, '0949').boundingBox())!, to = (await headerRow(page, '0960').boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(statusBar(page)).toContainText('sel $0949–$096f (39 B)');
    await page.keyboard.press('t');
    // Auto merge: the PETSCII text that starts where the selection ends joins it
    await expect(toast(page, '$0949–$096f marked as Text (PETSCII) and merged with the Text (PETSCII) block after it: one block $0949–$0984 (4 blocks)')).toBeVisible();
    expect(headersIn(await listingRows(page), 0x0949, 0x0985)).toEqual([expect.objectContaining({ adr: '0949', chip: 'Text', user: true })]);
  });

  await test.step('dragging past the bottom edge scrolls the listing and keeps extending the selection', async () => {
    const list = (await listing(page).boundingBox())!, from = (await headerRow(page, '0949').boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, list.y + list.height + 12, { steps: 4 });
    // far below what was on screen: past $0a00
    await expect(statusBar(page)).toContainText(/sel \$0949–\$(0[a-f]|[1-9a-f][0-9a-f])[0-9a-f]{2}/);
    await page.mouse.up();
  });
});

test('a text block can be set to .byte with D or the inspector', async ({ page }) => {
  await waitForListing(page);
  const bodyRows = (rows: ListingRow[], from: number, to: number) => rows.filter(r => !r.hdr && r.adr && parseInt(r.adr, 16) >= from && parseInt(r.adr, 16) < to && !r.text.endsWith(':'));
  const expectBytes = async () => {
    const rows = await listingRows(page);
    expect(headerAt(rows, '0960')).toMatchObject({ chip: 'Data', user: true });
    const body = bodyRows(rows, 0x0960, 0x0985);
    expect(body.length).toBeGreaterThan(0);
    for (const r of body) expect(r.text).toMatch(/^\.byte \$/);
  };
  await goTo(page, 'txt_0960');
  const rows = await listingRows(page);
  expect(headerAt(rows, '0960')).toMatchObject({ chip: 'Text', user: false });
  expect(rowAt(rows, '0960')?.text).toMatch(/^\.text "/);

  await test.step('D', async () => {
    await page.keyboard.press('d');
    await expect(toast(page, '$0960–$0984 marked as Bytes (.byte)')).toBeVisible();
    await expectBytes();
  });

  await test.step('Type → Bytes (.byte) in the inspector', async () => {
    await page.keyboard.press('Control+z');
    await expect(userHeader(page, '0960')).toHaveCount(0);
    const type = page.locator('.inspector').getByLabel('Type');
    await expect(type).toHaveValue('text');
    await type.selectOption('bytes');
    await expect(userHeader(page, '0960')).toBeVisible();
    await expect(type).toHaveValue('bytes');
    await expectBytes();
  });
});

test('insert a comment line and a comment block, edit and remove them', async ({ page }) => {
  await waitForListing(page);
  /** the source text of the rows right before the row with text `before` */
  const above = async (before: string, n: number) => { const rows = await listingRows(page); const i = rows.findIndex(r => r.text === before); return rows.slice(Math.max(0, i - n), i).map(r => r.text); };
  const commentRow = (text: string) => listing(page).locator('.row.k-cmt', { hasText: text });

  await test.step('/ inserts a comment line above the cursor line and its label', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('/');
    const input = page.getByLabel('Comment line above $0810');
    await input.fill('set up the raster IRQ');
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(commentRow('// set up the raster IRQ')).toBeVisible();
    expect(await above('start:', 1)).toEqual(['// set up the raster IRQ']);
  });

  await test.step('* inserts a comment block', async () => {
    await goTo(page, 'sine_09b5');
    await page.keyboard.press('*');
    const area = page.getByLabel('Comment block above $09b5');
    await area.fill('curve for the\nsprite x position');
    await area.press('Control+Enter');
    await expect(area).toBeHidden();
    expect(await above('sine_09b5:', 4)).toEqual(['/*', 'curve for the', 'sprite x position', '*/']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('double-click edits a comment line; emptying it removes it', async () => {
    // back to $0810 with the build panel closed (the listing is virtualized)
    await page.keyboard.press('Control+j');
    await goTo(page, 'start');
    await commentRow('// set up the raster IRQ').dblclick();
    const input = page.getByLabel('Comment line above $0810');
    await expect(input).toHaveValue('set up the raster IRQ');
    await input.fill('raster IRQ setup');
    await input.press('Enter');
    await expect(commentRow('// raster IRQ setup')).toBeVisible();
    await commentRow('// raster IRQ setup').dblclick();
    await page.getByLabel('Comment line above $0810').fill('');
    await page.getByLabel('Comment line above $0810').press('Enter');
    await expect(commentRow('raster IRQ setup')).toHaveCount(0);
    expect(await above('start:', 1)).not.toEqual(['// raster IRQ setup']);
  });

  await test.step('Ctrl+Z brings the comment line back', async () => {
    await page.keyboard.press('Control+z');
    await expect(commentRow('// raster IRQ setup')).toBeVisible();
  });

  await test.step('the context menu acts on the line it was opened on, not on the old cursor line', async () => {
    const row = listing(page).locator('.row.k-ins').nth(4);
    const adr = (await row.locator('.adr').textContent())!;
    expect(adr).not.toBe('0810');
    await row.click({ button: 'right' });
    await fromSubmenu(page, 'Insert above', 'Comment block…');
    const area = page.getByLabel(`Comment block above $${adr}`);
    await expect(area).toBeVisible();
    await area.press('Escape');
    await expect(area).toBeHidden();
  });
});

test('Delete removes the comment the pointer rests on, the user\'s only, and Ctrl+Z brings it back', async ({ page }) => {
  await waitForListing(page);
  const row = (adr: string) => listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
  const userCmt = (text: string) => listing(page).locator('.row .cmt.user', { hasText: text });
  const commentRow = (text: string) => listing(page).locator('.row.k-cmt', { hasText: text });
  const removed = page.locator('.toasts .toast', { hasText: 'removed (Ctrl+Z brings it back)' });

  await test.step('the comment the analysis writes stays, and a toast says why', async () => {
    await goTo(page, 'start');
    const hw = row('0810').locator('.cmt');
    await expect(hw).toHaveText('// Clear screen and home cursor');
    await hw.hover();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The analysis writes this comment, so Delete leaves it')).toBeVisible();
    await expect(hw).toHaveText('// Clear screen and home cursor');
  });

  await test.step('with the pointer off the comment, Delete leaves it, also on the cursor line', async () => {
    await goTo(page, '$0813');
    await page.keyboard.press(';');
    const input = page.getByLabel('Comment at $0813');
    await input.fill('clears the sprites');
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(userCmt('clears the sprites')).toBeVisible();
    await expect(statusBar(page)).toContainText('$0813');
    // the pointer on the instruction of the commented line, and on another line
    for (const at of [row('0813').locator('.syn-mn'), row('0816').locator('.syn-mn')]) {
      await at.hover();
      await page.keyboard.press('Delete');
    }
    await page.waitForTimeout(300);
    await expect(userCmt('clears the sprites')).toBeVisible();
    await expect(removed).toHaveCount(0);
  });

  await test.step('on the comment at the end of a line, Delete removes it', async () => {
    await userCmt('clears the sprites').hover();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The comment at $0813 removed (Ctrl+Z brings it back)')).toBeVisible();
    await expect(userCmt('clears the sprites')).toHaveCount(0);
    await expect(row('0813').locator('.cmt')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(userCmt('clears the sprites')).toBeVisible();
  });

  await test.step('on a comment line, Delete removes it', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('/');
    const input = page.getByLabel('Comment line above $0810');
    await input.fill('set up the raster IRQ');
    await input.press('Enter');
    await expect(commentRow('// set up the raster IRQ')).toBeVisible();
    await commentRow('// set up the raster IRQ').hover();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The comment line above $0810 removed (Ctrl+Z brings it back)')).toBeVisible();
    await expect(commentRow('set up the raster IRQ')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(commentRow('// set up the raster IRQ')).toBeVisible();
  });

  await test.step('on any line of a comment block, Delete removes the whole block', async () => {
    await goTo(page, '$0816');
    await page.keyboard.press('*');
    const area = page.getByLabel('Comment block above $0816');
    await area.fill('wait for\nline 250');
    await area.press('Control+Enter');
    await expect(area).toBeHidden();
    await expect(commentRow('wait for')).toBeVisible();
    await commentRow('line 250').hover();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The comment block above $0816 removed')).toBeVisible();
    await expect(commentRow('wait for')).toHaveCount(0);
    await expect(commentRow('line 250')).toHaveCount(0);
    // the comment line above $0810 stays
    await expect(commentRow('// set up the raster IRQ')).toBeVisible();
  });

  await test.step('on the block\'s comment under its header, Delete removes it', async () => {
    await headerRow(page, '0810').click();
    const field = page.locator('.inspector').getByLabel('Comment', { exact: true });
    await field.fill('the start');
    // leaving the field sets the comment (its name has the text in it now: the field is not found by its label)
    await page.keyboard.press('Tab');
    const blockCmt = listing(page).locator('.row.k-cmt', { has: page.locator('.block-cmt', { hasText: '// the start' }) });
    await expect(blockCmt).toBeVisible();
    await blockCmt.hover();
    await page.keyboard.press('Delete');
    await expect(toast(page, 'The block\'s comment at $0810 removed')).toBeVisible();
    await expect(blockCmt).toHaveCount(0);
    await expect(field).toHaveValue('');
    await page.keyboard.press('Control+z');
    await expect(blockCmt).toBeVisible();
  });
});

test('insert empty lines, remove them and undo', async ({ page }) => {
  await waitForListing(page);
  const blanks = listing(page).locator('.row.user-blank');
  /** the source text of the rows right before the first row with text `before` (and address `adr`) */
  const above = async (before: string, n: number, adr?: string) => { const rows = await listingRows(page); const i = rows.findIndex(r => r.text === before && (adr == null || r.adr === adr)); return rows.slice(Math.max(0, i - n), i).map(r => r.text); };

  await test.step('Shift+Enter puts an empty line above the cursor line and its label, each press one more', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('Shift+Enter');
    await expect(blanks).toHaveCount(1);
    await page.keyboard.press('Shift+Enter');
    await expect(blanks).toHaveCount(2);
    expect(await above('start:', 2)).toEqual(['', '']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.keyboard.press('Control+j');
  });

  await test.step('a right-click on an empty line removes it; Shift+Backspace too, and Ctrl+Z brings it back', async () => {
    await goTo(page, 'start');
    await blanks.first().click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toHaveText(['Turn into a comment line…', 'Turn into a comment block…', 'Comment line above it…', 'Comment block above it…', 'Remove empty lineShift+Backspace', 'Remove all 2 empty lines here', 'Insert another empty lineShift+Enter']);
    await page.getByRole('menuitem', { name: 'Remove empty line' }).click();
    await expect(blanks).toHaveCount(1);
    await page.keyboard.press('Shift+Backspace');
    await expect(blanks).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(blanks).toHaveCount(1);
  });

  await test.step('right-click → Insert above → Empty line on another line', async () => {
    const row = listing(page).locator('.row.k-ins').nth(4);
    const adr = (await row.locator('.adr').textContent())!;
    const text = (await row.locator('.src').textContent())!;
    await row.click({ button: 'right' });
    await fromSubmenu(page, 'Insert above', 'Empty line');
    await expect(blanks).toHaveCount(2);
    expect(await above(text, 1, adr)).toEqual(['']);
    await expect(listing(page).locator('.row.cur .adr')).toHaveText(adr);
  });

  await test.step('a comment line written on an empty line goes between the empty lines, moves, and leaves them when removed', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('Shift+Enter');
    expect(await above('start:', 2)).toEqual(['', '']);
    // the empty lines above start: come first in the listing
    await blanks.nth(1).dblclick();
    const input = page.getByLabel('Comment line above $0810');
    await input.fill('set up the raster IRQ');
    await input.press('Enter');
    await expect(input).toBeHidden();
    expect(await above('start:', 3)).toEqual(['', '// set up the raster IRQ', '']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.keyboard.press('Control+j');
    await goTo(page, 'start');
    // the empty line above it: the comment moves onto it, and that one comes under it
    await blanks.nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move the comment line above it', exact: true }).click();
    expect(await above('start:', 3)).toEqual(['// set up the raster IRQ', '', '']);
    // emptied, the comment goes and its empty lines stay
    await listing(page).locator('.row.k-cmt', { hasText: '// set up the raster IRQ' }).dblclick();
    await page.getByLabel('Comment line above $0810').fill('');
    await page.getByLabel('Comment line above $0810').press('Enter');
    const left = await above('start:', 3);
    expect(left.slice(1)).toEqual(['', '']);
    expect(left[0]).not.toContain('raster IRQ');
    await page.keyboard.press('Control+z');
    expect(await above('start:', 3)).toEqual(['// set up the raster IRQ', '', '']);
  });

  await test.step('a right-click turns an empty line into a comment line, or moves the comment into its place', async () => {
    await goTo(page, 'start');
    // the comment moved onto the second empty line under it takes that line's place: one empty line is left, above it
    await blanks.nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move the comment line here, in place of the empty line' }).click();
    expect(await above('start:', 2)).toEqual(['', '// set up the raster IRQ']);
    await page.keyboard.press('Control+z');
    expect(await above('start:', 3)).toEqual(['// set up the raster IRQ', '', '']);
    // without a comment: the empty line becomes the one written on it
    await listing(page).locator('.row.k-cmt', { hasText: '// set up the raster IRQ' }).dblclick();
    await page.getByLabel('Comment line above $0810').fill('');
    await page.getByLabel('Comment line above $0810').press('Enter');
    await goTo(page, 'start');
    await blanks.nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Turn into a comment line…' }).click();
    const input = page.getByLabel('Comment line above $0810');
    await expect(page.locator('.edit-help')).toContainText('in place of the empty line');
    // Esc leaves the empty line as it was
    await input.press('Escape');
    expect(await above('start:', 2)).toEqual(['', '']);
    await blanks.nth(0).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Turn into a comment line…' }).click();
    await input.fill('clear the screen');
    await input.press('Enter');
    await expect(input).toBeHidden();
    expect(await above('start:', 2)).toEqual(['// clear the screen', '']);
    await page.keyboard.press('Control+z');
    expect(await above('start:', 2)).toEqual(['', '']);
  });
});

test('Escape closes the right-click menu, and only that: the listing does not go back', async ({ page }) => {
  await waitForListing(page);
  const cur = listing(page).locator('.row.cur');
  const menu = page.getByRole('menu');
  await goTo(page, '$3000');
  const at = await cur.locator('.adr').textContent();
  await cur.click({ button: 'right' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(cur.locator('.adr')).toHaveText(at!);
  // so did its submenu, opened with the mouse
  await cur.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Memory banking', exact: true }).hover();
  await expect(page.getByRole('menuitem', { name: '$34 · RAM · RAM · RAM' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(cur.locator('.adr')).toHaveText(at!);
  // with the keys: ↓ through the items, → into a submenu, Escape out of it, and Escape again closes the menu
  await cur.click({ button: 'right' });
  await page.mouse.move(2, 2);
  const hot = page.locator('.ctx-item.hot');
  // (a charset's menu starts with Add to library, 10.6)
  await page.keyboard.press('ArrowDown');
  await expect(hot).toHaveText('Add to library (Chars)…');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(hot).toHaveText('Insert above');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Insert above' })).toBeVisible();
  await expect(hot).toHaveText(['Insert above', 'Comment line…/']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(1);
  await expect(hot).toHaveText('Insert above');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(cur.locator('.adr')).toHaveText(at!);
  // without a menu Escape goes back, from before the G
  await page.keyboard.press('Escape');
  await expect(cur.locator('.adr')).not.toHaveText(at!);
});

test('pointing at an instruction says what it does and the flags it changes, an undocumented opcode in detail, in the listing and the source', async ({ page }) => {
  await waitForListing(page);
  // the demo's lax frame / sax temp / dcp countdown (var_092e, var_092f and var_0930 here)
  await goTo(page, '$08e6');
  const ill = (mn: string) => listing(page).locator('.syn-ill', { hasText: new RegExp(`^${mn}`) }).first();
  const tip = page.getByRole('tooltip');
  /** the box on `el`, the pointer resting on it */
  const boxOn = async (el: ReturnType<typeof ill>) => {
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);
    await el.hover();
    return tip;
  };

  await test.step('in the listing: the box on the mnemonic, with its opcode exactly, the flags and how', async () => {
    const lax = await boxOn(ill('lax'));
    await expect(lax).toContainText('lax — undocumented opcode');
    await expect(lax).toContainText(/\$a[7f] (zero page|absolute) · [23] bytes · cycles [34]/);
    await expect(lax).toContainText('Loads A and X with the same byte.');
    await expect(lax).toContainText('A = X = M');
    const rows = async () => lax.locator('tbody tr').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('td')].map(td => td.textContent)));
    expect(await rows()).toEqual([['N', 'bit 7 of the result'], ['Z', 'set when the result is 0']]);
    await expect(lax.locator('th').nth(1)).toHaveText('N·····Z·');
    const sax = await boxOn(ill('sax'));
    await expect(sax).toContainText('also called aax');
    await expect(sax).toContainText('Stores A AND X.');
    await expect(sax).toContainText('Flags: none change');
    const dcp = await boxOn(ill('dcp'));
    await expect(dcp).toContainText('Decrements the memory (DEC), then compares A with it (CMP).');
    await expect(dcp.locator('tr', { hasText: /^C/ })).toContainText('set when A >= M (unsigned)');
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, '47-listing-instruction-box.png') });
  });

  await test.step('in the listing: a documented instruction too, with the flags it reads', async () => {
    const lda = await boxOn(listing(page).locator('.syn-mn', { hasText: /^lda$/ }).first());
    await expect(lda).toContainText('lda — load A');
    await expect(lda).toContainText('Loads A with the value.');
    await expect(lda.locator('tbody tr').first()).toHaveText(/^N\s*bit 7 of the result$/);
    const branch = await boxOn(listing(page).locator('.syn-mn', { hasText: /^b(ne|eq|pl|mi|cc|cs)$/ }).first());
    await expect(branch).toContainText('Flags: none change');
    await expect(branch).toContainText(/Reads: [ZNC]/);
    await expect(branch).toContainText(/relative · 2 bytes · cycles 2, [34] when it branches/);
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);
  });

  await test.step('in the source view: Monaco says the same on the mnemonic', async () => {
    await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
    const editor = page.locator('.mon-host .view-lines');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press('Control+f');
    await page.keyboard.type('dcp var_0930');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    // the cursor on the mnemonic, and Monaco's Show Hover there (Ctrl+K Ctrl+I), as the pointer would
    await page.keyboard.press('Home');
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Control+i');
    const hover = page.locator('.monaco-hover').filter({ hasText: 'undocumented opcode' });
    await expect(hover).toContainText('dcp — undocumented opcode, also called dcm', { timeout: 10_000 });
    // (the opcode by the operand's label: var_0930 is $0930, absolute)
    await expect(hover).toContainText('$cf absolute · 3 bytes · cycles 6');
    await expect(hover).toContainText('Decrements the memory (DEC), then compares A with it (CMP).');
    await expect(hover).toContainText('Flags: N·····ZC');
    await expect(hover).toContainText('C set when A >= M (unsigned)');
  });
});

test('set the memory configuration ($01) code runs with', async ({ page }) => {
  await waitForListing(page);
  // the first border color write in the demo, which never writes $01 (so it runs with $37)
  const start = (await listingRows(page)).find(r => r.text.startsWith('sta VIC_BORDER_COLOR'))!;
  expect(start).toBeTruthy();
  await goTo(page, `$${start.adr}`);
  await expect(statusBar(page)).toContainText('$01 $37');
  const row = () => listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: new RegExp(`^${start.adr}$`) }) });

  await test.step('right-click → Memory banking → $34 (under Memory configuration ($01)) makes $d020 plain RAM', async () => {
    await row().click({ button: 'right' });
    await fromSubmenu(page, 'Memory banking', '$34 · RAM · RAM · RAM');
    await expect(toast(page, 'runs with $01 = $34 (RAM · RAM · RAM)')).toBeVisible();
    await expect(row()).toContainText('sta $d020');
    await expect(statusBar(page)).toContainText('$01 $34');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the inspector sets $35 for the whole block: I/O is back', async () => {
    await page.keyboard.press('Control+j');
    const sel = page.locator('.inspector').getByLabel('Memory configuration ($01)');
    await sel.selectOption(String(0x35));
    await expect(row()).toContainText('sta VIC_BORDER_COLOR');
    await expect(statusBar(page)).toContainText('$01 $35');
    await expect(sel).toHaveValue(String(0x35));
  });

  await test.step('Ctrl+Z twice returns to the detected $37', async () => {
    await page.keyboard.press('Control+z');
    await expect(row()).toContainText('sta $d020');
    await page.keyboard.press('Control+z');
    await expect(statusBar(page)).toContainText('$01 $37');
    await expect(row()).toContainText('sta VIC_BORDER_COLOR');
  });
});

test('the listing shows memory addresses or line numbers', async ({ page }) => {
  await waitForListing(page);
  const startRow = (rows: ListingRow[]) => rows.find(r => r.text === 'start:')!;
  // (the left column is picked in the listing's view: the box under the icon in its top right corner)
  expect(await listingColumn(page)).toBe('Address');
  expect(startRow(await listingRows(page)).adr).toBe('0810');

  /** numbered like the .asm file: 1, 2, 3 … in order (blank lines too). A picture of graphics stands for the .byte
   *  rows it draws, so the numbers go on after them; with the pictures off there is no gap, and only the file bar has
   *  no number */
  const numbered = async (pictures = true) => {
    const rows = await listingRows(page);
    const nums = rows.filter(r => r.adr !== '').map(r => Number(r.adr));
    expect(nums[0]).toBe(1);
    expect(nums.filter((n, i) => i && n <= nums[i - 1])).toEqual([]);
    if (!pictures) {
      expect(nums).toEqual(nums.map((_n, i) => i + 1));
      expect(rows.filter(r => r.adr === '').length).toBe(1);
    }
    expect(Number(startRow(rows).adr)).toBeGreaterThan(1);
  };
  await listingColumn(page, 'Line');
  await numbered();

  // the choice is kept
  await page.reload();
  await waitForListing(page);
  expect(await listingColumn(page)).toBe('Line');
  await numbered();

  // the graphics as .byte rows (Settings → General): every line of the .asm file has its row
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel(/Show graphics as pictures in the listing/).uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(listing(page).locator('.gfx-strip')).toHaveCount(0);
  await numbered(false);

  await listingColumn(page, 'Address');
  expect(startRow(await listingRows(page)).adr).toBe('0810');
});

test('set the program start by hand', async ({ page }) => {
  await waitForListing(page);
  const section = await openSection(page, 'Program start');
  const input = page.getByLabel('Program start address');
  // The Explorer and the toast show an edit at once, the listing only when the analysis worker's result lands a moment
  // later: a row is waited for. (listingRows reads the listing a screen at a time, so a result landing while it reads
  // gives new rows further down and old ones above them: the BASIC line still old, the header of $0810 already new.)
  const hasRow = async (text: string) => (await listingRows(page)).some(r => r.text.startsWith(text));
  await expect(section).toContainText('$0810');
  await expect(section).toContainText('BASIC SYS');
  // (how Build & Run starts it in Mimir's C64, which it runs in, and under it how VICE does, picked in its menu)
  await expect(section.locator('.start-run')).toHaveText([
    'Build & Run (F5): Mimir\'s C64 puts it in memory as LOAD leaves it and types RUN at READY (the BASIC line\'s SYS 2064)',
    'Or, from the arrow\'s menu: VICE starts it with RUN, no start address']);
  await expect(section.getByRole('button', { name: 'Clear' })).toHaveCount(0);

  await test.step('typing a label in the Explorer moves `start` there', async () => {
    await input.fill('sub_0866');
    await input.press('Enter');
    await expect(toast(page, 'The program starts at $0866')).toBeVisible();
    await expect(section).toContainText('$0866');
    await expect(section).toContainText('set by you');
    await expect(section.locator('.start-mimir')).toHaveText('Build & Run (F5): Mimir\'s C64 puts it in memory and types SYS2150 at READY');
    await expect(section.locator('.start-vice')).toHaveText('Or, from the arrow\'s menu: VICE loads it and types sys 2150');
    await expect(statusBar(page)).toContainText('$0866 · start');
    // the BASIC stub still SYSes $0810, which keeps its code under its own name
    await expect.poll(() => hasRow('BasicUpstart2(entry_0810)')).toBe(true);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('an address outside the files is refused', async () => {
    await input.fill('$9000');
    await input.press('Enter');
    await expect(section).toContainText('$9000 is not part of any loaded file.');
  });

  await test.step('Clear goes back to RUN and the detected start, and the context menu sets and clears', async () => {
    await section.getByRole('button', { name: 'Clear' }).click();
    await expect(toast(page, 'Program start cleared: Build & Run starts the program with RUN')).toBeVisible();
    await expect(section).toContainText('BASIC SYS');
    await expect(section.locator('.start-mimir')).toContainText('types RUN at READY (the BASIC line\'s SYS 2064)');
    await expect(section.locator('.start-vice')).toContainText('VICE starts it with RUN, no start address');
    await expect(section.getByRole('button', { name: 'Clear' })).toHaveCount(0);
    await expect.poll(() => hasRow('BasicUpstart2(start)')).toBe(true);
    await page.keyboard.press('Control+j');
    await goTo(page, 'sub_0866');
    const row = listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0866$/ }) });
    await row.click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'Set as program start');
    await expect(section).toContainText('set by you');
    await row.click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'Clear program start ($0866)');
    await expect(section).toContainText('BASIC SYS');
    await page.keyboard.press('Control+z');
    await expect(section).toContainText('set by you');
    await page.keyboard.press('Control+z');
    await expect(section).toContainText('BASIC SYS');
  });
});

test('show data as code to find code that is marked as data', async ({ page }) => {
  await waitForListing(page);
  const toggle = (on?: boolean) => listingView(page, 'Data as code', on);
  expect(await toggle()).toBe(false);
  await goTo(page, 'colors_0939');
  expect(rowAt(await listingRows(page), '0939')?.text).toMatch(/^\.byte \$06, \$0e/);

  await test.step('the toggle shows the table bytes disassembled; the export is unchanged', async () => {
    await toggle(true);
    await expect(page.locator('.preview-bar')).toBeVisible();
    await expect(headerRow(page, '0939').locator('.hdr-preview')).toBeVisible();
    // (the listing is much longer now: read the rows on screen instead of scrolling through all of them)
    await expect(listing(page).locator('.row.k-ins.preview', { has: page.locator('.adr', { hasText: /^0939$/ }) })).toContainText('asl $0e'); // $06 $0e
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('C marks what looks like code as code', async () => {
    await page.keyboard.press('Control+j');
    await goTo(page, 'colors_0939');
    await page.keyboard.press('c');
    await expect(toast(page, '$0939–$0948 marked as Code')).toBeVisible();
    await expect(headerRow(page, '0939').locator('.hdr-user')).toBeVisible();
    await expect(headerRow(page, '0939').locator('.hdr-preview')).toHaveCount(0); // real code now
    await page.keyboard.press('Control+z');
    await expect(headerRow(page, '0939').locator('.hdr-preview')).toBeVisible();
  });

  await page.getByRole('button', { name: 'Show as classified' }).click();
  expect(await toggle()).toBe(false);
  expect(rowAt(await listingRows(page), '0939')?.text).toMatch(/^\.byte \$06, \$0e/);
});

test('Data as code keeps the line in view where it is on screen, both ways', async ({ page }) => {
  await waitForListing(page);
  const toggle = (on?: boolean) => listingView(page, 'Data as code', on);
  const y = async (l: Locator) => Math.round((await l.boundingBox())?.y ?? -1);
  // the row that shows `adr` (the last one starting at or before it) and where it is on screen
  const rowOf = (adr: number) => listing(page).evaluate((el, a) => {
    const rows = [...el.querySelectorAll<HTMLElement>('.row:not(.hdr)')].filter(r => /^[0-9a-f]{4}$/.test(r.querySelector('.adr')?.textContent ?? '') && r.querySelector('.hex')?.textContent)
      .sort((p, q) => parseFloat(p.style.top) - parseFloat(q.style.top));
    const r = rows.filter(x => parseInt(x.querySelector('.adr')!.textContent!, 16) <= a).pop();
    return r ? { adr: r.querySelector('.adr')!.textContent, y: Math.round(r.getBoundingClientRect().y) } : null;
  }, adr);

  await test.step('the cursor\'s line stays put, with all the data above it turned into code', async () => {
    // $3000 is far below the tables and graphics that become many lines of code
    await goTo(page, '$3000');
    const cur = listing(page).locator('.row.cur');
    const y0 = await y(cur);
    await toggle(true);
    await expect(listing(page).locator('.row.preview').first()).toBeVisible();
    await expect.poll(() => y(cur)).toBe(y0);
    await expect(cur.locator('.adr')).toHaveText(/^(2f[0-9a-f]{2}|3000)$/);
    await page.getByRole('button', { name: 'Show as classified' }).click();
    expect(await toggle()).toBe(false);
    // the lines as classified come from the analysis a moment after the button: until then the listing still shows the
    // code (with the cursor's line kept where it was), and puts the cursor's line there again when they come
    await expect(listing(page).locator('.row.preview')).toHaveCount(0);
    await expect.poll(() => y(cur)).toBe(y0);
  });

  await test.step('without the cursor in view, the top line stays put', async () => {
    const top = await listing(page).evaluate(async el => {
      // scrolled, and drawn again for where it is now
      el.scrollTop -= 2000;
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))));
      const box = el.getBoundingClientRect();
      const rows = [...el.querySelectorAll<HTMLElement>('.row:not(.hdr)')].filter(r => r.getBoundingClientRect().y >= box.y && r.getBoundingClientRect().bottom <= box.bottom && /^[0-9a-f]{4}$/.test(r.querySelector('.adr')?.textContent ?? '') && r.querySelector('.hex')?.textContent)
        .sort((p, q) => parseFloat(p.style.top) - parseFloat(q.style.top));
      const cur = el.querySelector('.row.cur')?.getBoundingClientRect();
      return { adr: parseInt(rows[0].querySelector('.adr')!.textContent!, 16), y: Math.round(rows[0].getBoundingClientRect().y), curInView: !!cur && cur.bottom > box.y && cur.y < box.bottom };
    });
    expect(top.curInView, 'the cursor\'s line is out of view').toBe(false);
    await toggle(true);
    await expect(listing(page).locator('.row.preview').first()).toBeVisible();
    await expect.poll(async () => (await rowOf(top.adr))?.y).toBe(top.y);
    await toggle(false);
    await expect(listing(page).locator('.row.preview')).toHaveCount(0);
    await expect.poll(async () => (await rowOf(top.adr))?.y).toBe(top.y);
  });
});

test('a block marked with another type: the cursor goes to its start, which stays in view, and the block is framed a moment', async ({ page }) => {
  await waitForListing(page);
  const frame = listing(page).locator('.changed');
  const y = async (l: Locator) => Math.round((await l.boundingBox())?.y ?? -1);
  /** the first line with bytes at `adr` */
  const bytesAt = (adr: string) => listing(page).locator('.row:not(.hdr)', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) }).filter({ has: page.locator('.hex', { hasText: /\S/ }) }).first();

  await test.step('a selection made downwards: the cursor goes from its last line to its first, which stays put on screen', async () => {
    await goTo(page, 'fx_091e');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown');
    await expect(statusBar(page)).toContainText('sel $091e–$0925 (8 B)');
    await expect(listing(page).locator('.row.cur .adr')).not.toHaveText('091e');
    const y0 = await y(bytesAt('091e'));
    await page.keyboard.press('d');
    await expect(frame).toContainText('Marked as Bytes (.byte)');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('091e');
    await expect(listing(page).locator('.row.cur')).toContainText('.byte $ad');
    expect(await y(bytesAt('091e'))).toBe(y0);
    // the frame starts at the block's header
    expect(Math.round((await frame.boundingBox())!.y)).toBe(await y(headerRow(page, '091e')));
  });

  await test.step('the frame fades and goes', async () => {
    await expect(frame).toHaveCount(0, { timeout: 8_000 });
  });

  await test.step('the start of the range scrolled out of view: the listing goes back to it', async () => {
    await goTo(page, 'colors_0939-$0ab4');
    await expect(statusBar(page)).toContainText('sel $0939–$0ab4 (380 B)');
    await listing(page).evaluate(el => { el.scrollTop += 3000; });
    await expect(headerRow(page, '0939')).toHaveCount(0);
    await page.keyboard.press('d');
    await expect(frame).toContainText('Marked as Bytes (.byte)');
    await expect(headerRow(page, '0939')).toBeInViewport();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0939');
  });

  await test.step('Ctrl+Z takes the frame away with the mark', async () => {
    await page.keyboard.press('Control+z');
    await expect(frame).toHaveCount(0, { timeout: 2_000 });
  });
});

test('merge a block with the block before or after it', async ({ page }) => {
  await waitForListing(page);
  await goTo(page, 'txt_0960');

  await test.step('right-click → Merge with previous block', async () => {
    await headerRow(page, '0960').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Merge with previous block (Text) → Text');
    await expect(toast(page, '$0949–$0984 merged into one Text block')).toBeVisible();
    await expect(headerRow(page, '0960')).toHaveCount(0);
    await expect(headerRow(page, '0949')).toContainText('$0949-$0984');
  });

  await test.step('the inspector merges with the next block', async () => {
    await page.locator('.inspector').getByRole('button', { name: 'Merge with next', exact: true }).click();
    await expect(toast(page, '$0949–$09b4 merged into one Text block')).toBeVisible();
    await expect(headerRow(page, '0949')).toContainText('$0949-$09b4');
    await expect(headerRow(page, '0949').locator('.hdr-user')).toBeVisible();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Ctrl+Z twice gives the three blocks back', async () => {
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+j');
    await goTo(page, 'txt_0960');
    await expect(headerRow(page, '0960')).toBeVisible();
    await expect(headerRow(page, '0949').locator('.hdr-user')).toHaveCount(0);
  });
});

test('fold and unfold blocks', async ({ page }) => {
  await waitForListing(page);
  const shown = async (adr: string) => (await listingRows(page)).some(r => !r.hdr && r.adr === adr);
  const folded = () => headerRow(page, '09b5').locator('.hdr-folded');
  await goTo(page, 'sine_09b5');
  expect(await shown('09bd')).toBe(true); // the sine table's second .byte row

  await test.step('the button on the header folds and unfolds', async () => {
    await headerRow(page, '09b5').getByRole('button', { name: 'Fold block' }).click();
    await expect(folded()).toContainText('lines folded');
    expect(await shown('09bd')).toBe(false);
    await headerRow(page, '09b5').getByRole('button', { name: 'Unfold block' }).click();
    await expect(folded()).toHaveCount(0);
    expect(await shown('09bd')).toBe(true);
  });

  await test.step('F folds the block at the cursor; going to an address inside unfolds it', async () => {
    await goTo(page, '$09c5');
    await page.keyboard.press('f');
    await expect(folded()).toBeVisible();
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    // the arrow keys stop on the folded header
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await goTo(page, '$09c5');
    await expect(folded()).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$09c5');
  });

  await test.step('the command palette folds every block that is not code, and unfolds all', async () => {
    const palette = async (cmd: string) => { await page.keyboard.press('Control+Shift+P'); const q = page.getByRole('textbox', { name: 'Command' }); await q.fill(cmd); await q.press('Enter'); };
    // the listing re-renders after the command: wait for it
    await palette('Fold every block that is not code');
    await expect.poll(() => shown('09bd')).toBe(false);
    expect((await listingRows(page)).some(r => r.text === 'start:')).toBe(true);
    await palette('Unfold all blocks');
    await expect.poll(() => shown('09bd')).toBe(true);
  });
});

test('a BASIC program is listed a line at a time, in its own colour, and is folded when it opens', async ({ app, page, workDir }) => {
  await waitForListing(page);
  // BasicUpstart2's comment is the BASIC line it writes, in the BASIC colour; that one line is not folded
  const upstart = listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first();
  await expect(upstart.locator('.cmt.basic')).toHaveText('// 10 SYS2064 ($0810)');

  // 10 PRINT"{CLR}HELLO"  20 POKE53280,0  30 SYS2088, then inc $d020 / rts
  const ascii = (s: string) => [...s].map(c => c.charCodeAt(0));
  const lines: [number, number[]][] = [[10, [0x99, 0x22, 0x93, ...ascii('HELLO"')]], [20, [0x97, ...ascii('53280,0')]], [30, [0x9e, ...ascii('2088')]]];
  const bytes: number[] = [];
  let a = 0x0801;
  for (const [n, t] of lines) { const next = a + 4 + t.length + 1; bytes.push(next & 0xff, next >> 8, n, 0, ...t, 0); a = next; }
  const file = join(workDir, 'hello.prg');
  writeFileSync(file, Uint8Array.from([0x01, 0x08, ...bytes, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x60]));
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  const basic = listing(page).locator('.row .syn-comment.basic');

  await test.step('the program opens with its BASIC block folded', async () => {
    await expect(headerRow(page, '0801')).toContainText('BASIC · $0801-$0827');
    await expect(headerRow(page, '0801').locator('.hdr-folded')).toContainText('lines folded');
    await expect(basic).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$0828 · start');
  });

  await test.step('unfolded, each line stands above its bytes as LIST shows it, in the BASIC colour', async () => {
    await headerRow(page, '0801').getByRole('button', { name: 'Unfold block' }).click();
    await expect(basic).toHaveText(['// 10 PRINT"{clr}HELLO"', '// 20 POKE53280,0', '// 30 SYS2088 ($0828)']);
    const rows = await listingRows(page);
    const at = rows.findIndex(r => r.text === '// 20 POKE53280,0');
    expect(rows[at + 1]).toMatchObject({ adr: '080f', text: expect.stringMatching(/\.byte \$1c, \$08, \$14, \$00, \$97/) });
    const color = (l: Locator) => l.evaluate(e => getComputedStyle(e).color);
    const end = listing(page).locator('.row .cmt', { hasText: 'the end of the BASIC program' });
    expect(await color(basic.first())).not.toBe(await color(end));
    expect(await color(basic.first())).toBe(await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--syn-basic)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }));
  });

  await test.step('a new analysis leaves the block unfolded', async () => {
    await listingView(page, 'Data as code', true);
    await listingView(page, 'Data as code', false);
    await expect(basic).toHaveCount(3);
    await expect(headerRow(page, '0801').locator('.hdr-folded')).toHaveCount(0);
  });
});

test('find text in the listing: every match marked, Enter and F3 step through them, a folded block opens', async ({ page }) => {
  await waitForListing(page);
  const input = page.getByRole('textbox', { name: 'Find in the listing' });
  const status = page.getByRole('status', { name: 'Find result' });
  const marked = () => page.evaluate(() => (CSS.highlights.get('mimir-find')?.size ?? 0) + (CSS.highlights.get('mimir-find-cur')?.size ?? 0));
  const rows = await listingRows(page);
  const uses = rows.filter(r => /sine_09b5/.test(r.text)).length;
  expect(uses).toBeGreaterThan(1);
  // the hit going down from the cursor's line (the instruction at start)
  const startRow = rows.findIndex(r => !r.hdr && r.adr === '0810' && !r.text.endsWith(':'));
  const first = rows.slice(0, startRow).filter(r => /sine_09b5/.test(r.text)).length + 1;

  await test.step('Ctrl+F opens the find widget; typing goes to the first line with a match from the cursor', async () => {
    await listing(page).focus();
    await page.keyboard.press('Control+F');
    await expect(input).toBeFocused();
    await input.fill('SINE_09B5');
    await expect(status).toHaveText(`${first} of ${uses}`);
    await expect(listing(page).locator('.row.hit-cur')).toHaveCount(1);
    await expect(listing(page).locator('.row.hit-cur')).toContainText('sine_09b5');
    expect(await marked()).toBeGreaterThan(0);
    // matching the case finds nothing; the field says so
    await page.getByRole('button', { name: 'Match case' }).click();
    await expect(status).toHaveText('No results');
    await page.getByRole('button', { name: 'Match case' }).click();
    await expect(status).toHaveText(`${first} of ${uses}`);
  });

  await test.step('Enter and Shift+Enter step through the lines, around at the end', async () => {
    for (let k = first; k < uses; k++) await input.press('Enter');
    await expect(status).toHaveText(`${uses} of ${uses}`);
    await input.press('Enter');
    await expect(status).toHaveText(`1 of ${uses}`);
    await input.press('Shift+Enter');
    await expect(status).toHaveText(`${uses} of ${uses}`);
    await input.press('Shift+Enter');
    await expect(status).toHaveText(`${uses - 1} of ${uses}`);
  });

  await test.step('Esc closes only the widget, a second Esc goes back to where the cursor was', async () => {
    await input.press('Escape');
    await expect(input).toBeHidden();
    await expect(listing(page)).toBeFocused();
    await expect(listing(page).locator('.row.hit')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('a match inside a folded block unfolds it, and F3 steps from the cursor', async () => {
    const text = rows.find(r => r.adr === '09bd')!.text.split('//')[0].trim();
    expect(rows.filter(r => r.text.includes(text)).length).toBe(1);
    await goTo(page, '$09c5');
    await page.keyboard.press('f');
    await expect(headerRow(page, '09b5').locator('.hdr-folded')).toBeVisible();
    await goTo(page, 'start');
    await page.keyboard.press('Control+F');
    await input.fill(text);
    await expect(headerRow(page, '09b5').locator('.hdr-folded')).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$09bd');
    await expect(listing(page).locator('.row.hit-cur .adr')).toHaveText('09bd');
    // the cursor moved elsewhere: F3 goes on from there
    await input.fill('sine_09b5');
    await listing(page).focus();
    await goTo(page, 'start');
    await page.keyboard.press('F3');
    await expect(status).toHaveText(`${first} of ${uses}`);
  });

  await test.step('the source tab finds with Monaco', async () => {
    await page.getByRole('tab', { name: /\.asm$/ }).click();
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await expect(page.locator('.monaco-editor .find-widget.visible')).toBeVisible();
  });
});

test('Ctrl+↓ and Ctrl+↑ go from block to block, the header at the top of the listing', async ({ app, page }) => {
  await waitForListing(page);
  /** the block's header is at the top of the listing, below the line above it */
  const atTop = async (adr: string) => {
    const box = await listing(page).boundingBox(), row = await headerRow(page, adr).boundingBox();
    return !!box && !!row && row.y - box.y >= 0 && row.y - box.y <= 2 * 20;
  };
  await expect(statusBar(page)).toContainText('$0810 · start');
  await listing(page).focus();

  await test.step('Ctrl+↓ goes to the next block; Esc goes back from a run of them at once', async () => {
    await page.keyboard.press('Control+ArrowDown');
    await expect(statusBar(page)).toContainText('$0866 · sub_0866');
    await expect.poll(() => atTop('0866')).toBe(true);
    await page.keyboard.press('Control+ArrowDown');
    await expect(statusBar(page)).toContainText('$08ae · sub_08ae');
    await expect.poll(() => atTop('08ae')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('Ctrl+↑ goes to the start of the block, then to the one before', async () => {
    await goTo(page, '$0870');
    await page.keyboard.press('Control+ArrowUp');
    await expect(statusBar(page)).toContainText('$0866 · sub_0866');
    await page.keyboard.press('Control+ArrowUp');
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('a folded block stays folded: the cursor stops on its header', async () => {
    await goTo(page, 'sine_09b5');
    await page.keyboard.press('f');
    await expect(headerRow(page, '09b5').locator('.hdr-folded')).toBeVisible();
    await goTo(page, 'txt_0985');
    await page.keyboard.press('Control+ArrowDown');
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await page.keyboard.press('Control+ArrowDown');
    await expect(statusBar(page)).toContainText('$0ab5');
    await page.keyboard.press('Control+ArrowUp');
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await expect(headerRow(page, '09b5').locator('.hdr-folded')).toBeVisible();
  });

  await test.step('the buttons in the toolbar do the same (the default window has them, a narrower one not), and the last block goes no further', async () => {
    await expect(page.getByRole('button', { name: 'Next block', exact: true })).toBeVisible();
    // (an editor of 715 px or less: a window of about 1370 px)
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1340, 920); });
    await expect(page.getByRole('button', { name: 'Next block', exact: true })).toBeHidden();
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1920, 920); });
    await page.getByRole('button', { name: 'Next block', exact: true }).click();
    await expect(statusBar(page)).toContainText('$0ab5');
    await expect(listing(page)).toBeFocused();
    await page.getByRole('button', { name: 'Previous block', exact: true }).click();
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await goTo(page, 'charset_3000');
    await page.keyboard.press('Control+ArrowDown');
    await expect(statusBar(page)).toContainText('$3000 · charset_3000');
  });
});

test('exclude a block from the build', async ({ page }) => {
  await waitForListing(page);
  await goTo(page, 'sine_09b5');

  await test.step('right-click → Exclude block from the build', async () => {
    await headerRow(page, '09b5').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Exclude block from the build');
    await expect(toast(page, '$09b5–$0ab4 is left out of the build')).toBeVisible();
    await expect(headerRow(page, '09b5').locator('.hdr-excluded')).toBeVisible();
    const text = (await listingRows(page)).map(r => r.text);
    expect(text).toContain('#if INCLUDE_sine_09b5');
    expect(text).toContain('.label sine_09b5 = $09b5');
    expect(text).toContain('#endif');
    expect(text).toContain('// #define INCLUDE_sine_09b5');
  });

  await test.step('F7 verifies the rest and says what was left out', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(page.locator('.bottom .build')).toContainText('(256 bytes left out of the build)');
  });

  await test.step('the inspector puts it back', async () => {
    await page.keyboard.press('Control+j');
    await goTo(page, 'sine_09b5');
    const box = page.locator('.inspector').getByLabel('Include in the build');
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(headerRow(page, '09b5').locator('.hdr-excluded')).toHaveCount(0);
    await expect(box).toBeChecked();
  });
});

test('junk is left out of everything, and the Junk list puts it back (11.7)', async ({ page }) => {
  await waitForListing(page);
  await goTo(page, 'sine_09b5');

  await test.step('right-click → Mark block as junk', async () => {
    await headerRow(page, '09b5').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Mark block as junk (left out of everything)');
    await expect(toast(page, '$09b5–$0ab4 is junk (256 bytes)')).toBeVisible();
    await expect(headerRow(page, '09b5')).toHaveCount(0);
    const text = (await listingRows(page)).map(r => r.text);
    // nothing of it: no #if, no #define, no .label; the code reads the bare address
    expect(text.filter(t => /sine_09b5|INCLUDE_/.test(t))).toEqual([]);
    expect(text.some(t => t.includes('lda $09b5,x'))).toBe(true);
    expect(text).toContain('.pc = $0ab5 "Data"');
  });

  await test.step('F7 verifies the rest', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(page.locator('.bottom .build')).toContainText('(256 bytes left out of the build)');
  });

  await test.step('the Junk list shows it, and Include again puts it back', async () => {
    await openSection(page, 'Junk');
    const list = page.getByRole('list', { name: 'Junk' });
    await expect(list.getByRole('listitem')).toHaveText([/^\$09b5–\$0ab4\s*256 B · ([0-9a-f]{2} ){7}[0-9a-f]{2} …$/i]);
    await list.getByRole('button', { name: 'Include $09b5–$0ab4 again' }).click();
    await expect(toast(page, '$09b5–$0ab4 is back in the listing, the source and the output')).toBeVisible();
    await expect(headerRow(page, '09b5')).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Junk', exact: true })).toHaveCount(0);
  });

  await test.step('Ctrl+Z makes it junk again', async () => {
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(headerRow(page, '09b5')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Junk' }).getByRole('listitem')).toHaveCount(1);
  });
});

test('any range is junk, not only a block: Mark selection as → Junk, the Inspector\'s Junk… and Mark range as junk… (11.7)', async ({ page }) => {
  await waitForListing(page);
  const dialog = page.getByRole('dialog', { name: 'Mark range as junk' });
  // the listing is virtualized: collapse the build panel so every header used below is on screen
  await page.keyboard.press('Control+j');
  await expect(page.locator('section.bottom')).toHaveClass(/collapsed/);
  await goTo(page, '$0951');
  const selectBlocks = async () => {
    await headerRow(page, '0939').click();
    await headerRow(page, '0960').click({ modifiers: ['Shift'] });
    await expect(statusBar(page)).toContainText('sel $0939–$0984 (76 B)');
  };

  await test.step('three blocks selected: right-click → Mark selection as → Junk', async () => {
    await selectBlocks();
    await headerRow(page, '0949').click({ button: 'right' });
    await fromSubmenu(page, 'Mark selection as', 'Junk (left out of everything)');
    await expect(toast(page, '$0939–$0984 is junk (76 bytes)')).toBeVisible();
    for (const adr of ['0939', '0949', '0960']) await expect(headerRow(page, adr)).toHaveCount(0);
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(headerRow(page, '0949')).toHaveCount(1);
  });

  await test.step('the Inspector\'s Junk… opens the range with the selection in it', async () => {
    await selectBlocks();
    await page.locator('.inspector').getByRole('button', { name: 'Junk…' }).click();
    await expect(dialog.locator('#junk-start')).toHaveValue('$0939');
    await expect(dialog.locator('#junk-end')).toHaveValue('$0984');
    await expect(dialog).toContainText('$0939–$0984 becomes junk: 76 bytes left out of the listing, the source and the output.');
    await expect(dialog).toContainText('3 blocks go with it:');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(headerRow(page, '0949')).toHaveCount(1);
  });

  await test.step('Block → Mark range as junk…: any start and end, what goes and what is cut, then Enter', async () => {
    // a click on the header selects its block alone
    await headerRow(page, '0939').click();
    await headerRow(page, '0939').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Mark range as junk… (start, end)');
    await expect(dialog.locator('#junk-start')).toHaveValue('$0939');
    await expect(dialog.locator('#junk-end')).toHaveValue('$0948');
    await dialog.locator('#junk-start').fill('$0900');
    await dialog.locator('#junk-end').fill('$08ff');
    await expect(dialog).toContainText('The end $08ff comes before the start $0900.');
    await expect(dialog.getByRole('button', { name: 'Mark as junk' })).toBeDisabled();
    await dialog.locator('#junk-end').fill('$09bf');
    await expect(dialog).toContainText('$0900–$09bf becomes junk: 192 bytes left out of the listing, the source and the output.');
    await expect(dialog).toContainText('12 blocks go with it:');
    await expect(dialog).toContainText('$08b7–$0915 is cut: $08b7–$08ff stays');
    await expect(dialog).toContainText('$09b5–$0ab4 is cut: $09c0–$0ab4 stays');
    await dialog.locator('#junk-end').press('Enter');
    await expect(toast(page, '$0900–$09bf is junk (192 bytes)')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    for (const adr of ['0916', '0939', '0985', '09b5']) await expect(headerRow(page, adr)).toHaveCount(0);
    await expect(headerRow(page, '09c0')).toHaveCount(1);
  });

  await test.step('the Junk list\'s + marks more: a range that touches the junk joins it', async () => {
    await openSection(page, 'Junk');
    const list = page.getByRole('list', { name: 'Junk' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByRole('listitem')).toContainText('$0900–$09bf');
    await page.getByRole('button', { name: 'Mark range as junk' }).click();
    // the cursor is on the block after the junk: from there to its end
    await expect(dialog.locator('#junk-start')).toHaveValue('$09c0');
    await expect(dialog.locator('#junk-end')).toHaveValue('$0ab4');
    await expect(dialog).toContainText('It joins the junk at $0900–$09bf: one area in the Junk list.');
    await dialog.getByRole('button', { name: 'Mark as junk' }).click();
    await expect(toast(page, '$09c0–$0ab4 is junk (245 bytes)')).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list.getByRole('listitem')).toContainText('$0900–$0ab4');
  });
});

test('text in mixed case', async ({ page }) => {
  await waitForListing(page);
  await goTo(page, 'txt_0985'); // screen codes, upper case set
  const rows = async () => (await listingRows(page)).map(r => r.text);
  expect(await rows()).toContain('.text "HELLO FROM THE MIMIR STUDIO DEMO!       ENJOY!!"');
  const type = page.locator('.inspector').getByLabel('Type');
  await expect(type).toHaveValue('textsc');
  await type.selectOption('textscmix');
  await expect(type).toHaveValue('textscmix');
  await expect(headerRow(page, '0985')).toContainText('Text (screen codes, mixed case)');
  const text = await rows();
  expect(text).toContain('.encoding "screencode_mixed"');
  expect(text).toContain('.text "hello from the mimir studio demo!       enjoy!!"');
  await expect(page.locator('.inspector .text-prev')).toContainText('hello from the mimir studio demo');
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
});

const rowAt = (rows: ListingRow[], adr: string) => rows.find(r => !r.hdr && r.adr === adr && r.text && !r.text.endsWith(':'));
const headerAt = (rows: ListingRow[], adr: string) => rows.find(r => r.hdr && r.adr === adr);
const userHeader = (page: Page, adr: string) => listing(page).locator('.row.hdr', { has: page.locator('.adr', { hasText: adr }) }).locator('.hdr-user');

test('open a PRG, save and export through stubbed file dialogs', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const prg = join(repoDir, 'fixtures/prg/raster-demo.prg');

  const file = page.getByRole('button', { name: 'File', exact: true });
  const menu = page.getByRole('menu');

  await test.step('File → Open PRG files… opens a PRG; the File button closes its menu too', async () => {
    await file.click();
    await expect(file).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('menuitem')).toHaveText(['Smart attach…', 'Open PRG files…Ctrl+O', 'Open a cartridge (.crt)…', 'Open a VICE snapshot (.vsf)…', 'Mount disk images (D64, G64)…', 'Insert tape images (TAP, T64)…', 'Continue in the Assembler…', 'Save: create a project from this work…Ctrl+S']);
    await file.click();
    await expect(menu).toBeHidden();
    await expect(file).toHaveAttribute('aria-expanded', 'false');

    await stubDialogs(app, { open: [prg] });
    await file.click();
    await menu.getByRole('menuitem', { name: 'Open PRG files…' }).click();
    await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('rename, then File → Save makes a project of the work', async () => {
    await goTo(page, OLD);
    await page.keyboard.press('n');
    await page.getByLabel('Label at $092d').fill(NEW);
    await page.getByLabel('Label at $092d').press('Enter');
    await expect(statusBar(page)).toContainText(`$092d · ${NEW}`);

    await file.click();
    await menu.getByRole('menuitem', { name: 'Save: create a project from this work…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create a project from this work' });
    await expect(dialog.getByLabel('Name')).toHaveValue('raster-demo');
    await dialog.getByLabel('Name').fill('demo');
    await stubDialogs(app, { open: [work] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await expect(dialog.locator('.np-parent')).toContainText(work);
    await dialog.getByRole('button', { name: 'Create project and move the work' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, `Created the project demo in ${join(work, 'demo')}: the work is saved there`)).toBeVisible();
    expect(readFileSync(join(work, 'demo', 'demo.mimir.json'), 'utf8')).toContain(NEW);
    await expect(page.getByRole('button', { name: 'Project demo' })).toBeVisible();

    await file.click();
    await menu.getByRole('menuitem', { name: 'Save project' }).click();
    await expect(toast(page, `Project saved to ${join(work, 'demo', 'demo.mimir.json')}`)).toBeVisible();
  });

  await test.step("Ctrl+E verifies and exports the Kick Assembler project into the project's source folder", async () => {
    const out = join(work, 'demo', 'source');
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['raster-demo.asm', 'raster-demo.mimir.json', 'build.bat', 'build.sh', 'include', 'original']));
    const asm = readFileSync(join(out, 'raster-demo.asm'), 'utf8');
    expect(asm).toContain(`ldx ${NEW}`);
    expect(asm).not.toContain(OLD);
    expect(existsSync(join(out, 'original', 'raster-demo.prg'))).toBe(true);
    // nothing to put in it: no bookmarks, no comments
    expect(existsSync(join(out, 'NOTES.html'))).toBe(false);
  });
});

test('the File menu opens each kind of file with a dialog of its own, and the Explorer shows it in its section', async ({ app, page }) => {
  await waitForListing(page);
  const file = page.getByRole('button', { name: 'File', exact: true });
  const explorer = page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Explorer' });
  const expanded = (name: string) => page.getByRole('region', { name, exact: true }).locator('.sec-toggle');
  /** the title, filters and selection of the last open dialog */
  const lastDialog = () => app.evaluate(() => {
    const all = (globalThis as unknown as { dialogOptions?: { title?: string; filters?: { name: string; extensions: string[] }[]; properties?: string[] }[] }).dialogOptions ?? [];
    const o = all[all.length - 1];
    return { title: o?.title, filters: o?.filters?.map(f => `${f.name}: ${f.extensions.join(' ')}`), properties: o?.properties };
  });
  /** another view in the side panel, every Explorer section closed: the File menu's choice brings them back. What was
   *  opened before is analysed first, so the sections its analysis opens (Loaders, Program start) are open before
   *  they are closed, not after */
  const elsewhere = async () => {
    await expect(statusBar(page)).not.toContainText('analysing');
    const open = page.locator('.side-sec .sec-toggle[aria-expanded="true"]');
    while (await open.count()) await open.first().click();
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Blocks' }).click();
    await expect(explorer).toHaveAttribute('aria-pressed', 'false');
  };
  const choose = async (item: string, path: string) => {
    await stubDialogs(app, { open: [path] });
    await file.click();
    await page.getByRole('menu').getByRole('menuitem', { name: item }).click();
  };

  await test.step('Mount disk images (D64, G64)…: the Explorer, with the disk open', async () => {
    await elsewhere();
    await choose('Mount disk images (D64, G64)…', join(repoDir, 'fixtures/d64/mimir-demo.d64'));
    await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(expanded('Disk')).toHaveAttribute('aria-expanded', 'true');
    await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem')).toHaveCount(3);
  });

  await test.step('Open PRG files…: PRGs, several at once; Files folds up, and Program start opens for its BASIC SYS', async () => {
    await elsewhere();
    await choose('Open PRG files…', join(repoDir, 'fixtures/prg/raster-demo.prg'));
    await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
    expect(await lastDialog()).toEqual({ title: 'Open PRG files', filters: ['C64 programs: prg PRG', 'All files: *'], properties: ['openFile', 'multiSelections'] });
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
    await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('region', { name: 'Program start' })).toContainText('BASIC SYS');
    // no loader in it: Loaders stays a name in the line of empty sections (spec 14.1, Tomma sektioner)
    await expect(statusBar(page)).not.toContainText('analysing');
    await expect(emptySections(page).getByRole('button', { name: 'Loaders' })).toBeVisible();
    await expectFiles(page, ['raster-demo.prg']);
  });

  await test.step('a file with a loader: Loaders opens, and Program start; one opened while Files is open folds it up', async () => {
    await elsewhere();
    // Files open in the Explorer, the other view left for it
    await explorer.click();
    await openSection(page, 'Files');
    await choose('Open PRG files…', join(repoDir, 'fixtures/prg/loader-demo.prg'));
    await expect(toast(page, 'Loaded loader-demo.prg at $0801')).toBeVisible();
    await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
    await expect(expanded('Loaders')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('region', { name: 'Loaders' }).getByLabel('Spindle (lft)')).toBeVisible();
    await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  });

  await test.step('the Drive code tab, beside the listing: the drive code re-assembled, the same bytes again', async () => {
    await page.getByRole('tab', { name: 'Drive code' }).click();
    await expect(page.locator('.drive-check')).toHaveText('Re-assembles to the same 45 bytes');
    await expect(page.locator('.drive .monaco-editor')).toContainText('loader-demo.prg: the drive code, re-assembled');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('a program without a start of its own: Program start stays closed (the load address is no start)', async () => {
    await elsewhere();
    await choose('Open PRG files…', join(repoDir, 'fixtures/prg/spindle-demo.prg'));
    await expect(toast(page, 'Loaded spindle-demo.prg at $0400')).toBeVisible();
    await expect(statusBar(page)).not.toContainText('analysing');
    await expect(page.getByRole('region', { name: 'Program start' })).toContainText('$0400');
    await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'false');
  });

  await test.step('Open a VICE snapshot (.vsf)…: one snapshot; Files folds up, and Program start opens for its SYS', async () => {
    await elsewhere();
    // Files open in the Explorer, the other view left for it
    await explorer.click();
    await openSection(page, 'Files');
    await choose('Open a VICE snapshot (.vsf)…', join(repoDir, 'fixtures/vsf/raster-demo.vsf'));
    await expect(toast(page, /Loaded raster-demo\.prg at \$0200 from a VICE/)).toBeVisible();
    expect(await lastDialog()).toEqual({ title: 'Open a VICE snapshot', filters: ['VICE snapshots: vsf VSF', 'All files: *'], properties: ['openFile'] });
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
    await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  });

  await test.step('Open a cartridge (.crt)…: one cartridge, and its banks open', async () => {
    await elsewhere();
    await choose('Open a cartridge (.crt)…', join(repoDir, 'fixtures/crt/mimir-demo.crt'));
    await expect(toast(page, 'Opened the cartridge mimir-demo.crt')).toBeVisible();
    expect(await lastDialog()).toEqual({ title: 'Open a cartridge', filters: ['C64 cartridges: crt CRT', 'All files: *'], properties: ['openFile'] });
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(expanded('Cartridge')).toHaveAttribute('aria-expanded', 'true');
    await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: 'Banks of mimir-demo.crt' }).getByRole('listitem')).toHaveCount(2);
    // its vectors are a start
    await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  });

  await test.step('Ctrl+O still asks for any of them, and leaves the side panel as it is', async () => {
    await elsewhere();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(statusBar(page)).toContainText('$0810 · start');
    expect((await lastDialog()).filters).toEqual(['C64 programs, VICE snapshots and cartridges: prg PRG vsf VSF crt CRT', 'All files: *']);
    await expect(explorer).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('a cartridge opened with Ctrl+O shows the Explorer too, with its banks', async () => {
    await elsewhere();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/crt/mimir-demo.crt')] });
    await page.keyboard.press('Control+o');
    // (the toast of the cartridge opened before may still be there)
    await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(expanded('Cartridge')).toHaveAttribute('aria-expanded', 'true');
  });
});

test('a file opened as the analysis of the one before comes in opens at its own start, not at the start of the one before', async ({ app, page }) => {
  await waitForListing(page);
  // the cartridge: its analysis is in, and the deep analysis of it is still at work (a new project has it on)
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/crt/mimir-demo.crt')] });
  await page.keyboard.press('Control+o');
  await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
  await expect(statusBar(page)).not.toContainText('analysing');
  // Ctrl+O, and the PRG is picked 300 ms later while the page is busy: the deep analysis of the cartridge comes in
  // first, and the PRG opens before the page has drawn it. The cartridge's analysis was then the first the PRG's empty
  // cursor saw, and the cursor stayed at the cartridge's start ($8009) once the PRG's own analysis was in
  await app.evaluate(({ dialog }, path) => {
    const d = dialog as unknown as Record<string, unknown>;
    d.showOpenDialog = async () => { await new Promise(r => setTimeout(r, 300)); return { canceled: false, filePaths: [path] }; };
  }, join(repoDir, 'fixtures/prg/raster-demo.prg'));
  await page.evaluate(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    const t = performance.now();
    while (performance.now() - t < 1500) { /* the page busy: the analysis and the dialog's answer wait */ }
  });
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await expect(statusBar(page)).toContainText('1 file');
  await expect(statusBar(page)).not.toContainText('analysing');
  await expect(statusBar(page)).toContainText('$0810 · start');
});

test('Smart attach opens each file as its extension says, and Brokkr packs a Kick Assembler source', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  const smart = async (...paths: string[]) => { await stubDialogs(app, { open: paths }); await fromFileMenu(page, 'Smart attach…'); };

  await test.step('a PRG and a D64 from one dialog: the PRG opens and the disk is mounted', async () => {
    await smart(join(repoDir, 'fixtures/prg/raster-demo.prg'), join(repoDir, 'fixtures/d64/mimir-demo.d64'));
    await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
    await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
    await expectFiles(page, ['raster-demo.prg']);
    await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem')).toHaveCount(3);
    const o = await app.evaluate(() => {
      const all = (globalThis as unknown as { dialogOptions?: { title?: string; filters?: { name: string; extensions: string[] }[]; properties?: string[] }[] }).dialogOptions ?? [];
      const d = all[all.length - 1];
      return { title: d?.title, filters: d?.filters?.map(f => `${f.name}: ${f.extensions.join(' ')}`), properties: d?.properties };
    });
    expect(o).toEqual({ title: 'Smart attach', filters: ['PRGs, snapshots, cartridges, D64 and G64 disks, TAP and T64 tapes, Mimir projects and Kick Assembler or 64tass sources: prg PRG vsf VSF crt CRT d64 D64 g64 G64 tap TAP t64 T64 json JSON asm ASM', 'All files: *'], properties: ['openFile', 'multiSelections'] });
  });

  await test.step('a VICE snapshot and a cartridge, each by its extension', async () => {
    await expect(statusBar(page)).not.toContainText('analysing');
    await smart(join(repoDir, 'fixtures/vsf/raster-demo.vsf'));
    await expect(toast(page, /Loaded raster-demo\.prg at \$0200 from a VICE/)).toBeVisible();
    await expect(statusBar(page)).not.toContainText('analysing');
    await smart(join(repoDir, 'fixtures/crt/mimir-demo.crt'));
    await expect(toast(page, 'Opened the cartridge mimir-demo.crt')).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });

  await test.step('a Kick Assembler source goes to Brokkr: Pack a file over the work, which stays as it was', async () => {
    const source = join(work, 'my border.asm');
    writeFileSync(source, 'BasicUpstart2(start)\nstart:\n  inc $d020\n  jmp start\n');
    // a second source is left, and said so
    await smart(source, join(work, 'other.asm'));
    await expect(toast(page, 'Not opened: other.asm (Brokkr packs one source at a time)')).toBeVisible();
    const over = page.getByRole('dialog', { name: 'Pack a file' });
    await expect(over.getByRole('heading', { name: 'Pack a file' })).toBeVisible();
    await expect(over.getByRole('tablist', { name: 'Packer' }).getByRole('tab', { name: 'Brokkr' })).toHaveAttribute('aria-selected', 'true');
    await expect(over.locator('.qp-source')).toContainText('my border.asm');
    if (kickJar && existsSync(kickJar)) {
      await expect(over.getByRole('list', { name: 'Files to pack' })).toContainText('my border.prg $0801', { timeout: 60_000 });
      const settings = over.getByLabel('Pack settings');
      await settings.getByRole('button', { name: 'Pack', exact: true }).click();
      await expect(settings.getByRole('status', { name: 'Packed file' })).toContainText('my border-brokkr.prg', { timeout: 120_000 });
      expect(existsSync(join(work, 'my border-brokkr.prg'))).toBe(true);
    }
    // the work's keys wait while it is open
    await page.keyboard.press('g');
    await expect(page.getByRole('dialog', { name: 'Go to address, label or range' })).toHaveCount(0);
    await over.getByRole('button', { name: 'Back to the work' }).click();
    await expect(over).toBeHidden();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });

  await test.step('a project file opens the project, by itself', async () => {
    const copy = join(work, 'copy.mimir.json');
    await stubDialogs(app, { save: copy });
    await page.getByRole('button', { name: /^No project/ }).click();
    await page.getByRole('menuitem', { name: 'Save a copy of the project file…' }).click();
    await expect(toast(page, `A copy of the project saved to ${copy}`)).toBeVisible();
    await smart(copy, join(repoDir, 'fixtures/prg/raster-demo.prg'));
    await expect(toast(page, 'Not opened: raster-demo.prg (a project opens by itself)')).toBeVisible();
    await expect(toast(page, `Opened the project copy (${work})`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Project copy' })).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
  });
});

test('mount a .d64 and open its PRG files', async ({ app, page }) => {
  // fixtures/d64/mimir-demo.d64 (written with makeD64): "RASTER DEMO" (the demo), "SPRITE" at $c000, "NOTES" (SEQ)
  await waitForListing(page);
  const files = page.getByRole('list', { name: 'Files on mimir-demo.d64' });

  await test.step('File → Mount disk images (D64, G64)… lists the directory', async () => {
    await openSection(page, 'Files');
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await openSection(page, 'Disk');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    await expect(files.getByRole('listitem')).toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
    await expect(files.getByRole('listitem').nth(2)).toHaveClass(/off/);
    await expect(page.locator('.side-inner')).toContainText('613 blocks free');
    // the disk comes right under Files (the VICE quicksave and Loaders, empty, are names in the line under the cards)
    await expect.poll(() => page.locator('.side-sec').evaluateAll(s => s.map(e => e.getAttribute('aria-label'))))
      .toEqual(['Files', 'Disk', 'Program start', 'Memory map']);
    await expect(emptySections(page).getByRole('button')).toHaveText(['VICE quicksave', 'Loaders']);
  });

  await test.step('a click opens a PRG, + adds one to the project', async () => {
    await files.getByRole('listitem').filter({ hasText: 'RASTER DEMO' }).click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await page.getByRole('button', { name: 'Add SPRITE to this project' }).click();
    await expect(toast(page, 'Loaded SPRITE.prg at $c000')).toBeVisible();
    await expectFiles(page, ['RASTER DEMO.prg', 'SPRITE.prg']);
    // a SEQ file is listed but not opened
    await files.getByRole('listitem').filter({ hasText: 'NOTES' }).click();
    await expect(page.locator('.file-name')).toHaveCount(2);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the files in the project are marked; ↑ ↓ go from file to file, Enter opens one, Alt+↓ / Alt+↑ the next and the one before', async () => {
    const row = (name: string) => files.getByRole('listitem').filter({ hasText: name });
    await expect(row('RASTER DEMO')).toHaveAttribute('aria-current', 'true');
    await expect(row('SPRITE')).toHaveAttribute('aria-current', 'true');
    await row('RASTER DEMO').focus();
    await page.keyboard.press('ArrowDown');
    await expect(row('SPRITE')).toBeFocused();
    // NOTES (SEQ) does not open: the focus stays on SPRITE, and the listing's cursor does not move
    const at = await statusBar(page).textContent();
    await page.keyboard.press('ArrowDown');
    await expect(row('SPRITE')).toBeFocused();
    expect(await statusBar(page).textContent()).toBe(at);
    await page.keyboard.press('ArrowUp');
    await expect(row('RASTER DEMO')).toBeFocused();
    await page.keyboard.press('Enter');
    // SPRITE was added to the work, a change in no project: opening a file in its place asks first
    await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await expectFiles(page, ['RASTER DEMO.prg']);
    await expect(row('SPRITE')).not.toHaveAttribute('aria-current', 'true');
    // the next program on the disk, past its end, and back
    await page.keyboard.press('Alt+ArrowDown');
    await expectFiles(page, ['SPRITE.prg']);
    await expect(row('SPRITE')).toHaveAttribute('aria-current', 'true');
    await expect(row('RASTER DEMO')).not.toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(toast(page, 'That was the last program on mimir-demo.d64')).toBeVisible();
    await page.keyboard.press('Alt+ArrowUp');
    await expectFiles(page, ['RASTER DEMO.prg']);
  });

  await test.step('eject', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(files).toHaveCount(0);
    await expectFiles(page, ['RASTER DEMO.prg']);
  });
});

test('a disk cut short (a 40-track disk kept as 35 tracks): the files that go on past its end are marked and say why', async ({ workDir: work, app, page }) => {
  // as The Last Ninja +6 (TCS) in a 35-track D64: one file leaves the image at track 36, the next starts there.
  // fixtures/d64/mimir-demo.d64 made so: "RASTER DEMO" (49 blocks) goes on at 36/0 after its first block, "SPRITE"
  // starts at 36/8, "NOTES" stays whole
  const img = new Uint8Array(readFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64')));
  const off = (t: number, s: number) => { let n = 0; for (let i = 1; i < t; i++) n += i <= 17 ? 21 : i <= 24 ? 19 : i <= 30 ? 18 : 17; return (n + s) * 256; };
  const dir = off(18, 1), first = off(img[dir + 3], img[dir + 4]);
  img[first] = 36; img[first + 1] = 0;
  img[dir + 32 + 3] = 36; img[dir + 32 + 4] = 8;
  const cutDisk = join(work, 'cut.d64');
  writeFileSync(cutDisk, img);

  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [cutDisk] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted cut.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  await openSection(page, 'Disk');
  const rows = page.getByRole('list', { name: 'Files on cut.d64' }).getByRole('listitem');
  await expect(rows).toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
  await expect(rows.nth(0)).toHaveClass(/\bcut\b/);
  await expect(rows.nth(1)).toHaveClass(/\bcut\b/);
  await expect(rows.nth(2)).not.toHaveClass(/\bcut\b/);
  await expect(rows.nth(1)).toHaveAttribute('title', /^"SPRITE" starts at track 36 sector 8, past the end of this 35-track image: .* none of its 1 block is here/);
  await expect(page.locator('.disk-cut')).toHaveText('Cut short: this image holds 35 tracks, and "RASTER DEMO", "SPRITE" go on past them');

  // a click says why it does not open, and opens nothing
  await rows.nth(0).click();
  await expect(toast(page, '"RASTER DEMO" goes on at track 36 sector 0, past the end of this 35-track image: the disk had more tracks than were copied into the image, so 1 of its 49 blocks is here and the rest is not. Another copy of the release may have it whole')).toBeVisible();
  await expect(page.locator('.file-name').filter({ hasText: 'RASTER DEMO' })).toHaveCount(0);
});

test('the disk as a C64 lists it (Settings → General), and Mimir\'s list again', async ({ app, page }) => {
  // fixtures/d64/mimir-demo.d64: "RASTER DEMO" (49 blocks), "SPRITE", "NOTES" (SEQ); LIST of it on a C64 is checked
  // cell by cell against VICE in packages/core/test/dirlist.test.ts
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  await openSection(page, 'Disk');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const look = async (value: 'c64' | 'mimir') => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('The disk and the tape in the Explorer').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  const screen = page.getByRole('list', { name: 'Files on mimir-demo.d64, as a C64 lists them' });
  const item = (name: string) => screen.locator(`[role=listitem][aria-label*='"${name}"']`);

  await test.step('LOAD"$",8 and LIST: the C64\'s screen, a part of the listing per item', async () => {
    await look('c64');
    await expect(page.locator('.disk-row')).toHaveCount(0);
    await expect(page.locator('.disk-head')).toHaveCount(0);
    await expect.poll(() => screen.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['0 "MIMIR DEMO      " KR 2A', '49 "RASTER DEMO" PRG', '1 "SPRITE" PRG', '1    "NOTES"            SEQ', '613 BLOCKS FREE.', 'READY.']);
    // 27 columns of 8 pixels, a row of 8 for each line and the cursor's
    expect(await page.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([216, 56]);
    // blocks free is on the screen, not under it
    await expect(page.locator('.side-inner')).not.toContainText('613 blocks free');
  });

  await test.step('a file\'s rows open it, + adds it, ↑ ↓ go from file to file; Aa switches the character set', async () => {
    await item('RASTER DEMO').click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await page.getByRole('button', { name: 'Add SPRITE to this project' }).click();
    await expect(toast(page, 'Loaded SPRITE.prg at $c000')).toBeVisible();
    await expectFiles(page, ['RASTER DEMO.prg', 'SPRITE.prg']);
    await expect(item('RASTER DEMO')).toHaveAttribute('aria-current', 'true');
    await expect(item('SPRITE')).toHaveAttribute('aria-current', 'true');
    // NOTES (SEQ) is on the screen but does not open
    await expect(item('NOTES')).not.toHaveAttribute('tabindex', '0');
    await item('RASTER DEMO').focus();
    await page.keyboard.press('ArrowDown');
    await expect(item('SPRITE')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('SPRITE')).toBeFocused();
    const aa = page.getByRole('button', { name: 'Lower case character set' });
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'true');
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('Mimir\'s list again', async () => {
    await look('mimir');
    await expect(screen).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Lower case character set' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64', exact: true }).getByRole('listitem'))
      .toHaveText([/49\s*"RASTER DEMO"\s*PRG/, /1\s*"SPRITE"\s*PRG/, /1\s*"NOTES"\s*SEQ/]);
    await expect(page.locator('.side-inner')).toContainText('613 blocks free');
  });
});

test('an error stays until it is dismissed, the Messages tab keeps what the toasts said, and the status bar\'s items do what they show', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const selected = page.getByRole('region', { name: 'Panels' }).getByRole('tab', { selected: true });
  const item = (title: RegExp) => statusBar(page).getByTitle(title);

  await test.step('an error stays until it is dismissed; the status bar counts it and opens the Messages tab', async () => {
    const bad = join(work, 'broken.prg');
    writeFileSync(bad, Buffer.from([0x01]));
    await stubDialogs(app, { open: [bad] });
    await fromFileMenu(page, 'Open PRG files…');
    const err = toast(page, 'broken.prg: too short to be a PRG');
    await expect(err).toBeVisible();
    // past the 4.2 s the others stay
    await page.waitForTimeout(5000);
    await expect(err).toBeVisible();
    await err.getByRole('button', { name: 'Dismiss the message' }).click();
    await expect(err).toHaveCount(0);
    await item(/^Show the messages of this run \(\d+, 1 error\)/).click();
    await expect(selected).toHaveText(/^Messages\d+$/);
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem').first()).toContainText('broken.prg: too short to be a PRG');
  });

  await test.step('the status bar: the analysis opens its log, the files the Explorer, the cursor Go to, the assembler Settings, the round-trip Verify', async () => {
    await item(/^Show the Analysis log/).click();
    await expect(selected).toHaveText(/^Analysis log\d+$/);
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Blocks' }).click();
    await item(/^Show the files in the Explorer/).click();
    await expect(page.getByRole('region', { name: 'Files', exact: true }).locator('.sec-toggle')).toHaveAttribute('aria-expanded', 'true');
    await item(/^Go to an address/).click();
    await expect(page.getByRole('dialog', { name: 'Go to address, label or range' })).toBeVisible();
    await page.keyboard.press('Escape');
    await item(/^Settings: the toolchain/).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Cancel' }).click();
    await item(/^Verify the round-trip/).click();
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('Add PRG file… in the Explorer adds PRGs beside the open ones; the File menu opens and mounts', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const section = await openSection(page, 'Files');
  await expect(section.getByRole('button', { name: 'Open PRG…' })).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Mount D64/G64…' })).toHaveCount(0);

  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/spindle-demo.prg')] });
  await section.getByRole('button', { name: 'Add PRG file…' }).click();
  await expect(toast(page, 'Loaded spindle-demo.prg at $0400')).toBeVisible();
  await expectFiles(page, ['raster-demo.prg', 'spindle-demo.prg']);
  expect((await dialogOptions(app)).at(-1)?.title).toBe('Add PRG files to the project');
  // Ctrl+Z takes the added file out again
  await page.keyboard.press('Control+z');
  await expectFiles(page, ['raster-demo.prg']);
});

test('open a cartridge: every bank is in the listing, one after the other, and the .crt is rebuilt', async ({ workDir: work, app, page }) => {
  // fixtures/crt/mimir-demo.crt (packages/core/test/crt.test.ts): a Magic Desk of 2 banks; bank 0 starts it (CBM80)
  // and shows bank 1's text. Each bank is a space of its own (spec 13.9b): bank 1's $8000 is $18000
  const crtPath = join(repoDir, 'fixtures/crt/mimir-demo.crt'), crt = readFileSync(crtPath);
  await waitForListing(page);
  const banks = page.getByRole('list', { name: 'Banks of mimir-demo.crt' });

  await test.step('File → Open a cartridge (.crt)…: every chip opens, and the Explorer lists the banks', async () => {
    await openSection(page, 'Files');
    await stubDialogs(app, { open: [crtPath] });
    await fromFileMenu(page, 'Open a cartridge (.crt)…');
    await expect(toast(page, 'Opened the cartridge mimir-demo.crt: Magic Desk (Domark, HES Australia), 2 banks of 8 KB (16 KB), 8K mode; bank00_8000.prg at $8000, bank01_8000.prg at $8000')).toBeVisible();
    await openSection(page, 'Cartridge');
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
    await expect(banks.getByRole('listitem')).toHaveText([/0\s*\$8000 · start\s*8 KB/, /1\s*\$8000\s*8 KB/]);
    for (const row of await banks.getByRole('listitem').all()) await expect(row).toHaveClass(/on/);
    await expect(page.locator('.disk-head').first()).toContainText('"MIMIR DEMO"');
    await expect.poll(() => page.locator('.side-sec').evaluateAll(s => s.map(e => e.getAttribute('aria-label'))))
      .toEqual(['Files', 'Cartridge', 'Program start', 'Memory map']);
    await expect(emptySections(page).getByRole('button')).toHaveText(['VICE quicksave', 'Loaders']);
    // both banks in the listing, each under its own file bar; bank 0's vectors and signature, and the code they start
    // (read once the analysis is done: on a slow machine, a laptop on battery say, it is still running here)
    await expect(statusBar(page)).not.toContainText('analysing');
    const rows = await listingRows(page);
    expect(rows.filter(r => /\.asm · bank \d+$/.test(r.text.trim())).map(r => r.text.trim())).toEqual(['bank00_8000.asm · bank 0', 'bank01_8000.asm · bank 1']);
    expect(rows.some(r => /^cart_vectors:/.test(r.text.trim()))).toBe(true);
    expect(rows.some(r => r.text.includes('.text "CBM80"'))).toBe(true);
    expect(rows.some(r => /^warm_start:/.test(r.text.trim()))).toBe(true);
    await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
    // the offset in the .crt, left of the address (as in SourceGen): the 64-byte header and bank 0's CHIP header first
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+000059');
  });

  await test.step('a click on a bank goes to it; G takes a bank before the address', async () => {
    await banks.getByRole('listitem').nth(1).click();
    await expect(statusBar(page)).toContainText('bank 1 · $8000');
    // bank 1's data comes after bank 0's packet and its own CHIP header
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+002060');
    await expect(listing(page).locator('.row.cur .off')).toHaveAttribute('title', 'Offset $2060 (8288) in mimir-demo.crt');
    // Offset in the listing's view hides the column, and shows it again
    expect(await listingView(page, 'Offset')).toBe(true);
    await listingView(page, 'Offset', false);
    await expect(listing(page).locator('.off')).toHaveCount(0);
    await listingView(page, 'Offset', true);
    await expect(listing(page).locator('.row.cur .off')).toHaveText('+002060');
    // the Inspector's memory map shows the cursor's bank
    await expect(page.locator('.insp-sec .sec-head').first()).toContainText('Memory map · bank 1');
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('0:8009');
    await page.locator('#goto-input').press('Enter');
    await expect(statusBar(page)).toContainText('bank 0 · $8009 · start');
  });

  await test.step('a name and a type set in bank 1 stay in bank 1', async () => {
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('1:8000');
    await page.locator('#goto-input').press('Enter');
    await page.keyboard.press('n');
    await page.getByLabel('Label at $8000').fill('bank1_text');
    await page.getByLabel('Label at $8000').press('Enter');
    await expect(statusBar(page)).toContainText('bank 1 · $8000 · bank1_text');
    const rows = await listingRows(page);
    expect(rows.filter(r => /^bank1_text:/.test(r.text.trim()))).toHaveLength(1);
    expect(rows.some(r => /^cart_vectors:/.test(r.text.trim()))).toBe(true);
  });

  await test.step('× leaves a bank out of the project, + adds it again', async () => {
    await banks.getByRole('listitem').nth(1).hover();
    await page.getByRole('button', { name: 'Leave bank 1 out of the project' }).click();
    await expectFiles(page, ['bank00_8000.prg']);
    await expect(banks.getByRole('listitem').nth(1)).toHaveClass(/out/);
    await page.getByRole('button', { name: 'Add bank 1 to this project' }).click();
    await expect(toast(page, 'Added bank 1 of mimir-demo.crt: bank01_8000.prg at $8000')).toBeVisible();
    await expectFiles(page, ['bank00_8000.prg', 'bank01_8000.prg']);
    // the name given in bank 1 is still there
    expect((await listingRows(page)).some(r => /^bank1_text:/.test(r.text.trim()))).toBe(true);
  });

  await test.step('Memory and Graphics show the bank picked over them; the cursor goes along, to the same address', async () => {
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('0:8009');
    await page.locator('#goto-input').press('Enter');
    await page.getByRole('tab', { name: 'Memory' }).click();
    const pick = page.getByLabel('Cartridge bank');
    const row = page.getByLabel('Memory dump').locator('.mon-row', { has: page.locator('.mon-adr', { hasText: /C:8000/ }) });
    await expect(pick).toHaveValue('0');
    await expect(pick.locator('option')).toHaveText(['All banks', '0 · $8000 · start', '1 · $8000']);
    // bank 0's cartridge vectors and CBM80, then bank 1's text at the same address
    await expect(row).toContainText('09 80 34 80  c3 c2 cd 38');
    // the bank before the row's >C:
    await expect(row.locator('.mon-adr')).toHaveText(/^0 >C:8000/);
    await pick.selectOption('1');
    await expect(statusBar(page)).toContainText('bank 1 · $8009');
    await expect(row).toContainText('0d 09 0d 09  12 20 13 14');
    await expect(row.locator('.mon-adr')).toHaveText(/^1 >C:8000/);
    await expect(page.locator('.monv .gfxv-info')).toContainText('$8009 = $04');
    await expect(page.getByRole('button', { name: 'Next bank' })).toBeDisabled();
    // Graphics shows the cursor's bank too, and the arrow steps back to bank 0
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await expect(pick).toHaveValue('1');
    await page.getByRole('button', { name: 'Previous bank' }).click();
    await expect(pick).toHaveValue('0');
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    await expect(page.getByRole('button', { name: 'Previous bank' })).toBeDisabled();
    // a bank out of the project is in the list, but cannot be picked until + adds it
    await banks.getByRole('listitem').nth(1).hover();
    await page.getByRole('button', { name: 'Leave bank 1 out of the project' }).click();
    await expect(pick.locator('option')).toHaveText(['0 · $8000 · start', '1 · $8000 (not in the project)']);
    await expect(pick.locator('option').nth(1)).toBeDisabled();
    await expect(pick).toHaveValue('0');
    await page.getByRole('button', { name: 'Add bank 1 to this project' }).click();
    await expect(pick.locator('option[value="1"]')).toBeEnabled();
    // the listing has bank 1 again once its analysis is in (the option is enabled as + adds it, before that): bank 0
    // alone is analysed without banks, and the status bar then shows the cursor without its bank. Scrolled before
    // that, the listing ends in bank 0, and Memory rightly opens there
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    await page.getByRole('tab', { name: 'Listing' }).click();
    // the listing scrolled into bank 1 (the cursor stays in bank 0, off screen): Memory opens in bank 1, there
    // (asked again until the listing has drawn its rows there: two frames are not always enough, and with none of them
    // drawn yet there is no address to read, NaN). Bank 1's lines are 460 px, less than the listing's height in the
    // window the tests have (516 px since the banner over it is one line), so the window is made lower: the listing
    // scrolled to its end then starts in bank 1. It stays so for the next step, which opens Memory where the listing is
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 760));
    await expect.poll(() => listing(page).evaluate(el => el.clientHeight)).toBeLessThan(400);
    let top = NaN;
    await expect.poll(async () => (top = await listing(page).evaluate(async el => {
      el.scrollTop = el.scrollHeight;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const rows = [...el.querySelectorAll<HTMLElement>('.row')].filter(r => r.querySelector('.adr')?.textContent?.trim()).sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
      return parseInt(rows.find(r => parseFloat(r.style.top) >= el.scrollTop - 1)?.querySelector('.adr')?.textContent ?? '', 16);
    })), { timeout: 10_000 }).not.toBeNaN();
    await page.getByRole('tab', { name: 'Memory' }).click();
    await expect(pick).toHaveValue('1');
    await expect(statusBar(page)).toContainText('bank 0 · $8009');
    // the dump's top row holds the listing's top address, and bank 1's bytes are shown
    await expect.poll(() => page.getByLabel('Memory dump').evaluate(el => {
      const row = [...el.querySelectorAll<HTMLElement>('.mon-row')].find(r => parseFloat(r.style.top) <= el.scrollTop + 1 && parseFloat(r.style.top) + 20 > el.scrollTop + 1);
      return parseInt(/C:([0-9a-f]{4})/.exec(row?.textContent ?? '')?.[1] ?? '', 16);
    })).toBe(top - (top % 16));
    await expect(row).toContainText('0d 09 0d 09');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('All banks shows every bank in Memory and Graphics, and is All banks in one .asm', async () => {
    const pick = page.getByLabel('Cartridge bank'), one = page.getByRole('checkbox', { name: 'All banks in one .asm' });
    const dump = page.getByLabel('Memory dump');
    await page.getByRole('tab', { name: 'Memory' }).click();
    await pick.selectOption('all');
    await expect(one).toBeChecked();
    // the dump starts where the listing was, in bank 1: its line over its rows, at bank addresses
    await expect(dump.locator('.mon-bank', { hasText: 'bank 1' })).toHaveText('bank 1 · $8000–$9fff');
    // a command takes the bank before the address: bank 0 is before bank 1
    const command = async (c: string) => { await page.getByLabel('Monitor command').fill(c); await page.getByLabel('Monitor command').press('Enter'); };
    await command('m 0:8000');
    await expect(dump.locator('.mon-bank', { hasText: 'bank 0' })).toHaveText('bank 0 · $8000–$9fff');
    await expect(statusBar(page)).toContainText('bank 0 · $8000');
    await expect(page.locator('.monv .gfxv-info')).toContainText('0:$8000 = $09');
    await command('m 1:8000');
    await expect(statusBar(page)).toContainText('bank 1 · $8000');
    await expect(page.locator('.monv .gfxv-info')).toContainText('1:$8000 = $0d');
    // each row has its own bank before its >C:
    await expect(dump.locator('.mon-row', { has: page.locator('.mon-adr', { hasText: /^1 >C:8000/ }) })).toContainText('0d 09 0d 09');
    await command('ii 0:8000');
    await expect(dump.locator('.mon-adr', { hasText: /^0 \*C:8000/ })).toBeVisible();
    await command('m 1:8000');
    // Graphics lays both banks out, one after the other
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await expect(pick).toHaveValue('all');
    await expect(page.locator('.gfxv-row.bank-top')).toHaveCount(2);
    await expect(page.locator('.gfxv-row.bank-top').nth(1)).toContainText('1:$8000');
    await expect(page.locator('.gfxv-info')).toContainText('cursor 1:$8000');
    // the checkbox off: one bank again, the cursor's
    await one.uncheck();
    await expect(pick).toHaveValue('1');
    await expect(page.locator('.gfxv-row.bank-top')).toHaveCount(0);
    // on with the checkbox, off by picking one bank
    await one.check();
    await expect(pick).toHaveValue('all');
    await pick.selectOption('0');
    await expect(one).not.toBeChecked();
    await expect(statusBar(page)).toContainText('bank 0 · $8000');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('F7 verifies both banks and the cartridge rebuilt from them', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('bank01_8000.asm');
    await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: mimir-demo.crt 16480 / 16480 bytes identical to mimir-demo.crt');
  });

  await test.step('Ctrl+E exports every bank\'s source, the cartridge\'s, and the image they build', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['bank00_8000.asm', 'bank01_8000.asm', 'mimir-demo.crt.asm', 'build.bat', 'out', 'original']));
    expect(readdirSync(out)).not.toContain('banks');
    expect(readFileSync(join(out, 'bank01_8000.asm'), 'utf8')).toContain('bank1_text:');
    expect(readFileSync(join(out, 'out', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'original', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/mimir-demo\.crt\.asm -odir out[^\n]*\r\nstart "" "%VICE%" .*-cartcrt out\\mimir-demo\.crt/);
  });

  await test.step('Build & Run attaches the rebuilt cartridge in VICE', async () => {
    // VICE itself is not started: a Windows program that ends at once stands in for it (the real VICE starting the
    // cartridge is tested in packages/core/test/vice.integration.test.ts)
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE started the cartridge mimir-demo\.crt/)).toBeVisible({ timeout: 120_000 });
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): the cartridge (.+?\.crt) attached \(-cartcrt\)/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    expect(readFileSync(started![1])).toEqual(crt);
  });
});

test('a cartridge with every bank in one .asm: the listing, the source, verify and export', async ({ workDir: work, app, page }) => {
  // spec 13.9c: All banks in one .asm (Explorer → Cartridge) makes mimir-demo.crt.asm, which writes the whole image
  const crtPath = join(repoDir, 'fixtures/crt/mimir-demo.crt'), crt = readFileSync(crtPath);
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [crtPath] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, /^Opened the cartridge mimir-demo\.crt/)).toBeVisible();
  await openSection(page, 'Cartridge');
  const one = page.getByRole('checkbox', { name: 'All banks in one .asm' });

  await test.step('the box makes one source of every bank, under one file bar', async () => {
    await expect(one).not.toBeChecked();
    await one.check();
    await expect(one).toBeChecked();
    // the listing comes when the worker has rendered it as one source
    await expect.poll(async () => (await listingRows(page)).filter(r => /\.asm( · |$)/.test(r.text.trim())).map(r => r.text.trim()))
      .toEqual(['mimir-demo.crt.asm · every bank']);
    const rows = await listingRows(page);
    expect(rows.some(r => r.text.trim() === '.namespace bank00 {')).toBe(true);
    expect(rows.some(r => r.text.trim() === '.namespace bank01 {')).toBe(true);
    expect(rows.some(r => r.text.includes('.segmentout [segments="Bank01_8000"]'))).toBe(true);
    // editing goes on as before: a name in bank 1 (the box has the focus: the listing gets it back)
    await listing(page).locator('.row.cur').click();
    await page.keyboard.press('g');
    await page.locator('#goto-input').fill('1:8000');
    await page.locator('#goto-input').press('Enter');
    await page.keyboard.press('n');
    await page.getByLabel('Label at $8000').fill('bank1_text');
    await page.getByLabel('Label at $8000').press('Enter');
    await expect(statusBar(page)).toContainText('bank 1 · $8000 · bank1_text');
  });

  await test.step('the source tab shows the one .asm', async () => {
    await page.getByRole('tab', { name: 'mimir-demo.crt.asm' }).click();
    await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 });
    // the source opens at the listing's cursor: its head is at the top
    await page.locator('.monaco-editor .view-lines').first().click();
    await page.keyboard.press('Control+Home');
    await expect(page.locator('.monaco-editor .view-lines').first()).toContainText('every bank of the cartridge in one source');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('F7 verifies, and the export has the one source and a build that assembles it alone', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: mimir-demo.crt 16480 / 16480 bytes identical to mimir-demo.crt');
    const out = join(work, 'export-one');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    const asm = readdirSync(out).filter(f => f.endsWith('.asm'));
    expect(asm).toEqual(['mimir-demo.crt.asm']);
    expect(readFileSync(join(out, 'mimir-demo.crt.asm'), 'utf8')).toMatch(/\.namespace bank01 \{\n\.segment Bank01_8000\n[\s\S]*bank1_text:/);
    expect(readFileSync(join(out, 'out', 'mimir-demo.crt'))).toEqual(crt);
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/KICKASS%" mimir-demo\.crt\.asm -odir out[^\n]*\r\nstart "" "%VICE%" .*-moncommands out\\mimir-demo\.crt\.vs -cartcrt out\\mimir-demo\.crt/);
  });

  await test.step('off again: a source per chip', async () => {
    await one.uncheck();
    // the listing comes when the worker has rendered it again
    await expect.poll(async () => (await listingRows(page)).filter(r => /\.asm · bank \d+$/.test(r.text.trim())).map(r => r.text.trim()))
      .toEqual(['bank00_8000.asm · bank 0', 'bank01_8000.asm · bank 1']);
  });
});

test('the Terminal button opens a terminal in the project folder', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // record what the main process starts instead of opening a real terminal window
  await app.evaluate(() => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const cp = req('node:child_process'), { EventEmitter } = req('node:events');
    const g = globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string; jar?: string }[] };
    g.spawned = [];
    const real = cp.spawn;
    cp.spawn = (file: string, args: string[], o: { cwd: string; env: Record<string, string> }) => {
      // Kick Assembler (verify, export) still runs for real; Windows opens the terminal with `cmd /c start`
      const terminal = file === 'cmd.exe' ? /^\/d \/c start /.test(args[0] ?? '') : ['open', 'x-terminal-emulator'].includes(file);
      if (!terminal) return real(file, args, o);
      g.spawned.push({ file, args, cwd: o.cwd, jar: o.env.KICKASS_JAR });
      const child = Object.assign(new EventEmitter(), { pid: 4242, unref: () => {} });
      setImmediate(() => child.emit('spawn'));
      return child;
    };
  });
  const spawned = () => app.evaluate(() => (globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string }[] }).spawned);
  const home = await app.evaluate(() => (process as unknown as { mainModule: { require: (m: string) => { homedir: () => string } } }).mainModule.require('node:os').homedir());

  await test.step('with no folder opened yet it starts in the home folder', async () => {
    await page.getByRole('button', { name: 'Terminal' }).click();
    await expect(toast(page, `Terminal opened in ${home}`)).toBeVisible();
    expect((await spawned())[0]).toMatchObject({ file: process.platform === 'win32' ? 'cmd.exe' : expect.any(String), cwd: home });
    if (process.platform === 'win32') expect((await spawned())[0].args[0]).toMatch(/start "Mimir Studio" \/D .* powershell\.exe -NoLogo -NoExit -Command /);
  });

  await test.step('after an export it starts in the exported folder', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    await page.getByRole('button', { name: 'Terminal' }).click();
    await expect(toast(page, `Terminal opened in ${out}`)).toBeVisible();
    expect((await spawned())[1].cwd).toBe(out);
  });
});

test('the Editor button opens the export in the external editor, with its first .asm file', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // the editor set in Settings; what the main process starts is recorded instead of opening a real editor
  const subl = join(work, 'Sublime Text', 'subl.exe');
  mkdirSync(dirname(subl), { recursive: true });
  writeFileSync(subl, '');
  await app.evaluate((_e, exe) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const cp = req('node:child_process'), { EventEmitter } = req('node:events');
    const g = globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string }[] };
    g.spawned = [];
    const real = cp.spawn;
    cp.spawn = (file: string, args: string[], o: { cwd: string }) => {
      // Kick Assembler (verify, export) still runs for real
      if (file !== exe) return real(file, args, o);
      g.spawned.push({ file, args, cwd: o.cwd });
      const child = Object.assign(new EventEmitter(), { pid: 4242, unref: () => {} });
      setImmediate(() => child.emit('spawn'));
      return child;
    };
  }, subl);
  const spawned = () => app.evaluate(() => (globalThis as unknown as { spawned: { file: string; args: string[]; cwd: string }[] }).spawned);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
  await page.locator('#set-editorPath').fill(subl);
  await expect(page.locator('#set-editorArgs')).toHaveValue('{dir} {file}');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  const editor = page.getByRole('button', { name: 'Editor', exact: true });
  await expect(editor).toHaveAttribute('title', /^Open the export in Sublime Text:/);
  const out = join(work, 'export');

  await test.step('before an export it exports the project first, then opens that', async () => {
    await stubDialogs(app, { open: [out] });
    await editor.click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    await expect(toast(page, `Sublime Text opened ${out} with raster-demo.asm`)).toBeVisible();
    expect(await spawned()).toEqual([{ file: subl, args: [out, join(out, 'raster-demo.asm')], cwd: out }]);
  });

  await test.step('after it, the export is opened as it is', async () => {
    writeFileSync(join(out, 'raster-demo.asm'), '// edited in the editor\n');
    await editor.click();
    await expect.poll(async () => (await spawned()).length).toBe(2);
    expect((await spawned())[1]).toEqual({ file: subl, args: [out, join(out, 'raster-demo.asm')], cwd: out });
    expect(readFileSync(join(out, 'raster-demo.asm'), 'utf8')).toBe('// edited in the editor\n');
  });
});

test('Settings → Choose folder… finds the program in the folder picked', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  /** the folder dialogs answer `answers` in turn, then are cancelled; returns each dialog's title and start folder */
  const answer = async (...answers: string[][]) => {
    await app.evaluate(({ dialog }, a) => {
      const g = globalThis as unknown as { asked: { title?: string; defaultPath?: string; properties?: string[] }[] };
      g.asked = [];
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async (...args: unknown[]) => {
        const o = args[args.length - 1] as { title?: string; defaultPath?: string; properties?: string[] };
        g.asked.push({ title: o.title, defaultPath: o.defaultPath, properties: o.properties });
        const next = a.shift();
        return next ? { canceled: false, filePaths: next } : { canceled: true, filePaths: [] };
      };
    }, answers);
  };
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: { title?: string; defaultPath?: string; properties?: string[] }[] }).asked);
  const make = (...p: string[]) => { const f = join(work, ...p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, ''); return f; };
  // VICE unpacked from its zip (x64sc.exe in bin of the folder in it), Kick Assembler, an Exomizer release (win32)
  const x64sc = make('C64', 'vice', 'GTK3VICE-3.10-win64', 'bin', 'x64sc.exe');
  const jar = make('C64', 'KickAssembler', 'KickAss.jar');
  const exo = make('C64', 'exomizer-3.1.1', 'win32', 'exomizer.exe');
  const other = make('C64', 'tools', 'myunp.exe');
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const choose = (label: string) => settings.getByRole('button', { name: `Choose folder for ${label}`, exact: true });
  const toPage = (name: string) => settings.getByRole('tab', { name, exact: true }).click();

  await test.step('VICE: the folder it was unpacked to', async () => {
    await toPage('VICE & music');
    await answer([join(work, 'C64', 'vice')]);
    await choose('VICE emulator (x64sc)').click();
    await expect(settings.locator('#set-vicePath')).toHaveValue(x64sc);
    expect(await asked()).toEqual([expect.objectContaining({ title: 'Choose the folder VICE is in', properties: ['openDirectory'] })]);
  });

  await test.step('Kick Assembler and Exomizer: the folder, and its win32 folder', async () => {
    await toPage('Assemblers');
    await answer([join(work, 'C64', 'KickAssembler')]);
    await choose('KickAss.jar').click();
    await expect(settings.locator('#set-kickJar')).toHaveValue(jar);
    await toPage('Packers & editor');
    await answer([join(work, 'C64')]);
    await choose('Exomizer').click();
    await expect(settings.locator('#set-exomizerPath')).toHaveValue(exo);
  });

  await test.step('the dialog opens at the folder of the path set, above its bin folder', async () => {
    await toPage('VICE & music');
    await answer();
    await choose('VICE emulator (x64sc)').click();
    await expect.poll(asked).toEqual([expect.objectContaining({ defaultPath: join(work, 'C64', 'vice', 'GTK3VICE-3.10-win64') })]);
    await expect(settings.locator('#set-vicePath')).toHaveValue(x64sc);
  });

  await test.step('not in the folder: a file dialog opens there for it', async () => {
    await toPage('Packers & editor');
    await answer([join(work, 'C64', 'tools')], [other]);
    await choose('External unpacker (optional)').click();
    await expect(settings.locator('#set-unpackerPath')).toHaveValue(other);
    expect((await asked())[1]).toEqual({ title: 'unp64.exe is not in tools: choose the external unpacker', defaultPath: join(work, 'C64', 'tools'), properties: ['openFile'] });
  });

  await test.step('that dialog cancelled: the field keeps its path and says what was not there', async () => {
    await toPage('Assemblers');
    await answer([join(work, 'C64', 'tools')]);
    await choose('Java executable').click();
    await expect(settings.getByRole('status').filter({ hasText: `java.exe is not in ${join(work, 'C64', 'tools')} or the folders in it` })).toBeVisible();
    await expect(settings.locator('#set-javaPath')).toHaveValue('java');
  });

  // both debuggers call their program C64Debugger.exe
  const retro = make('C64', 'RetroDebugger-v1.0.0', 'C64Debugger.exe');
  const c64d = make('C64', 'C64Debug', 'C64Debugger.exe');
  await test.step('Retro Debugger and C64 Debugger: the folder with C64Debugger.exe', async () => {
    await toPage('Debuggers');
    await answer([join(work, 'C64', 'RetroDebugger-v1.0.0')]);
    await choose('Retro Debugger').click();
    await expect(settings.locator('#set-retroDebuggerPath')).toHaveValue(retro);
    await answer([join(work, 'C64', 'C64Debug')]);
    await choose('C64 Debugger').click();
    await expect(settings.locator('#set-c64DebuggerPath')).toHaveValue(c64d);
  });

  await test.step('Save settings keeps the paths found', async () => {
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    const stored = await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<Record<string, string>> } }).kr.getSettings());
    expect(stored).toMatchObject({ vicePath: x64sc, kickJar: jar, exomizerPath: exo, unpackerPath: other, retroDebuggerPath: retro, c64DebuggerPath: c64d });
  });
});

test('a packed PRG is reported and unpacked with Sindri, or an external unpacker', async ({ app, page }) => {
  // fixtures/prg/packed-demo.prg: the demo behind a decruncher stub (fakePack: a mover, then a decoder at $0340),
  // which Sindri runs in its emulated C64; fake-unp64.cjs (a stand-in for unp64, run with this Node)
  // undoes it as an external unpacker and names its result `<name>.0810` the way unp64 does
  const fake = join(repoDir, 'packages/core/test/helpers/fake-unp64.cjs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await openSection(page, 'Program start');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  const open = async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(bar).toContainText('packed-demo.prg is packed.');
  };

  await test.step('opening it shows the packed notice with the layers, the Explorer badge and a problem', async () => {
    await open();
    await expect(toast(page, 'Loaded packed-demo.prg at $0801')).toBeVisible();
    await expect(bar).toContainText('The listing shows the decruncher at $080d and the packed data, not the program.');
    // Sindri runs every file opened and reports what it peeled off
    await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d \(fingerprint [0-9a-f]{8}\), then an unknown decoder at \$0340 \(fingerprint [0-9a-f]{8}\); the program starts at \$0810/, { timeout: 30_000 });
    await openSection(page, 'Files');
    await expect(page.locator('.file-row', { hasText: 'packed-demo.prg' }).locator('.pill.pack')).toHaveText('packed');
    await page.keyboard.press('Control+j');
    await page.getByRole('tab', { name: /Problems/ }).click();
    await expect(page.locator('.loglist')).toContainText('packed-demo.prg is packed');
    await expect(page.locator('.loglist')).toContainText('Unpack it (Unpack) to see the program.');
  });

  await test.step('Unpack replaces it with the program and sets its start', async () => {
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, 'Unpacked packed-demo.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
    await expect(done).toContainText('Unpacked packed-demo.prg: packed-demo-unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText('layer 0  $080d  start           mover');
    await expect(done.locator('.unpack-log')).toContainText('layer 1  $0340  jmp from $0839  decoder');
    await expect(done.locator('.unpack-log')).toContainText('saved layer 2: $0801-$37ff (12.0 KB), start with SYS 2064 = $0810');
    await expect(bar).toHaveCount(0);
    await expectFiles(page, ['packed-demo-unpacked.prg']);
    await expect(page.locator('.side-sec', { hasText: 'Program start' })).toContainText('set by you');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('with Unpack packed files when they are opened, it is unpacked as it opens; a program that is not packed opens as it is', async () => {
    await page.getByRole('button', { name: 'Dismiss the unpacker result' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('Unpack packed files when they are opened').check();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(done).toContainText('Unpacked packed-demo.prg as it was opened (Settings → General): packed-demo-unpacked.prg, $0801-$37ff, starting at $0810', { timeout: 30_000 });
    await expect(bar).toHaveCount(0);
    await expectFiles(page, ['packed-demo-unpacked.prg']);
    // a program that is not packed opens as it is
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
    await page.keyboard.press('Control+o');
    await expect(statusBar(page)).toContainText('$0810 · start');
    await expect(statusBar(page)).not.toContainText('analysing');
    await expectFiles(page, ['raster-demo.prg']);
    // off again for the external unpacker below
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('Unpack packed files when they are opened').uncheck();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  });

  await test.step('an external unpacker set in Settings runs instead', async () => {
    await page.getByRole('button', { name: 'Dismiss the unpacker result' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    await expect(page.locator('#set-unpackerPath')).toHaveValue('');
    await page.locator('#set-unpackerPath').fill(process.execPath);
    await page.locator('#set-unpackerArgs').fill(`"${fake}" {in}`);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await open();
    await bar.getByRole('button', { name: 'Unpack with node' }).click();
    await expect(done).toContainText('Unpacked packed-demo.prg with node (FakePack): packed-demo-unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).', { timeout: 30_000 });
    await done.getByText('node output').click();
    await expect(done.locator('.unpack-log')).toContainText('return to mem: $0810');
    await expect(done.locator('.unpack-log')).toContainText('saved $0801-$37ff as packed-demo.prg.0810');
    await expectFiles(page, ['packed-demo-unpacked.prg']);
  });
});

test('a program that waits for a key in front of more packing: Unpack again runs it from the start the first one set', async ({ app, page }) => {
  // fixtures/prg/packed-menu.prg (packages/core/test/sindri.test.ts), as a cracked game's trainer menu waits in front
  // of the packed game: fakePack unpacks $07f0-$390c and starts it at $07f8, which waits for a key and then starts the
  // demo packed by fakePack. As LOAD leaves it, neither SYS to where it loads ($07f0) nor RUN starts it: JAMs there
  await waitForListing(page);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-menu.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText('packed-menu.prg is packed.');
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d .*; the program starts at \$07f8/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText('Unpacked packed-menu.prg: packed-menu-unpacked.prg, $07f0-$390c, starting at $07f8 (set as the program start).', { timeout: 30_000 });
  // Sindri runs the unpacked program from that start, and the keys it presses get past the wait to the packed demo
  await expect(bar).toContainText('packed-menu-unpacked.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$07f8 .*, then an unknown decoder at \$0340 .*; the program starts at \$0810/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked packed-menu-unpacked.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
  await expect(done).toContainText('packed-menu-unpacked_2.prg, $0801-$37ff, starting at $0810 (set as the program start).');
  await expect(bar).toHaveCount(0);
});

test('a program that looks packed but runs as it is: Unpack says it is not packed, not that Sindri failed', async ({ app, page, workDir }) => {
  // 10 SYS2061, inc $d020 / jmp $080d, then 3 KB of bytes that look compressed (a program that unpacks data of its own
  // that it never runs, or a one-block intro: Sindri finds no layer to peel off)
  const noise = Array.from({ length: 3072 }, (_, i) => ((i * 1103515245 + 12345) >>> 16) & 0xff);
  const file = join(workDir, 'noise.prg');
  writeFileSync(file, Uint8Array.from([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08, ...noise]));
  await waitForListing(page);
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  // the signs are strong, so the notice stays, with what Sindri found
  await expect(bar).toContainText('noise.prg is packed.');
  await expect(bar).toContainText(/Sindri finds it not packed: it ran as it is and never jumped into code it wrote \(it stopped: settled/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'noise.prg is not packed')).toBeVisible({ timeout: 30_000 });
  await expect(done).toContainText(/^noise\.prg is not packed: Sindri ran it, and it never jumped into code it wrote \(it stopped: settled, [^)]*\)\. There is nothing to unpack\./);
  await expect(done).not.toHaveClass(/\bbad\b/);
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('layer 0  $080d  start           program');
  await expect(done.locator('.unpack-log')).not.toContainText('depacker');
  await expect(done.locator('.unpack-log')).toContainText('not packed: it ran as it is and never jumped into code it wrote');
  await expect(page.getByText('Sindri could not unpack noise.prg')).toHaveCount(0);
  await expectFiles(page, ['noise.prg']);
});

test('a program whose name starts with a - is verified after Unpack: its source does not start with a -', async ({ app, page, workDir }) => {
  // Booze Design's Uncensored loads "- THE DEMO -": its source was -_THE_DEMO_--unpacked.asm, which the build refuses
  // as an option to the assembler, and F7 said Verification failed: invalid source file name
  await waitForListing(page);
  const prg = join(workDir, '- THE DEMO -.prg');
  writeFileSync(prg, readFileSync(join(repoDir, 'fixtures/prg/packed-demo.prg')));
  const bar = page.locator('.pack-bar');
  await stubDialogs(app, { open: [prg] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText('- THE DEMO -.prg is packed.');
  await expect(bar).toContainText('the program starts at $0810', { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(page.locator('.unpack-bar')).toContainText('Unpacked - THE DEMO -.prg: - THE DEMO --unpacked.prg, $0801-$37ff, starting at $0810 (set as the program start).', { timeout: 30_000 });
  await waitForListing(page);
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  await expect(toast(page, 'Verification failed')).toHaveCount(0);
  await expect(page.locator('pre.build-log')).toContainText('built-in Kick-subset assembler: THE_DEMO_--unpacked.asm');
});

test('a program Unpack saved under the BASIC ROM keeps its $01 with the start: Build & Run starts it through a stub', async ({ app, page }) => {
  // fixtures/prg/packed-rom.prg (packages/core/test/sindri.test.ts), as Cybernoid 2's game starts at $a2ab with $01 =
  // $36: with $37 the CPU would run BASIC's ROM there. VICE itself is not started: a Windows program that ends at once
  // stands in for it (the real VICE is in packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-rom.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText(/Sindri peels off 2 layers: an unknown mover at \$080d .*, then an unknown decoder at \$0340 .*; the program starts at \$a000/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText('Unpacked packed-rom.prg: packed-rom-unpacked.prg, $a000-$a005, starting at $a000 with $01 = $36 (set as the program start).', { timeout: 30_000 });
  await openSection(page, 'Program start');
  await expect(page.locator('.start-vice')).toContainText('Or, from the arrow\'s menu: VICE loads it and starts it at $a000 with $01 = $36, through a stub at $02a7 (sys 679)');
  await expect(page.locator('.start-mimir')).toHaveText('Build & Run (F5): Mimir\'s C64 puts it in memory and types SYS40960 at READY; at $a000 it sets $01 = $36');
  // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, /^VICE started at \$a000 with \$01 = \$36/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  await expect(page.locator('.build-log')).toContainText('starting at $a000 with $01 = $36 (after loading, POKEs put a stub at $02a7 that sets $01 and jumps there, and sys 679 runs it: BASIC cannot set $01 itself)');
  // a start of the user's own: Sindri's $01 was for the one Unpack set
  await page.locator('.start-row input').fill('$a003');
  await page.locator('.start-row').getByRole('button', { name: 'Set' }).click();
  // (VICE picked in the menu: Build & Run's now, first; Mimir's C64 under it)
  await expect(page.locator('.start-run')).toHaveText(['Build & Run (F5): VICE loads it and types sys 40963',
    'Or, from the arrow\'s menu: Mimir\'s C64 puts it in memory and types SYS40963 at READY']);
});

test('a program Unpack saved in I/O of its own keeps it with the start: Build & Run starts it from the monitor through a routine that sets it', async ({ app, page }) => {
  // fixtures/prg/start-io.prg (packages/core/test/sindri.test.ts), as Elite's chain leaves the game: CIA 1's interrupts
  // off, VIC bank 1, the raster interrupt on, the volume, light green colours, and the program at $1000 started with
  // interrupts off. VICE itself is not started: a Windows program stands in for it (the real VICE runs such a start in
  // packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/start-io.prg')] });
  await page.keyboard.press('Control+o');
  await expect(bar).toContainText(/the program starts at \$1000/, { timeout: 30_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(done).toContainText(/Unpacked start-io\.prg.*: start-io-unpacked\.prg, \$1000-\$1006, starting at \$1000 and the I\/O it started in \(\d+ steps: VIC bank 1, .*the raster interrupt on, CIA 1's interrupts off, the SID's volume 15, interrupts off, the colour RAM\) \(set as the program start\)\./, { timeout: 30_000 });
  await openSection(page, 'Program start');
  await expect(page.locator('.start-vice')).toContainText(/Or, from the arrow's menu: VICE loads it from the monitor and jumps to \$1000, after a routine sets the I\/O it started in \(\d+ steps: VIC bank 1, /);
  await expect(page.locator('.start-mimir')).toContainText(/^Build & Run \(F5\): Mimir's C64 puts it in memory and types SYS4096 at READY; at \$1000 it sets the I\/O it started in \(\d+ steps: VIC bank 1, .*, the colour RAM\)$/);
  // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, /^VICE started at \$1000 and the I\/O it started in \(/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  const log = page.locator('.build-log');
  await expect(log).toContainText('(loaded and started from the VICE monitor: a routine sets the I/O it started in before the jump, and typing sys has no room for it)');
  // the monitor's commands, next to the program: load it, write the routine at $02a7, the colour RAM, go there
  const prg = /[A-Za-z]:\\[^\n]*?start-io-unpacked\.prg/.exec(await log.innerText())![0];
  const mon = readFileSync(prg.replace(/\.prg$/i, '.start.mon'), 'utf8');
  expect(mon).toContain(`bank ram\nl "${prg}" 0\n`);
  expect(mon).toMatch(/\n> 02a7 78 a9 7f 8d 0d dc /);
  expect(mon).toContain(`bank io\n> d800 ${'0d '.repeat(31)}0d\n`);
  expect(mon.endsWith('bank cpu\ng 02a7\n')).toBe(true);
  // a start of the user's own: Sindri's I/O was for the one Unpack set
  await page.locator('.start-row input').fill('$1003');
  await page.locator('.start-row').getByRole('button', { name: 'Set' }).click();
  await expect(page.locator('.start-vice')).toHaveText('Build & Run (F5): VICE loads it and types sys 4099');
  await expect(page.locator('.start-mimir')).toHaveText('Or, from the arrow\'s menu: Mimir\'s C64 puts it in memory and types SYS4099 at READY');
});

test('a VICE snapshot that still holds packed data: Sindri goes on from it, and Unpack gives the program', async ({ app, page }) => {
  // fixtures/vsf/packed-menu.vsf (make-packed-menu.mon): fixtures/prg/packed-menu.prg in x64sc 3.10, stopped where it
  // waits for a key at $07f8, in front of the demo packed by fakePack. Going on from there needs VICE's ROMs
  test.skip(!process.env.C64_ROMS && !existsSync('C:\\C64\\VICE'), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  const bar = page.locator('.pack-bar');
  const done = page.locator('.unpack-bar');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/packed-menu.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded packed-menu.prg at $0200')).toBeVisible();
  await expect(bar).toContainText('packed-menu.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Going on from the snapshot \(the CPU at \$07f8\), Sindri peels off 2 layers: an unknown mover at \$07f8 .*, then an unknown decoder at \$0340 .*; the packed data was at \$090e-\$390c; the program starts at \$0810/);
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked packed-menu.prg: 65024 bytes at $0200-$ffff')).toBeVisible({ timeout: 30_000 });
  // (with the I/O the demo started in, as the snapshot's VIC-II had it: Saved.io)
  await expect(done).toContainText(/packed-menu-unpacked\.prg, \$0200-\$ffff, starting at \$0810 and the I\/O it started in \(\d+ steps?: [^)]*\) \(set as the program start\)\./);
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('Snapshot: going on from where it was taken, the CPU at $07f8');
  await expect(bar).toHaveCount(0);
});

test('a file opened from a mounted disk is unpacked with the disk in a 1541', async ({ app, page }) => {
  // fixtures/d64/kernal-load.d64: BOOT loads PART2 ($c000) with LOAD "PART2",8,1 through the KERNAL and jumps to it.
  // The 1541 needs VICE's DOS ROM, which a machine without VICE does not have.
  const vice = 'C:\\C64\\VICE';
  const drives = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'DRIVES'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !drives(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/kernal-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on kernal-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('BOOT.prg is packed.', { timeout: 30_000 });
  await expect(bar).toContainText(/Sindri peels off 1 layer: an unknown decruncher at \$080d \(fingerprint [0-9a-f]{8}\); the program starts at \$c000/);
  // BOOT holds the KERNAL LOAD (jsr $ffd5 at $0821): opening it opened Loaders, and Program start for its SYS
  const expanded = (name: string) => page.getByRole('region', { name, exact: true }).locator('.sec-toggle');
  await expect(expanded('Loaders')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel('KERNAL LOAD')).toBeVisible();
  await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  // folded up, to see what the unpacked program opens
  await expanded('Loaders').click();
  await expanded('Program start').click();
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, 'Unpacked BOOT.prg: 609 bytes at $c000-$c260')).toBeVisible({ timeout: 30_000 });
  const done = page.locator('.unpack-bar');
  // (with the I/O the KERNAL's LOAD from the disk left: CIA 2's serial lines, CIA 1's timer B)
  await expect(done).toContainText("BOOT-unpacked.prg, $c000-$c260, starting at $c000 and the I/O it started in (4 steps: CIA 2's port A, CIA 1's timer B) (set as the program start).");
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText(/Drive: 1541 with "LOADER DISK" LD, \d+ bytes read/);
  // the unpacked program (PART2's loop at $c000) is a load: the start Sindri set opens Program start, and Loaders, with
  // no loader, is a name in the line of empty sections (spec 14.1, Tomma sektioner)
  await expect(expanded('Files')).toHaveAttribute('aria-expanded', 'false');
  await expect(expanded('Program start')).toHaveAttribute('aria-expanded', 'true');
  await expect(statusBar(page)).not.toContainText('analysing');
  await expect(emptySections(page).getByRole('button', { name: 'Loaders' })).toBeVisible();
  await expectFiles(page, ['BOOT-unpacked.prg']);
});

test('a disk mounted with its next side in the folder: Sindri turns to it when the program asks', async ({ app, page }) => {
  // fixtures/d64/turn-disk-a.d64: BOOT prints TURN DISK AND PRESS SPACE, waits for a key and loads PART2, which only
  // turn-disk-b.d64 has. Needs VICE's ROMs, as above.
  const vice = 'C:\\C64\\VICE';
  const drives = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'DRIVES'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !drives(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/turn-disk-a.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'turn-disk-b.d64 mounted after it, ready to go into drive 8 when the program asks (the Disk section\'s buttons, Alt+N the next; Sindri turns to them itself)')).toBeVisible();
  const section = await openSection(page, 'Disk');
  await expect(section.getByRole('group', { name: 'Disks mounted' }).getByRole('button')).toHaveText(['1', '2', 'Next']);
  await page.getByRole('list', { name: 'Files on turn-disk-a.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('the program starts at $c000', { timeout: 60_000 });
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  const done = page.locator('.unpack-bar');
  await expect(done).toContainText('starting at $c000', { timeout: 60_000 });
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText(/Drive: 1541 with "SIDE 1" S1, then "SIDE 2" S2 at \d+\.\d s, \d+ bytes read/);
});

test('several disks and tapes mounted: a button puts a specific one or the next into drive 8 (or the datasette), Alt+N and the palette too; one taken out, more added', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const d64 = (n: string) => join(repoDir, 'fixtures/d64', n), tap = (n: string) => join(repoDir, 'fixtures/tap', n);
  await stubDialogs(app, { open: [d64('mimir-demo.d64'), d64('turn-disk-b.d64'), d64('turn-disk-a.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  // in the order they go in: the release's first side and its next, then the others by name
  await expect(toast(page, /^Mounted turn-disk-a\.d64: "SIDE 1", 1 file; turn-disk-b\.d64, mimir-demo\.d64 mounted after it/)).toBeVisible();
  const section = await openSection(page, 'Disk');
  const disks = section.getByRole('group', { name: 'Disks mounted' });
  const disk = (n: number, name: string) => disks.getByRole('button', { name: `Disk ${n}: ${name}` });
  await expect(disks.getByRole('button')).toHaveText(['1', '2', '3', 'Next']);
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Files on turn-disk-a.d64' })).toContainText('BOOT');

  // a specific one: its directory in the Explorer
  await disk(3, 'mimir-demo.d64').click();
  await expect(toast(page, /^Drive 8: disk 3 of 3, mimir-demo\.d64: "MIMIR DEMO", 3 files/)).toBeVisible();
  await expect(disk(3, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' })).toBeVisible();
  // the next (after the last, the first): Next, Alt+N, Alt+Shift+N the one before, and the palette
  await disks.getByRole('button', { name: 'Next' }).click();
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Alt+n');
  await expect(disk(2, 'turn-disk-b.d64')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Files on turn-disk-b.d64' })).toContainText('PART2');
  await page.keyboard.press('Alt+Shift+N');
  await expect(disk(1, 'turn-disk-a.d64')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+Shift+P');
  const q = page.getByRole('textbox', { name: 'Command' });
  await q.fill('Disk 3 into drive 8');
  await q.press('Enter');
  await expect(disk(3, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');

  // one taken out (a right-click): the others stay, the one in the drive too
  await disk(2, 'turn-disk-b.d64').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Take turn-disk-b.d64 out of the disks mounted' }).click();
  await expect(disks.getByRole('button')).toHaveText(['1', '2', 'Next']);
  await expect(disk(2, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');
  // more added beside them (+): after them, the one in the drive stays
  await stubDialogs(app, { open: [d64('turn-disk-b.d64')] });
  await section.getByRole('button', { name: 'Add disk images' }).click();
  await expect(toast(page, /^Added turn-disk-b\.d64: 3 disks mounted, mimir-demo\.d64 stays in drive 8/)).toBeVisible();
  await expect(disk(3, 'turn-disk-b.d64')).toHaveAttribute('aria-pressed', 'false');
  await expect(disk(2, 'mimir-demo.d64')).toHaveAttribute('aria-pressed', 'true');

  // tapes picked together: the first in the datasette, the other after it (the disks go out, as one tape takes them)
  await stubDialogs(app, { open: [tap('novaload-demo.tap'), tap('mimir-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): .*; novaload-demo\.tap after it, ready to go into the datasette .*; ejected mimir-demo\.d64 and the other disks$/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Disk', exact: true })).toHaveCount(0);
  const tapeSection = await openSection(page, 'Tape');
  const tapes = tapeSection.getByRole('group', { name: 'Tapes there' });
  await expect(tapes.getByRole('button', { name: 'Tape 1: mimir-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  await tapes.getByRole('button', { name: 'Tape 2: novaload-demo.tap' }).click();
  await expect(toast(page, /^Datasette: tape 2 of 2, novaload-demo\.tap \(\d+ s\)/)).toBeVisible();
  await expect(tapes.getByRole('button', { name: 'Tape 2: novaload-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  await tapes.getByRole('button', { name: 'Next' }).click();
  await expect(tapes.getByRole('button', { name: 'Tape 1: mimir-demo.tap' })).toHaveAttribute('aria-pressed', 'true');
  // Eject: all of them
  await tapeSection.getByRole('button', { name: 'Eject tape' }).click();
  await expect(toast(page, 'Ejected mimir-demo.tap and the 1 other tape')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tape', exact: true })).toHaveCount(0);
});

test('file dialogs open in the folder they were last used in', async ({ app, page, userData }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const prgDir = join(repoDir, 'fixtures', 'prg'), diskDir = join(repoDir, 'fixtures', 'd64');

  await stubDialogs(app, { open: [join(prgDir, 'packed-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded packed-demo.prg at $0801')).toBeVisible();
  // the disk dialog has no folder of its own yet: it starts where the PRG came from
  await stubDialogs(app, { open: [join(diskDir, 'mimir-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
  await stubDialogs(app, { open: [join(prgDir, 'raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await stubDialogs(app, { open: [join(diskDir, 'mimir-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted mimir-demo.d64')).toHaveCount(2);

  expect(await dialogOptions(app)).toEqual([
    { title: 'Open PRG files', defaultPath: undefined },
    { title: 'Mount disk images (D64, G64; a D81 for scripts): pick several for a game or a demo on more disks', defaultPath: prgDir },
    { title: 'Open PRG files', defaultPath: prgDir },
    { title: 'Mount disk images (D64, G64; a D81 for scripts): pick several for a game or a demo on more disks', defaultPath: diskDir },
  ]);
  // kept for the next start of the app
  expect(JSON.parse(readFileSync(join(userData, 'recent-folders.json'), 'utf8'))).toEqual({ prg: prgDir, disk: diskDir, last: diskDir });
});

test('merge a range into one block after confirming it', async ({ page }) => {
  await waitForListing(page);
  const headersIn = (rows: ListingRow[], from: number, to: number) => rows.filter(r => r.hdr && parseInt(r.adr, 16) >= from && parseInt(r.adr, 16) < to);
  const dialog = page.getByRole('dialog', { name: 'Merge range into one block' });
  const before = headersIn(await listingRows(page), 0x0939, 0x0ab5);
  expect(before.length).toBeGreaterThan(3);

  await test.step('in a block only the end is needed: the start and the type come from the block', async () => {
    await goTo(page, 'colors_0939');
    await page.keyboard.press('m');
    await expect(dialog).toContainText('The cursor is in the Table block at $0939 (colors_0939): the range starts there and the type is taken from it.');
    await expect(dialog.locator('#merge-start')).toHaveAttribute('placeholder', '$0939 (this block)');
    await expect(dialog.locator('#merge-type')).toHaveValue('table');
    await expect(dialog.getByRole('button', { name: 'Merge…' })).toBeDisabled();
    await dialog.locator('#merge-end').fill('$0ab4');
    await expect(dialog).toContainText(`${before.length} blocks become one Table (curve/values) block $0939–$0ab4 (380 bytes).`);
    await dialog.locator('#merge-type').selectOption('bytes');
    await expect(dialog).toContainText('one Bytes (.byte) block $0939–$0ab4');
  });

  await test.step('nothing changes before the summary is confirmed', async () => {
    await dialog.getByRole('button', { name: 'Merge…' }).click();
    await expect(dialog).toContainText('Merge $0939–$0ab4 into one Bytes (.byte) block?');
    await expect(dialog).toContainText(`This replaces ${before.length} blocks:`);
    await expect(dialog.locator('.merge-list li')).toHaveCount(before.length);
    await dialog.getByRole('button', { name: 'Back' }).click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(headersIn(await listingRows(page), 0x0939, 0x0ab5)).toHaveLength(before.length);
  });

  await test.step('confirming replaces every block in the range with one', async () => {
    await page.keyboard.press('m');
    await dialog.locator('#merge-end').fill('$0ab4');
    await dialog.locator('#merge-type').selectOption('bytes');
    await dialog.locator('#merge-end').press('Enter');
    await dialog.getByRole('button', { name: `Merge ${before.length} blocks` }).click();
    await expect(toast(page, `Merged ${before.length} blocks into one Bytes (.byte) block $0939–$0ab4`)).toBeVisible();
    const after = headersIn(await listingRows(page), 0x0939, 0x0ab5);
    expect(after).toEqual([expect.objectContaining({ adr: '0939', chip: 'Data', user: true })]);
    expect(after[0].text).toContain('$0939-$0ab4 (380 bytes)');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.keyboard.press('Control+z');
    await expect.poll(async () => headersIn(await listingRows(page), 0x0939, 0x0ab5).length).toBe(before.length);
  });

  await test.step('a range that cuts a block says so, and one outside the file is refused', async () => {
    await goTo(page, 'txt_0949');
    await page.keyboard.press('m');
    await dialog.locator('#merge-end').fill('$096f');
    await expect(dialog.locator('.merge-list.cut')).toContainText('is cut: $0970–$0984 keeps its type');
    await dialog.locator('#merge-end').fill('$3900');
    await expect(dialog).toContainText('runs past the end of the file at $3800');
    await expect(dialog.getByRole('button', { name: 'Merge…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});

test('real addresses instead of the hardware include file', async ({ page }) => {
  await waitForListing(page);
  const rows = async () => (await listingRows(page)).map(r => r.text.trimStart());
  const has = async (text: string) => (await rows()).some(t => t.startsWith(text));
  const choose = async (value: 'import' | 'none') => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Assembler output' }).click();
    await page.locator('#set-hwInclude').selectOption(value);
    await page.getByRole('button', { name: 'Save settings' }).click();
    // keys reach the listing once the dialog is gone (an earlier "Settings saved" toast may still be showing)
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  };
  await goTo(page, '$0801');
  expect(await has('#import "include/c64-hardware.asm"')).toBe(true);
  await goTo(page, 'sub_0866');
  expect(await has('sta VIC_BORDER_COLOR')).toBe(true);

  await test.step('Settings → Real addresses writes $d020, keeps the comment and drops the #import', async () => {
    await choose('none');
    await goTo(page, 'sub_0866');
    await expect.poll(() => has('sta $d020')).toBe(true);
    const row = listing(page).locator('.row', { hasText: 'sta $d020' }).first();
    await expect(row).toContainText('Border color');
    // (a VIC-II register's name and bits in the box the pointer resting on it shows, spec 14.3)
    await row.locator('.link', { hasText: '$d020' }).hover();
    await expect(page.getByRole('tooltip')).toContainText('$d020 VIC_BORDER_COLOR · VIC-II border colour');
    await page.mouse.move(5, 5);
    await goTo(page, '$0801');
    expect(await has('#import')).toBe(false);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the names come back with the include file', async () => {
    await choose('import');
    await goTo(page, 'sub_0866');
    await expect.poll(() => has('sta VIC_BORDER_COLOR')).toBe(true);
  });
});

test('save a block as a binary file loaded with .import binary', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const rows = async () => (await listingRows(page)).map(r => r.text.trimStart());
  const box = page.locator('.inspector').getByLabel('Save as a binary file');

  await test.step('the inspector saves the block as data/<label>.bin', async () => {
    await page.keyboard.press('Control+j');
    await goTo(page, 'sine_09b5');
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(toast(page, '$09b5–$0ab4 is saved as data/sine_09b5.bin and loaded with .import binary')).toBeVisible();
    await expect(headerRow(page, '09b5').locator('.hdr-binary')).toHaveText(/binary/i);
    await expect(headerRow(page, '09b5')).toContainText('data/sine_09b5.bin');
    await expect.poll(async () => (await rows()).some(t => t.startsWith('.import binary "data/sine_09b5.bin"'))).toBe(true);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the export writes the file next to the source', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await fromBuildMenu(page, /^Export/);
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    const bin = readFileSync(join(out, 'data', 'sine_09b5.bin'));
    const prg = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
    expect(bin.length).toBe(256);
    expect(bin.equals(prg.subarray(2 + 0x09b5 - 0x0801, 2 + 0x0ab5 - 0x0801))).toBe(true);
    expect(readFileSync(join(out, 'raster-demo.asm'), 'utf8')).toContain('.import binary "data/sine_09b5.bin"');
  });

  await test.step('unticking writes it in the source again', async () => {
    await box.uncheck();
    await expect(headerRow(page, '09b5').locator('.hdr-binary')).toHaveCount(0);
    await expect.poll(async () => (await rows()).some(t => t.startsWith('.import binary "data/sine_09b5.bin"'))).toBe(false);
  });
});

test('F7 right after an edit verifies that edit', async ({ page }) => {
  await waitForListing(page);
  // no waiting between the edit and F7: verification waits for the analysis of the edit itself
  for (const [range, key] of [['$091e-$0925', 'd'], ['$0960-$096f', 'w'], ['$0949-$0950', 't']] as const) {
    await goTo(page, range);
    await page.keyboard.press(key);
    await page.keyboard.press('F7');
    // the status must say so for this edit (a result for the state before it would show as stale: "not verified")
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(headerRow(page, range.slice(1, 5)).locator('.hdr-user')).toBeVisible();
  }
});

test('rename a zero-page variable from its .label line', async ({ page }) => {
  await waitForListing(page);
  const rows = async () => (await listingRows(page)).map(r => r.text.trimStart());
  const has = async (text: string) => (await rows()).some(t => t.startsWith(text));
  const zpRow = (name: string) => listing(page).locator('.row', { hasText: `.label ${name} = $fb` });
  const editor = page.locator('.edit-pop');

  await test.step('the .label line is marked as zero page, and a double-click opens a marked editor', async () => {
    await goTo(page, '$0801');
    await expect(zpRow('ptr_fb').locator('.zp-tag')).toHaveText(/zero page/i);
    await zpRow('ptr_fb').dblclick();
    await expect(editor).toHaveClass(/zp/);
    await expect(editor.locator('label')).toContainText('Zero-page variable at $fb');
    await expect(editor.locator('.zp-tag')).toBeVisible();
    await expect(editor.locator('input')).toHaveValue('ptr_fb');
  });

  await test.step('a name in use is refused, a new one renames every access', async () => {
    await editor.locator('input').fill('start');
    await editor.locator('input').press('Enter');
    await expect(editor).toContainText('"start" is already used at $0810.');
    await editor.locator('input').fill('fx_ptr');
    await editor.locator('input').press('Enter');
    await expect(toast(page, 'Zero-page variable $fb renamed to fx_ptr; all references updated')).toBeVisible();
    await expect(zpRow('fx_ptr')).toHaveCount(1);
    await goTo(page, '$0905');
    await expect.poll(() => has('sta fx_ptr+1')).toBe(true);
    expect((await rows()).some(t => t.includes('ptr_fb'))).toBe(false);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('N and the context menu rename it too', async () => {
    await goTo(page, '$0801');
    await zpRow('fx_ptr').click();
    await page.keyboard.press('n');
    await expect(editor.locator('input')).toHaveValue('fx_ptr');
    await editor.locator('input').press('Escape');
    await zpRow('fx_ptr').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename zero-page variable fx_ptr…' }).click();
    await editor.locator('input').fill('');
    await editor.locator('input').press('Enter');
    await expect(toast(page, 'Zero-page variable $fb: automatic name restored')).toBeVisible();
    await expect(zpRow('ptr_fb')).toHaveCount(1);
  });
});

test('rename the label an operand names from its line: Shift+N and the context menu', async ({ page }) => {
  await waitForListing(page);
  const OLD_OP = 'colors_0939', NEW_OP = 'raster_colors';
  const refs = occurrences(await listingRows(page), OLD_OP);
  // the block header, the label line and `lda colors_0939,y`
  expect(refs).toBeGreaterThanOrEqual(3);
  const editor = page.locator('.edit-pop');
  // loop_08bc: lda colors_0939,y (a line with a label of its own and one in its operand)
  const ldaRow = (name: string) => listing(page).locator('.row.k-ins', { hasText: `lda ${name},y` });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });

  await test.step('the context menu names the label of each rename item: the line\'s own (N) and its operand\'s (Shift+N)', async () => {
    await goTo(page, 'loop_08bc');
    await ldaRow(OLD_OP).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Rename loop_08bc…' })).toBeVisible();
    await page.getByRole('menuitem', { name: `Rename ${OLD_OP}…` }).click();
    // the editor opens under the line, as at the label itself
    await expect(editor.locator('label')).toHaveText('Label at $0939');
    await expect(editor.locator('input')).toHaveValue(OLD_OP);
    const row = await ldaRow(OLD_OP).boundingBox(), pop = await editor.boundingBox();
    expect(Math.abs(pop!.y - (row!.y + row!.height))).toBeLessThan(8);
  });

  await test.step('a name in use is refused, a new one renames every reference and the cursor stays on the line', async () => {
    await editor.locator('input').fill('loop_08bc');
    await editor.locator('input').press('Enter');
    await expect(editor).toContainText('"loop_08bc" is already used at $08bc.');
    await editor.locator('input').fill(NEW_OP);
    await editor.locator('input').press('Enter');
    await expect(editor).toBeHidden();
    await expect(toast(page, `Renamed to ${NEW_OP}; all references updated`)).toBeVisible();
    await expect(statusBar(page)).toContainText('$08bc · loop_08bc');
    await expect(undo).toHaveAttribute('title', `Undo: Rename $0939 to ${NEW_OP} (Ctrl+Z)`);
    const rows = await listingRows(page);
    expect(occurrences(rows, OLD_OP)).toBe(0);
    expect(occurrences(rows, NEW_OP)).toBe(refs);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('N renames the line\'s own label, Shift+N the operand\'s', async () => {
    await page.keyboard.press('n');
    await expect(editor.locator('label')).toHaveText('Label at $08bc');
    await expect(editor.locator('input')).toHaveValue('loop_08bc');
    await editor.locator('input').press('Escape');
    await page.keyboard.press('Shift+N');
    await expect(editor.locator('label')).toHaveText('Label at $0939');
    await expect(editor.locator('input')).toHaveValue(NEW_OP);
    await editor.locator('input').press('Escape');
    await expect(editor).toBeHidden();
  });

  await test.step('Ctrl+Z brings the old name back', async () => {
    await page.keyboard.press('Control+z');
    await expect(undo).toHaveAttribute('title', 'Nothing to undo');
    await expect(ldaRow(OLD_OP)).toHaveCount(1);
  });

  await test.step('a zero-page variable in the operand, and the byte clicked in a data line', async () => {
    await goTo(page, '$0908');
    await listing(page).locator('.row.k-ins', { hasText: 'sta ptr_fb+1' }).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Add label at $0908…' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Rename zero-page variable ptr_fb…' }).click();
    await expect(editor).toHaveClass(/zp/);
    await expect(editor.locator('label')).toContainText('Zero-page variable at $fb');
    await expect(editor.locator('input')).toHaveValue('ptr_fb');
    await editor.locator('input').press('Escape');
    // .byte <fx_0919, <fx_091a, <fx_091e, <fx_0927: the third byte's
    await goTo(page, 'ptrlo_0931');
    await listing(page).locator('.row.k-dat', { hasText: '.byte <fx_0919' }).locator('.cell').nth(2).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Rename ptrlo_0931…' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Rename fx_091e…' }).click();
    await expect(editor.locator('label')).toHaveText('Label at $091e');
    await expect(editor.locator('input')).toHaveValue('fx_091e');
    await editor.locator('input').press('Escape');
  });
});

test('click the +offset after a label to go to label + offset', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await goTo(page, 'smc_08ef');
  const row = () => listing(page).locator('.row', { hasText: 'inc smc_08ef+1' });
  await expect(row().locator('.link.offset')).toHaveAttribute('title', 'Go to $08f0 (smc_08ef+1)');
  // the label still goes to the label, the offset to the byte it names
  await row().locator('.link', { hasText: /^smc_08ef$/ }).click();
  await expect(statusBar(page)).toContainText('$08ef · smc_08ef');
  await row().locator('.link.offset').click();
  await expect(statusBar(page)).toContainText('$08f0 · smc_08ef+1');
});

test('bookmarks: notes on addresses, listed by address, a click shows the note and a double-click goes there', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  const at = (adr: string) => listing(page).locator('.row', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
  const mark = (adr: string) => at(adr).locator('.bm-mark');
  const list = page.getByRole('list', { name: 'Bookmarks' });
  const item = (title: string) => list.locator('.bm-row', { hasText: title });

  await test.step('B opens the editor in the sidebar, beside the code, titled after the label', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('b');
    const dialog = page.locator('aside.sidebar').getByRole('form', { name: 'Add bookmark' });
    await expect(dialog.getByLabel('Address', { exact: true })).toHaveValue('$0810');
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('start');
    await expect(dialog.getByLabel('Title', { exact: true })).toBeFocused();
    // the code stays in view: the bookmarked line and the editor do not overlap
    const code = listing(page).locator('.row', { hasText: 'jsr CLRSCR' });
    await expect(code).toBeVisible();
    const [box, line] = [await dialog.boundingBox(), await code.boundingBox()];
    expect(box!.x + box!.width).toBeLessThanOrEqual(line!.x);
    // a click in the listing and Cursor line take another place; Esc closes the editor without saving
    await listing(page).locator('.row', { hasText: 'jsr sub_0866' }).click();
    await dialog.getByRole('button', { name: 'Cursor line', exact: true }).click();
    await expect(dialog.getByLabel('Address', { exact: true })).toHaveValue('$0813');
    await dialog.getByLabel('Title', { exact: true }).press('Escape');
    await expect(dialog).toBeHidden();
    await expect(mark('0813')).toHaveCount(0);
    await goTo(page, 'start');
    await page.keyboard.press('b');
    // a bookmark marks a place in the code
    await dialog.getByLabel('Address', { exact: true }).fill('$0001');
    await expect(dialog.getByText('No loaded byte at $0001')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await dialog.getByLabel('Address', { exact: true }).fill('$0810');
    await dialog.getByLabel('Title', { exact: true }).fill('Set up');
    await dialog.getByLabel('Note', { exact: true }).fill('clears the screen\nand starts the raster IRQ');
    await dialog.getByLabel('Note', { exact: true }).press('Control+Enter');
    await expect(dialog).toBeHidden();
    await expect(mark('0810')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Bookmarks', exact: true })).toContainText('1');
  });

  await test.step('right-click → Add bookmark… on another line', async () => {
    await goTo(page, 'sine_09b5');
    await listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^09b5$/ }) }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add bookmark…' }).click();
    const dialog = page.getByRole('form', { name: 'Add bookmark' });
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('sine_09b5');
    await dialog.getByLabel('Title', { exact: true }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(mark('09b5')).toHaveCount(1);
  });

  await test.step('Ctrl+B lists them by address; a click shows the whole note, another click hides it', async () => {
    await listing(page).focus();
    await page.keyboard.press('Control+b');
    await expect(list.locator('.bm-row')).toHaveText(['$0810Set up', '$09b5sine_09b5']);
    await expect(list.locator('.bm-text')).toHaveCount(0);
    await item('Set up').click();
    await expect(list.locator('.bm-text')).toContainText('clears the screen');
    await expect(list.locator('.bm-text')).toContainText('and starts the raster IRQ');
    await item('Set up').click();
    await expect(list.locator('.bm-text')).toHaveCount(0);
  });

  await test.step('a double-click goes there in the code', async () => {
    await goTo(page, 'start');
    await expect(statusBar(page)).toContainText('$0810');
    await item('sine_09b5').dblclick();
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await expect(list.locator('.bm-item.open')).toContainText('No note');
  });

  await test.step('F2 and Shift+F2 go to the next and the previous bookmark', async () => {
    await page.keyboard.press('F2');
    await expect(statusBar(page)).toContainText('$0810 · start');
    await page.keyboard.press('F2');
    await expect(statusBar(page)).toContainText('$09b5 · sine_09b5');
    await page.keyboard.press('Shift+F2');
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('the mark in the margin opens the note in the list', async () => {
    await page.getByRole('button', { name: 'Explorer', exact: true }).click();
    await expect(list).toBeHidden();
    await mark('0810').click();
    await expect(list.locator('.bm-item.open')).toContainText('clears the screen');
  });

  await test.step('B on a bookmarked line edits it; Delete removes it and Ctrl+Z brings it back', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('b');
    const dialog = page.getByRole('form', { name: 'Edit bookmark' });
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Set up');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog).toBeHidden();
    await expect(mark('0810')).toHaveCount(0);
    await expect(list.locator('.bm-row')).toHaveText(['$09b5sine_09b5']);
    await page.keyboard.press('Control+z');
    await expect(mark('0810')).toHaveCount(1);
    await expect(list.locator('.bm-row')).toHaveCount(2);
  });

  await test.step('a colour: a preset or one of your own, which the mark, its line and the list show', async () => {
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
    const token = (name: string) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    const dialog = page.getByRole('form', { name: 'Edit bookmark' });
    const presets = dialog.getByRole('group', { name: 'Preset colours' }), own = dialog.getByRole('group', { name: 'Your colours' });
    const icon = (title: string) => list.locator('.bm-item', { hasText: title }).locator('.bm-ic');
    // without a colour a bookmark is amber, as before there were colours
    await expect(mark('0810')).toHaveCSS('color', rgb(await token('--bm-amber')));
    await goTo(page, 'start');
    await page.keyboard.press('b');
    await expect(presets.getByRole('button', { name: 'Amber' })).toHaveAttribute('aria-pressed', 'true');
    await presets.getByRole('button', { name: 'Teal' }).click();
    await expect(dialog.locator('.bm-color-name')).toHaveText('Teal');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    const teal = rgb(await token('--bm-teal'));
    await expect(mark('0810')).toHaveCSS('color', teal);
    await expect(icon('Set up')).toHaveCSS('color', teal);
    // the line is tinted in it
    await expect(at('0810').filter({ has: page.locator('.bm-mark') })).toHaveClass(/\bbm\b/);

    // a colour of your own, made in an empty place: Esc closes only its editor, the bookmark's stays open
    await goTo(page, 'sine_09b5');
    await page.keyboard.press('b');
    await own.getByRole('button', { name: 'Make colour 1 of your own' }).click();
    const make = dialog.getByRole('group', { name: 'Make colour 1 of your own' });
    await expect(make.getByLabel('Colour as #rrggbb')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(make).toBeHidden();
    await expect(dialog).toBeVisible();
    await own.getByRole('button', { name: 'Make colour 1 of your own' }).click();
    await make.getByLabel('Colour as #rrggbb').fill('#FF00AA');
    await make.getByLabel('Colour as #rrggbb').press('Enter');
    await expect(make).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(own.getByRole('button', { name: 'Your colour 1: #ff00aa' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('.bm-color-name')).toHaveText('Your colour 1 · #ff00aa');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(mark('09b5')).toHaveCSS('color', 'rgb(255, 0, 170)');
    await expect(icon('sine_09b5')).toHaveCSS('color', 'rgb(255, 0, 170)');

    // the colours of your own are there for every bookmark; Ctrl+Z takes the colour back
    await goTo(page, 'start');
    await page.keyboard.press('b');
    await expect(presets.getByRole('button', { name: 'Teal' })).toHaveAttribute('aria-pressed', 'true');
    await expect(own.getByRole('button', { name: 'Your colour 1: #ff00aa' })).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(icon('sine_09b5')).toHaveCSS('color', rgb(await token('--bm-amber')));
    await expect(icon('Set up')).toHaveCSS('color', teal);
  });
});

test('a bookmark on an area: B on a selection keeps its end, the area has a stripe in its colour and a jump goes to its first line', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  // the instruction's line (the block header and the label above it have its address too)
  const at = (adr: string) => listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
  const stripe = (adr: string) => at(adr).locator('.bm-area');
  const list = page.getByRole('list', { name: 'Bookmarks' });
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  const token = (name: string) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

  await test.step('B on a selection of three lines: the editor has its first address and its last', async () => {
    await goTo(page, 'start');
    await at('0810').click();
    await at('0816').click({ modifiers: ['Shift'] });
    await page.keyboard.press('b');
    const dialog = page.locator('aside.sidebar').getByRole('form', { name: 'Add bookmark' });
    await expect(dialog.getByLabel('Address', { exact: true })).toHaveValue('$0810');
    await expect(dialog.getByLabel('End address', { exact: true })).toHaveValue('$0816');
    await expect(dialog.getByText('The listing shows the area $0810–$0816.')).toBeVisible();
    // the listing selects the area while the editor is open
    await expect(at('0813')).toHaveClass(/\bsel\b/);
    await dialog.getByLabel('Title', { exact: true }).fill('Set up');
    await dialog.getByLabel('Title', { exact: true }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toasts .toast', { hasText: 'Bookmark added at $0810–$0816' })).toBeVisible();
  });

  await test.step('the area has a stripe in the bookmark\'s colour in the left margin, from its mark to its last line', async () => {
    await expect(at('0810').locator('.bm-mark')).toHaveCount(1);
    for (const adr of ['0810', '0813', '0816']) await expect(stripe(adr)).toHaveCSS('background-color', rgb(await token('--bm-amber')));
    await expect(stripe('0810')).toHaveClass(/\bfirst\b/);
    await expect(stripe('0816')).toHaveClass(/\blast\b/);
    await expect(stripe('0817')).toHaveCount(0);
    await expect(list.locator('.bm-row')).toHaveText(['$0810–0816Set up']);
    // in the bookmark's colour when it gets another
    await goTo(page, 'start');
    await page.keyboard.press('b');
    const dialog = page.getByRole('form', { name: 'Edit bookmark' });
    await expect(dialog.getByLabel('End address', { exact: true })).toHaveValue('$0816');
    await dialog.getByRole('group', { name: 'Preset colours' }).getByRole('button', { name: 'Violet' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(stripe('0813')).toHaveCSS('background-color', rgb(await token('--bm-violet')));
  });

  await test.step('a jump to it goes to its first line', async () => {
    await goTo(page, 'sine_09b5');
    await page.keyboard.press('F2');
    await expect(statusBar(page)).toContainText('$0810 · start');
    await expect(at('0810')).toBeInViewport();
    await goTo(page, 'sine_09b5');
    await list.locator('.bm-row', { hasText: 'Set up' }).dblclick();
    await expect(statusBar(page)).toContainText('$0810 · start');
  });

  await test.step('the end: before the address it is refused; Cursor line ends it there; empty, it is one line again', async () => {
    await goTo(page, 'start');
    await page.keyboard.press('b');
    const dialog = page.getByRole('form', { name: 'Edit bookmark' }), end = dialog.getByLabel('End address', { exact: true });
    await end.fill('$0800');
    await expect(dialog.getByText('The area ends before it starts at $0810.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await at('0819').click();
    await dialog.getByRole('button', { name: 'Cursor line as the end' }).click();
    // the last byte of the line: the instruction at $0819 is three bytes
    await expect(end).toHaveValue('$081b');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(stripe('0819')).toHaveClass(/\blast\b/);
    await expect(stripe('0816')).not.toHaveClass(/\blast\b/);
    await goTo(page, 'start');
    await page.keyboard.press('b');
    await end.fill('');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(listing(page).locator('.bm-area')).toHaveCount(0);
    await expect(at('0810').locator('.bm-mark')).toHaveCount(1);
    // Ctrl+Z brings the area back
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect(stripe('0819')).toHaveClass(/\blast\b/);
  });
});

test('the export writes NOTES.html, or NOTES.txt when set, with the bookmarks and comments', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await goTo(page, 'start');
  await page.keyboard.press('b');
  await page.locator('#bm-title').fill('Set up');
  await page.locator('#bm-text').fill('clears the screen\nand starts the <raster> IRQ');
  await page.locator('#bm-text').press('Control+Enter');
  await page.keyboard.press('/');
  await page.getByLabel('Comment line above $0810').fill('entry from the BASIC stub');
  await page.getByLabel('Comment line above $0810').press('Enter');

  const out = join(work, 'export');
  await stubDialogs(app, { open: [out] });
  await fromBuildMenu(page, /^Export/);
  await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
  const doc = readFileSync(join(out, 'NOTES.html'), 'utf8');
  const src = readFileSync(join(out, 'raster-demo.asm'), 'utf8');
  const line = src.split('\n').findIndex(l => l.trimStart().startsWith('jsr CLRSCR')) + 1;
  expect(doc).toContain('<h3>Set up</h3>');
  expect(doc).toContain('clears the screen\nand starts the &lt;raster&gt; IRQ');
  expect(doc).toContain(`raster-demo.asm, line ${line}`);
  expect(doc).toMatch(/<dt>Exported<\/dt><dd>\d{4}-\d\d-\d\d \d\d:\d\d<\/dd>/);
  expect(doc).toContain('<span class="tag">Comment line</span>');
  expect(doc).toContain('entry from the BASIC stub');
  // the bookmark is not in the source, the comment is
  expect(src).not.toContain('Set up');
  expect(src).toContain('// entry from the BASIC stub');
  expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('NOTES.html');

  await test.step('Settings → NOTES.txt writes the plain-text document instead', async () => {
    await page.keyboard.press('Control+,');
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await dialog.getByRole('tab', { name: 'Assembler output' }).click();
    await dialog.getByLabel('Bookmarks and comments in the export').selectOption('txt');
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
    const out2 = join(work, 'export-txt');
    await stubDialogs(app, { open: [out2] });
    await fromBuildMenu(page, /^Export/);
    await expect(toast(page, `Exported verified Kick Assembler project to ${out2}`)).toBeVisible({ timeout: 90_000 });
    expect(existsSync(join(out2, 'NOTES.html'))).toBe(false);
    const txt = readFileSync(join(out2, 'NOTES.txt'), 'utf8');
    expect(txt.startsWith('raster-demo: bookmarks and comments\n')).toBe(true);
    expect(txt).toContain(`$0810  Set up\n  start · Code · start · $0810-$0865 (86 bytes) · raster-demo.asm, line ${line}`);
    expect(txt).toContain('  clears the screen\n  and starts the <raster> IRQ');
    expect(txt).toMatch(new RegExp(`^  > +${line}  0810  20 44 e5 +jsr CLRSCR`, 'm'));
    expect(txt).toContain('Comment line');
    expect(readFileSync(join(out2, 'README.md'), 'utf8')).toContain('NOTES.txt');
  });
});

test('the installed app unpacks with Sindri: no unp64 comes with it', async ({ app, page }) => {
  // only an installed (packaged) app has resources\: run with MIMIR_E2E_EXE
  const installed = process.env.MIMIR_E2E_EXE;
  test.skip(!installed, 'needs the installed app (MIMIR_E2E_EXE)');
  expect(existsSync(join(dirname(installed!), 'resources', 'unp64'))).toBe(false);
  await waitForListing(page);
  await openSection(page, 'Files');

  await test.step('a fresh profile has no external unpacker', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    await expect(page.locator('#set-unpackerPath')).toHaveValue('');
    await expect(page.locator('#set-unpackerArgs')).toHaveValue('{in}');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('it unpacks the packed demo', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/packed-demo.prg')] });
    await page.keyboard.press('Control+o');
    const bar = page.locator('.pack-bar');
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, 'Unpacked packed-demo.prg: 12287 bytes at $0801-$37ff')).toBeVisible({ timeout: 30_000 });
    const done = page.locator('.unpack-bar');
    await expect(done).toContainText('starting at $0810 (set as the program start).');
    await expect(done.locator('.unpack-log')).toContainText('saved layer 2: $0801-$37ff (12.0 KB), start with SYS 2064 = $0810');
    await expectFiles(page, ['packed-demo-unpacked.prg']);
  });
});

test('timing code: a delay a timer sets the branch into is marked, and what it reads gets no label', async ({ workDir: work, app, page }) => {
  // 10 SYS2061, then lda $dc06 / eor #$07 / sta smc+1 / smc: bpl * / lda #$a9 / lda #$a9 / lda $eaa5 / rts, loaded
  // up to $eaff so that $eaa5 is part of the program
  const prg = new Uint8Array(2 + 0xeb00 - 0x0801);
  prg.set([0x01, 0x08]);
  prg.set([0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00], 2);
  prg.set([0xad, 0x06, 0xdc, 0x49, 0x07, 0x8d, 0x16, 0x08, 0x10, 0x00, 0xa9, 0xa9, 0xa9, 0xa9, 0xad, 0xa5, 0xea, 0x60], 2 + 0x080d - 0x0801);
  const file = join(work, 'stable.prg');
  writeFileSync(file, prg);
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded stable.prg at $0801')).toBeVisible();
  await goTo(page, '$0815');
  const rows = listing(page);
  await expect(rows.locator('.row', { hasText: 'bpl delay_0817' })).toContainText('0-7 bytes into the delay, by CIA1_TB_LO ($dc06)');
  await expect(rows.locator('.row.k-cmt', { hasText: 'delay: the bpl at $0815 goes 0-7 bytes into it by CIA1_TB_LO ($dc06), so it takes 8 down to 0 cycles' })).toBeVisible();
  await expect(rows.locator('.row.delay')).toHaveCount(3);
  await expect(rows.locator('.row.delay .delay-tag')).toHaveCount(3);
  await expect(rows.locator('.row.delay', { hasText: 'lda $eaa5' })).toBeVisible();
  await expect(rows.locator('.row', { hasText: 'data_eaa5' })).toHaveCount(0);
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
});

test('a view offset shows code at the address it runs at, in the listing only: the .asm keeps it where it is loaded (10.4)', async ({ app, page }) => {
  // fixtures/prg/moved-demo.prg: a loop copies $1000-$1010 to $2000 and jumps there; the code at $1000 is written for $2000
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/moved-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded moved-demo.prg at $0801')).toBeVisible();
  const dialog = page.getByRole('dialog', { name: 'Show at another address' });

  await test.step('mark the bytes as code, then O shows them at +$1000: what the references say comes first', async () => {
    await goTo(page, '$1000');
    await page.keyboard.press('c');
    await expect.poll(async () => rowAt(await listingRows(page), '1003')?.text).toMatch(/^jsr \$2009/);
    await page.keyboard.press('o');
    await expect(dialog.getByLabel('Start (loaded at)')).toHaveValue('$1000');
    await expect(dialog.getByLabel('End (included)')).toHaveValue('$1010');
    // not over its own bytes
    await dialog.getByLabel('Shown at (or offset)').fill('$1008');
    await expect(dialog).toContainText('At $1008 the bytes would be shown over themselves ($1000-$1010).');
    await expect(dialog.getByRole('button', { name: 'Show there' })).toBeDisabled();
    await dialog.getByLabel('Shown at (or offset)').fill('+$1000');
    await expect(dialog).toContainText('$1000–$1010 (17 bytes) is shown at $2000–$2010 (offset +$1000), in the listing only.');
    await expect(dialog).toContainText('5 references go to $2000–$2010, 3 of them from these bytes; of the jumps and calls there, 3 of 3 land on an instruction.');
    await dialog.getByRole('button', { name: 'Show there' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, '$1000–$1010 is shown at $2000–$2010 (offset +$1000) in the listing only')).toBeVisible();
  });

  await test.step('the listing names the bytes where they are shown, and references there go to them', async () => {
    const rows = await listingRows(page);
    expect(rowAt(rows, '080f')?.text).toMatch(/^lda \$1000,x/);
    expect(rowAt(rows, '0812')?.text).toMatch(/^sta code_2000,x/);
    expect(rowAt(rows, '0818')?.text).toMatch(/^jmp code_2000/);
    expect(headerAt(rows, '2000')?.text).toContain('$1000-$1010 (17 bytes) · shown at $2000-$2010');
    expect(rows.some(r => r.text.startsWith('// ==== shown at $2000-$2010 (offset +$1000), only here: the .asm has these 17 bytes at $1000-$1010'))).toBe(true);
    expect(rowAt(rows, '2003')?.text).toMatch(/^jsr sub_2009/);
    expect(rowAt(rows, '2009')?.text).toMatch(/^lda l_200d,x/);
    await goTo(page, '$2009');
    await expect(statusBar(page)).toContainText('$2009 (loaded at $1009) · sub_2009');
    await expect(listing(page).locator('.row.cur')).toHaveClass(/in-voff/);
    await expect(listing(page).locator('.row.cur .adr')).toHaveClass(/shifted/);
    await expect(page.locator('.inspector')).toContainText('The listing shows $1000–$1010 at $2000–$2010 (offset +$1000)');
  });

  await test.step('a name given there stays with the bytes; the .asm has them where they are loaded, and F7 verifies', async () => {
    await page.keyboard.press('n');
    const input = page.getByLabel('Label at $1009');
    await input.fill('blink');
    await input.press('Enter');
    await expect.poll(async () => rowAt(await listingRows(page), '2003')?.text).toMatch(/^jsr blink/);
    await page.getByRole('tab', { name: 'moved-demo.asm' }).click();
    const editor = page.locator('.mon-host .view-lines');
    await expect(editor).toContainText('.pc = $1000 "Code"');
    await expect(editor).toContainText('jsr $2009');
    await expect(editor).not.toContainText('shown at');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await listing(page).focus();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the View offsets list goes to it and removes it; Ctrl+Z brings it back', async () => {
    await openSection(page, 'View offsets');
    const list = page.getByRole('list', { name: 'View offsets' });
    await expect(list.getByRole('listitem')).toHaveText([/^\$1000–\$1010\s*at \$2000 · \+\$1000 · 17 B · code_2000$/]);
    await list.getByRole('button', { name: 'Remove the offset of $1000–$1010' }).click();
    await expect(toast(page, '$1000–$1010 is shown where it is loaded again')).toBeVisible();
    await expect.poll(async () => rowAt(await listingRows(page), '0818')?.text).toMatch(/^jmp \$2000/);
    expect(rowAt(await listingRows(page), '1003')?.text).toMatch(/^jsr \$2009/);
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => rowAt(await listingRows(page), '2003')?.text).toMatch(/^jsr blink/);
  });
});

test('code shown at another address takes its references to its own bytes along, as its branches (10.4)', async ({ page }) => {
  // the raster demo's code at $0810-$08ff, written for where it is loaded, shown at $c000: its call and the IRQ address
  // it sets go where the bytes are shown, references to bytes after them stay where those are loaded
  await waitForListing(page);
  await goTo(page, '$0813');
  await page.keyboard.press('o');
  const dialog = page.getByRole('dialog', { name: 'Show at another address' });
  await dialog.getByLabel('End (included)').fill('$08ff');
  await dialog.getByLabel('Shown at (or offset)').fill('$c000');
  await dialog.getByRole('button', { name: 'Show there' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => rowAt(await listingRows(page), 'c003')?.text).toMatch(/^jsr sub_c056/);
  const rows = await listingRows(page);
  expect(rowAt(rows, 'c029')?.text).toMatch(/^lda #<irq_c0a7/);
  expect(rowAt(rows, 'c0df')?.text).toMatch(/self-modified by \$c0e4/);
  expect(rowAt(rows, '090a')?.text).toMatch(/^jsr sub_0916/);
  // the cross-references say where the call goes as the listing writes it
  await goTo(page, '$0813');
  await page.keyboard.press('x');
  await expect(page.locator('.xref-out')).toHaveText('This instruction targets $c056 sub_c056');
});

test('relocate code the program copies elsewhere: Problems finds the copy, the listing reads it where it runs, names go along', async ({ app, page }) => {
  // fixtures/prg/moved-demo.prg (packages/core/test/reloc.test.ts): 10 SYS2061, a loop that copies $1000-$1010 to $2000
  // and jumps there, and at $1000 code assembled to run at $2000
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/moved-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded moved-demo.prg at $0801')).toBeVisible();
  const dialog = page.getByRole('dialog', { name: /^Relocate/ });

  await test.step('Problems says what the loop copies and where the code goes; Relocate… fills in the dialog', async () => {
    await page.getByRole('tab', { name: /Problems/ }).click();
    const row = page.locator('.loglist .logrow', { hasText: 'The loop at $080f copies $1000-$1010 to $2000-$2010' });
    await expect(row).toContainText('the jmp at $0818 goes there');
    await row.getByRole('button', { name: 'Relocate…' }).click();
    await expect(dialog.getByLabel('Start (loaded at)')).toHaveValue('$1000');
    await expect(dialog.getByLabel('End (included)')).toHaveValue('$1010');
    await expect(dialog.getByLabel('Runs at')).toHaveValue('$2000');
    await expect(dialog).toContainText('The loop at $080f copies these bytes to $2000, and the jmp at $0818 goes there.');
    // nothing may be loaded where it runs
    await dialog.getByLabel('Runs at').fill('$0900');
    await expect(dialog).toContainText('$0900 is loaded from moved-demo.prg: a relocated block runs where nothing is loaded.');
    await expect(dialog.getByRole('button', { name: 'Relocate', exact: true })).toBeDisabled();
    await dialog.getByLabel('Runs at').fill('$2000');
    await dialog.getByRole('button', { name: 'Relocate', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, '$1000–$1010 runs at $2000–$2010: traced and named there')).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  await test.step('the code is traced and named where it runs, and written inside .pseudopc where it is loaded', async () => {
    const rows = await listingRows(page);
    expect(rowAt(rows, '080f')?.text).toMatch(/^lda reloc_1000,x/);
    expect(rowAt(rows, '0812')?.text).toMatch(/^sta l_2000,x/);
    expect(rowAt(rows, '0818')?.text).toMatch(/^jmp l_2000/);
    expect(headerAt(rows, '1000')).toMatchObject({ chip: 'Relocated', user: true });
    expect(headerAt(rows, '1000')?.text).toContain('runs at $2000-$2010');
    expect(rows.find(r => r.adr === '1000' && /^\.pseudopc \$2000 \{/.test(r.text))).toBeTruthy();
    expect(rowAt(rows, '2000')?.text).toMatch(/^inc VIC_BORDER_COLOR/);
    expect(rowAt(rows, '2003')?.text).toMatch(/^jsr sub_2009/);
    expect(rows.some(r => /^\}\s*\/\/ end of reloc_1000/.test(r.text))).toBe(true);
    await goTo(page, '$2003');
    await expect(listing(page).locator('.row.cur')).toHaveClass(/in-reloc/);
    await expect(page.locator('.inspector')).toContainText('It runs here because the program copies the relocated block reloc_1000 ($1000–$1010) to $2000–$2010.');
  });

  await test.step('the Relocated tab lists the block, where it is loaded and where it runs', async () => {
    const tab = page.getByRole('tab', { name: /^Relocated/ });
    await expect(tab.locator('.count')).toHaveText('1');
    await tab.click();
    const row = page.getByRole('table', { name: 'Relocated blocks' }).locator('tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row.locator('td')).toHaveText(['reloc_1000', '$1000–$1010', '$2000–$2010', '17', 'moved-demo.prg', /Runs at…\s*Stop relocating/]);
    // the copy loop is relocated: none is left to suggest
    await expect(page.getByRole('table', { name: 'Copy loops found' })).toHaveCount(0);
    // a click on the row goes to where it runs
    await row.click();
    await expect(statusBar(page)).toContainText('$2000');
  });

  await test.step('a name given where it runs goes along when it runs elsewhere, and back when it is not relocated', async () => {
    await goTo(page, '$2009');
    await page.keyboard.press('n');
    const input = page.getByLabel('Label at $2009');
    await input.fill('blink');
    await input.press('Enter');
    await expect.poll(async () => rowAt(await listingRows(page), '2003')?.text).toMatch(/^jsr blink/);
    // R on the relocated block: where it runs
    await page.keyboard.press('r');
    await expect(dialog).toContainText('The program copies $1000–$1010 to $2000–$2010 and runs it there.');
    await dialog.getByLabel('Runs at').fill('$c000');
    await expect(dialog).toContainText('Going along to $c000: 1 name.');
    await dialog.getByRole('button', { name: 'Run it there' }).click();
    await expect(toast(page, '$1000–$1010 runs at $c000–$c010 now')).toBeVisible();
    // the loop still copies it to $2000: there nothing is loaded now, and the Relocated tab says so (the listing follows
    // once the analysis of the edit is in)
    await expect.poll(async () => (await listingRows(page)).find(r => r.text === 'blink:')?.adr).toBe('c009');
    expect(rowAt(await listingRows(page), '0818')?.text).toMatch(/^jmp \$2000/);
    const copy = page.getByRole('table', { name: 'Copy loops found' }).locator('tbody tr');
    await expect(copy).toContainText('relocated to run at $c000');
    await expect(copy.getByRole('button', { name: 'Run it there…' })).toBeVisible();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    // Ctrl+Z: at $2000 again
    await page.keyboard.press('Control+z');
    await expect.poll(async () => rowAt(await listingRows(page), '2003')?.text).toMatch(/^jsr blink/);
    // the right-click menu stops relocating it: the name goes back to $1009
    await goTo(page, '$2000');
    await listing(page).locator('.row.cur').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Program', exact: true }).hover();
    await page.getByRole('menuitem', { name: /^Stop relocating \$1000–\$1010/ }).click();
    await expect(toast(page, '$1000–$1010 is read where it is loaded again')).toBeVisible();
    await expect.poll(async () => (await listingRows(page)).find(r => r.text === 'blink:')?.adr).toBe('1009');
    expect((await listingRows(page)).some(r => /\.pseudopc/.test(r.text))).toBe(false);
  });

  await test.step('the Relocated tab offers the copy loop again, and its Relocate… fills in the dialog', async () => {
    // F7 showed the build output
    await page.getByRole('tab', { name: /^Relocated/ }).click();
    await expect(page.getByRole('table', { name: 'Relocated blocks' })).toHaveCount(0);
    await expect(page.locator('.relocs')).toContainText('Nothing is relocated.');
    const copy = page.getByRole('table', { name: 'Copy loops found' }).locator('tbody tr');
    await expect(copy.locator('td')).toHaveText(['loop_080f', '$1000–$1010', '$2000–$2010', 'jmp at $0818', 'Relocate…']);
    await copy.getByRole('button', { name: 'Relocate…' }).click();
    await expect(dialog.getByLabel('Start (loaded at)')).toHaveValue('$1000');
    await expect(dialog.getByLabel('Runs at')).toHaveValue('$2000');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });
});

test('relocate a copy over bytes the file has where it runs: they become junk with it, and its KERNAL LOAD is read there (8.1b)', async ({ app, page }) => {
  // fixtures/prg/loader-over-screen.prg (packages/core/test/reloc.test.ts): a program saved after it ran, as The Last
  // Ninja +Triad's unpacked trainer: the screen it showed at $0400, 10 SYS2304, and a loop at $0902 that copies the
  // loader at $0a00-$0bff to $0400 before the game calls it there (jsr $0400)
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/loader-over-screen.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded loader-over-screen.prg at $0400')).toBeVisible();
  const dialog = page.getByRole('dialog', { name: /^Relocate/ });
  await page.getByRole('tab', { name: /Problems/ }).click();
  const row = page.locator('.loglist .logrow', { hasText: 'The loop at $0902 copies $0a00-$0bff to $0400-$05ff' });

  await test.step('Problems says the code runs over the bytes there; Relocate… says they become junk', async () => {
    await expect(row).toContainText('over bytes the file has there ($0400-$05ff)');
    await row.getByRole('button', { name: 'Relocate…' }).click();
    await expect(dialog.getByLabel('Start (loaded at)')).toHaveValue('$0a00');
    await expect(dialog.getByLabel('End (included)')).toHaveValue('$0bff');
    await expect(dialog.getByLabel('Runs at')).toHaveValue('$0400');
    await expect(dialog).toContainText('$0400–$05ff holds bytes of the file that are not what runs there');
    // somewhere else the file's bytes are still in the way
    await dialog.getByLabel('Runs at').fill('$0600');
    await expect(dialog).toContainText('$0600 is loaded from loader-over-screen.prg: a relocated block runs where nothing is loaded.');
    await dialog.getByLabel('Runs at').fill('$0400');
    await dialog.getByRole('button', { name: 'Relocate', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, '$0a00–$0bff runs at $0400–$05ff: traced and named there')).toContainText('$0400–$05ff, which the file had there, is junk');
    await expect(row).toHaveCount(0);
  });

  await test.step('the loader is traced where it runs, and the Junk list has the screen it covers', async () => {
    await expect.poll(async () => rowAt(await listingRows(page), '040a')?.text).toMatch(/^jsr /);
    expect(rowAt(await listingRows(page), '040a')?.text).toMatch(/ffd5|load/i);
    await openSection(page, 'Junk');
    await expect(page.getByRole('list', { name: 'Junk' }).getByRole('listitem')).toHaveText([/^\$0400–\$05ff\s*512 B/]);
  });

  await test.step('Ctrl+Z takes back both: the copy is suggested again', async () => {
    await listing(page).focus();
    await page.keyboard.press('Control+z');
    await page.getByRole('tab', { name: /Problems/ }).click();
    await expect(row).toHaveCount(1);
    await expect(page.getByRole('list', { name: 'Junk' })).toHaveCount(0);
  });
});

test('Problems warns when bank tracking is off and I/O is written as labels, and turns it on', async ({ workDir: work, app, page }) => {
  // a memory dump from $0801 over $d000-$d02f: 10 SYS2061, then lda #$00 / sta $d020 / sta $d021 / rts
  const prg = new Uint8Array(2 + 0xd030 - 0x0801);
  prg.set([0x01, 0x08]);
  prg.set([0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00], 2);
  prg.set([0xa9, 0x00, 0x8d, 0x20, 0xd0, 0x8d, 0x21, 0xd0, 0x60], 2 + 0x080d - 0x0801);
  const file = join(work, 'dump.prg');
  writeFileSync(file, prg);
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded dump.prg at $0801')).toBeVisible();
  const border = listing(page).locator('.row', { hasText: /sta (VIC_BORDER_COLOR|\S+_d020)\b/ });

  await test.step('with bank tracking off the registers become labels, and Problems says why', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Analysis', exact: true }).click();
    await page.getByLabel('Follow the memory configuration ($01) and VIC bank').uncheck();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
    await goTo(page, '$080d');
    await expect(border).toContainText(/sta \w+_d020/);
    await page.getByRole('tab', { name: /Problems/ }).click();
    const row = page.locator('.loglist .logrow', { hasText: 'Bank tracking is off' });
    await expect(row).toContainText('accesses to 2 I/O addresses inside the loaded bytes are written as labels');
    await expect(row.locator('.addr-link')).toHaveText('$d020');
  });

  await test.step('Turn on names them as registers again, and Ctrl+Z undoes it', async () => {
    const row = page.locator('.loglist .logrow', { hasText: 'Bank tracking is off' });
    await row.getByRole('button', { name: 'Turn on' }).click();
    await expect(toast(page, 'Following the memory configuration ($01) and VIC bank')).toBeVisible();
    await expect(row).toHaveCount(0);
    await expect(border).toContainText('sta VIC_BORDER_COLOR');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Analysis', exact: true }).click();
    await expect(page.getByLabel('Follow the memory configuration ($01) and VIC bank')).toBeChecked();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.keyboard.press('Control+z');
    await expect(page.locator('.loglist .logrow', { hasText: 'Bank tracking is off' })).toHaveCount(1);
  });
});

test('cycle counting: cycles per line, a block\'s total, and branches taken or not', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  const toggle = (on: boolean) => listingView(page, 'Cycles', on);
  const row = (text: string) => listing(page).locator('.row', { hasText: text });
  const section = page.getByRole('region', { name: 'Cycles' });

  await test.step('Cycles in the listing\'s view shows the cycles of every instruction', async () => {
    await toggle(true);
    await goTo(page, 'irq_08b7');
    await expect(row('inc VIC_IRQ_STATUS').locator('.cy-n')).toHaveText('6');
    await expect(row('lda colors_0939,y').locator('.cy-n')).toHaveText('4+');
    await expect(row('beq loop_08c2').locator('.cy-br')).toHaveText('2/3');
  });

  await test.step('a block header counts the block; a taken forward branch skips lines and changes the total', async () => {
    await goTo(page, 'sub_0866');
    await headerRow(page, '0866').click();
    await expect(section).toContainText('$0866–$08ad');
    await expect(section.locator('.cyc-total b')).toHaveText('104');
    await expect(statusBar(page)).toContainText('104 cycles');
    const beq = row('beq skip_0895').locator('.cy-br');
    await expect(beq).toHaveAttribute('aria-pressed', 'false');
    await expect(section).toContainText('taken: 95');
    await beq.click();
    await expect(beq).toHaveAttribute('aria-pressed', 'true');
    await expect(section.locator('.cyc-total b')).toHaveText('95');
    await expect(section).toContainText('104 with no branch taken');
    await expect(statusBar(page)).toContainText('95 cycles');
    await expect(section.getByLabel('Branch at $088d taken')).toBeChecked();
    // the lines the branch jumps over are not counted
    await expect(listing(page).locator('.row.cy-skip').first()).toBeVisible();
    // the box in the inspector does the same: back to not taken
    await section.getByLabel('Branch at $088d taken').uncheck();
    await expect(section.locator('.cyc-total b')).toHaveText('104');
    await expect(listing(page).locator('.row.cy-skip')).toHaveCount(0);
  });

  await test.step('turned off, the column and the section go away', async () => {
    await toggle(false);
    await expect(listing(page).locator('.cyc')).toHaveCount(0);
    await expect(section).toHaveCount(0);
  });
});

test('open a VICE snapshot like a PRG', async ({ app, page }) => {
  // fixtures/vsf/raster-demo.vsf: x64sc 3.10 stopped in the demo's raster IRQ ($08c7)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200 from a VICE 3.10 snapshot of a C64SC, PC $08c7, $01 = $37; traced from $08c7, $08b7; program start $0810')).toBeVisible();
  await openSection(page, 'Files');
  await expect(page.locator('.file-row', { hasText: 'raster-demo.prg' })).toContainText('$0200–$ffff');
  // the BASIC stub inside the RAM is the program start the analysis traces from; Build & Run restarts the snapshot
  const start = await openSection(page, 'Program start');
  await expect(start).toContainText(/\$0810\s*start/);
  await expect(start).toContainText('set by you');
  await expect(start).toContainText('VICE restarts the snapshot as it was taken (PC $08c7, $01 = $37); the start is for the analysis');

  await test.step('the listing and the .asm are where VICE\'s PC was when it saved the snapshot, not at the program start', async () => {
    await expect(statusBar(page)).toContainText('$08c7');
    await expect(listing(page).locator('.row.cur')).toBeInViewport();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08c7');
    const pc = start.locator('.start-at', { hasText: 'snapshot PC' });
    await expect(pc).toContainText('$08c7');
    await expect(pc).toHaveAttribute('title', /^Where the CPU was when VICE saved the snapshot \(A \$\w\w {2}X \$\w\w {2}Y \$\w\w {2}SP \$\w\w {2}\$01 \$37 {2}NV-BDIZC [01]{8}\)/);
    // in the .asm, the line is marked and Monaco's own cursor is on it
    await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
    const host = page.locator('.mon-host');
    await expect(host.locator('.mon-cur')).toBeVisible();
    await expect.poll(() => host.evaluate(el => {
      const top = (x: Element | null | undefined) => (x ? Math.round(x.getBoundingClientRect().top) : NaN);
      return top(el.querySelector('.cursors-layer .cursor')) === top(el.querySelector('.mon-cur'));
    })).toBe(true);
    // elsewhere and back: the PC row goes there again
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await goTo(page, 'start');
    await expect(statusBar(page)).toContainText('$0810');
    await pc.click();
    await expect(statusBar(page)).toContainText('$08c7');
  });
  await goTo(page, 'irq_08b7');
  await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });

  await test.step('with the setting, the zero page and the stack come along: from $0002', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'Analysis', exact: true }).click();
    await settings.getByLabel('Include the zero page and the stack').check();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
    await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
    await expect(toast(page, 'Loaded raster-demo.prg at $0002 from a VICE 3.10 snapshot')).toBeVisible();
    await openSection(page, 'Files');
    await expect(page.locator('.file-row', { hasText: 'raster-demo.prg' })).toContainText('$0002–$ffff');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('pack a VICE snapshot: Pack from leaves out the start of its RAM, so the decruncher has room', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200')).toBeVisible();
  await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
  for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
  const view = page.locator('.pack-view'), cmd = view.getByLabel('Brokkr command'), from = view.getByLabel('Pack from');
  const failed = view.getByRole('status').filter({ hasText: 'Brokkr failed' }), card = view.getByRole('status', { name: 'Packed file' });

  await test.step('all of its RAM from $0200 leaves the decruncher no room: the view says so before and after Pack', async () => {
    await expect(from).toHaveValue('');
    await expect(from).toHaveAttribute('placeholder', '$0200');
    await expect(view).toContainText("The build fills memory from $0200 up, as a snapshot's RAM does, where a self-extracting file's decruncher works: there is no room for it.");
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(failed).toContainText('There is no room for the decruncher', { timeout: 120_000 });
    await expect(failed).toContainText('next to the program $0200–$ffff. The program fills memory from $0200 up, where the decruncher works: leave out its start with Pack from, under What to pack');
  });

  await test.step('Pack from $0800 in the failure leaves out $0200–$07ff, and the file decrunches to the rest', async () => {
    await failed.getByRole('button', { name: 'Pack from $0800' }).click();
    await expect(from).toHaveValue('$0800');
    await expect(view).toContainText('Leaves out $0200–$07ff (1536 bytes): after decrunching the program finds there what the decruncher left.');
    await expect(view).not.toContainText('there is no room for it');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg,$0800,1536,63488');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-brokkr.prg', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0800–$ffff has the same 63488 bytes, and it starts at $0810");
  });

  await test.step('a Pack from that leaves out the SYS line, or all of it, says so; emptied, it packs all of it', async () => {
    await from.fill('$0900');
    await from.press('Enter');
    await expect(view).toContainText('Pack from $0900 leaves out the BASIC line, so there is no SYS to start from');
    await from.fill('$ffff');
    await from.press('Enter');
    await expect(view).toContainText('Leaves out $0200–$fffe');
    await from.fill('');
    await from.press('Enter');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view.getByRole('button', { name: 'Pack from $0800' })).toBeVisible();
  });
});

test('deep analysis from the Problems tab: a snapshot\'s ROM calls are not traced into the RAM below', async ({ app, page }) => {
  // the snapshot's RAM covers the KERNAL and BASIC ROM: the normal analysis traces their calls into it
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200')).toBeVisible();
  const tab = page.getByRole('tab', { name: /Problems/ });
  await tab.click();
  // a new project has the deep analysis on: off, the normal analysis traces the ROM calls into the RAM below
  const box = page.getByRole('checkbox', { name: 'Deep analysis' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(tab.locator('.count')).toHaveText('4');
  await expect(page.locator('.loglist .logrow', { hasText: 'BRK at $ffd2 ends the code path' })).toBeVisible();
  const result = page.getByRole('status', { name: 'Deep analysis result' });
  await expect(result).toContainText('analyses again until the problems are at a minimum');

  await box.check();
  // the four BRKs in the RAM below the ROM are solved: the calls reach the ROM
  await expect(result).toHaveText(/^4 → 0 problems in 3 rounds, \d+\.\d s: 4 solved, 0 decided · the Log tells what it left out$/, { timeout: 30_000 });
  await expect(tab.locator('.count')).toHaveText('0');
  await expect(page.locator('.bottom-body')).toContainText('No problems found.');
  await page.getByRole('tab', { name: /Analysis log/ }).click();
  await expect(page.locator('.loglist .logrow', { hasText: 'The JSR at $088f to $ffd2 reaches the KERNAL ROM there, so the RAM below it is not traced' })).toBeVisible();
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });

  // the setting is the project's, in Settings too; off again, the problems are back
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('tab', { name: 'Analysis', exact: true }).click();
  await expect(settings.getByLabel('Deep analysis (slower)')).toBeChecked();
  await settings.getByLabel('Deep analysis (slower)').uncheck();
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(tab.locator('.count')).toHaveText('4');
});

test('the listing, Graphics and Memory open where the one before was in memory, unless a jump is newer', async ({ app, page }) => {
  // spec 14.6b, on fixtures/vsf/raster-demo.vsf: all the RAM from $0200 is loaded, so every tab has every address
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, /^Loaded raster-demo\.prg at \$0200/)).toBeVisible();
  // the snapshot's analysis is in (a new project starts the place over)
  await expect(statusBar(page)).toContainText(/1 file · 6\d KB/);
  const scroller = page.locator('.gfxv-scroll'), dump = page.getByLabel('Memory dump');
  // the address at the top of each tab
  const listTop = () => listing(page).evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.row')].filter(r => r.querySelector('.adr')?.textContent?.trim()).sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
    return parseInt(rows.find(r => parseFloat(r.style.top) >= el.scrollTop - 1)?.querySelector('.adr')?.textContent ?? '', 16);
  });
  const gfxTop = () => scroller.evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.gfxv-row')];
    return parseInt(rows.find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? '', 16);
  });
  const memTop = () => dump.evaluate(el => {
    const row = [...el.querySelectorAll<HTMLElement>('.mon-row')].find(r => parseFloat(r.style.top) <= el.scrollTop + 1 && parseFloat(r.style.top) + 20 > el.scrollTop + 1);
    return parseInt(/C:([0-9a-f]{4})/.exec(row?.textContent ?? '')?.[1] ?? '', 16);
  });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();

  await test.step('Graphics scrolled to $7d00: the listing opens with it at the top', async () => {
    await tab('Graphics');
    // 40 characters of 8 bytes at zoom 2: a row is 320 bytes and 16 pixels, so 1600 pixels down is $7d00
    await scroller.evaluate(el => { el.scrollTop = 1600; });
    await expect.poll(gfxTop).toBe(0x7d00);
    await tab('Listing');
    await expect.poll(async () => { const a = await listTop(); return a <= 0x7d00 && a > 0x7d00 - 0x40; }).toBe(true);
  });

  let at = 0;
  await test.step('the listing scrolled further: Memory opens with that row at the top, and Graphics after it', async () => {
    await listing(page).evaluate(el => { el.scrollTop += 2000; });
    await expect.poll(async () => { at = await listTop(); return at > 0x7d00; }).toBe(true);
    await tab('Memory');
    await expect.poll(async () => { const a = await memTop(); return a <= at && at < a + 16; }).toBe(true);
    // Memory scrolled on: Graphics opens there, and the listing too, as Graphics was not scrolled
    await dump.evaluate(el => { el.scrollTop += 4000; });
    await expect.poll(async () => { at = await memTop(); return at >= 0x8000; }).toBe(true);
    await tab('Graphics');
    await expect.poll(gfxTop).toBe(Math.floor(at / 320) * 320);
    await tab('Listing');
    await expect.poll(async () => { const a = await listTop(); return a <= at && a > at - 0x40; }).toBe(true);
  });

  await test.step('back from a tab not scrolled, the listing is exactly where it was', async () => {
    const before = await listing(page).evaluate(el => el.scrollTop);
    await tab('Memory');
    await tab('Listing');
    await expect.poll(() => listing(page).evaluate(el => el.scrollTop)).toBe(before);
  });

  await test.step('a jump is newer: a byte clicked in Memory is what the listing shows', async () => {
    await tab('Memory');
    await dump.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(memTop).toBe(0x0200);
    await dump.locator('[data-a="528"].mon-b').click();
    await expect(statusBar(page)).toContainText('$0210');
    await tab('Listing');
    await expect(listing(page).locator('.row.cur')).toBeInViewport();
  });
});

test('the Graphics tab keeps the address you scrolled to at the top when the view changes', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), scroller = view.locator('.gfxv-scroll');
  // the address of the gutter row at the top of the picture
  const top = () => scroller.evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.gfxv-row')];
    return rows.find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? null;
  });
  const mode = (name: string) => view.getByRole('button', { name, exact: true }).click();

  // 40 characters of 8 bytes at zoom 2: a row is 320 bytes and 16 pixels, so 1600 pixels down is $7d00
  await scroller.evaluate(el => { el.scrollTop = 1600; });
  await expect.poll(top).toBe('7d00');
  await mode('Sprites');
  await expect.poll(async () => { const a = parseInt((await top()) ?? '-1', 16); return a <= 0x7d00 && a > 0x7d00 - 0x800; }).toBe(true);
  await mode('Bitmaps');
  await expect.poll(top).toBe('6000');
  await mode('Screens');
  await expect.poll(top).toBe('7c00');
  // back from them all, at the same row as before
  await mode('Characters');
  await expect.poll(top).toBe('7d00');
  await inViewBox(page, 'Graphics view', async () => { await view.getByLabel('Cells per row').selectOption('16'); });
  await expect.poll(top).toBe('7d00');
  // scrolling sets a new one: 16 characters a row are 128 bytes
  await scroller.evaluate(el => { el.scrollTop = 160; });
  await expect.poll(top).toBe('0500');
  await mode('Sprites');
  await mode('Characters');
  await expect.poll(top).toBe('0500');
});

test('Ctrl over a screen in Graphics shows it alone over the whole window: the wheel steps, a click selects it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  await view.getByRole('button', { name: 'Screens', exact: true }).click();
  await view.getByLabel('Go to address, label or range').fill('$0800');
  await view.getByLabel('Go to address, label or range').press('Enter');
  const box = (await view.locator('.gfxv-canvas').boundingBox())!, row = (await view.locator('.gfxv-row[data-addr="0800"]').boundingBox())!;
  const over = { x: box.x + 100, y: row.y + 60 };
  await page.mouse.move(over.x, over.y);
  await expect(view.locator('.gfxv-info')).toContainText('of the screen at $0800');
  const shown = page.locator('.gfx-focus'), screen = (a: string) => page.getByRole('figure', { name: `The screen at ${a}` });
  const zoom = () => page.evaluate(() => devicePixelRatio);
  const z = await zoom();

  await test.step('Ctrl down: the screen under the pointer over the whole window, 320:200', async () => {
    await page.keyboard.down('Control');
    await expect(screen('$0800')).toBeVisible();
    await expect(shown.locator('figcaption')).toContainText('$0800–$0be7 · $d018 = $2x in VIC bank 0');
    const s = await shown.locator('canvas').evaluate(c => ({ w: c.clientWidth, h: c.clientHeight, W: innerWidth, H: innerHeight }));
    expect(s.w / s.h).toBeCloseTo(1.6, 1);
    expect(s.w >= s.W - 30 || s.h >= s.H - 80).toBe(true);
  });

  await test.step('the wheel: the screen after it and back, not the window zoom; a click selects the one shown', async () => {
    await page.mouse.wheel(0, 100);
    await expect(screen('$0c00')).toBeVisible();
    await page.waitForTimeout(100);
    await page.mouse.wheel(0, 100);
    await expect(screen('$1000')).toBeVisible();
    await page.waitForTimeout(100);
    await page.mouse.wheel(0, -100);
    await expect(screen('$0c00')).toBeVisible();
    expect(await zoom()).toBe(z);
    await page.mouse.click(over.x, over.y);
    await expect(view.getByRole('status')).toContainText('$0c00–$0fe7 (1000 bytes)');
    // Esc closes it and leaves the selection
    await page.keyboard.press('Escape');
    await expect(shown).toHaveCount(0);
    await expect(view.getByRole('status')).toContainText('$0c00–$0fe7 (1000 bytes)');
    await page.keyboard.up('Control');
  });

  await test.step('Ctrl let go closes it; a key with Ctrl is the key\'s, and no screen comes while Ctrl is held', async () => {
    await page.keyboard.down('Control');
    await expect(screen('$0800')).toBeVisible();
    await page.keyboard.up('Control');
    await expect(shown).toHaveCount(0);
    await page.keyboard.down('Control');
    await page.keyboard.press('Shift');
    await page.mouse.move(over.x + 10, over.y + 10);
    await page.waitForTimeout(300);
    await expect(shown).toHaveCount(0);
    await page.keyboard.up('Control');
    // with Ctrl held as the pointer comes onto a screen, it comes at once
    await page.mouse.move(box.x - 30, over.y);
    await page.keyboard.down('Control');
    await page.mouse.move(over.x, over.y);
    await expect(screen('$0800')).toBeVisible();
    await page.keyboard.up('Control');
    await expect(shown).toHaveCount(0);
  });

  await test.step('other views have no such screen', async () => {
    await view.getByRole('button', { name: 'Characters', exact: true }).click();
    await page.mouse.move(over.x, over.y);
    await page.keyboard.down('Control');
    await page.waitForTimeout(300);
    await expect(shown).toHaveCount(0);
    await page.keyboard.up('Control');
  });
});

test('the Graphics tab shows memory as characters, sprites or bitmaps, and marks what it finds', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status');
  const canvas = view.locator('.gfxv-canvas');

  await test.step('characters: go to $3000, take the whole 2 KB charset and mark it', async () => {
    await expect(view.getByRole('button', { name: 'Characters' })).toHaveAttribute('aria-pressed', 'true');
    // 40 characters a row (a screen's width) by default
    await inViewBox(page, 'Graphics view', () => expect(view.getByLabel('Cells per row')).toHaveValue('40'));
    await go('$3000');
    await expect(sel).toContainText('$3000–$3007 (8 bytes) · Charset charset_3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await expect(sel).toContainText('$3000–$37ff (2048 bytes)');
    // character 1536 is column 16 of a row: 24, 5 rows of 40 and 32 characters
    await expect(canvas.locator('.gfxv-selrect')).toHaveCount(7);
    await view.getByRole('button', { name: 'Mark as Charset' }).click();
    await expect(toast(page, '$3000–$37ff marked as Charset')).toBeVisible();
  });

  await test.step('characters per row: 16, 32, 40 or 64, or any count typed in after Other…', async () => {
    const picture = canvas.locator('canvas');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 2}px`);
    // (in the View box, open until the step's end)
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await view.getByLabel('Cells per row').selectOption('other');
    const count = view.getByLabel('Characters per row');
    await count.fill('48');
    await count.press('Enter');
    await expect(picture).toHaveCSS('width', `${48 * 8 * 2}px`);
    await count.press('ArrowDown');
    await expect(picture).toHaveCSS('width', `${47 * 8 * 2}px`);
    // a count outside 1-128 is not taken
    await count.fill('500');
    await count.press('Enter');
    await expect(count).toHaveClass(/bad/);
    await expect(picture).toHaveCSS('width', `${47 * 8 * 2}px`);
    await view.getByLabel('Cells per row').selectOption('16');
    await expect(count).toBeHidden();
    await expect(picture).toHaveCSS('width', `${16 * 8 * 2}px`);
    await view.getByLabel('Cells per row').selectOption('40');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Graphics view' })).toBeHidden();
  });

  await test.step('sprites: a click selects a sprite, Shift+click more; hovering names its sprite pointer', async () => {
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await go('$2000');
    const box = (await canvas.boundingBox())!;
    // 8 sprites per row at zoom 2: $2000 is row 16, column 0; $2040 column 1
    const at = (col: number, row: number) => ({ x: box.x + (col * 26 + 12) * 2, y: box.y + (row * 23 + 10) * 2 });
    await page.mouse.move(at(0, 16).x, at(0, 16).y);
    await expect(view.locator('.gfxv-info')).toContainText('sprite pointer $80 in VIC bank 0 · Sprites spr_2000');
    await page.mouse.click(at(0, 16).x, at(0, 16).y);
    await expect(sel).toContainText('$2000–$203f (64 bytes)');
    await page.keyboard.down('Shift');
    await page.mouse.click(at(1, 16).x, at(1, 16).y);
    await page.keyboard.up('Shift');
    await expect(sel).toContainText('$2000–$207f (128 bytes)');
    await view.getByRole('button', { name: 'Mark as Sprite data' }).click();
    await expect(toast(page, '$2000–$207f marked as Sprite data')).toBeVisible();
    // any count of sprites a row from 1 to 24
    const picture = canvas.locator('canvas');
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByLabel('Cells per row').locator('option')).toHaveCount(24);
      await view.getByLabel('Cells per row').selectOption('24');
      await expect(picture).toHaveCSS('width', `${24 * 26 * 2}px`);
      await view.getByLabel('Cells per row').selectOption('1');
      await expect(picture).toHaveCSS('width', `${26 * 2}px`);
      await view.getByLabel('Cells per row').selectOption('8');
    });
  });

  await test.step('bitmaps: 8 KB frames; Show in listing goes there, and the marks verify', async () => {
    await view.getByRole('button', { name: 'Bitmaps' }).click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await view.getByRole('button', { name: 'Show in listing' }).click();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(headerRow(page, '2000').locator('.hdr-user')).toBeVisible();
    await expect(headerRow(page, '2000')).toContainText('Sprite');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('the Graphics tab draws bitmaps of fewer rows: a click selects those rows, Whole bitmap draws it whole again', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status'), canvas = view.locator('.gfxv-canvas'), lastRow = view.getByLabel('Last bitmap row');
  const whole = view.getByRole('button', { name: 'Whole bitmap (8000 bytes)' }), mode = view.getByRole('button', { name: 'Bitmaps' });
  /** a point of the picture (pixels at zoom 2), where it is now */
  const point = async (x: number, y: number) => { const b = (await canvas.boundingBox())!; return [b.x + x * 2, b.y + y * 2] as const; };

  await test.step('a whole bitmap: a click already selects all of it, so there is no Whole bitmap', async () => {
    await mode.click();
    // (the rows are in the View box)
    await inViewBox(page, 'Graphics view', () => expect(lastRow).toHaveValue('24'));
    await expect(mode).toContainText('320×200');
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await expect(whole).toBeHidden();
  });

  await test.step('10 rows: each 8 KB is drawn 80 pixels high, and a click selects its 3200 bytes', async () => {
    await inViewBox(page, 'Graphics view', async () => {
      await lastRow.fill('9');
      await lastRow.press('Enter');
    });
    await expect(view.locator('.view-now')).toContainText('3200 bytes each');
    await expect(view.locator('.view-now')).toContainText('10 rows');
    await expect(mode).toContainText('320×80');
    // 8 frames of 80 rows and a gap of 8, at zoom 2
    await expect(canvas).toHaveCSS('height', `${8 * 88 * 2}px`);
    // the whole bitmap selected before is more than is drawn: Whole bitmap draws it
    await expect(whole).toBeVisible();
    await go('$2000');
    await expect(sel).toContainText('$2000–$2c7f (3200 bytes)');
    await expect(canvas.locator('.gfxv-selrect')).toHaveCSS('height', `${80 * 2}px`);
    // the frame at $2000 is the second: 88 pixels down
    await page.mouse.click(...await point(10, 88 + 5));
    await expect(sel).toContainText('$2000–$2c7f (3200 bytes)');
    await page.keyboard.down('Shift');
    await page.mouse.click(...await point(10, 2 * 88 + 5));
    await page.keyboard.up('Shift');
    await expect(sel).toContainText('$2000–$4c7f (11392 bytes)');
    await expect(canvas.locator('.gfxv-selrect')).toHaveCount(2);
    await page.mouse.click(...await point(10, 88 + 5));
  });

  await test.step('hovering names the row and column; below the rows is no bitmap', async () => {
    await page.mouse.move(...await point(8 * 3 + 1, 88 + 8 * 9 + 5));
    await expect(view.locator('.gfxv-info')).toContainText(`$${(0x2000 + (9 * 40 + 3) * 8 + 5).toString(16)} = $`);
    await expect(view.locator('.gfxv-info')).toContainText('row 9, column 3 of the bitmap at $2000');
    await page.mouse.move(...await point(8 * 3 + 1, 88 + 80 + 4));
    await expect(view.locator('.gfxv-info')).not.toContainText('of the bitmap');
  });

  await test.step('saved as an image of those rows, and the height is kept with the other settings', async () => {
    await stubDialogs(app, { save: join(work, 'logo.png') });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: /\.png/ }).click();
    await expect(toast(page, `Saved ${join(work, 'logo.png')}`)).toBeVisible();
    const png = readFileSync(join(work, 'logo.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 80]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.gfx') ?? '{}').bitmapRows)).toBe(10);
  });

  await test.step('Whole bitmap selects all 8000 bytes and draws all 25 rows again, that bitmap at the top', async () => {
    await whole.click();
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await inViewBox(page, 'Graphics view', () => expect(lastRow).toHaveValue('24'));
    await expect(canvas.locator('.gfxv-selrect')).toHaveCSS('height', `${200 * 2}px`);
    await expect.poll(() => view.locator('.gfxv-scroll').evaluate(el => el.scrollTop)).toBe(208 * 2);
    await expect(whole).toBeHidden();
  });
});

test('a bitmap of fewer rows marked where the VIC shows a whole one is a block of those rows, the rest one of its own', async ({ page }) => {
  await waitForListing(page);
  // the showcase: a bitmap at $4000 the VIC shows ($d011, $d018), 8000 bytes
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, /^Showcase loaded/)).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('LoadSid("music/music_1800.sid")');
  await goTo(page, '$4000');
  await expect(headerRow(page, '4000')).toContainText('$4000-$5f3f (8000 bytes)');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  await view.getByRole('button', { name: 'Bitmaps' }).click();
  await inViewBox(page, 'Graphics view', async () => {
    await view.getByLabel('Last bitmap row').fill('9');
    await view.getByLabel('Last bitmap row').press('Enter');
  });
  await view.getByLabel('Go to address, label or range').fill('$4000');
  await view.getByLabel('Go to address, label or range').press('Enter');
  await expect(view.getByRole('status')).toContainText('$4000–$4c7f (3200 bytes)');
  await view.getByRole('button', { name: 'Mark as Bitmap' }).click();
  await expect(toast(page, '$4000–$4c7f marked as Bitmap')).toBeVisible();
  await view.getByRole('button', { name: 'Show in listing' }).click();
  await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
  // the marked rows, and after them the rest of what the VIC shows
  await expect(headerRow(page, '4000')).toContainText('$4000-$4c7f (3200 bytes)');
  await expect(headerRow(page, '4000').locator('.hdr-user')).toBeVisible();
  await expect(headerRow(page, '4c80')).toContainText('$4c80-$5f3f (4800 bytes)');
  // drawn 80 pixels high: 10 rows
  await expect(listing(page).locator('.gfx-strip.gfx-bitmap').first()).toHaveCSS('height', '80px');
});

test('a part in the middle of a bitmap: Rows and Columns draw it, a click selects it, Mark as marks a block per row', async ({ page }) => {
  await waitForListing(page);
  // the showcase: a bitmap at $4000 the VIC shows, 8000 bytes
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, /^Showcase loaded/)).toBeVisible();
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), sel = view.getByRole('status'), canvas = view.locator('.gfxv-canvas');
  const field = async (label: string, v: number) => { await view.getByLabel(label).fill(String(v)); await view.getByLabel(label).press('Enter'); };
  await view.getByRole('button', { name: 'Bitmaps' }).click();

  await test.step('rows 8-15 and columns 10-29: each 8 KB drawn 160 × 64 pixels', () => inViewBox(page, 'Graphics view', async () => {
    await field('First bitmap row', 8);
    await field('Last bitmap row', 15);
    await field('First bitmap column', 10);
    await field('Last bitmap column', 29);
    await expect(view.locator('.view-now')).toContainText('1280 bytes each');
    await expect(view.locator('.view-now')).toContainText('8 rows × 20 columns');
    // 8 frames of 64 rows and a gap of 8, 160 wide, at zoom 2
    await expect(canvas).toHaveCSS('height', `${8 * 72 * 2}px`);
    await expect(canvas).toHaveCSS('width', `${160 * 2}px`);
    // the arrow keys step a field; a first row past the last takes the last with it
    await view.getByLabel('Last bitmap row').press('ArrowUp');
    await expect(view.locator('.view-now')).toContainText('9 rows × 20 columns');
    await view.getByLabel('Last bitmap row').press('ArrowDown');
    await field('First bitmap row', 30);
    await expect(view.getByLabel('First bitmap row')).toHaveClass(/bad/);
    await field('First bitmap row', 8);
  }));

  await test.step('a click selects the part, from its first byte to its last; hovering names the row and column', async () => {
    await view.getByLabel('Go to address, label or range').fill('$4000');
    await view.getByLabel('Go to address, label or range').press('Enter');
    await expect(sel).toContainText('$4a50–$53af (2400 bytes)');
    // the frame at $4000 is the third: 2 × 72 pixels down; its top left is row 8, column 10
    const b = (await canvas.boundingBox())!;
    await page.mouse.move(b.x + 1, b.y + 2 * 72 * 2 + 1);
    await expect(view.locator('.gfxv-info')).toContainText('row 8, column 10 of the bitmap at $4000');
    await expect(view.getByRole('button', { name: 'Mark as Bitmap' })).toHaveAttribute('title', /8 stretches of 160 bytes/);
  });

  await test.step('Mark as Bitmap marks the bytes drawn, a block per row; one Ctrl+Z takes them all back', async () => {
    await view.getByRole('button', { name: 'Mark as Bitmap' }).click();
    await expect(toast(page, '8 stretches in $4a50–$53af marked as Bitmap')).toBeVisible();
    await view.getByRole('button', { name: 'Show in listing' }).click();
    await expect(headerRow(page, '4a50')).toContainText('$4a50-$4aef (160 bytes)');
    await expect(headerRow(page, '4a50').locator('.hdr-user')).toBeVisible();
    // the bytes between the rows keep their type, the next row is a block of its own
    await expect(headerRow(page, '4af0')).toContainText('$4af0-$4b8f (160 bytes)');
    await expect(headerRow(page, '4b90')).toContainText('$4b90-$4c2f (160 bytes)');
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await view.focus();
    await page.keyboard.press('Control+z');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$4000');
    await expect(headerRow(page, '4000')).toContainText('$4000-$5f3f (8000 bytes)');
  });
});

test('Bitmaps: Find looks for the colours in memory, the screen matrix and what goes to $d800, and the bitmap is drawn in them', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // A picture as a paint program leaves it, its parts apart in a file of other bytes ($2000-$7fff): the bitmap at
  // $2000, the 1000 bytes that go to colour RAM at $4567 (with anything in their high nibbles, as saved from $d800) and
  // the screen matrix at $5123. Areas of a few cells have their own three colours, each cell shows some of them, and a
  // colour a cell does not show is left at 0
  let seed = 4711;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) & 255; };
  const bitmap = new Uint8Array(8000), screen = new Uint8Array(1000), color = new Uint8Array(1000);
  for (let i = 0; i < 1000; i++) {
    const area = (Math.floor(i / 40) >> 2) * 5 + ((i % 40) >> 3), use = rnd() & 7;
    const pairs = [0, ...(use & 1 ? [1] : []), ...(use & 2 ? [2] : []), ...(use & 4 ? [3] : [])];
    screen[i] = (use & 1 ? (1 + (area * 7) % 15) << 4 : 0) | (use & 2 ? 1 + (area * 3 + 5) % 15 : 0);
    color[i] = (use & 4 ? 1 + (area * 11 + 2) % 15 : 0) | (rnd() & 0xf0);
    for (let y = 0; y < 8; y++) { let b = 0; for (let k = 0; k < 4; k++) b = (b << 2) | pairs[y === 0 && k < pairs.length ? k : rnd() % pairs.length]; bitmap[i * 8 + y] = b; }
  }
  const body = Uint8Array.from({ length: 0x6000 }, rnd);
  body.set(bitmap, 0); body.set(color, 0x2567); body.set(screen, 0x3123);
  const file = join(work, 'picture.prg');
  writeFileSync(file, Buffer.concat([Buffer.from([0x00, 0x20]), body]));
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(statusBar(page)).toContainText('24 KB');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), box = page.getByRole('dialog', { name: 'Graphics view' });
  const colorAt = view.getByLabel('Colour RAM in memory'), screenAt = view.getByLabel('Screen matrix in memory'), note = view.locator('.gfxv-cmem-note');
  /** the picture as drawn */
  const drawn = () => view.locator('.gfxv-canvas canvas').evaluate(c => (c as HTMLCanvasElement).toDataURL());
  await view.getByRole('button', { name: 'Bitmaps' }).click();
  await view.getByLabel('Go to address, label or range').fill('$2000');
  await view.getByLabel('Go to address, label or range').press('Enter');
  await expect(view.getByRole('status')).toContainText('$2000–$3f3f (8000 bytes)');
  await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
  await view.getByLabel('Multicolor').check();
  const flat = await drawn();

  await test.step('nothing is taken from memory until Find: the fields are empty and the arrows wait for it', async () => {
    await expect(colorAt).toHaveValue('');
    await expect(screenAt).toHaveValue('');
    await expect(box.getByRole('button', { name: 'Next Colour RAM found' })).toBeDisabled();
    await expect(note).toHaveCount(0);
  });

  let found = '';
  await test.step('Find takes the likeliest of each: both found by their bytes, at the byte they start at', async () => {
    await box.getByRole('button', { name: 'Find the colours in memory' }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect(screenAt).toHaveValue('$5123');
    await expect(note).toContainText(/Colour RAM · 1 of \d+: found by its bytes, fit \d\d+ %/);
    await expect(note).toContainText(/Screen · 1 of \d+: found by its bytes, fit \d\d+ %/);
    await expect.poll(drawn).not.toBe(flat);
    found = await drawn();
    await page.screenshot({ path: join(repoDir, 'apps/desktop/test-results/gfx-colour-find.png') });
  });

  await test.step('an address typed, stepped with the arrow keys, and the places found stepped through', async () => {
    await screenAt.fill('$5124');
    await screenAt.press('Enter');
    await expect(note).toContainText(/Screen · \d+ found for the bitmap at \$2000/);
    await expect.poll(drawn).not.toBe(found);
    await screenAt.press('ArrowDown');
    await expect(screenAt).toHaveValue('$5123');
    await expect.poll(drawn).toBe(found);
    // a row of 40 with Shift
    await colorAt.press('Shift+ArrowUp');
    await expect(colorAt).toHaveValue('$458f');
    await colorAt.press('Shift+ArrowDown');
    await expect(colorAt).toHaveValue('$4567');
    // what is not an address is not taken
    await colorAt.fill('nowhere');
    await colorAt.press('Enter');
    await expect(colorAt).toHaveClass(/bad/);
    await colorAt.fill('$4567');
    await colorAt.press('Enter');
    // the last place found for the screen is the paint programs' right after the bitmap, whose bytes do not fit
    await box.getByRole('button', { name: 'Previous Screen found' }).click();
    await expect(screenAt).toHaveValue('$3f40');
    await expect(note).toContainText(/Screen · (\d+) of \1: right after the bitmap, where Koala Painter's files have it, fit 0 %, too little to say so/);
    await box.getByRole('button', { name: 'Next Screen found' }).click();
    await expect(screenAt).toHaveValue('$5123');
    await expect.poll(drawn).toBe(found);
  });

  await test.step('none taken draws the view\'s colours again; hires has no colour RAM', async () => {
    await box.getByRole('button', { name: 'No Colour RAM from memory' }).click();
    await box.getByRole('button', { name: 'No Screen from memory' }).click();
    await expect(colorAt).toHaveValue('');
    await expect.poll(drawn).toBe(flat);
    await view.getByLabel('Multicolor').uncheck();
    await expect(colorAt).toHaveCount(0);
    await expect(screenAt).toBeVisible();
    await view.getByLabel('Multicolor').check();
    await box.getByRole('button', { name: 'Find the colours in memory' }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect.poll(drawn).toBe(found);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('Save… writes the Koala Painter picture with them, Add to library takes them', async () => {
    await stubDialogs(app, { save: join(work, 'found.kla') });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: 'Koala Painter picture, multicolour, its colours from memory (.kla)' }).click();
    await expect(toast(page, `Saved ${join(work, 'found.kla')}`)).toBeVisible();
    const kla = readFileSync(join(work, 'found.kla'));
    expect(kla.length).toBe(10003);
    expect([...kla.subarray(2, 8002)]).toEqual([...bitmap]);
    expect([...kla.subarray(8002, 9002)]).toEqual([...screen]);
    // colour RAM's four bits: what was above them in the file is not colour
    expect([...kla.subarray(9002, 10002)]).toEqual([...color].map(v => v & 15));
    await view.getByRole('button', { name: 'Add to library' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add to library' });
    await expect(dialog.getByLabel('Screen matrix at')).toHaveValue('$5123');
    await expect(dialog.locator('.lib-add-found')).toHaveText('As the Graphics tab draws it, with its colours from memory: the screen at $5123, colour RAM at $4567.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('Show in the listing goes to the bytes; the fields are as they were when the tab is opened again', async () => {
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await box.getByRole('button', { name: 'Show the Colour RAM in the listing' }).click();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('$4567');
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect(screenAt).toHaveValue('$5123');
    await page.keyboard.press('Escape');
  });
});

test('Unmark in the Graphics tab makes the graphics in the selection data, in every view', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status'), unmark = view.getByRole('button', { name: 'Unmark', exact: true });
  const mode = (name: string) => view.getByRole('button', { name, exact: true });
  /** Ctrl+Z with the picture focused (not the Go field, which would undo its own text) */
  const undo = async () => { await view.focus(); await page.keyboard.press('Control+z'); };

  await test.step('characters: the whole charset becomes data, and Ctrl+Z takes it back', async () => {
    await mode('Characters').click();
    // the sprite at $2000, the fill after it, the charset at $3000 (2 KB)
    await go('$2040');
    await expect(sel).toContainText('· Fill');
    await expect(unmark).toBeDisabled();
    await expect(unmark).toHaveAttribute('title', /^Nothing in the selection is marked as graphics/);
    await go('$3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await expect(unmark).toBeEnabled();
    await expect(unmark).toHaveAttribute('title', /Charset charset_3000 \(\$3000–\$37ff\)/);
    await unmark.click();
    await expect(toast(page, '$3000–$37ff is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Data ($3000–$37ff)');
    await expect(unmark).toBeDisabled();
    await undo();
    await expect(sel).toContainText('· Charset charset_3000 ($3000–$37ff)');
  });

  await test.step('sprites: the sprite selected', async () => {
    await mode('Sprites').click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$203f (64 bytes) · Sprites spr_2000');
    await unmark.click();
    await expect(toast(page, '$2000–$203f is data now (was Sprite data)')).toBeVisible();
    await expect(sel).toContainText('· Data ($2000–$203f)');
    await undo();
    await expect(sel).toContainText('· Sprites spr_2000');
  });

  await test.step('bitmaps: the sprite and the charset in the 8000 bytes, the fill between them stays', async () => {
    await mode('Bitmaps').click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await unmark.click();
    await expect(toast(page, '2 stretches of graphics in $2000–$3f3f are data now (were Sprite data, Charset)')).toBeVisible();
    await expect(unmark).toBeDisabled();
    await mode('Characters').click();
    for (const [at, block] of [['$2000', 'Data ($2000–$203f)'], ['$2040', 'Fill ($2040–$2fff)'], ['$3000', 'Data ($3000–$37ff)']]) {
      await go(at);
      await expect(sel).toContainText(`· ${block}`);
    }
    await undo();
    await expect(sel).toContainText('· Charset charset_3000');
  });

  await test.step('screens: the screen cuts the charset, whose rest stays a charset', async () => {
    await mode('Screens').click();
    await go('$3000');
    await expect(sel).toContainText('$3000–$33e7 (1000 bytes) · Charset charset_3000');
    await unmark.click();
    await expect(toast(page, '$3000–$33e7 is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('· Data ($3000–$33e7)');
    await go('$33e8');
    await expect(sel).toContainText('· Charset charset_33e8 ($33e8–$37ff)');
    await undo();
  });

  await test.step('a font per row: the font of the row clicked', async () => {
    await mode('Font per row').click();
    await inViewBox(page, 'Graphics view', async () => {
      const first = view.getByLabel('Font of the first row');
      await first.fill('$3000');
      await first.press('Enter');
    });
    const picture = view.locator('.gfxv-canvas');
    const b = (await picture.boundingBox())!;
    await page.mouse.click(b.x + 100, b.y + 4);
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Charset charset_3000');
    await unmark.click();
    await expect(toast(page, '$3000–$37ff is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('· Data ($3000–$37ff)');
  });
});

test('edit build.bat in the source view: the export writes it, Restore generated takes it back', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
  const file = page.getByLabel('File', { exact: true });
  const note = page.locator('.source .tb-note');
  const editor = page.locator('.mon-host .view-lines');
  await expect(editor).toBeVisible();
  await expect(note).toContainText('read-only');

  await test.step('build.bat can be edited, and the edit is kept in the project', async () => {
    await file.selectOption('build.bat');
    await expect(note).toContainText('Editable');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('rem my own step');
    await expect(note).toContainText('Edited by you');
    await expect(page.getByRole('button', { name: 'Restore generated' })).toBeVisible();
  });

  await test.step('the export writes it; build.sh stays generated', async () => {
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Export…', exact: true }).click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/\r?\nrem my own step$/);
    expect(readFileSync(join(out, 'build.sh'), 'utf8')).toContain('# Build script generated by Mimir Studio');
    expect(readFileSync(join(out, 'raster-demo.mimir.json'), 'utf8')).toContain('rem my own step');
  });

  await test.step('the source stays read-only; Restore generated brings the generated script back', async () => {
    await file.selectOption('raster-demo.asm');
    await expect(note).toContainText('read-only');
    await file.selectOption('build.bat');
    await page.getByRole('button', { name: 'Restore generated' }).click();
    await expect(toast(page, 'build.bat is generated again from the toolchain settings')).toBeVisible();
    await expect(editor).not.toContainText('rem my own step');
    await expect(note).toContainText('Editable');
  });
});

test('build templates: Pack with Exomizer, a template of my own from the original build.bat, the export writes them', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
  const file = page.getByLabel('File', { exact: true });
  const template = page.getByLabel('Build template');
  const note = page.locator('.source .tb-note');
  const editor = page.locator('.mon-host .view-lines');
  await expect(editor).toBeVisible();
  await file.selectOption('build.bat');

  await test.step('Pack with Exomizer: build.bat packs out\\raster-demo.prg and starts the packed file', async () => {
    await template.selectOption({ label: 'Pack with Exomizer' });
    await expect(toast(page, 'build.bat and build.sh are made from the template "Pack with Exomizer"')).toBeVisible();
    await expect(note).toContainText('Made from the template “Pack with Exomizer”');
    await expect(editor).toContainText('"%EXOMIZER%" sfx sys -o out\\raster-demo-exo.prg out\\raster-demo.prg || exit /b 1');
    await expect(editor).toContainText('-autostart out\\raster-demo-exo.prg');
    await file.selectOption('build.sh');
    await expect(editor).toContainText('"$EXOMIZER" sfx sys -o out/raster-demo-exo.prg out/raster-demo.prg');
    await file.selectOption('build.bat');
  });

  const dialog = page.getByRole('dialog', { name: 'Build templates' });
  const tplEditor = dialog.locator('.tpl-editor .view-lines');
  await test.step('a new template starts as the original build.bat and build.sh, with placeholders', async () => {
    await page.getByRole('button', { name: 'Templates…' }).click();
    await expect(dialog.getByRole('tab', { name: /Pack with Exomizer/ })).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByRole('button', { name: 'In use in this project' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'New template' }).click();
    await expect(dialog.getByRole('tab', { name: 'My build' })).toHaveAttribute('aria-selected', 'true');
    await expect(tplEditor).toContainText('"%JAVA%" -jar "%KICKASS%" {source}.asm -odir {out} {kickArgs} || exit /b 1');
    await expect(tplEditor).toContainText('-moncommands {out}\\{labels}.vs {start}');
    await expect(tplEditor).not.toContainText('EXOMIZER');
  });

  await test.step('it is edited and renamed, and shows what it makes for this project', async () => {
    await tplEditor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('copy {out}\\{name}.prg D:\\c64\\');
    await page.keyboard.press('Enter');
    await dialog.getByLabel('Name').fill('Copy to D');
    await dialog.getByLabel('Name').press('Enter');
    await expect(dialog.getByRole('tab', { name: 'Copy to D' })).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('button', { name: 'Filled in for raster-demo' }).click();
    await expect(tplEditor).toContainText('copy out\\raster-demo.prg D:\\c64\\');
    await expect(tplEditor).toContainText('"%JAVA%" -jar "%KICKASS%" raster-demo.asm -odir out');
    await dialog.getByRole('button', { name: 'Use in this project' }).click();
    await expect(toast(page, 'build.bat and build.sh are made from the template "Copy to D"')).toBeVisible();
    await expect(dialog.getByRole('tab', { name: /Copy to D/ })).toContainText('in use');
    await dialog.locator('.modal-foot').getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(template).toHaveValue('user:Copy to D');
    await expect(editor).toContainText('copy out\\raster-demo.prg D:\\c64\\');
  });

  await test.step('a change to the template in use: the project follows it when the editor closes', async () => {
    await page.getByRole('button', { name: 'Templates…' }).click();
    await expect(dialog.getByRole('tab', { name: /Copy to D/ })).toHaveAttribute('aria-selected', 'true');
    await tplEditor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('rem {name} copied');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('button', { name: 'Update this project’s copy' })).toBeEnabled();
    // the × in the dialog's head closes it as Close does
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(toast(page, 'build.bat and build.sh follow your changes to the template "Copy to D"')).toBeVisible();
    await expect(editor).toContainText('rem raster-demo copied');
  });

  await test.step('the export writes the template\'s scripts, and the project file keeps it', async () => {
    const out = join(work, 'export-template');
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Export…', exact: true }).click();
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readFileSync(join(out, 'build.bat'), 'utf8')).toMatch(/copy out\\raster-demo\.prg D:\\c64\\\r?\nrem raster-demo copied/);
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('made from the build template "Copy to D"');
    expect(JSON.parse(readFileSync(join(out, 'raster-demo.mimir.json'), 'utf8')).buildTemplate).toMatchObject({ name: 'Copy to D', assembler: 'kick' });
  });

  await test.step('Generated again: the scripts follow the settings', async () => {
    await template.selectOption({ label: 'Generated (the settings)' });
    await expect(toast(page, 'build.bat and build.sh are generated from the toolchain settings again')).toBeVisible();
    await expect(editor).not.toContainText('copied');
    await expect(note).toContainText('Editable');
    // the template stays in the library for every project
    await expect(template.locator('option', { hasText: 'Copy to D' })).toHaveCount(1);
  });
});

test('pack with Brokkr: checked in an emulated C64, effort max on threads, and crunched data', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const view = page.locator('.pack-view');
  const cmd = view.getByLabel('Brokkr command');
  const card = view.getByRole('status', { name: 'Packed file' });
  const packedSize = async () => Number(/packed to (\d+)/.exec(await card.innerText())?.[1]);

  await test.step('Brokkr packs by default: the view shows its command, Pack builds, packs and checks it', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
    // the view's sections are closed when the app starts
    for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
    await expect(view.getByRole('tab', { name: 'Brokkr' })).toHaveAttribute('aria-selected', 'true');
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-brokkr.prg', { timeout: 90_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('Decruncher');
    await expect(toast(page, /^Packed \d+ bytes into raster-demo-brokkr\.prg \(\d+ bytes\), decrunch verified/)).toBeVisible();
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText('> brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(page.locator('.build-log')).toContainText('checked in an emulated C64');
  });

  await test.step('only the settings that take effect are shown: no $01 with RUN, the border flash on or off', async () => {
    const flash = view.getByLabel('Flash the border while decrunching');
    await expect(view.getByLabel('More options')).toHaveCount(0);
    await expect(view.getByLabel('Load address')).toHaveCount(0);
    await view.getByLabel('Start', { exact: true }).selectOption('basic');
    await expect(view.getByLabel('$01 after')).toHaveCount(0);
    await flash.uncheck();
    await expect(cmd).toHaveText('brokkr sfx --start basic --no-effect -o raster-demo-brokkr.prg raster-demo.prg');
    await flash.check();
    await view.getByLabel('Start', { exact: true }).selectOption('sys');
    await expect(view.getByLabel('$01 after')).toBeVisible();
    await expect(cmd).toHaveText('brokkr sfx --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(card).not.toContainText('Out of date');
  });

  await test.step('effort max searches on threads and gives no larger file', async () => {
    const normal = await packedSize();
    await view.getByLabel('Effort').selectOption('max');
    await expect(cmd).toHaveText('brokkr sfx --start sys --effort max -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    // while it packs: the steps and the time in a card, the button says so, and the Pack view's button spins
    const progress = view.getByRole('status', { name: 'Packing' });
    await expect(progress).toBeVisible();
    await expect(progress).toContainText('Build and verify the program');
    await expect(progress).toContainText('Crunch and check with Brokkr');
    await expect(progress).toContainText("Exomizer's format, effort Max, on threads; then the file runs in Brokkr's emulated C64");
    await expect(view.getByRole('button', { name: 'Packing…' })).toBeDisabled();
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Pack' })).toHaveAttribute('aria-busy', 'true');
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(progress).toHaveCount(0);
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Pack' })).not.toHaveAttribute('aria-busy');
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64");
    expect(await packedSize()).toBeLessThanOrEqual(normal);
  });

  await test.step('crunched data with its decruncher, a PRG and source, which decrunches it in an emulated C64', async () => {
    await view.getByLabel('Effort').selectOption('normal');
    await view.getByRole('tab', { name: 'Crunched data' }).click();
    await openSection(page, 'Crunched data');
    const decruncher = ['brokkr decruncher -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher -o raster-demo-brokkr-decrunch.prg'];
    await expect(cmd).toHaveText(['brokkr mem -o raster-demo-brokkr.prg raster-demo.prg', ...decruncher].join('\n'));
    // no start and nothing after decrunching: your own code decrunches it
    await expect(view.getByLabel('Start', { exact: true })).toHaveCount(0);
    await expect(view.getByLabel('Flash the border while decrunching')).toHaveCount(0);
    await expect(view.getByLabel(/Write the decruncher too/)).toBeChecked();
    // where the decruncher written goes: its own defaults, or as set
    const section = await openSection(page, "Decruncher's memory");
    const line = (id: string) => section.locator(`#${id} ~ small`);
    await expect(line('pack-dec-at')).toHaveText(/^Takes \d+ bytes: \$c000–\$c[0-9a-f]{3} in the PRG; the source goes where you #import it\.$/);
    await expect(line('pack-tables-at')).toHaveText('Takes 156 bytes: $0334–$03cf.');
    await expect(line('pack-zp')).toHaveText('Takes 9 bytes: $f7–$ff.');
    await expect(view.getByLabel('Keep free', { exact: true })).toHaveCount(0);
    await view.getByLabel('No literal sequences (-T 5)').check();
    await expect(cmd).toHaveText(['brokkr mem -T 5 -o raster-demo-brokkr.prg raster-demo.prg', ...decruncher.map(c => c.replace(' -o', ' --no-literal-sequences -o'))].join('\n'));
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText("Decrunched by raster-demo-brokkr-decrunch.prg in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes", { timeout: 90_000 });
    const written = card.getByRole('list', { name: 'Files written' });
    await expect(written.getByRole('listitem')).toHaveCount(3);
    await expect(written).toContainText(/raster-demo-brokkr-decrunch\.prg.*the decruncher at \$c000–\$c[0-9a-f]{3}: set stream \(\$c[0-9a-f]{3}\) to the address after a file's last byte, then jsr \$c000/);
    await expect(written).toContainText('the decruncher as Kick Assembler source, to #import (it goes where it is imported)');
    // without it, Brokkr decrunches the stream again
    await view.getByLabel(/Write the decruncher too/).uncheck();
    await expect(cmd).toHaveText('brokkr mem -T 5 -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(page.getByRole('region', { name: "Decruncher's memory", exact: true })).toHaveCount(0);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText(/Brokkr decrunched the stream again: the same 12287 bytes\. In place it loads at \$0[0-9a-f]{3} or lower\./, { timeout: 90_000 });
    await view.getByLabel(/Write the decruncher too/).check();
  });

  await test.step('a file for each block, with one decruncher for all, and each file saved on its own', async () => {
    const ranges = view.getByRole('list', { name: 'Ranges to pack' });
    await view.getByRole('tab', { name: 'Chosen blocks' }).click();
    await goTo(page, '$0900-$0fff');
    await view.getByRole('button', { name: /^Selection \$0900–\$0fff$/ }).click();
    await goTo(page, '$2000-$27ff');
    await view.getByRole('button', { name: /^Selection \$2000–\$27ff$/ }).click();
    await expect(ranges).toHaveText('$0900–$0fff$2000–$27ff');
    const split = view.getByLabel(/A file for each block/);
    await expect(view.getByText('— 2 files, one decruncher for all, instead of one')).toBeVisible();
    await split.check();
    await expect(cmd).toHaveText([
      'brokkr mem -T 5 -o raster-demo-brokkr-0900.prg raster-demo.prg,$0900,255,1792', 'brokkr mem -T 5 -o raster-demo-brokkr-2000.prg raster-demo.prg,$2000,6143,2048',
      'brokkr decruncher --no-literal-sequences -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher --no-literal-sequences -o raster-demo-brokkr-decrunch.prg',
    ].join('\n'));
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('each of the 2 files gives the same bytes', { timeout: 90_000 });
    await expect(card.locator('.pack-result-head')).toHaveText('2 crunched files');
    await expect(toast(page, /^Packed 3840 bytes into 2 files \(\d+ bytes\) with the decruncher, decrunch verified$/)).toBeVisible();
    const written = card.getByRole('list', { name: 'Files written' });
    await expect(written.getByRole('listitem')).toHaveCount(4);
    await expect(written).toContainText(/raster-demo-brokkr-2000\.prg.*\$2000–\$27ff, loaded at \$[0-9a-f]{4}–\$[0-9a-f]{4}: stream \$[0-9a-f]{4}/);
    await expect(card.getByRole('button', { name: 'Save as…', exact: true })).toHaveCount(0);
    const out = join(work, 'level2.prg');
    await stubDialogs(app, { save: out });
    await card.getByRole('button', { name: 'Save raster-demo-brokkr-2000.prg as…' }).click();
    await expect(toast(page, `Saved ${out}`)).toBeVisible();
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save raster-demo-brokkr-2000.prg', defaultPath: expect.stringMatching(/raster-demo-brokkr-2000\.prg$/) });
    expect(readFileSync(out).length).toBeGreaterThan(2);
    await split.uncheck();
    await view.getByRole('tab', { name: 'Whole build' }).click();
  });

  await test.step("Brokkr's own format: a self-extracting file with its probabilities, checked the same way", async () => {
    await view.getByLabel('Format').selectOption('brokkr');
    // decrunched backward by Brokkr's own decruncher: no forward, no literal sequences to leave out
    await expect(view.getByLabel(/Crunch forward/)).toHaveCount(0);
    await expect(view.getByLabel(/No literal sequences/)).toHaveCount(0);
    await expect(cmd).toHaveText(['brokkr mem --format brokkr -o raster-demo-brokkr.prg raster-demo.prg',
      'brokkr decruncher --format brokkr -o raster-demo-brokkr-decrunch.asm', 'brokkr decruncher --format brokkr -o raster-demo-brokkr-decrunch.prg'].join('\n'));
    await view.getByRole('tab', { name: 'Self-extracting' }).click();
    // the -T 5 ticked for crunched data takes no effect in a self-extracting file
    await expect(cmd).toHaveText('brokkr sfx --format brokkr --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view).toContainText('decrunching takes about 9 times as long');
    await expect(view.getByLabel('Flash the border while decrunching')).toBeChecked();
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('Probabilities');
  });

  await test.step("Brokkr's fast format: whole bytes, the decruncher in the stack page, checked the same way", async () => {
    await view.getByLabel('Format').selectOption('fast');
    await expect(cmd).toHaveText('brokkr sfx --format fast --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await expect(view).toContainText('decrunched about twice as fast, without a border flash');
    await expect(view.getByLabel('Flash the border while decrunching')).toHaveCount(0);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64: $0801–$37ff has the same 12287 bytes, and it starts at $0810");
    await expect(card).toContainText('$0100–$01d2');
  });

  await test.step('format auto: a file in each format, the smallest of those that decrunch within the time set', async () => {
    await view.getByLabel('Format').selectOption('auto');
    await expect(view).toContainText('Packs in all three formats and keeps the smallest file');
    await expect(cmd).toHaveText('brokkr sfx --format auto --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    const time = view.getByLabel('At most, seconds to decrunch');
    await time.fill('0');
    await expect(view).toContainText('A time in seconds, above 0 and at most 3600.');
    await time.fill('2');
    await time.press('Enter');
    await expect(cmd).toHaveText('brokkr sfx --format auto --max-seconds 2 --start sys -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    const tried = card.getByRole('list', { name: 'What auto tried' });
    await expect(tried.getByRole('listitem')).toHaveCount(3, { timeout: 120_000 });
    await expect(tried).toContainText(/Exomizer's format: \d+ bytes, \d+\.\d s to decrunch/);
    await expect(tried.locator('li.on')).toHaveText(/\(taken\)$/);
    // crunched data takes one format: Exomizer's, as auto is not one
    await view.getByRole('tab', { name: 'Crunched data' }).click();
    await expect(view.getByLabel('Format')).toHaveValue('exomizer');
    await expect(view.locator('#pack-format option[value="auto"]')).toHaveCount(0);
    await view.getByRole('tab', { name: 'Self-extracting' }).click();
    await view.getByLabel('Format').selectOption('fast');
  });

  await test.step('no folder for the packed file in the Pack view: Save as… on the result puts it elsewhere', async () => {
    await expect(view.getByLabel('Folder', { exact: true })).toHaveCount(0);
    await expect(view.getByRole('button', { name: 'Choose…' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Save as…' })).toBeVisible();
  });

  await test.step("the decruncher's memory: places that suit it or one's own, the bytes each takes and where it ends", async () => {
    await view.getByLabel('Format').selectOption('exomizer');
    const section = await openSection(page, "Decruncher's memory");
    const line = (id: string) => section.locator(`#${id} ~ small`);
    const dec = view.getByLabel('Decruncher at', { exact: true });
    await expect(line('pack-dec-at')).toHaveText('Takes 201 to 229 bytes, where Brokkr finds room.');
    await dec.selectOption({ label: '$0334: tape buffer' });
    await expect(line('pack-dec-at')).toHaveText('It takes up to 229 bytes, and the tape buffer has 204.');
    await dec.selectOption({ label: '$c000: free RAM' });
    await expect(line('pack-dec-at')).toHaveText('Takes 201 to 229 bytes: $c000–$c0e4 at most.');
    const tables = view.getByLabel('Tables at', { exact: true });
    await tables.selectOption({ label: 'An address of your own…' });
    await expect(line('pack-tables-at')).toHaveText('Type the address below.');
    await view.getByLabel('Tables address', { exact: true }).fill('$c080');
    await view.getByLabel('Tables address', { exact: true }).press('Enter');
    await expect(line('pack-tables-at')).toHaveText('It overlaps the decruncher ($c000–$c0e4).');
    await view.getByLabel('Tables address', { exact: true }).fill('$c400');
    await view.getByLabel('Tables address', { exact: true }).press('Enter');
    await expect(line('pack-tables-at')).toHaveText('Takes 156 bytes: $c400–$c49b.');
    await view.getByLabel('Zero page at', { exact: true }).selectOption({ label: '$22: BASIC temp pointers' });
    await expect(line('pack-zp')).toHaveText('Takes 9 bytes: $22–$2a.');
    const keep = view.getByLabel('Keep free', { exact: true });
    await keep.fill('$d000-$c000');
    await expect(view).toContainText('the last address comes before the first');
    await keep.fill('$0334-$03ff');
    await keep.press('Enter');
    await expect(section).toContainText('Keeps 204 bytes free');
    await expect(cmd).toHaveText('brokkr sfx --start sys --zp $22 --at $c000 --table $c400 --keep $0334-$03ff -o raster-demo-brokkr.prg raster-demo.prg');
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).not.toContainText('Out of date', { timeout: 120_000 });
    await expect(card).toContainText("Decrunched in Brokkr's emulated C64");
    await expect(card).toContainText('$c000–$c0c8');
    await expect(card).toContainText('$c400–$c49b');
  });
});

test('pack with Exomizer: the whole build or chosen blocks, checked with desfx, saved with a dialog', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  const view = page.locator('.pack-view');
  const cmd = view.getByLabel('Exomizer command');
  const card = view.getByRole('status', { name: 'Packed file' });

  await test.step('Settings points at an Exomizer (the installed app at its own)', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Packers & editor' }).click();
    const installed = process.env.MIMIR_E2E_EXE;
    if (installed) await expect(page.locator('#set-exomizerPath')).toHaveValue(join(dirname(installed), 'resources', 'exomizer', 'exomizer.exe'));
    else await expect(page.locator('#set-exomizerPath')).toHaveValue(/exomizer(\.exe)?$/i);
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('the whole build: the Pack view shows the command, Pack builds, packs and checks it', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
    for (const name of ['What to pack', 'Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
    await view.getByRole('tab', { name: 'Exomizer' }).click();
    await expect(cmd).toHaveText(/^exomizer(\.exe)? sfx sys -o raster-demo-exo\.prg raster-demo\.prg$/);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('raster-demo-exo.prg', { timeout: 90_000 });
    await expect(card).toContainText(/Decrunched by desfx: \$0801–\$[0-9a-f]{4} has the same \d+ bytes, and it starts at \$0810/);
    await expect(card).toContainText('Decrunched data');
    await expect(toast(page, /^Packed \d+ bytes into raster-demo-exo\.prg \(\d+ bytes\), decrunch verified/)).toBeVisible();
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(page.locator('.build-log')).toContainText(/> "?[^\n]*exomizer(\.exe)?"? sfx sys -o raster-demo-exo\.prg raster-demo\.prg/i);
  });

  await test.step('Save as… writes the packed PRG', async () => {
    const saved = join(work, 'release.prg');
    await stubDialogs(app, { save: saved });
    await card.getByRole('button', { name: 'Save as…' }).click();
    await expect(toast(page, `Saved ${saved}`)).toBeVisible();
    const b = readFileSync(saved);
    expect([b[0], b[1]]).toEqual([0x01, 0x08]);
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save the packed file', defaultPath: expect.stringMatching(/raster-demo-exo\.prg$/) });
  });

  await test.step('chosen blocks: from the listing, a selection and ticks, jumping to the code, packed again', async () => {
    const ranges = view.getByRole('list', { name: 'Ranges to pack' });
    await view.getByRole('tab', { name: 'Chosen blocks' }).click();
    await expect(view).toContainText('Nothing chosen yet');
    await expect(view.getByRole('button', { name: 'Pack', exact: true })).toBeDisabled();
    await expect(card).toContainText('Out of date');
    // the code block at $0810 from the listing's menu
    await headerRow(page, '0810').click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'Pack block with Exomizer');
    await expect(toast(page, /is packed with the chosen blocks/)).toBeVisible();
    await expect(ranges).toHaveText('$0810–$0865');
    // without the BASIC line there is no SYS to start from
    await expect(view.getByText(/The chosen blocks leave out the BASIC line/)).toBeVisible();
    // the rest of the program as a selection in the listing
    await goTo(page, '$0810-$37ff');
    await view.getByRole('button', { name: /^Selection \$0810–\$37ff$/ }).click();
    await expect(ranges).toHaveText('$0810–$37ff');
    // a block unticked and ticked again
    await view.getByRole('checkbox', { name: 'Pack $0810-$0865' }).uncheck();
    await expect(ranges).toHaveText('$0866–$37ff');
    await view.getByRole('checkbox', { name: 'Pack $0810-$0865' }).check();
    await expect(ranges).toHaveText('$0810–$37ff');
    await view.getByLabel('Start', { exact: true }).selectOption('jmp');
    await expect(view.getByLabel('Jump to')).toHaveValue('$0810');
    await view.getByLabel('Decrunch effect').selectOption('none');
    await expect(cmd).toHaveText(/ sfx \$0810 -n -o raster-demo-exo\.prg raster-demo\.prg,\$0810,15,12272$/);
    await view.getByRole('button', { name: 'Pack', exact: true }).click();
    await expect(card).toContainText('Decrunched by desfx: $0810–$37ff has the same 12272 bytes, and it starts at $0810', { timeout: 90_000 });
    await expect(card).not.toContainText('Out of date');
  });

  await test.step('the pack settings are undoable and kept in the project', async () => {
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expect(cmd).toHaveText(/ sfx \$0810 -o /);
    // without a project, a copy of the project file (Save makes a project of the work)
    const out = join(work, 'packed.mimir.json');
    await stubDialogs(app, { save: out });
    await page.getByRole('button', { name: 'No project' }).click();
    await page.getByRole('menuitem', { name: 'Save a copy of the project file…' }).click();
    await expect(toast(page, `A copy of the project saved to ${out}`)).toBeVisible();
    expect(JSON.parse(readFileSync(out, 'utf8')).pack).toMatchObject({ mode: 'sfx', start: 'jmp', jmp: 0x0810, effect: 'default' });
  });
});

test('comment a zero-page variable on its .label line, with the keys, the menu and the inspector', async ({ page }) => {
  await waitForListing(page);
  const zpRow = () => listing(page).locator('.row', { hasText: '.label ptr_fb = $fb' });
  const editor = page.locator('.edit-pop');
  const insp = page.getByRole('region', { name: 'Zero-page variable' });
  const rowsAbove = async () => {
    const all = (await listingRows(page)).map(r => r.text.trim());
    const i = all.findIndex(t => t.startsWith('.label ptr_fb = $fb'));
    return { line: all[i], above: all.slice(Math.max(0, i - 3), i) };
  };

  await test.step('; comments the end of the .label line', async () => {
    await goTo(page, '$0801');
    await zpRow().click();
    await expect(insp).toBeVisible();
    await expect(insp).toContainText('$fb');
    await page.keyboard.press(';');
    await expect(editor).toHaveClass(/zp/);
    await expect(editor.locator('label')).toContainText('Comment at $fb');
    await editor.locator('input').fill('screen pointer');
    await editor.locator('input').press('Enter');
    await expect(zpRow().locator('.cmt.user')).toHaveText('// screen pointer');
  });

  await test.step('/ adds a comment line above it, and the inspector shows both', async () => {
    await zpRow().click();
    await page.keyboard.press('/');
    await expect(editor.locator('label')).toContainText('Comment line above $fb');
    await editor.locator('input').fill('set by the raster irq');
    await editor.locator('input').press('Enter');
    await expect.poll(async () => (await rowsAbove()).above.at(-1)).toBe('// set by the raster irq');
    await zpRow().click();
    await expect(insp.getByLabel('Comment above the .label line')).toHaveValue('set by the raster irq');
    await expect(insp.getByLabel('Comment at the end of the .label line')).toHaveValue('screen pointer');
  });

  await test.step('the inspector edits them like a block comment', async () => {
    await insp.getByLabel('Comment above the .label line').fill('set by the raster irq\nread by the scroller');
    await insp.getByLabel('Comment at the end of the .label line').click();
    await expect.poll(async () => (await rowsAbove()).above.slice(-2)).toEqual(['// set by the raster irq', '// read by the scroller']);
    await insp.getByLabel('Comment at the end of the .label line').fill('points at the screen');
    await insp.getByLabel('Comment at the end of the .label line').press('Enter');
    await expect(zpRow().locator('.cmt.user')).toHaveText('// points at the screen');
  });

  await test.step('the menu on the .label line edits the comment block, and the export verifies', async () => {
    await zpRow().click({ button: 'right' });
    await fromSubmenu(page, 'Comment above the .label line', 'Comment block…');
    await expect(editor.locator('label')).toContainText('Comment block above $fb');
    await expect(editor.locator('textarea')).toHaveValue('set by the raster irq\nread by the scroller');
    await editor.locator('textarea').press('Escape');
    await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
    // the source opens at the listing's cursor: the file's head (its .label lines) is at the top
    await page.locator('.mon-host .view-lines').click();
    await page.keyboard.press('Control+Home');
    await expect(page.locator('.mon-host .view-lines')).toContainText('.label ptr_fb = $fb');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Ctrl+Z takes the comments back one by one', async () => {
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expect(zpRow().locator('.cmt.user')).toHaveText('// screen pointer');
  });
});

test('Ctrl+C copies the selected lines of the listing as source, and the line at the cursor without one', async ({ app, page }) => {
  await waitForListing(page);
  const clipboard = async () => (await app.evaluate(({ clipboard: c }) => c.readText())).replace(/\r\n/g, '\n');
  // fx_091e is a jump-table routine: lda SID_OSC3 / and #$0f / sta COLOR_RAM+24*40+39 / rts
  await goTo(page, 'fx_091e');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
  await expect(statusBar(page)).toContainText('sel $091e–$0926 (9 B)');
  await page.keyboard.press('Control+c');
  // the whole block is selected, so its header comes along
  await expect(toast(page, 'Copied 6 lines to the clipboard')).toBeVisible();
  const lines = (await clipboard()).split('\n');
  expect(lines).toHaveLength(6);
  expect(lines[0]).toMatch(/^\/\/ ---- Code · fx_091e · \$091e-\$0926 \(9 bytes\) -+$/);
  expect(lines[1]).toBe('fx_091e:');
  expect(lines[2]).toMatch(/^ {8}lda SID_OSC3 +\/\/ Voice 3 oscillator output/);
  expect(lines[3]).toBe('        and #$0f');
  expect(lines[4]).toMatch(/^ {8}sta COLOR_RAM\+24\*40\+39\b/);
  expect(lines[5]).toBe('        rts');

  // the context menu inside the selection offers the same
  await listing(page).locator('.row', { has: page.locator('.adr', { hasText: /^0921$/ }) }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Copy 6 selected lines/ }).click();
  await expect(toast(page, 'Copied 6 lines to the clipboard')).toHaveCount(2);

  // without a selection, the line at the cursor
  await goTo(page, '$0923');
  await page.keyboard.press('Control+c');
  await expect(toast(page, 'Copied to clipboard')).toBeVisible();
  expect(await clipboard()).toMatch(/^sta COLOR_RAM\+24\*40\+39\b/);
});

test('Ctrl over a line peeks at its block the other way: code as bytes and text, data as code', async ({ page }) => {
  await waitForListing(page);
  const peek = page.locator('.peek');
  const row = (adr: string) => listing(page).locator('.row', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) }).last();
  const hover = async (r: Locator) => { const b = (await r.locator('.src').boundingBox())!; await page.mouse.move(b.x + 60, b.y + b.height / 2); return b; };

  await test.step('code: its bytes from the line on, with them as PETSCII and as screen codes', async () => {
    // fx_091e: lda SID_OSC3 / and #$0f / sta COLOR_RAM+24*40+39 / rts
    await goTo(page, 'fx_091e');
    const at = await hover(row('091e'));
    await page.keyboard.down('Control');
    await expect(peek).toBeVisible();
    await expect(peek).toContainText('as bytes and text');
    await expect(peek.locator('.peek-head')).toContainText('fx_091e · $091e–$0926');
    await expect(peek.locator('.p-hex').nth(1)).toHaveText('ad 1b d4 29 0f 8d e7 db');
    await expect(peek.locator('.p-hex').nth(2)).toHaveText('60');
    // the line's bytes are marked; the box is beside the line, from its top, right of the pointer and of the code of
    // the lines it lies over, so that code stays in sight
    await expect(peek.locator('.p-hex .on')).toHaveText(['ad', ' 1b', ' d4']);
    const box = (await peek.boundingBox())!;
    expect(Math.abs(box.y - at.y)).toBeLessThanOrEqual(1);
    expect(box.x).toBeGreaterThan(at.x + 60);
    for (const adr of ['091e', '0921', '0923', '0926']) {
      const cp = (await row(adr).locator('.src > .cp').boundingBox())!;
      expect(box.x, `the code of ${adr}`).toBeGreaterThanOrEqual(cp.x + cp.width);
    }
    // with Ctrl held it follows the pointer onto the lines under it, and on its way right into the box it stays
    const adr = (await row('0921').locator('.adr').boundingBox())!;
    await page.mouse.move(adr.x + adr.width / 2, adr.y + adr.height / 2);
    await expect(peek.locator('.p-hex').nth(1)).toHaveText('29 0f 8d e7 db 60');
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
  });

  await test.step('with Ctrl held the mouse wheel scrolls the listing, not the box and not the window, and the box follows the line under the pointer', async () => {
    const before = peek.locator('.peek-more.before'), head = peek.locator('.peek-head');
    const view = async () => page.evaluate(() => ({ top: document.querySelector('.listing')!.scrollTop, zoom: window.devicePixelRatio }));
    const near = (top: number) => async () => Math.abs((await view()).top - top) <= 1;
    // code as bytes: from $0921, three bytes of the block above it; under the block's end the next block
    await hover(row('0921'));
    await page.keyboard.down('Control');
    await expect(peek.locator('.p-hex').nth(1)).toHaveText('29 0f 8d e7 db 60');
    await expect(before).toHaveText('… 3 bytes before, from $091e');
    await expect(peek.locator('.peek-blk').first()).toContainText('$0927–');
    const was = await view();
    // down by a line: the listing scrolls by the wheel's pixels as it does without Ctrl, the window keeps its zoom, and
    // the box is for the line that came under the pointer
    const dy = (await row('0923').boundingBox())!.y - (await row('0921').boundingBox())!.y;
    await page.mouse.wheel(0, dy);
    await expect.poll(near(was.top + dy)).toBe(true);
    await expect(peek.locator('.p-hex').nth(1)).toHaveText('8d e7 db 60');
    await expect(before).toHaveText('… 5 bytes before, from $091e');
    expect((await view()).zoom).toBe(was.zoom);
    // and back up
    await page.mouse.wheel(0, -dy);
    await expect.poll(near(was.top)).toBe(true);
    await expect(peek.locator('.p-hex').nth(1)).toHaveText('29 0f 8d e7 db 60');

    // in the box the wheel scrolls the listing too, and the box stays; a click in it goes there in the listing (here
    // the next block's first byte), and Alt+Left comes back
    await page.waitForTimeout(400);
    const far = peek.locator('.peek-blk ~ .peek-row .p-hex [data-a]').first();
    const a = Number(await far.getAttribute('data-a')), at = `$${a.toString(16).padStart(4, '0')}`;
    expect(a).toBe(0x0927);
    const b = (await far.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.wheel(0, 100);
    await expect.poll(near(was.top + 100)).toBe(true);
    await expect(head).toContainText('fx_091e');
    await expect(far).toHaveAttribute('data-a', String(0x0927));
    await page.mouse.wheel(0, -100);
    await expect.poll(near(was.top)).toBe(true);
    await page.mouse.down();
    await page.mouse.up();
    await expect(statusBar(page)).toContainText(`sel ${at}–${at} (1 B)`);
    await expect(peek).toBeVisible();
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(statusBar(page)).toContainText('$091e');
  });

  await test.step('a click in the box into a folded block unfolds it', async () => {
    await goTo(page, '$0985');
    await page.keyboard.press('f');
    await expect(listing(page).locator('.row:not(.hdr)', { has: page.locator('.adr', { hasText: /^0985$/ }) })).toHaveCount(0);
    const h = (await headerRow(page, '0985').boundingBox())!;
    await page.mouse.move(h.x + 200, h.y + h.height / 2);
    await page.keyboard.down('Control');
    await expect(peek).toContainText('as code');
    await page.waitForTimeout(400);
    const ora = peek.locator('.peek-row[data-a="2438"]'); // $0986: ora $0c
    const b = (await ora.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(statusBar(page)).toContainText('sel $0986–$0986 (1 B)');
    await expect(listing(page).locator('.row:not(.hdr)', { has: page.locator('.adr', { hasText: /^0985$/ }) })).not.toHaveCount(0);
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
    await goTo(page, 'fx_091e');
  });

  await test.step('in the box a click picks a byte (or a character) in the listing, and Shift+click picks up to another', async () => {
    await hover(row('091e'));
    await page.keyboard.down('Control');
    await expect(peek).toBeVisible();
    // the pointer rests on the line a moment: then the box stays when it goes into it
    await page.waitForTimeout(400);
    const press = async (target: Locator) => { const b = (await target.boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await page.mouse.down(); await page.mouse.up(); };
    const sta = peek.locator('.p-hex [data-a="2339"]'); // $0923, the 8d of sta
    await press(sta);
    await expect(statusBar(page)).toContainText('sel $0923–$0923 (1 B)');
    await expect(statusBar(page)).toContainText('$0923');
    await expect(sta).toHaveClass(/\bpicked\b/);
    await expect(peek.locator('.peek-head')).toContainText('fx_091e');
    await page.keyboard.down('Shift');
    await press(peek.locator('.p-txt [data-a="2342"]').first()); // $0926, the rts, in the PETSCII column
    await page.keyboard.up('Shift');
    await expect(statusBar(page)).toContainText('sel $0923–$0926 (4 B)');
    await expect(peek).toBeVisible();
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
  });

  await test.step('data shown as code in the box: a click on an instruction picks its first byte, and C makes code from there', async () => {
    await goTo(page, '$0985');
    await hover(row('0985'));
    await page.keyboard.down('Control');
    await expect(peek).toContainText('as code');
    await page.waitForTimeout(400);
    const ora = peek.locator('.peek-row[data-a="2438"]'); // $0986: ora $0c
    const b = (await ora.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(statusBar(page)).toContainText('sel $0986–$0986 (1 B)');
    await page.keyboard.up('Control');
    await page.keyboard.press('c');
    await expect(toast(page, '$0986–$09b4 marked as Code')).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(listing(page).locator('.row.hdr', { hasText: '$0985-$09b4 (48 bytes)' })).toHaveCount(1);
  });

  await test.step('data: as code, from the block\'s start, with each instruction\'s bytes as PETSCII and as screen codes', async () => {
    // "HELLO FROM THE MIMIR STUDIO DEMO!" in screen codes: H ($08) is php, E L ($05 $0c) ora $0c
    await goTo(page, '$0985');
    await hover(row('0985'));
    await page.keyboard.down('Control');
    await expect(peek).toContainText('as code');
    await expect(peek.locator('.peek-row.cols')).toHaveText(/bytes\s*PETSCII\s*screen\s*code/);
    const first = peek.locator('.peek-row[data-a]').first(), second = peek.locator('.peek-row[data-a]').nth(1);
    await expect(first.locator('.p-adr')).toHaveText('0985');
    await expect(first.locator('.p-src')).toHaveText('php');
    await expect(second.locator('.p-src')).toHaveText('ora $0c');
    // the text the bytes are: as screen codes the H and the EL, as PETSCII control codes
    await expect(first.locator('.p-txt').nth(1)).toHaveText('H');
    await expect(second.locator('.p-txt').nth(1)).toHaveText('EL');
    await expect(second.locator('.p-txt').nth(0)).toHaveText('..');
    await expect(first).toHaveClass(/\bon\b/);
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
  });

  await test.step('data: as code from the byte the pointer is on, so code that starts in the middle of a line shows', async () => {
    // colors_0939: .byte $06, $0e, $03, $01, $03, $0e, $06, $00; from the $01 ($093c): ora ($03,x) / asl $0006
    await goTo(page, '$0939');
    const cells = row('0939').locator('.cell');
    const on = async (t: Locator, steps = 1) => { const b = (await t.boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps }); };
    await expect(cells).toHaveCount(8);
    await on(cells.nth(3));
    await page.keyboard.down('Control');
    await expect(peek).toContainText('as code');
    const first = peek.locator('.peek-row[data-a]').first();
    await expect(first.locator('.p-adr')).toHaveText('093c');
    await expect(first.locator('.p-src')).toHaveText('ora ($03,x)');
    await expect(peek.locator('.peek-row[data-a]').nth(1).locator('.p-src')).toHaveText('asl $0006');
    await expect(peek.locator('.peek-more.before')).toHaveText('… 3 bytes before, from $0939');
    // another byte of the line, once the pointer rests on it
    await on(cells.nth(6));
    await expect(first.locator('.p-adr')).toHaveText('093f');
    // passing the bytes after it, the code stays
    const src = (await row('0939').locator('.src').boundingBox())!;
    await page.mouse.move(src.x + src.width - 4, src.y + src.height / 2, { steps: 8 });
    await page.waitForTimeout(400);
    await expect(first.locator('.p-adr')).toHaveText('093f');
    await page.keyboard.up('Control');
    await expect(peek).toBeHidden();
    await goTo(page, '$0985');
  });

  await test.step('a key pressed with Ctrl closes it until Ctrl is let go', async () => {
    await hover(row('0985'));
    await page.keyboard.down('Control');
    await expect(peek).toBeVisible();
    await page.keyboard.press('Shift');
    await expect(peek).toBeHidden();
    await page.mouse.move(10, 10);
    await hover(row('0985'));
    await page.waitForTimeout(300);
    await expect(peek).toBeHidden();
    await page.keyboard.up('Control');
    await page.keyboard.down('Control');
    await expect(peek).toBeVisible();
    await page.keyboard.up('Control');
  });
});

test('V shows each line\'s bytes as PETSCII and as screen codes at its right; with Data as code every block is code with its text', async ({ page }) => {
  await waitForListing(page);
  const row = (adr: string) => listing(page).locator('.row', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) }).last();

  await test.step('V turns the Text columns on: a code line has a character for each of its bytes, a text line its text', async () => {
    await expect(listing(page).locator('.tcol')).toHaveCount(0);
    await page.keyboard.press('v');
    expect(await listingView(page, 'Text columns')).toBe(true);
    // fx_091e: lda SID_OSC3, three bytes
    await goTo(page, 'fx_091e');
    await expect(row('091e').locator('.tcol')).toHaveCount(2);
    await expect(row('091e').locator('.tcol-pet > span')).toHaveCount(3);
    await expect(row('091e').locator('.tcol-scr > span')).toHaveCount(3);
    // "HELLO FROM THE MIMIR STUDIO DEMO!" in screen codes: the first ten, the rest in the tooltip
    await goTo(page, '$0985');
    await expect(row('0985').locator('.tcol-scr')).toHaveText('HELLO FROM…');
    await expect(row('0985').locator('.tcol-scr')).toHaveAttribute('title', /HELLO FROM THE MIMIR STUDIO DEMO!/);
    await expect(row('0985').locator('.tcol-pet')).toHaveAttribute('title', /^As PETSCII, \$0985-/);
  });

  await test.step('with Data as code every block is code, each instruction with its text', async () => {
    await listingView(page, 'Data as code', true);
    await expect(row('0985').locator('.src')).toContainText('php');
    await expect(row('0985').locator('.tcol-scr')).toHaveText('H');
    await expect(row('0986').locator('.src')).toContainText('ora $0c');
    await expect(row('0986').locator('.tcol-scr')).toHaveText('EL');
    await listingView(page, 'Data as code', false);
    await expect(row('0985').locator('.tcol-scr')).toHaveText('HELLO FROM…');
  });

  await test.step('a selection of part of a data line marks its characters; V turns the columns off', async () => {
    await goTo(page, 'colors_0939');
    await row('0939').locator('.cell[data-a="2363"]').click(); // $093b, the third byte
    await expect(statusBar(page)).toContainText('sel $093b–$093b (1 B)');
    await expect(row('0939').locator('.tcol-scr .on')).toHaveCount(1);
    await expect(row('0939').locator('.tcol-pet .on')).toHaveCount(1);
    await listing(page).focus();
    await page.keyboard.press('v');
    await expect(listing(page).locator('.tcol')).toHaveCount(0);
  });
});

test('the Memory tab shows the program as the VICE monitor does: m, i and ii', async ({ app, page }) => {
  await waitForListing(page);
  const dump = page.getByLabel('Memory dump');
  const row = (a: string) => dump.locator('.mon-row', { has: page.locator('.mon-adr', { hasText: new RegExp(`C:${a}`) }) });
  const info = page.locator('.monv .gfxv-info');
  const bar = page.locator('.monv .gfxv-sel[role="status"]');
  const command = async (c: string) => { await page.getByLabel('Monitor command').fill(c); await page.getByLabel('Monitor command').press('Enter'); };

  await test.step('m: a row is the address, 16 bytes in groups of four and the same bytes as text', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    expect(await row('0801').textContent()).toBe('>C:0801  0b 08 0a 00  9e 32 30 36  34 00 00 00  00 00 00 20   .....2064...... ');
    // further down, past what the window shows
    await dump.evaluate(el => { el.scrollTop = 200; });
    await expect(row('0941')).toContainText('MIMIR ST');
    await dump.evaluate(el => { el.scrollTop = 0; });
  });

  await test.step('a click puts the cursor on a byte, the arrow keys move it, Shift selects', async () => {
    await row('0801').locator('[data-a="2064"].mon-b').click();
    await expect(info).toContainText('$0810 = $20 · 32 · %00100000');
    await expect(statusBar(page)).toContainText('$0810');
    await page.keyboard.press('ArrowRight');
    await expect(info).toContainText('$0811 = $44');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(bar).toContainText('$0811–$0821 (17 bytes)');
    await page.keyboard.press('Escape');
    await expect(bar).not.toContainText('$0811–');
  });

  await test.step('a VICE command selects a range, and Copy writes the rows as VICE does', async () => {
    await command('m 0985 09a4');
    await expect(bar).toContainText('$0985–$09a4 (32 bytes) · Text txt_0985');
    await page.getByRole('button', { name: 'Copy selection' }).click();
    await expect(toast(page, 'Copied to clipboard')).toBeVisible();
    // (the Windows clipboard has \r\n line ends)
    const copied = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(copied.split('\n')).toEqual([
      '>C:0985  08 05 0c 0c  0f 20 06 12  0f 0d 20 14  08 05 20 0d   ..... .... ... .',
      expect.stringMatching(/^>C:0995 {2}([0-9a-f]{2} ){3}[0-9a-f]{2} {2}/),
    ]);
  });

  await test.step('ii and i are laid out as m: the hex, then the text as screen codes or PETSCII, as many a row as picked', async () => {
    await command('ii 0985');
    await expect(page.getByRole('button', { name: 'Screen codes (ii)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(row('0985')).toHaveText('*C:0985  08 05 0c 0c  0f 20 06 12  0f 0d 20 14  08 05 20 0d   HELLO FROM THE M');
    await inViewBox(page, 'Memory view', async () => {
      await page.getByText('Lower case', { exact: true }).click();
      await expect(row('0985')).toHaveText(/ {3}hello from the m$/);
      await page.getByText('Lower case', { exact: true }).click();
      // 64 a row, in every mode
      await page.locator('.monv').getByLabel('Bytes per row').selectOption('64');
    });
    await expect(row('0985')).toContainText('HELLO FROM THE MIMIR STUDIO DEMO');
    await expect(row('0985').locator('.mon-b')).toHaveCount(64);
    await command('i 0801');
    await expect(row('0801')).toHaveText(/^>C:0801 {2}0b 08 0a 00 {2}9e 32 30 36 .* {3}\.{5}2064/);
    await expect(row('0841')).toBeVisible();
    await inViewBox(page, 'Memory view', async () => { await page.locator('.monv').getByLabel('Bytes per row').selectOption('16'); });
    await expect(row('0811')).toBeVisible();
    await command('m nowhere');
    await expect(page.locator('.monv [role="alert"]')).toContainText('neither a hex address nor a label');
  });

  await test.step('Enter marks a selection as the text the dump shows, named by its first word', async () => {
    await command('ii 0985 0995');
    await expect(page.getByRole('button', { name: /Mark as Text \(screen codes\)/ })).toHaveClass(/primary/);
    await dump.focus();
    await page.keyboard.press('Enter');
    await expect(toast(page, '$0985–$0995 marked as Text (screen codes), named hello')).toBeVisible();
    await expect(bar).toContainText('Text hello ($0985–$0995)');
    await page.keyboard.press('Control+z');
    await expect(bar).toContainText('Text txt_0985');
  });

  await test.step('a selection is marked from here, and a double-click shows the byte in the listing', async () => {
    await command('m 3000 3007');
    await page.getByRole('button', { name: 'Mark as Bytes' }).click();
    await expect(toast(page, '$3000–$3007 marked as Bytes')).toBeVisible();
    await page.keyboard.press('Control+z');
    // m 0810 starts the rows at $0810, as in VICE
    await command('m 0810');
    await expect(row('0810')).toHaveText(/^>C:0810 {2}20 44 e5 20/);
    await row('0810').locator('[data-a="2064"].mon-b').dblclick();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('$0810');
  });
});

test('the Demo button opens the showcase: every block type and a guided tour in the Bookmarks view', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);

  await test.step('the tour is in the Bookmarks view, and F2 goes from stop to stop', async () => {
    const list = page.getByRole('list', { name: 'Bookmarks' });
    await expect(list.getByRole('listitem')).toHaveCount(15);
    await expect(list.getByRole('listitem').first()).toContainText('Welcome to the showcase');
    await listing(page).click();
    await page.keyboard.press('F2');
    await expect(toast(page, /^Bookmark \$[0-9a-f]{4}: /)).toBeVisible();
  });

  await test.step('the Blocks view has a folder for every type, with how many blocks of it there are', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folders = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head');
    const types = (await folders.locator('.blk-folder-name').allTextContents()).map(x => x.trim());
    for (const t of ['BASIC', 'Code', 'Text', 'Data', 'Word table', 'Table', 'Lo/Hi table', 'Sprites', 'Charset', 'Bitmap', 'Screen matrix', 'Music (SID)', 'Fill'])
      expect(types, t).toContain(t);
    // the counts add up to every block, the folders are closed until one is clicked
    const counts = (await folders.locator('.blk-folder-n').allTextContents()).map(Number);
    expect(counts.every(n => n > 0)).toBe(true);
    await expect(page.locator('.side-title')).toContainText(`Blocks ${counts.reduce((a, b) => a + b, 0)}`);
    await expect(page.locator('.blk-folder-body')).toHaveCount(0);
    const music = folders.filter({ hasText: 'Music (SID)' });
    await music.click();
    await expect(music).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('group', { name: 'Music (SID) blocks' }).locator('.blk-row')).toHaveCount(Number(await music.locator('.blk-folder-n').textContent()));
  });

  await test.step('it verifies byte for byte', async () => {
    await listing(page).click();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await page.locator('nav.activity').getByRole('button', { name: 'Explorer' }).click();
    await openSection(page, 'Files');
    await expectFiles(page, ['mimir-showcase.prg']);
  });
});

test('Shift+click on a block in the Blocks view shows it, selected, in its type\'s own view', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
  const types = page.getByRole('list', { name: 'Block types' });
  /** the row of block `name` in the folder of `type` (the folder opened) */
  const block = async (type: string, name: string) => {
    const head = types.locator('.blk-folder-head').filter({ has: page.locator('.blk-folder-name', { hasText: new RegExp(`^${type.replace(/[()]/g, '\\$&')}$`) }) });
    if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
    return page.getByRole('group', { name: `${type} blocks` }).locator('.blk-row', { hasText: name });
  };
  const shiftClick = async (type: string, name: string) => (await block(type, name)).click({ modifiers: ['Shift'] });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const gfx = page.getByLabel('Memory as graphics'), gfxScroll = gfx.locator('.gfxv-scroll');
  // the address of the gutter row at the top of the picture, and of the dump's row at the top
  const gfxTop = () => gfxScroll.evaluate(el => [...el.querySelectorAll<HTMLElement>('.gfxv-row')].find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? null);
  const dump = page.getByLabel('Memory dump');
  const dumpTop = () => dump.evaluate(el => {
    const row = [...el.querySelectorAll<HTMLElement>('.mon-row')].find(r => parseFloat(r.style.top) <= el.scrollTop + 1 && parseFloat(r.style.top) + 20 > el.scrollTop + 1);
    return row?.textContent?.slice(0, 7) ?? null;
  });
  const mem = page.getByLabel('Memory as the VICE monitor shows it');

  await test.step('a row\'s tip says where Shift+click shows it', async () => {
    await expect(await block('Bitmap', 'bitmap_4000')).toHaveAttribute('title', 'Go to it in the listing.\nShift+click: show it in Graphics, drawn as a bitmap');
    await expect(await block('Text', 'txt_0f95')).toHaveAttribute('title', 'Go to it in the listing.\nShift+click: show it in Memory as screen codes (ii)');
    await expect(await block('Code', 'setup_screen')).toHaveAttribute('title', 'Go to it in the listing.\nShift+click: select it in the listing');
  });

  await test.step('a bitmap opens Graphics as a multicolour bitmap, selected, at the top', async () => {
    await shiftClick('Bitmap', 'bitmap_4000');
    await expect(tab('Graphics')).toHaveAttribute('aria-selected', 'true');
    await expect(gfx.getByRole('button', { name: 'Bitmaps', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await inViewBox(page, 'Graphics view', () => expect(gfx.getByRole('checkbox', { name: 'Multicolor' })).toBeChecked());
    await expect(gfx.getByRole('status')).toContainText('$4000–$5f3f (8000 bytes) · Bitmap bitmap_4000');
    await expect.poll(gfxTop).toBe('4000');
    await expect(statusBar(page)).toContainText('sel $4000–$5f3f');
  });

  await test.step('with Graphics open, the sprites are drawn as sprites there', async () => {
    await shiftClick('Sprites', 'spr_2000');
    await expect(gfx.getByRole('button', { name: 'Sprites', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(gfx.getByRole('status')).toContainText('$2000–$20ff (256 bytes) · Sprites spr_2000');
    await expect.poll(gfxTop).toBe('2000');
    await shiftClick('Charset', 'charset_2800');
    await expect(gfx.getByRole('button', { name: 'Characters', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(gfx.getByRole('status')).toContainText('$2800–$2fff (2048 bytes) · Charset charset_2800');
  });

  await test.step('a text opens Memory as screen codes or PETSCII, its rows starting at it', async () => {
    await shiftClick('Text', 'txt_0f95');
    await expect(tab('Memory')).toHaveAttribute('aria-selected', 'true');
    await expect(mem.getByRole('button', { name: 'Screen codes (ii)' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(dumpTop).toBe('*C:0f95');
    await expect(mem.locator('.gfxv-sel')).toContainText('$0f95–$0fbc (40 bytes) · Text txt_0f95');
    await shiftClick('Text', 'txt_0f51');
    await expect(mem.getByRole('button', { name: 'PETSCII (i)' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(dumpTop).toBe('>C:0f51');
    // other data as hex and text
    await shiftClick('Word table', 'fx_table');
    await expect(mem.getByRole('button', { name: 'Hex and text (m)' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(dumpTop).toBe('>C:0b5a');
  });

  await test.step('code is selected in the listing; a plain click still only goes to a block', async () => {
    await shiftClick('Code', 'setup_screen');
    await expect(tab('Listing')).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('sel $087d–$0902');
    await (await block('Bitmap', 'bitmap_4000')).click();
    await expect(tab('Listing')).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('$4000');
    await expect(statusBar(page)).not.toContainText('sel $');
  });
});

test('a music block plays in VICE: from its right-click menu, the inspector, the command palette and the Blocks view', async ({ page }) => {
  // VICE itself is not started: a Windows program that ends at once stands in for it (the player's PRG playing in the
  // real VICE is tested in packages/core/test/sidplayer.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await listing(page).click();
  // (no label at $1800: the source calls it as music.init, through LoadSid; the export's file is music_1800.sid)
  const played = /^VICE plays music_1800 \(\$1800-\$19cc\): init \$1800 with song \$00, then play \$1803 each frame\. Keys 1-9 and 0 start songs \$00-\$09/;
  const newest = () => {
    const dirs = readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, 'music_1800.prg')));
    return dirs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  };
  const seen: string[] = [];

  await test.step('the music block\'s right-click menu plays it', async () => {
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await expect(headerRow(page, '1800')).toBeVisible();
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Play music in VICE ($1800)' }).click();
    await expect(toast(page, played)).toBeVisible();
    // the PRG VICE was given: RUN starts it at $0801, and the block's bytes (JMP init) are in it from $0c00
    const dir = newest();
    seen.push(dir);
    const prg = readFileSync(join(dir, 'music_1800.prg'));
    expect(prg[0] | (prg[1] << 8)).toBe(0x0801);
    const at = 2 + 0x0c00 - 0x0801, table = prg.subarray(at, at + 6);
    expect([table[0], table[2], table[3], table[5]]).toEqual([0x4c, 0x18, 0x4c, 0x18]);
    expect(prg.length).toBe(at + 0x19cd - 0x1800);
  });

  await test.step('so does the inspector\'s Play in VICE, and the command palette', async () => {
    // the cursor is still on the block
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await page.locator('aside.insp-col').getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, played)).toHaveCount(2);
    seen.push(newest());
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Play music ($1800-$19cc) in VICE');
    await q.press('Enter');
    await expect(toast(page, played)).toHaveCount(3);
    seen.push(newest());
  });

  await test.step('and the play button beside the block in the Blocks view, wherever the cursor is', async () => {
    await listing(page).click();
    await goTo(page, '0801');
    await expect(statusBar(page)).not.toContainText('Music (SID)');
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_1800 in VICE' });
    await expect(play).toHaveAttribute('title', /^Play music_1800 in VICE: init with song \$00, then play each frame\. Settings → Toolchain picks VICE or DeepSID$/);
    // the toasts before it go first, so the one it brings is its own
    await expect(toast(page, played)).toHaveCount(0, { timeout: 15_000 });
    const before = newest();
    await play.click();
    await expect(toast(page, played)).toBeVisible();
    await expect.poll(newest).not.toBe(before);
    seen.push(newest());
    // the cursor stays where it was
    await expect(statusBar(page)).not.toContainText('Music (SID)');
  });
  for (const d of new Set(seen)) rmSync(d, { recursive: true, force: true });
});

test('with DeepSID chosen in Settings, a music block plays there: its .sid goes to DeepSID\'s Load SID, in a window of its own', async ({ app, page }) => {
  // a stand-in for DeepSID's page (fixtures/deepsid/index.html): its Load SID input and its list of songs, without the
  // internet (the real page's input, handler and list are checked by hand; nothing is sent to DeepSID in the tests)
  const standIn = pathToFileURL(join(repoDir, 'fixtures/deepsid/index.html')).href;
  await app.evaluate((_e, url) => { process.env.MIMIR_DEEPSID_URL = url; }, standIn);
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);

  await test.step('Settings → Toolchain → VICE & music picks DeepSID for music blocks (VICE until then)', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'VICE & music' }).click();
    const player = page.locator('#set-musicPlayer');
    await expect(player).toHaveValue('vice');
    await player.selectOption('deepsid');
    await page.getByRole('button', { name: 'Save settings' }).click();
  });

  /** what DeepSID's window got: the file Load SID was given, and the row clicked */
  const deepSid = () => app.evaluate(async ({ BrowserWindow }, url) => {
    const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL() === url);
    return w ? await w.webContents.executeJavaScript('({ received: window.received, played: window.played })') as { received: { name: string; magic: string; load: number; init: number; play: number; songs: number; title: string } | null; played: string | null } : null;
  }, standIn);

  await test.step('the right-click menu plays the block in DeepSID: the .sid the export writes, under a name of its own', async () => {
    await listing(page).click();
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await expect(headerRow(page, '1800')).toBeVisible();
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Play music in DeepSID ($1800)' }).click();
    await expect(toast(page, /^DeepSID plays music_1800 \(\$1800-\$19cc\): the \.sid with init \$1800 and play \$1803, as music_1800-[0-9a-f]{6}\.sid$/)).toBeVisible({ timeout: 30_000 });
    const got = await deepSid();
    expect(got?.received).toMatchObject({ magic: 'PSID', load: 0x1800, init: 0x1800, play: 0x1803, songs: 1, title: 'mimir-showcase 1800' });
    expect(got?.received?.name).toMatch(/^music_1800-[0-9a-f]{6}\.sid$/);
    expect(got?.played).toBe(got?.received?.name);
  });

  await test.step('the inspector\'s button says DeepSID and plays it in the same window', async () => {
    await page.locator('aside.insp-col').getByRole('button', { name: 'Play in DeepSID' }).click();
    await expect(toast(page, /^DeepSID plays music_1800/)).toHaveCount(2, { timeout: 30_000 });
    expect(await app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().filter(w => w.webContents.getURL() === url).length, standIn)).toBe(1);
  });

  await test.step('the Blocks view\'s play button beside the block says DeepSID too, and plays it there', async () => {
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_1800 in DeepSID' });
    await expect(play).toHaveAttribute('title', /^Play music_1800 in DeepSID: the \.sid the export writes, in DeepSID's window\. Settings → Toolchain picks VICE or DeepSID$/);
    // the toasts before it go first, so the one it brings is its own
    await expect(toast(page, /^DeepSID plays music_1800/)).toHaveCount(0, { timeout: 15_000 });
    await play.click();
    await expect(toast(page, /^DeepSID plays music_1800/)).toBeVisible({ timeout: 30_000 });
    expect(await app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().filter(w => w.webContents.getURL() === url).length, standIn)).toBe(1);
  });

  // the .sid files given to DeepSID, kept in build folders of their own
  for (const d of readdirSync(tmpdir()).filter(x => x.startsWith('mimir-deepsid-'))) rmSync(join(tmpdir(), d), { recursive: true, force: true });
});

test('a player the program calls with a command in A, and a tune with JMP play first that never sets the volume, play in VICE as the program calls them (Rambo\'s)', async ({ app, page }) => {
  // fixtures/prg/command-tune.prg (packages/core/test/music.test.ts): $1000 jumps through a table by A (0 plays a frame,
  // 2 and 3 start songs, 4 a sound effect); $3000 is JMP play / JMP init / JMP busy, and the program sets the volume
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/command-tune.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded command-tune.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const insp = page.locator('aside.insp-col');
  const newest = (file: string) => readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, file)))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

  await test.step('the inspector says how the program calls the first, and VICE plays it so', async () => {
    await listing(page).click();
    await goTo(page, '1000');
    await expect(statusBar(page)).toContainText('$1000 · Music (SID)');
    await expect(insp).toContainText('the program calls it with a command in A: A = $00 plays a frame, 2 songs ($02 $03); Mimir calls it so');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_1000 ($1000-$1187): $1188 calls $1000 with song $00\'s command (A = $02, 2 songs: $02 $03), then $11a4 calls it with A = $00 each frame, as the program does. Keys 1-2 start songs $00-$01')).toBeVisible();
    // the block from $0c00 in the PRG, the routines right after it: init's table of commands, play's lda #0 / jmp $1000
    const dir = newest('music_1000.prg'), prg = readFileSync(join(dir, 'music_1000.prg'));
    const at = 2 + 0x0c00 - 0x0801 + 0x188;
    expect([...prg.subarray(at, at + 7)]).toEqual([0xc9, 0x02, 0x90, 0x02, 0xa9, 0x00, 0xaa]);
    expect([...prg.subarray(at + 22, at + 24)]).toEqual([0x02, 0x03]);
    expect([...prg.subarray(at + 0x1c, at + 0x25)]).toEqual([0xa9, 0x00, 0xa2, 0x00, 0xa0, 0x00, 0x4c, 0x00, 0x10]);
    rmSync(dir, { recursive: true, force: true });
  });

  await test.step('the second gets the volume the program sets, before its init at $3003', async () => {
    await goTo(page, '3000');
    await expect(statusBar(page)).toContainText('$3000 · Music (SID)');
    await expect(insp).toContainText('it never writes $d418: Mimir sets it to $0f before init, as the program does');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_3000 ($3000-$315c): init $3003 with song $00, then play $3000 each frame; $315d sets the volume to $0f first (the player never writes $d418). Keys 1-9 and 0 start it again with songs $00-$09')).toBeVisible();
    const dir = newest('music_3000.prg'), prg = readFileSync(join(dir, 'music_3000.prg'));
    const at = 2 + 0x0c00 - 0x0801 + 0x15d;
    // (pha / lda #$0f / sta $d418 / pla / jmp $3003: init gets the song in A)
    expect([...prg.subarray(at, at + 10)]).toEqual([0x48, 0xa9, 0x0f, 0x8d, 0x18, 0xd4, 0x68, 0x4c, 0x03, 0x30]);
    rmSync(dir, { recursive: true, force: true });
  });
});

test('a sample player (a digi) is found, and plays in VICE with its samples and in DeepSID as an RSID', async ({ app, page }) => {
  // fixtures/prg/sample-demo.prg (packages/core/test/music.test.ts), as Voodoo People's: `jsr $0814` copies an NMI to
  // $0080, points $fffa at it and starts CIA 2's timer; the NMI writes the samples at $4000-$5fff to the pulse width
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  const deepSidPage = pathToFileURL(join(repoDir, 'fixtures/deepsid/index.html')).href;
  await app.evaluate((_e, url) => { process.env.MIMIR_DEEPSID_URL = url; }, deepSidPage);
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/sample-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded sample-demo.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const insp = page.locator('aside.insp-col');

  await test.step('the overview and the inspector say what it is: no play routine, its NMI and the samples', async () => {
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Show the analysis overview');
    await q.press('Enter');
    const music = page.getByRole('dialog', { name: 'Analysis overview' }).getByRole('region', { name: 'Music' });
    await expect(music).toContainText('$0814–$0875');
    await expect(music).toContainText('init $0814 · samples, NMI');
    await expect(music).toContainText('A sample player: its NMI plays 6158 samples a second, from 8192 bytes outside the block.');
    await page.keyboard.press('Escape');
    await listing(page).click();
    await goTo(page, '0814');
    await expect(statusBar(page)).toContainText('$0814 · Music (SID)');
    await expect(insp).toContainText('none: init starts the samples');
    await expect(insp).toContainText('its NMI at $0080, 6158 a second, to $d402 $d403');
    await expect(insp).toContainText('$4000-$5fff');
    await goTo(page, '4000');
    await expect(statusBar(page)).toContainText('$4000 · Data');
    await expect(insp).toContainText('samples and song of the sample player at $0814: its NMI reads them');
  });

  await test.step('VICE plays it: the samples go where they play, init is wrapped, nothing is called each frame', async () => {
    await goTo(page, '0814');
    await insp.getByRole('button', { name: 'Play in VICE' }).click();
    await expect(toast(page, 'VICE plays music_0814 ($0814-$0875): init $0814 starts its NMI, which plays 6158 samples a second with its samples and song ($4000-$5fff); nothing is called each frame ($0876 calls init and switches off the demo\'s other interrupts). Keys 1-9 and 0 start it again with songs $00-$09')).toBeVisible();
    const dir = readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')).map(d => join(tmpdir(), d)).filter(d => existsSync(join(d, 'music_0814.prg')))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
    const prg = readFileSync(join(dir, 'music_0814.prg')), demo = readFileSync(join(repoDir, 'fixtures/prg/sample-demo.prg'));
    // the samples in the PRG where they run (it loads from $0801 as the demo does); the block, under the PRG's own code,
    // from $0c00 on, which the driver moves, with the wrapper after it: $01, jsr $0814
    expect(prg.subarray(2 + 0x4000 - 0x0801, 2 + 0x6000 - 0x0801)).toEqual(demo.subarray(2 + 0x4000 - 0x0801, 2 + 0x6000 - 0x0801));
    expect(prg.subarray(2 + 0x0c00 - 0x0801, 2 + 0x0c62 - 0x0801)).toEqual(demo.subarray(2 + 0x0814 - 0x0801, 2 + 0x0876 - 0x0801));
    expect([...prg.subarray(2 + 0x0c62 - 0x0801, 2 + 0x0c69 - 0x0801)]).toEqual([0xa9, 0x37, 0x85, 0x01, 0x20, 0x14, 0x08]);
    rmSync(dir, { recursive: true, force: true });
  });

  await test.step('DeepSID gets an RSID of the block and the samples, init the wrapper, play 0', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'VICE & music' }).click();
    await page.locator('#set-musicPlayer').selectOption('deepsid');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await page.locator('nav.activity').getByRole('button', { name: 'Blocks' }).click();
    const folder = page.getByRole('list', { name: 'Block types' }).locator('.blk-folder-head').filter({ hasText: 'Music (SID)' });
    if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
    const play = page.getByRole('group', { name: 'Music (SID) blocks' }).getByRole('button', { name: 'Play music_0814 in DeepSID' });
    await expect(play).toHaveAttribute('title', 'Play music_0814 in DeepSID: an RSID of the block and its samples, in DeepSID\'s window. Settings → Toolchain picks VICE or DeepSID');
    await play.click();
    await expect(toast(page, /^DeepSID plays music_0814 \(\$0814-\$0875\): init \$0814 starts its NMI/)).toBeVisible({ timeout: 30_000 });
    const got = await app.evaluate(async ({ BrowserWindow }, url) => {
      const w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL() === url);
      return w ? await w.webContents.executeJavaScript('window.received') as { magic: string; load: number; init: number; play: number; size: number } : null;
    }, deepSidPage);
    expect(got).toMatchObject({ magic: 'RSID', load: 0x0814, init: 0x0876, play: 0, size: 0x7e + 0x6000 - 0x0814 });
  });
  for (const d of readdirSync(tmpdir()).filter(x => x.startsWith('mimir-deepsid-'))) rmSync(join(tmpdir(), d), { recursive: true, force: true });
});

test('a VICE quicksave (Alt+F11 in VICE) opens by itself, F9 opens it again, Ctrl+Z goes back; the newest are kept, named, saved and made favourites', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // a file of its own instead of VICE's settings folder: the user's quicksaves are never touched
  const qs = join(work, 'C64SC.vsf'), snapshot = join(repoDir, 'fixtures/vsf/raster-demo.vsf');
  await openSection(page, 'Files');
  const section = await openSection(page, 'VICE quicksave');
  const status = section.getByRole('status', { name: 'Latest VICE quicksave' });
  const open = section.getByRole('button', { name: /Open the latest quicksave/ });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'VICE & music' }).click();
  await page.locator('#set-viceQuicksave').fill(qs);
  await page.getByRole('button', { name: 'Save settings' }).click();

  await test.step('the Explorer says how to make one in VICE, and that there is none yet', async () => {
    await expect(section).toContainText('In VICE press Alt+F11 (Snapshot → Quicksave snapshot): the snapshot opens here by itself');
    await expect(status).toContainText('None yet. VICE writes it as C64SC.vsf in its settings folder.');
    await expect(open).toBeDisabled();
  });

  await test.step('F9 before VICE has saved one says where it will be', async () => {
    await listing(page).click();
    await page.keyboard.press('F9');
    await expect(toast(page, `No VICE quicksave yet: in VICE, Snapshot → Quicksave snapshot (Alt+F11) writes ${qs}`)).toBeVisible();
  });

  await test.step('VICE writing a quicksave opens it', async () => {
    // as VICE does: a new file, saved now
    writeFileSync(qs, readFileSync(snapshot));
    await expect(toast(page, /^Opened the VICE quicksave from .+: VICE 3\.10 snapshot of a C64SC.*, traced from \$08c7, \$08b7\. Ctrl\+Z goes back to the project before$/)).toBeVisible({ timeout: 15_000 });
    await expectFiles(page, ['quicksave.prg']);
    await expect(status).toContainText(/^Latest: today \d{1,2}[:.]\d{2}[:.]\d{2}.* C64SC\.vsf$/);
    await expect(open).toBeEnabled();
  });

  await test.step('Ctrl+Z brings the project before back, Ctrl+Y the quicksave', async () => {
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expectFiles(page, ['raster-demo.prg']);
    await page.keyboard.press('Control+y');
    await expectFiles(page, ['quicksave.prg']);
  });

  await test.step('with following off a new quicksave is only announced, and F9 opens it', async () => {
    await page.getByLabel('Open each new VICE quicksave').uncheck();
    await expect(section).toContainText('the snapshot opens here with F9');
    writeFileSync(qs, readFileSync(snapshot));
    utimesSync(qs, new Date(), new Date(Date.now() + 5000));
    await expect(toast(page, 'VICE saved a new quicksave: F9 opens it')).toBeVisible({ timeout: 15_000 });
    await open.click();
    // (the toast of the first one may still be there)
    await expect(toast(page, /^Opened the VICE quicksave from /).last()).toBeVisible();
    await page.getByLabel('Open each new VICE quicksave').check();
  });

  await test.step('both quicksaves are kept, the newest first; one is named, saved in a folder, and the other opened', async () => {
    const kept = section.getByRole('list', { name: 'Kept VICE quicksaves' }).getByRole('listitem');
    const stamp = /^quicksave \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/;
    await expect(kept).toHaveCount(2);
    await expect(kept.locator('.qs-name-text')).toHaveText([stamp, stamp]);
    const [newest, older] = await kept.locator('.qs-name-text').allTextContents();
    await section.getByRole('button', { name: `Rename the quicksave ${newest}` }).click();
    const input = section.getByLabel(`Name of the quicksave ${newest}`);
    await expect(input).toBeFocused();
    await input.fill('intro');
    await input.press('Enter');
    await expect(kept.locator('.qs-name-text')).toHaveText(['intro', older]);
    const file = join(work, 'saved', 'intro.vsf');
    mkdirSync(join(work, 'saved'), { recursive: true });
    await stubDialogs(app, { save: file });
    await section.getByRole('button', { name: 'Save the quicksave intro' }).click();
    await expect(toast(page, `The quicksave "intro" saved to ${file}`)).toBeVisible();
    expect(readFileSync(file)).toEqual(readFileSync(snapshot));
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save the quicksave "intro"', defaultPath: expect.stringMatching(/intro\.vsf$/) });
    await kept.nth(1).getByRole('button', { name: new RegExp(`^${older.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click();
    await expect(toast(page, `Opened the quicksave "${older}": VICE 3.10 snapshot of a C64SC`)).toBeVisible();
    await expectFiles(page, [`${older.replace(/:/g, '-')}.prg`]);
  });

  await test.step('the star makes one a favourite, in a list of its own above the newest, and takes it back', async () => {
    const lists = section.getByRole('list');
    const favourites = section.getByRole('list', { name: 'Favourite VICE quicksaves' }).getByRole('listitem');
    const kept = section.getByRole('list', { name: 'Kept VICE quicksaves' }).getByRole('listitem');
    const older = await kept.nth(1).locator('.qs-name-text').textContent() ?? '';
    await expect(favourites).toHaveCount(0);
    const star = section.getByRole('button', { name: 'Add the quicksave intro to the favourites' });
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(toast(page, '"intro" is a favourite: it stays when VICE saves new quicksaves')).toBeVisible();
    await expect(favourites.locator('.qs-name-text')).toHaveText(['intro']);
    await expect(kept.locator('.qs-name-text')).toHaveText([older]);
    expect(await lists.evaluateAll(l => l.map(e => e.getAttribute('aria-label')))).toEqual(['Favourite VICE quicksaves', 'Kept VICE quicksaves']);
    await expect(section).toContainText('Favourites, always kept');
    // it opens, is named and saved there as well
    await favourites.getByRole('button', { name: /^intro/ }).click();
    await expect(toast(page, 'Opened the quicksave "intro": VICE 3.10 snapshot of a C64SC')).toBeVisible();
    await expectFiles(page, ['intro.prg']);
    const off = section.getByRole('button', { name: 'Remove the quicksave intro from the favourites' });
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    await off.click();
    await expect(toast(page, '"intro" is no favourite now: it goes when VICE saves a new quicksave, unless it is among the newest 5')).toBeVisible();
    await expect(favourites).toHaveCount(0);
    await expect(kept.locator('.qs-name-text')).toHaveText(['intro', older]);
  });
});

test('the Graphics tab saves its selection: bytes, with a load address, a Koala picture, a PNG image and .byte source', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number, n: number) => demo.subarray(2 + a - 0x0801, 2 + a - 0x0801 + n);
  /** Save… → `item`, the save dialog answering `file`; returns what was written */
  const saveAs = async (item: string | RegExp, file: string) => {
    await stubDialogs(app, { save: join(work, file) });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: item }).click();
    await expect(toast(page, `Saved ${join(work, file)}`)).toBeVisible();
    return readFileSync(join(work, file));
  };

  await test.step('the whole charset: the menu, raw bytes, .64c and .byte source', async () => {
    await go('$3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'Charset with its load address (.64c)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await page.keyboard.press('Escape');
    expect((await dialogOptions(app)).length).toBe(0);
    expect(await saveAs('Raw bytes (.bin)', 'font.bin')).toEqual(at(0x3000, 2048));
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save graphics', defaultPath: expect.stringMatching(/charset_3000\.bin$/) });
    const c64 = await saveAs(/\.64c/, 'font.64c');
    expect([c64[0], c64[1]]).toEqual([0x00, 0x30]);
    expect(c64.subarray(2)).toEqual(at(0x3000, 2048));
    const asm = (await saveAs(/\.asm/, 'font.asm')).toString('utf8');
    expect(asm).toMatch(/^\/\/ charset_3000: \$3000-\$37ff, 2048 bytes \(256 characters\), saved by Mimir Studio/);
    expect(asm).toMatch(/charset_3000:\n {8}\/\/ char 0 at \$3000\n {8}\.byte %[01]{8}\n/);
  });

  await test.step('a sprite as an image', async () => {
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await go('$2000');
    const png = await saveAs(/\.png/, 'ball.png');
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR: 24 x 21
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([24, 21]);
  });

  await test.step('a bitmap as a Koala Painter picture with the colours shown', async () => {
    await view.getByRole('button', { name: 'Bitmaps' }).click();
    await inViewBox(page, 'Graphics view', () => view.getByLabel('Multicolor').check());
    await go('$2000');
    const kla = await saveAs(/Koala Painter/, 'pic.kla');
    expect(kla.length).toBe(10003);
    expect([kla[0], kla[1]]).toEqual([0x00, 0x60]);
    // the demo ends at $37ff: the rest of the 8000 bytes is memory that is not loaded (zeros)
    expect(kla.subarray(2, 2 + 0x1800)).toEqual(at(0x2000, 0x1800));
    expect(kla.subarray(2 + 0x1800, 2 + 8000).every(b => b === 0)).toBe(true);
    // the tab's colours: MC1 light grey (15) and MC2 grey (12) in the screen matrix, white (1) in colour RAM, black
    expect([kla[8002], kla[9002], kla[10002]]).toEqual([0xfc, 0x01, 0x00]);
  });
});

test('a byte in the wrong block is dragged by its address into the block next to it', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await expect(page.locator('section.bottom')).toHaveClass(/collapsed/);
  await goTo(page, '$0951');
  /** the data line at `adr` (not its label line) */
  const line = (adr: string) => listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) });
  const chip = listing(page).locator('.move-chip');
  /** press on `part` of line `from`, move onto row `to`, then (after `hold`) let go */
  const drag = async (from: Locator, to: Locator, part = '.adr', hold?: () => Promise<void>) => {
    const a = (await from.locator(part).boundingBox())!, b = (await to.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 300, b.y + b.height / 2, { steps: 8 });
    if (hold) await hold();
    await page.mouse.up();
  };

  await test.step('lines at a block edge can be dragged, the others not', async () => {
    await expect(line('0960')).toHaveClass(/\bmovable\b/);
    await expect(line('0960').locator('.adr')).toHaveAttribute('title', 'Drag the address or the bytes into the block next to it:\n↑ $0960 into the Text block above');
    await expect(line('09bd')).toHaveCount(1);
    await expect(line('09bd')).not.toHaveClass(/\bmovable\b/);
  });

  await test.step('while dragging, the block it goes into is marked; Esc cancels', async () => {
    await drag(line('0960'), headerRow(page, '0949'), '.adr', async () => {
      await expect(chip).toHaveText('↑ Move $0960 into the Text block above');
      await expect(headerRow(page, '0949')).toHaveClass(/\bdrop-into\b/);
      await expect(line('0960')).toHaveClass(/\bmoving-src\b/);
      await page.keyboard.press('Escape');
      await expect(chip).toHaveCount(0);
    });
    await expect(headerRow(page, '0949')).toContainText('$0949-$095f (23 bytes)');
  });

  await test.step('dropped in the block above, the first byte joins it', async () => {
    await drag(line('0960'), headerRow(page, '0949'));
    await expect(toast(page, '$0960 moved into the Text block, now $0949–$0960')).toBeVisible();
    await expect(headerRow(page, '0949')).toContainText('$0949-$0960 (24 bytes)');
    await expect(headerRow(page, '0961')).toContainText('$0961-$0984 (36 bytes)');
  });

  await test.step('dragged by its bytes into the block below, the last byte of the table joins the text', async () => {
    await drag(line('0941'), headerRow(page, '0949'), '.hex');
    await expect(toast(page, '$0948 moved into the Text block, now $0948–$0960')).toBeVisible();
    await expect(headerRow(page, '0939')).toContainText('Color table');
    await expect(headerRow(page, '0939')).toContainText('$0939-$0947 (15 bytes)');
    await expect(headerRow(page, '0948')).toContainText('$0948-$0960 (25 bytes)');
  });

  await test.step('dropped anywhere else nothing moves; dragging the source text still selects', async () => {
    await drag(line('0939'), headerRow(page, '0985'));
    await expect(headerRow(page, '0939')).toContainText('$0939-$0947 (15 bytes)');
    await drag(line('0939'), headerRow(page, '0948'), '.src');
    await expect(statusBar(page)).toContainText('sel $0939–$0960 (40 B)');
    await expect(headerRow(page, '0939')).toContainText('$0939-$0947 (15 bytes)');
  });

  await test.step('the context menu does the same, and Ctrl+Z undoes it', async () => {
    await line('0961').click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Move $0961 into the previous block (Text)');
    await expect(toast(page, '$0961 moved into the Text block, now $0948–$0961')).toBeVisible();
    await expect(headerRow(page, '0962')).toContainText('$0962-$0984 (35 bytes)');
    for (const head of ['$0948-$0960 (25 bytes)', '$0949-$0960 (24 bytes)', '$0949-$095f (23 bytes)']) {
      await page.keyboard.press('Control+z');
      await expect(listing(page).locator('.row.hdr', { hasText: head })).toHaveCount(1);
    }
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('a block is split, re-typed and joined from any byte of a line, and given a size of its own', async ({ app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await expect(page.locator('section.bottom')).toHaveClass(/collapsed/);
  await goTo(page, '$0939');
  /** the byte (cell) at `adr` in a data line */
  const cell = (adr: string) => listing(page).locator(`.cell[data-a="${parseInt(adr, 16)}"]`);
  const hdr = (text: string) => listing(page).locator('.row.hdr', { hasText: text });
  const undo = async (back: string) => { await page.keyboard.press('Control+z'); await expect(hdr(back)).toHaveCount(1); };

  await test.step('a click picks one byte of a line; Shift, the arrows and a drag over the line pick more', async () => {
    await cell('093c').click();
    await expect(statusBar(page)).toContainText('sel $093c–$093c (1 B)');
    await expect(cell('093c')).toHaveClass(/\bcur\b/);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(statusBar(page)).toContainText('sel $093c–$093d (2 B)');
    await expect(cell('093d')).toHaveClass(/\bon\b/);
    await cell('093a').click({ modifiers: ['Shift'] });
    await expect(statusBar(page)).toContainText('sel $093a–$093c (3 B)');
    // on from the last byte of a line to the first of the next
    await cell('0940').click();
    await page.keyboard.press('ArrowRight');
    await expect(statusBar(page)).toContainText('sel $0941–$0941 (1 B)');
    await expect(cell('0941')).toHaveClass(/\bcur\b/);
    const a = (await cell('0939').boundingBox())!, b = (await cell('093d').boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(statusBar(page)).toContainText('sel $0939–$093d (5 B)');
  });

  await test.step('W on one byte makes it a word with the byte after it; the bytes around it stay a color table', async () => {
    await cell('093c').click();
    await page.keyboard.press('w');
    await expect(toast(page, '$093c–$093d marked as Words (.word)')).toBeVisible();
    await expect(hdr('$0939-$093b (3 bytes)')).toContainText('Color table');
    await expect(hdr('$093c-$093d (2 bytes)')).toContainText('Word table');
    await expect(hdr('$093e-$0948 (11 bytes)')).toContainText('Color table');
    await undo('$0939-$0948 (16 bytes)');
  });

  await test.step('J joins the bytes from the one clicked to the end of the block with the next block, Shift+J its start with the one before', async () => {
    await cell('093c').click();
    await page.keyboard.press('j');
    await expect(toast(page, '$093c–$0948 moved into the Text block, now $093c–$095f')).toBeVisible();
    await expect(hdr('$0939-$093b (3 bytes)')).toContainText('Color table');
    await undo('$0939-$0948 (16 bytes)');
    await cell('094c').click();
    await page.keyboard.press('Shift+J');
    await expect(toast(page, '$0949–$094c moved into the Table block, now $0939–$094c')).toBeVisible();
    await expect(hdr('$094d-$095f (19 bytes)')).toContainText('Text');
    await undo('$0949-$095f (23 bytes)');
  });

  await test.step('the context menu on a byte splits the block there, and S splits it at the cursor line', async () => {
    await cell('0950').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Block', exact: true }).hover();
    await expect(page.getByRole('menuitem', { name: 'Join $0950-$095f with the next block (Text)' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Split block at $0950' }).click();
    await expect(toast(page, 'Split the Text block in two: $0949–$094f and $0950–$095f')).toBeVisible();
    await expect(hdr('$0949-$094f (7 bytes)')).toHaveCount(1);
    await expect(hdr('$0950-$095f (16 bytes)')).toHaveCount(1);
    await undo('$0949-$095f (23 bytes)');
    await listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^0941$/ }) }).locator('.src').click({ position: { x: 4, y: 8 } });
    await page.keyboard.press('s');
    await expect(toast(page, 'Split the Table block in two: $0939–$0940 and $0941–$0948')).toBeVisible();
    await undo('$0939-$0948 (16 bytes)');
  });

  await test.step('in a low window Mark … as opens its submenu beside it, inside the window, and the mouse gets there across the menu', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1366, 600));
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBeLessThan(600);
    await cell('093c').click({ button: 'right' });
    const menu = page.locator('.ctx:not(.sub)');
    await menu.getByText('Mark $093c as').hover();
    const sub = page.getByRole('menu', { name: 'Mark $093c as' });
    const box = (await sub.boundingBox())!, inner = await page.evaluate(() => window.innerHeight);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(inner);
    // the mouse where the submenu is drawn, as a hand would, crossing the menu's other items on its way: the open
    // submenu waits for it (a click on the locator would go straight there)
    const words = (await page.getByRole('menuitem', { name: 'Words (.word)' }).boundingBox())!;
    await page.mouse.move(words.x + words.width / 2, words.y + words.height / 2, { steps: 4 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(toast(page, '$093c–$093d marked as Words (.word)')).toBeVisible();
    await undo('$0939-$0948 (16 bytes)');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 920));
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBeGreaterThan(800);
  });

  await test.step('L sets where the block ends: the bytes it gives up join the next block, or stay a block of their own', async () => {
    await cell('0939').click();
    await page.keyboard.press('l');
    const dialog = page.getByRole('dialog', { name: 'Block size' });
    await expect(dialog).toContainText('The Table block colors_0939 is $0939–$0948 (16 bytes).');
    await dialog.getByLabel('Size (bytes)').fill('12');
    await expect(dialog.getByLabel('End (included)')).toHaveValue('$0944');
    await expect(dialog).toContainText('$0945–$0948 join the Text block after it.');
    await dialog.getByLabel('stay a Table block of their own').check();
    await expect(dialog).toContainText('$0945–$0948 stay a Table block of their own.');
    await dialog.getByLabel('End (included)').fill('$4000');
    await expect(dialog).toContainText('$0939-$4000 runs past the end of the file at $3800.');
    await expect(dialog.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await dialog.getByLabel('End (included)').fill('$0944');
    await dialog.getByLabel('join the block next to them').check();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, 'The Table block is $0939–$0944 (12 bytes)')).toBeVisible();
    await expect(hdr('$0945-$095f (27 bytes)')).toContainText('Text');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('the Graphics tab finds screens: drawn with a charset, the grid starting where it goes to, and saved like the other graphics', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status');
  const charset = view.getByLabel('Draw screens with');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number, n: number) => demo.subarray(2 + a - 0x0801, 2 + a - 0x0801 + n);
  const saveAs = async (item: string | RegExp, file: string) => {
    await stubDialogs(app, { save: join(work, file) });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: item }).click();
    await expect(toast(page, `Saved ${join(work, file)}`)).toBeVisible();
    return readFileSync(join(work, file));
  };

  await test.step('Screens: a screen per 1 KB, drawn with the C64 ROM, the built-in letters or a charset in memory', async () => {
    await view.getByRole('button', { name: 'Screens', exact: true }).click();
    await expect(view.getByRole('button', { name: 'Screens', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(view.getByLabel('Memory as screens')).toBeVisible();
    await inViewBox(page, 'Graphics view', async () => {
      await expect(charset.locator('option')).toContainText(['C64 ROM, upper case', 'C64 ROM, lower case', 'Built-in letters and digits', '$3000 charset_3000', '$0000']);
      await charset.selectOption({ label: 'Built-in letters and digits' });
      await expect(charset).toHaveValue('builtin');
      await charset.selectOption('$3000');
      await expect(charset).toHaveValue('$3000');
    });
  });

  await test.step('going to the text at $0985 moves the grid so that a screen starts there; hovering names the row and column', async () => {
    await go('txt_0985');
    await expect(sel).toContainText('$0985–$0d6c (1000 bytes) · Text txt_0985');
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByText('Offset')).toBeVisible();
      await expect(view.locator('.gfxv-field .mono')).toHaveText(String(0x0985 % 0x400));
    });
    const r = (await view.locator('.gfxv-selrect').first().boundingBox())!;
    // zoom 2: the third code of the first row
    await page.mouse.move(r.x + 2 * 8 * 2 + 4, r.y + 4);
    await expect(view.locator('.gfxv-info')).toContainText(`$0987 = $${at(0x0987, 1)[0].toString(16).padStart(2, '0')} · row 0, column 2 of the screen at $0985 · Text txt_0985`);
    await go('$0400');
    await page.mouse.move(r.x + 4, r.y + 4);
    await expect(view.locator('.gfxv-info')).toContainText('of the screen at $0400 ($d018 = $1x in VIC bank 0)');
  });

  await test.step('saved as bytes, with its load address, as an image and as .byte rows of 40', async () => {
    await go('txt_0985');
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'With its load address (.prg)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await page.keyboard.press('Escape');
    expect(await saveAs('Raw bytes (.bin)', 'screen.bin')).toEqual(at(0x0985, 1000));
    expect((await dialogOptions(app)).pop()).toMatchObject({ defaultPath: expect.stringMatching(/txt_0985\.bin$/) });
    const prg = await saveAs(/\.prg/, 'screen.prg');
    expect([prg[0], prg[1], prg.length]).toEqual([0x85, 0x09, 1002]);
    const png = await saveAs(/\.png/, 'screen.png');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 200]);
    const asm = (await saveAs(/\.asm/, 'screen.asm')).toString('utf8');
    expect(asm).toMatch(/^\/\/ txt_0985: \$0985-\$0d6c, 1000 bytes \(1 screen\), saved by Mimir Studio/);
    expect(asm.split('\n').filter(l => l.includes('.byte'))).toHaveLength(25);
    await view.getByRole('button', { name: 'With the sprite pointers (1 KB)' }).click();
    await expect(sel).toContainText('$0985–$0d84 (1024 bytes)');
    await expect(view.getByRole('button', { name: 'Mark as Screen matrix' })).toBeVisible();
  });
});

test('the Graphics tab draws a font per row: the same 40 screen codes, each character row with the next font', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const sel = view.getByRole('status');
  const picture = view.getByLabel('A font per row');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number) => demo[2 + a - 0x0801];
  const field = async (label: string, to: string) => { await view.getByLabel(label).fill(to); await view.getByLabel(label).press('Enter'); };

  await test.step('the codes come from the first row of the screen (0-39 when it is not loaded), the fonts 2 KB apart', async () => {
    await view.getByRole('button', { name: 'Font per row' }).click();
    await expect(picture).toBeVisible();
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByText('not loaded: 0–39')).toBeVisible();
      // the codes are picked from the blocks the analysis knows (or typed)
      const pick = view.getByLabel('Screen codes from a block');
      await expect(pick).toHaveValue(String(0x0400));
      await expect(pick.locator('optgroup').first()).toHaveAttribute('label', 'Text');
      await expect(pick.locator('optgroup').last()).toHaveAttribute('label', 'Code');
      await pick.selectOption({ label: '$0985 txt_0985 · 48 bytes' });
      await expect(view.getByLabel('First row of the screen')).toHaveValue('$0985');
      // the arrows and the mouse wheel step through the list: $0400, then the texts $0949, $0960, $0985, then the data …
      const codesAt = view.getByLabel('First row of the screen');
      for (const a of ['$0960', '$0949', '$0400']) { await view.getByRole('button', { name: 'Previous block' }).click(); await expect(codesAt).toHaveValue(a); }
      await expect(view.getByRole('button', { name: 'Previous block' })).toBeDisabled();
      await view.getByRole('button', { name: 'Next block' }).click();
      await expect(codesAt).toHaveValue('$0949');
      const p = (await pick.boundingBox())!;
      await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
      await page.mouse.wheel(0, 100);
      await expect(codesAt).toHaveValue('$0960');
      await page.waitForTimeout(100);
      await page.mouse.wheel(0, -100);
      await expect(codesAt).toHaveValue('$0949');
      await field('First row of the screen', '$0990');
      await expect(pick).toHaveValue('');
      await field('First row of the screen', 'txt_0985');
      await expect(pick).toHaveValue(String(0x0985));
      await view.getByRole('button', { name: 'Next block' }).click();
      await expect(codesAt).toHaveValue('$092d');
      await field('First row of the screen', 'txt_0985');
      await expect(view.getByText('not loaded: 0–39')).toHaveCount(0);
      await field('Font of the first row', '$3000');
      // 25 rows asked for, 22 fit before $ffff: $9000, $9800, $d000 and $d800 are passed over
      await expect(picture).toHaveAttribute('height', String(22 * 8));
      await expect(view.getByText('skipped $9000, $9800, $d000, $d800')).toBeVisible();
      await view.getByLabel('Rows').selectOption('4');
      await expect(picture).toHaveAttribute('height', String(4 * 8));
      await expect(view.locator('.gfxv-row span')).toHaveText(['$3000', '$3800', '$4000', '$4800']);
    });
  });

  await test.step('hovering names the character and its font; a click selects the row font', async () => {
    // the picture moves when the selection bar grows: where it is now, at zoom 2
    const point = async (x: number, y: number) => { const b = (await picture.boundingBox())!; return [b.x + x * 2, b.y + y * 2] as const; };
    // column 0, the second line of row 0 is 'H' (screen code 8) of the font at $3000
    await page.mouse.move(...await point(2, 1.5));
    await expect(view.locator('.gfxv-info')).toContainText(`$3041 = $${at(0x3041).toString(16).padStart(2, '0')} · row 0, column 0: char $08 of the font at $3000 · Charset charset_3000`);
    await page.mouse.click(...await point(50, 8 + 2));
    await expect(sel).toContainText('$3800–$3fff (2048 bytes) · not loaded');
    await page.mouse.click(...await point(50, 2));
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Charset charset_3000');
    await view.getByRole('button', { name: 'All 4 rows' }).click();
    await expect(sel).toContainText('$3000–$4fff (8192 bytes)');
  });

  await test.step('saved as the fonts or as the picture', async () => {
    const b = (await picture.boundingBox())!;
    await page.mouse.click(b.x + 100, b.y + 4);
    await expect(sel).toContainText('$3000–$37ff (2048 bytes)');
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'With its load address (.prg)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await stubDialogs(app, { save: join(work, 'row.png') });
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: /\.png/ }).click();
    await expect(toast(page, `Saved ${join(work, 'row.png')}`)).toBeVisible();
    const png = readFileSync(join(work, 'row.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 8]);
    expect((await dialogOptions(app)).pop()).toMatchObject({ defaultPath: expect.stringMatching(/charset_3000\.png$/) });
  });

  await test.step('rows pass over memory where no font can be (the VIC sees the character ROM at $1000-$1fff), unless told not to', async () => {
    await inViewBox(page, 'Graphics view', async () => {
      const field = view.getByLabel('Font of the first row');
      await field.fill('$0800'); await field.press('Enter');
      await expect(view.locator('.gfxv-row span')).toHaveText(['$0800', '$2000', '$2800', '$3000']);
      await expect(view.getByText('skipped $1000, $1800')).toBeVisible();
      await view.getByLabel('Skip where no font can be').uncheck();
      await expect(view.locator('.gfxv-row span')).toHaveText(['$0800', '$1000', '$1800', '$2000']);
      await expect(view.getByText(/^skipped/)).toHaveCount(0);
      await view.getByLabel('Skip where no font can be').check();
      await field.fill('$1000'); await field.press('Enter');
      // a first font where none can be: the picture starts at the next one
      await expect(view.locator('.gfxv-row span').first()).toHaveText('$2000');
    });
  });
});

test('Build & Run restarts a VICE snapshot as it was taken, with the built program in its RAM', async ({ app, page }) => {
  // VICE itself is not started here: a Windows program that ends at once stands in for it (the real VICE restarting
  // a snapshot is tested in packages/core/test/vice.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  const vsf = join(repoDir, 'fixtures/vsf/raster-demo.vsf');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const build = page.getByRole('button', { name: 'Build & Run', exact: true });
  // (in Mimir's C64 as it starts: the menu beside it picks VICE)
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and run in Mimir's C64 \(F5\): Debug in Mimir going on/);
  await stubDialogs(app, { open: [vsf] });
  await openSection(page, 'Files');
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, 'Loaded raster-demo.prg at $0200 from a VICE 3.10 snapshot')).toBeVisible();
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and restart the snapshot in Mimir's C64 as it was taken, with the built program in its RAM \(F5\)/);
  await fromBuildMenu(page, /^VICE/);
  await expect(toast(page, 'VICE restarted the snapshot as it was taken (PC $08c7, $01 = $37), with the built program in its RAM')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  const log = await page.locator('.build-log').innerText();
  const started = /> VICE started \(pid -?\d+\): (.+?\.vsf)(?: with labels|,)/.exec(log);
  expect(started, log.slice(-600)).toBeTruthy();
  expect(log).toContain('the snapshot restarted as it was taken (PC $08c7, $01 = $37), the built program in its RAM');
  // the program is byte-identical, so the snapshot VICE gets is the one that was opened
  expect(readFileSync(started![1])).toEqual(readFileSync(vsf));
  // (and Build & Run restarts it in VICE from now on)
  await expect(build).toHaveAttribute('title', /^Build with KickAss\.jar and restart the snapshot in VICE as it was taken, with the built program in its RAM \(F5\)\. The arrow's menu runs it in Mimir's C64 instead$/);
});

test('Build & Run in a debugger (Shift+F5): Settings picks Retro Debugger or C64 Debugger, which gets the program with start code at its load address', async ({ app, page }) => {
  // the debuggers themselves are not started here: a Windows program that ends at once stands in for them (what the
  // start code does in a C64 is tested in packages/core/test/debugger-start.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const log = page.locator('.build-log');

  await test.step('nothing set: Shift+F5 says where to set it', async () => {
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /Where Retro Debugger is, is not set: set it in Settings → Toolchain/)).toBeVisible({ timeout: 120_000 });
  });

  await test.step('Retro Debugger: -wait, then the start PRG and -jmp to its load address', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await expect(settings.locator('#set-debugger')).toHaveValue('retro');
    await expect(settings.locator('#set-debuggerWait')).toHaveValue('3000');
    await settings.locator('#set-retroDebuggerPath').fill(standIn);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^Retro Debugger started/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(log).toContainText('> Retro Debugger started (pid');
    const text = await log.innerText();
    // (a path with a space in it is in quotes)
    const cmd = /> \S*where\.exe (?:-symbols "?[^"\n]*?\.vs"? )?-wait 3000 -prg "?([^"\n]*?\.debugger\.prg)"? -jmp x([0-9a-f]{4})/.exec(text);
    expect(cmd, text.slice(-800)).toBeTruthy();
    expect(text).toMatch(/\(start code at \$[0-9a-f]{4}-\$[0-9a-f]{4}; it types (run|sys\d+)\)/);
    // the debugger jumps to the PRG's load address; the built program is in it at its own addresses
    const prg = readFileSync(cmd![1]), built = readFileSync(cmd![1].replace(/\.debugger\.prg$/, '.prg'));
    expect((prg[0] | (prg[1] << 8)).toString(16).padStart(4, '0')).toBe(cmd![2]);
    const off = (built[0] | (built[1] << 8)) - (prg[0] | (prg[1] << 8));
    expect(prg.subarray(2 + off, 2 + off + built.length - 2)).toEqual(built.subarray(2));
  });

  await test.step('a breakpoint (F8) and a watch (Shift+F8) are on their lines and go to the debugger in the debug info, with the source', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '0810');
    const row = listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0810$/ }) });
    await page.keyboard.press('F8');
    await expect(toast(page, /^Breakpoint at \$0810: Mimir's Debug \(Ctrl\+F5\) stops there, and Retro Debugger when Shift\+F5 starts it/)).toBeVisible();
    await expect(row).toHaveClass(/\bbp\b/);
    await expect(row.locator('.bp-tag')).toHaveText('break');
    await page.keyboard.press('Shift+F8');
    await expect(row.locator('.watch-tag')).toHaveText('watch');
    // F8 again takes it off, and Ctrl+Z brings it back
    await page.keyboard.press('F8');
    await expect(row.locator('.bp-tag')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(row.locator('.bp-tag')).toHaveCount(1);
    // on a line that is no instruction it says why not
    await goTo(page, '3000');
    await page.keyboard.press('F8');
    await expect(toast(page, /A breakpoint goes on an instruction/)).toBeVisible();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^Retro Debugger started.* and the source, 1 breakpoint, 1 watch/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const text = await log.innerText();
    const m = /the source of (\d+) lines in its Source code view, 1 breakpoint, 1 watch \(([^)\n]*?\.debugger\.dbg)\)/.exec(text.slice(text.lastIndexOf('> Retro Debugger started')));
    expect(m, text.slice(-900)).toBeTruthy();
    expect(Number(m![1])).toBeGreaterThan(50);
    // the labels are never on its command line: they are in the debug info (and a file) next to the PRG
    expect(text.slice(text.lastIndexOf('> Retro Debugger started'))).not.toMatch(/-symbols|-debuginfo/);
    const dbg = readFileSync(m![2], 'utf8');
    expect(dbg).toContain('   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">\n      Default,$0810,\n   </Breakpoints>');
    expect(dbg).toContain('   <Watchpoints values="SEGMENT,ADDRESS,ARGUMENT">\n      Default,$0810\n   </Watchpoints>');
    expect(dbg).toMatch(/\n {6}Default,\$[0-9a-f]{4},\w+\n/);
    // the source it names is there, and the line the map gives $0810 is that instruction
    const src = /\n {6}0,([^\n]+)\n/.exec(dbg)![1], line = /\n {9}\$0810,\$[0-9a-f]{4},0,(\d+),/.exec(dbg)![1];
    expect(readFileSync(src, 'utf8').split('\n')[Number(line) - 1]).toMatch(/^\s+[a-z]{3}\b/);
    expect(existsSync(m![2].replace(/\.dbg$/, '.labels'))).toBe(true);
    await page.getByRole('tab', { name: 'Listing' }).click();
    // both taken back: the project is as it was opened (the next step opens another without being asked to save)
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await goTo(page, '0810');
    await expect(row.locator('.bp-tag, .watch-tag')).toHaveCount(0);
  });

  await test.step('C64 Debugger: -alwaysjmp, and the command palette names it', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await settings.locator('#set-debugger').selectOption('c64d');
    await settings.locator('#set-c64DebuggerPath').fill(standIn);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('F1');
    await page.keyboard.type('run in C64 Debugger');
    await expect(page.locator('.palette')).toContainText('Shift+F5');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^C64 Debugger started/)).toBeVisible({ timeout: 120_000 });
    await expect(log).toContainText(/> \S*where\.exe (?:-symbols "?[^"\n]*?\.vs"? )?-prg "?[^"\n]*?\.debugger\.prg"? -alwaysjmp/);
  });

  await test.step('a VICE snapshot: C64 Debugger gets it written as it reads one, passed to the running debugger', async () => {
    // fixtures/vsf/raster-demo.vsf is VICE 3.10's (format 2.0, a C64C): the debugger's is format 1.1, of its C64 PAL
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
    await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
    await expect(toast(page, /^Loaded raster-demo\.prg at \$0200 from a VICE 3\.10 snapshot/)).toBeVisible();
    await waitForListing(page);
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^C64 Debugger restarted the snapshot as it was taken \(PC \$08c7, \$01 = \$37\), with the built program in its RAM.*Its C64 model must be the 6569 \(C64 PAL\)/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const text = await log.innerText();
    const cmd = /> \S*where\.exe -pass (?:-symbols "?[^"\n]*?\.vs"? )?-snapshot "?([^"\n]*?\.c64d\.snap)"?/.exec(text);
    expect(cmd, text.slice(-800)).toBeTruthy();
    expect(text).toContain('Note: The snapshot is of a 8565 (C64C PAL); it is written as a 6569 (C64 PAL), the model C64 Debugger has for it');
    expect(text).toContain("Note: C64 Debugger's C64 model must be the 6569 (C64 PAL)");
    const snap = readFileSync(cmd![1]);
    expect([snap[19], snap[20]]).toEqual([1, 1]);
    expect(snap.includes(Buffer.from('DRIVECPU0'))).toBe(true);
  });

  await test.step('Retro Debugger does not read VICE\'s snapshots, and says who does', async () => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await settings.getByRole('tab', { name: 'Debuggers' }).click();
    await settings.locator('#set-debugger').selectOption('retro');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /Retro Debugger cannot restart a VICE snapshot.*C64 Debugger does/)).toBeVisible({ timeout: 120_000 });
  });
});

test('the side panel\'s sections say what they hold, start closed, stay open for the run and are closed again after a restart', async ({ page }) => {
  await waitForListing(page);
  const views = page.getByRole('navigation', { name: 'Views' });
  const sections = page.locator('.side-sec');
  const loaders = page.getByRole('region', { name: 'Loaders' });
  const toggle = loaders.getByRole('button', { name: 'Loaders' });
  /** every section of the view shown is closed: its title and what it holds, nothing more */
  const allClosed = async (count: number) => {
    await expect(sections).toHaveCount(count);
    await expect(sections.locator('.sec-toggle[aria-expanded="false"]')).toHaveCount(count);
    await expect(sections.locator('.sec-body')).toHaveCount(0);
  };
  await expect(page.getByRole('region', { name: 'Files' }).locator('.sec-sum')).toHaveText('1 file');
  await expect(page.getByRole('region', { name: 'Program start' }).locator('.sec-sum')).toHaveText('$0810');
  // Files, Program start and Memory map (the scripts have a view of their own); the VICE quicksave and Loaders, with
  // nothing in them, are names in one dimmed line under the cards (spec 14.1, Tomma sektioner)
  await allClosed(3);
  await expect(loaders).toHaveCount(0);
  const empty = emptySections(page);
  await expect(empty).toHaveText('Nothing in VICE quicksave · Loaders');
  await expect(empty.getByRole('button', { name: 'Loaders' })).toHaveAttribute('title', 'Loaders: none found: click to see why');
  // under the cards
  const map = (await page.getByRole('region', { name: 'Memory map' }).boundingBox())!;
  expect((await empty.boundingBox())!.y).toBeGreaterThan(map.y + map.height - 1);

  // a click on its name: the section in its place, open, saying why it is empty
  await empty.getByRole('button', { name: 'Loaders' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(loaders.locator('.sec-sum')).toHaveText('none found');
  await expect.poll(() => sections.evaluateAll(s => s.map(e => e.getAttribute('aria-label')))).toEqual(['Files', 'Loaders', 'Program start', 'Memory map']);
  await expect(empty).toHaveText('Nothing in VICE quicksave');
  await expect(loaders).toContainText('No fast, IRQ or tape loader found, and no KERNAL LOAD.');
  // another view and back: still open for the rest of the run
  await views.getByRole('button', { name: 'Blocks' }).click();
  await views.getByRole('button', { name: 'Explorer' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // folded up, it is a name in the line again
  await toggle.click();
  await expect(loaders).toHaveCount(0);
  await expect(empty).toHaveText('Nothing in VICE quicksave · Loaders');

  // the Pack view's sections (What to pack, Packed file, Self-extracting, Decruncher's memory, Command) are closed too
  await views.getByRole('button', { name: 'Pack' }).click();
  await allClosed(5);
  await openSection(page, 'Command');

  // a restart (the reload starts the window afresh, its saved preferences read again): every section closed again,
  // also the ones that were open
  await views.getByRole('button', { name: 'Explorer' }).click();
  await page.getByRole('region', { name: 'Program start' }).locator('.sec-toggle').click();
  await empty.getByRole('button', { name: 'Loaders' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await waitForListing(page);
  await allClosed(3);
  await expect(empty).toHaveText('Nothing in VICE quicksave · Loaders');
  await views.getByRole('button', { name: 'Pack' }).click();
  await allClosed(5);
});

test('the side panel collapses so the listing gets its room, and comes back with a view\'s button or Ctrl+Shift+B; it stays collapsed after a restart', async ({ page }) => {
  await waitForListing(page);
  const side = page.locator('aside.sidebar');
  const title = side.locator('.side-title');
  const views = page.getByRole('navigation', { name: 'Views' });
  const explorer = views.getByRole('button', { name: 'Explorer' });
  const collapse = page.getByRole('button', { name: 'Collapse side panel' });
  const width = async () => Math.round((await listing(page).boundingBox())!.width);
  await expect(explorer).toHaveAttribute('aria-pressed', 'true');
  const open = await width();

  await test.step('its button collapses it: the listing is wider by the panel, and no view\'s button is on', async () => {
    await collapse.click();
    await expect(side).toBeHidden();
    await expect(collapse).toBeHidden();
    await expect(explorer).toHaveAttribute('aria-pressed', 'false');
    // the panel (272 px) and its splitter
    await expect.poll(width).toBe(open + 276);
  });

  await test.step('a view\'s button brings it back with that view, and the listing is as wide as before', async () => {
    await views.getByRole('button', { name: 'Blocks' }).click();
    await expect(side).toBeVisible();
    await expect(title).toContainText('Blocks');
    await expect(views.getByRole('button', { name: 'Blocks' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(width).toBe(open);
  });

  await test.step('the button of the view shown collapses it, Ctrl+Shift+B too; Ctrl+B still shows the bookmarks', async () => {
    await views.getByRole('button', { name: 'Blocks' }).click();
    await expect(side).toBeHidden();
    await listing(page).click();
    await page.keyboard.press('Control+Shift+B');
    await expect(side).toBeVisible();
    await expect(title).toContainText('Blocks');
    await page.keyboard.press('Control+Shift+B');
    await expect(side).toBeHidden();
    await page.keyboard.press('Control+b');
    await expect(side).toBeVisible();
    await expect(title).toContainText('Bookmarks');
  });

  await test.step('the command palette collapses it and brings it back', async () => {
    const palette = async () => { await page.keyboard.press('Control+Shift+P'); const q = page.getByRole('textbox', { name: 'Command' }); await q.fill('Toggle side panel'); await q.press('Enter'); };
    await palette();
    await expect(side).toBeHidden();
    await expect.poll(width).toBe(open + 276);
    await palette();
    await expect(side).toBeVisible();
  });

  await test.step('collapsed, it is collapsed after a restart; the Explorer\'s button brings it back', async () => {
    await collapse.click();
    await expect(side).toBeHidden();
    await page.reload();
    await waitForListing(page);
    await expect(side).toBeHidden();
    await expect.poll(width).toBe(open + 276);
    await explorer.click();
    await expect(side).toBeVisible();
    await expect(title).toContainText('Explorer');
    await expect.poll(width).toBe(open);
  });
});

test('the inspector folds into a strip at the right edge (Settings → General): it opens over the editor when needed and folds in at a click outside it', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('aside.insp-col');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const width = async () => Math.round((await listing(page).boundingBox())!.width);
  const settings = async () => {
    await page.keyboard.press('Control+,');
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    await dialog.getByRole('tab', { name: 'General' }).click();
    return dialog;
  };
  const choose = async (mode: 'open' | 'auto') => {
    const dialog = await settings();
    await dialog.getByLabel('Inspector (the panel on the right)').selectOption(mode);
    await dialog.getByRole('button', { name: 'Save settings' }).click();
    await expect(dialog).toBeHidden();
  };
  await expect(insp).toBeVisible();
  await expect(rail).toBeHidden();
  const open = await width();

  await test.step('Settings folds it in: a strip at the right edge, and the listing gets its room', async () => {
    await choose('auto');
    await expect(insp).toBeHidden();
    await expect(rail).toBeVisible();
    await expect(rail).toHaveAttribute('aria-expanded', 'false');
    // the inspector (312 px) and its splitter, less the strip (28 px)
    await expect.poll(width).toBe(open + 288);
  });

  await test.step('a click on the strip opens it over the editor, and a click inside it keeps it open', async () => {
    await rail.click();
    await expect(insp).toBeVisible();
    await expect(rail).toHaveAttribute('aria-expanded', 'true');
    await expect(insp).toContainText('Memory map');
    expect(await width()).toBe(open + 288);
    const bytes = insp.getByRole('button', { name: 'Bytes', exact: true });
    await bytes.click();
    await expect(bytes).toHaveAttribute('aria-pressed', 'true');
    await expect(insp).toBeVisible();
  });

  await test.step('a click outside folds it in and still does what it does there: the cursor goes to the line clicked', async () => {
    await listing(page).locator('.row', { hasText: 'jsr sub_0866' }).click();
    await expect(insp).toBeHidden();
    await expect(rail).toHaveAttribute('aria-expanded', 'false');
    await expect(statusBar(page)).toContainText('$0813');
  });

  await test.step('Esc folds it in; the strip again, and the command palette, open it', async () => {
    await rail.click();
    await expect(insp).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(insp).toBeHidden();
    // Esc folded it in, and only that: the listing did not go back
    await expect(statusBar(page)).toContainText('$0813');
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Show the inspector');
    await q.press('Enter');
    await expect(insp).toBeVisible();
    await rail.click();
    await expect(insp).toBeHidden();
  });

  await test.step('a click on the start of a block, its header, opens it with that block; another header keeps it open, another line folds it in', async () => {
    await goTo(page, '$0949');
    await headerRow(page, '0949').click();
    await expect(insp).toBeVisible();
    await expect(insp).toContainText('$0949–');
    await headerRow(page, '0939').click();
    await expect(insp).toBeVisible();
    await expect(insp).toContainText('$0939–$0948');
    await listing(page).locator('.row:not(.hdr)', { has: page.locator('.adr', { hasText: /^0949$/ }) }).first().click();
    await expect(insp).toBeHidden();
  });

  await test.step('its pin keeps it open beside the editor, and its button at the top folds it in again', async () => {
    await rail.click();
    await insp.getByRole('button', { name: 'Keep the inspector open', exact: true }).click();
    await expect(rail).toBeHidden();
    await expect(insp).toBeVisible();
    await expect.poll(width).toBe(open);
    await insp.getByRole('button', { name: 'Fold in the inspector', exact: true }).click();
    await expect(insp).toBeHidden();
    await expect(rail).toBeVisible();
    await expect.poll(width).toBe(open + 288);
  });

  await test.step('folded in, it is folded in after a restart, as Settings says; Always open brings it back', async () => {
    await page.reload();
    await waitForListing(page);
    await expect(insp).toBeHidden();
    await expect(rail).toBeVisible();
    const dialog = await settings();
    await expect(dialog.getByLabel('Inspector (the panel on the right)')).toHaveValue('auto');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await choose('open');
    await expect(insp).toBeVisible();
    await expect(rail).toBeHidden();
    await expect.poll(width).toBe(open);
  });
});

test('the memory map zooms with the wheel around the pointer, a right-drag moves it and Whole map shows it all again', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const map = insp.getByRole('img', { name: /^Memory map/ });
  const tip = insp.locator('.heat-tip b');
  const whole = insp.getByRole('button', { name: 'Whole map' });
  const box = (await map.boundingBox())!;
  // whole pixels, as a mouse has them
  const at = (fx: number, fy: number) => ({ x: Math.round(box.x + box.width * fx), y: Math.round(box.y + box.height * fy) });
  /** the zoom and the first and last byte in view, as the map's label says them; null for the whole map */
  const shown = async () => {
    const m = /zoomed ×([\d.]+) on \$([0-9a-f]{4})–\$([0-9a-f]{4})$/.exec((await map.getAttribute('aria-label')) ?? '');
    return m ? { z: +m[1], first: parseInt(m[2], 16), last: parseInt(m[3], 16) } : null;
  };
  // the view is a rectangle of pages and columns
  const inView = (s: Awaited<ReturnType<typeof shown>>, a: number) => !!s && a >> 8 >= s.first >> 8 && a >> 8 <= s.last >> 8 && (a & 255) >= (s.first & 255) && (a & 255) <= (s.last & 255);
  const axis = () => insp.locator('.heat-axis span').allTextContents();
  const under = async (p: { x: number; y: number }) => { await page.mouse.move(p.x, p.y); return (await tip.textContent())!; };

  await test.step('at first the whole map, $0800–$37ff with Zoom to the loaded pages, with four addresses down its side', async () => {
    expect(await shown()).toBeNull();
    expect(await axis()).toEqual(['$0800', '$1400', '$2000', '$2c00']);
    await expect(whole).toBeHidden();
  });

  await test.step('the wheel zooms in around the pointer: the byte under it stays under it, and the inspector does not scroll', async () => {
    const p = at(0.3, 0.12), a = await under(p);
    const top = await page.locator('.insp-col').evaluate(e => e.scrollTop);
    await page.mouse.wheel(0, -200);
    await expect.poll(async () => (await shown())?.z ?? 1).toBeGreaterThan(1);
    await expect(tip).toHaveText(a);
    await expect(whole).toBeVisible();
    await expect(insp.locator('.heat-zoom')).toContainText('×');
    expect(await page.locator('.insp-col').evaluate(e => e.scrollTop)).toBe(top);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await shown())?.z).toBe(32);
    await expect(tip).toHaveText(a);
    await expect(insp.locator('.heat-zoom')).toContainText('×32');
    // close up each row has its address beside it, a page apart: the byte at the map's left edge
    const rows = (await axis()).map(t => parseInt(t.slice(1), 16));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < rows.length; i++) expect(rows[i] - rows[i - 1]).toBe(0x100);
    expect(rows[0] & 255).toBe((await shown())!.first & 255);
  });

  await test.step('a right-drag moves the map with the pointer and does not jump, on a slow machine too', async () => {
    const before = (await shown())!, p = at(0.5, 0.5), a = await under(p);
    // a slow CPU: React renders a move after the next event has come, and the byte let go over was read on the view a
    // move before (a byte or a row off, on a busy machine in the full run only)
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(p.x - 70, p.y - 40, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    // the byte grabbed is under the pointer where it was let go: the map moved two or three bytes left and a row up
    await expect(tip).toHaveText(a);
    const after = (await shown())!;
    expect((after.first & 255) - (before.first & 255)).toBeGreaterThanOrEqual(2);
    expect((after.first >> 8) - (before.first >> 8)).toBeGreaterThanOrEqual(1);
    await expect(statusBar(page)).toContainText('$0810 · start');
    await expect(page.locator('.ctx')).toBeHidden();
  });

  await test.step('a right-click that does not drag jumps there, as before', async () => {
    const p = at(0.4, 0.6), a = await under(p);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await expect(statusBar(page)).toContainText(a);
    await expect(page.locator('.ctx')).toBeHidden();
  });

  await test.step('the left button still jumps with a click and selects with a drag', async () => {
    const p = at(0.15, 0.3), q = at(0.7, 0.45), a = await under(p);
    await page.mouse.click(p.x, p.y);
    await expect(statusBar(page)).toContainText(a);
    await page.mouse.down();
    await page.mouse.move(q.x, q.y, { steps: 4 });
    const b = (await tip.textContent())!;
    await page.mouse.up();
    await expect(statusBar(page)).toContainText(`sel ${a}–${b}`);
  });

  await test.step('zoomed in, the map follows the cursor when it moves out of view', async () => {
    await goTo(page, 'charset_3000');
    await expect.poll(async () => inView(await shown(), 0x3000)).toBe(true);
    await goTo(page, 'start');
    await expect.poll(async () => inView(await shown(), 0x0810)).toBe(true);
    expect((await shown())!.z).toBe(32);
  });

  await test.step('Zoom to the loaded pages off and on keeps the zoom and what is in view', async () => {
    const before = await shown(), fit = insp.getByLabel('Zoom to the loaded pages');
    await fit.uncheck();
    await expect.poll(shown).toEqual(before);
    await fit.check();
    await expect.poll(shown).toEqual(before);
  });

  await test.step('Whole map shows it all again, and so does the wheel turned back', async () => {
    await whole.click();
    await expect(whole).toBeHidden();
    expect(await shown()).toBeNull();
    const p = at(0.5, 0.5);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -300);
    await expect(whole).toBeVisible();
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 300);
    await expect(whole).toBeHidden();
    expect(await shown()).toBeNull();
    expect(await axis()).toEqual(['$0800', '$1400', '$2000', '$2c00']);
  });
});

test('a click on a character in the inspector\'s Chars preview shows it enlarged, with its bytes; the keys step to another', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('chars preview');
  const zoom = insp.locator('.char-zoom');
  const grid = zoom.locator('.cz-grid');
  const previewAs = (name: string) => insp.getByRole('group', { name: 'Preview as' }).getByRole('button', { name, exact: true });
  /** clicks the character at a column and row of the preview (16 a row), where the canvas is now */
  const pick = async (col: number, row: number) => {
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!, cell = b.width / 16;
    await page.mouse.click(Math.round(b.x + (col + 0.5) * cell), Math.round(b.y + (row + 0.5) * cell));
  };
  const cells = () => grid.locator('i').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.c).join(''));
  const bytes = () => zoom.locator('.cz-bytes > div').allTextContents();
  // the demo font's A ($7c $c6 $c6 $fe $c6 $c6 $c6 $00): 3 where a pixel is set
  const A = ['03333300', '33000330', '33000330', '33333330', '33000330', '33000330', '33000330', '00000000'].join('');

  await test.step('the charset at $3000: its preview says what a click does, and nothing is enlarged yet', async () => {
    await goTo(page, 'charset_3000');
    await expect(canvas).toBeVisible();
    await expect(insp).toContainText('Click a character to see it enlarged.');
    await expect(zoom).toHaveCount(0);
  });

  await test.step('a click on the second character shows char $01, the A, 8 × 8 pixels beside its bytes, and frames it in the preview', async () => {
    await pick(1, 0);
    await expect(zoom).toBeVisible();
    await expect(zoom).toHaveAttribute('aria-label', 'Char $01 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3008–$300f');
    await expect(grid).toHaveAttribute('aria-label', 'Char $01, 8 by 8 pixels');
    expect(await cells()).toBe(A);
    expect(await bytes()).toEqual(['3008 7c 01111100', '3009 c6 11000110', '300a c6 11000110', '300b fe 11111110', '300c c6 11000110', '300d c6 11000110', '300e c6 11000110', '300f 00 00000000']);
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 6\.25%; top: 0%/);
    await expect(insp).not.toContainText('Click a character to see it enlarged.');
    // it has the keys, and in its block nothing says where it is
    await expect(zoom).toBeFocused();
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
  });

  await test.step('the arrows step to the character after, a row down and the one before; the listing stays where it is', async () => {
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $02 enlarged');
    expect((await bytes())[0]).toBe('3010 fc 11111100');
    await page.keyboard.press('ArrowDown');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $12 enlarged');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 12\.5%; top: 6\.25%/);
    await page.keyboard.press('ArrowLeft');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $11 enlarged');
    await expect(statusBar(page)).toContainText('$3000 · charset_3000');
    await page.keyboard.press('End');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $ff enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$37f8–$37ff');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
  });

  await test.step('the keys and the arrows step on through memory, 8 bytes at a time, past the first and last of the charset', async () => {
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $00 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3800–$3807');
    await expect(zoom.locator('.cz-where')).toHaveText('After this block: not loaded');
    // not one of the preview's: nothing is framed, and the listing stays where it is
    await expect(insp.locator('.gfx-picked')).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$3000 · charset_3000');
    await page.keyboard.press('Home');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $00 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3000–$3007');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    await expect(insp.locator('.gfx-picked')).toHaveCount(1);
    await expect(zoom.getByRole('button', { name: 'Previous character' })).toBeEnabled();
    await page.keyboard.press('ArrowLeft');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $ff enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$2ff8–$2fff');
    await expect(zoom.locator('.cz-where')).toHaveText('Before this block: Fill at $2040');
    await page.keyboard.press('ArrowUp');
    await expect(zoom.locator('.cz-head')).toContainText('$2f78–$2f7f');
    await page.keyboard.press('ArrowDown');
    await zoom.getByRole('button', { name: 'Next character' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Char $00 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3000–$3007');
    await zoom.getByRole('button', { name: 'Next character' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Char $01 enlarged');
  });

  await test.step('multicolour: 4 × 8 pixels, the bits in pairs', async () => {
    const mc = insp.getByRole('checkbox', { name: 'Multicolor' });
    // saved with the block, so it is checked once the analysis has it
    await mc.click();
    await expect(mc).toBeChecked();
    await expect(grid).toHaveAttribute('aria-label', 'Char $01, multicolor 4 by 8 pixels');
    await expect(grid.locator('i')).toHaveCount(32);
    // $7c = 01 11 11 00: light blue, white, white, the background
    expect((await cells()).slice(0, 4)).toBe('1330');
    await expect(zoom.locator('.cz-bytes > div').first().locator('i')).toHaveText(['01', '11', '11', '00']);
    await mc.click();
    await expect(mc).not.toBeChecked();
    await expect(grid.locator('i')).toHaveCount(64);
    expect(await cells()).toBe(A);
  });

  await test.step('its address goes to its bytes in the listing, and the character stays enlarged', async () => {
    await zoom.getByRole('button', { name: '$3008–$300f' }).click();
    await expect(statusBar(page)).toContainText('$3008 · charset_3000+8');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $01 enlarged');
  });

  await test.step('Esc closes it, and so does its close button; another block shows none', async () => {
    await zoom.focus();
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$3008');
    await pick(0, 1);
    await expect(zoom).toHaveAttribute('aria-label', 'Char $10 enlarged');
    await zoom.getByRole('button', { name: 'Close the enlarged character' }).click();
    await expect(zoom).toHaveCount(0);
    await pick(2, 0);
    await expect(zoom).toHaveAttribute('aria-label', 'Char $02 enlarged');
    await goTo(page, 'sine_09b5');
    await expect(zoom).toHaveCount(0);
    await goTo(page, 'charset_3000');
    await expect(canvas).toBeVisible();
    await expect(zoom).toHaveCount(0);
  });

  await test.step('the address of a character before the charset goes there, previewed as Chars with the character still enlarged', async () => {
    await pick(0, 0);
    await expect(zoom).toHaveAttribute('aria-label', 'Char $00 enlarged');
    await page.keyboard.press('ArrowLeft');
    await expect(zoom.locator('.cz-where')).toHaveText('Before this block: Fill at $2040');
    await zoom.getByRole('button', { name: '$2ff8–$2fff' }).click();
    await expect(statusBar(page)).toContainText('$2ff8');
    await expect(previewAs('Chars')).toHaveAttribute('aria-pressed', 'true');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $ff enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$2ff8–$2fff');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    // and on from there, into the charset
    await expect(zoom).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Char $00 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveText(/^After this block: charset_3000 /);
  });
});

test('a click on a sprite in the inspector\'s Sprite preview shows it enlarged, with its bytes; the keys step to another', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('sprite preview');
  const zoom = insp.locator('.sprite-zoom');
  const grid = zoom.locator('.sz-grid');
  const previewAs = (name: string) => insp.getByRole('group', { name: 'Preview as' }).getByRole('button', { name, exact: true });
  /** clicks the sprite at a column and row of the preview (`cols` a row, each 26 × 23 pixels), where the canvas is now */
  const pick = async (col: number, row: number, cols: number) => {
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!, w = b.width / cols, h = w * 23 / 26;
    await page.mouse.click(Math.round(b.x + (col + 0.5) * w), Math.round(b.y + (row + 0.5) * h));
  };
  const cells = () => grid.locator('i').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.c).join(''));
  const rows = zoom.locator('.sz-bytes > div');
  // the demo's ball at $2000 (spr_2000): 3 where a pixel is set
  const BALL = ['.........######.........', '......############......', '....################....', '...##################...',
    '..########..##########..', '..#######....#########..', '.########....##########.', '.#########..###########.',
    '.######################.', '########################', '########################', '########################',
    '.######################.', '.######################.', '.######################.', '..####################..',
    '..####################..', '...##################...', '....################....', '......############......',
    '.........######.........'].map(r => r.replace(/#/g, '3').replace(/\./g, '0')).join('');

  await test.step('the sprite at $2000: its preview says what a click does, and nothing is enlarged yet', async () => {
    await goTo(page, '$2000');
    await expect(canvas).toBeVisible();
    await expect(insp).toContainText('Click a sprite to see it enlarged.');
    await expect(zoom).toHaveCount(0);
  });

  await test.step('a click shows sprite $80 (its pointer), 24 × 21 pixels, its 21 rows of 3 bytes and the 64th, not drawn', async () => {
    await pick(0, 0, 1);
    await expect(zoom).toBeVisible();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await expect(zoom.locator('.cz-name')).toHaveAttribute('title', 'Its sprite pointer: $80 in VIC bank 0');
    await expect(zoom.locator('.cz-head')).toContainText('$2000–$203f');
    await expect(grid).toHaveAttribute('aria-label', 'Sprite $80, 24 by 21 pixels');
    expect(await cells()).toBe(BALL);
    const b = await rows.allTextContents();
    expect(b).toHaveLength(22);
    expect(b[0]).toBe('2000 00 7e 00 00000000 01111110 00000000');
    expect(b[4]).toBe('200c 3f cf fc 00111111 11001111 11111100');
    expect(b[9]).toBe('201b ff ff ff 11111111 11111111 11111111');
    expect(b[21]).toBe('203f 00 not drawn');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 0%; top: 0%; width: 100%; height: 100%/);
    await expect(insp).not.toContainText('Click a sprite to see it enlarged.');
    // it has the keys, and in its block nothing says where it is
    await expect(zoom).toBeFocused();
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
  });

  await test.step('the pointer over a row of its bytes marks that row of pixels, and over a row of pixels its bytes', async () => {
    await rows.nth(4).hover();
    await expect(zoom.locator('.sz-bytes > div.on')).toHaveText('200c 3f cf fc 00111111 11001111 11111100');
    await expect(grid.locator('i.on')).toHaveCount(24);
    expect(await grid.locator('i.on').evaluateAll(els => [...new Set(els.map(e => (e as HTMLElement).dataset.y))])).toEqual(['4']);
    const g = (await grid.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height * 10.5 / 21);
    await expect(zoom.locator('.sz-bytes > div.on')).toContainText('201e ff ff ff');
    await page.mouse.move(g.x - 40, g.y - 40);
    await expect(grid.locator('i.on')).toHaveCount(0);
  });

  await test.step('a block of one sprite: the keys and the arrows step through memory, 64 bytes at a time, past it', async () => {
    await zoom.focus();
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$2040–$207f');
    await expect(zoom.locator('.cz-where')).toHaveText('After this block: Fill at $2040');
    expect((await rows.allTextContents())[0]).toMatch(/^2040 /);
    // not one of the preview's: nothing is framed, and the listing stays where it is
    await expect(insp.locator('.gfx-picked')).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$2000');
    await page.keyboard.press('ArrowDown');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $82 enlarged');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $7f enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$1fc0–$1fff');
    await expect(zoom.locator('.cz-where')).toHaveText(/^Before this block: /);
    await page.keyboard.press('Home');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    await expect(insp.locator('.gfx-picked')).toHaveCount(1);
    await expect(zoom.getByRole('button', { name: 'Previous sprite' })).toBeEnabled();
    await zoom.getByRole('button', { name: 'Next sprite' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
  });

  await test.step('the address of a sprite past the block goes there, previewed as Sprite with the sprite still enlarged', async () => {
    await zoom.getByRole('button', { name: '$2040–$207f' }).click();
    await expect(statusBar(page)).toContainText('$2040');
    await expect(previewAs('Sprite')).toHaveAttribute('aria-pressed', 'true');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 0%; top: 0%/);
  });

  await test.step('the charset at $3000 as sprites: 32 of them, 4 a row, and the keys and the arrows step', async () => {
    await goTo(page, 'charset_3000');
    await previewAs('Sprite').click();
    await expect(canvas).toBeVisible();
    await expect(zoom).toHaveCount(0);
    await pick(1, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3040–$307f');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 25%; top: 0%/);
    await page.keyboard.press('ArrowDown');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c5 enlarged');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 25%; top: 12\.5%/);
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c6 enlarged');
    await expect(statusBar(page)).toContainText('$3000 · charset_3000');
    await page.keyboard.press('End');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $df enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$37c0–$37ff');
    // and on past the charset
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $e0 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveText(/^After this block: /);
    await page.keyboard.press('Home');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c0 enlarged');
    await zoom.getByRole('button', { name: 'Next sprite' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
  });

  await test.step('multicolour: 12 × 21 pixels, the bits in pairs', async () => {
    const mc = insp.getByRole('checkbox', { name: 'Multicolor' });
    await mc.click();
    await expect(mc).toBeChecked();
    await expect(grid).toHaveAttribute('aria-label', 'Sprite $c1, multicolor 12 by 21 pixels');
    await expect(grid.locator('i')).toHaveCount(252);
    await expect(rows.first().locator('.bits i')).toHaveCount(12);
    await mc.click();
    await expect(mc).not.toBeChecked();
    await expect(grid.locator('i')).toHaveCount(504);
  });

  await test.step('its address goes to its bytes in the listing; Esc closes it, and Chars shows none', async () => {
    await zoom.getByRole('button', { name: '$3040–$307f' }).click();
    await expect(statusBar(page)).toContainText('$3040');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
    await zoom.focus();
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$3040');
    await pick(2, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c2 enlarged');
    await zoom.getByRole('button', { name: 'Close the enlarged sprite' }).click();
    await expect(zoom).toHaveCount(0);
    await pick(3, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c3 enlarged');
    await previewAs('Chars').click();
    await expect(zoom).toHaveCount(0);
    await expect(insp.locator('.gfx-zoom')).toHaveCount(0);
    await expect(insp).toContainText('Click a character to see it enlarged.');
  });
});

test('the enlarged sprite gives its block colours, which the listing draws it in; undo and the Graphics tab\'s take them back', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('sprite preview');
  const zoom = insp.locator('.sprite-zoom');
  const row = zoom.getByRole('group', { name: 'Sprite colours' });
  const chip = (name: string) => row.getByRole('button', { name: new RegExp(`^${name}: `) });
  const palette = (name: string) => row.getByRole('group', { name: `Pick the ${name}` });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  // the RGB of a C64 colour, as the canvases and the pixels draw it
  const RGB: Record<string, string> = { black: '0,0,0', white: '255,255,255', red: '104,55,43', blue: '53,40,121' };
  /** the colour of a C64 pixel of the listing's picture of the ball at $2000 (its middle is set, its corner not) */
  const listingPixel = (x: number, y: number) => page.locator('.listing .gfx-strip.gfx-sprite canvas').first()
    .evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)].join(','), [x, y]);
  /** the colour of a pixel of the enlarged sprite (the ball's middle: row 10, column 12) */
  const zoomPixel = (i: number) => zoom.locator('.sz-grid i').nth(i).evaluate(e => getComputedStyle(e).backgroundColor.replace(/[^\d,]/g, ''));
  const MIDDLE = 10 * 24 + 12, CORNER = 0;

  await test.step('the ball at $2000 enlarged: its colours are the Graphics tab\'s, as the listing draws it', async () => {
    await goTo(page, '$2000');
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    // hires: the background and the sprite's own colour, no multicolours
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite']);
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: black');
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: white');
    await expect(row.locator('.sz-tab')).toHaveText('as the Graphics tab');
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toHaveCount(0);
    expect(await zoomPixel(MIDDLE)).toBe(RGB.white);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.white);
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.black);
  });

  await test.step('a click on the sprite\'s swatch opens the 16 colours; red is its colour here and in the listing', async () => {
    await chip('Sprite colour').click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-expanded', 'true');
    await expect(palette('sprite colour').getByRole('button')).toHaveCount(16);
    await expect(palette('sprite colour').getByRole('button', { name: 'white', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await palette('sprite colour').getByRole('button', { name: 'red', exact: true }).click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    expect(await zoomPixel(MIDDLE)).toBe(RGB.red);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.red);
    await expect(undo).toHaveAttribute('title', 'Undo: $2000-$203f: sprite colours red on black (Ctrl+Z)');
    // saved with the block: the Graphics tab's colours are a click away
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toBeVisible();
  });

  await test.step('the arrows move between the colours, not to another sprite; Esc closes the palette, not the sprite', async () => {
    const red = palette('sprite colour').getByRole('button', { name: 'red', exact: true });
    await expect(red).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(palette('sprite colour').getByRole('button', { name: 'cyan', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(palette('sprite colour').getByRole('button', { name: 'dark grey', exact: true })).toBeFocused();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await page.keyboard.press('Escape');
    await expect(row.locator('.sz-palette')).toHaveCount(0);
    await expect(chip('Sprite colour')).toBeFocused();
    await expect(zoom).toBeVisible();
  });

  await test.step('the background blue: the corner of the ball in the listing too', async () => {
    await chip('Background').click();
    await palette('background').getByRole('button', { name: 'blue', exact: true }).click();
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: blue');
    expect(await zoomPixel(CORNER)).toBe(RGB.blue);
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.blue);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.red);
  });

  await test.step('multicolour: the swatches of multicolour 1 and 2 come, and the colours stay', async () => {
    await insp.locator('.mc-row').getByRole('checkbox', { name: 'Multicolor' }).click();
    await expect(insp.locator('.mc-row').getByRole('checkbox', { name: 'Multicolor' })).toBeChecked();
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite', 'MC1', 'MC2']);
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: blue');
    await undo.click();
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite']);
  });

  await test.step('Undo takes the background back, the Graphics tab\'s colours the rest', async () => {
    await undo.click();
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: black');
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.black);
    await row.getByRole('button', { name: 'as the Graphics tab' }).click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: white');
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toHaveCount(0);
    expect(await zoomPixel(MIDDLE)).toBe(RGB.white);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.white);
    await expect(undo).toHaveAttribute('title', "Undo: $2000-$203f: the Graphics tab's colours (Ctrl+Z)");
  });
});

test('loaders: the Explorer names the loader and lists its parts, which the listing and the source mark', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const section = await openSection(page, 'Loaders');
  await expect(section).toContainText('No fast, IRQ or tape loader found, and no KERNAL LOAD.');

  // fixtures/prg/loader-demo.prg (packages/core/test/loaders.test.ts): an installer that sends drive code with M-W and
  // starts it with M-E, the drive code, and a Spindle 3 resident page at $0c00 that the program calls
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/loader-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded loader-demo.prg at $0801')).toBeVisible();
  const spindle = section.getByLabel('Spindle (lft)');
  await expect(spindle).toContainText('2-bit + ATN, synchronous; one resident page that the program calls with jsr, the VIC bank set through $dd02');
  await expect(spindle.locator('li')).toHaveText([/installer$/, /drive command$/, /drive command$/, /^\$0c00–\$0cff\s*on the C64$/, /^\$3000–\$302[0-9a-f]\s*drive code$/]);
  await expect(spindle.getByRole('button', { name: '$0c00–$0cff' })).toHaveAttribute('title', 'resident page (jsr here to load the next part)\nClick to go there');

  await test.step('a part goes to the listing, where it is marked', async () => {
    await spindle.getByRole('button', { name: '$0c00–$0cff' }).click();
    await expect(statusBar(page)).toContainText('$0c00');
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle (lft): resident page (jsr here to load the next part) ====' })).toBeVisible();
    await expect(listing(page).locator('.row.hdr .hdr-loader').first()).toHaveText('Spindle');
    await spindle.getByRole('button', { name: /^\$3000–/ }).click();
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle (lft): code for the 1541' })).toBeVisible();
  });

  await test.step('the analysis log says it too, and the build still verifies', async () => {
    await page.getByRole('tab', { name: 'Analysis log' }).click();
    await expect(page.locator('.loglist .logrow', { hasText: 'Loader: Spindle (lft): 2-bit + ATN' })).toBeVisible();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('the Spindle script: a tab when Pefchain drivers are in memory, a row per script line that goes to its driver', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);

  // fixtures/prg/spindle-demo.prg (packages/core/test/spindle.test.ts): the drivers pefchain 3.1 built for five small
  // parts, `space`, `f0 = 05`, `| f0 = 20`, `-`, `@` and its blank part that stays
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/spindle-demo.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded spindle-demo.prg at $0400')).toBeVisible();
  // the drivers are in the program, not on a mounted disk: the tab is not marked as a disk's script
  await expect(page.getByRole('tab', { name: /Spindle script/ })).not.toHaveClass(/disk-script/);
  await page.getByRole('tab', { name: /Spindle script/ }).click();
  await expect(page.getByRole('tab', { name: /Spindle script/ })).toContainText('6');
  const table = page.getByRole('table', { name: 'Spindle script' });
  await expect(table.locator('tbody td.script-line')).toHaveText(['part1.pef space', 'part2.pef f0 = 05', '| f0 = 20', 'part3.pef -', 'part4.pef @', '- stay']);
  await expect(table.locator('tbody tr').nth(1).locator('td').last()).toHaveText('its | line');
  await expect(table.locator('tbody tr').last().locator('td').last()).toHaveText('the end of the demo');

  await test.step('a row goes to its driver, marked in the listing; a routine goes to the routine', async () => {
    await table.locator('tbody tr').nth(3).locator('td').first().click();
    await expect(statusBar(page)).toContainText('$1201 · part3_driver');
    await expect(listing(page).locator('.row .syn-comment.mark', { hasText: '// ==== Spindle part 3: its driver (script line "part3.pef -") ====' })).toBeVisible();
    await table.locator('tbody tr').nth(4).getByRole('button', { name: 'part4_fadeout' }).click();
    await expect(statusBar(page)).toContainText('$1314 · part4_fadeout');
  });

  await test.step('it copies the script as Pefchain reads it, and the build still verifies', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the Spindle script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(text.split('\n').slice(2, 4)).toEqual([
      'part1.pef     space      # driver $108c: prepare $1000, setup $1001, irq $1006, fadeout $1013, cleanup $1015; loads',
      'part2.pef     f0 = 05    # driver $1115: setup $1100, irq $1105, main $1112',
    ]);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('a program without drivers has no such tab, and the panel goes back to the log', async () => {
    await page.getByRole('tab', { name: /Spindle script/ }).click();
    await page.getByRole('button', { name: 'Demo', exact: true }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Analysis log/ })).toHaveAttribute('aria-selected', 'true');
  });
});

test('a mounted Spindle 3 disk: its load script in the Spindle script tab, each chunk opened as a PRG, all added and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/spindle-demo.d64 (packages/core/test/spindle-disk.test.ts): 4 jobs, labels 01, 02 and 1f, a jump after
  // the last one, and the boot program going to $0800
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/spindle-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted spindle-demo.d64: "SPINDLE DEMO", 1 file, a Spindle 3 disk with 4 jobs')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Spindle 3 disk: 4 jobs the loader reads, not files');

  await test.step('the panel marks the tab of the disk\'s load script, so it is seen', async () => {
    const tab = page.getByRole('tab', { name: /Spindle script/ });
    await expect(tab).toHaveClass(/disk-script/);
    await expect(tab).toHaveAttribute('title', 'Read from the mounted disk spindle-demo.d64');
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    await expect(tab).toBeInViewport();
    // in the accent while it is not open, unlike the other tabs not open
    const color = (name: RegExp) => page.getByRole('tab', { name }).evaluate(e => getComputedStyle(e).color);
    expect(await color(/Spindle script/)).not.toBe(await color(/^Messages/));
  });

  await test.step('the Explorer opens the load script, a row per chunk', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.spindle-head').first()).toContainText('Load script of spindle-demo.d64 (Spin, Spindle 3): 4 jobs, 6 chunks');
    const table = page.getByRole('table', { name: 'Spindle load script' });
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['job01_0800.bin', 'job01_1000.bin', 'job02_4000.bin', 'job02_6000.bin', 'job03_2000.bin', 'job04_cf00.bin']);
    await expect(table.locator('tbody tr').nth(4).locator('td').first()).toHaveText('302:1f:');
    await expect(table.locator('tbody tr').nth(5).locator('td').nth(4)).toHaveText('then jumps to $307a · loads under I/O');
  });

  await test.step('a row opens its chunk as a PRG, + adds one', async () => {
    const table = page.getByRole('table', { name: 'Spindle load script' });
    await table.getByRole('row', { name: /job01_0800/ }).click();
    await expect(toast(page, 'Loaded job01_0800.prg at $0800')).toBeVisible();
    // the chunk in the project is marked in the script
    await expect(inProject(table, 4)).toHaveText(['job01_0800.bin']);
    await table.getByRole('button', { name: 'Add job02_4000.bin to this project' }).click();
    await expectFiles(page, ['job01_0800.prg', 'job02_4000.prg']);
    await expect(inProject(table, 4)).toHaveText(['job01_0800.bin', 'job02_4000.bin']);
    await expect(listing(page).locator('.row', { hasText: 'sta VIC_BORDER_COLOR' }).first()).toBeVisible();
  });

  await test.step('it copies the script as Spin reads it', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the load script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(text.split('\n').slice(2, 6)).toEqual(['# spin -e 0800', '', 'job01_0800.bin     0800    # $0800-$080a, 11 bytes', 'job01_1000.bin     1000    # $1000-$1257, 600 bytes']);
  });

  await test.step('Export files to project needs a project: the work becomes one, then a source per job in a folder named after the disk', async () => {
    const dialog = page.getByRole('dialog', { name: 'Export files to project needs a project' });
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(dialog).toContainText('Export files to project writes the 4 sources of spindle-demo.d64 in a folder of the project, spindle-demo. The work becomes the project first, as Save makes it one.');
    await expect(dialog).toContainText('Moves there: the project (its files, labels, comments, bookmarks and patches)');
    // Cancel leaves the work as it was
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^No project/ })).toBeVisible();
    // the project is named after the disk, and goes where the user picks
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(dialog.getByLabel('Name')).toHaveValue('spindle-demo');
    const parent = join(workDir, 'projects'), dir = join(parent, 'spindle-demo'), out = join(dir, 'spindle-demo');
    mkdirSync(parent, { recursive: true });
    await stubDialogs(app, { open: [parent] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await dialog.getByRole('button', { name: 'Create project and export the files' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, `Created the project spindle-demo in ${dir}: the work is saved there`)).toBeVisible();
    await expect(toast(page, `Exported 4 sources of spindle-demo.d64 to ${out}, 2 of them with the files one load call loads, each in a segment written as its own PRG: every one assembles to the same bytes again`)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Project spindle-demo' })).toBeVisible();
    // the project's listing stays as it was
    await expectFiles(page, ['job01_0800.prg', 'job02_4000.prg']);
    expect(readdirSync(out).sort()).toEqual(['include', 'job01.asm', 'job02.asm', 'job03.asm', 'job04.asm', 'original']);
    const job02 = readFileSync(join(out, 'job02.asm'), 'utf8').split('\n');
    expect(job02[0]).toBe('// job02 — job 2 of spindle-demo.d64, re-assembled by Mimir Studio · Kick Assembler 5.x');
    expect(job02.filter(l => l.startsWith('.file'))).toEqual(['.file [name="job02_4000.prg", segments="Job02_4000"]', '.file [name="job02_6000.prg", segments="Job02_6000"]']);
    expect(job02.filter(l => l.startsWith('#import'))).toEqual(['#import "include/c64-hardware.asm"']);
    expect(readdirSync(join(out, 'original')).sort()).toEqual(['job01_0800.prg', 'job01_1000.prg', 'job02_4000.prg', 'job02_6000.prg', 'job03.prg', 'job04.prg']);
    expect(existsSync(join(out, 'include', 'c64-hardware.asm'))).toBe(true);
  });

  await test.step('Save files… saves every chunk as the script names it and as a PRG, with the script', async () => {
    const out = join(workDir, 'spindle-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 6 chunks of spindle-demo\.d64's jobs to .*, and spindle-demo-spin\.txt, the load script Spin reads$/)).toBeVisible();
    const names = ['job01_0800', 'job01_1000', 'job02_4000', 'job02_6000', 'job03_2000', 'job04_cf00'];
    expect(readdirSync(out).sort()).toEqual([...names.flatMap(n => [`${n}.bin`, `${n}.prg`]), 'spindle-demo-spin.txt'].sort());
    const bin = readFileSync(join(out, 'job01_1000.bin')), prg = readFileSync(join(out, 'job01_1000.prg'));
    expect(bin.length).toBe(600);
    expect([...prg.subarray(0, 2)]).toEqual([0x00, 0x10]);
    expect(prg.subarray(2)).toEqual(bin);
    expect(readFileSync(join(out, 'spindle-demo-spin.txt'), 'utf8').split('\n')).toContain('job01_1000.bin     1000    # $1000-$1257, 600 bytes');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Spindle script/ })).toHaveCount(0);
  });
});

test('a Spindle job whose code plays a PETSCII animation: the file with its frames is labelled, and not called packed', async ({ app, page }) => {
  // fixtures/d64/petscii-anim.d64 (packages/core/test/petscii-anim.test.ts): job 2 holds the stream at $8000, the tables
  // at $9000/$9100 and the code at $c000; 12 frames, "MIMIR" sliding in (8) and flashing (4)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/petscii-anim.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted petscii-anim\.d64: .*a Spindle 3 disk with 2 jobs/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
  const table = page.getByRole('table', { name: 'Spindle load script' });
  const cell = (row: number, col: number) => table.locator('tbody tr').nth(row).locator('td').nth(col);

  await test.step('the script says which job plays an animation, and labels the file that holds its frames', async () => {
    await expect(cell(1, 4)).toHaveText(/^PETSCII animation, not packed: 12 frames \(\$8000–\$80[0-9a-f]{2}\) for the player at \$c0[0-9a-f]{2}$/);
    // the stream's chunk alone: not the part before, the tables or the code
    await expect(table.locator('.spin-anim')).toHaveCount(1);
    await expect(cell(1, 3)).toHaveText('job02_8000.binanimation');
    await expect(cell(1, 3).locator('.spin-anim')).toHaveAttribute('title', /^job02_8000\.bin is animation data, not packed: it holds a PETSCII animation of 12 frames \(\$8000–\$80[0-9a-f]{2}\) that the player at \$c0[0-9a-f]{2} in the same job draws on the screen/);
    await expect(table.getByRole('button', { name: /^Open job/ })).toHaveCount(0);
    await expect(table.getByRole('button', { name: /PETSCII animation/ })).toHaveCount(0);
  });

  await test.step('the file opened: the bar says what it is, and nothing calls it packed', async () => {
    await table.locator('tbody tr').nth(1).click();
    await expectFiles(page, ['job02_8000.prg']);
    await expect(page.locator('.anim-data-bar')).toContainText(/^job02_8000\.prg is animation data, not packed: it holds a PETSCII animation of 12 frames \(\$8000–\$80[0-9a-f]{2}\) that the player at \$c0[0-9a-f]{2} in the same job draws on the screen, a frame each time it is called; nothing unpacks it, the player reads it frame by frame\. There is nothing to unpack\.$/);
    await expect(page.locator('.pack-bar')).toHaveCount(0);
  });

  await test.step('Graphics has no Animations view', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.locator('.gfxv');
    await expect(view.getByRole('button', { name: 'Characters' })).toBeVisible();
    await expect(view.getByRole('button', { name: 'Animations' })).toHaveCount(0);
  });
});

test('Spindle jobs that are animation data another job\'s player stores frame by frame: said so, and not called packed', async ({ app, page }) => {
  // fixtures/d64/store-anim.d64 (packages/core/test/store-anim.test.ts): job 1 holds the player at $2000 (the shape of
  // Bliss Machine's), its tables and the code that points it at $5000; jobs 2 and 3 the stream, 60 frames
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/store-anim.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted store-anim\.d64: .*a Spindle 3 disk with 3 jobs/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.locator('.disk-spindle').getByRole('button', { name: 'Load script' }).click();
  const table = page.getByRole('table', { name: 'Spindle load script' });
  const notes = (row: number) => table.locator('tbody tr').nth(row).locator('td').nth(4);

  await test.step('the script says which jobs are animation data, and which job plays them', async () => {
    await expect(notes(0)).toHaveText('its player at $2000 plays the animation data in jobs 2–3 (60 frames)');
    await expect(notes(3)).toHaveText(/^animation data, not packed: frames 1–(\d+) of 60 for the player at \$2000 \(job 1\)$/);
    await expect(notes(4)).toHaveText(/^animation data, not packed: frames \d+–60 of 60 for the player at \$2000 \(job 1\)$/);
    // each file that holds frames is labelled: the chunks of jobs 2 and 3, not the player's
    await expect(table.locator('tbody tr').filter({ has: page.locator('.spin-anim') }).locator('td:nth-child(4)')).toHaveText(['job02_5000.binanimation', /^job03_[0-9a-f]{4}\.binanimation$/]);
  });

  await test.step('a chunk of the stream opened: the bar says what it is, and nothing calls it packed', async () => {
    await table.locator('tbody tr').nth(3).click();
    await expectFiles(page, ['job02_5000.prg']);
    const bar = page.locator('.anim-data-bar');
    await expect(bar).toContainText(/^job02_5000\.prg is animation data, not packed: it holds frames 1–\d+ of the 60 that the player at \$2000 \(job 1\) stores into \$0400–\$07ff, \$d800–\$dbff, a frame each time it is called\. The stream is \$5000–\$5[0-9a-f]{3} in jobs 2–3; nothing unpacks it, the player reads it frame by frame\. There is nothing to unpack\.$/);
    await expect(page.locator('.pack-bar')).toHaveCount(0);
    await page.locator('.titlebar').getByRole('button', { name: 'Analysis overview', exact: true }).click();
    const overview = page.getByRole('dialog', { name: 'Analysis overview' });
    await expect(overview.getByRole('region', { name: 'Animation data' })).toContainText(/^Animation datajob02_5000\.prg is animation data, not packed: it holds frames 1–\d+ of the 60/);
    await expect(overview.getByRole('region', { name: /packed|packing/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await bar.getByRole('button', { name: 'Dismiss the animation data notice' }).click();
    await expect(bar).toHaveCount(0);
  });
});

test('a mounted Bitfire disk: its files in the Bitfire script tab, unpacked, and d64write\'s command line; all saved', async ({ app, page, workDir }) => {
  // fixtures/d64/bitfire-demo.d64 (packages/core/test/bitfire-disk.test.ts): the raster demo packed with an end, a table
  // that is not packed, and a file packed in place that unpacks to $2ed4-$2fff
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/bitfire-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted bitfire-demo.d64: "BITFIRE DEMO", 2 files, a Bitfire disk with 3 files of its own')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Bitfire disk: 3 files the loader reads, not in the directory');
  const table = page.getByRole('table', { name: 'Bitfire files' });

  await test.step('the Explorer opens the tab, a row per file in the order they load', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Bitfire script' }).click();
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of bitfire-demo.d64 (Bitfire 1.2 or later, side 1): 3 files, 2 unpacked');
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['file00_0801.lz', 'file01_4000.lz', 'file02_2ed4.lz']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '—', '$2ed4–$2fff']);
    await expect(table.locator('tbody tr').nth(1).locator('td').nth(1)).toHaveText('$4000–$40ff');
    await expect(table.locator('tbody tr').nth(1).locator('td').nth(5)).toHaveText(/^not packed · from 1\/\d+ byte \d+$/);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(5)).toContainText('packed with dali, in place');
  });

  await test.step('a row opens its file unpacked, as a PRG where it unpacks to; + adds one as it loads', async () => {
    await table.getByRole('row', { name: /file00_0801/ }).click();
    await expect(toast(page, 'Loaded file00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'jsr music.init' }).first()).toBeVisible();
    await expect(inProject(table, 5)).toHaveText(['file00_0801.lz']);
    await table.getByRole('button', { name: 'Add file01_4000.lz to this project' }).click();
    await expectFiles(page, ['file00_0801.prg', 'file01_4000.prg']);
    await expect(inProject(table, 5)).toHaveText(['file00_0801.lz', 'file01_4000.lz']);
  });

  await test.step('it copies d64write\'s command line, each file in a comment above it', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the d64write command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('# d64write command line, rebuilt by Mimir Studio from bitfire-demo.d64 (Bitfire 1.2 or later): 3 files on side 1.');
    expect(text).toContain('#   file01_4000.lz   loads at $4000-$40ff (256 bytes), not packed');
    expect(text.slice(text.indexOf(''))).toEqual(['', 'd64write -c bitfire-demo.d64 -h "bitfire demo" -i bf --side 1 \\', '  --boot boot.prg \\',
      '  -b file00_0801.lz \\', '  -b file01_4000.lz \\', '  -b file02_2ed4.lz \\', '  -s note.prg']);
  });

  await test.step('Save files… saves every file as it is on the disk (the .lz d64write takes) and unpacked, with the command line', async () => {
    const out = join(workDir, 'bitfire-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of bitfire-demo\.d64 to .* \(2 of them unpacked as well\), and bitfire-demo-d64write\.sh, d64write's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bitfire-demo-d64write.sh', 'file00_0801.lz', 'file00_0801.prg', 'file01_4000.lz', 'file02_2ed4.lz', 'file02_2ed4.prg']);
    // the raster demo, as it was before it was packed
    expect(readFileSync(join(out, 'file00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect([...readFileSync(join(out, 'file01_4000.lz')).subarray(0, 2)]).toEqual([0x00, 0x40]);
    expect(readFileSync(join(out, 'bitfire-demo-d64write.sh'), 'utf8').split('\n')).toContain('  -b file02_2ed4.lz \\');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Bitfire script/ })).toHaveCount(0);
  });
});

test('a mounted Pirate Slayer disk: the files outside its directory in the Pirate Slayer tab, opened decoded and re-assembled, and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/pirateslayer-demo.d64 (packages/core/test/pirateslayer.test.ts): EA and LOADER with the boot's text, the
  // raster demo on 3/0 and a sine table on 9/0, both stored XOR $EA as EA's loader reads them
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/pirateslayer-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted pirateslayer-demo.d64: "ELECTRONIC ARTS", 2 files; Pirate Slayer V2 (Electronic Arts): no key track (a D64 has none: the check fails); boot EA → LOADER; 2 files outside the directory')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Pirate Slayer: a D64 has no key track: the boot fails its check; boot EA → LOADER; 2 files outside the directory');
  const table = page.getByRole('table', { name: 'Pirate Slayer files' });

  await test.step('the Explorer opens the tab, a row per file in disk order', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Pirate Slayer' }).click();
    await expect(page.getByRole('tab', { name: /Pirate Slayer/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('Files outside the directory: 2');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('stored XOR $EA on the disk');
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['3/0', '9/0']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['t3s0_0801.prg', 't9s0_4000.prg']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '$4000–$40ff']);
    await expect(table.locator('tbody tr').first().locator('td').nth(5)).toHaveText('the first file: the drive sends it as soon as it has found the key, and the boot starts it at its load address · XOR $EA');
  });

  await test.step('a row opens its file decoded, as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /t3s0_0801/ }).click();
    await expect(toast(page, 'Loaded t3s0_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was stored XOR $EA
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'jsr music.init' }).first()).toBeVisible();
    await expect(inProject(table, 5)).toHaveText(['t3s0_0801.prg']);
    await table.getByRole('button', { name: 'Add t9s0_4000.prg to this project' }).click();
    await expectFiles(page, ['t3s0_0801.prg', 't9s0_4000.prg']);
    await expect(inProject(table, 5)).toHaveText(['t3s0_0801.prg', 't9s0_4000.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file decoded, with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Pirate Slayer/ }).click();
    const out = join(workDir, 'pirateslayer-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 2 files of pirateslayer-demo\.d64 to .*, decoded, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['files.txt', 't3s0_0801.prg', 't9s0_4000.prg']);
    expect(readFileSync(join(out, 't3s0_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe('; Pirate Slayer files of pirateslayer-demo.d64, read by Mimir Studio: 2 files outside the directory.');
    expect(list[4]).toMatch(/^t9s0_4000\.prg {6}; 9\/0, 2 blocks, loads at \$4000-\$40ff \(256 bytes\), XOR \$ea: /);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Pirate Slayer/ })).toHaveCount(0);
  });
});

test('a mounted Para-Protect disk: its loader\'s files, a page past track 35 and a game\'s own files in the Para-Protect tab, opened, re-assembled and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/paraprotect-demo.g64 (packages/core/test/paraprotect.test.ts): a boot with Para-Protect's loader stub
  // and a table of one request, the raster demo from $0800 on 21/0 on (data blocks marked with their sector's number),
  // a page on 40/14 that calls itself at $45xx, and SINE in a directory of the game's own on 11/0 (no SYNC before data)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/paraprotect-demo.g64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted paraprotect-demo.g64: "PARA" (G64), 1 file; Para-Protect V2 1987 (Paranoid): boot "PARA" at $0400; 1 loader file (data blocks marked with their sector number); 1 page past track 35; 1 file in the game\'s own directory (11/0) (the Para-Protect tab)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Para-Protect: the boot's loader reads 1 file by track and sector, the game 1 page past track 35; 1 file in the game's own directory at 11/0");
  const table = page.getByRole('table', { name: 'Para-Protect files' });

  await test.step('the Explorer opens the tab: the boot, the drive\'s loader and a row per file', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Para-Protect' }).click();
    await expect(page.getByRole('tab', { name: /Para-Protect/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ps-notes')).toContainText('Its loader stub (at $0440, copied to $02ae) takes the request X from a table: 1 request.');
    await expect(page.locator('.ps-notes')).toContainText("here the sector's number, not the $07 the DOS wants");
    await expect(page.locator('.ps-notes')).toContainText("The game's own directory is at 11/0");
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['Loader', 'Page', "Game's"]);
    await expect(table.locator('tbody tr td:nth-child(2)')).toHaveText(['21/0', '40/14', '11/1']);
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['$0800–$37ff', '$4500–$45ff', '$4000–$40ff']);
    await expect(table.locator('tbody tr td:nth-child(6)')).toHaveText(['t21s0_0800.prg', 't40s14_4500.prg', 'SINE.prg']);
  });

  await test.step('a row opens its file as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /SINE\.prg/ }).click();
    await expect(toast(page, 'Loaded SINE.prg at $4000')).toBeVisible();
    await expect(inProject(table, 6)).toHaveText(['SINE.prg']);
    await table.getByRole('button', { name: 'Add t21s0_0800.prg to this project' }).click();
    await expectFiles(page, ['SINE.prg', 't21s0_0800.prg']);
    await expect(inProject(table, 6)).toHaveText(['t21s0_0800.prg', 'SINE.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Para-Protect/ }).click();
    const out = join(workDir, 'paraprotect-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of paraprotect-demo\.g64 to .*, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['SINE.prg', 'files.txt', 't21s0_0800.prg', 't40s14_4500.prg']);
    const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
    const loader = readFileSync(join(out, 't21s0_0800.prg'));
    expect(loader.subarray(0, 3)).toEqual(Buffer.from([0x00, 0x08, 0x00]));
    expect(loader.subarray(3, 3 + demo.length - 2)).toEqual(demo.subarray(2));
    expect(readFileSync(join(out, 'SINE.prg')).subarray(0, 2)).toEqual(Buffer.from([0x00, 0x40]));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe('; Para-Protect files of paraprotect-demo.g64, read by Mimir Studio: 3 files the directory does not list.');
    expect(list[3]).toMatch(/^t21s0_0800\.prg +; 21\/0, 48 sectors, loads at \$0800-\$37ff \(12288 bytes\): the boot's request 0/);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Para-Protect/ })).toHaveCount(0);
  });
});

test('a mounted Disk-Speed disk: the boot, the drive code\'s key and the files of its table in the Disk-Speed tab, opened, re-assembled and saved', async ({ app, page, workDir }) => {
  // fixtures/d64/diskspeed-demo.d64 (packages/core/test/diskspeed.test.ts): a boot at $0308 that decodes a B-E 2 0 14 0
  // and a call of $033c when two files are left, drive code at 14/0 whose checks 14/3 and 14/14 have error 5 (the key),
  // the next stage on 36/11 and 36/1, and a table at 14/4 of the raster demo, a sine table and the hook, inverted
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/diskspeed-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted diskspeed-demo\.d64: "DISKSPEED DEMO", 1 file; Disk-Speed \(Morse Technology\): 3 files from the table at 14\/4, the program starting at \$0810; .* \(the Disk-Speed tab\)$/)).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Disk-Speed: the loader's table at 14/4 has 3 files the directory does not list; the key $05 from the checksum errors of 14/3 and 14/14");
  const table = page.getByRole('table', { name: 'Disk-Speed files' });

  await test.step('the Explorer opens the tab: the boot, the drive code and a row per file', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Disk-Speed' }).click();
    await expect(page.getByRole('tab', { name: /Disk-Speed/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.ps-notes')).toContainText('sends B-E 2 0 14 0, so the DOS reads 14/0 into $0500 and runs it. Between files it calls $033c (JSR) when 2 files are left.');
    await expect(page.locator('.ps-notes')).toContainText('has the DOS read 14/3 (status $05) and 14/14 (status $05): their wrong checksums are the key, $05');
    await expect(page.locator('.ps-notes')).toContainText('11 sectors on each time round a track of 21, the next track down');
    await expect(page.locator('.ps-notes')).toContainText("Its text (in the BAM): THIS DEMO USES THE 'DISK-SPEED' LOADING SYSTEM");
    await expect(table.locator('tbody tr td:nth-child(2)')).toHaveText(['DEMO.prg', 'SINE.prg', 'HOOK.prg']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['14/15', '12/18', '12/8']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$0801–$37ff', '$4000–$40ff', '$033c–$0345']);
  });

  await test.step('a row opens its file as a PRG at its load address; + adds one; the source builds the same bytes', async () => {
    await table.getByRole('row', { name: /SINE\.prg/ }).click();
    await expect(toast(page, 'Loaded SINE.prg at $4000')).toBeVisible();
    await expect(inProject(table, 2)).toHaveText(['SINE.prg']);
    await table.getByRole('button', { name: 'Add DEMO.prg to this project' }).click();
    await expectFiles(page, ['SINE.prg', 'DEMO.prg']);
    await expect(inProject(table, 2)).toHaveText(['DEMO.prg', 'SINE.prg']);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('Save files… saves every file as the C64 gets it with files.txt; Copy list copies that list', async () => {
    await page.getByRole('tab', { name: /Disk-Speed/ }).click();
    const out = join(workDir, 'diskspeed-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of diskspeed-demo\.d64 to .*, as the C64 gets them, and files\.txt that lists them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['DEMO.prg', 'HOOK.prg', 'SINE.prg', 'files.txt']);
    expect(readFileSync(join(out, 'DEMO.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'HOOK.prg')).subarray(0, 2)).toEqual(Buffer.from([0x3c, 0x03]));
    const list = readFileSync(join(out, 'files.txt'), 'utf8').split('\r\n');
    expect(list[0]).toBe("; Disk-Speed files of diskspeed-demo.d64, read by Mimir Studio: 3 files of the loader's table at 14/4 (the directory lists only the boot).");
    expect(list[3]).toMatch(/^DEMO\.prg +; 14\/15, 48 sectors, loads at \$0801-\$37ff \(12287 bytes\): 47 whole sectors and 255 bytes of one more, inverted on the disk/);
    await page.getByRole('button', { name: 'Copy list' }).click();
    await expect(toast(page, 'Copied the file list')).toBeVisible();
    expect((await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n')).toEqual(list.slice(0, -1));
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Disk-Speed/ })).toHaveCount(0);
  });
});

test('a mounted disk with Ocean\'s disk loader: how it starts and its copy protection\'s sector in the Explorer, the loader file with its drive code at $0600', async ({ app, page }) => {
  // fixtures/d64/ocean-demo.d64 (packages/core/test/ocean-disk.test.ts): the boot LOADER over the KERNAL's vectors,
  // the loader file F (the second version) with its check of sector 22/10, which has a data checksum error in the
  // image's error bytes, a picture, the raster demo as the game and a file that keeps the loader
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/ocean-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  const summary = '"LOADER" starts through CHROUT\'s vector ($0363) and loads "F", which loads "PICCY" and "GAME"; its copy protection\'s sector 22/10 has the read error it wants on this image (error 23); "LAY" keeps the loader too';
  await expect(toast(page, `Mounted ocean-demo.d64: "OCEAN DEMO", 5 files; Ocean's disk loader (the second version): ${summary}`)).toBeVisible();
  await openSection(page, 'Disk');
  // the files are the directory's own: no tab for the disk, a line in the Explorer
  await expect(page.getByRole('list', { name: 'Files on ocean-demo.d64' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.locator('.disk-spindle')).toHaveText(new RegExp(`^Ocean's disk loader: the second version: ${summary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*Loader file$`));

  await test.step('Loader file opens the file with the loader: the Explorer names it, with its parts', async () => {
    const button = page.locator('.disk-spindle').getByRole('button', { name: 'Loader file' });
    await expect(button).toHaveAttribute('title', 'Open "F", the file with the loader: its drive code is in the Drive code tab');
    await button.click();
    await expect(toast(page, 'Loaded F.prg at $1000')).toBeVisible();
    const loader = page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel("Ocean's disk loader (Ocean/Imagine)");
    await expect(loader).toBeVisible();
    await expect(loader).toContainText("a fast loader for the disk's own files, behind a copy protection");
    await expect(loader.locator('li')).toHaveText([/installer$/, /drive command$/, /^\$106a–\$115c\s*drive code$/, /drive command$/, /installer$/, /^\$118d–\$1264\s*on the C64$/]);
  });

  await test.step('the Drive code tab has the drive code where it runs in the 1541, at $0600, and the same bytes again', async () => {
    await page.getByRole('tab', { name: 'Drive code' }).click();
    await expect(page.locator('.drive-check')).toHaveText('Re-assembles to the same 243 bytes');
    await expect(page.locator('.drive .monaco-editor')).toContainText('$106a-$115c  runs at $0600-$06f2');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('the boot file is the loader\'s too', async () => {
    await page.getByRole('list', { name: 'Files on ocean-demo.d64' }).getByRole('listitem').filter({ hasText: 'LOADER' }).click();
    await expect(toast(page, 'Loaded LOADER.prg at $0316')).toBeVisible();
    const loader = page.getByRole('region', { name: 'Loaders', exact: true }).getByLabel("Ocean's disk loader (Ocean/Imagine)");
    await expect(loader.locator('li')).toHaveText([/^\$0363–\$0394\s*installer$/]);
  });

  await test.step('ejecting the disk takes the line away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.locator('.disk-spindle')).toHaveCount(0);
  });
});

test('a tape in the datasette: its files in the Explorer and the Tape tab, TapeTool\'s command lines, the boot file with its header, Build & Run and Sindri reading the tape', async ({ app, page, workDir }) => {
  // fixtures/tap/mimir-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose loader, in the tape buffer,
  // reads the raster demo (TapeTool's TinyHeader format) from the tape and starts it; a sine table in two blocks in
  // reverse order and a file of RLE packed blocks after it. VICE is not started: a Windows program stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/mimir-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on mimir-demo.tap' });

  await test.step('the Explorer lists its files in tape order, with where each starts', async () => {
    await expect(page.getByRole('region', { name: 'Tape' }).locator('.sec-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MIMIR TAPE"\s*\+header\s*PRG/, /0:\d\d\s*TinyHeader file\s*TapeTool/, /0:\d\d\s*file 1\s*TapeTool/, /0:\d\d\s*file 2\s*TapeTool/]);
    await expect(page.locator('.disk-spindle')).toContainText('TapeTool tape: 3 turbo files its boot loader reads');
    await expect(page.locator('.side-inner')).toContainText('4 files · TAP v1 · in the datasette on Build & Run');
  });

  await test.step('the Tape tab: every file, a row opens one; TapeTool\'s command lines', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'TapeTool script' }).click();
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveAttribute('aria-selected', 'true');
    const table = page.getByRole('table', { name: 'Tape files' });
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['"MIMIR TAPE"', 'TinyHeader file', 'file 1', 'file 2']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0801–$37ff', '$4000–$41ff', '$5000–$5257']);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toHaveText('name byte 1, 2 blocks, in random order');
    await expect(table.locator('tbody tr').nth(3).locator('td').nth(6)).toHaveText('name byte 2, 3 blocks (3 RLE packed)');
    await table.getByRole('row', { name: /TinyHeader file/ }).click();
    await expect(toast(page, 'Loaded tinyheader.prg at $0801')).toBeVisible();
    await expect(inProject(table, 4)).toHaveText(['TinyHeader file']);
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the TapeTool command lines')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text.filter(l => !l.startsWith('rem'))).toEqual([
      'TapeTool.exe wn "mimir-demo.tap" ocb1 "boot.bin" $2a7 0 16 16 187 187 280 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$c0 otft "tinyheader.prg" c',
      'TapeTool.exe n 1 w "mimir-demo.tap" a otl$40 otfb "file1.prg" 1 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$40 otfbr "file2.prg" 2 c',
      'TapeTool.exe w "mimir-demo.tap" a otl$40 c',
    ]);
  });

  await test.step('Save files… saves every file, boot.bin and build.bat', async () => {
    const out = join(workDir, 'tape-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 6 files of mimir-demo\.tap to .*: build\.bat writes the tape again with TapeTool$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['MIMIR TAPE.prg', 'boot.bin', 'build.bat', 'file1.prg', 'file2.prg', 'tinyheader.prg']);
    expect(readFileSync(join(out, 'tinyheader.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
  });

  await test.step('the boot file opens with its header, the tape buffer, as a second file', async () => {
    await openSection(page, 'Tape');
    await files.getByRole('listitem').filter({ hasText: 'MIMIR TAPE' }).click();
    await expect(toast(page, "MIMIR TAPE's header holds code: it is in the project too, as MIMIR TAPE-header.prg at $033c-$03fb (the tape buffer)")).toBeVisible();
    await expectFiles(page, ['MIMIR TAPE.prg', 'MIMIR TAPE-header.prg']);
  });

  await test.step('Build & Run: VICE loads the tape with the built boot file and its header on it', async () => {
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE loads .+\.tap: the built .+ and its header \(.+\) as its first file, then mimir-demo\.tap from after "MIMIR TAPE"$/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): (.+?\.tap) autostarted/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    const tap = readFileSync(started![1]);
    expect(tap.subarray(0, 12).toString('latin1')).toBe('C64-TAPE-RAW');
    // the boot file written again in front of the turbo part, which is the tape's own
    const orig = readFileSync(join(repoDir, 'fixtures/tap/mimir-demo.tap'));
    expect(tap.subarray(tap.length - 50000)).toEqual(orig.subarray(orig.length - 50000));
  });

  await test.step('Sindri plays the tape for the boot file: its loader loads the raster demo, which Unpack takes in place of the boot file and its header', async () => {
    const bar = page.locator('.pack-bar');
    await expect(bar).toContainText('MIMIR TAPE.prg is packed.', { timeout: 60_000 });
    await expect(bar).toContainText(/the program starts at \$0810/);
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, /^Unpacked MIMIR TAPE\.prg with its header MIMIR TAPE-header\.prg: \d+ bytes at \$0801-\$37ff$/)).toBeVisible({ timeout: 60_000 });
    const done = page.locator('.unpack-bar');
    await expect(done).toContainText('(in place of MIMIR TAPE.prg and MIMIR TAPE-header.prg)');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText(/Tape: datasette: the tape stood after the file \([\d.]+ s\), played [\d.]+ s/);
    // one KERNAL file in two: the header goes with the boot file, so the unpacked program is a project of its own
    await expectFiles(page, ['MIMIR TAPE-unpacked.prg']);
  });

  await test.step('ejecting the tape takes the section and the tab away', async () => {
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(files).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveCount(0);
  });
});

test('a disk mounted takes the tape out of the datasette and a tape put in takes the disk out, unless they come together', async ({ app, page }) => {
  await waitForListing(page);
  await openSection(page, 'Files');
  const tapeFiles = page.getByRole('list', { name: 'Files on mimir-demo.tap' });
  const diskFiles = page.getByRole('list', { name: 'Files on mimir-demo.d64' });
  const tapeTab = page.getByRole('tab', { name: /^Tape/ });
  const insert = async () => { await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/mimir-demo.tap')] }); await fromFileMenu(page, 'Insert tape images (TAP, T64)…'); };
  const mount = async () => { await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] }); await fromFileMenu(page, 'Mount disk images (D64, G64)…'); };
  const drop = async (...names: string[]) => {
    const files = names.map(n => ({ name: n.replace(/.*\//, ''), b64: readFileSync(join(repoDir, n)).toString('base64') }));
    await page.evaluate(fs => {
      const dt = new DataTransfer();
      for (const f of fs) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, files);
  };

  await test.step('the tape in the datasette, its tab shown', async () => {
    await insert();
    await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\)$/)).toBeVisible();
    await tapeTab.click();
    await expect(page.getByRole('table', { name: 'Tape files' })).toBeVisible();
  });

  await test.step('a disk mounted: the tape is ejected, its section and its tab gone', async () => {
    await mount();
    await expect(toast(page, /^Mounted mimir-demo\.d64: .*; ejected mimir-demo\.tap$/)).toBeVisible();
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles).toHaveCount(0);
    await expect(tapeTab).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Tape files' })).toHaveCount(0);
  });

  await test.step('a tape put in: the disk is ejected', async () => {
    await insert();
    await expect(toast(page, /^Inserted mimir-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 TapeTool\); ejected mimir-demo\.d64$/)).toBeVisible();
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await expect(diskFiles).toHaveCount(0);
    await expect(tapeTab).toHaveCount(1);
  });

  await test.step('a disk dropped takes the tape out too; a disk and a tape dropped together both stay', async () => {
    await drop('fixtures/d64/mimir-demo.d64');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles).toHaveCount(0);
    await expect(toast(page, /^Mounted mimir-demo\.d64: .*; ejected mimir-demo\.tap$/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Eject disk' }).click();
    // (the tape comes first in the drop: the disk mounted after it leaves it in)
    await drop('fixtures/tap/mimir-demo.tap', 'fixtures/d64/mimir-demo.d64');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await expect(toast(page, /^Mounted mimir-demo\.d64: "[^"]*", 3 files$/)).toBeVisible();
  });

  await test.step('Smart attach with a disk and a tape keeps both; then a disk alone takes the tape out', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(diskFiles).toHaveCount(0);
    await expect(tapeFiles).toHaveCount(0);
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(repoDir, 'fixtures/tap/mimir-demo.tap')] });
    await fromFileMenu(page, 'Smart attach…');
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
    await expect(tapeFiles.getByRole('listitem')).toHaveCount(4);
    await mount();
    await expect(tapeFiles).toHaveCount(0);
    await expect(diskFiles.getByRole('listitem')).toHaveCount(3);
  });
});

test('a Cyberload tape: its four stages read as files in the Explorer and the Tape tab, the fourth stage\'s file opens', async ({ app, page }) => {
  // fixtures/tap/cyberload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Cyberload's stages in
  // its formats with bytes of our own, the raster demo the fourth stage's file "DEMO"
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/cyberload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted cyberload-demo\.tap \(\d+ s\): 5 files \(1 KERNAL, 4 Cyberload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on cyberload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"CYBER DEMO"\s*\+header\s*PRG/, /"file_0002"\s*Cyberload/, /"file_c000"\s*Cyberload/, /"file_e000"\s*Cyberload/, /"DEMO"\s*Cyberload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Cyberload', 'Cyberload', 'Cyberload', 'Cyberload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$029f–$033a', '$0002–$0394', '$c000–$c257', '$e000–$e257', '$0801–$37ff']);
  await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toHaveText(/^second stage: its address and length XOR \$9c, its bytes XOR \$7a/);
  await expect(table.locator('tbody tr').nth(3).locator('td').nth(6)).toHaveText('third stage, 3 blocks; the loader calls $e003 after it');
  await expect(table.locator('tbody tr').nth(4).locator('td').nth(6)).toHaveText('fourth stage (LOAD by name), sync $aa, 48 blocks, read with a timer of 510 cycles');
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Mega-Save tape: its files are listed and open, as Tazz\'s and Cauldron\'s do', async ({ app, page }) => {
  // fixtures/tap/megasave-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then a table and the raster demo
  // in Mega-Save's format at Tazz's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/megasave-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted megasave-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Mega-Save\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on megasave-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MEGA DEMO"\s*\+header\s*PRG/, /"file_c000"\s*Mega-Save/, /"file_0801"\s*Mega-Save/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Mega-Save', 'Mega-Save']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$c000–$c257', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'the loader goes on to the next file', 'the loader RUNs it']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a tape of Melbourne House\'s loader: its files are listed and open, as Double Dragon\'s do', async ({ app, page }) => {
  // fixtures/tap/melbourne-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then the raster demo and a
  // table in the format of Double Dragon's loader, a stretch each
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/melbourne-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted melbourne-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Melbourne House\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on melbourne-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"DRAGON DEMO"\s*\+header\s*PRG/, /"file_09"\s*Melbourne House/, /"file_30"\s*Melbourne House/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Melbourne House', 'Melbourne House']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', /^\$0801–\$[0-9a-f]{4}$/, '$c000–$c257']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'the loader\'s file number $09', 'the loader\'s file number $30']);
  await table.getByRole('row', { name: /"file_09"/ }).click();
  await expect(toast(page, 'Loaded file_09.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Burner tape: the files its boot file\'s loader reads are listed and open, as Star Wars\' (Domark) are', async ({ app, page }) => {
  // fixtures/tap/burner-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose tape header says what
  // Burner's loader would (pilot $e3, sync $ed, the lowest bit first, 2 files, then RUN), then a table and the raster
  // demo in Burner's format at Star Wars' speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/burner-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted burner-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 Burner\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on burner-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"BURNER DEMO"\s*\+header\s*PRG/, /"file_c000"\s*Burner/, /"file_0801"\s*Burner/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Burner', 'Burner']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$030b', '$c000–$c257', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the 1st of the 2 files the boot file's loader reads; no checksum", "the last of the 2 files the boot file's loader reads; then it RUNs the BASIC program; no checksum"]);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Novaload tape: the pages its boot file\'s loader reads and the files its LOAD reads are listed and open, as Paperboy\'s are', async ({ app, page }) => {
  // fixtures/tap/novaload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, the pages a Novaload boot's
  // loader reads ($c000-$c1ff, $e000-$e0ff), then the raster demo as Novaload's file "DEMO", at Paperboy's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/novaload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted novaload-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Novaload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on novaload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"NOVA DEMO"\s*\+header/, /"file_c000"\s*Novaload/, /"file_e000"\s*Novaload/, /"DEMO"\s*Novaload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Novaload', 'Novaload', 'Novaload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText([/^\$0801–\$08b0$/, '$c000–$c1ff', '$e000–$e0ff', /^\$0801–\$[0-9a-f]{4}$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the boot file's loader reads it, 2 pages", "the boot file's loader reads it, 1 page", '']);
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('an Ocean tape: the blocks its boot file\'s loader reads are listed as files and open, as Rambo\'s are', async ({ app, page }) => {
  // fixtures/tap/ocean-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file over the vectors from $0316, then
  // Ocean's blocks at Rambo's speed: a table at $c000, colours into the colour RAM, the raster demo in pages from $0800
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/ocean-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted ocean-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Ocean\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on ocean-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"OCEAN DEMO"/, /"file_c000"\s*Ocean/, /"file_d800"\s*Ocean/, /"file_0800"\s*Ocean/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Ocean', 'Ocean', 'Ocean']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$0316–$06ff', '$c000–$c1ff', '$d800–$dbff', /^\$0800–\$[0-9a-f]{2}ff$/]);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, "the boot file's loader reads it, 2 pages; no checksum", "the boot file's loader reads it, 4 pages, into the I/O (the colour RAM); no checksum", /^the boot file's loader reads it, \d+ pages; no checksum$/]);
  await table.getByRole('row', { name: /"file_0800"/ }).click();
  await expect(toast(page, 'Loaded file_0800.prg at $0800')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Wildload tape: the blocks of its chains are listed and open, as Delta\'s are', async ({ app, page }) => {
  // fixtures/tap/wildload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then a Wildload chain at
  // Delta's speed (the tape buffer, the VIC's $d011, colour memory under the I/O at $d800, the raster demo) that ends
  // with $ff, and a second chain with a table at $c000 that ends with $fe
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/wildload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted wildload-demo\.tap \(\d+ s\): 6 files \(1 KERNAL, 5 Wildload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on wildload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"WILD DEMO"\s*\+header/, /"file_033c"\s*Wildload/, /"file_d011"\s*Wildload/, /"file_d800"\s*Wildload/, /"file_0801"\s*Wildload/, /"file_c000"\s*Wildload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Wildload', 'Wildload', 'Wildload', 'Wildload', 'Wildload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$029f–$02ff', '$033c–$03fb', '$d011–$d011', '$d800–$d9ff', '$0801–$37ff', '$c000–$c1ff']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([
    /header 2×, data 2×/, '',
    "stored with the I/O in ($01 = 5): its bytes at $d000-$dfff go to the VIC's and the CIAs' registers and the colour RAM",
    'stored with $01 = 0: into the RAM under the I/O',
    'the loader looks for the next pilot after it (flag $ff)',
    'the end of the chain: the loader stops after it (flag $fe)',
  ]);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a Microload tape: its files are listed and open, as Bigtop Barney\'s are', async ({ app, page }) => {
  // fixtures/tap/microload-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Microload's files at
  // Bigtop Barney's speed, each after its own pilot: a table at $e000, the raster demo, a table at $c000
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/microload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted microload-demo\.tap \(\d+ s\): 4 files \(1 KERNAL, 3 Microload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on microload-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"MICRO DEMO"\s*\+header/, /"file_e000"\s*Microload/, /"file_0801"\s*Microload/, /"file_c000"\s*Microload/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText([/^KERNAL/, 'Microload', 'Microload', 'Microload']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$e000–$e3ff', '$0801–$37ff', '$c000–$c1ff']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('Unpack on a turbo file its loader starts elsewhere runs the tape from its boot file, as Delta\'s file_1000 needs', async ({ app, page }) => {
  // fixtures/tap/loader-start-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file whose loader reads the
  // TinyHeader file into $0800 and starts it at $080d: a JAM at $0800, then the raster demo packed by fakePack. Alone,
  // SYS $0800 stops at once (as SYS $1000 did on the packed game Delta's Wildload chain loads at $1000-$beff)
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/loader-start-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted loader-start-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 2 TapeTool\)$/)).toBeVisible();
  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0800–$390c', '$4000–$40ff']);
  await table.getByRole('row', { name: /TinyHeader file/ }).click();
  await expect(toast(page, 'Loaded tinyheader.prg at $0800')).toBeVisible();

  const bar = page.locator('.pack-bar');
  await expect(bar).toContainText('tinyheader.prg is packed.', { timeout: 60_000 });
  await expect(bar).toContainText('A loader on the tape loads it: Sindri ran the tape\'s boot file "LOADER DEMO", and after its loader had loaded it peels off 2 layers');
  await expect(bar).toContainText(/the program starts at \$0810/);
  await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
  await expect(toast(page, /^Unpacked tinyheader\.prg: \d+ bytes at \$0800-\$37ff$/)).toBeVisible({ timeout: 60_000 });
  const done = page.locator('.unpack-bar');
  // (with the I/O the tape's loader left: CIA 1's interrupts off, its timer A)
  await expect(done).toContainText("tinyheader-unpacked.prg, $0800-$37ff, starting at $0810 and the I/O it started in (5 steps: CIA 1's interrupts off, CIA 1's timer A) (set as the program start).");
  await expect(done).toContainText('A loader on the tape loads it: Sindri ran the tape\'s boot file "LOADER DEMO" (alone, from $0800, it stopped: jam).');
  await done.getByText('Layer report').click();
  await expect(done.locator('.unpack-log')).toContainText('Alone, started at $0800, it stopped: jam, the CPU stopped on the JAM opcode at $0800');
  await expect(done.locator('.unpack-log')).toContainText('A loader on the tape loads it: run from the tape\'s boot file "LOADER DEMO"; layer 1 on started after its loader had loaded the file');
  await expectFiles(page, ['tinyheader-unpacked.prg']);
});

test('a tape with Firebird\'s loader: its first stage\'s chain and a file of the second kind are listed and open, as Bubble Bobble\'s are', async ({ app, page }) => {
  // fixtures/tap/firebird-demo.tap (packages/core/test/tap.test.ts): a KERNAL boot file, then Firebird's first stage
  // (64 bytes at $0200, the raster demo in blocks from $0801, a last block at $bf00 the loader jumps to) and a table at
  // $c000 as a file of the second kind, at Bubble Bobble's speed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/firebird-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted firebird-demo\.tap \(\d+ s\): 5 files \(1 KERNAL, 4 Firebird\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on firebird-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"FIREBIRD DEMO"\s*\+header\s*PRG/, /"file_0200"\s*Firebird/, /"file_0801"\s*Firebird/, /"file_bf00"\s*Firebird/, /"file_c000"\s*Firebird/]);
  // every stretch read: nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Firebird', 'Firebird', 'Firebird', 'Firebird']);
  await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText(['$02a7–$0303', '$0200–$023f', '$0801–$3800', '$bf00–$bfff', '$c000–$c1ff']);
  await expect(table.locator('tbody tr td:nth-child(7)')).toHaveText([/header 2×, data 2×/, 'first stage, 1 block', 'first stage, 48 blocks', 'first stage, 1 block; the loader jumps to $bf00 after it', 'pilot $34, 2 blocks; the loader returns after it']);
  await table.getByRole('row', { name: /"file_0801"/ }).click();
  await expect(toast(page, 'Loaded file_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('a file of the tape\'s other side, heard backwards where this side is blank, is listed with ◂ and opens, as IK+\'s side B is', async ({ app, page }) => {
  // fixtures/tap/other-side-demo.tap (packages/core/test/tap.test.ts): side A's KERNAL file and a Freeload file, then
  // side B's Cyberload file "DEMO" (the raster demo) last pulse first, as a datasette hears the other side
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/other-side-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted other-side-demo\.tap \(\d+ s\): 3 files \(1 KERNAL, 1 Freeload, 1 Cyberload\)$/)).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on other-side-demo.tap' });
  await expect(files.getByRole('listitem')).toHaveText([/0:00\s*"SIDE A"\s*PRG/, /"file_c000"\s*Freeload/, /"DEMO"\s*Cyberload ◂/]);
  await expect(files.getByRole('listitem').nth(2)).toHaveAttribute('title', /on the tape's other side, heard backwards where this side is blank/);
  // nothing left for Sindri alone
  await expect(page.locator('.disk-spindle')).toHaveCount(0);

  await page.getByRole('tab', { name: /^Tape/ }).click();
  const table = page.getByRole('table', { name: 'Tape files' });
  await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['KERNAL PRG', 'Freeload', 'Cyberload, other side ◂']);
  await expect(table.locator('tbody tr td:nth-child(7)').nth(2)).toHaveText(/^on the tape's other side, heard backwards where this side is blank \(under this side's recordings it is not heard\); fourth stage \(LOAD by name\), sync \$aa, \d+ blocks, read with a timer of 510 cycles$/);
  await table.getByRole('row', { name: /"DEMO"/ }).click();
  await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
});

test('the tape as a C64 lists its files as a directory, FOUND shows LOAD\'s search with a turbo loader\'s files under it, and Mimir\'s list again', async ({ app, page }) => {
  // fixtures/tap/cyberload-demo.tap: the KERNAL boot file "CYBER DEMO", whose data block starts as a header does and
  // prints a FOUND of its own, then Cyberload's files, which the KERNAL does not see. The directory is listed by the
  // 1541's rules (packages/core/test/tapelist.test.ts and dirlist.test.ts); LOAD's search of it on a C64 is checked
  // cell by cell against VICE there too
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/cyberload-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted cyberload-demo\.tap/)).toBeVisible();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const look = async (value: 'c64' | 'mimir') => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await settings.getByLabel('The disk and the tape in the Explorer').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  const dir = page.getByRole('list', { name: 'Files on cyberload-demo.tap, as a C64 lists them' });
  const screen = page.getByRole('list', { name: 'Files on cyberload-demo.tap, as a C64 finds them' });
  const off = page.getByRole('list', { name: 'Files on cyberload-demo.tap that are not on the C64\'s screen' });
  const tape = page.getByRole('region', { name: 'Tape' });
  const found = tape.getByRole('button', { name: 'LOAD\'s search of the tape' });

  await test.step('the directory: the tape\'s name and length, every file with its blocks, the turbo files with a T, READY.', async () => {
    await look('c64');
    await expect(page.getByRole('list', { name: 'Files on cyberload-demo.tap', exact: true })).toHaveCount(0);
    await expect(tape.locator('.disk-head')).toHaveCount(0);
    await expect(found).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => dir.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['0 "CYBERLOAD-DEMO  " 1:08', '1 "CYBER DEMO" PRG', '4 "file_0002" TPRG', '3 "file_c000" TPRG', '3 "file_e000" TPRG', '49 "DEMO" TPRG', 'READY.']);
    // 27 columns of 8 pixels (49   "DEMO"            TPRG), 8 rows of 8 with the cursor's after READY.
    expect(await tape.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([216, 64]);
    await expect(tape.locator('.c64-cursor')).toHaveCount(1);
    await expect(off).toHaveCount(0);
    await expect(tape.locator('.c64-off')).toHaveCount(0);
  });

  await test.step('a directory line opens its file, + adds one; the turbo files too', async () => {
    await dir.getByRole('listitem', { name: '1 "CYBER DEMO" PRG' }).click();
    await expect(toast(page, 'Loaded CYBER DEMO.prg at $029f, CYBER DEMO-header.prg at $033c')).toBeVisible();
    await expect(dir.getByRole('listitem', { name: '1 "CYBER DEMO" PRG' })).toHaveAttribute('aria-current', 'true');
    await dir.getByRole('button', { name: 'Add DEMO to this project' }).click();
    await expect(toast(page, 'Loaded DEMO.prg at $0801')).toBeVisible();
    await expectFiles(page, ['CYBER DEMO.prg', 'CYBER DEMO-header.prg', 'DEMO.prg']);
    await expect(dir.getByRole('listitem', { name: '49 "DEMO" TPRG' })).toHaveAttribute('aria-current', 'true');
  });

  await test.step('FOUND: LOAD\'s search, the KERNAL\'s messages, a FOUND for the boot file and one for its data block', async () => {
    await found.click();
    await expect(found).toHaveAttribute('aria-pressed', 'true');
    await expect(dir).toHaveCount(0);
    await expect.poll(() => screen.getByRole('listitem').evaluateAll(l => l.map(e => e.getAttribute('aria-label'))))
      .toEqual(['PRESS PLAY ON TAPE OK SEARCHING', 'FOUND CYBER DEMO']);
    // the boot file's item is both its FOUND lines, the data block's too
    await expect(screen.getByRole('listitem').nth(1)).toHaveAttribute('style', /height: 33\.3333%/);
    // 18 columns of 8 pixels (PRESS PLAY ON TAPE), 6 rows of 8, no cursor: the C64 is still searching
    expect(await tape.locator('.c64-screen canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([144, 48]);
    await expect(tape.locator('.c64-cursor')).toHaveCount(0);
    await expect(tape.locator('.c64-off')).toHaveText('Not on the screen: files in a turbo loader’s format, which the KERNAL does not see');
    await expect(off.getByRole('listitem')).toHaveText([/"file_0002"\s*Cyberload/, /"file_c000"\s*Cyberload/, /"file_e000"\s*Cyberload/, /"DEMO"\s*Cyberload/]);
  });

  await test.step('the files the project has are marked on the FOUND screen and under it; Aa switches the character set; FOUND again: the directory', async () => {
    await expect(screen.getByRole('listitem', { name: 'FOUND CYBER DEMO' })).toHaveAttribute('aria-current', 'true');
    await expect(off.getByRole('listitem').filter({ hasText: '"DEMO"' })).toHaveAttribute('aria-current', 'true');
    const aa = tape.getByRole('button', { name: 'Lower case character set' });
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'true');
    await aa.click();
    await expect(aa).toHaveAttribute('aria-pressed', 'false');
    await found.click();
    await expect(found).toHaveAttribute('aria-pressed', 'false');
    await expect(screen).toHaveCount(0);
    await expect(off).toHaveCount(0);
    await expect(dir.getByRole('listitem')).toHaveCount(7);
  });

  await test.step('Mimir\'s list again', async () => {
    await look('mimir');
    await expect(dir).toHaveCount(0);
    await expect(screen).toHaveCount(0);
    await expect(off).toHaveCount(0);
    await expect(found).toHaveCount(0);
    await expect(tape.getByRole('button', { name: 'Lower case character set' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Files on cyberload-demo.tap', exact: true }).getByRole('listitem')).toHaveCount(5);
  });
});

test('a T64 in the datasette: its directory in the Explorer and the Tape tab, Save files…, Build & Run writing it again and Sindri reading it', async ({ app, page, workDir }) => {
  // fixtures/t64/mimir-demo.t64 (packages/core/test/t64.test.ts): a boot file at $0801 whose LOAD from the tape loads
  // the raster demo and starts it, the demo, and a sine table whose directory entry ends at $c3c6. VICE is not
  // started: a Windows program stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/t64/mimir-demo.t64')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, 'Inserted mimir-demo.t64 (a T64, "MIMIR T64"): 3 files')).toBeVisible();
  const files = page.getByRole('list', { name: 'Files on mimir-demo.t64' });

  await test.step('the Explorer lists its directory, each file by its entry', async () => {
    await expect(page.getByRole('region', { name: 'Tape' }).locator('.sec-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(files.getByRole('listitem')).toHaveText([/^1\s*"MIMIR BOOT"\s*PRG/, /^2\s*"MIMIR DEMO"\s*PRG/, /^3\s*"MIMIR SINE"\s*PRG/]);
    await expect(files.getByRole('listitem').nth(2)).toHaveAttribute('title', /the directory's end \$c3c6 is wrong .*Open MIMIR SINE \(T64, \$4000-\$41ff\)/);
    await expect(page.locator('.side-inner')).toContainText('3 files · T64 "MIMIR T64" · in the datasette on Build & Run');
  });

  await test.step('the Tape tab: the directory, a row a file', async () => {
    await page.getByRole('tab', { name: /^Tape/ }).click();
    const table = page.getByRole('table', { name: 'Tape files' });
    await expect(page.locator('.xref-head').first()).toContainText('mimir-demo.t64 (a T64 "MIMIR T64", version $0101, C64S tape image file): 3 files');
    await expect(table.locator('thead th').first()).toHaveText('Entry');
    await expect(table.locator('tbody tr td:nth-child(1)')).toHaveText(['1', '2', '3']);
    await expect(table.locator('tbody tr td:nth-child(3)')).toHaveText(['T64 PRG', 'T64 PRG', 'T64 PRG']);
    await expect(table.locator('tbody tr td:nth-child(4)')).toHaveText(['"MIMIR BOOT"', '"MIMIR DEMO"', '"MIMIR SINE"']);
    await expect(table.locator('tbody tr td:nth-child(5)')).toHaveText([/^\$0801–\$08[0-9a-f]{2}$/, '$0801–$37ff', '$4000–$41ff']);
    await expect(table.locator('tbody tr').nth(2).locator('td').nth(6)).toContainText('the directory\'s end $c3c6 is wrong');
  });

  await test.step('Save files… saves every file as a PRG', async () => {
    const out = join(workDir, 't64-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of mimir-demo\.t64 to /)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['MIMIR BOOT.prg', 'MIMIR DEMO.prg', 'MIMIR SINE.prg']);
    expect(readFileSync(join(out, 'MIMIR DEMO.prg'))).toEqual(demo);
  });

  await test.step('Export files to project without a project asks for one for the tape\'s sources; Cancel leaves the work as it was', async () => {
    await page.getByRole('button', { name: 'Export files to project' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export files to project needs a project' });
    await expect(dialog).toContainText('Export files to project writes the 3 sources of mimir-demo.t64 in a folder of the project, mimir-demo.');
    await expect(dialog.getByLabel('Name')).toHaveValue('mimir-demo');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /^No project/ })).toBeVisible();
  });

  await test.step('Build & Run: VICE autostarts a T64 of the built boot file and the files after it', async () => {
    await openSection(page, 'Tape');
    await files.getByRole('listitem').filter({ hasText: 'MIMIR BOOT' }).click();
    await expect(toast(page, 'Loaded MIMIR BOOT.prg at $0801')).toBeVisible();
    await expectFiles(page, ['MIMIR BOOT.prg']);
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE autostarts .+\.t64: the built .+ as its first file, then the files of mimir-demo\.t64 after "MIMIR BOOT"$/)).toBeVisible({ timeout: 120_000 });
    await page.getByRole('tab', { name: 'Build output' }).click();
    const log = await page.locator('.build-log').innerText();
    const started = /> VICE started \(pid -?\d+\): (.+?\.t64) autostarted/.exec(log);
    expect(started, log.slice(-600)).toBeTruthy();
    const t64 = readFileSync(started![1]);
    expect(t64.subarray(0, 20).toString('latin1')).toBe('C64S tape image file');
    // three entries, the demo's bytes as they were, the sine table's end set right ($4200)
    expect(t64.readUInt16LE(0x24)).toBe(3);
    expect(t64.indexOf(demo.subarray(2))).toBeGreaterThan(0);
    expect(t64.readUInt16LE(0x40 + 2 * 32 + 4)).toBe(0x4200);
  });

  await test.step('Sindri runs the boot file with the T64 in its datasette: LOAD from the tape loads the demo, which Unpack takes', async () => {
    const bar = page.locator('.pack-bar');
    await expect(bar).toContainText('MIMIR BOOT.prg is packed.', { timeout: 60_000 });
    await expect(bar).toContainText(/the program starts at \$0810/);
    await bar.getByRole('button', { name: 'Unpack', exact: true }).click();
    await expect(toast(page, /^Unpacked MIMIR BOOT\.prg: \d+ bytes at \$[0-9a-f]{4}-\$37ff$/)).toBeVisible({ timeout: 60_000 });
    const done = page.locator('.unpack-bar');
    await done.getByText('Layer report').click();
    await expect(done.locator('.unpack-log')).toContainText('Tape: datasette: a T64 of 3 files, the tape stood after the file (before file 2), now before file 3');
  });

  await test.step('ejecting the tape takes the section and the tab away', async () => {
    await page.getByRole('button', { name: 'Eject tape' }).click();
    await expect(files).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Tape/ })).toHaveCount(0);
  });
});

test('a mounted BoozeLoader disk: its files in the Booze script tab, unpacked, saved, and the script of the program that loads them', async ({ app, page, workDir }) => {
  // fixtures/d64/booze-demo.d64 (packages/core/test/booze-disk.test.ts): a boot program whose code loads files 0-2 by
  // number, the raster demo packed with ByteBoozer 2, a table that is not packed, and a file packed in place
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/booze-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted booze-demo.d64: "BOOZE DEMO", 1 file, a BoozeLoader disk with 3 files of its own')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('BoozeLoader disk: 3 files the loader reads, not in the directory');
  const files = page.getByRole('table', { name: 'BoozeLoader files' }), script = page.getByRole('table', { name: 'BoozeLoader script' });

  await test.step('the Explorer opens the tab, a row per file by its number', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Booze script' }).click();
    await expect(page.getByRole('tab', { name: /Booze script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of booze-demo.d64 (BoozeLoader, side 1, packed with ByteBoozer 2): 3 files, 2 unpacked');
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02']);
    await expect(files.locator('tbody tr td:nth-child(5)')).toHaveText(['file00_0801.prg', 'file01_4000.prg', 'file02_4c18.prg']);
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$37ff', '—', '$4c18–$4fff']);
    await expect(files.locator('tbody tr').nth(1).locator('td').nth(5)).toHaveText('not packed · from 3/5, 2 sectors');
    await expect(script).toHaveCount(0);
  });

  await test.step('a row opens its file unpacked, as a PRG where it unpacks to', async () => {
    await files.getByRole('row', { name: /file00_0801/ }).click();
    await expect(toast(page, 'Loaded file00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 5)).toHaveText(['file00_0801.prg']);
  });

  await test.step('Save files… saves them unpacked and as they are on the disk, with the list', async () => {
    const out = join(workDir, 'booze-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of booze-demo\.d64 to .* \(2 unpacked, and as they are on the disk\), and booze-demo-booze\.txt, the list of them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['booze-demo-booze.txt', 'file00_0801.b2', 'file00_0801.prg', 'file01_4000.prg', 'file02_4c18.b2', 'file02_4c18.prg']);
    expect(readFileSync(join(out, 'file00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'booze-demo-booze.txt'), 'utf8')).toContain('file01_4000.prg');
  });

  await test.step('the boot program\'s code is its script: its loads, with what each file unpacks to on the disk', async () => {
    await page.getByRole('list', { name: 'Files on booze-demo.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
    await expect(toast(page, 'Loaded BOOT.prg at $0801')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('6');
    await expect(page.locator('.spindle-head').nth(1)).toContainText('BoozeLoader script: 3 loads from the code that calls the loader at $082a');
    await expect(script.locator('tbody tr td:nth-child(2)')).toHaveText(['side 1', 'load $00', 'call $1000', 'load $01', 'load $02', 'call $2000 x=$05']);
    await expect(script.locator('tbody tr').nth(1).locator('td').nth(2)).toHaveText('file00_0801.prg → $0801–$37ff');
    await expect(script.locator('tbody tr').nth(2).locator('td').nth(2)).toHaveText('—');
    // the Loaders section knows it
    await openSection(page, 'Loaders');
    await expect(page.locator('.loader-name').first()).toHaveText('BoozeLoader (HCL/Booze Design)');
  });

  await test.step('it copies the script, each load with its file', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the BoozeLoader script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('; BoozeLoader script, read back by Mimir Studio from the code that calls the loader at $082a: 3 loads.');
    expect(text).toContain('  load $00                   ; $0812, file00_0801.prg, unpacks to $0801-$37ff');
    expect(text).toContain('  load $01                   ; $081a, file01_4000.prg');
  });

  await test.step('a row of the script goes to its code; a load\'s file opens from its row', async () => {
    await script.getByRole('row', { name: /call \$2000/ }).click();
    await expect(statusBar(page)).toContainText('$0824');
    await script.getByRole('button', { name: 'Open file02_4c18.prg' }).click();
    await expect(toast(page, 'Loaded file02_4c18.prg at $4c18')).toBeVisible();
    // the file is marked in the disk's files and on the script's line that loads it
    await expect(inProject(files, 5)).toHaveText(['file02_4c18.prg']);
    await expect(inProject(script, 2)).toHaveText(['load $02']);
  });

  await test.step('ejecting the disk takes its files away; the program\'s script stays', async () => {
    await page.getByRole('list', { name: 'Files on booze-demo.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
    await expectFiles(page, ['BOOT.prg']);
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(files).toHaveCount(0);
    await expect(script.locator('tbody tr td:nth-child(3)')).toHaveText(['—', '—', '—', '—', '—', '—']);
    await expect(page.getByRole('tab', { name: /Booze script/ })).toContainText('3');
  });
});

test('a mounted Sparkle disk: its bundles in the Sparkle script tab, their files open, the loader script copied and saved', async ({ workDir, app, page }) => {
  // fixtures/d64/sparkle-demo.d64 (packages/core/test/sparkle-disk.test.ts): Memento Mori's layout with the raster demo as
  // the first bundle, a bundle with a file under the I/O area, and a small one in the block where that one ends
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 1)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });

  await test.step('the Explorer opens the tab, a row per file of each bundle', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('Bundles of sparkle-demo.d64 (Sparkle, side 1): 3 bundles, 4 files');
    await expect(page.locator('.spindle-head').first()).toContainText('a part loads the next bundle with jsr $01f9, or picks one by its number first (lda #number / jsr $0160');
    await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
    await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
    await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
    await expect(bundles.locator('tbody tr td:nth-child(5)')).toHaveText([/^from 1\/0, \d+ blocks · the boot program goes to \$0810 after it$/, /^from 1\/\d+, \d+ blocks?$/, 'under the I/O area', /^from 1\/\d+, in the block before it$/]);
  });

  await test.step('a row opens its file as a PRG at its address; + adds one', async () => {
    await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
    await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed into the bundle
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg']);
    await bundles.getByRole('button', { name: 'Add bundle01_3000.prg to this project' }).click();
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg']);
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg']);
  });

  await test.step('Graphics opens at the start of the file opened last, in every view; one opened while it is open goes there at once', async () => {
    const view = page.getByLabel('Memory as graphics'), scroller = view.locator('.gfxv-scroll');
    // the address of the gutter row at the top of the picture
    const top = () => scroller.evaluate(el => [...el.querySelectorAll<HTMLElement>('.gfxv-row')].find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? null);
    const mode = (name: string) => view.getByRole('button', { name, exact: true }).click();
    await page.getByRole('tab', { name: 'Graphics', exact: true }).click();
    // 40 characters of 8 bytes a row: $3000 is in the row from $2f80
    await expect.poll(top).toBe('2f80');
    // the file's first byte stays at the top, not the start of its row ($2f80 would be the screen at $2c00)
    await mode('Screens');
    await expect.poll(top).toBe('3000');
    await mode('Bitmaps');
    await expect.poll(top).toBe('2000');
    await mode('Sprites');
    await expect.poll(top).toBe('3000');
    await mode('Characters');
    await expect.poll(top).toBe('2f80');
    // with Graphics open: a file added from the script is at the top at once ($0400 is in the row from $03c0)
    await bundles.getByRole('button', { name: 'Add bundle02_0400.prg to this project' }).click();
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle02_0400.prg']);
    await expect.poll(top).toBe('03c0');
    await mode('Screens');
    await expect.poll(top).toBe('0400');
    await mode('Characters');
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
  });

  await test.step('it copies the loader script: the disk\'s entries, a paragraph per bundle, * under the I/O area', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the loader script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('# Sparkle loader script, rebuilt by Mimir Studio from sparkle-demo.d64 (Sparkle): 3 bundles, 4 files.');
    expect(text).toContain('Start:\t0810');
    expect(text).toContain('IL0:\t4');
    expect(text.filter(l => l.startsWith('File:'))).toEqual(['File:\t"bundle00_0801.prg"', 'File:\t"bundle01_3000.prg"', 'File:\t"bundle01_d000.prg*"', 'File:\t"bundle02_0400.prg"']);
  });

  await test.step('Save files… saves every file as a PRG, with the loader script that loads them', async () => {
    const out = join(workDir, 'sparkle-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 4 files of sparkle-demo\.d64's bundles to .*, and sparkle-demo\.sls, the loader script that loads them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg', 'sparkle-demo.sls']);
    expect(readFileSync(join(out, 'bundle00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'sparkle-demo.sls'), 'utf8').split('\r\n')).toContain('File:\t"bundle01_d000.prg*"');
  });

  await test.step('in a project, Export files to project writes a source per bundle in a folder named after the disk', async () => {
    // the work made a project first, with the three files in it
    const parent = join(workDir, 'projects'), out = join(parent, 'sparkle', 'sparkle-demo');
    mkdirSync(parent, { recursive: true });
    await page.getByRole('button', { name: /^No project/ }).click();
    await page.getByRole('menuitem', { name: /^Create a project from this work…/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Create a project from this work' });
    await dialog.getByLabel('Name').fill('sparkle');
    await stubDialogs(app, { open: [parent] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await dialog.getByRole('button', { name: 'Create project and move the work' }).click();
    await expect(page.getByRole('button', { name: 'Project sparkle' })).toBeVisible();
    await page.getByRole('button', { name: 'Export files to project' }).click();
    await expect(toast(page, `Exported 3 sources of sparkle-demo.d64 to ${out}, 1 of them with the files one load call loads, each in a segment written as its own PRG: every one assembles to the same bytes again`)).toBeVisible({ timeout: 60_000 });
    // the project's listing stays as it was
    await expectFiles(page, ['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle02_0400.prg']);
    expect(readdirSync(out).sort()).toEqual(['bundle00.asm', 'bundle01.asm', 'bundle02.asm', 'gfx', 'include', 'music', 'original']);
    // the binary files a source imports are named after its group: two never take each other's
    expect(readdirSync(join(out, 'music')).every(n => n.startsWith('bundle00_'))).toBe(true);
    expect(readFileSync(join(out, 'bundle01.asm'), 'utf8').split('\n').filter(l => l.startsWith('.file'))).toEqual(['.file [name="bundle01_3000.prg", segments="Bundle01_3000"]', '.file [name="bundle01_d000.prg", segments="Bundle01_d000"]']);
    // the raster demo as it is in the bundle, and its source as Mimir reads it
    expect(readFileSync(join(out, 'original', 'bundle00.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'bundle00.asm'), 'utf8')).toContain('BasicUpstart2(start)');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
  });
});

test('a Sparkle disk of the newest kind (as Colors keeps its blocks): its bundles listed, a file opened, the files saved', async ({ workDir, app, page }) => {
  // fixtures/d64/sparkle-sent-demo.d64 (packages/core/test/sparkle-disk.test.ts): the same three bundles, each block in
  // the order the drive sends it, the directory backwards, the first of the loader's sides (0) with a next one
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-sent-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-sent-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 0)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });

  await test.step('the tab lists a row per file, and says the calls of the newest resident part and the next side', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
    const head = page.locator('.spindle-head').first();
    await expect(head).toContainText('Bundles of sparkle-sent-demo.d64 (Sparkle, side 0): 3 bundles, 4 files');
    await expect(head).toContainText("a part loads the next bundle with jsr $021c, or one by its number with lda #number / jsr $019c (the drive's directory in 18/17 has every bundle)");
    await expect(head).toContainText('interleave 4, 3, 3, 3; then side 1');
    await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
    await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
    await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
    await expect(bundles.locator('tbody tr td:nth-child(5)')).toHaveText([/^from 1\/0, \d+ blocks · the boot program goes to \$0810 after it$/, /^from 1\/\d+, \d+ blocks?$/, 'under the I/O area', /^from 1\/\d+, in the block before it$/]);
  });

  await test.step('a row opens its file: the raster demo as it was before it was packed', async () => {
    await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
    await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(bundles, 4)).toHaveText(['bundle00_0801.prg']);
  });

  await test.step('Save files… saves every file as a PRG with the script, which says how the sides are counted', async () => {
    const out = join(workDir, 'sparkle-sent-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 4 files of sparkle-sent-demo\.d64's bundles to .*, and sparkle-sent-demo\.sls, the loader script that loads them$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg', 'sparkle-sent-demo.sls']);
    expect(readFileSync(join(out, 'bundle00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    const script = readFileSync(join(out, 'sparkle-sent-demo.sls'), 'utf8').split('\r\n');
    expect(script).toContain('# This is side 0; the loader goes on with side 1 (the loader counts the sides from 0).');
    expect(script).toContain('File:\t"bundle01_d000.prg*"');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
  });
});

test("a Sparkle disk of Median's kind (the walk afresh on each track, the directory backwards): its bundles listed with the loader's calls, a file opened", async ({ app, page }) => {
  // fixtures/d64/sparkle-median-demo.d64 (packages/core/test/sparkle-disk.test.ts): the same three bundles as Lethargy's
  // Median keeps them, with its resident part's calls, the first of the loader's sides (0) with a next one
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-median-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted sparkle-median-demo.d64: "SPARKLE DEMO", 1 file, a Sparkle disk with 3 bundles of files (side 0)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Sparkle disk: 3 bundles of files the loader reads, not in the directory');
  const bundles = page.getByRole('table', { name: 'Sparkle bundles' });
  await page.locator('.disk-spindle').getByRole('button', { name: 'Sparkle script' }).click();
  await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveAttribute('aria-selected', 'true');
  const head = page.locator('.spindle-head').first();
  await expect(head).toContainText('Bundles of sparkle-median-demo.d64 (Sparkle, side 0): 3 bundles, 4 files');
  await expect(head).toContainText("a part loads the next bundle with jsr $01fc, or one by its number with lda #number / jsr $0184 (the drive's directory in 18/17 has every bundle)");
  await expect(head).toContainText('interleave 8, 6, 6, 6; then side 1');
  await expect(bundles.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '', '$02']);
  await expect(bundles.locator('tbody tr td:nth-child(2)')).toHaveText(['$0801–$37ff', '$3000–$34af', '$d000–$d1f3', '$0400–$0427']);
  await expect(bundles.locator('tbody tr td:nth-child(4)')).toHaveText(['bundle00_0801.prg', 'bundle01_3000.prg', 'bundle01_d000.prg', 'bundle02_0400.prg']);
  await bundles.getByRole('row', { name: /bundle00_0801/ }).click();
  await expect(toast(page, 'Loaded bundle00_0801.prg at $0801')).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Eject disk' }).click();
  await expect(page.getByRole('tab', { name: /Sparkle script/ })).toHaveCount(0);
});

test("a mounted disk for Krill's loader: its files in the Krill script tab, unpacked, cc1541's command line copied and saved", async ({ workDir, app, page }) => {
  // fixtures/d64/krill-demo.d64 (packages/core/test/krill-disk.test.ts): a BASIC boot program, the raster demo packed
  // with the loader's ZX0 (with an end), a file packed in place under a dirart name, and a line of the dirart
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-demo.d64: "KRILL DEMO", 4 files, a disk for Krill\'s loader with 2 files packed with its ZX0')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 2 files packed with its ZX0, loaded in the directory's order");
  const files = page.getByRole('table', { name: 'Krill files' });

  await test.step('the Explorer opens the tab, a row per file in the directory\'s order', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Krill script/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-demo.d64 (Krill's loader, its ZX0): 3 files, 2 unpacked");
    await expect(page.locator('.spindle-head').first()).toContainText('a part loads a file by its name, or the next file in the directory with an empty name');
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02']);
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"KRILL DEMO"', '"----------------"', '"mn·· Aa#"@[]"']);
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$080d', '$597b–$5fff', '$cdc2–$cfff']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$c830–$cfff']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.zx0', 'file02_c830.zx0']);
    await expect(files.locator('tbody tr td:nth-child(7)')).toHaveText([
      'a BASIC program: loaded with LOAD and RUN · from 1/0 · the directory shows 0 blocks (1)', 'packed with its ZX0, with an end · from 1/1 · the directory shows 0 blocks (7)', 'packed with its ZX0, in place · from 1/8 · the directory shows 0 blocks (3)',
    ]);
  });

  await test.step('a row opens its file unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['file01_0801.zx0']);
    await files.getByRole('button', { name: 'Add file02_c830.zx0 to this project' }).click();
    await expectFiles(page, ['file01_0801.prg', 'file02_c830.prg']);
    await expect(inProject(files, 6)).toHaveText(['file01_0801.zx0', 'file02_c830.zx0']);
  });

  await test.step("it copies cc1541's command line: the directory in order, with its names, blocks and dirart line", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the cc1541 command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("# cc1541 command line, rebuilt by Mimir Studio from krill-demo.d64 (Krill's loader, its ZX0): 3 files, 2 of them packed.");
    expect(text.slice(text.indexOf(''))).toEqual(['', 'cc1541 -n "krill demo" -i "24#a02a" -S 1 \\', '  -f "krill demo" -B 0 -w file00_0801.prg \\', '  -f "----------------" -B 0 -w file01_0801.zx0 \\',
      '  -f "#6d#6e#bb#9f a#c1#23#22#40#5b#5d" -B 0 -w file02_c830.zx0 \\', '  -T DEL -f "#60#60#60#60" -L \\', '  krill-demo.d64']);
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the command line', async () => {
    const out = join(workDir, 'krill-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 3 files of krill-demo\.d64 to .* \(2 of them unpacked as well\), and krill-demo-cc1541\.sh, cc1541's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['file00_0801.prg', 'file01_0801.prg', 'file01_0801.zx0', 'file02_c830.prg', 'file02_c830.zx0', 'krill-demo-cc1541.sh']);
    expect(readFileSync(join(out, 'file01_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect([...readFileSync(join(out, 'file01_0801.zx0')).subarray(0, 4)]).toEqual([0x7b, 0x59, 0x08, 0x01]);
    expect(readFileSync(join(out, 'krill-demo-cc1541.sh'), 'utf8').split('\n')).toContain('  -f "----------------" -B 0 -w file01_0801.zx0 \\');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveCount(0);
  });
});

test('a mounted disk with an IFFL file: the file opens as its parts in the IFFL parts tab, unpacked, and they are saved', async ({ workDir, app, page }) => {
  // fixtures/d64/iffl-demo.d64 (packages/core/test/iffl-disk.test.ts): a BASIC boot program and IFFLDATA, one file with
  // a table of lengths and three parts: the raster demo packed with Exomizer 3, a part of two pieces, a table not packed
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/iffl-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted iffl-demo.d64: "IFFL DEMO", 2 files; "IFFLDATA" is an IFFL file with 3 parts (the IFFL parts tab)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('IFFL: "IFFLDATA" is no program but 3 parts in one file, which the game loads by number');
  const parts = page.getByRole('table', { name: 'IFFL parts' });

  await test.step('the file in the directory does not open as a program: it shows its parts', async () => {
    await page.getByRole('list', { name: 'Files on iffl-demo.d64' }).getByRole('listitem').filter({ hasText: 'IFFLDATA' }).click();
    await expect(toast(page, '"IFFLDATA" is an IFFL file, not a program: 3 parts the game loads by number, packed with Exomizer 3. Open them in the IFFL parts tab')).toBeVisible();
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toContainText('3');
    await expect(page.locator('.spindle-head').first()).toContainText('IFFL parts of iffl-demo.d64: "IFFLDATA", 3 parts, 2 unpacked (Exomizer 3)');
    await expect(parts.locator('tbody tr td:nth-child(1)')).toHaveText(['0', '1', '2']);
    await expect(parts.locator('tbody tr td:nth-child(3)').first()).toHaveText('$000fe');
    await expect(parts.locator('tbody tr td:nth-child(4)')).toHaveText(['$0801–$37ff', '$c000–$c7cf, $2000–$2257', '—']);
    await expect(parts.locator('tbody tr td:nth-child(6)')).toHaveText(['iffl01_part00.exo', 'iffl01_part01.exo', 'iffl01_part02.bin']);
    await expect(parts.locator('tbody tr td:nth-child(7)')).toHaveText(['packed with Exomizer 3: unpacked as it loads, from its end backwards', 'packed with Exomizer 3, 2 pieces: unpacked as it loads, from its end backwards', 'not packed with Exomizer 3: as it is stored']);
  });

  await test.step('a row opens its part unpacked, a PRG a piece; + adds a part', async () => {
    await parts.getByRole('row', { name: /iffl01_part00/ }).click();
    await expect(toast(page, 'Loaded iffl01_part00_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(parts, 6)).toHaveText(['iffl01_part00.exo']);
    await parts.getByRole('button', { name: 'Add part 1 unpacked to this project' }).click();
    await expectFiles(page, ['iffl01_part00_0801.prg', 'iffl01_part01_c000.prg', 'iffl01_part01_2000.prg']);
    await expect(inProject(parts, 6)).toHaveText(['iffl01_part00.exo', 'iffl01_part01.exo']);
  });

  await test.step('Save parts… saves every part as it is stored and its pieces unpacked', async () => {
    const out = join(workDir, 'iffl-parts');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save parts…' }).click();
    await expect(toast(page, /^Saved 3 IFFL parts of iffl-demo\.d64 to .* \(2 of them unpacked as well\)$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['iffl01_part00.exo', 'iffl01_part00_0801.prg', 'iffl01_part01.exo', 'iffl01_part01_2000.prg', 'iffl01_part01_c000.prg', 'iffl01_part02.bin']);
    expect(readFileSync(join(out, 'iffl01_part00_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'iffl01_part02.bin')).toString('latin1')).toBe('000500 ABC 000400 DEF 000300 GHI ');
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /IFFL parts/ })).toHaveCount(0);
  });
});

test("a mounted disk for Krill's loader built with TinyCrunch (revision 166): its files opened unpacked from the Krill script tab", async ({ app, page }) => {
  // fixtures/d64/krill-tc-demo.d64 (packages/core/test/krill-disk.test.ts): a BASIC boot program, the raster demo packed
  // with TinyCrunch in place, as Fossil's Space Beer has its parts, and a file unpacking elsewhere
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-tc-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-tc-demo.d64: "TINY CRUNCH", 3 files, a disk for Krill\'s loader with 2 files packed with TinyCrunch')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 2 files packed with TinyCrunch, loaded in the directory's order");
  const files = page.getByRole('table', { name: 'Krill files' });

  await test.step('the tab lists the files, where they load and where they unpack to', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-tc-demo.d64 (Krill's loader, TinyCrunch): 3 files, 2 unpacked");
    await expect(files.locator('tbody tr td:nth-child(3)')).toHaveText(['$0801–$080d', '$2cd6–$37ff', '$dd0d–$dfff']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$c000–$c7cf']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.tc', 'file02_c000.tc']);
    await expect(files.locator('tbody tr td:nth-child(7)')).toHaveText([
      'a BASIC program: loaded with LOAD and RUN · from 1/0', 'packed with TinyCrunch, unpacked in place · from 1/1', 'packed with TinyCrunch, unpacked elsewhere · from 1/13',
    ]);
  });

  await test.step('a row opens its file unpacked, as a PRG at where it unpacks to', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
  });

  await test.step("it copies cc1541's command line with the files as .tc", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the cc1541 command line')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("# cc1541 command line, rebuilt by Mimir Studio from krill-tc-demo.d64 (Krill's loader, TinyCrunch): 3 files, 2 of them packed.");
    expect(text).toContain('  -f "a" -w file01_0801.tc \\');
  });
});

test("Krill's loader loading by track and sector: the program's script, the files outside the directory and the calls in the files", async ({ workDir, app, page }) => {
  // fixtures/prg/krill-ts-script.prg and fixtures/d64/krill-ts-demo.d64 (packages/core/test/krill-exomizer.test.ts): a
  // program with version 146's resident at $0200 and calls of it as Triad's Continuum (2014) has them (ldx #track /
  // ldy #sector / jsr, a raw load to $e000 with the carry set), and a disk whose files are packed with Exomizer 2 (exomizer
  // mem -f), with a part whose code loads files by track and sector and by a table, one of them outside the directory
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/krill-ts-script.prg')] });
  await fromFileMenu(page, 'Open PRG files…');
  await expect(toast(page, 'Loaded krill-ts-script.prg at $0200')).toBeVisible();
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/krill-ts-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted krill-ts-demo.d64: "TS DEMO", 7 files, a disk for Krill\'s loader with 6 files packed with Exomizer 2, loaded by track and sector (1 not in the directory)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText("Krill's loader: 6 files packed with Exomizer 2, loaded by their track and sector (1 not in the directory)");
  const script = page.getByRole('table', { name: 'Krill script' }), files = page.getByRole('table', { name: 'Krill files' }), calls = page.getByRole('table', { name: 'Krill calls' });

  await test.step("the program's calls are the script, each with its file on the mounted disk", async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Krill script' }).click();
    await expect(page.getByRole('tab', { name: /Krill script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Krill script/ })).toContainText('11');
    await expect(page.locator('.spindle-head').nth(1)).toContainText("Krill's loader script: 3 loads from the code that calls the loader at $0200, $020b");
    await expect(page.locator('.spindle-head').nth(1)).toContainText("ldx #track / ldy #sector / jsr: this build names a file by where it starts); the files are krill-ts-demo.d64's");
    await expect(script.locator('tbody tr td:nth-child(1)')).toHaveText(['$0227', '$0232', '$023d']);
    await expect(script.locator('tbody tr td:nth-child(2)')).toHaveText(['load 1/1', 'load 1/14', 'load 1/12 to $e000']);
    await expect(script.locator('tbody tr td:nth-child(3)')).toHaveText(['file01_2000.exo → $2000–$2bb7', 'file06_c000.exo → $c000–$c1d0', 'file05_7000.prg']);
    await expect(script.locator('tbody tr td:nth-child(4)').nth(2)).toHaveText('the carry set: to where the call says, not its load address');
  });

  await test.step('the files: the directory\'s, then the one outside it that the table loads, and the calls in their code', async () => {
    await expect(page.locator('.spindle-head').first()).toContainText("Files of krill-ts-demo.d64 (Krill's loader, Exomizer 2): 8 files, 6 unpacked");
    await expect(page.locator('.spindle-head').first()).toContainText("this build loads a file by its track and sector, as the calls in the files' code show; 1 file is not in the directory");
    await expect(files.locator('tbody tr td:nth-child(1)')).toHaveText(['$00', '$01', '$02', '$03', '$04', '$05', '$06', '1/6']);
    await expect(files.locator('tbody tr td:nth-child(2)').last()).toHaveText('not in the directory');
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_2000.exo', 'file02_4000.exo', 'file03_6000.exo', 'file04_6800.exo', 'file05_7000.prg', 'file06_c000.exo', 't01s06_5000.exo']);
    await expect(files.locator('tbody tr td:nth-child(7)').nth(1)).toHaveText('packed with Exomizer 2, unpacked in place · from 1/1 · the directory shows 0 blocks (3) · loaded by the program at $0227, file06_c000.exo at $c000');
    await expect(files.locator('tbody tr td:nth-child(7)').last()).toHaveText('packed with Exomizer 2, unpacked elsewhere · from 1/6 · not in the directory · loaded by file06_c000.exo at $c010');
    await expect(calls.locator('tbody tr td:nth-child(2)')).toHaveText(['$c000', '$c010', '$c010', '$c010', '$c010', '$c01b']);
    await expect(calls.locator('tbody tr td:nth-child(3)')).toHaveText(['$020b', '$020b', '$020b', '$020b', '$020b', '$0200']);
    await expect(calls.locator('tbody tr td:nth-child(4)')).toHaveText(['load 1/1', 'load 1/4 (table $c030, entry 0)', 'load 1/6 (table $c030, entry 1)', 'load 1/8 (table $c030, entry 2)', 'load 1/10 (table $c030, entry 3)', 'load 1/12 to $e000']);
  });

  await test.step('it copies the script with cc1541\'s command line, and saves the files with both', async () => {
    await page.locator('.xref').nth(1).getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, "Copied Krill's loader script")).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("; Krill's loader script, read back by Mimir Studio from the code that calls the loader at $0200 and $020b: 3 loads.");
    expect(text).toContain(`  ${'load 1/12 to $e000'.padEnd(38)} ; $023d, file05_7000.prg`);
    expect(text).toContain("# cc1541 command line, rebuilt by Mimir Studio from krill-ts-demo.d64 (Krill's loader, Exomizer 2): 8 files, 6 of them packed.");
    const out = join(workDir, 'krill-ts-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 8 files of krill-ts-demo\.d64 to .* \(6 of them unpacked as well\), and krill-ts-demo-cc1541\.sh, cc1541's command line that writes the disk again, and krill-ts-demo-krill-script\.txt, the program's calls of the loader$/)).toBeVisible();
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['t01s06_5000.exo', 't01s06_5000.prg', 'krill-ts-demo-krill-script.txt', 'krill-ts-demo-cc1541.sh']));
    expect(readFileSync(join(out, 'krill-ts-demo-krill-script.txt'), 'utf8').split('\n')[0]).toBe(text[0]);
  });

  await test.step('a script row goes to its code; its button opens the file it loads, unpacked', async () => {
    await script.getByRole('row', { name: /load 1\/1\b/ }).click();
    await expect(statusBar(page)).toContainText('$0227');
    await script.getByRole('button', { name: 'Open file06_c000.exo' }).click();
    await expect(toast(page, 'Loaded file06_c000.prg at $c000')).toBeVisible();
    // marked in the script and in the files
    await expect(inProject(script, 2)).toHaveText(['load 1/14']);
    await expect(inProject(files, 6)).toHaveText(['file06_c000.exo']);
    await expect(inProject(calls, 5)).toHaveCount(0);
    // a call in a file's code opens the file it loads: marked in the calls, the files and the script
    await calls.locator('tbody tr').first().click();
    await expect(toast(page, 'Loaded file01_2000.prg at $2000')).toBeVisible();
    await expect(inProject(calls, 4)).toHaveText(['load 1/1']);
    await expect(inProject(files, 6)).toHaveText(['file01_2000.exo']);
    await expect(inProject(script, 2)).toHaveText(['load 1/1']);
  });
});

test('a mounted disk for the Covert Bitops loader: its files in the Covert script tab, opened unpacked, makedisk\'s command file copied and saved', async ({ workDir, app, page }) => {
  // fixtures/d64/covert-demo.d64 (packages/core/test/covert-disk.test.ts): a BASIC boot that loads "01" by its letters,
  // the raster demo packed with exomizer level, a Pucrunch file, an Exomizer 3 file and one as it is, laid out by makedisk
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/covert-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted covert-demo.d64: "COVERT DEMO", 5 files, a disk for the Covert Bitops loader (version 2, 3 files packed (Exomizer 1/2, Exomizer 3, Pucrunch), 1 load call read from the code)')).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText('Covert Bitops loader: version 2, 3 files packed (Exomizer 1/2, Exomizer 3, Pucrunch), 1 load call read from the code; files loaded by name, laid out by makedisk');
  const files = page.getByRole('table', { name: 'Covert files' });

  await test.step('the Explorer opens the tab, a row per file, the calls and the command file under them', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'Covert script' }).click();
    await expect(page.getByRole('tab', { name: /Covert script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /Covert script/ })).toContainText('5');
    await expect(page.locator('.spindle-head').first()).toContainText('Files of covert-demo.d64 (Covert Bitops loader, version 2): 5 files, 3 unpacked');
    await expect(page.locator('.spindle-head').first()).toContainText('laid out by makedisk');
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"COVERT DEMO"', '"01 RASTER"', '"02 ART"', '"03 MUSIC"', '"04 TEXT"']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['—', '$0801–$37ff', '$4000–$47cf', '$1000–$15db', '—']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['file00_0801.prg', 'file01_0801.exo', 'file02_4000.puc', 'file03_1000.exo3', 'file04_0400.prg']);
    await expect(files.locator('tbody tr').nth(1).locator('td:nth-child(7)')).toHaveText('Exomizer 1/2 (exomizer level (Exomizer 1: exomizer -r)) · loaded by $080d · from 17/1');
    await expect(page.getByRole('table', { name: 'Covert calls' }).locator('tbody tr td:nth-child(4)')).toHaveText(['ldx #"0" / ldy #"1" / jsr $c000']);
    await expect(page.getByLabel('Covert script', { exact: true })).toContainText('file01_0801.exo 01_RASTER');
    await expect(page.getByLabel('Covert script', { exact: true })).toContainText('makedisk covert-demo.d64 covert-demo.seq COVERT_DEMO_______CB_2A 10');
  });

  await test.step('a row loads its file into Mimir unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /file01_0801/ }).click();
    await expect(toast(page, 'Loaded file01_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['file01_0801.exo']);
    await files.getByRole('button', { name: 'Add file02_4000.puc to this project' }).click();
    await expectFiles(page, ['file01_0801.prg', 'file02_4000.prg']);
    await expect(inProject(files, 6)).toHaveText(['file01_0801.exo', 'file02_4000.puc']);
  });

  await test.step("it copies makedisk's command file, with the notes and the command line", async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the makedisk command file')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe('; makedisk command file, rebuilt by Mimir Studio from covert-demo.d64 (Covert Bitops loader, version 2): 5 files, 3 of them packed.');
    expect(text.slice(text.indexOf(''))).toEqual(['', 'file00_0801.prg COVERT_DEMO', 'file01_0801.exo 01_RASTER', 'file02_4000.puc 02_ART', 'file03_1000.exo3 03_MUSIC', 'file04_0400.prg 04_TEXT', '',
      '; makedisk covert-demo.d64 covert-demo.seq COVERT_DEMO_______CB_2A 10']);
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the command file', async () => {
    const out = join(workDir, 'covert-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 5 files of covert-demo\.d64 to .* \(3 of them unpacked as well\), covert-demo\.seq, makedisk's command file that writes the disk again, and covert-demo-makedisk\.txt$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['covert-demo-makedisk.txt', 'covert-demo.seq', 'file00_0801.prg', 'file01_0801.exo', 'file01_0801.prg', 'file02_4000.prg', 'file02_4000.puc', 'file03_1000.exo3', 'file03_1000.prg', 'file04_0400.prg']);
    expect(readFileSync(join(out, 'file01_0801.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    // as it is on the disk: exomizer level, where it ends ($3800) high byte first
    expect([...readFileSync(join(out, 'file01_0801.exo')).subarray(0, 2)]).toEqual([0x38, 0x00]);
    expect(readFileSync(join(out, 'covert-demo.seq'), 'utf8').split('\r\n')).toEqual(['file00_0801.prg COVERT_DEMO', 'file01_0801.exo 01_RASTER', 'file02_4000.puc 02_ART', 'file03_1000.exo3 03_MUSIC', 'file04_0400.prg 04_TEXT', '']);
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /Covert script/ })).toHaveCount(0);
  });
});

test("a mounted disk for DLoC's loader: its files in the order they load, the parts' calls, opened unpacked, the script copied and saved", async ({ workDir, app, page }) => {
  // fixtures/d64/dloc-demo.d64 (packages/core/test/dloc-disk.test.ts): a boot laid out as Six's packer lays it out that
  // loads PART1 by its name, PART1 the raster demo packed with ZX0 (and a load of PART2 after it), PART2 opening DATA
  // by its name and MUSIC through a table, both not packed
  const summary = '2 files packed with ZX0, 3 load calls read from the code; BOOT → PART1 → PART2 (a part reads DATA, MUSIC)';
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/dloc-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, `Mounted dloc-demo.d64: "DLOC DEMO", 5 files, a disk for DLoC's loader (${summary})`)).toBeVisible();
  await openSection(page, 'Disk');
  await expect(page.locator('.disk-spindle')).toContainText(`DLoC's loader: ${summary}; files loaded by name`);
  const files = page.getByRole('table', { name: 'DLoC files' });

  await test.step('the Explorer opens the tab: a row per file in the order they load, the calls and the script under them', async () => {
    await page.locator('.disk-spindle').getByRole('button', { name: 'DLoC script' }).click();
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toContainText('5');
    await expect(page.locator('.spindle-head').first()).toContainText("Files of dloc-demo.d64 (DLoC's loader): 5 files, 3 unpacked");
    await expect(files.locator('tbody tr td:nth-child(2)')).toHaveText(['"BOOT"', '"PART1"', '"PART2"', '"DATA"', '"MUSIC"']);
    await expect(files.locator('tbody tr td:nth-child(4)')).toHaveText(['$0801–$081b', '$0801–$380d', '$0801–$0fe6', '—', '—']);
    await expect(files.locator('tbody tr td:nth-child(6)')).toHaveText(['boot.prg', 'part1.zx0', 'part2.zx0', 'data.prg', 'music.prg']);
    await expect(files.locator('tbody tr').nth(1).locator('td:nth-child(7)')).toHaveText('ZX0, unpacked while it loads; starts at $0810 · loaded by $0813 in "BOOT" · from 1/2');
    await expect(files.locator('tbody tr').nth(4).locator('td:nth-child(7)')).toContainText('named in "PART2" at $0a03');
    await expect(page.getByRole('table', { name: 'DLoC calls' }).locator('tbody tr td:nth-child(5)')).toHaveText([
      'lda #$05 / ldx #<name / ldy #>name / jmp $fc00 ("PART1")', 'lda #$05 / ldx #<name / ldy #>name / jmp $fc00 ("PART2")',
      'lda #$04 / ldx #<name / ldy #>name / clc / jsr $fc03 ("DATA")', 'sec / jsr $fc03', 'lda #$08 / jsr $fc06', 'ldx #$00 / ldy #$0b / jsr $fc09',
    ]);
    await expect(page.getByLabel('DLoC script', { exact: true })).toContainText(';       $3800: loads "PART2"');
    await expect(page.getByLabel('DLoC script', { exact: true })).toContainText('c1541 -format "dloc demo,26" d64 dloc-demo.d64 -write boot.prg "boot" -write part1.zx0 "part1"');
  });

  await test.step('a row loads its file into Mimir unpacked, as a PRG at where it unpacks to; + adds one', async () => {
    await files.getByRole('row', { name: /part1\.zx0/ }).click();
    await expect(toast(page, 'Loaded part1_0801.prg at $0801')).toBeVisible();
    // the raster demo, as it was before it was packed
    await expect(listing(page).locator('.row', { hasText: 'BasicUpstart2(start)' }).first()).toBeVisible();
    await expect(inProject(files, 6)).toHaveText(['part1.zx0']);
    await files.getByRole('button', { name: 'Add boot.prg to this project' }).click();
    await expectFiles(page, ['part1_0801.prg', 'boot_0801.prg']);
    await expect(inProject(files, 6)).toHaveText(['boot.prg', 'part1.zx0']);
  });

  await test.step('it copies the script: the files in the order they load and c1541 writing the disk again', async () => {
    await page.getByRole('button', { name: 'Copy script' }).click();
    await expect(toast(page, 'Copied the DLoC script')).toBeVisible();
    const text = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n').split('\n');
    expect(text[0]).toBe("; DLoC's loader (Six/Dark Lords of Chaos), read by Mimir Studio from dloc-demo.d64: 5 files, 2 of them packed with ZX0.");
    expect(text).toContain(';       $0a03: the name "MUSIC" (what it opens)');
    expect(text[text.length - 1]).toBe('c1541 -format "dloc demo,26" d64 dloc-demo.d64 -write boot.prg "boot" -write part1.zx0 "part1" -write part2.zx0 "part2" -write data.prg "data" -write music.prg "music"');
  });

  await test.step('Save files… saves every file as it is on the disk and unpacked, with the script', async () => {
    const out = join(workDir, 'dloc-files');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await page.getByRole('button', { name: 'Save files…' }).click();
    await expect(toast(page, /^Saved 5 files of dloc-demo\.d64 to .* \(3 of them unpacked as well\), and dloc-demo-dloc\.txt: the files in the order they load and c1541's command line that writes the disk again$/)).toBeVisible();
    expect(readdirSync(out).sort()).toEqual(['boot.prg', 'boot_0801.prg', 'data.prg', 'dloc-demo-dloc.txt', 'music.prg', 'part1.zx0', 'part1_0801.prg', 'part2.zx0', 'part2_0801.prg']);
    const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
    expect(readFileSync(join(out, 'part1_0801.prg')).subarray(0, demo.length)).toEqual(demo);
    // as it is on the disk: where it unpacks to and where it starts, then the stream
    expect([...readFileSync(join(out, 'part1.zx0')).subarray(0, 4)]).toEqual([0x01, 0x08, 0x10, 0x08]);
  });

  await test.step('ejecting the disk takes the tab away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(page.getByRole('tab', { name: /DLoC script/ })).toHaveCount(0);
  });
});

test('the tab row fits a small window: the listing tools lose their labels, then move into the ⋯ menu', async ({ app, page }) => {
  await waitForListing(page);
  const row = page.locator('main.main > .tabs');
  const fits = () => row.evaluate(el => el.scrollWidth <= el.clientWidth);
  const size = (w: number) => app.evaluate(({ BrowserWindow }, width) => { BrowserWindow.getAllWindows()[0].setSize(width, 860); }, w);
  const more = page.getByRole('button', { name: 'Listing tools' });
  const find = page.locator('.tab-tools').getByRole('button', { name: /^Find/ });
  const view = page.getByRole('button', { name: 'Listing view', exact: true });

  await test.step('the default window: every tool in the row, with its name for the screen reader and the tooltip; the listing\'s view in its own corner', async () => {
    expect(await fits()).toBe(true);
    await expect(find).toBeVisible();
    await expect(more).toBeHidden();
    // (the view's switches are not in the tab row: Data as code, Offset, Cycles, Text and the left column)
    await expect(row.getByRole('button', { name: 'Data as code' })).toHaveCount(0);
    await expect(row.getByRole('group', { name: 'Left column' })).toHaveCount(0);
    const corner = await view.boundingBox(), list = await listing(page).boundingBox();
    expect(corner!.y - list!.y).toBeLessThan(12);
    expect(list!.x + list!.width - (corner!.x + corner!.width)).toBeLessThan(30);
  });

  await test.step('a 1366 px laptop screen: the tools stay in the row, every tab keeps its name', async () => {
    await size(1366);
    await expect(find).toBeVisible();
    await expect(more).toBeHidden();
    expect(await fits()).toBe(true);
  });

  await test.step('a 1280 px window: the tools are in the ⋯ menu, the listing\'s view still in its corner', async () => {
    await size(1280);
    await expect(more).toBeVisible();
    expect(await fits()).toBe(true);
    await expect(find).toBeHidden();
    await more.click();
    await expect(page.getByRole('menuitem', { name: /^Find/ })).toBeVisible();
    await expect(page.getByRole('menuitemcheckbox')).toHaveCount(0);
    // the ⋯ button closes its menu again
    await more.click();
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(view).toBeVisible();
    expect(await listingView(page, 'Cycles', true)).toBe(true);
    await expect(listing(page).locator('.cyc')).not.toHaveCount(0);
    await listingView(page, 'Cycles', false);
  });

  await test.step('every width between: the row fits, nothing is cut off', async () => {
    for (let w = 2000; w >= 1100; w -= 20) {
      await size(w);
      await expect.poll(fits, { message: `a ${w} px window` }).toBe(true);
    }
  });

  await test.step('narrower: the other tabs show only their icons and still open by name', async () => {
    await size(1100);
    expect(await fits()).toBe(true);
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await expect(page.getByRole('tab', { name: 'Graphics' })).toHaveAttribute('aria-selected', 'true');
  });
});

test('the listing\'s view: Data as code, Offset, Cycles, Text and the left column in a box under the icon in the listing\'s corner', async ({ page }) => {
  await waitForListing(page);
  const view = page.getByRole('button', { name: 'Listing view', exact: true });
  const box = page.getByRole('dialog', { name: 'Listing view' });

  await test.step('the icon stays in the listing\'s top right corner while the lines scroll under it', async () => {
    const at = await view.boundingBox(), list = await listing(page).boundingBox();
    expect(at!.y - list!.y).toBeLessThan(12);
    await listing(page).evaluate(el => { el.scrollTop = 3000; });
    await expect.poll(async () => Math.round((await view.boundingBox())!.y)).toBe(Math.round(at!.y));
    await listing(page).evaluate(el => { el.scrollTop = 0; });
  });

  await test.step('the box has a switch for each, the left column under them, and stays open while they are switched', async () => {
    await goTo(page, 'irq_08b7');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08b7');
    await view.click();
    await expect(box).toBeVisible();
    await expect(view).toHaveAttribute('aria-expanded', 'true');
    await expect(box.getByRole('switch')).toHaveCount(5);
    await expect(box.getByRole('switch', { name: 'Data as code' })).not.toBeChecked();
    await expect(box.getByRole('switch', { name: 'Offset' })).toBeChecked();
    await expect(box.getByRole('switch', { name: 'Cycles' })).not.toBeChecked();
    await expect(box.getByRole('switch', { name: 'Text columns' })).not.toBeChecked();
    await expect(box.getByRole('switch', { name: 'Data graphs' })).not.toBeChecked();
    await expect(box.getByRole('group', { name: 'Left column' }).getByRole('button', { name: 'Address' })).toHaveAttribute('aria-pressed', 'true');
    // (it opens under the icon, its right edge at the icon's)
    const b = await box.boundingBox(), v = await view.boundingBox();
    expect(b!.y).toBeGreaterThan(v!.y + v!.height);
    expect(Math.abs(b!.x + b!.width - (v!.x + v!.width))).toBeLessThan(2);
    await box.getByRole('switch', { name: 'Cycles' }).click();
    await box.getByRole('switch', { name: 'Text columns' }).click();
    await expect(listing(page).locator('.cyc')).not.toHaveCount(0);
    await expect(listing(page).locator('.tcol')).not.toHaveCount(0);
    await expect(box).toBeVisible();
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'listing-view.png') });
  });

  await test.step('Esc closes the box and gives the keys back to the listing, without going back', async () => {
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(listing(page)).toBeFocused();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08b7');
    // V is the listing's again: the Text columns off
    await page.keyboard.press('v');
    await expect(listing(page).locator('.tcol')).toHaveCount(0);
  });

  await test.step('a click outside the box closes it; the icon closes it too', async () => {
    await view.click();
    await expect(box).toBeVisible();
    await page.locator('main.main > .tabs > .grow').click();
    await expect(box).toBeHidden();
    await view.click();
    await expect(box).toBeVisible();
    await view.click();
    await expect(box).toBeHidden();
    await listingView(page, 'Cycles', false);
    await expect(listing(page).locator('.cyc')).toHaveCount(0);
  });

  await test.step('while the debugger\'s live code is in the listing\'s place the icon is not there (it covered the live head), with LISTING it is', async () => {
    await listing(page).focus();
    await page.keyboard.press('Control+F5');
    const pick = page.getByRole('radiogroup', { name: 'Shown in the listing\'s place' });
    await expect(pick.getByRole('radio', { name: 'LIVE' })).toHaveAttribute('aria-checked', 'true', { timeout: 20_000 });
    await expect(view).toBeHidden();
    await expect(page.getByRole('button', { name: 'Show in Memory' })).toBeVisible();
    await pick.getByRole('radio', { name: 'LISTING' }).click();
    await expect(view).toBeVisible();
    await page.keyboard.press('Control+Shift+F5');
    await expect(pick).toBeHidden();
    await expect(view).toBeVisible();
  });
});

test('the bottom panel starts folded, the banner over the listing is one line, and the listing\'s keys are in a box under Keys (?)', async ({ page }) => {
  await waitForListing(page);
  const bottom = page.locator('section.bottom');
  const banner = page.locator('.welcome.welcome-line');
  const keys = page.getByRole('button', { name: /^Keys/ });
  const box = page.getByRole('dialog', { name: 'Keys in the listing' });

  await test.step('the bottom panel starts folded to its tab row (the tests have it open), and the listing has the room', async () => {
    await page.evaluate(() => localStorage.removeItem('kr.bottomPanel'));
    await page.reload();
    await waitForListing(page);
    await expect(bottom).toHaveClass(/collapsed/);
    expect((await bottom.boundingBox())!.height).toBeLessThan(40);
    expect((await listing(page).boundingBox())!.height).toBeGreaterThan(600);
  });

  await test.step('a tab opens it, it stays as it was left, and Ctrl+J folds it again', async () => {
    await page.getByRole('tab', { name: /^Problems/ }).click();
    await expect(bottom).not.toHaveClass(/collapsed/);
    await expect(page.locator('.bottom-body')).toContainText('No problems found.');
    await page.reload();
    await waitForListing(page);
    await expect(bottom).not.toHaveClass(/collapsed/);
    await listing(page).focus();
    await page.keyboard.press('Control+j');
    await expect(bottom).toHaveClass(/collapsed/);
  });

  await test.step('the banner is one line: what was found, Keys and its X', async () => {
    await expect(banner).toContainText('raster-demo.prg is analysed: 26 blocks');
    expect((await banner.boundingBox())!.height).toBeLessThan(44);
    await expect(keys).toHaveAttribute('aria-expanded', 'false');
  });

  await test.step('Keys opens the keys in a box under it, the whole box in the window; Esc closes it and gives the keys back to the listing without going back', async () => {
    await goTo(page, 'irq_08b7');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08b7');
    await keys.click();
    await expect(box).toBeVisible();
    await expect(keys).toHaveAttribute('aria-expanded', 'true');
    await expect(box.locator('.c64s-views-head')).toHaveText(['Names and comments', 'Moving and looking', 'Blocks', 'Running']);
    await expect(box).toContainText('rename the line\'s label');
    await expect(box).toContainText('mark as code, bytes, words, text');
    const b = (await box.boundingBox())!, k = (await keys.boundingBox())!;
    expect(b.y).toBeGreaterThan(k.y + k.height);
    expect(Math.abs(b.x + b.width - (k.x + k.width))).toBeLessThan(2);
    expect(b.y + b.height).toBeLessThan(await page.evaluate(() => innerHeight));
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(listing(page)).toBeFocused();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('08b7');
  });

  await test.step('? opens and closes it, so does Keys, and a click outside closes it', async () => {
    await page.keyboard.press('?');
    await expect(box).toBeVisible();
    await page.keyboard.press('?');
    await expect(box).toBeHidden();
    await keys.click();
    await expect(box).toBeVisible();
    await keys.click();
    await expect(box).toBeHidden();
    await keys.click();
    await expect(box).toBeVisible();
    await page.locator('main.main > .tabs > .grow').click();
    await expect(box).toBeHidden();
  });

  await test.step('with the banner dismissed, ? still shows the keys, in the listing\'s top right corner, and so does the command', async () => {
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(banner).toHaveCount(0);
    await listing(page).focus();
    await page.keyboard.press('?');
    await expect(box).toBeVisible();
    const b = (await box.boundingBox())!, l = (await listing(page).boundingBox())!;
    expect(Math.abs(b.y - l.y)).toBeLessThan(12);
    expect(b.x + b.width).toBeLessThanOrEqual(l.x + l.width);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('listing\'s keys');
    await q.press('Enter');
    await expect(box).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });
});

test('the title bar: Verify and Export in the menu beside Build & Run, Terminal and Editor as icons, the theme in Settings', async ({ app, page }) => {
  await waitForListing(page);
  const bar = page.locator('.titlebar'), more = bar.getByRole('button', { name: 'Build, verify and export' });

  await test.step('no Verify, Export or theme button; Terminal and Editor are icons; Build & Run and Settings in a window of 1100 px', async () => {
    await expect(bar.getByRole('button', { name: /Verify/ })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Toggle theme' })).toHaveCount(0);
    for (const name of ['Terminal', 'Editor']) await expect(bar.getByRole('button', { name, exact: true })).toHaveText('');
    await expect(bar.getByRole('button', { name: /Build & Run/ })).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800));
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(1110);
    const w = await page.evaluate(() => window.innerWidth);
    for (const b of [bar.getByRole('button', { name: /Build & Run/ }), more, bar.getByRole('button', { name: 'Settings', exact: true })]) {
      const r = (await b.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(w);
    }
    await expect(bar.getByRole('button', { name: /Build & Run/ })).toContainText('Build & Run');
  });

  await test.step('the menu: where Build & Run runs it (Mimir\'s C64 ticked, VICE), Verify, Export, the editor and the terminal; Verify from it verifies', async () => {
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemcheckbox')).toHaveText([/^Mimir's C64: build with KickAss.jar and run there, Debug in Mimir going on\s*F5$/, /^VICE \(x64sc\): build with KickAss.jar and run there$/]);
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Mimir's C64/ })).toBeChecked();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^VICE/ })).not.toBeChecked();
    await expect(menu.getByRole('menuitem')).toHaveText([/^C64 Ultimate: build with KickAss\.jar and run on it \(its address is asked for first\)\s*Alt\+F5$/, /^C64 Ultimate…: its window/, /^Verify the round-trip/, /^Export the Kick Assembler project to a folder…/, /^Open the export in/, /^Open a terminal in the project folder/]);
    // in the window, under the button
    const m = (await menu.boundingBox())!, b = (await more.boundingBox())!;
    expect(m.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(m.x + m.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
    // the button closes it again
    await more.click();
    await expect(menu).toBeHidden();
    await expect(statusBar(page)).toContainText('round-trip not verified');
    await fromBuildMenu(page, /^Verify/);
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('the theme in Settings → General: light, kept, and dark again', async () => {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    for (const theme of ['light', 'dark']) {
      await bar.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings.getByRole('tab', { name: 'General' }).click();
      const pick = settings.getByLabel('Theme', { exact: true });
      await expect(pick).toHaveValue(theme === 'light' ? 'dark' : 'light');
      await pick.selectOption(theme);
      await settings.getByRole('button', { name: 'Save settings' }).click();
      await expect(settings).toBeHidden();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => localStorage.getItem('kr.theme'))).toContain(theme);
    }
  });
});

test('the help that stood under Graphics, Memory and the memory map is under a ? beside one line of it', async ({ page }) => {
  await waitForListing(page);
  /** the box of a ?: opened by a click, its text, closed by Esc (the keys back to `back`) and by a click outside it */
  const help = async (name: string, text: RegExp, back: Locator | null, outside: Locator) => {
    const q = page.getByRole('button', { name, exact: true }), box = page.getByRole('note', { name });
    await expect(box).toHaveCount(0);
    await q.click();
    await expect(q).toHaveAttribute('aria-expanded', 'true');
    await expect(box).toContainText(text);
    // under the ?
    const b = (await box.boundingBox())!, k = (await q.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(k.y + k.height - 2);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    if (back) await expect(back).toBeFocused();
    await q.click();
    await expect(box).toBeVisible();
    await outside.click({ position: { x: 4, y: 4 } });
    await expect(box).toHaveCount(0);
  };

  await test.step('the memory map: no paragraph under it, its help under the ? in its head; Zoom to the loaded pages one line', async () => {
    const insp = page.locator('.inspector');
    await expect(insp).not.toContainText('Click to jump');
    await expect(insp).not.toContainText('off shows all 64 KB');
    const fit = insp.getByText('Zoom to the loaded pages');
    expect((await fit.boundingBox())!.height).toBeLessThan(26);
    await help('How to use the memory map', /^Click to jump, drag to select a range..*all 64 KB.$/, null, insp.locator('.legend'));
  });

  await test.step('Graphics: one line with nothing selected, the rest under its ?; Esc gives the keys back to the view', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics'), row = view.getByRole('status');
    // (the line alone: the ? is in the row too)
    await expect(row.locator('.gfxv-short')).toHaveText('Click a character to select it, Shift+click or drag for more');
    expect((await row.boundingBox())!.height).toBeLessThan(40);
    await help('How to use Graphics', /then mark it as the graphics it is. Dark cells are not loaded/, view, row);
    // the line follows the mode
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await expect(row.locator('.gfxv-short')).toHaveText('Click a sprite to select it, Shift+click or drag for more');
    await view.getByRole('button', { name: 'Font per row' }).click();
    await expect(row.locator('.gfxv-short')).toHaveText('Each row in its own font: click a row to select its font');
    await view.getByRole('button', { name: 'How to use Graphics', exact: true }).click();
    await expect(page.getByRole('note', { name: 'How to use Graphics' })).toContainText('Each row is drawn with its own font, 2 KB after the font of the row above');
    await page.keyboard.press('Escape');
    await view.getByRole('button', { name: 'Characters' }).click();
  });

  await test.step('Memory: one line and Select to the next 0 in one row; the keys under its ?, Esc back to the dump', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    const view = page.locator('.monv'), row = view.locator('.gfxv-sel');
    await expect(row).toContainText('Click a byte to put the cursor there, Shift+click or drag to select');
    await expect(row.getByRole('button', { name: /Select to the next 0/ })).toBeVisible();
    expect((await row.boundingBox())!.height).toBeLessThan(44);
    await help('How to use Memory', /arrow keys to move, 0 to select to the 0 that ends a text, Enter to mark the selection as text/, view.getByLabel('Memory dump'), row);
  });
});

test('Graphics and Memory: the settings in a View box under the icon in the head, which stays one line', async ({ page }) => {
  await waitForListing(page);
  const one = async (head: Locator) => {
    // the head is one line in the default window: the modes, View and Go to beside each other
    const tops = await head.evaluate(el => [...el.querySelectorAll(':scope > .view-modes, :scope > .view-aside')].map(e => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
    expect(Math.abs(tops[0] - tops[1])).toBeLessThan(4);
  };

  await test.step('Graphics: no row of settings under the head; View opens them in a box under it, which stays open while they change', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics'), head = view.locator('.view-head');
    const btn = view.getByRole('button', { name: 'Graphics view', exact: true }), box = page.getByRole('dialog', { name: 'Graphics view' });
    await expect(view.locator('.gfxv-bar')).toHaveCount(0);
    await expect(view.getByLabel('Zoom')).toHaveCount(0);
    await one(head);
    await btn.click();
    await expect(box).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Colours/]);
    // under the button, its right edge at the button's
    const b = (await box.boundingBox())!, k = (await btn.boundingBox())!;
    expect(b.y).toBeGreaterThan(k.y + k.height);
    expect(Math.abs(b.x + b.width - (k.x + k.width))).toBeLessThan(2);
    const picture = view.locator('.gfxv-canvas canvas');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 2}px`);
    await box.getByLabel('Zoom').selectOption('3');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 3}px`);
    await box.getByLabel('Zoom').selectOption('2');
    await expect(box).toBeVisible();
    // Screens add its Characters, Font per row its Fonts (the box follows the mode, open)
    await view.getByRole('button', { name: 'Screens', exact: true }).click();
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Characters/, /^Colours/]);
    await btn.click();
    await expect(box).toBeHidden();
    await view.getByRole('button', { name: 'Font per row' }).click();
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Fonts/, /^Layout/, /^Colours/]);
  });

  await test.step('Graphics: Esc closes it and gives the keys back to the view, a click outside closes it', async () => {
    const view = page.getByLabel('Memory as graphics'), box = page.getByRole('dialog', { name: 'Graphics view' });
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(view).toBeFocused();
    await view.getByRole('button', { name: 'Characters' }).click();
    await view.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await expect(box).toBeVisible();
    // (at its left end: the box covers its middle)
    await view.locator('.gfxv-sel').click({ position: { x: 4, y: 4 } });
    await expect(box).toBeHidden();
  });

  await test.step('Memory: Layout and Text in its View box, Find in its row; Esc gives the keys back to the dump', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    const view = page.locator('.monv'), head = view.locator('.view-head');
    const btn = view.getByRole('button', { name: 'Memory view', exact: true }), box = page.getByRole('dialog', { name: 'Memory view' });
    await expect(view.getByLabel('Bytes per row')).toHaveCount(0);
    await expect(view.getByLabel('Find in memory')).toBeVisible();
    await one(head);
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Text/]);
    const row = view.locator('.mon-row').first();
    await expect(row.locator('.mon-b')).toHaveCount(16);
    await box.getByLabel('Bytes per row').selectOption('8');
    await expect(row.locator('.mon-b')).toHaveCount(8);
    await box.getByLabel('Bytes per row').selectOption('16');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(view.getByLabel('Memory dump')).toBeFocused();
  });
});

test('the Raster IRQs panel lists every IRQ handler with its $d012 and $d011 and goes to it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: /Raster IRQs/ }).click();
  const table = page.getByRole('table', { name: 'Raster IRQs' });
  await expect(page.locator('.raster .xref-head')).toContainText('1 raster interrupt, 1 handler');
  const row = table.locator('tbody tr').first();
  await expect(row.locator('td')).toHaveText(['98 ($062)', '$62', '$1b', 'irq_08b7', '$0836', 'main code via $0314']);
  await row.getByRole('button', { name: 'irq_08b7' }).click();
  await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
  await row.getByRole('button', { name: '$0836' }).click();
  await expect(statusBar(page)).toContainText('$0836');
});

test('the inspector writes a table in binary or decimal and words as numbers, several a row', async ({ page }) => {
  await waitForListing(page);
  const format = page.getByRole('group', { name: 'Number format' });
  await goTo(page, 'colors_0939');
  await expect(format.getByRole('button', { name: 'Hex' })).toHaveAttribute('aria-pressed', 'true');

  await test.step('a table: binary, then 4 bytes a row', async () => {
    await format.getByRole('button', { name: 'Bin' }).click();
    await expect(format.getByRole('button', { name: 'Bin' })).toHaveAttribute('aria-pressed', 'true');
    expect(rowAt(await listingRows(page), '0939')?.text).toMatch(/^\.byte %00000110, %00001110, %00000011/);
    await page.getByLabel('Bytes per row').fill('4');
    await page.getByLabel('Bytes per row').press('Enter');
    expect(rowAt(await listingRows(page), '0939')?.text).toBe('.byte %00000110, %00001110, %00000011, %00000001');
    expect(rowAt(await listingRows(page), '093d')?.text).toMatch(/^\.byte %00000011/);
  });

  await test.step('the same bytes as words: addresses by default, then decimal, 4 a row; F7 verifies', async () => {
    await listing(page).focus();
    await page.keyboard.press('w');
    await expect(format.getByRole('button', { name: 'Addr' })).toHaveAttribute('aria-pressed', 'true');
    expect(rowAt(await listingRows(page), '0939')?.text).toBe('.word $0e06');
    await format.getByRole('button', { name: 'Dec' }).click();
    await page.getByLabel('Words per row').fill('4');
    await page.getByLabel('Words per row').press('Enter');
    expect(rowAt(await listingRows(page), '0939')?.text).toBe('.word 3590, 259, 3587, 6');
    await listing(page).focus();
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    // Ctrl+Z goes back to addresses
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect(rowAt(await listingRows(page), '0939')?.text).toBe('.word $0e06');
  });
});

test('the Memory tab finds text as PETSCII and as screen codes, and bytes, and steps through the hits', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const q = page.getByLabel('Find in memory'), status = page.getByLabel('Find result');
  const bar = page.getByLabel('Memory as the VICE monitor shows it').locator('.gfxv-sel');

  await test.step('text: the title in PETSCII and the greeting in screen codes, Enter and Shift+Enter step', async () => {
    await q.fill('mimir');
    await expect(status).toHaveText('2 matches');
    await q.press('Enter');
    await expect(status).toHaveText('1 of 2 matches · PETSCII');
    await expect(bar).toContainText('$0949–$094d');
    await q.press('Enter');
    await expect(status).toHaveText('2 of 2 matches · screen codes');
    await expect(bar).toContainText('$0994–$0998');
    await q.press('Shift+Enter');
    await expect(status).toHaveText('1 of 2 matches · PETSCII');
    await expect(page.locator('.mon-b.hit, .mon-b.hit-cur')).toHaveCount(10);
  });

  await test.step('bytes: hex pairs with ?? for any byte, and an error for what is no byte', async () => {
    await page.getByRole('group', { name: 'Find as' }).getByRole('button', { name: 'Bytes' }).click();
    await q.fill('8d ?? d0');
    await expect(status).toContainText('matches');
    await page.getByRole('button', { name: 'Next match' }).click();
    await expect(status).toContainText('1 of');
    await q.fill('8d 2');
    await expect(status).toContainText('is not a byte');
    await expect(q).toHaveClass(/bad/);
    await q.press('Escape');
    await expect(q).toHaveValue('');
  });
});

test('the Memory tab selects from the start of a text to the 0 that ends it, with 0 or the button', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const view = page.getByLabel('Memory as the VICE monitor shows it'), bar = view.locator('.gfxv-sel[role="status"]');
  const byte = (a: number) => view.locator(`.mon-b[data-a="${a}"]`);
  const go = async (cmd: string) => { const c = page.getByLabel('Monitor command'); await c.fill(cmd); await c.press('Enter'); };
  const toZero = view.getByRole('button', { name: /Select to the next 0/ });

  await test.step('0 on the first letter of the title selects it to its 0, and again the next text too', async () => {
    await go('m 0949');
    await byte(0x0949).click();
    await expect(toZero).toBeVisible();
    await page.keyboard.press('0');
    await expect(bar).toContainText('$0949–$095f (23 bytes)');
    await expect(view.locator('.gfxv-info')).toContainText('$095f = $00');
    await page.keyboard.press('0');
    await expect(bar).toContainText('$0949–$0984 (60 bytes)');
  });

  await test.step('the button does the same from the cursor', async () => {
    await byte(0x0960).click();
    await toZero.click();
    await expect(bar).toContainText('$0960–$0984 (37 bytes)');
    await expect(page.getByLabel('Memory dump')).toBeFocused();
  });

  await test.step('no 0 before the loaded bytes end: it says so, and the cursor stays', async () => {
    await go('m 37f0');
    await byte(0x37fe).click();
    await page.keyboard.press('0');
    await expect(view.getByRole('alert')).toHaveText('No 0 byte from $37fe on before the loaded bytes end.');
    await expect(view.locator('.gfxv-info')).toContainText('$37fe = $81');
    await page.keyboard.press('ArrowLeft');
    await expect(view.getByRole('alert')).toHaveCount(0);
  });

  await test.step('Mark as Text makes the selection one text block, the 0 in it', async () => {
    await go('m 0949');
    await byte(0x0949).click();
    await page.keyboard.press('0');
    await page.keyboard.press('0');
    await view.getByRole('button', { name: /^Mark as Text\s*Enter$/ }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$0949');
    await expect(headerRow(page, '0949')).toContainText('$0949-$0984');
  });
});

test('patch: new code over the selected lines, marked as patched, saved as a PRG, exported, removed', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const dialog = page.getByRole('dialog');
  const code = dialog.locator('#patch-code');
  const patchedRow = (adr: string) => listing(page).locator('.row.patched', { has: page.locator('.adr', { hasText: adr }) });

  await test.step('P on a selection opens the patch dialog with the lines\' code', async () => {
    // fx_091e: lda SID_OSC3 / and #$0f / sta COLOR_RAM+999 (8 bytes), then rts
    await goTo(page, 'fx_091e');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown');
    await expect(statusBar(page)).toContainText('sel $091e–$0925 (8 B)');
    await page.keyboard.press('p');
    await expect(dialog).toHaveAccessibleName('Patch $091e–$0925');
    await expect(code).toHaveValue(/^fx_091e:\n\s*lda SID_OSC3 .*\n\s*and #\$0f\n\s*sta COLOR_RAM\+24\*40\+39 /);
    await expect(dialog.getByRole('status')).toContainText('8 of 8 bytes');
    // each line's address and bytes beside it, as in an assembler listing
    await expect(dialog.locator('.pe-gl')).toHaveText([/^091e$/, /^091e\s*ad 1b d4$/, /^0921\s*29 0f$/, /^0923\s*8d e7 db$/]);
  });

  await test.step('the cursor starts on the first instruction; Tab goes to the next, Shift+Tab back, Enter keeps the indent', async () => {
    const caret = () => code.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionStart + 3));
    await expect(code).toBeFocused();
    expect(await caret()).toBe('lda');
    await expect(dialog.locator('.pe-gl.cur')).toHaveText(/^091e\s*ad 1b d4$/);
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('and');
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('sta');
    await page.keyboard.press('Tab');
    expect(await caret()).toBe('lda');
    await page.keyboard.press('Shift+Tab');
    expect(await caret()).toBe('sta');
    await expect(code).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('nop');
    await expect(code).toHaveValue(/\n        nop$/);
    // one byte too many: the line past the range is marked
    await expect(dialog.locator('.pe-gl').last()).toHaveText(/^0926\s*ea$/);
    await expect(dialog.locator('.pe-gl.past')).toHaveCount(1);
  });

  await test.step('writing over an original instruction moves it to the Original column, out of the code', async () => {
    const original = dialog.getByLabel('Original instructions written over');
    await expect(original).toHaveCount(0);
    // Tab from the new last line goes round to the first instruction: typing there writes over all of `lda SID_OSC3`
    await page.keyboard.press('Tab');
    await page.keyboard.type('lda #$02');
    await expect(original.locator('.pe-wl')).toHaveText(['', 'lda SID_OSC3', '', '', '']);
    // editing inside a line changes just that, and the original moves over too
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('1');
    await expect(code).toHaveValue(/^fx_091e:\n        lda #\$02\n        and #\$01\n        sta COLOR_RAM\+24\*40\+39 .*\n        nop$/);
    await expect(original.locator('.pe-wl')).toHaveText(['', 'lda SID_OSC3', 'and #$0f', '', '']);
    await expect(dialog.locator('.pe-gl').nth(1)).toHaveText(/^091e\s*a9 02$/);
    await expect(dialog.getByRole('status').first()).toContainText('8 of 8 bytes');
  });

  await test.step('keeping the cycle count: the cycles of each line, how many are left at the bottom, fixed times only', async () => {
    // the original: lda SID_OSC3 (4) / and #$0f (2) / sta COLOR_RAM+999 (4) = 10 cycles
    const bar = dialog.getByRole('status', { name: 'Cycles' });
    await expect(bar).toHaveCount(0);
    await dialog.locator('#patch-cycles').check();
    // lda #$02 (2) / and #$01 (2) / sta (4) / nop (2): the same
    await expect(bar).toContainText('Cycles 10 of 10');
    await expect(bar).toContainText('the same as the original');
    await expect(dialog.locator('.pe-gl .pe-cy')).toHaveText(['', '2', '2', '4', '2']);
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeEnabled();
    // 2 + 4, and 3 NOPs of fill
    await code.fill('  lda #$02\n  sta $d020');
    await expect(bar).toContainText('Cycles 12 of 10');
    await expect(bar).toContainText('2 too many');
    await expect(dialog.getByRole('alert')).toHaveText('The patch takes 12 cycles, 2 more than the 10 of the original.');
    await code.fill('  lda #0\n  lda #0\n  lda #0\n  lda #0');
    await expect(bar).toContainText('2 left to use');
    // a branch takes 2 or 3
    await code.fill('  bne *+2\n  sta $d020\n  lda #0');
    await expect(dialog.locator('.pe-gl .pe-cy.varies')).toHaveText(['2/3']);
    await expect(dialog.getByRole('alert')).toHaveText(/^Line 1: bne \*\+2 takes 2 or 3 cycles \(a branch, not taken or taken\), and the original has none\./);
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeDisabled();
    await dialog.locator('#patch-cycles').uncheck();
    await expect(bar).toHaveCount(0);
  });

  await test.step('longer code needs "Overwrite past the range"; shorter code is filled with NOPs', async () => {
    await code.fill('  lda #$02\n  sta $d020\n  sta $d021\n  nop');
    await expect(dialog.getByRole('alert')).toHaveText('The code is 9 bytes, 1 more than the 8 of the original. Tick "Overwrite past the range" to write over the bytes after it.');
    await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeDisabled();
    await dialog.locator('#patch-over').check();
    await expect(dialog.getByRole('status')).toContainText('9 of 8 bytes; 1 byte past the range, over $0926.');
    await dialog.locator('#patch-over').uncheck();
    await code.fill('  lda #$02\n  sta $d020');
    await expect(dialog.getByRole('status')).toContainText('5 of 8 bytes; the other 3 become NOP ($ea).');
    await expect(dialog.getByRole('status')).toContainText('a9 02 8d 20 d0 ea ea ea');
    await dialog.locator('#patch-name').fill('red border');
    await dialog.getByRole('button', { name: 'Apply patch' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, 'Patch "red border" written over $091e–$0925 (8 bytes)')).toBeVisible();
  });

  await test.step('the listing marks the patched bytes, the Explorer lists the patch, F7 verifies', async () => {
    const rows = await listingRows(page);
    expect(rowAt(rows, '091e')?.text).toMatch(/^lda #\$02/);
    expect(rowAt(rows, '0923')?.text).toBe('nop');
    expect(rows.some(r => r.text === '// ==== patch "red border": $091e-$0925, 8 bytes written over the original ====')).toBe(true);
    await expect(patchedRow('091e')).toContainText('patch red border');
    await expect(listing(page).locator('.row.patched')).toHaveCount(5);
    await openSection(page, 'Patches');
    const list = page.getByRole('list', { name: 'Patches' });
    await expect(list.getByRole('listitem')).toHaveText([/red border\s*\$091e–\$0925$/]);
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });

  await test.step('P on a patched line edits the patch', async () => {
    await goTo(page, '$091e');
    await page.keyboard.press('p');
    await expect(dialog).toHaveAccessibleName('Edit patch "red border"');
    await expect(code).toHaveValue('  lda #$02\n  sta $d020');
    await code.fill('  inc $d020');
    await dialog.getByRole('button', { name: 'Save patch' }).click();
    await expect(dialog).toBeHidden();
    expect(rowAt(await listingRows(page), '091e')?.text).toMatch(/^inc /);
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
  });

  await test.step('the switch in the Explorer turns the patch off (the original bytes) and on again', async () => {
    const sw = page.getByRole('switch', { name: 'Patch red border on' });
    const section = page.locator('.side-sec', { hasText: 'Patches' });
    await expect(sw).toBeChecked();
    await sw.uncheck();
    await expect(toast(page, 'Patch "red border" is off: $091e–$0925 has its original bytes')).toBeVisible();
    await expect(listing(page).locator('.row.patched')).toHaveCount(0);
    expect(rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda SID_OSC3/);
    await expect(section.locator('.sec-sum')).toHaveText('0 of 1 on');
    await sw.check();
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
    expect(rowAt(await listingRows(page), '091e')?.text).toMatch(/^inc /);
    await expect(section.locator('.sec-sum')).toHaveText('1 on');
  });

  await test.step('saved as a PRG, and exported to patches/ as a source of its own, with the original files kept', async () => {
    const want = [0x1e, 0x09, 0xee, 0x20, 0xd0, 0xea, 0xea, 0xea, 0xea, 0xea];
    const file = join(work, 'red_border.prg');
    await stubDialogs(app, { save: file });
    await page.getByRole('button', { name: 'Save patch red border as PRG' }).click();
    await expect(toast(page, `Patch "red border" saved to ${file} (loads at $091e)`)).toBeVisible();
    expect([...readFileSync(file)]).toEqual(want);
    const out = join(work, 'export');
    await stubDialogs(app, { open: [out] });
    await page.keyboard.press('Control+e');
    await expect(toast(page, `Exported verified Kick Assembler project to ${out}`)).toBeVisible({ timeout: 90_000 });
    expect(readdirSync(join(out, 'patches'))).toEqual(['red_border.asm']);
    expect(readFileSync(join(out, 'patches', 'red_border.asm'), 'utf8')).toContain('.pc = $091e "red border"\n  inc $d020\n  .fill 5, $ea');
    expect(readFileSync(join(out, 'original', 'raster-demo.prg'))).toEqual(readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));
    expect(readFileSync(join(out, 'raster-demo.asm'), 'utf8')).toContain('// ==== patch "red border": $091e-$0925, 8 bytes written over the original ====');
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('`patches/red_border.asm`');
  });

  await test.step('removed from the Explorer: the original bytes are back; Ctrl+Z brings the patch back', async () => {
    await page.getByRole('button', { name: 'Remove patch red border' }).click();
    await expect(toast(page, 'Patch "red border" removed: $091e–$0925 has its bytes back')).toBeVisible();
    expect(rowAt(await listingRows(page), '091e')?.text).toMatch(/^lda SID_OSC3/);
    await expect(listing(page).locator('.row.patched')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Patches' })).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(listing(page).locator('.row.patched')).toHaveCount(6);
  });
});

test('patch with the cycle count kept, where the original has a branch: the code must have the same branch', async ({ page }) => {
  await waitForListing(page);
  const dialog = page.getByRole('dialog');
  const bar = dialog.getByRole('status', { name: 'Cycles' });
  // the first `inx` / `bne` loop of the program (it colours the screen)
  const rows = await listingRows(page);
  const i = rows.findIndex((r, k) => /^inx\b/.test(r.text) && /^bne\b/.test(rows[k + 1]?.text ?? ''));
  expect(i).toBeGreaterThan(0);
  const from = parseInt(rows[i].adr, 16);
  await goTo(page, `$${from.toString(16)}-$${(from + 2).toString(16)}`);
  await page.keyboard.press('p');
  await expect(dialog).toHaveAccessibleName(/^Patch \$/);
  await dialog.locator('#patch-cycles').check();
  await expect(bar).toContainText('the same as the original');
  await expect(bar).toContainText(/varies as the original: bne \(2\/[34]\)/);
  // back in the code (the cursor is still on the first instruction): inx written over with iny, the branch is still there
  await dialog.locator('#patch-code').focus();
  await page.keyboard.type('iny');
  await expect(dialog.locator('#patch-code')).toHaveValue(/^\s*iny\n\s*bne /);
  await expect(bar).toContainText('the same as the original');
  await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeEnabled();
  // the branch written over with a nop: it is missing
  await page.keyboard.press('Tab');
  await page.keyboard.type('nop');
  await expect(dialog.locator('#patch-code')).toHaveValue(/^\s*iny\n\s*nop$/);
  await expect(bar).toContainText(/the code needs bne \(2\/[34]\), as the original has/);
  await expect(dialog.getByRole('alert')).toHaveText(/^The original has bne \(2\/[34]\), whose time varies: keeping the cycle count, the code must have the same\. It has no bne/);
  await expect(dialog.getByRole('button', { name: 'Apply patch' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});

test('graphics as pictures in the listing: characters to click, how many sprites follow one another, and off in Settings', async ({ page }) => {
  await waitForListing(page);

  await test.step('a charset is rows of characters by screen code; a click picks one, → the next', async () => {
    await goTo(page, 'charset_3000');
    const strip = listing(page).locator('.gfx-strip.gfx-chars').first();
    await expect(strip).toBeVisible();
    // drawn twice as big: 16 px a character, so "D" (screen code 4) is the fifth
    await strip.click({ position: { x: 4 * 16 + 8, y: 8 } });
    await expect(statusBar(page)).toContainText('sel $3020–$3027 (8 B)');
    await page.keyboard.press('ArrowRight');
    await expect(statusBar(page)).toContainText('sel $3028–$302f (8 B)');
  });

  await test.step('the header of a sprite block gives it one sprite more, with its label under the first', async () => {
    await goTo(page, 'spr_2000');
    const hdr = headerRow(page, '2000');
    await expect(hdr.locator('.hdr-sprites')).toHaveText(/1 sprite\b/);
    await hdr.getByRole('button', { name: 'One sprite more' }).click();
    await expect(hdr).toContainText('$2000-$207f (128 bytes)');
    await expect(hdr.locator('.hdr-sprites')).toContainText('2 sprites');
    await expect(listing(page).locator('.gfx-sprite .gfx-cap')).toHaveText(['spr_2000', '2040']);
    await page.keyboard.press('Control+z');
    await expect(hdr).toContainText('$2000-$203f (64 bytes)');
  });

  await test.step('Settings → General turns the pictures off: the .byte rows are back', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'General' }).click();
    await page.getByLabel(/Show graphics as pictures in the listing/).uncheck();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(listing(page).locator('.gfx-strip')).toHaveCount(0);
    await expect(listing(page).locator('.row .src', { hasText: /^\s*\.byte %[01]{8}, %[01]{8}, %[01]{8}/ }).first()).toBeVisible();
  });
});

test('scripts: Kick Assembler that runs in Mimir; what it changes goes into the program, its code does not; a scratchpad saved as a log; the library', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const check = page.locator('.scr-check');
  const run = page.getByRole('button', { name: /^Run(?! on files)/ });
  const editor = page.locator('.scr-editor');
  const changes = page.getByRole('list', { name: 'Changed in the program' });
  const tag = listing(page).locator('.patch-tag', { hasText: 'script brighter' });
  /** the script's code replaced, as if pasted */
  const code = async (text: string) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
  };
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); await expect(page.locator('.scr-end')).toContainText('Returned'); };

  await test.step('a script from a block of the listing: its code in free memory, no scratchpad', async () => {
    await goTo(page, 'fx_091e');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^091e$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'New script from block (runs in Mimir on a copy of the program)');
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: 'script' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor.locator('.view-lines')).toContainText('lda SID_OSC3');
    await expect(editor.locator('.view-lines')).not.toContainText('* =');
    await outTab(page, 'Scratchpads');
    await expect(page.getByText('None. Add one to keep data outside the program')).toBeVisible();
    // plain words: it can run, and what Run does
    await expect(check).toHaveText('Ready to run');
    await expect(page.getByRole('note')).toContainText('What it changes in the program\'s bytes goes into the program and its .asm');
  });

  await test.step('typing: no suggestion for the index register, names that start with what is typed, Enter ends the line', async () => {
    const suggest = page.locator('.suggest-widget.visible');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('        lda colors_0939,x');
    await expect(suggest).toHaveCount(0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('sta col');
    await expect(suggest).toContainText('colors_0939');
    await expect(suggest).not.toContainText('SID_POT_X');
    await page.keyboard.press('Enter');
    await page.keyboard.type('rts');
    await expect.poll(async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ')).toMatch(/lda colors_0939,x\n\s*sta col\n\s*rts/);
    await expect(editor.locator('.view-lines')).not.toContainText('SID_POT_X');
  });

  await test.step('an unknown name is an error on its line, and the script cannot run', async () => {
    await code('        lda no_such_label\n        rts\n');
    await expect(check).toHaveText('Line 1: Unknown symbol "no_such_label"');
    await expect(run).toBeDisabled();
  });

  let after = '';
  await test.step('a run changes a table of the program: the change is in the program, the listing marks it', async () => {
    const name = page.getByLabel('Script name');
    await name.fill('brighter');
    await name.press('Enter');
    await code(['        ldx #3', '!:      inc colors_0939,x      // the table of the program', '        dex', '        bpl !-', '        rts'].join('\n'));
    await expect(check).toHaveText('Ready to run');
    // Mimir found the code a place the program does not use
    await expect(check).toHaveAttribute('title', /Its code: 9 bytes at \$c000-\$c008, in memory the program does not use/);
    await runIt();
    await expect(page.getByRole('note')).toHaveCount(0);
    await outTab(page, 'In the program');
    await expect(changes.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    await expect(changes.getByRole('switch')).toBeChecked();
    await changes.getByRole('button').click();
    await expect(page.locator('.scr-view-title')).toHaveText('brighter · $0939-$093c · 4 bytes');
    await expect(page.locator('.scr-view-head')).toContainText('4 differ from the original');
    after = (await page.locator('.scr-dump').textContent()) ?? '';
    await page.getByRole('button', { name: 'Show in listing' }).click();
    await expect(tag).toBeVisible();
    await expect(statusBar(page)).toContainText('sel $0939–$093c (4 B)');
  });

  await test.step('a run again starts from the program as it was: the same bytes, not one more', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await runIt();
    await expect(changes.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    await changes.getByRole('button').click();
    await expect(page.locator('.scr-dump')).toHaveText(after);
  });

  await test.step('a change switched off is left out, and stays out when the script runs again', async () => {
    await changes.getByRole('switch').uncheck();
    await runIt();
    await expect(changes.getByRole('switch')).not.toBeChecked();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    await expect(tag).toHaveCount(0);
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await changes.getByRole('switch').check();
  });

  await test.step('a scratchpad keeps a log outside the program, saved as a text file', async () => {
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByLabel('Scratchpad name')).toHaveValue('pad1');
    await code(['        ldx #3', '!:      inc colors_0939,x', '        lda msg,x', '        sta pad1,x', '        dex', '        bpl !-', '        rts', 'msg:    .byte $48, $49, $21, $0d'].join('\n'));
    await runIt();
    await page.locator('.pad-row:not(.pad-head)').first().click({ position: { x: 4, y: 4 } });
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await expect(page.locator('.scr-dump')).toContainText('HI!');
    const log = join(work, 'brighter_pad1.txt');
    await stubDialogs(app, { save: log });
    await page.getByRole('button', { name: 'Save .txt…' }).click();
    await expect(toast(page, `Saved ${log}`)).toBeVisible();
    expect(readFileSync(log, 'utf8')).toBe('HI!\n');
  });

  await test.step('the library keeps the script for every project; deleted, the script takes its change out of the program', async () => {
    await page.getByRole('button', { name: 'Save to library' }).click();
    await expect(toast(page, '"brighter" saved in the library')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Library' })).toContainText('brighter');
    await page.getByRole('button', { name: 'Delete script' }).click();
    await expect(page.getByText('No scripts yet')).toBeVisible();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    await expect(tag).toHaveCount(0);
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'Add brighter to the project' }).click();
    await expect(page.getByRole('option', { name: 'brighter' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor.locator('.view-lines')).toContainText('inc colors_0939,x');
    await expect(page.getByLabel('Scratchpad name')).toHaveValue('pad1');
    await page.getByRole('button', { name: 'Remove brighter from the library' }).click();
    await expect(page.getByRole('list', { name: 'Library' })).not.toContainText('brighter');
  });
});

test('scripts: the debugger goes an instruction at a time with the registers and the stack, stops at a breakpoint, and at the end is a run', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['        ldx #1', '!:      lda colors_0939,x', '        jsr twice', '        sta colors_0939,x', '        dex', '        bpl !-', '        rts', 'twice:  asl', '        rts'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const where = panel.getByRole('status');
  const regs = panel.getByRole('table', { name: 'Registers' });
  const stack = panel.getByRole('table', { name: 'Stack' });

  await test.step('Debug stops before the first instruction: its line, the registers, the stack with the return of the SYS', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(where).toHaveText('Line 1 ($c000)');
    await expect(regs.locator('tr').first()).toContainText('$c000');
    await expect(stack).toContainText('the end of the run (the return of its SYS)');
    await expect(page.getByRole('group', { name: 'Debugging' })).toBeVisible();
    await expect(page.getByRole('note')).toContainText('the code cannot be changed until you stop');
  });

  await test.step('F8 steps: X changes and is marked, a JSR puts its return address on the stack', async () => {
    await page.keyboard.press('F8');
    await expect(where).toHaveText('Line 2 ($c002)');
    await expect(regs.locator('tr.chg', { hasText: /^X/ })).toContainText('$01');
    await page.keyboard.press('F8');
    await page.keyboard.press('F8');
    await expect(where).toHaveText('Line 8 ($c00f)');
    await expect(regs.locator('tr').first()).toContainText('twice');
    await expect(stack).toContainText('return to line 4 ($c008), from the script');
  });

  await test.step('Shift+F6 steps out of the routine, back to the line after the JSR', async () => {
    await page.keyboard.press('Shift+F6');
    await expect(where).toHaveText('Line 4 ($c008)');
    await expect(stack).not.toContainText('return to line 4');
  });

  await test.step('a click left of a line number sets a breakpoint; Continue stops there', async () => {
    const box = await editor.locator('.line-numbers', { hasText: /^5$/ }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(where).toHaveText('Line 5 ($c00b)');
    // the loop comes round to it once more
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(where).toHaveText('Line 5 ($c00b)');
    await expect(regs.locator('tr', { hasText: /^X/ })).toContainText('$00');
  });

  await test.step('at the end it is a run: the debugger closes and the changes are in the program', async () => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await outTab(page, 'In the program');
    await expect(page.getByRole('list', { name: 'Changed in the program' }).getByRole('button')).toHaveText(['$0939-$093a · 2 bytes']);
    // the breakpoint stays, and the code can be changed again
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Debug/ })).toBeEnabled();
  });
});

test('scripts: a Pause in the debugger lights the line the run stands at for a moment', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['loop:   inc $c100', '        jmp loop'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const where = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  const lit = editor.locator('.pc-flash'), mark = editor.locator('.scr-pc-line');
  const pause = page.getByRole('button', { name: 'Pause' }), cont = page.getByRole('button', { name: /^Continue/ });
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(where).toHaveText('Line 1 ($c000)');
  await expect(lit).toHaveCount(0);
  await cont.click();
  await expect(pause).toBeVisible();
  await page.waitForTimeout(250);
  await pause.click();
  await expect(cont).toBeVisible();
  await expect(where).toHaveText(/^Line [12] \(\$c00[03]\)$/);
  await expect(lit).toHaveCount(1);
  expect(Math.abs((await lit.boundingBox())!.y - (await mark.boundingBox())!.y)).toBeLessThan(1);
  await expect(lit).toHaveCount(0, { timeout: 5000 });
  await expect(mark).toHaveCount(1);
  // a step: nothing lit
  await page.keyboard.press('F8');
  await expect(lit).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop' }).click();
});

test('scripts: the watch list finds what the code writes, shows it after a run and live in the debugger, and takes what the user adds', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['        ldx #1', '!:      lda colors_0939,x', '        eor #$ff', '        sta colors_0939,x', '        dex', '        bpl !-', '        lda #2', '        sta $d020', '        inc counter', '        rts', 'counter: .byte 0'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const section = page.getByRole('region', { name: 'Watch' });
  const watch = section.getByRole('list', { name: 'Watch' });
  const names = watch.locator('.wl-name');
  const head = section.locator('.wl-mode');

  await test.step('what the code writes is on the list by itself: a range written with X, a byte, the script\'s own data', async () => {
    await outTab(page, 'Watch');
    await expect(names).toHaveText(['colors_0939', '$d020', 'counter']);
    // the tab counts them, and each row says which line writes it
    await expect(page.getByRole('tab', { name: /^Watch/ }).locator('.count')).toHaveText('3');
    await expect(watch.getByRole('listitem').nth(1).locator('.wl-src')).toHaveText('line 8');
    await expect(head).toContainText('at the start');
    await expect(watch.getByRole('listitem').nth(0).locator('.wl-addr')).toHaveText('$0939,x');
    // ($d020 starts as the C64 has it, light blue: it is the run's C64 screen's border)
    await expect(watch.getByRole('listitem').nth(1).locator('.wl-val')).toHaveText('$0e');
  });

  await test.step('after a run: how many bytes of the range changed, and each byte with what it was', async () => {
    await page.locator('.scr-run').click();
    await expect(head).toContainText('after the last run');
    await expect(watch.getByRole('listitem').nth(0).locator('.wl-val')).toHaveText('2 changed');
    await expect(watch.getByRole('listitem').nth(0).locator('.wl-bytes .wl-chg')).toHaveCount(2);
    await expect(watch.getByRole('listitem').nth(1).locator('.wl-val')).toHaveText('$0e→$02');
    await expect(watch.getByRole('listitem').nth(2).locator('.wl-val')).toHaveText('$00→$01');
  });

  await test.step('debugging: the panel has the list as the run has it now, with what the last step changed', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    const panel = page.getByRole('complementary', { name: 'Debugger' });
    const live = panel.getByRole('list', { name: 'Watch' });
    await expect(live.locator('.wl-name')).toHaveText(['colors_0939', '$d020', 'counter']);
    await expect(head).toContainText('now');
    // ldx, lda, eor, sta: the byte the store wrote is marked
    for (let i = 0; i < 4; i++) await page.keyboard.press('F8');
    await expect(panel.getByRole('status')).toHaveText(/^Line 5 /);
    await expect(live.getByRole('listitem').nth(0).locator('.wl-bytes .wl-chg')).toHaveCount(1);
    await expect(live.getByRole('listitem').nth(0).locator('.wl-val')).toHaveText('1 changed');
    await page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toHaveCount(0);
  });

  await test.step('an address or a name typed goes on the list; one found in the code is taken off and put back', async () => {
    await section.getByLabel('Watch address').fill('colors_0939+1');
    await section.getByLabel('Watch size').selectOption('word');
    await section.getByRole('button', { name: 'Watch', exact: true }).click();
    await expect(names).toHaveText(['colors_0939', '$d020', 'counter', 'colors_0939+1']);
    await expect(watch.getByRole('listitem').nth(3).locator('.wl-addr')).toHaveText('$093a');
    await section.getByRole('button', { name: 'Take $d020 off the watch list' }).click();
    await expect(names).toHaveText(['colors_0939', 'counter', 'colors_0939+1']);
    await section.getByRole('button', { name: /^1 taken off/ }).click();
    await expect(names).toHaveText(['colors_0939', '$d020', 'counter', 'colors_0939+1']);
    await section.getByLabel('Watch address').fill('no_such_name');
    await section.getByLabel('Watch address').press('Enter');
    await expect(toast(page, '"no_such_name" is not an address')).toBeVisible();
  });
});

test('the Scripts view, its own button in the activity bar: scripts made, run, shown with what they changed or what is wrong, opened in the Scripts tab, deleted', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  // the Explorer has no Scripts section: the scripts have a view of their own
  await expect(page.locator('.side-sec[aria-label="Scripts"]')).toHaveCount(0);
  const button = page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Scripts' });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const section = page.getByRole('region', { name: 'Scripts', exact: true });
  const rows = section.getByRole('list', { name: 'Scripts in the project' }).getByRole('listitem');
  const editor = page.locator('.scr-editor');
  const code = async (text: string) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
  };

  await test.step('+ makes a script and opens it in the Scripts tab; the view\'s button counts the scripts', async () => {
    await expect(section.locator('.side-title')).toHaveText('Scripts 0');
    await expect(section).toContainText('+ makes one');
    await expect(button.locator('.act-count')).toHaveCount(0);
    await section.getByRole('button', { name: 'New script' }).first().click();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await code(['        ldx #3', '!:      inc colors_0939,x', '        dex', '        bpl !-', '        rts'].join('\n'));
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('script');
    await expect(rows.first()).toContainText('ready to run');
    await expect(button.locator('.act-count')).toHaveText('1');
  });

  await test.step('Run in the Scripts view: the change goes into the program, and the row says so', async () => {
    await rows.first().getByRole('button', { name: 'Run script' }).click();
    await expect(toast(page, /script: Returned .* It changed 4 bytes of the program in 1 place/)).toBeVisible();
    await expect(rows.first()).toContainText('4 bytes changed in the program');
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('a script that does not check out says why, and cannot run from here', async () => {
    await section.getByRole('button', { name: 'New script' }).first().click();
    await code('        lda no_such_label\n        rts\n');
    await expect(page.locator('.scr-check')).toContainText('Unknown symbol');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('Line 1: Unknown symbol "no_such_label"');
    await expect(rows.nth(1).getByRole('button', { name: 'Run script2' })).toBeDisabled();
  });

  await test.step('a click on a row opens it in the Scripts tab', async () => {
    await rows.first().click();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: 'script', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('delete takes the script and its change out of the program; Ctrl+Z brings both back', async () => {
    await rows.first().getByRole('button', { name: 'Delete script' }).click();
    await expect(toast(page, 'Script "script" deleted, and what it changed taken out of the program')).toBeVisible();
    await expect(rows).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('4 bytes changed in the program');
  });
});

test('scripts: safe mode runs without changing the program or its .asm, lists what a run would change, and writes it in when asked', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['        ldx #3', '!:      inc colors_0939,x', '        dex', '        bpl !-', '        rts'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const safe = page.getByRole('switch', { name: 'Safe mode' });
  const would = page.getByRole('list', { name: 'Would change in the program' });
  const changes = page.getByRole('list', { name: 'Changed in the program' });
  const tag = listing(page).locator('.patch-tag', { hasText: 'script' });
  const mark = listing(page).locator('.row .syn-comment', { hasText: 'changed by the script "script"' });
  const section = page.getByRole('region', { name: 'Scripts', exact: true });
  const row = section.getByRole('list', { name: 'Scripts in the project' }).getByRole('listitem').first();
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); };
  const inListing = async () => { await page.getByRole('tab', { name: 'Listing' }).click(); await goTo(page, 'colors_0939'); };

  await test.step('safe mode switched on: the note says a run leaves the program and its .asm as they are', async () => {
    await safe.check();
    await expect(toast(page, 'Safe mode on for "script"')).toBeVisible();
    await expect(page.getByRole('note')).toContainText('leaves the program and its .asm as they are');
    await expect(page.getByRole('option', { name: 'script' }).locator('.scr-safe-ico')).toBeVisible();
  });

  await test.step('a run in safe mode lists what it would change; the listing and the .asm have none of it', async () => {
    await runIt();
    await expect(toast(page, /script: Returned .* Safe mode: nothing went into the program\. It would change 4 bytes in 1 place/)).toBeVisible();
    await outTab(page, 'In the program');
    await expect(would.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    // the tab says it: none in the program, one place it would change
    await expect(page.getByRole('tab', { name: /^In the program/ }).locator('.count')).toHaveText(['0', '1']);
    await expect(changes.getByRole('listitem')).toHaveCount(0);
    await expect(page.getByText('Nothing. Safe mode is on')).toBeVisible();
    await expect(page.locator('.scr-view-head')).toContainText('would change: not in the program');
    await expect(page.locator('.scr-view-head')).toContainText('4 differ from the original');
    await inListing();
    await expect(tag).toHaveCount(0);
    await expect(mark).toHaveCount(0);
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Scripts' }).click();
    await expect(row).toContainText('safe mode: 4 bytes would change');
  });

  await test.step('Write into the program runs it once more and puts the change in; safe mode stays on', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'Write into the program' }).click();
    await expect(toast(page, /script: Returned .* It changed 4 bytes of the program in 1 place/)).toBeVisible();
    await expect(changes.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    await expect(would).toHaveCount(0);
    await expect(safe).toBeChecked();
    await inListing();
    await expect(tag).toBeVisible();
    await expect(mark).toHaveCount(1);
  });

  await test.step('a run in safe mode again leaves what was written as it is', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    // (the first run's toast says the same, and stays up to 9 s: gone first, so the one seen is this run's)
    const safeToast = toast(page, /Safe mode: nothing went into the program\. It would change 4 bytes/);
    await expect(safeToast).toHaveCount(0, { timeout: 15_000 });
    await runIt();
    await expect(safeToast).toBeVisible();
    await expect(changes.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    await expect(page.getByText('Written before safe mode was switched on')).toBeVisible();
    await expect(would.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
  });

  await test.step('the library keeps safe mode with the script', async () => {
    await page.getByRole('button', { name: 'Save to library' }).click();
    await page.getByRole('button', { name: 'Add script to the project' }).click();
    await expect(page.getByRole('option', { name: 'script2' })).toHaveAttribute('aria-selected', 'true');
    await expect(safe).toBeChecked();
    await page.getByRole('button', { name: 'Remove script from the library' }).click();
  });

  await test.step('safe mode off: a run writes into the program again', async () => {
    await page.getByRole('option', { name: 'script', exact: true }).click();
    await safe.uncheck();
    await expect(toast(page, 'Safe mode off for "script"')).toBeVisible();
    await runIt();
    await expect(toast(page, /script: Returned .* It changed 4 bytes of the program in 1 place/)).toBeVisible();
    await expect(would).toHaveCount(0);
  });
});

test('scripts: Init sets the registers, the flags and zero-page bytes a run starts with; the debugger starts there; the library keeps it; Reset', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  // nothing in the code sets A, X, Y, the carry, the pointer at $fb or $fd: Init does
  await page.keyboard.insertText(['        sta colors_0939', '        stx colors_0939+1', '        lda #0', '        adc #0', '        sta ($fb),y', '        lda $fd', '        sta colors_0939+3', '        rts'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const init = page.getByRole('region', { name: 'Init' });
  const field = async (label: string, text: string, nth = 0) => { const f = init.getByLabel(label).nth(nth); await f.fill(text); await f.press('Enter'); };

  await test.step('the registers, the carry and two zero-page bytes, a name for a value making one a word', async () => {
    await outTab(page, 'Init');
    await field('Init A', '$aa');
    await field('Init X', '3');
    await field('Init Y', '%10');
    await expect(init.getByLabel('Init X')).toHaveValue('$03');
    await expect(init.getByLabel('Init Y')).toHaveValue('$02');
    // a value too big for a register is not taken
    await field('Init Y', '300');
    await expect(init.getByLabel('Init Y')).toHaveValue('$02');
    await init.getByRole('button', { name: 'Carry' }).click();
    await expect(init.getByRole('button', { name: 'Carry' })).toHaveAttribute('aria-pressed', 'true');
    await expect(init.locator('.init-p')).toHaveText('P=$25');
    await init.getByRole('button', { name: 'Add a zero-page byte' }).click();
    await field('Zero-page value', 'colors_0939');
    await expect(init.getByLabel('Zero-page size')).toHaveValue('word');
    await expect(init.getByLabel('Zero-page value')).toHaveValue('$0939');
    await expect(init.getByLabel('Zero-page address')).toHaveValue(/^(\$fb|\w+)$/i);
    await init.getByRole('button', { name: 'Add a zero-page byte' }).click();
    await expect(init.getByLabel('Zero-page address').nth(1)).toHaveValue(/^(\$fd|\w+)$/i);
    await field('Zero-page value', '$7f', 1);
  });

  await test.step('a run starts with them: what it writes comes from Init', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /script: Returned .* It changed 4 bytes of the program in 1 place/)).toBeVisible();
    await outTab(page, 'In the program');
    const changes = page.getByRole('list', { name: 'Changed in the program' });
    await expect(changes.getByRole('button')).toHaveText(['$0939-$093c · 4 bytes']);
    await changes.getByRole('button').click();
    await expect(page.locator('.scr-dump')).toHaveText(/^\$0939\s+aa 03 01 7f/i);
  });

  await test.step('the script still checks out though its run made the table no colours (colors_0939 is tbl_0939 now)', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'tbl_0939');
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('the debugger starts with them too', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    const regs = page.getByRole('complementary', { name: 'Debugger' }).getByRole('table', { name: 'Registers' });
    await expect(regs.locator('tr', { hasText: /^A/ })).toContainText(/\$aa/i);
    await expect(regs.locator('tr', { hasText: /^X/ })).toContainText('$03');
    await page.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('the library keeps the init with the script; Reset takes it all away', async () => {
    await page.getByRole('button', { name: 'Save to library' }).click();
    await page.getByRole('button', { name: 'Add script to the project' }).click();
    await expect(page.getByRole('option', { name: 'script2' })).toHaveAttribute('aria-selected', 'true');
    // the tab says Init is set
    await expect(page.getByRole('tab', { name: /^Init/ }).locator('.count')).toHaveText('set');
    await outTab(page, 'Init');
    await expect(init.getByLabel('Init A')).toHaveValue('$aa');
    await expect(init.getByLabel('Zero-page value')).toHaveCount(2);
    await page.getByRole('button', { name: 'Remove script from the library' }).click();
    await init.getByRole('button', { name: 'Reset' }).click();
    await expect(init.getByLabel('Init A')).toHaveValue('$00');
    await expect(init.getByRole('button', { name: 'Carry' })).toHaveAttribute('aria-pressed', 'false');
    await expect(init.getByLabel('Zero-page value')).toHaveCount(0);
    await expect(init.getByRole('button', { name: 'Reset' })).toHaveCount(0);
  });
});

test('scripts: the bottom panel cannot be dragged over the code and the output; it stops above the output at its own height and gets its height back in the listing', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  await expect(page.locator('.scr-out')).toBeVisible();
  // a scratchpad: its view has buttons at the output's foot (Copy as .byte, Save .prg…)
  await outTab(page, 'Scratchpads');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const copy = page.locator('.scr-out').getByRole('button', { name: 'Copy as .byte' });
  await expect(copy).toBeVisible();
  const box = (sel: string) => page.locator(sel).first().evaluate(e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; });
  const own = await box('.scr-out');
  // the Scripts tab folds the bottom panel in: a tab of it opens it again
  const bottom = page.locator('section.bottom');
  await bottom.getByRole('tab', { name: /^Analysis log/ }).click();
  await expect(bottom).not.toHaveClass(/collapsed/);
  const splitter = page.locator('main.main > .splitter.h');
  const drag = async (dy: number) => {
    const b = (await splitter.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 20 }); await page.mouse.up();
  };

  // as high as it goes (520 px kept): it stops above the output, which keeps the height it had, and the code its 140 px
  await drag(-600);
  const out = await box('.scr-out'), code = await box('.scr-edit-row'), panel = await box('section.bottom');
  expect(code.h).toBeGreaterThanOrEqual(139);
  expect(Math.abs(out.h - own.h)).toBeLessThan(2);
  expect(out.bottom).toBeLessThanOrEqual(panel.top);
  expect(panel.h).toBeLessThan(520);
  // nothing of the output is drawn outside it, over the bottom panel: its buttons are inside it
  const btn = await box('.scr-out .scr-view-actions');
  expect(btn.bottom).toBeLessThanOrEqual(out.bottom + 0.5);
  expect(await page.locator('.scr-out button:visible').evaluateAll((bs, top) => bs.filter(b => b.getBoundingClientRect().bottom > top).length, panel.top)).toBe(0);
  // the output's edge dragged up with the code at its 140 px: it stays, and pushes nothing away (no output grows down
  // under an edge that does not move)
  const outSplit = page.locator('.scr-body > .splitter.h'), o = (await outSplit.boundingBox())!;
  await page.mouse.move(o.x + 40, o.y + o.height / 2); await page.mouse.down();
  await page.mouse.move(o.x + 40, o.y + o.height / 2 - 100, { steps: 10 }); await page.mouse.up();
  expect(Math.abs((await box('.scr-out')).h - own.h)).toBeLessThan(2);
  expect(Math.abs((await box('section.bottom')).top - panel.top)).toBeLessThan(2);
  // dragged down, it moves at once (from the height it has, not the one kept)
  await drag(40);
  expect((await box('section.bottom')).top).toBeGreaterThan(panel.top + 30);
  const shown = (await box('section.bottom')).h;
  // a tab with room shows it at the height it was dragged to
  await page.getByRole('tab', { name: 'Listing' }).click();
  await expect(bottom).not.toHaveClass(/collapsed/);
  expect(Math.abs((await box('section.bottom')).h - shown)).toBeLessThan(4);
});

test('scripts: the list of scripts is made wider by its edge, a double-click fits the longest name, and the width is kept', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const name = page.getByLabel('Script name');
  await name.fill('decrypt_level_data_with_a_rolling_key');
  await name.press('Enter');
  const item = page.locator('.scr-item .scr-item-name', { hasText: 'decrypt_level_data_with_a_rolling_key' });
  await expect(item).toBeVisible();
  const list = page.locator('.scripts > .scr-list'), edge = page.getByRole('separator', { name: 'Width of the script list' });
  const width = async () => (await list.boundingBox())!.width;
  const cut = () => item.evaluate(e => e.scrollWidth > e.clientWidth);
  const w0 = await width();
  expect(await cut()).toBe(true);
  // dragged 80 px to the right: 80 px wider
  const b = (await edge.boundingBox())!, x = b.x + b.width / 2, y = b.y + 100;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 8 }); await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(w0 + 75);
  // no narrower than 120 px
  const b2 = (await edge.boundingBox())!;
  await page.mouse.move(b2.x + 2, y); await page.mouse.down();
  await page.mouse.move(b2.x - 600, y, { steps: 8 }); await page.mouse.up();
  await expect.poll(width).toBe(120);
  // a double-click: the whole name shows
  await edge.dblclick();
  await expect.poll(cut).toBe(false);
  const fitted = await width();
  expect(fitted).toBeGreaterThan(w0);
  // kept: another tab and back, and the folded list unfolded again
  await page.getByRole('tab', { name: 'Listing' }).click();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'Fold the script list' }).click();
  await expect(edge).toHaveCount(0);
  await page.getByRole('button', { name: 'Unfold the script list' }).click();
  await expect.poll(width).toBe(fitted);
  expect(await cut()).toBe(false);
});

test('scripts: the music as the source loads it with LoadSid (music.location, .init, .play, .size) is known, suggested and shown', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const lines = () => editor.locator('.view-line').allTextContents().then(ls => ls.map(l => l.replace(/ /g, ' ').trim()).filter(Boolean));

  await test.step('a loop copied from the listing, writing past music.location, assembles as it is', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(['        ldy #$00', 'loop:   lda.abs $0000,y', '        sta music.location+$1ae1,y', '        iny', '        bne loop', '        lda #<music.size', '        rts'].join('\n'));
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await expect(page.locator('.scr-check')).toHaveAttribute('title', /The script assembles with the program's names/);
  });

  await test.step('after music. the editor gives the rest, and Tab takes one', async () => {
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('        jsr music.');
    const rows = page.locator('.suggest-widget .monaco-list-row');
    await expect(rows).toHaveCount(4);
    expect((await rows.allTextContents()).map(t => t.match(/^\.\w+/)?.[0]).sort()).toEqual(['.init', '.location', '.play', '.size']);
    await page.keyboard.type('p');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('music: its play routine');
    await page.keyboard.press('Tab');
    await expect.poll(lines).toContain('jsr music.play');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('the hover shows the name whole: its address and what of the music it is', async () => {
    await page.keyboard.press('Control+f');
    await page.keyboard.type('music.loc');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    // the cursor in the name, and Monaco's Show Hover there (Ctrl+K Ctrl+I), as the pointer would
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Control+i');
    const hover = page.locator('.monaco-hover').filter({ hasText: 'music.location' });
    await expect(hover).toContainText('music.location — $1000', { timeout: 10_000 });
    await expect(hover).toContainText('music: where it is loaded (LoadSid)');
  });
});

test('scripts: the output folds down; scratchpads filled from the .asm, set to start with Kick Assembler, hex or text, copied to one another and compared in a heat map', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const bar = page.getByRole('button', { name: /^Output/ });
  const dump = page.locator('.scr-dump');
  const showAs = page.getByRole('group', { name: 'Show as' });
  const padRows = page.locator('.pad-row:not(.pad-head)');

  await test.step('the output folds down to its bar and up again', async () => {
    await expect(bar).toHaveAttribute('aria-expanded', 'true');
    await bar.click();
    await expect(page.locator('.scr-out')).toHaveCount(0);
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
    await bar.click();
    await expect(page.locator('.scr-out')).toBeVisible();
  });

  await test.step('a line of the .asm copied into a new scratchpad: a run starts it with those bytes', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    await page.locator('.tab.tab-source').click();
    const line = page.locator('.source .view-line', { hasText: '.byte $06, $0e, $03' });
    await line.click({ button: 'right' });
    // Monaco's menu takes no click in its first moments
    const item = page.getByRole('menuitem', { name: 'Copy into a scratchpad…' });
    await expect(item).toBeVisible();
    await page.waitForTimeout(400);
    await item.click();
    await expect(page.locator('.ctx')).toContainText(/Copy \d+ bytes into a scratchpad/);
    await page.locator('.ctx').getByRole('menuitem', { name: 'A new scratchpad in "script"' }).click();
    await expect(toast(page, /bytes from \$0939 copied into the new scratchpad pad1/)).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scr-start-pill')).toContainText(/at the start · \d+ set/);
    await expect(dump).toHaveText(/^\$[0-9a-f]{4}\s+06 0e 03/i);
  });

  await test.step('the listing copies into a scratchpad there is: the bytes of its line go in', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    await listing(page).locator('.row', { has: page.locator('.adr', { hasText: /^0939$/ }) }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Copy \d+ bytes? into a scratchpad/ }).hover();
    await page.getByRole('menuitem', { name: /^pad1 of "script" \(/ }).click();
    // the listing's row may hold more bytes than the source's line that made pad1: then the first of them go in
    await expect(toast(page, /copied into pad1 of "script"|pad1 holds \d+ bytes: the first \d+ of the \d+ went in/)).toBeVisible();
    await expect(dump).toHaveText(/^\$[0-9a-f]{4}\s+06 0e 03/i);
  });

  await test.step('what it starts with written as Kick Assembler: read as it is typed, Set keeps it', async () => {
    // made bigger, it keeps what it starts with
    const size = page.getByLabel('Scratchpad size');
    await size.fill('$40');
    await size.press('Enter');
    await expect(page.locator('.scr-view-title')).toContainText('64 bytes');
    await page.getByRole('button', { name: 'Edit start' }).click();
    const edit = page.getByRole('group', { name: 'What pad1 starts with' });
    // bytes copied in show as hex
    await expect(edit.getByRole('button', { name: 'Hex' })).toHaveAttribute('aria-pressed', 'true');
    await edit.getByRole('button', { name: 'Kick Assembler' }).click();
    const text = edit.getByLabel('pad1 at the start');
    await text.fill('        .byte $01, $02\n        .word colors_0939\n        nosuch');
    await expect(edit.getByRole('status')).toHaveText(/^Line 3: /);
    await expect(edit.getByRole('button', { name: /^Set/ })).toBeDisabled();
    await text.fill('        .byte $01, $02\n        .word colors_0939\n        .text "HI"');
    await expect(edit.getByRole('status')).toHaveText(/^6 of 64 bytes from \$[0-9a-f]{4}, the rest \$00$/i);
    await text.press('Control+Enter');
    await expect(edit).toHaveCount(0);
    await expect(dump).toHaveText(/^\$[0-9a-f]{4}\s+01 02 39 09 48 49 00/i);
  });

  await test.step('as text: PETSCII, a byte a character', async () => {
    await page.getByRole('button', { name: 'Edit start' }).click();
    const edit = page.getByRole('group', { name: 'What pad1 starts with' });
    await expect(edit.getByRole('button', { name: 'Kick Assembler' })).toHaveAttribute('aria-pressed', 'true');
    await edit.getByRole('button', { name: 'Text' }).click();
    await edit.getByLabel('pad1 at the start').fill('HELLO');
    await expect(edit.getByRole('status')).toHaveText(/^5 of 64 bytes/);
    await edit.getByRole('button', { name: /^Set/ }).click();
    await showAs.getByRole('button', { name: 'Text' }).click();
    await expect(dump).toContainText('HELLO');
    await showAs.getByRole('button', { name: 'Hex' }).click();
  });

  await test.step('copied to a new scratchpad, changed there and compared: the numbers, the heat map, the rows that differ', async () => {
    await page.getByRole('button', { name: 'Copy to a new pad' }).click();
    await expect(toast(page, 'pad1 copied to the new scratchpad pad2')).toBeVisible();
    await expect(page.getByLabel('Scratchpad name').nth(1)).toHaveValue('pad2');
    await showAs.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByLabel('Compare with')).toHaveValue('pad2');
    const stats = page.locator('.pad-cmp-stats');
    await expect(stats).toHaveText('The same: all 64 bytes.');
    // pad2 shown (compared with pad1) and changed in two bytes: an E that is an A, a zero that is $ff
    await padRows.nth(1).click({ position: { x: 4, y: 4 } });
    await expect(page.getByLabel('Compare with')).toHaveValue('pad1');
    await page.getByRole('button', { name: 'Edit start' }).click();
    const edit = page.getByRole('group', { name: 'What pad2 starts with' });
    await edit.getByRole('button', { name: 'Kick Assembler' }).click();
    await edit.getByLabel('pad2 at the start').fill('        .text "HALLO"\n        .fill 20, 0\n        .byte $ff');
    await edit.getByLabel('pad2 at the start').press('Control+Enter');
    await expect(stats).toHaveText(/^2 of 64 bytes differ \(3\.1 %\) in 2 places, the first at \+\$0001/);
    const heat = page.getByRole('img', { name: 'Heat map of 64 bytes: 2 differ' });
    await expect(heat).toBeVisible();
    const rows = page.getByRole('table', { name: 'Rows that differ' }).getByRole('row');
    await expect(rows).toHaveCount(2);
    // a cell says what both have there; a click goes to its row
    const box = (await heat.boundingBox())!, cell = box.width / 16;
    await heat.hover({ position: { x: cell * 1.5, y: cell * 0.5 } });
    await expect(page.locator('.pad-heat-tip')).toContainText('+$0001');
    await expect(page.locator('.pad-heat-tip')).toContainText('1 bit differs');
    await heat.click({ position: { x: cell * 9.5, y: cell * 1.5 } });
    await expect(page.locator('.pad-diff-row.on')).toHaveAttribute('data-row', '1');
  });

  await test.step('Copy to… puts one scratchpad into another: then they are the same', async () => {
    await padRows.first().click({ position: { x: 4, y: 4 } });
    await page.getByRole('button', { name: 'Copy to…' }).click();
    await page.getByRole('menuitem', { name: /^pad2 \(/ }).click();
    await expect(toast(page, 'pad1 copied to pad2')).toBeVisible();
    await expect(page.locator('.pad-cmp-stats')).toHaveText('The same: all 64 bytes.');
  });
});

test('scripts: names linked from the listing and the source, marked there, written in the code with a click; the editor suggests the program\'s names; the scratchpad follows the debugger', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const labelRow = (name: string) => listing(page).locator('.row.k-lbl', { has: page.locator('.syn-label', { hasText: new RegExp(`^${name}:$`) }) });
  const links = page.getByRole('list', { name: 'Links' }).getByRole('listitem');
  const editor = page.locator('.scr-editor');

  await test.step('a right-click on a label links it to a new script, which the listing marks', async () => {
    await goTo(page, 'colors_0939');
    await labelRow('colors_0939').click({ button: 'right' });
    await fromSubmenu(page, 'Link colors_0939 to a script', 'New script with colors_0939');
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(links).toHaveText(['colors_0939']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    const tag = labelRow('colors_0939').locator('.script-tag');
    await expect(tag).toHaveText('script');
    await expect(tag).toHaveAttribute('title', /^Linked to the script "script"\n/);
  });

  await test.step('a byte of a table links as the label and how far on', async () => {
    await goTo(page, 'colors_0939');
    await listing(page).locator(`.cell[data-a="${0x093b}"]`).click({ button: 'right' });
    await fromSubmenu(page, 'Link colors_0939+2 to a script', '"script"');
    await expect(toast(page, 'colors_0939+2 is linked to the script "script"')).toBeVisible();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(links).toHaveText(['colors_0939', 'colors_0939+2']);
  });

  await test.step('a click on a link writes it in the code where the cursor is', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('        ldx #3\n!:      lda ');
    await page.getByRole('list', { name: 'Links' }).getByRole('button', { name: 'colors_0939', exact: true }).click();
    await page.keyboard.insertText(',x\n        sta pad1,x\n        dex\n        bpl !-\n        rts');
    await expect(editor.locator('.view-lines')).toContainText('lda colors_0939,x');
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('typing a name suggests the program\'s names that start with it, the links first, written out (no empty box)', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('        lda col');
    const rows = editor.locator('.suggest-widget .monaco-list-row');
    await expect(rows.first()).toContainText('colors_0939');
    const name = await rows.first().locator('.label-name').boundingBox();
    expect(name!.width).toBeGreaterThan(40);
    await expect(rows.first()).toContainText('linked');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+k');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('the listing says which line uses the name; a click on the mark opens the script there', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    const tag = labelRow('colors_0939').locator('.script-tag');
    await expect(tag).toHaveAttribute('title', /^Linked to the script "script", which uses it on line 2\n/);
    await tag.click();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('2');
  });

  await test.step('the source marks the linked lines too, and its right-click links the name under the pointer', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'colors_0939');
    await page.locator('.tab.tab-source').click();
    const src = page.locator('.source');
    // the source opens at the listing's cursor: the table's first line holds colors_0939+2, which is linked
    await expect(src.locator('.view-line', { hasText: '.byte $06, $0e, $03' })).toContainText('⟩_ script');
    await expect(src.locator('.view-line', { hasText: /^txt_0949:/ })).not.toContainText('⟩_');
    await src.locator('.view-line', { hasText: /^txt_0949:/ }).locator('span', { hasText: 'txt_0949' }).first().click({ button: 'right' });
    // Monaco's menu takes no click in its first moments (the right-click's own release would choose an item)
    const item = page.getByRole('menuitem', { name: 'Link to a script…' });
    await expect(item).toBeVisible();
    await page.waitForTimeout(400);
    await item.click();
    await expect(page.locator('.ctx')).toContainText('Link txt_0949 to a script');
    await page.locator('.ctx').getByRole('menuitem', { name: '"script"' }).click();
    await expect(toast(page, 'txt_0949 is linked to the script "script"')).toBeVisible();
    await expect(src.locator('.view-line', { hasText: /^txt_0949:/ })).toContainText('⟩_ script');
  });

  await test.step('stepping in the debugger shows the scratchpad as the run has it, the byte a step wrote marked', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(links).toHaveText(['colors_0939', 'colors_0939+2', 'txt_0949']);
    await page.getByRole('button', { name: /^Debug/ }).click();
    const dump = page.locator('.scr-dump');
    await expect(page.locator('.scr-live')).toBeVisible();
    await expect(dump.locator('.pad-chg')).toHaveCount(0);
    for (let i = 0; i < 3; i++) await page.keyboard.press('F8');
    await expect(page.getByRole('complementary', { name: 'Debugger' }).getByRole('status')).toHaveText(/^Line 4 /);
    await expect(dump.locator('.pad-chg')).toHaveCount(1);
    // a step that writes nothing there marks nothing
    await page.keyboard.press('F8');
    await expect(dump.locator('.pad-chg')).toHaveCount(0);
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(page.locator('.scr-live')).toHaveCount(0);
  });
});

test('scripts: an address the code writes where its own code is, is an error on the line; a run that wrote over its code says so', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const code = async (text: string) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
  };
  const check = page.locator('.scr-check');

  await test.step('code at $0400 that clears the screen from $0400: the line says it would write over the code', async () => {
    await code(['* = $0400', '        ldx #$00', 'loop:   lda #$20', '        sta $0400,x', '        inx', '        bne loop', '        rts'].join('\n'));
    await expect(check).toContainText('Line 4: "sta $0400,x" writes $0400-$04ff of the program, but the script\'s own code is at');
    await expect(page.getByRole('button', { name: /^Run(?! on files)/ })).toBeDisabled();
  });

  await test.step('without * = Mimir puts the code elsewhere, and the loop goes all 256 rounds', async () => {
    await code(['        ldx #$00', 'loop:   lda #$20', '        sta $0400,x', '        inx', '        bne loop', '        rts'].join('\n'));
    await expect(check).toHaveText('Ready to run');
    await page.getByRole('button', { name: /^Run(?! on files)/ }).click();
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await outTab(page, 'Last run');
    await expect(page.locator('.scr-run-sec')).not.toContainText('It wrote over its own code');
  });

  await test.step('code that changes itself: Last run and the message say which line was written over', async () => {
    await code(['        ldx #2', '!:      inc ld+1', 'ld:     lda #0', '        dex', '        bne !-', '        rts'].join('\n'));
    await expect(check).toHaveText('Ready to run');
    await page.getByRole('button', { name: /^Run(?! on files)/ }).click();
    await expect(toast(page, /It wrote over its own code \(line 3\)/)).toBeVisible();
    await expect(page.locator('.scr-run-sec')).toContainText('It wrote over its own code: line 3 ($c006, 2 times)');
  });
});

test('scripts: a store (sta $ff40,x) is written into a scratchpad too with a click: the editor\'s menu or the light bulb gives a new scratchpad or one of the script\'s, and its line goes in after the store', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const code = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
  };
  /** the editor's lines in order (Monaco keeps its line elements in no order of the page's), as typed */
  const rawLines = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.scr-editor .view-line')]
    .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map(l => (l.textContent ?? '').replace(/ /g, ' ')));
  // (typed text gets Monaco's indentation on top of its own: the lines are compared without it)
  const codeLines = async () => (await rawLines()).map(l => l.trim());
  const indent = (l: string) => /^ */.exec(l)![0].length;
  const store = editor.locator('.view-line', { hasText: 'sta $ff40,x' });
  /** the editor's menu on a line, and its item for a store */
  const storeMenu = async (on = store) => {
    await on.click({ button: 'right' });
    const item = page.getByRole('menuitem', { name: 'Also write into a scratchpad…' });
    await expect(item).toBeVisible();
    await page.waitForTimeout(400);
    await item.click();
  };
  const pads = page.getByRole('table', { name: 'Scratchpads' }).locator('.pad-row:not(.pad-head)');
  await code(['        ldx #$3f', 'loop_4016:', '        txa', '        eor #$a5', '        sta $ff40,x', '        dex', '        cpx #$ff', '        bne loop_4016', '        rts']);
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');

  await test.step('a right-click on the store: a new scratchpad, and sta pad1,x on the line after it', async () => {
    await storeMenu();
    await expect(page.locator('.ctx')).toContainText('Also write what sta $ff40,x writes into');
    await page.locator('.ctx').getByRole('menuitem', { name: 'A new scratchpad, pad1' }).click();
    await expect(toast(page, /^sta pad1,x on line 6: pad1 \(\$[0-9a-f]{4}\) gets what sta \$ff40,x writes$/)).toBeVisible();
    await expect.poll(codeLines).toEqual(['ldx #$3f', 'loop_4016:', 'txa', 'eor #$a5', 'sta $ff40,x', 'sta pad1,x', 'dex', 'cpx #$ff', 'bne loop_4016', 'rts']);
    // under the store, as far in as it
    const raw = await rawLines();
    expect(indent(raw[5])).toBe(indent(raw[4]));
    await expect(page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: /^Scratchpads/ })).toHaveAttribute('aria-selected', 'true');
    await expect(pads).toHaveCount(1);
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('the light bulb on the store\'s line: another new scratchpad, its line after the first copy; pad1 is not offered again', async () => {
    await store.click();
    const bulb = editor.locator('.lightBulbWidget');
    await expect(bulb).toBeVisible();
    await bulb.click();
    await expect(page.getByRole('option', { name: /Also write into a new scratchpad: sta pad2,x/ })).toBeVisible();
    await expect(page.getByRole('option', { name: /into pad1/ })).toHaveCount(0);
    // Monaco blocks the pointer over the page until the mouse moves, as a hand on the mouse does
    const option = page.getByRole('option', { name: /Also write into a new scratchpad: sta pad2,x/ }), box = (await option.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await option.click();
    await expect.poll(async () => (await codeLines()).slice(4, 8)).toEqual(['sta $ff40,x', 'sta pad1,x', 'sta pad2,x', 'dex']);
    await expect(pads).toHaveCount(2);
  });

  await test.step('the menu checks the scratchpads it is written into; one of them again is said, not written twice', async () => {
    await storeMenu();
    await expect(page.locator('.ctx')).toContainText('line 6 does');
    await expect(page.locator('.ctx')).toContainText('line 7 does');
    const ctx = page.locator('.ctx');
    await expect(ctx.getByRole('menuitemcheckbox', { name: /^pad1 / })).toBeChecked();
    await expect(ctx.getByRole('menuitemcheckbox', { name: /^pad2 / })).toBeChecked();
    await ctx.getByRole('menuitemcheckbox', { name: /^pad1 / }).click();
    await expect(toast(page, 'Line 6 writes it into pad1 already')).toBeVisible();
    expect((await codeLines()).length).toBe(11);
    // a line that writes nothing has no such item
    await editor.locator('.view-line', { hasText: 'eor #$a5' }).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Cut' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Also write into a scratchpad…' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  await test.step('a run: both scratchpads hold what the store wrote', async () => {
    await page.getByRole('button', { name: /^Run(?! on files)/ }).click();
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await outTab(page, 'Scratchpads');
    for (const name of ['pad1', 'pad2']) {
      const row = pads.filter({ has: page.getByRole('button', { name: `Remove scratchpad ${name}` }) });
      await row.locator('.pad-dot-cell').click();
      await expect(row).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('.scr-dump')).toContainText('a5 a4 a7 a6 a1 a0 a3 a2');
    }
  });

  await test.step('a store through a pointer says why it cannot be written into a scratchpad too', async () => {
    await code(['        ldy #0', '        lda #1', '        sta ($fb),y', '        rts']);
    await storeMenu(editor.locator('.view-line', { hasText: 'sta ($fb),y' }));
    await expect(toast(page, /^Line 3 cannot be written into a scratchpad too: the address comes from the pointer \(\$fb\)/)).toBeVisible();
  });
});

test('scripts: the line a breakpoint stopped on is marked; a block goes into a scratchpad as its type is; a block\'s end is a name', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['        ldx #3', '!:      dex', '        bne !-', '        rts'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');

  await test.step('stopped on a breakpoint: the line is marked red, and the debugger says so', async () => {
    const box = await editor.locator('.line-numbers', { hasText: /^2$/ }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await page.getByRole('button', { name: /^Debug/ }).click();
    const panel = page.getByRole('complementary', { name: 'Debugger' });
    await expect(panel.getByRole('status')).toHaveText(/^Line 1 /);
    await expect(editor.locator('.scr-pc-bp')).toHaveCount(0);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel.getByRole('status')).toHaveText(/^Line 2 /);
    await expect(editor.locator('.scr-pc-bp')).toHaveCount(1);
    await expect(editor.locator('.scr-pc-bp-glyph')).toHaveCount(1);
    await expect(panel.locator('.dbg-bp')).toHaveText('Stopped at the breakpoint on line 2');    // a step off it: the usual mark
    await page.keyboard.press('F8');
    await expect(panel.getByRole('status')).toHaveText(/^Line 3 /);
    await expect(editor.locator('.scr-pc-bp')).toHaveCount(0);
    await expect(panel.locator('.dbg-bp')).toHaveCount(0);
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
  });

  await test.step('From a block…: a table into a new scratchpad as hex, the charset into it as .byte lines of 8', async () => {
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'From a block…' }).click();
    const form = page.getByRole('group', { name: 'Copy a block into a scratchpad' });
    await form.getByLabel('Block').selectOption(String(0x0939));
    await expect(form).toContainText('As hex. A new scratchpad of 16 bytes.');
    await form.getByRole('button', { name: 'Copy' }).click();
    await expect(toast(page, /Block colors_0939 \(\$0939-\$0948, 16 bytes\) copied into the new scratchpad pad1 \(\$[0-9a-f]{4}\) of "script" as hex/)).toBeVisible();
    await page.getByRole('button', { name: 'From a block…' }).click();
    await form.getByLabel('Block').selectOption(String(0x3000));
    await form.getByLabel('Into').selectOption('0');
    await expect(form).toContainText('As .byte, 8 a line. pad1 becomes 2048 bytes, when there is room after it.');
    await form.getByRole('button', { name: 'Copy' }).click();
    await expect(toast(page, /copied into pad1 of "script" as characters, 8 bytes a line: a run starts it with them \(pad1 is 2048 bytes now\)/)).toBeVisible();
    await page.getByRole('button', { name: 'Edit start' }).click();
    await expect(page.getByLabel('pad1 at the start')).toHaveValue(/^\/\/ char \$00\n {8}\.byte \$7c, \$c6, \$de, \$de, \$dc, \$c0, \$7c, \$00\n\/\/ char \$01\n/);
    await page.keyboard.press('Escape');
  });

  await test.step('the listing\'s right-click copies a code block as code', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'sub_0866');
    await listing(page).locator('.row.k-lbl', { has: page.locator('.syn-label', { hasText: /^sub_0866:$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Copy block sub_0866 into a scratchpad (as code)', 'A new scratchpad in "script"');
    await expect(toast(page, /Block sub_0866 \(\$0866-\$08ad, 72 bytes\) copied into the new scratchpad pad2 \(\$[0-9a-f]{4}\) of "script" as code/)).toBeVisible();
  });

  await test.step('a block\'s end is a name the editor suggests: the address after it', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('        lda colors_0939_e');
    const rows = editor.locator('.suggest-widget .monaco-list-row');
    await expect(rows.first()).toContainText('colors_0939_end');
    await expect(rows.first()).toContainText('$0949 · end of the table');
    // Tab takes it, and the code assembles with it
    await page.keyboard.press('Tab');
    await expect(editor.locator('.view-lines')).toContainText('lda colors_0939_end');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });
});

test('scripts: the Scripts tab folds in the side panel, the inspector and the bottom panel, and another tab brings them back; the script list folds in to a strip', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  const shell = page.locator('.app');
  const bottom = page.getByRole('region', { name: 'Panels' });
  // as the listing has them: all open
  await expect(shell).not.toHaveClass(/side-closed|insp-auto/);
  await expect(bottom).not.toHaveClass(/collapsed/);

  await test.step('the Scripts tab: the side panel, the inspector and the bottom panel fold in', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'New script' }).first().click();
    await expect(shell).toHaveClass(/side-closed/);
    await expect(shell).toHaveClass(/insp-auto/);
    await expect(bottom).toHaveClass(/collapsed/);
  });

  await test.step('another tab: they come back as they were', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(shell).not.toHaveClass(/side-closed|insp-auto/);
    await expect(bottom).not.toHaveClass(/collapsed/);
  });

  await test.step('one closed by hand before stays closed, and one opened in the Scripts tab stays open', async () => {
    await bottom.getByRole('button', { name: 'Collapse panel' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(shell).toHaveClass(/side-closed/);
    await page.getByRole('button', { name: 'Expand panel' }).click();
    await expect(bottom).not.toHaveClass(/collapsed/);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(shell).not.toHaveClass(/side-closed|insp-auto/);
    await expect(bottom).not.toHaveClass(/collapsed/);
    await bottom.getByRole('button', { name: 'Collapse panel' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(bottom).toHaveClass(/collapsed/);
    await page.getByRole('button', { name: 'Expand panel' }).click();
  });

  await test.step('the script list folds in to a strip that still switches scripts, and stays folded', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'New script' }).first().click();
    await expect(page.getByRole('listbox', { name: 'Scripts' }).getByRole('option')).toHaveCount(2);
    await page.getByRole('button', { name: 'Fold the script list' }).click();
    const rail = page.getByRole('navigation', { name: 'Scripts in the project, folded in' });
    await expect(rail).toBeVisible();
    await expect(page.getByRole('listbox', { name: 'Scripts' })).toHaveCount(0);
    await rail.getByRole('button', { name: 'script', exact: true }).click();
    await expect(page.getByLabel('Script name')).toHaveValue('script');
    await expect(rail.getByRole('button', { name: 'script', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(rail.locator('.scr-rail-name')).toHaveText(['s', 's2']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(rail).toBeVisible();
    await rail.getByRole('button', { name: 'Unfold the script list' }).click();
    await expect(page.getByRole('listbox', { name: 'Scripts' }).getByRole('option')).toHaveCount(2);
  });
});

test('scripts: templates that decrypt and encrypt have a section of their own in the list, which folds in; a copy comes with its scratchpad and decrypts the program\'s bytes into it', async ({ app, page }) => {
  await waitForListing(page);
  const prg = join(repoDir, 'fixtures/prg/raster-demo.prg');
  await stubDialogs(app, { open: [prg] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const list = page.getByRole('list', { name: 'Templates' });
  const fold = page.getByRole('button', { name: 'Templates', exact: true });

  await test.step('the templates are listed under the library, each with what it does and where it was seen', async () => {
    await expect(list.getByRole('listitem')).toHaveText(['XOR key byte', 'XOR key string', 'XOR rolling', 'XOR chain', 'Add/subtract', 'Several steps']);
    await expect(list.getByRole('listitem').first()).toHaveAttribute('title', /^Every byte EORed with one key byte[\s\S]*Seen in/);
  });

  await test.step('the heading folds them in, and they stay folded', async () => {
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await fold.click();
    await expect(list).toHaveCount(0);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(list).toHaveCount(0);
    await fold.click();
    await expect(list.getByRole('listitem')).toHaveCount(6);
  });

  await test.step('a copy in the project: its comment and settings, its scratchpad result placed, ready to run', async () => {
    await list.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(toast(page, /"xor_key" added from the templates: set its settings/)).toBeVisible();
    await expect(page.getByLabel('Script name')).toHaveValue('xor_key');
    await expect(page.locator('.scr-editor .view-lines')).toContainText('XOR with a key byte');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    // a template's result is in its scratchpad: the output shows the scratchpads
    await expect(page.getByRole('tab', { name: /^Scratchpads/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('table', { name: 'Scratchpads' }).locator('.pad-row:not(.pad-head)')).toHaveCount(1);
    await expect(page.getByRole('table', { name: 'Scratchpads' }).getByLabel('Scratchpad name')).toHaveValue('result');
    await expect(page.getByRole('table', { name: 'Scratchpads' }).getByLabel('Scratchpad size')).toHaveValue(/^(\$0400|1024)$/);
  });

  await test.step('run as it comes: the program\'s first $100 bytes from $0801, EORed with $77, are in result; the program stays as it is', async () => {
    await page.getByRole('button', { name: /^Run(?! on files)/ }).click();
    await expect(page.locator('.scr-end')).toContainText('Returned');
    const bytes = readFileSync(prg).subarray(2, 18);
    const row = [...bytes].map(b => (b ^ 0x77).toString(16).padStart(2, '0')).join(' ');
    await expect(page.locator('.scr-dump')).toContainText(row);
    await expect(toast(page, /xor_key: Returned .* It changed none of the program's bytes/)).toBeVisible();
    // a second copy gets a name of its own
    await list.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(page.getByLabel('Script name')).toHaveValue('xor_key2');
  });
});

test('scripts: the output has a tab each for Init, Watch, In the program, Scratchpads, Last run and Problems; the scratchpads\' list beside the view switches between them and marks those the last run changed', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('list', { name: 'Templates' }).getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const tabs = page.getByRole('tablist', { name: 'Output of the script' });
  const table = page.getByRole('table', { name: 'Scratchpads' });
  const rows = table.locator('.pad-row:not(.pad-head)');
  const title = page.locator('.scr-view-title');

  await test.step('the tabs, each saying what it holds; one tab shown at a time', async () => {
    // (a template has settings, so their tab is there, first)
    await expect(tabs.getByRole('tab')).toHaveText([/^Settings4$/, /^Init/, /^Watch\d+$/, /^In the program0$/, /^Scratchpads1$/, /^Last run$/, /^Problems0$/]);
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText(/^Scratchpads/);
    await expect(page.getByRole('region', { name: 'Init' })).toHaveCount(0);
    await outTab(page, 'Problems');
    await expect(page.locator('.scr-ok-line')).toContainText('No problems');
    await expect(page.locator('.scr-where')).toContainText('Its code:');
    await outTab(page, 'Scratchpads');
    await expect(title).toContainText('result');
    await expect(rows).toHaveCount(1);
  });

  await test.step('a second one: in the list beside the view, the new one shown', async () => {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(rows.nth(0).getByLabel('Scratchpad name')).toHaveValue('result');
    await expect(rows.nth(1).getByLabel('Scratchpad name')).toHaveValue('pad1');
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(title).toContainText('pad1');
    await expect(tabs.getByRole('tab', { name: /^Scratchpads/ }).locator('.count')).toHaveText('2');
  });

  await test.step('after a run the changed one has a dot; a click shows it, another click the other; the run\'s end is in the tab row', async () => {
    await page.getByRole('button', { name: /^Run(?! on files)/ }).click();
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await expect(rows.nth(0).getByLabel('changed by the last run')).toHaveCount(1);
    await expect(rows.nth(1).getByLabel('changed by the last run')).toHaveCount(0);
    await rows.nth(0).click({ position: { x: 4, y: 4 } });
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(title).toContainText('result');
    await rows.nth(1).click({ position: { x: 4, y: 4 } });
    await expect(title).toContainText('pad1');
    // a click on the run's end shows Last run
    await page.locator('.scr-run-stat').click();
    await expect(tabs.getByRole('tab', { selected: true })).toHaveText(/^Last run/);
    await expect(page.locator('.scr-end-text')).toContainText('Returned');
  });

  await test.step('folded down, the tab row stays; a tab brings the output back on it', async () => {
    await page.getByRole('button', { name: 'Output', exact: true }).click();
    await expect(page.locator('.scr-out')).toHaveCount(0);
    await expect(tabs).toBeVisible();
    await tabs.getByRole('tab', { name: /^Watch/ }).click();
    await expect(page.getByRole('region', { name: 'Watch' })).toBeVisible();
  });
});

test('a label clicked shows who references it in a box beside it: a click on one goes there and Esc comes back to the label with the box; a new click on the label, the line under it, a rename or Esc closes it; the Symbols view and a zero-page .label line open it too', async ({ page }) => {
  await waitForListing(page);
  const labelRow = (name: string) => listing(page).locator('.row.k-lbl', { has: page.locator('.syn-label', { hasText: new RegExp(`^${name}:$`) }) });
  const box = page.getByRole('dialog', { name: /^References to / });
  const cells = (i: number) => box.locator('tbody tr').nth(i).locator('td');

  await test.step('the IRQ handler: the two lines that set the vector with its low and high byte, beside its line', async () => {
    await goTo(page, 'irq_08b7');
    await labelRow('irq_08b7').locator('.syn-label').click();
    await expect(box).toHaveAccessibleName('References to irq_08b7');
    await expect(box.locator('.xref-pop-head')).toContainText('2 references');
    await expect(box.locator('tbody tr')).toHaveCount(2);
    await expect(cells(0)).toHaveText(['0839', 'low byte', 'lda #<irq_08b7', 'start+41']);
    await expect(cells(1)).toHaveText(['083e', 'high byte', 'lda #>irq_08b7', 'start+46']);
    await expect(labelRow('irq_08b7')).toHaveClass(/xref-at/);
    // under the label's line, which stays free for a click or its menu anywhere on it
    await labelRow('irq_08b7').click({ trial: true, button: 'right' });
    // beside the code of the lines it lies over, not over it
    const over = await box.evaluate(b => {
      const br = b.getBoundingClientRect(), text = document.createRange();
      return [...document.querySelectorAll('.listing .row:not(.hdr)')].filter(r => { const rr = r.getBoundingClientRect(); return rr.bottom > br.top + 1 && rr.top < br.bottom - 1; })
        .flatMap(r => { const cp = r.querySelector('.src > .cp, .src > .syn-label'); if (!cp) return []; text.selectNodeContents(cp); return text.getBoundingClientRect().right > br.left ? [cp.textContent] : []; });
    });
    expect(over).toEqual([]);
  });

  await test.step('a click on a reference goes there; Esc comes back to the label with the box, the reference marked; Esc again closes it', async () => {
    await cells(0).first().click();
    await expect(statusBar(page)).toContainText('$0839');
    await expect(box).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
    await expect(box).toBeVisible();
    await expect(box.locator('tbody tr').nth(0)).toHaveClass(/via/);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
  });

  await test.step('a new click on the label\'s line while its box is up closes it, the next opens it again', async () => {
    await labelRow('irq_08b7').locator('.syn-label').click();
    await expect(box).toHaveAccessibleName('References to irq_08b7');
    await labelRow('irq_08b7').locator('.syn-label').click();
    await expect(box).toBeHidden();
    await expect(page.getByLabel('Label at $08b7')).toBeHidden();
    // anywhere on the line
    await labelRow('irq_08b7').click();
    await expect(box).toHaveAccessibleName('References to irq_08b7');
    await labelRow('irq_08b7').click();
    await expect(box).toBeHidden();
    await expect(statusBar(page)).toContainText('$08b7 · irq_08b7');
  });

  await test.step('a click on the line under the label closes it, and a double-click on the label renames it with no box', async () => {
    await goTo(page, OLD);
    await labelRow(OLD).locator('.syn-label').click();
    await expect(box).toHaveAccessibleName(`References to ${OLD}`);
    await expect(cells(0)).toHaveText(['08da', 'read', `ldx ${OLD}`, 'loop_08c2+24']);
    await expect(cells(1)).toHaveText(['08e3', 'read+write', `inc ${OLD}`, 'loop_08c2+33']);
    await listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^092d$/ }) }).locator('.adr').click();
    await expect(box).toBeHidden();
    await labelRow(OLD).locator('.syn-label').dblclick();
    await expect(page.getByLabel('Label at $092d')).toBeVisible();
    await expect(box).toBeHidden();
    await page.getByLabel('Label at $092d').press('Escape');
  });

  await test.step('the Cross-references tab (X) lists the same, with the label of the code each is in', async () => {
    await goTo(page, 'irq_08b7');
    await page.keyboard.press('x');
    const xref = page.locator('.xref');
    await expect(xref.locator('.xref-head')).toContainText('References to irq_08b7');
    await expect(xref.locator('tbody tr td:nth-child(3)')).toHaveText(['lda #<irq_08b7', 'lda #>irq_08b7']);
    await expect(xref.locator('tbody tr td:nth-child(4)')).toHaveText(['start+41', 'start+46']);
  });

  await test.step('a label picked in the Symbols view: the listing goes there with the box', async () => {
    await page.getByRole('button', { name: 'Symbols', exact: true }).click();
    await page.locator('.sym-row', { has: page.locator('.sym-name', { hasText: /^sine_09b5$/ }) }).click();
    await expect(box).toHaveAccessibleName('References to sine_09b5');
    await expect(cells(0)).toHaveText(['08dd', 'read', 'lda sine_09b5,x', 'loop_08c2+27']);
    await expect(labelRow('sine_09b5')).toHaveClass(/xref-at/);
  });

  await test.step('a zero-page variable\'s .label line in the file head: its accesses, $fc\'s with them', async () => {
    await listing(page).evaluate(el => { el.scrollTop = 0; });
    await listing(page).locator('.row.k-dir', { hasText: '.label ptr_fb' }).locator('.src').click();
    await expect(box).toHaveAccessibleName('References to ptr_fb');
    await expect(box).toHaveClass(/zp/);
    await expect(box.locator('tbody tr td:nth-child(3)')).toHaveText(['sta ptr_fb', 'sta ptr_fb+1', 'jmp (ptr_fb)']);
    await expect(box.locator('tbody tr td:nth-child(2)')).toHaveText(['write', 'write', 'pointer']);
    // a new click on the .label line closes it
    await listing(page).locator('.row.k-dir', { hasText: '.label ptr_fb' }).locator('.src').click();
    await expect(box).toBeHidden();
  });
});

test('a selection shows how many bytes it takes in, in the right margin beside it: in the listing, kept in view, left of the Text columns, and in the source tab', async ({ page }) => {
  await waitForListing(page);
  const count = page.getByTestId('sel-count');
  const row = (adr: string) => listing(page).locator('.row', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) }).last();

  await test.step('a range of lines: the count beside its first line, at the listing’s right edge', async () => {
    await goTo(page, '$0816-$0826');
    await expect(statusBar(page)).toContainText('sel $0816–$0826 (17 B)');
    await expect(count).toHaveText('17 bytes ($11)');
    const c = (await count.boundingBox())!, r = (await row('0816').boundingBox())!, l = (await listing(page).boundingBox())!;
    expect(c.y).toBeGreaterThanOrEqual(r.y);
    expect(c.y + c.height).toBeLessThanOrEqual(r.y + r.height);
    expect(c.x + c.width).toBeGreaterThan(l.x + l.width - 40);
  });

  await test.step('a click on one line is no selection to count; a block header takes in the whole block', async () => {
    await row('0819').click();
    await expect(count).toHaveCount(0);
    // the code block start, $0810-$0865
    await headerRow(page, '0810').click();
    await expect(count).toHaveText('86 bytes ($56)');
  });

  await test.step('scrolled down into a long selection the count stays at the top of the listing', async () => {
    await goTo(page, 'colors_0939-$0ab4');
    await expect(count).toHaveText('380 bytes ($017c)');
    // its first line 60 px above the listing's top
    const l = (await listing(page).boundingBox())!, before = (await count.boundingBox())!;
    await listing(page).evaluate((el, by) => { el.scrollTop += by; }, before.y - l.y + 60);
    // (it scrolls up with its line for a frame before it stands at the top: wait for it there)
    await expect.poll(async () => { const y = (await count.boundingBox())!.y; return y >= l.y && y < l.y + 10; }).toBe(true);
  });

  await test.step('with the Text columns the count stands left of them', async () => {
    await goTo(page, '$0816-$0826');
    await listing(page).focus();
    await page.keyboard.press('v');
    await expect(row('0816').locator('.tcol')).toHaveCount(2);
    const c = (await count.boundingBox())!, t = (await row('0816').locator('.tcol').first().boundingBox())!;
    expect(c.x + c.width).toBeLessThan(t.x);
    await page.keyboard.press('v');
    await expect(listing(page).locator('.tcol')).toHaveCount(0);
  });

  await test.step('in the source tab: the bytes of the lines selected, beside the first of them', async () => {
    await page.getByRole('tab', { name: 'raster-demo.asm' }).click();
    const editor = page.locator('.mon-host .view-lines'), src = page.getByTestId('source-sel-count');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press('Control+f');
    await page.keyboard.type('BasicUpstart2(start)');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Home');
    await expect(src).toBeHidden();
    // down to the start of the .fill line: BasicUpstart2's 12 bytes (the lines between have none)
    for (let k = 0; k < 4; k++) await page.keyboard.press('Shift+ArrowDown');
    await expect(src).toHaveText('12 bytes ($0c)');
    // and the .fill line: 3 more
    await page.keyboard.press('Shift+End');
    await expect(src).toHaveText('15 bytes ($0f)');
    // (measured until both are there: the count is placed again as the editor lays itself out, and is hidden a moment)
    // A pixel below its line's top, and never less than 4 below the editor's top, as for a line scrolled out above it:
    // where the find leaves the line differs from run to run, and now and then it is the editor's top line.
    const ed = page.locator('.mon-host .monaco-editor').first();
    await expect.poll(async () => {
      const line = await editor.locator('.view-line', { hasText: 'BasicUpstart2(start)' }).boundingBox(), c = await src.boundingBox(), e = await ed.boundingBox();
      return line && c && e ? Math.abs(c.y - Math.max(line.y + 1, e.y + 4)) : 99;
    }).toBeLessThan(2);
    await page.keyboard.press('ArrowRight');
    await expect(src).toBeHidden();
  });
});

test('scripts and files: a file of the disk into a scratchpad, the script run on files of the disk with the results added and saved, a scratchpad into the project', async ({ workDir, app, page }) => {
  // fixtures/d64/mimir-demo.d64: "RASTER DEMO" (the demo), "SPRITE" at $c000, "NOTES" (SEQ)
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  // the file as the disk has it: its bytes after the load address
  const sprite = [...readFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'))];
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const padRows = page.locator('.pad-row:not(.pad-head)');
  const dump = page.locator('.scr-dump');
  const dialog = page.getByRole('dialog', { name: 'Run "script" on files' });
  /** the Explorer, when the Scripts tab folded the side panel in */
  const showExplorer = async () => { if (!(await page.getByRole('region', { name: 'Files', exact: true }).isVisible())) await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Explorer' }).click(); };

  await test.step('From a file… lists the disk\'s files and puts one into a new scratchpad, which takes the file from then on', async () => {
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'From a file…' }).click();
    const form = page.getByRole('group', { name: 'Put a file into a scratchpad' });
    const file = form.getByLabel('File', { exact: true });
    await expect(file.locator('option')).toHaveText([/^RASTER DEMO · \d+ bytes, loads at \$0801$/, /^SPRITE · \d+ bytes, loads at \$c000$/, /^NOTES \(SEQ\) · \d+ bytes$/]);
    await file.selectOption({ index: 1 });
    await expect(form).toContainText('A new scratchpad of');
    await form.getByRole('button', { name: 'Put in' }).click();
    await expect(toast(page, /^"SPRITE" is in the new scratchpad pad1 \(\$[0-9a-f]{4}, \d+ bytes\): a run starts it with them\. Its use is File/)).toBeVisible();
    await expect(padRows).toHaveCount(1);
    await expect(padRows.getByLabel('Scratchpad use')).toHaveValue('file');
    await expect(page.locator('.scr-start-pill')).toContainText(/at the start · \d+ set/);
    await expect(dump).toHaveText(/^\$[0-9a-f]{4}\s+([0-9a-f]{2} ){8}/i);
  });

  await test.step('the code knows the file by the scratchpad\'s names: pad1, pad1_end and pad1_load', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(['        ldx #0', 'loop:   lda pad1,x', '        eor #$ff', '        sta pad1,x', '        inx', '        cpx #<(pad1_end - pad1)', '        bne loop', '        lda #>pad1_load', '        rts', ''].join('\n'));
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('Run on files… lists the files with a box each and adds the result of the ticked one to the project', async () => {
    await outTab(page, 'Scratchpads');
    await expect(page.locator('.pad-files')).toContainText('Each file goes into pad1; the result is pad1 as the run leaves it, or the memory the run writes.');
    await page.getByRole('button', { name: 'Run on files…' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Each file goes into pad1');
    await expect(dialog).toContainText('0 of 3 picked');
    await expect(dialog.getByRole('button', { name: 'Run on 0 files' })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'SPRITE', exact: true }).check();
    await expect(dialog).toContainText('1 of 3 picked');
    await dialog.getByRole('radio', { name: 'Add them to this project' }).check();
    await dialog.getByRole('button', { name: 'Run on 1 file' }).click();
    await expect(toast(page, /^"script" ran on 1 file: SPRITE_script\.prg \(\$c000, \d+ bytes\) added to the project$/)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await showExplorer();
    await expectFiles(page, [/./, 'SPRITE_script.prg']);
    // nothing went into the program: the script changed no byte of it
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await outTab(page, 'In the program');
    await expect(page.getByRole('list', { name: 'Changed in the program' }).getByRole('listitem')).toHaveCount(0);
  });

  await test.step('a right-click on a file of the disk in the Explorer runs a script on it; the results saved to a folder are the file changed', async () => {
    await showExplorer();
    await openSection(page, 'Disk');
    await page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem').filter({ hasText: 'SPRITE' }).click({ button: 'right' });
    await expect(page.locator('.ctx')).toContainText('Run a script on "SPRITE"');
    await page.locator('.ctx').getByRole('menuitem', { name: '"script"…' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('1 of 3 picked');
    await expect(dialog.getByRole('checkbox', { name: 'SPRITE', exact: true })).toBeChecked();
    // all of the disk's files: the SEQ file too (it has no load address)
    await dialog.getByRole('button', { name: 'All', exact: true }).click();
    await dialog.getByRole('radio', { name: 'Save them to a folder…' }).check();
    const out = join(workDir, 'script-results');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await dialog.getByRole('button', { name: 'Run on 3 files' }).click();
    await expect(toast(page, /^"script" ran on 3 files: 3 results saved to /)).toBeVisible({ timeout: 30_000 });
    expect(readdirSync(out).sort()).toEqual(['NOTES_SEQ_script.prg', 'RASTER_DEMO_script.prg', 'SPRITE_script.prg']);
    // the sprite: at its load address, every byte the script's loop reached turned over
    const saved = [...readFileSync(join(out, 'SPRITE_script.prg'))];
    expect(saved.slice(0, 2)).toEqual([0x00, 0xc0]);
    const body = saved.slice(2);
    const at = sprite.findIndex((_, i) => body.every((b, k) => (sprite[i + k] ^ 0xff) === b));
    expect(at).toBeGreaterThanOrEqual(0);
  });

  await test.step('a scratchpad goes into the project as a file at its address', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'To the project…' }).click();
    await expect(page.locator('.ctx')).toContainText(/pad1, \d+ bytes, as a file that loads at \$c000/);
    await page.locator('.ctx').getByRole('menuitem', { name: 'Add it to this project' }).click();
    await expect(toast(page, /^script_pad1\.prg \(\$c000, \d+ bytes, from a scratchpad\) added to the project$/)).toBeVisible();
  });

  await test.step('a script with no scratchpad that takes a file says how, and the use is set in the list', async () => {
    await outTab(page, 'Scratchpads');
    await padRows.getByLabel('Scratchpad use').selectOption('');
    await expect(page.getByRole('button', { name: 'Run on files…' })).toBeDisabled();
    await expect(page.locator('.pad-files')).toContainText('Set the use of a scratchpad to File');
    await padRows.getByLabel('Scratchpad use').selectOption('result');
    await expect(padRows.getByLabel('Scratchpad use')).toHaveValue('result');
    await padRows.getByLabel('Scratchpad use').selectOption('file');
    await expect(page.getByRole('button', { name: 'Run on files…' })).toBeEnabled();
  });
});

test('scripts the analysis suggests: a decryption loop gives a script from its template with the key, source and length filled in; a routine is called as the program calls it', async ({ workDir, app, page }) => {
  // a program of its own: SYS 2061, lda #3 / ldx #$20 / jsr show / jsr xorit / rts, a loop that EORs 32 bytes at $0840
  // with $5a in place, and show (sta $d020 / stx $d021)
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  const editor = page.locator('.scr-editor');
  /** the script's code as the editor shows it */
  const shown = async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ');

  await test.step('the overview lists the loop with its method and how many bytes, and makes the script for it', async () => {
    if (!(await overview.isVisible())) await page.locator('.titlebar').getByRole('button', { name: 'Analysis overview', exact: true }).click();
    const card = overview.getByRole('region', { name: 'Decryption loops' });
    await expect(card).toContainText('EOR #$5a');
    await expect(card).toContainText('32 bytes');
    await card.getByRole('button', { name: 'Script for the loop at $081a' }).click();
    await expect(overview).toHaveCount(0);
    await expect(toast(page, '"decrypt_081a" does what the loop at $081a does (EOR #$5a, 32 bytes at $0840, in place): Ctrl+Enter decrypts the bytes into the scratchpad result. The program stays as it is')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('option', { name: 'decrypt_081a' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('a run decrypts the bytes into the scratchpad and leaves the program as it is', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await outTab(page, 'Scratchpads');
    await expect(page.locator('.pad-row:not(.pad-head)').getByLabel('Scratchpad size')).toHaveValue('$0020');
    await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Text' }).click();
    await expect(page.locator('.scr-dump')).toContainText(TEXT);
    await outTab(page, 'In the program');
    await expect(page.getByRole('list', { name: 'Changed in the program' }).getByRole('listitem')).toHaveCount(0);
  });

  await test.step('the Scripts tab lists the loop under In the program, and a right-click on the loop in the listing makes the script too', async () => {
    const found = page.getByRole('list', { name: 'Loops found in the program' });
    await expect(found.getByRole('listitem')).toHaveCount(1);
    await expect(found.getByRole('listitem')).toContainText('EOR #$5a');
    await expect(found.getByRole('listitem')).toContainText('$081a');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$081d');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^081d$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Program', 'Script for this loop: EOR #$5a over 32 bytes, into a scratchpad');
    await expect(page.getByRole('option', { name: 'decrypt_081a2' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('a routine the program calls gets a script that calls it with the registers of the call, in safe mode', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$0828');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0828$/ }) }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Program', exact: true }).hover();
    await page.getByRole('menuitem', { name: /^New script that calls \S+ as the program does$/ }).click();
    await expect(toast(page, /^"script" calls \S+ with A = \$03, X = \$20, as the program does at \$0811 \(Init\)\. It is in safe mode/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'script', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('switch', { name: 'Safe mode' })).toBeChecked();
    await expect.poll(shown).toMatch(/as the program does at \$0811: A = \$03, X = \$20 \(Init\)\n\s*jsr \S+\n\s*rts/);
    await outTab(page, 'Init');
    const init = page.getByRole('region', { name: 'Init' });
    await expect(init.getByLabel('Init A')).toHaveValue('$03');
    await expect(init.getByLabel('Init X')).toHaveValue('$20');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned');
  });
});

test('scripts in the whole C64: a script loads a file from the mounted disk with the KERNAL, the memory it wrote is listed and goes into the project; a run stops at an address', async ({ app, page }) => {
  // fixtures/d64/kernal-load.d64: PART2 loads at $c000. The whole C64 needs VICE's ROMs (and the 1541's DOS ROM).
  const vice = 'C:\\C64\\VICE';
  const drives = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'DRIVES'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !drives(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/kernal-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted kernal-load\.d64/)).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const init = page.getByRole('region', { name: 'Init' });
  const code = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
  };
  const LOAD = ['* = $9000', 'start:  lda #5', '        ldx #<name', '        ldy #>name', '        jsr $ffbd', '        lda #1', '        ldx #8', '        ldy #1', '        jsr $ffba', '        lda #0', '        jsr $ffd5'];
  const NAME = 'name:   .byte $50, $41, $52, $54, $32';

  await test.step('Init says what the script runs in: the whole C64, with no debugger', async () => {
    await outTab(page, 'Init');
    const runsIn = init.getByRole('group', { name: 'Runs in' });
    await expect(runsIn.getByRole('button', { name: 'Memory only' })).toHaveAttribute('aria-pressed', 'true');
    await runsIn.getByRole('button', { name: 'The whole C64' }).click();
    await expect(runsIn.getByRole('button', { name: 'The whole C64' })).toHaveAttribute('aria-pressed', 'true');
    await expect(init).toContainText('The 1541 has the mounted disk.');
    await expect(page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: /^Init/ })).toContainText('C64');
    await expect(page.getByRole('button', { name: /^Debug/ })).toBeDisabled();
  });

  await test.step('the KERNAL loads PART2 from the disk in the 1541: Last run lists the memory it wrote, which goes into the project', async () => {
    await code([...LOAD, '        rts', NAME, '']);
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned', { timeout: 60_000 });
    await outTab(page, 'Last run');
    const wrote = page.getByRole('list', { name: 'Memory the run wrote' });
    const loaded = wrote.getByRole('listitem').filter({ hasText: /^\$c000-\$c/ });
    await expect(loaded).toHaveCount(1);
    await loaded.getByRole('button', { name: 'To the project…' }).click();
    await expect(page.locator('.ctx')).toContainText(/as a file that loads at \$c000/);
    await page.locator('.ctx').getByRole('menuitem', { name: 'Add it to this project' }).click();
    await expect(toast(page, /^script_c000\.prg \(\$c000, \d+ bytes, from a scratchpad\) added to the project$/)).toBeVisible();
  });

  await test.step('Stop at ends a run that never returns, at a label of the script; what is no address is said', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await code([...LOAD, 'after:  jmp after', NAME, '']);
    await outTab(page, 'Init');
    const stop = init.getByLabel('Stop at');
    await stop.fill('nowhere');
    await stop.press('Enter');
    await expect(init).toContainText('"nowhere" is not a name of the program or the script');
    await stop.fill('after');
    await stop.press('Enter');
    await expect(init).not.toContainText('is not a name');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText(/Stopped at \$90[0-9a-f]{2}, the address it stops at/, { timeout: 60_000 });
  });
});

test('scripts say more than bytes: .mark, .name and .note in the code are done when the run ends, in its undo step; safe mode only lists them; a wrong one is an error on its line', async ({ workDir, app, page }) => {
  // the program of the suggestions test: a loop at $081a that EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const check = page.locator('.scr-check');
  const setCode = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
  };
  // decrypts the block in place, and says what it is
  const SCRIPT = ['.var dest = $0840', '.var length = 32', '        ldx #0', 'loop:   lda dest,x', '        eor #$5a', '        sta dest,x', '        inx', '        cpx #length', '        bne loop', '        rts',
    '        .mark dest, dest + length, "text"', '        .name dest, "secret"', '        .note $081a, "the game decrypts its text here"'];

  await test.step('a directive that is wrong is an error on its line', async () => {
    await setCode([...SCRIPT.slice(0, 10), '        .mark dest, dest + length, "poem"', '']);
    await expect(check).toContainText('Line 11: .mark: "poem" is no type: code, bytes, words, text');
    await expect(page.getByRole('button', { name: /^Run(?! on files)/ })).toBeDisabled();
  });

  await test.step('in safe mode a run lists what it would mark up, and the program has none of it', async () => {
    await setCode([...SCRIPT, '']);
    await expect(check).toHaveText('Ready to run');
    await page.getByRole('switch', { name: 'Safe mode' }).check();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /It would mark up 3 things \(\$0840-\$085f marked as Text \(PETSCII\), …\)/)).toBeVisible();
    await outTab(page, 'Last run');
    await expect(page.getByRole('list', { name: 'What the run would mark up' }).getByRole('listitem')).toHaveText(['$0840-$085f marked as Text (PETSCII)', '$0840 named secret', '$081a commented: the game decrypts its text here']);
    await page.getByRole('switch', { name: 'Safe mode' }).uncheck();
  });

  await test.step('a run does them with its changes: the decrypted block is text, named and commented in the listing', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /It changed 32 bytes of the program in 1 place: the listing and the source have them\. It marked up 3 things/)).toBeVisible();
    await outTab(page, 'Last run');
    await expect(page.getByRole('list', { name: 'What the run marked up' }).getByRole('listitem')).toHaveCount(3);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'secret');
    await expect(listing(page)).toContainText('secret:');
    await expect(listing(page)).toContainText(TEXT.slice(0, 16));
    await goTo(page, '$081a');
    await expect(listing(page)).toContainText('the game decrypts its text here');
  });

  await test.step('Ctrl+Z takes the run back whole: the bytes, the type, the name and the comment', async () => {
    await page.keyboard.press('Control+z');
    await expect(listing(page)).not.toContainText('the game decrypts its text here');
    await expect(listing(page)).not.toContainText('secret:');
  });
});

test('scripts in JavaScript: mem, the program\'s own code called, what is printed and marked up; an error with its line; the mounted disk; nothing of the worker to reach out with', async ({ workDir, app, page }) => {
  // the program of the suggestions test: xorit at $0818 EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const run = async (lines: string[]) => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
    await page.keyboard.press('Control+Enter');
  };

  await test.step('a new JavaScript script says what it is, checks out and has no debugger', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await expect(toast(page, /^Script "script" made, in JavaScript\. mem is the program's memory/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'script', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Language')).toHaveText('JavaScript');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await expect(page.getByRole('button', { name: /^Debug/ })).toBeDisabled();
    await expect(editor.locator('.view-lines')).toContainText('JavaScript that runs in Mimir');
  });

  await test.step('it calls the program\'s own loop, reads the result in mem, prints it and says what the bytes are', async () => {
    await run(['const d = 0x0840;', 'cpu.call(0x0818);', 'let s = "";', 'for (let i = 0; i < 32; i++) s += String.fromCharCode(mem[d + i]);', 'print(s);', 'print(typeof fetch, typeof self);', 'mark(d, d + 32, "text");', 'name(d, "secret");']);
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await expect(toast(page, /It changed 32 bytes of the program in 1 place: the listing and the source have them\. It marked up 2 things/)).toBeVisible();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText(`${TEXT}\nundefined undefined`);
    await expect(page.getByRole('list', { name: 'What the run marked up' }).getByRole('listitem')).toHaveText(['$0840-$085f marked as Text (PETSCII)', '$0840 named secret']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'secret');
    await expect(listing(page)).toContainText('secret:');
    await expect(listing(page)).toContainText(TEXT.slice(0, 16));
  });

  await test.step('what it throws ends the run and is said with its line', async () => {
    await run(['const d = 0x0840;', 'mem[addr("nowhere")] = 1;']);
    await expect(page.locator('.scr-end')).toContainText('Stopped with an error on line 2: ReferenceError: "nowhere" is not a name of the program or a scratchpad');
    await outTab(page, 'Last run');
    await expect(page.getByRole('button', { name: 'Line 2', exact: true })).toBeVisible();
  });

  await test.step('the mounted disk is there as disk', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await run(['print(disk.name + ": " + disk.files.map(f => f.name).join(","));', 'print(disk.read("SPRITE").length);']);
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    // what it printed is shown without a click: Last run is the tab, and the message says so
    await expect(page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: /^Last run/ })).toHaveAttribute('aria-selected', 'true');
    await expect(printed).toHaveText(/^MIMIR DEMO: RASTER DEMO,SPRITE,NOTES\n\d+$/);
    await expect(toast(page, /^script: Ran to its end\. It printed 2 lines \(Scripts → Last run\): MIMIR DEMO: RASTER DEMO,SPRITE,NOTES …/).last()).toBeVisible();
  });
});

test('scripts in Python: mem and its slices, the program\'s own code called, what is printed and marked up; an error with its line; the mounted disk; its settings; what a value has after its dot; nothing to reach out with; the templates in Python', async ({ workDir, app, page }) => {
  // the program of the JavaScript test: xorit at $0818 EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const shown = async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ');
  /** the code replaced by `lines` (pasted, so that the editor indents nothing by itself) */
  const write = async (lines: string[]) => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.keyboard.press('Escape');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await editor.locator('textarea.inputarea').evaluate((ta, text) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, lines.join('\n'));
    const last = lines.filter(l => l.trim()).pop();
    if (last) await expect.poll(shown).toContain(last);
  };
  const run = async (lines: string[]) => { await write(lines); await page.keyboard.press('Control+Enter'); };

  await test.step('a new Python script says what it is, checks out and has no debugger', async () => {
    await page.getByRole('button', { name: 'New Python script' }).first().click();
    await expect(toast(page, /^Script "script" made, in Python\. mem is the program's memory/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'script', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Language')).toHaveText('Python');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await expect(page.getByRole('button', { name: /^Debug/ })).toBeDisabled();
    await expect(editor.locator('.view-lines')).toContainText('Python that runs in Mimir');
  });

  await test.step('it is Python 3.15: it calls the program\'s own loop, reads the result as a slice of mem, prints it and says what the bytes are', async () => {
    await run(['import sys', 'd = 0x0840', 'r = cpu.call(0x0818)', 'text = mem[d:d + 32].decode("ascii")', 'print(text)',
      'print(sys.version_info[:2], type(mem[d:d + 2]).__name__, r.x, mimir.hex(d))',
      'for i, b in enumerate(mem[d:d + 2]):', '    if b:', '        print(i, chr(b))',
      'mark(d, d + 32, "text")', 'name(d, "secret")']);
    await expect(page.locator('.scr-end')).toContainText('Ran to its end', { timeout: 30_000 });
    await expect(toast(page, /It changed 32 bytes of the program in 1 place: the listing and the source have them\. It marked up 2 things/)).toBeVisible();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText(`${TEXT}\n(3, 15) bytes 32 $0840\n0 H\n1 E`);
    await expect(page.getByRole('list', { name: 'What the run marked up' }).getByRole('listitem')).toHaveText(['$0840-$085f marked as Text (PETSCII)', '$0840 named secret']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, 'secret');
    await expect(listing(page)).toContainText('secret:');
    await expect(listing(page)).toContainText(TEXT.slice(0, 16));
  });

  await test.step('what it raises ends the run and is said with its line; Python\'s own errors too', async () => {
    await run(['d = 0x0840', 'mem[addr("nowhere")] = 1']);
    await expect(page.locator('.scr-end')).toContainText('Stopped with an error on line 2: NameError: "nowhere" is not a name of the program or a scratchpad');
    await outTab(page, 'Last run');
    await expect(page.getByRole('button', { name: 'Line 2', exact: true })).toBeVisible();
    await run(['def half(n):', '    return 10 // n', 'print(half(5))', 'print(half(0))']);
    await expect(page.locator('.scr-end')).toContainText('Stopped with an error on line 2: ZeroDivisionError');
    await run(['for i in range(3)', '    print(i)']);
    await expect(page.locator('.scr-end')).toContainText(/Stopped with an error on line 1: SyntaxError/);
  });

  await test.step('the mounted disk is there as disk, with Python\'s loops; nothing of the worker to reach out with, and Python\'s library', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await run(['import js, json', 'print(disk.name + ": " + ",".join(f.name for f in disk.files))', 'print(len(disk.read("SPRITE")), hasattr(js, "fetch"), hasattr(js, "postMessage"), json.dumps([1, 2]))']);
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await expect(page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: /^Last run/ })).toHaveAttribute('aria-selected', 'true');
    await expect(printed).toHaveText(/^MIMIR DEMO: RASTER DEMO,SPRITE,NOTES\n\d+ False False \[1, 2\]$/);
  });

  await test.step('a name in capitals given one value is a setting: its field sets the line', async () => {
    const settings = page.getByRole('region', { name: 'Settings' });
    await write(['SOURCE = 0x0840      # where the bytes are', 'KEY = 0x00           # the key', 'for i in range(4):', '    mem[SOURCE + i] ^= KEY']);
    await outTab(page, 'Settings');
    await expect(settings.getByLabel('Setting KEY', { exact: true })).toHaveValue('0x00');
    await expect(settings.getByRole('row').filter({ hasText: 'KEY' }).last()).toContainText('the key');
    const f = settings.getByLabel('Setting KEY', { exact: true });
    await f.fill('0x5a');
    await f.press('Enter');
    await expect.poll(shown).toMatch(/KEY = 0x5a +# the key/);
    await page.getByRole('button', { name: /^Run/ }).first().click();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await expect(toast(page, /It changed 4 bytes of the program in 1 place/)).toBeVisible();
  });

  await test.step('the editor lists what a value has after its dot, in Python\'s loops too', async () => {
    const suggest = page.locator('.suggest-widget.visible');
    const rows = () => suggest.locator('.monaco-list-row .label-name');
    const type = async (lines: string[], typed: string) => {
      await write(lines.length ? [...lines, ''] : ['']);
      await page.keyboard.press('Control+End');
      await page.keyboard.type(typed);
    };
    await type([], 'disk.');
    await expect(rows()).toHaveText(['name', 'id', 'tracks', 'files', 'read', 'sector']);
    await type(['r = cpu.call(0x0810, a=1)'], 'print(r.');
    await expect(rows()).toHaveText(['a', 'x', 'y', 'p', 'c', 'z', 'n', 'brk']);
    await type(['for f in disk.files:'], '    print(f.');
    await expect(rows()).toHaveText(['name', 'type', 'blocks', 'track', 'sector']);
    await type([], 'mimir.');
    await expect(suggest).toContainText('hex');
    await page.keyboard.press('Escape');
  });

  await test.step('the templates have a tab for Python: a copy is a Python script with its settings in capitals, and decrypts into its scratchpad', async () => {
    const settings = page.getByRole('region', { name: 'Settings' });
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'Python' }).click();
    await expect(page.getByRole('list', { name: 'Python templates' }).getByRole('listitem')).toHaveCount(38);
    await page.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(page.getByRole('option', { name: 'xor_py' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Language')).toHaveText('Python');
    await outTab(page, 'Settings');
    await expect(settings.getByLabel('Setting KEY', { exact: true })).toHaveValue('0x77');
    for (const [name, value] of [['SOURCE', '0x0844'], ['LENGTH', '28'], ['KEY', '0x5a']]) {
      const f = settings.getByLabel(`Setting ${name}`, { exact: true });
      await f.fill(value);
      await f.press('Enter');
    }
    // (a click on a setting's name shows its line in the code)
    await settings.getByRole('button', { name: 'KEY', exact: true }).click();
    await expect.poll(shown).toMatch(/KEY = 0x5a +# the key byte/);
    await page.getByRole('button', { name: /^Run/ }).first().click();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await outTab(page, 'Last run');
    await expect(printed).toHaveText(/^\$0844-\$085f EOR \$5a -> \$[0-9a-f]{4}$/);
  });
});

test('scripts\' settings: the values at the top of the code are fields that set the code; Run with values runs the script once for each row of a table and saves what each run gives', async ({ workDir, app, page }) => {
  // the program of the suggestions test: 32 bytes at $0840 EORed with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const settings = page.getByRole('region', { name: 'Settings' });
  const dialog = page.getByRole('dialog', { name: 'Run "xor_key" with values' });
  const shown = async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ');
  const set = async (name: string, value: string) => { const f = settings.getByLabel(`Setting ${name}`, { exact: true }); await f.fill(value); await f.press('Enter'); };

  await test.step('a template\'s settings are a tab of fields, each with what its line says it is', async () => {
    await page.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(page.getByRole('option', { name: 'xor_key' })).toHaveAttribute('aria-selected', 'true');
    await outTab(page, 'Settings');
    await expect(settings.getByRole('row')).toHaveCount(4);
    await expect(settings.getByLabel('Setting key', { exact: true })).toHaveValue('$77');
    await expect(settings.getByRole('row').filter({ hasText: 'key' }).last()).toContainText('the key byte');
  });

  await test.step('a field sets its line in the code, and what is not one value is refused', async () => {
    await set('source', '$0840');
    await set('length', '$0020');
    await set('key', '$5a');
    // (a click on a setting's name shows its line in the code)
    await settings.getByRole('button', { name: 'key', exact: true }).click();
    await expect.poll(shown).toMatch(/\.var key     = \$5a        \/\/ the key byte/);
    await expect.poll(shown).toMatch(/\.var source  = \$0840 /);
    await set('key', '$5a + 1');
    await expect(toast(page, '"$5a + 1" is not a value for key: one number, name or string (write what is worked out in the code)')).toBeVisible();
    await expect(settings.getByLabel('Setting key', { exact: true })).toHaveValue('$5a');
    // with them the template decrypts the block into its scratchpad
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned');
    await outTab(page, 'Scratchpads');
    await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Text' }).click();
    await expect(page.locator('.scr-dump')).toContainText(TEXT);
  });

  await test.step('Run with values reads a table as it is typed and says what is wrong with it', async () => {
    await outTab(page, 'Settings');
    await settings.getByRole('button', { name: 'Run with values…' }).click();
    await expect(dialog).toBeVisible();
    const table = dialog.getByLabel('Table of values');
    await expect(table).toHaveValue('source, dest, length, key\n$0840, result, $0020, $5a\n');
    await expect(dialog).toContainText('1 run, each setting source, dest, length, key');
    await table.fill('key, speed\n$5a');
    await expect(dialog.getByRole('list', { name: 'What is wrong with the table' }).getByRole('listitem')).toHaveText(['Line 1: "speed" is no setting of the script (it has source, dest, length, key)', 'Line 2: 1 value, but the first line names 2 settings']);
    await expect(dialog.getByRole('button', { name: /^Run \d+ times?$/ })).toBeDisabled();
  });

  await test.step('each row is a run with its values: the right key gives the text, and the results are saved', async () => {
    await dialog.getByLabel('Table of values').fill('key\n$5a\n$00');
    await expect(dialog).toContainText('2 runs, each setting key');
    await dialog.getByRole('radio', { name: 'Save them to a folder…' }).check();
    const out = join(workDir, 'values-results');
    mkdirSync(out, { recursive: true });
    await stubDialogs(app, { open: [out] });
    await dialog.getByRole('button', { name: 'Run 2 times' }).click();
    await expect(toast(page, /^"xor_key" ran with 2 rows of values: 2 results saved to /)).toBeVisible({ timeout: 30_000 });
    expect(readdirSync(out).sort()).toEqual(['xor_key_01.prg', 'xor_key_02.prg']);
    const first = [...readFileSync(join(out, 'xor_key_01.prg'))].slice(2), second = [...readFileSync(join(out, 'xor_key_02.prg'))].slice(2);
    expect(String.fromCharCode(...first)).toBe(TEXT);
    expect(second).toEqual([...TEXT].map(c => c.charCodeAt(0) ^ 0x5a));
    // the code keeps its own key, and the table is kept with the script
    await expect(settings.getByLabel('Setting key', { exact: true })).toHaveValue('$5a');
    await settings.getByRole('button', { name: 'Run with values…' }).click();
    await expect(dialog.getByLabel('Table of values')).toHaveValue('key\n$5a\n$00');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });
});

test('the library of scripts is a folder of files: Save to library writes one, a file put there by hand shows, and a script whose routine a program has fits it and is offered', async ({ workDir, userData, app, page }) => {
  // the program of the suggestions test: xorit at $0818 EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  const folder = join(userData, 'library', 'Scripts');
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  const editor = page.locator('.scr-editor');
  const library = page.getByRole('list', { name: 'Library' });
  const open = async (again = false) => {
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    // (the second time the work on the first is asked about)
    if (again) await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await expect(toast(page, 'Loaded crypt-demo.prg at $0801').last()).toBeVisible();
    if (await overview.isVisible()) await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Scripts' }).click();
  };
  const run = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(lines.join('\n'));
    // (the script checks out first: a name the run before gave the program is known once the program's analysis is in
    // again, which takes longer under load; the Returned of the run before is still shown)
    await expect(page.locator('.scr-run')).toBeEnabled({ timeout: 15_000 });
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Returned');
  };
  await waitForListing(page);
  await open();

  await test.step('Save to library writes the script as a file: its code under a line that says the rest, with the names it needs', async () => {
    await page.getByRole('button', { name: 'New script' }).first().click();
    // the program's routine gets a name of the user's, and the script that calls it is saved
    await run(['        .name $0818, "unscramble"', '        rts']);
    await run(['        jsr unscramble', '        rts']);
    await page.getByRole('textbox', { name: 'Script name' }).fill('caller');
    await page.getByRole('textbox', { name: 'Script name' }).press('Enter');
    await page.getByRole('button', { name: /^Save to library/ }).click();
    await expect(toast(page, '"caller" saved in the library: every project can add it')).toBeVisible();
    await expect.poll(() => existsSync(join(folder, 'caller.asm'))).toBe(true);
    const text = readFileSync(join(folder, 'caller.asm'), 'utf8').split('\n');
    expect(text[0]).toBe('// mimir-script {"lang":"kickass","needs":["unscramble"]}');
    // (the editor indents what is put in after the first line)
    expect(text.slice(1).map(l => l.trim())).toEqual(['jsr unscramble', 'rts']);
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
  });

  await test.step('a file put in the folder by hand is a script of the library, and Remove takes its file away', async () => {
    writeFileSync(join(folder, 'by hand.js'), 'print("hello from a file");\n');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(library.getByRole('listitem')).toHaveText([/^by hand/, /^caller/]);
    await page.getByRole('button', { name: 'Add by hand to the project' }).click();
    await expect(page.getByLabel('Language')).toHaveText('JavaScript');
    await page.getByRole('button', { name: 'Remove by hand from the library' }).click();
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
    await expect.poll(() => existsSync(join(folder, 'by hand.js'))).toBe(false);
  });

  await test.step('in a program without the routine\'s name the script does not fit; once the routine has it, it fits and the overview offers it', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await open(true);
    await expect(library.getByRole('listitem')).toHaveText([/^caller/]);
    await expect(library.getByLabel('fits this program')).toHaveCount(0);
    await page.getByRole('button', { name: 'New script' }).first().click();
    await run(['        .name $0818, "unscramble"', '        rts']);
    await expect(library.getByLabel('fits this program')).toHaveCount(1);
    await page.locator('.titlebar').getByRole('button', { name: 'Analysis overview', exact: true }).click();
    const card = overview.getByRole('region', { name: 'Scripts that fit' });
    await expect(card).toContainText('caller');
    await expect(card).toContainText('unscramble');
    await card.getByRole('button', { name: 'Add the script caller' }).click();
    await expect(toast(page, /^"caller" added from the library: Ctrl\+Enter runs it on this program$/)).toBeVisible();
    await expect(page.getByRole('option', { name: 'caller' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    // added, it is no longer offered
    await expect(library.getByLabel('fits this program')).toHaveCount(0);
  });
});

test('more ways to start a script: a command of the palette, a key of its own, and a run by itself before Build & Run on the built program', async ({ workDir, app, page }) => {
  // the program of the suggestions test: the 32 bytes at $0840 are EORed with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const crypted = [...TEXT].map(c => c.charCodeAt(0) ^ 0x5a);
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...crypted];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  const init = page.getByRole('region', { name: 'Init' });
  // EOR over the block: run on the program it decrypts it, run on the built program it encrypts it again
  const XOR = ['        ldx #31', 'loop:   lda $0840,x', '        eor #$5a', '        sta $0840,x', '        dex', '        bpl loop', '        rts'];

  await test.step('the script decrypts the block into the program', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(XOR.join('\n'));
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /It changed 32 bytes of the program in 1 place/)).toBeVisible();
  });

  await test.step('Init gives it a key and says it runs before Build & Run', async () => {
    await outTab(page, 'Init');
    await init.getByLabel('Key that runs the script').selectOption('Alt+3');
    await init.getByRole('checkbox', { name: 'Before Build & Run, on the built program' }).check();
    await expect(init).toContainText('What it changes then is in the program the emulator gets, not in the project or the exported source.');
  });

  await test.step('it is a command of the palette with its key, and the key runs it from the listing', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('run the script');
    await expect(palette).toContainText('Run the script "script"');
    await expect(palette).toContainText('Alt+3');
    await page.keyboard.press('Escape');
    await listing(page).click();
    await page.keyboard.press('Alt+3');
    await expect(toast(page, /^script: Returned .* It changed 32 bytes of the program in 1 place/).last()).toBeVisible();
  });

  await test.step('Build & Run runs it on the built program: what the emulator gets has the block encrypted again, the project keeps it decrypted', async () => {
    // VICE itself is not started: a Windows program that ends at once stands in for it
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    test.skip(!existsSync(standIn), 'needs where.exe');
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    // (Build & Run runs in Mimir's C64 unless VICE is picked: VICE from the menu beside it, which runs it there)
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE /).last()).toBeVisible({ timeout: 120_000 });
    const log = await page.locator('.build-log').innerText();
    expect(log).toContain('> the script "script" ran on the built program: 32 bytes changed in 1 place');
    const dir = /is the built program with these changes, in (.+?); the project and its source are as they were/.exec(log);
    expect(dir, log.slice(-800)).toBeTruthy();
    const ran = [...readFileSync(join(dir![1], 'crypt-demo.prg'))];
    expect(ran.slice(0, 2)).toEqual([0x01, 0x08]);
    expect(ran.slice(2 + 0x0840 - 0x0801, 2 + 0x0840 - 0x0801 + 32)).toEqual(crypted);
    // the project still has the block as the script decrypted it: its change is in the program
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await outTab(page, 'In the program');
    await expect(page.getByRole('list', { name: 'Changed in the program' }).getByRole('listitem')).toHaveCount(1);
    await expect(page.locator('.scr-dump')).toContainText('48 45 4c 4c 4f');
  });
});

test('scripts that run after a load: one of the library with it is added to a program that is opened and run there once its analysis is in; one that needs a name the program does not have is left', async ({ workDir, userData, app, page }) => {
  // the program of the suggestions test, and two scripts of the library, written as files
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  const folder = join(userData, 'library', 'Scripts');
  mkdirSync(folder, { recursive: true });
  // it decrypts the block and says what it is
  writeFileSync(join(folder, 'unscramble.asm'), ['// mimir-script {"lang":"kickass","when":"load"}', '        ldx #31', 'loop:   lda $0840,x', '        eor #$5a', '        sta $0840,x', '        dex', '        bpl loop', '        rts',
    '        .mark $0840, $0860, "text"', '        .name $0840, "secret"', ''].join('\n'));
  // it needs a routine by a name this program does not have
  writeFileSync(join(folder, 'needs more.asm'), ['// mimir-script {"lang":"kickass","when":"load","needs":["a_routine_elsewhere"]}', '        jsr a_routine_elsewhere', '        rts', ''].join('\n'));
  await waitForListing(page);
  const library = page.getByRole('list', { name: 'Library' });
  const init = page.getByRole('region', { name: 'Init' });

  await test.step('the library has both, read from its folder', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(library.getByRole('listitem')).toHaveText([/^needs more/, /^unscramble/]);
    await page.getByRole('tab', { name: 'Listing' }).click();
  });

  await test.step('opening a program adds the one that fits and runs it: the block is decrypted, text and named', async () => {
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
    await expect(toast(page, 'After the load: "unscramble" runs (a copy from the library, added to the project). Ctrl+Z takes back what it does')).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, /^unscramble: Returned .* It changed 32 bytes of the program in 1 place: the listing and the source have them\. It marked up 2 things/)).toBeVisible({ timeout: 30_000 });
    const overview = page.getByRole('dialog', { name: 'Analysis overview' });
    if (await overview.isVisible()) await page.keyboard.press('Escape');
  });

  await test.step('the project has the copy, with After a file is loaded ticked; the one that needs more is not there', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(page.getByRole('listbox', { name: 'Scripts' }).getByRole('option')).toHaveText([/unscramble/]);
    await outTab(page, 'Init');
    await expect(init.getByRole('checkbox', { name: 'After a file is loaded' })).toBeChecked();
    await expect(init).toContainText('Save it to the library, and it runs on every program you open');
    // one or the other: before Build & Run takes its place
    await init.getByRole('checkbox', { name: 'Before Build & Run, on the built program' }).check();
    await expect(init.getByRole('checkbox', { name: 'After a file is loaded' })).not.toBeChecked();
    // (the listing has what the run did, once the analysis of it is in)
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(listing(page)).toContainText('lda secret,x', { timeout: 30_000 });
    await goTo(page, 'secret');
    await expect(listing(page)).toContainText(TEXT.slice(0, 16));
  });
});

test('the JavaScript templates have a tab of their own: one is added with its settings shown, set there and run on the program', async ({ workDir, app, page }) => {
  // the program of the suggestions test: the 32 bytes at $0840 are EORed with $5a; sta $d020 is at $0828
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const tabs = page.getByRole('tablist', { name: 'Templates in' });
  const settings = page.getByRole('region', { name: 'Settings' });
  const printed = page.getByLabel('What the run printed');
  const editor = page.locator('.scr-editor');
  const set = async (name: string, value: string) => { const f = settings.getByLabel(`Setting ${name}`, { exact: true }); await f.fill(value); await f.press('Enter'); };
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); await expect(page.locator('.scr-end')).toContainText('Ran to its end'); };

  await test.step('the templates have a tab for assembler and one for JavaScript', async () => {
    await expect(tabs.getByRole('tab', { name: 'Assembler' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('list', { name: 'Templates', exact: true }).getByRole('listitem')).toHaveCount(6);
    await tabs.getByRole('tab', { name: 'JavaScript' }).click();
    await expect(page.getByRole('list', { name: 'JavaScript templates' }).getByRole('listitem')).toHaveText([/^XOR key byte/, /^Find text/, /^Find bytes/, /^Name a jump table/, /^Unpack RLE/, /^Read the disk/, /^Call a routine/, /^Unpack with Sindri/, /^Run in a C64/, /^Pack with Brokkr/, /^List the loader's files/, /^Export with a header and a file list/, /^Pack and start/, /^List the music and make \.sid files/, /^Print the notes a tune plays/, /^List the library and add the music/, /^List the blocks and mark a table of records/, /^Print the snapshot and change it/, /^List the scripts and use one as a library/, /^Make a disk of the program/, /^Make a tape of the program/, /^Make a cartridge of the program/, /^Make a cartridge of a standard structure/, /^List the cartridge/, /^Check the Assembler project/, /^Step through code/, /^Profile code/, /^Debug in a whole C64/, /^Ask the debugger/, /^Snapshots: tries from the same moment/, /^Show a screen/, /^Hex dump on the screen/, /^Try XOR keys in a window/, /^Sprites in a window/, /^Find bytes, with dialogs/, /^Sine table, for a script block/, /^Records sorted, for a script block/, /^Code written out, for a script block/]);
  });

  await test.step('XOR key byte is added as JavaScript with its settings shown; set, it decrypts the block into its scratchpad', async () => {
    await page.getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
    await expect(toast(page, '"xor_js" added from the JavaScript templates: set its settings (the Settings tab) and press Ctrl+Enter')).toBeVisible();
    await expect(page.getByLabel('Language')).toHaveText('JavaScript');
    await expect(settings.getByRole('row')).toHaveCount(4);
    await set('source', '0x0840');
    await set('length', '32');
    await set('key', '0x5a');
    await runIt();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('$0840-$085f EOR $5a -> ' + (await printed.innerText()).split('-> ')[1]);
    await outTab(page, 'Scratchpads');
    await page.getByRole('group', { name: 'Show as' }).getByRole('button', { name: 'Text' }).click();
    await expect(page.locator('.scr-dump')).toContainText(TEXT);
  });

  await test.step('Find bytes finds sta $d020, and Call a routine comes in safe mode', async () => {
    await page.getByRole('button', { name: 'Add the template Find bytes to the project' }).click();
    await expect(page.getByRole('option', { name: 'find_bytes' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('$0828  8d 20 d0 \n1 place');
    await page.getByRole('button', { name: 'Add the template Call a routine to the project' }).click();
    await expect(toast(page, /^"call_many" added from the JavaScript templates: .* It is in safe mode/)).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Safe mode' })).toBeChecked();
  });

  await test.step('the tab shown is kept', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(tabs.getByRole('tab', { name: 'JavaScript' })).toHaveAttribute('aria-selected', 'true');
    await tabs.getByRole('tab', { name: 'Assembler' }).click();
    await expect(page.getByRole('list', { name: 'Templates', exact: true }).getByRole('listitem')).toHaveCount(6);
  });
});

test('a JavaScript script\'s editor lists what a value has after its dot: the disk, the CPU, what a call gives, one of the disk\'s files', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
  const editor = page.locator('.scr-editor');
  const suggest = page.locator('.suggest-widget.visible');
  /** the code replaced by `lines`, the cursor at its end, then `typed` typed there */
  const type = async (lines: string[], typed: string) => {
    await page.keyboard.press('Escape');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    if (lines.length) { await page.keyboard.insertText(lines.join('\n') + '\n'); await page.keyboard.press('Control+End'); }
    await page.keyboard.type(typed);
  };
  const rows = () => suggest.locator('.monaco-list-row .label-name');

  await test.step('disk. lists the disk\'s properties and methods, and what is typed narrows them', async () => {
    await type([], 'disk.');
    await expect(rows()).toHaveText(['name', 'id', 'tracks', 'files', 'read', 'sector']);
    await page.keyboard.type('se');
    await expect(rows()).toHaveText(['sector']);
    // Tab takes it, with its bracket
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ')).toContain('disk.sector(');
  });

  await test.step('cpu. and what a call gives back', async () => {
    await type([], 'cpu.');
    await expect(rows()).toHaveText(['call', 'limit']);
    await type(['const r = cpu.call(0x0810, { a: 1 });'], 'print(r.');
    await expect(rows()).toHaveText(['a', 'x', 'y', 'p', 'c', 'z', 'n', 'brk']);
  });

  await test.step('one of the disk\'s files in a loop, and the bytes of mem', async () => {
    await type(['for (const f of disk.files) {'], 'print(f.');
    await expect(rows()).toHaveText(['name', 'type', 'blocks', 'track', 'sector']);
    await type([], 'mem.');
    await expect(rows().first()).toHaveText('length');
    await expect(suggest).toContainText('subarray');
  });
});

test('a JavaScript script has Sindri: the unpacker and a disassembly from its code, the files it makes under Last run and into the project', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const made = page.getByRole('list', { name: 'Files the run made' });
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); await expect(page.locator('.scr-end')).toContainText('Ran to its end'); };

  await test.step('the template Unpack with Sindri runs Sindri on the program: the demo is not packed, and it says so', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Unpack with Sindri to the project' }).click();
    await expect(page.getByRole('option', { name: 'sindri_unpack' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    // Last run is shown by itself: the run printed
    await expect(printed).toContainText('Not unpacked.');
    await expect(made).toHaveCount(0);
  });

  await test.step('sindri. lists what Sindri has, and a script of one\'s own disassembles and makes files', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('sindri.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['unpack', 'c64', 'disassemble', 'basic', 'sys', 'prg', 'roms']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'print(sindri.basic().join("|") + " " + hex(sindri.sys()));',
      'print(sindri.disassemble(sindri.sys(), 1)[0]);',
      'const r = sindri.unpack();',
      'print(r.unpacked, r.layers.length);',
      'save("first bytes.prg", mem.subarray(0x0810, 0x0820), 0xc000);',
      'save("notes.txt", [72, 73]);',
    ].join('\n') + '\n');
    await runIt();
    await expect(printed).toContainText(/^10 SYS\s?2064 \$0810\n\$0810  /);
    await expect(printed).toContainText('false 1');
    await expect(made.getByRole('listitem')).toHaveText([/^first bytes\.prg16 bytes, loads at \$c000To the project…Save…$/, /^notes\.txt2 bytesSave…$/]);
    await expect(toast(page, /It made 2 files \(Scripts → Last run\): first bytes\.prg, …\./)).toBeVisible();
  });

  await test.step('a file it made goes into the project as a file at its address', async () => {
    await made.getByRole('button', { name: 'To the project…' }).click();
    await expect(page.locator('.ctx')).toContainText('first bytes.prg, 16 bytes, as a file that loads at $c000');
    await page.locator('.ctx').getByRole('menuitem', { name: 'Add it to this project' }).click();
    await expect(toast(page, 'first bytes.prg ($c000, 16 bytes, made by the script) added to the project')).toBeVisible();
  });
});

test('scripts: a C64 screen beside the code that JavaScript and assembler print on, with more columns and rows in extended mode', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const panel = page.getByRole('region', { name: 'C64 screen' });
  const text = page.getByLabel('Text on the C64 screen');
  const size = panel.getByLabel('Screen size');
  const button = page.getByRole('button', { name: 'C64 screen' });
  const runIt = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); await expect(page.locator('.scr-end')).not.toBeEmpty(); };
  const code = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(lines.join('\n') + '\n');
  };
  /** the size the screen says it has */
  const cells = async () => { const m = /^(\d+)×(\d+)$/.exec((await size.textContent()) ?? ''); return m ? [+m[1], +m[2]] : [0, 0]; };

  await test.step('the toolbar opens and closes it: 40×25, and how to print on it until something is', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(panel).toHaveCount(0);
    await button.click();
    await expect(panel).toBeVisible();
    await expect(size).toHaveText('40×25');
    await expect(panel).toContainText('Nothing printed yet');
    await panel.getByRole('button', { name: 'Close the C64 screen' }).click();
    await expect(panel).toHaveCount(0);
  });

  await test.step('a JavaScript run that prints on it opens it, with what it printed, in its colours', async () => {
    await code(['screen.border = "black";', 'screen.print("HELLO, SCREEN");', 'screen.color = "yellow";', 'screen.print("ROW", 2);']);
    await runIt();
    await expect(panel).toBeVisible();
    await expect(text).toContainText('HELLO, SCREEN\nROW 2');
    await expect(toast(page, /It printed on its C64 screen \(Scripts → C64 screen\)/)).toBeVisible();
  });

  await test.step('zoom: bigger than the panel it scrolls and Ctrl+wheel zooms; Show large shows it over the window until Esc or a click', async () => {
    const body = panel.locator('.c64s-body'), zoom = panel.getByLabel('Zoom');
    const width = (pic: Locator) => pic.evaluate((p: HTMLElement) => p.getBoundingClientRect().width);
    await expect(zoom).toHaveValue('0');
    const fit = await width(panel.locator('.c64s-pic'));
    await zoom.selectOption('4');
    await expect.poll(() => width(panel.locator('.c64s-pic'))).toBeGreaterThan(fit);
    await expect(body).toHaveClass(/\bpan\b/);
    expect(await body.evaluate((b: HTMLElement) => b.scrollWidth > b.clientWidth && b.scrollLeft > 0)).toBe(true);
    const box = (await body.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + 30);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 100);
    await page.keyboard.up('Control');
    await expect(zoom).toHaveValue('3');
    await zoom.selectOption('0');
    await expect.poll(() => width(panel.locator('.c64s-pic'))).toBeCloseTo(fit, 0);
    await expect(body).not.toHaveClass(/\bpan\b/);

    const large = page.getByRole('dialog', { name: 'The C64 screen, large' });
    await panel.getByRole('button', { name: 'Show the screen large' }).click();
    await expect(large).toBeVisible();
    expect(await width(large.locator('.c64s-pic'))).toBeGreaterThan(fit);
    await page.keyboard.press('Escape');
    await expect(large).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Show the screen large' })).toBeFocused();
    await body.dblclick();
    await expect(large).toBeVisible();
    await large.locator('.c64s-large-body').click();
    await expect(large).toHaveCount(0);
  });

  await test.step('extended mode gives it as many columns and rows as the panel has room for, and the next run gets them', async () => {
    await panel.getByRole('switch', { name: 'Extended mode' }).check();
    await panel.getByLabel('Pixel size').selectOption('1');
    await expect.poll(async () => (await cells())[0]).toBeGreaterThan(40);
    const [cols, rows] = await cells();
    expect(rows).toBeGreaterThanOrEqual(25);
    await code(['screen.print(screen.cols + "X" + screen.rows);']);
    await runIt();
    await expect(text).toContainText(`${cols}X${rows}`);
    // off again: 40×25
    await panel.getByRole('switch', { name: 'Extended mode' }).uncheck();
    await expect(size).toHaveText('40×25');
  });

  await test.step('assembler prints with CHROUT, as on a C64', async () => {
    await page.getByRole('button', { name: 'New script' }).first().click();
    await code(['start:  lda #$93', '        jsr $ffd2', '        lda #$48', '        jsr $ffd2', '        lda #$49', '        jsr $ffd2', '        rts']);
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await runIt();
    await expect(text).toHaveText(/^HI\n?/);
  });

  await test.step('the screen is in the memory, as on a C64: sta $0400 puts a character on it, sta $d800 colours it; mem[0x0400] in JavaScript', async () => {
    await code(['start:  ldx #4', 'loop:   lda word,x', '        sta $0400+40,x', '        lda #2', '        sta $d800+40,x', '        dex', '        bpl loop',
      '        lda $0400+40', '        sta $0400+81', '        rts', 'word:   .byte $13, $14, $01, $20, $24']);
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await runIt();
    await expect(text).toHaveText(/^\nSTA \$\n S\n?/);
    // nothing the run wrote there is said to be lost: it is on the screen
    await expect(page.locator('.scr-run-notes')).toHaveCount(0);
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await code(['mem[0x0400 + 40 * 2] = 0x0d; mem[0x0400 + 40 * 2 + 1] = 0x05; mem[0xd020] = 0;', 'screen.at(0, 0); screen.print("MEM", mem[0x0400 + 40 * 2]);']);
    await runIt();
    await expect(text).toHaveText(/^MEM 13\n\nME\n?/);
  });
});

test('scripts: full screen gives the script editor the whole window; the button, Alt+Enter, Esc outside the code and the palette leave it, and the window comes back as it was', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const shell = page.locator('.app');
  const editor = page.locator('.scr-editor');
  const scripts = page.locator('.scripts');
  const full = page.getByRole('button', { name: 'Full screen', exact: true });
  const leave = page.getByRole('button', { name: 'Leave full screen' });
  // what the rest of the window is: the title bar, the activity bar, the tab row, the bottom panel's tab row and the status bar
  const rest = [page.locator('.titlebar'), page.getByRole('navigation', { name: 'Views' }), page.getByRole('tab', { name: 'Listing' }), page.getByRole('region', { name: 'Panels' }), page.locator('.statusbar')];
  const restShown = async () => { for (const r of rest) await expect(r).toBeVisible(); };
  const restHidden = async () => { for (const r of rest) await expect(r).toBeHidden(); };
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  await restShown();
  // Monaco is loaded when the tab first opens: its box is measured once it is there
  await expect(editor.locator('.view-lines')).toBeVisible();
  const before = (await editor.boundingBox())!;

  await test.step('the toolbar\'s button: the script editor has the whole window, and the code gets the room', async () => {
    await expect(full).toHaveAttribute('aria-pressed', 'false');
    await full.click();
    await expect(shell).toHaveClass(/scripts-full/);
    await restHidden();
    const win = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    await expect.poll(async () => { const b = (await scripts.boundingBox())!; return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }).toEqual([0, 0, win.w, win.h]);
    await expect.poll(async () => (await editor.boundingBox())!.width).toBeGreaterThan(before.width + 40);
    await expect.poll(async () => (await editor.boundingBox())!.y).toBeLessThan(before.y - 30);
    // the code is still written and run there
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText('start:  lda #1\n        sta $c000\n        rts\n');
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).not.toBeEmpty();
    await expect(shell).toHaveClass(/scripts-full/);
  });

  await test.step('its button again: the window as it was', async () => {
    await expect(leave).toHaveAttribute('aria-pressed', 'true');
    await leave.click();
    await expect(shell).not.toHaveClass(/scripts-full/);
    await restShown();
    await expect.poll(async () => Math.round((await editor.boundingBox())!.width)).toBe(Math.round(before.width));
  });

  await test.step('Alt+Enter in the code goes there and back; Esc in the code stays, Esc outside it leaves', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Alt+Enter');
    await expect(shell).toHaveClass(/scripts-full/);
    await page.keyboard.press('Escape');
    await expect(shell).toHaveClass(/scripts-full/);
    await page.keyboard.press('Alt+Enter');
    await expect(shell).not.toHaveClass(/scripts-full/);
    await full.click();
    await expect(shell).toHaveClass(/scripts-full/);
    await page.keyboard.press('Escape');
    await expect(shell).not.toHaveClass(/scripts-full/);
    await restShown();
  });

  await test.step('another tab shows the window as it is, and the Scripts tab is full screen again; the palette leaves it', async () => {
    await full.click();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('show listing');
    await page.keyboard.press('Enter');
    await expect(shell).not.toHaveClass(/scripts-full/);
    await restShown();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(shell).toHaveClass(/scripts-full/);
    await page.keyboard.press('Control+Shift+p');
    await palette.getByRole('textbox').fill('full screen');
    await expect(palette).toContainText('Alt+Enter');
    await page.keyboard.press('Enter');
    await expect(shell).not.toHaveClass(/scripts-full/);
    await restShown();
  });
});

test('scripts: the scripting guide beside the code, with the API reference; Shift+F1 on a word goes to its place; search, contents and Back; an example becomes a script; the side view, the palette and Shift+F1 elsewhere open it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const guide = page.getByRole('complementary', { name: 'Scripting guide' });
  const body = guide.locator('.gd-body');
  const button = page.locator('.scr-guide-btn');
  const editor = page.locator('.scr-editor');
  /** whether the place with this id is at the top of the guide's page, where a jump puts it */
  const atTop = (id: string) => body.evaluate((b, id) => {
    const el = b.querySelector(`[id="${id}"]`); if (!el) return false;
    const t = (el.closest('tr') ?? el).getBoundingClientRect().top - b.getBoundingClientRect().top;
    return t >= -2 && t < 80;
  }, id);

  await test.step('the empty tab has the guide too: the guide and the API reference, its examples with Copy and New script', async () => {
    await expect(page.locator('.scripts-empty')).toBeVisible();
    await expect(guide).toHaveCount(0);
    await button.click();
    await expect(guide).toBeVisible();
    await expect(guide.getByRole('heading', { level: 1, name: 'Scripting Mimir' })).toBeVisible();
    await expect(guide.getByRole('heading', { level: 1, name: 'Script API reference' })).toHaveCount(1);
    await expect(guide.locator('.gd-code').first().getByRole('button', { name: 'New script' })).toBeVisible();
    await guide.getByRole('button', { name: 'Close the guide' }).click();
    await expect(guide).toHaveCount(0);
  });

  await test.step('the toolbar\'s Guide shows it beside the code and the output, the whole height of the tab', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(guide).toBeVisible();
    await expect(editor.locator('.view-lines')).toBeVisible();
    const g = (await guide.boundingBox())!, out = (await page.locator('#scr-out').boundingBox())!, code = (await editor.boundingBox())!;
    expect(g.x).toBeGreaterThan(code.x + code.width - 2);
    expect(g.y + g.height).toBeGreaterThanOrEqual(out.y + out.height - 2);
  });

  await test.step('Shift+F1 on a word of the code goes to its place: a member after a dot by what the value is, a name a script is given', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText('const d = disks.create("d64");\nd.add("A", mem.slice(0, 2));\n');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F1');
    // (the window's F1 is the command palette: not opened by Shift+F1)
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0);
    await expect.poll(() => atTop('api-t-diskImage-add')).toBe(true);
    await expect(guide.locator('tr.gd-flash')).toContainText('add("name", bytes');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+F1');
    await expect.poll(() => atTop('api-g-disks')).toBe(true);
  });

  await test.step('the search finds the guide\'s places and the API\'s, Enter goes to the first; Back goes back', async () => {
    const search = guide.getByRole('searchbox', { name: 'Search the scripting guide' });
    await search.fill('safe mode');
    const found = guide.getByRole('list', { name: 'Found in the scripting guide' });
    await expect(found.getByRole('listitem').first()).toContainText('Safe mode');
    await search.press('Enter');
    await expect(found).toHaveCount(0);
    await expect.poll(() => atTop('g-safe-mode')).toBe(true);
    await search.fill('blocksFor');
    await expect(found.getByRole('listitem').first()).toContainText('blocksFor');
    await found.getByRole('listitem').first().click();
    await expect.poll(() => atTop('api-t-disks-blocksFor')).toBe(true);
    await guide.getByRole('button', { name: 'Back' }).click();
    await expect.poll(() => atTop('g-safe-mode')).toBe(true);
    await search.fill('no such words in the guide');
    await expect(found).toContainText('Nothing in the guide or the API reference has');
    await search.press('Escape');
    await expect(found).toHaveCount(0);
    await search.press('Escape');
    await expect(search).toHaveValue('');
  });

  await test.step('the contents list the chapters of both, a chapter folds out its sections, and a link of the page goes to its place', async () => {
    await guide.getByRole('button', { name: 'Contents' }).click();
    const toc = guide.getByRole('navigation', { name: 'Contents of the scripting guide' });
    await expect(toc.getByRole('link', { name: 'Recipes', exact: true })).toBeVisible();
    await expect(toc.getByRole('link', { name: 'snapshot', exact: true })).toBeVisible();
    await toc.getByRole('button', { name: 'Unfold JavaScript scripts' }).click();
    await toc.getByRole('link', { name: 'Scripts as libraries', exact: true }).click();
    await expect(toc).toHaveCount(0);
    await expect.poll(() => atTop('g-script-libraries')).toBe(true);
    // a link to the reference from the guide's text
    await guide.locator('a[href="#g-run-on-files"]').first().click();
    await expect.poll(() => atTop('g-run-on-files')).toBe(true);
  });

  await test.step('an example becomes a script of the project, with its scratchpad; Copy copies it', async () => {
    const example = guide.locator('.gd-code').filter({ hasText: '// ---- settings: change these ----' }).first();
    await example.scrollIntoViewIfNeeded();
    await example.getByRole('button', { name: 'Copy' }).click();
    await expect(toast(page, 'Copied the example')).toBeVisible();
    await example.getByRole('button', { name: 'New script' }).click();
    await expect(toast(page, /"example" added from the scripting guide, with the scratchpad result/)).toBeVisible();
    await expect(page.getByRole('listbox', { name: 'Scripts' }).getByRole('option', { name: 'example' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor).toContainText('const source = "data";');
    await expect(page.getByRole('tab', { name: /^Scratchpads/ })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('the Scripts view, the palette and Shift+F1 outside the code open it in the Scripts tab', async () => {
    await guide.getByRole('button', { name: 'Close the guide' }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Scripts' }).click();
    await page.getByRole('region', { name: 'Scripts', exact: true }).getByRole('button', { name: 'Scripting guide' }).click();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(guide).toBeVisible();
    await guide.getByRole('button', { name: 'Close the guide' }).click();

    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('scripting guide');
    await expect(palette).toContainText('Shift+F1');
    await page.keyboard.press('Enter');
    await expect(guide).toBeVisible();
    await guide.getByRole('button', { name: 'Close the guide' }).click();

    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.locator('.listing').click();
    await page.keyboard.press('Shift+F1');
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(guide).toBeVisible();
  });
});

test('scripts: the scripting guide saved as a PDF where the user says: the guide and the API reference with their pages, bookmarks and links; from the guide and from the palette', async ({ page, app }, testInfo) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const guide = page.getByRole('complementary', { name: 'Scripting guide' });
  const save = guide.getByRole('button', { name: 'Save the guide as a PDF' });
  const printing = () => readdirSync(tmpdir()).filter(d => d.startsWith('mimir-print-'));
  const before = new Set(printing());
  /** a PDF's pages (its /Type /Page objects) */
  const pagesOf = (pdf: string) => (pdf.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

  await test.step('PDF in the guide\'s head asks where, and saves the guide and the reference there', async () => {
    const out = testInfo.outputPath('docs', 'My guide.pdf');
    mkdirSync(dirname(out), { recursive: true });
    await stubDialogs(app, { save: out });
    await page.locator('.scr-guide-btn').click();
    await expect(save).toHaveText('PDF');
    await save.click();
    const said = toast(page, /^Saved the scripting guide as a PDF, \d+ pages: .*My guide\.pdf$/);
    await expect(said).toBeVisible({ timeout: 60_000 });
    await expect(save).toHaveText('PDF');
    const o = (await dialogOptions(app)).at(-1);
    expect(o?.title).toBe('Save the scripting guide as a PDF');
    expect(o?.defaultPath).toMatch(/[\\/]Mimir Studio scripting guide\.pdf$/);
    const pdf = readFileSync(out).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    const pages = pagesOf(pdf);
    expect(pages).toBeGreaterThan(40);
    expect(await said.textContent()).toContain(`, ${pages} pages: `);
    // the headings are its bookmarks, and its links work inside it (the contents, the guide's links to the API)
    expect(pdf).toMatch(/\/Outlines\s+\d+ 0 R/);
    expect((pdf.match(/\/Subtype\s*\/Link/g) ?? []).length).toBeGreaterThan(200);
    // the page it was printed from has gone with its folder
    expect(printing().filter(d => !before.has(d))).toEqual([]);
  });

  await test.step('the palette saves it too', async () => {
    const out = testInfo.outputPath('docs', 'From the palette.pdf');
    await stubDialogs(app, { save: out });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('scripting guide as a PDF');
    await page.keyboard.press('Enter');
    await expect(toast(page, /^Saved the scripting guide as a PDF, \d+ pages: .*From the palette\.pdf$/)).toBeVisible({ timeout: 60_000 });
    expect(readFileSync(out).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});

test('scripts: the scripting guide in a larger view, a tab of its own in the editor with its contents beside it, at the place it was at; back beside the code; the palette opens it and its X goes back', async ({ page }) => {
  await waitForListing(page);
  const guide = page.getByRole('complementary', { name: 'Scripting guide' });
  const guideTab = page.getByRole('tab', { name: 'Scripting guide' });
  const body = guide.locator('.gd-body');
  const toc = guide.getByRole('navigation', { name: 'Contents of the scripting guide' });
  /** whether the place with this id is at the top of the guide's page */
  const atTop = (id: string) => body.evaluate((b, id) => {
    const el = b.querySelector(`[id="${id}"]`); if (!el) return false;
    const t = el.getBoundingClientRect().top - b.getBoundingClientRect().top;
    return t >= -2 && t < 80;
  }, id);
  const sideClosed = () => page.locator('.app').evaluate(e => e.classList.contains('side-closed'));

  await test.step('beside the code, the button over the guide opens it in its own tab at the same place, with the room of the editor', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.locator('.scr-guide-btn').click();
    const search = guide.getByRole('searchbox', { name: 'Search the scripting guide' });
    await search.fill('safe mode');
    await search.press('Enter');
    await expect.poll(() => atTop('g-safe-mode')).toBe(true);
    const narrow = (await guide.boundingBox())!.width;
    await expect(guideTab).toHaveCount(0);
    await guide.getByRole('button', { name: 'Open the guide in a larger view' }).click();
    await expect(guideTab).toHaveAttribute('aria-selected', 'true');
    await expect(guide).toHaveClass(/gd-wide/);
    await expect(page.locator('.scripts')).toHaveCount(0);
    await expect.poll(() => atTop('g-safe-mode')).toBe(true);
    // (the place it was at, not marked as a jump is, and no step for Back)
    await expect(guide.locator('.gd-flash')).toHaveCount(0);
    await expect(guide.getByRole('button', { name: 'Back' })).toBeDisabled();
    // the contents a column at its left, the rest of the window its: no side panel, no bottom panel
    await expect(toc).toBeVisible();
    expect(await sideClosed()).toBe(true);
    await expect(page.getByRole('region', { name: 'Panels' })).toHaveCount(0);
    expect((await guide.boundingBox())!.width).toBeGreaterThan(Math.max(1100, narrow * 1.6));
  });

  await test.step('its contents stay while it goes to a chapter; Back goes back', async () => {
    await toc.getByRole('link', { name: 'Recipes', exact: true }).click();
    await expect.poll(() => atTop('g-cookbook')).toBe(true);
    await expect(toc).toBeVisible();
    await guide.getByRole('button', { name: 'Back' }).click();
    await expect.poll(() => atTop('g-safe-mode')).toBe(true);
    await toc.getByRole('link', { name: 'Recipes', exact: true }).click();
    await expect.poll(() => atTop('g-cookbook')).toBe(true);
    // Contents folds the column away and back
    await guide.getByRole('button', { name: 'Contents' }).click();
    await expect(toc).toHaveCount(0);
    await guide.getByRole('button', { name: 'Contents' }).click();
    await expect(toc).toBeVisible();
  });

  await test.step('Show the guide beside the code puts it back in the Scripts tab at the place it is at, and its tab goes', async () => {
    await guide.getByRole('button', { name: 'Show the guide beside the code' }).click();
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
    await expect(guideTab).toHaveCount(0);
    await expect(guide).not.toHaveClass(/gd-wide/);
    await expect.poll(() => atTop('g-cookbook')).toBe(true);
    await guide.getByRole('button', { name: 'Close the guide' }).click();
  });

  await test.step('the palette opens it in its tab from anywhere; its X closes the tab and goes back, with the side panel as it was', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    const before = await sideClosed();
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('scripting guide in a tab');
    await page.keyboard.press('Enter');
    await expect(guideTab).toHaveAttribute('aria-selected', 'true');
    await expect(guide).toHaveClass(/gd-wide/);
    await expect.poll(() => atTop('scripting-mimir')).toBe(true);
    // Shift+F1 outside the code leaves it in its tab
    await body.click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('Shift+F1');
    await expect(guideTab).toHaveAttribute('aria-selected', 'true');
    await guide.getByRole('button', { name: 'Close the guide' }).click();
    await expect(guideTab).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    expect(await sideClosed()).toBe(before);
  });
});

test('a JavaScript script has Brokkr: the template packs the program, checks it with Sindri and makes the packed file; brokkr. lists what it has', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const made = page.getByRole('list', { name: 'Files the run made' });

  await test.step('Pack with Brokkr prints each format, the check, and makes packed.prg', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Pack with Brokkr to the project' }).click();
    await expect(page.getByRole('option', { name: 'brokkr_pack' })).toHaveAttribute('aria-selected', 'true');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-end')).toContainText('Ran to its end', { timeout: 30_000 });
    await expect(printed).toContainText(/exomizer +\d+ bytes/);
    await expect(printed).toContainText(/brokkr +\d+ bytes/);
    await expect(printed).toContainText(/fast +\d+ bytes/);
    await expect(printed).toContainText('Checked: Sindri unpacks it to the program, byte for byte');
    await expect(made.getByRole('listitem')).toHaveText([/^packed\.prg\d+ bytes, loads at \$0801To the project…Save…$/]);
  });

  await test.step('brokkr. lists what Brokkr has', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('brokkr.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['pack', 'crunch', 'decrunch', 'mem', 'decruncher', 'formats']);
  });
});

test('a JavaScript script has the loader of the mounted disk: its groups and files listed, a file found, loaded into memory and made a file, its script', async ({ app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const made = page.getByRole('list', { name: 'Files the run made' });
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('with no disk the template says there is no loader', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template List the loader\'s files to the project' }).click();
    await expect(page.getByRole('option', { name: 'loader_files' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('The mounted disk or tape has no loader Mimir knows');
  });

  await test.step('on a Sparkle disk it lists the bundles and their files as the Sparkle script tab does', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/sparkle-demo.d64')] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, /^Mounted sparkle-demo\.d64: /)).toBeVisible();
    await page.getByRole('tab', { name: 'Scripts', exact: true }).click();
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    const text = (await printed.innerText()).split('\n');
    expect(text[0]).toBe('Sparkle on sparkle-demo.d64: 3 groups, 4 files');
    expect(text.filter(l => !l.startsWith('  ')).slice(1)).toEqual(['bundle00  (bundle $00 of sparkle-demo.d64)', 'bundle01  (bundle $01 of sparkle-demo.d64)', 'bundle02  (bundle $02 of sparkle-demo.d64)']);
    expect(text.filter(l => l.startsWith('  ')).map(l => l.trim().split(/\s+/).slice(0, 2).join(' '))).toEqual(['bundle00_0801.prg $0801-$37ff', 'bundle01_3000.prg $3000-$34af', 'bundle01_d000.prg $d000-$d1f3', 'bundle02_0400.prg $0400-$0427']);
  });

  await test.step('a script of one\'s own finds a file, loads it into memory, makes a file of it and reads the loader script; loader. lists what it has', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('loader.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['name', 'disk', 'files', 'groups', 'find', 'group', 'load', 'at', 'script', 'lines']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const f = loader.find("bundle02_0400");',
      'const r = loader.load(f);',
      'print(f.name, f.group, hex(r.start), hex(r.end), mem[0x0400] === f.bytes[0], loader.at(0xd000)[0].name);',
      'print(loader.lines[0]);',
      'save(f.name, f.bytes, f.start);',
    ].join('\n') + '\n');
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await expect(printed).toHaveText('bundle02_0400.prg bundle02 $0400 $0428 true bundle01_d000.prg\n# Sparkle loader script, rebuilt by Mimir Studio from sparkle-demo.d64 (Sparkle): 3 bundles, 4 files.');
    await expect(made.getByRole('listitem')).toHaveText([/^bundle02_0400\.prg40 bytes, loads at \$0400To the project…Save…$/]);
  });
});

test('a JavaScript script writes the export: its files read and changed, a file of its own added, written when the run has ended; safe mode only says', async ({ workDir, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const out = join(workDir, 'scripted-export');

  await test.step('the template in safe mode says what it would export and writes nothing', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Export with a header and a file list to the project' }).click();
    await expect(page.getByRole('option', { name: 'export_own' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await expect(printed).toContainText('raster-demo (kickass): ');
    await expect(printed).toContainText('Changed: raster-demo.asm');
    await expect(printed).toContainText('Added: FILES.txt');
    await expect(page.getByRole('list', { name: 'What the run would export' }).getByRole('listitem')).toHaveText([
      'The export, to the project\'s folder (a folder is asked for when there is none)', '1 file added: FILES.txt', '1 file changed: raster-demo.asm']);
    expect(existsSync(out)).toBe(false);
  });

  await test.step('out of safe mode the export is verified and written, with the script\'s line in the source and its list', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await stubDialogs(app, { open: [out] });
    await runIt();
    await expect(toast(page, new RegExp('^"export_own" exported to .*scripted-export \\(\\d+ files, 2 of them the script\'s\\)$'))).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole('list', { name: 'What the run exported' }).getByRole('listitem')).toHaveCount(3);
    const source = readFileSync(join(out, 'raster-demo.asm'), 'utf8');
    expect(source.split('\n')[0]).toBe('// Exported by a script');
    const list = readFileSync(join(out, 'FILES.txt'), 'utf8').split('\n').map(l => l.split(/\s+/)[0]);
    expect(list).toContain('raster-demo.asm');
    expect(list).toContain('build.bat');
    // what Export always writes is there too: the verified PRG, the original
    expect(existsSync(join(out, 'out', 'raster-demo.prg'))).toBe(true);
    expect(existsSync(join(out, 'original', 'raster-demo.prg'))).toBe(true);
  });

  await test.step('a script of one\'s own leaves a file out, adds bytes and renames; exporter. lists what it has', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('exporter.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').first()).toHaveText('files');
    await expect(page.locator('.suggest-widget.visible')).toContainText('write');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'exporter.remove("README.md");',
      'exporter.add("data/start.bin", mem.subarray(0x0810, 0x0818));',
      'exporter.rename("build.sh", "make.sh");',
      'print(exporter.replace("build.bat", /raster-demo/g, "raster-demo"), exporter.has("build.sh"), exporter.folder.endsWith("scripted-export"));',
      'exporter.write();',
    ].join('\n') + '\n');
    const other = join(workDir, 'scripted-export-2');
    await stubDialogs(app, { open: [other] });
    await runIt();
    await expect(toast(page, /exported to .*scripted-export-2 \(\d+ files, 2 of them the script's, 2 left out\)$/)).toBeVisible({ timeout: 90_000 });
    await expect(printed).toHaveText(/^\d+ false true$/);
    expect(existsSync(join(other, 'README.md'))).toBe(false);
    expect(existsSync(join(other, 'build.sh'))).toBe(false);
    expect(existsSync(join(other, 'make.sh'))).toBe(true);
    expect([...readFileSync(join(other, 'data', 'start.bin'))]).toHaveLength(8);
  });
});

test('a JavaScript script has the SID music: the program\'s tunes listed and made .sid files, a player run frame by frame, and a tune played when the run has ended; safe mode only says', async ({ page }) => {
  // VICE itself is not started: a Windows program that ends at once stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('the template lists the program\'s music and makes a .sid file of it', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template List the music and make .sid files to the project' }).click();
    await expect(page.getByRole('option', { name: 'sid_files' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end', { timeout: 30_000 });
    await expect(printed).toHaveText(/^0: music_1800 {2}\$1800-\$19cc {2}init \$1800 {2}play \$1803 {2}\d+ notes in 5 s$/);
    await expect(page.getByRole('list', { name: 'Files the run made' }).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('list', { name: 'Files the run made' })).toContainText('music_1800.sid');
  });

  await test.step('the notes template prints what the player leaves in the SID, frame by frame', async () => {
    await page.getByRole('button', { name: 'Add the template Print the notes a tune plays to the project' }).click();
    await expect(page.getByRole('option', { name: 'sid_notes' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('frame  voice 1', { timeout: 30_000 });
    await expect(printed).toContainText(/100 frames: \d+ notes started, \d+ SID registers written, play takes \d+ cycles at most/);
  });

  await test.step('a script of one\'s own: sid. lists what it has; in safe mode a tune to play is only said, out of it VICE plays it', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('sid.');
    // (the list draws the rows that fit: the first twelve of its fourteen are looked at)
    await expect.poll(async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allTextContents()).slice(0, 12))
      .toEqual(['tunes', 'tune', 'at', 'parse', 'make', 'load', 'run', 'player', 'play', 'note', 'voices', 'noteTables']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const t = sid.at(0x1800);',
      'const f = sid.parse(t.sid({ author: "Mimir" }));',
      'print(t.name, hex(t.init), hex(t.play), f.author, f.size === t.size, t.run({ frames: 50 }).plays, sid.musicPlayer, hex(t.player().prg[0] | t.player().prg[1] << 8));',
      'sid.play(t, { song: 1 });',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('music_1800 $1800 $1803 Mimir true true VICE $0801', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would play' }).getByRole('listitem')).toHaveText(['music_1800 played in VICE: init $1800 with song $01, then play $1803 each frame']);
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /VICE plays music_1800: init \$1800 with song \$01, then play \$1803 each frame/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('list', { name: 'What the run played' }).getByRole('listitem')).toHaveCount(1);
  });
});

test('a JavaScript script has the library: its items listed, and the program\'s music and sprites of its own added when the run has ended; safe mode only says; the same bytes are not added twice', async ({ userData, page }) => {
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const sids = join(userData, 'library', 'SIDs'), sprites = join(userData, 'library', 'Sprites');
  const filesIn = (dir: string, ext: string) => (existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith(ext)) : []);

  await test.step('the template lists an empty library', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template List the library and add the music to the project' }).click();
    await expect(page.getByRole('option', { name: 'library_items' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toHaveText(/library: 0 items$/, { timeout: 30_000 });
  });

  await test.step('a script of one\'s own: library. lists what it has; in safe mode what it would add is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('library.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['items', 'sids', 'sprites', 'chars', 'bitmaps', 'find', 'search', 'same', 'add', 'folder', 'requests']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const t = sid.tune, file = t.sid();',
      'const block = new Uint8Array(64).fill(0xff);',
      'print(library.items.length, library.sids.length, library.same("sid", file) ? "there" : "new", library.same("sprites", block) ? "there" : "new");',
      'const has = library.find("block");',
      'if (has) print(has.kind, has.count, has.sprite(0)[0], has.from.text, has.put(0xc000).end);',
      'library.add("sid", file, { name: t.name });',
      'library.add("sprites", block, { name: "block", from: "a script" });',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('0 0 new new', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would add to the library' }).getByRole('listitem')).toHaveText([/^music_1800 \(SID, \d+ bytes\)$/, 'block (sprites, 1 sprite)']);
    expect(filesIn(sids, '.sid')).toEqual([]);
  });

  await test.step('out of safe mode both are written to the library\'s folders', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /added to the library: SIDs\\.*music_1800.*\.sid, Sprites\\.*block\.spr/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run added to the library' }).getByRole('listitem')).toHaveCount(2);
    expect(filesIn(sids, '.sid')).toHaveLength(1);
    expect(filesIn(sprites, '.spr')).toHaveLength(1);
    expect(readFileSync(join(sprites, filesIn(sprites, '.spr')[0]))).toHaveLength(64);
  });

  await test.step('run again, the script reads what it added, and the same bytes are not added twice', async () => {
    await runIt();
    await expect(printed).toHaveText(/^2 1 there there\s*sprites 1 255 a script 49216$/, { timeout: 30_000 });
    await expect(toast(page, /the library has 2 of them already/)).toBeVisible({ timeout: 30_000 });
    expect(filesIn(sids, '.sid')).toHaveLength(1);
    expect(filesIn(sprites, '.spr')).toHaveLength(1);
  });
});

test('a JavaScript script has the blocks: a table of records marked as a struct is a line a field in the listing, named and commented; safe mode only says; F7 verifies', async ({ app, page, workDir }) => {
  // a routine, and from $0840 two records: x, y and a name of four characters
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xad, 0x40, 0x08, 0x8d, 0x20, 0xd0, 0x60];
  const table = [0x10, 20, ...[...'SHIP'].map(c => c.charCodeAt(0)), 0x30, 40, ...[...'BOSS'].map(c => c.charCodeAt(0))];
  const file = join(workDir, 'records.prg');
  writeFileSync(file, Uint8Array.from([0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...table]));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded records.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('blocks. lists what it has, and a struct what it has', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('blocks.');
    await expect.poll(async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allTextContents()).slice(0, 8))
      .toEqual(['all', 'count', 'at', 'in', 'of', 'find', 'mark', 'struct']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText('const rec = blocks.struct("enemy", ["x: byte"]);\nrec.');
    await expect.poll(async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allTextContents()).slice(0, 5))
      .toEqual(['name', 'size', 'fields', 'text', 'read']);
    await page.keyboard.press('Escape');
  });

  await test.step('in safe mode a run reads the records and says what it would mark', async () => {
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const rec = blocks.struct("enemy", ["x: byte", "y: byte dec", "name: text[4]"]);',
      'print(blocks.count > 1, blocks.at(0x0840).as, rec.size, rec.records(0x0840, 2).map(r => r.name + " " + r.y).join(", "));',
      'rec.markRecords(0x0840, 2, { label: "enemies", comment: "two enemies" });',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText(/^true \w+ 6 SHIP 20, BOSS 40$/, { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would mark up' }).getByRole('listitem')).toHaveText([
      '$0840-$084b marked as the struct enemy (x: byte, y: byte dec, name: text[4]): 2 records of 6 bytes', '$0840 named enemies', 'the block at $0840 commented: two enemies']);
  });

  await test.step('out of safe mode the block is a struct in the listing, and the next run reads it as one', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /It marked up 3 things \(\$0840-\$084b marked as the struct enemy/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    // (by its address: the label is there once the analysis has run again)
    await goTo(page, '$0840');
    const l = listing(page);
    await expect(l).toContainText('Struct enemy (6 bytes a record) · enemies · $0840-$084b (12 bytes)');
    await expect(l).toContainText('two enemies');
    await expect(l).toContainText('[0] x');
    await expect(l).toContainText('"SHIP"');
    await expect(l).toContainText('[1] x');
    await expect(l).toContainText('"BOSS"');
    await expect(page.getByLabel('The struct\'s fields')).toHaveText('enemy: x: byte, y: byte dec, name: text[4] · 2 × 6 bytes');
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText('const b = blocks.find("enemies");\nprint(b.as, b.custom, b.comment, b.records.length, b.records[1].name, blocks.of("struct").length);\n');
    await runIt();
    await expect(printed).toHaveText('struct enemy two enemies 2 BOSS 1', { timeout: 30_000 });
  });

  await test.step('F7: the source with the struct assembles to the same bytes', async () => {
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
    await expect(page.locator('.bottom .build')).not.toContainText('FAILED');
  });
});

test('a JavaScript script has the snapshot: the C64, the VIC-II and the drive as VICE saved them, and the project keeps the snapshot as the script changed it; safe mode only says', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, /Loaded raster-demo\.prg at \$0200 from a VICE 3\.10 snapshot/)).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  const start = await openSection(page, 'Program start');
  await expect(start).toContainText('VICE restarts the snapshot as it was taken (PC $08c7, $01 = $37)');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('the template prints the machine as it was saved', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Print the snapshot and change it to the project' }).click();
    await expect(page.getByRole('option', { name: 'snapshot_state' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('raster-demo.vsf: C64SC, VICE 3.10, 26 modules', { timeout: 30_000 });
    await expect(printed).toContainText(/CPU {4}pc \$08c7/);
    await expect(printed).toContainText('Memory $01 = $37 (configuration 7), IRQ $08b7');
    await expect(printed).toContainText('Drive  1541-II, head on track 18.5, motor off, LED off');
  });

  await test.step('a script of one\'s own: snapshot. lists what it has; in safe mode what it would change is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('snapshot.');
    await expect.poll(async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allTextContents()).slice(0, 8))
      .toEqual(['name', 'machine', 'vice', 'format', 'size', 'cpu', 'port', 'ram']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'print(hex(snapshot.cpu.pc), snapshot.vic.mode, snapshot.drive.model, snapshot.drive.ram.length);',
      'snapshot.cpu.pc = 0x0810;',
      'snapshot.vic.border = (snapshot.vic.border + 1) & 15;',
      'snapshot.write();',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('$08c7 text 1541-II 2048', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would change in the snapshot' }).getByRole('listitem')).toHaveText(['MAINCPU: 1 byte changed (the CPU, now at $0810)', 'VIC-II: 1 byte changed']);
  });

  await test.step('out of safe mode the project keeps the changed snapshot: the next run reads it, and Ctrl+Z takes it back', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /It changed the snapshot \(MAINCPU: 1 byte changed \(the CPU, now at \$0810\), …\): Build & Run restarts it so\./)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run changed in the snapshot' }).getByRole('listitem')).toHaveCount(2);
    await runIt();
    await expect(printed).toHaveText('$0810 text 1541-II 2048', { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(start).toContainText('PC $0810');
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(start).toContainText('PC $08c7');
  });
});

test('a JavaScript script has the scripts: it makes a script of helpers, uses it as a library, changes it and has another script run after it; safe mode only says', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const scripts = page.getByRole('listbox', { name: 'Scripts' });

  await test.step('scripts. lists what it has; in safe mode what it would add is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('scripts.');
    await expect.poll(async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allTextContents()).slice(0, 8))
      .toEqual(['all', 'names', 'self', 'find', 'library', 'templates', 'call', 'use']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'print(scripts.all.length, scripts.self.code, scripts.templates.length > 20);',
      'const lib = scripts.find("helpers");',
      'if (!lib) scripts.add("helpers", "const factor = 2;   // what a number is multiplied by\\nprint(\\"helpers, factor \\" + factor);\\nreturn { times: n => n * factor };");',
      'else {',
      '  print(lib.call().times(21), scripts.call("helpers", { factor: 10 }).times(21), lib.setting("factor"));',
      '  if (lib.setting("factor") === "2") { scripts.edit("helpers", { settings: { factor: 3 } }); scripts.run("helpers"); }',
      '}',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('1 js true', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would do with the scripts' }).getByRole('listitem')).toHaveText(['helpers added (JavaScript, 3 lines)']);
    await expect(scripts.getByRole('option')).toHaveCount(1);
  });

  await test.step('out of safe mode the script is added to the project', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /Scripts: helpers added \(JavaScript, 3 lines\)\./)).toBeVisible({ timeout: 30_000 });
    await expect(scripts.getByRole('option')).toHaveCount(2);
    await expect(scripts.getByRole('option', { name: 'helpers' })).toBeVisible();
  });

  await test.step('run again, it uses the helpers as a library, changes a setting of theirs and has them run after it', async () => {
    await runIt();
    await expect(printed).toHaveText(/^2 js true\s*helpers, factor 2\s*helpers, factor 10\s*42 210 2$/, { timeout: 30_000 });
    await expect(toast(page, /Scripts: helpers changed: its code \(3 lines\); helpers run\./)).toBeVisible({ timeout: 30_000 });
    // the helpers ran after it, with the setting as changed
    await scripts.getByRole('option', { name: 'helpers' }).click();
    await expect(printed).toHaveText('helpers, factor 3', { timeout: 30_000 });
    await expect(editor).toContainText('const factor = 3;');
  });
});

test('a JavaScript script has disks: it makes a D64 and a D81 with files on them, saves them as files and mounts one; a D81 is kept for scripts; safe mode only says', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const made = page.getByRole('list', { name: 'Files the run made' }).getByRole('listitem');
  const setCode = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(lines.join('\n') + '\n');
  };

  await test.step('the template makes a D64 of the program, lists it and makes it a file', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Make a disk of the program to the project' }).click();
    await expect(page.getByRole('option', { name: 'disk_make' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('0 "MIMIR           " 01 2A', { timeout: 30_000 });
    await expect(printed).toContainText(/"PROGRAM" {10}PRG/);
    await expect(printed).toContainText('Saved as mimir.d64, 174848 bytes');
    await expect(made).toHaveText([/^mimir\.d64\s*174848 bytes/]);
  });

  await test.step('a script of one\'s own: disks. lists what it has; in safe mode what it would mount is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('disks.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['create', 'open', 'mounted', 'kinds', 'blocksFor']);
    await page.keyboard.press('Escape');
    await setCode([
      'const d = disks.create("d64", { name: "release", id: "r1" });',
      'd.add("game", mem.subarray(files[0].start, files[0].end), { load: files[0].start });',
      'd.add("note", [72, 69, 76, 76, 79], { type: "seq" });',
      'const big = disks.create("d81", { name: "collection" });',
      'big.add("game", d.read("game")); big.add("note", d.read("note"), { type: "seq" }); big.rename("note", "readme");',
      'print(disks.mounted, d.free, big.free, big.files.map(f => f.name + ":" + f.type).join(), JSON.stringify(big.validate()));',
      'd.save(); big.save();',
      'd.mount();',
    ]);
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText(/^null \d+ \d+ GAME:prg,README:seq \[\]$/, { timeout: 30_000 });
    await expect(made).toHaveText([/^release\.d64\s*174848 bytes/, /^collection\.d81\s*819200 bytes/]);
    await expect(page.getByRole('list', { name: 'What the run would mount' }).getByRole('listitem')).toHaveText([/^release\.d64 mounted \(a D64, 2 files, \d+ blocks free\)$/]);
  });

  await test.step('out of safe mode the D64 is mounted: the Explorer has it, and the next run works on a copy of it', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /Mounted release\.d64: "RELEASE", 2 files/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run mounted' }).getByRole('listitem')).toHaveCount(1);
    await setCode([
      'const m = disks.mounted;',
      'm.remove("note"); m.add("extra", [1, 2, 3]);',
      'print(m.kind, m.name, m.files.map(f => f.name).join(), disk.files.map(f => f.name).join(), disks.mounted.files.length);',
      'const big = disks.create("d81", { name: "for scripts" });', 'big.add("one", m.read("extra"));', 'big.mount("big");',
    ]);
    await runIt();
    await expect(printed).toHaveText('d64 RELEASE GAME,EXTRA GAME,NOTE 2', { timeout: 30_000 });
    // a D81 is kept for scripts: the D64 stays mounted
    await expect(toast(page, /big\.d81: "FOR SCRIPTS", a D81 with 1 file, kept for scripts: disks\.mounted in a JavaScript or Python script is this disk \(release\.d64 stays mounted\)/)).toBeVisible({ timeout: 30_000 });
    await setCode(['const m = disks.mounted;', 'print(m.kind, m.name, m.read("one").join(), disk.name);']);
    await runIt();
    await expect(printed).toHaveText('d81 FOR SCRIPTS 1,2,3 RELEASE', { timeout: 30_000 });
  });
});

test('a JavaScript script has tapes: it makes a TAP and a T64 with files on them, makes one the other, saves them as files and puts one in the datasette; safe mode only says', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const made = page.getByRole('list', { name: 'Files the run made' }).getByRole('listitem');
  const setCode = async (lines: string[]) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(lines.join('\n') + '\n');
  };

  await test.step('the template makes a TAP of the program, lists it and makes it a file', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Make a tape of the program to the project' }).click();
    await expect(page.getByRole('option', { name: 'tape_make' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText(/0 {2}"PROGRAM" {10}PRG {3}\$0801-/, { timeout: 30_000 });
    await expect(printed).toContainText(/Saved as mimir\.tap, \d+ bytes, [\d.]+ seconds of tape/);
    await expect(made).toHaveText([/^mimir\.tap\s*\d+ bytes/]);
  });

  await test.step('a script of one\'s own: tapes. lists what it has; in safe mode what it would insert is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('tapes.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['create', 'open', 'mounted', 'kinds']);
    await page.keyboard.press('Escape');
    await setCode([
      'const t = tapes.create("tap", { name: "side a" });',
      't.add("boot", [0x60], { load: 0x0810 });',
      't.add("level", new Uint8Array(50).fill(7), { load: 0x4000 });',
      't.pause(1);',
      'const a = t.toT64("archive");',
      'a.rename("level", "level one");',
      'print(tapes.mounted, t.files.map(f => f.name + ":" + f.errors.length).join(), a.kind, a.files.map(f => f.name).join(), a.toTap().files.length);',
      't.save(); a.save();',
      't.insert();',
    ]);
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('null BOOT:0,LEVEL:0 t64 BOOT,LEVEL ONE 2', { timeout: 30_000 });
    await expect(made).toHaveText([/^side a\.tap\s*\d+ bytes/, /^side a\.t64\s*\d+ bytes/]);
    await expect(page.getByRole('list', { name: 'What the run would put in the datasette' }).getByRole('listitem')).toHaveText(['side a.tap put in the datasette (a TAP, 2 files)']);
  });

  await test.step('out of safe mode the TAP is in the datasette, and the next run works on a copy of it', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /Inserted side a\.tap \(\d+ s\): 2 files/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run put in the datasette' }).getByRole('listitem')).toHaveCount(1);
    await setCode([
      'const m = tapes.mounted;',
      'm.remove("boot"); m.add("extra", [1, 2, 3], { load: 0x2000 });',
      'print(m.kind, m.files.map(f => f.name).join(), tapes.mounted.files.map(f => f.name).join());',
      'm.toT64("from the tape").insert("made");',
    ]);
    await runIt();
    await expect(printed).toHaveText('tap LEVEL,EXTRA BOOT,LEVEL', { timeout: 30_000 });
    await expect(toast(page, /Inserted made\.t64 \(a T64, "FROM THE TAPE"\): 2 files/)).toBeVisible({ timeout: 30_000 });
    await setCode(['const m = tapes.mounted;', 'print(m.kind, m.name, m.files.map(f => f.name + "@" + hex(f.load)).join());']);
    await runIt();
    await expect(printed).toHaveText('t64 FROM THE TAPE LEVEL@$4000,EXTRA@$2000', { timeout: 30_000 });
  });
});

test('a JavaScript script has cartridges: a template makes one that starts the program, a script makes one of a standard structure, sets its start, adds a chip and saves it; safe mode only says what it would start', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();
  const made = page.getByRole('list', { name: 'Files the run made' }).getByRole('listitem');

  await test.step('the template makes a Magic Desk cartridge of the program, lists its chips and makes it a file', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Make a cartridge of the program to the project' }).click();
    await expect(page.getByRole('option', { name: 'cart_program' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('"MIMIR"  Magic Desk (Domark, HES Australia) (type 19), 8K mode (EXROM 0, GAME 1), 4 chips, 32 KB', { timeout: 30_000 });
    await expect(printed).toContainText(/The program: \$0801-\$[0-9a-f]{4}, \d+ bytes, started with RUN/);
    await expect(printed).toContainText('Saved as mimir.crt, 32896 bytes');
    await expect(made).toHaveText([/^mimir\.crt\s*32896 bytes/]);
  });

  await test.step('a script of one\'s own: cartridges. lists what it has; in safe mode what it would start is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('cartridges.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['create', 'fromProgram', 'open', 'project', 'layouts', 'layout', 'types', 'structs', 'cbm80']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const c = cartridges.create("normal", { name: "MY CART", size: 8192 });',
      'c.setStart(0x8009);',
      'c.put(0, 0x8009, [0x78, 0xee, 0x20, 0xd0, 0x4c, 0x0a, 0x80]);',
      'const md = cartridges.create("md", { name: "BANKS" });',
      'md.add(4, 0x8000, 8192, { fill: 0 });',
      'print(cartridges.project, cartridges.layouts.length, c.mode, hex(c.start.cold), c.peek(0, 0x800a), md.chips.length, md.banks.join(), cartridges.open(c.file()).name);',
      'c.save(); md.save();',
      'c.run();',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('null 84 8k $8009 238 5 0,1,2,3,4 MY CART', { timeout: 30_000 });
    await expect(made).toHaveText([/^my cart\.crt\s*8272 bytes/, /^banks\.crt\s*41104 bytes/]);
    await expect(page.getByRole('list', { name: 'What the run would start in VICE' }).getByRole('listitem')).toHaveText(['my cart.crt started in VICE (Normal cartridge, 1 chip, 8 KB)']);
  });
});

test('a JavaScript script builds and starts: the last build read, Verify and a packed file of its own started when the run has ended; safe mode only says', async ({ page }) => {
  // VICE itself is not started: a Windows program that ends at once stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  await waitForListing(page);
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('the template in safe mode says what it would build and start, and does neither', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'JavaScript' }).click();
    await page.getByRole('button', { name: 'Add the template Pack and start to the project' }).click();
    await expect(page.getByRole('option', { name: 'build_packed' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end', { timeout: 30_000 });
    await expect(printed).toContainText('Not built yet');
    await expect(printed).toContainText(/Packed \(exomizer\): \d+ -> \d+ bytes/);
    await expect(page.getByRole('list', { name: 'What the run would build and start' }).getByRole('listitem')).toHaveText([
      'Verify: the round-trip check (as F7)', /^packed\.prg \(\d+ bytes, loads at \$0801\) started in VICE with RUN$/]);
    await expect(statusBar(page)).toContainText('round-trip not verified');
  });

  await test.step('out of safe mode the round-trip is verified and the packed file started', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /^"build_packed": VICE started packed\.prg \(\d+ bytes at \$0801\)/)).toBeVisible({ timeout: 120_000 });
    await expect(statusBar(page)).toContainText('✓ round-trip verified');
    await expect(page.getByRole('list', { name: 'What the run built and started' }).getByRole('listitem')).toHaveCount(2);
  });

  await test.step('a script of one\'s own reads the build that was made and asks for Build & Run; build. lists what it has', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('build.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['last', 'verify', 'run', 'start', 'requests', 'assembler', 'emulator', 'debugger']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const b = build.last;',
      'print(b.ok, b.fresh, b.by, b.files.length, b.files[0].name, hex(b.files[0].start), b.files[0].same === b.files[0].total, b.files[0].prg.length > 2);',
      'build.run();',
    ].join('\n') + '\n');
    await runIt();
    // (KickAss.jar built it too where the machine has it)
    await expect(printed).toHaveText(/^true true (built-in|KickAss\.jar) 1 raster-demo\.prg \$0801 true true$/);
    await expect(toast(page, /^VICE started/)).toBeVisible({ timeout: 120_000 });
  });
});

test('a cartridge image cut short opens repaired: an 8 KB ROM under a header for 16 KB is the 8K cartridge it is, and the Explorer says what was wrong', async ({ workDir: work, app, page }) => {
  // as a converter wrote it (ten cartridges of a collection of 198 are like this, and VICE does not attach them): the
  // header's EXROM and GAME low, a CHIP packet of $4000 bytes, and the file ends after 8 KB of them
  const rom = new Uint8Array(0x2000).fill(0xea);
  rom.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30, 0xee, 0x20, 0xd0, 0x4c, 0x09, 0x80]);
  const image = new Uint8Array(0x50 + 0x2000);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) image[at + i] = s.charCodeAt(i); };
  text(0, 'C64 CARTRIDGE   '); image[0x13] = 0x40; image[0x14] = 1; text(0x20, 'CUT');
  text(0x40, 'CHIP'); image[0x46] = 0x40; image[0x47] = 0x10; image[0x4c] = 0x80; image[0x4e] = 0x40;
  image.set(rom, 0x50);
  const file = join(work, 'cut.crt');
  writeFileSync(file, image);
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, 'Opened the cartridge cut.crt: Normal cartridge, 8 KB, 8K mode; bank00_8000.prg at $8000')).toBeVisible();
  await expect(toast(page, /^cut\.crt says its CHIP packet 0 holds 16 KB, but the file ends after 8 KB of them: it is opened with the 8 KB it has, as the 8K cartridge it is/)).toBeVisible();
  await waitForListing(page);
  // the Explorer keeps saying it, with the cartridge
  const note = page.getByRole('note', { name: 'The image was repaired' });
  await expect(note).toContainText('Repaired when it was opened: cut.crt says its CHIP packet 0 holds 16 KB');
  await expect(note).toContainText('VICE does not attach the file as it is');
  if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'cart-repaired.png') });
  // the listing has the cartridge's start, and the image the project keeps is rebuilt byte for byte
  await expect(listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^8009$/ }) })).toContainText('inc');
  await page.keyboard.press('F7');
  await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Build output' }).click();
  await expect(page.locator('.build-log')).toContainText('Built-in cartridge OK: cut.crt 8272 / 8272 bytes identical to cut.crt');
});

test('scripts with windows of their own: a window with widgets a click, a key and a menu act on, moved by its head; dialogs the script waits for; Mimir\'s own window steered; the run ends when the window is closed and its changes go into the program; Stop takes the windows away; the same from Python, with a timer and a canvas', async ({ workDir, app, page }) => {
  // the program of the JavaScript test: xorit at $0818 EORs the 32 bytes at $0840 with $5a
  const TEXT = 'HELLO FROM THE DECRYPTED BLOCK!!';
  const code = [0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x03, 0xa2, 0x20, 0x20, 0x28, 0x08, 0x20, 0x18, 0x08, 0x60,
    0xa2, 0x00, 0xbd, 0x40, 0x08, 0x49, 0x5a, 0x9d, 0x40, 0x08, 0xe8, 0xe0, 0x20, 0xd0, 0xf3, 0x60,
    0x8d, 0x20, 0xd0, 0x8e, 0x21, 0xd0, 0x60];
  const prg = [0x01, 0x08, ...code, ...Array(0x0840 - 0x0801 - code.length).fill(0), ...[...TEXT].map(c => c.charCodeAt(0) ^ 0x5a)];
  const file = join(workDir, 'crypt-demo.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded crypt-demo.prg at $0801')).toBeVisible();
  const overview = page.getByRole('dialog', { name: 'Analysis overview' });
  if (await overview.isVisible()) await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const shown = async () => (await editor.locator('.view-lines').innerText()).replace(/ /g, ' ');
  const write = async (lines: string[]) => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.keyboard.press('Escape');
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await editor.locator('textarea.inputarea').evaluate((ta, text) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, lines.join('\n'));
    const last = lines.filter(l => l.trim()).pop();
    if (last) await expect.poll(shown).toContain(last);
  };
  const run = async (lines: string[]) => { await write(lines); await page.keyboard.press('Control+Enter'); };
  const win = (title: string) => page.locator('.sg-win').filter({ has: page.locator('.sg-title', { hasText: title }) });

  await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');

  await test.step('a window of the script\'s own: its widgets, a click that changes what it shows, and the program\'s bytes in it', async () => {
    await run([
      'const w = gui.window("XOR key", { width: 360, status: "Ready" });',
      'const key = w.number("Key", { value: 0x5a, min: 0, max: 255, hex: true, digits: 2 });',
      'const who = w.input("Name", { id: "who" });',
      'const fast = w.checkbox("Fast");',
      'const out = w.text("nothing yet", { id: "out" });',
      'const view = w.hex(0x0840, 16, { lines: 2 });',
      'const file = w.menu("File");',
      'file.item("Say hello", () => { out.text = "hello " + who.value; }, { key: "Ctrl+H" });',
      'const row = w.row();',
      'row.button("Try", () => { for (let i = 0; i < 32; i++) mem[0x0840 + i] ^= key.value; out.text = "key " + hex(key.value, 2) + " " + fast.value; w.status = "Tried"; }, { primary: true });',
      'row.button("Ask", () => { const n = gui.prompt("Your name?", who.value); if (gui.confirm("Sure?", { yes: "Do it" })) out.text = "asked " + n; });',
      'row.button("Go", () => { gui.app.goto(0x0818); print(gui.app.tab, hex(gui.app.address)); gui.app.select(0x0840, 0x0850); gui.toast("went"); });',
      'row.button("Done", () => { print("done", key.value, who.value, fast.value); w.close(); });',
      'print("built", gui.available);',
    ]);
    const w = win('XOR key');
    await expect(w).toBeVisible({ timeout: 30_000 });
    await expect(w.locator('.sg-status')).toHaveText('Ready');
    await expect(w.locator('[data-name="out"]')).toHaveText('nothing yet');
    await expect(w.getByLabel('Key')).toHaveValue('$5a');
    // the bytes are the program's as they are (encrypted)
    await expect(w.locator('.sg-hex-row').first()).toContainText('0840');
    await expect(w.locator('.sg-hex-b').first()).toHaveText((0x48 ^ 0x5a).toString(16).padStart(2, '0'));
    // the run goes on: the Scripts tab says a script is running
    await w.getByLabel('Name').fill('World');
    await w.getByLabel('Fast').check();
    await w.getByRole('button', { name: 'Try' }).click();
    await expect(w.locator('[data-name="out"]')).toHaveText('key $5a true');
    await expect(w.locator('.sg-status')).toHaveText('Tried');
    await expect(w.locator('.sg-hex-text').first()).toHaveText(TEXT.slice(0, 16));
  });

  await test.step('a number typed is read when the field is left, and one that is none is said', async () => {
    const w = win('XOR key'), key = w.getByLabel('Key');
    await key.fill('300');
    await key.press('Enter');
    await expect(key).toHaveValue('$ff');
    await key.fill('zz');
    await key.press('Enter');
    await expect(key).toHaveAttribute('aria-invalid', 'true');
    await key.fill('$5a');
    await key.press('Enter');
    await expect(key).toHaveAttribute('aria-invalid', 'false');
    await key.press('ArrowDown');
    await expect(key).toHaveValue('$59');
    await key.press('ArrowUp');
    await expect(key).toHaveValue('$5a');
  });

  await test.step('its menu, and the menu item\'s key in the window (Mimir\'s own keys do not act there)', async () => {
    const w = win('XOR key');
    await w.getByRole('menuitem', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: /^Say hello/ }).click();
    await expect(w.locator('[data-name="out"]')).toHaveText('hello World');
    await w.getByLabel('Name').fill('Key');
    await page.keyboard.press('Control+h');
    await expect(w.locator('[data-name="out"]')).toHaveText('hello Key');
    await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('it is moved by its head', async () => {
    const w = win('XOR key'), before = (await w.boundingBox())!;
    const head = (await w.locator('.sg-title').boundingBox())!;
    await page.mouse.move(head.x + 20, head.y + 8);
    await page.mouse.down();
    await page.mouse.move(head.x + 80, head.y + 48, { steps: 4 });
    await page.mouse.up();
    const after = (await w.boundingBox())!;
    expect(Math.round(after.x - before.x)).toBe(60);
    expect(Math.round(after.y - before.y)).toBe(40);
  });

  await test.step('dialogs: the script waits for the answer', async () => {
    const w = win('XOR key');
    await w.getByRole('button', { name: 'Ask' }).click();
    const prompt = page.locator('[data-gui-dialog="prompt"]');
    await expect(prompt).toContainText('Your name?');
    await expect(prompt.locator('input')).toHaveValue('Key');
    await prompt.locator('input').fill('Mimir');
    await page.keyboard.press('Enter');
    const confirm = page.locator('[data-gui-dialog="confirm"]');
    await expect(confirm).toContainText('Sure?');
    await confirm.getByRole('button', { name: 'Do it' }).click();
    await expect(w.locator('[data-name="out"]')).toHaveText('asked Mimir');
    // Escape is no
    await w.getByRole('button', { name: 'Ask' }).click();
    await expect(prompt).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(w.locator('[data-name="out"]')).toHaveText('asked Mimir');
  });

  await test.step('Mimir\'s own window: the script goes to an address and selects bytes', async () => {
    const w = win('XOR key');
    await w.getByRole('button', { name: 'Go' }).click();
    await expect(toast(page, 'went')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(w).toBeVisible();
  });

  await test.step('the run ends when its window is closed: what it printed and changed is the run\'s', async () => {
    const w = win('XOR key');
    await w.getByRole('button', { name: 'Done' }).click();
    await expect(w).toBeHidden();
    await expect(toast(page, /It changed 32 bytes of the program in 1 place/)).toBeVisible();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('built true\nlisting $0818\ndone 90 Key true');
  });

  await test.step('the window\'s own X closes it (the script is asked), and Stop takes a window away', async () => {
    await run([
      'const w = gui.window("Stay", { width: 240 });',
      'let asked = 0;',
      'w.label("still here", { id: "l" });',
      'w.onClose = () => { asked++; w.find("l").text = "asked " + asked; return asked > 1; };',
    ]);
    const w = win('Stay');
    await expect(w).toBeVisible({ timeout: 30_000 });
    await w.getByRole('button', { name: 'Close the window' }).click();
    await expect(w.locator('[data-name="l"]')).toHaveText('asked 1');
    await w.getByRole('button', { name: 'Close the window' }).click();
    await expect(w).toBeHidden();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    // one that never closes: Stop ends its run
    await run(['const w = gui.window("Forever");', 'w.onClose = () => false;', 'w.label("no way out");']);
    await expect(win('Forever')).toBeVisible({ timeout: 30_000 });
    await win('Forever').getByRole('button', { name: 'Close the window' }).click();
    await expect(win('Forever')).toBeVisible();
    await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
    await expect(win('Forever')).toBeHidden();
  });

  await test.step('the same from Python: a timer counts, a canvas is drawn on and says where it was clicked', async () => {
    await page.getByRole('button', { name: 'New Python script' }).first().click();
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await run([
      'w = gui.window("Count", width=300)',
      'n = w.label("0", id="n")',
      'count = 0',
      'def tick():',
      '    global count',
      '    count += 1',
      '    n.text = str(count)',
      '    if count == 3:',
      '        timer.cancel()',
      'timer = gui.every(30, tick)',
      'c = w.canvas(40, 20, scale=4, background="blue", id="c")',
      'c.clear("black").rect(0, 0, 10, 10, "white", fill=True)',
      'def clicked(at):',
      '    c.pixel(at.x, at.y, 2)',
      '    w.status = f"at {at.x} {at.y}"',
      'c.on_click = clicked',
      'w.button("Bye", on_click=lambda b: (print("bye", count, b.text), w.close()))',
    ]);
    const w = win('Count');
    await expect(w).toBeVisible({ timeout: 60_000 });
    await expect(w.locator('[data-name="n"]')).toHaveText('3');
    const canvas = w.locator('canvas[data-name="c"]');
    const pixel = (x: number, y: number) => canvas.evaluate((el, at) => Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(at.x, at.y, 1, 1).data), { x, y });
    await expect.poll(() => pixel(5, 5)).toEqual([255, 255, 255, 255]);
    await expect.poll(() => pixel(20, 15)).toEqual([0, 0, 0, 255]);
    const box = (await canvas.boundingBox())!;
    expect(Math.round(box.width)).toBe(160);
    await page.mouse.click(box.x + 20 * 4 + 2, box.y + 15 * 4 + 2);
    await expect(w.locator('.sg-status')).toHaveText('at 20 15');
    await expect.poll(() => pixel(20, 15)).toEqual([0x68, 0x37, 0x2b, 255]);
    await w.getByRole('button', { name: 'Bye' }).click();
    await expect(w).toBeHidden();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
    await outTab(page, 'Last run');
    await expect(printed).toHaveText('bye 3 Bye');
  });

  await test.step('a template with a window, in Python: the keys that give most text are listed, and one chosen is shown', async () => {
    await page.getByRole('tablist', { name: 'Templates in' }).getByRole('tab', { name: 'Python' }).click();
    await page.getByRole('button', { name: 'Add the template Try XOR keys in a window to the project' }).click();
    await expect(page.getByRole('option', { name: 'gui_xor' })).toHaveAttribute('aria-selected', 'true');
    await page.locator('button.scr-run').click();
    const w = win('XOR key for $0801');
    await expect(w).toBeVisible({ timeout: 60_000 });
    await expect(w.getByLabel('Key')).toHaveValue('$00');
    await expect(w.locator('.sg-list .sg-row')).toHaveCount(8);
    const second = (await w.locator('.sg-list .sg-row').nth(1).innerText()).trim();
    const key = /^Key (\$[0-9a-f]{2}):/.exec(second)![1];
    await w.locator('.sg-list .sg-row').nth(1).click();
    await expect(w.getByLabel('Key')).toHaveValue(key);
    await expect(w.locator('.sg-status')).toHaveText(new RegExp('^Key \\' + key + ': \\d+ of 256 bytes read as text$'));
    // the window has a button Close of its own beside the one in its head
    await w.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(w).toBeHidden();
    await expect(page.locator('.scr-end')).toContainText('Ran to its end');
  });
});

test('graphs of data in the listing: Data graphs puts a box with a curve of a data block\'s values under its header; the value under the pointer is read out, a click picks its byte, a drag selects values; it folds with its block and goes again when switched off', async ({ page }) => {
  await waitForListing(page);
  const graphs = listing(page).locator('.row.k-graph');
  expect(await listingView(page, 'Data graphs')).toBe(false);
  await goTo(page, 'sine_09b5');
  await expect(graphs).toHaveCount(0);

  await listingView(page, 'Data graphs', true);
  // the curve table's: under its header, above its label; its highest and lowest value, how many
  const sine = graphs.filter({ hasText: '256 bytes' });
  await expect(sine).toBeVisible();
  const hdr = (await headerRow(page, '09b5').boundingBox())!, box = (await sine.boundingBox())!;
  expect(Math.abs(box.y - (hdr.y + hdr.height))).toBeLessThan(2);
  expect(box.height).toBe(60);
  await expect(sine.locator('.dgraph-axis')).toHaveText('$fc (252)$5c (92)');
  // graphs only of data: the text blocks have none
  await expect(graphs.filter({ hasText: /\(PETSCII\)|screen codes/ })).toHaveCount(0);

  // the value under the pointer: the 86th, at $0a0a
  const plot = sine.locator('.dgraph-plot'), pb = (await plot.boundingBox())!;
  const x = (k: number) => pb.x + ((k + 0.5) / 256) * pb.width, y = pb.y + pb.height / 2;
  await page.mouse.move(x(85), y);
  await expect(sine.getByTestId('graph-value')).toHaveText('$0a0a · #85: $f2 (242)');
  // a click picks its byte: the cursor on it, in its line too
  await page.mouse.click(x(85), y);
  await expect(statusBar(page)).toContainText('$0a0a · sine_09b5+85');
  await expect(statusBar(page)).toContainText('sel $0a0a–$0a0a (1 B)');
  await expect(sine.locator('.dgraph-cur')).toHaveCount(1);
  await expect(listing(page).locator('.cell.cur')).toHaveText('$f2');
  // a drag along the curve selects the values it passes
  await page.mouse.move(x(16), y);
  await page.mouse.down();
  await page.mouse.move(x(40), y, { steps: 6 });
  await page.mouse.move(x(47), y, { steps: 3 });
  await page.mouse.up();
  await expect(statusBar(page)).toContainText('sel $09c5–$09e4 (32 B)');
  await expect(sine.locator('.dgraph-sel')).toHaveCount(1);
  await expect(page.getByTestId('sel-count')).toHaveText('32 bytes ($20)');

  // folded, the block's graph goes with its lines; unfolded it is back
  const fold = headerRow(page, '09b5').getByRole('button', { name: 'Fold block' });
  await fold.click();
  await expect(sine).toHaveCount(0);
  await headerRow(page, '09b5').getByRole('button', { name: 'Unfold block' }).click();
  await expect(sine).toBeVisible();

  // off again: no graphs
  expect(await listingView(page, 'Data graphs', false)).toBe(false);
  await expect(graphs).toHaveCount(0);
});
