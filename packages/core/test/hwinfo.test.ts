import { describe, expect, it } from 'vitest';
import { analyze, asmPriorIns, callRegs, createProject, hwContext, hwHead, hwInfo, hwInfoAt, hwMarkdown, hwRoutine, hwVector, listingPrior, parsePrg, regValue, render, routineCall, SYM, type ListingLine } from '../src';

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

  it('how a routine is called: jsr, jmp for one that does not return, nothing for an interrupt\'s entry', () => {
    expect(routineCall(hwRoutine(0xffd2)!)).toBe('jsr $ffd2');
    expect(routineCall(hwRoutine(0xa474)!)).toBe('jmp $a474');
    expect(routineCall(hwRoutine(0xea81)!)).toBe('jmp $ea81');
    expect(routineCall(hwRoutine(0xff48)!)).toBeNull();
    expect(hwMarkdown(hwInfo(0xff48)!).join('\n')).not.toContain('Call:');
    expect(hwMarkdown(hwInfo(0xa474)!).join('\n')).toContain('Call: jmp $a474');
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

describe('BASIC', () => {
  it('its vectors: in RAM at $0300-$030b and $0311 as BASIC sets them, at $a000 and $a002 in its ROM', () => {
    const names = [];
    for (let a = 0x0300; a <= 0x030a; a += 2) { expect(hwVector(a + 1)!.base).toBe(a); names.push(hwVector(a)!.name); }
    expect(names).toEqual(['IERROR', 'IMAIN', 'ICRNCH', 'IQPLOP', 'IGONE', 'IEVAL']);
    // (the defaults INITV copies from $e447)
    expect([0x0300, 0x0302, 0x0304, 0x0306, 0x0308, 0x030a].map(a => hwVector(a)!.deflt)).toEqual([0xe38b, 0xa483, 0xa57c, 0xa71a, 0xa7e4, 0xae86]);
    expect(hwVector(0x0311)).toMatchObject({ name: 'USRADD', deflt: 0xb248, chip: 'BASIC' });
    expect(hwVector(0x030c)).toBeNull();
    expect(hwVector(0x0310)).toBeNull();
    expect(hwVector(0xa000)).toMatchObject({ name: 'BASIC_COLD', deflt: 0xe394 });
    expect(hwVector(0xa003)).toMatchObject({ name: 'BASIC_WARM', base: 0xa002, deflt: 0xe37b });
    expect(hwHead(hwInfo(0x0302)!).lines).toContain('As BASIC sets it: $a483.');
    expect(hwHead(hwInfo(0xa002)!).lines).toContain('In the BASIC ROM: $e37b.');
    expect(hwHead(hwInfo(0x0314)!).lines).toContain('As the KERNAL sets it: $ea31.');
    // the routines that go through them say so
    expect(hwHead(hwInfo(0xa437)!).lines).toContain('It goes through the vector at $0300 (IERROR).');
    expect(hwHead(hwInfo(0xa7ae)!).lines).toContain('It goes through the vector at $0308 (IGONE).');
  });

  it('its statements and functions at the addresses of the ROM\'s dispatch tables, its own code in the KERNAL ROM BASIC\'s', () => {
    const at: Record<string, number> = { END: 0xa831, FOR: 0xa742, NEXT: 0xad1e, 'INPUT#': 0xaba5, GOTO: 0xa8a0, RUN: 0xa871, POKE: 0xb824, SYS: 0xe12a, LOAD: 0xe168, CLR: 0xa65e, NEW: 0xa642, SGN: 0xbc39, RND: 0xe097, SIN: 0xe26b, ATN: 0xe30e, PEEK: 0xb80d, 'CHR$': 0xb6ec };
    for (const [name, a] of Object.entries(at)) expect(hwRoutine(a), name).toMatchObject({ name, rom: 'BASIC' });
    expect(hwRoutine(0xa871)!.title).toBe('The RUN statement');
    expect(hwRoutine(0xa871)!.inputs.map(i => i.reg)).toEqual(['TXTPTR', 'A']);
    expect(hwRoutine(0xe26b)).toMatchObject({ title: 'The SIN function', inputs: [{ reg: 'FAC' }], outputs: [{ reg: 'FAC' }] });
    expect(hwRoutine(0xe394)).toMatchObject({ name: 'COLDSTART', rom: 'BASIC' });
    expect(hwRoutine(0xffd5)).toMatchObject({ name: 'LOAD', rom: 'KERNAL' });
    expect(hwRoutine(0x0073)).toMatchObject({ name: 'CHRGET', rom: 'BASIC' });
    expect(hwRoutine(0xb391)!.inputs).toEqual([{ reg: 'Y/A', desc: expect.stringContaining('Y the low byte, A the high') }]);
    expect(hwRoutine(0xbddd)!.outputs[0]).toMatchObject({ reg: 'A/Y', desc: expect.stringContaining('$0100') });
    // the head: a title's first word in small letters, one in capitals as it is
    expect(hwHead(hwInfo(0xbddd)!).head).toBe('$bddd FOUT · BASIC routine: FAC to text');
    expect(hwHead(hwInfo(0xa474)!).head).toBe('$a474 READY · BASIC routine: BASIC\'s READY.');
    expect(hwHead(hwInfo(0xa871)!).head).toBe('$a871 RUN · BASIC routine: the RUN statement');
  });

  it('CHRGET in zero page only as a jsr\'s or a jmp\'s operand, the 6510\'s port only as an instruction\'s', () => {
    expect(hwInfoAt(0x73, 'jsr')).toMatchObject({ kind: 'routine', name: 'CHRGET' });
    expect(hwInfoAt(0x79, 'jmp')).toMatchObject({ name: 'CHRGOT' });
    expect(hwInfoAt(0x73, 'sta')).toBeNull();
    expect(hwInfoAt(0x73, null)).toBeNull();
    expect(hwInfoAt(0x01, 'sta')).toMatchObject({ kind: 'register' });
    expect(hwInfoAt(0x01, null)).toBeNull();
    expect(hwInfoAt(0xab1e, null)).toMatchObject({ name: 'STROUT' });
  });

  it('a call\'s registers in a pair of Y and A, and no value for FAC', () => {
    const md = hwMarkdown(hwInfo(0xb391)!, ctxOf('  ldy #<1000\n  lda #>1000\n  jsr $b391')).join('\n');
    expect(md).toContain('**$b391 GIVAYF · BASIC routine: a signed integer to FAC**');
    expect(md).toMatch(/\| Y\/A \| .* \| \$03e8 \|/);
    const r = { a: 4, x: null, y: null, c: null };
    expect(regValue('FAC', r)).toBe('');
    expect(regValue('$14/$15', r)).toBe('');
    expect(regValue('A', r)).toBe('$04 (4)');
    // a place in memory alone gives no Here column
    expect(hwMarkdown(hwInfo(0xe26b)!, ctxOf('  lda #1\n  jsr $e26b')).join('\n')).not.toContain('Here');
    const gb = hwMarkdown(hwInfo(0xa437)!, ctxOf('  ldx #11\n  jmp $a437')).join('\n');
    expect(gb).toContain('Call: jmp $a437');
    expect(gb).toMatch(/\| X \| The error: 1 TOO MANY FILES.* \| \$0b \(11\) \|/);
  });

  it('in the listing: jsr $b391, an address with no name, after ldy #$e8 / lda #$03', () => {
    const prg = Uint8Array.from([0x00, 0x10, 0xa0, 0xe8, 0xa9, 0x03, 0x20, 0x91, 0xb3, 0x60]);
    const p = createProject({ files: [parsePrg('basic.prg', prg)] });
    p.entries = [0x1000];
    const R = render(analyze(p), p);
    const i = R.lines.findIndex(l => l.k === 'ins' && l.a === 0x1004);
    const tok = (R.lines[i] as Extract<ListingLine, { k: 'ins' }>).tok;
    expect(tok.map(t => t.s).join('')).toBe('$b391');
    expect(hwContext(listingPrior(R.lines, i)).regs).toEqual({ a: 3, x: null, y: 0xe8, c: null });
  });
});
