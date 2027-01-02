/* Paint (spec 10.12) and what is around it: palettes of one's own, saved and sent to a C64 Ultimate (made ones: a web server and an
 * FTP server on this computer); Convert picture opened from Paint, for a picture, a layer and frames; and a picture opened in
 * Paint from Files, the library, the Graphics tab, the listing, an Assembler project, the list of those opened last, and a drop. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { convColors, newPaint, NONE, paintBytes, paintGif, paintPng, paintShow, readPalette, withCel, withCels, addFrame, writePaint, type PaintDoc } from '@mimir/core';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { bar, dialog, dock, field, frameList, fromMenu, inkAt, layers, newPicture, paintFile, paintTab, savedAs, setNumber, stroke, title } from './paint-helpers';
import { headerRow, newProject, stubDialogs, toast, waitForListing } from './helpers';
import { fakeFtp } from '../../../packages/core/test/helpers/fake-ftp';
import { fakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

/** a multicolour picture of eight bars in the C64's first eight colours */
const BARS: PaintDoc = (() => { const px = new Uint8Array(160 * 200); for (let i = 0; i < px.length; i++) px[i] = Math.floor((i % 160) / 20); return withCel(newPaint({ mode: 'mc', format: 'koala', name: 'bars', bg: 0 }), 0, 'l1', { px }); })();
const KOALA = paintBytes(BARS, 0, 'c64'), PNG = paintPng(BARS, 0, { scale: 1, border: false, clear: false });
/** three frames: a white square that goes to the right, over blue */
const GIF = (() => {
  const d = addFrame(newPaint({ mode: 'hires', name: 'go', bg: 6 }), 1, 0, 2), at = (x: number): Uint8Array => { const px = new Uint8Array(320 * 200).fill(NONE); for (let y = 80; y < 112; y++) px.fill(1, y * 320 + x, y * 320 + x + 32); return px; };
  const all = withCels({ ...d, frames: d.frames.map((f, i) => ({ ...f, ticks: 5 + i * 5 })) }, 'l1', [0, 1, 2].map(i => [i, { px: at(40 + i * 80) }]));
  return paintGif(all, [0, 1, 2], { scale: 1, border: false, clear: false, loop: true });
})();
const files = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const atPixel = (d: PaintDoc, x: number, frame = 0): number => inkAt(d, x, 96, { frame });

