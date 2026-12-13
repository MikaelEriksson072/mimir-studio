/* The file manager (spec 13.5u), the main process' side: folders of this computer (a temporary one), the C64
 * Ultimate's over FTP (the tests' made server, which answers as the firmware's own), and disk images gone into on
 * both. */
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, containerList, containerRead, DiskEdit, dirArtBytes, dirArtLine, dirArtText, readPc64, type ToolchainSettings } from '@mimir/core';
import { fakeFtp, type FakeFtp } from '../../../packages/core/test/helpers/fake-ftp';
import { createFiles, type Files } from '../electron/main/files';
import { recentKindOfFile } from '../electron/main/recent';
import { filesSchema, ultimateSchema } from '../electron/main/schemas';
import type { FmListing, FmPlace, FmRequest, FmResult } from '../shared/ipc';

let root = '', ftp: FakeFtp, files: Files;
const trashed: string[] = [], droppedAt: [string, string][] = [];
const settings: ToolchainSettings = { ...DEFAULT_SETTINGS, ultimateHost: '127.0.0.1', ultimatePassword: 'secret' };
const prg = (load: number, n: number, fill = 0xea) => { const b = new Uint8Array(n + 2).fill(fill); b[0] = load & 255; b[1] = load >> 8; return b; };
const here = (...parts: string[]): FmPlace => ({ dev: 'pc', path: join(root, ...parts) });
const dev = (path: string, inside = false): FmPlace => ({ dev: 'ult', path, ...(inside ? { inside: true } : {}) });
type Ok = Extract<FmResult, { ok: true }>;
async function ask(req: FmRequest): Promise<Ok> {
  const r = await files.call(filesSchema.parse(req) as FmRequest);
  if (!r.ok) throw new Error(r.error);
  return r;
}
const list = async (at: FmPlace): Promise<FmListing> => (await ask({ op: 'list', at })).listing!;
const names = (l: FmListing) => l.entries.map(e => e.name);

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'mimir-files-'));
  ftp = await fakeFtp({ password: 'secret' });
  process.env.MIMIR_ULTIMATE_FTP_PORT = String(ftp.port);
  files = createFiles({
    settings: () => settings, reveal: () => undefined, folders: () => [{ label: 'Test', path: root }, { label: 'Gone', path: join(root, 'no-such') }],
    trash: async (p) => { trashed.push(p); await rm(p, { recursive: true }); },
    dropped: (dir, name) => { droppedAt.push([dir, name]); },
  });
  await mkdir(join(root, 'work', 'sub'), { recursive: true });
  await mkdir(join(root, 'out'));
  await writeFile(join(root, 'work', 'first.prg'), prg(0x0801, 600));
  await writeFile(join(root, 'work', 'notes.seq'), new Uint8Array(300).fill(0x41));
  await writeFile(join(root, 'work', 'sub', 'deep.prg'), prg(0xc000, 10));
});
afterAll(async () => {
  files.close();
  await ftp.close();
  delete process.env.MIMIR_ULTIMATE_FTP_PORT;
  await rm(root, { recursive: true, force: true });
});

