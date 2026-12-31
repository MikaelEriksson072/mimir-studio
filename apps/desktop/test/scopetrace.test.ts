/* Format assist's scope trace (spec 10.7): which lane each jump's line is in, what is lit, where the lines go, and what
 * the pointer finds. */
import { describe, expect, it } from 'vitest';
import { asmFlow, asmFlowPlaces, asmFlowProgram, checkAsm } from '@mimir/core';
import { TRACE_FIRST, TRACE_LANE, traceAt, traceGoal, traceLit, tracePlan, traceRoom, traceShapes, traceTip, type TraceShape, type TraceView } from '../src/lib/scopetrace';

const flowOf = (src: string | string[]) => asmFlow(Array.isArray(src) ? src : src.split('\n'), 'kickass');
const planOf = (src: string | string[], o?: { far?: number; lanes?: number }) => { const flow = flowOf(src); return { flow, plan: tracePlan(flow, null, null, o) }; };
/** an editor of rows of 20 pixels, the code from x 200, a character 8 wide; `hidden`: lines folded into the one above */
const viewOf = (lines: string[], o: { scroll?: number; height?: number; hidden?: [number, number]; side?: number } = {}): TraceView => {
  const row = (n: number) => { let k = 0; for (let i = 2; i <= n; i++) if (!o.hidden || i < o.hidden[0] || i > o.hidden[1]) k++; return k; };
  const shown = (n: number) => (o.hidden && n >= o.hidden[0] && n <= o.hidden[1] ? o.hidden[0] - 1 : n);
  return { left: 200, height: o.height ?? 1000, lineHeight: 20, top: n => row(n) * 20 - (o.scroll ?? 0), text: n => 200 + /^ */.exec(lines[shown(n) - 1] ?? '')![0].length * 8 - (o.side ?? 0) };
};
const lane = (k: number) => 200 - TRACE_FIRST - k * TRACE_LANE;
const none = new Set<number>();
/** a shape's upright line: its lane and its ends */
const upright = (s: TraceShape) => { const v = s.segs.find(g => g[0] === g[2] && g[1] !== g[3])!; return { lane: (200 - TRACE_FIRST - v[0]) / TRACE_LANE, from: Math.min(v[1], v[3]), to: Math.max(v[1], v[3]) }; };
/** the gaps in a shape's level lines: from x, to x, y */
const gaps = (s: TraceShape) => { const h = [...s.path.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)/g)].map(m => m.slice(1).map(Number)); return h.slice(1).flatMap((m, i) => (h[i][1] === m[1] ? [[h[i][2], m[0], m[1]]] : [])); };

const NESTED = ['start:', '    ldx #0', 'outer:', '    ldy #8', 'inner:', '    dey', '    bne inner', '    inx', '    bne outer', '    beq done', '    nop', 'done:', '    rts'];

