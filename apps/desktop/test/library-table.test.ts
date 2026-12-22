/* A table as it goes in the library (spec 10.6, Färgtabeller och tabeller): from the listing, the debugged machine's memory
 * and an Assembler source, and how it is said and drawn. */
import { describe, expect, it } from 'vitest';
import { analyze, asmBlockMarks, asmTypeTarget, checkAsm, parsePrg, render, type Block, type ProjectInput } from '@mimir/core';
import { asmTableDraft, tableDraft } from '../src/lib/library-draft';
import { itemImage, itemWhat, LIB_COLORS, LIB_KIND, libraryTableKindOf, TABLE_PIC } from '../src/lib/library';

const sine = Uint8Array.from({ length: 64 }, (_, i) => Math.round(127.5 + 127.5 * Math.sin((i / 64) * Math.PI * 2)));
const signed = Uint8Array.from({ length: 64 }, (_, i) => Math.round(60 * Math.sin((i / 64) * Math.PI * 2)) & 0xff);

describe('what a table is said and drawn as', () => {
  it('says its colours, its frames, its values', () => {
    expect(itemWhat({ kind: 'colours', data: Uint8Array.of(6, 14, 1) })).toBe('3 colours');
    expect(itemWhat({ kind: 'colours', data: new Uint8Array(32), row: 16 })).toBe('2 frames of 16 colours');
    expect(itemWhat({ kind: 'tables', data: sine })).toBe('64 bytes, $00 to $ff');
    expect(itemWhat({ kind: 'tables', data: signed })).toBe('64 bytes, -60 to 60');
    expect(itemWhat({ kind: 'tables', data: Uint8Array.of(0, 4, 0x28, 4), as: 'words' })).toBe('2 words, $0400 to $0428');
    expect(itemWhat({ kind: 'tables', data: Uint8Array.of(0, 4, 0x28, 4), as: 'lohi' })).toBe('2 values in low/high tables, $0400 to $0428');
    expect(itemWhat({ kind: 'tables', data: new Uint8Array(4) })).toBe('4 bytes, all $00');
    expect(LIB_KIND.colours.folder).toBe('Colour tables');
  });

  it('is drawn in its colours, or as its curve', () => {
    const c = itemImage({ kind: 'colours', data: Uint8Array.of(1, 0, 2, 6), row: 2 }, 1, false, LIB_COLORS);
    expect([c.width, c.height]).toEqual([32, 32]);
    const at = (x: number, y: number) => [...c.rgba.subarray((y * c.width + x) * 4, (y * c.width + x) * 4 + 3)];
    expect([at(0, 0), at(31, 0), at(0, 31), at(31, 31)]).toEqual([[255, 255, 255], [0, 0, 0], [0x68, 0x37, 0x2b], [0x35, 0x28, 0x79]]);
    // (a large one is no larger than its room)
    const big = itemImage({ kind: 'colours', data: new Uint8Array(4096 * 4), row: 4096 }, 1, false, LIB_COLORS);
    expect(big.width).toBeLessThanOrEqual(TABLE_PIC.width);
    const many = itemImage({ kind: 'colours', data: new Uint8Array(4000), row: 4 }, 1, false, LIB_COLORS);
    expect(many.height).toBeLessThanOrEqual(TABLE_PIC.height);
    const t = itemImage({ kind: 'tables', data: sine }, 1, false, LIB_COLORS);
    expect([t.width, t.height]).toEqual([TABLE_PIC.width, TABLE_PIC.height]);
    // a point of the curve in every column, the top a quarter in, the foot three quarters in
    const col = (x: number) => Array.from({ length: t.height }, (_, y) => y).filter(y => t.rgba[(y * t.width + x) * 4 + 3]);
    for (let x = 0; x < t.width; x++) expect(col(x).length).toBeGreaterThan(0);
    expect(Math.min(...col(48))).toBeLessThan(6);
    expect(Math.max(...col(144))).toBeGreaterThan(t.height - 6);
    for (const data of [new Uint8Array(0), Uint8Array.of(5), new Uint8Array(20)]) expect(itemImage({ kind: 'tables', data }, 1, false, LIB_COLORS).width).toBe(TABLE_PIC.width);
  });

  it('goes with its kind of block', () => {
    const b = (type: Block['type'], sub?: string) => ({ type, props: sub ? { sub } : {} }) as Pick<Block, 'type' | 'props'>;
    expect([b('table', 'colors'), b('table', 'sine'), b('words'), b('lohi'), b('data'), b('code')].map(libraryTableKindOf)).toEqual(['colours', 'tables', 'tables', 'tables', null, null]);
  });
});

