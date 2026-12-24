/* Pack a file over the work (Smart attach on a source opens it): PRGs or a Kick Assembler source packed with Brokkr as
 * they are, without a project or the analysis; the packed file goes next to what was packed. The files are copies in
 * the test's folder. */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { fromFileMenu, stubDialogs, waitForListing } from './helpers';

/** Pack a file, opened by Smart attach with the source at `path` */
async function openPack(app: ElectronApplication, page: Page, path: string): Promise<void> {
  writeFileSync(path, 'BasicUpstart2(start)\nstart:\n  inc $d020\n  jmp start\n');
  await waitForListing(page);
  await stubDialogs(app, { open: [path] });
  await fromFileMenu(page, 'Smart attach…');
  await expect(page.getByRole('heading', { name: 'Pack a file' })).toBeVisible();
}

test('pack a PRG as it is', async ({ workDir: work, app, page }) => {
  const prg = join(work, 'raster-demo.prg');
  copyFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg'), prg);
  await openPack(app, page, join(work, 'my border.asm'));
  const settings = page.getByLabel('Pack settings');

  await stubDialogs(app, { open: [prg] });
  // (enabled once the source is assembled)
  await page.getByRole('button', { name: 'PRG files…' }).click({ timeout: 60_000 });
  const files = page.getByRole('list', { name: 'Files to pack' });
  await expect(files).toContainText('raster-demo.prg $0801–$37ff');
  await expect(files).toContainText('BASIC line: SYS 2064 ($0810)');
  // self-extracting, started with the SYS of its BASIC line; no folder to choose: it goes next to the file
  await expect(settings.locator('#pack-start')).toHaveValue('sys');
  await expect(settings.getByLabel('Folder', { exact: true })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Choose…' })).toHaveCount(0);
  await expect(settings.getByLabel('Brokkr command')).toContainText('sfx');

  await settings.getByRole('button', { name: 'Pack', exact: true }).click();
  const card = settings.getByRole('status', { name: 'Packed file' });
  await expect(card).toContainText('raster-demo-brokkr.prg', { timeout: 120_000 });
  await expect(card).toContainText(/\d+ bytes packed to \d+/);
  const packed = readFileSync(join(work, 'raster-demo-brokkr.prg'));
  expect([packed[0], packed[1]]).toEqual([0x01, 0x08]);
  expect(packed.length).toBeLessThan(readFileSync(prg).length);

  // a range of it, and back to the work
  await page.getByRole('tab', { name: 'Address ranges' }).click();
  await expect(page.getByLabel('Ranges to pack')).toHaveValue('$0801-$37ff');
  await page.getByRole('button', { name: 'Back to the work' }).click();
  await expect(page.getByRole('heading', { name: 'Pack a file' })).toBeHidden();
});

test('assemble a Kick Assembler source and pack the PRG it makes', async ({ workDir: work, app, page }) => {
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'needs KickAss.jar');
  const source = join(work, 'my border.asm');
  await openPack(app, page, source);
  await expect(page.getByRole('list', { name: 'Files to pack' })).toContainText('my border.prg $0801', { timeout: 60_000 });
  expect(existsSync(join(work, 'out', 'my border.prg'))).toBe(true);

  const settings = page.getByLabel('Pack settings');
  await settings.getByRole('button', { name: 'Pack', exact: true }).click();
  await expect(settings.getByRole('status', { name: 'Packed file' })).toContainText('my border-brokkr.prg', { timeout: 120_000 });
  expect(existsSync(join(work, 'my border-brokkr.prg'))).toBe(true);

  // a source that does not assemble says why
  writeFileSync(source, 'start:\n  lda unknown_label\n');
  await settings.getByRole('button', { name: 'Pack', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('KickAss.jar could not assemble my border.asm');
  await expect(page.getByRole('list', { name: 'Kick Assembler problems' })).toContainText("Unknown symbol 'unknown_label'");
});
