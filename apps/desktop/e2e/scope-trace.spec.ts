/* Format assist's scope trace and its rule for loops (spec 10.7, Format assist): lines beside the code from each branch and
 * JMP to its label, switched on in the Format menu, in Settings or the palette, lit at the caret, clicked to go to the
 * other end; and the code of a loop a step further in as it comes to be, out again when it is no more. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settledBox, stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** a folder with `files` opened as an Assembler project, the app started with `prefs` */
async function openFolder(app: ElectronApplication, page: Page, dir: string, files: Record<string, string>, prefs: Record<string, unknown> = {}): Promise<void> {
  mkdirSync(dir);
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t);
  if (Object.keys(prefs).length) {
    await page.evaluate(p => { for (const [k, v] of Object.entries(p)) localStorage.setItem(`kr.${k}`, JSON.stringify(v)); }, prefs);
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
  }
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').first().waitFor();
}
/** the line drawn from the jumps on `from` to the label on `to` */
const drawn = (editor: Locator, from: string, to: number) => editor.locator(`.asm-trace g[data-from="${from}"][data-to="${to}"]`);
/** the Format button's menu, one of its switches clicked */
const pick = async (page: Page, name: RegExp) => {
  await page.locator('.asm-toolbar').getByRole('button', { name: 'Format the source' }).click();
  await page.getByRole('menu').getByRole('menuitemcheckbox', { name }).click();
};
/** the caret in line `n`, at its start */
const toLine = async (page: Page, editor: Locator, n: number) => {
  await editor.locator('.inputarea').focus();
  await page.keyboard.press('Control+Home');
  for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
};
const SOURCE = [
  'BasicUpstart2(start)', //                1
  'start:  ldy #24', //                     2
  'row:    ldx #39', //                     3
  'col:    lda text,x', //                  4
  '        beq skip', //                    5
  '        sta $0400,x', //                 6
  'skip:   dex', //                         7
  '        bpl col', //                     8
  '        dey', //                         9
  '        bpl row', //                     10
  '        jmp far', //                     11
  '        jmp *', //                       12
  'text:   .byte 1, 2, 3', //               13
  '#import "far.asm"', //                   14
  '',
].join('\n');

