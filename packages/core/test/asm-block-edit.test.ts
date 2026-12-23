/* A marked block with no script copied and deleted (the line over it: ⧉ Copy…, ✕ Delete…, spec 10.7): its lines with what
 * Insert block writes above its mark, the copy under names of its own, and what a deletion takes away. */
import { describe, expect, it } from 'vitest';
import { asmBlockCopy, asmBlockCopyName, asmBlockLines, asmBlockMarks, asmBlockRemoval, asmBlockText, asmLoneMarks, asmScriptBlocks, blockWorld, checkAsm, type AsmBlockLines, type ScriptLang } from '../src';

const L = (...l: string[]) => l.join('\n');
const filesOf = (text: string) => [{ path: 'main.asm', text }];
const world = (text: string, lang: ScriptLang = 'kickass') => blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), filesOf(text), lang);
const block = (text: string, nth = 0, lang: ScriptLang = 'kickass') => asmBlockLines(text, asmBlockMarks(filesOf(text)).marks[nth], lang) as AsmBlockLines;
/** the source with the copy in it */
const copied = (text: string, name: string, nth = 0, lang: ScriptLang = 'kickass') => {
  const c = asmBlockCopy(world(text, lang), block(text, nth, lang), name), ls = text.split('\n');
  expect(c.problem).toBeNull();
  return [...ls.slice(0, c.after), ...c.lines, ...ls.slice(c.after)].join('\n');
};
/** the source without the block */
const without = (text: string, nth = 0) => { const r = asmBlockRemoval(filesOf(text), 'kickass', block(text, nth)), ls = text.split('\n'); return [...ls.slice(0, r.from - 1), ...(r.keep != null ? [r.keep] : []), ...ls.slice(r.to)].join('\n'); };
const bytesAt = (text: string, name: string, n: number, lang: ScriptLang = 'kickass') => {
  const c = checkAsm({ 'main.asm': text }, 'main.asm', lang);
  expect(c.problems).toEqual([]);
  const at = c.names.get(name)!;
  return [...c.asm.mem.subarray(at, at + n)];
};

const SRC = L('* = $1000', 'start:  lda speeds', '        rts', '', '// @block table', 'speeds:', '        .byte 1, 2, 3', '// @end', '', '// @block sprite', '        .fill 64, 0', '// @end');

describe('the lines of a marked block', () => {
  it('are its mark to its @end, with the label, the .align or the * = just above it', () => {
    expect(block(SRC)).toMatchObject({ from: 5, to: 8, org: null });
    expect(block(L('nop', '.align $40', 'ship:', '// @block sprite', '.fill 64, 0', '// @end'))).toMatchObject({ from: 2, to: 6, org: null });
    // (an .align that is not the kind's is somebody else's)
    expect(block(L('nop', '.align $100', '// @block sprite', '.fill 64, 0', '// @end'))).toMatchObject({ from: 3 });
    expect(block(L('nop', '* = $2000 "ship"', '// @block sprite', '.fill 64, 0', '// @end'))).toMatchObject({ from: 2, org: 2 });
  });
  it('are not known without an @end', () => {
    expect(block(L('nop', '// @block table', '.byte 1'))).toEqual({ problem: 'The block on main.asm line 2 has no // @end: put one after its last line, so that it is known where it ends' });
  });
  it('a block in a script block has no line of its own', () => {
    const text = L(SRC, '// @script x', '// @out a = b', '// @block data', 'b: .byte 1', '// @end', '// @endscript');
    expect(asmLoneMarks(asmBlockMarks(filesOf(text)).marks, asmScriptBlocks(filesOf(text)).blocks).map(m => m.line)).toEqual([5, 10]);
  });
});

