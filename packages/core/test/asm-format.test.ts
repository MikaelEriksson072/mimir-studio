/* Format assist (spec 10.7): an Assembler source's lines laid out by the user's rules. */
import { describe, expect, it } from 'vitest';
import { asmFormat, asmFormatRules, asmFormatText, asmLineStatement, DEFAULT_ASM_FORMAT, type AsmFormatRules } from '../src/asm-format';
import { asmTemplate } from '../src/asm-project';
import { assembleIn } from '../src/code-lang';

const rules = (r: Partial<AsmFormatRules> = {}): AsmFormatRules => ({ ...DEFAULT_ASM_FORMAT, ...r });
const fmt = (text: string, r: Partial<AsmFormatRules> = {}, lang: 'kickass' | '64tass' = 'kickass') => asmFormatText(text, rules(r), lang);
/** the lines of a template literal, without the line it starts and ends with */
const src = (s: string) => s.replace(/^\n/, '').replace(/\n[ \t]*$/, '');

describe('format assist: Kick Assembler', () => {
  it('lays out code typed straight on: labels, code and comments at their columns', () => {
    expect(fmt(src(`
.const BORDER=$D020 // the border
*=$0810
start: LDA #$0E // light blue
sta BORDER
!: lda text,x
beq done
jsr $FFD2
inx
bne !-
done: rts
text: .byte $48,$49,0
`))).toBe(src(`
.const BORDER=$D020                     // the border
*=$0810
start:  lda #$0E                        // light blue
        sta BORDER
!:      lda text,x
        beq done
        jsr $FFD2
        inx
        bne !-
done:   rts
text:   .byte $48,$49,0
`));
  });

  it('the columns are the rules\': code at 4, comments at 24', () => {
    expect(fmt('lda #$35 // bank out\nsta $01\nloop:\ninc $d020 // flash\njmp loop', { code: 4, comment: 24 })).toBe(src(`
    lda #$35            // bank out
    sta $01
loop:
    inc $d020           // flash
    jmp loop
`));
  });

  it('a label with code: as typed, a line of its own, or on the code\'s line when it fits', () => {
    const typed = 'a: nop\nlonglabel: nop\nb:\nnop';
    expect(fmt(typed, { label: 'keep' })).toBe('a:      nop\nlonglabel: nop\nb:\n        nop');
    expect(fmt(typed, { label: 'own' })).toBe('a:\n        nop\nlonglabel:\n        nop\nb:\n        nop');
    expect(fmt(typed, { label: 'fit' })).toBe('a:      nop\nlonglabel:\n        nop\nb:\n        nop');
    // (a comment goes with the code; a scope's label keeps its brace)
    expect(fmt('irq: lda #1 // one', { label: 'own', comment: 20 })).toBe('irq:\n        lda #1      // one');
    expect(fmt('irq: {', { label: 'own' })).toBe('irq: {');
  });

  it('the operand after one space, or at its own column', () => {
    expect(fmt('lda   #0\nrts\nlda#$35\n.byte 1,2', { operand: 8 })).toBe('        lda     #0\n        rts\n        lda     #$35\n        .byte   1,2');
    expect(fmt('lda   #0\nlda#$35')).toBe('        lda #0\n        lda #$35');
  });

  it('what is inside { } is indented: a macro\'s code at the code column, a block in the code more', () => {
    expect(fmt(src(`
.macro Wait(n) {
ldy #n
!: dey
bne !-
.if (n > 9) {
nop
} else {
brk
}
}
start: {
.for (var i = 0; i < 3; i++) {
sta $d000 + i
}
rts
}
`), { code: 4 })).toBe(src(`
.macro Wait(n) {
    ldy #n
!:  dey
    bne !-
    .if (n > 9) {
        nop
    } else {
        brk
    }
}
start: {
    .for (var i = 0; i < 3; i++) {
        sta $d000 + i
    }
    rts
}
`));
    // (braces that close on their own line open nothing)
    expect(fmt('.for (var i = 0; i < 3; i++) { nop }\nrts', { code: 4 })).toBe('    .for (var i = 0; i < 3; i++) { nop }\n    rts');
  });

  it('the directives that define are at the label column outside every block', () => {
    const typed = '    .const A = 1\n    #import "x.asm"\n    * = $1000 "Code"\n    BasicUpstart2(start)\n.print "x"\n    SetBorder(1)\n.fill 4, 0';
    expect(fmt(typed, { code: 4 })).toBe('.const A = 1\n#import "x.asm"\n* = $1000 "Code"\nBasicUpstart2(start)\n.print "x"\n    SetBorder(1)\n    .fill 4, 0');
    expect(fmt('.const A = 1\n* = $1000', { code: 4, directives: 'code' })).toBe('    .const A = 1\n    * = $1000');
    // (as typed: a directive stays where it is, a row's values still by the rules)
    expect(fmt('.byte    $0B,$08\n  .const A = 1\nlda #1', { code: 4, directives: 'keep', lists: 'space', hex: 'lower' })).toBe('.byte    $0b, $08\n  .const A = 1\n    lda #1');
  });

  it('instructions in lower case, hex digits and the values of a row as the rules say', () => {
    expect(fmt('LDA #$Ff\nSta $D020', { mnemonics: 'lower', hex: 'lower' })).toBe('        lda #$ff\n        sta $d020');
    expect(fmt('LDA #$Ff', { mnemonics: 'keep', hex: 'upper' })).toBe('        LDA #$FF');
    expect(fmt('.byte 1,2 ,  3\n.text "a,b",$0d\nlda tbl ,x', { lists: 'space' })).toBe('        .byte 1, 2, 3\n        .text "a,b", $0d\n        lda tbl ,x');
    expect(fmt('.byte 1, 2 ,  3', { lists: 'tight' })).toBe('        .byte 1,2,3');
  });

  it('leaves strings, comments and what it does not know as they are', () => {
    expect(fmt('.text "$Ab // no"   // $Ab\n  /* lda #1\n   LDA #2 */\n     3, 4)\nlda #\'/\' // c', { hex: 'lower', comment: 0 }))
      .toBe('        .text "$Ab // no"   // $Ab\n  /* lda #1\n   LDA #2 */\n     3, 4)\n        lda #\'/\' // c');
    // (a comment alone on its line: as typed, or at a column)
    expect(fmt('  // a\nnop')).toBe('  // a\n        nop');
    expect(fmt('  // a\nx: {\n// b\n}', { commentLine: 'code', code: 4 })).toBe('    // a\nx: {\n    // b\n}');
    expect(fmt('  // a', { commentLine: 'label' })).toBe('// a');
    // (white space at a line's end goes)
    expect(fmt('nop   \n   \nrts')).toBe('        nop\n\n        rts');
  });

  it('reaches the columns with tabs when the rules say so', () => {
    expect(fmt('a: lda #1 // x\nrts', { tabs: true, tabSize: 8, comment: 24 })).toBe('a:\tlda #1\t\t// x\n\trts');
    expect(fmt('nop', { tabs: true, tabSize: 8, code: 4 })).toBe('    nop');
    expect(fmt('nop', { tabs: true, tabSize: 4, code: 10 })).toBe('\t\t  nop');
  });

  it('changes only the lines asked for, and says where a line starts', () => {
    const lines = ['start: {', 'lda #1', 'sta $d020', '', '}'];
    const r = asmFormat(lines, rules({ code: 4 }), 'kickass', { from: 2, to: 2, indentAt: 4 });
    expect(r.changes).toEqual([{ line: 2, text: ['    lda #1'] }]);
    expect(r.indent).toBe('    ');
    // (a line with code: the white space its own layout starts with; inside a block comment: none is said)
    expect(asmFormat(lines, rules({ code: 4 }), 'kickass', { from: 1, to: 0, indentAt: 5 })).toEqual({ changes: [], indent: '' });
    expect(asmFormat(['.for (;;) {', ''], rules({ code: 4 }), 'kickass', { from: 1, to: 0, indentAt: 2 }).indent).toBe('        ');
    expect(asmFormat(['/* a', 'b'], rules(), 'kickass', { indentAt: 2 }).indent).toBeNull();
    // (a line laid out already is no change)
    expect(asmFormat(['        lda #1', 'x:'], rules(), 'kickass').changes).toEqual([]);
  });

  it('is settled after one pass, and leaves Mimir\'s own template as it is', () => {
    const typed = '.macro M(a) {\nlda #a\n}\nx: lda #1 // c\n.if (1) {\nM(2)\n} else {\n.byte 1,2\n}\n';
    for (const r of [{}, { code: 4, label: 'own' as const, operand: 6, lists: 'space' as const, tabs: true }, { directives: 'keep' as const, nest: 0 }]) {
      const once = fmt(typed, r);
      expect(fmt(once, r)).toBe(once);
    }
    expect(fmt(asmTemplate('kickass', 'demo'))).toBe(asmTemplate('kickass', 'demo'));
  });

  it('the laid out source assembles to the same bytes', () => {
    const typed = '* = $1000\nstart: LDA #$0E // c\nsta $d020\nldx #0\n!: lda text,x\nbeq done\njsr $FFD2\ninx\nbne !-\ndone: rts\ntext: .byte $48,$49,0\n.macro W(n) {\nldy #n\n!: dey\nbne !-\n}\nW(3)\n';
    const bytes = (t: string) => { const r = assembleIn('kickass', { 'm.asm': t }, 'm.asm'); expect(r.errors).toEqual([]); return [...(r.prg ?? [])]; };
    const typedBytes = bytes(typed.replace('LDA', 'lda'));
    for (const r of [{}, { label: 'own' as const, operand: 8, lists: 'space' as const, hex: 'upper' as const, tabs: true }, { code: 2, nest: 8, label: 'fit' as const }])
      expect(bytes(fmt(typed, r))).toEqual(typedBytes);
  });
});

