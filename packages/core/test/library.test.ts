/* The library (spec 10.6): file names that say where the bytes were found, the files' formats, and library.json read
 * with the files the folders hold. */
import { describe, expect, it } from 'vitest';
import { colourfulPicture } from './helpers/picture';
import {
  CONV_FORMATS, CONV_FORMAT_LIST, convFile, CONV_DEFAULTS, convertPicture, convFrames, libraryExt, pictureFromData, readPictureFile, type ConvFormat,
  charsetFile, isLibraryFileName, libraryHash, libraryIndexJson, libraryItems, librarySourceText, libraryStem, makePsid, parsePsid, readLibraryFile, readLibraryIndex,
  safeFileName, sidWithTexts, spriteFile, uniqueLibraryName, type LibraryEntry, type LibraryFile, instrumentText, newInstrument,
  addPlaylist, addPlaylistTunes, movePlaylistTune, newPlaylistName, playlistName, playlistOf, playlistsFileChanged, playlistsFileRemoved, playlistsJson, playlistsNow, readPlaylists, removePlaylist, removePlaylistTune,
  renamePlaylist, PLAYLIST_NAME_MAX, type LibraryPlaylist,
} from '../src';

describe('file names', () => {
  it('says where the bytes were taken from, each place once', () => {
    expect(librarySourceText({ disk: 'Comaland side 1.d64', file: 'file25_1000.prg', project: 'Comaland' })).toBe('Comaland side 1 - file25_1000');
    expect(librarySourceText({ file: 'cybernoid ii.prg', project: 'Cybernoid II' })).toBe('Cybernoid II');
    // a project whose name holds the file's takes its place
    expect(librarySourceText({ file: 'Comaland.prg', project: 'Comaland II' })).toBe('Comaland II');
    expect(librarySourceText({ file: 'game.vsf', project: 'Uridium' })).toBe('game - Uridium');
    // the same name with other spaces, dots and underscores is said once, as the project has it
    expect(librarySourceText({ file: 'INTRO_3_V1_0_FLA-unpacked.prg', project: 'INTRO 3 V1.0_FLA-unpacked' })).toBe('INTRO 3 V1.0_FLA-unpacked');
    expect(librarySourceText({})).toBe('');
  });

  it('is the source, the name and the addresses', () => {
    expect(libraryStem('music_1000', { disk: 'Comaland side 1.d64', file: 'file25_1000.prg', start: 0x1000, end: 0x2000 }))
      .toBe('Comaland side 1 - file25_1000 - music_1000 ($1000-$1fff)');
    // the source as the user wrote it
    expect(libraryStem('Commando theme', { text: 'Rob Hubbard', start: 0x1000, end: 0x1800 })).toBe('Rob Hubbard - Commando theme ($1000-$17ff)');
    // a name that is the source is not said twice; no source, no addresses
    expect(libraryStem('Uridium', { text: 'uridium' })).toBe('uridium');
    expect(libraryStem('charset_3000')).toBe('charset_3000');
    expect(libraryStem('', {})).toBe('untitled');
  });

  it('is a name Windows takes', () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(safeFileName('- THE DEMO -')).toBe('THE DEMO -');
    expect(safeFileName('name. ')).toBe('name');
    expect(safeFileName('con')).toBe('_con');
    expect(safeFileName('a\u0001b   c')).toBe('a_b c');
    expect(safeFileName('...')).toBe('untitled');
    // a long one is cut, the addresses kept
    const s = libraryStem('x'.repeat(300), { start: 0x1000, end: 0x1100 });
    expect(s.length).toBeLessThanOrEqual(140);
    expect(s.endsWith(' ($1000-$10ff)')).toBe(true);
  });

  it('is made unique in its folder', () => {
    expect(uniqueLibraryName('tune', 'sid', [])).toBe('tune.sid');
    expect(uniqueLibraryName('tune', 'sid', ['TUNE.sid', 'tune (2).sid'])).toBe('tune (3).sid');
  });

  it('is a plain name of the kind', () => {
    expect(isLibraryFileName('sid', 'tune.sid')).toBe(true);
    expect(isLibraryFileName('sid', 'tune.prg')).toBe(false);
    expect(isLibraryFileName('chars', 'font.64c')).toBe(true);
    expect(isLibraryFileName('chars', '../font.64c')).toBe(false);
    expect(isLibraryFileName('sprites', 'a\\b.spr')).toBe(false);
    expect(isLibraryFileName('sprites', '.spr')).toBe(false);
  });
});

