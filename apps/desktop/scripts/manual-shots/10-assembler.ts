/* The pictures of docs/manual/10-assembler.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its name
 * is its file in docs/manual/images, and its markers are numbered as the list under the picture is (test/manual.test.ts
 * counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call). */
import type { Page } from '@playwright/test';
import { parsePsid, tidySong, trkDemoSong, trkSidFile } from '@mimir/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { button, maskPaths, stubDialogs, until, type Ctx, type Shot } from '../manual-shots';

/** the showcase demo made an Assembler project (File → Continue in the Assembler…, Kick Assembler) and opened */
export async function continueInAssembler(ctx: Ctx): Promise<void> {
  const { page } = ctx;
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Continue in the Assembler…' }).click();
  const form = page.getByRole('dialog', { name: 'Continue in the Assembler' }).getByRole('form', { name: 'Continue in the Assembler' });
  await stubDialogs(ctx.app, { open: [ctx.work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create and open' }).click();
  await ready(page);
}

/** a new Assembler project (start screen → Assembler… → New…, Kick Assembler) in the work folder */
export async function newAsmProject(ctx: Ctx, name: string): Promise<void> {
  const { page } = ctx;
  await button(page, 'Assembler…').click();
  await button(page, 'New…').click();
  const form = page.getByRole('form', { name: 'New Assembler project' });
  await form.getByRole('textbox').first().fill(name);
  await stubDialogs(ctx.app, { open: [ctx.work] });
  await form.getByRole('button', { name: 'Change…' }).click();
  await form.getByRole('button', { name: 'Create' }).click();
  await ready(page);
}

/** until Mimir's check says the program assembles */
export async function ready(page: Page): Promise<void> {
  await page.locator('.scr-editor .view-lines').first().waitFor({ timeout: 30_000 });
  await until(async () => /Ready/.test(await page.locator('.scr-check').textContent() ?? ''), 30_000);
  await page.waitForTimeout(600);
}

/** the caret on the last line of the editor shown */
export async function caretAtEnd(page: Page): Promise<void> {
  await page.locator('.scr-editor .view-lines').first().click();
  await page.locator('.scr-editor .inputarea').first().waitFor();
  await page.keyboard.press('Control+End');
}

const toolbar = (page: Page) => page.locator('.asm-toolbar');
const insertDialog = (page: Page) => page.getByRole('dialog', { name: 'Insert block' });
/** the dialog as high as what is in it, so that all of it is in the picture (it scrolls inside otherwise) */
const insertWhole = (page: Page) => page.addStyleTag({ content: '.asm-block .modal-body { max-height: none !important; }' });
const moveDialog = (page: Page) => page.locator('.asm-move-music');
const moveGfx = (page: Page) => page.locator('.asm-move-gfx');
const templates = (page: Page) => page.getByRole('list', { name: 'The templates' });
/** the window a script is chosen in */
const picker = (page: Page) => page.locator('.modal.script-picker');

export const SHOTS: Shot[] = [
  {
    name: 'asm-window',
    setup: async ctx => {
      await continueInAssembler(ctx);
      await ctx.page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Problems/ }).click();
      await ctx.page.waitForTimeout(500);
      await maskPaths(ctx);
    },
    callouts: [
      page => page.getByRole('tree', { name: 'Files' }),
      page => page.getByRole('tablist', { name: 'Open files' }),
      page => page.locator('.scr-check'),
      page => toolbar(page).locator('.asm-run-split'),
      page => toolbar(page).locator('.asm-debug-split'),
      { at: page => toolbar(page).locator('.asm-format-split'), place: 'bottom', bare: true },
      page => page.getByRole('tablist', { name: 'Output of the Assembler' }),
      page => page.getByRole('region', { name: 'Scripts in the code', exact: true }),
      page => page.getByRole('region', { name: 'Macros and code', exact: true }),
    ],
  },
  {
    name: 'asm-insert-block',
    start: 'start',
    size: [1480, 1300],
    setup: async ctx => {
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(ctx.page);
      await ctx.page.keyboard.press('Enter');
      await toolbar(ctx.page).getByRole('button', { name: 'Insert block' }).click();
      await insertDialog(ctx.page).getByRole('radio', { name: 'Table', exact: true }).click();
      await insertWhole(ctx.page);
      await ctx.page.waitForTimeout(600);
      await maskPaths(ctx);
    },
    area: page => insertDialog(page),
    pad: 14,
    callouts: [
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Kind of block' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Its values as' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Its bytes' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Curve' }), place: 'tr' },
      { at: page => insertDialog(page).locator('.ab-row').filter({ has: page.getByLabel('How many values') }), place: 'tr' },
      { at: page => insertDialog(page).getByLabel('The curve'), place: 'tr' },
      { at: page => insertDialog(page).getByRole('textbox', { name: 'Name', exact: true }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Written as' }), place: 'tr' },
      { at: page => insertDialog(page).getByLabel('The lines'), place: 'tr' },
    ],
  },
  {
    name: 'asm-insert-script',
    start: 'start',
    size: [1240, 1040],
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(page);
      await page.keyboard.press('Enter');
      await toolbar(page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(page);
      await d.getByRole('radio', { name: 'Sprites', exact: true }).click();
      /** a template chosen in the window a script is chosen in */
      const choose = async (open: string, name: string) => {
        await d.getByRole('button', { name: open, exact: true }).click();
        const w = picker(page);
        await w.waitFor();
        await w.getByRole('tab', { name: /^Templates/ }).click();
        await w.getByRole('radiogroup', { name: 'Templates in' }).getByRole('radio', { name: 'JavaScript', exact: true }).click();
        // (a short list of one kind has no categories)
        const all = w.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: /^All/ });
        if (await all.count()) await all.click();
        await w.locator(`[role="option"][data-name="${name}"]`).dblclick();
        await w.waitFor({ state: 'detached' });
      };
      await choose('Script', 'anim_walk');
      await d.getByRole('textbox', { name: 'Input frames', exact: true }).fill('8');
      await choose('Then another', 'anim_flip');
      await until(async () => /It makes 8 frames/.test(await d.getByRole('status', { name: 'The preview' }).textContent() ?? ''), 30_000);
      // (the kinds scrolled out, so that Then another is in the picture)
      await d.locator('.modal-body').evaluate(el => { const s = el.querySelector('.ab-script') as HTMLElement; el.scrollTop += s.getBoundingClientRect().top - el.getBoundingClientRect().top - 8; });
      await page.waitForTimeout(300);
      await maskPaths(ctx);
    },
    area: page => insertDialog(page),
    pad: 14,
    callouts: [
      { at: page => insertDialog(page).locator('.ab-script .spk-line').first(), place: 'right' },
      { at: page => insertDialog(page).getByRole('group', { name: 'The script\'s inputs' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('group', { name: 'Step 2 of the series' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('button', { name: 'Then another' }), place: 'right' },
    ],
  },
  {
    name: 'asm-colour-table',
    start: 'start',
    size: [1480, 1300],
    setup: async ctx => {
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(ctx.page);
      await ctx.page.keyboard.press('Enter');
      await toolbar(ctx.page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(ctx.page);
      await d.getByRole('radio', { name: 'Table', exact: true }).click();
      await d.getByRole('radio', { name: 'Colours', exact: true }).check();
      await d.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Blue bar' }).click();
      await d.getByLabel('Each colour so many times').fill('2');
      await d.getByRole('radiogroup', { name: 'Effect' }).getByRole('radio', { name: 'Cycle' }).check();
      await d.getByRole('button', { name: 'Pause' }).click();
      await insertWhole(ctx.page);
      // (paused on frame 3 of 14, wherever the player was)
      for (let i = 0; i < 14 && (await d.getByRole('status', { name: 'The frame shown' }).textContent()) !== 'Frame 3 of 14'; i++) await d.getByRole('button', { name: 'Next frame' }).click();
      await ctx.page.waitForTimeout(600);
      await maskPaths(ctx);
    },
    area: page => insertDialog(page),
    pad: 14,
    callouts: [
      { at: page => insertDialog(page).getByRole('group', { name: 'Start from' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('group', { name: 'The palette' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('listbox', { name: 'Its colours' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('group', { name: 'Tools' }), place: 'tr' },
      { at: page => insertDialog(page).locator('.ab-row').filter({ has: page.getByLabel('Each colour so many times') }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Effect' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('group', { name: 'The colour table played' }), place: 'tr' },
      { at: page => insertDialog(page).getByRole('radiogroup', { name: 'Written as' }), place: 'tr' },
    ],
  },
  {
    name: 'asm-colour-picture',
    start: 'start',
    size: [1240, 900],
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(page);
      await page.keyboard.press('Enter');
      await toolbar(page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(page);
      await d.getByRole('radio', { name: 'Table', exact: true }).click();
      await d.getByRole('radio', { name: 'Colours', exact: true }).check();
      await d.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Blue bar' }).click();
      await d.getByLabel('Each colour so many times').fill('2');
      await d.getByRole('radiogroup', { name: 'Effect' }).getByRole('radio', { name: 'Cycle' }).check();
      await d.getByLabel('Name').fill('bar');
      await d.getByRole('button', { name: 'Insert', exact: true }).click();
      await page.getByRole('group', { name: /^Colours / }).waitFor({ timeout: 15_000 });
      // (the caret on the file's last line: the block's lines hidden, its mark and its picture in view)
      await page.locator('.scr-editor .view-lines').first().click();
      await page.keyboard.press('Control+End');
      await page.waitForTimeout(800);
      await maskPaths(ctx);
    },
    area: page => page.locator('.scr-editor').first(),
    pad: 0,
    callouts: [
      { at: page => page.locator('.scr-editor .view-line span[class*="mtk"]', { hasText: 'colours=14' }).first(), place: 'right' },
      { at: page => page.getByRole('group', { name: /^Colours / }).locator('canvas'), place: 'right' },
    ],
  },
  {
    name: 'asm-colour-player',
    start: 'start',
    size: [1240, 900],
    storage: { 'kr.inspector': '"auto"', 'kr.bottomPanel': 'false' },
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(page);
      await page.keyboard.press('Enter');
      await toolbar(page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(page);
      await d.getByRole('radio', { name: 'Table', exact: true }).click();
      await d.getByRole('radio', { name: 'Colours', exact: true }).check();
      await d.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Blue bar' }).click();
      await d.getByLabel('Each colour so many times').fill('2');
      await d.getByRole('radiogroup', { name: 'Effect' }).getByRole('radio', { name: 'Cycle' }).check();
      await d.getByLabel('Name').fill('bar');
      await d.getByRole('button', { name: 'Insert', exact: true }).click();
      await page.getByRole('group', { name: /^Colours / }).waitFor({ timeout: 15_000 });
      // (the caret on the block's mark: the Inspector has the block and plays it; paused on the fourth frame)
      const player = page.locator('.inspector').getByRole('group', { name: 'The colours played' });
      const rail = page.getByRole('button', { name: 'Inspector', exact: true });
      await until(async () => {
        await page.locator('.scr-editor .view-line', { hasText: '@block table colours=14' }).first().click();
        if ((await rail.isVisible()) && (await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
        return player.isVisible();
      });
      await player.getByRole('button', { name: 'Pause' }).click();
      const shown = player.getByRole('status', { name: 'The frame shown' });
      for (let i = 0; i < 14 && (await shown.textContent()) !== 'Frame 4 of 14'; i++) await player.getByRole('button', { name: 'Next frame' }).click();
      await page.mouse.move(5, 5);
      await maskPaths(ctx);
    },
    area: page => page.locator('.inspector .insp-asm-type'),
    pad: 16,
    callouts: [
      { at: page => page.locator('.inspector .insp-asm-colours-row label.check'), place: 'right' },
      { at: page => page.locator('.inspector canvas.ct-bars'), place: 'center' },
      { at: page => page.locator('.inspector .ct-grid-wrap'), place: 'center' },
      { at: page => page.locator('.inspector .insp-asm-colours').getByRole('status', { name: 'The frame shown' }), place: 'right' },
    ],
  },
  {
    name: 'asm-script-picker',
    start: 'start',
    size: [1240, 900],
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(page);
      await page.keyboard.press('Enter');
      await toolbar(page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(page);
      await d.getByRole('radio', { name: 'Script', exact: true }).click();
      await d.getByRole('button', { name: 'Script', exact: true }).click();
      const w = picker(page);
      await w.waitFor();
      await w.getByRole('tab', { name: /^Templates/ }).click();
      await w.getByRole('radiogroup', { name: 'Templates in' }).getByRole('radio', { name: 'JavaScript', exact: true }).click();
      await w.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: /^All/ }).click();
      await w.locator('[role="option"][data-name="anim_rotate"]').click();
      await w.getByRole('listbox').evaluate(el => { el.scrollTop = 0; });
      await page.waitForTimeout(300);
    },
    area: page => picker(page),
    pad: 16,
    callouts: [
      { at: page => picker(page).getByRole('tablist', { name: 'Scripts to choose from' }), place: 'bottom' },
      { at: page => picker(page).getByRole('radiogroup', { name: 'Templates in' }), place: 'bottom' },
      { at: page => picker(page).getByRole('searchbox', { name: 'Search the scripts' }), place: 'bottom' },
      { at: page => picker(page).getByRole('radiogroup', { name: 'Category' }), place: 'bottom' },
      { at: page => picker(page).getByRole('listbox'), place: 'left' },
      { at: page => picker(page).getByRole('region', { name: 'The script picked' }), place: 'tr' },
      { at: page => picker(page).getByRole('button', { name: 'Choose' }), place: 'top' },
    ],
  },
  {
    name: 'asm-move-music',
    start: 'start',
    size: [1240, 1080],
    setup: async ctx => {
      const { page } = ctx, dir = join(ctx.work, 'game'), demo = trkDemoSong(), sid = trkSidFile(tidySong({ ...demo, samples: [], scenes: demo.scenes.map(s => ({ ...s, cells: [s.cells[0], s.cells[1], s.cells[2], null] })) }), { at: 0x1000 }), { init, play } = parsePsid(sid), h = (v: number) => `$${v.toString(16)}`;
      mkdirSync(join(dir, 'music'), { recursive: true });
      writeFileSync(join(dir, 'music', 'song.sid'), sid);
      writeFileSync(join(dir, 'main.asm'), ['.var song = LoadSid("music/song.sid")', '* = song.location "song"', `// @block music init=${h(init)} play=${h(play)}`, '        .fill song.size, song.getData(i)', '// @end', '',
        '* = $0810 "Game"', 'start:  lda #0', '        jsr song.init', 'wait:   lda $d012', '        bne wait', `        jsr ${h(play)}`, '        ldx #0', 'copy:   sta $c000,x', '        inx', '        bne copy', '        jmp wait', '        .fill 1100, $ea', '',
        '* = $4000 "Sprites"', '// @block sprite', 'player: .fill 24 * 64, $55', '// @end', '', '* = $4800 "Charset"', '// @block charset', 'font:   .fill 2048, i', '// @end', '',
        '* = $6000 "Bitmap"', '// @block bitmap', 'title:  .fill 8000, 0', '// @end', '', '* = $8400 "Screen"', '// @block screen', 'level:  .fill 1000, 32', '// @end', ''].join('\n'));
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [dir] });
      await button(page, 'Open folder…').click();
      await ready(page);
      await page.waitForTimeout(2500);
      await page.addStyleTag({ content: '.asm-move-music .modal-body { max-height: none !important; } .toasts { display: none !important; }' });
      await page.locator('.scr-editor .codelens-decoration a', { hasText: 'Move…' }).first().click();
      const d = moveDialog(page);
      await d.getByRole('group', { name: 'Free places it fits in' }).getByRole('button').first().waitFor({ timeout: 60_000 });
      await d.getByRole('textbox', { name: 'Begins at' }).fill('$9000');
      await d.getByLabel('What changes').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(300);
    },
    area: page => moveDialog(page),
    pad: 16,
    callouts: [
      { at: page => moveDialog(page).getByRole('slider', { name: 'Memory map' }), place: 'left' },
      { at: page => moveDialog(page).getByRole('textbox', { name: 'Begins at' }), place: 'left' },
      { at: page => moveDialog(page).getByRole('group', { name: 'Free places it fits in' }), place: 'right' },
      { at: page => moveDialog(page).getByRole('status', { name: 'How it plays there' }), place: 'right' },
      { at: page => moveDialog(page).getByLabel('What changes'), place: 'right' },
      { at: page => moveDialog(page).getByRole('button', { name: /^Move/ }), place: 'top' },
    ],
  },
  {
    name: 'asm-move-gfx',
    start: 'start',
    size: [1400, 1080],
    setup: async ctx => {
      const { page } = ctx, dir = join(ctx.work, 'game');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '* = $0810 "Game"', 'start:  lda #$18', '        sta $d018', '        ldx #0', 'copy:   sta $c000,x', '        inx', '        bne copy', '        jmp *', '        .fill 900, $ea', '',
        '* = $2000 "Charset"', '// @block charset', 'font:   .fill 2048, i', '// @end', '', '* = $3000 "Sprites"', '// @block sprite', 'player: .fill 24 * 64, $55', '// @end', '',
        '* = $4400 "Screen"', '// @block screen', 'level:  .fill 1000, 32', '// @end', '', '* = $6000 "Bitmap"', '// @block bitmap', 'title:  .fill 8000, 0', '// @end', ''].join('\n'));
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [dir] });
      await button(page, 'Open folder…').click();
      await ready(page);
      await page.waitForTimeout(2500);
      await page.addStyleTag({ content: '.asm-move-gfx .modal-body { max-height: none !important; } .toasts { display: none !important; }' });
      await page.locator('.scr-editor .codelens-decoration a', { hasText: 'Move…' }).first().click();
      const d = moveGfx(page);
      await d.getByRole('textbox', { name: 'Begins at' }).fill('$5800');
      await d.getByLabel('What changes').waitFor({ timeout: 30_000 });
      await page.waitForTimeout(300);
    },
    area: page => moveGfx(page),
    pad: 16,
    callouts: [
      { at: page => moveGfx(page).getByRole('slider', { name: 'Memory map' }), place: 'left' },
      { at: page => moveGfx(page).locator('.amp-bank').nth(1), place: 'right' },
      { at: page => moveGfx(page).getByRole('textbox', { name: 'Begins at' }), place: 'left' },
      { at: page => moveGfx(page).getByRole('group', { name: 'Free places the VIC can show it from' }), place: 'right' },
      { at: page => moveGfx(page).locator('.agp-regs'), place: 'tr' },
      { at: page => moveGfx(page).getByRole('button', { name: 'Copy the lines' }), place: 'right' },
      { at: page => moveGfx(page).getByLabel('What changes'), place: 'right' },
      { at: page => moveGfx(page).getByRole('button', { name: /^Move/ }), place: 'top' },
    ],
  },
  {
    name: 'asm-delete-block',
    start: 'start',
    size: [1240, 900],
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      await caretAtEnd(page);
      await page.keyboard.press('Enter');
      await toolbar(page).getByRole('button', { name: 'Insert block' }).click();
      const d = insertDialog(page);
      await d.getByRole('radio', { name: 'Table', exact: true }).click();
      await d.getByRole('radio', { name: 'Colours', exact: true }).check();
      await d.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Blue bar' }).click();
      await d.getByRole('radiogroup', { name: 'Effect' }).getByRole('radio', { name: 'Cycle' }).check();
      await d.getByLabel('Name').fill('bar');
      await d.getByRole('button', { name: 'Insert', exact: true }).click();
      await page.getByRole('group', { name: /^Colours / }).waitFor({ timeout: 15_000 });
      // (two lines of code that read the table, before the rts)
      await page.locator('.scr-editor .view-line', { hasText: /^\s*rts\s*$/ }).first().click();
      await page.keyboard.press('Home');
      await page.keyboard.type('ldx #bar_count-1');
      await page.keyboard.press('Enter');
      await page.keyboard.type('lda bar,x');
      await page.keyboard.press('Enter');
      await ready(page);
      // (Scripts in the code opened, the block's bin)
      const line = page.locator('.asm-list').getByRole('region', { name: 'Scripts in the code', exact: true }).getByRole('button', { name: 'Scripts in the code', exact: true });
      if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
      await page.getByRole('button', { name: /^Delete the script block colortable \(main\.asm line \d+\)…$/ }).click();
      await page.getByRole('dialog', { name: 'Delete the script block colortable?' }).waitFor();
      await page.waitForTimeout(300);
      await maskPaths(ctx);
    },
    area: page => page.getByRole('dialog', { name: 'Delete the script block colortable?' }),
    pad: 16,
    callouts: [
      { at: page => page.getByRole('dialog', { name: 'Delete the script block colortable?' }).locator('.modal-body > p').first(), place: 'right' },
      { at: page => page.getByRole('list', { name: 'References' }), place: 'right' },
      { at: page => page.getByRole('dialog', { name: 'Delete the script block colortable?' }).getByRole('button', { name: 'Delete' }), place: 'right' },
    ],
  },
  {
    name: 'asm-scope-trace',
    start: 'start',
    size: [1240, 660],
    storage: { 'kr.scopeTrace': 'true', 'kr.formatAssist': 'true', 'kr.asmFormat': JSON.stringify({ loops: true }), 'kr.bottomPanel': 'false' },
    setup: async ctx => {
      const { page } = ctx, dir = join(ctx.work, 'my-intro');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'main.asm'), [
        '// the logo, a row at a time from the bottom',
        'BasicUpstart2(start)',
        '',
        'start:  ldy #6',
        'row:        ldx #39',
        'col:            lda logo,x              // a character',
        '                beq empty',
        '                sta $0400,x',
        '                lda #14',
        '                sta $d800,x',
        'empty:          dex',
        '            bpl col',
        '            jsr up',
        '            dey',
        '        bpl row',
        '        jmp *',
        '',
        'up:     rts',
        'logo:   .fill 40, 160',
        '',
      ].join('\n'));
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [dir] });
      await button(page, 'Open folder…').click();
      await ready(page);
      await page.locator('.scr-editor .view-line', { hasText: 'bpl col' }).click();
      await page.keyboard.press('End');
      await until(async () => await page.locator('.asm-trace g.lit').count() === 1, 10_000);
      await page.waitForTimeout(400);
      await maskPaths(ctx);
    },
    area: page => page.locator('.scr-editor').first(),
    pad: 0,
    callouts: [
      { at: page => page.locator('.asm-trace g[data-from="15"] path').first(), place: 'left', bare: true },
      { at: page => page.locator('.scr-editor .asm-trace-mark').last(), place: 'right' },
      { at: page => page.locator('.asm-trace g[data-from="7"] path').first(), place: 'center', bare: true },
      { at: page => page.locator('.asm-trace g.self path').first(), place: 'left', bare: true },
      { at: page => page.locator('.scr-editor .view-line', { hasText: 'sta $d800,x' }).locator('> span'), place: 'right', bare: true },
    ],
  },
  {
    name: 'asm-pictures',
    size: [1240, 880],
    setup: async ctx => {
      await continueInAssembler(ctx);
      const { page } = ctx;
      // (the sprites' block found, the caret then taken off it to the line above, so its lines are hidden)
      await page.locator('.scr-editor .view-lines').first().click();
      await page.keyboard.press('Control+f');
      await page.keyboard.type('@block sprite');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(600);
      await maskPaths(ctx);
    },
    area: page => page.locator('.scr-editor').first(),
    pad: 0,
    callouts: [
      page => page.locator('.scr-editor .asm-blk.g-gfx').first(),
      page => page.getByRole('group', { name: /^Sprites \$2000/ }).locator('.gfx-strip').first(),
      { at: page => page.getByRole('group', { name: /^Sprites \$2000/ }).locator('.gfx-cap').nth(2), place: 'bottom' },
      { at: page => page.getByRole('group', { name: /^Sprites \$2000/ }).getByRole('button', { name: 'Draw in the pictures' }), place: 'right' },
    ],
  },
  {
    name: 'asm-macros',
    start: 'start',
    size: [1480, 1180],
    storage: { 'kr.asmLayout': JSON.stringify({ listW: 420 }), 'kr.codeLibPart': '0.85' },
    setup: async ctx => {
      const { page } = ctx;
      await newAsmProject(ctx, 'hello');
      const dock = page.getByRole('region', { name: 'Macros and code', exact: true });
      await dock.getByRole('button', { name: 'Macros and code', exact: true }).click();
      await page.getByRole('tablist', { name: 'Libraries' }).getByRole('tab', { name: /^Templates/ }).click();
      await templates(page).getByRole('button', { name: /^Raster IRQ/ }).click();
      await page.waitForTimeout(500);
      await maskPaths(ctx);
    },
    area: page => [page.locator('.asm-list .asm-top'), templates(page).getByRole('button', { name: 'Add to the project' })],
    pad: 6,
    callouts: [
      page => page.getByRole('region', { name: 'Macros and code', exact: true }).getByRole('button', { name: 'Macros and code', exact: true }),
      page => page.getByRole('tablist', { name: 'Libraries' }),
      page => page.getByRole('textbox', { name: 'Search the libraries' }),
      page => templates(page).getByRole('button', { name: /^Raster IRQ/ }),
      page => page.getByRole('group', { name: 'The settings of Raster IRQ' }),
      page => templates(page).getByRole('button', { name: 'Add to the project' }),
    ],
  },
  {
    name: 'asm-debug',
    size: [1920, 1000],
    setup: async ctx => {
      const { page } = ctx;
      await continueInAssembler(ctx);
      await toolbar(page).getByRole('button', { name: 'What Debug runs in' }).click();
      await page.getByRole('menu').getByRole('menuitemcheckbox', { name: /whole C64/ }).click();
      await toolbar(page).getByRole('button', { name: /^Debug/ }).click();
      const bar = page.getByRole('group', { name: 'Debugging' });
      await until(async () => /RUN was typed/.test(await page.locator('.scr-dbg-note').textContent() ?? ''), 30_000);
      await page.waitForTimeout(800);
      await bar.getByRole('button', { name: /^Continue/ }).click();
      await page.waitForTimeout(2000);
      await bar.getByRole('button', { name: 'Pause' }).click();
      await bar.getByRole('button', { name: /^Continue/ }).waitFor();
      // a breakpoint on the main loop's jsr GETIN (its label l_0862, typed in the Breakpoints tab), Continue to it, then
      // Over the JSR: the PC on the line after the breakpoint's
      await page.getByRole('tablist', { name: 'Output of the Assembler' }).getByRole('tab', { name: /^Breakpoints/ }).click();
      const list = page.getByRole('region', { name: 'Breakpoints' });
      await list.getByRole('combobox', { name: 'What the new stop is' }).selectOption('code');
      await list.getByRole('textbox', { name: 'Address of the new stop' }).fill('l_0862');
      await list.getByRole('textbox', { name: 'Address of the new stop' }).press('Enter');
      await page.getByRole('button', { name: 'Output', exact: true }).click();
      await page.waitForTimeout(300);
      await bar.getByRole('button', { name: /^Continue/ }).click();
      await bar.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(500);
      await bar.getByRole('button', { name: /^Over/ }).click();
      await page.waitForTimeout(1200);
      await maskPaths(ctx);
    },
    callouts: [
      page => page.getByRole('group', { name: 'Debugging' }),
      { at: page => page.locator('.scr-editor .scr-pc-glyph').first(), place: 'left' },
      { at: page => page.locator('.scr-editor .scr-bp').first(), place: 'left' },
      page => page.getByRole('complementary', { name: 'Debugger' }),
      page => page.getByRole('region', { name: 'C64 screen' }),
      page => page.locator('.scr-dbg-note'),
      page => page.getByRole('group', { name: 'Debugging' }).getByRole('button', { name: 'Stop' }),
    ],
  },
  {
    name: 'asm-new-cartridge',
    start: 'start',
    size: [1480, 1040],
    setup: async ctx => {
      const { page } = ctx;
      await button(page, 'New project…').click();
      await page.getByRole('button', { name: 'Assembler project', exact: true }).click();
      const form = page.getByRole('form', { name: 'New Assembler project' });
      await form.getByRole('textbox').first().fill('Star Runner');
      await stubDialogs(ctx.app, { open: [ctx.work] });
      await form.getByRole('button', { name: 'Change…' }).click();
      await form.locator('.apt-card').filter({ hasText: 'A CRT that starts' }).click();
      await page.waitForTimeout(300);
      await maskPaths(ctx);
    },
    area: page => page.getByRole('dialog', { name: 'New Assembler project' }),
    pad: 14,
    callouts: [
      { at: page => page.getByRole('group', { name: 'Type of project' }), place: 'left' },
      { at: page => page.getByRole('group', { name: 'Cartridge' }), place: 'left' },
      { at: page => page.getByRole('group', { name: 'The program runs' }), place: 'left' },
    ],
  },
  {
    name: 'asm-cartridge',
    start: 'start',
    size: [1500, 900],
    storage: { 'kr.cart.pane': '"macros"' },
    setup: async ctx => {
      const { page } = ctx, dir = join(ctx.work, 'Star Runner');
      await button(page, 'New project…').click();
      await page.getByRole('button', { name: 'Assembler project', exact: true }).click();
      const form = page.getByRole('form', { name: 'New Assembler project' });
      await form.getByRole('textbox').first().fill('Star Runner');
      await stubDialogs(ctx.app, { open: [ctx.work] });
      await form.getByRole('button', { name: 'Change…' }).click();
      await form.locator('.apt-card').filter({ hasText: 'A CRT that starts' }).click();
      await form.getByRole('button', { name: 'Create project' }).click();
      await ready(page);
      await page.addStyleTag({ content: '.toasts { display: none !important; }' });
      // (bytes a packer can do something with, and not all of them)
      const part = (at: number, n: number, k: number) => Uint8Array.from({ length: n + 2 }, (_, i) => (i < 2 ? [at & 255, at >> 8][i] : i % 97 < 60 ? (i * 73 + k * 29 + ((i * i) >> 3)) & 255 : k));
      writeFileSync(join(dir, 'level1.prg'), part(0x4000, 9000, 1));
      writeFileSync(join(dir, 'level2.prg'), part(0x4000, 11000, 2));
      writeFileSync(join(dir, 'font.64c'), part(0x3800, 2048, 3));
      writeFileSync(join(dir, 'music.sid'), trkSidFile(tidySong({ ...trkDemoSong(), samples: [] }), { at: 0x1000 }));
      await page.locator('.main-tabs').getByRole('tab', { name: 'Cartridge' }).click();
      await button(page, 'Add resources…').click();
      const add = page.getByRole('dialog', { name: 'Add resources' });
      for (const f of ['font.64c', 'level1.prg', 'level2.prg', 'music.sid']) await add.getByRole('checkbox', { name: f }).check();
      await add.getByRole('button', { name: 'Add 4 files' }).click();
      await until(async () => /ready to build/.test(await page.locator('.crtp .spdl-state').textContent() ?? ''), 20_000);
      await page.locator('.crtp-banks-in h3').click();
      await page.mouse.move(5, 5);
      await page.waitForTimeout(400);
      await maskPaths(ctx);
    },
    area: page => page.locator('.crtp'),
    pad: 0,
    callouts: [
      { at: page => page.locator('.crtp .spdl-state'), place: 'left' },
      { at: page => page.getByRole('region', { name: 'Placements' }), place: 'top' },
      { at: page => page.getByRole('region', { name: 'Resources' }), place: 'top' },
      { at: page => page.getByRole('region', { name: 'The cartridge' }), place: 'top' },
      { at: page => page.locator('.crtp-banks-in'), place: 'top' },
      page => page.locator('.crtp .spdl-tabs'),
    ],
  },
  {
    name: 'asm-spindle',
    start: 'start',
    size: [1500, 1050],
    storage: { 'kr.spindle.pane': '"macros"' },
    setup: async ctx => {
      const { page } = ctx, dir = join(ctx.work, 'my-game');
      mkdirSync(dir, { recursive: true });
      // (bytes a packer can do something with, and not all of them)
      const part = (at: number, n: number, k: number) => Uint8Array.from({ length: n + 2 }, (_, i) => (i < 2 ? [at & 255, at >> 8][i] : i % 97 < 60 ? (i * 73 + k * 29 + ((i * i) >> 3)) & 255 : k));
      writeFileSync(join(dir, 'main.asm'), ['BasicUpstart2(start)', '* = $0810', 'start:  lda #0', '        sta $d020', 'wait:   jmp wait', '        .fill 3000, i * 7 + (i >> 4)', ''].join('\n'));
      writeFileSync(join(dir, 'level-1.prg'), part(0x4000, 21000, 1));
      writeFileSync(join(dir, 'level-2.prg'), part(0x4000, 26000, 2));
      writeFileSync(join(dir, 'the-end.prg'), part(0xa000, 15000, 3));
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [dir] });
      await button(page, 'Open folder…').click();
      await ready(page);
      await page.addStyleTag({ content: '.toasts { display: none !important; }' });
      await page.locator('.main-tabs').getByRole('tab', { name: 'Spindle' }).click();
      await button(page, 'Use Spindle with main.asm').click();
      await button(page, 'Add loads…').click();
      const add = page.getByRole('dialog', { name: 'Add loads' });
      for (const f of ['level-1.prg', 'level-2.prg', 'the-end.prg']) await add.getByRole('checkbox', { name: f }).check();
      await add.getByRole('button', { name: 'Add 3 files' }).click();
      await until(async () => await page.locator('.spdl-size').count() === 4, 20_000);
      await button(page, 'Time the loads').click();
      await until(async () => await page.locator('.spdl-time').count() === 4 && /Time/.test(await page.locator('.spdl-head').textContent() ?? ''), 90_000);
      await page.locator('.spdl-disk-head h3').click();
      await page.mouse.move(5, 5);
      await page.waitForTimeout(400);
      await maskPaths(ctx);
    },
    area: page => page.locator('.spdl'),
    pad: 0,
    callouts: [
      page => page.locator('.spdl-sides'),
      { at: page => page.locator('.spdl-state'), place: 'left' },
      page => page.locator('.spdl-bar'),
      page => page.locator('.spdl-loads'),
      page => page.locator('.spdl-round'),
      page => page.locator('.spdl-tabs'),
    ],
  },
];
