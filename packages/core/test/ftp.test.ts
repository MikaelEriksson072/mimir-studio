/* The FTP client for a C64 Ultimate's file system (node/ftp.ts, spec 13.5u), against a made server that answers as
 * the firmware's own does (helpers/fake-ftp.ts): logged in with the network password, folders listed with MLSD and,
 * on an older firmware, with LIST, files fetched and sent, removed and renamed, folders made and removed, and what
 * goes wrong said in words. */
import { afterEach, describe, expect, it } from 'vitest';
import { FtpClient, FtpError, ftpJoin, ftpListEntry, ftpMlsdEntry } from '../src/node';
import { fakeFtp, type FakeFtp } from './helpers/fake-ftp';

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed * 13 + (i >> 8)) & 0xff);
let fake: FakeFtp | null = null, client: FtpClient | null = null;
/** the made server's clock follows the computer's, and a line with a time is of that year */
const year = new Date().getFullYear();
afterEach(async () => { client?.close(); client = null; await fake?.close(); fake = null; });

const start = async (o: Parameters<typeof fakeFtp>[0] = {}): Promise<FakeFtp> => {
  fake = await fakeFtp(o);
  fake.dirs.add('/Usb0/games'); fake.dirs.add('/Usb0/Demos');
  fake.files.set('/Usb0/games/Game One.d64', bytes(174848, 1));
  fake.files.set('/Usb0/games/tool.prg', bytes(1200, 2));
  fake.files.set('/Usb0/readme.txt', bytes(40, 3));
  fake.times.set('/Usb0/games/tool.prg', new Date(year, 11, 13, 10, 15, 30).getTime());
  fake.times.set('/Usb0/readme.txt', new Date(2024, 2, 5, 8, 0, 0).getTime());
  return fake;
};
const at = (f: FakeFtp, more: object = {}) => ({ host: '127.0.0.1', port: f.port, shown: 'The C64 Ultimate at test', timeout: 2000, ...more });

describe('the lines of a listing', () => {
  it('are read from MLSD', () => {
    expect(ftpMlsdEntry('type=file;size=174848;modify=20261213101530; Game One.d64')).toEqual({ name: 'Game One.d64', dir: false, size: 174848, modified: new Date(2026, 11, 13, 10, 15, 30).getTime() });
    expect(ftpMlsdEntry('type=dir;size=0;modify=20260101120000; Usb0')).toMatchObject({ name: 'Usb0', dir: true });
    expect(ftpMlsdEntry('Type=DIR;Modify=20260101120000; a;b')).toMatchObject({ name: 'a;b', dir: true, size: 0 });
    expect([ftpMlsdEntry('type=cdir;size=0; .'), ftpMlsdEntry('type=pdir; ..'), ftpMlsdEntry('nothing')]).toEqual([null, null, null]);
  });

  it('are read from LIST, with a time or with a year', () => {
    expect(ftpListEntry('-rw-rw-rw-   1 user     ftp       174848 Dec 13 10:15 Game One.d64', 2026)).toEqual({ name: 'Game One.d64', dir: false, size: 174848, modified: new Date(2026, 11, 13, 10, 15).getTime() });
    expect(ftpListEntry('drw-rw-rw-   1 user     ftp            0 Mar 05  2024 Usb0')).toEqual({ name: 'Usb0', dir: true, size: 0, modified: new Date(2024, 2, 5).getTime() });
    expect(ftpListEntry('drwxr-xr-x  12 root root 4096 Jan  1 00:00 with  two spaces', 2025)).toMatchObject({ name: 'with  two spaces', dir: true, size: 4096 });
    expect([ftpListEntry('total 12'), ftpListEntry(''), ftpListEntry('drwxr-xr-x   2 a b 0 Jan 01 10:00 ..')]).toEqual([null, null, null]);
    expect(ftpJoin('/Usb0/games/', 'a.d64')).toBe('/Usb0/games/a.d64');
    expect(ftpJoin('/', 'Usb0')).toBe('/Usb0');
  });
});