describe('a marked block copied', () => {
  it('is its lines right after it, under the name given', () => {
    expect(asmBlockCopyName(world(SRC), block(SRC))).toBe('speeds_2');
    const text = copied(SRC, 'speeds_2');
    expect(text.split('\n').slice(4, 14)).toEqual(['// @block table', 'speeds:', '        .byte 1, 2, 3', '// @end', '', '// @block table', 'speeds_2:', '        .byte 1, 2, 3', '// @end', '']);
    expect(asmBlockCopy(world(SRC), block(SRC), 'speeds_2').at).toBe(10);
    expect(bytesAt(text, 'speeds_2', 3)).toEqual([1, 2, 3]);
    expect(asmBlockCopyName(world(text), block(text, 1))).toBe('speeds_3');
  });
  it('a block with no label gets one, and the last block of the source is copied at its end', () => {
    expect(asmBlockCopyName(world(SRC), block(SRC, 1))).toBe('sprite');
    expect(asmBlockCopy(world(SRC), block(SRC, 1), 'ship').names).toEqual([{ from: '', to: 'ship' }]);
    expect(copied(SRC, 'ship', 1).split('\n').slice(12)).toEqual(['', '// @block sprite', 'ship:', '        .fill 64, 0', '// @end']);
  });
  it('two halves are named after the one name, and the block\'s own uses of its names follow', () => {
    const text = L('* = $1000', '// @block table', 'wave_lo:', '  .byte <wave_lo, 1', 'wave_hi:', '  .byte >wave_lo, 2 // wave_lo stays in a comment', '// @end', 'lda wave_lo');
    expect(asmBlockCopyName(world(text), block(text))).toBe('wave_2');
    expect(asmBlockCopy(world(text), block(text), 'arc').lines).toEqual(['', '// @block table', 'arc_lo:', '  .byte <arc_lo, 1', 'arc_hi:', '  .byte >arc_lo, 2 // wave_lo stays in a comment', '// @end', '']);
  });
  it('does not have the * = of the block: graphics are aligned in its place', () => {
    const text = L('* = $1000', 'rts', '', '* = $2000 "ship"', '// @block sprite', 'ship:', '        .fill 10, 7', '// @end');
    const c = asmBlockCopy(world(text), block(text), 'boat');
    expect(c.lines).toEqual(['', '        .align $40', '// @block sprite', 'boat:', '        .fill 10, 7', '// @end']);
    expect(c.org).toBe('* = $2000 "ship"');
    expect(checkAsm({ 'main.asm': copied(text, 'boat') }, 'main.asm', 'kickass').names.get('boat')).toBe(0x2040);
  });
  it('64tass: the label without a colon', () => {
    const text = L('* = $1000', '; @block data', 'nums', '        .byte 4, 5', '; @end', 'nolabel', '; @block data', '        .byte 6', '; @end');
    expect(bytesAt(copied(text, 'nums_2', 0, '64tass'), 'nums_2', 2, '64tass')).toEqual([4, 5]);
    // (a label just above the mark is the block's)
    expect(bytesAt(copied(text, 'more', 1, '64tass'), 'more', 1, '64tass')).toEqual([6]);
  });
  it('says why a name cannot be used', () => {
    const why = (n: string) => asmBlockCopy(world(SRC), block(SRC), n).problem;
    expect(why('')).toBe('give the copy a name');
    expect(why('lda')).toMatch(/is no label/);
    expect(why('start')).toBe('the sources have the name start already (main.asm line 2)');
  });
  it('every kind Insert block writes can be copied and still assembles', () => {
    for (const lang of ['kickass', '64tass'] as const) for (const kind of ['sprite', 'charset', 'bitmap', 'screen', 'data', 'table', 'text', 'fill'] as const) for (const at of [null, 0x4000]) {
      const n = kind === 'bitmap' ? 8000 : kind === 'screen' ? 1000 : 64, bytes = new Uint8Array(n).fill(kind === 'fill' ? 5 : 65);
      const text = L('* = $1000', 'nop', '', asmBlockText({ lang, kind, name: 'thing', bytes, at } as Parameters<typeof asmBlockText>[0]).text.replace(/\n$/, ''));
      expect(bytesAt(copied(text, 'thing_2', 0, lang), 'thing_2', n, lang), `${lang} ${kind} ${at}`).toEqual([...bytes]);
    }
  });
});

