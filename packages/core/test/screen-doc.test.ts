/* The C64 screen editor's document (screen-doc.ts, spec 10.9): how a screen is drawn, the steps that change it and
 * are taken back, its bytes and its source, a screen of an Assembler project's source read and written back, and the
 * screen of a debugged machine read and written. */
import { describe, expect, it } from 'vitest';
import { RASTER_CYCLE, rasterSplits, screenDocColourAt, screenDocRaster, type RasterWrite } from '../src/screen-doc';
import { AsmC64, asmBlockMarks, asmConstEdit, asmMachine, asmScreenAt, asmScreenBlocks, asmWriteBytes, checkAsm, copyScreenDoc, FRAME_CYCLES, machineScreen, machineScreenWrite, screenDoc, screenDocBox, screenDocBytes, screenDocCell, screenDocChanges, screenDocChars, screenDocClip, screenDocClipColoured, ScreenDocEdit, screenDocFlood, screenDocFromBytes, screenDocLine, screenDocOf, screenDocPaste, screenDocPixels, screenDocRect, screenDocSource, screenDocTyped, type ScreenDocWrite } from '../src/index';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

/** a character set of 2 KB: character n has n in each of its eight rows */
const glyphs = Uint8Array.from({ length: 0x800 }, (_, i) => i >> 3);

describe('a screen drawn as the VIC draws it', () => {
  it('has a set bit in the cell\'s colour and a clear one in the background', () => {
    const d = screenDoc({ background: 6 });
    d.codes[0] = 0xf0; d.colors[0] = 1;
    d.codes[41] = 0x0f; d.colors[41] = 7;
    const px = screenDocPixels(d, glyphs);
    expect(px.length).toBe(320 * 200);
    expect([...px.subarray(0, 8)]).toEqual([1, 1, 1, 1, 6, 6, 6, 6]);
    expect([...px.subarray(8 * 320 + 8, 8 * 320 + 16)]).toEqual([6, 6, 6, 6, 7, 7, 7, 7]);
    // (a space is $20: bit 5)
    expect([...px.subarray(16, 24)]).toEqual([6, 6, 14, 6, 6, 6, 6, 6]);
  });
  it('draws multicolour text in pairs where the colour has bit 3, and hires where it has not', () => {
    const d = screenDoc({ background: 0, bg: [2, 5, 9], mode: 'mc' });
    d.codes[0] = 0b00011011; d.colors[0] = 8 | 7;
    d.codes[1] = 0b00011011; d.colors[1] = 7;
    const px = screenDocPixels(d, glyphs);
    expect([...px.subarray(0, 8)]).toEqual([0, 0, 2, 2, 5, 5, 7, 7]);
    expect([...px.subarray(8, 16)]).toEqual([0, 0, 0, 7, 7, 0, 7, 7]);
  });
  it('draws extended background colour with the code\'s top two bits picking the background', () => {
    const d = screenDoc({ background: 0, bg: [2, 5, 9], mode: 'ecm' });
    d.codes[0] = 0x01; d.codes[1] = 0x41; d.codes[2] = 0x81; d.codes[3] = 0xc1;
    d.colors.fill(1);
    const px = screenDocPixels(d, glyphs);
    expect([px[0], px[7], px[8], px[15], px[16], px[23], px[24], px[31]]).toEqual([0, 1, 2, 1, 5, 1, 9, 1]);
  });
  it('draws a screen with no colours in one colour, and what a short screen does not have as background', () => {
    const d = screenDoc({ codes: new Uint8Array(40).fill(0xff), cells: 40, colored: false, background: 11 });
    const px = screenDocPixels(d, glyphs);
    expect(px[0]).toBe(14);
    expect(px[8 * 320]).toBe(11);
  });
  it('draws the character set to pick from, 16 a row', () => {
    const px = screenDocChars(screenDoc({ background: 6 }), glyphs, 3);
    expect(px.length).toBe(128 * 128);
    // (character $11 in the second row: bits 00010001)
    expect([...px.subarray(8 * 128 + 8, 8 * 128 + 16)]).toEqual([6, 6, 6, 3, 6, 6, 6, 3]);
  });
});

