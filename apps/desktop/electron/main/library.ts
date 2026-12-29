/* The library's folder (spec 10.6): a folder for each kind (SIDs, Sprites, Chars, Bitmaps, Colour tables, Tables,
 * Snapshots, SidTracker) with the files the user added and library.json, which keeps where each was taken from;
 * playlists.json has the playlists of its SIDs. SidTracker's instruments are in SidTracker\Instruments, in a folder for
 * each kind of sound. Only this store touches the folder; the renderer names a file by its kind and its plain name in
 * that kind's folder (an instrument's "Lead/Acid.mins"). One change at a time (a queue), as the quicksaves' history. */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileSafe } from './safe-write';
import {
  isLibraryFileName, isLibraryFolderName, isLibraryTracker, LIBRARY_UNSORTED, libraryExt, libraryFolderName, trackerFileNamed, LIBRARY_FOLDERS, LIBRARY_INDEX, LIBRARY_KINDS, libraryMaxBytes, libraryHash, libraryIndexJson, libraryItems, libraryItemHash, readLibraryFile, readLibraryIndex,
  safeFileName, sidWithTexts, tidyLibraryMedia, tidyLibraryTable, uniqueLibraryName, withSnapshotNote, type LibraryEntry, type LibraryFile, type LibraryItem, type LibraryKind,
  LIBRARY_PLAYLISTS, playlistsFileChanged, playlistsFileRemoved, playlistsJson, playlistsNow, readPlaylists, type LibraryPlaylist,
} from '@mimir/core';
import type { LibraryAddRequest, LibraryChangeResult, LibraryFileRequest, LibraryImportResult, LibraryListing, LibraryUpdateRequest } from '../../shared/ipc';

/** where the library is when the settings name no folder: Mimir\Library in the documents folder, beside the projects */
export const defaultLibraryDir = (documents: string): string => join(documents, 'Mimir', 'Library');

export class LibraryStore {
  private queue: Promise<unknown> = Promise.resolve();
  /** `dirOf`: the library's folder now (the settings can change it); `trash`: a file moved to the Recycle Bin */
  constructor(private readonly dirOf: () => string, private readonly trash: (path: string) => Promise<void>) {}

  private run<T>(fn: () => Promise<T>): Promise<T> { const p = this.queue.then(fn, fn); this.queue = p.catch(() => undefined); return p; }

  /** the library's folder */
  root(): string { return this.dirOf(); }
  /** the folder of a kind's files */
  folder(kind: LibraryKind): string { return join(this.dirOf(), LIBRARY_FOLDERS[kind]); }
  /** a file of the library, only by a plain name of its kind */
  path(kind: LibraryKind, file: string): string {
    if (!isLibraryFileName(kind, file)) throw new Error(`"${file}" is not a file of the library's ${called(kind)}`);
    return join(this.folder(kind), file);
  }

  private async readIndex(): Promise<LibraryEntry[]> {
    try { return readLibraryIndex(JSON.parse(await readFile(join(this.dirOf(), LIBRARY_INDEX), 'utf8'))); } catch { return []; }
  }
  private async writeIndex(entries: readonly LibraryEntry[]): Promise<void> {
    await mkdir(this.dirOf(), { recursive: true });
    await writeFile(join(this.dirOf(), LIBRARY_INDEX), libraryIndexJson(entries));
  }
  /** the playlists as playlists.json has them (none when it is not there or not read) */
  private async readPlaylists(): Promise<LibraryPlaylist[]> {
    try { return readPlaylists(JSON.parse(await readFile(join(this.dirOf(), LIBRARY_PLAYLISTS), 'utf8'))); } catch { return []; }
  }
  private async writePlaylists(lists: readonly LibraryPlaylist[]): Promise<void> {
    await mkdir(this.dirOf(), { recursive: true });
    await writeFile(join(this.dirOf(), LIBRARY_PLAYLISTS), playlistsJson(lists));
  }
  /** the files' names in a kind's folder; the instruments' with the folder each is in */
  private async names(kind: LibraryKind): Promise<string[]> {
    const names = await readdir(this.folder(kind)), out = [...names];
    if (kind === 'instruments') for (const f of names.filter(isLibraryFolderName)) {
      try { out.push(...(await readdir(join(this.folder(kind), f))).map(n => `${libraryFolderName(f)}/${n}`)); } catch { /* a file and no folder */ }
    }
    return out;
  }
  /** the files in the kinds' folders (none that are too large, or not files) */
  private async files(): Promise<LibraryFile[]> {
    const out: LibraryFile[] = [];
    for (const kind of LIBRARY_KINDS) {
      let names: string[] = [];
      try { names = await this.names(kind); } catch { continue; }
      for (const file of names.sort((a, b) => a.localeCompare(b))) {
        if (!isLibraryFileName(kind, file)) continue;
        try {
          const p = join(this.folder(kind), file), st = await stat(p);
          if (!st.isFile() || st.size > libraryMaxBytes(kind)) continue;
          out.push({ kind, file, bytes: new Uint8Array(await readFile(p)), mtime: st.mtimeMs });
        } catch { /* gone, or not readable: not in the list */ }
      }
    }
    return out;
  }
  /** the library as the folders hold it; library.json is written again when a file was renamed or removed by hand */
  private async read(): Promise<LibraryListing> {
    const dir = this.dirOf(), exists = existsSync(dir);
    if (!exists) return { dir, exists, items: [], playlists: [] };
    const r = libraryItems(await this.readIndex(), await this.files());
    if (r.changed) await this.writeIndex(r.index).catch(() => undefined);
    // the playlists' tunes follow a .sid renamed by hand (found by its bytes); one whose file is gone stays in its list
    const p = playlistsNow(await this.readPlaylists(), r.items.filter(i => i.kind === 'sid'));
    if (p.changed) await this.writePlaylists(p.playlists).catch(() => undefined);
    return { dir, exists, items: r.items, playlists: p.playlists };
  }

