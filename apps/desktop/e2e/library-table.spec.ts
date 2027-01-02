/* Colour tables and tables (a sine, a curve) in the library (spec 10.6, Färgtabeller och tabeller). The user: "I library,
 * lägg till så man kan spara färg tabeller och sinus tabeller från re-assembler,debuggers och assembler. Dessa skall man
 * kunna klistra in/ladda i assemblern." Added from the re-assembler (the listing's menu, the Inspector, bytes selected),
 * from the debuggers (Memory and the live code: the machine's bytes) and from the Assembler (the editor's menu, the
 * Inspector); shown in the Library tab; put in a source with Insert block, or copied there and pasted. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { asmRunsIn, goTo, headerRow, stubDialogs, toast, waitForListing } from './helpers';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
type Item = { kind: string; file: string; name: string; row?: number; as?: string; from?: { file?: string; start?: number; end?: number } };
const kept = (userData: string) => (JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')) as { items: Item[] }).items;
const bytesOf = (userData: string, folder: string, file: string) => [...readFileSync(join(userData, 'library', folder, file))];
const addDialog = (page: Page) => page.getByRole('dialog', { name: 'Add to library' });
const card = (page: Page, name: string) => page.locator('.lib-tab .lib-card').filter({ has: page.locator('.lib-card-name', { hasText: new RegExp(`^${name}$`) }) });
const add = async (page: Page, name: string, folder: string) => {
  await addDialog(page).getByLabel('Name', { exact: true }).fill(name);
  await addDialog(page).getByRole('button', { name: 'Add to library' }).click();
  // (by its name: the message of the one before, in the same folder, is still up, and the dialog is gone before the file is there)
  await expect(toast(page, new RegExp(`^Added to the library: ${folder}\\\\.*\\b${name}\\b`)).last()).toBeVisible();
  await expect(addDialog(page)).toBeHidden();
};

test('colour tables and a sine go into the library from the listing, the Inspector, Memory and the live code of the debugger', async ({ page, userData }) => {
  await waitForListing(page);
  await page.keyboard.press('Control+j');
  const dialog = addDialog(page);

  await test.step('the listing: a colour table\'s right-click menu; its colours played, so many a frame', async () => {
    await goTo(page, 'colors_0939');
    await headerRow(page, '0939').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to library (Colour tables)…' }).click();
    await expect(dialog.getByRole('radio', { name: 'A colour table' })).toBeChecked();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('colors_0939');
    await expect(dialog.getByRole('group', { name: 'The table: the colours played' })).toBeVisible();
    await dialog.getByLabel('Colours a frame').fill('8');
    await expect(dialog).toContainText('2 frames of 8 colours');
    // (nothing is debugged: only the program's bytes)
    await expect(dialog.getByRole('radiogroup', { name: 'Its bytes' })).toHaveCount(0);
    await shot(page, 'libtable-add-colours');
    await add(page, 'Bars', 'Colour tables');
    const i = kept(userData).find(x => x.name === 'Bars')!;
    expect(i).toMatchObject({ kind: 'colours', row: 8, from: { start: 0x939, end: 0x949 } });
    expect(bytesOf(userData, 'Colour tables', i.file)).toHaveLength(16);
  });

  await test.step('the Inspector: the sine at the cursor, as its curve', async () => {
    await goTo(page, 'sine_09b5');
    await page.locator('aside.insp-col').getByRole('button', { name: 'Add to library' }).click();
    await expect(dialog.getByRole('radio', { name: 'A table of values (a sine, a curve)' })).toBeChecked();
    await expect(dialog.getByRole('img', { name: 'The table: 256 bytes, $5c to $fc' })).toBeVisible();
    await shot(page, 'libtable-add-sine');
    await add(page, 'Sine', 'Tables');
    const i = kept(userData).find(x => x.name === 'Sine')!;
    expect(i).toMatchObject({ kind: 'tables', from: { start: 0x9b5, end: 0xab5 } });
    const b = bytesOf(userData, 'Tables', i.file);
    expect([b.length, b[0], b[64], b[192]]).toEqual([256, 172, 252, 92]);
  });

  await test.step('the debugger: Memory\'s bytes are the machine\'s, also where the program has none; a listing\'s table has both', async () => {
    await page.keyboard.press('Control+F5');
    await expect(page.getByRole('group', { name: 'Debugging' })).toBeVisible();
    await page.getByRole('tab', { name: 'Memory' }).click();
    const command = async (c: string) => { await page.getByLabel('Monitor command').fill(c); await page.getByLabel('Monitor command').press('Enter'); };
    await command('m 0939 0940');
    await page.locator('.monv').getByRole('button', { name: 'Add to library…' }).click();
    await expect(dialog.getByRole('radio', { name: /^As the debugged machine has them now/ })).toBeChecked();
    await add(page, 'Live bars', 'Colour tables');
    expect(kept(userData).find(x => x.name === 'Live bars')).toMatchObject({ kind: 'colours', from: { start: 0x939, end: 0x941 } });
    // (the zero page: no file has it)
    await command('m 0002 0021');
    await page.locator('.monv').getByRole('button', { name: 'Add to library…' }).click();
    await expect(dialog).toContainText('from the memory of the machine being debugged');
    await dialog.getByRole('radio', { name: 'A table of values (a sine, a curve)' }).check();
    await add(page, 'Zero page', 'Tables');
    expect(bytesOf(userData, 'Tables', kept(userData).find(x => x.name === 'Zero page')!.file)).toHaveLength(32);
  });

  await test.step('the live code: the bytes of its lines', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    const live = page.getByRole('region', { name: 'Live code' });
    await live.locator('tr.at-pc').click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Add the \d bytes? to the library as a table…/ }).click();
    await expect(dialog.getByLabel('Taken from')).not.toHaveValue('');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Debugging' })).toHaveCount(0);
  });

  await test.step('the Library tab: a card of each with its picture; the one picked is played, and what it is can be changed', async () => {
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(page.locator('.lib-tab .lib-card')).toHaveCount(4);
    await expect(card(page, 'Bars')).toContainText('2 frames of 8 colours');
    await card(page, 'Bars').click();
    const detail = page.locator('.lib-detail');
    await expect(detail.getByRole('group', { name: 'Bars: the colours played' })).toBeVisible();
    await shot(page, 'libtable-tab-colours');
    await detail.getByLabel('Colours a frame').fill('4');
    await expect(detail).toContainText('4 frames of 4 colours');
    await expect.poll(() => kept(userData).find(x => x.name === 'Bars')!.row).toBe(4);
    await detail.getByLabel('Colours a frame').fill('');
    await expect.poll(() => kept(userData).find(x => x.name === 'Bars')!.row).toBeUndefined();
    await card(page, 'Sine').click();
    await expect(detail.getByRole('img', { name: 'Sine: 256 bytes, $5c to $fc' })).toBeVisible();
    // (no Assembler project is open: its lines are copied, not inserted)
    await expect(detail.getByRole('button', { name: 'Insert in the source…' })).toHaveCount(0);
    await expect(detail.getByRole('button', { name: 'Copy as source' })).toBeVisible();
    await shot(page, 'libtable-tab-sine');
  });
});

test.describe('in an Assembler project', () => {
  test.use({ start: 'none' });

  test('the Assembler\'s tables go into the library, from its lines and from its debugger, and come back with Insert block or pasted', async ({ app, page, workDir, userData }) => {
    const dir = join(workDir, 'tables'), file = join(dir, 'main.asm');
    mkdirSync(dir);
    writeFileSync(file, ['BasicUpstart2(start)', 'start:', '  lda #5', '  sta speeds', '  rts', '', '// @block table colours=4', 'bars:', '  .byte 6, 14, 3, 1', '  .byte 1, 3, 14, 6', '// @end', '', 'rows:', '  .word $0400, $0428', '  .word $0450, $0478', 'speeds: .byte 20, 30, 40', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    const code = page.locator('.scr-editor .view-lines'), dialog = addDialog(page), insert = page.getByRole('dialog', { name: 'Insert block' });
    const line = (t: string) => code.locator('.view-line', { hasText: t }).first();
    // (Monaco's menu: the item under the pointer, Enter; it takes no click Playwright makes)
    const menu = async (name: string) => { const i = page.getByRole('menuitem', { name }); await i.hover(); await page.keyboard.press('Enter'); await expect(i).toHaveCount(0); };
    const disk = () => readFileSync(file, 'utf8');

    await test.step('a block of colours, from the Inspector: its frames as its mark says', async () => {
      // (the inspector is folded in an Assembler project until it is opened)
      const rail = page.getByRole('button', { name: 'Inspector', exact: true }), button = page.locator('.inspector').getByRole('button', { name: 'Add to library' });
      await expect(async () => {
        await line('@block table').click();
        if ((await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
        await expect(button).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await button.click();
      await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('bars');
      await expect(dialog.getByLabel('Colours a frame')).toHaveValue('4');
      await add(page, 'bars', 'Colour tables');
      const i = kept(userData).find(x => x.name === 'bars')!;
      expect(i).toMatchObject({ kind: 'colours', row: 4, from: { file: 'main.asm' } });
      expect(bytesOf(userData, 'Colour tables', i.file)).toEqual([6, 14, 3, 1, 1, 3, 14, 6]);
    });

    await test.step('the lines selected, from the editor\'s menu: words', async () => {
      await line('rows:').click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
      await line('$0428').click({ button: 'right' });
      await menu('Add table to the library…');
      await expect(dialog).toBeVisible();
      await shot(page, 'libtable-asm-add');
      await expect(dialog.getByRole('radio', { name: 'Words' })).toBeChecked();
      await expect(dialog).toContainText('4 words, $0400 to $0478');
      await add(page, 'rows', 'Tables');
      expect(kept(userData).find(x => x.name === 'rows')).toMatchObject({ kind: 'tables', as: 'words' });
    });

    await test.step('while it is debugged: the table as the program has changed it', async () => {
      await asmRunsIn(page, 'memory');
      await line('speeds: .byte').click();
      await page.keyboard.press('F8');
      const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
      await expect(status).toContainText('main.asm line 3');
      await page.keyboard.press('F8');
      await expect(status).toContainText('main.asm line 4');
      await page.keyboard.press('F8');
      await expect(status).toContainText('main.asm line 5');
      await line('speeds: .byte').click();
      await line('speeds: .byte').click({ button: 'right' });
      await menu('Add table to the library…');
      await expect(dialog).toBeVisible();
      await shot(page, 'libtable-asm-add');
      await expect(dialog.getByRole('radio', { name: 'As the program has them' })).toBeChecked();
      await dialog.getByRole('radio', { name: 'As the debugged machine has them now' }).check();
      await dialog.getByRole('radio', { name: 'A table of values (a sine, a curve)' }).check();
      await shot(page, 'libtable-asm-live');
      await add(page, 'speeds', 'Tables');
      expect(bytesOf(userData, 'Tables', kept(userData).find(x => x.name === 'speeds')!.file)).toEqual([5, 30, 40]);
      await page.getByRole('button', { name: 'Stop' }).click();
      await expect(status).toHaveCount(0);
    });

    await test.step('Insert block, opened from the Library: the colour table with its frames; its mark says them', async () => {
      await line('speeds: .byte').click();
      await page.keyboard.press('Control+End');
      await page.getByRole('tab', { name: 'Library', exact: true }).click();
      await card(page, 'bars').click();
      await page.locator('.lib-detail').getByRole('button', { name: 'Insert in the source…' }).click();
      await expect(insert.getByRole('radio', { name: 'Table', exact: true })).toBeChecked();
      await expect(insert.locator('.lib-row[aria-selected="true"]')).toContainText('bars');
      await expect(insert.locator('.lib-row')).toHaveCount(3);
      // (the list keeps its height over the player: its rows can be seen and clicked)
      expect((await insert.getByRole('listbox', { name: 'The library\'s' }).boundingBox())!.height).toBeGreaterThan(90);
      await expect(insert.getByLabel('Name', { exact: false }).last()).toHaveValue('bars_2');
      await shot(page, 'libtable-insert');
      await insert.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect.poll(disk).toMatch(/\/\/ @block table colours=4\nbars_2:\n\s+\.byte .*\n\s+\.byte .*\n\/\/ @end/);
    });

    await test.step('Insert block, Table → From the library: words written as low and high byte tables; colours taken to the editor of colours', async () => {
      await page.keyboard.press('Control+End');
      await page.getByRole('button', { name: 'Insert block' }).click();
      await insert.getByRole('radio', { name: 'Table', exact: true }).click();
      await insert.getByRole('radio', { name: 'From the library' }).check();
      await insert.locator('.lib-row').filter({ hasText: 'bars' }).click();
      await insert.getByRole('button', { name: 'Change or animate the first frame…' }).click();
      await expect(insert.getByRole('listbox', { name: 'Its colours' }).getByRole('option')).toHaveCount(4);
      await insert.getByRole('radio', { name: 'From the library' }).check();
      await insert.locator('.lib-row').filter({ hasText: 'rows' }).click();
      await expect(insert.getByRole('radio', { name: 'Words' })).toBeChecked();
      await insert.getByRole('radio', { name: 'Low/high byte tables' }).check();
      await insert.getByRole('button', { name: 'Insert', exact: true }).click();
      await expect.poll(disk).toMatch(/rows_lo:[\s\S]*rows_hi:/);
      await expect(page.locator('.scr-check')).toContainText('Ready');
    });

    await test.step('Copy as source, pasted in the editor', async () => {
      await page.getByRole('tab', { name: 'Library', exact: true }).click();
      await card(page, 'speeds').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /^Copy as source/ }).click();
      await expect(toast(page, 'Copied speeds as source')).toBeVisible();
      const copied = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n');
      expect(copied).toMatch(/^\/\/ @block table\nspeeds:\n\s+\.byte \$05, \$1e, \$28/);
      await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
      await code.click();
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Control+v');
      await expect.poll(() => disk().match(/^speeds:/gm)?.length).toBe(2);
    });
    expect(readdirSync(join(userData, 'library')).sort()).toEqual(['Colour tables', 'Tables', 'library.json']);
  });
});
