/* Mimir's own file picker (spec 13.5v): where a file is opened or mounted, one side of the Files window with the
 * dialog's filter set, opening in the folder last used for that kind of file; Windows' dialog once from its button, or
 * always as Settings → General → File picker says. The profile of the tests has Windows' dialog (fixtures.ts): each
 * test here sets Mimir's own first. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { expectFiles, fromFileMenu, stubDialogs, toast, waitForListing } from './helpers';

const useMimirPicker = (page: Page) => page.evaluate(() => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ filePicker: 'mimir' }));

test('the picker filters by kind, keeps a folder for disks and one for tapes, and gives way to Windows\' dialog', async ({ workDir: work, userData, app, page }) => {
  await waitForListing(page);
  await useMimirPicker(page);
  const disks = join(work, 'My disks'), tapes = join(work, 'Tapes');
  mkdirSync(join(disks, 'More'), { recursive: true }); mkdirSync(tapes);
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(disks, 'mimir-demo.d64'));
  copyFileSync(join(repoDir, 'fixtures/t64/mimir-demo.t64'), join(disks, 'stray.t64'));
  writeFileSync(join(disks, 'notes.txt'), 'not a disk');
  copyFileSync(join(repoDir, 'fixtures/t64/mimir-demo.t64'), join(tapes, 'mimir-demo.t64'));
  const picker = page.getByRole('dialog', { name: /^Mount disk images/ });
  const tapePicker = page.getByRole('dialog', { name: /^Insert tape images/ });
  const rows = (d: typeof picker) => d.getByRole('listbox', { name: 'Files' }).getByRole('option');
  const crumb = (d: typeof picker) => d.locator('.fm-crumb.last');
  /** the titles of Windows' dialogs asked for (stubDialogs keeps them) */
  const asked = () => app.evaluate(() => ((globalThis as unknown as { dialogOptions?: { title?: string }[] }).dialogOptions ?? []).map(o => o.title));

  await test.step('Mount disk images: the disks of a folder, the others a choice away', async () => {
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('combobox', { name: 'Kind of file' })).toHaveValue('0');
    await expect(picker.getByRole('combobox', { name: 'Kind of file' }).locator('option')).toHaveText(['C64 disk images (*.d64, *.g64, *.d81)', 'All files']);
    // (a folder's whole path typed in the name field: the picker goes there)
    await picker.getByRole('textbox', { name: 'File name or path' }).fill(disks);
    await picker.getByRole('textbox', { name: 'File name or path' }).press('Enter');
    await expect(crumb(picker)).toHaveText('My disks');
    await expect(rows(picker)).toHaveText([/\.\./, /More/, /mimir-demo\.d64/]);
    await expect(picker.getByRole('status', { name: 'Picker status' })).toContainText('2 not of this kind');
    await picker.getByRole('combobox', { name: 'Kind of file' }).selectOption({ label: 'All files' });
    await expect(rows(picker)).toHaveText([/\.\./, /More/, /mimir-demo\.d64/, /notes\.txt/, /stray\.t64/]);
    await picker.getByRole('combobox', { name: 'Kind of file' }).selectOption('0');
    // (the keys: a letter to the disk, Enter picks it)
    const list = picker.getByRole('listbox', { name: 'Files' });
    await list.focus();
    await list.press('m'); await list.press('m');
    await expect(list.locator('[data-cur="true"]')).toHaveAttribute('aria-label', 'mimir-demo.d64');
    await expect(picker.getByRole('textbox', { name: 'File name or path' })).toHaveValue('mimir-demo.d64');
    await list.press('Enter');
    await expect(picker).toBeHidden();
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
  });

  await test.step('Insert tape images: a tape picked by its path; then each kind opens in its own folder', async () => {
    await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
    await expect(tapePicker).toBeVisible();
    // (no tape picked yet: where any file was picked last)
    await expect(crumb(tapePicker)).toHaveText('My disks');
    await expect(rows(tapePicker)).toHaveText([/\.\./, /More/, /stray\.t64/]);
    await tapePicker.getByRole('textbox', { name: 'File name or path' }).fill(join(tapes, 'mimir-demo.t64'));
    await tapePicker.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(tapePicker).toBeHidden();
    await expect(toast(page, /^Inserted mimir-demo\.t64/)).toBeVisible();

    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(crumb(picker)).toHaveText('My disks');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
    await expect(crumb(tapePicker)).toHaveText('Tapes');
    await expect(rows(tapePicker)).toHaveText([/\.\./, /mimir-demo\.t64/]);
    const kept = JSON.parse(readFileSync(join(userData, 'recent-folders.json'), 'utf8')) as Record<string, string>;
    expect([kept.disk, kept.tape]).toEqual([disks, tapes]);
  });

  await test.step('Windows\' dialog… picks in Windows\' own dialog this once', async () => {
    await stubDialogs(app, { open: [join(tapes, 'mimir-demo.t64')] });
    await tapePicker.getByRole('button', { name: 'Windows\' dialog…' }).click();
    await expect(tapePicker).toBeHidden();
    await expect(toast(page, /^Inserted mimir-demo\.t64/).first()).toBeVisible();
    expect(await asked()).toEqual([expect.stringMatching(/^Insert tape images/)]);
  });

  await test.step('a folder asked for (Settings → Choose folder…): Esc closes the picker, not Settings', async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('tab', { name: 'VICE & music', exact: true }).click();
    await settings.getByRole('button', { name: 'Choose folder for VICE emulator (x64sc)', exact: true }).click();
    const folder = page.getByRole('dialog', { name: 'Choose the folder VICE is in' });
    await expect(folder).toBeVisible();
    await expect(folder.getByRole('button', { name: 'Choose this folder' })).toBeVisible();
    await expect(folder.getByRole('textbox', { name: 'File name or path' })).toHaveCount(0);
    // (only folders listed)
    await expect(folder.getByRole('listbox', { name: 'Files' }).getByRole('option', { name: /\.(t64|d64)$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(folder).toBeHidden();
    await expect(settings).toBeVisible();

    await test.step('Settings → General → File picker: Windows\' own dialog', async () => {
      await settings.getByRole('tab', { name: 'General', exact: true }).click();
      // (the dialog has the settings the window had: the test set Mimir's own behind its back)
      await expect(settings.locator('#set-filePicker').locator('option')).toHaveText(['Mimir\'s own: one side of Files, filtered', 'Windows\' own dialog']);
      await settings.locator('#set-filePicker').selectOption('windows');
      await settings.getByRole('button', { name: 'Save settings' }).click();
      await expect(settings).toBeHidden();
      await stubDialogs(app, { open: [join(disks, 'mimir-demo.d64')] });
      await fromFileMenu(page, 'Mount disk images (D64, G64)…');
      await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files').first()).toBeVisible();
      await expect(picker).toHaveCount(0);
      expect(await asked()).toEqual([expect.stringMatching(/^Insert tape images/), expect.stringMatching(/^Mount disk images/)]);
      expect(JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).filePicker).toBe('windows');
    });
  });
});

