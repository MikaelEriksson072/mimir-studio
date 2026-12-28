/* SidTracker in a project (spec 10.11): the song in its file a moment after each change, the settings and what is no part of
 * the song in the project, the project's songs opened, made, renamed and deleted, and what SidTracker has outside of
 * projects there again when the project is left. The folder is one in memory. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: () => undefined, trkOpen: vi.fn(), trkHooks: () => undefined, trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: () => undefined, trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: vi.fn(), trkTaking: () => false, trkScope: () => false }));
const kept: string[] = [];
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => ({ kept: null, aside: [] }), dropAside: async () => undefined, keepSong: async (k: { song: { title: string } }) => { kept.push(k.song.title); return null; } }));
vi.stubGlobal('window', globalThis);
vi.stubGlobal('addEventListener', () => undefined);
const own = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => own.get(k) ?? null, setItem: (k: string, v: string) => { own.set(k, v); }, removeItem: (k: string) => { own.delete(k); } });
vi.stubGlobal('requestAnimationFrame', () => 0);

const files = new Map<string, { bytes: Uint8Array; mtime: number }>(); let clock = 1000, full = false;
const at = (dir: string, path: string) => `${dir}/${path}`, enc = (s: string) => new TextEncoder().encode(s);
vi.stubGlobal('kr', {
  onCloseAsked: () => undefined, onFsChanged: () => undefined, setUnsaved: () => undefined,
  assemblerList: async ({ dir }: { dir: string }) => ({ entries: [...files].filter(([k]) => k.startsWith(`${dir}/`)).map(([k, f]) => ({ path: k.slice(dir.length + 1), dir: false, mtime: f.mtime })).sort((a, b) => a.path.localeCompare(b.path)) }),
  assemblerRead: async ({ dir, path }: { dir: string; path: string }) => { const f = files.get(at(dir, path)); if (!f) throw new Error('not there'); return { bytes: f.bytes, mtime: f.mtime }; },
  assemblerWrite: async ({ dir, path, bytes }: { dir: string; path: string; bytes: Uint8Array }) => { if (full) throw new Error('the disk is full'); clock += 10; files.set(at(dir, path), { bytes, mtime: clock }); return { mtime: clock }; },
  assemblerChange: async ({ dir, op, path, to }: { dir: string; op: string; path: string; to?: string }) => { const f = files.get(at(dir, path)); if (!f) throw new Error('not there'); files.delete(at(dir, path)); if (op === 'rename') files.set(at(dir, to!), f); },
});
const { newSong, readSong, songText, createProject } = await import('@mimir/core');
const { useProject } = await import('../src/store/project');
const { edit, keepNow, loadKept, openTrkSong, outsideSong, setPref, setRange, trk, undo } = await import('../src/store/tracker');
const { flushTrkProject, freeSongFile, lookAgain, useTrkProject } = await import('../src/lib/tracker-project');
const { newTrk, openTrkBytes, openTrkOfProject, removeTrk, renameTrk, useTrkFiles } = await import('../src/lib/tracker-files');
const { trkUi } = await import('../src/lib/tracker-ui');

const song = (title: string) => ({ ...newSong(), title }), name = (title: string) => edit('Name', s => ({ ...s, title }));
const inFile = (f: string) => readSong(new TextDecoder().decode(files.get(at('C:/p', f))!.bytes)).title;
const put = (f: string, title: string) => { clock += 10; files.set(at('C:/p', f), { bytes: enc(songText(song(title))), mtime: clock }); };
const home = (dir = 'C:/p') => ({ dir, file: `${dir}/p.mimir`, name: 'p' });
const said: string[] = [];
const enter = async (tracker: object = {}) => { useProject.setState({ home: home(), present: createProject({ name: 'p', files: [], tracker }) }); await loadKept(newSong); };
const leave = async () => { useProject.setState({ home: null, present: createProject({ files: [] }) }); await loadKept(newSong); };
const info = () => useProject.getState().present.tracker!;

beforeEach(async () => { await leave(); files.clear(); full = false; said.length = 0; trkUi.toast = m => { said.push(m); }; openTrkSong(song('outside'), null, true); });
afterEach(leave);

describe('a SidTracker project', () => {
  it('opens the song it had open, and what is outside is there again when it is left, with what can be undone', async () => {
    name('outside, changed'); put('a.mtrk', 'A'); put('b.mtrk', 'B');
    await enter({ song: 'b.mtrk' });
    expect(trk()).toMatchObject({ name: 'b.mtrk', dirty: false, ready: true }); expect(trk().song.title).toBe('B');
    expect(useTrkProject.getState()).toMatchObject({ songs: ['a.mtrk', 'b.mtrk'], file: 'b.mtrk' }); expect(outsideSong()?.song.title).toBe('outside, changed');
    name('B2'); await leave();
    expect(inFile('b.mtrk')).toBe('B2'); expect(trk().song.title).toBe('outside, changed'); expect(trk().dirty).toBe(true);
    undo(); expect(trk().song.title).toBe('outside'); expect(useTrkProject.getState().dir).toBeNull();
  });
  it('writes the song to its file as it is changed, and nothing when it is not', async () => {
    put('a.mtrk', 'A'); await enter({ song: 'a.mtrk' }); const was = files.get('C:/p/a.mtrk')!.mtime;
    await flushTrkProject(); expect(files.get('C:/p/a.mtrk')!.mtime).toBe(was);
    name('A2'); expect(trk().dirty).toBe(true); await keepNow(); expect(inFile('a.mtrk')).toBe('A2'); expect(trk().dirty).toBe(false);
  });
  it('without a song has a new one, which gets a file with the project\'s name once it is changed', async () => {
    await enter(); expect(useTrkProject.getState().file).toBeNull(); expect(files.size).toBe(0);
    edit('Speed', s => ({ ...s, volume: 9 })); await flushTrkProject();
    expect([...files.keys()]).toEqual(['C:/p/p.mtrk']); expect(info().song).toBe('p.mtrk');
  });
  it('keeps the settings, and each song\'s range, muted and armed voices: Mimir\'s own are as they were', async () => {
    put('a.mtrk', 'A'); put('b.mtrk', 'B'); setPref('octave', 2); await enter({ song: 'a.mtrk', settings: { octave: 6, view: 'live' } });
    expect(trk()).toMatchObject({ octave: 6, view: 'live' });
    setPref('octave', 5); setPref('hover', true); setRange(0, { from: 4, to: 8 }); await flushTrkProject();
    expect(info().settings).toMatchObject({ octave: 5, hover: true, view: 'live' }); expect(info().songs!['a.mtrk'].ranges).toEqual({ 0: { from: 4, to: 8 } });
    await openTrkOfProject('b.mtrk'); expect(trk().ranges).toEqual({}); expect(info().song).toBe('b.mtrk');
    await openTrkOfProject('a.mtrk'); expect(trk().ranges).toEqual({ 0: { from: 4, to: 8 } });
    const kept = structuredClone(info()); await leave(); expect(trk()).toMatchObject({ octave: 2, hover: false });
    await enter(kept); expect(trk()).toMatchObject({ octave: 5, hover: true, ranges: { 0: { from: 4, to: 8 } } });
  });
  it('gets a new song, and one from elsewhere, as files of their own', async () => {
    put('a.mtrk', 'A'); await enter({ song: 'a.mtrk' }); name('A2');
    expect(await newTrk('a')).toBe(true); expect(trk().name).toBe('a 2.mtrk'); expect(inFile('a.mtrk')).toBe('A2');
    expect(await openTrkBytes('x.mtrk', enc(songText(song('X'))), 'D:\\music\\x.mtrk')).toBe(true);
    expect(trk().name).toBe('x.mtrk'); expect(useTrkProject.getState().songs).toEqual(['a 2.mtrk', 'a.mtrk', 'x.mtrk']);
    name('X2'); await keepNow(); expect(inFile('x.mtrk')).toBe('X2');
    expect(freeSongFile('A', ['a.mtrk', 'a 2.mtrk'])).toBe('A 3.mtrk');
  });
  it('has its song\'s file renamed and deleted; the next one is there then', async () => {
    put('a.mtrk', 'A'); put('b.mtrk', 'B'); await enter({ song: 'a.mtrk' }); setRange(0, { from: 0, to: 4 });
    expect(await renameTrk('c')).toBe(true); expect(useTrkProject.getState()).toMatchObject({ file: 'c.mtrk', songs: ['b.mtrk', 'c.mtrk'] }); expect(info().songs!['c.mtrk'].ranges).toEqual({ 0: { from: 0, to: 4 } });
    await removeTrk(); expect(files.has('C:/p/c.mtrk')).toBe(false); expect(trk().song.title).toBe('B'); expect(info().song).toBe('b.mtrk');
    await removeTrk(); expect(files.size).toBe(0); expect(useTrkProject.getState()).toMatchObject({ file: null, songs: [] }); await leave(); expect(files.size).toBe(0);
  });
  it('reads a song that something else changed again, and loses none of two that were changed', async () => {
    put('a.mtrk', 'A'); await enter({ song: 'a.mtrk' }); put('a.mtrk', 'git'); await lookAgain();
    expect(trk().song.title).toBe('git'); expect(said.at(-1)).toContain('read again');
    put('a.mtrk', 'theirs'); name('mine'); await keepNow();
    expect(inFile('a.mtrk')).toBe('mine'); expect(inFile('a (other).mtrk')).toBe('theirs'); expect(said.at(-1)).toContain('changed outside of Mimir while you worked');
  });
  it('says when the song could not be written, and leaves no such song without asking', async () => {
    put('a.mtrk', 'A'); await enter({ song: 'a.mtrk' }); full = true; name('A2'); await keepNow();
    expect(trk().unkept).toContain('full'); expect(trk().dirty).toBe(true);
    const other = newTrk('b'); await vi.waitFor(() => { expect(useTrkFiles.getState().ask).toBeTruthy(); }); useTrkFiles.getState().ask!.answer('cancel'); expect(await other).toBe(false); expect(trk().song.title).toBe('A2');
    full = false; name('A3'); await keepNow(); expect(trk().unkept).toBeNull(); expect(inFile('a.mtrk')).toBe('A3');
  });
  it('goes past a song that cannot be read, which stays as it is', async () => {
    files.set('C:/p/a.mtrk', { bytes: enc('<<<<<<< HEAD'), mtime: 5 }); put('b.mtrk', 'B'); await enter({ song: 'a.mtrk' });
    expect(trk().song.title).toBe('B'); expect(said[0]).toContain('a.mtrk was not opened'); name('B2'); await leave();
    expect(new TextDecoder().decode(files.get('C:/p/a.mtrk')!.bytes)).toBe('<<<<<<< HEAD');
  });
});
