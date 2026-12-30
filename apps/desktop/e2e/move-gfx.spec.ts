/* Sprites, a charset, a bitmap and a screen moved in memory (spec 10.7, Flytta grafiken): from the line over the block
 * (⇄ Move…) and from the Inspector, to a place the VIC can show them from, chosen in a map of what the program has in
 * memory, with how $dd00, $d018, the sprites' pointers and $01 are set there; the same map in Insert block. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const SOURCE = [
  'BasicUpstart2(start)',
  '* = $0810 "Program"',
  'start:  lda #$18',
  '        sta $d018',
  '        lda #$c0',
  '        sta $07f8',
  '        inc $4000',
  'wait:   jmp wait',
  '',
  '* = $2000',
  '// @block charset hires',
  'font:   .fill 2048, i',
  '// @end',
  '',
  '* = $3000',
  '// @block sprite multicolor',
  'ship:   .fill 128, 255',
  '// @end',
  'after:  .byte 1',
  '',
  '* = $4400',
  '// @block screen',
  'level:  .fill 1000, 32',
  '// @end',
  '',
  '* = $6000',
  '// @block bitmap',
  'title:  .fill 8000, 0',
  '// @end',
  '',
].join('\n');

test('graphics moved in memory: where the VIC can show them, its registers, the lines that show them; Ctrl+Z; the Inspector; Insert block', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'moved');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const dialog = (name: string) => page.getByRole('dialog', { name: `Move the ${name}` });
  const at = (d: ReturnType<typeof dialog>) => d.getByRole('textbox', { name: 'Begins at' }), status = (d: ReturnType<typeof dialog>) => d.getByRole('status', { name: 'What the place is' });
  const reg = (d: ReturnType<typeof dialog>, name: string) => d.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  const undo = async () => { await page.locator('.scr-editor .inputarea').focus(); await page.keyboard.press('Control+z'); };
  /** the address `a` of the map */
  const onMap = async (d: ReturnType<typeof dialog>, a: number) => { const b = (await d.getByRole('slider', { name: 'Memory map' }).boundingBox())!, k = b.width / 904; return { x: b.x + (44 + (a & 0xfff) * 768 / 0x1000) * k, y: b.y + (13 + ((a >> 12) + 0.4) * 19) * k }; };
  const moves = page.locator('.scr-editor .codelens-decoration a', { hasText: 'Move…' });
  const inspector = async (line: string) => {
    const row = page.locator('.scr-editor .view-line', { hasText: line });
    // (the editor has only the lines in view)
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+Home');
    // (it is drawn a moment after the key: a row still there from before is about to go)
    await expect(page.locator('.scr-editor .view-line', { hasText: 'BasicUpstart2' })).toBeVisible();
    for (let i = 0; i < 12 && !await row.isVisible(); i++) { await page.keyboard.press('PageDown'); await row.waitFor({ timeout: 300 }).catch(() => { /* it is further down */ }); }
    // (a picture that is drawn over the row just then moves it from under the pointer: clicked again until the caret is on it)
    const n = disk().split('\n').findIndex(l => l.includes(line)) + 1;
    await expect(async () => { await row.click({ timeout: 2000 }); await expect(page.locator('.statusbar')).toContainText(`line ${n}`, { timeout: 1000 }); }).toPass({ timeout: 20_000 });
    const rail = page.getByRole('button', { name: 'Inspector', exact: true }), button = page.getByRole('button', { name: 'Move in memory…' });
    // (the click in the code folds an open inspector in: its button is there till then)
    if (await rail.isVisible()) { await expect(rail).not.toHaveClass(/\bon\b/); await rail.click(); }
    await button.click();
  };

  await test.step('the line over each block of graphics has Move…', async () => { await expect(moves).toHaveCount(4); });
  const font = dialog('charset font');
  await test.step('the charset: the places free, those the VIC cannot show it from', async () => {
    await moves.first().click();
    await expect(font).toBeVisible();
    await expect(status(font)).toContainText('It is at $2000 now');
    await expect(font.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await expect(font.getByRole('group', { name: 'Free places the VIC can show it from' }).getByRole('button').first()).toContainText('bank 0');
    await expect(font.getByLabel('Legend')).toContainText('the VIC sees the character ROM');
    await expect(reg(font, '$d018')).toContainText('$18');
    await shot(page, 'move-gfx-now');
    const rom = await onMap(font, 0x1900);
    await page.mouse.click(rom.x, rom.y);
    await expect(at(font)).toHaveValue('$1800');
    await expect(status(font)).toContainText('The VIC sees the character ROM at $1000–$1fff');
    await at(font).fill('$2100');
    await expect(status(font)).toContainText('from a multiple of $0800');
    await at(font).fill('$3000');
    await expect(status(font)).toContainText('It would lie over ship, sprites');
    await shot(page, 'move-gfx-taken');
  });
  await test.step('another bank: how $dd00, $d018 and $01 are set, and what has to change by hand', async () => {
    const p = await onMap(font, 0x5a00);
    await page.mouse.click(p.x, p.y);
    await expect(at(font)).toHaveValue('$5800');
    await expect(status(font)).toContainText('VIC bank 1');
    await expect(reg(font, '$dd00')).toContainText('%xxxxxx10');
    await expect(reg(font, '$d018')).toContainText('$16');
    await expect(reg(font, '$d018')).toContainText('the screen level, $4400');
    await expect(reg(font, '$01')).toContainText('$37');
    await expect(font.getByLabel('The lines that set it')).toContainText('ora #%00000010');
    await expect(font.getByLabel('Lines to change by hand')).toContainText('needs bits 1-3 %011: $16');
    await expect(font.getByLabel('Left in the old bank')).toContainText('ship, sprites at $3000');
    await shot(page, 'move-gfx-bank');
    await at(font).fill('$e000');
    await expect(reg(font, '$01')).toContainText('$35');
    await at(font).fill('$a000');
    await expect(reg(font, '$01')).toContainText('$36');
    await at(font).fill('$d000');
    await expect(reg(font, '$01')).toContainText('$34');
    await expect(status(font)).toContainText('pack the program');
    await shot(page, 'move-gfx-io');
  });
  await test.step('the same bank: $d018 changes with it, and Ctrl+Z moves it back', async () => {
    await at(font).fill('$2800');
    await font.getByRole('slider', { name: 'Memory map' }).press('ArrowRight');
    await font.getByRole('slider', { name: 'Memory map' }).press('ArrowRight');
    await expect(at(font)).toHaveValue('$3800');
    await expect(font.getByLabel('Lines that name its old place')).toContainText('lda #$18 → lda #$1e'.replace('lda', 'start:  lda').replace('→ lda', '→ start:  lda'));
    await font.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(font).toBeHidden();
    await expect(toast(page, 'The charset font is at $3800 now. Ctrl+Z moves it back')).toBeVisible();
    await expect.poll(disk).toBe(SOURCE.replace('* = $2000', '* = $3800').replace('#$18', '#$1e'));
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('sprites from the Inspector: their pointers, and what follows them stays', async () => {
    await inspector('ship:');
    const d = dialog('sprites ship');
    await expect(status(d)).toContainText('They are at $3000 now');
    const a = await onMap(d, 0x3020), b = await onMap(d, 0x3c20);
    await at(d).fill('$3040');
    await page.mouse.move(a.x + 6, a.y); await page.mouse.move(b.x, b.y);
    await page.mouse.down(); await page.mouse.move(b.x + 14, b.y, { steps: 3 }); await page.mouse.up();
    await expect(at(d)).toHaveValue(/^\$3c[48c]0$/);
    await at(d).fill('$3c40');
    await expect(reg(d, '$07f8–$ff')).toContainText('$f1–$f2');
    await expect(d.getByLabel('Lines that name its old place')).toContainText('lda #$c0 → lda #$f1');
    await expect(d.getByLabel('What changes')).toContainText('What comes after the block stays at $3080');
    await shot(page, 'move-gfx-sprites');
    await d.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(toast(page, 'The sprites ship are at $3c40 now. Ctrl+Z moves them back')).toBeVisible();
    await expect.poll(disk).toBe(SOURCE.replace('* = $3000', '* = $3c40').replace('#$c0', '#$f1').replace('after:', '        * = $3080 // what comes after the block stays where it was\nafter:'));
    await undo();
    await expect.poll(disk).toBe(SOURCE);
  });
  await test.step('the screen and the bitmap, with what they are shown with', async () => {
    await inspector('level:');
    const s = dialog('screen level');
    await expect(s.getByRole('radiogroup', { name: 'Shown with' })).toHaveCount(0);
    await at(s).fill('$0c00');
    await s.getByRole('radio', { name: 'the ROM\'s lower and upper case, $1800' }).click();
    await expect(reg(s, '$d018')).toContainText('$36');
    await shot(page, 'move-gfx-screen');
    await page.keyboard.press('Escape');
    await inspector('title:');
    const b = dialog('bitmap title');
    await at(b).fill('$a000');
    await expect(reg(b, '$d011')).toContainText('$3b');
    await expect(b.getByLabel('How the VIC is set there')).toContainText('has no screen in VIC bank 2');
    await shot(page, 'move-gfx-bitmap');
    await page.keyboard.press('Escape');
    await expect(b).toBeHidden();
  });
  await test.step('Insert block: Insert at… is the same window', async () => {
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+End');
    await page.getByRole('button', { name: 'Insert block' }).click();
    const i = page.getByRole('dialog', { name: 'Insert block' });
    await i.getByRole('radio', { name: 'Sprites', exact: true }).click();
    await i.getByRole('radio', { name: 'Empty .byte lines to fill in' }).check();
    await i.getByRole('button', { name: 'Insert at…' }).click();
    const w = page.getByRole('dialog', { name: 'Insert the sprites sprite at…' });
    // (the first free place in the bank the program shows; the VIC shows sprites there once their pointers say so)
    await expect(at(w)).toHaveValue('$0840');
    await w.getByRole('group', { name: 'Free places the VIC can show it from' }).getByRole('button', { name: /bank 1/ }).first().click();
    await expect(at(w)).toHaveValue('$4040');
    await expect(status(w)).toContainText('VIC bank 1');
    await expect(w.getByLabel('What changes')).toContainText('The block goes in with a * = $4040');
    await shot(page, 'insert-gfx-at');
    await w.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(i).toBeHidden();
    await expect.poll(disk).toContain('* = $4040');
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });
});

const PICTURE = [
  'BasicUpstart2(start)',
  '* = $0810 "Program"',
  'start:  lda $dd00',
  '        and #%11111100',
  '        ora #%00000010',
  '        sta $dd00',
  '        lda #$08',
  '        sta $d018',
  'wait:   jmp wait',
  '',
  '* = $6000',
  '// @block bitmap multicolor',
  'pic:    .fill 8000, i',
  '// @end',
  '// its screen: the colours of each 8×8 cell (the VIC reads it where $d018 says, in the bitmap\'s bank)',
  '// @block screen',
  'pic_screen:',
  '        .fill 1000, i * 3',
  '// @end',
  '// its colours: a program copies them to colour RAM at $d800',
  '// @block data',
  'pic_colors:',
  '        .fill 1000, i * 5',
  '// @end',
  '.label pic_bg = $0a',
  '',
].join('\n');

test('a picture: its screen put where the VIC reads it, and the lines that copy its colours', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'picture');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, PICTURE);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  await page.locator('.scr-editor .codelens-decoration a', { hasText: 'Move…' }).first().click();
  const d = page.getByRole('dialog', { name: 'Move the bitmap pic' }), box = d.getByRole('checkbox', { name: /Put its screen/ }), lines = d.getByLabel('The lines that copy the colours');
  await expect(box).toBeChecked();
  await expect(box.locator('..')).toContainText('pic_screen, at $4000');
  await expect(lines).toContainText('lda #pic_bg');
  await expect(lines).toContainText('sta $d800,x');
  await expect(lines).not.toContainText('pic_screen');
  await shot(page, 'move-gfx-picture');
  await test.step('left where it is, the lines copy the screen too; the bitmap has nothing to move', async () => {
    await box.uncheck();
    await expect(lines).toContainText('lda pic_screen,x');
    await expect(lines).toContainText('sta $4000,x');
    await expect(d.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await shot(page, 'move-gfx-picture-copy');
    await box.check();
  });
  await test.step('all of the lines are copied', async () => {
    // (caught in the page: the clipboard of the computer the tests run on is left alone)
    await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: (t: string) => { document.body.dataset.copied = t; return Promise.resolve(); } }); });
    await d.getByRole('button', { name: 'Copy all of it' }).click();
    await expect.poll(() => page.evaluate(() => document.body.dataset.copied ?? '')).toMatch(/sta \$dd00[\s\S]*sta \$d018[\s\S]*sta \$d021[\s\S]*sta \$d800,x[\s\S]*bne !-/);
  });
  await test.step('the screen alone is moved, and Ctrl+Z puts it back', async () => {
    await expect(d.getByLabel('What changes')).toContainText('Its screen, pic_screen, is at $4000');
    await d.getByRole('button', { name: 'Move its screen' }).click();
    await expect(toast(page, 'The screen pic_screen is at $4000 now')).toBeVisible();
    const moved = PICTURE.replace('// its screen', '        * = $4000\n// its screen').replace('// its colours', '        * = $8328 // what comes after the block stays where it was\n// its colours');
    await expect.poll(disk).toBe(moved);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await page.locator('.scr-editor .inputarea').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(disk).toBe(PICTURE);
  });
});