describe('the file manager on this computer', () => {
  it('names where to start: the C64 Ultimate, the drives, the folders that are there', async () => {
    const p = (await ask({ op: 'places' })).places!;
    expect(p[0]).toEqual({ label: 'C64 Ultimate', place: { dev: 'ult', path: '/' }, kind: 'ultimate', note: '127.0.0.1' });
    expect(p.some(x => x.kind === 'drive')).toBe(true);
    expect(p.filter(x => x.kind === 'folder').map(x => x.label)).toEqual(['Test']);
  });

  it('lists a folder: folders first, the place above, the way down to it', async () => {
    const l = await list(here('work'));
    expect(names(l)).toEqual(['sub', 'first.prg', 'notes.seq']);
    expect(l.entries[0]).toMatchObject({ kind: 'dir', size: null });
    expect(l.entries[1]).toMatchObject({ kind: 'file', size: 602 });
    expect(l.parent).toEqual({ dev: 'pc', path: root });
    expect(l.crumbs.at(-1)).toEqual({ name: 'work', place: here('work') });
    expect(typeof l.free === 'number' && l.free > 0).toBe(true);
  });

  it('makes a disk image, goes into it, and copies files into it', async () => {
    expect((await ask({ op: 'new', at: here('work'), kind: 'd64', file: 'game', name: 'MY DISK', id: 'MS' })).made).toBe('game.d64');
    const disk: FmPlace = { ...here('work', 'game.d64'), inside: true };
    const folder = await list(here('work'));
    expect(folder.entries.find(e => e.name === 'game.d64')).toMatchObject({ holds: 'd64', size: 174848 });
    let l = await list(disk);
    expect(l.inside).toMatchObject({ kind: 'd64', title: 'MY DISK', id: 'MS 2A', free: 664, blocks: 664, writable: true, directory: true });
    expect(l.entries).toEqual([]);
    expect(l.parent).toEqual(here('work'));
    const r = await ask({ op: 'copy', from: here('work'), ids: ['first.prg', 'notes.seq', 'sub'], to: disk });
    expect(r.did).toEqual(['FIRST added, 3 blocks', 'NOTES added, 2 blocks']);
    expect(r.not).toEqual(['sub is a folder: a D64 has none']);
    // (the answer has the image as it is now)
    expect(names(r.listing!)).toEqual(['FIRST', 'NOTES']);
    l = await list(disk);
    expect(l.entries.map(e => [e.name, e.type, e.blocks, e.size, e.load])).toEqual([['FIRST', 'PRG', 3, 602, 0x0801], ['NOTES', 'SEQ', 2, 300, null]]);
    expect(l.inside!.free).toBe(659);
  });

  it('asks before a file that is there is written over, then does as told', async () => {
    const disk: FmPlace = { ...here('work', 'game.d64'), inside: true };
    await writeFile(join(root, 'work', 'first.prg'), prg(0x0801, 100, 0x60));
    const asked = await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: disk });
    expect(asked.exists).toEqual(['FIRST']);
    expect(asked.did).toBeUndefined();
    expect((await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: disk, over: 'skip' })).not).toEqual(['"FIRST" is there already']);
    expect((await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: disk, over: 'yes' })).did).toEqual(['FIRST replaced, 1 block']);
    const bytes = new Uint8Array(await readFile(join(root, 'work', 'game.d64')));
    expect(new DiskEdit(bytes).read('FIRST')).toEqual(prg(0x0801, 100, 0x60));
  });

  it('copies C64 files out to a folder, as they are or as PC64 files, and moves them out', async () => {
    const disk: FmPlace = { ...here('work', 'game.d64'), inside: true };
    const l = await list(disk);
    let r = await ask({ op: 'copy', from: disk, ids: l.entries.map(e => e.id), to: here('out') });
    expect(r.did).toEqual(['FIRST copied as FIRST.prg', 'NOTES copied as NOTES.seq']);
    expect((await readdir(join(root, 'out'))).sort()).toEqual(['FIRST.prg', 'NOTES.seq']);
    expect(new Uint8Array(await readFile(join(root, 'out', 'FIRST.prg')))).toEqual(prg(0x0801, 100, 0x60));
    // again: they are there
    expect((await ask({ op: 'copy', from: disk, ids: [l.entries[0].id], to: here('out') })).exists).toEqual(['FIRST.prg']);
    r = await ask({ op: 'copy', from: disk, ids: [l.entries[0].id], to: here('out'), as: 'pc64' });
    expect(r.did).toEqual(['FIRST copied as first.p00']);
    const p00 = readPc64(new Uint8Array(await readFile(join(root, 'out', 'first.p00'))));
    expect(p00.name).toBe('FIRST');
    expect(p00.data).toEqual(prg(0x0801, 100, 0x60));
    // a PC64 file goes back in with the name its header has
    await ask({ op: 'new', at: here('out'), kind: 'd81', file: 'big.d81', name: 'BIG', id: '81' });
    const big: FmPlace = { ...here('out', 'big.d81'), inside: true };
    expect((await ask({ op: 'copy', from: here('out'), ids: ['first.p00'], to: big })).did).toEqual(['FIRST added, 1 block']);
    // moved out: gone from the disk
    r = await ask({ op: 'copy', from: disk, ids: [l.entries[1].id], to: here('out'), move: true, over: 'yes' });
    expect(r.did).toEqual(['NOTES moved as NOTES.seq']);
    expect(names(await list(disk))).toEqual(['FIRST']);
  });

  it('moves a file from one disk image to another, with its name\'s bytes', async () => {
    const disk: FmPlace = { ...here('work', 'game.d64'), inside: true }, big: FmPlace = { ...here('out', 'big.d81'), inside: true };
    await ask({ op: 'delete', at: big, ids: (await list(big)).entries.map(e => e.id) });
    const l = await list(disk);
    const r = await ask({ op: 'copy', from: disk, ids: [l.entries[0].id], to: big, move: true });
    expect(r.did).toEqual(['FIRST added, 1 block']);
    expect(names(await list(disk))).toEqual([]);
    expect(names(await list(big))).toEqual(['FIRST']);
    expect((await list(disk)).inside!.free).toBe(664);
  });

  it('refuses an entry of a disk that is not as it was listed', async () => {
    const big: FmPlace = { ...here('out', 'big.d81'), inside: true };
    const l = await list(big);
    await ask({ op: 'rename', at: big, id: l.entries[0].id, to: 'SECOND' });
    const r = await files.call({ op: 'delete', at: big, ids: [l.entries[0].id] });
    expect(r).toEqual({ ok: false, error: 'big.d81 has changed since it was listed: it is listed again' });
    expect(names(await list(big))).toEqual(['SECOND']);
  });

  it('copies and moves folders between folders, and removes to the Recycle Bin', async () => {
    await ask({ op: 'mkdir', at: here(), name: 'two' });
    let r = await ask({ op: 'copy', from: here('work'), ids: ['sub', 'notes.seq'], to: here('two') });
    expect(r.did).toEqual(['sub copied (a folder)', 'notes.seq copied']);
    expect(await readdir(join(root, 'two', 'sub'))).toEqual(['deep.prg']);
    // a folder into itself
    r = await ask({ op: 'copy', from: here('two'), ids: ['sub'], to: here('two', 'sub') });
    expect(r.not).toEqual(['sub: a folder cannot go into itself']);
    await ask({ op: 'mkdir', at: here('two'), name: 'moved' });
    r = await ask({ op: 'copy', from: here('two'), ids: ['sub', 'notes.seq'], to: here('two', 'moved'), move: true });
    expect(r.did).toEqual(['sub moved', 'notes.seq moved']);
    expect((await readdir(join(root, 'two', 'moved'))).sort()).toEqual(['notes.seq', 'sub']);
    expect(await readdir(join(root, 'two'))).not.toContain('sub');
    expect((await ask({ op: 'rename', at: here('two', 'moved'), id: 'notes.seq', to: 'text.seq' })).made).toBe('text.seq');
    r = await ask({ op: 'delete', at: here('two'), ids: ['moved'] });
    expect(r.did).toEqual(['moved to the Recycle Bin']);
    expect(trashed).toEqual([join(root, 'two', 'moved')]);
    expect(await files.call({ op: 'mkdir', at: here('two'), name: 'a/b' })).toMatchObject({ ok: false });
    expect(await files.call({ op: 'copy', from: here('two'), ids: ['sub'], to: here('two') })).toMatchObject({ ok: false, error: expect.stringContaining('the same place') });
  });

  it('reads and writes a disk\'s directory as it is written, and validates the disk', async () => {
    const big = here('out', 'big.d81');
    let d = (await ask({ op: 'dir', at: big })).dir!;
    expect(d).toMatchObject({ kind: 'd81', room: 296, free: 3159 });
    expect(d.rows.length).toBe(1);
    const line = dirArtBytes(dirArtLine(dirArtText('-- mimir --', true)));
    await ask({ op: 'setdir', at: big, rows: [line, d.rows[0], line], name: dirArtText('ART DISK'), id: Uint8Array.from([0x4d, 0x53, 0xa0, 0x33, 0x44]) });
    d = (await ask({ op: 'dir', at: big })).dir!;
    expect(d.rows.length).toBe(3);
    const l = await list({ ...big, inside: true });
    expect(l.inside).toMatchObject({ title: 'ART DISK', id: 'MS 3D' });
    expect(l.entries.map(e => [e.type, e.blocks])).toEqual([['DEL', 0], ['PRG', 1], ['DEL', 0]]);
    expect((await ask({ op: 'validate', at: big })).did).toEqual(['Nothing was wrong: the BAM is as the files say']);
    // the file between the lines is still read
    const bytes = new Uint8Array(await readFile(join(root, 'out', 'big.d81')));
    expect(containerRead(bytes, 'd81', 1).data).toEqual(prg(0x0801, 100, 0x60));
    expect(await files.call({ op: 'dir', at: here('work', 'first.prg') })).toMatchObject({ ok: false });
  });

  it('stops a job that was told to', async () => {
    await ask({ op: 'cancel', job: 7 });
    const r = await files.call({ op: 'copy', from: here('work'), ids: ['first.prg'], to: here('out'), over: 'yes', job: 7 });
    expect(r).toMatchObject({ ok: false, kind: 'cancelled' });
    // the next one with that number runs
    expect((await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: here('out'), over: 'yes', job: 7 })).did).toEqual(['first.prg copied']);
  });

  it('makes sub-directories in a 1581 disk image, goes into them, and copies and moves files between the directories of one image', async () => {
    await mkdir(join(root, 'big'));
    await writeFile(join(root, 'big', 'one.prg'), prg(0x0801, 600));
    await writeFile(join(root, 'big', 'two.prg'), prg(0xc000, 3000, 0x60));
    await ask({ op: 'new', at: here('big'), kind: 'd81', file: 'disk', name: 'BIG', id: 'B1' });
    const disk: FmPlace = { ...here('big', 'disk.d81'), inside: true };
    expect((await list(disk)).inside).toMatchObject({ kind: 'd81', free: 3160, dirs: { most: 40 } });
    // F7 in a D64 is refused in words; in the D81 it is a sub-directory of so many tracks
    await expect(ask({ op: 'mkdir', at: { ...here('work', 'game.d64'), inside: true }, name: 'x' })).rejects.toThrow(/D64 has no folders: only a 1581 disk \(\.d81\) has sub-directories/);
    const made = await ask({ op: 'mkdir', at: disk, name: 'games', tracks: 5 });
    expect([made.made, made.did]).toEqual(['GAMES', ['GAMES made: a sub-directory on tracks 76-80']]);
    await expect(ask({ op: 'mkdir', at: disk, name: 'games', tracks: 3 })).rejects.toThrow(/"games" is on the disk already/);
    let l = await list(disk);
    const entry = l.entries[0];
    expect(entry).toMatchObject({ name: 'GAMES', kind: 'c64', type: 'CBM', blocks: 200, note: 'a sub-directory: tracks 76-80, 160 blocks for files' });
    expect(entry.sub).toBe(`76:47414d4553${'a0'.repeat(11)}`);
    expect(l.inside).toMatchObject({ free: 2960, dirs: { most: 39 } });
    // into it: the way down, the place above, its own blocks
    const sub: FmPlace = { ...disk, sub: [entry.sub!] };
    l = await list(sub);
    expect([l.entries, l.parent, l.crumbs.slice(-2).map(c => c.name), l.crumbs.at(-1)!.place]).toEqual([[], disk, ['disk.d81', 'GAMES'], sub]);
    expect(l.inside).toMatchObject({ kind: 'd81', title: 'GAMES', id: 'B1 3D', free: 160, blocks: 160, what: 'a sub-directory of a 1581 disk: tracks 76-80', sub: { track: 76, tracks: 5 }, dirs: { most: 4 } });
    // files from a folder into it, and one into the disk's own directory
    const into = await ask({ op: 'copy', from: here('big'), ids: ['one.prg', 'two.prg'], to: sub });
    expect([into.did, into.listing!.entries.map(e => e.name), into.listing!.parent, into.listing!.inside!.free]).toEqual([['ONE added, 3 blocks', 'TWO added, 12 blocks'], ['ONE', 'TWO'], disk, 145]);
    await ask({ op: 'copy', from: here('big'), ids: ['one.prg'], to: disk });
    expect(names(await list(disk))).toEqual(['GAMES', 'ONE']);
    // between two directories of the one image: a copy up, a move down, in one write of its bytes each
    l = await list(sub);
    const up = await ask({ op: 'copy', from: sub, ids: [l.entries[1].id], to: disk });
    expect([up.did, up.listing!.entries.map(e => e.name)]).toEqual([['TWO added, 12 blocks'], ['GAMES', 'ONE', 'TWO']]);
    expect(names(await list(sub)), 'the sub-directory still has both').toEqual(['ONE', 'TWO']);
    const rootList = await list(disk);
    await expect(ask({ op: 'copy', from: disk, ids: [rootList.entries[1].id], to: sub, over: 'ask' })).resolves.toMatchObject({ exists: ['ONE'] });
    const down = await ask({ op: 'copy', from: disk, ids: [rootList.entries[1].id, rootList.entries[2].id], to: sub, move: true, over: 'yes' });
    expect(down.did).toEqual(['ONE replaced, 3 blocks', 'TWO replaced, 12 blocks']);
    expect([names(await list(disk)), names(await list(sub)), (await list(sub)).inside!.free, (await list(disk)).inside!.free]).toEqual([['GAMES'], ['ONE', 'TWO'], 145, 2960]);
    // a sub-directory itself is not copied: its files are; out to a folder they go as from any image
    await expect(ask({ op: 'copy', from: disk, ids: [(await list(disk)).entries[0].id], to: here('out') })).resolves.toMatchObject({ did: [], not: ['"GAMES" is a sub-directory: go into it and copy its files'] });
    l = await list(sub);
    await mkdir(join(root, 'from-sub'));
    await ask({ op: 'copy', from: sub, ids: [l.entries[1].id], to: here('from-sub') });
    expect(new Uint8Array(await readFile(join(root, 'from-sub', 'two.prg')))).toEqual(prg(0xc000, 3000, 0x60));
    // its directory as it is written, the name its header has, and validate: all in the sub-directory
    const dir = (await ask({ op: 'dir', at: sub })).dir!;
    expect([String.fromCharCode(...dir.name.subarray(0, 5)), dir.rows.length, dir.free, dir.room]).toEqual(['GAMES', 2, 145, 296]);
    await ask({ op: 'setdir', at: sub, name: dirArtText('arcade'), rows: [dirArtBytes(dirArtLine(dirArtText('--------'))), ...dir.rows] });
    expect([(await list(sub)).inside!.title, names(await list(sub)), (await list(disk)).inside!.title]).toEqual(['ARCADE', ['--------', 'ONE', 'TWO'], 'BIG']);
    expect((await ask({ op: 'validate', at: sub })).did).toEqual(['Nothing was wrong: the BAM is as the files say']);
    expect((await ask({ op: 'validate', at: disk })).did).toEqual(['Nothing was wrong: the BAM is as the files say']);
    expect((await list(sub)).inside!.free).toBe(145);
    // a sub-directory inside it, and what the image is to the rest of Mimir's readers: the same disk
    const deep = await ask({ op: 'mkdir', at: sub, name: 'deep', tracks: 3 });
    expect(deep.did).toEqual(['DEEP made: a sub-directory on tracks 78-80']);
    const inner: FmPlace = { ...disk, sub: [entry.sub!, (await list(sub)).entries.find(e => e.name === 'DEEP')!.sub!] };
    expect([(await list(inner)).crumbs.slice(-3).map(c => c.name), (await list(inner)).parent]).toEqual([['disk.d81', 'GAMES', 'DEEP'], sub]);
    const image = new DiskEdit(new Uint8Array(await readFile(join(root, 'big', 'disk.d81'))));
    expect([image.files.map(f => f.name), image.dirAt(76)?.files.map(f => f.name), image.dirAt(78)?.files]).toEqual([['GAMES'], ['--------', 'ONE', 'TWO', 'DEEP'], []]);
    // renamed in the disk's directory, the side that is in it is told to go up; removed with all in it
    const g = (await list(disk)).entries[0];
    await ask({ op: 'rename', at: disk, id: g.id, to: 'old games' });
    await expect(list(sub)).rejects.toThrow(/disk\.d81: the sub-directory is not there any more \(or has another name now\): go up and into it again/);
    const gone = await ask({ op: 'delete', at: disk, ids: [(await list(disk)).entries[0].id] });
    expect(gone.did).toEqual(['OLD GAMES removed with all that was in it: 200 blocks free again']);
    expect((await list(disk)).inside).toMatchObject({ free: 3160, dirs: { most: 40 } });
  });

  it('finds the folder of a file dropped on the window, and goes into a folder that is dropped', async () => {
    const a = await ask({ op: 'locate', path: join(root, 'work', 'first.prg') });
    expect([a.listing!.place, a.name, names(a.listing!).includes('first.prg')]).toEqual([here('work'), 'first.prg', true]);
    const b = await ask({ op: 'locate', path: join(root, 'work', 'sub') });
    expect([b.listing!.place, b.name, names(b.listing!)]).toEqual([here('work', 'sub'), undefined, ['deep.prg']]);
    await expect(ask({ op: 'locate', path: join(root, 'work', 'no-such.prg') })).rejects.toThrow(/no-such\.prg is not there/);
    await expect(ask({ op: 'locate', path: 'first.prg' })).rejects.toThrow(/Not a path of this computer/);
    // dropped on Mimir's own window (`dialogs`): the folder is told, for the file dialogs of the file's kind; only then
    expect(droppedAt).toEqual([]);
    const c = await ask({ op: 'locate', path: join(root, 'work', 'game.d64'), dialogs: true });
    expect([c.listing!.place, c.name]).toEqual([here('work'), 'game.d64']);
    await ask({ op: 'locate', path: join(root, 'work', 'sub'), dialogs: true });
    await expect(ask({ op: 'locate', path: join(root, 'work', 'no-such.d64'), dialogs: true })).rejects.toThrow(/is not there/);
    expect(droppedAt).toEqual([[join(root, 'work'), 'game.d64'], [join(root, 'work', 'sub'), '']]);
    expect(['a.d64', 'B.G64', 'c.d71', 'd.d81', 'e.tap', 'f.T64', 'g.mimir.json', 'h.prg', 'i.vsf', 'j.crt', 'k'].map(recentKindOfFile)).toEqual(['disk', 'disk', 'disk', 'disk', 'tape', 'tape', 'project', 'prg', 'prg', 'prg', 'prg']);
    expect(filesSchema.safeParse({ op: 'locate', path: 'C:\\x', dialogs: 'yes' }).success).toBe(false);
  });

  it('takes no path with a line break in it', () => {
    expect(filesSchema.safeParse({ op: 'list', at: { dev: 'pc', path: 'C:\\x', inside: true, sub: ['71:47414d4553a0a0a0a0a0a0a0a0a0a0a0'] } }).success).toBe(true);
    for (const sub of [['71'], ['771:47414d4553a0a0a0a0a0a0a0a0a0a0a0'], ['71:../x'], [71]]) expect(filesSchema.safeParse({ op: 'list', at: { dev: 'pc', path: 'C:\\x', inside: true, sub } }).success, String(sub)).toBe(false);
    for (const tracks of [2, 80, 3.5]) expect(filesSchema.safeParse({ op: 'mkdir', at: { dev: 'pc', path: 'C:\\x', inside: true }, name: 'x', tracks }).success, String(tracks)).toBe(false);
    expect(filesSchema.safeParse({ op: 'list', at: { dev: 'ult', path: '/Usb0\r\nDELE /x' } }).success).toBe(false);
    expect(filesSchema.safeParse({ op: 'delete', at: { dev: 'ult', path: '/Usb0' }, ids: ['a\nb'] }).success).toBe(false);
    expect(filesSchema.safeParse({ op: 'list', at: { dev: 'usb', path: '/' } }).success).toBe(false);
    // the device's own file put in a drive (ultimate:call): a path of the device, nothing that ends the query
    expect(ultimateSchema.safeParse({ op: 'mountPath', drive: 'a', path: '/Usb0/games/a b.d64' }).success).toBe(true);
    for (const path of ['Usb0/a.d64', '/Usb0/a.d64?mode=x', '/Usb0/a.d64&x', '/Usb0/a\n.d64', '/']) expect(ultimateSchema.safeParse({ op: 'mountPath', drive: 'a', path }).success, path).toBe(false);
  });
});

