/* A palette given to a C64 Ultimate (spec 10.12): the file over FTP, and the device's setting over REST. Against servers made here. */
import { afterEach, describe, expect, it } from 'vitest';
import { convColors, readPalette, writePalette } from '../src';
import { FtpClient, Ultimate, ultimateSetPalette } from '../src/node';
import { fakeFtp, type FakeFtp } from './helpers/fake-ftp';
import { fakeUltimate, type FakeUltimate } from './helpers/fake-ultimate';

let disk: FakeFtp | null = null, rest: FakeUltimate | null = null, ftp: FtpClient | null = null;
afterEach(async () => { ftp?.close(); await Promise.all([disk?.close(), rest?.close()]); disk = rest = ftp = null; });
const rgb = convColors('colodore').map(c => [...c] as [number, number, number]), vpl = writePalette({ name: 'Mine', rgb }, 'vpl');
async function start(config: FakeUltimate['config'], folders: string[] = []) {
  [disk, rest] = await Promise.all([fakeFtp(), fakeUltimate()]);
  for (const f of folders) disk.dirs.add(f);
  Object.assign(rest.config, config);
  ftp = await FtpClient.connect({ host: '127.0.0.1', port: disk.port });
  return { disk, rest, set: (keep: boolean) => ultimateSetPalette(new Ultimate({ host: rest!.address }), ftp!, 'mine.vpl', vpl, keep) };
}

describe('a palette to the C64 Ultimate', () => {
  it('is written where the device looks, chosen, and kept when it is asked', async () => {
    const t = await start({ 'U64 Specific Settings': { 'System Mode': 'PAL', 'Palette Definition': '' } }, ['/Flash/data']);
    expect(await t.set(true)).toEqual({ folder: '/Flash/data', chosen: true, kept: true });
    const kept = readPalette('mine.vpl', t.disk.files.get('/Flash/data/mine.vpl')!);
    expect('problem' in kept ? kept : kept.rgb).toEqual(rgb);
    expect(t.rest.config['U64 Specific Settings']).toEqual({ 'System Mode': 'PAL', 'Palette Definition': 'mine.vpl' });
    expect(t.rest.flash!['U64 Specific Settings']['Palette Definition']).toBe('mine.vpl');
  });
  it('makes the folder when there is none, and leaves the saved settings when it is only for now', async () => {
    const t = await start({ 'C64U Specific Settings': { 'Palette Definition': 'old.vpl' } });
    expect(await t.set(false)).toEqual({ folder: '/Flash/data', chosen: true, kept: false });
    expect([t.disk.dirs.has('/Flash/data'), t.disk.files.has('/Flash/data/mine.vpl'), t.rest.flash]).toEqual([true, true, null]);
  });
  it('says so when the firmware has no such setting: the file is there, and is chosen on the device', async () => {
    const t = await start({});
    expect(await t.set(true)).toEqual({ folder: '/Flash/data', chosen: false, kept: false, problem: 'its settings have none for a palette (firmware 3.10 or later has it)' });
    expect(t.disk.files.has('/Flash/data/mine.vpl')).toBe(true);
  });
  it('writes nothing where there is no flash', async () => {
    const t = await start({ 'U64 Specific Settings': { 'Palette Definition': '' } });
    t.disk.dirs.delete('/Flash');
    await expect(t.set(true)).rejects.toThrow(/no folder Flash over FTP/);
    expect([t.disk.files.size, t.rest.config['U64 Specific Settings']['Palette Definition']]).toEqual([0, '']);
  });
});
