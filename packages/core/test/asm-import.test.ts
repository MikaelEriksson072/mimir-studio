/* Import into an Assembler project (spec 10.7): what a file is, what it can become, the text formats read back as Export
 * writes them (and as VICE and other assemblers do), the files on disk and tape images, pictures of the PC's made C64
 * graphics, the sources made to load what is imported, and a program disassembled. */
import { describe, expect, it } from 'vitest';
import {
  asmImportChoices, asmImportDefault, asmImportImageFiles, asmImportInfo, asmImportInMain, asmImportPlan, asmImportProgram, asmImportProgramFiles,
  parseImportBasic, parseImportBytes, parseImportC, parseImportHex, parseImportLabels, type AsmImportContext, type AsmImportFile, type AsmImportItem, type AsmImportPick,
} from '../src/asm-import';
import { asmExportBasic, asmExportC, asmExportHex, asmExportSymbols, asmExportViceLabels, type AsmExportSource } from '../src/asm-export';
import { asmBlockText } from '../src/asm-blocks';
import { checkAsm } from '../src/asm-project';
import { C64_RGB, rgbCharset, rgbPicture, rgbSprites, type Rgba } from '../src/c64/rgb-picture';
import { makePrg } from '../src/c64/prg';
import { makePsid } from '../src/c64/psid';
import { makeD64 } from '../src/c64/d64';
import { DiskEdit } from '../src/c64/diskedit';
import { makeTap } from '../src/c64/tap';
import { makeT64 } from '../src/c64/t64';
import { picture, readPicture, writePicture } from '../src/c64/pictures';
import type { ScriptLang, Vfs } from '../src/types';

const enc = (s: string) => new TextEncoder().encode(s);
const item = (name: string, bytes: Uint8Array, more: Partial<AsmImportItem> = {}): AsmImportItem => ({ name, bytes, ...more });
const ctx = (lang: ScriptLang = 'kickass', o: Partial<AsmImportContext> = {}): AsmImportContext => ({ lang, folder: null, main: 'main.asm', taken: new Set(['main.asm']), names: new Set(), ...o });
const plan = (it: AsmImportItem, pick: Partial<AsmImportPick> = {}, c = ctx()) => {
  const info = asmImportInfo(it);
  return asmImportPlan(it, info, { ...asmImportDefault(it, info), ...pick }, c);
};
/** the files as a folder the check reads, with `main` importing `src` */
const vfsOf = (files: AsmImportFile[]): Vfs => Object.fromEntries(files.map(f => [f.path, f.text ?? f.bytes!]));
/** the bytes the source `path` among `files` writes from `at` */
const assembled = (files: AsmImportFile[], path: string, lang: ScriptLang, at: number, n: number) => {
  const c = checkAsm(vfsOf(files), path, lang);
  expect(c.problems).toEqual([]);
  return [...c.asm.mem.subarray(at, at + n)];
};
const src = (name: string, parts: { start: number; bytes: number[] }[], names: [string, number][] = []): AsmExportSource =>
  ({ what: 'data', name, parts: parts.map(p => ({ start: p.start, bytes: Uint8Array.from(p.bytes) })), names: new Map(names), check: null });

/** a program: a BASIC line SYS 2061 and lda #$00 / sta $d020 / rts */
const PROG = makePrg(0x0801, Uint8Array.from([0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xa9, 0x00, 0x8d, 0x20, 0xd0, 0x60]));

