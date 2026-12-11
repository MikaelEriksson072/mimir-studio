/* Pictures of the C64's screen for a script (spec 10.3, pictures): a picture made a bitmap as the camera makes it, its
 * files (a PNG read back with Node's zlib, a Koala read back as the same picture), saved as a file of the run, two
 * pictures compared, a part cut out, a paint program's file read and a bitmap drawn; the pictures of a sindri.c64()
 * machine and of the app's debugger (debug.live.picture()); and in Python. */
import { beforeAll, describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { analyze, C64_RGB, createProject, debugLiveData, pngIndexed, reasmC64, reasmDebugProgram, runJs, runPy, zlibDeflate, type ReasmDebugProgram, type ScriptDebugData, type ScriptEnv, type UserScript } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';

const roms = findC64Roms();
const program = fromSource('p.prg', ['.pc = $0810', 'start: ldx #3', 'loop: inc $0900', ' dex', ' bne loop', ' rts'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['loop', 0x0812]]) };
const js = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'js', source: lines.join('\n'), pads: [] });
const py = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'py', source: lines.join('\n'), pads: [] });

/** a script's own picture of the VIC's 384 × 272: the border light blue, the 40 × 25 characters drawn by `px(x, y)` */
const MAKE = (fn: string) => [
  `const make = () => { const W = 384, H = 272, px = new Uint8Array(W * H).fill(14), f = ${fn};`,
  '  for (let y = 0; y < 200; y++) for (let x = 0; x < 320; x++) px[(35 + y) * W + 32 + x] = f(x, y);',
  '  return { width: W, height: H, pixels: px }; };',
];
/** three colours a cell, each two pixels wide, blue (6) in every cell and two others: a multicolour bitmap shows it as
 *  it is, its background blue, a hires one cannot */
const MC = '(x, y) => { const c = (x >> 3) + (y >> 3) * 40; return [6, 2 + c % 4, 6, 9 + c % 3][((x >> 1) + y) % 4]; }';
/** two colours a cell, a pixel each: a hires bitmap shows it as it is, a multicolour one cannot */
const HIRES = '(x, y) => (x + y) & 1 ? 1 : ((x >> 3) + (y >> 3)) % 15 + 2';

/** a PNG's chunks, its IHDR read and its pixels unpacked (4 bits a pixel, rows unfiltered) */
function readPng(b: Uint8Array) {
  expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), chunks: Record<string, Uint8Array> = {};
  let at = 8, idat: number[] = [];
  while (at < b.length) {
    const n = dv.getUint32(at), type = String.fromCharCode(...b.subarray(at + 4, at + 8)), data = b.subarray(at + 8, at + 8 + n);
    if (type === 'IDAT') idat = idat.concat([...data]); else chunks[type] = data;
    at += 12 + n;
  }
  const h = new DataView(chunks.IHDR.buffer, chunks.IHDR.byteOffset), width = h.getUint32(0), height = h.getUint32(4);
  const raw = inflateSync(Uint8Array.from(idat)), row = 1 + ((width + 1) >> 1), pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    expect(raw[y * row]).toBe(0);
    for (let x = 0; x < width; x++) pixels[y * width + x] = (raw[y * row + 1 + (x >> 1)] >> (x & 1 ? 0 : 4)) & 15;
  }
  return { width, height, depth: chunks.IHDR[8], type: chunks.IHDR[9], palette: chunks.PLTE, end: 'IEND' in chunks, pixels };
}

describe('the PNG of a picture', () => {
  it('is a zlib stream Node inflates to the bytes again, short when they repeat', () => {
    const rnd = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251);
    for (const data of [new Uint8Array(0), Uint8Array.of(1, 2, 3), new Uint8Array(70000).fill(9), rnd, Uint8Array.from({ length: 40000 }, (_, i) => rnd[i % 300])])
      expect([...inflateSync(zlibDeflate(data))]).toEqual([...data]);
    expect(zlibDeflate(new Uint8Array(70000).fill(9)).length).toBeLessThan(1000);
  });

  it('is 4 bits a pixel in the C64\'s colours, read back pixel for pixel (an odd width too)', () => {
    const pixels = Uint8Array.from({ length: 7 * 5 }, (_, i) => (i * 3) & 15), p = readPng(pngIndexed(7, 5, pixels, C64_RGB));
    expect([p.width, p.height, p.depth, p.type, p.end]).toEqual([7, 5, 4, 3, true]);
    expect([...p.palette]).toEqual(C64_RGB.flat());
    expect([...p.pixels]).toEqual([...pixels]);
  });
});

