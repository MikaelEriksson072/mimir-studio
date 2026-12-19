import { describe, expect, it } from 'vitest';
import { analyze, asmBlockMarks, asmBlockText, asmProgram, checkAsm, render, type GfxLine, type ProjectInput, type ScriptLang } from '@mimir/core';
import { asmColourFrames, asmColourPictures, asmHiddenRanges, asmPictureHeight, asmPictureLine, asmPictures } from '../src/lib/asmgfx';
import { gfxListing, gfxPixelAt } from '../src/lib/gfxlines';

/** a program's source with a block in it (as Insert block writes it), checked, and the pictures of its file */
function pictures(lang: ScriptLang, body: string, o: Parameters<typeof asmPictures>[5] = {}) {
  const tass = lang === '64tass';
  const src = `${tass ? '        * = $0801\n        .byte $0b, $08, $ea, $07, $9e\n        .text "2061"\n        .byte 0, 0, 0\nstart   rts\n' : 'BasicUpstart2(start)\nstart:  rts\n'}${body}`;
  const c = checkAsm({ 'main.asm': src, 'sprites/ship.spr': new Uint8Array(128).fill(0x3c) }, 'main.asm', lang);
  expect(c.problems).toEqual([]);
  const { marks } = asmBlockMarks([{ path: 'main.asm', text: src }]);
  const lines = src.split('\n');
  const lineOf = (re: RegExp, from = 0) => lines.findIndex((l, i) => i >= from && re.test(l)) + 1;
  return { c, src, lines, lineOf, pics: asmPictures(c, 'main.asm', src, marks, lang, o) };
}
const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i));

