/* The C64 screen editor's document (screen-doc.ts, spec 10.9): how a screen is drawn, the steps that change it and
 * are taken back, its bytes and its source, a screen of an Assembler project's source read and written back, and the
 * screen of a debugged machine read and written. */
import { describe, expect, it } from 'vitest';
import { AsmC64, asmBlockMarks, asmConstEdit, asmMachine, asmScreenAt, asmScreenBlocks, asmWriteBytes, checkAsm, copyScreenDoc, FRAME_CYCLES, machineScreen, machineScreenWrite, screenDoc, screenDocBox, screenDocBytes, screenDocCell, screenDocChanges, screenDocChars, screenDocClip, ScreenDocEdit, screenDocFlood, screenDocFromBytes, screenDocLine, screenDocOf, screenDocPaste, screenDocPixels, screenDocRect, screenDocSource, screenDocTyped, type ScreenDocWrite } from '../src/index';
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
});
