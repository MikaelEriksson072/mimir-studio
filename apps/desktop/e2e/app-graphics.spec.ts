/* End-to-end tests of the Graphics and Memory tabs and of graphics in the listing and the inspector: characters,
 * sprites, bitmaps, screens, fonts and pictures. Moved out of app.spec.ts, each test as it was. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, fromFileMenu, goTo, headerRow, inViewBox, listing, openSection, statusBar, stubDialogs, toast, waitForListing } from './helpers';

test('the listing, Graphics and Memory open where the one before was in memory, unless a jump is newer', async ({ app, page }) => {
  // spec 14.6b, on fixtures/vsf/raster-demo.vsf: all the RAM from $0200 is loaded, so every tab has every address
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, /^Loaded raster-demo\.prg at \$0200/)).toBeVisible();
  // the snapshot's analysis is in (a new project starts the place over)
  await expect(statusBar(page)).toContainText(/1 file · 6\d KB/);
  const scroller = page.locator('.gfxv-scroll'), dump = page.getByLabel('Memory dump');
  // the address at the top of each tab
  const listTop = () => listing(page).evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.row')].filter(r => r.querySelector('.adr')?.textContent?.trim()).sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
    return parseInt(rows.find(r => parseFloat(r.style.top) >= el.scrollTop - 1)?.querySelector('.adr')?.textContent ?? '', 16);
  });
  const gfxTop = () => scroller.evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.gfxv-row')];
    return parseInt(rows.find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? '', 16);
  });
  const memTop = () => dump.evaluate(el => {
    const row = [...el.querySelectorAll<HTMLElement>('.mon-row')].find(r => parseFloat(r.style.top) <= el.scrollTop + 1 && parseFloat(r.style.top) + 20 > el.scrollTop + 1);
    return parseInt(/C:([0-9a-f]{4})/.exec(row?.textContent ?? '')?.[1] ?? '', 16);
  });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();

  await test.step('Graphics scrolled to $7d00: the listing opens with it at the top', async () => {
    await tab('Graphics');
    // 40 characters of 8 bytes at zoom 2: a row is 320 bytes and 16 pixels, so 1600 pixels down is $7d00
    await scroller.evaluate(el => { el.scrollTop = 1600; });
    await expect.poll(gfxTop).toBe(0x7d00);
    await tab('Listing');
    await expect.poll(async () => { const a = await listTop(); return a <= 0x7d00 && a > 0x7d00 - 0x40; }).toBe(true);
  });

  let at = 0;
  await test.step('the listing scrolled further: Memory opens with that row at the top, and Graphics after it', async () => {
    await listing(page).evaluate(el => { el.scrollTop += 2000; });
    await expect.poll(async () => { at = await listTop(); return at > 0x7d00; }).toBe(true);
    await tab('Memory');
    await expect.poll(async () => { const a = await memTop(); return a <= at && at < a + 16; }).toBe(true);
    // Memory scrolled on: Graphics opens there, and the listing too, as Graphics was not scrolled
    await dump.evaluate(el => { el.scrollTop += 4000; });
    await expect.poll(async () => { at = await memTop(); return at >= 0x8000; }).toBe(true);
    await tab('Graphics');
    await expect.poll(gfxTop).toBe(Math.floor(at / 320) * 320);
    await tab('Listing');
    await expect.poll(async () => { const a = await listTop(); return a <= at && a > at - 0x40; }).toBe(true);
  });

  await test.step('back from a tab not scrolled, the listing is exactly where it was', async () => {
    const before = await listing(page).evaluate(el => el.scrollTop);
    await tab('Memory');
    await tab('Listing');
    await expect.poll(() => listing(page).evaluate(el => el.scrollTop)).toBe(before);
  });

  await test.step('a jump is newer: a byte clicked in Memory is what the listing shows', async () => {
    await tab('Memory');
    await dump.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(memTop).toBe(0x0200);
    await dump.locator('[data-a="528"].mon-b').click();
    await expect(statusBar(page)).toContainText('$0210');
    await tab('Listing');
    await expect(listing(page).locator('.row.cur')).toBeInViewport();
  });
});

test('the Graphics tab keeps the address you scrolled to at the top when the view changes', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), scroller = view.locator('.gfxv-scroll');
  // the address of the gutter row at the top of the picture
  const top = () => scroller.evaluate(el => {
    const rows = [...el.querySelectorAll<HTMLElement>('.gfxv-row')];
    return rows.find(r => r.offsetTop <= el.scrollTop + 1 && r.offsetTop + r.offsetHeight > el.scrollTop + 1)?.dataset.addr ?? null;
  });
  const mode = (name: string) => view.getByRole('button', { name, exact: true }).click();

  // 40 characters of 8 bytes at zoom 2: a row is 320 bytes and 16 pixels, so 1600 pixels down is $7d00
  await scroller.evaluate(el => { el.scrollTop = 1600; });
  await expect.poll(top).toBe('7d00');
  await mode('Sprites');
  await expect.poll(async () => { const a = parseInt((await top()) ?? '-1', 16); return a <= 0x7d00 && a > 0x7d00 - 0x800; }).toBe(true);
  await mode('Bitmaps');
  await expect.poll(top).toBe('6000');
  await mode('Screens');
  await expect.poll(top).toBe('7c00');
  // back from them all, at the same row as before
  await mode('Characters');
  await expect.poll(top).toBe('7d00');
  await inViewBox(page, 'Graphics view', async () => { await view.getByLabel('Cells per row').selectOption('16'); });
  await expect.poll(top).toBe('7d00');
  // scrolling sets a new one: 16 characters a row are 128 bytes
  await scroller.evaluate(el => { el.scrollTop = 160; });
  await expect.poll(top).toBe('0500');
  await mode('Sprites');
  await mode('Characters');
  await expect.poll(top).toBe('0500');
});

test('Ctrl over a screen in Graphics shows it alone over the whole window: the wheel steps, a click selects it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  await view.getByRole('button', { name: 'Screens', exact: true }).click();
  await view.getByLabel('Go to address, label or range').fill('$0800');
  await view.getByLabel('Go to address, label or range').press('Enter');
  const box = (await view.locator('.gfxv-canvas').boundingBox())!, row = (await view.locator('.gfxv-row[data-addr="0800"]').boundingBox())!;
  const over = { x: box.x + 100, y: row.y + 60 };
  await page.mouse.move(over.x, over.y);
  await expect(view.locator('.gfxv-info')).toContainText('of the screen at $0800');
  const shown = page.locator('.gfx-focus'), screen = (a: string) => page.getByRole('figure', { name: `The screen at ${a}` });
  const zoom = () => page.evaluate(() => devicePixelRatio);
  const z = await zoom();

  await test.step('Ctrl down: the screen under the pointer over the whole window, 320:200', async () => {
    await page.keyboard.down('Control');
    await expect(screen('$0800')).toBeVisible();
    await expect(shown.locator('figcaption')).toContainText('$0800–$0be7 · $d018 = $2x in VIC bank 0');
    const s = await shown.locator('canvas').evaluate(c => ({ w: c.clientWidth, h: c.clientHeight, W: innerWidth, H: innerHeight }));
    expect(s.w / s.h).toBeCloseTo(1.6, 1);
    expect(s.w >= s.W - 30 || s.h >= s.H - 80).toBe(true);
  });

  await test.step('the wheel: the screen after it and back, not the window zoom; a click selects the one shown', async () => {
    await page.mouse.wheel(0, 100);
    await expect(screen('$0c00')).toBeVisible();
    await page.waitForTimeout(100);
    await page.mouse.wheel(0, 100);
    await expect(screen('$1000')).toBeVisible();
    await page.waitForTimeout(100);
    await page.mouse.wheel(0, -100);
    await expect(screen('$0c00')).toBeVisible();
    expect(await zoom()).toBe(z);
    await page.mouse.click(over.x, over.y);
    await expect(view.getByRole('status')).toContainText('$0c00–$0fe7 (1000 bytes)');
    // Esc closes it and leaves the selection
    await page.keyboard.press('Escape');
    await expect(shown).toHaveCount(0);
    await expect(view.getByRole('status')).toContainText('$0c00–$0fe7 (1000 bytes)');
    await page.keyboard.up('Control');
  });

  await test.step('Ctrl let go closes it; a key with Ctrl is the key\'s, and no screen comes while Ctrl is held', async () => {
    await page.keyboard.down('Control');
    await expect(screen('$0800')).toBeVisible();
    await page.keyboard.up('Control');
    await expect(shown).toHaveCount(0);
    await page.keyboard.down('Control');
    await page.keyboard.press('Shift');
    await page.mouse.move(over.x + 10, over.y + 10);
    await page.waitForTimeout(300);
    await expect(shown).toHaveCount(0);
    await page.keyboard.up('Control');
    // with Ctrl held as the pointer comes onto a screen, it comes at once
    await page.mouse.move(box.x - 30, over.y);
    await page.keyboard.down('Control');
    await page.mouse.move(over.x, over.y);
    await expect(screen('$0800')).toBeVisible();
    await page.keyboard.up('Control');
    await expect(shown).toHaveCount(0);
  });

  await test.step('other views have no such screen', async () => {
    await view.getByRole('button', { name: 'Characters', exact: true }).click();
    await page.mouse.move(over.x, over.y);
    await page.keyboard.down('Control');
    await page.waitForTimeout(300);
    await expect(shown).toHaveCount(0);
    await page.keyboard.up('Control');
  });
});

test('the Graphics tab shows memory as characters, sprites or bitmaps, and marks what it finds', async ({ page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status');
  const canvas = view.locator('.gfxv-canvas');

  await test.step('characters: go to $3000, take the whole 2 KB charset and mark it', async () => {
    await expect(view.getByRole('button', { name: 'Characters' })).toHaveAttribute('aria-pressed', 'true');
    // 40 characters a row (a screen's width) by default
    await inViewBox(page, 'Graphics view', () => expect(view.getByLabel('Cells per row')).toHaveValue('40'));
    await go('$3000');
    await expect(sel).toContainText('$3000–$3007 (8 bytes) · Charset charset_3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await expect(sel).toContainText('$3000–$37ff (2048 bytes)');
    // character 1536 is column 16 of a row: 24, 5 rows of 40 and 32 characters
    await expect(canvas.locator('.gfxv-selrect')).toHaveCount(7);
    await view.getByRole('button', { name: 'Mark as Charset' }).click();
    await expect(toast(page, '$3000–$37ff marked as Charset')).toBeVisible();
  });

  await test.step('characters per row: 16, 32, 40 or 64, or any count typed in after Other…', async () => {
    const picture = canvas.locator('canvas');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 2}px`);
    // (in the View box, open until the step's end)
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await view.getByLabel('Cells per row').selectOption('other');
    const count = view.getByLabel('Characters per row');
    await count.fill('48');
    await count.press('Enter');
    await expect(picture).toHaveCSS('width', `${48 * 8 * 2}px`);
    await count.press('ArrowDown');
    await expect(picture).toHaveCSS('width', `${47 * 8 * 2}px`);
    // a count outside 1-128 is not taken
    await count.fill('500');
    await count.press('Enter');
    await expect(count).toHaveClass(/bad/);
    await expect(picture).toHaveCSS('width', `${47 * 8 * 2}px`);
    await view.getByLabel('Cells per row').selectOption('16');
    await expect(count).toBeHidden();
    await expect(picture).toHaveCSS('width', `${16 * 8 * 2}px`);
    await view.getByLabel('Cells per row').selectOption('40');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Graphics view' })).toBeHidden();
  });

  await test.step('sprites: a click selects a sprite, Shift+click more; hovering names its sprite pointer', async () => {
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await go('$2000');
    const box = (await canvas.boundingBox())!;
    // 8 sprites per row at zoom 2: $2000 is row 16, column 0; $2040 column 1
    const at = (col: number, row: number) => ({ x: box.x + (col * 26 + 12) * 2, y: box.y + (row * 23 + 10) * 2 });
    await page.mouse.move(at(0, 16).x, at(0, 16).y);
    await expect(view.locator('.gfxv-info')).toContainText('sprite pointer $80 in VIC bank 0 · Sprites spr_2000');
    await page.mouse.click(at(0, 16).x, at(0, 16).y);
    await expect(sel).toContainText('$2000–$203f (64 bytes)');
    await page.keyboard.down('Shift');
    await page.mouse.click(at(1, 16).x, at(1, 16).y);
    await page.keyboard.up('Shift');
    await expect(sel).toContainText('$2000–$207f (128 bytes)');
    await view.getByRole('button', { name: 'Mark as Sprite data' }).click();
    await expect(toast(page, '$2000–$207f marked as Sprite data')).toBeVisible();
    // any count of sprites a row from 1 to 24
    const picture = canvas.locator('canvas');
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByLabel('Cells per row').locator('option')).toHaveCount(24);
      await view.getByLabel('Cells per row').selectOption('24');
      await expect(picture).toHaveCSS('width', `${24 * 26 * 2}px`);
      await view.getByLabel('Cells per row').selectOption('1');
      await expect(picture).toHaveCSS('width', `${26 * 2}px`);
      await view.getByLabel('Cells per row').selectOption('8');
    });
  });

  await test.step('bitmaps: 8 KB frames; Show in listing goes there, and the marks verify', async () => {
    await view.getByRole('button', { name: 'Bitmaps' }).click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await view.getByRole('button', { name: 'Show in listing' }).click();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(headerRow(page, '2000').locator('.hdr-user')).toBeVisible();
    await expect(headerRow(page, '2000')).toContainText('Sprite');
    await page.keyboard.press('F7');
    await expect(statusBar(page)).toContainText('✓ round-trip verified', { timeout: 90_000 });
  });
});

test('the Graphics tab draws bitmaps of fewer rows: a click selects those rows, Whole bitmap draws it whole again', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status'), canvas = view.locator('.gfxv-canvas'), lastRow = view.getByLabel('Last bitmap row');
  const whole = view.getByRole('button', { name: 'Whole bitmap (8000 bytes)' }), mode = view.getByRole('button', { name: 'Bitmaps' });
  /** a point of the picture (pixels at zoom 2), where it is now */
  const point = async (x: number, y: number) => { const b = (await canvas.boundingBox())!; return [b.x + x * 2, b.y + y * 2] as const; };

  await test.step('a whole bitmap: a click already selects all of it, so there is no Whole bitmap', async () => {
    await mode.click();
    // (the rows are in the View box)
    await inViewBox(page, 'Graphics view', () => expect(lastRow).toHaveValue('24'));
    await expect(mode).toContainText('320×200');
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await expect(whole).toBeHidden();
  });

  await test.step('10 rows: each 8 KB is drawn 80 pixels high, and a click selects its 3200 bytes', async () => {
    await inViewBox(page, 'Graphics view', async () => {
      await lastRow.fill('9');
      await lastRow.press('Enter');
    });
    await expect(view.locator('.view-now')).toContainText('3200 bytes each');
    await expect(view.locator('.view-now')).toContainText('10 rows');
    await expect(mode).toContainText('320×80');
    // 8 frames of 80 rows and a gap of 8, at zoom 2
    await expect(canvas).toHaveCSS('height', `${8 * 88 * 2}px`);
    // the whole bitmap selected before is more than is drawn: Whole bitmap draws it
    await expect(whole).toBeVisible();
    await go('$2000');
    await expect(sel).toContainText('$2000–$2c7f (3200 bytes)');
    await expect(canvas.locator('.gfxv-selrect')).toHaveCSS('height', `${80 * 2}px`);
    // the frame at $2000 is the second: 88 pixels down
    await page.mouse.click(...await point(10, 88 + 5));
    await expect(sel).toContainText('$2000–$2c7f (3200 bytes)');
    await page.keyboard.down('Shift');
    await page.mouse.click(...await point(10, 2 * 88 + 5));
    await page.keyboard.up('Shift');
    await expect(sel).toContainText('$2000–$4c7f (11392 bytes)');
    await expect(canvas.locator('.gfxv-selrect')).toHaveCount(2);
    await page.mouse.click(...await point(10, 88 + 5));
  });

  await test.step('hovering names the row and column; below the rows is no bitmap', async () => {
    await page.mouse.move(...await point(8 * 3 + 1, 88 + 8 * 9 + 5));
    await expect(view.locator('.gfxv-info')).toContainText(`$${(0x2000 + (9 * 40 + 3) * 8 + 5).toString(16)} = $`);
    await expect(view.locator('.gfxv-info')).toContainText('row 9, column 3 of the bitmap at $2000');
    await page.mouse.move(...await point(8 * 3 + 1, 88 + 80 + 4));
    await expect(view.locator('.gfxv-info')).not.toContainText('of the bitmap');
  });

  await test.step('saved as an image of those rows, and the height is kept with the other settings', async () => {
    await stubDialogs(app, { save: join(work, 'logo.png') });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: /\.png/ }).click();
    await expect(toast(page, `Saved ${join(work, 'logo.png')}`)).toBeVisible();
    const png = readFileSync(join(work, 'logo.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 80]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.gfx') ?? '{}').bitmapRows)).toBe(10);
  });

  await test.step('Whole bitmap selects all 8000 bytes and draws all 25 rows again, that bitmap at the top', async () => {
    await whole.click();
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await inViewBox(page, 'Graphics view', () => expect(lastRow).toHaveValue('24'));
    await expect(canvas.locator('.gfxv-selrect')).toHaveCSS('height', `${200 * 2}px`);
    await expect.poll(() => view.locator('.gfxv-scroll').evaluate(el => el.scrollTop)).toBe(208 * 2);
    await expect(whole).toBeHidden();
  });
});

