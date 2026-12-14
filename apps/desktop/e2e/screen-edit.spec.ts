/* The C64 screen editor (spec 10.9): a text screen of 40 × 25 characters drawn in and typed in. In an Assembler
 * project a new screen is put in the source under a label, and a screen of the source (a block marked @block screen)
 * is edited and written back into its .byte lines; while debugging (the Assembler's debugger and the re-assembler's)
 * the screen is the machine's, written as it is drawn. The folders are the test's own. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { asmRunsIn, stubDialogs, toast, waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** The screen editor's parts, and a hand on its picture */
const editorOf = (page: Page) => {
  const win = page.getByRole('dialog', { name: 'Screen editor' });
  const pic = win.locator('.sed-pic');
  /** the middle of a cell of the picture */
  const cell = async (col: number, row: number) => {
    const b = (await pic.boundingBox())!, s = b.width / 320;
    return { x: b.x + (col + 0.5) * 8 * s, y: b.y + (row + 0.5) * 8 * s };
  };
  return {
    win, pic, cell,
    click: async (col: number, row: number) => { const p = await cell(col, row); await page.mouse.click(p.x, p.y); },
    drag: async (c0: number, r0: number, c1: number, r1: number) => {
      const a = await cell(c0, r0), b = await cell(c1, r1);
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2); await page.mouse.move(b.x, b.y); await page.mouse.up();
    },
    tool: (name: string) => win.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true }),
    colour: (n: number) => win.getByRole('button', { name: new RegExp(`^Colour ${n} `) }),
    target: (name: string) => win.getByRole('radio', { name }),
    /** the screen's rows as text */
    rows: async () => ((await win.getByLabel('Text of the screen being edited').textContent()) ?? '').split('\n'),
    status: win.getByRole('status', { name: 'Cell under the pointer' }),
  };
};
type Ed = ReturnType<typeof editorOf>;
/** text typed where a cell is, with the Type tool */
const typeAt = async (page: Page, ed: Ed, col: number, row: number, text: string) => {
  await ed.tool('Type').click();
  await ed.click(col, row);
  await expect(ed.win.getByRole('group', { name: `Caret at column ${col}, row ${row}` })).toBeVisible();
  await page.keyboard.type(text);
};
const screenText = (page: Page): Locator => page.getByLabel('Text on the C64 screen');

