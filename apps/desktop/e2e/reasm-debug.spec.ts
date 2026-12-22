/* The re-assembler's debugger (spec 13.2c): Debug runs the program the project has in Mimir, an instruction at a time
 * beside the listing, as the Assembler's Debug runs a program written there: in Mimir's 6510 with the program's memory
 * only, or in the whole C64 (Sindri with VICE's ROMs). The project's breakpoints stop it, its watches are listed, Memory
 * shows the machine's memory. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { closeApp, expect, launchApp, repoDir, test } from './fixtures';
import { fromBuildMenu, fromFileMenu, fromSubmenu, goTo, listing, openSection, screenView, settledBox, statusBar, stubDialogs, toast, waitForListing } from './helpers';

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
/** the debugger's bar as it is drawn: the buttons not wholly in it (none, where every one is seen), and "n rows" where its
 *  groups take more than two rows */
const barFits = (bar: Locator) => bar.evaluate(b => {
  const r = b.getBoundingClientRect(), rows = b.querySelector('.reasm-dbg-rows')!;
  const out = [...b.querySelectorAll('button')].filter(x => getComputedStyle(x).visibility !== 'hidden').filter(x => {
    const q = x.getBoundingClientRect();
    return q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5;
  }).map(x => x.textContent ?? '');
  const n = new Set([...rows.children].map(e => (e as HTMLElement).offsetTop)).size;
  return n > 2 ? [...out, `${n} rows`] : out;
});
/** the debugger's row put on a direction with its switch (spec 10.7, Framåt och bakåt): the steps of that direction
 *  are the row's, and its keys go that way */
const direction = async (bar: Locator, to: 'Forward' | 'Backward') => {
  const radio = bar.getByRole('radiogroup', { name: 'Direction' }).getByRole('radio', { name: to });
  // (not when it is picked: a click on the direction picked goes in it, as Continue or Run back)
  if (!(await radio.isChecked())) await radio.click();
  await expect(radio).toBeChecked();
};
/** Run back can be taken: on Backward its button is on (and the row is on Forward again) */
const runBackOn = async (bar: Locator) => {
  await direction(bar, 'Backward');
  await expect(bar.getByRole('button', { name: /^Run back/ })).toBeEnabled();
  await direction(bar, 'Forward');
};
/** what Debug runs in, picked from the menu beside it */
const runsIn = async (page: Page, what: RegExp) => {
  await page.getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menuitemcheckbox', { name: what }).click();
};

test("while debugging, the tab row's Debug and its menu, Back and Forward give way to the bar: Stop and the menu beside it, one of each", async ({ page }) => {
  await waitForListing(page);
  const tools = page.locator('.tab-tools'), bar = page.getByRole('group', { name: 'Debugging' });
  const stop = page.getByRole('button', { name: 'Stop', exact: true }), more = page.getByRole('button', { name: 'What Debug runs in' });

  await test.step('before: Debug with its menu, Back and Forward in the tab row', async () => {
    await expect(tools.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ })).toBeVisible();
    await expect(more).toHaveCount(1);
    for (const name of ['Back', 'Forward']) await expect(tools.getByRole('button', { name, exact: true })).toBeVisible();
    // the menu before a run: Debug from the start, and from the cursor's address with its $
    await more.click();
    await expect(page.getByRole('menuitem', { name: /^Debug from the start/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Debug from the cursor/ })).toHaveText(/^Debug from the cursor( \(\$[0-9a-f]{4}\)|: )/);
    await more.click();
    await expect(page.getByRole('menu')).toBeHidden();
  });

  await test.step('debugging: the tab row has the block arrows, Go to and Find; one Stop and one menu, in the bar', async () => {
    await page.keyboard.press('Control+F5');
    await expect(bar).toBeVisible();
    await expect(tools.getByRole('group', { name: 'Debug in Mimir' })).toHaveCount(0);
    for (const name of ['Back', 'Forward']) await expect(tools.getByRole('button', { name, exact: true })).toHaveCount(0);
    await expect(tools.getByRole('button', { name: 'Next block' })).toBeVisible();
    await expect(stop).toHaveCount(1);
    await expect(bar.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(more).toHaveCount(1);
    // beside Stop
    const s = (await bar.getByRole('button', { name: 'Stop', exact: true }).boundingBox())!, m = (await bar.getByRole('button', { name: 'What Debug runs in' }).boundingBox())!;
    expect(Math.abs(m.x - (s.x + s.width))).toBeLessThan(2);
    expect(Math.abs(m.y - s.y)).toBeLessThan(2);
  });

  await test.step('the menu from the bar: what the next Debug runs in, how it stops, the breakpoints; no Stop debugging beside Stop', async () => {
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('The next Debug runs in');
    await expect(menu.getByRole('menuitemcheckbox', { name: /memory only/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Breakpoints: the list/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Stop debugging/ })).toHaveCount(0);
    await more.click();
    await expect(menu).toBeHidden();
  });

  await test.step('Stop: Debug, its menu, Back and Forward in the tab row again', async () => {
    await stop.click();
    await expect(bar).toBeHidden();
    await expect(tools.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ })).toBeVisible();
    for (const name of ['Back', 'Forward']) await expect(tools.getByRole('button', { name, exact: true })).toBeVisible();
  });
});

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
  const where = bar.getByRole('group', { name: 'Where the run is' });

  await test.step('Debug in memory only: stopped before the first instruction, its line marked in the listing', async () => {
    await runsIn(page, /memory only/);
    await expect(page.locator('.welcome')).toHaveCount(1);
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(status).toContainText('$080d');
    await expect(bar).toContainText('Mimir\'s 6510, memory only');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(panel.getByRole('table', { name: 'Stack' })).toContainText('the end of the run');
    // the row of buttons is lit up as it comes up, over the row and out of the pointer's way
    const lit = bar.locator('.reasm-dbg-lit');
    await expect(lit).toHaveCount(1);
    expect(await lit.evaluate(e => { const s = getComputedStyle(e); return [s.animationName.replace(/-still$/, ''), s.pointerEvents, s.position]; })).toEqual(['reasm-dbg-lit', 'none', 'absolute']);
    // where the run is, said in the row: at an instruction of the listing
    await expect(where).toContainText('LISTING');
    await expect(where).toContainText('$080d');
    await expect(where.locator('.where-tag')).toHaveClass(/\bk-listing\b/);
    // the window is tidied while it is debugged: the note of keys over the listing is left out, the inspector is a strip
    await expect(page.locator('.welcome')).toHaveCount(0);
    await expect(page.locator('.insp-col')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Inspector', exact: true })).toBeVisible();
    await shot(page, 'reasm-1-debug');
    // back from another tab in the same run it is not lit again
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(bar).toBeHidden();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(bar).toBeVisible();
    await expect(lit).toHaveCount(0);
    await expect(pcAdr(page)).toHaveText('080d');
  });

  await test.step('the live code has the listing\'s place while it is debugged: the machine\'s memory read as the listing has it; LISTING shows the re-assembler\'s code, LIVE the live code again', async () => {
    const live = page.getByRole('region', { name: 'Live code' });
    const pick = live.getByRole('radiogroup', { name: 'Shown in the listing\'s place' });
    const liveOn = pick.getByRole('radio', { name: 'LIVE' }), listingOn = pick.getByRole('radio', { name: 'LISTING' });
    const rows = live.getByRole('table', { name: 'The machine\'s memory as code' });
    const rowAt = (adr: string) => rows.locator('tr', { has: page.locator('.live-adr', { hasText: new RegExp(`^${adr}$`) }) });
    await expect(liveOn).toBeChecked();
    await expect(live).toContainText('Live code at $080d, in the listing');
    await expect(live).toHaveClass(/\bover\b/);
    // the line that runs next, and the lines around it as the listing has them: the BASIC line and the routine's
    // byte are bytes, not instructions
    const at = rows.locator('tr.at-pc');
    await expect(at).toHaveCount(1);
    await expect(at.locator('.live-adr')).toHaveText('080d');
    await expect(at).toContainText('ldx #$00');
    await expect(rowAt('0801')).toContainText('.byte $0b, $08, $0a, $00, $9e, $32, $30, $36');
    await expect(rowAt('0821')).toContainText('.byte $00');
    await expect(rowAt('081c')).toContainText('inx');
    // it has the listing's whole place: the listing's lines are under it
    const wrap = page.locator('.listing-wrap');
    const high = async (l: Locator) => (await l.boundingBox())!.height;
    expect(await high(live)).toBeGreaterThan(await high(wrap) - 2);
    await shot(page, 'reasm-live-0-debug');
    // the listing's own keys do nothing while its lines are not in view (D would make the cursor's line bytes)
    await page.keyboard.press('d');
    await page.keyboard.press('ArrowDown');
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('080d');
    await expect(listing(page).locator('.row.cur')).toHaveClass(/\bk-ins\b/);
    // a click on a line the listing has: the listing's cursor goes there, and Ctrl+F8 puts a breakpoint on it
    await rowAt('0812').locator('.live-text').click();
    await expect(rows.locator('tr.cur .live-adr')).toHaveText('0812');
    await page.keyboard.press('Control+F8');
    const notice = statusBar(page).locator('.sb-notice');
    await expect(notice).toContainText('Breakpoint at $0812');
    const dot = live.getByRole('button', { name: 'Breakpoint at $0812' });
    await expect(dot).toHaveAttribute('aria-pressed', 'true');
    await dot.click();
    await expect(notice).toHaveText('Breakpoint $0812 removed');
    await expect(dot).toHaveAttribute('aria-pressed', 'false');
    // a step: the line that ran is lit, the next one marked
    await page.keyboard.press('F8');
    await expect(at.locator('.live-adr')).toHaveText('080f');
    await expect(rows.locator('tr.lit .live-adr')).toHaveText('080d');
    await expect(live).toContainText('Live code at $080f, in the listing');
    // LISTING: the re-assembler's code with its line marked, the head left over it; its lines are clicked again
    await listingOn.click();
    await expect(listingOn).toBeChecked();
    await expect(rows).toHaveCount(0);
    await expect(live).toContainText('The listing, the program as its files have it: the run is here, at $080f');
    expect(await high(live)).toBeLessThan(80);
    await expect(pcAdr(page)).toHaveText('080f');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0812$/ }) }).click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0812');
    await shot(page, 'reasm-live-0-listing');
    // (a step keeps what was picked, and so does another tab)
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('081c');
    await expect(listingOn).toBeChecked();
    await page.getByRole('tab', { name: 'Memory' }).click();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(listingOn).toBeChecked();
    // LIVE: the live code again
    await liveOn.click();
    await expect(at.locator('.live-adr')).toHaveText('081c');
    // Go to shows the listing, where the place gone to is
    await goTo(page, '0816');
    await expect(listingOn).toBeChecked();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0816');
    // each Debug starts with the live code
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    await expect(live).toHaveCount(0);
    await page.keyboard.press('Control+F5');
    await expect(liveOn).toBeChecked();
    await expect(at.locator('.live-adr')).toHaveText('080d');
  });

  await test.step('F8 steps into the routine, Shift+F6 runs out of it, F6 goes over it, steps the cpx and runs the loop to its end from its bne', async () => {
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
    await page.keyboard.press('F6');
    await expect(pcAdr(page)).toHaveText('0814');
    await page.keyboard.press('F6');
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
    // the window is as it was: the note over the listing, the inspector beside the editor
    await expect(page.locator('.welcome')).toHaveCount(1);
    await expect(page.locator('.insp-col')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Inspector', exact: true })).toHaveCount(0);
  });

  await test.step('the inspector folded in by the debugger is pinned open for the run; the window is left as it is when that is chosen', async () => {
    const rail = page.getByRole('button', { name: 'Inspector', exact: true });
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await rail.click();
    await expect(page.locator('.insp-col')).toBeVisible();
    await page.getByRole('button', { name: 'Keep the inspector open' }).click();
    await expect(rail).toHaveCount(0);
    await expect(page.locator('.insp-col')).toBeVisible();
    await expect(page.locator('.welcome')).toHaveCount(0);
    await bar.getByRole('button', { name: /^Stop/ }).click();
    await expect(bar).toBeHidden();
    // (the next run folds it in again)
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(rail).toBeVisible();
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    await runsIn(page, /Tidy the window while debugging/);
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(page.locator('.welcome')).toHaveCount(1);
    await expect(page.locator('.insp-col')).toBeVisible();
    await expect(rail).toHaveCount(0);
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    await runsIn(page, /Tidy the window while debugging/);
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
    await expect(bar.locator('.reasm-dbg-lit')).toHaveCount(1);
    await expect(panel.getByRole('table', { name: 'Watch' })).toContainText('$0821');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $0816');
    await expect(pcRow(page)).toHaveClass(/\bat-pc-bp\b/);
    await expect(panel.getByRole('table', { name: 'Watch' }).locator('tr', { hasText: '$0821' })).toContainText('03');
    await shot(page, 'reasm-2-breakpoint');
    // while it debugs, F8 steps and Ctrl+F8 is the breakpoint's key
    await page.keyboard.press('Control+F8');
    // (what is said while it debugs is a line of the status bar, not a box over the debugger's panel)
    const notice = statusBar(page).locator('.sb-notice');
    await expect(notice).toHaveText('Breakpoint $0816 removed');
    await expect(notice).toHaveAttribute('title', /^Breakpoint \$0816 removed\n\nSaid here while the program is debugged/);
    await expect(page.locator('.toasts .toast')).toHaveCount(0);
    await shot(page, 'reasm-2b-notice');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0818');
    // the row of buttons by its width: one row where all of it has room, with the keys where they have room in it too
    // and without them in the bar of the window as it opens (spec 14.1, Debuggerns rad); narrower, the buttons with their
    // keys while their groups have room for them on two rows, where the run is on the second; then the words without
    // the keys, and in a narrow bar each button its icon, with its name still its own
    const step = bar.getByRole('button', { name: /^Step/ }), where = bar.getByRole('group', { name: 'Where the run is' });
    const width = async (l: Locator) => (await l.boundingBox())?.width ?? 0;
    const below = async () => ((await where.boundingBox())?.y ?? 0) - ((await step.boundingBox())?.y ?? 0);
    const size = (w: number) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 920), w);
    await expect(bar.getByRole('group', { name: 'On and step' }).getByRole('button')).toHaveText([/^Continue/, /^Step/, /^Over/, /^Out/]);
    await expect(bar.getByRole('group', { name: 'Run to and stop' }).getByRole('button')).toHaveText([/^To cursor/, /^Stop/, '']);
    await expect(bar.getByRole('group', { name: 'Run to and stop' }).getByRole('button').last()).toHaveAccessibleName('What Debug runs in');
    await expect(bar.getByRole('group', { name: 'Step back' })).toHaveCount(0);
    await expect(bar.getByRole('radiogroup', { name: 'Direction' })).toHaveCount(0);
    // (the bar 1115 pixels wide: where the run is beside To cursor and Stop, the keys in the tooltips)
    await expect(step.locator('kbd')).toBeHidden();
    await expect(step.locator('.lbl')).toBeVisible();
    await expect(step).toHaveAttribute('title', /\(F8\)$/);
    await expect.poll(async () => Math.abs(await below())).toBeLessThan(5);
    expect(await barFits(bar)).toEqual([]);
    await shot(page, 'reasm-2c-one-row');
    // (one row with the keys from a bar of 1208 pixels, a window of about 1576; without them from 909, about 1277)
    for (const w of [1920, 1600]) {
      await size(w);
      await expect.poll(async () => Math.abs(await below())).toBeLessThan(5);
      await expect(step.locator('kbd')).toHaveText('F8');
      expect(await barFits(bar)).toEqual([]);
    }
    await size(1300);
    await expect(step.locator('kbd')).toBeHidden();
    await expect.poll(async () => Math.abs(await below())).toBeLessThan(5);
    expect(await barFits(bar)).toEqual([]);
    await size(1250);
    await expect(step.locator('kbd')).toBeVisible();
    await expect.poll(below).toBeGreaterThan(20);
    expect(await barFits(bar)).toEqual([]);
    await shot(page, 'reasm-2c-two-rows');
    await size(1100);
    await expect(step.locator('kbd')).toBeHidden();
    await expect(step.locator('.lbl')).toBeVisible();
    expect(await width(step)).toBeGreaterThan(40);
    expect(await barFits(bar)).toEqual([]);
    await size(1000);
    await expect.poll(() => width(step)).toBeLessThanOrEqual(30);
    await expect(bar.getByRole('button', { name: /^(Continue|Step|Over|Out|To cursor|Stop)$/ })).toHaveCount(6);
    await expect(where).toHaveText(/LISTING\s*\$0818/);
    expect(await barFits(bar)).toEqual([]);
    expect(await bar.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await shot(page, 'reasm-2c-narrow-bar');
    await step.click();
    await expect(pcAdr(page)).toHaveText('081b');
    await size(1480);
    await expect(step.locator('.lbl')).toBeVisible();
    await expect(step.locator('kbd')).toBeHidden();
    await expect.poll(async () => Math.abs(await below())).toBeLessThan(5);
    await page.keyboard.press('Control+Shift+F5');
    // (the debugger gone, a notice is a box in the corner again)
    await expect(page.locator('.toasts .toast', { hasText: 'Debugging stopped' })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect(panel).toBeHidden();
  });

  await test.step('Ctrl+F10 runs to the cursor (it starts the debugger); a stop on a byte being written stops the run before the instruction that writes it', async () => {
    await goTo(page, '0816');
    await page.keyboard.press('Control+F10');
    await expect(pcAdr(page)).toHaveText('0816');
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$03');
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
    // the byte the routine stores X in: a stop when it is written, from the line's menu
    await goTo(page, '0821');
    await listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^0821$/ }) }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Block', exact: true }).hover();
    await page.getByRole('menuitemcheckbox', { name: 'Stop when $0821 is written' }).click();
    await expect(toast(page, /stops before an instruction writes \$0821/)).toBeVisible();
    await expect(listing(page).locator('.stop-tag')).toHaveText('stop: write');
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped before it writes var_0821 ($0821)');
    await expect(pcAdr(page)).toHaveText('081d');
    await expect(panel.getByRole('table', { name: 'Stops on access' })).toContainText('$0821');
    await shot(page, 'reasm-2b-stop-on-write');
    // the next round of the loop stops there again, X one more
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$02');
    await expect(pcAdr(page)).toHaveText('081d');
    // To cursor in the row of buttons: on to the instruction after the loop, past the stop taken away in the panel
    await panel.getByRole('button', { name: 'Remove the stop on $0821' }).click();
    await expect(listing(page).locator('.stop-tag')).toHaveCount(0);
    await goTo(page, '0818');
    await bar.getByRole('button', { name: /^To cursor/ }).click();
    await expect(pcAdr(page)).toHaveText('0818');
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
  });

  await test.step('while it stands a register, a flag, a watched byte and memory are changed and the PC is moved; the Trace tab has the instructions that ran', async () => {
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080f');
    const regs = panel.getByRole('table', { name: 'Registers' });
    // the panel is dense: the registers on two lines (decimal and binary in the tooltips), where the run is on one
    // line (a click shows all of it), and its sections fold
    await expect(regs.locator('tr')).toHaveCount(2);
    await expect(regs.locator('td[title^="X = $"]')).toHaveAttribute('title', /^X = \$\w\w = \d+ = %[01]{8}$/);
    await expect(status).toHaveClass(/\bone\b/);
    await status.click();
    await expect(status).not.toHaveClass(/\bone\b/);
    await status.click();
    const stackHead = panel.getByRole('button', { name: /^Stack/ });
    await expect(stackHead).toHaveAttribute('aria-expanded', 'true');
    await stackHead.click();
    await expect(panel.getByRole('table', { name: 'Stack' })).toHaveCount(0);
    await stackHead.click();
    await expect(panel.getByRole('table', { name: 'Stack' })).toBeVisible();
    // X: a click makes its value a field, Enter takes what is typed; what is no byte is not taken
    await panel.getByRole('button', { name: 'Register X' }).click();
    await panel.getByLabel('Register X').fill('$1ff');
    await panel.getByLabel('Register X').press('Enter');
    await expect(panel.getByLabel('Register X')).toHaveAttribute('aria-invalid', 'true');
    await panel.getByLabel('Register X').fill('$02');
    await panel.getByLabel('Register X').press('Enter');
    await expect(regs.locator('td[title^="X = "]')).toContainText('$02');
    await expect(regs.locator('td[title^="X = "]')).toHaveClass(/\bchg\b/);
    // a flag by a click
    const carry = panel.getByRole('button', { name: 'Flag C' });
    await expect(carry).toHaveAttribute('aria-pressed', 'false');
    await carry.click();
    await expect(carry).toHaveAttribute('aria-pressed', 'true');
    // the watched byte, and memory by its name
    const watch = panel.getByRole('table', { name: 'Watch' }).locator('tr', { hasText: '$0821' });
    await panel.getByRole('button', { name: 'The byte at $0821' }).click();
    await panel.getByLabel('The byte at $0821').fill('7f');
    await panel.getByLabel('The byte at $0821').press('Enter');
    await expect(watch).toContainText('7f');
    // (Change memory is folded away until its heading is clicked)
    const poke = panel.getByRole('form', { name: 'Change memory' });
    await expect(poke).toHaveCount(0);
    await panel.getByRole('button', { name: 'Change memory' }).click();
    await poke.getByLabel('Address to write at').fill('nowhere');
    await poke.getByLabel('Bytes to write').fill('01');
    await poke.getByRole('button', { name: 'Write' }).click();
    await expect(panel.getByRole('alert')).toContainText('The address is $hex, a number or a name');
    await poke.getByLabel('Address to write at').fill('var_0821');
    await poke.getByRole('button', { name: 'Write' }).click();
    await expect(watch).toContainText('01');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    // the PC moved to another instruction: it is the one that runs next (the live code's own menu, then the listing's)
    const liveCode = page.getByRole('region', { name: 'Live code' });
    const liveRow = (adr: string) => liveCode.locator('tr', { has: page.locator('.live-adr', { hasText: new RegExp(`^${adr}$`) }) });
    await liveRow('0818').locator('.live-text').click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu).toContainText('Live code at $0818');
    await expect(menu.getByRole('menuitem')).toHaveText([/^Breakpoint here \(\$0818\)/, /^Breakpoint with a condition…/, /^Run to here \(\$0818\)/, /^Set the PC here \(\$0818\)/, /^Show in the listing/, /^Show in Memory/,
      // (the line is the one selected: what it is saved as, spec 13.2c Spara markerad levande kod)
      /^Add the line to the re-assembler code library…/, /^Add the \d bytes? to the library as a table…/, /^Save the line as source \(\.asm\)…/, /^Save the line as shown, with addresses and bytes \(\.txt\)…/, /^Copy the line as source/, /^Copy the line as shown, with addresses and bytes/]);
    await menu.getByRole('menuitem', { name: /^Set the PC here \(\$0818\)/ }).click();
    await expect(liveCode.locator('tr.at-pc .live-adr')).toHaveText('0818');
    await expect(pcAdr(page)).toHaveText('0818');
    // (a line of data has no breakpoint and is not run to; Show in the listing shows the listing, the cursor there)
    await liveRow('0821').locator('.live-text').click({ button: 'right' });
    await expect(menu.getByRole('menuitem')).toHaveText([/^Show in the listing/, /^Show in Memory/, /^Add the line to the re-assembler code library…/, /^Add the \d bytes? to the library as a table…/, /^Save the line as source/, /^Save the line as shown/, /^Copy the line as source/, /^Copy the line as shown/]);
    await menu.getByRole('menuitem', { name: /^Show in the listing/ }).click();
    await expect(liveCode.getByRole('radio', { name: 'LISTING' })).toBeChecked();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0821');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0816$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Set the PC here ($0816)');
    await expect(pcAdr(page)).toHaveText('0816');
    await expect(status).toContainText('$0816');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0818');
    // the Trace tab (under the bottom panel's Debugger tab): the two instructions that ran, with the registers each
    // was about to run with
    await page.getByRole('tab', { name: /^Debugger/ }).click();
    const trace = page.getByRole('tab', { name: /^Trace/ });
    await expect(trace.locator('.count')).toHaveText('2');
    await trace.click();
    const rows = page.getByRole('table', { name: 'Trace of the run' }).locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('$080d');
    await expect(rows.nth(0)).toContainText('ldx #$00');
    await expect(rows.nth(1)).toContainText('$0816');
    await expect(rows.nth(1)).toContainText('lda #$41');
    // (X as it was set by hand, before the second instruction ran)
    await expect(rows.nth(1).locator('td').nth(4)).toHaveText('02');
    await shot(page, 'reasm-2c-trace');
    // a click on a line of the trace goes to it in the listing
    await rows.nth(0).click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('080d');
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
    // the trace stays until the next Debug
    await expect(rows).toHaveCount(2);
  });

  await test.step('a breakpoint with a condition stops only when it holds, or every n-th time; the breakpoint taken away takes its condition', async () => {
    const regs = panel.getByRole('table', { name: 'Registers' });
    const dialog = page.getByRole('dialog', { name: 'Breakpoint condition: $081d' });
    await goTo(page, '081d');
    await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^081d$/ }) }).click({ button: 'right' });
    await fromSubmenu(page, 'Block', 'Breakpoint with a condition…');
    // what cannot be read is said, and is not saved
    await dialog.getByLabel('Stop when').fill('x ==');
    await expect(dialog.getByRole('alert')).toHaveText('The condition ends where a value is expected');
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await dialog.getByLabel('Stop when').fill('x == 3');
    await expect(dialog).toContainText('Stops when x == 3.');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, 'A breakpoint at $081d stops Mimir\'s Debug when x == 3')).toBeVisible();
    await expect(listing(page).locator('.bp-tag')).toHaveText('break when x == 3');
    // the run passes it twice and stops the third time, X 3
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $081d (when x == 3)');
    await expect(regs.locator('td[title^="X = "]')).toContainText('$03');
    const breaks = panel.getByRole('table', { name: 'Breakpoints' }).locator('tr', { hasText: '$081d' });
    await expect(breaks).toContainText('when x == 3');
    await expect(breaks).toContainText('×1');
    await shot(page, 'reasm-2d-condition');
    // changed from the panel to every second time: a new run stops with X 2
    await panel.getByRole('button', { name: 'Condition of the breakpoint at $081d' }).click();
    await dialog.getByLabel('Stop when').fill('');
    await dialog.getByLabel('Every').fill('2');
    await expect(dialog).toContainText('Stops every 2nd time.');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(toast(page, 'The breakpoint at $081d stops Mimir\'s Debug every 2nd time')).toBeVisible();
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(pcAdr(page)).toHaveText('081d');
    await expect(regs.locator('td[title^="X = "]')).toContainText('$02');
    await expect(panel.getByRole('table', { name: 'Breakpoints' }).locator('tr', { hasText: '$081d' })).toContainText('×2');
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
    // F8 takes the breakpoint away, and its condition with it: set again, it is a plain one
    await goTo(page, '081d');
    await page.keyboard.press('F8');
    await expect(toast(page, 'Breakpoint $081d removed')).toBeVisible();
    await expect(listing(page).locator('.bp-tag')).toHaveCount(0);
    await page.keyboard.press('F8');
    await expect(listing(page).locator('.bp-tag')).toHaveText('break');
    await page.keyboard.press('F8');
    await expect(listing(page).locator('.bp-tag')).toHaveCount(0);
  });

  await test.step('in the source tab: the debugger\'s line and the breakpoints marked in the .asm, its panel beside the code, its keys in the code', async () => {
    await page.getByRole('tab', { name: /count\.asm/ }).click();
    const code = page.locator('.source .mon-host');
    // (the tab opens at the listing's cursor: the program's code is in view)
    await expect(code.locator('.view-lines')).toContainText(/ldx\s#\$00/);
    // Ctrl+F5 from the source tab starts it there: the tab stays, the line of the first instruction is marked
    await page.keyboard.press('Control+F5');
    await expect(status).toContainText('$080d');
    await expect(page.getByRole('tab', { name: /count\.asm/ })).toHaveAttribute('aria-selected', 'true');
    await expect(bar).toBeVisible();
    await expect(code.locator('.scr-pc-line')).toHaveCount(1);
    /** the text of the line the debugger's mark is on (Monaco draws the mark and the text apart: by their place) */
    const pcText = () => code.evaluate(el => {
      const mark = el.querySelector<HTMLElement>('.scr-pc-line')?.parentElement;
      const line = mark && [...el.querySelectorAll<HTMLElement>('.view-line')].find(l => l.style.top === mark.style.top);
      return (line?.textContent ?? '').replace(/ /g, ' ').trim();
    });
    await expect.poll(pcText).toMatch(/^ldx #\$00/);
    // F8 with the focus outside the code, then in it
    await page.keyboard.press('F8');
    await expect(status).toContainText('$080f');
    await expect.poll(pcText).toMatch(/^jsr sub_081c/);
    await code.locator('.view-lines').click();
    await page.keyboard.press('F8');
    await expect(status).toContainText('$081c');
    await expect.poll(pcText).toMatch(/^inx/);
    // Shift+F6 in the code: out of the routine
    await page.keyboard.press('Shift+F6');
    await expect(status).toContainText('$0812');
    await expect.poll(pcText).toMatch(/^cpx #\$03/);
    await shot(page, 'reasm-2e-source');
    // Ctrl+F8 in the code sets a breakpoint on the caret's line (the debugger's): its dot beside the line numbers
    await page.keyboard.press('Control+F8');
    await expect(toast(page, /^Breakpoint at \$0812/)).toBeVisible();
    await expect(code.locator('.mon-bp-gut')).toHaveCount(1);
    await page.keyboard.press('Control+Enter');
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $0812');
    await expect(code.locator('.scr-pc-line.scr-pc-bp')).toHaveCount(1);
    await page.keyboard.press('Control+F8');
    await expect(code.locator('.mon-bp-gut')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+F5');
    await expect(panel).toBeHidden();
    await expect(code.locator('.scr-pc-line')).toHaveCount(0);
    // not debugging, F8 in the code is the breakpoint's key, as in the listing
    await code.locator('.view-lines').click();
    await page.keyboard.press('F8');
    await expect(code.locator('.mon-bp-gut')).toHaveCount(1);
    await page.keyboard.press('F8');
    await expect(code.locator('.mon-bp-gut')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Listing' }).click();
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
    // the row is too narrow for the panel and the screen beside the listing: they are tabs, the panel first
    const tabs = page.getByRole('tablist', { name: 'Beside the listing' });
    const regsTab = tabs.getByRole('tab', { name: 'Registers' }), screenTab = tabs.getByRole('tab', { name: 'C64 screen' });
    const screen = page.getByRole('region', { name: 'C64 screen' });
    await expect(regsTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toBeVisible();
    await expect(screen).toBeHidden();
    await screenTab.click();
    await expect(screenTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toBeHidden();
    await expect(screen.getByRole('img')).toBeVisible();
    await expect(page.getByLabel('Text on the C64 screen')).toContainText('READY.');
    // (what the PC's keys are on it is picked in its head, all of which is in view)
    await expect(screen.getByLabel('Keys on the C64 screen')).toBeVisible();
    await expect(screen.getByRole('button', { name: 'Close the C64 screen' })).toBeVisible();
    expect(await screen.locator('.c64s-head').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await shot(page, 'reasm-3a-screen-tab');
    // the arrow keys go from one tab to the other
    await page.keyboard.press('ArrowLeft');
    await expect(regsTab).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(screenTab).toBeFocused();
    await expect(screen).toBeVisible();
    // a window wide enough has the two beside each other, and no tabs
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 920));
    await expect(tabs).toBeHidden();
    await expect(panel).toBeVisible();
    await expect(screen).toBeVisible();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 920));
    await expect(tabs).toBeVisible();
    await expect(panel).toBeHidden();
    // on to the JSR into the KERNAL, and into it: no line of the listing, the JSR's is marked
    await goTo(page, '0818');
    await page.keyboard.press('Control+F8');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText('Stopped at the breakpoint on the instruction at $0818', { timeout: 15_000 });
    // (a run in the C64's own time that stops shows the panel)
    await expect(regsTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Control+F8');
    await page.getByRole('button', { name: /^Step/ }).click();
    await expect(status).toContainText(/^At CHROUT \(\$ffd2\) in the KERNAL, inside the JSR at .*\$0818/);
    await expect(where).toHaveText(/ROM\s*\$ffd2\s*KERNAL/);
    await expect(pcRow(page)).toHaveCount(0);
    await expect(listing(page).locator('.row.at-call .adr')).toHaveText('0818');
    await shot(page, 'reasm-3-c64');
    // Out: back in the program after the JSR, the letter on the C64's screen
    await page.getByRole('button', { name: /^Out\b/ }).click();
    await expect(pcAdr(page)).toHaveText('081b', { timeout: 15_000 });
    await expect(page.getByLabel('Text on the C64 screen')).toContainText('A');
    // on: back in BASIC, which says READY again; Pause, then Stop
    await page.getByRole('button', { name: /^Continue/ }).click();
    // (running in the C64's own time, its screen is what is shown; stopped, the panel again)
    await expect(screenTab).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByRole('img')).toBeVisible();
    await expect.poll(async () => ((await page.getByLabel('Text on the C64 screen').textContent()) ?? '').split('READY.').length - 1, { timeout: 15_000 }).toBe(2);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(regsTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toBeVisible();
    // Raster time: at READY the KERNAL's own interrupt comes every frame, with no code of the program in it
    await page.getByRole('tab', { name: /^Debugger/ }).click();
    await page.getByRole('tab', { name: /^Raster time/ }).click();
    const irqs = page.getByRole('table', { name: 'Interrupts' });
    await expect(irqs.locator('tbody tr')).toHaveCount(1);
    await expect(irqs).toContainText('the ROM\'s');
    await expect(page.getByRole('region', { name: 'Raster time' }).getByRole('status')).toContainText('Stopped');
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
  await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
  await expect(page.getByRole('region', { name: 'C64 screen' }).getByRole('img')).toBeVisible();
  await expect(page.getByLabel('Text on the C64 screen')).not.toContainText('READY.');
  // Raster view: the beam where the snapshot's C64 had it, on the line $D012 and bit 7 of $D011 read
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const beam = screen.getByRole('group', { name: /^Raster beam\./ });
  await expect(beam).toHaveCount(0);
  await screenView(screen, 'Raster view', true);
  // (the narrow column's head has its icon for the switches, Views, and its last button is not cut off)
  await expect(screen.getByRole('button', { name: 'Views', exact: true })).toBeVisible();
  // Sprites: a box round each sprite the snapshot's C64 drew, its number in the corner
  await screenView(screen, 'Sprite view', true);
  await expect(screen.getByRole('group', { name: /^Sprites on the picture \(.*\): (none shown|\d+ shown, sprites? [\d ×,]+)$/ })).toBeAttached();
  // (and the CPU speed choice is there, at the C64's own speed)
  await expect(screen.getByRole('combobox', { name: 'CPU speed' })).toHaveValue('1');
  // (its words whole in this narrow head: "CPU 100%" alone would read as the CPU's load)
  await expect(screen.locator('.c64s-spd .lbl')).toBeVisible();
  await expect(screen.locator('.c64s-spd .lbl')).toHaveText('CPU speed');
  const head = await screen.locator('.c64s-head').boundingBox(), close = await screen.getByRole('button', { name: 'Close the C64 screen' }).boundingBox();
  expect(close!.x + close!.width).toBeLessThanOrEqual(head!.x + head!.width);
  const [, line, cycle] = /Stopped on raster line (\d+), cycle (\d+)/.exec((await screen.textContent()) ?? '')!;
  const n = Number(line);
  await expect(beam).toHaveAttribute('aria-label', new RegExp(`^Raster beam\\. Line ${n}: \\$D012 \\$${(n & 0xff).toString(16).toUpperCase().padStart(2, '0')}, \\$D011 bit 7 ${n >> 8} · cycle ${cycle}(,|$)`));
  const beamWas = await beam.getAttribute('aria-label');
  // the second line: the demo's raster interrupt, enabled, on a line the picture shows
  const irq = screen.getByRole('group', { name: /^Raster IRQ line\./ });
  const [, irqLine, irqLo, irqHi] = /^Raster IRQ line\. IRQ line (\d+): \$D012 \$([0-9A-F]{2}), \$D011 bit 7 ([01]) · raster IRQ on$/.exec((await irq.getAttribute('aria-label')) ?? '')!;
  expect(Number(irqLine)).toBe(parseInt(irqLo, 16) + 256 * Number(irqHi));
  expect(Number(irqLine)).toBeGreaterThanOrEqual(16);
  await page.keyboard.press('F8');
  await expect(pcAdr(page)).not.toHaveText('08c7');
  await expect(beam).not.toHaveAttribute('aria-label', beamWas!);
  await shot(page, 'reasm-5-snapshot');
  // on in the C64's own time: its raster interrupts go on; Pause stops it somewhere, Stop ends it
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  // (the screen is shown while it runs; the panel's tab has the count of what ran)
  await expect(panel).toBeHidden();
  // (the beam shown as each frame is: it moves as the C64 runs)
  await expect.poll(async () => new Set(await Promise.all([0, 1, 2, 3, 4].map(async k => { await page.waitForTimeout(k * 60); return beam.getAttribute('aria-label'); }))).size, { timeout: 15_000 }).toBeGreaterThan(1);
  await page.getByRole('tab', { name: 'Registers', exact: true }).click();
  await expect(panel.locator('.dbg-count')).toContainText(/\d{2},\d{3} instructions/, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  // stopped: Shift+click on a line of the picture runs on to that raster line, the beam then on it
  await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
  // (the picture's box as it stays: the tab has just opened, and its first frame is not fitted to the column yet)
  const pic = await settledBox(screen.getByRole('img')), at = [pic.x + pic.width / 2, pic.y + (200 - 16 + 0.5) * pic.width / 384] as const;
  // (the line the aim shows under the pointer: a C64 line can be less than a pixel)
  await page.mouse.move(...at);
  const aim = screen.getByRole('group', { name: /^Shift\+click: run to raster line/ });
  await expect(aim).toBeVisible();
  const hit = Number(/line (\d+)/.exec((await aim.getAttribute('aria-label'))!)![1]);
  expect(Math.abs(hit - 200)).toBeLessThanOrEqual(1);
  await page.keyboard.down('Shift');
  await page.mouse.click(...at);
  await page.keyboard.up('Shift');
  await expect(beam).toHaveAttribute('aria-label', new RegExp(`^Raster beam\\. Line ${hit}: \\$D012 \\$${hit.toString(16).toUpperCase()}, \\$D011 bit 7 0 · cycle \\d+`));
  await expect(screen).toContainText(`Stopped on raster line ${hit}, cycle`);
  // (what the VIC took of each line: the strip at the picture's left edge, and the line under the pointer says it)
  await expect(screen.getByRole('group', { name: /^Cycles the VIC took, line by line .*: \d+ bad lines?, sprite fetches on \d+ lines?, the CPU waited [\d,]+ cycles in the frame$/ })).toBeAttached();
  // (the program's writes to the VIC as dots, Writes on with Raster)
  expect(await screenView(screen, 'Register writes')).toBe(true);
  await expect(screen.getByRole('group', { name: /^Writes to the VIC in the frame .*: \d+/ })).toBeAttached();
  // (the pointer went to Views in the head: back on the line)
  await page.mouse.move(...at);
  // (what the VIC took of it, then what it shows on it: the border, idle state or a mode with its row)
  await expect(aim).toHaveAttribute('aria-label', / · (the VIC took no cycles: the CPU had all 63|.*BA low in cycles? [\d–, ]+, \d+ cycles? · the CPU waited \d+ of 63)( \(the frame before\))? · ((Upper|Lower) border: no graphics|(Border opened, idle|Idle) state: no row of the screen|(Border opened · )?(Text|Multicolour text|Bitmap|Multicolour bitmap|Extended colour text|Invalid mode \(ECM with BMM or MCM\): black) · (character row \d+|VC \$[0-9A-F]{3}, not at a row's start), pixel row [0-7] · screen \$[0-9A-F]{4}-)/);
  await expect(aim.locator('.c64s-raster-gfx')).toBeVisible();
  // a click there: the VIC's registers on the line (past the beam's cycle: as they are now), $D012 reading the line;
  // they stay as the debugger steps, each stop's, and Esc closes them
  await page.mouse.click(...at);
  const regsBox = page.getByRole('dialog', { name: new RegExp(`^VIC registers at raster line ${hit}, cycle \\d+$`) });
  await expect(regsBox).toBeVisible();
  await expect(regsBox.getByRole('group', { name: /^The VIC's registers/ }).getByRole('button')).toHaveCount(48);
  await expect(regsBox.getByRole('button', { name: /^\$D012 / })).toHaveAttribute('aria-label', new RegExp(`^\\$D012 [^:]+: \\$${(hit & 0xff).toString(16).toUpperCase().padStart(2, '0')}`));
  await expect(regsBox.getByLabel('What the registers set there')).toHaveText(/^(Text|Multicolour text|Bitmap|Multicolour bitmap|Extended colour text|Invalid mode .*) · screen \$[0-9A-F]{4} · .* · bank [0-3] · /);
  // (a step with the Step button: F8 typed on the C64's screen goes to the C64's keyboard. The snapshot's loop at $0863
  // jumps to itself: the beam moves on)
  const beamThen = await beam.getAttribute('aria-label');
  await bar.getByRole('button', { name: /^Step\b/ }).click();
  await expect(beam).not.toHaveAttribute('aria-label', beamThen!);
  await expect(regsBox).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(regsBox).toHaveCount(0);
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(toast(page, /^Debugging stopped\. Stopped at \$/)).toBeVisible();
});

test('a debugger\'s run shows what the listing does not have: data that ran is marked as code, code the program copied is relocated, code it made is said', async ({ app, page, workDir }) => {
  // 10 SYS2061: a routine called (marked as bytes below), ten bytes copied to $c000 and run there, eight NOPs and an RTS
  // made at $c100 and run
  //   080d jsr $0831 / 0810 ldx #9 / 0812 lda $0835,x / 0815 sta $c000,x / 0818 dex / 0819 bpl $0812 / 081b jsr $c000
  //   081e ldx #7 / 0820 lda #$ea / 0822 sta $c100,x / 0825 dex / 0826 bpl $0822 / 0828 lda #$60 / 082a sta $c108
  //   082d jsr $c100 / 0830 rts / 0831 inc $c200 / 0834 rts / 0835 inc $c201 / inc $c202 / inc $c203 / rts
  const prg = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0x20, 0x31, 0x08, 0xa2, 0x09, 0xbd, 0x35, 0x08, 0x9d, 0x00, 0xc0, 0xca, 0x10, 0xf7, 0x20, 0x00, 0xc0,
    0xa2, 0x07, 0xa9, 0xea, 0x9d, 0x00, 0xc1, 0xca, 0x10, 0xfa, 0xa9, 0x60, 0x8d, 0x08, 0xc1, 0x20, 0x00, 0xc1, 0x60,
    0xee, 0x00, 0xc2, 0x60,
    0xee, 0x01, 0xc2, 0xee, 0x02, 0xc2, 0xee, 0x03, 0xc2, 0x60];
  const file = join(workDir, 'run.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded run.prg at $0801')).toBeVisible();
  await waitForListing(page);
  // the routine at $0831 as bytes: the listing has no instruction there any more
  await goTo(page, '0831');
  await page.keyboard.press('d');
  await expect(listing(page).locator('.row.k-dat', { has: page.locator('.adr', { hasText: /^0831$/ }) })).toHaveCount(1);
  const tab = page.getByRole('tab', { name: /^Debug run/ });
  await expect(tab).toHaveCount(0);

  await test.step('the run to its end: the Debug run tab comes forward with what ran that the listing does not have', async () => {
    await runsIn(page, /memory only/);
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(toast(page, /^Returned with an RTS/)).toBeVisible();
    await expect(toast(page, 'The run showed 3 things the listing does not have as code: the Debug run tab lists them')).toBeVisible();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab.locator('.count')).toHaveText('3');
    const rows = page.getByRole('table', { name: 'Findings of the debugger\'s run' }).locator('tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('$0831–$0834');
    await expect(rows.nth(0)).toContainText('Code: the listing has it as');
    await expect(rows.nth(1)).toContainText('$c000–$c009');
    await expect(rows.nth(1)).toContainText('Code the program copied there: the bytes the file has at $0835–$083e');
    await expect(rows.nth(2)).toContainText('$c100–$c108');
    await expect(rows.nth(2)).toContainText('Code the program made');
    await shot(page, 'reasm-6-findings');
    // Profile: where the time went, by routine and by instruction (an instruction is its address); a click goes there
    await page.getByRole('tab', { name: /^Profile/ }).click();
    const profile = page.getByRole('region', { name: 'Profile' });
    await expect(profile.getByRole('status')).toContainText(/^Stopped · \d+ cycles$/);
    await expect(profile.getByRole('table', { name: 'Routines' })).toContainText('start');
    const lines = profile.getByRole('table', { name: 'Lines' });
    await expect(lines.locator('thead')).toContainText('Instruction');
    await expect(lines.locator('tr', { hasText: '$0812' })).toContainText('lda');
    await lines.getByRole('button', { name: '$0812' }).click();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('0812');
    await shot(page, 'reasm-6b-profile');
    await tab.click();
    await expect(rows).toHaveCount(3);
  });

  await test.step('Mark as code: the listing has the routine again, and the finding is gone', async () => {
    const rows = page.getByRole('table', { name: 'Findings of the debugger\'s run' }).locator('tbody tr');
    await rows.nth(0).getByRole('button', { name: 'Mark as code' }).click();
    await expect(rows).toHaveCount(2);
    await expect(tab.locator('.count')).toHaveText('2');
    await expect(listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0831$/ }) })).toContainText('inc');
  });

  await test.step('Relocate…: the dialog has where the bytes are loaded and where they ran; relocated, the finding is gone', async () => {
    const rows = page.getByRole('table', { name: 'Findings of the debugger\'s run' }).locator('tbody tr');
    await rows.nth(0).getByRole('button', { name: 'Relocate…' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Start (loaded at)')).toHaveValue(/0835/);
    await expect(dialog.getByLabel('End (included)')).toHaveValue(/083e/);
    await expect(dialog.getByLabel('Runs at')).toHaveValue(/c000/i);
    await dialog.getByRole('button', { name: 'Relocate', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, /^\$0835–\$083e runs at \$c000–\$c009/)).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText('Code the program made');
    // the code it made is in no file: nothing to do about it once the run is over
    await expect(rows.nth(0).getByRole('button')).toHaveCount(0);
  });

  await test.step('a new Debug starts the findings anew, and they come as the run stops', async () => {
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(tab.locator('.count')).toHaveText('0');
    await page.keyboard.press('Control+Shift+F5');
    await expect(toast(page, 'Debugging stopped')).toBeVisible();
  });

  await test.step('Stop when it jumps into code it wrote: at the copied code, then at the code it made, whose memory opens as a project of its own', async () => {
    const panel = page.getByRole('complementary', { name: 'Debugger' });
    const bar = page.getByRole('group', { name: 'Debugging' });
    await runsIn(page, /Stop when it jumps into code it wrote/);
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(bar).toContainText('It stops where it jumps into code the program wrote');
    await page.getByRole('button', { name: /^Continue/ }).click();
    // the JSR into the ten bytes it copied to $c000 (the listing has them there since they were relocated)
    await expect(panel).toContainText(/Stopped where the run jumped into code the program wrote: .*\$c000.*, from .*\$081b/);
    await expect(pcAdr(page)).toHaveText('c000');
    const wrote = panel.getByRole('group', { name: 'Code the program wrote' });
    await expect(wrote).toContainText('$c000-$c009');
    await expect(wrote).toContainText('10 bytes');
    // on: what was written so far is known, the next hand-over is the code it made at $c100
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(panel).toContainText(/Stopped where the run jumped into code the program wrote: \$c100, from .*\$082d/);
    await expect(wrote).toContainText('$c100-$c108');
    await shot(page, 'reasm-7-written');
    await wrote.getByRole('button', { name: 'Open as a new project' }).click();
    // (the work has changes in no project: Mimir asks before another program takes its place)
    await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await expect(toast(page, /the memory the debugged run wrote, which it jumped into at \$c100\) opened as a new project/)).toBeVisible();
    await expect(panel).toBeHidden();
    await waitForListing(page);
    // the project is the nine bytes, read as code from where the run jumped to
    await expect(listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^c100$/ }) })).toContainText('nop');
    await expect(listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^c108$/ }) })).toContainText('rts');
  });
});