describe('cells to draw in', () => {
  it('are a line, a box and its outline, and what a fill reaches', () => {
    expect(screenDocCell(39, 24)).toBe(999);
    expect(screenDocCell(40, 0)).toBe(-1);
    expect(screenDocLine(0, 3)).toEqual([0, 1, 2, 3]);
    expect(screenDocLine(0, 82)).toEqual([0, 41, 82]);
    expect(screenDocLine(82, 0)).toEqual([82, 41, 0]);
    const r = screenDocRect(82, 1);
    expect(r).toEqual({ col: 1, row: 0, cols: 2, rows: 3 });
    expect(screenDocBox(r, true)).toEqual([1, 2, 41, 42, 81, 82]);
    expect(screenDocBox({ col: 0, row: 0, cols: 3, rows: 3 }, false)).toEqual([0, 1, 2, 40, 42, 80, 81, 82]);
    const d = screenDoc();
    for (const i of screenDocBox({ col: 2, row: 2, cols: 5, rows: 5 }, false)) d.codes[i] = 0xa0;
    // (inside the box: 3 × 3 cells; outside it: the rest)
    expect(screenDocFlood(d, screenDocCell(4, 4)).length).toBe(9);
    expect(screenDocFlood(d, 0).length).toBe(1000 - 25);
    expect(screenDocFlood(d, screenDocCell(2, 2)).length).toBe(16);
    // (a colour that differs ends the fill too)
    d.colors[screenDocCell(4, 4)] = 1;
    expect(screenDocFlood(d, screenDocCell(3, 3)).length).toBe(8);
  });
  it('are a part cut out and put back elsewhere, cut at the screen\'s edge', () => {
    const d = screenDoc();
    d.codes[0] = 1; d.codes[1] = 2; d.codes[40] = 3; d.codes[41] = 4; d.colors[41] = 7;
    const clip = screenDocClip(d, { col: 0, row: 0, cols: 2, rows: 2 });
    expect([...clip.codes]).toEqual([1, 2, 3, 4]);
    expect(screenDocPaste(clip, 39, 24)).toEqual([{ i: 999, code: 1, color: 14 }]);
    expect(screenDocPaste(clip, 10, 1, { code: false, color: true })[3]).toEqual({ i: 91, color: 7 });
    // (in one colour: the pen's, its characters as they were, the clip it came from as it was)
    const red = screenDocClipColoured(clip, 2);
    expect([...red.colors]).toEqual([2, 2, 2, 2]);
    expect([...red.codes]).toEqual([1, 2, 3, 4]);
    expect(clip.colors[3]).toBe(7);
    expect(screenDocPaste(red, 10, 1)[3]).toEqual({ i: 91, code: 4, color: 2 });
  });
  it('take the screen code of a key as the C64\'s keyboard gives it', () => {
    expect(['a', 'z', 'A', 'Z', '@', ' ', '1', '?', '[', '£', ']', '^', '_', 'å'].map(screenDocTyped)).toEqual([1, 26, 0x41, 0x5a, 0, 0x20, 0x31, 0x3f, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, null]);
  });
});

describe('steps of the screen editor', () => {
  it('say the writes they made, and are taken back and made again', () => {
    const e = new ScreenDocEdit(screenDoc());
    expect(e.canUndo).toBe(false);
    expect(e.put([{ i: 0, code: 1, color: 7 }, { i: 1, code: 0x20 }])).toEqual([{ what: 'code', i: 0, value: 1 }, { what: 'color', i: 0, value: 7 }]);
    expect(e.put([{ i: 0, code: 1 }])).toEqual([]);
    expect(e.setBorder(2)).toEqual([{ what: 'border', value: 2 }]);
    expect(e.setBackground(0)).toEqual([{ what: 'background', value: 0 }]);
    expect(e.undo()).toEqual([{ what: 'background', value: 6 }]);
    expect(e.undo()).toEqual([{ what: 'border', value: 14 }]);
    expect(e.undo()).toEqual([{ what: 'code', i: 0, value: 0x20 }, { what: 'color', i: 0, value: 14 }]);
    expect(e.undo()).toBeNull();
    expect(e.redo()).toEqual([{ what: 'code', i: 0, value: 1 }, { what: 'color', i: 0, value: 7 }]);
    expect([e.doc.codes[0], e.doc.colors[0], e.doc.border, e.canRedo]).toEqual([1, 7, 14, true]);
    // (something new drawn: what was taken back is gone)
    e.put([{ i: 5, code: 9 }]);
    expect(e.canRedo).toBe(false);
  });
  it('make a stroke of the pen one step', () => {
    const e = new ScreenDocEdit(screenDoc());
    e.begin();
    e.put([{ i: 0, code: 1 }]); e.put([{ i: 1, code: 1 }]); e.put([{ i: 0, code: 2 }]);
    e.end();
    e.put([{ i: 2, code: 3 }]);
    expect(e.undo()).toEqual([{ what: 'code', i: 2, value: 0x20 }]);
    expect(e.undo()).toEqual([{ what: 'code', i: 0, value: 0x20 }, { what: 'code', i: 1, value: 0x20 }]);
    expect(e.undo()).toBeNull();
    // (a stroke that drew nothing is no step)
    e.begin(); e.put([{ i: 7, code: 0x20 }]); e.end();
    expect(e.canUndo).toBe(false);
  });
  it('leave what a short screen does not have, and the colours of a screen with none', () => {
    const e = new ScreenDocEdit(screenDoc({ cells: 40, colored: false }));
    expect(e.put([{ i: 39, code: 1, color: 2 }, { i: 40, code: 1 }])).toEqual([{ what: 'code', i: 39, value: 1 }]);
  });
});

