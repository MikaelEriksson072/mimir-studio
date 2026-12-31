/* Cycle timing the C64 shares with VICE 3.10 (x64sc), each case measured there with a test program: when the CPU
 * takes a raster IRQ, a CIA interrupt or an NMI, when a CIA timer started by a write begins to count, in which cycle an
 * indexed read across a page reads I/O, and which cycles the VIC takes from the CPU for badlines (also made or undone
 * in the middle of a line) and sprites. Demos time their raster code by them (The Wild Bunch corrects its IRQ jitter
 * with CIA timer A, and taken a few cycles early it branches past the end of its delay into a JAM). */
import { describe, expect, it } from 'vitest';
import { C64, Vic } from '../src/c64.ts';
import { ioState, ioSteps } from '../src/io.ts';
import { standInRoms } from '../src/standin.ts';
import { asm } from './asm.ts';

/** a C64 with RAM everywhere but I/O ($01 = $35), the code in place, the CPU at `pc` */
function machine(source: string, pc: number): C64 {
  const m = new C64(standInRoms());
  const code = asm(source);
  m.ram.set(code.prg.subarray(2), code.prg[0] | (code.prg[1] << 8));
  m.write(0, 0x2f); m.write(1, 0x35);
  m.cpu.pc = pc;
  return m;
}

/** run n instructions, taking IRQs and NMIs as the session does */
function run(m: C64, n: number): void {
  const cpu = m.cpu;
  for (let k = 0; k < n; k++) {
    const iWas = cpu.i;
    m.dmaWait();
    m.advance(cpu.step());
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }
}

describe('raster IRQs', () => {
  /** a chain of `instr` from $c000, the raster IRQ for line 100 with the CPU starting at `cycle` of line 99: the low
   *  byte of the address the IRQ interrupted */
  const interrupted = (instr: string, cycle: number, sprites = 0): number => {
    const m = machine(`
* = $c000
${Array(30).fill(instr).join('\n')}
       jmp *
* = $c100
irq:   pla
       pla
       sta $c200
       jmp *
* = $fffe
.word irq
`, 0xc000);
    m.vic.line = 99; m.vic.lineCycle = cycle; m.vic.compare = 100; m.vic.regs[0x1a] = 1;
    // (sprites: their DMA goes on in cycle 54 of line 99)
    if (sprites) { for (let i = 0; i < 8; i++) m.vic.write(1 + 2 * i, 99); m.vic.write(0x15, sprites); }
    m.cpu.i = 0; m.cpu.z = 0;
    run(m, 40);
    return m.ram[0xc200];
  };

  it('are taken after the instruction whose next to last cycle saw the line go low', () => {
    // the line starts in the first cycle of the second NOP: after it
    expect(interrupted('nop', 61)).toBe(0x02);
    // in the last cycle of the first NOP: not yet, after the second
    expect(interrupted('nop', 62)).toBe(0x02);
    // in the last cycle of the second: after the third
    expect(interrupted('nop', 60)).toBe(0x03);
  });

  it('wait one instruction more after a taken branch that stays in its page', () => {
    // BNE *+2, three cycles: the line starts in the second cycle of the first branch, which polls in it as a
    // two-cycle instruction does: after the second branch
    expect(interrupted('bne *+2', 62)).toBe(0x04);
  });

  it('wait one instruction more when such a branch is held by the VIC in its last cycle, having polled before it', () => {
    // all eight sprites: BA is low from cycle 54 of line 99 to cycle 9 of line 100, where the interrupt's line starts.
    // LDA $C000 from cycle 51 is held in its fourth cycle and polls while it waits: the interrupt comes after it
    expect(interrupted('lda $c000', 51, 0xff)).toBe(0x03);
    // BNE *+2 from cycle 52 is held in its third, and polled in its second (cycle 53): after the branch that follows
    expect(interrupted('bne *+2', 52, 0xff)).toBe(0x04);
    // held in its second cycle it polls there, when the wait is over: after itself
    expect(interrupted('bne *+2', 53, 0xff)).toBe(0x02);
  });

  it('come at once when the line the beam is on is written to $D012, or completed by bit 7 of $D011, once', () => {
    const m = machine(`
* = $c000
       lda #50
       sta $d012
       lda $d019
       sta $c200
       lda #$01
       sta $d019
       lda #50
       sta $d012
       lda $d019
       sta $c201
       jmp *
`, 0xc000);
    m.vic.line = 50; m.vic.lineCycle = 20; m.vic.compare = 200;
    run(m, 10);
    // the flag is raised by the write, and not again by the same line written again
    expect([m.ram[0xc200] & 1, m.ram[0xc201] & 1]).toEqual([1, 0]);
    // line 300: its low byte alone is not it, bit 7 of $D011 makes it
    const n = machine(`
* = $c000
       lda #$2c
       sta $d012
       lda $d019
       sta $c200
       lda #$9b
       sta $d011
       lda $d019
       sta $c201
       jmp *
`, 0xc000);
    n.vic.line = 300; n.vic.lineCycle = 20; n.vic.compare = 200;
    run(n, 8);
    expect([n.ram[0xc200] & 1, n.ram[0xc201] & 1]).toEqual([0, 1]);
  });

  /** `instr` from `cycle` of the line before `line`, whose raster IRQ is let through, then NOPs: the low byte of the
   *  address the IRQ returned to (0: none came), $D019's bit 0 in its routine, and A after the instruction */
  const acknowledged = (instr: string, line: number, cycle: number): number[] => {
    const m = machine(`
* = $c000
       lda #$01
       ${instr}
${Array(30).fill('nop').join('\n')}
       jmp *
* = $c100
irq:   sta $c202
       lda $d019
       sta $c201
       pla
       pla
       sta $c200
       jmp *
* = $fffe
.word irq
`, 0xc000);
    // (LDA # takes two cycles)
    m.vic.line = line ? line - 1 : 311; m.vic.lineCycle = cycle - 2; m.vic.compare = line; m.vic.regs[0x1a] = 1;
    m.cpu.i = 0;
    run(m, 25);
    return [m.ram[0xc200], m.ram[0xc201] & 1, m.ram[0xc202]];
  };

  it('are taken though the instruction acknowledges them, when they came two cycles before its end or more', () => {
    // STA $D019 writes in its fourth cycle. The line begins in that cycle: the flag is cleared, and no IRQ comes
    expect(acknowledged('sta $d019', 100, 60)[0]).toBe(0);
    // two cycles before the instruction's end the 6510 has seen the line low: it takes the IRQ,
    // whose routine finds the flag cleared
    expect(acknowledged('sta $d019', 100, 61).slice(0, 2)).toEqual([0x05, 0]);
    // in the cycle after the write: not acknowledged, and taken after the first NOP
    expect(acknowledged('sta $d019', 100, 59).slice(0, 2)).toEqual([0x06, 1]);
    // line 0 is compared in its second cycle
    expect(acknowledged('sta $d019', 0, 61)[0]).toBe(0);
    expect(acknowledged('sta $d019', 0, 62).slice(0, 2)).toEqual([0x05, 0]);
    // ASL reads in its fourth cycle and writes in its fifth and sixth: The Hat's (Fairlight and Genesis Project 2026)
    expect(acknowledged('asl $d019', 100, 60).slice(0, 2)).toEqual([0x05, 0]);
    expect(acknowledged('asl $d019', 0, 61).slice(0, 2)).toEqual([0x05, 0]);
    // (read before the line began, it writes the flag back as 0: not acknowledged)
    expect(acknowledged('asl $d019', 100, 59).slice(0, 2)).toEqual([0x05, 1]);
    // $D01A's bit cleared lets the line go the same way; the flag stays up
    expect(acknowledged('asl $d01a', 100, 60).slice(0, 2)).toEqual([0x05, 1]);
    expect(acknowledged('asl $d01a', 100, 58)[0]).toBe(0);
  });

  it('are seen by a read of $D019 in the line\'s first cycle, and a compare line written over in it has matched', () => {
    expect(acknowledged('lda $d019', 100, 60)[2] & 1).toBe(1);
    expect(acknowledged('lda $d019', 100, 59)[2] & 1).toBe(0);
    // STA $D012 with line 1: written in line 100's first cycle, and in the last of line 99
    expect(acknowledged('sta $d012', 100, 60).slice(0, 2)).toEqual([0x06, 1]);
    expect(acknowledged('sta $d012', 100, 59)[0]).toBe(0);
  });

  it('written for the line the beam is on are taken after the next instruction', () => {
    const m = machine(`
* = $c000
       lda #50
       sta $d012
       nop
       nop
       nop
       jmp *
* = $c100
irq:   pla
       pla
       sta $c200
       jmp *
* = $fffe
.word irq
`, 0xc000);
    m.vic.line = 50; m.vic.lineCycle = 20; m.vic.compare = 200; m.vic.regs[0x1a] = 1;
    m.cpu.i = 0;
    run(m, 12);
    expect(m.ram[0xc200]).toBe(0x06);
  });
});