test('a bitmap of fewer rows marked where the VIC shows a whole one is a block of those rows, the rest one of its own', async ({ page }) => {
  await waitForListing(page);
  // the showcase: a bitmap at $4000 the VIC shows ($d011, $d018), 8000 bytes
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, /^Showcase loaded/)).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('LoadSid("music/music_1800.sid")');
  await goTo(page, '$4000');
  await expect(headerRow(page, '4000')).toContainText('$4000-$5f3f (8000 bytes)');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  await view.getByRole('button', { name: 'Bitmaps' }).click();
  await inViewBox(page, 'Graphics view', async () => {
    await view.getByLabel('Last bitmap row').fill('9');
    await view.getByLabel('Last bitmap row').press('Enter');
  });
  await view.getByLabel('Go to address, label or range').fill('$4000');
  await view.getByLabel('Go to address, label or range').press('Enter');
  await expect(view.getByRole('status')).toContainText('$4000–$4c7f (3200 bytes)');
  await view.getByRole('button', { name: 'Mark as Bitmap' }).click();
  await expect(toast(page, '$4000–$4c7f marked as Bitmap')).toBeVisible();
  await view.getByRole('button', { name: 'Show in listing' }).click();
  await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
  // the marked rows, and after them the rest of what the VIC shows
  await expect(headerRow(page, '4000')).toContainText('$4000-$4c7f (3200 bytes)');
  await expect(headerRow(page, '4000').locator('.hdr-user')).toBeVisible();
  await expect(headerRow(page, '4c80')).toContainText('$4c80-$5f3f (4800 bytes)');
  // drawn 80 pixels high: 10 rows
  await expect(listing(page).locator('.gfx-strip.gfx-bitmap').first()).toHaveCSS('height', '80px');
});

