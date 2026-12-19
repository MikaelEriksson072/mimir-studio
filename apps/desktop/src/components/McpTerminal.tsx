/* The MCP tab (spec 13.11, MCP-fliken): a terminal with the AI client of Settings -> MCP in it (Claude Code as the app
 * comes), started in the project's folder and already connected to Mimir's MCP server, a tab of the re-assembler's
 * panel and of the Assembler's output. One terminal for the app (lib/terminal.ts): it goes on running while the tab is
 * not shown. The row over it says what runs and where, and what to do when the client is not on this computer, the
 * server is off, or the project or the settings have changed since it started. */
import { useEffect, useRef, useState } from 'react';
import { mcpClientInfo, type McpClientId } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { refreshMcp, useMcp } from '../store/mcp';
import { attachTerminal, detachTerminal, focusTerminal, retheme, startTerminal, stopTerminal, typeInTerminal, useTerm } from '../lib/terminal';

export interface McpTerminalProps {
  /** the project's folder, where the client starts (null: none, the folder the terminal button opens in) */
  dir: string | null;
  /** the client of the settings, its arguments and Other's command (a change since the start is said) */
  client: McpClientId;
  args: string;
  command: string;
  /** the tab is the one shown (an Assembler that is not shown keeps its tab, which then leaves the terminal alone) */
  shown: boolean;
  /** the window's theme (the terminal's colours follow it) */
  theme: string;
  /** Settings at the MCP page; the server switched on (Settings -> MCP's first setting) */
  onSettings: () => void;
  onServerOn: () => Promise<boolean>;
}

const sigOf = (p: Pick<McpTerminalProps, 'client' | 'args' | 'command'>) => JSON.stringify([p.client, p.args.trim(), p.client === 'other' ? p.command.trim() : '']);
const sameDir = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

export function McpTerminal(p: McpTerminalProps) {
  const { dir, shown } = p;
  const host = useRef<HTMLDivElement>(null);
  const t = useTerm(), status = useMcp(s => s.status);
  const [busy, setBusy] = useState(false);
  const info = mcpClientInfo(p.client), sig = sigOf(p);
  const start = (client = true) => { void startTerminal(dir, client, sig).then(() => focusTerminal()); };

  // the terminal drawn here while this tab is shown
  useEffect(() => {
    const el = host.current;
    if (!shown || !el) return;
    attachTerminal(el);
    return () => detachTerminal(el);
  }, [shown]);
  useEffect(() => { retheme(); }, [p.theme]);
  useEffect(() => { if (shown && !status) void refreshMcp(); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // the first time the tab is shown the client starts, once the server is known to listen; with the server off the
  // row asks first
  useEffect(() => {
    if (!shown || !status || useTerm.getState().state !== 'idle') return;
    if (status.running) start();
  }, [shown, status?.running]); // eslint-disable-line react-hooks/exhaustive-deps

  const serverOn = async (thenStart: boolean) => {
    setBusy(true);
    try { if (await p.onServerOn() && thenStart) start(); } finally { setBusy(false); }
  };

  const s = t.session, running = t.state === 'running', idle = t.state === 'idle';
  const name = s?.name ?? info.name;
  // what the row says besides how it stands (the first that applies)
  let note: React.ReactNode = null;
  if (idle && status && !status.running) {
    note = <><Icon name="warn" size={13} /><span>{status.error ? `Mimir's MCP server did not start: ${status.error}.` : `Mimir's MCP server is off: ${info.name} would not reach the project.`}</span>
      {!status.error && <button className="btn small primary" disabled={busy} onClick={() => void serverOn(true)} title="Settings → MCP → Let AI clients on this computer connect, switched on and saved">Switch the server on and start {info.name}</button>}
      <button className="btn small" onClick={() => start()} title={`${info.name} in the terminal without Mimir's tools`}>Start without it</button></>;
  } else if (idle && !status) {
    note = <span className="muted">The terminal is in the desktop app only.</span>;
  } else if (s && running && s.line && !s.found) {
    note = <><Icon name="warn" size={13} /><span>{s.name} (<span className="mono">{s.exe}</span>) is not on this computer.</span>
      {s.install && <button className="btn small primary" onClick={() => typeInTerminal(s.install!)} title={`Runs ${s.install} in this terminal (${s.name}'s own installer, from the internet), then Restart starts it`}>Install {s.name}</button>}
      <button className="btn small" onClick={p.onSettings} title="Settings → MCP: the client the tab starts, or the command of your own that starts it">Another client…</button></>;
  } else if (s && (running || t.state === 'ended') && t.sig !== sig) {
    note = <><Icon name="info" size={13} /><span>Settings → MCP have changed since it started: Restart starts {info.name}{p.args.trim() ? ' with the new arguments' : ''}.</span></>;
  } else if (s && running && s.line && !s.connected && status?.running) {
    note = <><Icon name="info" size={13} /><span>The server is on now: {s.name} was started without it.</span></>;
  } else if (s && running && s.connected && status && !status.running) {
    note = <><Icon name="warn" size={13} /><span>Mimir's MCP server is off: {s.name} no longer reaches the project.</span>
      <button className="btn small" disabled={busy} onClick={() => void serverOn(false)}>Switch it on</button></>;
  } else if (s && running && s.connected && status?.running && status.token.slice(-6) !== s.keyTail) {
    note = <><Icon name="warn" size={13} /><span>Mimir's key has changed since {s.name} started: it is refused until it is started again.</span></>;
  } else if (s && running && dir && !sameDir(s.dir, dir)) {
    note = <><Icon name="info" size={13} /><span>It runs in {baseName(s.dir)}; the project open is {baseName(dir)}.</span></>;
  }

  const state = t.state === 'starting' ? `Starting ${name}…`
    : t.state === 'error' ? `The terminal could not start${t.error ? `: ${t.error}` : ''}`
    : t.state === 'ended' ? (t.code === -1 ? 'Stopped' : `Ended (exit code ${t.code})`)
    : running && s ? (s.line ? (s.found ? `${s.name}${s.connected ? ', connected to Mimir' : ''}` : 'PowerShell') : 'PowerShell')
    : '';
  return (
    <section className="mcp-term" aria-label="MCP terminal">
      <div className="scr-pane-bar mcp-term-bar">
        <span className={cx('pill', running ? (s?.connected ? 'hi' : 'mid') : t.state === 'error' ? 'lo' : 'mid')} role="status">{state || info.name}</span>
        {s && <span className="muted small mono mcp-term-where" title={`${s.line ? `> ${s.line}\n` : ''}in ${s.dir}`}>{s.dir}</span>}
        <span className="grow" />
        <button className="btn small" disabled={t.state === 'starting'} onClick={() => start()} title={`${idle ? 'Start' : 'Start again'}: ${info.name} in a new terminal in ${dir ? baseName(dir) : 'the project\'s folder'}${running ? ' (the one running ends)' : ''}`}><Icon name="refresh" size={13} />{idle ? 'Start' : 'Restart'}</button>
        <button className="btn small" disabled={!running} onClick={() => void stopTerminal()} title="End the terminal and what runs in it"><Icon name="x" size={13} />Stop</button>
        <button className="icon-btn" onClick={p.onSettings} aria-label="MCP settings" title="Settings → MCP: the client the tab starts (Claude Code, Codex, Gemini CLI, Copilot CLI or a command of your own), its arguments and the server"><Icon name="sliders" size={14} /></button>
      </div>
      {note && <div className="mcp-term-note small" role="note">{note}</div>}
      <div className="mcp-term-host" ref={host} />
    </section>
  );
}
