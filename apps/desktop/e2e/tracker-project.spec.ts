/* A SidTracker project in the real Electron app (spec 10.11): made on the start screen with a git repository, its songs and
 * settings saved in its folder as they are changed, there again at the next start, and left. The user: "Låt användaren skapa
 * ett sid tracker projekt, alla SidTracker inställningar, instruments och allt annat relevant sparas i projektet." */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { newSong, songText } from '@mimir/core';
import { findGit } from '../electron/main/git';
import { expect, closeApp, launchApp, pressClose, test } from './fixtures';
import { newProject, stubDialogs, toast, waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const title = (page: Page) => bar(page).getByRole('button', { name: /^Song info: / });
const octave = (page: Page) => page.getByRole('group', { name: 'Octave' });
async function fromFile(page: Page, item: string | RegExp): Promise<void> {
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: item }).click();
}
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
const songOf = (...p: string[]) => JSON.parse(read(...p)) as { title: string; instruments: { name: string }[] };
const infoOf = (dir: string) => (JSON.parse(read(dir, 'my tunes.mimir')) as { tracker: { song?: string; settings: Record<string, unknown>; songs?: Record<string, object> } }).tracker;
async function named(page: Page, text: string): Promise<void> {
  await title(page).click();
  const info = page.getByRole('dialog', { name: 'Song info' });
  await info.getByLabel('Name', { exact: true }).fill(text);
  await page.keyboard.press('Escape');
  await expect(info).toHaveCount(0);
}

