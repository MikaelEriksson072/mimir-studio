/* Files written so that a reader, a crash or a second write never leaves half a file (spec 4.2, Säkra skrivningar):
 * the bytes go to a file beside it, which then takes the file's place in one step. A plain write empties the file
 * first, and what is on the disk until the write is done is a part of it: a project file read then (or left so when
 * the app is ended in the middle of a save) is not valid JSON, and the work in it is gone. */
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { open, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** the end of the name of the file beside it: the Assembler's file list leaves such files out (`isSafeWriteTemp`) */
const TEMP_END = '.mimir-tmp';
export const isSafeWriteTemp = (name: string): boolean => name.endsWith(TEMP_END);

/** what Windows answers while another program (a virus scanner, an editor, a backup) holds the file */
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);
const held = (e: unknown): boolean => HELD.has((e as NodeJS.ErrnoException).code ?? '');
const wait = (ms: number) => new Promise<void>(done => { setTimeout(done, ms); });

/** the writes to each file, one after the other in the order they were asked for: the last one asked for is the
 *  one the file ends with */
const queues = new Map<string, Promise<void>>();

/** `data` as the whole of the file `path`: written beside it and put in its place. When that cannot be done (no file
 *  can be made in the folder, or the file is held by another program for longer than a moment) it is written the
 *  plain way, as before; an error is that write's. */
export function writeFileSafe(path: string, data: string | Uint8Array): Promise<void> {
  const key = resolve(path).toLowerCase();
  const run = (queues.get(key) ?? Promise.resolve()).then(() => replace(path, data), () => replace(path, data));
  queues.set(key, run);
  const done = () => { if (queues.get(key) === run) queues.delete(key); };
  run.then(done, done);
  return run;
}

async function replace(path: string, data: string | Uint8Array): Promise<void> {
  const temp = `${path}.${process.pid}${TEMP_END}`;
  try {
    const file = await open(temp, 'w');
    try {
      await file.writeFile(data);
      // (on the disk before it takes the file's place: a power cut then leaves the old file or the new one)
      await file.sync().catch(() => undefined);
    } finally { await file.close(); }
    for (let n = 0; ; n++) {
      try { await rename(temp, path); return; } catch (e) {
        if (n >= 4 || !held(e)) throw e;
        await wait(30 * (n + 1));
      }
    }
  } catch {
    await rm(temp, { force: true }).catch(() => undefined);
    await writeFile(path, data);
  }
}

/** the same for the app's own small files, written at once (settings, the lists of projects and folders) */
export function writeFileSafeSync(path: string, data: string): void {
  const temp = `${path}.${process.pid}${TEMP_END}`;
  try {
    writeFileSync(temp, data);
    renameSync(temp, path);
  } catch {
    try { rmSync(temp, { force: true }); } catch { /* nothing to take away */ }
    writeFileSync(path, data);
  }
}
