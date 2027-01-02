/* What is drawn in Paint worked on afterwards (spec 10.12), in the app: selected, moved, turned, made larger, stamped, cut, copied
 * and pasted, also from and to other programs; its layers hidden, locked, moved and put together; adjusted and dithered; what a
 * cell has no room for lifted to sprites; a charset drawn in its sheet; and Paint begun from the start screen. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { compile, convColors, newPaint, NONE, pngIndexed, withCel, writePaint, wrongPlaces } from '@mimir/core';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';
import { bar, block, colour, dialog, dock, field, fromMenu, inkAt, inks, layers, newPicture, number, options, paintTab, places, savedAs, setNumber, stroke, title, tool } from './paint-helpers';

/** a tool by its key, with the pointer over the picture */
async function take(page: Page, key: string, name: string): Promise<void> { await field(page).hover(); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); await expect(tool(page, name)).toBeChecked(); }
/** a part selected by the rectangle */
async function select(page: Page, x: number, y: number, w: number, h: number): Promise<void> { await page.keyboard.press('Control+d'); await take(page, 'm', 'Select'); await stroke(page, [[x, y], [x + w - 1, y + h - 1]]); }
/** the picture on the computer's clipboard, as other programs have it */
const onClipboard = (app: ElectronApplication): Promise<{ width: number; height: number; first: number[] } | null> => app.evaluate(async ({ clipboard, nativeImage }) => {
  for (const i of await clipboard.read()) if (i.types.includes('image/png')) {
    const p = nativeImage.createFromBuffer(Buffer.from(await ((await i.getType('image/png')) as Blob).arrayBuffer())), [b, g, r, a] = p.toBitmap();
    return { ...p.getSize(), first: [r, g, b, a] };
  }
  return null;
});
/** the colour that the line under the picture says is seen there */
async function seenAt(page: Page, x: number, y: number): Promise<string> { const p = (await places(page))(x, y); await page.mouse.move(p.x, p.y); return (await page.locator('.pnt-there').textContent())!; }

