import { describe, expect, it } from 'vitest';
import { analyze, asmPriorIns, callRegs, createProject, hwContext, hwInfo, hwMarkdown, hwRoutine, hwVector, listingPrior, parsePrg, regValue, render, SYM, type ListingLine } from '../src';

/** what the instructions before the last line of a Kick Assembler source give it (hwContext) */
const ctxOf = (src: string, names: Record<string, number> = {}) => {
  const lines = src.split('\n'), n = lines.length;
  const { before, storeTarget } = asmPriorIns(lines, n, 'kickass', x => names[x]);
  return hwContext({ mn: /^\s*(\w{3})/.exec(lines[n - 1])![1].toLowerCase(), before, target: storeTarget });
};

describe('the vectors', () => {
  it('the KERNAL\'s sixteen at $0314-$0333, each either byte, with where the KERNAL points them', () => {
    const names = [];
    for (let a = 0x0314; a <= 0x0332; a += 2) {
      const v = hwVector(a)!;
      expect(v.base).toBe(a);
      expect(hwVector(a + 1)!.base).toBe(a);
      names.push(v.name);
    }
    expect(names).toEqual(['CINV', 'CBINV', 'NMINV', 'IOPEN', 'ICLOSE', 'ICHKIN', 'ICKOUT', 'ICLRCH', 'IBASIN', 'IBSOUT', 'ISTOP', 'IGETIN', 'ICLALL', 'USRCMD', 'ILOAD', 'ISAVE']);
    expect(hwVector(0x0314)).toMatchObject({ title: 'IRQ vector', deflt: 0xea31, chip: 'KERNAL' });
    expect(hwVector(0x0326)).toMatchObject({ deflt: 0xf1ca });
    expect(hwVector(0x0326)!.desc).toContain('CHROUT (jsr $ffd2)');
    expect(hwVector(0x0334)).toBeNull();
    expect(hwVector(0x0313)).toBeNull();
  });

  it('the 6510\'s at $fffa-$ffff, and what a store to a vector writes', () => {
    expect(hwVector(0xfffe)).toMatchObject({ name: 'IRQ_VECTOR', deflt: 0xff48, chip: '6510' });
    expect(hwVector(0xffff)!.base).toBe(0xfffe);
    expect(hwVector(0xfffa)!.deflt).toBe(0xfe43);
    expect(hwVector(0xfffc)!.deflt).toBe(0xfce2);
    const md = hwMarkdown(hwInfo(0x0314)!, ctxOf('  sei\n  lda #<irq\n  sta $0314', { irq: 0x0834 })).join('\n');
    expect(md).toContain('**$0314 CINV · KERNAL IRQ vector**');
    expect(md).toContain('As the KERNAL sets it: $ea31.');
    expect(md).toContain('Written here: **$34 (#<irq), the low byte of the address**');
    const hi = hwMarkdown(hwInfo(0x0315)!, ctxOf('  lda #>irq\n  sta $0315', { irq: 0x0834 })).join('\n');
    expect(hi).toContain('**$0315 CINV+1 · KERNAL IRQ vector**');
    expect(hi).toContain('$08 (#>irq), the high byte');
  });
});

describe('the ROM routines', () => {
  it('every routine the hardware names call is known, with what it is called with', () => {
    for (const s of SYM.exact.values()) if (s.call) expect(hwRoutine(s.addr), s.name).toMatchObject({ name: s.name });
    expect(hwRoutine(0xffd2)).toMatchObject({ rom: 'KERNAL', via: 0x0326, inputs: [{ reg: 'A' }] });
    expect(hwRoutine(0xffd5)!.inputs.map(i => i.reg)).toEqual(['A', 'X/Y']);
    expect(hwRoutine(0xffd5)!.first).toBe('SETLFS, SETNAM');
    expect(hwRoutine(0xfff0)!.inputs.map(i => i.reg)).toEqual(['C', 'X', 'Y']);
    expect(hwRoutine(0xab1e)).toMatchObject({ rom: 'BASIC', inputs: [{ reg: 'A/Y' }] });
    expect(hwRoutine(0xffd3)).toBeNull();
    expect(hwInfo(0xd020)!.kind).toBe('register');
    expect(hwInfo(0xffd2)!.kind).toBe('routine');
    expect(hwInfo(0x0314)!.kind).toBe('vector');
  });

  it('the registers and the carry a call is made with', () => {
    expect(ctxOf('  lda #$41\n  jsr $ffd2').regs).toEqual({ a: 0x41, x: null, y: null, c: null });
    const nam = ctxOf('  lda #4\n  ldx #<name\n  ldy #>name\n  jsr $ffbd', { name: 0x1234 }).regs!;
    expect(nam).toEqual({ a: 4, x: 0x34, y: 0x12, c: null });
    expect(regValue('X/Y', nam)).toBe('$1234');
    expect(regValue('A', nam)).toBe('$04 (4)');
    expect(ctxOf('  clc\n  ldx #5\n  ldy #10\n  jsr $fff0').regs).toEqual({ a: null, x: 5, y: 10, c: 0 });
    expect(ctxOf('  sec\n  lda #1\n  jsr $fff0').regs!.c).toBe(1);
    // the carry changed between, a label on the call: not known
    expect(ctxOf('  sec\n  adc #1\n  jsr $fff0').regs!.c).toBeNull();
    expect(callRegs([{ mn: 'lda', mode: 'imm', imm: 1 }], true)).toEqual({ a: null, x: null, y: null, c: null });
    // a store has no call's registers, a call no store's value
    expect(ctxOf('  lda #1\n  sta $d020').regs).toBeNull();
    expect(ctxOf('  lda #1\n  jsr $ffd2').load).toBeNull();
  });

  it('the hover\'s Markdown for a call: what it is called with, the values here, what it gives back', () => {
    const md = hwMarkdown(hwInfo(0xffbd)!, ctxOf('  lda #4\n  ldx #<name\n  ldy #>name\n  jsr $ffbd', { name: 0x1234 })).join('\n');
    expect(md).toContain('**$ffbd SETNAM · KERNAL routine: set the file name**');
    expect(md).toContain('Call: jsr $ffbd');
    expect(md).toMatch(/\| A \| The name\\'s length|\| A \| The name's length/);
    expect(md).toMatch(/\| X\/Y \| .* \| \$1234 \|/);
    expect(md).toMatch(/\| A \| .* \| \$04 \(4\) \|/);
    const load = hwMarkdown(hwInfo(0xffd5)!).join('\n');
    expect(load).toContain('| Gives back | |');
    expect(load).toContain('Call first: SETLFS, SETNAM');
    expect(load).toContain('It goes through the vector at $0330 (ILOAD).');
    expect(load).not.toContain('Here');
    expect(hwMarkdown(hwInfo(0xff8a)!).join('\n')).toContain('_It takes nothing in its registers._');
  });

  it('in the listing: a program\'s jsr CHROUT after lda #$41 is called with A = $41', () => {
    const prg = Uint8Array.from([0x00, 0x10, 0xa9, 0x41, 0x20, 0xd2, 0xff, 0x60]);
    const p = createProject({ files: [parsePrg('call.prg', prg)] });
    p.entries = [0x1000];
    const R = render(analyze(p), p);
    const i = R.lines.findIndex(l => l.k === 'ins' && l.a === 0x1002);
    expect((R.lines[i] as Extract<ListingLine, { k: 'ins' }>).tok[0].sym?.name).toBe('CHROUT');
    expect(hwContext(listingPrior(R.lines, i)).regs).toEqual({ a: 0x41, x: null, y: null, c: null });
  });
});