describe('labels as text', () => {
  const names: [string, number][] = [['start', 0x0810], ['loop', 0x0815], ['zp', 0xfb], ['music_play', 0x1003]];
  it('read back as Export writes them: VICE labels, and symbols in either language', () => {
    const vs = asmExportViceLabels(new Map(names));
    expect(parseImportLabels(vs).sort()).toEqual([...names].sort());
    for (const lang of ['kickass', '64tass'] as const) expect(parseImportLabels(asmExportSymbols(new Map(names), lang)).sort()).toEqual([...names].sort());
  });
  it('as other assemblers and VICE write them; a namespace\'s dot becomes _, a name twice is read once', () => {
    expect(parseImportLabels([
      'al C:c000 .main.irq', 'al 1000 .player', '.const VOL = 15', 'screen equ $0400', 'border := 53280', 'flags = %101 ; bits',
      'player = $2000', 'table = start + 4', '.label x=$0810 // a comment',
    ].join('\n'))).toEqual([['main_irq', 0xc000], ['player', 0x1000], ['VOL', 15], ['screen', 0x400], ['border', 53280], ['flags', 5], ['x', 0x0810]]);
  });
  it('make constants in a source, those the program has already as comments', () => {
    const vs = item('game.vs', enc(asmExportViceLabels(new Map(names))));
    const info = asmImportInfo(vs);
    expect(info.kind).toBe('labels');
    expect(asmImportChoices(vs, info).map(c => c.as)).toEqual(['consts', 'copy']);
    const k = plan(vs, {}, ctx('kickass', { names: new Set(['start']) }));
    expect(k.files.map(f => f.path)).toEqual(['game.asm']);
    expect(k.files[0].text).toContain('.label zp         = $fb');
    expect(k.files[0].text).toContain('// .label start      = $0810    (the program has start already)');
    expect(k.note).toMatch(/1 of its names/);
    const t = plan(vs, {}, ctx('64tass'));
    expect(t.files[0].text).toContain('loop       = $0815');
    const c = checkAsm({ 'main.asm': '* = $c000\n.include "game.asm"\n lda #zp\n jmp loop\n', 'game.asm': t.files[0].text! }, 'main.asm', '64tass');
    expect(c.problems).toEqual([]);
    expect([...c.asm.mem.subarray(0xc000, 0xc005)]).toEqual([0xa9, 0xfb, 0x4c, 0x15, 0x08]);
  });
});

describe('bytes as text', () => {
  it('a C array, a hex dump and BASIC DATA lines read back as Export writes them', () => {
    const s = src('logo', [{ start: 0xc000, bytes: [1, 2, 3, 0xff, 0x80, 0x41] }]);
    expect(parseImportC(asmExportC(s))).toEqual({ start: 0xc000, bytes: Uint8Array.of(1, 2, 3, 0xff, 0x80, 0x41), arrays: 1 });
    expect(parseImportBasic(asmExportBasic(s))).toEqual({ start: 0xc000, bytes: Uint8Array.of(1, 2, 3, 0xff, 0x80, 0x41) });
    // a dump of two stretches, 20 bytes (one line full, one not) and 3, its text column with letters that are hex digits
    const a = Array.from({ length: 20 }, (_, i) => 0x41 + i), b = [0xab, 0xcd, 0xef];
    const h = asmExportHex(src('x', [{ start: 0x1000, bytes: a }, { start: 0x2000, bytes: b }]));
    expect(h).toContain('ABCDEFGHIJKLMNOP');
    expect(parseImportHex(h)).toEqual({ parts: [{ start: 0x1000, bytes: Uint8Array.from(a) }, { start: 0x2000, bytes: Uint8Array.from(b) }] });
  });
  it('a hex dump as VICE\'s monitor writes it, and lines of bytes after an address', () => {
    const vice = [
      '>C:0801  0b 08 0a 00  9e 32 30 36  31 00 00 00  a9 00 8d 20   .....2061.... ..',
      '>C:0811  d0 60 ab cd  ef 01 02 03  04 05 06 07  08 09 0a 0b   .`..............',
    ].join('\n');
    const r = parseImportHex(vice);
    expect('parts' in r && r.parts.map(p => [p.start, p.bytes.length])).toEqual([[0x0801, 32]]);
    expect('parts' in r && [...r.parts[0].bytes.subarray(0, 18)]).toEqual([...PROG.subarray(2)]);
    expect(parseImportHex('c000: a9 00\n8d 20 d0')).toEqual({ parts: [{ start: 0xc000, bytes: Uint8Array.of(0xa9, 0, 0x8d, 0x20, 0xd0) }] });
    expect(parseImportHex('hello there\nhow are you')).toHaveProperty('problem');
  });
  it('.byte lines of any assembler, with their * =', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      const t = asmBlockText({ kind: 'data', lang, name: 'tab', bytes: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9), at: 0x3000 }).text;
      expect(parseImportBytes(t)).toEqual({ parts: [{ start: 0x3000, bytes: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9) }] });
    }
    expect(parseImportBytes('*= $c000\ntable !byte $01, %10, 3 ; acme\n  !word $1234\n  dc.b 0x10\nmore: .db 255')).toEqual({ parts: [{ start: 0xc000, bytes: Uint8Array.of(1, 2, 3, 0x34, 0x12, 0x10, 255) }] });
    expect(parseImportBytes('.byte 1\n lda #2')).toEqual({ problem: 'line 2 is not a line of bytes: lda #2' });
    expect(parseImportBytes('.byte 256')).toEqual({ problem: 'line 1: 256 is not a byte' });
  });
  it('a text file is told by what it holds; its bytes become a file and a source that loads them where they go', () => {
    const hex = item('dump.txt', enc('c000  a9 01 8d 20 d0 60')), info = asmImportInfo(hex);
    expect(info.kind).toBe('hex');
    expect(info.what).toBe('a hex dump, 6 bytes for $c000-$c005');
    expect(asmImportDefault(hex, info)).toEqual({ as: 'bin', src: 'load', mc: undefined, at: 0xc000 });
    const o = plan(hex);
    expect(o.files.map(f => f.path)).toEqual(['data/dump.bin', 'dump.asm']);
    expect(o.files[1].text).toContain('.import binary "data/dump.bin", 0, 6');
    expect(assembled(o.files, 'dump.asm', 'kickass', 0xc000, 6)).toEqual([0xa9, 1, 0x8d, 0x20, 0xd0, 0x60]);
    expect(asmImportInfo(item('notes.txt', enc('Just some words.\n'))).kind).toBe('text');
    expect(asmImportInfo(item('logo.h', enc('const unsigned char logo[2] = { 1, 2 };'))).kind).toBe('c');
    expect(asmImportInfo(item('loader.bas', enc('10 for i=0 to 1:read b:poke 828+i,b:next\n20 data 96,96'))).what).toBe('BASIC DATA lines, 2 bytes for $033c-$033d');
    expect(asmImportInfo(item('tab.txt', enc('  .byte $01, $02'))).kind).toBe('bytes');
  });
});

