/* The pictures of docs/manual/17-sidtracker.md (scripts/manual-shots.ts makes them, see its head). One entry a picture:
 * all of the demo song, in the work without a project. The app has no sound here (--mute-audio), and a song plays as it
 * does with one, so the lights and the curves are the song's own. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { newPattern, newSong, noteOf, rowOf, ROW_PARTS, songText, trkDemoSong, trkDrawSlides, trkFrequencies, trkWriteMove, type TrkMove, type TrkMoveKind, type TrkSong } from '@mimir/core';
import { button, stubDialogs, tab, until, type Ctx, type Shot } from '../manual-shots';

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

/** a song of our own, opened from its file */
async function openSong({ app, page, work }: Ctx, song: TrkSong): Promise<void> {
  const file = join(work, `${song.title}.mtrk`);
  writeFileSync(file, songText(song));
  await stubDialogs(app, { open: [file] });
  await tab(page, 'SidTracker').click();
  await page.getByRole('region', { name: 'Where to begin' }).waitFor({ timeout: 20_000 });
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: /^Open…/ }).click();
  await bar(page).getByRole('button', { name: new RegExp(`^Song info: ${song.title}`) }).waitFor({ timeout: 20_000 });
}
/** the demo song with movements in the pattern of voice 2 in its third scene, as if they had been recorded */
async function moved(ctx: Ctx): Promise<void> {
  const demo = trkDemoSong(), { pattern } = demo.scenes[2].cells[1]!, line = (...at: [row: number, v: number, r?: number][]) => at.map(([row, v, r]) => ({ t: row * ROW_PARTS, v, ...(r === undefined ? {} : { r }) }));
  const all: [TrkMoveKind, TrkMove][] = [
    ['bend', { points: line([10, 0], [12, 58], [13, 64], [14, 60], [16, 0]) }], ['bend', { points: line([42, 0], [45, -40], [47, -64], [48, 0]) }],
    ['vibrato', { points: line([26, 0], [30, 9], [35, 14], [38, 13], [40, 0]) }],
    ['filter', { mode: 1, voices: 7, points: line([0, 180, 12], [7, 460, 13], [16, 1350, 12], [22, 1120, 9], [32, 420, 6], [44, 1850, 3], [54, 1300, 5], [64, 180, 12]) }],
  ];
  await openSong(ctx, all.reduce<TrkSong>((s, [kind, m]) => trkWriteMove(s, pattern, kind, m.points[0].t, m.points[m.points.length - 1].t, m), demo));
}
/** a phrase of one voice with an effect of nearly every kind (the demo song has few) */
async function phrase(ctx: Ctx): Promise<void> {
  const demo = trkDemoSong(), lead = demo.instruments.findIndex(i => i.name === 'Lead') + 1, p = newPattern(32), hz = trkFrequencies('pal'), f = (note: string) => hz[noteOf(note)! - 1];
  const at: Record<number, string> = { 0: 'A-3 01 ...', 3: '--- .. 436', 8: 'C-4 01 ...', 16: 'G-4 01 320', 19: '--- .. 56B', 22: '--- .. 840', 24: 'E-4 01 ...', 25: '--- .. 948', 26: '--- .. A81', 28: '--- .. 721', 30: '--- .. E05' };
  for (const [row, text] of Object.entries(at)) p.rows[+row] = rowOf(text);
  const { rows } = trkDrawSlides(p.rows, [], f('C-4'), [{ from: 10, to: 13, f: f('F-4') }, { from: 13, to: 16, f: f('D-4') }]);
  await openSong(ctx, { ...newSong(), title: 'Phrase', instruments: [demo.instruments[lead - 1]], patterns: [{ ...p, name: 'lead', rows: [...rows] }], scenes: [{ name: 'Phrase', rows: 32, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }] });
}

