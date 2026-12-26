/* A picture of the library in its real size (spec 10.6, Verklig storlek). The user: "När man klickar på en bild i
 * library, så öppnas en förhandsvisning av bilden. Jag vill att om man klickar på den ska man se bilden i sin verkliga
 * storlek på en c64. Jag vill också ha en emulering av IFLI flimmer om det är en interlace fli." */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator } from '@playwright/test';
import { C64_RGB, CONV_DEFAULTS, convertPicture, convFile, convFrames, convRgba, picture, writePicture } from '@mimir/core';
import { expect, test } from './fixtures';
import { waitForListing } from './helpers';

/** a picture's pixels summed up, to tell one from another */
const sum = (d: ArrayLike<number>) => { let h = 0; for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0; return h; };
/** what the canvas has now */
const seen = (cv: Locator) => cv.evaluate((el: HTMLCanvasElement) => { const d = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data; let h = 0; for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0; return h; });
/** what it has at each of `n` refreshes */
const seenInTurn = (cv: Locator, n: number) => cv.evaluate((el: HTMLCanvasElement, count) => new Promise<number[]>((done) => {
  const out: number[] = [], ctx = el.getContext('2d', { willReadFrequently: true })!;
  const step = () => {
    const d = ctx.getImageData(100, 40, 120, 60).data;
    let h = 0; for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0;
    out.push(h);
    if (out.length < count) requestAnimationFrame(step); else done(out);
  };
  requestAnimationFrame(step);
}), n);

test('a click on a picture of the library shows it in its real size, as a C64 shows it; an interlaced one flickers', async ({ page, userData }) => {
  const folder = join(userData, 'library', 'Bitmaps');
  mkdirSync(folder, { recursive: true });
  const koala = picture({ mc: true, bitmap: Uint8Array.from({ length: 8000 }, (_, i) => i * 7), screen: Uint8Array.from({ length: 1000 }, (_, i) => i), color: Uint8Array.from({ length: 1000 }, (_, i) => i & 15), bg: 6 });
  writeFileSync(join(folder, 'title.kla'), writePicture('koala', koala));
  const data = new Uint8ClampedArray(320 * 200 * 4);
  for (let i = 0; i < 320 * 200; i++) data.set([(i % 320) * 0.8, Math.floor(i / 320) * 1.2, 90, 255], i * 4);
  const ifli = convertPicture({ width: 320, height: 200, data }, { ...CONV_DEFAULTS, format: 'gun' }).picture;
  writeFileSync(join(folder, 'sunset.gun'), convFile(ifli, 'gun'));

  await waitForListing(page);
  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  const card = (name: string) => page.locator('.lib-card', { hasText: name }), show = page.locator('.lib-show');
  const real = (name: string) => page.getByRole('dialog', { name: `${name} as a C64 shows it` });
  const shot = async (name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  /** the canvas's width in the display's pixels, and its height */
  const size = async (cv: Locator) => { const b = (await cv.boundingBox())!; return [Math.round(b.width * dpr), Math.round(b.height * dpr)]; };

  await test.step('the preview clicked: the picture alone, a C64 pixel a whole number of the display\'s; larger ones beside it', async () => {
    await card('title').click();
    await shot('library-picture-1-pane');
    await show.getByRole('img', { name: /^title: / }).click();
    const cv = real('title').getByRole('img');
    await expect(cv).toBeVisible();
    const one = Math.max(1, Math.round(dpr));
    expect(await size(cv)).toEqual([320 * one, 200 * one]);
    const inPane = await seen(show.locator('canvas.lib-big-bitmap'));
    expect(await seen(cv)).toBe(inPane);
    await expect(real('title').getByRole('checkbox')).toHaveCount(0);
    await shot('library-picture-2-real');
    await real('title').getByRole('button', { name: '2×' }).click();
    expect(await size(cv)).toEqual([320 * Math.round(2 * dpr), 200 * Math.round(2 * dpr)]);
    await real('title').getByRole('button', { name: 'Fill' }).click();
    const [w, h] = await size(cv);
    expect([w % 320, h % 200, w / 320 === h / 200, w > 320 * Math.round(2 * dpr)]).toEqual([0, 0, true, true]);
  });

  await test.step('Esc puts it away and nothing else, as a click on it does; it opens in its real size again', async () => {
    await page.keyboard.press('Escape');
    await expect(real('title')).toBeHidden();
    await expect(show).toBeVisible();
    await expect(show.getByRole('button', { name: 'Real size' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(real('title').getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true');
    await real('title').getByRole('img').click();
    await expect(real('title')).toBeHidden();
  });

  await test.step('an IFLI picture: its two frames in turn, each held as long, in the C64\'s colours alone', async () => {
    await card('sunset').click();
    await expect(show).toContainText('its two frames blended');
    await shot('library-picture-3-ifli-pane');
    await show.getByRole('img', { name: /^sunset: / }).click();
    const cv = real('sunset').getByRole('img', { name: 'its two frames in turn' });
    await expect(real('sunset').getByRole('checkbox', { name: /^Flicker, \d+ frames a second$/ })).toBeChecked();
    const part = (f: Uint8Array) => { const d: number[] = []; for (let y = 40; y < 100; y++) for (let x = 100; x < 220; x++) d.push(...C64_RGB[f[y * 320 + x]], 255); return sum(d); };
    const [a, b] = convFrames(ifli).map(part);
    expect(a).not.toBe(b);
    const run = await seenInTurn(cv, 120);
    expect(new Set(run)).toEqual(new Set([a, b]));
    const share = run.filter(v => v === a).length / run.length;
    expect(share, 'the first frame\'s share of the time').toBeGreaterThan(0.42);
    expect(share, 'the first frame\'s share of the time').toBeLessThan(0.58);
    await shot('library-picture-4-ifli');
  });

  await test.step('Flicker off: the two blended, and it is kept', async () => {
    await real('sunset').getByRole('checkbox', { name: /^Flicker/ }).uncheck();
    const cv = real('sunset').getByRole('img', { name: 'its two frames blended' });
    expect(await seen(cv)).toBe(sum(convRgba(ifli).data));
    await real('sunset').getByRole('button', { name: 'Close the picture' }).click();
    await show.getByRole('button', { name: 'Real size' }).click();
    await expect(real('sunset').getByRole('checkbox', { name: 'Flicker', exact: true })).not.toBeChecked();
    await shot('library-picture-5-blended');
  });
});