test.describe('a SidTracker project', () => {
  test.use({ start: 'none' });

  test('is made with a git repository, saves its songs, instruments and settings, and goes on at the next start', async ({ workDir: work, userData, app, page }) => {
    const dir = join(work, 'my tunes');
    const ins = page.getByRole('textbox', { name: 'The instrument\'s name' });

    await test.step('New project… → SidTracker project, with a git repository', async () => {
      const form: Locator = await newProject(page, 'SidTracker');
      await form.getByLabel('Name').fill('my tunes');
      await stubDialogs(app, { open: [work] });
      await form.getByRole('button', { name: 'Change…' }).click();
      await expect(form).toContainText(`Creates ${dir}`);
      if (findGit()) await form.getByRole('checkbox', { name: /Create a git repository/ }).check();
      await form.getByRole('button', { name: 'Create project' }).click();
      await expect(toast(page, 'Created the SidTracker project my tunes')).toBeVisible();
      await expect(bar(page)).toBeVisible({ timeout: 30_000 });
      expect(existsSync(join(dir, 'my tunes.mtrk'))).toBe(true);
      expect(infoOf(dir).song).toBe('my tunes.mtrk');
      if (findGit()) { expect(existsSync(join(dir, '.git'))).toBe(true); expect(read(dir, '.gitattributes')).toContain('*.mtrk text eol=lf'); }
    });

    await test.step('it has SidTracker\'s tabs, and nothing of a program', async () => {
      const tabs = page.locator('.main-tabs').getByRole('tab');
      await expect(tabs).toHaveText([/SidTracker/, /Library/, /Git/, /Paint/]);
      await expect(page.locator('.statusbar')).toContainText('my tunes.mtrk');
      await expect(page.locator('.sidebar, .activity, .insp-col').filter({ visible: true })).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath('project.png') });
    });

    await test.step('the song, an instrument\'s name and the octave are saved as they are changed', async () => {
      await named(page, 'First tune');
      await ins.fill('My bass'); await ins.press('Enter');
      await expect.poll(() => songOf(dir, 'my tunes.mtrk')).toMatchObject({ title: 'First tune', instruments: [{ name: 'My bass' }] });
      const was = infoOf(dir).settings.octave as number;
      await octave(page).getByRole('button', { name: 'An octave up' }).click();
      await expect.poll(() => infoOf(dir).settings.octave).toBe(was + 1);
      await expect(title(page)).toHaveAccessibleName('Song info: First tune');
    });

    await test.step('a second song has a file of its own, and the first is a click away', async () => {
      await fromFile(page, 'New song…');
      const ask = page.getByRole('dialog', { name: 'New song' });
      await ask.getByLabel('Name').fill('my tunes');
      await expect(ask.getByRole('button', { name: 'Create' })).toBeDisabled();
      await ask.getByLabel('Name').fill('menu');
      await page.keyboard.press('Enter');
      await expect(page.locator('.statusbar')).toContainText('menu.mtrk');
      await named(page, 'The menu');
      await bar(page).getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Songs of the project' }).click();
      await page.getByRole('menuitem', { name: 'my tunes' }).or(page.getByRole('menuitemcheckbox', { name: 'my tunes' })).click();
      await expect(title(page)).toHaveAccessibleName('Song info: First tune');
      expect(songOf(dir, 'menu.mtrk').title).toBe('The menu');
    });

    await test.step('one changed by something else is read again as the window comes to the front', async () => {
      writeFileSync(join(dir, 'my tunes.mtrk'), songText({ ...newSong(), title: 'From git' }));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(title(page)).toHaveAccessibleName('Song info: From git');
      await named(page, 'Last change');
    });

    await test.step('one that git has put back is read again as SidTracker is shown', async () => {
      test.skip(!findGit(), 'git is not installed');
      const git = (...a: string[]) => { const r = spawnSync(findGit()!, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout; };
      await expect.poll(() => songOf(dir, 'my tunes.mtrk').title).toBe('Last change');
      git('add', '-A'); git('commit', '-qm', 'songs');
      await named(page, 'Not good');
      await page.getByRole('tab', { name: 'Git', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Changes', exact: true })).toContainText('my tunes.mtrk');
      git('checkout', '--', 'my tunes.mtrk');
      await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
      await expect(title(page)).toHaveAccessibleName('Song info: Last change');
      expect(git('status', '--porcelain', '--', '*.mtrk')).toBe('');
    });

    await test.step('closed at once and started again: the project, the song and the settings are there', async () => {
      const set = infoOf(dir).settings.octave;
      const closed = app.waitForEvent('close');
      await pressClose(app);
      await closed;
      expect(songOf(dir, 'my tunes.mtrk').title).toBe('Last change');
      const again = await launchApp(userData), p = await again.firstWindow();
      await expect(p.getByText('Continue · SidTracker project')).toBeVisible({ timeout: 30_000 });
      await p.screenshot({ path: test.info().outputPath('start.png') });
      await p.getByRole('button', { name: /Continue/ }).first().click();
      await expect(title(p)).toHaveAccessibleName('Song info: Last change', { timeout: 30_000 });
      expect(infoOf(dir).settings.octave).toBe(set);

      await test.step('closing the project leaves its song, and SidTracker has the one outside of projects', async () => {
        await p.locator('.titlebar').getByRole('button', { name: 'Project my tunes' }).click();
        await p.getByRole('menuitem', { name: 'Close the project (start screen)' }).click();
        await p.getByRole('button', { name: 'Without a project', exact: true }).click();
        await p.getByRole('tab', { name: 'SidTracker', exact: true }).click();
        await expect(title(p)).toHaveAccessibleName('Song info: Untitled song');
        await fromFile(p, 'New song');
        expect(songOf(dir, 'my tunes.mtrk').title).toBe('Last change');
      });

      await test.step('Create a project from this song… makes one of it, with the song in it', async () => {
        await named(p, 'Outside');
        await stubDialogs(again, { open: [work] });
        await fromFile(p, 'Create a project from this song…');
        const d = p.getByRole('dialog', { name: 'Create a SidTracker project from this song' });
        await expect(d.getByLabel('Name')).toHaveValue('Outside');
        await d.getByRole('button', { name: 'Change…' }).click();
        await d.getByRole('button', { name: 'Create project' }).click();
        await expect(toast(p, 'Created the SidTracker project Outside')).toBeVisible();
        await expect(title(p)).toHaveAccessibleName('Song info: Outside');
        await expect(p.locator('.statusbar')).toContainText('Outside.mtrk');
        expect(songOf(work, 'Outside', 'Outside.mtrk').title).toBe('Outside');
      });

      await test.step('a program opened there leaves the project; its project file dropped alone is not taken', async () => {
        const drop = async (name: string, bytes: number[]) => {
          const dt = await p.evaluateHandle(f => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(f.bytes)], f.name)); return d; }, { name, bytes });
          await p.locator('main.main').dispatchEvent('drop', { dataTransfer: dt });
        };
        await p.getByRole('tab', { name: 'Library', exact: true }).click();
        await drop('Outside.mimir', [...readFileSync(join(work, 'Outside', 'Outside.mimir'))]);
        await expect(toast(p, 'Outside.mimir is a SidTracker project')).toBeVisible();
        await expect(p.locator('.statusbar')).toContainText('Outside.mtrk');
        await drop('spin.prg', [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08]);
        await expect(p.getByRole('tab', { name: 'Listing', exact: true })).toHaveAttribute('aria-selected', 'true');
        await waitForListing(p);
        expect(songOf(work, 'Outside', 'Outside.mtrk').title).toBe('Outside');
        expect((JSON.parse(read(work, 'Outside', 'Outside.mimir')) as { files?: unknown[] }).files ?? []).toEqual([]);
      });
      await closeApp(again);
    });
  });
});