describe('a program', () => {
  it('is a PRG: as it is, raw bytes, or disassembled', () => {
    const p = item('demo.prg', PROG), info = asmImportInfo(p);
    expect(info).toMatchObject({ kind: 'prg', what: 'a program, $0801-$0812 (18 bytes), BASIC' });
    expect(asmImportChoices(p, info).map(c => [c.as, c.srcs])).toEqual([['copy', ['none', 'load', 'bytes']], ['bin', ['none', 'load', 'bytes']], ['source', []]]);
    expect(plan(p).files).toEqual([{ path: 'data/demo.prg', bytes: PROG }]);
  });
  it('a source that loads it where it loads, in either language, writes its bytes there', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      const o = plan(item('demo.prg', PROG), { src: 'load' }, ctx(lang));
      expect(o.files.map(f => f.path)).toEqual(['data/demo.prg', 'demo.asm']);
      expect(o.files[1].text).toContain(lang === '64tass' ? '.binary "data/demo.prg", 2, 18' : '.import binary "data/demo.prg", 2, 18');
      expect(assembled(o.files, 'demo.asm', lang, 0x0801, 18)).toEqual([...PROG.subarray(2)]);
      const b = plan(item('demo.prg', PROG), { as: 'bin', src: 'bytes' }, ctx(lang));
      expect(b.files.map(f => f.path)).toEqual(['demo.asm']);
      expect(assembled(b.files, 'demo.asm', lang, 0x0801, 18)).toEqual([...PROG.subarray(2)]);
    }
  });
  it('into a folder chosen, with names the folder and the program have already', () => {
    const c = ctx('kickass', { folder: 'parts', taken: new Set(['main.asm', 'parts/demo.prg', 'parts/demo.asm']), names: new Set(['demo']) });
    const o = plan(item('demo.prg', PROG), { src: 'load', at: 0x0801 }, c);
    expect(o.files.map(f => f.path)).toEqual(['parts/demo-2.prg', 'parts/demo-2.asm']);
    expect(o.files[1].text).toContain('demo_2:');
    expect(o.files[1].text).toContain('.import binary "demo-2.prg", 2, 18');
  });
  it('disassembled: its source with the blocks marked, which assembles to the same bytes; in a folder of its own', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      const r = asmImportProgram('demo.prg', PROG, lang);
      expect(r.ok).toBe(true);
      expect(r.main).toBe('demo.asm');
      const o = asmImportProgramFiles(item('demo.prg', PROG), r, ctx(lang, { taken: new Set(['main.asm', 'demo/old.asm']) }));
      expect(o.open).toBe('demo-2/demo.asm');
      expect(o.note).toMatch(/assembles to the same bytes again/);
      const files = o.files;
      expect(files.some(f => f.path === 'demo-2/demo.asm')).toBe(true);
      expect(assembled(files, 'demo-2/demo.asm', lang, 0x0801, 18)).toEqual([...PROG.subarray(2)]);
    }
  });
  it('its registers and KERNAL routines by name (an include or the source\'s own lines) or as their addresses, as the project chooses', () => {
    // lda #$00 / sta $d020 / jsr $ffd2 / rts after the BASIC line
    const prog = makePrg(0x0801, Uint8Array.from([0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xa9, 0x00, 0x8d, 0x20, 0xd0, 0x20, 0xd2, 0xff, 0x60]));
    for (const lang of ['kickass', '64tass'] as const) {
      const kick = lang === 'kickass';
      const code = (r: ReturnType<typeof asmImportProgram>) => (r.files[r.main] as string).split('\n').map(l => l.replace(kick ? /\/\/.*$/ : /;.*$/, '')).join('\n');
      for (const hw of ['import', 'inline', 'none'] as const) {
        const r = asmImportProgram('demo.prg', prog, lang, null, hw);
        expect(r.ok, `${lang} ${hw}`).toBe(true);
        const text = code(r), include = 'include/c64-hardware.asm' in r.files;
        if (hw === 'none') {
          expect(text).toMatch(/sta \$d020/);
          expect(text).toMatch(/jsr \$ffd2/);
          expect(include).toBe(false);
        } else {
          expect(text, `${lang} ${hw}`).not.toMatch(/sta \$d020|jsr \$ffd2/);
          expect(text).toMatch(/jsr CHROUT/);
          expect(include).toBe(hw === 'import');
          if (hw === 'import') expect(text).toMatch(kick ? /#import "include\/c64-hardware\.asm"/ : /\.include "include\/c64-hardware\.asm"/);
          else expect(text).toMatch(kick ? /\.label CHROUT\s*=\s*\$ffd2/ : /CHROUT\s*=\s*\$ffd2/);
        }
        const o = asmImportProgramFiles(item('demo.prg', prog), r, ctx(lang));
        expect(assembled(o.files, 'demo/demo.asm', lang, 0x0801, 21), `${lang} ${hw}`).toEqual([...prog.subarray(2)]);
      }
      // (none given: names from the include, as before)
      expect('include/c64-hardware.asm' in asmImportProgram('demo.prg', prog, lang).files).toBe(true);
    }
  });
});

