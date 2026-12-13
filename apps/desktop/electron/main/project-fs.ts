/* Project files (.mimir.json), PRG input (VICE snapshots too), exported project folders and their file watcher. */
import { watch, type FSWatcher } from 'node:fs';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { diskKindOf, deserializeProject, isCrt, isT64, isTap, nextSides, openC64File, releaseOrder, openCartridge, parseD64, serializeProject, withId, type OpenedFile, type OpenOptions, type Project, type SerializedProject, type Settings } from '@mimir/core';
import type { DiskOpenResult, DiskSide, MediaRestored, MediaRestoreRequest, MediaRestoreResult, OpenedPrg, TapeOpenResult } from '../../shared/ipc';
import { writeVfs } from '@mimir/core/node';
import { serializedProjectSchema } from './schemas';
import { writeFileSafe } from './safe-write';

export async function readProjectFile(path: string): Promise<Project> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    throw new Error(`${basename(path)} is not valid JSON: ${(e as Error).message}`);
  }
  const parsed = serializedProjectSchema.safeParse(json);
  if (!parsed.success) throw new Error(`${basename(path)} is not a Mimir project: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
  return deserializeProject(parsed.data as SerializedProject);
}

/** A project as validated from the renderer: settings may be partial (defaults fill them in on load). */
export type SaveableProject = Omit<Project, 'settings'> & { settings: Partial<Settings> };

export async function writeProjectFile(path: string, project: SaveableProject): Promise<void> {
  // (the project file is all a project's work, saved after each change: never half of it on the disk)
  await writeFileSafe(path, JSON.stringify(serializeProject(project as Project), null, 1));
}

/** PRG files, VICE snapshots (.vsf) as their RAM from $0200 (`zeroPage`: from $0002) with the entry points they give,
 *  and cartridge images (.crt, known by their header) as the chips of their boot bank, each with the image */
export async function readPrgFiles(paths: string[], opts: OpenOptions = {}): Promise<OpenedPrg[]> {
  const out: OpenedPrg[] = [];
  for (const p of paths) {
    const bytes = new Uint8Array(await readFile(p));
    if (isCrt(bytes)) { const o = openCartridge(basename(p), bytes); out.push(...o.files.map(f => ({ ...withId(f), cart: o.cart }))); continue; }
    out.push({ ...openedPrg(openC64File(basename(p), bytes, opts)), path: p });
  }
  return out;
}

/** an opened PRG or snapshot as the renderer gets it: an id, and a snapshot's entry points, program start and description */
export const openedPrg = (f: OpenedFile): OpenedPrg =>
  ({ ...withId(f), ...(f.entries ? { entries: f.entries } : {}), ...(f.snapshot ? { snapshot: f.snapshot } : {}), ...(f.start != null ? { start: f.start } : {}) });

/** A .d64 or .g64 disk image (the renderer reads its directory and files); anything that is not one is refused here.
 *  A G64 holds every half track as GCR bytes: up to 84 tracks of 7928 bytes and its tables, under 700 KB. With it the
 *  release's next sides in its folder, by their names (nextSides); one that is not a disk image is left out. */
export async function readDiskImage(path: string): Promise<DiskOpenResult> {
  const bytes = await readImage(path);
  const sides: DiskSide[] = [];
  let names: string[] = [];
  try { names = await readdir(dirname(path)); } catch { /* the disk alone */ }
  for (const name of nextSides(basename(path), names)) {
    try { sides.push({ name, path: join(dirname(path), name), bytes: await readImage(join(dirname(path), name)) }); } catch { /* not a disk image */ }
  }
  return { path, name: basename(path), bytes, sides };
}

/** Disk images picked together: the first in the order they go into the drive (core's releaseOrder), the others as
 *  its sides, in that order. One picked to mount: with the release's next sides in its folder (readDiskImage); with
 *  `add` (to go beside the disks mounted already), only what was picked. */
export async function readDiskImages(paths: string[], add = false): Promise<DiskOpenResult> {
  if (paths.length === 1 && !add) return readDiskImage(paths[0]);
  const [first, ...rest] = inOrder(paths), sides: DiskSide[] = [];
  for (const p of rest) sides.push({ name: basename(p), path: p, bytes: await readImage(p) });
  return { path: first, name: basename(first), bytes: await readImage(first), sides };
}

/** paths in the order their files go into the drive or the datasette (releaseOrder of their names) */
function inOrder(paths: string[]): string[] {
  const byName = new Map(paths.map(p => [basename(p), p] as const));
  return releaseOrder([...byName.keys()]).map(n => byName.get(n)!);
}

async function readImage(path: string): Promise<Uint8Array> {
  const st = await stat(path);
  if (!st.isFile() || st.size > 1024 * 1024) throw new Error(`${basename(path)} is not a .d64 or .g64 disk image (${st.size} bytes)`);
  const bytes = new Uint8Array(await readFile(path));
  // (a D81 is taken as it is: it is for scripts, which read it themselves)
  if (diskKindOf(bytes) !== 'd81') parseD64(bytes);
  return bytes;
}

/** A .tap tape image or a .t64 tape archive (the renderer reads its files): up to 64 MB, known by its header. */
export async function readTapeImage(path: string): Promise<{ path: string; name: string; bytes: Uint8Array }> {
  const st = await stat(path);
  const what = /\.t64$/i.test(path) ? 'a .t64 tape archive' : 'a .tap tape image';
  if (!st.isFile() || st.size > 64 * 1024 * 1024) throw new Error(`${basename(path)} is not ${what} (${st.size} bytes)`);
  const bytes = new Uint8Array(await readFile(path));
  if (!isTap(bytes) && !isT64(bytes)) throw new Error(`${basename(path)} is not ${what}: it starts neither with C64-TAPE-RAW (a TAP) nor with a T64's "C64S tape image file" or "C64 tape image file"`);
  return { path, name: basename(path), bytes };
}