test('a joystick and a tape in the debugger\'s whole C64: the arrow keys and Right Ctrl are the joystick the program reads, the mounted tape is in the datasette', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  // 10 SYS2061: the joystick in port 2 read for ever into the byte after the code
  //   080d sei / 080e lda $dc00 / 0811 and #$1f / 0813 sta $0819 / 0816 jmp $080e / 0819 .byte 0
  const prg = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0x78, 0xad, 0x00, 0xdc, 0x29, 0x1f, 0x8d, 0x19, 0x08, 0x4c, 0x0e, 0x08, 0x00];
  const file = join(workDir, 'joy.prg');
  writeFileSync(file, Uint8Array.from(prg));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded joy.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  // the byte it stores what it reads in: watched, so that the panel has its value as the run goes on
  await goTo(page, '0819');
  await page.keyboard.press('Shift+F8');
  await expect(toast(page, /^\$0819 is watched/)).toBeVisible();
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
  const watch = panel.getByRole('table', { name: 'Watch' }).locator('tr', { hasText: '$0819' });

  await test.step('Joystick 2: the keys held are the switches the program reads at $dc00', async () => {
    // (what the PC's keys are is picked in the head of the C64's screen; a window wide enough for the panel and the
    // screen beside each other, so that the watch is read while the keys are held on the screen)
    await expect(bar.getByLabel('Keys on the C64 screen')).toHaveCount(0);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 920));
    await expect(page.getByRole('tablist', { name: 'Beside the listing' })).toBeHidden();
    const keys = page.getByRole('region', { name: 'C64 screen' }).getByLabel('Keys on the C64 screen');
    await expect(keys).toHaveValue('0');
    await keys.selectOption('2');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(watch).toContainText('1f');
    await page.getByRole('region', { name: 'C64 screen' }).getByLabel('The C64: keys typed here go to its keyboard').click();
    await page.keyboard.down('ArrowUp');
    await expect(watch).toContainText('1e');
    await page.keyboard.down('ControlRight');
    await expect(watch).toContainText('0e');
    await page.keyboard.up('ArrowUp');
    await expect(watch).toContainText('0f');
    await page.keyboard.up('ControlRight');
    await expect(watch).toContainText('1f');
    // the keyboard only: the arrow keys are the C64's cursor keys again, and the joystick's switches are open
    await keys.selectOption('0');
    await page.getByRole('region', { name: 'C64 screen' }).getByLabel('The C64: keys typed here go to its keyboard').click();
    await page.keyboard.down('ControlRight');
    await expect(watch).toContainText('1f');
    await page.keyboard.up('ControlRight');
    await shot(page, 'reasm-8-joystick');
    await page.getByRole('button', { name: 'Pause' }).click();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1480, 920));
  });

  await test.step('a tape inserted is in the datasette, PLAY down, when the next Debug starts', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/loader-start-demo.tap')] });
    await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
    await expect(toast(page, /^Inserted loader-start-demo\.tap/)).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY, the tape in the datasette with PLAY down', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });
});

/** A Magic Desk cartridge of three banks of 8 KB. Bank 0 is started by the KERNAL (CBM80): it copies a routine to
 *  $0340 that shows bank 2, calls that bank's routine at $8003, shows bank 0 again and comes back to count the border
 *    8009 sei / 800a ldx #$ff / 800c txs / 800d ldx #13 / 800f lda $801d,x / 8012 sta $0340,x / 8015 dex / 8016 bpl $800f
 *    8018 lda #2 / 801a jmp $0340
 *    801d sta $de00 / 8020 jsr $8003 / 8023 lda #0 / 8025 sta $de00 / 8028 jmp $802b   (the routine copied)
 *    802b inc $d020 / 802e jmp $802e
 *  Banks 1 and 2: three bytes of data, then 8003 lda #mark / 8005 sta $0401 / 8008 rts */
const cartridge = (): Uint8Array => {
  const bank0 = [0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30,
    0x78, 0xa2, 0xff, 0x9a, 0xa2, 0x0d, 0xbd, 0x1d, 0x80, 0x9d, 0x40, 0x03, 0xca, 0x10, 0xf7, 0xa9, 0x02, 0x4c, 0x40, 0x03,
    0x8d, 0x00, 0xde, 0x20, 0x03, 0x80, 0xa9, 0x00, 0x8d, 0x00, 0xde, 0x4c, 0x2b, 0x80,
    0xee, 0x20, 0xd0, 0x4c, 0x2e, 0x80];
  const other = (mark: number) => [0x01, 0x01, 0x01, 0xa9, mark, 0x8d, 0x01, 0x04, 0x60];
  const banks = [bank0, other(0x11), other(0x22)];
  const out = new Uint8Array(0x40 + banks.length * (0x10 + 0x2000)).fill(0xff);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  out.fill(0, 0, 0x40);
  // the header: the signature, its length, version 1.0, hardware type 19 (Magic Desk), EXROM low and GAME high (8K)
  text(0, 'C64 CARTRIDGE   '); out[0x13] = 0x40; out[0x14] = 1; out[0x17] = 19; out[0x18] = 0; out[0x19] = 1; text(0x20, 'BANKS');
  banks.forEach((b, i) => {
    const p = 0x40 + i * 0x2010;
    out.fill(0, p, p + 0x10);
    // a CHIP packet: its length, a ROM, the bank, loaded at $8000, 8 KB
    text(p, 'CHIP'); out[p + 6] = 0x20; out[p + 7] = 0x10; out[p + 11] = i; out[p + 12] = 0x80; out[p + 14] = 0x20;
    out.set(b, p + 0x10);
  });
  return out;
};