describe('disk and tape images', () => {
  const sid = makePsid(Uint8Array.of(0x60, 0x60, 0x60, 0x60), 0x1000, 0x1000, 0x1003, 'Tune');
  it('a D64\'s files, a program with its load address', () => {
    const d64 = makeD64({ name: 'demo disk', files: [{ name: 'demo', data: PROG }, { name: 'notes', type: 'SEQ', data: enc('HELLO') }] });
    const it = item('demo.d64', d64), info = asmImportInfo(it);
    expect(info).toMatchObject({ kind: 'disk', what: 'a D64 disk "DEMO DISK", 2 files' });
    expect(asmImportChoices(it, info).map(c => c.as)).toEqual(['files', 'copy']);
    const l = asmImportImageFiles(it);
    expect('files' in l && l.files.map(f => [f.name, f.type, f.bytes.length])).toEqual([['DEMO.prg', 'PRG', PROG.length], ['NOTES.seq', 'SEQ', 5]]);
    expect('files' in l && [...l.files[0].bytes]).toEqual([...PROG]);
    expect(plan(it, { as: 'copy' }).files.map(f => f.path)).toEqual(['demo.d64']);
  });
  it('a D81\'s', () => {
    const d = DiskEdit.format('d81', 'big disk');
    d.add('demo', PROG);
    const l = asmImportImageFiles(item('big.d81', d.bytes));
    expect(l).toMatchObject({ title: 'a D81 disk "BIG DISK"' });
    expect('files' in l && l.files.map(f => [f.name, [...f.bytes]])).toEqual([['DEMO.prg', [...PROG]]]);
  });
  it('a TAP\'s and a T64\'s', () => {
    const tap = makeTap({ files: [{ name: 'demo', data: PROG.subarray(2), load: 0x0801, basic: true }] });
    const t = asmImportImageFiles(item('demo.tap', tap));
    expect('files' in t && t.files.map(f => [f.name, f.type, [...f.bytes]])).toEqual([['DEMO.prg', 'PRG', [...PROG]]]);
    expect(asmImportInfo(item('demo.tap', tap)).kind).toBe('tape');
    const t64 = makeT64({ name: 'tapes', files: [{ name: 'demo', load: 0x0801, data: PROG.subarray(2) }] });
    const u = asmImportImageFiles(item('demo.t64', t64));
    expect('files' in u && u.files.map(f => [f.name, [...f.bytes]])).toEqual([['DEMO.prg', [...PROG]]]);
  });
  it('a .sid: as it is with a source that plays it from where it goes, or its music without the header', () => {
    const it = item('tune.sid', sid), info = asmImportInfo(it);
    expect(info).toMatchObject({ kind: 'sid', what: 'music: Tune, $1000-$1003' });
    for (const lang of ['kickass', '64tass'] as const) {
      const o = plan(it, {}, ctx(lang));
      expect(o.files.map(f => f.path)).toEqual(['music/tune.sid', 'tune.asm']);
      expect(assembled(o.files, 'tune.asm', lang, 0x1000, 4)).toEqual([0x60, 0x60, 0x60, 0x60]);
      const b = plan(it, { as: 'bin' }, ctx(lang));
      expect(b.files.map(f => f.path)).toEqual(['music/tune.bin', 'tune.asm']);
      expect(b.files[1].text).toContain(lang === '64tass' ? 'tune_play = $1003' : '.label tune_play = $1003');
      expect(assembled(b.files, 'tune.asm', lang, 0x1000, 4)).toEqual([0x60, 0x60, 0x60, 0x60]);
    }
  });
});