test('what is selected is moved, turned, made larger and stamped; cut, copied and pasted, also from and to another program', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'edit.mpnt'), now = () => savedAs(page, app, to), red = (d: Awaited<ReturnType<typeof now>>, x: number, y: number, w: number, h: number) => inks(d, x, y, w, h).get(2) ?? 0;
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 32, 16);

  await test.step('dragged, by the arrows, and put down with Enter', async () => {
    await select(page, 12, 12, 40, 24);
    await stroke(page, [[30, 24], [94, 24]]);
    await expect(options(page)).toContainText('Moved');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    const d = await now();
    expect([red(d, 0, 0, 320, 200), red(d, 80, 25, 32, 16)]).toEqual([512, 512]);
  });
  await test.step('turned and made larger by its numbers; Esc puts it back', async () => {
    await take(page, 'v', 'Move and turn');
    await field(page).hover();
    await page.keyboard.press('ArrowDown');
    await setNumber(options(page), 'Turn', 90);
    await setNumber(options(page), 'Width', 200);
    await options(page).getByRole('button', { name: 'Put it down' }).click();
    const d = await now();
    // (32 × 16 twice as wide, and then on end: 16 × 64)
    expect(red(d, 0, 0, 320, 200)).toBe(1024);
    expect(red(d, 88, 2, 16, 64)).toBe(1024);
    await field(page).hover();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(options(page)).toContainText('Moved');
    await page.keyboard.press('Escape');
    await expect(options(page)).not.toContainText('Moved');
    expect(red(await now(), 88, 2, 16, 64)).toBe(1024);
    await page.keyboard.press('Control+z');
    expect(red(await now(), 80, 25, 32, 16)).toBe(512);
  });
  await test.step('its handles are there as soon as Move and turn is chosen: a corner pulled, and the handle above it', async () => {
    await select(page, 76, 20, 40, 26);
    await take(page, 'v', 'Move and turn');
    await expect(options(page)).toContainText('What is selected is moved: drag it, or its handles');
    await stroke(page, [[112, 41], [143, 56]]);
    await expect(options(page)).toContainText('Moved');
    await page.keyboard.press('Enter');
    const d = await now();
    expect([red(d, 0, 0, 320, 200), red(d, 80, 25, 64, 32)]).toEqual([2048, 2048]);
    await page.keyboard.press('Control+z');
    // (nothing selected: all that is drawn in the layer. The handle is 26 pixels of the window above the middle of the upper side)
    await page.keyboard.press('Control+d');
    const at = await places(page), top = at(96, 25), round = at(140, 33), z = at(1, 0).x - at(0, 0).x;
    await page.mouse.move(top.x - z / 2, top.y - z / 2 - 26);
    await page.mouse.down();
    await page.mouse.move(round.x, round.y - z / 2, { steps: 8 });
    await page.mouse.up();
    await expect(options(page)).toContainText('Moved');
    await page.keyboard.press('Enter');
    // (32 × 16 on end)
    expect(red(await now(), 88, 17, 16, 32)).toBe(512);
    await page.keyboard.press('Control+z');
    expect(red(await now(), 80, 25, 32, 16)).toBe(512);
  });
  await test.step('stamped: a copy is left each time, and one Undo takes one of them away', async () => {
    await select(page, 76, 20, 40, 26);
    await take(page, 'v', 'Move and turn');
    await field(page).hover();
    await page.keyboard.press('Shift+ArrowDown');
    await setNumber(options(page), 'X', 160);
    await options(page).getByRole('button', { name: 'Stamp', exact: true }).click();
    await setNumber(options(page), 'X', 240);
    await options(page).getByRole('button', { name: 'Put it down' }).click();
    const d = await now();
    expect([red(d, 0, 0, 320, 200), red(d, 160, 33, 32, 16), red(d, 240, 33, 32, 16)]).toEqual([1024, 512, 512]);
    await field(page).hover();
    await page.keyboard.press('Control+z');
    expect(red(await now(), 0, 0, 320, 200)).toBe(512);
  });
  await test.step('copied: another program has it in the colours that are seen; cut and pasted it is where it was', async () => {
    await select(page, 156, 30, 40, 24);
    await page.keyboard.press('Control+c');
    await expect.poll(() => onClipboard(app)).toEqual({ width: 32, height: 16, first: [...convColors('pepto')[2], 255] });
    await page.keyboard.press('Control+x');
    expect(red(await now(), 0, 0, 320, 200)).toBe(0);
    await field(page).hover();
    await page.keyboard.press('Control+v');
    await expect(options(page)).toContainText('Pasted');
    await page.keyboard.press('Enter');
    expect(red(await now(), 160, 33, 32, 16)).toBe(512);
  });
  await test.step('a picture copied in another program is pasted in the C64\'s colours, in the middle', async () => {
    // (as large as the one that was copied in Paint: it is told from that by what is in it)
    const png = Buffer.from(pngIndexed(32, 16, new Uint8Array(32 * 16).fill(5), convColors('pepto'))).toString('base64');
    await app.evaluate(async ({ clipboard, ClipboardItem }, b) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(b, 'base64')], { type: 'image/png' }) })]), png);
    await page.keyboard.press('Control+d');
    await page.keyboard.press('Control+v');
    await expect(options(page)).toContainText('Pasted');
    await page.keyboard.press('Enter');
    const d = await now(), n = inks(d, 0, 0, 320, 200);
    expect([n.get(5), n.get(2), inkAt(d, 160, 100)]).toEqual([512, 512, 5]);
  });
});

test('layers are hidden, locked, moved, copied, merged, named and deleted', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'layers.mpnt'), now = () => savedAs(page, app, to), names = () => layers(page).evaluateAll(l => l.map(x => x.getAttribute('aria-label')));
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 64, 32);
  await page.keyboard.press('Shift+N');
  await expect(layers(page)).toHaveCount(2);
  await block(page, 6, 48, 16, 64, 32);
  await test.step('the one in front is seen, and when it is hidden what is behind it', async () => {
    expect(await seenAt(page, 60, 30)).toBe('blue');
    await layers(page).first().getByRole('button', { name: 'Hide the layer' }).click();
    expect(await seenAt(page, 60, 30)).toBe('red');
    // (nothing is drawn in a layer that is not seen: it is said)
    await take(page, 'b', 'Brush');
    await stroke(page, [[100, 30]]);
    await expect(toast(page, /is not shown/)).toBeVisible();
    await layers(page).first().getByRole('button', { name: 'Show the layer' }).click();
    expect(await seenAt(page, 60, 30)).toBe('blue');
  });
  await test.step('locked it stays as it is', async () => {
    await layers(page).first().getByRole('button', { name: 'Lock the layer' }).click();
    await colour(page, 7);
    await stroke(page, [[100, 30]]);
    await expect(toast(page, /is locked/)).toBeVisible();
    await layers(page).first().getByRole('button', { name: 'Unlock the layer' }).click();
    const d = await now();
    expect([d.layers.map(l => l.locked), inkAt(d, 100, 30, { layer: 1 })]).toEqual([[false, false], 6]);
  });
  await test.step('another name, another place, a copy, and one taken away', async () => {
    await layers(page).first().locator('b').dblclick();
    await page.getByRole('textbox', { name: 'The layer\'s name' }).fill('Sea');
    await page.getByRole('textbox', { name: 'The layer\'s name' }).press('Enter');
    await expect.poll(async () => (await names())[0]).toBe('Sea');
    await field(page).hover();
    await page.keyboard.press('Control+PageDown');
    await expect.poll(async () => (await names())[1]).toBe('Sea');
    expect(await seenAt(page, 60, 30)).toBe('red');
    await page.keyboard.press('Control+PageUp');
    expect(await seenAt(page, 60, 30)).toBe('blue');
    await page.keyboard.press('Control+j');
    await expect(layers(page)).toHaveCount(3);
    await fromMenu(page, 'Layer', 'Delete the layer');
    await expect(layers(page)).toHaveCount(2);
  });
  await test.step('merged: one layer with what was seen', async () => {
    await layers(page).first().click();
    await field(page).hover();
    await page.keyboard.press('Control+e');
    await expect(layers(page)).toHaveCount(1);
    const d = await now();
    expect([inkAt(d, 20, 30), inkAt(d, 60, 30), inkAt(d, 100, 30), inkAt(d, 130, 30)]).toEqual([2, 6, 6, NONE]);
  });
});

