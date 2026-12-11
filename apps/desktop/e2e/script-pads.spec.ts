/* The Scratchpads window of the Scripts tab (spec 10.3, Scratchpad-fönstret): a script with scratchpads has a small
 * button beside Run; it opens a small window that shows what the scratchpads hold, and the window follows them: as a
 * run leaves them, while a run goes on (a script with windows of its own), and a step at a time in the debugger. */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { waitForListing } from './helpers';

/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

const outTab = async (page: Page, name: 'Scratchpads' | 'Last run') => {
  const tab = page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: new RegExp(`^${name}`) });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
};
/** the code of the script shown, in place of what it had */
const write = async (page: Page, lines: string[]) => {
  const editor = page.locator('.scr-editor');
  await editor.locator('.view-lines').click();
  await expect(editor.locator('.inputarea')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await editor.locator('textarea.inputarea').evaluate((ta, text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, lines.join('\n'));
  const last = lines.filter(l => l.trim()).pop()!;
  await expect.poll(async () => (await editor.locator('.view-lines').innerText()).replace(/\u00a0/g, ' ')).toContain(last);
};

test('the Scratchpads window: a script with scratchpads has a button beside Run, its window shows what they hold and follows a run, also while it goes on', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const button = page.getByRole('button', { name: 'Scratchpads window', exact: true });
  const win = page.getByRole('dialog', { name: 'Scratchpads', exact: true });
  const dump = win.locator('.spw-dump'), from = win.getByLabel('The content is'), changed = win.getByLabel('Changed');

  await test.step('no scratchpad: no button; one added: the button is beside Run', async () => {
    await expect(button).toHaveCount(0);
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    const run = await page.locator('.scr-run').boundingBox(), b = await button.boundingBox();
    // (right after Run, on its row)
    expect(b!.x).toBeGreaterThanOrEqual(run!.x + run!.width);
    expect(b!.x - (run!.x + run!.width)).toBeLessThan(24);
    expect(Math.abs(b!.y + b!.height / 2 - (run!.y + run!.height / 2))).toBeLessThan(6);
  });

  await test.step('the button opens the window: the scratchpad as a run starts it', async () => {
    await button.click();
    await expect(win).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(win.locator('.spw-where')).toHaveText(/^pad1 · \$[0-9a-f]{4}-\$[0-9a-f]{4} · 256 bytes$/);
    await expect(from).toHaveText('at the start');
    await expect(dump).toContainText('00 00 00 00 00 00 00 00');
    await expect(win.locator('.pad-chg')).toHaveCount(0);
    // (one scratchpad: no row of them to pick from)
    await expect(win.getByRole('tablist', { name: 'Scratchpad shown' })).toHaveCount(0);
  });

  await test.step('a run: the window has what it left, with the bytes it changed marked', async () => {
    await write(page, ['pad("pad1").set([0x48, 0x45, 0x4c, 0x4c, 0x4f]);', 'print("filled");']);
    await page.keyboard.press('Control+Enter');
    await expect(from).toHaveText('as the last run left it');
    await expect(dump).toContainText('48 45 4c 4c 4f 00 00 00  HELLO');
    await expect(win.locator('.pad-chg')).toHaveText(['48', '45', '4c', '4c', '4f']);
    await expect(changed).toHaveText('5 bytes changed by the last update');
    await shot(page, 'script-pads-window');
  });

  await test.step('while a run goes on: the window follows what the script does to the scratchpad', async () => {
    await write(page, [
      'const w = gui.window("Fill", { width: 220 });',
      'let n = 0;',
      'w.button("More", () => { n++; pad("pad1")[n] = 0x40 + n; });',
      'w.button("Done", () => w.close());',
    ]);
    await page.keyboard.press('Control+Enter');
    const own = page.locator('.sg-win').filter({ has: page.locator('.sg-title', { hasText: 'Fill' }) });
    await expect(own).toBeVisible();
    // the run started the scratchpad anew
    await expect(from).toHaveText('now, as the run has it');
    await expect(dump).toContainText('00 00 00 00 00 00 00 00');
    await expect(win.locator('.pad-chg')).toHaveCount(0);
    await own.getByRole('button', { name: 'More' }).click();
    await expect(dump).toContainText('00 41 00 00 00 00 00 00');
    await expect(win.locator('.pad-chg')).toHaveText(['41']);
    await expect(changed).toHaveText('1 byte changed by the last update');
    await own.getByRole('button', { name: 'More' }).click();
    await expect(dump).toContainText('00 41 42 00 00 00 00 00');
    await expect(win.locator('.pad-chg')).toHaveText(['42']);
    await shot(page, 'script-pads-live');
    await own.getByRole('button', { name: 'Done' }).click();
    await expect(own).toHaveCount(0);
    await expect(from).toHaveText('as the last run left it');
    await expect(dump).toContainText('00 41 42 00 00 00 00 00');
  });

  await test.step('two scratchpads: the window has a row of them; In the tab shows the one shown under the code', async () => {
    await outTab(page, 'Scratchpads');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const tabs = win.getByRole('tablist', { name: 'Scratchpad shown' });
    await expect(tabs.getByRole('tab')).toHaveText(['pad1', 'pad2']);
    await tabs.getByRole('tab', { name: 'pad2' }).click();
    await expect(win.locator('.spw-where')).toHaveText(/^pad2 · /);
    await expect(from).toHaveText('at the start');
    await outTab(page, 'Last run');
    await win.getByRole('button', { name: 'In the tab' }).click();
    await expect(page.getByRole('tablist', { name: 'Output of the script' }).getByRole('tab', { name: /^Scratchpads/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.scr-view-title')).toHaveText(/^pad2 · /);
  });

  await test.step('the head moves it; the cross and the button close it; a script with no scratchpad has neither', async () => {
    const head = win.locator('.sg-head'), b0 = await win.boundingBox(), h = await head.boundingBox();
    await page.mouse.move(h!.x + 60, h!.y + 12);
    await page.mouse.down();
    await page.mouse.move(h!.x - 60, h!.y + 52, { steps: 4 });
    await page.mouse.up();
    const b1 = await win.boundingBox();
    expect(Math.round(b1!.x - b0!.x)).toBe(-120);
    expect(Math.round(b1!.y - b0!.y)).toBe(40);
    await win.getByRole('button', { name: 'Close the Scratchpads window' }).click();
    await expect(win).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(win).toBeVisible();
    // (it comes back where it was put)
    expect(Math.round((await win.boundingBox())!.x)).toBe(Math.round(b1!.x));
    await page.getByRole('button', { name: 'New JavaScript script' }).first().click();
    await expect(button).toHaveCount(0);
    await expect(win).toHaveCount(0);
  });
});

test('the Scratchpads window in the debugger: each step shows in it, with the bytes the step changed marked', async ({ page }) => {
  await waitForListing(page);
  await page.getByRole('tab', { name: 'Scripts' }).click();
  await page.getByRole('button', { name: 'New script' }).first().click();
  await outTab(page, 'Scratchpads');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await write(page, ['        lda #$aa', '        sta pad1', '        lda #$bb', '        sta pad1+1', '        rts']);
  await expect(page.locator('.scr-check')).toHaveText('Ready to run');
  const button = page.getByRole('button', { name: 'Scratchpads window', exact: true });
  const win = page.getByRole('dialog', { name: 'Scratchpads', exact: true });
  const dump = win.locator('.spw-dump'), from = win.getByLabel('The content is');
  await button.click();
  await expect(from).toHaveText('at the start');
  await page.getByRole('button', { name: /^Debug/ }).click();
  await expect(page.getByRole('group', { name: 'Debugging' })).toBeVisible();
  // (the button is there while debugging too)
  await expect(button).toBeVisible();
  await expect(from).toHaveText('now, as the run has it');
  await expect(win.locator('.pad-chg')).toHaveCount(0);
  await page.keyboard.press('F8');
  await page.keyboard.press('F8');
  await expect(dump).toContainText('aa 00 00 00 00 00 00 00');
  await expect(win.locator('.pad-chg')).toHaveText(['aa']);
  await page.keyboard.press('F8');
  await page.keyboard.press('F8');
  await expect(dump).toContainText('aa bb 00 00 00 00 00 00');
  await expect(win.locator('.pad-chg')).toHaveText(['bb']);
  await shot(page, 'script-pads-debug');
  // at its end the debugging is a run: the window has what it left
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('group', { name: 'Debugging' })).toHaveCount(0);
  await expect(from).toHaveText('as the last run left it');
  await expect(dump).toContainText('aa bb 00 00 00 00 00 00');
});
