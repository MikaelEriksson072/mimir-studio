/* Conditions on a debugger's breakpoints (spec 13.2c): the expression read into a function, and the hit count. */
import { describe, expect, it } from 'vitest';
import { analyze, compileCond, condStops, condText, createProject, deserializeProject, readyConds, reasmDebugProgram, reasmMachine, serializeProject, tidyCond, type CondContext } from '../src';
import { fromSource } from './helpers/programs';

const mem = new Uint8Array(0x10000);
mem[0xd012] = 0x80; mem[0xfb] = 0x34; mem[0xfc] = 0x12;
const ctx = (more: Partial<CondContext> = {}): CondContext => ({ a: 0x20, x: 3, y: 0, s: 0xfb, p: 0x23, pc: 0x0816, peek: a => mem[a], raster: 0x80, cycle: 12, ...more });
const names = new Map([['VIC_RASTER', 0xd012], ['ptr', 0xfb], ['loop', 0x080f]]);
const holds = (text: string, more?: Partial<CondContext>) => { const r = compileCond(text, names); if ('error' in r) throw new Error(r.error); return r.fn(ctx(more)); };
const error = (text: string) => { const r = compileCond(text, names); return 'error' in r ? r.error : null; };

describe('a breakpoint\'s condition', () => {
  it('reads the registers, the flags and numbers, in any case', () => {
    expect(holds('a == $20')).toBe(1);
    expect(holds('A = 32')).toBe(1);
    expect(holds('a != %00100000')).toBe(0);
    expect(holds('x >= 3 && y == 0')).toBe(1);
    expect(holds('x < 3 || y')).toBe(0);
    expect(holds('s')).toBe(0xfb);
    expect(holds('pc == loop + 7')).toBe(1);
    // P is $23: Z and C set, N clear
    expect(holds('z && c && !n')).toBe(1);
    expect(holds('C')).toBe(1);
    expect(holds('n')).toBe(0);
    expect(holds('p & $20')).toBe(0x20);
  });

  it('reads memory as the CPU sees it, by address and by name, and where the VIC is', () => {
    expect(holds('mem($d012) == $80')).toBe(1);
    expect(holds('[VIC_RASTER] == raster')).toBe(1);
    expect(holds('word(ptr) == $1234')).toBe(1);
    expect(holds('[ptr + 1] << 8 | [ptr]')).toBe(0x1234);
    expect(holds('raster >= $80 && cycle < 20')).toBe(1);
    expect(holds('raster == $80', { raster: 0 })).toBe(0);
  });

  it('follows the usual order of the operators', () => {
    expect(holds('1 + 2 * 3')).toBe(7);
    expect(holds('(1 + 2) * 3')).toBe(9);
    expect(holds('1 | 2 == 2')).toBe(1);
    expect(holds('-1 + 2')).toBe(1);
    expect(holds('~0 & $ff')).toBe(0xff);
    expect(holds('!0 && !(1 > 2)')).toBe(1);
    expect(holds('$10 >> 4 == 1')).toBe(1);
  });

  it('says what is wrong with one that cannot be read', () => {
    expect(error('a ==')).toBe('The condition ends where a value is expected');
    expect(error('q == 1')).toBe('"q" is not a register, a flag or a name of the program');
    expect(error('(a == 1')).toBe('")" is missing at the end');
    expect(error('a == 1 2')).toBe('"2" is not expected there');
    expect(error('a # 1')).toBe('"#" is not part of a condition');
    expect(error('peek2(1)')).toContain('peek2( ) is not known');
    expect(error('   ')).toBeNull();
  });

  it('is said beside its breakpoint, and one with nothing in it is none', () => {
    expect(condText({ when: ' a == $20 ' })).toBe('when a == $20');
    expect(condText({ every: 10 })).toBe('every 10th time');
    expect(condText({ when: 'x', every: 3 })).toBe('when x, every 3rd time');
    expect(condText({ every: 22 })).toBe('every 22nd time');
    expect(condText({ every: 11 })).toBe('every 11th time');
    expect(tidyCond({ when: '  ', every: 1 })).toBeNull();
    expect(tidyCond({ when: ' a ', every: 2.9 })).toEqual({ when: 'a', every: 2 });
    expect(tidyCond(null)).toBeNull();
  });

  it('stops every n-th time it holds, and counts the times', () => {
    const conds = readyConds({ 0x0816: { when: 'x == 3', every: 2 }, 0x0900: { when: 'nope' }, 0x0a00: {} }, names), hits = new Map<number, number>();
    const c = conds.get(0x0816)!;
    // it does not hold: not counted
    expect(condStops(c, ctx({ x: 1 }), hits)).toBe(false);
    expect(hits.get(0x0816)).toBeUndefined();
    expect(condStops(c, ctx(), hits)).toBe(false);
    expect(condStops(c, ctx(), hits)).toBe(true);
    expect(condStops(c, ctx(), hits)).toBe(false);
    expect(hits.get(0x0816)).toBe(3);
    // one that cannot be read stops as a breakpoint without it, and says why; an empty one is none
    expect(conds.get(0x0900)).toMatchObject({ fn: null, every: 1, error: expect.stringContaining('"nope"') });
    expect(condStops(conds.get(0x0900), ctx({ pc: 0x0900 }), hits)).toBe(true);
    expect(conds.has(0x0a00)).toBe(false);
    expect(condStops(undefined, ctx({ pc: 0x0a00 }), hits)).toBe(true);
    expect(hits.get(0x0a00)).toBe(1);
  });

  it('stops a run only when it holds: the store of a loop when X is 3', () => {
    // 10 SYS2061: ldx #0 / loop: inx / stx $c000 / cpx #5 / bne loop / rts
    const prg = fromSource('loop.prg', '.pc = $0801\n.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00\n.pc = $080d\nstart: ldx #0\nloop: inx\n stx $c000\n cpx #5\n bne loop\n rts\n');
    const p = reasmDebugProgram(analyze(createProject({ name: 'p', files: [prg] })), {});
    if ('problem' in p) throw new Error(p.problem);
    const m = reasmMachine(p), bp = 0x0810, hits = new Map<number, number>();
    const c = readyConds({ [bp]: { when: 'x == 3' } }, new Map()).get(bp);
    const stop = () => m.cpu.pc === bp && condStops(c, { a: m.cpu.a, x: m.cpu.x, y: m.cpu.y, s: m.cpu.s, p: m.cpu.p, pc: m.cpu.pc, peek: a => m.peek(a), raster: 0, cycle: 0 }, hits);
    expect(m.runUntil(stop, 1000)).toBe('stopped');
    expect(m.cpu.x).toBe(3);
    expect(m.peek(0xc000)).toBe(2);
    expect(m.runUntil(stop, 1000)).toBe('ended');
    expect(hits.get(bp)).toBe(1);
  });

  it('is kept in the project file', () => {
    const prg = fromSource('p.prg', '.pc = $c000\n rts\n');
    const project = { ...createProject({ name: 'p', files: [prg] }), breakpoints: [0xc000], breakConds: { 0xc000: { when: 'a == 1', every: 4 } } };
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(project)))).breakConds).toEqual({ 0xc000: { when: 'a == 1', every: 4 } });
    expect(serializeProject(createProject({ name: 'p', files: [prg] }))).not.toHaveProperty('breakConds');
  });
});
