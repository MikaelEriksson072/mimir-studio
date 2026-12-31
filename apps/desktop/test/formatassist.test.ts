/* Format assist (spec 10.7): the lines a paste put text in, what lines typed in change with the loops around them, and
 * where the caret is once lines are laid out. */
import { describe, expect, it } from 'vitest';
import { asmFormat, asmFormatText, asmLoopSpans, DEFAULT_ASM_FORMAT, type AsmFormatRules, type ScriptLang } from '@mimir/core';
import { assistChanges, caretAfterFormat, heldSpans, holdLoops, lineEdit, moveHeld, pastedLines, touchedLines, type AssistWork, type PasteChange } from '../src/lib/formatassist';

/** a paste at a caret (nothing selected) */
const at = (line: number, column: number, text: string) => pastedLines({ startLine: line, startColumn: column, endLine: line, endColumn: column, text });

describe('the lines a paste put text in', () => {
  it('none when no line break was pasted: the line is one typed in', () => {
    expect(at(3, 5, '$d020')).toBeNull();
    expect(at(3, 1, '')).toBeNull();
  });

  it('whole lines pasted at a line\'s start: those lines, not the line that was there', () => {
    expect(at(4, 1, 'lda #1\nsta $d020\n')).toEqual({ from: 4, to: 5 });
    expect(at(4, 1, 'lda #1\r\nsta $d020\r\n')).toEqual({ from: 4, to: 5 });
    // (a line copied with nothing selected is pasted above the caret's line)
    expect(at(7, 1, 'rts\n')).toEqual({ from: 7, to: 7 });
  });

  it('lines whose last has no line break: the line the paste ended in too', () => {
    expect(at(4, 1, 'lda #1\nsta $d020')).toEqual({ from: 4, to: 5 });
    expect(at(4, 9, 'lda #1\nsta $d020\nrts')).toEqual({ from: 4, to: 6 });
  });

  it('pasted inside a line: the line it began in, and what stood after the caret on its new line', () => {
    expect(at(4, 9, 'lda #1\nsta $d020\n')).toEqual({ from: 4, to: 6 });
  });

  it('over a selection: whole lines selected leave the line after them as it was, a selection ending inside a line does not', () => {
    expect(pastedLines({ startLine: 2, startColumn: 1, endLine: 4, endColumn: 1, text: 'lda #1\n' })).toEqual({ from: 2, to: 2 });
    expect(pastedLines({ startLine: 2, startColumn: 1, endLine: 4, endColumn: 6, text: 'lda #1\n' })).toEqual({ from: 2, to: 3 });
    // (only a line break pasted at a line's start: an empty line, nothing to lay out)
    expect(at(2, 1, '\n')).toEqual({ from: 2, to: 2 });
  });
});

