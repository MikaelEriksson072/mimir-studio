/* What the pictures of several parts share (scripts/manual-shots/NN-*.ts). */
import type { Page } from '@playwright/test';
import { button, openThrough, tab, until, waitForListing, type Ctx } from '../manual-shots';

/** Debug in Mimir's whole C64 (Ctrl+F5), the program started and running, then paused after `ms` (0: not run) */
export async function debugWhole(page: Page, ms = 2000): Promise<void> {
  await page.getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menuitemcheckbox', { name: /whole C64/ }).click();
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await until(async () => /the whole C64/.test(await bar.textContent() ?? ''), 30_000);
  if (ms) {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.waitForTimeout(ms);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: /^Continue/ }).waitFor();
  }
}

/** a PRG opened (File → Open PRG files…) and analysed */
export async function openPrg(ctx: Ctx, file: string): Promise<void> {
  await openThrough(ctx, /^Open PRG files/, [file]);
  await ctx.page.waitForTimeout(800);
  await waitForListing(ctx.page);
}

/** the Graphics tab showing memory as `mode` (Characters, Sprites, Bitmaps, Screens) from `at` */
export async function graphicsTab(page: Page, mode: string, at: string): Promise<void> {
  await tab(page, 'Graphics').click();
  await button(page, mode).click();
  const go = page.getByRole('textbox', { name: 'Go to address, label or range' }).first();
  await go.fill(at);
  await go.press('Enter');
  await page.waitForTimeout(800);
}
