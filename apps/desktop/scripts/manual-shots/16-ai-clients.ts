/* The pictures of docs/manual/16-ai-clients.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its
 * name is its file in docs/manual/images, and its markers are numbered as the list under the picture is
 * (test/manual.test.ts counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call).
 * The MCP server is on in the profile's settings; the client is the official MCP client, calling as an assistant would. */
import type { Locator, Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { type Shot } from '../manual-shots';

const settings = (page: Page): Locator => page.getByRole('dialog', { name: 'Settings' });
const approve = (page: Page): Locator => page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });
const activity = (page: Page): Locator => page.getByRole('dialog', { name: 'MCP: what AI clients asked' });

/** a client connected to the app's server, named as Claude Code names itself */
async function connect(page: Page): Promise<Client> {
  const s = await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ url: string; token: string }> } }).kr.mcpStatus());
  const client = new Client({ name: 'claude-code', version: '2.1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
  return client;
}
const CHANGES = {
  reason: 'The loop at $0862 waits for the space bar, and setup_screen draws the frame round the logo',
  changes: [
    { op: 'name', address: '$0862', name: 'wait_space' },
    { op: 'comment', address: '$0862', text: 'wait until space is pressed' },
    { op: 'block_comment', address: 'setup_screen', text: 'Clears the screen and draws the logo\'s frame' },
    { op: 'name', address: '$0810', name: 'irq_top' },
  ],
};

export const SHOTS: Shot[] = [
  {
    name: 'mcp-settings',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings(page).getByRole('tab', { name: 'MCP', exact: true }).click();
      await settings(page).locator('#mcp-command').waitFor();
    },
    area: page => settings(page),
    callouts: [
      page => settings(page).getByLabel('Let AI clients on this computer connect (MCP server)'),
      page => settings(page).getByLabel('What clients may do'),
      page => settings(page).getByLabel('Port'),
      { at: page => settings(page).locator('#mcp-status'), place: 'left' },
      { at: page => settings(page).locator('#mcp-command'), place: 'left' },
      { at: page => settings(page).locator('#mcp-install'), place: 'left' },
      page => settings(page).getByRole('button', { name: 'Copy as JSON' }),
      page => settings(page).getByRole('button', { name: 'New key' }),
    ],
  },
  {
    name: 'mcp-approve',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'annotate', arguments: CHANGES }).catch(() => undefined);
      await approve(page).waitFor();
    },
    area: page => approve(page),
    callouts: [
      { at: page => approve(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approve(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approve(page).getByLabel('Changes', { exact: true }), place: 'left' },
      { at: page => approve(page).getByLabel('Not possible'), place: 'left' },
      page => approve(page).getByRole('button', { name: 'Decline' }),
      page => approve(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-activity',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
      await call('project_overview');
      await call('listing', { from: 'start', lines: 60 });
      await call('xrefs', { address: 'setup_screen' });
      await call('search', { bytes: 'a9 ?? 8d 20 d0' });
      await call('memory', { address: '$c000' });
      const asked = call('annotate', CHANGES);
      await approve(page).waitFor();
      await approve(page).getByRole('button', { name: 'Apply' }).click();
      await asked;
      await call('listing', { from: 'wait_space', lines: 20 });
      await client.close();
      await page.getByRole('button', { name: 'MCP server', exact: true }).click();
      await activity(page).waitFor();
    },
    area: page => [page.getByRole('button', { name: 'MCP server', exact: true }), activity(page)],
    callouts: [
      { at: page => page.getByRole('button', { name: 'MCP server', exact: true }), place: 'left' },
      { at: page => activity(page).getByRole('status'), place: 'left' },
      { at: page => activity(page).locator('tbody tr').filter({ hasText: 'annotate' }), place: 'left' },
      { at: page => activity(page).locator('tbody tr').filter({ hasText: 'memory' }), place: 'left' },
      page => activity(page).getByRole('button', { name: 'Settings…' }),
    ],
  },
];
