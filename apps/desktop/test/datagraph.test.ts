import { describe, expect, it } from 'vitest';
import { analyze, asmBlockMarks, checkAsm, render, showcaseProject, type GraphLine, type ListingLine } from '@mimir/core';
import { asmGraphLine, asmGraphs, asmGraphSeries, blockSeries, GRAPH_MIN, GRAPH_ROWS, graphCell, graphIndexAt, graphIndexOf, graphListing, graphPaths, graphPointText, graphWhat, graphWidth, seriesOf } from '../src/lib/datagraph';
import { gfxHead, gfxListing } from '../src/lib/gfxlines';
import { foldLines } from '../src/lib/fold';
import { fileLineNumbers } from '../src/lib/lines';

const sine = (n: number, mid: number, amp: number) => Array.from({ length: n }, (_, i) => (Math.round(mid + amp * Math.sin((2 * Math.PI * i) / n)) + 256) & 0xff);
const graphs = (lines: readonly ListingLine[]) => lines.filter((l): l is GraphLine => l.k === 'graph' && !l.pad);

describe('the values a graph draws', () => {
  it('draws a sine around $80 unsigned, and one around 0 (written $00-$7f and $81-$ff) signed', () => {
    const u = seriesOf(sine(256, 128, 127), 0x1000, 1, 8, 'bytes')!;
    expect(u).toMatchObject({ signed: false, min: 1, max: 255, start: 0x1000, unit: 1 });
    const s = seriesOf(sine(256, 0, 127), 0x1000, 1, 8, 'bytes')!;
    expect(s).toMatchObject({ signed: true, min: -127, max: 127 });
    expect(s.values[64]).toBe(127);
    expect(s.values[192]).toBe(-127);
    expect(graphWhat(s)).toBe('256 bytes, signed');
    // a value as the box writes it: the byte as it is, and its value signed
    expect(graphPointText(s, 192)).toBe('$10c0 · #192: $81 (-127)');
    // a ramp over the whole byte stays unsigned (signed it would jump from 127 to -128)
    expect(seriesOf(Array.from({ length: 256 }, (_, i) => i), 0, 1, 8, 'bytes')!).toMatchObject({ signed: false, min: 0, max: 255 });
  });

  it('has no graph for fewer than GRAPH_MIN values, or for one value only', () => {
    expect(GRAPH_MIN).toBe(8);
    expect(seriesOf([1, 2, 3, 4, 5, 6, 7], 0, 1, 8, 'bytes')).toBeNull();
    expect(seriesOf([7, 7, 7, 7, 7, 7, 7, 7, 7], 0, 1, 8, 'bytes')).toBeNull();
    expect(seriesOf([1, 2, 3, 4, 5, 6, 7, 8], 0, 1, 8, 'bytes')).not.toBeNull();
  });

  it('maps a point of the plot to a value and its byte, words two bytes apart', () => {
    const w = seriesOf([0x1000, 0x2000, 0x3000, 0x4000, 0x5000, 0x5800, 0x6000, 0x7000], 0x2000, 2, 16, 'words')!;
    const width = graphWidth(8);
    expect(width).toBe(160);
    expect(graphIndexAt(w, 0, width)).toBe(0);
    expect(graphIndexAt(w, width - 1, width)).toBe(7);
    expect(graphIndexAt(w, width / 2, width)).toBe(4);
    expect(graphCell(w, 3)).toEqual({ a: 0x2006, n: 2 });
    expect(graphIndexOf(w, 0x2007)).toBe(3);
    expect(graphIndexOf(w, 0x2010)).toBeNull();
    expect(graphIndexOf(w, 0x1fff)).toBeNull();
  });

  it('draws a curve through the values, or the outline of the lowest and highest under each pixel', () => {
    const s = seriesOf(sine(64, 0, 100), 0, 1, 8, 'bytes')!;
    const p = graphPaths(s, graphWidth(64), 46);
    expect(p.line.split('L')).toHaveLength(64);
    // a signed curve's area goes to 0, the dashed line
    expect(p.zero).toBe(3 + 20);
    const long = seriesOf(Array.from({ length: 4000 }, (_, i) => (i * 7) & 0xff), 0, 1, 8, 'bytes')!;
    expect(graphWidth(4000)).toBe(480);
    const q = graphPaths(long, 480, 46);
    expect(q.dots).toBe(false);
    expect(q.line.endsWith('Z')).toBe(true);
    expect(q.line.split('L')).toHaveLength(960);
  });
});