describe('the files', () => {
  it('writes a charset with its load address and sprites whole', () => {
    const f = charsetFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 0x3000);
    expect([...f.slice(0, 3)]).toEqual([0x00, 0x30, 1]);
    expect(readLibraryFile('chars', 'font.64c', f)).toEqual({ data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), load: 0x3000 });
    expect(spriteFile(new Uint8Array(63).fill(7)).length).toBe(64);
    expect(spriteFile(new Uint8Array(128)).length).toBe(128);
  });

  it('reads files put there by hand', () => {
    // raw: as they are; 2 more than whole: a load address
    expect(readLibraryFile('chars', 'font.bin', new Uint8Array(2048))).toEqual({ data: new Uint8Array(2048) });
    expect(readLibraryFile('sprites', 'man.spr', new Uint8Array(130))).toMatchObject({ load: 0 });
    expect(readLibraryFile('sid', 'x.sid', new Uint8Array(200))).toEqual({ problem: 'not a PSID or RSID file' });
    expect(readLibraryFile('chars', 'font.bin', new Uint8Array(0))).toEqual({ problem: 'empty' });
  });

  it('reads every picture Convert picture writes: a bitmap as its data, a FLI or interlace one whole, with its format', () => {
    const made = (f: ConvFormat) => convertPicture(colourfulPicture(), { ...CONV_DEFAULTS, format: f }).picture;
    for (const f of CONV_FORMAT_LIST) {
      const p = made(f), bytes = convFile(p, f), file = `a.${libraryExt('bitmaps', f)}`, mode = CONV_FORMATS[f].mode;
      expect(isLibraryFileName('bitmaps', file)).toBe(true);
      const r = readLibraryFile('bitmaps', file, bytes);
      if ('problem' in r) throw new Error(`${f}: ${r.problem}`);
      expect(r.mc, f).toBe(mode !== 'hires' && mode !== 'afli');
      if (mode === 'hires' || mode === 'mc') { expect(r.conv).toBeUndefined(); expect(pictureFromData(r.data, r.mc!).bitmap).toEqual(p.bitmap); continue; }
      expect(r.conv).toBe(f);
      expect(r.data).toEqual(bytes);
      const back = readPictureFile(file, r.data);
      if ('problem' in back) throw new Error(back.problem);
      expect(convFrames(back.picture)).toEqual(convFrames(p));
      // (in the folder: the item has its format, library.json does not)
      const lib = libraryItems([], [{ kind: 'bitmaps', file, bytes, mtime: 1 }]);
      expect(lib.items[0]).toMatchObject({ conv: f, own: true, name: 'a' });
      const entry: LibraryEntry = { kind: 'bitmaps', file, name: 'A', added: 1, hash: libraryHash(bytes) };
      expect(libraryItems([entry], [{ kind: 'bitmaps', file, bytes, mtime: 1 }])).toMatchObject({ changed: false, items: [{ name: 'A', conv: f }], index: [entry] });
    }
    // too short, and a packed one: left out, and why
    expect(readLibraryFile('bitmaps', 'a.fli', new Uint8Array(100))).toHaveProperty('problem');
  });

  it('sets the texts of a .sid', () => {
    const sid = makePsid(new Uint8Array([0x60]), 0x1000, 0x1000, 0x1003, 'Ripped music');
    const t = parsePsid(sidWithTexts(sid, { name: 'Låten', author: 'Rob Hubbard', released: 'Cybernoid II - file' }));
    expect(t).toMatchObject({ name: 'Låten', author: 'Rob Hubbard', released: 'Cybernoid II - file', rsid: false, location: 0x1000, play: 0x1003 });
    // 31 characters at most, one not in Latin-1 is ?
    expect(parsePsid(sidWithTexts(sid, { name: 'x'.repeat(40) + '♪' })).name).toBe('x'.repeat(31));
    expect(parsePsid(sidWithTexts(sid, { author: 'a ♪' })).author).toBe('a ?');
    // what is not given stays
    expect(parsePsid(sidWithTexts(sid, { author: 'me' })).name).toBe('Ripped music');
  });
});