test('scope trace in the Assembler: lines from each branch and jmp to its label, switched on in the Format menu; lit at the caret with the names marked, a click goes to the other end, also into another file; they follow what is typed and folded; kept, and off again in Settings', async ({ workDir, app, page }) => {
  const dir = join(workDir, 'trace');
  await openFolder(app, page, dir, { 'main.asm': SOURCE, 'far.asm': 'far:    lda $d012\n        bne far\n        rts\n' });
  const editor = page.locator('.scr-editor').first(), trace = editor.locator('.asm-trace'), disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const row = (text: string | RegExp) => editor.locator('.view-line', { hasText: text });
  const middle = async (l: Locator) => { const b = (await settledBox(l)); return b.y + b.height / 2; };
  await expect(page.locator('.scr-check')).toContainText('Ready');

  await test.step('off as the app comes; the menu turns it on, and the gutter gets room for the lines', async () => {
    await expect(trace).toBeHidden();
    const code = (await settledBox(row('start:'))).x;
    await pick(page, /^Scope trace/);
    await expect(trace).toBeVisible();
    await expect(trace.locator('g')).toHaveCount(5);
    for (const [from, to, way] of [['5', 7, 'ahead'], ['8', 4, 'back'], ['10', 3, 'back'], ['12', 12, 'self'], ['11', 1, 'out']] as const) await expect(drawn(editor, from, to)).toHaveClass(new RegExp(`^${way} idle`));
    expect((await settledBox(row('start:'))).x).toBeGreaterThan(code + 20);
    // (the arrow is at the label, the line from the row of the jump)
    expect(Math.abs(await middle(drawn(editor, '8', 4).locator('.head')) - await middle(row('col:')))).toBeLessThan(6);
    const line = (await settledBox(drawn(editor, '8', 4).locator('path').first()));
    expect(Math.abs(line.y + line.height - await middle(row('bpl col')))).toBeLessThan(6);
    // (the loop in the loop is nearer the code)
    expect((await settledBox(drawn(editor, '10', 3).locator('path').first())).x).toBeLessThan(line.x);
    await page.locator('.asm-toolbar').getByRole('button', { name: 'Format the source' }).click();
    await expect(page.getByRole('menu').getByRole('menuitemcheckbox', { name: /^Scope trace/ })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
  });

  await test.step('the caret on a branch, on a label, in a loop', async () => {
    await toLine(page, editor, 8);
    await expect(drawn(editor, '8', 4)).toHaveClass('back lit');
    await expect(drawn(editor, '10', 3)).toHaveClass('back idle');
    await expect(editor.locator('.asm-trace-mark')).toHaveText(['col', 'col']);
    await shot(page, '98-scope-trace');
    await toLine(page, editor, 7);
    await expect(drawn(editor, '5', 7)).toHaveClass('ahead lit');
    await toLine(page, editor, 6);
    await expect(drawn(editor, '8', 4)).toHaveClass('back around');
    await expect(editor.locator('.asm-trace-mark')).toHaveCount(0);
    await toLine(page, editor, 9);
    await expect(drawn(editor, '10', 3)).toHaveClass('back around');
  });

  await test.step('the pointer on a line lights it and says what it is; a click goes to the label, from there to the jump, and into another file', async () => {
    const at = async (l: Locator, dy: number) => { const b = (await settledBox(l.locator('path').first())); return { x: b.x + 0.5, y: b.y + dy }; };
    const outer = drawn(editor, '10', 3), p = await at(outer, 50);
    await page.mouse.move(p.x, p.y);
    await expect(outer).toHaveClass('back lit');
    await expect(page.locator('.asm-trace-tip').first()).toHaveText('bpl row on line 10: back to line 3\nClick: go to line 3');
    await page.mouse.click(p.x, p.y);
    await expect(page.locator('footer.statusbar')).toContainText('main.asm · line 3');
    await page.mouse.click(p.x, p.y);
    await expect(page.locator('footer.statusbar')).toContainText('main.asm · line 10');
    // (typed at once: the editor has the keys)
    await expect(editor.locator('.inputarea')).toBeFocused();
    const out = await at(drawn(editor, '11', 1), 0.5);
    await page.mouse.click(out.x + 3, out.y);
    await expect(page.locator('footer.statusbar')).toContainText('far.asm · line 1');
    await expect(drawn(editor, '2', 1)).toHaveClass('back lit');
    await page.getByRole('tab', { name: /^main\.asm/ }).click();
    await expect(drawn(editor, '8', 4)).toBeVisible();
  });

  await test.step('it follows what is typed, before anything is assembled; what is folded in has no line', async () => {
    await toLine(page, editor, 2);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('bcc skip');
    await expect(drawn(editor, '3', 8)).toHaveClass('ahead lit');
    await expect(drawn(editor, '6', 8)).toHaveClass('ahead idle');
    await expect(drawn(editor, '9', 5)).toHaveClass(/^back/);
    await page.keyboard.press('Control+Shift+k');
    await expect(drawn(editor, '5', 7)).toBeVisible();
    await expect.poll(disk).toBe(SOURCE);
    await toLine(page, editor, 7);
    await page.keyboard.press('Control+Shift+[');
    await expect(row('dey')).toHaveCount(0);
    await expect(drawn(editor, '8', 4)).toBeVisible();
    await expect(drawn(editor, '12', 12)).toHaveCount(0);
    await page.keyboard.press('Control+Shift+]');
    await expect(drawn(editor, '12', 12)).toHaveCount(1);
    await expect(row('dey')).toHaveCount(1);
  });

  await test.step('the split has it too', async () => {
    await page.keyboard.press('Control+\\');
    const second = page.locator('.asm-trace').nth(1);
    await expect(second.locator('g[data-from="8"][data-to="4"]')).toHaveCount(1);
    await page.keyboard.press('Control+\\');
    await expect(page.locator('.asm-trace')).toHaveCount(1);
  });

  await test.step('nothing was written in the source; kept for the next time, and off again in Settings, where the sample shows it', async () => {
    expect(disk()).toBe(SOURCE);
    expect(await page.evaluate(() => localStorage.getItem('kr.scopeTrace'))).toBe('true');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const set = page.getByRole('dialog', { name: 'Settings' }), box = set.getByLabel('Show where jumps go (scope trace)'), sample = set.getByLabel('A sample laid out by the rules');
    await set.getByRole('tab', { name: 'Format assist' }).click();
    await expect(box).toBeChecked();
    await expect(sample.locator('.asm-trace g')).toHaveCount(3);
    // (the lines make it no wider: nothing to scroll sideways)
    expect(await sample.evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
    await shot(page, '99-scope-trace-settings');
    await box.uncheck();
    await expect(sample.locator('.asm-trace')).toHaveCount(0);
    await set.getByRole('button', { name: 'Save settings' }).click();
    await expect(set).toBeHidden();
    await expect(trace).toBeHidden();
  });

  await test.step('the palette turns it on', async () => {
    await page.keyboard.press('Control+Shift+p');
    await page.keyboard.type('scope trace');
    await page.keyboard.press('Enter');
    await expect(trace).toBeVisible();
  });
});

test('format assist, loops: the code goes a step in as the branch back is left, as a step of its own to undo, and out when the branch is taken away; new lines start where the loop\'s code is; switched, the source shown follows', async ({ workDir, app, page }) => {
  const dir = join(workDir, 'loops');
  await openFolder(app, page, dir, { 'main.asm': 'BasicUpstart2(start)\n' }, { formatAssist: true, asmFormat: { loops: true } });
  const editor = page.locator('.scr-editor').first(), disk = () => readFileSync(join(dir, 'main.asm'), 'utf8');
  const file = (...l: string[]) => ['BasicUpstart2(start)', ...l].join('\n');
  await editor.locator('.inputarea').focus();
  await page.keyboard.press('Control+End');

  await test.step('typed straight on: the loop closes, and its code goes in', async () => {
    for (const l of ['start: ldy #24', 'row: ldx #39', 'col: lda text,x', 'sta $0400,x', 'dex', 'bpl col']) { await page.keyboard.type(l); await page.keyboard.press('Enter'); }
    await expect.poll(disk).toBe(file('start:  ldy #24', 'row:    ldx #39', 'col:        lda text,x', '            sta $0400,x', '            dex', '        bpl col', '        '));
    for (const l of ['dey', 'bpl row', 'rts']) { await page.keyboard.type(l); await page.keyboard.press('Enter'); }
    await page.keyboard.type('text: .byte 1');
    await page.keyboard.press('ArrowUp');
    await expect.poll(disk).toBe(file('start:  ldy #24', 'row:        ldx #39', 'col:            lda text,x', '                sta $0400,x', '                dex', '            bpl col', '            dey', '        bpl row', '        rts', 'text:   .byte 1'));
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await shot(page, '100-loops');
  });

  await test.step('a line put in a loop starts and is laid out where its code is', async () => {
    await toLine(page, editor, 5);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('INC $d020');
    await page.keyboard.press('ArrowDown');
    await expect.poll(disk).toContain('                sta $0400,x\n                inc $d020\n                dex\n');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Control+Shift+k');
  });

  await test.step('the branch taken away: the code of its loop goes out; Ctrl+Z puts the layout back, once more the branch', async () => {
    const was = file('start:  ldy #24', 'row:        ldx #39', 'col:            lda text,x', '                sta $0400,x', '                dex', '            bpl col', '            dey', '        bpl row', '        rts', 'text:   .byte 1');
    await expect.poll(disk).toBe(was);
    await toLine(page, editor, 7);
    await page.keyboard.press('Control+Shift+k');
    await expect.poll(disk).toBe(file('start:  ldy #24', 'row:        ldx #39', 'col:        lda text,x', '            sta $0400,x', '            dex', '            dey', '        bpl row', '        rts', 'text:   .byte 1'));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(was);
    // (moved a line down: what it goes past is in its loop)
    await toLine(page, editor, 7);
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(disk).toBe(file('start:  ldy #24', 'row:        ldx #39', 'col:            lda text,x', '                sta $0400,x', '                dex', '                dey', '            bpl col', '        bpl row', '        rts', 'text:   .byte 1'));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(was);
    // (moved up over the label of its loop: it is in the outer one only)
    await toLine(page, editor, 5);
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(disk).toBe(file('start:  ldy #24', 'row:        ldx #39', '            sta $0400,x', 'col:            lda text,x', '                dex', '            bpl col', '            dey', '        bpl row', '        rts', 'text:   .byte 1'));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(was);
  });

  await test.step('switched off in the Format menu: the source shown goes out at once, and Ctrl+Z puts it back; on again', async () => {
    await pick(page, /^Loops/);
    await expect(toast(page, /^main\.asm: 6 lines in loops moved a step out/)).toBeVisible();
    const out = file('start:  ldy #24', 'row:    ldx #39', 'col:    lda text,x', '        sta $0400,x', '        dex', '        bpl col', '        dey', '        bpl row', '        rts', 'text:   .byte 1');
    await expect.poll(disk).toBe(out);
    await pick(page, /^Loops/);
    await expect(toast(page, /^main\.asm: 6 lines in loops moved a step in/)).toBeVisible();
    await editor.locator('.inputarea').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(out);
  });

  await test.step('on its own, with the lines not laid out: only the loops are seen to', async () => {
    await page.locator('.asm-toolbar').getByRole('button', { name: 'Format assist', exact: true }).click();
    await expect(page.locator('.asm-toolbar').getByRole('button', { name: 'Format assist', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await editor.locator('.inputarea').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    for (const l of ['wait:', '  LDA $d012', 'bne wait']) { await page.keyboard.type(l); await page.keyboard.press('Enter'); }
    await expect.poll(disk).toMatch(/\nwait:\n {6}LDA \$d012\n {2}bne wait\n/);
  });
});

test('scope trace in the Scripts tab: a 6510 script has it, one in JavaScript not', async ({ app, page }) => {
  void app;
  await page.evaluate(() => localStorage.setItem('kr.scopeTrace', 'true'));
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.getByRole('button', { name: 'Without a project' }).click();
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: /^New script/ }).first().click();
  const editor = page.locator('.scr-editor').first();
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('loop: dex\nbne loop\n');
  await expect(drawn(editor, '2', 1)).toHaveClass(/^back/);
});

test('scope trace, a jump of more than 100 lines: a short mark at both ends, its whole line while the pointer is on one or the caret at the jump; the end that is out of sight has its line number at the edge, which goes there', async ({ workDir, app, page }) => {
  const dir = join(workDir, 'long');
  // (the main loop's jump back is on line 154, the label on line 3)
  await openFolder(app, page, dir, { 'main.asm': ['BasicUpstart2(start)', 'start:  sei', 'main:   lda $d012', '        beq next', '        inc $d020', 'next:   nop', ...Array.from({ length: 147 }, () => '        nop'), '        jmp main', ''].join('\n') }, { scopeTrace: true });
  const editor = page.locator('.scr-editor').first(), at = page.locator('footer.statusbar'), chip = editor.locator('.asm-trace-chip');
  const long = drawn(editor, '154', 3);
  await expect(page.locator('.scr-check')).toContainText('Ready');

  await test.step('at the label: a mark, whole while the pointer is on it, also on the part of the mark that is outside the label\'s row', async () => {
    await toLine(page, editor, 1);
    await expect(long).toHaveClass('back idle long');
    const b = (await settledBox(long.locator('path').first()));
    expect(b.height).toBeLessThan(40);
    for (const y of [b.y + 1, b.y + b.height - 1]) {
      await page.mouse.move(b.x + 0.5, y);
      await expect(long).toHaveClass('back lit');
      // (it stays while the pointer is there: the line itself is in another lane)
      await page.mouse.move(b.x + 1, y);
      await expect(page.locator('.asm-trace-tip').first()).toHaveText('jmp main on line 154: back to line 3\nClick: go to line 154');
      await expect(long).toHaveClass('back lit');
      await expect(chip).toHaveText(['↓ 154']);
      await page.mouse.move(b.x + 400, y);
      await expect(long).toHaveClass('back idle long');
      await expect(chip).toHaveCount(0);
    }
    await page.mouse.click(b.x + 0.5, b.y + b.height - 1);
    await expect(at).toContainText('main.asm · line 154');
  });

  await test.step('at the jump: lit by the caret, and the number at the edge goes back to the label', async () => {
    await expect(long).toHaveClass('back lit');
    await expect(chip).toHaveText(['↑ 3']);
    await chip.click({ force: true });
    await expect(at).toContainText('main.asm · line 3');
    await expect(chip).toHaveText(['↓ 154']);
    await expect(editor.locator('.asm-trace-mark')).toHaveText(['main']);
    // (in the loop, the line round the caret)
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(long).toHaveClass('back around');
  });

  await test.step('scrolled, the lines are at their rows in the same frame', async () => {
    await toLine(page, editor, 1);
    const off = await editor.evaluate(async el => {
      const wheel = el.querySelector('.monaco-scrollable-element')!, out: number[] = [];
      for (let i = 0; i < 12; i++) {
        wheel.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, bubbles: true, cancelable: true }));
        await new Promise(r => requestAnimationFrame(r));
        const g = el.querySelector('.asm-trace g[data-from="4"] .head'), row = [...el.querySelectorAll('.view-line')].find(l => /^next:/.test(l.textContent ?? ''));
        if (g && row) { const a = g.getBoundingClientRect(), b = row.getBoundingClientRect(); out.push(Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2)); }
      }
      return out;
    });
    expect(off.length).toBeGreaterThan(3);
    expect(Math.max(...off)).toBeLessThan(6);
  });
});
