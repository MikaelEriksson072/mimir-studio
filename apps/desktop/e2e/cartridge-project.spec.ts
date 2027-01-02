/* A cartridge as an Assembler project's type (spec 10.7, Cartridge): chosen in New project, with the sources it starts
 * from; the tab Cartridge with what is in it; and the .crt built, run and debugged. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fromAsmRunMenu, newProject, stubDialogs, toast } from './helpers';
import { fakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

test.use({ start: 'none' });

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const VICE = 'C:\\C64\\VICE';
const roms = () => !!process.env.C64_ROMS || (existsSync(VICE) && readdirSync(VICE).some(d => existsSync(join(VICE, d, 'C64'))));
const state = (page: Page) => page.locator('.spdl-state');
const cartTab = (page: Page) => page.locator('.main-tabs').getByRole('tab', { name: 'Cartridge' }).click();
const asmTab = (page: Page) => page.locator('.main-tabs').getByRole('tab', { name: 'Assembler' }).click();
async function paletteTabs(page: Page, has: string[], lacks: string[]) {
  await page.keyboard.press('Control+Shift+p');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox').fill('Show ');
  for (const t of has) await expect(palette).toContainText(t);
  for (const t of lacks) await expect(palette).not.toContainText(t);
  await page.keyboard.press('Escape');
}

/** one of the cards chosen (the card is the radio button's label) */
async function choose(at: Locator, name: string) {
  const radio = at.getByRole('radio', { name, exact: true });
  await at.locator('.apt-card').filter({ has: at.page().getByRole('radio', { name, exact: true }) }).click();
  await expect(radio).toBeChecked();
}
/** New project, Assembler, a cartridge: of a kind, running where */
async function create(app: ElectronApplication, page: Page, parent: string, name: string, kind: string, home: 'In the cartridge' | 'In RAM', lang?: '64tass') {
  const form = await newProject(page, 'Assembler');
  await form.getByRole('textbox', { name: 'Name' }).fill(name);
  await stubDialogs(app, { open: [parent] });
  await form.getByRole('button', { name: 'Change…' }).click();
  if (lang) await form.getByRole('combobox', { name: 'Assembler' }).selectOption(lang);
  for (const name of ['Type of project: Cartridge', `Cartridge: ${kind}`, `The program runs: ${home}`]) await choose(form, name);
  return form;
}

test('New project asks what an Assembler project is built as, and a cartridge starts with sources for the one chosen', async ({ workDir: work, app, page }) => {
  const plain = await newProject(page, 'Assembler');
  await expect(plain.getByRole('radio', { name: 'Type of project: Program' })).toBeChecked();
  await expect(plain.getByRole('radio', { name: /^Cartridge: / })).toHaveCount(0);
  await plain.getByRole('textbox', { name: 'Name' }).fill('Space Cart');
  await shot(page, 'cart-new-program');
  await plain.getByRole('button', { name: 'Cancel' }).click();
  const form = await create(app, page, work, 'Space Cart', 'Magic Desk', 'In the cartridge');
  await expect(form.getByRole('radio', { name: /^Cartridge: / })).toHaveCount(6);
  await expect(form.locator('.np-where')).toContainText('main.asm, part2.asm and cart.asm');
  await shot(page, 'cart-new');
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  const dir = join(work, 'Space Cart');
  expect(readdirSync(dir).filter(f => !f.startsWith('.')).sort()).toEqual(['Space Cart.mimir', 'cart.asm', 'main.asm', 'part2.asm']);
  await shot(page, 'cart-assembler');
  await cartTab(page);
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await shot(page, 'cart-tab');
  for (const t of ['Names', 'Runtime', 'Macros']) { await page.locator('.spdl-tabs').getByRole('tab', { name: t }).click(); await shot(page, `cart-${t.toLowerCase()}`); }
  await expect(page.locator('.main-tabs').getByRole('tab', { name: 'Spindle' })).toHaveCount(0);
  await paletteTabs(page, ['Show Cartridge'], ['Show Spindle']);
});

