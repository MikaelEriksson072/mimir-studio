/* Where an Assembler source's jumps go and the loops they make (spec 10.7), read from its text alone. */
import { describe, expect, it } from 'vitest';
import { asmFlow, asmFlowPlaces, asmFlowProgram, asmInLoop, checkAsm, type AsmFlow } from '../src';
import { jumpsAgainst, LABEL_CASES, wholeLabels, type LabelLang } from './helpers/label-cases';

const flow = (text: string, lang: LabelLang = 'kickass') => asmFlow(text.split('\n'), lang);
/** the jumps as `line ref > line of the label` (`?`: the text does not say; `~`: a guess) */
const to = (f: AsmFlow) => f.jumps.map(j => `${j.line} ${j.ref} > ${j.to ? `${j.maybe ? '~' : ''}${j.to.line}` : '?'}`);
/** the loops as `label@first line-last line` */
const loops = (f: AsmFlow) => f.loops.map(l => `${l.label.name}@${l.label.line}-${l.jump.line}`);

describe('where the jumps go: against what is assembled', () => {
  it.each(LABEL_CASES.map(c => [c.lang, c.name, c] as const))('%s: %s', (_, __, c) => {
    const r = jumpsAgainst(c.text, c.lang), called = c.name === 'a macro without its own: the ones where it is called';
    expect(r.wrong).toEqual([]);
    // (a macro's `-` where it is called: the only one the text has no label for)
    expect(r.silent.length).toBe(called ? 1 : 0);
    if (!called) expect(r.right + r.guessed.right).toBeGreaterThan(0);
  });

  it.each(['kickass', '64tass'] as const)('%s: programs put together by chance', lang => {
    let right = 0, lost = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { text, lost: gone } = wholeLabels(seed, lang), r = jumpsAgainst(text, lang);
      expect(r.wrong, `seed ${seed}\n${text}`).toEqual([]);
      right += r.right;
      // (64tass: a macro's `-` with none of its own is where it is called; Kick Assembler's are always said)
      if (lang === 'kickass') expect(r.silent, `seed ${seed}\n${text}`).toEqual([]);
      // a counted label the assembler does not find is not made up
      for (const l of gone) if (/^!?[a-z]?[-+]/.test(l.ref)) {
        const j = asmFlow(l.text.split('\n'), lang).jumps.find(x => x.line === l.line && x.ref === l.ref);
        if (j?.to && !j.maybe) expect.fail(`seed ${seed}: ${l.line}: ${l.ref} goes nowhere, not to line ${j.to.line}\n${l.text}`);
        lost++;
      }
    }
    expect(right).toBeGreaterThan(1000);
    expect(lost).toBeGreaterThan(500);
  }, 30_000);
});

