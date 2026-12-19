/* The MCP tab's terminal in the main process (spec 13.11, MCP-fliken): what it starts and gives the client, where what it
 * writes goes, and its end; with a pty of the tests' own, and once with node-pty and the real PowerShell. */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, TOOLCHAIN_KEYS, type ToolchainSettings } from '@mimir/core';
import { PtyService, type PtyLike, type PtyOwner, type PtySpawn } from '../electron/main/pty';
import type { McpStatus } from '../shared/mcp';
import type { TermDataEvent, TermExitEvent } from '../shared/terminal';

const tmp = () => mkdtempSync(join(tmpdir(), 'mimir-pty-test-'));
const settings = (patch: Partial<ToolchainSettings> = {}): ToolchainSettings => ({ ...Object.fromEntries(TOOLCHAIN_KEYS.map(k => [k, DEFAULT_SETTINGS[k]])) as ToolchainSettings, vicePath: '', kickJar: '', tassPath: '', ...patch });
const token = 'k'.repeat(43);
const status = (running = true): McpStatus => ({ on: running, running, port: 6464, url: 'http://127.0.0.1:6464/mcp', token, access: 'ask', error: null });

/** a pty that records what it was started with and is given, and writes and ends when told */
function fakePty() {
  const made: { file: string; args: string[]; o: Parameters<PtySpawn>[2]; pty: PtyLike & { written: string[]; size: [number, number][]; killed: boolean; out: (d: string) => void; end: (c: number) => void } }[] = [];
  const spawn: PtySpawn = (file, args, o) => {
    let data: (d: string) => void = () => {}, exit: (e: { exitCode: number }) => void = () => {};
    const pty = { written: [] as string[], size: [] as [number, number][], killed: false,
      onData: (cb: (d: string) => void) => { data = cb; }, onExit: (cb: (e: { exitCode: number }) => void) => { exit = cb; },
      write: (d: string) => { pty.written.push(d); }, resize: (c: number, r: number) => { pty.size.push([c, r]); }, kill: () => { pty.killed = true; },
      out: (d: string) => data(d), end: (c: number) => exit({ exitCode: c }) };
    made.push({ file, args, o, pty });
    return pty;
  };
  return { made, spawn };
}
const owner = (id = 1) => { const got: { channel: string; value: unknown }[] = []; const o: PtyOwner = { id, send: (channel, value) => { got.push({ channel, value }); } }; return { o, got }; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('the MCP tab\'s terminal', () => {
  it('starts PowerShell in the folder with Claude Code connected: the key in a file and the environment, not on the line', () => {
    const dir = tmp(), work = tmp(), f = fakePty();
    const pty = new PtyService({ dir, settings: () => settings({ mcpClientArgs: '--model opus' }), mcp: () => status(), folder: () => work, spawn: f.spawn, platform: 'win32',
      env: { Path: 'C:\\Windows', CLAUDECODE: '1', ELECTRON_RUN_AS_NODE: '1', HOME: 'h' }, pathMore: () => ['C:\\Users\\u\\.local\\bin'], find: exe => (exe === 'claude' ? 'C:\\Users\\u\\.local\\bin\\claude.exe' : null) });
    const r = pty.start(owner().o, { cols: 120, rows: 30 });
    const file = join(dir, 'mcp-client.json');
    expect(r).toMatchObject({ id: 1, dir: work, client: 'claude', name: 'Claude Code', exe: 'claude', found: true, connected: true, server: true, keyTail: token.slice(-6) });
    expect(r.line).toBe(`claude --model opus --mcp-config '${file}'`);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ mcpServers: { mimir: { type: 'http', url: 'http://127.0.0.1:6464/mcp', headers: { Authorization: `Bearer ${token}` } } } });
    const [m] = f.made;
    expect(m.file).toBe('powershell.exe');
    expect(m.args[3]).toContain(`; ${r.line}`);
    expect(m.args[3]).not.toContain(token);
    expect(m.o).toMatchObject({ name: 'xterm-256color', cols: 120, rows: 30, cwd: work });
    expect(m.o.env).toMatchObject({ MIMIR_MCP_URL: 'http://127.0.0.1:6464/mcp', MIMIR_MCP_KEY: token, MIMIR_MCP_CONFIG: file, COLORTERM: 'truecolor', HOME: 'h', Path: 'C:\\Windows;C:\\Users\\u\\.local\\bin' });
    // (the app's own marks are not the client's: a Claude Code started from the app is not inside another one)
    expect(m.o.env.CLAUDECODE).toBeUndefined();
    expect(m.o.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  it('starts it without the server when that is off, says when the client is not there, and starts the shell alone', () => {
    const dir = tmp(), f = fakePty();
    let s = settings({ mcpClient: 'codex' }), on = false;
    const pty = new PtyService({ dir, settings: () => s, mcp: () => status(on), folder: () => tmp(), spawn: f.spawn, platform: 'win32', env: { Path: 'C:\\W', MIMIR_MCP_KEY: 'stale' }, pathMore: () => [], find: () => null });
    const r = pty.start(owner().o, { cols: 80, rows: 24 });
    expect(r).toMatchObject({ client: 'codex', line: 'codex', found: false, connected: false, server: false, install: 'npm install -g @openai/codex' });
    expect(f.made[0].args[3]).toContain("Write-Host 'Codex (codex) is not on this computer, or not on its PATH.'");
    expect(f.made[0].o.env.MIMIR_MCP_KEY).toBeUndefined();
    expect(existsSync(join(dir, 'mcp-client.json'))).toBe(false);
    on = true; s = settings({ mcpClient: 'gemini' });
    const g = pty.start(owner().o, { cols: 80, rows: 24, client: false });
    expect(g).toMatchObject({ client: 'gemini', line: '', found: false, connected: false, server: true });
    expect(f.made[1].args[3]).not.toContain('gemini');
    // (Other's command is the user's: PowerShell finds a cmdlet or a function of theirs too)
    s = settings({ mcpClient: 'other', mcpClientCommand: 'Write-Output hi' });
    expect(pty.start(owner().o, { cols: 80, rows: 24 })).toMatchObject({ client: 'other', line: 'Write-Output hi', exe: 'Write-Output', found: true, connected: true });
  });

  it('sends what it writes to its window a little at a time, takes keys and sizes from that window only, and ends', async () => {
    const f = fakePty(), a = owner(1), b = owner(2);
    const pty = new PtyService({ dir: tmp(), settings: () => settings(), mcp: () => status(false), folder: () => tmp(), spawn: f.spawn, platform: 'win32', env: {}, pathMore: () => [], find: () => 'x', flushMs: 5 });
    const r = pty.start(a.o, { cols: 80, rows: 24 });
    const p = f.made[0].pty;
    p.out('PS C:\\> '); p.out('claude');
    await wait(20);
    expect(a.got).toEqual([{ channel: 'term:data', value: { id: r.id, data: 'PS C:\\> claude' } satisfies TermDataEvent }]);
    pty.write(a.o, r.id, 'hi\r'); pty.write(b.o, r.id, 'rm -r *\r');
    pty.resize(a.o, r.id, 100, 40); pty.resize(b.o, r.id, 1, 1);
    expect(p.written).toEqual(['hi\r']);
    expect(p.size).toEqual([[100, 40]]);
    p.out('bye'); p.end(0);
    expect(a.got.slice(1)).toEqual([{ channel: 'term:data', value: { id: r.id, data: 'bye' } }, { channel: 'term:exit', value: { id: r.id, code: 0 } satisfies TermExitEvent }]);
    expect(pty.count).toBe(0);
    expect(b.got).toEqual([]);
  });

  it('ends a window\'s terminal when it starts another, when it is stopped and when the window goes', () => {
    const f = fakePty(), a = owner(1), b = owner(2);
    const pty = new PtyService({ dir: tmp(), settings: () => settings(), mcp: () => status(false), folder: () => tmp(), spawn: f.spawn, platform: 'win32', env: {}, pathMore: () => [], find: () => 'x' });
    const r1 = pty.start(a.o, { cols: 80, rows: 24 }), rb = pty.start(b.o, { cols: 80, rows: 24 });
    const r2 = pty.start(a.o, { cols: 80, rows: 24 });
    expect(f.made[0].pty.killed).toBe(true);
    expect(a.got).toEqual([{ channel: 'term:exit', value: { id: r1.id, code: -1 } }]);
    expect(pty.count).toBe(2);
    pty.stop(b.o, r2.id);
    expect(f.made[2].pty.killed).toBe(false);
    pty.stop(b.o, rb.id);
    expect(f.made[1].pty.killed).toBe(true);
    pty.ownerGone(1);
    expect(f.made[2].pty.killed).toBe(true);
    expect(pty.count).toBe(0);
    // (an end the pty reports after it was stopped is not told twice)
    f.made[2].pty.end(1);
    expect(a.got.filter(g => g.channel === 'term:exit')).toHaveLength(2);
  });
});

describe.skipIf(process.platform !== 'win32')('the real terminal', () => {
  it('runs PowerShell in node-pty with Other\'s command, which has the server in its environment, and takes keys', async () => {
    const work = tmp(), a = owner(1);
    const pty = new PtyService({ dir: tmp(), settings: () => settings({ mcpClient: 'other', mcpClientCommand: 'Write-Output "url=$env:MIMIR_MCP_URL key=$($env:MIMIR_MCP_KEY.Length)"' }), mcp: () => status(), folder: () => work, pathMore: () => [] });
    const text = () => a.got.filter(g => g.channel === 'term:data').map(g => (g.value as TermDataEvent).data).join('').replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, '');
    const r = pty.start(a.o, { cols: 120, rows: 30 });
    try {
      for (let i = 0; i < 100 && !text().includes('key=43'); i++) await wait(100);
      expect(text()).toContain('url=http://127.0.0.1:6464/mcp key=43');
      pty.write(a.o, r.id, 'Write-Output ("typed" + "-here"); (Get-Location).Path\r');
      for (let i = 0; i < 100 && !text().includes('typed-here'); i++) await wait(100);
      expect(text()).toContain('typed-here');
      expect(text().toLowerCase()).toContain(work.toLowerCase());
    } finally {
      pty.closeAll();
    }
    expect(a.got.some(g => g.channel === 'term:exit')).toBe(true);
  }, 30_000);
});
