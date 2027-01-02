/* The MCP tab in the real app (spec 13.11, MCP-fliken): a terminal under the listing and under the Assembler's code,
 * with the AI client of Settings → MCP started in it, in the project's folder and connected to Mimir's MCP server. The
 * client here is Other with a PowerShell command of the test's own that calls the server as a client does (with the
 * address and key the tab gives it), so the test needs no AI client installed and reaches no AI service. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test } from './fixtures';
import { stubDialogs, toast, waitForListing } from './helpers';

const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };

/** a client of the test's: project_overview called over HTTP with the key from the environment, its answer's start
 *  written out (what an MCP client in the tab does, in one line of PowerShell) */
const CLIENT = [
  `$b = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"project_overview","arguments":{},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"tab-client","version":"1"},"io.modelcontextprotocol/clientCapabilities":{}}}}'`,
  `$h = @{ Authorization = "Bearer $env:MIMIR_MCP_KEY"; Accept = 'application/json, text/event-stream'; 'MCP-Protocol-Version' = '2026-07-28'; 'Mcp-Method' = 'tools/call'; 'Mcp-Name' = 'project_overview' }`,
  `$r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $env:MIMIR_MCP_URL -ContentType 'application/json' -Headers $h -Body $b`,
  `'ANSWER ' + $r.StatusCode + ' ' + [bool]($r.Content -match 'raster-demo|mcptab')`,
].join('; ');

/** Settings → MCP: the server's port (not switched on), the client and its command */
async function setUp(page: Page, port: number, o: { command?: string; on?: boolean } = {}) {
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.getByRole('tab', { name: 'MCP', exact: true }).click();
  const client = settings.getByLabel('The AI client the MCP tab starts');
  // Claude Code as the app comes, with its arguments; Other has a command instead
  await expect(client).toHaveValue('claude');
  await expect(client.locator('option')).toHaveText(['Claude Code', 'Codex (OpenAI)', 'Gemini CLI (Google)', 'GitHub Copilot CLI', 'Other: a command of your own']);
  await expect(settings.getByLabel('More arguments for it')).toHaveValue('');
  await expect(settings.getByLabel('The command that starts it')).toHaveCount(0);
  await client.selectOption('other');
  await expect(settings.getByLabel('More arguments for it')).toHaveCount(0);
  await settings.getByLabel('The command that starts it').fill(o.command ?? CLIENT);
  await settings.getByLabel('Port').fill(String(port));
  if (o.on) await settings.getByLabel('Let AI clients on this computer connect (MCP server)').check();
  await settings.getByRole('button', { name: 'Save settings' }).click();
  await expect(settings).toBeHidden();
}
const terminalOf = (tab: Locator) => tab.locator('.mcp-term-host .xterm-rows');
/** where a click puts the keys in the terminal */
const typeIn = (tab: Locator) => tab.locator('.mcp-term-host .xterm-screen');

