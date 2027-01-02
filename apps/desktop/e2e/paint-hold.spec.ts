/* What is under way in Paint (spec 10.12), in the app: what lies over the picture, a text that is typed, a line that is bent and an
 * effect that is tried are done, or left, as soon as something else is; a layer that is locked stays as it is whatever is done; what
 * goes into every frame keeps its movement; and a picture is saved as the kind of file it is named as. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { isPaintFile, NONE, type PaintDoc } from '@mimir/core';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';
import { bar, block, colour, dialog, dock, field, frameList, fromMenu, inkAt, inks, layers, newPicture, number, options, paintTab, places, savedAs, setNumber, stroke, title, tool } from './paint-helpers';

/** a tool by its key, with the pointer over the picture */
async function take(page: Page, key: string, name: string): Promise<void> { await field(page).hover(); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); if (!await tool(page, name).isChecked()) await page.keyboard.press(key); await expect(tool(page, name)).toBeChecked(); }
async function select(page: Page, x: number, y: number, w: number, h: number): Promise<void> { await field(page).hover(); await page.keyboard.press('Control+d'); await take(page, 'm', 'Select'); await stroke(page, [[x, y], [x + w - 1, y + h - 1]]); }
/** a key with the pointer over the picture */
async function key(page: Page, k: string): Promise<void> { await field(page).hover(); await page.keyboard.press(k); }
const clipboardSize = (app: ElectronApplication): Promise<[number, number] | null> => app.evaluate(async ({ clipboard, nativeImage }) => {
  for (const i of await clipboard.read()) if (i.types.includes('image/png')) { const { width, height } = nativeImage.createFromBuffer(Buffer.from(await ((await i.getType('image/png')) as Blob).arrayBuffer())).getSize(); return [width, height]; }
  return null;
});
/** how the last of Windows' dialogs was asked for (they are answered by stubDialogs) */
const lastDialog = (app: ElectronApplication): Promise<{ title?: string; kinds: string[] }> => app.evaluate(() => { const o = (globalThis as unknown as { dialogOptions: { title?: string; filters?: { extensions: string[] }[] }[] }).dialogOptions.at(-1)!; return { title: o.title, kinds: (o.filters ?? []).map(f => f.extensions[0]) }; });
/** how much of a colour a part of the picture has */
const much = (d: PaintDoc, c: number, x: number, y: number, w: number, h: number, frame = 0, layer = 0): number => inks(d, x, y, w, h, { frame, layer }).get(c) ?? 0;

