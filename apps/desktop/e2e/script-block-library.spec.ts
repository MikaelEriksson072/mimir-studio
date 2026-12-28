/* What a script block has written, kept in the library (spec 10.7, Skriptblock → Till biblioteket): + Add to library… on
 * the line over the block, between Copy… and Delete… (with more than one thing to keep the dialog asks which; screens and
 * texts are not kept, which is said), and Add to library in the Inspector. The script itself is kept from the Scripts tab
 * only: neither the Inspector nor the menu of the block's row in Scripts in the code has it. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pickScript, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SCRIPTS: Record<string, string> = {
  'ships.js': ['// @about Two ships, a path for them and a text', '// @out ship: sprite[2] multicolor', '// @out path: word[] lohi', '// @out hello: text', 'block.output("ship", [Array(64).fill(0x55), Array(64).fill(0xaa)]);', 'block.output("path", [0x0118, 0x0120, 0x0128]);', 'block.output("hello", "HELLO");', ''].join('\n'),
  'pic.js': ['// @about A bitmap', '// @out pic: bitmap multicolor', 'block.output("pic", Array.from({ length: 8000 }, (_, i) => i & 255));', ''].join('\n'),
  'words.js': ['// @about A text', '// @out msg: text', 'block.output("msg", "HI");', ''].join('\n'),
};

test('what a script block wrote goes into the library from the line over it (which of them is asked, a text only says why not) and from the Inspector; its row\'s menu and the Inspector do not offer its script', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'blocklib'), main = join(dir, 'main.asm');
  mkdirSync(dir);
  writeFileSync(main, 'BasicUpstart2(start)\nstart:  rts\n');
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  for (const [name, text] of Object.entries(SCRIPTS)) writeFileSync(join(userData, 'library', 'Scripts', name), text);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  const insert = page.getByRole('dialog', { name: 'Insert block' }), dialog = page.getByRole('dialog', { name: 'Add to library' }), which = dialog.getByRole('radiogroup', { name: 'What to add' });
  const dock = page.locator('.asm-list').getByRole('region', { name: 'Scripts in the code', exact: true });
  const rows = dock.getByRole('list', { name: 'The script blocks' }).getByRole('listitem');
  const lens = editor.locator('.codelens-decoration').filter({ hasText: 'Run again' });
  /** Add to library… on the line over the block of a script (the one nearest above its @script: the block before's can show too) */
  const addFromLens = async (n: number, script: string) => {
    await rows.nth(n).locator('.asd-go').click();
    const head = editor.locator('.view-line', { hasText: new RegExp(`@script\\s${script}\\b`) });
    await expect(head).toBeVisible();
    await expect(async () => {
      const y = (await head.boundingBox())!.y, over = await lens.evaluateAll((els, top) => els.map((e, i) => ({ i, d: top - e.getBoundingClientRect().top })).filter(x => x.d > 0).sort((p, q) => p.d - q.d)[0], y);
      expect(over?.d).toBeLessThan(40);
      await lens.nth(over.i).locator('a', { hasText: 'Add to library…' }).click({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
  };
  const kept = () => (JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')) as { items: { kind: string; file: string; name: string; mc?: boolean; as?: string; from: { file?: string } }[] }).items;
  const folder: Record<string, string> = { sprites: 'Sprites', tables: 'Tables', bitmaps: 'Bitmaps' };
  const bytes = (name: string) => { const i = kept().find(x => x.name === name)!; return [...readFileSync(join(userData, 'library', folder[i.kind], i.file))]; };
  const insertScript = async (label: string) => {
    await editor.locator('.inputarea').focus();
    await page.keyboard.press('Control+End');
    await dock.getByRole('button', { name: 'New script block' }).click();
    await pickScript(insert.getByLabel('Script', { exact: true }), label);
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
  };
  await dock.getByRole('button', { name: 'Scripts in the code', exact: true }).click();
  await insertScript('ships · JavaScript');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect.poll(() => readFileSync(main, 'utf8')).toContain('// @endscript');
  const source = readFileSync(main, 'utf8');

  await test.step('the line over the block: Add to library… between Copy… and Delete…; its sprites, drawn as their mark says', async () => {
    await rows.first().getByRole('button', { name: /^ships, main\.asm line/ }).click();
    await expect(lens.first().locator('a')).toHaveText([/Run again/, 'Edit…', /Move…/, /Copy…/, /Add to library…/, /Delete…/, /.+/]);
    await shot(page, 'blocklib-lens');
    await lens.first().locator('a', { hasText: 'Add to library…' }).click();
    await expect(dialog).toBeVisible();
    // (the text has no place in the library)
    await expect(which.getByRole('radio')).toHaveCount(2);
    await expect(which.locator('label')).toHaveText([/^ship2 sprites/, /^path3 values in low\/high tables, \$0118 to \$0128/]);
    await expect(which.getByRole('radio').first()).toBeChecked();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('ship');
    await shot(page, 'blocklib-dialog');
    await dialog.getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, /Added to the library: Sprites/)).toBeVisible();
    expect(kept().find(x => x.name === 'ship')).toMatchObject({ kind: 'sprites', mc: true, from: { file: 'main.asm' } });
    expect(bytes('ship').slice(-128)).toEqual([...Array(64).fill(0x55), ...Array(64).fill(0xaa)]);
  });

  await test.step('again: the sprites are there already, and the table picked in the dialog', async () => {
    await addFromLens(0, 'ships');
    await expect(dialog.getByRole('status')).toContainText('in the library already');
    await which.getByRole('radio').nth(1).check();
    await expect(which.getByRole('radio').nth(1)).toBeChecked();
    await expect(dialog.getByRole('status')).toHaveCount(0);
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('path');
    await expect(dialog.getByRole('radio', { name: 'Low/high byte tables' })).toBeChecked();
    await shot(page, 'blocklib-dialog-table');
    await dialog.getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => kept().find(x => x.name === 'path')).toMatchObject({ kind: 'tables', as: 'lohi' });
    expect(bytes('path')).toEqual([0x18, 1, 0x20, 1, 0x28, 1]);
    // the source is as it was
    expect(readFileSync(main, 'utf8')).toBe(source);
  });

  await test.step('a block that wrote only a text: said, no dialog', async () => {
    await insertScript('words · JavaScript');
    await expect(rows).toHaveCount(2);
    await addFromLens(1, 'words');
    await expect(toast(page, /words has written nothing the library keeps/)).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });

  await test.step('a bitmap: a picture with its colours, as the dialog makes one; nothing else to pick', async () => {
    await insertScript('pic · JavaScript');
    await expect(rows).toHaveCount(3);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await addFromLens(2, 'pic');
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('pic');
    await expect(which).toHaveCount(0);
    await expect(dialog.getByRole('checkbox', { name: 'Multicolor' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => kept().find(x => x.name === 'pic')).toMatchObject({ kind: 'bitmaps', mc: true });
    // (a Koala picture: its load address, then the bitmap)
    expect(bytes('pic').slice(2, 8002)).toEqual(Array.from({ length: 8000 }, (_, i) => i & 255));
  });

  await test.step('the row\'s menu has nothing of the library', async () => {
    await insertScript('Sine table, for a script block · JavaScript');
    await expect(rows).toHaveCount(4);
    await rows.nth(3).click({ button: 'right' });
    const menu = page.getByRole('menuitem');
    await expect(menu.filter({ hasText: 'Show the script table_sine' })).toBeVisible();
    await expect(menu.filter({ hasText: 'Copy…' })).toBeVisible();
    await expect(menu.filter({ hasText: /library/i })).toHaveCount(0);
    await shot(page, 'blocklib-menu');
    await page.keyboard.press('Escape');
  });

  await test.step('the Inspector keeps the bytes, a table\'s and sprites\'; it has no button for the script', async () => {
    const insp = page.locator('.inspector'), rail = page.getByRole('button', { name: 'Inspector', exact: true }), add = insp.getByRole('button', { name: 'Add to library', exact: true });
    const at = async (text: string, label: string) => expect(async () => {
      await editor.locator('.view-line', { hasText: text }).last().click();
      if ((await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
      await expect(insp.getByText(label, { exact: true }).first()).toBeVisible({ timeout: 1500 });
      await expect(add).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    // (a picture is taken with the messages gone: they lie over the buttons)
    const picture = async (name: string) => { if (process.env.MIMIR_E2E_SHOTS) { await add.scrollIntoViewIfNeeded(); await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 }); } await shot(page, name); };
    await rows.nth(3).locator('.asd-go').click();
    await at('@block data', 'sine');
    await expect(insp.getByRole('button', { name: /script .* library/i })).toHaveCount(0);
    await picture('blocklib-inspector-table');
    await insertScript('Sprite animation: spinning star · JavaScript');
    await expect(rows).toHaveCount(5);
    await rows.nth(4).locator('.asd-go').click();
    await at('@block sprite', 'sprites');
    await expect(insp.getByRole('button', { name: /script .* library/i })).toHaveCount(0);
    await picture('blocklib-inspector-sprites');
    await add.click();
    await expect(dialog).toContainText('sprites from');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
