/* What each instruction does and which flags it changes (cpu/instructions.ts, spec 7.2): the hover on an instruction. */
import { describe, expect, it } from 'vitest';
import { flagStrip, instructionCycles, instructionText, mnemonicInfo, OPC, opcodeInfo, operandMode, undocumentedOpcode } from '../src';

describe('the instructions', () => {
  it('are each described: the documented ones with how each flag changes, the undocumented as undocumented.ts has them', () => {
    for (const o of OPC) {
      const i = opcodeInfo(o.op);
      expect(i.mn).toBe(o.mn);
      expect(i.undocumented, `$${o.op.toString(16)}`).toBe(o.ill);
      expect(i.does.length).toBeGreaterThan(8);
      expect(i.bytes).toBe(o.len);
      expect(i.flags.every(f => f.how.length > 3), o.mn).toBe(true);
      if (o.ill) expect(i.flags.map(f => f.flag).filter(f => f !== 'V')).toEqual(undocumentedOpcode(o.op)!.flags.filter(f => f !== 'V'));
    }
  });

  it('say the flags of the common ones as the 6510 changes them', () => {
    const flags = (mn: string) => mnemonicInfo(mn)!.flags.map(f => f.flag).join('');
    expect(flags('LDA')).toBe('NZ');
    expect(flags('ADC')).toBe('NVZC');
    expect(flags('SBC')).toBe('NVZC');
    expect(flags('CMP')).toBe('NZC');
    expect(flags('BIT')).toBe('NVZ');
    expect(flags('ASL')).toBe('NZC');
    expect(flags('STA')).toBe('');
    expect(flags('TXS')).toBe('');
    expect(flags('TSX')).toBe('NZ');
    expect(flags('PLP')).toBe('NVDIZC');
    expect(flags('RTI')).toBe('NVDIZC');
    expect(flags('BRK')).toBe('BI');
    expect(flags('SEI')).toBe('I');
    expect(flags('BNE')).toBe('');
    expect(mnemonicInfo('BNE')!.reads).toEqual(['Z']);
    expect(mnemonicInfo('ADC')!.reads).toEqual(['C', 'D']);
    expect(mnemonicInfo('BIT')!.flags.find(f => f.flag === 'V')!.how).toBe('bit 6 of the memory');
    expect(flagStrip(mnemonicInfo('ADC')!)).toBe('NV····ZC');
    expect(flagStrip(mnemonicInfo('STA')!)).toBe('········');
  });

  it('write a tooltip: the name, the opcode and mode, what it does, the flags and how, the bytes and cycles', () => {
    expect(instructionText(opcodeInfo(0xbd))).toBe([
      'lda ($bd, absolute,x) - load A',
      'Loads A with the value.',
      'A = M',
      'Flags: N bit 7 of the result; Z set when the result is 0',
      '3 bytes, cycles 4, 5 when the index crosses a page',
    ].join('\n'));
    expect(instructionText(opcodeInfo(0x8d))).toContain('Flags: none change');
    expect(instructionText(opcodeInfo(0xd0))).toContain('Reads: Z');
    expect(instructionText(opcodeInfo(0xd0))).toContain('cycles 2, 3 when it branches, 4 when into another page');
    // jmp (ind) with its page bug, jmp abs without
    expect(instructionText(opcodeInfo(0x6c))).toContain('takes the high byte of the address from $xx00');
    expect(instructionText(opcodeInfo(0x4c))).not.toContain('$xx00');
    // by the mnemonic alone: no opcode, mode, bytes or cycles
    expect(instructionText(mnemonicInfo('lda')!).split('\n')[0]).toBe('lda - load A');
    expect(instructionText(mnemonicInfo('lda')!)).not.toContain('cycles');
  });

  it('write an undocumented one with what undocumented.ts says, the opcode exactly', () => {
    const t = instructionText(opcodeInfo(0xc7));
    expect(t.split('\n')[0]).toBe('dcp ($c7, zero page) - undocumented opcode, also called dcm');
    expect(t).toContain('Decrements the memory (DEC), then compares A with it (CMP).');
    expect(t).toContain('Flags: N bit 7 of A - M; Z set when A = M (the memory after the decrement); C set when A >= M (unsigned)');
    expect(opcodeInfo(0x6b).flags.map(f => `${f.flag} ${f.how}`)).toEqual(['N the carry before the rotate', 'V bit 6 XOR bit 5 of the result', 'Z set when the result is 0', 'C bit 6 of the result']);
    expect(t).toContain('2 bytes, cycles 5');
    expect(instructionText(opcodeInfo(0xab))).toContain('Unstable: the constant c');
    expect(instructionText(opcodeInfo(0x02))).toContain('cycles none: the CPU stops');
    expect(opcodeInfo(0x67).reads).toEqual(['C', 'D']);
  });

  it('take the cycles a branch or an index really takes', () => {
    const mem = new Uint8Array(0x10000);
    mem.set([0xd0, 0x7f], 0x10f0); // bne to $1171: another page
    expect(instructionText(opcodeInfo(0xd0, instructionCycles(mem, 0x10f0)))).toContain('cycles 2, 4 when it branches (into another page)');
    mem.set([0xd0, 0x02], 0x1000); // bne to $1004: the same page
    expect(instructionText(opcodeInfo(0xd0, instructionCycles(mem, 0x1000))).split('\n')).toContain('2 bytes, cycles 2, 3 when it branches');
    mem.set([0xbd, 0x00, 0x20], 0x2000); // lda $2000,x: cannot cross
    expect(instructionText(opcodeInfo(0xbd, instructionCycles(mem, 0x2000)))).toContain('cycles 4\n'.trim());
    expect(instructionText(opcodeInfo(0xbd, instructionCycles(mem, 0x2000)))).not.toContain('crosses');
  });

  it('read an operand\'s addressing mode as the assemblers do', () => {
    const names = new Map([['ptr', 0xfb], ['screen', 0x0400]]);
    const v = (n: string) => names.get(n);
    expect(operandMode('lda', '#$00')).toBe('imm');
    expect(operandMode('lda', '($fb),y')).toBe('izy');
    expect(operandMode('lda', '(ptr,x)', 'kickass', v)).toBe('izx');
    expect(operandMode('jmp', '($0314)')).toBe('ind');
    expect(operandMode('jmp', 'start')).toBe('abs');
    expect(operandMode('lsr', '')).toBe('acc');
    expect(operandMode('lsr', 'a')).toBe('acc');
    expect(operandMode('rts', '  // back')).toBe('imp');
    expect(operandMode('bne', 'loop')).toBe('rel');
    expect(operandMode('lda', '$fb')).toBe('zp');
    expect(operandMode('lda', '$d020')).toBe('abs');
    expect(operandMode('lda', 'ptr', 'kickass', v)).toBe('zp');
    expect(operandMode('sta', 'screen,x', 'kickass', v)).toBe('abx');
    expect(operandMode('lda', 'ptr,y', 'kickass', v)).toBe('aby'); // lda has no zero page,y
    expect(operandMode('ldx', 'ptr,y', 'kickass', v)).toBe('zpy');
    expect(operandMode('lda', 'unknown')).toBeNull();
    expect(operandMode('lda.abs', '$fb')).toBe('abs');
    expect(operandMode('lda', '@w $fb', '64tass')).toBe('abs');
    expect(operandMode('lda', '<screen')).toBe('zp');
    // 64tass's names: isb is ISC
    expect(operandMode('isb', '$fb,x', '64tass')).toBe('zpx');
    expect(mnemonicInfo('isb', '64tass', 'zpx')!.op).toBe(0xf7);
    expect(mnemonicInfo('lax', 'kickass', 'imm')!.op).toBe(0xab);
    expect(mnemonicInfo('lax')!.op).toBeNull();
    expect(mnemonicInfo('lax')!.unstable).toBeNull();
    expect(mnemonicInfo('nothing')).toBeNull();
  });
});