describe('the caret once lines are laid out', () => {
  const laid = (lines: string[], from: number, to: number, rules = DEFAULT_ASM_FORMAT) => asmFormat(lines, rules, 'kickass', { from, to }).changes;

  it('stays where it is in a line that is not laid out, a line lower for each label above it that got a line of its own', () => {
    const lines = ['start: lda #1', 'sta $d020', 'rts'];
    expect(caretAfterFormat(lines, laid(lines, 1, 2), 3, 2)).toEqual({ line: 3, column: 2 });
    const own = laid(lines, 1, 2, { ...DEFAULT_ASM_FORMAT, label: 'own' });
    expect(own[0].text).toEqual(['start:', '        lda #1']);
    expect(caretAfterFormat(lines, own, 3, 2)).toEqual({ line: 4, column: 2 });
  });

  it('at the end of a line laid out: at the end of what it became', () => {
    const lines = ['lda #1', 'STA $d020 // border'];
    const c = laid(lines, 1, 2);
    expect(c[1].text).toEqual(['        sta $d020                       // border']);
    expect(caretAfterFormat(lines, c, 2, lines[1].length + 1)).toEqual({ line: 2, column: c[1].text[0].length + 1 });
    // (white space after it only: the end too)
    expect(caretAfterFormat(['lda #1   '], laid(['lda #1   '], 1, 1), 1, 7)).toEqual({ line: 1, column: 15 });
  });

  it('inside a line laid out: after the same character, or before the same one when white space was in front of it', () => {
    const lines = ['loop: inc $d021 // flash'];
    const c = laid(lines, 1, 1), text = c[0].text[0];
    expect(text).toBe('loop:   inc $d021                       // flash');
    // right after "inc"
    expect(caretAfterFormat(lines, c, 1, 10)).toEqual({ line: 1, column: text.indexOf('inc') + 4 });
    // before "inc" (a blank in front of it), before the comment, and at the line's start
    expect(caretAfterFormat(lines, c, 1, 7)).toEqual({ line: 1, column: text.indexOf('inc') + 1 });
    expect(caretAfterFormat(lines, c, 1, 17)).toEqual({ line: 1, column: text.indexOf('//') + 1 });
    expect(caretAfterFormat(lines, c, 1, 1)).toEqual({ line: 1, column: 1 });
  });

  it('in a line that became two: in the one its text went to', () => {
    const lines = ['start: lda #1 // one'];
    const c = laid(lines, 1, 1, { ...DEFAULT_ASM_FORMAT, label: 'own' });
    expect(c[0].text.length).toBe(2);
    // after "lda", and after the label's colon
    expect(caretAfterFormat(lines, c, 1, 11)).toEqual({ line: 2, column: c[0].text[1].indexOf('lda') + 4 });
    expect(caretAfterFormat(lines, c, 1, 7)).toEqual({ line: 1, column: 7 });
  });
});

describe('the loops held on to while the text changes', () => {
  const c = (l: number, a: number, m: number, b: number, text: string): PasteChange => ({ startLine: l, startColumn: a, endLine: m, endColumn: b, text });
  const lines = ['nop', 'loop:', '    dex', '  bne loop', 'rts'], held = holdLoops(lines, [{ from: 2, to: 4, col: 2 }]);
  const after = (...ch: PasteChange[]) => heldSpans(moveHeld(held, ch)).map(l => [l.from, l.to]);

  it('go along with their first and last lines', () => {
    expect(held).toEqual([{ from: [2, 1], to: [4, 3], col: 2 }]);
    expect(after()).toEqual([[2, 4]]);
    // (typed in the lines, or white space put before them)
    expect(after(c(4, 11, 4, 11, 'x'))).toEqual([[2, 4]]);
    expect(after(c(4, 1, 4, 1, '    '))).toEqual([[2, 4]]);
    // (Return at the end of the line above, at the start of the branch's, within it)
    expect(after(c(3, 8, 3, 8, '\n    '))).toEqual([[2, 5]]);
    expect(after(c(4, 1, 4, 1, '\n'))).toEqual([[2, 5]]);
    expect(after(c(4, 6, 4, 6, '\n'))).toEqual([[2, 4]]);
    // (lines put in above, two at a time)
    expect(after(c(3, 1, 3, 1, 'a\nb\n'), c(1, 1, 1, 1, 'x\n'))).toEqual([[3, 7]]);
    // (Alt+Down on the branch: the line under it is put above it)
    expect(after(c(4, 11, 5, 4, ''), c(4, 1, 4, 1, 'rts\n'))).toEqual([[2, 5]]);
  });

  it('end where what followed them is, when the branch or the label is taken away', () => {
    expect(after(c(4, 1, 5, 1, ''))).toEqual([[2, 4]]);
    // (with the line break before it, as the last line of a text goes)
    expect(after(c(3, 8, 4, 11, ''))).toEqual([[2, 4]]);
    expect(after(c(2, 1, 3, 1, ''))).toEqual([[2, 3]]);
    expect(after(c(1, 4, 2, 6, ''))).toEqual([[2, 3]]);
    // (all of it)
    expect(after(c(2, 1, 5, 1, ''))).toEqual([]);
  });

  it('are where their text is, whatever is done to it', () => {
    let r = 7;
    const next = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % n; };
    let kept = 0;
    for (let k = 0; k < 400; k++) {
      // (the first and the last line of a loop marked with a character of their own)
      const n = 4 + next(5), a = next(n - 1), b = a + 1 + next(n - 1 - a), src = Array.from({ length: n }, (_, i) => ' '.repeat(next(4)) + (i === a ? '<' : i === b ? '>' : 'x') + 'y'.repeat(next(4)));
      let text = src.join('\n'), h = holdLoops(src, [{ from: a + 1, to: b + 1, col: 0 }]);
      for (let step = 0; step < 3; step++) {
        /** one or two changes, the last in the text first */
        const at = (i: number): [number, number] => { const s = text.slice(0, i).split('\n'); return [s.length, s[s.length - 1].length + 1]; };
        const cut = Array.from({ length: 4 }, () => next(text.length + 1)).sort((x, y) => x - y), ranges = next(2) ? [[cut[2], cut[3]], [cut[0], cut[1]]] : [[cut[1], cut[2]]];
        const put = ranges.map(() => ['', '\n', 'zz', ' ', 'z\nz', '\n\n  '][next(6)]);
        if (ranges.length > 1 && ranges[1][1] === ranges[0][0]) continue;
        const ch = ranges.map(([p, q], i): PasteChange => ({ startLine: at(p)[0], startColumn: at(p)[1], endLine: at(q)[0], endColumn: at(q)[1], text: put[i] }));
        ranges.forEach(([p, q], i) => { text = text.slice(0, p) + put[i] + text.slice(q); });
        h = moveHeld(h, ch);
        for (const [mark, end] of [['<', h[0].from], ['>', h[0].to]] as const) if (text.includes(mark)) { kept++; expect(end, `${k}.${step} ${mark}`).toEqual(at(text.indexOf(mark))); }
      }
    }
    expect(kept).toBeGreaterThan(900);
  });
});

