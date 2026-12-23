/* A script for every kind of block (spec 10.7, Skript för alla blocktyper). The user: "Gör det möjligt att lägga till ett
 * script(från inspectorn) till alla övriga blocktyper(på de block som saknar den funktionen). Låt detta skript lätt få
 * tillgång till datan som blocket innehåller." Music, data, a table, text, words and a fill given a script in the
 * Inspector, which has the block's own data in block.inputs.data, kept in the source as label_base. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScriptPicker, pickScript, scriptPicker, stubDialogs, settledBox, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

async function open(work: string, app: ElectronApplication, page: Page, name: string, text: string) {
  const dir = join(work, name);
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, text);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm'), rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const line = (t: RegExp) => page.locator('.scr-editor .view-line', { hasText: t }).first();
  // (the editor has only the lines in view: rolled to the top, then down to the line)
  const at = async (t: RegExp) => {
    const m = page.locator('.scr-editor .monaco-editor').first(), box = (await m.boundingBox())!;
    // (a line just under the editor's foot is drawn too, and a click there scrolls it as it lands)
    const inView = async () => { const b = (await line(t).isVisible()) ? await line(t).boundingBox() : null; return !!b && b.y >= box.y && b.y + b.height <= box.y + box.height - 24; };
    for (let k = 0; !(await inView()) && k < 20; k++) { await page.mouse.move(box.x + 200, box.y + 100); await page.mouse.wheel(0, k ? 120 : -5000); await page.waitForTimeout(150); }
    await settledBox(line(t)); await line(t).click(); if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  return { file, block, at, line, disk: () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n'),
    script: block.getByRole('button', { name: 'Script', exact: true }), state: block.getByRole('status', { name: 'How the block stands' }), input: (n: string) => block.getByRole('textbox', { name: `Input ${n}`, exact: true }) };
}

test('a table given a new script in the Inspector: it has the table\'s values, kept as speeds_base after it; an input changes them, a value changed there and Run too; one step to undo; another script goes on from the same values, a third after it in series', async ({ workDir, app, page }) => {
  const a = await open(workDir, app, page, 'dtable', ['BasicUpstart2(start)', 'start:  ldx speeds', '        rts', '', '// @block table', 'speeds:', '        .byte 1, 2, 3, 4', '// @end', '', 'after:  .byte $aa', ''].join('\n'));

  await test.step('no script: what one is given is said', async () => {
    await a.at(/\.byte\s1,\s2/);
    await expect(a.script).toHaveAttribute('data-value', '');
    await expect(a.block.locator('.insp-asm-script')).toContainText('it is given them as its input data (block.inputs.data)');
    await expect((await openScriptPicker(a.script, 'Templates', 'JavaScript')).getByRole('option', { name: /sine/i }).first()).toBeVisible();
    await expect(scriptPicker(page).getByRole('option', { name: /spinning star/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await shot(page, 'datascript-none');
  });

  await test.step('a new script: the same bytes, the table\'s own after it', async () => {
    await pickScript(a.script, 'New script · JavaScript');
    await expect.poll(a.disk).toContain('// @script table_script\n// @in  data = speeds_base\n// @out data = speeds\n// @generated ');
    expect(a.disk()).toMatch(/\/\/ @block table\nspeeds:\n[^]*?\$01, ?\$02, ?\$03, ?\$04[^]*?\/\/ @end\n\/\/ @endscript\n\n\/\/ @block table\nspeeds_base:\n {8}\.byte 1, 2, 3, 4\n\/\/ @end\n\nafter:/);
    await expect(toast(page, 'made by the new script table_script from the values it had, kept as speeds_base (4 bytes: change them there and Run)')).toBeVisible();
    await a.at(/@block\stable/);
    await expect(a.script).toHaveAttribute('data-value', 'table_script');
    await expect(a.state).toContainText('up to date');
    await expect(a.input('data')).toHaveValue('speeds_base');
    await expect(a.block.getByLabel('The block\'s own data')).toContainText('The block\'s own values are speeds_base in the source: change them there, then Run. The script has them in block.inputs.data.');
    await expect(a.block.getByRole('combobox', { name: 'Type' })).toHaveValue('table');
    await shot(page, 'datascript-table');
  });

  await test.step('the copy is no likely mistake: the script reads it', async () => {
    await expect(page.getByText('after is never used').first()).toBeVisible();
    await expect(page.getByText('speeds_base is never used')).toHaveCount(0);
  });

  await test.step('an input changes them, from the table\'s own each time', async () => {
    for (const [v, want] of [['16', '$11, $12, $13, $14'], ['1', '$02, $03, $04, $05']]) {
      await a.input('add').fill(v);
      await a.input('add').press('Enter');
      await expect.poll(() => a.disk().replace(/,\s*/g, ', ')).toContain(want);
      await a.at(/@block\stable/);
      await expect(a.state).toContainText('up to date');
    }
    expect(a.disk()).toContain('speeds_base:\n        .byte 1, 2, 3, 4\n');
  });

  await test.step('one step to undo each', async () => {
    await a.line(/@block\stable/).click();
    await page.keyboard.press('Control+z');
    await expect.poll(() => a.disk().replace(/,\s*/g, ', ')).toContain('$11, $12, $13, $14');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(a.disk).not.toContain('@script');
    expect(a.disk()).not.toContain('speeds_base');
    await page.keyboard.press('Control+y');
    await expect.poll(a.disk).toContain('speeds_base:');
  });

  await test.step('a sine in its place, which takes nothing: the values wait; the script again has them', async () => {
    await a.at(/@block\stable/);
    await openScriptPicker(a.script, 'Templates', 'JavaScript');
    await scriptPicker(page).locator('[role="option"]', { hasText: 'table_sine' }).first().dblclick();
    await expect.poll(a.disk).toContain('// @script table_sine\n');
    expect(a.disk()).toContain('speeds_base:\n');
    await a.at(/@block\stable/);
    await expect(a.state).toContainText('up to date');
    await a.line(/@block\stable/).click();
    await page.keyboard.press('Control+z');
    await expect.poll(a.disk).toContain('// @script table_script\n// @in  data = speeds_base\n');
  });

  await test.step('scripts in series: only those that take a table', async () => {
    await a.at(/@block\stable/);
    await expect(a.state).toContainText('up to date');
    await pickScript(a.block.getByRole('button', { name: 'Then another', exact: true }), 'table_script · JavaScript');
    await expect.poll(a.disk).toContain('// @then table_script\n// @in  data <- data\n');
    await a.at(/@block\stable/);
    await expect(a.state).toContainText('up to date');
  });

  await test.step('No script: the values stay, the script block goes', async () => {
    await a.block.getByRole('button', { name: 'No script', exact: true }).click();
    await expect.poll(a.disk).not.toContain('@script');
    expect(a.disk()).toContain('// @block table\nspeeds:\n');
  });
});

