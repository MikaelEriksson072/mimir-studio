/* The C64 screen editor (spec 10.9): a text screen of 40 × 25 characters drawn in and typed in. In an Assembler
 * project a new screen is put in the source under a label, and a screen of the source (a block marked @block screen)
 * is edited and written back into its .byte lines; while debugging (the Assembler's debugger and the re-assembler's)
 * the screen is the machine's, written as it is drawn. The three more backgrounds ($D022-$D024) are colours of the
 * editor too, names of the source's screen, and in the whole C64 the colours the program writes during the frame are
 * drawn by raster line and changed in the code's numbers. The folders are the test's own. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
    target: (name: string) => win.getByRole('radio', { name, exact: true }),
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
      await expect(ed.status).toContainText('Column 5, row 3 · cell 125 · screen $047d · colour RAM $d87d · screen code $a0 · colour 3 cyan');
      // (a new screen is nowhere yet: the place said is the C64's screen after a reset, and its tip says so)
      await expect(ed.status.locator('.mono')).toHaveAttribute('title', /as it is after a reset, \$0400 \+ the cell .*Colour RAM: the cell's colour, \$D800 \+ the cell/);
      // a box, taken back and made again
      await ed.tool('Box').click();
      await ed.drag(10, 5, 14, 8);
      await ed.click(12, 6);
      await page.mouse.move(...Object.values(await ed.cell(10, 5)) as [number, number]);
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen $04d2 · colour RAM $d8d2 · screen code $a0');
      await page.keyboard.press('Control+z');   // (the click: a box of one cell)
      await page.keyboard.press('Control+z');
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen $04d2 · colour RAM $d8d2 · screen code $20');
      await page.keyboard.press('Control+y');
      await expect(ed.status).toContainText('Column 10, row 5 · cell 210 · screen $04d2 · colour RAM $d8d2 · screen code $a0');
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
      await expect(ed.status).toContainText(/Column 2, row 1 · cell 42 · screen \$042a · colour RAM \$d82a · screen code \$08 · colour 7 yellow · in the program \$[0-9a-f]{4}, colour \$[0-9a-f]{4}/);
      await expect(ed.status.locator('.mono')).toHaveAttribute('title', /In the program: where the block's own bytes are, \$[0-9a-f]{4} \+ the cell, its colours \$[0-9a-f]{4} \+ the cell\.$/);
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
      await expect(ed.status).toContainText('Column 2, row 1 · cell 42 · screen $042a · colour RAM $d82a · screen code $08 · colour 7 yellow');
      await expect(ed.status.locator('.mono')).toHaveAttribute('title', /^Screen: where the VIC reads the cell's screen code now, \$0400 \+ the cell/);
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

  /** a split screen in multicolour text: the background and background 1 red from raster line 100, the background from
   *  a table and background 2 yellow from line 180 */
  const SPLIT = [
    'BasicUpstart2(start)', 'start:  sei', '        lda #$d8', '        sta $d016', 'top:    lda #100', '!w:     cmp $d012', '        bne !w-',
    '        lda #$02', '        sta $d021', '        sta $d022', '        lda #180', '!w:     cmp $d012', '        bne !w-',
    '        lda tbl', '        sta $d021', '        ldx #$07', '        stx $d023', '        jmp top', 'tbl:    .byte 5', '', '',
  ].join('\n');

  test('the three more backgrounds: colours of a multicolour screen kept as names of the source, and in the whole C64 the colours the program writes with the raster, changed in the code\'s numbers', async ({ workDir: work, app, page }) => {
    test.setTimeout(180_000);
    const vice = 'C:\\C64\\VICE';
    const roms = !!process.env.C64_ROMS || (() => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } })();
    const dir = join(work, 'split');
    mkdirSync(dir);
    writeFileSync(join(dir, 'main.asm'), SPLIT);
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    const check = page.locator('.scr-check');
    await expect(check).toContainText('Ready');
    const source = () => readFileSync(join(dir, 'main.asm'), 'utf8').split('\n').map(l => l.replace(/\r$/, ''));
    const editor = page.locator('.scr-editor').first();
    const button = page.locator('.asm-toolbar').getByRole('button', { name: 'Screen editor' });
    const ed = editorOf(page);
    const mode = ed.win.getByRole('combobox', { name: 'Screen mode' });
    const more = ed.win.getByRole('radiogroup', { name: 'What a colour clicked sets: the backgrounds the mode adds' });

    await test.step('a new screen in multicolour text: Bg 1 and Bg 2 are colours to set, put in the source as name_bg1 and name_bg2', async () => {
      await editor.locator('.view-lines').click();
      await expect(editor.locator('.inputarea')).toBeFocused();
      await page.keyboard.press('Control+End');
      await button.click();
      await expect(ed.win).toBeVisible();
      await expect(more).toHaveCount(0);
      await mode.selectOption('ecm');
      await expect(more.getByRole('radio')).toHaveText(['Bg 1', 'Bg 2', 'Bg 3']);
      await mode.selectOption('mc');
      await expect(more.getByRole('radio')).toHaveText(['Bg 1', 'Bg 2']);
      await more.getByRole('radio', { name: 'Bg 1' }).click();
      await ed.colour(5).click();
      await expect(more.getByRole('radio', { name: 'Bg 1' })).toHaveAttribute('title', /^Background 1 \(\$D022\): the multicolour characters' pixel pairs %01: now 5 green$/);
      await page.keyboard.press('Control+z');
      await expect(more.getByRole('radio', { name: 'Bg 1' })).toHaveAttribute('title', /now 1 white$/);
      await page.keyboard.press('Control+y');
      await ed.win.getByRole('textbox', { name: 'The screen\'s name' }).fill('pic');
      await ed.win.getByRole('button', { name: /^Insert/ }).click();
      await expect(ed.win).toBeHidden();
      await expect.poll(() => source().some(x => /^\.label pic_bg1 = \$05\s+\/\/ its multicolour 1 \(\$d022\)/.test(x))).toBe(true);
      expect(source().some(x => /^\.label pic_bg2 = \$02\s+\/\/ its multicolour 2 \(\$d023\)/.test(x))).toBe(true);
      expect(source().some(x => x.includes('pic_bg3'))).toBe(false);
      await expect(check).toContainText('Ready');
    });

    await test.step('opened again it is a multicolour screen with those colours; Apply writes a changed one into its name', async () => {
      await button.click();
      await expect(ed.win).toContainText('pic in main.asm');
      await expect(mode).toHaveValue('mc');
      await expect(more.getByRole('radio', { name: 'Bg 1' })).toHaveAttribute('title', /now 5 green$/);
      await more.getByRole('radio', { name: 'Bg 2' }).click();
      await ed.colour(7).click();
      await page.keyboard.press('Control+s');
      await expect.poll(() => source().some(x => /^\.label pic_bg2 = \$07\s/.test(x))).toBe(true);
      expect(source().some(x => /^\.label pic_bg1 = \$05\s/.test(x))).toBe(true);
      await ed.win.getByRole('button', { name: 'Close the screen editor' }).click();
      await expect(ed.win).toBeHidden();
    });

    if (roms) await test.step('the whole C64, its program splitting the screen: the writes of the frame are listed, the picture is drawn by raster line, and a split\'s colour is changed in the number of the code', async () => {
      const screen = page.getByRole('region', { name: 'C64 screen' });
      const pencil = screen.getByRole('button', { name: 'Edit the screen' });
      const tools = page.getByRole('group', { name: 'Debugging' });
      const splits = ed.win.getByRole('radiogroup', { name: 'Colours the program writes during the frame' });
      /** the colour of a pixel of the editor's picture, as #rrggbb */
      const pixel = (col: number, row: number) => ed.win.getByRole('img', { name: /^The screen being edited/ }).evaluate((cv, [x, y]) => {
        const p = (cv as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data;
        return '#' + [p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      }, [col * 8, row * 8] as const);
      await asmRunsIn(page, 'c64');
      await page.getByRole('button', { name: /^Debug/ }).click();
      await expect(page.getByRole('complementary', { name: 'Debugger' }).getByRole('status')).toContainText('main.asm line 2', { timeout: 30_000 });
      await tools.getByRole('button', { name: /^Continue/ }).click();
      await expect(page.getByRole('button', { name: 'Pause' }).first()).toBeVisible();
      // (some frames of the program's own)
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: 'Pause' }).first().click();
      await expect(pencil).toBeEnabled();
      await pencil.click();
      await expect(ed.win).toBeVisible();
      await expect(ed.win.getByRole('note')).toContainText('The program writes $D021, $D022, $D023 during the frame: the picture shows each raster line as the last frame drew it.');
      await expect(mode).toHaveValue('mc');
      await expect(splits.getByRole('radio')).toHaveCount(4);
      const red = splits.getByRole('radio', { name: '$D021 background, raster line 100, 2 red, sta $d021 at $081d' });
      await expect(red).toHaveAttribute('title', /^sta \$d021 at \$081d \(main\.asm line 9\) writes the background \(\$D021\) on raster line 100 of the frame\. Its value is the number of the instruction before it, at \$081c/);
      await expect(splits.getByRole('radio', { name: /^\$D021 background, raster line 180, 5 green, sta \$d021 at / })).toHaveAttribute('title', /Its value is not a number in the code/);
      // drawn by raster line: the top rows green (the table's), red from line 101 (row 7 is lines 107-114), green again from 181 (row 17: lines 187-194)
      const colours = async () => [await pixel(0, 2), await pixel(0, 7), await pixel(0, 17)];
      const [green, redPx] = [await pixel(0, 2), await pixel(0, 7)];
      expect(await colours()).toEqual([green, redPx, green]);
      expect(green).not.toBe(redPx);
      await page.mouse.move(...Object.values(await ed.cell(0, 7)) as [number, number]);
      await expect(ed.status).toContainText('raster lines 107-114');
      // the red split made cyan: the lda's number in the machine, and the picture as it will be drawn
      await red.click();
      await ed.colour(3).click();
      await expect(splits.getByRole('radio', { name: '$D021 background, raster line 100, 3 cyan, sta $d021 at $081d' })).toHaveAttribute('aria-checked', 'true');
      // (the same number is stored in $D022 by the sta after it)
      await expect(splits.getByRole('radio', { name: '$D022 background 1, raster line 100, 3 cyan, sta $d022 at $0820' })).toBeVisible();
      const cyan = await pixel(0, 7);
      expect(cyan).not.toBe(redPx);
      expect(await colours()).toEqual([green, cyan, green]);
      // one written from a table says where it is written
      await splits.getByRole('radio', { name: /^\$D021 background, raster line 180/ }).click();
      await ed.colour(1).click();
      await expect(toast(page, /^sta \$d021 at \$\w{4} \(main\.asm line 15\) writes the background \(\$D021\) with a value that is not a number in the code/)).toBeVisible();
      // the register set by hand where the program writes it: said, and the picture stays the program's
      await ed.target('Background').click();
      await ed.colour(0).click();
      await expect(toast(page, /^The program writes the background \(\$D021\) during the frame: it is as set here until the program writes it again/)).toBeVisible();
      expect(await colours()).toEqual([green, cyan, green]);
      await shot(page, 'screen-edit-5-raster');
      await ed.win.getByRole('button', { name: 'Close the screen editor' }).click();
      await expect(ed.win).toBeHidden();
      // the run goes on: the program draws the split in cyan, and the editor reads it so from the machine
      await tools.getByRole('button', { name: /^Continue/ }).click();
      await page.waitForTimeout(600);
      await page.getByRole('button', { name: 'Pause' }).first().click();
      await expect(pencil).toBeEnabled();
      await pencil.click();
      await expect(splits.getByRole('radio', { name: '$D021 background, raster line 100, 3 cyan, sta $d021 at $081d' })).toBeVisible();
      expect(await colours()).toEqual([green, cyan, green]);
      await ed.win.getByRole('button', { name: 'Close the screen editor' }).click();
      await page.getByRole('button', { name: 'Stop' }).click();
      await expect(tools).toBeHidden();
      // the source is as it was
      expect(source()[7]).toBe('        lda #$02');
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
  /** the status line's words for a cell, the pointer on it */
  const cellSays = async (col: number, row: number) => { await page.mouse.move(...Object.values(await ed.cell(col, row)) as [number, number]); return ed.status; };
  // what is copied keeps its colours when the pen's is changed: put down once more, the yellow A is yellow
  await ed.colour(2).click();
  await ed.click(10, 6);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await ed.rows())[6]).toBe('          ABC');
  await expect(await cellSays(10, 6)).toContainText('screen code $01 · colour 7 yellow');
  // what is cut out takes the pen's colour: a colour picked after the cut, and another while it is held at the pointer
  await ed.drag(10, 6, 12, 6);
  await page.keyboard.press('Control+x');
  await expect(toast(page, /^Cut 3 × 1 characters: .*\(a colour picked for the pen colours them\)/)).toBeVisible();
  await expect.poll(async () => (await ed.rows())[6]).toBe('');
  await ed.colour(13).click();
  await expect(toast(page, 'The 3 × 1 characters cut out are 13 light green now, as the pen: Ctrl+V pastes them so')).toBeVisible();
  await page.keyboard.press('Control+v');
  await ed.colour(5).click();
  await ed.click(10, 8);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await ed.rows())[8]).toBe('          ABC');
  await expect(await cellSays(10, 8)).toContainText('screen code $01 · colour 5 green');
  await expect(await cellSays(12, 8)).toContainText('screen code $03 · colour 5 green');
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
  await expect(ed.status).toContainText('Column 6, row 2 · cell 86 · screen $0456 · colour RAM $d856 · screen code $03');
  await page.keyboard.press('Escape');
  await expect(ed.win).toBeHidden();
  // a step of the program after it: the run goes on with the screen as it was drawn
  await bar.getByRole('button', { name: /^Step/ }).first().click();
  expect(((await screenText(page).textContent()) ?? '').split('\n')[2]).toBe('    ABC');
  await bar.getByRole('button', { name: 'Stop', exact: true }).click();
});