describe('pictures in the Assembler’s editor', () => {
  it('draws a block of sprites as the listing does: its .byte lines one picture, its label under the first sprite', () => {
    const text = asmBlockText({ kind: 'sprite', lang: 'kickass', name: 'ship', bytes: bytes(192, i => i), at: 0x2000 }).text;
    const { pics, lines, lineOf } = pictures('kickass', text);
    expect(pics).toHaveLength(1);
    const p = pics[0];
    // from the first .byte line to the last: the comment lines between the sprites in it, the first one's above it
    expect(p.from).toBe(lineOf(/^\s*\.byte/));
    expect(lines[p.to - 1]).toMatch(/\.byte \$bf/);
    expect(lines[p.to]).toMatch(/@end/);
    expect(lines[p.after - 1]).toMatch(/sprite 0 of 3/);
    expect(p.kind).toBe('sprite');
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ k: 'gfx', a: 0x2000, n: 192, kind: 'sprite', unit: 64, cols: 8, col: 0, blk: 0x2000, mc: false, names: [{ a: 0x2000, name: 'ship' }] });
    // a byte's line: the one that writes it (the second sprite's first row)
    expect(lines[asmPictureLine(p, 0x2040) - 1]).toMatch(/\.byte %01000000, %01000001, %01000010/);
    expect(lines[asmPictureLine(p, 0x2041) - 1]).toMatch(/\.byte %01000000, %01000001, %01000010/);
    expect(asmPictureLine(p, 0x2043)).toBe(asmPictureLine(p, 0x2040) + 1);
    // 21 rows of 2 pixels, the address under them, the gaps
    expect(asmPictureHeight(p)).toBe(6 + 42 + 13 + 6);
  });

  it('draws a block multicolour as its mark says, or as the window’s analysis says', () => {
    const text = asmBlockText({ kind: 'sprite', lang: 'kickass', name: 'ship', bytes: bytes(64, () => 0x55), at: 0x2000, mc: true }).text;
    expect(pictures('kickass', text).pics[0].rows[0].mc).toBe(true);
    const plain = asmBlockText({ kind: 'sprite', lang: 'kickass', name: 'ship', bytes: bytes(64, () => 0x55), at: 0x2000 }).text;
    expect(pictures('kickass', plain).pics[0].rows[0].mc).toBe(false);
    expect(pictures('kickass', plain, { mc: (m, s, e) => m.kind === 'sprite' && s === 0x2000 && e === 0x2040 }).pics[0].rows[0].mc).toBe(true);
  });

  it('draws a charset in rows of screen codes, as many as there is room for', () => {
    const text = asmBlockText({ kind: 'charset', lang: '64tass', name: 'font', bytes: bytes(512, i => i & 0xff), at: 0x3000 }).text;
    const { pics, lines } = pictures('64tass', text);
    expect(pics).toHaveLength(1);
    expect(pics[0].rows.map(r => [r.a, r.n, r.col])).toEqual([[0x3000, 256, 0], [0x3100, 256, 0]]);
    expect(lines[pics[0].from - 1]).toMatch(/\.byte \$00, \$01.*; char \$00/);
    expect(lines[pics[0].to - 1]).toMatch(/; char \$3f/);
    // 16 characters a row: four rows
    expect(pictures('64tass', text, { cols: { chars: 16 } }).pics[0].rows.map(r => r.n)).toEqual([128, 128, 128, 128]);
  });

  it('is the same picture as the re-assembler’s listing draws of the same block', () => {
    const text = [
      asmBlockText({ kind: 'charset', lang: 'kickass', name: 'font', bytes: bytes(80 * 8, i => i * 3), at: 0x3008 }).text,
      asmBlockText({ kind: 'sprite', lang: 'kickass', name: 'ship', bytes: bytes(64 * 10, i => i), at: 0x2000, mc: true }).text,
    ].join('');
    const { pics, c, src } = pictures('kickass', text);
    // (a charset that starts at its second character: the first row from its column)
    expect(pics.find(p => p.kind === 'chars')!.rows[0]).toMatchObject({ a: 0x3008, col: 1, n: 31 * 8 });
    const prog = asmProgram(c, 'main.asm', asmBlockMarks([{ path: 'main.asm', text: src }]).marks);
    const p: ProjectInput = { name: 'main', files: prog.files, overrides: prog.overrides, labels: prog.labels, comments: {}, settings: {} };
    const A = analyze(p), listed = gfxListing(render(A, p).lines, A).lines.filter((l): l is GfxLine => l.k === 'gfx' && !l.pad);
    const of = (ls: GfxLine[]) => ls.map(l => ({ a: l.a, n: l.n, kind: l.kind, col: l.col, cols: l.cols, blk: l.blk, mc: l.mc }));
    expect(of(pics.flatMap(x => x.rows)).sort((x, y) => x.a - y.a)).toEqual(of(listed).sort((x, y) => x.a - y.a));
  });

  it('breaks a picture at a label of a charset, at `* =` and where the bytes do not follow on; the lines stay', () => {
    const body = [
      '        * = $3000 "font"',
      '// @block charset',
      'font:',
      '        .byte 1, 2, 3, 4, 5, 6, 7, 8',
      '        .byte 1, 2, 3, 4, 5, 6, 7, 8',
      'second:',
      '        .byte 1, 2, 3, 4, 5, 6, 7, 8',
      '        * = $3100',
      '        .byte 9, 9, 9, 9, 9, 9, 9, 9',
      '// @end', '',
    ].join('\n');
    const { pics, lineOf } = pictures('kickass', body);
    expect(pics.map(p => [p.from, p.to, p.after])).toEqual([
      [lineOf(/^font:/) + 1, lineOf(/^font:/) + 2, lineOf(/^font:/)],
      [lineOf(/^second:/) + 1, lineOf(/^second:/) + 1, lineOf(/^second:/)],
      [lineOf(/\* = \$3100/) + 1, lineOf(/\* = \$3100/) + 1, lineOf(/\* = \$3100/)],
    ]);
    expect(pics.map(p => p.rows[0].a)).toEqual([0x3000, 0x3010, 0x3100]);
  });

  it('takes in the label of each sprite (written under it), and draws a file’s sprites under the line that imports it', () => {
    const body = [
      '        * = $2000 "sprites"',
      '// @block sprite multicolor',
      'one:',
      ...Array.from({ length: 21 }, () => '        .byte %11111111, 0, 0'),
      '        .byte 0',
      'two:    .byte 1, 2, 3',
      ...Array.from({ length: 20 }, () => '        .byte 0, 0, 0'),
      '        .byte 0',
      '// @end',
      '        * = $2400 "file"',
      '// @block sprite',
      'file:',
      '        .import binary "sprites/ship.spr"',
      '// @end', '',
    ].join('\n');
    const { pics, lineOf, lines } = pictures('kickass', body);
    expect(pics).toHaveLength(2);
    expect(pics[0]).toMatchObject({ from: lineOf(/^one:/) + 1, to: lineOf(/@end/) - 1, after: lineOf(/^one:/) });
    expect(pics[0].rows[0]).toMatchObject({ a: 0x2000, n: 128, mc: true, names: [{ a: 0x2000, name: 'one' }, { a: 0x2040, name: 'two' }] });
    const imp = lineOf(/\.import binary/);
    expect(pics[1]).toMatchObject({ from: imp + 1, to: imp, after: imp, lines: [{ a: 0x2400, line: imp }] });
    expect(pics[1].rows[0]).toMatchObject({ a: 0x2400, n: 128, names: [{ a: 0x2400, name: 'file' }] });
    expect(lines[imp - 1]).toMatch(/ship\.spr/);
  });

  it('draws a bitmap’s first 8000 bytes', () => {
    const text = asmBlockText({ kind: 'bitmap', lang: 'kickass', name: 'pic', bytes: bytes(8000, i => i & 0xff), at: 0x4000 }).text;
    const { pics } = pictures('kickass', text);
    expect(pics).toHaveLength(1);
    expect(pics[0].rows).toEqual([expect.objectContaining({ a: 0x4000, n: 8000, kind: 'bitmap', cols: 40, col: 0 })]);
    expect(asmPictureHeight(pics[0])).toBe(6 + 200 + 6);
  });

  it('leaves out other blocks, and a file the program has no bytes of', () => {
    const text = asmBlockText({ kind: 'data', lang: 'kickass', name: 'tab', bytes: bytes(16, i => i), at: 0x2000 }).text;
    const { pics, c, src } = pictures('kickass', text);
    expect(pics).toEqual([]);
    expect(asmPictures(c, 'other.asm', src, asmBlockMarks([{ path: 'other.asm', text: src }]).marks, 'kickass')).toEqual([]);
  });

  it('keeps the text of the picture the caret is on', () => {
    const text = asmBlockText({ kind: 'sprite', lang: 'kickass', name: 'ship', bytes: bytes(64, i => i), at: 0x2000 }).text;
    const { pics } = pictures('kickass', text);
    const p = pics[0];
    expect(asmHiddenRanges(pics, [1])).toEqual([{ startLineNumber: p.from, startColumn: 1, endLineNumber: p.to, endColumn: 1 }]);
    expect(asmHiddenRanges(pics, [1, p.from + 3])).toEqual([]);
    expect(asmHiddenRanges(pics, [p.to + 1])).toHaveLength(1);
  });

  it('finds the byte and the bits of the pixel under the pointer, to draw in a picture', () => {
    const row = (o: Partial<GfxLine>): GfxLine => ({ k: 'gfx', a: 0x2000, n: 128, kind: 'sprite', unit: 64, col: 0, cols: 8, rows: 1, blk: 0x2000, mc: false, ...o });
    const spr = row({});
    expect(gfxPixelAt(spr, 0, 0)).toEqual({ addr: 0x2000, shift: 7, mask: 1 });
    expect(gfxPixelAt(spr, 9.5, 2.2)).toEqual({ addr: 0x2007, shift: 6, mask: 1 });
    // the second sprite, its last row's last pixel; the gap between them; below them
    expect(gfxPixelAt(spr, 29 + 23, 20)).toEqual({ addr: 0x207e, shift: 0, mask: 1 });
    expect(gfxPixelAt(spr, 25, 3)).toBeNull();
    expect(gfxPixelAt(spr, 3, 21)).toBeNull();
    // multicolour: a pair of bits two pixels wide
    expect(gfxPixelAt(row({ mc: true }), 3, 0)).toEqual({ addr: 0x2000, shift: 4, mask: 3 });
    // a byte the line does not hold (a sprite cut short)
    expect(gfxPixelAt(row({ n: 100 }), 29, 20)).toBeNull();
    expect(gfxPixelAt(row({ n: 100 }), 29, 11)).toEqual({ addr: 0x2040 + 33, shift: 7, mask: 1 });
    // characters: 8 bytes a character, a row of them; a bitmap's cells the same
    const chars = row({ a: 0x3000, n: 64, kind: 'chars', unit: 8, cols: 32, blk: 0x3000 });
    expect(gfxPixelAt(chars, 8 * 2 + 3, 5)).toEqual({ addr: 0x3000 + 16 + 5, shift: 4, mask: 1 });
    expect(gfxPixelAt(row({ a: 0x4000, n: 8000, kind: 'bitmap', unit: 8, cols: 40, blk: 0x4000 }), 8 * 39 + 7, 8 * 24 + 7)).toEqual({ addr: 0x4000 + 7999, shift: 0, mask: 1 });
  });
});

