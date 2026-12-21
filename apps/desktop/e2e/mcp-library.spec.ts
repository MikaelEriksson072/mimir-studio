/* library_add, the MCP tool that adds to the library, in the real app (spec 13.11): an AI client (the official MCP
 * client) asks for the showcase's music and graphics to be put in the library; they are shown to the user first, drawn
 * as they will be kept, and added as files when the user says yes; what the library has is not added again; a client
 * that may change without asking adds at once, and one that is to read only adds nothing. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { toast, waitForListing } from './helpers';

/** a port nothing listens on */
const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
interface PageApi { mcpStatus(): Promise<McpStatus> }
/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
interface Content { type: string; text?: string }
/** the files of one of the library's folders (none: the folder is not made yet) */
const filesIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

test('MCP: an AI client adds the program\'s music and graphics to the library; they are shown first, and what the library has is not added again', async ({ page, userData }) => {
  test.setTimeout(180_000);
  const lib = join(userData, 'library');
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  const port = await freePort();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const access = async (to: 'read' | 'ask' | 'write', on = false) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'MCP', exact: true }).click();
    if (on) { await settings.getByLabel('Let AI clients on this computer connect (MCP server)').check(); await settings.getByLabel('Port').fill(String(port)); }
    await settings.getByLabel('What clients may do').selectOption(to);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  await access('ask', true);
  await expect(page.getByRole('button', { name: 'MCP server', exact: true })).toHaveAttribute('data-state', 'on');
  const status = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }), content = (r.content ?? []) as Content[];
    return { text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'), isError: !!r.isError };
  };
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to add to the library' });
  const ITEMS = [
    { address: '$1800', name: 'Showcase tune', author: 'Mimir' },
    { address: 'spr_2000' },
    { address: '$2800', kind: 'chars', length: 512, name: 'letters' },
    { address: '$4000' },
  ];
  const TUNE = 'mimir-showcase - Showcase tune ($1800-$19cc).sid', SPRITES = 'mimir-showcase - spr_2000 ($2000-$20ff).spr', CHARS = 'mimir-showcase - letters ($2800-$29ff).64c', PICTURE = 'mimir-showcase - bitmap_4000 ($4000-$5f3f).kla';

  await test.step('the tool is listed, as one that is not read-only', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(20);
    const t = tools.find(x => x.name === 'library_add')!;
    expect(t.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(Object.keys((t.inputSchema as { properties: object }).properties)).toEqual(['items', 'reason']);
  });

  await test.step('the files are shown to the user, drawn as the library will keep them; declined, nothing is added', async () => {
    const asked = call('library_add', { items: [...ITEMS, { address: '$0810' }], reason: 'The demo\'s music and graphics, to use in other projects' });
    await expect(approve).toBeVisible();
    await expect(approve).toContainText('e2e-client 1.0 asks to add to the library');
    await expect(approve).toContainText('asks to add 4 files to your library');
    await expect(approve.locator('q')).toHaveText('The demo\'s music and graphics, to use in other projects');
    const rows = approve.getByRole('list', { name: 'Files to add' }).getByRole('listitem');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toHaveText('SIDs: Showcase tune (PSID, $1800-$19cc)');
    await expect(rows.nth(1)).toHaveText('Sprites: spr_2000 (4 sprites, multicolour, $2000-$20ff)');
    await expect(rows.nth(2)).toContainText('Chars: letters (64 characters');
    await expect(rows.nth(3)).toContainText('Bitmaps: bitmap_4000 (multicolour bitmap, Koala Painter, $4000-$5f3f; ');
    // the sprites, the characters and the picture are drawn; the tune has its sign
    await expect(approve.getByRole('img')).toHaveCount(3);
    await expect(approve.getByRole('img', { name: 'bitmap_4000 as it goes in the library' })).toBeVisible();
    await expect(approve.getByRole('list', { name: 'Not added' }).getByRole('listitem')).toHaveText([/^item 5: \$0810 is in a code block/]);
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    await shot(page, 'mcp-library-approve');
    await approve.getByRole('button', { name: 'Decline' }).click();
    const r = await asked;
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^The user declined it in Mimir: nothing was added to the library\./);
    expect(r.text).toContain('What was asked for:\n- item 1: SIDs: Showcase tune (PSID, $1800-$19cc)');
    expect(filesIn(join(lib, 'SIDs'))).toEqual([]);
  });

  await test.step('applied, the files are in the library\'s folders, named after where they were taken from', async () => {
    const asked = call('library_add', { items: ITEMS, reason: 'Again' });
    await expect(approve).toBeVisible();
    await approve.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(approve).toBeHidden();
    const r = await asked;
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('Added 4 files to the library:');
    expect(r.text).toContain(`- item 1: SIDs\\${TUNE}  (SIDs: Showcase tune (PSID, $1800-$19cc))`);
    expect(r.text).toContain(`- item 2: Sprites\\${SPRITES}`);
    expect(r.text).toContain(`- item 3: Chars\\${CHARS}`);
    expect(r.text).toContain(`- item 4: Bitmaps\\${PICTURE}`);
    expect(r.text).toMatch(/Nothing of the project was changed\.$/);
    await expect(toast(page, /^e2e-client 1\.0 added 4 files to the library over MCP: /)).toBeVisible();
    expect(filesIn(join(lib, 'SIDs'))).toEqual([TUNE]);
    expect(filesIn(join(lib, 'Sprites'))).toEqual([SPRITES]);
    expect(filesIn(join(lib, 'Chars'))).toEqual([CHARS]);
    expect(filesIn(join(lib, 'Bitmaps'))).toEqual([PICTURE]);
    // the .sid has the name and the author the client gave; the sprites are the program's four; the picture is a Koala file
    const sid = readFileSync(join(lib, 'SIDs', TUNE));
    expect(sid.subarray(0, 4).toString('latin1')).toBe('PSID');
    expect(sid.subarray(0x16, 0x16 + 13).toString('latin1')).toBe('Showcase tune');
    expect(sid.subarray(0x36, 0x36 + 5).toString('latin1')).toBe('Mimir');
    expect(readFileSync(join(lib, 'Sprites', SPRITES))).toHaveLength(256);
    expect(readFileSync(join(lib, 'Chars', CHARS))).toHaveLength(514);
    expect(readFileSync(join(lib, 'Bitmaps', PICTURE))).toHaveLength(10003);
    // and the Library tab has them
    await page.getByRole('tab', { name: 'Library', exact: true }).click();
    await expect(page.locator('.lib-card')).toHaveCount(4);
    await shot(page, 'mcp-library-tab');
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
  });

  await test.step('what the library has is not added again, and is not asked about; asked for again, it gets another file name', async () => {
    const r = await call('library_add', { items: [{ address: '$2000' }, { address: '$1800', name: 'Another name' }] });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('Nothing was added to the library:');
    expect(r.text).toContain(`item 1: Sprites: spr_2000 (4 sprites, multicolour, $2000-$20ff): the library has these bytes already, as Sprites\\${SPRITES} (again: true adds them once more)`);
    // (a tune is the same tune under another name)
    expect(r.text).toContain(`the library has these bytes already, as SIDs\\${TUNE}`);
    await expect(approve).toBeHidden();
    const asked = call('library_add', { items: [{ address: '$2000', again: true }] });
    await expect(approve).toBeVisible();
    await approve.getByRole('button', { name: 'Add', exact: true }).click();
    const again = await asked;
    expect(again.isError, again.text).toBe(false);
    expect(filesIn(join(lib, 'Sprites'))).toHaveLength(2);
  });

  await test.step('what cannot be added is said, and nothing is asked', async () => {
    const r = await call('library_add', { items: [{ address: '$0810' }, { address: '$2000', kind: 'sprites', length: 100 }, { address: '$7000', kind: 'chars', length: 8 }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^Nothing was added to the library:\n- item 1: \$0810 is in a code block/);
    expect(r.text).toContain('- item 2: sprites are 64 bytes each: 100 bytes is not whole sprites');
    expect(r.text).toContain('- item 3: $7000-$7007: no file of the program has a byte at $7000');
    await expect(approve).toBeHidden();
  });

  await test.step('a client that changes without asking adds at once; one that is to read only adds nothing', async () => {
    await access('write');
    const r = await call('library_add', { items: [{ address: '$2000', kind: 'sprites', length: 64, name: 'first sprite', multicolor: false }] });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('Added 1 file to the library:\n- item 1: Sprites\\mimir-showcase - first sprite ($2000-$203f).spr  (Sprites: first sprite (1 sprite, $2000-$203f))');
    expect(filesIn(join(lib, 'Sprites'))).toHaveLength(3);
    await access('read');
    const no = await call('library_add', { items: [{ address: '$2040', kind: 'sprites', length: 64 }] });
    expect(no.isError).toBe(true);
    expect(no.text).toMatch(/^Mimir is set to let MCP clients read only/);
    expect(filesIn(join(lib, 'Sprites'))).toHaveLength(3);
  });

  await test.step('the activity window has the calls', async () => {
    await page.getByRole('button', { name: 'MCP server', exact: true }).click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    const rows = activity.getByRole('table', { name: 'Calls' }).locator('tbody tr');
    await expect(rows.first()).toContainText('library_add: 1 item');
    await expect(rows.first()).toHaveAttribute('data-state', 'error');
    await expect(rows.filter({ hasText: 'library_add: 5 items' })).toHaveAttribute('data-state', 'declined');
    await activity.getByText('Close', { exact: true }).click();
  });
  await client.close();
});
