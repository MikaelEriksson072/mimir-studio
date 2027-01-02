/* An animation of sprites for a program of one's own (spec 10.8 and 10.12): drawn in Paint and exported there, taken by the
 * Assembler's template "Sprite animation macro" and played by Mimir's C64; and drawn anew, it is in the next build. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSpriteAnim } from '@mimir/core';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openCodeLib, stubDialogs, toast } from './helpers';
import { block, dialog, field, frameList, newPicture, paintTab, setNumber } from './paint-helpers';

test.use({ start: 'none' });

const vice = 'C:\\C64\\VICE';
const roms = !!process.env.C64_ROMS || (() => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } })();

/** Export → Sprite animation: what is said of it, and the file */
async function exportAnim(page: Page, app: ElectronApplication, to: string): Promise<string> {
  await field(page).hover();
  await page.keyboard.press('Control+Shift+E');
  const d = dialog(page, 'Export');
  await d.getByRole('radio', { name: /^Sprite animation/ }).click();
  await expect(d).toContainText('Sprite animation macro plays it from your own code');
  const said = (await d.locator('.pnt-told').first().textContent())!;
  await stubDialogs(app, { save: to });
  await d.getByRole('button', { name: 'Save…' }).click();
  await expect(d).toHaveCount(0);
  await expect(toast(page, /^Saved .*\.msan\. The Assembler's template Sprite animation macro plays it$/).first()).toBeVisible();
  return said;
}

test('sprites drawn in Paint are exported as an animation, and the Assembler\'s macro plays them in a program of one\'s own', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const dir = join(workDir, 'game'), out = join(workDir, 'hero.msan');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '* = $0810', 'start:', '  sei', 'loop:', '  lda #$fa', 'wait:', '  cmp $d012', '  bne wait', '  jsr anim.play', '  jmp loop', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const editor = page.locator('.scr-editor'), check = page.locator('.scr-check');
  // (anim.play is the macro's, which is not there yet)
  await expect(check).toContainText('Unknown symbol "anim"', { timeout: 15_000 });
  const list = page.getByRole('list', { name: 'The templates' }), stops = list.getByRole('list', { name: 'What stops it' }), add = list.getByRole('button', { name: 'Add to the project' });
  const template = async () => {
    await openCodeLib(page);
    await page.getByRole('tablist', { name: 'Libraries' }).getByRole('tab', { name: /^Templates/ }).click();
    await page.getByRole('textbox', { name: 'Search the libraries' }).fill('anim.play');
    await expect(list.locator('.cl-name')).toHaveText(['Sprite animation macro']);
  };

  await test.step('the template without an animation says where one comes from', async () => {
    await template();
    await list.getByRole('button', { name: /^Sprite animation macro/ }).click();
    await expect(stops).toContainText('No animation yet: draw one in Paint');
    await expect(add).toBeDisabled();
  });

  await test.step('a sprite of two frames, white up to the left and then down to the right, exported', async () => {
    await paintTab(page);
    await newPicture(page, 'Sprites', async (d) => { await setNumber(d, 'Sprites across', 1); await setNumber(d, 'down', 1); await setNumber(d, 'Layers, multicolour', 0); await setNumber(d, 'hires', 1); });
    await block(page, 1, 0, 0, 8, 8);
    await page.keyboard.press('Shift+F');
    await expect(frameList(page)).toHaveCount(2);
    await block(page, 1, 12, 10, 8, 8);
    expect(await exportAnim(page, app, out)).toBe('1 sprite · 2 frames · 2 pictures, 128 bytes.');
    expect(readSpriteAnim(new Uint8Array(readFileSync(out)))).toMatchObject({ sprites: 1, frames: 2, graphics: 2, x: 24, y: 50 });
  });

  await test.step('the template has it chosen, says what does not go, and adds it: the program assembles', async () => {
    await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+f'); await page.keyboard.type('sei'); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    await template();
    await expect(list.getByRole('combobox', { name: 'Animation' }).locator('option:checked')).toHaveText(/^hero\.msan \(exported from Paint: /);
    await expect(list).toContainText('1 sprite · 2 frames · 2 pictures, 128 bytes');
    await list.getByRole('textbox', { name: 'Graphics at' }).fill('$1000');
    await expect(stops).toContainText('$1000-$1fff');
    await expect(add).toBeDisabled();
    await list.getByRole('textbox', { name: 'Graphics at' }).fill('$3000');
    await expect(stops).toHaveCount(0);
    await expect(list.getByLabel('The file it adds')).toContainText('SpriteAnim("hero.msan", ANIM_AT, ANIM_SPRITE, ANIM_SCREEN)');
    await add.click();
    await expect(toast(page, /^Sprite animation macro: sprite_anim\.asm added with sprites\/hero\.msan, main\.asm imports it, jsr anim\.start put in at the caret; jsr anim\.play once a frame plays it/)).toBeVisible();
    await expect(editor.locator('.view-line', { hasText: /^\s+jsr\sanim\.start$/ })).toHaveCount(1);
    await expect(check).toContainText('Ready', { timeout: 15_000 });
    expect(readFileSync(join(dir, 'sprites', 'hero.msan')).equals(readFileSync(out))).toBe(true);
    expect(readFileSync(join(dir, 'sprite_anim.asm'), 'utf8')).toContain('SpriteAnim("sprites/hero.msan", ANIM_AT, ANIM_SPRITE, ANIM_SCREEN)');
    // (Macros and code put away again)
    await page.keyboard.press('Escape');
  });
  if (!roms) return;

  const screen = page.getByRole('region', { name: 'C64 screen' }), tools = page.getByRole('group', { name: 'Debugging' });
  /** the places of the sprite that are white now: the screen's corner is at 32, 35 of the picture */
  const white = (at: readonly (readonly [number, number])[]): Promise<string> => screen.getByRole('img').evaluate((cv: HTMLCanvasElement, at) => {
    const k = cv.width / 384, c = cv.getContext('2d')!;
    return at.map(([x, y]) => { const d = c.getImageData(Math.floor((32 + x) * k), Math.floor((35 + y) * k), 1, 1).data; return d[0] > 230 && d[1] > 230 && d[2] > 230 ? 'x' : '.'; }).join('');
  }, at);
  const plays = async (at: readonly (readonly [number, number])[], all: string[], within = 20_000) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-run-stat')).toContainText('Mimir\'s C64 runs it', { timeout: 60_000 });
    const seen = new Set<string>(), till = Date.now() + within;
    while (Date.now() < till && !all.every(a => seen.has(a))) { seen.add(await white(at)); await page.waitForTimeout(40); }
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toBeHidden();
    expect([...seen]).toEqual(expect.arrayContaining(all));
  };
  await test.step('Mimir\'s C64 shows the one frame and the other', () => plays([[4, 4], [16, 14], [4, 14]], ['x..', '.x.']));

  await test.step('another frame drawn and exported over the project\'s file: it is in the next run, and nothing in the source is changed', async () => {
    const was = readFileSync(join(dir, 'sprite_anim.asm'), 'utf8');
    await page.getByRole('tab', { name: 'Paint', exact: true }).click();
    await field(page).hover();
    await page.keyboard.press('Shift+F');
    await expect(frameList(page)).toHaveCount(3);
    await block(page, 1, 0, 10, 8, 8);
    expect(await exportAnim(page, app, join(dir, 'sprites', 'hero.msan'))).toBe('1 sprite · 3 frames · 3 pictures, 192 bytes.');
    await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
    await expect(check).toContainText('Ready', { timeout: 15_000 });
    // (the Assembler notices a file that is changed a moment after it is: a run started before that has it as it was)
    await expect(() => plays([[4, 4], [16, 14], [4, 14]], ['x..', '.x.', '..x'], 3000)).toPass({ timeout: 60_000 });
    expect(readFileSync(join(dir, 'sprite_anim.asm'), 'utf8')).toBe(was);
  });
});
