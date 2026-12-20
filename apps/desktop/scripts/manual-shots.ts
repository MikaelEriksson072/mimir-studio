/* The user manual's pictures (docs/manual/images/*.png): the built app (out/: `electron-vite build` first) started with
 * a profile of its own for each picture, what the picture shows set up as a user would (the start screen answered,
 * the showcase demo loaded, a tab opened, a menu shown), numbered markers drawn on what the text under the picture
 * explains, and the part of the window it is about taken. The markers' numbers are the numbers of that list.
 *
 *   pnpm --filter @mimir/desktop docs:shots            every picture
 *   pnpm --filter @mimir/desktop docs:shots listing-   those whose names start with one of the words given
 *
 * Nothing here is a test: a step that does not find what it looks for fails the picture, says so, and the rest go on. */
import { _electron as electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SHOTS } from './manual-shots-list';

export const appDir = resolve(__dirname, '..');
export const repoDir = resolve(appDir, '../..');
export const fixture = (...p: string[]): string => join(repoDir, 'fixtures', ...p);
const outDir = join(repoDir, 'docs', 'manual', 'images');
const mainEntry = join(appDir, 'out/main/index.js');
const electronPath = createRequire(join(appDir, 'package.json'))('electron') as string;

/** Where a marker sits on what it marks: its top left corner (the default), the middle of an edge, or its middle. */
export type Place = 'tl' | 'tr' | 'bl' | 'br' | 'top' | 'bottom' | 'left' | 'right' | 'center';
export interface Callout { at: (page: Page) => Locator; place?: Place; /** no frame drawn round it, the marker alone */ bare?: boolean }

/** what a picture's app is given before its setup */
export interface Ctx { app: ElectronApplication; page: Page; profile: string; work: string }

export interface Shot {
  name: string;
  /** what the window shows before the setup: the start screen, the work without a project (raster-demo.prg), the
   *  showcase demo (Demo in the Explorer), or nothing loaded (Quick work) */
  start?: 'start' | 'work' | 'demo' | 'empty';
  /** localStorage set before the window loads (`kr.overview` is 'false' unless set here) */
  storage?: Record<string, string>;
  /** settings.json beyond the profile's own folders */
  settings?: Record<string, unknown>;
  /** files put in the profile or the work folder before the app starts (projects.json, project folders …) */
  prepare?: (dirs: { profile: string; work: string }) => void;
  setup?: (ctx: Ctx) => Promise<void>;
  /** the part of the window taken (the whole window when there is none), and the room left round it */
  area?: (page: Page) => Locator | Locator[];
  pad?: number;
  callouts?: (Callout | ((page: Page) => Locator))[];
  /** the notices in the window's corner shown (they are hidden) */
  toasts?: boolean;
  /** the pointer left where the setup put it (a hover tag shown), not moved out of the window */
  keepPointer?: boolean;
  /** the window's size (1480 × 920, as the tests have it) */
  size?: [number, number];
  /** the screen's pixels to a CSS pixel (as on a screen scaled up in Windows: the window's layout as it is) and the
   *  picture taken at those pixels: for a small part of the window, so that it is sharp in the manual */
  zoom?: number;
}

/* ------------------------------------------------------------------------------------------------------------- */