describe('colours in the Assembler’s editor', () => {
  /** a program with a block of colours, checked, and the pictures of its colours (as much room as `room`) */
  const colours = (lang: ScriptLang, body: string, room = 640) => {
    const tass = lang === '64tass';
    const src = `${tass ? '        * = $0801\n        .byte $0b, $08, $ea, $07, $9e\n        .text "2061"\n        .byte 0, 0, 0\nstart   rts\n' : 'BasicUpstart2(start)\nstart:  rts\n'}${body}`;
    const c = checkAsm({ 'main.asm': src }, 'main.asm', lang);
    expect(c.problems).toEqual([]);
    const lines = src.split('\n'), lineOf = (re: RegExp) => lines.findIndex(l => re.test(l)) + 1;
    return { c, lines, lineOf, pics: asmColourPictures(c, 'main.asm', src, asmBlockMarks([{ path: 'main.asm', text: src }]).marks, lang, room) };
  };
  const vals = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => `$${f(i).toString(16).padStart(2, '0')}`);

  it('draws Insert block’s frames a row each: the .byte lines one picture, the label and the comment above it stay', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      // (3 frames of 5 colours, written a frame a line)
      const text = asmBlockText({ kind: 'table', lang, name: 'bar', bytes: new Uint8Array(0), at: null, values: vals(15, i => i % 5 + 1), per: 5, colours: 5, note: 'colours: 3 frames of cycle' }).text;
      const { c, pics, lines, lineOf } = colours(lang, text);
      expect(pics).toHaveLength(1);
      const p = pics[0], at = c.names.get('bar')!;
      expect(p.kind).toBe('colours');
      expect([p.from, p.to]).toEqual([lineOf(/^\s*\.byte \$01/), lineOf(/^\s*\.byte \$01/) + 2]);
      expect(lines[p.after - 1]).toMatch(/colours: 3 frames of cycle/);
      expect(p.colours).toEqual({ rows: [{ a: at, n: 5 }, { a: at + 5, n: 5 }, { a: at + 10, n: 5 }], cell: 16, rowH: 14, frames: true });
      expect(asmPictureLine(p, at + 7)).toBe(p.from + 1);
      expect(asmPictureHeight(p)).toBe(6 + 3 * 14 + 6);
      // (its lines hidden while the caret is not on one)
      expect(asmHiddenRanges([p], [p.from + 1])).toEqual([]);
      expect(asmHiddenRanges([p], [1])).toEqual([{ startLineNumber: p.from, startColumn: 1, endLineNumber: p.to, endColumn: 1 }]);
    }
  });

  it('takes a frame longer than a line as one row, a row a line without a number, and fits the cells to the room', () => {
    // (100 colours, 64 a line: one row of 100)
    const one = colours('kickass', asmBlockText({ kind: 'table', lang: 'kickass', name: 'bar', bytes: new Uint8Array(0), at: null, values: vals(100, i => i & 15), per: 64, colours: 100 }).text);
    expect(one.pics[0].colours!.rows).toEqual([{ a: one.c.names.get('bar')!, n: 100 }]);
    expect(one.pics[0].colours!.cell).toBe(6);
    expect(one.pics[0].colours!.frames).toBe(false);
    // (colours alone: a row each line, as the lines are)
    const lines = colours('kickass', '// @block data colours\nwash:\n  .byte 1, 2, 3\n  // the second\n  .byte 4, 5\n// @end\n', 40);
    const w = lines.c.names.get('wash')!;
    expect(lines.pics[0].colours).toEqual({ rows: [{ a: w, n: 3 }, { a: w + 3, n: 2 }], cell: 13, rowH: 14, frames: false });
    expect([lines.pics[0].from, lines.pics[0].to]).toEqual([lines.lineOf(/\.byte 1, 2, 3/), lines.lineOf(/\.byte 4, 5/)]);
    // (many frames: rows less high, so that it is no higher than 336)
    const many = colours('kickass', asmBlockText({ kind: 'table', lang: 'kickass', name: 'f', bytes: new Uint8Array(0), at: null, values: vals(200, i => i & 15), per: 2, colours: 2 }).text);
    expect(many.pics[0].colours!.rows).toHaveLength(100);
    expect(many.pics[0].colours!.rowH).toBe(3);
  });

  it('draws only blocks marked colours; a label in one starts another picture, a .fill stays with its picture under it', () => {
    expect(colours('kickass', '// @block table\nt: .byte 1, 2, 3\n// @end\n').pics).toEqual([]);
    const { pics, c, lineOf } = colours('kickass', '// @block table colours\na: .byte 1, 2\nb:\n  .byte 3, 4\n  .fill 4, 6\n// @end\n');
    expect(pics.map(p => [p.from, p.to, p.after, p.colours!.rows])).toEqual([
      [lineOf(/^a: \.byte/), lineOf(/^a: \.byte/), lineOf(/^a: \.byte/) - 1, [{ a: c.names.get('a')!, n: 2 }]],
      [lineOf(/\.byte 3, 4/), lineOf(/\.byte 3, 4/), lineOf(/\.byte 3, 4/) - 1, [{ a: c.names.get('b')!, n: 2 }]],
      [lineOf(/\.fill/) + 1, lineOf(/\.fill/), lineOf(/\.fill/), [{ a: c.names.get('b')! + 2, n: 4 }]],
    ]);
  });

  it('the Inspector plays a block\'s frames: rows of so many across its lines, else a row a line; the high nibble when the low ones are 0', () => {
    // (rows of 3 across lines of 4 and 2: two frames)
    expect(asmColourFrames([[6, 14, 3, 1], [3, 14]], 3)).toEqual([[6, 14, 3], [1, 3, 14]]);
    // (a last frame shorter, as the bytes end)
    expect(asmColourFrames([[1, 2, 3, 4, 5]], 2)).toEqual([[1, 2], [3, 4], [5]]);
    // (no number: a row a line, a line with no bytes left out)
    expect(asmColourFrames([[6, 14], [], [1]])).toEqual([[6, 14], [1]]);
    // (the colour is the low nibble; a bitmap's screen bytes, every low nibble 0: the high one)
    expect(asmColourFrames([[0x16, 0xfe]])).toEqual([[6, 14]]);
    expect(asmColourFrames([[0x60, 0xe0, 0x00]])).toEqual([[6, 14, 0]]);
    expect(asmColourFrames([[0, 0]])).toEqual([[0, 0]]);
    expect(asmColourFrames([])).toEqual([]);
  });
});
