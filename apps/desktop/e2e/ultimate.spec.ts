/* A C64 Ultimate on the network (spec 13.2i), against a made device (packages/core/test/helpers/fake-ultimate.ts: a
 * web server on this computer that answers the device's REST API as its documentation says, with a C64's memory, two
 * drives and a log of what was asked). The C64 Ultimate window (the title bar's button): the address kept, what the
 * device is, the machine's buttons, a disk put in its drive, its memory compared, written, read and opened as a
 * program, a text typed; Build & Run on it (Alt+F5 and the menu on Build & Run's arrow); Settings' page with Test;
 * and the Assembler's Run on it. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, repoDir, test } from './fixtures';
import { fromAsmRunMenu, fromBuildMenu, fromFileMenu, fromSubmenu, goTo, listing, stubDialogs, toast, waitForListing } from './helpers';
import { fakeUltimate, type FakeUltimate } from '../../../packages/core/test/helpers/fake-ultimate';

const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** 10 SYS2061, then inc $d020 / jmp $080d */
const SPIN = [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08];

const titleButton = (page: Page) => page.locator('.titlebar').getByRole('button', { name: 'C64 Ultimate' });
const win = (page: Page) => page.getByRole('dialog', { name: 'C64 Ultimate' });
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
      await expect(toast(page, new RegExp(`^mimir-demo\\.d64 is in drive A of the Ultimate 64 Elite "fake-u64" at .+: a copy on the device`))).toBeVisible();
      expect(fake.drives.a.image?.length).toBe(174848);
      await expect(drives).toContainText(/Drive A \(device 8, 1541\): temp\d+\.d64/);
      await drives.getByRole('button', { name: 'Eject' }).first().click();
      await expect(toast(page, 'Drive A of the C64 Ultimate: the disk is taken out')).toBeVisible();
      expect(fake.drives.a.image).toBeNull();
      await page.keyboard.press('Escape');
      const n = fake.calls.length;
      await page.keyboard.press('Alt+F5');
      await expect(toast(page, /runs it: spin started with sys 2061 \(\$080d\), mimir-demo\.d64 in its drive A$/)).toBeVisible({ timeout: 120_000 });
      expect(fake.routes().slice(n)[0]).toBe('POST drives/a:mount');
      expect(fake.drives.a.image?.length).toBe(174848);
      await expect(page.locator('.build-log')).toContainText('mimir-demo.d64 is in drive A (a copy on the device');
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