describe('CIA interrupts', () => {
  /**
   * CIA 1's timer A (an IRQ) or CIA 2's (an NMI), one-shot from latch 4, 5 ... 11, started by STA $DC0E/$DD0E right
   * before a chain of `instr` (or, `enable`, run out first and let through by STA $DC0D/$DD0D before NOPs): for each
   * latch where the interrupt came, as the offset in the chain of the address it returned to. With a BASIC line
   * (SYS 49152) in front, the same program gave the same eight offsets in VICE 3.10 (x64sc) for each case below.
   */
  const offsets = (kind: 'irq' | 'nmi', instr: string, enable = false): number[] => {
    const cia = kind === 'irq' ? '$dc' : '$dd';
    const start = enable
      ? `       lda #$19
       sta ${cia}0e
${'       nop\n'.repeat(12)}       tsx
       stx savesp
       lda #$81
       ${kind === 'irq' ? 'cli' : 'nop'}
       sta ${cia}0d`
      : `       lda #$81
       sta ${cia}0d
       tsx
       stx savesp
       lda #$19
       ${kind === 'irq' ? 'cli' : 'nop'}
       sta ${cia}0e`;
    const m = machine(`
* = $c000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
       lda #$00
       sta $dc0e
       sta $dd0e
       lda #$35
       sta $01
       lda #$0b
       sta $d011
wait:  lda $d012
       cmp #$fa
       bne wait
       lda #<handler
       sta $fffa
       sta $fffe
       lda #>handler
       sta $fffb
       sta $ffff
       ldx #$00
loop:  stx cur
       lda #$7f
       sta ${cia}0d
       lda ${cia}0d
       txa
       clc
       adc #$04
       sta ${cia}04
       lda #$00
       sta ${cia}05
${start}
chain:
${`       ${instr}\n`.repeat(enable ? 8 : 24)}       jmp *
handler: tsx
       lda $0102,x
       sec
       sbc #<chain
       ldx cur
       sta $c800,x
       lda ${cia}0d
       ldx savesp
       txs
       ldx cur
       inx
       cpx #$08
       beq done
       jmp loop
done:  jmp done
cur:   .byte 0
savesp: .byte 0
`, 0xc000);
    // (the wait for line $fa takes about 6000 instructions; then it ends at done: jmp done)
    run(m, 20000);
    return [...m.ram.subarray(0xc800, 0xc808)];
  };

  it('are taken after the instruction that ends two cycles or more after the underflow, as raster IRQs', () => {
    // NOP: a timer that runs out in an instruction's last cycle waits for the next (one latch more, one NOP later)
    expect(offsets('irq', 'nop')).toEqual([4, 5, 5, 6, 6, 7, 7, 8]);
    expect(offsets('irq', 'bit $c700')).toEqual([6, 9, 9, 9, 9, 12, 12, 12]);
    // a taken branch that stays in its page: one cycle more
    expect(offsets('irq', 'bne *+2')).toEqual([6, 8, 8, 8, 10, 10, 10, 12]);
  });

  it('give NMIs the same timing: the 6510 takes the edge as it takes an IRQ', () => {
    // (Continuum, Triad 2014: its NMI handler jumps through CIA 1's timer B to code for the cycle it came in; an NMI
    // one cycle early read a value it has no code for)
    expect(offsets('nmi', 'nop')).toEqual([4, 5, 5, 6, 6, 7, 7, 8]);
    expect(offsets('nmi', 'inc $c700')).toEqual([6, 6, 6, 6, 6, 9, 9, 9]);
    expect(offsets('nmi', 'bne *+2')).toEqual([6, 8, 8, 8, 10, 10, 10, 12]);
  });

  it('let through by a write come after the next instruction: the write pulls the line low in its last cycle', () => {
    expect(offsets('irq', 'nop', true)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(offsets('nmi', 'nop', true)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  /**
   * Timer B counting timer A's underflows (latch 0, so it runs out with timer A's one underflow), its interrupt let
   * through, timer A one-shot from latch 4, 5 ... 11 started right before NOPs: the offset in them the interrupt
   * returned to. The same program gave the same in VICE 3.10.
   */
  const counted = (kind: 'irq' | 'nmi'): number[] => {
    const cia = kind === 'irq' ? '$dc' : '$dd';
    const m = machine(`
* = $c000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
       lda #$00
       sta $dc0e
       sta $dc0f
       sta $dd0e
       sta $dd0f
       lda $dc0d
       lda $dd0d
       lda #<handler
       sta $fffa
       sta $fffe
       lda #>handler
       sta $fffb
       sta $ffff
       ldx #$00
loop:  stx cur
       lda #$00
       sta ${cia}0e
       sta ${cia}0f
       lda #$7f
       sta ${cia}0d
       lda ${cia}0d
       txa
       clc
       adc #$04
       sta ${cia}04
       lda #$00
       sta ${cia}05
       sta ${cia}06
       sta ${cia}07
       lda #$82
       sta ${cia}0d
       lda #$51
       sta ${cia}0f
       tsx
       stx savesp
       ldx #$00
       lda #$19
       ${kind === 'irq' ? 'cli' : 'nop'}
       sta ${cia}0e
chain:
${'       nop\n'.repeat(24)}       jmp *
handler: tsx
       lda $0102,x
       sec
       sbc #<chain
       ldx cur
       sta $c800,x
       lda ${cia}0d
       ldx savesp
       txs
       ldx cur
       inx
       cpx #$08
       beq done
       jmp loop
done:  jmp done
cur:   .byte 0
savesp: .byte 0
`, 0xc000);
    run(m, 4000);
    return [...m.ram.subarray(0xc800, 0xc808)];
  };

  it('come a cycle later from timer B counting timer A\'s underflows: it sees each a cycle late', () => {
    // (Dame Kitty and the Mushrooms and SSDPCM1 Super play samples from such an NMI: two lines, 126 cycles, apart)
    expect(counted('nmi')).toEqual([5, 5, 6, 6, 7, 7, 8, 8]);
    expect(counted('irq')).toEqual([5, 5, 6, 6, 7, 7, 8, 8]);
  });
});

describe('CIA timers', () => {
  /** timer A from latch 6 started by STA $DC0E with `start`, read with LDA $DC04 4, 8 and 12 cycles after the write */
  const reads = (start: number): number[] => {
    const m = machine(`
* = $c000
       lda #$06
       sta $dc04
       lda #$00
       sta $dc05
       lda #${start}
       sta $dc0e
       lda $dc04
       ldx $dc04
       ldy $dc04
       sta $c100
       stx $c101
       sty $c102
       jmp *
`, 0xc000);
    run(m, 20);
    return [...m.ram.subarray(0xc100, 0xc103)];
  };

  it('started count from the third cycle after the write, and a forced load from the fourth', () => {
    // never 0: the latch shows for two cycles instead
    expect(reads(0x01)).toEqual([4, 6, 3]);
    expect(reads(0x11)).toEqual([5, 1, 4]);
  });

  /**
   * CIA 2's timer A one-shot from 562 (a tape loader's threshold, Firebird's), started by STA $DD0E #$19, then for k =
   * 558 ... 573 the code `after(k)` gives, which ends reading $DD0D: whether its underflow flag is up. The code starts
   * right after the write; delay(d) is d cycles. The same program (with the screen off and a BASIC line in front) gave
   * the same rows in VICE 3.10 (x64sc).
   */
  const delay = (d: number): string => (d % 2 ? '       bit $ea\n' : '') + '       nop\n'.repeat((d - (d % 2 ? 3 : 0)) / 2);
  const flags = (after: (k: number) => string): string => {
    let body = '';
    for (let i = 0; i < 16; i++) {
      body += `       lda #$32
       sta $dd04
       lda #$02
       sta $dd05
       lda #$00
       sta $dd0e
       lda $dd0d
       lda #$19
       sta $dd0e
${after(558 + i)}       and #$01
       sta $0340+${i}
`;
    }
    // (5 KB of code: from $2000)
    const m = machine(`
* = $2000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
${body}       jmp *
`, 0x2000);
    // (about 300 instructions each)
    run(m, 16 * 400);
    return [...m.ram.subarray(0x0340, 0x0350)].join('');
  };

  it('keep an underflow the old count reached up to two cycles after a write that loads them again, one after a stop', () => {
    // written again with `second` k cycles after the start (the STA's write), LDA $DD0D right after: loaded again 563
    // cycles after the start, or stopped 564 after it, the flag stays up
    const kept = (second: number) => flags(k => `${delay(k - 6)}       lda #$${second.toString(16)}\n       sta $dd0e\n       lda $dd0d\n`);
    expect(kept(0x19)).toBe('0000011111111111');
    expect(kept(0x08)).toBe('0000001111111111');
  });

  it('show an underflow to a read of the ICR up to the read\'s own cycle, and only to that read', () => {
    // LDA $DD0D reading k cycles after the start: from 565 on it sees the underflow
    expect(flags(k => `${delay(k - 4)}       lda $dd0d\n`)).toBe('0000000111111111');
    // and takes it: a second read 8 cycles later sees it only when it came after the first
    expect(flags(k => `${delay(k - 4)}       lda $dd0d\n       nop\n       nop\n       lda $dd0d\n`)).toBe('1111111000000000');
  });

  it('are read in the last cycle of an indexed read that crosses a page', () => {
    const m = machine(`
* = $c000
       ldx #$ff
       lda #$06
       sta $dc04
       lda #$00
       sta $dc05
       lda #$01
       sta $dc0e
       lda $db05,x
       sta $c100
       jmp *
`, 0xc000);
    run(m, 12);
    // five cycles after the write (four without the crossing)
    expect(m.ram[0xc100]).toBe(3);
  });

  /**
   * CIA 1's timer B counting timer A's underflows, from 7, timer A from `ta`: both loaded and started (STA $DC0F, then
   * STA $DC0E), and `reg` read with LDA d cycles after that, d = 2 ... `n` + 1 (hex digits). The same program (with the
   * screen off and a BASIC line in front) gave the same rows in VICE 3.10 (x64sc).
   */
  const cascade = (ta: number, reg: string, n: number): string => {
    let body = '';
    for (let i = 0; i < n; i++) {
      body += `       lda #$00
       sta $dc0e
       sta $dc0f
       lda #${ta}
       sta $dc04
       lda #$00
       sta $dc05
       lda #$07
       sta $dc06
       lda #$00
       sta $dc07
       lda $dc0d
       lda #$51
       sta $dc0f
       lda #$11
       sta $dc0e
${delay(i + 2)}       lda ${reg}
       sta $0340+${i}
`;
    }
    const m = machine(`
* = $2000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
${body}       jmp *
`, 0x2000);
    run(m, n * (24 + n));
    return [...m.ram.subarray(0x0340, 0x0340 + n)].map(v => v.toString(16)).join(' ');
  };
  const row = (...parts: [string, number][]): string => parts.flatMap(([v, k]) => Array<string>(k).fill(v)).join(' ');

  it('show timer B counting timer A\'s underflows one less from the second cycle after timer A reads its latch', () => {
    // (Next Level's greetings: the NMI's JMP ($DC05) takes timer B's low byte as the page of its routine, and an NMI
    // taken a cycle late is to get the next one, a routine three cycles shorter: with the count read as it was when
    // the JMP began, DEC $D011 came after the sprites' fetches and a bad line was lost, seven raster lines of idle
    // graphics across the scroll)
    // timer A from 20 reads its latch 19 and 20 cycles after the start; timer B one less from 21 on
    expect(cascade(20, '$dc04', 24).split(' ').slice(15).join(' ')).toBe('2 1 14 14 13 12 11 10 f');
    expect(cascade(20, '$dc06', 24).split(' ').slice(15).join(' ')).toBe('7 7 7 7 6 6 6 6 6');
    expect(cascade(20, '$dc06', 44)).toBe(row(['7', 19], ['6', 21], ['5', 4]));
  });

  it('show timer B\'s latch, loaded again from 0, a cycle before a count would show: 0 is read a cycle less', () => {
    expect(cascade(3, '$dc06', 40)).toBe(row(['7', 2], ['6', 4], ['5', 4], ['4', 4], ['3', 4], ['2', 4], ['1', 4], ['0', 3], ['7', 5], ['6', 4], ['5', 2]));
    expect(cascade(1, '$dc06', 20)).toBe(row(['6', 2], ['5', 2], ['4', 2], ['3', 2], ['2', 2], ['1', 2], ['0', 1], ['7', 3], ['6', 2], ['5', 2]));
  });

  it('never read 0 from a timer that counts the clock, also when it runs out more than once before the read', () => {
    expect(cascade(3, '$dc04', 12)).toBe('3 3 2 1 3 3 2 1 3 3 2 1');
    expect(cascade(1, '$dc04', 8)).toBe(row(['1', 8]));
  });

  it('show timer B running out on timer A\'s underflows to a read of the ICR the cycle after the underflow', () => {
    // (timer A's own flag from the start: it has run out before the first read; timer B's from the eighth underflow)
    expect(cascade(3, '$dc0d', 40)).toBe(row(['1', 29], ['3', 11]));
    expect(cascade(1, '$dc0d', 20)).toBe(row(['1', 13], ['3', 7]));
  });
});

describe('the VIC taking the bus', () => {
  /**
   * A cycle-exact raster sync (a double IRQ on lines $7e and $7f, stable in cycle 3 of line $80, as Continuum's), CIA 1
   * timer A started there, a delay of xi + 3 cycles (a CMP #$C9 slide entered xi bytes from its end), then `probe`,
   * which reads the timer: for xi = 0, 1 ... count-1 the cycles the CPU lost, as runs "from-to:cycles". With a BASIC
   * line (SYS 49152) in front, the same program gave the same runs in VICE 3.10 (x64sc) for every case below.
   */
  const lost = (count: number, setup: string, probe: string, restore = '', base = 13): string => {
    const code = asm(`
* = $c000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
       lda $dc0d
       lda $dd0d
       lda #$00
       sta $dc0e
       sta $dc0f
       sta $dd0e
       sta $d015
       sta $d017
       lda #$35
       sta $01
       lda #$1b
       sta $d011
${setup}
       lda #$ff
       sta $dc04
       sta $dc05
       lda #<irq1
       sta $fffe
       lda #>irq1
       sta $ffff
       lda #$01
       sta $d01a
       lda #$00
       sta xi
next:  sec
       lda #<slend
       sbc xi
       sta vec
       lda #>slend
       sbc #$00
       sta vec+1
       lda #$7e
       sta $d012
       lda #$00
       sta flag
       lda #$ff
       sta $d019
       cli
wt:    lda flag
       beq wt
       sei
       inc xi
       lda xi
       cmp #${count}
       bne next
done:  jmp done
irq1:  lda #<irq2
       sta $fffe
       lda #>irq2
       sta $ffff
       inc $d012
       inc $d019
       tsx
       cli
${'       nop\n'.repeat(14)}irq2:  txs
       lda #<irq1
       sta $fffe
       lda #>irq1
       sta $ffff
       ldx #$05
d1:    dex
       bne d1
       cmp ($00,x)
       lda $d012
       cmp $d012
       beq st
st:    lda #$11
       sta $dc0e
       lda #$00
       ldx #$00
       jmp (vec)
.fill ${count + 2}, $c9
slend: .byte $c5, $ea
${probe}
       ldx xi
       sta $c800,x
${restore}
       lda #$ff
       sta $d019
       lda #$01
       sta flag
       rti
xi:    .byte 0
flag:  .byte 0
vec:   .word 0
`);
    const m = new C64(standInRoms());
    m.ram.set(code.prg.subarray(2), 0xc000);
    m.write(0, 0x2f); m.write(1, 0x37);
    m.cpu.pc = 0xc000;
    for (let k = 0; k < 4_000_000 && m.cpu.pc !== code.labels.done; k++) run(m, 1);
    expect(m.cpu.pc).toBe(code.labels.done);
    const cycles = [...m.ram.subarray(0xc800, 0xc800 + count)].map((v, xi) => ((255 - v - base - xi) % 256 + 256) % 256);
    const runs: string[] = [];
    for (let i = 0; i < count;) {
      let j = i;
      while (j + 1 < count && cycles[j + 1] === cycles[i]) j++;
      runs.push(`${i === j ? i : `${i}-${j}`}:${cycles[i]}`);
      i = j + 1;
    }
    return runs.join(' ');
  };
  /** sprites `on` at Y `y` (and Y-expanded `expand`) */
  const sprites = (on: number, y: number, expand = 0) => `
       lda #${y}
${[1, 3, 5, 7, 9, 11, 13, 15].map(r => `       sta $d0${r.toString(16).padStart(2, '0')}`).join('\n')}
       lda #${expand}
       sta $d017
       lda #${on}
       sta $d015`;
  const read = '       lda $dc04';
  /** runs of one each, from `top` cycles down: "48:42 49:41 ..." */
  const fall = (from: number, top: number, n: number) => Array.from({ length: n }, (_, k) => `${from + k}:${top - k}`).join(' ');

  it('takes a badline that a $d011 write makes in the middle of the line: the CPU stops at its next read until cycle 54', () => {
    // (xi - 37 is the write's cycle in line $81) written in cycles 7-10, BA goes low in 11 and the read after it waits 43
    // cycles; written in 11-52, the read waits from the next cycle on, one cycle less each
    expect(lost(112, '', '       lda #$19\n       sta $d011\n' + read, '       lda #$1b\n       sta $d011', 19))
      .toBe(`0-43:0 44-47:43 ${fall(48, 42, 42)} 90-111:0`);
  });

  it('gives up a badline whose YSCROLL a write changes before cycle 11, and makes the next line one', () => {
    // (xi - 163 is the write's cycle in line $83, YSCROLL 3) written up to cycle 11, there is no badline; later the
    // badline holds the write back, and YSCROLL 4 written in line $84 makes that one a badline in the middle of the line
    expect(lost(240, '', '       lda #$1c\n       sta $d011\n' + read, '       lda #$1b\n       sta $d011', 19))
      .toBe(`0-174:0 175-189:43 190-193:86 ${fall(194, 85, 42)} 236-239:43`);
  });

  it('takes the cycles of each sprite fetch and the three before it', () => {
    expect(lost(64, '', read)).toBe('0-63:0');
    // sprite 0 fetches in cycles 57-58 of line $80 (BA from 54), sprite 3 in 0-1 of $81 (from 60), sprite 7 in 8-9
    expect(lost(64, sprites(0x01, 0x80), read)).toBe('0-29:0 30-63:5');
    expect(lost(64, sprites(0x08, 0x80), read)).toBe('0-35:0 36-63:5');
    expect(lost(64, sprites(0x80, 0x80), read)).toBe('0-43:0 44-63:5');
    expect(lost(64, sprites(0x05, 0x80), read)).toBe('0-29:0 30-63:9');
    expect(lost(64, sprites(0xff, 0x80), read)).toBe('0-29:0 30-63:19');
    // a write goes on while BA is low: STA's write in cycle 54 loses nothing, the LDA after it 18 cycles
    expect(lost(64, sprites(0xff, 0x80), '       sta $c900\n' + read, '', 17)).toBe('0-25:0 26-29:19 30:18 31-63:19');
  });

  it('fetches a sprite for 21 lines from the one its Y matches, 42 when it is Y-expanded', () => {
    expect(lost(64, sprites(0x80, 0x6c), read)).toBe('0-36:0 37-63:5');
    expect(lost(64, sprites(0x80, 0x6b), read)).toBe('0-63:0');
    expect(lost(64, sprites(0x80, 0x57, 0x80), read)).toBe('0-36:0 37-63:5');
    expect(lost(64, sprites(0x80, 0x56, 0x80), read)).toBe('0-63:0');
  });

  /** the lines at whose end sprite 0, at Y 100, has its DMA on (it fetches there), `poke` called before each cycle */
  const fetched = (expand: number, poke: (v: Vic, line: number, cycle: number) => void = () => {}): number[] => {
    const v = new C64(standInRoms()).vic;
    v.line = 99; v.lineCycle = 0;
    v.write(0x01, 100); v.write(0x17, expand); v.write(0x15, 1);
    const out: number[] = [];
    for (let k = 0; k < 63 * 120; k++) {
      poke(v, v.line, v.lineCycle);
      if (v.lineCycle === 62 && v.spriteState.on & 1) out.push(v.line);
      v.advance(1);
    }
    return out;
  };
  const span = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);

  it('goes on fetching a sprite while the program holds its rows with $D017 (stretched), as the VIC counts them', () => {
    expect(fetched(0)).toEqual(span(100, 21));
    expect(fetched(1)).toEqual(span(100, 42));
    // Y expansion off and on again after cycle 15 of lines 101-130: the flip-flop is clear at every cycle 15, so
    // MCBASE stays, and the 42 lines go on from 131
    expect(fetched(1, (v, line, cycle) => {
      if (line < 101 || line > 130) return;
      if (cycle === 20) v.write(0x17, 0); else if (cycle === 30) v.write(0x17, 1);
    })).toEqual(span(100, 72));
    // the write comes at the end of its instruction: one that starts in cycle 12 writes after the VIC's cycle 15
    expect(fetched(1, (v, line, cycle) => {
      if (line < 101 || line > 130) return;
      if (cycle === 12) v.write(0x17, 0, 3); else if (cycle === 30) v.write(0x17, 1);
    })).toEqual(span(100, 72));
  });

  it('makes MC of MC and MCBASE when Y expansion goes off in cycle 14 with the flip-flop clear (a sprite crunch)', () => {
    // line 101: MCBASE 0, MC 3, crunched to 1; from there 1, 4 ... 61, 0, 3 ... 63: 43 lines of fetches
    expect(fetched(1, (v, line, cycle) => { if (line === 101 && cycle === 14) v.write(0x17, 0); })).toEqual(span(100, 43));
    // a cycle earlier or later it only sets the flip-flop: 21 rows, the first taking two lines
    expect(fetched(1, (v, line, cycle) => { if (line === 101 && cycle === 13) v.write(0x17, 0); })).toEqual(span(100, 21));
    expect(fetched(1, (v, line, cycle) => { if (line === 101 && cycle === 16) v.write(0x17, 0); })).toEqual(span(100, 22));
  });

  it('keeps the sprites\' state with a saved machine', () => {
    const m = new C64(standInRoms()), v = m.vic;
    v.line = 99; v.lineCycle = 0;
    v.write(0x01, 100); v.write(0x17, 1); v.write(0x15, 1);
    for (let k = 0; k < 63 * 5 + 20; k++) v.advance(1);
    const s = m.save(), was = v.spriteState;
    expect(was).toMatchObject({ on: 1, before: 1, next: 54 });
    expect(was.base![0]).toBe(6);
    for (let k = 0; k < 63 * 60; k++) v.advance(1);
    expect(v.spriteState.on).toBe(0);
    m.restore(s);
    expect(v.spriteState).toEqual(was);
  });

  it('knows how many cycles the next instruction takes, a page crossing and a taken branch included', () => {
    let seed = 1;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) & 0xff;
    const m = new C64(standInRoms());
    m.write(0, 0x2f); m.write(1, 0x34);
    for (let k = 0; k < 20000; k++) {
      const op = k & 0xff, pc = 0x2000 + (k & 0x0fff) * 3;
      m.ram[pc] = op; m.ram[pc + 1] = rnd(); m.ram[pc + 2] = rnd();
      for (let z = 2; z < 256; z++) m.ram[z] = rnd();
      const c = m.cpu;
      c.pc = pc; c.x = rnd(); c.y = rnd(); c.p = rnd(); c.s = 0x80; c.jammed = false;
      const want = m.nextCycles(op), got = c.step();
      if (!c.jammed) expect(got, `opcode $${op.toString(16)}`).toBe(want);
    }
  });
});

describe('code and pointers in I/O', () => {
  /** the program from $c000 run until done: the bytes it left at $c800 */
  const bytesOf = (source: string, count: number): number[] => {
    const code = asm(source);
    const m = new C64(standInRoms());
    m.ram.set(code.prg.subarray(2), code.prg[0] | (code.prg[1] << 8));
    m.write(0, 0x2f); m.write(1, 0x37);
    m.cpu.pc = 0xc000;
    for (let k = 0; k < 2_000_000 && m.cpu.pc !== code.labels.done; k++) run(m, 1);
    expect(m.cpu.pc).toBe(code.labels.done);
    return [...m.ram.subarray(0xc800, 0xc800 + count)];
  };

  /**
   * CIA 1's timer started xi + 3 cycles before the jump: 'fetch' runs JMP $dc05 with timer A's high byte $4c (JMP abs),
   * so it jumps to timer B's value fetched as its operand; 'pointer' runs JMP ($dc04) from RAM and jumps to timer A's
   * value. Either lands in an INX slide at $c200-$c2ef: X tells the value read. VICE 3.10 gave the same.
   */
  const jumps = (kind: 'fetch' | 'pointer') => bytesOf(`
* = $c000
       sei
       lda #$7f
       sta $dc0d
       lda $dc0d
       lda #$35
       sta $01
       lda #$0b
       sta $d011
wt0:   lda $d012
       cmp #$fa
       bne wt0
       lda #$00
       sta $dc0e
       sta $dc0f
       sta xi
loop:  sec
       lda #<slend
       sbc xi
       sta vec
       lda #>slend
       sbc #$00
       sta vec+1
${kind === 'fetch' ? `       lda #$00
       sta $dc0e
       lda #$00
       sta $dc04
       lda #$4c
       sta $dc05
       lda #$e0
       sta $dc06
       lda #$c2
       sta $dc07
       ldx #$00
       lda #$11
       sta $dc0f` : `       lda #$e0
       sta $dc04
       lda #$c2
       sta $dc05
       ldx #$00
       lda #$11
       sta $dc0e`}
       jmp (vec)
.fill 26, $c9
slend: .byte $c5, $ea
       jmp ${kind === 'fetch' ? '$dc05' : '($dc04)'}
land:  txa
       ldx xi
       sta $c800,x
       inc xi
       lda xi
       cmp #24
       beq done
       jmp loop
done:  jmp done
xi:    .byte 0
vec:   .word 0
* = $c200
.fill $f0, $e8
       jmp land
`, 24);

  it('fetches an opcode and its operands from I/O in their own cycles, 1 and 2 for the operand bytes', () => {
    // (Rust, Onslaught 2013, points its IRQ vector at $dc05: JMP (ind) through timer B's value, by the cycle it came in)
    expect(jumps('fetch')).toEqual(Array.from({ length: 24 }, (_, xi) => xi + 26));
  });

  it('reads an indirect jump\'s pointer in its cycles 3 and 4', () => {
    expect(jumps('pointer')).toEqual(Array.from({ length: 24 }, (_, xi) => xi + 25));
  });

  /** with CIA 1's timer B interrupt pending, an RTI to `back` run from `rti`: how often the interrupt came after it */
  const after = (rti: string) => bytesOf(`
* = $c000
       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
       lda $dc0d
       lda $dd0d
       lda #$35
       sta $01
       lda #<irq
       sta $fffe
       lda #>irq
       sta $ffff
       lda #$00
       sta count
       lda #$40
       sta $dc0c
       sta ramrti
       lda #$10
       sta $dc06
       lda #$00
       sta $dc07
       lda #$82
       sta $dc0d
       lda #$19
       sta $dc0f
       ldx #$20
w:     dex
       bne w
       lda #>back
       pha
       lda #<back
       pha
       lda #$20
       pha
       jmp ${rti}
back:  nop
       nop
       nop
       nop
       lda count
       sta $c800
done:  jmp done
irq:   inc count
       lda $dc0d
       rti
count: .byte 0
ramrti: .byte 0
`, 1)[0];

  it('makes the dummy read of a one-byte instruction: an RTI run from $dc0c acknowledges CIA 1 by reading $dc0d', () => {
    // (Rust ends its IRQ handler with JMP $dc0c, the serial data register holding $40; VICE 3.10 gave the same counts)
    expect(after('$dc0c')).toBe(0);
    expect(after('ramrti')).toBe(1);
  });
});

/** the program from $c000 run until `done`: what it left in the four rows of twelve at $c800, $c810, $c820 and $c830 */
function rowsOf(source: string): string[] {
  const code = asm(source);
  const m = new C64(standInRoms());
  m.ram.set(code.prg.subarray(2), code.prg[0] | (code.prg[1] << 8));
  m.write(0, 0x2f); m.write(1, 0x37);
  m.cpu.pc = 0xc000;
  for (let k = 0; k < 3_000_000 && m.cpu.pc !== code.labels.done; k++) run(m, 1);
  expect(m.cpu.pc).toBe(code.labels.done);
  return [0xc800, 0xc810, 0xc820, 0xc830].map(a => Array.from(m.ram.subarray(a, a + 12), v => v.toString(16).padStart(2, '0')).join(' '));
}

/** the screen off from the next frame's first line on (no badlines), RAM under the ROMs */
const QUIET = `
       sei
       lda #$35
       sta $01
       lda #0
       sta $d011
w1:    bit $d011
       bpl w1
w2:    bit $d011
       bmi w2
       lda #$7f
       sta $dd0d
       sta $dc0d
       lda $dc0d
       lda $dd0d`;

describe('a read of the ICR at a timer\'s underflow', () => {
  /**
   * A CIA's timer A one-shot from latch 2, 3 ... 13, started and loaded by STX $DD0E/$DC0E, its interrupt let through
   * by STA $DD0D/$DC0D right after, then `gap` and `read` (the ICR read in the last cycle of it, 8 cycles after the
   * start with no gap) and `after` and a chain of NOPs. For each latch: whether the interrupt came, the offset from
   * `read` of the address it returned to, what `read` gave, and what a second read of the ICR gave after the chain.
   * With a BASIC line in front, the same programs gave the same rows in VICE 3.10 (x64sc), and so did the ones with
   * a gap of NOP or BIT $EA and with CIA 1 in the other cases.
   */
  const reads = (cia: '$dc' | '$dd', read: string, gap = '', after = '       nop') => rowsOf(`
* = $c000
${QUIET}
       lda #<int
       sta ${cia === '$dc' ? '$fffe' : '$fffa'}
       lda #>int
       sta ${cia === '$dc' ? '$ffff' : '$fffb'}
       ${cia === '$dc' ? 'cli' : 'nop'}
       ldy #0
loop:  lda #0
       sta $c800,y
       sta $c810,y
       tya
       clc
       adc #2
       sta ${cia}04
       lda #0
       sta ${cia}05
       lda #$81
       ldx #$19
       stx ${cia}0e
       sta ${cia}0d
${gap}
chain: ${read}
${after}
       nop
       nop
       nop
       nop
       nop
       sta $c820,y
       lda ${cia}0d
       sta $c830,y
       lda #$7f
       sta ${cia}0d
       iny
       cpy #12
       bne loop
done:  jmp done
int:   pha
       txa
       pha
       tsx
       lda $0104,x
       sec
       sbc #<chain
       sta $c810,y
       lda #1
       sta $c800,y
       ${cia === '$dc' ? 'bit $dc0d' : 'nop'}
       pla
       tax
       pla
       rti
`);

  it('leaves the NMI as it is: the read sees the flag and takes it, and the 6510 has the edge all the same', () => {
    // (with no read of the ICR: LDA $DD0D,X with X = $19 reads timer B)
    expect(reads('$dd', 'lda $dd0d,x')).toEqual([
      '01 01 01 01 01 01 01 01 01 01 01 01',
      '03 03 03 04 04 05 05 06 06 07 07 08',
      'ff ff ff ff ff ff ff ff ff ff ff ff',
      '81 81 81 81 81 81 81 81 81 81 81 81']);
    // latches 2-5 run out up to the read's own cycle: it shows $81 and the second read nothing, and the NMI comes
    // where it does with no read. (Codeboys & Endians' NMI routine is the code that follows, pulling three bytes)
    expect(reads('$dd', 'lda $dd0d')).toEqual([
      '01 01 01 01 01 01 01 01 01 01 01 01',
      '03 03 03 04 05 05 05 06 06 07 07 08',
      '81 81 81 81 00 00 00 00 00 00 00 00',
      '00 00 00 00 81 81 81 81 81 81 81 81']);
  });

  it('a cycle before the underflow makes the interrupt a cycle late', () => {
    // latch 6 runs out in the cycle after the read: the NMI is taken where latch 7's is (above: after the second NOP,
    // not the first), by one cycle and not two (after a BIT $EA of three cycles where latch 5's and 6's are with no read)
    expect(reads('$dd', 'lda $dd0d', '', '       bit $ea')[1]).toBe('03 03 03 05 05 05 06 06 07 07 08 08');
    expect(reads('$dd', 'lda $dd0d,x', '', '       bit $ea')[1]).toBe('03 03 03 05 05 05 06 06 07 07 08 08');
    expect(reads('$dd', 'lda $dd0d', '       bit $ea')[1]).toBe('00 00 03 03 03 03 04 05 05 05 06 06');
  });

  it('takes the IRQ only when the line was low in a cycle before the read\'s', () => {
    // latches 2-4: low a cycle or more before the read let it go in the instruction's last cycle, where the 6510 had
    // looked already: taken after the read. Latch 5, in the read's own cycle: no IRQ at all. Latch 6: a cycle late
    expect(reads('$dc', 'lda $dc0d')).toEqual([
      '01 01 01 00 01 01 01 01 01 01 01 01',
      '03 03 03 00 05 05 05 06 06 07 07 08',
      '81 81 81 81 00 00 00 00 00 00 00 00',
      '00 00 00 00 00 00 00 00 00 00 00 00']);
    // (a NOP first: latch 3 runs out in the NOP's last cycle, the line low as the reading instruction begins)
    expect(reads('$dc', 'lda $dc0d', '       nop').slice(0, 2)).toEqual([
      '01 01 01 01 01 00 01 01 01 01 01 01',
      '00 03 03 03 03 00 05 05 05 06 06 07']);
  });
});

describe('an NMI and an IRQ close together', () => {
  /**
   * CIA 1's timer A (IRQ, one-shot from 30) and CIA 2's (NMI, from 22, 23 ... 33) started four cycles apart before a
   * chain of NOPs, so the NMI's line goes low from four cycles before the IRQ's to seven after it. For each: the
   * address the NMI returned to (low and high byte), the stack pointer in its routine and the number of IRQs taken.
   * The IRQ's routine at $c200 begins with `first`. The same program gave the same rows in VICE 3.10 (x64sc), the
   * stack pointers nine lower there (BASIC's SYS).
   */
  const order = (first: string) => rowsOf(`
* = $c000
${QUIET}
       lda #<irq
       sta $fffe
       lda #>irq
       sta $ffff
       lda #<nmi
       sta $fffa
       lda #>nmi
       sta $fffb
       ldy #0
loop:  lda #0
       sta $c800,y
       sta $c810,y
       sta $c820,y
       sta $c830,y
       lda #30
       sta $dc04
       tya
       clc
       adc #22
       sta $dd04
       lda #0
       sta $dc05
       sta $dd05
       lda #$81
       sta $dc0d
       sta $dd0d
       cli
       lda #$19
       sta $dc0e
       sta $dd0e
${'       nop\n'.repeat(24)}       sei
       lda #$7f
       sta $dc0d
       sta $dd0d
       lda $dc0d
       lda $dd0d
       iny
       cpy #12
       bne loop
done:  jmp done
* = $c200
irq:   ${first}
       pha
       lda $dc0d
       lda $c830,y
       clc
       adc #1
       sta $c830,y
       pla
       rti
* = $c300
nmi:   pha
       txa
       pha
       tsx
       lda $0104,x
       sta $c800,y
       lda $0105,x
       sta $c810,y
       txa
       sta $c820,y
       lda $dd0d
       pla
       tax
       pla
       rti
`);

  it('takes the NMI first, lets it take over an IRQ\'s sequence it comes into, and else runs one instruction of the IRQ\'s routine before it', () => {
    // the first ten: the NMI interrupts the chain (stack pointer $fa in its routine: one sequence's three bytes and
    // its own two), also where the IRQ's line went low first: at the same instruction the NMI goes first, and one
    // that comes in the first cycles of the IRQ's sequence takes the sequence over (its vector, the same three
    // bytes); the IRQ is taken once the NMI's routine has returned. The last two come too late for that: the NMI is
    // taken in the IRQ's routine, after its first instruction and not before it
    expect(order('nop')).toEqual([
      '78 79 79 7a 7a 7a 7a 7a 7a 7a 01 01',
      'c0 c0 c0 c0 c0 c0 c0 c0 c0 c0 c2 c2',
      'fa fa fa fa fa fa fa fa fa fa f7 f7',
      '01 01 01 01 01 01 01 01 01 01 01 01']);
    expect(order('bit $ea')[0]).toBe('78 79 79 7a 7a 7a 7a 7a 7a 7a 02 02');
  });
});

describe('code in a CIA\'s registers and the VIC', () => {
  it('waits for the bus as the instruction that is there: an RTI in $dd0c stops at its first read with BA low', () => {
    // (the serial data register holding $40: Codeboys & Endians ends its NMI routines with JMP $DD0C. Taken for the
    // BRK a zero would be, whose three writes go on with BA low, it waited three cycles too few)
    const cycles = (pc: number): number => {
      const m = machine('* = $c000\n       rti\n', pc);
      m.cia2.sdr = 0x40;
      m.vic.line = 99; m.vic.lineCycle = 52;
      // (sprite 0 on line 99: BA low from cycle 54, the bus back in 59)
      m.vic.write(1, 99); m.vic.write(0x15, 1);
      m.cpu.s = 0xf0; m.ram[0x1f1] = 0x24; m.ram[0x1f2] = 0x00; m.ram[0x1f3] = 0xc1;
      const t0 = m.cycles;
      run(m, 1);
      expect(m.cpu.pc).toBe(0xc100);
      return m.cycles - t0;
    };
    expect(cycles(0xc000)).toBe(11);
    expect(cycles(0xdd0c)).toBe(11);
  });
});

describe('the light pen', () => {
  /** PB4 driven low by STA $DC03 (PRB 0) writing in cycle `w` of `line` and let go again six cycles later, `more`
   *  after it: what the VIC latched ($D013, $D014) and whether it raised its flag (bit 3 of $D019). The values were
   *  measured in VICE 3.10 (x64sc -default) with a stable raster and the write one cycle later each frame. */
  const latched = (line: number, w: number, more = ''): number[] => {
    const m = machine(`
* = $c000
       lda #$10
       sta $dc03
       ldx #0
       stx $dc03
${more}
       lda $d013
       sta $c200
       lda $d014
       sta $c201
       lda $d019
       sta $c202
       jmp *
`, 0xc000);
    m.cia1.prb = 0;
    // (LDA # takes two cycles, the STA writes in its fourth)
    const at = (line * 63 + w - 5 + 312 * 63) % (312 * 63);
    m.vic.line = Math.floor(at / 63); m.vic.lineCycle = at % 63;
    run(m, 20);
    return [m.ram[0xc200], m.ram[0xc201], m.ram[0xc202] & 8];
  };

  it('latches the beam in the cycle after the write: X halved plus one, four more a cycle, and the raster line', () => {
    expect(latched(129, 28)).toEqual([0x41, 0x81, 8]);
    expect(latched(129, 44)).toEqual([0x81, 0x81, 8]);
    expect(latched(129, 61)).toEqual([0xc5, 0x81, 8]);
    // (the line's last cycle written: its next line's first latched)
    expect(latched(129, 62)).toEqual([0xc9, 0x82, 8]);
    expect(latched(130, 0)).toEqual([0xcd, 0x82, 8]);
    expect(latched(130, 11)).toEqual([0xf9, 0x82, 8]);
    expect(latched(130, 12)).toEqual([0x01, 0x82, 8]);
    expect(latched(131, 38)).toEqual([0x69, 0x83, 8]);
  });

  it('latches once a frame: pulled low again in the same frame, it keeps what it has', () => {
    expect(latched(129, 44, '       lda #$10\n       sta $dc03\n       stx $dc03')).toEqual([0x81, 0x81, 8]);
  });

  it('at the end of the frame: the last line only in its first cycle, and a line held low as the next begins latches $D1 and line 0', () => {
    expect(latched(310, 61)).toEqual([0xc5, 0x36, 8]);
    // (line 311's first cycle latched, its next ones nothing: no flag either)
    expect(latched(310, 62)).toEqual([0xc9, 0x37, 8]);
    for (const w of [0, 1, 2, 3]) expect(latched(311, w)).toEqual([0, 0, 0]);
    // (written in the last cycles of line 311 and the first of line 0: still low in cycle 1 of line 0, where the
    // frame begins)
    for (const w of [61, 62]) expect(latched(311, w)).toEqual([0xd1, 0, 8]);
    expect(latched(0, 0)).toEqual([0xd1, 0, 8]);
    expect(latched(0, 1)).toEqual([0xd1, 0, 8]);
    // (written after it: the cycle after the write, as anywhere)
    expect(latched(0, 2)).toEqual([0xd5, 0, 8]);
    expect(latched(0, 3)).toEqual([0xd9, 0, 8]);
  });

  it('is an interrupt with bit 3 of $D01A: taken as a raster IRQ that comes in the cycle after the write', () => {
    const m = machine(`
* = $c000
       lda #$08
       sta $d01a
       lda #$10
       sta $dc03
       nop
       nop
       nop
       jmp *
* = $c100
irq:   pla
       pla
       sta $c200
       jmp *
* = $fffe
.word irq
`, 0xc000);
    m.cia1.prb = 0; m.vic.line = 129; m.vic.lineCycle = 20; m.cpu.i = 0;
    run(m, 12);
    // after the first NOP (measured in VICE: the line low in its first cycle, polled in its last)
    expect(m.ram[0xc200]).toBe(0x0b);
  });

  it('cannot be written, and is pulled by joystick port 1\'s fire and by a key of PB4\'s row in a column driven low', () => {
    const m = machine('* = $c000\n       lda #$55\n       sta $d013\n       sta $d014\n       jmp *\n', 0xc000);
    run(m, 4);
    expect([m.vic.read(0x13), m.vic.read(0x14)]).toEqual([0, 0]);
    // fire: the line goes low as the program reads nothing, and latches the cycle after
    m.vic.line = 129; m.vic.lineCycle = 40;
    m.input.joy1 = 0x10; m.inputChanged();
    run(m, 2);
    expect([m.vic.read(0x13), m.vic.read(0x14), m.vic.flags & 8]).toEqual([0x71, 0x81, 8]);
    // SPACE (column 7, row 4): as the keyboard is read with column 7 driven low (VICE's c64cia1.c)
    const k = machine('* = $c000\n       lda #$ff\n       sta $dc02\n       lda #$7f\n       sta $dc00\n       jmp *\n', 0xc000);
    k.input.keys[7] = 0x10; k.vic.line = 60; k.vic.lineCycle = 30;
    run(k, 4);
    expect([k.vic.read(0x14), k.vic.flags & 8]).toEqual([60, 8]);
  });

  it('is no I/O a program started in: its latches are read only, so the steps from READY leave $D013 and $D014 out', () => {
    // (the fire button Sindri presses to get past a wait latches them: an unpacked program was saved with "1 VIC register")
    const m = machine('* = $c000\n       jmp *\n', 0xc000);
    const ready = ioState(m);
    m.vic.regs[0x13] = 0xd1; m.vic.regs[0x14] = 0x3c;
    expect(ioSteps(ioState(m), ready)).toEqual([]);
    m.vic.regs[0x20] = 2;
    expect(ioSteps(ioState(m), ready)).toEqual([{ at: 0xd020, value: 2 }]);
  });
});

describe('the sprites\' collisions', () => {
  const READS = '* = $c000\n       lda $d01f\n       sta $c200\n       lda $d01e\n       sta $c201\n       lda $d019\n       sta $c202\n       jmp *\n';

  it('reads $D01E and $D01F as 0 by itself: Sindri draws no pixels', () => {
    const m = machine(READS, 0xc000);
    run(m, 6);
    expect([m.ram[0xc200], m.ram[0xc201], m.ram[0xc202]]).toEqual([0, 0, 0x70]);
  });

  it('asks a VIC that draws the picture (onVicRead) with the register and the cycle of the read, also before $D019 is read', () => {
    const m = machine(READS, 0xc000), asked: number[][] = [], c0 = m.cycles;
    m.onVicRead = (reg, at) => {
      asked.push([reg, at - c0]);
      // (before $D019: a collision found by then raises its flag; the register is read as it is)
      if (reg === 0x19) { m.collided(2, at - 1); return null; }
      return reg === 0x1f ? 0x81 : 0x03;
    };
    run(m, 6);
    expect([m.ram[0xc200], m.ram[0xc201], m.ram[0xc202]]).toEqual([0x81, 0x03, 0x72]);
    // (LDA abs reads in its fourth cycle, STA abs takes four)
    expect(asked).toEqual([[0x1f, 3], [0x1e, 11], [0x19, 19]]);
  });

  /** NOPs from $c006 with $D01A 2; a collision told after the first, its flag up from `back` cycles before the NOP's
   *  end: the low byte of the address the IRQ returns to */
  const taken = (back: number, mask = 2): number => {
    const m = machine(`
* = $c000
       lda #${mask}
       sta $d01a
       cli
       nop
       nop
       nop
       nop
       jmp *
* = $c100
irq:   pla
       pla
       sta $c200
       jmp *
* = $fffe
.word irq
`, 0xc000);
    run(m, 4);
    m.collided(2, m.cycles - back);
    if (m.irqDue() && !m.cpu.i) m.advance(m.takeIrq());
    run(m, 6);
    return m.ram[0xc200];
  };

  it('takes the IRQ of a collision that $D01A lets through as the raster\'s: low two cycles before an instruction ends, after it; later, after the next', () => {
    expect(taken(2)).toBe(0x07);
    expect(taken(1)).toBe(0x08);
    // ($D01A's bit clear: the flag is up, no IRQ)
    expect(taken(2, 1)).toBe(0);
  });
});

describe('the open bus', () => {
  /** `LDA addr` with the CPU starting at `cycle` of `line` (the read in its fourth cycle), with the VIC's registers
   *  `regs` written before: what it read. Each byte of $0400-$07ff and $2000-$3fff is its low byte EOR its page, as
   *  fixtures/vic-frames/openbus.asm has it, where VICE 3.10 was measured: the byte the VIC read in the cycle's first
   *  half (screen $0400, characters $2000) */
  const read = (addr: number, line: number, cycle: number, regs: Record<number, number> = {}, set?: (m: C64) => void): number => {
    const m = machine(`
* = $c000
       lda $${addr.toString(16)}
       sta $c200
       jmp *
`, 0xc000);
    for (let a = 0x0400; a < 0x0800; a++) m.ram[a] = (a & 0xff) ^ (a >> 8);
    for (let a = 0x2000; a < 0x4000; a++) m.ram[a] = (a & 0xff) ^ (a >> 8);
    m.write(0xd011, 0x1b); m.write(0xd018, 0x18);
    for (const [r, v] of Object.entries(regs)) m.write(0xd000 + Number(r), v);
    set?.(m);
    m.vic.line = line; m.vic.lineCycle = cycle;
    run(m, 2);
    return m.ram[0xc200];
  };

  it('$DE00-$DFFF with no cartridge: the refresh in cycles 10-14 ($3f00 + a counter from $ff, five a line), $3fff in 55 and 56, a sprite\'s pointer, $3fff for one with no DMA', () => {
    // line $1a: the counter is $ff - 5 * 26 = $7d in cycle 10, $79 in 14
    expect(read(0xde00, 0x1a, 7)).toBe(0x7d ^ 0x3f);
    expect(read(0xdf80, 0x1a, 11)).toBe(0x79 ^ 0x3f);
    // (eight bits: line $86 is $61)
    expect(read(0xde00, 0x86, 7)).toBe(0x61 ^ 0x3f);
    expect(read(0xde00, 0x1a, 52)).toBe(0xff ^ 0x3f);
    // sprite 0's pointer in cycle 57 ($07f8), its middle byte's cycle with no DMA $3fff; sprite 3's pointer in cycle 0
    // of the next line
    expect(read(0xde00, 0x1a, 54)).toBe(0xf8 ^ 0x07);
    expect(read(0xde00, 0x1a, 55)).toBe(0xff ^ 0x3f);
    expect(read(0xde00, 0x1a, 60)).toBe(0xfb ^ 0x07);
  });

  it('the graphics\' byte in cycles 15-54: in idle state $3fff ($39ff with ECM), in display state the character set\'s byte of the code at VC and RC, the bitmap\'s', () => {
    // the top border: idle
    expect(read(0xde00, 0x1a, 20)).toBe(0xff ^ 0x3f);
    expect(read(0xde00, 0x1a, 20, { 0x11: 0x5b })).toBe(0xff ^ 0x39);
    // line $85 with YSCROLL 3: row 10, RC 2; cycle 45: VC 430 ($05ae: code $ab), the character set's byte at $2000 +
    // $ab * 8 + 2; with ECM the code's low six bits; the bitmap's at $2000 + 430 * 8 + 2 (VICE's first bytes of
    // phases 2, 3 and 4 in openbus.txt)
    expect(read(0xde00, 0x85, 42)).toBe(0x7f);
    expect(read(0xde00, 0x85, 42, { 0x11: 0x5b })).toBe(0x7b);
    expect(read(0xde00, 0x85, 42, { 0x11: 0x3b })).toBe(0x5f);
    // a frame with the screen off: idle
    expect(read(0xde00, 0x85, 42, {}, m => { (m.vic as unknown as { den: boolean }).den = false; })).toBe(0xff ^ 0x3f);
  });

  it('colour RAM: its four bits under the top four of the VIC\'s byte', () => {
    expect(read(0xd9f0, 0x1a, 7, {}, m => { m.color[0x1f0] = 5; })).toBe(((0x7d ^ 0x3f) & 0xf0) | 5);
    // (the four bits written are kept, the rest are the bus's)
    expect(read(0xd9f0, 0x1a, 52, {}, m => { m.write(0xd9f0, 0xf9); })).toBe(((0xff ^ 0x3f) & 0xf0) | 9);
  });

  it('a VIC drawn along with the run gives the byte: onOpenBus is asked with the read\'s cycle', () => {
    const asked: number[] = [];
    expect(read(0xde00, 0x1a, 7, {}, m => { m.onOpenBus = at => { asked.push(at - m.cycles); return 0x99; }; })).toBe(0x99);
    expect(asked).toEqual([3]);
  });
});