describe('where the jumps go: what is said of them', () => {
  it('the columns of the jump, of what it goes to and of its label', () => {
    const f = flow('  ldx #5\nloop:   dex // on\n        bne loop        // round\n        jmp   done\n done:  rts');
    expect(f.jumps).toEqual([
      { line: 3, col: 8, end: 16, mn: 'bne', ref: 'loop', refCol: 12, always: false, maybe: false, to: { name: 'loop', line: 2, col: 0, end: 5 } },
      { line: 4, col: 8, end: 18, mn: 'jmp', ref: 'done', refCol: 14, always: true, maybe: false, to: { name: 'done', line: 5, col: 1, end: 6 } },
    ]);
    const t = flow('-       dex\n        bne -\nloop    inx\n        jmp loop ; on', '64tass');
    expect(t.jumps.map(j => [j.mn, j.ref, j.refCol, j.to])).toEqual([['bne', '-', 12, { name: '-', line: 1, col: 0, end: 1 }], ['jmp', 'loop', 12, { name: 'loop', line: 3, col: 0, end: 4 }]]);
  });

  it('Kick Assembler: several statements on a line, an .if before one, capitals and .abs', () => {
    expect(to(flow('a: inx; bne a; beq b\n.if (X > (1+2)) bne a\nelse beq b\nb: JMP.abs a\n{ dex; bpl a }'))).toEqual(['1 a > 1', '1 b > 4', '2 a > 1', '3 b > 4', '4 a > 1', '5 a > 1']);
  });

  it('not in a comment, a string or a preprocessor line', () => {
    expect(to(flow('a: nop // bne a\n/* bne a\n jmp a */ beq a\n.print "bne a"\n#define bne\n.byte \'"\' ; bne a'))).toEqual(['3 a > 1', '6 a > 1']);
    expect(to(flow('a nop ; bne a\n .comment\n bne a\n .endc\n .text "bne a"\n bne a', '64tass'))).toEqual(['6 a > 1']);
  });

  it('names in scopes: the nearest one around, name.label, @name, a label that is *', () => {
    const f = flow('loop: nop\none: {\nloop: nop\n bne loop\ntwo: {\n bne loop\ndeep: nop\n}\n}\n bne loop\n jmp one.loop\n jmp one.two.deep\n{\n@out: nop\n}\n jmp out\n.label here = *\n jmp here\n.namespace far {\nin: nop\n}\n jmp far.in');
    expect(to(f)).toEqual(['4 loop > 3', '6 loop > 3', '10 loop > 1', '11 one.loop > 3', '12 one.two.deep > 7', '16 out > 14', '18 here > 17', '22 far.in > 20']);
    const t = flow('one .block\nin nop\n bne in\n .bend\n jmp one.in\nhere = *\n jmp here\n bne in', '64tass');
    expect(to(t)).toEqual(['3 in > 2', '5 one.in > 2', '7 here > 6', '8 in > 2']);
  });

  it('itself; and what the text does not say: an address, *-3, another file\'s label, through a vector', () => {
    expect(to(flow(' jmp *\n jmp $c000\n bne *-3\n jmp other\n jmp ($0314)\n jmp (vec)+1\na: jmp a+1'))).toEqual(['1 * > 1', '2 $c000 > ?', '3 *-3 > ?', '4 other > ?', '6 (vec)+1 > ?', '7 a+1 > ?']);
  });

  it('a guess: from outside into an .if\'s lines or past an #if\'s labels, and a name that is there twice', () => {
    expect(to(flow('- nop\n .if X\n- inx\n bne -\n .else\n- iny\n .fi\n bne -\n bne --', '64tass'))).toEqual(['4 - > 3', '8 - > ~6', '9 -- > ~3']);
    expect(to(flow('!: nop\n#if X\n!: inx\n bne !-\n#else\n!: iny\n#endif\n bne !-\n bne !---\n#if Y\nb: nop\n#else\nb: inx\n#endif\n jmp b'))).toEqual(['4 !- > 3', '8 !- > ~6', '9 !--- > ~1', '15 b > ~13']);
    // (there twice: the nearest, counted in code, so that it is the same one when a label gets a line of its own)
    expect(to(flow('a: nop\nb: inx\n bne a\na: dex\n rts'))).toEqual(['3 a > ~4']);
    expect(to(flow('a: nop\nb: inx\n bne a\n iny\na: dex\n rts'))).toEqual(['3 a > ~1']);
    expect(to(flow('a:\n nop\nb:\n inx\n bne a\n iny\na:\n dex\n rts'))).toEqual(['5 a > ~1']);
    expect(to(flow('a\n nop\nb\n inx\n bne a\n iny\na\n dex\n rts', '64tass'))).toEqual(['5 a > ~1']);
    // (a loop's rounds each have the label: past them the text cannot count)
    expect(to(flow('- nop\n .rept 2\n- inx\n bne -\n .next\n bne -\n bne --', '64tass'))).toEqual(['4 - > 3', '6 - > ~3', '7 -- > ~1']);
  });

  it('what the text does not say, from the program as it was assembled', () => {
    const src = '* = $1000\nstart: lda #0\n bne *-2\n jmp $1007\n jmp far\n#if ON\n!: nop\n#endif\n bne !-\n!: nop\n jmp start';
    const vfs = { 'm.asm': `${src.replace('#if ON', '#if !ON')}\n#import "f.asm"`, 'f.asm': 'nop\nfar: rts' };
    const c = checkAsm(vfs, 'm.asm', 'kickass'), was = vfs['m.asm'].split('\n');
    expect(c.problems).toEqual([]);
    const said = (now: string[], text?: { was: string[]; now: string[] }) => {
      const f = asmFlow(now, 'kickass'), places = asmFlowPlaces(f, asmFlowProgram(c, 'm.asm', text));
      return f.jumps.map((j, i) => `${j.line} ${j.ref} > ${places.has(i) ? `${places.get(i)!.file}:${places.get(i)!.line}` : j.to?.line ?? '?'}`);
    };
    // (typed in since: the lines below are where they are now, a new one is not known)
    const now = [...was.slice(0, 4), ' bne *-8', ' nop', ...was.slice(4)];
    expect(said(now, { was, now })).toEqual(['3 *-2 > m.asm:2', '4 $1007 > m.asm:7', '5 *-8 > ?', '7 far > f.asm:2', '11 !- > m.asm:9', '13 start > 2']);
    expect(said(was)).toEqual(['3 *-2 > m.asm:2', '4 $1007 > m.asm:5', '5 far > f.asm:2', '9 !- > m.asm:7', '11 start > 2']);
  });
});

