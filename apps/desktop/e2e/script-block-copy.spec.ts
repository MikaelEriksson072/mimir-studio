/* A script block copied in the Assembler (spec 10.7, Skriptblock → Kopiera): from its row in Scripts in the code, its
 * menu and the lens over it (⧉ Copy…). The dialog asks for the copy's name, the next free one offered; a name the
 * sources have is refused; Copy runs the script and puts the new block after the original, one step of undo. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { pickScript, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

test('a script block copied from Scripts in the code and from its lens: a name asked, one in use refused, the copy with the same inputs after the original; Ctrl+Z', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'copy');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:  rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').replace(/\r\n/g, '\n').replace(/ +/g, ' ');
  const insert = page.getByRole('dialog', { name: 'Insert block' }), d = page.getByRole('dialog', { name: 'Copy the script block table_sine' });
  const name = d.getByLabel('Name of the copy', { exact: true }), copy = d.getByRole('button', { name: 'Copy', exact: true });
  const dock = page.locator('.asm-list').getByRole('region', { name: 'Scripts in the code', exact: true });
  const rows = dock.getByRole('list', { name: 'The script blocks' }).getByRole('listitem');

  await dock.getByRole('button', { name: 'Scripts in the code', exact: true }).click();
  await dock.getByRole('button', { name: 'New script block' }).click();
  await pickScript(insert.getByLabel('Script', { exact: true }), 'Sine table, for a script block · JavaScript');
  await insert.getByLabel('Input count', { exact: true }).fill('4');
  await insert.getByRole('button', { name: 'Run and insert' }).click();
  await expect(insert).toBeHidden();
  await expect(rows).toHaveCount(1);
  await expect.poll(disk).toContain('// @endscript');
  const first = disk();

  await test.step('the row\'s button: the next free name offered and selected; a name in use and no label are refused; Cancel writes nothing', async () => {
    await rows.first().getByRole('button', { name: /^Copy the script block table_sine/ }).click();
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('sine_2');
    await expect(d.getByRole('list', { name: 'The copy\'s labels' }).getByRole('listitem')).toHaveText(['sine → sine_2', 'size → sine_2_size']);
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'script-block-copy.png') });
    await page.keyboard.type('start');
    await expect(d.getByRole('alert')).toHaveText('the sources have the name start already (main.asm line 2)');
    await expect(copy).toBeDisabled();
    await name.fill('my table');
    await expect(d.getByRole('alert')).toContainText('is no label');
    await d.getByRole('button', { name: 'Cancel' }).click();
    await expect(d).toBeHidden();
    expect(disk()).toBe(first);
  });

  await test.step('a name and Enter: the copy after the original, with its inputs and its own labels, up to date; one Ctrl+Z takes it out', async () => {
    await rows.first().getByRole('button', { name: /^Copy the script block table_sine/ }).click();
    await name.fill('cosine');
    await page.keyboard.press('Enter');
    await expect(d).toBeHidden();
    await expect(toast(page, /Inserted the copy of the script block table_sine: cosine \(.*cosine_size/)).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(rows.locator('.asd-outs')).toHaveText(['sine, size', 'cosine, cosine_size']);
    for (const n of [0, 1]) await expect(rows.nth(n).getByRole('button', { name: /: up to date$/ })).toBeVisible();
    await expect.poll(disk).toContain('// @out sine = cosine\n');
    const text = disk();
    expect(text.startsWith(first.trimEnd())).toBe(true);
    expect(text.match(/\/\/ @in count = 4\n/g)).toHaveLength(2);
    const bytes = text.match(/^ \.byte .*$/gm)!;
    expect(bytes).toHaveLength(2);
    expect(bytes[0]).toBe(bytes[1]);
    await editor.locator('.inputarea').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(first);
  });

  await test.step('the lens over the block, and the row\'s menu', async () => {
    await rows.first().getByRole('button', { name: /^table_sine, main\.asm line/ }).click();
    await editor.locator('.codelens-decoration a', { hasText: 'Copy…' }).first().click();
    await expect(name).toHaveValue('sine_2');
    await copy.click();
    await expect(rows).toHaveCount(2);
    await rows.nth(1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Copy…', exact: true }).click();
    await expect(name).toHaveValue('sine_3');
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  });
});
