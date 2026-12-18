/* The list of breakpoints of an Assembler project (spec 13.2e, 13.2f and 13.2g in an Assembler project): a tab under
 * the code with the breakpoints on lines of the sources, the watchpoints on memory (by label, following it) and the
 * watched squares of the C64's screen; each named, switched off, given a condition, removed; the Assembler's debugger
 * stops at them. The folder is the test's own. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { closeApp, expect, launchApp, test } from './fixtures';
import { asmRunsIn, screenView, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)', 'start:  ldx #0', 'loop:   inx', '        stx score', '        lda table,x', '        cpx #3', '        bne loop',
  '        lda #$39', '        sta $0427', '        rts', 'score:  .byte 0', 'table:  .byte 1,2,3,4', '',
].join('\n');

test('the Breakpoints tab of an Assembler project: breakpoints on lines named, switched off and given a condition, watchpoints on labels that follow them, a watched square of the screen; the debugger stops at each', async ({ workDir: work, app, page }) => {
  test.setTimeout(240_000);
  const vice = 'C:\\C64\\VICE';
  const roms = !!process.env.C64_ROMS || (() => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } })();
  const dir = join(work, 'breaks');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect(page.locator('.scr-check')).toContainText('starts at $080e');
  const saved = () => JSON.parse(readFileSync(join(dir, 'breaks.mimir.json'), 'utf8')).asm;

  const editor = page.locator('.scr-editor').first();
  const tab = page.getByRole('tab', { name: /^Breakpoints/ });
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const rows = table.locator('tbody tr');
  const row = (key: string) => table.locator(`tbody tr[data-key="${key}"]`);
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), place = list.getByRole('textbox', { name: 'Address of the new stop' });
  const add = async (k: string, text: string) => { await kind.selectOption(k); await place.fill(text); await place.press('Enter'); };
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const tools = page.getByRole('group', { name: 'Debugging' });
  const cont = tools.getByRole('button', { name: /^Continue/ });
  const SCORE = 'a2081-2082', TABLE = 'a2082-2086';
  const glyphClick = async (line: number) => {
    const box = await editor.locator('.line-numbers', { hasText: new RegExp(`^${line}$`) }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  };

  await test.step('Ctrl+Alt+B opens the list under the code; a click in the margin puts a breakpoint in it, by its file and line', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Alt+b');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(list).toContainText('No breakpoints or watchpoints yet');
    await glyphClick(4);
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await expect(rows).toHaveCount(1);
    await expect(row('lmain.asm:4')).toContainText('main.asm:4');
    await expect(row('lmain.asm:4')).toContainText('$0811');
    await expect(row('lmain.asm:4')).toContainText('stx score');
    await expect(tab).toContainText('1');
    // a name of its own
    await row('lmain.asm:4').getByRole('button', { name: 'Give the breakpoint at main.asm:4 a name' }).click();
    const field = list.getByRole('textbox', { name: 'Name of the breakpoint at main.asm:4' });
    await field.fill('Store');
    await field.press('Enter');
    await expect(row('lmain.asm:4').getByRole('button', { name: 'Name of the breakpoint at main.asm:4: Store' })).toBeVisible();
  });

  await test.step('a breakpoint typed into the list: a label of the program, or a file and a line; what cannot be one is said', async () => {
    await add('code', 'nowhere');
    await expect(list.getByRole('alert')).toContainText('The program has no label named nowhere');
    await add('code', 'main.asm:99');
    await expect(list.getByRole('alert')).toContainText('main.asm has 13 lines');
    await add('code', 'loop');
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(row('lmain.asm:3')).toContainText('loop · $0810');
    await expect(editor.locator('.scr-bp')).toHaveCount(2);
    await add('code', 'main.asm:3');
    await expect(list.getByRole('alert')).toContainText('There is already a breakpoint on main.asm:3');
    // switched off: a ring in the margin, and the run goes past it
    await row('lmain.asm:3').getByRole('checkbox', { name: 'the breakpoint at main.asm:3 is on' }).uncheck();
    await expect(editor.locator('.scr-bp.scr-bp-off')).toHaveCount(1);
    await row('lmain.asm:4').getByRole('checkbox', { name: 'the breakpoint at main.asm:4 is on' }).uncheck();
    await expect(editor.locator('.scr-bp.scr-bp-off')).toHaveCount(2);
  });

  await test.step('watchpoints by label: on a write to score, on a read of four bytes of table; kept in the project file', async () => {
    await add('write', 'lives');
    await expect(list.getByRole('alert')).toContainText('The program has no label, constant or .var named lives');
    await add('write', 'score');
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(row(SCORE).getByRole('combobox', { name: 'What stops at score' })).toHaveValue('write');
    await expect(row(SCORE)).toContainText('$0821');
    await expect(row(SCORE).locator('.break-value .break-byte')).toHaveText(['00']);
    await add('read', 'table,4');
    await expect(row(TABLE).getByRole('combobox', { name: 'What stops at table,4' })).toHaveValue('read');
    await expect(row(TABLE)).toContainText('$0822-$0825');
    await expect(row(TABLE).locator('.break-value .break-byte')).toHaveText(['01', '02', '03', '04']);
    await add('write', 'score');
    await expect(list.getByRole('alert')).toContainText('stops on score when it is written already');
    await expect(rows).toHaveCount(4);
    await expect.poll(() => saved().watchpoints).toEqual([{ at: 'score', on: 'write' }, { at: 'table', len: 4, on: 'read' }]);
    await row(TABLE).getByRole('checkbox', { name: 'the watchpoint on table,4 is on' }).uncheck();
    await expect.poll(() => saved().watchpoints[1]).toEqual({ at: 'table', len: 4, on: 'read', off: true });
  });

  await test.step('Debug: Continue stops before the instruction that writes score; on a change, after it, with what it was and is', async () => {
    await asmRunsIn(page, 'memory');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2');
    await cont.click();
    await expect(status).toContainText('main.asm line 4');
    await expect(dbgPanel).toContainText('Stopped before it writes score ($0821): the watchpoint on score stops the run when it is written');
    await expect(row(SCORE).locator('.break-value .break-byte')).toHaveText(['00']);
    await expect(row(SCORE)).toHaveClass(/\bhere\b/);
    // on a change: the run stops after the write that changed it
    await row(SCORE).getByRole('combobox', { name: 'What stops at score' }).selectOption('change');
    await expect.poll(() => saved().watchpoints[0]).toEqual({ at: 'score', on: 'change' });
    await cont.click();
    await expect(status).toContainText('main.asm line 5');
    await expect(dbgPanel).toContainText('Stopped after $0811 (main.asm line 4) wrote score ($0821): it was $00 and is $01 now. The watchpoint on score stops the run when its value changes');
    await expect(row(SCORE).locator('.break-value .break-byte')).toHaveText(['01']);
    await row(SCORE).getByRole('combobox', { name: 'What stops at score' }).selectOption('write');
  });

  await test.step('a condition on the watchpoint: the run stops at the write that makes it hold', async () => {
    await row(SCORE).getByRole('button', { name: 'Condition of the watchpoint on score' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Watchpoint condition: score');
    await dialog.getByLabel('Stop when').fill('value ==');
    await expect(dialog.getByRole('alert')).toContainText('The condition ends where a value is expected');
    await dialog.getByLabel('Stop when').fill('value == 3');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(row(SCORE)).toContainText('when value == 3');
    await cont.click();
    await expect(dbgPanel).toContainText('it was $02 and is $03 now');
    await expect(dbgPanel).toContainText('stops the run when it is written, when value == 3');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$03');
  });

  await test.step('a read: with the watchpoint on table on, a new run stops before the instruction that reads one of its bytes', async () => {
    await row(SCORE).getByRole('checkbox', { name: 'the watchpoint on score is on' }).uncheck();
    await row(TABLE).getByRole('checkbox', { name: 'the watchpoint on table,4 is on' }).check();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2');
    await cont.click();
    await expect(status).toContainText('main.asm line 5');
    await expect(dbgPanel).toContainText('Stopped before it reads $0823 (main.asm line 12): the watchpoint on table,4 stops the run when it is read');
    await expect(row(TABLE)).toHaveClass(/\bhere\b/);
    await row(TABLE).getByRole('checkbox', { name: 'the watchpoint on table,4 is on' }).uncheck();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
  });

  await test.step('a condition on a line\'s breakpoint: Continue stops there when it holds, the panel says its name and condition', async () => {
    await row('lmain.asm:4').getByRole('checkbox', { name: 'the breakpoint at main.asm:4 is on' }).check();
    await row('lmain.asm:4').getByRole('button', { name: 'Condition of the breakpoint at main.asm:4' }).click();
    const dialog = page.getByRole('dialog', { name: 'Breakpoint condition: main.asm:4' });
    await expect(dialog).toContainText('main.asm line 4 ($0811)');
    await dialog.getByLabel('Stop when').fill('x == 2');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(row('lmain.asm:4')).toContainText('when x == 2');
    await expect(editor.locator('.scr-bp.scr-bp-cond')).toHaveCount(1);
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2');
    await cont.click();
    await expect(status).toContainText('main.asm line 4');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$02');
    await expect(dbgPanel).toContainText('Stopped at the breakpoint on “Store”, main.asm line 4 (when x == 2)');
    await expect(row('lmain.asm:4')).toHaveClass(/\bhere\b/);
    await shot(page, 'asm-breaks-1-list');
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
  });

  await test.step('a line put in above: the breakpoints move with their lines, the watchpoints follow their labels', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('nop');
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await expect(row('lmain.asm:5')).toContainText('$0812');
    await expect(row('lmain.asm:5').getByRole('button', { name: 'Name of the breakpoint at main.asm:5: Store' })).toBeVisible();
    await expect(row('lmain.asm:4')).toContainText('loop · $0811');
    await expect(row('a2082-2083').getByRole('combobox', { name: 'What stops at score' })).toHaveValue('write');
    await expect(row('a2082-2083')).toContainText('$0822');
    await expect(row('a2083-2087')).toContainText('$0823-$0826');
    await expect(rows).toHaveCount(4);
  });

  // (the whole C64 needs VICE's ROMs)
  if (roms) await test.step('a watched square of the screen in the whole C64: marked on the picture, a row of the list, the run stops after the write in it', async () => {
    await row('lmain.asm:5').getByRole('checkbox', { name: 'the breakpoint at main.asm:5 is on' }).uncheck();
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    const screen = page.getByRole('region', { name: 'C64 screen' });
    const pic = screen.locator('.c64s-pic').first();
    await screenView(screen, 'Mark a square to watch', true);
    const b = (await pic.boundingBox())!;
    const p = { x: b.x + (32 + 8 * 39 + 4) * b.width / 384, y: b.y + (35 + 4) * b.height / 272 };
    await page.mouse.move(p.x, p.y);
    await expect(screen.getByRole('group', { name: 'Click: watch the square at column 39, row 0' })).toBeVisible();
    await page.mouse.click(p.x, p.y);
    await expect(toast(page, 'The square at column 39, row 0 is watched')).toBeVisible();
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0: stops the run at the write/ })).toBeVisible();
    const sq = row('s344-35');
    await expect(sq.getByRole('combobox', { name: 'What stops at the square at column 39, row 0' })).toHaveValue('write');
    await expect(rows).toHaveCount(5);
    await expect.poll(() => saved().screenStops).toEqual([{ x: 344, y: 35, on: 'write' }]);
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await cont.click();
    await expect(dbgPanel).toContainText('wrote $39 to $0427, the screen\'s byte of its character in the square at column 39, row 0', { timeout: 30_000 });
    await expect(sq).toHaveClass(/\bhere\b/);
    await shot(page, 'asm-breaks-2-square');
    await expect(screen.getByRole('group', { name: /Watched square at column 39, row 0: .* the run stopped at it/ })).toBeVisible();
    // Run back with the watchpoint on score on (its condition: value == 3): back to after the write that made it 3
    const score = row('a2082-2083'), direction = tools.getByRole('radiogroup', { name: 'Direction' });
    await sq.getByRole('checkbox', { name: 'the watched square at column 39, row 0 is on' }).uncheck();
    await score.getByRole('checkbox', { name: 'the watchpoint on score is on' }).check();
    await direction.getByRole('radio', { name: 'Backward' }).click();
    await expect(direction.getByRole('radio', { name: 'Backward' })).toBeChecked();
    await tools.getByRole('button', { name: /^Run back/ }).click();
    await expect(toast(page, 'the watchpoint on score ($0822), after the instruction that wrote it')).toBeVisible({ timeout: 30_000 });
    await expect(status).toContainText('main.asm line 6');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$03');
    await expect(dbgPanel).toContainText('Stopped after $0812 (main.asm line 5) wrote score ($0822): it was $02 and is $03 now');
    await expect(score).toHaveClass(/\bhere\b/);
    await direction.getByRole('radio', { name: 'Forward' }).click();
    await expect(direction.getByRole('radio', { name: 'Forward' })).toBeChecked();
    await score.getByRole('checkbox', { name: 'the watchpoint on score is on' }).uncheck();
    await sq.getByRole('checkbox', { name: 'the watched square at column 39, row 0 is on' }).check();
    // named and taken away in the list
    await sq.getByRole('button', { name: 'Give the watched square at column 39, row 0 a name' }).click();
    const field = list.getByRole('textbox', { name: 'Name of the watched square at column 39, row 0' });
    await field.fill('Corner');
    await field.press('Enter');
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Corner:/ })).toBeVisible();
    await sq.getByRole('button', { name: 'Remove the watched square at column 39, row 0' }).click();
    await expect(screen.getByRole('group', { name: /^Watched square at/ })).toHaveCount(0);
    await expect(rows).toHaveCount(4);
    await expect.poll(() => saved().screenStops).toBeUndefined();
    await page.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('removed in the list: the breakpoint goes from the margin, the watchpoint from the project', async () => {
    // (the whole C64 stopped leaves the output at its tab, the list: Last run is a click away; the list's tab clicked
    // again changes nothing)
    await expect(page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Last run/ })).toHaveAttribute('aria-selected', 'false');
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await row('lmain.asm:4').getByRole('button', { name: 'Remove the breakpoint at main.asm:4' }).click();
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await row('a2083-2087').getByRole('button', { name: 'Remove the watchpoint on table,4' }).click();
    await expect(rows).toHaveCount(2);
    await expect.poll(() => saved().watchpoints).toEqual([{ at: 'score', on: 'write', when: 'value == 3', off: true }]);
  });
});

test('the breakpoints on lines of an Assembler project are kept in its project file: there again after a restart, on the lines they moved to, with their names, off and conditions', async ({ workDir: work, userData, app, page }) => {
  test.setTimeout(180_000);
  const dir = join(work, 'keep');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), SOURCE);
  writeFileSync(join(dir, 'irq.asm'), ['irq:    inc $d020', '        rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const saved = () => JSON.parse(readFileSync(join(dir, 'keep.mimir.json'), 'utf8')).asm.breakpoints;
  const parts = (p: Page) => {
    const editor = p.locator('.scr-editor').first(), list = p.getByRole('region', { name: 'Breakpoints' });
    const table = list.getByRole('table', { name: 'All breakpoints' });
    return { editor, list, rows: table.locator('tbody tr'), row: (key: string) => table.locator(`tbody tr[data-key="${key}"]`),
      kind: list.getByRole('combobox', { name: 'What the new stop is' }), place: list.getByRole('textbox', { name: 'Address of the new stop' }) };
  };
  const { editor, list, rows, row, kind, place } = parts(page);
  const add = async (text: string) => { await kind.selectOption('code'); await place.fill(text); await place.press('Enter'); };

  await test.step('breakpoints set in the margin and in the list, one named with a condition, one off, one in a file that is not shown: in the project file', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Alt+b');
    const box = await editor.locator('.line-numbers', { hasText: /^4$/ }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
    await expect(rows).toHaveCount(1);
    await expect.poll(saved).toEqual([{ file: 'main.asm', line: 4 }]);
    await row('lmain.asm:4').getByRole('button', { name: 'Give the breakpoint at main.asm:4 a name' }).click();
    const field = list.getByRole('textbox', { name: 'Name of the breakpoint at main.asm:4' });
    await field.fill('Store');
    await field.press('Enter');
    await row('lmain.asm:4').getByRole('button', { name: 'Condition of the breakpoint at main.asm:4' }).click();
    const dialog = page.getByRole('dialog', { name: 'Breakpoint condition: main.asm:4' });
    await dialog.getByLabel('Stop when').fill('x == 2');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await add('loop');
    await row('lmain.asm:3').getByRole('checkbox', { name: 'the breakpoint at main.asm:3 is on' }).uncheck();
    await add('irq.asm:2');
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    await expect.poll(saved).toEqual([{ file: 'irq.asm', line: 2 }, { file: 'main.asm', line: 3, off: true }, { file: 'main.asm', line: 4, name: 'Store', when: 'x == 2' }]);
  });

  await test.step('a line put in above: the project file has the lines they moved to', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('nop');
    await expect(row('lmain.asm:5')).toContainText('$0812');
    await expect.poll(saved).toEqual([{ file: 'irq.asm', line: 2 }, { file: 'main.asm', line: 4, off: true }, { file: 'main.asm', line: 5, name: 'Store', when: 'x == 2' }]);
    // (the source is written too: the next start reads both)
    await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n')[1]).toBe('nop');
  });

  await test.step('a file renamed in the list takes its breakpoints along', async () => {
    const tree = page.getByRole('tree', { name: 'Files' });
    await tree.getByRole('treeitem', { name: 'irq.asm' }).getByRole('button', { name: 'More for irq.asm' }).click({ force: true });
    await page.getByRole('menuitem', { name: /^Rename/ }).click();
    await tree.getByLabel('New name of irq.asm').fill('raster.asm');
    await tree.getByLabel('New name of irq.asm').press('Enter');
    await expect(tree.getByRole('treeitem', { name: 'raster.asm' })).toBeVisible();
    await expect(row('lraster.asm:2')).toContainText('raster.asm:2');
    await expect(rows).toHaveCount(3);
    await expect.poll(saved).toEqual([{ file: 'main.asm', line: 4, off: true }, { file: 'main.asm', line: 5, name: 'Store', when: 'x == 2' }, { file: 'raster.asm', line: 2 }]);
  });

  await test.step('the next start: the project opens with them in the margin and in the list, and the debugger stops at the one with the condition', async () => {
    await app.close();
    const again = await launchApp(userData);
    try {
      const page2 = await again.firstWindow();
      await page2.getByRole('button', { name: 'Continue with the project keep' }).click();
      await expect(page2.locator('.scr-check')).toContainText('Ready');
      const p2 = parts(page2);
      await expect(p2.editor.locator('.scr-bp')).toHaveCount(2);
      await expect(p2.editor.locator('.scr-bp.scr-bp-off')).toHaveCount(1);
      await expect(p2.editor.locator('.scr-bp.scr-bp-cond')).toHaveCount(1);
      await p2.editor.locator('.view-lines').click();
      await expect(p2.editor.locator('.inputarea')).toBeFocused();
      await page2.keyboard.press('Control+Alt+b');
      await expect(p2.rows).toHaveCount(3);
      await expect(p2.row('lraster.asm:2')).toContainText('raster.asm:2');
      await expect(p2.row('lmain.asm:4').getByRole('checkbox', { name: 'the breakpoint at main.asm:4 is on' })).not.toBeChecked();
      await expect(p2.row('lmain.asm:5').getByRole('button', { name: 'Name of the breakpoint at main.asm:5: Store' })).toBeVisible();
      await expect(p2.row('lmain.asm:5')).toContainText('when x == 2');
      // (nothing changed: the project file is as it was)
      expect(saved()).toEqual([{ file: 'main.asm', line: 4, off: true }, { file: 'main.asm', line: 5, name: 'Store', when: 'x == 2' }, { file: 'raster.asm', line: 2 }]);
      await asmRunsIn(page2, 'memory');
      await page2.getByRole('button', { name: /^Debug/ }).click();
      const dbgPanel = page2.getByRole('complementary', { name: 'Debugger' });
      await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3');
      await page2.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: /^Continue/ }).click();
      await expect(dbgPanel).toContainText('Stopped at the breakpoint on “Store”, main.asm line 5 (when x == 2)');
      await page2.getByRole('button', { name: 'Stop' }).click();
      await expect(dbgPanel).toBeHidden();
      // taken away in the margin: gone from the project file
      // the editor comes back in the debugger's place a moment after Stop: its line is looked for once it is seen
      const lineFive = p2.editor.locator('.line-numbers', { hasText: /^5$/ });
      await expect(lineFive).toBeVisible();
      const box = await lineFive.boundingBox();
      const glyph = await p2.editor.locator('.glyph-margin').boundingBox();
      await page2.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
      await expect(p2.rows).toHaveCount(2);
      await expect.poll(saved).toEqual([{ file: 'main.asm', line: 4, off: true }, { file: 'raster.asm', line: 2 }]);
    } finally { await closeApp(again); }
  });
});

// the user, with this source: "det går inte övervaka en variabel" (the list said "The program has no label or constant
// named test")
test('a watchpoint on a .var of an Assembler project: .var test = $fb is a name of a place as a label is, the debugger stands before inc test writes it, and the watchpoint follows the value the .var has', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'varwatch');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['// test_asm', '', '', '.var test = $fb', 'BasicUpstart2(start)', '', 'start:', '        inc test', '        rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor').first(), list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' }), rows = table.locator('tbody tr');
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), place = list.getByRole('textbox', { name: 'Address of the new stop' });
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' }), status = dbgPanel.getByRole('status');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+Alt+b');

  await test.step('Stop on write, test: a row at $00fb, and nothing said to be wrong', async () => {
    await kind.selectOption('write');
    await place.fill('test');
    await place.press('Enter');
    await expect(list.getByRole('alert')).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('test');
    await expect(rows.first()).toContainText('$00fb');
    await expect.poll(() => JSON.parse(readFileSync(join(dir, 'varwatch.mimir.json'), 'utf8')).asm.watchpoints).toEqual([{ at: 'test', on: 'write' }]);
    // a name the program does not have is still said, with the .var among what it could be
    await place.fill('nothere');
    await place.press('Enter');
    await expect(list.getByRole('alert')).toContainText('The program has no label, constant or .var named nothere');
    await place.fill('');
  });

  await test.step('Debug: inc test is the first instruction, so the run stands before the write as it starts, and a step writes the byte', async () => {
    await asmRunsIn(page, 'memory');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 8');
    await expect(dbgPanel).toContainText('Stopped before it reads and writes test ($00fb): the watchpoint on test stops the run when it is written');
    await page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Breakpoints/ }).click();
    await expect(rows.first().locator('.break-value .break-byte').first()).toHaveText('00');
    // a step: the byte is written, and its row has the new value
    await page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: /^Step/ }).first().click();
    await expect(status).toContainText('main.asm line 9');
    await expect(rows.first().locator('.break-value .break-byte').first()).toHaveText('01');
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
  });

  await test.step('the .var given another value in the source: the watchpoint follows it', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('d');
    await expect(rows.first()).toContainText('$00fd');
  });
});
