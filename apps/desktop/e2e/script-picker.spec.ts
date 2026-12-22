/* The window a script is chosen in (spec 10.7, Skriptväljaren): the script block's dialog and the Inspector's Script
 * have a button where the long pull-down list of every script and template was; it opens a window with the tabs Your
 * scripts and Templates, each divided into Sprites, Chars, Bitmaps, Screens and Other. A script of one's own is put in
 * its category by what it does (read from the script), and the window says why. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScriptPicker, scriptPicker, stubDialogs } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** scripts of one's own, in the script library: none of them says its category but boxes and wrong */
const OWN: Record<string, string> = {
  'ship.js': ['// Draws the player\'s ship.', '// @in  frames: byte = 4', '// @out ship: sprite[frames]', 'block.output("ship", Array.from({ length: block.inputs.frames }, () => Array(64).fill(0)));', ''].join('\n'),
  'mirror.py': ['# @about Every sprite mirrored', '# @in  source: sprite[] = []', '# @out sprites: sprite[]', 'block.output("sprites", block.inputs["source"])', ''].join('\n'),
  'font_widths.js': ['// How wide each char of a font is.', '// @out widths: byte[]', 'block.output("widths", [8, 8, 6]);', ''].join('\n'),
  'ramp.js': ['// @about Eight values going up', '// @out ramp: byte[8]', 'block.output("ramp", [0, 1, 2, 3, 4, 5, 6, 7]);', ''].join('\n'),
  'boxes.js': ['// @about Rows of a screen of boxes', '// @category screens', '// @out rows: byte[]', 'block.output("rows", [1, 2]);', ''].join('\n'),
  'wrong.js': ['// @about A table with a category that is none', '// @category tables', '// @out t: byte[]', 'block.output("t", [1]);', ''].join('\n'),
};

