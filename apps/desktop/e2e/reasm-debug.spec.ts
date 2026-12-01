/* The re-assembler's debugger (spec 13.2c): Debug runs the program the project has in Mimir, an instruction at a time
 * beside the listing, as the Assembler's Debug runs a program written there: in Mimir's 6510 with the program's memory
 * only, or in the whole C64 (Sindri with VICE's ROMs). The project's breakpoints stop it, its watches are listed, Memory
 * shows the machine's memory. */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { fromFileMenu, fromSubmenu, goTo, listing, stubDialogs, toast, waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** 10 SYS2061: X counted to 3 through a routine that stores it in the byte after it, then A printed with the KERNAL's
 *  CHROUT, and back to BASIC
 *    080d ldx #0 / 080f jsr $081c / 0812 cpx #3 / 0814 bne $080f / 0816 lda #$41 / 0818 jsr $ffd2 / 081b rts
 *    081c inx / 081d stx $0821 / 0820 rts / 0821 .byte 0 */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa2, 0x00, 0x20, 0x1c, 0x08, 0xe0, 0x03, 0xd0, 0xf9, 0xa9, 0x41, 0x20, 0xd2, 0xff, 0x60,
  0xe8, 0x8e, 0x21, 0x08, 0x60, 0x00];

/** the address of the listing's line the debugger is at ('' when none is marked) */
const pcRow = (page: Page) => listing(page).locator('.row.at-pc');
const pcAdr = (page: Page) => pcRow(page).locator('.adr');
/** what Debug runs in, picked from the menu beside it */
const runsIn = async (page: Page, what: RegExp) => {
  await page.getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menuitemcheckbox', { name: what }).click();
};