test('MCP tab: the re-assembler\'s panel has a terminal with the client of the settings, connected to Mimir, which types and restarts', async ({ page }) => {
  test.setTimeout(120_000);
  await waitForListing(page);
  const port = await freePort();
  await setUp(page, port);
  const panels = page.getByRole('region', { name: 'Panels' });
  const tab = page.getByRole('region', { name: 'MCP terminal' });
  const screen = terminalOf(tab);
  const state = tab.getByRole('status');

  await test.step('with the server off the tab asks first; one click switches it on and starts the client', async () => {
    await panels.getByRole('tab', { name: 'MCP', exact: true }).click();
    await expect(tab.getByRole('note')).toContainText('Mimir\'s MCP server is off: Other would not reach the project.');
    await shot(page, 'mcp-tab-off');
    await tab.getByRole('button', { name: 'Switch the server on and start Other' }).click();
    await expect(page.getByRole('button', { name: 'MCP server', exact: true })).toHaveAttribute('data-state', 'on');
    await expect(state).toHaveText('Other, connected to Mimir');
    // the client reached the server with the address and the key the tab gave it, and read the project
    await expect(screen).toContainText('ANSWER 200 True', { timeout: 30_000 });
    await expect(screen).not.toContainText((await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ token: string }> } }).kr.mcpStatus())).token);
    await expect(tab.getByRole('note')).toHaveCount(0);
  });

  await test.step('what the client asked is in the activity list, under its name', async () => {
    await page.getByRole('button', { name: 'MCP server', exact: true }).click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    await expect(activity.locator('tbody tr').first()).toContainText('tab-client');
    await expect(activity.locator('tbody tr').first()).toContainText('project_overview');
    await activity.getByRole('button', { name: 'Close' }).first().click();
  });

  await test.step('the terminal is PowerShell: keys typed in it go to it, not to the window\'s shortcuts', async () => {
    await typeIn(tab).click();
    await page.keyboard.type('Write-Output ("typed" + "-in-tab"); (Get-Location).Path');
    await page.keyboard.press('Enter');
    await expect(screen).toContainText('typed-in-tab');
    // F1 is the command palette's key in the window: in the terminal it is the terminal's
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0);
    await shot(page, 'mcp-tab-running');
  });

  await test.step('the terminal goes on while another tab is shown, and is there again', async () => {
    await panels.getByRole('tab', { name: /^Messages/ }).click();
    await expect(tab).toHaveCount(0);
    await panels.getByRole('tab', { name: 'MCP', exact: true }).click();
    await expect(screen).toContainText('typed-in-tab');
    await expect(state).toHaveText('Other, connected to Mimir');
  });

  await test.step('a client that makes music in SidTracker leaves the terminal it is talked to in where it is; with another tab shown the song is', async () => {
    const s = await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ url: string; token: string }> } }).kr.mcpStatus());
    const client = new Client({ name: 'tab-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
    const ask = page.getByRole('alertdialog', { name: 'An AI client asks to change the song in SidTracker' }), bar = page.getByRole('toolbar', { name: 'The song' });
    const change = async (title: string) => {
      const asked = client.callTool({ name: 'tracker_edit', arguments: { song: { title } } });
      await ask.getByRole('button', { name: 'Apply' }).click();
      expect((await asked).isError ?? false).toBe(false);
    };
    await change('One');
    await expect(screen).toContainText('typed-in-tab');
    await expect(bar).toHaveCount(0);
    await panels.getByRole('tab', { name: /^Messages/ }).click();
    await change('Two');
    await expect(bar.getByRole('button', { name: /^Song info: Two/ })).toBeVisible({ timeout: 15_000 });
    await client.close();
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await panels.getByRole('tab', { name: 'MCP', exact: true }).click();
  });

  await test.step('Stop ends it, Restart starts the client again; a change of the settings is said', async () => {
    await tab.getByRole('button', { name: 'Stop' }).click();
    await expect(state).toHaveText('Stopped');
    await expect(screen).toContainText('The terminal was stopped');
    await tab.getByRole('button', { name: 'Restart' }).click();
    await expect(state).toHaveText('Other, connected to Mimir');
    await expect(screen).toContainText('ANSWER 200 True', { timeout: 30_000 });
    await expect(screen).not.toContainText('typed-in-tab');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await tab.getByRole('button', { name: 'MCP settings' }).click();
    await expect(settings.getByRole('tabpanel')).toContainText('The MCP tab');
    await settings.getByLabel('The command that starts it').fill('Write-Output "second client"');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(tab.getByRole('note')).toContainText('Settings → MCP have changed since it started: Restart starts Other.');
    await tab.getByRole('button', { name: 'Restart' }).click();
    await expect(screen).toContainText('second client');
    await expect(tab.getByRole('note')).toHaveCount(0);
  });
});

