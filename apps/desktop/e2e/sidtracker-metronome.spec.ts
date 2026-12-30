/* SidTracker's metronome (spec 10.10): on and off in the bar, with F9 and in Sound, its volume, that the clicks are heard,
 * and that it is as it was left the next time. The user: "skapa en metronom i sidtracker". */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
/** the loudest the meter was in a while, 0-1 */
const loudest = (page: Page, ms: number) => bar(page).locator('.trk-meter i').evaluate((el, t) => new Promise<number>(done => {
  let most = 0; const end = performance.now() + t;
  const look = () => { most = Math.max(most, Number(/scaleX\(([\d.e-]+)\)/.exec((el as HTMLElement).style.transform)?.[1] ?? 0)); if (performance.now() < end) requestAnimationFrame(look); else done(most); };
  look();
}), ms);

test('the metronome is turned on in the bar, with F9 and in Sound, and is heard over an empty song', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  const button = bar(page).locator('.trk-transport').getByRole('button', { name: 'Metronome' });
  await expect(button).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 });
  await page.keyboard.press('Space');
  await expect(page.locator('.trk-place')).toContainText('0:01', { timeout: 15_000 });
  expect(await loudest(page, 1200)).toBeLessThan(0.1);
  await page.keyboard.press('F9');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => loudest(page, 1200)).toBeGreaterThan(0.2);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  // in Live the bar has it in Sound, with its volume
  await page.keyboard.press('Space');
  await bar(page).getByRole('button', { name: 'Live', exact: true }).click();
  await bar(page).getByRole('button', { name: 'Sound', exact: true }).click();
  const box = bar(page).getByRole('dialog', { name: 'Sound' });
  await box.getByRole('button', { name: 'Metronome' }).click();
  await expect(box.getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('slider', { name: 'Click' }).fill('35');
  await expect(box).toContainText('35 %');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByRole('button', { name: /^Without a project/ }).or(page.getByRole('tab', { name: 'SidTracker', exact: true })).first().click();
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await bar(page).getByRole('button', { name: 'Sound', exact: true }).click();
  await expect(box.getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'true');
  await expect(box).toContainText('35 %');
});
