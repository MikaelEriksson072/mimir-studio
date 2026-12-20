/* The pictures of docs/manual/02-opening-files.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, maskPaths, openThrough, tab, waitForListing, type Shot } from '../manual-shots';

const disk = (page: Page) => page.getByRole('region', { name: 'Disk' });
const tape = (page: Page) => page.getByRole('region', { name: 'Tape' });
const overview = (page: Page) => page.getByRole('dialog', { name: 'Analysis overview' });

const picker = (page: Page) => page.getByRole('dialog', { name: /^Mount disk images/ });

export const SHOTS: Shot[] = [
  {
    name: 'file-picker',
    start: 'empty',
    settings: { filePicker: 'mimir' },
    prepare: ({ work }) => {
      for (const [kind, name] of [['d64', 'mimir-demo.d64'], ['d64', 'turn-disk-a.d64'], ['d64', 'turn-disk-b.d64'], ['d64', 'keytrack-demo.g64'], ['t64', 'mimir-demo.t64'], ['prg', 'raster-demo.prg']]) copyFileSync(fixture(kind, name), join(work, name));
      mkdirSync(join(work, 'Demos'));
      writeFileSync(join(work, 'notes.txt'), 'notes');
    },
    setup: async ctx => {
      const { page } = ctx;
      await page.getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menu').getByRole('menuitem', { name: /^Mount disk images/ }).click();
      const name = picker(page).getByRole('textbox', { name: 'File name or path' });
      await name.fill(ctx.work);
      await name.press('Enter');
      await picker(page).getByRole('option', { name: 'mimir-demo.d64' }).waitFor();
      await picker(page).getByRole('listbox', { name: 'Files' }).press('m');
      await page.waitForTimeout(300);
      // (the temp folder's crumbs as a user's own folder: C: › Users › you › Documents › Mimir)
      await page.evaluate(work => {
        const nav = document.querySelector('.fp-modal .fm-crumbs');
        if (!nav) return;
        const spans = [...nav.children] as HTMLElement[];
        const at = spans.findIndex(sp => sp.querySelector('button')?.title === work);
        const parts = ['C:', 'Users', 'you', 'Documents', 'Mimir'];
        for (let k = spans.length - 1; k >= 0; k--) {
          const btn = spans[k].querySelector('button');
          if (k > at) continue;
          if (k >= parts.length - 1 && k !== at) spans[k].remove();
          else if (btn) btn.textContent = k === at ? parts[parts.length - 1] : parts[k];
        }
      }, ctx.work);
      await maskPaths(ctx);
    },
    area: page => picker(page),
    callouts: [
      page => picker(page).getByRole('combobox', { name: 'Go to' }),
      page => picker(page).getByRole('button', { name: 'Add this folder to the favourites' }),
      page => picker(page).getByRole('textbox', { name: 'Find in the names' }),
      page => picker(page).getByRole('navigation', { name: 'Where the picker is' }),
      { at: page => picker(page).getByRole('option', { name: 'mimir-demo.d64' }), place: 'right' },
      page => picker(page).getByRole('status', { name: 'Picker status' }),
      page => picker(page).getByRole('textbox', { name: 'File name or path' }),
      page => picker(page).getByRole('combobox', { name: 'Kind of file' }),
      page => picker(page).getByRole('button', { name: 'Windows\' dialog…' }),
      page => picker(page).getByRole('button', { name: 'Auto Run' }),
      page => picker(page).locator('.fm-keys'),
    ],
  },
  {
    name: 'open-disk-explorer',
    start: 'empty',
    storage: { 'kr.sizes': '{"side":380,"insp":312,"bottom":230}' },
    zoom: 1.5,
    setup: async ctx => {
      await openThrough(ctx, /^Mount disk images/, [fixture('d64', 'turn-disk-a.d64'), fixture('d64', 'turn-disk-b.d64')]);
      await disk(ctx.page).getByRole('listitem').first().click();
      await waitForListing(ctx.page);
    },
    area: page => disk(page),
    pad: 16,
    callouts: [
      page => disk(page).locator('.sec-toggle'),
      page => disk(page).getByRole('button', { name: 'Add disk images' }),
      { at: page => disk(page).getByRole('button', { name: 'Eject disk' }), place: 'tr' },
      { at: page => disk(page).getByRole('group', { name: 'Disks mounted' }), place: 'left' },
      { at: page => disk(page).locator('.disk-head'), place: 'left' },
      { at: page => disk(page).getByRole('listitem').first(), place: 'left' },
      { at: page => disk(page).getByRole('listitem').first().getByRole('button'), place: 'right' },
      { at: page => disk(page).getByText(/blocks free/), place: 'left' },
    ],
  },
  {
    name: 'open-disk-c64',
    start: 'empty',
    storage: { 'kr.diskLook': '"c64"', 'kr.sizes': '{"side":420,"insp":312,"bottom":230}' },
    zoom: 1.5,
    keepPointer: true,
    setup: async ctx => {
      await openThrough(ctx, /^Mount disk images/, [fixture('d64', 'mimir-demo.d64')]);
      const item = disk(ctx.page).getByRole('listitem', { name: /RASTER DEMO/ });
      await item.waitFor();
      await ctx.page.waitForTimeout(800);
      await item.hover();
    },
    area: page => disk(page),
    pad: 16,
    callouts: [
      { at: page => disk(page).getByRole('button', { name: 'Lower case character set' }), place: 'tr' },
      { at: page => disk(page).locator('.c64-screen'), place: 'br' },
      { at: page => disk(page).getByRole('listitem', { name: /RASTER DEMO/ }), place: 'left' },
      { at: page => disk(page).getByRole('button', { name: 'Add RASTER DEMO to this project' }), place: 'right' },
    ],
  },
  {
    name: 'open-tape-explorer',
    start: 'empty',
    setup: async ctx => {
      await openThrough(ctx, /^Insert tape images/, [fixture('tap', 'mimir-demo.tap')]);
      await tape(ctx.page).getByRole('listitem').first().click();
      await waitForListing(ctx.page);
      await tab(ctx.page, /^Tape/).click();
      await ctx.page.waitForTimeout(600);
    },
    callouts: [
      page => tape(page).locator('.sec-toggle'),
      page => tape(page).locator('.tape-row .disk-blocks').first(),
      { at: page => tape(page).locator('.tape-row').nth(1).locator('span.muted').last(), place: 'bottom' },
      { at: page => tape(page).locator('.tape-row').first().getByRole('button'), place: 'tr' },
      page => tab(page, /^Tape/),
      page => page.getByRole('button', { name: /^Export .* to project$/ }),
    ],
  },
  {
    name: 'open-overview',
    start: 'empty',
    storage: { 'kr.overview': 'true' },
    setup: async ctx => {
      await openThrough(ctx, /^Open PRG files/, [fixture('prg', 'packed-demo.prg')]);
      await overview(ctx.page).locator('section.ov-card[aria-label="Packed"]').waitFor({ timeout: 30_000 });
      await ctx.page.waitForTimeout(800);
    },
    area: page => overview(page),
    pad: 4,
    callouts: [
      { at: page => overview(page).locator('.ov-files'), place: 'left' },
      { at: page => overview(page).getByRole('group', { name: 'The blocks in memory' }), place: 'left' },
      { at: page => overview(page).getByRole('group', { name: 'Open' }), place: 'left' },
      page => overview(page).locator('section.ov-card[aria-label="Packed"]'),
      page => overview(page).locator('section.ov-card[aria-label="Program start"]'),
      page => overview(page).locator('section.ov-card[aria-label="Blocks"]'),
      { at: page => overview(page).locator('label', { has: page.getByRole('checkbox', { name: /^Show this overview when a file is opened/ }) }), place: 'top' },
      page => overview(page).getByRole('group', { name: 'Go on in' }),
    ],
  },
];
