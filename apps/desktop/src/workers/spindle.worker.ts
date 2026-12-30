/* Spindle's disks made, and their loads timed, off the window's thread (spec 10.7, Spindle; lib/spindle.ts). The one that
 * makes disks stays: what it has crunched once is not crunched again. */
import { spindleAddDos, spindleDisk, spindleLoadTimes, type CrunchCache, type Roms, type SpindleImage, type SpindleLoadTime, type SpindlePlan } from '@mimir/core';

export type SpindleMade = SpindleImage & { /** which files for DOS are not on it, and why */ dosProblem?: string };
export type SpindleAsk =
  | { op: 'disk'; n: number; disk: NonNullable<SpindlePlan['disk']>; dos: { path: string; bytes: Uint8Array }[] }
  | { op: 'times'; n: number; image: Uint8Array; roms: Roms; resident: number; entry: number; loads: number };
export type SpindleTold =
  | { t: 'disk'; n: number; made: SpindleMade }
  | { t: 'time'; n: number; i: number; time: SpindleLoadTime } | { t: 'timed'; n: number }
  | { t: 'failed'; n: number; error: string };

const post = (m: SpindleTold) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
let cache: CrunchCache = new Map();

self.onmessage = (e: MessageEvent<SpindleAsk>) => {
  const d = e.data;
  try {
    if (d.op === 'times') {
      spindleLoadTimes(d.image, { roms: d.roms, resident: d.resident, entry: d.entry, loads: d.loads, done: (i, time) => { post({ t: 'time', n: d.n, i, time }); return true; } });
      post({ t: 'timed', n: d.n });
      return;
    }
    if (cache.size > 4000) cache = new Map();
    const made = spindleDisk(d.disk.options, d.disk.loads, d.disk.labels, cache);
    post({ t: 'disk', n: d.n, made: spindleAddDos(made, d.dos) });
  } catch (x) { post({ t: 'failed', n: d.n, error: x instanceof Error ? x.message : String(x) }); }
};
