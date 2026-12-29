/* A picture of characters or sprites as one file (spec 10.6, Mimirs bildfiler: gfx-pic.ts): written and read back, what is no such file and why,
 * in the library and its Import, and in a source as Insert block writes it, shown by the whole C64 from the block's labels. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { ASM_BLOCK_INFO, asmBlockMarks, asmBlockText } from '../src/asm-blocks';
import { asmGfxRefusal, asmGfxRooms, asmVicSetup } from '../src/asm-gfx-place';
import { checkAsm } from '../src/asm-project';
import { CHAR_MODE_LIST, type CharPicture } from '../src/c64/picture-chars';
import { convertSprites, matSprite, type SpriteMat, type SpriteOptions } from '../src/c64/picture-sprites';
import { VIC_SCREEN } from '../src/c64/vicscreen';
import { GFX_PIC_EXT, gfxPicByRow, gfxPicBytes, gfxPicColors, gfxPicData, gfxPicKind, gfxPicMc, gfxPicNames, gfxPicOwn, gfxPicRuns, isGfxPic, readGfxPic, writeGfxPic, type GfxPic, type GfxPicParts } from '../src/gfx-pic';
import { isLibraryFileName, libraryExt, libraryHash, libraryItemHash, libraryItems, readLibraryFile, type LibraryEntry } from '../src/library';
import { libraryImport, libraryImportKinds } from '../src/library-import';
import { findC64Roms } from '../src/node';
import { asmScreenAt } from '../src/screen-doc';
import type { ScriptLang } from '../src/types';
import { charPic, showProgram, SHOWN, shownScreen } from './helpers/gfx-pic-show';
import { colourfulPicture } from './helpers/picture';

const mat = (o: Partial<SpriteOptions>): SpriteMat => convertSprites(colourfulPicture(), { hires: 0, fit: 'stretch', ...o }).mat;
const chars = (p: CharPicture): GfxPic => ({ kind: 'chars', pic: p }), sprites = (m: SpriteMat): GfxPic => ({ kind: 'sprites', mat: m });
const MATS = [{ cols: 8, rows: 3 }, { cols: 4, rows: 9, hires: 1 }, { cols: 2, rows: 2, hires: 2, multi: 0 }, { cols: 7, rows: 5, wide: true, tall: true }, { whole: true, tall: true }, { whole: true, tall: false, hires: 1, multi: 0 }].map(mat);
const PICS: GfxPic[] = [...CHAR_MODE_LIST.map(m => chars(charPic(m, m === 'multi' ? 23 : 40, m === 'ecm' ? 7 : 25))), ...MATS.map(sprites)];
const read = (b: Uint8Array): GfxPic => { const r = readGfxPic(b); if ('problem' in r) throw new Error(r.problem); return r; };
const why = (b: Uint8Array) => { const r = readGfxPic(b); return 'problem' in r ? r.problem : 'read'; };
/** where a part's bytes are in a file */
const partAt = (b: Uint8Array, id: string) => { for (let at = 10; at < b.length;) { const n = b[at + 4] | (b[at + 5] << 8); if (String.fromCharCode(...b.subarray(at, at + 4)) === id) return { at: at + 8, n }; at += 8 + n; } throw new Error(id); };