test('a part in the middle of a bitmap: Rows and Columns draw it, a click selects it, Mark as marks a block per row', async ({ page }) => {
  await waitForListing(page);
  // the showcase: a bitmap at $4000 the VIC shows, 8000 bytes
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, /^Showcase loaded/)).toBeVisible();
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), sel = view.getByRole('status'), canvas = view.locator('.gfxv-canvas');
  const field = async (label: string, v: number) => { await view.getByLabel(label).fill(String(v)); await view.getByLabel(label).press('Enter'); };
  await view.getByRole('button', { name: 'Bitmaps' }).click();

  await test.step('rows 8-15 and columns 10-29: each 8 KB drawn 160 × 64 pixels', () => inViewBox(page, 'Graphics view', async () => {
    await field('First bitmap row', 8);
    await field('Last bitmap row', 15);
    await field('First bitmap column', 10);
    await field('Last bitmap column', 29);
    await expect(view.locator('.view-now')).toContainText('1280 bytes each');
    await expect(view.locator('.view-now')).toContainText('8 rows × 20 columns');
    // 8 frames of 64 rows and a gap of 8, 160 wide, at zoom 2
    await expect(canvas).toHaveCSS('height', `${8 * 72 * 2}px`);
    await expect(canvas).toHaveCSS('width', `${160 * 2}px`);
    // the arrow keys step a field; a first row past the last takes the last with it
    await view.getByLabel('Last bitmap row').press('ArrowUp');
    await expect(view.locator('.view-now')).toContainText('9 rows × 20 columns');
    await view.getByLabel('Last bitmap row').press('ArrowDown');
    await field('First bitmap row', 30);
    await expect(view.getByLabel('First bitmap row')).toHaveClass(/bad/);
    await field('First bitmap row', 8);
  }));

  await test.step('a click selects the part, from its first byte to its last; hovering names the row and column', async () => {
    await view.getByLabel('Go to address, label or range').fill('$4000');
    await view.getByLabel('Go to address, label or range').press('Enter');
    await expect(sel).toContainText('$4a50–$53af (2400 bytes)');
    // the frame at $4000 is the third: 2 × 72 pixels down; its top left is row 8, column 10
    const b = (await canvas.boundingBox())!;
    await page.mouse.move(b.x + 1, b.y + 2 * 72 * 2 + 1);
    await expect(view.locator('.gfxv-info')).toContainText('row 8, column 10 of the bitmap at $4000');
    await expect(view.getByRole('button', { name: 'Mark as Bitmap' })).toHaveAttribute('title', /8 stretches of 160 bytes/);
  });

  await test.step('Mark as Bitmap marks the bytes drawn, a block per row; one Ctrl+Z takes them all back', async () => {
    await view.getByRole('button', { name: 'Mark as Bitmap' }).click();
    await expect(toast(page, '8 stretches in $4a50–$53af marked as Bitmap')).toBeVisible();
    await view.getByRole('button', { name: 'Show in listing' }).click();
    await expect(headerRow(page, '4a50')).toContainText('$4a50-$4aef (160 bytes)');
    await expect(headerRow(page, '4a50').locator('.hdr-user')).toBeVisible();
    // the bytes between the rows keep their type, the next row is a block of its own
    await expect(headerRow(page, '4af0')).toContainText('$4af0-$4b8f (160 bytes)');
    await expect(headerRow(page, '4b90')).toContainText('$4b90-$4c2f (160 bytes)');
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await view.focus();
    await page.keyboard.press('Control+z');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$4000');
    await expect(headerRow(page, '4000')).toContainText('$4000-$5f3f (8000 bytes)');
  });
});

