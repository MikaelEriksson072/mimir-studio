/* A breakpoint on the picture (spec 13.2g): a square of the C64's screen is marked on the screen beside the listing,
 * and the run stops when the picture in it changes, after the instruction that writes a byte it is drawn from. The
 * square is a row of the list of breakpoints: named, switched off, set to stop as the frame ends, removed. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { listing, screenView, stubDialogs, toast, waitForListing } from './helpers';

/** 10 SYS2061: a game's lives in $0840, their digit printed in the screen's top right corner three times a second,
 *  one less each time
 *    080d lda #$39 / 080f sta $0840 / 0812 lda $0840 / 0815 sta $0427 / 0818 ldy #0 / 081a ldx #0 / 081c dex /
 *    081d bne $081c / 081f dey / 0820 bne $081a / 0822 dec $0840 / 0825 jmp $0812 */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x39, 0x8d, 0x40, 0x08, 0xad, 0x40, 0x08, 0x8d, 0x27, 0x04, 0xa0, 0x00, 0xa2, 0x00, 0xca, 0xd0, 0xfd, 0x88, 0xd0, 0xf8,
  0xce, 0x40, 0x08, 0x4c, 0x12, 0x08];

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const pcAdr = (page: Page) => listing(page).locator('.row.at-pc .adr');

