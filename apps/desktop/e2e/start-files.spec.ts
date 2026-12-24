/* Disk tools on the start screen: Mimir's file manager (spec 13.5u) over it, before any work is chosen. Closed, the
 * start screen is there again; a file opened in Mimir from it leaves the start screen for the work it opens as. */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { expectFiles, toast, waitForListing } from './helpers';

test.use({ start: 'none' });

const tools = (page: Page) => page.getByRole('button', { name: 'Disk tools…' });
const win = (page: Page) => page.getByRole('dialog', { name: 'Files', exact: true });
const list = (page: Page) => win(page).getByRole('listbox', { name: 'Left side files' });
const row = (page: Page, name: string) => list(page).getByRole('option', { name, exact: true });
const command = (page: Page, name: string) => win(page).getByRole('toolbar', { name: 'File commands' }).getByRole('button', { name });

/** Disk tools, its left side in the folder `dir` */
async function openTools(page: Page, dir: string): Promise<void> {
  await tools(page).click();
  await win(page).getByRole('region', { name: 'Left side' }).getByRole('button', { name: 'Go to a path' }).click();
  const ask = win(page).getByRole('dialog', { name: 'Go to a folder' });
  await ask.getByRole('textbox').fill(dir);
  await ask.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(ask).toBeHidden();
  // (the folder is listed a moment after: until then a command is for the place before it)
  await expect(win(page).getByRole('region', { name: 'Left side' }).getByRole('navigation')).toContainText(basename(dir));
}

test('Disk tools on the start screen opens the file manager, and closing it is back there; a program opened in Mimir from it starts the work', async ({ page, workDir }) => {
  copyFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'), join(workDir, 'raster-demo.prg'));
  writeFileSync(join(workDir, 'notes.pdf'), 'x');

  await test.step('the button is there in place of Pack a file; Files works with no work open', async () => {
    await expect(tools(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pack a file…' })).toHaveCount(0);
    await openTools(page, workDir);
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'start-files.png') });
    await list(page).focus();
    await page.keyboard.press('F7');
    const ask = win(page).getByRole('dialog', { name: 'New folder' });
    await ask.getByRole('textbox').fill('sub');
    await ask.getByRole('button', { name: 'Make it' }).click();
    await expect(ask).toBeHidden();
    await expect(row(page, 'sub')).toBeVisible();
    expect(existsSync(join(workDir, 'sub'))).toBe(true);
  });

  await test.step('what Mimir does not open is said, and Files stays', async () => {
    await row(page, 'notes.pdf').click();
    await command(page, 'Open in Mimir').click();
    await expect(toast(page, /^notes\.pdf is not opened in Mimir: a document/)).toBeVisible();
    await expect(win(page)).toBeVisible();
  });

  await test.step('Esc closes it: the start screen is there again', async () => {
    await list(page).focus();
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
    await expect(page.getByRole('button', { name: 'New project…' })).toBeVisible();
    if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, 'start-screen.png') });
  });

  await test.step('a program: the workspace opens with it analysed', async () => {
    await openTools(page, workDir);
    await row(page, 'raster-demo.prg').click();
    await command(page, 'Open in Mimir').click();
    await expect(toast(page, /Loaded raster-demo\.prg at \$0801/)).toBeVisible({ timeout: 30_000 });
    const overview = page.getByRole('dialog', { name: 'Analysis overview' });
    await expect(overview).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(overview).toBeHidden();
    await waitForListing(page);
    await expectFiles(page, ['raster-demo.prg']);
  });
});

test('a disk opened in Mimir from Disk tools on the start screen is mounted in an empty work', async ({ page, workDir }) => {
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(workDir, 'mimir-demo.d64'));
  await openTools(page, workDir);
  await row(page, 'mimir-demo.d64').click();
  await command(page, 'Open in Mimir').click();
  await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem')).toHaveCount(3);
});

test('a source opened in Mimir from Disk tools on the start screen opens in the Assembler, and its project file as the project', async ({ page, workDir }) => {
  const dir = join(workDir, 'asmdemo');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), '* = $0801 "main"\n        BasicUpstart2(start)\nstart:  inc $d020\n        jmp start\n');
  const shownTab = page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { selected: true });
  await openTools(page, dir);
  await row(page, 'main.asm').click();
  await command(page, 'Open in Mimir').click();
  await expect(toast(page, `asmdemo is an Assembler project now: asmdemo.mimir.json is written in its folder (${dir}), and main.asm is open in it`)).toBeVisible({ timeout: 30_000 });
  await expect(shownTab).toContainText('main.asm');

  await page.locator('.titlebar').getByRole('button', { name: 'Project asmdemo' }).click();
  await page.getByRole('menuitem', { name: 'Close the project (start screen)' }).click();
  await openTools(page, dir);
  await row(page, 'asmdemo.mimir.json').click();
  await command(page, 'Open in Mimir').click();
  await expect(toast(page, `Opened the project asmdemo (${dir})`)).toBeVisible({ timeout: 30_000 });
  await expect(shownTab).toContainText('main.asm');
});
