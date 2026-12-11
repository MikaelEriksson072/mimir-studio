/* A project (or the work without one) opened again from the start screen has the disk it had mounted again (spec
 * 13.5t), in the real Electron app: the disk its file was opened from in drive 8, the file tied to it as it was, also
 * after a restart, after another disk was mounted in its place, and when the image is gone. */
import { copyFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { closeApp, expect, launchApp, repoDir, test } from './fixtures';
import { fromFileMenu, inProject as inTable, openSection, stubDialogs, toast, waitForListing } from './helpers';

const diskFiles = (page: Page, name: string) => page.getByRole('list', { name: `Files on ${name}` });
const inProject = (page: Page, name: string) => diskFiles(page, name).locator('[role="listitem"][aria-current="true"]');

test('a project opened from the start screen has its disk mounted again', async ({ workDir: work, userData, app, page }) => {
  const own = join(work, 'mimir-demo.d64'), other = join(work, 'kernal-load.d64');
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), own);
  copyFileSync(join(repoDir, 'fixtures/d64/kernal-load.d64'), other);
  const file = join(work, 'disky', 'disky.mimir.json');
  const saved = () => JSON.parse(readFileSync(file, 'utf8')) as { media?: { disks?: string[]; disk?: number }; files: { name: string; from?: { disk?: string; track?: number; sector?: number } }[] };
  await waitForListing(page);

  await test.step('a file opened from a mounted disk: the work keeps the disk, and the file where it came from', async () => {
    await stubDialogs(app, { open: [own] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await openSection(page, 'Disk');
    await diskFiles(page, 'mimir-demo.d64').getByRole('listitem').filter({ hasText: 'RASTER DEMO' }).click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg at $0801')).toBeVisible();
    await waitForListing(page);
    await expect(inProject(page, 'mimir-demo.d64')).toHaveText(/RASTER DEMO/);
  });

  await test.step('the work without a project, gone on with from the start screen, has the disk back', async () => {
    await page.getByRole('button', { name: 'No project' }).click();
    await page.getByRole('menuitem', { name: 'Start screen' }).click();
    await page.getByRole('button', { name: 'Continue with the work without a project' }).click();
    await waitForListing(page);
    await expect(toast(page, 'Mounted again, as the project had it: mimir-demo.d64 in drive 8')).toBeVisible();
    await openSection(page, 'Disk');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    // the file is the disk's again: the Explorer marks it
    await expect(inProject(page, 'mimir-demo.d64')).toHaveText(/RASTER DEMO/);
  });

  await test.step('a project made of it has them in its project file', async () => {
    await page.keyboard.press('Control+s');
    const dialog = page.getByRole('dialog', { name: 'Create a project from this work' });
    await dialog.getByLabel('Name').fill('disky');
    await stubDialogs(app, { open: [work] });
    await dialog.getByRole('button', { name: 'Change…' }).click();
    await dialog.getByRole('button', { name: 'Create project and move the work' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Project disky' })).toBeVisible();
    expect(saved().media).toEqual({ disks: [own], disk: 0 });
    expect(saved().files[0].from).toMatchObject({ disk: own });
  });

  await test.step('another disk mounted in its place is kept as mounted; the project opened again has its own disk in drive 8', async () => {
    await stubDialogs(app, { open: [other] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted kernal-load.d64')).toBeVisible();
    await expect.poll(() => saved().media, { timeout: 10_000 }).toEqual({ disks: [other], disk: 0 });
    await page.getByRole('button', { name: 'Project disky' }).click();
    await page.getByRole('menuitem', { name: 'Close the project (start screen)' }).click();
    await page.getByRole('button', { name: 'Continue with the project disky' }).click();
    await waitForListing(page);
    await expect(toast(page, 'Mounted again, as the project had them: mimir-demo.d64 in drive 8 (kernal-load.d64 mounted with it)')).toBeVisible();
    await openSection(page, 'Disk');
    await expect(page.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    await expect(inProject(page, 'mimir-demo.d64')).toHaveText(/RASTER DEMO/);
    const mounted = page.getByRole('group', { name: 'Disks mounted' }).first().getByRole('button', { name: /^Disk \d/ });
    await expect(mounted).toHaveCount(2);
    await expect(mounted.nth(0)).toHaveAccessibleName('Disk 1: mimir-demo.d64');
    await expect(mounted.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(mounted.nth(1)).toHaveAccessibleName('Disk 2: kernal-load.d64');
    // (both are the project's now, its own in the drive)
    await expect.poll(() => saved().media, { timeout: 10_000 }).toEqual({ disks: [own, other], disk: 0 });
  });

  await test.step('the next start: the project in the list of recent ones opens with its disk, and a disk that is gone is told about', async () => {
    await app.close();
    rmSync(other);
    const again = await launchApp(userData);
    try {
      const page2 = await again.firstWindow();
      await page2.getByRole('button', { name: 'Continue with the project disky' }).click();
      await waitForListing(page2);
      await expect(toast(page2, 'Mounted again, as the project had it: mimir-demo.d64 in drive 8')).toBeVisible();
      await expect(toast(page2, `kernal-load.d64 is not in ${work} any more: the project had it mounted`)).toBeVisible();
      await openSection(page2, 'Disk');
      await expect(page2.locator('.disk-head')).toContainText('"MIMIR DEMO"');
      await expect(inProject(page2, 'mimir-demo.d64')).toHaveText(/RASTER DEMO/);
      // a reloaded window goes on with the project, and its disk
      await page2.reload();
      await waitForListing(page2);
      await openSection(page2, 'Disk');
      await expect(page2.locator('.disk-head')).toContainText('"MIMIR DEMO"');
    } finally {
      await closeApp(again);
    }
  });
});

test('work opened from a tape has the tape in the datasette again, its file tied to it', async ({ workDir: work, app, page }) => {
  const tap = join(work, 'mimir-demo.tap');
  copyFileSync(join(repoDir, 'fixtures/tap/mimir-demo.tap'), tap);
  await waitForListing(page);
  await stubDialogs(app, { open: [tap] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap/)).toBeVisible();
  const table = page.getByRole('table', { name: 'Tape files' });
  await page.locator('.disk-spindle').getByRole('button', { name: 'TapeTool script' }).click();
  await table.getByRole('row', { name: /TinyHeader file/ }).click();
  await expect(toast(page, 'Loaded tinyheader.prg at $0801')).toBeVisible();
  await expect(inTable(table, 4)).toHaveText(['TinyHeader file']);

  await page.getByRole('button', { name: 'No project' }).click();
  await page.getByRole('menuitem', { name: 'Start screen' }).click();
  await page.getByRole('button', { name: 'Continue with the work without a project' }).click();
  await waitForListing(page);
  await expect(toast(page, 'Mounted again, as the project had it: mimir-demo.tap in the datasette')).toBeVisible();
  await openSection(page, 'Tape');
  await page.locator('.disk-spindle').getByRole('button', { name: 'TapeTool script' }).click();
  await expect(inTable(table, 4)).toHaveText(['TinyHeader file']);
});