test('Insert at… with a picture: its screen goes where the VIC reads it, or is copied there', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'insertpic'), kla = join(work, 'nice.kla');
  mkdirSync(dir);
  const file = join(dir, 'main.asm'), koala = Uint8Array.from({ length: 10003 }, (_, i) => (i === 0 ? 0 : i === 1 ? 0x60 : i === 10002 ? 6 : (i * 7) & 0xff));
  writeFileSync(file, 'BasicUpstart2(start)\n* = $0810\nstart:  jmp start\n');
  writeFileSync(kla, koala);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await page.locator('.scr-editor .inputarea').focus();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  const i = page.getByRole('dialog', { name: 'Insert block' });
  await i.getByRole('radio', { name: 'Bitmap', exact: true }).click();
  await stubDialogs(app, { open: [kla] });
  await i.getByRole('radio', { name: 'From a file…' }).check();
  await i.getByRole('button', { name: 'Insert at…' }).click();
  const w = page.getByRole('dialog', { name: 'Insert the bitmap nice at…' }), lines = w.getByLabel('The lines that copy the colours'), box = w.getByRole('checkbox', { name: /Put its screen/ });
  await w.getByRole('textbox', { name: 'Begins at' }).fill('$6000');
  await expect(box.locator('..')).toContainText('nice_screen, at $4000');
  await box.uncheck();
  await expect(lines).toContainText('lda nice_screen,x');
  await box.check();
  await expect(lines).toContainText('lda nice_colors,x');
  await expect(lines).not.toContainText('nice_screen');
  await expect(w.getByLabel('What changes')).toContainText('Its screen, nice_screen, has a * = $4000');
  await shot(page, 'insert-picture-at');
  await w.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(i).toBeHidden();
  const disk = () => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  await expect.poll(disk).toMatch(/\* = \$6000 "nice"[\s\S]*\nnice:[\s\S]*\* = \$4000 "nice_screen"[\s\S]*\nnice_screen:[\s\S]*\* = \$7f40 "nice colours"[\s\S]*\nnice_colors:/i);
  await expect(page.locator('.scr-check')).toContainText('Ready');
});
