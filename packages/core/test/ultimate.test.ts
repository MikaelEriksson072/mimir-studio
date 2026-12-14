/* A C64 Ultimate on the network (spec 13.2i): the address as typed, the device's answers, the keys of a typed text,
 * and the calls themselves against a made device (helpers/fake-ultimate.ts, which answers as the API's documentation
 * says): what it is, a program, a cartridge and a tune sent, a disk in a drive, the machine's buttons, memory read
 * and written, a text typed, the network password, the errors in words, and the search on the network. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ULTIMATE_NO_READ, ultimateBase, ultimateDiskType, ultimateDriveName, ultimateDriveOff, ultimateDriveText, ultimateDumpName, ultimateFileKind, ultimateFoundOf,
  ultimateInfoOf, ultimateKeys, ultimateProduct, ultimateProgramStart, ultimateReadParts, ultimateTitle, makePrg, START_STUB,
} from '../src';
import { findUltimates, Ultimate, UltimateError } from '../src/node';
import { fakeUltimate, type FakeUltimate } from './helpers/fake-ultimate';

let fakes: FakeUltimate[] = [];
const fake = async (o: Parameters<typeof fakeUltimate>[0] = {}) => { const f = await fakeUltimate(o); fakes.push(f); return f; };
afterEach(async () => { await Promise.all(fakes.map((f) => f.close())); fakes = []; });

const failure = async (p: Promise<unknown>): Promise<UltimateError> => {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(UltimateError); return e as UltimateError; }
  throw new Error('the call went through');
};

describe('the address and the answers', () => {
  it('makes the address as typed into the base of the URLs', () => {
    expect(ultimateBase(' 192.168.2.64 ')).toEqual({ base: 'http://192.168.2.64', shown: '192.168.2.64' });
    expect(ultimateBase('http://192.168.2.64/')).toEqual({ base: 'http://192.168.2.64', shown: '192.168.2.64' });
    expect(ultimateBase('HTTP://c64u.local:8080/v1/info?x=1')).toEqual({ base: 'http://c64u.local:8080', shown: 'c64u.local:8080' });
    expect(ultimateBase('192.168.2.64:80')).toEqual({ base: 'http://192.168.2.64', shown: '192.168.2.64' });
    for (const bad of ['', '   ', 'https://192.168.2.64', 'ftp://x', 'user@192.168.2.64', 'a b', '192.168.2.64:0', '192.168.2.64:99999', 'http://']) {
      expect('error' in ultimateBase(bad), bad).toBe(true);
    }
    expect((ultimateBase('') as { error: string }).error).toContain('Settings');
    expect((ultimateBase('https://u64') as { error: string }).error).toContain('http only');
  });

  it('reads what the device says it is, its drives and its answer to the search', () => {
    const info = ultimateInfoOf({ product: 'Ultimate 64 Elite', firmware_version: '3.14d', fpga_version: '122', core_version: '1.49', hostname: 'u64', unique_id: 'C89085', errors: [] }, { version: '0.1' });
    expect(info).toEqual({ product: 'Ultimate 64 Elite', firmware: '3.14d', fpga: '122', core: '1.49', hostname: 'u64', id: 'C89085', api: '0.1', whole: true });
    expect(ultimateTitle(info!)).toBe('Ultimate 64 Elite "u64", firmware 3.14d');
    // a cartridge in a C64 has no core version
    expect(ultimateInfoOf({ product: 'Ultimate-II+', firmware_version: '3.11', fpga_version: '11F', hostname: '' }, null)).toMatchObject({ whole: false, core: null, id: null, api: '?' });
    expect(ultimateInfoOf({ hello: 1 }, null)).toBeNull();
    expect(ultimateInfoOf('<html>', null)).toBeNull();
    expect(ultimateFoundOf('{"product":"Ultimate 64","firmware_version":"3.12","hostname":"den","your_string":"abc","password_protected":true}', '10.0.0.5'))
      .toEqual({ address: '10.0.0.5', product: 'Ultimate 64', firmware: '3.12', hostname: 'den', id: null, password: true });
    expect(ultimateFoundOf('ident,host,*** x ***', '10.0.0.5')).toBeNull();
    // a Commodore 64 Ultimate's own answer to the search (firmware 1.1.0, 2026-12-12): the versions are in its product
    // name too, and its unique_id is its host name
    const real = '{ \n  "product" : "C64 Ultimate (V1.49) 1.1.0",\n  "firmware_version" : "1.1.0",\n  "fpga_version" : "122",\n  "core_version" : "1.49",\n  "hostname" : "voltron",\n  "menu_header" : "*** C64 Ultimate (V1.49) 1.1.0 ***",\n  "your_string" : "mimir",\n  "password_protected" : true,\n  "unique_id" : "voltron"\n}';
    const found = ultimateFoundOf(real, '192.168.1.173')!;
    expect(found).toEqual({ address: '192.168.1.173', product: 'C64 Ultimate', firmware: '1.1.0', hostname: 'voltron', id: 'voltron', password: true });
    expect(ultimateTitle(found)).toBe('C64 Ultimate "voltron", firmware 1.1.0');
    expect(ultimateInfoOf(JSON.parse(real), { version: '0.1' })).toMatchObject({ product: 'C64 Ultimate', firmware: '1.1.0', core: '1.49', whole: true, hostname: 'voltron' });
    expect(ultimateProduct('Ultimate 64 Elite', '3.14d')).toBe('Ultimate 64 Elite');
    expect(ultimateProduct('1.1.0', '1.1.0')).toBe('1.1.0');
    expect(ultimateDriveText({ id: 'a', enabled: true, bus: 8, type: '1541', rom: null, image: 'GAME.D64', path: '/Usb0' })).toBe('Drive A (device 8, 1541): GAME.D64');
    expect(ultimateDriveText({ id: 'b', enabled: false, bus: 9, type: '1581', rom: null, image: null, path: null })).toBe('Drive B (device 9, 1581, off): no disk');
    expect(ultimateDriveText({ id: 'softiec', enabled: true, bus: 11, type: 'DOS emulation', rom: null, image: null, path: null })).toBe('Software IEC (device 11, DOS emulation)');
    // a drive as the messages after a disk went in name it: with its number on the bus, off when it is switched off
    const drives = [{ id: 'a', enabled: true, bus: 10, type: '1541', rom: null, image: null, path: null }, { id: 'b', enabled: false, bus: 9, type: '1581', rom: null, image: null, path: null }];
    expect(ultimateDriveName('a', drives)).toEqual({ name: 'drive A (device 10)', off: false });
    expect(ultimateDriveName('B', drives)).toEqual({ name: 'drive B (device 9)', off: true });
    expect(ultimateDriveName('a', null)).toEqual({ name: 'drive A', off: false });
    expect(ultimateDriveName('a', [{ ...drives[0], bus: 0 }])).toEqual({ name: 'drive A', off: false });
    expect(ultimateDriveOff('b')).toBe('drive B is switched off on the device: the C64 does not see the disk in it');
  });

  it('knows a file by its name, and the keys of a text', () => {
    expect(['a.prg', 'A.P00', 'x.crt', 'd.D64', 'd.g64', 'd.d71', 'd.d81', 't.sid', 'm.mod', 't.tap', 'r.txt'].map(ultimateFileKind))
      .toEqual(['prg', 'prg', 'crt', 'disk', 'disk', 'disk', 'disk', 'sid', 'mod', null, null]);
    expect(ultimateDiskType('Disk.G64')).toBe('g64');
    expect(ultimateDiskType('disk.d82')).toBeNull();
    expect(ultimateKeys('load"*",8,1\nRun\r\n')).toEqual({ keys: [0x4c, 0x4f, 0x41, 0x44, 0x22, 0x2a, 0x22, 0x2c, 0x38, 0x2c, 0x31, 13, 0x52, 0x55, 0x4e, 13], not: null });
    expect(ultimateKeys('a{b')).toEqual({ keys: [0x41], not: '{' });
    expect(ultimateKeys('£↑←π').keys).toEqual([0x5c, 0x5e, 0x5f, 0xff]);
    expect(ultimateDumpName(0x801, 0xcfff)).toBe('ultimate-0801-cfff.prg');
  });

  it('starts a program as Build & Run starts it: RUN, sys, or a routine that sets $01 first', () => {
    const basic = makePrg(0x0801, new Uint8Array(100));
    expect(ultimateProgramStart(basic)).toEqual({ start: { prg: basic, run: true }, how: 'started with RUN', warn: null });
    expect(ultimateProgramStart(basic, { start: 0x080d, port: 0x37 })).toEqual({ start: { prg: basic, run: false, type: 'sys2061\n' }, how: 'started with sys 2061 ($080d)', warn: null });
    // $01 = $35: a routine at $02a7 (lda #$35, sta $01, jmp $c000), and sys goes to it
    const game = makePrg(0xc000, new Uint8Array(0x100));
    const withPort = ultimateProgramStart(game, { start: 0xc000, port: 0x35 });
    expect(withPort.start.type).toBe(`sys${START_STUB}\n`);
    expect(withPort.start.more).toEqual([{ address: START_STUB, bytes: Uint8Array.of(0xa9, 0x35, 0x85, 0x01, 0x4c, 0x00, 0xc0) }]);
    expect(withPort.how).toContain('$01 = $35');
    expect(withPort.warn).toBeNull();
    // the program is where the routine would go: the stack page instead
    const low = makePrg(0x0200, new Uint8Array(0x200));
    const inStack = ultimateProgramStart(low, { start: 0x0300, port: 0x34 });
    expect(inStack.start.more![0].address).toBe(0x0100);
    expect(inStack.warn).toContain("BASIC's work area");
    // over the screen: the typed sys is written into it
    expect(ultimateProgramStart(makePrg(0x0400, new Uint8Array(0x800)), { start: 0x0900 }).warn).toContain('covers the screen at READY');
    expect(ultimateProgramStart(makePrg(0x0002, new Uint8Array(0x1000))).warn).toContain('only an emulator can start it');
  });

  it('reads memory in parts that leave the registers a read changes alone', () => {
    expect(ultimateReadParts(0x0801, 0x0900)).toEqual([{ at: 0x0801, length: 0x100 }]);
    const all = ultimateReadParts(0, 0xffff);
    const read = new Set<number>();
    for (const p of all) { expect(p.length).toBeGreaterThan(0); expect(p.length).toBeLessThanOrEqual(0x1000); for (let a = p.at; a < p.at + p.length; a++) { expect(read.has(a)).toBe(false); read.add(a); } }
    expect(read.size).toBe(0x10000 - ULTIMATE_NO_READ.length);
    for (const a of ULTIMATE_NO_READ) expect(read.has(a)).toBe(false);
    expect(ultimateReadParts(0xdc0d, 0xdc0d)).toEqual([]);
    expect(ultimateReadParts(0xd01d, 0xd020)).toEqual([{ at: 0xd01d, length: 1 }, { at: 0xd020, length: 1 }]);
    expect(ultimateReadParts(0xfffe, 0xffff)).toEqual([{ at: 0xfffe, length: 2 }]);
  });
});

describe('the calls to the device', () => {
  it('asks what it is and what is in its drives', async () => {
    const f = await fake({ product: 'C64 Ultimate', firmware: '3.14e', hostname: 'c64u' });
    const u = new Ultimate({ host: `http://${f.address}/` });
    expect(u.shown).toBe(f.address);
    expect(await u.info()).toMatchObject({ product: 'C64 Ultimate', firmware: '3.14e', hostname: 'c64u', whole: true, api: '0.1' });
    const drives = await u.drives();
    expect(drives.map((d) => d.id)).toEqual(['a', 'b', 'softiec']);
    expect(drives[0]).toMatchObject({ enabled: true, bus: 8, type: '1541', image: null });
    expect(f.routes()).toEqual(['GET version', 'GET info', 'GET drives']);
  });

  it('sends a program, a cartridge and a tune, and puts a disk in a drive', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    const prg = makePrg(0x0801, Uint8Array.of(1, 2, 3, 4));
    await u.runPrg(prg);
    expect(f.ran).toMatchObject({ how: 'run_prg' });
    expect([...f.ran!.file]).toEqual([...prg]);
    expect([...f.mem.subarray(0x0801, 0x0805)]).toEqual([1, 2, 3, 4]);
    await u.loadPrg(makePrg(0xc000, Uint8Array.of(9)));
    expect(f.ran!.how).toBe('load_prg');
    expect(f.mem[0xc000]).toBe(9);
    const crt = new Uint8Array(0x50).fill(0x43);
    await u.runCrt(crt);
    expect(f.ran).toMatchObject({ how: 'run_crt' });
    expect(f.ran!.file.length).toBe(0x50);
    await u.playSid(Uint8Array.of(0x50, 0x53, 0x49, 0x44), 3);
    expect(f.ran).toMatchObject({ how: 'sidplay', song: 3 });
    await u.playSid(Uint8Array.of(0x50, 0x53, 0x49, 0x44));
    expect(f.ran!.song).toBeUndefined();
    expect(f.resets).toBe(5);

    // a disk: a big body, the kind and the mode in the query
    const d64 = new Uint8Array(174848).map((_, i) => i & 0xff);
    await u.mount('a', d64, 'd64');
    expect(f.drives.a.image!.length).toBe(174848);
    expect(f.drives.a.image![1000]).toBe(1000 & 0xff);
    expect(f.calls.at(-1)).toMatchObject({ verb: 'POST', route: 'drives/a:mount', query: { type: 'd64', mode: 'readwrite' } });
    expect((await u.drives())[0].image).toMatch(/\.d64$/);
    await u.mount('b', d64, 'g64', 'readonly');
    expect(f.drives.b.mode).toBe('readonly');
    await u.eject('a');
    expect(f.drives.a.image).toBeNull();
    await u.drive('b', 'on');
    expect(f.drives.b.enabled).toBe(true);
    await u.drive('b', 'off');
    await u.driveMode('a', '1571');
    expect(f.drives.a.type).toBe('1571');
    await u.drive('a', 'reset');
    expect((await failure(u.mount('c', d64, 'd64'))).message).toContain("Drive 'c' not found");
  });

  it('puts a disk image that is a file on the device in a drive: the file itself, by its path', async () => {
    const f = await fake(), u = new Ultimate({ host: f.address });
    const d81 = new Uint8Array(819200).fill(7);
    f.fileAt = path => (path.toLowerCase() === '/usb0/games/big.d81' ? d81 : null);
    await u.mountPath('a', '/Usb0/games/big.d81');
    expect(f.calls.at(-1)).toMatchObject({ verb: 'PUT', route: 'drives/a:mount', query: { image: '/Usb0/games/big.d81', mode: 'readwrite' } });
    expect(f.drives.a).toMatchObject({ name: '/Usb0/games/big.d81', mode: 'readwrite' });
    expect(f.drives.a.image).toBe(d81);
    await u.mountPath('b', '/Usb0/games/big.d81', 'd81', 'readonly');
    expect(f.calls.at(-1)!.query).toMatchObject({ type: 'd81', mode: 'readonly' });
    expect((await failure(u.mountPath('a', '/Usb0/none.d64'))).message).toContain('not found');
  });

  it('presses the machine\'s buttons', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    await u.machine('pause'); expect(f.paused).toBe(true);
    await u.machine('resume'); expect(f.paused).toBe(false);
    await u.machine('reset'); await u.machine('reboot'); expect(f.resets).toBe(2);
    await u.machine('menu_button'); expect(f.menu).toBe(true);
    await u.machine('poweroff'); expect(f.off).toBe(true);
    expect(f.routes()).toEqual(['PUT machine:pause', 'PUT machine:resume', 'PUT machine:reset', 'PUT machine:reboot', 'PUT machine:menu_button', 'PUT machine:poweroff']);
    // a cartridge in a C64 cannot be powered off: the device's own words come through
    const cart = await fake({ whole: false });
    const e = await failure(new Ultimate({ host: cart.address }).machine('poweroff'));
    expect(e.kind).toBe('refused');
    expect(e.message).toContain('Not available on this product');
  });

  it('reads and writes the C64\'s memory', async () => {
    const f = await fake();
    for (let a = 0; a < 0x10000; a++) f.mem[a] = (a * 7 + (a >> 8)) & 0xff;
    const u = new Ultimate({ host: f.address });
    expect([...await u.readMem(0x0400, 4)]).toEqual([...f.mem.subarray(0x0400, 0x0404)]);
    // not past $FFFF
    expect((await u.readMem(0xfffe, 10)).length).toBe(2);

    // a range, the CPU held meanwhile, the registers a read changes left as 0
    const before = f.calls.length;
    const io = await u.readRange(0xdc00, 0xdc0f);
    expect(io[0x0d]).toBe(0);
    expect([...io.subarray(0, 0x0d)]).toEqual([...f.mem.subarray(0xdc00, 0xdc0d)]);
    expect([...io.subarray(0x0e)]).toEqual([...f.mem.subarray(0xdc0e, 0xdc10)]);
    expect(f.routes().slice(before)).toEqual(['PUT machine:pause', 'GET machine:readmem', 'GET machine:readmem', 'PUT machine:resume']);
    expect(f.paused).toBe(false);
    const all = await u.readRange(0, 0xffff);
    expect(all.length).toBe(0x10000);
    for (const a of [0, 0x0801, 0xcfff, 0xd020, 0xe000, 0xffff]) expect(all[a]).toBe(f.mem[a]);
    for (const a of ULTIMATE_NO_READ) expect(all[a]).toBe(0);
    const n = f.calls.length;
    await u.readRange(0xc000, 0xc0ff, false);
    expect(f.routes().slice(n)).toEqual(['GET machine:readmem']);

    // a few bytes go in the URL, more as a file
    await u.writeMem(0xd020, Uint8Array.of(5, 4));
    expect(f.calls.at(-1)).toMatchObject({ verb: 'PUT', route: 'machine:writemem', query: { address: 'D020', data: '0504' } });
    expect([...f.mem.subarray(0xd020, 0xd022)]).toEqual([5, 4]);
    const big = new Uint8Array(1000).map((_, i) => 255 - (i & 0xff));
    await u.writeMem(0x4000, big);
    expect(f.calls.at(-1)).toMatchObject({ verb: 'POST', route: 'machine:writemem', query: { address: '4000' } });
    expect([...f.mem.subarray(0x4000, 0x4000 + 1000)]).toEqual([...big]);
    const calls = f.calls.length;
    expect((await failure(u.writeMem(0xfff0, new Uint8Array(0x20)))).message).toContain('past $FFFF');
    await u.writeMem(0x1000, new Uint8Array(0));
    expect(f.calls.length).toBe(calls);
  });

  it('holds the CPU no longer than the read: a part that fails lets it go', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    const real = f.mem;
    // the device answers a read with fewer bytes than asked for
    Object.defineProperty(f, 'mem', { get: () => real.subarray(0, 0x8000), configurable: true });
    const e = await failure(u.readRange(0x7000, 0x8fff));
    expect(e.kind).toBe('answer');
    expect(f.paused).toBe(false);
    expect(f.routes().at(-1)).toBe('PUT machine:resume');
  });

  it('does Build & Run in order: the disk, the program or the cartridge, the other files, the typed start', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    const prg = makePrg(0x0801, Uint8Array.of(1, 2, 3));
    // a program that starts with RUN and nothing else: the device's own run
    expect(await u.start({ prg, run: true })).toEqual(['the C64 is reset, the program put in memory at $0801 and started with RUN']);
    expect(f.routes()).toEqual(['POST runners:run_prg']);

    // started with SYS, with a disk and a second file: the disk first, the program loaded, the file written, SYS typed
    f.calls.length = 0; f.typed.length = 0;
    const d64 = new Uint8Array(174848);
    const did = await u.start({ disk: { bytes: d64, type: 'd64', name: 'game.d64' }, prg, more: [{ address: 0xc000, bytes: Uint8Array.of(7, 8) }, { address: 0x2000, bytes: new Uint8Array(0) }], type: 'sys2061\n' });
    expect(did).toEqual([
      "game.d64 is in drive A (device 8): a copy on the device, so this computer's file is not written to",
      'the C64 is reset and the program put in memory at $0801',
      '2 bytes written at $c000',
      'SYS2061 typed at READY',
    ]);
    expect(f.routes().filter((r) => !r.includes('readmem'))).toEqual(['POST drives/a:mount', 'GET drives', 'POST runners:load_prg', 'PUT machine:writemem', 'PUT machine:writemem', 'PUT machine:writemem']);
    expect(u.lastDrives?.find((d) => d.id === 'a')).toMatchObject({ bus: 8, enabled: true });
    expect(f.drives.a.image!.length).toBe(174848);
    expect([...f.mem.subarray(0xc000, 0xc002)]).toEqual([7, 8]);
    expect(String.fromCharCode(...f.typed)).toBe('SYS2061\r');

    // RUN with a second file: loaded, written, RUN typed (the device's run would start before the file is there)
    f.calls.length = 0; f.typed.length = 0;
    expect((await u.start({ prg, run: true, more: [{ address: 0x4000, bytes: Uint8Array.of(1) }] })).at(-1)).toBe('RUN typed at READY');
    expect(f.ran!.how).toBe('load_prg');
    expect(String.fromCharCode(...f.typed)).toBe('RUN\r');

    // a cartridge; a disk that is started by loading from it
    expect(await u.start({ crt: new Uint8Array(0x60) })).toEqual(['the C64 is reset with the cartridge in its port']);
    expect(f.ran!.how).toBe('run_crt');
    f.calls.length = 0; f.typed.length = 0;
    expect(await u.start({ disk: { bytes: d64, type: 'd64', drive: 'b' }, type: 'load"*",8,1\n' })).toEqual([
      // (drive B of the made device is switched off: said)
      "the disk is in drive B (device 9): a copy on the device, so this computer's file is not written to; but drive B is switched off on the device: the C64 does not see the disk in it",
      'the C64 is reset', 'LOAD"*",8,1 typed at READY',
    ]);
    expect(f.routes().slice(0, 3)).toEqual(['POST drives/b:mount', 'GET drives', 'PUT machine:reset']);
    expect(String.fromCharCode(...f.typed)).toBe('LOAD"*",8,1\r');
  });

  it('says so when the C64 never comes to READY for what is typed', async () => {
    const f = await fake();
    f.comesToReady = false;
    const u = new Ultimate({ host: f.address });
    expect(await u.atReady(250)).toBe(false);
    const started = Date.now();
    const e = await failure(u.start({ prg: makePrg(0xc000, Uint8Array.of(0x60)), type: 'sys49152\n' }));
    expect(e.message).toContain('did not come to READY');
    expect(e.message).toContain('sys49152 was not typed');
    expect(Date.now() - started).toBeGreaterThan(5000);
    expect(f.typed).toEqual([]);
    f.comesToReady = true;
    await u.machine('reset');
    expect(await u.atReady(250)).toBe(true);
  });

  it('types a text through the keyboard buffer, ten keys at a time', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    expect(await u.type('load"*",8,1\nrun\n')).toBe(16);
    expect(String.fromCharCode(...f.typed)).toBe('LOAD"*",8,1\rRUN\r');
    // two buffers full: 10 keys, then 6
    const counts = f.calls.filter((c) => c.route === 'machine:writemem' && c.query.address === '00C6').map((c) => c.query.data);
    expect(counts).toEqual(['0A', '06']);
    const before = f.calls.length;
    expect((await failure(u.type('poke{'))).message).toContain('not on the C64\'s keyboard');
    expect(f.calls.length).toBe(before);
    // a program that does not read the keyboard: the first ten stay in the buffer, the rest is not typed
    f.takesKeys = false;
    const e = await failure(u.type('0123456789abc', 200));
    expect(e.message).toContain('10 of 13');
  });

  it('reads and changes the device\'s settings', async () => {
    const f = await fake();
    const u = new Ultimate({ host: f.address });
    expect(await u.configCategories()).toEqual(['Drive A Settings', 'Audio Mixer']);
    expect(await u.config('Drive A Settings')).toEqual({ Drive: 'Enabled', 'Drive Type': '1541', 'Drive Bus ID': 8 });
    await u.setConfig('Drive A Settings', 'Drive Bus ID', 10);
    expect(f.config['Drive A Settings']['Drive Bus ID']).toBe(10);
    expect(f.calls.at(-1)).toMatchObject({ verb: 'PUT', route: 'configs/Drive A Settings/Drive Bus ID', query: { value: '10' } });
    expect((await failure(u.config('No Such'))).message).toContain("Category 'No Such' not found");
  });

  it('gives the network password, and says in words what went wrong', async () => {
    const f = await fake({ password: 'hemligt' });
    const none = await failure(new Ultimate({ host: f.address }).info());
    expect(none.kind).toBe('password');
    expect(none.message).toContain('has a network password');
    const wrong = await failure(new Ultimate({ host: f.address, password: 'fel' }).info());
    expect(wrong.kind).toBe('password');
    expect(wrong.message).toContain('does not take the network password');
    expect(f.calls.length).toBe(0);
    expect((await new Ultimate({ host: f.address, password: 'hemligt' }).info()).product).toBe('Ultimate 64 Elite');

    // no address, nothing there, too slow
    expect(() => new Ultimate({ host: '' })).toThrow(UltimateError);
    const closed = await fake();
    const gone = closed.address;
    await closed.close();
    const nothing = await failure(new Ultimate({ host: gone, timeout: 2000 }).info());
    expect(nothing.kind).toBe('unreachable');
    expect(nothing.message).toContain(`No C64 Ultimate answers at ${gone}`);
    const slow = await fake({ delay: 1500 });
    const late = await failure(new Ultimate({ host: slow.address, timeout: 500 }).info());
    expect(late.kind).toBe('timeout');
    expect(late.message).toContain('0.5 s');
  });

  it('refuses what is not a C64 Ultimate', async () => {
    const { createServer } = await import('node:http');
    const other = createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>router</html>'); });
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
    try {
      const port = (other.address() as { port: number }).port;
      const e = await failure(new Ultimate({ host: `127.0.0.1:${port}` }).info());
      expect(e.kind).toBe('answer');
      expect(e.message).toContain('not a C64 Ultimate');
    } finally { other.close(); }
  });

  it('sends one call at a time to a device', async () => {
    const f = await fake({ delay: 60 });
    const u = new Ultimate({ host: f.address });
    const order: string[] = [];
    await Promise.all([
      u.machine('pause').then(() => order.push('pause')),
      u.readMem(0, 16).then(() => order.push('read')),
      u.machine('resume').then(() => order.push('resume')),
    ]);
    expect(order).toEqual(['pause', 'read', 'resume']);
    expect(f.routes()).toEqual(['PUT machine:pause', 'GET machine:readmem', 'PUT machine:resume']);
  });

  it('finds the devices that answer the search', async () => {
    const one = await fake({ ident: true, hostname: 'den', password: 'x' });
    const found = await findUltimates(400, ['127.0.0.1'], one.udpPort);
    expect(found).toEqual([{ address: '127.0.0.1', product: 'Ultimate 64 Elite', firmware: '3.14d', hostname: 'den', id: 'C89085', password: true }]);
    // nothing answers: an empty list, after the wait
    const none = await fake();
    expect(await findUltimates(200, ['127.0.0.1'], none.port)).toEqual([]);
  });
});
