/* The MCP tab's terminal (spec 13.11, MCP-fliken), its side of the IPC contract: the main process runs a terminal of
 * its own (PowerShell in a pseudo-terminal, node-pty) with the AI client of Settings → MCP started in it, and the
 * window shows it (xterm.js) in the re-assembler's panel and the Assembler's output. */
import type { McpClientId } from '@mimir/core';

/** window -> main: start the terminal, this many columns and rows; `dir`: the folder it starts in (the project's;
 *  none: the project's source folder as the main process knows it, else the home folder); `client` false: only the
 *  shell, no client started in it */
export interface TermStartRequest { cols: number; rows: number; dir?: string; client?: boolean }
/** what was started */
export interface TermStartResult {
  id: number;
  /** the folder it runs in */
  dir: string;
  /** the client of Settings → MCP, its name and the command line typed for it (PowerShell); `line` '' when none was
   *  started (`client` false, or Other with no command) */
  client: McpClientId;
  name: string;
  line: string;
  /** the program the line starts (`claude`), and whether it is on this computer (looked for on PATH); a client that
   *  is not there is not started, and the terminal says so */
  exe: string;
  found: boolean;
  /** Mimir's MCP server was given to the client as it started (it was on, and the client takes it so) */
  connected: boolean;
  /** the server is on and listens */
  server: boolean;
  /** the command that installs the client (PowerShell), where Mimir knows it */
  install: string | null;
  /** the key the client was given (so the window can tell when the key has changed since) */
  keyTail: string;
}
/** main -> window: what the terminal wrote */
export interface TermDataEvent { id: number; data: string }
/** main -> window: the terminal ended (its shell exited, or it was stopped) */
export interface TermExitEvent { id: number; code: number }
/** window -> main: keys typed (or text pasted) */
export interface TermWriteRequest { id: number; data: string }
export interface TermResizeRequest { id: number; cols: number; rows: number }
export interface TermStopRequest { id: number }
/** the most a window writes to the terminal in one call (a paste) */
export const TERM_WRITE_MAX = 1_000_000;