/** a file shown in the editor, and a breakpoint set on the line with a text */
async function breakAt(page: Page, file: string, text: string) {
  await page.getByRole('treeitem', { name: new RegExp(file.replace('.', '\\.')) }).first().click();
  const row = page.locator('.scr-editor .view-line').filter({ hasText: text }).first();
  await expect(row).toBeVisible();
  // (the editor may draw its lines anew just then: until it stands)
  let line: Awaited<ReturnType<Locator['boundingBox']>> = null;
  await expect.poll(async () => (line = await row.boundingBox()) != null).toBe(true);
  const glyph = (await page.locator('.scr-editor .glyph-margin').first().boundingBox())!;
  await page.mouse.click(glyph.x + glyph.width / 2, line!.y + line!.height / 2);
}
const debugger_ = (page: Page) => page.getByRole('complementary', { name: 'Debugger' });
const crtOf = (dir: string) => { const b = readFileSync(join(dir, 'out', 'cartridge.crt')); return { name: b.toString('latin1', 0x20, 0x40).replace(/\0.*$/s, ''), hw: b.readUInt16BE(0x16), chips: (b.length - 0x40) / (b.readUInt32BE(0x44)) }; };

test('a Magic Desk cartridge: built with Kick Assembler, run in Mimir\'s C64, stopped in the second bank, and given to VICE', async ({ workDir: work, app, page }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const dir = join(work, 'Night Shift');
  await (await create(app, page, work, 'Night Shift', 'Magic Desk', 'In the cartridge')).getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await cartTab(page);
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await page.getByRole('button', { name: 'Build cartridge' }).click();
  await expect(toast(page, 'Made out/cartridge.crt: 32 KB')).toBeVisible({ timeout: 60_000 });
  expect(crtOf(dir)).toEqual({ name: 'NIGHT SHIFT', hw: 19, chips: 4 });
  // (the first run stands at no breakpoint: the C64 goes on with both lines on its screen)
  await page.getByRole('button', { name: 'Run in Mimir' }).click();
  const screen = page.getByRole('region', { name: 'C64 screen' }), status = debugger_(page).getByRole('status');
  await expect(screen).toBeVisible({ timeout: 60_000 });
  await expect(status).toContainText('Running');
  await page.waitForTimeout(2500);
  await shot(page, 'cart-runs');
  await page.getByRole('button', { name: /^Stop/ }).first().click();
  await expect(debugger_(page)).toBeHidden();
  // the same address in both banks: it stops in the one that is in
  await breakAt(page, 'part2.asm', 'ldx');
  await cartTab(page);
  await page.keyboard.press('F5');
  await expect(status).toContainText('part2.asm', { timeout: 60_000 });
  // (nothing of it has run yet: the marks of where the time went are the first bank's, whose code is at the same
  // addresses; and the call is known to be from there, though that bank is out now)
  await expect(page.locator('.scr-editor .view-line').filter({ hasText: 'ldx' }).first()).toBeVisible();
  await expect(page.locator('.scr-editor .asm-heat')).toHaveCount(0);
  await expect(debugger_(page)).toContainText(/return to .*main\.asm/);
  await shot(page, 'cart-bank1');
  await page.keyboard.press('Shift+F6');
  await expect(status).toContainText('main.asm', { timeout: 30_000 });
  await expect(page.locator('.scr-editor .asm-heat').first()).toBeVisible();
  await shot(page, 'cart-back');
  await page.getByRole('button', { name: /^Stop/ }).first().click();
  // VICE itself is not started: a Windows program that ends at once stands in for it (the real one starts such cartridges
  // in packages/core/test/cart-project.integration.test.ts)
  const standIn = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe');
  if (!existsSync(standIn)) return;
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ vicePath: v }), standIn);
  await cartTab(page);
  await page.getByRole('button', { name: 'VICE', exact: true }).click();
  await expect(toast(page, /^VICE started cartridge\.crt as a cartridge/)).toBeVisible({ timeout: 60_000 });
  // and for the debugger outside Mimir: it gets the cartridge with the labels, and no lines of the sources
  await page.evaluate(v => (window as unknown as { kr: { setSettings(p: object): Promise<unknown> } }).kr.setSettings({ debugger: 'retro', retroDebuggerPath: v }), standIn);
  await page.keyboard.press('Shift+F5');
  await expect(toast(page, /^Retro Debugger started cartridge\.crt, with the labels/)).toBeVisible({ timeout: 60_000 });
});