describe('the lines touched since the loops were seen to', () => {
  /** the text put in the place of columns `a`..`b` of lines `l`..`m` */
  const c = (l: number, a: number, m: number, b: number, text: string): PasteChange => ({ startLine: l, startColumn: a, endLine: m, endColumn: b, text });
  it('typed in, put in, taken away, moved; white space only is not said', () => {
    expect(touchedLines(null, [c(4, 3, 4, 3, 'x')])).toEqual({ from: 4, to: 4 });
    expect(touchedLines(null, [c(4, 1, 4, 1, 'a\nb\n')])).toEqual({ from: 4, to: 6 });
    expect(touchedLines(null, [c(4, 1, 6, 1, '')])).toEqual({ from: 4, to: 4 });
    expect(touchedLines(null, [c(5, 1, 5, 1, '    '), c(4, 1, 4, 5, '')])).toBeNull();
    // (Alt+Down on line 7: line 8 is taken from below it and put in above it)
    expect(touchedLines(null, [c(7, 9, 8, 9, ''), c(7, 1, 7, 1, '        dey\n')])).toEqual({ from: 7, to: 8 });
  });
  it('goes along with what is done above it', () => {
    expect(touchedLines({ from: 10, to: 12 }, [c(2, 1, 2, 1, 'a\nb\n')])).toEqual({ from: 2, to: 14 });
    expect(touchedLines({ from: 10, to: 12 }, [c(3, 1, 3, 1, '  ')])).toEqual({ from: 10, to: 12 });
    expect(touchedLines({ from: 10, to: 12 }, [c(20, 1, 20, 1, 'x')])).toEqual({ from: 10, to: 20 });
    expect(touchedLines({ from: 10, to: 12 }, [c(9, 1, 14, 1, '')])).toEqual({ from: 9, to: 9 });
  });
});

const LOOPS: AsmFormatRules = { ...DEFAULT_ASM_FORMAT, loops: true };
/** the lines after what format assist changes in them */
const done = (lines: string[], o: AssistWork, rules = LOOPS, lang: ScriptLang = 'kickass') => {
  const { changes, held } = assistChanges(lines, rules, lang, o), at = new Map(changes.map(x => [x.line, x.text])), now = lines.flatMap((l, i) => at.get(i + 1) ?? [l]);
  // (the loops it says are there after it are those a reading of the text gives)
  expect(held).toEqual(rules.loops ? holdLoops(now, asmLoopSpans(now, rules, lang)) : []);
  return now;
};

