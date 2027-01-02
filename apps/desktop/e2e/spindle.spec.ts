/* Spindle in an Assembler project (spec 10.7): the tab Spindle with the loads, the disk they make and the room that is
 * left, the macros the sources load with, and the disk built, run and debugged. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { stubDialogs, toast } from './helpers';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const VICE = 'C:\\C64\\VICE';
const roms = () => !!process.env.C64_ROMS || (existsSync(VICE) && readdirSync(VICE).some(d => existsSync(join(VICE, d, 'C64'))));

const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:  lda #0', '        sta $d020', 'wait:   jmp wait', ''].join('\n');

async function open(app: ElectronApplication, page: Page, dir: string) {
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
}
const spindleTab = (page: Page) => page.locator('.main-tabs').getByRole('tab', { name: 'Spindle' }).click();
const load = (page: Page, n: number) => page.locator('.spdl-load').nth(n);

test('Spindle put around a program: its macros imported, files made loads, the disk and its room, addresses, order, Ctrl+Z', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'parts');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), MAIN);
  // (not to be packed: a block is 256 bytes)
  let seed = 7;
  const noise = (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16);
  writeFileSync(join(dir, 'level.prg'), Buffer.concat([Buffer.from([0x00, 0x40]), noise(6000)]));
  writeFileSync(join(dir, 'map.bin'), noise(3000));
  await open(app, page, dir);
  await spindleTab(page);
  await expect(page.getByRole('heading', { name: 'Load your program in parts' })).toBeVisible();
  await shot(page, 'spindle-begin');
  await page.getByRole('button', { name: 'Use Spindle with main.asm' }).click();
  await expect(load(page, 0)).toContainText('main.asm');
  await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Cartridge' })).toHaveCount(0);
  await page.keyboard.press('Control+Shift+p');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox').fill('Show ');
  await expect(palette).toContainText('Show Spindle');
  await expect(palette).not.toContainText('Show Cartridge');
  await page.keyboard.press('Escape');
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  const text = (f: string) => readFileSync(join(dir, f), 'utf8');
  await expect.poll(() => existsSync(join(dir, 'spindle.asm')) && text('main.asm')).toContain('#import "spindle.asm"');
  expect(text('spindle.asm')).toContain('SpindleLoad');
  // two files, a load each
  await page.getByRole('button', { name: 'Add loads…' }).click();
  const add = page.getByRole('dialog', { name: 'Add loads' });
  await add.getByRole('checkbox', { name: /level\.prg/ }).check();
  await add.getByRole('checkbox', { name: /map\.bin/ }).check();
  await shot(page, 'spindle-add');
  await add.getByRole('button', { name: 'Add 2 files' }).click();
  await expect(page.locator('.spdl-load')).toHaveCount(3);
  // the program's own address is the file's; plain bytes have none, and get one no load uses
  await expect(load(page, 1)).toContainText('to $576f');
  await expect(page.locator('.spdl-state')).toHaveText(/to put right/);
  await shot(page, 'spindle-no-address');
  await load(page, 2).getByRole('button', { name: 'Find a place' }).click();
  await expect(load(page, 2).getByRole('textbox', { name: 'Address of map.bin' })).toHaveValue('$2000');
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  await expect(load(page, 1).locator('.spdl-size b')).toHaveText(/^2[3-6]$/);
  const free = async () => Number(/(\d+) free/.exec(await page.locator('.spdl-room-say').innerText())![1]);
  expect(await free()).toBeGreaterThan(600);
  await load(page, 1).hover();
  await expect(page.locator('.spdl-spot')).toContainText('Load 2, level: from track');
  await shot(page, 'spindle-disk');
  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await shot(page, 'spindle-tracks');
  // a load over the one before it is not wrong; over the loader it is
  const at = load(page, 2).getByRole('textbox', { name: 'Address of map.bin' });
  await at.fill('$0200'); await at.press('Enter');
  await expect(load(page, 2).locator('.spdl-say.err').first()).toBeVisible();
  await shot(page, 'spindle-wrong');
  await page.locator('.spdl-head h3').click();
  await page.keyboard.press('Control+z');
  await expect(at).toHaveValue('$2000');
  // the names are in the macros' file, in the order of the list
  await load(page, 2).getByRole('button', { name: 'Move map up' }).click();
  await expect(load(page, 1)).toContainText('map.bin');
  await expect.poll(() => text('spindle.asm')).toMatch(/LOAD_MAP\s*=\s*1[\s\S]*LOAD_LEVEL\s*=\s*2/);
  for (const t of ['Memory', 'Directory', 'Settings', 'Macros']) { await page.locator('.spdl-tabs').getByRole('tab', { name: t }).click(); await shot(page, `spindle-${t.toLowerCase()}`); }
  // a macro put in the code
  await page.getByRole('combobox', { name: 'The load for SpindleLoadPart' }).selectOption('LOAD_LEVEL');
  await page.getByRole('button', { name: 'Insert SpindleLoadPart' }).click();
  await expect(page.locator('.scr-editor .view-lines')).toContainText('SpindleLoadPart(LOAD_LEVEL)');
  // (on a line of its own, under the caret's)
  await expect.poll(async () => (await page.locator('.scr-editor .view-line').allInnerTexts()).map(x => x.replace(/\u00a0/g, ' ').trim())).toContain('SpindleLoadPart(LOAD_LEVEL)');
  await shot(page, 'spindle-inserted');
});

test('the example: built with the assembler, its loads timed, run in Mimir\'s C64 from its disk, stopped in the part that is loaded', async ({ workDir: work, app, page }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const dir = join(work, 'example');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), MAIN);
  await open(app, page, dir);
  await spindleTab(page);
  await page.getByRole('button', { name: 'Start with a working example' }).click();
  await expect(page.locator('.spdl-load')).toHaveCount(2);
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  await page.getByRole('button', { name: 'Time the loads' }).click();
  await expect(page.locator('.spdl-time')).toHaveCount(2, { timeout: 60_000 });
  await shot(page, 'spindle-example');
  await page.getByRole('button', { name: 'Build disk' }).click();
  await expect(toast(page, 'Made out/spindle-demo-spindle.d64')).toBeVisible({ timeout: 60_000 });
  expect(readFileSync(join(dir, 'out', 'spindle-demo-spindle.d64')).length).toBe(174848);
  await page.getByRole('button', { name: 'Run in Mimir' }).click();
  await expect(page.getByRole('region', { name: 'C64 screen' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.scr-editor .view-lines')).toContainText('Spindle, an example');
  const picture = page.getByRole('region', { name: 'C64 screen' });
  // a breakpoint in the second part: it stops when the loader has brought it, and not before
  await page.getByRole('treeitem', { name: /spindle-part\.asm/ }).or(page.locator('.asm-files').getByText('spindle-part.asm')).first().click();
  const row = page.locator('.scr-editor .view-line', { hasText: 'SpindleWaitSpace' }).first();
  await expect(page.locator('.scr-editor .view-lines')).toContainText('The second load');
  // (the editor may draw its lines anew just then: until it stands)
  let line: Awaited<ReturnType<typeof row.boundingBox>> = null;
  await expect.poll(async () => (line = await row.boundingBox()) != null).toBe(true);
  const glyph = (await page.locator('.scr-editor .glyph-margin').first().boundingBox())!;
  await page.mouse.click(glyph.x + glyph.width / 2, line!.y + line!.height / 2);
  const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  await page.waitForTimeout(4000);
  await expect(status).toContainText('Running');
  await shot(page, 'spindle-runs');
  await picture.locator('canvas').first().click();
  await page.keyboard.down('Space'); await page.waitForTimeout(300); await page.keyboard.up('Space');
  await expect(status).toContainText('spindle-part.asm', { timeout: 30_000 });
  await shot(page, 'spindle-stopped');
});

test('parts that share memory are each stopped in, an address typed as F5 is pressed counts, a load is moved two steps', async ({ workDir: work, app, page }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const dir = join(work, 'shared');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), MAIN);
  writeFileSync(join(dir, 'one.asm'), '* = $3000\nstart:  inc $0400\n        rts\n');
  writeFileSync(join(dir, 'two.asm'), '* = $3000\nstart:  lda #7\n        sta $0401\nstay:   jmp stay\n');
  writeFileSync(join(dir, 'map.bin'), Buffer.alloc(500, 7));
  await open(app, page, dir);
  await spindleTab(page);
  await page.getByRole('button', { name: 'Use Spindle with main.asm' }).click();
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  await page.getByRole('button', { name: 'Add loads…' }).click();
  const add = page.getByRole('dialog', { name: 'Add loads' });
  for (const f of [/map\.bin/, /one\.asm/, /two\.asm/]) await add.getByRole('checkbox', { name: f }).check();
  await add.getByRole('button', { name: 'Add 3 files' }).click();
  await expect(page.locator('.spdl-load')).toHaveCount(4);
  // two presses at one place: the same load twice, to the end
  const down = (await load(page, 1).getByRole('button', { name: 'Move map down' }).boundingBox())!;
  await page.mouse.click(down.x + 5, down.y + 5);
  await expect(load(page, 2)).toContainText('map.bin');
  await page.mouse.click(down.x + 5, down.y + 5);
  await expect(load(page, 3)).toContainText('map.bin');
  const at = load(page, 3).getByRole('textbox', { name: 'Address of map.bin' });
  await at.fill('$5000'); await at.press('Enter');
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  await expect.poll(() => readFileSync(join(dir, 'spindle.asm'), 'utf8')).toMatch(/AT_MAP\s*=\s*\$5000/);
  // what an address cannot be is said
  await at.fill('nowhere'); await at.press('Enter');
  await expect(toast(page, 'Address of map.bin: an address, $0200 to $ffff')).toBeVisible();
  await at.press('Escape');
  await expect(at).toHaveValue('$5000');
  writeFileSync(join(dir, 'main.asm'), ['#import "spindle.asm"', 'BasicUpstart2(start)', '* = $0810', 'start:  SpindleLoad()', '        jsr AT_ONE', '        SpindleLoad()', '        lda #>AT_MAP', '        jmp AT_TWO', ''].join('\n'));
  await page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
  await expect(page.locator('.scr-editor .view-lines')).toContainText('jsr AT_ONE', { timeout: 15_000 });
  await expect(page.locator('.scr-check')).toContainText('Ready');
  // a breakpoint in each part, at the same place in memory
  for (const [f, line] of [['one.asm', 'inc $0400'], ['two.asm', 'lda #7']]) {
    await page.getByRole('treeitem', { name: new RegExp(f.replace('.', '\\.')) }).first().click();
    const row = page.locator('.scr-editor .view-line', { hasText: line.replace(' ', '\u00a0') }).or(page.locator('.scr-editor .view-line', { hasText: line })).first();
    await expect(row).toBeVisible();
    // (the editor may draw its lines anew just then: until it stands)
    let box: Awaited<ReturnType<typeof row.boundingBox>> = null;
    await expect.poll(async () => (box = await row.boundingBox()) != null).toBe(true);
    const glyph = (await page.locator('.scr-editor .glyph-margin').first().boundingBox())!;
    await page.mouse.click(glyph.x + glyph.width / 2, box!.y + box!.height / 2);
  }
  await spindleTab(page);
  // the address is typed, and F5 pressed in the field
  await at.fill('$6100'); await at.press('F5');
  const status = page.getByRole('complementary', { name: 'Debugger' }).getByRole('status');
  await expect(status).toContainText('one.asm', { timeout: 60_000 });
  expect(readFileSync(join(dir, 'spindle.asm'), 'utf8')).toMatch(/AT_MAP\s*=\s*\$6100/);
  expect(readFileSync(join(dir, 'out', 'main.prg')).includes(Buffer.from([0xa9, 0x61, 0x4c, 0x00, 0x30]))).toBe(true);
  await shot(page, 'spindle-one');
  await page.keyboard.press('F5');
  await expect(status).toContainText('two.asm', { timeout: 60_000 });
  await shot(page, 'spindle-two');
  // Run to, with the breakpoints off: the part that has the line, not the one loaded to the same place before it
  await page.getByRole('tab', { name: /^Breakpoints/ }).click();
  const breaks = page.getByRole('region', { name: 'Breakpoints' });
  await breaks.getByRole('button', { name: 'All off' }).click();
  await page.getByRole('button', { name: /^Stop/ }).first().click();
  await expect(page.getByRole('complementary', { name: 'Debugger' })).toBeHidden();
  await breaks.locator('.break-row', { hasText: 'two.asm' }).getByRole('button', { name: /^Run to/ }).click();
  await expect(status).toContainText('two.asm', { timeout: 60_000 });
});

test('two sides, a spin script out and in, files dropped, 40 tracks, and Spindle taken out of the project', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'sides');
  mkdirSync(dir);
  writeFileSync(join(dir, 'main.asm'), MAIN);
  writeFileSync(join(dir, 'b.prg'), Buffer.from([0x00, 0x50, 1, 2, 3, 4]));
  writeFileSync(join(dir, 'list.txt'), 'b.prg\n\nmap.bin 6000\n');
  writeFileSync(join(dir, 'map.bin'), Buffer.alloc(500, 7));
  await open(app, page, dir);
  await spindleTab(page);
  await page.getByRole('button', { name: 'Use Spindle with main.asm' }).click();
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  // a file from Windows dropped on the list is copied into the folder, a load of its own
  await page.locator('.spdl-left').evaluate(el => {
    const d = new DataTransfer(); d.items.add(new File([Uint8Array.of(0, 0x60, 9, 9, 9)], 'dropped.prg'));
    for (const t of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d }));
  });
  await expect(load(page, 1)).toContainText('to $6002');
  expect([...readFileSync(join(dir, 'dropped.prg'))]).toEqual([0, 0x60, 9, 9, 9]);
  // the other side, its loads from a script
  await page.getByRole('button', { name: 'Add a side' }).click();
  await expect(page.locator('.spdl-side')).toHaveCount(2);
  await expect(page.locator('.spdl-load')).toHaveCount(0);
  await page.locator('.spdl-tabs').getByRole('tab', { name: 'Settings' }).click();
  await stubDialogs(app, { open: [join(dir, 'list.txt')] });
  await page.getByRole('button', { name: 'Loads from a spin script…' }).click();
  await expect(page.locator('.spdl-load')).toHaveCount(2);
  await expect(load(page, 1)).toContainText('to $61f3');
  await expect(page.locator('.spdl-state')).toHaveText('The disk is ready to build');
  await page.getByRole('button', { name: 'This side as a spin script…' }).click();
  await expect(page.getByRole('dialog', { name: 'Spindle\'s own script' }).locator('textarea').first()).toHaveValue(/b\.prg[\s\S]*\n\n[\s\S]*map\.bin/);
  await shot(page, 'spindle-script');
  await page.keyboard.press('Escape');
  // what cannot be a load is said, and not copied; the directory of a disk, which is larger than a C64
  writeFileSync(join(work, 'part2.s'), 'rts');
  await stubDialogs(app, { open: [join(work, 'part2.s')] });
  await page.getByRole('button', { name: 'Add loads…' }).click();
  await page.getByRole('dialog', { name: 'Add loads' }).getByRole('button', { name: 'From another folder…' }).click();
  await expect(toast(page, 'Not added: part2.s: a source has to be a .asm file to be built by itself')).toBeVisible();
  expect(existsSync(join(dir, 'part2.s'))).toBe(false);
  await page.keyboard.press('Escape');
  await stubDialogs(app, { open: [join(repoDir, 'fixtures', 'd64', 'mimir-demo.d64')] });
  await page.locator('.spdl-tabs').getByRole('tab', { name: 'Directory' }).click();
  await page.getByRole('combobox', { name: 'A file with the directory\'s lines' }).selectOption('…');
  await expect(page.locator('.spdl-dir-screen').getByRole('listitem', { name: /RASTER DEMO/i })).toBeVisible();
  await page.locator('.spdl-tabs').getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: /40 tracks/ }).check();
  await expect(page.locator('.spdl-room-say')).toContainText('of 749 blocks');
  await shot(page, 'spindle-side2');
  await page.getByRole('button', { name: 'Build disk' }).click();
  await expect(toast(page, 'Made out/main-spindle-side1.d64 and out/main-spindle-side2.d64')).toBeVisible({ timeout: 60_000 });
  expect(readFileSync(join(dir, 'out', 'main-spindle-side2.d64')).length).toBe(196608);
  // the project's file has it, and Ctrl+Z brings it back
  await expect.poll(() => JSON.parse(readFileSync(join(dir, 'sides.mimir'), 'utf8')).asm.spindle?.sides.length).toBe(2);
  await page.getByRole('button', { name: 'Take Spindle out of the project' }).click();
  await expect(page.getByRole('heading', { name: 'Load your program in parts' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.spdl-side')).toHaveCount(2);
});