test('what lies over the picture is put down by what is done next and left by Undo; cut, copied and turned it is as it lies', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'hold.mpnt'), now = () => savedAs(page, app, to), floating = (w: string) => expect(options(page)).toContainText(w);
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 32, 16);
  await test.step('pasted, and then drawn: it is put down first, and each of them is a step', async () => {
    await select(page, 16, 16, 32, 16);
    await key(page, 'Control+c');
    await key(page, 'Control+v');
    await floating('Pasted');
    await setNumber(options(page), 'X', 160);
    await take(page, 'b', 'Brush');
    await setNumber(options(page), 'Size', 4);
    await key(page, 'Control+d');
    await colour(page, 5);
    await stroke(page, [[100, 100], [120, 100]]);
    const d = await now();
    expect([much(d, 2, 16, 16, 32, 16), much(d, 2, 160, 16, 32, 16), much(d, 5, 90, 90, 40, 20) > 60]).toEqual([512, 512, true]);
    await key(page, 'Control+z');
    expect(much(await now(), 5, 0, 0, 320, 200)).toBe(0);
  });
  await test.step('pasted, and Undo: it is gone, and nothing else is undone', async () => {
    await key(page, 'Control+v');
    await floating('Pasted');
    await expect(bar(page).getByRole('button', { name: 'Undo' })).toBeEnabled();
    await key(page, 'Control+z');
    await expect(options(page)).not.toContainText('Pasted');
    expect(much(await now(), 2, 0, 0, 320, 200)).toBe(1024);
  });
  await test.step('moved, and then taken away with Delete: one Undo has it where it was', async () => {
    await select(page, 160, 16, 32, 16);
    await key(page, 'ArrowDown');
    await take(page, 'v', 'Move and turn');
    await key(page, 'Shift+ArrowDown');
    await floating('Moved');
    await key(page, 'Delete');
    await expect(options(page)).not.toContainText('Moved');
    expect(much(await now(), 2, 0, 0, 320, 200)).toBe(512);
    await key(page, 'Control+z');
    expect(much(await now(), 2, 0, 0, 320, 200)).toBe(1024);
  });
  await test.step('made larger, and then copied: as large as it is now', async () => {
    await select(page, 16, 16, 32, 16);
    await take(page, 'v', 'Move and turn');
    await key(page, 'ArrowDown');
    await setNumber(options(page), 'Width', 200);
    await key(page, 'Control+c');
    await expect.poll(() => clipboardSize(app)).toEqual([64, 16]);
    await key(page, 'Escape');
    expect(much(await now(), 2, 16, 16, 32, 16)).toBe(512);
  });
  await test.step('a stroke beside what is selected draws nothing, and that is said', async () => {
    await take(page, 'b', 'Brush');
    await stroke(page, [[100, 60], [120, 60]]);
    await expect(toast(page, /^That is outside what is selected/)).toBeVisible();
    await key(page, 'Control+d');
  });
  await test.step('a quarter of a turn, and then flipped: as it is seen, pixel for pixel', async () => {
    await block(page, 2, 16, 96, 32, 16);
    await block(page, 6, 48, 96, 32, 16);
    await select(page, 16, 96, 64, 16);
    await take(page, 'v', 'Move and turn');
    await key(page, 'ArrowDown'); await key(page, 'ArrowUp');
    await options(page).getByRole('button', { name: 'Turn right' }).click();
    // (red at the left is red at the top then, and after the flip at the bottom)
    await options(page).getByRole('button', { name: 'Flip upside down' }).click();
    await options(page).getByRole('button', { name: 'Put it down' }).click();
    const d = await now(), rows = (c: number): number[] => Array.from({ length: 130 }, (_, y) => y + 60).filter(y => inkAt(d, 48, y) === c);
    expect([much(d, 2, 40, 60, 16, 130), much(d, 6, 40, 60, 16, 130), rows(6).length, rows(2).length, Math.max(...rows(6)) + 1]).toEqual([512, 512, 32, 32, Math.min(...rows(2))]);
  });
  await test.step('something very small that is selected is moved where it is pressed, and not made larger', async () => {
    await key(page, 'Control+d');
    await block(page, 7, 240, 120, 4, 4);
    await select(page, 240, 120, 4, 4);
    await stroke(page, [[242, 122], [262, 122]]);
    await floating('Moved');
    await key(page, 'Enter');
    const d = await now();
    expect([much(d, 7, 0, 0, 320, 200), much(d, 7, 260, 120, 4, 4)]).toEqual([16, 16]);
  });
  await test.step('another palette while something lies there: it is put down, and both are there', async () => {
    await key(page, 'Control+d');
    await select(page, 240, 112, 40, 20);
    await key(page, 'Control+c');
    await key(page, 'Control+v');
    await floating('Pasted');
    await setNumber(options(page), 'Y', 160);
    await bar(page).locator('.pnt-palbtn').click();
    const p = dock(page, 'Palette');
    await p.getByRole('combobox').first().selectOption({ label: 'Colodore' });
    await expect(options(page)).not.toContainText('Pasted');
    const d = await now();
    expect([d.palette, much(d, 7, 0, 0, 320, 200)]).toEqual(['colodore', 32]);
    await key(page, 'Escape');
  });
});