describe('a screen as bytes and as source', () => {
  it('is read from 1000 or 2000 bytes, with a load address or not, or fewer', () => {
    const codes = Uint8Array.from({ length: 1000 }, (_, i) => i & 0xff), colors = new Uint8Array(1000).fill(0xf3);
    const both = new Uint8Array(2000); both.set(codes); both.set(colors, 1000);
    const a = screenDocFromBytes(both);
    if (!('doc' in a)) throw new Error('no screen');
    expect([a.doc.codes[999], a.doc.colors[0], a.doc.colored, a.doc.cells]).toEqual([999 & 0xff, 3, true, 1000]);
    expect([...screenDocBytes(a.doc, 'both').subarray(998, 1002)]).toEqual([230, 231, 3, 3]);
    const prg = new Uint8Array(1002); prg[1] = 4; prg.set(codes, 2);
    const b = screenDocFromBytes(prg);
    if (!('doc' in b)) throw new Error('no screen');
    expect([b.doc.codes[1], b.doc.colored, b.what]).toEqual([1, false, '1000 screen codes, loaded at $0400']);
    const c = screenDocFromBytes(codes.subarray(0, 80));
    expect('doc' in c && c.doc.cells).toBe(80);
    expect(screenDocFromBytes(new Uint8Array(1500))).toMatchObject({ problem: expect.stringContaining('1500 bytes is no screen') });
  });

  for (const lang of ['kickass', '64tass'] as const) {
    it(`is written as two marked blocks and two names that ${lang} assembles, read back as it was`, () => {
      const d = screenDoc({ border: 2, background: 11 });
      d.codes[0] = 8; d.codes[999] = 0xa0; d.colors[41] = 7;
      const s = screenDocSource(d, 'title', lang);
      expect(s.text.split('\n')[s.labelLine]).toBe(lang === '64tass' ? 'title' : 'title:');
      // (code above the screen uses its names)
      const code = lang === '64tass' ? '        * = $0810\nstart   lda #title_border\n        sta $d020\n        lda #title_background\n        sta $d021\n        rts\n' : '        * = $0810\nstart:  lda #title_border\n        sta $d020\n        lda #title_background\n        sta $d021\n        rts\n';
      const text = code + s.text, c = checkAsm({ 'main.asm': text }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      expect([c.asm.mem[0x0811], c.asm.mem[0x0816]]).toEqual([2, 11]);
      const marks = asmBlockMarks([{ path: 'main.asm', text }]).marks;
      const blocks = asmScreenBlocks(c, marks);
      expect(blocks.map(b => [b.label, b.len])).toEqual([['title', 1000], ['title_colors', 1000]]);
      const at = asmScreenAt(c, marks, 'main.asm', blocks[0].line + 3)!;
      expect([at.codes.label, at.colors?.label, at.border, at.background]).toEqual(['title', 'title_colors', { name: 'title_border', value: 2 }, { name: 'title_background', value: 11 }]);
      expect([...at.doc.codes]).toEqual([...d.codes]);
      expect([...at.doc.colors]).toEqual([...d.colors]);
      expect([at.doc.border, at.doc.background, at.doc.colored, at.doc.cells]).toEqual([2, 11, true, 1000]);
      // (a line of the colours' block is the same screen's)
      expect(asmScreenAt(c, marks, 'main.asm', blocks[1].line + 1)?.codes.label).toBe('title');
      expect(asmScreenAt(c, marks, 'main.asm', 2)).toBeNull();

      // what was drawn is written into the lines that write the bytes
      const now = copyScreenDoc(at.doc);
      now.codes[1] = 0x51; now.colors[1] = 1; now.codes[999] = 0x20;
      const changes = screenDocChanges(at.doc, now, at);
      expect(changes).toEqual([{ addr: at.codes.addr + 1, value: 0x51 }, { addr: at.codes.addr + 999, value: 0x20 }, { addr: at.colors!.addr + 1, value: 1 }]);
      const w = asmWriteBytes(c, { 'main.asm': text }, lang, changes);
      expect(w.problems).toEqual([]);
      const border = asmConstEdit(w.texts['main.asm'], 'title_border', 15, lang)!;
      expect(border.text.split('\n')[border.line - 1]).toMatch(lang === '64tass' ? /^title_border = \$0f\s+; its border colour/ : /^\.label title_border = \$0f\s+\/\/ its border colour/);
      const c2 = checkAsm({ 'main.asm': border.text }, 'main.asm', lang);
      const at2 = asmScreenAt(c2, asmBlockMarks([{ path: 'main.asm', text: border.text }]).marks, 'main.asm', blocks[0].line + 1)!;
      expect([at2.doc.codes[1], at2.doc.colors[1], at2.doc.codes[999], at2.doc.border]).toEqual([0x51, 1, 0x20, 15]);
    });
  }

  it('is a screen without colours when no block is named after it, and as long as its block', () => {
    const text = '        * = $1000\n// @block screen\nlogo:\n        .byte 1, 2, 3, 4\n// @end\n';
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), at = asmScreenAt(c, asmBlockMarks([{ path: 'main.asm', text }]).marks, 'main.asm', 4)!;
    expect([at.codes.addr, at.doc.cells, at.doc.colored, at.colors, at.border]).toEqual([0x1000, 4, false, null, null]);
    expect(screenDocSource(at.doc, 'logo', 'kickass').text).toBe('// logo: a screen of 4 characters (1 row), its screen codes a row a line (the screen is at $0400 when the C64 starts)\n// @block screen\nlogo:\n        .byte $01, $02, $03, $04\n// @end\n.label logo_border = $0e                        // its border colour ($d020)\n.label logo_background = $06                    // its background colour ($d021)\n');
  });
  it('changes a name\'s number as it is written, and no other line', () => {
    expect(asmConstEdit('.const a_border = 14 // x\n.const a_borders = 3\n', 'a_border', 2, 'kickass')).toEqual({ text: '.const a_border = 2 // x\n.const a_borders = 3\n', line: 1 });
    expect(asmConstEdit('.label a_border = other\n', 'a_border', 2, 'kickass')).toBeNull();
    expect(asmConstEdit('a_border = $0E\n', 'a_border', 11, '64tass')?.text).toBe('a_border = $0b\n');
  });
});