/** an image of C64 colours: `at(x, y)` the colour of each pixel */
const image = (width: number, height: number, at: (x: number, y: number) => number | null): Rgba => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const c = at(x, y), o = (y * width + x) * 4;
    if (c == null) continue;
    data.set([...C64_RGB[c], 255], o);
  }
  return { width, height, data };
};
/** the colour a picture draws at (x, y) of 320 × 200 */
const drawn = (p: ReturnType<typeof rgbPicture>, x: number, y: number) => {
  const cell = Math.floor(y / 8) * 40 + Math.floor(x / 8), b = p.bitmap[cell * 8 + (y & 7)];
  if (!p.mc) return (b >> (7 - (x & 7))) & 1 ? p.screen[cell] >> 4 : p.screen[cell] & 15;
  const v = (b >> (6 - 2 * ((x & 7) >> 1))) & 3;
  return [p.bg, p.screen[cell] >> 4, p.screen[cell] & 15, p.color[cell]][v];
};

describe('pictures of the PC\'s', () => {
  it('a hires picture: two colours an 8×8 cell, drawn as they are', () => {
    const at = (x: number, y: number) => ((x >> 3) + (y >> 3)) % 2 ? ((x + y) & 1 ? 1 : 6) : ((x * y) & 4 ? 2 : 13);
    const p = rgbPicture(image(320, 200, at), false);
    for (let y = 0; y < 200; y += 3) for (let x = 0; x < 320; x += 5) expect(drawn(p, x, y)).toBe(at(x, y));
  });
  it('a multicolour picture: the background and three colours a 4×8 cell, from 160 × 200 or 320 × 200', () => {
    const at = (x: number, y: number) => [0, 5, 7, ((x >> 2) + (y >> 3)) % 2 ? 2 : 14][(x + (y >> 1)) & 3];
    const half = rgbPicture(image(160, 200, at), true), whole = rgbPicture(image(320, 200, (x, y) => at(x >> 1, y)), true);
    expect(half.bg).toBe(0);
    for (const p of [half, whole]) for (let y = 0; y < 200; y += 3) for (let x = 0; x < 320; x += 6) expect(drawn(p, x, y)).toBe(at(x >> 1, y));
    // (a VICE screenshot: the border left out)
    const shot = rgbPicture(image(384, 272, (x, y) => (x < 32 || y < 35 || x >= 352 || y >= 235 ? 14 : at((x - 32) >> 1, y - 35))), true);
    expect([...shot.bitmap]).toEqual([...half.bitmap]);
  });
  it('a picture of another size fitted in, its proportions kept; transparent pixels the background', () => {
    const p = rgbPicture(image(100, 100, (x, y) => (x < 50 ? 1 : y < 50 ? null : 2)), true);
    expect(drawn(p, 0, 100)).toBe(p.bg);
    expect(drawn(p, 100, 100)).toBe(1);
    expect(drawn(p, 200, 150)).toBe(2);
  });
  it('sprites, hires and multicolour, a 64th byte with the colour', () => {
    const at = (x: number, y: number) => (x % 24 === y % 21 ? 7 : null);
    const s = rgbSprites(image(48, 21, at), false);
    expect(s.count).toBe(2);
    expect([...s.bytes.subarray(0, 3)]).toEqual([0x80, 0, 0]);
    expect([...s.bytes.subarray(60, 64)]).toEqual([0, 0, 0x08, 7]);
    // (each 8 pixels of the image four multicolour pixels: black, red, green, blue)
    const m = rgbSprites(image(24, 21, x => [0, 2, 5, 6][(x >> 1) & 3]), true);
    expect(m.bytes[0]).toBe(m.bytes[1]);
    expect(m.bytes[0]).toBe(m.bytes[60]);
    // the colours: background black, $d025 and $d026 the two used most, the sprite's own the rest
    expect(m.bytes[63] & 0x80).toBe(0x80);
    const v = m.bytes[0];
    expect([(v >> 6) & 3, (v >> 4) & 3, (v >> 2) & 3, v & 3].map(k => [m.bg, m.colors[1], m.bytes[63] & 15, m.colors[2]][k])).toEqual([0, 2, 5, 6]);
  });
  it('a charset: 8×8 chars in reading order', () => {
    const c = rgbCharset(image(16, 8, (x, y) => (x < 8 ? (x === y ? 1 : 0) : y === 0 ? 1 : 0)), false);
    expect(c.count).toBe(2);
    expect([...c.bytes]).toEqual([0x80, 0x40, 0x20, 0x10, 8, 4, 2, 1, 0xff, 0, 0, 0, 0, 0, 0, 0]);
  });
  it('import one as a Koala picture with a source that shows it, or as sprites', () => {
    // (blue the colour used most: the background)
    const rgba = image(160, 200, (x, y) => [6, 14, 6, 3][(x + y) & 3]);
    const it = item('logo.png', Uint8Array.of(1), { rgba }), info = asmImportInfo(it);
    expect(info).toMatchObject({ kind: 'image', what: 'a picture, 160×200' });
    expect(asmImportChoices(it, info).map(c => c.as)).toEqual(['koala', 'hires', 'sprites', 'charset', 'copy']);
    const o = plan(it);
    expect(o.files.map(f => f.path)).toEqual(['bitmaps/logo.kla', 'logo.asm']);
    const k = readPicture('koala', o.files[0].bytes!);
    expect('bitmap' in k && k.bg).toBe(6);
    const bytes = assembled(o.files, 'logo.asm', 'kickass', 0x2000, 8);
    expect(bytes).toEqual([...o.files[0].bytes!.subarray(2, 10)]);
    expect(o.files[1].text).toMatch(/\.const logo_bg = \$06/);
    const spr = item('ship.png', Uint8Array.of(1), { rgba: image(24, 42, (x, y) => (y < 21 ? 1 : x & 1 ? 2 : null)) });
    expect(asmImportDefault(spr, asmImportInfo(spr)).as).toBe('sprites');
    const s = plan(spr, {}, ctx('64tass'));
    expect(s.files.map(f => f.path)).toEqual(['sprites/ship.spr', 'ship.asm']);
    expect(s.files[0].bytes!.length).toBe(128);
    expect(s.files[1].text).toContain('.binary "sprites/ship.spr", 0, 128');
  });
});

