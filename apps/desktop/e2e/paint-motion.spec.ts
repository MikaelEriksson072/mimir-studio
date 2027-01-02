/* Paint (spec 10.12): sprites in layers of their own and in a border that is opened for them; the animation, with its frames,
 * effects, movements and clips, and brushes that move; and what comes of it: a program that shows it and its sources, a picture, an
 * animated GIF and a file for each frame. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { celOf, layerGrid, NONE, openPaint, paintBytes, paintShow, type PaintDoc } from '@mimir/core';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { bar, colour, dialog, dock, field, frameList, fromMenu, inkAt, inks, layers, newPicture, number, paintTab, places, savedAs, setNumber, stroke, tool } from './paint-helpers';
import { stubDialogs, toast } from './helpers';

const options = '.pnt-options';
const timeline = (page: Page) => page.getByRole('toolbar', { name: 'Animation', exact: true });
const told = (page: Page) => dialog(page, 'Export').locator('.pnt-note');
/** Export, what it is saved as, and the file that it makes */
async function exported(page: Page, app: ElectronApplication, as: string, to: string, more?: () => Promise<void>): Promise<Uint8Array> {
  await field(page).hover();
  await page.keyboard.press('Control+Shift+E');
  const d = dialog(page, 'Export');
  await d.locator(`[role=radio][data-v^="${as}"]`).first().click();
  await more?.();
  await stubDialogs(app, { save: to });
  await expect(d.getByRole('button', { name: 'Save…' })).toBeEnabled();
  await expect(told(page).first()).not.toHaveText('Making it…');
  await d.getByRole('button', { name: 'Save…' }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(() => existsSync(to)).toBe(true);
  await expect(toast(page, /^Saved /).first()).toBeVisible();
  return new Uint8Array(readFileSync(to));
}
/** the pixels of a layer in a frame that something is drawn in */
const drawn = (d: PaintDoc, f: number, layer = 0): number => { const l = d.layers[layer], c = celOf(d, f, l); return c.px.reduce((n, v) => n + (v === NONE ? 0 : 1), 0); };
const same = (d: PaintDoc, a: number, b: number): boolean => { const l = d.layers[0]; return Buffer.compare(Buffer.from(celOf(d, a, l).px), Buffer.from(celOf(d, b, l).px)) === 0; };

test('sprites in a layer of their own, in a border that is opened for them, and the program that shows them', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const panel = page.getByRole('region', { name: 'Layers', exact: true });
  await paintTab(page);
  await newPicture(page, 'Hires');
  await page.keyboard.press('b');
  await setNumber(page.locator(options), 'Size', 6);
  await field(page).hover();
  await page.keyboard.press('6');
  await stroke(page, [[20, 150], [300, 150]]);
  await test.step('a layer of sprites in the border at the left: it is said that the border hides them, and it is opened', async () => {
    await page.getByRole('button', { name: 'New layer', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Hires sprites' }).click();
    await expect(layers(page)).toHaveCount(2);
    await setNumber(panel, 'Across', 1);
    await setNumber(panel, 'Down', 1);
    // (as the VIC counts: 496 to 503 are left of 0, in the outermost part of the border)
    await setNumber(panel, 'X', 502);
    await setNumber(panel, 'Y', 140);
    await field(page).hover();
    await page.keyboard.press('3');
    await stroke(page, [[-20, 100], [-10, 100]]);
    await expect(panel).toContainText('1 of 8 sprites on a line');
    await expect(panel).toContainText('A sprite is in the border, which hides it.');
    await panel.getByRole('button', { name: 'Open it' }).click();
    await expect(panel).not.toContainText('which hides');
  });
  const d = await savedAs(page, app, join(workDir, 'border.mpnt'));
  expect([d.side, d.ends, d.layers[1].sprites]).toMatchObject([true, false, { x: -26, y: 90, cols: 1, rows: 1, mc: false }]);
  expect(inkAt(d, 8, 10, { layer: 1 })).toBe(2);
  const made = paintShow(d, { frames: [0], loop: true });
  if ('problem' in made) throw new Error(made.problem);
  await test.step('as a program: the one that is tested against VICE, byte for byte', async () => {
    expect(Buffer.compare(await exported(page, app, 'prg', join(workDir, 'border.prg')), made.program())).toBe(0);
  });
  await test.step('and its source, for both assemblers', async () => {
    for (const lang of ['kickass', '64tass'] as const) expect(Buffer.from(await exported(page, app, lang, join(workDir, `${lang}.asm`))).toString('utf8').replace(/\r\n/g, '\n')).toBe(made.source(lang).replace(/\r\n/g, '\n'));
  });
  await test.step('its sprites alone, and the frame as a PNG with the border', async () => {
    expect((await exported(page, app, 'layer:', join(workDir, 'border.mspr'))).length).toBeGreaterThanOrEqual(63);
    const png = await exported(page, app, 'png', join(workDir, 'border.png'), async () => { await dialog(page, 'Export').getByRole('checkbox', { name: 'With the border' }).setChecked(true); await setNumber(dialog(page, 'Export'), 'Times as large', 2); });
    const size = Buffer.from(png);
    expect([size.toString('latin1', 1, 4), size.readUInt32BE(16), size.readUInt32BE(20)]).toEqual(['PNG', 768, 544]);
  });
});

test('an animation of characters as a program that changes at once: chosen in Export, and remembered', async ({ page, app, workDir }) => {
  const how = dialog(page, 'Export').getByRole('radiogroup', { name: 'How a frame comes' });
  await paintTab(page);
  await newPicture(page, 'Extended colour');
  await field(page).hover();
  await page.keyboard.press('3');
  await stroke(page, [[40, 40], [120, 90]]);
  await page.keyboard.press('Shift+F');
  await expect(frameList(page)).toHaveCount(2);
  await stroke(page, [[40, 90], [120, 40]]);
  const d = await savedAs(page, app, join(workDir, 'turn.mpnt')), order = { frames: [0, 1], loop: true }, small = paintShow(d, order), fast = paintShow(d, { ...order, fast: true });
  if ('problem' in small || 'problem' in fast) throw new Error('it cannot be shown');
  expect(Buffer.compare(small.program(), fast.program())).not.toBe(0);
  expect(Buffer.compare(await exported(page, app, 'prg', join(workDir, 'small.prg'), async () => { await expect(how.getByRole('radio', { name: 'Small' })).toBeChecked(); }), small.program())).toBe(0);
  expect(Buffer.compare(await exported(page, app, 'prg', join(workDir, 'fast.prg'), async () => { await how.getByRole('radio', { name: 'Fast' }).click(); }), fast.program())).toBe(0);
  expect(Buffer.from(await exported(page, app, 'kickass', join(workDir, 'fast.asm'), async () => { await expect(how.getByRole('radio', { name: 'Fast' })).toBeChecked(); })).toString('utf8').replace(/\r\n/g, '\n')).toBe(fast.source('kickass').replace(/\r\n/g, '\n'));
});

/** the frame round the sprites, found by its colour on the canvas over the picture: its corner and its size in the screen's pixels
 *  (null: there is none) */
async function frameSeen(page: Page): Promise<{ x: number; y: number; w: number; h: number } | null> {
  const at = await places(page), o = at(0, 0), z = at(1, 0).x - o.x;
  return page.locator('canvas.pnt-over').evaluate((c: HTMLCanvasElement, { o, z }) => {
    const { width: w, height: h } = c, d = c.getContext('2d')!.getImageData(0, 0, w, h).data, box = c.getBoundingClientRect(), k = w / box.width;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++) if (d[i * 4] === 255 && d[i * 4 + 1] === 205 && d[i * 4 + 2] === 90 && d[i * 4 + 3] === 255) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // (it lies outside of the sprites: a dark line and its own width on each side)
    const t = 1 + Math.max(1, Math.round(1.5 * window.devicePixelRatio)), px = (v: number, from: number, side: number) => Math.round((v / k + side - from) / z + 0.5);
    return x1 < 0 ? null : { x: px(x0 + t, o.x, box.left), y: px(y0 + t, o.y, box.top), w: Math.round((x1 + 1 - x0 - 2 * t) / k / z), h: Math.round((y1 + 1 - y0 - 2 * t) / k / z) };
  }, { o, z });
}
test('where sprites are: a frame round them in the picture, X and Y as the VIC counts them, and their place pointed out in the picture', async ({ page, app, workDir }) => {
  const panel = page.getByRole('region', { name: 'Layers', exact: true }), point = panel.getByRole('button', { name: 'Point it out' }), X = number(panel, 'X'), Y = number(panel, 'Y');
  await paintTab(page);
  await newPicture(page, 'Multicolour');
  await page.getByRole('button', { name: 'New layer', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Multicolour sprites' }).click();
  await setNumber(panel, 'Down', 2);
  await test.step('24, 50 is the screen\'s corner, and 0, 0 is outside of it', async () => {
    await setNumber(panel, 'X', 24); await setNumber(panel, 'Y', 50);
    expect(await frameSeen(page)).toEqual({ x: 0, y: 0, w: 24, h: 42 });
    await setNumber(panel, 'X', 0); await setNumber(panel, 'Y', 20);
    expect(await frameSeen(page)).toEqual({ x: -24, y: -30, w: 24, h: 42 });
    // (left of 0 comes the last place of a line, by the arrow keys too, and back)
    await X.focus(); await page.keyboard.press('ArrowDown'); await expect(X).toHaveValue('503');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await expect(X).toHaveValue('1');
    await page.keyboard.press('Enter');
  });
  await test.step('the frame is taken away and put back, in the panel and by its key', async () => {
    const box = panel.getByRole('checkbox', { name: 'Frame in the picture' });
    await expect(box).toBeChecked();
    await box.uncheck(); expect(await frameSeen(page)).toBeNull();
    await field(page).hover(); await page.keyboard.press('Shift+S'); await expect(box).toBeChecked(); expect(await frameSeen(page)).not.toBeNull();
  });
  await test.step('pointed out: they follow the pointer, with where they are in the fields, and stay where it is pressed; nothing is drawn', async () => {
    const at = await places(page), to = async (x: number, y: number) => { const p = at(x, y); await page.mouse.move(p.x, p.y); };
    await page.keyboard.press('b');
    await point.click(); await expect(point).toHaveAttribute('aria-pressed', 'true');
    await to(200, 100); await expect(X).toHaveValue('224'); await expect(Y).toHaveValue('150');
    await to(-20, -10); await expect(X).toHaveValue('4'); await expect(Y).toHaveValue('40');
    await page.mouse.down(); await to(120, 60); await page.mouse.up();
    await expect(point).toHaveAttribute('aria-pressed', 'false'); await expect(X).toHaveValue('144'); await expect(Y).toHaveValue('110');
    expect(await frameSeen(page)).toEqual({ x: 120, y: 60, w: 24, h: 42 });
  });
  await test.step('by its key too, and left with Esc they are where they were', async () => {
    const p = (await places(page))(40, 40);
    await page.mouse.move(p.x, p.y); await page.keyboard.press('Shift+P'); await expect(point).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(p.x + 3, p.y); await expect(Y).toHaveValue('90');
    await page.keyboard.press('Escape'); await expect(point).toHaveAttribute('aria-pressed', 'false'); await expect(X).toHaveValue('144'); await expect(Y).toHaveValue('110');
  });
  await test.step('the Move tool says the same, and it is one step to undo', async () => {
    await page.keyboard.press('v');
    await expect(number(page.locator(options), 'X')).toHaveValue('144');
    await page.keyboard.press('Control+z'); await expect(number(page.locator(options), 'X')).toHaveValue('1');
    await page.keyboard.press('Control+y'); await expect(number(page.locator(options), 'X')).toHaveValue('144');
  });
  const d = await savedAs(page, app, join(workDir, 'where.mpnt'));
  expect(d.layers[1].sprites).toMatchObject({ x: 120, y: 60, cols: 1, rows: 2, mc: true });
  expect(drawn(d, 0, 1)).toBe(0);
});

test('an animation: frames, an onion skin, effects that can be left, a movement, a clip, and what it is saved as', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  const to = join(workDir, 'move.mpnt'), now = () => savedAs(page, app, to), time = timeline(page), undo = bar(page).getByRole('button', { name: 'Undo' });
  await paintTab(page);
  await newPicture(page, 'Hires');
  await page.keyboard.press('b');
  await setNumber(page.locator(options), 'Size', 12);
  await field(page).hover();
  await page.keyboard.press('3');
  await stroke(page, [[40, 40], [60, 40]]);
  await test.step('a new frame is a copy, and an empty one is empty', async () => {
    await expect(time.getByRole('button', { name: 'Play' })).toBeDisabled();
    await page.keyboard.press('f');
    await expect(frameList(page)).toHaveCount(2);
    await expect(frameList(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await stroke(page, [[40, 90], [60, 90]]);
    await page.keyboard.press('Shift+F');
    await expect(frameList(page)).toHaveCount(3);
    await expect(time).toContainText('3 of 3');
    const d = await now();
    expect([drawn(d, 1) > drawn(d, 0), drawn(d, 2), inkAt(d, 50, 90, { frame: 0 }), inkAt(d, 50, 90, { frame: 1 })]).toEqual([true, 0, NONE, 2]);
  });
  await test.step('the frames before and after seen through, and another frame by the keys', async () => {
    await page.keyboard.press('u');
    await expect(time.getByRole('button', { name: 'Onion skin' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press(',');
    await expect(time).toContainText('2 of 3');
    await page.keyboard.press('u');
    await expect(time.getByRole('button', { name: 'Onion skin' })).toHaveAttribute('aria-pressed', 'false');
  });
  await test.step('it plays and stops, and a frame is taken away', async () => {
    await page.keyboard.press('Enter');
    await expect(time.getByRole('button', { name: 'Stop' })).toBeVisible();
    const seen = new Set<string>();
    await expect.poll(async () => { seen.add((await time.locator('.pnt-count b').textContent())!); return seen.size; }, { intervals: [60] }).toBe(3);
    await page.keyboard.press('Enter');
    await expect(time.getByRole('button', { name: 'Play' })).toBeVisible();
    await page.keyboard.press('Shift+.');
    await expect(time).toContainText('3 of 3');
    await field(page).hover();
    await page.keyboard.press('Shift+Delete');
    await expect(frameList(page)).toHaveCount(2);
  });
  await test.step('an effect: seen as it plays, and with Cancel the picture is as it was', async () => {
    await frameList(page).nth(0).click();
    const was = await now();
    await fromMenu(page, 'Frames', 'Effects…');
    const e = dock(page, 'Effects over the frames');
    await e.getByRole('radio', { name: 'Wave' }).click();
    await e.getByRole('radio', { name: 'New frames' }).click();
    await setNumber(e, 'How many', 6);
    await expect(frameList(page)).toHaveCount(7);
    await expect(time.getByRole('button', { name: 'Stop' })).toBeVisible();
    await e.getByRole('button', { name: 'Cancel' }).click();
    await expect(e).toHaveCount(0);
    await expect(frameList(page)).toHaveCount(2);
    await expect(page.locator('.pnt-file i')).toHaveCount(0);
    expect((await now()).frames.length).toBe(was.frames.length);
  });
  await test.step('and with Done they are there, with a clip of their own, and one Undo takes them away', async () => {
    await fromMenu(page, 'Frames', 'Effects…');
    const e = dock(page, 'Effects over the frames');
    await expect(e.getByRole('radio', { name: 'Wave' })).toBeChecked();
    await e.getByRole('radio', { name: 'New frames' }).click();
    await setNumber(e, 'How many', 6);
    await expect(frameList(page)).toHaveCount(7);
    await e.getByRole('button', { name: 'Done' }).click();
    const d = await now();
    expect([d.frames.length, d.clips]).toMatchObject([7, [{ name: 'Wave', from: 0, to: 5, way: 'loop' }]]);
    expect([1, 2, 3, 4, 5].some(f => !same(d, 0, f))).toBe(true);
    // (nothing of the picture is lost in a wave: the same number of pixels in each)
    expect(new Set([0, 1, 2, 3, 4, 5].map(f => drawn(d, f))).size).toBe(1);
    await undo.click();
    await expect(frameList(page)).toHaveCount(2);
    await bar(page).getByRole('button', { name: 'Redo' }).click();
    await expect(frameList(page)).toHaveCount(7);
  });
  await test.step('what is drawn moved over new frames', async () => {
    await time.getByLabel('What is played').selectOption({ label: 'All the frames' });
    await frameList(page).nth(6).click();
    await fromMenu(page, 'Frames', 'Move over the frames…');
    const m = dock(page, 'Move over the frames');
    await m.getByRole('radio', { name: 'New frames' }).click();
    await setNumber(m, 'How many', 5);
    await setNumber(m, 'Right', 80);
    await m.getByLabel('Speed').selectOption({ label: 'Evenly' });
    await expect(frameList(page)).toHaveCount(11);
    await m.getByRole('button', { name: 'Done' }).click();
    const d = await now(), x = (f: number): number => { const l = d.layers[0], g = layerGrid(d, l, celOf(d, f, l)); return celOf(d, f, l).px.reduce((n, v, i) => (v === NONE ? n : Math.min(n, i % g.w)), 999); };
    expect([6, 7, 8, 9, 10].map(x).map(v => v - x(6))).toEqual([0, 20, 40, 60, 80]);
  });
  await test.step('a clip of the frames that are marked, each as long as it is said', async () => {
    await time.getByLabel('What is played').selectOption({ label: 'All the frames' });
    await frameList(page).nth(1).click();
    await frameList(page).nth(3).click({ modifiers: ['Shift'] });
    await expect(time).toContainText('3 marked');
    await fromMenu(page, 'Frames', 'New clip of these frames…');
    const c = dialog(page, 'A clip of these frames');
    await c.getByRole('textbox', { name: 'The clip\'s name' }).fill('Flag');
    await c.getByRole('radio', { name: 'There and back' }).click();
    await setNumber(c, 'Each frame', 3);
    await c.getByRole('button', { name: 'Make the clip' }).click();
    await expect(time.getByLabel('What is played')).toHaveValue('2');
    const d = await now();
    expect([d.clips[2], d.frames.slice(0, 5).map(f => f.ticks)]).toEqual([{ name: 'Flag', from: 1, to: 3, way: 'pingpong' }, [5, 3, 3, 3, 5]]);
  });
  await test.step('saved: the clip as a program, as a GIF that is opened again, as a sheet, and as a file for each frame', async () => {
    const d = await now(), made = paintShow(d, { frames: [1, 2, 3, 2], loop: true });
    if ('problem' in made) throw new Error(made.problem);
    expect(Buffer.compare(await exported(page, app, 'prg', join(workDir, 'flag.prg')), made.program())).toBe(0);
    const gif = await exported(page, app, 'gif', join(workDir, 'flag.gif'));
    expect(Buffer.from(gif).toString('latin1', 0, 6)).toBe('GIF89a');
    const frames = await page.evaluate(async (bytes) => { const x = new (window as unknown as { ImageDecoder: new (o: object) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }; completed: Promise<void>; decode(o: object): Promise<{ image: { duration: number } }> } }).ImageDecoder({ data: new Uint8Array(bytes), type: 'image/gif' }); await x.tracks.ready; await x.completed; const n = x.tracks.selectedTrack.frameCount, out: number[] = []; for (let i = 0; i < n; i++) out.push((await x.decode({ frameIndex: i })).image.duration / 1000); return out; }, [...gif]);
    expect(frames).toEqual([60, 60, 60]);
    const sheet = Buffer.from(await exported(page, app, 'sheet', join(workDir, 'flag-sheet.png'), async () => { await setNumber(dialog(page, 'Export'), 'Times as large', 1); await setNumber(dialog(page, 'Export'), 'In a row', 2); }));
    expect([sheet.readUInt32BE(16) >= 640, sheet.readUInt32BE(20) >= 400]).toEqual([true, true]);
    await exported(page, app, 'c64', join(workDir, 'flag-01.art'), async () => { await dialog(page, 'Export').getByRole('radio', { name: /^Frames 2 to 4, a file each$/ }).click(); });
    const files = readdirSync(workDir).filter(f => /^flag-?\d+\.art$/.test(f)).sort();
    expect(files).toEqual(['flag-01.art', 'flag-02.art', 'flag-03.art']);
    for (const [i, f] of files.entries()) expect(Buffer.compare(readFileSync(join(workDir, f)), paintBytes(d, i + 1, 'c64')), f).toBe(0);
  });
});

test('brushes that move: one of Mimir\'s drawn into every frame, and one that is made of what is drawn', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const to = join(workDir, 'brush.mpnt'), now = () => savedAs(page, app, to), brushes = page.getByRole('radiogroup', { name: 'Brushes', exact: true });
  await paintTab(page);
  await newPicture(page, 'Multicolour');
  for (let i = 0; i < 3; i++) await page.keyboard.press('f');
  await expect(frameList(page)).toHaveCount(4);
  await test.step('fire, one stroke: each frame has another of its pictures', async () => {
    await brushes.getByRole('radio', { name: 'Fire', exact: true }).click();
    await expect(tool(page, 'Brush')).toBeChecked();
    await page.locator(options).getByLabel('Into').selectOption({ label: 'Every frame' });
    await stroke(page, [[80, 100]]);
    const d = await now();
    expect([0, 1, 2, 3].every(f => drawn(d, f) > 20)).toBe(true);
    expect([!same(d, 0, 1), !same(d, 1, 2), !same(d, 2, 3)]).toEqual([true, true, true]);
    // (fire in fire's colours: yellow, light red, orange, red, brown)
    const of = (x: PaintDoc): number[] => [...inks(x, 0, 0, 320, 200).keys()].filter(c => c !== NONE).sort((a, b) => a - b), mine = page.locator(options).getByRole('checkbox', { name: 'In my colours' });
    expect(of(d)).toEqual([2, 7, 8, 9, 10]);
    await bar(page).getByRole('button', { name: 'Undo' }).click();
    const e = await now();
    expect([0, 1, 2, 3].map(f => drawn(e, f))).toEqual([0, 0, 0, 0]);
    // (a colour that is chosen is for the brush: a blue fire, until it is to have its own again)
    await expect(mine).not.toBeChecked();
    await colour(page, 6);
    await expect(mine).toBeChecked();
    await stroke(page, [[80, 100]]);
    expect(of(await now())).toEqual([0, 3, 6, 14]);
    await bar(page).getByRole('button', { name: 'Undo' }).click();
    await mine.uncheck();
    await stroke(page, [[80, 100]]);
    expect(of(await now())).toEqual([2, 7, 8, 9, 10]);
    await bar(page).getByRole('button', { name: 'Undo' }).click();
  });
  await test.step('four pictures drawn side by side become a brush with four pictures', async () => {
    await brushes.getByRole('radio', { name: 'A plain tip' }).click();
    await page.locator(options).getByLabel('Into').selectOption({ label: 'This frame' });
    await frameList(page).nth(0).click();
    await field(page).hover();
    for (const [i, key] of ['3', '4', '6', '7'].entries()) {
      await setNumber(page.locator(options), 'Size', 4 + i * 2);
      await field(page).hover();
      await page.keyboard.press(key);
      await stroke(page, [[16 + i * 16 + 8, 32]]);
    }
    await field(page).hover();
    await page.keyboard.press('m');
    await stroke(page, [[16, 24], [79, 39]]);
    await fromMenu(page, 'Edit', 'Animated brush of what is selected…');
    const b = dialog(page, 'A brush of what is selected');
    await b.getByRole('textbox', { name: 'The brush\'s name' }).fill('Dots');
    await b.getByRole('radio', { name: 'Side by side' }).click();
    await setNumber(b, 'Across', 4);
    await setNumber(b, 'down', 1);
    await expect(b).toContainText('16 × 16 pixels, 4 pictures');
    await b.getByLabel('Which one is drawn').selectOption('frame');
    await b.getByRole('button', { name: 'Make the brush' }).click();
    await expect(toast(page, 'Dots is among the brushes, and it is what you draw with now')).toBeVisible();
    await expect(brushes.getByRole('radio', { name: 'Dots' })).toBeChecked();
    await page.locator(options).getByLabel('Into').selectOption({ label: 'Every frame' });
    await field(page).hover();
    await page.keyboard.press('Control+d');
    await stroke(page, [[200, 120]]);
    const d = await now(), at = [0, 1, 2, 3].map(f => inkAt(d, 200, 120, { frame: f }));
    expect(new Set(at)).toEqual(new Set([2, 3, 5, 6]));
  });
  await test.step('along the frames: the stroke grows from one to the next', async () => {
    await brushes.getByRole('radio', { name: 'A plain tip' }).click();
    await page.locator(options).getByLabel('Into').selectOption({ label: 'Along the frames' });
    await setNumber(page.locator(options), 'Size', 4);
    await field(page).hover();
    await page.keyboard.press('2');
    await stroke(page, [[40, 170], [280, 170]]);
    const d = await now(), n = [0, 1, 2, 3].map(f => { let k = 0; for (let x = 40; x < 280; x++) if (inkAt(d, x, 170, { frame: f }) === 1) k++; return k; });
    expect(n[0] < n[1] && n[1] < n[2] && n[2] < n[3], n.join()).toBe(true);
    expect(n[3]).toBeGreaterThan(230);
  });
  // (a brush that is made is there in every picture, and at the next start)
  await newPicture(page, 'Hires');
  await expect(brushes.getByRole('radio', { name: 'Dots' })).toBeVisible();
  expect(openPaint('brush.mpnt', new Uint8Array(readFileSync(to)))).toMatchObject({ mode: 'mc' });
});
