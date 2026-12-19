/* Node-only: opens a terminal window in a folder, with the toolchain at hand: VICE's and 64tass's folders on PATH and,
 * on Windows, a `kickass` command that runs KickAss.jar with the configured Java. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';

export interface TerminalLaunch {
  dir: string;
  java?: string; kickJar?: string; vicePath?: string;
  /** 64tass: its folder goes on PATH too (spec 11.8) */
  tassPath?: string;
  platform?: NodeJS.Platform;
  /** the environment to extend (default: this process's) */
  env?: Record<string, string | undefined>;
}

export interface TerminalCommand { file: string; args: string[]; cwd: string; env: Record<string, string | undefined> }

/** A program the terminal starts once its shell is up (the MCP tab's AI client, spec 13.11): the command line as it is
 *  typed in the shell (PowerShell on Windows), the program it starts and its name. `found` false: it is not on this
 *  computer, and the shell says so (with `install`, the command that installs it) instead of an error of its own. */
export interface TerminalRun { line: string; exe: string; name: string; found: boolean; install?: string | null }

/** a text in single quotes, as PowerShell reads it ('' is a ') */
export const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`;
/** a text in single quotes, as a POSIX shell reads it */
export const shQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * What to start. Windows: PowerShell in a console of its own (Windows 11 shows it in the default terminal app),
 * with `kickass` defined and a line saying so. macOS: Terminal.app in the folder. Elsewhere: x-terminal-emulator.
 * `shell`: the shell itself, for a pseudo-terminal of the app's own (the MCP tab): PowerShell on Windows, else the
 * user's login shell; with `run`, the program is started in it, and the shell is there when it ends.
 */
export function terminalCommand(o: TerminalLaunch & { shell?: boolean; run?: TerminalRun | null; pathMore?: string[]; envMore?: Record<string, string> }): TerminalCommand {
  const platform = o.platform ?? process.platform;
  const base = o.env ?? process.env;
  const env: Record<string, string | undefined> = { ...base, ...o.envMore };
  const sep = platform === 'win32' ? ';' : ':';
  const pathKey = Object.keys(base).find(k => k.toUpperCase() === 'PATH') ?? 'PATH';
  const dirOf = (p: string) => (platform === 'win32' ? win32 : posix).dirname(p);
  const onPath = [o.vicePath, o.tassPath].filter((p): p is string => !!p).map(dirOf);
  // (the folders the registry has now, after the rest: a program installed since the app started is found)
  const more = (o.pathMore ?? []).filter(d => !(base[pathKey] ?? '').split(sep).some(p => p.toLowerCase() === d.toLowerCase()));
  if (onPath.length || more.length) env[pathKey] = [...new Set(onPath), base[pathKey], ...new Set(more)].filter(Boolean).join(sep);
  if (o.kickJar) { env.KICKASS_JAR = o.kickJar; env.MIMIR_JAVA = o.java || 'java'; }
  const run = o.run ?? null;
  if (platform === 'win32') {
    const hint = [o.kickJar && 'kickass <file.asm> runs Kick Assembler', o.tassPath && '64tass -a -C <file.asm> runs 64tass', o.vicePath && 'x64sc <file.prg> starts VICE'].filter(Boolean).join(', ');
    const script = [
      o.kickJar ? 'function global:kickass { & $env:MIMIR_JAVA -jar $env:KICKASS_JAR @args }' : '',
      `Write-Host ${psQuote(`Mimir Studio terminal${hint ? `: ${hint}` : ''}`)} -ForegroundColor DarkGray`,
      ...(run ? runLines(run, (t, c) => `Write-Host ${psQuote(t)}${c ? ` -ForegroundColor ${c === 'warn' ? 'Yellow' : 'DarkGray'}` : ''}`) : []),
    ].filter(Boolean).join('; ');
    return { file: 'powershell.exe', args: ['-NoLogo', '-NoExit', '-Command', script], cwd: o.dir, env };
  }
  if (o.shell) {
    const sh = base.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    if (!run) return { file: sh, args: ['-l'], cwd: o.dir, env };
    const lines = runLines(run, t => `printf '%s\\n' ${shQuote(t)}`);
    return { file: sh, args: ['-l', '-c', `${lines.join('; ')}; exec ${shQuote(sh)} -l`], cwd: o.dir, env };
  }
  if (platform === 'darwin') return { file: 'open', args: ['-a', 'Terminal', o.dir], cwd: o.dir, env };
  return { file: 'x-terminal-emulator', args: [], cwd: o.dir, env };
}

/** the shell's lines that start `run` (and say what they start), or say it is not on this computer */
function runLines(run: TerminalRun, say: (text: string, colour?: 'dim' | 'warn') => string): string[] {
  if (!run.line) return [];
  if (!run.found) return [
    say(`${run.name} (${run.exe}) is not on this computer, or not on its PATH.`, 'warn'),
    ...(run.install ? [say(`It is installed with this command (in this terminal): ${run.install}`, 'warn'), say('Then start it again with the MCP tab\'s Restart button.', 'warn')] : [say('Install it, or set the command that starts it in Settings -> MCP.', 'warn')]),
  ];
  return [say(`> ${run.line}`, 'dim'), run.line];
}

/** `exe` looked for as a shell finds it: a path as it is, else in each folder of `path` with each of the extensions a
 *  command takes there (Windows: PATHEXT's and .ps1, which PowerShell runs). Returns where it is, or null. */
export function findOnPath(exe: string, path: string, o: { platform?: NodeJS.Platform; pathext?: string; exists?: (p: string) => boolean } = {}): string | null {
  const platform = o.platform ?? process.platform, win = platform === 'win32';
  const exists = o.exists ?? existsSync;
  const exts = win ? ['', ...(o.pathext ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean), '.PS1'] : [''];
  const withExt = (p: string) => { for (const e of exts) { const f = p + e.toLowerCase(); if (exists(f)) return f; } return null; };
  if (!exe) return null;
  if (/[\\/]/.test(exe)) return withExt(exe);
  const P = win ? win32 : posix;
  for (const dir of path.split(win ? ';' : ':')) {
    const d = dir.trim().replace(/^"(.*)"$/, '$1');
    if (!d) continue;
    const f = withExt(P.join(d, exe));
    if (f) return f;
  }
  return null;
}

/** `%NAME%` in a Windows path set to the variable's value (a REG_EXPAND_SZ PATH); one not set stays as it is */
export const expandWinVars = (s: string, env: Record<string, string | undefined>): string =>
  s.replace(/%([^%;]+)%/g, (all, name: string) => { const k = Object.keys(env).find(x => x.toUpperCase() === name.toUpperCase()); return k && env[k] != null ? env[k]! : all; });

/** the user's and the machine's PATH as the registry has them now (Windows), their folders in order: what a terminal
 *  opened now would get. `query` runs reg.exe (the tests give its output) */
export function registryPath(env: Record<string, string | undefined> = process.env, query: (key: string) => string = regQuery): string[] {
  const keys = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'];
  const out: string[] = [];
  for (const key of [keys[1], keys[0]]) {
    let text = '';
    try { text = query(key); } catch { continue; }
    const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(text);
    if (m) out.push(...expandWinVars(m[1].trim(), env).split(';').map(d => d.trim()).filter(Boolean));
  }
  return [...new Set(out)];
}
const regQuery = (key: string): string => execFileSync('reg.exe', ['query', key, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * The cmd.exe command line that opens `c` in a console window of its own: `start "title" /D "dir" file args`.
 * A console program started directly from the app would get the app's (empty) standard handles, and PowerShell
 * reads end of input there and exits; `start` gives it a new console instead. Arguments are quoted, and none may
 * hold a `"` (Windows paths cannot).
 */
