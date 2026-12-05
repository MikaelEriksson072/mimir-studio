/* What is done in a script's windows on its way to the script's run (spec 10.3). The run is in a worker and its code
 * is never run from two places at once: it waits for the next thing done. A worker that waits takes no messages, so
 * what is done is put in memory the window and the worker share (a SharedArrayBuffer), and the worker waits on a word
 * of it (Atomics.wait). Used by both sides: the window writes (lib/scriptgui.ts), the worker reads
 * (workers/script.worker.ts).
 *
 * The memory: four 32-bit words, then what was done. Word 0 is 1 while something is there to take (the worker sets it
 * back to 0 when it has taken it, and says so with a message, so that the window writes the next), word 1 the length
 * of the text (the things done, as JSON) and word 2 the length of the bytes after it (a file's that was opened: in the
 * JSON the bytes are { "$bin": [from, length] }). It grows when what is to be written needs more room. */
import type { GuiIn } from '@mimir/core';

const HEAD = 16;
/** the memory's size at first, and the most it grows to (a file a script opens is 16 MB at most, a few at a time) */
const START = 1 << 16, MOST = 96 * 1024 * 1024;

type Growable = SharedArrayBuffer & { grow?(bytes: number): void; maxByteLength?: number };

/** The memory for one worker's runs. null: there is none to share here (the page was not given it), and scripts have
 *  no windows. */
export function guiMemory(): SharedArrayBuffer | null {
  if (typeof SharedArrayBuffer === 'undefined' || typeof Atomics === 'undefined') return null;
  try {
    const Buf = SharedArrayBuffer as unknown as new (bytes: number, o?: { maxByteLength: number }) => Growable;
    const b = new Buf(START, { maxByteLength: MOST });
    return typeof b.grow === 'function' ? b : new SharedArrayBuffer(4 * 1024 * 1024);
  } catch { return null; }
}

/** Nothing is waiting to be taken (a run starts, or its worker was ended with something left there). */
export function emptyGui(sab: SharedArrayBuffer): void { Atomics.store(new Int32Array(sab, 0, 4), 0, 0); }

/** Things done, put where the worker takes them, and the worker woken ('ok'). 'busy': the last ones are still there
 *  (these are written when the worker has taken those); 'big': they do not fit however the memory grows. */
export function writeGui(sab: SharedArrayBuffer, events: readonly GuiIn[]): 'ok' | 'busy' | 'big' {
  const head = new Int32Array(sab, 0, 4);
  if (Atomics.load(head, 0) !== 0) return 'busy';
  const bins: Uint8Array[] = [];
  let binLen = 0;
  const json = new TextEncoder().encode(JSON.stringify(events, (_k, v: unknown) => {
    if (!(v instanceof Uint8Array)) return v;
    const at = binLen; bins.push(v); binLen += v.length;
    return { $bin: [at, v.length] };
  }));
  const need = HEAD + json.length + binLen, g = sab as Growable;
  if (need > sab.byteLength) {
    if (typeof g.grow !== 'function' || need > (g.maxByteLength ?? 0)) return 'big';
    g.grow(Math.min(g.maxByteLength ?? need, Math.max(need, sab.byteLength * 2)));
  }
  const all = new Uint8Array(sab);
  all.set(json, HEAD);
  let at = HEAD + json.length;
  for (const b of bins) { all.set(b, at); at += b.length; }
  head[1] = json.length; head[2] = binLen;
  Atomics.store(head, 0, 1);
  Atomics.notify(head, 0);
  return 'ok';
}

/** The worker's side: what was done, waited for `ms` at most (null: for as long as it takes; 0: only what is there).
 *  null: nothing came in time. */
export function readGui(sab: SharedArrayBuffer, ms: number | null): GuiIn[] | null {
  const head = new Int32Array(sab, 0, 4);
  if (Atomics.load(head, 0) === 0) {
    if (ms === 0) return null;
    if (ms == null) { while (Atomics.load(head, 0) === 0) Atomics.wait(head, 0, 0); }
    else { Atomics.wait(head, 0, 0, ms); if (Atomics.load(head, 0) === 0) return null; }
  }
  const jsonLen = head[1], binLen = head[2];
  // (copies: a text is not read out of shared memory, and the next things done are written over these)
  const json = new Uint8Array(sab, HEAD, jsonLen).slice(), bin = new Uint8Array(sab, HEAD + jsonLen, binLen).slice();
  Atomics.store(head, 0, 0);
  try {
    return JSON.parse(new TextDecoder().decode(json), (_k, v: unknown) => {
      const b = (v as { $bin?: unknown } | null)?.$bin;
      return Array.isArray(b) && b.length === 2 ? bin.slice(Number(b[0]), Number(b[0]) + Number(b[1])) : v;
    }) as GuiIn[];
  } catch { return []; }
}
