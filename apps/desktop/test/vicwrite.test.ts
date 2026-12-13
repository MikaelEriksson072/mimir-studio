/* A write to the VIC in words, the tag of a dot on the C64 screen (spec 10.7, Registerskrivningar på bilden). */
import { describe, expect, it } from 'vitest';
import { VIC_BANK, type VicWriteMark } from '@mimir/core';
import { writeParts } from '../src/lib/vicwrite';

const mark = (o: Partial<VicWriteMark>): VicWriteMark => ({ line: 225, cycle: 62, reg: 0x20, value: 0, at: 0x0810, ins: 'sta $d020', before: false, ...o });

describe('writeParts', () => {
  it('says a VIC register: its value, what it is, where the beam was, the instruction', () => {
    expect(writeParts(mark({}), 'main.asm line 4', true)).toEqual(['$D020 = $00', 'Border colour', 'line 225, cycle 62', 'sta $d020 at $0810 (main.asm line 4)', 'Click: show it in the code']);
    expect(writeParts(mark({ reg: 0x19, value: 0x02, first: 0x01, ins: 'asl $d019', before: true }), null, false)).toEqual(['$D019 = $02', 'Interrupt status', 'line 225, cycle 62 (the frame before)', 'asl $d019 at $0810', '$01 written back a cycle before (a read-modify-write)']);
  });

  it('says a write to CIA 2 by the byte written there and the VIC\'s bank it gives (the mark\'s value), not 3 less it', () => {
    // lda #$96 / sta $dd00: bits 0-1 %10, bank 1 at $4000
    expect(writeParts(mark({ reg: VIC_BANK, value: 1, port: { reg: 0, value: 0x96 }, ins: 'sta $dd00' }), null, false).slice(0, 2)).toEqual(['$DD00 = $96', 'the VIC\'s bank 1 ($4000-$7FFF)']);
    // (the direction: $DD02)
    expect(writeParts(mark({ reg: VIC_BANK, value: 0, port: { reg: 2, value: 0x3f }, ins: 'sta $dd02' }), null, false).slice(0, 2)).toEqual(['$DD02 = $3F', 'the VIC\'s bank 0 ($0000-$3FFF)']);
    // (a read-modify-write: the byte written back is the CIA's, not the bank before)
    expect(writeParts(mark({ reg: VIC_BANK, value: 2, first: 3, port: { reg: 0, value: 0x95, first: 0x94 }, ins: 'inc $dd00' }), null, false)).toEqual(['$DD00 = $95', 'the VIC\'s bank 2 ($8000-$BFFF)', 'line 225, cycle 62', 'inc $dd00 at $0810', '$94 written back a cycle before (a read-modify-write)']);
    // (one kept without the byte: the bank only)
    expect(writeParts(mark({ reg: VIC_BANK, value: 3, ins: 'sta $dd00' }), null, false).slice(0, 2)).toEqual(['$DD00', 'the VIC\'s bank 3 ($C000-$FFFF)']);
  });
});