test('what is drawn is adjusted and dithered, all of it or what is selected; left with Cancel', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'adjust.mpnt'), now = () => savedAs(page, app, to), part = dock(page, 'Adjust and dither');
  await paintTab(page);
  await newPicture(page, 'Multicolour');
  await block(page, 2, 16, 16, 64, 64);
  await block(page, 6, 160, 16, 64, 64);
  const was = await now();
  await test.step('darker: seen at once, and Cancel leaves it as it was', async () => {
    await fromMenu(page, 'Picture', 'Adjust and dither…');
    await part.getByRole('combobox', { name: 'Dither' }).selectOption('none');
    await setNumber(part, 'Brightness', -100);
    await expect.poll(() => seenAt(page, 40, 40)).toBe('black');
    await part.getByRole('button', { name: 'Cancel' }).click();
    await expect(part).toHaveCount(0);
    expect(await seenAt(page, 40, 40)).toBe('red');
    expect(await page.locator('.pnt-file i').count()).toBe(0);
  });
  await test.step('what is selected alone, with Apply, as one step', async () => {
    await select(page, 156, 12, 80, 80);
    await fromMenu(page, 'Picture', 'Adjust and dither…');
    await expect(part).toContainText('What is selected in');
    // (the dither is as it was set; the light is not kept)
    await setNumber(part, 'Brightness', -100);
    await expect.poll(() => seenAt(page, 180, 40)).toBe('black');
    await part.getByRole('button', { name: 'Apply', exact: true }).click();
    const d = await now();
    expect([inkAt(d, 40, 40), inkAt(d, 180, 40)]).toEqual([2, 0]);
    await field(page).hover();
    await page.keyboard.press('Control+z');
    expect(inkAt(await now(), 180, 40)).toBe(6);
  });
  await test.step('dithered: light grey made of the colours that are let in', async () => {
    await page.keyboard.press('Control+d');
    await block(page, 15, 16, 104, 64, 64);
    await select(page, 16, 104, 64, 64);
    await fromMenu(page, 'Picture', 'Adjust and dither…');
    await part.getByRole('button', { name: 'Everything as Mimir has it' }).click();
    await part.getByRole('combobox', { name: 'Dither' }).selectOption('bayer4');
    await part.getByRole('button', { name: 'light grey', exact: true }).dblclick();
    await part.getByRole('button', { name: 'light grey', exact: true }).click();
    await expect(part.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
    await page.waitForTimeout(1000);
    await part.getByRole('button', { name: 'Apply', exact: true }).click();
    const d = await now(), n = inks(d, 16, 104, 64, 64);
    expect([...n.keys()].sort((a, b) => a - b)).toEqual([0, 1]);
    expect(n.get(0)!).toBeGreaterThan(800);
    expect(n.get(1)!).toBeGreaterThan(800);
    expect(inks(was, 16, 104, 64, 64).get(NONE)).toBe(4096);
  });
});

