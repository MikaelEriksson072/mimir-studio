/* The library of scripts as files (spec 10.3): the folder Scripts in the library's folder, a file a script (its code,
 * with a line at the top that says the rest: core's script-file.ts). Only this store touches the folder; the renderer
 * names a file by its plain name there. One change at a time (a queue), as the library's other files. A script is the
 * user's own work, and may be nowhere else: it is never written over where it lies, but beside it and then put in its
 * place (safe-write.ts). */
import { mkdir, readdir, readFile, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { isScriptFileName, SCRIPT_FILE_MAX, SCRIPT_FOLDER } from '@mimir/core';
import type { ScriptsListing } from '../../shared/ipc';
import { writeFileSafe } from './safe-write';

/** whether the file (or the folder) is not there, by what the system says: all else it can say is of one that is */
const isGone = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT';
const said = (e: unknown): string => ((e as NodeJS.ErrnoException).code === 'EBUSY' ? 'another program has it open' : e instanceof Error ? e.message : String(e));

export class ScriptStore {
  private queue: Promise<unknown> = Promise.resolve();
  /** `rootOf`: the library's folder now (the settings can change it); `trash`: a file moved to the Recycle Bin */
  constructor(private readonly rootOf: () => string, private readonly trash: (path: string) => Promise<void>) {}

  private run<T>(fn: () => Promise<T>): Promise<T> { const p = this.queue.then(fn, fn); this.queue = p.catch(() => undefined); return p; }

  /** the folder of the scripts */
  dir(): string { return join(this.rootOf(), SCRIPT_FOLDER); }
  /** a script's file, only by a plain name */
  path(file: string): string {
    if (!isScriptFileName(file)) throw new Error(`"${file}" is not a script's file name`);
    return join(this.dir(), file);
  }

  /** The scripts in the folder. One that is there and cannot be read is told of beside them (`unread`): its name is taken, and
   *  the window would replace it unsaid if it took the script for gone. The folder itself is an error then, not an empty one. */
  private async read(): Promise<ScriptsListing> {
    const dir = this.dir(), files: ScriptsListing['files'] = [], unread: ScriptsListing['unread'] = [];
    let names: string[] = [];
    try { names = await readdir(dir); } catch (e) { if (!isGone(e)) throw e; }
    for (const file of names.sort((a, b) => a.localeCompare(b))) {
      if (!isScriptFileName(file)) continue;
      try {
        const p = join(dir, file), st = await stat(p);
        if (!st.isFile()) continue;
        if (st.size > SCRIPT_FILE_MAX) unread.push({ file, why: `it is larger than ${SCRIPT_FILE_MAX / 1024 / 1024} MB` });
        else files.push({ file, text: await readFile(p, 'utf8'), mtime: st.mtimeMs });
      } catch (e) { if (!isGone(e)) unread.push({ file, why: said(e) }); }
    }
    return { dir, files, unread };
  }

  /** the scripts in the folder, by file name */
  list(): Promise<ScriptsListing> { return this.run(() => this.read()); }

  /** a script's file written (in place of the one of that name), and one that it takes the place of under another
   *  name (`was`: a script renamed, or one that became JavaScript) moved to the Recycle Bin. `keep`: the file keeps
   *  the time it was saved at (its colour in the list set: the script is as it was) */
  save(req: { file: string; text: string; was?: string; keep?: boolean }): Promise<ScriptsListing> {
    return this.run(async () => {
      const p = this.path(req.file);
      if (Buffer.byteLength(req.text) > SCRIPT_FILE_MAX) throw new Error('the script is too long for the library');
      await mkdir(this.dir(), { recursive: true });
      const before = req.keep ? await stat(p).catch(() => null) : null;
      await writeFileSafe(p, req.text);
      // (it is a new file in the old one's place: its time is set after that)
      if (before) await utimes(p, before.atime, before.mtime);
      if (req.was && req.was.toLowerCase() !== req.file.toLowerCase()) { try { await this.trash(this.path(req.was)); } catch { /* it was not there */ } }
      return this.read();
    });
  }

  /** A script's file to the Recycle Bin. One that is gone already is no error, and that is asked of the folder: of such a file
   *  Electron says "Failed to parse path", and "Operation was aborted" of one that another program holds. */
  remove(req: { file: string }): Promise<ScriptsListing> {
    return this.run(async () => {
      const p = this.path(req.file);
      try { await this.trash(p); } catch (e) {
        if (await stat(p).then(() => true, x => !isGone(x))) throw new Error(`${req.file} could not be moved to the Recycle Bin (${said(e)})`);
      }
      return this.read();
    });
  }
}
