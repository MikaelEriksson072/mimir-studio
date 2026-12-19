/* The MCP tab's clients (spec 13.11, MCP-fliken): how each is started and given Mimir's server for that run, and the
 * files it is given. */
import { describe, expect, it } from 'vitest';
import { commandProgram, DEFAULT_SETTINGS, MCP_CLIENTS, MCP_ENV, mcpClientFile, mcpClientId, mcpClientInfo, mcpClientLaunch, TOOLCHAIN_KEYS } from '../src';
import { psQuote } from '../src/node';

const url = 'http://127.0.0.1:6464/mcp', token = 'abcdefghijklmnopqrstuvwxyz0123456789';
const server = { url, token, file: 'C:\\Users\\u\\AppData\\Roaming\\Mimir Studio\\mcp-client.json', config: 'C:\\Users\\u\\AppData\\Roaming\\Mimir Studio\\mcp-client.json' };
const launch = (o: Partial<Parameters<typeof mcpClientLaunch>[0]>) => mcpClientLaunch({ client: 'claude', args: '', command: '', server, quote: psQuote, ...o });

describe('the MCP tab\'s clients', () => {
  it('starts Claude Code as the app comes, and it is a toolchain setting', () => {
    expect(DEFAULT_SETTINGS.mcpClient).toBe('claude');
    expect(DEFAULT_SETTINGS.mcpClientArgs).toBe('');
    expect(DEFAULT_SETTINGS.mcpClientCommand).toBe('');
    expect(TOOLCHAIN_KEYS).toEqual(expect.arrayContaining(['mcpClient', 'mcpClientArgs', 'mcpClientCommand']));
    expect(MCP_CLIENTS.map(c => c.id)).toEqual(['claude', 'codex', 'gemini', 'copilot', 'other']);
    expect(mcpClientId('codex')).toBe('codex');
    expect(mcpClientId('nope')).toBe('claude');
    expect(mcpClientInfo('other').install).toBeNull();
  });

  it('gives Claude Code the server with --mcp-config, last (it takes every word after it as a file)', () => {
    const l = launch({ args: '--model opus "say hi"' });
    expect(l.line).toBe("claude --model opus \"say hi\" --mcp-config 'C:\\Users\\u\\AppData\\Roaming\\Mimir Studio\\mcp-client.json'");
    expect(l).toMatchObject({ client: 'claude', name: 'Claude Code', exe: 'claude', connected: true, install: 'irm https://claude.ai/install.ps1 | iex' });
    // the key is in the environment and the file, never on the command line
    expect(l.line).not.toContain(token);
    expect(l.env).toEqual({ [MCP_ENV.url]: url, [MCP_ENV.key]: token, [MCP_ENV.config]: server.config });
    // with the server off it starts as it is
    expect(launch({ server: null })).toMatchObject({ line: 'claude', connected: false, env: {} });
  });

  it('gives Codex the server with -c, the key by the name of its variable', () => {
    const l = launch({ client: 'codex', args: '--full-auto' });
    expect(l.line).toBe(`codex --full-auto -c mcp_servers.mimir.url=${url} -c mcp_servers.mimir.bearer_token_env_var=MIMIR_MCP_KEY`);
    expect(l.connected).toBe(true);
    expect(l.env.MIMIR_MCP_KEY).toBe(token);
    expect(launch({ client: 'codex', server: null }).line).toBe('codex');
  });

  it('gives Gemini CLI a settings file of Mimir\'s under its own, and Copilot CLI one for the run', () => {
    const g = launch({ client: 'gemini', server: { ...server, file: 'C:\\d\\mcp-client-gemini.json' } });
    expect(g.line).toBe('gemini');
    expect(g.env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH).toBe('C:\\d\\mcp-client-gemini.json');
    expect(g.connected).toBe(true);
    const c = launch({ client: 'copilot', server: { ...server, file: "C:\\it's\\mcp-client-copilot.json" } });
    expect(c.line).toBe("copilot --additional-mcp-config '@C:\\it''s\\mcp-client-copilot.json'");
    expect(launch({ client: 'gemini', server: null }).env).toEqual({});
  });

  it('runs Other\'s command as written, with the server in its environment', () => {
    const o = launch({ client: 'other', command: '  & "C:\\Tools\\my agent.exe" --mcp $env:MIMIR_MCP_CONFIG ', args: 'ignored' });
    expect(o).toMatchObject({ name: 'Other', exe: 'C:\\Tools\\my agent.exe', line: '& "C:\\Tools\\my agent.exe" --mcp $env:MIMIR_MCP_CONFIG', connected: true, install: null });
    expect(launch({ client: 'other', command: ' ' })).toMatchObject({ line: '', exe: '', connected: false });
    expect(commandProgram('aider --model x')).toBe('aider');
    expect(commandProgram("'C:\\a b\\x.exe' y")).toBe('C:\\a b\\x.exe');
  });

  it('writes the server in the form each client reads', () => {
    expect(JSON.parse(mcpClientFile('claude', url, token)!.text)).toEqual({ mcpServers: { mimir: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } });
    expect(mcpClientFile('other', url, token)!.name).toBe('mcp-client.json');
    expect(JSON.parse(mcpClientFile('gemini', url, token)!.text)).toEqual({ mcpServers: { mimir: { httpUrl: url, headers: { Authorization: `Bearer ${token}` } } } });
    expect(JSON.parse(mcpClientFile('copilot', url, token)!.text).mcpServers.mimir).toEqual({ type: 'http', url, headers: { Authorization: `Bearer ${token}` }, tools: ['*'] });
    expect(mcpClientFile('codex', url, token)).toBeNull();
  });
});
