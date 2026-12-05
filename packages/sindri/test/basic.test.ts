/* The small evaluator for a start line's numbers: what a SYS goes to, worked out without the BASIC ROM. */
import { describe, expect, it } from 'vitest';
import { findSys } from '../src/index.ts';

const T: Record<string, number> = { '~': 0x9e, '+': 0xaa, '-': 0xab, '*': 0xac, '/': 0xad, '^': 0xae, 'π': 0xff };
/** where the SYS of a one-line program goes (`~` is SYS, the operators their tokens) */
const sysOf = (line: string): number | null => {
  const body = [...line].map(c => T[c] ?? c.charCodeAt(0)), mem = new Uint8Array(0x10000), next = 0x0801 + 4 + body.length + 1;
  mem.set([next & 0xff, next >> 8, 10, 0, ...body, 0, 0, 0], 0x0801);
  return findSys(a => mem[a]);
};

describe('the SYS of a start line', () => {
  it('is worked out with its operators, brackets and PEEK', () => {
    expect(sysOf('~2061')).toBe(2061);
    expect(sysOf('~ 9*4096+12*256-60')).toBe(0x9bc4);
    expect(sysOf('~(2000+61)')).toBe(2061);
    expect(sysOf('~A')).toBeNull();
  });

  it('knows π and ^, a sign weaker than ^ as in BASIC', () => {
    // Reflex's Mathematica, side A: 2262.34
    expect(sysOf('~ (π*π/(π^π))*π*π*π*π*π*π*π*π-π*π*π*π*π')).toBe(2262);
    expect(sysOf('~2^13+2679')).toBe(10871);
    expect(sysOf('~2^3^2')).toBe(64);
    expect(sysOf('~3000+-2^2')).toBe(2996);
  });
});
