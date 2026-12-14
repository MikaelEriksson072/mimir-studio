/* A C64 Ultimate on the network (spec 13.2i), against a made device (packages/core/test/helpers/fake-ultimate.ts: a
 * web server on this computer that answers the device's REST API as its documentation says, with a C64's memory, two
 * drives and a log of what was asked). The C64 Ultimate window (the title bar's button): the address kept, what the
 * device is, the machine's buttons, a disk put in its drive, its memory compared, written, read and opened as a
 * program, a text typed; Build & Run on it (Alt+F5 and the menu on Build & Run's arrow); Settings' page with Test;
 * and the Assembler's Run on it. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { dialogOptions, fromAsmRunMenu, fromBuildMenu, fromFileMenu, fromSubmenu, goTo, listing, stubDialogs, toast, waitForListing } from './helpers';
import { fakeUltimate, type FakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** 10 SYS2061, then inc $d020 / jmp $080d */
const SPIN = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08];

const titleButton = (page: Page) => page.locator('.titlebar').getByRole('button', { name: 'C64 Ultimate' });
const win = (page: Page) => page.getByRole('dialog', { name: 'C64 Ultimate', exact: true });
const status = (page: Page) => win(page).getByRole('status', { name: 'C64 Ultimate status' });

/** the window opened and the made device's address given: it says what answers there */
async function connect(page: Page, fake: FakeUltimate): Promise<void> {
  await titleButton(page).click();
  await expect(status(page)).toContainText('No address is set');
  await win(page).getByRole('textbox', { name: 'Address of the C64 Ultimate' }).fill(`http://${fake.address}/`);
  await win(page).getByRole('button', { name: 'Connect' }).click();
  await expect(status(page)).toHaveText(`Connected: Ultimate 64 Elite "fake-u64", firmware 3.14d, core 1.49 at ${fake.address}`);
}