test('a text, a line that is bent and a shape of corners are done when another tool is taken; filled to what is seen; mirrored around the middle of sprites', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'typed.mpnt'), now = () => savedAs(page, app, to);
  await paintTab(page);
  await newPicture(page, 'Hires');
  await test.step('a text has the colour that is chosen while it is typed, and stays in the frame it was begun in', async () => {
    await key(page, 'f');
    await key(page, ',');
    await take(page, 't', 'Text');
    await colour(page, 2);
    await stroke(page, [[40, 40]]);
    const text = page.getByRole('textbox', { name: 'The text' });
    await expect(text).toBeFocused();
    await text.pressSequentially('HI');
    await page.getByRole('group', { name: 'The sixteen colours' }).getByRole('button', { name: /^green/i }).click();
    await expect(text).toHaveValue('HI');
    await frameList(page).nth(1).click();
    await expect(text).toBeDisabled();
    const d = await now(), n = inks(d, 0, 0, 320, 200);
    expect([(n.get(5) ?? 0) > 20, n.get(2) ?? 0, much(d, 5, 0, 0, 320, 200, 1)]).toEqual([true, 0, 0]);
  });
  await test.step('a line that is being bent is drawn as it was bent', async () => {
    await take(page, 'l', 'Curve');
    await setNumber(options(page), 'Size', 1);
    await colour(page, 3);
    await stroke(page, [[20, 150], [120, 150]]);
    const at = (await places(page))(70, 180);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await tool(page, 'Brush').click();
    const d = await now();
    expect([inkAt(d, 20, 150, { frame: 1 }), inkAt(d, 120, 150, { frame: 1 }), inkAt(d, 70, 150, { frame: 1 }), much(d, 3, 0, 158, 320, 42, 1) > 20]).toEqual([3, 3, NONE, true]);
  });
  await test.step('a shape of corners is closed', async () => {
    await take(page, 'p', 'Shapes');
    await options(page).locator('select').first().selectOption('free');
    await options(page).getByRole('radio', { name: 'Filled' }).click();
    await colour(page, 4);
    const at = await places(page);
    for (const [x, y] of [[200, 20], [280, 20], [280, 100]] as const) { const p = at(x, y); await page.mouse.move(p.x, p.y, { steps: 3 }); await page.mouse.click(p.x, p.y); await page.waitForTimeout(350); }
    await tool(page, 'Hand').click();
    const d = await now();
    expect([inkAt(d, 270, 30, { frame: 1 }), inkAt(d, 210, 90, { frame: 1 })]).toEqual([4, NONE]);
  });
  await test.step('a layer that is filled to what is seen stops at what another one has', async () => {
    await newPicture(page, 'Hires');
    await key(page, 'r');
    await options(page).getByRole('radio', { name: 'Line', exact: true }).click();
    await setNumber(options(page), 'Size', 1);
    await colour(page, 1);
    await stroke(page, [[40, 40], [99, 79]]);
    await key(page, 'Shift+N');
    await expect(layers(page)).toHaveCount(2);
    await take(page, 'g', 'Fill');
    await options(page).getByRole('checkbox', { name: 'To what is seen' }).setChecked(true);
    await colour(page, 6);
    await stroke(page, [[60, 60]]);
    const d = await now();
    expect([much(d, 6, 0, 0, 320, 200, 0, 1), inkAt(d, 41, 41, { layer: 1 }), inkAt(d, 40, 40, { layer: 1 })]).toEqual([58 * 38, 6, NONE]);
    await options(page).getByRole('checkbox', { name: 'To what is seen' }).setChecked(false);
  });
  await test.step('sprites alone are mirrored around their own middle', async () => {
    await newPicture(page, 'Sprites', async (d) => {
      await setNumber(d, 'Sprites across', 2); await setNumber(d, 'down', 1); await setNumber(d, 'Layers, multicolour', 0); await setNumber(d, 'hires', 1);
    });
    await take(page, 'b', 'Brush');
    await setNumber(options(page), 'Size', 1);
    await options(page).getByRole('button', { name: 'Mirror left and right' }).click();
    await colour(page, 1);
    await stroke(page, [[4, 5]]);
    const d = await now();
    expect([d.w, d.h, [...Array(48).keys()].filter(x => inkAt(d, x, 5) === 1)]).toEqual([48, 21, [4, 43]]);
    await options(page).getByRole('button', { name: 'Mirror left and right' }).click();
  });
  await test.step('the strip over the picture gets another line, and the picture stays where it is', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1180, 860));
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(1200);
    await page.waitForTimeout(300);
    await tool(page, 'Hand').click();
    const tall = async () => (await options(page).boundingBox())!.height, was = (await places(page))(20, 10), low = await tall();
    await tool(page, 'Brush').click();
    await options(page).getByRole('button', { name: 'Mirror left and right' }).click();
    await expect.poll(tall).toBeGreaterThan(low + 20);
    expect((await places(page))(20, 10)).toEqual(was);
    await options(page).getByRole('button', { name: 'Mirror left and right' }).click();
  });
});

