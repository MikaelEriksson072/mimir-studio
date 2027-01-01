/* The MCP tab's terminal in the window (spec 13.11, MCP-fliken): one xterm.js terminal for the app, kept while the tab
 * is not shown (its element is taken out of the page and put back, with what it wrote), drawn in whichever MCP tab is
 * shown, the re-assembler's or the Assembler's, or beside the song in SidTracker. The shell and the AI client run in the main process
 * (electron/main/pty.ts): what they write comes here, the keys typed go there. */
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { create } from 'zustand';
import type { TermStartResult } from '../../shared/terminal';

/** how the terminal stands: none started yet, starting, running, ended (its shell exited or it was stopped), or it
 *  could not start (`error`) */
export type TermState = 'idle' | 'starting' | 'running' | 'ended' | 'error';
interface TermStore {
  state: TermState;
  /** the terminal running, or the last one */
  session: TermStartResult | null;
  /** the shell's exit code once it ended (-1: stopped) */
  code: number | null;
  error: string | null;
  /** the settings it was started with, in a word (the tab says when they have changed since) */
  sig: string;
}
export const useTerm = create<TermStore>(() => ({ state: 'idle', session: null, code: null, error: null, sig: '' }));

const kr = typeof window !== 'undefined' ? window.kr : undefined;

let term: Terminal | null = null;
let fit: FitAddon | null = null;
/** the terminal's own element, moved from one MCP tab to the other; opened in the first one shown */
let box: HTMLDivElement | null = null;
let opened = false;
let watching: ResizeObserver | null = null;
/** what the browser says of the terminal: it is in view, or not (`watchSight`) */
let sight: IntersectionObserver | null = null;
let inView = true;
let host: HTMLElement | null = null;
let unsub: (() => void)[] = [];
/** the starts asked for: an answer that comes after a newer start is left */
let asked = 0;

/** the colours of the window's theme, read from its CSS (tokens.css) */
function themeNow(): ITheme {
  const css = getComputedStyle(document.documentElement), v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
  const light = document.documentElement.dataset.theme === 'light' || (document.documentElement.dataset.theme !== 'dark' && matchMedia('(prefers-color-scheme: light)').matches);
  const base: ITheme = { background: v('--editor', '#14141a'), foreground: v('--fg', '#dedde9'), cursor: v('--accent', '#8b80f9'), cursorAccent: v('--editor', '#14141a'), selectionBackground: v('--sel-strong', 'rgba(139,128,249,0.32)') };
  // (a light theme's palette dark enough to read on its light background: the default's yellow and white are not)
  return light ? { ...base, black: '#1d1b2a', red: '#c8372f', green: '#3a8a1e', yellow: '#946200', blue: '#2f6fd0', magenta: '#7c3aed', cyan: '#0d7d71', white: '#87849b',
    brightBlack: '#54516a', brightRed: '#c2410c', brightGreen: '#18864f', brightYellow: '#a86a00', brightBlue: '#2356c4', brightMagenta: '#be185d', brightCyan: '#1d8f9e', brightWhite: '#3a3850' } : base;
}

function made(): { term: Terminal; fit: FitAddon; box: HTMLDivElement } {
  if (term && fit && box) return { term, fit, box };
  const t = new Terminal({
    fontFamily: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace', fontSize: 13, lineHeight: 1.15, cursorBlink: true, scrollback: 5000,
    allowProposedApi: false, theme: themeNow(), convertEol: false,
    // (the pseudo-terminal is Windows' ConPTY, which redraws the lines itself as the width changes)
    ...(navigator.userAgent.includes('Windows') ? { windowsPty: { backend: 'conpty' as const } } : {}),
  });
  const f = new FitAddon();
  t.loadAddon(f);
  const b = document.createElement('div');
  b.className = 'term-box';
  // the keys typed in the terminal are its own: the window's shortcuts (F5, Ctrl+S, Esc, …) do not see them
  b.addEventListener('keydown', e => e.stopPropagation());
  // Ctrl+C copies what is selected (else it is the terminal's Ctrl+C, which stops what runs), Ctrl+V pastes (the
  // browser's paste, which the terminal takes), and Ctrl+Shift+C/V do the same as in Windows Terminal
  t.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true;
    const k = e.key.toLowerCase();
    if (k === 'c' && (e.shiftKey || t.hasSelection())) { const s = t.getSelection(); if (s) void navigator.clipboard.writeText(s).catch(() => null); if (!e.shiftKey) t.clearSelection(); e.preventDefault(); return false; }
    if (k === 'v') return false;
    return true;
  });
  t.onData(data => { const s = useTerm.getState(); if (s.state === 'running' && s.session) void kr?.termWrite({ id: s.session.id, data }).catch(() => null); });
  t.onResize(({ cols, rows }) => { const s = useTerm.getState(); if (s.state === 'running' && s.session) void kr?.termResize({ id: s.session.id, cols, rows }).catch(() => null); });
  term = t; fit = f; box = b;
  if (kr) {
    unsub = [
      kr.onTermData(e => { if (e.id === useTerm.getState().session?.id) t.write(e.data); }),
      kr.onTermExit(e => {
        const s = useTerm.getState();
        if (e.id !== s.session?.id || s.state !== 'running') return;
        useTerm.setState({ state: 'ended', code: e.code });
        t.write(`\r\n\x1b[90m[${e.code === -1 ? 'The terminal was stopped' : `The terminal ended (exit code ${e.code})`}: Restart starts it again]\x1b[0m\r\n`);
      }),
    ];
  }
  return { term: t, fit: f, box: b };
}

