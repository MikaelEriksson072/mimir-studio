/* The pictures of docs/manual/09-cheats.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { openPrg } from './common';
import { until, type Ctx, type Shot } from '../manual-shots';

/** the small game of three lives of e2e/cheats.spec.ts (10 SYS2061): the lives at $082f shown as a digit in the screen's
 *  corner, a life lost each time the byte at $0830 is set */
const GAME = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x03, 0x8d, 0x2f, 0x08, 0xad, 0x2f, 0x08, 0x09, 0x30, 0x8d, 0x00, 0x04, 0xad, 0x30, 0x08, 0xf0, 0xf3, 0xa9, 0x00, 0x8d, 0x30, 0x08,
  0xce, 0x2f, 0x08, 0xd0, 0xe9, 0xad, 0x1e, 0xd0, 0x4c, 0x0d, 0x08, 0x00, 0x00];

const cheats = (page: Page): Locator => page.getByRole('region', { name: 'Cheats', exact: true });
const pane = (page: Page, name: string): Locator => cheats(page).getByRole('region', { name });

/** the row of the lives' byte in the search's list */
const livesRow = (page: Page): Locator => pane(page, 'Search the memory').getByRole('table', { name: 'Bytes left by the search' }).getByRole('row', { name: /\$082f/ });

/** lives.prg opened, the Cheats tab opened from the command palette, and the game started in the whole C64 */
async function startGame(ctx: Ctx): Promise<void> {
  const file = join(ctx.work, 'lives.prg');
  writeFileSync(file, Uint8Array.from(GAME));
  await openPrg(ctx, file);
  const { page } = ctx;
  await page.keyboard.press('Control+Shift+P');
  const q = page.getByRole('textbox', { name: 'Command', exact: true });
  await q.fill('Cheats: find cheats');
  await q.press('Enter');
  await cheats(page).getByRole('button', { name: 'Start the game' }).click();
  await until(async () => /the whole C64/.test(await page.getByRole('group', { name: 'Debugging' }).textContent() ?? ''), 30_000);
  await page.waitForTimeout(1500);
}

/** a search for the number shown */
async function searchFor(page: Page, n: number): Promise<void> {
  const search = pane(page, 'Search the memory');
  await search.getByRole('combobox', { name: 'What to search for' }).selectOption({ label: 'The number shown is' });
  await search.getByRole('textbox', { name: 'Value' }).fill(String(n));
  await search.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForTimeout(600);
}

/** a life taken: the game's trigger at $0830 set in The code that writes …, and read (and cleared) by the game */
async function loseLife(page: Page): Promise<void> {
  const code = pane(page, 'The code that writes it');
  await code.getByRole('textbox', { name: 'Address to look at' }).fill('$0830');
  await code.getByRole('button', { name: 'Look' }).click();
  await code.getByRole('button', { name: 'The byte at $0830' }).click();
  const field = code.getByRole('textbox', { name: 'The byte at $0830' });
  await field.fill('01');
  await field.press('Enter');
  await until(async () => (await code.locator('.cheat-now').textContent() ?? '').includes('= 00'));
  await page.waitForTimeout(300);
}

export const SHOTS: Shot[] = [
  {
    name: 'cheats-tab',
    start: 'empty',
    setup: async ctx => {
      const { page } = ctx;
      await startGame(ctx);
      await searchFor(page, 3);
      await loseLife(page);
      await searchFor(page, 2);
      await livesRow(page).getByRole('button', { name: '$082f', exact: true }).click();
      await page.waitForTimeout(500);
    },
    callouts: [
      page => cheats(page).getByRole('status').first(),
      page => cheats(page).getByRole('button', { name: 'Watch a square of the screen' }),
      page => pane(page, 'Search the memory').locator('h3'),
      page => pane(page, 'Found in the code').locator('h3'),
      page => pane(page, 'The code that writes it').locator('h3'),
      page => pane(page, 'Cheats of the project').locator('h3'),
      page => page.getByRole('group', { name: 'Debugging' }),
      { at: page => page.getByRole('region', { name: 'C64 screen' }), place: 'tr' },
    ],
  },
  {
    name: 'cheats-search',
    start: 'empty',
    setup: async ctx => {
      await startGame(ctx);
      await searchFor(ctx.page, 3);
      await loseLife(ctx.page);
      await searchFor(ctx.page, 2);
    },
    area: page => pane(page, 'Search the memory'),
    pad: 26,
    callouts: [
      page => pane(page, 'Search the memory').getByRole('combobox', { name: 'Size of the value' }),
      page => pane(page, 'Search the memory').getByRole('combobox', { name: 'What to search for' }),
      page => pane(page, 'Search the memory').getByRole('textbox', { name: 'Value' }),
      page => pane(page, 'Search the memory').getByRole('button', { name: 'Search', exact: true }),
      page => pane(page, 'Search the memory').getByRole('button', { name: 'Undo' }),
      { at: page => pane(page, 'Search the memory').getByRole('status'), place: 'left' },
      page => pane(page, 'Search the memory').getByRole('columnheader', { name: 'Holds it' }),
      page => livesRow(page).getByRole('button', { name: 'Freeze' }),
    ],
  },
  {
    name: 'cheats-code',
    start: 'empty',
    setup: async ctx => {
      const { page } = ctx;
      await startGame(ctx);
      await searchFor(page, 3);
      await loseLife(page);
      await searchFor(page, 2);
      await loseLife(page);
      await searchFor(page, 1);
      await livesRow(page).getByRole('button', { name: '$082f', exact: true }).click();
      await pane(page, 'The code that writes it').getByRole('button', { name: 'Unlimited' }).click();
      await page.waitForTimeout(500);
    },
    area: page => [pane(page, 'The code that writes it'), pane(page, 'Cheats of the project')],
    callouts: [
      page => pane(page, 'The code that writes it').getByRole('textbox', { name: 'Address to look at' }),
      page => pane(page, 'The code that writes it').locator('.cheat-now'),
      page => pane(page, 'The code that writes it').getByRole('button', { name: 'Unlimited' }),
      page => pane(page, 'The code that writes it').getByRole('button', { name: 'Freeze' }),
      { at: page => pane(page, 'The code that writes it').locator('.cheat-writer-head').first(), place: 'tr' },
      page => pane(page, 'The code that writes it').getByRole('button', { name: 'Never counted down' }).first(),
      page => pane(page, 'Cheats of the project').getByRole('listitem').first(),
      page => pane(page, 'Cheats of the project').getByRole('button', { name: 'POKEs', exact: true }),
    ],
  },
];
