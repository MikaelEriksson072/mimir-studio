/* A snapshot of the debugger's saved to the library keeps the disks and tapes that were mounted as it was taken (spec
 * 10.6), and has them mounted again as it is opened, with the buttons that change them. The user: "När en snapshot
 * sparas till library, kom då ihåg vad den är mountad ifrån (även om den laddas från tape), och vilka diskar som
 * tillhör programmet. När man laddar en snapshot från library, mountas det rätt". */
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { closeApp, expect, launchApp, repoDir, test } from './fixtures';
import { fromFileMenu, openSection, stubDialogs, toast, waitForListing } from './helpers';

const vice = 'C:/C64/VICE';
const roms = () => { try { return !!process.env.C64_ROMS || readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

type Kept = { name: string; media?: { disks?: string[]; disk?: number; tapes?: string[]; tape?: number; tapePos?: number } };
const kept = (userData: string, name: string) => (JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')) as { items: Kept[] }).items.find(i => i.name === name)?.media;
const bar = (page: Page) => page.getByRole('group', { name: 'Debugging' });
const card = (page: Page, name: string) => page.locator('.lib-tab .lib-card').filter({ hasText: name });
const diskButtons = (page: Page) => page.getByRole('group', { name: 'Disks mounted' }).first().getByRole('button', { name: /^Disk \d/ });

const wholeC64 = async (page: Page) => {
  await page.getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menuitemcheckbox', { name: /whole C64/ }).click();
};
const mount = async (app: ElectronApplication, page: Page, files: string[]) => {
  await stubDialogs(app, { open: files });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
};
/** a snapshot of the Debug going on, named */
const take = async (page: Page, name: string) => {
  await page.keyboard.press('Control+F9');
  await expect(toast(page, /^Snapshot 1 taken at/).last()).toBeVisible();
  await bar(page).getByRole('button', { name: 'Snapshots' }).click();
  const box = page.getByRole('dialog', { name: 'Snapshots' });
  await box.getByRole('button', { name: 'Rename Snapshot 1' }).click();
  await box.getByLabel('Name of Snapshot 1').fill(name);
  await box.getByLabel('Name of Snapshot 1').press('Enter');
  await page.keyboard.press('Escape');
};
const save = async (page: Page, name: string) => {
  await bar(page).getByRole('button', { name: 'Snapshots' }).click();
  await page.getByRole('dialog', { name: 'Snapshots' }).getByRole('button', { name: `Save ${name} to the library` }).click();
  await expect(toast(page, `${name} is saved to the library`)).toBeVisible();
  await page.keyboard.press('Escape');
};
const library = (page: Page) => page.getByRole('tab', { name: 'Library', exact: true }).click();

test('a snapshot of the library has the disks it was taken with mounted again, the right one in drive 8, also after a restart', async ({ app, page, workDir, userData }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const a = join(workDir, 'turn-disk-a.d64'), b = join(workDir, 'turn-disk-b.d64'), other = join(workDir, 'mimir-demo.d64');
  for (const [from, to] of [['turn-disk-a', a], ['turn-disk-b', b], ['mimir-demo', other]]) copyFileSync(join(repoDir, `fixtures/d64/${from}.d64`), to);
  await waitForListing(page);

  await test.step('two disks mounted, the second in drive 8 as the snapshot is taken; the first is in again when it is saved', async () => {
    await mount(app, page, [a, b]);
    await openSection(page, 'Disk');
    await page.getByRole('list', { name: 'Files on turn-disk-a.d64' }).getByRole('listitem').first().click();
    await expect(toast(page, /^Loaded /)).toBeVisible();
    await waitForListing(page);
    await wholeC64(page);
    await page.keyboard.press('Control+F5');
    await expect(bar(page)).toContainText('the whole C64', { timeout: 30_000 });
    await diskButtons(page).nth(1).click();
    await expect(diskButtons(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await take(page, 'Side B');
    await diskButtons(page).nth(0).click();
    await expect(diskButtons(page).nth(0)).toHaveAttribute('aria-pressed', 'true');
    await save(page, 'Side B');
    await expect(toast(page, 'with turn-disk-b.d64 in drive 8 (turn-disk-a.d64 with it)')).toBeVisible();
    expect(kept(userData, 'Side B')).toEqual({ disks: [a, b], disk: 1 });
  });

  await test.step('Debug from it with its program in the window: the disk it was taken with is in drive 8, not the program\'s own', async () => {
    await library(page);
    await card(page, 'Side B').click();
    await expect(page.locator('.lib-show')).toContainText('turn-disk-b.d64 in drive 8 (turn-disk-a.d64 with it)');
    await shot(page, 'library-snapshot-media');
    await card(page, 'Side B').dblclick();
    await expect(toast(page, 'Debugging from Side B: the C64 as the snapshot has it, the disk in a drive')).toBeVisible({ timeout: 30_000 });
    await expect(diskButtons(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+Shift+F5');
  });

  await test.step('another disk and its program in the window: the snapshot takes their place, its disks with it', async () => {
    await mount(app, page, [other]);
    await openSection(page, 'Disk');
    await page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem').filter({ hasText: 'RASTER DEMO' }).click();
    await expect(toast(page, 'Loaded RASTER DEMO.prg')).toBeVisible();
    await waitForListing(page);
    await library(page);
    await card(page, 'Side B').dblclick();
    await expect(toast(page, 'Mounted again, as the snapshot Side B had them: turn-disk-b.d64 in drive 8 (turn-disk-a.d64 mounted with it)')).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, 'Debugging from Side B').last()).toBeVisible({ timeout: 30_000 });
    await expect(diskButtons(page)).toHaveCount(2);
    await expect(diskButtons(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    // (the C64 being debugged has it: a snapshot of it says the same, and the other disk goes in with its button)
    await take(page, 'Again');
    await save(page, 'Again');
    expect(kept(userData, 'Again')).toEqual({ disks: [a, b], disk: 1 });
    await diskButtons(page).nth(0).click();
    await expect(diskButtons(page).nth(0)).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'library-snapshot-media-debug');
  });

  await test.step('after a restart Open as a project mounts them too; a disk that is gone is told about', async () => {
    await app.close();
    rmSync(a);
    const again = await launchApp(userData);
    try {
      const p = await again.firstWindow();
      await p.getByRole('button', { name: /^Continue with/ }).first().click();
      await waitForListing(p);
      await library(p);
      await card(p, 'Side B').click();
      await p.locator('.lib-show').getByRole('button', { name: 'Open as a project' }).click();
      await expect(toast(p, 'Mounted again, as the snapshot Side B had it: turn-disk-b.d64 in drive 8')).toBeVisible({ timeout: 30_000 });
      await expect(toast(p, `turn-disk-a.d64 is not in ${workDir} any more: the snapshot Side B had it mounted`)).toBeVisible();
    } finally { await closeApp(again); }
  });
});

test('a snapshot of a program from tape has its tape in the datasette again, where it stood', async ({ app, page, workDir, userData }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const tap = join(workDir, 'mimir-demo.tap'), other = join(workDir, 'mimir-demo.d64');
  copyFileSync(join(repoDir, 'fixtures/tap/mimir-demo.tap'), tap);
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), other);
  await waitForListing(page);
  await stubDialogs(app, { open: [tap] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted mimir-demo\.tap/)).toBeVisible();
  await page.locator('.disk-spindle').getByRole('button', { name: 'TapeTool script' }).click();
  await page.getByRole('table', { name: 'Tape files' }).getByRole('row', { name: /TinyHeader file/ }).click();
  await expect(toast(page, 'Loaded tinyheader.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await wholeC64(page);
  await page.keyboard.press('Control+F5');
  await expect(bar(page)).toContainText('the whole C64', { timeout: 30_000 });
  await take(page, 'From tape');
  await save(page, 'From tape');
  const was = kept(userData, 'From tape')!;
  expect(was).toMatchObject({ tapes: [tap], tape: 0 });
  // (the tape stands after the program's file, not at its start)
  expect(was.tapePos).toBeGreaterThan(0);

  // a disk takes the tape's place, with its program; the snapshot has the tape back
  await mount(app, page, [other]);
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on mimir-demo.d64' }).getByRole('listitem').filter({ hasText: 'RASTER DEMO' }).click();
  await expect(toast(page, 'Loaded RASTER DEMO.prg')).toBeVisible();
  await waitForListing(page);
  await library(page);
  await card(page, 'From tape').dblclick();
  await expect(toast(page, 'Mounted again, as the snapshot From tape had it: mimir-demo.tap in the datasette')).toBeVisible({ timeout: 30_000 });
  await expect(toast(page, 'Debugging from From tape: the C64 as the snapshot has it, the tape where it stood')).toBeVisible({ timeout: 30_000 });
  await take(page, 'Tape again');
  await save(page, 'Tape again');
  expect(kept(userData, 'Tape again')).toEqual(was);
});