describe('the file manager on the C64 Ultimate, over FTP', () => {
  it('lists the device\'s root and a folder', async () => {
    ftp.dirs.add('/Usb0/games');
    ftp.files.set('/Usb0/hello.prg', prg(0x0801, 20));
    const l = await list(dev('/'));
    expect(names(l)).toEqual(['Flash', 'Temp', 'Usb0']);
    expect(l.parent).toBeNull();
    expect(l.crumbs).toEqual([{ name: 'C64 Ultimate', place: dev('/') }]);
    const u = await list(dev('/Usb0'));
    expect(u.entries.map(e => [e.name, e.kind, e.size])).toEqual([['games', 'dir', null], ['hello.prg', 'file', 22]]);
    expect(u.crumbs.map(c => c.name)).toEqual(['C64 Ultimate', 'Usb0']);
    expect(u.parent).toEqual(dev('/'));
    expect(ftp.log).toContain('PASS ***');
  });

  it('sends files and folders to the device and fetches them', async () => {
    let r = await ask({ op: 'copy', from: here('work'), ids: ['first.prg', 'sub', 'game.d64'], to: dev('/Usb0/games') });
    expect(r.did).toEqual(['first.prg copied', 'sub copied (a folder)', 'game.d64 copied']);
    expect(ftp.fileAt('/Usb0/games/first.prg')).toEqual(prg(0x0801, 100, 0x60));
    expect(ftp.fileAt('/Usb0/games/sub/deep.prg')).toEqual(prg(0xc000, 10));
    expect((await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: dev('/Usb0/games') })).exists).toEqual(['first.prg']);
    await mkdir(join(root, 'back'));
    r = await ask({ op: 'copy', from: dev('/Usb0'), ids: ['games', 'hello.prg'], to: here('back') });
    expect(r.did).toEqual(['games copied (a folder)', 'hello.prg copied']);
    expect(new Uint8Array(await readFile(join(root, 'back', 'games', 'sub', 'deep.prg')))).toEqual(prg(0xc000, 10));
    expect(new Uint8Array(await readFile(join(root, 'back', 'hello.prg')))).toEqual(prg(0x0801, 20));
  });

  it('goes into a disk image on the device and changes it there', async () => {
    const disk = dev('/Usb0/games/game.d64', true);
    expect((await list(dev('/Usb0/games'))).entries.find(e => e.name === 'game.d64')).toMatchObject({ holds: 'd64' });
    let l = await list(disk);
    expect(l.inside).toMatchObject({ kind: 'd64', title: 'MY DISK' });
    expect(l.crumbs.map(c => c.name)).toEqual(['C64 Ultimate', 'Usb0', 'games', 'game.d64']);
    expect(l.crumbs.at(-1)!.place).toEqual(disk);
    // a program of this computer straight into the image on the device
    const r = await ask({ op: 'copy', from: here('work'), ids: ['first.prg'], to: disk });
    expect(r.did).toEqual(['FIRST added, 1 block']);
    expect(containerList(ftp.fileAt('/Usb0/games/game.d64')!, 'd64').items.map(i => i.name)).toEqual(['FIRST']);
    // and a file of the device's own into it
    expect((await ask({ op: 'copy', from: dev('/Usb0'), ids: ['hello.prg'], to: disk })).did).toEqual(['HELLO added, 1 block']);
    l = await list(disk);
    expect(names(l)).toEqual(['FIRST', 'HELLO']);
    await ask({ op: 'rename', at: disk, id: l.entries[1].id, to: 'WORLD' });
    l = await list(disk);
    expect(names(l)).toEqual(['FIRST', 'WORLD']);
    // out of the image to a folder of the device, and removed from the image
    expect((await ask({ op: 'copy', from: disk, ids: [l.entries[1].id], to: dev('/Temp'), move: true })).did).toEqual(['WORLD moved as WORLD.prg']);
    expect(ftp.fileAt('/Temp/WORLD.prg')).toEqual(prg(0x0801, 20));
    expect(names(await list(disk))).toEqual(['FIRST']);
    expect((await ask({ op: 'read', at: disk, id: (await list(disk)).entries[0].id }))).toMatchObject({ name: 'FIRST.prg', bytes: prg(0x0801, 100, 0x60) });
  });

  it('makes folders and images on the device, renames, moves and removes', async () => {
    expect((await ask({ op: 'mkdir', at: dev('/Usb0'), name: 'new' })).made).toBe('new');
    expect(await files.call({ op: 'mkdir', at: dev('/Usb0'), name: 'NEW' })).toEqual({ ok: false, error: 'NEW is there already' });
    expect((await ask({ op: 'new', at: dev('/Usb0/new'), kind: 'd71', file: 'two.d71', name: 'TWO SIDES', id: '71' })).made).toBe('two.d71');
    expect(ftp.fileAt('/Usb0/new/two.d71')!.length).toBe(349696);
    expect((await list(dev('/Usb0/new/two.d71', true))).inside).toMatchObject({ kind: 'd71', free: 1328 });
    await ask({ op: 'rename', at: dev('/Usb0/new'), id: 'two.d71', to: 'sides.d71' });
    expect(names(await list(dev('/Usb0/new')))).toEqual(['sides.d71']);
    // moved within the device: a new name, not a copy
    const before = ftp.log.length;
    expect((await ask({ op: 'copy', from: dev('/Usb0/new'), ids: ['sides.d71'], to: dev('/Temp'), move: true })).did).toEqual(['sides.d71 moved']);
    expect(ftp.log.slice(before).filter(c => /^(RETR|STOR|RNFR|RNTO)/.test(c))).toEqual(['RNFR /Usb0/new/sides.d71', 'RNTO /Temp/sides.d71']);
    // moved to this computer: fetched, then removed there
    await ask({ op: 'copy', from: dev('/Temp'), ids: ['sides.d71'], to: here('back'), move: true });
    expect(ftp.fileAt('/Temp/sides.d71')).toBeNull();
    expect((await readFile(join(root, 'back', 'sides.d71'))).length).toBe(349696);
    // a folder with what is in it
    const r = await ask({ op: 'delete', at: dev('/Usb0'), ids: ['games', 'new'] });
    expect(r.did).toEqual(['games removed', 'new removed']);
    expect(names(await list(dev('/Usb0')))).toEqual(['hello.prg']);
    expect([...ftp.files.keys()].filter(k => k.startsWith('/Usb0/games'))).toEqual([]);
  });

  it('connects again after the device closed the connection', async () => {
    ftp.drop();
    await new Promise(r => setTimeout(r, 50));
    expect(names(await list(dev('/Usb0')))).toEqual(['hello.prg']);
  });

  it('says a wrong password and a missing address in words', async () => {
    settings.ultimatePassword = 'wrong';
    let r = await files.call({ op: 'list', at: dev('/') });
    expect(r).toMatchObject({ ok: false, kind: 'password' });
    expect((r as { error: string }).error).toContain('Settings → Toolchain → C64 Ultimate');
    settings.ultimatePassword = 'secret';
    settings.ultimateHost = '';
    r = await files.call({ op: 'list', at: dev('/') });
    expect(r).toMatchObject({ ok: false, kind: 'address' });
    settings.ultimateHost = 'http://127.0.0.1:80/';
    expect(names(await list(dev('/')))).toEqual(['Flash', 'Temp', 'Usb0']);
  });
});