test('several files marked and opened at once, a new folder, and a folder kept for programs', async ({ workDir: work, page }) => {
  await waitForListing(page);
  await useMimirPicker(page);
  const progs = join(work, 'Programs');
  mkdirSync(progs);
  for (const n of ['raster-demo.prg', 'moved-demo.prg']) copyFileSync(join(repoDir, 'fixtures/prg', n), join(progs, n));
  await fromFileMenu(page, 'Open PRG files…');
  const picker = page.getByRole('dialog', { name: 'Open PRG files' });
  await expect(picker).toBeVisible();
  const name = picker.getByRole('textbox', { name: 'File name or path' });
  await name.fill(progs);
  await name.press('Enter');
  await expect(picker.locator('.fm-crumb.last')).toHaveText('Programs');
  const list = picker.getByRole('listbox', { name: 'Files' });

  await test.step('F7 makes a folder, and the cursor is on it', async () => {
    await list.focus();
    await list.press('F7');
    await picker.getByRole('textbox', { name: 'The new folder\'s name' }).fill('Later');
    await picker.getByRole('button', { name: 'Make it' }).click();
    await expect(list.locator('[data-cur="true"]')).toHaveAttribute('aria-label', 'Later');
  });

  await test.step('Ctrl+A marks the programs, Open opens both', async () => {
    await list.focus();
    await list.press('Control+a');
    await expect(list.getByRole('option', { selected: true })).toHaveCount(2);
    await expect(name).toHaveValue('"moved-demo.prg" "raster-demo.prg"');
    await picker.getByRole('button', { name: 'Open 2' }).click();
    await expect(picker).toBeHidden();
    await expectFiles(page, ['moved-demo.prg', 'raster-demo.prg']);
  });

  await test.step('Open PRG files opens in their folder again', async () => {
    await fromFileMenu(page, 'Add PRG files to the project…');
    const add = page.getByRole('dialog', { name: 'Add PRG files to the project' });
    await expect(add.locator('.fm-crumb.last')).toHaveText('Programs');
    await add.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(add).toBeHidden();
  });
});

