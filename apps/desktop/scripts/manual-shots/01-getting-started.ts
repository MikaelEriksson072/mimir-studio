/* The pictures of docs/manual/01-getting-started.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { button, fixture, listing, maskPaths, openThrough, type Shot } from '../manual-shots';

/** projects made "before": their folders in the work folder, the first worked on last (projects.json in the profile) */
function recentProjects(profile: string, work: string): void {
  const hour = 3600_000, now = Date.now();
  const made = [['Raster demo', 2 * hour, ''], ['Bouncing balls', 26 * hour, 'asm'], ['My tunes', 4 * 24 * hour, 'tracker'], ['Bomb Jack', 9 * 24 * hour, '']] as const;
  const recent = made.map(([name, ago, kind]) => {
    const dir = join(work, name), file = join(dir, `${name}.mimir`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(kind === 'asm' ? { asm: { lang: 'kickass', main: 'main.asm' } } : kind ? { name, tracker: {} } : { name }));
    return { file, opened: now - ago, asm: kind === 'asm', tracker: kind === 'tracker' };
  });
  writeFileSync(join(profile, 'projects.json'), JSON.stringify({ last: { kind: 'project', file: recent[0].file }, recent }));
}

const settingsDialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });

export const SHOTS: Shot[] = [
  {
    name: 'start-screen',
    start: 'start',
    prepare: ({ profile, work }) => recentProjects(profile, work),
    setup: async ctx => { await ctx.page.locator('.start-recent').waitFor(); await maskPaths(ctx); },
    area: page => page.locator('.start-box'),
    pad: 24,
    callouts: [
      page => page.locator('.start-card').first(),
      page => button(page, 'New project…'),
      page => button(page, 'Open project…'),
      page => button(page, 'Without a project'),
      page => button(page, 'Quick work'),
      page => button(page, 'Disk tools…'),
      page => button(page, 'Assembler…'),
      page => button(page, 'SidTracker'),
      page => button(page, 'Paint'),
      { at: page => page.locator('.start-recent'), place: 'left' },
      { at: page => page.locator('.start-toggle'), place: 'left' },
    ],
  },
  {
    name: 'new-project',
    start: 'start',
    setup: async ({ page }) => {
      await button(page, 'New project…').click();
      await page.getByRole('dialog', { name: 'New project' }).waitFor();
      await page.waitForTimeout(300);
    },
    area: page => page.getByRole('dialog', { name: 'New project' }),
    pad: 14,
    callouts: [
      page => page.getByRole('button', { name: 'Re-assembler project', exact: true }),
      page => page.getByRole('button', { name: 'Assembler project', exact: true }),
      page => page.getByRole('button', { name: 'SidTracker project', exact: true }),
    ],
  },
  {
    name: 'window-areas',
    callouts: [
      { at: page => button(page, 'File'), place: 'right', bare: true },
      { at: page => page.locator('nav.activity'), place: 'center', bare: true },
      { at: page => page.locator('.sidebar'), place: 'center', bare: true },
      { at: page => page.getByRole('main').getByRole('tablist').first(), place: 'right', bare: true },
      { at: page => listing(page), place: 'center', bare: true },
      { at: page => page.locator('.inspector'), place: 'center', bare: true },
      { at: page => page.getByRole('region', { name: 'Panels' }), place: 'center', bare: true },
      { at: page => page.locator('footer.statusbar'), place: 'center', bare: true },
    ],
  },
  {
    name: 'window-menus',
    size: [1480, 960],
    setup: async ({ page }) => {
      await page.locator('[data-tb-menu="view"]').click();
      await page.getByRole('menu').first().waitFor();
      await page.waitForTimeout(400);
    },
    area: page => [page.locator('header.titlebar .brand'), page.getByRole('menu').first(), page.locator('[data-tb-menu="help"]')],
    pad: 18,
    callouts: [
      { at: page => page.locator('[data-tb-menu="project"]'), place: 'bottom' },
      { at: page => page.locator('[data-tb-menu="file"]'), place: 'bottom', bare: true },
      { at: page => page.locator('[data-tb-menu="tools"]'), place: 'br', bare: true },
      { at: page => page.locator('[data-tb-menu="help"]'), place: 'br', bare: true },
      { at: page => page.getByRole('menu').first().locator('.ctx-head').nth(0), place: 'right', bare: true },
      { at: page => page.getByRole('menu').first().locator('.ctx-head').nth(1), place: 'right', bare: true },
      { at: page => page.getByRole('menu').first().locator('.ctx-head').nth(2), place: 'right', bare: true },
      { at: page => page.getByRole('menuitemcheckbox', { name: 'Light theme' }), place: 'right' },
    ],
  },
  {
    name: 'window-command-palette',
    setup: async ctx => {
      await openThrough(ctx, /^Mount disk images/, [fixture('d64', 'mimir-demo.d64')]);
      await ctx.page.waitForTimeout(800);
      await ctx.page.keyboard.press('Control+Shift+p');
      await ctx.page.keyboard.type('disk');
      await ctx.page.waitForTimeout(400);
    },
    area: page => page.getByRole('dialog', { name: 'Command palette' }),
    pad: 14,
    callouts: [
      page => page.getByRole('dialog', { name: 'Command palette' }).getByRole('textbox'),
      page => page.getByRole('dialog', { name: 'Command palette' }).getByRole('button', { name: /^Open the next program on the disk/ }),
    ],
  },
  {
    name: 'window-settings',
    start: 'work',
    setup: async ({ page }) => {
      await page.keyboard.press('Control+,');
      await settingsDialog(page).waitFor();
      await settingsDialog(page).getByRole('button', { name: /^More about Show an overview/ }).click();
      await page.waitForTimeout(400);
    },
    area: page => settingsDialog(page),
    pad: 14,
    callouts: [
      page => settingsDialog(page).getByRole('searchbox'),
      { at: page => settingsDialog(page).getByRole('tablist', { name: 'Settings pages' }), place: 'tr' },
      page => settingsDialog(page).locator('.set-row').first(),
      { at: page => settingsDialog(page).locator('.set-more-btn[aria-expanded="true"]'), place: 'right' },
      page => settingsDialog(page).locator('.modal-foot'),
    ],
  },
  {
    name: 'settings-code-colours',
    start: 'work',
    setup: async ({ page }) => {
      await page.keyboard.press('Control+,');
      await settingsDialog(page).waitFor();
      await settingsDialog(page).getByRole('tab', { name: 'Code colours', exact: true }).click();
      await settingsDialog(page).getByLabel('Colours of the code').selectOption('c64');
      await page.waitForTimeout(400);
    },
    area: page => settingsDialog(page),
    pad: 14,
    callouts: [
      page => settingsDialog(page).getByLabel('Colours of the code'),
      page => settingsDialog(page).getByLabel('Comments: pick a colour'),
      { at: page => settingsDialog(page).getByLabel('A sample in these colours'), place: 'tr' },
      page => settingsDialog(page).locator('.cc-copy'),
    ],
  },
];
