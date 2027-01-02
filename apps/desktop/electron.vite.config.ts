import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * The renderer ships a strict Content-Security-Policy. During `electron-vite dev` the React
 * refresh preamble is an inline module script and HMR talks over a websocket, so the dev
 * server relaxes exactly those two directives.
 */
function devCsp(): Plugin {
  return {
    name: 'mimir-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://localhost:* http://localhost:*");
    },
  };
}

/**
 * Python for scripts (spec 10.3): Pyodide's files (the interpreter, the standard library and their loader) come with
 * the renderer as they are, in pyodide/, where the scripts' worker loads them from when a Python script first runs:
 * written into the build, and served by the dev server. (The list is core's PYODIDE_FILES.)
 */
const PYODIDE_FILES = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
function pyodideFiles(): Plugin {
  const dir = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'));
  const type = (f: string) => (f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('.json') ? 'application/json' : 'application/zip');
  return {
    name: 'mimir-pyodide',
    configureServer(server) {
      server.middlewares.use('/pyodide', (req, res, next) => {
        const f = PYODIDE_FILES.find(n => (req.url ?? '').split('?')[0] === `/${n}`);
        if (!f) { next(); return; }
        res.setHeader('Content-Type', type(f));
        createReadStream(join(dir, f)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of PYODIDE_FILES) this.emitFile({ type: 'asset', fileName: `pyodide/${f}`, source: readFileSync(join(dir, f)) });
    },
  };
}

/**
 * The user manual's pictures (lib/manual-docs.ts) as data: URLs in the bundle: `import x from './a.png?dataurl'`. They
 * go into its PDF, which is printed in a window that loads nothing but its own page (electron/main/print-pdf.ts), so
 * they cannot be files beside the renderer (Vite's own `?inline` gave such a file here).
 */
function dataUrls(): Plugin {
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
  return {
    name: 'mimir-data-url',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'dataurl') return null;
      const type = types[file.slice(file.lastIndexOf('.') + 1).toLowerCase()];
      if (!type) throw new Error(`?dataurl: ${file} is not a picture`);
      this.addWatchFile(file);
      return `export default ${JSON.stringify(`data:${type};base64,${readFileSync(file).toString('base64')}`)};`;
    },
  };
}

/**
 * The workers' bundles made one at a time. Each has most of core in it, and Vite begins them all at once: with twelve of them
 * that was more than the 4 GB Node has for itself ("JavaScript heap out of memory"). One after the other takes as long.
 */
let bundled: Promise<void> = Promise.resolve();
function oneWorkerAtATime(): Plugin {
  let done: () => void = () => undefined;
  return {
    name: 'mimir-one-worker-at-a-time',
    async buildStart() { const before = bundled; bundled = new Promise(r => { done = r; }); await before; },
    // (after an error too)
    closeBundle() { done(); },
  };
}

export default defineConfig({
  main: {
    // @mimir/core is TypeScript source in the workspace: bundle it into the main process; Brokkr packs in a worker
    // thread of its own (electron/main/brokkr-worker.ts), a second entry, and Sindri unpacks for the file manager
    // in another (electron/main/sindri-worker.ts)
    // The MCP server's protocol (spec 13.11) is the official SDK, bundled too: it is not among the packaged app's
    // modules. zod is bundled with them: the SDK asks for zod 4 and the IPC schemas are written for zod 3, and left
    // outside the bundle both would get the one in node_modules (each now gets its own)
    plugins: [externalizeDepsPlugin({ exclude: ['@mimir/core', '@modelcontextprotocol/server', 'zod'] })],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'electron/main/index.ts'), 'brokkr-worker': resolve(__dirname, 'electron/main/brokkr-worker.ts'), 'sindri-worker': resolve(__dirname, 'electron/main/sindri-worker.ts') } } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'electron/preload/index.ts') } } },
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    plugins: [react(), devCsp(), pyodideFiles(), dataUrls()],
    worker: { format: 'es', plugins: () => [oneWorkerAtATime()] },
    // (an AudioWorklet's module is a file of its own however small: as a data: URL the page's CSP, script-src 'self',
    // would not let it load. The SID player's sound output, workers/sid-out.worklet.js)
    build: { assetsInlineLimit: file => (file.endsWith('.worklet.js') ? false : undefined), rollupOptions: { input: { index: resolve(__dirname, 'src/index.html') } } },
    server: { fs: { allow: [resolve(__dirname, '../..')] } },
  },
});