async function launch(shot: Shot): Promise<Ctx> {
  const profile = mkdtempSync(join(tmpdir(), 'mimir-shots-'));
  const work = mkdtempSync(join(tmpdir(), 'mimir-shots-work-'));
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ viceQuicksave: join(profile, 'vice', 'C64SC.vsf'), libraryDir: join(profile, 'library'), filePicker: 'windows', ...shot.settings }));
  shot.prepare?.({ profile, work });
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[0] !== 'ELECTRON_RENDERER_URL' && e[1] !== undefined));
  const app = await electron.launch({ executablePath: electronPath, args: [mainEntry, `--user-data-dir=${profile}`, '--mute-audio', ...(shot.zoom ? [`--force-device-scale-factor=${shot.zoom}`] : [])], cwd: appDir, env });
  const [w, h] = shot.size ?? [1480, 920];
  // (the real mouse goes through the window, so that it does not reach the page between the steps)
  await app.evaluate(({ app: a, BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) { win.setIgnoreMouseEvents(true); win.setSize(size[0], size[1]); }
    a.on('browser-window-created', (_e, win) => { win.setIgnoreMouseEvents(true); });
  }, [w, h]);
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(s => { localStorage.setItem('kr.overview', 'false'); localStorage.setItem('kr.bottomPanel', 'true'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, shot.storage ?? {});
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  const ctx = { app, page, profile, work };
  const start = shot.start ?? 'demo';
  if (start !== 'start') {
    await page.getByRole('button', { name: start === 'empty' ? 'Quick work' : 'Without a project', exact: true }).click();
    if (start !== 'empty') await waitForListing(page);
    if (start === 'demo') await loadDemo(page);
  }
  return ctx;
}

async function close(ctx: Ctx) {
  await ctx.app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); }).catch(() => undefined);
  await ctx.app.close().catch(() => undefined);
  for (const d of [ctx.profile, ctx.work]) { try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* left for the OS */ } }
}

/* ---- what the setups share ---------------------------------------------------------------------------------- */

export const listing = (page: Page): Locator => page.getByLabel('Disassembly listing');
export const statusBar = (page: Page): Locator => page.locator('footer.statusbar');

/** until the analysis has given the listing (and the deep analysis has taken the place of the first) */
export async function waitForListing(page: Page): Promise<void> {
  await listing(page).locator('.row').first().waitFor({ timeout: 30_000 });
  await until(async () => /analysis [\d.]+ ms · render [\d.]+ ms \(worker\)(?! · deep analysis)/.test(await statusBar(page).textContent() ?? ''), 30_000);
}

/** the showcase demo loaded (Demo in the Explorer's Files) */
export async function loadDemo(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Demo', exact: true }).first().click();
  await until(async () => (await page.locator('.title-file, .titlebar').first().textContent() ?? '').includes('showcase'), 20_000).catch(() => undefined);
  await waitForListing(page);
  await page.waitForTimeout(400);
}

export async function until(ok: () => Promise<boolean>, timeout = 10_000): Promise<void> {
  const end = Date.now() + timeout;
  for (;;) {
    if (await ok().catch(() => false)) return;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise(r => setTimeout(r, 100));
  }
}

/** the next file dialogs answered in the main process: `open` the files picked, `save` the file saved */
export async function stubDialogs(app: ElectronApplication, answers: { open?: string[]; save?: string }): Promise<void> {
  await app.evaluate(({ dialog }, a) => {
    const d = dialog as unknown as Record<string, unknown>;
    if (a.open) d.showOpenDialog = async () => ({ canceled: false, filePaths: a.open });
    if (a.save) d.showSaveDialog = async () => ({ canceled: false, filePath: a.save });
  }, answers);
}

export async function fromFileMenu(page: Page, item: string | RegExp): Promise<void> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: item }).first().click();
}

/** a file opened through the File menu's item, its dialog answered with `files` */
export async function openThrough(ctx: Ctx, item: string | RegExp, files: string[]): Promise<void> {
  await stubDialogs(ctx.app, { open: files });
  await fromFileMenu(ctx.page, item);
}

/** G: Go to address, label or range */
export async function goTo(page: Page, target: string): Promise<void> {
  await listing(page).click({ position: { x: 300, y: 60 } }).catch(() => undefined);
  await page.keyboard.press('g');
  const dialog = page.getByRole('dialog', { name: 'Go to address, label or range' });
  const input = dialog.getByLabel('Address (hex), label or range');
  await input.fill(target);
  await input.press('Enter');
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(async () => { await input.press('Enter'); await dialog.waitFor({ state: 'hidden', timeout: 5000 }); });
  await page.waitForTimeout(300);
}