/** a MIDI keyboard of our own in place of a real one, connected and heard: what is sent by it */
async function keyboard(page: Page): Promise<(...d: number[]) => Promise<void>> {
  await page.evaluate(() => {
    const dev = { id: 'in-1', name: 'MIDI keyboard', state: 'connected', onmidimessage: null };
    (window as unknown as { midi: unknown }).midi = dev;
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in-1', dev]]), outputs: new Map(), onstatechange: null, sysexEnabled: false }) as unknown as MIDIAccess;
  });
  await button(page, 'MIDI: off').click();
  return (...d) => page.evaluate(x => (window as unknown as { midi: { onmidimessage(e: { data: Uint8Array }): void } }).midi.onmidimessage({ data: Uint8Array.from(x) }), d);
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
    name: 'sidtracker-shortcuts',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await button(page, 'Shortcuts').click();
      await button(page, 'Keep the shortcuts open').click();
    },
    area: page => page.locator('.insp-col'),
    callouts: [
      { at: page => button(page, 'Fold in the shortcuts'), place: 'left' },
      { at: page => button(page, 'F1: from the start'), place: 'left' },
      { at: page => page.locator('.trk-keys li', { hasText: 'play notes' }).locator('.trk-keys-caps'), place: 'left' },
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
      { at: page => bar(page).getByRole('button', { name: 'Scene', exact: true }), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Pattern', exact: true }), place: 'bottom' },
      { at: page => page.locator('.trk-title'), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-play'), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Loop the scene' }), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Write notes' }), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Metronome' }), place: 'bottom' },
      { at: page => page.locator('.trk-place'), place: 'bottom' },
      { at: page => page.locator('.trk-tempo'), place: 'bottom' },
      { at: page => bar(page).getByRole('group', { name: 'View', exact: true }), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-step'), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'Follow the song' }), place: 'bottom' },
      { at: page => page.locator('.trk-undo'), place: 'bottom' },
      { at: page => page.locator('.trk-bar .trk-sidpop'), place: 'bottom' },
      { at: page => page.locator('.trk-vol'), place: 'bottom' },
      { at: page => bar(page).getByRole('button', { name: 'MCP', exact: true }), place: 'bottom' },
    ],
  },
  {
    // (the patterns of scene 6 are in no other: taken out of it no scene has them)
    name: 'sidtracker-pattern-menu',
    start: 'empty',
    zoom: 1.25,
    setup: async ({ page }) => {
      await demoSong(page);
      await page.locator('.trk-ar-scene[data-scene="5"]').click({ position: { x: 60, y: 14 } });
      await bar(page).getByRole('button', { name: 'Scene', exact: true }).click();
      await menuItem(page, 'Take all patterns out of it').click();
      await page.locator('.trk-ar-scene[data-scene="6"] .trk-ar-cell[data-ch="1"]').click();
      await bar(page).getByRole('button', { name: 'Pattern', exact: true }).click();
      await page.getByRole('menu').first().getByText('Voice 2 in scene 7').waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
    },
    area: page => [page.locator('.trk-menus'), page.getByRole('menu').first()],
    pad: 24,
    callouts: [
      { at: page => page.getByRole('menu').first().locator('.ctx-head').first(), place: 'right', bare: true },
      { at: page => page.getByRole('menuitem', { name: /^Make its own copy here/ }), place: 'right', bare: true },
      { at: page => page.getByRole('menuitem', { name: 'Take it out of this scene' }), place: 'right', bare: true },
      { at: page => page.getByRole('menuitem', { name: /^Delete the pattern \(/ }), place: 'right', bare: true },
      { at: page => page.getByRole('menuitem', { name: /^Delete the patterns no scene has/ }), place: 'right', bare: true },
      { at: page => page.getByRole('menuitem', { name: /^Delete all patterns/ }), place: 'right', bare: true },
    ],
  },
  {
    name: 'sidtracker-follow',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await playScene(page, 1, 1);
      await page.locator('.trk-ar-scene[data-scene="4"]').click({ position: { x: 60, y: 14 } });
      await page.locator('.trk-refollow').waitFor({ timeout: 5000 });
      await page.waitForTimeout(700);
    },
    area: page => [page.locator('.trk-ar'), page.locator('.trk-pat')],
    callouts: [
      { at: page => page.locator('.trk-ar-scene[data-scene="0"] .trk-ar-name').first(), place: 'right' },
      { at: page => page.locator('.trk-ar-scene[data-scene="4"] .trk-ar-name').first(), place: 'right' },
      { at: page => page.locator('.trk-refollow'), place: 'left' },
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
      { at: page => page.locator('.trk-rt-p'), place: 'top' },
      { at: page => page.locator('.trk-ro-tools'), place: 'left' },
      { at: page => page.locator('.trk-ro-gridb'), place: 'bottom' },
      { at: page => page.locator('.trk-ro-q'), place: 'bottom' },
      { at: page => page.locator('.trk-ro-fx'), place: 'bottom' },
      { at: page => page.locator('.trk-ro .trk-follow'), place: 'bottom' },
      { at: page => page.locator('.trk-ro-zoom'), place: 'bottom' },
      { at: page => page.locator('.trk-rs > i'), place: 'right' },
      { at: page => page.locator('.trk-rv-ruler span').nth(1), place: 'right', bare: true },
      { at: page => page.locator('.trk-rv-keys i', { hasText: 'C4' }), place: 'left' },
      { at: page => page.locator('.trk-rn.on'), place: 'top' },
      { at: page => page.locator('.trk-rv-shades i').nth(9), place: 'top' },
      { at: page => page.locator('.trk-fx-name'), place: 'left' },
      { at: page => page.locator('.trk-rf'), place: 'left' },
    ],
  },
  {
    name: 'sidtracker-effects',
    start: 'empty',
    setup: async ctx => {
      const { page } = ctx;
      await phrase(ctx);
      await bar(page).getByRole('button', { name: 'Piano roll', exact: true }).click();
      await page.waitForTimeout(400);
      // (its sign, not the line beside it that says how long it holds)
      const sign = (await page.locator('.trk-fxi[data-fx="19"] .back').boundingBox())!;
      await page.mouse.click(sign.x + sign.width / 2, sign.y + sign.height / 2);
      await page.getByRole('dialog', { name: 'Attack and decay' }).waitFor();
      await page.waitForTimeout(400);
    },
    area: page => page.locator('.trk-roll'),
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-ro-fx'), place: 'bottom' },
      { at: page => page.locator('.trk-fw path.wave'), place: 'top', bare: true },
      { at: page => page.locator('.trk-fw path:not(.u):not(.wave)').nth(0), place: 'left', bare: true },
      { at: page => page.locator('.trk-fk.end circle').nth(0), place: 'top' },
      { at: page => page.locator('.trk-fw path:not(.u):not(.wave)').nth(3), place: 'right', bare: true },
      { at: page => page.locator('.trk-fx-lane'), place: 'right' },
      { at: page => page.locator('.trk-fxb'), place: 'left' },
      { at: page => page.locator('.trk-rf'), place: 'left' },
    ],
  },
  {
    name: 'sidtracker-movements',
    start: 'empty',
    keepPointer: true,
    setup: async ctx => {
      const { page } = ctx;
      await moved(ctx);
      await page.getByRole('option', { name: /^Scene 3, / }).click({ position: { x: 14, y: 30 } });
      await bar(page).getByRole('button', { name: 'Piano roll', exact: true }).click();
      await page.getByRole('group', { name: 'Voices' }).getByRole('button', { name: /^Voice 2/ }).click();
      await page.waitForTimeout(400);
      // (in the filter's lane, in the third bar, where the lane over it is free for the value)
      const r = (await page.locator('.trk-mv[data-kind=filter]').boundingBox())!, view = (await page.locator('.trk-rv-scroll').boundingBox())!;
      await page.mouse.move(r.x + 0.69 * view.width, r.y + r.height / 2);
      await page.locator('.trk-mv-tip').waitFor();
      await page.waitForTimeout(300);
    },
    area: page => [page.locator('.trk-rv-keys i', { hasText: 'C4' }), page.locator('.trk-rf')],
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-mv[data-kind=bend] path:not([class])').nth(0), place: 'left', bare: true },
      { at: page => page.locator('.trk-mv[data-kind=vibrato] path:not([class])').nth(0), place: 'left', bare: true },
      { at: page => page.locator('.trk-mv-name.all'), place: 'left' },
      { at: page => page.locator('.trk-mv[data-kind=filter] path.second').nth(0), place: 'right', bare: true },
      { at: page => page.locator('.trk-mv-tip'), place: 'right' },
    ],
  },
  {
    name: 'sidtracker-range',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      await page.getByRole('option', { name: /^Scene 3, / }).click({ position: { x: 14, y: 30 } });
      await bar(page).getByRole('button', { name: 'Piano roll', exact: true }).click();
      await page.getByRole('group', { name: 'Voices' }).getByRole('button', { name: /^Voice 3/ }).click();
      await page.waitForTimeout(300);
      const number = page.locator('.trk-rv-ruler span');
      await number.nth(1).click({ position: { x: 7, y: 8 } });
      await number.nth(3).click({ position: { x: 7, y: 8 }, button: 'right' });
      await page.locator('.trk-rf').hover();
      await page.waitForTimeout(400);
    },
    area: page => [page.locator('.trk-rs'), page.locator('.trk-rv-ruler'), page.locator('.trk-rv-keys i', { hasText: 'C4' })],
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-rv-ruler > em'), place: 'left', bare: true },
      { at: page => page.locator('.trk-rv-ruler span').nth(3), place: 'right', bare: true },
      { at: page => page.getByRole('button', { name: 'Play all of the scene again' }), place: 'left' },
      { at: page => page.locator('.trk-rs > u'), place: 'right' },
      { at: page => page.locator('.trk-rn').nth(1), place: 'top' },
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
    name: 'sidtracker-marked',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      const row = (n: string) => page.getByRole('listbox', { name: 'Instruments' }).getByRole('option', { name: new RegExp(`^${n} `) });
      await row('01').click();
      for (const n of ['04', '05', '08']) await row(n).click({ modifiers: ['Control'] });
      await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 20_000 }).catch(() => undefined);
      await row('01').scrollIntoViewIfNeeded();
      await page.mouse.move(700, 20);
      await page.waitForTimeout(700);
    },
    area: page => page.locator('.trk-ins'),
    pad: 28,
    callouts: [
      { at: page => page.locator('.trk-ins-row.marked').nth(1), place: 'left' },
      { at: page => page.locator('.trk-ins-marked [role=status]'), place: 'bottom' },
      { at: page => page.locator('.trk-ins-marked').getByRole('button', { name: 'Add to library' }), place: 'top' },
      { at: page => page.locator('.trk-ins-marked').getByRole('button', { name: 'Unmark the instruments' }), place: 'right' },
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
    name: 'sidtracker-midi',
    start: 'empty',
    setup: async ({ page }) => {
      await demoSong(page);
      const send = await keyboard(page), box = page.getByRole('dialog', { name: 'MIDI controls' }), does = (name: string) => box.getByRole('combobox', { name: `What it does: ${name}`, exact: true });
      await button(page, 'Controls…').click();
      await does('Aftertouch').selectOption({ label: 'Vibrato' });
      await send(0xb0, 74, 1);
      await does('CC 74').selectOption({ label: 'Pulse width' });
      await send(0xb0, 71, 1);
      await does('CC 71').selectOption({ label: 'Attack' });
      // (the wheel a bit up, the first knob past its middle, the other near its foot)
      await send(0xb0, 74, 96);
      await send(0xb0, 71, 34);
      await send(0xe0, 0, 100);
      await page.waitForTimeout(1200);
    },
    area: page => page.getByRole('dialog', { name: 'MIDI controls' }),
    callouts: [
      { at: page => page.getByRole('group', { name: 'What is set' }), place: 'right' },
      { at: page => page.locator('.trk-turn[data-on="w|pitch"] .trk-turn-n'), place: 'left' },
      { at: page => page.getByRole('combobox', { name: 'What it does: Modulation wheel', exact: true }), place: 'right' },
      { at: page => page.getByRole('slider', { name: 'CC 74, all the way down', exact: true }), place: 'bottom' },
      { at: page => page.locator('.trk-turn[data-on*="|71|"] .trk-ends .now'), place: 'bottom' },
      { at: page => page.getByRole('group', { name: 'The voices that are turned' }), place: 'right' },
      { at: page => page.getByRole('dialog', { name: 'MIDI controls' }).getByRole('button', { name: 'Reset' }), place: 'right' },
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