test('a palette of one\'s own: a colour changed, saved as VICE reads it and as others do, sent to a C64 Ultimate and kept there', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  const disk = await fakeFtp(), fake = await fakeUltimate();
  process.env.MIMIR_ULTIMATE_FTP_PORT = String(disk.port);
  disk.dirs.add('/Flash/data');
  Object.assign(fake.config, { 'U64 Specific Settings': { 'System Mode': 'PAL', 'Palette Definition': '' } });
  try {
    await app.evaluate((_e, port) => { process.env.MIMIR_ULTIMATE_FTP_PORT = port; }, String(disk.port));
    await paintTab(page);
    await newPicture(page, 'Hires');
    await page.keyboard.press('Control+p');
    const p = dock(page, 'Palette');
    await test.step('Mimir\'s own are as they are: a colour that is changed makes one of one\'s own', async () => {
      await expect(p.getByRole('button', { name: 'Rename it' })).toBeDisabled();
      await p.getByRole('button', { name: 'Another palette of your own, like this one' }).click();
      await p.getByRole('textbox', { name: 'The palette\'s name' }).or(p.getByRole('button', { name: 'Rename it' })).first().waitFor();
      if (await p.getByRole('textbox', { name: 'The palette\'s name' }).count() === 0) await p.getByRole('button', { name: 'Rename it' }).click();
      await p.getByRole('textbox', { name: 'The palette\'s name' }).fill('Sunset');
      await p.getByRole('textbox', { name: 'The palette\'s name' }).press('Enter');
      await p.getByRole('radiogroup', { name: 'The colour that is changed' }).getByRole('radio', { name: 'red', exact: true }).click();
      const hex = p.getByRole('textbox', { name: 'The colour as hex' });
      await hex.fill('#ff6420');
      await hex.press('Enter');
      const d = await savedAs(page, app, join(workDir, 'sun.mpnt')), rgb = convColors(d.palette);
      expect([d.paletteName, [...rgb[2]], [...rgb[1]]]).toEqual(['Sunset', [255, 100, 32], [...convColors('pepto')[1]]]);
    });
    await test.step('another of the palettes there are, and back to one\'s own', async () => {
      const list = p.getByLabel('Palette', { exact: true });
      await list.selectOption({ label: 'Colodore' });
      await expect(p.getByRole('button', { name: 'Rename it' })).toBeDisabled();
      await expect(bar(page)).toContainText('Colodore');
      await list.selectOption({ label: 'Sunset' });
      await expect(p.getByRole('button', { name: 'Rename it' })).toBeEnabled();
      await expect(p.getByRole('textbox', { name: 'The colour as hex' })).toHaveValue('#ff6420');
    });
    await test.step('saved as a file, for VICE and for other programs', async () => {
      for (const [format, ext] of [['vpl', 'vpl'], ['gpl', 'gpl'], ['act', 'act']] as const) {
        const to = join(workDir, `sunset.${ext}`);
        await stubDialogs(app, { save: to });
        await p.getByLabel('File', { exact: true }).selectOption(format);
        await p.getByRole('button', { name: 'Save…' }).click();
        await expect.poll(() => existsSync(to)).toBe(true);
        const r = readPalette(`sunset.${ext}`, new Uint8Array(readFileSync(to)));
        if ('problem' in r) throw new Error(r.problem);
        expect([...r.rgb[2]], ext).toEqual([255, 100, 32]);
      }
      expect(readFileSync(join(workDir, 'sunset.vpl'), 'latin1').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'))[2]).toMatch(/^FF 64 20/i);
    });
    await test.step('to a C64 Ultimate: with no address it is said, and with one the file is there, chosen and kept', async () => {
      await p.getByRole('button', { name: 'Send it' }).click();
      await expect(p.getByRole('status')).toHaveText(/address/i);
      expect(disk.files.size).toBe(0);
      await page.locator('.titlebar').getByRole('button', { name: 'C64 Ultimate' }).click();
      const win = page.getByRole('dialog', { name: 'C64 Ultimate', exact: true });
      await win.getByRole('textbox', { name: 'Address of the C64 Ultimate' }).fill(`http://${fake.address}/`);
      await win.getByRole('button', { name: 'Connect' }).click();
      await expect(win.getByRole('status', { name: 'C64 Ultimate status' })).toContainText('Connected');
      await page.keyboard.press('Escape');
      await expect(win).toBeHidden();
      await p.getByRole('checkbox', { name: 'Keep it when it is turned off' }).check();
      await p.getByRole('button', { name: 'Send it' }).click();
      await expect(p.getByRole('status')).toHaveText(/has it as \/Flash\/data\/sunset\.vpl, and it is chosen there and kept\.$/i);
      const [at] = [...disk.files.keys()], r = readPalette('sunset.vpl', disk.files.get(at)!);
      expect([at.toLowerCase(), 'problem' in r ? r : [...r.rgb[2]]]).toEqual(['/flash/data/sunset.vpl', [255, 100, 32]]);
      expect(String(fake.config['U64 Specific Settings']['Palette Definition']).toLowerCase()).toBe('sunset.vpl');
      expect(fake.flash).not.toBeNull();
    });
    await p.getByRole('button', { name: 'Done' }).click();
    await test.step('the picture itself is shown on it, and in VICE, as the program Export makes', async () => {
      await page.keyboard.press('b');
      await stroke(page, [[40, 40], [90, 60]]);
      const d = await savedAs(page, app, join(workDir, 'sun.mpnt')), made = paintShow(d, { frames: [0], loop: true });
      if ('problem' in made) throw new Error(made.problem);
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, /^sun is shown on .*A key on it ends it$/)).toBeVisible({ timeout: 30_000 });
      expect([fake.ran?.how, Buffer.compare(fake.ran!.file, made.program())]).toEqual(['run_prg', 0]);
      // (VICE itself is not started (Mimir finds one that is on the computer by itself): a Windows program that ends at once stands in for it; the programs are tried in the
      // real one in packages/core/test/paint-show.integration.test.ts)
      const kr = (s: object) => page.evaluate(v => (window as unknown as { kr: { setSettings(s: object): Promise<unknown> } }).kr.setSettings(v), s), standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
      await kr({ vicePath: join(workDir, 'no-vice.exe') });
      await page.keyboard.press('F5');
      await expect(toast(page, /^sun was not shown: VICE \(x64sc\) not found/)).toBeVisible();
      if (!existsSync(standIn)) return;
      await kr({ vicePath: standIn });
      await page.keyboard.press('F5');
      await expect(toast(page, 'VICE shows sun. A key in it ends it, and RUN shows it again')).toBeVisible({ timeout: 30_000 });
    });
  } finally { delete process.env.MIMIR_ULTIMATE_FTP_PORT; await Promise.all([disk.close(), fake.close()]); }
});

