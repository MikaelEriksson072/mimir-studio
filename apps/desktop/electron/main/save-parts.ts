/* A file saved a part at a time (spec 10.10): the sound of a set recorded in SidTracker can be some hundred megabytes,
 * more than the window and the main process should both hold at once. The parts go to a file beside the one that was
 * chosen, which gets its name when all of them are there: a save that fails or is given up leaves what was there. */
import { open, rename, unlink, type FileHandle } from 'node:fs/promises';

/** the most a file saved in parts can be: a WAV cannot say more */
const MOST = 0xffff_ffff;

export class PartSaver {
  private readonly files = new Map<number, { path: string; part: string; file: FileHandle; size: number }>();
  private last = 0;

  /** the first part of a file; its number, for the parts that follow */
  async begin(path: string, bytes: Uint8Array): Promise<number> {
    const part = `${path}.part`, file = await open(part, 'w'), id = ++this.last;
    this.files.set(id, { path, part, file, size: 0 });
    await this.more(id, bytes, false);
    return id;
  }
  /** one more part; the path when it was the last one */
  async more(id: number, bytes: Uint8Array, last: boolean): Promise<string | null> {
    const f = this.files.get(id);
    if (!f) throw new Error('the file is not being saved any more');
    try {
      if ((f.size += bytes.length) > MOST) throw new Error('the file is larger than 4 GB');
      await f.file.appendFile(bytes);
      if (!last) return null;
      await f.file.close();
      await rename(f.part, f.path);
      this.files.delete(id);
      return f.path;
    } catch (e) { await this.drop(id); throw e; }
  }
  /** given up: what was written of it is taken away */
  async drop(id: number): Promise<void> {
    const f = this.files.get(id);
    if (!f) return;
    this.files.delete(id);
    await f.file.close().catch(() => undefined);
    await unlink(f.part).catch(() => undefined);
  }
}