test('a cartridge debugged in Mimir: the whole C64 from its reset with the cartridge in its port, the listing at the bank the code runs in, a breakpoint in another bank', async ({ app, page, workDir }) => {
  const file = join(workDir, 'banks.crt');
  writeFileSync(file, cartridge());
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, /^Opened the cartridge banks\.crt: Magic Desk/)).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const status = panel.getByRole('status');
  const tab = page.getByRole('tab', { name: /^Debugger/ });

  await test.step('Debug: the C64 starts from its reset and stands at the cartridge\'s first instruction, in bank 0', async () => {
    // (what Debug runs in is not asked for: a cartridge runs in the whole C64)
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await expect(page.getByRole('menu')).toContainText('A cartridge runs in the whole C64, from its reset');
    await expect(page.getByRole('menuitemcheckbox', { name: /memory only/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(bar).toContainText('the whole C64 from its reset, the cartridge in its expansion port', { timeout: 30_000 });
    await expect(pcAdr(page)).toContainText('8009');
    await expect(status).toContainText('0:$8009');
    await expect(status).toContainText('the cartridge shows bank 0, 8K mode');
    // (a Magic Desk is no freezer: the bar has no freeze button)
    await expect(bar.getByRole('button', { name: 'Freeze' })).toHaveCount(0);
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toContainText('800a');
    await shot(page, 'reasm-cart-1-start');
  });

  await test.step('Continue, then Pause: it ran through the routine in RAM and bank 2, and what ran that the listing has as data is a finding at its bank address', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.waitForTimeout(400);
    await bar.getByRole('button', { name: 'Pause' }).click();
    // (it hangs in bank 0's last jump, which nothing in the listing's code goes to: only the copy in RAM does)
    await expect(status).toContainText('802e');
    await expect(status).toContainText('the cartridge shows bank 0');
    await bar.getByRole('button', { name: '3 findings' }).click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const rows = page.getByRole('table', { name: 'Findings of the debugger\'s run' }).locator('tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('$0340–$034d');
    await expect(rows.nth(0)).toContainText('Code the program copied there: the bytes the file has at 0:$801d–$802a');
    await expect(rows.nth(1)).toContainText('0:$802b–$8030');
    await expect(rows.nth(2)).toContainText('2:$8003–$8008');
    await expect(rows.nth(2)).toContainText('Code: the listing has it as');
    await shot(page, 'reasm-cart-2-findings');
    // marked as code, bank 2's routine is instructions in the listing, at its bank address
    await rows.nth(2).getByRole('button', { name: 'Mark as code' }).click();
    await expect(rows).toHaveCount(2);
    await rows.nth(1).getByRole('button', { name: 'Mark as code' }).click();
    await expect(rows).toHaveCount(1);
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });

  await test.step('a breakpoint in bank 2 stops the next Debug there: the listing is at the bank\'s line, the panel says which bank is shown', async () => {
    await goTo(page, '2:8003');
    await expect(listing(page).locator('.row.cur')).toContainText('lda');
    await page.keyboard.press('F8');
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toContainText('8009', { timeout: 30_000 });
    await expect(panel.getByRole('table', { name: 'Breakpoints' })).toContainText('2:$8003');
    await page.keyboard.press('Control+Enter');
    await expect(status).toContainText('the cartridge shows bank 2, 8K mode');
    await expect(status).toContainText('2:$8003');
    await expect(pcRow(page)).toContainText('lda');
    await expect(pcRow(page)).toHaveClass(/at-pc-bp/);
    // (the next instructions are the bank's own: its lda, not bank 0's bytes at the address)
    await expect(panel).toContainText('lda #$22');
    await shot(page, 'reasm-cart-3-bank2');
    // the trace has the instructions at their places: the copy in RAM that called, then bank 2's
    await page.keyboard.press('F8');
    await expect(status).toContainText('2:$8005');
    await tab.click();
    await page.getByRole('tab', { name: /^Trace/ }).click();
    const trace = page.getByRole('table', { name: 'Trace of the run' });
    await expect(trace.locator('tr', { hasText: '2:$8003' })).toContainText('lda #$22');
    await expect(trace.locator('tr', { hasText: '$0343' })).toContainText('jsr');
    await shot(page, 'reasm-cart-4-trace');
    // Memory has what the CPU sees: bank 2's ROM at $8000, the routine copied to $0340
    await page.getByRole('tab', { name: 'Memory' }).click();
    await expect(page.locator('.gfxv-live')).toContainText('the cartridge\'s ROM where it is mapped');
    await shot(page, 'reasm-cart-5-memory');
    // the source tab shows bank 2's source, the line of the instruction that runs next marked in it
    await page.getByRole('tab', { name: /bank0\d.*\.asm/ }).click();
    const code = page.locator('.source .mon-host');
    await expect(code.locator('.scr-pc-line')).toHaveCount(1);
    await expect.poll(() => code.evaluate(el => {
      const mark = el.querySelector<HTMLElement>('.scr-pc-line')?.parentElement;
      const line = mark && [...el.querySelectorAll<HTMLElement>('.view-line')].find(l => l.style.top === mark.style.top);
      return (line?.textContent ?? '').trim();
    })).toMatch(/^sta\sSCREEN_RAM\+1/);
    await shot(page, 'reasm-cart-6-source');
    await page.getByRole('tab', { name: 'Listing' }).click();
    // out of the bank's routine: back in the copy in RAM, which the listing does not have
    await page.keyboard.press('Shift+F6');
    await expect(status).toContainText('$0346');
  });

  await test.step('Run to the cursor goes to an instruction of a bank: bank 0\'s, marked as code from the run', async () => {
    await goTo(page, '0:802b');
    await expect(listing(page).locator('.row.cur')).toContainText('inc');
    await page.keyboard.press('Control+F10');
    await expect(pcAdr(page)).toContainText('802b');
    await expect(status).toContainText('the cartridge shows bank 0');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });
});

/** An Action Replay of four banks of 8 KB (hardware type 1). Bank 0 starts (CBM80) and counts a byte of the screen:
 *    8009 sei / 800a inc $0400 / 800d jmp $800a
 *  Its NMI routine, where the vector at the bank's end says, is at $e300 in Ultimax mode (the bank's $8300): it ends
 *  the freeze
 *    e300 lda #$40 / e302 sta $de00 */
const freezer = (): Uint8Array => {
  const out = new Uint8Array(0x40 + 4 * (0x10 + 0x2000)).fill(0xff);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  out.fill(0, 0, 0x40);
  text(0, 'C64 CARTRIDGE   '); out[0x13] = 0x40; out[0x14] = 1; out[0x17] = 1; out[0x18] = 0; out[0x19] = 1; text(0x20, 'FREEZER');
  for (let i = 0; i < 4; i++) {
    const p = 0x40 + i * 0x2010;
    out.fill(0, p, p + 0x10);
    text(p, 'CHIP'); out[p + 6] = 0x20; out[p + 7] = 0x10; out[p + 11] = i; out[p + 12] = 0x80; out[p + 14] = 0x20;
  }
  const rom = 0x50;
  out.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30, 0x78, 0xee, 0x00, 0x04, 0x4c, 0x0a, 0x80], rom);
  out.set([0xa9, 0x40, 0x8d, 0x00, 0xde], rom + 0x300);
  out.set([0x00, 0xe3], rom + 0x1ffa);
  return out;
};

test('a freezer cartridge debugged in Mimir: the Freeze button has the cartridge take the machine in Ultimax mode, and its own software ends the freeze', async ({ app, page, workDir }) => {
  const file = join(workDir, 'freezer.crt');
  writeFileSync(file, freezer());
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await fromFileMenu(page, 'Open a cartridge (.crt)…');
  await expect(toast(page, /^Opened the cartridge freezer\.crt: Action Replay V5/)).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const status = panel.getByRole('status');

  await test.step('Debug: an Action Replay starts as an 8 KB cartridge, and the bar has its freeze button', async () => {
    await page.getByRole('group', { name: 'Debug in Mimir' }).getByRole('button', { name: /^Debug/ }).click();
    await expect(bar).toContainText('the whole C64 from its reset, the cartridge in its expansion port', { timeout: 30_000 });
    await expect(pcAdr(page)).toContainText('8009');
    await expect(status).toContainText('the cartridge shows bank 0, 8K mode');
    await expect(bar.getByRole('button', { name: 'Freeze' })).toBeVisible();
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toContainText('800a');
  });

  await test.step('Freeze: the next instruction that runs is followed by the cartridge\'s NMI routine, the bank at $e000 and its RAM at $8000', async () => {
    await bar.getByRole('button', { name: 'Freeze' }).click();
    await expect(toast(page, /^The freeze button is pressed: the CPU takes its NMI after the next instruction/)).toBeVisible();
    await page.keyboard.press('F8');
    // (the routine is the bank's $8300 in the listing; the CPU is at $e300)
    await expect(status).toContainText('8300');
    await expect(status).toContainText('the cartridge shows bank 0, Ultimax mode, its RAM at $8000, frozen');
    await expect(panel.getByRole('table', { name: 'Stack' })).toContainText('interrupt');
    await shot(page, 'reasm-freezer-1-frozen');
    // frozen, the button does nothing more
    await bar.getByRole('button', { name: 'Freeze' }).click();
    await expect(toast(page, 'The cartridge is frozen already: its own software ends the freeze')).toBeVisible();
  });

  await test.step('the cartridge\'s software ends the freeze with its register: an 8 KB cartridge again', async () => {
    await page.keyboard.press('F8');
    await page.keyboard.press('F8');
    await expect(status).toContainText('the cartridge shows bank 0, 8K mode');
    await expect(status).not.toContainText('frozen');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });
});

/** 10 SYS2061: the border's colour counted for ever
 *    080d inc $d020 / 0810 jmp $080d */
const BORDER = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08];

/** An Action Replay with a start menu (hardware type 1, four banks of 8 KB). Bank 0 starts (CBM80): it waits for F3
 *  (the keyboard's column 0, row 5), then switches itself off from RAM and resets the C64, as the real one's Normal
 *  reset:
 *    8009 sei / 800a lda #$ff / 800c sta $dc02 / 800f lda #$00 / 8011 sta $dc03
 *    8014 ldx #7 / 8016 lda $802e,x / 8019 sta $033c,x / 801c dex / 801d bpl $8016
 *    801f lda #$fe / 8021 sta $dc00 / 8024 lda $dc01 / 8027 and #$20 / 8029 bne $8024 / 802b jmp $033c
 *    802e lda #$06 / 8030 sta $de00 / 8033 jmp $fce2
 *  Its NMI routine, at $e300 in Ultimax mode, ends the freeze (lda #$40 / sta $de00) */
const menuFreezer = (): Uint8Array => {
  const out = new Uint8Array(0x40 + 4 * (0x10 + 0x2000)).fill(0xff);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  out.fill(0, 0, 0x40);
  text(0, 'C64 CARTRIDGE   '); out[0x13] = 0x40; out[0x14] = 1; out[0x17] = 1; out[0x18] = 0; out[0x19] = 1; text(0x20, 'MENU');
  for (let i = 0; i < 4; i++) {
    const p = 0x40 + i * 0x2010;
    out.fill(0, p, p + 0x10);
    text(p, 'CHIP'); out[p + 6] = 0x20; out[p + 7] = 0x10; out[p + 11] = i; out[p + 12] = 0x80; out[p + 14] = 0x20;
  }
  const rom = 0x50;
  out.set([0x09, 0x80, 0x09, 0x80, 0xc3, 0xc2, 0xcd, 0x38, 0x30,
    0x78, 0xa9, 0xff, 0x8d, 0x02, 0xdc, 0xa9, 0x00, 0x8d, 0x03, 0xdc,
    0xa2, 0x07, 0xbd, 0x2e, 0x80, 0x9d, 0x3c, 0x03, 0xca, 0x10, 0xf7,
    0xa9, 0xfe, 0x8d, 0x00, 0xdc, 0xad, 0x01, 0xdc, 0x29, 0x20, 0xd0, 0xf9, 0x4c, 0x3c, 0x03,
    0xa9, 0x06, 0x8d, 0x00, 0xde, 0x4c, 0xe2, 0xfc], rom);
  out.set([0xa9, 0x40, 0x8d, 0x00, 0xde], rom + 0x300);
  out.set([0x00, 0xe3], rom + 0x1ffa);
  return out;
};