/** Tape images picked together: the first in the order they go into the datasette (side A before side B), the
 *  others after it (`more`). */
export async function readTapeImages(paths: string[]): Promise<TapeOpenResult> {
  const [first, ...rest] = inOrder(paths), more: DiskSide[] = [];
  for (const p of rest) more.push(await readTapeImage(p));
  return { ...await readTapeImage(first), ...(more.length ? { more } : {}) };
}

/**
 * The images a project had mounted, read again (spec 13.5t): each disk image alone (the project has its sides among
 * them) and each tape image. `known`: whether a path may be read without a dialog (an image the user mounted before);
 * one that may not, that is gone or that is no image any more is told about (`error`), and the others are still read.
 */
export async function restoreMedia(req: MediaRestoreRequest, known: (path: string) => boolean): Promise<MediaRestoreResult> {
  const read = async (path: string, fn: (p: string) => Promise<Uint8Array>): Promise<MediaRestored> => {
    const name = basename(path);
    if (!known(path)) return { path, name, error: `${name} was not mounted from a dialog on this computer before (${path})` };
    try { return { path, name, bytes: await fn(path) }; } catch (e) {
      const gone = (e as NodeJS.ErrnoException).code === 'ENOENT';
      return { path, name, error: gone ? `${name} is not in ${dirname(path)} any more` : e instanceof Error ? e.message : String(e) };
    }
  };
  const disks: MediaRestored[] = [], tapes: MediaRestored[] = [];
  for (const p of req.disks ?? []) disks.push(await read(p, readImage));
  for (const p of req.tapes ?? []) tapes.push(await read(p, async x => (await readTapeImage(x)).bytes));
  return { disks, tapes };
}

export async function createBuildFolder(name: string): Promise<string> {
  return mkdtemp(join(tmpdir(), `mimir-${name || 'build'}-`));
}

export const writeExportFolder = (dir: string, files: Record<string, string | Uint8Array>) => writeVfs(dir, files);

/**
 * Watches exported folders and reports external edits (e.g. the user editing the .asm in another
 * editor). Changes caused by our own writes are suppressed for a moment.
 */
export class ExportWatcher {
  private watchers = new Map<string, FSWatcher>();
  private quietUntil = new Map<string, number>();
  constructor(private readonly onChange: (path: string) => void) {}

  touched(dir: string) { this.quietUntil.set(dir, Date.now() + 1500); }

  /** a file the app writes into a folder that may be watched (the packed file): no change reported for it */
  wrote(path: string) {
    for (const dir of this.watchers.keys()) {
      const rel = relative(dir, path);
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) this.touched(dir);
    }
  }

  watch(dir: string) {
    if (this.watchers.has(dir)) return;
    try {
      const w = watch(dir, { recursive: true }, (_event, file) => {
        if (Date.now() < (this.quietUntil.get(dir) ?? 0) || !file) return;
        this.onChange(join(dir, file.toString()));
      });
      w.on('error', () => this.unwatch(dir));
      this.watchers.set(dir, w);
    } catch {
      // watching is best effort (network drives, missing recursive support)
    }
  }

  unwatch(dir: string) { this.watchers.get(dir)?.close(); this.watchers.delete(dir); }
  close() { for (const d of [...this.watchers.keys()]) this.unwatch(d); }
}
