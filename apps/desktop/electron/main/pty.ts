/* The MCP tab's terminal (spec 13.11, MCP-fliken): a shell of the app's own in a pseudo-terminal (node-pty; ConPTY on
 * Windows), PowerShell in the project's folder with the toolchain on PATH (as the terminal button's) and the AI client
 * of Settings -> MCP started in it, already connected to Mimir's MCP server (core mcp-clients.ts). The window draws
 * it (xterm.js) and types in it; what it writes goes to the window that started it, a little at a time.
 *
 * Each window has one terminal at a time: a new start ends the one before, and a window that goes (or loads its
 * page again) ends its own. The command line is the settings' (a client's arguments, or Other's command, which the
 * user wrote as they would in a terminal of their own); the key is given in a file in the user data folder or in the
 * environment, never on the command line. Nothing of Electron is used here (the tests give a pty of their own). */
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mcpClientFile, mcpClientLaunch, MCP_ENV, type ToolchainSettings } from '@mimir/core';
import { findOnPath, psQuote, registryPath, shQuote, terminalCommand } from '@mimir/core/node';
import type { McpStatus } from '../../shared/mcp';
import type { TermStartRequest, TermStartResult } from '../../shared/terminal';
import { writeFileSafeSync } from './safe-write';

/** what the service needs of a pseudo-terminal (node-pty's IPty) */
export interface PtyLike {
  onData(cb: (d: string) => void): unknown;
  onExit(cb: (e: { exitCode: number }) => void): unknown;
  write(d: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}
export type PtySpawn = (file: string, args: string[], o: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }) => PtyLike;

/** the window a terminal belongs to */
export interface PtyOwner { id: number; send: (channel: 'term:data' | 'term:exit', value: unknown) => void }

export interface PtyDeps {
  /** the user data folder: the files that give a client the server */
  dir: string;
  settings: () => ToolchainSettings;
  mcp: () => McpStatus;
  /** the folder a terminal starts in when the window names none */
  folder: () => string;
  /** for the tests: the pty, the platform, the environment, the registry's PATH and a program looked for */
  spawn?: PtySpawn;
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  pathMore?: () => string[];
  find?: (exe: string, path: string) => string | null;
  /** how long the output is gathered before it is sent (ms) */
  flushMs?: number;
}

interface Session { id: number; pty: PtyLike; owner: PtyOwner; out: string; timer: NodeJS.Timeout | null; ended: boolean }

/** node-pty, from the folder the installer unpacks it to (its programs and DLLs cannot run from inside app.asar), else
 *  as it is installed (the dev build) */
export function loadPty(resources: string | undefined = process.resourcesPath): PtySpawn {
  const req = createRequire(__filename);
  const unpacked = resources ? join(resources, 'app.asar.unpacked', 'node_modules', 'node-pty') : null;
  const pty = (unpacked && existsSync(unpacked) ? req(unpacked) : req('node-pty')) as typeof import('node-pty');
  return (file, args, o) => pty.spawn(file, args, o);
}

/** the variables a client in the tab is not to get from the app: Claude Code's mark that it runs inside another
 *  Claude Code (the app started from one), and Electron's own */
