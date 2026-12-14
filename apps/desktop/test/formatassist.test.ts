/* Format assist (spec 10.7): the lines a paste put text in, and where the caret is once lines are laid out. */
import { describe, expect, it } from 'vitest';
import { asmFormat, DEFAULT_ASM_FORMAT } from '@mimir/core';
import { caretAfterFormat, pastedLines } from '../src/lib/formatassist';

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
