/* A project's file, <name>.mimir (13.10c): Mimir started with one, as Windows does when it is double-clicked, one given to
 * the Mimir that runs, and an older Mimir's .mimir.json, which opens as before and gets the new name when asked to. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeApp, expect, launchApp, repoDir, startAgain, test } from './fixtures';
import { expectFiles, goTo, statusBar, stubDialogs, toast } from './helpers';

/** a project in a folder of its own, its file called `<name><ext>` */
function projectAt(work: string, name: string, prg: string, ext = '.mimir'): string {
  const dir = join(work, name), file = join(dir, name + ext);
  mkdirSync(dir);
  const bytes = readFileSync(join(repoDir, 'fixtures/prg', prg));
  writeFileSync(file, JSON.stringify({
    format: 'mimir-project', version: 1, name,
    files: [{ name: prg, load: bytes.readUInt16LE(0), data: bytes.subarray(2).toString('base64') }],
  }));
  return file;
}

test.use({ start: 'none' });

test('Mimir started with a project file opens it, and one double-clicked while it runs opens in the same window', async ({ workDir: work, userData, app: first }) => {
  await closeApp(first);
  const one = projectAt(work, 'one game', 'raster-demo.prg'), two = projectAt(work, 'two', 'loader-demo.prg');
  const app = await launchApp(userData, { file: one });
  try {
    const page = await app.firstWindow();
    const project = (name: string) => page.locator('.titlebar').getByRole('button', { name: `Project ${name}` });
    await expect(toast(page, `Opened the project one game (${join(work, 'one game')})`)).toBeVisible({ timeout: 30_000 });
    await expect(project('one game')).toBeVisible();

    expect(await startAgain(userData, two)).toBe(0);
    await expect(project('two')).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, `Opened the project two (${join(work, 'two')})`)).toBeVisible();
    expect(app.windows()).toHaveLength(1);

    // the one that is open stays as it is
    expect(await startAgain(userData, two)).toBe(0);
    await expect(toast(page, 'The project two is open already')).toBeVisible();

    // on the start screen too
    await project('two').click();
    await page.getByRole('menuitem', { name: 'Close the project (start screen)' }).click();
    await expect(page.getByRole('button', { name: 'New project…' })).toBeVisible();
    expect(await startAgain(userData, one)).toBe(0);
    await expect(project('one game')).toBeVisible({ timeout: 30_000 });

    // one that is not there is said, and the project open stays
    expect(await startAgain(userData, join(work, 'gone.mimir'))).toBe(0);
    await expect(toast(page, 'gone.mimir')).toBeVisible();
    await expect(project('one game')).toBeVisible();
  } finally { await closeApp(app); }
});

test("an older Mimir's .mimir.json opens and is saved as before, and gets the new name from the project's menu", async ({ workDir: work, app, page }) => {
  const old = projectAt(work, 'older', 'raster-demo.prg', '.mimir.json'), now = join(work, 'older', 'older.mimir');
  await stubDialogs(app, { open: [old] });
  await page.getByRole('button', { name: 'Open project…' }).click();
  await expect(toast(page, 'Opened the project older')).toBeVisible({ timeout: 30_000 });
  await expectFiles(page, ['raster-demo.prg']);
  const label = async (from: string, to: string) => {
    await goTo(page, from);
    await page.keyboard.press('n');
    await page.getByLabel(/^Label at \$/).fill(to);
    await page.getByLabel(/^Label at \$/).press('Enter');
    await expect(statusBar(page)).toContainText(`· ${to}`);
  };
  await label('var_092d', 'sine_pos');
  await expect.poll(() => readFileSync(old, 'utf8')).toContain('sine_pos');
  expect(existsSync(now)).toBe(false);

  const menu = page.locator('.titlebar').getByRole('button', { name: 'Project older' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Rename the project file to older.mimir (it is older.mimir.json)' }).click();
  await expect(toast(page, 'The project file is older.mimir now')).toBeVisible();
  expect([existsSync(old), existsSync(now)]).toEqual([false, true]);
  await label('sine_pos', 'wave_pos');
  await expect.poll(() => readFileSync(now, 'utf8')).toContain('wave_pos');
  expect(existsSync(old)).toBe(false);
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Show the project folder' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Rename the project file/ })).toHaveCount(0);
});
