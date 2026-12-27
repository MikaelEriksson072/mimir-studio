/* What the wheels and knobs of a MIDI keyboard do is written in SidTracker's song as it is played and recorded (spec 10.10),
 * with a keyboard of our own in place of a real one: it is seen in lanes under the notes of the piano roll, heard again as
 * it was, changed and taken away with the mouse, and there when the song is opened again. The user: "nu fungerar
 * kontrollerna från midi i sidtracker, finns det möjlighet att när man spelar in att dessa kontrollers också sparas med
 * låten." */
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { stubDialogs, waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const view = (page: Page, name: 'Edit' | 'Piano roll' | 'Live') => bar(page).getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true }).click();
const lane = (page: Page, of: string) => page.getByRole('group', { name: new RegExp(`^Movements of the ${of}: `) });
const undo = (page: Page) => bar(page).getByRole('button', { name: /^Undo/ });

interface Now { mode: string; row: number; regs: number[] }
interface Ours { heard: Now[]; midi?: { onmidimessage: ((e: { data: Uint8Array }) => void) | null } }
/** the tracker with a MIDI keyboard of our own, and all that is told of what plays */
async function openTracker(page: Page): Promise<(...d: number[]) => Promise<void>> {
  await waitForListing(page);
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage, known = new WeakSet<Worker>(), ours = window as unknown as Ours;
    ours.heard = [];
    Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
      if (!known.has(this)) { known.add(this); this.addEventListener('message', e => { const n = (e.data as { now?: { mode: string; row: number; regs: Uint8Array[] } })?.now; if (n?.regs[0]) ours.heard.push({ mode: n.mode, row: n.row, regs: [...n.regs[0]] }); }); }
      return (post as (...x: unknown[]) => void).apply(this, a);
    } as Worker['postMessage'];
    const dev = { id: 'in-1', name: 'KeyLab 49', state: 'connected', onmidimessage: null };
    ours.midi = dev;
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in-1', dev]]), outputs: new Map(), onstatechange: null, sysexEnabled: false }) as unknown as MIDIAccess;
  });
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await expect(bar(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'MIDI: off' }).click();
  return (...d) => page.evaluate(x => (window as unknown as Ours).midi!.onmidimessage!({ data: Uint8Array.from(x) }), d);
}
/** what was told of what plays, from now on */
const heard = async (page: Page, ms: number): Promise<Now[]> => { await page.evaluate(() => { (window as unknown as Ours).heard.length = 0; }); await page.waitForTimeout(ms); return page.evaluate(() => (window as unknown as Ours).heard); };
const freq = (n: Now): number => n.regs[0] | (n.regs[1] << 8), cutoff = (n: Now): number => (n.regs[0x16] << 3) | (n.regs[0x15] & 7), route = (n: Now): number => n.regs[0x17] & 7;
/** semitones the pitch goes through */
const wide = (all: readonly Now[]): number => { const f = all.map(freq).filter(x => x > 0); return 12 * Math.log2(Math.max(...f) / Math.min(...f)); };
/** a wheel turned from one value to another, in steps the screen can follow */
async function turn(send: (...d: number[]) => Promise<void>, page: Page, of: (v: number) => number[], from: number, to: number, steps = 12): Promise<void> {
  for (let i = 0; i <= steps; i++) { await send(...of(Math.round(from + (to - from) * i / steps))); await page.waitForTimeout(25); }
}
const PITCH = (v: number) => [0xe0, 0, v], MOD = (v: number) => [0xb0, 1, v];