describe('C64 pictures, sprites and charsets', () => {
  const pic = picture({ mc: true, bitmap: new Uint8Array(8000).fill(0x1b), screen: new Uint8Array(1000).fill(0x25), color: new Uint8Array(1000).fill(7), bg: 6 });
  it('a Koala picture as it is, with a source that loads its parts where they are in the file', () => {
    const it = item('pic.kla', writePicture('koala', pic)), info = asmImportInfo(it);
    expect(info.what).toBe('a Koala Painter picture, multicolour');
    expect(asmImportChoices(it, info).map(c => [c.as, c.srcs[0]])).toEqual([['copy', 'load']]);
    const o = plan(it, { at: 0x6000 });
    expect(o.files[1].text).toContain('.import binary "bitmaps/pic.kla", 8002, 1000');
    expect(assembled(o.files, 'pic.asm', 'kickass', 0x6000, 2)).toEqual([0x1b, 0x1b]);
  });
  it('an Advanced Art Studio picture converted to Koala; a Doodle! to Art Studio', () => {
    const ocp = item('pic.ocp', writePicture('ocp', pic));
    expect(asmImportChoices(ocp, asmImportInfo(ocp)).map(c => c.as)).toEqual(['koala', 'copy']);
    const o = plan(ocp);
    expect(o.files.map(f => f.path)).toEqual(['bitmaps/pic.kla', 'pic.asm']);
    expect([...o.files[0].bytes!]).toEqual([...writePicture('koala', pic)]);
    const dd = item('pic.dd', writePicture('doodle', { ...pic, mc: false }));
    expect(plan(dd).files.map(f => f.path)).toEqual(['bitmaps/pic.art', 'pic.asm']);
  });
  it('sprites and a charset as files a source loads, marked multicolour when said', () => {
    const spr = item('man.spr', new Uint8Array(128).fill(0x55));
    const o = plan(spr, { mc: true });
    expect(o.files.map(f => f.path)).toEqual(['sprites/man.spr', 'man.asm']);
    expect(o.files[1].text).toContain('// @block sprite multicolor');
    const chr = item('font.64c', makePrg(0x3800, new Uint8Array(16).fill(0x81)));
    const c = plan(chr, { at: 0x3800 });
    expect(c.files[1].text).toContain('.import binary "charsets/font.64c", 2, 16');
    expect(assembled(c.files, 'font.asm', 'kickass', 0x3800, 2)).toEqual([0x81, 0x81]);
  });
  it('a source file, a text, data: as they are', () => {
    expect(plan(item('lib.asm', enc('nop'))).files.map(f => f.path)).toEqual(['lib.asm']);
    expect(plan(item('readme.md', enc('# hi'))).files.map(f => f.path)).toEqual(['readme.md']);
    expect(plan(item('table.bin', Uint8Array.of(1, 2))).files.map(f => f.path)).toEqual(['data/table.bin']);
    expect(plan(item('lib.asm', enc('nop')), {}, ctx('kickass', { main: 'src/main.asm' })).files.map(f => f.path)).toEqual(['src/lib.asm']);
  });
});

