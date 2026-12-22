import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { findC64Roms } from '../src/node';
import { assemble, assembleTass, DebugNames, disassembleBytes, liveLines, liveSource, namesWith, usedName } from '../src';

const roms = findC64Roms();

const sta = (a: number) => [0x8d, a & 255, a >> 8];
const text = (names: DebugNames, bytes: number[], at = 0x1000) => disassembleBytes(bytes, at, names).map(l => l.text);

describe('the names a debugger shows', () => {
  const names = new DebugNames([[0x1000, 'start'], [0x07fa, 'ship_ptr']]);

  it('names every byte of the vectors, the sprite pointers, the screens and the mirrors', () => {
    expect(text(names, [0xfffe, 0xffff, 0xfffa, 0xfffb, 0x0315, 0x0319].flatMap(sta)))
      .toEqual(['IRQ_VECTOR', 'IRQ_VECTOR+1', 'NMI_VECTOR', 'NMI_VECTOR+1', 'CINV+1', 'NMINV+1'].map(n => `sta ${n}`));
    expect(text(names, [0x07f8, 0x07f9, 0x07fa, 0x07ff].flatMap(sta)))
      .toEqual(['sta SPRITE_PTRS', 'sta SPRITE_PTRS+1', 'sta ship_ptr', 'sta SPRITE_PTRS+7']);
    expect(text(names, [0x0400, 0xd800, 0xd829, 0xd060].flatMap(sta)))
      .toEqual(['sta SCREEN_RAM', 'sta COLOR_RAM', 'sta COLOR_RAM+1*40+1', 'sta VIC_BORDER_COLOR+$40']);
    // every register of the VIC-II has one, and what is no register none
    for (let a = 0xd000; a <= 0xd02e; a++) expect(names.used(a), a.toString(16)).toMatch(/^VIC_/);
    expect(names.used(0xd02f)).toBeUndefined();
  });

  it('leaves the program\'s own memory and the places code goes to alone', () => {
    const own = new DebugNames([], () => true);
    expect(own.used(0x0428)).toBeUndefined();
    expect(own.used(0x07f9)).toBe('SPRITE_PTRS+1');
    expect(text(names, [0x20, 0x28, 0x04, 0x4c, 0x00, 0x10])).toEqual(['jsr $0428', 'jmp start']);
    // (a line of code there has no name of its own)
    expect(names.get(0xffff)).toBeUndefined();
  });

  it('is written so in the live code saved as source, which builds to the same bytes', () => {
    const code = [...sta(0xfffe), ...sta(0xffff), ...sta(0xfffb), ...sta(0x07f9), ...sta(0x0428), 0x60];
    const lines = liveLines(a => code[a - 0x1000] ?? 0, null, 0x1000, 0x1000, 0x1000 + code.length, names);
    for (const lang of ['kickass', '64tass'] as const) {
      const src = liveSource(lines, { origin: true, names, lang }), t = src.join('\n');
      for (const n of ['IRQ_VECTOR+1', 'NMI_VECTOR+1', 'SPRITE_PTRS+1', '$0428']) expect(t).toContain(`sta ${n}`);
      const r = lang === '64tass' ? assembleTass({ 'a.asm': t }, 'a.asm') : assemble({ 'a.asm': t }, 'a.asm');
      expect([...r.mem.slice(0x1000, 0x1000 + code.length)]).toEqual(code);
    }
  });
});

describe('the sprite pointers of a screen elsewhere', () => {
  it('are named by the screens given, the first by its address', () => {
    const names = new DebugNames([[0x43f8, 'ptrs']]);
    expect(names.onScreens([0x0400])).toBe(names);
    const v = names.onScreens([0x0400, 0x0c00, 0x4000, 0xfc00]);
    expect(names.onScreens([0x0400, 0x0c00, 0x4000, 0xfc00])).toBe(v);
    expect(text(v, [0x0ff7, 0x0ff8, 0x0ff9, 0x0fff, 0x1000, 0x07f9, 0x43f8, 0x43ff].flatMap(sta), 0x2000))
      .toEqual(['$0ff7', 'SPRITE_PTRS_0ff8', 'SPRITE_PTRS_0ff8+1', 'SPRITE_PTRS_0ff8+7', '$1000', 'SPRITE_PTRS+1', 'ptrs', 'ptrs+7'].map(n => `sta ${n}`));
    // (the last of a screen at $fc00 are the CPU's vectors: they keep those names)
    expect([0xfff8, 0xfff9, 0xfffa, 0xffff].map(a => v.used(a))).toEqual(['SPRITE_PTRS_fff8', 'SPRITE_PTRS_fff8+1', 'NMI_VECTOR', 'IRQ_VECTOR+1']);
    expect(names.used(0x0ff9)).toBeUndefined();
    // a script's labels over them: still the debugger's names
    const w = namesWith(v, new Map([[0x3000, 'mine']]));
    expect([0x3000, 0x0ff9, 0xffff].map(a => usedName(w, a))).toEqual(['mine', 'SPRITE_PTRS_0ff8+1', 'IRQ_VECTOR+1']);
    const code = sta(0x0ff9), lines = liveLines(a => code[a - 0x2000] ?? 0, null, 0x2000, 0x2000, 0x2003, v);
    const src = liveSource(lines, { origin: true, names: v });
    expect(src).toContain('        sta SPRITE_PTRS_0ff8+1');
    expect([...assemble({ 'a.asm': src.join('\n') }, 'a.asm').mem.slice(0x2000, 0x2003)]).toEqual(code);
  });

  it.skipIf(!roms)('are those the whole C64 has shown: both screens of a split, and not one only written on the way', () => {
    // $d018 goes by way of the screen at $2000 in the border; $0c00 above line $90 and $4800 (bank 1) below it
    const c = checkAsm({ 'main.asm': `BasicUpstart2(start)
start: sei
loop:
!: lda $d012
   cmp #$10
   bne !-
   lda #$84
   sta $d018
   lda #$97
   sta $dd00
   lda #$34
   sta $d018
!: lda $d012
   cmp #$90
   bne !-
   lda #$96
   sta $dd00
   lda #$24
   sta $d018
   jmp loop
` }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.screensShown()).toEqual([0x0400]);
    m.runFor(FRAME_CYCLES * 5, null);
    const s = m.screensShown();
    expect(s).toEqual(expect.arrayContaining([0x0c00, 0x4800]));
    expect(s).not.toContain(0x2000);
  });
});
