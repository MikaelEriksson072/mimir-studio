/* Paint's tools (spec 10.12), one after the other in the app: those that take a colour or a part of the picture, pull and copy it,
 * choose what is worked on, and move the view; the aids to draw with (mirrored, over the edges, two colours mixed), the quick
 * wheel, a tool for as long as its key is held, and letters. And another mode and another size for what is drawn. What each did is
 * read off the picture as it is saved. */
import { join } from 'node:path';
import { NONE, type PaintDoc } from '@mimir/core';
import { expect, test } from './fixtures';
import { bar, dialog, dock, field, fit, fromMenu, inkAt, layers, newPicture, number, paintTab, places, savedAs, setNumber, stroke, tool } from './paint-helpers';
import type { Page } from '@playwright/test';

const options = '.pnt-options';
/** one of the sixteen colours as the first one, by its key */
const colour = async (page: Page, c: number): Promise<void> => { await field(page).hover(); await page.keyboard.press(c < 8 ? `${c + 1}` : `Shift+${c - 7}`); };
/** how many pixels of a part of a layer have each colour */
const inks = (d: PaintDoc, x: number, y: number, w: number, h: number, frame = 0): Map<number, number> => { const m = new Map<number, number>(); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const c = inkAt(d, i, j, { frame }); m.set(c, (m.get(c) ?? 0) + 1); } return m; };
/** a filled rectangle in a colour */
async function block(page: Page, c: number, x: number, y: number, w: number, h: number): Promise<void> {
  await field(page).hover(); await page.keyboard.press('r');
  await expect(tool(page, 'Rectangle')).toBeChecked();
  await page.locator(options).getByRole('radio', { name: 'Filled' }).click();
  await colour(page, c);
  await stroke(page, [[x, y], [x + w - 1, y + h - 1]]);
}
const first = (page: Page) => page.getByLabel(/^The first colour: /);

test('the tools that take, pull, copy and choose: each does what it says', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'tools.mpnt'), now = () => savedAs(page, app, to), take = async (key: string, name: string) => { await field(page).hover(); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); await expect(tool(page, name)).toBeChecked(); };
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 64, 64);
  await block(page, 6, 160, 16, 64, 64);

  await test.step('a colour is picked off the picture, by its tool and with Alt in one that draws', async () => {
    await take('i', 'Pick a colour');
    await stroke(page, [[40, 40]]);
    await expect(first(page)).toHaveAttribute('aria-label', /: red/i);
    await take('b', 'Brush');
    const at = (await places(page))(190, 40);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Alt');
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up('Alt');
    await expect(first(page)).toHaveAttribute('aria-label', /: blue/i);
    await expect(tool(page, 'Brush')).toBeChecked();
  });
  await test.step('the eraser takes away, and what was there is seen no more', async () => {
    await take('e', 'Eraser');
    await setNumber(page.locator(options), 'Size', 8);
    await stroke(page, [[30, 30], [60, 30]]);
    const d = await now();
    expect([inkAt(d, 45, 30), inkAt(d, 45, 45)]).toEqual([NONE, 2]);
  });
  await test.step('a cell\'s colour is changed in that cell alone', async () => {
    await take('k', 'Cell colour');
    await colour(page, 5);
    await stroke(page, [[36, 60]]);
    const d = await now();
    expect(inks(d, 32, 56, 8, 8)).toEqual(new Map([[5, 64]]));
    expect([inkAt(d, 31, 60), inkAt(d, 40, 60), inkAt(d, 36, 64)]).toEqual([2, 2, 2]);
  });
  await test.step('the clone stamp draws what is somewhere else', async () => {
    await take('s', 'Clone stamp');
    await setNumber(page.locator(options), 'Size', 16);
    const at = await places(page), from = at(36, 60), there = at(120, 60);
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down('Alt'); await page.mouse.click(from.x, from.y); await page.keyboard.up('Alt');
    await page.mouse.move(there.x, there.y); await page.mouse.down(); await page.mouse.up();
    const d = await now();
    expect([inkAt(d, 120, 60), inkAt(d, 114, 60), inkAt(d, 120, 72)]).toEqual([5, 2, NONE]);
  });
  await test.step('smear pulls the pixels along', async () => {
    await take('s', 'Smear');
    await setNumber(page.locator(options), 'Size', 8);
    await stroke(page, [[200, 76], [200, 92]]);
    const d = await now();
    expect(inks(d, 196, 80, 8, 8).get(6) ?? 0).toBeGreaterThan(10);
  });
  await test.step('the wand takes the pixels of a colour, the lasso what is drawn round, and a selection is filled, cleared and left', async () => {
    await take('w', 'Wand');
    await stroke(page, [[170, 20]]);
    await expect(page.locator(options).getByRole('button', { name: 'The rest' })).toBeVisible();
    await colour(page, 7);
    await page.keyboard.press('Control+Enter');
    let d = await now();
    expect([inkAt(d, 170, 20), inkAt(d, 223, 79 - 12), inkAt(d, 120, 60)]).toEqual([7, 7, 5]);
    // (begun in what is selected a drag would move that)
    await field(page).hover();
    await page.keyboard.press('Control+d');
    await take('m', 'Lasso');
    await stroke(page, [[176, 24], [208, 24], [208, 48], [176, 48], [176, 24]]);
    await field(page).hover();
    await page.keyboard.press('Delete');
    d = await now();
    expect([inkAt(d, 190, 36), inkAt(d, 170, 36)]).toEqual([NONE, 7]);
    await page.keyboard.press('Escape');
    await expect(page.locator(options).getByRole('button', { name: 'The rest' })).toHaveCount(0);
  });
  await test.step('a gradient goes from the first colour to the second over what is selected', async () => {
    await take('m', 'Select');
    await stroke(page, [[16, 104], [303, 151]]);
    await colour(page, 0);
    await page.getByRole('group', { name: 'The sixteen colours' }).getByRole('button', { name: /^white/i }).click({ button: 'right' });
    await take('g', 'Gradient');
    await stroke(page, [[16, 128], [303, 128]]);
    const d = await now(), left = inks(d, 16, 104, 16, 48), right = inks(d, 288, 104, 16, 48), middle = inks(d, 150, 104, 24, 48);
    expect([left.get(0)! > 600, right.get(1)! > 600, middle.has(0) && middle.has(1)]).toEqual([true, true, false]);
    expect([...middle.keys()].every(c => c !== NONE)).toBe(true);
    expect([inkAt(d, 15, 128), inkAt(d, 160, 103), inkAt(d, 160, 152)]).toEqual([NONE, NONE, NONE]);
    await field(page).hover();
    await page.keyboard.press('Control+d');
  });
  await test.step('letters are typed where they begin, and put down with Enter', async () => {
    await take('t', 'Text');
    await colour(page, 1);
    await stroke(page, [[240, 24]]);
    const text = page.getByRole('textbox', { name: 'The text' });
    await expect(text).toBeFocused();
    await text.pressSequentially('HI');
    await text.press('Enter');
    await expect(text).toBeDisabled();
    const d = await now(), n = inks(d, 232, 16, 60, 40);
    expect(n.get(1) ?? 0).toBeGreaterThan(20);
  });
  await test.step('a curve is a line that is bent and clicked', async () => {
    await take('l', 'Curve');
    await setNumber(page.locator(options), 'Size', 1);
    await colour(page, 3);
    await stroke(page, [[20, 180], [120, 180]]);
    const at = (await places(page))(70, 196);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.mouse.click(at.x, at.y);
    const d = await now(), low = Math.max(...Array.from({ length: 40 }, (_, i) => (inks(d, 20, 160 + i, 101, 1).has(3) ? 160 + i : 0)));
    expect([inkAt(d, 20, 180), inkAt(d, 120, 180), inkAt(d, 70, 180)]).toEqual([3, 3, NONE]);
    expect(low).toBeGreaterThan(184);
  });
});

