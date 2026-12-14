/* A worker thread that unpacks with Sindri for the file manager (spec 13.5u, Unpack), so the main process stays free
 * while a packed program runs in the emulated C64: a run that never settles goes on to Sindri's limit, some seconds.
 * Started with one request, it answers once. (The Unpack of an opened file runs in the renderer's own worker.) */
import { parentPort } from 'node:worker_threads';
import { unpackPrg, type Roms } from '@mimir/core';

export interface SindriRequest { prg: Uint8Array; roms: Roms | null; disk: Uint8Array | null }

parentPort!.once('message', (req: SindriRequest) => {
  try {
    parentPort!.postMessage({ ok: true, run: unpackPrg(req.prg, req.roms, req.disk) });
  } catch (e) {
    parentPort!.postMessage({ ok: false, error: (e as Error).message });
  }
});
