/* The library in the app (spec 10.6): which blocks go in it, how an item is described, found and drawn. */
import { describe, expect, it } from 'vitest';
import { AsmC64, C64_RGB, checkAsm, CONV_DEFAULTS, convertPicture, convFile, convFrames, convRgba, libraryHash, makePsid, picture, pictureData, sidWithTexts, writeSnapshot, type LibraryItem } from '@mimir/core';
import { findC64Roms } from '@mimir/core/node';
import { AUTO_NEXT, AUTO_NEXT_DEFAULT, AUTO_OFF, AUTO_QUIET, autoNext, autoNextName, nextDue, playerPlace, playlistTunes, quietNow, QUIET_SECONDS, stepOf, tuneOfLibrary } from '../src/lib/player-tune';
import { deepSidName, itemCount, itemFrom, itemImage, itemWhat, LIB_COLORS, LIB_KIND, libraryKindOf, libraryMatches, libraryOrder, pictureFrames, sameInLibrary, sidInfo, snapInfo } from '../src/lib/library';

const roms = findC64Roms();

const tune = makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Tune');
const item = (o: Partial<LibraryItem>): LibraryItem => ({ kind: 'sid', file: 'tune.sid', name: 'Tune', added: 1, hash: libraryHash(tune), data: tune, ...o });

