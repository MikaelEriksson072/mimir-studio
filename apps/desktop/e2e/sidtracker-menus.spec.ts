/* Scene and Pattern, the menus beside File in SidTracker's bar (spec 10.10): what is done to the scene and to the pattern one
 * is in, whichever of the three views is shown, all patterns and all scenes deleted and had back; that the bar and the piano
 * roll's two rows have room for what is in them in every window, and say what it is of. The user: "Brevid file, skapa 2
 * menyer till. Scene och Pattern, tycker det är jobbigt att hålla på att klicka runt för att manipulera scens och patterns.
 * Till exempel, vart hittar jag funktionen att radera pattern eller alla patterns." */
import type { Locator, Page } from '@playwright/test';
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

/** The widths at which a part of a row is outside it or lies over another, when `box`, which the row asks for its room, is made
 *  as wide as that: every stage of what is left out (tracker-files.css, tracker-roll.css) from its widest to its narrowest. */
const crowded = (page: Page, box: string, row: string, widest: number, narrowest: number) => page.locator(box).evaluate((el, [row, widest, narrowest]) => {
  const s = (el as HTMLElement).style, was = s.cssText, r = el.querySelector(row)!, out: string[] = [];
  s.flex = 'none';
  for (let w = widest; w >= narrowest; w--) {
    s.width = `${w}px`;
    const { left, right } = r.getBoundingClientRect(), at = [...r.children].map(c => c.getBoundingClientRect()).filter(b => b.width > 0);
    const over = Math.max(...at.map((a, i) => Math.max(left - a.left, a.right - right, ...at.slice(i + 1).filter(b => b.top < a.bottom && a.top < b.bottom).map(b => Math.min(a.right, b.right) - Math.max(a.left, b.left)))));
    if (over > 0.6) out.push(`${row} at ${w}: ${Math.round(over)}`);
  }
  s.cssText = was;
  return out;
}, [row, widest, narrowest] as const);

test('the bar has room for its menus in every window, with one SID or two, and the piano roll for its tools and the pattern\'s name', async ({ app, page }) => {
  await openDemo(page);
  /** the widths where the bar's row is wider than the bar, or one of the menus is not all there */
  const tooWide = async (): Promise<string[]> => {
    const out: string[] = [];
    // (the window as it comes, one as wide as a laptop's screen, and smaller ones)
    for (const width of [1635, 1464, 1440, 1239, 985, 822, 760]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 760), width);
      // (a scaled display can make it a pixel wider than it was told)
      await expect.poll(async () => [0, 1].includes(await page.evaluate(() => window.innerWidth) - width)).toBe(true);
      const over = await bar(page).evaluate(el => {
        const right = el.getBoundingClientRect().right, at = [...el.children].filter(c => c.getBoundingClientRect().width).map(c => c.getBoundingClientRect()), menus = [...el.querySelectorAll('.trk-menus button')].map(b => b.getBoundingClientRect());
        return Math.max(el.scrollWidth - el.clientWidth, Math.round(Math.max(...at.map(r => r.right)) - right), ...at.slice(1).map((r, i) => Math.round(at[i].right - r.left)), menus.length === 3 && menus.every(r => r.width > 30) ? 0 : 999);
      });
      if (over > 0) out.push(`${width}: ${over}`);
    }
    return [...out, ...await crowded(page, '.trk-barbox', '.trk-bar', 1800, 760)];
  };
  const rows = async (): Promise<string[]> => [...await crowded(page, '.trk-roll', '.trk-rt', 1700, 330), ...await crowded(page, '.trk-roll', '.trk-ro', 1700, 330)];
  for (const name of ['Edit', 'Piano roll', 'Live'] as const) {
    await view(page, name);
    expect(await tooWide(), `in ${name}`).toEqual([]);
    if (name === 'Piano roll') expect(await rows(), 'the rows of the piano roll').toEqual([]);
  }
  await view(page, 'Edit');
  await bar(page).getByRole('button', { name: 'SID', exact: true }).click();
  const sids = bar(page).getByRole('dialog', { name: 'SID' });
  await sids.getByRole('button', { name: 'Two SIDs' }).click();
  await sids.getByRole('group', { name: 'The model of SID 1' }).getByRole('button', { name: '6581' }).click();
  await page.keyboard.press('Escape');
  expect(await tooWide(), 'with two SIDs').toEqual([]);
  await view(page, 'Piano roll');
  expect(await rows(), 'the rows of the piano roll with two SIDs').toEqual([]);
});