test('Convert picture from Paint: a picture of its own, a layer that is made again, the frames of a GIF, and what is not saved is asked about', async ({ page, app, workDir }) => {
  test.setTimeout(240_000);
  writeFileSync(join(workDir, 'bars.png'), PNG);
  writeFileSync(join(workDir, 'go.gif'), GIF);
  const conv = page.getByRole('dialog', { name: 'Convert a picture' }), ready = async (d = conv) => { await expect(d.getByRole('img', { name: 'The picture as a C64 shows it' })).toHaveAttribute('data-fresh', 'true', { timeout: 30_000 }); };
  await paintTab(page);
  await newPicture(page, 'Multicolour');
  await test.step('a picture of its own', async () => {
    await stubDialogs(app, { open: [join(workDir, 'bars.png')] });
    await bar(page).getByRole('button', { name: 'Convert…' }).click();
    await ready();
    await conv.getByRole('button', { name: 'New picture' }).click();
    await expect(conv).toHaveCount(0);
    await expect(title(page)).toHaveText('bars');
    const d = await savedAs(page, app, join(workDir, 'bars.mpnt'));
    expect([d.mode, [0, 1, 2, 3, 4, 5, 6, 7].map(i => atPixel(d, i * 40 + 20)).map(c => (c === NONE ? d.bg : c))]).toEqual(['mc', [0, 1, 2, 3, 4, 5, 6, 7]]);
    expect(d.layers[0].made?.name).toBe('bars.png');
  });
  await test.step('a layer over what is drawn, and made again from the same picture in its place', async () => {
    await newPicture(page, 'Multicolour');
    await page.keyboard.press('b');
    await stroke(page, [[20, 20], [60, 20]]);
    await stubDialogs(app, { open: [join(workDir, 'bars.png')] });
    await fromMenu(page, 'File', 'Convert pictures of this computer…');
    await ready();
    await conv.getByRole('button', { name: 'A layer', exact: true }).click();
    await expect(conv).toHaveCount(0);
    await expect(layers(page)).toHaveCount(2);
    await layers(page).first().click();
    await page.getByRole('region', { name: 'Layers', exact: true }).getByRole('button', { name: 'Convert again…' }).click();
    const again = page.getByRole('dialog', { name: 'Convert bars.png again' });
    await ready(again);
    await again.getByRole('button', { name: 'Make the layer again' }).click();
    await expect(again).toHaveCount(0);
    await expect(layers(page)).toHaveCount(2);
    const d = await savedAs(page, app, join(workDir, 'layered.mpnt'));
    expect([d.layers.length, d.layers[1].made?.name, inkAt(d, 300, 96, { layer: 1 })]).toEqual([2, 'bars.png', 7]);
  });
  await test.step('a GIF\'s pictures as frames, each as long as it is shown there; the picture that is not saved is asked about first', async () => {
    await page.keyboard.press('b');
    await stroke(page, [[20, 40], [60, 40]]);
    await stubDialogs(app, { open: [join(workDir, 'go.gif')] });
    await bar(page).getByRole('button', { name: 'Convert…' }).click();
    const many = page.getByRole('dialog', { name: 'Convert 3 pictures' });
    await ready(many);
    await many.getByRole('button', { name: '3 frames' }).click();
    const ask = dialog(page, 'Save the picture first?');
    await ask.getByRole('button', { name: 'Cancel' }).click({ timeout: 60_000 });
    await expect(many).toBeVisible();
    await many.getByRole('button', { name: '3 frames' }).click();
    await ask.getByRole('button', { name: 'Do not save' }).click({ timeout: 60_000 });
    await expect(many).toHaveCount(0);
    await expect(frameList(page)).toHaveCount(3);
    const d = await savedAs(page, app, join(workDir, 'go.mpnt')), white = (f: number): number => { for (let x = 0; x < 320; x += 2) if (atPixel(d, x, f) === 1) return x; return -1; };
    expect([d.frames.map(f => f.ticks), [0, 1, 2].map(white)]).toEqual([[5, 10, 15], [40, 120, 200]]);
  });
  await test.step('frames from files: the same pictures as frames after the one that is shown, in what is open', async () => {
    await newPicture(page, 'Hires');
    await stubDialogs(app, { open: [join(workDir, 'go.gif')] });
    await fromMenu(page, 'Frames', 'Frames from files…');
    await expect(frameList(page)).toHaveCount(4, { timeout: 30_000 });
    const d = await savedAs(page, app, join(workDir, 'frames.mpnt'));
    expect([d.mode, d.frames.length]).toEqual(['hires', 4]);
  });
});