describe('the loops round the lines typed in', () => {
  const body = ['loop:   lda $d012', '        cmp #$f8', '        beq *+5', '        bne loop', '        rts'];

  it('the code goes in as the branch back is left', () => {
    expect(done(body, { from: 4, to: 4, layout: true, was: [] })).toEqual(['loop:       lda $d012', '            cmp #$f8', '            beq *+5', '        bne loop', '        rts']);
    // (without the rule it stays)
    expect(done(body, { from: 4, to: 4, layout: true, was: [] }, DEFAULT_ASM_FORMAT)).toEqual(body);
  });

  it('and out again once the branch or the label is gone', () => {
    const laid = done(body, { from: 4, to: 4, layout: true, was: [] }), was = asmLoopSpans(laid, LOOPS, 'kickass');
    expect(was).toEqual([{ from: 1, to: 4, col: 8 }]);
    // (the line of the branch taken away: the loop ended where the line under it is now)
    expect(done([...laid.slice(0, 3), laid[4]], { layout: true, was })).toEqual([...body.slice(0, 3), body[4]]);
    // (typed over: another label)
    expect(done([...laid.slice(0, 3), '        bne other', laid[4]], { from: 4, to: 4, layout: true, was })).toEqual([...body.slice(0, 3), '        bne other', body[4]]);
  });

  it('without the lines laid out, only the loops are seen to, at the columns the source has', () => {
    const own = ['loop', '  LDA $d012', '  bne loop', '  rts'];
    expect(done(own, { from: 3, to: 3, layout: false, was: [] }, { ...LOOPS, nest: 2 }, '64tass')).toEqual(['loop', '    LDA $d012', '  bne loop', '  rts']);
  });

  it('the line Return began goes in with the line above it', () => {
    const lines = ['loop:', '        dex', '', '        bne loop'], o = { from: 2, to: 2, begun: 3, was: asmLoopSpans(lines, LOOPS, 'kickass') };
    expect(done(lines, { ...o, layout: true })).toEqual(['loop:', '            dex', '            ', '        bne loop']);
    expect(done(['loop:', '        dex', '        ', '        bne loop'], { ...o, layout: false })).toEqual(['loop:', '            dex', '            ', '        bne loop']);
    // (with the tabs the source has)
    expect(done(['loop:', '\tdex', '\t', '\tbne loop'], { ...o, layout: false })).toEqual(['loop:', '\t    dex', '\t    ', '\tbne loop']);
  });

  it('a line moved into a loop goes in, without its layout', () => {
    // (Alt+Down on the branch: the loop has the line under it now, and ends a line further down)
    const lines = ['a:', '            dex', '        INY', '        bne a'], was = [{ from: 1, to: 4, col: 8 }];
    expect(done(lines, { from: 3, to: 4, layout: false, was })).toEqual(['a:', '            dex', '            INY', '        bne a']);
  });

  it('a line moved or copied out of a loop, or into one less deep, goes out by the steps it brought', () => {
    // (Alt+Up on the first line of the loop, above its label; the last line of it, below the branch)
    expect(done(['        nop', '            dex', 'a:', '            dey', '        bne a'], { from: 2, to: 3, layout: false, moved: true, was: [{ from: 3, to: 5, col: 8 }] })).toEqual(['        nop', '        dex', 'a:', '            dey', '        bne a']);
    expect(done(['a:', '            dex', '        bne a', '            dey', '        rts'], { from: 3, to: 4, layout: false, moved: true, was: [{ from: 1, to: 3, col: 8 }] })).toEqual(['a:', '            dex', '        bne a', '        dey', '        rts']);
    // (copied from the inner loop to the outer one)
    const nested = ['a:', '                lda #1', 'b:', '                dex', '            bne b', '        bne a'], was = [{ from: 1, to: 6, col: 8 }, { from: 3, to: 5, col: 12 }];
    expect(done(nested, { from: 2, to: 2, layout: false, moved: true, was })).toEqual(['a:', '            lda #1', ...nested.slice(2)]);
    // (a loop of its own moved out of the loop round it, all of its lines)
    expect(done(['a:', '            inx', '        bne a', 'b:', '                dex', '            bne b', '        rts'], { from: 3, to: 6, layout: false, moved: true, was: [{ from: 1, to: 3, col: 8 }, { from: 4, to: 6, col: 12 }] })).toEqual(['a:', '            inx', '        bne a', 'b:', '            dex', '        bne b', '        rts']);
    // (put in by hand, not moved: it is where it was put)
    expect(done(['        nop', '            dex', '        rts'], { from: 2, to: 2, layout: false, was: [] })).toEqual(['        nop', '            dex', '        rts']);
    // (not a whole step more: laid out by hand)
    expect(done(['        nop', '           dex', '        rts'], { from: 2, to: 2, layout: false, moved: true, was: [] })).toEqual(['        nop', '           dex', '        rts']);
  });

  it('a loop the lines are not in is left as it stands', () => {
    const lines = ['a:', '        dex', '        bne a', 'b:', '        dey', '        bne b', '        nop'], was = asmLoopSpans(lines, LOOPS, 'kickass');
    expect(done(lines, { from: 5, to: 5, layout: true, was })).toEqual(['a:', '        dex', '        bne a', 'b:', '            dey', '        bne b', '        nop']);
    expect(done(lines, { from: 7, to: 7, layout: true, was })).toEqual(lines);
  });

  it('a label that gets a line of its own in a loop', () => {
    const lines = ['x: dex', '        bne x', '        rts'], own: AsmFormatRules = { ...LOOPS, label: 'own' };
    expect(done(lines, { from: 1, to: 1, layout: true, was: [] }, own)).toEqual(['x:', '            dex', '        bne x', '        rts']);
  });

  // The same as laying the whole source out again, whatever is done to a source that is laid out: lines typed over, put
  // in and taken away, one at a time, by a small generator that makes the same ones every time.
  for (const lang of ['kickass', '64tass'] as const) it(`gives what the whole source laid out gives, ${lang}`, () => {
    let r = lang === 'kickass' ? 11 : 12;
    const next = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % n; };
    const one = lang === 'kickass' ? '//' : ';', end = lang === 'kickass' ? ':' : '';
    const names = ['a', 'b', 'c', 'd'];
    const line = (): string => {
      const k = next(12), n = names[next(4)];
      return k < 3 ? `${n}${next(1000)}${end}`.replace(/\d+/, '') + (next(2) ? ` dex` : '') : k < 6 ? `${['bne', 'beq', 'jmp'][next(3)]} ${n}` : k === 6 ? `lda #1 ${one} why` : k === 7 ? 'rts' : k === 8 ? '' : `sta $d0${next(8)}0`;
    };
    let moved = 0, loops = 0;
    for (let k = 0; k < 60; k++) {
      let src = asmFormatText(Array.from({ length: 14 }, line).join('\n'), LOOPS, lang).split('\n');
      for (let step = 0; step < 6; step++) {
        let was = asmLoopSpans(src, LOOPS, lang);
        const at = 1 + next(src.length), what = next(3), o: AssistWork = { layout: true, was };
        if (what === 0) { src = src.map((l, i) => (i === at - 1 ? line() : l)); Object.assign(o, { from: at, to: at }); }
        else if (what === 1) { const n = 1 + next(3); src = [...src.slice(0, at - 1), ...Array.from({ length: n }, line), ...src.slice(at - 1)]; was = was.map(l => ({ ...l, from: l.from >= at ? l.from + n : l.from, to: l.to >= at ? l.to + n : l.to })); Object.assign(o, { from: at, to: at + n - 1, was }); }
        else { src = src.filter((_, i) => i !== at - 1); was = was.map(l => ({ ...l, from: l.from > at ? l.from - 1 : l.from, to: l.to > at ? l.to - 1 : l.to })).filter(l => l.to > l.from); Object.assign(o, { was }); }
        if (!src.length) break;
        const whole = asmFormatText(src.join('\n'), LOOPS, lang).split('\n'), got = done(src, o, LOOPS, lang);
        expect(got.join('\n'), `${k}.${step}: ${['typed over', 'put in', 'taken away'][what]} ${at}\n${src.join('\n')}`).toBe(whole.join('\n'));
        if (got.length !== src.length || got.some((l, i) => l !== src[i])) moved++;
        loops += was.length;
        src = got;
      }
    }
    expect(moved).toBeGreaterThan(60);
    expect(loops).toBeGreaterThan(60);
  });
});

