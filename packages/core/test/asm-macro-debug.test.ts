/* A macro's own code in the Assembler's debugger (spec 10.7): each byte a macro writes knows the line of its body that
 * wrote it and the line that calls it (asmMacroAt), and a line of the body has the addresses of every call
 * (asmMacroAddrs: a breakpoint there). Kick Assembler and 64tass. */
import { describe, expect, it } from 'vitest';
import { asmLineAt, asmMacroAddrs, asmMacroAt, checkAsm } from '../src/asm-project';

describe('a macro\'s own code', () => {
  it('Kick Assembler: the body\'s line, its file and the macro, the call\'s line; a nested macro\'s innermost', () => {
    const c = checkAsm({
      'main.asm': ['#import "macros.asm"', 'BasicUpstart2(start)', 'start:', '  :SetBorder(2)', '  :Both(5)', '  rts', ''].join('\n'),
      'macros.asm': ['.macro SetBorder(c) {', '  lda #c', '  sta $d020', '}', '.macro Both(c) {', '  :SetBorder(c)', '  sta $d021', '}', ''].join('\n'),
    }, 'main.asm', 'kickass');
    expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
    const s = c.names.get('start')!;
    // the first call: lda #2 (2 bytes), sta $d020 (3)
    expect(asmMacroAt(c, s)).toEqual({ name: 'SetBorder()', file: 'macros.asm', line: 2, call: { file: 'main.asm', line: 4 } });
    expect(asmMacroAt(c, s + 2)).toEqual({ name: 'SetBorder()', file: 'macros.asm', line: 3, call: { file: 'main.asm', line: 4 } });
    // the line the debugger had: the call's
    expect(asmLineAt(c, s + 2)).toEqual({ file: 'main.asm', line: 4 });
    // Both(5) calls SetBorder: its bytes are SetBorder's lines, the call the outermost (line 5); its own sta $d021 Both's
    expect(asmMacroAt(c, s + 5)).toEqual({ name: 'SetBorder()', file: 'macros.asm', line: 2, call: { file: 'main.asm', line: 5 } });
    expect(asmMacroAt(c, s + 10)).toEqual({ name: 'Both()', file: 'macros.asm', line: 7, call: { file: 'main.asm', line: 5 } });
    // the rts no macro wrote
    expect(asmMacroAt(c, s + 13)).toBeNull();
    // a line of the body: in each call
    expect(asmMacroAddrs(c, 'macros.asm', 2)).toEqual([s, s + 5]);
    expect(asmMacroAddrs(c, 'macros.asm', 7)).toEqual([s + 10]);
  });

  it('64tass: a .macro\'s lines', () => {
    const c = checkAsm({
      'main.asm': ['* = $1000', 'setborder .macro', '        lda #\\1', '        sta $d020', '        .endm', 'start', '        #setborder 2', '        rts', ''].join('\n'),
    }, 'main.asm', '64tass');
    expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
    expect(asmMacroAt(c, 0x1000)).toMatchObject({ file: 'main.asm', line: 3, call: { file: 'main.asm', line: 7 } });
    expect(asmMacroAt(c, 0x1002)).toMatchObject({ line: 4 });
    expect(asmMacroAt(c, 0x1000)?.name).toMatch(/setborder/);
    expect(asmMacroAt(c, 0x1005)).toBeNull();
  });
});