describe('the sources made put in the program', () => {
  it('an #import at the end of the main file for each it does not import yet, from its folder', () => {
    const main = 'BasicUpstart2(start)\n#import "lib/macros.asm"\nstart:  rts\n';
    const r = asmImportInMain(main, 'main.asm', ['ship.asm', 'lib/macros.asm', 'data/table.asm', 'main.asm', 'data/table.bin'], 'kickass');
    expect(r.lines).toEqual(['#import "ship.asm"', '#import "data/table.asm"']);
    expect(r.out).toBe(`${main}\n#import "ship.asm"\n#import "data/table.asm"\n`);
    expect(r.out.slice(0, r.offset) + r.insert + r.out.slice(r.offset + r.insert.length)).toBe(r.out);
    // from a main file in a folder; a text without a last newline; nothing new: nothing
    expect(asmImportInMain('rts', 'src/main.asm', ['ship.asm'], 'kickass').out).toBe('rts\n\n#import "../ship.asm"\n');
    expect(asmImportInMain(r.out, 'main.asm', ['ship.asm'], 'kickass')).toMatchObject({ lines: [], insert: '' });
    expect(asmImportInMain('rts\r\n', 'main.asm', ['a.asm'], 'kickass').out).toBe('rts\r\n\r\n#import "a.asm"\r\n');
  });
  it('64tass: .include, before an .end', () => {
    const r = asmImportInMain('* = $c000\n rts\n.end\nnot assembled\n', 'main.asm', ['ship.asm'], '64tass');
    expect(r.out).toBe('* = $c000\n rts\n\n.include "ship.asm"\n.end\nnot assembled\n');
    expect(asmImportInMain('nop\n', 'main.asm', ['a.asm'], '64tass').out).toBe('nop\n\n.include "a.asm"\n');
  });
  it('the program then has what was imported', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      const o = plan(item('demo.prg', PROG), { src: 'load', at: 0xc000 }, ctx(lang));
      const m = asmImportInMain('* = $1000\n rts\n', 'main.asm', o.files.map(f => f.path), lang);
      const c = checkAsm({ ...vfsOf(o.files), 'main.asm': m.out }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      expect([...c.asm.mem.subarray(0xc000, 0xc000 + 18)]).toEqual([...PROG.subarray(2)]);
    }
  });
});
