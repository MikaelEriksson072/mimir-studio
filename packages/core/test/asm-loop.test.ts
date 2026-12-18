/* The loop the debugger stands in (asm-loop.ts, the Assembler's Loop, spec 10.7): found from the PC as the CPU goes
 * through the code, and run until it is left. */
import { describe, expect, it } from 'vitest';
import { asmLoopAt, asmLoopClosedAt, asmLoopLeft } from '../src/asm-loop';
import { asmMachine, checkAsm } from '../src/asm-project';

/** memory with these bytes at `at` */
const mem = (at: number, bytes: number[]) => { const m = new Uint8Array(0x10000); m.set(bytes, at); return (a: number) => m[a]; };

describe('the loop around the PC', () => {
  // $1000 ldx #0 / $1002 lda $2000,x / $1005 inx / $1006 bne $1002 / $1008 dey / $1009 bne $1000 / $100b rts
  const nested = mem(0x1000, [0xa2, 0x00, 0xbd, 0x00, 0x20, 0xe8, 0xd0, 0xfa, 0x88, 0xd0, 0xf5, 0x60]);

  it('is the innermost: the first branch on that goes back to the PC or before it', () => {
    expect(asmLoopAt(nested, 0x1002)).toEqual({ from: 0x1002, at: 0x1006, end: 0x1008 });
    expect(asmLoopAt(nested, 0x1006)).toEqual({ from: 0x1002, at: 0x1006, end: 0x1008 });
    // after the inner loop, or before it: the outer one (the inner one's branch passed over)
    expect(asmLoopAt(nested, 0x1008)).toEqual({ from: 0x1000, at: 0x1009, end: 0x100b });
    expect(asmLoopAt(nested, 0x1000)).toEqual({ from: 0x1000, at: 0x1009, end: 0x100b });
  });

  it('reads past an RTS a branch goes past (an exit in the middle), and is closed by a JMP too', () => {
    // $1100 lda $d012 / $1103 bne $1106 / $1105 rts / $1106 jmp $1100
    expect(asmLoopAt(mem(0x1100, [0xad, 0x12, 0xd0, 0xd0, 0x01, 0x60, 0x4c, 0x00, 0x11]), 0x1100)).toEqual({ from: 0x1100, at: 0x1106, end: 0x1109 });
    // jmp * is a loop of itself
    expect(asmLoopAt(mem(0x1200, [0x4c, 0x00, 0x12]), 0x1200)).toEqual({ from: 0x1200, at: 0x1200, end: 0x1203 });
  });

  it('is none where the code ends first: an RTS nothing branches past, no branch back', () => {
    // $1300 lda #1 / sta $d020 / rts / (another routine's loop after it) $1306 dex / bne $1306
    const m = mem(0x1300, [0xa9, 0x01, 0x8d, 0x20, 0xd0, 0x60, 0xca, 0xd0, 0xfd]);
    expect(asmLoopAt(m, 0x1300)).toBeNull();
    expect(asmLoopAt(m, 0x1305)).toBeNull();
  });
});

