/* The pictures of docs/manual/13-c64-ultimate.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Locator, Page } from '@playwright/test';
import { type Shot } from '../manual-shots';

const win = (page: Page): Locator => page.getByRole('dialog', { name: 'C64 Ultimate', exact: true });

export const SHOTS: Shot[] = [
  {
    // (no device on the network here: the window as it is before an address is set)
    name: 'ultimate-window',
    setup: async ({ page }) => {
      await page.locator('.titlebar').getByRole('button', { name: 'C64 Ultimate' }).click();
      await win(page).waitFor();
      await page.waitForTimeout(500);
    },
    area: page => win(page),
    callouts: [
      page => win(page).getByRole('textbox', { name: 'Address of the C64 Ultimate' }),
      page => win(page).getByRole('textbox', { name: 'Network password of the C64 Ultimate' }),
      page => win(page).getByRole('button', { name: 'Connect' }),
      page => win(page).getByRole('button', { name: 'Find on the network' }),
      { at: page => win(page).getByRole('status', { name: 'C64 Ultimate status' }), place: 'left' },
      { at: page => win(page).getByRole('region', { name: 'Machine' }), place: 'left' },
      { at: page => win(page).getByRole('region', { name: 'Send' }), place: 'left' },
      { at: page => win(page).getByRole('region', { name: 'Drives' }), place: 'left' },
      { at: page => win(page).getByRole('region', { name: 'Memory' }), place: 'left' },
      { at: page => win(page).getByRole('region', { name: 'Keyboard' }), place: 'left' },
    ],
  },
];