describe('from the program', () => {
  // ldx #0 / lda $c010,x / sta $d020 / inx / bne / rts, a colour table at $c010, a sine at $c020
  const bytes = new Uint8Array(0x60).fill(0xea);
  bytes.set([0xa2, 0, 0xbd, 0x10, 0xc0, 0x8d, 0x20, 0xd0, 0xe8, 0xd0, 0xf7, 0x60]);
  bytes.set([6, 14, 3, 1, 3, 14, 6, 0, 9, 8, 7, 1, 7, 8, 9, 0], 0x10);
  bytes.set(sine.subarray(0, 64), 0x20);
  const p: ProjectInput = { name: 'demo', files: [parsePrg('demo.prg', Uint8Array.of(0, 0xc0, ...bytes))], labels: {}, comments: {}, settings: {}, overrides: [{ start: 0xc010, end: 0xc020, type: 'table', props: { sub: 'colors', row: 8 } }, { start: 0xc020, end: 0xc060, type: 'table', props: {} }] };
  const A = analyze(p), R = render(A, p);
  const env = { A, R, source: (start: number, end: number) => ({ project: 'demo', start, end }) };

  it('is the block, with its row', () => {
    const d = tableDraft(env, { start: 0xc010, end: 0xc020 })!;
    expect(d).toMatchObject({ kind: 'colours', row: 8, from: { project: 'demo', start: 0xc010, end: 0xc020 }, table: { live: null, show: 'file' } });
    expect(d.data).toEqual(bytes.slice(0x10, 0x20));
    expect(d.name).toMatch(/^\w+$/);
    expect(tableDraft(env, { start: 0xc020, end: 0xc060 })).toMatchObject({ kind: 'tables' });
    expect(tableDraft(env, { start: 0xc020, end: 0xc020 })).toBeNull();
    expect(tableDraft(env, { start: 0x2000, end: 0x2010 })).toBeNull();
  });

  it('has the machine\'s bytes beside its own while it is debugged', () => {
    const mem = A.mem.slice(0, 0x10000); mem.set([2, 10, 7], 0xc010); mem.set([1, 2, 3, 4], 0x2000);
    const live = (a: number, n: number) => mem.slice(a, a + n);
    const d = tableDraft(env, { start: 0xc010, end: 0xc020 }, { live })!;
    expect(d.table).toMatchObject({ show: 'file' });
    expect([...d.table!.live!.subarray(0, 3)]).toEqual([2, 10, 7]);
    expect([...tableDraft(env, { start: 0xc010, end: 0xc020 }, { live, show: 'live' })!.data.subarray(0, 3)]).toEqual([2, 10, 7]);
    // where the program has nothing: the machine's alone
    expect(tableDraft(env, { start: 0x2000, end: 0x2004 }, { live })).toMatchObject({ kind: 'colours', data: Uint8Array.of(1, 2, 3, 4), table: { file: null, show: 'live' } });
    // (another bank's memory is not the machine's: the program's bytes)
    expect(tableDraft(env, { start: 0xc010, end: 0xc020 }, { live: () => null, show: 'live' })!.table).toMatchObject({ live: null, show: 'file' });
  });
});

describe('from an Assembler source', () => {
  const text = ['* = $1000', 'start:', '  rts', '// @block table colours=4', 'bars:', '  .byte 6, 14, 3, 1', '  .byte 1, 3, 14, 6', '// @end', 'rows:', '  .word $0400, $0428, $0450', 'speeds: .byte 20, 30, 40', ''].join('\n');
  const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
  const at = (line: number, sel: { from: number; to: number } | null = null) => asmTypeTarget(text, 'main.asm', line, sel, asmBlockMarks([{ path: 'main.asm', text }]).marks)!;
  const o = { text, lang: 'kickass' as const, project: 'demo' };

  it('is the marked block at the caret, with its name and its row', () => {
    expect(c.problems).toEqual([]);
    const d = asmTableDraft(c, at(6), o)!;
    expect(d).toMatchObject({ kind: 'colours', name: 'bars', row: 4, from: { project: 'demo', file: 'main.asm', start: 0x1001, end: 0x1009 } });
    expect([...d.data]).toEqual([6, 14, 3, 1, 1, 3, 14, 6]);
    // lines selected in it
    expect([...asmTableDraft(c, { ...at(6), from: 7, to: 7 }, o)!.data]).toEqual([1, 3, 14, 6]);
  });

  it('sees words, and data with no mark', () => {
    expect(asmTableDraft(c, { file: 'main.asm', from: 9, to: 10, kind: null }, o)).toMatchObject({ kind: 'tables', as: 'words', name: 'rows', data: Uint8Array.of(0, 4, 0x28, 4, 0x50, 4) });
    expect(asmTableDraft(c, { file: 'main.asm', from: 11, to: 11, kind: null }, o)).toMatchObject({ kind: 'tables', name: 'speeds', data: Uint8Array.of(20, 30, 40) });
    expect(asmTableDraft(c, { file: 'main.asm', from: 12, to: 12, kind: null }, o)).toBeNull();
  });

  it('has the machine\'s bytes while it is debugged', () => {
    const live = new Uint8Array(0x10000); live.set([9, 9, 9, 9], 0x1001);
    expect([...asmTableDraft(c, at(6), { ...o, live })!.table!.live!.subarray(0, 5)]).toEqual([9, 9, 9, 9, 0]);
  });
});
