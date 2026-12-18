/* Script blocks in an Assembler project (spec 10.7, Skriptblock): Insert block's kind Script puts a call of a script in
 * the source with the tables the script gave; the dialog shows what the script takes and gives, an input is a number or
 * a table of the source, and what keeps a block from doing harm: types checked, lines changed by hand not written over
 * unasked, a block whose inputs have changed said so. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)',
  'start:  ldx #0',
  '        lda sine,x',
  '        rts',
  'enemies:',
  '        .byte 80, 60, 2',
  '        .text "ghost   "',
  '        .byte 24, 120, $ff',
  '        .text "bat     "',
  '',
].join('\n');

test('a script block in the Assembler: Insert block → Script calls a script with numbers and a table of the source as its inputs and writes its tables, checked; Run again, Edit…, and lines changed by hand are not written over unasked', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sb');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const lens = (name: string | RegExp) => editor.locator('.codelens-decoration a', { hasText: name });
  /** the caret on a line of the source */
  const goLine = async (n: number) => {
    await page.keyboard.press('Control+Home');
    for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
  };
  const toEnd = async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
  };

  await test.step('the kind Script: a template\'s copy is the script, its inputs and outputs are shown with their types', async () => {
    await toEnd();
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    await expect(insert.getByRole('radio', { name: 'Script' })).toHaveAttribute('aria-checked', 'true');
    await expect(insert.getByText('No script of the project or the library declares an output yet')).toBeVisible();
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · JavaScript' });
    await expect(insert.getByText('One period of a sine wave as a table of bytes')).toBeVisible();
    const inputs = insert.getByRole('table', { name: 'Inputs' }), outputs = insert.getByRole('table', { name: 'Outputs' });
    await expect(inputs.getByRole('row')).toHaveCount(3);
    await expect(inputs.getByRole('row').nth(0)).toContainText('count');
    await expect(inputs.getByRole('row').nth(0)).toContainText('word');
    await expect(insert.getByLabel('Input count reads')).toContainText('$0100');
    await expect(insert.getByLabel('Input count reads')).toContainText('the script\'s own value');
    await expect(outputs.getByRole('row').nth(0)).toContainText('byte[count]');
    await expect(insert.getByLabel('Label of sine')).toHaveValue('sine');
    await expect(insert.getByLabel('Label of size')).toHaveValue('size');
  });

  await test.step('an input that does not fit its type stops the block before the script runs', async () => {
    await insert.getByLabel('Input count', { exact: true }).fill('70000');
    await expect(insert.getByLabel('Input count reads')).toHaveText(/count: 70000 is not a word \(0 to 65535\)/);
    await expect(insert.getByRole('button', { name: 'Run and insert' })).toBeDisabled();
    await expect(insert.getByRole('button', { name: 'Try it' })).toBeDisabled();
    // a constant of the program's by its name, an expression
    // arithmetic in a value's field is worked out, and the line under it says what it comes to
    await insert.getByLabel('Input count', { exact: true }).fill('255+23*2-(3+4)');
    await expect(insert.getByLabel('Input count reads')).toContainText('= 294 ($0126)');
    await shot(page, 'script-block-arithmetic');
    await expect(insert.getByLabel('Input count', { exact: true })).toHaveAttribute('title', /arithmetic with them: \+ - \* \/ %/);
    // (what it comes to is checked against the type as any value: a byte does not hold 294, nor a fraction)
    await insert.getByLabel('Input high', { exact: true }).fill('255+23*2-(3+4)');
    await expect(insert.getByLabel('Input high reads')).toHaveText(/high: 294 is not a byte \(0 to 255\)/);
    await insert.getByLabel('Input high', { exact: true }).fill('7/2');
    await expect(insert.getByLabel('Input high reads')).toHaveText(/7\/2 is 3\.5, and a byte is a whole number: floor\(7\/2\), round\(7\/2\) or int\(7\/2\) makes it one/);
    await insert.getByLabel('Input high', { exact: true }).fill('min(200, 50 * 2) + 10 % 3 - (1 << 0)');
    await expect(insert.getByLabel('Input high reads')).toContainText('= 100 ($64)');
    await insert.getByLabel('Input count', { exact: true }).fill('4 * 2');
    await expect(insert.getByLabel('Input count reads')).toContainText('= 8 ($0008)');
    await insert.getByLabel('Input high', { exact: true }).fill('100');
  });

  await test.step('Try it shows the lines and that the sources assemble with them; Run and insert puts them in', async () => {
    await insert.getByLabel('Label of size').fill('SINE_LEN');
    await insert.getByRole('button', { name: 'Try it' }).click();
    await expect(insert.getByLabel('The lines')).toContainText('.byte $32, $55, $64, $55, $32, $0f, $00, $0f');
    await expect(insert.getByLabel('Checked')).toHaveText(/with the block in them the sources assemble \(\d+ bytes\), and the table holds and the constant is what the script gave/);
    await expect(insert.getByLabel('The script printed')).toHaveText('8 values from 0 to 100');
    // (nothing is in the source yet)
    expect(disk()).toBe(SOURCE);
    await shot(page, 'script-block-dialog');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect(toast(page, /Inserted the script block table_sine: sine \(8 bytes\), SINE_LEN/)).toBeVisible();
    await expect.poll(disk).toContain([
      '// @script table_sine', '// @in  count = 4 * 2', '// @in  high  = 100', '// @out sine  = sine', '// @out size  = SINE_LEN',
    ].join('\n'));
    expect(disk()).toMatch(/\/\/ @generated [0-9a-f]{8} [0-9a-f]{8} - Mimir wrote the lines down to @endscript/);
    expect(disk()).toContain(['// @block data', 'sine:', '        // sine: byte[count] · the table: one period of the wave, count values', '        .byte $32, $55, $64, $55, $32, $0f, $00, $0f', '// @end'].join('\n'));
    expect(disk()).toMatch(/\.const SINE_LEN = \$08 +\/\/ size: number/);
    expect(disk()).toContain('// @endscript\n');
    // the program assembles now (lda sine,x has its table), and the block says how it stands over its first line
    await expect(lens('Run again')).toBeVisible();
    await expect(lens('as its script and inputs make it')).toBeVisible();
  });

  await test.step('Edit… shows the block as the source has it; a changed input and Run and update write its lines anew', async () => {
    await lens('Edit…').click();
    await expect(own.getByLabel('Script', { exact: true })).toHaveValue('table_sine');
    await expect(own.getByLabel('Input count', { exact: true })).toHaveValue('4 * 2');
    await expect(own.getByLabel('Label of size')).toHaveValue('SINE_LEN');
    await own.getByLabel('Input count', { exact: true }).fill('4');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain('        .byte $32, $64, $32, $00\n');
    expect(disk()).toContain('// @in  count = 4\n');
    expect(disk().match(/@script/g)).toHaveLength(1);
    // one step of the undo takes the update back, one more the block
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toContain('.byte $32, $55, $64, $55, $32, $0f, $00, $0f');
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(disk).toContain('        .byte $32, $64, $32, $00\n');
  });

  await test.step('mixed types: records of the source\'s own table are the input, sorted records, texts and low/high tables the outputs', async () => {
    await toEnd();
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Records sorted, for a script block · JavaScript' });
    await expect(insert.getByRole('table', { name: 'Inputs' }).getByRole('row').nth(0)).toContainText('{ x: byte, y: byte, speed: sbyte, name: textsc[8] }[]');
    // the tables of the source are offered: the one with the records, by its label
    await expect(insert.getByLabel('A table for records').locator('option')).toHaveText(['From a table…', /^start · \$08[0-9a-f]{2} · /, /^enemies · \$08[0-9a-f]{2} · 22 bytes$/, /^sine · \$08[0-9a-f]{2} · 4 bytes$/].slice(0, 1).concat([/^enemies · \$08[0-9a-f]{2} · 22 bytes$/, /^sine · \$08[0-9a-f]{2} · 4 bytes$/]));
    await insert.getByLabel('A table for records').selectOption('enemies');
    await expect(insert.getByLabel('Input records', { exact: true })).toHaveValue('enemies');
    await expect(insert.getByLabel('Input records reads')).toContainText('2 records');
    await expect(insert.getByLabel('Input records reads')).toHaveText(/read from enemies \(\$08[0-9a-f]{2}, 22 bytes\)/);
    // a table that is not whole records is refused
    await insert.getByLabel('Input records', { exact: true }).fill('enemies+1');
    await expect(insert.getByLabel('Input records reads')).toHaveText(/not a whole number of 11-byte records/);
    await insert.getByLabel('Input records', { exact: true }).fill('enemies');
    // a label the sources have already is refused
    await insert.getByLabel('Label of sorted').fill('start');
    await expect(insert.getByRole('alert')).toContainText('the output sorted: the sources have the name start already (main.asm line 2)');
    await insert.getByLabel('Label of sorted').fill('by_x');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect.poll(disk).toContain(['// @script table_records', '// @in  records = enemies', '// @out sorted  = by_x', '// @out names   = names', '// @out starts  = starts'].join('\n'));
    expect(disk()).toContain([
      'by_x:',
      '        // sorted: { x: byte, y: byte, speed: sbyte, name: textsc[8] }[] · the records, sorted',
      '        .byte $18, $78, $ff                     // 0: x, y, speed',
      '        .byte $02, $01, $14, $20, $20, $20, $20, $20  //    name "BAT     "',
      '        .byte $50, $3c, $02                     // 1: x, y, speed',
      '        .byte $07, $08, $0f, $13, $14, $20, $20, $20  //    name "GHOST   "',
    ].join('\n'));
    expect(disk()).toContain(['names:', '        // names: textsc zero[] · their names, each ended by a 0', '        .encoding "screencode_upper"', '        .text "BAT"'].join('\n'));
    expect(disk()).toContain(['starts_lo:', '        // starts: word[] lohi · where each name starts in names, counted from its first byte', '        .byte <$0000, <$0004', 'starts_hi:', '        .byte >$0000, >$0004'].join('\n'));
    await expect(lens('Run again')).toHaveCount(2);
    await shot(page, 'script-block-source');
  });

  await test.step('the table the block reads is changed: the block says so, and Run again writes its lines anew', async () => {
    // line 6 of the source: the ghost's x, 80 → 8
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
    // (Home: the line's first character; six on is the value after ".byte ")
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Delete');
    await page.keyboard.type('8');
    await expect.poll(disk).toContain('        .byte 8, 60, 2\n');
    // (the editor draws the lenses of the lines it shows: the caret on the block's first line shows its lens)
    await goLine(disk().split('\n').findIndex(l => l.includes('@script table_records')) + 1);
    await expect(lens('its script or an input has changed: run it again')).toHaveCount(1);
    await lens('Run again').last().click();
    await expect(toast(page, /Updated the script block table_records/)).toBeVisible();
    await expect.poll(disk).toContain('        .byte $08, $3c, $02                     // 0: x, y, speed');
    expect(disk()).toContain(['        .text "GHOST"', '        .byte 0                                 // the end of the text', '        .text "BAT"'].join('\n'));
    await expect(lens('its script or an input has changed: run it again')).toHaveCount(0);
    await expect(lens('as its script and inputs make it').last()).toBeVisible();
  });

  await test.step('a line of the block changed by hand: Run again does not write over it, the block\'s dialog asks first', async () => {
    const before = disk();
    // the sine block's .byte line: a value changed by hand
    const at = before.split('\n').findIndex(l => l.includes('.byte $32, $64, $32, $00')) + 1;
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    for (let i = 1; i < at; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('1');
    await expect.poll(disk).toContain('        .byte $32, $64, $32, $01\n');
    await expect(lens('its lines were changed by hand')).toHaveCount(1);
    await lens('Run again').first().click();
    await expect(own).toBeVisible();
    await expect(toast(page, /were changed by hand since the script wrote them/)).toBeVisible();
    await expect(own.getByRole('button', { name: 'Run and update' })).toBeDisabled();
    expect(disk()).toContain('        .byte $32, $64, $32, $01\n');
    await own.getByLabel(/were changed by hand since the script wrote them: write over them/).check();
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain('        .byte $32, $64, $32, $00\n');
    await expect(lens('its lines were changed by hand')).toHaveCount(0);
    await expect(lens('as its script and inputs make it').first()).toBeVisible();
  });
});