test('the window a script is chosen in: Your scripts and Templates in tabs, each in categories; a script of one\'s own sorted by what it does, with why; a search, the keyboard, and Esc that closes the window alone', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'pick');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:  rts\n');
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  for (const [name, text] of Object.entries(OWN)) writeFileSync(join(userData, 'library', 'Scripts', name), text);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const insert = page.getByRole('dialog', { name: 'Insert block' }), picker = scriptPicker(page);
  const button = insert.getByRole('button', { name: 'Script', exact: true });
  const cats = picker.getByRole('radiogroup', { name: 'Category' }), list = picker.getByRole('listbox'), detail = picker.getByRole('region', { name: 'The script picked' });
  const group = (name: string) => list.getByRole('group', { name, exact: true }).getByRole('option');
  const cat = (name: string) => cats.getByRole('radio', { name: new RegExp(`^${name}`) });

  await test.step('the button where the list was opens the window, with the caret in its search', async () => {
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    // (the dialog starts with the first of one's own scripts, as its list did)
    await expect(button).toHaveAttribute('data-value', 'boxes');
    await expect(button).toHaveText(/boxes.*JavaScript/);
    await expect(insert.getByRole('combobox', { name: 'Script' })).toHaveCount(0);
    await button.click();
    await expect(picker).toBeVisible();
    await expect(picker).toHaveAttribute('aria-label', 'Script');
    await expect(picker.getByRole('searchbox', { name: 'Search the scripts' })).toBeFocused();
    await expect(picker.getByRole('tab')).toHaveText([/^Your scripts6$/, /^Templates\d+$/]);
  });

  await test.step('Your scripts: each in the category of what it does, those that draw before those that change', async () => {
    await openScriptPicker(button, 'Your scripts');
    await expect(list.getByRole('group')).toHaveCount(4);
    await expect(group('Sprites')).toHaveText([/^ship.*draws sprites.*JavaScript · library.*Draws the player's ship/, /^mirror.*changes sprites.*Python · library.*Every sprite mirrored/]);
    await expect(group('Chars')).toHaveText([/^font_widths.*table/]);
    await expect(group('Screens')).toHaveText([/^boxes.*table/]);
    await expect(group('Other')).toHaveText([/^ramp.*table/, /^wrong.*table/]);
    // the categories with how many each has; one with none cannot be chosen
    await expect(cats.getByRole('radio')).toHaveText(['All6', 'Sprites2', 'Chars1', 'Bitmaps0', 'Screens1', 'Other2']);
    await expect(cat('Bitmaps')).toBeDisabled();
    await expect(cat('All')).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'script-picker-own');
    await cat('Sprites').click();
    await expect(list.getByRole('option')).toHaveText([/^ship/, /^mirror/]);
    await expect(list.getByRole('group')).toHaveCount(1);
    await cat('All').click();
    await expect(list.getByRole('option')).toHaveCount(6);
  });

  await test.step('the script picked is described: what it takes and gives, where it is sorted and why', async () => {
    await list.locator('[data-name="ship"]').click();
    await expect(list.locator('[data-name="ship"]')).toHaveAttribute('aria-selected', 'true');
    await expect(detail).toContainText('Draws the player\'s ship.');
    await expect(detail.getByLabel('How it is sorted')).toHaveText('Sprites · draws sprites: its output ship is sprite[frames]');
    await expect(detail).toContainText('frames: byte = 4');
    await expect(detail).toContainText('ship: sprite[frames]');
    await expect(detail).toContainText('// @category sprite');
    await list.locator('[data-name="mirror"]').click();
    await expect(detail.getByLabel('How it is sorted')).toHaveText('Sprites · changes sprites: its output sprites is sprite[]');
    // (by its name when it declares no graphics, and by its own line when it has one)
    await list.locator('[data-name="font_widths"]').click();
    await expect(detail.getByLabel('How it is sorted')).toHaveText('Chars · table: its name speaks of font');
    await list.locator('[data-name="boxes"]').click();
    await expect(detail.getByLabel('How it is sorted')).toHaveText('Screens · table: its line @category screen says so');
    await expect(detail).not.toContainText('says it outright');
    // (a word that is no category is said, and the script is sorted as if the line were not there)
    await list.locator('[data-name="wrong"]').click();
    await expect(detail.getByLabel('How it is sorted')).toHaveText('Other · table: it gives no graphics and takes none');
    await expect(detail).toContainText('@category tables: a category is sprite, char, bitmap, screen or other');
  });

  await test.step('a search narrows the list and the counts; the arrows move and Enter chooses', async () => {
    await picker.getByRole('searchbox').fill('table');
    await expect(list.getByRole('option')).toHaveText([/^font_widths/, /^boxes/, /^ramp/, /^wrong/]);
    await expect(cats.getByRole('radio')).toHaveText(['All4', 'Sprites0', 'Chars1', 'Bitmaps0', 'Screens1', 'Other2']);
    await expect(picker.getByRole('tab').first()).toHaveText('Your scripts4');
    await picker.getByRole('searchbox').fill('no such thing');
    await expect(list.getByRole('option')).toHaveCount(0);
    await expect(list.getByRole('status')).toHaveText('Nothing of your scripts matches “no such thing”.');
    await expect(picker.getByRole('button', { name: 'Choose' })).toBeDisabled();
    await picker.getByRole('searchbox').fill('python');
    await expect(list.getByRole('option')).toHaveText([/^mirror/]);
    await picker.getByRole('searchbox').fill('');
    // (from the first row: down twice is the font's, and Enter takes it)
    await list.locator('[data-name="ship"]').click();
    await picker.getByRole('searchbox').focus();
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('[data-name="mirror"]')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('[data-name="font_widths"]')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(insert).toBeVisible();
    await expect(button).toHaveAttribute('data-value', 'font_widths');
    await expect(button).toHaveText(/font_widths.*JavaScript/);
    await expect(insert.getByText('from the script library')).toBeVisible();
    await expect(insert.getByLabel('Label of widths')).toHaveValue('widths');
  });

  await test.step('opened again it is at the script chosen now; Esc and a click outside close the window alone', async () => {
    await button.click();
    await expect(picker.getByRole('tab', { name: /^Your scripts/ })).toHaveAttribute('aria-selected', 'true');
    await expect(list.locator('[data-name="font_widths"]')).toHaveAttribute('aria-selected', 'true');
    await expect(list.locator('[data-name="font_widths"]')).toContainText('chosen now');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(insert).toBeVisible();
    await expect(button).toBeFocused();
    await button.click();
    await expect(picker).toBeVisible();
    await page.mouse.click(8, 300);
    await expect(picker).toHaveCount(0);
    await expect(insert).toBeVisible();
    await expect(button).toHaveAttribute('data-value', 'font_widths');
  });

  await test.step('Templates: in a language at a time, every category; one chosen is added to the project and is among Your scripts then', async () => {
    await openScriptPicker(button, 'Templates', 'JavaScript');
    await expect(list.getByRole('group')).toHaveCount(5);
    await expect(cats.getByRole('radio')).toHaveText([/^All\d+$/, /^Sprites[1-9]\d*$/, /^Chars[1-9]\d*$/, /^Bitmaps[1-9]\d*$/, /^Screens[1-9]\d*$/, /^Other[1-9]\d*$/]);
    for (const c of ['Sprites', 'Chars', 'Bitmaps', 'Screens', 'Other']) await expect(cat(c)).toBeEnabled();
    const js = await list.getByRole('option').count();
    await expect(group('Sprites').first()).toHaveText(/^Bouncing ball.*draws sprites.*anim_ball/);
    await cat('Other').click();
    await expect(list.getByRole('group')).toHaveCount(1);
    await expect(list.locator('[data-name="anim_star"]')).toHaveCount(0);
    await list.locator('[data-name="table_sine"]').click();
    await expect(detail).toContainText('JavaScript · template table_sine');
    await expect(detail).toContainText('A copy of it goes in the project\'s scripts');
    await expect(detail.getByLabel('How it is sorted')).toContainText('Other · table');
    await shot(page, 'script-picker-templates');
    // (the same templates in Python)
    await openScriptPicker(button, 'Templates', 'Python');
    await expect(list.getByRole('option')).toHaveCount(js);
    await expect(list.locator('[data-code="js"]')).toHaveCount(0);
    await openScriptPicker(button, 'Templates', 'JavaScript');
    await list.locator('[data-name="table_sine"]').dblclick();
    await expect(picker).toHaveCount(0);
    await expect(button).toHaveAttribute('data-value', 'table_sine');
    await expect(insert.getByLabel('Label of sine')).toHaveValue('sine');
    // the copy is the project's now, under Other with the library's
    await openScriptPicker(button);
    await expect(picker.getByRole('tab', { name: /^Your scripts/ })).toHaveAttribute('aria-selected', 'true');
    await expect(group('Other')).toHaveText([/^ramp/, /^table_sine.*JavaScript · project/, /^wrong/]);
    await expect(list.locator('[data-name="table_sine"]')).toContainText('chosen now');
    await picker.getByRole('button', { name: 'Cancel' }).click();
    await expect(picker).toHaveCount(0);
    await expect(insert).toBeVisible();
  });
});
