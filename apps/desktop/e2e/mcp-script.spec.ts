/* run_script, the MCP tool that runs a client's script, in the real app (spec 13.11, step 3): an AI client (the
 * official MCP client) runs JavaScript and Python with the script API over the open program; a run changes nothing
 * unless asked to, the changes it comes to are shown to the user first, and made as one step; a run that takes too
 * long is stopped, and so is one the user stops; a client that is to read only runs none. */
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

test('MCP: an AI client runs scripts with the script API; a run changes nothing unless asked to, and its changes are shown first', async ({ page }) => {
  test.setTimeout(240_000);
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
  const chip = page.getByRole('button', { name: 'MCP server', exact: true });
  await expect(chip).toHaveAttribute('data-state', 'on');
  const status = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }), content = (r.content ?? []) as Content[];
    return { text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'), isError: !!r.isError };
  };
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });
  const bytesAt0810 = async () => /\n0810 {2}((?:[0-9a-f]{2} ){3})/.exec((await call('memory', { address: '$0810', length: 3 })).text)?.[1].trim();
  const CHANGE = 'const at = addr("start");\nmem[at] = 0xea; mem[at + 1] = 0xea; mem[at + 2] = 0xea;\nname(0x0866, "init_screen");\nprint("patched", hex(at, 4));';

  await test.step('the tool is listed, as one that is not read-only', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(18);
    const t = tools.find(x => x.name === 'run_script')!;
    expect(t.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(Object.keys((t.inputSchema as { properties: object }).properties)).toEqual(['code', 'language', 'apply', 'reason', 'name', 'seconds']);
  });

  await test.step('a JavaScript script reads the program with the script API and answers with what it printed', async () => {
    const r = await call('run_script', { code: 'print(hex(addr("start"), 4), files.length);\nprint(typeof sindri.unpack, typeof brokkr.crunch, typeof cpu.call);\nprint("windows:", gui.available);' });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toMatch(/^The JavaScript script ran in safe mode \(\d+(\.\d)? m?s\)\. Ran to its end\./);
    expect(r.text).toContain('It printed (3 lines):\n$0810 1\nfunction function function\nwindows: false');
    expect(r.text).toMatch(/\n\nNothing was changed\.$/);
    // an error of the script's is the answer's, with its line
    const bad = await call('run_script', { code: 'print("one");\nnoSuchThing();' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/Stopped with an error on line 2: .*noSuchThing/);
    expect(bad.text).toContain('It printed (1 line):\none');
    // and what cannot be run is said at once
    expect(await call('run_script', { code: 'print(1)', language: 'lua' })).toMatchObject({ isError: true, text: expect.stringContaining('language must be equal to one of the allowed values') });
    expect(await call('run_script', { code: 'print(1)', name: '../evil' })).toMatchObject({ isError: true, text: 'name: letters, digits and _, starting with a letter, at most 32' });
  });

  await test.step('safe mode: what a run would change is listed, and nothing is changed', async () => {
    const before = await bytesAt0810();
    expect(before).toBe('20 44 e5');
    const r = await call('run_script', { code: CHANGE });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('It printed (1 line):\npatched $0810');
    expect(r.text).toMatch(/What the run would change in the project \(2 changes\):\n- \$0810-\$0812 \(3 bytes\): 20 44 e5 → ea ea ea {2}\(patch "mcp"\)\n- \$0866 named init_screen/);
    expect(r.text).toMatch(/Nothing was changed\. Call run_script again with the same code and apply true to have the 2 changes made\.$/);
    expect(await bytesAt0810()).toBe(before);
    expect((await call('search', { text: 'init_screen' })).text).toBe('No line of the source has "init_screen".');
    await expect(approve).toBeHidden();
    // what a script asks the app to do is listed, never done
    const asks = await call('run_script', { code: 'const d = disks.create("d64", { name: "WORK" }); d.add("PART", new Uint8Array([1, 8, 0x60])); d.mount();' });
    expect(asks.isError, asks.text).toBe(false);
    expect(asks.text).toMatch(/Asked of the app and not done from here \(1; [^)]*\):\n- a disk's mount\(\): .* mounted \(a D64, 1 file/);
  });

  await test.step('apply: the dialog shows the changes, the reason and the script; Esc declines and nothing is changed', async () => {
    const asked = call('run_script', { code: CHANGE, apply: true, reason: 'Take the screen clear out to see the start', name: 'no_clear' });
    await expect(approve).toBeVisible();
    await expect(approve).toContainText('e2e-client 1.0 asks to change the project with a script');
    await expect(approve).toContainText('ran a JavaScript script in safe mode and asks for the 2 changes its run came to');
    await expect(approve.getByLabel('Changes', { exact: true }).getByRole('listitem')).toHaveText([/^\$0810-\$0812 \(3 bytes\): 20 44 e5 → ea ea ea {2}\(patch "no_clear"\)$/, '$0866 named init_screen']);
    await expect(approve).toContainText('Take the screen clear out to see the start');
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    await approve.getByText('The script (4 lines)').click();
    await expect(approve.getByLabel('The script')).toHaveText(CHANGE);
    await expect(chip).toHaveAttribute('data-state', 'busy');
    await shot(page, 'mcp-approve-script');
    await page.keyboard.press('Escape');
    await expect(approve).toBeHidden();
    const answer = await asked;
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('The user declined the changes in Mimir: none was made');
    expect(answer.text).toContain('It printed (1 line):\npatched $0810');
    expect(await bytesAt0810()).toBe('20 44 e5');
  });

  await test.step('Apply makes them as one step: the bytes, the patch and the name; Ctrl+Z takes them all away', async () => {
    const asked = call('run_script', { code: CHANGE, apply: true, name: 'no_clear' });
    await expect(approve).toBeVisible();
    await approve.getByRole('button', { name: 'Apply' }).click();
    await expect(approve).toBeHidden();
    const answer = await asked;
    expect(answer.isError, answer.text).toBe(false);
    expect(answer.text).toMatch(/^The JavaScript script ran \(/);
    expect(answer.text).toContain('Made in the project, as one step the user can undo (2 changes):');
    await expect(toast(page, 'e2e-client 1.0 made 2 changes with a script over MCP: Ctrl+Z undoes them')).toBeVisible();
    expect(await bytesAt0810()).toBe('ea ea ea');
    expect((await call('search', { text: 'init_screen' })).text).toContain('init_screen');
    await page.getByLabel('Disassembly listing').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(bytesAt0810).toBe('20 44 e5');
    expect((await call('search', { text: 'init_screen' })).text).toBe('No line of the source has "init_screen".');
  });

  await test.step('a Python script has the same API', async () => {
    const r = await call('run_script', { language: 'python', seconds: 180, code: 'import mimir\nprint(len(files), mem[0x0810])\nprint(mimir.hex(addr("start"), 4))' });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toMatch(/^The Python script ran in safe mode /);
    expect(r.text).toContain('It printed (2 lines):\n1 32\n$0810');
  });

  await test.step('a run that takes too long is stopped, and the next one runs', async () => {
    const r = await call('run_script', { code: 'while (true) {}', seconds: 1 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^The script ran longer than 1 second and was stopped: nothing was changed\./);
    expect((await call('run_script', { code: 'print(6 * 7)' })).text).toContain('It printed (1 line):\n42');
  });

  await test.step('the list of what the client asked has the runs, and Stop there ends one that is going on', async () => {
    const going = call('run_script', { code: 'while (true) {}', seconds: 120 });
    await chip.click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    const rows = activity.getByLabel('Calls').locator('tbody tr');
    await expect(rows.first()).toContainText('run_script: JavaScript, 1 line, safe mode');
    await expect(rows.first()).toHaveAttribute('data-state', 'running');
    await rows.first().getByRole('button', { name: 'Stop' }).click();
    const r = await going;
    expect(r).toEqual({ isError: true, text: 'The script was stopped in Mimir before it ended: nothing was changed.' });
    await expect(rows.first()).toHaveAttribute('data-state', 'error');
    await expect(rows.first().getByRole('button', { name: 'Stop' })).toHaveCount(0);
    await expect(activity.getByLabel('Calls')).toContainText('run_script: JavaScript, 4 lines, its changes made');
    await activity.getByText('Close', { exact: true }).click();
    await expect(activity).toBeHidden();
  });

  await test.step('Change without asking makes a run\'s changes at once; Read only runs no script', async () => {
    await access('write');
    const made = await call('run_script', { code: 'note(0x0816, "set by a script");', apply: true });
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('Made in the project, as one step the user can undo (1 change):\n- $0816 commented: set by a script');
    await expect(approve).toBeHidden();
    expect((await call('listing', { from: '$0816', lines: 1 })).text).toMatch(/0816 {2}78 +sei +\/\/ set by a script/);
    await access('read');
    const refused = await call('run_script', { code: 'print(1)' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('Mimir is set to let MCP clients read only');
    // (the tools that read still answer)
    expect((await call('listing', { from: '$0816', lines: 1 })).isError).toBe(false);
  });
  await client.close().catch(() => undefined);
});
