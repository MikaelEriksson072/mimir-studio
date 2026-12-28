/* A block of music moved in memory (spec 10.7, Flytta musiken): from the line over it (⇄ Move…) and from the Inspector, to
 * a place chosen in a map of what the program has in memory; and music put in by Insert block at another place than the
 * one it is made for. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePsid, parsePsid } from '@mimir/core';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
/** a tune of a few bytes: play writes the notes of its table one after the other */
const DATA = (hi: number) => [0x4c, 0x06, hi, 0x4c, 0x0c, hi, 0xa9, 0, 0x8d, 0x23, hi, 0x60, 0xac, 0x23, hi, 0xb9, 0x24, hi, 0x8d, 1, 0xd4, 0xee, 0x23, hi, 0xc0, 3, 0xd0, 5, 0xa9, 0, 0x8d, 0x23, hi, 0x60, 0xea, 0, 0x10, 0x11, 0x12, 0x10];
const SID = makePsid(Uint8Array.from(DATA(0x10)), 0x1000, 0x1000, 0x1003, 'Tune');

const SOURCE = [
  '.var tune = LoadSid("tune.sid")',
  '* = tune.location "tune"',
  '// @block music init=$1000 play=$1003',
  'tune_data:',
  '        .fill tune.size, tune.getData(i)',
  '// @end',
  '',
  '* = $0810 "Program"',
  'start:  lda #0',
  '        jsr tune.init',
  'wait:   lda $d012',
  '        bne wait',
  '        jsr $1003',
  '        inc $4000',
  '        jmp wait',
  '',
  '* = $2000',
  '// @block sprite',
  'ship:   .fill 64, 255',
  '// @end',
  '',
].join('\n');

test('music moved in memory: the map of what is there, a free place, an address, the calls by number; Ctrl+Z; the Inspector; Insert block', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'moved');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE); writeFileSync(join(dir, 'tune.sid'), SID);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const d = page.getByRole('dialog', { name: 'Move the music tune' }), at = d.getByRole('textbox', { name: 'Begins at' }), status = d.getByRole('status', { name: 'How it plays there' });
  const map = d.getByRole('slider', { name: 'Memory map' }), move = d.getByRole('button', { name: /^Move/ });
  const undo = async () => { await page.locator('.scr-editor .inputarea').focus(); await page.keyboard.press('Control+z'); };
  /** the middle of the page `n` of the map */
  const onPage = async (n: number) => { const b = (await map.boundingBox())!, k = b.width / 813; return { x: b.x + (44 + ((n & 15) + 0.5) * 48) * k, y: b.y + (13 + ((n >> 4) + 0.4) * 19) * k }; };

  await test.step('the lines over the music and the sprites have Move…', async () => {
    const rows = page.locator('.scr-editor .codelens-decoration');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Move…' })).toHaveCount(2);
    await rows.filter({ hasText: 'Move…' }).first().locator('a', { hasText: 'Move…' }).click();
    await expect(d).toBeVisible();
  });
  await test.step('the map shows what is where, and what is free', async () => {
    await expect(status).toContainText('It is at $1000 now');
    await expect(move).toBeDisabled();
    await expect(d.getByLabel('Legend')).toContainText('the music now');
    await expect(d.getByLabel('Legend')).toContainText('sprites');
    await expect(d.getByRole('group', { name: 'Free places it fits in' }).getByRole('button').first()).toBeVisible();
    const p = await onPage(0x20);
    await page.mouse.move(p.x - 15, p.y);
    await expect(d.getByLabel('What is there')).toContainText('ship, sprites: $2000–$203f');
    await shot(page, 'move-music-now');
  });
  await test.step('over the sprites it cannot be; on a free page it plays the same', async () => {
    const taken = await onPage(0x20), free = await onPage(0x30);
    await page.mouse.click(taken.x, taken.y);
    await expect(at).toHaveValue('$2000');
    await expect(status).toContainText('It would lie over ship, sprites');
    await expect(move).toBeDisabled();
    await page.mouse.click(free.x, free.y);
    await expect(at).toHaveValue('$3000');
    await expect(status).toContainText('It plays exactly the same there');
    await expect(d.getByLabel('What changes')).toContainText('tune_3000.sid');
    await expect(d.getByLabel('Lines that name its old address')).toContainText('jsr $1003 → jsr $3003');
    await shot(page, 'move-music-there');
  });
  await test.step('dragged, stepped with the arrow keys, typed', async () => {
    const a = await onPage(0x30), b = await onPage(0x52);
    await page.mouse.move(a.x - 20 * (await map.boundingBox())!.width / 813, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
    await expect(at).toHaveValue('$5200');
    await map.press('ArrowRight'); await map.press('ArrowDown');
    await expect(at).toHaveValue('$6300');
    await at.fill('$6310');
    await expect(status).toContainText('whole pages');
    await at.fill('4000');
    await expect(status).toContainText('It plays exactly the same there');
    await expect(status).toContainText('The code reads or writes $4000');
    await at.fill('$3000');
    await expect(move).toBeEnabled();
  });
  await test.step('Move: the source, its file; Ctrl+Z moves it back', async () => {
    await move.click();
    await expect(d).toBeHidden();
    await expect(toast(page, 'The music tune is at $3000 now, in tune_3000.sid. Ctrl+Z moves it back')).toBeVisible();
    const want = SOURCE.replace('"tune.sid"', '"tune_3000.sid"').replace('init=$1000 play=$1003', 'init=$3000 play=$3003').replace('jsr $1003', 'jsr $3003');
    await expect.poll(disk).toBe(want);
    const p = parsePsid(new Uint8Array(readFileSync(join(dir, 'tune_3000.sid'))));
    expect([p.location, p.init, p.play, ...p.data]).toEqual([0x3000, 0x3000, 0x3003, ...DATA(0x30)]);
    expect(existsSync(join(dir, 'tune.sid'))).toBe(true);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('from the Inspector too', async () => {
    await page.locator('.scr-editor .view-line', { hasText: 'tune.getData' }).click();
    const rail = page.getByRole('button', { name: 'Inspector', exact: true }), button = page.getByRole('button', { name: 'Move in memory…' });
    if (!await button.isVisible() && await rail.isVisible()) await rail.click();
    await shot(page, 'move-music-inspector');
    await button.click();
    await expect(status).toContainText('It is at $1000 now');
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  });
  await test.step('Insert block: where it is made for is taken, and it is moved as it goes in', async () => {
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    const i = page.getByRole('dialog', { name: 'Insert block' });
    await i.getByRole('radio', { name: 'Music', exact: true }).click();
    await stubDialogs(app, { open: [join(dir, 'tune.sid')] });
    await i.getByRole('radio', { name: 'From a file…' }).check();
    await expect(i.getByLabel('In its way')).toContainText('music: $1000–$1027');
    await i.getByRole('button', { name: 'Insert at…' }).click();
    const w = page.getByRole('dialog', { name: /^Insert the music .* at…$/ }), plays = w.getByRole('status', { name: 'How it plays there' });
    await expect(plays).toContainText('It would lie over');
    await expect(w.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
    await w.getByRole('textbox', { name: 'Begins at' }).fill('$c000');
    await expect(plays).toContainText('It plays exactly the same there');
    await expect(w.getByRole('button', { name: 'Listen to it there' })).toBeVisible();
    await expect(w.getByLabel('What changes')).toContainText('* = $c000');
    await shot(page, 'insert-music-moved');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(w).toBeHidden();
    await expect(i).toBeHidden();
    await expect.poll(disk).toContain('init=$c000 play=$c003');
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });
});