test('Bitmaps: Find looks for the colours in memory, the screen matrix and what goes to $d800, and the bitmap is drawn in them', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  // A picture as a paint program leaves it, its parts apart in a file of other bytes ($2000-$7fff): the bitmap at
  // $2000, the 1000 bytes that go to colour RAM at $4567 (with anything in their high nibbles, as saved from $d800) and
  // the screen matrix at $5123. Areas of a few cells have their own three colours, each cell shows some of them, and a
  // colour a cell does not show is left at 0
  let seed = 4711;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) & 255; };
  const bitmap = new Uint8Array(8000), screen = new Uint8Array(1000), color = new Uint8Array(1000);
  for (let i = 0; i < 1000; i++) {
    const area = (Math.floor(i / 40) >> 2) * 5 + ((i % 40) >> 3), use = rnd() & 7;
    const pairs = [0, ...(use & 1 ? [1] : []), ...(use & 2 ? [2] : []), ...(use & 4 ? [3] : [])];
    screen[i] = (use & 1 ? (1 + (area * 7) % 15) << 4 : 0) | (use & 2 ? 1 + (area * 3 + 5) % 15 : 0);
    color[i] = (use & 4 ? 1 + (area * 11 + 2) % 15 : 0) | (rnd() & 0xf0);
    for (let y = 0; y < 8; y++) { let b = 0; for (let k = 0; k < 4; k++) b = (b << 2) | pairs[y === 0 && k < pairs.length ? k : rnd() % pairs.length]; bitmap[i * 8 + y] = b; }
  }
  const body = Uint8Array.from({ length: 0x6000 }, rnd);
  body.set(bitmap, 0); body.set(color, 0x2567); body.set(screen, 0x3123);
  const file = join(work, 'picture.prg');
  writeFileSync(file, Buffer.concat([Buffer.from([0x00, 0x20]), body]));
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(statusBar(page)).toContainText('24 KB');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics'), box = page.getByRole('dialog', { name: 'Graphics view' });
  const colorAt = view.getByLabel('Colour RAM in memory'), screenAt = view.getByLabel('Screen matrix in memory'), note = view.locator('.gfxv-cmem-note');
  await view.getByRole('button', { name: 'Bitmaps' }).click();
  await view.getByLabel('Go to address, label or range').fill('$2000');
  await view.getByLabel('Go to address, label or range').press('Enter');
  await expect(view.getByRole('status')).toContainText('$2000–$3f3f (8000 bytes)');
  // where the bitmap at $2000 is in the view: its frame, as the Go to selected it, in the canvas's own pixels
  const cell = await view.locator('.gfxv-canvas').evaluate(b => {
    const st = b.querySelector<HTMLElement>('.gfxv-selrect')!.style, cv = b.querySelector('canvas')!, zoom = parseFloat(cv.style.width) / cv.width;
    return { x: parseFloat(st.left) / zoom, y: parseFloat(st.top) / zoom, w: parseFloat(st.width) / zoom, h: parseFloat(st.height) / zoom };
  });
  expect([cell.w, cell.h]).toEqual([320, 200]);
  /** the bitmap as drawn: its part of the canvas. (The canvas has the rows on screen and some above and below them,
   *  drawn ahead; which ones depends on where the view was and how high when they were last picked, and that is
   *  another on a busy computer: the whole canvas was then another picture, with the same bitmap in it) */
  const drawn = () => view.locator('.gfxv-canvas canvas').evaluate((c, at) => {
    const all = c as HTMLCanvasElement, zoom = parseFloat(all.style.width) / all.width, part = document.createElement('canvas');
    part.width = at.w; part.height = at.h;
    part.getContext('2d')!.drawImage(all, -at.x, -(at.y - Math.round(parseFloat(all.style.top) / zoom)));
    return part.toDataURL();
  }, cell);
  await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
  // (the picture once it is drawn in multicolour, not the hires one the box was ticked over)
  const hires = await drawn();
  await view.getByLabel('Multicolor').check();
  await expect.poll(drawn).not.toBe(hires);
  const flat = await drawn();

  await test.step('nothing is taken from memory until Find: the fields are empty and the arrows wait for it', async () => {
    await expect(colorAt).toHaveValue('');
    await expect(screenAt).toHaveValue('');
    await expect(box.getByRole('button', { name: 'Next Colour RAM found' })).toBeDisabled();
    await expect(note).toHaveCount(0);
  });

  let found = '';
  await test.step('Find takes the likeliest of each: both found by their bytes, at the byte they start at', async () => {
    await box.getByRole('button', { name: 'Find the colours in memory' }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect(screenAt).toHaveValue('$5123');
    await expect(note).toContainText(/Colour RAM · 1 of \d+: found by its bytes, fit \d\d+ %/);
    await expect(note).toContainText(/Screen · 1 of \d+: found by its bytes, fit \d\d+ %/);
    await expect.poll(drawn).not.toBe(flat);
    found = await drawn();
    await page.screenshot({ path: join(repoDir, 'apps/desktop/test-results/gfx-colour-find.png') });
  });

  await test.step('an address typed, stepped with the arrow keys, and the places found stepped through', async () => {
    await screenAt.fill('$5124');
    await screenAt.press('Enter');
    await expect(note).toContainText(/Screen · \d+ found for the bitmap at \$2000/);
    await expect.poll(drawn).not.toBe(found);
    await screenAt.press('ArrowDown');
    await expect(screenAt).toHaveValue('$5123');
    await expect.poll(drawn).toBe(found);
    // a row of 40 with Shift
    await colorAt.press('Shift+ArrowUp');
    await expect(colorAt).toHaveValue('$458f');
    await colorAt.press('Shift+ArrowDown');
    await expect(colorAt).toHaveValue('$4567');
    // what is not an address is not taken
    await colorAt.fill('nowhere');
    await colorAt.press('Enter');
    await expect(colorAt).toHaveClass(/bad/);
    await colorAt.fill('$4567');
    await colorAt.press('Enter');
    // the last place found for the screen is the paint programs' right after the bitmap, whose bytes do not fit
    await box.getByRole('button', { name: 'Previous Screen found' }).click();
    await expect(screenAt).toHaveValue('$3f40');
    await expect(note).toContainText(/Screen · (\d+) of \1: right after the bitmap, where Koala Painter's files have it, fit 0 %, too little to say so/);
    await box.getByRole('button', { name: 'Next Screen found' }).click();
    await expect(screenAt).toHaveValue('$5123');
    await expect.poll(drawn).toBe(found);
  });

  await test.step('none taken draws the view\'s colours again; hires has no colour RAM', async () => {
    await box.getByRole('button', { name: 'No Colour RAM from memory' }).click();
    await box.getByRole('button', { name: 'No Screen from memory' }).click();
    await expect(colorAt).toHaveValue('');
    await expect.poll(drawn).toBe(flat);
    await view.getByLabel('Multicolor').uncheck();
    await expect(colorAt).toHaveCount(0);
    await expect(screenAt).toBeVisible();
    await view.getByLabel('Multicolor').check();
    await box.getByRole('button', { name: 'Find the colours in memory' }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect.poll(drawn).toBe(found);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('Save… writes the Koala Painter picture with them, Add to library takes them', async () => {
    await stubDialogs(app, { save: join(work, 'found.kla') });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: 'Koala Painter picture, multicolour, its colours from memory (.kla)' }).click();
    await expect(toast(page, `Saved ${join(work, 'found.kla')}`)).toBeVisible();
    const kla = readFileSync(join(work, 'found.kla'));
    expect(kla.length).toBe(10003);
    expect([...kla.subarray(2, 8002)]).toEqual([...bitmap]);
    expect([...kla.subarray(8002, 9002)]).toEqual([...screen]);
    // colour RAM's four bits: what was above them in the file is not colour
    expect([...kla.subarray(9002, 10002)]).toEqual([...color].map(v => v & 15));
    await view.getByRole('button', { name: 'Add to library' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add to library' });
    await expect(dialog.getByLabel('Screen matrix at')).toHaveValue('$5123');
    await expect(dialog.locator('.lib-add-found')).toHaveText('As the Graphics tab draws it, with its colours from memory: the screen at $5123, colour RAM at $4567.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('Show in the listing goes to the bytes; the fields are as they were when the tab is opened again', async () => {
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await box.getByRole('button', { name: 'Show the Colour RAM in the listing' }).click();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('$4567');
    await page.getByRole('tab', { name: 'Graphics' }).click();
    await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await expect(colorAt).toHaveValue('$4567');
    await expect(screenAt).toHaveValue('$5123');
    await page.keyboard.press('Escape');
  });
});

test('Unmark in the Graphics tab makes the graphics in the selection data, in every view', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status'), unmark = view.getByRole('button', { name: 'Unmark', exact: true });
  const mode = (name: string) => view.getByRole('button', { name, exact: true });
  /** Ctrl+Z with the picture focused (not the Go field, which would undo its own text) */
  const undo = async () => { await view.focus(); await page.keyboard.press('Control+z'); };

  await test.step('characters: the whole charset becomes data, and Ctrl+Z takes it back', async () => {
    await mode('Characters').click();
    // the sprite at $2000, the fill after it, the charset at $3000 (2 KB)
    await go('$2040');
    await expect(sel).toContainText('· Fill');
    await expect(unmark).toBeDisabled();
    await expect(unmark).toHaveAttribute('title', /^Nothing in the selection is marked as graphics/);
    await go('$3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await expect(unmark).toBeEnabled();
    await expect(unmark).toHaveAttribute('title', /Charset charset_3000 \(\$3000–\$37ff\)/);
    await unmark.click();
    await expect(toast(page, '$3000–$37ff is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Data ($3000–$37ff)');
    await expect(unmark).toBeDisabled();
    await undo();
    await expect(sel).toContainText('· Charset charset_3000 ($3000–$37ff)');
  });

  await test.step('sprites: the sprite selected', async () => {
    await mode('Sprites').click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$203f (64 bytes) · Sprites spr_2000');
    await unmark.click();
    await expect(toast(page, '$2000–$203f is data now (was Sprite data)')).toBeVisible();
    await expect(sel).toContainText('· Data ($2000–$203f)');
    await undo();
    await expect(sel).toContainText('· Sprites spr_2000');
  });

  await test.step('bitmaps: the sprite and the charset in the 8000 bytes, the fill between them stays', async () => {
    await mode('Bitmaps').click();
    await go('$2000');
    await expect(sel).toContainText('$2000–$3f3f (8000 bytes)');
    await unmark.click();
    await expect(toast(page, '2 stretches of graphics in $2000–$3f3f are data now (were Sprite data, Charset)')).toBeVisible();
    await expect(unmark).toBeDisabled();
    await mode('Characters').click();
    for (const [at, block] of [['$2000', 'Data ($2000–$203f)'], ['$2040', 'Fill ($2040–$2fff)'], ['$3000', 'Data ($3000–$37ff)']]) {
      await go(at);
      await expect(sel).toContainText(`· ${block}`);
    }
    await undo();
    await expect(sel).toContainText('· Charset charset_3000');
  });

  await test.step('screens: the screen cuts the charset, whose rest stays a charset', async () => {
    await mode('Screens').click();
    await go('$3000');
    await expect(sel).toContainText('$3000–$33e7 (1000 bytes) · Charset charset_3000');
    await unmark.click();
    await expect(toast(page, '$3000–$33e7 is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('· Data ($3000–$33e7)');
    await go('$33e8');
    await expect(sel).toContainText('· Charset charset_33e8 ($33e8–$37ff)');
    await undo();
  });

  await test.step('a font per row: the font of the row clicked', async () => {
    await mode('Font per row').click();
    await inViewBox(page, 'Graphics view', async () => {
      const first = view.getByLabel('Font of the first row');
      await first.fill('$3000');
      await first.press('Enter');
    });
    const picture = view.locator('.gfxv-canvas');
    const b = (await picture.boundingBox())!;
    await page.mouse.click(b.x + 100, b.y + 4);
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Charset charset_3000');
    await unmark.click();
    await expect(toast(page, '$3000–$37ff is data now (was Charset)')).toBeVisible();
    await expect(sel).toContainText('· Data ($3000–$37ff)');
  });
});

test('the Memory tab shows the program as the VICE monitor does: m, i and ii', async ({ app, page }) => {
  await waitForListing(page);
  const dump = page.getByLabel('Memory dump');
  const row = (a: string) => dump.locator('.mon-row', { has: page.locator('.mon-adr', { hasText: new RegExp(`C:${a}`) }) });
  const info = page.locator('.monv .gfxv-info');
  const bar = page.locator('.monv .gfxv-sel[role="status"]');
  const command = async (c: string) => { await page.getByLabel('Monitor command').fill(c); await page.getByLabel('Monitor command').press('Enter'); };

  await test.step('m: a row is the address, 16 bytes in groups of four and the same bytes as text', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    expect(await row('0801').textContent()).toBe('>C:0801  0b 08 0a 00  9e 32 30 36  34 00 00 00  00 00 00 20   .....2064...... ');
    // further down, past what the window shows
    await dump.evaluate(el => { el.scrollTop = 200; });
    await expect(row('0941')).toContainText('MIMIR ST');
    await dump.evaluate(el => { el.scrollTop = 0; });
  });

  await test.step('a click puts the cursor on a byte, the arrow keys move it, Shift selects', async () => {
    await row('0801').locator('[data-a="2064"].mon-b').click();
    await expect(info).toContainText('$0810 = $20 · 32 · %00100000');
    await expect(statusBar(page)).toContainText('$0810');
    await page.keyboard.press('ArrowRight');
    await expect(info).toContainText('$0811 = $44');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(bar).toContainText('$0811–$0821 (17 bytes)');
    await page.keyboard.press('Escape');
    await expect(bar).not.toContainText('$0811–');
  });

  await test.step('a VICE command selects a range, and Copy writes the rows as VICE does', async () => {
    await command('m 0985 09a4');
    await expect(bar).toContainText('$0985–$09a4 (32 bytes) · Text txt_0985');
    await page.getByRole('button', { name: 'Copy selection' }).click();
    await expect(toast(page, 'Copied to clipboard')).toBeVisible();
    // (the Windows clipboard has \r\n line ends)
    const copied = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
    expect(copied.split('\n')).toEqual([
      '>C:0985  08 05 0c 0c  0f 20 06 12  0f 0d 20 14  08 05 20 0d   ..... .... ... .',
      expect.stringMatching(/^>C:0995 {2}([0-9a-f]{2} ){3}[0-9a-f]{2} {2}/),
    ]);
  });

  await test.step('ii and i are laid out as m: the hex, then the text as screen codes or PETSCII, as many a row as picked', async () => {
    await command('ii 0985');
    await expect(page.getByRole('button', { name: 'Screen codes (ii)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(row('0985')).toHaveText('*C:0985  08 05 0c 0c  0f 20 06 12  0f 0d 20 14  08 05 20 0d   HELLO FROM THE M');
    await inViewBox(page, 'Memory view', async () => {
      await page.getByText('Lower case', { exact: true }).click();
      await expect(row('0985')).toHaveText(/ {3}hello from the m$/);
      await page.getByText('Lower case', { exact: true }).click();
      // 64 a row, in every mode
      await page.locator('.monv').getByLabel('Bytes per row').selectOption('64');
    });
    await expect(row('0985')).toContainText('HELLO FROM THE MIMIR STUDIO DEMO');
    await expect(row('0985').locator('.mon-b')).toHaveCount(64);
    await command('i 0801');
    await expect(row('0801')).toHaveText(/^>C:0801 {2}0b 08 0a 00 {2}9e 32 30 36 .* {3}\.{5}2064/);
    await expect(row('0841')).toBeVisible();
    await inViewBox(page, 'Memory view', async () => { await page.locator('.monv').getByLabel('Bytes per row').selectOption('16'); });
    await expect(row('0811')).toBeVisible();
    await command('m nowhere');
    await expect(page.locator('.monv [role="alert"]')).toContainText('neither a hex address nor a label');
  });

  await test.step('Enter marks a selection as the text the dump shows, named by its first word', async () => {
    await command('ii 0985 0995');
    await expect(page.getByRole('button', { name: /Mark as Text \(screen codes\)/ })).toHaveClass(/primary/);
    await dump.focus();
    await page.keyboard.press('Enter');
    await expect(toast(page, '$0985–$0995 marked as Text (screen codes), named hello')).toBeVisible();
    await expect(bar).toContainText('Text hello ($0985–$0995)');
    await page.keyboard.press('Control+z');
    await expect(bar).toContainText('Text txt_0985');
  });

  await test.step('a selection is marked from here, and a double-click shows the byte in the listing', async () => {
    await command('m 3000 3007');
    await page.getByRole('button', { name: 'Mark as Bytes' }).click();
    await expect(toast(page, '$3000–$3007 marked as Bytes')).toBeVisible();
    await page.keyboard.press('Control+z');
    // m 0810 starts the rows at $0810, as in VICE
    await command('m 0810');
    await expect(row('0810')).toHaveText(/^>C:0810 {2}20 44 e5 20/);
    await row('0810').locator('[data-a="2064"].mon-b').dblclick();
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(statusBar(page)).toContainText('$0810');
  });
});

test('the Graphics tab saves its selection: bytes, with a load address, a Koala picture, a PNG image and .byte source', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number, n: number) => demo.subarray(2 + a - 0x0801, 2 + a - 0x0801 + n);
  /** Save… → `item`, the save dialog answering `file`; returns what was written */
  const saveAs = async (item: string | RegExp, file: string) => {
    await stubDialogs(app, { save: join(work, file) });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: item }).click();
    await expect(toast(page, `Saved ${join(work, file)}`)).toBeVisible();
    return readFileSync(join(work, file));
  };

  await test.step('the whole charset: the menu, raw bytes, .64c and .byte source', async () => {
    await go('$3000');
    await view.getByRole('button', { name: 'Whole charset (2 KB)' }).click();
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'Charset with its load address (.64c)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await page.keyboard.press('Escape');
    expect((await dialogOptions(app)).length).toBe(0);
    expect(await saveAs('Raw bytes (.bin)', 'font.bin')).toEqual(at(0x3000, 2048));
    expect((await dialogOptions(app)).pop()).toMatchObject({ title: 'Save graphics', defaultPath: expect.stringMatching(/charset_3000\.bin$/) });
    const c64 = await saveAs(/\.64c/, 'font.64c');
    expect([c64[0], c64[1]]).toEqual([0x00, 0x30]);
    expect(c64.subarray(2)).toEqual(at(0x3000, 2048));
    const asm = (await saveAs(/\.asm/, 'font.asm')).toString('utf8');
    expect(asm).toMatch(/^\/\/ charset_3000: \$3000-\$37ff, 2048 bytes \(256 characters\), saved by Mimir Studio/);
    expect(asm).toMatch(/charset_3000:\n {8}\/\/ char 0 at \$3000\n {8}\.byte %[01]{8}\n/);
  });

  await test.step('a sprite as an image', async () => {
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await go('$2000');
    const png = await saveAs(/\.png/, 'ball.png');
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR: 24 x 21
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([24, 21]);
  });

  await test.step('a bitmap as a Koala Painter picture with the colours shown', async () => {
    await view.getByRole('button', { name: 'Bitmaps' }).click();
    await inViewBox(page, 'Graphics view', () => view.getByLabel('Multicolor').check());
    await go('$2000');
    const kla = await saveAs(/Koala Painter/, 'pic.kla');
    expect(kla.length).toBe(10003);
    expect([kla[0], kla[1]]).toEqual([0x00, 0x60]);
    // the demo ends at $37ff: the rest of the 8000 bytes is memory that is not loaded (zeros)
    expect(kla.subarray(2, 2 + 0x1800)).toEqual(at(0x2000, 0x1800));
    expect(kla.subarray(2 + 0x1800, 2 + 8000).every(b => b === 0)).toBe(true);
    // the tab's colours: MC1 light grey (15) and MC2 grey (12) in the screen matrix, white (1) in colour RAM, black
    expect([kla[8002], kla[9002], kla[10002]]).toEqual([0xfc, 0x01, 0x00]);
  });
});

test('the Graphics tab finds screens: drawn with a charset, the grid starting where it goes to, and saved like the other graphics', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const go = async (to: string) => { await view.getByLabel('Go to address, label or range').fill(to); await view.getByLabel('Go to address, label or range').press('Enter'); };
  const sel = view.getByRole('status');
  const charset = view.getByLabel('Draw screens with');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number, n: number) => demo.subarray(2 + a - 0x0801, 2 + a - 0x0801 + n);
  const saveAs = async (item: string | RegExp, file: string) => {
    await stubDialogs(app, { save: join(work, file) });
    await view.getByRole('button', { name: 'Save…' }).click();
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: item }).click();
    await expect(toast(page, `Saved ${join(work, file)}`)).toBeVisible();
    return readFileSync(join(work, file));
  };

  await test.step('Screens: a screen per 1 KB, drawn with the C64 ROM, the built-in letters or a charset in memory', async () => {
    await view.getByRole('button', { name: 'Screens', exact: true }).click();
    await expect(view.getByRole('button', { name: 'Screens', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(view.getByLabel('Memory as screens')).toBeVisible();
    await inViewBox(page, 'Graphics view', async () => {
      await expect(charset.locator('option')).toContainText(['C64 ROM, upper case', 'C64 ROM, lower case', 'Built-in letters and digits', '$3000 charset_3000', '$0000']);
      await charset.selectOption({ label: 'Built-in letters and digits' });
      await expect(charset).toHaveValue('builtin');
      await charset.selectOption('$3000');
      await expect(charset).toHaveValue('$3000');
    });
  });

  await test.step('going to the text at $0985 moves the grid so that a screen starts there; hovering names the row and column', async () => {
    await go('txt_0985');
    await expect(sel).toContainText('$0985–$0d6c (1000 bytes) · Text txt_0985');
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByText('Offset')).toBeVisible();
      await expect(view.locator('.gfxv-field .mono')).toHaveText(String(0x0985 % 0x400));
    });
    const r = (await view.locator('.gfxv-selrect').first().boundingBox())!;
    // zoom 2: the third code of the first row
    await page.mouse.move(r.x + 2 * 8 * 2 + 4, r.y + 4);
    await expect(view.locator('.gfxv-info')).toContainText(`$0987 = $${at(0x0987, 1)[0].toString(16).padStart(2, '0')} · row 0, column 2 of the screen at $0985 · Text txt_0985`);
    await go('$0400');
    await page.mouse.move(r.x + 4, r.y + 4);
    await expect(view.locator('.gfxv-info')).toContainText('of the screen at $0400 ($d018 = $1x in VIC bank 0)');
  });

  await test.step('saved as bytes, with its load address, as an image and as .byte rows of 40', async () => {
    await go('txt_0985');
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'With its load address (.prg)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await page.keyboard.press('Escape');
    expect(await saveAs('Raw bytes (.bin)', 'screen.bin')).toEqual(at(0x0985, 1000));
    expect((await dialogOptions(app)).pop()).toMatchObject({ defaultPath: expect.stringMatching(/txt_0985\.bin$/) });
    const prg = await saveAs(/\.prg/, 'screen.prg');
    expect([prg[0], prg[1], prg.length]).toEqual([0x85, 0x09, 1002]);
    const png = await saveAs(/\.png/, 'screen.png');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 200]);
    const asm = (await saveAs(/\.asm/, 'screen.asm')).toString('utf8');
    expect(asm).toMatch(/^\/\/ txt_0985: \$0985-\$0d6c, 1000 bytes \(1 screen\), saved by Mimir Studio/);
    expect(asm.split('\n').filter(l => l.includes('.byte'))).toHaveLength(25);
    await view.getByRole('button', { name: 'With the sprite pointers (1 KB)' }).click();
    await expect(sel).toContainText('$0985–$0d84 (1024 bytes)');
    await expect(view.getByRole('button', { name: 'Mark as Screen matrix' })).toBeVisible();
  });
});