test('MCP tab: SidTracker has the same terminal beside the song, where one talks to the client and sees what it makes', async ({ app, page }) => {
  test.setTimeout(120_000);
  await waitForListing(page);
  await setUp(page, await freePort(), { on: true });
  await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
  const bar = page.getByRole('toolbar', { name: 'The song' }), button = bar.getByRole('button', { name: 'MCP', exact: true });
  const tab = page.getByRole('region', { name: 'MCP terminal' }), screen = terminalOf(tab), grid = page.getByRole('group', { name: /^Scene 1, / });
  const title = bar.getByRole('button', { name: /^Song info: / }), ask = page.getByRole('alertdialog', { name: 'An AI client asks to change the song in SidTracker' });

  await test.step('MCP in the bar opens it at the right, and starts the client; all of the tracker is there beside it', async () => {
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(tab).toHaveCount(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(screen).toContainText('ANSWER 200 True', { timeout: 30_000 });
    await expect(tab.getByRole('status')).toHaveText('Other, connected to Mimir');
    const [t, g] = [(await tab.boundingBox())!, (await grid.boundingBox())!];
    expect(t.x).toBeGreaterThanOrEqual(g.x + g.width);
    expect(t.width).toBeGreaterThan(370);
    await expect(page.getByRole('region', { name: 'Instruments' }).or(page.locator('.trk-ins')).first()).toBeInViewport();
    await shot(page, 'mcp-tab-tracker');
  });

  await test.step('what is typed in it is the terminal\'s: no note is written or played, and nothing starts', async () => {
    await typeIn(tab).click();
    await page.keyboard.type('Write-Output ("zsxdc" + "-typed")');
    await page.keyboard.press('Enter');
    await expect(screen).toContainText('zsxdc-typed');
    await page.keyboard.press('F1');
    await page.keyboard.press('Escape');
    await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  });

  await test.step('a change of the client\'s is seen beside it, and the terminal has the keys again once it is answered', async () => {
    const s = await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ url: string; token: string }> } }).kr.mcpStatus());
    const client = new Client({ name: 'tab-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
    const asked = client.callTool({ name: 'tracker_edit', arguments: { song: { title: 'Beside' }, patterns: [{ number: 1, instrument: '01', notes: 'C-4 . . . E-4 . . .' }], scenes: [{ number: 1, rows: 8 }] } });
    await ask.getByRole('button', { name: 'Apply' }).click();
    expect((await asked).isError ?? false).toBe(false);
    await expect(title).toHaveAccessibleName(/^Song info: Beside/);
    await expect(grid).toContainText('E-4 01');
    await page.keyboard.type('Write-Output ("next" + "-words")');
    await page.keyboard.press('Enter');
    await expect(screen).toContainText('next-words');
    // (a song that is not saved: SidTracker asks, and gives the keys back to where they were too)
    const fresh = client.callTool({ name: 'tracker_file', arguments: { do: 'new' } });
    await page.getByRole('dialog', { name: 'Save the song first?' }).getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await fresh).isError).toBe(true);
    await page.keyboard.type('Write-Output ("and" + "-more")');
    await page.keyboard.press('Enter');
    await expect(screen).toContainText('and-more');
    await expect(grid).toContainText('E-4 01');
    await expect(bar.getByRole('button', { name: /^Undo: MCP: / })).toBeVisible();
    await client.close();
  });

  await test.step('it is drawn wider by its edge, and as it was with a double-click', async () => {
    const edge = page.getByRole('separator', { name: 'The width of the MCP terminal' }), was = (await tab.boundingBox())!.width, at = (await edge.boundingBox())!;
    await page.mouse.move(at.x + 1, at.y + 200);
    await page.mouse.down();
    await page.mouse.move(at.x - 59, at.y + 200, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await tab.boundingBox())!.width - was)).toBe(60);
    await edge.dblclick();
    await expect.poll(async () => Math.round((await tab.boundingBox())!.width - was)).toBe(0);
  });

  await test.step('it goes on in the panel under the listing, and is there again in SidTracker', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await expect(tab).toHaveCount(0);
    await page.getByRole('region', { name: 'Panels' }).getByRole('tab', { name: 'MCP', exact: true }).click();
    await expect(screen).toContainText('and-more');
    await page.getByRole('tab', { name: 'SidTracker', exact: true }).click();
    await expect(tab).toHaveCount(1);
    await expect(screen).toContainText('and-more');
  });

  await test.step('in a smaller window the lists at the sides are folded while it is open, until they are asked for', async () => {
    const size = (w: number) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 920), w);
    const list = page.locator('.trk-ins'), scenes = page.getByRole('button', { name: 'Show the arrangement' });
    await expect(list).not.toHaveClass(/folded/);
    await size(1000);
    await expect(list).toHaveClass(/folded/);
    await expect(scenes).toBeVisible();
    await expect.poll(async () => (await grid.boundingBox())!.width).toBeGreaterThan(380);
    await list.getByRole('button').first().click();
    await expect(list).not.toHaveClass(/folded/);
    await expect(scenes).toBeVisible();
    // (closed, both are as they were)
    await button.click();
    await expect(scenes).toHaveCount(0);
    await size(1480);
    await button.click();
    await expect(screen).toContainText('and-more');
    await expect(list).not.toHaveClass(/folded/);
  });

  await test.step('closed, the tracker has all of the tab and the keys', async () => {
    await button.dblclick();
    await expect(tab).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Space');
    await expect(bar.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
  });
});