// What an editor with format assist does (monaco/format-assist.ts), with the changes Monaco makes of each command: lines
// typed over, begun with Return, taken away, moved and copied, one after the other in the same source. Each time the
// source is as the whole of it laid out again would be, also when only the loops are seen to and what is typed is typed
// at its column.
describe('a source edited as an editor does it', () => {
  type Change = PasteChange;
  const breaks = (s: string) => s.split('\n').length - 1;
  /** the text after a change, and what is left on the lines it was on */
  const put = (lines: readonly string[], c: Change) => [...lines.slice(0, c.startLine - 1), ...(lines[c.startLine - 1].slice(0, c.startColumn - 1) + c.text + lines[c.endLine - 1].slice(c.endColumn - 1)).split('\n'), ...lines.slice(c.endLine)];

  for (const [lang, own] of [['kickass', {}], ['64tass', {}], ['kickass', { label: 'own', nest: 2, comment: 32 }], ['64tass', { nest: 0, code: 10, directives: 'code' }]] as [ScriptLang, Partial<AsmFormatRules>][])
    for (const [layout, tabs] of own.label === 'own' ? [[true, false]] : [[true, false], [false, false], [false, true]]) it(`${lang}, ${JSON.stringify(own)}, ${layout ? 'laid out' : 'only the loops'}${tabs ? ', a source with tabs' : ''}`, () => {
      // (`laid`: as the source is: one with tabs keeps them, though the rules have spaces)
      const rules: AsmFormatRules = { ...LOOPS, ...own }, laid: AsmFormatRules = { ...rules, tabs }, plain: AsmFormatRules = { ...laid, loops: false }, end = lang === 'kickass' ? ':' : '', one = lang === 'kickass' ? '//' : ';';
      let r = 41 + own.toString().length + (layout ? 1 : 0) + (lang === 'kickass' ? 0 : 7);
      const next = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % n; };
      const names = ['aa', 'bb', 'cc', 'dd'];
      const typed = (): string => { const k = next(13), n = names[next(4)]; return k < 4 ? `${n}${end}${next(2) ? ' dex' : ''}` : k < 9 ? `${['bne', 'beq', 'jmp', 'bpl'][next(4)]} ${n}` : k === 9 ? `lda #1 ${one} why` : k === 10 ? 'rts' : k === 11 ? `ldx #${next(9)}` : `sta $d0${next(8)}0`; };
      // (without the layout: as one types it at its column oneself)
      const line = () => (layout ? typed() : asmFormatText(typed(), plain, lang));
      let changed = 0, edits = 0, crossed = 0;
      for (let k = 0; k < 40; k++) {
        // (every other source has each label once with a branch to it, in any order, so that loops cross)
        const first = k % 2 ? [...names.flatMap(n => [`${n}${end}`, `  bne ${n}`]), ...Array.from({ length: 5 }, () => '  sta $d020')] : Array.from({ length: 12 }, line);
        for (let i = first.length - 1; k % 2 && i > 0; i--) { const j = next(i + 1); [first[i], first[j]] = [first[j], first[i]]; }
        let lines = asmFormatText(first.join('\n'), laid, lang).split('\n');
        let held = holdLoops(lines, asmLoopSpans(lines, rules, lang)), touched: { from: number; to: number } | null = null, brought = false;
        const change = (...c: Change[]) => { for (const x of c) lines = put(lines, x); held = moveHeld(held, c); touched = touchedLines(touched, c); brought ||= c.some(x => breaks(x.text) > 0); };
        const assist = (o: Omit<AssistWork, 'was' | 'layout'> & { layout?: boolean }) => {
          const d = assistChanges(lines, rules, lang, { layout, ...o, was: heldSpans(held) }), at = new Map(d.changes.map(x => [x.line, x.text]));
          lines = lines.flatMap((l, i) => at.get(i + 1) ?? [l]); held = d.held; touched = null; brought = false;
        };
        const moved = () => assist({ ...(touched ?? {}), moved: brought, layout: false }), max = (n: number) => lines[n - 1].length + 1;
        for (let step = 0; step < 30; step++) {
          const n = lines.length, at = 1 + next(n), what = n > 30 ? 2 : next(8), before = lines.join('\n');
          let did = '';
          if (what === 0) {
            // Return at a line's end, a line typed, and the caret goes elsewhere
            did = `Return after ${at}`;
            change({ startLine: at, startColumn: max(at), endLine: at, endColumn: max(at), text: '\n' }); assist({ from: at, to: at, begun: at + 1 });
            const to = at + 1 + lines.length - n - 1, text = line(); did += `, ${text}`;
            change({ startLine: to, startColumn: 1, endLine: to, endColumn: max(to), text }); assist({ from: to, to });
          } else if (what === 1) { const text = line(); did = `typed over ${at}: ${text}`; change({ startLine: at, startColumn: 1, endLine: at, endColumn: max(at), text }); assist({ from: at, to: at }); }
          else if (what === 2 || what === 3) {
            // Ctrl+Shift+K
            if (n < 3) continue;
            did = `taken away ${at}`;
            change(at < n ? { startLine: at, startColumn: 1, endLine: at + 1, endColumn: 1, text: '' } : { startLine: at - 1, startColumn: max(at - 1), endLine: at, endColumn: max(at), text: '' }); moved();
          } else if (what === 4 && at < n) {
            // Alt+Down: the line under it is put above it
            did = `down ${at}`; const under = lines[at];
            change({ startLine: at, startColumn: max(at), endLine: at + 1, endColumn: max(at + 1), text: '' }, { startLine: at, startColumn: 1, endLine: at, endColumn: 1, text: under + '\n' }); moved();
          } else if (what === 5 && at > 1) {
            did = `up ${at}`; const over = lines[at - 2];
            change({ startLine: at, startColumn: max(at), endLine: at, endColumn: max(at), text: '\n' + over }, { startLine: at - 1, startColumn: 1, endLine: at, endColumn: 1, text: '' }); moved();
          } else if (what === 6) { did = `copied ${at}`; change({ startLine: at, startColumn: 1, endLine: at, endColumn: 1, text: lines[at - 1] + '\n' }); moved(); }
          else if (what === 7 && at + 2 <= n) { did = `taken away ${at}..${at + 1}`; change({ startLine: at, startColumn: 1, endLine: at + 2, endColumn: 1, text: '' }); moved(); }
          else continue;
          edits++;
          const want = asmFormatText(lines.join('\n'), laid, lang), now = lines.join('\n');
          expect(now, `${k}.${step}: ${did}\n--- before\n${before}\n--- now\n${now}\n--- should be\n${want}`).toBe(want);
          expect(held, `${k}.${step}`).toEqual(holdLoops(lines, asmLoopSpans(lines, rules, lang)));
          if (now !== before) changed++;
          const s = heldSpans(held);
          if (s.some(a => s.some(b => b.from > a.from && b.from < a.to && b.to > a.to))) crossed++;
        }
      }
      expect(edits).toBeGreaterThan(900);
      expect(changed).toBeGreaterThan(700);
      expect(crossed).toBeGreaterThan(20);
    });
});

describe('an edit of what changes in a line', () => {
  it('is only that', () => {
    expect(lineEdit('        dex // x', '            dex // x')).toEqual({ a: 8, b: 8, text: '    ' });
    expect(lineEdit('            dex', '        dex')).toEqual({ a: 8, b: 12, text: '' });
    expect(lineEdit('LDA #1', 'lda #1')).toEqual({ a: 0, b: 3, text: 'lda' });
    expect(lineEdit('same', 'same')).toEqual({ a: 4, b: 4, text: '' });
    for (const [a, b] of [['', '  x'], ['aaa', 'aa'], ['aa', 'aaa'], ['x: dex', 'x:\n   dex'], ['abc', '']]) { const e = lineEdit(a, b); expect(a.slice(0, e.a) + e.text + a.slice(e.b)).toBe(b); }
  });
});