describe('the library in the app', () => {
  it('takes music, sprite, charset and bitmap blocks', () => {
    expect(libraryKindOf('music')).toBe('sid');
    expect(libraryKindOf('sprite')).toBe('sprites');
    expect(libraryKindOf('charset')).toBe('chars');
    expect(libraryKindOf('bitmap')).toBe('bitmaps');
    expect(libraryKindOf('screen')).toBeNull();
    expect(libraryKindOf('code')).toBeNull();
  });

  it('says what an item is and where it was taken from', () => {
    expect(itemWhat(item({}))).toBe('PSID');
    expect(itemWhat(item({ data: sidWithTexts(makePsid(new Uint8Array(3), 0x1000, 0x1000, 0, 'x', true), {}) }))).toBe('RSID');
    expect(itemWhat({ kind: 'sprites', data: new Uint8Array(192) })).toBe('3 sprites');
    expect(itemWhat({ kind: 'chars', data: new Uint8Array(8) })).toBe('1 character');
    expect(itemCount({ kind: 'chars', data: new Uint8Array(2048) })).toBe(256);
    expect(itemFrom(item({ from: { text: 'Cybernoid II', start: 0x1000, end: 0x2000 } }))).toBe('Cybernoid II · $1000-$1fff');
    expect(itemFrom(item({ own: true }))).toBe('put in the folder by hand');
    expect(itemFrom(item({}))).toBe('');
    expect(sidInfo({ kind: 'sid', data: new Uint8Array(10) })).toBeNull();
    expect(itemWhat({ kind: 'bitmaps', data: new Uint8Array(10001), mc: true, file: 'logo.kla' })).toBe('multicolour bitmap, Koala Painter');
    expect(itemWhat({ kind: 'bitmaps', data: new Uint8Array(10001), mc: false, file: 'logo.dd' })).toBe('hires bitmap, Doodle!');
  });

  it('finds items by every word, in their names, sources and authors', () => {
    const t = item({ data: sidWithTexts(tune, { author: 'Rob Hubbard' }), from: { text: 'Commando', disk: 'Commando.d64' } });
    expect(libraryMatches(t, '')).toBe(true);
    expect(libraryMatches(t, 'hubbard commando')).toBe(true);
    expect(libraryMatches(t, 'sids')).toBe(true);
    expect(libraryMatches(t, 'hubbard sprites')).toBe(false);
  });

  it('lists the newest first', () => {
    expect(libraryOrder([item({ file: 'a.sid', added: 1 }), item({ file: 'b.sid', added: 3 }), item({ file: 'c.sid', added: 3 })]).map(i => i.file)).toEqual(['b.sid', 'c.sid', 'a.sid']);
  });

  it('finds the same bytes in the library, a .sid whatever its texts', () => {
    const items = [item({ data: sidWithTexts(tune, { name: 'Another name', author: 'Me' }) }), item({ kind: 'chars', file: 'f.64c', data: new Uint8Array(8).fill(1), hash: libraryHash(new Uint8Array(8).fill(1)) })];
    expect(sameInLibrary(items, 'sid', tune)?.file).toBe('tune.sid');
    expect(sameInLibrary(items, 'chars', new Uint8Array(8).fill(1))?.file).toBe('f.64c');
    expect(sameInLibrary(items, 'chars', new Uint8Array(8).fill(2))).toBeNull();
    expect(sameInLibrary(items, 'sprites', new Uint8Array(8).fill(1))).toBeNull();
  });

  it('gives DeepSID a plain name', () => {
    expect(deepSidName('Comaland - music_1000 ($1000-$1fff)', tune)).toMatch(/^Comaland_-_music_1000_1000-_1fff-[0-9a-f]{6}\.sid$/);
    expect(deepSidName('åäö', tune)).toMatch(/^tune-[0-9a-f]{6}\.sid$/);
  });

  it('draws sprites and characters so many a row', () => {
    const sprites = { kind: 'sprites' as const, data: new Uint8Array(64 * 5).fill(0xff) };
    expect(itemImage(sprites, 4, false, LIB_COLORS)).toMatchObject({ width: 4 * 24, height: 2 * 21 });
    expect(itemImage(sprites, 8, false, LIB_COLORS)).toMatchObject({ width: 5 * 24, height: 21 });
    // a thumbnail: the first two only
    expect(itemImage(sprites, 8, false, LIB_COLORS, 2)).toMatchObject({ width: 2 * 24, height: 21 });
    const chars = { kind: 'chars' as const, data: new Uint8Array(2048) };
    expect(itemImage(chars, 32, false, LIB_COLORS)).toMatchObject({ width: 256, height: 64 });
    // a set pixel in the foreground colour (white), an unset one in the background's (black)
    const img = itemImage({ kind: 'chars', data: new Uint8Array([0x80, 0, 0, 0, 0, 0, 0, 0]) }, 16, false, LIB_COLORS);
    expect([...img.rgba.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
    expect([...img.rgba.subarray(4, 8)]).toEqual([0, 0, 0, 255]);
  });

  it('draws a FLI and an interlaced picture as Convert picture shows them, and says what they are', () => {
    const data = new Uint8ClampedArray(320 * 200 * 4);
    for (let i = 0; i < 320 * 200; i++) data.set([i % 320 * 0.8, (i / 320 | 0) * 1.2, 90, 255], i * 4);
    for (const [f, what] of [['fli', 'FLI picture, FLI Designer / FLI Graph'], ['gun', 'IFLI (interlaced FLI) picture, Gunpaint']] as const) {
      const p = convertPicture({ width: 320, height: 200, data }, { ...CONV_DEFAULTS, format: f }).picture, it = { kind: 'bitmaps' as const, data: convFile(p, f), conv: f, mc: true };
      expect(itemWhat(it)).toBe(what);
      const img = itemImage(it, 1, true, LIB_COLORS);
      expect([img.width, img.height]).toEqual([320, 200]);
      expect(Buffer.from(img.rgba).equals(Buffer.from(convRgba(p).data))).toBe(true);
      // the frames as a C64 shows them: one, or the two it shows in turn, each of the C64's colours alone
      const shown = pictureFrames(it), of = convFrames(p);
      expect(shown.length).toBe(f === 'gun' ? 2 : 1);
      shown.forEach((rgba, k) => expect(Buffer.from(rgba).equals(Buffer.from([...of[k]].flatMap(c => [...C64_RGB[c], 255]))), `${f} ${k}`).toBe(true));
      if (f === 'gun') expect(Buffer.from(shown[0]).equals(Buffer.from(shown[1]))).toBe(false);
    }
    // a file cut short has no frame to show
    expect(pictureFrames({ kind: 'bitmaps', data: new Uint8Array(100), conv: 'gun', mc: true })).toEqual([]);
  });

  it('draws a bitmap as its picture, each cell in its own colours', () => {
    // cell 0 all %01 (the screen's high nibble: white), cell 1 all %11 (colour RAM: red), the rest %00 (background: blue)
    const bitmap = new Uint8Array(8000);
    bitmap.fill(0x55, 0, 8); bitmap.fill(0xff, 8, 16);
    const color = new Uint8Array(1000); color[1] = 2;
    const data = pictureData(picture({ mc: true, bitmap, screen: new Uint8Array(1000).fill(0x10), color, bg: 6 }));
    const img = itemImage({ kind: 'bitmaps', data }, 1, true, LIB_COLORS);
    expect([img.width, img.height]).toEqual([320, 200]);
    const at = (x: number, y: number) => [...img.rgba.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)];
    expect([at(0, 0), at(8, 7), at(16, 0)]).toEqual([[255, 255, 255], [0x68, 0x37, 0x2b], [0x35, 0x28, 0x79]]);
    expect(pictureFrames({ kind: 'bitmaps', data, mc: true })).toEqual([img.rgba]);
    // hires: set bits the high nibble, clear bits the low one
    const hi = itemImage({ kind: 'bitmaps', data: pictureData(picture({ mc: false, bitmap: new Uint8Array(8000).fill(0x80), screen: new Uint8Array(1000).fill(0x16), bg: 0 })) }, 1, false, LIB_COLORS);
    expect([[...hi.rgba.subarray(0, 3)], [...hi.rgba.subarray(4, 7)]]).toEqual([[255, 255, 255], [0x35, 0x28, 0x79]]);
  });

  it.skipIf(!roms)('says what a snapshot of the debugger\'s is, and draws the screen it had', () => {
    // the border white, then a loop: the machine stands in it 0.2 s after the program started
    const c = checkAsm({ 'main.asm': '* = $c000\nstart:\n  lda #1\n  sta $d020\nloop:\n  inc $fb\n  jmp loop\n' }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    for (const to = m.m.cycles + 200_000; m.m.cycles < to;) if (!m.step()) break;
    const data = writeSnapshot(m.fileParts(), { name: 'In the loop', where: 'loop+3', seconds: 0.2, project: 'demo' });
    const snap = { kind: 'snapshots' as const, data };
    expect(LIB_KIND.snapshots).toMatchObject({ folder: 'Snapshots', one: 'snapshot', many: 'snapshots' });
    const info = snapInfo(snap)!;
    expect(info).toMatchObject({ mimir: true, vice: null, machine: 'C64SC', pc: m.cpu.pc, a: m.cpu.a, port: 0x37, note: { name: 'In the loop', where: 'loop+3', seconds: 0.2, project: 'demo' } });
    expect(info.pc).toBeGreaterThanOrEqual(0xc005);
    expect(snapInfo(snap)).toBe(info);
    expect(itemWhat(snap)).toBe(`snapshot, PC $${info.pc!.toString(16)}, 0.20 s`);
    expect(itemCount(snap)).toBe(1);
    // found by where the run stood
    const item: LibraryItem = { kind: 'snapshots', file: 'demo - In the loop.vsf', name: 'In the loop', added: 1, hash: libraryHash(data), data };
    expect(libraryMatches(item, 'loop+3')).toBe(true);
    expect(libraryMatches(item, 'elsewhere')).toBe(false);
    // its picture is the frame the debugger's VIC drew: the border white, the screen's background blue
    const img = itemImage(snap, 1, false, LIB_COLORS);
    expect([img.width, img.height]).toEqual([384, 272]);
    const at = (x: number, y: number) => [...img.rgba.subarray((y * 384 + x) * 4, (y * 384 + x) * 4 + 3)];
    expect([at(4, 4), at(200, 200)]).toEqual([[255, 255, 255], [0x35, 0x28, 0x79]]);
    // the same file without Mimir's own module, as VICE writes one: the screen drawn from the VIC's registers
    const plain = { kind: 'snapshots' as const, data: data.slice(0, Buffer.from(data).indexOf('MIMIR\0', 0, 'latin1')) };
    const vice = snapInfo(plain)!;
    expect(vice).toMatchObject({ mimir: false, pc: info.pc, note: {} });
    expect(itemWhat(plain)).toBe(`VICE snapshot, PC $${info.pc!.toString(16)}`);
    expect(vice.picture).not.toBeNull();
    // and bytes that are no snapshot say nothing
    expect(snapInfo({ kind: 'snapshots', data: new Uint8Array(100) })).toBeNull();
    expect(snapInfo({ kind: 'sid', data })).toBeNull();
    expect(itemWhat({ kind: 'snapshots', data: new Uint8Array(100) })).toBe('snapshot');
  });
});

describe('the library\'s tunes in Mimir\'s own SID player', () => {
  it('hands a .sid over with its texts, its songs and the song asked for', () => {
    const two = sidWithTexts(makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, 'Tune', false, 1, 3), { author: 'Me', released: '1987 Us' });
    const t = tuneOfLibrary(item({ data: two, name: 'My tune', file: 'my.sid' }));
    expect(t).toMatchObject({ name: 'My tune', from: 'the library (my.sid)', how: null, songs: 3, author: 'Me', released: '1987 Us', tune: { load: 0x1000, init: 0x1000, play: 0x1001, song: 1, title: 'My tune' } });
    expect(tuneOfLibrary(item({ data: two }), 2).tune.song).toBe(2);
    expect(tuneOfLibrary(item({ data: two }), 9).tune.song).toBe(2);
    expect(() => tuneOfLibrary(item({ data: new Uint8Array(40) }))).toThrow();
  });

  it('plays a playlist\'s tunes that are there, from the one asked for', () => {
    const items = [item({ file: 'a.sid', name: 'A' }), item({ file: 'b.sid', name: 'B' }), item({ file: 'bad.sid', name: 'Bad', data: new Uint8Array(40) }), item({ kind: 'chars', file: 'c.sid', name: 'C' })];
    const list = { name: 'Mine', tunes: [{ file: 'B.SID', hash: '1' }, { file: 'gone.sid', hash: '2' }, { file: 'bad.sid', hash: '3' }, { file: 'a.sid', hash: '4', song: 0 }, { file: 'c.sid', hash: '5' }] };
    expect(playlistTunes(list, items).tunes.map(t => t.name)).toEqual(['B', 'A']);
    expect(playlistTunes(list, items).at).toBe(0);
    // (the tune at 1 is gone: the first after it that can be played)
    expect(playlistTunes(list, items, 1).at).toBe(1);
    expect(playlistTunes(list, items, 4).at).toBe(1);
    expect(playlistTunes({ name: 'None', tunes: [{ file: 'gone.sid', hash: '2' }] }, items)).toEqual({ tunes: [], at: 0 });
  });

  it('goes to the next tune of the list and the one before, and stops at its ends', () => {
    const tunes = ['a', 'b', 'c'].map(n => tuneOfLibrary(item({ file: `${n}.sid`, name: n.toUpperCase() })));
    const list = { name: 'Mine', tunes, at: 1 };
    expect(stepOf(list, 1)).toEqual({ name: 'Mine', tunes, at: 2 });
    expect(stepOf(stepOf(list, 1), 1)).toBeNull();
    expect(stepOf(list, -1)?.at).toBe(0);
    expect(stepOf(stepOf(list, -1), -1)).toBeNull();
    expect(stepOf(null, 1)).toBeNull();
    expect(list.at).toBe(1);
  });

  it('goes on by itself when the tune has played its time or has been silent a while', () => {
    // after three minutes as it comes; what is no choice is that too
    expect(AUTO_NEXT_DEFAULT).toBe(180);
    expect([autoNext(undefined), autoNext(61), autoNext('60'), autoNext(60), autoNext(AUTO_OFF), autoNext(AUTO_QUIET)]).toEqual([180, 180, 180, 60, AUTO_OFF, AUTO_QUIET]);
    expect(AUTO_NEXT.map(autoNextName)).toEqual(['Next: by hand', 'Next: when silent', 'Next: after 1:00', 'Next: after 2:00', 'Next: after 3:00', 'Next: after 4:00', 'Next: after 5:00', 'Next: after 7:00', 'Next: after 10:00']);
    // by hand: never
    expect(nextDue(AUTO_OFF, 9999, 9999)).toBeNull();
    // the time, or silence before it
    expect(nextDue(180, 179.9, 0)).toBeNull();
    expect(nextDue(180, 180, 0)).toBe('time');
    expect(nextDue(180, 40, QUIET_SECONDS - 0.1)).toBeNull();
    expect(nextDue(180, 40, QUIET_SECONDS)).toBe('quiet');
    // when silent only: no time ends it
    expect(nextDue(AUTO_QUIET, 9999, 0)).toBeNull();
    expect(nextDue(AUTO_QUIET, 9999, QUIET_SECONDS)).toBe('quiet');
  });

  it('takes a tune to be silent when no voice sounds or the volume is 0, unless samples are played', () => {
    const regs = (volume: number) => { const r = new Uint8Array(25); r[0x18] = volume; return r; };
    expect(quietNow({ env: [0, 0, 0], regs: regs(0x1f), volumeHz: 0 })).toBe(true);
    expect(quietNow({ env: [0, 3, 0], regs: regs(0x1f), volumeHz: 0 })).toBe(false);
    // the volume at 0 (the filter's bits beside it do not count)
    expect(quietNow({ env: [255, 255, 255], regs: regs(0x10), volumeHz: 0 })).toBe(true);
    // samples: the volume register is the sound
    expect(quietNow({ env: [0, 0, 0], regs: regs(0x00), volumeHz: 7800 })).toBe(false);
  });

  it('keeps the whole player inside the app window, the place it was put kept for a larger window', () => {
    // where it comes by itself: the right edge, 96 down
    expect(playerPlace(null, null, 330, 32, 1480, 880)).toEqual({ x: 1480 - 330 - 24, y: 96 });
    // put inside: as it was put
    expect(playerPlace(700, 500, 330, 32, 1480, 880)).toEqual({ x: 700, y: 500 });
    // the app window made smaller: brought in at the right and the bottom, 4 from the edges
    expect(playerPlace(1100, 840, 330, 32, 1000, 600)).toEqual({ x: 1000 - 330 - 4, y: 600 - 32 - 4 });
    expect(playerPlace(1100, 300, 500, 450, 900, 560)).toEqual({ x: 900 - 500 - 4, y: 560 - 450 - 4 });
    // never out at the left or the top, and a player larger than the app window has its head inside
    expect(playerPlace(-200, -50, 330, 32, 1000, 600)).toEqual({ x: 4, y: 0 });
    expect(playerPlace(300, 200, 800, 700, 760, 520)).toEqual({ x: 4, y: 0 });
  });
});