/** the side panel's section `name`, opened */
export async function openSection(page: Page, name: string): Promise<Locator> {
  const section = page.getByRole('region', { name, exact: true });
  const empty = page.getByRole('group', { name: 'Sections with nothing in them' }).getByRole('button', { name, exact: true });
  if (!await section.count() && await empty.count()) await empty.click();
  const toggle = section.locator('.sec-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  return section;
}

/** the picture's temp folders shown as a user's own: the work folder as Documents\\Mimir (as new projects are put), the
 *  profile as Mimir's own folder in AppData (texts and tips on the page; run it last in a setup) */
export async function maskPaths(ctx: Ctx): Promise<void> {
  // (no named function in here: tsx keeps names with a __name helper the page does not have)
  await ctx.page.evaluate(([work, profile]) => {
    const to = ['C:\\Users\\you\\Documents\\Mimir', 'C:\\Users\\you\\AppData\\Roaming\\Mimir Studio'];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue && (n.nodeValue.includes(work) || n.nodeValue.includes(profile))) n.nodeValue = n.nodeValue.split(work).join(to[0]).split(profile).join(to[1]);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[title]'))) if (el.title.includes(work) || el.title.includes(profile)) el.title = el.title.split(work).join(to[0]).split(profile).join(to[1]);
  }, [ctx.work, ctx.profile]);
}

export const tab = (page: Page, name: string | RegExp): Locator => page.getByRole('tab', { name, exact: typeof name === 'string' }).first();
export const button = (page: Page, name: string | RegExp, exact = true): Locator => page.getByRole('button', { name, exact: typeof name === 'string' ? exact : undefined }).first();

/* ---- the markers ---------------------------------------------------------------------------------------------- */

interface Mark { n: number; x: number; y: number; w: number; h: number; place: Place; bare: boolean }

async function drawMarks(page: Page, marks: Mark[]): Promise<void> {
  await page.evaluate((ms: Mark[]) => {
    document.getElementById('mn-marks')?.remove();
    const root = document.createElement('div');
    root.id = 'mn-marks';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const R = 11;
    for (const m of ms) {
      if (!m.bare) {
        const f = document.createElement('div');
        f.style.cssText = `position:fixed;left:${m.x - 2}px;top:${m.y - 2}px;width:${m.w + 4}px;height:${m.h + 4}px;border:2px solid #ffb020;border-radius:5px;box-shadow:0 0 0 1px rgb(0 0 0 / .55), inset 0 0 0 1px rgb(0 0 0 / .35);box-sizing:border-box`;
        root.append(f);
      }
      const cx = { tl: m.x, tr: m.x + m.w, bl: m.x, br: m.x + m.w, top: m.x + m.w / 2, bottom: m.x + m.w / 2, left: m.x - R - 2, right: m.x + m.w + R + 2, center: m.x + m.w / 2 }[m.place];
      const cy = { tl: m.y, tr: m.y, bl: m.y + m.h, br: m.y + m.h, top: m.y - R - 2, bottom: m.y + m.h + R + 2, left: m.y + m.h / 2, right: m.y + m.h / 2, center: m.y + m.h / 2 }[m.place];
      const x = Math.max(R + 1, Math.min(innerWidth - R - 1, cx)), y = Math.max(R + 1, Math.min(innerHeight - R - 1, cy));
      const b = document.createElement('div');
      b.textContent = String(m.n);
      b.style.cssText = `position:fixed;left:${x - R}px;top:${y - R}px;width:${2 * R}px;height:${2 * R}px;border-radius:50%;background:#ffb020;color:#1b1300;border:2px solid #fff;box-sizing:border-box;display:flex;align-items:center;justify-content:center;font:700 12px/1 "Segoe UI",sans-serif;box-shadow:0 1px 4px rgb(0 0 0 / .6)`;
      root.append(b);
    }
    document.body.append(root);
  }, marks);
}