test.describe('in an Assembler project', () => {
  test.use({ start: 'none' });

  /** the program shows the screen `title`, which the test draws: its first 256 characters and colours, its border and
   *  background; then it ends */
  const SOURCE = [
    'BasicUpstart2(start)', 'start:  ldx #0', 'loop:   lda title,x', '        sta $0400,x', '        lda title_colors,x', '        sta $d800,x', '        inx', '        bne loop',
    '        lda #title_border', '        sta $d020', '        lda #title_background', '        sta $d021', 'done:   rts', '', '',
  ].join('\n');

  test('a new screen is drawn and put in the source, the screen of the source is edited and written back, and the debugged run\'s screen is drawn in', async ({ workDir: work, app, page }) => {
    test.setTimeout(180_000);
    const dir = join(work, 'screens');
    mkdirSync(dir);
    writeFileSync(join(dir, 'main.asm'), SOURCE);
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    const check = page.locator('.scr-check');
    await expect(check).not.toContainText('Ready');
    const source = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n').map(l => l.replace(/\r$/, ''));
    /** the .byte line of a row of the block at a label */
    const rowOf = (label: string, row: number) => { const l = source(); return l[l.indexOf(`${label}:`) + 1 + row] ?? ''; };
    const editor = page.locator('.scr-editor').first();
    const button = page.locator('.asm-toolbar').getByRole('button', { name: 'Screen editor' });
    const ed = editorOf(page);

    await test.step('the toolbar\'s Screen editor, the caret on an empty line: a new screen, drawn and typed in', async () => {
      await editor.locator('.view-lines').click();
      await expect(editor.locator('.inputarea')).toBeFocused();
      await page.keyboard.press('Control+End');
      await button.click();
      await expect(ed.win).toBeVisible();
      await expect(ed.win).toContainText('a new screen for main.asm');
      const name = ed.win.getByRole('textbox', { name: 'The screen\'s name' });
      await expect(name).toHaveValue('screen');
      // a name the program has is said, and cannot be put in
      await name.fill('loop');
      await expect(ed.win.getByRole('note')).toContainText('The program has the name loop already');
      await expect(ed.win.getByRole('button', { name: /^Insert/ })).toBeDisabled();
      await name.fill('title');
      await expect(ed.win.getByRole('note')).toHaveCount(0);
      // typed as on the C64, in yellow
      await ed.colour(7).click();
      await typeAt(page, ed, 2, 1, 'hello');
      await expect.poll(async () => (await ed.rows())[1]).toBe('  HELLO');
      await page.keyboard.press('Escape');
      await expect(ed.tool('Draw')).toHaveAttribute('aria-pressed', 'true');
      // a stroke of the reversed space the pen starts with, in cyan
      await ed.colour(3).click();
      await ed.drag(0, 3, 5, 3);
      await expect(ed.status).toContainText('Column 5, row 3 · cell 125 · screen code $a0 · colour 3 cyan');
      // a box, taken back and made again
      await ed.tool('Box').click();
      await ed.drag(10, 5, 14, 8);
      await ed.click(12, 6);
      await page.mouse.move(...Object.values(await ed.cell(10, 5)) as [number, number]);
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen code $a0');
      await page.keyboard.press('Control+z');   // (the click: a box of one cell)
      await page.keyboard.press('Control+z');
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen code $20');
      await page.keyboard.press('Control+y');
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen code $a0');
      // the border red, the background black
      await ed.target('Border').click();
      await ed.colour(2).click();
      await ed.target('Background').click();
      await ed.colour(0).click();
      await expect(ed.win.locator('.sed-dirty')).toHaveText('not in the source yet');
      await shot(page, 'screen-edit-1-new');
    });

    await test.step('Insert puts it in the source where the caret is: two blocks marked @block screen and the two colours as names, and the program assembles', async () => {
      await ed.win.getByRole('button', { name: /^Insert/ }).click();
      await expect(ed.win).toBeHidden();
      await expect(toast(page, /^Inserted the screen title/)).toBeVisible();
      await expect(check).toContainText('Ready');
      await expect.poll(() => source().includes('title_colors:')).toBe(true);
      const l = source(), at = l.indexOf('title:');
      expect(l[at - 1]).toBe('// @block screen');
      expect(l[at + 26]).toBe('// @end');
      expect(rowOf('title', 1)).toBe(`        .byte $20, $20, $08, $05, $0c, $0c, $0f, ${Array(33).fill('$20').join(', ')}  // row 1`);
      expect(rowOf('title', 3)).toBe(`        .byte ${[...Array(6).fill('$a0'), ...Array(34).fill('$20')].join(', ')}  // row 3`);
      expect(rowOf('title', 5).slice(0, 100)).toContain(`${Array(10).fill('$20').join(', ')}, $a0, $a0, $a0, $a0, $a0, $20`);
      expect(rowOf('title_colors', 1)).toMatch(/^ {8}\.byte \$0e, \$0e, \$07, \$07, \$07, \$07, \$07, \$0e/);
      expect(rowOf('title_colors', 3)).toMatch(/^ {8}\.byte \$03, \$03, \$03, \$03, \$03, \$03, \$0e/);
      expect(l.some(x => /^\.label title_border = \$02\s+\/\/ its border colour/.test(x))).toBe(true);
      expect(l.some(x => /^\.label title_background = \$00\s+\/\/ its background colour/.test(x))).toBe(true);
    });

    await test.step('the caret in the screen\'s block: the editor opens that screen; Apply writes what was drawn into its lines', async () => {
      await expect(editor.locator('.inputarea')).toBeFocused();
      await button.click();
      await expect(ed.win).toBeVisible();
      await expect(ed.win).toContainText('title in main.asm');
      expect((await ed.rows())[1]).toBe('  HELLO');
      const apply = ed.win.getByRole('button', { name: /^Apply/ });
      await expect(apply).toBeDisabled();
      // where the cell is in the program
      await page.mouse.move(...Object.values(await ed.cell(2, 1)) as [number, number]);
      await expect(ed.status).toContainText(/Column 2, row 1 · \$[0-9a-f]{4} · screen code \$08 · colour 7 yellow at \$[0-9a-f]{4}/);
      await ed.colour(1).click();
      await typeAt(page, ed, 2, 2, 'c64');
      await page.keyboard.press('Escape');
      await ed.target('Background').click();
      await ed.colour(6).click();
      await expect(apply).toBeEnabled();
      await page.keyboard.press('Control+s');
      await expect(toast(page, /^Drawn into main\.asm line \d+/)).toBeVisible();
      await expect(apply).toBeDisabled();
      await expect(ed.win.locator('.sed-dirty')).toHaveCount(0);
      await expect.poll(() => rowOf('title', 2)).toBe(`        .byte $20, $20, $03, $36, $34, ${Array(35).fill('$20').join(', ')}  // row 2`);
      expect(rowOf('title_colors', 2)).toMatch(/^ {8}\.byte \$0e, \$0e, \$01, \$01, \$01, \$0e/);
      expect(source().some(x => /^\.label title_background = \$06\s+\/\/ its background colour/.test(x))).toBe(true);
      expect(source().some(x => /^\.label title_border = \$02/.test(x))).toBe(true);
      await shot(page, 'screen-edit-2-block');
      // closed with something drawn that is not written: asked first
      await ed.tool('Draw').click();
      await ed.click(39, 24);
      await ed.win.getByRole('button', { name: 'Close the screen editor' }).click();
      const ask = ed.win.getByRole('alertdialog', { name: 'The screen is not in the source' });
      await expect(ask).toContainText('What you drew is not written into the source.');
      await ask.getByRole('button', { name: 'Close without it' }).click();
      await expect(ed.win).toBeHidden();
      await expect(check).toContainText('Ready');
      expect(rowOf('title', 24)).toBe(`        .byte ${Array(40).fill('$20').join(', ')}  // row 24`);
    });

    const screen = page.getByRole('region', { name: 'C64 screen' });
    const pencil = screen.getByRole('button', { name: 'Edit the screen' });
    const tools = page.getByRole('group', { name: 'Debugging' });

    await test.step('debugging: the pencil in the C64 screen\'s head edits the run\'s screen, written as it is drawn', async () => {
      await asmRunsIn(page, 'memory');
      // a breakpoint on the rts (line 13): the program has shown the screen drawn above when the run stops there
      const num = await editor.locator('.line-numbers', { hasText: /^13$/ }).boundingBox(), glyph = await editor.locator('.glyph-margin').boundingBox();
      await page.mouse.click(glyph!.x + glyph!.width / 2, num!.y + num!.height / 2);
      await expect(editor.locator('.scr-bp')).toHaveCount(1);
      await page.getByRole('button', { name: /^Debug/ }).click();
      await expect(tools).toBeVisible();
      if (!await screen.count()) await page.getByRole('button', { name: /C64 screen/ }).click();
      await expect(pencil).toBeEnabled();
      await tools.getByRole('button', { name: /^Continue/ }).click();
      await expect(screenText(page)).toContainText('  HELLO');
      await expect(screenText(page)).toContainText('  C64');
      await pencil.click();
      await expect(ed.win).toBeVisible();
      await expect(ed.win).toContainText('the run\'s screen, as the debugger stands');
      await expect(ed.win.locator('.sed-live')).toHaveText('written to the C64 as you draw');
      expect((await ed.rows())[1]).toBe('  HELLO');
      await expect(ed.win.getByRole('button', { name: /^Apply/ })).toHaveCount(0);
      await expect(ed.win.getByRole('combobox', { name: 'Screen mode' })).toBeDisabled();
      await page.mouse.move(...Object.values(await ed.cell(2, 1)) as [number, number]);
      await expect(ed.status).toContainText('Column 2, row 1 · $042a · screen code $08 · colour 7 yellow at $d82a');
      await typeAt(page, ed, 2, 8, 'live');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(ed.win).toBeHidden();
      await expect(screenText(page)).toContainText('  LIVE');
      // a step taken back is written back
      await pencil.click();
      await typeAt(page, ed, 2, 9, 'x');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Escape');
      await expect(ed.win).toBeHidden();
      await expect(screenText(page)).not.toContainText('  X');
      await expect(screenText(page)).toContainText('  LIVE');
      await shot(page, 'screen-edit-3-live');
      // the run goes on to its end with the screen as it was drawn: it is the last run's screen
      await tools.getByRole('button', { name: /^Continue/ }).click();
      await expect(tools).toBeHidden();
      await expect(screenText(page)).toContainText('  LIVE');
    });

    await test.step('the run\'s screen taken into the source\'s: File → Take the C64 screen as the last run left it, one step', async () => {
      await editor.locator('.view-lines').click();
      await expect(editor.locator('.inputarea')).toBeFocused();
      // (line 21: row 3 of the block at title)
      await page.keyboard.press('Control+Home');
      for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
      await button.click();
      await expect(ed.win).toContainText('title in main.asm');
      expect((await ed.rows())[8] ?? '').toBe('');
      await ed.win.getByRole('button', { name: 'Screen file' }).click();
      await ed.win.getByRole('menuitem', { name: 'Take the C64 screen as the last run left it' }).click();
      await expect.poll(async () => (await ed.rows())[8]).toBe('  LIVE');
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await ed.rows())[8] ?? '').toBe('');
      await page.keyboard.press('Control+y');
      await ed.win.getByRole('button', { name: /^Apply/ }).click();
      await expect.poll(() => rowOf('title', 8)).toBe(`        .byte $20, $20, $0c, $09, $16, $05, ${Array(34).fill('$20').join(', ')}  // row 8`);
      await page.keyboard.press('Escape');
      await expect(ed.win).toBeHidden();
    });
  });
});

