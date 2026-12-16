/* The pictures of docs/manual/14-scripts.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { button, tab, type Shot } from '../manual-shots';

const dash = (page: Page) => page.getByRole('region', { name: 'Scripts dashboard' });

/** the Scripts tab shown, the template Find text added to the project from the JavaScript templates (its editor opens) */
async function addFindText(page: Page): Promise<void> {
  await tab(page, 'Scripts').click();
  const folder = page.getByRole('button', { name: 'JavaScript templates', exact: true });
  if (await folder.getAttribute('aria-expanded') !== 'true') await folder.click();
  await page.getByRole('button', { name: 'Add the template Find text to the project' }).click();
  await page.getByRole('option', { name: 'find_text' }).waitFor();
  await page.waitForTimeout(500);
}

export const SHOTS: Shot[] = [
  {
    name: 'scripts-dashboard',
    setup: async ({ page }) => {
      await addFindText(page);
      await button(page, 'Scripts dashboard').click();
      await dash(page).getByRole('button', { name: 'New script' }).click();
      await page.waitForTimeout(500);
      await button(page, 'Scripts dashboard').click();
      // (the folder of JavaScript templates closed again, so that the project's scripts are in view)
      await dash(page).getByRole('button', { name: 'JavaScript templates', exact: true }).click();
      await page.waitForTimeout(500);
    },
    area: page => [dash(page).getByRole('heading', { name: 'Scripts', exact: true }), dash(page).getByRole('region', { name: 'Library scripts' })],
    pad: 12,
    callouts: [
      page => dash(page).getByRole('searchbox', { name: 'Search the scripts, the library and the templates' }),
      page => dash(page).getByRole('button', { name: 'New script', exact: true }),
      page => dash(page).getByRole('button', { name: 'Guide', exact: true }),
      { at: page => dash(page).getByRole('group', { name: 'Scripts in numbers' }), place: 'top' },
      page => dash(page).getByRole('region', { name: 'Script templates' }),
      { at: page => dash(page).getByRole('list', { name: 'Scripts in the project' }), place: 'tr' },
      page => dash(page).getByRole('button', { name: 'Run find_text' }),
      { at: page => dash(page).getByRole('button', { name: 'Favourite find_text' }), place: 'left' },
    ],
  },
  {
    name: 'scripts-editor',
    setup: async ({ page }) => {
      await addFindText(page);
      await page.locator('button.scr-run:visible').click();
      await page.waitForTimeout(2500);
    },
    area: page => [page.locator('.scripts > .scr-list'), button(page, 'Full screen')],
    pad: 6,
    callouts: [
      page => button(page, 'Scripts dashboard'),
      { at: page => page.getByRole('listbox', { name: 'Scripts' }), place: 'right' },
      page => page.locator('.scr-check:visible'),
      page => page.locator('label.scr-safe:visible'),
      page => page.locator('button.scr-run:visible'),
      page => button(page, 'Save to library'),
      page => page.getByRole('tablist', { name: 'Output of the script' }),
      { at: page => button(page, 'Full screen'), place: 'left' },
    ],
  },
];