test('an Ocean cartridge on a C64 Ultimate: the .crt is sent and started; what makes another file of the program says that it is not for one', async ({ workDir: work, app, page }) => {
  const fake = await fakeUltimate();
  try {
    const dir = join(work, 'Reef');
    await (await create(app, page, work, 'Reef', 'Ocean', 'In the cartridge')).getByRole('button', { name: 'Create project' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await page.locator('.titlebar').getByRole('button', { name: 'C64 Ultimate' }).click();
    const win = page.getByRole('dialog', { name: 'C64 Ultimate', exact: true });
    await win.getByRole('textbox', { name: 'Address of the C64 Ultimate' }).fill(fake.address);
    await win.getByRole('button', { name: 'Connect' }).click();
    await expect(win.getByRole('status', { name: 'C64 Ultimate status' })).toContainText('Connected');
    await page.keyboard.press('Escape');
    await expect(win).toBeHidden();
    await page.keyboard.press('Alt+F5');
    await expect(toast(page, /runs cartridge\.crt/)).toBeVisible({ timeout: 60_000 });
    expect(fake.ran?.how).toBe('run_crt');
    expect(Buffer.from(fake.ran!.file).equals(readFileSync(join(dir, 'out', 'cartridge.crt')))).toBe(true);
    expect(crtOf(dir)).toMatchObject({ name: 'REEF', hw: 5 });
    // (a release of it would be made of the program alone, which is in the first bank and starts nowhere by itself)
    await fromAsmRunMenu(page, /^Release/);
    await expect(toast(page, /^No release is made/)).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
  } finally { await fake.close(); }
});

test('an EasyFlash cartridge that starts a program in RAM, in 64tass: the file it loads is stopped in', async ({ workDir: work, app, page }) => {
  test.skip(!roms(), 'needs VICE\'s ROMs');
  const dir = join(work, 'easy');
  await (await create(app, page, work, 'easy', 'EasyFlash', 'In RAM', '64tass')).getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await cartTab(page);
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await expect(page.getByRole('listitem', { name: 'Resource part2' })).toContainText('RAM $4000');
  await shot(page, 'cart-easyflash');
  await asmTab(page);
  await breakAt(page, 'part2.asm', 'ldx');
  await page.keyboard.press('F5');
  const status = debugger_(page).getByRole('status');
  await expect(status).toContainText('part2.asm', { timeout: 60_000 });
  expect(crtOf(dir)).toEqual({ name: 'EASY', hw: 32, chips: 2 }); // (an empty half of a bank is not in the file)
  await shot(page, 'cart-loaded');
});

test('what is in a cartridge: files added as resources and placements, where they go, what is wrong, their names, Ctrl+Z', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'parts');
  await (await create(app, page, work, 'parts', 'Magic Desk', 'In the cartridge')).getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  let seed = 7;
  const noise = (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16);
  writeFileSync(join(dir, 'level.prg'), Buffer.concat([Buffer.from([0x00, 0x50]), noise(9000)]));
  writeFileSync(join(dir, 'map.bin'), Buffer.alloc(3000, 7));
  writeFileSync(join(dir, 'font.64c'), Buffer.concat([Buffer.from([0x00, 0x38]), noise(2048)]));
  const text = () => readFileSync(join(dir, 'cart.asm'), 'utf8');
  await cartTab(page);
  await page.getByRole('button', { name: 'Add resources…' }).click();
  const add = page.getByRole('dialog', { name: 'Add resources' });
  await add.getByRole('checkbox', { name: /level\.prg/ }).check({ timeout: 15_000 });
  await add.getByRole('checkbox', { name: /map\.bin/ }).check();
  await shot(page, 'cart-add');
  await add.getByRole('button', { name: 'Add 2 files' }).click();
  const res = (n: string) => page.getByRole('listitem', { name: `Resource ${n}` }), place = (n: string) => page.getByRole('listitem', { name: `Placement ${n}` });
  // the program's own address is the file's; plain bytes get one that nothing uses, and are packed small
  await expect(res('level')).toContainText('RAM $5000–$7327');
  await expect(res('map').getByRole('textbox', { name: 'Where in RAM map is put' })).toHaveValue('$2000');
  await expect(res('map')).toContainText('packed');
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await expect(page.locator('.crtp-title')).toContainText('Magic Desk, 32 KB');
  // a charset used where it lies, in a bank that has room: not at the address it was made for, and not seen by the VIC
  await page.getByRole('button', { name: 'Add placements…' }).click();
  const more = page.getByRole('dialog', { name: 'Add placements' });
  await expect(more.getByText('larger than a bank: it can be a resource')).toBeVisible();
  await more.getByRole('checkbox', { name: /font\.64c/ }).check();
  await more.getByRole('button', { name: 'Add 1 file' }).click();
  await expect(place('font')).toContainText(/bank 0, \$9[0-9a-f]{3}–/);
  await expect(place('font').locator('.spdl-say')).toContainText('the VIC does not: it sees no cartridge');
  await place('font').getByRole('combobox', { name: 'Align font' }).selectOption('2048');
  await expect(place('font')).toContainText(/bank \d, \$(8000|8800|9000|9800)–/);
  await expect(place('font').getByRole('combobox', { name: 'Role of font' })).toHaveValue('asset');
  await shot(page, 'cart-parts');
  // where it is not to be is said, and taken back
  await place('font').getByRole('textbox', { name: 'Offset of font' }).fill('$0000');
  await place('font').getByRole('textbox', { name: 'Offset of font' }).press('Enter');
  await place('font').getByRole('textbox', { name: 'Bank of font' }).fill('0');
  await place('font').getByRole('textbox', { name: 'Bank of font' }).press('Enter');
  await expect(state(page)).toHaveText(/to put right$/);
  await expect(place('font').locator('.spdl-say.err')).toBeVisible();
  await shot(page, 'cart-wrong');
  await page.locator('.crtp-head h3').first().click();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  // their names are in the file, for the sources: where a macro's call is put
  await expect.poll(text).toMatch(/LEVEL_ID = 0[\s\S]*MAP_ID = 1/);
  await page.locator('.spdl-tabs').getByRole('tab', { name: 'Macros' }).click();
  await page.getByRole('combobox', { name: 'What CartLoad is for' }).selectOption('LEVEL_ID');
  await page.getByRole('button', { name: 'Insert CartLoad', exact: true }).click();
  await expect(page.locator('.scr-editor .view-lines')).toContainText('CartLoad(LEVEL_ID)');
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await shot(page, 'cart-inserted');
});

