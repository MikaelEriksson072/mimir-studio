/* Scene and Pattern, the menus beside File in SidTracker's bar (spec 10.10): what is done to the scene and to the pattern one
 * is in, whichever of the three views is shown, all patterns and all scenes deleted and had back, and that the bar has room
 * for its menus in every window. The user: "Brevid file, skapa 2 menyer till. Scene och Pattern, tycker det är jobbigt att
 * hålla på att klicka runt för att manipulera scens och patterns. Till exempel, vart hittar jag funktionen att radera
 * pattern eller alla patterns." */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { toast, waitForListing } from './helpers';

type Name = 'File' | 'Scene' | 'Pattern';
const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const button = (page: Page, name: Name) => bar(page).getByRole('button', { name, exact: true });
const menu = (page: Page) => page.getByRole('menu').first();
const view = (page: Page, name: 'Edit' | 'Piano roll' | 'Live') => bar(page).getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true }).click();
/** one of the menus opened, and an item of it chosen */
async function from(page: Page, name: Name, item: string | RegExp): Promise<void> {
  await button(page, name).click();
  await menu(page).getByRole('menuitem', { name: item }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
}
const scenes = (page: Page) => page.getByRole('option', { name: /^Scene \d+, / });
/** the patterns a scene has, as the list of scenes says them */
const patterns = (page: Page, scene: number) => scenes(page).nth(scene - 1).locator('.trk-ar-num');
async function openDemo(page: Page): Promise<void> {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await expect(bar(page)).toBeVisible({ timeout: 30_000 });
  await from(page, 'File', 'Open the demo song');
  await expect(bar(page).getByRole('button', { name: 'Song info: Ratatosk' })).toBeVisible();
}

test('Scene and Pattern beside File change the scene and the pattern one is in, and delete one or all of them', async ({ page }) => {
  await openDemo(page);
  const undo = bar(page).getByRole('button', { name: /^Undo/ }), list = page.getByRole('listbox', { name: /^Scenes: / });
  await expect(scenes(page)).toHaveCount(10);

  await test.step('they are a row of menus: the pointer on another opens that one, and so do the arrows', async () => {
    await button(page, 'Scene').click();
    await expect(menu(page)).toContainText('Scene 1: Intro');
    await expect(button(page, 'Scene')).toHaveAttribute('aria-expanded', 'true');
    await button(page, 'Pattern').hover();
    await expect(menu(page)).toContainText(/^Voice 2 in scene 1: 09 Plucks, opening/);
    await expect(button(page, 'Scene')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowLeft');
    await expect(menu(page)).toContainText('Scene 1: Intro');
    await page.keyboard.press('ArrowLeft');
    await expect(menu(page).getByRole('menuitem', { name: 'Open the demo song' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(menu(page)).toContainText('Delete all patterns (26)');
    // the button again puts it away, and with none open the pointer opens none
    await button(page, 'Pattern').click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await button(page, 'File').hover();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  await test.step('a scene is made after the one one is in, gets its name under the menu, is moved and deleted', async () => {
    await from(page, 'Scene', 'New scene after it');
    await expect(scenes(page)).toHaveCount(11);
    await expect(scenes(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await from(page, 'Scene', 'Rename…');
    const name = page.getByRole('textbox', { name: 'The scene\'s name' });
    await expect(name).toBeFocused();
    await page.keyboard.type('Bridge');
    await page.keyboard.press('Enter');
    await expect(name).toBeHidden();
    await expect(scenes(page).nth(1)).toContainText('Bridge');
    await from(page, 'Scene', 'Move down');
    await expect(scenes(page).nth(2)).toContainText('Bridge');
    // Escape leaves the name as it was, and the keys are the tracker's again
    await from(page, 'Scene', 'Rename…');
    await page.keyboard.type('Nothing');
    await page.keyboard.press('Escape');
    await expect(name).toBeHidden();
    await expect(scenes(page).nth(2)).toContainText('Bridge');
    await from(page, 'Scene', 'Delete the scene');
    await expect(scenes(page)).toHaveCount(10);
    await expect(list).not.toContainText('Bridge');
  });

  await test.step('a pattern is deleted out of every scene that has it, and Undo has it back', async () => {
    await scenes(page).nth(1).locator('.trk-ar-name').click();
    await expect(patterns(page, 2)).toHaveText(['02', '11', '17', '··']);
    await expect(patterns(page, 7)).toHaveText(['06', '11', '22', '26']);
    await from(page, 'Pattern', 'Delete the pattern (used 3 times)');
    await expect(toast(page, 'Pattern 11 Chords, verse is deleted, in all 3 places that had it. The patterns after it are renumbered (Undo has it back)')).toBeVisible();
    await expect(patterns(page, 2)).toHaveText(['02', '··', '16', '··']);
    await expect(patterns(page, 7)).toHaveText(['06', '··', '21', '25']);
    await undo.click();
    await expect(patterns(page, 7)).toHaveText(['06', '11', '22', '26']);
  });

  await test.step('a scene is duplicated with patterns of its own, and those no scene has are deleted', async () => {
    await from(page, 'Scene', 'Duplicate with copies of its patterns');
    await expect(patterns(page, 3)).toHaveText(['27', '28', '29', '··']);
    await from(page, 'Scene', 'Take all patterns out of it');
    await expect(patterns(page, 3)).toHaveText(['··', '··', '··', '··']);
    await from(page, 'Pattern', 'Delete the patterns no scene has (3)');
    await expect(toast(page, '3 patterns that no scene had are deleted (Undo has them back)')).toBeVisible();
    await from(page, 'Scene', 'Delete the scene');
    await expect(scenes(page)).toHaveCount(10);
  });

  await test.step('all patterns are deleted as the song plays, then all scenes, and Undo has both back', async () => {
    await from(page, 'Pattern', 'Choose a pattern…');
    await expect(page.getByRole('dialog', { name: 'Choose a pattern' })).toBeVisible();
    await page.keyboard.press('Escape');
    await bar(page).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.trk-place')).toContainText('0:01', { timeout: 15_000 });
    await from(page, 'Pattern', 'Delete all patterns (26)');
    await expect(toast(page, 'All 26 patterns are deleted. The scenes are still there, with nothing in them (Undo has the patterns back)')).toBeVisible();
    await expect(scenes(page)).toHaveCount(10);
    // (an empty one to write in, where one is: in the scene that sounds, as the editor goes along with the song)
    await expect(patterns(page, 1)).toHaveText(['··', '01', '··', '··']);
    await expect(patterns(page, 7)).toHaveText(['··', '··', '··', '··']);
    await from(page, 'Scene', 'Delete all scenes (10)');
    await expect(scenes(page)).toHaveCount(1);
    // (the song goes on, with nothing to hear)
    await expect(page.locator('.trk-place')).toContainText('0:03', { timeout: 15_000 });
    await bar(page).getByRole('button', { name: 'Stop', exact: true }).click();
    await undo.click();
    await expect(scenes(page)).toHaveCount(10);
    await undo.click();
    await expect(patterns(page, 7)).toHaveText(['06', '11', '22', '26']);
  });

  await test.step('in Live they are for the clip the keys are at', async () => {
    await view(page, 'Live');
    const live = page.getByRole('region', { name: 'Live', exact: true }), pad = (voice: number, scene: number) => live.getByRole('button', { name: new RegExp(`^Voice ${voice}, scene ${scene}: `) });
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await expect(pad(1, 2)).toHaveClass(/\bhere\b/);
    await button(page, 'Pattern').click();
    await expect(menu(page)).toContainText(/^Voice 1 in scene 2: 02 Bass, groove/);
    await menu(page).getByRole('menuitem', { name: 'Rename the pattern…' }).click();
    await expect(page.getByRole('textbox', { name: 'The pattern\'s name' })).toBeFocused();
    await page.keyboard.type('Deep bass');
    await page.keyboard.press('Enter');
    await expect(pad(1, 2)).toHaveAccessibleName(/^Voice 1, scene 2: Deep bass, /);
    await from(page, 'Scene', 'New scene after it');
    await expect(pad(1, 3)).toHaveClass(/\bhere\b/);
    await expect(pad(1, 3)).toHaveAccessibleName(/empty/);
    // the patterns to choose from open here too
    await from(page, 'Pattern', 'Choose a pattern…');
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    await expect(pad(1, 3)).toHaveAccessibleName(/^Voice 1, scene 3: Bass, break, /);
    await from(page, 'Pattern', 'Delete the pattern (used 2 times)');
    await expect(pad(1, 3)).toHaveAccessibleName(/empty/);
    await from(page, 'Scene', 'Delete all scenes (11)');
    await expect(live.getByRole('button', { name: /: start it$/ })).toHaveCount(1);
    await expect(pad(1, 1)).toHaveClass(/\bhere\b/);
  });
});

test('the bar has room for its menus in every window, with one SID or two', async ({ app, page }) => {
  await openDemo(page);
  /** the widths where the bar's row is wider than the bar, or one of the menus is not all there */
  const tooWide = async (): Promise<string[]> => {
    const out: string[] = [];
    // (the narrowest there is of each of its stages, tracker-files.css, and the window as it comes)
    for (const width of [1687, 1639, 1563, 1497, 1464, 1458, 1419, 1239, 1179, 1122, 1004, 985, 907, 822, 760]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 760), width);
      // (a scaled display can make it a pixel wider than it was told)
      await expect.poll(async () => [0, 1].includes(await page.evaluate(() => window.innerWidth) - width)).toBe(true);
      const over = await bar(page).evaluate(el => {
        const right = el.getBoundingClientRect().right, at = [...el.children].filter(c => c.getBoundingClientRect().width).map(c => c.getBoundingClientRect()), menus = [...el.querySelectorAll('.trk-menus button')].map(b => b.getBoundingClientRect());
        return Math.max(el.scrollWidth - el.clientWidth, Math.round(Math.max(...at.map(r => r.right)) - right), ...at.slice(1).map((r, i) => Math.round(at[i].right - r.left)), menus.length === 3 && menus.every(r => r.width > 30) ? 0 : 999);
      });
      if (over > 0) out.push(`${width}: ${over}`);
    }
    return out;
  };
  for (const name of ['Edit', 'Live'] as const) { await view(page, name); expect(await tooWide(), `in ${name}`).toEqual([]); }
  await view(page, 'Edit');
  await bar(page).getByRole('button', { name: 'SID', exact: true }).click();
  await bar(page).getByRole('dialog', { name: 'SID' }).getByRole('button', { name: 'Two SIDs' }).click();
  await page.keyboard.press('Escape');
  expect(await tooWide(), 'with two SIDs').toEqual([]);
});
