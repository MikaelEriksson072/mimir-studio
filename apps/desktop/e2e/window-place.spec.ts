/* The window opens where it was, and as large, when Mimir last closed on the same screens (spec 13.1 rememberWindow,
 * electron/main/window-place.ts). The test closes and starts the app again with the same profile; with a second
 * screen it puts the window there (on the computer this was written on, a laptop's screen at 200 % beside a large
 * one at 100 %). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { closeApp, expect, launchApp, pressClose, test } from './fixtures';

interface Rect { x: number; y: number; width: number; height: number }
interface Look { bounds: Rect; normal: Rect; maximized: boolean; visible: boolean; screens: { bounds: Rect; workArea: Rect; scaleFactor: number; primary: boolean }[] }

const look = (app: ElectronApplication): Promise<Look> => app.evaluate(({ BrowserWindow, screen }) => {
  const w = BrowserWindow.getAllWindows()[0];
  const main = screen.getPrimaryDisplay().id;
  return { bounds: w.getBounds(), normal: w.getNormalBounds(), maximized: w.isMaximized(), visible: w.isVisible(), screens: screen.getAllDisplays().map(d => ({ bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor, primary: d.id === main })) };
});

/** started with the window as it opens, and shown */
async function start(userData: string): Promise<ElectronApplication> {
  const app = await launchApp(userData, { asOpened: true });
  await app.firstWindow();
  await expect.poll(async () => (await look(app)).visible).toBe(true);
  return app;
}

/** closed with its X, as the user closes it */
async function close(app: ElectronApplication): Promise<void> {
  const closed = app.waitForEvent('close');
  await pressClose(app);
  await closed;
}

/** within a few pixels (Electron gives a window on a screen of another scale a pixel or so more) */
const near = (a: Rect, b: Rect) => {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} for ${b[k]}`).toBeLessThanOrEqual(4);
};

const kept = (userData: string): Record<string, Rect & { maximized: boolean; fullScreen: boolean }> => JSON.parse(readFileSync(join(userData, 'window-places.json'), 'utf8')).sets;

test.use({ start: 'none' });

test('the window opens where it was on the same screens, maximized as it was; with the setting off in the middle of the main screen', async ({ userData }) => {
  let app = await start(userData);
  try {
    const first = await look(app);
    const main = first.screens.find(s => s.primary)!.workArea;
    const middle: Rect = { width: Math.min(1480, main.width), height: Math.min(920, main.height), x: 0, y: 0 };
    middle.x = Math.round(main.x + (main.width - middle.width) / 2);
    middle.y = Math.round(main.y + (main.height - middle.height) / 2);

    await test.step('the first start: in the middle of the main screen, 1480 × 920 or what of it fits', async () => {
      near(first.bounds, middle);
    });

    // on the other screen when there is one
    const other = first.screens.find(s => !s.primary) ?? first.screens[0];
    const wa = other.workArea;
    const place: Rect = { x: wa.x + 40, y: wa.y + 30, width: Math.min(1200, wa.width - 80), height: Math.min(760, wa.height - 60) };
    let put: Rect = place;
    await test.step(`moved to ${JSON.stringify(place)} and closed: kept, and opened there again`, async () => {
      put = await app.evaluate(({ BrowserWindow }, r) => { const w = BrowserWindow.getAllWindows()[0]; w.setBounds(r); w.setBounds(r); return w.getBounds(); }, place);
      near(put, place);
      await close(app);
      const sets = kept(userData);
      expect(Object.keys(sets)).toHaveLength(1);
      expect(Object.keys(sets)[0]).toContain(`${other.bounds.width}x${other.bounds.height} ${Math.round(other.scaleFactor * 100)}%`);
      expect(Object.values(sets)[0]).toMatchObject({ ...put, maximized: false, fullScreen: false });

      app = await start(userData);
      near((await look(app)).bounds, put);
    });

    await test.step('closed again without a change: what is kept does not grow', async () => {
      await close(app);
      expect(Object.values(kept(userData))[0]).toMatchObject({ ...put });
      app = await start(userData);
    });

    await test.step('maximized and closed: it opens maximized, and goes back to its place', async () => {
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].maximize(); });
      await expect.poll(async () => (await look(app)).maximized).toBe(true);
      await close(app);
      expect(Object.values(kept(userData))[0]).toMatchObject({ ...put, maximized: true });
      app = await start(userData);
      await expect.poll(async () => (await look(app)).maximized).toBe(true);
      near((await look(app)).normal, put);
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].unmaximize(); });
      await expect.poll(async () => (await look(app)).maximized).toBe(false);
      near((await look(app)).bounds, put);
      // kept a moment after it changed, before it closes
      await expect.poll(() => Object.values(kept(userData))[0]).toMatchObject({ ...put, maximized: false });
    });

    await test.step('Settings → General: switched off, it opens in the middle of the main screen, and its place is not kept', async () => {
      const page = await app.firstWindow();
      await page.getByRole('button', { name: 'Without a project' }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Settings' });
      await dialog.getByRole('tab', { name: 'General', exact: true }).click();
      const box = dialog.getByRole('checkbox', { name: 'Open the window where it was on these screens' });
      await expect(box).toBeChecked();
      await expect(dialog.getByRole('tabpanel')).toContainText('Its place and size are kept for each set of screens');
      await box.uncheck();
      await dialog.getByRole('button', { name: 'Save settings' }).click();
      await expect(dialog).toBeHidden();
      expect(JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).rememberWindow).toBe(false);
      await app.evaluate(({ BrowserWindow }, r) => { BrowserWindow.getAllWindows()[0].setBounds(r); }, { ...middle, x: middle.x + 20 });
      await close(app);
      expect(Object.values(kept(userData))[0]).toMatchObject({ ...put, maximized: false });
      app = await start(userData);
      near((await look(app)).bounds, middle);
      expect((await look(app)).maximized).toBe(false);
    });
  } finally {
    await closeApp(app);
  }
});
