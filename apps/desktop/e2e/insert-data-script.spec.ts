/* Insert block's Script for the blocks that are no graphics (spec 10.7, Skript för alla blocktyper): music, data, a
 * table, text, words and a fill given a script as they go in, as sprites had it and as the Inspector has it once they
 * are in. The script has the values chosen in the dialog; what it makes is shown before the block goes in. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScriptPicker, pickScript, scriptPicker, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

async function open(work: string, app: ElectronApplication, page: Page, name: string, files: Record<string, string | Uint8Array> = {}) {
  const dir = join(work, name);
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, 'BasicUpstart2(start)\nstart:  rts\n\n');
  for (const [f, d] of Object.entries(files)) writeFileSync(join(dir, f), d);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dialog = page.getByRole('dialog', { name: 'Insert block' }), made = dialog.getByRole('group', { name: 'Made by a script' });
  const insertAtEnd = async (kind: string) => {
    await page.locator('.scr-editor .view-lines').click(); await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await dialog.getByRole('radio', { name: kind, exact: true }).click();
  };
  return { dir, dialog, made, insertAtEnd, disk: () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), script: made.getByRole('button', { name: 'Script', exact: true }),
    preview: dialog.getByRole('status', { name: 'The preview' }), lines: dialog.getByLabel('The lines the script makes'), kept: dialog.getByLabel('The lines', { exact: true }),
    input: (n: string) => made.getByRole('textbox', { name: `Input ${n}`, exact: true }),
    insert: async () => { await dialog.getByRole('button', { name: 'Insert', exact: true }).click(); await expect(dialog).toHaveCount(0); } };
}

test('a table goes in with a new script: its values given to the script, what it makes shown first, a script after it in series, one step to undo; a curve too; a script of its own values asks for none', async ({ workDir, app, page }) => {
  const a = await open(workDir, app, page, 'itable');

  await test.step('typed values, a new script: shown before it goes in', async () => {
    await a.insertAtEnd('Table');
    await expect(a.made.getByLabel('Without a script')).toContainText('it has them as its input data');
    await a.dialog.getByRole('radio', { name: 'Values typed here' }).check();
    await pickScript(a.script, 'New script · JavaScript');
    // (no values yet: nothing to give it)
    await expect(a.preview).toContainText('is shown here once the block has its values');
    await expect(a.dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
    await a.dialog.getByRole('textbox', { name: 'Values', exact: true }).fill('1, 2, 3, 4');
    await expect(a.preview).toContainText('It makes 4 bytes', { timeout: 15_000 });
    await a.input('add').fill('16');
    await expect(a.lines).toContainText(/\$11, ?\$12, ?\$13, ?\$14/, { timeout: 15_000 });
    await expect(a.kept).toContainText('.byte 1, 2, 3, 4');
    await expect(a.dialog.getByRole('radio', { name: 'Low/high byte tables' })).toBeDisabled();
    await a.dialog.getByLabel('Name', { exact: true }).fill('speeds');
    await shot(page, 'insert-data-table');
  });

  await test.step('Then another: only those that take a table', async () => {
    const more = a.made.getByRole('button', { name: 'Then another' });
    await expect((await openScriptPicker(more, 'Templates', 'JavaScript')).getByRole('option', { name: /spinning star/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(scriptPicker(page)).toHaveCount(0);
    await expect(a.dialog).toBeVisible();
  });

  await test.step('in the source: the script\'s values, the table\'s own after them, one step to undo', async () => {
    await expect(a.preview).toContainText('It makes 4 bytes', { timeout: 15_000 });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script table_script\n\/\/ @in {2}data = speeds_base\n\/\/ @in {2}add {2}= 16\n\/\/ @out data = speeds\n\/\/ @generated [^\n]*\n\/\/ @block table\nspeeds:\n[^]*?\$11, ?\$12, ?\$13, ?\$14[^]*?\/\/ @end\n\/\/ @endscript\n\n\/\/ @block table\nspeeds_base:\n {8}\.byte 1, 2, 3, 4\n\/\/ @end\n/);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    const block = page.locator('.inspector .insp-asm'), rail = page.getByRole('button', { name: 'Inspector', exact: true });
    if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click();
    await expect(block.getByRole('button', { name: 'Script', exact: true })).toHaveAttribute('data-value', 'table_script');
    await expect(block.getByRole('textbox', { name: 'Input add', exact: true })).toHaveValue('16');
    await expect(block.getByRole('status', { name: 'How the block stands' })).toContainText('up to date');
    await rail.click();
    await page.locator('.scr-editor .inputarea').first().focus();
    await page.keyboard.press('Control+z');
    await expect.poll(a.disk).not.toContain('speeds');
  });

  await test.step('a curve given to scripts in series', async () => {
    await a.insertAtEnd('Table');
    await a.dialog.getByRole('radio', { name: 'A curve' }).check();
    await expect(a.dialog.getByRole('radio', { name: /A block of the script waveform/ })).toHaveCount(1);
    await a.dialog.getByLabel('How many values').fill('8');
    await pickScript(a.script, 'table_script · JavaScript');
    // (its values go to the script: it is no block of the waveform script then)
    await expect(a.dialog.getByRole('radio', { name: /A block of the script waveform/ })).toHaveCount(0);
    await a.input('mask').fill('$ff');
    await pickScript(a.made.getByRole('button', { name: 'Then another' }), 'table_script · JavaScript');
    // (the numbers of the same name go on through a series, as they do for graphics)
    await expect(a.made.getByRole('group', { name: 'Step 2 of the series' }).getByLabel('Input data of table_script takes')).toContainText('data');
    await expect(a.preview).toContainText('It makes 8 bytes', { timeout: 15_000 });
    await a.dialog.getByLabel('Name', { exact: true }).fill('wave');
    await shot(page, 'insert-data-series');
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script table_script\n\/\/ @in {2}data = wave_base\n\/\/ @in {2}mask = \$ff\n\/\/ @then table_script\n\/\/ @in {2}data <- data\n\/\/ @in {2}add {2}<- add\n\/\/ @in {2}mask <- mask\n\/\/ @out data = wave\n\/\/ @generated [^]*wave_base:/);
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });

  await test.step('a sine makes its own values: none are asked for', async () => {
    await a.insertAtEnd('Table');
    await openScriptPicker(a.script, 'Templates', 'JavaScript');
    await scriptPicker(page).locator('[role="option"]', { hasText: 'table_sine' }).first().dblclick();
    await expect(a.dialog.getByRole('radiogroup', { name: 'Its bytes' })).toHaveCount(0);
    await expect(a.dialog.getByRole('radiogroup', { name: 'Curve', exact: true })).toHaveCount(0);
    await expect(a.preview).toContainText('It makes 256 bytes', { timeout: 15_000 });
    await shot(page, 'insert-data-sine');
    await a.dialog.getByLabel('Name', { exact: true }).fill('hop');
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script table_sine\n\/\/ @out sine = hop\n\/\/ @out size = hop_size\n/);
    expect(a.disk()).not.toContain('hop_base');
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });
});

/** a small PSID at $1000: init and play are an rts each, and four bytes */
function psid(): Uint8Array {
  const b = new Uint8Array(0x7c + 8);
  b.set([...'PSID'].map(c => c.charCodeAt(0)));
  const w = (o: number, v: number) => { b[o] = v >> 8; b[o + 1] = v & 255; };
  w(4, 2); w(6, 0x7c); w(8, 0x1000); w(0x0a, 0x1000); w(0x0c, 0x1001); w(0x0e, 1); w(0x10, 1);
  b.set([...'Tune'].map(c => c.charCodeAt(0)), 0x16);
  b.set([0x60, 0x60, 1, 2, 3, 4, 5, 6], 0x7c);
  return b;
}