test('the re-assembler\'s debugger: the program stepped in Mimir\'s 6510 beside the listing, its line marked, a breakpoint, a watch, Memory live, Debug from here; and in the whole C64 with its screen', async ({ app, page, workDir }) => {
  const file = join(workDir, 'count.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const status = panel.getByRole('status');

  await test.step('Debug in memory only: stopped before the first instruction, its line marked in the listing', async () => {
    await runsIn(page, /memory only/);
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('$080d');
    await expect(bar).toContainText('Mimir\'s 6510, memory only');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(panel.getByRole('table', { name: 'Stack' })).toContainText('the end of the run');
    await shot(page, 'reasm-1-debug');
  });

  await test.step('F8 steps into the routine, Shift+F6 runs out of it, F6 goes over it, Ctrl+F6 runs the loop to its end', async () => {
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080f');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('081c');
    await expect(panel.getByRole('table', { name: 'Stack' })).toContainText('return to');
    await page.keyboard.press('Shift+F6');
    await expect(pcAdr(page)).toHaveText('0812');
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$01');
    await page.keyboard.press('F8');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080f');
    await page.keyboard.press('F6');
    await expect(pcAdr(page)).toHaveText('0812');
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$02');
    await page.keyboard.press('Control+F6');
    await expect(pcAdr(page)).toHaveText('0816');
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$03');
  });

  await test.step('Memory shows the machine\'s memory while it is debugged, and the keys step there too', async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    await expect(page.locator('.gfxv-live')).toContainText('Stopped at $0816: the memory of the program being debugged in Mimir\'s 6510');
    await expect(bar).toBeVisible();
    await page.keyboard.press('F8');
    await expect(page.locator('.gfxv-live')).toContainText('Stopped at $0818');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('0818');
  });

  await test.step('to the end: the KERNAL\'s printing is done on the C64 screen, the run returned and the debugger is gone', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(toast(page, /^Returned with an RTS, as to BASIC after SYS, after \d+ instructions/)).toBeVisible();
    await expect(panel).toBeHidden();
    await expect(bar).toBeHidden();
    await expect(pcRow(page)).toHaveCount(0);
  });

  await test.step('a breakpoint and a watch of the project: Ctrl+F5 starts, Continue stops at the breakpoint, the watch has its value', async () => {
    await goTo(page, '0816');
    await page.keyboard.press('F8');
    await expect(toast(page, /^Breakpoint at \$0816: Mimir's Debug \(Ctrl\+F5\) stops there/)).toBeVisible();
    await goTo(page, '0821');
    await page.keyboard.press('Shift+F8');
    await expect(toast(page, /^\$0821 is watched/)).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(panel.getByRole('table', { name: 'Watch' })).toContainText('$0821');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $0816');
    await expect(pcRow(page)).toHaveClass(/\bat-pc-bp\b/);
    await expect(panel.getByRole('table', { name: 'Watch' }).locator('tr', { hasText: '$0821' })).toContainText('03');
    await shot(page, 'reasm-2-breakpoint');
    // while it debugs, F8 steps and Ctrl+F8 is the breakpoint's key
    await page.keyboard.press('Control+F8');
    await expect(toast(page, 'Breakpoint $0816 removed')).toBeVisible();
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0818');
    await page.keyboard.press('Control+Shift+F5');
    await expect(toast(page, 'Debugging stopped')).toBeVisible();
    await expect(panel).toBeHidden();
  });

  await test.step('Debug from here: the run starts at the line right-clicked', async () => {
    await goTo(page, '081c');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^081c$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Debug from here ($081c)');
    await expect(pcAdr(page)).toHaveText('081c');
    await expect(status).toContainText('$081c');
    await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
    await expect(panel).toBeHidden();
  });

  await test.step('in the whole C64: RUN typed at READY, the VIC\'s picture beside the listing, a step into the KERNAL marks the JSR, on in the C64\'s own time', async () => {
    const vice = 'C:\\C64\\VICE';
    const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
    if (!process.env.C64_ROMS && !found()) { test.info().annotations.push({ type: 'skipped step', description: 'the whole C64 needs VICE\'s ROMs' }); return; }
    await runsIn(page, /whole C64/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    const screen = page.getByRole('region', { name: 'C64 screen' });
    await expect(screen.getByRole('img')).toBeVisible();
    await expect(page.getByLabel('Text on the C64 screen')).toContainText('READY.');
    // on to the JSR into the KERNAL, and into it: no line of the listing, the JSR's is marked
    await goTo(page, '0818');
    await page.keyboard.press('Control+F8');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $0818', { timeout: 15_000 });
    await page.keyboard.press('Control+F8');
    await page.getByRole('button', { name: /^Step/ }).click();
    await expect(status).toContainText(/^At CHROUT \(\$ffd2\) in the KERNAL, inside the JSR at .*\$0818/);
    await expect(pcRow(page)).toHaveCount(0);
    await expect(listing(page).locator('.row.at-call .adr')).toHaveText('0818');
    await shot(page, 'reasm-3-c64');
    // Out: back in the program after the JSR, the letter on the C64's screen
    await page.getByRole('button', { name: /^Out\b/ }).click();
    await expect(pcAdr(page)).toHaveText('081b', { timeout: 15_000 });
    await expect(page.getByLabel('Text on the C64 screen')).toContainText('A');
    // on: back in BASIC, which says READY again; Pause, then Stop
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(async () => ((await page.getByLabel('Text on the C64 screen').textContent()) ?? '').split('READY.').length - 1, { timeout: 15_000 }).toBe(2);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await shot(page, 'reasm-4-c64-ready');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(toast(page, /^Debugging stopped\. Stopped at \$.* s of the C64's time\)\./)).toBeVisible();
    await expect(panel).toBeHidden();
    await runsIn(page, /memory only/);
  });
});

test('the re-assembler\'s debugger goes on from a VICE snapshot: the whole C64 as it was saved, at the snapshot\'s PC', async ({ app, page }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  // fixtures/vsf/raster-demo.vsf: x64sc 3.10 stopped in the demo's raster IRQ ($08c7)
  await waitForListing(page);
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/vsf/raster-demo.vsf')] });
  await fromFileMenu(page, 'Open a VICE snapshot (.vsf)…');
  await expect(toast(page, /^Loaded raster-demo\.prg at \$0200 from a VICE 3\.10 snapshot/)).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  // (the whole C64 is what Debug runs in until another is picked)
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64, gone on with from the snapshot', { timeout: 30_000 });
  await expect(pcAdr(page)).toHaveText('08c7');
  await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$08c7');
  // nothing was typed: the screen is the demo's, not READY's
  await expect(page.getByRole('region', { name: 'C64 screen' }).getByRole('img')).toBeVisible();
  await expect(page.getByLabel('Text on the C64 screen')).not.toContainText('READY.');
  await page.keyboard.press('F8');
  await expect(pcAdr(page)).not.toHaveText('08c7');
  await shot(page, 'reasm-5-snapshot');
  // on in the C64's own time: its raster interrupts go on; Pause stops it somewhere, Stop ends it
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(panel.locator('.dbg-count')).toContainText(/\d{2},\d{3} instructions/, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(toast(page, /^Debugging stopped\. Stopped at \$/)).toBeVisible();
});
