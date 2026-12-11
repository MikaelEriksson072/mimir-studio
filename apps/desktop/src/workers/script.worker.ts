/* Script worker (spec 10.3): a user script's run off the UI thread. A run takes at most some seconds (the limit of
 * instructions); Stop ends the worker itself, and the next run starts a new one. */
import * as Comlink from 'comlink';
import { pythonGlobals, pythonLoaded, runJs, runPy, runScript, runScriptInC64, setPython, type JsExtras, type PythonRuntime, type Addr, type Roms, type ScriptLoaderData, type ScriptExportData, type ScriptBuildData, type ScriptSidData, type ScriptBlocksData, type ScriptSnapshotData, type ScriptScriptsData, type ScriptDisksData, type ScriptTapesData, type ScriptCartridgesData, type ScriptAssemblerData, type ScriptBlockData, type ScriptDebugData, type ScriptLibraryData, type ScreenSize, type ScriptC64, type ScriptEnv, type ScriptRun, type UserScript, type GuiIn, type GuiOut, type ScriptGuiHost } from '@mimir/core';
import { readGui } from '../lib/scriptgui-wire';

/** how a run is to go beyond the script itself: in the whole C64 (its ROMs, and the disk in its 1541), and the address
 *  it stops at */
export interface ScriptRunOpts { c64?: ScriptC64; stopAt?: Addr | null;
  /** the mounted disk's image, for a JavaScript script's `disk` */
  disk?: Uint8Array | null;
  /** the C64's ROMs, for a JavaScript script's `sindri` (null: there are none) */
  roms?: Roms | null;
  /** the loaders of the mounted disk and tape with their files, for a JavaScript script's `loader` */
  loaders?: ScriptLoaderData[];
  /** the export as it is now, for a JavaScript script's `exporter` (left out: the run is not given it) */
  export?: ScriptExportData | null;
  /** the build as it is now, for a JavaScript script's `build` (left out: the run is not given it) */
  build?: ScriptBuildData | null;
  /** the program's music and where it plays, for a JavaScript script's `sid` (left out: the run has no tunes) */
  sid?: ScriptSidData | null;
  /** the library as it is now, for a JavaScript script's `library` (left out: the run is not given it) */
  library?: ScriptLibraryData | null;
  /** the program's blocks as they are now, for a JavaScript script's `blocks` (left out: the run has none to read) */
  blocks?: ScriptBlocksData | null;
  /** the snapshot the project was opened from, for a JavaScript script's `snapshot` (left out: it has none) */
  snapshot?: ScriptSnapshotData | null;
  /** the project's scripts and the library's, for a JavaScript script's `scripts` (left out: the run is not given them) */
  scripts?: ScriptScriptsData | null;
  /** the mounted disk for a JavaScript script's `disks.mounted`, when it is a D81 mounted for scripts (left out: `disk`) */
  disks?: ScriptDisksData | null;
  /** the tape in the datasette, for a JavaScript script's `tapes.mounted` (left out: none) */
  tapes?: ScriptTapesData | null;
  /** the project's cartridge, for a JavaScript script's `cartridges.project` (left out: none) */
  cartridges?: ScriptCartridgesData | null;
  /** the Assembler project, for a JavaScript script's `assembler` (left out: the project is not one) */
  assembler?: ScriptAssemblerData | null;
  /** the Assembler's breakpoints and where its Debug runs, for a JavaScript script's `debug` (left out: no Assembler project) */
  debug?: ScriptDebugData | null;
  /** the inputs a script block of an Assembler project's source gives the script, for its `block` (left out: the
   *  script's own declarations' values) */
  block?: ScriptBlockData | null;
  /** the size of the script's C64 screen: 40×25, or what the screen's extended mode gives (a run in the whole C64 has
   *  the C64's own) */
  screen?: ScreenSize;
  /** the memory this worker shares with the window, where what is done in the script's windows is put (`gui`:
   *  lib/scriptgui-wire.ts); left out: the run has no windows */
  gui?: SharedArrayBuffer | null;
  /** where Python's files are (the folder pyodide/ of the renderer, a URL that ends with /), for a script in Python:
   *  loaded from there when the first one runs */
  python?: string }