describe('the loop the instruction at the PC closes (Over)', () => {
  // $1000 ldx #0 / $1002 lda $2000,x / $1005 inx / $1006 bne $1002 / $1008 dey / $1009 bne $1000 / $100b rts
  const nested = mem(0x1000, [0xa2, 0x00, 0xbd, 0x00, 0x20, 0xe8, 0xd0, 0xfa, 0x88, 0xd0, 0xf5, 0x60]);

  it('is a branch back to the PC or before it: the loop from its target to it', () => {
    expect(asmLoopClosedAt(nested, 0x1006)).toEqual({ from: 0x1002, at: 0x1006, end: 0x1008 });
    expect(asmLoopClosedAt(nested, 0x1009)).toEqual({ from: 0x1000, at: 0x1009, end: 0x100b });
    // (a branch to itself: bit $d011 / bpl *-3 is a loop of two, bne * one of itself)
    expect(asmLoopClosedAt(mem(0x1100, [0xd0, 0xfe]), 0x1100)).toEqual({ from: 0x1100, at: 0x1100, end: 0x1102 });
  });

  it('is none at an instruction that closes no loop: in the loop, a forward branch, a JSR, an RTS', () => {
    for (const pc of [0x1000, 0x1002, 0x1005, 0x1008, 0x100b]) expect(asmLoopClosedAt(nested, pc)).toBeNull();
    // $1200 beq $1203 / $1202 nop / $1203 jsr $1200
    const m = mem(0x1200, [0xf0, 0x01, 0xea, 0x20, 0x00, 0x12]);
    expect(asmLoopClosedAt(m, 0x1200)).toBeNull();
    expect(asmLoopClosedAt(m, 0x1203)).toBeNull();
  });

  it('is a JMP back only when something in its loop goes out of it', () => {
    // $1300 lda $dc01 / $1303 cmp #$ef / $1305 beq $130a / $1307 jmp $1300 / $130a rts: out by the beq
    expect(asmLoopClosedAt(mem(0x1300, [0xad, 0x01, 0xdc, 0xc9, 0xef, 0xf0, 0x03, 0x4c, 0x00, 0x13, 0x60]), 0x1307)).toEqual({ from: 0x1300, at: 0x1307, end: 0x130a });
    // $1400 lda $d012 / $1403 bne $1406 / $1405 rts / $1406 jmp $1400: out by the RTS
    expect(asmLoopClosedAt(mem(0x1400, [0xad, 0x12, 0xd0, 0xd0, 0x01, 0x60, 0x4c, 0x00, 0x14]), 0x1406)).toEqual({ from: 0x1400, at: 0x1406, end: 0x1409 });
    // a main loop with no way out: $1500 jsr $1600 / $1503 jsr $1600 / $1506 jmp $1500; and jmp *
    expect(asmLoopClosedAt(mem(0x1500, [0x20, 0x00, 0x16, 0x20, 0x00, 0x16, 0x4c, 0x00, 0x15]), 0x1506)).toBeNull();
    expect(asmLoopClosedAt(mem(0x1700, [0x4c, 0x00, 0x17]), 0x1700)).toBeNull();
    // (a branch in it that stays in it is no way out: $1800 dex / $1801 bne $1804 / $1803 iny / $1804 jmp $1800)
    expect(asmLoopClosedAt(mem(0x1800, [0xca, 0xd0, 0x01, 0xc8, 0x4c, 0x00, 0x18]), 0x1804)).toBeNull();
  });
});

describe('Loop: on until the loop is left', () => {
  const run = (src: string, from: string) => {
    const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
    expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
    const m = asmMachine(c, 'kickass'), at = c.names.get(from)!;
    m.runUntil(x => x.cpu.pc === at);
    const loop = asmLoopAt(a => m.peek(a), m.cpu.pc)!;
    return { m, c, loop, r: m.runUntil(asmLoopLeft(loop, m.cpu.s)) };
  };

  it('stops at the instruction after the loop, the routine it calls run in it and not taken for a way out', () => {
    const { m, c, loop, r } = run([
      '* = $1000', 'start:', '  ldx #5', 'loop:', '  jsr count', '  dex', '  bne loop', 'after:', '  rts',
      'count:', '  inc $c000', '  rts',
    ].join('\n'), 'loop');
    expect(loop).toEqual({ from: c.names.get('loop'), at: c.names.get('after')! - 2, end: c.names.get('after') });
    expect(r).toBe('stopped');
    expect(m.cpu.pc).toBe(c.names.get('after'));
    expect([m.cpu.x, m.peek(0xc000)]).toEqual([0, 5]);
  });

  it('stops where the routine the loop is in returns to, when it leaves the loop with an RTS', () => {
    const { m, c, r } = run([
      '* = $1000', 'start:', '  jsr find', 'back:', '  rts',
      'find:', '  ldx #0', 'look:', '  lda table,x', '  bne found', '  inx', '  jmp look', 'found:', '  rts',
      'table:', '  .byte 0, 0, 0, 7',
    ].join('\n'), 'look');
    expect(r).toBe('stopped');
    // (found is past the loop: it stops there, the RTS still to come)
    expect(m.cpu.pc).toBe(c.names.get('found'));
    expect(m.cpu.x).toBe(3);
  });
});
