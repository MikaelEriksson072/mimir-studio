/* Likely mistakes (asm-lint.ts, spec 10.7): what assembles and is still most likely wrong. */
import { describe, expect, it } from 'vitest';
import { asmLint } from '../src/asm-lint';
import { checkAsm } from '../src/asm-project';

const lint = (src: string, lang: 'kickass' | '64tass' = 'kickass') => {
  const c = checkAsm({ 'main.asm': src }, 'main.asm', lang);
  expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
  return asmLint(c, [{ path: 'main.asm', text: src }], lang).map(l => `${l.line} ${l.kind}${l.col ? `@${l.col}` : ''}: ${l.msg}`);
};

describe('in a cartridge', () => {
  const rom = (src: string, lang: 'kickass' | '64tass' = 'kickass', o: Parameters<typeof asmLint>[3] = { rom: true }) => {
    const c = checkAsm({ 'main.asm': src }, 'main.asm', lang);
    expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
    return asmLint(c, [{ path: 'main.asm', text: src }], lang, o).map(l => `${l.line} ${l.kind}: ${l.msg}`);
  };
  it('a write to a place of the program\'s own is lost: a variable, a table, code that changes itself', () => {
    const src = ['* = $8000', '.label kept = $0334', 'start:', '  inc counter', '  inc kept', '  sta table,x', 'mod: lda $0400', '  inc mod + 1   // one more', '  sta $8002', '  sta $8002,x', '  lda counter', '  sta $d020', '  jmp start', 'counter: .byte 0', 'table: .fill 8, 0', ''].join('\n');
    expect(rom(src)).toEqual([
      expect.stringMatching(/^4 rom-write: inc counter writes to \$80[0-9a-f]{2}, which is in the cartridge: nothing is changed there/),
      expect.stringMatching(/^6 rom-write: sta table,x writes to/),
      expect.stringMatching(/^8 rom-write: inc mod \+ 1 writes to/),
    ]);
    // (the same program in RAM is right, and so is a line that says so)
    expect(rom(src, 'kickass', {})).toEqual([]);
    expect(rom(src.replace('inc counter', 'inc counter  // @ok'))).toHaveLength(2);
    expect(rom(['        * = $8000', 'start', '        inc counter', '        rts', 'counter .byte 0', ''].join('\n'), '64tass')).toEqual([expect.stringMatching(/^3 rom-write: inc counter writes to \$8004/)]);
  });
  it('a label that only a source in another bank uses is used', () => {
    const src = ['* = $8000', 'start:', '  jmp start', 'init:', '  rts', ''].join('\n'), c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
    const files = [{ path: 'main.asm', text: src }, { path: 'part2.asm', text: '  CartCall(MAIN_BANK, MAIN_init)\n' }], unused = (stems: string[]) => asmLint(c, files, 'kickass', { stems, only: ['unused'] }).map(l => l.msg);
    expect(unused([])).toEqual(['init is never used']);
    expect(unused(['MAIN'])).toEqual([]);
  });
});