test('text, words, a fill, data and music each given a new script: their marks stay (music with its init and play), and a text goes to the script as a text', async ({ workDir, app, page }) => {
  const a = await open(workDir, app, page, 'dkinds', ['BasicUpstart2(start)', 'start:  jsr $1000', '        rts', '', '// @block text screen', 'hello:', '        .text "hello"', '// @end', '', '// @block words', 'ptrs:', '        .word start, $1234', '// @end', '', '// @block fill', 'room:   .fill 4, 0', '// @end', '',
    '* = $1000 "Music"', '// @block music init=$1000 play=$1003', 'tune:', '        .byte $4c, $06, $10, $60, $60, $60, $60', '// @end', ''].join('\n'));

  await a.at(/\.text/);
  await pickScript(a.script, 'New script · Python');
  await expect.poll(a.disk).toContain('// @script text_script\n// @in  data = hello_base\n// @out data = hello\n');
  expect(a.disk()).toContain('// @block text screen\nhello:\n');
  await a.at(/@block\stext/);
  await expect(a.state).toContainText('up to date');
  await expect(a.block.getByLabel('Input data reads')).toContainText('"HELLO"');
  await a.block.getByRole('combobox', { name: 'Input reverse', exact: true }).selectOption('true');
  await expect.poll(a.disk).toMatch(/hello:[^]*?\n +\.text "olleh"/i);

  await a.at(/\.word/);
  await pickScript(a.script, 'New script · JavaScript');
  await expect.poll(a.disk).toContain('// @script words_script\n// @in  data = ptrs_base\n');
  expect(a.disk()).toContain('// @block words\nptrs:\n');
  expect(a.disk()).toContain('ptrs_base:\n        .word start, $1234\n');

  await a.at(/room:/);
  await pickScript(a.script, 'New script · JavaScript');
  await expect.poll(a.disk).toContain('// @script fill_script\n// @in  data = room_base\n');
  expect(a.disk()).toContain('// @block fill\nroom:\n');
  await a.at(/@block\sfill/);
  await expect(a.state).toContainText('up to date');

  await a.at(/\$4c,\s\$06/);
  await pickScript(a.script, 'New script · JavaScript');
  await expect.poll(a.disk).toContain('// @script music_script\n// @in  data = tune_base\n// @out data = tune\n');
  expect(a.disk()).toContain('// @block music init=$1000 play=$1003\ntune:\n');
  expect(a.disk()).toContain('// @block data\ntune_base:\n        .byte $4c, $06, $10');
  await a.at(/@block\smusic/);
  await expect(a.state).toContainText('up to date');
  await a.input('at').fill('3');
  await a.input('at').press('Enter');
  await expect.poll(a.disk).toContain('// @in  at   = 3\n');
  await a.at(/@block\smusic/);
  await a.input('value').fill('$ea');
  await a.input('value').press('Enter');
  await expect.poll(() => a.disk().toLowerCase().replace(/,\s*/g, ', ')).toContain('$4c, $06, $10, $ea, $60');
  expect(a.disk()).toContain('// @block music init=$1000 play=$1003\ntune:\n');
  await shot(page, 'datascript-music');
});
