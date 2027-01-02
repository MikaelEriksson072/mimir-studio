/* End-to-end flows in the real Electron app (spec 16 "UI"): the demo listing, rename (N), mark as
 * bytes (D), verify (F7), undo/redo, selecting large ranges (G with a range, Shift+click on headers,
 * dragging) that merge the blocks inside, and open/save/export with Electron's file dialogs stubbed.
 * Build & Run (F5) is not covered: it starts VICE. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, emptySections, fromBuildMenu, fromFileMenu, fromSubmenu, goTo, expectFiles, headerRow, inViewBox, listing, listingColumn, listingRows, listingView, occurrences, openSection, settledBox, statusBar, stubDialogs, toast, waitForListing, type ListingRow } from './helpers';
import { OLD, NEW, rowAt, headerAt, userHeader } from './app-helpers';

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
    // (the listing is drawn again once the analysis has the change: read it when it has)
    await expect.poll(async () => occurrences(await listingRows(page), NEW)).toBe(0);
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
      await expect.poll(async () => occurrences(await listingRows(page), OLD)).toBe(0);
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
  await expect(hot).toHaveText('Add to library (Chars)…'); await page.keyboard.press('ArrowDown'); await expect(hot).toHaveText('Open in Paint (a copy, to draw on)');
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
    // (an editor of 740 px or less: a window of about 1395 px)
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
    await expect(dialog.locator('#merge-type')).toHaveValue('colours');
    await expect(dialog.getByRole('button', { name: 'Merge…' })).toBeDisabled();
    await dialog.locator('#merge-end').fill('$0ab4');
    await expect(dialog).toContainText(`${before.length} blocks become one Colour table block $0939–$0ab4 (380 bytes).`);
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

test('a window too narrow for the bottom panel\'s tabs: the fold button stays in sight at the row\'s end, the wheel scrolls the row, and a tab shown by a key comes into view beside the button', async ({ app, page }) => {
  await waitForListing(page);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 700));
  const tabs = page.getByRole('region', { name: 'Panels' }).getByRole('tablist');
  await expect.poll(() => tabs.evaluate(t => t.scrollWidth > t.clientWidth)).toBe(true);
  const fold = page.getByRole('button', { name: 'Collapse panel' });
  // (it was the last thing in the row, out of sight with the tabs that did not fit)
  await expect(fold).toBeInViewport({ ratio: 1 });
  const breaks = tabs.getByRole('tab', { name: /^Breakpoints/ }), stats = tabs.getByRole('tab', { name: /^Statistics/ });
  const right = async (l: typeof fold) => { const b = (await l.boundingBox())!; return b.x + b.width; };
  expect(await right(stats)).toBeGreaterThan((await fold.boundingBox())!.x);
  // the wheel over the row scrolls it sideways; the button stays
  const row = (await tabs.boundingBox())!;
  await page.mouse.move(row.x + 120, row.y + row.height / 2);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => tabs.evaluate(t => t.scrollLeft)).toBeGreaterThan(0);
  await expect(fold).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => await right(stats) <= (await fold.boundingBox())!.x + 1).toBe(true);
  await stats.click();
  await expect(stats).toHaveAttribute('aria-selected', 'true');
  // a tab shown by its key, from the row scrolled to its start: it comes into view, whole, before the button
  await tabs.evaluate(t => { t.scrollLeft = 0; });
  // (760 is the narrowest the window gets)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 700));
  await expect.poll(async () => await right(breaks) > (await fold.boundingBox())!.x).toBe(true);
  await page.keyboard.press('Control+Alt+b');
  await expect(breaks).toHaveAttribute('aria-selected', 'true');
  await expect.poll(async () => await right(breaks) <= (await fold.boundingBox())!.x + 1).toBe(true);
  await expect.poll(async () => (await breaks.boundingBox())!.x).toBeGreaterThanOrEqual(0);
  // folded, the button is still there to unfold the panel with
  await fold.click();
  await expect(page.getByRole('button', { name: 'Expand panel' })).toBeInViewport({ ratio: 1 });
});

test('an edit taken back and another place gone to before its analysis is in: the listing stays at that place, and no block is framed as changed', async ({ page }) => {
  // (found with the tests run eight at a time, where the analysis comes late: the listing went back to the block of
  // an edit that had been undone, away from the place gone to since, and framed it as "Marked as Code")
  await waitForListing(page);
  await goTo(page, '$0810');
  await goTo(page, '$0985');
  await expect(statusBar(page)).toContainText('$0985');
  // C marks the text as code, Ctrl+Z takes it back and Alt+Left goes back to $0810: the three keys one after the
  // other from the page itself, so that no analysis comes in between them
  await page.evaluate(async () => {
    const key = (init: KeyboardEventInit) => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    const soon = () => new Promise(r => setTimeout(r, 0));
    key({ key: 'c', code: 'KeyC' }); await soon();
    key({ key: 'z', code: 'KeyZ', ctrlKey: true }); await soon();
    key({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
  });
  await expect(toast(page, '$0985–$09b4 marked as Code')).toBeVisible();
  await expect(statusBar(page)).toContainText('$0810');
  await waitForListing(page);
  // the edit is not there, the cursor's line is in view and nothing is framed
  await expect(statusBar(page)).toContainText('$0810');
  await expect(listing(page).locator('.row.cur')).toBeInViewport();
  await expect(listing(page).locator('.row.cur .adr')).toHaveText('0810');
  await expect(listing(page).locator('.changed')).toHaveCount(0);
  await goTo(page, '$0985');
  await expect(listing(page).locator('.row.hdr', { hasText: '$0985-$09b4 (48 bytes)' })).toHaveCount(1);
  await expect(listing(page).locator('.row.hdr', { hasText: '$0985-$09b4 (48 bytes)' }).locator('.hdr-user')).toHaveCount(0);
});

test('Ctrl over a line peeks at its block the other way: code as bytes and text, data as code', async ({ page }) => {
  await waitForListing(page);
  const peek = page.locator('.peek');
  const row = (adr: string) => listing(page).locator('.row', { has: page.locator('.adr', { hasText: new RegExp(`^${adr}$`) }) }).last();
  // (the row's place once the listing has come to rest after a Go to: the pointer is put where the row is, not where it was on its way)
  const hover = async (r: Locator) => { const b = await settledBox(r.locator('.src')); await page.mouse.move(b.x + 60, b.y + b.height / 2); return b; };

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
    const on = async (t: Locator, steps = 1) => { const b = await settledBox(t); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps }); };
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