test('what is drawn is mirrored, goes over the edges and is mixed of two colours; the wheel, and a tool for as long as its key is held', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'aids.mpnt'), now = () => savedAs(page, app, to);
  await paintTab(page);
  await newPicture(page, 'Hires');
  await page.keyboard.press('b');
  await setNumber(page.locator(options), 'Size', 2);
  await colour(page, 2);
  await test.step('mirrored left and right, and up and down', async () => {
    await page.keyboard.press('y');
    await page.keyboard.press('Shift+Y');
    await stroke(page, [[20, 20], [40, 20]]);
    const d = await now();
    for (const [x, y] of [[30, 20], [289, 20], [30, 179], [289, 179]]) expect(inkAt(d, x, y), `${x}, ${y}`).toBe(2);
    await field(page).hover();
    await page.keyboard.press('y');
    await page.keyboard.press('Shift+Y');
  });
  await test.step('over the edges: what goes out at one side comes in at the other', async () => {
    await setNumber(page.locator(options), 'Size', 8);
    await field(page).hover();
    await page.keyboard.press('Shift+T');
    await stroke(page, [[1, 100], [10, 100]]);
    const d = await now();
    expect([inkAt(d, 4, 100), inkAt(d, 318, 100)]).toEqual([2, 2]);
    // (and a shape that is drawn out over the edge)
    await block(page, 5, 304, 140, 32, 8);
    const s = await now();
    expect([inks(s, 304, 140, 16, 8).get(5), inks(s, 0, 140, 16, 8).get(5), inks(s, 0, 0, 320, 200).get(5)]).toEqual([128, 128, 256]);
    await field(page).hover();
    await page.keyboard.press('Shift+T');
    await page.keyboard.press('b');
    await colour(page, 2);
  });
  await test.step('two colours mixed in dots', async () => {
    await page.getByRole('group', { name: 'The sixteen colours' }).getByRole('button', { name: /^blue/i }).click({ button: 'right' });
    await field(page).hover();
    await page.keyboard.press('Shift+X');
    await setNumber(page.locator(options), 'Size', 16);
    await stroke(page, [[100, 60], [180, 60]]);
    const d = await now(), n = inks(d, 104, 56, 64, 8);
    expect([n.get(2), n.get(6)]).toEqual([256, 256]);
    await field(page).hover();
    await page.keyboard.press('Shift+X');
  });
  await test.step('the quick wheel where the pointer is: a colour is pressed in it, and a tool', async () => {
    const wheel = page.getByRole('group', { name: 'Tools and colours' }), at = (await places(page))(160, 100);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.press('q');
    await expect(wheel).toBeVisible();
    // (the eighth of the sixteen round about is straight below the middle)
    await page.mouse.click(at.x, at.y + 66);
    await expect(wheel).toHaveCount(0);
    await expect(first(page)).toHaveAttribute('aria-label', /: orange/i);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.press('q');
    await page.mouse.click(at.x, at.y + 124);
    await expect(tool(page, 'Rectangle')).toBeChecked();
    await page.keyboard.press('q');
    await page.keyboard.press('Escape');
    await expect(wheel).toHaveCount(0);
  });
  await test.step('a tool\'s key that is held is that tool for so long', async () => {
    await page.keyboard.press('b');
    await expect(tool(page, 'Brush')).toBeChecked();
    await page.keyboard.down('e');
    await expect(tool(page, 'Eraser')).toBeChecked();
    await page.waitForTimeout(500);
    await page.keyboard.up('e');
    await expect(tool(page, 'Brush')).toBeChecked();
  });
  await test.step('the hand moves the view, the wheel and the zoom tool bring it closer, and Home fits it in the window', async () => {
    const zoom = page.locator('.pnt-zoom'), at = (await places(page))(160, 100), where = page.locator('.pnt-where b');
    await expect(zoom).toHaveText(/fitted$/);
    await page.keyboard.press('z');
    await page.mouse.click(at.x, at.y);
    await expect(zoom).not.toHaveText(/fitted$/);
    await page.mouse.move(at.x + 3, at.y);
    const was = (await where.textContent())!.split(',').map(Number);
    await page.keyboard.down('Space');
    await page.mouse.down(); await page.mouse.move(at.x + 103, at.y, { steps: 5 }); await page.mouse.up();
    await page.keyboard.up('Space');
    await expect(tool(page, 'Zoom')).toBeChecked();
    await page.mouse.move(at.x + 3, at.y);
    await expect.poll(async () => (await where.textContent())!.split(',').map(Number)[0]).toBeLessThan(was[0] - 10);
    await fit(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, -120);
    await expect(zoom).not.toHaveText(/fitted$/);
    await fit(page);
  });
});

