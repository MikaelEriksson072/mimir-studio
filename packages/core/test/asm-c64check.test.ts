/* C64 checks of an Assembler project's program (spec 10.7): what the VIC and LOAD do with it that the assembler cannot
 * see. The program as an Assembler project's views take it (asmProgram), analysed as App analyses it. */
import { describe, expect, it } from 'vitest';
import { asmC64Notes } from '../src/asm-c64check';
import { asmBlockMarks } from '../src/asm-blocks';
import { asmProgram, checkAsm } from '../src/asm-project';
import { analyze } from '../src/analyze';
import { createProject } from '../src/project';

/** the notes of a Kick Assembler program, analysed as an Assembler project's */
function notes(src: string, cart?: Parameters<typeof asmC64Notes>[1]) {
  const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
  expect(c.problems).toEqual([]);
  const prog = asmProgram(c, 'main.asm', asmBlockMarks([{ path: 'main.asm', text: src }]).marks);
  const A = analyze({ ...createProject({ name: 'p', files: prog.files, settings: { deepAnalysis: false } }), overrides: prog.overrides, labels: prog.labels, entryPoint: prog.entryPoint });
  return asmC64Notes(A, cart);
}
const sprite = (at: string, mark = '// @block sprite') => `        * = ${at}\n${mark}\n        .fill 64, $ff\n// @end\n`;

describe('a program in a cartridge', () => {
  it('has no ROM over it and is not loaded; the VIC does not see its graphics', () => {
    const code = '* = $8000\nstart:  jmp more\n* = $a000\nmore:   inc $d020\n        jmp more\n';
    expect(notes(code).map(x => x.msg)).toEqual([expect.stringContaining('under the BASIC ROM')]);
    expect(notes(code, { rom: true, end: 0xc000 })).toEqual([]);
    const n = notes(`${code}${sprite('$9010')}`, { rom: true, end: 0xc000 });
    expect(n.map(x => [x.level, x.addr, x.msg])).toEqual([['info', 0x9010, 'Sprites at $9010-$904f are in the cartridge, which the VIC does not see: it shows them once the program has copied them to RAM']]);
  });
  it('that is copied to RAM is as another program there, without what LOAD does', () => {
    const code = 'BasicUpstart2(start)\nstart:  jmp more\n* = $a000\nmore:   inc $d020\n        jmp more\n';
    expect(notes(code, { rom: false, end: 0xa000 }).map(x => x.msg)).toEqual([expect.stringContaining('under the BASIC ROM')]);
    expect(notes(code, { rom: false, end: 0xc000 })).toEqual([]);
    expect(notes(`${code}${sprite('$4000')}`, { rom: false, end: null })).toHaveLength(2);
  });
});

describe('the C64 checks', () => {
  it('says nothing of a program the VIC and LOAD take as it is', () => {
    expect(notes(`BasicUpstart2(start)\nstart:  lda #$80\n        sta $07f8\n        rts\n${sprite('$2000')}`)).toEqual([]);
  });
  it('sees sprites outside the VIC bank the program shows, and under the character ROM', () => {
    const n = notes(`BasicUpstart2(start)\nstart:  rts\n${sprite('$4000')}${sprite('$1000')}`);
    expect(n.map(x => [x.level, x.addr])).toEqual([['warning', 0x1000], ['warning', 0x4000]]);
    expect(n[0].msg).toMatch(/character ROM at \$1000-\$1fff/);
    expect(n[1].msg).toMatch(/VIC bank 1 \(\$4000-\$7fff\), but the program shows bank 0/);
  });
  it('sees graphics that are not aligned', () => {
    const n = notes(`BasicUpstart2(start)\nstart:  rts\n${sprite('$2010')}`);
    expect(n).toHaveLength(1);
    expect(n[0].msg).toMatch(/not aligned: the VIC reads a sprite from a multiple of \$40/);
  });
  it('checks a screen only where the program points the screen matrix at it: else it is bytes the program copies', () => {
    const screen = (at: string) => `        * = ${at}\n// @block screen\ntitle:  .fill 1000, $20\n// @end\n`;
    // copied to $0400: not aligned, and nothing is said
    expect(notes(`BasicUpstart2(start)\nstart:  lda title\n        sta $0400\n        rts\n${screen('$2010')}`)).toEqual([]);
    // in another bank than the one shown, and never pointed at: nothing either
    expect(notes(`BasicUpstart2(start)\nstart:  rts\n${screen('$4800')}`)).toEqual([]);
    // where the matrix is in its bank ($0400 of it, as the C64 starts), in a bank the program does not show: said
    expect(notes(`BasicUpstart2(start)\nstart:  rts\n${screen('$4400')}`).map(x => x.msg)).toEqual([expect.stringMatching(/^A screen at \$4400-\$47e7 in VIC bank 1 .*but the program shows bank 0/)]);
    // $d018 = $84: the matrix at $2000, where the screen is not aligned
    const n = notes(`BasicUpstart2(start)\nstart:  lda #$84\n        sta $d018\n        rts\n${screen('$2010')}`);
    expect(n).toHaveLength(1);
    expect(n[0].msg).toMatch(/A screen at \$2010-\$23f7 is not aligned: the VIC reads a screen from a multiple of \$400/);
    // aligned there: nothing
    expect(notes(`BasicUpstart2(start)\nstart:  lda #$84\n        sta $d018\n        rts\n${screen('$2000')}`)).toEqual([]);
  });
  it('says what a sprite pointer shows that is not marked as sprites, or not loaded', () => {
    const n = notes(`BasicUpstart2(start)\nstart:  lda #$80\n        sta $07f8\n        lda #$81\n        sta $07f9\n        rts\n${sprite('$2000', '// (not marked)')}`);
    expect(n.map(x => [x.level, x.addr])).toEqual([['info', 0x2000], ['info', 0x2040]]);
    expect(n[0].msg).toMatch(/mark its bytes as sprites/);
    expect(n[1].msg).toMatch(/which the program does not load/);
  });
  it('sees bytes LOAD writes into the I/O registers, code under a ROM, and bytes over the KERNAL\'s work area', () => {
    const n = notes(`BasicUpstart2(start)\nstart:  jmp $e000\n        * = $d000\n        .byte 1\n        * = $e000\n        rts\n        * = $0340\n        .byte 2\n`);
    expect(n.map(x => [x.level, x.addr])).toEqual([['warning', 0xd000], ['warning', 0xe000], ['info', 0x0340]]);
    // a program that banks the ROM out runs its code there (one under BASIC: a file to $e000 has $d000-$dfff in it)
    const banked = notes(`BasicUpstart2(start)\nstart:  lda #$36\n        sta $01\n        jmp $a000\n        * = $a000\n        rts\n`);
    expect(banked).toEqual([]);
  });
});