test('the Graphics tab draws a font per row: the same 40 screen codes, each character row with the next font', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  await page.getByRole('tab', { name: 'Graphics' }).click();
  const view = page.getByLabel('Memory as graphics');
  const sel = view.getByRole('status');
  const picture = view.getByLabel('A font per row');
  const demo = readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'));
  const at = (a: number) => demo[2 + a - 0x0801];
  const field = async (label: string, to: string) => { await view.getByLabel(label).fill(to); await view.getByLabel(label).press('Enter'); };

  await test.step('the codes come from the first row of the screen (0-39 when it is not loaded), the fonts 2 KB apart', async () => {
    await view.getByRole('button', { name: 'Font per row' }).click();
    await expect(picture).toBeVisible();
    await inViewBox(page, 'Graphics view', async () => {
      await expect(view.getByText('not loaded: 0–39')).toBeVisible();
      // the codes are picked from the blocks the analysis knows (or typed)
      const pick = view.getByLabel('Screen codes from a block');
      await expect(pick).toHaveValue(String(0x0400));
      await expect(pick.locator('optgroup').first()).toHaveAttribute('label', 'Text');
      await expect(pick.locator('optgroup').last()).toHaveAttribute('label', 'Code');
      await pick.selectOption({ label: '$0985 txt_0985 · 48 bytes' });
      await expect(view.getByLabel('First row of the screen')).toHaveValue('$0985');
      // the arrows and the mouse wheel step through the list: $0400, then the texts $0949, $0960, $0985, then the data …
      const codesAt = view.getByLabel('First row of the screen');
      for (const a of ['$0960', '$0949', '$0400']) { await view.getByRole('button', { name: 'Previous block' }).click(); await expect(codesAt).toHaveValue(a); }
      await expect(view.getByRole('button', { name: 'Previous block' })).toBeDisabled();
      await view.getByRole('button', { name: 'Next block' }).click();
      await expect(codesAt).toHaveValue('$0949');
      const p = (await pick.boundingBox())!;
      await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
      await page.mouse.wheel(0, 100);
      await expect(codesAt).toHaveValue('$0960');
      await page.waitForTimeout(100);
      await page.mouse.wheel(0, -100);
      await expect(codesAt).toHaveValue('$0949');
      await field('First row of the screen', '$0990');
      await expect(pick).toHaveValue('');
      await field('First row of the screen', 'txt_0985');
      await expect(pick).toHaveValue(String(0x0985));
      await view.getByRole('button', { name: 'Next block' }).click();
      await expect(codesAt).toHaveValue('$092d');
      await field('First row of the screen', 'txt_0985');
      await expect(view.getByText('not loaded: 0–39')).toHaveCount(0);
      await field('Font of the first row', '$3000');
      // 25 rows asked for, 22 fit before $ffff: $9000, $9800, $d000 and $d800 are passed over
      await expect(picture).toHaveAttribute('height', String(22 * 8));
      await expect(view.getByText('skipped $9000, $9800, $d000, $d800')).toBeVisible();
      await view.getByLabel('Rows').selectOption('4');
      await expect(picture).toHaveAttribute('height', String(4 * 8));
      await expect(view.locator('.gfxv-row span')).toHaveText(['$3000', '$3800', '$4000', '$4800']);
    });
  });

  await test.step('hovering names the character and its font; a click selects the row font', async () => {
    // the picture moves when the selection bar grows: where it is now, at zoom 2
    const point = async (x: number, y: number) => { const b = (await picture.boundingBox())!; return [b.x + x * 2, b.y + y * 2] as const; };
    // column 0, the second line of row 0 is 'H' (screen code 8) of the font at $3000
    await page.mouse.move(...await point(2, 1.5));
    await expect(view.locator('.gfxv-info')).toContainText(`$3041 = $${at(0x3041).toString(16).padStart(2, '0')} · row 0, column 0: char $08 of the font at $3000 · Charset charset_3000`);
    await page.mouse.click(...await point(50, 8 + 2));
    await expect(sel).toContainText('$3800–$3fff (2048 bytes) · not loaded');
    await page.mouse.click(...await point(50, 2));
    await expect(sel).toContainText('$3000–$37ff (2048 bytes) · Charset charset_3000');
    await view.getByRole('button', { name: 'All 4 rows' }).click();
    await expect(sel).toContainText('$3000–$4fff (8192 bytes)');
  });

  await test.step('saved as the fonts or as the picture', async () => {
    const b = (await picture.boundingBox())!;
    await page.mouse.click(b.x + 100, b.y + 4);
    await expect(sel).toContainText('$3000–$37ff (2048 bytes)');
    await view.getByRole('button', { name: 'Save…' }).click();
    await expect(view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem')).toHaveText([
      'Raw bytes (.bin)', 'With its load address (.prg)', 'Image as shown here (.png)', 'Kick Assembler source, .byte rows (.asm)',
    ]);
    await stubDialogs(app, { save: join(work, 'row.png') });
    await view.getByRole('menu', { name: 'Save the selection as' }).getByRole('menuitem', { name: /\.png/ }).click();
    await expect(toast(page, `Saved ${join(work, 'row.png')}`)).toBeVisible();
    const png = readFileSync(join(work, 'row.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 8]);
    expect((await dialogOptions(app)).pop()).toMatchObject({ defaultPath: expect.stringMatching(/charset_3000\.png$/) });
  });

  await test.step('rows pass over memory where no font can be (the VIC sees the character ROM at $1000-$1fff), unless told not to', async () => {
    await inViewBox(page, 'Graphics view', async () => {
      const field = view.getByLabel('Font of the first row');
      await field.fill('$0800'); await field.press('Enter');
      await expect(view.locator('.gfxv-row span')).toHaveText(['$0800', '$2000', '$2800', '$3000']);
      await expect(view.getByText('skipped $1000, $1800')).toBeVisible();
      await view.getByLabel('Skip where no font can be').uncheck();
      await expect(view.locator('.gfxv-row span')).toHaveText(['$0800', '$1000', '$1800', '$2000']);
      await expect(view.getByText(/^skipped/)).toHaveCount(0);
      await view.getByLabel('Skip where no font can be').check();
      await field.fill('$1000'); await field.press('Enter');
      // a first font where none can be: the picture starts at the next one
      await expect(view.locator('.gfxv-row span').first()).toHaveText('$2000');
    });
  });
});