/** a message to the window (kept from before the worker is closed; a script's code does not have it) */
const say = (self as unknown as { postMessage(m: unknown): void }).postMessage.bind(self);
/** The one that shows a run's windows, from the worker: what the run says goes to the window as messages
 *  ({ mimirGui }, beside Comlink's own), and what is done in the windows is waited for on the memory shared with it. */
function guiHost(sab: SharedArrayBuffer): ScriptGuiHost {
  const queue: GuiIn[] = [];
  return {
    post(msg: GuiOut) { say({ mimirGui: msg }); },
    wait(ms) {
      if (!queue.length) {
        const got = readGui(sab, ms);
        if (!got) return null;
        queue.push(...got);
        // (taken: the window writes what was done since)
        say({ mimirGuiTook: true });
      }
      return queue.shift() ?? null;
    },
    now: () => performance.now(),
  };
}

/** what a JavaScript script is not to reach from the worker: gone before the first one runs (the worker needs none of
 *  it; Comlink keeps its own message port) */
let closed = false;
function closeWorker(): void {
  if (closed) return;
  closed = true;
  const g = globalThis as unknown as Record<string, unknown>;
  for (const n of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'WebTransport', 'RTCPeerConnection'])
    try { Object.defineProperty(g, n, { value: undefined, configurable: false, writable: false }); } catch { try { g[n] = undefined; } catch { /* it stays */ } }
}

/** Python (spec 10.3): Pyodide loaded from `url` into this worker, once, and handed to core. It is loaded before the
 *  worker is closed (it is fetched); a worker that has run JavaScript is closed, so Python scripts have a worker of
 *  their own (lib/scriptrun.ts). */
let python: Promise<void> | null = null;
function loadPython(url: string | undefined): Promise<void> {
  if (pythonLoaded()) return Promise.resolve();
  if (!url) return Promise.reject(new Error('Python is not here: its files (pyodide/) were not found beside the app'));
  if (closed) return Promise.reject(new Error('Python cannot be loaded into a worker that has run a JavaScript script'));
  python ??= (async () => {
    const { loadPyodide } = await import('pyodide');
    setPython(await loadPyodide({ indexURL: url, jsglobals: pythonGlobals() }) as unknown as PythonRuntime);
  })();
  python.catch(() => { python = null; });
  return python;
}

/** what a JavaScript or Python script's run is given, from how the run is to go */
const extrasOf = (opts: ScriptRunOpts): JsExtras => ({ disk: opts.disk ?? null, roms: opts.roms ?? null, loaders: opts.loaders ?? [], export: opts.export ?? null, build: opts.build ?? null, sid: opts.sid ?? null, library: opts.library ?? null, blocks: opts.blocks ?? null, snapshot: opts.snapshot ?? null, scripts: opts.scripts ?? null, disks: opts.disks ?? null, tapes: opts.tapes ?? null, cartridges: opts.cartridges ?? null, assembler: opts.assembler ?? null, debug: opts.debug ?? null, block: opts.block ?? null, screen: opts.screen ?? null, gui: opts.gui ? guiHost(opts.gui) : null,
  // what the scratchpads hold while the run goes on, for the window that shows them ({ mimirPads }, as the windows' messages)
  padsLive: pads => say({ mimirPads: pads }) });

const api = {
  /** Python loaded ahead of a run (a Python script is opened): its first run then starts at once. Gives its version. */
  async python(url: string): Promise<void> { await loadPython(url); closeWorker(); },
  async run(env: ScriptEnv, script: Pick<UserScript, 'source' | 'lang' | 'code' | 'pads' | 'init'>, opts: ScriptRunOpts = {}): Promise<ScriptRun> {
    if (script.code === 'py') { await loadPython(opts.python); closeWorker(); return runPy(env, script, extrasOf(opts)); }
    if (script.code === 'js') { closeWorker(); return runJs(env, script, extrasOf(opts)); }
    return opts.c64 ? runScriptInC64(env, script, opts.c64, undefined, opts.stopAt ?? null) : runScript(env, script, undefined, undefined, opts.stopAt ?? null, opts.screen);
  },
};

export type ScriptApi = typeof api;
Comlink.expose(api);