describe('the loops', () => {
  it('from the label to the last jump back to it, one in the other', () => {
    const f = flow('init: ldy #3\nouter:\n ldx #0\ninner: lda $0400,x\n beq skip\n sta $0500,x\nskip: inx\n bne inner\n dey\n bne outer\n rts');
    expect(loops(f)).toEqual(['outer@2-10', 'inner@4-8']);
    // (the line of the jump that ends a loop is not in it)
    expect(f.depth).toEqual([0, 1, 1, 2, 2, 2, 2, 1, 1, 0, 0]);
  });

  it('two jumps back to one label: the loop goes to the last; a jump ahead makes none, nor one to itself', () => {
    expect(loops(flow('a: inx\n bne a\n iny\n bne a\n beq b\nb: rts\n!: bne !-\n jmp *'))).toEqual(['a@1-4']);
  });

  it('code that ends on the way: only when a branch before it in the loop goes past it', () => {
    expect(loops(flow('a: lda #1\n rts\n nop\n bne a'))).toEqual([]);
    expect(loops(flow('a: lda #1\n bne on\n rts\non: dex\n bne a'))).toEqual(['a@1-5']);
    expect(loops(flow('a: lda #1\n bne *+3\n rts\n dex\n bne a'))).toEqual(['a@1-5']);
    // (the last jump back that holds: the routine after it is another's)
    expect(loops(flow('err: inc $d020\n jmp err\nmain: lda #1\n beq err\n rts'))).toEqual(['err@1-2']);
  });

  it('not across a new address, nor from another block or a macro\'s lines', () => {
    expect(loops(flow('a: nop\n* = $2000\n bne a'))).toEqual([]);
    expect(loops(flow('a: nop\n{\n bne a\n}\n'))).toEqual([]);
    // (a macro written in between is not code on the way)
    expect(loops(flow('a: nop\n.macro M() {\n rts\n}\n M()\n bne a'))).toEqual(['a@1-6']);
    expect(loops(flow('l nop\nm .macro\n rts\n .endm\n bne l', '64tass'))).toEqual(['l@1-5']);
  });

  it('in a block: its own depth, and the lines in the blocks of a loop are in it too', () => {
    const f = flow('.for (var i=0; i<3; i++) {\n ldx #0\n!: dex\n bne !-\n}\nl: nop\n.if (true) {\n inx\n .if (true) {\n iny\n }\n}\n bne l');
    expect(loops(f)).toEqual(['!@3-4', 'l@6-13']);
    expect(f.depth).toEqual([0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0]);
    expect(f.depth.map((_, i) => asmInLoop(f, i + 1))).toEqual([false, false, true, false, false, true, true, true, true, true, true, true, false]);
    expect(f.blocks.map(b => [b.parent, b.line, b.named])).toEqual([[-1, 0, false], [0, 1, false], [0, 7, false], [2, 9, false]]);
  });

  it('a label after code on its line: that line is not in the loop', () => {
    expect(flow(' ldx #3; !: dex\n nop\n bne !-').depth).toEqual([0, 1, 0]);
  });

  it('from the program: a macro\'s lines, a loop\'s rounds, code that runs somewhere else', () => {
    const src = ['* = $1000', '.macro M() {', ' ldx #2', ' dex', ' bne *-1', '}', 'a: M()', ' bne *-3', '.for (var i=0; i<2; i++) {', ' iny', ' bne *-1', '}', '.pseudopc $c000 {', ' inx', ' jmp $c000', '}', ' M()', ' jmp $1000'];
    const c = checkAsm({ 'm.asm': src.join('\n') }, 'm.asm', 'kickass'), f = asmFlow(src, 'kickass'), places = asmFlowPlaces(f, asmFlowProgram(c, 'm.asm'));
    expect(c.problems).toEqual([]);
    expect(f.jumps.map((j, i) => `${j.line} > ${places.get(i)?.line}`)).toEqual(['5 > 4', '8 > 7', '11 > 10', '15 > 14', '18 > 7']);
  });

  it('an empty source, and one with every line broken', () => {
    expect(flow('')).toEqual({ jumps: [], loops: [], labels: [], depth: [0], block: [0], blocks: [{ parent: -1, line: 0, named: false }] });
    for (const lang of ['kickass', '64tass'] as const) {
      const f = flow('}\n)) bne\n } } {\n.if (\n"bne a\n/* bne\n!\n+- -\n.bend\n .fi\n .endm\n#endif\n#else', lang);
      expect(f.depth).toHaveLength(13);
      expect(f.jumps).toEqual([]);
    }
  });
});
