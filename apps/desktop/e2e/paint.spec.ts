/* Paint in the real Electron app (spec 10.12): drawn in with the mouse and the keys, saved, opened, and left. The user: "Nu är det tid
 * för nästa större del i mimir, Paint delen. Detta program skall ha stöd för alla c64 format vi känner till i mimir." */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONV_FORMATS, newPaint, NONE, openPaint, paintBytes, paintView, compile, withCel, type PaintDoc } from '@mimir/core';
import { closeApp, expect, launchApp, pressClose, test } from './fixtures';
import { stubDialogs, toast } from './helpers';
import { bar, dialog, field, fit, fromMenu, inkAt, layers, newPicture, paintFile, paintTab, savedAs, setNumber, stroke, title, tool } from './paint-helpers';

const options = '.pnt-options';

test('draws with its tools by hand and by key, undoes it, saves it and opens it again', async ({ page, app, workDir }) => {
  const file = join(workDir, 'first.mpnt'), opts = page.locator(options);
  await paintTab(page);

  await test.step('a new hires picture; a key for the tool, one for the colour', async () => {
    await newPicture(page, 'Hires');
    await expect(bar(page)).toContainText('Hires');
    await page.keyboard.press('b');
    await expect(tool(page, 'Brush')).toBeChecked();
    await setNumber(opts, 'Size', 1);
    await field(page).hover();
    await page.keyboard.press('3');
    await expect(page.getByLabel(/^The first colour: red/i)).toBeVisible();
    await stroke(page, [[20, 20], [60, 20]]);
  });
  await test.step('a line, a filled rectangle, a fill, and the eraser', async () => {
    await page.keyboard.press('l');
    await expect(tool(page, 'Line')).toBeChecked();
    await setNumber(opts, 'Size', 1);
    await field(page).hover();
    await page.keyboard.press('Shift+2');
    await stroke(page, [[20, 40], [60, 60]]);
    await page.keyboard.press('r');
    await opts.getByRole('radio', { name: 'Line', exact: true }).click();
    await setNumber(opts, 'Size', 1);
    await field(page).hover();
    await page.keyboard.press('6');
    await stroke(page, [[100, 40], [139, 79]]);
    await page.keyboard.press('g');
    await page.keyboard.press('4');
    await stroke(page, [[110, 50]]);
    await page.keyboard.press('e');
    await setNumber(opts, 'Size', 4);
    await field(page).hover();
    await stroke(page, [[40, 20]]);
  });
  await test.step('Ctrl+S asks where; the file has what was drawn', async () => {
    const d = await savedAs(page, app, file);
    await expect(title(page)).toHaveText('first');
    expect(d.mode).toBe('hires');
    expect([20, 30, 60, 61].map(x => inkAt(d, x, 20))).toEqual([2, 2, 2, NONE]);
    expect([inkAt(d, 20, 40), inkAt(d, 60, 60), inkAt(d, 40, 50)]).toEqual([9, 9, 9]);
    expect([inkAt(d, 100, 40), inkAt(d, 139, 79), inkAt(d, 101, 41), inkAt(d, 138, 78), inkAt(d, 99, 50)]).toEqual([5, 5, 3, 3, NONE]);
    expect(inkAt(d, 40, 20)).toBe(NONE);
  });
  await test.step('undone and done again, and saved in the same file without asking', async () => {
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    await expect(page.locator('.pnt-file i')).toHaveCount(1);
    await stubDialogs(app, { save: join(workDir, 'never.mpnt') });
    await page.keyboard.press('Control+s');
    await expect(page.locator('.pnt-file i')).toHaveCount(0);
    expect([inkAt(paintFile(file), 40, 20), inkAt(paintFile(file), 110, 50)]).toEqual([2, NONE]);
    await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+s');
    await expect(page.locator('.pnt-file i')).toHaveCount(0);
    expect([inkAt(paintFile(file), 40, 20), inkAt(paintFile(file), 110, 50)]).toEqual([NONE, 3]);
    expect(existsSync(join(workDir, 'never.mpnt'))).toBe(false);
  });
  await test.step('another picture, asked about only when this one is not saved', async () => {
    await page.keyboard.press('Control+n');
    await dialog(page, 'New picture').getByRole('radio', { name: /^Multicolour/ }).first().click();
    await dialog(page, 'New picture').getByRole('button', { name: 'Create', exact: true }).click();
    await expect(title(page)).toHaveText('Untitled');
    await fit(page);
    await page.keyboard.press('b'); await page.keyboard.press('2');
    await stroke(page, [[40, 100], [80, 100]]);
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    const ask = dialog(page, 'Save the picture first?');
    await ask.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(title(page)).toHaveText('Untitled');
    await page.keyboard.press('Control+o');
    await ask.getByRole('button', { name: 'Do not save' }).click();
    await expect(title(page)).toHaveText('first');
    await expect(bar(page)).toContainText('Hires');
    await expect(toast(page, 'Opened first.mpnt')).toBeVisible();
  });
  await test.step('the ones opened are under Open recent', async () => {
    await newPicture(page, 'Hires');
    await bar(page).getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Open recent' }).hover();
    await page.getByRole('menuitem', { name: 'first.mpnt' }).click();
    await expect(title(page)).toHaveText('first');
  });
});

