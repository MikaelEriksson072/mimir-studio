/* What the wheels, knobs and pads of a MIDI keyboard do in SidTracker (spec 10.10), with a keyboard of our own in place of a
 * real one, and the two wheels beside the piano, which are drawn with the mouse. What is heard is read off the SID's
 * registers as the player tells them. The user: "Skulle vilja ha möjlighet att koppla in pitch hjulet och även koppla till
 * andra funktioner (filter osv). Jag har ingen keyboard kopplad på denna dator." */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { waitForListing } from './helpers';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'The song' });
const wheel = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });
const controls = (page: Page) => page.getByRole('dialog', { name: 'MIDI controls' });
const does = (page: Page, name: string) => controls(page).getByRole('combobox', { name: `What it does: ${name}`, exact: true });
const end = (page: Page, name: string, where: 'down' | 'up') => controls(page).getByRole('slider', { name: `${name}, all the way ${where}`, exact: true });

interface Ours { sid?: number[]; midi?: { onmidimessage: ((e: { data: Uint8Array }) => void) | null } }
/** the tracker, with the SID's registers as they were told last */
async function openTracker(page: Page): Promise<() => Promise<{ freq: number; width: number; cutoff: number; route: number }>> {
  await waitForListing(page);
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage, known = new WeakSet<Worker>();
    Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
      if (!known.has(this)) { known.add(this); this.addEventListener('message', e => { const r = (e.data as { now?: { regs: Uint8Array[] } })?.now?.regs[0]; if (r) (window as unknown as Ours).sid = [...r]; }); }
      return (post as (...x: unknown[]) => void).apply(this, a);
    } as Worker['postMessage'];
  });
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  await expect(bar(page)).toBeVisible({ timeout: 30_000 });
  return async () => {
    const r = await page.evaluate(() => (window as unknown as Ours).sid ?? []);
    return { freq: r[0] | (r[1] << 8), width: r[2] | (r[3] << 8), cutoff: (r[0x16] << 3) | (r[0x15] & 7), route: r[0x17] & 7 };
  };
}
/** a MIDI keyboard of our own: what it sends is heard as a real one's is */
async function plugIn(page: Page, name: string): Promise<(...d: number[]) => Promise<void>> {
  await page.evaluate(name => {
    const dev = { id: 'in-1', name, state: 'connected', onmidimessage: null };
    (window as unknown as Ours).midi = dev;
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in-1', dev]]), outputs: new Map(), onstatechange: null, sysexEnabled: false }) as unknown as MIDIAccess;
  }, name);
  return (...d) => page.evaluate(x => (window as unknown as Ours).midi!.onmidimessage!({ data: Uint8Array.from(x) }), d);
}
/** taken hold of and drawn so many pixels up, and held there */
async function draw(page: Page, what: Locator, up: number): Promise<void> {
  const b = (await what.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - up, { steps: 6 });
}
/** semitones between two frequencies */
const apart = (f: number, of: number) => 12 * Math.log2(f / of);

