/* The alternatives of a script block's input (spec 10.7, Alternativ i en lista): an input that is a bool, or whose type
 * names the values it is meant to be (text of over|cut|after, byte of 1|2|4|8), has a list of them in place of a field
 * to type in: in the block's dialog, in the Inspector's Script and in Insert block. The list's first line is the
 * script's own value, and Another value… gives the field back (a name of the program, arithmetic). */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** a script of the library: a bool, a text and a number that are each one of a few, and a number that is any */
const PICK = [
  '// @about A table of steps: so many values, so far apart',
  '// @in  mirror: bool = false                      // the table the other way round',
  '// @in  how:    text of over|cut|after = "over"   // how it is joined: over (as it is), cut (every value halved) or after (a 0 after it)',
  '// @in  step:   byte of 1|2|4|8 = 2               // how far apart the values are',
  '// @in  count:  byte = 4                          // how many values',
  '// @out table:  byte[] table                      // the values',
  'const { mirror, how, step, count } = block.inputs;',
  'let t = Array.from({ length: count }, (_, i) => i * step);',
  'if (mirror) t.reverse();',
  'if (how === "cut") t = t.map(v => v >> 1);',
  'if (how === "after") t.push(0);',
  'block.output("table", t);',
  '',
].join('\n');

test('the inputs of a script block that have alternatives are lists: true and false, and the values a type names; the script\'s own value first, a value written that is none of them kept, Another value… for a name or arithmetic', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'choices');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', '.const WIDE = 1', 'start:  lda steps', '        rts', ''].join('\n'));
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Scripts', 'pick.js'), PICK);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const editor = page.locator('.scr-editor');
  const disk = () => readFileSync(file, 'utf8');
  const flat = () => disk().replace(/ +/g, ' ');
  const insert = page.getByRole('dialog', { name: 'Insert block' }), own = page.getByRole('dialog', { name: 'Script block' });
  const lens = (name: string | RegExp) => editor.locator('.codelens-decoration a', { hasText: name });
  const list = (d: typeof insert, name: string) => d.getByRole('combobox', { name: `Input ${name}`, exact: true });

  await test.step('Insert block → Script: a bool and the inputs whose type names their values are lists, the others fields', async () => {
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await insert.getByRole('radio', { name: 'Script' }).click();
    await insert.getByLabel('Script', { exact: true }).selectOption({ label: 'pick · JavaScript' });
    const inputs = insert.getByRole('table', { name: 'Inputs' });
    await expect(inputs.getByRole('row')).toHaveCount(4);
    // (the type is said as the script wrote it)
    await expect(inputs.getByRole('row').nth(1)).toContainText('text of over|cut|after');
    await expect(list(insert, 'mirror').locator('option')).toHaveText(["false (the script's own)", 'true', 'false', 'Another value…']);
    await expect(list(insert, 'how').locator('option')).toHaveText(["over (the script's own)", 'over', 'cut', 'after', 'Another value…']);
    await expect(list(insert, 'step').locator('option')).toHaveText(["2 (the script's own)", '1', '2', '4', '8', 'Another value…']);
    for (const n of ['mirror', 'how', 'step']) await expect(list(insert, n)).toHaveValue('');
    // count is any number: a field, as before
    await expect(insert.getByRole('textbox', { name: 'Input count', exact: true })).toHaveAttribute('placeholder', '4');
    await expect(insert.getByRole('textbox', { name: 'Input how', exact: true })).toHaveCount(0);
  });

  await test.step('a value chosen is written as the source has it; Another value… gives the field, for a name of the program, and the list takes the name in', async () => {
    await list(insert, 'how').selectOption({ label: 'after' });
    await expect(list(insert, 'how')).toHaveValue('"after"');
    await list(insert, 'step').selectOption({ label: '8' });
    await expect(insert.getByLabel('Input step reads')).toContainText('$08');
    await list(insert, 'mirror').selectOption({ label: 'Another value…' });
    const typed = insert.getByRole('textbox', { name: 'Input mirror', exact: true });
    await expect(typed).toBeVisible();
    await expect(list(insert, 'mirror')).toHaveCount(0);
    await typed.fill('WIDE');
    await shot(page, 'input-choices-dialog');
    await insert.getByRole('button', { name: 'Input mirror: back to its list' }).click();
    await expect(typed).toHaveCount(0);
    await expect(list(insert, 'mirror')).toHaveValue('WIDE');
    await expect(list(insert, 'mirror').locator('option')).toHaveText(["false (the script's own)", 'true', 'false', 'WIDE', 'Another value…']);
    await insert.getByLabel('Label of table').fill('steps');
    await insert.getByRole('button', { name: 'Run and insert' }).click();
    await expect(insert).toBeHidden();
    await expect.poll(flat).toContain('\n// @script pick\n// @in mirror = WIDE\n// @in how = "after"\n// @in step = 8\n// @out table = steps\n// @generated ');
    // four steps of 8, the other way round, and the 0 after them
    expect(disk()).toContain('        .byte $18, $10, $08, $00, $00\n');
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });

  await test.step('Edit… shows what the source has in the lists; the first line takes a value away: the script\'s own again', async () => {
    await lens('Edit…').click();
    await expect(list(own, 'how')).toHaveValue('"after"');
    await expect(list(own, 'step')).toHaveValue('8');
    await expect(list(own, 'mirror')).toHaveValue('WIDE');
    await list(own, 'how').selectOption({ index: 0 });
    await list(own, 'mirror').selectOption({ label: 'true' });
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(flat).toContain('\n// @script pick\n// @in mirror = true\n// @in step = 8\n// @out table = steps\n// @generated ');
    expect(disk()).toContain('        .byte $18, $10, $08, $00\n');
    expect(disk()).not.toContain('@in  how');
  });

  await test.step('a value typed in the source that is none of them is a line of the list, kept until another is chosen', async () => {
    writeFileSync(file, disk().replace(/\/\/ @in +step += 8/, '// @in  step   = 2+1'));
    await expect(editor.locator('.view-line', { hasText: '2+1' })).toBeVisible({ timeout: 15_000 });
    await lens('Edit…').click();
    await expect(list(own, 'step')).toHaveValue('2+1');
    await expect(list(own, 'step').locator('option')).toHaveText(["2 (the script's own)", '1', '2', '4', '8', '2+1', 'Another value…']);
    await expect(own.getByLabel('Input step of pick reads').or(own.getByLabel('Input step reads'))).toContainText('$03');
    // (arithmetic that comes to one of them is that one)
    await list(own, 'step').selectOption({ label: 'Another value…' });
    await own.getByRole('textbox', { name: 'Input step', exact: true }).fill('2*2');
    await own.getByRole('button', { name: 'Input step: back to its list' }).click();
    await expect(list(own, 'step')).toHaveValue('4');
    await own.getByRole('button', { name: 'Cancel' }).click();
    await expect(own).toBeHidden();
  });
});

