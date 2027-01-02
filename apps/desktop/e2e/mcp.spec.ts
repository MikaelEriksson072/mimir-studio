/* The MCP server in the real app (spec 13.11): switched on in Settings → MCP, an AI client (the official MCP client)
 * connects with the key and reads the project in the window; a change it asks for is shown to the user first and made
 * when they say yes, one step to undo. */
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { goTo, listing, toast, waitForListing } from './helpers';

/** a port nothing listens on */
const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
/** the page's own API (the preload's window.kr), as much of it as the test uses */
interface PageApi { mcpStatus(): Promise<McpStatus>; setSettings(patch: { mcpOn?: boolean; mcpPort?: number }): Promise<unknown> }
/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
const textOf = (r: unknown): string => ((r as { content?: { text?: string }[] }).content ?? []).map(c => c.text ?? '').join('\n');

test('MCP: an AI client reads the project, and its changes are made when the user says yes', async ({ page }) => {
  await waitForListing(page);
  const port = await freePort();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const openMcpSettings = async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'MCP', exact: true }).click();
  };
  const chip = page.getByRole('button', { name: 'MCP server', exact: true });
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });

  await test.step('off as the app comes: no chip, nothing listens; Settings → MCP switches it on', async () => {
    await expect(chip).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus())).toMatchObject({ on: false, running: false, token: '' });
    await openMcpSettings();
    await expect(settings.locator('#mcp-status')).toHaveText('The server is off.');
    await expect(settings.locator('#mcp-command')).toHaveCount(0);
    await expect(settings.getByLabel('What clients may do')).toHaveValue('ask');
    await settings.getByLabel('Let AI clients on this computer connect (MCP server)').check();
    await settings.getByLabel('Port').fill(String(port));
    await expect(settings.locator('#mcp-status')).toHaveText('The server is off. Save settings makes it as set here.');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute('data-state', 'on');
  });

  const status = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
  await test.step('Settings shows where it runs and the command for a client, the key not in full', async () => {
    expect(status).toMatchObject({ on: true, running: true, port, url: `http://127.0.0.1:${port}/mcp`, access: 'ask', error: null });
    await openMcpSettings();
    await expect(settings.locator('#mcp-status')).toHaveText(`Running: clients connect at http://127.0.0.1:${port}/mcp.`);
    const command = settings.locator('#mcp-command');
    // (for every folder: without --scope user Claude Code keeps the server for the folder the command is run in)
    await expect(command).toHaveText(`claude mcp add --transport http mimir --scope user http://127.0.0.1:${port}/mcp --header "Authorization: Bearer ${status.token.slice(0, 6)}…"`);
    // what to do when the terminal has no `claude`, and the way without it
    await expect(settings.locator('#mcp-install')).toHaveText('irm https://claude.ai/install.ps1 | iex');
    await expect(settings.locator('.mcp-setup')).toContainText('The Claude app alone does not install it: run this in PowerShell, then open a new terminal.');
    await expect(settings.locator('.mcp-setup')).toContainText('for a file named .mcp.json in the folder you work in');
    await expect(command).not.toContainText(status.token);
    await shot(page, 'mcp-settings');
    await settings.getByRole('button', { name: 'Close' }).first().click();
    await expect(settings).toBeHidden();
  });

  await test.step('without the key a client is refused', async () => {
    const r = await fetch(status.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    expect(r.status).toBe(401);
  });

  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => { const r = await client.callTool({ name, arguments: args }); return { text: textOf(r), isError: !!r.isError }; };

  await test.step('the client reads the project in the window', async () => {
    // (the seven after annotate run the program and write an Assembler project: mcp-live.spec.ts)
    expect((await client.listTools()).tools.map(t => t.name)).toEqual(['project_overview', 'listing', 'blocks', 'xrefs', 'memory', 'search', 'problems', 'help', 'annotate', 'debugger_state', 'debug', 'screen', 'asm_read', 'asm_check', 'asm_write', 'build_run', 'run_script', 'library_add', 'script_blocks', 'script_block', 'tracker_song', 'tracker_sounds', 'tracker_edit', 'tracker_listen', 'tracker_play', 'tracker_file', 'paint_picture', 'paint_look', 'paint_kit', 'paint_draw', 'paint_edit', 'paint_play', 'paint_file']);
    const overview = await call('project_overview');
    expect(overview.isError).toBe(false);
    expect(overview.text).toContain('raster-demo.prg  $0801-$37ff  12287 bytes');
    expect(overview.text).toContain('Program start: $0810 (start)');
    const code = await call('listing', { from: 'start', lines: 6 });
    expect(code.text).toContain('0810  20 44 e5          jsr CLRSCR');
    expect((await call('xrefs', { address: 'sub_0866' })).text).toContain('jsr sub_0866');
    expect((await call('memory', { address: '$0801', length: 16 })).text).toMatch(/0801 {2}0b 08 0a 00 9e 32 30 36/);
    expect((await call('search', { bytes: '8d ?? d0' })).text).toMatch(/^\d+ places with 8d \?\? d0/);
    expect(await call('listing', { from: 'no_such_name' })).toMatchObject({ isError: true });
    // Mimir's manual and scripting guide
    const help = await call('help', { query: 'watchpoint' });
    expect(help.isError).toBe(false);
    expect(help.text).toMatch(/User manual, part \d+/);
  });

  await test.step('a change is shown first: Decline has the focus, and Esc declines it', async () => {
    const asked = call('annotate', { reason: 'The routine draws the screen', changes: [{ op: 'name', address: '$0866', name: 'init_screen' }, { op: 'comment', address: '$0816', text: 'no interrupts while it sets up' }, { op: 'mark', address: '$0900', type: 'bytes' }] });
    await expect(approve).toBeVisible();
    await expect(approve).toContainText('e2e-client 1.0 asks to change the project');
    await expect(approve.getByLabel('Changes', { exact: true }).getByRole('listitem')).toHaveText(['$0866 named init_screen', '$0816 commented: no interrupts while it sets up']);
    await expect(approve.getByLabel('Not possible').getByRole('listitem')).toHaveText(['change 3: give end (the address after the last byte) or length']);
    await expect(approve).toContainText('The routine draws the screen');
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    await expect(chip).toHaveAttribute('data-state', 'busy');
    await shot(page, 'mcp-approve');
    await page.keyboard.press('Escape');
    await expect(approve).toBeHidden();
    const answer = await asked;
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('The user declined the changes in Mimir: none was made');
    expect((await call('search', { text: 'init_screen' })).text).toBe('No line of the source has "init_screen".');
  });

  await test.step('Apply makes them as one step: the listing has the name, and Ctrl+Z takes it away', async () => {
    const asked = call('annotate', { changes: [{ op: 'name', address: '$0866', name: 'init_screen' }, { op: 'comment', address: '$0816', text: 'no interrupts while it sets up' }] });
    await expect(approve).toBeVisible();
    await approve.getByRole('button', { name: 'Apply' }).click();
    const answer = await asked;
    expect(answer.isError).toBe(false);
    expect(answer.text).toContain('Made 2 changes in the project, as one step the user can undo:');
    await expect(toast(page, 'e2e-client 1.0 made 2 changes over MCP')).toBeVisible();
    await goTo(page, '0866');
    await expect(listing(page).locator('.row', { hasText: 'init_screen:' }).first()).toBeVisible();
    // the client sees its own change
    expect((await call('listing', { from: 'init_screen', lines: 3 })).text).toContain('0866            init_screen:');
    expect((await call('listing', { from: '$0816', lines: 1 })).text).toMatch(/0816 {2}78 +sei +\/\/ no interrupts while it sets up/);
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', 'Undo: MCP: 2 changes by e2e-client 1.0 (Ctrl+Z)');
    await listing(page).click();
    await page.keyboard.press('Control+z');
    await expect(listing(page).locator('.row', { hasText: 'init_screen:' })).toHaveCount(0);
    await expect.poll(async () => (await call('search', { text: 'init_screen' })).text).toBe('No line of the source has "init_screen".');
  });

  await test.step('the chip opens the list of what the client asked', async () => {
    await chip.click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    await expect(activity).toContainText(`Listening at http://127.0.0.1:${port}/mcp: changes are asked about here first.`);
    const rows = activity.getByRole('table', { name: 'Calls' }).locator('tbody tr');
    await expect(rows.filter({ hasText: 'annotate: 3 changes' })).toHaveAttribute('data-state', 'declined');
    await expect(rows.filter({ hasText: 'annotate: 2 changes' })).toHaveAttribute('data-state', 'done');
    await expect(rows.filter({ hasText: 'listing: from no_such_name' })).toHaveAttribute('data-state', 'error');
    await expect(rows.filter({ hasText: 'project_overview' })).toContainText('e2e-client 1.0');
    await shot(page, 'mcp-activity');
    await activity.getByRole('button', { name: 'Settings…' }).click();
    await expect(settings.getByRole('tab', { name: 'MCP', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('Read only refuses a change without asking; Change without asking makes it at once', async () => {
    await settings.getByLabel('What clients may do').selectOption('read');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    // (saved: a call that comes while the settings are being saved is answered as they were)
    await expect(settings).toBeHidden();
    const refused = await call('annotate', { changes: [{ op: 'name', address: '$0866', name: 'init_screen' }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('let MCP clients read only');
    await expect(approve).toHaveCount(0);

    await openMcpSettings();
    await settings.getByLabel('What clients may do').selectOption('write');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
    const made = await call('annotate', { changes: [{ op: 'name', address: '$0866', name: 'init_screen' }] });
    expect(made).toMatchObject({ isError: false });
    await expect(approve).toHaveCount(0);
    await expect(toast(page, 'e2e-client 1.0 made 1 change over MCP')).toBeVisible();
    await expect(listing(page).locator('.row', { hasText: 'init_screen:' }).first()).toBeVisible();
  });

  await test.step('a new key refuses the old one, and switching it off stops the server', async () => {
    await openMcpSettings();
    const newKey = settings.getByRole('button', { name: 'New key' });
    await newKey.click();
    await settings.getByRole('button', { name: 'Click again: the old key stops working' }).click();
    await expect(settings.locator('#mcp-said')).toHaveText('A new key is made: the clients need it');
    const next = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
    expect(next.token).not.toBe(status.token);
    expect((await fetch(status.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${status.token}` }, body: '{}' })).status).toBe(401);

    await settings.getByLabel('Let AI clients on this computer connect (MCP server)').uncheck();
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(chip).toHaveCount(0);
    await expect.poll(() => fetch(status.url, { method: 'POST', body: '{}' }).then(r => r.status, () => 'closed')).toBe('closed');
  });
  await client.close().catch(() => undefined);
});

test.describe('the start screen', () => {
  test.use({ start: 'none' });

  test('MCP: with the start screen shown a client is told that no project is open', async ({ page }) => {
  const port = await freePort();
  const status = await page.evaluate(async (p) => { await (window as unknown as { kr: PageApi }).kr.setSettings({ mcpOn: true, mcpPort: p }); return (window as unknown as { kr: PageApi }).kr.mcpStatus(); }, port);
  expect(status).toMatchObject({ running: true, port });
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const r = await client.callTool({ name: 'project_overview', arguments: {} });
  expect(r.isError).toBe(true);
  expect(textOf(r)).toContain('No project is open in Mimir: its start screen is shown');
  // SidTracker needs none either, but is opened by the user
  const song = await client.callTool({ name: 'tracker_song', arguments: {} });
  expect(song.isError).toBe(true);
  expect(textOf(song)).toContain('Ask the user to press SidTracker there (it needs no project)');
  // the manual needs no project
  expect(textOf(await client.callTool({ name: 'help', arguments: { query: 'start screen' } }))).toContain('User manual');
  await client.close();
  });
});
