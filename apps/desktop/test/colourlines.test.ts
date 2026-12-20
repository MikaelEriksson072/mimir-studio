import { describe, expect, it } from 'vitest';
import { analyze, markIdOf, markOverride, MARK_AS, render, showcaseProject, ASM_TYPE_CHOICES, type GraphLine, type ListingLine, type ProjectInput } from '@mimir/core';
import { colourAt, colourCellAt, colourFrames, colourLinesOf, colourListing, colourListRows, colourRows, colourText, COLOUR_CELL, coloursHigh, isColourBlock } from '../src/lib/colourlines';
import { graphListing } from '../src/lib/datagraph';
import { gfxHead, gfxListing } from '../src/lib/gfxlines';
import { fileLineNumbers } from '../src/lib/lines';

const colourLines = (lines: readonly ListingLine[]) => lines.filter((l): l is GraphLine => l.k === 'graph' && !l.pad && !!l.colours);

describe('a colour table drawn as its colours', () => {
  it('draws the low nibbles, or the high ones when every low nibble is 0', () => {
    const mem = new Uint8Array(0x100);
    mem.set([0x06, 0x0e, 0x13, 0x01], 0x10);
    mem.set([0x60, 0xe0, 0x30, 0x00], 0x20);
    const low = [{ a: 0x10, n: 4 }], high = [{ a: 0x20, n: 4 }];
    expect(coloursHigh(mem, low)).toBe(false);
    expect(coloursHigh(mem, high)).toBe(true);
    expect([0x10, 0x11, 0x12, 0x13].map(a => colourAt(mem, { high: false }, a))).toEqual([6, 14, 3, 1]);
    expect([0x20, 0x21, 0x22, 0x23].map(a => colourAt(mem, { high: true }, a))).toEqual([6, 14, 3, 0]);
    // (all zero: no high nibble either, so the low ones: black)
    expect(coloursHigh(new Uint8Array(8), [{ a: 0, n: 8 }])).toBe(false);
    expect(colourFrames(mem, [...high, { a: 0x20, n: 2 }])).toEqual([[6, 14, 3, 0], [6, 14]]);
    expect(colourText(mem, colourRows(mem, low, 400), 0x11)).toBe('14 light blue · $0011 · row 1 of 1, colour 2');
  });

  it('has cells as wide as fit, rows as high as fit, and the cell at a point', () => {
    const mem = new Uint8Array(0x400);
    const rows = Array.from({ length: 4 }, (_, k) => ({ a: 0x100 + k * 8, n: 8 }));
    const c = colourRows(mem, rows, 1000);
    expect(c).toMatchObject({ cell: COLOUR_CELL.max, rowH: 12, high: false });
    // a row of 64 colours in 300 pixels: 4 px each (the least)
    expect(colourRows(mem, [{ a: 0, n: 64 }], 300).cell).toBe(4);
    // 100 rows: 2 px each, so the table is no higher than 200
    const tall = colourRows(mem, Array.from({ length: 100 }, (_, k) => ({ a: k * 4, n: 4 })), 400);
    expect(tall.rowH).toBe(2);
    expect(colourListRows(tall)).toBe(11);
    expect(colourListRows(c)).toBe(3);
    expect(colourCellAt(c, 0, 0)).toEqual({ a: 0x100, n: 1 });
    expect(colourCellAt(c, 16 * 3 + 2, 12 * 2 + 5)).toEqual({ a: 0x113, n: 1 });
    expect(colourCellAt(c, 16 * 8, 0)).toBeNull();
    expect(colourCellAt(c, 0, 12 * 4)).toBeNull();
  });
});

describe('Mark as → Colour table', () => {
  const p = showcaseProject();
  const A = analyze(p);

  it('is a table of kind colors, the kind the analysis finds, and the Assembler keeps its own Colours', () => {
    const m = MARK_AS.find(x => x.id === 'colours')!;
    expect(m).toMatchObject({ label: 'Colour table', props: { sub: 'colors' } });
    const found = A.blocks.find(isColourBlock)!;
    expect(found).toBeDefined();
    expect(markIdOf(found)).toBe('colours');
    expect(markIdOf({ type: 'table', props: { sub: 'sine' } })).toBe('table');
    expect(ASM_TYPE_CHOICES.some(c => c.id === 'colours')).toBe(false);
  });

  it('marks bytes so, and the listing draws them under the header, a row each line, the .byte lines kept', () => {
    // the showcase's curve table, marked a colour table
    const d = A.blocks.find(b => b.type === 'table' && b.props.sub === 'sine' && b.end - b.start >= 16)!;
    const o = markOverride(A, d.start, d.start + 16, 'colours', false).override;
    expect(o).toMatchObject({ start: d.start, end: d.start + 16, type: 'table', props: { sub: 'colors' } });
    const q: ProjectInput = { ...p, overrides: [...(p.overrides ?? []), o] };
    const B = analyze(q), R = render(B, q);
    const b = B.blocks.find(x => x.start === d.start)!;
    expect(isColourBlock(b)).toBe(true);
    expect(b.user).toBe(true);
    // the export marks it for an Assembler project
    expect(render(B, q, { blockMarks: true }).lines.some(l => l.k === 'cmt' && l.a === d.start && l.text === '@block table colours')).toBe(true);
    const G = colourListing(R.lines, null, B, 800);
    const g = colourLines(G.lines).find(x => x.a === d.start)!;
    expect(g).toBeDefined();
    const i = G.lines.indexOf(g);
    expect(G.lines[i - 1]).toMatchObject({ k: 'hdr', blk: g.blk });
    const rows = colourLinesOf(R.lines, R.lines.indexOf(G.lines[i - 1]), b);
    expect(g.colours!.rows).toEqual(rows);
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(16);
    expect(G.lines.slice(i + 1, i + g.rows)).toEqual(Array.from({ length: g.rows - 1 }, () => ({ ...g, pad: true })));
    expect(gfxHead(G.lines, i + g.rows - 1)).toBe(i);
    // nothing else changes, and the picture is no line of the .asm file
    expect(G.lines.filter(l => !(l.k === 'graph' && l.colours))).toEqual(R.lines);
    const nums = fileLineNumbers(R.lines);
    expect([...G.nums].filter((_, k) => !(G.lines[k].k === 'graph'))).toEqual([...nums]);
  });

  it('draws every colour table of the showcase after its pictures, and with Data graphs on gives them no graph', () => {
    const R = render(A, p);
    const P = gfxListing(R.lines, A), C = colourListing(P.lines, P.nums, A, 800);
    const cs = colourLines(C.lines);
    expect(cs.length).toBe(A.blocks.filter(b => isColourBlock(b) && R.lines.some(l => l.k === 'hdr' && A.blocks[l.blk] === b)).length);
    expect(cs.length).toBeGreaterThan(0);
    const G = graphListing(C.lines, C.nums, A);
    const graphsOf = (blk: number) => G.lines.filter(l => l.k === 'graph' && !l.pad && l.blk === blk);
    for (const c of cs) expect(graphsOf(c.blk)).toEqual([c]);
  });
});
