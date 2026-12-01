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

  await test.step('Alt+F8 runs to the cursor (it starts the debugger); a stop on a byte being written stops the run before the instruction that writes it', async () => {
    await goTo(page, '0816');
    await page.keyboard.press('Alt+F8');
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
    // X: a click makes its value a field, Enter takes what is typed; what is no byte is not taken
    await panel.getByRole('button', { name: 'Register X' }).click();
    await panel.getByLabel('Register X').fill('$1ff');
    await panel.getByLabel('Register X').press('Enter');
    await expect(panel.getByLabel('Register X')).toHaveAttribute('aria-invalid', 'true');
    await panel.getByLabel('Register X').fill('$02');
    await panel.getByLabel('Register X').press('Enter');
    await expect(regs.locator('tr', { hasText: /^X/ })).toContainText('$02');
    await expect(regs.locator('tr', { hasText: /^X/ })).toHaveClass(/\bchg\b/);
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
    const poke = panel.getByRole('form', { name: 'Change memory' });
    await poke.getByLabel('Address to write at').fill('nowhere');
    await poke.getByLabel('Bytes to write').fill('01');
    await poke.getByRole('button', { name: 'Write' }).click();
    await expect(panel.getByRole('alert')).toContainText('The address is $hex, a number or a name');
    await poke.getByLabel('Address to write at').fill('var_0821');
    await poke.getByRole('button', { name: 'Write' }).click();
    await expect(watch).toContainText('01');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    // the PC moved to another instruction: it is the one that runs next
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
    await expect(regs.locator('tr', { hasText: /^X/ })).toContainText('$03');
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
    await expect(regs.locator('tr', { hasText: /^X/ })).toContainText('$02');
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
    const keys = bar.getByLabel('Keys on the C64 screen');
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
  });

  await test.step('a tape inserted is in the datasette, PLAY down, when the next Debug starts', async () => {
    await stubDialogs(app, { open: [join(repoDir, 'fixtures/tap/loader-start-demo.tap')] });
    await fromFileMenu(page, 'Insert tape image (TAP, T64)…');
    await expect(toast(page, /^Inserted loader-start-demo\.tap/)).toBeVisible();
    await page.keyboard.press('Control+F5');
    await expect(bar).toContainText('the whole C64: RUN typed at READY, the tape in the datasette with PLAY down', { timeout: 30_000 });
    await expect(pcAdr(page)).toHaveText('080d');
    await bar.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toBeHidden();
  });
});
