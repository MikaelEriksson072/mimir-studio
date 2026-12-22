/* A script block and the library (spec 10.7, Skriptblock → Till biblioteket): + Add to library… on the line over the block,
 * between Copy… and Delete…, keeps what it has written (with more than one thing to keep the dialog asks which; screens
 * and texts are not kept, which is said); the menu of its row in Scripts in the code keeps its script in the script
 * library; the Inspector has both. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

test('a script block and the library: the line over it keeps what it wrote (which of them is asked, a text only says why not), its row\'s menu its script, the Inspector both', async ({ workDir: work, userData, app, page }) => {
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
  const scriptFile = (name: string) => join(userData, 'library', 'Scripts', `${name}.js`);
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
    await expect(lens.first().locator('a')).toHaveText([/Run again/, 'Edit…', /Copy…/, /Add to library…/, /Delete…/, /.+/]);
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

  await test.step('the row\'s menu keeps the script, between Copy… and Delete…; one that is there says so', async () => {
    const menu = page.getByRole('menuitem');
    // (a script of the library, that the project has no copy of)
    await rows.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'The script ships is in the library', exact: true }).click();
    await expect(toast(page, '"ships" is in the library already')).toBeVisible();
    await insertScript('Sine table, for a script block · JavaScript');
    await expect(rows).toHaveCount(4);
    expect(existsSync(scriptFile('table_sine'))).toBe(false);
    await rows.nth(3).click({ button: 'right' });
    const names = await menu.allTextContents(), at = names.findIndex(n => n.includes('Add the script table_sine to the library'));
    expect(names[at - 1]).toContain('Copy…');
    expect(names[at + 1]).toContain('Delete…');
    await shot(page, 'blocklib-menu');
    await menu.nth(at).click();
    await expect(toast(page, '"table_sine" saved in the library')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => existsSync(scriptFile('table_sine'))).toBe(true);
    await rows.nth(3).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'The script table_sine is in the library', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('the Inspector has both: a table\'s bytes and its script beside each other, sprites\' under their preview', async () => {
    const insp = page.locator('.inspector'), rail = page.getByRole('button', { name: 'Inspector', exact: true });
    const at = async (text: string, seen: string) => expect(async () => {
      await editor.locator('.view-line', { hasText: text }).last().click();
      if ((await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
      await expect(insp.getByRole('button', { name: seen, exact: true })).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await rows.nth(3).locator('.asd-go').click();
    await at('@block data', 'The script table_sine is in the library');
    await expect(insp.getByRole('button', { name: 'The script table_sine is in the library' })).toBeDisabled();
    await expect(insp.getByRole('button', { name: 'Add to library', exact: true })).toHaveCount(1);
    // (a picture is taken with the messages gone: they lie over the buttons)
    if (process.env.MIMIR_E2E_SHOTS) { await insp.getByRole('button', { name: 'The script table_sine is in the library' }).scrollIntoViewIfNeeded(); await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 }); }
    await shot(page, 'blocklib-inspector-table');
    await insertScript('Sprite animation: spinning star · JavaScript');
    await expect(rows).toHaveCount(5);
    await rows.nth(4).locator('.asd-go').click();
    await at('@block sprite', 'Add the script anim_star to the library');
    // (a picture is taken with the messages gone: they lie over the buttons)
    if (process.env.MIMIR_E2E_SHOTS) { await insp.getByRole('button', { name: 'Add the script anim_star to the library' }).scrollIntoViewIfNeeded(); await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 }); }
    await shot(page, 'blocklib-inspector-sprites');
    await insp.getByRole('button', { name: 'Add the script anim_star to the library' }).click();
    await expect(insp.getByRole('button', { name: 'The script anim_star is in the library' })).toBeDisabled();
    await expect.poll(() => existsSync(scriptFile('anim_star'))).toBe(true);
    await insp.getByRole('button', { name: 'Add to library', exact: true }).click();
    await expect(dialog).toContainText('sprites from');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