describe('the file', () => {
  it('has all of the picture, whatever its shape and mode; the same picture is the same bytes', () => {
    for (const p of PICS) {
      const b = writeGfxPic(p);
      expect(read(b)).toEqual(p);
      expect(writeGfxPic(read(b))).toEqual(b);
      expect([isGfxPic(b), gfxPicKind(b), String.fromCharCode(...b.subarray(0, 8)), b[8]]).toEqual([true, p.kind, 'MIMIRPIC', 1]);
      expect(b.length).toBeLessThan(gfxPicData(p).length + 2100);
    }
  });
  it('a part that is not known is passed over', () => {
    for (const p of PICS.slice(2, 4)) {
      const b = writeGfxPic(p), more = [...'NOTE'].map(c => c.charCodeAt(0)), out = Uint8Array.from([...b.subarray(0, 10), ...more, 3, 0, 0, 0, 1, 2, 3, ...b.subarray(10), ...more, 0, 0, 0, 0]);
      expect(read(out)).toEqual(p);
    }
  });
  it('says what is wrong with one that is not whole', () => {
    const c = writeGfxPic(PICS[1]), s = writeGfxPic(PICS[4]), set = (b: Uint8Array, id: string, i: number, v: number) => { const o = b.slice(), p = partAt(b, id); o[p.at + i] = v; return o; };
    expect(why(new Uint8Array(64))).toBe('not a picture of characters or sprites as Mimir writes it');
    // (cut anywhere: never read, never thrown at)
    for (const b of [c, s]) for (let n = 0; n < b.length; n += n < 60 ? 1 : 97) expect(why(b.subarray(0, n)), `${n}`).not.toBe('read');
    expect(why(c.subarray(0, c.length - 1))).toBe('cut short');
    expect(why(Uint8Array.from([...c.subarray(0, 8), 2, ...c.subarray(9)]))).toBe('written by a later version of Mimir (format 2)');
    expect(why(Uint8Array.from([...c.subarray(0, 9), 0x42, ...c.subarray(10)]))).toBe('written by a later version of Mimir (another kind of picture)');
    for (const [i, v] of [[0, 0], [0, 41], [1, 26], [2, 3]]) expect(why(set(c, 'SIZE', i, v))).toBe('its size is not one a screen has');
    expect(why(set(c, 'SIZE', 0, 22))).toBe('its colours are not whole');
    expect(why(set(c, 'COLR', 5, 16))).toBe('its colours are not whole');
    expect(why(set(c, 'BACK', 3, 200))).toBe('its colours are not whole');
    const few = chars({ ...(PICS[1] as { pic: CharPicture }).pic, chars: new Uint8Array(8) });
    expect(why(writeGfxPic(few))).toBe('its screen has characters the charset has not');
    for (const [i, v] of [[0, 9], [0, 0], [1, 11], [2, 7], [3, 0]]) expect(why(set(s, 'SIZE', i, v)), `${i} ${v}`).toMatch(/^its (size is not one sprites have|sprites are not whole)$/);
    expect(why(set(s, 'SHAR', 0, 16))).toBe('its colours are not whole');
  });
});

describe('in the library', () => {
  const files = PICS.map((p, i) => ({ kind: p.kind, file: `pic ${i}.${GFX_PIC_EXT[p.kind]}`, bytes: writeGfxPic(p), mtime: i }));
  it('an item is the charset or the sprites, with the picture they are and its colours', () => {
    const lib = libraryItems([], files);
    expect(lib.items.length).toBe(PICS.length);
    lib.items.forEach((it, i) => {
      expect(isLibraryFileName(it.kind, it.file)).toBe(true);
      expect(it).toMatchObject({ kind: PICS[i].kind, name: `pic ${i}`, own: true, hash: libraryHash(files[i].bytes), mc: gfxPicMc(PICS[i]), colors: gfxPicColors(PICS[i]) });
      expect(it.pic).toEqual(PICS[i]);
      expect(it.data).toEqual(gfxPicData(PICS[i]));
      expect(it.load).toBeUndefined();
    });
  });
  it('one renamed by hand finds its entry by all of its bytes: two pictures with the same charset are two', () => {
    const p = (PICS[0] as { pic: CharPicture }).pic, a = writeGfxPic(chars(p)), b = writeGfxPic(chars({ ...p, color: p.color.map(v => v ^ 1) }));
    const entry = (file: string, bytes: Uint8Array): LibraryEntry => ({ kind: 'chars', file, name: file, added: 1, hash: libraryItemHash({ data: p.chars, pic: chars(p) }, bytes) });
    const r = libraryItems([entry('one.mchr', a), entry('two.mchr', b)], [{ kind: 'chars', file: 'x.mchr', bytes: b, mtime: 1 }, { kind: 'chars', file: 'y.mchr', bytes: a, mtime: 1 }]);
    expect(r.items.map(i => [i.file, i.name])).toEqual([['x.mchr', 'two.mchr'], ['y.mchr', 'one.mchr']]);
    expect(entry('', a).hash).not.toBe(entry('', b).hash);
  });
  it('is written with its own extension; a charset and sprites alone are as they were', () => {
    for (const f of files) expect(libraryExt(f.kind, undefined, f.bytes)).toBe(GFX_PIC_EXT[f.kind]);
    expect([libraryExt('chars', undefined, new Uint8Array(2050)), libraryExt('sprites', undefined, new Uint8Array(64)), libraryExt('chars')]).toEqual(['64c', 'spr', '64c']);
    expect(readLibraryFile('chars', 'a.64c', new Uint8Array(2050))).toEqual({ data: new Uint8Array(2048), load: 0 });
  });
  it('a file in the other folder, or one that is no picture, says why', () => {
    expect(readLibraryFile('chars', 'a.mchr', files[4].bytes)).toEqual({ problem: 'a picture of sprites, not of characters' });
    expect(readLibraryFile('sprites', 'a.mspr', files[0].bytes)).toEqual({ problem: 'a picture of characters, not of sprites' });
    expect(readLibraryFile('sprites', 'a.mspr', new Uint8Array(64))).toEqual({ problem: 'not a picture of characters or sprites as Mimir writes it' });
  });
  it('Import takes it as what it says it is, whatever it is called', () => {
    for (const [i, f] of files.entries()) for (const name of [f.file, 'x.bin', 'x']) {
      expect(libraryImportKinds(name, f.bytes, 'tables')).toEqual({ kinds: [f.kind] });
      const r = libraryImport(f.kind, name, f.bytes);
      expect(r).toMatchObject({ kind: f.kind, stem: name.replace(/\.\w+$/, ''), bytes: f.bytes, mc: gfxPicMc(PICS[i]), pic: PICS[i] });
    }
    expect(libraryImportKinds('a.mchr', new Uint8Array(40))).toEqual({ problem: 'not a picture of characters or sprites as Mimir writes it' });
    expect(libraryImportKinds('a.mchr', files[0].bytes.subarray(0, 300))).toEqual({ problem: 'cut short' });
    expect(libraryImportKinds('a.mchr', Uint8Array.from([...files[0].bytes.subarray(0, 9), 0x42, 0]))).toEqual({ problem: 'written by a later version of Mimir (another kind of picture)' });
  });
  it('the colours of a sprite alone: the shared ones, and the own colour most of those that draw have', () => {
    const m = MATS[0], own = [...gfxPicOwn(m, null)], c = gfxPicColors(sprites(m));
    expect([c.bg, c.mc1, c.mc2]).toEqual([m.bg, m.mc[0], m.mc[1]]);
    expect(own).toContain(c.fg);
    expect(gfxPicColors(sprites({ ...m, sprites: new Uint8Array(m.sprites.length) })).fg).toBe(1);
  });
});

