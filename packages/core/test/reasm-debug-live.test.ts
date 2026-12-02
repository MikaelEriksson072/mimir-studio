/* Where a debugger's run is shown when it leaves the listing (spec 13.2c): the instruction a copy was made from, or
 * the machine's memory as it is (code the program made, a part it loaded, also over its own bytes). */
import { describe, expect, it } from 'vitest';
import { analyze, asListed, copiedFrom, createProject, liveLines, reasmDebugProgram, reasmMachine, type ReasmDebugProgram } from '../src';
import { fromSource } from './helpers/programs';

/** 10 SYS2061: the routine copied to $0200 as it is and to $0300 with one byte changed, then run at $0200, which
 *  goes on to $0300 (a branch not taken, $fb being 0, makes the routine code in the listing) */
const MOVER = fromSource('mover.prg', `.pc = $0801
.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00
.pc = $080d
start:  lda $fb
        bne routine
        ldx #11
copy:   lda routine,x
        sta $0200,x
        sta $0300,x
        dex
        bpl copy
        lda #$42
        sta $0304
        jmp $0200
routine: inc $d020
        lda #$41
        sta $0400
        jmp $0300
        nop
`);
const ROUTINE = 0x0827;

const program = (): ReasmDebugProgram => {
  const r = reasmDebugProgram(analyze(createProject({ files: [MOVER] })), {});
  if ('problem' in r) throw new Error(r.problem);
  return r;
};

describe('where a run outside the listing is shown', () => {
  it('a copy of the files\' bytes is the instruction it was copied from', () => {
    const p = program(), m = reasmMachine(p), peek = (a: number) => m.peek(a);
    expect(p.check.ops[ROUTINE]).toBe(1);
    expect(m.runUntil(x => x.cpu.pc === 0x0200, 1000)).toBe('stopped');
    // $0200-$020b is the routine: each of its instructions is where the files have it
    expect(copiedFrom(p.check, peek, 0x0200)).toBe(ROUTINE);
    expect(copiedFrom(p.check, peek, 0x0203)).toBe(ROUTINE + 3);
    expect(copiedFrom(p.check, peek, 0x0208)).toBe(ROUTINE + 8);
    // the copy with a byte changed is no copy: too little of it is the files' on either side of the change
    expect(copiedFrom(p.check, peek, 0x0300)).toBeNull();
    expect(copiedFrom(p.check, peek, 0x0303)).toBeNull();
    expect(copiedFrom(p.check, peek, 0x0305)).toBeNull();
    // memory the program never wrote is none either
    expect(copiedFrom(p.check, peek, 0x4000)).toBeNull();
  });

  it('the listing\'s instruction is the one in memory until the program writes over it', () => {
    const p = program(), m = reasmMachine(p), peek = (a: number) => m.peek(a);
    expect(asListed(p.check, peek, 0x080d)).toBe(true);
    expect(asListed(p.check, peek, ROUTINE + 3)).toBe(true);
    // (the copy, read against where it was copied from)
    m.runUntil(x => x.cpu.pc === 0x0200, 1000);
    expect(asListed(p.check, peek, 0x0203, ROUTINE + 3)).toBe(true);
    expect(asListed(p.check, peek, 0x0303, ROUTINE + 3)).toBe(false);
    // an operand written over: the instruction is another now
    m.poke(ROUTINE + 4, 0x55);
    expect(asListed(p.check, peek, ROUTINE + 3)).toBe(false);
    expect(asListed(p.check, peek, ROUTINE)).toBe(true);
    // not the files' bytes at all
    expect(asListed(p.check, peek, 0x0200)).toBe(false);
  });

  it('memory read as code agrees with the instructions that ran', () => {
    const p = program(), m = reasmMachine(p), peek = (a: number) => m.peek(a);
    m.runUntil(x => x.cpu.pc === 0x0300, 1000);
    m.step(); m.step();
    expect(m.cpu.pc).toBe(0x0305);
    const lines = liveLines(peek, m.cover, m.cpu.pc, 0x0300, 0x030c);
    expect(lines.map(l => [l.a, l.text])).toEqual([[0x0300, 'inc $d020'], [0x0303, 'lda #$42'], [0x0305, 'sta $0400'], [0x0308, 'jmp $0300'], [0x030b, 'nop']]);
    expect(lines.map(l => l.ran)).toEqual([true, true, false, false, false]);
    expect(lines[1].bytes).toEqual([0xa9, 0x42]);
    // names for what the instructions use
    expect(liveLines(peek, m.cover, m.cpu.pc, 0x0305, 0x0308, new Map([[0x0400, 'screen']]))[0].text).toBe('sta screen');
    // started in the middle of an instruction: the bytes before the next one that ran (or the PC) are bytes
    const off = liveLines(peek, m.cover, m.cpu.pc, 0x0301, 0x0308);
    expect(off.map(l => [l.a, l.text, l.data])).toEqual([[0x0301, '.byte $20', true], [0x0302, '.byte $d0', true], [0x0303, 'lda #$42', false], [0x0305, 'sta $0400', false]]);
    // without what ran, only the PC is known to start an instruction
    const blind = liveLines(peek, null, 0x0303, 0x0301, 0x0305);
    expect(blind.map(l => l.text)).toEqual(['.byte $20', '.byte $d0', 'lda #$42']);
    // (an instruction that would run past the end is a byte)
    expect(liveLines(peek, null, 0x0300, 0x0300, 0x0302).map(l => l.text)).toEqual(['.byte $ee', '.byte $20']);
  });
});
