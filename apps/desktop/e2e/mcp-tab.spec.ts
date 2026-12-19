/* The MCP tab in the real app (spec 13.11, MCP-fliken): a terminal under the listing and under the Assembler's code,
 * with the AI client of Settings → MCP started in it, in the project's folder and connected to Mimir's MCP server. The
 * client here is Other with a PowerShell command of the test's own that calls the server as a client does (with the
 * address and key the tab gives it), so the test needs no AI client installed and reaches no AI service. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stubDialogs, waitForListing } from './helpers';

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
