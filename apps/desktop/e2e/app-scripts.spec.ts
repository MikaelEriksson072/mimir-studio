/* End-to-end tests of the Scripts tab (spec 10.3 and on): 6510, JavaScript and Python scripts, their output,
 * scratchpads, patches, windows of their own and the guide. Moved out of app.spec.ts, each test as it was. */
import { closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, fromFileMenu, fromSubmenu, goTo, expectFiles, listing, listingRows, openSection, statusBar, stubDialogs, libScript, templateFolder, toast, waitForListing, playMusicIn } from './helpers';
import { outTab } from './app-helpers';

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
    // (Remove is in the script opened in the list, as the macro and code libraries have it)
    await (await libScript(page, 'brighter')).getByRole('button', { name: 'Remove brighter from the library' }).click();
    await expect(page.getByRole('list', { name: 'Library' }).getByRole('listitem').filter({ hasText: 'brighter' })).toHaveCount(0);
  });
});

test('scripts: the library says so when a script could not be saved, coloured or removed, and a script whose file another program holds is not taken for gone', async ({ page, userData }) => {
  const folder = join(userData, 'library', 'Scripts'), path = (file: string) => join(folder, file);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path('fill.js'), '// Fills a page\nmem.fill(0, 0x2000, 0x2100);\n');
  writeFileSync(path('held.js'), '// The one that was there\n');
  /** open for that program alone (libuv's O_EXLOCK: no sharing on Windows), until what is given back is called */
  const hold = (file: string) => { const fd = openSync(path(file), constants.O_RDONLY | 0x10000000); return () => closeSync(fd); };
  const dash = page.getByRole('region', { name: 'Scripts dashboard' }), library = dash.getByRole('region', { name: 'Library scripts' });
  const names = library.locator('.cl-name'), favs = dash.getByRole('list', { name: 'Favourites' }).locator('.scr-row-name');
  /** a notice, which an error is until it is dismissed */
  const said = async (text: string, kind: 'ok' | 'err') => { const t = page.locator(`.toasts .toast.t-${kind}`, { hasText: text }); await expect(t).toBeVisible(); if (kind === 'err') await t.getByRole('button', { name: 'Dismiss the message' }).click(); };

  let letGo = hold('held.js');
  try {
    await test.step('a file that cannot be read has its name: the library says that it is there, and no script takes its place', async () => {
      // (held as the window reads the folder for the first time)
      await page.reload();
      await waitForListing(page);
      await page.getByRole('tab', { name: 'Scripts', exact: true }).click();
      await expect(names).toHaveText(['fill']);
      await expect(library).toContainText('held.js cannot be read: another program has it open.');
      if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'script-library-held.png') });
      await dash.getByRole('button', { name: 'New JavaScript script' }).click();
      await page.getByLabel('Script name').fill('held');
      await page.getByLabel('Script name').press('Enter');
      await page.getByRole('button', { name: 'Update library' }).click();
      await expect(page.locator('.toasts .toast.t-err')).toHaveCount(1);
      if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'script-library-not-saved.png') });
      await said('Could not save "held" in the library: held.js is there already, and cannot be read (another program has it open)', 'err');
    });
  } finally { letGo(); }
  expect(readFileSync(path('held.js'), 'utf8')).toBe('// The one that was there\n');
  await page.getByRole('button', { name: 'Scripts dashboard' }).click();
  await library.getByRole('button', { name: 'Try again' }).click();
  await expect(names).toHaveText(['fill', 'held']);
  await expect(library).not.toContainText('cannot be read');
  await dash.getByRole('button', { name: 'Save held to the library' }).click();
  await said('"held" in the library is replaced by this one', 'ok');
  expect(readFileSync(path('held.js'), 'utf8')).toMatch(/^\/\/ mimir-script /);

  await test.step('a script that is not removed is in the list as it was, open and with its star', async () => {
    await library.getByRole('button', { name: 'Favourite fill of the library' }).click();
    const fill = await libScript(page, 'fill');
    letGo = hold('fill.js');
    try {
      await fill.getByRole('group', { name: 'The colour of fill' }).getByRole('button', { name: 'Teal', exact: true }).click();
      await said('Could not keep the colour of "fill" in the library: fill.js cannot be read (another program has it open)', 'err');
      await expect(fill).not.toHaveClass(/tinted/);
      await fill.getByRole('button', { name: 'Remove fill from the library' }).click();
      await said('Could not remove "fill" from the library: fill.js could not be moved to the Recycle Bin', 'err');
    } finally { letGo(); }
    await expect(fill.locator('.cl-row')).toHaveAttribute('aria-expanded', 'true');
    await expect(favs).toHaveText(['fill']);
    expect(existsSync(path('fill.js'))).toBe(true);
    await fill.getByRole('button', { name: 'Remove fill from the library' }).click();
    await said('"fill" removed from the library', 'ok');
    await expect(names).toHaveText(['held']);
    await expect(favs).toHaveCount(0);
    expect(existsSync(path('fill.js'))).toBe(false);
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

test('the Scripts dashboard, what the Scripts tab shows: scripts in lists of a line each, in the alphabet\'s order, with what they are for and how they stand, run, opened, saved to the library and deleted from there; the library and the templates; the search that letters typed go to, the favourites and the lists folded in', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  // the Explorer has no Scripts section, and the side panel no Scripts view: the scripts have the dashboard
  await expect(page.locator('.side-sec[aria-label="Scripts"]')).toHaveCount(0);
  const scriptsTab = page.getByRole('tab', { name: 'Scripts', exact: true });
  const dash = page.getByRole('region', { name: 'Scripts dashboard' });
  const cards = dash.getByRole('list', { name: 'Scripts in the project' }).getByRole('listitem');
  const tiles = dash.getByRole('group', { name: 'Scripts in numbers' }).getByRole('button');
  const lib = dash.getByRole('list', { name: 'Library' }).getByRole('listitem');
  const filter = dash.getByRole('searchbox', { name: 'Search the scripts, the library and the templates' });
  const back = page.getByRole('button', { name: 'Scripts dashboard' });
  const editor = page.locator('.scr-editor');
  const code = async (text: string) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
  };

  await test.step('the Scripts tab shows the dashboard (the activity bar has no Scripts button): the tiles, no script yet, a folder of templates each for JavaScript, Python and assembler at the top', async () => {
    await expect(page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Scripts' })).toHaveCount(0);
    await scriptsTab.click();
    await expect(scriptsTab).toHaveAttribute('aria-selected', 'true');
    await expect(dash).toBeVisible();
    await expect(page.locator('.scripts-side')).toHaveCount(0);
    await expect(dash).toContainText('No scripts yet');
    await expect(tiles).toHaveCount(5);
    await expect(tiles.nth(0)).toHaveText('0in the projectnone yet');
    await expect(cards).toHaveCount(0);
    await expect(lib).toHaveCount(0);
    // the folders, over the project's scripts, closed until opened; no tabs
    const folders = dash.getByRole('region', { name: 'Script templates' });
    await expect(folders.locator('.scr-folder-h')).toHaveText([/^JavaScript templates78/, /^Python templates78/, /^Assembler templates6/]);
    await expect(folders.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await expect(folders.getByRole('listitem')).toHaveCount(0);
    await expect(dash.getByRole('tablist')).toHaveCount(0);
    expect(await folders.evaluate(f => f.compareDocumentPosition(document.querySelector('#scr-dash-project')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    const asm = (await templateFolder(page, 'Assembler')).getByRole('listitem');
    await expect(asm).toHaveCount(6);
    await expect(asm.locator('.scr-row-name')).toHaveText(['Add/subtract', 'Several steps', 'XOR chain', 'XOR key byte', 'XOR key string', 'XOR rolling']);
    await expect(asm.nth(3).getByRole('button', { name: 'Add the template XOR key byte to the project' })).toBeVisible();
    const py = await templateFolder(page, 'Python');
    await expect(py.getByRole('listitem')).toHaveCount(78);
    await expect(py).toContainText('XOR key byte');
    await expect(asm).toHaveCount(6);
    // a click on an open folder's line closes it
    await folders.getByRole('button', { name: 'Python templates', exact: true }).click();
    await expect(py).toHaveCount(0);
    await expect(asm).toHaveCount(6);
  });

  await test.step('New script opens the new script in its editor; Dashboard goes back, and its card says what it is for and how it stands', async () => {
    await dash.getByRole('button', { name: 'New script' }).click();
    await expect(dash).toHaveCount(0);
    await code(['// Counts the four colours up', '// by one.', '        ldx #3', '!:      inc colors_0939,x', '        dex', '        bpl !-', '        rts'].join('\n'));
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
    await back.click();
    await expect(dash).toBeVisible();
    await expect(editor).toHaveCount(0);
    await expect(cards).toHaveCount(1);
    await expect(cards.first().locator('.scr-row-name')).toHaveText('script');
    await expect(cards.first().locator('.scr-kind')).toHaveText('Kick Assembler');
    await expect(cards.first().locator('.scr-row-about')).toHaveText('Counts the four colours up by one.');
    await expect(cards.first().getByRole('status')).toHaveText('ready to run');
    await expect(tiles.nth(0)).toHaveText('1in the projectall check out');
  });

  await test.step('Run on the card: the change goes into the program, and the card and the tiles say so', async () => {
    await cards.first().getByRole('button', { name: 'Run script' }).click();
    await expect(toast(page, /script: Returned .* It changed 4 bytes of the program in 1 place/)).toBeVisible();
    await expect(cards.first().getByRole('status')).toHaveText('4 bytes changed in the program');
    await expect(cards.first().locator('.scr-chip', { hasText: /^ran \d/ })).toBeVisible();
    await expect(tiles.nth(1)).toHaveText('4bytes changed in the programby 1 script');
    await expect(dash).toBeVisible();
  });

  await test.step('a script that does not check out says why in red, and cannot run from its card', async () => {
    await dash.getByRole('button', { name: 'New script' }).click();
    await code('        lda no_such_label\n        rts\n');
    await expect(page.locator('.scr-check')).toContainText('Unknown symbol');
    await back.click();
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(1).getByRole('status')).toHaveText('Line 1: Unknown symbol "no_such_label"');
    await expect(cards.nth(1).getByRole('status')).toHaveClass(/\bst-bad\b/);
    await expect(cards.nth(1).getByRole('button', { name: 'Run script2' })).toBeDisabled();
    await expect(tiles.nth(0)).toHaveText('2in the project1 script with an error');
  });

  await test.step('the search narrows every list; Esc empties it', async () => {
    await filter.fill('colours');
    await expect(cards).toHaveCount(1);
    await expect(dash.getByRole('region', { name: 'In this project' }).locator('.scr-dash-n')).toHaveText('1 of 2');
    // (every folder of templates is open while something is typed, and says how many of its templates match)
    await expect(dash.getByRole('list', { name: 'Assembler templates', exact: true }).getByRole('listitem')).toHaveCount(0);
    await expect(dash.getByRole('button', { name: 'Assembler templates', exact: true }).locator('.scr-dash-n')).toHaveText('0 of 6');
    await filter.fill('xor chain');
    await expect(cards).toHaveCount(0);
    await expect(dash.getByRole('list', { name: 'Assembler templates', exact: true }).getByRole('listitem')).toHaveText([/XOR chain/]);
    await expect(dash.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await expect(dash.getByRole('button', { name: 'JavaScript templates', exact: true }).locator('.scr-dash-n')).toHaveText('0 of 78');
    await filter.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(cards).toHaveCount(2);
  });

  await test.step('the lists are in the alphabet\'s order, whatever order the scripts were made in', async () => {
    await dash.getByRole('button', { name: 'New script' }).click();
    const name = page.getByLabel('Script name');
    await name.fill('Alpha');
    await name.press('Enter');
    await back.click();
    await expect(cards.locator('.scr-row-name')).toHaveText(['Alpha', 'script', 'script2']);
    await cards.first().getByRole('button', { name: 'Delete Alpha' }).click();
    await expect(cards.locator('.scr-row-name')).toHaveText(['script', 'script2']);
  });

  await test.step('letters typed anywhere on the dashboard go to the search: the names that start with them first, the arrows pick a row and Enter opens it', async () => {
    const templates = dash.getByRole('list', { name: 'Assembler templates', exact: true });
    const js = dash.getByRole('list', { name: 'JavaScript templates', exact: true });
    const picked = dash.locator('[data-act] .scr-row-name');
    // (the focus is on a button, not in a field)
    await dash.getByRole('button', { name: 'Assembler templates', exact: true }).focus();
    await page.keyboard.type('xor');
    await expect(filter).toBeFocused();
    await expect(filter).toHaveValue('xor');
    // the names that start with it, then the template that has it in what it does
    await expect(templates.locator('.scr-row-name')).toHaveText(['XOR chain', 'XOR key byte', 'XOR key string', 'XOR rolling', 'Several steps']);
    // the first row picked: the JavaScript folder's is the first on the dashboard
    await expect(js.locator('.scr-row-name').first()).toHaveText('XOR key byte');
    await expect(js.locator('[data-act] .scr-row-name')).toHaveText('XOR key byte');
    await page.keyboard.press('ArrowDown');
    await expect(js.locator('[data-act] .scr-row-name')).toHaveText('Try XOR keys in a window');
    await page.keyboard.press('ArrowUp');
    await expect(js.locator('[data-act] .scr-row-name')).toHaveText('XOR key byte');
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(dash.locator('[data-act]')).toHaveCount(0);
    // a name of the project's typed: its row is picked, not a template over it that has the word in its name
    await page.keyboard.type('script');
    await expect(js.getByRole('listitem').first()).toBeVisible();
    await expect(picked).toHaveText('script');
    await expect(cards.first()).toHaveAttribute('data-act', '1');
    await page.keyboard.press('Escape');
    // a script of the project found by its name and opened with Enter
    await page.keyboard.type('script2');
    await expect(cards.locator('.scr-row-name')).toHaveText(['script2']);
    await expect(picked).toHaveText('script2');
    await page.keyboard.press('Enter');
    await expect(dash).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'script2', exact: true })).toHaveAttribute('aria-selected', 'true');
    await back.click();
    await expect(filter).toHaveValue('');
  });

  await test.step('a star makes a script a favourite: it is in Favourites at the top too, and its star is the project\'s; a template has no star', async () => {
    const favs = dash.getByRole('list', { name: 'Favourites' }).getByRole('listitem');
    const favList = dash.getByRole('region', { name: 'Favourite scripts' });
    await expect(favList).toHaveCount(0);
    const star = cards.nth(1).getByRole('button', { name: 'Favourite script2', exact: true });
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(favs.locator('.scr-row-name')).toHaveText(['script2']);
    await expect(favs.first().getByRole('status')).toHaveText('Line 1: Unknown symbol "no_such_label"');
    // the templates are in their folders alone: no star on their rows
    const templates = dash.getByRole('list', { name: 'Assembler templates', exact: true });
    await expect(templates.getByRole('listitem')).toHaveCount(6);
    await expect(templates.getByRole('button', { name: /^Favourite/ })).toHaveCount(0);
    // Ctrl+Z takes the star back, as any change of the project
    await page.keyboard.press('Control+z');
    await expect(favList).toHaveCount(0);
    await star.click();
    await expect(favs.locator('.scr-row-name')).toHaveText(['script2']);
    // the star in the favourites takes the row out of them
    await favs.first().getByRole('button', { name: 'Favourite script2', exact: true }).click();
    await expect(favList).toHaveCount(0);
    await star.click();
    // the search narrows the favourites too
    await filter.fill('colours');
    await expect(favs).toHaveCount(0);
    await expect(dash).toContainText('No favourite matches "colours"');
    await filter.press('Escape');
    await expect(favs).toHaveCount(1);
  });

  await test.step('a list\'s heading folds it in, a folder\'s line closes it; the search looks in a folded list and a closed folder too; the folders stay as they were left', async () => {
    const fold = dash.getByRole('button', { name: 'Fold In this project' });
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(cards).toHaveCount(0);
    await filter.fill('script2');
    await expect(cards.locator('.scr-row-name')).toHaveText(['script2']);
    await filter.press('Escape');
    await expect(cards).toHaveCount(0);
    // the tile goes to the list and shows it again
    await tiles.nth(0).click();
    await expect(cards).toHaveCount(2);
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    // a folder of templates closed: the search opens it while something is typed
    const folder = dash.getByRole('button', { name: 'Assembler templates', exact: true });
    const templates = dash.getByRole('list', { name: 'Assembler templates', exact: true });
    await folder.click();
    await expect(folder).toHaveAttribute('aria-expanded', 'false');
    await expect(templates).toHaveCount(0);
    await filter.fill('xor chain');
    await expect(templates.locator('.scr-row-name')).toHaveText(['XOR chain']);
    await expect(folder).toBeDisabled();
    await filter.press('Escape');
    await expect(templates).toHaveCount(0);
    // the templates' tile goes to the folders at the top
    await templateFolder(page, 'Assembler');
    await dash.locator('.scr-dash-body').evaluate(b => { b.scrollTop = b.scrollHeight; });
    await tiles.nth(4).click();
    await expect(dash.getByRole('region', { name: 'Script templates' })).toBeInViewport();
    // the folders open and closed are kept: the Assembler one open, the JavaScript one closed, with the tab shown again
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(templates.getByRole('listitem')).toHaveCount(6);
    await expect(dash.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'false');
  });

  await test.step('a click on a card, and Edit, open the script in its editor; the tab shows what it showed last, its Dashboard button the dashboard', async () => {
    await cards.first().locator('.scr-row-name').click();
    await expect(dash).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'script', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(editor).toBeVisible();
    await expect(dash).toHaveCount(0);
    await back.click();
    await expect(dash).toBeVisible();
    await cards.nth(1).getByRole('button', { name: 'Edit script2' }).click();
    await expect(page.getByRole('option', { name: 'script2', exact: true })).toHaveAttribute('aria-selected', 'true');
    // the palette shows the dashboard too
    await page.keyboard.press('Control+Shift+p');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('textbox').fill('scripts dashboard');
    await expect(palette).toContainText('Show the scripts dashboard');
    await page.keyboard.press('Enter');
    await expect(dash).toBeVisible();
  });

  await test.step('the bookmark saves a script to the library: it is a card there, added to the project and removed from the library with a click', async () => {
    await cards.first().getByRole('button', { name: 'Save script to the library' }).click();
    await expect(toast(page, '"script" saved in the library')).toBeVisible();
    await expect(lib).toHaveCount(1);
    await expect(lib.first().locator('.cl-name')).toHaveText('script');
    await expect(lib.first().locator('.cl-desc')).toHaveText('Counts the four colours up by one.');
    await expect(tiles.nth(3)).toContainText('1in the library');
    // a library script's star: among the favourites with the project's, in the alphabet's order
    const favs = dash.getByRole('list', { name: 'Favourites' }).getByRole('listitem');
    await lib.first().getByRole('button', { name: 'Favourite script of the library' }).click();
    await expect(favs.locator('.scr-row-name')).toHaveText(['script', 'script2']);
    await expect(favs.first().getByRole('button', { name: 'Add script to the project' })).toBeVisible();
    await lib.first().getByRole('button', { name: 'Add script to the project' }).click();
    await expect(toast(page, '"script3" added from the library')).toBeVisible();
    await expect(page.getByRole('option', { name: 'script3', exact: true })).toHaveAttribute('aria-selected', 'true');
    await back.click();
    await expect(cards).toHaveCount(3);
    await (await libScript(page, 'script')).getByRole('button', { name: 'Remove script from the library' }).click();
    await expect(lib).toHaveCount(0);
    // (its star goes with it)
    await expect(favs.locator('.scr-row-name')).toHaveText(['script2']);
  });

  await test.step('× deletes the script and takes its change out of the program; Ctrl+Z brings both back', async () => {
    await cards.first().getByRole('button', { name: 'Delete script', exact: true }).click();
    await expect(toast(page, 'Script "script" deleted, and what it changed taken out of the program')).toBeVisible();
    await expect(cards).toHaveCount(2);
    await expect(tiles.nth(1)).toHaveText('0bytes changed in the programby no script');
    await page.keyboard.press('Control+z');
    await expect(cards).toHaveCount(3);
    await expect(cards.first().getByRole('status')).toHaveText('4 bytes changed in the program');
  });
});

test('a script running: the Scripts tab has a spinner while it runs, also while another tab is shown, and none after', async ({ page }) => {
  await waitForListing(page);
  const scriptsTab = page.getByRole('tab', { name: 'Scripts', exact: true });
  await scriptsTab.click();
  await page.getByRole('region', { name: 'Scripts dashboard' }).getByRole('button', { name: 'New JavaScript script' }).click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  // (a run of about three seconds)
  await page.keyboard.insertText('const t = Date.now();\nwhile (Date.now() - t < 3000) { }\n');
  await expect(scriptsTab).not.toHaveAttribute('aria-busy');
  await expect(scriptsTab.locator('.tab-busy')).toHaveCount(0);
  await page.locator('button.scr-run').click();
  await expect(scriptsTab).toHaveAttribute('aria-busy', 'true');
  await expect(scriptsTab.locator('.tab-busy')).toBeVisible();
  await expect(scriptsTab).toHaveAttribute('title', 'Scripts: a script is running…');
  await page.getByRole('tab', { name: 'Listing', exact: true }).click();
  await expect(scriptsTab).toHaveAttribute('aria-busy', 'true');
  await expect(scriptsTab.locator('.tab-busy')).toBeVisible();
  // the run over: the tab as before
  await expect(scriptsTab).not.toHaveAttribute('aria-busy', { timeout: 20_000 });
  await expect(scriptsTab.locator('.tab-busy')).toHaveCount(0);
  await expect(scriptsTab).toHaveAttribute('title', 'Scripts');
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
  const row = page.getByRole('region', { name: 'Scripts dashboard' }).getByRole('list', { name: 'Scripts in the project' }).getByRole('listitem').first();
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
    // the dashboard's card says it, with the shield
    await page.getByRole('tab', { name: 'Scripts', exact: true }).click();
    await page.getByRole('button', { name: 'Scripts dashboard' }).click();
    await expect(row).toContainText('safe mode: 4 bytes would change');
    await expect(row.locator('.scr-safe-ico')).toBeVisible();
  });

  await test.step('Write into the program runs it once more and puts the change in; safe mode stays on', async () => {
    await row.getByRole('button', { name: 'Edit script' }).click();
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
    await (await libScript(page, 'script')).getByRole('button', { name: 'Remove script from the library' }).click();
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
    await (await libScript(page, 'script')).getByRole('button', { name: 'Remove script from the library' }).click();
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

test('scripts: templates that decrypt and encrypt have a folder of their own on the dashboard and in the editor\'s list, the same folder in both; a copy comes with its scratchpad and decrypts the program\'s bytes into it', async ({ app, page }) => {
  await waitForListing(page);
  const prg = join(repoDir, 'fixtures/prg/raster-demo.prg');
  await stubDialogs(app, { open: [prg] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const list = page.getByRole('list', { name: 'Assembler templates', exact: true });
  const fold = page.getByRole('button', { name: 'Assembler templates', exact: true });

  await test.step('the dashboard has the templates in their folder as rows in the alphabet\'s order, each with what it does and where it was seen', async () => {
    await expect(page.getByRole('region', { name: 'Scripts dashboard' })).toBeVisible();
    await templateFolder(page, 'Assembler');
    await expect(list.getByRole('listitem').locator('.scr-row-name')).toHaveText(['Add/subtract', 'Several steps', 'XOR chain', 'XOR key byte', 'XOR key string', 'XOR rolling']);
    await expect(list.getByRole('listitem').nth(3).locator('.scr-row-about')).toHaveText(/^Every byte EORed with one key byte/);
    await expect(list.getByRole('listitem').nth(3)).toHaveAttribute('title', /^Every byte EORed with one key byte[\s\S]*Seen in/);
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

  await test.step('the editor\'s list has the same folders under the library, no tabs, the Assembler one open as on the dashboard, in the alphabet\'s order; closed, it stays closed, on the dashboard too', async () => {
    const editorList = page.locator('.scr-list');
    await expect(editorList.locator('.scr-tpl-fold')).toHaveText(['JavaScript78', 'Python78', 'Assembler6']);
    await expect(editorList.getByRole('tablist')).toHaveCount(0);
    await expect(editorList.getByRole('button', { name: 'JavaScript templates', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(list.getByRole('listitem')).toHaveText(['Add/subtract', 'Several steps', 'XOR chain', 'XOR key byte', 'XOR key string', 'XOR rolling']);
    await expect(list.getByRole('listitem').nth(3)).toHaveAttribute('title', /^Every byte EORed with one key byte[\s\S]*Seen in/);
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(list).toHaveCount(0);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(list).toHaveCount(0);
    // the dashboard's folder is the same one: closed there too, and opened there it is open in the editor's list
    const dash = page.getByRole('region', { name: 'Scripts dashboard' });
    await page.getByRole('button', { name: 'Scripts dashboard' }).click();
    await expect(dash.getByRole('button', { name: 'Assembler templates', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await dash.getByRole('button', { name: 'Assembler templates', exact: true }).click();
    await dash.getByRole('button', { name: 'Edit xor_key' }).click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(list.getByRole('listitem')).toHaveCount(6);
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
  await (await templateFolder(page, 'Assembler')).getByRole('button', { name: 'Add the template XOR key byte to the project' }).click();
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
    await templateFolder(page, 'Python');
    await expect(page.getByRole('list', { name: 'Python templates' }).getByRole('listitem')).toHaveCount(78);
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
    await templateFolder(page, 'Assembler');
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
    // (a script added by itself is not opened: the tab shows the dashboard, whose card says how it starts and what it did)
    const cards = page.getByRole('region', { name: 'Scripts dashboard' }).getByRole('list', { name: 'Scripts in the project' }).getByRole('listitem');
    await expect(cards.locator('.scr-row-name')).toHaveText(['unscramble']);
    await expect(cards.first().locator('.scr-chip', { hasText: 'after a load' })).toBeVisible();
    await expect(cards.first().getByRole('status')).toHaveText('32 bytes changed in the program');
    await cards.first().getByRole('button', { name: 'Edit unscramble' }).click();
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
    await templateFolder(page, 'JavaScript');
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
    // the way back stands at the left, not under the window's own close button at the right
    await panel.getByRole('button', { name: 'Show the screen large' }).click();
    const back = large.getByRole('button', { name: 'Close the large screen' });
    await expect(back).toHaveText('Back');
    const at = await back.boundingBox(), win = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    expect(at!.x + at!.width).toBeLessThan(win.width / 4);
    await back.click();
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

  await test.step('the dashboard\'s Guide button, the palette and Shift+F1 outside the code open it in the Scripts tab', async () => {
    await guide.getByRole('button', { name: 'Close the guide' }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await page.getByRole('tab', { name: 'Scripts', exact: true }).click();
    await page.getByRole('button', { name: 'Scripts dashboard' }).click();
    await page.getByRole('region', { name: 'Scripts dashboard' }).getByRole('button', { name: 'Guide' }).click();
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
  await playMusicIn(page, 'vice');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run').click();

  await test.step('the template lists the program\'s music and makes a .sid file of it', async () => {
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'JavaScript');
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
    await templateFolder(page, 'Python');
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

test('scripts: a 6510 script\'s own names in its editor: a .var, a constant and a label are said by the hover with what each is and its line, suggested where a name goes, and a spot of the watch list is typed with a .var', async ({ app, page }) => {
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/prg/raster-demo.prg')] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded raster-demo.prg at $0801')).toBeVisible();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(['.var zvar = $fb', '.const COLOR = 5', 'begin:  lda #COLOR', '        sta $d020', '        inc zvar', '        jmp begin'].join('\n'));
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  /** the hover on the last character of line `n` (Ctrl+K Ctrl+I, as the pointer) */
  const hoverEnd = async (n: number) => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Control+i');
    return page.locator('.monaco-hover:not(.hidden)');
  };

  await test.step('the hover: the .var with its value, its line and that the value is the last; the constant; the label', async () => {
    await expect(async () => {
      await page.keyboard.press('Escape');
      const h = await hoverEnd(5);
      await expect(h).toContainText('zvar — $00fb', { timeout: 2000 });
      await expect(h).toContainText('a .var of the script · line 1', { timeout: 2000 });
      await expect(h).toContainText('the value it has as the assembly ends', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(async () => {
      await page.keyboard.press('Escape');
      const h = await hoverEnd(3);
      await expect(h).toContainText('COLOR — $0005', { timeout: 2000 });
      await expect(h).toContainText('a constant of the script · line 2', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(async () => {
      await page.keyboard.press('Escape');
      const h = await hoverEnd(6);
      await expect(h).toContainText('begin — $', { timeout: 2000 });
      await expect(h).toContainText('a label of the script · line 3', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await page.keyboard.press('Escape');
  });

  await test.step('the suggestions: zv in an operand gives the .var, with its value and what it is; Tab takes it', async () => {
    const focused = page.locator('.monaco-editor .suggest-widget.visible .monaco-list-row.focused');
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    for (let i = 1; i < 5; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('dec zv');
    await expect(focused.locator('.label-name')).toHaveText('zvar');
    await expect(focused).toHaveAttribute('aria-label', /\$00fb · a \.var of the script · line 1/);
    await page.keyboard.press('Tab');
    await expect(editor.locator('.view-line', { hasText: /^\s*dec\szvar$/ })).toHaveCount(1);
    await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  });

  await test.step('the watch list: a spot typed with the .var and + 1 is the byte after it', async () => {
    await outTab(page, 'Watch');
    const section = page.getByRole('region', { name: 'Watch' });
    await section.getByLabel('Watch address').fill('zvar+1');
    await section.getByRole('button', { name: 'Watch', exact: true }).click();
    const row = section.getByRole('list', { name: 'Watch' }).getByRole('listitem').filter({ has: page.locator('.wl-name', { hasText: /^zvar\+1$/ }) });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.wl-addr')).toHaveText(/^\$(00)?fc$/);
  });
});
