/* The MCP server's side of the IPC contract (spec 13.11, 13.4): the main process serves AI clients on this computer
 * and hands each tool call to the window, which has the project and its analysis and answers it. */
import type { McpAccess } from '@mimir/core';

/** main -> window: a tool an AI client called. The window says at once that it has it (mcp:result with `ack`) and
 *  answers it when it can (mcp:result with the text): a change may wait for the user. `client`: who called, as it
 *  names itself (shown to the user; a client says what it likes) */
export interface McpCallEvent { id: number; tool: string; args: unknown; client: string }
/** main -> window: the client gave up on a call (it disconnected, or waited too long): what is shown for it goes */
export interface McpCancelEvent { id: number }
/** window -> main: `ack`, the call is taken; else its answer (`isError`: the tool could not do it, the text says why;
 *  `image`: a picture with it, a PNG in base64: the C64's screen) */
export interface McpResultRequest { id: number; ack?: boolean; text?: string; isError?: boolean; image?: string }
/** the longest picture an answer has, in base64 characters (the C64's screen is some 10 KB) */
export const MCP_IMAGE_MAX = 2_000_000;

/** the server as Settings → MCP and the title bar show it */
export interface McpStatus {
  /** switched on in the settings */
  on: boolean;
  /** it listens (on and no `error`) */
  running: boolean;
  port: number;
  /** where a client connects: http://127.0.0.1:<port>/mcp */
  url: string;
  /** the key a client gives as `Authorization: Bearer <token>` */
  token: string;
  access: McpAccess;
  /** why it does not listen though it is on (the port is taken) */
  error: string | null;
}

/** the longest answer the window gives a tool (a listing of 400 lines is some 40 KB) */
export const MCP_ANSWER_MAX = 1_000_000;

/** the command that adds the server to Claude Code (`claude mcp add`), as Settings → MCP shows it to copy. `--scope
 *  user`: for every folder (without it Claude Code keeps the server for the folder the command was run in only, and a
 *  `claude` started anywhere else does not have it) */
export const claudeCommand = (s: Pick<McpStatus, 'url' | 'token'>): string => `claude mcp add --transport http mimir --scope user ${s.url} --header "Authorization: Bearer ${s.token}"`;
/** the command that installs Claude Code's own command `claude` on Windows (PowerShell), as its documentation gives
 *  it: the Claude desktop app alone does not put `claude` in the terminal */
export const CLAUDE_INSTALL = 'irm https://claude.ai/install.ps1 | iex';
/** the same for a client set up with a JSON file (Claude Desktop, Cursor, VS Code: `mcpServers` in its settings) */
export const mcpJson = (s: Pick<McpStatus, 'url' | 'token'>): string => JSON.stringify({ mcpServers: { mimir: { type: 'http', url: s.url, headers: { Authorization: `Bearer ${s.token}` } } } }, null, 2);