test('text, words, a fill, data of a file and music go in with a script: a text is a text to it, words are words, a file is imported and read, music keeps its place, init and play', async ({ workDir, app, page }) => {
  const a = await open(workDir, app, page, 'ikinds', { 'levels.bin': Uint8Array.of(1, 2, 3, 4), 'tune.sid': psid() });
  const ready = () => expect(page.locator('.scr-check')).toContainText('Ready');

  await test.step('text', async () => {
    await a.insertAtEnd('Text');
    await pickScript(a.script, 'New script · JavaScript');
    await a.dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('ABC');
    await a.made.getByRole('combobox', { name: 'Input reverse', exact: true }).selectOption('true');
    await expect(a.lines).toContainText('"CBA"', { timeout: 15_000, ignoreCase: true });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script text_script\n\/\/ @in {2}data {4}= text_base[^]*\/\/ @block text screen\n\w+:[^]*"cba"[^]*text_base:/i);
    expect(readFileSync(join(a.dir, 'main.asm'), 'utf8')).toContain('@endscript');
    await ready();
  });

  await test.step('words', async () => {
    await a.insertAtEnd('Data');
    await a.dialog.getByRole('radio', { name: 'Low/high byte tables' }).check();
    await expect(a.dialog.getByLabel('About the script')).toContainText('Low and high bytes are two tables');
    await a.dialog.getByRole('radio', { name: 'Words', exact: true }).check();
    await a.dialog.getByRole('radio', { name: 'A sequence' }).check();
    await pickScript(a.script, 'New script · JavaScript');
    await a.input('add').fill('1');
    await expect(a.lines).toContainText(/\.word \$0401, ?\$0429/, { timeout: 15_000 });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script words_script\n[^]*\/\/ @block words\nwords:[^]*\.word \$0401[^]*words_base:/);
    await ready();
  });

  await test.step('a fill', async () => {
    await a.insertAtEnd('Fill');
    await a.dialog.getByLabel('How many').fill('4');
    await pickScript(a.script, 'New script · JavaScript');
    await a.input('add').fill('7');
    await expect(a.lines).toContainText(/\$07, ?\$07, ?\$07, ?\$07/, { timeout: 15_000 });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script fill_script\n[^]*fill_base:[^]*\.fill 4, \$00/);
    await ready();
  });

  await test.step('data of a file: imported, the file read by the script', async () => {
    await a.insertAtEnd('Data');
    await a.dialog.getByRole('radio', { name: 'Bytes', exact: true }).check();
    await stubDialogs(app, { open: [join(a.dir, 'levels.bin')] });
    await a.dialog.getByRole('radio', { name: 'From a file…' }).check();
    await expect(a.dialog).toContainText('levels.bin');
    await a.dialog.getByRole('radio', { name: /A file of the project/ }).check();
    await pickScript(a.script, 'New script · JavaScript');
    await a.input('add').fill('1');
    await expect(a.lines).toContainText(/\$02, ?\$03, ?\$04, ?\$05/, { timeout: 15_000 });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\/\/ @script data_script\n[^]*levels_base:[^]*\.import binary "levels\.bin"/);
    await ready();
  });

  await test.step('music', async () => {
    await a.insertAtEnd('Music');
    await stubDialogs(app, { open: [join(a.dir, 'tune.sid')] });
    await a.dialog.getByRole('radio', { name: 'From a file…' }).check();
    await expect(a.dialog.locator('.ab-sid')).toContainText('$1000');
    await a.dialog.getByRole('radio', { name: '.byte lines in the source' }).check();
    // (a script that makes its own gives no address, init and play: only those that take the music in)
    await expect((await openScriptPicker(a.script, 'Templates', 'JavaScript')).getByRole('option', { name: /sine/i })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await pickScript(a.script, 'New script · JavaScript');
    await a.input('at').fill('2');
    await a.input('value').fill('9');
    await expect(a.lines).toContainText(/\$60, ?\$60, ?\$09, ?\$02/, { timeout: 15_000 });
    await shot(page, 'insert-data-music');
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/\* = \$1000[^]*\/\/ @script music_script\n[^]*\/\/ @block music init=\$1000 play=\$1001\n[^]*\/\/ @block data\ntune_base:/);
    await ready();
  });

  await test.step('music as LoadSid of a file', async () => {
    await page.locator('.scr-editor .inputarea').first().focus();
    await page.keyboard.press('Control+z');
    await expect.poll(a.disk).not.toContain('@block music');
    await a.insertAtEnd('Music');
    await stubDialogs(app, { open: [join(a.dir, 'tune.sid')] });
    await a.dialog.getByRole('radio', { name: 'From a file…' }).check();
    await expect(a.dialog.locator('.ab-sid')).toContainText('$1000');
    await pickScript(a.script, 'music_script · JavaScript');
    await expect(a.preview).toContainText('It makes 8 bytes', { timeout: 15_000 });
    await a.insert();
    await expect.poll(a.disk, { timeout: 15_000 }).toMatch(/LoadSid\("tune\.sid"\)[^]*\/\/ @script music_script\n[^]*\/\/ @block music init=\$1000 play=\$1001\ntune_data:\n/);
    await ready();
    await expect(toast(page, 'Inserted the block tune_data, made by the script music_script')).toBeVisible();
  });
});
