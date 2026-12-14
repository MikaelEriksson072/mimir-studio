/* The zero page (asm-zp.ts, spec 10.7): who uses each byte on a C64, and which of them the Assembler's program uses. */
import { describe, expect, it } from 'vitest';
import { asmZeroPage, ZERO_PAGE } from '../src/asm-zp';
import { checkAsm } from '../src/asm-project';

const SRC = `BasicUpstart2(start)
.label ptr = $fb
.label count = $02
start:
  lda #<text
  sta ptr
  lda #>text
  sta ptr+1
  ldy #0
!:
  lda (ptr),y
  beq done
  jsr $ffd2
  iny
  inc count
  bne !-
done:
  lda $c5
  sta $61
  ldx $fd,y
  rts
text: .text "HI"
  .byte 0
`;

describe('the zero page', () => {
  it('has each of its 256 bytes with who uses it on a C64', () => {
    expect(ZERO_PAGE).toHaveLength(256);
    expect(ZERO_PAGE.map((z, i) => z.addr === i)).not.toContain(false);
    const at = (a: number) => ZERO_PAGE[a];
    expect([at(0x00).owner, at(0x01).owner, at(0x02).owner, at(0xfb).owner, at(0xfe).owner]).toEqual(['cpu', 'cpu', 'free', 'free', 'free']);
    expect(at(0x61)).toMatchObject({ owner: 'basic', name: 'FAC1' });
    expect(at(0x62)).toMatchObject({ owner: 'basic', name: 'FAC1+1' });
    expect(at(0xc5)).toMatchObject({ owner: 'kernal', name: 'LSTX' });
    expect(at(0xa0)).toMatchObject({ owner: 'kernal', name: 'TIME' });
    expect(at(0x92)).toMatchObject({ owner: 'tape', name: 'SVXT' });
    expect(at(0xff)).toMatchObject({ owner: 'basic', name: 'BASZPT' });
    expect(ZERO_PAGE.filter(z => z.owner === 'free').map(z => z.addr)).toEqual([0x02, 0xfb, 0xfc, 0xfd, 0xfe]);
  });

  it('the program\'s use: each byte read or written, a pointer\'s two bytes, at which lines, by which names', () => {
    const c = checkAsm({ 'main.asm': SRC }, 'main.asm', 'kickass');
    const z = asmZeroPage(c);
    expect(z.used.map(u => u.addr)).toEqual([0x02, 0x61, 0xc5, 0xfb, 0xfc, 0xfd]);
    const u = (a: number) => z.used.find(x => x.addr === a)!;
    expect(u(0x02)).toMatchObject({ names: ['count'], reads: 1, writes: 1, pointer: false });
    expect(u(0x02).lines).toEqual([{ file: 'main.asm', line: 15, addr: expect.any(Number), how: 'rmw', indexed: false }]);
    expect(u(0xfb)).toMatchObject({ names: ['ptr'], writes: 1, pointer: true });
    expect(u(0xfb).lines.map(l => [l.line, l.how])).toEqual([[6, 'write'], [11, 'pointer']]);
    expect(u(0xfc).lines.map(l => [l.line, l.how])).toEqual([[8, 'write'], [11, 'pointer']]);
    expect(u(0x61)).toMatchObject({ reads: 0, writes: 1 });
    expect(u(0xc5)).toMatchObject({ reads: 1, writes: 0 });
    expect(u(0xfd).lines[0]).toMatchObject({ line: 20, how: 'read', indexed: true });
    // what is free for it: $fe (the free ones it uses left out), then the tape's, then BASIC's
    expect(z.free[0].addr).toBe(0xfe);
    expect(z.free[1]).toMatchObject({ owner: 'tape', addr: 0x92 });
    expect(z.free.some(f => f.addr === 0x61)).toBe(false);
    expect(z.free.at(-1)!.owner).toBe('basic');
  });

  it('a byte named by a Kick Assembler .var is said with that name, beside a constant of the same byte', () => {
    const c = checkAsm({ 'main.asm': '.var test = $fb\n.const same = $fb\n.var big = $1234\n.var half = 1.5\n* = $1000\n  inc test\n  lda big\n  rts\n' }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const z = asmZeroPage(c);
    expect(z.used.map(u => [u.addr, u.names])).toEqual([[0xfb, ['same', 'test']]]);
  });
});