test('a click on a sprite in the inspector\'s Sprite preview shows it enlarged, with its bytes; the keys step to another', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('sprite preview');
  const zoom = insp.locator('.sprite-zoom');
  const grid = zoom.locator('.sz-grid');
  const previewAs = (name: string) => insp.getByRole('group', { name: 'Preview as' }).getByRole('button', { name, exact: true });
  /** clicks the sprite at a column and row of the preview (`cols` a row, each 26 × 23 pixels), where the canvas is now */
  const pick = async (col: number, row: number, cols: number) => {
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!, w = b.width / cols, h = w * 23 / 26;
    await page.mouse.click(Math.round(b.x + (col + 0.5) * w), Math.round(b.y + (row + 0.5) * h));
  };
  const cells = () => grid.locator('i').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.c).join(''));
  const rows = zoom.locator('.sz-bytes > div');
  // the demo's ball at $2000 (spr_2000): 3 where a pixel is set
  const BALL = ['.........######.........', '......############......', '....################....', '...##################...',
    '..########..##########..', '..#######....#########..', '.########....##########.', '.#########..###########.',
    '.######################.', '########################', '########################', '########################',
    '.######################.', '.######################.', '.######################.', '..####################..',
    '..####################..', '...##################...', '....################....', '......############......',
    '.........######.........'].map(r => r.replace(/#/g, '3').replace(/\./g, '0')).join('');

  await test.step('the sprite at $2000: its preview says what a click does, and nothing is enlarged yet', async () => {
    await goTo(page, '$2000');
    await expect(canvas).toBeVisible();
    await expect(insp).toContainText('Click a sprite to see it enlarged.');
    await expect(zoom).toHaveCount(0);
  });

  await test.step('a click shows sprite $80 (its pointer), 24 × 21 pixels, its 21 rows of 3 bytes and the 64th, not drawn', async () => {
    await pick(0, 0, 1);
    await expect(zoom).toBeVisible();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await expect(zoom.locator('.cz-name')).toHaveAttribute('title', 'Its sprite pointer: $80 in VIC bank 0');
    await expect(zoom.locator('.cz-head')).toContainText('$2000–$203f');
    await expect(grid).toHaveAttribute('aria-label', 'Sprite $80, 24 by 21 pixels');
    expect(await cells()).toBe(BALL);
    const b = await rows.allTextContents();
    expect(b).toHaveLength(22);
    expect(b[0]).toBe('2000 00 7e 00 00000000 01111110 00000000');
    expect(b[4]).toBe('200c 3f cf fc 00111111 11001111 11111100');
    expect(b[9]).toBe('201b ff ff ff 11111111 11111111 11111111');
    expect(b[21]).toBe('203f 00 not drawn');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 0%; top: 0%; width: 100%; height: 100%/);
    await expect(insp).not.toContainText('Click a sprite to see it enlarged.');
    // it has the keys, and in its block nothing says where it is
    await expect(zoom).toBeFocused();
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
  });

  await test.step('the pointer over a row of its bytes marks that row of pixels, and over a row of pixels its bytes', async () => {
    await rows.nth(4).hover();
    await expect(zoom.locator('.sz-bytes > div.on')).toHaveText('200c 3f cf fc 00111111 11001111 11111100');
    await expect(grid.locator('i.on')).toHaveCount(24);
    expect(await grid.locator('i.on').evaluateAll(els => [...new Set(els.map(e => (e as HTMLElement).dataset.y))])).toEqual(['4']);
    const g = (await grid.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height * 10.5 / 21);
    await expect(zoom.locator('.sz-bytes > div.on')).toContainText('201e ff ff ff');
    await page.mouse.move(g.x - 40, g.y - 40);
    await expect(grid.locator('i.on')).toHaveCount(0);
  });

  await test.step('a block of one sprite: the keys and the arrows step through memory, 64 bytes at a time, past it', async () => {
    await zoom.focus();
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$2040–$207f');
    await expect(zoom.locator('.cz-where')).toHaveText('After this block: Fill at $2040');
    expect((await rows.allTextContents())[0]).toMatch(/^2040 /);
    // not one of the preview's: nothing is framed, and the listing stays where it is
    await expect(insp.locator('.gfx-picked')).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$2000');
    await page.keyboard.press('ArrowDown');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $82 enlarged');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $7f enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$1fc0–$1fff');
    await expect(zoom.locator('.cz-where')).toHaveText(/^Before this block: /);
    await page.keyboard.press('Home');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    await expect(insp.locator('.gfx-picked')).toHaveCount(1);
    await expect(zoom.getByRole('button', { name: 'Previous sprite' })).toBeEnabled();
    await zoom.getByRole('button', { name: 'Next sprite' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
  });

  await test.step('the address of a sprite past the block goes there, previewed as Sprite with the sprite still enlarged', async () => {
    await zoom.getByRole('button', { name: '$2040–$207f' }).click();
    await expect(statusBar(page)).toContainText('$2040');
    await expect(previewAs('Sprite')).toHaveAttribute('aria-pressed', 'true');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $81 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveCount(0);
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 0%; top: 0%/);
  });

  await test.step('the charset at $3000 as sprites: 32 of them, 4 a row, and the keys and the arrows step', async () => {
    await goTo(page, 'charset_3000');
    await previewAs('Sprite').click();
    await expect(canvas).toBeVisible();
    await expect(zoom).toHaveCount(0);
    await pick(1, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$3040–$307f');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 25%; top: 0%/);
    await page.keyboard.press('ArrowDown');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c5 enlarged');
    await expect(insp.locator('.gfx-picked')).toHaveAttribute('style', /left: 25%; top: 12\.5%/);
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c6 enlarged');
    await expect(statusBar(page)).toContainText('$3000 · charset_3000');
    await page.keyboard.press('End');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $df enlarged');
    await expect(zoom.locator('.cz-head')).toContainText('$37c0–$37ff');
    // and on past the charset
    await page.keyboard.press('ArrowRight');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $e0 enlarged');
    await expect(zoom.locator('.cz-where')).toHaveText(/^After this block: /);
    await page.keyboard.press('Home');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c0 enlarged');
    await zoom.getByRole('button', { name: 'Next sprite' }).click();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
  });

  await test.step('multicolour: 12 × 21 pixels, the bits in pairs', async () => {
    const mc = insp.getByRole('checkbox', { name: 'Multicolor' });
    await mc.click();
    await expect(mc).toBeChecked();
    await expect(grid).toHaveAttribute('aria-label', 'Sprite $c1, multicolor 12 by 21 pixels');
    await expect(grid.locator('i')).toHaveCount(252);
    await expect(rows.first().locator('.bits i')).toHaveCount(12);
    await mc.click();
    await expect(mc).not.toBeChecked();
    await expect(grid.locator('i')).toHaveCount(504);
  });

  await test.step('its address goes to its bytes in the listing; Esc closes it, and Chars shows none', async () => {
    await zoom.getByRole('button', { name: '$3040–$307f' }).click();
    await expect(statusBar(page)).toContainText('$3040');
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c1 enlarged');
    await zoom.focus();
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveCount(0);
    await expect(statusBar(page)).toContainText('$3040');
    await pick(2, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c2 enlarged');
    await zoom.getByRole('button', { name: 'Close the enlarged sprite' }).click();
    await expect(zoom).toHaveCount(0);
    await pick(3, 0, 4);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $c3 enlarged');
    await previewAs('Chars').click();
    await expect(zoom).toHaveCount(0);
    await expect(insp.locator('.gfx-zoom')).toHaveCount(0);
    await expect(insp).toContainText('Click a character to see it enlarged.');
  });
});

test('the enlarged sprite gives its block colours, which the listing draws it in; undo and the Graphics tab\'s take them back', async ({ page }) => {
  await waitForListing(page);
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('sprite preview');
  const zoom = insp.locator('.sprite-zoom');
  const row = zoom.getByRole('group', { name: 'Sprite colours' });
  const chip = (name: string) => row.getByRole('button', { name: new RegExp(`^${name}: `) });
  const palette = (name: string) => row.getByRole('group', { name: `Pick the ${name}` });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  // the RGB of a C64 colour, as the canvases and the pixels draw it
  const RGB: Record<string, string> = { black: '0,0,0', white: '255,255,255', red: '104,55,43', blue: '53,40,121' };
  /** the colour of a C64 pixel of the listing's picture of the ball at $2000 (its middle is set, its corner not) */
  const listingPixel = (x: number, y: number) => page.locator('.listing .gfx-strip.gfx-sprite canvas').first()
    .evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)].join(','), [x, y]);
  /** the colour of a pixel of the enlarged sprite (the ball's middle: row 10, column 12) */
  const zoomPixel = (i: number) => zoom.locator('.sz-grid i').nth(i).evaluate(e => getComputedStyle(e).backgroundColor.replace(/[^\d,]/g, ''));
  const MIDDLE = 10 * 24 + 12, CORNER = 0;

  await test.step('the ball at $2000 enlarged: its colours are the Graphics tab\'s, as the listing draws it', async () => {
    await goTo(page, '$2000');
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    // hires: the background and the sprite's own colour, no multicolours
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite']);
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: black');
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: white');
    await expect(row.locator('.sz-tab')).toHaveText('as the Graphics tab');
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toHaveCount(0);
    expect(await zoomPixel(MIDDLE)).toBe(RGB.white);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.white);
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.black);
  });

  await test.step('a click on the sprite\'s swatch opens the 16 colours; red is its colour here and in the listing', async () => {
    await chip('Sprite colour').click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-expanded', 'true');
    await expect(palette('sprite colour').getByRole('button')).toHaveCount(16);
    await expect(palette('sprite colour').getByRole('button', { name: 'white', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await palette('sprite colour').getByRole('button', { name: 'red', exact: true }).click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    expect(await zoomPixel(MIDDLE)).toBe(RGB.red);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.red);
    await expect(undo).toHaveAttribute('title', 'Undo: $2000-$203f: sprite colours red on black (Ctrl+Z)');
    // saved with the block: the Graphics tab's colours are a click away
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toBeVisible();
  });

  await test.step('the arrows move between the colours, not to another sprite; Esc closes the palette, not the sprite', async () => {
    const red = palette('sprite colour').getByRole('button', { name: 'red', exact: true });
    await expect(red).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(palette('sprite colour').getByRole('button', { name: 'cyan', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(palette('sprite colour').getByRole('button', { name: 'dark grey', exact: true })).toBeFocused();
    await expect(zoom).toHaveAttribute('aria-label', 'Sprite $80 enlarged');
    await page.keyboard.press('Escape');
    await expect(row.locator('.sz-palette')).toHaveCount(0);
    await expect(chip('Sprite colour')).toBeFocused();
    await expect(zoom).toBeVisible();
  });

  await test.step('the background blue: the corner of the ball in the listing too', async () => {
    await chip('Background').click();
    await palette('background').getByRole('button', { name: 'blue', exact: true }).click();
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: blue');
    expect(await zoomPixel(CORNER)).toBe(RGB.blue);
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.blue);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.red);
  });

  await test.step('multicolour: the swatches of multicolour 1 and 2 come, and the colours stay', async () => {
    await insp.locator('.mc-row').getByRole('checkbox', { name: 'Multicolor' }).click();
    await expect(insp.locator('.mc-row').getByRole('checkbox', { name: 'Multicolor' })).toBeChecked();
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite', 'MC1', 'MC2']);
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: blue');
    await undo.click();
    await expect(row.locator('.sz-chip')).toHaveText(['BG', 'Sprite']);
  });

  await test.step('Undo takes the background back, the Graphics tab\'s colours the rest', async () => {
    await undo.click();
    await expect(chip('Background')).toHaveAttribute('aria-label', 'Background: black');
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: red');
    await expect.poll(() => listingPixel(0, 0)).toBe(RGB.black);
    await row.getByRole('button', { name: 'as the Graphics tab' }).click();
    await expect(chip('Sprite colour')).toHaveAttribute('aria-label', 'Sprite colour: white');
    await expect(row.getByRole('button', { name: 'as the Graphics tab' })).toHaveCount(0);
    expect(await zoomPixel(MIDDLE)).toBe(RGB.white);
    await expect.poll(() => listingPixel(12, 10)).toBe(RGB.white);
    await expect(undo).toHaveAttribute('title', "Undo: $2000-$203f: the Graphics tab's colours (Ctrl+Z)");
  });
});

test('the help that stood under Graphics, Memory and the memory map is under a ? beside one line of it', async ({ page }) => {
  await waitForListing(page);
  /** the box of a ?: opened by a click, its text, closed by Esc (the keys back to `back`) and by a click outside it */
  const help = async (name: string, text: RegExp, back: Locator | null, outside: Locator) => {
    const q = page.getByRole('button', { name, exact: true }), box = page.getByRole('note', { name });
    await expect(box).toHaveCount(0);
    await q.click();
    await expect(q).toHaveAttribute('aria-expanded', 'true');
    await expect(box).toContainText(text);
    // under the ?
    const b = (await box.boundingBox())!, k = (await q.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(k.y + k.height - 2);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    if (back) await expect(back).toBeFocused();
    await q.click();
    await expect(box).toBeVisible();
    await outside.click({ position: { x: 4, y: 4 } });
    await expect(box).toHaveCount(0);
  };

  await test.step('the memory map: no paragraph under it, its help under the ? in its head; Zoom to the loaded pages one line', async () => {
    const insp = page.locator('.inspector');
    await expect(insp).not.toContainText('Click to jump');
    await expect(insp).not.toContainText('off shows all 64 KB');
    const fit = insp.getByText('Zoom to the loaded pages');
    expect((await fit.boundingBox())!.height).toBeLessThan(26);
    await help('How to use the memory map', /^Click to jump, drag to select a range..*all 64 KB.$/, null, insp.locator('.legend'));
  });

  await test.step('Graphics: one line with nothing selected, the rest under its ?; Esc gives the keys back to the view', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics'), row = view.getByRole('status');
    // (the line alone: the ? is in the row too)
    await expect(row.locator('.gfxv-short')).toHaveText('Click a character to select it, Shift+click or drag for more');
    expect((await row.boundingBox())!.height).toBeLessThan(40);
    await help('How to use Graphics', /then mark it as the graphics it is. Dark cells are not loaded/, view, row);
    // the line follows the mode
    await view.getByRole('button', { name: 'Sprites', exact: true }).click();
    await expect(row.locator('.gfxv-short')).toHaveText('Click a sprite to select it, Shift+click or drag for more');
    await view.getByRole('button', { name: 'Font per row' }).click();
    await expect(row.locator('.gfxv-short')).toHaveText('Each row in its own font: click a row to select its font');
    await view.getByRole('button', { name: 'How to use Graphics', exact: true }).click();
    await expect(page.getByRole('note', { name: 'How to use Graphics' })).toContainText('Each row is drawn with its own font, 2 KB after the font of the row above');
    await page.keyboard.press('Escape');
    await view.getByRole('button', { name: 'Characters' }).click();
  });

  await test.step('Memory: one line and Select to the next 0 in one row; the keys under its ?, Esc back to the dump', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    const view = page.locator('.monv'), row = view.locator('.gfxv-sel');
    await expect(row).toContainText('Click a byte to put the cursor there, Shift+click or drag to select');
    await expect(row.getByRole('button', { name: /Select to the next 0/ })).toBeVisible();
    expect((await row.boundingBox())!.height).toBeLessThan(44);
    await help('How to use Memory', /arrow keys to move, 0 to select to the 0 that ends a text, Enter to mark the selection as text/, view.getByLabel('Memory dump'), row);
  });
});