describe('format assist: 64tass', () => {
  it('lays out labels without a colon, names given a value and the blocks', () => {
    expect(fmt(src(`
border = $d020 ; the border
* = $0810
start LDA #$0e
sta border
- dex
bne -
irq .proc
pha
.if x
nop
.else
brk
.fi
.pend
wait .macro
ldy #\\1
.endm
#wait 3
wait 4
tbl .byte 1,2
`), { code: 8, comment: 24 }, '64tass')).toBe(src(`
border = $d020          ; the border
        * = $0810
start   lda #$0e
        sta border
-       dex
        bne -
irq     .proc
            pha
            .if x
                nop
            .else
                brk
            .fi
        .pend
wait    .macro
            ldy #\\1
        .endm
        #wait 3
        wait 4
tbl     .byte 1,2
`));
  });

  it('a label gets a line of its own before an instruction, never before the directive it names', () => {
    expect(fmt('loop lda #1\nwait .macro\n.endm\nv .var 3', { label: 'own', nest: 0 }, '64tass')).toBe('loop\n        lda #1\nwait    .macro\n        .endm\nv       .var 3');
  });

  it('leaves a .comment block and unknown lines as they are, and its own template', () => {
    expect(fmt('.comment\n  lda #1\n.endc\nfoo bar\nnop ; x', { comment: 0 }, '64tass')).toBe('        .comment\n  lda #1\n        .endc\nfoo bar\n        nop ; x');
    expect(fmt(asmTemplate('64tass', 'demo'), {}, '64tass')).toBe(asmTemplate('64tass', 'demo'));
  });

  it('the laid out source assembles to the same bytes', () => {
    const typed = '* = $1000\nstart lda #$0e\nsta $d020\n- dex\nbne -\nrts\ntbl .byte 1,2\nw .macro\nldy #\\1\n.endm\n#w 3\n';
    const bytes = (t: string) => { const r = assembleIn('64tass', { 'm.asm': t }, 'm.asm'); expect(r.errors).toEqual([]); return [...(r.prg ?? [])]; };
    for (const r of [{}, { label: 'own' as const, operand: 8, lists: 'space' as const, tabs: true }]) expect(bytes(fmt(typed, r, '64tass'))).toEqual(bytes(typed));
  });
});

