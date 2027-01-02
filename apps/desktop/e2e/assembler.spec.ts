/* The Assembler (spec 10.7): an Assembler project, made or opened from the start screen's Assembler page, is a folder of
 * sources opened in the project window, its files listed beside the code in the Assembler tab; the code is checked as it
 * is typed and written to its file; Debug runs the program in Mimir's 6510; Run builds it with KickAss.jar and starts it
 * in VICE (where.exe stands in for VICE); Graphics, Memory and the Explorer show the program the sources make. The
 * folders are the test's own. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { DiskEdit } from '../../../packages/core/src/c64/diskedit';
import { makePrg } from '../../../packages/core/src/c64/prg';
import { trkSidFile } from '../../../packages/core/src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, tidySong } from '../../../packages/core/src/tracker/song';
import { expect, repoDir, test } from './fixtures';
import { asmRunsIn, fromAsmRunMenu, fromFileMenu, openCodeLib, openScriptPicker, openSection, pickScript, screenView, scriptPicker, settledBox, statusBar, stubDialogs, templateFolder, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const tree = (page: Page) => page.getByRole('tree', { name: 'Files' });
/** the tab of the file shown in the editor (its name was in the toolbar too till 2026-12-10: spec 10.7, Assemblerns verktygsrad) */
const shownTab = (page: Page) => page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { selected: true });
/** the output's tab Last run */
const lastRunTab = (page: Page) => page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Last run/ });
/** the whole C64's run stopped: the output stays at the tab it was at (Stop does not open Last run), Last run says how
 *  the run stood in its tip, and a click on it shows its pane (the pane, given back) */
const lastRunAfterStop = async (page: Page) => {
  const tab = lastRunTab(page);
  await expect(tab).toHaveAttribute('title', /^The last run in Mimir: Stopped at \$/);
  await tab.click();
  return page.getByRole('tabpanel', { name: 'Last run' });
};
/** the project closed: the start screen */
const closeProject = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `Project ${name}` }).click();
  await page.getByRole('menuitem', { name: /^Close the project/ }).click();
  await expect(page.getByRole('button', { name: 'New project…' })).toBeVisible();
};
/** the editor's lines as text (Monaco draws only those in view, not in order, and its spaces as no-break spaces) */
const editorText = (page: Page) => page.locator('.scr-editor .view-lines').evaluate(el => [...el.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map(l => (l.textContent ?? '').replace(/ /g, ' ')).join('\n'));

test('the Assembler: a new project with a program, its files beside the code, checked, debugged in Mimir and built', async ({ workDir: work, app, page }) => {
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await expect(page.getByRole('heading', { name: 'Assembler' })).toBeVisible();
  await shot(page, '1-home');

  // a new folder, in the test's folder
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('hello');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await expect(form).toContainText(join(work, 'hello'));
  await form.getByRole('button', { name: 'Create' }).click();

  const dir = join(work, 'hello');
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toBeVisible();
  // an empty program to start from: only its BASIC line and a start that returns
  expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toBe('// hello: a C64 program, built with Kick Assembler\n\nBasicUpstart2(start)\n\nstart:\n        rts\n');
  // a project of its own, in the project window: its project file says it is an Assembler project's
  expect(JSON.parse(readFileSync(join(dir, 'hello.mimir'), 'utf8')).asm).toEqual({ lang: 'kickass', main: 'main.asm' });
  await expect(page.getByRole('button', { name: 'Project hello' })).toBeVisible();
  await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' })).toHaveAttribute('aria-selected', 'true');
  // the main file is shown, checked with Mimir's own assembler: it starts at $080e (the SYS of its BASIC line)
  await page.locator('.scr-editor .view-lines').waitFor();
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect(page.locator('.scr-check')).toContainText('starts at $080e');
  // (the language is the status bar's, and the project's settings change it: spec 10.7, Assemblerns verktygsrad)
  await expect(statusBar(page)).toContainText('Kick Assembler 5.x');
  // the status bar has the Assembler's own: the caret's file and line, the program the check made (its bytes, where
  // they are, its start), not the files or the analysis's times; the language opens the project's settings (spec
  // 10.7, Statusraden)
  await expect(statusBar(page)).toContainText(/main\.asm · line \d+/);
  await expect(statusBar(page)).toContainText('13 B · $0801–$080e · starts $080e');
  await expect(statusBar(page)).not.toContainText(/analysis \d|render \d|analysing…|\d files? ·/);
  await statusBar(page).getByText('Kick Assembler 5.x').click();
  const settingsBox = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsBox.getByRole('heading', { name: 'Assembler project' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settingsBox).toBeHidden();
  await shot(page, '2-workspace');

  // a file of its own, imported by the main file: what is typed is written to the file, and checked as a whole
  await page.getByRole('button', { name: 'New file' }).click();
  await tree(page).getByLabel('Name of the new file').fill('colors');
  await tree(page).getByLabel('Name of the new file').press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'colors.asm' })).toBeVisible();
  await expect(shownTab(page)).toHaveAccessibleName('colors.asm');
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.insertText('.const BORDER = 6\n');
  await expect.poll(() => existsSync(join(dir, 'colors.asm')) && readFileSync(join(dir, 'colors.asm'), 'utf8')).toMatch(/^\.const BORDER = 6\s*$/);

  await tree(page).getByRole('treeitem', { name: 'main.asm' }).click();
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  // a name the program does not have: the check says where
  const main = readFileSync(join(dir, 'main.asm'), 'utf8');
  writeFileSync(join(dir, 'main.asm'), main.replace('BasicUpstart2(start)', '#import "colors.asm"\nBasicUpstart2(start)').replace('start:\n        rts', 'start:\n        lda #BORDR\n        sta $d020\n        rts'));
  // (changed outside the app: the editor takes the file's new text)
  await expect.poll(() => editorText(page)).toContain('#import "colors.asm"');
  await expect(page.locator('.scr-check')).toContainText('line 7', { timeout: 10_000 });
  await expect(page.locator('.scr-check')).toContainText('BORDR');
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toContainText('1');
  await shot(page, '3-problem');
  writeFileSync(join(dir, 'main.asm'), readFileSync(join(dir, 'main.asm'), 'utf8').replace('BORDR', 'BORDER'));
  await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 10_000 });

  // Debug runs in the whole C64 unless memory only is picked; without VICE's ROMs (main answers with none here) it runs
  // in memory only and says so (the whole C64 has a test of its own)
  // (in the menu on Debug's arrow: spec 10.7, Assemblerns verktygsrad)
  await page.locator('.asm-toolbar').getByRole('button', { name: 'What Debug runs in' }).click();
  await expect(page.getByRole('menu').getByRole('menuitemcheckbox')).toHaveText([/^The whole C64/, /memory only/]);
  await expect(page.getByRole('menuitemcheckbox', { name: /^The whole C64/ })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('toolchain:roms'); ipcMain.handle('toolchain:roms', () => null); });
  // the C64 screen before anything has run: the C64's after a reset, the cursor under READY. (it was an empty screen,
  // the cursor in its top left corner)
  const screenRows = async () => ((await page.getByLabel('Text on the C64 screen').textContent()) ?? '').split('\n').slice(0, 8);
  const cursorAt = () => page.locator('.scr-screen-col .c64-cursor').evaluate(e => {
    const s = (e.parentElement as HTMLElement).getBoundingClientRect().width / 384, px = (v: string) => parseFloat(v) / s;
    // (|| 0: no -0)
    return [Math.round((px(e.style.left) - 32) / 8) || 0, Math.round((px(e.style.top) - 36) / 8) || 0];
  });
  const reset = ['', '    **** COMMODORE 64 BASIC V2 ****', '', ' 64K RAM SYSTEM  38911 BASIC BYTES FREE', '', 'READY.'];
  await page.getByRole('button', { name: /C64 screen/ }).click();
  await expect.poll(screenRows).toEqual([...reset, '', '']);
  expect(await cursorAt()).toEqual([0, 6]);
  // (no line under it of how to print on it: that is the Scripts tab's)
  await expect(page.locator('.scr-screen-col')).not.toContainText('Nothing printed yet');
  await shot(page, '4-reset-screen');
  // Debug: the program in Mimir's 6510, stopped before its first instruction (line 7, lda #BORDER); its screen as the
  // C64's when RUN is typed under READY.
  await page.getByRole('button', { name: /^Debug/ }).click();
  const debugger_ = page.getByRole('complementary', { name: 'Debugger' });
  await expect(debugger_.getByRole('status')).toContainText('main.asm line 7');
  await expect(toast(page, /^VICE's ROMs were not found, so Debug runs in Mimir's 6510, memory only/)).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: 'Debugging in Mimir\'s 6510, memory only, as VICE\'s ROMs were not found' })).toBeVisible();
  await expect.poll(screenRows).toEqual([...reset, 'RUN', '']);
  expect(await cursorAt()).toEqual([0, 7]);
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(debugger_.getByRole('table', { name: 'Registers' })).toContainText('$06');
  await shot(page, '4-debug');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Last run' })).toContainText('Returned with an RTS');
  await expect(page.locator('.scr-screen-col')).toBeVisible();
  await shot(page, '5-last-run');

  // Build: KickAss.jar builds the main file into out\ beside it
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  if (kickJar && existsSync(kickJar)) {
    await fromAsmRunMenu(page, /^Build /);
    await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
    expect(existsSync(join(dir, 'out', 'main.prg'))).toBe(true);
    const prg = readFileSync(join(dir, 'out', 'main.prg'));
    expect([prg[0], prg[1]]).toEqual([0x01, 0x08]);
    await shot(page, '6-built');
    // Run (Ctrl+Enter in the code): built again, then Mimir's C64 runs it, Debug going on (without VICE's ROMs here:
    // Mimir's 6510, memory only), to its end
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
    await expect(page.locator('.scr-run-stat')).toContainText('Mimir\'s C64 runs it (in memory only)');
    await expect(page.getByRole('tabpanel', { name: 'Last run' })).toContainText('Returned with an RTS');
    // VICE from the menu on Run's arrow: started there now, and Run's from then on (a Windows program that ends at once
    // stands in for it)
    const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
    if (existsSync(standIn)) {
      await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
      await fromAsmRunMenu(page, /^VICE/);
      await expect(page.locator('.scr-run-stat')).toContainText('VICE started it', { timeout: 60_000 });
      await expect(page.getByRole('button', { name: /^Run/ })).toHaveAttribute('title', /^Build main\.asm with KickAss\.jar and start it in VICE \(Ctrl\+Enter or F5\)/);
      await fromAsmRunMenu(page, /^Mimir's C64/);
      await expect(page.locator('.scr-run-stat')).toContainText('Mimir\'s C64 runs it (in memory only)', { timeout: 60_000 });
    }
    // (the run has ended: Run and its arrow are back in the toolbar)
    await expect(page.getByRole('button', { name: 'Build and release' })).toBeVisible();
    // a build that fails says where, in the problems and on the line
    writeFileSync(join(dir, 'colors.asm'), '.const BORDER = 6\n  lda #\n');
    await expect(page.locator('.scr-check')).toContainText('colors.asm', { timeout: 10_000 });
    await fromAsmRunMenu(page, /^Build /);
    await expect(page.locator('.scr-run-stat')).toContainText('error in main.asm', { timeout: 60_000 });
    await expect(page.getByRole('list', { name: 'What the build found' })).toContainText('colors.asm:2');
    await expect(shownTab(page)).toHaveAccessibleName('colors.asm');
    // put right in the editor (Debug builds with Mimir's own assembler, not KickAss.jar, so no build comes after): what
    // the build found in colors.asm goes from its line and from Problems, as the file has changed since; the Build tab
    // keeps the build as it went (asmbuild.ts; the mark and the problem stayed till 2026-12-11)
    const editor = page.locator('.scr-editor');
    await expect(editor.locator('.squiggly-error').first()).toBeVisible();
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 10_000 });
    await expect(editor.locator('.squiggly-error')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'What the build found' })).toBeHidden();
    await expect(page.locator('.asm-build-changed')).toContainText('colors.asm has changed since this build: what it found there is not shown');
    await expect(page.locator('.scr-run-stat')).toContainText('error in main.asm · colors.asm has changed since');
    await shot(page, '6-build-put-right');
    await expect.poll(() => readFileSync(join(dir, 'colors.asm'), 'utf8')).not.toContain('lda');
    // the same text as the build read: what it found is there again
    writeFileSync(join(dir, 'colors.asm'), '.const BORDER = 6\n  lda #\n');
    await expect(page.getByRole('list', { name: 'What the build found' })).toContainText('colors.asm:2', { timeout: 10_000 });
    writeFileSync(join(dir, 'colors.asm'), '.const BORDER = 6\n');
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 10_000 });
    await expect(page.getByRole('list', { name: 'What the build found' })).toBeHidden();
  }
  mkdirSync(join(dir, 'gfx'));
  await expect(tree(page).getByRole('treeitem', { name: 'gfx' })).toBeVisible({ timeout: 10_000 });

  // the project closed: it is among the recent projects, and the Assembler page offers its folder again
  await closeProject(page, 'hello');
  await expect(page.getByRole('button', { name: 'Continue with the project hello' })).toBeVisible();
  // in orange, as an Assembler project, with its kind said (the re-assembler's keep the accent)
  await expect(page.getByRole('button', { name: 'Continue with the project hello' })).toHaveClass(/\basm\b/);
  await expect(page.getByRole('button', { name: 'Continue with the project hello' })).toContainText('Continue · Assembler project');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await expect(page.getByRole('region', { name: 'Folders opened before' })).toContainText('hello');
});

test('the Assembler: a folder opened as it is, its main file found, a breakpoint in an imported file, files renamed and deleted', async ({ workDir: work, userData, app, page }) => {
  // the Recycle Bin is a folder of the profile: nothing goes in the user's
  const trash = join(userData, 'trash');
  await app.evaluate((_e, to) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const fs = req('node:fs'), path = req('node:path'), { shell } = req('electron');
    shell.trashItem = async (p: string) => { fs.mkdirSync(to, { recursive: true }); fs.renameSync(p, path.join(to, path.basename(p))); };
  }, trash);
  const dir = join(work, 'game');
  for (const d of ['src', 'lib', 'gfx']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'src', 'main.asm'), 'BasicUpstart2(start)\n#import "../lib/print.asm"\nstart:\n  jsr print\n  ldx logo+1\n  rts\nlogo: .import binary "../gfx/logo.bin"\n');
  writeFileSync(join(dir, 'lib', 'print.asm'), 'print:\n  lda #1\n  sta $d020\n  rts\n');
  writeFileSync(join(dir, 'gfx', 'logo.bin'), new Uint8Array([7, 8, 9]));
  writeFileSync(join(dir, 'notes.txt'), 'to do\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();

  // the main file is the source that starts the program and no other imports; the check reads the data it loads
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toContainText('main');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the language: 64tass makes the Kick Assembler source wrong, and back
  // (in the project's settings, the language the status bar names: spec 10.7, Assemblerns verktygsrad)
  const language = async (lang: 'kickass' | '64tass') => {
    await page.getByRole('button', { name: 'Assembler project settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.locator('#set-asmLang').selectOption(lang);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  await language('64tass');
  await expect(statusBar(page)).toContainText('64tass 1.57');
  await expect(page.locator('.scr-check')).not.toContainText('Ready');
  await language('kickass');
  await expect(statusBar(page)).toContainText('Kick Assembler 5.x');
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // a breakpoint in the imported file: Continue stops there, the file shown in the editor
  await tree(page).getByRole('treeitem', { name: 'lib' }).click();
  await tree(page).getByRole('treeitem', { name: 'print.asm' }).click();
  await expect(shownTab(page)).toHaveAccessibleName('print.asm');
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').waitFor();
  const box = await editor.locator('.line-numbers', { hasText: /^3$/ }).boundingBox();
  const glyph = await editor.locator('.glyph-margin').boundingBox();
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(editor.locator('.scr-bp')).toHaveCount(1);
  await tree(page).getByRole('treeitem', { name: 'main.asm' }).click();
  await asmRunsIn(page, 'memory');
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('F8');
  const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  await expect(status).toContainText('src/main.asm line 4');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(status).toContainText('lib/print.asm line 3');
  await expect(page.getByRole('complementary', { name: 'Debugger' })).toContainText('Stopped at the breakpoint on lib/print.asm line 3');
  await expect(shownTab(page)).toHaveAccessibleName('print.asm');
  await expect(editor.locator('.scr-pc-bp-glyph')).toHaveCount(1);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Last run' })).toContainText('Returned with an RTS');
  // X got the logo's second byte
  await expect(page.getByLabel('Registers at the end')).toContainText('X $08');

  // the list's menu: rename a file, make another the main file, delete one
  await tree(page).getByRole('treeitem', { name: 'notes.txt' }).getByRole('button', { name: 'More for notes.txt' }).click({ force: true });
  await page.getByRole('menuitem', { name: /^Rename/ }).click();
  await tree(page).getByLabel('New name of notes.txt').fill('readme.txt');
  await tree(page).getByLabel('New name of notes.txt').press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'readme.txt' })).toBeVisible();
  expect(existsSync(join(dir, 'readme.txt'))).toBe(true);
  await tree(page).getByRole('treeitem', { name: 'print.asm' }).click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: /^Main file/ }).click();
  await expect(tree(page).getByRole('treeitem', { name: 'print.asm' })).toContainText('main');
  await expect(page.locator('.scr-check')).toContainText('starts at $');
  await tree(page).getByRole('treeitem', { name: 'readme.txt' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Delete/ }).click();
  await expect(tree(page).getByRole('treeitem', { name: 'readme.txt' })).toHaveCount(0);
  expect(existsSync(join(dir, 'readme.txt'))).toBe(false);
  expect(existsSync(join(trash, 'readme.txt'))).toBe(true);
  await shot(page, '7-open-folder');
});

test('the Assembler: several files chosen in the list with Ctrl and Shift, and deleted together', async ({ workDir: work, userData, app, page }) => {
  // the Recycle Bin is a folder of the profile: nothing goes in the user's; stuck.txt cannot be moved to it
  const trash = join(userData, 'trash');
  await app.evaluate((_e, to) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const fs = req('node:fs'), path = req('node:path'), { shell } = req('electron');
    shell.trashItem = async (p: string) => { if (p.endsWith('stuck.txt')) throw new Error('it is in use'); fs.mkdirSync(to, { recursive: true }); fs.renameSync(p, path.join(to, path.basename(p))); };
  }, trash);
  const dir = join(work, 'many');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n');
  for (const f of ['a.asm', 'b.asm', 'c.txt', 'd.txt', 'stuck.txt', 'lib/x.asm', 'lib/y.asm']) writeFileSync(join(dir, f), `// ${f}\n`);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  const row = (name: string) => tree(page).getByRole('treeitem', { name, exact: true });
  const lit = () => tree(page).locator('.asm-row.picked').evaluateAll(els => els.map(e => e.getAttribute('data-path')));
  const head = page.getByRole('group', { name: 'The files selected' });
  const ask = page.getByRole('dialog', { name: /^Delete / });

  // Ctrl+click: the file clicked before is with them, and nothing is opened; no row moves
  await row('a.asm').click();
  await expect(shownTab(page)).toHaveAccessibleName('a.asm');
  const at = await row('c.txt').boundingBox();
  await row('c.txt').click({ modifiers: ['Control'] });
  await expect.poll(lit).toEqual(['a.asm', 'c.txt']);
  await expect(head).toContainText('2 selected');
  expect(await row('c.txt').boundingBox()).toEqual(at);
  await expect(shownTab(page)).toHaveAccessibleName('a.asm');
  // a folder has what is in it; a file taken out of it leaves the rest, not the folder
  await row('lib').click();
  await expect.poll(lit).toEqual([]);
  await row('lib').click({ modifiers: ['Control'] });
  await expect.poll(lit).toEqual(['lib', 'lib/x.asm', 'lib/y.asm']);
  await row('x.asm').click({ modifiers: ['Control'] });
  await expect.poll(lit).toEqual(['lib/y.asm']);
  await page.keyboard.press('Escape');
  await expect(head).toBeHidden();

  // Shift+click takes the rows between; Del asks, Cancel leaves them
  await row('b.asm').click();
  await row('d.txt').click({ modifiers: ['Shift'] });
  await expect.poll(lit).toEqual(['b.asm', 'c.txt', 'd.txt']);
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
  await page.keyboard.press('Delete');
  await expect(ask).toHaveAccessibleName('Delete 3 files?');
  await shot(page, 'many-delete');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  expect(existsSync(join(dir, 'b.asm'))).toBe(true);
  // the menu of one of them is for them all; one that cannot go is said and stays selected, the others go
  await row('stuck.txt').click({ modifiers: ['Control'] });
  await row('lib').click({ modifiers: ['Control'] });
  await shot(page, 'many-picked');
  await row('c.txt').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Delete 4 files and 1 folder…/ }).click();
  await expect(ask.getByRole('list', { name: 'What is deleted' })).toContainText('with all in it: 2 files');
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(ask).toBeHidden();
  await expect(row('b.asm')).toHaveCount(0);
  await expect.poll(lit).toEqual(['stuck.txt']);
  expect(readdirSync(dir).filter(f => !f.endsWith('.mimir') && !f.startsWith('.')).sort()).toEqual(['a.asm', 'main.asm', 'stuck.txt']);
  expect(readdirSync(trash).sort()).toEqual(['b.asm', 'c.txt', 'd.txt', 'lib']);
  await expect(page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { name: 'b.asm' })).toHaveCount(0);
  // an ordinary click opens a file and leaves the choice
  await row('a.asm').click();
  await expect(head).toBeHidden();
  await expect(shownTab(page)).toHaveAccessibleName('a.asm');
  // the main file is said to be it
  await row('main.asm').click({ modifiers: ['Control'] });
  await page.getByRole('button', { name: 'Delete the selected files…' }).click();
  await expect(ask).toContainText('main.asm is the main file');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  expect(existsSync(join(dir, 'main.asm'))).toBe(true);
});

test('the Assembler: open files as tabs over the code, a preview the list replaces, kept by typing or a double-click, closed, moved, following renames and deletes', async ({ workDir: work, userData, app, page }) => {
  const trash = join(userData, 'trash');
  await app.evaluate((_e, to) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const fs = req('node:fs'), path = req('node:path'), { shell } = req('electron');
    shell.trashItem = async (p: string) => { fs.mkdirSync(to, { recursive: true }); fs.renameSync(p, path.join(to, path.basename(p))); };
  }, trash);
  const dir = join(work, 'tabs');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n#import "a.asm"\n#import "b.asm"\nstart:\n  jsr a\n  jsr b\n  rts\n');
  writeFileSync(join(dir, 'a.asm'), 'a: rts\n');
  writeFileSync(join(dir, 'b.asm'), 'b: rts\n');
  writeFileSync(join(dir, 'lib', 'a.asm'), '// another a.asm\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();

  const row = page.getByRole('tablist', { name: 'Open files' });
  const names = () => row.getByRole('tab').evaluateAll(els => els.map(e => `${e.getAttribute('aria-label')}${e.classList.contains('preview') ? '*' : ''}${e.getAttribute('aria-selected') === 'true' ? '<' : ''}`));
  // the main file in a tab that stays
  await expect.poll(names).toEqual(['main.asm<']);
  await page.locator('.scr-editor .view-lines').waitFor();
  // a click in the list opens a preview, the next click puts another file in its place
  await tree(page).getByRole('treeitem', { name: 'a.asm' }).first().click();
  await expect.poll(names).toEqual(['main.asm', 'a.asm*<']);
  await tree(page).getByRole('treeitem', { name: 'b.asm' }).click();
  await expect.poll(names).toEqual(['main.asm', 'b.asm*<']);
  await expect(shownTab(page)).toHaveAccessibleName('b.asm');
  // a double-click on the tab keeps it; the next file gets a preview of its own
  await row.getByRole('tab', { name: 'b.asm' }).dblclick();
  await expect.poll(names).toEqual(['main.asm', 'b.asm<']);
  await tree(page).getByRole('treeitem', { name: 'a.asm' }).first().click();
  await expect.poll(names).toEqual(['main.asm', 'b.asm', 'a.asm*<']);
  // typing in a preview keeps it
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' // returns');
  await expect.poll(names).toEqual(['main.asm', 'b.asm', 'a.asm<']);
  await expect.poll(() => readFileSync(join(dir, 'a.asm'), 'utf8')).toContain('// returns');
  // two files of the same name say their folders
  await tree(page).getByRole('treeitem', { name: 'lib' }).click();
  await tree(page).getByRole('treeitem', { name: 'a.asm' }).first().dblclick();
  await expect(row.getByRole('tab').filter({ hasText: 'lib' })).toHaveCount(1);
  await expect.poll(names).toEqual(['main.asm', 'b.asm', 'a.asm', 'a.asm<']);
  await shot(page, '8-tabs');

  // Ctrl+Tab goes round the row, Ctrl+Shift+Tab back; a click shows a tab
  await page.keyboard.press('Control+Tab');
  await expect.poll(names).toEqual(['main.asm<', 'b.asm', 'a.asm', 'a.asm']);
  await page.keyboard.press('Control+Shift+Tab');
  await expect.poll(names).toEqual(['main.asm', 'b.asm', 'a.asm', 'a.asm<']);
  await row.getByRole('tab', { name: 'b.asm' }).click();
  await expect(shownTab(page)).toHaveAccessibleName('b.asm');
  // closed with its ×, the tab after it is shown; Ctrl+F4 closes the one shown
  await row.getByRole('button', { name: 'Close b.asm' }).click();
  await expect.poll(names).toEqual(['main.asm', 'a.asm<', 'a.asm']);
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+F4');
  // (the a.asm left is lib's)
  await expect.poll(names).toEqual(['main.asm', 'a.asm<']);
  await expect(shownTab(page)).toHaveAccessibleName('a.asm');
  await expect(shownTab(page)).toHaveAttribute('title', /^lib\/a\.asm/);
  // a tab dragged before another
  await row.getByRole('tab', { name: 'a.asm' }).dragTo(row.getByRole('tab', { name: 'main.asm' }), { targetPosition: { x: 4, y: 10 } });
  await expect.poll(names).toEqual(['a.asm<', 'main.asm']);

  // a file renamed in the list: its tab follows it; deleted: its tab is closed and the one beside it shown
  // (Rename… in the tab's menu: the list's own box to type the name in)
  await shownTab(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await tree(page).getByLabel('New name of a.asm').fill('alpha.asm');
  await tree(page).getByLabel('New name of a.asm').press('Enter');
  await expect.poll(names).toEqual(['alpha.asm<', 'main.asm']);
  expect(existsSync(join(dir, 'lib', 'alpha.asm'))).toBe(true);
  await tree(page).getByRole('treeitem', { name: 'alpha.asm' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Delete/ }).click();
  await expect.poll(names).toEqual(['main.asm<']);
  expect(existsSync(join(trash, 'alpha.asm'))).toBe(true);

  // the tab's menu: close all leaves no file open
  await row.getByRole('tab', { name: 'main.asm' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close all' }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('note').filter({ hasText: 'No file open' })).toBeVisible();

  // the tabs are kept for the folder: back to the start screen and in again
  await tree(page).getByRole('treeitem', { name: 'b.asm' }).dblclick();
  await tree(page).getByRole('treeitem', { name: 'main.asm' }).dblclick();
  await expect.poll(names).toEqual(['b.asm', 'main.asm<']);
  await closeProject(page, 'tabs');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('region', { name: 'Folders opened before' }).getByRole('button', { name: /^tabs / }).click();
  await expect.poll(names).toEqual(['b.asm', 'main.asm<']);
});

test('the Assembler\'s file list closes the project: ✕ beside its name, what was just typed written first, the start screen back', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'shut');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), '* = $1000\nstart:  rts\n');
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('// typed last');
  // (at once: the text is not in its file yet)
  await page.getByRole('button', { name: 'Close the project', exact: true }).click();
  await expect(page.getByRole('button', { name: 'New project…' })).toBeVisible();
  await expect(tree(page)).toHaveCount(0);
  expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toContain('// typed last');
  // and in again, as it was
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('region', { name: 'Folders opened before' }).getByRole('button', { name: /^shut / }).click();
  await expect.poll(() => editorText(page)).toContain('// typed last');
  await shot(page, 'close-project');
});

test('the Assembler in the whole C64: RUN typed at READY, stopped at the program\'s first instruction, run in the C64\'s own time with its screen, a key typed on the screen, a breakpoint', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'c64');
  mkdirSync(dir);
  // the border black, a key waited for with the KERNAL's GETIN and written to the screen, the background white, back to BASIC
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  lda #0\n  sta $d020\n!key:\n  jsr $ffe4\n  beq !key-\n  sta $0400\n  lda #1\n  sta $d021\n  rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');

  // Debug: RUN typed at READY, stopped at the first instruction; the screen beside the code is the VIC's picture
  await page.getByRole('button', { name: /^Debug/ }).click();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  await expect(page.getByRole('note').filter({ hasText: 'RUN was typed at READY' })).toBeVisible();
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await expect(screen.getByRole('img')).toBeVisible();
  await expect(page.getByLabel('Text on the C64 screen')).toContainText('READY.');
  // the notes over the code and under the screen are a line each, the rest behind their ? (spec 10.7, Debuggerns
  // anteckningar); Esc closes the one over the code and gives the keys back to the code
  {
    const note = page.locator('.scr-dbg-note'), keysNote = screen.locator('.c64s-keys');
    expect((await note.boundingBox())!.height).toBeLessThan(36);
    expect((await keysNote.boundingBox())!.height).toBeLessThan(30);
    await expect(keysNote).toHaveText(/^Stopped on raster line \d+, cycle \d+\.\?$/);
    const q = note.getByRole('button', { name: 'How debugging works here' });
    await q.click();
    await expect(page.getByRole('note', { name: 'How debugging works here' })).toContainText('It runs in Sindri, with VICE\'s ROMs. Continue runs it in the C64\'s time');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('note', { name: 'How debugging works here' })).toHaveCount(0);
    await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
    await screen.getByRole('button', { name: 'How the C64 screen is used here' }).click();
    const pop = screen.getByRole('note', { name: 'How the C64 screen is used here' });
    await expect(pop).toContainText('The picture down to that line is this frame\'s');
    // (over the picture, not under the screen)
    expect((await pop.boundingBox())!.y + (await pop.boundingBox())!.height).toBeLessThanOrEqual((await keysNote.boundingBox())!.y);
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
  }
  await expect(dbgPanel.getByRole('table', { name: 'Stack' })).toContainText('the end of the run');
  /** a pixel of the picture (in the C64's pixels) as rgb */
  const pixel = (x: number, y: number) => screen.getByRole('img').evaluate((cv: HTMLCanvasElement, at) => { const k = cv.width / 384, d = cv.getContext('2d')!.getImageData(Math.floor(at[0] * k), Math.floor(at[1] * k), 1, 1).data; return [d[0], d[1], d[2]]; }, [x, y]);
  const lightBlue = await pixel(2, 2);
  // two steps: the border black (the picture has it below the raster beam at once, the whole frame once the C64 goes on)
  await page.getByRole('button', { name: /^Step/ }).click();
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 6');
  await expect(screen).toContainText(/Stopped on raster line \d+/);
  // Raster view (a switch of the head's Views): a line over the picture where the beam is, on the line $D012 (and bit 7
  // of $D011) reads, its cycle marked
  expect(await screenView(screen, 'Raster view')).toBe(false);
  const beam = screen.getByRole('group', { name: /^Raster beam\./ });
  await expect(beam).toHaveCount(0);
  await screenView(screen, 'Raster view', true);
  await expect(beam).toBeVisible();
  const [, line, cycle] = /Stopped on raster line (\d+), cycle (\d+)/.exec((await screen.textContent()) ?? '')!;
  const n = Number(line), d012 = (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
  await expect(beam).toHaveAttribute('aria-label', `Raster beam. Line ${n}: $D012 $${d012}, $D011 bit 7 ${n >> 8} · cycle ${cycle}${n < 16 ? ', above the picture' : n >= 288 ? ', below the picture' : Number(cycle) < 12 ? ', left of the picture' : Number(cycle) >= 60 ? ', right of the picture' : ''}`);
  // (on the beam's row of the picture: line 16 is its first)
  const img = await screen.getByRole('img').boundingBox(), at = await beam.boundingBox();
  if (n >= 16 && n < 288) expect(Math.abs((at!.y - img!.y) / (img!.width / 384) - (n - 16))).toBeLessThan(1);
  const beamWas = await beam.getAttribute('aria-label');
  // the second line, the raster interrupt's: the KERNAL's line 311 ($D012 $37 with bit 7 of $D011), not enabled
  const irqLine = screen.getByRole('group', { name: /^Raster IRQ line\./ });
  await expect(irqLine).toHaveAttribute('aria-label', 'Raster IRQ line. IRQ line 311: $D012 $37, $D011 bit 7 1 · raster IRQ off ($D01A bit 0 is 0), below the picture');
  // (both lines across the whole picture: no class of the listing's, as its .off column, narrows one)
  for (const l of [beam, irqLine]) expect(Math.abs((await l.boundingBox())!.width - img!.width)).toBeLessThan(1);
  // the debugger's line marked in the code, the cursor on it (its line number the one lit)
  const editor = page.locator('.scr-editor');
  await expect(editor.locator('.scr-pc-line')).toHaveCount(1);
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('6');
  // the program's writes to the VIC as dots where the beam was: the one write so far, the STA to $D020 just stepped
  // over (its last cycle, the one before the beam's)
  expect(await screenView(screen, 'Register writes')).toBe(true);
  const dots = screen.getByRole('group', { name: /^Writes to the VIC in the frame/ });
  await expect(dots).toHaveAttribute('aria-label', /: 1, \$D020 ×1$/);
  const wrote = screen.getByRole('group', { name: /^VIC write\./ }), s = img!.width / 384;
  for (let k = 1; k <= 4 && !(await wrote.count()); k++) {
    // (k cycles before the beam: on the line before when the beam is at the start of its line)
    const t = n * 63 + Number(cycle) - k, c = t % 63, x = Math.max(0, Math.min(383, 8 * c - 96)), y = Math.max(0, Math.min(271, Math.floor(t / 63) - 16));
    await page.mouse.move(img!.x + (x + 0.5) * s, img!.y + (y + 0.5) * s);
  }
  await expect(wrote).toHaveAttribute('aria-label', /^VIC write\. \$D020 = \$00 · Border colour · line \d+, cycle \d+ · sta \$d020 at \$[0-9a-f]{4} \(main\.asm line 4\) · Click: show it in the code$/);
  const wroteLine = Number(/ · line (\d+), cycle/.exec((await wrote.getAttribute('aria-label'))!)![1]);
  // (a click on it: its instruction in the code)
  await page.mouse.down(); await page.mouse.up();
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('4');
  await page.mouse.move(0, 0);
  await expect(wrote).toHaveCount(0);
  // (Writes off: no dots)
  await screenView(screen, 'Register writes', false);
  await expect(dots).toHaveCount(0);
  await screenView(screen, 'Register writes', true);
  await expect(dots).toHaveCount(1);
  await shot(page, '9-c64-debug');
  // a click on the picture (not on a dot): the VIC's registers as they were there, in a box beside it, the place marked,
  // each register coloured by what it sets (spec 10.7, VIC-registren på en plats). Eight lines above the write, this
  // frame before it: the border light blue as the frame began; eight below, past the beam: the registers as they are
  // now, $D020 black, written on the write's line
  {
    const regsBox = page.getByRole('dialog', { name: /^VIC registers at raster line \d+, cycle \d+$/ });
    const cell = (addr: string) => regsBox.getByRole('button', { name: new RegExp(`^\\${addr} `) });
    const onPic = async (l: number) => { const pic = (await screen.getByRole('img').boundingBox())!, k = pic.width / 384; return [pic.x + 200.5 * k, pic.y + (l - 16 + 0.5) * k] as const; };
    const pinned = screen.locator('.c64s-pin');
    await expect(regsBox).toHaveCount(0);
    expect(wroteLine - 8 >= 16 || wroteLine + 8 < 288).toBe(true);
    if (wroteLine - 8 >= 16) {
      await page.mouse.click(...await onPic(wroteLine - 8));
      await expect(regsBox).toBeVisible();
      await expect(regsBox).toContainText('This frame, as the beam drew it here');
      await expect(cell('$D020')).toHaveAttribute('aria-label', /^\$D020 Border colour: \$FE, light blue(, written \$0E)?$/);
      await expect(pinned).toBeVisible();
    }
    if (wroteLine + 8 < 288) {
      await page.mouse.click(...await onPic(wroteLine + 8));
      await expect(regsBox).toContainText('The beam has not got here yet: the registers as they are now');
      await expect(cell('$D020')).toHaveAttribute('aria-label', `$D020 Border colour: $F0, black, written $00, written in the frame on line ${wroteLine}`);
      // (pointed at: its bits and its last write)
      await cell('$D020').hover();
      const said = regsBox.getByRole('region', { name: 'The register pointed at' });
      await expect(said).toContainText('$D020 · Border colour');
      await expect(said).toContainText(new RegExp(`Last written in this frame, before the beam: \\$D020 = \\$00 on line ${wroteLine}, cycle \\d+, by sta \\$d020 at \\$[0-9a-f]{4} \\(main\\.asm line 4\\)`));
    }
    await expect(regsBox.getByRole('group', { name: /^The VIC's registers/ }).getByRole('button')).toHaveCount(48);
    await expect(regsBox.getByLabel('What the registers set there')).toHaveText('Text · screen $0400 · characters $1000 (the character ROM: upper case) · bank 0 · the screen on, 25 rows, 40 columns · scroll X 0, Y 3');
    await expect(cell('$DD00')).toHaveAttribute('aria-label', '$DD00 The VIC\'s bank: 0, $0000-$3FFF');
    // (the colours: yellow the screen's control, green the memory, pink the colours, cyan the sprites, amber the raster IRQ)
    const edge = (addr: string) => cell(addr).evaluate(el => getComputedStyle(el).borderLeftColor);
    expect(await Promise.all(['$D011', '$D018', '$D020', '$D000', '$D012', '$D01E'].map(edge))).toEqual(['rgb(255, 216, 74)', 'rgb(126, 224, 126)', 'rgb(244, 140, 255)', 'rgb(63, 211, 234)', 'rgb(255, 176, 32)', 'rgb(200, 200, 200)']);
    await shot(page, '9c-vic-registers');
    if (wroteLine + 8 < 288) {
      // (a click keeps the register; its write shown in the code)
      await cell('$D020').click();
      await expect(cell('$D020')).toHaveAttribute('aria-pressed', 'true');
      await regsBox.getByRole('button', { name: 'Show that write in the code' }).click();
      await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('4');
    }
    // Esc closes it, and the mark with it
    await page.keyboard.press('Escape');
    await expect(regsBox).toHaveCount(0);
    await expect(pinned).toHaveCount(0);
  }
  // a step into the KERNAL's GETIN, where no line of the sources is: the JSR's line is marked, and the status says it
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('At GETIN ($ffe4), inside the JSR on main.asm line 6');
  // (the JSR's six cycles moved the beam on)
  await expect(beam).not.toHaveAttribute('aria-label', beamWas!);
  await expect(editor.locator('.scr-pc-line')).toHaveCount(0);
  await expect(editor.locator('.scr-call-line')).toHaveCount(1);
  await expect(editor.locator('.scr-call-glyph')).toHaveCount(1);
  // Out: back after it, on the next line
  await page.getByRole('button', { name: /^Out\b/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 7');
  await expect(editor.locator('.scr-call-line')).toHaveCount(0);
  await expect(editor.locator('.scr-pc-line')).toHaveCount(1);
  // stopped with Raster on: the line under the pointer is the one Shift+click runs to, fast, and the beam is then on it
  // (where the picture is now: the timeline under it gets a lane as the run goes on, and the picture fitted is then smaller)
  const onLine = async (l: number) => { const pic = (await screen.getByRole('img').boundingBox())!; return [pic.x + pic.width * 0.3, pic.y + (l - 16 + 0.5) * pic.width / 384] as const; };
  const aim = screen.getByRole('group', { name: /^Shift\+click: run to raster line/ }), hx = (n: number) => (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
  /** points at line l, takes the line the aim shows (a C64 line can be less than a pixel), clicks there; the line clicked */
  const clickLine = async (l: number) => {
    await page.mouse.move(...await onLine(l));
    await expect(aim).toBeVisible();
    const n = Number(/line (\d+)/.exec((await aim.getAttribute('aria-label'))!)![1]);
    expect(Math.abs(n - l)).toBeLessThanOrEqual(1);
    expect(await aim.getAttribute('aria-label')).toContain(`Shift+click: run to raster line ${n} · $D012 $${hx(n)}, $D011 bit 7 ${n >> 8} · `);
    await page.keyboard.down('Shift');
    await page.mouse.click(...await onLine(l));
    await page.keyboard.up('Shift');
    return n;
  };
  // (the first instruction on the line: the beam in one of its first cycles, left of the picture before cycle 12)
  const beamOn = (n: number) => new RegExp(`^Raster beam\\. Line ${n}: \\$D012 \\$${hx(n)}, \\$D011 bit 7 ${n >> 8} · cycle \\d\\b`);
  // (what the screen's note says past its line is behind its ?: spec 10.7, Debuggerns anteckningar)
  const screenHelp = async (text: string) => {
    const q = screen.getByRole('button', { name: 'How the C64 screen is used here' });
    await q.click();
    await expect(screen.getByRole('note', { name: 'How the C64 screen is used here' })).toContainText(text);
    await q.click();
    await expect(screen.getByRole('note', { name: 'How the C64 screen is used here' })).toHaveCount(0);
  };
  await screenHelp('Shift+click on a line of the picture runs on to that raster line');
  await screenHelp('A click on the picture shows the VIC\'s registers as they were there');
  await page.mouse.move(...await onLine(100));
  let hit = await clickLine(100);
  await expect(screen).toContainText(`Stopped on raster line ${hit}, cycle`);
  await expect(beam).toHaveAttribute('aria-label', beamOn(hit));
  // (a line past 255: bit 7 of $D011 is set)
  hit = await clickLine(270);
  expect(hit >> 8).toBe(1);
  await expect(screen).toContainText(`Stopped on raster line ${hit}, cycle`);
  await expect(beam).toHaveAttribute('aria-label', beamOn(hit));
  // what the VIC takes of each line: the KERNAL's screen has 25 bad lines (51, 59 … 243), BA low in cycles 11-53 of
  // each; the line under the pointer says its numbers (one pixel at a time to a bad line: a line can be under a pixel)
  await expect(screen.getByRole('group', { name: /^Cycles the VIC took, line by line/ })).toHaveAttribute('aria-label', /: 25 bad lines, sprite fetches on 0 lines, the CPU waited [\d,]+ cycles in the frame$/);
  await screenHelp('The bars at its left edge are the cycles the VIC takes of each line (red: a bad line, cyan: sprites)');
  // (and under them, on a line of their own, what the VIC shows on the line: the KERNAL's text screen, the row and its
  // pixel row, the screen's and colour RAM's 40 bytes, the character ROM)
  const shows = (n: number) => ` · Text · character row ${(n - 51) >> 3}, pixel row ${(n - 51) & 7} · screen $${(0x400 + 40 * ((n - 51) >> 3)).toString(16).toUpperCase().padStart(4, '0')}-`;
  let badLine = '', badN = 0;
  for (let dy = -2; dy <= 3 && !badLine; dy++) {
    const at = await onLine(99);
    await page.mouse.move(at[0], at[1] + dy);
    const label = (await aim.getAttribute('aria-label'))!, n = Number(/line (\d+)/.exec(label)![1]);
    expect(label).toContain(shows(n));
    if ((n - 51) % 8 === 0) { badLine = label; badN = n; }
    else expect(label).toContain(' · the VIC took no cycles: the CPU had all 63 · Text · ');
  }
  const row = (badN - 51) >> 3, scr = (a: number) => (a + 40 * row).toString(16).toUpperCase().padStart(4, '0');
  expect(badLine).toMatch(new RegExp(` · bad line: BA low in cycles 11–53, 43 cycles · the CPU waited \\d+ of 63 · Text · character row ${row}, pixel row 0 · screen \\$${scr(0x400)}-\\$${scr(0x427)}, colour RAM \\$${scr(0xd800)}-\\$${scr(0xd827)} · characters \\$1000-\\$17FF \\(the character ROM: upper case\\)$`));
  // (the tag's second line, below the first)
  const gfxRow = aim.locator('.c64s-raster-gfx');
  await expect(gfxRow).toHaveText(`Text · character row ${row}, pixel row 0 · screen $${scr(0x400)}-$${scr(0x427)}, colour RAM $${scr(0xd800)}-$${scr(0xd827)} · characters $1000-$17FF (the character ROM: upper case)`);
  expect((await gfxRow.boundingBox())!.y).toBeGreaterThan((await aim.locator('.c64s-raster-tag > span').first().boundingBox())!.y);
  await shot(page, '9b-raster-line-graphics');
  await page.mouse.move(0, 0);

  // Continue: it waits for a key in the C64's own time; a breakpoint on the store, a key typed on the screen
  const box = await editor.locator('.line-numbers', { hasText: /^8$/ }).boundingBox();
  const glyph = await editor.locator('.glyph-margin').boundingBox();
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(editor.locator('.scr-bp')).toHaveCount(1);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const keys = screen.getByLabel('The C64: keys typed here go to its keyboard');
  await keys.click();
  await page.keyboard.down('q');
  await expect(dbgPanel).toContainText('Stopped at the breakpoint on main.asm line 8', { timeout: 15_000 });
  await page.keyboard.up('q');
  await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText('$51');
  // frames went by while it waited for the key: the border is black all round
  expect(await pixel(2, 2)).toEqual([0, 0, 0]);
  expect(lightBlue).not.toEqual([0, 0, 0]);
  // on: it returns to BASIC, which says READY again
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(editor.locator('.scr-bp')).toHaveCount(0);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect.poll(async () => ((await page.getByLabel('Text on the C64 screen').textContent()) ?? '').split('READY.').length - 1, { timeout: 15_000 }).toBe(2);
  await shot(page, '10-c64-running');
  // Pause, then Stop: the run is the last run, its screen kept; the output is left as it was (folded or open, at its
  // tab), and Last run is a click away
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  const outToggle = page.getByRole('button', { name: 'Output', exact: true });
  await expect(lastRunTab(page)).toHaveAttribute('aria-selected', 'false');
  const outOpen = await outToggle.getAttribute('aria-expanded');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(toast(page, /^Stopped at \$.* s of the C64's time\)\./)).toBeVisible();
  await expect(outToggle).toHaveAttribute('aria-expanded', outOpen ?? 'false');
  await expect(lastRunTab(page)).toHaveAttribute('aria-selected', 'false');
  await expect(await lastRunAfterStop(page)).toContainText(/Stopped at \$.* s of the C64's time\)\./);
  await expect(screen.getByRole('img')).toBeVisible();
  // the kept picture keeps where the beam was as the run stopped; Raster view off takes the line away
  await expect(beam).toHaveAttribute('aria-label', /^Raster beam\. Line \d+: \$D012 \$[0-9A-F]{2}, \$D011 bit 7 [01] · cycle \d+/);
  await screenView(screen, 'Raster view', false);
  await expect(beam).toHaveCount(0);
  await expect(screen.getByRole('group', { name: /^Raster IRQ line\./ })).toHaveCount(0);
  await asmRunsIn(page, 'memory');
});

test('the sprite view of the whole C64\'s screen: a box round each sprite the VIC drew, its number in the corner; a sprite used again further down a box each time, sprites laid over each other their numbers side by side', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'sprites');
  mkdirSync(dir);
  // three sprites of one shape (all set): 0 at X 100, Y 80, and again from Y 150 once the beam is past line 120 (a
  // multiplexer); 1 twice as wide at X 160, Y 80, and 2 laid over it
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  sei', '  ldx #62', '  lda #$ff', '!fill:', '  sta $3000,x', '  dex', '  bpl !fill-',
    '  lda #$c0', '  sta $07f8', '  sta $07f9', '  sta $07fa', '  lda #1', '  sta $d027', '  lda #2', '  sta $d028', '  lda #5', '  sta $d029',
    '  lda #100', '  sta $d000', '  lda #160', '  sta $d002', '  sta $d004', '  lda #80', '  sta $d003', '  sta $d005', '  lda #0', '  sta $d010',
    '  lda #%00000010', '  sta $d01d', '  lda #%00000111', '  sta $d015',
    'loop:', '  lda #80', '  sta $d001', '!w:', '  lda $d012', '  cmp #120', '  bne !w-', '  lda #150', '  sta $d001', '!w:', '  lda $d012', '  cmp #200', '  bne !w-', '  jmp loop', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  await page.getByRole('button', { name: /^Debug/ }).click();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await expect(screen.getByRole('img')).toBeVisible();

  // off at first: no boxes (and it does not need Raster)
  expect(await screenView(screen, 'Sprite view')).toBe(false);
  expect(await screenView(screen, 'Raster view')).toBe(false);
  const all = screen.getByRole('group', { name: /^Sprites on the picture/ });
  await expect(all).toHaveCount(0);
  await screenView(screen, 'Sprite view', true);
  await expect(all).toHaveAttribute('aria-label', /: none shown$/);

  // running: the last frame drawn whole, the four boxes
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(all).toHaveAttribute('aria-label', 'Sprites on the picture (a box round each where the VIC drew it, its number in the corner): 4 shown, sprites 0 ×2, 1, 2', { timeout: 15_000 });
  const box = (name: string) => screen.getByRole('group', { name, exact: true });
  const zero = box('Sprite 0 · X 100 ($064), Y 80 ($50) · pointer $C0: $3000-$303E · 24×21 pixels · colour 1');
  const again = box('Sprite 0 · X 100 ($064), Y 150 ($96) · pointer $C0: $3000-$303E · 24×21 pixels · colour 1');
  const one = box('Sprite 1 · X 160 ($0A0), Y 80 ($50) · pointer $C0: $3000-$303E · 48×21 pixels · colour 2, twice as wide');
  const two = box('Sprite 2 · X 160 ($0A0), Y 80 ($50) · pointer $C0: $3000-$303E · 24×21 pixels · colour 5');
  for (const b of [zero, again, one, two]) await expect(b).toBeVisible();
  // where the sprite's pixels are: X + 8 across, from the line after its Y (line 16 the picture's first)
  const img = (await screen.getByRole('img').boundingBox())!, k = img.width / 384;
  const near = async (b: typeof zero, x: number, y: number, w: number, h: number) => {
    const r = (await b.boundingBox())!;
    expect([r.x - img.x, r.y - img.y, r.width, r.height].map((v, i) => Math.abs(v - [x, y, w, h][i] * k) < 1.5)).toEqual([true, true, true, true]);
  };
  await near(zero, 108, 81 - 16, 24, 21);
  await near(again, 108, 151 - 16, 24, 21);
  await near(one, 168, 81 - 16, 48, 21);
  await near(two, 168, 81 - 16, 24, 21);
  // (the white sprite's pixel in its box's middle)
  const px = await screen.getByRole('img').evaluate((cv: HTMLCanvasElement) => { const s = cv.width / 384, d = cv.getContext('2d')!.getImageData(Math.floor(120 * s), Math.floor(75 * s), 1, 1).data; return [d[0], d[1], d[2]]; });
  expect(px).toEqual([255, 255, 255]);
  // the number in the top left corner of each; 1 and 2 in the same corner, side by side
  const tag = (b: typeof zero) => b.locator('.c64s-sbox-n');
  for (const [b, n] of [[zero, '0'], [again, '0'], [one, '1'], [two, '2']] as const) await expect(tag(b)).toHaveText(n);
  const z = (await zero.boundingBox())!, t0 = (await tag(zero).boundingBox())!;
  expect(Math.abs(t0.x - z.x)).toBeLessThan(2);
  expect(Math.abs(t0.y - z.y)).toBeLessThan(2);
  const t1 = (await tag(one).boundingBox())!, t2 = (await tag(two).boundingBox())!;
  expect(Math.abs(t1.y - t2.y)).toBeLessThan(1);
  expect(t2.x - t1.x).toBeGreaterThanOrEqual(t1.width - 1);
  await shot(page, '10c-c64-sprites');

  // shown large too
  await screen.getByRole('button', { name: 'Show the screen large' }).click();
  const large = page.getByRole('dialog', { name: 'The C64 screen, large' });
  await expect(large.getByRole('group', { name: /^Sprites on the picture.*: 4 shown/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(large).toHaveCount(0);

  // stopped and the run ended: the kept picture keeps them; the switch off takes them away, and it is kept
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  await expect(one).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(await lastRunAfterStop(page)).toContainText(/Stopped at \$/);
  await expect(one).toBeVisible();
  await screenView(screen, 'Sprite view', false);
  await expect(all).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').sprites)).toBe(false);
  await asmRunsIn(page, 'memory');
});

test('the sound of the whole C64: heard as it runs on at 100%, the Sound box in the screen\'s head with its switch, volume, SID model and what is played now; silent stopped and at another speed; kept', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'sound');
  mkdirSync(dir);
  // a sawtooth held at full volume, and the border's colour counted up for ever
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  lda #$0f\n  sta $d418\n  lda #$1d\n  sta $d401\n  lda #$f0\n  sta $d406\n  lda #$21\n  sta $d404\nloop:\n  inc $d020\n  jmp loop\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const button = screen.getByRole('button', { name: 'Sound' });
  const box = page.getByRole('dialog', { name: 'Sound' });
  const on = box.getByRole('switch', { name: 'Sound' }), volume = box.getByRole('slider', { name: 'Volume' });
  const models = box.getByRole('radiogroup', { name: 'SID model' });
  const meter = box.getByRole('meter', { name: 'Sound level' }), says = box.getByRole('status');
  const level = async () => Number(await meter.getAttribute('aria-valuenow'));
  const kept = () => page.evaluate(() => { const v = JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}'); return [v.sound, v.volume, v.sid]; });
  const playing = /^Playing, \d\d \d{3} samples a second$/;

  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  // the head's Sound button: on from the start, its box closed
  await expect(button).toHaveClass(/\bon\b/);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(box).toHaveCount(0);
  // (the head has room for it: its last button is not cut off)
  const head = await screen.locator('.c64s-head').boundingBox(), close = await screen.getByRole('button', { name: 'Close the C64 screen' }).boundingBox();
  expect(close!.x + close!.width).toBeLessThanOrEqual(head!.x + head!.width);

  await test.step('the box: the switch on, the volume 70, the 8580, and nothing heard while the C64 stands still', async () => {
    await button.click();
    await expect(box).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(on).toBeChecked();
    await expect(on).toBeFocused();
    await expect(volume).toHaveValue('70');
    await expect(models.getByRole('radio')).toHaveText(['6581', '8580']);
    await expect(models.getByRole('radio', { name: '8580' })).toBeChecked();
    await expect(says).toHaveText('The C64 stands still: it is heard as it runs on in its time (Continue)');
    expect(await level()).toBe(0);
    await shot(page, 'asm-c64-sound');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  await test.step('running at 100%: the sound is played, the meter moves', async () => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await button.click();
    await expect(says).toHaveText(playing);
    await expect.poll(level).toBeGreaterThan(5);
    await shot(page, 'asm-c64-sound-playing');
  });

  await test.step('at another speed it is not heard, and says so; back at 100% it plays again', async () => {
    await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption({ label: '50%' });
    await expect(says).toHaveText('Not heard at 50%: the sound is the C64\'s at its own speed, 100%');
    await expect.poll(level).toBe(0);
    await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption({ label: 'Turbo' });
    await expect(says).toHaveText('Not heard at Turbo: the sound is the C64\'s at its own speed, 100%');
    await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption({ label: '100%' });
    await expect(says).toHaveText(playing);
    await expect.poll(level).toBeGreaterThan(5);
  });

  await test.step('the SID\'s model and the volume are changed as it plays, and kept', async () => {
    await models.getByRole('radio', { name: '6581' }).click();
    await expect(models.getByRole('radio', { name: '6581' })).toBeChecked();
    await expect(models.getByRole('radio', { name: '8580' })).not.toBeChecked();
    await expect(box.locator('.c64s-sid .c64s-view-note').first()).toContainText('first SID');
    // (a program with no music: the SID a C64 has)
    await expect(box.getByRole('combobox', { name: 'SIDs in the C64' })).toHaveValue('music');
    await expect(box.getByRole('note')).toHaveText('$D400 alone, as in a C64');
    await volume.fill('40');
    await expect(box.locator('.c64s-vol-n')).toHaveText('40');
    expect(await kept()).toEqual([true, 40, 6581]);
    await expect(says).toHaveText(playing);
    await expect.poll(level).toBeGreaterThan(5);
  });

  await test.step('off: nothing is made or played, the rest of the box dimmed; on again it plays', async () => {
    await on.uncheck();
    await expect(says).toHaveText('Sound is off');
    await expect.poll(level).toBe(0);
    await expect(volume).toBeDisabled();
    await expect(models.getByRole('radio', { name: '8580' })).toBeDisabled();
    await expect(button).not.toHaveClass(/\bon\b/);
    expect(await kept()).toEqual([false, 40, 6581]);
    await on.check();
    await expect(says).toHaveText(playing);
    await expect.poll(level).toBeGreaterThan(5);
    await expect(button).toHaveClass(/\bon\b/);
  });

  await test.step('paused, the sound stops; a click outside closes the box', async () => {
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(box).toHaveCount(0);
    await button.click();
    await expect(says).toHaveText('The C64 stands still: it is heard as it runs on in its time (Continue)');
    await expect.poll(level).toBe(0);
    await page.keyboard.press('Escape');
  });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(await lastRunAfterStop(page)).toContainText(/Stopped at \$/);
  await asmRunsIn(page, 'memory');
});

test('a tune in Mimir\'s SID player and a run of the C64 are not heard together: the tune pauses for the run and goes on when it stops; the player\'s C64 button mutes the runs instead', async ({ workDir: work, app, page, userData }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  // a tune of the library (init and play an rts each), and a program that holds a sawtooth at full volume
  const sid = Buffer.alloc(0x7c + 2 + 3);
  sid.write('PSID', 0, 'latin1');
  sid.writeUInt16BE(2, 4); sid.writeUInt16BE(0x7c, 6); sid.writeUInt16BE(0x1000, 0x0a); sid.writeUInt16BE(0x1001, 0x0c); sid.writeUInt16BE(1, 0x0e); sid.writeUInt16BE(1, 0x10);
  sid.write('Alpha', 0x16, 'latin1'); sid.write('Ann', 0x36, 'latin1'); sid.write('1987 Test', 0x56, 'latin1');
  sid.writeUInt16BE(0x14, 0x76);
  sid[0x7c] = 0x00; sid[0x7d] = 0x10; sid.fill(0x60, 0x7e);
  mkdirSync(join(userData, 'library', 'SIDs'), { recursive: true });
  writeFileSync(join(userData, 'library', 'SIDs', 'Alpha.sid'), sid);
  const dir = join(work, 'sound');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  lda #$0f\n  sta $d418\n  lda #$1d\n  sta $d401\n  lda #$f0\n  sta $d406\n  lda #$21\n  sta $d404\nloop:\n  inc $d020\n  jmp loop\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const tabs = page.locator('.main-tabs');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const button = screen.getByRole('button', { name: 'Sound' });
  const box = page.getByRole('dialog', { name: 'Sound' });
  const meter = box.getByRole('meter', { name: 'Sound level' });
  const level = async () => Number(await meter.getAttribute('aria-valuenow'));
  /** what the C64's Sound box says of the sound now (the box opened when it is not) */
  const c64Says = async (text: string | RegExp) => { if (!await box.isVisible()) await button.click(); await expect(box.getByRole('status')).toHaveText(text); };
  const playing = /^Playing, \d\d \d{3} samples a second$/;
  const win = page.getByRole('dialog', { name: 'SID player' });
  const runs = win.getByRole('button', { name: 'Mute the C64\'s runs' });
  /** the tune goes on (the strip's button would pause it) or is held */
  const tuneGoes = () => expect(win.getByRole('button', { name: 'Pause the tune' })).toBeVisible();
  const tuneHeld = async (why: string) => { await expect(win.getByRole('button', { name: 'Play the tune' })).toBeVisible(); await expect(win.getByRole('status')).toHaveText(why); };
  const time = async () => { const [m, sec] = (await win.getByRole('timer').innerText()).split(':').map(Number); return m * 60 + sec; };

  await test.step('a tune of the library plays in the player, minimised to its strip down to the left; its head has the C64 button, not pressed', async () => {
    await tabs.getByRole('tab', { name: 'Library', exact: true }).click();
    await page.locator('.lib-tab .lib-card').filter({ hasText: 'Alpha' }).dblclick();
    await expect(win.locator('.sidp-name')).toHaveText('Alpha');
    await expect(runs).toHaveAttribute('aria-pressed', 'false');
    await expect(runs).toHaveText('C64');
    await expect(runs).toHaveAttribute('title', /^A run of Mimir's C64 with Sound on pauses the tune, and the tune goes on when the run stops\. Click to mute the runs instead/);
    await win.getByRole('button', { name: 'Minimise the SID player' }).click();
    await expect(runs).toBeVisible();
    const head = (await win.locator('.sg-title').boundingBox())!, view = page.viewportSize() ?? await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    await page.mouse.move(head.x + 10, head.y + head.height / 2);
    await page.mouse.down();
    await page.mouse.move(60, view.height - 70, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await win.boundingBox())!.x).toBeLessThan(80);
    await tuneGoes();
    await tabs.getByRole('tab', { name: 'Assembler' }).click();
  });

  await test.step('Continue: the run is heard and the tune is held for it; the run paused, the tune goes on by itself', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
    await tuneGoes();
    await page.getByRole('button', { name: /^Continue/ }).click();
    await tuneHeld('Paused for the C64\'s run');
    await c64Says(playing);
    await expect.poll(level).toBeGreaterThan(5);
    const held = await time();
    await page.waitForTimeout(1500);
    expect(await time()).toBe(held);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await tuneGoes();
    await expect.poll(time, { timeout: 15_000 }).toBeGreaterThan(held);
  });

  await test.step('the C64 button pressed: a run is muted while the tune plays, and the C64\'s Sound box says so', async () => {
    await runs.click();
    await expect(runs).toHaveAttribute('aria-pressed', 'true');
    await expect(runs).toHaveAttribute('title', /^The sound of Mimir's C64 \(a run in the Assembler's or the re-assembler's debugger\) is muted while a tune plays here\./);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.sidPlayer') ?? '{}').quietRuns)).toBe(true);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await c64Says('Muted by the SID player while its tune plays');
    expect(await level()).toBe(0);
    await tuneGoes();
    const was = await time();
    await expect.poll(time, { timeout: 15_000 }).toBeGreaterThan(was);
  });

  await test.step('the tune paused by hand, the run is heard; played again, the run is muted again', async () => {
    await win.getByRole('button', { name: 'Pause the tune' }).click();
    await tuneHeld('Paused');
    await c64Says(playing);
    await expect.poll(level).toBeGreaterThan(5);
    await win.getByRole('button', { name: 'Play the tune' }).click();
    await tuneGoes();
    await c64Says('Muted by the SID player while its tune plays');
    await expect.poll(level).toBe(0);
  });

  await test.step('the button let go while the run goes on: the tune is held for the run; pressed again, it goes on at once', async () => {
    await runs.click();
    await expect(runs).toHaveAttribute('aria-pressed', 'false');
    await tuneHeld('Paused for the C64\'s run');
    await c64Says(playing);
    await runs.click();
    await tuneGoes();
    await c64Says('Muted by the SID player while its tune plays');
    await runs.click();
    await tuneHeld('Paused for the C64\'s run');
  });

  await test.step('the C64\'s Sound turned off, or another speed: the run is not heard, and the tune goes on', async () => {
    if (!await box.isVisible()) await button.click();
    await box.getByRole('switch', { name: 'Sound' }).click();
    await tuneGoes();
    await box.getByRole('switch', { name: 'Sound' }).click();
    await tuneHeld('Paused for the C64\'s run');
    await page.keyboard.press('Escape');
    await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption({ label: '50%' });
    await tuneGoes();
    await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption({ label: '100%' });
    await tuneHeld('Paused for the C64\'s run');
  });

  await test.step('a tune paused by hand stays paused when the run stops', async () => {
    await win.getByRole('button', { name: 'Play the tune' }).click();
    await tuneGoes();
    await win.getByRole('button', { name: 'Pause the tune' }).click();
    await tuneHeld('Paused');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await page.waitForTimeout(1200);
    await tuneHeld('Paused');
    await win.getByRole('button', { name: 'Close the SID player' }).click();
  });
});

test('the speed of the whole C64: 100% is the C64\'s own time, 10% a tenth of it with the picture shown as the beam draws it, Turbo faster; picked in the screen\'s head, changed as it runs, kept', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'speed');
  mkdirSync(dir);
  // the border's colour counted up for ever
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  inc $d020\n  jmp start\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const speed = screen.getByRole('combobox', { name: 'CPU speed' });
  const now = screen.getByLabel('CPU speed now');
  /** Debug, on for `ms` at the speed picked, Stop: the C64's time the run took, in seconds */
  const ran = async (ms: number) => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.waitForTimeout(ms);
    await page.getByRole('button', { name: 'Stop' }).click();
    const last = await lastRunAfterStop(page);
    await expect(last).toContainText(/s of the C64's time\)\./);
    return Number(/([\d.]+) s of the C64's time/.exec((await last.textContent()) ?? '')![1]);
  };

  // the C64's own speed from the start: about as long as the clock's
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  await expect(speed).toHaveValue('1');
  await expect(speed.locator('option')).toHaveText(['1%', '5%', '10%', '25%', '50%', '100%', '200%', 'Turbo']);
  // (the head says what the percentage is: the CPU's speed)
  await expect(screen.locator('.c64s-spd .lbl')).toBeVisible();
  await expect(screen.locator('.c64s-spd .lbl')).toHaveText('CPU speed');
  // (the head has room for it: its last button is not cut off)
  const head = await screen.locator('.c64s-head').boundingBox(), close = await screen.getByRole('button', { name: 'Close the C64 screen' }).boundingBox();
  expect(close!.x + close!.width).toBeLessThanOrEqual(head!.x + head!.width);
  await page.getByRole('button', { name: 'Stop' }).click();
  const own = await ran(2000);
  expect(own).toBeGreaterThan(1.2);
  expect(own).toBeLessThan(3);

  // a tenth of it; the picture is shown as the beam draws it, so the beam's line moves down the frame it is in
  await speed.selectOption({ label: '10%' });
  await screenView(screen, 'Raster view', true);
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const beam = screen.getByRole('group', { name: /^Raster beam\./ });
  const lineNow = async () => Number(/Line (\d+):/.exec((await beam.getAttribute('aria-label')) ?? '')![1]);
  // (a frame takes a fifth of a second: lines 60 to 250 take over a tenth, and the beam is seen on its way)
  await expect.poll(lineNow, { timeout: 15_000, intervals: [15] }).toBeGreaterThan(60);
  await expect.poll(lineNow, { timeout: 15_000, intervals: [15] }).toBeLessThan(250);
  await shot(page, '10b-c64-slow');
  await page.getByRole('button', { name: 'Stop' }).click();
  await screenView(screen, 'Raster view', false);
  const slow = await ran(2000);
  expect(slow).toBeGreaterThan(0.1);
  expect(slow).toBeLessThan(0.35);

  // Turbo: more than the C64's own, and the head says how fast; changed while it runs, back to the C64's own
  await speed.selectOption({ label: 'Turbo' });
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(now).toHaveText(/^\d+%$/, { timeout: 15_000 });
  // (the first figure is of the run's first moments, which a busy computer makes slow: the speed it gets to)
  await expect.poll(async () => parseInt((await now.textContent()) ?? '', 10), { timeout: 15_000 }).toBeGreaterThan(130);
  await shot(page, '10c-c64-turbo');
  // (the speed now comes and goes without moving anything in the head, at the width the panel has and in a narrower
  // one where the head takes two rows: its place is kept, before the speed's words)
  const headParts = () => screen.locator('.c64s-head').evaluate(h => [h.getBoundingClientRect().height,
    ...[...h.querySelectorAll('select, button')].filter(e => (e as HTMLElement).offsetParent).flatMap(e => { const r = e.getBoundingClientRect(); return [r.x, r.y]; })].map(v => Math.round(v * 2) / 2));
  const rateComes = async (name?: string) => {
    await speed.selectOption({ label: 'Turbo' });
    await expect(now).toHaveText(/^\d+%$/, { timeout: 15_000 });
    const with_ = await headParts();
    if (name) await shot(page, name);
    const nowBox = (await now.boundingBox())!, words = (await screen.locator('.c64s-spd .lbl').boundingBox())!;
    expect(nowBox.x + nowBox.width).toBeLessThanOrEqual(words.x);
    await speed.selectOption({ label: '100%' });
    await expect(now).toHaveCount(0, { timeout: 15_000 });
    await expect(screen.locator('.c64s-rate')).toBeHidden();
    expect(await headParts()).toEqual(with_);
    return with_[0];
  };
  expect(await rateComes()).toBeGreaterThan(20);
  const split = page.locator('.scr-edit-row > .splitter.v:has(+ .scr-screen-col)'), sb = (await split.boundingBox())!;
  const colW = async () => (await page.locator('.scr-screen-col').boundingBox())!.width;
  const w0 = await colW();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 200); await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2 + (w0 - 450), sb.y + 200, { steps: 10 }); await page.mouse.up();
  expect(Math.abs(await colW() - 450)).toBeLessThan(3);
  expect(await rateComes('10c-c64-speed-narrow')).toBeGreaterThan(45);
  await shot(page, '10c-c64-speed-narrow-100');
  await page.mouse.move(sb.x + sb.width / 2 + (w0 - 450), sb.y + 200); await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 200, { steps: 10 }); await page.mouse.up();
  await speed.selectOption({ label: 'Turbo' });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(now).toHaveCount(0);
  // (measured again when a busy computer had no more to give the C64 just then than its own speed takes)
  let turbo = await ran(2000);
  for (let i = 0; i < 3 && turbo <= own * 1.3; i++) turbo = await ran(2000);
  expect(turbo).toBeGreaterThan(own * 1.3);
  // the choice is kept with the screen's settings
  await expect(speed).toHaveValue('0');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').speed)).toBe(0);
  await speed.selectOption({ label: '100%' });
  await asmRunsIn(page, 'memory');
});

test('Over at a loop\'s branch in the Assembler\'s debugger: the loop run to its end (F6 and the button), the routine it calls run in it, a JSR in the loop gone over alone; a raster wait in the whole C64; a step elsewhere; no Loop button', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'loops');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:', '        ldx #5', 'loop:   jsr count', '        dex', '        bne loop', '        ldy #3',
    'wait:   lda $d012', '        cmp #$80', '        bne wait', '        rts', 'count:  inc $c000', '        rts', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const over = page.getByRole('button', { name: /^Over(F6)?$/ });
  // memory only: F6 in the code on the jsr in the loop goes over the routine alone, on the bne that closes the loop it
  // runs the loop to its end: on to line 7, X counted down to 0, the routine run each time
  await asmRunsIn(page, 'memory');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('main.asm line 3');
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(status).toContainText('main.asm line 4');
  await expect(page.getByRole('button', { name: /^Loop\b/ })).toHaveCount(0);
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('F6');
  await expect(status).toContainText('main.asm line 5');
  await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
  await page.keyboard.press('F8');
  await expect(status).toContainText('main.asm line 6');
  await page.keyboard.press('F6');
  await expect(status).toContainText('main.asm line 7');
  await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$00');
  // on the ldy, which closes no loop: a step
  await over.click();
  await expect(status).toContainText('main.asm line 8');
  await page.getByRole('button', { name: 'Stop' }).click();

  // the whole C64: the loop (interrupts come and go in it), then a wait for raster line $80 run to its end from its bne
  await asmRunsIn(page, 'c64');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Step/ }).click();
  await over.click();
  await expect(status).toContainText('main.asm line 5');
  await page.getByRole('button', { name: /^Step/ }).click();
  await over.click();
  await expect(status).toContainText('main.asm line 7');
  for (const line of [8, 9, 10]) {
    await page.getByRole('button', { name: /^Step/ }).click();
    await expect(status).toContainText(`main.asm line ${line}`);
  }
  await over.click();
  // (the debugger's buttons all in the toolbar: Stop not pushed out of it)
  const bar = page.locator('.scr-main .toolbar').first();
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(status).toContainText('main.asm line 11');
  await expect(regs.getByRole('row', { name: /^A/ })).toContainText('$80');
  await shot(page, '54-asm-loop');
  await page.getByRole('button', { name: 'Stop' }).click();
  await asmRunsIn(page, 'memory');
});

test('a Pause in the Assembler\'s debugger lights the line the run stands at for a moment: over its mark, again at the next Pause, not at a step', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'spin');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', 'loop:   inc $d020', '        jmp loop', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  const editor = page.locator('.scr-editor'), lit = editor.locator('.pc-flash'), mark = editor.locator('.scr-pc-line');
  const pause = page.getByRole('button', { name: 'Pause' }), cont = page.getByRole('button', { name: /^Continue/ });
  await asmRunsIn(page, 'memory');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('main.asm line 3');
  await expect(lit).toHaveCount(0);
  const runAndPause = async () => {
    await cont.click();
    await expect(pause).toBeVisible();
    await page.waitForTimeout(250);
    const t = Date.now();
    await pause.click();
    await expect(cont).toBeEnabled();
    return t;
  };
  // Pause: a band over the PC's line, which flares up and goes; the mark stays
  const t = await runAndPause();
  await expect(status).toContainText(/main\.asm line [34]/);
  await expect(lit).toHaveCount(1);
  expect(Math.abs((await lit.boundingBox())!.y - (await mark.boundingBox())!.y)).toBeLessThan(1);
  expect(await lit.evaluate(e => getComputedStyle(e).animationName)).toMatch(/^pc-flash-band(-still)?$/);
  await shot(page, '56-asm-pause-lit');
  await expect(lit).toHaveCount(0, { timeout: 5000 });
  const took = Date.now() - t;
  expect(took).toBeGreaterThan(1200);
  expect(took).toBeLessThan(3500);
  await expect(mark).toHaveCount(1);
  // a second Pause while the first is still lit: lit anew, from the start of its animation
  const animated = () => lit.evaluate(e => Number(e.getAnimations()[0]?.currentTime ?? -1));
  await runAndPause();
  await expect(lit).toHaveCount(1);
  await page.waitForTimeout(700);
  expect(await animated()).toBeGreaterThan(500);
  await runAndPause();
  await expect(lit).toHaveCount(1);
  expect(await animated()).toBeLessThan(500);
  // a step takes it away at once
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(lit).toHaveCount(0, { timeout: 600 });
  await page.getByRole('button', { name: 'Stop' }).click();
});

test('steps back in the Assembler\'s debugger: Back, Back over a routine that returned and Back out to its JSR in the whole C64, their keys in the code, a click in the timeline under the screen, and none with Rewind off or in memory only', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'back');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:', '        ldx #5', 'loop:   jsr count', '        dex', '        bne loop', '        ldy #3',
    'wait:   lda $d012', '        cmp #$80', '        bne wait', '        rts', 'count:  inc $c000', '        rts', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const tools = page.getByRole('group', { name: 'Debugging' });
  const back = tools.getByRole('button', { name: /^Back(?! o)/ }), backOver = tools.getByRole('button', { name: /^Back over/ }), backOut = tools.getByRole('button', { name: /^Back out/ });
  const step = tools.getByRole('button', { name: /^Step/ });
  /** the row put on a direction with its switch (spec 10.7, Framåt och bakåt): its steps, or its steps back */
  const direction = async (to: 'Forward' | 'Backward') => {
    const radio = tools.getByRole('radiogroup', { name: 'Direction' }).getByRole('radio', { name: to });
    // (not when it is picked: a click on the direction picked goes in it, as Continue or Run back)
    if (!(await radio.isChecked())) await radio.click();
    await expect(radio).toBeChecked();
  };

  await test.step('memory only has no steps back', async () => {
    await asmRunsIn(page, 'memory');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3');
    await expect(back).toHaveCount(0);
    await expect(tools.getByRole('radiogroup', { name: 'Direction' })).toHaveCount(0);
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Alt+F8');
    await expect(toast(page, /Going back needs the whole C64 \(Runs in: Whole C64\): this run is in memory only/)).toBeVisible();
    await tools.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('the whole C64: Back to before the instruction it ran last, none further back than where the program started', async () => {
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    // forwards the steps, backwards the steps back in their places
    await expect(back).toHaveCount(0);
    await direction('Backward');
    await expect(step).toHaveCount(0);
    await expect(back).toBeDisabled();
    await expect(backOut).toBeDisabled();
    await expect(tools.getByRole('button', { name: /^Run back/ })).toBeDisabled();
    await direction('Forward');
    await step.click();
    await expect(status).toContainText('main.asm line 4');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
    await direction('Backward');
    await back.click();
    await expect(status).toContainText('main.asm line 3');
    await expect(regs.getByRole('row', { name: /^X/ })).not.toContainText('$05');
    await expect(back).toBeDisabled();
    // (the debugger's buttons all in the toolbar, on Backward and on Forward: Stop not pushed out of it)
    const bar = page.locator('.scr-main .toolbar').first();
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await direction('Forward');
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await step.click();
    await expect(status).toContainText('main.asm line 4');
  });

  await test.step('Back out to the JSR that called the routine, Back over all of a routine that returned', async () => {
    await step.click();
    await expect(status).toContainText('main.asm line 12');
    await direction('Backward');
    await backOut.click();
    await expect(status).toContainText('main.asm line 4');
    // (in the main line: BASIC called the program before the past kept)
    await expect(backOut).toBeDisabled();
    await direction('Forward');
    await tools.getByRole('button', { name: /^Over/ }).click();
    await expect(status).toContainText('main.asm line 5');
    await direction('Backward');
    await backOver.click();
    await expect(status).toContainText('main.asm line 4');
    await shot(page, '55-asm-back');
  });

  await test.step('the keys in the code: on Forward the steps\' with Alt, Alt+F8, Alt+F6 and Alt+Shift+F6; on Backward the steps\' own', async () => {
    await direction('Forward');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('F6');
    await expect(status).toContainText('main.asm line 5');
    await page.keyboard.press('F8');
    await expect(status).toContainText('main.asm line 6');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
    await page.keyboard.press('Alt+F8');
    await expect(status).toContainText('main.asm line 5');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
    await page.keyboard.press('Alt+F6');
    await expect(status).toContainText('main.asm line 4');
    await page.keyboard.press('F8');
    await expect(status).toContainText('main.asm line 12');
    await page.keyboard.press('Alt+Shift+F6');
    await expect(status).toContainText('main.asm line 4');
    // on Backward Step's key is Back's (to the LDX before the first JSR); Continue's is Run back's, which has nothing
    // behind the program's first instruction to go back to
    await direction('Backward');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('F8');
    await expect(status).toContainText('main.asm line 3');
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /^No further back: this is the earliest the run's past is kept from/)).toBeVisible();
    await direction('Forward');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('F8');
    await expect(status).toContainText('main.asm line 4');
  });

  const screen = page.getByRole('region', { name: 'C64 screen' });
  const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ });
  const times = async () => {
    const label = (await loads.getAttribute('aria-label'))!, set = /the C64 set back to (\d+\.\d+) s/.exec(label);
    return { end: Number(/^Disk and tape timeline: (\d+\.\d+) s/.exec(label)![1]), back: set ? Number(set[1]) : null };
  };

  await test.step('the timeline under the screen: a click sets the whole C64 back to that time, and Back steps on from there', async () => {
    // the program returns to BASIC: on at READY for a second and a half of the C64's time
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(async () => (await times()).end, { timeout: 60_000 }).toBeGreaterThan(1.5);
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(step).toBeEnabled();
    const end = (await times()).end, box = (await loads.boundingBox())!;
    const x = box.x + 42 + (0.5 / Math.max(end, 5)) * (box.width - 42), y = box.y + 13 + 8;
    await page.mouse.move(x, y);
    await expect(screen.getByRole('group', { name: /^At \d/ })).toContainText('Click: the C64 back to this time');
    await page.mouse.click(x, y);
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[45]\d s/);
    expect((await times()).end).toBe(end);
    await direction('Backward');
    await expect(back).toBeEnabled();
    await back.click();
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[45]\d s/);
  });

  await test.step('Rewind off: nothing is kept and Back says so', async () => {
    const box = (await loads.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + 13 + 8, { button: 'right' });
    await page.getByRole('menuitemcheckbox', { name: 'Going back in time (Rewind)' }).click();
    await expect(back).toBeDisabled();
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Alt+F8');
    await expect(toast(page, /Going back needs the run's past kept: Rewind in the C64 screen's Views/)).toBeVisible();
    await tools.getByRole('button', { name: 'Stop' }).click();
    await asmRunsIn(page, 'memory');
  });
});

test('Run back in the Assembler\'s debugger: after Continue past a breakpoint in a loop, Run back stops at it the last time first, the machine as Continue left it there (Ctrl+Enter on Backward, Ctrl+Alt+Enter on Forward, the button), Pause in its place while it goes; to the program\'s start when none is on the way, and Continue plays the same run again', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'runback');
  mkdirSync(dir);
  // a loop of three rounds, a frame each (it waits for raster line $80), with a breakpoint on its STX; then back to BASIC
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:  ldx #0', 'loop:   inx', '        stx $c000', '        lda #$80', 'wait:   cmp $d012', '        bne wait',
    'past:   cmp $d012', '        beq past', '        cpx #3', '        bne loop', '        rts', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor').first();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const tools = page.getByRole('group', { name: 'Debugging' });
  const runBack = tools.getByRole('button', { name: /^Run back/ }), cont = tools.getByRole('button', { name: /^Continue/ });
  const direction = async (to: 'Forward' | 'Backward') => {
    const radio = tools.getByRole('radiogroup', { name: 'Direction' }).getByRole('radio', { name: to });
    // (not when it is picked: a click on the direction picked goes in it, as Continue or Run back)
    if (!(await radio.isChecked())) await radio.click();
    await expect(radio).toBeChecked();
  };
  /** keys to the code: its editor clicked, and in focus */
  const inCode = async () => { await editor.locator('.view-lines').click(); await expect(editor.locator('.inputarea')).toBeFocused(); };
  /** the machine as the panel shows it: the instructions and cycles run, the registers and the stack */
  const machine = async () => [await dbgPanel.locator('.dbg-count').innerText(), await regs.innerText(), await dbgPanel.getByRole('table', { name: 'Stack' }).innerText()].join('\n');
  const atStop = async (x: string) => {
    await expect(status).toContainText('main.asm line 4');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText(x);
    await expect(dbgPanel).toContainText('Stopped at the breakpoint on main.asm line 4');
  };
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ });
  const end = async () => Number(/^Disk and tape timeline: (\d+\.\d+) s/.exec((await loads.getAttribute('aria-label'))!)![1]);
  const stops: string[] = [];

  await test.step('a breakpoint on the STX in the loop: Continue stops at it three times, a frame apart; Run back has nothing behind the start', async () => {
    const box = await editor.locator('.line-numbers', { hasText: /^4$/ }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2', { timeout: 30_000 });
    await direction('Backward');
    await expect(runBack).toBeDisabled();
    await direction('Forward');
    for (const x of ['$01', '$02', '$03']) {
      await cont.click();
      await atStop(x);
      stops.push(await machine());
    }
    expect(new Set(stops).size).toBe(3);
  });

  await test.step('Continue past it back to BASIC, then Run back with Ctrl+Enter on Backward: Pause in its place while it goes, and it stops at the third time, the machine as Continue left it', async () => {
    await cont.click();
    await expect.poll(end, { timeout: 60_000 }).toBeGreaterThan(1.5);
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(cont).toBeEnabled();
    await expect(status).not.toContainText('main.asm line 4');
    await direction('Backward');
    await expect(runBack).toBeEnabled();
    await screenView(screen, 'Raster view', true);
    await inCode();
    await page.keyboard.press('Control+Enter');
    // (the film of a second and a half of the C64's time, at its own speed)
    await expect(status).toHaveText('Running back…');
    await expect(tools.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(runBack).toHaveCount(0);
    // the film's frames with their raster lines and the beam (READY's screen: 25 bad lines), while it goes
    await page.waitForTimeout(700);
    await expect(screen.getByRole('group', { name: /^Cycles the VIC took, line by line/ })).toHaveAttribute('aria-label', /: 25 bad lines, sprite fetches on 0 lines/);
    await expect(screen.getByRole('group', { name: /^Raster beam\./ })).toBeAttached();
    await expect(status).toHaveText('Running back…');
    await expect(toast(page, /^Ran back [\d,]+ instructions to \d+\.\d+ s: the breakpoint on main\.asm line 4/)).toBeVisible({ timeout: 30_000 });
    await atStop('$03');
    expect(await machine()).toBe(stops[2]);
    await shot(page, '55-asm-run-back');
  });

  await test.step('Ctrl+Alt+Enter on Forward: the time before, the button on Backward: the first time, each as Continue left it', async () => {
    await direction('Forward');
    await inCode();
    await page.keyboard.press('Control+Alt+Enter');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$02');
    await atStop('$02');
    expect(await machine()).toBe(stops[1]);
    await direction('Backward');
    await runBack.click();
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$01');
    await atStop('$01');
    expect(await machine()).toBe(stops[0]);
  });

  await test.step('none on the way: to the program\'s first instruction, and Continue from there stops where it stopped first; a direction\'s arrow clicked twice runs in it', async () => {
    const arrow = (to: 'Forward' | 'Backward') => tools.getByRole('radiogroup', { name: 'Direction' }).getByRole('radio', { name: to });
    // (the row on Backward: its arrow clicked again is Run back)
    await arrow('Backward').click();
    await expect(toast(page, /^Ran back to 0\.00 s, the earliest time the run's past is kept from: no breakpoint stopped it on the way/)).toBeVisible();
    await expect(status).toContainText('main.asm line 2');
    await expect(runBack).toBeDisabled();
    // Forward's arrow: the first click puts the row on Forward, the second is Continue
    await arrow('Forward').click();
    await expect(cont).toBeEnabled();
    await expect(status).toContainText('main.asm line 2');
    await arrow('Forward').click();
    await atStop('$01');
    expect(await machine()).toBe(stops[0]);
    await cont.click();
    await atStop('$02');
    expect(await machine()).toBe(stops[1]);
    // (on Forward, one click on its arrow is Continue)
    await arrow('Forward').click();
    await atStop('$03');
    expect(await machine()).toBe(stops[2]);
  });
  await tools.getByRole('button', { name: 'Stop' }).click();
  await asmRunsIn(page, 'memory');
});

test('Run starts the program in Mimir\'s C64 until VICE is picked on its arrow: built with KickAss.jar, then Debug in the whole C64 going on at once, what Debug runs in as it was picked; VICE from the menu runs it there and is Run\'s from then on', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'needs KickAss.jar');
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  const dir = join(work, 'runmimir');
  mkdirSync(dir);
  // the border's colour counted up for ever
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  inc $d020', '        jmp start', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const bar = page.locator('.asm-toolbar'), tools = page.getByRole('group', { name: 'Debugging' });
  const run = bar.getByRole('button', { name: /^Run/ }), stat = page.locator('.scr-run-stat');
  const runKey = async () => { await page.locator('.scr-editor .view-lines').click(); await page.keyboard.press('Control+Enter'); };

  await test.step('as it starts: Run says Mimir\'s C64, and its arrow\'s menu has it ticked', async () => {
    await expect(run).toHaveAttribute('title', /^Build main\.asm with KickAss\.jar and run it in Mimir's C64: Debug in the whole C64 going on in the C64's time, the screen beside the code \(Ctrl\+Enter or F5\)/);
    await expect(bar.getByRole('button', { name: 'Build and release' })).toHaveAttribute('title', /^Where Run starts the program \(now Mimir's C64; the other is a click away\)/);
    await bar.getByRole('button', { name: 'Build and release' }).click();
    await expect(page.getByRole('menu').getByRole('menuitemcheckbox', { name: /^Mimir's C64/ })).toBeChecked();
    await expect(page.getByRole('menu').getByRole('menuitemcheckbox', { name: /^VICE/ })).not.toBeChecked();
    await bar.getByRole('button', { name: 'Build and release' }).click();
    await expect(page.getByRole('menu')).toBeHidden();
  });

  await test.step('Ctrl+Enter: built, then the whole C64 runs it on in its time though Debug is set to memory only, which it stays', async () => {
    await asmRunsIn(page, 'memory');
    await runKey();
    await expect(toast(page, /^Mimir's C64 runs main\.prg \(RUN typed at READY\): Pause, Step and Stop are in the debugger's bar\. VICE is in the menu on Run's arrow$/)).toBeVisible({ timeout: 60_000 });
    await expect(stat).toContainText(/^Built main\.prg, .* · Mimir's C64 runs it \(RUN typed at READY\)$/);
    expect(existsSync(join(dir, 'out', 'main.prg'))).toBe(true);
    await expect(page.getByRole('note').filter({ hasText: 'Debugging in the whole C64' })).toBeVisible();
    const pause = tools.getByRole('button', { name: 'Pause' });
    await expect(pause).toBeVisible();
    await page.waitForTimeout(300);
    await pause.click();
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toBeHidden();
    await expect(bar.getByRole('button', { name: 'What Debug runs in' })).toHaveAttribute('title', /memory only$/);
  });

  await test.step('VICE from the arrow\'s menu: started there now (a Windows program that ends at once stands in), and by Ctrl+Enter from then on, kept for the next start', async () => {
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    await fromAsmRunMenu(page, /^VICE/);
    await expect(stat).toContainText('VICE started it', { timeout: 60_000 });
    await expect(run).toHaveAttribute('title', /^Build main\.asm with KickAss\.jar and start it in VICE \(Ctrl\+Enter or F5\)/);
    expect(await page.evaluate(() => localStorage.getItem('kr.runIn'))).toBe('"vice"');
    // (built again: the PRG is there anew, and VICE has it; no Debug)
    rmSync(join(dir, 'out', 'main.prg'));
    await runKey();
    await expect.poll(() => existsSync(join(dir, 'out', 'main.prg')), { timeout: 60_000 }).toBe(true);
    await expect(stat).toContainText('VICE started it', { timeout: 60_000 });
    await expect(tools).toBeHidden();
  });

  await test.step('Mimir\'s C64 from the menu again: the whole C64 runs it', async () => {
    await fromAsmRunMenu(page, /^Mimir's C64/);
    await expect(stat).toContainText('Mimir\'s C64 runs it (RUN typed at READY)', { timeout: 60_000 });
    await expect(tools.getByRole('button', { name: 'Pause' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('kr.runIn'))).toBe('"mimir"');
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toBeHidden();
  });
});

/** An Action Replay with a start menu (hardware type 1, four banks of 8 KB). Bank 0 starts (CBM80): it waits for F3
 *  (the keyboard's column 0, row 5), then switches itself off from RAM and resets the C64, as the real one's Normal
 *  reset:
 *    8009 sei / 800a lda #$ff / 800c sta $dc02 / 800f lda #$00 / 8011 sta $dc03
 *    8014 ldx #7 / 8016 lda $802e,x / 8019 sta $033c,x / 801c dex / 801d bpl $8016
 *    801f lda #$fe / 8021 sta $dc00 / 8024 lda $dc01 / 8027 and #$20 / 8029 bne $8024 / 802b jmp $033c
 *    802e lda #$06 / 8030 sta $de00 / 8033 jmp $fce2
 *  Its NMI routine, at $e300 in Ultimax mode, ends the freeze (lda #$40 / sta $de00) */
const menuCrt = (): Uint8Array => {
  const out = new Uint8Array(0x40 + 4 * (0x10 + 0x2000)).fill(0xff);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  out.fill(0, 0, 0x40);
  text(0, 'C64 CARTRIDGE   '); out[0x13] = 0x40; out[0x14] = 1; out[0x17] = 1; out[0x18] = 0; out[0x19] = 1; text(0x20, 'MENU');
  for (let i = 0; i < 4; i++) {
    const p = 0x40 + i * 0x2010;
    out.fill(0, p, p + 0x10);
    text(p, 'CHIP'); out[p + 6] = 0x20; out[p + 7] = 0x10; out[p + 11] = i; out[p + 12] = 0x80; out[p + 14] = 0x20;
  }
  const rom = 0x50;
  out.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30,
    0x78, 0xa9, 0xff, 0x8d, 0x02, 0xdc, 0xa9, 0x00, 0x8d, 0x03, 0xdc,
    0xa2, 0x07, 0xbd, 0x2e, 0x80, 0x9d, 0x3c, 0x03, 0xca, 0x10, 0xf7,
    0xa9, 0xfe, 0x8d, 0x00, 0xdc, 0xad, 0x01, 0xdc, 0x29, 0x20, 0xd0, 0xf9, 0x4c, 0x3c, 0x03,
    0xa9, 0x06, 0x8d, 0x00, 0xde, 0x4c, 0xe2, 0xfc], rom);
  out.set([0xa9, 0x40, 0x8d, 0x00, 0xde], rom + 0x300);
  out.set([0x00, 0xe3], rom + 0x1ffa);
  return out;
};

test('a cartridge attached to Mimir\'s C64 in the Assembler: the whole C64 is taken past the cartridge\'s start menu to READY and the program started there, its menu in the screen\'s head freezes it, leaves the start to it and detaches it, and the Reset button beside it starts the cartridge anew', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'attach'), crt = join(work, 'freezer.crt');
  mkdirSync(dir);
  writeFileSync(crt, menuCrt());
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  inc $d020', '        jmp start', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const tools = page.getByRole('group', { name: 'Debugging' }), dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const cartBtn = screen.getByRole('button', { name: 'Cartridge', exact: true }), cartMenu = page.getByRole('menu', { name: 'Cartridge in the expansion port' });
  const name = 'Action Replay V5 (freezer.crt)', nameRe = name.replace(/[()]/g, '\\$&');
  const tick = cartMenu.getByRole('menuitemcheckbox', { name: 'Start the program at READY' });
  const reset = screen.getByRole('button', { name: 'Reset the C64', exact: true });
  const ready = `Debugging in the whole C64 (${name} attached, F3 pressed in its start menu): RUN was typed at READY and the program stopped at its first instruction.`;

  await test.step('Debug with nothing attached: RUN typed at READY, the port empty', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 2', { timeout: 30_000 });
    await expect(page.getByRole('note').filter({ hasText: 'RUN was typed at READY' })).toBeVisible();
    await expect(cartBtn).not.toHaveClass(/\bon\b/);
    await cartBtn.click();
    await expect(cartMenu).toContainText('Expansion port: empty');
  });

  await test.step('Attach: the run starts anew, the cartridge taken past its start menu to READY and the program started there', async () => {
    await stubDialogs(app, { open: [crt] });
    await cartMenu.getByRole('menuitem', { name: 'Attach a cartridge… (.crt)' }).click();
    await expect(toast(page, new RegExp(`^Attached ${nameRe}: Mimir's whole C64 is switched on with it in its expansion port and taken to READY, past the cartridge's start menu`))).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: ready })).toBeVisible({ timeout: 30_000 });
    await expect(cartBtn).toHaveClass(/\bon\b/);
    const pause = tools.getByRole('button', { name: 'Pause' });
    await expect(pause).toBeVisible();
    await pause.click();
    const on = tools.getByRole('button', { name: /^Continue/ }), regs = dbgPanel.getByRole('table', { name: 'Registers' });
    await expect(on).toBeVisible();
    // (the program's loop: inc $d020 at $080e, jmp at $0811. A Pause stops the C64 where it is, and that can be in the
    // KERNAL's interrupt, which the loop is in a fifteenth of its time: then on and paused again. The run after an
    // attach starts with an animation frame and the interrupt comes 60 times a second, so with a display of 60 or
    // 120 Hz the first Pause is in the same part of it each time)
    await expect(async () => {
      if (!/\$08(0e|11)/.test(await regs.innerText())) { await on.click(); await expect(pause).toBeVisible(); await pause.click(); await expect(on).toBeVisible(); }
      await expect(regs).toContainText(/\$08(0e|11)/, { timeout: 500 });
    }).toPass({ timeout: 20_000 });
  });

  await test.step('Freeze in its menu: the next instruction is followed by the cartridge\'s NMI routine', async () => {
    await cartBtn.click();
    await expect(cartMenu.getByRole('menuitem')).toHaveText(['Freeze: press its button', 'Attach another cartridge… (.crt)', 'Detach it']);
    await expect(tick).toHaveAttribute('aria-checked', 'true');
    await cartMenu.getByRole('menuitem', { name: 'Freeze: press its button' }).click();
    await expect(toast(page, /^The freeze button is pressed: the CPU takes its NMI after the next instruction/)).toBeVisible();
    await tools.getByRole('button', { name: /^Step/ }).first().click();
    await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText('$e300');
  });

  await test.step('Reset beside it: the C64 stands at its reset, the freeze over; run on, the cartridge waits in its start menu with nothing pressed', async () => {
    await expect(reset).toBeEnabled();
    await reset.click();
    await expect(toast(page, `The C64 is reset with ${name} in its expansion port: the cartridge starts anew (its start menu, where it has one). Memory is as it was, the program still in it, and nothing is typed. Continue or Step runs it on from the reset`)).toBeVisible();
    await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText('$fce2');
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect(tools.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.waitForTimeout(1500);
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText(/\$80(24|27|29)/);
  });

  await test.step('the start left to the cartridge: the run starts anew from the cartridge\'s reset, which waits in its menu', async () => {
    await cartBtn.click();
    await tick.click();
    await expect(toast(page, new RegExp(`^The start is left to ${nameRe}: the C64 starts from the cartridge's reset with the program in memory, and nothing is typed`))).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: `Debugging in the whole C64, from the reset of ${name}, attached to the C64 with the start left to it: the program in memory and nothing typed.` })).toBeVisible({ timeout: 30_000 });
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    // (its loop that reads the keyboard)
    await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText(/\$80(24|27|29)/);
    await cartBtn.click();
    await expect(tick).toHaveAttribute('aria-checked', 'false');
    await tick.click();
    await expect(toast(page, new RegExp(`^Mimir starts the program with ${nameRe}: the C64 is taken to READY`))).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: ready })).toBeVisible({ timeout: 30_000 });
  });

  await test.step('Detach: the run starts anew with RUN and nothing in the port; stopped, the cartridge is put back and the next Debug starts with it', async () => {
    await cartBtn.click();
    await cartMenu.getByRole('menuitem', { name: 'Detach it' }).click();
    await expect(toast(page, `Detached ${name}: Mimir's C64 starts the program with nothing in its expansion port`)).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: 'Debugging in the whole C64: RUN was typed at READY' })).toBeVisible({ timeout: 30_000 });
    await expect(cartBtn).not.toHaveClass(/\bon\b/);
    await tools.getByRole('button', { name: 'Pause' }).click();
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toBeHidden();
    // (the screen stays beside the code, its head with the port; with no C64 running there is none to reset)
    await expect(reset).toBeDisabled();
    await cartBtn.click();
    await cartMenu.getByRole('menuitem', { name: `Attach ${name} again` }).click();
    await expect(toast(page, new RegExp(`^Attached ${nameRe}`))).toBeVisible();
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(page.getByRole('note').filter({ hasText: ready })).toBeVisible({ timeout: 30_000 });
    await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 2');
    await expect(dbgPanel.getByRole('table', { name: 'Registers' })).toContainText('$080e');
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toBeHidden();
    await cartBtn.click();
    await cartMenu.getByRole('menuitem', { name: 'Detach it' }).click();
    await expect(cartBtn).not.toHaveClass(/\bon\b/);
  });
});

test('a macro\'s own code in the Assembler\'s debugger: Step goes into it (its file at its line, the call\'s line marked), Over runs the rest, a breakpoint in its body stops in it', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'macros');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['#import "border.asm"', 'BasicUpstart2(start)', 'start:', '        ldx #3', '        :SetBorder(2)', '        dex', '        rts', ''].join('\n'));
  writeFileSync(join(dir, 'border.asm'), ['.macro SetBorder(c) {', '        lda #c', '        sta $d020', '}', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'memory');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' }), status = dbgPanel.getByRole('status');
  const editor = page.locator('.scr-editor').first();
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('main.asm line 4');
  // Step: into the macro, its own line shown in its file
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(status).toContainText('border.asm line 2, in SetBorder() (called on main.asm line 5)');
  await expect(shownTab(page)).toHaveAccessibleName('border.asm');
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('2');
  await expect(editor.locator('.scr-pc-line')).toHaveCount(1);
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(status).toContainText('border.asm line 3, in SetBorder()');
  // the line that calls it marked in main.asm
  await page.getByRole('tab', { name: /^main\.asm/ }).click();
  await expect(editor.locator('.scr-call-line')).toHaveCount(1);
  await expect(editor.locator('.scr-pc-line')).toHaveCount(0);
  await shot(page, '55-asm-macro-debug');
  await page.getByRole('button', { name: 'Stop' }).click();

  // Over in its code: the rest of it, back after the call (A as the macro left it)
  await page.getByRole('button', { name: /^Debug/ }).click();
  await page.getByRole('button', { name: /^Step/ }).click();
  await expect(status).toContainText('border.asm line 2');
  await page.getByRole('button', { name: /^Over/ }).click();
  await expect(status).toContainText('main.asm line 6');
  await expect(dbgPanel.getByRole('table', { name: 'Registers' }).getByRole('row', { name: /^A/ })).toContainText('$02');
  await page.getByRole('button', { name: 'Stop' }).click();

  // a breakpoint on the macro's sta: Continue stops there
  await page.getByRole('tab', { name: /^border\.asm/ }).click();
  const box = await editor.locator('.line-numbers', { hasText: /^3$/ }).boundingBox();
  const glyph = await editor.locator('.glyph-margin').boundingBox();
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(editor.locator('.scr-bp')).toHaveCount(1);
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('main.asm line 4');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(dbgPanel).toContainText('Stopped at the breakpoint on border.asm line 3, in SetBorder()');
  await page.getByRole('button', { name: 'Stop' }).click();

  // (the breakpoint stays: nothing calls SetBorder any more) a macro of a file outside the folder (a library of macros imported by its path): its code shown read only
  const lib = join(work, 'maclib');
  mkdirSync(lib);
  writeFileSync(join(lib, 'colours.asm'), ['.macro Black() {', '        lda #0', '        sta $d021', '}', ''].join('\n'));
  await page.getByRole('tab', { name: /^main\.asm/ }).click();
  writeFileSync(join(dir, 'main.asm'), [`#import "${join(lib, 'colours.asm').replace(/\\/g, '/')}"`, '#import "border.asm"', 'BasicUpstart2(start)', 'start:', '        :Black()', '        rts', ''].join('\n'));
  await expect.poll(() => editorText(page)).toContain(':Black()');
  // (checked again with the file from outside: the BASIC line, lda #0, sta $d021, rts)
  await expect(page.locator('.scr-check')).toContainText('18 bytes', { timeout: 15_000 });
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(status).toContainText('colours.asm line 2, in Black() (called on main.asm line 5)');
  await expect(editor.locator('.scr-pc-line')).toHaveCount(1);
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('2');
  await page.getByRole('button', { name: 'Stop' }).click();
});

test('Raster time in the Assembler: a raster IRQ measured as the program runs in the whole C64, the line it starts on, its raster lines and cycles, its routine\'s line; kept as the run was stopped', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'raster');
  mkdirSync(dir);
  // a raster IRQ through the KERNAL's $0314 on line $80: the border lighter for 100 loops, then the KERNAL's $ea31
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  sei', '  lda #$7f', '  sta $dc0d', '  lda $dc0d',
    '  lda #<irq', '  sta $0314', '  lda #>irq', '  sta $0315', '  lda #$80', '  sta $d012', '  lda $d011', '  and #$7f', '  sta $d011',
    '  lda #1', '  sta $d01a', '  asl $d019', '  cli', 'loop:', '  jmp loop', 'irq:', '  inc $d020', '  ldx #100', '!d:', '  dex', '  bne !d-',
    '  dec $d020', '  asl $d019', '  jmp $ea31', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const tab = page.getByRole('tab', { name: /^Raster time/ });
  const pane = page.getByRole('tabpanel', { name: 'Raster time' });

  // before a run in the whole C64: how to get one
  await tab.click();
  await expect(pane).toContainText('Raster time is measured while the program runs in the whole C64');
  await asmRunsIn(page, 'c64');
  await page.getByRole('button', { name: /^Debug/ }).click();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(dbgPanel.getByRole('status')).toContainText('main.asm line 3', { timeout: 30_000 });
  // stopped at its first instruction: no interrupt yet
  await expect(pane).toContainText('No interrupt has come in the last frames');

  // Continue: the raster IRQ's routine, live
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(pane.getByRole('status')).toContainText('Running · the last');
  const row = pane.getByRole('table', { name: 'Interrupts' }).locator('tbody tr');
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  await expect(row.locator('td').nth(0)).toHaveText('irq');
  await expect(row.locator('td').nth(1)).toHaveText('raster IRQ, line 128 ($80)');
  await expect(row.locator('td').nth(2)).toHaveText('128 ($80)');
  await expect(row.locator('td').nth(7)).toHaveText('1×');
  // its own code (the KERNAL's way in and 100 loops of 5 cycles) and to its RTI ($ea31 after it), in cycles; lines
  const num = async (i: number) => Number(((await row.locator('td').nth(i).textContent()) ?? '').split('–').pop()!.replace(/,/g, ''));
  await expect.poll(() => num(4)).toBeGreaterThan(500);
  expect(await num(4)).toBeLessThan(650);
  expect(await num(5)).toBeGreaterThan(await num(4));
  expect(await num(3)).toBeGreaterThanOrEqual(Math.ceil((await num(5)) / 63));
  await expect(pane).toContainText(/The interrupts take [\d.]+% of each frame/);
  await expect(pane.getByRole('img', { name: /The frame's raster lines 0-311: 1 interrupt in it/ })).toBeVisible();
  await expect(pane.locator('.rt-span.own')).toHaveCount(1);
  await expect(pane.getByRole('list', { name: 'What the raster time warns of' })).toHaveCount(0);
  await shot(page, '48-asm-raster-time');

  // the routine's name: its first instruction's line in the sources (inc $d020 under irq:)
  await row.getByRole('button', { name: 'irq' }).click();
  await expect(page.locator('.scr-editor .line-numbers.active-line-number')).toHaveText('23');

  // Pause: as it stands; Stop: kept with the last run
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(pane.getByRole('status')).toContainText('Stopped · the last');
  await page.getByRole('button', { name: 'Stop' }).click();
  await tab.click();
  await expect(pane.getByRole('status')).toContainText('Stopped · the last');
  await expect(row).toHaveCount(1);
  await expect(row.locator('td').nth(0)).toHaveText('irq');
  await asmRunsIn(page, 'memory');
});

// (a small source: `* = $1000` is in both assemblers' and says nothing, spec 11.8)
for (const [lang, named, source] of [
  ['Kick Assembler', 'Kick Assembler 5.x', '* = $1000 "Main"\nstart:\n        inc $d020\n        jmp start\n'],
  ['64tass', '64tass 1.57', '*=$1000\nstart\n        inc $d020\n        jmp start\n'],
]) test(`a folder with one small ${lang} source opened: the project is for ${lang}, and the source is right in it`, async ({ workDir: work, app, page }) => {
  const dir = join(work, 'small');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), source);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  await expect(statusBar(page)).toContainText(named);
  await expect(page.locator('.scr-check')).toContainText('Ready');
});

test('the heat in the code as a run goes on: in the file the editor shows, with the Profile tab not shown, and in a file shown later; a Pause gives each line its cycles', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'heat');
  mkdirSync(dir);
  // a loop that never ends, with a call to a routine in a file of its own
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '#import "sub.asm"', 'start:', '  inx', '  jsr sub', '  jmp start', ''].join('\n'));
  writeFileSync(join(dir, 'sub.asm'), ['sub:', '  ldy #10', '!:', '  dey', '  bne !-', '  rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'memory');
  const editor = page.locator('.scr-editor'), tools = page.locator('.asm-toolbar');
  // (the panel under the code is folded to its tabs: the Profile tab is not on the screen)
  await expect(page.getByRole('tabpanel', { name: 'Profile' })).toBeHidden();
  await page.getByRole('button', { name: /^Debug/ }).click();
  await tools.getByRole('button', { name: /^Continue/ }).click();
  const pause = tools.getByRole('button', { name: 'Pause' });
  await expect(pause).toBeVisible();
  // the three lines of the loop have their heat while it runs
  await expect(editor.locator('.asm-heat')).toHaveCount(3);
  await expect(pause).toBeVisible();
  // the routine's file shown now: its four lines get theirs, the bne the hottest
  await tree(page).getByRole('treeitem', { name: 'sub.asm' }).first().click();
  await expect(page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { selected: true })).toHaveAccessibleName('sub.asm');
  await expect(editor.locator('.asm-heat')).toHaveCount(4);
  await expect(editor.locator('.asm-heat.h8')).toHaveCount(1);
  await expect(pause).toBeVisible();
  // a Pause: the hover of a line says the cycles it took in the run so far
  await pause.click();
  await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
  // (the editor shows the line the run stands at, which is in either file: the routine's again)
  await tree(page).getByRole('treeitem', { name: 'sub.asm' }).first().click();
  await expect(page.getByRole('tablist', { name: 'Open files' }).getByRole('tab', { selected: true })).toHaveAccessibleName('sub.asm');
  await expect(editor.locator('.asm-heat')).toHaveCount(4);
  await editor.locator('.view-line', { hasText: 'dey' }).click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+i');
  await expect(page.locator('.monaco-hover:not(.hidden)')).toContainText(/of the run's cycles on this line: [\d,]{4,} cycles, run [\d,]{4,} times \([\d.]+ cycles a time\)/);
  await page.keyboard.press('Escape');
});

test('Profile in the Assembler: where a run\'s time goes by routine and line, the heat in the code\'s margin with each line\'s cycles, Reset at a breakpoint, Heat in the code off', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'profile');
  mkdirSync(dir);
  // a loop of 256 (inx, bne: 512 and 767 cycles) and a call to a routine with a loop of 10
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  ldx #0', 'loop:', '  inx', '  bne loop', '  jsr sub', '  rts',
    'sub:', '  ldy #10', '!:', '  dey', '  bne !-', '  rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'memory');
  const tab = page.getByRole('tab', { name: /^Profile/ });
  const pane = page.getByRole('tabpanel', { name: 'Profile' });
  const editor = page.locator('.scr-editor');
  await tab.click();
  await expect(pane).toContainText('The profile counts where the time goes while the program runs');

  // a breakpoint on the jsr: Debug and Continue stop there, the loop counted
  const box = await editor.locator('.line-numbers', { hasText: /^7$/ }).boundingBox();
  const glyph = await editor.locator('.glyph-margin').boundingBox();
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(editor.locator('.scr-bp')).toHaveCount(1);
  await page.getByRole('button', { name: /^Debug/ }).click();
  await page.getByRole('button', { name: /^Continue/ }).click();
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(dbgPanel).toContainText('Stopped at the breakpoint on main.asm line 7', { timeout: 15_000 });
  await expect(pane.getByRole('status')).toContainText('Stopped · 1,281 cycles');
  const routines = pane.getByRole('table', { name: 'Routines' }).locator('tbody tr');
  const lines = pane.getByRole('table', { name: 'Lines' }).locator('tbody tr');
  await expect(routines.locator('td:first-child')).toHaveText(['loop', 'start']);
  await expect(lines.locator('td:first-child')).toHaveText(['main.asm:6', 'main.asm:5', 'main.asm:3']);
  await expect(lines.first().locator('td').nth(1)).toHaveText('bne loop');
  await expect(lines.first().locator('td').nth(3)).toHaveText('767');
  await expect(lines.first().locator('td').nth(4)).toHaveText('256');
  await expect(pane.getByLabel('Where the time went')).toHaveText('The program 100%');
  // the heat in the margin: the bne the hottest, the ldx the coolest
  await expect(editor.locator('.asm-heat')).toHaveCount(3);
  await expect(editor.locator('.asm-heat.h8')).toHaveCount(1);
  await expect(editor.locator('.asm-heat.h1')).toHaveCount(1);
  await expect(editor.locator('.asm-heat-line.h8')).toHaveCount(1);

  // Reset: counted again from the breakpoint, then on to the end: the call and the routine only
  await pane.getByRole('button', { name: 'Reset' }).click();
  await expect(pane).toContainText('Nothing has run since the count started.');
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Last run' })).toBeVisible();
  await tab.click();
  await expect(pane.getByRole('status')).toContainText('Stopped');
  await expect(routines.locator('td:first-child')).toHaveText(['sub', 'loop']);
  await expect(routines.first().locator('td').nth(4)).toHaveText('1');
  await expect(lines.locator('td:first-child')).toHaveText(['main.asm:13', 'main.asm:12', 'main.asm:7', 'main.asm:8', 'main.asm:14', 'main.asm:10']);
  await expect(editor.locator('.asm-heat')).toHaveCount(6);
  await shot(page, '49-asm-profile');

  // a line's hover says what it took; a click on a line in the tab shows it
  await lines.first().getByRole('button').click();
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('13');
  // (the keys are the editor's once it has the focus, which the click gives it a moment later)
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+i');
  await expect(page.locator('.monaco-hover:not(.hidden)')).toContainText('of the run\'s cycles on this line: 29 cycles, run 10 times (2.9 cycles a time)');
  await page.keyboard.press('Escape');

  // Heat in the code off: the margin plain; on again
  await pane.getByRole('checkbox', { name: 'Heat in the code' }).click();
  await expect(editor.locator('.asm-heat')).toHaveCount(0);
  await pane.getByRole('checkbox', { name: 'Heat in the code' }).click();
  await expect(editor.locator('.asm-heat')).toHaveCount(6);

  // the link in a heated line's hover hides the heat; the box ticked again shows it
  await lines.first().getByRole('button').click();
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('13');
  // (the caret is on line 13 already: only the focus says the click has been taken)
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+i');
  await page.locator('.monaco-hover:not(.hidden)').getByRole('link', { name: 'Hide the heat' }).click();
  await expect(editor.locator('.asm-heat')).toHaveCount(0);
  await expect(pane.getByRole('checkbox', { name: 'Heat in the code' })).toBeChecked();
  await pane.getByRole('checkbox', { name: 'Heat in the code' }).click();
  await pane.getByRole('checkbox', { name: 'Heat in the code' }).click();
  await expect(editor.locator('.asm-heat')).toHaveCount(6);

  // the code changed: the lines are no longer the ones that ran, the heat goes (the tab keeps its numbers); the next
  // run shows it again
  await editor.locator('.view-line').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('// more');
  await expect(editor.locator('.asm-heat')).toHaveCount(0);
  await expect(lines.first().locator('td:first-child')).toHaveText('main.asm:13');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(dbgPanel).toContainText('Stopped at the breakpoint on main.asm line 7', { timeout: 15_000 });
  await expect(editor.locator('.asm-heat')).toHaveCount(3);
});

test('Tests of routines in the Assembler: @test and @expect comments run after each check, passed with its cycles, failed with what it got on its line and in Problems; Add a test above the routine at the caret', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'tests');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  rts', '// @test "adds X to A" add A=$10 X=$20', '// @expect A=$30 C=0',
    'add:', '  stx tmp', '  clc', '  adc tmp', '  rts', 'tmp: .byte 0', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const tab = page.getByRole('tab', { name: /^Tests/ });
  const pane = page.getByRole('tabpanel', { name: 'Tests' });
  const editor = page.locator('.scr-editor');

  // run after the check: passed, with the routine's cycles (stx 4, clc 2, adc 4, rts 6), in the tab and after its line
  await tab.click();
  await expect(pane.getByRole('status')).toHaveText('1 passed');
  const row = pane.getByRole('list', { name: 'The tests' }).getByRole('listitem').first();
  await expect(row).toContainText('adds X to A');
  await expect(row).toContainText('16 cycles');
  await expect(row).toContainText('main.asm:4');
  // (Monaco draws the spaces as no-break spaces)
  await expect(editor.locator('.asm-test-ok')).toHaveText(/✓\spassed\s·\s16\scycles/);

  // the expectation changed: it fails, with what it got, on the @expect line, in Problems and in the code
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('A=$30 C=0');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.type('A=$31 C=0');
  await expect(pane.getByRole('status')).toHaveText('0 passed · 1 failed', { timeout: 10_000 });
  await expect(row).toContainText('A: expected $31 (49), got $30 (48)');
  await expect(tab.locator('.count.bad')).toHaveText('1');
  await expect(editor.locator('.asm-test-bad')).toHaveText(/✗\sfailed\s\(1\)/);
  await expect(editor.locator('.squiggly-error')).toHaveCount(1);
  await shot(page, '50-asm-tests');
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await expect(page.getByRole('list', { name: 'The tests that failed' })).toContainText('Test adds X to A: A: expected $31 (49), got $30 (48)');
  // a click on the failure: its line
  await page.getByRole('list', { name: 'The tests that failed' }).getByRole('button').click();
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('5');

  // Add a test: the caret in the routine, the lines above its label, one more test run (A and X 0: A 0, it passes)
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+f');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('stx tmp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await tab.click();
  await pane.getByRole('button', { name: 'Add a test' }).click();
  // (its line then has its result after it)
  await expect(editor.locator('.view-line', { hasText: /^\/\/\s@test\s"add"\sadd\sA=\$00/ })).toHaveCount(1);
  await expect(editor.locator('.view-line', { hasText: /^\/\/\s@expect\sA=\$00/ })).toHaveCount(1);
  await expect(pane.getByRole('status')).toHaveText('1 passed · 1 failed', { timeout: 10_000 });
  // (above add:, line 6 then: the two lines at 6 and 7)
  await expect(pane.locator('.tst').nth(1)).toContainText('main.asm:6');
  await expect(pane.locator('.tst').nth(1)).toHaveClass(/\bok\b/);
  await expect(pane.locator('.tst').nth(0)).toHaveClass(/\bbad\b/);
});

test('Zero page in the Assembler: who uses each byte on a C64, the bytes the program uses with their lines and names, a KERNAL byte it writes, the free ones suggested where a name is given an address', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'zp');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '.label ptr = $fb', 'start:', '  lda #<text', '  sta ptr', '  lda #>text', '  sta ptr+1',
    '  ldy #0', '  lda (ptr),y', '  sta $c6', '  rts', 'text: .byte 1', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const tab = page.getByRole('tab', { name: /^Zero page/ });
  const pane = page.getByRole('tabpanel', { name: 'Zero page' });
  const editor = page.locator('.scr-editor');
  await tab.click();
  await expect(tab.locator('.count')).toHaveText('3');
  await expect(pane.getByRole('status')).toHaveText('The program uses 3 bytes of the zero page: 2 free, 1 KERNAL\'s');
  // the map: who uses each byte, the program's marked (written ones underlined)
  const cell = (a: string) => pane.getByRole('gridcell', { name: a, exact: true });
  await expect(pane.getByRole('gridcell')).toHaveCount(256);
  await expect(cell('$fb')).toHaveClass(/o-free.*used.*\bw\b/);
  await expect(cell('$fc')).toHaveClass(/o-free.*used/);
  await expect(cell('$c6')).toHaveClass(/o-kernal.*used.*\bw\b/);
  await expect(cell('$02')).not.toHaveClass(/used/);
  await expect(cell('$61')).toHaveClass(/o-basic/);
  // the program's bytes: its names, whose they are, a KERNAL byte it writes warned of, the free ones left
  const used = pane.getByRole('list', { name: 'The bytes the program uses' }).getByRole('listitem');
  await expect(used.locator('button.mono').first()).toHaveText('$c6');
  await expect(used.nth(0)).toContainText('NDX');
  await expect(used.nth(0)).toContainText('the KERNAL\'s');
  await expect(used.nth(1)).toContainText('ptr');
  await expect(pane).toContainText('Free: $02, $fd-$fe');
  await shot(page, '51-asm-zero-page');
  // a byte chosen: what it is, the program's lines (a click shows one)
  await cell('$fb').click();
  await expect(pane).toContainText('The program calls it ptr and reads and writes it (a pointer, with the byte after it)');
  await pane.getByRole('button', { name: 'main.asm:9' }).click();
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('9');

  // a name given an address: the free bytes suggested, the free ones first
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('.label tmp = ');
  const suggest = page.locator('.monaco-editor .suggest-widget.visible');
  await expect(suggest).toContainText('$02', { timeout: 10_000 });
  await expect(suggest.locator('.monaco-list-row').first()).toContainText('$02');
  // (Tab takes a suggestion: Enter is a new line in the Assembler's editor)
  await page.keyboard.press('Tab');
  await expect(editor.locator('.view-line', { hasText: /^\.label\stmp\s=\s\$02$/ })).toHaveCount(1);
});

test('Likely mistakes in the Assembler: a value read as an address, code that runs into data, a label never used; in Problems and the code, put right or marked @ok with a quick fix', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'lint');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '.const COLOR = 5', 'start:', '  lda #COLOR', '  sta $d020', '  lda COLOR', '  jsr sub', '  rts',
    'sub:', '  lda #1', 'table: .byte 1, 2, 3', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor');
  await page.getByRole('tab', { name: /^Problems/ }).click();
  const list = page.getByRole('list', { name: 'Likely mistakes' });
  await expect(list.getByRole('listitem')).toHaveText([
    /main\.asm:6.*lda COLOR reads the byte at \$05, and COLOR is a value elsewhere \(#COLOR\): did you mean lda #COLOR\?/,
    /main\.asm:10.*After lda the code runs on into data \(line 11\): no rts, rti or jmp before it/,
    /main\.asm:11.*table is never used/,
  ]);
  await expect(page.getByRole('tab', { name: /^Problems/ }).locator('.count.warn')).toHaveText('2');
  // in the code: a warning on each line, an info on the label
  await expect(editor.locator('.squiggly-warning')).toHaveCount(2);
  await shot(page, '52-asm-lint');

  /** the quick fix (Ctrl+.) on the line with `text`, the one whose title starts with `title` */
  const quickFix = async (text: string, title: string) => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+f');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+.');
    // (with the keys: the menu's rows are under a layer that takes the pointer)
    const w = page.locator('.action-widget');
    await expect(w.getByText(title)).toBeVisible();
    for (let i = 0; i < 6 && !((await w.locator('.focused').textContent()) ?? '').includes(title); i++) await page.keyboard.press('ArrowDown');
    await expect(w.locator('.focused')).toContainText(title);
    await page.keyboard.press('Enter');
  };
  // the # put in: lda #COLOR, the warning gone
  await quickFix('lda COLOR', 'Put # before the value');
  await expect(editor.locator('.view-line', { hasText: /^\s+lda\s#COLOR$/ })).toHaveCount(2);
  await expect(list.getByRole('listitem')).toHaveCount(2, { timeout: 10_000 });
  // meant: the line marked // @ok, left alone from then on
  await quickFix('lda #1', 'It is meant');
  await expect(editor.locator('.view-line', { hasText: /^\s+lda\s#1\s\/\/\s@ok$/ })).toHaveCount(1);
  await expect(list.getByRole('listitem')).toHaveText([/table is never used/], { timeout: 10_000 });
  await expect(editor.locator('.squiggly-warning')).toHaveCount(0);
});

test('Likely mistakes in the Assembler: a label of sprites or a charset the VIC finds by its pointers is not "never used", one of data is', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'lint-vic');
  mkdirSync(dir);
  // (the sprite pointer and $d018 are written as numbers: ship, ship2 and font are named nowhere else)
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  lda #$80', '        sta $07f8', '        lda #$1c', '        sta $d018', '        rts',
    '        * = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $ff', 'ship2:  .fill 64, $0f', '// @end',
    '        * = $3000 "charset"', '// @block charset', 'font:   .fill 16, $55', '// @end',
    '        * = $3800 "data"', 'table:  .byte 1, 2, 3', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await expect(page.getByRole('list', { name: 'Likely mistakes' }).getByRole('listitem')).toHaveText([/main\.asm:17.*table is never used/]);
});

test('Templates in Macros and code: a raster IRQ with its line set and music with a SID of the project (a double-click), each a file imported by the main file, its init called at the caret; the program assembles', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'templates');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  sei', 'loop:', '  jmp loop', ''].join('\n'));
  // a PSID whose music is at $c000: init $c000, play $c004, 3 songs
  const h = new Uint8Array(0x7c);
  h.set([...'PSID'].map(c => c.charCodeAt(0)), 0);
  h[5] = 2; h[7] = 0x7c; h[0x0a] = 0xc0; h[0x0c] = 0xc0; h[0x0d] = 0x04; h[0x0f] = 3; h[0x11] = 1;
  h.set([...'Test tune'].map(c => c.charCodeAt(0)), 0x16);
  writeFileSync(join(dir, 'tune.sid'), Buffer.concat([Buffer.from(h), Buffer.from([0x00, 0xc0, 0x8d, 0x10, 0xc0, 0x60, 0xee, 0x11, 0xc0, 0x60])]));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor');
  // (the output under the code has no Templates: they are in Macros and code)
  await expect(page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Templates/ })).toHaveCount(0);
  // the caret on the sei: the call goes in after it
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('sei');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await openCodeLib(page);
  await page.getByRole('tablist', { name: 'Libraries' }).getByRole('tab', { name: /^Templates\s*13/ }).click();
  const list = page.getByRole('list', { name: 'The templates' });
  await expect(list.locator('.cl-name')).toHaveText(['Raster IRQ', 'Stable raster IRQ', 'Sprite multiplexer', 'Scroller', 'Music in an IRQ', 'SID tune macro', 'Sprite animation macro', 'Hires picture', 'Multicolour picture', 'FLI picture', 'AFLI picture (hires FLI)', 'IFLI picture (interlaced FLI)', 'Multicolour interlace picture']);
  // the search finds them by what they do
  await page.getByRole('textbox', { name: 'Search the libraries' }).fill('sprites');
  await expect(list.locator('.cl-name')).toHaveText(['Sprite multiplexer', 'Sprite animation macro']);
  await page.getByRole('textbox', { name: 'Search the libraries' }).fill('');

  // the raster IRQ on line $a0: its file as it will be, then added
  await list.getByRole('button', { name: /^Raster IRQ/ }).click();
  await list.getByRole('textbox', { name: 'Raster line' }).fill('$a0');
  const preview = list.getByLabel('The file it adds');
  await expect(preview).toContainText('.const IRQ_LINE = $00a0');
  await expect(preview).toContainText('irq_frame:');
  await shot(page, '53-asm-templates');
  await list.getByRole('button', { name: 'Add to the project' }).click();
  await expect(toast(page, /Raster IRQ: raster_irq\.asm added, main\.asm imports it, jsr irq_init put in at the caret/)).toBeVisible();
  await expect(editor.locator('.view-line', { hasText: /^\s+jsr\sirq_init$/ })).toHaveCount(1);
  await expect(editor.locator('.view-line', { hasText: /^#import\s"raster_irq\.asm"$/ })).toHaveCount(1);
  // added once: the button says why not again
  await expect(list.getByRole('button', { name: 'Add to the project' })).toBeDisabled();
  await expect(list.getByRole('list', { name: 'What stops it' })).toContainText('raster_irq.asm is in the project already');

  // music: the project's SID, its second song, added with a double-click on its row (the song as typed)
  await list.getByRole('button', { name: /^Music in an IRQ/ }).click();
  await expect(list.getByRole('combobox', { name: 'SID' })).toHaveValue('p:tune.sid');
  await expect(list).toContainText('Test tune · 3 songs · $c000-$c007');
  await list.getByRole('textbox', { name: 'Song' }).fill('2');
  await expect(preview).toContainText('.const MUSIC_SONG = 1');
  await expect(preview).toContainText('.import binary "tune.sid", $7e');
  // (closed first: the last row open, the click that closes it would move the list under the pointer)
  await list.getByRole('button', { name: /^Music in an IRQ/ }).click();
  await expect(list.getByRole('button', { name: /^Music in an IRQ/ })).toHaveAttribute('aria-expanded', 'false');
  await list.getByRole('button', { name: /^Music in an IRQ/ }).dblclick();
  await expect(toast(page, /Music in an IRQ: music\.asm added, main\.asm imports it/)).toBeVisible();
  expect(readFileSync(join(dir, 'music.asm'), 'utf8')).toContain('.const MUSIC_SONG = 1');
  await expect(editor.locator('.view-line', { hasText: /^#import\s"music\.asm"$/ })).toHaveCount(1);
  // the files beside the main file
  await expect(tree(page).getByRole('treeitem', { name: 'raster_irq.asm' })).toBeVisible();
  await expect(tree(page).getByRole('treeitem', { name: 'music.asm' })).toBeVisible();
  // the program with both assembles
  await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 15_000 });
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Problems' })).toContainText('The program assembles');
});

test('a song of SidTracker\'s for two SIDs, played by the SID tune macro of Templates: Mimir\'s C64 has both SIDs by itself, one or another when that is picked, and VICE is started with both', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'needs KickAss.jar');
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  // a note in voice 1 and one in voice 4, the second SID's first, at $d420 as in most tunes for two
  const low = newPattern(16), high = newPattern(16); low.rows[0] = rowOf('A-2 01 ...'); high.rows[0] = rowOf('A-4 01 ...');
  const song = tidySong({ ...newSong(), title: 'Both sides', author: 'Mimir', sids: 2, address2: 0xd420, instruments: [newInstrument()], patterns: [low, high], scenes: [{ name: '', rows: 16, cells: [{ pattern: 0, transpose: 0 }, null, null, { pattern: 1, transpose: 0 }, null, null, null] }] });
  const dir = join(work, 'twosids');
  mkdirSync(join(dir, 'music'), { recursive: true });
  writeFileSync(join(dir, 'music', 'both.sid'), trkSidFile(song));
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '* = $0810', 'start:', '  sei', 'loop:', '  lda #$90', 'wait:', '  cmp $d012', '  bne wait', '  jsr tune.play', '  jmp loop', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const editor = page.locator('.scr-editor'), check = page.locator('.scr-check');
  // (tune.play is the macro's, which is not there yet)
  await expect(check).toContainText('Unknown symbol "tune"', { timeout: 15_000 });

  await test.step('the macro from Templates, its init called after the sei: the program assembles', async () => {
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+f'); await page.keyboard.type('sei'); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    await openCodeLib(page);
    await page.getByRole('tablist', { name: 'Libraries' }).getByRole('tab', { name: /^Templates/ }).click();
    const list = page.getByRole('list', { name: 'The templates' });
    await page.getByRole('textbox', { name: 'Search the libraries' }).fill('tune.play');
    await expect(list.locator('.cl-name')).toHaveText(['SID tune macro']);
    await list.getByRole('button', { name: /^SID tune macro/ }).click();
    await expect(list.getByRole('combobox', { name: 'SID' })).toHaveValue('p:music/both.sid');
    await expect(list).toContainText('for two SIDs, $D400 and $D420');
    await expect(list.getByLabel('The file it adds')).toContainText('SidTune("music/both.sid")');
    await shot(page, '54-asm-template-sid-tune');
    await list.getByRole('button', { name: 'Add to the project' }).click();
    await expect(toast(page, /^SID tune macro: sid_tune\.asm added, main\.asm imports it, jsr tune\.start put in at the caret; jsr tune\.play once a frame plays it/)).toBeVisible();
    await expect(editor.locator('.view-line', { hasText: /^\s+jsr\stune\.start$/ })).toHaveCount(1);
    await expect(check).toContainText('Ready', { timeout: 15_000 });
    // (Macros and code put away again)
    await page.keyboard.press('Escape');
  });

  const bar = page.locator('.asm-toolbar'), tools = page.getByRole('group', { name: 'Debugging' }), stat = page.locator('.scr-run-stat');
  const runKey = async () => { await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter'); };
  const screen = page.getByRole('region', { name: 'C64 screen' }), button = screen.getByRole('button', { name: 'Sound' }), box = page.getByRole('dialog', { name: 'Sound' });
  const sids = box.getByRole('combobox', { name: 'SIDs in the C64' }), says = box.getByRole('note');
  const level = async () => Number(await box.getByRole('meter', { name: 'Sound level' }).getAttribute('aria-valuenow'));
  const started = async () => { await expect(stat).toContainText('Mimir\'s C64 runs it', { timeout: 60_000 }); await expect(tools.getByRole('button', { name: 'Pause' })).toBeVisible(); await button.click(); await expect(box).toBeVisible(); };
  const stop = async () => { await page.keyboard.press('Escape'); await tools.getByRole('button', { name: 'Stop' }).click(); await expect(tools).toBeHidden(); };

  await test.step('Run: Mimir\'s C64 has the second SID the music is for, and it is heard', async () => {
    await runKey();
    await started();
    await expect(sids).toHaveValue('music');
    await expect(says).toHaveText('$D400 and $D420: the first is heard to the left, the second to the right');
    await expect.poll(level, { timeout: 15_000 }).toBeGreaterThan(5);
    await shot(page, '55-asm-two-sids');
  });

  await test.step('One picked: it holds from the next start, and says what is lost; then as the music says again', async () => {
    await sids.selectOption('one');
    await expect(says).toHaveText('From the next start: $D400 alone. The C64 that runs has $D400 and $D420');
    await stop();
    await runKey();
    await started();
    await expect(says).toHaveText('$D400 alone: the music is for $D400 and $D420, and what it plays there is not heard as it was made');
    await sids.selectOption({ label: 'Two, the second at $D500 (stereo C64s)' });
    await expect(says).toHaveText('From the next start: $D400 and $D500. The C64 that runs has $D400 alone');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').sids)).toBe(0xd500);
    await sids.selectOption('music');
    await stop();
  });

  const note = page.getByRole('note', { name: 'The SIDs its music is for' }), disk = page.getByRole('dialog', { name: 'Export to a disk image' }), release = page.getByRole('dialog', { name: 'Release' });
  const openDisk = async () => { await page.getByRole('button', { name: 'Export to a disk image…' }).click(); await expect(disk).toBeVisible(); };
  await test.step('Export to a disk image and Release say which SIDs, and how a VICE the user starts is set for them', async () => {
    await openDisk();
    await expect(note).toHaveText('The music is for two SIDs, $D400 and $D420. A VICE you start yourself has to be set for them: in Preferences → Settings… → Audio → SID, Extra SIDs is 1 and SID #2 is $D420 (not $DE00). Otherwise all the voices play on one SID, and it sounds wrong. Started from here, VICE has them.');
    await shot(page, '56-asm-disk-two-sids');
    // of what is on the disk: without the program none, with the tune itself its own
    await disk.getByLabel('On the disk: the program').uncheck();
    await expect(note).toHaveCount(0);
    await disk.getByLabel('On the disk: music/both.sid').check();
    await expect(note).toContainText('$D400 and $D420');
    await disk.getByRole('button', { name: 'Cancel' }).click();
    await fromAsmRunMenu(page, /^Release/);
    await expect(release.getByRole('note')).toContainText('SID #2 is $D420 (not $DE00)');
    // (a cartridge does nothing with a SID there)
    await release.getByRole('radio', { name: /^Cartridge/ }).check();
    await expect(release.getByRole('note')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(release).toBeHidden();
  });

  // typed in Settings as a user does: the window knows what is set then, and saves it again with the next
  const setVice = async (field: 'vicePath' | 'viceArgs', value: string) => {
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'VICE & music' }).click();
    await page.locator(`#set-${field}`).fill(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    expect(await page.evaluate(async f => ((await (window as unknown as { kr: { getSettings(): Promise<Record<string, unknown>> } }).kr.getSettings())[f]), field)).toBe(value);
  };
  await test.step('VICE is started with both (a Windows program that ends at once stands in)', async () => {
    await setVice('vicePath', standIn);
    await fromAsmRunMenu(page, /^VICE/);
    await expect(stat).toContainText('VICE started it', { timeout: 60_000 });
    await expect(stat).toContainText('its SIDs $D400 and $D420');
    // the disk, too
    await openDisk();
    await disk.getByRole('checkbox', { name: /^Start it in VICE/ }).check();
    await disk.getByRole('button', { name: 'Make the disk' }).click();
    await expect(toast(page, 'VICE started main.d64: it autostarts MAIN, its SIDs $D400 and $D420')).toBeVisible({ timeout: 60_000 });
    // (the user's own arguments win)
    await setVice('viceArgs', '-sidextra 0');
    await editor.locator('.view-lines').click(); await page.keyboard.press('Control+Enter');
    await expect(stat).not.toContainText('its SIDs', { timeout: 60_000 });
    await expect(stat).toContainText('VICE started it', { timeout: 60_000 });
    await fromAsmRunMenu(page, /^Release/);
    await expect(release.getByRole('note')).toContainText('Started from here, VICE has the SIDs your Extra VICE arguments say (Settings → Toolchain).');
    await page.keyboard.press('Escape');
  });

  await test.step('the song exported again with its second SID where a new song has it, $DE00: VICE\'s own place for one, and a cartridge\'s register', async () => {
    writeFileSync(join(dir, 'music', 'both.sid'), trkSidFile({ ...song, address2: newSong().address2 }));
    // (the file is read again as it changes: the note is the new one's once the program is checked with it)
    await expect(async () => {
      await fromAsmRunMenu(page, /^Release/);
      const text = await note.innerText();
      if (!text.includes('$DE00.') && !text.includes('$DE00 (')) await page.keyboard.press('Escape');
      expect(text).toContain('for two SIDs, $D400 and $DE00');
    }).toPass({ timeout: 20_000 });
    await expect(note).toContainText('Extra SIDs is 1 and SID #2 is $DE00 (VICE\'s default). Otherwise what the second SID plays is not heard.');
    const clash = release.getByRole('note', { name: 'The cartridge and the second SID' });
    await expect(clash).toHaveCount(0);
    await release.getByRole('radio', { name: /^Cartridge/ }).check();
    await expect(clash).toHaveText('The cartridge\'s own register is at $DE00–$DEFF, and the music has a SID there ($DE00): as it plays, the cartridge\'s ROM comes in at $8000–$9FFF. If the program has something there, turn BASIC\'s ROM off in it ($01 = $36), or give that SID another address.');
    await expect(clash).toBeInViewport({ ratio: 1 });
    await shot(page, '57-asm-release-cartridge-sid');
    await release.getByRole('radio', { name: /^Tape image/ }).check();
    await expect(clash).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
  void bar;
});

test('an Assembler project in the project window: the program its sources make in the Explorer, Graphics and Memory, back to its line in the sources, no analysis', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sprite');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  lda #sprite/64\n  sta $07f8\n  rts\n* = $2000 "sprite"\nsprite:\n  .fill 63, $ff\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the folder is an Assembler project now: its project file written into it, not in the list
  expect(JSON.parse(readFileSync(join(dir, 'sprite.mimir'), 'utf8')).asm).toEqual({ lang: 'kickass' });
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toBeVisible();
  await expect(tree(page).getByRole('treeitem', { name: 'sprite.mimir' })).toHaveCount(0);
  // its tabs and title bar: the Assembler first, none of the listing, the re-assembly or the analysis
  const tabs = page.locator('.main-tabs');
  await expect(tabs.getByRole('tab')).toHaveText(['Assembler', 'Spindle', 'Cartridge', 'Graphics', 'Memory', 'Scripts', 'Git', 'Library', 'SidTracker', 'Paint']);
  await expect(page.locator('.titlebar').getByRole('button', { name: /Verify/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Analysis overview' })).toHaveCount(0);
  // (Run only in the Assembler's own toolbar, not in the title bar too)
  await expect(page.locator('.titlebar').getByRole('button', { name: /^Run/ })).toHaveCount(0);
  await expect(page.locator('.titlebar').getByRole('button', { name: 'Terminal' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Run/ })).toHaveCount(1);

  // Graphics: the program's bytes, the Explorer with its file and memory map (the Assembler tab folded them in)
  await tabs.getByRole('tab', { name: 'Graphics' }).click();
  const side = page.locator('.sidebar');
  await side.getByRole('button', { name: 'Program' }).click();
  await side.getByRole('button', { name: 'Memory map' }).click();
  await expect(side.getByText('main.prg')).toBeVisible({ timeout: 15_000 });
  await expect(side).toContainText('$0801–$203e');
  await expect(page.getByRole('button', { name: /^Mark as/ })).toHaveCount(0);
  await shot(page, '11-asm-graphics');
  // a block of the memory map: its line in the sources, in the Assembler
  await side.locator('.seg-row', { hasText: 'sprite' }).click();
  await expect(tabs.getByRole('tab', { name: 'Assembler' })).toHaveAttribute('aria-selected', 'true');
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  await expect(page.locator('.scr-editor .line-numbers.active-line-number')).toHaveText('8');

  // a change in the sources is the program the other tabs show
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('more:\n  .byte 1, 2, 3\n');
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  await expect(side).toContainText('$0801–$2041', { timeout: 15_000 });
  await shot(page, '12-asm-memory');

  // a PRG dropped or opened is not taken in: the program is what the sources make
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Open PRG/ })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /Mount disk image/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await closeProject(page, 'sprite');
});

/** a PSID of `data` loaded at `load` (init there, play 3 bytes on), its load address in the data as most have it */
const psid = (load: number, data: number[], name: string) => {
  const h = new Uint8Array(0x7e + data.length);
  h.set([0x50, 0x53, 0x49, 0x44, 0, 2, 0, 0x7c, 0, 0, load >> 8, load & 0xff, (load + 3) >> 8, (load + 3) & 0xff, 0, 1, 0, 1]);
  for (let i = 0; i < name.length; i++) h[0x16 + i] = name.charCodeAt(i);
  h[0x7c] = load & 0xff; h[0x7d] = load >> 8; h.set(data, 0x7e);
  return h;
};

test('Insert block in the Assembler: sprites from the library as .byte lines, music from a file the source loads, empty data at an address; the project\'s views show what each is', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'blocks');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n\n');
  // a sprite in the library, a tune outside the project
  mkdirSync(join(userData, 'library', 'Sprites'), { recursive: true });
  const sprite = Uint8Array.from({ length: 64 }, (_, i) => (i < 63 ? [0x00, 0x7e, 0x00, 0x03, 0xff, 0xc0][i % 6] : 0));
  writeFileSync(join(userData, 'library', 'Sprites', 'Test - spr_2000 ($2000-$203f).spr'), sprite);
  const tune = join(work, 'tune.sid');
  writeFileSync(tune, psid(0x1000, [0x60, 0, 0, 0x60, ...Array.from({ length: 60 }, (_, i) => i)], 'Test tune'));

  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');

  // sprites from the library, as .byte lines where the caret is (aligned to 64)
  await code.click();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await expect(dialog.getByRole('radio', { name: 'Sprites', exact: true })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('radio', { name: 'From the library' }).check();
  await dialog.getByRole('option', { name: /spr_2000/ }).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('spr_2000');
  await expect(dialog.getByLabel('The lines')).toContainText('// @block sprite');
  await expect(dialog.getByLabel('The lines')).toContainText('.byte %00000000, %01111110, %00000000');
  await shot(page, '13-insert-sprite');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(disk, { timeout: 5000 }).toContain('// @block sprite');
  expect(disk()).toContain('        .align $40\n// @block sprite hires\nspr_2000:\n');
  expect(disk().match(/^ +\.byte %[01]{8}, %[01]{8}, %[01]{8}$/gm)).toHaveLength(21);
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // music from a file outside the project: a copy goes in the project, Kick Assembler's LoadSid reads it
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await dialog.getByRole('radio', { name: 'Music', exact: true }).click();
  await stubDialogs(app, { open: [tune] });
  await dialog.getByRole('radio', { name: 'From a file…' }).check();
  await expect(dialog).toContainText('Test tune');
  await expect(dialog).toContainText('$1000-$103f');
  await expect(dialog.getByRole('radio', { name: /A file of the project, LoadSid/ })).toBeChecked();
  await expect(dialog).toContainText('A copy goes in music/tune.sid');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect.poll(disk, { timeout: 5000 }).toContain('.var tune = LoadSid("music/tune.sid")');
  expect(readFileSync(join(dir, 'music', 'tune.sid'))).toEqual(readFileSync(tune));
  await expect(tree(page).getByRole('treeitem', { name: 'music' })).toBeVisible();
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // empty data at an address, to fill in
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await dialog.getByRole('radio', { name: 'Data', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: 'Empty .byte lines to fill in' })).toBeChecked();
  await dialog.getByLabel('How many').fill('64');
  await dialog.getByLabel('Name').fill('table');
  await dialog.getByLabel('Address').fill('$3000');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect.poll(disk, { timeout: 5000 }).toContain('        * = $3000 "table"\n// @block data\ntable:\n        .byte $00, $00, $00, $00, $00, $00, $00, $00\n');
  expect(disk().match(/^ +\.byte \$00, \$00, \$00, \$00, \$00, \$00, \$00, \$00$/gm)).toHaveLength(8);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the editor shows each block with a bar in its kind's colour
  await expect(page.locator('.scr-editor .asm-blk.g-gfx').first()).toBeVisible();
  await shot(page, '15-blocks-editor');

  // the project's views: each block what it is, the rest code (the memory map's rows by their addresses)
  const tabs = page.locator('.main-tabs');
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  const side = page.locator('.sidebar');
  await side.getByRole('button', { name: 'Memory map' }).click();
  const row = (addr: string) => side.locator('.seg-row', { hasText: addr });
  await expect(row('$0840')).toContainText('spr_2000', { timeout: 15_000 });
  await expect(row('$0840').locator('i')).toHaveAttribute('style', /--g-gfx/);
  await expect(row('$1000').locator('i')).toHaveAttribute('style', /--g-music/);
  await expect(row('$3000')).toContainText('table');
  await expect(row('$3000').locator('i')).toHaveAttribute('style', /--g-data/);
  await expect(row('$080e')).toContainText('start');
  await expect(row('$080e').locator('i')).toHaveAttribute('style', /--g-code/);
  await shot(page, '14-blocks-memory');

  // undo takes the last block out again
  await tabs.getByRole('tab', { name: 'Assembler' }).click();
  await code.click();
  await page.keyboard.press('Control+z');
  await expect.poll(disk, { timeout: 5000 }).not.toContain('* = $3000');
  expect(disk()).toContain('LoadSid');
  await closeProject(page, 'blocks');
});

test('Insert block in the Assembler: data as words and as low/high byte tables (typed values, a sequence), text typed with its end (a 0, its length first, bit 7 of its last character); the project\'s views show what each is', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'texts');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const lines = dialog.getByLabel('The lines');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const open = async (kind: string) => {
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await dialog.getByRole('radio', { name: kind, exact: true }).click();
  };
  const insert = async () => {
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await code.click();

  // words of values typed: numbers and the program's labels, as they are typed
  await open('Data');
  await dialog.getByRole('radio', { name: 'Words', exact: true }).check();
  await expect(dialog.getByRole('radio', { name: 'Empty .word lines to fill in' })).toBeChecked();
  await expect(lines).toContainText('.word $0000, $0000, $0000, $0000, $0000, $0000, $0000, $0000');
  await dialog.getByRole('radio', { name: 'Values typed here' }).check();
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Values', exact: true }).fill('start, $1234 70000');
  await expect(dialog.getByRole('alert')).toContainText('"$1234 70000" is not a value');
  await dialog.getByRole('textbox', { name: 'Values', exact: true }).fill('start, $1234\n4096');
  await expect(dialog.getByLabel('Name')).toHaveValue('words');
  await expect(dialog).toContainText('3 words, 6 bytes');
  await expect(lines).toContainText('.word start, $1234, 4096');
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toContain('// @block words\nwords:\n        .word start, $1234, 4096\n// @end\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // two tables of a sequence: the addresses of the screen's rows, their low bytes and their high bytes
  await open('Data');
  await dialog.getByRole('radio', { name: 'Low/high byte tables' }).check();
  await expect(dialog.getByRole('radio', { name: 'From a file…' })).toHaveCount(0);
  await expect(dialog.getByLabel('Name')).toHaveValue('table');
  await dialog.getByRole('radio', { name: 'A sequence' }).check();
  await expect(dialog).toContainText('25 values: two tables of 25 bytes');
  await dialog.getByLabel('Count').fill('70');
  await dialog.getByLabel('Step').fill('1000');
  await expect(dialog.getByRole('alert')).toContainText('value 65 of the sequence is $101e8: more than a word holds');
  await dialog.getByLabel('Step').fill('40');
  await dialog.getByLabel('Count').fill('25');
  await dialog.getByLabel('Name').fill('rows');
  await expect(lines).toContainText('rows_lo:');
  await shot(page, '56-insert-lohi');
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toContain('// @block table\nrows_lo:\n        // $0400 + 40 * i, i = 0-24\n        .byte <$0400, <$0428, <$0450, <$0478, <$04a0, <$04c8, <$04f0, <$0518\n');
  expect(disk()).toContain('rows_hi:\n        .byte >$0400, >$0428, >$0450, >$0478, >$04a0, >$04c8, >$04f0, >$0518\n');
  expect(disk()).toContain('        .byte >$07c0\n// @end\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // (a name the tables would take twice is said)
  await open('Data');
  await dialog.getByRole('radio', { name: 'Low/high byte tables' }).check();
  // (its own proposal first, which else is written into the field as the name is typed)
  await expect(dialog.getByLabel('Name')).toHaveValue('table');
  await dialog.getByLabel('Name').fill('rows');
  await expect(dialog.getByRole('alert')).toContainText('the program has the name rows_lo already');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // text typed, a 0 after it: screen codes of the upper case set, in the assembler's encoding for them, and the one
  // the source had after the block
  await code.click();
  await open('Text');
  await expect(dialog.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('radio', { name: 'Screen codes' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'A 0', exact: true })).toBeChecked();
  await dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('Hello World');
  await expect(dialog.getByLabel('Name')).toHaveValue('text');
  await expect(dialog).toContainText('11 characters, 12 bytes');
  await expect(lines).toContainText('.text "HELLO WORLD"');
  await shot(page, '57-insert-text');
  // (@ is 0 in screen codes: a text a 0 ends cannot have it; a character the C64 has none for)
  await dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('me@home');
  await expect(dialog.getByRole('alert')).toContainText('@ is 0 in screen codes');
  await dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('a_b');
  await expect(dialog.getByRole('alert')).toContainText('"_": not a character of screen codes');
  await dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('Hello World');
  await dialog.getByLabel('Name').fill('hello');
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toMatch(/\/\/ @block text screen\nhello:\n {8}\.encoding "screencode_upper"\n {8}\.text "HELLO WORLD"\n {8}\.byte 0 +\/\/ the end of the text\n {8}\.encoding "screencode_mixed" +\/\/ as before the block\n\/\/ @end\n/);
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // its length first, then bit 7 of the last character, in PETSCII; each line a text of its own
  await open('Text');
  await dialog.getByRole('textbox', { name: 'Text', exact: true }).fill('READY\nGO');
  await dialog.getByRole('radio', { name: 'PETSCII' }).check();
  await dialog.getByRole('radio', { name: 'Its length first' }).check();
  await expect(dialog).toContainText('2 texts, 7 characters, 9 bytes');
  await expect(lines).toContainText('.byte 5');
  await expect(lines).toContainText('.byte 2');
  await dialog.getByRole('radio', { name: 'Bit 7 of its last character' }).check();
  await expect(dialog).toContainText('2 texts, 7 characters, 7 bytes');
  await expect(lines).toContainText('.text "READ"');
  await expect(lines).toContainText('.byte $d9');
  // (one text with a RETURN where the new line is)
  await dialog.getByRole('radio', { name: 'Is a RETURN ($0d) in the text' }).check();
  await expect(dialog).toContainText('8 characters');
  await expect(lines).toContainText('.byte $0d');
  await dialog.getByRole('radio', { name: 'Starts a text of its own' }).check();
  await dialog.getByLabel('Name').fill('msgs');
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toMatch(/\/\/ @block text petscii\nmsgs:\n {8}\.encoding "petscii_upper"\n {8}\.text "READ"\n {8}\.byte \$d9 +\/\/ "Y" with bit 7 set: the last character\n {8}\.text "G"\n {8}\.byte \$cf +\/\/ "O" with bit 7 set: the last character\n {8}\.encoding "screencode_mixed" +\/\/ as before the block\n\/\/ @end\n/);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the dialog starts the next text as the last one was written
  await open('Text');
  await expect(dialog.getByRole('radio', { name: 'PETSCII' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'Bit 7 of its last character' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // the editor shows each block's lines with a bar in its kind's colour
  await expect(page.locator('.scr-editor .asm-blk.g-text').first()).toBeVisible();

  // the project's views: the tables' bytes are a table (the memory map lists the blocks of 48 bytes and more), the
  // text the caret is at is text, the rest code
  const tabs = page.locator('.main-tabs');
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  const side = page.locator('.sidebar');
  await side.getByRole('button', { name: 'Memory map' }).click();
  const row = (addr: string) => side.locator('.seg-row', { hasText: addr });
  await expect(row('$0815')).toContainText('rows_lo', { timeout: 15_000 });
  await expect(row('$0815').locator('i')).toHaveAttribute('style', /--g-table/);
  await expect(row('$080e').locator('i')).toHaveAttribute('style', /--g-code/);
  await expect(page.getByRole('contentinfo').getByRole('button', { name: /msgs.* · Text$/ })).toBeVisible();
  await shot(page, '58-typed-blocks-memory');
  await closeProject(page, 'texts');
});

test('Insert block in the Assembler: a table of a curve (drawn as it is chosen, written as a block of the waveform script, as its values or as its formula) and a fill, the re-assembler\'s Table (curve/values) and Fill; the Inspector\'s Type has the re-assembler\'s names, text in each encoding', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'curves');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, 'BasicUpstart2(start)\nstart:\n  rts\n\nmsg:\n        .text "HELLO"\n        .byte 0\n\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const lines = dialog.getByLabel('The lines');
  const disk = () => readFileSync(file, 'utf8');
  const open = async (kind: string) => {
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    await dialog.getByRole('radio', { name: kind, exact: true }).click();
  };
  const insert = async () => {
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await code.click();

  // a table: a sine of 256 bytes from 0 to 255 at first, drawn, written as a block of the waveform script, the
  // template put in the project's scripts with it; or as its values with its formula over them
  await open('Table');
  await expect(dialog.getByRole('radio', { name: 'A curve' })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: 'Sine', exact: true })).toBeChecked();
  await expect(dialog.getByLabel('The curve')).toBeVisible();
  await expect(dialog).toContainText('sine from 0 to 255, 1 wave in 256 values');
  await expect(dialog.getByLabel('Name')).toHaveValue('sine');
  await expect(dialog.getByRole('radio', { name: 'A block of the script waveform' })).toBeChecked();
  await expect(dialog.getByLabel('About the script')).toContainText('The script waveform goes in the project\'s scripts with the block (the template Waveforms, for a script block)');
  await expect(lines).toContainText(['// @script waveform', '// @in  shape = "sine"', '// @in  count = 256', '// @in  low   = 0', '// @in  high  = 255', '// @in  waves = 1', '// @out wave  = sine'].join('\n'));
  await expect(lines).toContainText('// @block table\nsine:\n        // wave: byte[count] table · the table as bytes\n        .byte $80, $83, $86, $89, $8c, $8f, $92, $95');
  await dialog.getByRole('radio', { name: '.byte lines of its values' }).check();
  await expect(lines).toContainText('// @block table\nsine:\n        // sine from 0 to 255, 1 wave in 256 values: floor(127.5 + 127.5 * sin(2 * PI * i / 256) + 0.5), i = 0-255\n        .byte $80, $83, $86, $89, $8c, $8f, $92, $95');
  await dialog.getByRole('radio', { name: 'A block of the script waveform' }).check();
  // (what a byte does not hold is said)
  await dialog.getByLabel('Highest value').fill('300');
  await expect(dialog.getByRole('alert')).toContainText('a byte holds -128 to 127 (signed) or 0 to 255: 300 does not fit');
  await dialog.getByLabel('Highest value').fill('255');
  await shot(page, '59-insert-curve');
  await insert();
  await expect(toast(page, 'Inserted the sine table of the script waveform: sine (256 bytes)')).toBeVisible();
  await expect.poll(disk, { timeout: 5000 }).toContain('// @script waveform\n// @in  shape = "sine"\n// @in  count = 256\n// @in  low   = 0\n// @in  high  = 255\n// @in  waves = 1\n// @out wave  = sine\n');
  expect(disk()).toContain('// @block table\nsine:\n        // wave: byte[count] table · the table as bytes\n        .byte $80, $83, $86, $89, $8c, $8f, $92, $95\n');
  expect(disk()).toContain('// @end\n// @endscript\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the block as its script and its inputs make it; Edit… gives the script's every input: a square of a quarter's duty
  const lens = (name: string) => page.locator('.scr-editor .codelens-decoration a', { hasText: name });
  await expect(lens('as its script and inputs make it')).toBeVisible();
  await lens('Edit…').click();
  const own = page.getByRole('dialog', { name: 'Script block' });
  await expect(own.getByLabel('Script', { exact: true })).toHaveAttribute('data-value', 'waveform');
  await expect(own.getByLabel('Input shape', { exact: true })).toHaveValue('"sine"');
  // (the inputs that are one of a few words are lists: the shapes, and the script's own value first)
  const shape = own.getByRole('combobox', { name: 'Input shape', exact: true }), envelope = own.getByRole('combobox', { name: 'Input envelope', exact: true });
  await expect(shape.locator('option')).toHaveText(["sine (the script's own)", 'sine', 'cosine', 'triangle', 'saw', 'sawdown', 'square', 'trapezoid', 'harmonics', 'noise', 'bounce', 'halfwave', 'bump', 'parabola', 'circle', 'bell', 'sinc', 'exp', 'log', 'smooth', 'easein', 'easeout', 'easeinout', 'ball', 'elastic', 'Another value…']);
  await expect(envelope).toHaveValue('');
  await expect(envelope.locator('option')).toHaveText(["none (the script's own)", 'none', 'attack', 'decay', 'swell', 'damp', 'Another value…']);
  await shape.selectOption({ label: 'square' });
  await own.getByLabel('Input count', { exact: true }).fill('8');
  await own.getByLabel('Input duty', { exact: true }).fill('25');
  await shot(page, '60-curve-script-block');
  await own.getByRole('button', { name: 'Run and update' }).click();
  await expect(own).toBeHidden();
  await expect.poll(disk).toContain('// @in  shape = "square"\n// @in  count = 8\n// @in  low   = 0\n// @in  high  = 255\n// @in  waves = 1\n// @in  duty  = 25\n');
  expect(disk()).toContain('        .byte $ff, $ff, $00, $00, $00, $00, $00, $00\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // a cosine of words, two waves, written as its formula: Kick Assembler works the values out (.fillword)
  await open('Table');
  // (the block of the script is chosen again, the script the project's now)
  await expect(dialog.getByRole('radio', { name: 'A block of the script waveform' })).toBeChecked();
  await expect(dialog.getByLabel('About the script')).toContainText('The block calls the project\'s script waveform');
  await dialog.getByRole('radio', { name: 'Words', exact: true }).check();
  await dialog.getByRole('radio', { name: 'Cosine' }).check();
  await dialog.getByLabel('How many values').fill('64');
  await dialog.getByLabel('Highest value').fill('320');
  await dialog.getByLabel('Waves').fill('2');
  await expect(dialog).toContainText('cosine from 0 to 320, 2 waves in 64 values; 64 words, 128 bytes');
  await dialog.getByRole('radio', { name: /^Its formula/ }).check();
  await expect(dialog.getByLabel('About the script')).toHaveCount(0);
  await expect(lines).toContainText('.fillword 64, floor(160 + 160 * cos(2 * PI * 2 * i / 64) + 0.5)');
  await dialog.getByLabel('Name').fill('xpos');
  await shot(page, '60b-insert-curve-formula');
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toContain('// @block words\nxpos:\n        // cosine from 0 to 320, 2 waves in 64 values\n        .fillword 64, floor(160 + 160 * cos(2 * PI * 2 * i / 64) + 0.5)\n// @end\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // a fill: 100 bytes of $ea
  await open('Fill');
  await dialog.getByLabel('How many', { exact: true }).fill('100');
  await dialog.getByLabel('Value', { exact: true }).fill('$100');
  await expect(dialog.getByRole('alert')).toContainText('the value: a byte, $00-$ff');
  await dialog.getByLabel('Value', { exact: true }).fill('$ea');
  await expect(dialog).toContainText('100 bytes of $ea');
  await expect(dialog.getByRole('radiogroup', { name: 'Written as' })).toHaveCount(0);
  await insert();
  await expect.poll(disk, { timeout: 5000 }).toMatch(/\/\/ @block fill\nfill:\n {8}\.fill 100, \$ea +\/\/ 100 bytes of \$ea\n\/\/ @end\n/);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect(page.locator('.scr-editor .asm-blk.g-table').first()).toBeVisible();

  // the Inspector's Type: the re-assembler's names; text in screen codes, then in PETSCII's mixed case, said in its mark
  const insp = page.locator('.inspector'), block = insp.locator('.insp-asm'), type = block.getByRole('combobox', { name: 'Type' });
  // (the caret to the line of .text "HELLO", line 6, by its keys: the view may still be scrolling)
  await code.click();
  await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
  await page.keyboard.press('Control+Home');
  for (let i = 1; i < 6; i++) await page.keyboard.press('ArrowDown');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  if (await rail.isVisible()) await rail.click();
  await expect(type).toHaveValue('code');
  await expect(type.locator('option')).toHaveText(['Code (no mark)', 'Bytes (.byte)', 'Words (.word)', 'Text (PETSCII)', 'Text (screen codes)', 'Text (PETSCII, mixed case)', 'Text (screen codes, mixed case)', 'Table (curve/values)', 'Sprite data', 'Charset', 'Bitmap', 'Screen matrix', 'Music (SID binary)', 'Fill']);
  await type.selectOption({ label: 'Text (screen codes)' });
  await expect.poll(disk).toContain('\n// @block text screen\nmsg:\n        .text "HELLO"\n        .byte 0\n// @end\n');
  await expect(toast(page, 'main.asm lines 5–7 are text (screen codes) now: // @block text screen … // @end around them')).toBeVisible();
  await expect(type).toHaveValue('textsc');
  await type.selectOption({ label: 'Text (PETSCII, mixed case)' });
  await expect.poll(disk).toContain('\n// @block text petscii-mixed\nmsg:\n');
  await expect(type).toHaveValue('textmix');
  await shot(page, '61-asm-type-text');
  await closeProject(page, 'curves');
});

test.describe('from the re-assembler', () => {
  test.use({ start: 'without' });
  test('Continue in the Assembler: the re-assembled program as an Assembler project, its blocks marked, opened in the window', async ({ workDir: work, app, page }) => {
    // the demo, re-assembled: File → Continue in the Assembler…
    await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Listing' })).toBeVisible();
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Continue in the Assembler…' }).click();
    const form = page.getByRole('dialog', { name: 'Continue in the Assembler' }).getByRole('form', { name: 'Continue in the Assembler' });
    await expect(form.getByRole('textbox')).toHaveValue('raster-demo-asm');
    await expect(form.getByRole('combobox', { name: 'Assembler' })).toHaveValue('kickass');
    await stubDialogs(app, { open: [work] });
    await form.getByRole('button', { name: 'Change…' }).click();
    const dir = join(work, 'raster-demo-asm');
    await expect(form).toContainText(dir);
    await expect(form).toContainText(/raster-demo\.asm the main file, which Run builds\), \d+ blocks marked/);
    await shot(page, '16-continue');
    await form.getByRole('button', { name: 'Create and open' }).click();

    // an Assembler project now, in the window: its source checked and the program the same
    const tabs = page.locator('.main-tabs');
    await expect(page.getByRole('button', { name: 'Project raster-demo-asm' })).toBeVisible();
    await expect(tabs.getByRole('tab', { name: 'Assembler' })).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.getByRole('tab', { name: 'Listing' })).toHaveCount(0);
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 15_000 });
    expect(JSON.parse(readFileSync(join(dir, 'raster-demo-asm.mimir'), 'utf8')).asm).toEqual({ lang: 'kickass', main: 'raster-demo.asm' });
    const src = readFileSync(join(dir, 'raster-demo.asm'), 'utf8');
    expect(src).toContain('// @block music init=$1000 play=$1003');
    expect(src).toContain('// @block charset');
    await expect(shownTab(page)).toHaveAccessibleName('raster-demo.asm');
    await expect(page.locator('.scr-editor .asm-blk').first()).toBeVisible();

    // its blocks are what the analysis found, the rest code
    await tabs.getByRole('tab', { name: 'Memory' }).click();
    const side = page.locator('.sidebar');
    await side.getByRole('button', { name: 'Memory map' }).click();
    await expect(side.locator('.seg-row', { hasText: '$1000' }).locator('i')).toHaveAttribute('style', /--g-music/, { timeout: 15_000 });
    await expect(side.locator('.seg-row', { hasText: '$3000' }).locator('i')).toHaveAttribute('style', /--g-gfx/);
    await shot(page, '17-continued-memory');
    await closeProject(page, 'raster-demo-asm');
  });
});

test('Release and Pack in an Assembler project: the build as a disk, a tape, a cartridge or a packed PRG, started in VICE; build scripts; the Pack view packs what the Assembler builds', async ({ workDir: work, app, page }) => {
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'KickAss.jar is not installed here');
  const dir = join(work, 'rel');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  inc $d020\n  ldx #0\n!:\n  lda #1\n  sta $0400,x\n  inx\n  bne !-\n  jmp start\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // (a Windows program that ends at once stands in for VICE)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  const dialog = page.getByRole('dialog', { name: 'Release' });
  const out = (f: string) => join(dir, 'out', f);

  // a disk image with the program as its first file
  await fromAsmRunMenu(page, /^Release/);
  await expect(dialog.getByRole('radio', { name: /^Disk image \(\.d64\)/ })).toBeChecked();
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('MAIN');
  await dialog.getByLabel('Disk name').fill('my release');
  await expect(dialog).toContainText('out/main.d64');
  await shot(page, '18-release');
  await dialog.getByRole('button', { name: 'Make', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  const prg = readFileSync(out('main.prg'));
  const d64 = readFileSync(out('main.d64'));
  expect(d64.length).toBe(174848);
  expect(d64.includes(Buffer.from('MY RELEASE'))).toBe(true);
  expect(d64.includes(Buffer.from([...Buffer.from('MAIN'), 0xa0, 0xa0]))).toBe(true);
  expect(d64.includes(prg)).toBe(true);

  // a 1581's disk image, started in VICE: the disk's name and ID asked for as the D64's are
  await fromAsmRunMenu(page, /^Release/);
  await dialog.getByRole('radio', { name: /^Disk image for a 1581 \(\.d81\)/ }).check();
  await expect(dialog).toContainText('out/main.d81');
  await dialog.getByLabel('Disk name').fill('my 1581 disk');
  await dialog.getByLabel('Disk ID').fill('81');
  await dialog.getByRole('button', { name: 'Make and run in VICE' }).click();
  await expect(page.locator('.toast-msg', { hasText: 'VICE started out/main.d81' })).toBeVisible({ timeout: 60_000 });
  const d81 = readFileSync(out('main.d81'));
  expect(d81.length).toBe(819200);
  expect(d81.includes(Buffer.from('MY 1581 DISK'))).toBe(true);
  expect(d81.includes(Buffer.from([...Buffer.from('MAIN'), 0xa0, 0xa0]))).toBe(true);
  expect(d81.includes(prg)).toBe(true);

  // a tape image, started in VICE
  await fromAsmRunMenu(page, /^Release/);
  await dialog.getByRole('radio', { name: /Tape image/ }).check();
  await dialog.getByRole('button', { name: 'Make and run in VICE' }).click();
  await expect(page.locator('.toast-msg', { hasText: 'VICE started out/main.tap' })).toBeVisible({ timeout: 60_000 });
  expect(readFileSync(out('main.tap')).subarray(0, 12).toString('latin1')).toBe('C64-TAPE-RAW');

  // a cartridge
  await fromAsmRunMenu(page, /^Release/);
  await dialog.getByRole('radio', { name: /Cartridge/ }).check();
  await dialog.getByRole('button', { name: 'Make', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  expect(readFileSync(out('main.crt')).subarray(0, 16).toString('latin1')).toBe('C64 CARTRIDGE   ');

  // the PRG packed with Brokkr, as the Pack view is set
  await fromAsmRunMenu(page, /^Release/);
  await dialog.getByRole('radio', { name: /Program/ }).check();
  await dialog.getByRole('checkbox', { name: /Packed with Brokkr/ }).check();
  await expect(dialog).toContainText('out/main-packed.prg');
  await dialog.getByRole('button', { name: 'Make', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 120_000 });
  const packed = readFileSync(out('main-packed.prg'));
  expect([packed[0], packed[1]]).toEqual([0x01, 0x08]);
  expect(packed.equals(prg)).toBe(false);

  // build.bat and build.sh beside the main file; those there stay
  await fromAsmRunMenu(page, /^Release/);
  await dialog.getByRole('button', { name: 'Build scripts' }).click();
  // (the file is there before its text is: wait for the text)
  await expect.poll(() => (existsSync(join(dir, 'build.bat')) ? readFileSync(join(dir, 'build.bat'), 'utf8') : ''), { timeout: 10_000 }).toContain('main.asm -odir out');
  await expect.poll(() => existsSync(join(dir, 'build.sh')), { timeout: 10_000 }).toBe(true);
  await page.keyboard.press('Escape');

  // the Pack view packs what the Assembler builds, its log under the Assembler's Build; a repository's .gitignore (one
  // made before Pack wrote a packed folder) leaves that out too
  writeFileSync(join(dir, '.gitignore'), "# Mimir: the Assembler's builds (Run, Build) write the program here\nout/\n");
  await page.locator('nav.activity').getByRole('button', { name: 'Pack' }).click();
  const view = page.locator('.pack-view');
  await openSection(page, 'Command');
  await expect(view).toContainText('Pack builds the main file with KickAss.jar first, as Run does.');
  await view.getByRole('button', { name: 'Pack', exact: true }).click();
  await expect(view.getByRole('status', { name: 'Packed file' })).toContainText('main', { timeout: 120_000 });
  await shot(page, '19-asm-pack');
  await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Build' })).toContainText('brokkr', { timeout: 10_000 });
  await expect.poll(() => readFileSync(join(dir, '.gitignore'), 'utf8'), { timeout: 5000 }).toContain('# Mimir: Pack writes the packed program here\npacked/\n');
  await closeProject(page, 'rel');
});

test('drawing in the enlarged sprite of an Assembler project changes the .byte lines that write it', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'draw');
  mkdirSync(dir);
  const rows = Array.from({ length: 21 }, () => '        .byte %00000000, %00000000, %00000000');
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  rts', '        * = $2000 "sprite"', '// @block sprite hires', 'ship:', ...rows, '        .byte 0', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n');

  // the sprite in the inspector, by its byte in Memory
  await page.locator('.main-tabs').getByRole('tab', { name: 'Memory' }).click();
  // (the program reaches the analysis a moment after the check: until then $2000 is not loaded, and m says so)
  await expect(async () => {
    await page.getByLabel('Monitor command').fill('m 2000');
    await page.getByLabel('Monitor command').press('Enter');
    await page.getByLabel('Memory dump').locator('[data-a="8192"].mon-b').click({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  const insp = page.locator('.inspector');
  const canvas = insp.getByLabel('sprite preview');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await canvas.click();
  const zoom = insp.locator('.sprite-zoom');
  await expect(zoom).toBeVisible();
  await expect(zoom.getByRole('group', { name: 'Draw' })).toContainText('The lines that write the bytes change in the sources.');
  const px = (x: number, y: number) => zoom.locator(`.cz-grid i[data-x="${x}"][data-y="${y}"]`);

  // a click sets a pixel: row 0's first byte
  await px(0, 0).click();
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %10000000, %00000000, %00000000');
  await expect(toast(page, 'Drawn into main.asm line 6')).toBeVisible();
  // a drag sets a row of them: row 1's middle byte
  const box = async (x: number, y: number) => { const b = (await px(x, y).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const from = await box(8, 1), to = await box(15, 1);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let x = 9; x <= 15; x++) { const p = await box(x, 1); await page.mouse.move(p.x, p.y); }
  await page.mouse.move(to.x, to.y); await page.mouse.up();
  await expect.poll(() => disk()[6], { timeout: 5000 }).toBe('        .byte %00000000, %11111111, %00000000');
  await shot(page, '20-drawn');
  // the right button clears
  await px(0, 0).click({ button: 'right' });
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %00000000, %00000000, %00000000');
  // the program has the bytes drawn
  await expect(zoom.locator('.cz-bytes > div').nth(1)).toContainText('2003 00 ff 00', { timeout: 10_000 });
  await closeProject(page, 'draw');
});

test('cycles in the Assembler: each instruction\'s beside its line number, the lines chosen counted along a path, a branch marked taken', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'cyc');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '        ldx #0', '!:', '        lda $04f0,x', '        sta $d020', '        inx', '        bne !-', '        rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const numbers = () => page.locator('.scr-editor .line-numbers').evaluateAll(els => els.map(e => ({ top: parseFloat((e.parentElement as HTMLElement).style.top || '0'), t: (e.textContent ?? '').replace(/ /g, ' ').trim() })).sort((a, b) => a.top - b.top).map(x => x.t));

  // on: the cycles beside the line numbers
  await page.getByRole('button', { name: 'Cycles' }).click();
  await expect(page.getByRole('button', { name: 'Cycles' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(numbers).toEqual(['1', '2', '3 2', '4', '5 4+', '6 4', '7 2', '8 2/3', '9 6', '10']);
  await expect(page.getByRole('tabpanel', { name: 'Cycles' })).toContainText('Select lines in the editor');

  // lines 3-8 chosen: counted along one path
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+End');
  const pane = page.getByRole('tabpanel', { name: 'Cycles' });
  await expect(pane.getByRole('status')).toHaveText('14 cycles on this path');
  await expect(pane).toContainText('main.asm lines 3-8');
  await expect(pane.getByRole('table', { name: 'Instructions' }).locator('tbody tr')).toHaveCount(5);
  await shot(page, '21-cycles');

  // the branch marked taken: the loop's one more pass, and ✓ beside its line number
  await pane.getByRole('checkbox', { name: 'Branch on line 8 taken' }).check();
  await expect(pane.getByRole('status')).toHaveText('15 cycles on this path');
  await expect(pane).toContainText('a loop: one more pass takes 13');
  await expect.poll(async () => (await numbers())[7]).toBe('8 2/3✓');

  // off: the line numbers alone
  await page.getByRole('button', { name: 'Cycles' }).click();
  await expect.poll(async () => (await numbers())[4]).toBe('5');
  await expect(page.getByRole('tab', { name: /^Cycles/ })).toHaveCount(0);
  await closeProject(page, 'cyc');
});

test('a selection in the Assembler shows how many bytes its lines write, beside its first line as in the re-assembler: a macro\'s call its bytes, a .fill its', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'selc');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '.macro border(v) {', '  lda #v', '  sta $d020', '}', 'start:', '        border(1)', '        inc $d021', '        rts', 'tab:    .fill 4, 0', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor .view-lines'), count = page.getByTestId('asm-sel-count');
  await editor.click();
  await page.keyboard.press('Control+Home');
  await expect(count).toBeHidden();

  // lines 1-2 (down to the start of line 3): the BASIC line's 12 bytes, beside the first line
  await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowDown');
  await expect(count).toHaveText('12 bytes ($0c)');
  const line = (await editor.locator('.view-line', { hasText: 'BasicUpstart2(start)' }).boundingBox())!, c = (await count.boundingBox())!;
  const box = (await page.locator('.scr-editor').boundingBox())!;
  expect(Math.abs(c.y - line.y)).toBeLessThan(4);
  expect(c.x + c.width).toBeLessThan(box.x + box.width);
  expect(c.x).toBeGreaterThan(box.x + box.width / 2);
  await expect(count).toHaveClass(/sel-count/);

  // the macro's own lines (2-5) write nothing
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+End');
  await expect(count).toBeHidden();

  // lines 6-9: the macro's call (5), inc (3), rts (1); with line 10 the .fill's 4
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowDown');
  await expect(count).toHaveText('9 bytes ($09)');
  await page.keyboard.press('Shift+End');
  await expect(count).toHaveText('13 bytes ($0d)');
  // a selection in one line is no count
  await page.keyboard.press('ArrowRight');
  await expect(count).toBeHidden();

  // a line typed: counted once the check has it
  await page.keyboard.press('Control+End');
  await page.keyboard.type('        nop');
  await page.keyboard.press('Control+a');
  await expect(count).toHaveText('26 bytes ($1a)');
  await shot(page, '22-selection-count');
  await page.keyboard.press('Control+Home');
  await expect(count).toBeHidden();
  await closeProject(page, 'selc');
});

test('a name in the Assembler: its references in all the sources (Shift+F12), renamed in all of them (F2), the file\'s outline (Ctrl+Shift+O)', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'names');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '#import "lib.asm"', 'start:  jsr copy', '        jsr copy        // copy again', '        rts', 'text:   .text "copy"', ''].join('\n'));
  writeFileSync(join(dir, 'lib.asm'), ['copy:   lda text', '        sta $0400', '        rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  const disk = (f: string) => readFileSync(join(dir, f), 'utf8');
  // the caret on `copy` of line 3
  const onCopy = async () => {
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft');
  };

  // its references: the two calls and the label in lib.asm, not the comment or the text
  await onCopy();
  await page.keyboard.press('Shift+F12');
  const peek = page.locator('.scr-editor .peekview-widget');
  await expect(peek).toBeVisible();
  await expect(peek).toContainText('References (3)');
  await expect(peek.locator('.monaco-list-row', { hasText: 'lib.asm' })).toContainText('1');
  await expect(peek.locator('.monaco-list-row', { hasText: 'main.asm' })).toContainText('2');
  await shot(page, '22-references');
  await page.keyboard.press('Escape');
  await expect(peek).toHaveCount(0);

  // a new name taken already is refused, and nothing changes
  await onCopy();
  await page.keyboard.press('F2');
  const box = page.locator('.scr-editor .rename-box input');
  await expect(box).toHaveValue('copy');
  await box.fill('text');
  await box.press('Enter');
  await expect(toast(page, 'copy was not renamed: The sources have a text already')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(disk('lib.asm')).toContain('copy:');

  // renamed in both files, the comment and the text as they were; they are written, and the program is the same
  await onCopy();
  await page.keyboard.press('F2');
  await expect(box).toBeVisible();
  await box.fill('copier');
  await box.press('Enter');
  await expect.poll(() => disk('lib.asm'), { timeout: 5000 }).toContain('copier:   lda text');
  await expect.poll(() => disk('main.asm'), { timeout: 5000 }).toContain('start:  jsr copier\n        jsr copier        // copy again');
  expect(disk('main.asm')).toContain('.text "copy"');
  await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 10_000 });

  // the file's outline: the names it defines
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+Shift+O');
  const outline = page.locator('.quick-input-widget');
  await expect(outline).toBeVisible();
  await expect(outline.locator('.monaco-list-row')).toContainText(['start', 'text']);
  await page.keyboard.press('Escape');
  await closeProject(page, 'names');
});

test('the C64 checks of an Assembler project: sprites outside the VIC bank and under the character ROM, on their lines and under Problems', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'c64');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  lda #$80', '        sta $07f8', '        rts', '        * = $4000', '// @block sprite', 'ship:   .fill 64, $ff', '// @end', '        * = $1000', '// @block sprite', 'rock:   .fill 64, $0f', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const found = page.getByRole('list', { name: 'What the C64 check found' });
  await expect(found.getByRole('listitem')).toHaveCount(2, { timeout: 20_000 });
  await expect(found).toContainText('main.asm:11');
  await expect(found).toContainText('the VIC sees the character ROM at $1000-$1fff');
  await expect(found).toContainText('main.asm:7');
  await expect(found).toContainText('in VIC bank 1 ($4000-$7fff), but the program shows bank 0 ($0000-$3fff)');
  await expect(page.locator('#asm-tab-problems .count')).toHaveText('2');
  // on their lines in the editor
  await expect(page.locator('.scr-editor .squiggly-warning')).toHaveCount(2);
  await shot(page, '23-c64-checks');
  // a click goes to the line
  await found.getByRole('button', { name: /main\.asm:11/ }).click();
  await expect(page.locator('.scr-editor .line-numbers.active-line-number')).toHaveText('11');

  // moved where the VIC sees them, the warnings go
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  lda #$80', '        sta $07f8', '        rts', '        * = $2000', '// @block sprite', 'ship:   .fill 64, $ff', '// @end', ''].join('\n'));
  await expect(found).toHaveCount(0, { timeout: 20_000 });
  await closeProject(page, 'c64');
});

test('debugging in the Assembler: Memory shows the memory of the program being debugged, back to the program when it stops; Shift+F5 starts the build in Retro Debugger with the sources and the breakpoints', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'live');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  lda #$41', '        sta $3000', '        rts', '        * = $3000', 'cell:   .byte 0', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const tabs = page.locator('.main-tabs'), dump = page.getByLabel('Memory dump');
  const cell = dump.locator('[data-a="12288"].mon-b');
  const live = page.locator('.gfxv-live');
  const showCell = async () => {
    await expect(async () => {
      await page.getByLabel('Monitor command').fill('m 3000');
      await page.getByLabel('Monitor command').press('Enter');
      await expect(cell).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  };

  // Debug in memory only: stopped at the first instruction; Memory says it shows the machine's memory
  await asmRunsIn(page, 'memory');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(page.getByRole('complementary', { name: 'Debugger' })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  await expect(live).toContainText('Stopped at $080e (main.asm line 2): the memory of the program being debugged in Mimir\'s 6510');
  await showCell();
  await expect(cell).toHaveText('00');
  // two steps: the store has written, and Memory shows it
  await tabs.getByRole('tab', { name: 'Assembler' }).click();
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('F8'); await page.keyboard.press('F8');
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  await expect(live).toContainText('Stopped at $0813 (main.asm line 4)');
  await showCell();
  await expect(cell).toHaveText('41');
  await shot(page, '24-live-memory');
  // stopped: the program as it loads again
  await tabs.getByRole('tab', { name: 'Assembler' }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await tabs.getByRole('tab', { name: 'Memory' }).click();
  await expect(live).toHaveCount(0);
  await showCell();
  await expect(cell).toHaveText('00');

  // Shift+F5: built and started in Retro Debugger (a Windows program that ends at once stands in), with the source and
  // the breakpoint on line 3
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  if (kickJar && existsSync(kickJar) && existsSync(standIn)) {
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ debugger: 'retro', retroDebuggerPath: v }), standIn);
    await tabs.getByRole('tab', { name: 'Assembler' }).click();
    const editor = page.locator('.scr-editor');
    const box = await editor.locator('.line-numbers', { hasText: /^3$/ }).boundingBox();
    const glyph = await editor.locator('.glyph-margin').boundingBox();
    await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Shift+F5');
    await expect(toast(page, /^Retro Debugger started main\.prg with 1 breakpoint, the sources beside its code/)).toBeVisible({ timeout: 60_000 });
    const dbg = readFileSync(join(dir, 'out', 'main.debugger.dbg'), 'utf8');
    expect(dbg).toContain('   <Breakpoints values="SEGMENT,ADDRESS,ARGUMENT">\n      Default,$0810,\n   </Breakpoints>');
    expect(dbg).toMatch(/\n {9}\$0810,\$0812,0,3,/);
    expect(readFileSync(join(dir, 'out', 'main.debugger.src', 'main.asm'), 'utf8').split('\n')[2]).toBe('        sta $3000');
  }
  await closeProject(page, 'live');
});

test('drawing in the Graphics tab of an Assembler project: Draw, a click and a drag on a sprite, the right button, the .byte lines that write it change', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'gdraw');
  mkdirSync(dir);
  const rows = Array.from({ length: 21 }, () => '        .byte %00000000, %00000000, %00000000');
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  rts', '        * = $2000 "sprite"', '// @block sprite hires', 'ship:', ...rows, '        .byte 0', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n');

  // the sprite at $2000 in the Graphics tab, selected
  await page.locator('.main-tabs').getByRole('tab', { name: 'Graphics' }).click();
  await page.getByRole('group', { name: 'Show memory as' }).getByRole('button', { name: /Sprites/ }).click();
  const goTo = page.getByLabel('Go to address, label or range');
  await expect(async () => {
    await goTo.fill('$2000'); await goTo.press('Enter');
    await expect(page.locator('.gfxv-sel')).toContainText('$2000–$203f', { timeout: 2000 });
  }).toPass({ timeout: 30_000 });

  // Draw on: a click sets a pixel, a drag a row of them, the right button clears (where the sprite is, Draw on)
  await page.getByRole('group', { name: 'Draw' }).getByRole('checkbox', { name: 'Draw' }).check();
  await expect(page.locator('.gfxv-sel')).toContainText('Click or drag to draw');
  const cell = (await page.locator('.gfxv-selrect').first().boundingBox())!;
  const px = cell.width / 24;
  const at = (x: number, y: number) => ({ x: cell.x + (x + 0.5) * px, y: cell.y + (y + 0.5) * px });
  let p = at(0, 0);
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %10000000, %00000000, %00000000');
  p = at(8, 1); await page.mouse.move(p.x, p.y); await page.mouse.down();
  for (let x = 9; x <= 15; x++) { p = at(x, 1); await page.mouse.move(p.x, p.y); }
  await page.mouse.up();
  await expect.poll(() => disk()[6], { timeout: 5000 }).toBe('        .byte %00000000, %11111111, %00000000');
  await shot(page, '25-graphics-draw');
  p = at(0, 0);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %00000000, %00000000, %00000000');
  await closeProject(page, 'gdraw');
});

test('macros and segments in an Assembler project: Mimir\'s check runs them, says what file the program is and which segment no file has, and Build takes the file a .file writes', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'segs');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    '.file [name="game.prg", segments="Code,Data"]',
    '.segmentdef Code [start=$0801]',
    '.segmentdef Data [startAfter="Code"]',
    '.segment Code',
    'BasicUpstart2(start)',
    'start:  Border(2)',
    '        Border(colors - start)',
    '        rts',
    '.segment Data',
    'colors: .byte 1, 2, 3',
    '.segment Extra [start=$c000]',
    '        .byte 9',
    '.macro Border(c) {',
    '        lda #c',
    '        sta $d020',
    '}',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  // the check runs the macro and puts the segments together as the .file says
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  await expect(problems).toContainText('(game.prg, which the sources\' segments write)');
  await expect(problems).toContainText('a run starts at $080e (the SYS of its BASIC line)');
  // a segment that no file has: a warning on its line and in the list
  const warned = page.getByRole('list', { name: 'What the check warns of' });
  await expect(warned.getByRole('listitem')).toHaveCount(1);
  await expect(warned).toContainText('main.asm:11');
  await expect(warned).toContainText("The segment 'Extra' is in no file");
  await expect(page.locator('.scr-editor .squiggly-warning')).toHaveCount(1);
  await shot(page, '26-macros-segments');
  // Build: the program is the .file's game.prg, as the check said
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  if (kickJar && existsSync(kickJar)) {
    await fromAsmRunMenu(page, /^Build /);
    await expect(page.locator('.scr-run-stat')).toContainText('Built game.prg', { timeout: 60_000 });
    const prg = readFileSync(join(dir, 'out', 'game.prg'));
    expect([...prg.subarray(0, 2)]).toEqual([0x01, 0x08]);
    expect(existsSync(join(dir, 'out', 'main.prg'))).toBe(false);
  }
  await closeProject(page, 'segs');
});

test('a disk in an Assembler project: Mimir\'s check makes the .disk as Kick Assembler does, its first program is the program, and Build and Run take the disk', async ({ workDir: work, app, page }) => {
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'KickAss.jar is not installed here');
  const dir = join(work, 'disk');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    '.disk [filename="game.d64", name="MY GAME", id="2025!"] {',
    '  [name="----------------", type="rel"],',
    '  [name="GAME", type="prg", segments="Code"],',
    '}',
    '.segment Code [start=$0810, modify="BasicUpstart", _start=start]',
    'start:  inc $d020',
    '        jmp start',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  await expect(problems).toContainText('(the first program on game.d64, the disk the sources\' .disk writes)');
  await expect(problems).toContainText('a run starts at $0810 (the SYS of its BASIC line)');
  // (where.exe stands in for VICE)
  const standIn = join(process.env.SystemRoot ?? 'C:\Windows', 'System32', 'where.exe');
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built game.d64', { timeout: 60_000 });
  const d64 = readFileSync(join(dir, 'out', 'game.d64'));
  expect(d64.length).toBe(174848);
  expect(d64.subarray(0x16590, 0x16597).toString('latin1')).toBe('MY GAME');
  // (Run starts it in VICE once VICE is picked on its arrow: the disk image the build made)
  await fromAsmRunMenu(page, /^VICE/);
  await expect(page.locator('.toast-msg', { hasText: 'VICE started game.d64' })).toBeVisible({ timeout: 60_000 });
  await shot(page, '27-asm-disk');
  await closeProject(page, 'disk');
});

test('64tass in an Assembler project: Mimir\'s check runs its loops, macros and functions as 64tass does, and Build gives the same program', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'tassloops');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    '        * = $0801',
    '        .word (+), 2025',
    '        .null $9e, format("%4d", start)',
    '+       .word 0',
    'border  .function c',
    '        lda #c',
    '        sta $d020',
    '        .endf',
    'start   border 2',
    '        ldx #0',
    '        lda #32',
    '        .for p := $400, p < $800, p += $100',
    '        sta p,x',
    '        .next',
    '        rts',
    'rows    .byte <($0400 + range(0, 1000, 40))',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  await expect(problems).toContainText('The program assembles: 59 bytes');
  await expect(problems).toContainText('a run starts at $080d (the SYS of its BASIC line)');
  await shot(page, '28-asm-64tass-loops');
  // the real 64tass (the one Mimir has, or one in C:\C64) builds the same bytes
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
  const prg = readFileSync(join(dir, 'out', 'main.prg'));
  expect(prg.length).toBe(2 + 59);
  expect([...prg.subarray(2, 6)]).toEqual([0x0b, 0x08, 0xe9, 0x07]);
  await closeProject(page, 'tassloops');
});

test('Release says when the program has no BASIC line: a disk, a tape or a PRG would not start it, a cartridge or a packed file would', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'nobasic');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), '* = $1000\nstart:  inc $d020\n        jmp start\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await fromAsmRunMenu(page, /^Release/);
  const dialog = page.getByRole('dialog', { name: 'Release' });
  const note = dialog.getByRole('note');
  await expect(note).toContainText('The program has no BASIC line that starts it');
  await expect(note).toContainText('a disk');
  await shot(page, '29-release-no-basic');
  await dialog.getByRole('radio', { name: /Cartridge/ }).check();
  await expect(note).toHaveCount(0);
  await dialog.getByRole('radio', { name: /Tape image/ }).check();
  await expect(note).toContainText('a tape');
  await dialog.getByRole('checkbox', { name: /Packed with/ }).check();
  await expect(note).toHaveCount(0);
  await page.keyboard.press('Escape');
  await closeProject(page, 'nobasic');
});

test('files dropped on an Assembler project are copied into its folder: on a folder of the file list into it, else by kind; nothing written over', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'dropped');
  mkdirSync(join(dir, 'gfx'), { recursive: true });
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:  rts\n');
  writeFileSync(join(dir, 'gfx', 'logo.bin'), Buffer.from([1, 2, 3]));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  /** files dropped on what `target` finds (a DragEvent with them, as the system gives it) */
  const drop = async (target: string, files: { name: string; bytes: number[] }[]) => {
    const dt = await page.evaluateHandle(fs => { const d = new DataTransfer(); for (const f of fs) d.items.add(new File([new Uint8Array(f.bytes)], f.name)); return d; }, files);
    await page.locator(target).first().dispatchEvent('drop', { dataTransfer: dt });
  };
  const sid = { name: 'tune.sid', bytes: [0x50, 0x53, 0x49, 0x44, 9, 9] };
  // on the code: by kind (a SID in music, data in data, a source beside the main file, which opens in a tab)
  await drop('.scr-editor', [sid, { name: 'table.bin', bytes: [7, 7, 7] }, { name: 'extra.asm', bytes: [...Buffer.from('.const EXTRA = 1\n')] }]);
  await expect(page.locator('.toast-msg', { hasText: 'Copied 3 files (music/tune.sid, data/table.bin, extra.asm)' })).toBeVisible();
  await expect.poll(() => existsSync(join(dir, 'music', 'tune.sid')) && existsSync(join(dir, 'data', 'table.bin')) && existsSync(join(dir, 'extra.asm'))).toBe(true);
  expect([...readFileSync(join(dir, 'data', 'table.bin'))]).toEqual([7, 7, 7]);
  await expect(page.locator('.asm-tabs').getByRole('tab', { name: 'extra.asm' })).toBeVisible();
  await expect(tree(page).getByRole('treeitem', { name: 'music' })).toBeVisible();
  // the same name again: a new one beside it
  await drop('.scr-editor', [sid]);
  await expect.poll(() => existsSync(join(dir, 'music', 'tune-2.sid'))).toBe(true);
  expect([...readFileSync(join(dir, 'music', 'tune.sid'))]).toEqual(sid.bytes);
  // on a folder in the file list: into it (dragged over it, it is marked and the banner says where files go)
  const over = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([4, 5])], 'pic.bin')); return d; });
  await page.locator('[role="treeitem"][data-path="gfx"]').dispatchEvent('dragover', { dataTransfer: over });
  await expect(page.locator('[role="treeitem"][data-path="gfx"]')).toHaveClass(/drop-into/);
  await expect(page.locator('.drop.asm-drop')).toContainText('Drop files to copy them into the project\'s folder');
  await shot(page, '31-asm-drop-over');
  await drop('[role="treeitem"][data-path="gfx"]', [{ name: 'pic.bin', bytes: [4, 5] }]);
  await expect(page.locator('[role="treeitem"][data-path="gfx"]')).not.toHaveClass(/drop-into/);
  await expect(page.locator('.drop.asm-drop')).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, 'gfx', 'pic.bin'))).toBe(true);
  await shot(page, '30-asm-dropped');
  await closeProject(page, 'dropped');
});

test('the Assembler project\'s settings: its button opens them in Settings, -define DEBUG there is the check\'s and the build\'s, the main file and where Debug runs', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'defines');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)',
    'start:',
    '#if DEBUG',
    '        inc $d020',
    '        jmp start',
    '#endif',
    '        rts',
    '',
  ].join('\n'));
  writeFileSync(join(dir, 'tables.asm'), '.byte 1, 2, 3\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  await expect(problems).toContainText('The program assembles: 13 bytes');
  // the Assembler's settings button: Settings at the project's page, no Analysis or Assembler output (a re-assembled program's)
  await page.getByRole('button', { name: 'Assembler project settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByRole('tab', { name: 'Assembler project' })).toHaveAttribute('aria-selected', 'true');
  await expect(settings.getByRole('tab', { name: 'Analysis' })).toHaveCount(0);
  await expect(settings.getByRole('tab', { name: 'Assembler output' })).toHaveCount(0);
  await expect(settings.locator('#set-asmLang')).toHaveValue('kickass');
  await expect(settings.locator('#set-asmMain option')).toHaveText(['main.asm (found)', 'main.asm', 'tables.asm']);
  await expect(settings.locator('#set-asmArgs-help')).toContainText('-define DEBUG');
  await settings.locator('#set-asmArgs').fill('-define DEBUG');
  // where Debug runs: the whole C64 until another is picked
  await expect(settings.locator('#set-asmMachine')).toHaveValue('c64');
  await settings.locator('#set-asmMachine').selectOption('memory');
  await shot(page, '31-asm-settings');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(settings).toBeHidden();
  // the check takes the define: the #if DEBUG lines are in the program
  await expect(problems).toContainText('The program assembles: 19 bytes');
  await page.locator('.asm-toolbar').getByRole('button', { name: 'What Debug runs in' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /memory only/ })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Assembler project settings' })).toHaveAttribute('title', /now -define DEBUG/);
  // Build gives KickAss.jar the argument after the toolchain's: the same program
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
  const prg = readFileSync(join(dir, 'out', 'main.prg'));
  // (BasicUpstart2 puts the code at $080e)
  expect(prg.length).toBe(2 + 20);
  expect([...prg.subarray(2 + 13)]).toEqual([0xee, 0x20, 0xd0, 0x4c, 0x0e, 0x08, 0x60]);
  // kept in the project file
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'defines.mimir'), 'utf8')).asm).toEqual({ lang: 'kickass', args: '-define DEBUG' });
  // the palette opens the page too; the main file picked there is the one Run builds, none: found again
  await page.keyboard.press('Control+Shift+P');
  const q = page.getByRole('textbox', { name: 'Command' });
  await q.fill('Assembler project settings');
  await q.press('Enter');
  await expect(settings.getByRole('tab', { name: 'Assembler project' })).toHaveAttribute('aria-selected', 'true');
  await expect(settings.locator('#set-asmArgs')).toHaveValue('-define DEBUG');
  await expect(settings.locator('#set-asmMachine')).toHaveValue('memory');
  await settings.locator('#set-asmArgs').fill('');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(problems).toContainText('The program assembles: 13 bytes');
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'defines.mimir'), 'utf8')).asm).toEqual({ lang: 'kickass' });
  await closeProject(page, 'defines');
});

test('the 65816 in an Assembler project in 64tass: Mimir\'s check writes its instructions as 64tass does, says they need a SuperCPU, Debug waits, Build gives the same program', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'scpu');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    '        * = $0801',
    '        .word (+), 2026',
    '        .null $9e, format("%4d", start)',
    '+       .word 0',
    '        .cpu "65816"',
    '        .autsiz',
    'start   clc',
    '        xce',
    '        rep #$30',
    '        lda #$1234',
    '        sta $d020',
    '        lda $123456,x',
    '        sep #$30',
    '        lda #random(256)',
    '        sec',
    '        xce',
    '        rts',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  // 12 bytes of BASIC line, then 1+1+2+3+3+4+2+2+1+1+1
  await expect(problems).toContainText('The program assembles: 33 bytes');
  await expect(problems).toContainText('SuperCPU');
  const debug = page.locator('.scr-debug-btn');
  await expect(debug).toBeDisabled();
  await expect(debug).toHaveAttribute('title', /written for the 65816/);
  await shot(page, '32-asm-65816');
  // the real 64tass builds the same bytes
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
  const prg = readFileSync(join(dir, 'out', 'main.prg'));
  expect([...prg.subarray(2 + 12)]).toEqual([0x18, 0xfb, 0xc2, 0x30, 0xa9, 0x34, 0x12, 0x8d, 0x20, 0xd0, 0xbf, 0x56, 0x34, 0x12, 0xe2, 0x30, 0xa9, 0x2d, 0x38, 0xfb, 0x60]);
  await closeProject(page, 'scpu');
});

test('64tass\'s labels after white space in an Assembler project: the check takes them and a macro called without its # as 64tass does, warns of one that looks like a mistyped instruction, F12 finds them, a bookmark is named after one, and Build gives the same program', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'indent');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    '        * = $0801',
    '        .word (+), 2026',
    '        .null $9e, format("%4d", start)',
    '+       .word 0',
    'border  .macro',
    '        lda #\\1',
    '        sta $d020',
    '        .endm',
    '  start ldx #0',
    '  loop  lda text,x',
    '        beq done',
    '        sta $0400,x',
    '        inx',
    '        bne loop',
    '  done  border 2',
    '        rts',
    '  text  .null "hi"',
    '  ldz',
    '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await expect(statusBar(page)).toContainText('64tass 1.57');
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  // 12 bytes of BASIC line, then 2+3+2+3+1+2, the macro's 2+3, 1 and the text's 3
  await expect(problems).toContainText('The program assembles: 34 bytes');
  // ldz is the 65CE02's: on the 6502 a label, which nothing uses
  await expect(problems.getByRole('list', { name: 'What the check warns of' })).toContainText('label not on left side: is ldz a mistyped instruction');
  // the editor colours the labels as labels, the mnemonics as mnemonics
  const line = (n: number) => page.locator('.scr-editor .view-line').nth(n - 1);
  await expect(line(10).locator('span', { hasText: /^loop$/ })).toHaveClass(/mtk/);
  const cls = async (n: number, word: string) => line(n).locator('span', { hasText: new RegExp(`^${word}$`) }).first().getAttribute('class');
  expect(await cls(10, 'loop')).not.toBe(await cls(10, 'lda'));
  expect(await cls(10, 'loop')).toBe(await cls(9, 'start'));
  expect(await cls(14, 'bne')).toBe(await cls(10, 'lda'));
  // F12 on loop in bne loop: its line; a bookmark there is named after it
  await line(14).getByText('loop').click();
  await page.keyboard.press('F12');
  // (F12 goes there when the definition is found: the caret on line 10 first, then Ctrl+F2 takes its line)
  const top = (el: Element) => parseFloat((el as HTMLElement).style.top);
  const line10 = await line(10).evaluate(top);
  await expect.poll(() => page.locator('.scr-editor .cursors-layer .cursor').first().evaluate(top)).toBe(line10);
  await page.keyboard.press('Control+F2');
  const add = page.getByRole('form', { name: 'Add bookmark' });
  await expect(add.getByLabel('Line', { exact: true })).toHaveValue('10');
  await expect(add.getByLabel('Title')).toHaveValue('loop');
  await add.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  await expect(add).toHaveCount(0);
  await shot(page, '36-asm-64tass-indented-labels');
  // the real 64tass builds the same bytes
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
  expect([...readFileSync(join(dir, 'out', 'main.prg')).subarray(2 + 12)]).toEqual([0xa2, 0, 0xbd, 0x20, 0x08, 0xf0, 0x06, 0x9d, 0, 0x04, 0xe8, 0xd0, 0xf5, 0xa9, 2, 0x8d, 0x20, 0xd0, 0x60, 0x48, 0x49, 0]);
  await closeProject(page, 'indent');
});

test('bookmarks in an Assembler project, as in the re-assembler: on lines of the sources, Ctrl+F2 adds or edits, an area, they move with their lines, Alt+F2 goes from one to the next, a file renamed takes its own along, kept in the project file', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'marks');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '', 'start:', '        inc $d020', 'loop:   jmp loop', ''].join('\n'));
  writeFileSync(join(dir, 'code.asm'), ['irq:    rti', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const line = (n: number) => page.locator('.scr-editor .view-line').nth(n - 1);
  const list = page.getByRole('list', { name: 'Bookmarks' });
  const saved = () => Object.values<{ file: string; line: number; end?: number; title: string }>(JSON.parse(readFileSync(join(dir, 'marks.mimir'), 'utf8')).asm.bookmarks ?? {})
    .map(b => `${b.file}:${b.line}${b.end ? `-${b.end}` : ''} ${b.title}`).sort();
  // Ctrl+F2 on a line: the editor in the Bookmarks view, the label there its title
  await line(5).click();
  await page.keyboard.press('Control+F2');
  const add = page.getByRole('form', { name: 'Add bookmark' });
  await expect(add.getByLabel('Title')).toHaveValue('loop');
  await expect(add.getByLabel('Line', { exact: true })).toHaveValue('5');
  await add.getByLabel('Note').fill('the main loop');
  await add.getByRole('button', { name: 'Teal' }).click();
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('button', { name: /main\.asm:5\s*loop/ })).toBeVisible();
  await expect(page.locator('.scr-editor .asm-bm-mark.asm-bmc-teal')).toHaveCount(1);
  // lines selected: a bookmark on the area
  await line(3).click();
  await line(4).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Control+F2');
  await expect(add.getByLabel('Last line')).toHaveValue('4');
  await expect(add.getByLabel('Title')).toHaveValue('start');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.scr-editor .asm-bm-stripe')).toHaveCount(2);
  await expect.poll(saved).toEqual(['main.asm:3-4 start', 'main.asm:5 loop']);
  // two lines typed above them: they move with their lines, and the project file says where
  await line(1).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect.poll(saved).toEqual(['main.asm:5-6 start', 'main.asm:7 loop']);
  await expect(list.getByRole('button', { name: /main\.asm:7\s*loop/ })).toBeVisible();
  await shot(page, '33-asm-bookmarks');
  // Alt+F2 / Alt+Shift+F2: the next and the one before, round
  await line(1).click();
  await page.keyboard.press('Alt+F2');
  await expect(toast(page, 'Bookmark main.asm:5–6: start')).toBeVisible();
  await page.keyboard.press('Alt+F2');
  await expect(toast(page, 'Bookmark main.asm:7: loop')).toBeVisible();
  await page.keyboard.press('Alt+Shift+F2');
  await expect(toast(page, 'Bookmark main.asm:5–6: start').last()).toBeVisible();
  // a click on a bookmark's mark: its note in the list
  await page.locator('.scr-editor .asm-bm-mark.asm-bmc-teal').click();
  await expect(list.getByRole('button', { name: /main\.asm:7\s*loop/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toContainText('the main loop');
  // one in another file, which is renamed: it follows the file
  await tree(page).getByRole('treeitem', { name: 'code.asm' }).click();
  await line(1).click();
  await page.keyboard.press('Control+F2');
  await expect(add.getByLabel('Title')).toHaveValue('irq');
  await add.getByRole('button', { name: 'Save' }).click();
  await tree(page).getByRole('treeitem', { name: 'code.asm' }).getByRole('button', { name: 'More for code.asm' }).click({ force: true });
  await page.getByRole('menuitem', { name: /^Rename/ }).click();
  await tree(page).getByLabel('New name of code.asm').fill('irq.asm');
  await tree(page).getByLabel('New name of code.asm').press('Enter');
  await expect(list.getByRole('button', { name: /irq\.asm:1\s*irq/ })).toBeVisible();
  await expect.poll(saved).toEqual(['irq.asm:1 irq', 'main.asm:5-6 start', 'main.asm:7 loop']);
  // removed, and back with Undo
  // (the one saved last is open in the list)
  await list.getByRole('button', { name: 'Delete bookmark irq.asm:1' }).click();
  await expect.poll(saved).toEqual(['main.asm:5-6 start', 'main.asm:7 loop']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(saved).toEqual(['irq.asm:1 irq', 'main.asm:5-6 start', 'main.asm:7 loop']);
  await closeProject(page, 'marks');
});

test('macros imported from outside the project\'s folder: by a path of their own and from a library folder of the arguments (-libdir), checked as the build does, read again when the window comes back', async ({ workDir: work, app, page }) => {
  mkdirSync(join(work, 'extlib'));
  mkdirSync(join(work, 'lib2'));
  const lib = join(work, 'extlib', 'macros.asm');
  writeFileSync(lib, '.macro Border(c) {lda#c;sta$d020}\n');
  writeFileSync(join(work, 'lib2', 'more.asm'), '.macro Back(c) { lda #c; sta $d021 }\n');
  const dir = join(work, 'outside');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [`#import "${lib}"`, '#import "more.asm"', '.pc = $0801 "Basic Upstart"', 'BasicUpstart(start)', '.pc = $0810 "Main"', 'start:  Border(2)', '        Back(0)', '        rts', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('#asm-tab-problems').click();
  const problems = page.getByRole('tabpanel', { name: 'Problems' });
  // the library by its own path is read; more.asm is in no folder the check knows yet
  await expect(problems).toContainText('Can\'t open file "more.asm"');
  await expect(problems).not.toContainText('macros.asm');
  // -libdir in the project's arguments: the check looks there as Kick Assembler does
  await page.getByRole('button', { name: 'Assembler project settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.locator('#set-asmArgs').fill('-libdir ../lib2');
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(problems).toContainText('The program assembles: 23 bytes');
  await shot(page, '34-asm-outside');
  await fromAsmRunMenu(page, /^Build /);
  await expect(page.locator('.scr-run-stat')).toContainText('Built main.prg', { timeout: 60_000 });
  expect([...readFileSync(join(dir, 'out', 'main.prg')).subarray(2 + 15)]).toEqual([0xa9, 2, 0x8d, 0x20, 0xd0, 0xa9, 0, 0x8d, 0x21, 0xd0, 0x60]);
  // the library changed in another editor: read again when the window comes back
  writeFileSync(lib, '.macro Border(c) {lda#c;sta$d020;nop}\n');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(problems).toContainText('The program assembles: 24 bytes');
  // F12 on a macro: its file from outside the folder, read only in a tab of its own
  await page.locator('.scr-editor .view-line').nth(5).getByText('Border').click();
  await page.keyboard.press('F12');
  const libTab = page.getByRole('tab', { name: 'macros.asm' });
  await expect(libTab).toHaveAttribute('aria-selected', 'true');
  await expect(libTab).toHaveClass(/outside/);
  await expect(libTab).toHaveAttribute('title', /outside the project's folder, read only/);
  // (no Rename… in its tab's menu)
  await libTab.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Show in folder' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Rename…' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.scr-editor .view-line').first().click();
  await expect.poll(() => editorText(page)).toContain('.macro Border(c)');
  await shot(page, '35-asm-outside-read-only');
  // nothing typed goes in, nothing is written; bookmarks are the project's own files'
  await page.keyboard.type('xyz');
  await expect.poll(() => editorText(page)).not.toContain('xyz');
  expect(readFileSync(lib, 'utf8')).toBe('.macro Border(c) {lda#c;sta$d020;nop}\n');
  await page.keyboard.press('Control+F2');
  await expect(toast(page, 'bookmarks are on the project\'s own files')).toBeVisible();
  // a problem in it: the click shows it there, at its line
  writeFileSync(lib, '.macro Border(c) {lda#c;sta$d020;nop}\n.byte nothere\n');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('tab', { name: 'main.asm' }).click();
  await problems.getByRole('button', { name: /nothere/ }).click();
  await expect(libTab).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => editorText(page)).toContain('.byte nothere');
  await closeProject(page, 'outside');
});

test('sprites and a charset in the Assembler drawn as pictures, as the re-assembler\'s listing draws them: their .byte lines hidden while the caret is not on one, a click picks a sprite, a double-click shows the lines to edit, off in Settings', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'pics');
  mkdirSync(dir);
  const rows = (r: string) => Array.from({ length: 21 }, () => `        .byte ${r}`);
  const chars = Array.from({ length: 16 }, (_, i) => `        .byte ${Array.from({ length: 8 }, (_, k) => (k === i % 8 ? '$ff' : '$00')).join(', ')}`);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:  rts', '        * = $2000 "sprites"', '// @block sprite hires', 'ship:', ...rows('%11111111, %00000000, %11111111'), '        .byte 0',
    'rock:', ...rows('%00011000, %00111100, %00011000'), '        .byte 0', '// @end',
    '        * = $3000 "font"', '// @block charset', 'font:', ...chars, '// @end', 'after:  .byte 1', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor .view-lines');
  // lines 6-50 (both sprites, rock: in it as the second one's name), lines 55-70 (the 16 characters)
  const sprites = page.getByRole('group', { name: 'Sprites $2000–$207f, lines 6–50' });
  const font = page.getByRole('group', { name: 'Characters $3000–$307f, lines 55–70' });
  await expect(sprites).toBeVisible({ timeout: 15_000 });
  await expect(font).toBeVisible();
  await expect.poll(() => editorText(page)).not.toContain('%11111111');
  const text = await editorText(page);
  expect(text).toContain('ship:');
  expect(text).not.toContain('rock:');
  expect(text).toContain('font:');
  expect(text).toContain('after:  .byte 1');
  // under its label, above the @end; the sprites' names under them, as in the listing
  const at = async (t: string) => (await editor.locator('.view-line', { hasText: t }).first().boundingBox())!;
  const box = (await sprites.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual((await at('ship:')).y + 10);
  expect(box.y + box.height).toBeLessThanOrEqual((await at('// @end')).y + 2);
  await expect(sprites.locator('.gfx-cap')).toHaveText(['ship', 'rock']);
  // drawn as the bytes are: ship's first byte set, its second not
  const pixel = (x: number, y: number) => sprites.locator('canvas').first().evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data].join(','), [x, y]);
  expect(await pixel(0, 0)).not.toBe(await pixel(8, 0));
  expect(await pixel(16, 0)).toBe(await pixel(0, 0));
  await shot(page, '23-asm-pictures');

  // a click on rock: its bytes picked, as in the listing (framed; the window's cursor on it, the inspector's sprite)
  const canvas = sprites.locator('canvas').first(), cb = (await canvas.boundingBox())!;
  // (the picture comes from the editor's check, the window's analysis of the program a moment later: until then a
  // click picks nothing)
  await expect(async () => {
    await page.mouse.click(cb.x + (29 + 12) * 2, cb.y + 10 * 2);
    await expect(page.locator('.statusbar')).toContainText(/\$2040 · rock · Sprite/, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(sprites.locator('.gfx-cur')).toBeVisible();
  // (the lines stay hidden: the editor's caret did not move)
  expect(await editorText(page)).not.toContain('rock:');
  // its tooltip says what it is and its line
  await canvas.hover({ position: { x: (29 + 12) * 2, y: 10 * 2 } });
  await expect(canvas.locator('..')).toHaveAttribute('title', /^Sprite rock · \$2040–\$207f · pointer \$81.* · line 29 · a double-click shows the lines$/);

  // a double-click on ship: the caret on its first line, the picture's lines shown under it, the picture in view above
  // them
  await page.mouse.dblclick(cb.x + 12 * 2, cb.y + 10 * 2);
  await expect.poll(() => editorText(page)).toContain('%11111111, %00000000, %11111111');
  await expect(sprites).toBeInViewport();
  expect((await sprites.boundingBox())!.y).toBeLessThan((await at('%11111111, %00000000, %11111111')).y);
  // typed: drawn again (ship's first row all set)
  const before = await pixel(8, 0);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('        .byte %11111111, %11111111, %11111111');
  await expect.poll(() => pixel(8, 0), { timeout: 10_000 }).not.toBe(before);
  await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n')[5], { timeout: 5000 }).toBe('        .byte %11111111, %11111111, %11111111');
  await shot(page, '24-asm-picture-open');
  // the caret off them: hidden again
  await page.keyboard.press('Control+End');
  await expect.poll(() => editorText(page)).not.toContain('%00011000');

  // Settings → General turns the pictures off: the lines are back
  await page.getByRole('button', { name: 'Assembler project settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel(/Show graphics as pictures in the listing and the Assembler/).uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(sprites).toHaveCount(0);
  await expect(font).toHaveCount(0);
  await page.locator('.scr-editor .view-lines').click();
  await page.keyboard.press('Control+Home');
  await expect.poll(() => editorText(page)).toContain('%11111111, %00000000, %11111111');
  // (and on again, for the other tests)
  await page.getByRole('button', { name: 'Assembler project settings' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel(/Show graphics as pictures in the listing and the Assembler/).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(sprites).toBeVisible();
  await closeProject(page, 'pics');
});

test('drawing in a picture in the Assembler\'s editor: Draw beside it, a click and a drag set pixels, the right button clears, a multicolour charset\'s pens; the .byte lines change and stay hidden', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'drawpic');
  mkdirSync(dir);
  const rows = Array.from({ length: 21 }, () => '        .byte %00000000, %00000000, %00000000');
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  rts', '        * = $2000 "sprite"', '// @block sprite hires', 'ship:', ...rows, '        .byte 0', '// @end',
    '        * = $3000 "font"', '// @block charset multicolor', 'font:', '        .byte $00, $00, $00, $00, $00, $00, $00, $00', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n');
  const sprite = page.getByRole('group', { name: 'Sprites $2000–$203f, lines 6–27' });
  const font = page.getByRole('group', { name: 'Characters $3000–$3007, lines 32–32' });
  await expect(sprite).toBeVisible({ timeout: 15_000 });
  const canvas = sprite.locator('canvas').first();
  const pixel = (x: number, y: number) => canvas.evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data].join(','), [x, y]);
  const bg = await pixel(0, 0);

  // Draw beside the picture, on for every picture (the charset's too)
  const draw = sprite.getByRole('button', { name: 'Draw in the pictures' });
  await draw.click();
  await expect(draw).toHaveAttribute('aria-pressed', 'true');
  await expect(font.getByRole('button', { name: 'Draw in the pictures' })).toHaveAttribute('aria-pressed', 'true');
  // (hires: no pens)
  await expect(sprite.getByRole('button', { name: 'Pen 01' })).toHaveCount(0);

  // a click: row 0's first pixel set (hires: the colour it did not have); the line that writes it changes, and stays hidden
  await canvas.click({ position: { x: 1, y: 1 } });
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %10000000, %00000000, %00000000');
  await expect(toast(page, 'Drawn into main.asm line 6')).toBeVisible();
  expect(await pixel(0, 0)).not.toBe(bg);
  expect(await editorText(page)).not.toContain('%10000000');
  // a drag along row 1's middle byte (once Copy… and Delete… are over the block: they move the picture down)
  await expect(page.locator('.scr-editor .codelens-decoration').first()).toBeVisible();
  const box = await settledBox(canvas);
  await page.mouse.move(box.x + 8 * 2 + 1, box.y + 1 * 2 + 1);
  await page.mouse.down();
  for (let x = 9; x < 16; x++) await page.mouse.move(box.x + x * 2 + 1, box.y + 1 * 2 + 1);
  await page.mouse.up();
  await expect.poll(() => disk()[6], { timeout: 5000 }).toBe('        .byte %00000000, %11111111, %00000000');
  expect(await pixel(15, 1)).not.toBe(bg);
  // the right button: the background
  await canvas.click({ position: { x: 1, y: 1 }, button: 'right' });
  await expect.poll(() => disk()[5], { timeout: 5000 }).toBe('        .byte %00000000, %00000000, %00000000');
  await expect.poll(() => pixel(0, 0)).toBe(bg);
  await expect(page.locator('.context-menu, .monaco-menu')).toHaveCount(0);
  await shot(page, '25-asm-picture-draw');

  // the multicolour charset: its pens beside it; 01 in its first pair of pixels (its line in hex, as it was written)
  await font.getByRole('button', { name: 'Pen 01' }).click();
  await expect(font.getByRole('button', { name: 'Pen 01' })).toHaveAttribute('aria-pressed', 'true');
  await font.locator('canvas').first().click({ position: { x: 1, y: 1 } });
  await expect.poll(() => disk()[31], { timeout: 5000 }).toBe('        .byte $40, $00, $00, $00, $00, $00, $00, $00');

  // Draw off: a click picks the sprite again
  await draw.click();
  await expect(draw).toHaveAttribute('aria-pressed', 'false');
  await expect(async () => {
    await canvas.click({ position: { x: 10, y: 10 } });
    await expect(page.locator('.statusbar')).toContainText(/\$2000 · ship · Sprite/, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  expect(disk()[6]).toBe('        .byte %00000000, %11111111, %00000000');
  await closeProject(page, 'drawpic');
});

test('a drag in a picture in the Assembler\'s editor draws all of it: the line over the block (Copy…, Delete…) that comes a moment after a change waits until the button is let go, so the picture stands still under the pointer', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'dragpic');
  mkdirSync(dir);
  const rows = Array.from({ length: 21 }, () => '        .byte %00000000, %00000000, %00000000');
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:  rts', '        * = $2000 "sprite"', '// @block sprite hires', 'ship:', ...rows, '        .byte 0', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n');
  const sprite = page.getByRole('group', { name: 'Sprites $2000–$203f, lines 6–27' });
  await expect(sprite).toBeVisible({ timeout: 15_000 });
  const canvas = sprite.locator('canvas').first();
  await sprite.getByRole('button', { name: 'Draw in the pictures' }).click();

  // a click changes the text, and the lines over the blocks are asked for again a moment after it: the button is held
  // through that, half the drag done
  await canvas.click({ position: { x: 1, y: 1 } });
  const box = (await canvas.boundingBox())!;
  const to = (x: number) => page.mouse.move(box.x + x * 2 + 1, box.y + 1 * 2 + 1);
  await to(8);
  await page.mouse.down();
  for (let x = 9; x < 12; x++) await to(x);
  await page.waitForTimeout(3000);
  expect((await canvas.boundingBox())!, 'the picture stands still while it is drawn in').toEqual(box);
  for (let x = 12; x < 16; x++) await to(x);
  await page.mouse.up();
  await expect.poll(() => disk()[6], { timeout: 5000 }).toBe('        .byte %00000000, %11111111, %00000000');
  // the button let go: the line over the block comes
  await expect(page.locator('.scr-editor .codelens-decoration a', { hasText: 'Delete…' })).toBeVisible();
  await closeProject(page, 'dragpic');
});

test('Export in an Assembler project: the program as one source with its imports put in (the same bytes), an address range as a C array, a data file as .byte lines where the program has it, VICE labels', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'exp'), out = join(work, 'exp-out');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  mkdirSync(join(dir, 'data'));
  mkdirSync(out);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '#import "lib/macros.asm"', 'start:  Border(2)', '        rts', '* = $2000 "sprite"', 'sprite: .import binary "data/sprite.bin"', ''].join('\n'));
  writeFileSync(join(dir, 'lib', 'macros.asm'), ['#importonce', '.macro Border(c) {', '        lda #c', '        sta $d020', '}', ''].join('\n'));
  const sprite = Buffer.from(Array.from({ length: 63 }, (_, i) => (i * 5) & 0xff));
  writeFileSync(join(dir, 'data', 'sprite.bin'), sprite);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dialog = page.getByRole('dialog', { name: 'Export' });
  const as = (label: string) => dialog.getByRole('radiogroup', { name: 'As' }).getByLabel(label);
  const save = async (file: string) => {
    await stubDialogs(app, { save: join(out, file) });
    await dialog.getByRole('button', { name: 'Export…' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toast(page, `Exported ${join(out, file)}`)).toBeVisible();
    return readFileSync(join(out, file));
  };

  // the program as one source: the macros put in, and Mimir's check of it alone gives the same program
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(dialog.getByRole('radio', { name: /^The program/ })).toBeChecked();
  await expect(dialog).toContainText('main.prg: $0801');
  await as('One source file (.asm)').check();
  await expect(dialog.getByRole('status')).toContainText('1 source put in (lib/macros.asm): Mimir\'s check of the one file alone gives the same');
  await expect(dialog.getByLabel('Preview')).toContainText('main.asm with the sources it imports put in');
  await shot(page, '37-asm-export');
  const one = (await save('main-one-file.asm')).toString();
  expect(one).toContain('.macro Border(c) {');
  expect(one).not.toMatch(/^#import/m);
  expect(one).toContain('.import binary "data/sprite.bin"');

  // VICE labels of the program
  await page.getByRole('button', { name: 'Export…' }).click();
  await as('VICE labels (.vs)').check();
  expect((await save('main.vs')).toString()).toContain('al C:2000 .sprite');

  // an address range as a C array
  await page.getByRole('button', { name: 'Export…' }).click();
  await dialog.getByRole('radio', { name: /^Addresses/ }).check();
  await dialog.getByLabel('From address').fill('$2000');
  await dialog.getByLabel('To address').fill('$2003');
  await as('C array (.h)').check();
  await expect(dialog.getByLabel('Preview')).toContainText('#define MAIN_2000_2003_ADDR 0x2000');
  const h = (await save('part.h')).toString();
  expect(h).toContain(`const unsigned char main_2000_2003[4] = {\n    ${[...sprite.subarray(0, 4)].map(b => `0x${b.toString(16).padStart(2, '0')}`).join(', ')}\n};`);

  // a data file of the list (right-click → Export…): its bytes where the program has them, as .byte lines
  await tree(page).getByRole('treeitem', { name: 'data' }).click();
  await tree(page).getByRole('treeitem', { name: 'sprite.bin' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Export…' }).click();
  await expect(dialog.getByRole('radio', { name: /^The file/ })).toBeChecked();
  await expect(dialog.getByLabel('Its address')).toHaveValue('$2000');
  await expect(dialog).toContainText('where the program has it');
  await as('Source, .byte lines (.asm)').check();
  const lines = (await save('sprite.asm')).toString();
  expect(lines).toContain('* = $2000\nsprite:\n    .byte $00, $05, $0a');
  await closeProject(page, 'exp');
});

test('the editor split in an Assembler project: a second editor on the same file, what is typed in one in the other, F12 and another file in the split, a breakpoint in both, beside or under, Ctrl+\\, kept for the folder', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'split');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\n#import "irq.asm"\nstart:\n  jsr setup\n  lda #1\n  sta $d020\n  rts\n');
  writeFileSync(join(dir, 'irq.asm'), 'setup:\n  sei\n  cli\n  rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  const first = page.locator('.scr-editor');
  await first.locator('.view-lines').waitFor();
  await expect.poll(() => editorText(page)).toContain('jsr setup');

  // Split: a second editor beside the first, on its file
  const splitBtn = page.getByRole('button', { name: 'Split', exact: true });
  await splitBtn.click();
  await expect(splitBtn).toHaveAttribute('aria-pressed', 'true');
  const split = page.getByRole('group', { name: 'The split' });
  const file = split.getByLabel('The split\'s file');
  await expect(file).toHaveValue('main.asm');
  const second = split.locator('.asm-side-editor');
  const sideText = () => second.locator('.view-lines').evaluate(el => [...el.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map(l => (l.textContent ?? '').replace(/ /g, ' ')).join('\n'));
  await expect.poll(sideText).toContain('jsr setup');
  await expect(page.locator('.asm-panes.split.right')).toHaveCount(1);
  await shot(page, 'split-1-beside');

  // typed in the split: in the first editor at once, and written to the file; typed in the first: in the split
  await second.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('\n// from the split');
  await expect.poll(() => editorText(page)).toContain('// from the split');
  await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8')).toContain('// from the split');
  await first.locator('.view-lines').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.insertText(' // from the first');
  await expect.poll(sideText).toContain('BasicUpstart2(start) // from the first');
  // (one undo for both: Ctrl+Z in the split takes back what was typed in the first)
  await second.locator('.view-lines').click();
  await page.keyboard.press('Control+z');
  await expect.poll(() => editorText(page)).not.toContain('// from the first');

  // a breakpoint set in the split's gutter is on the line in the first editor too
  const box = await second.locator('.line-numbers', { hasText: /^5$/ }).boundingBox();
  const glyph = await second.locator('.glyph-margin').boundingBox();
  await page.mouse.click(glyph!.x + glyph!.width / 2, box!.y + box!.height / 2);
  await expect(second.locator('.scr-bp')).toHaveCount(1);
  await expect(first.locator('.scr-bp')).toHaveCount(1);

  // F12 in the split: the definition in another file shown in the split, the first editor keeps its file
  await second.locator('.view-line', { hasText: 'jsr setup' }).getByText('setup').click();
  await page.keyboard.press('F12');
  await expect(file).toHaveValue('irq.asm');
  await expect.poll(sideText).toContain('sei');
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');
  // Ctrl+Tab in the split goes to the next file of the tabs (main.asm, the only tab)
  await page.keyboard.press('Control+Tab');
  await expect(file).toHaveValue('main.asm');
  // the split's file chosen from its list: the folder's sources
  await file.selectOption('irq.asm');
  await expect.poll(sideText).toContain('setup:');

  // under the editor, then closed with its ×; Ctrl+\ in the first opens it again, on the first's file
  await split.getByRole('button', { name: 'Put the split under the editor' }).click();
  await expect(page.locator('.asm-panes.split.down')).toHaveCount(1);
  await shot(page, 'split-2-under');
  await split.getByRole('button', { name: 'Close the split' }).click();
  await expect(split).toHaveCount(0);
  await expect(splitBtn).toHaveAttribute('aria-pressed', 'false');
  await first.locator('.view-lines').click();
  await page.keyboard.press('Control+Backslash');
  await expect(split).toBeVisible();
  await expect(file).toHaveValue('main.asm');
  await expect(page.locator('.asm-panes.split.down')).toHaveCount(1);
  // Ctrl+F4 in the split closes it
  await second.locator('.view-lines').click();
  await page.keyboard.press('Control+F4');
  await expect(split).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'main.asm' })).toHaveCount(1);

  // a file's menu in the list (and a tab's) opens it in the split; Alt+click in the list too
  await tree(page).getByRole('treeitem', { name: 'irq.asm' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Open in the split/ }).click();
  await expect(file).toHaveValue('irq.asm');
  await split.getByRole('button', { name: 'Close the split' }).click();
  await tree(page).getByRole('treeitem', { name: 'irq.asm' }).click({ modifiers: ['Alt'] });
  await expect(file).toHaveValue('irq.asm');
  await expect(shownTab(page)).toHaveAccessibleName('main.asm');

  // kept for the folder: back to the start screen and in again, the split is there with its file
  await closeProject(page, 'split');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('region', { name: 'Folders opened before' }).getByRole('button', { name: /^split / }).click();
  await expect(file).toHaveValue('irq.asm');
  await expect.poll(sideText).toContain('setup:');
  await closeProject(page, 'split');
});

test('a JavaScript script has the Assembler: it reads the project\'s sources, checks the program, writes files in its own copy, and the Assembler takes them when the run has ended; safe mode only says', async ({ workDir: work, userData, app, page }) => {
  // the Recycle Bin is a folder of the profile: nothing goes in the user's
  const trash = join(userData, 'trash');
  await app.evaluate((_e, to) => {
    const req = (process as unknown as { mainModule: { require: (m: string) => any } }).mainModule.require; // eslint-disable-line @typescript-eslint/no-explicit-any
    const fs = req('node:fs'), path = req('node:path'), { shell } = req('electron');
    shell.trashItem = async (p: string) => { fs.mkdirSync(to, { recursive: true }); fs.renameSync(p, path.join(to, path.basename(p))); };
  }, trash);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('scripted');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  const dir = join(work, 'scripted');
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toBeVisible();
  await expect(page.locator('.scr-check')).toContainText('starts at $080e');
  const before = readFileSync(join(dir, 'main.asm'), 'utf8');

  await page.locator('.main-tabs').getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor:visible');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run:visible').click();

  await test.step('the template checks the project: its files, the program, its names', async () => {
    await templateFolder(page, 'JavaScript');
    await page.getByRole('button', { name: 'Add the template Check the Assembler project to the project' }).click();
    await expect(page.getByRole('option', { name: 'asm_check' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('the Assembler project scripted: 1 source, main main.asm, Kick Assembler', { timeout: 30_000 });
    await expect(printed).toContainText(/main\.asm: \d+ bytes at \$0801-\$[0-9a-f]{4}, starts at \$080e/);
    await expect(printed).toContainText(/start {15}\$080e {2}main\.asm line \d+/);
  });

  await test.step('a script of one\'s own: assembler. lists what it has; in safe mode what it would do is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('assembler.');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').first()).toHaveText('open');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const c = assembler.check();',
      'print(assembler.open, assembler.main, c.ok, hex(c.entry), assembler.sources.join());',
      'assembler.insert("main.asm", 1, "// by a script");',
      'assembler.write("lib/extra.asm", ".const EXTRA = 7\\n");',
      'assembler.write("data/four.bin", [1, 2, 3, 4]);',
      'print(assembler.check().ok, assembler.lines("main.asm")[0], assembler.assemble("* = $c000\\n lda #1\\n rts").size);',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('true main.asm true $080e main.asm\ntrue // by a script 3', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would do in the Assembler project' }).getByRole('listitem')).toHaveText([
      'new file: data/four.bin (4 bytes)', 'new file: lib/extra.asm (2 lines)', /^changed: main\.asm \(\d+ lines\)$/]);
    expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'lib', 'extra.asm'))).toBe(false);
  });

  await test.step('out of safe mode the Assembler takes the files: written to the folder, listed, the source changed in the editor', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /wrote 3 files \(data\/four\.bin, lib\/extra\.asm, main\.asm\)/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run did in the Assembler project' }).getByRole('listitem')).toHaveCount(3);
    await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n')[0].trim(), { timeout: 15_000 }).toBe('// by a script');
    expect(readFileSync(join(dir, 'lib', 'extra.asm'), 'utf8')).toBe('.const EXTRA = 7\n');
    expect([...readFileSync(join(dir, 'data', 'four.bin'))]).toEqual([1, 2, 3, 4]);
    await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
    await expect(tree(page).getByRole('treeitem', { name: 'lib' })).toBeVisible();
    await expect(tree(page).getByRole('treeitem', { name: 'data' })).toBeVisible();
    await expect.poll(() => editorText(page)).toContain('// by a script');
    await expect(page.locator('.scr-check')).toContainText('starts at $080e');
  });

  await test.step('a file removed and one renamed, another main file, its line shown, and the build asked for', async () => {
    const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
    const builds = !!kickJar && existsSync(kickJar);
    await page.locator('.main-tabs').getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'assembler.remove("data/four.bin");',
      'assembler.rename("lib/extra.asm", "lib/consts.asm");',
      'assembler.write("other.asm", "#import \\"lib/consts.asm\\"\\n* = $1000\\nstart: lda #EXTRA\\n rts\\n");',
      'assembler.setMain("other.asm");',
      'const c = assembler.check();',
      'print(assembler.main, c.ok, hex(c.entry), c.size, assembler.has("data/four.bin"), assembler.sources.join());',
      'assembler.show("other.asm", 3);',
      ...(builds ? ['assembler.build();'] : []),
    ].join('\n') + '\n');
    await runIt();
    await expect(printed).toHaveText('other.asm true $1000 3 false lib/consts.asm,main.asm,other.asm', { timeout: 30_000 });
    await expect(toast(page, /wrote 2 files \(lib\/consts\.asm, other\.asm\), put 2 files in the Recycle Bin, made other\.asm the main file/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => existsSync(join(dir, 'other.asm')) && existsSync(join(dir, 'lib', 'consts.asm')) && !existsSync(join(dir, 'lib', 'extra.asm')) && !existsSync(join(dir, 'data', 'four.bin'))).toBe(true);
    expect([existsSync(join(trash, 'four.bin')), existsSync(join(trash, 'extra.asm'))]).toEqual([true, true]);
    await expect.poll(() => JSON.parse(readFileSync(join(dir, 'scripted.mimir'), 'utf8')).asm.main, { timeout: 15_000 }).toBe('other.asm');
    // the line it asked to see is shown in the Assembler
    await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
    await expect(shownTab(page)).toHaveAccessibleName('other.asm');
    await expect.poll(() => editorText(page)).toContain('start: lda #EXTRA');
    await expect(page.locator('.scr-check')).toContainText('starts at $1000');
    if (builds) {
      await expect(page.locator('.scr-run-stat')).toContainText('Built other.prg', { timeout: 60_000 });
      const prg = readFileSync(join(dir, 'out', 'other.prg'));
      expect([...prg]).toEqual([0x00, 0x10, 0xa9, 0x07, 0x60]);
    }
  });
});

test('a JavaScript script has a debugger: a session steps the project\'s program to a breakpoint by file and line, and the Assembler\'s own breakpoints are set and its Debug started when the run has ended; safe mode only says', async ({ workDir: work, app, page }) => {
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('stepped');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(tree(page).getByRole('treeitem', { name: 'main.asm' })).toBeVisible();
  await expect(page.locator('.scr-check')).toContainText('starts at $080e');
  // a program to step through in the new project's empty main.asm (written outside the app: the editor takes it)
  writeFileSync(join(work, 'stepped', 'main.asm'), [
    '// stepped: a C64 program, built with Kick Assembler', '// the border and the background black, then back to BASIC', '',
    'BasicUpstart2(start)', '', 'start:', '        lda #0', '        sta $d020', '        sta $d021', '        rts', ''].join('\n'));
  await expect.poll(() => editorText(page)).toContain('sta $d021');
  await expect(page.locator('.scr-check')).toContainText('starts at $080e');

  await page.locator('.main-tabs').getByRole('tab', { name: 'Scripts' }).click();
  const editor = page.locator('.scr-editor:visible');
  const printed = page.getByLabel('What the run printed');
  const runIt = () => page.locator('button.scr-run:visible').click();

  await test.step('the template traces the program: each instruction with its line', async () => {
    await templateFolder(page, 'JavaScript');
    await page.getByRole('button', { name: 'Add the template Step through code to the project' }).click();
    await expect(page.getByRole('option', { name: 'debug_trace' })).toHaveAttribute('aria-selected', 'true');
    await runIt();
    await expect(printed).toContainText('Started at $080e start (main.asm line 7)', { timeout: 30_000 });
    await expect(printed).toContainText(/\$080e {2}a9 00 +lda #\$00 +A \$00 X \$00 Y \$00 SP \$fd nvdIZc {2}main\.asm:7/);
    await expect(printed).toContainText(/8d 20 d0 {2}sta \S+ +A \$00 .* main\.asm:8/);
  });

  await test.step('a script of one\'s own: debug. lists what it has; a session runs to a line, and in safe mode the Assembler\'s debugger is only said', async () => {
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('debug.');
    // (the list is longer than the box shows)
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').first()).toHaveText('start');
    for (const name of ['c64', 'live', 'project', 'assembler', 'breakpoints', 'machine']) await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const d = debug.start();',
      'd.breakAt("main.asm", 9);',
      'const s = d.run();',
      'print(debug.assembler, debug.breakpoints.length, s.why, s.line.line, d.next, d.instructions, hex(d.pc));',
      'print(d.run().why, d.ended);',
      'debug.addBreakpoint("main.asm", 9);',
      'debug.open({ go: true });',
    ].join('\n') + '\n');
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('true 0 breakpoint 9 sta VIC_BG_COLOR0 2 $0813\nended rts', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would ask the debugger' }).getByRole('listitem')).toHaveText([
      'breakpoints: main.asm line 9', 'Debug started, run to the first breakpoint']);
  });

  await test.step('out of safe mode the Assembler has the breakpoint and its Debug stops there', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(toast(page, /set a breakpoint in the Assembler/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toHaveCount(2);
    await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
    await expect(page.locator('.scr-editor:visible .scr-bp')).toHaveCount(1);
    await expect(page.getByRole('complementary', { name: 'Debugger' })).toContainText('Stopped at the breakpoint on main.asm line 9', { timeout: 30_000 });
  });

  await test.step('the Assembler\'s debugger as it stands is read by a script, and does what it is told when the run has ended', async () => {
    await page.locator('.main-tabs').getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const l = debug.live;',
      'print(l.on, l.project, debug.project, hex(l.pc), l.line.file, l.line.line, l.next, l.a, l.trace(1)[0].text, l.ran("start"), l.coverage().length);',
      'l.set("a", 5);',
      'l.step();',
      'l.runTo("main.asm", 10);',
    ].join('\n') + '\n');
    await runIt();
    await expect(printed).toHaveText(/^true assembler assembler \$0813 main\.asm 9 sta VIC_BG_COLOR0 0 sta \S+ true 1$/, { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toHaveText(['the debugger: A = $05, then step, then run to main.asm line 10']);
    await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
    const dbg = page.getByRole('complementary', { name: 'Debugger' });
    await expect(dbg).toContainText('main.asm line 10', { timeout: 30_000 });
    await expect(dbg).toContainText('$05');
  });
});

test('Import in an Assembler project: a PNG made sprites with a source that loads them, VICE labels as constants, a hex dump as a file and a source, a program disassembled, a file picked off a D64 with its source at its address', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'imp'), src = join(work, 'imp-from');
  mkdirSync(dir); mkdirSync(src);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the files outside the project: a PNG of two sprites (the first's top row white, the second's left column), a
  // program's VICE labels (one the program has: start), a hex dump, and a program
  const png = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 24; cv.height = 42;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#000000'; g.fillRect(0, 0, 24, 42);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 24, 1); g.fillRect(0, 21, 1, 21);
    return cv.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(join(src, 'ship.png'), Buffer.from(png, 'base64'));
  writeFileSync(join(src, 'game.vs'), 'al C:0810 .start\nal C:c000 .irq\n');
  writeFileSync(join(src, 'table.txt'), 'c100  01 02 03 04\n');
  writeFileSync(join(src, 'raster-demo.prg'), readFileSync(join(repoDir, 'fixtures/prg/raster-demo.prg')));

  const dialog = page.getByRole('dialog', { name: 'Import' });
  const row = (name: string) => dialog.getByRole('listitem', { name, exact: true });
  const detail = dialog.getByLabel('The file chosen');
  await page.getByRole('button', { name: 'Import…' }).click();
  await stubDialogs(app, { open: ['ship.png', 'game.vs', 'table.txt', 'raster-demo.prg'].map(f => join(src, f)) });
  await dialog.getByRole('button', { name: 'Files…' }).click();
  await expect(row('ship.png')).toContainText('a picture, 24×42');
  // the dialog's filters: Windows opens it with a named one whatever the order, so the first has sources too
  const filters = await app.evaluate(() => {
    const all = (globalThis as unknown as { dialogOptions?: { title?: string; filters?: { name: string; extensions: string[] }[] }[] }).dialogOptions ?? [];
    return all.filter(o => o.title === 'Choose files to import into the project').pop()?.filters ?? [];
  });
  expect(filters[0].extensions).toEqual(expect.arrayContaining(['asm', 's', 'inc', 'prg', 'd64', 'png', 'sid', 'vs', 'txt', 'bin']));
  expect(filters[1]).toMatchObject({ name: expect.stringMatching(/^Sources/), extensions: expect.arrayContaining(['asm', 's', 'inc']) });
  expect(filters[filters.length - 1]).toEqual({ name: 'All files', extensions: ['*'] });
  await expect(row('game.vs')).toContainText('2 labels');
  await expect(row('table.txt')).toContainText('a hex dump, 4 bytes for $c100-$c103');
  await expect(row('raster-demo.prg')).toContainText('a program, $0801');

  // the PNG: sprites (its size says so), with a source that loads them, drawn in the dialog
  await row('ship.png').click();
  await expect(detail.getByLabel('As')).toHaveValue('sprites');
  await expect(detail.getByRole('radiogroup', { name: 'A source' }).getByLabel('One that loads the file (.import binary)')).toBeChecked();
  await expect(detail.locator('canvas')).toHaveCount(1);
  await expect(row('ship.png')).toContainText('→ sprites/ship.spr + 1');
  await shot(page, '38-asm-import-png');
  // the labels: start is the program's already
  await row('game.vs').click();
  await expect(detail.getByRole('note')).toContainText('1 of its names the program has already');
  // the program disassembled: its source in a folder of its own, which assembles to the same bytes
  await row('raster-demo.prg').click();
  await detail.getByLabel('As').selectOption({ label: 'Disassembled into a source (.asm): code, labels and blocks' });
  await expect(detail.getByRole('note')).toContainText('it assembles to the same bytes again', { timeout: 30_000 });
  await expect(row('raster-demo.prg')).toContainText('→ raster-demo/');

  // a disk image: its files listed under it; the demo and the notes left out, the sprite at $c000 with a source
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
  await dialog.getByRole('button', { name: 'A disk or tape image…' }).click();
  await expect(row('mimir-demo.d64')).toContainText('its files, 3 of 3 below');
  await dialog.getByLabel('Import RASTER DEMO.prg').uncheck();
  await dialog.getByLabel('Import NOTES.seq').uncheck();
  await row('SPRITE.prg').click();
  await detail.getByRole('radiogroup', { name: 'A source' }).getByLabel('One that loads the file (.import binary)').check();
  await expect(detail.getByLabel('Address')).toHaveValue('$c000');
  await expect(detail.getByLabel('The source')).toContainText('* = $c000 "SPRITE"');
  // the sources made put in the program, an #import each at the end of main.asm (not the disassembled program's)
  const inMain = dialog.getByRole('checkbox', { name: /^Put the 4 sources in the program: #import lines at the end of main\.asm/ });
  await expect(inMain).toBeChecked();
  await expect(dialog).toContainText('(ship.asm, game.asm, table.asm, SPRITE.asm; those it imports already are left out)');
  await shot(page, '38-asm-import-disk');
  await dialog.getByRole('button', { name: /^Import \d+ files$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, /^Imported \d+ files into the project; main\.asm imports them at its end: #import "ship\.asm", #import "game\.asm", #import "table\.asm", #import "SPRITE\.asm"/)).toBeVisible();

  // what is in the folder
  const spr = readFileSync(join(dir, 'sprites', 'ship.spr'));
  expect(spr.length).toBe(128);
  expect([...spr.subarray(0, 3)]).toEqual([0xff, 0xff, 0xff]);
  expect([...spr.subarray(64, 67)]).toEqual([0x80, 0, 0]);
  expect(readFileSync(join(dir, 'ship.asm'), 'utf8')).toContain('.import binary "sprites/ship.spr", 0, 128');
  const consts = readFileSync(join(dir, 'game.asm'), 'utf8');
  expect(consts).toContain('.label irq');
  expect(consts).toMatch(/\/\/ \.label start += \$0810 +\(the program has start already\)/);
  expect([...readFileSync(join(dir, 'data', 'table.bin'))]).toEqual([1, 2, 3, 4]);
  expect(readFileSync(join(dir, 'table.asm'), 'utf8')).toContain('* = $c100 "table"');
  expect(readdirSync(join(dir, 'raster-demo')).some(f => /\.asm$/.test(f))).toBe(true);
  expect(existsSync(join(dir, 'data', 'RASTER DEMO.prg'))).toBe(false);
  expect(readFileSync(join(dir, 'SPRITE.asm'), 'utf8')).toContain('.import binary "data/SPRITE.prg", 2');
  // main.asm imports them at its end (written as typing is), and the program with them assembles
  await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8')).toBe('BasicUpstart2(start)\nstart:\n  rts\n\n#import "ship.asm"\n#import "game.asm"\n#import "table.asm"\n#import "SPRITE.asm"\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the first source made is shown; the list has the new files
  await expect(tree(page).getByRole('treeitem', { name: 'ship.asm' })).toBeVisible();
  await expect.poll(() => editorText(page)).toContain('// @block sprite');

  // Import here… on a folder of the list: into it
  await tree(page).getByRole('treeitem', { name: 'sprites' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Import here…' }).click();
  await expect(dialog.getByLabel('Into')).toHaveValue('sprites');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
});

/** a D64's files as its directory lists them: name, type and bytes (its sectors' chains followed) */
const d64Files = (img: Buffer) => {
  const off = (t: number, s: number) => { let n = 0; for (let k = 1; k < t; k++) n += k <= 17 ? 21 : k <= 24 ? 19 : k <= 30 ? 18 : 17; return (n + s) * 256; };
  const out: { name: string; type: string; bytes: number[] }[] = [];
  for (let t = 18, s = 1; t; ) {
    const o = off(t, s);
    for (let e = 0; e < 8; e++) {
      const p = o + e * 32, kind = img[p + 2];
      if (!(kind & 0x80)) continue;
      const name = String.fromCharCode(...img.subarray(p + 5, p + 21)).replace(/\xa0+$/, '');
      const bytes: number[] = [];
      for (let ft = img[p + 3], fs = img[p + 4]; ft; ) {
        const q = off(ft, fs), nt = img[q], ns = img[q + 1];
        bytes.push(...img.subarray(q + 2, nt ? q + 256 : q + ns + 1));
        ft = nt; fs = ns;
      }
      out.push({ name, type: ['DEL', 'SEQ', 'PRG', 'USR', 'REL'][kind & 7], bytes });
    }
    [t, s] = [img[o], img[o + 1]];
  }
  return out;
};

test('Export to a disk image in an Assembler project: the program built, a data file after the address the program has it at, another after one typed in, a .sid\'s music, in the order chosen, with their names', async ({ workDir: work, page, app }) => {
  const kickJar = (await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string }> } }).kr.getSettings())).kickJar;
  test.skip(!kickJar || !existsSync(kickJar), 'KickAss.jar is not installed here');
  const dir = join(work, 'diskexp');
  mkdirSync(join(dir, 'data'), { recursive: true });
  mkdirSync(join(dir, 'music'));
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n* = $3000 "table"\n  .import binary "data/table.bin"\n');
  writeFileSync(join(dir, 'data', 'table.bin'), Buffer.from([9, 8, 7, 6, 5]));
  const level = Buffer.from(Array.from({ length: 300 }, (_, i) => i & 0xff));
  writeFileSync(join(dir, 'data', 'level.bin'), level);
  writeFileSync(join(dir, 'music', 'tune.sid'), psid(0x1000, [0x60, 0x60, 0x60, 0x60], 'Tune'));
  writeFileSync(join(dir, 'readme.txt'), 'hello\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');

  const dialog = page.getByRole('dialog', { name: 'Export to a disk image' });
  await page.getByRole('button', { name: 'Export to a disk image…' }).click();
  await expect(dialog.getByLabel('Disk name')).toHaveValue('MAIN');
  await expect(dialog.getByLabel('On the disk: the program')).toBeChecked();
  await expect(dialog.getByLabel('Name of the program')).toHaveValue('MAIN');
  // the sources and texts are listed only when asked
  await expect(dialog.getByRole('listitem', { name: 'readme.txt' })).toHaveCount(0);
  // the table where the program has it, the level after an address typed in, the tune's music at its address
  await dialog.getByLabel('On the disk: data/table.bin').check();
  await expect(dialog.getByLabel('Bytes of data/table.bin')).toHaveValue('load');
  await expect(dialog.getByLabel('Load address of data/table.bin')).toHaveValue('$3000');
  await dialog.getByLabel('On the disk: data/level.bin').check();
  await expect(dialog.getByLabel('Type of data/level.bin')).toHaveValue('SEQ');
  await dialog.getByLabel('Bytes of data/level.bin').selectOption('load');
  await dialog.getByLabel('Load address of data/level.bin').fill('$c000');
  await dialog.getByLabel('Type of data/level.bin').selectOption('PRG');
  await dialog.getByLabel('Name of data/level.bin').fill('level 1');
  await dialog.getByLabel('On the disk: music/tune.sid').check();
  await expect(dialog.getByLabel('Bytes of music/tune.sid')).toHaveValue('music');
  // (it is for one SID, which every C64 has: nothing is said)
  await expect(dialog.getByRole('note')).toHaveCount(0);
  // (the tune before the level)
  await dialog.getByRole('button', { name: 'Up: music/tune.sid' }).click();
  // a name twice is said
  await dialog.getByLabel('Name of music/tune.sid').fill('TABLE');
  await expect(dialog.getByRole('status')).toContainText('another file has that name');
  await expect(dialog.getByRole('button', { name: 'Make the disk' })).toBeDisabled();
  await dialog.getByLabel('Name of music/tune.sid').fill('TUNE');
  await expect(dialog.getByRole('status')).toContainText(/^4 files, \d+ blocks: \d+ of 664 blocks free/);
  await shot(page, '39-asm-disk');
  await dialog.getByRole('button', { name: 'Make the disk' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, 'Made out/main.d64: 4 files (MAIN, TABLE, TUNE, LEVEL 1)')).toBeVisible();

  // the disk: the program as KickAss.jar built it first, then the others in their order
  const files = d64Files(readFileSync(join(dir, 'out', 'main.d64')));
  expect(files.map(f => [f.name, f.type])).toEqual([['MAIN', 'PRG'], ['TABLE', 'PRG'], ['TUNE', 'PRG'], ['LEVEL 1', 'PRG']]);
  expect(files[0].bytes).toEqual([...readFileSync(join(dir, 'out', 'main.prg'))]);
  expect(files[1].bytes).toEqual([0x00, 0x30, 9, 8, 7, 6, 5]);
  expect(files[2].bytes).toEqual([0x00, 0x10, 0x60, 0x60, 0x60, 0x60]);
  expect(files[3].bytes).toEqual([0x00, 0xc0, ...level]);
  await tree(page).getByRole('treeitem', { name: 'out' }).click();
  await expect(tree(page).getByRole('treeitem', { name: 'main.d64' })).toBeVisible();

  // a file's menu: Put on a disk image…, that file ticked with the program
  await tree(page).getByRole('treeitem', { name: 'data' }).click();
  await tree(page).getByRole('treeitem', { name: 'level.bin' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Put on a disk image…' }).click();
  await expect(dialog.getByLabel('On the disk: data/level.bin')).toBeChecked();
  await expect(dialog.getByLabel('On the disk: the program')).toBeChecked();
  await expect(dialog.getByLabel('On the disk: data/table.bin')).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
});

test('the Inspector follows the caret in the Assembler: a line of a sprite block shows the block with its preview, a code line the code, a block\'s mark the block after it', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'insp');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '        lda #1', '        sta $d020', '        rts', '', '* = $2000 "sprite"', '// @block sprite', 'sprite:', '        .byte $ff, $ff, $ff', '        .fill 61, 0', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const insp = page.locator('.inspector'), block = insp.locator('.insp-asm');
  // (a line by its text: Monaco's view lines are not always in the DOM in their order; its spaces are no-break ones)
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });

  // a line of the sprite block (its .byte line is drawn as the sprite in the editor: the .fill after it): the block,
  // its range, the line, its preview
  await line(/\.fill\s61/).click();
  await expect(block.locator('.pill')).toHaveText('Sprites');
  await expect(block).toContainText('$2000–$203f');
  await expect(block).toContainText('main.asm line 11');
  // (a window as narrow as the test's has the Inspector as a drawer: opened, a click in the editor folds it again)
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  if (await rail.isVisible()) await rail.click();
  await expect(insp.getByLabel('sprite preview')).toBeVisible();
  await shot(page, '40-asm-inspector');
  // a code line: the code, at that line
  await line(/sta\s\$d020/).click();
  await expect(block.locator('.pill')).toHaveText('Code');
  await expect(block).toContainText('main.asm line 4');
  // the block's mark (a line that writes nothing): the block after it
  await line(/@block\ssprite/).click();
  await expect(block.locator('.pill')).toHaveText('Sprites');
  await expect(block).toContainText('main.asm line 10');
  // a line of code again: the cursor follows on
  await line(/lda\s#1/).click();
  await expect(block.locator('.pill')).toHaveText('Code');
  await expect(block).toContainText('main.asm line 3');
});

test('the Inspector\'s Type in the Assembler: data lines given a type get a mark around them, a mark\'s type changes its word, Multicolor says multicolor or hires in it, Code takes it away, one step to undo', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'itype');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #1', '        rts', '', 'table:', '        .byte 1, 2, 3, 4', '        .byte 5, 6, 7, 8', '', '* = $2000 "sprite"', '// @block sprite', 'sprite: .fill 64, $55', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const insp = page.locator('.inspector'), block = insp.locator('.insp-asm'), type = block.getByRole('combobox', { name: 'Type' });
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if (await rail.isVisible()) await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');

  // the .byte lines (code, with no mark): the label and both lines get a data mark around them
  await line(/\.byte\s1,/).click();
  await openInspector();
  await expect(block.locator('.pill')).toHaveText('Code');
  await expect(type).toHaveValue('code');
  await expect(block).toContainText('main.asm lines 5–7: a type puts // @block … and // @end around them.');
  await type.selectOption({ label: 'Bytes (.byte)' });
  await expect.poll(disk).toContain('\n// @block data\ntable:\n        .byte 1, 2, 3, 4\n        .byte 5, 6, 7, 8\n// @end\n');
  await expect(toast(page, 'main.asm lines 5–7 are data now: // @block data … // @end around them')).toBeVisible();
  await expect(block.locator('.pill')).toHaveText('Data');
  await expect(type).toHaveValue('bytes');
  // (the caret's line moved one down with the mark put above it: the cursor goes with it once the check is done)
  await expect(block).toContainText('main.asm line 7');
  await shot(page, '41-asm-inspector-type');

  // the sprite block multicolour: its mark says so (the preview's Multicolor, as in the re-assembler)
  await line(/sprite:\s\.fill/).click();
  await openInspector();
  await expect(type).toHaveValue('sprite');
  const mc = insp.getByRole('checkbox', { name: 'Multicolor' });
  await expect(mc).not.toBeChecked();
  await mc.click();
  await expect.poll(disk).toContain('\n// @block sprite multicolor\nsprite: .fill 64, $55\n');
  await expect(mc).toBeChecked();
  await expect(toast(page, 'The block is drawn multicolour: main.asm line 12 (// @block sprite multicolor)')).toBeVisible();
  await shot(page, '42-asm-inspector-mc');
  // made a charset: its mark's word, multicolour kept
  await type.selectOption({ label: 'Charset' });
  await expect.poll(disk).toContain('\n// @block charset multicolor\nsprite: .fill 64, $55\n// @end\n');
  await expect(block.locator('.pill')).toHaveText('Charset');
  await expect(mc).toBeChecked();
  // hires, then as the VIC registers say (neither word)
  await mc.click();
  await expect.poll(disk).toContain('\n// @block charset hires\nsprite:');
  await expect(mc).not.toBeChecked();
  await insp.getByRole('button', { name: 'as the VIC registers say' }).click();
  await expect.poll(disk).toContain('\n// @block charset\nsprite: .fill 64, $55\n// @end\n');
  // Code: the mark taken away
  await type.selectOption({ label: 'Code (no mark)' });
  await expect.poll(disk).toContain('* = $2000 "sprite"\nsprite: .fill 64, $55\n');
  expect(disk()).not.toContain('@block charset');
  await expect(block.locator('.pill')).toHaveText('Code');
  // one step to undo in the editor: the mark back
  await line(/sprite:\s\.fill/).click();
  await page.keyboard.press('Control+z');
  await expect.poll(disk).toContain('\n// @block charset\nsprite: .fill 64, $55\n// @end\n');
});

test('the Inspector\'s Sprites and Chars in the Assembler: + puts an empty sprite after the last, − takes the last away (two clicks right after each other both count), a number typed, one step to undo each', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'icount');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #1', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $55', '        .fill 64, $aa', '// @end', '', '* = $3000 "chars"', '// @block charset', 'font:   .byte 1, 2, 3, 4, 5, 6, 7, 8', '        .byte 9, 10, 11, 12, 13, 14, 15, 16', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const insp = page.locator('.inspector'), block = insp.locator('.insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if (await rail.isVisible()) await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const sprites = block.getByRole('textbox', { name: 'Sprites' }), more = block.getByRole('button', { name: 'One sprite more' }), less = block.getByRole('button', { name: 'One sprite less' });

  // the sprite block: two sprites; + puts an empty one after the last, as Insert block writes a sprite
  await line(/ship:\s+\.fill/).click();
  await openInspector();
  await expect(sprites).toHaveValue('2');
  await more.click();
  await expect.poll(disk).toContain('        .fill 64, $aa\n        // sprite 2 of 3: 24×21\n        .byte %00000000, %00000000, %00000000\n');
  await expect(toast(page, 'main.asm: 3 sprites in the block now ($2000–$20bf), an empty sprite after the last')).toBeVisible();
  await expect(sprites).toHaveValue('3');
  // (the window's analysis has the block's new size: the Inspector's range)
  await expect(block).toContainText('192 bytes');
  await block.locator('.insp-asm-count').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot(page, '42b-asm-inspector-count');
  // − twice, the second click before the check has the first: both are made
  await less.click();
  await less.click();
  await expect.poll(disk).toContain('ship:   .fill 64, $55\n// @end\n');
  await expect(sprites).toHaveValue('1');
  await expect(less).toBeDisabled();
  // a number typed: as many
  await sprites.fill('4');
  await sprites.press('Enter');
  await expect.poll(disk).toContain('        // sprite 3 of 4: 24×21\n');
  await expect(sprites).toHaveValue('4');
  await expect(block).toContainText('256 bytes');
  // one step to undo: one sprite again
  await line(/ship:\s+\.fill/).click();
  await page.keyboard.press('Control+z');
  await expect.poll(disk).toContain('ship:   .fill 64, $55\n// @end\n');
  // (the click in the editor folded the Inspector's drawer in a window as narrow as the test's)
  await openInspector();
  await expect(sprites).toHaveValue('1');

  // the charset: two chars, one a line; − takes the last line away (its .byte lines are drawn as a picture: the caret
  // on its mark, which shows the block after it)
  await line(/@block\scharset/).click();
  await openInspector();
  const chars = block.getByRole('textbox', { name: 'Chars' });
  await expect(chars).toHaveValue('2');
  await expect(sprites).toHaveCount(0);
  await block.getByRole('button', { name: 'One char less' }).click();
  await expect.poll(disk).toContain('font:   .byte 1, 2, 3, 4, 5, 6, 7, 8\n// @end\n');
  await expect(chars).toHaveValue('1');
  // (a block of code has no count)
  await line(/lda\s#1/).click();
  await openInspector();
  await expect(block.locator('.pill')).toHaveText('Code');
  await expect(block.getByRole('combobox', { name: 'Type' })).toBeVisible();
  await expect(chars).toHaveCount(0);
});

test('the Inspector\'s Script in the Assembler: a sprite block given a new script is what it makes, as many sprites as an input says, one step to undo; No script keeps the sprites', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'iscript');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $55', '// @end', 'after:  .byte $aa', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const insp = page.locator('.inspector'), block = insp.locator('.insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  // (the rail opens and folds the drawer: a click only when it is folded)
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  // a sprite block with no script: the list has a new script to start from
  await line(/ship:\s+\.fill/).click();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', '');
  await expect(block.locator('.insp-asm-script')).toContainText('No script of the project or the library makes sprites yet');
  // a new script in JavaScript: the block calls it, and its lines are the 8 sprites it makes, under the block's label
  await pickScript(script, 'New script · JavaScript');
  await expect.poll(disk).toContain('* = $2000 "sprites"\n// @script sprites_script\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
  expect(disk()).toContain('// @block sprite\nship:\n        // sprites: sprite[frames] · the sprites, under the block\'s label\n        // sprite 0 of 8: 24×21\n');
  expect(disk()).toContain('        // sprite 7 of 8: 24×21\n');
  expect(disk()).toMatch(/\n\.const ship_count = \$08 +\/\/ count: number/);
  await expect(toast(page, 'Updated the block ship, made by the new script sprites_script: ship (8 sprites, 512 bytes)')).toBeVisible();
  // the Inspector: the script, how the block stands, its input with the script's own value; the count is the script's
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'sprites_script');
  await expect(state).toContainText('up to date');
  const frames = block.getByRole('textbox', { name: 'Input frames' });
  await expect(frames).toHaveValue('');
  await expect(frames).toHaveAttribute('placeholder', '8');
  await expect(block.getByRole('textbox', { name: 'Sprites' })).toBeDisabled();
  await expect(block.getByRole('combobox', { name: 'Type' })).toBeDisabled();
  // an input given another value: the script runs with it, and the block's lines shrink to 3 sprites
  await frames.fill('3');
  await frames.press('Enter');
  await expect.poll(disk).toContain('// @script sprites_script\n// @in  frames  = 3\n// @out sprites = ship\n');
  expect(disk()).toContain('        // sprite 2 of 3: 24×21\n');
  expect(disk()).not.toContain('sprite 3 of');
  expect(disk()).toMatch(/\n\.const ship_count = \$03 /);
  await openInspector();
  await expect(frames).toHaveValue('3');
  await expect(state).toContainText('up to date');
  await expect(block).toContainText('192 bytes');
  await block.locator('.insp-asm-script').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot(page, '42c-asm-inspector-script');
  // one step to undo: the 8 sprites again
  await line(/@block\ssprite/).click();
  await page.keyboard.press('Control+z');
  await expect.poll(disk).toContain('        // sprite 7 of 8: 24×21\n');
  expect(disk()).not.toContain('@in  frames');
  // No script: the sprites it made stay as lines of the source, the script block's own lines go
  await line(/@block\ssprite/).click();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'sprites_script');
  await block.getByRole('button', { name: 'No script', exact: true }).click();
  await expect.poll(disk).not.toContain('@script');
  expect(disk()).toContain('* = $2000 "sprites"\n        .align $40\n// @block sprite\nship:\n');
  expect(disk()).toContain('        // sprite 7 of 8: 24×21\n');
  expect(disk()).not.toMatch(/@out|@generated|@endscript/);
  await openInspector();
  await expect(script).toHaveAttribute('data-value', '');
  // the project's script is in the list now: given again, the block is its again
  await pickScript(script, 'sprites_script · JavaScript');
  await expect.poll(disk).toContain('// @script sprites_script\n');
});

test('the sprite animations in the Assembler\'s Inspector: one that moves a sprite keeps the one drawn in the block as ship_base and turns it; the star draws its own, and the same template is not added twice', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'ianim');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        rts', '', '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $55', '// @end', 'after:  .byte $aa', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  // the list has the eleven templates (the tenth inverts a sprite, the eleventh masks it) to start from, in JavaScript and in Python
  await line(/ship:\s+\.fill/).click();
  await openInspector();
  await expect(block.locator('.insp-asm-script')).toContainText('a template to start from is one ready made (11 animations, in JavaScript and Python, added to the project)');
  await expect((await openScriptPicker(script, 'Templates', 'JavaScript')).getByRole('option')).toHaveCount(11);
  await expect((await openScriptPicker(script, 'Templates', 'Python')).getByRole('option')).toHaveCount(11);
  await page.keyboard.press('Escape');
  await expect(scriptPicker(page)).toHaveCount(0);
  // turned round: the sprite drawn in the block is kept before it as ship_base, the script's source; its 16 frames are ship
  await pickScript(script, 'Sprite animation: sprite turned round · JavaScript');
  await expect.poll(disk).toContain('* = $2000 "sprites"\n// @block sprite\nship_base:   .fill 64, $55\n// @end\n\n// @script anim_rotate\n// @in  source  = ship_base\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
  expect(disk()).toContain('        // sprite 15 of 16: 24×21\n');
  expect(disk()).toMatch(/\n\.const ship_count = \$10 /);
  await expect(toast(page, 'Updated the block ship, made by the script anim_rotate (Sprite animation: sprite turned round) from the sprites drawn in it, kept as ship_base (draw in them and Run)')).toBeVisible();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'anim_rotate');
  await expect(state).toContainText('up to date');
  await expect(block.getByRole('textbox', { name: 'Input source' })).toHaveValue('ship_base');
  await expect(block.getByRole('textbox', { name: 'Input turn' })).toHaveAttribute('placeholder', '360');
  // the star draws its own: no source, ship_base stays where it is
  await pickScript(script, 'Sprite animation: spinning star · JavaScript');
  await expect.poll(disk).toContain('\n// @script anim_star\n// @out sprites = ship\n// @out count   = ship_count\n// @generated ');
  expect(disk()).toContain('ship_base:   .fill 64, $55\n');
  // back to turning, from its template: the project's anim_rotate again (not a copy), given ship_base again
  await openInspector();
  await pickScript(script, 'Sprite animation: sprite turned round · JavaScript');
  await expect.poll(disk).toContain('\n// @script anim_rotate\n// @in  source  = ship_base\n');
  await openInspector();
  // (in the window: the one that draws its own before the one that changes what it is given)
  await expect((await openScriptPicker(script, 'Your scripts')).getByRole('option')).toHaveText([/^anim_star.*draws sprites/, /^anim_rotate.*changes sprites/]);
  await page.keyboard.press('Escape');
  await expect(scriptPicker(page)).toHaveCount(0);
  await expect(state).toContainText('up to date');
});

test('Insert block in the Assembler: sprites made by an animation as they go in (Script, the window a script is chosen in) with its inputs typed there and its frames played before it goes in (that run used by Insert), the block and the script\'s lines one step to undo; a sprite of the library turned round by another, kept as its _base; the Inspector has the script', async ({ workDir: work, userData, app, page }) => {
  const dir = join(work, 'ibanim');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '', ''].join('\n'));
  // an arrow in the library, for the animation that turns a sprite round
  mkdirSync(join(userData, 'library', 'Sprites'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Sprites', 'arrow.spr'), Uint8Array.from({ length: 64 }, (_, i) => (i < 63 && i % 3 === 1 && i < 30 ? 0xff : 0)));
  // and a script of the library that rolls a die each run: a run used again says the same roll
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Scripts', 'dice.js'), ['// @in  frames:  byte = 2', '// @out sprites: sprite[frames]', '// @out count:   number', 'const { frames } = block.inputs;',
    'const roll = Math.floor(Math.random() * 1e9);', 'print("roll " + roll);', 'block.output("sprites", Array.from({ length: frames }, (_, f) => Array.from({ length: 64 }, (_, i) => (i === f ? 255 : roll & 255))));',
    'block.output("count", frames);', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const disk = () => readFileSync(file, 'utf8');
  const block = page.locator('.inspector .insp-asm');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  // sprites: Script opens the window a script is chosen in, as the Inspector's does: the eleven templates in JavaScript
  // and in Python among its templates, the library's script among Your scripts, and a new one at its foot
  const pick = dialog.getByRole('button', { name: 'Script', exact: true });
  await code.click();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await expect(dialog.getByRole('radio', { name: 'Sprites', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('group', { name: 'Made by a script' })).toContainText('None: the block is the sprites chosen below');
  await expect(pick).toHaveAttribute('data-value', '');
  const picker = await openScriptPicker(pick, 'Templates', 'Python');
  await expect(picker.getByRole('option')).toHaveCount(11);
  // (every one makes sprites: no categories beside the list and no heading over it, whatever the tab and the search)
  const noCategories = async () => {
    await expect(picker.getByRole('radiogroup', { name: 'Category' })).toHaveCount(0);
    await expect(picker.locator('.spk-head')).toHaveCount(0);
  };
  await noCategories();
  await picker.getByRole('searchbox').fill('star');
  await expect(picker.getByRole('option')).not.toHaveCount(11);
  await noCategories();
  await picker.getByRole('searchbox').fill('');
  await expect(picker.getByRole('button', { name: 'New script · Python', exact: true })).toBeVisible();
  await openScriptPicker(pick, 'Templates', 'JavaScript');
  await expect(picker.getByRole('option')).toHaveCount(11);
  await expect(picker.locator('[role="option"][data-name="anim_rotate"]')).toContainText('changes sprites');
  await openScriptPicker(pick, 'Your scripts');
  await expect(picker.locator('[role="option"][data-name="dice"]')).toHaveCount(1);
  await noCategories();
  // (the list has the width the categories had: from the window's left edge to the script described)
  const edges = await picker.locator('.spk-main').evaluate(m => { const r = (s: string) => m.querySelector(s)!.getBoundingClientRect(), b = m.getBoundingClientRect(); return [r('.spk-list').left - b.left, r('.spk-detail').left - r('.spk-list').right, b.right - r('.spk-detail').right]; });
  for (const e of edges) expect(Math.abs(e)).toBeLessThan(2);
  await shot(page, '13a-insert-animations-list');
  // the star draws its own: nothing to choose of the block's bytes, the block named for it
  await pickScript(pick, 'Sprite animation: spinning star · JavaScript');
  await expect(pick).toHaveAttribute('data-value', 'anim_star');
  await expect(pick).toContainText('Spinning star');
  await expect(dialog.getByLabel('About the script')).toContainText('It makes the block\'s sprites, as many as it makes. Its inputs are below');
  await expect(dialog.getByRole('radiogroup', { name: 'Its bytes' })).toHaveCount(0);
  await expect(dialog.getByLabel('Name')).toHaveValue('star');
  await expect(dialog.getByLabel('The lines')).toContainText('as a block of the script anim_star, which writes its lines when it goes in: as many sprites as it makes, under the label star');
  // its inputs: a field each, the script's own value in grey, read as the block reads them
  const ins = dialog.getByRole('group', { name: 'The script\'s inputs' });
  // (frames, points, inner, radius, filled; and before and join, for the sprites made before it in a series)
  await expect(ins.getByRole('textbox')).toHaveCount(5);
  // (filled and join are one of a few: lists, the script's own value first)
  await expect(ins.getByRole('combobox', { name: 'Input filled', exact: true }).locator('option')).toHaveText(["true (the script's own)", 'true', 'false', 'Another value…']);
  await expect(ins.getByRole('combobox', { name: 'Input join', exact: true })).toHaveValue('');
  await expect(ins.getByRole('textbox', { name: 'Input frames' })).toHaveAttribute('placeholder', '16');
  await expect(ins.getByLabel('Input frames reads')).toContainText('the script\'s own');
  // what it makes, before it goes in: the script run, its frames played as the Inspector plays them
  const made = dialog.getByRole('group', { name: 'What the script makes' }), frames = made.getByRole('group', { name: 'The script\'s frames' });
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('It makes 16 frames', { timeout: 15_000 });
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText(/^Frame \d+ of 16$/);
  // nothing moves as it plays: the speed is where it was beside Frame 9 of 16 and Frame 10 of 16
  await frames.getByRole('button', { name: 'Pause' }).click();
  const next = frames.getByRole('button', { name: 'Next frame' }), speedX = async () => (await frames.getByRole('combobox', { name: 'Speed' }).boundingBox())!.x;
  const from = Number((await frames.getByRole('status', { name: 'The frame shown' }).textContent())!.match(/Frame (\d+)/)![1]);
  for (let i = (9 - from + 16) % 16; i > 0; i--) await next.click();
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText('Frame 9 of 16');
  const x9 = await speedX();
  await next.click();
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText('Frame 10 of 16');
  expect(await speedX()).toBe(x9);
  const tall = (await made.boundingBox())!.height;
  // a value it cannot read keeps it out, and nothing is run
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('300');
  await expect(dialog.getByRole('alert')).toContainText('the input frames');
  await expect(dialog.getByRole('button', { name: 'Insert', exact: true })).toBeDisabled();
  await expect(made.getByRole('status', { name: 'The preview' })).toHaveText('Its frames are shown here once its inputs can be read.');
  // the player stays, with no frame (a black picture, its buttons off), as high as with them: nothing under it moves
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText('Frame –');
  await expect(frames.getByRole('button', { name: 'Next frame' })).toBeDisabled();
  expect((await made.boundingBox())!.height).toBe(tall);
  // arithmetic, as in the Inspector
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('2*3');
  await ins.getByRole('textbox', { name: 'Input points' }).fill('7');
  await expect(ins.getByLabel('Input frames reads')).toContainText('6');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  // the frames follow: six of a star of seven points, stepped one at a time when paused
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('It makes 6 frames', { timeout: 15_000 });
  await frames.getByRole('button', { name: 'Pause' }).click();
  const at = Number((await frames.getByRole('status', { name: 'The frame shown' }).textContent())!.match(/Frame (\d+)/)![1]);
  await frames.getByRole('button', { name: 'Next frame' }).click();
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText(`Frame ${at % 6 + 1} of 6`);
  await shot(page, '13b-insert-sprite-animation');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(disk, { timeout: 15_000 }).toContain('\n// @script anim_star\n// @in  frames  = 2*3\n// @in  points  = 7\n// @out sprites = star\n// @out count   = star_count\n// @generated ');
  expect(disk()).toContain('        // sprite 5 of 6: 24×21\n');
  expect(disk()).toMatch(/\n\.const star_count = \$06 /);
  await expect(toast(page, 'Inserted the block star, made by the script anim_star (Sprite animation: spinning star)')).toBeVisible();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // the caret is on its sprites: the Inspector has the block's script, up to date
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'anim_star');
  await expect(state).toContainText('up to date');
  await expect(block.getByRole('textbox', { name: 'Input frames' })).toHaveValue('2*3');
  // one step to undo: the block goes with the script's lines
  await page.locator('.scr-editor .inputarea').first().focus();
  await page.keyboard.press('Control+z');
  await expect.poll(disk).not.toContain('@block sprite');
  expect(disk()).not.toContain('@script');

  // turned round: it moves the sprite the block is given, the library's arrow, kept before it as arrow_base
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await pickScript(pick, 'Sprite animation: sprite turned round · JavaScript');
  await expect(dialog.getByLabel('About the script')).toContainText('It moves the sprites the block is given below');
  await dialog.getByRole('radio', { name: 'From the library' }).check();
  await dialog.getByRole('option', { name: /arrow/ }).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('arrow');
  await expect(dialog.getByRole('radiogroup', { name: 'Written as' })).toHaveCount(0);
  // its inputs: not the sprite it moves or its multicolour, which are the block's
  await expect(ins.getByRole('textbox', { name: 'Input source' })).toHaveCount(0);
  await expect(ins.getByLabel('Input multicolor', { exact: true })).toHaveCount(0);
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('4');
  await ins.getByRole('textbox', { name: 'Input turn' }).fill('180');
  // its frames are the library's arrow turned round
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('It makes 4 frames', { timeout: 15_000 });
  await shot(page, '13c-insert-sprite-turned');
  // Insert while the preview runs again: it is stopped, and the block's own run follows
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('3');
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('4');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect.poll(disk, { timeout: 15_000 }).toContain('\n// @block sprite hires\narrow_base:\n');
  expect(disk()).toContain('\n// @script anim_rotate\n// @in  source  = arrow_base\n// @in  frames  = 4\n// @in  turn    = 180\n// @out sprites = arrow\n// @out count   = arrow_count\n// @generated ');
  expect(disk()).toMatch(/\n\.const arrow_count = \$04 /);
  await expect(toast(page, 'Inserted the block arrow, made by the script anim_rotate (Sprite animation: sprite turned round) from the sprites drawn in it, kept as arrow_base')).toBeVisible();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'anim_rotate');
  await expect(block.getByRole('textbox', { name: 'Input source' })).toHaveValue('arrow_base');
  await expect(state).toContainText('up to date');

  // a screen: its frames drawn in the colours it gives them, a colour RAM each
  await page.getByRole('button', { name: 'Insert block' }).click();
  await dialog.getByRole('radio', { name: 'Screen', exact: true }).click();
  await pickScript(pick, 'Screen animation: plasma · JavaScript');
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('2');
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('It makes 2 frames, ', { timeout: 15_000 });
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('of colours');
  await expect(frames.getByRole('status', { name: 'The frame shown' })).toHaveText(/^Frame [12] of 2$/);
  await shot(page, '13d-insert-screen-plasma');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);

  // Insert uses the preview's run: the script is not run again (the roll it printed is the one the preview had)
  await page.getByRole('button', { name: 'Insert block' }).click();
  await dialog.getByRole('radio', { name: 'Sprites', exact: true }).click();
  await pickScript(pick, 'dice · JavaScript');
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('The script says: roll ', { timeout: 15_000 });
  const roll = (await made.getByRole('status', { name: 'The preview' }).textContent())!.match(/roll (\d+)/)![1];
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(toast(page, `The script printed: roll ${roll}`)).toBeVisible({ timeout: 15_000 });
  await expect.poll(disk).toContain('\n// @script dice\n');
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'dice');
  await expect(state).toContainText('up to date');
  // a run with other inputs is not used: changed and Insert at once, the script runs with what is there now
  await page.getByRole('button', { name: 'Insert block' }).click();
  await pickScript(pick, 'dice · JavaScript');
  await expect(made.getByRole('status', { name: 'The preview' })).toContainText('The script says: roll ', { timeout: 15_000 });
  const before = (await made.getByRole('status', { name: 'The preview' }).textContent())!.match(/roll (\d+)/)![1];
  await ins.getByRole('textbox', { name: 'Input frames' }).fill('3');
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, /The script printed: roll \d+/).filter({ hasNotText: `roll ${roll}` })).toBeVisible({ timeout: 15_000 });
  await expect(toast(page, `The script printed: roll ${before}`)).toHaveCount(0);
  await expect.poll(disk).toMatch(/\n\.const dice\w*_count = \$03 /);
});

test('the char and bitmap animations in the Assembler\'s Inspector: chars scrolled keep the char drawn in the charset block as font_base; the tunnel makes a multicolour bitmap and its colour cycle; each then inverted (EOR) in a series', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'icanim');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  lda #$18', '        sta $d018', '        rts', '', '* = $3000 "chars"', '// @block charset', 'font:   .byte $18, $3c, $7e, $ff, $18, $18, $18, $00', '// @end', '', '* = $6000 "picture"', '// @block bitmap', 'pic:    .fill 8000, 0', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  // a charset block: the eleven char templates to start from, in JavaScript and in Python
  await line(/@block\scharset/).click();   // (its .byte lines are drawn as a picture in place of their text)
  await openInspector();
  await expect(block.locator('.insp-asm-script')).toContainText('a template to start from is one ready made (11 animations, in JavaScript and Python, added to the project)');
  await expect((await openScriptPicker(script, 'Templates', 'JavaScript')).getByRole('option')).toHaveCount(11);
  await expect((await openScriptPicker(script, 'Templates', 'Python')).getByRole('option')).toHaveCount(11);
  await page.keyboard.press('Escape');
  await expect(scriptPicker(page)).toHaveCount(0);
  // scrolled: the char drawn in the block is kept before it as font_base, the script's source; its 8 frames are font
  await pickScript(script, 'Char animation: chars scrolled · JavaScript');
  await expect.poll(disk).toContain('* = $3000 "chars"\n// @block charset\nfont_base:   .byte $18, $3c, $7e, $ff, $18, $18, $18, $00\n// @end\n\n// @script chars_scroll\n// @in  source   = font_base\n// @out chars    = font\n// @out count    = font_count\n// @out tile     = font_tile\n// @out colorram = font_colorram\n// @generated ');
  expect(disk()).toContain('        .byte $0c, $1e, $3f, $ff, $0c, $0c, $0c, $00  // char $01\n');
  expect(disk()).toMatch(/\n\.const font_count = \$08 /);
  // no colours given: none
  expect(disk()).toMatch(/\nfont_colorram:\n.*\n\s+\/\/ nothing\n/);
  await expect(toast(page, 'Updated the block font, made by the script chars_scroll (Char animation: chars scrolled) from the chars drawn in it, kept as font_base (draw in them and Run)')).toBeVisible();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'chars_scroll');
  await expect(state).toContainText('up to date');
  await expect(block.getByRole('textbox', { name: 'Input source' })).toHaveValue('font_base');
  await expect(block.getByRole('textbox', { name: 'Input dx' })).toHaveAttribute('placeholder', '1');
  // then inverted: the series goes on with the 8 chars scrolled, each of their bytes the other way round; the tile's
  // size, multicolor and the colours follow from the script before
  const then = block.getByRole('button', { name: 'Then another', exact: true });
  await pickScript(then, 'Char animation: chars inverted · JavaScript');
  await expect.poll(disk).toMatch(/\n\/\/ @then chars_invert\n\/\/ @in\s+source\s+<- chars\n\/\/ @in\s+multicolor\s+<- multicolor\n\/\/ @in\s+cols\s+<- cols\n\/\/ @in\s+rows\s+<- rows\n\/\/ @in\s+colorram\s+<- colorram\n\/\/ @out chars\s+= font\n/);
  await expect(toast(page, /Updated the script block chars_scroll → chars_invert/)).toBeVisible();
  await expect.poll(disk).toContain('        .byte $f3, $e1, $c0, $00, $f3, $f3, $f3, $ff  // char $01\n');
  expect(disk()).toMatch(/\n\.const font_count = \$08 /);
  await openInspector();
  await expect(state).toContainText('up to date');
  const charStep = block.getByRole('group', { name: 'Step 2 of the series' });
  await expect(charStep.getByRole('button', { name: 'Then 2', exact: true })).toHaveAttribute('data-value', 'chars_invert');
  await expect(charStep.getByLabel('Input source of chars_invert takes')).toHaveText('← chars of chars_scroll');
  await expect(charStep.getByRole('textbox', { name: 'Input mask of chars_invert' })).toHaveAttribute('placeholder', '$ffff');

  // the bitmap block, the file's last: the seven bitmap templates; the tunnel, a multicolour bitmap and its cycle after it
  await line(/start:/).click();
  await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await openInspector();
  await expect(block.locator('.insp-asm-script')).toContainText('(7 animations, in JavaScript and Python, added to the project)');
  await expect((await openScriptPicker(script, 'Templates', 'Python')).getByRole('option')).toHaveCount(7);
  await page.keyboard.press('Escape');
  await expect(scriptPicker(page)).toHaveCount(0);
  await pickScript(script, 'Bitmap animation: tunnel · Python');
  await expect.poll(disk).toContain('* = $6000 "picture"\n// @script bitmap_tunnel\n// @out picture = pic\n// @out cycle   = pic_cycle\n// @generated ');
  expect(disk()).toContain('// @block bitmap multicolor\npic:\n');
  expect(disk()).toMatch(/\npic_cycle:\n.*\n\s+\.byte \$00, \$6e, \$03, \$03, \$06, \$0e, \$0e, \$30\n\s+\.byte \$06, \$06, \$e3, \$00\n/);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'bitmap_tunnel');
  await expect(state).toContainText('up to date');
  // then inverted: every byte of the tunnel the other way round; it is multicolour by its type, so the block stays
  // marked multicolor (the input multicolor is given true), and its colour cycle goes on as it was
  const firstBytes = () => /\npic:\n[^\n]*\n(\s+\.byte [^\n]*)\n/.exec(disk())?.[1] ?? '';
  const was = firstBytes(), cycle = /\npic_cycle:\n.*\n(\s+\.byte [^\n]*\n\s+\.byte [^\n]*\n)/.exec(disk())![1];
  const other = (t: string) => t.replace(/\$([0-9a-f]{2})\b/g, (_, h: string) => '$' + (parseInt(h, 16) ^ 0xff).toString(16).padStart(2, '0')).replace(/%([01]{8})\b/g, (_, b: string) => '%' + (parseInt(b, 2) ^ 0xff).toString(2).padStart(8, '0'));
  expect(was).toMatch(/\.byte/);
  // (in the block's dialog too: put after the tunnel there, its input multicolor is given true and nothing is written yet)
  const own = page.getByRole('dialog', { name: 'Script block' });
  await block.getByRole('button', { name: 'Edit…' }).click();
  await pickScript(own.getByLabel('Then another', { exact: true }), 'Bitmap animation: bitmap inverted · JavaScript');
  const dstep = own.getByRole('group', { name: 'Step 2 of the series' });
  await expect(dstep.getByLabel('Input source of bitmap_invert takes')).toHaveValue('picture');
  await expect(dstep.getByLabel('Input cycle of bitmap_invert takes')).toHaveValue('cycle');
  await expect(dstep.getByLabel('Input multicolor of bitmap_invert', { exact: true })).toHaveValue('true');
  await own.getByRole('button', { name: 'Cancel' }).click();
  await expect(own).toBeHidden();
  expect(firstBytes()).toBe(was);
  await openInspector();
  // (the dialog added the JavaScript template to the project as bitmap_invert: the Python one is bitmap_invert2)
  await pickScript(then, 'Bitmap animation: bitmap inverted · Python');
  await expect.poll(disk).toMatch(/\n\/\/ @then bitmap_invert2\n\/\/ @in\s+source\s+<- picture\n\/\/ @in\s+multicolor\s+= true\n\/\/ @in\s+cycle\s+<- cycle\n\/\/ @out picture\s+= pic\n\/\/ @out cycle\s+= pic_cycle\n/);
  await expect(toast(page, /Updated the script block bitmap_tunnel → bitmap_invert2/)).toBeVisible();
  await expect.poll(firstBytes).toBe(other(was));
  expect(disk()).toContain('// @block bitmap multicolor\npic:\n');
  expect(disk()).toContain(cycle);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(state).toContainText('up to date');
  await expect(block.getByRole('group', { name: 'Step 2 of the series' }).getByLabel('Input source of bitmap_invert2 takes')).toHaveText('← picture of bitmap_tunnel');
});

test('the screen animations in the Assembler\'s Inspector: a screen scrolled keeps the screen drawn in the block as scr_base; fire draws its own and gives a colour RAM for each screen', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'isanim');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '', '* = $4000 "screen"', '// @block screen', 'scr:    .byte $08, $09', '        .fill 998, $20', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });

  // the nine screen animations to start from, in JavaScript and in Python
  await line(/@block\sscreen/).click();
  await openInspector();
  await expect(block.locator('.insp-asm-script')).toContainText('a template to start from is one ready made (9 animations, in JavaScript and Python, added to the project)');
  await expect((await openScriptPicker(script, 'Templates', 'JavaScript')).getByRole('option')).toHaveCount(9);
  await expect((await openScriptPicker(script, 'Templates', 'Python')).getByRole('option')).toHaveCount(9);
  await page.keyboard.press('Escape');
  await expect(scriptPicker(page)).toHaveCount(0);
  // scrolled: the screen drawn in the block is kept before it as scr_base, the script's source; its 8 screens are scr
  await pickScript(script, 'Screen animation: screen scrolled · JavaScript');
  await expect.poll(disk).toContain('* = $4000 "screen"\n// @block screen\nscr_base:    .byte $08, $09\n        .fill 998, $20\n// @end\n\n// @script screen_scroll\n// @in  source   = scr_base\n// @out screens  = scr\n// @out count    = scr_count\n// @out colorram = scr_colorram\n// @generated ');
  // (no colours given with the screen: its colour RAM is none)
  expect(disk()).toMatch(/\nscr_colorram:\n\s+\/\/ colorram: byte\[\] 40 a line · .*\n\s+\/\/ nothing\n\/\/ @end\n/);
  expect(disk()).toMatch(/\n\.const scr_count = \$08 /);
  await expect(toast(page, 'Updated the block scr, made by the script screen_scroll (Screen animation: screen scrolled) from the screens drawn in it, kept as scr_base (draw in them and Run)')).toBeVisible();
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'screen_scroll');
  await expect(state).toContainText('up to date');
  await expect(block.getByRole('textbox', { name: 'Input source' })).toHaveValue('scr_base');
  await expect(block.getByRole('textbox', { name: 'Input dx' })).toHaveAttribute('placeholder', '5');
  // fire, in Python: its own screens, and its colour RAM after them; scr_base stays where it is
  await pickScript(script, 'Screen animation: fire · Python');
  await expect.poll(disk).toContain('\n// @script screen_fire\n// @out screens  = scr\n// @out count    = scr_count\n// @out colorram = scr_colorram\n// @generated ');
  expect(disk()).toContain('scr_base:    .byte $08, $09\n');
  // its 8 colour RAMs, 40 colours a line
  expect(disk()).toMatch(/\nscr_colorram:\n\s+\/\/ colorram: byte\[\] 40 a line · .*\n(\s+\.byte (\$0[0-9a-f], ){39}\$0[0-9a-f]\n){200}\/\/ @end\n/);
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(script).toHaveAttribute('data-value', 'screen_fire');
  await expect(state).toContainText('up to date');
});

test('a screen animation in the Assembler\'s Inspector where the block has no room for a colour RAM each: one for all the frames, and the toast says why', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'isroom');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  // the code at $c000 and the screen block after it: its screens start at $c400, and from there to $ffff there is room
  // for 15360 bytes, less than 8 screens with a colour RAM each (16000)
  writeFileSync(file, ['BasicUpstart2(start)', '', '* = $c000', 'start:  sei', '        jmp start', '', '// @block screen', 'scr:    .fill 1000, $20', '// @end', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true }), state = block.getByRole('status', { name: 'How the block stands' });
  const ram = (lines: number) => new RegExp(`\\nscr_colorram:\\n\\s+// colorram: byte\\[\\] 40 a line · .*\\n(\\s+\\.byte (\\$0[0-9a-f], ){39}\\$0[0-9a-f]\\n){${lines}}// @end\\n`);

  await page.locator('.scr-editor .view-line', { hasText: /@block\sscreen/ }).click();
  await openInspector();
  await pickScript(script, 'Screen animation: plasma · JavaScript');
  await expect.poll(disk).toContain('\n// @script screen_plasma\n');
  await expect(toast(page, /The script printed: 8 screens of a plasma of \d waves and their colours \(with a colour RAM each they are 16000 bytes, and where the block is there is room for 15360: one colour RAM for all the frames\)/)).toBeVisible();
  // one colour RAM: 25 lines of 40 colours
  expect(disk()).toMatch(ram(25));
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(state).toContainText('up to date');
  // 4 frames with a colour RAM each are 8000 bytes: they have room
  const frames = block.getByRole('textbox', { name: 'Input frames' });
  await frames.fill('4');
  await frames.press('Enter');
  await expect(toast(page, /The script printed: 4 screens of a plasma of \d waves and a colour RAM each/)).toBeVisible();
  await expect.poll(disk).toMatch(ram(100));
});

test('the frames of a block of graphics in the Assembler\'s Inspector: played one after another, paused, stepped; a charset\'s tile chosen, or its script\'s; screens and a bitmap\'s colour steps from their scripts', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'iframes');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '',
    '* = $2000 "sprites"', '// @block sprite', 'ship:   .fill 64, $00', '        .fill 64, $ff', '        .fill 64, $0f', '// @end', '',
    '* = $3000 "chars"', '// @block charset', 'font:   .fill 8, $81', '        .fill 8, $ff', '        .fill 8, $18', '        .fill 8, $3c', '// @end', '',
    '* = $4000 "screen"', '// @block screen', 'scr:    .byte $08, $09', '        .fill 998, $20', '// @end', '',
    '* = $a000 "picture"', '// @block bitmap', 'pic:    .fill 8000, 0', '// @end', ''].join('\n'));   // (after the 8 screens the script makes)
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const block = page.locator('.inspector .insp-asm');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const openInspector = async () => { if ((await rail.getAttribute('aria-expanded')) !== 'true') await rail.click(); };
  const disk = () => readFileSync(file, 'utf8');
  const script = block.getByRole('button', { name: 'Script', exact: true });
  const frames = block.getByRole('group', { name: 'The block\'s frames' }), shown = frames.getByRole('status', { name: 'The frame shown' });
  const pic = frames.locator('canvas.insp-asm-frames-pic'), image = () => pic.evaluate(c => (c as HTMLCanvasElement).toDataURL());
  // a line of the editor, scrolled to from the top (the lines a script writes push the blocks after them out of view)
  const goLine = async (text: RegExp) => {
    await page.locator('.scr-editor .inputarea').first().focus();
    await page.keyboard.press('Control+Home');
    const view = page.locator('.scr-editor .monaco-editor .monaco-scrollable-element').first();
    const box = (await view.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.6, box.y + 30);   // (a picture's widget may be under the pointer: the wheel goes through it)
    for (let i = 0; i < 100 && !(await line(text).count()); i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(60); }
    // (the editor may still be scrolling: clicked again until the Inspector has the mark's line)
    const want = disk().split('\n').findIndex(l => text.test(l)) + 1;
    await expect(async () => {
      await line(text).first().click();
      await openInspector();
      await expect(block).toContainText(`marked on line ${want}`, { timeout: 1500 });
    }).toPass({ timeout: 15000 });
  };

  // three sprites, no script: played round, a sprite a frame
  await line(/@block\ssprite/).click();
  await openInspector();
  await expect(shown).toHaveText(/^Frame [123] of 3$/);
  const seen = new Set<string>();
  await expect.poll(async () => { seen.add((await pic.getAttribute('data-frame'))!); return seen.size; }, { timeout: 5000 }).toBeGreaterThan(1);
  await expect(pic).toHaveAttribute('width', '24');
  // paused, stepped: each sprite drawn as it is
  await frames.getByRole('button', { name: 'Pause' }).click();
  await expect(frames.getByRole('button', { name: 'Play' })).toBeVisible();
  const n = Number(/Frame (\d)/.exec((await shown.textContent())!)![1]);
  await frames.getByRole('button', { name: 'Next frame' }).click();
  await expect(shown).toHaveText(`Frame ${n % 3 + 1} of 3`);
  const one = await image();
  await frames.getByRole('button', { name: 'Next frame' }).click();
  await expect(shown).toHaveText(`Frame ${(n + 1) % 3 + 1} of 3`);
  expect(await image()).not.toBe(one);
  await frames.getByRole('button', { name: 'Previous frame' }).click();
  await expect(shown).toHaveText(`Frame ${n % 3 + 1} of 3`);
  await frames.getByRole('combobox', { name: 'Speed' }).selectOption('1');
  await expect(frames.getByRole('combobox', { name: 'Speed' })).toHaveValue('1');
  // the star the script draws: its 16 frames, played
  await pickScript(script, 'Sprite animation: spinning star · JavaScript');
  await expect.poll(disk).toContain('\n// @script anim_star\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(shown).toHaveText(/^Frame \d+ of 16$/);

  // a charset, no script: a char a frame, or a tile of them as chosen
  await goLine(/@block\scharset/);
  await openInspector();
  await expect(shown).toHaveText(/^Frame [1-4] of 4$/);
  await frames.getByRole('combobox', { name: 'Chars across a frame' }).selectOption('2');
  await expect(shown).toHaveText(/^Frame [12] of 2$/);
  await expect(pic).toHaveAttribute('width', '16');
  await frames.getByRole('combobox', { name: 'Chars down a frame' }).selectOption('2');
  await expect(frames).toContainText('The block has chars for one frame of 2 × 2: a smaller tile gives more frames.');
  await expect(pic).toHaveCount(0);
  await frames.getByRole('combobox', { name: 'Chars across a frame' }).selectOption('1');
  await expect(shown).toHaveText(/^Frame [12] of 2$/);
  await expect(pic).toHaveAttribute('height', '16');
  // chars scrolled: the script's tile (its cols and rows), its 8 frames of the first char
  await pickScript(script, 'Char animation: chars scrolled · JavaScript');
  await expect.poll(disk).toContain('\n// @script chars_scroll\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(frames).toContainText('A frame is 1 × 1 chars (the script\'s cols and rows).');
  await expect(shown).toHaveText(/^Frame \d of 8$/);
  // the char's colour given: each frame's char red (no other colour in it but the background), a frame's colours a line
  const colours = block.getByRole('textbox', { name: 'Input colorram' });
  await colours.fill('[2]');
  await colours.press('Enter');
  await expect.poll(disk).toMatch(/\nfont_colorram:\n.*\n(\s+\.byte \$02\n){8}\/\/ @end\n/);   // (a tile of 1 × 1: a colour a line)
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  const inks = () => pic.evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, set = new Set<string>(); for (let i = 0; i < d.length; i += 4) set.add(`${d[i]},${d[i + 1]},${d[i + 2]}`); return [...set].sort(); });
  await expect.poll(async () => (await inks()).includes('104,55,43')).toBe(true);
  expect(await inks()).toHaveLength(2);

  // a screen, no script: one, nothing to play; scrolled by its script: 8 screens of 320 × 200 pixels
  await goLine(/@block\sscreen/);
  await openInspector();
  await expect(script).toHaveAttribute('data-value', '');
  await expect(frames).toHaveCount(0);
  await pickScript(script, 'Screen animation: screen scrolled · JavaScript');
  await expect.poll(disk).toContain('\n// @script screen_scroll\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(shown).toHaveText(/^Frame \d of 8$/);
  await expect(pic).toHaveAttribute('width', '320');

  // the bitmap, the file's last: the tunnel's picture in each step of its colour cycle
  // (the editor focused as it is: its first line may be under the shadow at its top when it is scrolled)
  await page.locator('.scr-editor .inputarea').focus();
  await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await openInspector();
  await expect(frames).toHaveCount(0);
  await pickScript(script, 'Bitmap animation: tunnel · JavaScript');
  await expect.poll(disk).toContain('\n// @script bitmap_tunnel\n');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await openInspector();
  await expect(shown).toHaveText(/^Colour step [1-4] of 4$/);
  await frames.getByRole('button', { name: 'Pause' }).click();
  const step = await image();
  await frames.getByRole('button', { name: 'Next colour step' }).click();
  expect(await image()).not.toBe(step);
});

test('Multicolor in the Graphics tab of an Assembler project: a bitmap selected says multicolor or hires in its mark; one with no mark is only drawn so', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'gmc');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, ['BasicUpstart2(start)', 'start:  rts', '* = $2000 "pic"', '// @block bitmap', 'pic:    .fill 8000, $1b', '// @end', '* = $4000 "raw"', 'raw:    .fill 8000, $e4', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8');
  const gfx = page.locator('.gfxv'), mc = gfx.getByRole('group', { name: 'Colours' }).getByRole('checkbox', { name: 'Multicolor' });
  const goTo = page.getByLabel('Go to address, label or range');
  const select = async (at: string, shown: string) => {
    await expect(async () => {
      await goTo.fill(at); await goTo.press('Enter');
      await expect(page.locator('.gfxv-sel')).toContainText(shown, { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  };

  // the bitmap at $2000 in the Bitmaps view, selected: Multicolor says so in its mark, unticked hires
  await page.locator('.main-tabs').getByRole('tab', { name: 'Graphics' }).click();
  await page.getByRole('group', { name: 'Show memory as' }).getByRole('button', { name: /Bitmaps/ }).click();
  await select('$2000', 'Bitmap pic');
  // (the tab's Multicolor is its own setting: off first, then on; it is in the View box, open from here on: going to an
  // address in the head leaves it open)
  await page.getByRole('button', { name: 'Graphics view', exact: true }).click();
  if (await mc.isChecked()) { await mc.click(); await expect.poll(disk).toContain('\n// @block bitmap hires\npic:'); }
  await mc.click();
  await expect.poll(disk).toContain('\n// @block bitmap multicolor\npic:');
  await expect(toast(page, 'The block is drawn multicolour: main.asm line 4 (// @block bitmap multicolor)')).toBeVisible();
  await shot(page, '43-asm-graphics-mc');
  await mc.click();
  await expect.poll(disk).toContain('\n// @block bitmap hires\npic:');
  // the bytes at $4000, which no mark makes a bitmap: drawn multicolour here, the source as it was
  await select('$4000', '$4000');
  await mc.click();
  await expect(toast(page, 'The selection is in no bitmap block')).toBeVisible();
  expect(disk()).toContain('* = $4000 "raw"\nraw:    .fill 8000, $e4');
});

test('the KERNAL tab in the Assembler: a call found and put in at the caret by its name (kernal.asm names it, the main file imports that), by its address with its registers, a second name added', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'kcalls');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, 'BasicUpstart2(start)\nstart:\n        lda #1\n        rts\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = (f = 'main.asm') => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const line = (text: RegExp) => page.locator('.scr-editor .view-line', { hasText: text });
  await page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: 'KERNAL' }).click();
  const pane = page.getByRole('tabpanel', { name: 'KERNAL' }), find = pane.getByLabel('Find a KERNAL call'), list = pane.getByRole('listbox', { name: 'The KERNAL\'s calls' });
  await expect(list.getByRole('option')).toHaveCount(45);

  // CHROUT, found and put in after the caret's line by its name (Enter in the find box)
  await line(/lda\s#1/).click();
  await find.fill('chrout');
  // (the name first, then those whose text says CHROUT: CLRSCR is CHROUT's $93)
  await expect(list.getByRole('option').first()).toHaveAccessibleName('CHROUT');
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await expect(list.getByRole('option', { name: 'CLRSCR' })).toBeVisible();
  await expect(pane.getByLabel('The call chosen')).toContainText('The character in PETSCII');
  await expect(pane.getByLabel('The lines put in')).toHaveText('jsr CHROUT          // Write a character');
  await shot(page, '44-asm-kernal');
  await find.press('Enter');
  await expect(toast(page, 'CHROUT\'s call put in main.asm line 4; CHROUT is named in kernal.asm, which main.asm imports now')).toBeVisible();
  await expect.poll(() => disk()).toBe('BasicUpstart2(start)\nstart:\n        lda #1\n        jsr CHROUT          // Write a character\n        rts\n\n#import "kernal.asm"\n');
  expect(disk('kernal.asm')).toMatch(/^\/\/ The KERNAL's routines .*\n#importonce\n\.label CHROUT +=  ?\$ffd2 +\/\/ Write a character\n$/);
  await expect(page.locator('.scr-check')).toContainText('Ready');

  // PLOT by its address, with its registers, put in after it (a double-click on the call)
  await pane.getByRole('radiogroup', { name: 'Put in as' }).getByRole('radio', { name: 'jsr $ffd2' }).click();
  await pane.getByRole('checkbox', { name: 'With its registers' }).check();
  await find.fill('plot');
  await list.getByRole('option', { name: 'PLOT' }).dblclick();
  await expect.poll(() => disk()).toContain([
    '        jsr CHROUT          // Write a character',
    '        clc                 // C: Set: read where it is. Clear: move it (sec sets it)',
    '        ldx #$00            // X: The row, 0-24 (with C clear)',
    '        ldy #$00            // Y: The column, 0-39 (with C clear)',
    '        jsr $fff0           // PLOT: Read or move the cursor',
    '        // back: X The row (with C set); Y The column (with C set)',
    '        rts'].join('\n'));

  // SETNAM by its name: kernal.asm gets it too, the main file imports it once
  await pane.getByRole('radiogroup', { name: 'Put in as' }).getByRole('radio', { name: 'jsr CHROUT' }).click();
  await pane.getByRole('checkbox', { name: 'With its registers' }).uncheck();
  await line(/rts/).click();
  await find.fill('setnam');
  await pane.getByRole('button', { name: 'Insert at the caret' }).click();
  await expect.poll(() => disk('kernal.asm')).toMatch(/\.label SETNAM +=  ?\$ffbd/);
  expect(disk().match(/#import "kernal\.asm"/g)).toHaveLength(1);
  await expect(page.locator('.scr-check')).toContainText('Ready');
});

test('names or addresses in an Assembler project (Settings → Assembler project): a program Import disassembles writes sta $d020 and jsr $ffd2, or VIC_BORDER_COLOR and CHROUT defined in its source; the KERNAL tab starts as the project says', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'hwnames'), src = join(work, 'hwnames-from');
  mkdirSync(dir); mkdirSync(src);
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n  rts\n');
  // a program: a BASIC line SYS 2061, then lda #$00 / sta $d020 / jsr $ffd2 / rts
  writeFileSync(join(src, 'border.prg'), Buffer.from([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xa9, 0x00, 0x8d, 0x20, 0xd0, 0x20, 0xd2, 0xff, 0x60]));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  /** the KERNAL tab's choice, the one checked */
  const putIn = async () => {
    await page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: 'KERNAL' }).click();
    return page.getByRole('tabpanel', { name: 'KERNAL' }).getByRole('radiogroup', { name: 'Put in as' }).getByRole('radio', { checked: true });
  };
  await expect(await putIn()).toHaveAccessibleName('jsr CHROUT');

  // the project's page: names from include/c64-hardware.asm to begin with; real addresses chosen
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const choose = async (value: 'import' | 'inline' | 'none') => {
    await page.getByRole('button', { name: 'Assembler project settings' }).click();
    await expect(settings.getByRole('tab', { name: 'Assembler project' })).toHaveAttribute('aria-selected', 'true');
    await settings.locator('#set-hwInclude').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  await page.getByRole('button', { name: 'Assembler project settings' }).click();
  await expect(settings.locator('#set-hwInclude')).toHaveValue('import');
  await expect(settings.locator('#set-hwInclude option')).toHaveText(['Names from include/c64-hardware.asm (#import)', 'Names defined in the sources (.label lines)', 'Real addresses ($d020, $ffd2)']);
  await expect(settings.locator('#set-hwInclude-help')).toContainText('the calls the KERNAL tab puts in');
  await settings.locator('#set-hwInclude').scrollIntoViewIfNeeded();
  await shot(page, '66-asm-hw-names');
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await choose('none');
  // the KERNAL tab by address now; kept in the project file
  await expect(await putIn()).toHaveAccessibleName('jsr $ffd2');
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'hwnames.mimir'), 'utf8')).settings?.hwInclude).toBe('none');

  // the program disassembled with real addresses: no include file
  const dialog = page.getByRole('dialog', { name: 'Import' });
  const detail = dialog.getByLabel('The file chosen');
  const importProgram = async () => {
    await page.getByRole('button', { name: 'Import…' }).click();
    await stubDialogs(app, { open: [join(src, 'border.prg')] });
    await dialog.getByRole('button', { name: 'Files…' }).click();
    await dialog.getByRole('listitem', { name: 'border.prg', exact: true }).click();
    await detail.getByLabel('As').selectOption({ label: 'Disassembled into a source (.asm): code, labels and blocks' });
    await expect(detail.getByRole('note')).toContainText('it assembles to the same bytes again', { timeout: 30_000 });
  };
  await importProgram();
  await expect(detail).toContainText('Registers and KERNAL routines as addresses ($d020, $ffd2) (Settings → Assembler project).');
  await dialog.getByRole('button', { name: /^Import \d+ files?$/ }).click();
  await expect(dialog).toHaveCount(0);
  // (the dialog closes before the files are written)
  await expect.poll(() => existsSync(join(dir, 'border', 'border.asm'))).toBe(true);
  const plain = readFileSync(join(dir, 'border', 'border.asm'), 'utf8');
  expect(plain).toMatch(/sta \$d020 +\/\/ Border color/);
  expect(plain).toMatch(/jsr \$ffd2 +\/\/ Output character/);
  expect(plain).not.toContain('c64-hardware.asm');
  expect(existsSync(join(dir, 'border', 'include'))).toBe(false);

  // names defined in the source: .label lines at its top, no include file either; the KERNAL tab by name again
  await choose('inline');
  await expect(await putIn()).toHaveAccessibleName('jsr CHROUT');
  await importProgram();
  await expect(detail).toContainText('Registers and KERNAL routines by name, defined in its sources (Settings → Assembler project).');
  await dialog.getByRole('button', { name: /^Import \d+ files?$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, 'border-2', 'border.asm'))).toBe(true);
  const named = readFileSync(join(dir, 'border-2', 'border.asm'), 'utf8');
  expect(named).toContain('.label VIC_BORDER_COLOR = $d020');
  expect(named).toContain('.label CHROUT = $ffd2');
  expect(named).toMatch(/sta VIC_BORDER_COLOR +\/\/ Border color/);
  expect(named).toMatch(/jsr CHROUT +\/\/ Output character/);
  expect(existsSync(join(dir, 'border-2', 'include'))).toBe(false);

  // names from the include file, as before
  await choose('import');
  await importProgram();
  await expect(detail).toContainText('Registers and KERNAL routines by name, from include/c64-hardware.asm');
  await dialog.getByRole('button', { name: /^Import \d+ files?$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, 'border-3', 'border.asm')) ? readFileSync(join(dir, 'border-3', 'border.asm'), 'utf8') : '').toContain('#import "include/c64-hardware.asm"');
  // (written just after the source: once in a full run it was not there yet as the dialog closed)
  await expect.poll(() => existsSync(join(dir, 'border-3', 'include', 'c64-hardware.asm'))).toBe(true);
  await expect(page.locator('.scr-check')).toContainText('Ready');
});

test('the templates write the registers and KERNAL routines as the project does: by name from include/c64-hardware.asm (written and imported), as addresses, by the names the program has; defined in the file where the program names CHROUT itself', async ({ workDir: work, app, page }) => {
  const open = async (dir: string) => {
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    // (the view stays open from the project before)
    const tabs = page.getByRole('tablist', { name: 'Libraries' });
    if (!(await tabs.isVisible())) await openCodeLib(page);
    await tabs.getByRole('tab', { name: /^Templates\s*13/ }).click();
  };
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const choose = async (value: 'import' | 'inline' | 'none') => {
    await page.getByRole('button', { name: 'Assembler project settings' }).click();
    await settings.locator('#set-hwInclude').selectOption(value);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  const list = page.getByRole('list', { name: 'The templates' }), preview = list.getByLabel('The file it adds');
  /** a template opened (the one open before closed) */
  const show = async (name: string) => {
    for (const b of await list.locator('button[aria-expanded="true"]').all()) await b.click();
    await list.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  };
  const ready = () => expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 15_000 });

  const dir = join(work, 'tplnames');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  sei', 'loop:', '  jmp loop', ''].join('\n'));
  await open(dir);
  // names from the include (the project's choice at first): written beside the main file and imported after the template
  await show('Raster IRQ');
  await expect(preview).toContainText('sta VIC_RASTER');
  await expect(preview).toContainText('jmp IRQ_HANDLER');
  await expect(preview).not.toContainText('.label VIC_RASTER');
  await expect(list).toContainText('Registers and KERNAL routines by name from include/c64-hardware.asm, which the main file imports (Settings → Assembler project).');
  await list.getByRole('button', { name: 'Add to the project' }).click();
  await expect(toast(page, /^Raster IRQ: raster_irq\.asm added, main\.asm imports it.*; its registers and KERNAL routines by name from include\/c64-hardware\.asm, written, which main\.asm imports now$/)).toBeVisible();
  await expect.poll(() => readFileSync(join(dir, 'main.asm'), 'utf8')).toMatch(/#import "raster_irq\.asm"\n#import "include\/c64-hardware\.asm"\n$/);
  expect(readFileSync(join(dir, 'raster_irq.asm'), 'utf8')).toMatch(/^ +sta VIC_RASTER +\/\/ the raster line, its low byte$/m);
  expect(readFileSync(join(dir, 'include', 'c64-hardware.asm'), 'utf8')).toMatch(/^\.label VIC_RASTER += \$d012/m);
  await ready();

  // addresses: the scroller with $d016 and $ea31
  await choose('none');
  await show('Scroller');
  await expect(preview).toContainText('sta $d016');
  await expect(list).toContainText('Registers and KERNAL routines as addresses ($d020, $ea31) (Settings → Assembler project).');
  await list.getByRole('button', { name: 'Add to the project' }).click();
  await expect(toast(page, /^Scroller: scroller\.asm added, main\.asm imports it/)).toBeVisible();
  await expect.poll(() => existsSync(join(dir, 'scroller.asm')) && readFileSync(join(dir, 'scroller.asm'), 'utf8')).toMatch(/^ +jmp \$ea31 /m);
  await ready();

  // names in the sources: the program has them all from the include, none defined again (the zero page stays)
  await choose('inline');
  await show('Stable raster IRQ');
  await expect(list).toContainText('Registers and KERNAL routines by the names the program has');
  await expect(preview).toContainText('sta VIC_RASTER');
  await expect(preview).toContainText('bit $00');
  await expect(preview).not.toContainText('.label');
  await list.getByRole('button', { name: 'Add to the project' }).click();
  await expect(toast(page, /^Stable raster IRQ: stable_irq\.asm added/)).toBeVisible();
  await ready();
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Problems' })).toContainText('The program assembles');
  await closeProject(page, 'tplnames');

  // a program that names CHROUT itself (kernal.asm): the include would define it again, so the template defines its names
  const dir2 = join(work, 'tplclash');
  mkdirSync(dir2);
  writeFileSync(join(dir2, 'main.asm'), ['BasicUpstart2(start)', 'start:', '  sei', '  jsr CHROUT', 'loop:', '  jmp loop', '#import "kernal.asm"', ''].join('\n'));
  writeFileSync(join(dir2, 'kernal.asm'), '#importonce\n.label CHROUT = $ffd2\n');
  await open(dir2);
  // (a project opened next keeps the settings it is opened with: names in the sources, from the one before)
  await choose('import');
  await show('Raster IRQ');
  await expect(list).toContainText('Registers and KERNAL routines by name, defined in it (not from include/c64-hardware.asm: the program defines CHROUT itself)');
  await expect(preview).toContainText('.label VIC_RASTER         = $d012');
  await list.getByRole('button', { name: 'Add to the project' }).click();
  await expect(toast(page, /; the 8 register and routine names it uses defined in it \(not from include\/c64-hardware\.asm: the program defines CHROUT itself\)$/)).toBeVisible();
  await expect.poll(() => readFileSync(join(dir2, 'main.asm'), 'utf8')).toMatch(/#import "raster_irq\.asm"\n$/);
  expect(existsSync(join(dir2, 'include'))).toBe(false);
  await ready();
  await page.getByRole('tab', { name: /^Problems/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Problems' })).toContainText('The program assembles');
});

test('text files in an Assembler project: a note, a batch file and makefiles made with the kinds under a new file\'s name, each in its own colours; a makefile\'s commands start with a tab, and make\'s "missing separator" is said and put right with a quick fix', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'texts');
  mkdirSync(join(dir, 'tools'), { recursive: true });
  writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:\n        inc $d020\n        jmp start\n');
  writeFileSync(join(dir, 'tools', 'readme.txt'), 'tools\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  const editor = page.locator('.scr-editor');
  /** the language the editor shows its file in */
  const lang = () => editor.getAttribute('data-mode-id');
  const S = await page.evaluate(() => (window as unknown as { kr: { getSettings(): Promise<{ kickJar: string; javaPath: string; outDir: string }> } }).kr.getSettings());

  // the kinds under a new file's name: a click gives the name the kind's usual name (with nothing typed), selected up to
  // its extension, so what is typed next takes its place
  await page.getByRole('button', { name: 'New file' }).click();
  const name = tree(page).getByLabel('Name of the new file'), kinds = tree(page).getByRole('group', { name: 'Kind of the new file' });
  await expect(kinds.getByRole('button')).toHaveText(['Source', 'Text', 'Batch', 'Makefile', 'Shell']);
  await kinds.getByRole('button', { name: 'Text' }).click();
  await expect(name).toHaveValue('notes.txt');
  await expect(name).toBeFocused();
  await expect(kinds.getByRole('button', { name: 'Text' })).toHaveClass(/\bon\b/);
  await shot(page, '64-asm-new-kinds');
  await page.keyboard.type('todo');
  await expect(name).toHaveValue('todo.txt');
  await name.press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'todo.txt' })).toBeVisible();
  await expect(shownTab(page)).toHaveAccessibleName('todo.txt');
  expect(disk('todo.txt')).toBe('');
  await expect.poll(lang).toBe('plaintext');
  await editor.locator('.view-lines').click();
  await page.keyboard.insertText('Sprites: 8');
  await expect.poll(() => disk('todo.txt')).toBe('Sprites: 8');

  // a batch file: the name typed gets .bat; it starts as Release's build.bat, which goes to the main file's folder first
  // (CRLF lines, as cmd wants them)
  await page.getByRole('button', { name: 'New file' }).click();
  await name.fill('build');
  await kinds.getByRole('button', { name: 'Batch' }).click();
  await expect(name).toHaveValue('build.bat');
  await name.press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'build.bat' })).toBeVisible();
  await expect(toast(page, 'Made build.bat: it builds main.asm as Run does and starts it in VICE')).toBeVisible();
  const bat = disk('build.bat')!;
  expect(bat).not.toMatch(/[^\r]\n/);
  expect(bat.split('\r\n').slice(0, 3)).toEqual(['@echo off', 'rem Build script generated by Mimir Studio', 'cd /d "%~dp0"']);
  expect(bat).toContain(`"%JAVA%" -jar "%KICKASS%" main.asm -odir ${S.outDir || 'out'}`);
  await expect.poll(lang).toBe('bat');

  // a makefile: Makefile with nothing typed (not Makefile.asm); make builds, runs and cleans; in its own colours
  await page.getByRole('button', { name: 'New file' }).click();
  await kinds.getByRole('button', { name: 'Makefile' }).click();
  await expect(name).toHaveValue('Makefile');
  await name.press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'Makefile' })).toBeVisible();
  await expect(toast(page, /^Made Makefile: make builds main\.asm as Run does, make run starts it in VICE/)).toBeVisible();
  await expect.poll(lang).toBe('makefile');
  const made = disk('Makefile')!;
  expect(made).toContain(`\nKICKASS  = ${S.kickJar.replace(/\\/g, '/')}\n`);
  expect(made).toContain('\nbuild:\n\t"$(JAVA)" -jar "$(KICKASS)" $(MAIN).asm -odir $(OUT) $(KICKARGS)\n');
  expect(made).toContain('\nMAIN = main\n');
  // (make's colours: the comments in italics, a variable's name not as the rest of its line)
  await expect(editor.locator('.view-line', { hasText: /^#\sMakefile\sof\s/ }).locator('.mtki').first()).toBeVisible();
  const setLine = editor.locator('.view-line', { hasText: /^MAIN\s=\smain$/ }).locator('span > span');
  await expect(setLine.first()).toHaveText('MAIN');
  expect(new Set(await setLine.evaluateAll(s => s.map(x => x.className))).size).toBeGreaterThan(1);
  // Tab in a makefile puts a tab (a rule's commands start with one)
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('test:');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('echo hi');
  await expect.poll(() => disk('Makefile')).toBe(`${made}\ntest:\n\techo hi`);

  // a command after spaces: make would stop there; said on the line and in the list, a quick fix puts a tab in their place
  writeFileSync(join(dir, 'Makefile'), `${made}\ntest:\n\techo hi\n    echo bad\n`);
  await expect(tree(page).getByRole('treeitem', { name: 'Makefile' }).locator('.count.bad')).toHaveText('1', { timeout: 10_000 });
  // (the line in view: Monaco draws only those)
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+End');
  await expect(editor.locator('.squiggly-error')).toHaveCount(1);
  const problemsTab = page.getByRole('tab', { name: /^Problems/ }), makes = page.getByRole('list', { name: 'What the makefiles\' check found' });
  await problemsTab.click();
  await expect(makes.getByRole('listitem')).toHaveText([/^Makefile:\d+.*this line starts with spaces \(make stops here with "missing separator"\)/]);
  await expect(problemsTab.locator('.count.bad')).toHaveText('1');
  await shot(page, '65-asm-makefile');
  // (the caret put on the line with keys: a click aimed at it landed ten lines up now and then, the editor still
  // scrolling from Control+End, and Ctrl+. had nothing to offer there)
  const badLine = /^Makefile:(\d+)/.exec((await makes.getByRole('listitem').first().textContent()) ?? '')![1];
  await editor.locator('.inputarea').focus();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText(badLine);
  await page.keyboard.press('Control+.');
  const w = page.locator('.action-widget');
  await expect(w.getByText('Put a tab in place of the spaces', { exact: true })).toBeVisible();
  for (let i = 0; i < 6 && ((await w.locator('.focused').textContent()) ?? '') !== 'Put a tab in place of the spaces'; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => disk('Makefile')).toBe(`${made}\ntest:\n\techo hi\n\techo bad\n`);
  await expect(editor.locator('.squiggly-error')).toHaveCount(0);
  await expect(tree(page).getByRole('treeitem', { name: 'Makefile' }).locator('.count.bad')).toHaveCount(0);
  await expect(makes).toHaveCount(0);

  // a makefile in another folder than the main file: its commands go there first; a name typed with the Makefile kind
  // gets .make
  await tree(page).getByRole('treeitem', { name: 'tools' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New file…' }).click();
  await name.fill('c64');
  await kinds.getByRole('button', { name: 'Makefile' }).click();
  await expect(name).toHaveValue('c64.make');
  await name.press('Enter');
  await expect(tree(page).getByRole('treeitem', { name: 'c64.make' })).toBeVisible();
  await expect.poll(lang).toBe('makefile');
  expect(disk('tools/c64.make')).toContain('\nDIR  = ..\nIN   = cd "$(DIR)" &&\n');
  // (none of them is a source: the check is the main file's as before)
  await expect(page.locator('.scr-check')).toContainText('Ready');
});

test('what comes next is suggested in the Assembler\'s editor: a branch back to the loop above, the $ after #, the other half of an address and where it goes; Tab takes the grey text, and Settings turns it off', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'next');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '    lda #$90', '!:', '    cmp $d012', ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor');
  const ghost = editor.locator('.ghost-text-decoration');
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');

  // a branch after the wait for the raster: back to the !: above
  await page.keyboard.type('    bne ');
  await expect(ghost).toHaveText('!-');
  await shot(page, '90-asm-next');
  // the editor follows the light/dark switch, and the suggestion is there in both (the space typed again)
  for (const name of ['91-asm-next-light', null]) {
    // (in Settings → General: the title bar has no theme button, spec 14.1 Titelraden)
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const set = page.getByRole('dialog', { name: 'Settings' });
    await set.getByRole('tab', { name: 'General' }).click();
    await set.getByLabel('Theme', { exact: true }).selectOption(name ? 'light' : 'dark');
    await set.getByRole('button', { name: 'Save settings' }).click();
    await expect(set).toBeHidden();
    await expect(editor.locator('.monaco-editor').first()).toHaveClass(name ? /(^|\s)vs(\s|$)/ : /(^|\s)vs-dark(\s|$)/);
    await editor.locator('.view-lines').click();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(' ');
    await expect(ghost).toHaveText('!-');
    if (name) await shot(page, name);
  }
  await page.keyboard.press('Tab');
  await expect(ghost).toHaveCount(0);
  await expect.poll(disk).toContain('    cmp $d012\n    bne !-');
  // after # a $
  await page.keyboard.press('Enter');
  await page.keyboard.type('lda #');
  await expect(ghost).toHaveText('$');
  await page.keyboard.press('Tab');
  await page.keyboard.type('00');
  await expect.poll(disk).toContain('    bne !-\n    lda #$00');
  // typing on over the grey text keeps what fits it, and what does not fit makes it go away
  await page.keyboard.press('Enter');
  await page.keyboard.type('ldx #');
  await expect(ghost).toHaveText('$');
  await page.keyboard.type('5');
  await expect(ghost).toHaveCount(0);
  // the two halves of an address: #< and its store, then #> and the address after it
  await page.keyboard.press('Enter');
  await page.keyboard.type('lda #<start');
  await page.keyboard.press('Enter');
  await page.keyboard.type('sta $0314');
  await page.keyboard.press('Enter');
  await page.keyboard.type('lda #');
  await expect(ghost).toHaveText('>start');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.type('sta ');
  await expect(ghost).toHaveText('$0315');
  await page.keyboard.press('Tab');
  await expect.poll(disk).toContain('    lda #<start\n    sta $0314\n    lda #>start\n    sta $0315');
  // a loop with a name: after its first letters it is the one chosen in the list, and Tab takes it there
  await page.keyboard.press('Enter');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('loop:');
  await page.keyboard.press('Enter');
  await page.keyboard.type('    dex');
  await page.keyboard.press('Enter');
  await page.keyboard.type('bne ');
  await expect(ghost).toHaveText('loop');
  await page.keyboard.type('lo');
  const row = editor.locator('.suggest-widget .monaco-list-row.focused');
  await expect(row).toContainText('loop');
  await expect(row).toContainText('the loop above');
  await page.keyboard.press('Tab');
  await expect.poll(disk).toContain('loop:\n    dex\n    bne loop');
  // Esc removes the grey text, and Tab is a tab again
  await page.keyboard.press('Enter');
  await page.keyboard.type('rts');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('wait:');
  await page.keyboard.press('Enter');
  await page.keyboard.type('    bit $d011');
  await page.keyboard.press('Enter');
  await page.keyboard.type('bpl ');
  await expect(ghost).toHaveText('wait');
  await page.keyboard.press('Escape');
  await expect(ghost).toHaveCount(0);
  await page.keyboard.type('wait');
  await expect.poll(disk).toContain('wait:\n    bit $d011\n    bpl wait');
  // the program is what was meant
  await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 10_000 });

  // Settings → General turns it off: nothing grey, and Tab is a tab
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.getByRole('tab', { name: 'General', exact: true }).click();
  await settings.getByLabel('Suggest what comes next as I type').uncheck();
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(settings).toBeHidden();
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('lda #');
  await page.waitForTimeout(600);
  await expect(ghost).toHaveCount(0);
  await page.keyboard.type('1');
  await expect.poll(disk).toContain('    bpl wait\n    lda #1');
});

test("the Assembler's toolbar is one row in the window as it opens: Split, Cycles, Block and C64 screen as icons, Build and Release… in Run's menu, what Debug runs in in Debug's, the language in the status bar", async ({ workDir: work, app, page }) => {
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('bar');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const bar = page.locator('.asm-toolbar'), menu = page.getByRole('menu');

  await test.step('one row that holds all of it, the check in words; no Language button, the status bar says it', async () => {
    expect(await bar.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await expect(page.locator('.scr-check')).toHaveText(/Ready · \d+ bytes, starts at \$080e/);
    expect(await page.locator('.scr-check').evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await expect(page.getByRole('button', { name: 'Language' })).toHaveCount(0);
    await expect(statusBar(page)).toContainText('Kick Assembler 5.x');
    // the views' buttons are their icons, their names for screen readers and in their tooltips
    for (const name of ['Split', 'Cycles', 'Format assist', 'Insert block', 'C64 screen']) {
      const b = bar.getByRole('button', { name, exact: true });
      await expect(b).toBeVisible();
      expect((await b.boundingBox())!.width).toBeLessThanOrEqual(32);
    }
    await expect(bar.getByRole('button', { name: 'Split', exact: true })).toHaveAttribute('title', /^Split the editor/);
    await expect(bar.getByRole('button', { name: /^Build$|^Release/ })).toHaveCount(0);
    await expect(bar.getByRole('combobox')).toHaveCount(0);
    // no name to type over the tab's (Rename… is in the tab's menu)
    await expect(bar.getByRole('textbox')).toHaveCount(0);
  });

  await test.step('Run\'s arrow: where Run starts it (Mimir\'s C64 ticked, VICE), Build, Release… and the external debugger, with their keys; a second click closes it', async () => {
    const more = bar.getByRole('button', { name: 'Build and release' });
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('menuitemcheckbox')).toHaveText([/^Mimir's C64: build main\.asm with KickAss\.jar and run it there, Debug going on\s*Ctrl\+Enter$/, /^VICE \(x64sc\): build main\.asm with KickAss\.jar and start it there$/]);
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Mimir's C64/ })).toBeChecked();
    await expect(menu.getByRole('menuitem')).toHaveText([/^C64 Ultimate, a real C64 on the network: build main\.asm with KickAss\.jar and run it there\s*Alt\+F5$/, /^C64 Ultimate…: its window/, /^Build main\.asm with KickAss\.jar, without starting it\s*Ctrl\+Shift\+B$/, /^Release…/, /^Start it in Retro Debugger or C64 Debugger\s*Shift\+F5$/]);
    // (beside Run, under it)
    const run = (await bar.getByRole('button', { name: /^Run/ }).boundingBox())!, m = (await more.boundingBox())!;
    expect(Math.abs(m.x - (run.x + run.width))).toBeLessThan(2);
    await more.click();
    await expect(menu).toBeHidden();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  await test.step('Debug\'s arrow: what it runs in, picked there and kept', async () => {
    await asmRunsIn(page, 'memory');
    await expect(bar.getByRole('button', { name: /^Debug/ })).toHaveAttribute('title', /^Debug: start the program in Mimir's 6510/);
    await expect(bar.getByRole('button', { name: 'What Debug runs in' })).toHaveAttribute('title', /memory only$/);
    await asmRunsIn(page, 'c64');
    await expect(bar.getByRole('button', { name: /^Debug/ })).toHaveAttribute('title', /^Debug in the whole C64/);
  });
});

test("the Assembler's output panel starts folded to its tabs: Cycles, a failed build and the like open it for now, the user's own open is kept", async ({ workDir: work, app, page }) => {
  // (the fixture keeps it open for the other tests: the default here)
  await page.evaluate(() => localStorage.removeItem('kr.asmLayout'));
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('out');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const tabs = page.getByRole('tablist', { name: 'Output of the Assembler' }), toggle = page.getByRole('button', { name: 'Output', exact: true });
  const kept = () => page.evaluate(() => (JSON.parse(localStorage.getItem('kr.asmLayout') ?? '{}') as { outOpen?: boolean }).outOpen ?? null);

  await test.step('folded: its tabs, nothing under them, and the code has the room', async () => {
    await expect(tabs.getByRole('tab', { name: /^Problems/ })).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#asm-out')).toHaveCount(0);
    const bar = (await tabs.boundingBox())!, code = (await page.locator('.scr-editor').boundingBox())!;
    expect(code.height).toBeGreaterThan(560);
    expect(bar.y - (code.y + code.height)).toBeLessThan(80);
  });

  await test.step('Cycles opens it for now; it is not kept', async () => {
    await page.locator('.asm-toolbar').getByRole('button', { name: 'Cycles', exact: true }).click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('tabpanel', { name: /Cycles/ })).toBeVisible();
    // (a click on another of its tabs, the panel open, keeps nothing either)
    await tabs.getByRole('tab', { name: /^Problems/ }).click();
    await expect(page.getByRole('tabpanel', { name: 'Problems' })).toBeVisible();
    expect(await kept()).toBe(false);
    await page.locator('.asm-toolbar').getByRole('button', { name: 'Cycles', exact: true }).click();
  });

  await test.step('the user folds it and opens it again: open is kept; folded again: folded is kept', async () => {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await kept()).toBe(false);
    await tabs.getByRole('tab', { name: /^Problems/ }).click();
    await expect(page.getByRole('tabpanel', { name: 'Problems' })).toBeVisible();
    expect(await kept()).toBe(true);
    await toggle.click();
    await expect(page.locator('#asm-out')).toHaveCount(0);
    expect(await kept()).toBe(false);
  });
});

test("one panel under the code in an Assembler project: Messages is a tab of the Assembler's output; the window's panel under is there for a tape, and on the other tabs", async ({ workDir: work, app, page }) => {
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await page.getByRole('button', { name: 'New…' }).click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').fill('one');
  await stubDialogs(app, { open: [work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const panels = page.getByRole('region', { name: 'Panels' }), main = page.locator('.main-tabs');
  const out = page.getByRole('tablist', { name: 'Output of the Assembler' }), messages = out.getByRole('tab', { name: /^Messages/ });
  const toggle = page.getByRole('button', { name: 'Output', exact: true });

  await test.step("no panel of the window's under the Assembler's output; Messages there, with what the notices said", async () => {
    await expect(panels).toHaveCount(0);
    await expect(messages).toHaveText(/^Messages\d+$/);
    await messages.click();
    await expect(page.getByRole('list', { name: 'Messages' }).getByRole('listitem').first()).toContainText('Created the Assembler project one');
  });

  await test.step("the status bar's count shows them there; Ctrl+J folds and opens the output", async () => {
    await out.getByRole('tab', { name: /^Problems/ }).click();
    await statusBar(page).getByTitle(/^Show the messages of this run/).click();
    await expect(messages).toHaveAttribute('aria-selected', 'true');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+j');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Control+j');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panels).toHaveCount(0);
  });

  await test.step('Clear empties it', async () => {
    await page.getByRole('tabpanel', { name: /^Messages/ }).getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByRole('tabpanel', { name: /^Messages/ })).toContainText('No messages yet');
    await expect(messages).toHaveText('Messages');
  });

  await test.step("on another tab the window's panel has Messages, as before, and the MCP tab after it (spec 13.11)", async () => {
    await main.getByRole('tab', { name: 'Graphics' }).click();
    await expect(panels.getByRole('tab')).toHaveText([/^Messages/, 'MCP']);
    await main.getByRole('tab', { name: 'Assembler' }).click();
    await expect(panels).toHaveCount(0);
  });

  await test.step('a tape: the panel under has its Tape tab alone on the Assembler tab', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/mimir-demo.tap')] });
    await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
    await main.getByRole('tab', { name: 'Assembler' }).click();
    await expect(panels.getByRole('tab')).toHaveText([/^Tape/]);
    await main.getByRole('tab', { name: 'Graphics' }).click();
    await expect(panels.getByRole('tab')).toHaveText([/^Messages/, /^Tape/, 'MCP']);
  });
});

test('snapshots in the Assembler\'s debugger: the whole C64 kept as it stands and set back to it, by the button beside Stop and by Ctrl+F9; they go when the Debug stops, and memory only has none', async ({ workDir: work, app, page }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'snaps');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:', '        ldx #5', 'loop:   jsr count', '        dex', '        bne loop', '        ldy #3',
    'wait:   lda $d012', '        cmp #$80', '        bne wait', '        rts', 'count:  inc $c000', '        rts', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const tools = page.getByRole('group', { name: 'Debugging' });
  const step = tools.getByRole('button', { name: /^Step/ });
  const snaps = tools.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');

  await test.step('memory only has no snapshots', async () => {
    await asmRunsIn(page, 'memory');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3');
    await expect(snaps).toHaveCount(0);
    await tools.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('the whole C64: a snapshot with the button, another with Ctrl+F9 in the code, and the C64 set back to each', async () => {
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    await step.click();
    await expect(status).toContainText('main.asm line 4');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
    await snaps.click();
    await expect(box).toContainText('No snapshot is taken yet');
    await expect(box).toContainText('Kept while this Debug goes on');
    await box.getByRole('button', { name: /^Take a snapshot/ }).click();
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$\w{4}, main\.asm line 4/)).toBeVisible();
    await expect(taken).toHaveCount(1);
    await expect(taken.first()).toContainText('main.asm line 4');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    // (the debugger's buttons all in the toolbar with it: Stop not pushed out)
    const bar = page.locator('.scr-main .toolbar').first();
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // into the routine and back, X counted down; a second one with its key, the code in focus
    for (const line of [12, 13, 5, 6]) { await step.click(); await expect(status).toContainText(`main.asm line ${line}`); }
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 2 taken at \d+\.\d+ s, \$\w{4}, main\.asm line 6/)).toBeVisible();
    await expect(snaps).toContainText('2');
    await step.click();
    await expect(status).toContainText('main.asm line 4');
    // back at the first: before the routine was called, X 5; what was recorded after it stays
    await snaps.click();
    await expect(taken).toHaveCount(2);
    await box.getByRole('button', { name: 'Go to Snapshot 1' }).click();
    await expect(toast(page, /^The C64 is back at Snapshot 1, \d+\.\d+ s\. What the run recorded after it stays/)).toBeVisible();
    await expect(status).toContainText('main.asm line 4');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
    // and at the one taken last, with its key
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+Shift+F9');
    await expect(toast(page, /^The C64 is back at Snapshot 2, /)).toBeVisible();
    await expect(status).toContainText('main.asm line 6');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
  });

  await test.step('a script reads them (debug.live.snapshots), and asks for one of its own after a step and for the C64 set back to the first', async () => {
    await page.locator('.main-tabs').getByRole('tab', { name: 'Scripts' }).click();
    const editor = page.locator('.scr-editor:visible');
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText([
      'const l = debug.live, a = l.snapshot("Snapshot 1"), b = l.snapshot();',
      'print(l.project, l.snapshots.map(s => s.name + " " + s.x).join("|"), b.where.includes("main.asm line 6"), (b.peek(0xc000) - a.peek(0xc000)) & 255, b.earlier, a.diff(b, 0xc000, 0xc100).length);',
      'l.step();',
      'l.takeSnapshot("from the script");',
      'l.restoreSnapshot(a);',
    ].join('\n') + '\n');
    await page.locator('button.scr-run:visible').click();
    await expect(page.getByLabel('What the run printed')).toHaveText('assembler Snapshot 1 5|Snapshot 2 4 true 1 false 1', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toHaveText(['the debugger: step, then take the snapshot "from the script", then set the C64 back to the snapshot "Snapshot 1"']);
    await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
    await expect(status).toContainText('main.asm line 4', { timeout: 30_000 });
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$05');
    await expect(snaps).toContainText('3');
    await snaps.click();
    await expect(taken.first()).toContainText('from the script');
    await expect(taken.first()).toContainText('main.asm line 4');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('they go when the Debug stops: the next Debug has none', async () => {
    await tools.getByRole('button', { name: 'Stop' }).click();
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    await expect(snaps).not.toContainText(/\d/);
    await snaps.click();
    await expect(box).toContainText('No snapshot is taken yet');
    await page.keyboard.press('Escape');
    await tools.getByRole('button', { name: 'Stop' }).click();
    await asmRunsIn(page, 'memory');
  });
});

test('graphs of data in the Assembler: the Graphs button draws a curve of the values a table\'s lines write in a box above them (a marked block\'s under its @block line), not of text or code; a click picks a value, a double-click puts the caret on its line; off again', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'graphs');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', //                                 1
    'start:  ldx #0', //                                       2
    '        lda sine,x', //                                   3
    '        rts', //                                          4
    'sine:', //                                                5
    '        .fill 64, 128 + 120*sin(toRadians(i*360/64))', // 6
    'msg:    .text "HELLO WORLD, HELLO"', //                   7
    '// @block table', //                                      8
    'speeds:', //                                              9
    '        .byte 1, 2, 3, 4, 5, 6, 7, 8', //                 10
    'fast:   .byte 9, 10, 11, 12', //                          11
    '// @end', //                                              12
    ''].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const editor = page.locator('.scr-editor');
  const button = page.getByRole('button', { name: 'Graphs', exact: true });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.asm-graph')).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const sine = page.getByRole('group', { name: 'Graph of the values of line 6' });
  const speeds = page.getByRole('group', { name: 'Graph of the values of lines 10–11' });
  await expect(sine).toBeVisible({ timeout: 15_000 });
  await expect(speeds).toBeVisible();
  // none for the text or the code
  await expect(page.locator('.asm-graph')).toHaveCount(2);
  await expect(sine.locator('.dgraph-what')).toHaveText('64 bytes');
  await expect(speeds.locator('.dgraph-what')).toHaveText('12 bytes');
  // the sine's between its label and its .fill; the table's under its @block line, above its label
  const at = async (t: string) => (await editor.locator('.view-line', { hasText: t }).first().boundingBox())!;
  // (the window's analysis of the program, which comes a moment later, calls the sine code: it keeps its graph)
  await page.waitForTimeout(1500);
  await expect(page.locator('.asm-graph')).toHaveCount(2);
  const s = (await sine.boundingBox())!, t = (await speeds.boundingBox())!;
  expect(s.y).toBeGreaterThanOrEqual((await at('sine:')).y + 10);
  expect(s.y + s.height).toBeLessThanOrEqual((await at('.fill 64')).y + 2);
  expect(t.y).toBeGreaterThanOrEqual((await at('@block table')).y + 10);
  expect(t.y + t.height).toBeLessThanOrEqual((await at('speeds:')).y + 2);

  // the value under the pointer: the sine's top, the 17th
  const plot = sine.locator('.dgraph-plot'), pb = (await plot.boundingBox())!;
  const x = (k: number) => pb.x + ((k + 0.5) / 64) * pb.width, y = pb.y + pb.height / 2;
  await page.mouse.move(x(16), y);
  await expect(sine.getByTestId('graph-value')).toHaveText(/ · #16: \$f8 \(248\)$/);
  // a click picks its byte: the window's cursor on it, which the graph marks (the caret stays)
  await expect(async () => {
    await page.mouse.click(x(16), y);
    await expect(sine.locator('.dgraph-cur')).toHaveCount(1, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await page.mouse.move(pb.x + pb.width / 2, pb.y - 40);
  await expect(sine.getByTestId('graph-value')).toHaveText(/ · #16: \$f8 \(248\)$/);
  // a double-click on a value of the table: the caret on the line that writes it
  const tb = (await speeds.locator('.dgraph-plot').boundingBox())!;
  await page.mouse.dblclick(tb.x + (9.5 / 12) * tb.width, tb.y + tb.height / 2);
  await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('11');
  await shot(page, '42-asm-graphs');

  // typed: drawn again from the check of it
  await page.keyboard.press('End');
  await page.keyboard.type(', 13, 14, 15, 16');
  await expect(speeds.locator('.dgraph-what')).toHaveText('16 bytes', { timeout: 10_000 });

  // off: no graphs, the button the listing's Data graphs too
  await button.click();
  await expect(page.locator('.asm-graph')).toHaveCount(0);
  await closeProject(page, 'graphs');
});

test('drive 8 in the Assembler\'s debugger, as in the re-assembler\'s: the project\'s disk (the program and its data files) or a disk mounted, the timeline\'s Disk drive, Disk map and Memory lanes, where a load went, a stop on loads', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'drive');
  mkdirSync(dir);
  // the program LOADs "LEVEL" with the KERNAL (device 8, as it is saved), then changes the border for ever
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:  lda #1', '        ldx #8', '        ldy #1', '        jsr $ffba', '        lda #5', '        ldx #<name', '        ldy #>name',
    '        jsr $ffbd', '        lda #0', '        jsr $ffd5', 'done:   inc $d020', '        jmp done', 'name:   .text "LEVEL"', '',
  ].join('\n'));
  // the level: a program at $4000 in the folder; a note that does not go on the disk; a disk of the folder with
  // another LEVEL, at $5000
  writeFileSync(join(dir, 'level.prg'), makePrg(0x4000, Uint8Array.from({ length: 600 }, (_, i) => i & 255)));
  writeFileSync(join(dir, 'notes.txt'), 'not on the disk\n');
  const other = DiskEdit.format('d64', 'LEVELS', '02');
  other.add('LEVEL', makePrg(0x5000, Uint8Array.from({ length: 300 }, (_, i) => (i * 3) & 255)));
  writeFileSync(join(dir, 'levels.d64'), other.bytes);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' }), status = dbgPanel.getByRole('status');
  const tools = page.getByRole('group', { name: 'Debugging' }), tabs = page.locator('.main-tabs');
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ }), tag = screen.getByRole('group', { name: /^At \d/ });
  /** Debug, on until the LOAD has brought all its `bytes` (the KERNAL's serial bus: a few seconds of the C64's), Pause */
  const loaded = async (bytes: number) => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2', { timeout: 30_000 });
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(async () => Number(/; drive 8: [1-9]\d* sectors? read; 1 KERNAL call; (\d+) bytes of memory written with what they brought$/.exec((await loads.getAttribute('aria-label')) ?? '')?.[1] ?? 0), { timeout: 90_000 }).toBeGreaterThanOrEqual(bytes);
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
  };
  /** the place in the timeline's lane at `dy` under its top whose pointer's words match `words`, from the left (past
   *  the run's end, where no words come, the pointer is not waited at long) */
  const findAt = async (dy: number, words: RegExp) => {
    const box = (await loads.boundingBox())!, seen: string[] = [];
    for (let x = box.x + 44; x < box.x + box.width - 2; x += 2) {
      await page.mouse.move(x, box.y + dy);
      const tx = (await tag.textContent({ timeout: 100 }).catch(() => '')) ?? '';
      if (tx) seen.push(tx.replace(/^[\d.]+ s/, ''));
      if (words.test(tx)) { await expect(tag).toContainText(words); return { x, y: box.y + dy }; }
    }
    throw new Error(`nothing in the timeline says ${words}; the last words: ${seen.slice(-3).join(' | ')}`);
  };

  await test.step('no disk mounted: drive 8 has the project\'s disk, the program and its data file; the drive\'s lanes, and where the load went', async () => {
    await loaded(600);
    await expect(toast(page, /^Drive 8 has the project's disk: MAIN, LEVEL \(2 files\): the program and the folder's data files, as Export to a disk image puts them on/)).toBeVisible();
    // the Views the re-assembler's debugger has with a drive: the drive, its disk map, where the loads went
    expect(await screenView(screen, 'Disk drive')).toBe(true);
    expect(await screenView(screen, 'Memory')).toBe(true);
    await screenView(screen, 'Disk map', true);
    await expect(screen.getByRole('group', { name: /^Disk map of drive \(the project's disk\): [1-9]\d* of 683 sectors read$/ })).toBeVisible();
    await screenView(screen, 'Disk map', false);
    const read = await findAt(30, /reading "LEVEL"/);
    await expect(tag).toContainText('Drive CPU: ');
    expect(read.x).toBeGreaterThan(0);
    // where LEVEL's bytes went (no line of the sources has $4000): a click shows them in Memory
    const mem = await findAt(13 + 34 + 12 + 6, /Memory: \$4000–\$4257 \(600 bytes\) from "LEVEL" off the drive/);
    await shot(page, 'asm-drive-timeline');
    await page.mouse.click(mem.x, mem.y);
    await expect(tabs.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.gfxv-live')).toContainText('the memory of the program being debugged');
    await expect(page.getByLabel('Memory dump').locator('[data-a="16385"].mon-b')).toHaveText('01');
    await tabs.getByRole('tab', { name: 'Assembler' }).click();
  });

  await test.step('a stop on loads from the timeline\'s right-click: Debug again stops at the KERNAL\'s LOAD of "LEVEL", its row in the panel takes it away', async () => {
    const at = await findAt(30, /reading "LEVEL"/);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(page.getByRole('menuitemcheckbox', { name: 'When the drive reads "LEVEL"' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('menuitemcheckbox', { name: 'Going back in time (Rewind)' })).toBeVisible();
    await page.getByRole('menuitemcheckbox', { name: 'At the next KERNAL LOAD of "LEVEL"' }).click();
    await expect(toast(page, 'The run stops at the next KERNAL LOAD of "LEVEL"')).toBeVisible();
    await tools.getByRole('button', { name: 'Stop' }).click();
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2', { timeout: 30_000 });
    const list = dbgPanel.getByRole('table', { name: 'Stops on loads' });
    await expect(list.getByRole('row')).toHaveCount(1);
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect(toast(page, 'Stopped: the program calls the KERNAL\'s LOAD of "LEVEL" (device 8, secondary address 1)')).toBeVisible({ timeout: 30_000 });
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await list.getByRole('button', { name: 'Remove the stop at the next KERNAL LOAD of "LEVEL"' }).click();
    await expect(list).toBeHidden();
    await tools.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('a disk of the folder mounted from its menu goes into drive 8 instead: its LEVEL is the one loaded, at $5000', async () => {
    await tree(page).getByRole('treeitem', { name: /levels\.d64/ }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Mount in drive 8' }).click();
    await expect(toast(page, /^Mounted levels\.d64: /)).toBeVisible();
    await loaded(300);
    await findAt(13 + 34 + 12 + 6, /Memory: \$5000–\$512b \(300 bytes\) from "LEVEL" off the drive/);
    await page.mouse.move(0, 0);
    await screenView(screen, 'Disk map', true);
    await expect(screen.getByRole('group', { name: /^Disk map of levels\.d64: [1-9]\d* of 683 sectors read$/ })).toBeVisible();
    await screenView(screen, 'Disk map', false);
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
  });
  await closeProject(page, 'drive');
});

test('the drive\'s code beside the code in the Assembler\'s debugger (C64 + drive), as in the re-assembler\'s: the program\'s own drive code on its lines of the sources, a breakpoint in the drive\'s code, a step of the drive\'s alone, its RAM written over live, a breakpoint on a line of the drive code from the column', async ({ workDir: work, app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'drvcode');
  mkdirSync(dir);
  // the program sends its drive code to the 1541's $0500 with M-W and starts it with M-E, then changes the border for
  // ever; the drive code (a .pseudopc block, lines 32-35) counts in its RAM for ever
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:  lda #15', '        ldx #8', '        ldy #15', '        jsr $ffba', '        lda #0', '        jsr $ffbd', '        jsr $ffc0',
    '        ldx #15', '        jsr $ffc9', '        ldy #0', 'mw:     lda mwcmd,y', '        jsr $ffd2', '        iny', '        cpy #dend - mwcmd', '        bne mw', '        jsr $ffcc',
    '        ldx #15', '        jsr $ffc9', '        ldy #0', 'me:     lda mecmd,y', '        jsr $ffd2', '        iny', '        cpy #5', '        bne me', '        jsr $ffcc',
    'done:   inc $d020', '        jmp done', 'mwcmd:  .byte $4d, $2d, $57, $00, $05, dend - dstart', 'dstart:', '.pseudopc $0500 {',
    'dloop:  inc $0300', '        lda $0300', '        sta $0301', '        jmp dloop', '}', 'dend:', 'mecmd:  .byte $4d, $2d, $45, $00, $05', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await asmRunsIn(page, 'c64');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' }), status = dbgPanel.getByRole('status');
  const tools = page.getByRole('group', { name: 'Debugging' });
  const col = page.getByRole('region', { name: 'Drive code, live' }), where = col.getByRole('status', { name: 'Where the drive\'s CPU is' });
  const code = col.getByRole('table', { name: 'The drive\'s memory as code' }), bps = col.getByRole('group', { name: 'Breakpoints in the drive\'s code' });
  const row = (a: string) => code.locator('tr', { has: page.locator('td.live-adr', { hasText: new RegExp(`^${a}$`) }) });
  const follow = tools.getByRole('button', { name: 'C64 + drive' });

  await test.step('C64 + drive shows the 1541 beside the code: in the DOS\'s idle loop before the program sends it anything', async () => {
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 2', { timeout: 30_000 });
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await expect(col).toBeHidden();
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    // (in its DOS ROM: the idle loop, or the disk controller's job loop its interrupt runs)
    await expect(where).toContainText(/Drive 8: \$[c-f][0-9a-f]{3} /);
    await expect(col.getByRole('table', { name: 'The drive\'s registers' })).toBeVisible();
  });

  await test.step('a breakpoint typed at $0500 (the code is not sent yet): Continue stops when the drive gets there, its line of the sources shown in the column and marked in the editor', async () => {
    await col.getByRole('textbox', { name: 'Address of a new breakpoint in the drive\'s code' }).fill('$0500');
    await col.getByRole('textbox', { name: 'Address of a new breakpoint in the drive\'s code' }).press('Enter');
    await expect(bps).toContainText('$0500');
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect(toast(page, 'Stopped: drive 8 is at its breakpoint at $0500, before the instruction there runs')).toBeVisible({ timeout: 30_000 });
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(where).toContainText('Drive 8: $0500 main.asm line 32');
    await expect(where).toContainText('at its breakpoint');
    // the program's own drive code: its lines of the sources, with a link to each
    await expect(row('0500')).toHaveClass(/at-pc/);
    await expect(row('0500').locator('.live-text')).toHaveText('dloop:  inc $0300');
    await expect(row('0503').locator('.live-text')).toHaveText('lda $0300');
    await expect(row('0509').getByRole('button', { name: 'main.asm:35' })).toBeVisible();
    // (the editor at the drive's line, marked as the drive's)
    await expect(page.locator('.monaco-editor .asm-drive-pc-line')).toHaveCount(1);
    await shot(page, 'asm-drive-code');
    // (the code keeps its room beside the drive's code, the debugger's panel and the C64 screen)
    expect((await page.locator('.asm-panes').boundingBox())!.width).toBeGreaterThan(280);
    await expect(page.locator('.monaco-editor .asm-drive-pc-line')).toBeVisible();
  });

  await test.step('Step in the column\'s head: one instruction of the drive\'s, on its next line', async () => {
    await col.getByRole('button', { name: 'Step the drive' }).click();
    await expect(where).toContainText('Drive 8: $0503 main.asm line 33');
    await expect(row('0503')).toHaveClass(/at-pc/);
  });

  await test.step('the drive\'s RAM written over where it stands: an instruction typed over a line goes in, that line no longer the program\'s; what cannot be assembled is said', async () => {
    await row('0503').hover();
    await row('0503').getByRole('button', { name: 'Write over $0503' }).click();
    const field = col.getByRole('textbox', { name: 'Write over $0503 in the drive\'s RAM' });
    await expect(field).toHaveValue(/^lda \$0300$/i);
    await field.fill('lda $0301');
    await field.press('Enter');
    await expect(toast(page, /^Wrote ad 01 03 at \$0503 in drive 8's RAM/)).toBeVisible();
    await expect(field).toBeHidden();
    await expect(row('0503').locator('.live-bytes')).toHaveText(/ad 01 03/i);
    await expect(row('0503').locator('.live-text')).toHaveText(/lda \$0301/i);
    await expect(row('0503').getByRole('button', { name: /main\.asm:/ })).toHaveCount(0);
    // something that is not an instruction: said under the field, nothing written
    await row('0506').hover();
    await row('0506').getByRole('button', { name: 'Write over $0506' }).click();
    const bad = col.getByRole('textbox', { name: 'Write over $0506 in the drive\'s RAM' });
    await bad.fill('jmp nowhere');
    await bad.press('Enter');
    await expect(col.getByRole('alert')).toHaveText('Unknown symbol "nowhere"');
    await expect(bad).toHaveAttribute('aria-invalid', 'true');
    await bad.press('Escape');
    await expect(bad).toBeHidden();
    await expect(row('0506').locator('.live-text')).toHaveText('sta $0301');
  });

  await test.step('as the program runs on, only the lines round the drive\'s PC are drawn, the room of the others kept; all of them are there again when it stops', async () => {
    // (the breakpoint at $0500 taken away from its chip: the drive runs on in its loop)
    await bps.getByRole('button', { name: 'Remove the drive\'s breakpoint at $0500' }).click();
    await expect(bps).not.toContainText('$0500');
    const rows = code.locator('tr.live-row'), gaps = code.locator('tr.live-gap');
    /** the lines drawn and how high they and the room left empty are together */
    const drawn = () => code.evaluate(t => ({ lines: t.querySelectorAll('tr.live-row').length, high: Math.round(t.getBoundingClientRect().height) }));
    await expect(gaps).toHaveCount(0);
    const stopped = await drawn();
    // (four pages of the drive's memory, 20 px a line)
    expect(stopped.lines).toBeGreaterThan(300);
    expect(stopped.high).toBe(stopped.lines * 20);
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect(tools.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(gaps).not.toHaveCount(0);
    // (those the box shows, and four above and four below them: what its height has room for at 20 px a line, and
    // one more as it is scrolled to a part of a line)
    const room = await code.evaluate(t => Math.ceil(t.parentElement!.clientHeight / 20));
    expect(room).toBeGreaterThan(8);
    await expect.poll(async () => (await drawn()).lines).toBeLessThanOrEqual(room + 9);
    expect(await rows.count()).toBeGreaterThanOrEqual(Math.min(room, 20));
    // (the lines stand where they stood: the table is as high as with all its lines, the PC's line in view)
    await expect.poll(async () => (await drawn()).high).toBe(stopped.high);
    await expect(code.locator('tr.at-pc')).toBeInViewport();
    // the column follows the drive as it runs: where it is said in its head (drawn some ten times a second)
    // (the drive is in the program's drive code, on its lines of the sources)
    await expect(where).toContainText(/Drive 8, live: \$05[0-9a-f]{2} main\.asm line 3[2-5]/, { timeout: 30_000 });
    await tools.getByRole('button', { name: 'Pause' }).click();
    await expect(tools.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(gaps).toHaveCount(0);
    expect((await drawn()).lines).toBeGreaterThan(300);
    await expect(code.locator('tr.at-pc')).toBeInViewport();
  });

  await test.step('the dot before a line of the program\'s drive code is the breakpoint on its line of the sources: Continue stops the drive there', async () => {
    await row('0509').getByRole('button', { name: 'Drive breakpoint at $0509' }).click();
    await expect(bps).toContainText('$0509');
    await expect(bps.locator('.drv-bp', { hasText: '$0509' })).toHaveAttribute('title', /On main\.asm line 35/);
    await expect(page.locator('.monaco-editor .scr-bp')).toHaveCount(1);
    await tools.getByRole('button', { name: /^Continue/ }).click();
    await expect(toast(page, 'Stopped: drive 8 is at the breakpoint on main.asm line 35 ($0509), before the instruction there runs')).toBeVisible({ timeout: 30_000 });
    await expect(where).toContainText('Drive 8: $0509 main.asm line 35');
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(dbgPanel).toBeHidden();
    // (the line's breakpoint stays in the editor's margin)
    await expect(page.locator('.monaco-editor .scr-bp')).toHaveCount(1);
  });
  await closeProject(page, 'drvcode');
});

test('the program\'s drive code beside the code when nothing is debugged (Drive code): its .pseudopc block at the addresses it runs at, a line written over in its source with its label and comment kept, bytes as .byte, what does not assemble said, the dot as the line\'s breakpoint, dimmed while the program does not assemble', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'drvbuilt');
  mkdirSync(dir);
  // the program of the live column's test: its drive code (a .pseudopc block, lines 32-35) sent with M-W
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:  lda #15', '        ldx #8', '        ldy #15', '        jsr $ffba', '        lda #0', '        jsr $ffbd', '        jsr $ffc0',
    '        ldx #15', '        jsr $ffc9', '        ldy #0', 'mw:     lda mwcmd,y', '        jsr $ffd2', '        iny', '        cpy #dend - mwcmd', '        bne mw', '        jsr $ffcc',
    '        ldx #15', '        jsr $ffc9', '        ldy #0', 'me:     lda mecmd,y', '        jsr $ffd2', '        iny', '        cpy #5', '        bne me', '        jsr $ffcc',
    'done:   inc $d020', '        jmp done', 'mwcmd:  .byte $4d, $2d, $57, $00, $05, dend - dstart', 'dstart:', '.pseudopc $0500 {',
    'dloop:  inc $0300', '        lda $0300 // the count', '        sta $0301', '        jmp dloop', '}', 'dend:', 'mecmd:  .byte $4d, $2d, $45, $00, $05', '',
  ].join('\n'));
  const disk = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const btn = page.getByRole('button', { name: 'Drive code', exact: true });
  const col = page.getByRole('region', { name: 'Drive code, as built' }), code = col.getByRole('table', { name: 'The program\'s drive code' });
  const row = (a: string) => code.locator('tr', { has: page.locator('td.live-adr', { hasText: new RegExp(`^${a}$`) }) });
  const pen = async (a: string) => { await row(a).hover(); await row(a).getByRole('button', { name: `Write over $${a} in main.asm` }).click(); };
  const editor = page.locator('.scr-editor');

  await test.step('Drive code in the toolbar shows the block at $0500, a line for each statement with its line of the sources', async () => {
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await expect(col).toBeHidden();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect(col.getByRole('status', { name: 'The program\'s drive code' })).toHaveText('Drive code: $0500-$050b 12 bytes, as built');
    await expect(code.locator('tr.drv-block-head')).toHaveText(/^\$0500-\$050b · at \$08[0-9a-f]{2} in the program$/);
    await expect(code.locator('td.live-adr')).toHaveText(['0500', '0503', '0506', '0509']);
    await expect(row('0500').locator('.live-text')).toHaveText('dloop:  inc $0300');
    await expect(row('0503').locator('.live-text')).toHaveText('lda $0300 // the count');
    await expect(row('0503').locator('.live-bytes')).toHaveText('ad 00 03');
    await expect(row('0509').getByRole('button', { name: 'main.asm:35' })).toBeVisible();
    await shot(page, 'asm-drive-built');
    // (the code keeps its room beside it)
    expect((await page.locator('.asm-panes').boundingBox())!.width).toBeGreaterThan(280);
  });

  await test.step('the pencil writes a line over in its source: the statement in the field, the comment and the label kept', async () => {
    await pen('0503');
    const field = col.getByRole('textbox', { name: 'Write over main.asm line 33 at $0503' });
    await expect(field).toHaveValue('lda $0300');
    await field.fill('lda $0301');
    await field.press('Enter');
    await expect(toast(page, 'Wrote main.asm line 33: lda $0301 (ad 01 03 at $0503 in the drive)')).toBeVisible();
    await expect(field).toBeHidden();
    await expect(row('0503').locator('.live-text')).toHaveText('lda $0301 // the count');
    await expect(row('0503').locator('.live-bytes')).toHaveText('ad 01 03');
    await expect.poll(() => disk()[32]).toBe('        lda $0301 // the count');
    // a line with a label: the label kept
    await pen('0500');
    const first = col.getByRole('textbox', { name: 'Write over main.asm line 32 at $0500' });
    await expect(first).toHaveValue('inc $0300');
    await first.fill('inc $0302');
    await first.press('Enter');
    await expect(row('0500').locator('.live-text')).toHaveText('dloop:  inc $0302');
    await expect.poll(() => disk()[31]).toBe('dloop:  inc $0302');
  });

  await test.step('what the program does not assemble with is said under the field and nothing is written; bytes are written as .byte, longer than the line was', async () => {
    await pen('0506');
    const field = col.getByRole('textbox', { name: 'Write over main.asm line 34 at $0506' });
    await field.fill('jmp nowhere');
    await field.press('Enter');
    await expect(col.getByRole('alert')).toHaveText('Unknown symbol "nowhere"');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.press('Escape');
    await expect(field).toBeHidden();
    await expect(row('0506').locator('.live-text')).toHaveText('sta $0301');
    await pen('0506');
    await field.fill('ea ea ea ea');
    await field.press('Enter');
    await expect(row('0506').locator('.live-text')).toHaveText('.byte $ea, $ea, $ea, $ea');
    await expect(row('0506')).toHaveClass(/\bdata\b/);
    // (the bytes after it run a byte later: the jmp at $050a, the block one byte longer, as M-W sends it)
    await expect(code.locator('td.live-adr')).toHaveText(['0500', '0503', '0506', '050a']);
    await expect(col.getByRole('status', { name: 'The program\'s drive code' })).toHaveText('Drive code: $0500-$050c 13 bytes, as built');
    await expect.poll(() => disk()[33]).toBe('        .byte $ea, $ea, $ea, $ea');
    // Ctrl+Z in the editor takes it back, as one step
    await editor.locator('.inputarea').focus();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Z');
    await expect(row('0506').locator('.live-text')).toHaveText('sta $0301');
    await expect(code.locator('td.live-adr')).toHaveText(['0500', '0503', '0506', '0509']);
  });

  await test.step('the dot before a line is its breakpoint in the editor\'s margin, with its chip in the column', async () => {
    const bps = col.getByRole('group', { name: 'Breakpoints in the drive\'s code' });
    await row('0509').getByRole('button', { name: 'Drive breakpoint at $0509' }).click();
    await expect(row('0509').getByRole('button', { name: 'Drive breakpoint at $0509' })).toHaveAttribute('aria-pressed', 'true');
    // (the line's link shows it in the editor: Monaco draws only the lines in view)
    await row('0509').getByRole('button', { name: 'main.asm:35' }).click();
    await expect(editor.locator('.line-numbers.active-line-number')).toHaveText('35');
    await expect(editor.locator('.scr-bp')).toHaveCount(1);
    await expect(bps.locator('.drv-bp', { hasText: '$0509' })).toHaveAttribute('title', /On main\.asm line 35/);
    await bps.getByRole('button', { name: 'Remove the drive\'s breakpoint at $0509' }).click();
    await expect(editor.locator('.scr-bp')).toHaveCount(0);
    await expect(row('0509').getByRole('button', { name: 'Drive breakpoint at $0509' })).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('while the program does not assemble the code is as it was built last, dimmed, and not written over', async () => {
    await editor.locator('.inputarea').focus();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type('x');
    await expect(page.locator('.scr-check')).not.toContainText('Ready');
    await expect(col.getByRole('note')).toContainText('The program does not assemble now');
    await expect(col).toHaveClass(/\bstale\b/);
    await row('0503').hover();
    await expect(row('0503').getByRole('button', { name: /^Write over/ })).toHaveCount(0);
    await page.keyboard.press('Control+Z');
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await expect(col.getByRole('note')).toHaveCount(0);
    await row('0503').hover();
    await expect(row('0503').getByRole('button', { name: 'Write over $0503 in main.asm' })).toBeVisible();
  });

  await test.step('× closes it, Drive code opens it again', async () => {
    await col.getByRole('button', { name: 'Close the drive\'s code' }).click();
    await expect(col).toBeHidden();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    await expect(col).toBeVisible();
  });

  await test.step('Drive code is beside Debug with its name, its icon alone in a narrow window, and there with no drive code too: a click says why the column has nothing', async () => {
    // (as a disk among the view buttons it was not found: the user, 2026-12-16)
    const order = await page.locator('.asm-toolbar').evaluate(tb => [...tb.querySelectorAll('.asm-debug-split, .asm-drive-btn, .asm-settings')].map(e => e.className.split(' ').find(c => c.startsWith('asm-'))));
    expect(order).toEqual(['asm-debug-split', 'asm-drive-btn', 'asm-settings']);
    await expect(btn.locator('.drv-lbl')).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 860));
    await expect.poll(async () => (await btn.boundingBox())?.width).toBeLessThan(32);
    await expect(btn).toBeInViewport();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 920));
    await expect(btn.locator('.drv-lbl')).toBeVisible();
    // a program with no drive code
    await editor.locator('.inputarea').focus();
    await expect(editor.locator('.inputarea')).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('BasicUpstart2(start)\nstart: inc $d020\njmp start\n');
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await expect(col).toBeHidden();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await expect(btn).toHaveClass(/\bnone\b/);
    await btn.click();
    await expect(toast(page, /The program \(main\.asm\) has no drive code: Drive code shows a \.pseudopc block/)).toBeVisible();
    await expect(col).toBeHidden();
  });
  await closeProject(page, 'drvbuilt');
});

test('a snapshot of the library opened in an Assembler project closes the project, saved as it was, and Debug starts from the snapshot in the re-assembler; the Assembler\'s snapshot that is in no library is asked about first', async ({ workDir: work, userData, app, page }) => {
  // (the user: "när man öppnar ett snapshot från library, ska den ersätta pågående debug/re-assembler. Om det finns
  // osparad data, låt då användaren få chansen att spara")
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'libsnap');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', 'start:', '        ldx #5', 'loop:   dex', '        bne loop', '        rts', ''].join('\n'));
  // (a snapshot of VICE's put in the library's Snapshots by hand)
  const lib = join(userData, 'library', 'Snapshots');
  mkdirSync(lib, { recursive: true });
  writeFileSync(join(lib, 'raster-demo.vsf'), readFileSync(join(repoDir, 'fixtures', 'vsf', 'raster-demo.vsf')));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  const tools = page.getByRole('group', { name: 'Debugging' });
  const ask = page.getByRole('dialog', { name: 'The debugger\'s snapshot is not saved' });

  await test.step('the Assembler\'s Debug in the whole C64, a snapshot taken and not saved', async () => {
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$\w{4}, main\.asm line 3/)).toBeVisible();
  });

  await test.step('Debug from the library\'s snapshot: asked about the Assembler\'s snapshot, Do not save; the project is closed and the snapshot debugged in the re-assembler', async () => {
    const before = readFileSync(join(dir, 'libsnap.mimir'), 'utf8');
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    const card = page.locator('.lib-tab .lib-card[title^="raster-demo.vsf"]');
    await card.dblclick();
    await expect(ask).toContainText('The debugger\'s snapshot Snapshot 1 is in no library.');
    await ask.getByRole('button', { name: 'Do not save' }).click();
    await expect(toast(page, /^The Assembler project libsnap is closed, saved as it was: .+ opens in the re-assembler without a project/)).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, /^Debugging from .+: the C64 as the snapshot has it/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('group', { name: 'Debugging' })).toContainText('the whole C64, gone on with from the snapshot');
    await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Project libsnap' })).toHaveCount(0);
    // (nothing of the library was written: the Assembler's snapshot went with its Debug)
    expect(readdirSync(lib)).toEqual(['raster-demo.vsf']);
    // (the project's folder and file are as they were)
    expect(readFileSync(join(dir, 'libsnap.mimir'), 'utf8')).toBe(before);
    expect(JSON.parse(before).asm).toMatchObject({ lang: 'kickass' });
    await expect(tools).toHaveCount(1);
  });
});

test('a snapshot of the library of the program the sources build is debugged in the Assembler: its lines, the project left open; the Debug going on goes, its snapshot in no library asked about first; a snapshot of another build of the project is not debugged', async ({ workDir: work, userData, app, page }) => {
  // (the user: "undersök om snapshots i Assemblerns debugger kan startas från library" — "Bygg det")
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const dir = join(work, 'asmsnap');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), [
    'BasicUpstart2(start)', 'start:', '        ldx #5', 'loop:   jsr count', '        dex', '        bne loop', 'done:   jmp done',
    'count:  inc times', '        rts', 'times:  .byte 0', '',
  ].join('\n'));
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dbgPanel = page.getByRole('complementary', { name: 'Debugger' });
  const status = dbgPanel.getByRole('status'), regs = dbgPanel.getByRole('table', { name: 'Registers' });
  const tools = page.getByRole('group', { name: 'Debugging' });
  const step = tools.getByRole('button', { name: /^Step/ });
  const snaps = tools.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');
  const lib = join(userData, 'library', 'Snapshots');
  const card = page.locator('.lib-tab .lib-card[title^="kernal-load - asmsnap - Second pass.vsf"]');
  const ask = page.getByRole('dialog', { name: 'The debugger\'s snapshot is not saved' });
  const asmTab = page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' });
  const fromIt = /^Debugging from Second pass: the C64 as the snapshot has it, at \$\w{4}, main\.asm line 6/;
  // (a disk mounted as the snapshot is taken: mounted again with it, spec 10.6)
  const disk = join(work, 'kernal-load.d64'), other = join(work, 'mimir-demo.d64');
  copyFileSync(join(repoDir, 'fixtures/d64/kernal-load.d64'), disk);
  copyFileSync(join(repoDir, 'fixtures/d64/mimir-demo.d64'), other);
  await stubDialogs(app, { open: [disk] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, 'Mounted kernal-load.d64')).toBeVisible();

  await test.step('the whole C64 debugged once round the loop, a snapshot there named and saved to the library, the Debug stopped', async () => {
    await asmRunsIn(page, 'c64');
    await page.getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('main.asm line 3', { timeout: 30_000 });
    for (const line of [4, 8, 9, 5, 6]) { await step.click(); await expect(status).toContainText(`main.asm line ${line}`); }
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$\w{4}, main\.asm line 6/)).toBeVisible();
    await snaps.click();
    await taken.first().getByRole('button', { name: 'Rename Snapshot 1' }).click();
    await box.getByLabel('Name of Snapshot 1').fill('Second pass');
    await box.getByLabel('Name of Snapshot 1').press('Enter');
    await taken.first().getByRole('button', { name: 'Save Second pass to the library' }).click();
    await expect(toast(page, /^Second pass is saved to the library: Snapshots\\kernal-load - asmsnap - Second pass\.vsf/)).toBeVisible();
    await page.keyboard.press('Escape');
    await tools.getByRole('button', { name: 'Stop' }).click();
    await expect(tools).toHaveCount(0);
  });

  await test.step('Debug from it in the library: nothing asked, the Assembler\'s debugger goes on from it at its line, X as it was, the project open', async () => {
    await stubDialogs(app, { open: [other] });
    await fromFileMenu(page, 'Mount disk images (D64, G64)…');
    await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await card.dblclick();
    await expect(toast(page, 'Mounted again, as the snapshot Second pass had it: kernal-load.d64 in drive 8')).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, fromIt)).toBeVisible({ timeout: 30_000 });
    await expect(ask).toHaveCount(0);
    await expect(asmTab).toHaveAttribute('aria-selected', 'true');
    await expect(status).toContainText('main.asm line 6');
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
    await expect(page.getByRole('button', { name: 'Project asmsnap' })).toHaveCount(1);
    await expect(page.locator('.scr-dbg-note')).toContainText('Debugging in the whole C64, gone on with from the snapshot Second pass');
    // (it goes on as the run did: back round the loop)
    await step.click();
    await expect(status).toContainText('main.asm line 4');
    expect(readdirSync(lib)).toEqual(['kernal-load - asmsnap - Second pass.vsf']);
  });

  await test.step('a snapshot of this Debug taken and not saved: Debug from the library asks about it first, Do not save, and the Debug goes on from the library\'s', async () => {
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at/)).toBeVisible();
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await card.dblclick();
    await expect(ask).toContainText('The debugger\'s snapshot Snapshot 1 is in no library. Debugging from Second pass takes the place of the Debug it is of: it would be gone.');
    await expect(ask).toContainText('Debug starts from Second pass after that');
    await shot(page, 'asm-library-snapshot-ask');
    await ask.getByRole('button', { name: 'Do not save' }).click();
    await expect(status).toContainText('main.asm line 6', { timeout: 30_000 });
    await expect(regs.getByRole('row', { name: /^X/ })).toContainText('$04');
    await expect(asmTab).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'asm-library-snapshot-debug');
    expect(readdirSync(lib)).toEqual(['kernal-load - asmsnap - Second pass.vsf']);
    await tools.getByRole('button', { name: 'Stop' }).click();
  });

  await test.step('the code changed: the snapshot is of another build, and the project is not left for it', async () => {
    await page.locator('.scr-editor .view-line').first().click();
    await page.keyboard.press('Control+End');
    await expect(page.locator('.scr-check')).toContainText('Ready · 28 bytes');
    await page.keyboard.type('        nop');
    // (the sources checked again: the build is a byte longer)
    await expect(page.locator('.scr-check')).toContainText('Ready · 29 bytes');
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await card.dblclick();
    await expect(toast(page, /^Second pass is a snapshot of asmsnap that the Assembler cannot debug: the sources changed since the snapshot was taken/)).toBeVisible();
    await expect(tools).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Project asmsnap' })).toHaveCount(1);
    await expect(asmTab).toHaveCount(1);
  });
});