describe('the lanes', () => {
  it('a loop in a loop is nearer the code; jumps that do not meet share a lane', () => {
    const { plan } = planOf(NESTED);
    expect(plan.groups.map(g => [g.to.name, g.way, g.from, g.last, g.lane])).toEqual([['inner', 'back', 5, 7, 0], ['done', 'ahead', 10, 12, 0], ['outer', 'back', 3, 9, 1]]);
    expect([plan.lanes, plan.shorts, plan.signs]).toEqual([2, [], []]);
  });

  it('jumps the same way to the same label are one line, those from the other side another', () => {
    const { plan } = planOf(['  beq x', '  bne x', 'x:', '  bcc x', '  bcs x']);
    expect(plan.groups.map(g => [g.way, g.jumps, g.from, g.last, g.lane])).toEqual([['ahead', [0, 1], 1, 3, 0], ['back', [2, 3], 3, 5, 1]]);
  });

  it('no two lines are in the same place, whatever the source', () => {
    // (jumps drawn by a small generator: the same ones every time)
    let r = 7; const next = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % n; };
    for (let k = 0; k < 40; k++) {
      const n = 60, src = Array.from({ length: n }, (_, i) => (next(3) === 0 ? `l${i}:` : next(2) ? `  bne l${next(n)}` : '  nop')), { flow, plan } = planOf(src, { far: 20, lanes: 6 });
      const used = new Map<string, unknown>();
      for (const g of plan.groups) for (let l = g.from; l <= g.last; l++) { const at = `${g.lane}:${l}`; expect(used.has(at), `${k} ${at}`).toBe(false); used.set(at, g); }
      expect(Math.max(0, ...plan.groups.map(g => g.last - g.from))).toBeLessThanOrEqual(20 + 20);
      // (each jump to a label is drawn once: in a line, by marks, or by a sign)
      const drawn = [...plan.groups.flatMap(g => g.jumps), ...plan.shorts.filter(s => s.at === 'jump').flatMap(s => s.jumps), ...plan.signs.map(s => s.jump)].sort((a, b) => a - b);
      expect(drawn).toEqual(flow.jumps.map((_, i) => i).filter(i => flow.jumps[i].to));
      expect(plan.lanes).toBeLessThanOrEqual(7);
    }
  });

  it('a long jump has a mark at both ends, and a lane outside the others when it is lit', () => {
    const src = ['top:', ...Array.from({ length: 30 }, () => '  nop'), '  bne top', 'l:', '  bne l'], { plan } = planOf(src, { far: 10 });
    expect(plan.groups.map(g => [g.to.name, g.lane])).toEqual([['l', 0]]);
    expect(plan.shorts.map(s => [s.at, s.way, s.line, s.jumps])).toEqual([['jump', 'back', 32, [0]], ['label', 'back', 1, [0]]]);
    expect([plan.lanes, plan.jumps[0]!.lane]).toEqual([2, 1]);
  });

  it('so has one that finds no lane free', () => {
    const src = [...Array.from({ length: 5 }, (_, i) => `l${i}:`), ...Array.from({ length: 5 }, (_, i) => `  bne l${4 - i}`)], { plan } = planOf(src, { lanes: 3 });
    expect(plan.groups.map(g => g.to.name)).toEqual(['l4', 'l3', 'l2']);
    expect(plan.shorts.filter(s => s.at === 'jump').map(s => s.to.name)).toEqual(['l1', 'l0']);
  });

  it('a jump to itself is a sign', () => {
    const { plan } = planOf(['  jmp *', '!: bne !-', '  bne nowhere']);
    expect(plan.signs.map(s => [s.way, s.line])).toEqual([['self', 1], ['self', 2]]);
    expect(plan.jumps[2]).toBeNull();
  });

  it('where the program says it: a line of the file, and one of another', () => {
    const vfs = { 'm.asm': '* = $1000\na: nop\n bne *-1\n jmp far\n jmp back\n#import "f.asm"\nback: rts', 'f.asm': 'far: rts' };
    const lines = vfs['m.asm'].split('\n'), flow = flowOf(lines), c = checkAsm(vfs, 'm.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const plan = tracePlan(flow, asmFlowPlaces(flow, asmFlowProgram(c, 'm.asm')), 'm.asm');
    expect(plan.jumps.map(j => j && [j.way, j.file ?? '', j.to.line, j.to.name])).toEqual([['back', '', 2, '*-1'], ['out', 'f.asm', 1, 'far'], ['ahead', '', 7, 'back']]);
    expect(traceTip(flow, plan, { jumps: [1], way: 'out', to: plan.jumps[1]!.to, file: 'f.asm' }, -1)).toBe('jmp far on line 4: to line 1 of f.asm\nClick: go to f.asm');
  });
});

describe('what is lit', () => {
  it('the jumps on the line, those to its label, else the innermost loop round it', () => {
    const { flow, plan } = planOf(NESTED), lit = (n: number) => traceLit(flow, plan, n);
    expect(lit(7)).toEqual({ jumps: [0], around: -1 });
    expect(lit(3)).toEqual({ jumps: [1], around: -1 });
    expect(lit(6)).toEqual({ jumps: [], around: 0 });
    expect(lit(8)).toEqual({ jumps: [], around: 1 });
    expect(lit(11)).toEqual({ jumps: [], around: -1 });
    expect(lit(12)).toEqual({ jumps: [2], around: -1 });
  });
});

