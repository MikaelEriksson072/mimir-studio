/* Format assist (spec 10.7): an Assembler source's lines laid out by the user's rules. */
import { describe, expect, it } from 'vitest';
import { asmFormat, asmFormatRules, asmFormatText, asmLineStatement, DEFAULT_ASM_FORMAT, type AsmFormatRules } from '../src/asm-format';
import { asmLoopMoves, asmLoopSpans, type AsmLoopSpan } from '../src/asm-loop-moves';
import { asmTemplate } from '../src/asm-project';
import { ASM_TEMPLATES, asmTemplateText } from '../src/asm-templates';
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

/** a source with these lines in place of those they are for */
const put = (text: string, ch: readonly { line: number; text: string[] }[]) => { const l = text.split('\n'); for (const c of [...ch].reverse()) l.splice(c.line - 1, 1, ...c.text); return l.join('\n'); };
/** code at 4, comments at 24, the code of loops a step in */
const LOOPS: Partial<AsmFormatRules> = { code: 4, comment: 24, loops: true };

describe('format assist: the code of a loop a step further in', () => {
  it('from the label to the branch back to it; what is around it stays, the comments at their column', () => {
    expect(fmt(src(`
ldx #0
loop:
lda text,x // a letter
sta $0400,x
inx
cpx #40
bne loop // round
rts
`), LOOPS)).toBe(src(`
    ldx #0
loop:
        lda text,x      // a letter
        sta $0400,x
        inx
        cpx #40
    bne loop            // round
    rts
`));
  });

  it('a label with code on its line, and loops within loops', () => {
    expect(fmt(src(`
ldy #7
!row: ldx #39
!: sta $0400,x
dex
bpl !-
dey
bne !row-
!: jmp !-
`), LOOPS)).toBe(src(`
    ldy #7
!row:   ldx #39
!:          sta $0400,x
            dex
        bpl !-
        dey
    bne !row-
!:  jmp !-
`));
  });

  it('a block in a loop goes with it, a loop in a block has its own; a brace alone, a label\'s brace', () => {
    expect(fmt(src(`
wait: lda $d012
.if (FAST) {
ldx #3
!: dex
bne !-
}
{
nop
}
part: {
nop
}
cmp #100
bne wait
`), LOOPS)).toBe(src(`
wait:   lda $d012
        .if (FAST) {
            ldx #3
        !:      dex
            bne !-
        }
    {
        nop
    }
part: {
        nop
}
        cmp #100
    bne wait
`));
  });

  it('a comment alone on its line goes with the code of the loop it stands over, and stays elsewhere', () => {
    const typed = src(`
    // before it
    ldx #0
// at the edge
loop:
    // a letter
    lda text,x
    inx

        // further in: as typed
    cpx #40
    // round
    bne loop
    // after it
    rts
`);
    expect(fmt(typed, LOOPS)).toBe(src(`
    // before it
    ldx #0
// at the edge
loop:
        // a letter
        lda text,x
        inx

        // further in: as typed
        cpx #40
    // round
    bne loop
    // after it
    rts
`));
    // (and out again with the rule off)
    expect(fmt(fmt(typed, LOOPS), { ...LOOPS, loops: false })).toBe(typed.replace('        // further in: as typed', '    // further in: as typed'));
    // comments at the code's column by the rules
    expect(fmt('l:\n// one\ndex\nbne l\n// two', { ...LOOPS, commentLine: 'code' })).toBe('l:\n        // one\n        dex\n    bne l\n    // two');
  });

  it('steps by the blocks\' step, 4 when that is 0; tabs', () => {
    const typed = 'l: inx\ndex\nbne l';
    expect(fmt(typed, { code: 8, nest: 2, loops: true })).toBe('l:        inx\n          dex\n        bne l');
    expect(fmt(typed, { code: 8, nest: 0, loops: true })).toBe('l:          inx\n            dex\n        bne l');
    expect(fmt(typed, { code: 8, nest: 8, tabs: true, tabSize: 8, loops: true })).toBe('l:\t\tinx\n\t\tdex\n\tbne l');
  });

  it('64tass: anonymous labels, a .proc, a loop of the assembler\'s own in it', () => {
    expect(fmt(src(`
clear .proc
ldx #0
- sta $0400,x
.rept 2
inx
.next
bne -
rts
.pend
`), LOOPS, '64tass')).toBe(src(`
clear .proc
        ldx #0
    -       sta $0400,x
            .rept 2
                inx
            .next
        bne -
        rts
      .pend
`));
  });

  it('is off by default; on the ready-made code of both languages it is settled at once, comes back, and changes no byte', () => {
    expect(DEFAULT_ASM_FORMAT.loops).toBe(false);
    let changed = 0;
    for (const t of ASM_TEMPLATES) for (const lang of ['kickass', '64tass'] as const) {
      let text: string;
      // (those that take in a tune or a picture are left)
      try { text = `${lang === '64tass' ? '        ' : ''}* = $1000\n${asmTemplateText(t.id, lang, {}, null)}`; } catch { continue; }
      const bytes = (s: string) => { const r = assembleIn(lang, { 'm.asm': s }, 'm.asm'); return [r.errors, Buffer.from(r.prg ?? []).toString('hex')]; };
      const plain = fmt(text, {}, lang), looped = fmt(text, { loops: true }, lang), tag = `${t.id} ${lang}`;
      if (looped !== plain) changed++;
      expect(bytes(looped), tag).toEqual(bytes(text));
      expect(fmt(looped, { loops: true }, lang), tag).toBe(looped);
      expect(fmt(looped, {}, lang), tag).toBe(plain);
      // (and only its loops moved, as the template has its lines)
      const moves = (s: string, on: boolean) => put(s, asmLoopMoves(s.split('\n'), rules(), lang, { on })), typed = moves(text, true);
      expect(bytes(typed), tag).toEqual(bytes(text));
      expect(moves(typed, true), tag).toBe(typed);
      expect(moves(typed, false).replace(/ +(?=\/\/|;)/g, ' '), tag).toBe(text.replace(/ +(?=\/\/|;)/g, ' '));
    }
    expect(changed).toBeGreaterThan(5);
  });

  it('a line typed after the jump that ends it stands where the code does; one in it a step in', () => {
    const typed = ['    ldx #0', 'loop:', '    lda text,x', '    inx', '    bne loop', ''];
    const at = (n: number) => asmFormat(typed, rules(LOOPS), 'kickass', { from: n, to: n, indentAt: n }).indent;
    expect([2, 3, 4, 5, 6].map(at)).toEqual(['', '        ', '        ', '    ', '    ']);
    // (only the line asked for changes, with the comments over it)
    expect(asmFormat(typed, rules(LOOPS), 'kickass', { from: 3, to: 3 }).changes).toEqual([{ line: 3, text: ['        lda text,x'] }]);
  });
});

