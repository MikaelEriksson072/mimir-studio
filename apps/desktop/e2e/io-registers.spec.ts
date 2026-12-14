/* An I/O register's address pointed at, the VIC-II's, the SID's or a CIA's (spec 14.3): what the register is and what
 * each of its bits controls, in the listing's box and in the Monaco editors' hover; on a store's operand also what the
 * store writes there, bit by bit. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { goTo, listing, stubDialogs, waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.waitForTimeout(400); if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

test('the listing: the pointer resting on a hardware address in an operand (an I/O register, a vector, a ROM routine) shows what it is and what the line writes', async ({ page }) => {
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

  // a vector: lda #<irq_08b7 / sta CINV at $083b, the IRQ's low byte
  await goTo(page, '$083b');
  await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^083b$/ }) }).locator('.syn-hw', { hasText: 'CINV' }).hover();
  await expect(tip).toContainText('$0314 CINV · KERNAL IRQ vector');
  await expect(tip).toContainText('As the KERNAL sets it: $ea31.');
  await expect(tip).toContainText('Written here: $b7 (#<irq_08b7), the low byte of the address');
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);

  // a ROM routine: jsr CLRSCR at $0810, what it is called with and changes
  await goTo(page, '$0810');
  await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^0810$/ }) }).locator('.syn-hw', { hasText: 'CLRSCR' }).hover();
  await expect(tip).toContainText('$e544 CLRSCR · KERNAL routine: clear the screen');
  await expect(tip).toContainText('Call: jsr $e544');
  await expect(tip).toContainText('It takes nothing in its registers.');
  await expect(tip).toContainText('Changes: A, X, Y');
  await shot(page, 'hw-clrscr');
  await page.mouse.move(5, 5);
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

  test('the hover on a vector and a ROM call: what is written to $0314, what SETNAM, CHROUT and PLOT are called with and give back', async ({ workDir: work, app, page }) => {
    const dir = join(work, 'calls');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'main.asm'), [
      'BasicUpstart2(start)', '.label CHROUT = $ffd2', 'start:', '  sei',
      '  lda #<irq', '  sta $0314', '  lda #>irq', '  sta $0315', '  cli',
      '  lda #4', '  ldx #<name', '  ldy #>name', '  jsr $ffbd',
      '  lda #$41', '  jsr CHROUT',
      '  clc', '  ldx #5', '  ldy #10', '  jsr $fff0', '  rts',
      'irq:', '  inc $d020', '  jmp $ea31', 'name: .text "FILE"', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.scr-editor .view-lines').waitFor();
    /** the value in the Here column of the row of `reg` in the hover's table */
    const here = (h: ReturnType<Page['locator']>, reg: string) => h.locator('tr').filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${reg.replace('/', '\\/')}$`) }) }).first().locator('td').last();

    // the IRQ vector's two bytes, as the label's (the names are known once the check has run)
    await expect(async () => {
      await page.keyboard.press('Escape');
      const v = await hoverAt(page, 'sta $0314');
      await expect(v).toContainText('$0314 CINV · KERNAL IRQ vector', { timeout: 2000 });
      await expect(v).toContainText('(#<irq), the low byte of the address', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    const hi = await hoverAt(page, 'sta $0315');
    await expect(hi).toContainText('$0315 CINV+1 · KERNAL IRQ vector');
    await expect(hi).toContainText('(#>irq), the high byte of the address');

    // SETNAM: what it is called with, and A and X/Y as the lines before it set them
    await page.keyboard.press('Escape');
    const nam = await hoverAt(page, 'jsr $ffbd');
    await expect(nam).toContainText('$ffbd SETNAM · KERNAL routine: set the file name');
    await expect(nam).toContainText('Call: jsr $ffbd');
    await expect(here(nam, 'A')).toHaveText('$04 (4)');
    await expect(here(nam, 'X/Y')).toHaveText(/^\$[0-9a-f]{4}$/);

    // CHROUT by a constant of the program's: the constant, then the routine, A = $41
    await page.keyboard.press('Escape');
    const out = await hoverAt(page, 'jsr CHROUT');
    await expect(out).toContainText('CHROUT — $ffd2');
    await expect(out).toContainText('KERNAL routine: write a character');
    await expect(out).toContainText('It goes through the vector at $0326 (IBSOUT).');
    await expect(here(out, 'A')).toHaveText('$41 (65)');

    // PLOT: the carry clear moves the cursor; what it gives back
    await page.keyboard.press('Escape');
    const plot = await hoverAt(page, 'jsr $fff0');
    await expect(plot).toContainText('$fff0 PLOT · KERNAL routine: read or move the cursor');
    await expect(here(plot, 'C')).toHaveText('0 (clear)');
    await expect(here(plot, 'X')).toHaveText('$05 (5)');
    await expect(here(plot, 'Y')).toHaveText('$0a (10)');
    await expect(plot).toContainText('Gives back');
    await shot(page, 'hw-plot');

    // the KERNAL's IRQ routine an IRQ of the program's ends in
    await page.keyboard.press('Escape');
    const irq = await hoverAt(page, 'jmp $ea31');
    await expect(irq).toContainText('$ea31 IRQ_HANDLER · KERNAL routine: the KERNAL\'s IRQ routine');
    await expect(irq).toContainText('jmp $ea31 at the end of a program\'s IRQ');
  });

  test('the hover on BASIC\'s routines and vectors: STROUT, GIVAYF with Y/A, FOUT, CHRGET in zero page, IMAIN, the warm start vector, READY', async ({ workDir: work, app, page }) => {
    const dir = join(work, 'basic');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'main.asm'), [
      'BasicUpstart2(start)', 'start:',
      '  lda #<msg', '  ldy #>msg', '  jsr $ab1e',
      '  ldy #<1000', '  lda #>1000', '  jsr $b391', '  jsr $bddd',
      '  jsr $73', '  sta $73',
      '  lda #<start', '  sta $0302', '  lda $a002', '  jmp $a474',
      'msg: .text "HI"', '  .byte 0', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.scr-editor .view-lines').waitFor();
    const here = (h: ReturnType<Page['locator']>, reg: string) => h.locator('tr').filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${reg.replace('/', '\\/')}$`) }) }).first().locator('td').last();

    // STROUT: the string's address in A/Y as the lines before it set it (the names are known once the check has run)
    await expect(async () => {
      await page.keyboard.press('Escape');
      const s = await hoverAt(page, 'jsr $ab1e');
      await expect(s).toContainText('$ab1e STROUT · BASIC routine: print a string', { timeout: 2000 });
      await expect(here(s, 'A/Y')).toHaveText(/^\$[0-9a-f]{4}$/, { timeout: 2000 });
    }).toPass({ timeout: 30_000 });

    // GIVAYF: the integer in Y (low) and A (high); FAC is no register, so no value
    await page.keyboard.press('Escape');
    const g = await hoverAt(page, 'jsr $b391');
    await expect(g).toContainText('$b391 GIVAYF · BASIC routine: a signed integer to FAC');
    await expect(here(g, 'Y/A')).toHaveText('$03e8');
    await expect(g).toContainText('Gives back');
    await shot(page, 'hw-givayf');

    // FOUT: what it gives back, and how to print FAC
    await page.keyboard.press('Escape');
    const f = await hoverAt(page, 'jsr $bddd');
    await expect(f).toContainText('$bddd FOUT · BASIC routine: FAC to text');
    await expect(f).toContainText('$0100 (A the low byte, Y the high)');
    await expect(f).toContainText('jsr $bddd / jsr $ab1e (STROUT) prints FAC');

    // CHRGET in zero page, as a jsr's operand; a store to $73 is a variable of the program's
    await page.keyboard.press('Escape');
    const c = await hoverAt(page, 'jsr $73');
    await expect(c).toContainText('$0073 CHRGET · BASIC routine: get the next character of the BASIC text');
    await expect(c).toContainText('Clear: a digit, 0-9');
    await page.keyboard.press('Escape');
    await hoverAt(page, 'sta $73');
    await page.waitForTimeout(800);
    await expect(page.locator('.monaco-hover:not(.hidden)', { hasText: 'CHRGET' })).toHaveCount(0);

    // BASIC's main loop vector, and what the store writes to it
    await page.keyboard.press('Escape');
    const m = await hoverAt(page, 'sta $0302');
    await expect(m).toContainText('$0302 IMAIN · BASIC main loop vector');
    await expect(m).toContainText('As BASIC sets it: $a483.');
    await expect(m).toContainText('(#<start), the low byte of the address');

    // the warm start vector in the BASIC ROM
    await page.keyboard.press('Escape');
    const w = await hoverAt(page, 'lda $a002');
    await expect(w).toContainText('$a002 BASIC_WARM · BASIC warm start vector');
    await expect(w).toContainText('In the BASIC ROM: $e37b.');

    // READY. does not return: it is jumped to
    await page.keyboard.press('Escape');
    const r = await hoverAt(page, 'jmp $a474');
    await expect(r).toContainText('$a474 READY · BASIC routine: BASIC\'s READY.');
    await expect(r).toContainText('Call: jmp $a474');
    await expect(r).toContainText('It goes through the vector at $0302 (IMAIN).');
  });

  test('the hover on an instruction: what it does, the flags it changes and how, those it reads, its opcode, mode, bytes and cycles as the line assembled; an undocumented one in detail', async ({ workDir: work, app, page }) => {
    const dir = join(work, 'ins');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'main.asm'), [
      'BasicUpstart2(start)', '.label table = $c010', '.label ptr = $fb', 'start:', '  ldx #0', 'loop:',
      '  lda table,x', '  adc #1', '  lax ptr', '  sta $d020', '  inx', '  bne loop', '  jmp ($0314)', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.scr-editor .view-lines').waitFor();
    /** Monaco's hover on the mnemonic of the line with `text` (Ctrl+K Ctrl+I, as the pointer) */
    const hoverMn = async (text: string) => {
      await page.keyboard.press('Escape');
      await page.locator('.scr-editor .view-lines').click();
      await page.keyboard.press('Control+f');
      await page.keyboard.press('Control+a');
      await page.keyboard.type(text);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Home');
      await page.keyboard.press('Control+k');
      await page.keyboard.press('Control+i');
      return page.locator('.monaco-hover:not(.hidden)');
    };

    // as the line assembled (once the check has run): the opcode, its mode, bytes and cycles; each flag with how
    await expect(async () => {
      const h = await hoverMn('lda table,x');
      await expect(h).toContainText('lda — load A', { timeout: 2000 });
      await expect(h).toContainText('$bd absolute,x · 3 bytes · cycles 4, 5 when the index crosses a page', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    const h = page.locator('.monaco-hover:not(.hidden)');
    await expect(h).toContainText('Loads A with the value.');
    await expect(h).toContainText('A = M');
    await expect(h).toContainText('Flags: N·····Z·');
    await expect(h).toContainText('N bit 7 of the result');
    await expect(h).toContainText('Z set when the result is 0');
    await expect(h).not.toContainText('Reads');
    await shot(page, '45-asm-instruction-hover');

    // the carry and overflow of an addition, and the flags it reads
    const a = await hoverMn('adc #1');
    await expect(a).toContainText('adc — add with carry');
    await expect(a).toContainText('$69 immediate · 2 bytes · cycles 2');
    await expect(a).toContainText('Flags: NV····ZC');
    await expect(a).toContainText('V set when the signed result is past -128..127');
    await expect(a).toContainText('C set when the sum is past $ff (the carry out)');
    await expect(a).toContainText('Reads: C D');
    await expect(a).toContainText('Clear the carry (CLC) before an addition');

    // an undocumented one: its opcode exactly (zero page, by ptr's value), what it does, its other names
    const l = await hoverMn('lax ptr');
    await expect(l).toContainText('lax — undocumented opcode');
    await expect(l).toContainText('$a7 zero page · 2 bytes · cycles 3');
    await expect(l).toContainText('Loads A and X with the same byte.');
    await expect(l).toContainText('A = X = M');
    await expect(l).toContainText('Flags: N·····Z·');
    await expect(l).toContainText('N bit 7 of the result');
    await shot(page, '46-asm-undocumented-hover');

    // a store changes none
    const s = await hoverMn('sta $d020');
    await expect(s).toContainText('sta — store A');
    await expect(s).toContainText('$8d absolute · 3 bytes · cycles 4');
    await expect(s).toContainText('Flags: none change');

    // a branch: the flag it reads, the cycles to its target (in the same page)
    const b = await hoverMn('bne loop');
    await expect(b).toContainText('bne — branch if not equal');
    await expect(b).toContainText('$d0 relative · 2 bytes · cycles 2, 3 when it branches');
    await expect(b).not.toContainText('another page');
    await expect(b).toContainText('Reads: Z');

    // jmp through a pointer: the 6502's page bug
    const j = await hoverMn('jmp ($0314)');
    await expect(j).toContainText('$6c indirect · 3 bytes · cycles 5');
    await expect(j).toContainText('takes the high byte of the address from $xx00');
  });

  test('a Kick Assembler .var in the editor: the hover says its value, that it is a .var and the line that declares it; the suggestions offer it with the same; the zero page map names its byte', async ({ workDir: work, app, page }) => {
    const dir = join(work, 'varedit');
    mkdirSync(dir, { recursive: true });
    // (the user's source, with a .var that is no whole number beside it)
    writeFileSync(join(dir, 'main.asm'), ['// test_asm', '', '', '.var test = $fb', '.var tempo = 1.5', 'BasicUpstart2(start)', '', 'start:', '        inc test', '        rts', ''].join('\n'));
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    const editor = page.locator('.scr-editor').first();

    await test.step('the hover on test in inc test', async () => {
      await expect(async () => {
        await page.keyboard.press('Escape');
        const h = await hoverAt(page, 'inc test');
        await expect(h).toContainText('test — $00fb', { timeout: 2000 });
        await expect(h).toContainText('a .var · main.asm line 4', { timeout: 2000 });
        await expect(h).toContainText('the value it has as the assembly ends', { timeout: 2000 });
      }).toPass({ timeout: 30_000 });
      await page.keyboard.press('Escape');
    });

    const focused = page.locator('.monaco-editor .suggest-widget.visible .monaco-list-row.focused');
    await test.step('the suggestions: te in an operand gives test, with its value and what it is; Tab takes it', async () => {
      await editor.locator('.view-lines').click();
      await expect(editor.locator('.inputarea')).toBeFocused();
      await page.keyboard.press('Control+Home');
      for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('dec tes');
      await expect(focused.locator('.label-name')).toHaveText('test');
      await expect(focused).toHaveAttribute('aria-label', /\$00fb · a \.var · main\.asm line 4/);
      await page.keyboard.press('Tab');
      await expect(editor.locator('.view-line', { hasText: /^\s*dec\stest$/ })).toHaveCount(1);
      await expect(page.locator('.scr-check')).toContainText('Ready');
    });

    await test.step('a .var that is no whole number is offered with the number it is', async () => {
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.type('.print tem');
      await expect(focused.locator('.label-name')).toHaveText('tempo');
      await expect(focused).toHaveAttribute('aria-label', /1\.5 · a \.var · main\.asm line 5/);
      await page.keyboard.press('Tab');
      await expect(editor.locator('.view-line', { hasText: /^\s*\.print\stempo$/ })).toHaveCount(1);
      await expect(page.locator('.scr-check')).toContainText('Ready');
    });

    await test.step('the zero page map: $fb with the name the .var gives it', async () => {
      await page.getByRole('tab', { name: /^Zero page/ }).click();
      const used = page.getByRole('tabpanel', { name: 'Zero page' }).getByRole('list', { name: 'The bytes the program uses' }).getByRole('listitem');
      await expect(used).toHaveCount(1);
      await expect(used.first().locator('button.mono').first()).toHaveText('$fb');
      await expect(used.first()).toContainText('test');
    });
  });
});