describe('pictures in a JavaScript script', () => {
  it('makes a picture a bitmap of the kind that keeps it, and of the kind asked for', () => {
    const r = runJs(env, js([
      ...MAKE(MC), 'const mc = make();',
      'print(pictures.formats.join(","));',
      'const a = pictures.bitmap(mc), h = pictures.bitmap(mc, { mode: "hires" });',
      'print(a.mc, a.off, a.bitmap.length, a.screen.length, a.colorRam.length, a.background, h.mc, h.off > 0);',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['png,koala,ocp,art,doodle,bin,prg,asm', 'true 0 8000 1000 1000 6 false true']);
    const s = runJs(env, js([...MAKE(HIRES), 'const p = make(), a = pictures.bitmap(p), m = pictures.bitmap(p, { mode: "multicolour" });', 'print(a.mc, a.off, a.background, m.mc, m.off > 0);']));
    expect(s.prints).toEqual(['false 0 14 true true']);
  });

  it('writes its files: Koala, Art Studio, the bitmap\'s bytes, a PRG at an address, Kick Assembler source and a PNG', () => {
    const r = runJs(env, js([
      ...MAKE(MC), 'const p = make();',
      'const k = pictures.file(p, "koala"), back = pictures.read(k);',
      'print(k.length, hex(k[0] | k[1] << 8), back.format, back.width, back.height, back.mc, back.background, pictures.compare(back, pictures.crop(p)).same);',
      'const art = pictures.file(p, "art"), hires = pictures.read(art);',
      'print(art.length, hires.format, hires.mc, pictures.compare(hires, pictures.crop(p)).same);',
      'print(pictures.file(p, "bin").length, hex(pictures.file(p, "prg", { load: 0x6000 })[1], 2), pictures.file(p, "prg").length, pictures.file(p, "ocp").length, pictures.file(p, "dd").length);',
      'const src = new TextDecoder().decode(pictures.file(p, "asm", { label: "title screen" }));',
      'print(src.includes("title_screen:"), src.includes("title_screen_colors:"), src.includes("title_screen_background:"));',
      'save("p.png", pictures.file(p, "png"));',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '10003 $6000 koala 320 200 true 6 true',
      // (Art Studio is hires: the multicolour picture is not the same in it)
      '9009 art false false',
      '8000 $60 8002 10018 9218',
      'true true true',
    ]);
    const png = readPng(r.made![0].bytes);
    expect([png.width, png.height]).toEqual([384, 272]);
    expect(png.pixels[0]).toBe(14);
    expect(png.pixels[35 * 384 + 32]).toBe(6);
    expect(png.pixels[35 * 384 + 34]).toBe(2);
  });

  it('saves a picture as a file of the run in the format its name says, or the one given', () => {
    const r = runJs(env, js([
      ...MAKE(HIRES), 'const p = make();',
      'print(JSON.stringify(pictures.save(p, "title.kla")), JSON.stringify(pictures.save(p, "shot.png")));',
      'print(JSON.stringify(pictures.save(p, "shot.bin", { mode: "hires" })), JSON.stringify(pictures.save(p, "logo", { format: "art" })));',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.made!.map(m => [m.name, m.bytes.length])).toEqual([['title.kla', 10003], ['shot.png', r.made![1].bytes.length], ['shot.bin', 8000], ['logo', 9009]]);
    const [a, b] = r.prints!.map(l => l.split(' ').map(x => JSON.parse(x)));
    expect(a[0]).toMatchObject({ name: 'title.kla', format: 'koala', size: 10003 });
    expect(a[0].off).toBeGreaterThan(0);
    expect(a[1]).toEqual({ name: 'shot.png', format: 'png', size: r.made![1].bytes.length, off: 0 });
    expect(b).toEqual([{ name: 'shot.bin', format: 'bin', size: 8000, off: 0 }, { name: 'logo', format: 'art', size: 9009, off: 0 }]);
  });

  it('compares two pictures: the pixels that differ, the box round them, the characters they are in, the border\'s', () => {
    const r = runJs(env, js([
      ...MAKE(MC), 'const a = make(), b = make();',
      'print(JSON.stringify(pictures.compare(a, b)));',
      // two pixels of the character at column 3, row 2, one of column 4, and one of the border
      'b.pixels[(35 + 17) * 384 + 32 + 25] = 0; b.pixels[(35 + 18) * 384 + 32 + 26] = 0; b.pixels[(35 + 16) * 384 + 32 + 33] = 0; b.pixels[3] = 0;',
      'const d = pictures.compare(a, b);',
      'print(d.same, d.pixels, JSON.stringify(d.box), JSON.stringify(d.cells), d.border);',
      'const c = pictures.compare(pictures.crop(a), pictures.crop(b));',
      'print(c.pixels, JSON.stringify(c.box), JSON.stringify(c.cells), c.border);',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '{"same":true,"pixels":0,"box":null,"cells":[],"border":0}',
      'false 4 {"x":3,"y":0,"width":63,"height":54} [{"col":3,"row":2},{"col":4,"row":2}] 1',
      '3 {"x":25,"y":16,"width":9,"height":3} [{"col":3,"row":2},{"col":4,"row":2}] 0',
    ]);
  });

  it('cuts out a part, the 40 × 25 characters when no part is said, and keeps where they are', () => {
    const r = runJs(env, js([
      ...MAKE(MC), 'const p = make(), c = pictures.crop(p), s = pictures.crop(p, 30, 33, 10, 4);',
      'print(c.width, c.height, c.x, c.y, c.pixels[0], c.pixels[2], s.width, s.height, s.x, s.y, s.pixels[0], s.pixels[2 * 10 + 2]);',
      'print(pictures.crop({ width: 320, height: 200, pixels: new Uint8Array(64000) }).x);',
      // (a part too small for the characters cannot be cut to them)
      'try { pictures.crop(s); } catch (e) { print(e.message); }',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['320 200 0 0 6 2 10 4 2 2 14 6', '0', 'pictures.crop: 320 × 200 at 2, 2 is not inside the picture (10 × 4)']);
  });

  it('draws a bitmap\'s parts, a library item\'s too, and a paint program\'s file read without its format said', () => {
    const r = runJs(env, js([
      ...MAKE(HIRES), 'const p = make(), b = pictures.bitmap(p), d = pictures.draw(b);',
      'print(d.width, d.height, d.mc, pictures.compare(d, pictures.crop(p)).same);',
      // the parts drawn again in another kind are the camera's work again
      'print(pictures.bitmap(d).mc, pictures.bitmap(d).off, pictures.bitmap(b, { mode: "mc" }).off > 0);',
      'const dd = pictures.file(d, "doodle"), r = pictures.read(dd);',
      'print(r.format, pictures.compare(r, d).same, pictures.read(Array.from(dd), "doodle").format);',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['320 200 false true', 'false 0 true', 'doodle true doodle']);
  });

  it('says what it does not take', () => {
    const r = runJs(env, js([
      ...MAKE(MC), 'const p = make();',
      'for (const bad of [',
      '  () => pictures.bitmap({ width: 2, height: 2, pixels: new Uint8Array(3) }), () => pictures.bitmap(p, { mode: "ega" }), () => pictures.file(p, "gif"),',
      '  () => pictures.save(p, "shot"), () => pictures.save(p, ""), () => pictures.compare(p, pictures.crop(p)), () => pictures.crop(p, 380, 0, 10, 10),',
      '  () => pictures.read(new Uint8Array(12)), () => pictures.read(new Uint8Array(10003), "png"), () => pictures.draw(p), () => pictures.file(p, "prg", { load: 0xf000 }),',
      ']) try { bad(); print("no error"); } catch (e) { print(e.message); }',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'pictures.bitmap: a picture is wanted: { width, height, pixels } (what a session\'s, a snapshot\'s or debug.live\'s picture() gives, or pictures.read)',
      'pictures.bitmap: the mode is "auto", "multicolour" or "hires" (not "ega")',
      'pictures.file: the format is one of "png", "koala", "ocp", "art", "doodle", "bin", "prg", "asm" (not "gif")',
      'pictures.save: "shot" has no extension that says the format (.png, .kla, .ocp, .art, .dd, .bin, .prg, .asm): give { format }',
      'pictures.save: a file name is wanted ("title.png")',
      'pictures.compare: the pictures are 384 × 272 and 320 × 200: crop() them to the same size',
      'pictures.crop: 10 × 10 at 380, 0 is not inside the picture (384 × 272)',
      'pictures.read: 12 bytes are no paint program\'s file by their length or load address: give its format ("koala", "ocp", "art", "doodle")',
      'pictures.read: a paint program\'s file is read: "koala", "ocp", "art" or "doodle" (not "png")',
      'pictures.draw: a bitmap\'s parts are wanted: { mc, bitmap, screen, colorRam, background } (what pictures.bitmap gives)',
      'pictures.file: a bitmap loaded at $f000 goes past $ffff',
    ]);
  });
});

describe.skipIf(!roms)('pictures of a C64 (VICE\'s ROMs)', () => {
  it('a sindri.c64() machine\'s picture is its screen as the VIC shows it, READY. and all', () => {
    const r = runJs(env, js([
      'const m = sindri.c64(), p = m.picture();',
      'print(p.width, p.height, p.x, p.y, p.pixels[0], p.pixels[p.y * p.width + p.x]);',
      // the R of READY. on the screen's sixth line: its pixels in the text's light blue
      'const c = pictures.crop(p, p.x, p.y + 5 * 8, 8, 8);',
      'print(Array.from({ length: 8 }, (_, y) => Array.from(c.pixels.subarray(y * 8, y * 8 + 8), v => v === 14 ? "#" : ".").join("")).join("|"));',
      'const b = pictures.bitmap(p);', 'print(b.mc, b.off, pictures.save(p, "ready.kla").off > 0);',
      // the border made red by the C64's own code
      'm.load([0xa9, 0x02, 0x8d, 0x20, 0xd0, 0x60], 0xc000); m.call(0xc000);', 'print(JSON.stringify(pictures.compare(p, m.picture()).box), pictures.compare(p, m.picture()).cells.length);',
    ]), { roms });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '384 272 32 35 14 6',
      '.#####..|.##..##.|.##..##.|.#####..|.####...|.##.##..|.##..##.|........',
      'false 0 true',
      '{"x":0,"y":0,"width":384,"height":272} 0',
    ]);
  });

  it('debug.live.picture() is the app\'s debugger\'s C64 screen, for pictures to save', () => {
    const p = reasmDebugProgram(analyze(createProject({ name: 'p', files: [program] })), {}) as ReasmDebugProgram, m = reasmC64(p, { roms: roms! });
    // (a frame and more, so that one is drawn whole)
    m.runUntil(null, 40000);
    const debug: ScriptDebugData = { kind: 'reassembler', breakpoints: [], machine: 'c64', marks: { breakpoints: [], conds: {}, accessStops: [], watches: [] }, stopWritten: false, live: debugLiveData(m, { in: 'reassembler', running: true, place: null, line: null, where: '', name: () => null }) };
    const r = runJs(env, js(['const p = debug.live.picture();', 'print(p.width, p.height, p.x, p.y, p.pixels[0], JSON.stringify(pictures.save(p, "live.png")));']), { debug });
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toMatch(/^384 272 32 35 14 \{"name":"live.png","format":"png","size":\d+,"off":0\}$/);
    expect(readPng(r.made![0].bytes).pixels[0]).toBe(14);
    // in memory only there is no picture
    const none = runJs(env, js(['print(debug.live.picture());']), { debug: { ...debug, machine: 'memory', live: null } });
    expect(none.prints).toEqual(['null']);
  });
});

describe('pictures in a Python script', () => {
  beforeAll(async () => { await loadPython(); });
  it('makes, saves and compares pictures, its options as keywords and its bytes Python\'s', () => {
    const r = runPy(env, py([
      'W, H = 384, 272',
      'px = bytearray([14]) * (W * H)',
      'for y in range(200):',
      '    for x in range(320):',
      '        px[(35 + y) * W + 32 + x] = [6, 2, 5, 7][((x >> 1) + y) % 4]',
      'p = {"width": W, "height": H, "pixels": bytes(px)}',
      'b = pictures.bitmap(p, mode="hires")',
      'print(b.mc, b.off > 0, len(b.bitmap), len(pictures.file(p, "koala")), pictures.file(p, "koala")[2:4] == bytes([0, 0]))',
      'r = pictures.save(p, "title.kla")',
      'print(r.name, r.format, r.size, r.off)',
      'back = pictures.read(pictures.file(p, "koala"))',
      'print(back.format, pictures.compare(back, pictures.crop(p)).same, pictures.crop(p, 0, 0, 10, 10).width)',
    ]));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['False True 8000 10003 False', 'title.kla koala 10003 0', 'koala True 10']);
    expect(r.made!.map(m => [m.name, m.bytes.length])).toEqual([['title.kla', 10003]]);
  });
});
