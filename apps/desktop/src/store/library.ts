/* The library (spec 10.6) as the window has it: what the main process read from its folder, the item shown, and the
 * Library tab's kind, folder and search. The files are the main process's; this asks it again after each change. */
import { create } from 'zustand';
import { addPlaylist, addPlaylistTunes, libraryFolderOf, libraryPlace, newPlaylistName, type LibraryItem, type LibraryKind, type LibraryPlaylist } from '@mimir/core';
import type { LibraryAddRequest, LibraryChangeResult, LibraryFileRequest, LibraryImportResult, LibraryListing, LibraryUpdateRequest } from '../../shared/ipc';

const kr = typeof window !== 'undefined' ? window.kr : undefined;

/** an item by its kind and file */
export interface LibraryRef { kind: LibraryKind; file: string }
export const sameRef = (a: LibraryRef | null | undefined, b: LibraryRef | null | undefined) => !!a && !!b && a.kind === b.kind && a.file === b.file;

interface LibraryState {
  /** null: not read yet (or outside the desktop app) */
  listing: LibraryListing | null;
  loading: boolean;
  error: string | null;
  /** the item the Library tab shows */
  selected: LibraryRef | null;
  /** the kind the Library tab lists (all: every kind; playlists: the playlists of its SIDs) */
  kind: LibraryKind | 'all' | 'playlists';
  /** the folder of the instruments listed (null: all of them) */
  folder: string | null;
  /** the playlist the tab shows the tunes of, by its name */
  playlist: string | null;
  q: string;
  set: (s: Partial<Pick<LibraryState, 'selected' | 'kind' | 'q' | 'folder' | 'playlist'>>) => void;
  /** the folder read again */
  load: () => Promise<void>;
  add: (req: LibraryAddRequest) => Promise<LibraryChangeResult>;
  /** files put in it in one go (Import) */
  importAll: (items: LibraryAddRequest[]) => Promise<LibraryImportResult>;
  update: (req: LibraryUpdateRequest) => Promise<LibraryChangeResult>;
  remove: (req: LibraryFileRequest) => Promise<void>;
  /** The playlists changed and written (the library's playlists.json): `change` is given them as they are when its
   *  turn comes, one change after the other, so that two made quickly both count. What it throws is thrown here. */
  editPlaylists: (change: (lists: LibraryPlaylist[]) => LibraryPlaylist[]) => Promise<void>;
}

/** the changes of the playlists, one after the other */
let editing: Promise<void> = Promise.resolve();

export const useLibrary = create<LibraryState>((set, get) => ({
  listing: null, loading: false, error: null, selected: null, kind: 'all', q: '', folder: null, playlist: null,
  set: s => set(s),
  load: async () => {
    if (!kr) return;
    set({ loading: true });
    try { set({ listing: await kr.libraryList(), error: null }); } catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); } finally { set({ loading: false }); }
  },
  add: async req => {
    if (!kr) throw new Error('The library needs the desktop app');
    const r = await kr.libraryAdd(req);
    set({ listing: r.listing, error: null });
    return r;
  },
  importAll: async items => {
    if (!kr) throw new Error('The library needs the desktop app');
    const r = await kr.libraryImport({ items });
    set({ listing: r.listing, error: null });
    return r;
  },
  update: async req => {
    if (!kr) throw new Error('The library needs the desktop app');
    const r = await kr.libraryUpdate(req);
    // the item shown follows its file to its new name
    set({ listing: r.listing, error: null, ...(sameRef(get().selected, req) ? { selected: { kind: r.item.kind, file: r.item.file } } : {}) });
    return r;
  },
  remove: async req => {
    if (!kr) throw new Error('The library needs the desktop app');
    const listing = await kr.libraryRemove(req);
    set({ listing, error: null, ...(sameRef(get().selected, req) ? { selected: null } : {}) });
  },
  editPlaylists: change => {
    const run = async () => {
      if (!kr) throw new Error('The library needs the desktop app');
      // (they are written whole: those of a listing that could not read them, or of a library that was not there then, on a
      // disk that was not connected, are not none)
      if (!get().listing?.exists || !get().listing?.playlists) {
        await get().load();
        const { error } = get();
        if (error) throw new Error(error);
      }
      const was = get().listing?.playlists;
      if (!was) throw new Error('The playlists cannot be read now: another program has playlists.json open. Try again in a moment');
      const next = change(was);
      if (next !== was) set({ listing: await kr.libraryPlaylists({ playlists: next }), error: null });
    };
    const done = editing.then(run, run);
    editing = done.catch(() => undefined);
    return done;
  },
}));

/**
 * A .sid of the library put last in a playlist (`name`; null: a new one, "Playlist 1" …), with the song to start when
 * that is not the one the .sid starts with. What to say of it: `added` false when the playlist has the tune already.
 * Throws what the library says when it cannot be written.
 */
export async function addToPlaylist(item: LibraryItem, name: string | null, song?: number): Promise<{ text: string; added: boolean; playlist: string }> {
  const made = name == null;
  let to = name ?? '', added = false, n = 1;
  await useLibrary.getState().editPlaylists(was => {
    if (made) to = newPlaylistName(was);
    const r = addPlaylistTunes(made ? addPlaylist(was, to) : was, to, [{ file: item.file, hash: item.hash, ...(song != null ? { song } : {}) }]);
    added = r.added > 0;
    n = r.playlists.find(l => l.name === to)?.tunes.length ?? 1;
    // (the tune is in it already: nothing is written)
    return added ? r.playlists : was;
  });
  if (!added) return { text: `${item.name} is in the playlist ${to} already`, added: false, playlist: to };
  return { text: made ? `${item.name} is in the new playlist ${to}: the Library tab's Playlists renames it` : `${item.name} is in the playlist ${to} (${n === 1 ? 'its first tune' : `${n} tunes`})`, added: true, playlist: to };
}

/** An instrument of the library moved to the folder of another kind of sound (Lead, Drums …). What to say of it; null: it
 *  is there already. Throws what the library says when it cannot be moved. */
export async function moveInstrument(item: Pick<LibraryItem, 'kind' | 'file' | 'name'>, folder: string): Promise<string | null> {
  if (libraryFolderOf(item.file) === folder && item.file.includes('/')) return null;
  const r = await useLibrary.getState().update({ kind: item.kind, file: item.file, folder });
  return `${item.name} is among the library's ${folder} now: ${libraryPlace(r.item.kind, r.item.file)}`;
}

/** the item `ref` names, when the library has it */
export const itemOf = (items: readonly LibraryItem[] | undefined, ref: LibraryRef | null): LibraryItem | null => (ref && items?.find(i => i.kind === ref.kind && i.file === ref.file)) || null;