  list(): Promise<LibraryListing> { return this.run(() => this.read()); }

  /** The playlists written as they are given (playlists.json): the app makes and changes them, a list at a time. */
  setPlaylists(lists: readonly LibraryPlaylist[]): Promise<LibraryListing> {
    return this.run(async () => {
      await this.writePlaylists(readPlaylists({ playlists: lists }));
      return this.read();
    });
  }

  /** The file written in its kind's folder under a name of its own (`stem` made safe, and unique there), its entry
   *  in library.json. */
  add(req: LibraryAddRequest): Promise<LibraryChangeResult> {
    return this.run(async () => this.changed(req.kind, (await this.put(req)).file));
  }

  /** Files from anywhere put in the library in one go (the Library tab's Import), each as `add` has it; one that cannot
   *  be written stops none of the others. The folder is read once, after them. */
  import(items: readonly LibraryAddRequest[]): Promise<LibraryImportResult> {
    return this.run(async () => {
      const added: LibraryFileRequest[] = [], failed: LibraryImportResult['failed'] = [];
      for (const req of items) {
        try { const { kind, file } = await this.put(req); added.push({ kind, file }); } catch (e) { failed.push({ name: req.stem, problem: e instanceof Error ? e.message : String(e) }); }
      }
      return { added, failed, listing: await this.read() };
    });
  }

  /** The folder an instrument of the folder `name` goes in, made when it is not there: "Lead/", as its file is named with
   *  it (one made by hand in the case it has). Empty: a kind that has no folders in its own. */
  private async sub(kind: LibraryKind, name: string): Promise<string> {
    if (kind !== 'instruments') return '';
    let has: string[] = [];
    try { has = await readdir(this.folder(kind)); } catch { /* the first one */ }
    const to = libraryFolderName(has.find(f => f.toLowerCase() === name.toLowerCase()) ?? name);
    if (!isLibraryFolderName(to)) throw new Error(`"${name}" cannot be a folder's name`);
    await mkdir(join(this.folder(kind), to), { recursive: true });
    return `${to}/`;
  }

  /** the file of `req` written, and its entry */
  private async put(req: LibraryAddRequest): Promise<LibraryEntry> {
    await mkdir(this.folder(req.kind), { recursive: true });
    const ext = libraryExt(req.kind, req.format, req.bytes);
    const r = readLibraryFile(req.kind, `x.${ext}`, req.bytes);
    if ('problem' in r) throw new Error(isLibraryTracker(req.kind) ? r.problem.replace(/^./, c => c.toUpperCase()) : `Not a ${LIBRARY_FOLDERS[req.kind]} file: ${r.problem}`);
    const sub = await this.sub(req.kind, req.folder ?? LIBRARY_UNSORTED), folder = join(this.folder(req.kind), sub);
    const name = uniqueLibraryName(safeFileName(req.stem), ext, await readdir(folder)), file = sub + name;
    await writeFile(join(folder, name), req.bytes, { flag: 'wx' });
    // (a picture is multicolour as its format is)
    const mc = r.mc ?? req.entry.mc, media = req.kind === 'snapshots' ? tidyLibraryMedia(req.entry.media) : undefined;
    const entry: LibraryEntry = { kind: req.kind, file, name: req.entry.name.trim() || name.replace(/\.[^.]+$/, ''), added: Date.now(), hash: libraryItemHash(r, req.bytes),
      ...(req.entry.from ? { from: req.entry.from } : {}), ...(mc != null ? { mc } : {}), ...(req.entry.colors ? { colors: req.entry.colors } : {}),
      ...(req.entry.digi ? { digi: req.entry.digi } : {}), ...(req.entry.busy?.length ? { busy: req.entry.busy } : {}), ...tidyLibraryTable(req.kind, req.entry), ...(media ? { media } : {}) };
    await this.writeIndex([...(await this.readIndex()).filter(e => !(e.kind === entry.kind && e.file.toLowerCase() === file.toLowerCase())), entry]);
    return entry;
  }