test('what has no room is lifted to sprites on top, or drawn in the colours there are', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'room.mpnt'), part = dock(page, 'Room for the colours'), wrong = page.locator('.pnt-wrong');
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 80, 80, 16, 16);
  await block(page, 6, 80, 86, 16, 4);
  await block(page, 7, 84, 84, 8, 8);
  await expect(wrong).toHaveText('4places too full');
  await fromMenu(page, 'Picture', /^Put right what the C64 has no room for/);
  await part.getByRole('button', { name: 'Lift it' }).click({ timeout: 20_000 });
  await expect(wrong).toHaveText('Fits the C64');
  await expect(part).toContainText('Everything in the picture is as the C64 can show it.');
  const d = await savedAs(page, app, to);
  expect(wrongPlaces(d, compile(d, 0))).toHaveLength(0);
  expect([d.layers[1].sprites?.mc, await seenAt(page, 88, 88), await seenAt(page, 82, 87), await seenAt(page, 82, 94)]).toEqual([false, 'yellow', 'blue', 'red']);
  await field(page).hover();
  await page.keyboard.press('Control+z');
  await expect(wrong).toHaveText('4places too full');
  await part.getByRole('button', { name: 'Nearest colours' }).click();
  await expect(wrong).toHaveText('Fits the C64');
  await part.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(part).toHaveCount(0);
  await expect(layers(page)).toHaveCount(1);
});

test('a charset is drawn in its sheet, each character in its place, with letters of the C64\'s own', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  await paintTab(page);
  await newPicture(page, 'Hires', async (d) => {
    await d.locator('[role=radio][data-v="text"]').click();
    await d.getByRole('radio', { name: 'A charset' }).click();
  });
  // (16 in a row: the second of the third row is $21)
  await block(page, 1, 8, 16, 8, 8);
  // (they are in the C64's character ROM, which comes with VICE: not every computer has it)
  const a = await page.evaluate(async () => { const r = await (window as unknown as { kr: { charRom(): Promise<{ found: boolean; bytes: Uint8Array }> } }).kr.charRom(); return r.found ? [...r.bytes.subarray(8, 16)] : null; });
  if (a) await test.step('a letter of the C64\'s own in the first character of the fourth row', async () => {
    await take(page, 't', 'Text');
    await options(page).getByLabel('Font').selectOption('c64');
    // (pressed anywhere in the cell)
    const at = (await places(page))(3, 29);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.type('A');
    await expect(options(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
  });
  await page.keyboard.press('Control+Shift+E');
  const ex = dialog(page, 'Export'), out = join(workDir, 'font.64c');
  await ex.locator('[data-v="chars"]').click();
  await stubDialogs(app, { save: out });
  await expect(ex.getByRole('button', { name: 'Save…' })).toBeEnabled();
  await ex.getByRole('button', { name: 'Save…' }).click();
  await expect.poll(() => { try { return readFileSync(out).length; } catch { return 0; } }).toBe(2050);
  const bytes = readFileSync(out).subarray(2);
  expect([...bytes.subarray(0x21 * 8, 0x22 * 8)]).toEqual(Array(8).fill(255));
  expect([...bytes.subarray(0x20 * 8, 0x21 * 8)]).toEqual(Array(8).fill(0));
  if (a) expect([...bytes.subarray(0x30 * 8, 0x31 * 8)]).toEqual(a);
});

test.describe('from the start screen', () => {
  test.use({ start: 'none' });
  test('Paint is a button there; F1 has its keys, and the way to the manual', async ({ page }) => {
    const start = page.getByRole('button', { name: 'Paint', exact: true });
    await start.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press('b');
    await expect(tool(page, 'Brush')).toBeChecked();
    expect(await number(options(page), 'Size').count()).toBe(1);
    await page.keyboard.press('F1');
    const keys = dialog(page, 'Paint\'s keys');
    await keys.getByRole('searchbox').fill('mirror');
    await expect(keys.locator('.pnt-keys li')).toHaveCount(2);
    await keys.getByRole('button', { name: 'Open the manual' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Paint', exact: true })).toBeInViewport();
  });
  test('a picture that is opened in Disk tools is in Paint', async ({ page, workDir }) => {
    const d = newPaint({ mode: 'hires', name: 'fish', bg: 0 });
    writeFileSync(join(workDir, 'fish.mpnt'), writePaint(withCel(d, 0, 'l1', { px: new Uint8Array(320 * 200).fill(5) })));
    await page.getByRole('button', { name: 'Disk tools…' }).click();
    const files = page.getByRole('dialog', { name: 'Files', exact: true }), left = files.getByRole('region', { name: 'Left side' });
    await left.getByRole('button', { name: 'Go to a path' }).click();
    const ask = files.getByRole('dialog', { name: 'Go to a folder' });
    await ask.getByRole('textbox').fill(workDir);
    await ask.getByRole('button', { name: 'Go', exact: true }).click();
    await left.getByRole('option', { name: 'fish.mpnt', exact: true }).dblclick();
    await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
    await expect(title(page)).toHaveText('fish');
    await expect(files).toHaveCount(0);
  });
});
