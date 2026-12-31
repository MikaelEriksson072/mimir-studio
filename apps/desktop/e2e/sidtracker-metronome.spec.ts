/* SidTracker's metronome and what is counted in (spec 10.10): on and off in the bar, with F9 and in Sound, its volume, that the clicks are heard,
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

test('a bar is counted in before the song plays while notes are written: the beats left are shown, and Space stops it', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  const place = page.locator('.trk-place');
  await expect(place).toBeVisible({ timeout: 30_000 });
  await bar(page).getByRole('button', { name: 'Sound', exact: true }).click();
  const box = bar(page).getByRole('dialog', { name: 'Sound' }), one = box.getByRole('group', { name: 'Count in' }).getByRole('button', { name: '1 bar' });
  await one.click();
  await expect(one).toHaveAttribute('aria-pressed', 'true');
  await box.screenshot({ path: test.info().outputPath('sound.png') });
  await page.keyboard.press('Escape');
  // (what the place says, each time it is another thing)
  await place.evaluate(el => { const seen: string[] = []; (window as unknown as { seen: string[] }).seen = seen; new MutationObserver(() => { const b = `${el.querySelector('.trk-place-n')?.textContent}|${el.querySelector('b')?.textContent}`; if (seen[seen.length - 1] !== b) seen.push(b); }).observe(el, { childList: true, characterData: true, subtree: true }); });
  // (the keys are on Sound, which Space would open again)
  await bar(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(place).toContainText('Count in', { timeout: 15_000 });
  await expect(place).toContainText('0:01', { timeout: 15_000 });
  expect((await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).filter(x => x.startsWith('Count in|'))).toEqual(['Count in|4', 'Count in|3', 'Count in|2', 'Count in|1']);
  await page.keyboard.press('Space');
  await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(place).toContainText('Count in');
  await page.keyboard.press('Space');
  await expect(place).not.toContainText('Count in');
  await expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  // with Write notes off the song plays at once
  await page.keyboard.press('F4');
  await place.evaluate(() => { (window as unknown as { seen: string[] }).seen.length = 0; });
  await page.keyboard.press('Space');
  await expect(place).toContainText('0:01', { timeout: 15_000 });
  expect((await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).some(x => x.startsWith('Count in'))).toBe(false);
  await page.keyboard.press('Space');
  // the arrow beside the metronome has it in a menu, which says what is chosen; so has the right button
  const arrow = bar(page).getByRole('button', { name: /^Count in: / });
  await expect(arrow).toHaveAccessibleName('Count in: 1 bar');
  await arrow.click();
  const menu = page.getByRole('menu');
  await expect(menu).toContainText('Count in');
  await page.screenshot({ path: test.info().outputPath('menu.png'), clip: { x: 0, y: 0, width: 900, height: 260 } });
  await menu.getByText('2 bars').click();
  await expect(arrow).toHaveAccessibleName('Count in: 2 bars');
  await bar(page).locator('.trk-transport').getByRole('button', { name: 'Metronome' }).click({ button: 'right' });
  await menu.getByText('Off').click();
  await expect(arrow).toHaveAccessibleName('Count in: off');
  await expect(bar(page).locator('.trk-transport').getByRole('button', { name: 'Metronome' })).toHaveAttribute('aria-pressed', 'false');
});
