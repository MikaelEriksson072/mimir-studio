/* The pictures of docs/manual/08-debugger.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { debugWhole } from './common';
import { fixture, openThrough, until, waitForListing, type Callout, type Place, type Shot } from '../manual-shots';

const screen = (page: Page) => page.getByRole('region', { name: 'C64 screen' });
const breaks = (page: Page) => page.getByRole('region', { name: 'Breakpoints' });

/** a switch of the C64 screen's Views box set, the box closed again */
async function view(page: Page, name: string, on: boolean): Promise<void> {
  const box = page.getByRole('dialog', { name: 'Views' });
  if (!await box.isVisible()) await screen(page).getByRole('button', { name: 'Views', exact: true }).click();
  const sw = box.getByRole('switch', { name, exact: true });
  if (await sw.isChecked() !== on) await sw.click();
  if (await box.isVisible()) await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

/** a stop typed into the Breakpoints tab's add row */
async function addStop(page: Page, kind: string, at: string): Promise<void> {
  await breaks(page).getByRole('combobox', { name: 'What the new stop is' }).selectOption(kind);
  const adr = breaks(page).getByRole('textbox', { name: 'Address of the new stop' });
  await adr.fill(at);
  await adr.press('Enter');
  await page.waitForTimeout(200);
}

/** the picture of the C64 screen, and a place on it in the C64's pixels (384 × 272 with the border) */
async function picAt(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const b = (await screen(page).locator('.c64s-pic').first().boundingBox())!;
  return { x: b.x + x * b.width / 384, y: b.y + y * b.height / 272 };
}

/* the load timeline's lanes are drawn on a canvas: a box over each lane's name (the column at its left, 42 pixels) for a
 * marker to sit on, put there once the timeline is drawn */
const LANES: [string, number][] = [['kernal', 13], ['disk', 34], ['cpu', 12], ['mem', 13], ['shots', 26]];
async function laneBoxes(page: Page): Promise<void> {
  const b = (await screen(page).getByRole('group', { name: /^Disk and tape timeline/ }).boundingBox())!;
  await page.evaluate(({ b, lanes }) => {
    let y = b.y;
    for (const [id, h] of lanes) {
      const d = document.createElement('div');
      d.id = `mn-lane-${id}`;
      d.style.cssText = `position:fixed;left:${b.x}px;top:${y}px;width:42px;height:${h}px;pointer-events:none`;
      document.body.append(d);
      y += h;
    }
  }, { b, lanes: LANES });
}
const lane = (id: string, place: Place): Callout => ({ at: page => page.locator(`#mn-lane-${id}`), place, bare: true });

export const SHOTS: Shot[] = [
  {
    name: 'debugger-window',
    size: [1920, 1000],
    setup: async ({ page }) => {
      await debugWhole(page);
      await page.getByRole('button', { name: /^Step/ }).click();
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: /^Step/ }).click();
      await page.waitForTimeout(500);
    },
    area: page => [page.getByRole('group', { name: 'Debugging' }), screen(page)],
    callouts: [
      page => page.getByRole('radiogroup', { name: 'Direction' }),
      page => page.getByRole('button', { name: /^Continue/ }),
      page => page.getByRole('button', { name: /^Step/ }),
      page => page.getByRole('group', { name: 'Where the run is' }),
      page => page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: 'Snapshots' }),
      page => page.getByRole('radiogroup', { name: 'Shown in the listing\'s place' }),
      { at: page => page.getByRole('complementary', { name: 'Debugger' }).getByRole('table', { name: 'Registers' }), place: 'left' },
      page => screen(page).getByRole('img', { name: /^C64 screen/ }),
    ],
  },
  {
    name: 'debugger-breakpoints',
    size: [1920, 1000],
    storage: { 'kr.sizes': JSON.stringify({ side: 272, insp: 312, bottom: 290 }) },
    setup: async ({ page }) => {
      await page.getByRole('button', { name: 'Collapse side panel' }).click();
      await debugWhole(page, 1500);
      await page.keyboard.press('Control+Alt+b');
      await breaks(page).waitFor();
      // a breakpoint with a condition (once a frame: the raster bars' loop counts var_0b66 down from $1c), a byte
      // watched only, a stop on a write, a breakpoint in the drive's code
      await addStop(page, 'code', '0951');
      await breaks(page).getByRole('button', { name: 'Condition of the breakpoint at $0951' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Stop when').fill('mem(var_0b66) == $10');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await addStop(page, 'watch', '0b66');
      await addStop(page, 'write', '0b65');
      await addStop(page, 'drive', '0500');
      // a square of the screen watched: Watch a square in the screen's Views, and a click on a letter of the text
      await view(page, 'Mark a square to watch', true);
      const at = await picAt(page, 32 + 8 * 12 + 4, 35 + 8 * 6 + 4);
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(300);
      // on until a stop, twice
      for (let i = 0; i < 2; i++) {
        await page.getByRole('button', { name: /^Continue/ }).click();
        await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 20_000 });
        await page.waitForTimeout(300);
      }
      await page.getByRole('tab', { name: /^Breakpoints/ }).click();
      // (the add row as it comes: a breakpoint)
      await breaks(page).getByRole('combobox', { name: 'What the new stop is' }).selectOption('code');
      await page.waitForTimeout(800);
    },
    area: page => breaks(page),
    pad: 4,
    callouts: [
      page => breaks(page).getByRole('combobox', { name: 'What the new stop is' }),
      page => breaks(page).getByRole('textbox', { name: 'Address of the new stop' }),
      page => breaks(page).getByRole('button', { name: 'Add', exact: true }),
      page => breaks(page).getByRole('checkbox', { name: 'the watchpoint on $0b65 is on' }),
      page => breaks(page).getByRole('columnheader', { name: 'Kind' }),
      page => breaks(page).getByRole('columnheader', { name: 'Stops' }),
      page => breaks(page).getByRole('columnheader', { name: 'Value' }),
      page => breaks(page).getByRole('columnheader', { name: 'Hits' }),
    ],
  },
  {
    name: 'debugger-screen-views',
    size: [1920, 1000],
    setup: async ({ page }) => {
      await debugWhole(page, 0);
      await view(page, 'Raster view', true);
      await view(page, 'Sprite view', true);
      await page.getByRole('button', { name: /^Continue/ }).click();
      await page.waitForTimeout(2000);
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: /^Continue/ }).waitFor();
      await page.waitForTimeout(400);
    },
    area: page => screen(page),
    callouts: [
      page => screen(page).getByRole('combobox', { name: 'Keys on the C64 screen' }),
      page => screen(page).getByRole('combobox', { name: 'CPU speed' }),
      page => screen(page).getByRole('button', { name: 'Reset the C64' }),
      page => screen(page).getByRole('button', { name: 'Cartridge' }),
      page => screen(page).getByRole('button', { name: 'Sound' }),
      page => screen(page).getByRole('button', { name: 'Views', exact: true }),
      page => screen(page).getByRole('button', { name: 'Take a picture of the screen' }),
      page => screen(page).getByRole('group', { name: /^Raster beam\./ }),
      page => screen(page).locator('.c64s-sbox:not(.before)').first(),
    ],
  },
  {
    name: 'debugger-cycles',
    size: [1920, 1000],
    keepPointer: true,
    setup: async ({ page }) => {
      await debugWhole(page, 0);
      await view(page, 'Cycle view', true);
      await page.getByRole('button', { name: /^Continue/ }).click();
      await page.waitForTimeout(2000);
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: /^Continue/ }).waitFor();
      await page.waitForTimeout(400);
      // the pointer on a cycle of a bad line (line 91, cycle 20): eight pixels a cycle from 96 left of the picture
      const b = (await screen(page).getByRole('img').boundingBox())!, k = b.width / 384;
      await page.mouse.move(b.x + (8 * 20 - 96 + 4) * k, b.y + (91 - 16 + 0.5) * k);
      await screen(page).getByRole('group', { name: /^Cycle\. / }).waitFor();
    },
    area: page => screen(page),
    callouts: [
      page => screen(page).locator('.c64s-cyc-ruler'),
      page => screen(page).getByRole('group', { name: /^Cycle\. / }),
      page => screen(page).locator('.c64s-cyc-box'),
      page => screen(page).locator('.c64s-cyc-legend'),
    ],
  },
  {
    name: 'debugger-sound',
    size: [1920, 1000],
    setup: async ({ page }) => {
      await debugWhole(page, 0);
      await page.getByRole('button', { name: /^Continue/ }).click();
      await screen(page).getByRole('button', { name: 'Sound' }).click();
      // (on until the demo's tune is heard in the box's meter)
      const meter = page.getByRole('meter', { name: 'Sound level' });
      await until(async () => Number(await meter.getAttribute('aria-valuenow')) > 20, 30_000);
    },
    area: page => screen(page),
    callouts: [
      page => screen(page).getByRole('button', { name: 'Sound' }),
      page => page.getByRole('dialog', { name: 'Sound' }).getByRole('switch', { name: 'Sound' }),
      page => page.getByRole('dialog', { name: 'Sound' }).getByRole('slider', { name: 'Volume' }),
      page => page.getByRole('dialog', { name: 'Sound' }).getByRole('radiogroup', { name: 'SID model' }),
      page => page.getByRole('dialog', { name: 'Sound' }).getByRole('combobox', { name: 'SIDs in the C64' }),
      page => page.getByRole('dialog', { name: 'Sound' }).getByRole('meter', { name: 'Sound level' }),
    ],
  },
  {
    name: 'debugger-vic-registers',
    size: [1920, 1000],
    setup: async ({ page }) => {
      await debugWhole(page);
      await view(page, 'Raster view', true);
      // (on to a line near the frame's end with Shift+click, so that the place clicked was drawn in this frame)
      const end = await picAt(page, 192, 250);
      await page.keyboard.down('Shift');
      await page.mouse.click(end.x, end.y);
      await page.keyboard.up('Shift');
      await until(async () => /Stopped on raster line 2[4-9]\d/.test(await screen(page).textContent() ?? ''), 20_000);
      await page.waitForTimeout(300);
      const at = await picAt(page, 192, 110);
      await page.mouse.click(at.x, at.y);
      const box = page.getByRole('dialog', { name: /^VIC registers at raster line/ });
      await box.waitFor();
      await box.getByRole('button', { name: /^\$D020 / }).click();
      await page.waitForTimeout(400);
    },
    area: page => [screen(page), page.getByRole('dialog', { name: /^VIC registers at raster line/ })],
    callouts: [
      page => page.locator('.vregs-place'),
      page => page.getByLabel('What the registers set there'),
      page => page.getByRole('list', { name: 'Colours of the registers' }),
      page => page.getByRole('button', { name: /^\$D020 / }),
      page => page.getByRole('region', { name: 'The register pointed at' }),
      page => page.getByRole('button', { name: 'Show that write in the code' }),
      page => page.getByRole('button', { name: /^Run to raster line/ }),
    ],
  },
  {
    name: 'debugger-timeline',
    size: [1920, 1000],
    start: 'empty',
    keepPointer: true,
    setup: async ctx => {
      const { page } = ctx;
      await openThrough(ctx, /^Mount disk images/, [fixture('d64', 'fast-load.d64')]);
      await page.getByRole('list', { name: 'Files on fast-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
      await page.waitForTimeout(800);
      await waitForListing(page);
      await debugWhole(page, 0);
      await page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: 'C64 + drive' }).click();
      await page.getByRole('button', { name: /^Continue/ }).click();
      // (on until the fast loader has brought FAST's 1000 bytes)
      const loads = screen(page).getByRole('group', { name: /^Disk and tape timeline/ });
      await until(async () => /1000 bytes of memory written/.test(await loads.getAttribute('aria-label') ?? ''), 60_000);
      // (and on to the timeline's five seconds, so that the load fills it)
      await until(async () => Number(/timeline: ([\d.]+) s/.exec(await loads.getAttribute('aria-label') ?? '')?.[1] ?? 0) >= 4.8, 30_000);
      await page.getByRole('button', { name: 'Pause' }).click();
      await page.getByRole('button', { name: /^Continue/ }).waitFor();
      // a breakpoint in the drive's code, at the loader's start
      const typed = page.getByRole('textbox', { name: 'Address of a new breakpoint in the drive\'s code' });
      await typed.fill('$0500');
      await typed.press('Enter');
      await page.waitForTimeout(400);
      await laneBoxes(page);
      // the pointer on a sector read in the Disk 8 lane
      const b = (await loads.boundingBox())!, tag = screen(page).getByRole('group', { name: /^At \d/ });
      const y = b.y + 13 + 34 - 6;
      for (let x = b.x + b.width - 4; x > b.x + 42; x -= 1) {
        await page.mouse.move(x, y);
        if (/reading "FAST"/.test(await tag.getAttribute('aria-label', { timeout: 300 }).catch(() => '') ?? '')) break;
      }
      await page.waitForTimeout(300);
    },
    area: page => [page.getByRole('region', { name: 'Live code' }), screen(page)],
    callouts: [
      lane('kernal', 'left'),
      lane('disk', 'left'),
      lane('cpu', 'left'),
      lane('mem', 'right'),
      lane('shots', 'left'),
      page => screen(page).getByRole('group', { name: /^At \d/ }),
      page => page.getByRole('region', { name: 'Drive code, live' }).locator('.reasm-drive-head'),
      page => page.getByRole('group', { name: 'Breakpoints in the drive\'s code' }),
    ],
  },
];
