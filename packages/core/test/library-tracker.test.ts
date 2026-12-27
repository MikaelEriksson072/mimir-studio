/* SidTracker's songs and instruments in the library (spec 10.6): the files, the folders the instruments are sorted in,
 * and what an imported one becomes. */
import { describe, expect, it } from 'vitest';
import {
  instrumentText, isLibraryFileName, isLibraryFolderName, isLibraryTracker, LIBRARY_FOLDERS, LIBRARY_INS_FOLDERS, LIBRARY_KINDS, LIBRARY_MAX_BYTES, LIBRARY_SONG_MAX_BYTES, LIBRARY_UNSORTED, libraryFolderName,
  libraryFolderOf, libraryFolderOrder, libraryHash, libraryImport, libraryImportKinds, libraryItems, libraryMaxBytes, libraryPlace, newInstrument, newSong, readInstrument, readLibraryFile, readLibraryIndex, readSong, songText, trackerFileNamed, trkDemoSong,
} from '../src';

const bytes = (s: string) => new TextEncoder().encode(s), text = (b: Uint8Array) => new TextDecoder().decode(b);
const mins = (name: string) => bytes(instrumentText(newInstrument(name))), mtrk = bytes(songText(trkDemoSong()));

describe('the files', () => {
  it('are named with the folder an instrument is in, and with no other', () => {
    for (const f of ['Lead/Acid.mins', 'Acid.mins', 'My own/x.mins', 'Unsorted/a b.MINS']) expect([f, isLibraryFileName('instruments', f)]).toEqual([f, true]);
    for (const f of ['../Acid.mins', 'Lead/../x.mins', 'a/b/c.mins', '/x.mins', 'Lead/', 'Lead/.mins', '.git/x.mins', 'C:/x.mins', 'Lead\\x.mins', 'con/x.mins', 'Lead /x.mins', 'Lead/x.mtrk', 'x/y.sid']) expect([f, isLibraryFileName('instruments', f)]).toEqual([f, false]);
    expect([isLibraryFileName('songs', 'Lead/x.mtrk'), isLibraryFileName('songs', 'x.mtrk'), isLibraryFileName('sid', 'a/x.sid')]).toEqual([false, true, false]);
    expect(['Lead', 'My own', '', '..', '.x', 'a/b', 'a.', 'nul'].map(isLibraryFolderName)).toEqual([true, true, false, false, false, false, false, false]);
  });

  it('have their folders in an order, those made by hand last', () => {
    expect(LIBRARY_INS_FOLDERS).toEqual(['Bass', 'Lead', 'Chords', 'Pads', 'Drums', 'Effects', 'Unsorted']);
    expect(['Zither', 'Unsorted', 'Bells', 'Drums', 'Bass'].sort(libraryFolderOrder)).toEqual(['Bass', 'Drums', 'Unsorted', 'Bells', 'Zither']);
    expect([libraryFolderOf('Lead/x.mins'), libraryFolderOf('x.mins'), libraryFolderName('DRUMS'), libraryFolderName('Bells')]).toEqual(['Lead', LIBRARY_UNSORTED, 'Drums', 'Bells']);
    expect([libraryPlace('instruments', 'Lead/x.mins'), libraryPlace('songs', 'x.mtrk'), libraryPlace('sid', 'x.sid')]).toEqual(['SidTracker\\Instruments\\Lead\\x.mins', 'SidTracker\\x.mtrk', 'SIDs\\x.sid']);
    expect(LIBRARY_KINDS.filter(isLibraryTracker)).toEqual(['songs', 'instruments']);
    expect(LIBRARY_FOLDERS.instruments).toBe('SidTracker/Instruments');
  });

  it('are read whole with the name in them, and what is not one is left out', () => {
    expect(readLibraryFile('songs', 'x.mtrk', mtrk)).toEqual({ data: mtrk, name: trkDemoSong().title });
    expect(readLibraryFile('instruments', 'x.mins', mins(' Acid '))).toMatchObject({ name: 'Acid' });
    expect(readLibraryFile('songs', 'x.mtrk', mins('Acid'))).toEqual({ problem: 'not a SidTracker song' });
    expect(readLibraryFile('instruments', 'x.mins', bytes(songText(newSong())))).toEqual({ problem: 'not a SidTracker instrument' });
    expect(readLibraryFile('instruments', 'x.mins', bytes('no'))).toEqual({ problem: 'not a SidTracker instrument: the file is not JSON' });
    expect(readLibraryFile('songs', 'x.mtrk', new Uint8Array())).toEqual({ problem: 'empty' });
    // (a song has its samples in it: it can be larger than what a C64 holds, an instrument cannot)
    expect([libraryMaxBytes('songs'), libraryMaxBytes('instruments')]).toEqual([LIBRARY_SONG_MAX_BYTES, LIBRARY_MAX_BYTES]);
    expect(readLibraryFile('instruments', 'x.mins', new Uint8Array(LIBRARY_MAX_BYTES + 1))).toHaveProperty('problem');
  });

  it('take another name in them, and nothing else is changed', () => {
    const i = newInstrument('Acid'), was = readSong(text(mtrk));
    expect(readInstrument(text(trackerFileNamed('instruments', mins('Acid'), 'Squelch')))).toEqual({ ...i, name: 'Squelch' });
    expect(readSong(text(trackerFileNamed('songs', mtrk, 'A title that is a good deal longer than the 32 there is room for')))).toEqual({ ...was, title: 'A title that is a good deal long' });
  });
});