test('a locked layer stays as it is whatever is done, and what is only tried is left by Undo and holds the rest back', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'locked.mpnt'), now = () => savedAs(page, app, to), said = toast(page, /’ is locked/);
  await paintTab(page);
  await newPicture(page, 'Hires');
  await block(page, 2, 16, 16, 32, 32);
  await key(page, 'Shift+N');
  await block(page, 6, 64, 16, 32, 32);
  await key(page, 'f');
  const was = await now();
  await layers(page).first().getByRole('button', { name: 'Lock the layer' }).click();
  const lock = await now();
  for (const [what, f] of [
    ['deleted in', async () => { await key(page, 'Control+a'); await key(page, 'Delete'); await key(page, 'Control+d'); }],
    ['moved', async () => { await take(page, 'v', 'Move and turn'); await key(page, 'ArrowRight'); }],
    ['adjusted', () => fromMenu(page, 'Picture', 'Adjust and dither…')],
    ['given an effect', () => fromMenu(page, 'Frames', 'Effects…')],
    ['taken away', () => fromMenu(page, 'Layer', 'Delete the layer')],
    ['merged', async () => { await key(page, 'Control+e'); }],
  ] as const) await test.step(what, async () => {
    await f();
    await expect(said.first()).toBeVisible();
    await expect(said).toHaveCount(0, { timeout: 12_000 });
  });
  await test.step('with the move tool and nothing selected the arrows move all of the layer that is not locked', async () => {
    await layers(page).nth(1).click();
    await take(page, 'v', 'Move and turn');
    await key(page, 'ArrowRight');
    await expect(options(page)).toContainText('Moved');
    await key(page, 'Escape');
    // (the arrows go to what the pointer is over: over the list they choose another layer)
    await layers(page).first().click();
    await page.keyboard.press('ArrowDown');
    await expect(layers(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(layers(page).first()).toHaveAttribute('aria-selected', 'true');
  });
  await expect(page.locator('.pnt-dock')).toHaveCount(0);
  await expect(page.locator('.pnt-file i')).toHaveCount(0);
  await layers(page).first().getByRole('button', { name: 'Unlock the layer' }).click();
  expect([lock.layers.map(l => l.locked), (await now()).frames]).toEqual([[false, true], was.frames]);
  await test.step('an effect that is open: what is drawn waits, and Undo leaves it', async () => {
    await fromMenu(page, 'Frames', 'Effects…');
    const e = dock(page, 'Effects over the frames');
    await e.getByRole('radio', { name: 'Wave' }).click();
    await e.getByRole('radio', { name: 'New frames' }).click();
    await expect(frameList(page)).toHaveCount(9);
    await take(page, 'b', 'Brush');
    await stroke(page, [[200, 100]]);
    await expect(toast(page, /^What is open beside the picture comes first/)).toBeVisible();
    await expect(e).toBeVisible();
    await key(page, 'Control+z');
    await expect(e).toHaveCount(0);
    await expect(frameList(page)).toHaveCount(2);
    expect((await now()).frames).toEqual(was.frames);
  });
});

test('into every frame: what is moved, cut and pasted keeps its movement; frames that are marked go along when they are dragged; all of them are adjusted', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'every.mpnt'), now = () => savedAs(page, app, to), at = (d: PaintDoc, c: number, y: number) => [0, 1, 2].map(f => [0, 1, 2].map(i => much(d, c, 16 + i * 16, y, 16, 16, f)));
  await paintTab(page);
  await newPicture(page, 'Hires');
  await key(page, 'Shift+F'); await key(page, 'Shift+F');
  for (const i of [0, 1, 2]) { await frameList(page).nth(i).click(); await block(page, 2, 16 + i * 16, 16, 16, 16); }
  await expect(page.locator('.pnt-frame.into')).toHaveCount(0);
  await test.step('moved', async () => {
    await select(page, 8, 8, 72, 32);
    await options(page).getByLabel('Into').selectOption({ label: 'Every frame' });
    await expect(page.locator('.pnt-frame.into')).toHaveCount(3);
    await stroke(page, [[40, 24], [40, 64]]);
    await expect(options(page)).toContainText('in 3 frames');
    await key(page, 'Enter');
    const d = await now();
    expect([at(d, 2, 16), at(d, 2, 56)]).toEqual([[[0, 0, 0], [0, 0, 0], [0, 0, 0]], [[256, 0, 0], [0, 256, 0], [0, 0, 256]]]);
  });
  await test.step('cut, and pasted: each frame has its own again', async () => {
    await select(page, 8, 48, 72, 32);
    await key(page, 'Control+x');
    expect(at(await now(), 2, 56)).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    await key(page, 'Control+v');
    await expect(options(page)).toContainText('in 3 frames');
    await key(page, 'Enter');
    expect(at(await now(), 2, 56)).toEqual([[256, 0, 0], [0, 256, 0], [0, 0, 256]]);
  });
  await test.step('adjusted, all three as one step', async () => {
    await key(page, 'Control+d');
    await fromMenu(page, 'Picture', 'Adjust and dither…');
    const a = dock(page, 'Adjust and dither');
    await a.getByRole('combobox', { name: 'Dither' }).selectOption('none');
    await setNumber(a, 'Brightness', -100);
    await a.getByRole('button', { name: 'All 3 frames' }).click();
    await expect(a).toHaveCount(0);
    await expect(page.locator('.pnt-file i')).toHaveCount(1);
    expect(at(await now(), 0, 56)).toEqual([[256, 0, 0], [0, 256, 0], [0, 0, 256]]);
    await key(page, 'Control+z');
    expect(at(await now(), 2, 56)).toEqual([[256, 0, 0], [0, 256, 0], [0, 0, 256]]);
  });
  await test.step('two that are marked, dragged after the third', async () => {
    await frameList(page).nth(0).click();
    await frameList(page).nth(1).click({ modifiers: ['Shift'] });
    const last = (await frameList(page).nth(2).boundingBox())!;
    await frameList(page).nth(0).dragTo(page.locator('.pnt-strip'), { targetPosition: { x: last.x + last.width - (await page.locator('.pnt-strip').boundingBox())!.x + 2, y: 30 } });
    await expect.poll(() => frameList(page).evaluateAll(l => l.map(x => x.classList.contains('marked')))).toEqual([false, true, true]);
    expect(at(await now(), 2, 56)).toEqual([[0, 0, 256], [256, 0, 0], [0, 256, 0]]);
    await key(page, 'Control+z');
    expect(at(await now(), 2, 56)).toEqual([[256, 0, 0], [0, 256, 0], [0, 0, 256]]);
  });
});