describe('likely mistakes', () => {
  it('a value read as an address: a decimal number, a name used as a value elsewhere', () => {
    expect(lint(['BasicUpstart2(start)', '.const COLOR = 5', '.label ptr = $fb', 'start:', '  lda #COLOR', '  sta $d020', '  lda COLOR', '  cmp 0', '  lda $02', '  lda ptr', '  rts', ''].join('\n'))).toEqual([
      '7 immediate@7: lda COLOR reads the byte at $05, and COLOR is a value elsewhere (#COLOR): did you mean lda #COLOR?',
      '8 immediate@7: cmp 0 reads the byte at $00: did you mean cmp #0? (an address is written in hex; // @ok leaves it)',
    ]);
  });

  it('code that runs on into data, but not a BIT that skips or a branch always taken', () => {
    expect(lint(['BasicUpstart2(start)', 'start:', '  lda $d012', '  bne more', '  sta $d020', 'more:', '  jsr sub', '  rts', 'sub:', '  lda table', 'table: .byte 1, 2, 3', ''].join('\n'))).toEqual([
      '10 into-data: After lda the code runs on into data (line 11): no rts, rti or jmp before it',
    ]);
    // (a branch the load before it always takes: what follows it never runs)
    expect(lint(['BasicUpstart2(start)', 'start:', '  lda #1', '  bne more', '  sta $d020', 'more:', '  rts', ''].join('\n'))).toEqual([
      '5 never-runs: This never runs: nothing jumps, branches or calls here, and the bne on line 4 comes before it',
    ]);
    // clc / bcc before data, and .byte $2c
    expect(lint(['BasicUpstart2(start)', 'start:', '  jsr a', '  jsr b', '  rts', 'a:', '  clc', '  bcc done', 'b:', '  lda #1', '  .byte $2c', '  lda #2', 'done:', '  rts', '  .byte 0', ''].join('\n'))).toEqual([]);
  });

  it('code that never runs after a jmp, rts or rti; jmp ($xxff); sed with no cld; a label never used', () => {
    expect(lint(['BasicUpstart2(start)', 'start:', '  sed', '  jsr go', '  rts', '  inc $d020', 'go:', '  jmp ($03ff)', 'unused:', '  rts', ''].join('\n'))).toEqual([
      '3 sed: sed and no cld in the program: ADC and SBC count in decimal digits from here on, also in the routines it calls and an IRQ\'s',
      '6 never-runs: This never runs: nothing jumps, branches or calls here, and the rts on line 5 comes before it',
      '8 jmp-ind: jmp ($03ff) takes its address\'s high byte from $0300, not from $0400: the 6502 does not carry into the next page here',
      '9 unused: unused is never used',
    ]);
  });

  it('a label of sprites, a charset, a bitmap or a screen is not "never used": the VIC finds them by its pointers', () => {
    // (the sprite pointer and $d018 are numbers: no name of the blocks is written anywhere)
    const src = [
      'BasicUpstart2(start)', 'start:', '  lda #$80', '  sta $07f8', '  lda #$1c', '  sta $d018', '  rts',
      '* = $2000 "Sprites"', '// @block sprite', 'ship:', '  .fill 64, 0', 'ship2:', '  .fill 64, $ff', '// @end',
      '* = $3000 "Charset"', 'font:', '// @block charset', '  .fill 16, 0', '// @end',
      '* = $3800 "Data"', '// @block data', 'table:', '  .byte 1, 2, 3', '// @end',
      '* = $4000 "Screen"', '// @block screen', 'logo:', '  .fill 40, $20', '// @end', '',
    ].join('\n');
    // (font is written before its block's mark: its bytes are the charset's; the data's table is still said)
    expect(lint(src)).toEqual(['22 unused: table is never used']);
    expect(lint(['* = $c000', 'start', '  rts', '* = $2000', '; @block sprites', 'ball', '  .fill 64, 0', '; @end', 'rest', '  .byte 0', ''].join('\n'), '64tass')).toEqual([
      '9 unused: rest is never used',
    ]);
  });

  it('leaves a line alone that says @ok, a label a test calls, and a clean program', () => {
    expect(lint(['BasicUpstart2(start)', 'start:', '  lda 0 // @ok: the 6510\'s port direction', '  rts', '// @test add A=1', '// @expect A=1', 'add:', '  rts', ''].join('\n'))).toEqual([]);
    expect(lint(['BasicUpstart2(start)', '.label border = $d020', 'start:', '  ldx #0', 'loop:', '  lda text,x', '  beq done', '  sta $0400,x', '  inx', '  bne loop', 'done:', '  lda #1', '  sta border', '  rts', 'text: .text "HI"', '  .byte 0', ''].join('\n'))).toEqual([]);
    // 64tass
    expect(lint(['* = $c000', 'start', '  lda 5', '  rts', ''].join('\n'), '64tass')).toEqual([
      '3 immediate@7: lda 5 reads the byte at $05: did you mean lda #5? (an address is written in hex; // @ok leaves it)',
    ]);
  });
  it('a table a script block is given as an input is used: its script reads it', () => {
    const src = (name: string) => ['* = $c000', 'start:', '  lda tab', '  rts', `// @script s`, `// @in  data = ${name}`, '// @out data = tab', 'tab: .byte 1', '// @endscript', 'tab_base: .byte 1', ''].join('\n');
    expect(lint(src('tab_base[1]'))).toEqual([]);
    expect(lint(src('[1, 2]'))).toEqual(['10 unused: tab_base is never used']);
  });
  it('code that runs at another address than its bytes have (.pseudopc, .logical): what its jumps, calls and names reach is there', () => {
    // a fast loader's drive code, sent to the 1541's $0500: its routines are called by the addresses they run at
    const kick = ['BasicUpstart2(start)', 'start:', '  lda #<dstart', '  sta $fb', '  lda #>dstart', '  sta $fc', '  rts', 'dstart:', '.pseudopc $0500 {', 'dloop:', '  jsr one', '  jsr two', '  jmp dloop + 3', 'one:', '  inc $0300', '  rts', 'two:', '  inc $0301', '  rts', '  inc $0302', '  rts', '}', ''];
    expect(lint(kick.join('\n'))).toEqual([
      '20 never-runs: This never runs: nothing jumps, branches or calls here, and the rts on line 19 comes before it',
    ]);
    // (a jump by a number to the address a line runs at reaches it too: no name is needed)
    expect(lint(kick.map(l => (l === '  jmp dloop + 3' ? '  jmp $0511' : l)).join('\n'))).toEqual(['10 unused: dloop is never used']);
    const tass = ['* = $0801', 'start:', '  lda #<dstart', '  sta $fb', '  lda #>dstart', '  sta $fc', '  rts', 'dstart:', '  .logical $0500', 'dloop:', '  jsr one', '  jsr two', '  jmp dloop + 3', 'one:', '  inc $0300', '  rts', 'two:', '  inc $0301', '  rts', '  inc $0302', '  rts', '  .here', ''];
    expect(lint(tass.join('\n'), '64tass')).toEqual([
      '20 never-runs: This never runs: nothing jumps, branches or calls here, and the rts on line 19 comes before it',
    ]);
    // the same code where its bytes are: as before
    expect(lint(kick.filter(l => l !== '.pseudopc $0500 {' && l !== '}').join('\n'))).toEqual([
      '19 never-runs: This never runs: nothing jumps, branches or calls here, and the rts on line 18 comes before it',
    ]);
  });
});