test('the picture that is drawn is there at the next start, saved or not', async ({ page, app, userData }) => {
  await paintTab(page);
  await newPicture(page, 'Hires');
  await page.keyboard.press('b'); await page.keyboard.press('3');
  await stroke(page, [[50, 50], [90, 50]]);
  await expect(layers(page)).toHaveCount(1);
  // (kept a moment after the last change)
  await page.waitForTimeout(1500);
  const gone = app.waitForEvent('close');
  await pressClose(app);
  await gone;
  const again = await launchApp(userData), p = await again.firstWindow();
  try {
    // (the start screen has Paint too)
    await p.getByRole('button', { name: 'Paint', exact: true }).click();
    await expect(field(p)).toBeVisible({ timeout: 30_000 });
    await expect(bar(p)).toContainText('Hires');
    await expect(bar(p).getByRole('button', { name: 'Undo' })).toBeDisabled();
    await field(p).hover();
    const at = join(userData, 'kept.mpnt');
    await stubDialogs(again, { save: at });
    await p.keyboard.press('Control+s');
    await expect(toast(p, /^Saved /)).toBeVisible();
    expect([inkAt(paintFile(at), 50, 50), inkAt(paintFile(at), 90, 50), inkAt(paintFile(at), 50, 60)]).toEqual([2, 2, NONE]);
  } finally { await closeApp(again); }
});

test('every mode is drawn in and saved as the C64\'s own file, and opened from it', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  await paintTab(page);
  for (const [i, mode] of ['hires', 'mc', 'fli', 'afli', 'ifli', 'mci', 'text', 'mctext', 'ecm', 'sprites'].entries()) await test.step(mode, async () => {
    await page.keyboard.press('Control+n');
    const d = dialog(page, 'New picture');
    await d.locator(`[role=radio][data-v="${mode}"]`).click();
    await d.getByRole('button', { name: 'Create', exact: true }).click();
    const ask = dialog(page, 'Save the picture first?');
    if (i) await ask.getByRole('button', { name: 'Do not save' }).click();
    await expect(d).toHaveCount(0);
    await fit(page);
    await page.keyboard.press('b');
    await setNumber(page.locator(options), 'Size', 4);
    await field(page).hover();
    await page.keyboard.press('3');
    await stroke(page, [[40, 16], [60, 16]]);
    const to = join(workDir, `${mode}.out`);
    await page.keyboard.press('Control+Shift+E');
    const ex = dialog(page, 'Export');
    await ex.getByRole('radio').first().click();
    await stubDialogs(app, { save: to });
    await expect(ex.getByRole('button', { name: 'Save…' })).toBeEnabled();
    await ex.getByRole('button', { name: 'Save…' }).click();
    await expect.poll(() => existsSync(to)).toBe(true);
    const bytes = new Uint8Array(readFileSync(to)), format = (Object.keys(CONV_FORMATS) as (keyof typeof CONV_FORMATS)[]).find(f => CONV_FORMATS[f].mode === mode && CONV_FORMATS[f].size === bytes.length), back = openPaint(`a.${format ? CONV_FORMATS[format].ext : mode === 'sprites' ? 'mspr' : 'mchr'}`, bytes, {}) as PaintDoc;
    expect('problem' in back, JSON.stringify(back).slice(0, 200)).toBe(false);
    expect(back.mode).toBe(mode);
    const v = paintView(back, compile(back, 0)), seen = (x: number, y: number) => v.a[(y - v.field.y) * v.field.w + x - v.field.x];
    expect([seen(44, 16), seen(44, 30)], mode).toEqual([2, back.mat ? back.bg : expect.any(Number)]);
    expect(seen(44, 30)).not.toBe(2);
  });
});

