/* A block is asked about in the same way where it is made (Insert block) and where it is changed (the Inspector), spec
 * 10.7 (Samma val i Insert block och i inspektorn): Insert block has the Inspector's Script (the window a script is
 * chosen in, the script's inputs, the scripts after it in series: Then, Before, Remove, Then another), its stepper of
 * how many sprites or chars, and its Colours of data and tables; what is chosen there is what the Inspector has once the
 * block is in. Against the built app (apps/desktop/out). */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openScriptPicker, pickScript, scriptPicker, stubDialogs } from './helpers';

test.use({ start: 'none' });

const SHOTS = process.env.MIMIR_E2E_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };

test('Insert block asks as the Inspector does: scripts in series chosen in the same window, their frames played before the block goes in and the block calling them all; the same stepper of how many sprites; Colours of data', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'parity');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const disk = () => readFileSync(file, 'utf8');
  const block = page.locator('.inspector .insp-asm');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const closeInspector = async () => { if ((await rail.getAttribute('aria-expanded')) === 'true') await rail.click(); };
  /** the scripts of a block as a chain of steps (spec 10.7, Färg och steg): each a framed step with its number, in a
   *  colour of its own, a line to the next one that says what goes along it, and a dashed step last for one more */
  const chain = async (root: ReturnType<typeof page.locator>, steps: number) => {
    await expect(root.locator('.gfs-step:not(.gfs-add) .gfs-num')).toHaveText(Array.from({ length: steps }, (_, k) => String(k + 1)));
    await expect(root.locator('.gfs-step.gfs-add .gfs-num')).toHaveText('+');
    await expect(root.locator('.gfs-step .gfs-title')).toHaveText(['Script', ...Array.from({ length: steps }, () => 'Then')]);
    await expect(root.locator('.gfs-link:not(.gfs-link-add)')).toHaveText(Array.from({ length: steps - 1 }, () => 'its sprites go on to'));
    await expect(root.locator('.gfs-link.gfs-link-add')).toHaveText('and then');
    const colours = await root.locator('.gfs-step').evaluateAll(els => els.map(e => getComputedStyle(e).borderLeftColor));
    for (let k = 1; k < colours.length; k++) expect(colours[k], `step ${k + 1} has another colour than the one before it`).not.toBe(colours[k - 1]);
    // a step is set apart from the one before it: a frame of its own with room between them, the line in that room
    const boxes = await root.locator('.gfs-step').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }));
    for (let k = 1; k < boxes.length; k++) expect(boxes[k][0] - boxes[k - 1][1]).toBeGreaterThanOrEqual(16);
    return colours;
  };
  const insertAtEnd = async () => { await closeInspector(); await code.click(); await page.keyboard.press('Control+End'); await page.getByRole('button', { name: 'Insert block' }).click(); await expect(dialog).toBeVisible(); };

  await test.step('scripts in series: Then another, Before and Remove as in the Inspector, played before the block goes in', async () => {
    await insertAtEnd();
    const made = dialog.getByRole('group', { name: 'Made by a script' });
    const pick = made.getByRole('button', { name: 'Script', exact: true }), more = made.getByRole('button', { name: 'Then another' });
    // no script: no series to add to; the first step waits
    await expect(more).toHaveCount(0);
    await expect(made.locator('.gfs-step .gfs-num')).toHaveText(['1']);
    await expect(made.locator('.gfs-link')).toHaveCount(0);
    // the kinds have a colour each, and the one that is on says its own
    const tabs = await dialog.getByRole('radiogroup', { name: 'Kind of block' }).getByRole('radio').evaluateAll(els => els.map(e => getComputedStyle(e.querySelector('svg')!).color));
    expect(new Set(tabs).size).toBeGreaterThanOrEqual(10);
    await pickScript(pick, 'Sprite animation: spinning star · JavaScript');
    await expect(pick).toHaveAttribute('data-value', 'anim_star');
    const preview = dialog.getByRole('group', { name: 'What the script makes' }).getByRole('status', { name: 'The preview' });
    await made.getByRole('group', { name: 'The script\'s inputs' }).getByRole('textbox', { name: 'Input frames' }).fill('4');
    await expect(preview).toContainText('It makes 4 frames', { timeout: 15_000 });
    // Then another: only scripts that take sprites in (the star draws its own and joins them: it is one too)
    const picker = await openScriptPicker(more, 'Templates', 'JavaScript');
    await expect(picker.locator('[role="option"][data-name="anim_rotate"]')).toHaveCount(1);
    await expect(picker.getByRole('button', { name: /^New script/ })).toHaveCount(0);
    await pickScript(more, 'Sprite animation: sprite turned round · JavaScript');
    const step2 = made.getByRole('group', { name: 'Step 2 of the series' });
    await expect(step2.getByRole('button', { name: 'Then 2' })).toHaveAttribute('data-value', 'anim_rotate');
    // it takes the star's sprites and how many frames it was given; its own inputs are fields
    await expect(step2.getByLabel('Input source of anim_rotate takes')).toContainText('sprites');
    await expect(step2.getByLabel('Input frames of anim_rotate takes')).toContainText('frames');
    await step2.getByRole('textbox', { name: 'Input turn of anim_rotate' }).fill('90');
    await expect(preview).toContainText('It makes 4 frames', { timeout: 15_000 });
    await expect(preview).toContainText('turned round');
    // Before puts one between them, Remove takes it out again
    await step2.getByRole('button', { name: 'Put a script before step 2' }).click();
    await expect(scriptPicker(page)).toBeVisible();
    await pickScript(more, 'Sprite animation: sprite flipped over · JavaScript');
    await expect(made.getByRole('button', { name: 'Then 2' })).toHaveAttribute('data-value', 'anim_flip');
    await expect(made.getByRole('button', { name: 'Then 3' })).toHaveAttribute('data-value', 'anim_rotate');
    // (what was typed for the one moved on is kept)
    await expect(made.getByRole('group', { name: 'Step 3 of the series' }).getByRole('textbox', { name: 'Input turn of anim_rotate' })).toHaveValue('90');
    await made.getByRole('button', { name: 'Take step 2 out of the series' }).click();
    await expect(made.getByRole('button', { name: 'Then 3' })).toHaveCount(0);
    await expect(made.getByRole('button', { name: 'Then 2' })).toHaveAttribute('data-value', 'anim_rotate');
    await expect(dialog.getByLabel('The lines')).toContainText('as a block of the scripts anim_star → anim_rotate, which write its lines when it goes in');
    await expect(preview).toContainText('It makes 4 frames', { timeout: 15_000 });
    const inDialog = await chain(made, 2);
    // what the second takes is in the colour of the step it takes it from
    expect(await step2.getByLabel('Input source of anim_rotate takes').evaluate(e => getComputedStyle(e).getPropertyValue('--gfs-from').trim()))
      .toBe(await made.locator('.gfs-step').first().evaluate(e => getComputedStyle(e).getPropertyValue('--gfs').trim()));
    await shot(page, 'parity-insert-series');
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    // the block calls them both, the second with what it takes and what was typed for it
    await expect.poll(disk, { timeout: 20_000 }).toContain('\n// @script anim_star\n// @in  frames  = 4\n// @then anim_rotate\n');
    expect(disk()).toMatch(/\n\/\/ @in {2}source {2}<- sprites\n\/\/ @in {2}frames {2}<- frames\n\/\/ @in {2}turn {4}= 90\n\/\/ @out sprites = star\n\/\/ @out count {3}= star_count\n\/\/ @generated /);
    expect(disk()).toMatch(/\n\.const star_count = \$04 /);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    // the Inspector has what was chosen: the same buttons, the same fields
    await openInspector();
    await expect(block.getByRole('button', { name: 'Script', exact: true })).toHaveAttribute('data-value', 'anim_star');
    await expect(block.getByRole('button', { name: 'Then 2' })).toHaveAttribute('data-value', 'anim_rotate');
    await expect(block.getByRole('textbox', { name: 'Input turn of anim_rotate' })).toHaveValue('90');
    await expect(block.getByRole('status', { name: 'How the block stands' })).toContainText('up to date');
    // the same chain, in the same colours
    expect(await chain(block, 2)).toEqual(inDialog);
    await shot(page, 'parity-inspector-series');
    // one step to undo: the block goes with its scripts' lines
    await page.locator('.scr-editor .inputarea').first().focus();
    await page.keyboard.press('Control+z');
    await expect.poll(disk).not.toContain('@block sprite');
    expect(disk()).not.toContain('@script');
  });

  await test.step('how many sprites: the Inspector\'s stepper, in Insert block and on the block', async () => {
    await insertAtEnd();
    const count = dialog.getByRole('group', { name: 'Sprites in the block' }), field = count.getByRole('textbox', { name: 'Sprites' });
    await expect(field).toHaveValue('1');
    await expect(count.getByRole('button', { name: 'One sprite less' })).toBeDisabled();
    await count.getByRole('button', { name: 'One sprite more' }).click();
    await expect(field).toHaveValue('2');
    await expect(dialog.getByLabel('What the block is')).toHaveText('2 sprites, 128 bytes');
    // a number typed counts as it is typed
    await field.fill('3');
    await expect(dialog.getByLabel('What the block is')).toHaveText('3 sprites, 192 bytes');
    await dialog.getByLabel('Name').fill('ships');
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(disk, { timeout: 10_000 }).toContain('        // sprite 2 of 3: 24×21\n');
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await openInspector();
    const own = block.getByRole('group', { name: 'Sprites in the block' });
    await expect(own.getByRole('textbox', { name: 'Sprites' })).toHaveValue('3');
    await own.getByRole('button', { name: 'One sprite more' }).click();
    await expect(own.getByRole('textbox', { name: 'Sprites' })).toHaveValue('4');
    await expect.poll(disk, { timeout: 10_000 }).toMatch(/\/\/ sprite 3(?: of 4)?: 24×21\n/);
  });

  await test.step('Colours of data: ticked in Insert block, the mark says so and the Inspector has it ticked', async () => {
    await insertAtEnd();
    await dialog.getByRole('radio', { name: 'Data', exact: true }).click();
    const colours = dialog.getByRole('checkbox', { name: 'Colours' });
    await expect(colours).not.toBeChecked();
    // (words are no colours: the tick is for bytes)
    await dialog.getByRole('radio', { name: 'Words', exact: true }).click();
    await expect(colours).toHaveCount(0);
    await dialog.getByRole('radio', { name: 'Bytes', exact: true }).click();
    await colours.check();
    await expect(dialog.getByLabel('The lines')).toContainText('// @block data colours');
    await dialog.getByLabel('Name').fill('bars');
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(disk, { timeout: 10_000 }).toContain('\n// @block data colours\nbars:\n');
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await openInspector();
    await expect(block.getByRole('checkbox', { name: 'Colours' })).toBeChecked();
    await shot(page, 'parity-inspector-colours');
  });
});