describe('library.json and the folders', () => {
  const tune = makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Tune');
  const font = charsetFile(new Uint8Array(16).fill(0x55), 0x2000);
  const entry = (e: Partial<LibraryEntry>): LibraryEntry => ({ kind: 'sid', file: 'tune.sid', name: 'Tune', added: 5, hash: libraryHash(tune), ...e });

  it('reads the entries it can, leaves out the rest', () => {
    // (a snapshot's disks and tapes, and where the tape stood; what is none of it is left out, as for another kind)
    const media = { disks: ['C:\\d\\a.d64', 'C:\\d\\b.d64'], disk: 1, tapes: ['C:\\d\\g.tap'], tape: 0, tapePos: 1234 };
    const snap = entry({ kind: 'snapshots', file: 'One.vsf', media });
    expect(readLibraryIndex(JSON.parse(libraryIndexJson([snap])))).toEqual([snap]);
    expect(readLibraryIndex({ items: [{ ...snap, media: { disks: [7, 'C:\\d\\a.d64'], disk: 9, tapePos: 5 } }] })[0].media).toEqual({ disks: ['C:\\d\\a.d64'], disk: 0 });
    expect(readLibraryIndex({ items: [{ ...snap, media: { tapePos: 5 } }, entry({ media })] }).map(e => e.media)).toEqual([undefined, undefined]);
    const json = libraryIndexJson([entry({ from: { text: 'Game', start: 0x1000, end: 0x1003 }, digi: { nmi: true, hz: 8000 }, busy: [[0x2000, 0x2100]] })]);
    expect(readLibraryIndex(JSON.parse(json))).toEqual([entry({ from: { text: 'Game', start: 0x1000, end: 0x1003 }, digi: { nmi: true, hz: 8000 }, busy: [[0x2000, 0x2100]] })]);
    expect(readLibraryIndex({ items: [{ kind: 'sid', file: '../x.sid', name: 'x', hash: '1' }, { kind: 'bitmap', file: 'x.sid', name: 'x', hash: '1' }, null, 7] })).toEqual([]);
    expect(readLibraryIndex(null)).toEqual([]);
    expect(readLibraryIndex({ items: [{ kind: 'chars', file: 'f.64c', name: 'f', hash: 'ab', colors: { bg: 0, fg: 1, mc1: 2, mc2: 99 }, mc: true }] })).toEqual([{ kind: 'chars', file: 'f.64c', name: 'f', hash: 'ab', added: 0, mc: true }]);
  });

  it('gives each file its entry, and the files put there by hand', () => {
    const r = libraryItems([entry({})], [
      { kind: 'sid', file: 'tune.sid', bytes: tune, mtime: 9 },
      { kind: 'chars', file: 'mine.64c', bytes: font, mtime: 7 },
      { kind: 'chars', file: 'broken.bin', bytes: new Uint8Array(0), mtime: 7 },
    ]);
    expect(r.changed).toBe(false);
    expect(r.items.map(i => [i.kind, i.file, i.name, i.added, !!i.own])).toEqual([['sid', 'tune.sid', 'Tune', 5, false], ['chars', 'mine.64c', 'mine', 7, true]]);
    expect(r.items[1]).toMatchObject({ load: 0x2000, data: new Uint8Array(16).fill(0x55) });
  });

  it('finds a renamed file by its bytes and drops entries whose file is gone', () => {
    const r = libraryItems([entry({ from: { text: 'Game' } }), entry({ kind: 'chars', file: 'gone.64c', hash: 'ffffffff' })], [{ kind: 'sid', file: 'renamed.sid', bytes: tune, mtime: 9 }]);
    expect(r.changed).toBe(true);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ file: 'renamed.sid', name: 'Tune', from: { text: 'Game' } });
    expect(r.index).toEqual([entry({ file: 'renamed.sid', from: { text: 'Game' } })]);
  });

  it('drops no entry while its file may be one that cannot be read now', () => {
    const game = entry({ from: { text: 'Game' } }), acid = entry({ kind: 'instruments', file: 'Lead/Acid.mins' });
    const other = entry({ file: 'other.sid', hash: 'eeeeeeee' }), gone = entry({ kind: 'chars', file: 'gone.64c', hash: 'ffffffff' });
    const sid = (file: string, bytes = tune): LibraryFile => ({ kind: 'sid', file, bytes, mtime: 9 });
    const now = (index: LibraryEntry[], files: LibraryFile[], ...unread: Pick<LibraryEntry, 'kind' | 'file'>[]) => { const r = libraryItems(index, files, unread); return [r.items.map(i => [i.file, !!i.own]), r.index, r.changed]; };
    // it is not listed, its entry stays as it is, and another file of the same bytes is not taken for it
    expect(now([game], [sid('copy.sid')], { kind: 'sid', file: 'Tune.sid' })).toEqual([[['copy.sid', true]], [game], false]);
    // renamed by hand and not to be read: the entry waits, and is the file's again when it can be
    expect(now([game], [], { kind: 'sid', file: 'renamed.sid' })).toEqual([[], [game], false]);
    expect(now([game], [sid('renamed.sid')])).toEqual([[['renamed.sid', false]], [{ ...game, file: 'renamed.sid' }], true]);
    // a folder that cannot be listed: a kind's own, and one of the instruments'; nothing there can be the .64c, which is gone
    expect(now([game, acid, gone], [], { kind: 'sid', file: '' }, { kind: 'instruments', file: 'Lead/' })).toEqual([[], [game, acid], true]);
    // (and another folder's instrument of the same bytes is not the one in there)
    const bytes = new TextEncoder().encode(instrumentText(newInstrument('Acid'))), same = { ...acid, hash: libraryHash(bytes) };
    expect(now([same], [{ kind: 'instruments', file: 'Bass/Acid.mins', bytes, mtime: 9 }], { kind: 'instruments', file: 'Lead/' })).toEqual([[['Bass/Acid.mins', true]], [same], false]);
    // nor can a file with an entry of its own be another one's
    expect(now([game, other], [], { kind: 'sid', file: 'tune.sid' })).toEqual([[], [game], true]);
    // what is there and no .sid now: half of one, while another program writes it
    expect(now([game], [sid('tune.sid', tune.slice(0, 40))])).toEqual([[], [game], false]);
  });

  it('takes a file changed by hand with its new bytes', () => {
    const other = makePsid(new Uint8Array([0x60]), 0x1000, 0x1000, 0x1000, 'Other');
    const r = libraryItems([entry({})], [{ kind: 'sid', file: 'tune.sid', bytes: other, mtime: 9 }]);
    expect(r.changed).toBe(true);
    expect(r.index[0].hash).toBe(libraryHash(other));
  });
});

