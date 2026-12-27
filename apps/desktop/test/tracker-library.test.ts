/* SidTracker and the library in the app (spec 10.6, 10.10): instruments marked in the list, made into files for the
 * library, each for the folder of its kind, and what is said of it. */
import { describe, expect, it } from 'vitest';
import { instrumentText, libraryHash, newInstrument, readInstrument, songText, trkDemoSong, type LibraryItem } from '@mimir/core';
import { libraryImportSchema, libraryUpdateSchema } from '../electron/main/schemas';
import { importRun } from '../src/lib/library-import';
import { instrumentFolders, instrumentInfo, itemWhat, libraryMatches, sameInLibrary, songInfo, songPath } from '../src/lib/library';
import { marksIn, markToggled, numbersTo } from '../src/lib/tracker-instruments';
import { foldersText, homeOf, instrumentFiles, leastOf } from '../src/lib/tracker-library';

const enc = (s: string) => new TextEncoder().encode(s), dec = (b: Uint8Array) => new TextDecoder().decode(b);
const ins = (file: string, name = 'Acid', o = {}): LibraryItem => { const data = enc(instrumentText({ ...newInstrument(name), ...o })); return { kind: 'instruments', file, name, added: 1, hash: libraryHash(data), data }; };
const song = trkDemoSong(), songItem: LibraryItem = { kind: 'songs', file: 'Ratatosk.mtrk', name: 'Ratatosk', added: 2, hash: '', data: enc(songText(song)) };

describe('instruments for the library', () => {
  const all = song.instruments.map((_, i) => i + 1);
  it('are files main takes, each with the folder of its kind', () => {
    const { add, same } = instrumentFiles(song, all, 'Ratatosk', []);
    expect(same).toEqual([]);
    expect(add).toHaveLength(song.instruments.length);
    expect(libraryImportSchema.safeParse({ items: add }).success).toBe(true);
    const of = (name: string) => add.find(a => a.entry.name === name)!;
    expect([of('Bass').folder, of('Kick').folder, of('Major stab').folder, of('Lead').folder]).toEqual(['Bass', 'Drums', 'Chords', 'Lead']);
    expect(of('Kick')).toMatchObject({ kind: 'instruments', stem: 'Kick', entry: { from: { text: 'Ratatosk' } } });
    expect(readInstrument(dec(of('Kick').bytes))).toEqual(song.instruments.find(i => i.name === 'Kick'));
  });
  it('leave out the sounds it has already, whatever they are called, and those that are twice among them', () => {
    const { add } = instrumentFiles(song, [4, 5], 'x', []), have: LibraryItem = { ...ins('Drums/Boom.mins'), data: enc(instrumentText({ ...song.instruments[3], name: 'Boom' })) };
    expect(add).toHaveLength(2);
    expect(instrumentFiles(song, [4, 5], 'x', [have])).toMatchObject({ add: [{ stem: 'Snare' }], same: ['Kick'] });
    const twice = { ...song, instruments: [song.instruments[3], { ...song.instruments[3], name: 'Again' }] };
    expect(instrumentFiles(twice, [1, 2, 3], 'x', [])).toMatchObject({ add: [{ stem: 'Kick' }], same: ['Again'] });
  });
  it('are compared with a large library at once: all of a song\'s 255 with 600 there', () => {
    const lots = Array.from({ length: 600 }, (_, n) => ins(`Lead/${n}.mins`, `n${n}`, { ad: n & 255, sr: n >> 8 })), many255 = { ...song, instruments: Array.from({ length: 255 }, (_, n) => ({ ...song.instruments[0], ad: n })) };
    const t = performance.now(), r = instrumentFiles(many255, numbersTo(1, 255), 'x', lots);
    expect(r.add.length + r.same.length).toBe(255);
    // (before what was worked out was kept: several seconds)
    expect(performance.now() - t).toBeLessThan(2000);
  });
  it('have a name also where the song gave them none', () => {
    const s = { ...song, instruments: [{ ...song.instruments[0], name: ' ' }] }, { add } = instrumentFiles(s, [1], '', []);
    expect([add[0].stem, add[0].entry.name, readInstrument(dec(add[0].bytes)).name]).toEqual(['Instrument 01', 'Instrument 01', 'Instrument 01']);
  });
  it('are said by the folders they went to', () => {
    expect(foldersText(['Bass/a.mins', 'Lead/b.mins', 'Bass/c.mins', 'd.mins'])).toBe('2 to Bass, 1 to Lead and 1 to Unsorted');
    expect(foldersText(['Bass/a.mins'])).toBe('1 to Bass');
  });
  it('are imported with their folder', async () => {
    const sent: unknown[] = [];
    await importRun([{ name: 'k.mins', bytes: enc(instrumentText(newInstrument('Kick'))), kinds: ['instruments'], kind: 'instruments' }, { name: 'k2.mins', bytes: enc(instrumentText(newInstrument('Kick 2'))), kinds: ['instruments'], kind: 'instruments' }], [],
      async items => { sent.push(...items); return { added: [], failed: [], listing: { dir: '', exists: true, items: [], playlists: [] } }; });
    // (the second is the same sound under another name)
    expect(sent).toMatchObject([{ kind: 'instruments', stem: 'k', folder: 'Drums' }]);
  });
  it('are moved by the name of a folder, and nothing else is', () => {
    const ok = (o: object) => libraryUpdateSchema.safeParse({ kind: 'instruments', file: 'Lead/Acid.mins', ...o }).success;
    expect([ok({ folder: 'Bass' }), ok({ folder: '..' }), ok({ folder: 'a/b' }), ok({ folder: '' }), ok({ file: '../x.mins' })]).toEqual([true, false, false, false, false]);
    expect(libraryUpdateSchema.safeParse({ kind: 'sid', file: 'x.sid', folder: 'Bass' }).success).toBe(false);
  });
});

