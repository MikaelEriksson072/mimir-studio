/* Files put in the library (spec 10.6, Import): what a file from anywhere can be, and what the library keeps of it. */
import { describe, expect, it } from 'vitest';
import { LIBRARY_IMPORT_EXT, LIBRARY_KINDS, LIBRARY_READS, libraryExt, libraryImport, libraryImportKinds, makePsid, picture, pictureData, readLibraryFile, writePicture, type LibraryImport, type LibraryKind } from '../src';

const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i) & 0xff);
const kinds = (file: string, b: Uint8Array, want?: LibraryKind) => { const r = libraryImportKinds(file, b, want); return 'problem' in r ? r.problem : r.kinds; };
const got = (kind: LibraryKind, file: string, b: Uint8Array): LibraryImport => { const r = libraryImport(kind, file, b); if ('problem' in r) throw new Error(r.problem); return r; };
const koala = () => writePicture('koala', picture({ mc: true, bitmap: bytes(8000, i => i * 7), screen: bytes(1000, i => i), color: bytes(1000, i => i), bg: 6 }));
const tune = (name: string) => makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, 0x1001, name);

describe('what a file is', () => {
  it('takes every extension a kind of the library is read from', () => {
    for (const k of LIBRARY_KINDS) for (const e of LIBRARY_READS[k]) expect(LIBRARY_IMPORT_EXT).toContain(e);
  });
  it('asks nothing of a file that says what it is', () => {
    expect(kinds('a.sid', tune('A'))).toEqual(['sid']);
    expect(kinds('a.KLA', koala())).toEqual(['bitmaps']);
    expect(kinds('a.spr', bytes(128, i => i))).toEqual(['sprites']);
    expect(kinds('a.64c', bytes(2050, i => i))).toEqual(['chars']);
    // (a .sid under another name: its bytes say it)
    expect(kinds('a.bin', tune('A'))).toEqual(['sid']);
  });
  it('guesses at plain bytes, every kind they can be after the likeliest', () => {
    expect(kinds('hero_sprites.bin', bytes(640, i => i))).toEqual(['sprites', 'chars', 'colours', 'tables']);
    expect((kinds('x.bin', bytes(2048, i => i * 3)) as string[])[0]).toBe('chars');
    expect((kinds('x.prg', bytes(642, i => i * 3)) as string[])[0]).toBe('sprites');
    expect((kinds('x.bin', bytes(16, i => i)) as string[])[0]).toBe('colours');
    expect((kinds('x.bin', bytes(256, i => 128 + 100 * Math.sin(i / 40.7)))as string[])[0]).toBe('tables');
    // a Koala picture saved as a .prg
    expect((kinds('x.prg', koala()) as string[])[0]).toBe('bitmaps');
  });
  it('takes the kind the user looks at, for plain bytes only', () => {
    expect(kinds('x.bin', bytes(2048, i => i), 'sprites')).toEqual(['sprites']);
    expect(kinds('a.sid', tune('A'), 'sprites')).toEqual(['sid']);
    expect((kinds('x.bin', bytes(2048, i => i * 3), 'sid') as string[]).length).toBe(4);
  });
  it('says why a file is none', () => {
    expect(kinds('a.sid', bytes(300, i => i))).toBe('not a PSID or RSID file');
    expect(kinds('a.vsf', bytes(300, i => i))).toBe('not a VICE snapshot');
    expect(kinds('a.kla', bytes(300, i => i))).toMatch(/too short/);
    expect(kinds('a.png', bytes(300, i => i))).toBe('not a kind of file the library keeps');
    expect(kinds('a.bin', new Uint8Array(0))).toBe('empty');
    expect(kinds('a.bin', new Uint8Array(200000))).toMatch(/more than a C64 holds/);
  });
});

describe('the file as the library keeps it', () => {
  it('reads back as the same bytes whatever the kind', () => {
    const plain = bytes(2050, i => i * 3);
    for (const [k, file, b] of [['sid', 'a.sid', tune('A')], ['bitmaps', 'a.koa', koala()], ['sprites', 'a.prg', plain], ['chars', 'a.bin', plain], ['chars', 'a.chr', plain.slice(2)], ['colours', 'a.raw', plain], ['tables', 'a.prg', plain]] as [LibraryKind, string, Uint8Array][]) {
      const r = got(k, file, b), back = readLibraryFile(k, `x.${libraryExt(k, r.format)}`, r.bytes);
      expect('problem' in back ? back.problem : back.data, `${k} ${file}`).toEqual(r.data);
    }
  });
  it('is named after the file, a tune by its title', () => {
    expect(got('sid', 'Commando.sid', tune('Commando theme'))).toMatchObject({ stem: 'Commando', entry: { name: 'Commando theme', from: { text: '', file: 'Commando.sid' } } });
    expect(got('sid', 'x.sid', tune('<?>')).entry.name).toBe('x');
  });
  it('keeps the address a file loads at', () => {
    const prg = Uint8Array.from([0x00, 0x30, ...bytes(100, i => i)]);
    const s = got('sprites', 's.prg', prg);
    expect([s.bytes.length, s.entry.from]).toEqual([128, { text: '', file: 's.prg', start: 0x3000, end: 0x3080 }]);
    expect([...got('chars', 'c.prg', prg).bytes.slice(0, 2)]).toEqual([0x00, 0x30]);
    // none in the file: $2000 in the .64c, and nothing said of it
    const c = got('chars', 'c.chr', bytes(2048, i => i));
    expect([[...c.bytes.slice(0, 2)], c.entry.from!.start]).toEqual([[0x00, 0x20], undefined]);
  });
  it('is a picture in its own format', () => {
    const r = got('bitmaps', 'a.koa', koala());
    expect([r.format, r.mc, r.data.length]).toEqual(['koala', true, pictureData(picture({ mc: true, bitmap: new Uint8Array(0), screen: new Uint8Array(0), bg: 0 })).length]);
  });
});
