/* The file manager (spec 13.5u), the main process' side: folders of this computer (a temporary one), the C64
 * Ultimate's over FTP (the tests' made server, which answers as the firmware's own), and disk images gone into on
 * both. */
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, containerList, containerRead, DiskEdit, dirArtBytes, dirArtLine, dirArtText, makeDemo, packWithBrokkr, parsePrg, readPc64, unpackPrg, type ToolchainSettings } from '@mimir/core';
import { fakeFtp, type FakeFtp } from '../../../packages/core/test/helpers/fake-ftp';
import { createFiles, type Files } from '../electron/main/files';
import { recentKindOfFile } from '../electron/main/recent';
import { filesSchema, ultimateSchema } from '../electron/main/schemas';
import type { FmListing, FmPlace, FmRequest, FmResult } from '../shared/ipc';

let root = '', ftp: FakeFtp, files: Files;
const trashed: string[] = [], droppedAt: [string, string, string | null][] = [], unpackedWith: (number | null)[] = [], allowed: string[] = [];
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
    dropped: (dir, name, tab) => { droppedAt.push([dir, name, tab]); },
    allow: dir => { allowed.push(dir); },
    // (the app runs these in worker threads; here they run in the test, Sindri with its stand-in ROMs)
    pack: req => packWithBrokkr(req.files, req.prefs),
    unpack: async (prg, disk) => { unpackedWith.push(disk ? disk.length : null); return unpackPrg(prg, null, disk); },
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

  it('reads a program of a disk image with the disk, for it to be mounted with it (Open in Mimir)', async () => {
    const disk: FmPlace = { ...here('work', 'game.d64'), inside: true };
    const l = await list(disk), image = await readFile(join(root, 'work', 'game.d64'));
    const d = new DiskEdit(new Uint8Array(image));
    const r = await ask({ op: 'read', at: disk, id: l.entries[0].id, disk: true });
    expect(r).toMatchObject({ name: 'FIRST.prg', bytes: prg(0x0801, 600) });
    expect(r.disk).toEqual({ name: 'game.d64', bytes: new Uint8Array(image), track: d.files[0].track, sector: d.files[0].sector });
    // (asked without it, or a file of a folder: no disk)
    expect((await ask({ op: 'read', at: disk, id: l.entries[0].id })).disk).toBeUndefined();
    expect((await ask({ op: 'read', at: here('work'), id: 'first.prg', disk: true })).disk).toBeUndefined();
    expect(filesSchema.safeParse({ op: 'read', at: disk, id: l.entries[0].id, disk: 'yes' }).success).toBe(false);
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

  it('gives a copy _copy in its name where that name is there already, and leaves what is there', async () => {
    const from = here('cp', 'from'), to = here('cp', 'to');
    for (const d of ['from/dir', 'to/dir']) await mkdir(join(root, 'cp', d), { recursive: true });
    for (const [f, n] of [['from/a.prg', 9], ['from/a_copy.prg', 8], ['from/new.prg', 7], ['from/dir/in.prg', 6], ['to/A.prg', 1], ['to/dir/in.prg', 2]] as const) await writeFile(join(root, 'cp', f), prg(0x0801, n));
    const req = { op: 'copy', from, ids: ['a.prg', 'a_copy.prg', 'new.prg', 'dir'], to, over: 'copy' } satisfies FmRequest;
    expect(filesSchema.safeParse(req).success).toBe(true);
    const r = await ask(req);
    expect([r.exists, r.not, r.copies]).toEqual([undefined, [], 2]);
    expect(r.did).toEqual(['a.prg copied as a_copy2.prg', 'a_copy.prg copied', 'new.prg copied', 'dir copied as dir_copy (a folder)']);
    expect((await readdir(join(root, 'cp', 'to'))).sort()).toEqual(['A.prg', 'a_copy.prg', 'a_copy2.prg', 'dir', 'dir_copy', 'new.prg']);
    const size = async (f: string) => (await readFile(join(root, 'cp', 'to', f))).length;
    expect([await size('A.prg'), await size('a_copy2.prg'), await size('dir/in.prg'), await size('dir_copy/in.prg')]).toEqual([3, 11, 4, 8]);

    // into a disk image, out of it again, and moved with it
    await ask({ op: 'new', at: here('cp'), kind: 'd64', file: 'cp.d64', name: 'CP', id: 'CP' });
    const disk: FmPlace = { ...here('cp', 'cp.d64'), inside: true };
    await ask({ op: 'copy', from: to, ids: ['A.prg'], to: disk, over: 'copy' });
    const into = await ask({ op: 'copy', from, ids: ['a.prg', 'new.prg'], to: disk, over: 'copy' });
    expect([into.did, into.not, into.copies]).toEqual([['a added as A_COPY, 1 block', 'NEW added, 1 block'], [], 1]);
    const l = await list(disk);
    expect(l.entries.map(e => e.size)).toEqual([3, 11, 9]);
    await ask({ op: 'copy', from: disk, ids: [l.entries[0].id], to: here('cp'), over: 'copy' });
    const out = await ask({ op: 'copy', from: disk, ids: [l.entries[0].id], to: here('cp'), over: 'copy', move: true });
    expect([out.did, out.copies]).toEqual([['A moved as A_copy.prg'], 1]);
    expect((await list(disk)).entries.length).toBe(2);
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
    // out to a folder its files go as from any image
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

  it('copies and moves whole sub-directories: to another 1581 disk, to a folder and back, within the image; and makes and formats partitions', async () => {
    await mkdir(join(root, 'whole', 'stuff', 'inner'), { recursive: true });
    await writeFile(join(root, 'whole', 'stuff', 'one.prg'), prg(0x0801, 600));
    await writeFile(join(root, 'whole', 'stuff', 'note.seq'), Uint8Array.from([1, 2, 3]));
    await writeFile(join(root, 'whole', 'stuff', 'inner', 'two.prg'), prg(0xc000, 3000, 0x60));
    for (const file of ['a', 'b']) await ask({ op: 'new', at: here('whole'), kind: 'd81', file, name: file, id: '01' });
    await ask({ op: 'new', at: here('whole'), kind: 'd64', file: 'c', name: 'c', id: '01' });
    const a: FmPlace = { ...here('whole', 'a.d81'), inside: true }, b: FmPlace = { ...here('whole', 'b.d81'), inside: true }, c: FmPlace = { ...here('whole', 'c.d64'), inside: true };
    const entry = async (at: FmPlace, name: string) => (await list(at)).entries.find(e => e.name === name)!;
    const into = async (at: FmPlace, name: string): Promise<FmPlace> => ({ ...at, sub: [...(at.sub ?? []), (await entry(at, name)).sub!] });
    // a folder into a 1581 disk: a sub-directory with one in it; a D64 has none
    expect(await ask({ op: 'copy', from: here('whole'), ids: ['stuff'], to: a, over: 'copy' })).toMatchObject({ did: ['STUFF added, a sub-directory of 5 tracks with 3 files'], not: [] });
    const stuff = await into(a, 'STUFF');
    expect([names(await list(stuff)), names(await list(await into(stuff, 'INNER')))]).toEqual([['INNER', 'NOTE', 'ONE'], ['TWO']]);
    expect((await ask({ op: 'copy', from: here('whole'), ids: ['stuff'], to: c })).not).toEqual(['stuff is a folder: a D64 has none']);
    expect((await ask({ op: 'copy', from: a, ids: [(await entry(a, 'STUFF')).id], to: c })).not).toEqual(['"STUFF" is a sub-directory: only a 1581 disk (.d81) has them']);
    // to the other disk, moved: gone where it was, all of it there
    const moved = await ask({ op: 'copy', from: a, ids: [(await entry(a, 'STUFF')).id], to: b, move: true });
    expect([moved.did, moved.not, names(await list(a)), (await list(a)).inside!.free, (await list(b)).inside!.free]).toEqual([['STUFF added, a sub-directory of 5 tracks with 3 files'], [], [], 3160, 2960]);
    // out as a folder: its files and the folder in it; a second time beside it with _copy
    await mkdir(join(root, 'whole', 'out'));
    const id = (await entry(b, 'STUFF')).id;
    expect(await ask({ op: 'copy', from: b, ids: [id], to: here('whole', 'out'), over: 'copy' })).toMatchObject({ did: ['STUFF copied as the folder STUFF'], not: [] });
    expect(new Uint8Array(await readFile(join(root, 'whole', 'out', 'STUFF', 'INNER', 'TWO.prg')))).toEqual(prg(0xc000, 3000, 0x60));
    expect(await ask({ op: 'copy', from: b, ids: [id], to: here('whole', 'out'), over: 'copy' })).toMatchObject({ copies: 1, did: ['STUFF copied as the folder STUFF_copy'] });
    // moved out with a line drawn in its directory, which no folder has: the files go, and it is left where it was
    const before = await into(b, 'STUFF'), art = (await ask({ op: 'dir', at: before })).dir!;
    await ask({ op: 'setdir', at: before, rows: [dirArtBytes(dirArtLine(dirArtText('--------'))), ...art.rows] });
    await mkdir(join(root, 'whole', 'drawn'));
    expect(await ask({ op: 'copy', from: b, ids: [id], to: here('whole', 'drawn'), move: true })).toMatchObject({ did: ['STUFF copied as the folder STUFF'], not: ['"STUFF": 1 line drawn in its directory has no file to be in a folder', '"STUFF": not all of it went, so it is left where it was'] });
    expect(names(await list(b))).toEqual(['STUFF']);
    await ask({ op: 'setdir', at: before, rows: art.rows });
    // within the image: not into itself; into another directory of it, moved
    const inB = await into(b, 'STUFF');
    expect((await ask({ op: 'copy', from: b, ids: [id], to: inB })).not).toEqual(['"STUFF": a sub-directory cannot go into itself']);
    const up = await ask({ op: 'copy', from: inB, ids: [(await entry(inB, 'INNER')).id], to: b, move: true });
    expect([up.did, names(await list(b)), names(await list(inB)), names(await list(await into(b, 'INNER')))]).toEqual([['INNER added, a sub-directory of 3 tracks with 1 file'], ['STUFF', 'INNER'], ['NOTE', 'ONE'], ['TWO']]);
    // a folder moved in is gone only when all of it went: a disk image in it does not
    await ask({ op: 'new', at: here('whole', 'stuff'), kind: 'd64', file: 'game', name: 'x', id: '01' });
    const part = await ask({ op: 'copy', from: here('whole'), ids: ['stuff'], to: a, move: true });
    expect(part.not).toEqual(['stuff / game.d64 is itself a 1541 disk: go into it and copy its files', '"stuff": not all of it went, so it is left where it was']);
    await expect(stat(join(root, 'whole', 'stuff', 'one.prg'))).resolves.toBeTruthy();
    await rm(join(root, 'whole', 'stuff', 'game.d64'));
    await ask({ op: 'delete', at: a, ids: [(await entry(a, 'STUFF')).id] });
    expect((await ask({ op: 'copy', from: here('whole'), ids: ['stuff'], to: a, move: true })).not).toEqual([]);
    await expect(stat(join(root, 'whole', 'stuff'))).rejects.toThrow();
    // a partition: made where it is asked for, copied out as its blocks and in again, formatted as a sub-directory
    expect((await ask({ op: 'mkpart', at: a, name: 'boot', blocks: 1, from: [1, 0] })).did).toEqual(['BOOT made: a partition of 1 block from track 1 sector 0']);
    await expect(ask({ op: 'mkpart', at: a, name: 'boot2', blocks: 1, from: [1, 0] })).rejects.toThrow(/1 blocks? from track 1 sector 0 (is|are) not free/);
    await ask({ op: 'mkpart', at: a, name: 'area', blocks: 120 });
    const area = await entry(a, 'AREA');
    expect([area.formattable, area.sub, area.readable, (await entry(a, 'BOOT')).formattable]).toEqual([true, undefined, true, undefined]);
    expect((await ask({ op: 'copy', from: a, ids: [(await entry(a, 'BOOT')).id], to: here('whole', 'out') })).did).toEqual(['BOOT copied as BOOT.cbm']);
    expect((await readFile(join(root, 'whole', 'out', 'BOOT.cbm'))).length).toBe(256);
    expect((await ask({ op: 'copy', from: here('whole', 'out'), ids: ['BOOT.cbm'], to: b })).did).toEqual(['BOOT added, 1 block']);
    await expect(ask({ op: 'format', at: a, id: (await entry(a, 'BOOT')).id })).rejects.toThrow(/cannot be a sub-directory/);
    expect((await ask({ op: 'format', at: a, id: area.id })).did![0]).toMatch(/^AREA formatted: an empty sub-directory on tracks \d+-\d+$/);
    expect(names(await list(await into(a, 'AREA')))).toEqual([]);
    for (const at of [a, b]) expect((await ask({ op: 'validate', at })).did).toEqual(['Nothing was wrong: the BAM is as the files say']);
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
    // (on SidTracker's tab: for its dialogs, whatever the file is)
    await ask({ op: 'locate', path: join(root, 'work', 'first.prg'), dialogs: 'tracker' });
    expect(droppedAt).toEqual([[join(root, 'work'), 'game.d64', null], [join(root, 'work', 'sub'), '', null], [join(root, 'work'), 'first.prg', 'tracker']]);
    expect(['a.d64', 'B.G64', 'c.d71', 'd.d81', 'e.tap', 'f.T64', 'g.mimir', 'h.prg', 'i.vsf', 'j.crt', 'k'].map(recentKindOfFile)).toEqual(['disk', 'disk', 'disk', 'disk', 'tape', 'tape', 'project', 'prg', 'vsf', 'crt', 'prg']);
    expect(filesSchema.safeParse({ op: 'locate', path: 'C:\\x', dialogs: 'yes' }).success).toBe(false);
  });

  it('finds the Assembler project a source opened in Mimir is in, and allows only the folder it opens (mimir)', async () => {
    const m = (...p: string[]) => join(root, 'mimir', ...p);
    const project = (asm: boolean) => JSON.stringify({ version: 1, name: 'x', files: [], ...(asm ? { asm: { lang: 'kickass', main: null } } : {}) });
    await mkdir(m('game', 'src', 'lib'), { recursive: true });
    await mkdir(m('loose'), { recursive: true });
    await mkdir(m('reasm', 'export'), { recursive: true });
    await writeFile(m('game', 'game.mimir'), project(true));
    await writeFile(m('game', 'other.mimir'), project(false));
    await writeFile(m('game', 'main.asm'), '* = $0801\n');
    await writeFile(m('game', 'src', 'lib', 'macros.asm'), '.macro x() {}\n');
    await writeFile(m('game', 'build.bat'), 'java -jar kickass.jar main.asm\n');
    await writeFile(m('loose', 'demo.s'), '* = $1000\n');
    await writeFile(m('loose', 'notes.txt'), 'notes\n');
    await writeFile(m('reasm', 'reasm.mimir'), project(false));
    await writeFile(m('reasm', 'reasm.asm'), '* = $0801\n');
    await writeFile(m('reasm', 'export', 'reasm.asm'), '* = $0801\n');
    allowed.length = 0;
    // a source in the project's folder, and two folders down: the project (the file named after the folder, though another is there)
    expect(await ask({ op: 'mimir', path: m('game', 'main.asm') })).toEqual({ ok: true, path: m('game', 'main.asm'), asm: { dir: m('game'), file: m('game', 'game.mimir') } });
    expect((await ask({ op: 'mimir', path: m('game', 'src', 'lib', 'macros.asm') })).asm).toEqual({ dir: m('game'), file: m('game', 'game.mimir') });
    // a text file of the project's folder: its project too
    expect((await ask({ op: 'mimir', path: m('game', 'build.bat') })).asm).toEqual({ dir: m('game'), file: m('game', 'game.mimir') });
    expect(allowed).toEqual([m('game'), m('game'), m('game')]);
    // a source with no project above it: its folder becomes one (no project file yet); a text file there has none, and nothing is allowed for it
    allowed.length = 0;
    expect((await ask({ op: 'mimir', path: m('loose', 'demo.s') })).asm).toEqual({ dir: m('loose'), file: null });
    expect(await ask({ op: 'mimir', path: m('loose', 'notes.txt') })).toEqual({ ok: true, path: m('loose', 'notes.txt') });
    expect(allowed).toEqual([m('loose')]);
    // a re-assembler project's own folder is not taken; a folder below it becomes an Assembler project of its own
    allowed.length = 0;
    await expect(ask({ op: 'mimir', path: m('reasm', 'reasm.asm') })).rejects.toThrow(/reasm\.asm is in the folder of the project x \(reasm\.mimir\), which is a project of the re-assembler/);
    expect((await ask({ op: 'mimir', path: m('reasm', 'export', 'reasm.asm') })).asm).toEqual({ dir: m('reasm', 'export'), file: null });
    expect(allowed).toEqual([m('reasm', 'export')]);
    // a project file: its folder; what is none of these, a folder, a relative path and a file that is not there are refused
    allowed.length = 0;
    expect(await ask({ op: 'mimir', path: m('reasm', 'reasm.mimir') })).toEqual({ ok: true, path: m('reasm', 'reasm.mimir') });
    expect(allowed).toEqual([m('reasm')]);
    allowed.length = 0;
    await expect(ask({ op: 'mimir', path: join(root, 'work', 'first.prg') })).rejects.toThrow(/first\.prg is not a project, a source or a text file/);
    await expect(ask({ op: 'mimir', path: m('game') })).rejects.toThrow(/is not a file that is there/);
    await expect(ask({ op: 'mimir', path: m('game', 'gone.asm') })).rejects.toThrow(/is not a file that is there/);
    await expect(ask({ op: 'mimir', path: 'main.asm' })).rejects.toThrow(/Not a path of this computer/);
    expect(allowed).toEqual([]);
    expect(filesSchema.safeParse({ op: 'mimir', path: '' }).success).toBe(false);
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

describe('Pack and Unpack in the file manager', () => {
  const demo = makeDemo();
  /** the demo's bytes are in a program, in place */
  const holdsDemo = (bytes: Uint8Array): boolean => {
    const f = parsePrg('demo', demo.prg), out = parsePrg('out', bytes), at = f.load - out.load;
    return at >= 0 && Buffer.from(out.bytes.subarray(at, at + f.bytes.length)).equals(Buffer.from(f.bytes));
  };
  const pk = (...parts: string[]) => here('pk', ...parts);

  it('packs a program with Brokkr beside it, and says what the others are', async () => {
    await mkdir(join(root, 'pk', 'sub'), { recursive: true });
    await writeFile(join(root, 'pk', 'raster-demo.prg'), demo.prg);
    await writeFile(join(root, 'pk', 'notes.txt'), 'hello');
    const r = await ask({ op: 'pack', at: pk(), ids: ['raster-demo.prg', 'notes.txt', 'sub'], to: pk(), format: 'exomizer', effort: 'normal' });
    expect(r.report!.map(x => [x.name, x.out])).toEqual([['notes.txt', undefined], ['sub', undefined], ['raster-demo.prg', 'raster-demo-brokkr.prg']]);
    expect(r.report![0].text).toBe('not a .prg or .p00 file: a C64 program, its load address first, is what is packed');
    expect(r.report![1].text).toBe('a folder: go into it and choose its programs');
    expect(r.report![2].text).toMatch(/^\d+ bytes packed to \d+ \(\d+\.\d %\), Exomizer's format; it starts with the SYS of its BASIC line, and was decrunched to the same bytes in Brokkr's emulated C64$/);
    expect(r.made).toBe('raster-demo-brokkr.prg');
    const packed = await readFile(join(root, 'pk', 'raster-demo-brokkr.prg'));
    expect([packed[0], packed[1]]).toEqual([0x01, 0x08]);
    expect(packed.length).toBeLessThan(demo.prg.length);
    expect(names(await list(pk()))).toEqual(['sub', 'notes.txt', 'raster-demo-brokkr.prg', 'raster-demo.prg']);
  });

  it('asks before it writes over the packed file; skips it, or writes over it, with the start given', async () => {
    const before = await readFile(join(root, 'pk', 'raster-demo-brokkr.prg'));
    const req: Extract<FmRequest, { op: 'pack' }> = { op: 'pack', at: pk(), ids: ['raster-demo.prg'], to: pk(), format: 'fast', effort: 'normal', start: 0x0810 };
    expect(await ask(req)).toEqual({ ok: true, exists: ['raster-demo-brokkr.prg'] });
    expect((await ask({ ...req, over: 'skip' })).report).toEqual([{ name: 'raster-demo.prg', text: 'raster-demo-brokkr.prg is there already' }]);
    expect(await readFile(join(root, 'pk', 'raster-demo-brokkr.prg'))).toEqual(before);
    const r = await ask({ ...req, over: 'yes' });
    expect(r.report![0]).toMatchObject({ name: 'raster-demo.prg', out: 'raster-demo-brokkr.prg' });
    expect(r.report![0].text).toContain("Brokkr's fast format; it starts with a jump to $0810");
    expect(await readFile(join(root, 'pk', 'raster-demo-brokkr.prg'))).not.toEqual(before);
    // nowhere to write, and a format Brokkr has none of
    expect(await files.call({ ...req, to: { dev: 'pc', path: '' } })).toEqual({ ok: false, error: 'Go into a drive first: files cannot be put among the drives' });
    expect(filesSchema.safeParse({ ...req, format: 'zip' }).success).toBe(false);
    expect(filesSchema.safeParse({ ...req, start: 0x10000 }).success).toBe(false);
  });

  it('unpacks with Sindri into a disk image on the other side: the packed one gives the demo, the demo is not packed', async () => {
    await ask({ op: 'new', at: pk(), kind: 'd64', file: 'made', name: 'MADE', id: '01' });
    const disk: FmPlace = { ...pk('made.d64'), inside: true };
    const r = await ask({ op: 'unpack', at: pk(), ids: ['raster-demo-brokkr.prg', 'raster-demo.prg'], to: disk });
    expect(r.report!.map(x => [x.name, x.out])).toEqual([['raster-demo-brokkr.prg', 'RASTER-DEMO-.UNP'], ['raster-demo.prg', undefined]]);
    expect(r.report![0].text).toMatch(/^Brokkr \/ fast format \(stage 1\) → Brokkr \/ fast format \(depacker\) peeled off: \$[0-9a-f]{4}-\$[0-9a-f]{4}, \d+ bytes; start it with SYS 2064 \(\$0810\)$/);
    expect(r.report![1].text).toMatch(/^not packed: Sindri ran it as it is/);
    // the listing that comes back is the image's with the file in it, and its bytes hold the demo
    expect(names(r.listing!)).toEqual(['RASTER-DEMO-.UNP']);
    const got = await ask({ op: 'read', at: disk, id: r.listing!.entries[0].id });
    expect(holdsDemo(got.bytes!)).toBe(true);
    expect(unpackedWith.slice(-2)).toEqual([null, null]);
  });

  it('packs and unpacks inside a disk image: beside the file, the disk in Sindri\'s drive, a name that would be written twice said', async () => {
    const disk: FmPlace = { ...pk('made.d64'), inside: true };
    let l = await list(disk);
    const r = await ask({ op: 'pack', at: disk, ids: [l.entries[0].id], to: disk, format: 'exomizer', effort: 'normal' });
    expect(r.report!.map(x => [x.name, x.out])).toEqual([['RASTER-DEMO-.UNP', 'RASTER-DEMO-.BRK']]);
    expect(names(r.listing!)).toEqual(['RASTER-DEMO-.UNP', 'RASTER-DEMO-.BRK']);
    l = await list(disk);
    expect(l.entries[1].blocks).toBeLessThan(l.entries[0].blocks!);
    // there already: asked about first
    expect(await ask({ op: 'pack', at: disk, ids: [l.entries[0].id], to: disk, format: 'exomizer', effort: 'normal' })).toEqual({ ok: true, exists: ['RASTER-DEMO-.BRK'] });
    // out of the image into the folder, unpacked: Sindri has the disk in its drive
    const u = await ask({ op: 'unpack', at: disk, ids: [l.entries[1].id], to: pk() });
    expect(u.report!.map(x => [x.name, x.out])).toEqual([['RASTER-DEMO-.BRK', 'RASTER-DEMO-.BRK-unpacked.prg']]);
    expect(unpackedWith.at(-1)).toBe(174848);
    expect(holdsDemo(await readFile(join(root, 'pk', 'RASTER-DEMO-.BRK-unpacked.prg')))).toBe(true);
    // two programs whose names are the same once cut: the second is said, the first written
    await writeFile(join(root, 'pk', 'longfilename1234.prg'), demo.prg);
    await writeFile(join(root, 'pk', 'longfilename5678.prg'), demo.prg);
    await ask({ op: 'copy', from: pk(), ids: ['longfilename1234.prg', 'longfilename5678.prg'], to: disk });
    l = await list(disk);
    const two = await ask({ op: 'pack', at: disk, ids: l.entries.filter(e => e.name.startsWith('LONGFILENAME')).map(e => e.id), to: disk, format: 'exomizer', effort: 'normal' });
    expect(two.report!.map(x => [x.name, x.out])).toEqual([['LONGFILENAME5678', undefined], ['LONGFILENAME1234', 'LONGFILENAME.BRK']]);
    expect(two.report![0].text).toBe('it would be written as LONGFILENAME.BRK, as LONGFILENAME1234 is: pack it on its own, or give one of them another name first');
    // a file that is no program
    await ask({ op: 'copy', from: here('work'), ids: ['notes.seq'], to: disk });
    l = await list(disk);
    expect((await ask({ op: 'unpack', at: disk, ids: [l.entries.find(e => e.name === 'NOTES')!.id], to: disk })).report).toEqual([{ name: 'NOTES', text: 'a SEQ file: only a program (PRG) is unpacked' }]);
  });

  it('packs a program on the C64 Ultimate, over FTP', async () => {
    await ask({ op: 'copy', from: pk(), ids: ['raster-demo.prg'], to: dev('/Temp') });
    const r = await ask({ op: 'pack', at: dev('/Temp'), ids: ['raster-demo.prg'], to: dev('/Temp'), format: 'exomizer', effort: 'normal' });
    expect(r.report![0]).toMatchObject({ name: 'raster-demo.prg', out: 'raster-demo-brokkr.prg' });
    const packed = ftp.fileAt('/Temp/raster-demo-brokkr.prg')!;
    expect(packed.length).toBeLessThan(demo.prg.length);
    // and unpacked from the device to this computer
    const u = await ask({ op: 'unpack', at: dev('/Temp'), ids: ['raster-demo-brokkr.prg'], to: pk('sub') });
    expect(u.report![0].out).toBe('raster-demo-brokkr-unpacked.prg');
    expect(holdsDemo(await readFile(join(root, 'pk', 'sub', 'raster-demo-brokkr-unpacked.prg')))).toBe(true);
  });

  it('packs several programs into one file: under the first one\'s name, and all of them are in memory when it has run', async () => {
    /** a table that is not all one byte, as a program at `at` */
    const table = (at: number, n: number) => Uint8Array.from([at & 0xff, at >> 8, ...Array.from({ length: n }, (_, i) => (i * 7 + 3) & 0xff)]);
    const one = (...parts: string[]) => here('one', ...parts);
    const parts = { 'raster-demo.prg': demo.prg, 'chars.prg': table(0x4000, 0x200), 'music.prg': table(0xc000, 0x100) };
    await mkdir(join(root, 'one'), { recursive: true });
    for (const [name, prg] of Object.entries(parts)) await writeFile(join(root, 'one', name), prg);
    await writeFile(join(root, 'one', 'notes.txt'), 'hello');
    const req: Extract<FmRequest, { op: 'pack' }> = { op: 'pack', at: one(), ids: ['chars.prg', 'music.prg', 'notes.txt', 'raster-demo.prg'], to: one(), format: 'exomizer', effort: 'normal', one: true };
    // looked at first, for the dialog: the memory they fill, what starts each, and that none overlap; nothing is written
    const look = await ask({ op: 'packlook', at: one(), ids: req.ids });
    expect(look.report).toEqual([{ name: 'notes.txt', text: 'not a .prg or .p00 file: a C64 program, its load address first, is what is packed' }]);
    expect(look.look).toMatchObject({ start: 0x0801, end: 0xc100, overlaps: [], auto: { start: 'sys', jmp: null, text: 'the SYS of the BASIC line at $0801 ($0810)' } });
    expect(look.look!.programs.map(g => [g.name, g.what, g.at])).toEqual([['chars.prg', 'load', 0x4000], ['music.prg', 'load', 0xc000], ['raster-demo.prg', 'sys', 0x0810]]);
    // one that lies over another's end is said, with whose bytes are first and whose later
    await writeFile(join(root, 'one', 'patch.prg'), Uint8Array.from([0xf0, 0x41, ...new Array<number>(0x20).fill(0xea)]));
    expect((await ask({ op: 'packlook', at: one(), ids: ['chars.prg', 'patch.prg'] })).look).toMatchObject({ start: 0x4000, end: 0x4210, zeros: 0, overlaps: [{ a: 0, b: 1, start: 0x41f0, end: 0x4200 }], auto: { start: 'jmp', jmp: 0x4000 } });
    await rm(join(root, 'one', 'patch.prg'));
    expect(names(await list(one())).sort()).toEqual(['chars.prg', 'music.prg', 'notes.txt', 'raster-demo.prg']);
    expect(filesSchema.safeParse({ op: 'packlook', at: one(), ids: req.ids, to: one() }).success).toBe(false);

    const r = await ask(req);
    expect(r.report!.map(x => [x.name, x.out])).toEqual([['notes.txt', undefined], ['chars.prg + music.prg + raster-demo.prg', 'chars-brokkr.prg']]);
    expect(r.report![1].text).toMatch(/^3 programs, \d+ bytes, packed into one file of \d+ \(\d+\.\d %\): they fill \$0801-\$c0ff, with \d+ bytes between them that are zeros; Exomizer's format; it starts with the SYS of the BASIC line at \$0801, and was decrunched to the same bytes in Brokkr's emulated C64$/);
    expect(r.made).toBe('chars-brokkr.prg');
    // one file is written, and no other
    expect(names(await list(one())).sort()).toEqual(['chars-brokkr.prg', 'chars.prg', 'music.prg', 'notes.txt', 'raster-demo.prg']);
    const packed = await readFile(join(root, 'one', 'chars-brokkr.prg'));
    expect(packed.length).toBeLessThan(Object.values(parts).reduce((n, p) => n + p.length, 0));
    // run by Sindri it leaves all three, each where it loads
    const u = await ask({ op: 'unpack', at: one(), ids: ['chars-brokkr.prg'], to: one() });
    expect(u.report!.map(x => [x.name, x.out])).toEqual([['chars-brokkr.prg', 'chars-brokkr-unpacked.prg']]);
    const out = parsePrg('out', await readFile(join(root, 'one', 'chars-brokkr-unpacked.prg')));
    for (const [name, prg] of Object.entries(parts)) {
      const p = parsePrg(name, prg);
      expect(Buffer.from(out.bytes.subarray(p.load - out.load, p.load - out.load + p.bytes.length)).equals(Buffer.from(p.bytes)), name).toBe(true);
    }
    // there already: asked about, and left with what is there
    expect(await ask(req)).toEqual({ ok: true, exists: ['chars-brokkr.prg'] });
    expect((await ask({ ...req, over: 'skip' })).report![1]).toEqual({ name: 'chars.prg + music.prg + raster-demo.prg', text: 'chars-brokkr.prg is there already' });
    expect(await readFile(join(root, 'one', 'chars-brokkr.prg'))).toEqual(packed);
    // the start given, and more names than the row says: a jump into the first table
    const five = ['a', 'b', 'c', 'd', 'e'].map((n, i) => ({ name: `${n}.prg`, prg: table(0x2000 + i * 0x100, 0x100) }));
    for (const f of five) await writeFile(join(root, 'one', f.name), f.prg);
    const many = await ask({ ...req, ids: five.map(f => f.name), format: 'fast', start: 0x2000 });
    expect(many.report).toHaveLength(1);
    expect(many.report![0]).toMatchObject({ name: 'a.prg + b.prg + c.prg + 2 more', out: 'a-brokkr.prg' });
    expect(many.report![0].text).toMatch(/^5 programs, 1290 bytes, packed into one file of \d+ \(\d+\.\d %\): they fill \$2000-\$24ff; Brokkr's fast format; it starts with a jump to \$2000, and was decrunched/);
    // one program alone is packed as it is on its own
    const alone = await ask({ ...req, ids: ['raster-demo.prg'] });
    expect(alone.report!.map(x => [x.name, x.out])).toEqual([['raster-demo.prg', 'raster-demo-brokkr.prg']]);
    expect(alone.report![0].text).toContain('it starts with the SYS of its BASIC line');

    // an order and a name of one's own: the programs in the order asked, the file under the name, .prg put after it
    const mine = await ask({ ...req, ids: ['raster-demo.prg', 'music.prg', 'chars.prg'], name: ' all ' });
    expect(mine.report!.map(x => [x.name, x.out])).toEqual([['raster-demo.prg + music.prg + chars.prg', 'all.prg']]);
    expect(mine.made).toBe('all.prg');
    expect(await ask({ ...req, ids: ['raster-demo.prg', 'music.prg', 'chars.prg'], name: 'all.prg' })).toEqual({ ok: true, exists: ['all.prg'] });
    // the order says whose bytes are there where two overlap, and whose name and load address are the file's
    await writeFile(join(root, 'one', 'patch.prg'), Uint8Array.from([0xf0, 0x41, ...new Array<number>(0x20).fill(0xea)]));
    const ab = await ask({ ...req, ids: ['chars.prg', 'patch.prg'], name: 'ab' }), ba = await ask({ ...req, ids: ['patch.prg', 'chars.prg'] });
    expect(ab.report![0]).toMatchObject({ name: 'chars.prg + patch.prg', out: 'ab.prg' });
    expect(ab.report![0].text).toContain("chars.prg and patch.prg both fill $41f0-$41ff, where the bytes are patch.prg's");
    expect(ab.report![0].text).toContain('it starts with a jump to $4000');
    expect(ba.report![0]).toMatchObject({ name: 'patch.prg + chars.prg', out: 'patch-brokkr.prg' });
    expect(ba.report![0].text).toContain("patch.prg and chars.prg both fill $41f0-$41ff, where the bytes are chars.prg's");
    expect(ba.report![0].text).toContain('it starts with a jump to $41f0');
    // a name is for one file, and one a folder can have
    expect(await files.call({ ...req, one: false, name: 'x' })).toEqual({ ok: false, error: 'A name of its own is for one file: 3 would be written' });
    expect(await files.call({ ...req, name: 'a/b' })).toEqual({ ok: false, error: 'A file\'s name cannot be empty or have any of \\ / : * ? " < > | in it' });
    expect(filesSchema.safeParse({ ...req, name: 'x'.repeat(201) }).success).toBe(false);
    // unpacked under a name of one's own
    const back = await ask({ op: 'unpack', at: one(), ids: ['all.prg'], to: one(), name: 'back' });
    expect(back.report!.map(x => [x.name, x.out])).toEqual([['all.prg', 'back.prg']]);
    expect((await readFile(join(root, 'one', 'back.prg'))).length).toBeGreaterThan(demo.prg.length);

    // inside a disk image: one file beside them, with the first one's name
    await ask({ op: 'new', at: one(), kind: 'd64', file: 'set', name: 'SET', id: '01' });
    const disk: FmPlace = { ...one('set.d64'), inside: true };
    await ask({ op: 'copy', from: one(), ids: ['raster-demo.prg', 'chars.prg', 'music.prg'], to: disk });
    const l = await list(disk);
    expect(names(l)).toEqual(['RASTER-DEMO', 'CHARS', 'MUSIC']);
    const d = await ask({ ...req, at: disk, to: disk, ids: l.entries.map(e => e.id) });
    expect(d.report!.map(x => [x.name, x.out])).toEqual([['RASTER-DEMO + CHARS + MUSIC', 'RASTER-DEMO.BRK']]);
    expect(names(d.listing!)).toEqual(['RASTER-DEMO', 'CHARS', 'MUSIC', 'RASTER-DEMO.BRK']);
    expect((await ask({ op: 'packlook', at: disk, ids: l.entries.map(e => e.id) })).look!.programs.map(g => [g.name, g.at])).toEqual([['RASTER-DEMO', 0x0810], ['CHARS', 0x4000], ['MUSIC', 0xc000]]);
    // in the image a name of one's own is a C64 name: as typed, 16 characters at most
    const dn = await ask({ ...req, at: disk, to: disk, ids: l.entries.map(e => e.id).reverse(), name: 'all in one' });
    expect(dn.report!.map(x => [x.name, x.out])).toEqual([['MUSIC + CHARS + RASTER-DEMO', 'ALL IN ONE']]);
    expect(names(dn.listing!)).toEqual(['RASTER-DEMO', 'CHARS', 'MUSIC', 'RASTER-DEMO.BRK', 'ALL IN ONE']);
    expect(await files.call({ ...req, at: disk, to: disk, ids: l.entries.map(e => e.id), name: 'ABCDEFGHIJKLMNOPQ' })).toEqual({ ok: false, error: 'A C64 file\'s name is 16 characters at most: this is 17' });
    expect(filesSchema.safeParse({ ...req, one: 'yes' }).success).toBe(false);
  }, 120_000);

  it('without Brokkr or Sindri there it says so', async () => {
    const bare = createFiles({ settings: () => settings, reveal: () => undefined, folders: () => [], trash: async () => undefined });
    expect(await bare.call({ op: 'pack', at: pk(), ids: ['raster-demo.prg'], to: pk(), format: 'exomizer', effort: 'normal' })).toEqual({ ok: false, error: 'Brokkr is not there to pack with' });
    expect(await bare.call({ op: 'unpack', at: pk(), ids: ['raster-demo.prg'], to: pk() })).toEqual({ ok: false, error: 'Sindri is not there to unpack with' });
    bare.close();
  });
});

describe('a file made in the window (a picture converted) written in a place', () => {
  const pic = () => { const b = new Uint8Array(10003).fill(7); b[0] = 0x00; b[1] = 0x60; return b; };
  const at = (...parts: string[]) => here('put', ...parts);
  beforeAll(async () => { await mkdir(join(root, 'put', 'sub'), { recursive: true }); });

  it('writes a file in a folder, and asks before it writes over one', async () => {
    expect(await ask({ op: 'put', at: at(), name: 'photo.kla', bytes: pic() })).toEqual({ ok: true, made: 'photo.kla' });
    expect(new Uint8Array(await readFile(join(root, 'put', 'photo.kla')))).toEqual(pic());
    // there already: nothing is written until it is said to
    const other = pic().fill(9, 2);
    expect(await ask({ op: 'put', at: at(), name: 'PHOTO.kla', bytes: other })).toEqual({ ok: true, exists: ['PHOTO.kla'] });
    expect(new Uint8Array(await readFile(join(root, 'put', 'photo.kla')))).toEqual(pic());
    expect((await ask({ op: 'put', at: at(), name: 'photo.kla', bytes: other, over: 'yes' })).made).toBe('photo.kla');
    expect(new Uint8Array(await readFile(join(root, 'put', 'photo.kla')))).toEqual(other);
    // a folder in the way, a name that is none, the list of the drives
    expect(await files.call({ op: 'put', at: at(), name: 'sub', bytes: pic() })).toEqual({ ok: false, error: 'sub: a folder of that name is in the way' });
    expect((await files.call({ op: 'put', at: at(), name: 'a/b.kla', bytes: pic() })).ok).toBe(false);
    expect((await files.call({ op: 'put', at: { dev: 'pc', path: '' }, name: 'x.kla', bytes: pic() })).ok).toBe(false);
    expect(filesSchema.safeParse({ op: 'put', at: at(), name: 'x.kla', bytes: new Uint8Array(0) }).success).toBe(false);
    expect(filesSchema.safeParse({ op: 'put', at: at(), name: 'x.kla', bytes: new Uint8Array(1024 * 1024 + 1) }).success).toBe(false);
  });

  it('writes a program in a disk image, its name a C64 file\'s', async () => {
    await ask({ op: 'new', at: at(), kind: 'd64', file: 'pics', name: 'PICS', id: '01' });
    const disk: FmPlace = { ...at('pics.d64'), inside: true };
    const r = await ask({ op: 'put', at: disk, name: 'photo.kla', bytes: pic() });
    expect(r.made).toBe('PHOTO.KLA');
    expect(names(r.listing!)).toEqual(['PHOTO.KLA']);
    const bytes = new Uint8Array(await readFile(join(root, 'put', 'pics.d64')));
    expect(containerRead(bytes, 'd64', 0).data).toEqual(pic());
    expect(containerList(bytes, 'd64').items[0]).toMatchObject({ type: 'PRG', load: 0x6000 });
    // the same name again: asked about, then written over
    expect(await ask({ op: 'put', at: disk, name: 'photo.kla', bytes: pic() })).toEqual({ ok: true, exists: ['PHOTO.KLA'] });
    expect(names((await ask({ op: 'put', at: disk, name: 'photo.kla', bytes: pic(), over: 'yes' })).listing!)).toEqual(['PHOTO.KLA']);
    // a name longer than a C64 file's is cut, and that is said
    const long = await ask({ op: 'put', at: disk, name: 'a holiday by the sea.gun', bytes: pic() });
    expect(long.made).toBe('A HOLIDAY BY THE');
    expect(long.not).toEqual(['a holiday by the sea.gun: its name is longer than a C64 file\'s 16 characters and was cut to "A HOLIDAY BY THE"']);
  });

  it('writes a file on the C64 Ultimate', async () => {
    expect((await ask({ op: 'put', at: dev('/'), name: 'photo.fli', bytes: pic() })).made).toBe('photo.fli');
    expect((await ask({ op: 'read', at: dev('/'), id: 'photo.fli' })).bytes).toEqual(pic());
    expect(await ask({ op: 'put', at: dev('/'), name: 'photo.fli', bytes: pic() })).toEqual({ ok: true, exists: ['photo.fli'] });
  });
});
