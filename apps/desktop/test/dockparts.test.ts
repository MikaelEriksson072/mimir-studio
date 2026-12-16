/* The two at the foot of the Assembler's file list (spec 10.7 Skriptblocken i fillistan, 10.8): Scripts in the code and
 * Macros and code, each its own part of the list while open, together leaving the files room. */
import { describe, expect, it } from 'vitest';
import { CODE_LIB_PART, DOCK_ROOM, SCRIPTS_PART, codeLibPartOf, dockParts, scriptsPartOf } from '../src/lib/dockparts';

describe('the parts of the file list at its foot', () => {
  it('one open takes its own part, the other none, also the most one may have alone', () => {
    expect(dockParts(SCRIPTS_PART, null)).toEqual({ scripts: SCRIPTS_PART, lib: 0 });
    expect(dockParts(null, CODE_LIB_PART)).toEqual({ scripts: 0, lib: CODE_LIB_PART });
    expect(dockParts(null, 0.85)).toEqual({ scripts: 0, lib: 0.85 });
    expect(dockParts(null, null)).toEqual({ scripts: 0, lib: 0 });
  });

  it('both open as they were kept, while together they leave the files room', () => {
    expect(dockParts(0.3, 0.4)).toEqual({ scripts: 0.3, lib: 0.4 });
  });

  it('both open over the room: made smaller alike, the files keeping a quarter of the list', () => {
    const p = dockParts(SCRIPTS_PART, CODE_LIB_PART);
    expect(p.scripts + p.lib).toBeCloseTo(DOCK_ROOM);
    expect(p.scripts / p.lib).toBeCloseTo(SCRIPTS_PART / CODE_LIB_PART);
    const big = dockParts(0.85, 0.85);
    expect(big.scripts).toBeCloseTo(DOCK_ROOM / 2);
    expect(big.lib).toBeCloseTo(DOCK_ROOM / 2);
  });

  it('a part kept or dragged stays within its bounds; one not a number is the first part again', () => {
    expect(scriptsPartOf(0.01)).toBe(0.12);
    expect(scriptsPartOf(2)).toBe(0.85);
    expect(scriptsPartOf('x')).toBe(SCRIPTS_PART);
    expect(scriptsPartOf(Number.NaN)).toBe(SCRIPTS_PART);
    expect(codeLibPartOf(0.01)).toBe(0.2);
    expect(codeLibPartOf(null)).toBe(CODE_LIB_PART);
  });
});