test('MCP tab: Paint has the same terminal beside the picture, where one talks to the client and sees what it draws', async ({ app, page }) => {
  test.setTimeout(120_000);
  await waitForListing(page);
  await setUp(page, await freePort(), { on: true });
  await page.getByRole('tab', { name: 'Paint', exact: true }).click();
  const bar = page.getByRole('toolbar', { name: 'Paint', exact: true }), button = bar.getByRole('button', { name: 'MCP', exact: true }), tool = (name: string) => page.getByRole('radiogroup', { name: 'Tool', exact: true }).getByRole('radio', { name, exact: true });
  const tab = page.getByRole('region', { name: 'MCP terminal' }), screen = terminalOf(tab), side = page.getByRole('complementary', { name: 'Colours and layers' }), ask = page.getByRole('alertdialog', { name: 'An AI client asks to change the picture in Paint' });
  const typed = async (a: string, b: string) => { await page.keyboard.type(`Write-Output ("${a}" + "${b}")`); await page.keyboard.press('Enter'); await expect(screen).toContainText(a + b); };

  await test.step('MCP in the bar opens it at the right, and starts the client; all of Paint is there beside it', async () => {
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(tab).toHaveCount(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(screen).toContainText('ANSWER 200 True', { timeout: 30_000 });
    const [t, s, p] = [(await tab.boundingBox())!, (await side.boundingBox())!, (await page.locator('.pnt-stage').boundingBox())!];
    expect([t.x >= s.x + s.width, s.x >= p.x + p.width, t.width > 370, p.width > 400]).toEqual([true, true, true, true]);
    await shot(page, 'mcp-tab-paint');
  });

  await test.step('what is typed in it is the terminal\'s: no tool is taken, nothing opens and nothing is drawn', async () => {
    await typeIn(tab).click();
    await typed('beg', '-typed');
    for (const k of ['F1', 'Control+Shift+E', 'Alt', 'Escape']) await page.keyboard.press(k);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tool('Brush')).toBeChecked();
    await expect(bar.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  });

  await test.step('a change of the client\'s is seen beside it, and the terminal has the keys again once it is answered', async () => {
    const s = await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ url: string; token: string }> } }).kr.mcpStatus());
    const client = new Client({ name: 'tab-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
    const asked = client.callTool({ name: 'paint_draw', arguments: { steps: [{ do: 'ellipse', cx: 160, cy: 100, r: 60, fill: 7 }] } });
    await ask.getByRole('button', { name: 'Apply' }).click();
    expect((await asked).isError ?? false).toBe(false);
    await expect(bar.getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute('title', 'Undo: MCP: 1 change by tab-client 1.0 (Ctrl+Z)');
    // (what Mimir says of it is not said over the line that is typed in)
    const note = (await toast(page, /^tab-client 1\.0 made 1 change to the picture in Paint over MCP/).boundingBox())!;
    expect(note.x + note.width).toBeLessThan((await tab.boundingBox())!.x);
    await shot(page, 'mcp-tab-paint-drawn');
    await typed('next', '-words');
    // (a picture that is not saved: Paint asks, and gives the keys back to where they were too)
    const fresh = client.callTool({ name: 'paint_file', arguments: { do: 'new' } });
    await page.getByRole('dialog', { name: 'Save the picture first?' }).getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await fresh).isError).toBe(true);
    await typed('and', '-more');
    await client.close();
  });

  await test.step('it is drawn wider by its edge, and as it was with a double-click', async () => {
    const edge = page.getByRole('separator', { name: 'The width of the MCP terminal' }), was = (await tab.boundingBox())!.width, at = (await edge.boundingBox())!;
    await page.mouse.move(at.x + 1, at.y + 200);
    await page.mouse.down();
    await page.mouse.move(at.x - 59, at.y + 200, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await tab.boundingBox())!.width - was)).toBe(60);
    await edge.dblclick();
    await expect.poll(async () => Math.round((await tab.boundingBox())!.width - was)).toBe(0);
  });

  await test.step('in a smaller window the colours and layers are folded while it is open, until they are asked for', async () => {
    const size = (w: number) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 920), w), strip = page.getByRole('button', { name: 'Colours and layers' });
    await expect(strip).toHaveCount(0);
    await size(1000);
    await expect(strip).toHaveAttribute('aria-expanded', 'false');
    await expect(side).toHaveCount(0);
    await shot(page, 'mcp-tab-paint-narrow');
    await strip.click();
    await expect(side).toBeVisible();
    await expect(strip).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => (await page.locator('.pnt-stage').boundingBox())!.width).toBeGreaterThan(230);
    await strip.click();
    await expect(side).toHaveCount(0);
    await expect.poll(async () => (await page.locator('.pnt-stage').boundingBox())!.width).toBeGreaterThan(400);
    // (and in the smallest window the row over the picture has room for all its buttons)
    await size(760);
    await expect(bar.getByRole('button', { name: 'Paint\'s keys' })).toBeInViewport({ ratio: 1 });
    await expect(tab).toBeInViewport({ ratio: 1 });
    await size(1000);
    // (closed, they are there)
    await button.click();
    await expect(side).toBeVisible();
    await expect(strip).toHaveCount(0);
    await size(1480);
    await button.click();
    await expect(screen).toContainText('and-more');
  });

  await test.step('it goes on in the panel under the listing, and is there again in Paint; closed, Paint has the keys', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    await page.getByRole('region', { name: 'Panels' }).getByRole('tab', { name: 'MCP', exact: true }).click();
    await expect(screen).toContainText('and-more');
    await page.getByRole('tab', { name: 'Paint', exact: true }).click();
    await expect(tab).toHaveCount(1);
    await expect(screen).toContainText('and-more');
    await button.click();
    await expect(tab).toHaveCount(0);
    await page.keyboard.press('e');
    await expect(tool('Eraser')).toBeChecked();
    // (and from the command palette it is opened too)
    await page.keyboard.press('Control+Shift+P');
    await page.keyboard.type('terminal beside the picture');
    await page.keyboard.press('Enter');
    await expect(tab).toHaveCount(1);
    await typed('from', '-palette');
  });
});

