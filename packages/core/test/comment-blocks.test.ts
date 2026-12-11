import { describe, expect, it } from 'vitest';
import { checkAsm } from '../src/asm-project';
import { COMMENT_TEMPLATES, commentBlockText, commentDate, commentFieldValue, commentLabelAt, commentPrefs, commentTemplate, commentTitleValue, type CommentContext, type CommentTemplate } from '../src/comment-blocks';
import type { ScriptLang } from '../src/types';

const T = (id: string) => COMMENT_TEMPLATES.find(t => t.id === id)!;
const cx: CommentContext = { now: new Date(2026, 11, 11, 9, 5), file: 'main.asm', project: 'demo', author: 'Ada', label: 'clear_screen' };
/** the template's lines with the title and values given, or its fields' own values */
function lines(t: CommentTemplate, lang: ScriptLang, title?: string, values?: string[]): string[] {
  const r = commentBlockText(t, { title: title ?? commentTitleValue(t, cx), values: values ?? t.fields.map(f => commentFieldValue(f, t, cx)) }, lang);
  if ('problem' in r) throw new Error(r.problem);
  expect(r.text.endsWith('\n')).toBe(true);
  const ls = r.text.slice(0, -1).split('\n');
  expect(ls.length).toBe(r.lines);
  return ls;
}
const problem = (t: CommentTemplate, lang: ScriptLang, title: string, values: string[]) => {
  const r = commentBlockText(t, { title, values }, lang);
  return 'problem' in r ? r.problem : null;
};
/** a program with the block above its code: the same bytes as without it, and no problem */
function sameProgram(block: string, lang: ScriptLang) {
  const code = lang === 'kickass' ? 'start: lda #1\n        sta $d020\n        rts\n' : 'start   lda #1\n        sta $d020\n        rts\n';
  const c = checkAsm({ 'main.asm': `* = $1000\n${block}${code}` }, 'main.asm', lang);
  expect(c.problems, block).toEqual([]);
  expect([...c.asm.mem.subarray(0x1000, 0x1006)], block).toEqual([0xa9, 0x01, 0x8d, 0x20, 0xd0, 0x60]);
  expect(c.names.get('start')).toBe(0x1000);
}

