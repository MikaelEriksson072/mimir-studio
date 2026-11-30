/* The KERNAL's calls in the Assembler (spec 10.7, the KERNAL tab): the list, the lines that call one, with what it is
 * called with before it, and the names they use, which assemble in either language. */
import { describe, expect, it } from 'vitest';
import { asmCallLines, asmKernalHeader, asmKernalLabel, inJumpTable, kernalCalls } from '../src/asm-calls';
import { checkAsm } from '../src/asm-project';
import { hwRoutine } from '../src/c64/hwinfo';

const r = (a: number) => hwRoutine(a)!;

describe('the KERNAL\'s calls', () => {
  it('the jump table, all 39, then the routines programs call in the ROM; no interrupt entries', () => {
    const all = kernalCalls();
    expect(all.filter(inJumpTable)).toHaveLength(39);
    expect(all.slice(0, 3).map(x => x.name)).toEqual(['CINT', 'IOINIT', 'RAMTAS']);
    expect(all.filter(x => !inJumpTable(x)).map(x => x.name)).toEqual(['CLRSCR', 'HOME', 'IRQ_HANDLER', 'IRQ_EXIT', 'RESET', 'NMI_EXIT']);
    expect(all.some(x => x.name === 'IRQ_ENTRY' || x.name === 'NMI_ENTRY')).toBe(false);
  });
  it('the line that calls one: by its name or its address, jmp for one that does not return', () => {
    expect(asmCallLines(r(0xffd2), 'kickass', { name: true, regs: false })).toEqual(['        jsr CHROUT          // Write a character']);
    expect(asmCallLines(r(0xffd2), '64tass', { name: false, regs: false, indent: '    ' })).toEqual(['    jsr $ffd2           ; CHROUT: Write a character']);
    expect(asmCallLines(r(0xea31), 'kickass', { name: false, regs: false })[0]).toMatch(/^ {8}jmp \$ea31/);
  });
  it('with what it is called with before it, the routines to call first, and what it gives back after it', () => {
    expect(asmCallLines(r(0xffbd), 'kickass', { name: true, regs: true })).toEqual([
      '        lda #$00            // A: The name\'s length (0: no name)',
      '        ldx #<$0000         // X/Y: The name\'s address (PETSCII)',
      '        ldy #>$0000',
      '        jsr SETNAM          // Set the file name',
    ]);
    const load = asmCallLines(r(0xffd5), 'kickass', { name: true, regs: true });
    expect(load[0]).toBe('        // first: SETLFS, SETNAM');
    expect(load.at(-1)).toBe('        // back: X/Y The address after the last byte loaded; C Set: an error, its number in A');
    expect(asmCallLines(r(0xfff0), 'kickass', { name: true, regs: true })).toContain('        clc                 // C: Set: read where it is. Clear: move it (sec sets it)');
  });
  it('the names a file of them gives assemble with the calls, in either language', () => {
    for (const lang of ['kickass', '64tass'] as const) {
      const names = asmKernalHeader(lang) + [r(0xffbd), r(0xffd2)].map(x => asmKernalLabel(x, lang)).join('\n') + '\n';
      const main = [lang === '64tass' ? '* = $c000' : '* = $c000', ...asmCallLines(r(0xffbd), lang, { name: true, regs: true }), ...asmCallLines(r(0xffd2), lang, { name: true, regs: false }),
        lang === '64tass' ? '.include "kernal.asm"' : '#import "kernal.asm"', ''].join('\n');
      const c = checkAsm({ 'main.asm': main, 'kernal.asm': names }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      expect([...c.asm.mem.subarray(0xc000, 0xc00a)]).toEqual([0xa9, 0, 0xa2, 0, 0xa0, 0, 0x20, 0xbd, 0xff, 0x20]);
      expect(c.names.get('CHROUT')).toBe(0xffd2);
    }
  });
});