test('the C64 Ultimate window: the address kept, the machine\'s buttons, a disk in its drive, its memory compared, written, read and opened, a text typed; Build & Run on it; Settings tries an address', async ({ app, page, workDir }) => {
  const fake = await fakeUltimate();
  try {
    const file = join(workDir, 'spin.prg');
    writeFileSync(file, Uint8Array.from(SPIN));
    await waitForListing(page);
    await stubDialogs(app, { open: [file] });
    await page.keyboard.press('Control+o');
    await expect(toast(page, 'Loaded spin.prg at $0801')).toBeVisible();
    await waitForListing(page);
    const to = `the Ultimate 64 Elite "fake-u64" at ${fake.address}`;

    await test.step('with no address: the button says so, its window asks for one and its buttons are off', async () => {
      await expect(titleButton(page)).toHaveAttribute('title', /none is set yet/);
      // the button has its name beside the icon, and the window is in the Build menu too
      await expect(titleButton(page)).toHaveText('Ultimate');
      await fromBuildMenu(page, /^C64 Ultimate…: its window/);
      await expect(win(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(win(page)).toBeHidden();
      await titleButton(page).click();
      await expect(status(page)).toContainText('No address is set');
      await expect(win(page).getByRole('region', { name: 'Machine' }).getByRole('button', { name: 'Reset', exact: true })).toBeDisabled();
      await expect(win(page).getByRole('button', { name: 'Build & Run on it' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(win(page)).toBeHidden();
      // Build & Run on it opens the window to ask for the address
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, /^No C64 Ultimate is set yet/)).toBeVisible();
      await expect(win(page)).toBeVisible();
      await page.keyboard.press('Escape');
      expect(fake.calls.length).toBe(0);
    });

    await test.step('the address given: the device says what it is, and the title bar\'s button is lit', async () => {
      await connect(page, fake);
      expect(fake.routes().slice(0, 3)).toEqual(['GET version', 'GET info', 'GET drives']);
      await expect(win(page).getByRole('region', { name: 'Drives' })).toContainText('Drive A (device 8, 1541): no disk');
      await expect(win(page).getByRole('region', { name: 'Drives' })).toContainText('Drive B (device 9, 1581, off): no disk');
      await expect(titleButton(page)).toHaveClass(/ult-on/);
      await expect(win(page).getByRole('button', { name: 'Refresh' })).toBeVisible();
      await shot(page, 'ultimate-1-window');
    });

    await test.step('the machine\'s buttons', async () => {
      await win(page).getByRole('region', { name: 'Machine' }).getByRole('button', { name: 'Reset', exact: true }).click();
      await expect(toast(page, `The C64 is reset (${to})`)).toBeVisible();
      await win(page).getByRole('button', { name: 'Pause' }).click();
      await expect(toast(page, /^The C64 is paused/)).toBeVisible();
      expect(fake.paused).toBe(true);
      await win(page).getByRole('button', { name: 'Resume' }).click();
      await expect(toast(page, /^The C64 runs on/)).toBeVisible();
      await win(page).getByRole('button', { name: 'Menu button' }).click();
      await expect(toast(page, /^The menu button is pressed/)).toBeVisible();
      expect(fake.resets).toBe(1);
      expect(fake.paused).toBe(false);
      expect(fake.menu).toBe(true);
      // a device that is the whole C64 can be switched off: the button is there (not pressed here)
      await expect(win(page).getByRole('button', { name: 'Power off' })).toBeVisible();
    });

    await test.step('the drives: switched on, and the memory written and typed into', async () => {
      const drives = win(page).getByRole('region', { name: 'Drives' });
      await drives.getByRole('button', { name: 'Switch on' }).click();
      await expect(toast(page, 'Drive B of the C64 Ultimate: switched on')).toBeVisible();
      await expect(drives).toContainText('Drive B (device 9, 1581): no disk');
      expect(fake.drives.b.enabled).toBe(true);

      await win(page).getByRole('textbox', { name: 'Write at' }).fill('$d020');
      await win(page).getByRole('textbox', { name: 'Bytes to write' }).fill('05 0e');
      await win(page).getByRole('button', { name: 'Write', exact: true }).click();
      await expect(toast(page, /^2 bytes written at \$d020-\$d021 of the C64 Ultimate's memory/)).toBeVisible();
      expect([...fake.mem.subarray(0xd020, 0xd022)]).toEqual([5, 0x0e]);
      await win(page).getByRole('textbox', { name: 'Bytes to write' }).fill('5');
      await win(page).getByRole('button', { name: 'Write', exact: true }).click();
      await expect(toast(page, /^Give the bytes in hex/)).toBeVisible();

      await win(page).getByRole('textbox', { name: 'Text to type on the C64' }).fill('load"$",8');
      await win(page).getByRole('button', { name: 'Type it' }).click();
      await expect(toast(page, /^load"\$",8 and RETURN typed on the C64 Ultimate \(10 keys/)).toBeVisible();
      expect(String.fromCharCode(...fake.typed)).toBe('LOAD"$",8\r');
    });

    await test.step('the memory compared with the program: the same, then a byte the running program changed', async () => {
      fake.mem.set(SPIN.slice(2), 0x0801);
      await win(page).getByRole('button', { name: 'Compare with the program' }).click();
      const list = win(page).getByRole('list', { name: 'Compared with the program' });
      await expect(list).toContainText(/: the same, 18 B$/);
      await expect(toast(page, /^The C64 Ultimate's memory has the program's file byte for byte$/)).toBeVisible();
      fake.mem[0x080e] = 0x21;
      const before = fake.calls.length;
      await win(page).getByRole('button', { name: 'Compare with the program' }).click();
      await expect(list).toContainText('1 of 18 bytes differ, the first at $080e');
      // (the CPU was held for the read, and let go)
      expect(fake.routes().slice(before)).toEqual(['PUT machine:pause', 'GET machine:readmem', 'PUT machine:resume']);
      await shot(page, 'ultimate-2-compare');
      await list.getByRole('button', { name: 'Show $080e' }).click();
      await expect(win(page)).toBeHidden();
      await expect(listing(page).locator('.row.cur .adr')).toHaveText('080d');
    });

    await test.step('Build & Run on it: built and verified, the C64 reset, the program put in its memory and started with RUN', async () => {
      fake.mem.fill(0, 0x0801, 0x0820);
      const more = page.locator('.titlebar').getByRole('button', { name: 'Build, verify and export' });
      await more.click();
      await expect(page.getByRole('menu').getByRole('menuitem', { name: new RegExp(`^C64 Ultimate at http://${fake.address.replace(/\./g, '\\.')}/: build with .+ and run on it`) })).toBeVisible();
      await more.click();
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, new RegExp(`^The Ultimate 64 Elite "fake-u64" at ${fake.address.replace(/\./g, '\\.')} runs it: spin started with RUN$`))).toBeVisible({ timeout: 120_000 });
      expect(fake.ran?.how).toBe('run_prg');
      expect([...fake.ran!.file]).toEqual(SPIN);
      expect([...fake.mem.subarray(0x0801, 0x0801 + SPIN.length - 2)]).toEqual(SPIN.slice(2));
      await page.getByRole('tab', { name: 'Build output' }).click();
      await expect(page.locator('.build-log')).toContainText(`> ${to} runs it: spin started with RUN`);
      await expect(page.locator('.build-log')).toContainText('the C64 is reset, the program put in memory at $0801 and started with RUN');
      // from the menu too
      const ran = fake.calls.length;
      await fromBuildMenu(page, /^C64 Ultimate at /);
      await expect.poll(() => fake.routes().slice(ran)).toEqual(['POST runners:run_prg']);
    });

    await test.step('a program start set: put in memory and started with sys typed at READY', async () => {
      // (the start at the loop itself, $080d, set from the listing's menu)
      await goTo(page, '080d');
      await listing(page).locator('.row.k-ins', { has: page.locator('.adr', { hasText: /^080d$/ }) }).click({ button: 'right' });
      await fromSubmenu(page, 'Program', 'Set as program start');
      await expect(toast(page, 'The program starts at $080d')).toBeVisible();
      fake.typed.length = 0;
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, /runs it: spin started with sys 2061 \(\$080d\)$/)).toBeVisible({ timeout: 120_000 });
      expect(fake.ran?.how).toBe('load_prg');
      expect(String.fromCharCode(...fake.typed)).toBe('SYS2061\r');
    });

    await test.step('a disk mounted in Mimir goes in the device\'s drive: from the window, and with Build & Run', async () => {
      await stubDialogs(app, { open: [join(repoDir, 'fixtures/d64/mimir-demo.d64')] });
      await fromFileMenu(page, 'Mount disk images (D64, G64)…');
      await expect(toast(page, 'Mounted mimir-demo.d64')).toBeVisible();
      await titleButton(page).click();
      const drives = win(page).getByRole('region', { name: 'Drives' });
      await drives.getByRole('button', { name: 'Put mimir-demo.d64 in it' }).first().click();
      await expect(toast(page, new RegExp(`^mimir-demo\\.d64 is in drive A \\(device 8\\) of the Ultimate 64 Elite "fake-u64" at .+: a copy on the device`))).toBeVisible();
      expect(fake.drives.a.image?.length).toBe(174848);
      await expect(drives).toContainText(/Drive A \(device 8, 1541\): temp\d+\.d64/);
      await drives.getByRole('button', { name: 'Eject' }).first().click();
      await expect(toast(page, 'Drive A of the C64 Ultimate: the disk is taken out')).toBeVisible();
      expect(fake.drives.a.image).toBeNull();
      await page.keyboard.press('Escape');
      const n = fake.calls.length;
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, /runs it: spin started with sys 2061 \(\$080d\), mimir-demo\.d64 in its drive A \(device 8\)$/)).toBeVisible({ timeout: 120_000 });
      expect(fake.routes().slice(n)[0]).toBe('POST drives/a:mount');
      expect(fake.drives.a.image?.length).toBe(174848);
      await expect(page.locator('.build-log')).toContainText('mimir-demo.d64 is in drive A (device 8): a copy on the device');
    });

    await test.step('Settings has the address, and Test asks the device before another is saved', async () => {
      await page.locator('.titlebar').getByRole('button', { name: 'Settings' }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await settings.getByRole('tab', { name: 'C64 Ultimate' }).click();
      const address = settings.getByLabel('Address', { exact: true });
      await expect(address).toHaveValue(`http://${fake.address}/`);
      await settings.getByRole('button', { name: 'Test', exact: true }).click();
      await expect(settings.getByRole('status')).toContainText('It answers: Ultimate 64 Elite "fake-u64", firmware 3.14d, core 1.49; 2 drives.');
      await address.fill('127.0.0.1:1');
      await settings.getByRole('button', { name: 'Test', exact: true }).click();
      await expect(settings.getByRole('status')).toContainText('No C64 Ultimate answers at 127.0.0.1:1', { timeout: 30_000 });
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
    });

    await test.step('its memory read and opened as a program of its own', async () => {
      for (let a = 0xc000; a < 0xc100; a++) fake.mem[a] = a & 1 ? 0xea : 0x60;
      await titleButton(page).click();
      await expect(status(page)).toContainText('Connected:');
      await win(page).getByRole('textbox', { name: 'Read from' }).fill('c000');
      await win(page).getByRole('textbox', { name: 'Read to' }).fill('$c0ff');
      await win(page).getByRole('button', { name: 'Open as a program' }).click();
      // the listing's own changes (the program start set above) are asked about first
      const asked = page.getByRole('dialog', { name: 'The work is not saved' });
      const opened = toast(page, /^ultimate-c000-c0ff\.prg \(\$c000-\$c0ff, 256 B: the memory of the Ultimate 64 Elite "fake-u64" at .+ as its bus showed it, the CPU held meanwhile/);
      await expect(opened.or(asked)).toBeVisible();
      if (await asked.isVisible()) await asked.getByRole('button', { name: 'Do not save' }).click();
      await expect(opened).toBeVisible();
      await expect(toast(page, /^ultimate-c000-c0ff\.prg .+ opened as a new project$/)).toBeVisible();
      await waitForListing(page);
      await expect(page.locator('.listing .row .adr').filter({ hasText: /^c000$/i }).first()).toBeVisible();
      await shot(page, 'ultimate-3-opened');
    });
  } finally { await fake.close(); }
});

test('the C64 Ultimate\'s screen: its picture and sound in a window that stays open, the device told to stop when it closes', async ({ page }) => {
  const fake = await fakeUltimate();
  fake.mem[0xd020] = 14; fake.mem[0xd021] = 6;
  const screen = page.getByRole('dialog', { name: 'C64 Ultimate screen' });
  const state = screen.getByRole('status', { name: 'C64 Ultimate screen status' });
  /** the colour of a pixel of the picture, as #rrggbb */
  const pixel = (x: number, y: number) => screen.locator('canvas').evaluate((c, at) => {
    const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(at.x, at.y, 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  }, { x, y });
  try {
    await waitForListing(page);
    await connect(page, fake);

    await test.step('Show its screen: the window opens over the app, the dialog closes, the device sends', async () => {
      await win(page).getByRole('button', { name: 'Show its screen' }).click();
      await expect(win(page)).toBeHidden();
      await expect(screen).toBeVisible();
      await expect(screen).toContainText('Ultimate 64 Elite "fake-u64"');
      await expect(state).toHaveText(/^384 × 272 · \d+ frames\/s · sound 47983 Hz$/, { timeout: 20_000 });
      expect(fake.routes().slice(-2)).toEqual(['PUT streams/video:start', 'PUT streams/audio:start']);
      expect(fake.streams.video).toMatch(/^127\.0\.0\.1(:\d+)?$/);
      expect(fake.streams.audio).toMatch(/^127\.0\.0\.1(:\d+)?$/);
      // the picture in the C64's colours: the border light blue, the screen blue
      await expect.poll(() => pixel(2, 2)).toBe('#6c5eb5');
      expect(await pixel(192, 136)).toBe('#352879');
      expect(await screen.locator('canvas').evaluate(c => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height])).toEqual([384, 272]);
      await shot(page, 'ultimate-4-screen');
    });

    await test.step('it follows the machine: the border\'s colour changed on the C64 is the picture\'s', async () => {
      fake.mem[0xd020] = 2;
      await expect.poll(() => pixel(2, 2)).toBe('#68372b');
      expect(await pixel(192, 136)).toBe('#352879');
    });

    await test.step('its buttons: Sound off and on (kept), Reset; the rest of the app is still there under it', async () => {
      const sound = screen.getByRole('button', { name: 'Sound' });
      await expect(sound).toHaveAttribute('aria-pressed', 'true');
      await sound.click();
      await expect(sound).toHaveAttribute('aria-pressed', 'false');
      expect(JSON.parse(await page.evaluate(() => localStorage.getItem('kr.ultScreen') ?? '{}'))).toMatchObject({ sound: false });
      await sound.click();
      await expect(sound).toHaveAttribute('aria-pressed', 'true');
      const resets = fake.resets;
      await screen.getByRole('button', { name: 'Reset' }).click();
      await expect(toast(page, 'The C64 is reset')).toBeVisible();
      expect(fake.resets).toBe(resets + 1);
      // no dialog: the C64 Ultimate window opens over it and closes again, the picture going on
      await screen.getByRole('button', { name: 'Window…' }).click();
      await expect(status(page)).toContainText('Connected:');
      await page.keyboard.press('Escape');
      await expect(win(page)).toBeHidden();
      await expect(screen).toBeVisible();
      await expect(state).toHaveText(/frames\/s/);
    });

    await test.step('closed: the device is told to stop sending both', async () => {
      await screen.getByRole('button', { name: 'Close the C64 Ultimate screen' }).click();
      await expect(screen).toBeHidden();
      await expect.poll(() => fake.streams).toEqual({ video: null, audio: null });
      expect(fake.routes().slice(-2).sort()).toEqual(['PUT streams/audio:stop', 'PUT streams/video:stop']);
    });

    await test.step('a device on Wi-Fi with no network cable: the picture is drawn from the C64\'s memory instead, without sound', async () => {
      // the C64 at READY, with a reversed space in white in the top left cell
      const m = fake.mem;
      m[0xd011] = 0x1b; m[0xd016] = 0xc8; m[0xd018] = 0x15; m[0xdd00] = 0x97; m[0xd020] = 14; m[0xd021] = 6;
      m.fill(0x20, 0x0400, 0x07e8); m.fill(14, 0xd800, 0xdbe8);
      m[0x0400] = 0xa0; m[0xd800] = 1;
      fake.noCable = true;
      const from = screen.getByRole('combobox', { name: 'Picture from' });
      const reads = () => fake.calls.filter(c => c.route === 'machine:readmem').length;
      await titleButton(page).click();
      await win(page).getByRole('button', { name: 'Show its screen' }).click();
      await expect(toast(page, 'has no network cable to send through (it said: No Operational Network Interface)')).toContainText('Until it has one the picture is drawn from the C64\'s memory instead, without sound. Each read of the memory halts the C64\'s CPU for a moment');
      await expect(from).toHaveValue('m2');
      await expect(state).toHaveText(/^384 × 272 · drawn from the C64's memory, [\d.]+ a second · no sound · each read halts the C64 a moment$/, { timeout: 20_000 });
      await expect(screen.getByRole('button', { name: 'Sound' })).toBeDisabled();
      await expect.poll(() => pixel(2, 2)).toBe('#6c5eb5');
      expect(await pixel(192, 136)).toBe('#352879');
      expect(await pixel(33, 36)).toBe('#ffffff');
      await shot(page, 'ultimate-5-screen-from-memory');
      // it follows the machine, and the registers a read empties are never read
      m[0xd020] = 2;
      await expect.poll(() => pixel(2, 2)).toBe('#68372b');
      expect(fake.calls.filter(c => c.route === 'machine:readmem').map(c => c.query.address).filter(x => /^D01[EF]$/i.test(x ?? ''))).toEqual([]);
      // how often is chosen and kept
      await from.selectOption('m5');
      await expect(state).toHaveText(/drawn from the C64's memory/, { timeout: 20_000 });
      expect(JSON.parse(await page.evaluate(() => localStorage.getItem('kr.ultScreen') ?? '{}'))).toMatchObject({ from: 'memory', rate: 5 });
      // on a click: one picture, then nothing is read until it is asked for (a read halts the C64's CPU)
      await from.selectOption('m0');
      await expect(state).toHaveText('384 × 272 · a still picture from the C64\'s memory: Take a picture reads it again · no sound', { timeout: 20_000 });
      await page.waitForTimeout(400);
      const still = reads();
      m[0xd020] = 7;
      await page.waitForTimeout(700);
      expect(reads()).toBe(still);
      expect(await pixel(2, 2)).toBe('#68372b');
      await screen.getByRole('button', { name: 'Take a picture' }).click();
      await expect.poll(() => pixel(2, 2)).toBe('#b8c76f');
      await expect.poll(() => reads()).toBe(still + 5);
      await expect(screen.locator('.ult-screen-over')).toBeHidden();
      expect(JSON.parse(await page.evaluate(() => localStorage.getItem('kr.ultScreen') ?? '{}'))).toMatchObject({ from: 'memory', rate: 0 });
      // the cable put in: Stream shows the device's own picture, with its sound
      fake.noCable = false;
      await from.selectOption('stream');
      await expect(state).toHaveText(/frames\/s · sound 47983 Hz/, { timeout: 20_000 });
      await expect(screen.getByRole('button', { name: 'Sound' })).toBeEnabled();
      // and closed from the memory's picture: nothing more is read
      await from.selectOption('m25');
      await expect(state).toHaveText(/drawn from the C64's memory/, { timeout: 20_000 });
      // most pictures are two reads: many more pictures than whole ones
      const seen = fake.calls.length;
      await page.waitForTimeout(1500);
      const since = fake.calls.slice(seen).filter(x => x.route === 'machine:readmem').map(x => x.query.address);
      expect(since.filter(x => x === 'D000').length).toBeGreaterThan(10);
      expect(since.filter(x => x === 'D800').length).toBeLessThan(since.filter(x => x === 'D000').length / 2);
      await expect.poll(() => fake.streams).toEqual({ video: null, audio: null });
      await screen.getByRole('button', { name: 'Close the C64 Ultimate screen' }).click();
      await expect(screen).toBeHidden();
      await page.waitForTimeout(400);
      const n = reads();
      await page.waitForTimeout(600);
      expect(reads()).toBe(n);
    });

    await test.step('a device that never sends: the window says what may hold it back', async () => {
      fake.silent = true;
      await titleButton(page).click();
      await win(page).getByRole('button', { name: 'Show its screen' }).click();
      await expect(screen).toBeVisible();
      // (the window opens as it was left, drawing from memory: the stream is chosen again)
      await screen.getByRole('combobox', { name: 'Picture from' }).selectOption('stream');
      await expect(screen.locator('.ult-screen-over')).toContainText('Nothing comes from the C64 Ultimate at', { timeout: 20_000 });
      await expect(screen.locator('.ult-screen-over')).toContainText('A firewall on this computer may be holding it back');
      await page.keyboard.press('Escape');
    });
  } finally { await fake.close(); }
});

test('keys and joystick on the C64 Ultimate\'s screen: the PC\'s keys held are held on the C64, a joystick on the arrow keys, an older firmware through the keyboard buffer', async ({ page }) => {
  const fake = await fakeUltimate();
  const screen = page.getByRole('dialog', { name: 'C64 Ultimate screen' });
  const picture = screen.getByLabel('The C64 Ultimate: keys typed here go to its keyboard');
  const hint = screen.getByLabel('Keys on the C64 Ultimate', { exact: true });
  const keys = screen.getByRole('combobox', { name: 'Keys on the C64 Ultimate screen' });
  /** the events of the calls of machine:input since `from` */
  const events = (from = 0) => fake.calls.slice(from).filter(c => c.route === 'machine:input').flatMap(c => (JSON.parse(Buffer.from(c.body).toString('utf8')) as { events: { kind: string; inputs?: string[]; transition?: string; port?: number }[] }).events);
  try {
    await waitForListing(page);
    await connect(page, fake);
    await win(page).getByRole('button', { name: 'Show its screen' }).click();
    await expect(screen).toBeVisible();
    await expect(hint).toHaveText('Click the picture and type: the keys go to the C64\'s keyboard.');

    await test.step('the picture clicked has the focus: a key held on the PC is held on the C64 until it is let go', async () => {
      await picture.click();
      await expect(hint).toHaveText('The keys go to the C64. Esc is RUN/STOP, Alt is C=, Tab is CTRL, Page Up is RESTORE.');
      // (what an earlier window may have left held is let go first)
      await expect.poll(() => events()).toEqual([{ kind: 'release_all' }]);
      await page.keyboard.down('KeyA');
      await expect.poll(() => fake.held.keys).toEqual(['a']);
      await page.keyboard.up('KeyA');
      await expect.poll(() => fake.held.keys).toEqual([]);
      // Shift is the C64's SHIFT, with the key it is held with
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('Digit2');
      await expect.poll(() => [...fake.held.keys].sort()).toEqual(['2', 'left_shift']);
      await page.keyboard.up('Digit2');
      await page.keyboard.up('ShiftLeft');
      await expect.poll(() => fake.held.keys).toEqual([]);
      // the cursor keys: left is SHIFT and the left/right key
      await page.keyboard.down('ArrowLeft');
      await expect.poll(() => [...fake.held.keys].sort()).toEqual(['cursor_left_right', 'left_shift']);
      await page.keyboard.up('ArrowLeft');
      await expect.poll(() => fake.held.keys).toEqual([]);
    });

    await test.step('Esc is RUN/STOP and does not close the window, Page Up taps RESTORE', async () => {
      const n = fake.calls.length;
      await page.keyboard.press('Escape');
      await expect.poll(() => events(n)).toEqual([{ kind: 'keyboard', inputs: ['run_stop'], transition: 'press' }, { kind: 'keyboard', inputs: ['run_stop'], transition: 'release' }]);
      await expect(screen).toBeVisible();
      await page.keyboard.press('PageUp');
      await expect.poll(() => fake.taps).toEqual(['restore']);
    });

    await test.step('a joystick chosen: the arrow keys are its directions, Right Ctrl its fire button, the other keys the keyboard\'s', async () => {
      await keys.selectOption('2');
      expect(JSON.parse(await page.evaluate(() => localStorage.getItem('kr.ultScreen') ?? '{}'))).toMatchObject({ joy: 2 });
      await picture.click();
      await expect(hint).toHaveText('The keys go to the C64; the arrow keys are the joystick in port 2, Right Ctrl its fire button. Esc is RUN/STOP, Alt is C=, Tab is CTRL, Page Up is RESTORE.');
      await page.keyboard.down('ArrowUp');
      await page.keyboard.down('ControlRight');
      await expect.poll(() => fake.held.joy).toEqual([[], ['up', 'fire']]);
      await page.keyboard.down('Space');
      await expect.poll(() => fake.held.keys).toEqual(['space']);
      await page.keyboard.up('ArrowUp');
      await expect.poll(() => fake.held.joy).toEqual([[], ['fire']]);
      await shot(page, 'ultimate-6-screen-keys');
      // the picture loses the focus with keys held: everything is let go
      await screen.getByRole('button', { name: 'Window…' }).focus();
      await expect.poll(() => fake.held).toEqual({ keys: [], joy: [[], []] });
      await expect(hint).toHaveText('Click the picture and type: the keys go to the C64\'s keyboard, the arrow keys to the joystick in port 2.');
      await page.keyboard.up('ControlRight');
      await page.keyboard.up('Space');
      // port 1
      await keys.selectOption('1');
      await picture.click();
      await page.keyboard.down('Numpad6');
      await expect.poll(() => fake.held.joy).toEqual([['right'], []]);
      await page.keyboard.up('Numpad6');
      await expect.poll(() => fake.held.joy).toEqual([[], []]);
      await keys.selectOption('0');
    });

    await test.step('a firmware with no call for keys: what is typed goes through the KERNAL\'s keyboard buffer, and there is no joystick', async () => {
      await screen.getByRole('button', { name: 'Close the C64 Ultimate screen' }).click();
      await expect(screen).toBeHidden();
      fake.noInput = true;
      await titleButton(page).click();
      await win(page).getByRole('button', { name: 'Show its screen' }).click();
      await picture.click();
      await expect(toast(page, 'takes no keys or joystick over the network (it said: Unknown route or command: POST machine:input)')).toContainText('goes through the KERNAL\'s keyboard buffer instead');
      await expect(hint).toContainText('this device takes no keys over the network');
      await expect(keys).toBeDisabled();
      await page.keyboard.press('KeyA');
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('F1');
      await expect.poll(() => fake.typed).toEqual([0x41, 13, 0x11, 0x85]);
      // a program that does not read the keyboard through the KERNAL: said in the line under the picture
      fake.takesKeys = false;
      await page.keyboard.press('KeyB');
      // (the first key goes into the buffer, which was empty; the next one finds it still there. The keys are sent one
      // call at a time, those typed during a call together in the next: the C waits until the B is in the buffer)
      await expect.poll(() => fake.mem[0xc6]).toBe(1);
      await page.keyboard.press('KeyC');
      await expect(hint).toContainText('The C64 does not take the keys typed', { timeout: 20_000 });
      await screen.getByRole('button', { name: 'Close the C64 Ultimate screen' }).click();
      await expect(screen).toBeHidden();
    });
  } finally { await fake.close(); }
});

test('disks for the C64 Ultimate: the disks mounted in Mimir have buttons under its picture and in its window, a click puts one in drive A and in Mimir\'s drive 8, Image… opens where the disks are', async ({ page, app }) => {
  const fake = await fakeUltimate();
  const screen = page.getByRole('dialog', { name: 'C64 Ultimate screen' });
  const picture = screen.getByLabel('The C64 Ultimate: keys typed here go to its keyboard');
  const disksOf = (l: Locator) => l.getByRole('group', { name: 'Disks for the C64 Ultimate' });
  const dir = join(repoDir, 'fixtures', 'd64');
  const inA = (name: string) => Buffer.from(fake.drives.a.image ?? []).equals(readFileSync(join(dir, name)));
  try {
    await waitForListing(page);
    await connect(page, fake);
    await win(page).getByRole('button', { name: 'Show its screen' }).click();
    await expect(screen).toBeVisible();
    const disks = disksOf(screen);
    let names: string[] = [];

    await test.step('no debugger runs and no disk is mounted: Mount disks… is under the picture, and each disk mounted gets a button', async () => {
      await expect(disks).toContainText('no disk is mounted in Mimir');
      await stubDialogs(app, { open: [join(dir, 'kernal-load.d64'), join(dir, 'mimir-demo.d64')] });
      await disks.getByRole('button', { name: 'Mount disks…' }).click();
      await expect(disks.getByRole('button', { name: /^Disk \d into the C64 Ultimate: / })).toHaveCount(2);
      names = (await disks.getByRole('button', { name: /^Disk \d into the C64 Ultimate: / }).evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? ''))).map(l => l.replace(/^.*: /, ''));
      expect([...names].sort()).toEqual(['kernal-load.d64', 'mimir-demo.d64']);
      await expect(disks).toContainText('a click puts that disk in drive A');
      await expect(disks.getByRole('button', { name: 'Add…' })).toBeVisible();
      expect(fake.drives.a.image).toBeNull();
    });

    await test.step('a click sends that disk to drive A and puts it in Mimir\'s drive 8; the keys stay with the C64', async () => {
      await picture.click();
      await expect(picture).toBeFocused();
      await disks.getByRole('button', { name: `Disk 2 into the C64 Ultimate: ${names[1]}` }).click();
      await expect(toast(page, new RegExp(`^Disk 2 of 2: ${names[1].replace('.', '\\.')} is in drive A \\(device 8\\) of the Ultimate 64 Elite "fake-u64" at .+: a copy on the device`))).toBeVisible();
      expect(inA(names[1])).toBe(true);
      await expect(disks.getByRole('button', { name: `Disk 2 into the C64 Ultimate: ${names[1]}` })).toHaveAttribute('aria-pressed', 'true');
      await expect(disks).toContainText(`${names[1]} in drive A (device 8)`);
      await expect(picture).toBeFocused();
      // Mimir's own drive 8 has the same disk: the Explorer's buttons say so
      await expect(page.getByRole('group', { name: 'Disks mounted' }).first().getByRole('button', { name: `Disk 2: ${names[1]}` })).toHaveAttribute('aria-pressed', 'true');
      await shot(page, 'ultimate-disks');
    });

    await test.step('Next disk: after the last, the first; a drive A switched off on the device is said', async () => {
      fake.drives.a.enabled = false;
      await disks.getByRole('button', { name: 'Next disk' }).click();
      await expect.poll(() => inA(names[0])).toBe(true);
      await expect(toast(page, new RegExp(`^Disk 1 of 2: ${names[0].replace('.', '\\.')} is in drive A \\(device 8\\) of .+\\. But drive A is switched off on the device: the C64 does not see the disk in it until it is switched on \\(the C64 Ultimate window\\)$`))).toBeVisible();
      await expect(disks).toContainText(`${names[0]} in drive A (device 8), switched off`);
      fake.drives.a.enabled = true;
      await expect(disks.getByRole('button', { name: `Disk 1 into the C64 Ultimate: ${names[0]}` })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('group', { name: 'Disks mounted' }).first().getByRole('button', { name: `Disk 1: ${names[0]}` })).toHaveAttribute('aria-pressed', 'true');
      await expect(picture).toBeFocused();
    });

    await test.step('Page Down is Next disk while the keys go to the C64, and is no key sent to it', async () => {
      const hint = screen.getByLabel('Keys on the C64 Ultimate', { exact: true });
      await expect(hint).toHaveText('The keys go to the C64. Esc is RUN/STOP, Alt is C=, Tab is CTRL, Page Up is RESTORE, Page Down the next disk.');
      const n = fake.calls.length;
      await page.keyboard.press('PageDown');
      await expect.poll(() => inA(names[1])).toBe(true);
      await expect(disks.getByRole('button', { name: `Disk 2 into the C64 Ultimate: ${names[1]}` })).toHaveAttribute('aria-pressed', 'true');
      // (the toast of the click before may still be there: the last one is this key's)
      await expect(toast(page, new RegExp(`^Disk 2 of 2: ${names[1].replace('.', '\\.')} is in drive A`)).last()).toBeVisible();
      expect(fake.calls.slice(n).filter(c => c.route === 'machine:input')).toHaveLength(0);
      await expect(picture).toBeFocused();
      // a key of the C64's right after it arrives: the SPACE a program waits for after the disk
      await page.keyboard.down('Space');
      await expect.poll(() => fake.held.keys).toEqual(['space']);
      await page.keyboard.up('Space');
      await expect.poll(() => fake.held.keys).toEqual([]);
      await page.keyboard.press('PageDown');
      await expect.poll(() => inA(names[0])).toBe(true);
      await expect(disks.getByRole('button', { name: `Disk 1 into the C64 Ultimate: ${names[0]}` })).toHaveAttribute('aria-pressed', 'true');
    });

    await test.step('the C64 Ultimate window has the same buttons over its drives; Eject leaves none pressed', async () => {
      await screen.getByRole('button', { name: 'Window…' }).click();
      const drives = win(page).getByRole('region', { name: 'Drives' });
      const there = disksOf(drives);
      await expect(there.getByRole('button', { name: `Disk 1 into the C64 Ultimate: ${names[0]}` })).toHaveAttribute('aria-pressed', 'true');
      await there.getByRole('button', { name: `Disk 2 into the C64 Ultimate: ${names[1]}` }).click();
      await expect.poll(() => inA(names[1])).toBe(true);
      await expect(there.getByRole('button', { name: `Disk 2 into the C64 Ultimate: ${names[1]}` })).toHaveAttribute('aria-pressed', 'true');
      await drives.getByRole('button', { name: 'Eject' }).first().click();
      await expect(toast(page, 'Drive A of the C64 Ultimate: the disk is taken out')).toBeVisible();
      await expect(there.getByRole('button', { name: /^Disk \d into the C64 Ultimate: /, pressed: true })).toHaveCount(0);
      await expect(there).toContainText('a click puts that disk in drive A');
    });

    await test.step('Image… opens in the folder of the disk mounted in Mimir, not where a script last opened a file', async () => {
      const drives = win(page).getByRole('region', { name: 'Drives' });
      await stubDialogs(app, { open: [join(dir, 'bitfire-demo.d64')] });
      await drives.getByRole('button', { name: 'Image…' }).first().click();
      await expect(toast(page, /^bitfire-demo\.d64 is in drive A \(device 8\) of the Ultimate 64 Elite/)).toBeVisible();
      expect(inA('bitfire-demo.d64')).toBe(true);
      const asked = (await dialogOptions(app)).filter(o => o.title === 'A disk image for drive A of the C64 Ultimate');
      expect(asked).toHaveLength(1);
      expect(asked[0].defaultPath?.toLowerCase()).toBe(dir.toLowerCase());
      // an image that is none of the disks mounted: no button is pressed
      await expect(disksOf(drives).getByRole('button', { name: /^Disk \d into the C64 Ultimate: /, pressed: true })).toHaveCount(0);
    });
  } finally { await fake.close(); }
});

test.describe('from the start screen', () => {
  test.use({ start: 'none' });
  test('the Assembler runs its program on the C64 Ultimate: from the menu on Run\'s arrow and with Alt+F5', async ({ workDir: work, app, page }) => {
  const fake = await fakeUltimate({ product: 'C64 Ultimate', hostname: 'c64u', whole: true });
  try {
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await page.getByRole('button', { name: 'New…' }).click();
    const form = page.getByRole('form', { name: 'New Assembler project' });
    await form.getByRole('textbox').fill('onreal');
    await stubDialogs(app, { open: [work] });
    await form.getByRole('button', { name: 'Change…' }).click();
    await form.getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');

    // no address yet: Alt+F5 opens the window to ask for it
    await page.keyboard.press('Alt+F5');
    await expect(toast(page, /^No C64 Ultimate is set yet/)).toBeVisible();
    await win(page).getByRole('textbox', { name: 'Address of the C64 Ultimate' }).fill(fake.address);
    await win(page).getByRole('button', { name: 'Connect' }).click();
    await expect(status(page)).toHaveText(`Connected: C64 Ultimate "c64u", firmware 3.14d, core 1.49 at ${fake.address}`);
    // Build & Run on it, from the window: built, then sent
    await win(page).getByRole('button', { name: 'Build & Run on it' }).click();
    await expect(win(page)).toBeHidden();
    await expect(toast(page, new RegExp(`^The C64 Ultimate "c64u" at ${fake.address.replace(/\./g, '\\.')} runs main\\.prg: the C64 is reset, the program put in memory at \\$0801 and started with RUN$`))).toBeVisible({ timeout: 120_000 });
    expect(fake.ran?.how).toBe('run_prg');
    // BasicUpstart2(start), then rts at $080e
    expect(fake.mem[0x080e]).toBe(0x60);
    expect(fake.ran!.file[0] | (fake.ran!.file[1] << 8)).toBe(0x0801);

    // the menu on Run's arrow, and the key
    await fromAsmRunMenu(page, /^C64 Ultimate…: its window/);
    await expect(status(page)).toContainText('Connected:');
    await page.keyboard.press('Escape');
    await expect(win(page)).toBeHidden();
    const n = fake.calls.length;
    await fromAsmRunMenu(page, /^C64 Ultimate, a real C64 on the network/);
    await expect.poll(() => fake.routes().slice(n), { timeout: 120_000 }).toEqual(['POST runners:run_prg']);
    await page.locator('.scr-editor .view-lines').click();
    await expect(page.locator('.scr-editor .inputarea')).toBeFocused();
    await page.keyboard.press('Alt+F5');
    await expect.poll(() => fake.routes().slice(n), { timeout: 120_000 }).toEqual(['POST runners:run_prg', 'POST runners:run_prg']);
    await expect(page.locator('.asm-toolbar, .scr-stat, .asm-status').first()).toBeVisible();
  } finally { await fake.close(); }
});
});