describe('the lines', () => {
  it('from the row of the jump to the row of its label, the arrow at the label', () => {
    const { flow, plan } = planOf(NESTED), shapes = traceShapes(flow, plan, viewOf(NESTED), none);
    expect(shapes.map(s => [s.to.name, upright(s)])).toEqual([
      ['inner', { lane: 0, from: 4 * 20 + 10, to: 6 * 20 + 10 }], ['done', { lane: 0, from: 9 * 20 + 10, to: 11 * 20 + 10 }], ['outer', { lane: 1, from: 2 * 20 + 10, to: 8 * 20 + 10 }]]);
    // (the label is at the code's edge: its arrow ends there; the jump's line ends at the instruction)
    expect(shapes[0].heads).toBe('M198 90L192 86.8V93.2Z');
    expect(shapes[0].segs.some(([x1, y1, x2, y2]) => x1 === lane(0) && y1 === 130 && y2 === 130 && x2 === 200 + 4 * 8 - 3)).toBe(true);
    // (none crosses another's lane: no gap in any)
    expect(shapes.map(gaps)).toEqual([[], [], []]);
  });

  it('one that goes across another\'s lane has a gap there', () => {
    const src = ['a:', '  nop', '  beq b', '  bne a', '  nop', 'b:'], { flow, plan } = planOf(src), shapes = traceShapes(flow, plan, viewOf(src), none);
    // (both are three lines long: a's is first, in the inner lane, and b's jump is on a row it passes)
    const b = shapes.find(s => s.to.name === 'b')!, a = shapes.find(s => s.to.name === 'a')!;
    expect([upright(a).lane, upright(b).lane]).toEqual([0, 1]);
    expect([gaps(a), gaps(b)]).toEqual([[], [[lane(0) - 2.5, lane(0) + 2.5, 50]]]);
  });

  it('two ends on one row are one above the other and do not cross', () => {
    const src = ['  beq x', 'x: dex', '  bne x'], { flow, plan } = planOf(src), [p, q] = traceShapes(flow, plan, viewOf(src), none);
    // (the one from above ends over the one from below)
    const ahead = p.way === 'ahead' ? p : q, back = p.way === 'back' ? p : q;
    expect([upright(ahead).to, upright(back).from]).toEqual([27, 33]);
  });

  it('what is folded in is at the line it is folded into; a jump folded in with its label has no line', () => {
    const { flow, plan } = planOf(NESTED), folded = traceShapes(flow, plan, viewOf(NESTED, { hidden: [6, 8] }), none);
    expect(folded.map(s => s.to.name)).toEqual(['done', 'outer']);
    const all = traceShapes(flow, plan, viewOf(NESTED, { hidden: [4, 8] }), none);
    expect(all.map(s => [s.to.name, upright(s)])).toContainEqual(['outer', { lane: 1, from: 50, to: 70 }]);
    // (a sign and a mark are their own line's)
    const src = ['a:', '  jmp *', '  nop', '  nop', '  bne a'], f = flowOf(src), p = tracePlan(f, null, null, { far: 3 });
    expect(traceShapes(f, p, viewOf(src), none).map(s => s.way)).toEqual(['back', 'back', 'self']);
    expect(traceShapes(f, p, viewOf(src, { hidden: [2, 5] }), none).map(s => s.way)).toEqual(['back']);
  });

  it('only those in the part that is seen, and an end that is not has its line at the edge when it is lit', () => {
    const src = ['top:', ...Array.from({ length: 40 }, () => '  nop'), '  bne top', '  nop'], { flow, plan } = planOf(src);
    expect(traceShapes(flow, plan, viewOf(src, { height: 200, scroll: 42 * 20 }), none)).toEqual([]);
    const [s] = traceShapes(flow, plan, viewOf(src, { height: 200, scroll: 34 * 20 }), new Set([0]));
    expect(s.chips.map(c => [c.text, c.line, c.up, c.y])).toEqual([['↑ 1', 1, true, 1]]);
    expect(traceShapes(flow, plan, viewOf(src, { height: 200, scroll: 34 * 20 }), none)[0].chips).toEqual([]);
    const [l] = traceShapes(flow, plan, viewOf(src, { height: 200 }), new Set([0]));
    expect(l.chips.map(c => [c.text, c.up, c.y])).toEqual([['↓ 42', false, 183]]);
    const [m] = traceShapes(flow, plan, viewOf(src, { height: 200, scroll: 300 }), new Set([0]));
    expect(m.chips.map(c => c.text)).toEqual(['↑ 1', '↓ 42']);
  });

  it('scrolled to the side the lines stay in the gutter', () => {
    const { flow, plan } = planOf(NESTED), shapes = traceShapes(flow, plan, viewOf(NESTED, { side: 300 }), none);
    expect(Math.max(...shapes.flatMap(s => s.segs.flatMap(g => [g[0], g[2]])))).toBeLessThanOrEqual(200);
  });

  it('a jump to itself is under the arrow that comes to its label', () => {
    const src = ['  bne end', '  nop', 'end: jmp *', '  nop', '  bne end'], f = flowOf(src), all = traceShapes(f, tracePlan(f), viewOf(src), none);
    /** where the level lines of a shape are on the label's row (40 to 60) */
    const on = (s: TraceShape) => [...new Set(s.segs.filter(g => g[1] === g[3] && g[1] > 40 && g[1] < 60).map(g => g[1]))];
    expect(all.map(s => [s.way, on(s)])).toEqual([['ahead', [44]], ['back', [47]], ['self', [50, 56]]]);
    // (alone on its row it is in the middle)
    const one = ['  jmp *'], g = flowOf(one);
    expect(traceShapes(g, tracePlan(g), viewOf(one), none)[0].segs.map(x => x[1])).toEqual([6, 14]);
  });

  it('a lit jump is drawn over the others of its line, a long one all the way', () => {
    const src = ['x:', '  bne x', '  beq x'], { flow, plan } = planOf(src), shapes = traceShapes(flow, plan, viewOf(src), new Set([0]));
    expect(shapes.map(s => [s.state, s.jumps])).toEqual([['idle', [1]], ['lit', [0]]]);
    const far = ['top:', ...Array.from({ length: 30 }, () => '  nop'), '  bne top'], p = tracePlan(flowOf(far), null, null, { far: 10 });
    expect(traceShapes(flowOf(far), p, viewOf(far), none).map(s => [s.state, s.long])).toEqual([['idle', 'jump'], ['idle', 'label']]);
    expect(traceShapes(flowOf(far), p, viewOf(far), new Set([0])).map(s => [s.state, s.long, upright(s).from, upright(s).to])).toEqual([['lit', false, 10, 630]]);
  });

  it('the gutter has room for the lanes', () => {
    for (const n of [1, 3, 5, 9]) expect(200 - traceRoom(n)).toBeLessThan(lane(n - 1) - 3);
  });
});