/* The user, with a picture of the right end of the bar and of the piano roll's rows: "denna del tycker jag är otydlig, 1. octave
 * på vad? 2. vänster/höger pil gör vad? flytta in den i piano roll rutan med förstorings glas symboler. Vill ha det mer
 * tydligt överlag, att det handlar om patterns(på den sista delen till höger)". */
test('the octave is said to be the keys\', Follow is beside the magnifying glasses of the piano roll, and the pattern that is drawn in is named as one', async ({ page }) => {
  await openDemo(page);
  const roll = page.getByRole('region', { name: 'Piano roll', exact: true }), tools = roll.getByRole('toolbar', { name: 'Tools of the piano roll' }), undo = bar(page).getByRole('button', { name: /^Undo/ });

  await test.step('it is read on from the voices the keys play, in all three views, and is not in the bar', async () => {
    const keys = page.getByRole('region', { name: 'Keyboard' }), octave = keys.getByRole('group', { name: 'Octave' });
    for (const name of ['Live', 'Edit', 'Piano roll'] as const) {
      await view(page, name);
      await expect(keys).toContainText(/^Keys play.*in octave4/);
      await expect(bar(page)).not.toContainText(/octave/i);
    }
    await octave.hover();
    await page.mouse.wheel(0, -100);
    await expect(octave).toHaveText('in octave5');
    await page.keyboard.press(',');
    await expect(octave).toHaveText('in octave4');
  });

  await test.step('Edit and Piano roll are where they were as one goes between them', async () => {
    const at = () => bar(page).getByRole('group', { name: 'View' }).evaluate(e => e.getBoundingClientRect().left), here = await at();
    await view(page, 'Edit');
    expect(await at()).toBe(here);
    await view(page, 'Piano roll');
    expect(await at()).toBe(here);
  });

  await test.step('Follow and the two magnifying glasses are beside each other, and these show less and more of the scene', async () => {
    const less = tools.getByRole('button', { name: 'Zoom in' }), more = tools.getByRole('button', { name: 'Zoom out' }), box = async (of: Locator) => (await of.boundingBox())!;
    const [follow, first, second] = [await box(tools.getByRole('button', { name: 'Follow the song' })), await box(more), await box(less)];
    expect(first.x - (follow.x + follow.width)).toBeLessThan(12);
    expect(second.x - (first.x + first.width)).toBeLessThan(4);
    // (how wide a row is)
    const wide = () => page.locator('.trk-rv-grid').evaluate(e => parseFloat(getComputedStyle(e).getPropertyValue('--px')));
    await expect(more).toBeDisabled();
    const all = await wide();
    await less.click();
    await expect.poll(wide).toBeGreaterThan(all);
    await more.click();
    await expect.poll(wide).toBe(all);
    await expect(more).toBeDisabled();
  });

  await test.step('the pattern has its number, its name and its menu, and in how many places it is used: there it is made this one\'s own', async () => {
    const voices = roll.getByRole('group', { name: 'Voices' }), pattern = voices.getByRole('group', { name: 'Pattern' }), used = voices.getByRole('button', { name: /^Used in \d+ places$/ });
    await scenes(page).nth(1).click({ position: { x: 60, y: 14 } });
    await voices.getByRole('button', { name: 'Voice 2', exact: true }).click();
    await expect(voices.getByText('Pattern', { exact: true })).toBeVisible();
    await expect(pattern).toHaveText(/^11\D/);
    await expect(used).toHaveAccessibleName('Used in 3 places');
    // (in the window as it comes there is room for that much of it)
    await expect(used).toHaveText('in 3 places', { useInnerText: true });
    await pattern.getByRole('button', { name: 'Menu of Voice 2' }).click();
    await expect(menu(page)).toContainText('Rename the pattern…');
    await page.keyboard.press('Escape');
    await used.click();
    await menu(page).getByRole('menuitem', { name: 'Make its own copy here' }).click();
    await expect(undo).toHaveAccessibleName('Undo: Make a pattern its own');
    await expect(used).toHaveCount(0);
    await expect(pattern).not.toHaveText(/^11\D/);
    await voices.getByRole('button', { name: 'Samples', exact: true }).click();
    await expect(pattern).toHaveText('No pattern yet');
  });
});