test('a cartridge attached to Mimir\'s C64 in the C64 screen\'s head: the whole C64 is taken past the cartridge\'s start menu to READY and the program started there, its freeze button takes the machine, the start can be left to the cartridge, and detached the program starts with nothing in the port', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const prg = join(workDir, 'border.prg'), crt = join(workDir, 'freezer.crt'), stuck = join(workDir, 'stuck.crt');
  writeFileSync(prg, Uint8Array.from(BORDER));
  writeFileSync(crt, menuFreezer());
  // (one that never gets to READY: it counts a byte of the screen for ever)
  writeFileSync(stuck, freezer());
  await waitForListing(page);
  await stubDialogs(app, { open: [prg] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded border.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('VIC_BORDER_COLOR');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const status = panel.getByRole('status');
  const where = bar.getByRole('group', { name: 'Where the run is' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const cartBtn = screen.getByRole('button', { name: 'Cartridge', exact: true }), cartMenu = page.getByRole('menu', { name: 'Cartridge in the expansion port' });
  const start = await openSection(page, 'Program start');
  const name = 'Action Replay V5 (freezer.crt)', nameRe = name.replace(/[()]/g, '\\$&');
  const tick = cartMenu.getByRole('menuitemcheckbox', { name: 'Start the program at READY' });

  await test.step('with nothing attached the program starts with RUN, and the screen\'s head has the Cartridge button with an empty port', async () => {
    await expect(start.locator('.start-mimir')).toContainText('types RUN at READY');
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await expect(cartBtn).not.toHaveClass(/\bon\b/);
    await cartBtn.click();
    await expect(cartMenu).toContainText('Expansion port: empty');
    await expect(cartMenu.getByRole('menuitem')).toHaveText(['Attach a cartridge… (.crt)']);
    await expect(tick).toHaveAttribute('aria-checked', 'true');
  });

  await test.step('Attach: the run starts anew, the cartridge taken past its start menu to READY and the program started there with RUN', async () => {
    await stubDialogs(app, { open: [crt] });
    await cartMenu.getByRole('menuitem', { name: 'Attach a cartridge… (.crt)' }).click();
    await expect(toast(page, new RegExp(`^Attached ${nameRe}: Mimir's whole C64 is switched on with it in its expansion port and taken to READY, past the cartridge's start menu, where the program is started as before`))).toBeVisible();
    await expect(bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
    // (it goes on in the C64's time: the program's loop, as with nothing in the port)
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(cartBtn).toHaveClass(/\bon\b/);
    await expect(start.locator('.start-mimir')).toContainText(`Mimir's C64 is switched on with ${name} attached and gets it to READY, past the cartridge's start menu; there it puts it in memory as LOAD leaves it and types RUN at READY`);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(where).toHaveText(/LISTING\s*\$08(0d|10)/);
    await shot(page, 'reasm-attach-1-program');
  });

  await test.step('its menu has the freeze button: the cartridge takes the machine from the program at the next instruction', async () => {
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await cartBtn.click();
    await expect(cartMenu).toContainText(`Expansion port: ${name}`);
    await expect(cartMenu.getByRole('menuitem')).toHaveText(['Freeze: press its button', 'Attach another cartridge… (.crt)', 'Detach it']);
    await expect(tick).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'reasm-attach-2-menu');
    await cartMenu.getByRole('menuitem', { name: 'Freeze: press its button' }).click();
    await expect(toast(page, /^The freeze button is pressed: the CPU takes its NMI after the next instruction/)).toBeVisible();
    await expect(cartMenu).toBeHidden();
    await page.keyboard.press('F8');
    // the cartridge's ROM is not the listing's: the place is the machine's
    await expect(where).toHaveText(/ROM\s*\$e300\s*the cartridge attached/);
    await page.getByRole('tab', { name: 'Registers', exact: true }).click();
    await expect(status).toContainText(`the cartridge attached (${name})`);
    await expect(status).toContainText('Ultimax mode, its RAM at $8000, frozen');
    // (the debugger's bar has the button too)
    await expect(bar.getByRole('button', { name: 'Freeze' })).toBeVisible();
  });

  await test.step('the start left to the cartridge: the run starts anew from the cartridge\'s reset, which waits in its menu with the program in memory', async () => {
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await cartBtn.click();
    await tick.click();
    await expect(toast(page, `The start is left to ${name}: the C64 starts from the cartridge's reset with the program in memory, and nothing is typed (the cartridge's own menu, its fast loader)`)).toBeVisible();
    await expect(bar).toContainText(`the whole C64 from the reset of ${name}, attached to the C64 with the start left to it: the program in memory and nothing typed`, { timeout: 30_000 });
    await expect(start.locator('.start-mimir')).toContainText(`Mimir's C64 is switched on with ${name} attached and the program in memory, and starts from the cartridge's reset: nothing is typed`);
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.getByRole('button', { name: 'Pause' }).click();
    // (its loop that reads the keyboard)
    await expect(where).toHaveText(/ROM\s*\$80(24|27|29)\s*the cartridge attached/);
    await page.getByRole('tab', { name: 'Registers', exact: true }).click();
    await expect(status).toContainText('the cartridge shows bank 0, 8K mode');
    await expect(page.getByRole('region', { name: 'Live code' })).toContainText('lda CIA1_PRB');
    await shot(page, 'reasm-attach-3-own');
    // ticked again: Mimir starts the program at READY
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await cartBtn.click();
    await expect(tick).toHaveAttribute('aria-checked', 'false');
    await tick.click();
    await expect(toast(page, `Mimir starts the program with ${name}: the C64 is taken to READY, past the cartridge's start menu, and the program is started there`)).toBeVisible();
    await expect(bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
  });

  await test.step('Detach: the run starts anew as the program starts with nothing in the port, and the cartridge can be put back', async () => {
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await cartBtn.click();
    await cartMenu.getByRole('menuitem', { name: 'Detach it' }).click();
    await expect(toast(page, `Detached ${name}: Mimir's C64 starts the program with nothing in its expansion port`)).toBeVisible();
    await expect(bar).not.toContainText('attached', { timeout: 30_000 });
    await expect(bar).toContainText('the whole C64: RUN typed at READY');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(where).toHaveText(/LISTING\s*\$08(0d|10)/);
    await expect(start.locator('.start-mimir')).toContainText('types RUN at READY');
    await expect(start.locator('.start-mimir')).not.toContainText('attached');
    // (the stop showed the registers)
    await page.getByRole('tab', { name: 'C64 screen', exact: true }).click();
    await expect(cartBtn).not.toHaveClass(/\bon\b/);
    await cartBtn.click();
    await expect(cartMenu.getByRole('menuitem')).toHaveText(['Attach a cartridge… (.crt)', `Attach ${name} again`]);
    await page.keyboard.press('Escape');
    await expect(cartMenu).toBeHidden();
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });

  await test.step('the menu beside Debug attaches it too: Debug then stands at the program\'s first instruction, and at the one asked for', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Start the program at READY (past the cartridge\'s start menu)' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitem', { name: `Attach ${name} again` }).click();
    await expect(toast(page, new RegExp(`^Attached ${nameRe}`))).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
    await expect(where).toHaveText(/LISTING\s*\$080d/);
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    // (the menu's ticked item detaches the cartridge)
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await page.getByRole('menuitemcheckbox', { name: `${name}: detach it` }).click();
    await expect(toast(page, `Detached ${name}: Mimir's C64 starts the program with nothing in its expansion port`)).toBeVisible();
  });

  await test.step('a cartridge that never gets to READY has the machine from its reset, the program in memory: said', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await stubDialogs(app, { open: [stuck] });
    await page.getByRole('menuitem', { name: /^Attach another cartridge…|^Attach a cartridge…/ }).click();
    await expect(toast(page, /^Attached Action Replay V5 \(stuck\.crt\)/)).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(toast(page, /^Action Replay V5 \(stuck\.crt\) did not get to READY \(Mimir tried F3, F7, F1, RETURN, SPACE in its start\): the C64 runs from the cartridge's reset with the program in memory, and nothing is typed\. The program is started from the cartridge, or from READY with SYS2061/)).toBeVisible({ timeout: 30_000 });
    await expect(bar).toContainText('the whole C64 from the reset of Action Replay V5 (stuck.crt), attached to the C64, which did not get to READY: the program in memory and nothing typed');
    await expect(where).toHaveText(/ROM\s*\$8009\s*the cartridge attached/);
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });
});

test('the cartridge attached to Mimir\'s C64 is remembered, for another program and when Mimir is started again, and the C64 screen\'s Reset button starts the C64 and the cartridge anew with memory as it is', async ({ app, page, workDir, userData }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const prg = join(workDir, 'border.prg'), other = join(workDir, 'other.prg'), crt = join(workDir, 'freezer.crt');
  writeFileSync(prg, Uint8Array.from(BORDER));
  writeFileSync(other, Uint8Array.from(BORDER));
  writeFileSync(crt, menuFreezer());
  const name = 'Action Replay V5 (freezer.crt)', nameRe = name.replace(/[()]/g, '\\$&');
  const parts = (p: Page) => {
    const bar = p.getByRole('group', { name: 'Debugging' }), screen = p.getByRole('region', { name: 'C64 screen' });
    return {
      bar, where: bar.getByRole('group', { name: 'Where the run is' }),
      reset: screen.getByRole('button', { name: 'Reset the C64', exact: true }), cartBtn: screen.getByRole('button', { name: 'Cartridge', exact: true }),
      cartMenu: p.getByRole('menu', { name: 'Cartridge in the expansion port' }),
      screenTab: p.getByRole('tab', { name: 'C64 screen', exact: true }),
    };
  };
  const open = async (a: typeof app, p: Page, file: string, said: string) => {
    await stubDialogs(a, { open: [file] });
    await p.keyboard.press('Control+o');
    await expect(toast(p, said)).toBeVisible();
    await waitForListing(p);
    await expect(listing(p)).toContainText('VIC_BORDER_COLOR');
  };
  await waitForListing(page);
  await open(app, page, prg, 'Loaded border.prg at $0801');
  const { bar, where, reset, cartBtn, cartMenu, screenTab } = parts(page);

  await test.step('with nothing in the port: Reset takes the C64 to its reset, the program still in memory, and nothing is typed', async () => {
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await screenTab.click();
    await expect(reset).toBeEnabled();
    await expect(reset).toHaveAttribute('title', /^Reset: the C64's reset button\. The KERNAL starts the C64 anew, to READY; the 1541 is reset with it\. Memory stays as it is/);
    await reset.click();
    await expect(toast(page, 'The C64 is reset: the KERNAL starts it anew, to READY. Memory is as it was, the program still in it, and nothing is typed. Continue or Step runs it on from the reset')).toBeVisible();
    // (stopped, it stands at the KERNAL's reset routine)
    await expect(where).toHaveText(/\$fce2/);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    // the KERNAL's start-up goes to READY, where it waits for a key (its loop, or its interrupt): not the program
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(where).toHaveText(/ROM\s*\$[ef][0-9a-f]{3}/);
    // (the program's bytes are where they were)
    await goTo(page, '080d');
    await expect(listing(page)).toContainText('VIC_BORDER_COLOR');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });

  await test.step('a cartridge attached: Reset starts it anew, and it waits in its start menu; in a run going on the run goes on', async () => {
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await stubDialogs(app, { open: [crt] });
    await page.getByRole('menuitem', { name: /^Attach a cartridge…/ }).click();
    await expect(toast(page, new RegExp(`^Attached ${nameRe}: .* It stays there for every program and project, also when Mimir is started again`))).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
    await expect(where).toHaveText(/LISTING\s*\$080d/);
    await screenTab.click();
    await expect(reset).toHaveAttribute('title', new RegExp(`^Reset: the C64's reset button\\. ${nameRe} in its expansion port starts anew \\(its start menu, where it has one\\)`));
    await reset.click();
    await expect(toast(page, `The C64 is reset with ${name} in its expansion port: the cartridge starts anew (its start menu, where it has one). Memory is as it was, the program still in it, and nothing is typed. Continue or Step runs it on from the reset`)).toBeVisible();
    await expect(where).toHaveText(/\$fce2/);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    // (its loop that reads the keyboard: nothing was pressed in it)
    await expect(where).toHaveText(/ROM\s*\$80(24|27|29)\s*the cartridge attached/);
    await screenTab.click();
    await expect(reset).toBeVisible();
    await shot(page, 'reasm-reset-1-cart-menu');
    // F5 starts the program anew, past the menu; then Reset in the run going on: said without the Continue
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await screenTab.click();
    await reset.click();
    await expect(toast(page, /in its expansion port: the cartridge starts anew \(its start menu, where it has one\)\. Memory is as it was, the program still in it, and nothing is typed$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(where).toHaveText(/ROM\s*\$80(24|27|29)\s*the cartridge attached/);
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });

  await test.step('another program opened: the cartridge is still in the port', async () => {
    await open(app, page, other, 'Loaded other.prg at $0801');
    const start = await openSection(page, 'Program start');
    await expect(start.locator('.start-mimir')).toContainText(`Mimir's C64 is switched on with ${name} attached and gets it to READY, past the cartridge's start menu`);
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: `${name}: detach it` })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
  });

  await test.step('Mimir started again: the cartridge is in the port as it was, with nothing said, and the program starts past its menu', async () => {
    await app.close();
    const again = await launchApp(userData);
    try {
      const page2 = await again.firstWindow();
      await page2.waitForLoadState('domcontentloaded');
      await page2.getByRole('button', { name: 'Without a project' }).click();
      await waitForListing(page2);
      await open(again, page2, prg, 'Loaded border.prg at $0801');
      const p2 = parts(page2);
      const start = await openSection(page2, 'Program start');
      await expect(start.locator('.start-mimir')).toContainText(`Mimir's C64 is switched on with ${name} attached and gets it to READY, past the cartridge's start menu`);
      await page2.keyboard.press('Control+F5');
      await expect(p2.bar).toContainText(`the whole C64: RUN typed at READY, ${name} attached, F3 pressed in its start menu`, { timeout: 30_000 });
      await p2.screenTab.click();
      await expect(p2.cartBtn).toHaveClass(/\bon\b/);
      // detached, it is gone for the next start too
      await p2.cartBtn.click();
      await p2.cartMenu.getByRole('menuitem', { name: 'Detach it' }).click();
      await expect(toast(page2, `Detached ${name}: Mimir's C64 starts the program with nothing in its expansion port, from now on and when Mimir is started again`)).toBeVisible();
      await expect(p2.bar).not.toContainText('attached', { timeout: 30_000 });
      expect(await page2.evaluate(() => localStorage.getItem('kr.c64cart'))).toBeNull();
      await page2.keyboard.press('Control+Shift+F5');
      await expect(p2.bar).toBeHidden();
    } finally {
      await closeApp(again);
    }
  });
});

/** 10 SYS2061: a routine copied to $0200 as it is and to $0300 with a byte changed, then run at $0200, which goes on
 *  to $0300 and stays there (the branch is not taken, $fb being 0: it makes the routine code in the listing)
 *    080d lda $fb / 080f bne $0827 / 0811 ldx #11 / 0813 lda $0827,x / 0816 sta $0200,x / 0819 sta $0300,x / 081c dex
 *    081d bpl $0813 / 081f lda #$42 / 0821 sta $0304 / 0824 jmp $0200
 *    0827 inc $d020 / 082a lda #$41 / 082c sta $0400 / 082f jmp $0300 / 0832 nop */
const MOVER = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa5, 0xfb, 0xd0, 0x16, 0xa2, 0x0b, 0xbd, 0x27, 0x08, 0x9d, 0x00, 0x02, 0x9d, 0x00, 0x03, 0xca, 0x10, 0xf4, 0xa9, 0x42, 0x8d, 0x04, 0x03, 0x4c, 0x00, 0x02,
  0xee, 0x20, 0xd0, 0xa9, 0x41, 0x8d, 0x00, 0x04, 0x4c, 0x00, 0x03, 0xea];

test('the debugger follows code the program moved or made: a copy is shown at the instruction it was copied from, other code as the machine has it, live over the listing', async ({ app, page, workDir }) => {
  const file = join(workDir, 'mover.prg');
  writeFileSync(file, Uint8Array.from(MOVER));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded mover.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const status = panel.getByRole('status');
  const where = bar.getByRole('group', { name: 'Where the run is' });
  const live = page.getByRole('region', { name: 'Live code' });

  await test.step('the routine runs at $0200: the listing marks the instruction it was copied from, and a breakpoint there stops the copy', async () => {
    await runsIn(page, /memory only/);
    await page.keyboard.press('Control+F5');
    await expect(pcAdr(page)).toHaveText('080d');
    await goTo(page, '0824');
    await page.keyboard.press('Control+F10');
    await expect(pcAdr(page)).toHaveText('0824');
    // jmp $0200: the code there is the routine's
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0827');
    await expect(status).toContainText('At $0200, in a copy the program made of');
    await expect(status).toContainText('the listing marks the instruction it was copied from');
    // (Go to showed the listing, and a step keeps it: its head says where the run is)
    await expect(live).toContainText('The listing, the program as its files have it: the run is at $0200, in a copy of the line marked');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('082a');
    await expect(status).toContainText('At $0203');
    // the row says it is a copy, and of what; the listing's line is marked as the copy's, with where it runs
    await expect(where).toHaveText(/COPY\s*\$0203\s*of \$082a/);
    await expect(pcRow(page)).toHaveClass(/\bat-pc-copy\b/);
    await expect(pcRow(page).locator('.copy-tag')).toHaveText('runs as a copy at $0203');
    await shot(page, 'reasm-live-1-copy');
    // LIVE: the copy as memory has it at $0200, its lines the routine's
    await live.getByRole('radio', { name: 'LIVE' }).click();
    await expect(live).toContainText('Live code at $0203, a copy of the listing\'s $082a');
    const at = live.locator('tr.at-pc');
    await expect(at.locator('.live-adr')).toHaveText('0203');
    await expect(at).toContainText('lda #$41');
    await expect(live.locator('tr', { has: page.locator('.live-adr', { hasText: /^0200$/ }) })).toContainText('inc');
    // a breakpoint on the copy's sta is kept on the listing's instruction it was copied from, and stops the copy at $0205
    await live.getByRole('button', { name: 'Breakpoint at $0205' }).click();
    await expect(statusBar(page).locator('.sb-notice')).toContainText('Breakpoint at $082c');
    await expect(live.getByRole('button', { name: 'Breakpoint at $0205' })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('table', { name: 'Breakpoints' })).toContainText('$082c');
    await page.keyboard.press('Control+Enter');
    await expect(at.locator('.live-adr')).toHaveText('0205');
    await expect(at).toHaveClass(/at-pc-bp/);
    await expect(status).toContainText('At $0205');
    // (the listing has the line it was copied from marked, as a breakpoint's)
    await goTo(page, '0811');
    await expect(pcAdr(page)).toHaveText('082c');
    await expect(pcRow(page)).toHaveClass(/at-pc-bp/);
    await goTo(page, '082c');
    await page.keyboard.press('Control+F8');
  });

  await test.step('the code at $0300 is no copy any more: the live code shows the machine\'s memory, the line that runs next marked', async () => {
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('082f');
    await page.keyboard.press('F8');
    await expect(live).toBeVisible();
    await expect(pcRow(page)).toHaveCount(0);
    // ($0300 is one of the KERNAL's vectors, and named)
    await expect(status).toContainText('($0300), in memory the listing does not have: the program put it there');
    await expect(live).toContainText('Live code at $0300, not in the listing: the program put $0300-$030b there (12 bytes)');
    const at = live.locator('tr.at-pc');
    await expect(at).toContainText('0300');
    await expect(at).toContainText('inc');
    // (the byte the program changed: lda #$42, where the listing's routine has #$41)
    await expect(live.locator('tr', { hasText: '0303' })).toContainText('lda #$42');
    await page.keyboard.press('F8');
    await expect(at).toContainText('0303');
    // live is said in the row and over the code, in its own colour
    await expect(where).toHaveText(/LIVE\s*\$0303\s*not in the listing/);
    await expect(where).toHaveClass(/\bk-live\b/);
    const pick = live.getByRole('radiogroup', { name: 'Shown in the listing\'s place' });
    const liveOn = pick.getByRole('radio', { name: 'LIVE' }), listingOn = pick.getByRole('radio', { name: 'LISTING' });
    await expect(liveOn).toBeChecked();
    expect(await where.locator('.where-tag').evaluate((e, l) => getComputedStyle(e).backgroundColor === getComputedStyle(l!).backgroundColor, await liveOn.elementHandle())).toBe(true);
    // the live code has the listing's whole place: one of the two is in view at a time
    const wrap = page.locator('.listing-wrap');
    const high = async (l: Locator) => (await l.boundingBox())!.height;
    expect(await high(live)).toBeGreaterThan(await high(wrap) - 2);
    await shot(page, 'reasm-live-2-live');
    // LISTING shows the listing, with the head left over it saying where the run is; LIVE brings the live code back
    await listingOn.click();
    await expect(listingOn).toBeChecked();
    await expect(live.locator('table')).toHaveCount(0);
    await expect(live).toContainText('The listing, the program as its files have it: the run is not here but at $0303, in live code');
    expect(await high(live)).toBeLessThan(80);
    await shot(page, 'reasm-live-3-listing');
    // (a step in live code keeps what was picked)
    await page.keyboard.press('F8');
    await expect(where).toHaveText(/LIVE\s*\$0305/);
    await expect(listingOn).toBeChecked();
    await liveOn.click();
    await expect(at).toContainText('0305');
    // (back to where the next step expects the run: $0303, by the PC)
    await panel.getByRole('button', { name: 'Register PC' }).click();
    await panel.getByLabel('Register PC').fill('$0303');
    await panel.getByLabel('Register PC').press('Enter');
    await expect(at).toContainText('0303');
  });

  await test.step('a breakpoint in the live code stops the run there; a double click runs on to a line; Show in Memory goes there', async () => {
    await live.getByRole('button', { name: 'Breakpoint at $0308' }).click();
    await expect(toast(page, 'Breakpoint at $0308, in memory the listing does not have: Mimir\'s Debug stops when the run gets there')).toBeVisible();
    await page.keyboard.press('Control+Enter');
    const at = live.locator('tr.at-pc');
    await expect(at).toContainText('0308');
    await expect(at).toHaveClass(/at-pc-bp/);
    await expect(at).toContainText('jmp');
    await expect(panel.getByRole('table', { name: 'Breakpoints' })).toContainText('$0308');
    await live.locator('tr', { hasText: '0303' }).dblclick();
    await expect(at).toContainText('0303');
    await live.getByRole('button', { name: 'Show in Memory' }).click();
    await expect(page.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(live).toBeVisible();
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    await expect(live).toHaveCount(0);
  });
});

test('lines selected in the debugger\'s live code are saved: to the re-assembler code library, to a file as source or as shown, and to the clipboard', async ({ app, page, workDir, userData }) => {
  const file = join(workDir, 'mover.prg');
  writeFileSync(file, Uint8Array.from(MOVER));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded mover.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const bar = page.getByRole('group', { name: 'Debugging' });
  const live = page.getByRole('region', { name: 'Live code' });
  const row = (adr: string) => live.locator('tr', { has: page.locator('.live-adr', { hasText: new RegExp(`^${adr}$`) }) });
  const picked = live.locator('tr.pick');
  const pickedAdrs = () => picked.locator('.live-adr').allTextContents();
  const clipboard = async () => (await app.evaluate(({ clipboard: c }) => c.readText())).replace(/\r\n/g, '\n').split('\n');
  const menu = page.getByRole('menu');
  await runsIn(page, /memory only/);
  await page.keyboard.press('Control+F5');
  await expect(live.locator('tr.at-pc .live-adr')).toHaveText('080d');

  await test.step('a click and a Shift+click select the lines between them; the head has Save for them, Ctrl+C copies them as source', async () => {
    await expect(live.getByRole('button', { name: /^Save \d+ lines$/ })).toHaveCount(0);
    // 0813 lda $0827,x / 0816 sta $0200,x / 0819 sta $0300,x / 081c dex / 081d bpl $0813
    await row('0813').click();
    await expect(picked).toHaveCount(1);
    await row('081d').click({ modifiers: ['Shift'] });
    expect(await pickedAdrs()).toEqual(['0813', '0816', '0819', '081c', '081d']);
    await expect(live.getByRole('button', { name: 'Save 5 lines' })).toBeVisible();
    // (the lines are selected by the row, not as text)
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await page.keyboard.press('Control+c');
    await expect(toast(page, 'Copied 5 lines of the live code ($0813-$081e) as source')).toBeVisible();
    const src = await clipboard();
    // where the code is, a label on the line the branch goes back to, and the branch by that label
    expect(src.some(l => /^ {8}\* = \$0813$/.test(l))).toBe(true);
    const back = /^ {8}bpl (\w+)$/.exec(src[src.length - 1]);
    expect(back).not.toBeNull();
    expect(src.some(l => l.startsWith(`${back![1]}:`))).toBe(true);
    expect(src).toContain('        dex');
    expect(src.filter(l => /\bsta \S+,x$/.test(l))).toHaveLength(2);
    await shot(page, 'reasm-live-save-1-selected');
  });

  await test.step('the right-click menu of a line selected has the lines\' saves: as shown in a .txt, as source in an .asm', async () => {
    const txt = join(workDir, 'loop.txt'), asm = join(workDir, 'loop.asm');
    await stubDialogs(app, { save: txt });
    await row('081c').click({ button: 'right' });
    await expect(menu).toContainText('5 lines selected · $0813-$081e · 12 bytes');
    await shot(page, 'reasm-live-save-2-menu');
    await menu.getByRole('menuitem', { name: 'Save the 5 lines as shown, with addresses and bytes (.txt)…' }).click();
    await expect(toast(page, `Saved 5 lines of the live code ($0813-$081e) to ${txt}`)).toBeVisible();
    const shown = readFileSync(txt, 'utf8').split('\n');
    expect(shown[0]).toMatch(/^Live code \$0813-\$081e \(12 bytes\) of .+: the machine's memory as Mimir's debugger had it$/);
    const rows = shown.filter(l => /^[0-9a-f]{4} {2}/.test(l));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatch(/^0813 {2}bd 27 08 {2}lda \S+,x$/);
    expect(rows[3]).toBe('081c  ca        dex');
    expect(rows[4]).toMatch(/^081d {2}10 f4 {5}bpl \S+$/);
    // (the selection stays: the head's button has the same saves)
    expect(await pickedAdrs()).toHaveLength(5);
    await stubDialogs(app, { save: asm });
    await live.getByRole('button', { name: 'Save 5 lines' }).click();
    await menu.getByRole('menuitem', { name: 'Save the 5 lines as source (.asm)…' }).click();
    await expect(toast(page, `Saved 5 lines of the live code ($0813-$081e) to ${asm}`)).toBeVisible();
    const source = readFileSync(asm, 'utf8').split('\n');
    expect(source[0]).toMatch(/^\/\/ Live code \$0813-\$081e \(12 bytes\) of .+$/);
    expect(source.some(l => /^ {8}\* = \$0813$/.test(l))).toBe(true);
    expect(source).toContain('        dex');
    expect(source.some(l => /^[0-9a-f]{4} {2}/.test(l))).toBe(false);
  });

  await test.step('to the re-assembler code library: the lines as a piece of code, with where they are from', async () => {
    await row('0816').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Add the 5 lines to the re-assembler code library…' }).click();
    const add = page.getByRole('dialog', { name: 'Add to the re-assembler code library' });
    const code = (await add.getByLabel('Code', { exact: true }).inputValue()).split('\n');
    // (a piece to put somewhere: no line that says where it is)
    expect(code.some(l => l.includes('* ='))).toBe(false);
    expect(code).toContain('        dex');
    expect(code[code.length - 1]).toMatch(/^ {8}bpl \w+$/);
    await expect(add).toContainText(/from .+ · live code \$0813–\$081e/);
    await add.getByLabel('Name', { exact: true }).fill('copy_loop');
    await add.getByRole('button', { name: 'Add to the library' }).click();
    await expect(toast(page, 'copy_loop is in the re-assembler code library (copy_loop.asm)')).toBeVisible();
    const kept = readFileSync(join(userData, 'library', 'Re-assembler', 'copy_loop.asm'), 'utf8');
    expect(kept).toContain('live code $0813–$081e');
    expect(kept).toContain('        dex');
  });

  await test.step('a right-click on a line outside the selection selects that line; a drag selects the lines it goes over; Ctrl+A all, Esc none', async () => {
    await row('0824').click({ button: 'right' });
    expect(await pickedAdrs()).toEqual(['0824']);
    await expect(menu).toContainText('1 line selected · $0824-$0826 · 3 bytes');
    await menu.getByRole('menuitem', { name: 'Copy the line as shown, with addresses and bytes' }).click();
    await expect(toast(page, 'Copied 1 line of the live code ($0824-$0826) with addresses and bytes')).toBeVisible();
    const one = await clipboard();
    expect(one).toHaveLength(1);
    expect(one[0]).toMatch(/^0824 {2}4c 00 02 {2}jmp \S+$/);
    // a drag from $0811 down to $0816
    const from = (await row('0811').locator('.live-text').boundingBox())!, to = (await row('0816').locator('.live-text').boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await pickedAdrs()).toEqual(['0811', '0813', '0816']);
    await expect(live.getByRole('button', { name: 'Save 3 lines' })).toBeVisible();
    await page.keyboard.press('Control+a');
    expect(await picked.count()).toBe(await live.locator('tr.live-row').count());
    await page.keyboard.press('Escape');
    await expect(picked).toHaveCount(0);
    await expect(live.getByRole('button', { name: /^Save \d+ lines$/ })).toHaveCount(0);
    // (the debugger is still on: Esc was the selection's)
    await expect(bar).toBeVisible();
  });

  await test.step('code the listing does not have is saved as the machine has it: the routine at $0300 with the byte the program changed', async () => {
    await row('0824').dblclick();
    await expect(live.locator('tr.at-pc .live-adr')).toHaveText('0824');
    for (const at of ['0200', '0203', '0205', '0208', '0300']) { await page.keyboard.press('F8'); await expect(live.locator('tr.at-pc .live-adr')).toHaveText(at); }
    await expect(live).toContainText('Live code at $0300, not in the listing');
    // 0300 inc $d020 / 0303 lda #$42 / 0305 sta $0400 / 0308 jmp $0300
    await row('0300').click();
    await row('0308').click({ modifiers: ['Shift'] });
    expect(await pickedAdrs()).toEqual(['0300', '0303', '0305', '0308']);
    // (a step keeps the lines selected)
    await page.keyboard.press('F8');
    await expect(live.locator('tr.at-pc .live-adr')).toHaveText('0303');
    expect(await pickedAdrs()).toHaveLength(4);
    await row('0305').click({ button: 'right' });
    await expect(menu).toContainText('4 lines selected · $0300-$030a · 11 bytes');
    await menu.getByRole('menuitem', { name: 'Copy the 4 lines as source' }).click();
    await expect(toast(page, 'Copied 4 lines of the live code ($0300-$030a) as source')).toBeVisible();
    const src = await clipboard();
    expect(src.some(l => /^ {8}\* = \$0300$/.test(l))).toBe(true);
    expect(src).toContain('        lda #$42');
    // the jump back to the routine's start goes to the label that line has
    const jump = /^ {8}jmp (\w+)$/.exec(src[src.length - 1]);
    expect(jump).not.toBeNull();
    expect(src.some(l => l.startsWith(`${jump![1]}:`))).toBe(true);
    await shot(page, 'reasm-live-save-3-made');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });
});

/** 10 SYS2061: a write to the border in the program itself, the screen switched off (no bad lines) with the interrupts
 *  held, then six bytes put at $0300 one by one (the listing has them nowhere) and run there: the background written
 *  over and over, nine cycles a round, so seven times a line and each frame at the same places
 *    080d sei / 080e inc $d020 / 0811 lda #$0b / 0813 sta $d011 / 0816 lda #$ce / 0818 sta $0300 … / 0834 jmp $0300
 *    0300 dec $d021 / 0303 jmp $0300 */
const MADE = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0x78, 0xee, 0x20, 0xd0, 0xa9, 0x0b, 0x8d, 0x11, 0xd0,
  0xa9, 0xce, 0x8d, 0x00, 0x03, 0xa9, 0x21, 0x8d, 0x01, 0x03, 0xa9, 0xd0, 0x8d, 0x02, 0x03,
  0xa9, 0x4c, 0x8d, 0x03, 0x03, 0xa9, 0x00, 0x8d, 0x04, 0x03, 0xa9, 0x03, 0x8d, 0x05, 0x03,
  0x4c, 0x00, 0x03];

test('a click on a write\'s dot on the C64 screen shows its instruction: the listing\'s where the listing has it, the live code there where the program made the code, also as the C64 runs', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'made.prg');
  writeFileSync(file, Uint8Array.from(MADE));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded made.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' }), panel = page.getByRole('complementary', { name: 'Debugger' });
  await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
  await expect(pcAdr(page)).toHaveText('080d');
  const live = page.getByRole('region', { name: 'Live code' }), screen = page.getByRole('region', { name: 'C64 screen' });
  const pick = live.getByRole('radiogroup', { name: 'Shown in the listing\'s place' });
  const liveOn = pick.getByRole('radio', { name: 'LIVE' }), listingOn = pick.getByRole('radio', { name: 'LISTING' });
  const wrote = screen.getByRole('group', { name: /^VIC write\./ }), looked = live.locator('tr.look');
  const showScreen = async () => { await page.getByRole('tab', { name: 'C64 screen', exact: true }).click(); await expect(screen.getByRole('img')).toBeVisible(); };
  /** the pointer on a dot of the made code's writes: they are in seven columns, on every line */
  const onDot = async () => {
    const pic = await settledBox(screen.getByRole('img'));
    await page.mouse.move(pic.x + 1, pic.y + pic.height / 2 - 20);
    for (let x = 2; x < pic.width - 2 && !(await wrote.count()); x += 3) await page.mouse.move(pic.x + x, pic.y + pic.height / 2);
    await expect(wrote).toHaveAttribute('aria-label', /^VIC write\. \$D021 = \$[0-9A-F]{2} · Background colou?r.* · line \d+, cycle \d+( \(the frame before\))? · dec \$d021 at \$0300.* · Click: show it in the code$/);
  };

  await test.step('a write the listing has: the click shows the listing, its cursor on the instruction', async () => {
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080e');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0811');
    await expect(liveOn).toBeChecked();
    await showScreen();
    await screenView(screen, 'Raster view', true);
    expect(await screenView(screen, 'Register writes')).toBe(true);
    await expect(screen.getByRole('group', { name: /^Writes to the VIC in the frame/ })).toHaveAttribute('aria-label', /: 1, \$D020 ×1$/);
    const beam = screen.getByRole('group', { name: /^Raster beam\./ });
    const [, line, cycle] = /^Raster beam\. Line (\d+):.* · cycle (\d+)/.exec((await beam.getAttribute('aria-label')) ?? '')!;
    const pic = await settledBox(screen.getByRole('img')), k = pic.width / 384;
    for (let back = 1; back <= 5 && !(await wrote.count()); back++) {
      const t = Number(line) * 63 + Number(cycle) - back, x = Math.max(0, Math.min(383, 8 * (t % 63) - 96)), y = Math.max(0, Math.min(271, Math.floor(t / 63) - 16));
      await page.mouse.move(pic.x + (x + 0.5) * k, pic.y + (y + 0.5) * k);
    }
    await expect(wrote).toHaveAttribute('aria-label', /^VIC write\. \$D020 = \$[0-9A-F]{2} · Border colou?r · line \d+, cycle \d+ · inc \$d020 at \$080e.* · Click: show it in the code$/);
    await page.mouse.down(); await page.mouse.up();
    await expect(listingOn).toBeChecked();
    await expect(listing(page).locator('.row.cur .adr')).toHaveText('080e');
    await expect(looked).toHaveCount(0);
    await page.mouse.move(0, 0);
  });

  await test.step('a write of code the program made, the run standing elsewhere: the click shows the live code at the write\'s instruction, its line marked, until the run moves', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(live).toContainText(/Live code at \$030[03], not in the listing/);
    // (the run put in the program again, where the listing is: the frame's writes are the made code's still)
    await page.getByRole('tab', { name: 'Registers', exact: true }).click();
    await panel.getByRole('button', { name: 'Register PC' }).click();
    await panel.getByLabel('Register PC').fill('$080d');
    await panel.getByLabel('Register PC').press('Enter');
    await expect(pcAdr(page)).toHaveText('080d');
    await listingOn.click();
    await expect(live.locator('table')).toHaveCount(0);
    await showScreen();
    await onDot();
    await page.mouse.down(); await page.mouse.up();
    // the live code, in the listing's place: the lines around $0300, the instruction's marked, and the head says what it is
    await expect(liveOn).toBeChecked();
    await expect(looked.locator('.live-adr')).toHaveText('0300');
    await expect(looked).toContainText('dec');
    await expect(looked).toHaveAttribute('aria-current', 'location');
    await expect(looked).toBeInViewport();
    await expect(live).toContainText(/Live code at \$0300: the dec \$d021 that wrote \$D021 on line \d+, cycle \d+( of the frame before)?.* · the run stands at \$080d/);
    await expect(live.locator('tr.at-pc')).toHaveCount(0);
    await shot(page, 'reasm-write-dot-live');
    // Show the PC: the code where the run is again
    await live.getByRole('button', { name: 'Show the PC' }).click();
    await expect(looked).toHaveCount(0);
    await expect(live).toContainText('Live code at $080d, in the listing');
    await expect(live.locator('tr.at-pc .live-adr')).toHaveText('080d');
    await expect(live.getByRole('button', { name: 'Show the PC' })).toHaveCount(0);
    // (asked for again, and a step: the run moved, and the live code is the PC's)
    await page.mouse.move(0, 0);
    await onDot();
    await page.mouse.down(); await page.mouse.up();
    await expect(looked.locator('.live-adr')).toHaveText('0300');
    await page.mouse.move(0, 0);
    // (the bar's Step: the click left the keys with the C64's keyboard)
    await bar.getByRole('button', { name: /^Step/ }).click();
    await expect(pcAdr(page)).toHaveText('080e');
    await expect(looked).toHaveCount(0);
    await expect(live.locator('tr.at-pc .live-adr')).toHaveText('080e');
  });

  await test.step('as the C64 runs: the dot under a pointer held still stays the frame\'s write there, and a click on it shows its instruction', async () => {
    await bar.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(screen.getByRole('img')).toBeVisible();
    await page.waitForTimeout(300);
    await onDot();
    // (frames go by: the write under the pointer is each new frame's)
    for (let n = 0; n < 5; n++) { await page.waitForTimeout(120); await expect(wrote).toHaveCount(1); }
    await page.mouse.down(); await page.mouse.up();
    await expect(looked.locator('.live-adr')).toHaveText('0300');
    await expect(live).toContainText(/Live code at \$0300: the dec \$d021 that wrote \$D021 on line \d+, cycle \d+.* · the program is running/);
    await page.mouse.move(0, 0);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(looked).toHaveCount(0);
    await expect(live).toContainText(/Live code at \$030[03], not in the listing/);
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(toast(page, /^Debugging stopped\. Stopped at \$/)).toBeVisible();
  });
});

/** 10 SYS2061: the border's colour counted on for ever
 *    080d inc $d020 / 0810 jmp $080d */
const SPIN = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08];

test('a Pause lights the line the run stands at for a moment: in the live code and in the listing, again at the next Pause, not at a step or a breakpoint', async ({ app, page, workDir }) => {
  const file = join(workDir, 'spin.prg');
  writeFileSync(file, Uint8Array.from(SPIN));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded spin.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /memory only/);
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await expect(bar).toContainText('Mimir\'s 6510, memory only');
  await expect(pcAdr(page)).toHaveText('080d');
  const live = page.getByRole('region', { name: 'Live code' });
  const pick = live.getByRole('radiogroup', { name: 'Shown in the listing\'s place' });
  const liveOn = pick.getByRole('radio', { name: 'LIVE' }), listingOn = pick.getByRole('radio', { name: 'LISTING' });
  const livePc = live.locator('tr.at-pc'), lit = page.locator('.pc-flash');
  const pause = bar.getByRole('button', { name: 'Pause' }), cont = bar.getByRole('button', { name: /^Continue/ });
  /** Continue, and Pause once it has run a little: the time of the click */
  const runAndPause = async () => {
    await cont.click();
    await expect(pause).toBeVisible();
    await page.waitForTimeout(250);
    const t = Date.now();
    await pause.click();
    await expect(cont).toBeVisible();
    return t;
  };
  /** the animation a line is lit with (pc-flash-still where less motion is asked for), and how far it has gone (ms) */
  const animation = (l: Locator) => l.evaluate(e => getComputedStyle(e).animationName);
  const animated = (l: Locator) => l.evaluate(e => Number(e.getAnimations()[0]?.currentTime ?? -1));
  // (as it starts: nothing lit)
  await expect(liveOn).toBeChecked();
  await expect(lit).toHaveCount(0);

  await test.step('Pause: the live code\'s line of the PC is lit, and the listing\'s under it; the light goes after a moment and the mark stays', async () => {
    const t = await runAndPause();
    await expect(livePc).toHaveClass(/\bpc-flash\b/);
    await expect(livePc).toBeInViewport();
    expect(await animation(livePc)).toMatch(/^pc-flash(-still)?$/);
    await expect(pcRow(page)).toHaveClass(/\bpc-flash\b/);
    await shot(page, 'reasm-pause-lit');
    await expect(lit).toHaveCount(0, { timeout: 5000 });
    const took = Date.now() - t;
    expect(took).toBeGreaterThan(1200);
    expect(took).toBeLessThan(3500);
    await expect(livePc).toHaveCount(1);
    expect(await animation(livePc)).toBe('none');
  });

  await test.step('a step right after a Pause takes the light away at once; a stop at a breakpoint lights nothing', async () => {
    await runAndPause();
    await expect(livePc).toHaveClass(/\bpc-flash\b/);
    const was = await livePc.locator('.live-adr').textContent();
    await bar.getByRole('button', { name: /^Step/ }).click();
    await expect(livePc.locator('.live-adr')).not.toHaveText(was!);
    await expect(lit).toHaveCount(0, { timeout: 600 });
    const dot = live.getByRole('button', { name: 'Breakpoint at $0810' });
    await dot.click();
    await expect(dot).toHaveAttribute('aria-pressed', 'true');
    await cont.click();
    await expect(livePc.locator('.live-adr')).toHaveText('0810');
    await expect(cont).toBeVisible();
    await expect(lit).toHaveCount(0);
    await dot.click();
    await expect(dot).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('LISTING: the listing\'s line is lit, in view; a second Pause while it is still lit lights it anew', async () => {
    await listingOn.click();
    await expect(listingOn).toBeChecked();
    await runAndPause();
    await expect(pcRow(page)).toHaveClass(/\bpc-flash\b/);
    await expect(pcRow(page)).toBeInViewport();
    expect(await animation(pcRow(page))).toMatch(/^pc-flash(-still)?$/);
    await page.waitForTimeout(700);
    expect(await animated(pcRow(page))).toBeGreaterThan(500);
    await runAndPause();
    // (the light from its start again)
    await expect(pcRow(page)).toHaveClass(/\bpc-flash\b/);
    expect(await animated(pcRow(page))).toBeLessThan(500);
    await expect(lit).toHaveCount(0, { timeout: 5000 });
    await liveOn.click();
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test('the live code as the program runs: only the lines round the one marked are drawn, the room of the others kept, and all of them are there again when it stops', async ({ app, page, workDir }) => {
  const file = join(workDir, 'spin.prg');
  writeFileSync(file, Uint8Array.from(SPIN));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded spin.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /memory only/);
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await expect(bar).toContainText('Mimir\'s 6510, memory only');
  const live = page.getByRole('region', { name: 'Live code' });
  const table = live.getByRole('table', { name: 'The machine\'s memory as code' });
  const rows = live.locator('tr.live-row'), gaps = live.locator('tr.live-gap'), livePc = live.locator('tr.at-pc');
  const pause = bar.getByRole('button', { name: 'Pause' }), cont = bar.getByRole('button', { name: /^Continue/ });
  /** the lines drawn, how high they and the room left empty are together, and how high a line is */
  const drawn = () => table.evaluate(t => {
    const all = [...t.querySelectorAll('tr')], lines = all.filter(r => r.classList.contains('live-row'));
    return { lines: lines.length, gaps: all.length - lines.length, high: Math.round(t.getBoundingClientRect().height), line: lines[0].getBoundingClientRect().height };
  });

  // stopped: every line of the PC's pages (the page before it and three from it), 20 px each
  await expect(livePc.locator('.live-adr')).toHaveText('080d');
  await expect(gaps).toHaveCount(0);
  const stopped = await drawn();
  expect(stopped.lines).toBeGreaterThan(300);
  expect(stopped.line).toBe(20);
  expect(stopped.high).toBe(stopped.lines * 20);

  // running: the lines round the PC's, and rows as high as the others in their place, so the table is as high as it was
  await cont.click();
  await expect(pause).toBeVisible();
  await expect(gaps).not.toHaveCount(0);
  await expect.poll(async () => (await drawn()).lines).toBeLessThan(stopped.lines / 2);
  const running = await drawn();
  expect(running.lines).toBeGreaterThan(20);
  expect(running.high).toBe(stopped.high);
  await expect(livePc).toBeInViewport();
  await expect(gaps.first()).toHaveAttribute('aria-hidden', 'true');
  // (the loop it is in is lit)
  await expect(live.locator('tr.lit').first()).toBeVisible();

  // stopped again: all the lines, where they were
  await pause.click();
  await expect(cont).toBeVisible();
  await expect(gaps).toHaveCount(0);
  await expect(rows).toHaveCount(stopped.lines);
  expect((await drawn()).high).toBe(stopped.high);
  await expect(livePc).toBeInViewport();
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test('Build & Run runs the program in Mimir\'s C64 until VICE is picked beside it: built and verified, then Debug in the whole C64 going on at once, what Debug runs in as it was picked; VICE from the menu runs it there and is F5\'s from then on', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  test.skip(!existsSync(standIn), 'needs where.exe');
  const file = join(workDir, 'spin.prg');
  writeFileSync(file, Uint8Array.from(SPIN));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded spin.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const title = page.locator('.titlebar'), build = title.getByRole('button', { name: 'Build & Run' });
  const more = title.getByRole('button', { name: 'Build, verify and export' }), menu = page.getByRole('menu');
  const bar = page.getByRole('group', { name: 'Debugging' }), log = page.locator('.build-log');

  await test.step('as it starts: Build & Run says Mimir\'s C64, and the menu beside it has it ticked', async () => {
    await expect(build).toHaveAttribute('title', /^Build with .+ and run in Mimir's C64 \(F5\): Debug in Mimir going on in the C64's time, its screen beside the listing/);
    await expect(more).toHaveAttribute('title', /^Where Build & Run runs the program \(now Mimir's C64;/);
    await more.click();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Mimir's C64/ })).toBeChecked();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^VICE/ })).not.toBeChecked();
    await more.click();
    await expect(menu).toBeHidden();
  });

  await test.step('F5: built and verified, then the whole C64 runs it on in its time though Debug is set to memory only, which it stays', async () => {
    await runsIn(page, /memory only/);
    await page.keyboard.press('F5');
    await expect(toast(page, /^Mimir's C64 runs it \(RUN typed at READY\): Pause, Step and Stop are in the debugger's bar\. VICE is in the menu on the arrow beside Build & Run$/)).toBeVisible({ timeout: 120_000 });
    await expect(bar).toContainText('the whole C64: RUN typed at READY');
    const pause = bar.getByRole('button', { name: 'Pause' });
    await expect(pause).toBeVisible();
    await page.getByRole('tab', { name: 'Build output' }).click();
    await expect(log).toContainText('> Mimir\'s C64 runs it: Debug in Mimir, RUN typed at READY, on in the C64\'s time');
    await page.waitForTimeout(300);
    await pause.click();
    await expect(bar.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('Mimir\'s 6510, memory only');
  });

  await test.step('F5 while Debug goes on: it is stopped, and the new build runs in the whole C64 from its start', async () => {
    await page.keyboard.press('F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 120_000 });
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
  });

  await test.step('VICE from the menu: started there now (a Windows program that ends at once stands in), F5\'s from then on, kept for the next start', async () => {
    await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
    await fromBuildMenu(page, /^VICE/);
    await expect(toast(page, /^VICE started/)).toBeVisible({ timeout: 120_000 });
    await expect(log).toContainText(/> VICE started \(pid -?\d+\): /);
    await expect(bar).toBeHidden();
    await expect(build).toHaveAttribute('title', /^Build with .+ and run in VICE \(F5\)\. The arrow's menu runs it in Mimir's C64 instead$/);
    expect(await page.evaluate(() => localStorage.getItem('kr.runIn'))).toBe('"vice"');
    await more.click();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^VICE/ })).toBeChecked();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^VICE/ })).toContainText('F5');
    await more.click();
    await page.keyboard.press('F5');
    await expect(log).toContainText(/> VICE started \(pid -?\d+\): /, { timeout: 120_000 });
    await expect(bar).toBeHidden();
  });

  await test.step('Mimir\'s C64 from the menu again: the whole C64 runs it', async () => {
    await fromBuildMenu(page, /^Mimir's C64/);
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 120_000 });
    expect(await page.evaluate(() => localStorage.getItem('kr.runIn'))).toBe('"mimir"');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
  });
});

test('a tape\'s boot file that starts itself as it loads is loaded by the KERNAL for Debug: LOAD typed at READY, the run at the file\'s first instruction in the middle of the load', async ({ app, page }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  // fixtures/tap/vector-start-demo.tap (packages/core/test/reasm-debug-tape.test.ts): a KERNAL file from $02c0 over the
  // system's vectors, as a C64 has them, up to STOP's, which it points at its own code
  //   02c0 sei / 02c1 inc $d020 / 02c4 jmp $02c1
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/vector-start-demo.tap')] });
  await fromFileMenu(page, 'Insert tape images (TAP, T64)…');
  await expect(toast(page, /^Inserted vector-start-demo\.tap/)).toBeVisible();
  await page.getByRole('list', { name: 'Files on vector-start-demo.tap' }).getByRole('listitem').filter({ hasText: 'VECTOR BOOT' }).click();
  await expect(toast(page, 'Loaded VECTOR BOOT.prg at $02c0')).toBeVisible();
  await waitForListing(page);
  // (the Explorer's Program start says how Mimir's C64 starts it, as Build & Run and Debug do)
  await openSection(page, 'Program start');
  await expect(page.locator('.start-mimir')).toHaveText('Build & Run (F5): Mimir\'s C64 types LOAD at READY with the tape wound to the file, and the file starts itself as the KERNAL loads it');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });

  await test.step('Debug in the whole C64: the KERNAL loads the file, which takes over through the STOP vector', async () => {
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: LOAD typed at READY with the tape at the program\'s file, which started itself as the KERNAL loaded it', { timeout: 60_000 });
    await expect(bar).toContainText('the tape in the datasette with PLAY down');
    await shot(page, 'reasm-tape-1-load');
    await expect(pcAdr(page)).toHaveText('02c0');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('02c1');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('02c4');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });

  await test.step('memory only: the file is put in memory and started, as before', async () => {
    await runsIn(page, /memory only/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toBeVisible();
    await expect(bar).not.toContainText('LOAD typed at READY');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });
});