describe('format assist: loops moved in and out where they stand', () => {
  const moved = (text: string, o: Partial<Parameters<typeof asmLoopMoves>[3]> = {}, r: Partial<AsmFormatRules> = LOOPS, lang: 'kickass' | '64tass' = 'kickass') => put(text, asmLoopMoves(text.split('\n'), rules(r), lang, { on: true, ...o }));

  it('whatever columns the source has: only the code of the loops goes, and back again', () => {
    const typed = src(`
  ldx #0
loop:
  LDA text , x     // a letter
  inx
  cpx #40 // forty
  bne loop
  rts
`);
    const want = src(`
  ldx #0
loop:
      LDA text , x // a letter
      inx
      cpx #40           // forty
  bne loop
  rts
`).replace('cpx #40           // forty', 'cpx #40 // forty');
    expect(moved(typed)).toBe(want);
    expect(moved(want)).toBe(want);
    // (a comment that was pushed along stays where it got to: its old column is not known)
    expect(moved(want, { on: false }).split('\n').map(l => l.replace(/ +\/\//, ' //'))).toEqual(typed.split('\n').map(l => l.replace(/ +\/\//, ' //')));
  });

  it('does what the layout does on a source laid out by the rules, both ways', () => {
    const text = fmt(src(`
start: ldy #7
!row: ldx #39 // columns
!: lda text,x
.if (X > 2) {
clc
adc #1
}
// store it
sta $0400,x // here
dex
bpl !-
name: {
nop
}
dey
bne !row-
rts
text: .byte 1
`), { ...LOOPS, loops: false });
    const looped = fmt(text, LOOPS);
    expect(looped).not.toBe(text);
    expect(moved(text)).toBe(looped);
    expect(moved(looped, { on: false })).toBe(text);
    expect(moved(looped)).toBe(looped);
    expect(moved(text, { on: false })).toBe(text);
  });

  it('only the loops asked for, with those that overlap them; not the lines kept', () => {
    const text = 'a:\n    dex\n    bne a\nb:\n    inx\nc:\n    dey\n    bne c\n    bne b';
    expect(moved(text, { touch: l => l.from === 1 })).toBe('a:\n        dex\n    bne a\nb:\n    inx\nc:\n    dey\n    bne c\n    bne b');
    expect(moved(text, { touch: l => l.from === 6 })).toBe('a:\n    dex\n    bne a\nb:\n        inx\nc:\n            dey\n        bne c\n    bne b');
    expect(moved(text, { keep: n => n === 5 })).toBe('a:\n        dex\n    bne a\nb:\n    inx\nc:\n            dey\n        bne c\n    bne b');
  });

  it('a loop closed around one that is in already, and one that lost its outer loop', () => {
    const inner = 'b:\n    inx\nc:\n        dey\n    bne c\n    bne b';
    expect(moved(inner)).toBe('b:\n        inx\nc:\n            dey\n        bne c\n    bne b');
    // the outer branch is gone: by where the loops were, its code goes out, the inner one stays in its own
    const both = 'b:\n        inx\nc:\n            dey\n        bne c\n    bne b', was: AsmLoopSpan[] = asmLoopSpans(both.split('\n'), rules(LOOPS), 'kickass');
    expect(was).toEqual([{ from: 1, to: 6, col: 4 }, { from: 3, to: 5, col: 4 }]);
    expect(moved(both.replace('bne b', 'rts'), { gone: [was[0]] })).toBe('b:\n    inx\nc:\n        dey\n    bne c\n    rts');
    // and no loop at all
    expect(moved('a:\n        dex\n    rts', { gone: [{ from: 1, to: 3, col: 4 }] })).toBe('a:\n    dex\n    rts');
    expect(moved('a:\n    dex\n    rts', { gone: [{ from: 1, to: 3, col: 4 }] })).toBe('a:\n    dex\n    rts');
  });

  it('loops that cross, or of which one begins where another ends, are counted from the jump that ends the last', () => {
    const cross = 'a:\n    dex\nb:\n    inx\n    bne a\n    iny\n    bne b\n    rts', at = 'a:\n    dex\nb:  bne a\n    iny\n    bne b\n    rts';
    const crossed = 'a:\n        dex\nb:\n            inx\n        bne a\n        iny\n    bne b\n    rts', met = 'a:\n        dex\nb:      bne a\n        iny\n    bne b\n    rts';
    for (const [text, want] of [[cross, crossed], [at, met]]) {
      expect(moved(text)).toBe(want);
      expect(moved(want)).toBe(want);
      expect(moved(want, { on: false })).toBe(text);
    }
    // (the second is gone, its label taken away: the jump that ends the first goes out, and the code before it stays)
    const was = asmLoopSpans(crossed.split('\n'), rules(LOOPS), 'kickass');
    expect(was).toEqual([{ from: 1, to: 5, col: 4 }, { from: 3, to: 7, col: 4 }]);
    expect(moved(crossed.replace('b:\n', '//\n'), { gone: [was[1]] })).toBe('a:\n        dex\n//\n        inx\n    bne a\n    iny\n    bne b\n    rts');
    expect(moved(met.replace('b:      ', '        '), { gone: [{ from: 3, to: 5, col: 4 }] })).toBe('a:\n        dex\n    bne a\n    iny\n    bne b\n    rts');
    // (the first is gone, its jump taken away)
    expect(moved(crossed.replace('        bne a\n', ''), { gone: [{ ...was[0], to: 5 }] })).toBe('a:\n    dex\nb:\n        inx\n        iny\n    bne b\n    rts');
  });

  it('a line laid out by hand is left, and a label with code right after it gets room', () => {
    expect(moved('a:\n  dex\n    inx\n      iny\n    bne a')).toBe('a:\n  dex\n        inx\n      iny\n    bne a');
    expect(moved('a: dex\n    inx\n    bne a')).toBe('a:      dex\n        inx\n    bne a');
    expect(moved('averylonglabel: dex\n    inx\n    bne averylonglabel')).toBe('averylonglabel: dex\n        inx\n    bne averylonglabel');
  });

  it('a line with tabs keeps them, whatever the rules reach the columns with, and comes back as it was', () => {
    const text = '\tldx #0\na:\tdex\t// why\n\t// over\n\tinx\n\tbne a', spaces = { ...LOOPS, tabSize: 8 };
    const inn = '\tldx #0\na:\t    dex\t// why\n\t    // over\n\t    inx\n\tbne a';
    expect(moved(text, {}, spaces)).toBe(inn);
    expect(moved(inn, { on: false }, spaces)).toBe(text);
    // (a comment the code reaches is pushed along)
    expect(moved(text, {}, { ...LOOPS, tabSize: 4 })).toBe('\tldx #0\na:\t\tdex // why\n\t\t// over\n\t\tinx\n\tbne a');
    // (one with spaces has spaces, or tabs by the rule)
    expect(moved('a:\n        dex\n        bne a', {}, spaces)).toBe('a:\n            dex\n        bne a');
    expect(moved('a:\n        dex\n        bne a', {}, { ...spaces, tabs: true })).toBe('a:\n\t    dex\n        bne a');
  });

  it('comments, block comments and directives at the edge stay', () => {
    const text = 'a:\n// edge\n    // over\n    dex\n/* one\n    two */\n.const X = 1\n    inx\n#if Y\n    iny\n#endif\n    bne a';
    expect(moved(text)).toBe('a:\n// edge\n        // over\n        dex\n/* one\n    two */\n.const X = 1\n        inx\n#if Y\n        iny\n#endif\n    bne a');
    expect(moved(moved(text), { on: false })).toBe(text);
  });
});

describe('format assist: the rules as saved', () => {
  it('are made whole', () => {
    expect(asmFormatRules(null)).toEqual(DEFAULT_ASM_FORMAT);
    expect(asmFormatRules({ loops: true }).loops).toBe(true);
    expect(asmFormatRules({ loops: 1 }).loops).toBe(false);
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