test('a Koala picture is opened, changed and saved as the Koala picture it is', async ({ page, app, workDir }) => {
  const px = new Uint8Array(160 * 200).fill(NONE);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 160; x++) px[y * 160 + x] = (x >> 4) & 7;
  const d = withCel(newPaint({ mode: 'mc', format: 'koala', bg: 0 }), 0, 'l1', { px }), at = join(workDir, 'bars.kla'), was = paintBytes(d, 0, 'c64');
  writeFileSync(at, was);
  await paintTab(page);
  await stubDialogs(app, { open: [at] });
  await page.keyboard.press('Control+o');
  await expect(title(page)).toHaveText('bars');
  await expect(bar(page)).toContainText('Koala');
  await fit(page);
  await page.keyboard.press('b');
  await setNumber(page.locator(options), 'Size', 2);
  await field(page).hover();
  await page.keyboard.press('Shift+2');
  await stroke(page, [[36, 100]]);
  await page.keyboard.press('Control+s');
  await expect(toast(page, /^Saved .*bars\.kla/)).toBeVisible();
  const now = new Uint8Array(readFileSync(at)), differ = now.reduce((n, b, i) => n + (b === was[i] ? 0 : 1), 0);
  expect(now.length).toBe(was.length);
  // (one cell has another colour and other bits; every other byte is as it was)
  expect(differ).toBeGreaterThan(0);
  expect(differ).toBeLessThan(12);
  expect(inkAt(openPaint('bars.kla', now, {}) as PaintDoc, 36, 100)).toBe(9);

  await test.step('with a second layer it is more than such a file has, and Save makes a picture of Paint\'s', async () => {
    await page.keyboard.press('Shift+N');
    await expect(layers(page)).toHaveCount(2);
    const to = join(workDir, 'bars.mpnt');
    expect((await savedAs(page, app, to)).layers).toHaveLength(2);
    expect(Buffer.compare(readFileSync(at), now)).toBe(0);
  });
});

test('what a cell has no room for is marked, said, and put right', async ({ page, app, workDir }) => {
  await paintTab(page);
  await newPicture(page, 'Hires');
  await page.keyboard.press('b');
  await setNumber(page.locator(options), 'Size', 1);
  await field(page).hover();
  for (const [k, y] of [['2', 81], ['3', 83], ['6', 85]] as const) { await page.keyboard.press(k); await stroke(page, [[80, y], [87, y]]); }
  const wrong = page.locator('.pnt-wrong');
  await expect(wrong).toHaveText('1place too full');
  await fromMenu(page, 'Picture', 'Draw as the C64 shows it');
  await expect(wrong).toHaveText('Fits the C64');
  const d = await savedAs(page, app, join(workDir, 'cell.mpnt'));
  expect(new Set([81, 82, 83, 85].map(y => inkAt(d, 82, y))).size).toBeLessThanOrEqual(2);
  // the rule in the bar: with Nearest the cell never gets more than it has room for
  await bar(page).getByLabel('Full cell').selectOption('near');
  await field(page).hover();
  await page.keyboard.press('8');
  await stroke(page, [[80, 87], [87, 87]]);
  await expect(wrong).toHaveText('Fits the C64');
});