export function windowsStartLine(c: TerminalCommand, title = 'Mimir Studio'): string {
  const q = (s: string) => { if (s.includes('"')) throw new Error(`cannot pass ${s} to a terminal`); return /[\s&|<>^()%!,;=]/.test(s) || !s ? `"${s}"` : s; };
  return `/d /c start "${title}" /D ${q(c.cwd)} ${[c.file, ...c.args].map(q).join(' ')}`;
}

/** Start the terminal detached (it outlives the app). Resolves once it has started. */
export function launchTerminal(o: TerminalLaunch): Promise<number> {
  const c = terminalCommand(o);
  const win = (o.platform ?? process.platform) === 'win32';
  const [file, args] = win ? ['cmd.exe', [windowsStartLine(c)]] : [c.file, c.args];
  return new Promise((ok, fail) => {
    // on Windows cmd.exe only runs `start` and exits, so its own window stays hidden
    const child = spawn(file, args, { cwd: c.cwd, env: c.env, shell: false, detached: true, stdio: 'ignore', windowsHide: win, windowsVerbatimArguments: win });
    child.once('error', e => fail(new Error(`could not start a terminal (${c.file}): ${e.message}`)));
    child.once('spawn', () => { child.unref(); ok(child.pid ?? -1); });
  });
}