test('a script block with a script in Python: the same block, the script run in Python', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sbpy');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n.const STEPS = 8\nstart:  rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), insert = page.getByRole('dialog', { name: 'Insert block' });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await insert.getByRole('radio', { name: 'Script' }).click();
  await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · Python' });
  // an input by a constant of the program's
  await insert.getByLabel('Input count', { exact: true }).fill('STEPS');
  await expect(insert.getByLabel('Input count reads')).toContainText('$0008');
  await insert.getByLabel('Input high', { exact: true }).fill('100');
  await insert.getByRole('button', { name: 'Run and insert' }).click();
  // (Python is loaded the first time: some seconds)
  await expect(insert).toBeHidden({ timeout: 60_000 });
  await expect.poll(disk).toContain(['// @script table_sine', '// @in  count = STEPS', '// @in  high  = 100', '// @out sine  = sine', '// @out size  = size'].join('\n'));
  expect(disk()).toContain('        .byte $32, $55, $64, $55, $32, $0f, $00, $0f\n');
  // the constant the block reads is changed: the block says it is not as its inputs make it
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('4');
  await expect.poll(disk).toContain('.const STEPS = 4\n');
  await expect(editor.locator('.codelens-decoration a', { hasText: 'its script or an input has changed: run it again' })).toHaveCount(1);
  await editor.locator('.codelens-decoration a', { hasText: 'Run again' }).click();
  await expect(toast(page, /Updated the script block table_sine: sine \(4 bytes\)/)).toBeVisible({ timeout: 60_000 });
  await expect.poll(disk).toContain('        .byte $32, $64, $32, $00\n');
  await shot(page, 'script-block-python');
});

