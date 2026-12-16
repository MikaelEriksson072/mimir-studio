/* The pictures of docs/manual/06-unpack-pack.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { openPrg } from './common';
import { button, fixture, openSection, tab, type Shot } from '../manual-shots';

const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'is packed' });
const sidePanel = (page: Page) => page.locator('.sidebar');
const packed = (page: Page) => page.getByRole('status', { name: 'Packed file' });
const result = (page: Page) => page.getByRole('status').filter({ hasText: /^Unpacked / });

/** the Pack view in the side panel: Brokkr, its own format, the sections open */
async function openPack(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Pack' }).click();
  for (const name of ['Packed file', 'Self-extracting', 'Command']) await openSection(page, name);
  await page.locator('#pack-format').selectOption('brokkr');
  await page.waitForTimeout(500);
}

export const SHOTS: Shot[] = [
  {
    name: 'unpack-notice',
    start: 'empty',
    setup: async ctx => {
      await openPrg(ctx, fixture('prg', 'packed-demo.prg'));
      await notice(ctx.page).waitFor();
      await openSection(ctx.page, 'Files');
      await ctx.page.waitForTimeout(500);
    },
    area: page => [page.getByRole('region', { name: 'Files' }), notice(page)],
    pad: 10,
    callouts: [
      page => notice(page),
      page => notice(page).getByRole('button', { name: 'Unpack' }),
      { at: page => notice(page).getByRole('button', { name: 'Dismiss the packed notice' }), place: 'tr' },
      { at: page => page.getByRole('region', { name: 'Files' }).locator('.pill.pack'), place: 'tr' },
    ],
  },
  {
    name: 'unpack-layer-report',
    start: 'empty',
    setup: async ctx => {
      await openPrg(ctx, fixture('prg', 'packed-demo.prg'));
      await notice(ctx.page).getByRole('button', { name: 'Unpack' }).click();
      await result(ctx.page).waitFor({ timeout: 60_000 });
      await result(ctx.page).locator('summary').click();
      await ctx.page.waitForTimeout(800);
    },
    area: page => result(page),
    pad: 26,
    callouts: [
      { at: page => result(page).locator('b').first(), place: 'left' },
      { at: page => result(page).locator('summary'), place: 'left' },
      { at: page => result(page).locator('pre'), place: 'left' },
      page => result(page).getByRole('button', { name: 'Dismiss the unpacker result' }),
    ],
  },
  {
    name: 'unpack-drive-code',
    start: 'empty',
    storage: { 'kr.inspector': '"auto"', 'kr.bottomPanel': 'false' },
    setup: async ctx => {
      await openPrg(ctx, fixture('prg', 'loader-demo.prg'));
      await tab(ctx.page, 'Drive code').click();
      const sei = ctx.page.locator('.source.drive .view-line').filter({ hasText: /^\s*sei\s*$/ }).first();
      await sei.waitFor({ timeout: 20_000 });
      await sei.click();
      await ctx.page.waitForTimeout(600);
    },
    area: page => page.getByRole('main'),
    pad: 12,
    callouts: [
      page => tab(page, 'Drive code'),
      page => page.locator('#drive-part'),
      page => page.locator('.drive-check'),
      { at: page => page.locator('.source.drive .tb-note'), place: 'right' },
      page => button(page, 'Show in listing'),
      page => button(page, 'Save…'),
    ],
  },
  {
    name: 'pack-view',
    storage: { 'kr.sizes': '{"side":400,"insp":312,"bottom":230}' },
    setup: async ({ page }) => { await openPack(page); },
    area: page => sidePanel(page),
    pad: 14,
    callouts: [
      page => page.getByRole('tablist', { name: 'Packer' }),
      page => page.getByRole('region', { name: 'What to pack' }),
      page => page.getByRole('tablist', { name: 'Kind of packed file' }),
      page => page.locator('#pack-format'),
      page => page.locator('#pack-start'),
      page => page.getByRole('region', { name: 'Command' }),
      page => page.locator('.pack-go'),
    ],
  },
  {
    name: 'pack-result',
    storage: { 'kr.sizes': '{"side":400,"insp":312,"bottom":230}' },
    zoom: 1.5,
    setup: async ({ page }) => {
      await openPack(page);
      await page.locator('.pack-go').click();
      await page.getByRole('status', { name: 'Packed file' }).waitFor({ timeout: 120_000 });
      await page.waitForTimeout(800);
    },
    area: page => page.getByRole('status', { name: 'Packed file' }),
    pad: 6,
    callouts: [
      { at: page => packed(page).locator('.pack-result-head'), place: 'left' },
      { at: page => packed(page).getByText(/bytes packed to/), place: 'left' },
      { at: page => packed(page).getByText(/^Decrunched in /), place: 'left' },
      { at: page => packed(page).getByRole('table', { name: 'Memory layout' }), place: 'left' },
      page => packed(page).getByRole('button', { name: 'Run in VICE' }),
      page => packed(page).getByRole('button', { name: /^Save as/ }),
    ],
  },
];
