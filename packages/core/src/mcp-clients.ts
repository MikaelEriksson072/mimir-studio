/* The AI clients the MCP tab starts in its terminal (spec 13.11, MCP-fliken), each already connected to Mimir's MCP
 * server: how each is started, how the server is given to it for that one run (nothing of the client's own settings is
 * written) and how it is installed. Other is a command of the user's own (Settings -> MCP). Pure: the main process
 * writes the files and starts the terminal (electron/main/pty.ts).
 *
 *  - Claude Code: `claude --mcp-config <file>`, the file an `mcpServers` entry with the key in its header. The option
 *    takes every word after it as one more file, so it goes last.
 *  - Codex: `-c mcp_servers.mimir.url=<url> -c mcp_servers.mimir.bearer_token_env_var=MIMIR_MCP_KEY` (Codex reads a
 *    value that is not TOML as the text it is; the key is in the environment, not on the command line).
 *  - Gemini CLI: no option for it; GEMINI_CLI_SYSTEM_DEFAULTS_PATH points its lowest settings layer (the system
 *    defaults) at a file of Mimir's with the server, and Gemini adds the servers of the user's own settings to it.
 *  - GitHub Copilot CLI: `--additional-mcp-config @<file>`, for that run only.
 *  - Other: the command as the user wrote it, with MIMIR_MCP_URL, MIMIR_MCP_KEY and MIMIR_MCP_CONFIG (a file in the
 *    `mcpServers` form Claude Code, Cursor and others read) in its environment. */
import type { McpClientId } from './types';

export interface McpClientInfo {
  id: McpClientId;
  /** as Settings and the tab name it */
  name: string;
  /** the program that is started (looked for on PATH); '' for Other (its command's first word) */
  exe: string;
  /** the command that installs it in PowerShell, as its documentation gives it */
  install: string | null;
  /** how Mimir's server is given to it, in a few words (Settings -> MCP) */
  how: string;
}

export const MCP_CLIENTS: readonly McpClientInfo[] = [
  { id: 'claude', name: 'Claude Code', exe: 'claude', install: 'irm https://claude.ai/install.ps1 | iex', how: '--mcp-config with a file of Mimir\'s' },
  { id: 'codex', name: 'Codex', exe: 'codex', install: 'npm install -g @openai/codex', how: '-c mcp_servers.mimir.url=… and the key in MIMIR_MCP_KEY' },
  { id: 'gemini', name: 'Gemini CLI', exe: 'gemini', install: 'npm install -g @google/gemini-cli', how: 'GEMINI_CLI_SYSTEM_DEFAULTS_PATH: a settings file of Mimir\'s, under the user\'s own' },
  { id: 'copilot', name: 'GitHub Copilot CLI', exe: 'copilot', install: 'winget install GitHub.Copilot', how: '--additional-mcp-config with a file of Mimir\'s' },
  { id: 'other', name: 'Other', exe: '', install: null, how: 'the command as written, with MIMIR_MCP_URL, MIMIR_MCP_KEY and MIMIR_MCP_CONFIG' },
];
export const MCP_CLIENT_IDS = MCP_CLIENTS.map(c => c.id) as readonly McpClientId[];
export const mcpClientInfo = (id: McpClientId): McpClientInfo => MCP_CLIENTS.find(c => c.id === id) ?? MCP_CLIENTS[0];
/** a setting read as a client (Claude Code when it is none) */
export const mcpClientId = (v: unknown): McpClientId => (MCP_CLIENT_IDS.includes(v as McpClientId) ? v as McpClientId : 'claude');

/** the environment a client gets: where the server is, its key, and the file in the `mcpServers` form */
export const MCP_ENV = { url: 'MIMIR_MCP_URL', key: 'MIMIR_MCP_KEY', config: 'MIMIR_MCP_CONFIG' } as const;

/** the server as an `mcpServers` file for `client` (url and key as written into it), and its name in the user data
 *  folder; Codex takes it on the command line and needs none */
export function mcpClientFile(client: McpClientId, url: string, token: string): { name: string; text: string } | null {
  const headers = { Authorization: `Bearer ${token}` };
  const file = (name: string, server: Record<string, unknown>) => ({ name, text: JSON.stringify({ mcpServers: { mimir: server } }, null, 2) });
  if (client === 'codex') return null;
  if (client === 'gemini') return file('mcp-client-gemini.json', { httpUrl: url, headers });
  if (client === 'copilot') return file('mcp-client-copilot.json', { type: 'http', url, headers, tools: ['*'] });
  return file('mcp-client.json', { type: 'http', url, headers });
}

/** the first word of a command line (its program): a quoted one without its quotes; PowerShell's `&` is passed over */
export function commandProgram(line: string): string {
  const t = line.trim().replace(/^&\s*/, '');
  const m = /^"([^"]*)"|^'([^']*)'|^(\S+)/.exec(t);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

export interface McpClientLaunch {
  client: McpClientId;
  name: string;
  /** the program it starts, '' when Other has no command */
  exe: string;
  /** the command line, as typed in the shell; '' when there is none (Other with no command) */
  line: string;
  /** the environment it needs besides the terminal's */
  env: Record<string, string>;
  /** Mimir's server is given to it */
  connected: boolean;
  install: string | null;
}

/**
 * How the client of the settings is started. `server`: the server listens, with its address and key, and the files
 * Mimir wrote for it (`file`: where `mcpClientFile`'s file is, `config`: the one in the `mcpServers` form for Other);
 * null: it is off, and the client starts without it. `quote` quotes a value as the shell reads it.
 */
export function mcpClientLaunch(o: { client: McpClientId; args: string; command: string; server: { url: string; token: string; file: string | null; config: string | null } | null; quote: (s: string) => string }): McpClientLaunch {
  const info = mcpClientInfo(o.client), s = o.server, args = o.args.trim();
  const env: Record<string, string> = s ? { [MCP_ENV.url]: s.url, [MCP_ENV.key]: s.token, ...(s.config ? { [MCP_ENV.config]: s.config } : {}) } : {};
  const join = (...parts: string[]) => parts.filter(Boolean).join(' ');
  const base = { client: info.id, name: info.name, exe: info.exe, env, install: info.install };
  switch (info.id) {
    case 'claude':
      // (--mcp-config last: every word after it would be taken for one more file)
      return { ...base, line: join('claude', args, s?.file ? `--mcp-config ${o.quote(s.file)}` : ''), connected: !!s?.file };
    case 'codex':
      return { ...base, line: join('codex', args, s ? `-c mcp_servers.mimir.url=${s.url} -c mcp_servers.mimir.bearer_token_env_var=${MCP_ENV.key}` : ''), connected: !!s };
    case 'gemini':
      return { ...base, line: join('gemini', args), env: { ...env, ...(s?.file ? { GEMINI_CLI_SYSTEM_DEFAULTS_PATH: s.file } : {}) }, connected: !!s?.file };
    case 'copilot':
      return { ...base, line: join('copilot', args, s?.file ? `--additional-mcp-config ${o.quote(`@${s.file}`)}` : ''), connected: !!s?.file };
    default: {
      const line = o.command.trim();
      return { ...base, exe: commandProgram(line), line, connected: !!s && !!line };
    }
  }
}