describe('the pointer', () => {
  const { flow, plan } = planOf(NESTED), shapes = traceShapes(flow, plan, viewOf(NESTED), new Set([1]));
  it('finds the nearest line within its reach', () => {
    expect(traceAt(shapes, lane(0) + 1, 110)?.shape.to.name).toBe('inner');
    expect(traceAt(shapes, lane(1) - 2, 110)?.shape.to.name).toBe('outer');
    expect(traceAt(shapes, lane(1) - 9, 110)).toBeNull();
  });

  it('a click goes to the label, from the label to the jump', () => {
    const outer = { jumps: [1], to: plan.jumps[1]!.to, way: 'back' as const };
    expect(traceGoal(flow, outer, 6, 1)).toBe(-1);
    expect(traceGoal(flow, outer, 3, 1)).toBe(1);
    expect(traceGoal(flow, outer, 6, 3)).toBe(1);
    expect(traceGoal(flow, outer, 9, 1)).toBe(-1);
    // (the caret at the label already: a click takes it back, wherever on the line)
    expect(traceGoal(flow, outer, 9, 3)).toBe(1);
    // (of several jumps the nearest)
    const src = ['x:', '  bne x', '  nop', '  beq x'], f = flowOf(src), p = tracePlan(f), both = { jumps: [0, 1], to: p.jumps[0]!.to, way: 'back' as const };
    expect([traceGoal(f, both, 1, 1), traceGoal(f, both, 3, 1), traceGoal(f, both, 4, 2)]).toEqual([0, 0, -1]);
    expect(traceTip(f, p, both, -1)).toBe('2 jumps back to x on line 1, from lines 2 and 4\nClick: go to line 1');
  });

  it('says what goes where', () => {
    expect(traceTip(flow, plan, { jumps: [0], to: plan.jumps[0]!.to, way: 'back' }, -1)).toBe('bne inner on line 7: back to line 5\nClick: go to line 5');
    expect(traceTip(flow, plan, { jumps: [2], to: plan.jumps[2]!.to, way: 'ahead' }, 2)).toBe('beq done on line 10: ahead to line 12\nClick: go to line 10');
    const f = flowOf('  jmp *'), p = tracePlan(f);
    expect(traceTip(f, p, { jumps: [0], to: p.jumps[0]!.to, way: 'self' }, -1)).toBe('jmp * on line 1: to itself');
  });
});
