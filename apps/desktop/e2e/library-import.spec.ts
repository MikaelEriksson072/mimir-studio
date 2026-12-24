/* Import in the Library tab (spec 10.6). The user: "Lägg till Import knapp i library, importerar alla type som library
 * supportrar." Files that say what they are go straight in; plain bytes are asked about; what the library has is not
 * put in it again. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePsid, picture, writePicture } from '@mimir/core';
import { appDir, expect, test } from './fixtures';
import { stubDialogs, toast, waitForListing } from './helpers';

test('Import puts files of every kind in the library, and asks what plain bytes are', async ({ app, page, userData }) => {
  const from = join(userData, 'found'), lib = join(userData, 'library');
  mkdirSync(from, { recursive: true });
  const put = (name: string, b: Uint8Array) => { writeFileSync(join(from, name), b); return join(from, name); };
  const n = (k: number, f: (i: number) => number) => Uint8Array.from({ length: k }, (_, i) => f(i) & 255);
  const files = {
    sid: put('Commando.sid', makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Commando theme')),
    kla: put('title.kla', writePicture('koala', picture({ mc: true, bitmap: n(8000, i => i * 7), screen: n(1000, i => i), color: n(1000, i => i), bg: 6 }))),
    font: put('font.64c', n(2050, i => (i < 2 ? i * 0x38 : i * 5))),
    hero: put('hero_sprites.bin', n(256, i => i * 3)),
    bars: put('bars.bin', n(16, i => i)),
    text: put('readme.txt', n(16, i => i)),
    vsf: join(appDir, '..', '..', 'fixtures', 'vsf'),
  };
  const vsf = existsSync(files.vsf) ? readdirSync(files.vsf).filter(f => f.endsWith('.vsf')).map(f => join(files.vsf, f))[0] : undefined;
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  const tab = page.locator('.lib-tab'), cards = tab.locator('.lib-card'), button = tab.getByRole('button', { name: 'Import…' }), dialog = page.getByRole('dialog', { name: 'Import to the library' });

  await test.step('files that say what they are go in at once', async () => {
    await stubDialogs(app, { open: [files.sid, files.kla, files.font, ...(vsf ? [vsf] : [])] });
    await button.click();
    await expect(toast(page, /^Imported to the library: 1 SID tune, 1 charset, 1 bitmap/)).toBeVisible();
    await expect(cards).toHaveCount(vsf ? 4 : 3);
    await expect(cards.filter({ hasText: 'Commando theme' })).toBeVisible();
    expect(readFileSync(join(lib, 'SIDs', 'Commando.sid'))).toEqual(readFileSync(files.sid));
    expect(readFileSync(join(lib, 'Bitmaps', 'title.kla'))).toEqual(readFileSync(files.kla));
    expect(readFileSync(join(lib, 'Chars', 'font.64c'))).toEqual(readFileSync(files.font));
    if (vsf) expect(readdirSync(join(lib, 'Snapshots'))).toHaveLength(1);
  });

  await test.step('plain bytes are guessed at and asked about; the same file is not put in again, another kind of file is said', async () => {
    await stubDialogs(app, { open: [files.hero, files.bars, files.sid, files.text] });
    await button.click();
    await expect(dialog.getByLabel('What hero_sprites.bin is')).toHaveValue('sprites');
    await expect(dialog.getByLabel('What bars.bin is')).toHaveValue('colours');
    await expect(dialog).toContainText('1 other file says it and goes in too.');
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'library-import.png') });
    await dialog.getByLabel('What bars.bin is').selectOption('tables');
    await expect(dialog.getByRole('listitem').filter({ hasText: 'bars.bin' })).toContainText('16 bytes');
    await dialog.getByRole('button', { name: 'Import 3 files' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, /^Imported to the library: 1 sprite set, 1 table\. In the library already: Commando\.sid\. Not imported: readme\.txt/)).toBeVisible();
    expect(readFileSync(join(lib, 'Sprites', 'hero_sprites.spr'))).toHaveLength(256);
    expect(readFileSync(join(lib, 'Tables', 'bars.bin'))).toHaveLength(16);
  });

  await test.step('in a kind\'s list plain bytes are that kind, and one file alone is shown', async () => {
    await tab.getByRole('tab', { name: /^Colour tables/ }).click();
    await stubDialogs(app, { open: [files.bars] });
    await button.click();
    await expect(toast(page, 'Imported to the library: 1 colour table')).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(tab.locator('.lib-show-name')).toHaveText('bars');
    await expect(tab.locator('.lib-show')).toContainText('an imported file');
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'library-imported.png') });
  });

  await test.step('Cancel in the dialog puts nothing in', async () => {
    await tab.getByRole('tab', { name: /^All/ }).click();
    const was = await cards.count();
    await stubDialogs(app, { open: [files.hero] });
    await button.click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(cards).toHaveCount(was);
  });
});