test('Open in Paint: from Files, the library, the Graphics tab, the listing, the list of those opened last, and a drop', async ({ page, app, workDir, userData }) => {
  test.setTimeout(240_000);
  const at = join(workDir, 'pics');
  mkdirSync(at);
  writeFileSync(join(at, 'bars.kla'), KOALA);
  writeFileSync(join(at, 'mine.mpnt'), writePaint({ ...BARS, name: 'mine' }));
  writeFileSync(join(at, 'bars.png'), PNG);
  await waitForListing(page);
  const win = files(page), left = win.getByRole('listbox', { name: 'Left side files' }), row = (name: string) => left.getByRole('option', { name, exact: true });
  const open = async () => {
    await page.locator('.titlebar').getByRole('button', { name: 'Files', exact: true }).click();
    await win.getByRole('region', { name: 'Left side' }).getByRole('button', { name: 'Go to a path' }).click();
    const ask = win.getByRole('dialog', { name: 'Go to a folder' });
    await ask.getByRole('textbox').fill(at);
    await ask.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(row('mine.mpnt')).toBeVisible();
  };
  await test.step('Files: a Koala picture with the right button, one of Paint\'s own with a double click', async () => {
    await open();
    await row('bars.kla').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open in Paint' }).click();
    await expect(win).toHaveCount(0);
    await expect(title(page)).toHaveText('bars');
    await expect(bar(page)).toContainText('Koala');
    await open();
    await row('mine.mpnt').dblclick();
    await expect(win).toHaveCount(0);
    await expect(title(page)).toHaveText('mine');
  });
  await test.step('the library: what is added from Paint is opened from there again', async () => {
    await fromMenu(page, 'File', 'Add to library');
    await expect(toast(page, /^Added to the library: Bitmaps\\mine.*\.kla$/)).toBeVisible();
    expect(existsSync(join(userData, 'library', 'Bitmaps', 'mine.kla'))).toBe(true);
    await fromMenu(page, 'File', 'Add to library');
    await expect(toast(page, /^The library has it already: Bitmaps\\mine/)).toBeVisible();
    await newPicture(page, 'Hires');
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await page.locator('.lib-tab .lib-card').filter({ hasText: 'mine' }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open in Paint' }).click();
    await expect(page.locator('.pnt')).toBeVisible();
    await expect(title(page)).toHaveText('mine');
    await expect(bar(page)).toContainText('Koala');
  });
  await test.step('the Graphics tab: the sprites that are marked there, in the colours they have there', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).or(page.getByRole('tab', { name: 'Re-assembler', exact: true })).first().click();
    if (!await page.getByRole('tab', { name: 'Graphics' }).isVisible()) await page.keyboard.press('Control+j');
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics'), go = view.getByLabel('Go to address, label or range');
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await go.fill('$2000-$20ff');
    await go.press('Enter');
    await view.getByRole('button', { name: 'Open in Paint' }).click();
    await expect(page.locator('.pnt')).toBeVisible();
    await expect(bar(page)).toContainText('Sprites');
    const d = await savedAs(page, app, join(workDir, 'sprites.mpnt'));
    expect([d.mode, d.mat!.cols * d.mat!.rows]).toEqual(['sprites', 4]);
    expect(d.layers.some((l, i) => { for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (inkAt(d, x, y, { layer: i }) !== NONE) return true; return false; })).toBe(true);
  });
  await test.step('the listing: a block of graphics, by its menu', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).or(page.getByRole('tab', { name: 'Re-assembler', exact: true })).first().click();
    await headerRow(page, '2000').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open in Paint (a copy, to draw on)' }).click();
    await expect(page.locator('.pnt')).toBeVisible();
    await expect(bar(page)).toContainText('Sprites');
    await expect(page.locator('.pnt-file i')).toHaveCount(0);
  });
  await test.step('the pictures opened and saved last, in the menu File', async () => {
    await bar(page).getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Open recent' }).hover();
    await page.getByRole('menuitem', { name: 'sprites.mpnt' }).click();
    await expect(toast(page, 'Opened sprites.mpnt')).toBeVisible();
    await expect(title(page)).toHaveText('sprites');
  });
  await test.step('a drop on Paint: a Paint picture is opened, a PC picture is converted', async () => {
    const drop = async (file: string) => {
      await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'e2e-drop'; i.style.position = 'fixed'; i.style.top = '0'; document.body.append(i); });
      await page.locator('#e2e-drop').setInputFiles(join(at, file));
      await page.evaluate(() => {
        const input = document.getElementById('e2e-drop') as HTMLInputElement, data = new DataTransfer();
        data.items.add(input.files![0]);
        const to = document.querySelector('.pnt-stage')!;
        for (const type of ['dragenter', 'dragover', 'drop']) to.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
        input.remove();
      });
    };
    await drop('mine.mpnt');
    await expect(title(page)).toHaveText('mine');
    await drop('bars.png');
    const conv = page.getByRole('dialog', { name: 'Convert a picture' });
    await expect(conv.getByRole('img', { name: 'The picture as a C64 shows it' })).toHaveAttribute('data-fresh', 'true', { timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(conv).toHaveCount(0);
  });
  expect(paintFile(join(at, 'mine.mpnt')).name).toBe('mine');
  await expect(field(page)).toBeVisible();
});