/** the size fitted to the element it is in (none while that has no room: the tab folded; nor while the terminal is not
 *  said to be in view: see `watchSight`) */
function fitNow(): void {
  if (!inView || !fit || !box?.isConnected || !box.clientWidth || !box.clientHeight) return;
  try { fit.fit(); } catch { /* not laid out yet */ }
}

/** the terminal fitted as it comes into view, and not before the browser has said that it has. xterm holds its drawing
 *  from when it is told that it is out of view until it is told that it is in view, which is a moment after it is there.
 *  Given a size in between, it has its new number of lines and its old height, and when the next frame comes before the
 *  word does, it scrolls by that height: moved to a lower place it stayed at its first lines, and neither the wheel nor
 *  what was written moved it, until a key was typed. */
function watchSight(b: HTMLElement): void {
  const screen = b.querySelector('.xterm-screen');
  if (!screen) return;
  sight = new IntersectionObserver(seen => {
    inView = seen[seen.length - 1].isIntersecting;
    // (xterm watches the same element, and may be told after this is: by the next frame it has been)
    if (inView) requestAnimationFrame(() => fitNow());
  });
  sight.observe(screen);
}

/** the terminal drawn in `el` (an MCP tab's), and fitted to it as it changes size */
export function attachTerminal(el: HTMLElement): void {
  const { term: t, box: b } = made();
  if (b.parentElement !== el) el.appendChild(b);
  host = el;
  if (!opened) { t.open(b); opened = true; watchSight(b); }
  t.options.theme = themeNow();
  watching?.disconnect();
  watching = new ResizeObserver(() => fitNow());
  watching.observe(el);
  // (moved from one place to another at once, it was never out of view, and nothing more is said of it)
  requestAnimationFrame(() => fitNow());
}
/** the terminal taken out of `el` (its tab is no longer shown): it goes on running, and keeps what it wrote */
export function detachTerminal(el: HTMLElement): void {
  if (host !== el) return;
  watching?.disconnect(); watching = null;
  if (box?.parentElement === el) el.removeChild(box);
  host = null;
}
export function focusTerminal(): void { term?.focus(); }
/** the colours again (the window's theme changed) */
export function retheme(): void { if (term) term.options.theme = themeNow(); }

/** the terminal started (the one running ends first) in `dir`, with the client of Settings -> MCP in it (`client`
 *  false: the shell alone) */
export async function startTerminal(dir: string | null, client = true, sig = ''): Promise<TermStartResult | null> {
  if (!kr) { useTerm.setState({ state: 'error', error: 'The terminal is in the desktop app only.' }); return null; }
  const { term: t } = made();
  fitNow();
  const n = ++asked;
  // (the one before is ended by the main process as this one starts: what it still says is left)
  useTerm.setState({ state: 'starting', session: null, error: null, code: null, sig });
  t.reset();
  try {
    const r = await kr.termStart({ cols: Math.max(2, t.cols), rows: Math.max(1, t.rows), ...(dir ? { dir } : {}), client });
    if (n !== asked) { void kr.termStop({ id: r.id }).catch(() => null); return null; }
    useTerm.setState({ state: 'running', session: r });
    // (the size may have changed while it started)
    fitNow();
    void kr.termResize({ id: r.id, cols: t.cols, rows: t.rows }).catch(() => null);
    return r;
  } catch (e) {
    if (n !== asked) return null;
    const msg = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
    useTerm.setState({ state: 'error', error: msg });
    t.write(`\x1b[31mThe terminal could not start: ${msg}\x1b[0m\r\n`);
    return null;
  }
}
/** the terminal stopped: its shell and what runs in it end */
export async function stopTerminal(): Promise<void> {
  const s = useTerm.getState();
  asked++;
  if (s.session && s.state === 'running') await kr?.termStop({ id: s.session.id }).catch(() => null);
  else if (s.state === 'starting') useTerm.setState({ state: 'ended', code: -1 });
}
/** a command typed in the terminal and run (Enter after it): the install command of a client */
export function typeInTerminal(line: string): void {
  const s = useTerm.getState();
  if (s.state !== 'running' || !s.session) return;
  void kr?.termWrite({ id: s.session.id, data: `${line}\r` }).catch(() => null);
  term?.focus();
}
/** what the terminal shows, as text (the tests, and Copy) */
export function terminalText(): string {
  if (!term) return '';
  const b = term.buffer.active, lines: string[] = [];
  for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join('\n');
}
/** everything taken down (the tests' page goes) */
export function disposeTerminal(): void { for (const u of unsub) u(); unsub = []; watching?.disconnect(); sight?.disconnect(); sight = null; inView = true; term?.dispose(); term = null; fit = null; box = null; opened = false; host = null; }