test('a picture is saved as the kind of file it is named as, and it is said when that has no room for it; Enter in Export saves what the field says', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const kla = join(workDir, 'town.kla'), own = join(workDir, 'town.mpnt'), other = join(workDir, 'town.xyz'), png = join(workDir, 'town.png');
  await paintTab(page);
  await newPicture(page, 'Multicolour');
  await block(page, 2, 16, 16, 32, 32);
  const saveAs = async (to: string) => { await stubDialogs(app, { save: to }); await key(page, 'Control+Shift+S'); };
  await test.step('as the C64\'s own file', async () => {
    await saveAs(kla);
    await expect(toast(page, `Saved ${kla}`)).toBeVisible();
    await expect(title(page)).toHaveText('town');
    expect(readFileSync(kla).length).toBe(10003);
    expect((await lastDialog(app)).kinds).toEqual(['mpnt', 'kla', '*']);
  });
  await test.step('as what it is not: it is said, and there is no such file', async () => {
    await saveAs(other);
    await expect(toast(page, 'town.xyz was not saved: this picture is saved as .kla or .mpnt. Export… makes the other kinds of file')).toBeVisible();
    expect(existsSync(other)).toBe(false);
  });
  await test.step('with another layer that file has no room for it: it becomes Paint\'s own, and says why', async () => {
    await key(page, 'Shift+N');
    await stubDialogs(app, { save: own });
    await key(page, 'Control+s');
    await expect(toast(page, `Saved ${own}: Paint's own file, as it has 2 layers`)).toBeVisible();
    expect([isPaintFile(new Uint8Array(readFileSync(own))), (await lastDialog(app)).title]).toEqual([true, 'Save the picture as Paint\'s own file: it has 2 layers']);
    await saveAs(kla);
    await expect(toast(page, 'town.kla was not saved: it has 2 layers, and a .kla file has no room for that. Export… writes what is seen as one')).toBeVisible();
  });
  await test.step('Export: a number that is typed, and Enter', async () => {
    await key(page, 'Control+Shift+E');
    const ex = dialog(page, 'Export');
    await ex.locator('[data-v="png"]').click();
    const border = ex.getByRole('checkbox', { name: 'With the border' });
    if (await border.count()) await border.setChecked(false);
    await setNumber(ex, 'Times as large', 1);
    await expect(ex.locator('.pnt-note').first()).not.toHaveText('Making it…');
    await stubDialogs(app, { save: png });
    await number(ex, 'Times as large').fill('3');
    await page.keyboard.press('Enter');
    await expect(ex).toHaveCount(0);
    await expect(toast(page, `Saved ${png}`)).toBeVisible();
    const b = readFileSync(png);
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([960, 600]);
  });
});