test('another mode and another size keep what is drawn, and the whole screen\'s colours are changed', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'mode.mpnt'), now = () => savedAs(page, app, to);
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 64, 64);
  await test.step('hires made multicolour: the same picture, in pixels two wide', async () => {
    await fromMenu(page, 'Picture', 'Another mode…');
    const d = dialog(page, 'Another mode');
    await d.locator('[role=radio][data-v="mc"]').click();
    await d.getByRole('button', { name: 'Change', exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(bar(page)).toContainText('Koala');
    const p = await now();
    expect([p.mode, inkAt(p, 40, 40), inkAt(p, 90, 40)]).toEqual(['mc', 2, NONE]);
  });
  await test.step('the background and the border, in the colours panel', async () => {
    const all = page.getByRole('group', { name: 'The sixteen colours' });
    await page.getByRole('button', { name: /^Background: / }).click();
    await page.locator('.pnt-pop').getByRole('button', { name: /^brown/i }).click();
    await page.getByRole('button', { name: /^Border: / }).click();
    await page.locator('.pnt-pop').getByRole('button', { name: /^light blue/i }).click();
    await expect(all).toBeVisible();
    const p = await now();
    expect([p.bg, p.border]).toEqual([9, 14]);
  });
  await test.step('sprites: a mat of them, made larger', async () => {
    await newPicture(page, 'Sprites', async (d) => { await setNumber(d, 'Sprites across', 2); await setNumber(d, 'down', 2); });
    await block(page, 2, 8, 8, 16, 16);
    await fromMenu(page, 'Picture', 'Another size…');
    const d = dialog(page, 'Another size');
    await setNumber(d, 'Sprites across', 3);
    await setNumber(d, 'down', 3);
    await d.getByRole('button', { name: 'Change', exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(bar(page)).toContainText('3 × 3');
    const p = await savedAs(page, app, join(workDir, 'mat.mpnt'));
    expect([p.w, p.h, p.mat]).toMatchObject([72, 63, { cols: 3, rows: 3 }]);
    expect(p.layers.some((l, i) => l.visible && inkAt(p, 12, 12, { layer: i }) !== NONE)).toBe(true);
  });
  await expect(layers(page).first()).toBeVisible();
  await expect(dock(page, 'Room for the colours')).toHaveCount(0);
  expect(await number(page.locator(options), 'Round corners').count()).toBe(1);
});