test('MCP tab: the terminal moved to a place of another height shows its last lines and can be scrolled, on a busy computer too', async ({ page }) => {
  test.setTimeout(120_000);
  await waitForListing(page);
  // (out of view, xterm holds its drawing until the browser says that it is in view again or has time to spare. Both mostly
  // come before the next frame, and now and then after it, when the computer is busy: here they always come after it)
  await page.evaluate(() => {
    const Own = window.IntersectionObserver;
    window.IntersectionObserver = class extends Own {
      constructor(told: IntersectionObserverCallback, o?: IntersectionObserverInit) {
        let late = 0;
        super((seen, own) => { window.clearTimeout(late); if (seen[seen.length - 1].isIntersecting) late = window.setTimeout(() => told(seen, own), 200); else told(seen, own); }, o);
      }
    };
    window.requestIdleCallback = run => window.setTimeout(() => run({ didTimeout: false, timeRemaining: () => 10 }), 200);
    window.cancelIdleCallback = id => window.clearTimeout(id);
  });
  await setUp(page, await freePort(), { on: true, command: '1..24 | ForEach-Object { "row $_ of 24" }' });
  const tab = page.getByRole('region', { name: 'MCP terminal' }), screen = terminalOf(tab), rows = () => screen.locator('> div').count();
  const view = (name: string) => page.getByRole('tab', { name, exact: true }).click(), panels = page.getByRole('region', { name: 'Panels' });
  await view('SidTracker');
  await page.getByRole('toolbar', { name: 'The song' }).getByRole('button', { name: 'MCP', exact: true }).click();
  await expect(screen).toContainText('row 24 of 24', { timeout: 30_000 });
  const tall = await rows();

  await test.step('from beside the song to the panel under the listing, which has room for a few lines: the last ones', async () => {
    await view('Listing');
    await expect(tab).toHaveCount(0);
    await panels.getByRole('tab', { name: 'MCP', exact: true }).click();
    await expect.poll(rows).toBeLessThan(tall / 2);
    await expect(screen).toContainText('row 24 of 24');
    await expect(screen).not.toContainText('row 1 of 24');
  });

  await test.step('the wheel goes to the first ones and back', async () => {
    const wheel = async (by: number) => { for (let i = 0; i < 15; i++) await page.mouse.wheel(0, by); };
    await typeIn(tab).hover();
    await wheel(-120);
    await expect(screen).toContainText('row 1 of 24');
    await wheel(120);
    await expect(screen).toContainText('row 24 of 24');
  });

  await test.step('back beside the song it has all of its height, and it goes straight to the panel when its tab is the one there', async () => {
    await view('SidTracker');
    await expect.poll(rows).toBe(tall);
    await expect(screen).toContainText('row 24 of 24');
    await view('Listing');
    await expect.poll(rows).toBeLessThan(tall / 2);
    await expect(screen).toContainText('row 24 of 24');
    await expect(screen).not.toContainText('row 1 of 24');
  });
});