test('a script block whose script gives code: its lines and bytes are written as assembler code under the block\'s label, checked in the program', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sbcode');
  mkdirSync(dir);
  // (the source calls the code the block is to write: it does not assemble until the block is in)
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:  jsr copy\n        rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const lens = (name: string | RegExp) => editor.locator('.codelens-decoration a', { hasText: name });
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await insert.getByRole('radio', { name: 'Script' }).click();
  await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Code written out, for a script block · JavaScript' });
  await expect(insert.getByText('A copy of some bytes written out: a lda and a sta for each, and no loop')).toBeVisible();
  const outputs = insert.getByRole('table', { name: 'Outputs' });
  await expect(outputs.getByRole('row').nth(0)).toContainText('code');
  await expect(insert.getByText('code its instructions')).toBeVisible();
  await expect(insert.getByLabel('Label of copy')).toHaveValue('copy');
  await insert.getByLabel('Input src', { exact: true }).fill('$0400 + 1');
  await insert.getByLabel('Input count', { exact: true }).fill('2');

  await test.step('Try it shows the code: the script\'s lines laid out, its byte as the instruction it is', async () => {
    await insert.getByRole('button', { name: 'Try it' }).click();
    await expect(insert.getByLabel('The lines')).toContainText('lda $0401');
    await expect(insert.getByLabel('The lines')).toContainText('// byte 1');
    await expect(insert.getByLabel('Checked')).toHaveText(/with the block in them the sources assemble \(\d+ bytes\), the code is 13 bytes, with the bytes the script gave where its lines are/);
    await expect(insert.getByLabel('The script printed')).toHaveText('2 bytes copied by 4 instructions');
    await expect(insert.getByText('13 lines go in main.asm above the caret\'s line, 13 bytes of code:')).toBeVisible();
    expect(disk()).not.toContain('@script');
    await shot(page, 'script-block-code-dialog');
  });

  await test.step('Run and insert writes the code under its label, and the program that called it assembles', async () => {
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect(toast(page, /Inserted the script block code_unrolled: copy \(code: 4 lines and 1 byte as instructions, 13 bytes in the program\)/)).toBeVisible();
    await expect.poll(disk).toContain([
      '// @script code_unrolled', '// @in  src   = $0400 + 1', '// @in  count = 2', '// @out copy  = copy',
    ].join('\n'));
    expect(disk()).toContain([
      'copy:',
      '        // copy: code · the code: jsr to its label',
      '        lda $0401                       // byte 0',
      '        sta $0428',
      '        lda $0402                       // byte 1',
      '        sta $0429',
      '        rts',
      '// @endscript',
    ].join('\n'));
    await expect(lens('Run again')).toBeVisible();
    await expect(lens('as its script and inputs make it')).toBeVisible();
    await shot(page, 'script-block-code-source');
  });

  await test.step('Edit… with another count writes the code anew, in the block\'s place', async () => {
    await lens('Edit…').click();
    await expect(own.getByLabel('Input src', { exact: true })).toHaveValue('$0400 + 1');
    await own.getByLabel('Input count', { exact: true }).fill('1 + 2');
    await own.getByLabel('Input dst', { exact: true }).fill('$d800');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain(['        lda $0403                       // byte 2', '        sta $d802', '        rts', '// @endscript'].join('\n'));
    expect(disk().match(/@script/g)).toHaveLength(1);
    expect(disk().match(/^copy:$/gm)).toHaveLength(1);
    await expect(lens('as its script and inputs make it')).toBeVisible();
  });
});

