/* Where graphics are put (spec 10.7, Flytta grafiken): what a place in memory is worth, and the registers it asks for. */
import { describe, expect, it } from 'vitest';
import { asmVicSetup, type AsmMemoryPart } from '@mimir/core';
import { gfxPlaceAt, gfxSpot, gfxStep, vicRows, vicWithText } from '../src/lib/gfx-place';

const parts: AsmMemoryPart[] = [{ start: 0x0801, end: 0x0a00, kind: 'code', name: 'start' }, { start: 0x2000, end: 0x2040, kind: 'sprite', name: 'ship' }, { start: 0x4000, end: 0x4100, kind: 'used', name: '' }, { start: 0x4400, end: 0x47e8, kind: 'screen', name: 'level' }];

describe('a place for graphics', () => {
  it('is refused where the VIC cannot show them, and over what the program has', () => {
    expect(gfxSpot('charset', 2048, 0x3000, parts)).toEqual({ area: { start: 0x3000, end: 0x3800 }, problem: null, notes: [] });
    expect(gfxSpot('charset', 2048, 0x3100, parts).problem).toBe('The VIC reads a charset from a multiple of $0800: $3000 and $3800 are the nearest');
    expect(gfxSpot('charset', 2048, 0x1800, parts).problem).toBe('The VIC sees the character ROM at $1000–$1fff, not the memory there');
    expect(gfxSpot('sprite', 128, 0x9040, parts).problem).toMatch(/\$9000–\$9fff/);
    expect(gfxSpot('charset', 2048, 0x2000, parts).problem).toBe('It would lie over ship, sprites: $2000–$203f, 64 B');
    expect(gfxSpot('sprite', 128, 0xffc0, parts).problem).toBe('The sprites would go past $ffff');
    expect(gfxSpot('bitmap', 8000, 0, parts).problem).toMatch(/zero page/);
  });
  it('is taken with a word of warning', () => {
    expect(gfxSpot('sprite', 64, 0x4080, parts).notes).toEqual([expect.stringMatching(/\$4000–\$40ff.*changes the sprites/)]);
    expect(gfxSpot('screen', 1000, 0x0400, parts).notes).toEqual([expect.stringMatching(/READY\./)]);
    expect(gfxSpot('sprite', 64, 0x0340, parts).notes).toEqual([expect.stringMatching(/\$0314/)]);
    expect(gfxSpot('charset', 2048, 0xd000, parts).notes).toEqual([expect.stringMatching(/\$01 = \$34/)]);
    expect(gfxSpot('bitmap', 8000, 0xe000, parts).notes).toEqual([expect.stringMatching(/\$d000–\$dfff too/)]);
    expect(gfxSpot('sprite', 256, 0x7f80, parts).notes).toEqual(['Those from $8000 on are in VIC bank 2: the VIC shows one bank at a time.']);
  });
  it('is stepped to and kept inside of memory', () => {
    expect([gfxPlaceAt('charset', 2048, 0x3123), gfxPlaceAt('sprite', 256, 0xffff), gfxPlaceAt('bitmap', 8000, 0x7000)]).toEqual([0x3000, 0xff00, 0x6000]);
    expect([gfxStep('sprite', 64, 0x3000, 1, 0), gfxStep('screen', 1000, 0x0400, 0, 1), gfxStep('bitmap', 8000, 0x6000, 0, 1), gfxStep('screen', 1000, 0x0400, -2, 0)]).toEqual([0x3040, 0x1400, 0x8000, 0x0400]);
  });
});

describe('the registers for a place', () => {
  it('of a charset with a screen', () => {
    const s = asmVicSetup('charset', 2048, 0x7000, parts, false), rows = vicRows(s, s.with[0], [0]);
    expect(rows.map(r => [r.reg, r.value, r.bits])).toEqual([['$dd00', 'bank 1', '%xxxxxx10'], ['$d018', '$1c', '%0001110x'], ['$d011', '$1b', '%x00xxxxx'], ['$d016', '$c8', '%xxx0xxxx'], ['$01', '$37', '%xxxxx111']]);
    expect(rows[0].said).toMatch(/shows bank 0 now/);
    expect(vicRows(s, null, [1])[1]).toMatchObject({ value: '', bits: '%xxxx110x' });
    expect(vicWithText(s.with[0])).toBe('the screen level, $4400');
  });
  it('of sprites: their pointers after the screen', () => {
    const s = asmVicSetup('sprite', 256, 0xe000, parts), rows = vicRows(s, s.with[0], [0]);
    expect(rows.map(r => [r.reg, r.value])).toEqual([['$dd00', 'bank 3'], ['$d018', ''], ['$c3f8–$ff', '$80–$83'], ['$01', '$35']]);
  });
  it('of what is under the ROMs and the I/O', () => {
    expect([0xa000, 0xe000, 0xd000].map(a => vicRows(asmVicSetup('charset', 2048, a, parts), null, [0]).at(-1)!.value)).toEqual(['$36', '$35', '$34']);
  });
});