describe('the library\'s songs and instruments', () => {
  it('are listed in every folder, in their order, those made by hand last', () => {
    const f = instrumentFolders([ins('Bass/a.mins'), ins('Mine/b.mins'), ins('c.mins'), songItem]);
    expect(f.map(x => [x.folder, x.list.length])).toEqual([['Bass', 1], ['Lead', 0], ['Chords', 0], ['Pads', 0], ['Drums', 0], ['Effects', 0], ['Unsorted', 1], ['Mine', 1]]);
  });
  it('are read once, said in words and found', () => {
    expect(songInfo(songItem)).toEqual(song);
    expect(songInfo(songItem)).toBe(songInfo(songItem));
    expect([songInfo(ins('a.mins')), instrumentInfo(songItem), instrumentInfo({ kind: 'instruments', data: enc('no') })]).toEqual([null, null, null]);
    expect(itemWhat(songItem)).toBe(`${song.scenes.length} scenes, ${song.instruments.length} instruments`);
    expect(itemWhat(ins('a.mins'))).toMatch(/pulse/);
    expect([libraryMatches(songItem, song.author.split(' ')[0] || 'ratatosk'), libraryMatches(ins('Drums/a.mins'), 'drums acid'), libraryMatches(ins('Drums/a.mins'), 'bass')]).toEqual([true, true, false]);
    expect(sameInLibrary([ins('Lead/a.mins', 'One')], 'instruments', ins('x.mins', 'Two').data)?.file).toBe('Lead/a.mins');
    expect(sameInLibrary([ins('Lead/a.mins', 'One')], 'instruments', ins('x.mins', 'One', { ad: 0xf0 }).data)).toBeNull();
  });
  it('are somewhere on the computer', () => {
    expect([songPath('C:\\Docs\\Library', 'a.mtrk'), songPath('D:\\', 'a.mtrk')]).toEqual(['C:\\Docs\\Library\\SidTracker\\a.mtrk', 'D:\\SidTracker\\a.mtrk']);
  });
  it('are heard where they are played, a click for as long as the attack takes', () => {
    expect([homeOf({ file: 'Bass/a.mins' }), homeOf({ file: 'Drums/a.mins' }), homeOf({ file: 'a.mins' })]).toEqual([25, 49, 49]);
    expect([leastOf({ ad: 0x09 }), leastOf({ ad: 0xa0 }), leastOf({ ad: 0xf0 })]).toEqual([402, 900, 3000]);
  });
});

describe('marks in the list', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(name => ({ name }));
  it('begin with the one that is picked, and are none with one alone', () => {
    expect([markToggled([], 3, 1), markToggled([1, 3], 3, 2), markToggled([1, 2, 3], 3, 3), markToggled([1, 3], 3, 1), markToggled([], 3, 3)]).toEqual([[1, 3], [1, 2, 3], [1, 2], [], []]);
    expect([numbersTo(2, 4), numbersTo(4, 2), numbersTo(1, 1)]).toEqual([[2, 3, 4], [2, 3, 4], [1]]);
  });
  it('go with their instruments', () => {
    // moved, one before them deleted, one of them deleted, one of them changed
    expect(marksIn([a, b, c, d], [c, a, b, d], [1, 3])).toEqual([1, 2]);
    expect(marksIn([a, b, c, d], [b, c, d], [2, 4])).toEqual([1, 3]);
    expect(marksIn([a, b, c, d], [a, c, d], [2, 3, 4])).toEqual([2, 3]);
    expect(marksIn([a, b, c, d], [a, { ...b }, c, d], [2, 3])).toEqual([2, 3]);
    // another song, as long
    expect(marksIn([a, b, c], [{ ...a }, { ...b }, { ...c }], [1, 2])).toEqual([]);
    const marks = [1, 2], list = [a, b];
    expect(marksIn(list, list, marks)).toBe(marks);
  });
});