test('the wheels beside the piano bend and sweep what the keys play, and what they do can be changed, without a MIDI device', async ({ page }) => {
  const sid = await openTracker(page), pitch = wheel(page, 'Pitch wheel'), mod = wheel(page, 'Modulation wheel');
  await page.keyboard.down('q');
  await expect.poll(async () => (await sid()).freq).toBeGreaterThan(1000);
  await page.waitForTimeout(300);
  const f = (await sid()).freq;

  await test.step('the pitch wheel is two semitones up at the most, and in its middle again as it is let go', async () => {
    await expect(pitch).toHaveAttribute('aria-valuetext', '0 semitones');
    await draw(page, pitch, 120);
    await expect(pitch).toHaveAttribute('aria-valuetext', '+2 semitones');
    await expect.poll(async () => apart((await sid()).freq, f)).toBeCloseTo(2, 1);
    await page.mouse.up();
    await expect(pitch).toHaveAttribute('aria-valuetext', '0 semitones');
    await expect.poll(async () => (await sid()).freq).toBe(f);
  });

  await test.step('the modulation wheel sweeps the filter, stays where it is put, and all the way back lets it go', async () => {
    await draw(page, mod, 30);
    await page.mouse.up();
    await expect(mod).not.toHaveAttribute('aria-valuenow', '0');
    await expect.poll(async () => (await sid()).route).toBe(7);
    await expect(bar(page).getByRole('button', { name: /^Filter held/ })).toBeVisible();
    await draw(page, mod, -200);
    await page.mouse.up();
    await expect(mod).toHaveAttribute('aria-valuenow', '0');
    await expect.poll(async () => (await sid()).route).toBe(0);
  });

  await test.step('set to the filter, the pitch wheel closes it from where it is and leaves the pitch', async () => {
    await pitch.click({ button: 'right' });
    await expect(controls(page)).toContainText('MIDI is off');
    await does(page, 'Pitch wheel').selectOption({ label: 'Filter cutoff' });
    await expect(end(page, 'Pitch wheel', 'down')).toHaveAttribute('aria-valuetext', '−100 %');
    await controls(page).getByRole('button', { name: 'Done' }).click();
    await expect(controls(page)).toBeHidden();
    await draw(page, pitch, -20);
    await expect.poll(async () => { const s = await sid(); return s.route === 7 && s.cutoff > 200 && s.cutoff < 1800; }).toBe(true);
    expect((await sid()).freq).toBe(f);
    await page.mouse.up();
    await expect.poll(async () => (await sid()).route).toBe(0);
  });
  await page.keyboard.up('q');

  await test.step('a note that is kept going with Hold in the designer is bent too, by the mouse alone', async () => {
    await pitch.click({ button: 'right' });
    await controls(page).getByRole('button', { name: 'Reset' }).click();
    await page.keyboard.press('Escape');
    await expect(controls(page)).toBeHidden();
    await page.getByRole('button', { name: 'Hold', exact: true }).click();
    await expect.poll(async () => (await sid()).freq).toBeGreaterThan(1000);
    await page.waitForTimeout(300);
    const held = (await sid()).freq;
    await draw(page, pitch, -120);
    await expect.poll(async () => apart((await sid()).freq, held)).toBeCloseTo(-2, 1);
    await page.mouse.up();
    await expect.poll(async () => (await sid()).freq).toBe(held);
    await page.getByRole('button', { name: 'Hold', exact: true }).click();
  });
});

