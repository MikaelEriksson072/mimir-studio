/* SidTracker's shortcuts in the inspector's place (spec 10.10, Genvägarna), in the real app: the strip, the keys of each
 * view, a key pressed by a click, and the panel kept open. The user: "I sidtracker läget används inte sidopanelen
 * inspector. Tänkte att vi kunde ha lite short cuts tillhörande sidtracker. Lägg lämpliga shortcuts där." */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { newProject, stubDialogs, waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'SidTracker\'s shortcuts' });
const rail = (page: Page) => page.getByRole('button', { name: 'Shortcuts', exact: true });
const cap = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });
async function demo(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Open the demo song' }).click();
  await expect(bar(page).getByRole('button', { name: 'Song info: Ratatosk' })).toBeVisible();
}
const plays = (page: Page) => expect(bar(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
const still = (page: Page) => expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();

/** every key of the panel that can be clicked, clicked: those that nothing in the window took */
const untaken = (page: Page, but: string[]) => page.evaluate(async skip => {
  const real = EventTarget.prototype.dispatchEvent, out: string[] = [];
  let took = true;
  EventTarget.prototype.dispatchEvent = function (e: Event) { const r = real.call(this, e); if (e.type === 'keydown') took = !r; return r; };
  try {
    for (const label of [...document.querySelectorAll('.trk-keys-caps button')].map(b => b.getAttribute('aria-label')!)) {
      if (skip.some(s => label.startsWith(`${s}: `))) continue;
      took = false;
      document.querySelector<HTMLElement>(`.trk-keys-caps button[aria-label="${CSS.escape(label)}"]`)?.click();
      await new Promise(r => setTimeout(r, 40));
      if (!took) out.push(label);
      // (what it opened is closed, for the next one)
      const box = document.activeElement?.closest('[role=dialog], input');
      if (box) real.call(document.activeElement!, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
  } finally { EventTarget.prototype.dispatchEvent = real; }
  return out;
}, but);

test('SidTracker has its shortcuts where the inspector is, and a click on a key presses it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await expect(bar(page)).toBeVisible({ timeout: 30_000 });
  await demo(page);

  await test.step('the strip says Shortcuts, and opens them over the song', async () => {
    await expect(page.getByRole('button', { name: 'Inspector', exact: true })).toHaveCount(0);
    await expect(panel(page)).toBeHidden();
    await rail(page).click();
    await expect(panel(page)).toContainText('The keys in Edit.');
    await expect(panel(page).getByRole('region', { name: 'Scenes' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('drawer.png') });
  });

  await test.step('Space is Play still, by the key and by a click on it, and Esc folds the panel in', async () => {
    await page.keyboard.press('Space');
    await plays(page);
    await cap(page, 'Space: play, stop').click();
    await still(page);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  });

  await test.step('kept open, it goes with the view', async () => {
    await rail(page).click();
    await panel(page).getByRole('button', { name: 'Keep the shortcuts open' }).click();
    await expect(rail(page)).toHaveCount(0);
    await cap(page, 'F3: the next / previous view').click();
    await expect(panel(page)).toContainText('The keys in the piano roll.');
    await page.screenshot({ path: test.info().outputPath('roll.png') });
    await cap(page, 'F3: the next / previous view').click();
    await expect(panel(page)).toContainText('The keys in Live.');
    await page.screenshot({ path: test.info().outputPath('live.png') });
    await cap(page, 'F3: the next / previous view').click();
    await expect(panel(page)).toContainText('The keys in Edit.');
    await page.screenshot({ path: test.info().outputPath('edit.png') });
  });

  await test.step('a key for the scenes is pressed in their list, a field that is typed in is left first', async () => {
    const scenes = page.getByRole('listbox', { name: /^Scenes: / }), n = await scenes.locator('[data-scene]').count();
    await cap(page, 'Ctrl+D: duplicate the scene').click();
    await expect(scenes.locator('[data-scene]')).toHaveCount(n + 1);
    await cap(page, 'Ctrl+Z: undo / redo').click();
    await expect(scenes.locator('[data-scene]')).toHaveCount(n);
    const name = page.getByRole('textbox', { name: 'The instrument\'s name' });
    await name.fill('Typed');
    await cap(page, 'End: the first / last row').click();
    await expect(name).toHaveValue('Typed');
    await expect(name).not.toBeFocused();
  });

  await test.step('every key in every view is one that the tracker takes', async () => {
    const files = ['Ctrl+O', 'Ctrl+S', 'Ctrl+Shift+S', 'Ctrl+E', 'F3', 'Shift+F3'];
    for (const view of ['Edit', 'the piano roll', 'Live']) {
      await expect(panel(page)).toContainText(`The keys in ${view}.`);
      // (Esc is for what is marked, and the last scene with nothing of its own)
      expect(await untaken(page, [...files, 'Esc'])).toEqual([]);
      await cap(page, 'F3: the next / previous view').click();
    }
  });

  await test.step('the listing has its inspector back, and the shortcuts are there again after it', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await expect(page.locator('.insp-head')).toHaveText('Inspector');
    await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    await panel(page).getByRole('button', { name: 'Every key, in the manual' }).click();
    await expect(page.getByRole('tab', { name: /manual/i })).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('in a SidTracker project', () => {
  test.use({ start: 'none' });
  test('the shortcuts are there too, and in no other tab', async ({ workDir, app, page }) => {
    const form = await newProject(page, 'SidTracker');
    await form.getByLabel('Name').fill('my tunes');
    await stubDialogs(app, { open: [workDir] });
    await form.getByRole('button', { name: 'Change…' }).click();
    await expect(form).toContainText(`Creates ${join(workDir, 'my tunes')}`);
    await form.getByRole('button', { name: 'Create project' }).click();
    await expect(bar(page)).toBeVisible({ timeout: 30_000 });
    await rail(page).click();
    await panel(page).getByRole('button', { name: 'Keep the shortcuts open' }).click();
    await expect(panel(page)).toBeVisible();
    const song = await page.locator('.trk').boundingBox(), keys = await panel(page).boundingBox();
    expect(song!.x + song!.width).toBeLessThanOrEqual(keys!.x + 1);
    await page.screenshot({ path: test.info().outputPath('project.png') });
    await page.getByRole('tab', { name: 'Library' }).click();
    await expect(page.locator('.insp-col, .insp-rail').filter({ visible: true })).toHaveCount(0);
  });
});