/** 10 SYS2061, then   080d lda #$01 / sta $0400 / lda #$07 / sta $d800 / 0817 inc $fb / jmp $0817 */
const PRG = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
  0xa9, 0x01, 0x8d, 0x00, 0x04, 0xa9, 0x07, 0x8d, 0x00, 0xd8, 0xe6, 0xfb, 0x4c, 0x17, 0x08];

test('the re-assembler\'s debugger: the pencil in the C64 screen\'s head edits the machine\'s screen while it stands, and a part of it is copied to another place', async ({ app, page, workDir }) => {
  test.setTimeout(120_000);
  const file = join(workDir, 'dot.prg');
  writeFileSync(file, Uint8Array.from(PRG));
  await waitForListing(page);
  await stubDialogs(app, { open: [file] });
  await page.keyboard.press('Control+o');
  await expect(toast(page, 'Loaded dot.prg at $0801')).toBeVisible();
  await waitForListing(page);
  await page.getByRole('button', { name: 'What Debug runs in' }).click();
  await page.getByRole('menuitemcheckbox', { name: /memory only/ }).click();
  await page.keyboard.press('Control+F5');
  const bar = page.getByRole('group', { name: 'Debugging' });
  await expect(bar).toContainText('Mimir\'s 6510, memory only');
  await bar.getByRole('button', { name: /C64 screen/ }).click();
  const screen = page.getByRole('region', { name: 'C64 screen' });
  const pencil = screen.getByRole('button', { name: 'Edit the screen' });
  const ed = editorOf(page);
  await expect(pencil).toBeEnabled();
  // the run goes: the screen is not edited meanwhile
  await bar.getByRole('button', { name: /^Continue/ }).click();
  await expect(pencil).toBeDisabled();
  await bar.getByRole('button', { name: 'Pause' }).click();
  await expect(pencil).toBeEnabled();
  await expect.poll(async () => ((await screenText(page).textContent()) ?? '').split('\n')[0]).toBe('A');

  await pencil.click();
  await expect(ed.win).toBeVisible();
  await expect(ed.win.locator('.sed-live')).toBeVisible();
  expect((await ed.rows())[0]).toBe('A');
  await typeAt(page, ed, 1, 0, 'bc');
  await page.keyboard.press('Escape');
  // the three characters selected, copied and put down two rows below
  await ed.tool('Select').click();
  await ed.drag(0, 0, 2, 0);
  await expect(ed.win.getByRole('group', { name: 'Selected: 3 by 1 characters at column 0, row 0' })).toBeVisible();
  await page.keyboard.press('Control+c');
  await expect(toast(page, /^Copied 3 × 1 characters/)).toBeVisible();
  await page.keyboard.press('Control+v');
  await expect(ed.win.getByRole('status')).toContainText('Click where the 3 × 1 characters go');
  await ed.click(4, 2);
  await expect.poll(async () => (await ed.rows())[2]).toBe('    ABC');
  // the border and the background are the machine's too
  await ed.target('Border').click();
  await ed.colour(5).click();
  await shot(page, 'screen-edit-4-reasm');
  // (Esc lets the characters held go, then the selection, then closes; the button closes at once)
  await ed.win.getByRole('button', { name: 'Close the screen editor' }).click();
  await expect(ed.win).toBeHidden();
  const text = ((await screenText(page).textContent()) ?? '').split('\n');
  expect(text[0]).toBe('ABC');
  expect(text[2]).toBe('    ABC');
  // they are the machine's: the editor opened again reads them from it, the border too
  await pencil.click();
  expect((await ed.rows())[2]).toBe('    ABC');
  await expect(ed.target('Border')).toHaveAttribute('title', /now 5 green$/);
  await page.mouse.move(...Object.values(await ed.cell(6, 2)) as [number, number]);
  await expect(ed.status).toContainText('Column 6, row 2 · $0456 · screen code $03');
  await page.keyboard.press('Escape');
  await expect(ed.win).toBeHidden();
  // a step of the program after it: the run goes on with the screen as it was drawn
  await bar.getByRole('button', { name: /^Step/ }).first().click();
  expect(((await screenText(page).textContent()) ?? '').split('\n')[2]).toBe('    ABC');
  await bar.getByRole('button', { name: 'Stop', exact: true }).click();
});
