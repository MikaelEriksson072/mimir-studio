/* The pictures of docs/manual/05-graphics-memory-library.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { graphicsTab } from './common';
import { button, goTo, tab, type Shot } from '../manual-shots';

/** the editor with room: the inspector folded in at the right edge, the bottom panel closed */
const roomy = { 'kr.inspector': '"auto"', 'kr.bottomPanel': 'false' };
const main = (page: Page) => page.getByRole('main');

/** the block at `at` added to the library as the Add to library box offers it */
async function addToLibrary(page: Page, at: string): Promise<void> {
  await goTo(page, at);
  await page.keyboard.press('Control+Shift+p');
  await page.keyboard.type('Add the block at the cursor to the library');
  await page.keyboard.press('Enter');
  const box = page.getByRole('dialog', { name: 'Add to library' });
  await box.getByRole('button', { name: 'Add to library' }).click();
  await box.waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
}

export const SHOTS: Shot[] = [
  {
    name: 'gfx-tab',
    storage: roomy,
    setup: async ({ page }) => { await graphicsTab(page, 'Sprites', '$2000-$20ff'); },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => main(page).getByRole('group', { name: 'Show memory as' }),
      page => button(page, 'Graphics view'),
      page => page.getByRole('textbox', { name: 'Go to address, label or range' }),
      { at: page => page.locator('.gfxv-selrect').first(), place: 'tl' },
      page => button(page, 'Mark as Sprite data'),
      page => button(page, 'Save…'),
      { at: page => page.locator('.gfxv-info').first(), place: 'tr' },
    ],
  },
  {
    name: 'gfx-colours-in-memory',
    storage: roomy,
    setup: async ({ page }) => {
      await graphicsTab(page, 'Bitmaps', '$4000');
      await button(page, 'Graphics view').click();
      await page.getByRole('button', { name: 'Find the colours in memory' }).click();
      await page.waitForTimeout(1500);
      await page.getByRole('button', { name: 'Next Screen found' }).click();
      await page.waitForTimeout(800);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => page.getByRole('dialog', { name: 'Graphics view' }).getByRole('group', { name: 'Layout' }),
      page => page.getByRole('dialog', { name: 'Graphics view' }).getByRole('checkbox', { name: 'Multicolor' }),
      page => page.getByRole('button', { name: 'Find the colours in memory' }),
      page => page.getByRole('textbox', { name: 'Screen matrix in memory' }),
      { at: page => page.locator('.gfxv-cmem-note'), place: 'left' },
    ],
  },
  {
    name: 'mem-tab',
    storage: roomy,
    setup: async ({ page }) => {
      await tab(page, 'Memory').click();
      const cmd = page.getByRole('textbox', { name: 'Monitor command' });
      await cmd.fill('m 0801 08ff');
      await cmd.press('Enter');
      const find = page.getByRole('group', { name: 'Find' });
      await find.getByRole('button', { name: 'Bytes' }).click();
      const what = page.getByRole('textbox', { name: 'Find in memory' });
      await what.fill('a9 00');
      await what.press('Enter');
      await page.waitForTimeout(600);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => main(page).getByRole('group', { name: 'Show memory as' }),
      page => button(page, 'Memory view'),
      page => page.getByRole('textbox', { name: 'Monitor command' }),
      page => button(page, /^Copy (all|selection)$/),
      page => page.getByRole('group', { name: 'Find' }),
      { at: page => page.locator('.mon-row').nth(3), place: 'tr' },
      { at: page => page.locator('.gfxv-info').first(), place: 'tr' },
    ],
  },
  {
    name: 'sid-player',
    storage: roomy,
    zoom: 1.5,
    setup: async ({ page }) => {
      await goTo(page, '1800');
      await main(page).locator('.row.hdr', { has: page.locator('.adr', { hasText: /^1800$/ }) }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Play music in Mimir ($1800)' }).click();
      const win = page.getByRole('dialog', { name: 'SID player' });
      await win.getByRole('status').filter({ hasText: 'Playing' }).waitFor({ timeout: 20_000 });
      await page.waitForTimeout(4200);
    },
    area: page => page.getByRole('dialog', { name: 'SID player' }),
    pad: 34,
    callouts: [
      { at: page => page.locator('.sidp-name'), place: 'left' },
      { at: page => page.getByRole('timer', { name: 'The tune\'s time' }), place: 'right' },
      page => page.locator('.sidp-play'),
      page => page.locator('.sidp-song'),
      { at: page => page.locator('.sidp-scope'), place: 'left' },
      { at: page => page.locator('.sidp-voices'), place: 'left' },
      page => page.getByRole('button', { name: 'Voice 1 heard: mute it' }),
      { at: page => page.locator('.sidp-facts'), place: 'left' },
      page => page.getByRole('combobox', { name: 'The SID model' }),
      page => page.getByRole('slider', { name: 'The player\'s volume' }),
      { at: page => page.locator('.sidp-roms'), place: 'right' },
      { at: page => page.getByRole('button', { name: 'Minimise the SID player' }), place: 'top' },
    ],
  },
  {
    name: 'lib-tab',
    storage: roomy,
    setup: async ({ page }) => {
      for (const at of ['1800', '2000', '2800', '4000']) await addToLibrary(page, at);
      await tab(page, 'Library').click();
      await page.waitForTimeout(800);
      await page.locator('.lib-card').nth(1).click();
      await page.waitForTimeout(800);
    },
    area: page => main(page),
    pad: 0,
    callouts: [
      page => page.getByRole('tablist', { name: 'Kinds' }),
      page => page.getByRole('textbox', { name: 'Filter the library' }),
      page => button(page, 'Folder'),
      page => page.locator('.lib-card').first(),
      page => page.locator('.lib-card.on'),
      page => page.locator('.lib-show'),
      page => page.locator('.lib-kv'),
    ],
  },
];
