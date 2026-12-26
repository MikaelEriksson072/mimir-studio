/* The pictures of docs/manual/17-sidtracker.md (scripts/manual-shots.ts makes them, see its head). One entry a picture:
 * all of the demo song, in the work without a project. The app has no sound here (--mute-audio), and a song plays as it
 * does with one, so the lights and the curves are the song's own. */
import type { Page } from '@playwright/test';
import { button, tab, until, type Shot } from '../manual-shots';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const live = (page: Page) => page.getByRole('region', { name: 'Live', exact: true });
const menuItem = (page: Page, name: string) => page.getByRole('menu').getByRole('menuitem', { name });

/** the SidTracker tab with the demo song in it, the keys in its patterns */
async function demoSong(page: Page): Promise<void> {
  await tab(page, 'SidTracker').click();
  await page.getByRole('region', { name: 'Where to begin' }).waitFor({ timeout: 20_000 });
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await menuItem(page, 'Open the demo song').click();
  await bar(page).getByRole('button', { name: /^Song info: Ratatosk/ }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(600);
}
/** a scene played from its start, for so many seconds */
async function playScene(page: Page, scene: number, seconds: number): Promise<void> {
  await page.locator('.trk-ar').getByRole('button', { name: `Play from scene ${scene}`, exact: false }).first().click();
  await bar(page).getByRole('button', { name: 'Stop', exact: true }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(seconds * 1000);
}
/** the Live view, the song going on */
async function liveSet(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'Live', exact: true }).click();
  await live(page).getByRole('button', { name: /^Voice 1, scene 3: / }).waitFor({ timeout: 10_000 });
}