describe('comment blocks: the lines', () => {
  it('a routine in Kick Assembler and in 64tass: the frame 64 columns, the labels lined up', () => {
    const v = ['Clears the screen.', 'A = the character\nX = the colour', '', 'A, X', '2026-12-11'];
    expect(lines(T('routine'), 'kickass', 'clear_screen', v)).toEqual([
      `//${'='.repeat(62)}`,
      '// clear_screen',
      `//${'-'.repeat(62)}`,
      '// Description: Clears the screen.',
      '// Parameters:  A = the character',
      '//              X = the colour',
      '// Returns:',
      '// Clobbers:    A, X',
      '// Created:     2026-12-11',
      `//${'='.repeat(62)}`,
    ]);
    expect(lines(T('routine'), '64tass', 'clear_screen', v)).toEqual([
      `;${'='.repeat(63)}`, '; clear_screen', `;${'-'.repeat(63)}`, '; Description: Clears the screen.', '; Parameters:  A = the character',
      ';              X = the colour', '; Returns:', '; Clobbers:    A, X', '; Created:     2026-12-11', `;${'='.repeat(63)}`,
    ]);
  });

  it('a box: every line as wide as the frame, its right side at the edge', () => {
    const ls = lines(T('file'), 'kickass');
    expect(ls.every(l => l.length === 64)).toBe(true);
    expect(ls[0]).toBe(`// +${'-'.repeat(59)}+`);
    expect(ls[1]).toBe(`// | main.asm${' '.repeat(49)} |`);
    expect(ls.find(l => l.includes('Project:'))).toBe(`// | Project:     demo${' '.repeat(40)} |`);
    expect(ls.find(l => l.includes('Author:'))).toMatch(/^\/\/ \| Author:      Ada +\|$/);
    expect(ls.find(l => l.includes('Version:'))).toMatch(/Version: {5}1\.0 +\|$/);
  });

  it('text too long for the frame goes on in the next line, under the value, between words', () => {
    const long = 'Fills the whole screen with the character in A, row by row, all 1000 bytes of it, and the colours too';
    const ls = lines(T('routine'), 'kickass', 'clear_screen', [long, '', '', '', '']);
    const d = ls.findIndex(l => l.startsWith('// Description:'));
    expect(ls.slice(d, d + 3)).toEqual([
      '// Description: Fills the whole screen with the character in A,',
      '//              row by row, all 1000 bytes of it, and the',
      '//              colours too',
    ]);
    expect(ls.every(l => l.length <= 64)).toBe(true);
    // a word longer than the room is cut
    const cut = lines(T('routine'), 'kickass', 'x', ['y'.repeat(100), '', '', '', '']);
    expect(cut.filter(l => /y{10}/.test(l)).map(l => l.length)).toEqual([64, 64]);
    expect(cut).toContain(`//              ${'y'.repeat(4)}`);
  });

  it('a field left empty keeps its line or is left out, as the template says', () => {
    expect(lines(T('data'), 'kickass', 'table', ['', '', '', '', ''])).toContain('// Size:');
    const note = lines(T('note'), 'kickass', 'NOTE', ['Move the music', '', '']);
    expect(note.some(l => /By:|Date:/.test(l))).toBe(false);
    expect(note).toEqual([`/*${'*'.repeat(62)}`, ` * NOTE${' '.repeat(55)} *`, ` * Move the music${' '.repeat(45)} *`, ` ${'*'.repeat(61)}*/`]);
  });

  it('a block comment: Kick /* */, 64tass .comment … .endc', () => {
    expect(lines(T('macro'), 'kickass', 'Wait', ['Waits so many frames.', 'n = frames', 'Wait(50)', '2026-12-11'])).toEqual([
      '/*', ' * Wait', ' *', ' * Description: Waits so many frames.', ' * Parameters:  n = frames', ' * Example:     Wait(50)', ' * Created:     2026-12-11', ' */',
    ]);
    expect(lines(T('macro'), '64tass', 'Wait', ['Waits so many frames.', 'n = frames', 'Wait(50)', '2026-12-11'])).toEqual([
      '.comment', ' * Wait', ' *', ' * Description: Waits so many frames.', ' * Parameters:  n = frames', ' * Example:     Wait(50)', ' * Created:     2026-12-11', '.endc',
    ]);
    const note = lines(T('note'), '64tass', 'NOTE', ['x', 'Ada', '2026-12-11']);
    expect(note[0]).toBe('.comment');
    expect(note[1]).toBe('*'.repeat(64));
    expect(note.at(-2)).toBe(` ${'*'.repeat(63)}`);
    expect(note.at(-1)).toBe('.endc');
  });

  it('a title in the middle', () => {
    expect(lines(T('section'), 'kickass', 'Main loop', [])).toEqual([`//${'='.repeat(62)}`, `//${' '.repeat(27)}Main loop`, `//${'='.repeat(62)}`]);
    expect(lines(T('section'), '64tass', 'Main loop', [])[1]).toBe(`;${' '.repeat(27)}Main loop`);
  });

  it('nothing in the text ends a block comment early or reads as a mark', () => {
    const kick = lines(T('macro'), 'kickass', 'x', ['a */ b /* c', '', '', '']);
    expect(kick.filter(l => l.includes('*/'))).toEqual([' */']);
    const tass = lines(T('macro'), '64tass', 'x', ['.endc', 'x .comment', ' .ENDCOMMENT', '']);
    expect(tass.filter(l => /^\s*\.(endc|comment)/i.test(l))).toEqual(['.comment', '.endc']);
    expect(tass).toContain(';* Description: .endc');
    expect(tass).toContain(';* Parameters:  x .comment');
    expect(tass).toContain(';* Example:      .ENDCOMMENT');
    expect(kick).toContain(' * Description: a * / b /* c');
    expect(problem(T('routine'), 'kickass', '@block data', ['', '', '', '', ''])).toMatch(/Mimir's marks/);
    expect(problem(T('routine'), '64tass', 'x', ['mimir-test', '', '', '', ''])).toBeNull();
    expect(problem(T('data'), '64tass', '@script x', ['', '', '', '', ''])).toMatch(/marks/);
    // (in a block comment a line is no line comment, so an @ at its start is no mark)
    expect(problem(T('macro'), 'kickass', '@param', ['', '', '', ''])).toBeNull();
  });

  it('each template in both assemblers: the program the same, the lines in the frame', () => {
    const long = 'Fills the whole screen with the character in A, row by row */ all 1000 bytes of it .endc and the colours';
    for (const lang of ['kickass', '64tass'] as const) for (const t of COMMENT_TEMPLATES) {
      for (const values of [t.fields.map(f => commentFieldValue(f, t, cx)), t.fields.map(f => (f.kind === 'lines' ? `${long}\n\n  indented` : long))]) {
        const r = commentBlockText(t, { title: commentTitleValue(t, cx) || 'title', values }, lang);
        if ('problem' in r) throw new Error(`${t.id} ${lang}: ${r.problem}`);
        const ls = r.text.slice(0, -1).split('\n');
        expect(ls.every(l => l.length <= t.width), `${t.id} ${lang}`).toBe(true);
        expect(ls.every(l => l === l.trimEnd() && !/\t/.test(l))).toBe(true);
        sameProgram(r.text, lang);
      }
    }
  });

  it('a frame as wide as the text, fills of several characters, a rule with no fill', () => {
    const t: CommentTemplate = { ...T('file'), width: 0, top: { start: '', fill: '-=', end: '' }, divider: { start: ' ', fill: '', end: '~' }, bottom: { start: '<', fill: '-', end: '>' }, fields: [{ label: 'A', kind: 'text' }, { label: 'Long', kind: 'text' }] };
    expect(lines(t, 'kickass', 'Title', ['1', 'two'])).toEqual([
      '//-=-=-=-=-=-=-=', '// | Title     |', '// ~', '// | A:    1   |', '// | Long: two |', '//<------------>',
    ]);
  });

  it('a frame too narrow for its text, nothing to write', () => {
    expect(problem({ ...T('file'), width: 20 }, 'kickass', 'x', ['', '', '', '', ''])).toMatch(/leaves \d+ columns/);
    expect(problem({ ...T('routine'), width: 24 }, 'kickass', 'x', ['', '', '', '', ''])).toBeNull();
    expect(problem({ ...T('routine'), width: 20 }, 'kickass', 'x', ['', '', '', '', ''])).toMatch(/"Description" leaves 4 columns/);
    expect(problem(T('note'), 'kickass', '', ['', '', ''])).toMatch(/nothing to write/);
  });

  it('tabs become spaces, control characters go, line ends of Windows are read', () => {
    const ls = lines(T('routine'), 'kickass', 'a\tb', ['one\r\ntwo\u0007', '', '', '', '']);
    expect(ls[1]).toBe('// a  b');
    expect(ls).toContain('// Description: one');
    expect(ls).toContain('//              two');
  });
});

describe('comment blocks: the values at first', () => {
  it('dates in each format, with the time', () => {
    const d = new Date(2026, 0, 5, 7, 3);
    expect(commentDate(d, 'iso')).toBe('2026-01-05');
    expect(commentDate(d, 'dmy')).toBe('05.01.2026');
    expect(commentDate(d, 'mdy')).toBe('01/05/2026');
    expect(commentDate(d, 'long')).toBe('5 Jan 2026');
    expect(commentDate(d, 'iso', true)).toBe('2026-01-05 07:03');
  });

  it('each kind of field, and the title', () => {
    const t = { ...T('routine'), dateFormat: 'dmy' as const };
    expect(commentFieldValue({ label: 'C', kind: 'date' }, t, cx)).toBe('11.12.2026');
    expect(commentFieldValue({ label: 'C', kind: 'datetime' }, t, cx)).toBe('11.12.2026 09:05');
    expect(commentFieldValue({ label: 'F', kind: 'file' }, t, cx)).toBe('main.asm');
    expect(commentFieldValue({ label: 'P', kind: 'project' }, t, cx)).toBe('demo');
    expect(commentFieldValue({ label: 'A', kind: 'author' }, t, cx)).toBe('Ada');
    expect(commentFieldValue({ label: 'V', kind: 'text', value: '1.0' }, t, cx)).toBe('1.0');
    expect(commentFieldValue({ label: 'V', kind: 'lines' }, t, cx)).toBe('');
    expect(commentTitleValue(T('routine'), cx)).toBe('clear_screen');
    expect(commentTitleValue(T('file'), cx)).toBe('main.asm');
    expect(commentTitleValue(T('section'), cx)).toBe('Main loop');
    expect(commentTitleValue({ ...T('routine'), title: 'none' }, cx)).toBe('');
  });

  it('the label the block is for: on the caret\'s line or the first line of code below it', () => {
    const kick = ['', '// old note', 'clear_screen:', '        lda #$20', '', '.macro Wait(n) {', '}', '.const COUNT = 8', '.function f(x) { .return x }', '/* a', 'b */', 'loop:   inc $d020', '        rts'].join('\n');
    expect(commentLabelAt(kick, 1, 'kickass')).toBe('clear_screen');
    expect(commentLabelAt(kick, 3, 'kickass')).toBe('clear_screen');
    expect(commentLabelAt(kick, 4, 'kickass')).toBe('');
    expect(commentLabelAt(kick, 5, 'kickass')).toBe('Wait');
    expect(commentLabelAt(kick, 8, 'kickass')).toBe('COUNT');
    expect(commentLabelAt(kick, 9, 'kickass')).toBe('f');
    expect(commentLabelAt(kick, 10, 'kickass')).toBe('loop');
    expect(commentLabelAt(kick, 13, 'kickass')).toBe('');
    expect(commentLabelAt(kick, 99, 'kickass')).toBe('');
    const tass = ['; note', 'clear   lda #$20', 'wait    .macro', '        .endm', 'COUNT = 8', '        lda #1', 'nop', '.comment', 'x', '.endc', 'done:   rts', 'scroll'].join('\n');
    expect(commentLabelAt(tass, 1, '64tass')).toBe('clear');
    expect(commentLabelAt(tass, 3, '64tass')).toBe('wait');
    expect(commentLabelAt(tass, 5, '64tass')).toBe('COUNT');
    expect(commentLabelAt(tass, 6, '64tass')).toBe('');
    expect(commentLabelAt(tass, 7, '64tass')).toBe('');
    expect(commentLabelAt(tass, 8, '64tass')).toBe('done');
    expect(commentLabelAt(tass, 12, '64tass')).toBe('scroll');
  });
});

describe('comment blocks: the user\'s own templates as saved', () => {
  it('a template checked: what is wrong made right, what is not one null', () => {
    expect(commentTemplate(null)).toBeNull();
    expect(commentTemplate({ id: 'a', name: '  ' })).toBeNull();
    const t = commentTemplate({
      id: 'own-1', name: 'Mine\u0007', comment: 'odd', width: 9999, top: { start: '/'.repeat(20), fill: '-', end: 3 }, divider: 'x', left: '| ', right: ' |',
      title: 'center', titleFrom: 'typed', titleText: 'T', fields: [{ label: 'D', kind: 'nope', value: 'v' }, 7, { label: 'C', kind: 'date', value: 'kept?' }], empty: 'skip', dateFormat: 'zz',
    })!;
    expect(t).toMatchObject({ id: 'own-1', name: 'Mine', comment: 'line', width: 160, top: { start: '////////', fill: '-', end: '' }, divider: null, bottom: null, left: '| ', right: ' |', title: 'center', titleFrom: 'typed', titleText: 'T', empty: 'skip', dateFormat: 'iso' });
    expect(t.fields).toEqual([{ label: 'D', kind: 'text', value: 'v' }, { label: 'C', kind: 'date' }]);
    expect(commentTemplate({ id: 'b', name: 'b', width: 3 })!.width).toBe(16);
    expect(commentTemplate({ id: 'b', name: 'b', width: 0 })!.width).toBe(0);
    expect(commentTemplate({ id: 'b', name: 'b', fields: Array.from({ length: 40 }, () => ({ label: 'x', kind: 'text' })) })!.fields.length).toBe(24);
  });

  it('the prefs: own templates kept once each, not with a built-in id, the author and the last one', () => {
    const p = commentPrefs({ own: [{ id: 'own-1', name: 'A' }, { id: 'own-1', name: 'B' }, { id: 'routine', name: 'C' }, { id: 'own-2', name: 'D' }, 'x'], author: 'Ada\n', last: 'own-2' });
    expect(p.own.map(t => t.name)).toEqual(['A', 'D']);
    expect(p.author).toBe('Ada');
    expect(p.last).toBe('own-2');
    expect(commentPrefs(undefined)).toEqual({ own: [], author: '', last: '' });
    // a saved template makes the same lines as the template it was saved from
    for (const b of COMMENT_TEMPLATES) {
      const own = commentTemplate(JSON.parse(JSON.stringify({ ...b, id: `own-${b.id}` })))!;
      expect(lines(own, 'kickass')).toEqual(lines(b, 'kickass'));
    }
  });
});
