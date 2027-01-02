/* What the tests of Paint (spec 10.12) have together: its tab, a new picture of a kind, where a pixel of the picture is in the
 * window, and what is saved read again. */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { celOf, layerGrid, openPaint, type PaintDoc } from '@mimir/core';
import { expect } from './fixtures';
import { stubDialogs } from './helpers';

export const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Paint', exact: true });
export const field = (page: Page): Locator => page.getByRole('img', { name: 'The drawing field' });
/** how the tool is set, over the picture */
export const options = (page: Page): Locator => page.locator('.pnt-options');
export const tool = (page: Page, name: string): Locator => page.getByRole('radiogroup', { name: 'Tool', exact: true }).getByRole('radio', { name, exact: true });
export const layers = (page: Page): Locator => page.getByRole('listbox', { name: 'Layers, the one in front first' }).getByRole('option');
export const frameList = (page: Page): Locator => page.getByRole('listbox', { name: 'Frames', exact: true }).getByRole('option');
export const title = (page: Page): Locator => page.locator('.pnt-file b');
/** a dialog of Paint's, or a part beside the picture */
export const dialog = (page: Page, name: string | RegExp): Locator => page.getByRole('dialog', { name });
export const dock = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
/** a field for a number: with a slider beside it, the field */
export const number = (at: Locator, label: string): Locator => at.getByRole('textbox', { name: new RegExp(`^${label}(, typed)?$`) });
/** (left, and not with Enter: in a dialog that is its button too) */
export async function setNumber(at: Locator, label: string, to: number): Promise<void> { const f = number(at, label); await f.fill(String(to)); await f.blur(); }

export async function paintTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Paint', exact: true }).click();
  await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
}
/** one of the menus over the picture, and what is chosen in it */
export async function fromMenu(page: Page, menu: string, item: string | RegExp): Promise<void> {
  await bar(page).getByRole('button', { name: menu, exact: true }).click();
  const m = page.getByRole('menu');
  await m.getByRole('menuitem', { name: item }).or(m.getByRole('menuitemcheckbox', { name: item })).first().click();
}
/** A new picture of a mode, as New picture says it; `more`: what else is chosen there. Another one that is not saved is left. */
export async function newPicture(page: Page, mode: string, more?: (d: Locator) => Promise<void>): Promise<void> {
  await page.keyboard.press('Control+n');
  const d = dialog(page, 'New picture');
  await d.getByRole('radio', { name: new RegExp(`^${mode}`) }).first().click();
  await more?.(d);
  await d.getByRole('button', { name: 'Create', exact: true }).click();
  const ask = dialog(page, 'Save the picture first?');
  await expect.poll(async () => await ask.count() > 0 || await d.count() === 0).toBe(true);
  if (await ask.count()) await ask.getByRole('button', { name: 'Do not save' }).click();
  await expect(d).toHaveCount(0);
  await fit(page);
}
/** the picture in the window, as large as there is room for */
export async function fit(page: Page): Promise<void> { await page.keyboard.press('Home'); await expect(page.locator('.pnt-zoom small')).toHaveText('fitted'); }

/** Where the middle of a pixel of the picture is in the window: read off the line under the field, which says the pixel that the
 *  pointer is on. */
export async function places(page: Page): Promise<(x: number, y: number) => { x: number; y: number }> {
  const box = (await field(page).boundingBox())!, dpr = await page.evaluate(() => window.devicePixelRatio), z = Number(/^(\d+)×/.exec((await page.locator('.pnt-zoom').textContent())!)![1]) / dpr, where = page.locator('.pnt-where b');
  const cx = Math.round(box.x + box.width / 2), cy = Math.round(box.y + box.height / 2), read = async (x: number, y: number) => { await page.mouse.move(x, y); await expect(where).toBeVisible(); return (await where.textContent())!.split(',').map(Number); };
  /** the first place from the middle on where the next pixel begins */
  const edge = async (k: 0 | 1): Promise<number> => { const at = k ? cy : cx, from = (await read(cx, cy))[k]; for (let i = 1; i < 40; i++) { const now = (await read(k ? cx : cx + i, k ? cy + i : cy))[k]; if (now !== from) return at + i - now * z; } throw new Error('no edge'); };
  const ox = await edge(0), oy = await edge(1);
  return (x, y) => ({ x: ox + (x + 0.5) * z, y: oy + (y + 0.5) * z });
}
/** a stroke through places in the picture, with the left button (`right`: the other) */
export async function stroke(page: Page, points: readonly (readonly [number, number])[], o: { right?: boolean } = {}): Promise<void> {
  const at = await places(page), button = o.right ? 'right' : 'left', [a, ...rest] = points.map(([x, y]) => at(x, y));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button });
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.up({ button });
}
/** saved (Ctrl+S, to `to` when it is asked) and read again */
export async function savedAs(page: Page, app: ElectronApplication, to: string): Promise<PaintDoc> {
  await stubDialogs(app, { save: to });
  await page.keyboard.press('Control+s');
  await expect(page.locator('.pnt-file i')).toHaveCount(0);
  return paintFile(to);
}
export function paintFile(at: string): PaintDoc { const d = openPaint(basename(at), new Uint8Array(readFileSync(at))); if ('problem' in d) throw new Error(d.problem); return d; }
/** the colour at a pixel of a layer, from the layer's own corner (255: nothing there) */
export function inkAt(d: PaintDoc, x: number, y: number, o: { frame?: number; layer?: number } = {}): number {
  const l = d.layers[o.layer ?? 0], cel = celOf(d, o.frame ?? 0, l), g = layerGrid(d, l, cel);
  return cel.px[Math.floor(y / g.ph) * g.w + Math.floor(x / g.pw)];
}
/** how many pixels of a part of a layer have each colour */
export function inks(d: PaintDoc, x: number, y: number, w: number, h: number, o: { frame?: number; layer?: number } = {}): Map<number, number> {
  const m = new Map<number, number>();
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const c = inkAt(d, i, j, o); m.set(c, (m.get(c) ?? 0) + 1); }
  return m;
}
/** one of the sixteen colours as the first one, by its key */
export async function colour(page: Page, c: number): Promise<void> { await field(page).hover(); await page.keyboard.press(c < 8 ? `${c + 1}` : `Shift+${c - 7}`); }
/** a filled rectangle in a colour */
export async function block(page: Page, c: number, x: number, y: number, w: number, h: number): Promise<void> {
  await field(page).hover(); await page.keyboard.press('r');
  await expect(tool(page, 'Rectangle')).toBeChecked();
  await options(page).getByRole('radio', { name: 'Filled' }).click();
  await colour(page, c);
  await stroke(page, [[x, y], [x + w - 1, y + h - 1]]);
}