describe('graphs in the listing', () => {
  // the showcase: tables (colours and curves), words, lo/hi tables, data … and graphics, music, text
  const p = showcaseProject();
  const A = analyze(p), R = render(A, p);
  const G = graphListing(R.lines, null, A);

  it('puts a graph under the header of each block of data that has one, and nothing else changes', () => {
    const gs = graphs(G.lines);
    expect(gs.length).toBeGreaterThan(0);
    for (const g of gs) {
      const b = A.blocks[g.blk];
      expect(['data', 'table', 'words', 'lohi']).toContain(b.type);
      expect(blockSeries(A, b)).not.toBeNull();
      const i = G.lines.indexOf(g);
      expect(G.lines[i - 1]).toMatchObject({ k: 'hdr', blk: g.blk });
      expect(G.lines.slice(i + 1, i + GRAPH_ROWS)).toEqual(Array.from({ length: GRAPH_ROWS - 1 }, () => ({ ...g, pad: true })));
      // the room's lines stand for the graph
      expect(gfxHead(G.lines, i + GRAPH_ROWS - 1)).toBe(i);
    }
    // a curve table among them, and no graphics, music, text or code
    expect(gs.some(g => A.blocks[g.blk].type === 'table' && A.blocks[g.blk].props.sub === 'sine')).toBe(true);
    expect(A.blocks.filter(b => ['sprite', 'charset', 'bitmap', 'music', 'text', 'code'].includes(b.type)).some(b => gs.some(g => A.blocks[g.blk] === b))).toBe(false);
    expect(G.lines.filter(l => l.k !== 'graph')).toEqual(R.lines);
    // no line of the .asm file
    const nums = fileLineNumbers(R.lines);
    expect([...G.nums].filter((_, i) => G.lines[i].k !== 'graph')).toEqual([...nums]);
    expect([...G.nums].filter((_, i) => G.lines[i].k === 'graph').every(n => n === 0)).toBe(true);
  });

  it('keeps the pictures' + "'" + ' line numbers, and a folded block hides its graph', () => {
    const P = gfxListing(R.lines, A), PG = graphListing(P.lines, P.nums, A);
    expect([...PG.nums].filter((_, i) => PG.lines[i].k !== 'graph')).toEqual([...P.nums]);
    const g = graphs(PG.lines)[0], b = A.blocks[g.blk];
    const open = foldLines(PG.lines, A.blocks, new Set(), A.mem.length, A.relocs, PG.nums);
    expect(open.lines.filter(l => l.k === 'graph' && l.blk === g.blk)).toHaveLength(GRAPH_ROWS);
    // the graph holds no bytes: the cursor never stops on it
    expect([...open.lineOf].some(i => i >= 0 && open.lines[i].k === 'graph')).toBe(false);
    const shut = foldLines(PG.lines, A.blocks, new Set([b.start]), A.mem.length, A.relocs, PG.nums);
    expect(shut.lines.filter(l => l.k === 'graph' && l.blk === g.blk)).toHaveLength(0);
  });

  it('draws no graph for a block shown as code (Data as code)', () => {
    const Rc = render(A, p, { dataAsCode: true });
    const hdrs = Rc.lines.filter(l => l.k === 'hdr' && l.preview);
    expect(hdrs.length).toBeGreaterThan(0);
    const Gc = graphListing(Rc.lines, null, A);
    for (const g of graphs(Gc.lines)) expect(Gc.lines[Gc.lines.indexOf(g) - 1]).toMatchObject({ k: 'hdr' });
    expect(graphs(Gc.lines).some(g => hdrs.some(h => h.k === 'hdr' && h.blk === g.blk))).toBe(false);
  });
});

describe('graphs in the Assembler', () => {
  const src = [
    'BasicUpstart2(start)', //                            1
    'start:  rts', //                                     2
    'sine:', //                                           3
    '        .fill 64, 128 + 120*sin(toRadians(i*360/64))', // 4
    'speeds: .byte 1, 2, 3, 4, 5, 6, 7, 8', //            5
    '        // the fast ones', //                        6
    '        .byte 9, 10, 11, 12', //                     7
    'msg:    .text "HELLO WORLD"', //                     8
    'flag:   .byte 0', //                                 9
    '// @block table', //                                 10
    'tab:', //                                            11
    '        .byte 5, 6, 7, 8', //                        12
    'tab2:   .byte 9, 10, 11, 12', //                     13
    '// @end', //                                         14
    '// @block sprite', //                                15
    '        .fill 64, i', //                             16
    '// @end', //                                         17
    'ptrs:   .word $1000, $2000, $3000, $4000, $5000, $6000, $7000, $8000', // 18
    'same:   .byte 3, 3, 3, 3, 3, 3, 3, 3, 3', //         19
  ].join('\n');
  const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
  const { marks } = asmBlockMarks([{ path: 'main.asm', text: src }]);
  const gs = asmGraphs(c, 'main.asm', src, marks, 'kickass');

  it('draws each table under its label, a marked block whole under its @block line, words as words', () => {
    expect(c.problems).toEqual([]);
    expect(gs.map(g => [g.after, g.lines.map(x => x.line), g.unit, g.end - g.start])).toEqual([
      [3, [4], 1, 64],
      [4, [5, 7], 1, 12],
      [10, [12, 13], 1, 8],
      [17, [18], 2, 16],
    ]);
    const s = asmGraphSeries(gs[0], c.asm.mem)!;
    expect(s).toMatchObject({ signed: false, of: 'bytes' });
    expect(s.max).toBe(248);
    expect(asmGraphSeries(gs[3], c.asm.mem)).toMatchObject({ of: 'words', unit: 2, bits: 16, min: 0x1000, max: 0x8000 });
    // the line that writes a value
    expect(asmGraphLine(gs[1], gs[1].start + 9)).toBe(7);
    expect(asmGraphLine(gs[1], gs[1].start + 2)).toBe(5);
    expect(gs[2].kind).toBe('table');
  });

  it('leaves out what the analysis finds to be a picture, not what it guesses is code', () => {
    // as if the window's analysis found the sine's bytes to be a sprite: no graph
    const as = (type: string) => ({ blocks: [{ start: gs[0].start, end: gs[0].end, type }] } as unknown as Parameters<typeof asmGraphs>[5]);
    expect(asmGraphs(c, 'main.asm', src, marks, 'kickass', as('sprite')).map(g => g.after)).toEqual([4, 10, 17]);
    // code or text it guesses from the bytes: the source's .fill says data (a small program's sine table is called code)
    expect(asmGraphs(c, 'main.asm', src, marks, 'kickass', as('code')).map(g => g.after)).toEqual([3, 4, 10, 17]);
    expect(asmGraphs(c, 'main.asm', src, marks, 'kickass', as('text')).map(g => g.after)).toEqual([3, 4, 10, 17]);
  });
});