async function take(shot: Shot, ctx: Ctx): Promise<void> {
  const { page } = ctx;
  if (shot.setup) await shot.setup(ctx);
  // (the notices in the window's corner come and go: not in a picture unless it is about one)
  if (!shot.toasts) await page.addStyleTag({ content: '.toasts { display: none !important; }' });
  if (!shot.keepPointer) await page.mouse.move(2000, 2000).catch(() => undefined);
  // (MANUAL_SHOTS_LOOK: the whole window and what is on it, as roles and names, beside the picture: to write a shot)
  if (process.env.MANUAL_SHOTS_LOOK) {
    await page.screenshot({ path: join(tmpdir(), `mimir-shot-look-${shot.name}.png`), scale: 'css' });
    writeFileSync(join(tmpdir(), `mimir-shot-look-${shot.name}.txt`), await page.locator('body').ariaSnapshot());
  }
  await page.waitForTimeout(500);
  const marks: Mark[] = [];
  for (const [i, c] of (shot.callouts ?? []).entries()) {
    const co: Callout = typeof c === 'function' ? { at: c } : c;
    const box = await co.at(page).first().boundingBox({ timeout: 5000 }).catch(() => null);
    if (!box) throw new Error(`callout ${i + 1} is not on screen`);
    marks.push({ n: i + 1, x: box.x, y: box.y, w: box.width, h: box.height, place: co.place ?? 'tl', bare: !!co.bare });
  }
  await drawMarks(page, marks);
  const view = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  let clip: { x: number; y: number; width: number; height: number } | undefined;
  if (shot.area) {
    const parts = [shot.area(page)].flat(), boxes = [];
    for (const part of parts) { const b = await part.first().boundingBox({ timeout: 5000 }).catch(() => null); if (!b) throw new Error('its area is not on screen'); boxes.push(b); }
    const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
    const box = { x: x0, y: y0, width: Math.max(...boxes.map(b => b.x + b.width)) - x0, height: Math.max(...boxes.map(b => b.y + b.height)) - y0 };
    const pad = shot.pad ?? 8;
    const x = Math.max(0, Math.floor(box.x - pad)), y = Math.max(0, Math.floor(box.y - pad));
    clip = { x, y, width: Math.min(view.width, Math.ceil(box.x + box.width + pad)) - x, height: Math.min(view.height, Math.ceil(box.y + box.height + pad)) - y };
  }
  await page.screenshot({ path: join(outDir, `${shot.name}.png`), scale: shot.zoom ? 'device' : 'css', ...(clip ? { clip } : {}), animations: 'disabled' });
}

async function main() {
  if (!existsSync(mainEntry)) throw new Error(`${mainEntry} is missing: run \`electron-vite build\` first`);
  mkdirSync(outDir, { recursive: true });
  const words = process.argv.slice(2);
  const todo = SHOTS.filter(s => !words.length || words.some(w => s.name === w || (w.endsWith('-') && s.name.startsWith(w))));
  const failed: string[] = [];
  for (const shot of todo) {
    const t0 = Date.now();
    let ctx: Ctx | null = null;
    try {
      ctx = await launch(shot);
      await take(shot, ctx);
      console.log(`${shot.name}  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    } catch (e) {
      failed.push(shot.name);
      console.log(`${shot.name}  FAILED: ${String(e instanceof Error ? e.message : e).split('\n')[0]}`);
      if (ctx) await ctx.page.screenshot({ path: join(tmpdir(), `mimir-shot-failed-${shot.name}.png`) }).catch(() => undefined);
    } finally {
      if (ctx) await close(ctx);
    }
  }
  console.log(`${todo.length - failed.length} of ${todo.length} pictures made${failed.length ? `; failed: ${failed.join(', ')} (the window as it was: ${tmpdir()}\\mimir-shot-failed-<name>.png)` : ''}`);
  if (failed.length) process.exitCode = 1;
}

export { copyFileSync };
if (require.main === module) void main();