describe('a block as the re-assembler writes it: a heading over it, its .pc = inside', () => {
  const REASM = L('.pc = $1000 "Code"', 'rts', '', '// ---- Sprites · spr_2000 · $2000-$207f (128 bytes) ----------------', '// @block sprite', '.pc = $2000 "Sprites"', 'spr_2000:', '  .fill 64, 1', 'spr_2040:', '  .fill 64, 2', '// @end', '',
    '// ---- Fill · $2080-$2087 (8 bytes) ------------------------------------', '// @block fill', 'pad: .fill 8, 0', '// @end');
  it('is copied without the heading and the .pc =', () => {
    expect(block(REASM)).toMatchObject({ from: 4, to: 11, org: 6, heading: true, split: null });
    expect(asmBlockCopyName(world(REASM), block(REASM))).toBe('spr_2000_2');
    const c = asmBlockCopy(world(REASM), block(REASM), 'spr_2000_2');
    expect(c.lines).toEqual(['', '        .align $40', '// @block sprite', 'spr_2000_2:', '  .fill 64, 1', 'spr_2040_2:', '  .fill 64, 2', '// @end']);
    expect(bytesAt(copied(REASM, 'spr_2000_2'), 'spr_2040_2', 2)).toEqual([2, 2]);
    expect(asmBlockCopy(world(REASM), block(REASM), 'ball').names.map(n => n.to)).toEqual(['ball', 'ball_spr_2040']);
    expect(asmBlockCopyName(world(copied(REASM, 'spr_2000_2')), block(copied(REASM, 'spr_2000_2'), 1))).toBe('spr_2000_3');
  });
  it('is deleted with the heading, its .pc = left in its place while the next block is placed by it', () => {
    expect(asmBlockRemoval(filesOf(REASM), 'kickass', block(REASM))).toMatchObject({ from: 4, to: 11, org: 6, keep: '.pc = $2000 "Sprites"' });
    const after = without(REASM);
    expect(after.split('\n').slice(2, 7)).toEqual(['', '.pc = $2000 "Sprites"', '', '// ---- Fill · $2080-$2087 (8 bytes) ------------------------------------', '// @block fill']);
    expect(checkAsm({ 'main.asm': after }, 'main.asm', 'kickass').names.get('pad')).toBe(0x2000);
    expect(without(REASM.replace('// @block fill\n', '// @block fill\n.pc = $2080\n'))).not.toContain('$2000 "Sprites"');
  });
  it('in more than one place, it is not copied', () => {
    const text = L('.pc = $1000', 'rts', '// @block data', '.pc = $2000', 'a: .byte 1', '.pc = $3000', 'b: .byte 2', '// @end');
    expect(asmBlockCopy(world(text), block(text), 'c').problem).toBe("the block's bytes are in more than one place (the * = on line 6): a copy of it would be where it is itself");
    expect(asmBlockCopyName(world(text), block(text))).toBe('a_2');
  });
});

describe('a marked block deleted', () => {
  it('takes its lines and the empty line after, and says who names it', () => {
    const r = asmBlockRemoval(filesOf(SRC), 'kickass', block(SRC));
    expect(r).toMatchObject({ names: ['speeds'], from: 5, to: 9, org: null, readers: [] });
    expect(r.refs.map(x => [x.line, x.text])).toEqual([[2, 'start:  lda speeds']]);
    expect(without(SRC)).toBe(L('* = $1000', 'start:  lda speeds', '        rts', '', '// @block sprite', '        .fill 64, 0', '// @end'));
  });
  it('its * = goes with it at the end or before another, and stays when what follows is placed by it', () => {
    const b = ['* = $2000 "ship"', '// @block sprite', 'ship:', '.fill 64, 0', '// @end'];
    expect(without(L('rts', '', ...b))).toBe(L('rts', ''));
    expect(without(L('rts', '', ...b, '', '.const N = 1', '* = $3000', 'rts'))).toBe(L('rts', '', '.const N = 1', '* = $3000', 'rts'));
    const text = L('rts', '', ...b, '', 'more: rts');
    expect(asmBlockRemoval(filesOf(text), 'kickass', block(text))).toMatchObject({ from: 4, org: 3 });
    expect(checkAsm({ 'main.asm': without(text) }, 'main.asm', 'kickass').names.get('more')).toBe(0x2000);
  });
  it('music goes with its variable, and the script blocks that take a block\'s values are told', () => {
    const music = L('rts', '', '.var tune = LoadSid("a.sid")', '* = tune.location "tune"', '// @block music init=$1000', '.fill tune.size, tune.getData(i)', '// @end');
    expect(asmBlockRemoval(filesOf(music), 'kickass', block(music))).toMatchObject({ from: 3, names: ['tune'], refs: [] });
    const text = L(SRC, '', '// @script double', '// @in  data = speeds', '// @out data = fast', '// @endscript');
    const r = asmBlockRemoval(filesOf(text), 'kickass', block(text));
    expect(r.readers).toEqual([{ script: 'double', file: 'main.asm', line: 14 }]);
    expect(r.refs).toHaveLength(1);
  });
});