test('a script block where the caret is inside a { }: the dialog says where the block goes, a macro\'s lines are refused with what to do, a scope with a name takes it, and a label the sources have is said to be the block\'s own to write', async ({ workDir: work, app, page }) => {
  // (the report: a sine table wanted, "the label sine_2 is not in the program" and "the sources have the name sine_2 already")
  const dir = join(work, 'sbin');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  rts', '.macro wait() {', '        nop', '}', 'main: {', '        rts', '}', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), insert = page.getByRole('dialog', { name: 'Insert block' });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const where = insert.getByLabel('Where the block goes');
  const open = async (line: number | 'end') => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    if (line === 'end') await page.keyboard.press('Control+End');
    else { await page.keyboard.press('Control+Home'); for (let i = 1; i < line; i++) await page.keyboard.press('ArrowDown'); }
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
  };

  await test.step('inside a macro: said before the run, and the run says why nothing is written and where to put the caret', async () => {
    await open(4);
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · JavaScript' });
    await expect(where).toHaveText('The block goes in main.asm above line 4, the caret\'s line, inside the { } that line 3 starts (.macro wait() {) and line 5 ends: its names are known there, and outside it only where that part has a name (name.label).');
    await insert.getByRole('button', { name: 'Try it' }).click();
    await expect(insert.getByRole('alert')).toHaveText('the block would be inside the { } that main.asm line 3 starts (".macro wait() {"), and its lines are not assembled there (a macro\'s lines are assembled where the macro is used, an .if\'s when it is true): the label sine, the constant size would not be names of the program. Put the caret on a line outside it (below line 5, which ends it) and insert the block there. Nothing is written');
    await expect(insert.getByRole('button', { name: 'Run and insert' })).toBeDisabled();
    await shot(page, 'script-block-inside-macro');
    await insert.getByRole('button', { name: 'Cancel' }).click();
    expect(disk()).not.toContain('@script');
  });

  await test.step('inside a scope with a name: the block is written, and the names are said as the lines outside reach them', async () => {
    await open(7);
    await expect(where).toContainText('above line 7, the caret\'s line, inside the { } that line 6 starts (main: {) and line 8 ends');
    await insert.getByRole('button', { name: 'Try it' }).click();
    await expect(insert.getByText('the block is inside the { } that main.asm line 6 starts ("main: {"): lines outside it reach its names as main.sine, main.size')).toBeVisible();
    await expect(insert.getByLabel('Checked')).toContainText('the table holds and the constant is what the script gave');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    // (inside the scope, laid out as its lines are)
    await expect.poll(disk).toMatch(/main: \{\n\s*\/\/ @script table_sine\n\s*\/\/ @out sine = sine\n\s*\/\/ @out size = size\n/);
    expect(disk()).toMatch(/\.const size = \$0100 .*\n\s*\/\/ @endscript\n\s*rts\n\}/);
  });

  await test.step('a label the sources have: the field is marked and the text says the block writes the label itself', async () => {
    await open('end');
    await expect(where).toHaveText('The block goes in main.asm above line 53, the caret\'s line, at the top level of the source.');
    await expect(insert.getByLabel('Label of sine')).toHaveValue('sine_2');
    await expect(insert.getByRole('alert')).toHaveCount(0);
    await insert.getByLabel('Label of sine').fill('start');
    await expect(insert.getByRole('alert')).toHaveText('the output sine: the sources have the name start already (main.asm line 2). The block writes that label itself, with its table under it: give the output a name the sources do not have, or take that line away');
    await expect(insert.getByLabel('Label of sine')).toHaveClass(/\bbad\b/);
    await expect(insert.getByRole('button', { name: 'Try it' })).toBeDisabled();
    await insert.getByLabel('Label of sine').fill('sine_2');
    await expect(insert.getByLabel('Label of sine')).not.toHaveClass(/\bbad\b/);
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect.poll(disk).toContain('// @out sine = sine_2');
    await shot(page, 'script-block-top-level');
  });
});

