/* User scripts run in a worker of their own (spec 10.3), so that a script that loops does not stop the window; Stop
 * ends the worker. Python scripts have a second one: Python (Pyodide) is loaded into it when the first one runs, or
 * when one is opened (warmPython), and stays loaded until Stop ends that worker. */
import * as Comlink from 'comlink';
import type { ScriptEnv, ScriptPadsNow, ScriptRun, UserScript } from '@mimir/core';
import { useScripts } from '../store/scripts';
import type { ScriptApi, ScriptRunOpts } from '../workers/script.worker';
import { guiEnd, guiSaid, guiStart, guiTook } from './scriptgui';
import { guiMemory } from './scriptgui-wire';
export type { ScriptRunOpts };

type Kind = 'py' | 'other';
/** `gui`: the memory the worker shares with the window, for what is done in a script's windows (null: none here) */
const workers: Partial<Record<Kind, { worker: Worker; remote: Comlink.Remote<ScriptApi>; gui: SharedArrayBuffer | null }>> = {};
/** the worker a run is going on in */
let running: Kind | null = null;
let reject: ((e: Error) => void) | null = null;

const workerOf = (kind: Kind) => {
  let w = workers[kind];
  if (!w) {
    // (the options are written out twice: the bundler reads them as they stand)
    const worker = kind === 'py' ? new Worker(new URL('../workers/script.worker.ts', import.meta.url), { type: 'module', name: 'mimir-python' })
      : new Worker(new URL('../workers/script.worker.ts', import.meta.url), { type: 'module', name: 'mimir-script' });
    // what a run says about its windows comes as messages beside Comlink's own (which have an id, and these none)
    worker.addEventListener('message', (e: MessageEvent) => {
      const d = e.data as { mimirGui?: unknown; mimirGuiTook?: boolean; mimirPads?: ScriptPadsNow } | null;
      if (running !== kind || !d) return;
      // what the run's scratchpads hold now (the Scratchpads window shows them as the run goes on)
      if (d.mimirPads) { const now = { ...(useScripts.getState().livePads ?? {}) }; for (const p of d.mimirPads) now[p.name] = p.bytes; useScripts.getState().set({ livePads: now }); return; }
      if (d.mimirGui) guiSaid(d.mimirGui as Parameters<typeof guiSaid>[0]); else if (d.mimirGuiTook) guiTook();
    });
    w = workers[kind] = { worker, remote: Comlink.wrap<ScriptApi>(worker), gui: guiMemory() };
  }
  return w;
};
/** where Python's files are: the folder pyodide/ beside the page (electron.vite.config.ts puts them there) */
const pythonUrl = (): string => new URL('pyodide/', document.baseURI).href;

/** Load Python ahead of its first run (a Python script is shown): nothing is said when it fails, the run says it. */
export function warmPython(): void {
  if (running) return;
  void workerOf('py').remote.python(pythonUrl()).catch(() => { /* the run says why */ });
}

/** Run a script that checked ok; rejects with "stopped" when stopScript() ends the run. `windows` false: the run has
 *  no windows of its own (gui.available is false): one an MCP client asked for, which nobody is there to answer. */
export function runScriptInWorker(env: ScriptEnv, script: Pick<UserScript, 'source' | 'lang' | 'code' | 'pads' | 'init'>, opts: ScriptRunOpts = {}, windows = true): Promise<ScriptRun> {
  const kind: Kind = script.code === 'py' ? 'py' : 'other', { remote, gui } = workerOf(kind);
  if (kind === 'py') opts = { ...opts, python: pythonUrl() };
  // a JavaScript or Python script has windows (gui): what is done in them goes to this run
  if (script.code && gui && windows) { opts = { ...opts, gui }; guiStart(gui); }
  const files = env.files.map(f => ({ load: f.load, bytes: f.bytes }));
  return new Promise<ScriptRun>((ok, fail) => {
    reject = fail; running = kind;
    // (a run starts its scratchpads anew: what it tells of them while it goes on is kept until the next run starts)
    useScripts.getState().set({ livePads: {} });
    remote.run({ files, names: new Map(env.names) }, { source: script.source, lang: script.lang, ...(script.code ? { code: script.code } : {}), pads: script.pads.map(({ bytes: _, ...p }) => p), ...(script.init ? { init: script.init } : {}) }, opts)
      .then(r => { reject = null; running = null; guiEnd(); ok(r); }, e => { reject = null; running = null; guiEnd(); fail(e instanceof Error ? e : new Error(String(e))); });
  });
}

/** End the run going on: its worker is ended (the next run starts another). */
export function stopScript(): void {
  const kind = running ?? 'other';
  workers[kind]?.worker.terminate(); delete workers[kind];
  const r = reject; reject = null; running = null;
  guiEnd();
  r?.(new Error('stopped'));
}