export const SHOTS: Shot[] = [
  {
    name: 'sidtracker-window',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 3, 4);
    },
    callouts: [
      { at: page => tab(page, 'SidTracker'), place: 'right' },
      { at: page => page.locator('.trk-bar'), place: 'left' },
      { at: page => page.locator('.trk-ar'), place: 'left' },
      { at: page => page.locator('.trk-pat'), place: 'bottom' },
      { at: page => page.locator('.trk-ins'), place: 'right' },
      { at: page => page.locator('.trk-designer'), place: 'left' },
      { at: page => page.locator('.trk-pno'), place: 'right' },
    ],
  },
  {
    name: 'sidtracker-bar',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 3, 4);
    },
    area: page => page.locator('.trk-bar'),
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-file'), place: 'bottom' },
      { at: page => page.locator('.trk-title'), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-play'), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Loop the scene' }), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Write notes' }), place: 'bottom' },
      { at: page => page.locator('.trk-place'), place: 'bottom' },
      { at: page => page.locator('.trk-tempo'), place: 'bottom' },
      { at: page => bar(page).getByRole('group', { name: 'View', exact: true }), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-step').nth(0), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-step').nth(1), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Follow the song' }), place: 'bottom' },
      { at: page => page.locator('.trk-undo'), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-sidpop'), place: 'bottom' },
      { at: page => page.locator('.trk-vol'), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'MCP', exact: true }), place: 'bottom' },
    ],
  },
  {
    // (the server off, as the app comes: nothing is started)
    name: 'sidtracker-mcp',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 3, 2);
      await bar(page).getByRole('button', { name: 'MCP', exact: true }).click();
      await page.getByRole('region', { name: 'MCP terminal' }).getByRole('button', { name: /^Switch the server on and start/ }).waitFor();
      await page.waitForTimeout(1500);
    },
    callouts: [
      { at: page => bar(page).getByRole('button', { name: 'MCP', exact: true }), place: 'bottom' },
      { at: page => page.getByRole('region', { name: 'MCP terminal' }).getByRole('status'), place: 'right' },
      { at: page => page.getByRole('button', { name: /^Switch the server on and start/ }), place: 'bottom' },
      { at: page => page.locator('.trk-mcp-split'), place: 'right' },
    ],
  },
  {
    name: 'sidtracker-patterns',
    start: 'empty',
    zoom: 1.25,
    setup: async ({ page }) => {
      await demoSong(page);
      // (the cursor on a command: the line at the foot has its slider)
      await page.locator('.trk-pch[data-ch="0"] em').first().click();
      await page.waitForTimeout(300);
    },
    area: page => page.locator('.trk-pat'),
    callouts: [
      { at: page => page.locator('.trk-gutter span').nth(5), place: 'right' },
      { at: page => page.locator('.trk-ph-name').nth(1), place: 'left' },
      { at: page => page.getByRole('button', { name: 'Solo Samples' }), place: 'bottom' },
      { at: page => page.locator('.trk-ph-pat').nth(2), place: 'left' },
      { at: page => page.locator('.trk-lane').nth(0), place: 'top', bare: true },
      { at: page => page.locator('.trk-pch[data-ch="2"] .trk-pr').nth(6), place: 'right' },
      { at: page => page.locator('.trk-rl'), place: 'top' },
    ],
  },
  {
    name: 'sidtracker-roll',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await page.getByRole('option', { name: /^Scene 3, / }).click({ position: { x: 14, y: 30 } });
      await bar(page).getByRole('button', { name: 'Piano roll', exact: true }).click();
      await page.getByRole('group', { name: 'Voices' }).getByRole('button', { name: /^Voice 3/ }).click();
      await page.waitForTimeout(300);
      // (one of its notes: it is marked, and the foot says what can be done with it)
      await page.locator('.trk-rn').nth(6).click();
      await page.waitForTimeout(600);
    },
    area: page => page.locator('.trk-roll'),
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-rt-tab.on'), place: 'top' },
      { at: page => page.getByRole('button', { name: 'Show the notes of Voice 2' }), place: 'top' },
      { at: page => page.locator('.trk-ro-tools'), place: 'left' },
      { at: page => page.locator('.trk-ro-gridb'), place: 'bottom' },
      { at: page => page.locator('.trk-ro-q'), place: 'bottom' },
      { at: page => page.locator('.trk-ro-zoom'), place: 'bottom' },
      { at: page => page.locator('.trk-rs > i'), place: 'right' },
      { at: page => page.locator('.trk-rv-ruler span').nth(1), place: 'right', bare: true },
      { at: page => page.locator('.trk-rv-keys i', { hasText: 'C4' }), place: 'left' },
      { at: page => page.locator('.trk-rn.on'), place: 'top' },
      { at: page => page.locator('.trk-rv-shades i').nth(9), place: 'top' },
      { at: page => page.locator('.trk-rf'), place: 'top' },
    ],
  },
  {
    name: 'sidtracker-scenes',
    start: 'empty',
    size: [1480, 1000],
    zoom: 1.5,
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 3, 4);
    },
    area: page => page.locator('.trk-ar'),
    callouts: [
      { at: page => page.locator('.trk-ar').getByRole('button', { name: 'New scene' }), place: 'left' },
      { at: page => page.locator('.trk-ar').getByRole('button', { name: 'Play from scene 4' }), place: 'left' },
      { at: page => page.locator('.trk-ar').getByRole('textbox', { name: 'Rows of scene 4' }), place: 'left' },
      { at: page => page.locator('.trk-ar-cell').nth(17), place: 'bottom' },
      { at: page => page.getByRole('button', { name: 'Where the song goes round to' }), place: 'top' },
    ],
  },
  {
    name: 'sidtracker-designer',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await page.locator('.trk-ins').getByText('Lead', { exact: true }).first().click();
      await page.waitForTimeout(700);
    },
    area: page => page.locator('.trk-designer'),
    callouts: [
      { at: page => page.locator('.trk-dname'), place: 'tr' },
      { at: page => page.locator('.trk-dhead .trk-try').first(), place: 'tr' },
      { at: page => page.locator('.trk-dhead').getByRole('button', { name: /Follow/ }), place: 'tr' },
      page => page.locator('.trk-panel.p-wave'),
      page => page.locator('.trk-panel.p-env'),
      page => page.locator('.trk-panel.p-steps'),
      page => page.locator('.trk-panel.p-pulse'),
      page => page.locator('.trk-panel.p-filter'),
      page => page.locator('.trk-panel.p-bend'),
      page => page.locator('.trk-panel.p-vib'),
    ],
  },
  {
    name: 'sidtracker-sounds',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await page.locator('.trk-ins').getByRole('button', { name: 'Add an instrument' }).click();
      const box = page.getByRole('dialog', { name: 'Ready-made sounds' });
      await box.getByRole('button', { name: /^Acid bass/ }).click();
      await page.waitForTimeout(700);
    },
    area: page => page.getByRole('dialog', { name: 'Ready-made sounds' }),
    callouts: [
      page => page.locator('.trk-pre-groups'),
      { at: page => page.getByRole('dialog', { name: 'Ready-made sounds' }).getByText('Play as I point'), place: 'left' },
      { at: page => page.getByRole('dialog', { name: 'Ready-made sounds' }).getByRole('button', { name: /^Acid bass/ }), place: 'tr' },
      { at: page => page.getByRole('dialog', { name: 'Ready-made sounds' }).getByRole('button', { name: 'Add', exact: true }), place: 'top' },
    ],
  },
  {
    name: 'sidtracker-samples',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await page.locator('.trk-ins').getByText('Hit', { exact: true }).first().click();
      await page.waitForTimeout(700);
    },
    area: page => page.locator('.trk-foot'),
    callouts: [
      { at: page => page.locator('.trk-smp-name'), place: 'tr' },
      { at: page => page.locator('.trk-smp-head').getByRole('button', { name: /^Hear it/ }), place: 'tr' },
      { at: page => page.getByRole('button', { name: 'Reverse', exact: true }), place: 'tr' },
      { at: page => page.getByRole('slider', { name: /^Start/ }), place: 'center' },
      { at: page => page.getByRole('slider', { name: 'Level', exact: true }), place: 'center' },
      { at: page => page.getByRole('slider', { name: 'Rate', exact: true }), place: 'left' },
      { at: page => page.locator('.trk-smp-mem'), place: 'left' },
    ],
  },
  {
    name: 'sidtracker-live',
    start: 'empty',
    size: [1480, 990],
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 3, 1);
      await liveSet(page);
      // (two bars to wait: it still counts down when the picture is taken)
      await live(page).getByRole('button', { name: '2 bars', exact: true }).click();
      await live(page).getByRole('button', { name: /^Voice 1, scene 5: / }).click();
      await page.waitForTimeout(300);
    },
    area: page => live(page),
    pad: 14,
    callouts: [
      { at: page => page.locator('.trk-lv-play'), place: 'top' },
      { at: page => page.locator('.trk-lv-clock'), place: 'top' },
      { at: page => page.locator('.trk-lv-tempo'), place: 'top' },
      { at: page => page.locator('.trk-lv-start'), place: 'top' },
      { at: page => live(page).getByRole('button', { name: 'Record the set' }), place: 'top' },
      { at: page => page.locator('.trk-ch').nth(1), place: 'tr' },
      { at: page => page.locator('.trk-sc').nth(2), place: 'left' },
      { at: page => live(page).getByRole('button', { name: /^Voice 2, scene 3: / }), place: 'tr' },
      { at: page => live(page).getByRole('button', { name: /^Voice 1, scene 5: / }), place: 'tr' },
      { at: page => page.locator('.trk-pf-filter'), place: 'left' },
      { at: page => page.locator('.trk-pf-hold'), place: 'left' },
      { at: page => page.locator('.trk-pf-pitch'), place: 'br' },
    ],
  },
  {
    name: 'sidtracker-export',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await bar(page).getByRole('button', { name: 'File', exact: true }).click();
      await menuItem(page, 'Export…').click();
      const box = page.getByRole('dialog', { name: 'Export the song' });
      await box.locator('.trk-facts').waitFor({ timeout: 30_000 });
      await until(async () => (await box.locator('.trk-facts').textContent() ?? '').includes('$'), 30_000);
      await page.waitForTimeout(500);
    },
    area: page => page.getByRole('dialog', { name: 'Export the song' }),
    callouts: [
      { at: page => page.locator('.trk-kinds'), place: 'center' },
      { at: page => page.locator('.trk-ex-at').getByRole('textbox'), place: 'top' },
      { at: page => page.locator('.trk-map'), place: 'right' },
      { at: page => page.locator('.trk-facts'), place: 'right' },
      { at: page => button(page, 'Play the file'), place: 'bottom' },
      { at: page => button(page, 'To the library'), place: 'bottom' },
      { at: page => button(page, 'Export .sid…'), place: 'bottom' },
    ],
  },
];
