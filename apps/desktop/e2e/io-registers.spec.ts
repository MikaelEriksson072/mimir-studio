/* An I/O register's address pointed at, the VIC-II's, the SID's or a CIA's (spec 14.3): what the register is and what
 * each of its bits controls, in the listing's box and in the Monaco editors' hover; on a store's operand also what the
 * store writes there, bit by bit. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { goTo, listing, stubDialogs, waitForListing } from './helpers';

test('the listing: the pointer resting on an I/O register in an operand (the VIC-II\'s, a CIA\'s) shows what its bits control and what the store writes', async ({ page }) => {
  await waitForListing(page);
  // the demo's lda #$1b / sta VIC_SCREEN_CTRL1 at $0831
  await goTo(page, '$0831');
  const row = listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0831$/ }) });
  const name = row.locator('.syn-hw', { hasText: 'VIC_SCREEN_CTRL1' });
  await name.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('$d011 VIC_SCREEN_CTRL1 · VIC-II control register 1');
  await expect(tip).toContainText('Written here: $1b = %00011011 (27)');
  // each field with what it controls and its value in $1b
  const fields = await tip.locator('tbody tr').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('td')].map(td => td.textContent)));
  expect(fields.map(f => [f[0], f[1], f[3]])).toEqual([['7', 'RST8', '0'], ['6', 'ECM', '0'], ['5', 'BMM', '0'], ['4', 'DEN', '1'], ['3', 'RSEL', '1'], ['2-0', 'YSCROLL', '3']]);
  expect(fields[3][2]).toContain('Screen on');
  // the pointer away: gone
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);

  // a CIA's register: lda #$7f / sta CIA1_ICR / sta CIA2_ICR at $081c, all of both CIAs' interrupts off
  await goTo(page, '$081e');
  const cia = listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0821$/ }) }).locator('.syn-hw', { hasText: 'CIA2_ICR' });
  await cia.hover();
  await expect(tip).toContainText('$dd0d CIA2_ICR · CIA 2 interrupt control');
  await expect(tip).toContainText('NMI');
  // (past the store to CIA 1 before it)
  await expect(tip).toContainText('Written here: $7f = %01111111 (127)');
  await expect(tip.locator('tbody tr').first().locator('td').last()).toHaveText('0: off');
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
});

test.describe('the Assembler', () => {
  test.use({ start: 'none' });

  /** Monaco's hover on the last character of `text`, found at the end of its line (Ctrl+K Ctrl+I, as the pointer) */
  const hoverAt = async (page: Page, text: string) => {
    await page.locator('.scr-editor .view-lines').click();
    await page.keyboard.press('Control+f');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    // (each text is at its line's end: the cursor goes on its last character)
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Control+k');
    await page.keyboard.press('Control+i');
    return page.locator('.monaco-hover:not(.hidden)');
  };

  test('the hover on an I/O register: a number, a constant, a hardware name and a mirror, with what a store writes; the SID, a CIA and the 6510 port', async ({ workDir: work, app, page }) => {
    const dir = join(work, 'vic');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'main.asm'), [
      'BasicUpstart2(start)', '.const MODE = $3b', '.label border = $d020', 'start:',
      '  lda #MODE', '  sta $d011', '  lda #14', '  ldx #0', '  sta border', '  lda $d051', 'loop:', '  sta VIC_SPR_ENABLE',
      '  lda #$1f', '  sta $d418', '  lda #%11000110', '  sta $dd00', '  lda $dc01',
      '  lda #$35', '  sta $01', '  rts', '  .byte $01', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.scr-editor .view-lines').waitFor();

    // a number: the register, its bits, and the value the constant gives (MODE)
    await expect(async () => {
      await page.keyboard.press('Escape');
      const h = await hoverAt(page, 'sta $d011');
      await expect(h).toContainText('$d011 VIC_SCREEN_CTRL1 · VIC-II control register 1', { timeout: 2000 });
      await expect(h).toContainText('Written here: $3b = %00111011 (59)', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    const h = page.locator('.monaco-hover:not(.hidden)');
    await expect(h.locator('tr', { hasText: 'BMM' })).toContainText('Bitmap mode');
    await expect(h.locator('tr', { hasText: 'BMM' }).locator('td').last()).toHaveText('1');
    await expect(h.locator('tr', { hasText: 'YSCROLL' }).locator('td').last()).toHaveText('3');

    // a constant at a register: its name and value, then the register (14 past an ldx)
    await expect(async () => {
      await page.keyboard.press('Escape');
      const c = await hoverAt(page, 'sta border');
      await expect(c).toContainText('border — $d020', { timeout: 2000 });
      await expect(c).toContainText('a constant', { timeout: 2000 });
      await expect(c).toContainText('VIC-II border colour', { timeout: 2000 });
      await expect(c).toContainText('Written here: $0e', { timeout: 2000 });
      await expect(c).toContainText('14 light blue', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });

    // a mirror read: which register, nothing written
    await page.keyboard.press('Escape');
    const m = await hoverAt(page, 'lda $d051');
    await expect(m).toContainText('A mirror of $d011');
    await expect(m).not.toContainText('Written here');

    // the hardware name, under a label: other code can come there, so no value
    await page.keyboard.press('Escape');
    const s = await hoverAt(page, 'sta VIC_SPR_ENABLE');
    await expect(s).toContainText('$d015 VIC_SPR_ENABLE · VIC-II sprites on');
    await expect(s).toContainText('1: sprite 7 is shown');
    await expect(s).not.toContainText('Written here');

    // the SID's volume and the filter's low-pass
    await page.keyboard.press('Escape');
    const v = await hoverAt(page, 'sta $d418');
    await expect(v).toContainText('$d418 SID_MODE_VOL · SID filter mode and volume');
    await expect(v).toContainText('Write only; the KERNAL sets $00.');
    await expect(v).toContainText('Written here: $1f');
    await expect(v.locator('tr', { hasText: 'VOL' }).locator('td').last()).toHaveText('15');
    await expect(v.locator('tr', { hasText: 'Low-pass' }).locator('td').last()).toHaveText('1');

    // CIA 2's port A: the VIC-II's bank from %10 in bits 0-1
    await page.keyboard.press('Escape');
    const b = await hoverAt(page, 'sta $dd00');
    await expect(b).toContainText('$dd00 CIA2_PRA · CIA 2 port A');
    await expect(b.locator('tr', { hasText: 'VA15-VA14' }).locator('td').last()).toHaveText('bank 1 at $4000');

    // CIA 1's port B read: the keyboard's rows and joystick 1, nothing written
    await page.keyboard.press('Escape');
    const k = await hoverAt(page, 'lda $dc01');
    await expect(k).toContainText('$dc01 CIA1_PRB · CIA 1 port B');
    await expect(k).toContainText('joystick 1 fire');
    await expect(k).not.toContainText('Written here');

    // the 6510's port: $35 written, and what the CPU sees then
    await page.keyboard.press('Escape');
    const p = await hoverAt(page, 'sta $01');
    await expect(p).toContainText('$0001 CPU_PORT · 6510 port');
    await expect(p).toContainText('Written here: $35 = %00110101 (53), $a000 · $d000 · $e000: RAM · I/O · RAM');
    // (the row whose name is the field's: LORAM's text names HIRAM too)
    const field = (n: string) => p.locator('tr').filter({ has: page.locator('td:nth-child(2)', { hasText: new RegExp(`^${n}$`) }) }).locator('td').last();
    await expect(field('HIRAM')).toHaveText('0');
    await expect(field('CHAREN')).toHaveText('1');
    await expect(field('LORAM')).toHaveText('1');

    // $01 in a .byte is no address: no port
    await page.keyboard.press('Escape');
    await hoverAt(page, '.byte $01');
    await page.waitForTimeout(800);
    await expect(page.locator('.monaco-hover:not(.hidden)', { hasText: '6510' })).toHaveCount(0);
  });
});