describe('playlists of the library\'s SIDs', () => {
  const a = { file: 'Commando.sid', hash: '0000000a' }, b = { file: 'Monty.sid', hash: '0000000b' }, c = { file: 'Rambo.sid', hash: '0000000c' };
  const lists: LibraryPlaylist[] = [{ name: 'Hubbard', tunes: [a, b] }, { name: 'Games', tunes: [c, { ...a, song: 2 }] }];

  it('are made, renamed and deleted by their names, one of a name whatever its case', () => {
    expect(addPlaylist([], '  Rob   Hubbard ')).toEqual([{ name: 'Rob Hubbard', tunes: [] }]);
    expect(() => addPlaylist(lists, 'hubbard')).toThrow('There is a playlist "Hubbard" already');
    expect(() => addPlaylist(lists, '   ')).toThrow('A playlist needs a name');
    expect(playlistName('x'.repeat(200))).toHaveLength(PLAYLIST_NAME_MAX);
    expect(newPlaylistName(lists)).toBe('Playlist 1');
    expect(newPlaylistName([...lists, { name: 'playlist 1', tunes: [] }])).toBe('Playlist 2');
    expect(playlistOf(lists, 'GAMES')?.tunes).toHaveLength(2);
    expect(renamePlaylist(lists, 'games', 'Game music').map(l => l.name)).toEqual(['Hubbard', 'Game music']);
    // its own name in another case is a rename, another list's name is not
    expect(renamePlaylist(lists, 'Games', 'GAMES')[1].name).toBe('GAMES');
    expect(() => renamePlaylist(lists, 'Games', 'hubbard')).toThrow('There is a playlist "Hubbard" already');
    expect(() => renamePlaylist(lists, 'None', 'x')).toThrow('There is no playlist "None"');
    expect(removePlaylist(lists, 'hubbard').map(l => l.name)).toEqual(['Games']);
  });

  it('take tunes last, each once with a song, and have them moved and taken out', () => {
    const r = addPlaylistTunes(lists, 'Hubbard', [c, a, { ...a, song: 1 }]);
    expect(r.added).toBe(2);
    expect(r.playlists[0].tunes).toEqual([a, b, c, { ...a, song: 1 }]);
    expect(r.playlists[1]).toBe(lists[1]);
    expect(addPlaylistTunes(lists, 'Hubbard', [{ file: 'COMMANDO.SID', hash: 'x' }]).added).toBe(0);
    expect(movePlaylistTune(lists, 'Hubbard', 0, 1)[0].tunes).toEqual([b, a]);
    expect(movePlaylistTune(lists, 'Hubbard', 0, 2)[0]).toBe(lists[0]);
    expect(removePlaylistTune(lists, 'Games', 0)[1].tunes).toEqual([{ ...a, song: 2 }]);
    expect(lists[0].tunes).toEqual([a, b]);
  });

  it('are read from their file, what is no playlist left out', () => {
    expect(readPlaylists(JSON.parse(playlistsJson(lists)))).toEqual(lists);
    expect(readPlaylists({ playlists: [
      { name: ' Mine ', tunes: [a, { file: '..\\evil.sid', hash: 'x' }, { file: 'x.prg', hash: 'x' }, { file: 'ok.sid' }, { file: 'Song.sid', hash: '12345678', song: 3 }, { file: 'Odd.sid', hash: '1', song: 999 }, 7] },
      { name: 'mine', tunes: [] }, { name: '', tunes: [a] }, { tunes: [a] }, 'x', null,
      { name: 'Empty' },
    ] })).toEqual([{ name: 'Mine', tunes: [a, { file: 'Song.sid', hash: '12345678', song: 3 }, { file: 'Odd.sid', hash: '1' }] }, { name: 'Empty', tunes: [] }]);
    expect(readPlaylists(null)).toEqual([]);
    expect(readPlaylists({ playlists: 'x' })).toEqual([]);
  });

  it('follow the files: one renamed by hand is found by its bytes, one that is gone stays in its list', () => {
    const sids = [{ file: 'Commando (Hubbard).sid', hash: '0000000a' }, { file: 'Monty.sid', hash: '000000bb' }];
    const now = playlistsNow(lists, sids);
    expect(now.changed).toBe(true);
    expect(now.playlists[0].tunes).toEqual([{ file: 'Commando (Hubbard).sid', hash: '0000000a' }, { file: 'Monty.sid', hash: '000000bb' }]);
    // (Rambo.sid is not there: its tune stays as it was; the song stays with the tune)
    expect(now.playlists[1].tunes).toEqual([c, { file: 'Commando (Hubbard).sid', hash: '0000000a', song: 2 }]);
    expect(playlistsNow(now.playlists, sids)).toEqual({ playlists: now.playlists, changed: false });
    // renamed or moved to the Recycle Bin in the app
    expect(playlistsFileChanged(lists, 'commando.sid', 'Commando 2.sid', '000000aa')[1].tunes).toEqual([c, { file: 'Commando 2.sid', hash: '000000aa', song: 2 }]);
    expect(playlistsFileChanged(lists, 'Other.sid', 'x.sid', '1')).toEqual(lists);
    expect(playlistsFileRemoved(lists, 'COMMANDO.sid').map(l => l.tunes)).toEqual([[b], [c]]);
    expect(playlistsFileRemoved(lists, 'Monty.sid')[1]).toBe(lists[1]);
  });
});
