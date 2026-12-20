/* The MCP tools that run the program and work on an Assembler project's files, in the real app (spec 13.11, step 2):
 * an AI client (the official MCP client) starts Mimir's debugger, steps, sets a breakpoint, reads the registers and
 * the C64's screen with its picture, and builds and runs the project; in an Assembler project it reads and checks the
 * files and changes them, shown to the user first. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { stubDialogs, toast, waitForListing } from './helpers';

/** a port nothing listens on */
const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
interface PageApi { mcpStatus(): Promise<McpStatus>; getSettings(): Promise<{ kickJar: string }> }
/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
interface Content { type: string; text?: string; data?: string; mimeType?: string }
const vice = 'C:\\C64\\VICE';
const romsFound = () => !!process.env.C64_ROMS || (() => { try { return readdirSync(vice).some(d => existsSync(join(vice, d, 'C64'))); } catch { return false; } })();

/** Settings → MCP as the test wants it (the server on at a free port the first time), and a client connected */
async function withMcp(page: Page) {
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
  expect(status).toMatchObject({ running: true, port });
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }), content = (r.content ?? []) as Content[];
    return { text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'), isError: !!r.isError, image: content.find(c => c.type === 'image') ?? null };
  };
  return { client, call, access };
}

test('MCP: an AI client runs the program in Mimir\'s debugger, reads its registers and the C64\'s screen, and builds and runs it', async ({ page }) => {
  test.skip(!romsFound(), 'needs VICE\'s ROMs');
  test.setTimeout(180_000);
  await waitForListing(page);
  const { client, call, access } = await withMcp(page);
  const pcRow = page.getByLabel('Disassembly listing').locator('.row.at-pc');

  await test.step('the debugger is off, and the tools of an Assembler project say this is none', async () => {
    const off = await call('debugger_state');
    expect(off.isError).toBe(false);
    expect(off.text).toMatch(/^The debugger is not on \(the re-assembler's; Debug is set to run in [^)]+\)\.\n/);
    expect(off.text).toContain('Breakpoints: none');
    expect(await call('screen')).toMatchObject({ isError: true, text: expect.stringContaining('The debugger is not on'), image: null });
    expect(await call('asm_read')).toMatchObject({ isError: true, text: expect.stringContaining('This is not an Assembler project') });
    expect(await call('asm_write', { edits: [{ file: 'main.asm', text: 'nop' }] })).toMatchObject({ isError: true, text: expect.stringContaining('This is not an Assembler project') });
    expect(await call('memory', { address: '$0400', live: true })).toMatchObject({ isError: true, text: expect.stringContaining('The debugger is not on') });
  });

  await test.step('debug starts the whole C64 stopped at the program\'s start, with nothing asked of the user', async () => {
    const started = await call('debug', { actions: [{ do: 'start', machine: 'c64' }], wait: 20 });
    expect(started.isError, started.text).toBe(false);
    expect(started.text).toMatch(/^Asked of the debugger, in order: Debug started in the whole C64\./);
    expect(started.text).toMatch(/\nThe re-assembler's debugger, the whole C64: stopped at [^\n]*\nPC \$0810 /);
    expect(started.text).toContain('Next: 0810  20 44 e5  jsr CLRSCR');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(pcRow.locator('.adr')).toHaveText('0810');
  });

  await test.step('over a JSR, a breakpoint the run stops at, a register set: each answer says how the debugger stands', async () => {
    const over = await call('debug', { actions: [{ do: 'over' }], wait: 20 });
    expect(over.text).toContain('PC $0813 ');
    await expect(pcRow.locator('.adr')).toHaveText('0813');
    const stopped = await call('debug', { actions: [{ do: 'breakpoint', address: '$0816' }, { do: 'continue' }], wait: 20 });
    expect(stopped.isError, stopped.text).toBe(false);
    expect(stopped.text).toMatch(/^Asked of the debugger, in order: a breakpoint at \$0816[^;]*; continue\./);
    expect(stopped.text).toMatch(/: stopped at [^\n]*\nPC \$0816 /);
    expect(stopped.text).toMatch(/Breakpoints \(1\): \$0816[^\n]* \(reached 1 time\)/);
    const set = await call('debug', { actions: [{ do: 'set', register: 'a', value: '$2a' }, { do: 'poke', address: '$c000', bytes: [1, 2, 3] }] });
    expect(set.text).toContain('PC $0816  A $2a ');
    // the machine's memory, as the CPU sees it
    expect((await call('memory', { address: '$c000', length: 3, live: true })).text).toMatch(/of the machine the debugger runs[^\n]*\nc000 {2}01 02 03/);
    const state = await call('debugger_state', { code: 2, trace: 3, stack: true });
    expect(state.text).toContain('Code from the PC (address, bytes, instruction):');
    expect(state.text).toMatch(/The last 3 instructions that ran, the latest last/);
    expect(state.text).toContain('Stack, from the top');
    expect(state.text).toMatch(/\nRaster: line \d+, cycle \d+/);
    // what cannot be done says so, and nothing is done
    expect(await call('debug', { actions: [{ do: 'step' }, { do: 'run_to', address: 'no_such_name' }] })).toMatchObject({ isError: true, text: expect.stringMatching(/the program has no name "no_such_name"[^]*None of the actions was done\.$/) });
    expect((await call('debugger_state', { code: 0 })).text).toContain('PC $0816 ');
  });

  await test.step('screen gives the C64\'s 25 lines of text and its picture', async () => {
    const s = await call('screen');
    expect(s.isError, s.text).toBe(false);
    expect(s.text).toMatch(/^The C64's screen, stopped at /);
    expect(s.text.split('\n').filter(l => /^[ \d]\d \|/.test(l))).toHaveLength(25);
    expect(s.image).toMatchObject({ type: 'image', mimeType: 'image/png' });
    const png = Buffer.from(s.image!.data!, 'base64');
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([384, 272]);
    if (process.env.MIMIR_E2E_SHOTS) writeFileSync(join(process.env.MIMIR_E2E_SHOTS, 'mcp-screen-tool.png'), png);
    expect((await call('screen', { picture: false })).image).toBeNull();
    await shot(page, 'mcp-debug');
  });

  await test.step('a run that goes on is answered as running, and pause stops it; the breakpoint taken away; stop', async () => {
    const running = await call('debug', { actions: [{ do: 'breakpoint', address: '$0816', on: false }, { do: 'continue' }], wait: 1 });
    expect(running.isError, running.text).toBe(false);
    expect(running.text).toContain('the whole C64: running (');
    expect(running.text).toContain('Breakpoints: none');
    const paused = await call('debug', { actions: [{ do: 'pause' }] });
    expect(paused.text).toContain('the whole C64: stopped at ');
    const stop = await call('debug', { actions: [{ do: 'stop' }] });
    expect(stop.isError, stop.text).toBe(false);
    expect(stop.text).toContain('The debugger is not on (the re-assembler\'s');
    await expect(pcRow).toHaveCount(0);
  });

  await test.step('build_run builds, verifies and runs the program in Mimir\'s C64; with run false it builds only', async () => {
    const built = await call('build_run', { run: false });
    expect(built.isError, built.text).toBe(false);
    expect(built.text).toMatch(/^Built and verified \(Mimir's own assembler\): the source assembles to the original bytes\./);
    expect((await call('debugger_state')).text).toContain('The debugger is not on');
    const run = await call('build_run', { wait: 2 });
    expect(run.isError, run.text).toBe(false);
    expect(run.text).toMatch(/^Built and verified \(Mimir's own assembler\)/);
    expect(run.text).toContain('Mimir\'s C64 runs the program with the debugger on');
    expect(run.text).toContain('the whole C64: running (');
    // the screen of the running program has its picture
    const s = await call('screen');
    expect(s.text).toMatch(/^The C64's screen, running \(as of this moment\)/);
    expect(s.image).not.toBeNull();
  });

  await test.step('Read only: the debugger is read, and nothing is run or stopped', async () => {
    await access('read');
    const refused = await call('debug', { actions: [{ do: 'stop' }] });
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining('let MCP clients read only') });
    expect(await call('build_run')).toMatchObject({ isError: true, text: expect.stringContaining('nothing was done') });
    expect((await call('debugger_state', { code: 0 })).text).toContain('the whole C64: running (');
    await access('write');
    expect((await call('debug', { actions: [{ do: 'stop' }] })).text).toContain('The debugger is not on');
  });

  await test.step('the list of what the client asked says what each call was', async () => {
    await page.getByRole('button', { name: 'MCP server', exact: true }).click();
    const activity = page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
    const rows = activity.getByRole('table', { name: 'Calls' }).locator('tbody tr');
    await expect(rows.filter({ hasText: 'debug: start' }).first()).toHaveAttribute('data-state', 'done');
    await expect(rows.filter({ hasText: 'build_run' }).first()).toBeVisible();
    await activity.getByRole('button', { name: 'Close' }).first().click();
  });
  await client.close().catch(() => undefined);
});

test.describe('an Assembler project', () => {
  test.use({ start: 'none' });

  const SOURCE = ['BasicUpstart2(start)', 'start:  ldx #0', 'loop:   inx', '        stx score', '        cpx #3', '        bne loop', '        rts', 'score:  .byte 0', ''].join('\n');

  test('MCP: an AI client reads, checks and changes an Assembler project\'s files, shown to the user first, debugs it by its lines and builds it', async ({ workDir: work, app, page }) => {
    test.setTimeout(240_000);
    const dir = join(work, 'mcpasm');
    mkdirSync(dir);
    writeFileSync(join(dir, 'main.asm'), SOURCE);
    writeFileSync(join(dir, 'notes.txt'), 'one\r\ntwo\r\n');
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    const { client, call, access } = await withMcp(page);
    const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });
    const editor = page.locator('.scr-editor').first();
    const onDisk = (f: string) => readFileSync(join(dir, f), 'utf8');

    await test.step('asm_read lists the files and reads lines; asm_check says the sources assemble', async () => {
      const list = await call('asm_read');
      expect(list.isError, list.text).toBe(false);
      expect(list.text).toMatch(/^Assembler project mcpasm, written for Kick Assembler\. Main file: main\.asm\.\n/);
      expect(list.text).toMatch(/\n {2}main\.asm +8 lines +\d+ bytes {2}\(the main file\)/);
      expect(list.text).toMatch(/\n {2}notes\.txt +2 lines/);
      expect((await call('asm_read', { file: 'main.asm', from: 2, lines: 2 })).text).toBe('main.asm (the main file): lines 2-3 of 8\n2  start:  ldx #0\n3  loop:   inx\n… more follows: call asm_read with from 4');
      const check = await call('asm_check');
      expect(check.isError, check.text).toBe(false);
      expect(check.text).toMatch(/^The sources assemble \(main\.asm with Mimir's own assembler, as Kick Assembler\): \d+ bytes in [^;]*; the program starts at \$080e \(the SYS of its BASIC line\)\./);
      // the tools of a re-assembled program say where an Assembler project is read
      expect((await call('project_overview')).text).toContain('asm_read');
    });

    await test.step('run_script reads the sources with the script API; the program\'s bytes are the sources\' own and are not changed', async () => {
      const r = await call('run_script', { apply: true, code: 'print(assembler.files.map(f => f.path).sort().join(","));\nprint(assembler.read("main.asm").split("\\n")[1].trim());\nmem[files[0].start + 2] ^= 0xff;' });
      expect(r.isError, r.text).toBe(false);
      expect(r.text).toContain('It printed (2 lines):\nmain.asm,notes.txt\nstart:  ldx #0');
      expect(r.text).toMatch(/Cannot be made \(1\):\n- 1 byte of the program changed: in an Assembler project .* Change the sources with asm_write/);
      expect(r.text).toMatch(/The run changed nothing in the project, so there was nothing to make\.$/);
    });

    await test.step('library_add takes bytes of the program the sources make, shown first; nothing of the project is changed', async () => {
      const add = page.getByRole('alertdialog', { name: 'An AI client asks to add to the library' });
      const asked = call('library_add', { items: [{ address: '$080e', kind: 'chars', length: 8, name: 'one char' }, { address: '$080e' }], reason: 'A character' });
      await expect(add.getByRole('list', { name: 'Files to add' }).getByRole('listitem')).toHaveText([/^Chars: one char \(1 character, \$080e-\$0815\)$/]);
      await expect(add.getByRole('list', { name: 'Not added' }).getByRole('listitem')).toHaveText([/^item 2: \$080e is in a code block/]);
      await add.getByRole('button', { name: 'Add', exact: true }).click();
      const r = await asked;
      expect(r.isError, r.text).toBe(false);
      expect(r.text).toMatch(/^Added 1 file to the library:\n- item 1: Chars\\[^\n]*one char \(\$080e-\$0815\)\.64c {2}\(Chars: one char \(1 character, \$080e-\$0815\)\)/);
      expect(onDisk('main.asm')).toBe(SOURCE);
    });

    await test.step('asm_write shows the lines taken away and put in; Esc declines and nothing is written', async () => {
      const asked = call('asm_write', { reason: 'count to five instead', edits: [{ file: 'main.asm', from: 5, to: 5, text: '        cpx #5' }, { file: 'main.asm', from: 7, text: '        inc $d020' }] });
      await expect(approve).toBeVisible();
      await expect(approve).toContainText('e2e-client 1.0 asks to change the project\'s files');
      await expect(approve).toContainText('count to five instead');
      await expect(approve).toContainText('main.asm: 2 lines put in, 1 taken away');
      const diff = approve.getByLabel('Changes to main.asm');
      await expect(diff.locator('.mcp-del')).toHaveText(['- 5        cpx #3']);
      await expect(diff.locator('.mcp-add')).toHaveText(['+ 5        cpx #5', '+ 7        inc $d020']);
      await expect(approve.locator('#mcp-write-check')).toHaveText('With the changes the sources assemble.');
      await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
      await shot(page, 'mcp-approve-write');
      await page.keyboard.press('Escape');
      const answer = await asked;
      expect(answer).toMatchObject({ isError: true, text: expect.stringContaining('The user declined the changes in Mimir: nothing was written.') });
      expect((await call('asm_read', { file: 'main.asm', from: 5, lines: 1 })).text).toContain('5          cpx #3');
    });

    await test.step('Apply writes them: the editor and the client have the new lines, and the check with them', async () => {
      const asked = call('asm_write', { edits: [{ file: 'main.asm', from: 5, to: 5, text: '        cpx #5' }, { file: 'main.asm', from: 7, text: '        inc $d020' }] });
      await expect(approve).toBeVisible();
      await approve.getByRole('button', { name: 'Apply' }).click();
      const answer = await asked;
      expect(answer.isError, answer.text).toBe(false);
      expect(answer.text).toMatch(/^Wrote 1 file of the Assembler project[^\n]*\n- main\.asm: 2 lines put in, 1 taken away\nWith the changes the sources assemble\.$/);
      await expect(editor.locator('.view-lines')).toContainText('cpx #5');
      await expect(editor.locator('.view-lines')).toContainText('inc $d020');
      expect((await call('asm_read', { file: 'main.asm', from: 5, lines: 3 })).text).toBe('main.asm (the main file): lines 5-7 of 9\n5          cpx #5\n6          bne loop\n7          inc $d020\n… more follows: call asm_read with from 8');
      await expect.poll(() => onDisk('main.asm')).toContain('inc $d020');
    });

    await test.step('a change that breaks the sources says so before it is applied; a new file and a file not open are written', async () => {
      const asked = call('asm_write', { edits: [{ file: 'main.asm', from: 4, to: 4, text: '        stx scor' }] });
      await expect(approve.locator('#mcp-write-check')).toContainText('With the changes the sources do not assemble (they did before): main.asm:4');
      await approve.getByRole('button', { name: 'Decline' }).click();
      expect((await asked).isError).toBe(true);
      // without asking: a new file, and lines put in at the end of one with CRLF line ends
      await access('write');
      const made = await call('asm_write', { edits: [{ file: 'lib/delay.asm', text: 'delay:  dey\n        bne delay\n        rts' }, { file: 'notes.txt', from: 3, text: 'three' }] });
      expect(made.isError, made.text).toBe(false);
      expect(made.text).toContain('- lib/delay.asm: a new file of 3 lines');
      expect(made.text).toContain('- notes.txt: 1 line put in');
      await expect(approve).toHaveCount(0);
      await expect.poll(() => (existsSync(join(dir, 'lib', 'delay.asm')) ? onDisk('lib/delay.asm') : '')).toBe('delay:  dey\n        bne delay\n        rts\n');
      await expect.poll(() => onDisk('notes.txt')).toBe('one\r\ntwo\r\nthree\r\n');
      expect((await call('asm_read')).text).toMatch(/\n {2}lib\/delay\.asm +3 lines/);
      // what cannot be written is refused whole
      expect(await call('asm_write', { edits: [{ file: 'notes.txt', from: 1, to: 1, text: 'ONE' }, { file: '../out.asm', text: 'nop' }] })).toMatchObject({ isError: true, text: expect.stringMatching(/is not a path in the project's folder[^]*Nothing was written\.$/) });
      expect(onDisk('notes.txt')).toBe('one\r\ntwo\r\nthree\r\n');
    });

    await test.step('debug by a file\'s line: a breakpoint, started, run on to it; the sources are not written while it debugs', async () => {
      const stopped = await call('debug', { actions: [{ do: 'breakpoint', file: 'main.asm', line: 4 }, { do: 'start', machine: 'memory' }, { do: 'continue' }], wait: 20 });
      expect(stopped.isError, stopped.text).toBe(false);
      expect(stopped.text).toMatch(/^Asked of the debugger, in order: a breakpoint on main\.asm line 4; Debug started in memory only; continue\./);
      expect(stopped.text).toMatch(/\nThe Assembler's debugger, memory only[^\n]*: stopped at [^\n]*\nPC \$0811 {2}A \$[0-9a-f]{2} {2}X \$01 /);
      expect(stopped.text).toContain('Breakpoints (1): main.asm line 4');
      expect(stopped.text).toMatch(/0811 {2}8e [0-9a-f]{2} 08 {2}stx score {16}; main\.asm line 4/);
      await expect(page.getByRole('complementary', { name: 'Debugger' })).toBeVisible();
      // run on: the breakpoint again; taken away while it debugs, the run goes on to the line asked for
      const again = await call('debug', { actions: [{ do: 'continue' }], wait: 20 });
      expect(again.text).toMatch(/PC \$0811 {2}A \$[0-9a-f]{2} {2}X \$02 /);
      const on = await call('debug', { actions: [{ do: 'breakpoint', file: 'main.asm', line: 4, on: false }, { do: 'run_to', file: 'main.asm', line: 7 }], wait: 20 });
      expect(on.isError, on.text).toBe(false);
      expect(on.text).toMatch(/: stopped at [^\n]*main\.asm line 7[^\n]*\nPC \$0818 {2}A \$[0-9a-f]{2} {2}X \$05 /);
      expect(on.text).toContain('Breakpoints: none');
      const busy = await call('asm_write', { edits: [{ file: 'notes.txt', from: 1, to: 1, text: 'ONE' }] });
      expect(busy).toMatchObject({ isError: true, text: expect.stringContaining('The Assembler is debugging the program') });
      const stop = await call('debug', { actions: [{ do: 'stop' }] });
      expect(stop.text).toContain('The debugger is not on (the Assembler\'s');
    });

    await test.step('build_run builds with the assembler set up and runs the program in Mimir\'s C64', async () => {
      const kickJar = (await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.getSettings())).kickJar;
      if (!kickJar || !existsSync(kickJar)) { test.info().annotations.push({ type: 'skipped step', description: 'build_run needs KickAss.jar' }); return; }
      const built = await call('build_run', { run: false });
      expect(built.isError, built.text).toBe(false);
      expect(built.text).toMatch(/^Built with KickAss\.jar\./);
      expect(existsSync(join(dir, 'out', 'main.prg'))).toBe(true);
      if (!romsFound()) { test.info().annotations.push({ type: 'skipped step', description: 'running needs VICE\'s ROMs' }); return; }
      const run = await call('build_run', { wait: 2 });
      expect(run.isError, run.text).toBe(false);
      expect(run.text).toContain('Mimir\'s C64 runs the program with the debugger on');
      expect(run.text).toContain('The Assembler\'s debugger, the whole C64:');
      await expect(toast(page, /^Mimir's C64 runs main\.prg/)).toBeVisible();
      const s = await call('screen');
      expect(s.isError, s.text).toBe(false);
      expect(s.image).toMatchObject({ mimeType: 'image/png' });
      // a build that fails says where
      expect((await call('debug', { actions: [{ do: 'stop' }] })).text).toContain('The debugger is not on');
      await call('asm_write', { edits: [{ file: 'main.asm', from: 4, to: 4, text: '        stx scor' }] });
      const failed = await call('build_run');
      expect(failed.isError).toBe(true);
      expect(failed.text).toMatch(/^The build with KickAss\.jar failed, so the program was not started\.\nProblems \(\d+\):\n {2}main\.asm:4 /);
    });
    await client.close().catch(() => undefined);
  });
});
