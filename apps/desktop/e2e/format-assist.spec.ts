/* Format assist in an Assembler project (spec 10.7, Format assist): Return lays out the line typed by the rules of
 * Settings → Format assist, the Format button turns it on and off, and its menu lays out a whole file. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statusBar, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

test('format assist in the Assembler: Return lays out the line typed by the rules (label, code, comment at their columns, lower case), Ctrl+Z takes a layout back, the rules are set in Settings with a sample, and the Format menu lays out the whole file', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'fmt');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), bar = page.locator('.asm-toolbar'), menu = page.getByRole('menu');
  const assist = bar.getByRole('button', { name: 'Format assist', exact: true });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const toEnd = async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
  };
  /** a line typed where the caret is, and Return */
  const line = async (text: string) => { await page.keyboard.type(text); await page.keyboard.press('Enter'); };

  await test.step('off as the app comes: a line stays as it is typed', async () => {
    await expect(assist).toHaveAttribute('aria-pressed', 'false');
    await toEnd();
    await line('start: LDA #$0E // light blue');
    await expect.poll(disk).toBe('BasicUpstart2(start)\nstart: LDA #$0E // light blue\n');
  });

  await test.step('on: Return puts the label, the code and the comment at their columns, and the new line starts at the code column', async () => {
    await assist.click();
    await expect(assist).toHaveAttribute('aria-pressed', 'true');
    await expect(assist).toHaveAttribute('title', /^Format assist is on/);
    await toEnd();
    // (the line left off is laid out by the next Return typed on it)
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect.poll(disk).toContain('start:  lda #$0E                        // light blue\n');
    // typed straight on: the code falls in at the code column, a label typed there moves out to the left
    await line('sta $d020');
    await line('loop: INC $d021 // flash');
    await line('.byte 1,2');
    await line('// a note');
    await line('jmp loop');
    await expect.poll(disk).toContain([
      'start:  lda #$0E                        // light blue',
      '        sta $d020',
      'loop:   inc $d021                       // flash',
      '        .byte 1,2',
      '        // a note',
      '        jmp loop',
      '',
    ].join('\n'));
    await shot(page, '95-format-assist');
  });

  await test.step('a block: the macro at the label column, its code at the code column, the } the editor put under it at its own', async () => {
    await page.keyboard.type('.macro Wait(n) {');
    await page.keyboard.press('Enter');
    await line('ldy #n');
    await line('!: dey');
    await page.keyboard.type('bne !-');
    await expect.poll(disk).toContain('.macro Wait(n) {\n        ldy #n\n!:      dey\n        bne !-\n}');
  });

  await test.step('Ctrl+Z takes the layout back and leaves the new line; Shift+Alt+F lays the file out', async () => {
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await line('RTS');
    await expect.poll(disk).toMatch(/\n {8}rts\n/);
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toMatch(/\n\s*RTS\n/);
    const lines = disk().split('\n').length;
    await page.keyboard.press('Shift+Alt+f');
    // (the line in capitals, and the white space the caret's empty line starts with)
    await expect(toast(page, /^main\.asm: 2 lines laid out by the rules/)).toBeVisible();
    await expect.poll(disk).toMatch(/\n {8}rts\n/);
    expect(disk().split('\n').length).toBe(lines);
    // (laid out already: said, and nothing changed)
    await page.keyboard.press('Shift+Alt+f');
    await expect(toast(page, 'main.asm is laid out by the rules already')).toBeVisible();
  });

  await test.step('the rules in Settings → Format assist, with a sample that follows them; the Format menu lays out the whole file by them', async () => {
    const more = bar.getByRole('button', { name: 'Format the source' });
    await more.click();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Format assist: Return lays out the line by the rules/ })).toHaveAttribute('aria-checked', 'true');
    await menu.getByRole('menuitem', { name: /^The rules…/ }).click();
    const set = page.getByRole('dialog', { name: 'Settings' });
    await expect(set.getByRole('tab', { name: 'Format assist' })).toHaveAttribute('aria-selected', 'true');
    await expect(set.getByRole('heading', { level: 3 })).toHaveText(['Columns', 'Labels, directives and comments', 'Writing', 'A sample by these rules']);
    await expect(set.getByLabel('Lay out each line as I press Return')).toBeChecked();
    const sample = set.getByLabel('A sample laid out by the rules');
    await expect(sample).toContainText('start:  lda #$0E                        // light blue\n        sta BORDER\n');
    await set.getByLabel('Code column', { exact: true }).selectOption('4');
    await set.getByLabel('Comment column', { exact: true }).selectOption('24');
    await set.getByLabel('A label with code after it', { exact: true }).selectOption('own');
    await set.getByLabel('Hex digits', { exact: true }).selectOption('lower');
    await expect(sample).toContainText('start:\n    lda #$0e            // light blue\n    sta BORDER\n');
    await expect(sample).toContainText('.macro Wait(n) {\n    ldy #n\n!:\n    dey\n    bne !-\n    .if (n>9) {\n        nop\n    }\n}');
    await shot(page, '96-format-assist-rules');
    await set.getByRole('button', { name: 'Save settings' }).click();
    await expect(set).toBeHidden();

    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await more.click();
    await menu.getByRole('menuitem', { name: /^Format the whole file now/ }).click();
    await expect(toast(page, /^main\.asm: 9 lines laid out by the rules/)).toBeVisible();
    await expect.poll(disk).toBe([
      'BasicUpstart2(start)',
      'start:',
      '    lda #$0e            // light blue',
      '    sta $d020',
      'loop:',
      '    inc $d021           // flash',
      '    .byte 1,2',
      '        // a note',
      '    jmp loop',
      '.macro Wait(n) {',
      '    ldy #n',
      '!:',
      '    dey',
      '    bne !-',
      '}',
      '',
      '    rts',
      '',
    ].join('\n'));
    // the program is the one it was: only the layout changed
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await shot(page, '97-format-assist-file');
  });

  await test.step('off again from Settings: Return leaves the line as typed', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const set = page.getByRole('dialog', { name: 'Settings' });
    await set.getByRole('tab', { name: 'Format assist' }).click();
    await set.getByLabel('Lay out each line as I press Return').uncheck();
    await set.getByRole('button', { name: 'Save settings' }).click();
    await expect(set).toBeHidden();
    await expect(assist).toHaveAttribute('aria-pressed', 'false');
    await toEnd();
    await page.keyboard.press('Home');
    await line('x: NOP');
    await expect.poll(disk).toMatch(/\nx: NOP\n/);
  });
});

test('format assist in 64tass: labels without a colon at the label column, the code at its column, a block indented', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'fmt64');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), '; a 64tass source\n        * = $1000\nstart   rts\n');
  // (on from the start: kept by the app)
  await page.evaluate(() => localStorage.setItem('kr.formatAssist', 'true'));
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  await expect(statusBar(page)).toContainText('64tass');
  const editor = page.locator('.scr-editor');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  await expect(page.locator('.asm-toolbar').getByRole('button', { name: 'Format assist', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  for (const text of ['loop LDA #1 ; one', 'sta $d020', 'border = $d020', 'irq .proc', 'pha', '.pend']) { await page.keyboard.type(text); await page.keyboard.press('Enter'); }
  await expect.poll(disk).toContain([
    'loop    lda #1                          ; one',
    '        sta $d020',
    'border = $d020',
    'irq     .proc',
    '            pha',
    '        .pend',
    '',
  ].join('\n'));
});