test('a disk\'s boot file that starts itself through the system\'s vectors is loaded by the KERNAL for Debug: LOAD"name",8,1 typed at READY, the run at the code its vector leads to', async ({ app, page }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  // fixtures/d64/vector-start-demo.d64 (packages/core/test/reasm-debug-disk.test.ts): BOOT loads from $0302 over the
  // system's vectors, as a C64 has them, but BASIC's main loop's, which it points at its own code (as Ocean's Miami
  // Vice does)
  //   0334 lda #2 / 0336 sta $d020 / 0339 inc $c000 / 033c jmp $0339
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/vector-start-demo.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted vector-start-demo\.d64/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on vector-start-demo.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0302/)).toBeVisible();
  await waitForListing(page);
  // (the Explorer's Program start says how Mimir's C64 starts it, as Build & Run and Debug do)
  await openSection(page, 'Program start');
  await expect(page.locator('.start-mimir')).toHaveText('Build & Run (F5): Mimir\'s C64 types LOAD"BOOT",8,1 at READY, and the file starts itself as the KERNAL loads it');
  // (BOOT's own listing: the vectors are words, and the program starts where the main loop's leads. The listing draws
  // only the rows in view, and how many of them are over the program's start is the window's and the screen's to say:
  // it is taken to the label, which is there once BOOT's analysis is)
  await goTo(page, 'kernal_vectors');
  await expect(listing(page).locator('.row', { hasText: 'kernal_vectors:' })).toBeVisible();
  await expect(listing(page).locator('.row', { hasText: /0314.*\.word/ }).first()).toBeVisible();
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });

  await test.step('Debug in the whole C64: the KERNAL loads the file from the disk, and BASIC goes through its vector into it', async () => {
    await runsIn(page, /whole C64/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: LOAD"BOOT",8,1 typed at READY, and the program\'s file started itself as the KERNAL loaded it from the disk', { timeout: 60_000 });
    await expect(bar).toContainText('the disk in drive 8');
    await shot(page, 'reasm-disk-1-load');
    await expect(pcAdr(page)).toHaveText('0334');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0336');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0339');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });

  await test.step('memory only: the file is put in memory and started where its vector leads', async () => {
    await runsIn(page, /memory only/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toBeVisible();
    await expect(bar).not.toContainText('typed at READY');
    await expect(pcAdr(page)).toHaveText('0334');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });
});

