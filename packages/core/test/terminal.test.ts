/* The terminal button: what is started (on Windows PowerShell through `cmd /c start`, which gives it a console of
 * its own), and that the PowerShell it opens has VICE on PATH and a working `kickass` command. The real run drops
 * -NoExit and appends checks, so the shell exits on its own. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expandWinVars, findKickAssJar, findOnPath, findVice, registryPath, terminalCommand, windowsStartLine } from '../src/node';

describe('terminal command', () => {
  it('opens PowerShell on Windows with VICE on PATH and kickass defined', () => {
    const c = terminalCommand({ dir: 'C:\\work', platform: 'win32', java: 'C:\\jdk\\bin\\java.exe', kickJar: 'C:\\C64\\KickAss.jar', vicePath: 'C:\\VICE\\bin\\x64sc.exe', env: { Path: 'C:\\Windows', HOME: 'h' } });
    expect(c.file).toBe('powershell.exe');
    expect(c.args.slice(0, 3)).toEqual(['-NoLogo', '-NoExit', '-Command']);
    expect(c.args[3]).toBe("function global:kickass { & $env:MIMIR_JAVA -jar $env:KICKASS_JAR @args }; Write-Host 'Mimir Studio terminal: kickass <file.asm> runs Kick Assembler, x64sc <file.prg> starts VICE' -ForegroundColor DarkGray");
    expect(c.cwd).toBe('C:\\work');
    // the existing PATH key keeps its spelling (Windows has "Path")
    expect(c.env).toMatchObject({ Path: 'C:\\VICE\\bin;C:\\Windows', HOME: 'h', KICKASS_JAR: 'C:\\C64\\KickAss.jar', MIMIR_JAVA: 'C:\\jdk\\bin\\java.exe' });
  });

  it('puts 64tass\'s folder on PATH too, after VICE\'s', () => {
    const c = terminalCommand({ dir: 'C:\\work', platform: 'win32', tassPath: 'C:\\Mimir\\resources\\64tass\\64tass.exe', vicePath: 'C:\\VICE\\bin\\x64sc.exe', env: { Path: 'C:\\Windows' } });
    expect(c.env.Path).toBe('C:\\VICE\\bin;C:\\Mimir\\resources\\64tass;C:\\Windows');
    expect(c.args[3]).toBe("Write-Host 'Mimir Studio terminal: 64tass -a -C <file.asm> runs 64tass, x64sc <file.prg> starts VICE' -ForegroundColor DarkGray");
  });

  it('works without a toolchain', () => {
    const c = terminalCommand({ dir: 'C:\\work', platform: 'win32', env: { Path: 'C:\\Windows' } });
    expect(c.args[3]).toBe("Write-Host 'Mimir Studio terminal' -ForegroundColor DarkGray");
    expect(c.env).toEqual({ Path: 'C:\\Windows' });
  });

  it('opens it on Windows through `start`, so PowerShell gets a console of its own', () => {
    const c = terminalCommand({ dir: 'C:\\my work', platform: 'win32', kickJar: 'C:\\C64\\KickAss.jar', env: { Path: 'C:\\Windows' } });
    expect(windowsStartLine(c)).toBe(`/d /c start "Mimir Studio" /D "C:\\my work" powershell.exe -NoLogo -NoExit -Command "${c.args[3]}"`);
    expect(windowsStartLine({ ...c, cwd: 'C:\\w', args: ['-NoExit'] })).toBe('/d /c start "Mimir Studio" /D C:\\w powershell.exe -NoExit');
    expect(() => windowsStartLine({ ...c, args: ['say "hi"'] })).toThrow(/cannot pass/);
  });

  it('opens Terminal.app on macOS and x-terminal-emulator elsewhere', () => {
    expect(terminalCommand({ dir: '/w', platform: 'darwin', env: {} })).toMatchObject({ file: 'open', args: ['-a', 'Terminal', '/w'] });
    expect(terminalCommand({ dir: '/w', platform: 'linux', vicePath: '/opt/vice/bin/x64sc', env: { PATH: '/usr/bin' } })).toMatchObject({ file: 'x-terminal-emulator', args: [], cwd: '/w', env: { PATH: '/opt/vice/bin:/usr/bin' } });
  });
});

const vice = process.env.VICE || findVice();
const jar = process.env.KICKASS_JAR || findKickAssJar();

describe.skipIf(process.platform !== 'win32')('the PowerShell it opens', () => {
  it('starts in the folder, finds x64sc and assembles with kickass', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-term-'));
    try {
      await writeFile(join(dir, 't.asm'), '.pc = $c000\n rts\n');
      const c = terminalCommand({ dir, java: 'java', kickJar: jar ?? undefined, vicePath: vice ?? undefined });
      const checks = ["'cwd=' + (Get-Location).Path", ...(vice ? ["'vice=' + (Get-Command x64sc).Source"] : []), ...(jar ? ['kickass t.asm -odir out | Out-Null', "'prg=' + (Test-Path out\\t.prg)"] : [])];
      const r = spawnSync(c.file, [...c.args.filter(a => a !== '-NoExit').slice(0, -1), `${c.args[c.args.length - 1]}; ${checks.join('; ')}`], { cwd: c.cwd, env: c.env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain('Mimir Studio terminal');
      expect(r.stdout).toContain(`cwd=${dir}`);
      if (vice) expect(r.stdout.toLowerCase()).toContain(`vice=${vice.toLowerCase()}`);
      if (jar) { expect(r.stdout).toContain('prg=True'); expect(existsSync(join(dir, 'out', 't.prg'))).toBe(true); }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 90_000);
});

describe('the MCP tab\'s shell (spec 13.11)', () => {
  const run = { line: "claude --mcp-config 'C:\\data\\mcp-client.json'", exe: 'claude', name: 'Claude Code', found: true, install: 'irm https://claude.ai/install.ps1 | iex' };
  it('starts the client in PowerShell after the toolchain\'s line, and says what it runs', () => {
    const c = terminalCommand({ dir: 'C:\\work', platform: 'win32', shell: true, run, env: { Path: 'C:\\Windows' }, envMore: { MIMIR_MCP_KEY: 'k' } });
    expect(c.file).toBe('powershell.exe');
    expect(c.args.slice(0, 3)).toEqual(['-NoLogo', '-NoExit', '-Command']);
    expect(c.args[3]).toBe("Write-Host 'Mimir Studio terminal' -ForegroundColor DarkGray; Write-Host '> claude --mcp-config ''C:\\data\\mcp-client.json''' -ForegroundColor DarkGray; claude --mcp-config 'C:\\data\\mcp-client.json'");
    expect(c.env.MIMIR_MCP_KEY).toBe('k');
  });
  it('says how a client that is not there is installed, instead of PowerShell\'s error', () => {
    const c = terminalCommand({ dir: 'C:\\work', platform: 'win32', shell: true, run: { ...run, found: false }, env: { Path: 'C:\\Windows' } });
    expect(c.args[3]).not.toContain('; claude');
    expect(c.args[3]).toContain("Write-Host 'Claude Code (claude) is not on this computer, or not on its PATH.' -ForegroundColor Yellow");
    expect(c.args[3]).toContain('irm https://claude.ai/install.ps1 | iex');
    const other = terminalCommand({ dir: 'C:\\work', platform: 'win32', shell: true, run: { ...run, found: false, install: null }, env: { Path: 'C:\\Windows' } });
    expect(other.args[3]).toContain('Settings -> MCP');
  });
  it('puts the registry\'s folders after the PATH the app has, without the ones it has', () => {
    const c = terminalCommand({ dir: 'C:\\w', platform: 'win32', shell: true, vicePath: 'C:\\VICE\\bin\\x64sc.exe', env: { Path: 'C:\\Windows;C:\\Users\\u\\.local\\bin' }, pathMore: ['c:\\windows', 'C:\\Users\\u\\.local\\bin', 'C:\\Users\\u\\AppData\\Roaming\\npm'] });
    expect(c.env.Path).toBe('C:\\VICE\\bin;C:\\Windows;C:\\Users\\u\\.local\\bin;C:\\Users\\u\\AppData\\Roaming\\npm');
  });
  it('runs the client in the login shell elsewhere, which stays when it ends', () => {
    const c = terminalCommand({ dir: '/w', platform: 'linux', shell: true, run: { ...run, line: "claude --mcp-config '/d/m.json'" }, env: { PATH: '/usr/bin', SHELL: '/bin/zsh' } });
    expect(c.file).toBe('/bin/zsh');
    expect(c.args).toEqual(['-l', '-c', "printf '%s\\n' '> claude --mcp-config '\\''/d/m.json'\\'''; claude --mcp-config '/d/m.json'; exec '/bin/zsh' -l"]);
    expect(terminalCommand({ dir: '/w', platform: 'darwin', shell: true, env: {} })).toMatchObject({ file: '/bin/zsh', args: ['-l'] });
  });
  it('finds a program on PATH as PowerShell does: PATHEXT\'s extensions and .ps1', () => {
    const files = new Set(['c:\\a\\codex.cmd', 'c:\\b\\claude.exe', 'c:\\b\\gemini.ps1', 'c:\\tools\\my agent.exe']);
    const exists = (p: string) => files.has(p.toLowerCase());
    const o = { platform: 'win32' as const, pathext: '.COM;.EXE;.BAT;.CMD', exists };
    expect(findOnPath('claude', 'C:\\a;"C:\\b"', o)?.toLowerCase()).toBe('c:\\b\\claude.exe');
    expect(findOnPath('codex', 'C:\\a;C:\\b', o)?.toLowerCase()).toBe('c:\\a\\codex.cmd');
    expect(findOnPath('gemini', 'C:\\a;C:\\b', o)?.toLowerCase()).toBe('c:\\b\\gemini.ps1');
    expect(findOnPath('C:\\Tools\\my agent', '', o)?.toLowerCase()).toBe('c:\\tools\\my agent.exe');
    expect(findOnPath('copilot', 'C:\\a;C:\\b', o)).toBeNull();
    expect(findOnPath('', 'C:\\a', o)).toBeNull();
  });
  it('reads the user\'s and the machine\'s PATH from reg.exe\'s answer, the variables in it set', () => {
    const answers: Record<string, string> = {
      'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment': '\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\...\\Environment\r\n    Path    REG_EXPAND_SZ    %SystemRoot%\\system32;C:\\Program Files\\Git\\cmd\r\n\r\n',
      'HKCU\\Environment': '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;%NOPE%\\x;C:\\Program Files\\Git\\cmd;\r\n\r\n',
    };
    expect(registryPath({ SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\u' }, k => answers[k])).toEqual(['C:\\Windows\\system32', 'C:\\Program Files\\Git\\cmd', 'C:\\Users\\u\\.local\\bin', '%NOPE%\\x']);
    expect(registryPath({}, () => { throw new Error('no reg.exe'); })).toEqual([]);
    expect(expandWinVars('%userprofile%\\a;%X%', { USERPROFILE: 'C:\\U' })).toBe('C:\\U\\a;%X%');
  });
});
