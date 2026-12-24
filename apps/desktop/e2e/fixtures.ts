/* Playwright-for-Electron fixtures (spec 16). Every test starts the built app (out/main/index.js)
 * with a fresh user-data folder, so settings.json, the projects and the work autosaved in localStorage start
 * empty; the start screen is answered with "Without a project", and the demo program is loaded (`start: 'none'`
 * leaves the start screen to the test). MIMIR_E2E_EXE=<path to Mimir Studio.exe> runs the
 * same tests against a packaged app (release/<version>/win-unpacked or an installed copy). */
import { _electron as electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const appDir = resolve(__dirname, '..');
export const repoDir = resolve(appDir, '../..');
const mainEntry = join(appDir, 'out/main/index.js');
/** the `electron` package exports the path of its binary */
const electronPath = createRequire(join(appDir, 'package.json'))('electron') as string;
const packagedExe = process.env.MIMIR_E2E_EXE ? resolve(process.env.MIMIR_E2E_EXE) : null;

const tempDir = (prefix: string): string => mkdtempSync(join(tmpdir(), `mimir-e2e-${prefix}-`));

function removeDir(dir: string) {
  // Chromium helper processes can hold files for a moment after the app quits
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* left for the OS temp cleanup */ }
}

interface Fixtures {
  /** an empty folder for files the test writes, removed afterwards */
  workDir: string;
  userData: string;
  app: ElectronApplication;
  page: Page;
}

interface Options {
  /** what the page fixture answers on the start screen: work without a project (the demo), or nothing */
  start: 'without' | 'none';
}

/** The app with the profile `userData` (a test that restarts it launches it again with the same one). `asOpened`:
 *  the window keeps the place and size it opened with (the test of where it opens, spec 13.1 rememberWindow); `file`: the
 *  file it is started with, as Windows does when it is double-clicked */
export async function launchApp(userData: string, o: { asOpened?: boolean; file?: string } = {}): Promise<ElectronApplication> {
  if (packagedExe && !existsSync(packagedExe)) throw new Error(`MIMIR_E2E_EXE: ${packagedExe} does not exist`);
  if (!packagedExe && !existsSync(mainEntry)) throw new Error(`${mainEntry} is missing: run \`electron-vite build\` first (the e2e script does).`);
  // load out/renderer/index.html, never a dev server
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[0] !== 'ELECTRON_RENDERER_URL' && e[1] !== undefined));
  const profile = `--user-data-dir=${userData}`;
  // (the sound of Mimir's C64 is made and played as always, and not heard: the tests run on a computer someone sits at)
  const quiet = '--mute-audio', file = o.file ? [o.file] : [];
  const app = await electron.launch(packagedExe
    ? { executablePath: packagedExe, args: [profile, quiet, ...file], env }
    : { executablePath: electronPath, args: [mainEntry, profile, quiet, ...file], cwd: appDir, env });
  // The windows open on the desktop, under the real mouse pointer: its moves (by hand, or sent by Windows when a window
  // changes under it) would reach the page between the test's own, and one without the button held ends a drag in
  // the listing (the button was let go outside the window). Playwright's input does not come through Windows, so the
  // windows let the real mouse through to whatever is behind them.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows()) w.setIgnoreMouseEvents(true);
    electronApp.on('browser-window-created', (_e, w) => w.setIgnoreMouseEvents(true));
  });
  // The window opens at 1480 × 920 (electron/main/window-place.ts), or as much of it as a smaller screen's work area has
  // (a laptop screen of 1440 × 900 at 200 %: 1440 × 852), and the editor column then has the narrower tab row; a test
  // that starts the app again gets it where it was. The tests see the window as it opens on a screen it fits on,
  // whatever screen they run on.
  if (!o.asOpened) {
    await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.setSize(1480, 920);
      electronApp.on('browser-window-created', (_e, w) => w.setSize(1480, 920));
    });
  }
  return app;
}

/** Mimir started once more with the same profile and `file`, as a double-click on it does while Mimir runs: it gives the
 *  file to the one that runs and ends (its exit code) */
export function startAgain(userData: string, file: string): Promise<number | null> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RENDERER_URL' && k !== 'ELECTRON_RUN_AS_NODE'));
  const args = [`--user-data-dir=${userData}`, '--mute-audio', file];
  const p = spawn(packagedExe ?? electronPath, packagedExe ? args : [mainEntry, ...args], { cwd: appDir, env, stdio: 'ignore' });
  return new Promise((done, fail) => {
    const late = setTimeout(() => { p.kill(); fail(new Error('the second Mimir did not end')); }, 20_000);
    p.on('error', fail);
    p.on('exit', code => { clearTimeout(late); done(code); });
  });
}

/** The window's X (Alt+F4 and File → Exit do the same): Mimir saves and may ask about unsaved work before it closes. */
export async function pressClose(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.close(); });
}

/** A test's last app closed without its questions about unsaved work (nothing looks at that work again). */
export async function closeApp(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); }).catch(() => undefined);
  await app.close().catch(() => undefined);
}

export const test = base.extend<Fixtures & Options>({
  start: ['without', { option: true }],

  workDir: async ({}, use) => {
    const dir = tempDir('files');
    await use(dir);
    removeDir(dir);
  },

  userData: async ({}, use) => {
    const dir = tempDir('profile');
    // the VICE quicksave is looked for in the profile, never in the user's VICE settings folder (the app keeps a copy
    // of the one it finds); a test that needs one sets its own file in Settings. The library (spec 10.6) is in the
    // profile too, never in the user's documents folder
    // Windows' own dialog, which the tests answer in the main process (stubDialogs); Mimir's own picker has its tests
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ viceQuicksave: join(dir, 'vice', 'C64SC.vsf'), libraryDir: join(dir, 'library'), filePicker: 'windows' }));
    await use(dir);
    removeDir(dir);
  },

  app: async ({ userData }, use) => {
    const app = await launchApp(userData);
    await use(app);
    // a test that restarted the app closed this one already
    await closeApp(app);
  },

  page: async ({ app, start }, use, testInfo) => {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e.stack ?? e)));
    await page.waitForLoadState('domcontentloaded');
    // the overview of the analysis after a load (Settings → General, spec 14.1b) is off: it would cover the window
    // each time a test opens a file. The settings are read as the window loads, so it loads again with it off; the
    // overview's own test turns it on. The bottom panel is open, as it was by default: it starts folded now (spec 14.1),
    // and most tests read it without a click on its tab first (the test of the default takes the choice away again).
    // So is the Assembler's output panel (spec 10.7, Utdatapanelen), as the user left it open (`outOpen`)
    if (await page.evaluate(() => localStorage.getItem('kr.overview')) == null) {
      await page.evaluate(() => { localStorage.setItem('kr.overview', 'false'); if (localStorage.getItem('kr.bottomPanel') == null) localStorage.setItem('kr.bottomPanel', 'true'); if (localStorage.getItem('kr.asmLayout') == null) localStorage.setItem('kr.asmLayout', '{"outOpen":true}'); });
      await page.reload();
      await page.waitForLoadState('domcontentloaded');
    }
    if (start === 'without') await page.getByRole('button', { name: 'Without a project' }).click();
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('window', { body: await page.screenshot(), contentType: 'image/png' }).catch(() => undefined);
    }
    expect(errors, 'uncaught exceptions in the renderer').toEqual([]);
  },
});

export { expect };