describe('format assist: the rules as saved', () => {
  it('are made whole', () => {
    expect(asmFormatRules(null)).toEqual(DEFAULT_ASM_FORMAT);
    expect(asmFormatRules({ code: 4, label: 'own', comment: 'x', nest: -1, tabs: 1, hex: 'upper' })).toEqual({ ...DEFAULT_ASM_FORMAT, code: 4, label: 'own', hex: 'upper' });
  });
});

describe('a line cut where its statement is (the drive\'s code written over in its source)', () => {
  it('Kick Assembler: the labels and the white space before it kept, the comment after it', () => {
    expect(asmLineStatement('dloop:  inc $0300', 'kickass')).toEqual({ lead: 'dloop:  ', stmt: 'inc $0300', tail: '' });
    expect(asmLineStatement('        lda $0300   // the count', 'kickass')).toEqual({ lead: '        ', stmt: 'lda $0300', tail: '   // the count' });
    expect(asmLineStatement('\ta: !: jmp a', 'kickass')).toEqual({ lead: '\ta: !: ', stmt: 'jmp a', tail: '' });
    expect(asmLineStatement('  .byte $4d, "//", 1 // M-W', 'kickass')).toEqual({ lead: '  ', stmt: '.byte $4d, "//", 1', tail: ' // M-W' });
    // (the line's end of a file with CRLF)
    expect(asmLineStatement('  rts\r', 'kickass')).toEqual({ lead: '  ', stmt: 'rts', tail: '' });
    // a block comment in it: left to the editor
    expect(asmLineStatement('  inc $0300 /* one */', 'kickass')).toBeNull();
    expect(asmLineStatement('  inc $0300 /* on', 'kickass')).toBeNull();
    // (the statement written over: the line made again from its parts)
    const p = asmLineStatement('loop:   inc $0300   // count', 'kickass')!;
    expect(`${p.lead}dec $0301${p.tail}`).toBe('loop:   dec $0301   // count');
  });

  it('64tass: a label without its colon, a comment after ;', () => {
    expect(asmLineStatement('dstart  inc $0300 ; count', '64tass')).toEqual({ lead: 'dstart  ', stmt: 'inc $0300', tail: ' ; count' });
    expect(asmLineStatement('        jmp dstart', '64tass')).toEqual({ lead: '        ', stmt: 'jmp dstart', tail: '' });
    expect(asmLineStatement('l1:     .byte 1, 2', '64tass')).toEqual({ lead: 'l1:     ', stmt: '.byte 1, 2', tail: '' });
    // (an instruction's name alone is no label)
    expect(asmLineStatement('  nop', '64tass')).toEqual({ lead: '  ', stmt: 'nop', tail: '' });
  });
});