describe('the library with them', () => {
  const file = (f: string, name: string) => ({ kind: 'instruments' as const, file: f, bytes: mins(name), mtime: 7 });
  const entry = (f: string, name: string) => ({ kind: 'instruments' as const, file: f, name, added: 5, hash: libraryHash(mins(name)), from: { text: 'Song' } });

  it('finds one moved to another folder by hand, and calls one put there by the name in it', () => {
    const r = libraryItems([entry('Lead/Acid.mins', 'Acid')], [file('Bass/Acid.mins', 'Acid'), file('new.mins', 'Bell')]);
    expect(r.items).toMatchObject([{ file: 'Bass/Acid.mins', name: 'Acid', added: 5, from: { text: 'Song' } }, { file: 'new.mins', name: 'Bell', own: true, added: 7 }]);
    expect(r.items[0].own).toBeUndefined();
    expect(readLibraryIndex(JSON.parse(JSON.stringify({ items: r.index })))).toEqual(r.index);
  });

  it('calls a song SidTracker has saved there again what it is called now', () => {
    const was = { kind: 'songs' as const, file: 'x.mtrk', name: 'Old', added: 5, hash: '00000000' };
    expect(libraryItems([was], [{ kind: 'songs', file: 'x.mtrk', bytes: mtrk, mtime: 9 }]).items[0]).toMatchObject({ name: trkDemoSong().title, added: 5 });
  });

  it('reads no entry with a folder a file cannot be in', () => {
    const ok = entry('Lead/Acid.mins', 'Acid');
    expect(readLibraryIndex({ items: [ok, { ...ok, file: '../Acid.mins' }, { ...ok, kind: 'songs', file: 'Lead/x.mtrk' }] })).toEqual([ok]);
  });
});

describe('Import', () => {
  it('knows them by their extension, and asks nothing', () => {
    expect([libraryImportKinds('x.mtrk', mtrk), libraryImportKinds('X.MINS', mins('a'), 'sprites')]).toEqual([{ kinds: ['songs'] }, { kinds: ['instruments'] }]);
    expect(libraryImportKinds('x.mins', bytes(songText(newSong())))).toEqual({ problem: 'not a SidTracker instrument' });
  });
  it('calls them what they are called, and sorts an instrument', () => {
    expect(libraryImport('songs', 'C:\\music\\one.mtrk', mtrk)).toMatchObject({ kind: 'songs', stem: 'one', entry: { name: trkDemoSong().title, from: { file: 'one.mtrk' } } });
    expect(libraryImport('songs', 'one.mtrk', mtrk)).not.toHaveProperty('folder');
    expect(libraryImport('instruments', 'a1.mins', mins('Slap bass'))).toMatchObject({ stem: 'a1', folder: 'Bass', entry: { name: 'Slap bass' } });
    expect(libraryImport('instruments', 'a1.mins', mins('Kick'))).toMatchObject({ folder: 'Drums' });
  });
});
