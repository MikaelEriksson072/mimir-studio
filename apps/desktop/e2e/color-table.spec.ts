/* Colour tables in an Assembler project (spec 10.7, Färgtabeller): Insert block → Table → Colours. The colours from a
 * ramp, the palette clicked into the strip (at its end, in place of the one picked), one taken away, the tools; an
 * effect played as raster bars, its frames a line each in the block of the script colortable, the template put in the
 * project; the block's frames drawn as colours in the editor (a row a frame, its lines hidden, not folded); Edit… on the
 * block has the colours again by sight, a change written in its input; the Inspector plays the block's frames with the
 * caret on its mark. The Inspector's Colours: unticked on the block, the project's colortable gives frames as a table
 * (as a copy of it from before colours did) and the block is run again with no colours; ticked, colours again; on a
 * table marked by hand it puts the word colours on its mark and takes it off. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
/** the editor's lines as they are drawn, top to bottom (Monaco draws only those in view) */
const editorText = (page: Page) => page.locator('.scr-editor .view-lines').evaluate(el => [...el.querySelectorAll<HTMLElement>('.view-line')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top)).map(l => (l.textContent ?? '').replace(/\u00a0/g, ' ')).join('\n'));

test('Insert block in the Assembler: a colour table made by sight (a ramp, the palette, the strip, the tools), animated by an effect played as raster bars, written as a block of the script colortable a frame a line; Edit… has the colours again', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'colours');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  // (a table of colours marked by hand, with no word colours: the last step gives it one)
  writeFileSync(file, 'BasicUpstart2(start)\nstart:\n  rts\n\n// @block table\nhand:\n  .byte 6, 14, 3, 1\n// @end\n\n');
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const code = page.locator('.scr-editor .view-lines');
  const dialog = page.getByRole('dialog', { name: 'Insert block' });
  const lines = dialog.getByLabel('The lines');
  const disk = () => readFileSync(file, 'utf8');
  const strip = dialog.getByRole('listbox', { name: 'Its colours' });
  const cells = strip.getByRole('option');
  const palette = (name: string) => dialog.getByRole('group', { name: 'The palette' }).getByRole('button', { name, exact: true });
  const colours = async () => (await cells.evaluateAll(els => els.map(e => e.getAttribute('aria-label')!.replace(/^Colour \d+: /, ''))));
  await code.click();
  await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.getByRole('button', { name: 'Insert block' }).click();
  await dialog.getByRole('radio', { name: 'Table', exact: true }).click();

  await test.step('Colours: a blue bar to start with, played as raster bars; a ramp, the palette and the tools change the strip', async () => {
    await dialog.getByRole('radio', { name: 'Colours' }).check();
    await expect(dialog.getByRole('radiogroup', { name: 'Its values as' })).toHaveCount(0);
    await expect(cells).toHaveCount(7);
    expect(await colours()).toEqual(['blue', 'light blue', 'cyan', 'white', 'cyan', 'light blue', 'blue']);
    await expect(dialog.getByLabel('What the block is')).toHaveText('7 colours, 7 bytes');
    await expect(dialog.getByLabel('Raster bars, frame 1 of 1')).toBeVisible();
    await expect(dialog.getByLabel('Name')).toHaveValue('colors');
    await expect(dialog.getByRole('radio', { name: 'A block of the script colortable' })).toBeChecked();
    // a ramp to start from
    await dialog.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Fire' }).click();
    expect(await colours()).toEqual(['black', 'brown', 'red', 'orange', 'light red', 'yellow', 'white']);
    // the palette: at the end; in place of the one picked; the picked one taken away (Delete)
    await palette('Light grey (15)').click();
    await expect(cells).toHaveCount(8);
    await cells.nth(0).click();
    await expect(cells.nth(0)).toHaveAttribute('aria-selected', 'true');
    await palette('Blue (6)').click();
    expect((await colours()).slice(0, 2)).toEqual(['blue', 'brown']);
    await page.keyboard.press('Delete');
    expect(await colours()).toEqual(['brown', 'red', 'orange', 'light red', 'yellow', 'white', 'light grey']);
    await dialog.getByRole('button', { name: 'Remove' }).click();
    expect(await colours()).toEqual(['red', 'orange', 'light red', 'yellow', 'white', 'light grey']);
    // the tools: back to front, a step darker, there and back
    await dialog.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Reverse' }).click();
    expect(await colours()).toEqual(['light grey', 'white', 'yellow', 'light red', 'orange', 'red']);
    await dialog.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Darker' }).click();
    expect(await colours()).toEqual(['grey', 'light grey', 'light red', 'orange', 'red', 'brown']);
    await dialog.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Clear' }).click();
    await expect(cells).toHaveCount(0);
    await expect(dialog.getByRole('alert')).toContainText('colors: one colour at least');
    await dialog.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Blue bar' }).click();
    await dialog.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Clear' }).click();
    for (const c of ['Blue (6)', 'Light blue (14)', 'Cyan (3)', 'White (1)']) await palette(c).click();
    await dialog.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Mirror' }).click();
    expect(await colours()).toEqual(['blue', 'light blue', 'cyan', 'white', 'cyan', 'light blue', 'blue']);
  });

  await test.step('an effect: cycle makes a frame for each place, played, written a frame a line with its size and count', async () => {
    await dialog.getByLabel('Each colour so many times').fill('2');
    await dialog.getByRole('radio', { name: 'Cycle' }).check();
    await expect(dialog.getByLabel('What the block is')).toHaveText('14 frames of cycle, 14 colours a frame: 196 bytes');
    await expect(dialog.getByLabel('Frames', { exact: true })).toHaveAttribute('placeholder', '14');
    await expect(dialog.getByRole('status', { name: 'The frame shown' })).toHaveText(/^Frame \d+ of 14$/);
    // (it plays: the frame shown moves on)
    const first = await dialog.getByRole('status', { name: 'The frame shown' }).textContent();
    await expect(dialog.getByRole('status', { name: 'The frame shown' })).not.toHaveText(first!);
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await expect(lines).toContainText(['// @script colortable', '// @in  colors  = [6, 14, 3, 1, 3, 14, 6]', '// @in  effect  = "cycle"', '// @in  stretch = 2', '// @out frames  = colors', '// @out size    = colors_size', '// @out count   = colors_count'].join('\n'));
    await expect(lines).toContainText('// @block table colours=14\ncolors:\n        // frames: byte[] colours size a line · every frame, one after the other, a frame a line\n        .byte $06, $06, $0e, $0e, $03, $03, $01, $01, $03, $03, $0e, $0e, $06, $06\n        .byte $06, $06, $06, $0e, $0e, $03, $03, $01, $01, $03, $03, $0e, $0e, $06\n');
    await expect(dialog.getByLabel('About the script')).toContainText('The script colortable goes in the project\'s scripts with the block');
    await expect(dialog.getByLabel('About the script')).toContainText('how many colours a frame has colors_size and how many frames colors_count');
    // (as values: a frame a line too)
    await dialog.getByRole('radio', { name: '.byte lines of its values' }).check();
    await expect(lines).toContainText('// @block table colours=14\ncolors:\n        // colours: 14 frames of cycle, 14 colours a frame, a frame a line\n        .byte $06, $06, $0e, $0e, $03, $03, $01, $01, $03, $03, $0e, $0e, $06, $06\n');
    await dialog.getByRole('radio', { name: 'A block of the script colortable' }).check();
    await dialog.getByLabel('Name').fill('bar');
    await shot(page, 'color-table-insert');
    await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toast(page, /^Inserted the colour table of the script colortable/)).toBeVisible();
    await expect.poll(disk, { timeout: 5000 }).toContain('// @script colortable\n// @in  colors  = [6, 14, 3, 1, 3, 14, 6]\n// @in  effect  = "cycle"\n// @in  stretch = 2\n// @out frames  = bar\n// @out size    = bar_size\n// @out count   = bar_count\n');
    expect(disk()).toContain('// @block table colours=14\nbar:\n        // frames: byte[] colours size a line · every frame, one after the other, a frame a line\n        .byte $06, $06, $0e, $0e, $03, $03, $01, $01, $03, $03, $0e, $0e, $06, $06\n');
    expect(disk()).toMatch(/\.const bar_size = \$0e +\/\/ size: number/);
    expect(disk()).toMatch(/\.const bar_count = \$0e +\/\/ count: number/);
    await expect(page.locator('.scr-check')).toContainText('Ready');
  });

  await test.step('the frames drawn as colours in the editor: a row a frame over its lines, which are hidden (not folded) until a double-click', async () => {
    const pic = page.getByRole('group', { name: /^Colours \$[0-9a-f]{4}–\$[0-9a-f]{4}, lines \d+–\d+$/ });
    await expect(pic).toBeVisible({ timeout: 15_000 });
    const cells = pic.locator('canvas[aria-label="14 frames of 14 colours"]');
    await expect(cells).toBeVisible();
    await expect.poll(() => editorText(page)).not.toContain('.byte $06, $06, $0e, $0e');
    const text = await editorText(page);
    expect(text).toContain('bar:');
    expect(text).toContain('// frames: byte[] colours size a line');
    // (a cell 16 pixels wide, a row 14 high: the first frame blue, blue, light blue …, white at its 7th; the second one
    // a place on, cyan there and white at its 8th)
    const pixel = (x: number, y: number) => cells.evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data].slice(0, 3).join(','), [x, y]);
    expect(await pixel(4, 4)).toBe('53,40,121');
    expect(await pixel(6 * 16 + 4, 4)).toBe('255,255,255');
    expect(await pixel(6 * 16 + 4, 14 + 4)).toBe('112,164,178');
    expect(await pixel(7 * 16 + 4, 14 + 4)).toBe('255,255,255');
    await cells.hover({ position: { x: 4, y: 14 + 4 } });
    await expect(cells).toHaveAttribute('title', /^\$06 blue · \$[0-9a-f]{4} · frame 2 of 14 · line \d+ · a double-click shows the lines$/);
    await shot(page, 'color-table-picture');
    // a double-click on the second frame: its line shown under the picture
    await cells.dblclick({ position: { x: 4, y: 14 + 4 } });
    await expect.poll(() => editorText(page)).toContain('.byte $06, $06, $06, $0e, $0e, $03, $03, $01, $01, $03, $03, $0e, $0e, $06');
    await expect(pic).toBeVisible();
    // (the caret to the top again: the lines hidden, the block's head in view)
    await page.keyboard.press('Control+Home');
    await expect.poll(() => editorText(page)).not.toContain('.byte $06, $06, $06, $0e');
  });

  await test.step('Edit… on the block has its colours by sight: a change is written in its input, Run and update writes the block again', async () => {
    const lens = (name: string) => page.locator('.scr-editor .codelens-decoration a', { hasText: name });
    await expect(lens('as its script and inputs make it')).toBeVisible();
    await lens('Edit…').click();
    const own = page.getByRole('dialog', { name: 'Script block' });
    await expect(own.getByLabel('Script', { exact: true })).toHaveAttribute('data-value', 'colortable');
    const ownCells = own.getByRole('listbox', { name: 'Its colours' }).getByRole('option');
    await expect(ownCells).toHaveCount(7);
    await expect(own.getByRole('radio', { name: 'Cycle' })).toBeChecked();
    await expect(own.getByRole('status', { name: 'The frame shown' })).toHaveText(/ of 14$/);
    // a fade out in place of the cycle, and a ramp: the inputs' fields say them
    await own.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'Grey bar' }).click();
    await expect(own.getByLabel('Input colors', { exact: true })).toHaveValue('[11, 12, 15, 1, 15, 12, 11]');
    await own.getByRole('radio', { name: 'Fade out' }).check();
    await expect(own.getByLabel('Input effect', { exact: true })).toHaveValue('"fadeout"');
    await expect(own.getByRole('status', { name: 'The frame shown' })).toHaveText(/ of 5$/);
    await shot(page, 'color-table-edit');
    await own.getByRole('button', { name: 'Run and update' }).click();
    await expect(own).toBeHidden();
    await expect.poll(disk).toContain('// @in  colors  = [11, 12, 15, 1, 15, 12, 11]\n// @in  effect  = "fadeout"\n// @in  stretch = 2\n');
    expect(disk()).toContain('        .byte $0b, $0b, $0c, $0c, $0f, $0f, $01, $01, $0f, $0f, $0c, $0c, $0b, $0b\n        .byte $00, $00, $0b, $0b, $0c, $0c, $0f, $0f, $0c, $0c, $0b, $0b, $00, $00\n');
    expect(disk()).toMatch(/\.const bar_count = \$05 /);
    await expect(page.locator('.scr-check')).toContainText('Ready');
    // (the picture is the new frames)
    await expect(page.getByRole('group', { name: /^Colours / }).locator('canvas[aria-label="5 frames of 14 colours"]')).toBeVisible();
  });

  await test.step('the Inspector plays the block\'s colours with the caret on its mark: raster bars, a wash and a row a frame, the frames as the program has them', async () => {
    const block = page.locator('.inspector .insp-asm');
    const player = block.getByRole('group', { name: 'The colours played' }), shown = player.getByRole('status', { name: 'The frame shown' });
    const rail = page.getByRole('button', { name: 'Inspector', exact: true });
    const want = disk().split('\n').findIndex(l => l.startsWith('// @block table colours=14')) + 1;
    expect(want).toBeGreaterThan(0);
    // (the caret on the mark's line, clicked again until the Inspector has it: the editor may still be scrolling)
    await expect(async () => {
      await page.locator('.scr-editor .view-line', { hasText: '@block table colours=14' }).first().click();
      if ((await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
      await expect(block).toContainText(`marked on line ${want}`, { timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect(player).toBeVisible();
    await expect(block.getByLabel('What the colours are')).toHaveText('5 frames of 14 colours, 14 a frame (colours=14): as the program has them now.');
    await expect(player.locator('canvas[aria-label="The 5 frames, a row each"]')).toBeVisible();
    await expect(shown).toHaveText(/^Frame [1-5] of 5$/);
    // paused on the first frame, then the second: the bars left of the screen are the frame's colours (a band of 12
    // lines each, the third at line 30: grey in the first frame, dark grey in the second)
    await player.getByRole('button', { name: 'Pause' }).click();
    for (let i = 0; i < 5 && (await shown.textContent()) !== 'Frame 1 of 5'; i++) await player.getByRole('button', { name: 'Next frame' }).click();
    await expect(shown).toHaveText('Frame 1 of 5');
    const bars = player.locator('canvas.ct-bars');
    const pixel = (x: number, y: number) => bars.evaluate((c: HTMLCanvasElement, [x, y]) => [...c.getContext('2d')!.getImageData(x, y, 1, 1).data].slice(0, 3).join(','), [x, y]);
    expect(await pixel(2, 30)).toBe('108,108,108');
    await expect(bars).toHaveAttribute('aria-label', 'Raster bars, frame 1 of 5');
    await player.getByRole('button', { name: 'Next frame' }).click();
    await expect(shown).toHaveText('Frame 2 of 5');
    expect(await pixel(2, 30)).toBe('68,68,68');
    // (as narrow as the Inspector: nothing of it outside)
    const [ib, pb] = [await page.locator('.inspector').boundingBox(), await player.boundingBox()];
    expect(pb!.x + pb!.width).toBeLessThanOrEqual(ib!.x + ib!.width + 1);
    await player.getByRole('button', { name: 'Play' }).click();
    await shot(page, 'color-table-inspector');
  });

  const block = page.locator('.inspector .insp-asm');
  const tick = block.getByRole('checkbox', { name: 'Colours' }), says = block.getByLabel('What Colours does');
  const player = block.getByRole('group', { name: 'The colours played' });
  const rail = page.getByRole('button', { name: 'Inspector', exact: true });
  const scriptSource = () => (JSON.parse(readFileSync(join(dir, 'colours.mimir'), 'utf8')) as { userScripts?: { name: string; source: string }[] }).userScripts?.find(x => x.name === 'colortable')?.source ?? '';
  // (the caret on a block's label, the line under its mark, clicked again until the Inspector has the block: the
  // editor may still be scrolling)
  const onBlock = async (label: string) => {
    const want = disk().split('\n').findIndex(l => l === `${label}:`);
    expect(want).toBeGreaterThan(0);
    await expect(async () => {
      await page.locator('.scr-editor .view-line').filter({ hasText: new RegExp(`^${label}:\\s*$`) }).first().click();
      if ((await rail.getAttribute('aria-expanded')) === 'false') await rail.click();
      await expect(block).toContainText(`marked on line ${want}`, { timeout: 1500 });
    }).toPass({ timeout: 15_000 });
  };

  await test.step('Colours in the Inspector on the block colortable writes: unticked, the script gives frames as a table (as a copy of it from before colours), the block run again with no colours; ticked, colours again', async () => {
    await onBlock('bar');
    await expect(tick).toBeChecked();
    await expect(says).toHaveText('The script colortable gives frames as byte[] colours. Untick it to make it a table in the script again; its blocks run again with it.');
    await tick.click();
    await expect.poll(scriptSource, { timeout: 15_000 }).toContain('// @out frames:  byte[] table size a line');
    await expect.poll(disk).toContain('// @block table\nbar:\n        // frames: byte[] table size a line');
    expect(disk()).not.toContain('colours=14');
    await expect(page.getByRole('group', { name: /^Colours \$/ })).toHaveCount(0);
    // (the user's project of 2026-12-19: the block of a colortable from before, its mark with no colours)
    await onBlock('bar');
    await expect(tick).not.toBeChecked();
    await expect(says).toHaveText('The script colortable gives frames as a table. Tick it to make it byte[] colours in the project\'s script: its blocks run again with it, drawn as colours in the editor and played here.');
    await expect(player).toHaveCount(0);
    await shot(page, 'color-table-colours-off');
    await tick.click();
    await expect.poll(scriptSource, { timeout: 15_000 }).toContain('// @out frames:  byte[] colours size a line');
    await expect.poll(disk).toContain('// @block table colours=14\nbar:\n        // frames: byte[] colours size a line');
    await onBlock('bar');
    await expect(tick).toBeChecked();
    await expect(player).toBeVisible();
    await expect(page.getByRole('group', { name: /^Colours / }).locator('canvas[aria-label="5 frames of 14 colours"]')).toBeVisible();
  });

  await test.step('Colours in the Inspector on a table marked by hand: the word colours put on its mark, its bytes drawn and played; unticked, taken off', async () => {
    await onBlock('hand');
    await expect(block).toContainText('marked on line 5');
    await expect(tick).not.toBeChecked();
    await expect(says).toHaveText('Tick it when the bytes are the C64\'s colours: the mark gets the word colours, and they are drawn as colours in the editor and played here.');
    await tick.click();
    await expect.poll(disk).toContain('// @block table colours\nhand:\n  .byte 6, 14, 3, 1\n// @end\n');
    await expect(tick).toBeChecked();
    await expect(says).toHaveText('Its mark says colours: the bytes are drawn as colours in the editor and played below. Untick it to take the word off.');
    await expect(block.getByLabel('What the colours are')).toHaveText('4 colours, a row each line: as the program has them now.');
    await expect(page.locator('.scr-editor canvas[aria-label="4 colours"]')).toBeVisible();
    await tick.click();
    await expect.poll(disk).toContain('// @block table\nhand:\n');
    await expect(tick).not.toBeChecked();
    await expect(player).toHaveCount(0);
  });
});
