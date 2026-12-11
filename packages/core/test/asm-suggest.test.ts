/* What comes next at the caret (asm-suggest.ts, spec 10.7): a branch's target, a `$`, the other half of an address,
 * the next address of a row. `|` in a source is the caret. */
import { describe, expect, it } from 'vitest';
import { asmSuggest } from '../src/asm-suggest';
import { checkAsm } from '../src/asm-project';

/** the suggestion at the `|` of `src`: the line as it is with the suggestion taken (null: none) */
const at = (src: string | string[], lang: 'kickass' | '64tass' = 'kickass'): string | null => {
  const lines = (Array.isArray(src) ? src.join('\n') : src).split('\n');
  const li = lines.findIndex(l => l.includes('|')), col = lines[li].indexOf('|') + 1;
  lines[li] = lines[li].replace('|', '');
  const s = asmSuggest(lines, li + 1, col, lang);
  if (!s) return null;
  // (it goes on from what is written)
  expect(s.text.startsWith(lines[li].slice(s.from - 1, col - 1))).toBe(true);
  return (lines[li].slice(0, s.from - 1) + s.text + lines[li].slice(col - 1)).trim();
};

describe('what comes next at the caret', () => {
  it('a branch goes back to the label above: !-, a name, 64tass\'s -', () => {
    expect(at(['    lda #$90', '!:', '    cmp $d012', '    bne |'])).toBe('bne !-');
    expect(at(['    lda #$90', 'loop:', '    cmp $d012', '    bne |'])).toBe('bne loop');
    expect(at(['    lda #$90', '!wait:  cmp $d012', '    bne |'])).toBe('bne !wait-');
    expect(at(['    ldx #0', '-   lda text,x', '    sta $0400,x', '    inx', '    bne |'], '64tass')).toBe('bne -');
    expect(at(['    ldx #0', 'loop lda text,x', '    sta $0400,x', '    inx', '    bne |'], '64tass')).toBe('bne loop');
    // what is typed of it already is kept, and something else typed is left alone
    expect(at(['loop:', '    dex', '    bne lo|'])).toBe('bne loop');
    expect(at(['!:', '    dex', '    bne !|'])).toBe('bne !-');
    expect(at(['loop:', '    dex', '    bne x|'])).toBeNull();
    expect(at(['loop:', '    dex', '    bne loop|'])).toBeNull();
    // a comment after the caret is fine, code is not, and nothing in a comment
    expect(at(['loop:', '    dex', '    bne |   // again'])).toBe('bne loop   // again');
    expect(at(['loop:', '    dex', '    bne | loop'])).toBeNull();
    expect(at(['loop:', '    dex', '    // bne |'])).toBeNull();
    // the label on the branch's own line
    expect(at(['wait: bit $d011', '    bpl |'])).toBe('bpl wait');
  });

  it('a # right after the instruction, with no space, as it is typed where format assist puts the space in', () => {
    expect(at('!:lda#|')).toBe('!:lda#$');
    expect(at('lda#|')).toBe('lda#$');
    expect(at('        lda#|')).toBe('lda#$');
    expect(at('loop:lda#|')).toBe('loop:lda#$');
    expect(at('loop lda#|', '64tass')).toBe('loop lda#$');
    expect(at('lda#|', '64tass')).toBe('lda#$');
    // not after what takes no immediate value, and not in the middle of a word
    expect(at('sta#|')).toBeNull();
    expect(at('.var abc#|')).toBeNull();
    // the lines above written so are read: the other half of an address, and the source's habit (few values in hex)
    expect(at(['    lda#<irq', '    sta $0314', '    lda#|'])).toBe('lda#>irq');
    expect(at(['!:lda#<irq', '    sta $0314', '!:lda#|'])).toBe('!:lda#>irq');
    expect(at([...Array.from({ length: 7 }, (_, i) => `!:lda#${i}`), '!:lda#|'])).toBeNull();
    expect(at([...Array.from({ length: 7 }, (_, i) => `!:lda#$0${i}`), '!:lda#|'])).toBe('!:lda#$');
  });

  it('a loop that is closed is not the one: the loop around it is', () => {
    expect(at(['outer:', '    ldy #0', 'inner:', '    dey', '    bne inner', '    dex', '    bne |'])).toBe('bne outer');
    expect(at(['!:  ldy #0', '!:  dey', '    bne !-', '    dex', '    bne |'])).toBe('bne !--');
    expect(at(['-   ldy #0', '-   dey', '    bne -', '    dex', '    bne |'], '64tass')).toBe('bne --');
    // both closed: nothing
    expect(at(['outer:', '    ldy #0', 'inner:', '    dey', '    bne inner', '    dex', '    bne outer', '    lda $02', '    beq |'])).toBeNull();
    // a label a branch above skips to is no loop's start
    expect(at(['loop:', '    lda $02', '    beq skip', '    inc $d020', 'skip:', '    dex', '    bne |'])).toBe('bne loop');
    expect(at(['!:', '    lda $02', '    beq !+', '    inc $d020', '!:', '    dex', '    bne |'])).toBe('bne !--');
    expect(at(['    lda $02', '    beq +', '    inc $d020', '+   dex', '    bne |'], '64tass')).toBeNull();
  });

  it('not past the end of a routine or data, nor out of a branch\'s reach', () => {
    expect(at(['init:', '    lda #0', '    rts', 'next:', '    dex', '    bne |'])).toBe('bne next');
    expect(at(['init:', '    lda #0', '    rts', '    dex', '    bne |'])).toBeNull();
    expect(at(['table: .byte 1, 2, 3', '    dex', '    bne |'])).toBeNull();
    expect(at(['loop:', '    jmp somewhere', '    dex', '    bne |'])).toBeNull();
    // (50 instructions of three bytes are out of reach, 20 are not)
    expect(at(['loop:', ...Array.from({ length: 50 }, () => '    sta $d020'), '    dex', '    bne |'])).toBeNull();
    expect(at(['loop:', ...Array.from({ length: 20 }, () => '    sta $d020'), '    dex', '    bne |'])).toBe('bne loop');
    // a scope closed above keeps its labels; the scope the caret is in sees the labels around it
    expect(at(['.if (DEBUG) {', 'inner:', '    inc $d020', '}', '    dex', '    bne |'])).toBeNull();
    expect(at(['loop:', '.if (DEBUG) {', '    dex', '    bne |'])).toBe('bne loop');
    expect(at(['outer:', '.macro wait() {', 'loop:', '    dex', '    bne |'])).toBe('bne loop');
    expect(at(['outer:', '.macro wait() {', '    dex', '    bne |'])).toBeNull();
  });

  it('a branch after anything but a count or a wait mostly skips ahead: only a label right above is its loop', () => {
    const body = ['    lda fld_line', '    clc', '    adc #8', '    sta fld_line'];
    // (as it is in a raster interrupt: bcs !+ comes next, not the handler's label)
    expect(at(['    rts', 'irq_fld_step:', '    inc char_index', ...body, '    cmp #246', '    bcs |'])).toBeNull();
    expect(at(['start:', '    ldx #<text', '    ldy #>text', '    lda #$17', '    jsr $ffbd', '    ldx $ba', '    bne |'])).toBeNull();
    // a count stepped, also with its load and compare after it; memory compared
    expect(at(['PageLoop:', ...body, '    inc temp_page', '    lda temp_page', '    cmp #$a0', '    bne |'])).toBe('bne PageLoop');
    expect(at(['CopyLoop:', '    lda template,y', '    sta ($fe),y', '    iny', '    cpy #40', '    bne |'])).toBe('bne CopyLoop');
    expect(at(['setTimer:', ...body, '    cpx $dc04', '    bne |'])).toBe('bne setTimer');
    // a few instructions up
    expect(at(['!:  lda $d012', '    cmp #$80', '    bne |'])).toBe('bne !-');
    expect(at(['!:  lda $dc01', '    and #$10', '    bne |'])).toBe('bne !-');
    expect(at(['!:  lda $dc01', '    nop', '    nop', '    and #$10', '    bne |'])).toBeNull();
    // a label whose address is taken is a handler, not a loop
    expect(at(['    lda #<irq', '    sta $0314', '    lda #>irq', '    sta $0315', '    rts', 'irq:', '    dec delay', '    bne |'])).toBeNull();
    expect(at(['    rts', 'irq:', '    dec delay', '    bne |'])).toBe('bne irq');
  });

  it('a jmp goes back to a main loop, not to its routine\'s first label', () => {
    expect(at(['start:', '    jsr init', 'main:', '    jsr wait', '    jsr move', '    jmp |'])).toBe('jmp main');
    expect(at(['    rts', 'irq:', '    asl $d019', '    jsr music', '    jmp |'])).toBeNull();
    expect(at(['BasicUpstart2(start)', 'start:', '    sei', '    cli', '    jmp |'])).toBeNull();
    expect(at(['start:', '    jsr init', 'main:', '!:  lda $d012', '    bne !-', '    jmp |'])).toBe('jmp main');
    // a jsr is no branch
    expect(at(['loop:', '    dex', '    jsr |'])).toBeNull();
  });

  it('after # a $, unless the source writes few values in hex', () => {
    expect(at(['    lda #|'])).toBe('lda #$');
    expect(at(['    cmp #|'], '64tass')).toBe('cmp #$');
    expect(at(['loop: ldx #|   // count'])).toBe('loop: ldx #$   // count');
    expect(at(['    lda #$|'])).toBeNull();
    expect(at(['    lda |'])).toBeNull();
    expect(at(['    sta #|'])).toBeNull();
    const decimal = Array.from({ length: 6 }, (_, i) => `    lda #${i}`);
    expect(at([...decimal, '    lda #|'])).toBeNull();
    expect(at([...decimal, '    lda #$10', '    lda #$11', '    lda #$12', '    lda #|'])).toBe('lda #$');
  });

  it('the other half of an address, and where it is stored', () => {
    const lo = ['    lda #<irq', '    sta $0314'];
    expect(at([...lo, '    lda #|'])).toBe('lda #>irq');
    expect(at([...lo, '    lda #>irq', '    sta |'])).toBe('sta $0315');
    expect(at(['    lda #>irq', '    sta $0315', '    lda #|'])).toBe('lda #<irq');
    expect(at(['    lda #>irq', '    sta $0315', '    lda #<irq', '    sta |'])).toBe('sta $0314');
    expect(at(['    ldx #<text', '    ldy #>text', '    stx $fb', '    sty |'])).toBeNull();
    expect(at(['    lda #<(table + 2)', '    sta ptr', '    lda #|'])).toBe('lda #>(table + 2)');
    expect(at(['    lda #< !next+', '    sta $fffe', '    lda #|'])).toBe('lda #> !next+');
    expect(at(['    lda #<table', '    sta ptr', '    lda #>table', '    sta |'])).toBe('sta ptr+1');
    expect(at(['    lda #<table', '    sta ptr + 2', '    lda #>table', '    sta |'])).toBe('sta ptr + 3');
    expect(at(['    lda #<table', '    sta $FFFE', '    lda #>table', '    sta |'])).toBe('sta $FFFF');
    expect(at(['    lda #<table', '    sta $FB', '    lda #>table', '    sta |'], '64tass')).toBe('sta $FC');
    // the pair is done: a hex number again, and no address
    expect(at([...lo, '    lda #>irq', '    sta $0315', '    lda #|'])).toBe('lda #$');
    expect(at([...lo, '    lda #>irq', '    sta $0315', '    lda #$7f', '    sta |'])).toBeNull();
    // not stored yet, or too far above
    expect(at(['    lda #<irq', '    ldx #|'])).toBe('ldx #$');
    expect(at([...lo, '    inc $d020', '    inc $d021', '    inc $d020', '    lda #|'])).toBe('lda #$');
    // no address after the last one, none before a name
    expect(at(['    lda #<table', '    sta $ff', '    lda #>table', '    sta |'])).toBeNull();
    expect(at(['    lda #>table', '    sta ptr', '    lda #<table', '    sta |'])).toBeNull();
  });

  it('a row of stores goes on as the two before it', () => {
    expect(at(['    sta $0400,x', '    sta $0500,x', '    sta |'])).toBe('sta $0600,x');
    // (with loads between them two stores are no row yet, three evenly apart are)
    expect(at(['    lda #0', '    sta $d020', '    lda #6', '    sta $d021', '    lda #$0e', '    sta |'])).toBeNull();
    expect(at(['    lda #0', '    sta $d020', '    lda #6', '    sta $d021', '    lda #$0e', '    sta $d022', '    lda #3', '    sta |'])).toBe('sta $d023');
    expect(at(['    lda #0', '    sta $d020', '    lda #6', '    sta $d021', '    lda #$0e', '    sta $d024', '    lda #3', '    sta |'])).toBeNull();
    expect(at(['    sta $D800,Y', '    sta $D900,Y', '    sta |'])).toBe('sta $DA00,Y');
    expect(at(['    sta buf', '    sta buf+1', '    sta |'])).toBe('sta buf+2');
    expect(at(['    sta $0500,x', '    sta $0400,x', '    sta |'])).toBe('sta $0300,x');
    // one store, two of different kinds, or past the end: nothing
    expect(at(['    sta $0400,x', '    sta |'])).toBeNull();
    expect(at(['    sta $0400,x', '    sta $0500,y', '    sta |'])).toBeNull();
    expect(at(['    sta $0400', '    sta buf', '    sta |'])).toBeNull();
    expect(at(['    sta $fe', '    sta $ff', '    sta |'])).toBeNull();
    expect(at(['    sta $0400,x', '    sta $0500,x', '    lda |'])).toBeNull();
  });

  it('a row of data: the value\'s $ or %, as the one before', () => {
    expect(at(['    .byte $01,|'])).toBe('.byte $01,$');
    expect(at(['    .byte $01, $02, |'])).toBe('.byte $01, $02, $');
    expect(at(['table: .byte %00011000,|'])).toBe('table: .byte %00011000,%');
    expect(at(['table .word $1000, |'], '64tass')).toBe('table .word $1000, $');
    expect(at(['    .byte 1, 2, |'])).toBeNull();
    expect(at(['    .byte $01, $0|'])).toBeNull();
    // the first value: as the row above, else hex
    expect(at(['    .byte |'])).toBe('.byte $');
    expect(at(['    .byte %0001, %0010', '    .byte |'])).toBe('.byte %');
    expect(at(['    .byte 1, 2', '    .byte |'])).toBeNull();
    expect(at(['    .byte|'])).toBeNull();
    expect(at(['    .text "a, |'])).toBeNull();
  });

  it('what is suggested assembles: the two examples it was asked for', () => {
    const src = ['BasicUpstart2(start)', 'start:', '    lda #$90', '!:', '    cmp $d012', '    bne |', '    rts', ''];
    const done = at(src), lines = src.map(l => (l.includes('|') ? `    ${done}` : l));
    expect(done).toBe('bne !-');
    const c = checkAsm({ 'main.asm': lines.join('\n') }, 'main.asm', 'kickass');
    expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
    // lda #$90 / cmp $d012 / bne back to the cmp
    expect([...c.asm.prg!.slice(-8)].map(b => b.toString(16).padStart(2, '0')).join(' ')).toBe('a9 90 cd 12 d0 d0 fb 60');
  });
});