const DROP_ENV = ['CLAUDECODE', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE'];

export class PtyService {
  private readonly sessions = new Map<number, Session>();
  private nextId = 1;
  private spawner: PtySpawn | null;

  constructor(private readonly deps: PtyDeps) { this.spawner = deps.spawn ?? null; }

  /** a terminal for `owner` (its one before ends), in `req.dir` (checked by the caller) or the default folder */
  start(owner: PtyOwner, req: TermStartRequest): TermStartResult {
    this.ownerGone(owner.id);
    const platform = this.deps.platform ?? process.platform, win = platform === 'win32';
    const s = this.deps.settings(), status = this.deps.mcp();
    let dir = req.dir ?? this.deps.folder();
    if (!existsSync(dir)) dir = homedir();
    // the files that give the client the server: its own, and the one in the mcpServers form (Other's MIMIR_MCP_CONFIG)
    const server = status.running ? (() => {
      mkdirSync(this.deps.dir, { recursive: true });
      const write = (f: { name: string; text: string } | null) => { if (!f) return null; const p = join(this.deps.dir, f.name); writeFileSafeSync(p, f.text); return p; };
      const config = write(mcpClientFile('other', status.url, status.token));
      const own = s.mcpClient === 'codex' ? null : s.mcpClient === 'claude' || s.mcpClient === 'other' ? config : write(mcpClientFile(s.mcpClient, status.url, status.token));
      return { url: status.url, token: status.token, file: own, config };
    })() : null;
    const launch = mcpClientLaunch({ client: s.mcpClient, args: s.mcpClientArgs, command: s.mcpClientCommand, server, quote: win ? psQuote : shQuote });
    const base: Record<string, string | undefined> = { ...(this.deps.env ?? process.env) };
    for (const k of Object.keys(base)) if (DROP_ENV.includes(k.toUpperCase())) delete base[k];
    // (24-bit colours: xterm.js draws them; a terminal of its own on Linux and macOS says what it is)
    const envMore: Record<string, string> = { ...launch.env, COLORTERM: 'truecolor', ...(win ? {} : { TERM: 'xterm-256color' }) };
    if (!server) for (const k of Object.values(MCP_ENV)) delete base[k];
    const pathMore = win ? (this.deps.pathMore ?? registryPath)() : [];
    const has = (p: string) => !!p && existsSync(p);
    const wantClient = req.client !== false && !!launch.line;
    // (looked for on the PATH the shell gets: the app's, the toolchain's and the registry's as it is now. Other's
    // command is the user's: PowerShell says what it does not find, a cmdlet or a function of theirs being found too)
    const probe = terminalCommand({ dir, platform, env: base, vicePath: has(s.vicePath) ? s.vicePath : undefined, tassPath: has(s.tassPath) ? s.tassPath : undefined, pathMore, envMore, shell: true });
    const pathKey = Object.keys(probe.env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH';
    const found = !wantClient ? false : launch.client === 'other' ? true : !!(this.deps.find ?? ((e, p) => findOnPath(e, p, { platform, pathext: probe.env.PATHEXT })))(launch.exe, probe.env[pathKey] ?? '');
    const c = terminalCommand({
      dir, platform, env: base, java: s.javaPath || 'java', kickJar: has(s.kickJar) ? s.kickJar : undefined, vicePath: has(s.vicePath) ? s.vicePath : undefined, tassPath: has(s.tassPath) ? s.tassPath : undefined,
      pathMore, envMore, shell: true, run: wantClient ? { line: launch.line, exe: launch.exe, name: launch.name, found, install: launch.install } : null,
    });
    if (!this.spawner) this.spawner = loadPty();
    const env = Object.fromEntries(Object.entries(c.env).filter((e): e is [string, string] => typeof e[1] === 'string'));
    const pty = this.spawner(c.file, c.args, { name: 'xterm-256color', cols: req.cols, rows: req.rows, cwd: c.cwd, env });
    const id = this.nextId++;
    const ses: Session = { id, pty, owner, out: '', timer: null, ended: false };
    this.sessions.set(id, ses);
    pty.onData(d => this.data(ses, d));
    pty.onExit(e => this.exit(ses, e.exitCode));
    return {
      id, dir: c.cwd, client: launch.client, name: launch.name, line: wantClient ? launch.line : '', exe: launch.exe, found,
      connected: wantClient && found && launch.connected, server: !!server, install: launch.install, keyTail: server ? server.token.slice(-6) : '',
    };
  }

  write(owner: PtyOwner, id: number, data: string): void { const s = this.own(owner, id); if (s && !s.ended) s.pty.write(data); }
  resize(owner: PtyOwner, id: number, cols: number, rows: number): void { const s = this.own(owner, id); if (s && !s.ended) { try { s.pty.resize(cols, rows); } catch { /* it has just ended */ } } }
  stop(owner: PtyOwner, id: number): void { const s = this.own(owner, id); if (s) this.end(s); }
  /** the window `ownerId` went, or loads its page again: its terminal ends */
  ownerGone(ownerId: number): void { for (const s of [...this.sessions.values()]) if (s.owner.id === ownerId) this.end(s); }
  closeAll(): void { for (const s of [...this.sessions.values()]) this.end(s); }
  /** the terminals that run (the tests) */
  get count(): number { return this.sessions.size; }

  private own(owner: PtyOwner, id: number): Session | null { const s = this.sessions.get(id); return s && s.owner.id === owner.id ? s : null; }
  private data(s: Session, d: string): void {
    if (s.ended) return;
    s.out += d;
    if (!s.timer) s.timer = setTimeout(() => this.flush(s), this.deps.flushMs ?? 6);
  }
  private flush(s: Session): void {
    if (s.timer) { clearTimeout(s.timer); s.timer = null; }
    if (!s.out) return;
    const data = s.out; s.out = '';
    s.owner.send('term:data', { id: s.id, data });
  }
  private exit(s: Session, code: number): void {
    if (s.ended) return;
    this.flush(s);
    s.ended = true;
    this.sessions.delete(s.id);
    s.owner.send('term:exit', { id: s.id, code });
  }
  /** a terminal stopped: its shell and what runs in it are ended, and the window told */
  private end(s: Session): void {
    if (s.ended) return;
    try { s.pty.kill(); } catch { /* it has ended */ }
    this.exit(s, -1);
  }
}
