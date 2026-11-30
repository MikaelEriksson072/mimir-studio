/* Tests of the Assembler's routines (asm-tests.ts, spec 10.7): @test, @with and @expect comments, run in Mimir's 6510. */
import { describe, expect, it } from 'vitest';
import { asmTests, runAsmTests, ASM_TEST_LIMIT } from '../src/asm-tests';
import { asmMachine, checkAsm } from '../src/asm-project';

/** add: A + X into A; copy: 3 bytes from (ptr) to $0400; spin: a loop that never ends; rom: a call into the KERNAL's
 *  ROM a run in memory only has not */
const SRC = `BasicUpstart2(start)
.label ptr = $fb
start:
  rts
// @test "adds X to A" add A=$10 X=$20
// @expect A=$30 C=0 cycles<=16
// @test add A=$f0 X=$20 C=1
// @expect A=$10 C=1
add:
  stx tmp
  clc
  adc tmp
  rts
tmp: .byte 0
// @test copy
// @with ptr:w=text
// @expect $0400="ABC" ptr:w=text cycles=52
copy:
  ldy #2
!:
  lda (ptr),y
  sta $0400,y
  dey
  bpl !-
  rts
text: .text "ABC"
// @test spin limit=500
// @expect A=0
spin:
  jmp spin
// @test rom
// @expect A=0
rom:
  jsr $ff9f
  rts
`;

describe('tests of routines', () => {
  const c = checkAsm({ 'main.asm': SRC }, 'main.asm', 'kickass');
  const files = [{ path: 'main.asm', text: SRC }];
  const run = () => runAsmTests(c, files, 'kickass', limit => asmMachine(c, 'kickass', undefined, limit));

  it('are read from the comments: the routine, its name, what is set and expected, on their lines', () => {
    const ts = asmTests(files, 'kickass', c.names);
    expect(ts.map(t => [t.name, t.routine, t.line])).toEqual([['adds X to A', 'add', 5], ['add', 'add', 7], ['copy', 'copy', 15], ['spin', 'spin', 27], ['rom', 'rom', 31]]);
    expect(ts[0].set.map(s => s.text)).toEqual(['A=$10', 'X=$20']);
    expect(ts[0].expect.map(s => [s.text, s.line])).toEqual([['A=$30', 6], ['C=0', 6], ['cycles<=16', 6]]);
    expect(ts[2].set[0]).toMatchObject({ target: { kind: 'mem', addr: 0xfb, word: true }, bytes: [c.names.get('text')! & 0xff, c.names.get('text')! >> 8] });
    expect(ts[2].expect[0]).toMatchObject({ target: { kind: 'mem', addr: 0x0400 }, bytes: [0x41, 0x42, 0x43] });
    expect(ts[3].limit).toBe(500);
    expect(ts[0].limit).toBe(ASM_TEST_LIMIT);
    // 64tass's comments
    expect(asmTests([{ path: 'a.s', text: 'x  ; @test add A=1\n; @expect A=1' }], '64tass', c.names).map(t => [t.routine, t.expect.length])).toEqual([['add', 1]]);
  });

  it('run each routine as with a JSR to its RTS: what holds, the cycles, memory and words; why one fails', () => {
    const r = run();
    expect(r.map(x => x.ok)).toEqual([true, true, true, false, false]);
    // stx abs 4, clc 2, adc abs 4, rts 6
    expect(r[0].cycles).toBe(16);
    expect(r[1].fails).toEqual([]);
    // ldy 2, three loops of lda (ptr),y 5, sta abs,y 5, dey 2, bpl 3 (2 the last time), rts 6
    expect(r[2].cycles).toBe(52);
    expect(r[3].fails[0].msg).toBe('spin did not return within 500 instructions (a loop that never ends? limit= on the @test line gives it more)');
    expect(r[4].fails[0].msg).toMatch(/^rom stopped at \$ff9f on a BRK, or a call into the ROMs/);
  });

  it('say what was expected and what it got, on the @expect line', () => {
    const bad = SRC.replace('// @expect A=$30 C=0 cycles<=16', '// @expect A=$31 C=1 cycles<12 X=$20').replace('// @expect $0400="ABC" ptr:w=text cycles=52', '// @expect $0400=scr"ABC" ptr:w=$1234');
    const cb = checkAsm({ 'main.asm': bad }, 'main.asm', 'kickass');
    const r = runAsmTests(cb, [{ path: 'main.asm', text: bad }], 'kickass', limit => asmMachine(cb, 'kickass', undefined, limit));
    expect(r[0].fails).toEqual([
      { line: 6, msg: 'A: expected $31 (49), got $30 (48)' },
      { line: 6, msg: 'the flag C: expected 1, got 0' },
      { line: 6, msg: 'cycles<12: it took 16' },
    ]);
    expect(r[2].fails.map(f => f.msg)).toEqual([
      '$0400: expected $01 $02 $03, got $41 $42 $43',
      `ptr ($00fb): expected the word $1234, got $${c.names.get('text')!.toString(16).padStart(4, '0')}`,
    ]);
  });

  it('say what they cannot read: an unknown name, no routine, nothing expected, @expect without a @test', () => {
    const text = ['// @expect A=1', '// @test nothere A=1', '// @expect A=1', '// @test add Q=1 A=', '// @expect A=1', '// @test add A=1', 'add: rts'].join('\n');
    const cc = checkAsm({ 'main.asm': `BasicUpstart2(add)\n${text}` }, 'main.asm', 'kickass');
    const r = runAsmTests(cc, [{ path: 'main.asm', text }], 'kickass', limit => asmMachine(cc, 'kickass', undefined, limit));
    expect(r.map(x => x.fails.map(f => `${f.line}: ${f.msg}`))).toEqual([
      ['1: @expect belongs to a @test above it'],
      ['2: nothere is no name of the program'],
      ['4: Q is no name of the program', '4: A= has no value'],
      ['6: The test expects nothing: an @expect line under it says what must hold after the routine (A=… $fb=… cycles<=…)'],
    ]);
  });
});