describe.each([['with MLSD', false], ['on a firmware with LIST only', true]] as const)('a C64 Ultimate\'s files over FTP, %s', (_what, noMlsd) => {
  it('are listed, fetched, sent, renamed and removed', async () => {
    const f = await start({ noMlsd });
    client = await FtpClient.connect(at(f));
    expect(client.greeting).toMatch(/^Ultimate 64 Elite FTP: IP = 127\.0\.0\.1\. Hello 127\.0\.0\.1:\d+$/);
    expect(client.alive).toBe(true);
    expect((await client.list('/')).map(e => `${e.dir ? 'd' : '-'} ${e.name}`)).toEqual(['d Flash', 'd Temp', 'd Usb0']);
    // folders first, each kind by name; sizes and times as the device says them
    const usb = await client.list('/Usb0');
    expect(usb.map(e => `${e.dir ? 'd' : '-'} ${e.name} ${e.size}`)).toEqual(['d Demos 0', 'd games 0', '- readme.txt 40']);
    expect(usb[2].modified).toBe(new Date(2024, 2, 5, noMlsd ? 0 : 8, 0, 0).getTime());
    const games = await client.list('/Usb0/games');
    expect(games.map(e => [e.name, e.size])).toEqual([['Game One.d64', 174848], ['tool.prg', 1200]]);
    expect(games[1].modified).toBe(new Date(year, 11, 13, 10, 15, noMlsd ? 0 : 30).getTime());
    expect(f.log.some(l => l === (noMlsd ? 'LIST /Usb0/games' : 'MLSD /Usb0/games'))).toBe(true);

    // a file fetched (a name with a space in it), with how much has come
    const seen: number[] = [];
    expect(await client.read('/Usb0/games/Game One.d64', n => seen.push(n))).toEqual(bytes(174848, 1));
    expect(seen.at(-1)).toBe(174848);
    expect(await client.size('/Usb0/games/tool.prg')).toBe(1200);
    expect(await client.size('/Usb0/games/none.prg')).toBeNull();

    // a file sent, and one written over
    const big = bytes(300000, 7), sent: number[] = [];
    await client.write('/Usb0/games/new file.d81', big, n => sent.push(n));
    expect(f.files.get('/Usb0/games/new file.d81')).toEqual(big);
    expect(sent.at(-1)).toBe(300000);
    await client.write('/Usb0/games/tool.prg', bytes(5, 9));
    expect(f.files.get('/Usb0/games/tool.prg')).toEqual(bytes(5, 9));

    // folders made and removed, files renamed, moved and removed
    await client.mkdir('/Usb0/new');
    await client.rename('/Usb0/games/tool.prg', '/Usb0/new/renamed.prg');
    expect([...f.files.keys()].sort()).toEqual(['/Usb0/games/Game One.d64', '/Usb0/games/new file.d81', '/Usb0/new/renamed.prg', '/Usb0/readme.txt']);
    await client.remove('/Usb0/new/renamed.prg');
    await client.rmdir('/Usb0/new');
    expect(f.dirs.has('/Usb0/new')).toBe(false);
    await client.noop();
    expect(f.log.slice(0, 4)).toEqual(['USER mimir', 'PASS ***', 'FEAT', 'TYPE I']);
  });
});

describe('what goes wrong', () => {
  it('is said in words, and the connection goes on', async () => {
    const f = await start();
    client = await FtpClient.connect(at(f));
    await expect(client.read('/Usb0/none.prg')).rejects.toThrow('The C64 Ultimate at test did not send /Usb0/none.prg (it said: 550 Requested action not taken.)');
    await expect(client.list('/Nowhere')).rejects.toThrow(/did not list \/Nowhere \(it said: 451 Requested action aborted/);
    await expect(client.rmdir('/Usb0/games')).rejects.toThrow(/did not remove the folder \/Usb0\/games \(it said: 550/);
    await expect(client.mkdir('/Usb0/games')).rejects.toThrow(/did not make the folder \/Usb0\/games \(it said: 553/);
    await expect(client.rename('/Usb0/none', '/Usb0/x')).rejects.toThrow(/did not rename \/Usb0\/none to \/Usb0\/x \(it said: 450/);
    await expect(client.write('/Nowhere/a.prg', bytes(10, 1))).rejects.toThrow(/did not take \/Nowhere\/a\.prg \(it said: 452/);
    await expect(client.write('/Usb0/empty.prg', new Uint8Array(0))).rejects.toThrow(/has no bytes.*an empty one cannot be sent/);
    await expect(client.remove('/Usb0/games')).rejects.toBeInstanceOf(FtpError);
    // after all that the connection still works
    expect((await client.list('/Usb0/games')).length).toBe(2);
    expect(client.alive).toBe(true);
  });

  it('the network password: asked for, and a wrong one', async () => {
    const f = await start({ password: 'secret' });
    await expect(FtpClient.connect(at(f))).rejects.toThrow('The C64 Ultimate at test has a network password: set it in Settings → Toolchain → C64 Ultimate');
    await expect(FtpClient.connect(at(f, { password: 'wrong' }))).rejects.toMatchObject({ kind: 'password', message: 'The C64 Ultimate at test does not take the network password set in Mimir (Settings → Toolchain → C64 Ultimate)' });
    client = await FtpClient.connect(at(f, { password: 'secret' }));
    expect((await client.list('/')).length).toBe(3);
    expect(f.log.filter(l => l.startsWith('PASS'))).toEqual(['PASS ***', 'PASS ***', 'PASS ***']);
  });

  it('nothing answers, no room for another session, and a connection the device closed', async () => {
    const gone = await fakeFtp();
    const port = gone.port;
    await gone.close();
    await expect(FtpClient.connect({ host: '127.0.0.1', port, shown: 'The C64 Ultimate at test', timeout: 1500 })).rejects.toMatchObject({ kind: 'unreachable', message: expect.stringMatching(/^The C64 Ultimate at test does not answer: the connection was refused/) });

    const f = await start({ sessions: 1 });
    client = await FtpClient.connect(at(f));
    await expect(FtpClient.connect(at(f))).rejects.toMatchObject({ kind: 'busy', message: expect.stringMatching(/has no room for another FTP session/) });
    // the device closes a session that says nothing for five minutes
    f.drop();
    await new Promise(r => setTimeout(r, 60));
    expect(client.alive).toBe(false);
    await expect(client.list('/')).rejects.toMatchObject({ kind: 'unreachable' });
    // and a new one is made
    client = await FtpClient.connect(at(f));
    expect((await client.list('/')).length).toBe(3);
  });

  it('commands asked at once wait for each other', async () => {
    const f = await start();
    client = await FtpClient.connect(at(f));
    const [a, b, c] = await Promise.all([client.read('/Usb0/games/tool.prg'), client.list('/Usb0'), client.read('/Usb0/readme.txt')]);
    expect([a.length, b.length, c.length]).toEqual([1200, 3, 40]);
  });
});
