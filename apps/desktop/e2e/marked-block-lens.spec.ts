/* A marked block with no script has Copy… and Delete… on a line over it too (spec 10.7, Kopiera och ta bort block utan
 * skript): Copy… asks for a name and puts the same lines after the block; Delete… shows who names it, the script that
 * takes its values too, and asks. A block in a script block has no line of its own: its script block's has them. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)',      // 1
  'start:  lda speeds',        // 2
  '        sta $d020',         // 3
  '        rts',               // 4
  '',                          // 5
  '// @block table',           // 6
  'speeds:',                   // 7
  '        .byte 1, 2, 3',     // 8
  '// @end',                   // 9
  '',                          // 10
  '// @script double',         // 11
  '// @in  data = speeds',     // 12
  '// @out data = fast',       // 13
  '// @block data',            // 14
  'fast:',                     // 15
  '        .byte 2, 4, 6',     // 16
  '// @end',                   // 17
  '// @endscript',             // 18
  '',                          // 19
  '// @block fill',            // 20
  '        .fill 8, 0',        // 21
  '// @end',                   // 22
  '',
].join('\n');

test('a marked block with no script copied and deleted from the line over it; Ctrl+Z', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'marked');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const rows = page.locator('.scr-editor .codelens-decoration');
  // (the lines over the blocks in the order they stand, those of a script block among them)
  const lens = async (nth: number, name: string) => {
    const tops = await rows.evaluateAll(els => els.map(e => e.getBoundingClientRect().top));
    const order = tops.map((t, i) => [t, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    await rows.nth(order[nth]).locator('a', { hasText: name }).click();
  };
  const undo = async () => { await page.locator('.scr-editor .inputarea').focus(); await page.keyboard.press('Control+z'); };

  await test.step('a line over each block with no script, and one for the script block with the block in it', async () => {
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Delete…' })).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Edit…' })).toHaveCount(1);
    await expect(rows.filter({ hasNotText: 'Edit…' }).first()).toHaveText(/^⧉ Copy…\s*\|\s*✕ Delete…$/);
    await shot(page, 'marked-block-lens');
  });

  await test.step('Copy…: a name in use refused, the one offered taken with Enter; the copy after the block; Ctrl+Z', async () => {
    await lens(0, 'Copy…');
    const d = page.getByRole('dialog', { name: 'Copy the table block speeds' }), name = d.getByLabel('Name of the copy', { exact: true });
    await expect(name).toHaveValue('speeds_2');
    await expect(name).toBeFocused();
    await shot(page, 'marked-block-copy');
    await name.fill('start');
    await expect(d.getByRole('alert')).toHaveText('the sources have the name start already (main.asm line 2)');
    await expect(d.getByRole('button', { name: 'Copy', exact: true })).toBeDisabled();
    await name.fill('speeds_2');
    await name.press('Enter');
    await expect(d).toBeHidden();
    const want = SOURCE.split('\n');
    want.splice(9, 0, '', '// @block table', 'speeds_2:', '        .byte 1, 2, 3', '// @end');
    await expect.poll(disk).toBe(want.join('\n'));
    await expect(toast(page, 'The table block speeds is copied: speeds_2 (main.asm line 11). Ctrl+Z takes it out')).toBeVisible();
    await expect(rows).toHaveCount(4);
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });

  await test.step('Delete…: its lines, the code that names it, the script that takes its values; Cancel leaves it, Delete takes it, Ctrl+Z puts it back', async () => {
    await expect(rows).toHaveCount(3);
    await lens(0, 'Delete…');
    const d = page.getByRole('dialog', { name: 'Delete the table block speeds?' });
    await expect(d).toContainText('main.asm lines 6–10: the block and its marks, which define speeds.');
    await expect(d.getByRole('list', { name: 'References' }).getByRole('listitem')).toHaveText(['main.asm:2start:  lda speeds']);
    await expect(d.getByRole('note')).toHaveText('The script block double (main.asm line 11) takes its values from this block: it cannot run again without it.');
    await expect(d.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await shot(page, 'marked-block-delete');
    await d.getByRole('button', { name: 'Cancel' }).click();
    expect(disk()).toBe(SOURCE);
    await lens(0, 'Delete…');
    await d.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(disk).toBe(SOURCE.split('\n').filter((_, i) => i < 5 || i >= 10).join('\n'));
    await expect(toast(page, 'The table block speeds is deleted (main.asm lines 6–10): main.asm line 2 still names speeds. Ctrl+Z puts it back')).toBeVisible();
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });

  await test.step('a block with no label: its copy gets one, and it is deleted at the end of the source', async () => {
    await expect(rows).toHaveCount(3);
    await lens(2, 'Copy…');
    const d = page.getByRole('dialog', { name: 'Copy the fill block' });
    await expect(d.getByLabel('Name of the copy', { exact: true })).toHaveValue('fill');
    await d.getByLabel('Name of the copy', { exact: true }).fill('zeros');
    await d.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect.poll(disk).toBe(`${SOURCE}\n// @block fill\nzeros:\n        .fill 8, 0\n// @end\n`);
    await expect(rows).toHaveCount(4);
    await lens(3, 'Delete…');
    const del = page.getByRole('dialog', { name: 'Delete the fill block zeros?' });
    await expect(del.getByRole('status')).toHaveText('Nothing else in the sources names zeros: the program does not miss it.');
    await del.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(async () => disk().trimEnd()).toBe(SOURCE.trimEnd());
  });
});

const PLACED = [
  'BasicUpstart2(start)',                                          // 1
  'start:  rts',                                                   // 2
  '',                                                              // 3
  '// ---- Sprites · spr_2000 · $2000-$203f (64 bytes) --------',  // 4
  '// @block sprite',                                              // 5
  '.pc = $2000 "Sprites"',                                         // 6
  'spr_2000:',                                                     // 7
  '        .fill 64, 1',                                           // 8
  '// @end',                                                       // 9
  '',                                                              // 10
  'more:   .byte 7',                                               // 11
  '.pc = $2050 "Next"',                                            // 12
  'next:   .byte 8',                                               // 13
  '',
].join('\n');

test('a block at an address of its own, as the re-assembler writes it: the copy without the address, no room for it said; deleted with the address left for what follows', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'placed');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, PLACED);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const lens = (name: string) => page.locator('.scr-editor .codelens-decoration a', { hasText: name });
  await lens('Copy…').click();
  const d = page.getByRole('dialog', { name: 'Copy the sprite block spr_2000' });
  await expect(d.getByLabel('Name of the copy', { exact: true })).toHaveValue('spr_2000_2');
  await expect(d).toContainText('The block\'s line .pc = $2000 "Sprites" is not copied, as two blocks cannot be at one address.');
  await d.getByRole('button', { name: 'Copy', exact: true }).click();
  const want = PLACED.split('\n');
  want.splice(9, 0, '', '        .align $40', '// @block sprite', 'spr_2000_2:', '        .fill 64, 1', '// @end');
  await expect.poll(disk).toBe(want.join('\n'));
  await expect(toast(page, /The sprite block spr_2000 is copied: spr_2000_2 \(main\.asm line 11\)\. The program does not assemble with it there: .*Move the copy to where there is room, or Ctrl\+Z takes it out/)).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(disk).toBe(PLACED);
  await expect(lens('Delete…')).toHaveCount(1);
  await lens('Delete…').click();
  const del = page.getByRole('dialog', { name: 'Delete the sprite block spr_2000?' });
  await expect(del.getByRole('note')).toHaveText('Line 6 (its address) stays: it says where what comes after the block goes.');
  await del.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(disk).toBe(PLACED.split('\n').filter((_, i) => i < 3 || i === 5 || i >= 9).join('\n'));
  await expect(page.locator('.scr-check')).toContainText('Ready');
});