test.describe('an Assembler project', () => {
  test.use({ start: 'none' });

  test('MCP tab: the Assembler\'s output has the same terminal, started in the project\'s folder', async ({ workDir: work, app, page }) => {
    test.setTimeout(120_000);
    const dir = join(work, 'mcptab');
    mkdirSync(dir);
    writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart: rts\n');
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    await setUp(page, await freePort(), { on: true, command: `${CLIENT}; 'FOLDER ' + (Get-Location).Path` });
    const out = page.getByRole('tablist', { name: 'Output of the Assembler' });
    await out.getByRole('tab', { name: 'MCP', exact: true }).click();
    const tab = page.getByRole('region', { name: 'MCP terminal' });
    // (the server on: the client starts as the tab is first shown)
    await expect(tab.getByRole('status')).toHaveText('Other, connected to Mimir');
    await expect(terminalOf(tab)).toContainText('ANSWER 200 True', { timeout: 30_000 });
    await expect(terminalOf(tab)).toContainText(`FOLDER ${dir}`);
    await shot(page, 'mcp-tab-assembler');
    // keys typed in the terminal are the terminal's (the Assembler has keys of its own)
    await typeIn(tab).click();
    await page.keyboard.type('Write-Output "asm-typed"');
    await page.keyboard.press('Enter');
    await expect(terminalOf(tab)).toContainText('asm-typed');
  });
});