test('the Inspector\'s Script and Insert block show a script\'s bool and its named values as lists: a value chosen runs the script with it', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'choices2');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, 0', '// @end', 'after:  .byte $aa', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const flat = () => disk().replace(/ +/g, ' ');
  const state = block.getByRole('status', { name: 'How the block stands' });

  await test.step('the Inspector: the star\'s filled is a list of true and false; false chosen draws its edge only, at once', async () => {
    await line(/ship:\s+\.fill/).click();
    await openInspector();
    await block.getByRole('combobox', { name: 'Script', exact: true }).selectOption({ label: 'Sprite animation: spinning star · JavaScript' });
    await expect.poll(flat).toContain('\n// @script anim_star\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    await openInspector();
    await expect(state).toContainText('up to date');
    const filled = block.getByRole('combobox', { name: 'Input filled', exact: true });
    await expect(filled).toHaveValue('');
    await expect(filled.locator('option')).toHaveText(["true (the script's own)", 'true', 'false', 'Another value…']);
    // (a number is a field as it was)
    await expect(block.getByRole('textbox', { name: 'Input frames', exact: true })).toHaveAttribute('placeholder', '16');
    const before = disk();
    await filled.selectOption({ label: 'false' });
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in filled = false\n// @out sprites = ship\n');
    await openInspector();
    await expect(state).toContainText('up to date');
    await expect(filled).toHaveValue('false');
    // its sprites are others: the edge has fewer pixels than the star filled in
    const bytes = (s: string) => s.split('\n').filter(l => /^\s+\.byte /.test(l)).join('\n');
    expect(bytes(disk())).not.toBe(bytes(before));
    await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await shot(page, 'input-choices-inspector');
    // the first line: the script's own value again, the line gone from the block
    await filled.selectOption({ index: 0 });
    await expect.poll(flat).toContain('\n// @script anim_star\n// @out sprites = ship\n');
    expect(bytes(disk())).toBe(bytes(before));
  });

  await test.step('the Inspector: Another value… gives the field, Enter runs the script with what is typed, and the list is back and shows which of them it is', async () => {
    await openInspector();
    const filled = block.getByRole('combobox', { name: 'Input filled', exact: true });
    await filled.selectOption({ label: 'Another value…' });
    const typed = block.getByRole('textbox', { name: 'Input filled', exact: true });
    await typed.fill('1-1');
    await typed.press('Enter');
    await expect.poll(flat).toContain('\n// @in filled = 1-1\n');
    // (run with it, the input is its list again: 1-1 is false)
    await openInspector();
    await expect(filled).toHaveValue('false');
    await expect(typed).toHaveCount(0);
    // and the way back without a value typed
    await filled.selectOption({ label: 'Another value…' });
    await block.getByRole('button', { name: 'Input filled: back to its list' }).click();
    await expect(filled).toHaveValue('false');
  });

  await test.step('Insert block: a script that makes sprites has the same lists among its inputs, and what is chosen goes into the block', async () => {
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    const dialog = page.getByRole('dialog', { name: 'Insert block' });
    await dialog.getByRole('radio', { name: 'Sprites', exact: true }).click();
    await dialog.getByRole('button', { name: 'Animations and scripts…' }).click();
    await dialog.getByRole('listbox', { name: 'Scripts that make sprites' }).getByRole('option', { name: /Spinning star/ }).first().click();
    const ins = dialog.getByRole('group', { name: 'The script\'s inputs' });
    await expect(ins.getByRole('combobox', { name: 'Input filled', exact: true }).locator('option')).toHaveText(["true (the script's own)", 'true', 'false', 'Another value…']);
    await expect(ins.getByRole('combobox', { name: 'Input join', exact: true }).locator('option')).toHaveText(["over (the script's own)", 'over', 'cut', 'after', 'Another value…']);
    await ins.getByRole('combobox', { name: 'Input filled', exact: true }).selectOption({ label: 'false' });
    await ins.getByRole('textbox', { name: 'Input frames' }).fill('4');
    await expect(dialog.getByRole('group', { name: 'What the script makes' }).getByRole('status', { name: 'The preview' })).toContainText('It makes 4 frames', { timeout: 15_000 });
    await shot(page, 'input-choices-insert');
    await expect(dialog.getByLabel('Name')).toHaveValue('star');
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(flat, { timeout: 15_000 }).toMatch(/\n\/\/ @script anim_star\d*\n\/\/ @in frames = 4\n\/\/ @in filled = false\n\/\/ @out sprites = star\n/);
  });
});
