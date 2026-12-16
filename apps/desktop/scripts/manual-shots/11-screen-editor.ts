/* The pictures of docs/manual/11-screen-editor.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { caretAtEnd, newAsmProject, ready } from './10-assembler';
import { button, maskPaths, stubDialogs, until, type Ctx, type Shot } from '../manual-shots';

const editor = (page: Page) => page.getByRole('dialog', { name: 'Screen editor' });

/** the middle of a cell of the editor's picture */
async function cell(page: Page, col: number, row: number): Promise<{ x: number; y: number }> {
  const b = (await editor(page).locator('.sed-pic').boundingBox())!, s = b.width / 320;
  return { x: b.x + (col + 0.5) * 8 * s, y: b.y + (row + 0.5) * 8 * s };
}
async function drag(page: Page, c0: number, r0: number, c1: number, r1: number): Promise<void> {
  const a = await cell(page, c0, r0), b = await cell(page, c1, r1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
}
const tool = (page: Page, name: string) => editor(page).getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true });
/** the text of a line of the Assembler's editor (its span, as wide as its text) */
const codeLine = (page: Page, text: string | RegExp) => page.locator('.scr-editor .view-line', { hasText: text }).first().locator(':scope > span');
const colour = (page: Page, n: number) => editor(page).getByRole('button', { name: new RegExp(`^Colour ${n} `) });

/** a new Assembler project, the screen editor opened on a new screen at the end of main.asm: a yellow box round its
 *  edge, MIMIR STUDIO typed in white in its middle and selected, the pointer on a cell of the box */
async function drawnScreen(ctx: Ctx): Promise<void> {
  const { page } = ctx;
  await newAsmProject(ctx, 'hello');
  await caretAtEnd(page);
  await page.locator('.asm-toolbar').getByRole('button', { name: 'Screen editor' }).click();
  await editor(page).waitFor();
  await page.waitForTimeout(400);
  await colour(page, 7).click();
  await tool(page, 'Box').click();
  await drag(page, 0, 0, 39, 24);
  await colour(page, 1).click();
  await tool(page, 'Type').click();
  const at = await cell(page, 14, 12);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type('mimir studio');
  await page.keyboard.press('Escape');
  await tool(page, 'Select').click();
  await drag(page, 14, 12, 25, 12);
  const p = await cell(page, 0, 6);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(300);
}

/** lines from..to of the Assembler's editor folded away (Monaco's Create folding range from selection, Ctrl+K Ctrl+,),
 *  the first of them left in view */
