/* The library as the window has it (store/library.ts, spec 10.6), on the main process's store and a folder of its own: a
 * playlist is made beside those there are, also when the listing that the window has could not read them. */
import { closeSync, constants, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addPlaylist, readPlaylists, type LibraryPlaylist } from '@mimir/core';
import { LibraryStore } from '../electron/main/library';

describe('the playlists in the window', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  /** a library with the playlists One and Two, and the window's store; `at`: where the library is (it can be moved), and what
   *  listing it fails with */
  const start = async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mimir-desktop-test-')), at = { dir, fails: '' }, lib = new LibraryStore(() => at.dir, async () => undefined);
    await lib.setPlaylists([{ name: 'One', tunes: [] }, { name: 'Two', tunes: [] }]);
    vi.stubGlobal('window', { kr: { libraryList: async () => { if (at.fails) throw new Error(at.fails); return lib.list(); }, libraryPlaylists: (r: { playlists: LibraryPlaylist[] }) => lib.setPlaylists(r.playlists) } });
    const { useLibrary } = await import('../src/store/library'), { load, editPlaylists } = useLibrary.getState();
    return { dir, at, load, listing: () => useLibrary.getState().listing, make: (name: string) => editPlaylists(now => addPlaylist(now, name)),
      names: () => readPlaylists(JSON.parse(readFileSync(join(dir, 'playlists.json'), 'utf8'))).map(l => l.name) };
  };

  it('are not taken for none when another program held playlists.json as the library was listed', async () => {
    const { dir, load, listing, make, names } = await start(), fd = openSync(join(dir, 'playlists.json'), constants.O_RDONLY | 0x10000000);
    try {
      // (the listing of when the app starts, which the window keeps)
      await load();
      expect(listing()).toMatchObject({ exists: true, playlists: null });
      await expect(make('Three')).rejects.toThrow('The playlists cannot be read now');
    } finally { closeSync(fd); }
    expect(names()).toEqual(['One', 'Two']);
    await make('Three');
    expect(names()).toEqual(['One', 'Two', 'Three']);
  });

  it('are not taken for none when the library\'s folder was not there as it was listed', async () => {
    const { dir, at, load, listing, make, names } = await start();
    // (on a disk that is connected after the app has started)
    at.dir = join(dir, 'not connected');
    await load();
    expect(listing()).toMatchObject({ exists: false });
    at.dir = dir;
    // (read again before a playlist is made, and what that fails with is said)
    at.fails = 'The disk did not answer';
    await expect(make('Three')).rejects.toThrow('The disk did not answer');
    expect(names()).toEqual(['One', 'Two']);
    at.fails = '';
    await make('Three');
    expect(names()).toEqual(['One', 'Two', 'Three']);
  });
});