test('Graphics and Memory: the settings in a View box under the icon in the head, which stays one line', async ({ page }) => {
  await waitForListing(page);
  const one = async (head: Locator) => {
    // the head is one line in the default window: the modes, View and Go to beside each other
    const tops = await head.evaluate(el => [...el.querySelectorAll(':scope > .view-modes, :scope > .view-aside')].map(e => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
    expect(Math.abs(tops[0] - tops[1])).toBeLessThan(4);
  };

  await test.step('Graphics: no row of settings under the head; View opens them in a box under it, which stays open while they change', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics'), head = view.locator('.view-head');
    const btn = view.getByRole('button', { name: 'Graphics view', exact: true }), box = page.getByRole('dialog', { name: 'Graphics view' });
    await expect(view.locator('.gfxv-bar')).toHaveCount(0);
    await expect(view.getByLabel('Zoom')).toHaveCount(0);
    await one(head);
    await btn.click();
    await expect(box).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Colours/]);
    // under the button, its right edge at the button's
    const b = (await box.boundingBox())!, k = (await btn.boundingBox())!;
    expect(b.y).toBeGreaterThan(k.y + k.height);
    expect(Math.abs(b.x + b.width - (k.x + k.width))).toBeLessThan(2);
    const picture = view.locator('.gfxv-canvas canvas');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 2}px`);
    await box.getByLabel('Zoom').selectOption('3');
    await expect(picture).toHaveCSS('width', `${40 * 8 * 3}px`);
    await box.getByLabel('Zoom').selectOption('2');
    await expect(box).toBeVisible();
    // Screens add its Characters, Font per row its Fonts (the box follows the mode, open)
    await view.getByRole('button', { name: 'Screens', exact: true }).click();
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Characters/, /^Colours/]);
    await btn.click();
    await expect(box).toBeHidden();
    await view.getByRole('button', { name: 'Font per row' }).click();
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Fonts/, /^Layout/, /^Colours/]);
  });

  await test.step('Graphics: Esc closes it and gives the keys back to the view, a click outside closes it', async () => {
    const view = page.getByLabel('Memory as graphics'), box = page.getByRole('dialog', { name: 'Graphics view' });
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(view).toBeFocused();
    await view.getByRole('button', { name: 'Characters' }).click();
    await view.getByRole('button', { name: 'Graphics view', exact: true }).click();
    await expect(box).toBeVisible();
    // (at its left end: the box covers its middle)
    await view.locator('.gfxv-sel').click({ position: { x: 4, y: 4 } });
    await expect(box).toBeHidden();
  });

  await test.step('Memory: Layout and Text in its View box, Find in its row; Esc gives the keys back to the dump', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    const view = page.locator('.monv'), head = view.locator('.view-head');
    const btn = view.getByRole('button', { name: 'Memory view', exact: true }), box = page.getByRole('dialog', { name: 'Memory view' });
    await expect(view.getByLabel('Bytes per row')).toHaveCount(0);
    await expect(view.getByLabel('Find in memory')).toBeVisible();
    await one(head);
    await btn.click();
    await expect(box.getByRole('group')).toHaveText([/^Layout/, /^Text/]);
    const row = view.locator('.mon-row').first();
    await expect(row.locator('.mon-b')).toHaveCount(16);
    await box.getByLabel('Bytes per row').selectOption('8');
    await expect(row.locator('.mon-b')).toHaveCount(8);
    await box.getByLabel('Bytes per row').selectOption('16');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(view.getByLabel('Memory dump')).toBeFocused();
  });
});

test('the Memory tab finds text as PETSCII and as screen codes, and bytes, and steps through the hits', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const q = page.getByLabel('Find in memory'), status = page.getByLabel('Find result');
  const bar = page.getByLabel('Memory as the VICE monitor shows it').locator('.gfxv-sel');

  await test.step('text: the title in PETSCII and the greeting in screen codes, Enter and Shift+Enter step', async () => {
    await q.fill('mimir');
    await expect(status).toHaveText('2 matches');
    await q.press('Enter');
    await expect(status).toHaveText('1 of 2 matches · PETSCII');
    await expect(bar).toContainText('$0949–$094d');
    await q.press('Enter');
    await expect(status).toHaveText('2 of 2 matches · screen codes');
    await expect(bar).toContainText('$0994–$0998');
    await q.press('Shift+Enter');
    await expect(status).toHaveText('1 of 2 matches · PETSCII');
    await expect(page.locator('.mon-b.hit, .mon-b.hit-cur')).toHaveCount(10);
  });

  await test.step('bytes: hex pairs with ?? for any byte, and an error for what is no byte', async () => {
    await page.getByRole('group', { name: 'Find as' }).getByRole('button', { name: 'Bytes' }).click();
    await q.fill('8d ?? d0');
    await expect(status).toContainText('matches');
    await page.getByRole('button', { name: 'Next match' }).click();
    await expect(status).toContainText('1 of');
    await q.fill('8d 2');
    await expect(status).toContainText('is not a byte');
    await expect(q).toHaveClass(/bad/);
    await q.press('Escape');
    await expect(q).toHaveValue('');
  });
});

test('the Memory tab selects from the start of a text to the 0 that ends it, with 0 or the button', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Memory' }).click();
  const view = page.getByLabel('Memory as the VICE monitor shows it'), bar = view.locator('.gfxv-sel[role="status"]');
  const byte = (a: number) => view.locator(`.mon-b[data-a="${a}"]`);
  const go = async (cmd: string) => { const c = page.getByLabel('Monitor command'); await c.fill(cmd); await c.press('Enter'); };
  const toZero = view.getByRole('button', { name: /Select to the next 0/ });

  await test.step('0 on the first letter of the title selects it to its 0, and again the next text too', async () => {
    await go('m 0949');
    await byte(0x0949).click();
    await expect(toZero).toBeVisible();
    await page.keyboard.press('0');
    await expect(bar).toContainText('$0949–$095f (23 bytes)');
    await expect(view.locator('.gfxv-info')).toContainText('$095f = $00');
    await page.keyboard.press('0');
    await expect(bar).toContainText('$0949–$0984 (60 bytes)');
  });

  await test.step('the button does the same from the cursor', async () => {
    await byte(0x0960).click();
    await toZero.click();
    await expect(bar).toContainText('$0960–$0984 (37 bytes)');
    await expect(page.getByLabel('Memory dump')).toBeFocused();
  });

  await test.step('no 0 before the loaded bytes end: it says so, and the cursor stays', async () => {
    await go('m 37f0');
    await byte(0x37fe).click();
    await page.keyboard.press('0');
    await expect(view.getByRole('alert')).toHaveText('No 0 byte from $37fe on before the loaded bytes end.');
    await expect(view.locator('.gfxv-info')).toContainText('$37fe = $81');
    await page.keyboard.press('ArrowLeft');
    await expect(view.getByRole('alert')).toHaveCount(0);
  });

  await test.step('Mark as Text makes the selection one text block, the 0 in it', async () => {
    await go('m 0949');
    await byte(0x0949).click();
    await page.keyboard.press('0');
    await page.keyboard.press('0');
    await view.getByRole('button', { name: /^Mark as Text\s*Enter$/ }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await goTo(page, '$0949');
    await expect(headerRow(page, '0949')).toContainText('$0949-$0984');
  });
});

test('graphics as pictures in the listing: characters to click, how many sprites follow one another, and off in Settings', async ({ page }) => {
  await waitForListing(page);

  await test.step('a charset is rows of characters by screen code; a click picks one, → the next', async () => {
    await goTo(page, 'charset_3000');
    const strip = listing(page).locator('.gfx-strip.gfx-chars').first();
    await expect(strip).toBeVisible();
    // drawn twice as big: 16 px a character, so "D" (screen code 4) is the fifth
    await strip.click({ position: { x: 4 * 16 + 8, y: 8 } });
    await expect(statusBar(page)).toContainText('sel $3020–$3027 (8 B)');
    await page.keyboard.press('ArrowRight');
    await expect(statusBar(page)).toContainText('sel $3028–$302f (8 B)');
  });

  await test.step('the header of a sprite block gives it one sprite more, with its label under the first', async () => {
    await goTo(page, 'spr_2000');
    const hdr = headerRow(page, '2000');
    await expect(hdr.locator('.hdr-sprites')).toHaveText(/1 sprite\b/);
    await hdr.getByRole('button', { name: 'One sprite more' }).click();
    await expect(hdr).toContainText('$2000-$207f (128 bytes)');
    await expect(hdr.locator('.hdr-sprites')).toContainText('2 sprites');
    await expect(listing(page).locator('.gfx-sprite .gfx-cap')).toHaveText(['spr_2000', '2040']);
    await page.keyboard.press('Control+z');
    await expect(hdr).toContainText('$2000-$203f (64 bytes)');
  });

  await test.step('Settings → General turns the pictures off: the .byte rows are back', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'General' }).click();
    await page.getByLabel(/Show graphics as pictures in the listing/).uncheck();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(listing(page).locator('.gfx-strip')).toHaveCount(0);
    await expect(listing(page).locator('.row .src', { hasText: /^\s*\.byte %[01]{8}, %[01]{8}, %[01]{8}/ }).first()).toBeVisible();
  });
});