test('a program that is there already made a cartridge, kept when the project is opened again, and a program again', async ({ workDir: work, app, page }) => {
  const dir = join(work, 'old');
  mkdirSync(dir);
  const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:  lda #0', '        sta $d020', 'wait:   jmp wait', ''].join('\n');
  writeFileSync(join(dir, 'main.asm'), MAIN);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await paletteTabs(page, ['Show Spindle', 'Show Cartridge'], []);
  await cartTab(page);
  await expect(page.getByRole('heading', { name: 'Build your program as a cartridge' })).toBeVisible();
  await choose(page.locator('.spdl-begin'), 'Cartridge: Standard 8K');
  await shot(page, 'cart-begin');
  await page.getByRole('button', { name: 'Make main.asm a cartridge' }).click();
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await paletteTabs(page, ['Show Cartridge'], ['Show Spindle']);
  await expect(page.getByRole('listitem', { name: 'Placement main' })).toContainText('The program is packed');
  await shot(page, 'cart-made');
  expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toBe(MAIN);
  await page.getByRole('button', { name: 'Build cartridge' }).click();
  await expect(toast(page, 'Made out/cartridge.crt: 8 KB')).toBeVisible({ timeout: 60_000 });
  expect(crtOf(dir)).toEqual({ name: 'OLD', hw: 0, chips: 1 });
  // (the project file has it: opened again it is the same cartridge)
  const kept = () => JSON.parse(readFileSync(join(dir, 'old.mimir'), 'utf8')).asm.cart?.profile;
  await expect.poll(kept).toBe('standard8');
  await page.getByRole('button', { name: 'Project old' }).click();
  await page.getByRole('menuitem', { name: /^Close the project/ }).click();
  await page.getByRole('button', { name: 'Continue with the project old' }).click();
  await expect(page.locator('.scr-check')).toContainText('Ready');
  await cartTab(page);
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  // a program again, and Ctrl+Z back, and back to where it was a program
  const begin = page.getByRole('heading', { name: 'Build your program as a cartridge' });
  await page.getByRole('button', { name: 'Make it a program again' }).click();
  await expect(begin).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(state(page)).toHaveText('The cartridge is ready to build');
  await page.getByRole('button', { name: 'Make it a program again' }).click();
  await expect(begin).toBeVisible();
  await choose(page.locator('.spdl-begin'), 'Cartridge: Ocean');
  await page.getByRole('button', { name: 'Make main.asm a cartridge' }).click();
  await expect(page.locator('.spdl-bar-top')).toContainText('Ocean, 32 KB');
  await page.keyboard.press('Control+z');
  await expect(begin).toBeVisible();
  await expect.poll(kept).toBeUndefined();
  expect(readFileSync(join(dir, 'main.asm'), 'utf8')).toBe(MAIN);
  await paletteTabs(page, ['Show Spindle', 'Show Cartridge'], []);
});
