/* script_blocks and script_block, the MCP tools for an Assembler project's script blocks, in the real app (spec 13.11):
 * an AI client (the official MCP client) reads the scripts a block can call and what one takes, with its alternatives;
 * asks for a block of a template in a source, which Mimir runs and shows the user first (the lines its script gave);
 * applied, the block is in the source and the template is the project's script; then it changes an input, puts a
 * second script after the first (in series), and asks for a table from a script of the library. A client that may
 * change without asking writes at once, and one that is to read only runs nothing. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { stubDialogs } from './helpers';

test.use({ start: 'none' });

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

/** a script of the library: a table of steps, with inputs that are one of a few */
const PICK = [
  '// @about A table of steps: so many values, so far apart',
  '// @in  mirror: bool = false                      // the table the other way round',
  '// @in  how:    text of over|cut|after = "over"   // how it is joined: over (as it is) or after (a 0 after it)',
  '// @in  step:   byte of 1|2|4|8 = 2               // how far apart the values are',
  '// @in  count:  byte = 4                          // how many values',
  '// @out table:  byte[] table                      // the values',
  'const { mirror, how, step, count } = block.inputs;',
  'let t = Array.from({ length: count }, (_, i) => i * step);',
  'if (mirror) t.reverse();',
  'if (how === "after") t.push(0);',
  'block.output("table", t);',
  'print(t.length + " values");',
  '',
].join('\n');
const SOURCE = ['BasicUpstart2(start)', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        ldx steps', '        rts', '', '* = $2000 "sprites"', 'after:  .byte $aa', ''].join('\n');

test('MCP: an AI client reads the scripts a block can call, puts a script block of a template in a source (run by Mimir, shown to the user first), changes its input, puts a second script after it in series, and makes a table with a script of the library', async ({ workDir: work, userData, app, page }) => {
  test.setTimeout(240_000);
  const dir = join(work, 'mcpblocks');
  mkdirSync(dir);
  const file = join(dir, 'main.asm');
  writeFileSync(file, SOURCE);
  mkdirSync(join(userData, 'library', 'Scripts'), { recursive: true });
  writeFileSync(join(userData, 'library', 'Scripts', 'pick.js'), PICK);
  await page.getByRole('button', { name: 'Assembler…' }).click();
  await stubDialogs(app, { open: [dir] });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('.scr-editor .view-lines').waitFor();
  const disk = () => readFileSync(file, 'utf8');
  const flat = () => disk().replace(/ +/g, ' ');
  const lineOf = (re: RegExp) => disk().split(/\r?\n/).findIndex(l => re.test(l)) + 1;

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
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });
  const said = approve.getByLabel('The script block');

  await test.step('the two tools are listed: one that reads, one that is not read-only', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(20);
    expect(tools.find(t => t.name === 'script_blocks')!.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools.find(t => t.name === 'script_block')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });

  await test.step('script_blocks: no block yet; the library\'s script and the templates; what a script takes, with its alternatives', async () => {
    const list = await call('script_blocks');
    expect(list.isError, list.text).toBe(false);
    expect(list.text).toContain('The sources have no script block yet (script_block puts one in).');
    expect(list.text).toContain('Scripts of the script library (1):\n- pick (JavaScript): A table of steps: so many values, so far apart · gives table: byte[] table');
    expect(list.text).toContain('- anim_star (JavaScript and Python): Sprite animation: spinning star · gives sprites: sprite[], count: number');
    const sprites = await call('script_blocks', { gives: 'sprite' });
    expect(sprites.text).toContain('- anim_invert (JavaScript and Python)');
    expect(sprites.text).not.toContain('- pick ');
    const star = await call('script_blocks', { script: 'anim_star' });
    expect(star.text).toContain('anim_star · JavaScript · a template (Sprite animation: spinning star), also in Python: a copy is added to the project when a block calls it');
    expect(star.text).toContain('- filled: bool = true · one of true, false');
    expect(star.text).toContain('- join: text of over|cut|after = "over" · one of "over", "cut", "after"');
    expect((await call('script_blocks', { script: 'pick' })).text).toContain('- step: byte of 1|2|4|8 = 2 · one of 1, 2, 4, 8 · how far apart the values are');
  });

  await test.step('script_block: a block of the star template is run and shown first; Esc declines, and nothing is written or added', async () => {
    const asked = call('script_block', { file: 'main.asm', line: 8, script: 'anim_star', inputs: { frames: 4, filled: false }, outputs: { sprites: 'ship', count: 'ship_count' }, reason: 'A turning star for sprite 0' });
    await expect(approve).toBeVisible({ timeout: 30_000 });
    await expect(approve).toContainText('e2e-client 1.0 asks to change the project\'s files');
    await expect(approve).toContainText('asks to put a script block in main.asm. Mimir has run its script, and the lines below are what it gave.');
    await expect(approve.locator('q')).toHaveText('A turning star for sprite 0');
    await expect(said).toContainText('Script block: anim_star (a new block)');
    await expect(said).toContainText(/It writes: ship \(4 sprites, 256 bytes\), ship_count/);
    await expect(said).toContainText('Added to the project\'s scripts with it: anim_star (a copy of the template)');
    const diff = approve.getByLabel('Changes to main.asm');
    await expect(diff.locator('.mcp-add').first()).toContainText('// @script anim_star');
    await expect(diff.locator('.mcp-del')).toHaveCount(0);
    // (the code names a table that is not there yet: said before anything is written)
    await expect(approve.locator('#mcp-write-check')).toHaveText('With the changes the sources do not assemble (they did not before either): main.asm:4 Unknown symbol "steps"');
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    await shot(page, 'mcp-approve-block');
    await page.keyboard.press('Escape');
    const answer = await asked;
    expect(answer).toMatchObject({ isError: true, text: expect.stringContaining('The user declined the block in Mimir: nothing was written.') });
    expect(disk()).not.toContain('@script');
    expect((await call('script_blocks')).text).not.toContain('Scripts of the project a block can call');
  });

  await test.step('Apply writes the block: its lines are in the source, the template is the project\'s script, and the program assembles', async () => {
    const asked = call('script_block', { file: 'main.asm', line: 8, script: 'anim_star', inputs: { frames: 4, filled: false }, outputs: { sprites: 'ship', count: 'ship_count' } });
    await expect(approve).toBeVisible({ timeout: 30_000 });
    await approve.getByRole('button', { name: 'Apply' }).click();
    const answer = await asked;
    expect(answer.isError, answer.text).toBe(false);
    expect(answer.text).toMatch(/^Put in the script block anim_star in main\.asm \(the user can undo it in the editor with Ctrl\+Z\):\n- main\.asm: \d+ lines put in\nIt writes: ship \(4 sprites, 256 bytes\), ship_count/);
    expect(answer.text).toContain('Added to the project\'s scripts: anim_star (a copy of the template).');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 4\n// @in filled = false\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    expect(disk()).toContain('// @block sprite');
    expect(disk()).toMatch(/\n\.const ship_count = \$04 /);
    const list = await call('script_blocks');
    expect(list.text).toMatch(/Script blocks in the sources \(1\):\n- main\.asm lines \d+–\d+: anim_star · not known \(the program does not assemble: [^\n]*\)\n {4}inputs: frames = 4; filled = false\n {4}outputs: sprites = ship, count = ship_count/);
    expect(list.text).toContain('Scripts of the project a block can call (1):\n- anim_star (JavaScript)');
    // (the block is the editor's: its row in Scripts in the code)
    await expect(page.locator('.scr-editor .view-lines')).toContainText('@script anim_star');
  });

  await test.step('Change without asking: an input of the block changed and a second script put after it, in series; the template is added, the sprites go on to it', async () => {
    await access('write');
    const at = lineOf(/@script anim_star/);
    const answer = await call('script_block', { file: 'main.asm', line: at + 1, inputs: { frames: 8, filled: null }, then: [{ script: 'anim_invert', inputs: { mask: '$f0' } }] });
    expect(answer.isError, answer.text).toBe(false);
    expect(answer.text).toMatch(/^Updated the script block anim_star → anim_invert in main\.asm/);
    expect(answer.text).toContain('It writes: ship (8 sprites, 512 bytes), ship_count');
    expect(answer.text).toContain('Added to the project\'s scripts: anim_invert (a copy of the template).');
    await expect.poll(flat).toContain('\n// @script anim_star\n// @in frames = 8\n// @then anim_invert\n// @in source <- sprites\n// @in mask = $f0\n// @out sprites = ship\n// @out count = ship_count\n// @generated ');
    expect(disk()).toMatch(/\n\.const ship_count = \$08 /);
    // run again as it is: nothing to write
    const again = await call('script_block', { file: 'main.asm', line: lineOf(/@script anim_star/) });
    expect(again.isError, again.text).toBe(false);
    expect(again.text).toMatch(/^The script block anim_star → anim_invert \(main\.asm line \d+\) is as its scripts and inputs make it: nothing changed\./);
  });

  await test.step('a table from the library\'s script, its alternatives given as the source writes them; a value that does not fit writes nothing', async () => {
    const bad = await call('script_block', { file: 'main.asm', line: lineOf(/^after:/) + 1, script: 'pick', inputs: { count: 300 }, outputs: { table: 'steps' } });
    expect(bad).toMatchObject({ isError: true, text: expect.stringMatching(/^The script block pick was not written: .*count/) });
    expect(disk()).not.toContain('@script pick');
    expect((await call('script_block', { file: 'main.asm', line: 1, script: 'pick', inputs: { speed: 2 } })).text).toContain('inputs: the script pick has no input "speed" (it has mirror, how, step, count)');
    const answer = await call('script_block', { file: 'main.asm', line: lineOf(/^after:/) + 1, script: 'pick', inputs: { step: 8, how: '"after"', mirror: true }, outputs: { table: 'steps' } });
    expect(answer.isError, answer.text).toBe(false);
    expect(answer.text).toMatch(/^Put in the script block pick in main\.asm/);
    expect(answer.text).toContain('The scripts printed:\n  5 values');
    expect(answer.text).toContain('With the changes the sources assemble (they did not before).');
    await expect.poll(flat).toContain('\n// @script pick\n// @in mirror = true\n// @in how = "after"\n// @in step = 8\n// @out table = steps\n// @generated ');
    expect(disk()).toContain('        .byte $18, $10, $08, $00, $00\n');
    await expect(page.locator('.scr-check')).toContainText('Ready', { timeout: 20_000 });
    await shot(page, 'mcp-blocks-written');
  });

  await test.step('Read only: the blocks are read, and nothing is run or written', async () => {
    await access('read');
    // (the program assembles now: both blocks are as their scripts make them)
    expect((await call('script_blocks')).text).toMatch(/Script blocks in the sources \(2\):\n- main\.asm lines \d+–\d+: anim_star → anim_invert · as its script and inputs make it\n[^]*\n- main\.asm lines \d+–\d+: pick · as its script and inputs make it\n/);
    const before = disk();
    const no = await call('script_block', { file: 'main.asm', line: lineOf(/@script pick/), inputs: { step: 1 } });
    expect(no).toMatchObject({ isError: true, text: expect.stringContaining('read only') });
    expect(disk()).toBe(before);
  });

  await test.step('the list of what the client asked says what each call was', async () => {
    await page.getByRole('button', { name: 'MCP server', exact: true }).click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    await expect(activity).toContainText('script_block: anim_star at main.asm line 8');
    await expect(activity).toContainText('script_block: the block at main.asm line');
    await expect(activity).toContainText('script_block: pick at main.asm line');
    await expect(activity).toContainText('script_blocks: script anim_star');
    await activity.getByRole('button', { name: 'Close' }).first().click();
  });
  await client.close().catch(() => undefined);
});