describe('in a source', () => {
  const text = (p: GfxPic, lang: ScriptLang, parts: GfxPicParts, file = false, at: number | null = 0x2000) =>
    asmBlockText({ kind: p.kind === 'chars' ? 'charset' : 'sprite', lang, name: 'pic', bytes: gfxPicBytes(p, parts), pic: { of: p, parts }, at, file: file ? { path: 'pic.bin', offset: 0 } : null }).text;
  const built = (p: GfxPic, lang: ScriptLang, parts: GfxPicParts, file = false) => {
    const c = checkAsm({ 'main.asm': text(p, lang, parts, file), 'pic.bin': gfxPicBytes(p, parts) }, 'main.asm', lang);
    expect(c.ok, c.problems.map(x => `${x.line}: ${x.msg}`).join('; ')).toBe(true);
    return c;
  };
  it('its parts one after the other, the same bytes as lines, from a file, and in both assemblers', () => {
    for (const p of PICS.filter(x => gfxPicBytes(x, {}).length < 6000)) for (const parts of [{}, { alone: true }, { layer: 0 }, { layer: 0, alone: true }]) {
      const want = gfxPicBytes(p, parts);
      for (const lang of ['kickass', '64tass'] as const) for (const file of [false, true]) {
        const c = built(p, lang, parts, file);
        expect(Buffer.compare(c.asm.mem.subarray(0x2000, 0x2000 + want.length), want)).toBe(0);
        // (and the names the dialog looks for in the program before)
        expect([...c.names.keys()].filter(n => n.startsWith('pic')).sort()).toEqual(gfxPicNames(p, parts, 'pic').sort());
      }
    }
  });
  it('each part a block with a label of its own, as the Inspector shows them', () => {
    const marks = (p: GfxPic, parts: GfxPicParts = {}) => { const m = asmBlockMarks([{ path: 'a.asm', text: text(p, 'kickass', parts) }]); expect(m.warnings).toEqual([]); return m.marks.map(x => [x.kind, x.props.mc ?? x.props.colours?.row]); };
    expect(marks(PICS[0])).toEqual([['charset', false], ['screen', undefined], ['screen', undefined]]);
    expect(marks(PICS[1])).toEqual([['charset', true], ['data', undefined], ['data', 23]]);
    expect(marks(PICS[1], { alone: true })).toEqual([['charset', true]]);
    const two = sprites(MATS[1]);
    expect(marks(two)).toEqual([['sprite', false], ['sprite', true], ['data', 4], ...(gfxPicByRow(MATS[1]) ? [['data', 2]] : [])]);
    expect(marks(two, { layer: 1, alone: true })).toEqual([['sprite', true]]);
    const names = [...built(two, 'kickass', {}).names.entries()].filter(([n]) => n.startsWith('pic')).map(([n, v]) => [n, v]);
    expect(names).toEqual(expect.arrayContaining([['pic', 0x2000], ['pic_multi', 0x2000 + 36 * 64], ['pic_colors', 0x2000 + 72 * 64]]));
  });
  it('the screen editor opens a picture of 40 across from its blocks, with its characters, its colours, its backgrounds and its mode', () => {
    for (const mode of CHAR_MODE_LIST) for (const lang of ['kickass', '64tass'] as const) {
      const p = charPic(mode), c = built(chars(p), lang, {}), src = text(chars(p), lang, {}), { marks } = asmBlockMarks([{ path: 'main.asm', text: src }]), doc = asmScreenAt(c, marks, 'main.asm', src.split('\n').findIndex(l => l.startsWith('pic_screen')) + 2)!.doc;
      expect([doc.codes, doc.colors, doc.background, doc.mode], `${mode} ${lang}`).toEqual([p.screen, p.color, p.bgs[0], { hires: 'text', multi: 'mc', ecm: 'ecm' }[mode]]);
      expect(doc.font?.subarray(0, p.chars.length)).toEqual(p.chars);
      expect([...doc.bg].slice(0, { hires: 0, multi: 2, ecm: 3 }[mode])).toEqual([...p.bgs].slice(1, { hires: 1, multi: 3, ecm: 4 }[mode]));
    }
  });
  it('a layer alone is its sprites and their colours', () => {
    const m = MATS[1], each = m.cols * m.rows;
    expect(gfxPicRuns(m, null)).toEqual([{ mc: false, first: 0, count: each }, { mc: true, first: each, count: each }]);
    expect(gfxPicRuns(m, 1)).toEqual([{ mc: true, first: each, count: each }]);
    expect(gfxPicBytes(sprites(m), { layer: 1, alone: true })).toEqual(m.sprites.slice(each * 64));
    expect(gfxPicOwn(m, 1)[5]).toBe(m.sprites[matSprite(m, 1, 1, 1) * 64 + 63] & 15);
    expect(ASM_BLOCK_INFO.sprite.align).toBe(64);
    expect(text(sprites(m), '64tass', { layer: 1 }, false, null)).toContain('.align $40');
  });

  it('the VIC reads the charset or the sprites alone: the screen and the colours after them can lie where it sees none', () => {
    // 200 characters at $0800: the VIC sees them all, and what is after them goes over $1000
    expect(asmGfxRefusal('charset', 1600 + 2000, 0x0800)).toEqual({ why: 'charrom' });
    expect(asmGfxRefusal('charset', 1600 + 2000, 0x0800, 1600)).toBeNull();
    expect(asmGfxRefusal('charset', 1600 + 2000, 0x1000, 1600)).toEqual({ why: 'charrom' });
    expect(asmGfxRefusal('charset', 1600 + 2000, 0xf800, 1600)).toEqual({ why: 'end' });
    const first = (vic?: number) => asmGfxRooms('charset', 3600, [], vic)[0].to;
    expect([first(1600), first()]).toEqual([0x0800, 0x2000]);
    expect(asmVicSetup('sprite', 8 * 64 + 9, 0x2000, [], true, 8 * 64).pointers).toEqual({ first: 0x80, last: 0x87, count: 8 });
  });

  const roms = findC64Roms();
  describe.skipIf(!roms)('shown by the whole C64 from its labels', () => {
    for (const { name, pic } of SHOWN) for (const lang of ['kickass', '64tass'] as const) it(`${name}, ${lang}`, () => {
      const c = checkAsm({ 'main.asm': showProgram(pic, lang) }, 'main.asm', lang);
      expect(c.ok, c.problems.map(p => `${p.line}: ${p.msg}`).join('; ')).toBe(true);
      const x = new AsmC64(c, { roms: roms! }), want = shownScreen(pic);
      x.runFor(FRAME_CYCLES * 12, null);
      const p = x.picture();
      let differ = 0;
      for (let y = 0; y < 200; y++) for (let k = 0; k < 320; k++) if (p.pixels[(51 - VIC_SCREEN.firstLine + y) * p.width + 32 + k] !== want[y * 320 + k]) differ++;
      expect(differ).toBe(0);
    });
  });
});