async function foldLines(page: Page, from: number, to: number): Promise<void> {
  await page.locator('.scr-editor .view-lines').first().click();
  await page.keyboard.press('Control+Home');
  for (let i = 1; i < from; i++) await page.keyboard.press('ArrowDown');
  for (let i = from; i <= to; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+Comma');
  await page.waitForTimeout(300);
}

/** a program that changes the border and the background at raster line $80 and back where $d012 reads 0 again (line 256) */
const RASTER = [
  '// raster: the border and the background change halfway down the screen', '', 'BasicUpstart2(start)', '',
  'start:  sei', 'loop:   lda #$80', '!w:     cmp $d012', '        bne !w-', '        lda #$03        // cyan', '        sta $d020',
  '        lda #$00        // black', '        sta $d021', '        lda #$00', '!w:     cmp $d012', '        bne !w-',
  '        lda #$0e        // light blue', '        sta $d020', '        lda #$06        // blue', '        sta $d021', '        jmp loop', '',
].join('\n');

export const SHOTS: Shot[] = [
  {
    name: 'screened-window',
    start: 'start',
    setup: async ctx => { await drawnScreen(ctx); await maskPaths(ctx); },
    keepPointer: true,
    area: page => editor(page),
    pad: 0,
    callouts: [
      page => editor(page).locator('.sed-head'),
      page => tool(page, 'Draw'),
      { at: page => editor(page).locator('.sed-tools .sed-group').nth(0), place: 'right' },
      { at: page => editor(page).locator('.sed-tools .sed-group').nth(1), place: 'right' },
      page => editor(page).locator('.sed-frame'),
      { at: page => editor(page).getByRole('group', { name: 'Characters to draw with' }), place: 'left' },
      { at: page => editor(page).getByRole('radiogroup', { name: 'What a colour clicked sets' }), place: 'left' },
      { at: page => editor(page).getByRole('group', { name: 'Colours', exact: true }), place: 'left' },
      { at: page => editor(page).getByRole('status', { name: 'Cell under the pointer' }), place: 'top' },
    ],
  },
  {
    name: 'screened-source',
    start: 'start',
    size: [1480, 880],
    setup: async ctx => {
      const { page } = ctx;
      await drawnScreen(ctx);
      await editor(page).getByRole('textbox', { name: 'The screen\'s name' }).fill('title');
      await editor(page).getByRole('button', { name: /^Insert/ }).click();
      await editor(page).waitFor({ state: 'hidden' });
      await ready(page);
      // (the rows 3-23 of each block folded away, so that the head of both blocks and the names after them are in view)
      await foldLines(page, 42, 63);
      await foldLines(page, 13, 34);
      await page.keyboard.press('Control+Home');
      await page.waitForTimeout(500);
      await maskPaths(ctx);
    },
    area: page => page.locator('.scr-editor').first(),
    pad: 0,
    callouts: [
      { at: page => codeLine(page, 'title: a screen of'), place: 'left' },
      { at: page => codeLine(page, /^title:$/), place: 'left' },
      { at: page => codeLine(page, /^title_colors:$/), place: 'left' },
      { at: page => codeLine(page, 'title_border ='), place: 'left' },
    ],
  },
  {
    name: 'screened-raster',
    start: 'start',
    prepare: ({ work }) => { mkdirSync(join(work, 'raster')); writeFileSync(join(work, 'raster', 'main.asm'), RASTER); },
    setup: async ctx => {
      const { page } = ctx;
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [join(ctx.work, 'raster')] });
      await button(page, 'Open folder…').click();
      await ready(page);
      await page.locator('.asm-toolbar').getByRole('button', { name: 'What Debug runs in' }).click();
      await page.getByRole('menu').getByRole('menuitemcheckbox', { name: /whole C64/ }).click();
      await page.locator('.asm-toolbar').getByRole('button', { name: /^Debug/ }).click();
      const bar = page.getByRole('group', { name: 'Debugging' });
      await until(async () => /RUN was typed/.test(await page.locator('.scr-dbg-note').textContent() ?? ''), 30_000);
      await bar.getByRole('button', { name: /^Continue/ }).click();
      await page.waitForTimeout(1000);
      await bar.getByRole('button', { name: 'Pause' }).click();
      await bar.getByRole('button', { name: /^Continue/ }).waitFor();
      await page.getByRole('region', { name: 'C64 screen' }).getByRole('button', { name: 'Edit the screen' }).click();
      await editor(page).waitFor();
      await page.waitForTimeout(600);
      // the first write picked (the border at line 128), then yellow clicked: the number of its lda is yellow now
      await editor(page).getByRole('radiogroup', { name: 'Colours the program writes during the frame' }).getByRole('radio').first().click();
      await colour(page, 7).click();
      await page.waitForTimeout(600);
      await maskPaths(ctx);
    },
    area: page => [editor(page).locator('.sed-stage'), editor(page).locator('.sed-side')],
    pad: 0,
    callouts: [
      page => editor(page).locator('.sed-frame'),
      { at: page => editor(page).getByRole('radiogroup', { name: 'Colours the program writes during the frame' }), place: 'top' },
      { at: page => editor(page).getByRole('radiogroup', { name: 'Colours the program writes during the frame' }).getByRole('radio', { checked: true }), place: 'left' },
      page => colour(page, 7),
    ],
  },
];