test('saving: a name typed in the picker\'s folder, the extension added, a file there written over only when said yes to', async ({ workDir: work, page }) => {
  await waitForListing(page);
  await useMimirPicker(page);
  const saveTo = join(work, 'Saved');
  mkdirSync(saveTo);
  const picker = page.getByRole('dialog', { name: 'Save Mimir project' });
  const name = picker.getByRole('textbox', { name: 'File name or path' });

  await test.step('Save a copy of the project file: the name suggested, a folder typed gone into, a name saved there', async () => {
    await fromFileMenu(page, 'Save a copy of the project file…');
    await expect(picker).toBeVisible();
    await expect(name).toHaveValue(/\.mimir$/);
    const suggested = await name.inputValue();
    await expect(picker.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
    await name.fill(saveTo);
    await name.press('Enter');
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Saved');
    await expect(name).toHaveValue(suggested);
    // (no extension typed: the filter's, .mimir)
    await name.fill('copy');
    await name.press('Enter');
    await expect(picker).toBeHidden();
    await expect(toast(page, `A copy of the project saved to ${join(saveTo, 'copy.mimir')}`)).toBeVisible();
    expect(existsSync(join(saveTo, 'copy.mimir'))).toBe(true);
  });

  await test.step('the file there: asked about, No keeps the picker, Replace writes it', async () => {
    writeFileSync(join(saveTo, 'copy.mimir'), 'old');
    await fromFileMenu(page, 'Save a copy of the project file…');
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Saved');
    // (the file picked in the list: its name to save as, and the question)
    await picker.getByRole('option', { name: 'copy.mimir' }).dblclick();
    const ask = picker.getByRole('alertdialog', { name: 'Replace the file' });
    await expect(ask).toContainText('copy.mimir is there already. Replace it?');
    await ask.getByRole('button', { name: 'No' }).click();
    await expect(ask).toBeHidden();
    await expect(picker).toBeVisible();
    expect(readFileSync(join(saveTo, 'copy.mimir'), 'utf8')).toBe('old');
    await name.press('Enter');
    await ask.getByRole('button', { name: 'Replace' }).click();
    await expect(picker).toBeHidden();
    await expect.poll(() => readFileSync(join(saveTo, 'copy.mimir'), 'utf8')).not.toBe('old');
  });

  await test.step('a name Windows does not take, and a folder that is not there, are said; Esc cancels', async () => {
    await fromFileMenu(page, 'Save a copy of the project file…');
    await name.fill('a:b?.mimir');
    await name.press('Enter');
    await expect(picker.getByRole('status', { name: 'Picker status' })).toContainText('cannot be a file\'s name');
    await name.fill(join(work, 'No such folder', 'x.mimir'));
    await name.press('Enter');
    await expect(picker.getByRole('status', { name: 'Picker status' })).toContainText('is not there');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    expect(existsSync(join(work, 'No such folder'))).toBe(false);
  });
});

test('Auto Run: a disk picked in Mount disk images or Smart attach is mounted and its first program run as F5 runs it', async ({ workDir: work, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  await waitForListing(page);
  await useMimirPicker(page);
  const disks = join(work, 'Disks');
  mkdirSync(disks);
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), join(disks, 'mimir-demo.d64'));
  copyFileSync(join(repoDir, 'fixtures/t64/mimir-demo.t64'), join(disks, 'mimir-demo.t64'));
  const bar = page.getByRole('group', { name: 'Debugging' });
  const runs = () => toast(page, /^Mimir's C64 runs it \(/).first();

  await test.step('Mount disk images: Auto Run waits for a disk, then mounts it, loads its first program and runs it', async () => {
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    const picker = page.getByRole('dialog', { name: /^Mount disk images/ });
    const name = picker.getByRole('textbox', { name: 'File name or path' });
    await name.fill(disks);
    await name.press('Enter');
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Disks');
    const autoRun = picker.getByRole('button', { name: 'Auto Run' });
    // (the cursor on .. : no disk picked yet)
    await expect(autoRun).toBeDisabled();
    await expect(picker.locator('.fp-keys')).toContainText('Ctrl+Enter Auto Run');
    const list = picker.getByRole('listbox', { name: 'Files' });
    await list.focus();
    await list.press('m');
    await expect(list.locator('[data-cur="true"]')).toHaveAttribute('aria-label', 'mimir-demo.d64');
    await expect(autoRun).toBeEnabled();
    await autoRun.click();
    await expect(picker).toBeHidden();
    await expect(toast(page, 'Mounted mimir-demo.d64: "MIMIR DEMO", 3 files')).toBeVisible();
    await expect(toast(page, /^Loaded .+ at \$/)).toBeVisible();
    await expect(runs()).toBeVisible({ timeout: 120_000 });
    await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8');
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
  });

  await test.step('not offered where no disk is mounted to run: the tapes\' dialog, Add disk images', async () => {
    await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
    const tapes = page.getByRole('dialog', { name: /^Insert tape images/ });
    await expect(tapes).toBeVisible();
    await expect(tapes.getByRole('button', { name: 'Auto Run' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(tapes).toBeHidden();
    await fromFileMenu(page, 'Add disk images beside the disks mounted…');
    const add = page.getByRole('dialog', { name: /^Add disk images/ });
    await expect(add).toBeVisible();
    await expect(add.getByRole('button', { name: 'Auto Run' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(add).toBeHidden();
  });

  await test.step('Smart attach: Ctrl+Enter on the disk runs it; on the tape it does nothing', async () => {
    await fromFileMenu(page, 'Smart attach…');
    const picker = page.getByRole('dialog', { name: 'Smart attach' });
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Disks');
    const list = picker.getByRole('listbox', { name: 'Files' });
    await list.focus();
    await list.press('End');
    await expect(list.locator('[data-cur="true"]')).toHaveAttribute('aria-label', 'mimir-demo.t64');
    await expect(picker.getByRole('button', { name: 'Auto Run' })).toBeDisabled();
    await list.press('Control+Enter');
    await expect(picker).toBeVisible();
    await list.press('ArrowUp');
    await expect(list.locator('[data-cur="true"]')).toHaveAttribute('aria-label', 'mimir-demo.d64');
    await list.press('Control+Enter');
    await expect(picker).toBeHidden();
    // (a project with files there may ask first: the disk's program takes their place)
    const replace = page.getByRole('dialog').getByRole('button', { name: /^(Open|Replace|Don't save|Discard)/ }).first();
    if (await replace.isVisible().catch(() => false)) await replace.click();
    await expect(runs()).toBeVisible({ timeout: 120_000 });
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await bar.getByRole('button', { name: 'Stop' }).click();
  });
});

test('the path of the folder the picker is in copied to the clipboard: the copy button, Ctrl+Shift+C, a crumb right-clicked', async ({ workDir: work, app, page }) => {
  await waitForListing(page);
  await useMimirPicker(page);
  const inner = join(work, 'Copy me', 'Inner');
  mkdirSync(inner, { recursive: true });
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText());
  await app.evaluate(({ clipboard }) => clipboard.writeText('nothing yet'));
  await fromFileMenu(page, 'Open PRG files…');
  const picker = page.getByRole('dialog', { name: 'Open PRG files' });
  const name = picker.getByRole('textbox', { name: 'File name or path' });
  await name.fill(inner);
  await name.press('Enter');
  await expect(picker.locator('.fm-crumb.last')).toHaveText('Inner');
  const foot = picker.getByRole('status', { name: 'Picker status' });
  const copy = picker.getByRole('button', { name: 'Copy the path' });

  await test.step('the copy button at the end of the crumbs copies the folder\'s path, and the status line says so', async () => {
    await copy.click();
    await expect.poll(clip).toBe(inner);
    await expect(foot).toHaveText(`Copied ${inner}`);
  });

  await test.step('Ctrl+Shift+C in the list copies it too, a crumb right-clicked its own path; the next folder clears the line', async () => {
    const list = picker.getByRole('listbox', { name: 'Files' });
    await list.focus();
    await list.press('Backspace');
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Copy me');
    await expect(foot).not.toContainText('Copied');
    await list.press('Control+Shift+C');
    await expect.poll(clip).toBe(join(work, 'Copy me'));
    await picker.locator('.fm-crumb').nth(-2).click({ button: 'right' });
    await expect.poll(clip).toBe(work);
    // (right-clicking goes nowhere)
    await expect(picker.locator('.fm-crumb.last')).toHaveText('Copy me');
  });

  await test.step('This PC has no path: the button is grey there', async () => {
    await picker.locator('.fm-crumb').first().click();
    await expect(picker.locator('.fm-crumb.last')).toHaveText('This PC');
    await expect(copy).toBeDisabled();
    await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(picker).toBeHidden();
  });
});
