/* The library (spec 10.6): a music, sprite or charset block goes into the library as a file named after where it was
 * found (from the listing's right-click menu, the inspector, the command palette), in a folder of its kind; the
 * Library tab, always in the tab row (the activity bar has no Library button), lists, shows and plays them; a file is
 * renamed, moved to the Recycle Bin, and one put in the folder by hand is in the library too. The library is in the
 * test's profile (fixtures.ts), never in the documents folder. */
import { closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { libraryHash, libraryIndexJson, makePsid, playlistsJson } from '@mimir/core';
import { expect, test } from './fixtures';
import { goTo, headerRow, listing, statusBar, toast, waitForListing, playMusicIn } from './helpers';

test('blocks go into the library as files named after where they were found; the Library tab shows and plays them', async ({ app, page, userData }) => {
  // VICE itself is not started: a Windows program that ends at once stands in for it
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  const lib = join(userData, 'library'), trash = join(userData, 'trash');
  // the Recycle Bin is a folder of the profile: nothing goes in the user's
  await app.evaluate((_e, dir) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const fs = req('node:fs'), path = req('node:path'), { shell } = req('electron');
    shell.trashItem = async (p: string) => { fs.mkdirSync(dir, { recursive: true }); fs.renameSync(p, path.join(dir, path.basename(p))); };
  }, trash);
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  await playMusicIn(page, 'vice');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await listing(page).click();
  const dialog = page.getByRole('dialog', { name: 'Add to library' });
  const tuneFile = 'mimir-showcase - music_1800 ($1800-$19cc).sid';

  await test.step('the music block\'s right-click menu adds it as a .sid named after where it was found', async () => {
    await goTo(page, '1800');
    await expect(statusBar(page)).toContainText('$1800 · Music (SID)');
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to library (SIDs)…' }).click();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('music_1800');
    await expect(dialog.getByLabel('Taken from')).toHaveValue('mimir-showcase');
    await expect(dialog).toContainText(`SIDs\\${tuneFile}`);
    await dialog.getByLabel('Author (optional)').fill('Mimir Studio');
    await dialog.getByRole('button', { name: 'Add to library' }).click();
    await expect(toast(page, `Added to the library: SIDs\\${tuneFile}`)).toBeVisible();
    const sid = readFileSync(join(lib, 'SIDs', tuneFile));
    const text = (o: number) => sid.subarray(o, o + 32).toString('latin1').replace(/\0.*$/s, '');
    expect([sid.subarray(0, 4).toString('latin1'), text(0x16), text(0x36), text(0x56)]).toEqual(['PSID', 'music_1800', 'Mimir Studio', 'mimir-showcase']);
    expect(sid[0x0a] << 8 | sid[0x0b]).toBe(0x1800);
    const index = JSON.parse(readFileSync(join(lib, 'library.json'), 'utf8'));
    expect(index.items[0]).toMatchObject({ kind: 'sid', file: tuneFile, name: 'music_1800', from: { text: 'mimir-showcase', file: 'mimir-showcase.prg', start: 0x1800, end: 0x19cd } });
  });

  await test.step('the inspector adds the charset, the command palette the sprites', async () => {
    await goTo(page, 'charset_2800');
    await expect(statusBar(page)).toContainText('charset_2800');
    await page.locator('aside.insp-col').getByRole('button', { name: 'Add to library' }).click();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('charset_2800');
    await expect(dialog).toContainText('Chars\\mimir-showcase - charset_2800 ($2800-$2fff).64c');
    await dialog.getByLabel('Name', { exact: true }).press('Enter');
    await expect(toast(page, 'Added to the library: Chars\\mimir-showcase - charset_2800 ($2800-$2fff).64c')).toBeVisible();
    const font = readFileSync(join(lib, 'Chars', 'mimir-showcase - charset_2800 ($2800-$2fff).64c'));
    expect([font[0], font[1], font.length]).toEqual([0x00, 0x28, 2 + 2048]);

    await listing(page).click();
    await goTo(page, '2000');
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Add the block at the cursor to the library');
    await q.press('Enter');
    await expect(dialog).toContainText(/Sprites\\mimir-showcase - .+ \(\$2000-\$[0-9a-f]{4}\)\.spr/);
    await dialog.getByRole('button', { name: 'Add to library' }).click();
    await expect(toast(page, /^Added to the library: Sprites\\/)).toBeVisible();
    const [spr] = readdirSync(join(lib, 'Sprites'));
    expect(statSync(join(lib, 'Sprites', spr)).size % 64).toBe(0);
  });

  await test.step('the same tune again: the dialog says it is in the library already', async () => {
    await listing(page).click();
    await goTo(page, '1800');
    await headerRow(page, '1800').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to library (SIDs)…' }).click();
    await expect(dialog.getByRole('status')).toContainText(`These bytes are in the library already, as ${tuneFile}`);
    await expect(dialog.getByRole('button', { name: 'Add again' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  const cards = page.locator('.lib-tab .lib-card');
  const libTab = page.getByRole('tab', { name: 'Library', exact: true });
  await test.step('the Library tab is in the tab row and the activity bar has no Library button: the side panel folds in while the tab is shown and comes back with its view after it', async () => {
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Library', exact: true })).toHaveCount(0);
    await expect(page.locator('aside.sidebar').getByRole('list', { name: 'The library' })).toHaveCount(0);
    // (the demo shows its tour in the Bookmarks view)
    const bookmarks = page.locator('nav.activity').getByRole('button', { name: 'Bookmarks', exact: true });
    await expect(bookmarks).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    await libTab.click();
    await expect(libTab).toHaveAttribute('aria-selected', 'true');
    await expect(cards).toHaveCount(3);
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    await expect(bookmarks).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    await expect(bookmarks).toHaveAttribute('aria-pressed', 'true');
    // a side panel opened again beside the tab stays
    await libTab.click();
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    await bookmarks.click();
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
  });

  await test.step('the tab shows each with its picture and where it was found; the kinds and the filter narrow them', async () => {
    await libTab.click();
    await expect(cards).toHaveCount(3);
    await expect(page.locator('.lib-tab .lib-group-head')).toHaveText(['SIDs 1', 'Sprites 1', 'Chars 1']);
    const tune = cards.filter({ hasText: 'music_1800' });
    await expect(tune).toContainText('Mimir Studio');
    await expect(tune).toContainText('mimir-showcase · $1800-$19cc');
    // the kinds' buttons list one kind
    await page.locator('.lib-tab').getByRole('tab', { name: /^Chars/ }).click();
    await expect(cards).toHaveCount(1);
    await page.locator('.lib-tab').getByRole('tab', { name: /^All/ }).click();
    // and the filter looks through names, sources and authors
    await page.locator('#lib-tab-q').fill('mimir studio');
    await expect(cards).toHaveCount(1);
    await page.locator('#lib-tab-q').fill('');
    await expect(cards).toHaveCount(3);
  });

  await test.step('a SID plays in VICE from its card, and from what the tab shows of it', async () => {
    const before = new Set(readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-')));
    await cards.filter({ hasText: 'music_1800' }).dblclick();
    await expect(toast(page, /^VICE plays music_1800: init \$1800, then play \$1803 each frame/)).toBeVisible();
    const made = readdirSync(tmpdir()).filter(d => d.startsWith('mimir-play-') && !before.has(d) && existsSync(join(tmpdir(), d, 'library.prg')));
    expect(made.length).toBeGreaterThan(0);
    // the player's PRG: RUN starts it, the tune's bytes (JMP init) from $0c00
    const prg = readFileSync(join(tmpdir(), made[0], 'library.prg'));
    expect(prg[0] | (prg[1] << 8)).toBe(0x0801);
    expect(prg[2 + 0x0c00 - 0x0801]).toBe(0x4c);
    for (const d of made) rmSync(join(tmpdir(), d), { recursive: true, force: true });
    await cards.filter({ hasText: 'music_1800' }).click();
    const show = page.getByLabel('music_1800 in the library');
    await expect(show).toContainText('Mimir Studio');
    await expect(show).toContainText('$1800–$19cc');
    await expect(show.getByRole('button', { name: 'Play in VICE' })).toBeVisible();
  });

  await test.step('sprites and a charset are shown large; how they are drawn is kept for them', async () => {
    await cards.filter({ hasText: 'charset_2800' }).click();
    const show = page.getByLabel('charset_2800 in the library');
    await expect(show.getByRole('img', { name: 'charset_2800: 256 characters' })).toBeVisible();
    await show.getByRole('checkbox', { name: 'Multicolor' }).check();
    await expect.poll(() => JSON.parse(readFileSync(join(lib, 'library.json'), 'utf8')).items.find((e: { kind: string }) => e.kind === 'chars')?.mc).toBe(true);
    await show.getByRole('combobox', { name: 'Color bg' }).selectOption('6');
    await expect.poll(() => JSON.parse(readFileSync(join(lib, 'library.json'), 'utf8')).items.find((e: { kind: string }) => e.kind === 'chars')?.colors?.bg).toBe(6);
    // a click on a character shows its bytes
    const pic = show.getByRole('img', { name: /charset_2800/ });
    const box = (await pic.boundingBox())!;
    await page.mouse.click(box.x + 2, box.y + 2);
    await expect(show.getByRole('status')).toContainText('Char $00');
  });

  await test.step('rename: the file takes the new name; Move to the Recycle Bin takes it out', async () => {
    const show = page.getByLabel('charset_2800 in the library');
    await show.getByRole('button', { name: 'Rename' }).click();
    await page.getByLabel('Its name').fill('Showcase font');
    await page.getByLabel('Its name').press('Enter');
    await expect(toast(page, 'Renamed: Chars\\mimir-showcase - Showcase font ($2800-$2fff).64c')).toBeVisible();
    expect(readdirSync(join(lib, 'Chars'))).toEqual(['mimir-showcase - Showcase font ($2800-$2fff).64c']);
    const shown = page.getByLabel('Showcase font in the library');
    await shown.getByRole('button', { name: 'Move to the Recycle Bin' }).click();
    await shown.getByRole('alertdialog').getByRole('button', { name: 'Move it' }).click();
    await expect(toast(page, 'mimir-showcase - Showcase font ($2800-$2fff).64c is in the Recycle Bin')).toBeVisible();
    expect(readdirSync(join(lib, 'Chars'))).toEqual([]);
    expect(readdirSync(trash)).toEqual(['mimir-showcase - Showcase font ($2800-$2fff).64c']);
    await expect(cards).toHaveCount(2);
  });

  await test.step('a file put in a folder by hand is in the library too', async () => {
    writeFileSync(join(lib, 'Chars', 'my font.64c'), Buffer.concat([Buffer.from([0x00, 0x30]), Buffer.alloc(1024, 0x3c)]));
    await page.locator('.lib-tab').getByRole('button', { name: 'Read the library again' }).click();
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: 'my font' })).toContainText('put in the folder by hand');
  });
});

test('the library is in its tab alone: no choice of a place for it in Settings, the palette and a card\'s menu show the one picked; the side panel folded for the tab comes back after a restart', async ({ page, userData }) => {
  const lib = join(userData, 'library');
  mkdirSync(join(lib, 'Chars'), { recursive: true });
  mkdirSync(join(lib, 'Sprites'), { recursive: true });
  writeFileSync(join(lib, 'Chars', 'my font.64c'), Buffer.concat([Buffer.from([0x00, 0x30]), Buffer.alloc(1024, 0x3c)]));
  writeFileSync(join(lib, 'Sprites', 'my sprites.spr'), Buffer.alloc(64 * 3, 0x18));
  await waitForListing(page);
  const libTab = page.getByRole('tab', { name: 'Library', exact: true });
  const cards = page.locator('.lib-tab .lib-card');
  const explorer = page.locator('nav.activity').getByRole('button', { name: 'Explorer', exact: true });

  await test.step('Settings → General → Library has the folder and the bitmaps\' formats, no place to show the library in; the activity bar has no Library button', async () => {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await expect(settings.getByRole('textbox', { name: 'Library folder' })).toBeVisible();
    await expect(settings.getByLabel('Show the library in')).toHaveCount(0);
    await settings.getByRole('button', { name: 'Cancel' }).click();
    await expect(settings).toBeHidden();
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Library', exact: true })).toHaveCount(0);
    await expect(libTab).toHaveAttribute('aria-selected', 'false');
  });

  await test.step('the command palette\'s Show the library shows the tab, with the side panel folded in', async () => {
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command' });
    await q.fill('Show the library');
    await q.press('Enter');
    await expect(libTab).toHaveAttribute('aria-selected', 'true');
    await expect(cards).toHaveCount(2);
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
  });

  await test.step('a card clicked is shown large beside the cards; the right-click menu shows another', async () => {
    await cards.filter({ hasText: 'my font' }).click();
    const show = page.getByLabel('my font in the library');
    await expect(show).toBeVisible();
    await expect(show.getByRole('checkbox', { name: 'Multicolor' })).toBeVisible();
    await expect(show.getByRole('combobox', { name: 'Characters a row' })).toHaveValue('16');
    await expect(show).toContainText('Chars\\my font.64c');
    await cards.filter({ hasText: 'my sprites' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Show it beside the cards' }).click();
    const sprites = page.getByLabel('my sprites in the library');
    await expect(sprites).toBeVisible();
    await expect(sprites.getByRole('combobox', { name: 'Sprites a row' })).toHaveValue('8');
    await sprites.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.lib-show')).toHaveCount(0);
    // another tab: the side panel back with the Explorer
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('after a restart on the Library tab, the side panel folded for it comes back when another tab is shown', async () => {
    await libTab.click();
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    await page.reload();
    await expect(libTab).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await waitForListing(page);
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    await expect(page.locator('nav.activity').getByRole('button', { name: 'Explorer', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('a side panel folded by the version that kept no fold, closed on the Library tab, comes back too; one folded by hand on another tab stays', async () => {
    await libTab.click();
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    // (as that version left it: the Library tab, the side panel folded, nothing more; and the place for the library a
    // version with the choice kept, now read by nothing)
    await page.evaluate(() => { localStorage.removeItem('kr.libFolded'); localStorage.setItem('kr.libraryIn', JSON.stringify('panel')); });
    await page.reload();
    await expect(libTab).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
    await expect(page.locator('.lib-tab .lib-card')).toHaveCount(2);
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await waitForListing(page);
    await expect(page.locator('.app')).not.toHaveClass(/side-closed/);
    // folded by hand on the Listing: still folded after a restart and another tab
    await page.keyboard.press('Control+Shift+B');
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
    await page.reload();
    await waitForListing(page);
    await page.getByRole('tab', { name: 'Graphics', exact: true }).click();
    await expect(page.locator('.app')).toHaveClass(/side-closed/);
  });
});

test('a bitmap goes into the library as a picture in the format Settings picks, with the screen found for it', async ({ page, userData }) => {
  const lib = join(userData, 'library');
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  const dialog = page.getByRole('dialog', { name: 'Add to library' });

  await test.step('Settings → General → Library picks the format of multicolour bitmaps', async () => {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'General', exact: true }).click();
    await expect(settings.getByLabel('Multicolour bitmaps are saved as')).toHaveValue('koala');
    await expect(settings.getByLabel('Hires bitmaps are saved as')).toHaveValue('art');
    await settings.getByLabel('Multicolour bitmaps are saved as').selectOption('ocp');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  });

  await test.step('the Graphics tab adds the bitmap it shows', async () => {
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const view = page.getByLabel('Memory as graphics');
    await view.getByRole('button', { name: 'Bitmaps' }).click();
    await view.getByLabel('Go to address, label or range').fill('$4000');
    await view.getByLabel('Go to address, label or range').press('Enter');
    await expect(view.getByRole('status')).toContainText('$4000–$5f3f (8000 bytes)');
    await view.getByRole('button', { name: 'Add to library' }).click();
    await expect(dialog.getByLabel('Screen matrix at')).toHaveValue('$6000');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the bitmap block\'s menu: its picture, with the screen the VIC shows with it and the colour RAM the program copies, in that format', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await listing(page).click();
    await goTo(page, '4000');
    await headerRow(page, '4000').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to library (Bitmaps)…' }).click();
    await expect(dialog.getByLabel('Screen matrix at')).toHaveValue('$6000');
    // logo_colors, which lda logo_colors,x / sta $d800,x copies to colour RAM
    const colours = dialog.getByLabel('Colour RAM at');
    await expect(colours).toHaveValue(/^\$[0-9a-f]{4}$/);
    const at = await colours.inputValue();
    await expect(dialog).toContainText(`The screen the VIC shows with the bitmap ($d018), at $6000; colour RAM from the table the program copies to $d800, at ${at}`);
    await expect(dialog.getByRole('img', { name: 'The picture as it goes in the library' })).toBeVisible();
    await expect(dialog.getByLabel('Picture format')).toHaveValue('ocp');
    await expect(dialog.locator('.lib-add-file')).toHaveText('File: Bitmaps\\mimir-showcase - bitmap_4000 ($4000-$5f3f).ocp');
    // an address that is none: nothing to add
    await colours.fill('xyz');
    await expect(dialog.getByRole('button', { name: 'Add to library' })).toBeDisabled();
    await colours.fill(at);
    // another format for this one picture
    await dialog.getByLabel('Picture format').selectOption('koala');
    await expect(dialog.locator('.lib-add-file')).toHaveText('File: Bitmaps\\mimir-showcase - bitmap_4000 ($4000-$5f3f).kla');
    await dialog.getByLabel('Picture format').selectOption('ocp');
    await dialog.getByRole('button', { name: 'Add to library' }).click();
    await expect(toast(page, 'Added to the library: Bitmaps\\mimir-showcase - bitmap_4000 ($4000-$5f3f).ocp')).toBeVisible();
    const [file] = readdirSync(join(lib, 'Bitmaps'));
    const b = readFileSync(join(lib, 'Bitmaps', file));
    // Advanced Art Studio: $2000, the bitmap, the screen ($61 a cell, from $6000) after it, colour RAM from $4338 (the
    // logo's first cells light red, 10)
    expect([b.length, b[0] | (b[1] << 8), b[2 + 8000], b[2 + 8319], b[2 + 9016]]).toEqual([10018, 0x2000, 0x61, 0x61, 10]);
    expect(JSON.parse(readFileSync(join(lib, 'library.json'), 'utf8')).items[0]).toMatchObject({ kind: 'bitmaps', file, mc: true, from: { start: 0x4000 } });
  });

  await test.step('the Library tab shows it as its picture; one put in the folder by hand too', async () => {
    writeFileSync(join(lib, 'Bitmaps', 'my picture.kla'), Buffer.concat([Buffer.from([0x00, 0x60]), Buffer.alloc(10001, 0x05)]));
    // (the tab reads the folder again too)
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await page.locator('.lib-tab').getByRole('button', { name: 'Read the library again' }).click();
    await expect(page.getByRole('list', { name: 'The library' })).toHaveCount(0);
    await expect(page.locator('.lib-tab .lib-card')).toHaveCount(2);
    await expect(page.locator('.lib-tab .lib-card').filter({ hasText: 'my picture' })).toContainText('multicolour bitmap, Koala Painter');
    await expect(page.locator('.lib-tab .lib-group-head')).toHaveText(['Bitmaps 2']);
    await page.locator('.lib-tab .lib-card').filter({ hasText: 'mimir-showcase' }).click();
    const show = page.getByLabel(/in the library$/);
    await expect(show).toContainText('Advanced Art Studio (.ocp), multicolour');
    await expect(show.getByRole('img', { name: /multicolour bitmap, Advanced Art Studio$/ })).toBeVisible();
  });
});

test('playlists of the library\'s SIDs are made in the Library tab and play in Mimir\'s SID player, whose arrows play the next tune and the one before', async ({ page, userData }) => {
  const lib = join(userData, 'library');
  /** a .sid that plays nothing: init and play are an rts each */
  const sid = (name: string, author: string, songs = 1): Buffer => {
    const b = Buffer.alloc(0x7c + 2 + 3);
    b.write('PSID', 0, 'latin1');
    b.writeUInt16BE(2, 4); b.writeUInt16BE(0x7c, 6); b.writeUInt16BE(0x1000, 0x0a); b.writeUInt16BE(0x1001, 0x0c); b.writeUInt16BE(songs, 0x0e); b.writeUInt16BE(1, 0x10);
    b.write(name, 0x16, 'latin1'); b.write(author, 0x36, 'latin1'); b.write('1987 Test', 0x56, 'latin1');
    b.writeUInt16BE(0x14, 0x76);
    b[0x7c] = 0x00; b[0x7d] = 0x10; b[0x7e] = 0x60; b[0x7f] = 0x60; b[0x80] = 0x60;
    return b;
  };
  mkdirSync(join(lib, 'SIDs'), { recursive: true });
  writeFileSync(join(lib, 'SIDs', 'Alpha.sid'), sid('Alpha', 'Ann'));
  writeFileSync(join(lib, 'SIDs', 'Beta.sid'), sid('Beta', 'Bo', 3));
  writeFileSync(join(lib, 'SIDs', 'Gamma.sid'), sid('Gamma', 'Cy'));
  await waitForListing(page);
  const tab = page.locator('.lib-tab');
  const lists = tab.getByRole('listbox', { name: 'Playlists' });
  const win = page.getByRole('dialog', { name: 'SID player' });
  const saved = () => JSON.parse(readFileSync(join(lib, 'playlists.json'), 'utf8')) as { version: number; playlists: { name: string; tunes: { file: string; hash: string; song?: number }[] }[] };
  const tunes = (name: string) => tab.getByRole('list', { name: `The tunes of ${name}` }).getByRole('listitem');
  const names = async (name: string) => (await tunes(name).locator('.lib-pl-tune-name').allTextContents());

  await test.step('the Library tab has Playlists beside its kinds: none yet, and a field that makes one', async () => {
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(tab.locator('.lib-card')).toHaveCount(3);
    await tab.getByRole('tab', { name: /^Playlists/ }).click();
    await expect(tab.getByRole('tab', { name: /^Playlists/ })).toHaveText('Playlists 0');
    await expect(tab.locator('.lib-card')).toHaveCount(0);
    await expect(tab).toContainText('No playlists yet');
    await expect(tab.getByRole('button', { name: 'New playlist' })).toBeDisabled();
    await tab.getByLabel('The new playlist\'s name').fill('  My   favourites ');
    await tab.getByRole('button', { name: 'New playlist' }).click();
    await expect(lists.getByRole('option')).toHaveText(['My favourites0']);
    await expect(lists.getByRole('option', { name: /My favourites/ })).toHaveAttribute('aria-selected', 'true');
    await expect(tab.getByLabel('The new playlist\'s name')).toHaveValue('');
    await expect(tab.getByRole('tab', { name: /^Playlists/ })).toHaveText('Playlists 1');
    expect(saved()).toEqual({ version: 1, playlists: [{ name: 'My favourites', tunes: [] }] });
    // a name there is already, whatever its case
    await tab.getByLabel('The new playlist\'s name').fill('my favourites');
    await tab.getByLabel('The new playlist\'s name').press('Enter');
    await expect(toast(page, 'There is a playlist "My favourites" already')).toBeVisible();
    await expect(lists.getByRole('option')).toHaveCount(1);
    await tab.getByLabel('The new playlist\'s name').fill('');
  });

  await test.step('tunes are added from the library\'s SIDs, each once, and moved and taken out', async () => {
    const show = tab.getByRole('region', { name: 'The playlist My favourites' });
    await expect(show).toContainText('No tunes in it yet');
    await expect(show.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
    const add = show.getByLabel('Add a tune of the library');
    await expect(add.locator('option')).toHaveCount(4);
    for (const f of ['Alpha.sid', 'Beta.sid', 'Gamma.sid']) await add.selectOption(f);
    await expect.poll(() => names('My favourites')).toEqual(['Alpha', 'Beta', 'Gamma']);
    await expect(tunes('My favourites').nth(1)).toContainText('Bo · 1987 Test');
    await expect(show).toContainText('3 tunes');
    await add.selectOption('Beta.sid');
    await expect(toast(page, 'Beta is in My favourites already')).toBeVisible();
    await expect(tunes('My favourites')).toHaveCount(3);
    await expect(show.getByRole('button', { name: 'Move Alpha up' })).toBeDisabled();
    await expect(show.getByRole('button', { name: 'Move Gamma down' })).toBeDisabled();
    await show.getByRole('button', { name: 'Move Gamma up' }).click();
    await expect.poll(() => names('My favourites')).toEqual(['Alpha', 'Gamma', 'Beta']);
    await show.getByRole('button', { name: 'Move Alpha down' }).click();
    await expect.poll(() => names('My favourites')).toEqual(['Gamma', 'Alpha', 'Beta']);
    await show.getByRole('button', { name: 'Take Alpha out of the playlist' }).click();
    await expect.poll(() => names('My favourites')).toEqual(['Gamma', 'Beta']);
    expect(saved().playlists[0].tunes.map(t => t.file)).toEqual(['Gamma.sid', 'Beta.sid']);
    expect(saved().playlists[0].tunes[0].hash).toMatch(/^[0-9a-f]{8}$/);
  });

  await test.step('a SID\'s card and its page add it to a playlist: one there is, or a new one; its page with the song picked', async () => {
    await tab.getByRole('tab', { name: /^SIDs/ }).click();
    await tab.locator('.lib-card').filter({ hasText: 'Alpha' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to playlist', exact: true }).hover();
    await expect(page.getByRole('menuitem', { name: 'A new playlist' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'My favourites (2)' }).click();
    await expect(toast(page, 'Alpha is in the playlist My favourites (3 tunes)')).toBeVisible();
    await tab.locator('.lib-card').filter({ hasText: 'Alpha' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to playlist', exact: true }).hover();
    await page.getByRole('menuitem', { name: 'My favourites (3)' }).click();
    await expect(toast(page, 'Alpha is in the playlist My favourites already')).toBeVisible();
    // its page: song 3 of Beta in a new playlist
    await tab.locator('.lib-card').filter({ hasText: 'Beta' }).click();
    const show = page.getByLabel('Beta in the library');
    await show.getByLabel('Song', { exact: true }).selectOption({ value: '2' });
    await expect(show.getByLabel('Add to a playlist').locator('option')).toHaveText(['Pick a playlist…', 'My favourites (3)', 'A new playlist']);
    await show.getByLabel('Add to a playlist').selectOption('+');
    await expect(toast(page, 'Beta is in the new playlist Playlist 1: the Library tab\'s Playlists renames it')).toBeVisible();
    await expect(show.getByLabel('Add to a playlist')).toHaveValue('');
    expect(saved().playlists.map(l => [l.name, l.tunes.map(t => `${t.file}${t.song != null ? ` #${t.song}` : ''}`)])).toEqual([['My favourites', ['Gamma.sid', 'Beta.sid', 'Alpha.sid']], ['Playlist 1', ['Beta.sid #2']]]);
  });

  await test.step('a playlist is renamed and deleted; its tunes stay in the library', async () => {
    await tab.getByRole('tab', { name: /^Playlists/ }).click();
    await expect(lists.getByRole('option')).toHaveText(['My favourites3', 'Playlist 11']);
    await lists.getByRole('option', { name: /Playlist 1/ }).click();
    const show = tab.getByRole('region', { name: 'The playlist Playlist 1' });
    await expect(tunes('Playlist 1')).toContainText(['Bo · 1987 Test · song 3 of 3']);
    await show.getByRole('button', { name: 'Rename the playlist' }).click();
    await show.getByLabel('The playlist\'s name').fill('Bo\'s best');
    await show.getByLabel('The playlist\'s name').press('Enter');
    await expect(toast(page, 'The playlist is Bo\'s best now')).toBeVisible();
    await expect(lists.getByRole('option')).toHaveText(['My favourites3', 'Bo\'s best1']);
    await expect(lists.getByRole('option', { name: /Bo's best/ })).toHaveAttribute('aria-selected', 'true');
    const best = tab.getByRole('region', { name: 'The playlist Bo\'s best' });
    await best.getByRole('button', { name: 'Delete the playlist' }).click();
    const ask = best.getByRole('alertdialog', { name: 'Delete the playlist?' });
    await expect(ask).toContainText('Delete the playlist Bo\'s best? Its tunes stay in the library.');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toHaveCount(0);
    await best.getByRole('button', { name: 'Delete the playlist' }).click();
    await ask.getByRole('button', { name: 'Delete it' }).click();
    await expect(toast(page, 'The playlist Bo\'s best is deleted')).toBeVisible();
    await expect(lists.getByRole('option')).toHaveText(['My favourites3']);
    expect(saved().playlists.map(l => l.name)).toEqual(['My favourites']);
    expect(readdirSync(join(lib, 'SIDs')).sort()).toEqual(['Alpha.sid', 'Beta.sid', 'Gamma.sid']);
  });

  const before = win.getByRole('button', { name: 'The tune before' }), next = win.getByRole('button', { name: 'The next tune' });
  const row = win.getByRole('group', { name: 'The tunes it is one of' });
  await test.step('Play plays the playlist in Mimir\'s SID player: its arrows play the next tune and the one before, and stop at the ends', async () => {
    const show = tab.getByRole('region', { name: 'The playlist My favourites' });
    await show.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(win.locator('.sidp-name')).toHaveText('Gamma');
    // (the window is moved down to the left, off the playlist's tunes)
    const head = (await win.locator('.sg-title').boundingBox())!, view = page.viewportSize() ?? await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.mouse.move(head.x + 20, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(120, view.height - 200, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await win.boundingBox())!.x).toBeLessThan(140);
    // (the tunes are silent: the player would go on to the next by itself after five seconds; by hand for now)
    const auto = win.getByLabel('When the next tune plays by itself');
    await expect(auto).toHaveValue('180');
    await expect(auto.locator('option')).toHaveText(['Next: by hand', 'Next: when silent', 'Next: after 1:00', 'Next: after 2:00', 'Next: after 3:00', 'Next: after 4:00', 'Next: after 5:00', 'Next: after 7:00', 'Next: after 10:00']);
    await auto.selectOption({ label: 'Next: by hand' });
    await expect(win.locator('.sidp-from').first()).toContainText('the library (Gamma.sid)');
    await expect(row).toContainText('My favourites');
    await expect(row.locator('.sidp-list-at')).toHaveText('1 of 3');
    await expect(win.locator('.sidp-play')).toHaveText('Pause');
    await expect(before).toBeDisabled();
    await expect(before).toHaveAttribute('title', 'This is the first tune of My favourites');
    await expect(next).toHaveAttribute('title', 'The next tune in My favourites: Beta (PageDown)');
    // (the tune that plays is marked in the playlist)
    await expect(tunes('My favourites').nth(0)).toHaveAttribute('aria-current', 'true');
    await next.click();
    await expect(win.locator('.sidp-name')).toHaveText('Beta');
    await expect(row.locator('.sidp-list-at')).toHaveText('2 of 3');
    await expect(win.locator('.sidp-play')).toHaveText('Pause');
    await expect(win.getByRole('timer')).not.toHaveText('0:00', { timeout: 15_000 });
    await expect(tunes('My favourites').nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(before).toHaveAttribute('title', 'The tune before in My favourites: Gamma (PageUp)');
    // another song of the tune stays in the playlist
    await win.getByRole('button', { name: 'The next song' }).click();
    await expect(win.locator('.sidp-song')).toHaveText('Song 2 of 3');
    await expect(row.locator('.sidp-list-at')).toHaveText('2 of 3');
    await next.click();
    await expect(win.locator('.sidp-name')).toHaveText('Alpha');
    await expect(row.locator('.sidp-list-at')).toHaveText('3 of 3');
    await expect(next).toBeDisabled();
    await expect(next).toHaveAttribute('title', 'This is the last tune of My favourites');
    await before.click();
    await expect(win.locator('.sidp-name')).toHaveText('Beta');
    await expect(win.locator('.sidp-song')).toHaveText('Song 1 of 3');
    // PageUp and PageDown do the same
    await win.locator('.sidp-name').click();
    await page.keyboard.press('PageUp');
    await expect(win.locator('.sidp-name')).toHaveText('Gamma');
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageDown');
    await expect(win.locator('.sidp-name')).toHaveText('Alpha');
  });

  await test.step('the minimised player has the two arrows too', async () => {
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(row).toHaveCount(0);
    await expect(next).toBeDisabled();
    await before.click();
    await expect(win.locator('.sg-title')).toHaveText('Beta');
    await expect(win.getByRole('status')).toHaveText('Song 1 of 3');
    await next.click();
    await expect(win.locator('.sg-title')).toHaveText('Alpha');
    // (the strip is as wide as it was: the name, the time and five buttons in a line)
    expect((await win.boundingBox())!.width).toBe(330);
    expect((await win.boundingBox())!.height).toBeLessThan(40);
    await win.getByRole('button', { name: 'Show the whole SID player' }).click();
    await expect(row.locator('.sidp-list-at')).toHaveText('3 of 3');
  });

  await test.step('a tune of the playlist plays it from there; a tune played from its card has the library\'s SIDs behind the arrows', async () => {
    await tunes('My favourites').nth(1).dblclick();
    await expect(win.locator('.sidp-name')).toHaveText('Beta');
    await expect(row.locator('.sidp-list-at')).toHaveText('2 of 3');
    await tab.getByRole('region', { name: 'The playlist My favourites' }).getByRole('button', { name: 'Play Alpha' }).click();
    await expect(win.locator('.sidp-name')).toHaveText('Alpha');
    await expect(row.locator('.sidp-list-at')).toHaveText('3 of 3');
    await tab.getByRole('tab', { name: /^SIDs/ }).click();
    await tab.locator('.lib-card').filter({ hasText: 'Gamma' }).dblclick();
    await expect(win.locator('.sidp-name')).toHaveText('Gamma');
    await expect(row).toContainText('Library');
    await expect(row.locator('.sidp-list-at')).toHaveText(/^[123] of 3$/);
    const at = +(await row.locator('.sidp-list-at').innerText())[0];
    await (at === 3 ? before : next).click();
    await expect(win.locator('.sidp-name')).toHaveText(/^(Alpha|Beta)$/);
    await win.getByRole('button', { name: 'Close the SID player' }).click();
    await expect(win).toHaveCount(0);
  });

  await test.step('the player goes on to the next tune by itself when the tune has been silent for five seconds, up to the last one; by hand it stays', async () => {
    await tab.getByRole('tab', { name: /^Playlists/ }).click();
    await tab.getByRole('region', { name: 'The playlist My favourites' }).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(win.locator('.sidp-name')).toHaveText('Gamma');
    const auto = win.getByLabel('When the next tune plays by itself');
    await expect(auto).toHaveValue('0');
    // by hand: six seconds of the silent tune and it is still the one
    await expect(win.getByRole('timer')).toHaveText(/^0:0[6-9]$/, { timeout: 20_000 });
    await expect(win.locator('.sidp-name')).toHaveText('Gamma');
    await auto.selectOption({ label: 'Next: when silent' });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}').auto)).toBe(-1);
    await expect(win.locator('.sidp-name')).toHaveText('Beta', { timeout: 20_000 });
    await expect(row.locator('.sidp-list-at')).toHaveText('2 of 3');
    await expect(win.locator('.sidp-play')).toHaveText('Pause');
    await expect(win.locator('.sidp-name')).toHaveText('Alpha', { timeout: 20_000 });
    await expect(row.locator('.sidp-list-at')).toHaveText('3 of 3');
    // the last tune of the playlist plays on
    await expect(win.getByRole('timer')).toHaveText(/^0:0[7-9]$/, { timeout: 20_000 });
    await expect(win.locator('.sidp-name')).toHaveText('Alpha');
    await expect(win.locator('.sidp-play')).toHaveText('Pause');
    await auto.selectOption({ label: 'Next: by hand' });
    await win.getByRole('button', { name: 'Close the SID player' }).click();
    await expect(win).toHaveCount(0);
  });

  await test.step('a tune moved to the Recycle Bin in the app leaves the playlist; one whose file is taken away by hand stays in it, struck out', async () => {
    rmSync(join(lib, 'SIDs', 'Gamma.sid'));
    await tab.getByRole('button', { name: 'Read the library again' }).click();
    await tab.getByRole('tab', { name: /^Playlists/ }).click();
    await expect.poll(() => names('My favourites')).toEqual(['Gamma', 'Beta', 'Alpha']);
    await expect(tunes('My favourites').nth(0)).toHaveClass(/gone/);
    await expect(tunes('My favourites').nth(0)).toContainText('its file is not in the library\'s SIDs any more');
    await expect(tunes('My favourites').nth(0).getByRole('button', { name: 'Play Gamma' })).toBeDisabled();
    // the playlist plays the tunes that are there
    await tab.getByRole('region', { name: 'The playlist My favourites' }).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(win.locator('.sidp-name')).toHaveText('Beta');
    await expect(row.locator('.sidp-list-at')).toHaveText('1 of 2');
    await win.getByRole('button', { name: 'Close the SID player' }).click();
    await tunes('My favourites').nth(0).getByRole('button', { name: 'Take Gamma out of the playlist' }).click();
    await expect.poll(() => names('My favourites')).toEqual(['Beta', 'Alpha']);
  });
});

test('what another program held open when Mimir started is not taken for gone: a SID keeps what library.json says of it, and a new playlist comes beside those there are', async ({ page, userData }) => {
  const lib = join(userData, 'library'), lists = join(lib, 'playlists.json'), index = join(lib, 'library.json'), sid = join(lib, 'SIDs', 'Title.sid');
  const tab = page.locator('.lib-tab'), playlists = tab.getByRole('tab', { name: /^Playlists/ }), options = tab.getByRole('listbox', { name: 'Playlists' }).getByRole('option');
  const names = (file: string, key: string) => (JSON.parse(readFileSync(file, 'utf8')) as Record<string, { name: string }[]>)[key].map(x => x.name);
  mkdirSync(join(lib, 'SIDs'), { recursive: true });
  const bytes = makePsid(new Uint8Array([0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Title');
  writeFileSync(sid, bytes);
  writeFileSync(index, libraryIndexJson([{ kind: 'sid', file: 'Title.sid', name: 'Title of a game', added: 1, hash: libraryHash(bytes), from: { text: 'Game' } }]));
  writeFileSync(lists, playlistsJson([{ name: 'One', tunes: [] }, { name: 'Two', tunes: [] }]));
  // (open for that program alone: libuv's O_EXLOCK, no sharing on Windows)
  const held = [lists, sid].map(f => openSync(f, constants.O_RDONLY | 0x10000000));
  try {
    // (the library is listed as the window loads, and that listing is kept)
    await page.reload();
    await waitForListing(page);
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(tab.locator('.lib-card')).toHaveCount(0);
    await playlists.click();
    await expect(playlists).toHaveText('Playlists ?');
    await expect(tab).toContainText('The playlists cannot be read now: another program has playlists.json open.');
    await expect(tab).not.toContainText('No playlists yet');
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'library-playlists-held.png') });
    await tab.getByLabel('The new playlist\'s name').fill('Three');
    await tab.getByRole('button', { name: 'New playlist' }).click();
    await expect(toast(page, 'The playlists cannot be read now: another program has playlists.json open. Try again in a moment')).toBeVisible();
  } finally { held.forEach(fd => closeSync(fd)); }
  expect([names(index, 'items'), names(lists, 'playlists')]).toEqual([['Title of a game'], ['One', 'Two']]);
  await tab.getByRole('button', { name: 'Try again' }).click();
  await expect(options).toHaveText(['One0', 'Two0']);
  await tab.getByRole('button', { name: 'New playlist' }).click();
  await expect(options).toHaveText(['One0', 'Two0', 'Three0']);
  expect(names(lists, 'playlists')).toEqual(['One', 'Two', 'Three']);
  await tab.getByRole('tab', { name: /^SIDs/ }).click();
  await expect(tab.locator('.lib-card')).toContainText(['Title of a game']);
  await expect(tab.locator('.lib-card')).toContainText(['Game']);
});