test('several disks mounted: the one put in while the whole C64 is debugged goes into its drive, as the program asks; Debug starts with the program\'s own again', async ({ app, page }) => {
  // fixtures/d64/turn-disk-a.d64: BOOT prints TURN DISK AND PRESS SPACE, waits for a key and loads PART2 (its loop at
  // $c000), which only turn-disk-b.d64 has: without it the LOAD fails and BOOT asks again
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const where = bar.getByRole('group', { name: 'Where the run is' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const text = page.getByLabel('Text on the C64 screen');
  const asks = async () => ((await text.textContent()) ?? '').split('TURN DISK AND PRESS SPACE').length - 1;
  const press = async (key: string) => {
    await screen.getByLabel('The C64: keys typed here go to its keyboard').click();
    await page.keyboard.down(key);
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
  };
  await waitForListing(page);
  await openSection(page, 'Files');
  // the two picked together: side A in the drive, side B mounted after it
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/turn-disk-b.d64'), join(repoDir, 'fixtures/d64/turn-disk-a.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted turn-disk-a\.d64: "SIDE 1", 1 file; turn-disk-b\.d64 mounted after it, ready to go into drive 8/)).toBeVisible();
  const explorer = await openSection(page, 'Disk');
  await expect(explorer.getByRole('button', { name: 'Disk 1: turn-disk-a.d64' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('list', { name: 'Files on turn-disk-a.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
  await waitForListing(page);
  // (BOOT's own listing: Debug runs the analysis it has, the demo's until this one is done)
  await expect(listing(page)).toContainText('GETIN', { timeout: 30_000 });
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8', { timeout: 30_000 });

  await test.step('it asks for the other side: a key with side A in the drive, and it asks again', async () => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(asks, { timeout: 30_000 }).toBe(1);
    // (the disks over the C64's screen: side A in)
    const switcher = screen.getByRole('group', { name: 'Disks mounted' });
    await expect(switcher.getByRole('button', { name: 'Disk 1: turn-disk-a.d64' })).toHaveAttribute('aria-pressed', 'true');
    await press('Space');
    await expect.poll(asks, { timeout: 30_000 }).toBe(2);
  });

  await test.step('side B put in with its button over the screen: the drive has it, the Explorer too, and the LOAD finds PART2', async () => {
    await screen.getByRole('group', { name: 'Disks mounted' }).getByRole('button', { name: 'Disk 2: turn-disk-b.d64' }).click();
    await expect(toast(page, /^Drive 8: disk 2 of 2, turn-disk-b\.d64: "SIDE 2"/)).toBeVisible();
    await expect(explorer.getByRole('button', { name: 'Disk 2: turn-disk-b.d64' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('list', { name: 'Files on turn-disk-b.d64' })).toContainText('PART2');
    // (the disk slides in half a second after the old one began to come out)
    await page.waitForTimeout(1000);
    await press('Space');
    // on in PART2's loop at $c000, memory the listing does not have (an interrupt of the KERNAL's: Out of it)
    await page.waitForTimeout(4000);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await expect(async () => {
      if (/ROM/.test((await where.textContent()) ?? '')) await page.getByRole('button', { name: /^Out\b/ }).click();
      await expect(where).toHaveText(/LIVE\s*\$c00[0-8]/, { timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    expect(await asks()).toBe(2);
    // the timeline of loads under the screen: the drive's sectors read, the KERNAL's LOADs of PART2 (the first, with
    // side A in, failed), the disk put in; the pointer says what happened then, the Loads switch hides and shows it
    // (in a narrow row the screen is a tab beside the listing, the panel's shown when the run stops)
    const screenTab = page.getByRole('tablist', { name: 'Beside the listing' }).getByRole('tab', { name: 'C64 screen' });
    if (await screenTab.isVisible()) await screenTab.click();
    const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ });
    await expect(loads).toBeVisible();
    await expect(loads).toHaveAttribute('aria-label', /drive 8: [1-9]\d* sectors? read; 2 KERNAL calls/);
    const box = (await loads.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height - 20);
    const tag = screen.getByRole('group', { name: /^At \d/ });
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('Disk: ');
    await expect(tag).toContainText('Drive CPU: ');
    await page.mouse.move(box.x + 5, box.y - 200);
    await screenView(screen, 'Timeline', false);
    await expect(loads).toBeHidden();
    await screenView(screen, 'Timeline', true);
    await expect(loads).toBeVisible();
    await shot(page, 'reasm-disk-change');
    // a right-click where the drive read PART2 (found by the pointer's words, from the right): stops on loads there
    let x = box.x + box.width - 4;
    for (; x > box.x + 42; x -= 2) {
      await page.mouse.move(x, box.y + 30);
      if (/reading "PART2"/.test((await tag.textContent({ timeout: 500 }).catch(() => '')) ?? '')) break;
    }
    expect(x).toBeGreaterThan(box.x + 42);
    await page.mouse.click(x, box.y + 30, { button: 'right' });
    const fileStop = page.getByRole('menuitemcheckbox', { name: 'When the drive reads "PART2"' });
    await expect(fileStop).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('menuitemcheckbox', { name: /^When the drive reads track \d+, sector \d+$/ })).toBeVisible();
    await fileStop.click();
    await expect(toast(page, 'The run stops when the drive reads "PART2"')).toBeVisible();
    await page.mouse.click(x, box.y + 30, { button: 'right' });
    await expect(page.getByRole('menuitemcheckbox', { name: 'When the drive reads "PART2"' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemcheckbox', { name: 'At the next KERNAL LOAD of "PART2"' }).click();
    await expect(toast(page, 'The run stops at the next KERNAL LOAD of "PART2"')).toBeVisible();
    // where PART2's bytes went: the Memory lane under the drive's (found by the pointer's words), and a click on it
    // shows $c000 in Memory (BOOT's listing does not have it)
    await expect(loads).toHaveAttribute('aria-label', /; \d+ bytes of memory written with what they brought$/);
    const memY = box.y + 13 + 34 + 12 + 6;
    let mx = box.x + box.width - 4;
    for (; mx > box.x + 42; mx -= 2) {
      await page.mouse.move(mx, memY);
      const tx = (await tag.textContent({ timeout: 500 }).catch(() => '')) ?? '';
      if (/Memory: \$c000–\$c260 \(609 bytes\) from "PART2" off the drive/.test(tx)) break;
    }
    expect(mx).toBeGreaterThan(box.x + 42);
    await page.mouse.click(mx, memY);
    await expect(page.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Listing' }).click();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });

  await test.step('Debug again: the disk the program was loaded from goes back into drive 8', async () => {
    await page.keyboard.press('Control+F5');
    await expect(toast(page, /^Drive 8: disk 1 of 2, the one the program was loaded from, turn-disk-a\.d64/)).toBeVisible({ timeout: 30_000 });
    await expect(bar).toContainText('the disk in drive 8');
    await expect(explorer.getByRole('button', { name: 'Disk 1: turn-disk-a.d64' })).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('the stops on loads, kept for this run: BOOT calling LOAD of PART2 stops it, and the drive reading PART2 off side B', async () => {
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(asks, { timeout: 30_000 }).toBe(1);
    await press('Space');
    await expect(toast(page, `Stopped: the program calls the KERNAL's LOAD of "PART2" (device 8, secondary address 1)`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    const list = panel.getByRole('table', { name: 'Stops on loads' });
    await expect(list.getByRole('row')).toHaveCount(2);
    await list.getByRole('button', { name: 'Remove the stop at the next KERNAL LOAD of "PART2"' }).click();
    await expect(list.getByRole('row')).toHaveCount(1);
    // (side A has no PART2: the LOAD fails and BOOT asks again; side B in, and a key)
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect.poll(asks, { timeout: 30_000 }).toBe(2);
    await screen.getByRole('group', { name: 'Disks mounted' }).getByRole('button', { name: 'Disk 2: turn-disk-b.d64' }).click();
    await page.waitForTimeout(1000);
    await press('Space');
    await expect(toast(page, /^Stopped: the drive reads "PART2", block 1 of \d+ \(track \d+, sector \d+\)$/)).toBeVisible({ timeout: 30_000 });
    // the disk map: a button for each disk the drive had in this run, the one in it now pressed; side A's sectors read
    const tab = page.getByRole('tablist', { name: 'Beside the listing' }).getByRole('tab', { name: 'C64 screen' });
    if (await tab.isVisible()) await tab.click();
    await screenView(screen, 'Disk map', true);
    const mapB = screen.getByRole('group', { name: /^Disk map of turn-disk-b\.d64: \d+ of 683 sectors read$/ });
    await expect(mapB.getByRole('button', { name: 'turn-disk-b.d64' })).toHaveAttribute('aria-pressed', 'true');
    await mapB.getByRole('button', { name: 'turn-disk-a.d64' }).click();
    await expect(screen.getByRole('group', { name: /^Disk map of turn-disk-a\.d64: [1-9]\d* of 683 sectors read$/ })).toBeVisible();
    await shot(page, 'reasm-disk-map-disks');
    await screenView(screen, 'Disk map', false);
    await expect(mapB).toBeHidden();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });
});

test("a fast loader in the whole C64: the drive's CPU in its own code on the timeline, the code in a dialog, the screen as it was, where the file went, the disk map", async ({ app, page }) => {
  // fixtures/d64/fast-load.d64 (core media-log.test.ts): BOOT sends drive code to $0500 with M-W and starts it with
  // M-E; it sends FAST's sectors a bit at a time on DATA as the C64 turns CLK over, and BOOT stores the file at $4000
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const bar = page.getByRole('group', { name: 'Debugging' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/fast-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted fast-load\.d64/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on fast-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
  await waitForListing(page);
  // (BOOT's own listing: Debug runs the analysis it has)
  await expect(listing(page)).toContainText('SETLFS', { timeout: 30_000 });
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Continue/ }).click();
  // (the timeline is live while it runs: on until the file is in)
  const screenTab = page.getByRole('tablist', { name: 'Beside the listing' }).getByRole('tab', { name: 'C64 screen' });
  if (await screenTab.isVisible()) await screenTab.click();
  const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ });
  await expect(loads).toHaveAttribute('aria-label', /; drive 8 ran its own code \(\$0500–\$05ff\); 1000 bytes of memory written with what they brought$/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  if (await screenTab.isVisible()) await screenTab.click();
  await expect(loads).toBeVisible();
  const box = (await loads.boundingBox())!;
  const tag = screen.getByRole('group', { name: /^At \d/ });
  // the Drive CPU lane (under the KERNAL's OPEN and Disk 8): its own code in RAM, found by the pointer's words
  const cpuY = box.y + 13 + 34 + 6;
  let x = box.x + box.width - 4;
  for (; x > box.x + 42; x -= 3) {
    await page.mouse.move(x, cpuY);
    if (/Drive CPU: its own code in RAM \(\$0500–\$05ff\) \d+%/.test((await tag.textContent({ timeout: 500 }).catch(() => '')) ?? '')) break;
  }
  expect(x).toBeGreaterThan(box.x + 42);
  await shot(page, 'reasm-drive-cpu');
  // a click shows the code: its lines from $0500, the bus's register named, how often the PC was at each
  await page.mouse.click(x, cpuY);
  const dialog = page.getByRole('dialog', { name: /^The drive's own code, / });
  await expect(dialog).toBeVisible();
  const code = dialog.getByRole('table', { name: 'Drive code' });
  await expect(code.getByRole('row').first()).toContainText('$0500');
  await expect(code.getByRole('row').first()).toContainText('sei');
  await expect(code.getByRole('row').filter({ hasText: 'lda $1800' }).first()).toContainText('VIA1_PB: serial bus');
  await expect(code.locator('tr.hot')).toContainText('%');
  await expect(dialog).toContainText('($0500–$05ff)');
  await shot(page, 'reasm-drive-code');
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // the Screen lane at the bottom: a picture of the screen each second; the pointer anywhere on the timeline shows the
  // screen as it was then, over it
  await page.mouse.move(box.x + 60, box.y + box.height - 13 - 13);
  const pic = tag.getByRole('img', { name: /^The screen at \d+\.\d\d s$/ });
  await expect(pic).toBeVisible();
  expect(await pic.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([384, 272]);
  // (drawn: the light blue of the border and the letters, the screen's blue)
  expect(await pic.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size;
  })).toBeGreaterThanOrEqual(2);
  await shot(page, 'reasm-screen-strip');
  // (and in another lane, where the drive ran its own code)
  await page.mouse.move(x, box.y + 20);
  await expect(pic).toBeVisible();
  // the Memory lane: FAST's 1000 bytes at $4000, a click on it shows them in Memory
  const memY = box.y + 13 + 34 + 12 + 6;
  for (x = box.x + box.width - 4; x > box.x + 42; x -= 3) {
    await page.mouse.move(x, memY);
    if (/Memory: \$4000–\$43e7 \(1000 bytes\) from "FAST" off the drive/.test((await tag.textContent({ timeout: 500 }).catch(() => '')) ?? '')) break;
  }
  expect(x).toBeGreaterThan(box.x + 42);
  await page.mouse.click(x, memY);
  await expect(page.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Listing' }).click();
  // the disk map under the timeline (Disk map in the screen's Views): FAST's sectors on track 17 read, the pointer's
  // words on its second block, a click showing that read on the timeline
  if (await screenTab.isVisible()) await screenTab.click();
  await screenView(screen, 'Disk map', true);
  const map = screen.getByRole('group', { name: /^Disk map of fast-load\.d64: \d+ of 683 sectors read$/ });
  await expect(map).toBeVisible();
  const grid = (await map.locator('canvas').boundingBox())!;
  const cw = Math.max(4, Math.floor((grid.width - 42 - 6) / 35));
  const cell = { x: grid.x + 42 + 16 * cw + cw / 2, y: grid.y + 10 * 6 + 2 };
  await page.mouse.move(cell.x, cell.y);
  await expect(map.getByRole('group', { name: /^Track 17, sector 10 · "FAST", block 2 of 4 · read \d+(st|nd|rd|th) of \d+, at \d+\.\d\d s/ })).toBeVisible();
  await shot(page, 'reasm-disk-map');
  await page.mouse.click(cell.x, cell.y);
  await expect(loads.getByRole('note', { name: /^Track 17, sector 10, read at \d+\.\d\d s$/ })).toBeVisible();
  // Order: the sectors read coloured by when they were first read
  await map.getByRole('button', { name: 'Order' }).click();
  await expect(map.getByRole('button', { name: 'Order' })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'reasm-disk-map-order');
  await screenView(screen, 'Disk map', false);
  await expect(map).toBeHidden();
  // the timeline's lanes, each switched off and on again in the screen's Views: the timeline is lower by the lane, and
  // what was in it is not said under the pointer
  const memAt = x - box.x, lanesH = async () => (await loads.boundingBox())!.height;
  const h0 = await lanesH();
  const pointAt = async () => { const b = (await loads.boundingBox())!; await page.mouse.move(b.x + memAt, b.y + 4); await expect(tag).toBeVisible(); };
  await pointAt();
  await expect(tag).toContainText('Disk: ');
  await expect(tag).toContainText('Memory: $4000');
  await screenView(screen, 'Disk drive', false);
  await expect.poll(lanesH).toBe(h0 - 34 - 12);
  await pointAt();
  await expect(tag).not.toContainText('Disk: ');
  await expect(tag).not.toContainText('Drive CPU: ');
  await expect(tag).toContainText('Memory: $4000');
  await expect(pic).toBeVisible();
  await screenView(screen, 'Memory', false);
  await expect.poll(lanesH).toBe(h0 - 34 - 12 - 13);
  await pointAt();
  await expect(tag).not.toContainText('Memory: ');
  await screenView(screen, 'Screen history', false);
  await expect.poll(lanesH).toBe(h0 - 34 - 12 - 13 - 26);
  await pointAt();
  await expect(tag).toContainText(/^\d+\.\d\d s/);
  await expect(pic).toHaveCount(0);
  // (the Tape switch only with a tape; the lanes kept with the screen's settings)
  await screen.getByRole('button', { name: 'Views', exact: true }).click();
  const views = page.getByRole('dialog', { name: 'Views' });
  await expect(views.getByRole('switch', { name: 'Disk drive', exact: true })).not.toBeChecked();
  await expect(views.getByRole('switch', { name: 'Tape', exact: true })).toHaveCount(0);
  await shot(page, 'reasm-views');
  await page.keyboard.press('Escape');
  await expect(views).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kr.scriptScreen') ?? '{}').lanes)).toEqual({ disk: false, tape: true, mem: false, shots: false, map: false });
  await shot(page, 'reasm-lanes-off');
  for (const lane of ['Disk drive', 'Memory', 'Screen history']) await screenView(screen, lane, true);
  await expect.poll(lanesH).toBe(h0);
  await page.mouse.move(0, 0);
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test('the whole C64 set back in time: a click in the timeline puts the machine back there, what was recorded after it stays to go on to, a key makes it a new run, and Rewind turns it off', async ({ app, page }) => {
  // fixtures/d64/fast-load.d64 again: BOOT's fast loader puts FAST's 1000 bytes at $4000, a few seconds into the run
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const bar = page.getByRole('group', { name: 'Debugging' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/fast-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted fast-load\.d64/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on fast-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('SETLFS', { timeout: 30_000 });
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Continue/ }).click();
  const screenTab = page.getByRole('tablist', { name: 'Beside the listing' }).getByRole('tab', { name: 'C64 screen' });
  const toScreen = async () => { await page.getByRole('tab', { name: 'Listing' }).click(); if (await screenTab.isVisible()) await screenTab.click(); };
  if (await screenTab.isVisible()) await screenTab.click();
  const loads = screen.getByRole('group', { name: /^Disk and tape timeline/ });
  await expect(loads).toHaveAttribute('aria-label', /1000 bytes of memory written with what they brought$/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
  if (await screenTab.isVisible()) await screenTab.click();
  // Rewind is on as it comes: in the timeline's right-click menu (and a switch in the screen's head where it is wide enough)
  const rewind = page.getByRole('menuitemcheckbox', { name: 'Going back in time (Rewind)' });
  const tag = screen.getByRole('group', { name: /^At \d/ });
  /** the run's time in the timeline's label, the time the C64 is set back to (null: it is not), and the timeline's box */
  const times = async () => {
    const label = (await loads.getAttribute('aria-label'))!, back = /the C64 set back to (\d+\.\d+) s/.exec(label);
    return { end: Number(/^Disk and tape timeline: (\d+\.\d+) s/.exec(label)![1]), back: back ? Number(back[1]) : null };
  };
  /** where a time is across the timeline (the whole run shows, five seconds at the least), in the Disk 8 lane */
  const placeOf = async (seconds: number) => {
    const box = (await loads.boundingBox())!, { end } = await times();
    return { x: box.x + 42 + (seconds / Math.max(end, 5)) * (box.width - 42), y: box.y + 13 + 8 };
  };
  /** FAST's first bytes at $4000 in the machine's memory (the Memory tab, which shows the run's while it is debugged) */
  const fastIn = async () => {
    await page.getByRole('tab', { name: 'Memory' }).click();
    // (the tab opens where the run stands: the monitor's command shows $4000)
    await page.getByLabel('Monitor command').fill('m 4000');
    await page.getByLabel('Monitor command').press('Enter');
    const row = page.getByLabel('Memory dump').locator('.mon-row', { has: page.locator('.mon-adr', { hasText: /C:4000/ }) }).first();
    await expect(row).toBeVisible();
    const text = (await row.textContent()) ?? '';
    await toScreen();
    return /03 0a 11 18/i.test(text);
  };
  const end = (await times()).end;
  expect(end).toBeGreaterThan(1.5);
  // (the Memory lane's click shows $4000 in Memory: the file is there)
  const box = (await loads.boundingBox())!;
  let x = box.x + box.width - 4;
  const memY = box.y + 13 + 34 + 12 + 6;
  for (; x > box.x + 42; x -= 3) {
    await page.mouse.move(x, memY);
    if (/Memory: \$4000–\$43e7/.test((await tag.textContent({ timeout: 500 }).catch(() => '')) ?? '')) break;
  }
  expect(x).toBeGreaterThan(box.x + 42);
  // (on Memory a click shows the address, as before: no going back is offered there)
  await expect(tag).not.toContainText('Click: the C64');
  await page.mouse.click(x, memY);
  await expect(page.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
  await toScreen();
  expect(await fastIn()).toBe(true);

  await test.step('a click sets the C64 back to that time: before the file was loaded, memory has none of it', async () => {
    const at = await placeOf(0.5);
    await page.mouse.move(at.x, at.y);
    await expect(tag).toContainText('Click: the C64 back to this time');
    await page.mouse.click(at.x, at.y);
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[45]\d s; /);
    // (what was recorded stays: the timeline goes on to where the run had got to)
    expect((await times()).end).toBe(end);
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    await shot(page, 'reasm-back-in-time');
    expect(await fastIn()).toBe(false);
  });

  await test.step('a click further on goes forward in what is recorded, and Continue plays the rest again', async () => {
    const at = await placeOf(end - 0.1);
    await page.mouse.move(at.x, at.y);
    await expect(tag).toContainText('Click: the C64 on to this time');
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await times()).back).toBeGreaterThan(end - 0.3);
    expect(await fastIn()).toBe(true);
    // back again, and on with Continue: at the end of what is recorded the run is the one going on
    const early = await placeOf(0.5);
    await page.mouse.click(early.x, early.y);
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[45]\d s; /);
    await page.getByRole('button', { name: /^Continue/ }).click();
    if (await screenTab.isVisible()) await screenTab.click();
    await expect.poll(async () => { const t = await times(); return t.back == null && t.end > end; }, { timeout: 60_000 }).toBe(true);
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toBeVisible();
    if (await screenTab.isVisible()) await screenTab.click();
    expect(await fastIn()).toBe(true);
  });

  await test.step('Back steps back an instruction at a time and Step runs it again: from the run going on, and in a run set back', async () => {
    const where = bar.getByRole('group', { name: 'Where the run is' });
    const back = bar.getByRole('button', { name: /^Back(?! o)/ });
    // from the run going on: the C64 is set back an instruction, what was recorded goes on to where it stood
    const was = (await times()).end;
    await direction(bar, 'Backward');
    await expect(back).toBeEnabled();
    await back.click();
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to /);
    expect((await times()).end).toBe(was);
    // Step runs the instruction again: the run is the one going on
    await direction(bar, 'Forward');
    await page.keyboard.press('F8');
    await expect(loads).not.toHaveAttribute('aria-label', /set back/);
    expect((await times()).end).toBe(was);
    // set back to where the loader waits for the drive, a loop of two instructions: Back is at the other one, Step at
    // this one again, and Back's key at the other
    const early = await placeOf(0.5);
    await page.mouse.click(early.x, early.y);
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[45]\d s; /);
    const here = (await where.textContent())!;
    // (Back's key on Forward: Step's with Alt)
    await page.keyboard.press('Alt+F8');
    await expect(where).not.toHaveText(here);
    const before = (await where.textContent())!;
    await page.keyboard.press('F8');
    await expect(where).toHaveText(here);
    await page.keyboard.press('Alt+F8');
    await expect(where).toHaveText(before);
    await page.keyboard.press('Alt+F8');
    await page.keyboard.press('Alt+F8');
    await expect(where).toHaveText(before);
    expect((await times()).end).toBe(was);
  });

  await test.step('the right-click menu has the time too', async () => {
    const at = await placeOf(1);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    // (the C64 stands before it: the menu goes on to it)
    await page.getByRole('menuitem', { name: /^Set the C64 on to (0\.9|1\.0)\d s$/ }).click();
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to (0\.9|1\.0)\d s; /);
  });

  await test.step('a key pressed on the C64 while it is set back: what was recorded after it is let go, the run is a new one', async () => {
    await screen.getByLabel('The C64: keys typed here go to its keyboard').focus();
    await page.keyboard.down('KeyA');
    await page.keyboard.up('KeyA');
    await expect.poll(async () => { const t = await times(); return t.back == null && t.end < 1.2; }).toBe(true);
    await expect(loads).not.toHaveAttribute('aria-label', /set back/);
    // (further back still goes)
    const at = await placeOf(0.3);
    await page.mouse.click(at.x, at.y);
    await expect(loads).toHaveAttribute('aria-label', /; the C64 set back to 0\.[23]\d s/);
  });

  await test.step('Rewind off: the past is let go, a click goes nowhere; on again, from where the run is', async () => {
    const menuAt = await placeOf(0.1);
    await page.mouse.click(menuAt.x, menuAt.y, { button: 'right' });
    await expect(rewind).toHaveAttribute('aria-checked', 'true');
    await rewind.click();
    await expect(loads).not.toHaveAttribute('aria-label', /set back/);
    // (and no step back)
    await direction(bar, 'Backward');
    await expect(bar.getByRole('button', { name: /^Back(?! o)/ })).toBeDisabled();
    await direction(bar, 'Forward');
    const was = (await times()).end;
    const at = await placeOf(0.1);
    await page.mouse.move(at.x, at.y);
    await expect(tag).toBeVisible();
    await expect(tag).not.toContainText('Click: the C64');
    await page.mouse.click(at.x, at.y);
    expect(await times()).toEqual({ end: was, back: null });
    await page.mouse.click(at.x, at.y, { button: 'right' });
    // (with it off the menu has no time to go to)
    await expect(page.getByRole('menuitem', { name: /^Set the C64/ })).toHaveCount(0);
    await expect(rewind).toHaveAttribute('aria-checked', 'false');
    await rewind.click();
    await page.mouse.move(at.x + 1, at.y);
    // (before the time it was turned on at there is nothing to go back to)
    await page.mouse.click(at.x, at.y);
    expect(await times()).toEqual({ end: was, back: null });
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

/** 10 SYS2061: the border and the background counted in a loop that calls a routine that calls another
 *    080d inc $d020 / 0810 jsr $0819 / 0813 inc $d021 / 0816 jmp $080d
 *    0819 pha / 081a jsr $081f / 081d pla / 081e rts / 081f inc $fb / 0821 rts */
const CALLS = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xee, 0x20, 0xd0, 0x20, 0x19, 0x08, 0xee, 0x21, 0xd0, 0x4c, 0x0d, 0x08,
  0x48, 0x20, 0x1f, 0x08, 0x68, 0x60, 0xe6, 0xfb, 0x60];

test('Over and Out backwards in the whole C64: back over a routine that returned, back out to the JSR that called the routine, and no way out of the main line', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'calls.prg');
  writeFileSync(file, Uint8Array.from(CALLS));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded calls.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
  await expect(pcAdr(page)).toHaveText('080d');
  const back = bar.getByRole('button', { name: /^Back(?! o)/ }), backOver = bar.getByRole('button', { name: /^Back over/ }), backOut = bar.getByRole('button', { name: /^Back out/ });
  const steps = async (...to: string[]) => { for (const a of to) { await page.keyboard.press('F8'); await expect(pcAdr(page)).toHaveText(a); } };

  await test.step('the two directions: forwards the steps, backwards the steps back in their places with the same keys, each in a colour of its own; Alt held turns the row backwards while it is held', async () => {
    const dirs = bar.getByRole('radiogroup', { name: 'Direction' });
    const boxes = (l: Locator) => l.evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.width)]; }));
    const fill = (l: Locator) => l.evaluate(e => getComputedStyle(e).backgroundColor);
    const fwd = bar.getByRole('group', { name: 'On and step' }).getByRole('button'), cont = bar.getByRole('button', { name: /^Continue/ });
    await expect(dirs.getByRole('radio', { name: 'Forward' })).toBeChecked();
    await expect(fwd).toHaveText([/^Continue\s*Ctrl\+Enter$/, /^Step\s*F8$/, /^Over\s*F6$/, /^Out\s*Shift\+F6$/]);
    await expect(back).toHaveCount(0);
    const places = await boxes(fwd), forwards = await fill(cont), barFwd = await fill(bar);
    // Backward: the steps back where the steps were, as wide, with the same keys, in the colour of going back
    await direction(bar, 'Backward');
    const backs = bar.getByRole('group', { name: 'Back and step back' }).getByRole('button');
    await expect(backs).toHaveText([/^Run back\s*Ctrl\+Enter$/, /^Back\s*F8$/, /^Back over\s*F6$/, /^Back out\s*Shift\+F6$/]);
    expect(await boxes(backs)).toEqual(places);
    await expect(bar).toHaveClass(/\bback\b/);
    await expect(cont).toHaveCount(0);
    expect(await fill(bar.getByRole('button', { name: /^Run back/ }))).not.toBe(forwards);
    expect(await fill(bar)).not.toBe(barFwd);
    // where the run's past is kept from, in the main line: nothing to go back to or out of
    await expect(back).toBeDisabled();
    await expect(backOver).toBeDisabled();
    await expect(backOut).toBeDisabled();
    await direction(bar, 'Forward');
    await expect(bar).not.toHaveClass(/\bback\b/);
    await expect(fwd).toHaveText([/^Continue/, /^Step/, /^Over/, /^Out/]);
    // Alt held: backwards while it is held, forwards again as it is let go
    await page.keyboard.down('Alt');
    await expect(back).toBeVisible();
    await expect(dirs.getByRole('radio', { name: 'Backward' })).toBeChecked();
    await expect(bar).toHaveClass(/\bback\b/);
    await page.keyboard.up('Alt');
    await expect(back).toHaveCount(0);
    await expect(cont).toBeVisible();
    // and Alt alone does not show the window's menu bar while the whole C64 is debugged (it is the debugger's key)
    const menuAfterAlt = () => app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Alt' });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' });
      return new Promise<boolean>(r => setTimeout(() => r(w.isMenuBarVisible()), 400));
    });
    expect(await menuAfterAlt()).toBe(false);
  });

  await test.step('Back out: from the inner routine to its JSR, from the routine that called it to the JSR in the main line', async () => {
    await steps('0810', '0819', '081a', '081f');
    // (its key on Forward: Out's with Alt)
    await page.keyboard.press('Alt+Shift+F6');
    await expect(pcAdr(page)).toHaveText('081a');
    await direction(bar, 'Backward');
    await backOut.click();
    await expect(pcAdr(page)).toHaveText('0810');
    // (the main line was called by nothing)
    await expect(backOut).toBeDisabled();
    await expect(back).toBeEnabled();
    await shot(page, 'reasm-back-over-out');
  });

  await test.step('Back over: the routine Over ran is gone back over as one, an instruction that is no return is a step back', async () => {
    await direction(bar, 'Forward');
    await page.keyboard.press('F6');
    await expect(pcAdr(page)).toHaveText('0813');
    // (its key on Forward: Over's with Alt)
    await page.keyboard.press('Alt+F6');
    await expect(pcAdr(page)).toHaveText('0810');
    // in the routine, after the inner one returned: back over it to its JSR, then a step back to the PHA before it
    await steps('0819', '081a', '081f', '0821', '081d');
    await direction(bar, 'Backward');
    await backOver.click();
    await expect(pcAdr(page)).toHaveText('081a');
    // (on Backward its key is Over's)
    await page.keyboard.press('F6');
    await expect(pcAdr(page)).toHaveText('0819');
  });

  await test.step('Back to where the past is kept from: no further', async () => {
    // (on Backward Step's key is Back's)
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0810');
    await back.click();
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(back).toBeDisabled();
    await expect(backOver).toBeDisabled();
    // (and on again as it went)
    await direction(bar, 'Forward');
    await steps('0810', '0819');
  });

  await test.step('a direction\'s arrow clicked twice runs in it: on Forward its arrow is Continue, Backward\'s first click puts the row on Backward and its second is Run back; a click while it runs is nothing more', async () => {
    const dirs = bar.getByRole('radiogroup', { name: 'Direction' });
    const fwdArrow = dirs.getByRole('radio', { name: 'Forward' }), backArrow = dirs.getByRole('radio', { name: 'Backward' });
    const pause = bar.getByRole('button', { name: 'Pause' }), cont = bar.getByRole('button', { name: /^Continue/ }), runBack = bar.getByRole('button', { name: /^Run back/ });
    await expect(fwdArrow).toBeChecked();
    await fwdArrow.click();
    await expect(pause).toBeVisible();
    await fwdArrow.click();
    await backArrow.click();
    await expect(pause).toBeVisible();
    await expect(backArrow).toBeChecked();
    await pause.click();
    await expect(runBack).toBeVisible();
    const at = (await pcAdr(page).textContent())!;
    await direction(bar, 'Forward');
    await expect(cont).toBeVisible();
    // Backward's arrow once: the row on Backward, nothing run
    await backArrow.click();
    await expect(backArrow).toBeChecked();
    await expect(runBack).toBeEnabled();
    await expect(pcAdr(page)).toHaveText(at);
    // and again: Run back, with no breakpoint on the way to where the run's past is kept from
    await backArrow.click();
    await expect(toast(page, /^Ran back to \S+ s, the earliest time the run's past is kept from/)).toBeVisible({ timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(back).toBeDisabled();
    // there, the arrow again: Run back says why it goes no further
    await backArrow.click();
    await expect(toast(page, 'No further back: this is the earliest the run\'s past is kept from')).toBeVisible();
    await direction(bar, 'Forward');
    await steps('0810', '0819');
  });

  await test.step('the bar too narrow for its buttons and where the run is in one row: its groups on two rows, every button seen with its keys, then without them, on Forward and on Backward; Continue and Pause in one place', async () => {
    // the bar is sized by its own width, the window by the room around the bar as it is: that room is the activity bar,
    // the side panel and the inspector's strip, and the window's frame, which is Windows' own (13 pixels when this was
    // written, 16 after an update of Windows, which made the bar 1397 pixels wide in a window of 1765)
    const win = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize()[0]);
    const around = (await win()) - await bar.evaluate(e => e.clientWidth);
    const size = async (w: number) => {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 920), w + around);
      await expect.poll(() => bar.evaluate(e => e.clientWidth)).toBe(w);
    };
    const group = (name: string) => bar.getByRole('group', { name });
    const top = async (l: Locator) => Math.round((await l.boundingBox())?.y ?? -1);
    // the bar 1000 pixels wide: the switch, the steps, To cursor and Stop on the first row, where the run is on the
    // second, all with their keys
    await size(1000);
    await expect(group('On and step').locator('kbd').first()).toBeVisible();
    await expect(bar.getByRole('button', { name: /^To cursor/ }).locator('kbd')).toHaveText('Ctrl+F10');
    expect(Math.abs(await top(group('Run to and stop')) - await top(group('On and step')))).toBeLessThan(10);
    expect(await top(bar.getByRole('group', { name: 'Where the run is' }))).toBeGreaterThan(await top(group('On and step')) + 20);
    expect(await barFits(bar)).toEqual([]);
    await shot(page, 'reasm-back-two-rows');
    // the bar as wide as in windows of 1920, 1480 (as the window opens), 1300, 1100 and 1000 pixels with the frame of
    // 13, and narrower, on Backward and on Forward
    // (spec 14.1, Debuggerns rad: one row with the keys from 1322, without them from 1024; 1015 two rows with them)
    for (const [w, keys, rows] of [[1555, true, 1], [1325, true, 1], [1115, false, 1], [1025, false, 1], [1015, true, 2], [935, true, 2], [805, true, 2], [795, false, 2], [735, false, 2], [670, false, 2], [635, false, 2]] as const) {
      await size(w);
      for (const to of ['Backward', 'Forward'] as const) {
        await direction(bar, to);
        await expect(bar.getByRole('button', { name: to === 'Backward' ? /^Back over/ : /^Over/ }).locator('kbd')).toBeVisible({ visible: keys });
        expect(await barFits(bar), `the bar ${w} pixels wide, on ${to}`).toEqual([]);
        expect(Math.abs(await top(bar.getByRole('group', { name: 'Where the run is' })) - await top(bar.locator('.dbg-steps'))) < 10 ? 1 : 2, `the rows of the bar ${w} pixels wide`).toBe(rows);
      }
    }
    // the button that goes on and the one that pauses are as wide, and the rows stay as they are while it runs
    await size(1115);
    const cont = bar.getByRole('button', { name: /^Continue/ }), was = await bar.boundingBox(), wide = (await cont.boundingBox())!.width;
    await cont.click();
    const pause = bar.getByRole('button', { name: 'Pause' });
    await expect(pause).toBeVisible();
    expect((await pause.boundingBox())!.width).toBe(wide);
    expect((await bar.boundingBox())!.height).toBe(was!.height);
    await pause.click();
    await expect(cont).toBeVisible();
    expect((await cont.boundingBox())!.width).toBe(wide);
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test('a JavaScript script and the re-assembler\'s debugger: its breakpoints, stops and watches set and Debug started when the run has ended, the debugger read as it stands and told what to do, and a whole C64 of the script\'s own', async ({ app, page, workDir }) => {
  const file = join(workDir, 'count.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /memory only/);
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const editor = page.locator('.scr-editor:visible');
  const printed = page.getByLabel('What the run printed');
  const write = async (lines: string[]) => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(lines.join('\n') + '\n');
  };
  const runIt = () => page.locator('button.scr-run:visible').click();

  await test.step('debug. lists the debugger\'s own; in safe mode what a script asks of it is only said', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('debug.li');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').first()).toHaveText('live');
    await page.keyboard.press('Tab');
    await page.keyboard.type('.runTo');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name')).toHaveText(['runTo', 'runToRaster']);
    await page.keyboard.press('Escape');
    await write([
      'print(debug.project, debug.assembler, debug.machine, debug.live.on, debug.breakpoints.length);',
      'debug.setBreakpoints([{ address: 0x081d, when: "x == 2" }]);',
      'debug.addAccessStop(0x0821, 0x0822, "write");',
      'debug.addWatch(0x0821);',
      'debug.open({ go: true });',
    ]);
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('reassembler false memory false 0', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would ask the debugger' }).getByRole('listitem')).toContainText(['breakpoints: $081d', 'stops on access: $0821 (written)', 'watches: $0821', 'Debug started']);
    await expect(bar).toBeHidden();
  });

  await test.step('out of safe mode the project has them and Debug runs to the first stop: before the write of $0821', async () => {
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toHaveCount(4, { timeout: 30_000 });
    // Debug is beside the listing: stopped at the STX, X 1
    await expect(pcAdr(page)).toHaveText('081d', { timeout: 30_000 });
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$01');
    await expect(panel.getByRole('table', { name: 'Stops on access' })).toContainText('$0821');
    await expect(listing(page).locator('.row.bp, .row .bp-dot, .row.has-bp').first()).toBeAttached();
  });

  await test.step('the debugger as it stands is read, and it does what it is told when the run has ended: on to the breakpoint\'s condition, A set, out of the routine', async () => {
    await write([
      'const l = debug.live;',
      'print(l.on, l.running, l.project, l.machine, hex(l.pc), l.x, l.next, l.place.kind, l.calls().length, hex(l.calls()[0].from), l.trace(1)[0].text, l.ran(0x081c), l.ran(0x0816), l.peek(0x0821));',
      'print(JSON.stringify(debug.breakpoints), debug.accessStops.length, debug.watches.length);',
      'debug.clearAccessStops();',
      'l.continue();',
      'l.set("a", 0x55);',
      'l.out();',
    ]);
    await runIt();
    await expect(printed).toHaveText('true false reassembler memory $081d 1 stx var_0821 listing 1 $080f inx true false 0\n[{"address":2077,"when":"x == 2","every":1}] 1 1', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toContainText(['breakpoints: $081d', 'watches: $0821', 'the debugger: continue, then A = $55, then step out']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    // the condition held with X 2, and the routine was left
    await expect(pcAdr(page)).toHaveText('0812', { timeout: 30_000 });
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$55');
    await expect(panel.getByRole('table', { name: 'Registers' })).toContainText('$02');
    await expect(panel.getByRole('table', { name: 'Stops on access' })).toHaveCount(0);
  });

  await test.step('what cannot be done is said, and the rest is left: a raster line in memory only', async () => {
    await write(['debug.live.runToRaster(100);', 'debug.live.step();']);
    await runIt();
    await expect(toast(page, /a raster line is the whole C64's: Debug runs in memory only, so raster line 100 was not run to \(and 1 more\)/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('0812');
    // a step back too: the past is the whole C64's
    await write(['print(debug.live.canBack, debug.live.canBackOut);', 'debug.live.back();', 'debug.live.step();']);
    await runIt();
    await expect(printed).toHaveText('false false', { timeout: 30_000 });
    await expect(toast(page, /the debugger did not step back: going back needs the whole C64: this run is in memory only \(and 1 more\)/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('0812');
  });

  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  const roms = !!process.env.C64_ROMS || found();

  await test.step('steps back asked of the debugger in the whole C64: back, back out to the JSR, back over the routine that returned', async () => {
    if (!roms) { test.info().annotations.push({ type: 'skipped step', description: 'the whole C64 needs VICE\'s ROMs' }); return; }
    // Debug in the whole C64, on to the STX in the routine; a step, a step back to it, and out to the JSR that called it
    await write(['debug.clearBreakpoints();', 'debug.open({ machine: "c64", to: 0x081d });', 'debug.live.step();', 'debug.live.back();', 'debug.live.backOut();']);
    await runIt();
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toContainText(['the debugger: step, then step back, then step back out'], { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('080f', { timeout: 60_000 });
    // in the main line: a step back can be taken, none out
    await direction(bar, 'Backward');
    await expect(bar.getByRole('button', { name: /^Back(?! o)/ })).toBeEnabled();
    await expect(bar.getByRole('button', { name: /^Back out/ })).toBeDisabled();
    await direction(bar, 'Forward');
    // the script reads that; over the call and round the loop to it again, over it, and back over all of the routine:
    // the step after that is into it (a step back alone would have left the run at the routine's RTS)
    await write(['const l = debug.live;', 'print(l.machine, l.canBack, l.canBackOut, hex(l.pc), l.x);', 'l.over(); l.step(2); l.over(); l.backOver(); l.step();']);
    await runIt();
    await expect(printed).toHaveText('c64 true false $080f 0', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem')).toContainText(['the debugger: step over, then step 2 instructions, then step over, then step back over, then step']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('081c', { timeout: 30_000 });
    await write(['print(hex(debug.live.pc), debug.live.x, debug.live.canBackOut);']);
    await runIt();
    await expect(printed).toHaveText('$081c 1 true', { timeout: 30_000 });
  });

  await test.step('stop() ends debugging; a session in a whole C64 of the script\'s own runs the program as Debug starts it, and steps back in it', async () => {
    await write([
      'debug.live.stop();',
      ...(roms ? [
        'const c = debug.c64(null, { breakpoints: false });',
        'c.breakAt(0x0818, { when: "x == 3" });',
        'const s = c.run(), at = c.instructions;',
        'print(s.why, hex(c.pc), c.x, c.typed, c.machine, c.raster.line >= 0, c.peek(0x0821), c.ran(0x081c), c.profile().routines.some(r => r.address === 0x081c));',
        'c.runFrames(3);',
        'print(c.screen().filter(x => x).slice(-2).join("|"));',
        // back to the breakpoint, three steps back to the CPX, and from there over the routine that returned before it
        'const b = c.back(c.instructions - at);',
        'print(b.why, b.steps > 1000, hex(c.pc), c.rewind, c.canBack, c.canBackOut);',
        'print(c.back(3).steps, hex(c.pc), c.backOver().steps, hex(c.pc), c.x);',
      ] : ['print("no ROMs")']),
    ]);
    await runIt();
    if (roms) await expect(printed).toHaveText('breakpoint $0818 3 RUN c64 true 3 true true\nA|READY.\nback true $0818 true true false\n3 $0812 4 $080f 2', { timeout: 60_000 });
    else test.info().annotations.push({ type: 'skipped step', description: 'the whole C64 needs VICE\'s ROMs' });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(bar).toBeHidden({ timeout: 30_000 });
    await expect(pcRow(page)).toHaveCount(0);
  });
});

test("the C64's and the drive's code followed side by side: the 1541's code beside the listing, caught up with the C64 at each step, and both live as the program runs", async ({ app, page }) => {
  // fixtures/d64/fast-load.d64 (core media-log.test.ts): BOOT sends drive code to $0500 with M-W and starts it with
  // M-E; the drive sends FAST's sectors a bit at a time on DATA as the C64 turns CLK over (BOOT's bit loop: $0894,
  // its read of the bit at $08a2)
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/fast-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted fast-load\.d64/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on fast-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('SETLFS', { timeout: 30_000 });
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8', { timeout: 30_000 });
  const follow = bar.getByRole('button', { name: 'C64 + drive' });
  const drive = page.getByRole('region', { name: 'Drive code, live' });
  const where = drive.getByRole('status', { name: 'Where the drive\'s CPU is' });
  const code = drive.getByRole('table', { name: 'The drive\'s memory as code' });
  const regs = drive.getByRole('table', { name: 'The drive\'s registers' });
  const live = page.getByRole('region', { name: 'Live code' });
  /** the drive's PC as its registers have it */
  const drivePc = async () => ((await regs.locator('td').first().textContent()) ?? '').trim();

  await test.step('the drive\'s code beside the listing: its CPU in the DOS\'s idle loop, the listing with the C64\'s line', async () => {
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await expect(drive).toBeHidden();
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await expect(drive).toBeVisible();
    // (nothing is asked of it yet: the DOS's idle loop, or the disk controller's interrupt that comes every 8 ms)
    await expect(where).toContainText(/the DOS's idle loop|the disk controller/);
    // its line: the one row marked, at the PC its registers have, an instruction of the ROM
    await expect(code.locator('tr.at-pc')).toHaveCount(1);
    const pc = await drivePc();
    expect(pc).toMatch(/^[ef][0-9a-f]{3}$/);
    await expect(code.locator('tr.at-pc .live-adr')).toHaveText(pc);
    // the head, the motor, the LED and the serial bus's lines
    const state = drive.getByRole('group', { name: 'The drive and the serial bus' });
    await expect(state).toContainText(/Track 1[789]/);
    await expect(state).toContainText('ATN');
    await expect(state).toContainText('CLK');
    await expect(state).toContainText('DATA');
    // the C64 stands in the listing: its live code has the listing's place, beside the drive's code, and the
    // listing under it has its line marked
    await expect(live).toContainText(/Live code at \$[0-9a-f]{4}, in the listing/);
    await expect(live.locator('tr.at-pc')).toHaveCount(1);
    await expect(pcRow(page)).toHaveCount(1);
    const lb = (await listing(page).boundingBox())!, db = (await drive.boundingBox())!;
    expect(db.x).toBeGreaterThanOrEqual(lb.x + lb.width - 1);
    expect(lb.width).toBeGreaterThan(200);
    expect(db.width).toBeGreaterThan(180);
    // (the row of buttons still fits)
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await shot(page, 'reasm-follow-stopped');
  });

  await test.step('a step of the C64\'s moves the drive on by the same time: the instructions it ran are lit', async () => {
    const before = await pcAdr(page).textContent();
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).not.toHaveText(before ?? '');
    // (an instruction of the C64's is 2 to 7 cycles: the drive ran one or a few of its own)
    await expect.poll(() => code.locator('tr.lit').count()).toBeGreaterThan(0);
    expect(await code.locator('tr.lit').count()).toBeLessThan(8);
    await expect(code.locator('tr.at-pc')).toHaveCount(1);
  });

  await test.step('as the program runs both are live: the C64\'s code in the listing\'s place, the drive in its own code as it sends the file', async () => {
    // a breakpoint on the C64's read of a bit: the drive is in its own code at $05xx then
    await goTo(page, '08a2');
    await page.keyboard.press('Control+F8');
    // (Go to showed the listing: the live code again)
    await live.getByRole('radio', { name: 'LIVE' }).click();
    await bar.getByRole('button', { name: /^Continue/ }).click();
    // (running: the C64's code where its CPU is has the listing's place, with a switch back to the listing)
    await expect(live).toBeVisible();
    await expect(live).toContainText('The C64\'s code, live');
    await expect(where).toContainText('live');
    await expect(live.getByRole('radio', { name: 'LIVE' })).toHaveAttribute('aria-checked', 'true');
    // the breakpoint: the C64 at $08a2, a line of the listing's, in the live code; the drive in its own code
    await expect(pcAdr(page)).toHaveText('08a2', { timeout: 60_000 });
    await expect(live).toContainText('Live code at $08a2, in the listing');
    await expect(live.locator('tr.at-pc')).toHaveClass(/at-pc-bp/);
    await expect(where).toContainText('its own code in RAM');
    expect(await drivePc()).toMatch(/^05[0-9a-f]{2}$/);
    await expect(code.getByRole('row').filter({ hasText: /^0500/ })).toContainText('sei');
    await expect(code.locator('tr.at-pc')).toHaveCount(1);
    await expect(code.locator('tr.at-pc .live-adr')).toHaveText(await drivePc());
    await shot(page, 'reasm-follow-own-code');
    // the C64 turns CLK over and reads the bit: step by step the drive's loop goes round beside it
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) { await page.keyboard.press('F8'); seen.add(await drivePc()); }
    expect(seen.size).toBeGreaterThan(3);
    expect([...seen].every(a => /^05/.test(a))).toBe(true);
    await expect(code.getByRole('row').filter({ hasText: 'lda $1800' }).first()).toBeVisible();
  });

  await test.step('the listing instead of the live code while it runs, and the drive\'s code closed', async () => {
    // (without the breakpoint the run goes on to the end of the file)
    await goTo(page, '08a2');
    await page.keyboard.press('Control+F8');
    await live.getByRole('radio', { name: 'LIVE' }).click();
    await bar.getByRole('button', { name: /^Continue/ }).click();
    await expect(live).toBeVisible();
    // (the instructions each ran since it was drawn last are lit: the loops the two are in)
    await expect(live.locator('tr.lit').first()).toBeVisible();
    await expect(code.locator('tr.lit').first()).toBeVisible();
    await shot(page, 'reasm-follow-running');
    // the file is in: the C64 in its JMP to itself, the drive in its own code's last loop, a line marked in each
    await expect(live.locator('tr.at-pc')).toContainText('jmp', { timeout: 60_000 });
    await expect(where).toContainText('its own code in RAM');
    await expect(code.locator('tr.at-pc')).toHaveCount(1);
    await live.getByRole('radio', { name: 'LISTING' }).click();
    await expect(live.getByRole('table')).toHaveCount(0);
    await expect(live).toContainText('the program is running');
    await live.getByRole('radio', { name: 'LIVE' }).click();
    await expect(live.getByRole('table')).toHaveCount(1);
    await bar.getByRole('button', { name: 'Pause' }).click();
    await expect(bar.getByRole('button', { name: /^Continue/ })).toBeVisible();
    // (stopped: the live code where the run stands, the JMP to itself)
    await expect(live).toContainText(/Live code at \$[0-9a-f]{4}, in the listing/);
    await expect(live.locator('tr.at-pc')).toContainText('jmp');
    await drive.getByRole('button', { name: 'Close the drive\'s code' }).click();
    await expect(drive).toBeHidden();
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test("breakpoints in the drive's code: the whole C64 stops when the 1541's CPU gets to one, before its instruction, at each pass of the loader's loop, and a double-click runs the drive on to a line", async ({ app, page }) => {
  // fixtures/d64/fast-load.d64 (core media-log.test.ts): BOOT sends drive code to $0500 with M-W and starts it with
  // M-E. The drive's loop for a bit: $052d reads the bus until the C64 has turned CLK over, $0536 is the first
  // instruction after it has, $053e writes the bit to the bus
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/fast-load.d64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted fast-load\.d64/)).toBeVisible();
  await openSection(page, 'Disk');
  await page.getByRole('list', { name: 'Files on fast-load.d64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
  await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
  await waitForListing(page);
  await expect(listing(page)).toContainText('SETLFS', { timeout: 30_000 });
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY, the disk in drive 8', { timeout: 30_000 });
  const follow = bar.getByRole('button', { name: 'C64 + drive' });
  const drive = page.getByRole('region', { name: 'Drive code, live' });
  const where = drive.getByRole('status', { name: 'Where the drive\'s CPU is' });
  const code = drive.getByRole('table', { name: 'The drive\'s memory as code' });
  const regs = drive.getByRole('table', { name: 'The drive\'s registers' });
  const breaks = drive.getByRole('group', { name: 'Breakpoints in the drive\'s code' });
  const typed = breaks.getByRole('textbox', { name: 'Address of a new breakpoint in the drive\'s code' });
  const live = page.getByRole('region', { name: 'Live code' });
  const cont = bar.getByRole('button', { name: /^Continue/ });
  const drivePc = async () => ((await regs.locator('td').first().textContent()) ?? '').trim();
  const dot = (a: string) => code.getByRole('button', { name: `Drive breakpoint at $${a}` });
  await follow.click();
  await expect(drive).toBeVisible();

  await test.step('a breakpoint typed at an address not shown yet: the run stops as the drive starts the loader\'s code, before its first instruction', async () => {
    await expect(breaks.locator('.drv-bp')).toHaveCount(0);
    // (not an address: said, and nothing set)
    await typed.fill('05zz');
    await typed.press('Enter');
    await expect(toast(page, /is not an address of the drive's memory/)).toBeVisible();
    await expect(breaks.locator('.drv-bp')).toHaveCount(0);
    await typed.fill('$0500');
    await typed.press('Enter');
    await expect(toast(page, /^Breakpoint at \$0500 in the drive's code/)).toBeVisible();
    await expect(breaks.locator('.drv-bp')).toHaveCount(1);
    await expect(breaks.locator('.drv-bp')).toContainText('$0500');
    await expect(typed).toHaveValue('');
    await cont.click();
    await expect(toast(page, /^Stopped: drive 8 is at its breakpoint at \$0500, before the instruction there runs/)).toBeVisible({ timeout: 60_000 });
    await expect(cont).toBeVisible();
    // (the C64's side is its live code where it stands, no longer the running one)
    await expect(live).not.toContainText('The C64\'s code, live');
    await expect(live.locator('tr.at-pc')).toHaveCount(1);
    expect(await drivePc()).toBe('0500');
    await expect(where).toContainText('its own code in RAM');
    await expect(where).toContainText('at its breakpoint');
    // its line: the one that runs next, with the breakpoint's dot, and it has not run
    const at = code.locator('tr.at-pc');
    await expect(at).toHaveCount(1);
    await expect(at).toHaveClass(/at-pc-bp/);
    await expect(at).toContainText('sei');
    await expect(at).toHaveAttribute('title', 'The drive\'s CPU runs this instruction next');
    await expect(dot('0500')).toHaveAttribute('aria-pressed', 'true');
    await expect(breaks.locator('.drv-bp.at')).toHaveCount(1);
    await shot(page, 'reasm-drive-break');
    // (the row of buttons still fits)
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  await test.step('a step of the C64\'s lets the drive go: its first instruction has run', async () => {
    await page.keyboard.press('F8');
    await expect(where).not.toContainText('at its breakpoint');
    expect(await drivePc()).not.toBe('0500');
    await expect(code.getByRole('row').filter({ hasText: /^0500/ })).toHaveAttribute('title', /^Ran 1 time/);
  });

  await test.step('the dot before a line sets one, the list takes one off: the drive stops at each pass of its loop for a bit', async () => {
    await dot('0536').click();
    await expect(toast(page, /^Breakpoint at \$0536 in the drive's code/)).toBeVisible();
    await expect(dot('0536')).toHaveAttribute('aria-pressed', 'true');
    await expect(breaks.locator('.drv-bp')).toHaveCount(2);
    await breaks.getByRole('button', { name: 'Remove the drive\'s breakpoint at $0500' }).click();
    await expect(breaks.locator('.drv-bp')).toHaveCount(1);
    await expect(breaks.locator('.drv-bp')).toContainText('$0536');
    await expect(dot('0500')).toHaveAttribute('aria-pressed', 'false');
    // each Continue goes one bit on: the instruction has run once more each time the drive stands at it
    const row = code.getByRole('row').filter({ hasText: /^0536/ });
    const ran = async () => { const t = (await row.getAttribute('title')) ?? ''; const m = /it ran ([\d,]+) time/.exec(t); return m ? Number(m[1].replace(/,/g, '')) : 0; };
    let before = -1;
    for (let i = 0; i < 4; i++) {
      await cont.click();
      await expect(where).toContainText('at its breakpoint', { timeout: 60_000 });
      await expect(cont).toBeVisible();
      expect(await drivePc()).toBe('0536');
      await expect(code.locator('tr.at-pc')).toHaveClass(/at-pc-bp/);
      const n = await ran();
      if (before >= 0) expect(n).toBe(before + 1);
      before = n;
      // (the step that lets it go, so that the next Continue is seen to stop anew)
      await page.keyboard.press('F8');
      await expect(where).not.toContainText('at its breakpoint');
    }
  });

  await test.step('a double-click on a line runs on until the drive gets to it, with no breakpoint left there', async () => {
    await code.getByRole('row').filter({ hasText: /^053e/ }).locator('.live-text').dblclick();
    await expect.poll(drivePc, { timeout: 60_000 }).toBe('053e');
    await expect(cont).toBeVisible();
    await expect(code.locator('tr.at-pc')).toContainText('sta $1800');
    await expect(code.locator('tr.at-pc')).not.toHaveClass(/at-pc-bp/);
    await expect(where).not.toContainText('at its breakpoint');
    await expect(breaks.locator('.drv-bp')).toHaveCount(1);
    await expect(dot('053e')).toHaveAttribute('aria-pressed', 'false');
  });

  await test.step('a step of the drive\'s alone: one instruction of the 1541\'s at a time, by the button and by Ctrl+Alt+F8, the C64 following in time', async () => {
    const stepDrive = drive.getByRole('button', { name: 'Step the drive' });
    await expect(stepDrive).toBeEnabled();
    // from the write of the bit at $053e: dex, bne, and round the loop that waits for the C64 to turn CLK over
    await stepDrive.click();
    expect(await drivePc()).toBe('0541');
    await expect(code.locator('tr.at-pc')).toContainText('dex');
    // (the one instruction it ran is the one lit)
    await expect(code.locator('tr.lit')).toHaveCount(1);
    await expect(code.locator('tr.lit .live-adr')).toHaveText('053e');
    await page.keyboard.press('Control+Alt+F8');
    expect(await drivePc()).toBe('0542');
    await expect(code.locator('tr.at-pc')).toContainText('bne');
    await expect(code.locator('tr.lit .live-adr')).toHaveText('0541');
    const c64Before = await pcAdr(page).textContent();
    const seen: string[] = [], c64 = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const before = await drivePc();
      if (i % 2) await page.keyboard.press('Control+Alt+F8'); else await stepDrive.click();
      const now = await drivePc();
      expect(now).not.toBe(before);
      expect(now).toMatch(/^05[0-9a-f]{2}$/);
      await expect(code.locator('tr.at-pc .live-adr')).toHaveText(now);
      await expect(code.locator('tr.lit')).toHaveCount(1);
      await expect(code.locator('tr.lit .live-adr')).toHaveText(before);
      seen.push(now);
      c64.add((await pcAdr(page).textContent()) ?? '');
    }
    // the drive went round its loop, and the C64 moved on beside it: its bit loop turned CLK over for the drive
    expect(new Set(seen).size).toBeGreaterThan(5);
    expect(seen).toContain('052d');
    expect(c64.size).toBeGreaterThan(3);
    expect([...c64].some(a => a !== c64Before)).toBe(true);
    // no breakpoint was set by it, the run is stopped, and the row of buttons still fits
    await expect(breaks.locator('.drv-bp')).toHaveCount(1);
    await expect(cont).toBeVisible();
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await shot(page, 'reasm-drive-step');
  });

  await test.step('with none left the run goes on to the end of the file', async () => {
    await dot('0536').click();
    await expect(toast(page, /^Drive breakpoint \$0536 removed/)).toBeVisible();
    await expect(breaks.locator('.drv-bp')).toHaveCount(0);
    await cont.click();
    await expect(live).toBeVisible();
    await expect(live.locator('tr.at-pc')).toContainText('jmp', { timeout: 60_000 });
    await bar.getByRole('button', { name: 'Pause' }).click();
    await expect(cont).toBeVisible();
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

test('a G64 made without the key track its drive code looks for is mounted with the track put back: the Explorer says so, and the program finds its key in the whole C64', async ({ app, page }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  // fixtures/d64/keytrack-demo.g64 (packages/core/test/keytrack.test.ts): BOOT sends drive code of its own to the 1541,
  // which steps to track 41, reads with no SYNC and wants 256 bytes of $AC in a row; the program prints KEY FOUND or
  // NO KEY. On the image track 41 is nothing but zero bytes, as on the Preservers' image of Hunter's Moon
  await waitForListing(page);
  await openSection(page, 'Files');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/keytrack-demo.g64')] });
  await fromFileMenu(page, 'Mount disk images (D64, G64)…');
  await expect(toast(page, /^Mounted keytrack-demo\.g64: "KEY TRACK" \(G64\), 1 file/)).toBeVisible();
  await expect(toast(page, /^keytrack-demo\.g64 has no data on track 41, where the disk's own drive code looks for its key: bytes of \$AC read with no SYNC \(lda \$1c01 \/ cmp #\$ac in the file BOOT, kept XORed with \$05\)/)).toBeVisible();
  await openSection(page, 'Disk');
  const note = page.getByRole('note', { name: 'The image was repaired' });
  await expect(note).toContainText('Repaired when it was mounted: keytrack-demo.g64 has no data on track 41');
  await expect(note).toContainText('filled with that bit pattern as the image is opened, so the program gets its key as from the original disk; the file is not changed.');
  await shot(page, 'keytrack-1-mounted');
  // (the file on disk is as it was)
  const file = readFileSync(join(repoDir, 'fixtures/d64/keytrack-demo.g64'));
  expect(file.subarray(file.readUInt32LE(12 + 80 * 4) + 2, file.readUInt32LE(12 + 80 * 4) + 2 + 64).every(v => v === 0)).toBe(true);

  await test.step('the program run in the whole C64 finds its key on the disk as mounted', async () => {
    test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
    await page.getByRole('list', { name: 'Files on keytrack-demo.g64' }).getByRole('listitem').filter({ hasText: 'BOOT' }).click();
    await expect(toast(page, /^Loaded BOOT\.prg at \$0801/)).toBeVisible();
    await waitForListing(page);
    const panel = page.getByRole('complementary', { name: 'Debugger' });
    const bar = page.getByRole('group', { name: 'Debugging' });
    await runsIn(page, /whole C64/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the disk in drive 8', { timeout: 60_000 });
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByLabel('Text on the C64 screen')).toContainText('KEY FOUND', { timeout: 90_000 });
    await shot(page, 'keytrack-2-found');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });

  await test.step('ejecting the disk takes the note away', async () => {
    await page.getByRole('button', { name: 'Eject disk' }).click();
    await expect(note).toHaveCount(0);
  });
});

/** 10 SYS2061: a count of 16 bits in the two bytes after the code, the high one counted up every 256th round (some
 *  2 ms of the C64's) and round again in 0.6 s
 *    080d inc $0818 / 0810 bne $080d / 0812 inc $0819 / 0815 jmp $080d / 0818 .byte 0, 0 */
const COUNT16 = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xee, 0x18, 0x08, 0xd0, 0xfb, 0xee, 0x19, 0x08, 0x4c, 0x0d, 0x08, 0x00, 0x00];

test('Run back in the whole C64: the run goes back to the last watchpoint and the last breakpoint before it, where Continue stopped, past one that is off, and to the earliest time kept when none is on the way', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'count16.prg');
  writeFileSync(file, Uint8Array.from(COUNT16));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count16.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const row = (key: string | number) => table.locator(`tbody tr[data-key="${key}"]`);
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), adr = list.getByRole('textbox', { name: 'Address of the new stop' });
  const HIGH = 'a2073-2074', hits = row(HIGH).locator('.break-hits'), high = row(HIGH).locator('.break-value .break-byte');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const runBack = bar.getByRole('button', { name: /^Run back/ });

  await test.step('a watchpoint on the count\'s high byte, when it changes to 5; Continue stops at it three times, 0.6 s of the C64\'s apart', async () => {
    await page.keyboard.press('Control+Alt+b');
    await kind.selectOption('change');
    await adr.fill('$0819');
    await adr.press('Enter');
    await row(HIGH).getByRole('button', { name: 'Condition of the watchpoint on $0819' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Stop when').fill('value == 5');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(row(HIGH)).toContainText('when value == 5');
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    // (nothing to go back to where the run's past is kept from)
    await direction(bar, 'Backward');
    await expect(runBack).toBeDisabled();
    await direction(bar, 'Forward');
    for (const n of ['5w 5r', '261w 261r', '517w 517r']) {
      await page.keyboard.press('Control+Enter');
      await expect(hits).toHaveText(n);
      await expect(pcAdr(page)).toHaveText('0815');
      await expect(panel).toContainText('it was $04 and is $05 now');
    }
    await direction(bar, 'Backward');
    await expect(runBack).toBeEnabled();
  });

  await test.step('Run back: to the stop before, and the one before that, each as Continue left it; then to where the past is kept from', async () => {
    await runBack.click();
    await expect(hits).toHaveText('261w 261r');
    await expect(toast(page, /^Ran back [\d,]+ instructions to \d+\.\d+ s: the watchpoint on \$0819, after the instruction that wrote it/)).toBeVisible();
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(panel).toContainText('Stopped after');
    await expect(panel).toContainText('it was $04 and is $05 now');
    await expect(high).toHaveText(['05']);
    await expect(row(HIGH)).toHaveClass(/\bhere\b/);
    await shot(page, 'reasm-run-back');
    // (its key on Backward: Continue's)
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(panel).toContainText('it was $04 and is $05 now');
    // nothing stops it before that: the earliest time kept, the program's first instruction (its key on Forward:
    // Continue's with Alt)
    await direction(bar, 'Forward');
    await page.keyboard.press('Control+Alt+Enter');
    await expect(toast(page, /^Ran back to 0\.00 s, the earliest time the run's past is kept from/)).toBeVisible();
    await expect(pcAdr(page)).toHaveText('080d');
    await expect(hits).toHaveText('');
    await expect(high).toHaveText(['00']);
    await page.keyboard.down('Alt');
    await expect(runBack).toBeDisabled();
    await page.keyboard.up('Alt');
    // and on again the run is the one it was: Continue stops where it stopped first
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
  });

  await test.step('a breakpoint is where it stops too, the nearest first; one switched off is run past, backwards as forwards', async () => {
    await row(HIGH).getByRole('checkbox', { name: 'the watchpoint on $0819 is on' }).uncheck();
    await kind.selectOption('code');
    await adr.fill('0812');
    await adr.press('Enter');
    await expect(row(0x0812)).toBeVisible();
    // the INC that just ran, an instruction back: the high byte is 4 again; and its time before that, 256 rounds back
    await direction(bar, 'Backward');
    await runBack.click();
    await expect(toast(page, /^Ran back 1 instruction to \d+\.\d+ s: the breakpoint at \$0812/)).toBeVisible();
    await expect(pcAdr(page)).toHaveText('0812');
    await expect(high).toHaveText(['04']);
    await runBack.click();
    await expect(toast(page, /^Ran back 514 instructions to \d+\.\d+ s: the breakpoint at \$0812/)).toBeVisible();
    await expect(pcAdr(page)).toHaveText('0812');
    await expect(high).toHaveText(['03']);
    await row(0x0812).getByRole('checkbox').uncheck();
    await runBack.click();
    await expect(toast(page, /^Ran back to 0\.00 s, the earliest time the run's past is kept from/)).toBeVisible();
    await expect(pcAdr(page)).toHaveText('080d');
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

/** 10 SYS2061: the border has the next colour each frame (set at raster line 255)
 *    080d sei / 080e lda #$ff / 0810 cmp $d012 / 0813 bne $0810 / 0815 inc $d020 / 0818 cmp $d012 / 081b beq $0818 / 081d jmp $080e */
const BORDERS = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0x78, 0xa9, 0xff, 0xcd, 0x12, 0xd0, 0xd0, 0xfb, 0xee, 0x20, 0xd0, 0xcd, 0x12, 0xd0, 0xf0, 0xfb, 0x4c, 0x0e, 0x08];

test('Run back in the whole C64 shows the run\'s pictures the last first: an animation goes backwards on the screen, at the CPU speed picked, and Pause stops where the picture stands', async ({ app, page, workDir }) => {
  const vice = 'C:\\C64\\VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'borders.prg');
  writeFileSync(file, Uint8Array.from(BORDERS));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded borders.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  const bar = page.getByRole('group', { name: 'Debugging' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const speed = screen.getByRole('combobox', { name: 'CPU speed' });
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
  await expect(pcAdr(page)).toHaveText('080d');
  // (the screen and the debugger's panel are tabs in a window this wide: the screen while a run goes on, the panel as it stops)
  const tabs = page.getByRole('tablist', { name: 'Beside the listing' }), screenTab = tabs.getByRole('tab', { name: 'C64 screen' }), regsTab = tabs.getByRole('tab', { name: 'Registers' });
  await screenTab.click();
  await expect(screen.getByRole('img')).toBeVisible();
  /** the border's colour (a pixel of its top) each time it is another, as the screen draws: seen[] while it is watched */
  const watch = () => screen.getByRole('img').evaluate((cv: HTMLCanvasElement) => {
    const w = window as unknown as { seen: string[]; watching: boolean };
    w.seen = []; w.watching = true;
    const look = () => {
      if (!w.watching) return;
      const k = cv.width / 384, d = cv.getContext('2d')!.getImageData(Math.floor(5 * k), Math.floor(5 * k), 1, 1).data, c = `${d[0]},${d[1]},${d[2]}`;
      if (w.seen[w.seen.length - 1] !== c) w.seen.push(c);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const seen = () => page.evaluate(() => { const w = window as unknown as { seen: string[]; watching: boolean }; w.watching = false; return w.seen; });
  const border = () => screen.getByRole('img').evaluate((cv: HTMLCanvasElement) => { const k = cv.width / 384, d = cv.getContext('2d')!.getImageData(Math.floor(5 * k), Math.floor(5 * k), 1, 1).data; return `${d[0]},${d[1]},${d[2]}`; });
  const pause = bar.getByRole('button', { name: 'Pause' });

  // the colours in the order the program sets them: a run forwards at a quarter of the C64's speed, a colour 80 ms
  await speed.selectOption('0.25');
  await watch();
  await page.keyboard.press('Control+Enter');
  await expect(screenTab).toHaveAttribute('aria-selected', 'true');
  await expect(pause).toBeVisible();
  await page.waitForTimeout(2200);
  await pause.click();
  await expect(pcAdr(page)).toHaveText(/^08(0e|1[0358bd])$/);
  const order = await seen();
  expect(order.length).toBeGreaterThan(18);
  const next = new Map<string, string>();
  for (let i = 1; i < order.length; i++) next.set(order[i - 1], order[i]);
  expect(next.size).toBe(16);
  // on at the C64's speed for a while: some seconds of pictures to go back through
  await screenTab.click();
  await speed.selectOption('1');
  await page.keyboard.press('Control+Enter');
  await expect(pause).toBeVisible();
  await page.waitForTimeout(3000);
  await pause.click();
  await runBackOn(bar);

  await test.step('Run back at a quarter of the speed: each colour the screen shows is the one before the last, never the one after; each frame with its raster lines, writes and beam', async () => {
    await screenTab.click();
    await screenView(screen, 'Raster view', true);
    await speed.selectOption('0.25');
    const watched = Date.now();
    await watch();
    await regsTab.click();
    // (the screen is shown while it runs back, as while Continue runs)
    await page.keyboard.press('Control+Alt+Enter');
    await expect(bar).toContainText('RUNNING BACK');
    await expect(screenTab).toHaveAttribute('aria-selected', 'true');
    // (the checks below take about a second of it: 2.5 s in all, as the colours counted after Pause are)
    await page.waitForTimeout(1300);
    // each frame of the film with its raster lines, its write and the raster beam, as Continue shows the last frame:
    // the screen's 25 bad lines, the INC of the border at line 255, and the beam going up the frame as the film goes back
    await expect(screen.getByRole('group', { name: /^Cycles the VIC took, line by line/ })).toHaveAttribute('aria-label', /: 25 bad lines, sprite fetches on 0 lines, the CPU waited [\d,]+ cycles in the frame$/);
    await expect(screen.getByRole('group', { name: /^Writes to the VIC in the frame/ })).toHaveAttribute('aria-label', /: 1, \$D020 ×1$/);
    // (the beam's line each time it is another, with the time it was seen. At a quarter of the speed the beam goes
    // up a frame in 80 ms, 39 lines in 10: which way it went between two lines can be told only when they were seen
    // soon after one another, less than half a frame, 40 ms, apart. A busy computer draws the screen more seldom, and
    // two lines seen 100 ms apart say nothing of the way; then it is looked at for longer, until 20 steps can be told)
    const beamSeen = await screen.getByRole('group', { name: /^Raster beam\./ }).evaluate(async el => {
      const out: { line: number; at: number }[] = [];
      const told = () => out.filter((s, i) => i > 0 && s.at - out[i - 1].at < 35).length;
      for (let i = 0; i < 400 && (i < 80 || told() < 20); i++) {
        const m = /^Raster beam\. Line (\d+):/.exec(el.getAttribute('aria-label') ?? '');
        if (m && +m[1] !== out[out.length - 1]?.line) out.push({ line: +m[1], at: performance.now() });
        await new Promise(r => setTimeout(r, 10));
      }
      return out;
    });
    // (up the frame, round its top to its bottom: a step over the top ends on a higher line number, and has still
    // gone up; so the way round that is the shorter of the two)
    const steps = beamSeen.flatMap((s, i) => i > 0 && s.at - beamSeen[i - 1].at < 35 ? [(beamSeen[i - 1].line - s.line + 312) % 312 < 156] : []);
    const ups = steps.filter(up => up).length, downs = steps.length - ups;
    const beamSaid = `the beam's lines and when: ${beamSeen.map(s => `${s.line}@${Math.round(s.at - beamSeen[0].at)}`).join(' ')}`;
    expect(ups, beamSaid).toBeGreaterThan(8);
    expect(ups, beamSaid).toBeGreaterThan(2 * downs);
    await shot(page, 'reasm-run-back-film');
    await pause.click();
    // (the line the run stands at lit for a moment, as at a Pause going forwards)
    await expect(pcRow(page)).toHaveClass(/\bpc-flash\b/);
    await expect(toast(page, /^Paused at \d+\.\d+ s, [\d,]+ instructions back: no breakpoint or watchpoint stopped the run backwards on the way/)).toBeVisible();
    await expect(regsTab).toHaveAttribute('aria-selected', 'true');
    await screenTab.click();
    // (the last one seen is the picture of the run as it stands now: the frame shown had just been drawn, and the
    // border is set for the next one)
    const all = await seen(), now = await border(), took = Date.now() - watched;
    const back = all[all.length - 1] === now && next.get(all[all.length - 2]) === now ? all.slice(0, -1) : all;
    // (the first is the picture as the run stood; a colour is on the screen for 80 ms, so some 25 of them were in the
    // 2.5 s the checks take, and no more than the time it was watched has room for: a busy computer makes it longer)
    expect(back.length).toBeGreaterThan(12);
    expect(back.length, `${back.length} colours in ${took} ms`).toBeLessThan(Math.max(45, Math.ceil(took / 80 * 1.25) + 3));
    const wrong = back.slice(1).filter((c, i) => next.get(c) !== back[i]);
    expect(wrong, `the colours shown: ${back.join(' ')}`).toEqual([]);
    // the run stands where the picture stood
    const last = back[back.length - 1];
    expect(now).toBe(next.get(last));
    await expect(pcAdr(page)).toHaveText(/^08(0e|1[03])$/);
  });

  await test.step('and Continue from there goes forwards again: the colour after, each time', async () => {
    await watch();
    await regsTab.click();
    await page.keyboard.press('Control+Enter');
    await expect(pause).toBeVisible();
    await page.waitForTimeout(1200);
    await pause.click();
    // (the first one seen is the picture of the run as it stood, drawn on with the border as it is set; a run slower than
    // the C64 shows the frame before under the beam, so the colours go on from the one before it)
    const on = (await seen()).slice(1);
    expect(on.length).toBeGreaterThan(8);
    expect(on.slice(1).filter((c, i) => next.get(on[i]) !== c), `the colours shown: ${on.join(' ')}`).toEqual([]);
  });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
});

/** 10 SYS2061: the border has the keyboard's rows as they read with every column asked (no key: 15, light grey; with
 *  CTRL down, row 2: 11)
 *    080d sei / 080e lda #$00 / 0810 sta $dc00 / 0813 lda $dc01 / 0816 sta $d020 / 0819 jmp $0813 */
const KEYS_BORDER = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0x78, 0xa9, 0x00, 0x8d, 0x00, 0xdc, 0xad, 0x01, 0xdc, 0x8d, 0x20, 0xd0, 0x4c, 0x13, 0x08];

test('the keys of Run back are not left held in the C64: Ctrl+Alt+Enter with the C64\'s screen in focus, the run paused and on again past where it stood', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'keys.prg');
  writeFileSync(file, Uint8Array.from(KEYS_BORDER));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded keys.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  const bar = page.getByRole('group', { name: 'Debugging' });
  const screen = page.getByRole('region', { name: 'C64 screen' });
  await page.keyboard.press('Control+F5');
  await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
  const tabs = page.getByRole('tablist', { name: 'Beside the listing' }), screenTab = tabs.getByRole('tab', { name: 'C64 screen' });
  await screenTab.click();
  const picture = screen.getByRole('img').first();
  await expect(picture).toBeVisible();
  await screen.getByRole('combobox', { name: 'CPU speed' }).selectOption('1');
  const border = () => picture.evaluate((cv: HTMLCanvasElement) => { const k = cv.width / 384, d = cv.getContext('2d')!.getImageData(Math.floor(5 * k), Math.floor(5 * k), 1, 1).data; return `${d[0]},${d[1]},${d[2]}`; });
  const pause = bar.getByRole('button', { name: 'Pause' });
  // the border with no key held, and with CTRL held: the keys typed on the screen are the C64's
  await page.keyboard.press('Control+Enter');
  await expect(pause).toBeVisible();
  await page.waitForTimeout(1500);
  const free = await border();
  await picture.click();
  await page.keyboard.down('Control');
  await expect.poll(border).not.toBe(free);
  const ctrl = await border();
  await page.keyboard.up('Control');
  await expect.poll(border).toBe(free);
  await pause.click();
  await runBackOn(bar);

  // Ctrl+Alt+Enter with the screen in focus: Ctrl and Alt (C=) go down in the C64 where the run stands, and the run
  // goes back; they are let go while it does
  await screenTab.click();
  await picture.click();
  await page.keyboard.down('Control');
  await page.keyboard.down('Alt');
  await page.keyboard.press('Enter');
  await expect(bar).toContainText('RUNNING BACK');
  await page.keyboard.up('Alt');
  await page.keyboard.up('Control');
  await page.waitForTimeout(1200);
  await pause.click();
  await expect(toast(page, /^Paused at \d+\.\d+ s, [\d,]+ instructions back/)).toBeVisible();
  await runBackOn(bar);

  // on again, past where the run stood when it was sent back: no key is held there
  await bar.getByRole('button', { name: 'Continue' }).click();
  await expect(pause).toBeVisible();
  await page.waitForTimeout(4000);
  expect(await border(), `the border with CTRL held is ${ctrl}`).toBe(free);
  // and a key typed now is the only one held
  await screenTab.click();
  await picture.click();
  await page.keyboard.down('Control');
  await expect.poll(border).toBe(ctrl);
  await page.keyboard.up('Control');
  await expect.poll(border).toBe(free);
  await pause.click();
  await bar.getByRole('button', { name: 'Stop' }).click();
});

test('snapshots in the whole C64: the machine kept as it stands with a name, the C64 set back to it with the run recorded after it, a new run from one the run no longer goes through, and its Debug taken up again after Stop', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'count16.prg');
  writeFileSync(file, Uint8Array.from(COUNT16));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count16.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const row = (key: string | number) => table.locator(`tbody tr[data-key="${key}"]`);
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), adr = list.getByRole('textbox', { name: 'Address of the new stop' });
  const HIGH = 'a2073-2074', hits = row(HIGH).locator('.break-hits'), high = row(HIGH).locator('.break-value .break-byte');
  const panel = page.getByRole('complementary', { name: 'Debugger' });
  const bar = page.getByRole('group', { name: 'Debugging' });
  const snaps = bar.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');
  const back = bar.getByRole('button', { name: /^Back(?! o)/ });

  await test.step('a watchpoint on the count\'s high byte, when it changes to 5: Continue stops at it, and a snapshot is taken there', async () => {
    await page.keyboard.press('Control+Alt+b');
    await kind.selectOption('change');
    await adr.fill('$0819');
    await adr.press('Enter');
    await row(HIGH).getByRole('button', { name: 'Condition of the watchpoint on $0819' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Stop when').fill('value == 5');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(row(HIGH)).toContainText('when value == 5');
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    // (none yet: the box says so, and what a snapshot is)
    await expect(snaps).not.toContainText(/\d/);
    await snaps.click();
    await expect(box).toContainText('No snapshot is taken yet');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
    await snaps.click();
    await box.getByRole('button', { name: /^Take a snapshot/ }).click();
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$0815/)).toBeVisible();
    await expect(taken).toHaveCount(1);
    await expect(taken.first()).toContainText('Snapshot 1');
    await expect(taken.first()).toContainText('$0815');
    await expect(taken.first().locator('img')).toHaveJSProperty('complete', true);
    expect(await taken.first().locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(192);
    await expect(snaps).toContainText('1');
    // its name is the user's: the pen, a name, Enter (Esc leaves a name as it was, and the box open)
    await taken.first().getByRole('button', { name: 'Rename Snapshot 1' }).click();
    await box.getByLabel('Name of Snapshot 1').fill('Not this');
    await page.keyboard.press('Escape');
    await expect(taken.first()).toContainText('Snapshot 1');
    await taken.first().getByRole('button', { name: 'Rename Snapshot 1' }).click();
    await box.getByLabel('Name of Snapshot 1').fill('High is 5');
    await box.getByLabel('Name of Snapshot 1').press('Enter');
    await expect(taken.first()).toContainText('High is 5');
    await shot(page, 'reasm-snapshots');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('the run goes on, a second snapshot with its key; the first gone to is the machine as it stood, with the run recorded after it and the past before it', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('261w 261r');
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('517w 517r');
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 2 taken at \d+\.\d+ s, \$0815/)).toBeVisible();
    await expect(snaps).toContainText('2');
    await snaps.click();
    await expect(taken).toHaveCount(2);
    // (the newest first)
    await expect(taken.nth(0)).toContainText('Snapshot 2');
    await expect(taken.nth(1)).toContainText('High is 5');
    await box.getByRole('button', { name: 'Go to High is 5' }).click();
    await expect(box).toBeHidden();
    await expect(toast(page, /^The C64 is back at High is 5, \d+\.\d+ s\. What the run recorded after it stays/)).toBeVisible();
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(high).toHaveText(['05']);
    await expect(panel).toBeVisible();
    // the past before it is there: a step back from it; and Continue plays the run again as it went
    await direction(bar, 'Backward');
    await expect(back).toBeEnabled();
    await direction(bar, 'Forward');
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('261w 261r');
  });

  await test.step('something else done to the C64 before a snapshot\'s time: the run no longer goes through it, and going to it starts the run again from it', async () => {
    // back to the first, a register set by hand there: from here the run is a new one, the second snapshot not of it
    await page.keyboard.press('Control+Shift+F9');
    await expect(toast(page, /^The C64 is back at Snapshot 2, \d+\.\d+ s\. What the run recorded after it stays/)).toBeVisible();
    await expect(hits).toHaveText('517w 517r');
    await snaps.click();
    await box.getByRole('button', { name: 'Go to High is 5' }).click();
    await expect(hits).toHaveText('5w 5r');
    await panel.getByRole('button', { name: 'Register X' }).click();
    await panel.getByLabel('Register X').fill('$7f');
    await panel.getByLabel('Register X').press('Enter');
    await snaps.click();
    await box.getByRole('button', { name: 'Go to Snapshot 2' }).click();
    await expect(toast(page, /^The C64 is back at Snapshot 2, \d+\.\d+ s: the run starts again from it$/)).toBeVisible();
    await expect(hits).toHaveText('517w 517r');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(high).toHaveText(['05']);
    // (the past starts at it: no step back from it; a step on, and there is one)
    await direction(bar, 'Backward');
    await expect(back).toBeDisabled();
    await direction(bar, 'Forward');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080d');
    await direction(bar, 'Backward');
    await expect(back).toBeEnabled();
    await direction(bar, 'Forward');
  });

  await test.step('after Stop the snapshots are there: the Debug menu starts from one, its Debug taken up again; one is removed, and another program has none', async () => {
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await page.getByRole('menuitem', { name: /^High is 5 \(\d+\.\d+ s, \$0815 start\+8\)/ }).click();
    await expect(bar).toBeVisible();
    await expect(toast(page, /^The C64 is back at High is 5, \d+\.\d+ s: the run starts again from it, in the Debug it was taken in$/)).toBeVisible();
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(high).toHaveText(['05']);
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('261w 261r');
    await snaps.click();
    await taken.nth(0).getByRole('button', { name: 'Remove Snapshot 2' }).click();
    await expect(taken).toHaveCount(1);
    await expect(snaps).toContainText('1');
    await page.keyboard.press('Escape');
    // memory only has none to take: the box says why
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
    await runsIn(page, /memory only/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toBeVisible();
    await snaps.click();
    await expect(box.getByRole('button', { name: /^Take a snapshot/ })).toBeDisabled();
    await expect(box.getByRole('note')).toContainText('A snapshot needs the whole C64');
    // (the one of the whole C64's Debug is there, marked as of an earlier one)
    await expect(taken.first()).toContainText('Earlier Debug');
    await page.keyboard.press('Escape');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
    await runsIn(page, /whole C64/);
    // the same file opened again is another program in the window: its snapshots are gone
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    await page.getByRole('dialog', { name: 'The work is not saved' }).getByRole('button', { name: 'Do not save' }).click();
    await waitForListing(page);
    await page.getByRole('button', { name: 'What Debug runs in' }).click();
    await expect(page.getByRole('menuitem', { name: /^Debug from the start/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /High is 5/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
});

test('snapshots from a script: debug.live takes them by name where the run stops, reads the ones the debugger has, sets the C64 back to one, also after Stop, renames and lets them go', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'count.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count.prg at $0801')).toBeVisible();
  await waitForListing(page);
  const bar = page.getByRole('group', { name: 'Debugging' });
  const snaps = bar.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');
  const editor = page.locator('.scr-editor:visible');
  const printed = page.getByLabel('What the run printed');
  const asked = page.getByRole('list', { name: 'What the run asked the debugger' }).getByRole('listitem');
  const write = async (lines: string[]) => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(lines.join('\n') + '\n');
  };
  const runIt = () => page.locator('button.scr-run:visible').click();

  await test.step('debug.live. lists the snapshots\' own; Debug started in the whole C64 and run to the STX, a snapshot with a name there, six steps on and one with none', async () => {
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await editor.locator('.view-lines').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.type('debug.live.takeSn');
    await expect(page.locator('.suggest-widget.visible .monaco-list-row .label-name').first()).toHaveText('takeSnapshot');
    await page.keyboard.press('Escape');
    await write(['debug.clearBreakpoints();', 'debug.open({ machine: "c64", to: 0x081d });', 'const l = debug.live;', 'print(l.snapshots.length, l.snapshot());', 'l.takeSnapshot("first");', 'l.step(6);', 'l.takeSnapshot();']);
    await runIt();
    // (Debug started shows the listing) round the loop once: at the STX again, with two snapshots
    await expect(snaps).toContainText('2', { timeout: 60_000 });
    await expect(pcAdr(page)).toHaveText('081d');
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(printed).toHaveText('0 null');
    await expect(asked).toContainText(['the debugger: take the snapshot "first", then step 6 instructions, then take a snapshot']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await snaps.click();
    await expect(taken).toHaveCount(2);
    // (the newest first)
    await expect(taken.nth(0)).toContainText('Snapshot 1');
    await expect(taken.nth(1)).toContainText('first');
    await expect(taken.nth(1)).toContainText('$081d');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
  });

  await test.step('the script reads them as they were taken (registers, memory, what is not the same in two of them), sets the C64 back to the first and names the other', async () => {
    await write([
      'const l = debug.live, a = l.snapshot("first"), b = l.snapshot();',
      'print(l.snapshots.length, l.snapshots.map(s => s.name).join("|"), hex(a.pc), a.x, b.x, a.peek(0x0821), b.peek(0x0821), a.earlier, a.where.startsWith("$081d"), b.seconds > a.seconds);',
      'print(a.diff(b, 0x0800, 0x0900).map(r => hex(r.start) + "-" + hex(r.end)).join(","), a.diff(l, 0x0800, 0x0900).length, b.diff(l).length, a.screen().length, a.picture().width);',
      'l.restoreSnapshot(a);',
      'l.renameSnapshot(b, "second");',
    ]);
    await runIt();
    await expect(printed).toHaveText('2 first|Snapshot 1 $081d 1 2 0 1 false true true\n$0821-$0822 1 0 25 384', { timeout: 30_000 });
    await expect(asked).toContainText(['the debugger: set the C64 back to the snapshot "first", then name the snapshot "Snapshot 1" "second"'], { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('081d', { timeout: 30_000 });
    await write(['print(hex(debug.live.pc), debug.live.x, debug.live.peek(0x0821), debug.live.snapshots.map(s => s.name).join("|"));']);
    await runIt();
    await expect(printed).toHaveText('$081d 1 0 first|second', { timeout: 30_000 });
  });

  await test.step('after Stop the snapshots are read still, of an earlier Debug, and going to one takes its Debug up again; one that is not there is said', async () => {
    await page.getByRole('tab', { name: 'Listing' }).click();
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(bar).toBeHidden();
    await write(['const l = debug.live;', 'print(l.on, l.snapshots.length, l.snapshots[1].earlier, l.snapshot("none"));', 'l.restoreSnapshot("second");', 'l.restoreSnapshot("gone");']);
    await runIt();
    await expect(toast(page, /the debugger has no snapshot named "gone"/)).toBeVisible({ timeout: 30_000 });
    // (the Debug taken up again shows the listing)
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('081d', { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await expect(printed).toHaveText('false 2 true null');
    await write(['print(debug.live.on, hex(debug.live.pc), debug.live.x, debug.live.snapshot("second").earlier);']);
    await runIt();
    await expect(printed).toHaveText('true $081d 2 false', { timeout: 30_000 });
  });

  await test.step('a name taken again takes the place of the snapshot that had it; one is let go; in safe mode it is only said, and out of it every one goes', async () => {
    await write(['const l = debug.live;', 'l.step();', 'l.takeSnapshot("second");', 'l.removeSnapshot("first");']);
    await runIt();
    await expect(asked).toContainText(['the debugger: step, then take the snapshot "second", then let the snapshot "first" go'], { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(pcAdr(page)).toHaveText('0820', { timeout: 30_000 });
    await expect(snaps).toContainText('1');
    await snaps.click();
    await expect(taken).toHaveCount(1);
    await expect(taken.first()).toContainText('second');
    await expect(taken.first()).toContainText('$0820');
    await page.keyboard.press('Escape');
    await write(['print(debug.live.snapshots.length, hex(debug.live.snapshot().pc), debug.live.snapshot().peek(0x0821));', 'debug.live.clearSnapshots();']);
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(printed).toHaveText('1 $0820 2', { timeout: 30_000 });
    await expect(page.getByRole('list', { name: 'What the run would ask the debugger' }).getByRole('listitem')).toContainText(['the debugger: let every snapshot go']);
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(snaps).toContainText('1');
    await page.getByRole('tab', { name: 'Scripts' }).click();
    await page.getByRole('switch', { name: 'Safe mode' }).click();
    await runIt();
    await expect(asked).toContainText(['the debugger: let every snapshot go'], { timeout: 30_000 });
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(snaps).not.toContainText(/\d/);
    await expect(bar).toBeVisible();
  });
});

test('a snapshot saved to the library: a file of the library\'s Snapshots, shown there with the screen it had, Debug started from it again, and opened as a project', async ({ app, page, workDir, userData }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'count16.prg');
  writeFileSync(file, Uint8Array.from(COUNT16));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded count16.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  const list = page.getByRole('region', { name: 'Breakpoints' });
  const table = list.getByRole('table', { name: 'All breakpoints' });
  const row = (key: string | number) => table.locator(`tbody tr[data-key="${key}"]`);
  const kind = list.getByRole('combobox', { name: 'What the new stop is' }), adr = list.getByRole('textbox', { name: 'Address of the new stop' });
  const HIGH = 'a2073-2074', hits = row(HIGH).locator('.break-hits'), high = row(HIGH).locator('.break-value .break-byte');
  const bar = page.getByRole('group', { name: 'Debugging' });
  const snaps = bar.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');
  const folder = join(userData, 'library', 'Snapshots'), name = 'count16 - High is 5.vsf';
  const side = page.getByRole('list', { name: 'The library' });
  const cards = page.locator('.lib-tab .lib-card');
  const shown = page.locator('.lib-show');

  await test.step('a snapshot taken where the count\'s high byte is 5, named, and saved to the library from the Snapshots box', async () => {
    await page.keyboard.press('Control+Alt+b');
    await kind.selectOption('change');
    await adr.fill('$0819');
    await adr.press('Enter');
    await row(HIGH).getByRole('button', { name: 'Condition of the watchpoint on $0819' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Stop when').fill('value == 5');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('5w 5r');
    await expect(pcAdr(page)).toHaveText('0815');
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$0815/)).toBeVisible();
    await snaps.click();
    await taken.first().getByRole('button', { name: 'Rename Snapshot 1' }).click();
    await box.getByLabel('Name of Snapshot 1').fill('High is 5');
    await box.getByLabel('Name of Snapshot 1').press('Enter');
    await expect(box).toContainText('One saved to the library is kept as a file');
    const save = taken.first().getByRole('button', { name: 'Save High is 5 to the library' });
    await save.click();
    await expect(toast(page, `High is 5 is saved to the library: Snapshots\\${name}. The Library's Snapshots start Debug from it again, another day too`)).toBeVisible();
    await expect(save).toHaveClass(/dsnap-saved/);
    // the file: a VICE snapshot, with the C64's memory as it stood (the count's high byte 5) and Mimir's own module
    expect(readdirSync(folder)).toEqual([name]);
    const bytes = readFileSync(join(folder, name));
    expect(bytes.subarray(0, 18).toString('latin1')).toBe('VICE Snapshot File');
    expect(bytes.subarray(21, 26).toString('latin1')).toBe('C64SC');
    const mem = bytes.indexOf(Buffer.from('C64MEM\0', 'latin1'));
    expect(mem).toBeGreaterThan(0);
    expect(bytes[mem + 22 + 4 + 0x0819]).toBe(5);
    expect(bytes.indexOf(Buffer.from('MIMIR\0', 'latin1'))).toBeGreaterThan(mem);
    expect(bytes.toString('latin1')).toContain('"name":"High is 5"');
    expect(JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items).toMatchObject([{ kind: 'snapshots', file: name, name: 'High is 5', from: { project: 'count16' } }]);
    // (saved again under the same name: the library has it)
    await save.click();
    await expect(toast(page, `High is 5 is in the library already: Snapshots\\${name}`)).toBeVisible();
    expect(readdirSync(folder)).toEqual([name]);
    await page.keyboard.press('Escape');
  });

  await test.step('the run goes on and the Debug is stopped; the Library lists the snapshot under Snapshots, with its screen and where its CPU stood', async () => {
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('261w 261r');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
    // (the library in its tab alone, always in the tab row: no Library view in the side panel)
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Library' })).toHaveAttribute('aria-selected', 'true');
    await expect(side).toHaveCount(0);
    await expect(page.locator('.lib-tab .lib-group-head')).toHaveText(['Snapshots 1']);
    await expect(page.locator('.lib-tab').getByRole('tab', { name: /^Snapshots/ })).toContainText('1');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('High is 5');
    await expect(cards).toContainText(/snapshot, PC \$0815, \d+\.\d\d s/);
    await cards.first().click();
    await expect(shown.getByRole('heading', { name: 'High is 5' })).toBeVisible();
    await expect(shown).toContainText('PC $0815');
    await expect(shown).toContainText('Mimir\'s debugger');
    await expect(shown).toContainText(`Snapshots\\${name}`);
    // its picture: the screen as the VIC drew it (384 x 272), READY's light blue border and blue background in it
    const pic = shown.getByRole('img', { name: 'High is 5: the screen it had' });
    expect(await pic.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([384, 272]);
    const colours = await pic.evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, px = (x: number, y: number) => [...d.subarray((y * c.width + x) * 4, (y * c.width + x) * 4 + 3)].join(','); return [px(4, 4), px(200, 200)]; });
    expect(new Set(colours).size).toBe(2);
    await shot(page, 'library-snapshot');
  });

  await test.step('Debug from it: the whole C64 as the snapshot has it, at its PC with the count as it was, and the run goes on from there', async () => {
    await shown.getByRole('button', { name: 'Debug from it' }).click();
    await expect(toast(page, 'Debugging from High is 5: the C64 as the snapshot has it')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(bar).toContainText('the whole C64, gone on with from the snapshot');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(high).toHaveText('05');
    // (the count goes on from 5: the watchpoint stops it the next time its high byte becomes 5, 256 changes later)
    await page.keyboard.press('Control+Enter');
    await expect(hits).toHaveText('256w 256r');
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(high).toHaveText('05');
    // a double-click on its card in the Library tab starts it again, the Debug going on stopped for it
    await page.keyboard.press('F8');
    await page.getByRole('tab', { name: 'Library' }).click();
    await cards.first().dblclick();
    await expect(toast(page, 'Debugging from High is 5: the C64 as the snapshot has it').last()).toBeVisible({ timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('0815');
    await expect(hits).toHaveText('');
    await page.keyboard.press('Control+Shift+F5');
    await expect(bar).toBeHidden();
  });

  await test.step('renamed in the Library, its file says the new name; Open as a project opens it as a snapshot of VICE\'s opens', async () => {
    await page.getByRole('tab', { name: 'Library' }).click();
    await shown.getByRole('button', { name: 'Rename' }).click();
    await shown.getByLabel('Its name').fill('Five');
    await shown.getByLabel('Its name').press('Enter');
    const renamed = 'count16 - Five.vsf';
    await expect(toast(page, `Renamed: Snapshots\\${renamed}`)).toBeVisible();
    expect(readdirSync(folder)).toEqual([renamed]);
    expect(readFileSync(join(folder, renamed)).toString('latin1')).toContain('"name":"Five"');
    await shown.getByRole('button', { name: 'Open as a project' }).click();
    // (the work in the window has a watchpoint that is in no project: the app asks first, as for any file opened)
    const ask = page.getByRole('dialog', { name: 'The work is not saved' });
    await expect(ask).toContainText('Opening Five takes its place');
    await ask.getByRole('button', { name: 'Do not save' }).click();
    await expect(toast(page, /^Loaded count16 - Five\.prg at \$0200 from a Mimir snapshot "Five" of a C64, PC \$0815/)).toBeVisible();
    // (and Debug goes on from it, as from a snapshot of VICE's)
    await page.getByRole('tab', { name: 'Listing' }).click();
    await waitForListing(page);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64, gone on with from the snapshot', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('0815');
  });
});

test('a snapshot of the library takes the place of another program and of its Debug: the debugger\'s snapshots that are in no library are asked about first, and Debug starts from the snapshot', async ({ app, page, workDir, userData }) => {
  // (the user: "när man öppnar ett snapshot från library, ska den ersätta pågående debug/re-assembler. Om det finns
  // osparad data, låt då användaren få chansen att spara")
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const count = join(workDir, 'count16.prg'), other = join(workDir, 'chrout.prg');
  writeFileSync(count, Uint8Array.from(COUNT16));
  writeFileSync(other, Uint8Array.from(PRG));
  const bar = page.getByRole('group', { name: 'Debugging' });
  const snaps = bar.getByRole('button', { name: 'Snapshots' }), box = page.getByRole('dialog', { name: 'Snapshots' });
  const taken = box.getByRole('list', { name: 'Snapshots taken' }).getByRole('listitem');
  const folder = join(userData, 'library', 'Snapshots');
  const cards = page.locator('.lib-tab .lib-card');
  const ask = page.getByRole('dialog', { name: 'The debugger\'s snapshot is not saved' });

  await test.step('count16 debugged in the whole C64, a snapshot at its start named and saved to the library', async () => {
    await waitForListing(page);
    await stubDialogs(app, { open: [count] });
    await page.keyboard.press('Control+o');
    await expect(toast(page, 'Loaded count16.prg at $0801')).toBeVisible();
    await waitForListing(page);
    await runsIn(page, /whole C64/);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$080d/)).toBeVisible();
    await snaps.click();
    await taken.first().getByRole('button', { name: 'Rename Snapshot 1' }).click();
    await box.getByLabel('Name of Snapshot 1').fill('Count start');
    await box.getByLabel('Name of Snapshot 1').press('Enter');
    await taken.first().getByRole('button', { name: 'Save Count start to the library' }).click();
    await expect(toast(page, 'Count start is saved to the library: Snapshots\\count16 - Count start.vsf. The Library\'s Snapshots start Debug from it again, another day too')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('another program opened (count16\'s snapshot is in the library: nothing is asked) and debugged, a snapshot of it taken and not saved', async () => {
    await stubDialogs(app, { open: [other] });
    await page.keyboard.press('Control+o');
    await expect(toast(page, 'Loaded chrout.prg at $0801')).toBeVisible();
    await expect(page.getByRole('dialog', { name: /not saved/ })).toHaveCount(0);
    await waitForListing(page);
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('080f');
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$080f/)).toBeVisible();
  });

  await test.step('Debug from count16\'s snapshot asks about chrout\'s snapshot first: Cancel leaves the Debug going on as it was', async () => {
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await cards.first().dblclick();
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('The debugger\'s snapshot Snapshot 1 is in no library. Opening Count start takes the place of the program it is of: it would be gone.');
    await expect(ask.getByRole('button', { name: 'Save to the library' })).toBeFocused();
    await shot(page, 'library-snapshot-ask');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    await page.getByRole('tab', { name: 'Listing' }).click();
    await expect(bar).toBeVisible();
    await expect(pcAdr(page)).toHaveText('080f');
    await expect(snaps).toContainText('1');
    expect(readdirSync(folder)).toEqual(['count16 - Count start.vsf']);
  });

  await test.step('asked again, Save to the library: chrout\'s snapshot is a file of the library, then count16\'s snapshot takes the window\'s place and Debug starts from it', async () => {
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await cards.filter({ hasText: 'Count start' }).dblclick();
    await ask.getByRole('button', { name: 'Save to the library' }).click();
    await expect(toast(page, 'Snapshot 1 is saved to the library: Snapshots\\chrout - Snapshot 1.vsf. The Library\'s Snapshots start Debug from it again, another day too')).toBeVisible();
    expect(readdirSync(folder).sort()).toEqual(['chrout - Snapshot 1.vsf', 'count16 - Count start.vsf']);
    await expect(toast(page, /^Loaded count16 - Count start\.prg at \$0200 from a Mimir snapshot "Count start" of a C64, PC \$080d/)).toBeVisible({ timeout: 30_000 });
    await expect(toast(page, 'Debugging from Count start: the C64 as the snapshot has it')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('tab', { name: 'Listing' })).toHaveAttribute('aria-selected', 'true');
    await expect(bar).toContainText('the whole C64, gone on with from the snapshot');
    await expect(pcAdr(page)).toHaveText('080d');
    await shot(page, 'library-snapshot-replaced');
    // (chrout's Debug and its snapshots went with chrout: the debugger has none)
    await expect(snaps).not.toContainText(/\d/);
    // (the count goes on: its low byte counted in the C64's memory)
    await page.keyboard.press('F8');
    await expect(pcAdr(page)).toHaveText('0810');
  });

  await test.step('a snapshot of the program in the window takes the Debug\'s place only: Debug from it again, nothing asked', async () => {
    await page.keyboard.press('Control+F9');
    await expect(toast(page, /^Snapshot 1 taken at \d+\.\d+ s, \$0810/)).toBeVisible();
    await snaps.click();
    await taken.first().getByRole('button', { name: 'Save Snapshot 1 to the library' }).click();
    await expect(toast(page, /^Snapshot 1 is saved to the library: Snapshots\\.+\.vsf\./)).toBeVisible();
    const file = readdirSync(folder).find(f => f !== 'chrout - Snapshot 1.vsf' && f !== 'count16 - Count start.vsf');
    expect(file).toBeTruthy();
    // (of the program in the window: the work without a project the snapshot opened as, named after its file)
    expect(JSON.parse(readFileSync(join(userData, 'library', 'library.json'), 'utf8')).items).toContainEqual(expect.objectContaining({ file, from: { project: 'count16_-_Count_start' } }));
    await page.keyboard.press('Escape');
    await page.keyboard.press('F8');
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await page.locator(`.lib-tab .lib-card[title^="${file}"]`).dblclick();
    await expect(toast(page, 'Debugging from Snapshot 1: the C64 as the snapshot has it').last()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog', { name: /not saved/ })).toHaveCount(0);
    await expect(pcAdr(page)).toHaveText('0810');
    // (the same program: its snapshot taken in this Debug is still there)
    await expect(snaps).toContainText('1');
  });
});

test('the sprite pointers of a screen elsewhere than $0400 are named in the live code and the trace once the program has its screen there', async ({ app, page, workDir }) => {
  const vice = 'C:/C64/VICE';
  const found = () => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } };
  test.skip(!process.env.C64_ROMS && !found(), 'needs VICE\'s ROMs');
  const file = join(workDir, 'pointers.prg');
  // $080d: lda #$34 / sta $d018 / sta $0ff9 / sta $ffff / jmp *
  writeFileSync(file, Uint8Array.from([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0, 0, 0,
    0xa9, 0x34, 0x8d, 0x18, 0xd0, 0x8d, 0xf9, 0x0f, 0x8d, 0xff, 0xff, 0x4c, 0x18, 0x08]));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded pointers.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await runsIn(page, /whole C64/);
  await page.keyboard.press('Control+F5');
  await expect(pcAdr(page)).toHaveText('080d', { timeout: 30_000 });
  const live = page.getByRole('region', { name: 'Live code' }), next = page.getByRole('list', { name: 'Next instructions' });
  await live.getByRole('radio', { name: 'LIVE' }).click();
  const row = (a: string) => live.locator('tr.live-row', { has: page.locator('.live-adr', { hasText: a }) });
  // (the screen is READY's at $0400 yet: $0ff9 is a number)
  await expect(row('0812')).toContainText('sta $0ff9');
  await expect(row('0815')).toContainText('sta IRQ_VECTOR+1');
  await page.keyboard.press('F8');
  await page.keyboard.press('F8');
  await expect(pcAdr(page)).toHaveText('0812');
  await expect(row('0812')).toContainText('sta SPRITE_PTRS_0ff8+1');
  await expect(next).toContainText('sta SPRITE_PTRS_0ff8+1');
  await page.keyboard.press('F8');
  await page.getByRole('tab', { name: /^Debugger/ }).click();
  await page.getByRole('tablist', { name: 'The debugger\'s run' }).getByRole('tab', { name: /^Trace/ }).click();
  await expect(page.getByRole('table', { name: 'Trace of the run' })).toContainText('sta SPRITE_PTRS_0ff8+1');
});