test('a breakpoint on the picture: a square of the C64 screen is marked, and the run stops after the instruction that prints in it', async ({ app, page, workDir }) => {
  test.setTimeout(120_000);
  const file = join(workDir, 'lives.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded lives.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const rows = table.locator('tbody tr');
  const KEY = 's344-35', row = table.locator(`tbody tr[data-key="${KEY}"]`);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  /** Watch is a switch of the screen's Views; while it is on, the head says a square is to be clicked (a click there
   *  stops marking) */
  const WATCH = 'Mark a square to watch', marking = screen.getByRole('button', { name: 'Stop marking a square to watch' });
  const pic = screen.locator('.c64s-pic').first();
  /** the middle of the square of column `col`, row `row`, in the window */
  const squareAt = async (col: number, r: number) => {
    const b = (await pic.boundingBox())!;
    return { x: b.x + (32 + 8 * col + 4) * b.width / 384, y: b.y + (35 + 8 * r + 4) * b.height / 272 };
  };
  const debug = page.getByRole('group', { name: 'Debug in Mimir' });
  /** (a window too narrow for the registers and the screen side by side has a tab for each, and a stop shows the
   *  registers) */
  const showScreen = async () => { const tab = page.getByRole('tab', { name: 'C64 screen' }); if (await tab.count()) await tab.click(); };
  /** the keys typed with the C64 screen in focus are the C64's: the window's shortcuts need the focus off it */
  const leaveScreen = () => page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });

  await test.step('Debug in the whole C64: its screen has the Watch switch, and a click on the picture marks the square under the pointer', async () => {
    await debug.getByRole('button', { name: /^Debug/ }).click();
    await expect(pcAdr(page)).toHaveText('080d', { timeout: 30_000 });
    await showScreen();
    await expect(marking).toHaveCount(0);
    expect(await screenView(screen, WATCH)).toBe(false);
    await screenView(screen, WATCH, true);
    await expect(marking).toBeVisible();
    const p = await squareAt(39, 0);
    await page.mouse.move(p.x, p.y);
    await expect(screen.getByRole('group', { name: 'Click: watch the square at column 39, row 0' })).toBeVisible();
    // (another square under the pointer: the box follows it)
    const q = await squareAt(3, 10);
    await page.mouse.move(q.x, q.y);
    await expect(screen.getByRole('group', { name: 'Click: watch the square at column 3, row 10' })).toBeVisible();
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
    await expect(toast(page, 'The square at column 39, row 0 is watched')).toBeVisible();
    // (one click, one square: the switch is off again)
    await expect(marking).toHaveCount(0);
    expect(await screenView(screen, WATCH)).toBe(false);
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0: stops the run at the write/ })).toBeVisible();
    await expect(screen.getByRole('group', { name: 'Watched squares of the screen: 1' })).toBeVisible();
    await shot(page, 'screen-watch-1-marked');
  });

  await test.step('the square is a row of the list of breakpoints, and gets a name', async () => {
    await leaveScreen();
    await page.keyboard.press('Control+Alt+b');
    await expect(rows).toHaveCount(1);
    await expect(row.locator('.break-kind')).toHaveText('screen');
    await expect(row.getByRole('button', { name: 'column 39, row 0', exact: true })).toBeVisible();
    await expect(row.getByRole('combobox', { name: 'What stops at the square at column 39, row 0' })).toHaveValue('write');
    await expect(row).toContainText('the C64\'s screen: 8 × 8 pixels of the picture from 344, 35');
    // (what its picture is drawn from: the screen's byte, a space, and its colour)
    await expect(row.locator('.break-value .break-byte').first()).toHaveText('0427=20');
    await row.getByRole('button', { name: 'Give the watched square at column 39, row 0 a name' }).click();
    const field = list.getByRole('textbox', { name: 'Name of the watched square at column 39, row 0' });
    await field.fill('Lives');
    await field.press('Enter');
    await expect(row).toContainText('Lives');
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Lives:/ })).toBeVisible();
    await expect(list).toContainText('1 stop');
  });

  await test.step('Continue stops after the instruction that printed the digit: the panel says what it wrote where, the row who wrote', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(pcAdr(page)).toHaveText('0818', { timeout: 30_000 });
    await expect(panel).toContainText('Stopped after');
    await expect(panel).toContainText('wrote $39 to $0427, the screen\'s byte of its character in the square at column 39, row 0: it was $20');
    await expect(panel).toContainText('It stops the run at a write to a byte it is drawn from');
    await expect(row).toHaveClass(/\bhere\b/);
    await expect(row.locator('.break-value .break-byte').first()).toHaveText('0427=39');
    await expect(row.locator('.break-hits')).toContainText('1w');
    await showScreen();
    await expect(screen.getByRole('group', { name: /Watched square at column 39, row 0, Lives: .* the run stopped at it/ })).toBeVisible();
    // the instruction that wrote it: a click shows it
    await row.locator('.break-writer').click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0815');
    await shot(page, 'screen-watch-2-stopped');
    // the next digit: the same instruction, a third of a second on
    await page.keyboard.press('Control+Enter');
    await expect(panel).toContainText('wrote $38 to $0427', { timeout: 30_000 });
    await expect(panel).toContainText('it was $39');
    await expect(pcAdr(page)).toHaveText('0818');
    await expect(row.locator('.break-hits')).toContainText('2w');
  });

  await test.step('set to stop when drawn: the run stops as the frame ends in which the picture changed, and says who wrote', async () => {
    await row.getByRole('combobox', { name: 'What stops at the square at column 39, row 0' }).selectOption('drawn');
    await expect(toast(page, 'Mimir\'s Debug stops on the square at column 39, row 0 as the frame ends in which the picture in it changed')).toBeVisible();
    await showScreen();
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Lives: stops the run when drawn/ })).toBeVisible();
    await page.keyboard.press('Control+Enter');
    await expect(panel).toContainText('Stopped as the frame ended: the picture changed in the square at column 39, row 0', { timeout: 30_000 });
    await expect(panel).toContainText('Written since the frame before: $0427 (the screen\'s byte of its character) by');
    await expect(panel).toContainText('$39 to $38');
    await expect(row).toHaveClass(/\bhere\b/);
    await shot(page, 'screen-watch-3-drawn');
  });

  await test.step('switched off, it stops nothing and is followed still; watched only has no switch', async () => {
    await row.getByRole('checkbox').uncheck();
    await expect(toast(page, 'is switched off')).toBeVisible();
    await showScreen();
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Lives: switched off/ })).toBeVisible();
    await page.keyboard.press('Control+Enter');
    const pause = page.getByRole('button', { name: 'Pause' }).first();
    await expect(pause).toBeVisible();
    // (three digits a second: the writes are counted as it runs on)
    await expect(row.locator('.break-hits')).toContainText(/[5-9]w|\d\dw/, { timeout: 30_000 });
    await expect(pause).toBeVisible();
    await pause.click();
    await expect(pcAdr(page)).toBeVisible();
    await expect(panel).not.toContainText('Stopped as the frame ended');
    await row.getByRole('combobox', { name: 'What stops at the square at column 39, row 0' }).selectOption('none');
    await expect(row.getByRole('checkbox')).toBeDisabled();
    await expect(list).toContainText('1 watched only');
    await showScreen();
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Lives: watched only/ })).toBeVisible();
  });

  await test.step('a click on a watched square with Watch on takes it away, and Ctrl+Z brings it back', async () => {
    await screenView(screen, WATCH, true);
    const p = await squareAt(39, 0);
    await page.mouse.move(p.x, p.y);
    await expect(screen.getByRole('group', { name: 'Click: stop watching the square at column 39, row 0' })).toBeVisible();
    await page.mouse.click(p.x, p.y);
    await expect(toast(page, 'The square at column 39, row 0 is no longer watched')).toBeVisible();
    await expect(rows).toHaveCount(0);
    await expect(screen.getByRole('group', { name: /^Watched square at/ })).toHaveCount(0);
    await leaveScreen();
    await page.keyboard.press('Control+z');
    await expect(rows).toHaveCount(1);
    await expect(row).toContainText('Lives');
    await expect(screen.getByRole('group', { name: /^Watched square at column 39, row 0, Lives: watched only/ })).toBeVisible();
  });

  await test.step('the Cheats tab has a button that turns the Watch switch on', async () => {
    await page.keyboard.press('Control+Shift+P');
    const q = page.getByRole('textbox', { name: 'Command', exact: true });
    await q.fill('Cheats: find cheats');
    await q.press('Enter');
    const cheats = page.getByRole('region', { name: 'Cheats' });
    await showScreen();
    await expect(marking).toHaveCount(0);
    await cheats.getByRole('button', { name: 'Watch a square of the screen' }).click();
    await expect(marking).toBeVisible();
    expect(await screenView(screen, WATCH)).toBe(true);
    await marking.click();
    await expect(marking).toHaveCount(0);
  });
});