test.describe('beside an Assembler project', () => {
  test.use({ start: 'none' });
  test('a picture among the project\'s files is opened in Paint, changed and saved where it was; one of this computer\'s is converted', async ({ page, app, workDir }) => {
    test.setTimeout(180_000);
    const form = await newProject(page, 'Assembler');
    await form.getByRole('textbox').first().fill('art');
    await stubDialogs(app, { open: [workDir] });
    await form.getByRole('button', { name: 'Change…' }).click();
    await form.getByRole('button', { name: 'Create' }).click();
    const tree = page.getByRole('tree', { name: 'Files' }), dir = join(workDir, 'art');
    await expect(tree.getByRole('treeitem', { name: 'main.asm' })).toBeVisible();
    writeFileSync(join(dir, 'bars.kla'), KOALA);
    writeFileSync(join(dir, 'photo.png'), PNG);
    await tree.getByRole('treeitem', { name: 'bars.kla' }).click({ button: 'right', timeout: 20_000 });
    await page.getByRole('menuitem', { name: 'Open in Paint' }).click();
    await expect(page.locator('.pnt')).toBeVisible();
    await expect(title(page)).toHaveText('bars');
    await page.keyboard.press('b');
    await setNumber(page.locator('.pnt-options'), 'Size', 4);
    await field(page).hover();
    await page.keyboard.press('Shift+2');
    await stroke(page, [[20, 100]]);
    await page.keyboard.press('Control+s');
    await expect(toast(page, /^Saved .*bars\.kla/)).toBeVisible();
    const now = readFileSync(join(dir, 'bars.kla'));
    expect([now.length, Buffer.compare(now, Buffer.from(KOALA)) !== 0]).toEqual([KOALA.length, true]);
    await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'photo.png' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Convert in Paint…' }).click();
    await expect(page.getByRole('dialog', { name: 'Convert a picture' })).toBeVisible();
  });
});