describe('the three more backgrounds and the colours a program writes with the raster', () => {
  it('sets $d022-$d024 as steps of their own, taken back and made again', () => {
    const e = new ScreenDocEdit(screenDoc());
    expect(e.setBg(1, 7)).toEqual([{ what: 'bg', n: 1, value: 7 }]);
    expect(e.setBg(1, 7)).toEqual([]);
    expect(e.setBg(3, 7)).toEqual([]);
    expect(e.doc.bg).toEqual([1, 7, 3]);
    expect(e.undo()).toEqual([{ what: 'bg', n: 1, value: 2 }]);
    expect(e.doc.bg).toEqual([1, 2, 3]);
    expect(e.redo()).toEqual([{ what: 'bg', n: 1, value: 7 }]);
  });
  it('writes the backgrounds a mode adds as names of the source, and reads the mode from them', () => {
    const mc = screenDocSource(screenDoc({ mode: 'mc', bg: [4, 5, 6] }), 'pic', 'kickass').text;
    expect(mc).toMatch(/^\.label pic_bg1 = \$04\s+\/\/ its multicolour 1 \(\$d022\)$/m);
    expect(mc).toMatch(/^\.label pic_bg2 = \$05\s+\/\/ its multicolour 2 \(\$d023\)$/m);
    expect(mc).not.toContain('pic_bg3');
    expect(screenDocSource(screenDoc(), 'pic', 'kickass').text).not.toContain('pic_bg1');
    const ecm = screenDocSource(screenDoc({ mode: 'ecm', bg: [4, 5, 6] }), 'pic', '64tass').text;
    expect(ecm).toMatch(/^pic_bg3 = \$06\s+; the background of its screen codes \$c0-\$ff \(\$d024\)$/m);
    for (const [src, lang, mode] of [[mc, 'kickass', 'mc'], [ecm, '64tass', 'ecm']] as const) {
      const text = lang === 'kickass' ? `* = $2000\n${src}` : `* = $2000\n${src}`;
      const c = checkAsm({ 'main.asm': text }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      const at = asmScreenAt(c, asmBlockMarks([{ path: 'main.asm', text }]).marks, 'main.asm', 4)!;
      expect([at.doc.mode, at.doc.bg, at.bg.map(b => b?.name ?? null)]).toEqual([mode, mode === 'ecm' ? [4, 5, 6] : [4, 5, 3], mode === 'ecm' ? ['pic_bg1', 'pic_bg2', 'pic_bg3'] : ['pic_bg1', 'pic_bg2', null]]);
    }
  });
  /** code at $1000: lda #$02 / sta $d021 / sta $d022 · ldx #$f7 / stx $d020 · lda $1100 / sta $d021 · inc $d023 */
  const CODE = [0xa9, 0x02, 0x8d, 0x21, 0xd0, 0x8d, 0x22, 0xd0, 0xa2, 0xf7, 0x8e, 0x20, 0xd0, 0xad, 0x00, 0x11, 0x8d, 0x21, 0xd0, 0xee, 0x23, 0xd0];
  const mem = (a: number) => CODE[a - 0x1000] ?? 0;
  const WRITES: RasterWrite[] = [
    { line: 60, cycle: 10, reg: 1, value: 2, at: 0x1002, ins: 'sta $d021' }, { line: 60, cycle: 14, reg: 2, value: 2, at: 0x1005, ins: 'sta $d022' },
    { line: 60, cycle: 20, reg: 0, value: 7, at: 0x100a, ins: 'stx $d020' },
    { line: 100, cycle: RASTER_CYCLE + 1, reg: 1, value: 9, at: 0x1010, ins: 'sta $d021' }, { line: 140, cycle: 5, reg: 1, value: 10, at: 0x1010, ins: 'sta $d021' },
    { line: 200, cycle: 5, reg: 3, value: 8, at: 0x1013, ins: 'inc $d023' },
  ];
  it('finds the instructions that write the colours during a frame, and the number each stores where it is one of the code', () => {
    const s = rasterSplits(WRITES, mem);
    expect(s.map(x => [x.reg, x.at, x.first, x.last, x.times, x.values, x.imm, x.immByte])).toEqual([
      [0, 0x100a, 60, 60, 1, [7], 0x1009, 0xf7],         // ldx #$f7 before the stx
      [1, 0x1002, 60, 60, 1, [2], 0x1001, 0x02],         // lda #$02 before the sta
      [2, 0x1005, 60, 60, 1, [2], 0x1001, 0x02],         // the same lda, a sta between them
      [1, 0x1010, 100, 140, 2, [9, 10], null, 0],        // from a table: two colours
      [3, 0x1013, 200, 200, 1, [8], null, 0],            // inc: no number
    ]);
    expect(screenDocRaster(51, [14, 6, 1, 2, 3], [], mem)).toBeNull();
  });
  it('has each raster line in the colours the frame had there, drawn so, and a split\'s number changed as a write of memory', () => {
    const d = screenDoc({ mode: 'mc', colors: new Uint8Array(1000).fill(9), codes: new Uint8Array(1000).fill(1) });
    d.raster = screenDocRaster(51, [14, 6, 1, 2, 3], WRITES, mem);
    const R = d.raster!;
    expect(R.driven).toEqual([true, true, true, true, false]);
    // the background by raster line: 6 until the write on line 60, 2 from it; the write after the line's middle from the next
    expect([59, 60, 99, 100, 101, 139, 140, 311].map(L => screenDocColourAt(d, 1, L))).toEqual([6, 2, 2, 2, 9, 9, 10, 10]);
    expect([59, 60].map(L => screenDocColourAt(d, 0, L))).toEqual([14, 7]);
    // (a colour the program does not write is the document's own)
    d.bg[2] = 12;
    expect(screenDocColourAt(d, 4, 100)).toBe(12);
    // drawn: glyph 1 is %00000001 in every row (the pair %01: background 1), the pixels before it the background
    const g = new Uint8Array(0x800).fill(1), px = screenDocPixels(d, g);
    expect([px[0], px[8 * 320], px[9 * 320], px[50 * 320]]).toEqual([6, 6, 2, 9]);   // raster lines 51, 59, 60, 101
    expect([px[6], px[8 * 320 + 6], px[9 * 320 + 6]]).toEqual([1, 1, 2]);             // background 1: 1, then 2 from line 60
    // the character palette is drawn with the document's own colours
    expect(screenDocChars(d, g, 9)[0]).toBe(d.background);
    // the split of $d021 on line 60: its number is the lda's, shared with the write of $d022
    const e = new ScreenDocEdit(d), k = R.splits.findIndex(x => x.reg === 1 && x.at === 0x1002);
    expect(e.setSplit(k, 5)).toEqual([{ what: 'mem', addr: 0x1001, value: 0x05 }]);
    expect([screenDocColourAt(d, 1, 60), screenDocColourAt(d, 2, 60), screenDocColourAt(d, 1, 101)]).toEqual([5, 5, 9]);
    expect(R.splits.filter(x => x.imm === 0x1001).map(x => x.values)).toEqual([[5], [5]]);
    expect(e.setSplit(k, 5)).toEqual([]);
    // the border's keeps the number's high bits
    expect(e.setSplit(R.splits.findIndex(x => x.reg === 0), 3)).toEqual([{ what: 'mem', addr: 0x1009, value: 0xf3 }]);
    // one whose value is not a number of the code is not changed
    expect(e.setSplit(R.splits.findIndex(x => x.at === 0x1010), 3)).toEqual([]);
    expect(e.undo()).toEqual([{ what: 'mem', addr: 0x1009, value: 0xf7 }]);
    expect(e.undo()).toEqual([{ what: 'mem', addr: 0x1001, value: 0x02 }]);
    expect([screenDocColourAt(d, 1, 60), screenDocColourAt(d, 2, 60), screenDocColourAt(d, 0, 60)]).toEqual([2, 2, 7]);
    expect(e.redo()).toEqual([{ what: 'mem', addr: 0x1001, value: 0x05 }]);
    // a copy shares nothing
    const c = copyScreenDoc(d);
    c.raster!.lines[60 * 5 + 1] = 0; c.raster!.splits[0].values[0] = 0;
    expect([screenDocColourAt(d, 1, 60), R.splits[0].values[0]]).toEqual([5, 7]);
  });
});

describe('the screen of a run in memory', () => {
  it('is read and written through the run\'s screen', () => {
    const c = checkAsm({ 'main.asm': 'BasicUpstart2(start)\nstart:\n  lda #1\n  sta $0400\n  rts\n' }, 'main.asm', 'kickass');
    const m = asmMachine(c, 'kickass');
    const s = machineScreen(m);
    expect([s.codesAt, s.colorsAt, s.bitmap, s.doc.codes[0], s.doc.border]).toEqual([0x0400, 0xd800, false, 0x20, 14]);
    machineScreenWrite(m, [{ what: 'code', i: 41, value: 8 }, { what: 'color', i: 41, value: 1 }, { what: 'border', value: 0 }, { what: 'background', value: 2 }]);
    const t = m.screen.state();
    expect([t.codes[41], t.colors[41], t.border, t.background]).toEqual([8, 1, 0, 2]);
    expect(screenDocOf(t).codes[41]).toBe(8);
  });
});

describe.skipIf(!roms)('the screen of a whole C64', () => {
  /** a program that puts the screen at $3c00 and then has the RAM under the I/O banked in */
  const SRC = `BasicUpstart2(start)
start:
  sei
  lda #$f4
  sta $d018
  lda #$5b
  sta $d011
  lda #$34
  sta $01
!loop:
  jmp !loop-
`;
  it('is read where the VIC has it and written whatever is banked in', () => {
    const c = checkAsm({ 'main.asm': SRC }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * 2, null);
    expect(m.peek(1) & 7).toBe(4);
    const s = machineScreen(m);
    expect([s.codesAt, s.colorsAt, s.doc.mode, s.bitmap]).toEqual([0x3c00, 0xd800, 'ecm', false]);
    const under = [m.m.ram[0xd802], m.m.ram[0xd020]];
    const writes: ScreenDocWrite[] = [{ what: 'code', i: 2, value: 0x53 }, { what: 'color', i: 2, value: 5 }, { what: 'border', value: 7 }, { what: 'background', value: 9 }];
    machineScreenWrite(m, writes);
    expect([m.m.ram[0x3c02], m.m.color[2], m.m.vic.regs[0x20] & 15, m.m.vic.regs[0x21] & 15]).toEqual([0x53, 5, 7, 9]);
    // (the RAM under the I/O is as it was: the writes went to the I/O itself)
    expect([m.m.ram[0xd802], m.m.ram[0xd020]]).toEqual(under);
    const now = machineScreen(m).doc;
    expect([now.codes[2], now.colors[2], now.border, now.background]).toEqual([0x53, 5, 7, 9]);
    // the picture has the border's new colour once the VIC has drawn a frame with it
    m.runFor(FRAME_CYCLES * 2, null);
    expect(m.picture().pixels[0]).toBe(7);
  });
  /** a split screen: the background and background 1 red from raster line 100, the background from a table and
   *  background 2 yellow from line 180, the border never written in the frame */
  const SPLIT = `BasicUpstart2(start)
start:
  sei
  lda #$d8
  sta $d016
top:
  lda #100
!w: cmp $d012
  bne !w-
  lda #$02
  sta $d021
  sta $d022
  lda #180
!w: cmp $d012
  bne !w-
  lda tbl
  sta $d021
  ldx #$07
  stx $d023
  jmp top
tbl: .byte 5
`;
  it('has the colours the program writes during the frame by raster line, and changes a split\'s colour in the code\'s number', () => {
    const c = checkAsm({ 'main.asm': SPLIT }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * 4, null);
    const s = machineScreen(m), R = s.doc.raster!;
    expect(s.doc.mode).toBe('mc');
    expect(R.first).toBe(51);
    expect(R.driven).toEqual([false, true, true, true, false]);
    expect(R.splits.map(x => [x.reg, x.ins, x.first, x.values, x.imm != null])).toEqual([
      [1, 'sta $d021', 100, [2], true], [2, 'sta $d022', 100, [2], true], [1, 'sta $d021', 180, [5], false], [3, 'stx $d023', 180, [7], true],
    ]);
    // the top of the screen is as the frame before left it: the table's green; red from line 101 (the write on line 100
    // is past the line's middle or not: one line either way), green again from 181
    expect([60, 99, 102, 179, 182].map(L => screenDocColourAt(s.doc, 1, L))).toEqual([5, 5, 2, 2, 5]);
    expect([99, 102].map(L => screenDocColourAt(s.doc, 2, L))).toEqual([2, 2]);
    // the split's red made cyan: the number of the lda, in the machine's RAM; the program draws it so from then on
    const e = new ScreenDocEdit(s.doc), k = R.splits.findIndex(x => x.reg === 1 && x.first === 100);
    const w = e.setSplit(k, 3);
    expect(w).toEqual([{ what: 'mem', addr: R.splits[k].imm, value: 0x03 }]);
    machineScreenWrite(m, w);
    expect(m.m.ram[R.splits[k].imm!]).toBe(3);
    // background 3, which the program never writes, set in the register
    machineScreenWrite(m, e.setBg(2, 11));
    expect(m.m.vic.regs[0x24] & 15).toBe(11);
    m.runFor(FRAME_CYCLES * 3, null);
    const now = machineScreen(m).doc;
    expect([102, 179].map(L => screenDocColourAt(now, 1, L))).toEqual([3, 3]);
    expect(screenDocColourAt(now, 2, 102)).toBe(3);
    expect(now.bg[2]).toBe(11);
    // the picture the editor draws is the editor's own guess of the same frame
    expect([102, 179].map(L => screenDocColourAt(s.doc, 1, L))).toEqual([3, 3]);
  });
});