test('a MIDI keyboard\'s wheels and knobs do what they are set to, its pads what they are taught, also after a restart', async ({ page }) => {
  const sid = await openTracker(page), send = await plugIn(page, 'KeyLab 49'), up = async (n: string, what: 'down' | 'up', key: string, times: number) => { await end(page, n, what).focus(); for (let i = 0; i < times; i++) await page.keyboard.press(key); };
  await page.getByRole('button', { name: 'MIDI: off' }).click();
  await page.getByRole('button', { name: 'Controls…', exact: true }).click();
  await expect(controls(page)).toContainText('Turn a knob or move a slider');

  await test.step('the pitch wheel is given an octave each way, heard at once, and nothing is written', async () => {
    await up('Pitch wheel', 'up', 'ArrowRight', 10);
    await up('Pitch wheel', 'down', 'ArrowLeft', 10);
    await expect(end(page, 'Pitch wheel', 'up')).toHaveAttribute('aria-valuetext', '+12 semitones');
    // (a double-click on an end puts it back, and that one alone)
    await up('Pitch wheel', 'down', 'ArrowLeft', 3);
    await end(page, 'Pitch wheel', 'down').dblclick();
    await expect(end(page, 'Pitch wheel', 'down')).toHaveAttribute('aria-valuetext', '−2 semitones');
    await expect(end(page, 'Pitch wheel', 'up')).toHaveAttribute('aria-valuetext', '+12 semitones');
    await up('Pitch wheel', 'down', 'ArrowLeft', 10);
    await send(0x90, 60, 100);
    await expect.poll(async () => (await sid()).freq).toBeGreaterThan(1000);
    await page.waitForTimeout(300);
    const f = (await sid()).freq;
    await send(0xe0, 127, 127);
    await expect.poll(async () => apart((await sid()).freq, f)).toBeCloseTo(12, 1);
    await send(0xe0, 0, 0);
    await expect.poll(async () => apart((await sid()).freq, f)).toBeCloseTo(-12, 1);
    await send(0xe0, 0, 64);
    await send(0x80, 60, 0);
    await expect(bar(page).getByRole('button', { name: /^Undo/ })).toBeDisabled();
  });

  await test.step('a knob comes in the list as it is turned, and is given the attack and then the pulse width', async () => {
    await expect(does(page, 'CC 74')).toBeHidden();
    await send(0xb0, 74, 30);
    await does(page, 'CC 74').selectOption({ label: 'Attack' });
    await expect(end(page, 'CC 74', 'up')).toHaveAttribute('aria-valuetext', '8 s');
    await send(0xb0, 71, 1);
    await does(page, 'CC 71').selectOption({ label: 'Pulse width' });
    await controls(page).getByRole('button', { name: 'Done' }).click();
    for (const v of [40, 80, 127]) await send(0xb0, 74, v);
    await expect(page.getByRole('group', { name: 'Instrument' }).or(page.locator('.trk-foot'))).toContainText('8 s');
    // (all of the turning is one step)
    await page.keyboard.press('Control+z');
    await expect(page.locator('.trk-foot')).not.toContainText('8 s');
    await expect(bar(page).getByRole('button', { name: /^Undo/ })).toBeDisabled();
  });

  await test.step('a knob that is left turned is said in the bar, and pressed there the song has its own again', async () => {
    await send(0xb0, 71, 127);
    const left = bar(page).getByRole('button', { name: 'Pulse width', exact: true });
    await expect(left).toBeVisible();
    await send(0x90, 60, 100);
    // (the instrument has it at the half, and the knob gives 40 % more)
    await expect.poll(async () => (await sid()).width).toBe(0x800 + 1638);
    await left.click();
    await expect(left).toBeHidden();
    await expect.poll(async () => (await sid()).width).toBe(0x800);
    await send(0x80, 60, 0);
  });

  await test.step('a pad is taught to mute, and does that alone', async () => {
    await page.getByRole('button', { name: 'Controls…', exact: true }).click();
    await controls(page).getByRole('button', { name: 'Pads and keys' }).click();
    await controls(page).getByRole('button', { name: /^Mute voice 2: nothing does it/ }).click();
    await send(0x99, 36, 100);
    await send(0x89, 36, 0);
    await expect(controls(page).getByRole('button', { name: /^Mute voice 2: C-2/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(controls(page)).toBeHidden();
    await send(0x99, 36, 100);
    await send(0x89, 36, 0);
    await expect(page.getByRole('button', { name: /^Mute voice 2/i }).first()).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('it is all there the next time, and Reset leaves the pads', async () => {
    // (the tab that was shown is shown again)
    await page.reload();
    await expect(bar(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Controls…', exact: true }).click();
    await controls(page).getByRole('button', { name: 'Wheels and knobs' }).click();
    await expect(end(page, 'Pitch wheel', 'up')).toHaveAttribute('aria-valuetext', '+12 semitones');
    await expect(does(page, 'CC 74')).toHaveValue('attack');
    await expect(does(page, 'CC 71')).toHaveValue('pulse');
    await controls(page).getByRole('button', { name: 'Reset' }).click();
    await expect(end(page, 'Pitch wheel', 'up')).toHaveAttribute('aria-valuetext', '+2 semitones');
    await controls(page).getByRole('button', { name: 'Pads and keys' }).click();
    await expect(controls(page).getByRole('button', { name: /^Mute voice 2: C-2/ })).toBeVisible();
  });
});