/** the movements of the pattern in hand, as they are drawn: px from the scene's beginning, and from the lane's top */
const drawn = (page: Page, of: string) => lane(page, of).locator('g').first().locator('path:not([class])').evaluateAll(all => all.map(x => (x.getAttribute('d') ?? '').slice(1).split('L').map(p => p.split(' ').map(Number))));
const shot = (page: Page, name: string) => (process.env.SHOT_DIR ? page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` }) : Promise.resolve());
const plays = (page: Page) => expect(bar(page).getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
const still = (page: Page) => expect(bar(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
/** Space, and the music has begun or is over */
const starts = async (page: Page): Promise<void> => { await page.keyboard.press('Space'); await plays(page); };
const stops = async (page: Page): Promise<void> => { await page.keyboard.press('Space'); await still(page); };

test('what the wheels do as a scene is recorded is written in the song: seen in the piano roll, heard again, drawn over, taken away, and there the next time', async ({ app, page, workDir }) => {
  const send = await openTracker(page), file = join(workDir, 'turned.mtrk');

  await test.step('recorded: a note, the pitch wheel up and back, and the filter opened and closed with the modulation wheel', async () => {
    await view(page, 'Piano roll');
    await starts(page);
    await page.waitForTimeout(300);
    await send(0x90, 48, 100);
    await page.waitForTimeout(300);
    await turn(send, page, PITCH, 64, 127);
    await turn(send, page, PITCH, 127, 64);
    await turn(send, page, MOD, 10, 110);
    // (seen as it is written)
    await expect(lane(page, 'pitch')).toBeVisible();
    await expect(lane(page, 'filter')).toBeVisible();
    await shot(page, 'moves-1');
    await turn(send, page, MOD, 110, 0);
    await send(0x80, 48, 0);
    await stops(page);
    const [pitch, ...more] = await drawn(page, 'pitch');
    // (two semitones: all the way up in a lane that has room for them; and it begins and is over in the middle)
    expect(more).toEqual([]);
    expect(Math.min(...pitch.map(p => p[1]))).toBeLessThan(4);
    expect(pitch[0][1]).toBeGreaterThan(12);
    expect(pitch[pitch.length - 1][1]).toBe(16);
  });

  await test.step('heard again as it was, with the wheels at rest', async () => {
    await starts(page);
    const all = await heard(page, 4000), swept = all.filter(route).map(cutoff);
    await stops(page);
    expect(wide(all.filter(n => n.regs[4] & 1))).toBeGreaterThan(1.8);
    expect(Math.min(...swept)).toBeLessThan(400);
    expect(Math.max(...swept)).toBeGreaterThan(1500);
    // (it is over where the hand let go of it)
    expect(route(all[all.length - 1])).toBe(0);
  });

  await test.step('pointed at it says its value, and a line is drawn over it with the mouse, one step to undo', async () => {
    const [was] = await drawn(page, 'filter'), box = (await lane(page, 'filter').boundingBox())!, mid = (was[0][0] + was[was.length - 1][0]) / 2;
    await page.mouse.move(box.x + mid, box.y + 16);
    await expect(page.locator('.trk-mv-tip')).toHaveText(/^[\d.]+ kHz, resonance \d+$/);
    await expect(page.locator('.trk-rf-hint')).toHaveText('Drag: draw the filter. Right button: take a movement away, or drag it over a part of one');
    await page.mouse.down();
    await page.mouse.move(box.x + mid + 60, box.y + box.height - 4, { steps: 8 });
    await shot(page, 'moves-2');
    await page.mouse.up();
    const now = await drawn(page, 'filter');
    expect(now).not.toEqual([was]);
    await page.keyboard.press('Control+z');
    expect(await drawn(page, 'filter')).toEqual([was]);
    // (Escape puts it back as it is drawn)
    await page.mouse.move(box.x + mid, box.y + 16);
    await page.mouse.down();
    await page.mouse.move(box.x + mid + 60, box.y + box.height - 4, { steps: 8 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await drawn(page, 'filter')).toEqual([was]);
  });

  await test.step('the right button takes a movement away, and so does the menu of its name', async () => {
    const [was] = await drawn(page, 'pitch'), box = (await lane(page, 'pitch').boundingBox())!, mid = (was[0][0] + was[was.length - 1][0]) / 2;
    await page.mouse.click(box.x + mid, box.y + 16, { button: 'right' });
    await expect(lane(page, 'pitch')).toBeHidden();
    await expect(lane(page, 'filter')).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(lane(page, 'pitch')).toBeVisible();
    await page.getByRole('button', { name: 'Filter movements', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Take away all movements' }).click();
    await expect(lane(page, 'pitch')).toBeHidden();
    await expect(lane(page, 'filter')).toBeHidden();
    await page.keyboard.press('Control+z');
    await expect(lane(page, 'filter')).toBeVisible();
  });

  await test.step('it is told of in Edit and in Live, from where it is found', async () => {
    await view(page, 'Edit');
    const head = page.locator('.trk-ph-pat').first();
    await expect(head).toHaveAttribute('title', /with movements of the wheels and knobs: pitch, filter/);
    await expect(head.locator('.trk-ph-moves')).toBeVisible();
    await shot(page, 'moves-3');
    await view(page, 'Live');
    const pad = page.locator('[data-pad="0:0"]');
    await expect(pad).toHaveAttribute('title', /with movements of the wheels and knobs \(pitch, filter\)/);
    await shot(page, 'moves-4');
    await pad.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Movements: pitch, filter' }).hover();
    await page.getByRole('menuitem', { name: 'See them in the piano roll' }).click();
    await expect(lane(page, 'pitch')).toBeVisible();
  });

  await test.step('saved, and opened again as it was', async () => {
    const was = [await drawn(page, 'pitch'), await drawn(page, 'filter')];
    await stubDialogs(app, { save: file, open: [file] });
    await page.keyboard.press('Control+s');
    await expect.poll(() => existsSync(file)).toBe(true);
    const { patterns } = JSON.parse(readFileSync(file, 'utf8')) as { patterns: { moves?: Record<string, string[]> }[] };
    expect(Object.keys(patterns[0].moves!)).toEqual(['bend', 'filter']);
    await page.reload();
    await expect(bar(page)).toBeVisible({ timeout: 30_000 });
    await expect(lane(page, 'pitch')).toBeVisible();
    expect([await drawn(page, 'pitch'), await drawn(page, 'filter')]).toEqual(was);
  });
});

test('a knob that is left turned is written to the end of the pattern, and lets go as the song comes round to it again', async ({ page }) => {
  const send = await openTracker(page), left = bar(page).getByRole('button', { name: 'Pulse width', exact: true }), KNOB = (v: number) => [0xb0, 71, v];
  await page.getByRole('button', { name: 'Controls…', exact: true }).click();
  const controls = page.getByRole('dialog', { name: 'MIDI controls' });
  await send(...KNOB(64));
  await controls.getByRole('combobox', { name: 'What it does: CC 71', exact: true }).selectOption({ label: 'Pulse width' });
  await controls.getByRole('button', { name: 'The voices the keys play' }).click();
  await controls.getByRole('button', { name: 'Done' }).click();
  await view(page, 'Piano roll');
  await starts(page);
  await page.waitForTimeout(300);
  await send(0x90, 48, 100);
  await turn(send, page, KNOB, 64, 127);
  await expect(left).toBeVisible();
  await expect(lane(page, 'pulse width')).toBeVisible();
  await send(0x80, 48, 0);
  // (the scene is over seven seconds after it began)
  await expect(left).toBeHidden({ timeout: 14_000 });
  await stops(page);
  const [line, ...more] = await drawn(page, 'pulse width'), wide = await lane(page, 'pulse width').evaluate(e => e.clientWidth);
  expect(more).toEqual([]);
  expect(line[line.length - 1][0]).toBeCloseTo(wide, 0);
  await shot(page, 'moves-5');
  await undo(page).click();
  await expect(lane(page, 'pulse width')).toBeHidden();
});

test('undone as the song plays it is over: the wheel is let go of, nothing is written again until it is turned, and the notes have steps of their own', async ({ page }) => {
  const send = await openTracker(page), next = (what: string) => expect(undo(page)).toHaveAttribute('title', new RegExp(what));
  await view(page, 'Piano roll');
  await starts(page);
  await page.waitForTimeout(300);
  await turn(send, page, MOD, 10, 110);
  await expect(lane(page, 'filter')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(lane(page, 'filter')).toBeHidden();
  // (the wheel stands where it was left, and the song is heard as it is)
  expect((await heard(page, 1500)).slice(-20).some(route)).toBe(false);
  await expect(lane(page, 'filter')).toBeHidden();
  await expect(undo(page)).toBeDisabled();
  await turn(send, page, MOD, 110, 60);
  await expect(lane(page, 'filter')).toBeVisible();
  await page.waitForTimeout(1200);
  await send(0x90, 48, 100);
  await page.waitForTimeout(300);
  await send(0x80, 48, 0);
  await next('Notes played');
  // (the wheel goes on being written in the step before it)
  await turn(send, page, MOD, 60, 90);
  await next('Notes played');
  await page.keyboard.press('Control+z');
  await next('Wheels and knobs turned');
  await expect(lane(page, 'filter')).toBeVisible();
  await stops(page);
  await page.keyboard.press('Control+z');
  await expect(lane(page, 'filter')).toBeHidden();
  await expect(undo(page)).toBeDisabled();
});

test('live, what is turned goes into the clips that play when Write is on, and into the scene a recorded set becomes', async ({ page }) => {
  const send = await openTracker(page), live = page.getByRole('region', { name: 'Live', exact: true }), moved = /with movements of the wheels and knobs \(filter\)/;
  await bar(page).getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open the demo song' }).click();
  await view(page, 'Live');
  const pad = live.getByRole('button', { name: /^Voice 1, scene 1: / });

  await test.step('only heard at first, and written with Write on', async () => {
    await pad.click();
    await expect(pad).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
    await turn(send, page, MOD, 10, 110, 8);
    await turn(send, page, MOD, 110, 0, 4);
    await expect(pad).not.toHaveAttribute('title', moved);
    await page.keyboard.press('F6');
    await turn(send, page, MOD, 10, 110, 8);
    await turn(send, page, MOD, 110, 0, 4);
    await expect(pad).toHaveAttribute('title', moved);
    await page.keyboard.press('F6');
    await live.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(pad).toHaveAccessibleName(/stopped$/);
    await undo(page).click();
    await expect(pad).not.toHaveAttribute('title', moved);
  });

  await test.step('in a set it is a part of what was played', async () => {
    const set = live.getByRole('group', { name: 'The set you recorded' });
    await page.keyboard.press('F4');
    await page.keyboard.press('Space');
    await expect(pad).toHaveAccessibleName(/playing$/, { timeout: 15_000 });
    await turn(send, page, MOD, 10, 110, 20);
    await turn(send, page, MOD, 110, 0, 20);
    await expect(live.getByRole('timer', { name: 'Bar and beat' })).toContainText('2.', { timeout: 30_000 });
    await page.keyboard.press('F4');
    await expect(set.getByRole('status')).toContainText(/^\d bars?, 0:\d\d of sound/, { timeout: 15_000 });
    await shot(page, 'moves-6');
    await set.getByRole('button', { name: 'Add it to the song as scenes' }).click();
    // (the filter is written with the voice the keys play: the second one, as the demo song is opened)
    await expect(live.getByRole('button', { name: /^Voice 2, scene 11: / })).toHaveAttribute('title', moved);
    for (const v of [1, 2]) await expect(live.getByRole('button', { name: new RegExp(`^Voice ${v}, scene 1: `) })).not.toHaveAttribute('title', moved);
    await live.getByRole('button', { name: 'Stop', exact: true }).click();
  });
});

test('with Write notes off what is turned is only heard', async ({ page }) => {
  const send = await openTracker(page);
  await view(page, 'Piano roll');
  await bar(page).getByRole('button', { name: 'Write notes' }).click();
  await starts(page);
  await turn(send, page, MOD, 10, 110);
  expect((await heard(page, 300)).some(n => route(n) === 7)).toBe(true);
  await stops(page);
  await expect(undo(page)).toBeDisabled();
});