  /** A file's name (a .sid's own too, and a song's and an instrument's), its file's name (renamed to `stem`, unique in its
   *  folder), the folder an instrument is sorted in, or how it is drawn. A file put there by hand gets an entry. */
  update(req: LibraryUpdateRequest): Promise<LibraryChangeResult> {
    return this.run(async () => {
      const p = this.path(req.kind, req.file);
      if (!existsSync(p)) throw new Error(`${req.file} is not in the library's ${called(req.kind)} any more`);
      const { items } = await this.read();
      const item = items.find(i => i.kind === req.kind && i.file === req.file);
      if (!item) throw new Error(`${req.file} is not a ${called(req.kind)} file Mimir reads`);
      let file = req.file, data = item.data;
      if (req.kind === 'sid' && req.name != null && req.name.trim()) {
        data = sidWithTexts(item.data, { name: req.name });
        await writeFile(p, data);
      }
      // (a snapshot Mimir wrote says its name in the file too; one of VICE's is left as it is)
      if (req.kind === 'snapshots' && req.name != null && req.name.trim()) {
        data = withSnapshotNote(item.data, { name: req.name.trim() });
        if (data !== item.data) await writeFile(p, data);
      }
      if (isLibraryTracker(req.kind) && req.name != null && req.name.trim()) {
        // (a song is the user's own work, and may be nowhere else)
        data = trackerFileNamed(req.kind, item.data, req.name);
        await writeFileSafe(p, data);
      }
      if (req.stem != null || req.folder != null) {
        const cut = req.file.indexOf('/') + 1, was = req.file.slice(0, cut), sub = req.folder != null ? await this.sub(req.kind, req.folder) : was;
        const others = (await readdir(join(this.folder(req.kind), sub))).filter(f => sub !== was || f.toLowerCase() !== req.file.slice(cut).toLowerCase());
        const to = sub + uniqueLibraryName(req.stem != null ? safeFileName(req.stem) : req.file.slice(cut).replace(/\.[^.]+$/, ''), extOf(req.file), others);
        if (to !== req.file) { await rename(p, join(this.folder(req.kind), to)); file = to; }
      }
      const { data: _d, load: _l, own: _o, row: _r, as: _a, conv: _c, pic: _p, ...was } = item;
      const entry: LibraryEntry = { ...was, file, hash: data === item.data ? was.hash : libraryHash(data),
        ...(req.name != null && req.name.trim() ? { name: req.name.trim() } : {}), ...(req.mc != null ? { mc: req.mc } : {}), ...(req.colors ? { colors: req.colors } : {}),
        ...tidyLibraryTable(req.kind, { row: req.row === undefined ? item.row : req.row, as: req.as ?? item.as }) };
      await this.writeIndex([...(await this.readIndex()).filter(e => !(e.kind === req.kind && e.file.toLowerCase() === req.file.toLowerCase())), entry]);
      // (a .sid renamed, or with another name in it: the playlists' tunes are still that file)
      if (req.kind === 'sid' && (file !== req.file || entry.hash !== item.hash)) {
        const lists = await this.readPlaylists(), next = playlistsFileChanged(lists, req.file, file, entry.hash);
        if (lists.some((l, i) => l !== next[i])) await this.writePlaylists(next);
      }
      return this.changed(req.kind, file);
    });
  }

  /** the file to the Recycle Bin, its entry out of library.json */
  remove(req: LibraryFileRequest): Promise<LibraryListing> {
    return this.run(async () => {
      const p = this.path(req.kind, req.file);
      if (existsSync(p)) await this.trash(p);
      const index = await this.readIndex();
      const next = index.filter(e => !(e.kind === req.kind && e.file.toLowerCase() === req.file.toLowerCase()));
      if (next.length !== index.length) await this.writeIndex(next);
      // (a .sid moved to the Recycle Bin here is taken out of the playlists)
      if (req.kind === 'sid') {
        const lists = await this.readPlaylists(), left = playlistsFileRemoved(lists, req.file);
        if (lists.some((l, i) => l !== left[i])) await this.writePlaylists(left);
      }
      return this.read();
    });
  }

  private async changed(kind: LibraryKind, file: string): Promise<LibraryChangeResult> {
    const listing = await this.read();
    const item = listing.items.find((i): i is LibraryItem => i.kind === kind && i.file === file);
    if (!item) throw new Error(`${file} could not be read back from the library`);
    return { item, listing };
  }
}

/** a kind's folder in what is said of it */
const called = (kind: LibraryKind) => LIBRARY_FOLDERS[kind].replace('/', '\\');
const extOf = (file: string) => /\.([^.]+)$/.exec(file)?.[1] ?? '';