test('Scripts in the code at the foot of the Assembler\'s file list, over Macros and code: the script blocks of the sources with how each stands, a click goes to a block in its source, ▶ runs it, its menu has Edit… and the script', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sbdock');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n.const STEPS = 8\nstart:  rts\n#import "tables.asm"\n');
  // a block written by hand in another source, calling a script the project does not have yet
  writeFileSync(join(dir, 'tables.asm'), ['// the tables the scripts make', '// @script table_sine', '// @in  count = STEPS', '// @in  high  = 100', '// @out sine  = wave', '// @endscript', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor'), insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const list = page.locator('.asm-list');
  const dock = list.getByRole('region', { name: 'Scripts in the code', exact: true });
  const line = dock.getByRole('button', { name: 'Scripts in the code', exact: true });
  const libDock = list.getByRole('region', { name: 'Macros and code', exact: true });
  const rows = dock.getByRole('list', { name: 'The script blocks' }).getByRole('listitem');
  const tables = () => readFileSync(join(dir, 'tables.asm'), 'utf8'), mainText = () => readFileSync(join(dir, 'main.asm'), 'utf8');

  await test.step('folded: a line over Macros and code with how many blocks the sources have and how many are not as their scripts make them', async () => {
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    await expect(line).toHaveText(/^Scripts in the code\s*1\s*1$/);
    await expect(line.locator('.asd-need.bad')).toHaveAttribute('aria-label', '1 of them is not as its script and inputs make it');
    const d = (await dock.boundingBox())!, l = (await libDock.boundingBox())!;
    expect(Math.abs(d.y + d.height - l.y)).toBeLessThan(2);
    expect(d.height).toBeLessThan(40);
  });

  await test.step('opened: the block, broken while no script has its name, its tooltip says why', async () => {
    await line.click();
    await expect(line).toHaveAttribute('aria-expanded', 'true');
    await expect(rows).toHaveCount(1);
    await expect(rows.first().getByRole('button', { name: 'table_sine, tables.asm line 2: cannot run' })).toHaveAttribute('title', /no script is called "table_sine"/);
    await expect(rows.first().getByRole('button', { name: 'table_sine, tables.asm line 2: cannot run' })).toHaveAttribute('title', /@in  count = STEPS\n@in  high = 100\n@out sine = wave/);
    // (one file: no file's name over its blocks)
    await expect(dock.locator('.asd-file')).toHaveCount(0);
    // about 30% of the list, at the foot over the libraries' line
    const d = (await dock.boundingBox())!, l = (await list.boundingBox())!;
    expect(d.height / l.height).toBeGreaterThan(0.2);
    expect(d.height / l.height).toBeLessThan(0.4);
  });

  await test.step('+ is Insert block with the kind Script: a block from a template in main.asm, and the script is the project\'s', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await dock.getByRole('button', { name: 'New script block' }).click();
    await expect(insert.getByRole('radio', { name: 'Script' })).toHaveAttribute('aria-checked', 'true');
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · JavaScript' });
    await insert.getByLabel('Input count', { exact: true }).fill('4');
    await insert.getByLabel('Input high', { exact: true }).fill('100');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect.poll(mainText).toContain('// @script table_sine');
    // both files' blocks, the main file's first, each under its file's name
    await expect(rows).toHaveCount(2);
    await expect(dock.locator('.asd-file')).toHaveText(['main.asm', 'tables.asm']);
    await expect(rows.nth(0).getByRole('button', { name: /^table_sine, main\.asm line \d+: up to date$/ })).toBeVisible();
    await expect(rows.nth(1).getByRole('button', { name: 'table_sine, tables.asm line 2: not run yet' })).toBeVisible();
    await expect(rows.nth(1).locator('.asd-outs')).toHaveText('wave');
  });

  await test.step('a click on a block goes to it: its source in the editor, the caret on its @script line', async () => {
    await rows.nth(1).getByRole('button', { name: /^table_sine, tables\.asm line 2/ }).click();
    await expect(page.getByRole('tab', { name: 'tables.asm' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('2');
  });

  await test.step('▶ runs the block\'s script and writes its lines; the row says it is up to date', async () => {
    await rows.nth(1).getByRole('button', { name: 'Run the script block table_sine (tables.asm line 2)' }).click();
    await expect(toast(page, /the script block table_sine: wave \(8 bytes\)/)).toBeVisible();
    await expect.poll(tables).toContain('wave:');
    expect(tables()).toContain('        .byte $32, $55, $64, $55, $32, $0f, $00, $0f\n');
    expect(tables()).toMatch(/\/\/ @generated [0-9a-f]{8} [0-9a-f]{8}/);
    await expect(rows.nth(1).getByRole('button', { name: 'table_sine, tables.asm line 2: up to date' })).toBeVisible();
    await shot(page, 'script-block-dock');
  });

  await test.step('a row\'s menu: Run, Go to the block, Edit… (the block\'s dialog), Show the script', async () => {
    await rows.nth(0).click({ button: 'right' });
    for (const n of ['Run', 'Go to the block', 'Edit…', 'Show the script table_sine']) await expect(page.getByRole('menuitem', { name: n, exact: true })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Edit…', exact: true }).click();
    await expect(own.getByLabel('Script', { exact: true })).toHaveValue('table_sine');
    await expect(own.getByLabel('Input count', { exact: true })).toHaveValue('4');
    await expect(page.getByRole('tab', { name: 'main.asm' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(own).toBeHidden();
  });

  await test.step('Macros and code opened too: both over the files, the files keep their part of the list; folded again, the line has no count of blocks to run', async () => {
    await libDock.getByRole('button', { name: 'Macros and code', exact: true }).click();
    await expect(libDock.getByRole('button', { name: 'Macros and code', exact: true })).toHaveAttribute('aria-expanded', 'true');
    const l = (await list.boundingBox())!, d = (await dock.boundingBox())!, m = (await libDock.boundingBox())!, tree = (await page.getByRole('tree', { name: 'Files' }).boundingBox())!;
    expect(d.y + d.height).toBeLessThanOrEqual(m.y + 2);
    expect(tree.height / l.height).toBeGreaterThan(0.1);
    await expect(rows).toHaveCount(2);
    await shot(page, 'script-block-dock-both');
    await libDock.getByRole('button', { name: 'Macros and code', exact: true }).click();
    await line.click();
    await expect(line).toHaveAttribute('aria-expanded', 'false');
    await expect(line).toHaveText(/^Scripts in the code\s*2$/);
  });
});

test('the tables a script block writes are folded in the editor: as the block is written, as its file opens and as its text comes from outside; the arrow opens one, and it stays open in its tab', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sbfold');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n#import "tables.asm"\nstart:  lda sine\n        rts\n');
  // a block a run wrote before (folding does not read its sums): a table of three lines, one of one line
  const TABLES = (ramp: string) => [
    '// @script ramps', '// @out up = up', '// @out one = one', '// @generated 00000000 00000000 - Mimir wrote the lines down to @endscript',
    '// @block data', 'up:', '        // up: byte[] · a ramp',
    `        .byte ${ramp}, $01, $02, $03, $04, $05, $06, $07`, '        .byte $08, $09, $0a, $0b, $0c, $0d, $0e, $0f', '        .byte $10, $11, $12, $13, $14, $15, $16, $17', '// @end',
    '// @block data', 'one:', '        // one: byte[] · a line only', '        .byte $aa, $bb', '// @end', '// @endscript', '',
  ].join('\n');
  writeFileSync(join(dir, 'tables.asm'), TABLES('$00'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const lens = (name: string | RegExp) => editor.locator('.codelens-decoration a', { hasText: name });
  /** the lines of values the editor shows, and the folds it has closed (their arrows in the margin) */
  const shownValues = editor.locator('.view-line', { hasText: '.byte $' }), closed = editor.locator('.margin .codicon-folding-collapsed');
  const label = (name: string) => editor.locator('.view-line', { hasText: new RegExp(`^${name}:\\s*$`) });
  const tree = page.getByRole('tree', { name: 'Files' });
  /** the arrow of the folded table clicked: its lines shown, and still shown a moment later (a click just after the tab
   *  changed can be lost: it is clicked again) */
  const openFold = async (lines: number) => {
    await expect(async () => { await closed.click(); await expect(shownValues).toHaveCount(lines, { timeout: 2000 }); }).toPass({ timeout: 15_000 });
    await page.waitForTimeout(600);
    await expect(shownValues).toHaveCount(lines);
    await expect(closed).toHaveCount(0);
  };

  await test.step('a block run by Insert block: its table of 32 values is folded under its label, the rest of the block shown', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'Sine table, for a script block · JavaScript' });
    await insert.getByLabel('Input count', { exact: true }).fill('32');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect(toast(page, /Inserted the script block table_sine: sine \(32 bytes\)/)).toBeVisible();
    await expect.poll(() => disk().match(/^ +\.byte \$/gm)?.length ?? 0).toBe(4);
    await expect(label('sine')).toBeVisible();
    await expect(closed).toHaveCount(1);
    await expect(shownValues).toHaveCount(0);
    await expect(editor.locator('.view-line', { hasText: '// @end' }).first()).toBeVisible();
    await expect(lens('as its script and inputs make it')).toBeVisible();
    await shot(page, 'script-block-folded');
  });

  await test.step('the arrow opens it, and the tab keeps it open: another file, folded as it opens, and back', async () => {
    await openFold(4);
    await tree.getByRole('treeitem', { name: 'tables.asm' }).click();
    await expect(label('up')).toBeVisible();
    // (the table of three lines folded, the one of one line not)
    await expect(closed).toHaveCount(1);
    await expect(shownValues).toHaveText([/\.byte\s\$aa,\s\$bb/]);
    await tree.getByRole('treeitem', { name: 'main.asm' }).click();
    await expect(label('sine')).toBeVisible();
    await expect(shownValues).toHaveCount(4);
    await expect(closed).toHaveCount(0);
  });

  await test.step('the block written anew (Edit…, Run and update): its table folded again', async () => {
    await lens('Edit…').click();
    await own.getByLabel('Input count', { exact: true }).fill('40');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(() => disk().match(/^ +\.byte \$/gm)?.length ?? 0).toBe(5);
    await expect(closed).toHaveCount(1);
    await expect(shownValues).toHaveCount(0);
  });

  await test.step('a file changed outside the app: the editor takes its text with its tables folded', async () => {
    await tree.getByRole('treeitem', { name: 'tables.asm' }).click();
    await expect(label('up')).toBeVisible();
    await openFold(4);
    writeFileSync(join(dir, 'tables.asm'), TABLES('$80'));
    await expect(closed).toHaveCount(1, { timeout: 10_000 });
    await expect(shownValues).toHaveText([/\.byte\s\$aa,\s\$bb/]);
    // (the new text's table, the one that was folded)
    await openFold(4);
    await expect(editor.locator('.view-line', { hasText: '.byte $80, $01' })).toBeVisible();
  });
});
