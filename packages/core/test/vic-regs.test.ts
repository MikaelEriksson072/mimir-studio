/* The VIC's registers at a place of a frame (spec 10.7, VIC-registren på en plats), without ROMs: the writes played
 * onto the registers a frame began with, a read's value, the mode and memory in words. AsmC64.vicRegsAt is tested
 * on a run in vicframe.test.ts. */
import { describe, expect, it } from 'vitest';
import { VIC_BANK, type VicWrite } from '../src/c64/vic-beam';
import { putWrite, regsPlayed, regsRead, regsSummary, VIC_NOW_REGS, VIC_REG_COUNT } from '../src/c64/vic-regs';

const regs = (o: Record<number, number> = {}) => { const r = new Uint8Array(VIC_BANK + 1); for (const [k, v] of Object.entries(o)) r[+k] = v; return r; };
const now = { 0x13: 0x11, 0x14: 0x22, 0x19: 0x71, 0x1e: 0x03, 0x1f: 0x80 };

describe('putWrite and regsPlayed', () => {
  it('puts a write into the registers: the bank\'s number, a register\'s byte; not the read-only ones', () => {
    const r = regs();
    putWrite(r, { reg: 0x20, value: 0x0e });
    putWrite(r, { reg: VIC_BANK, value: 6 });
    for (const k of VIC_NOW_REGS) putWrite(r, { reg: k, value: 0xff });
    putWrite(r, { reg: 0x3f, value: 1 });
    expect([r[0x20], r[VIC_BANK], ...VIC_NOW_REGS.map(k => r[k]), r[0x3f]]).toEqual([0x0e, 2, 0, 0, 0, 0, 0, 0]);
  });

  it('plays a frame\'s writes up to a place onto the registers it began with, the place\'s own cycle too, and leaves those alone', () => {
    const start = regs({ 0x20: 5, 0x18: 0x15 }), at = 1000;
    const ws: VicWrite[] = [{ at: at + 100 * 63 + 20, reg: 0x20, value: 2 }, { at: at + 150 * 63 + 5, reg: 0x18, value: 0x17 }, { at: at + 150 * 63 + 9, reg: 0x20, value: 6 }];
    const b = regsPlayed(start, ws, at, 100 * 63 + 19);
    expect([b[0x20], b[0x18]]).toEqual([5, 0x15]);
    const p = regsPlayed(start, ws, at, 100 * 63 + 20);
    expect([p[0x20], p[0x18]]).toEqual([2, 0x15]);
    const q = regsPlayed(start, ws, at, Infinity);
    expect([q[0x20], q[0x18]]).toEqual([6, 0x17]);
    expect([start[0x20], start[0x18]]).toEqual([5, 0x15]);
  });
});

describe('regsRead', () => {
  it('gives each register as a read does on the line: the raster for $D012 and $D011 bit 7, the bits that do nothing 1, the read-only ones now', () => {
    const w = regs({ 0x00: 0x18, 0x11: 0x9b, 0x12: 0x37, 0x16: 0x08, 0x18: 0x14, 0x1a: 0x01, 0x20: 0x0e, 0x2e: 0x07 });
    const r = regsRead(w, 0x10a, now);
    expect(r.length).toBe(VIC_REG_COUNT);
    expect([r[0x00], r[0x11], r[0x12], r[0x16], r[0x18], r[0x1a], r[0x20], r[0x2e]]).toEqual([0x18, 0x9b, 0x0a, 0xc8, 0x15, 0xf1, 0xfe, 0xf7]);
    expect(regsRead(w, 60, now)[0x11]).toBe(0x1b);
    expect(VIC_NOW_REGS.map(k => r[k])).toEqual([0x11, 0x22, 0x71, 0x03, 0x80]);
  });
});

describe('regsSummary', () => {
  it('says the mode, where the screen and the characters or the bitmap are, the bank, the rows, columns and scroll', () => {
    expect(regsSummary(regs({ 0x11: 0x1b, 0x16: 0xc8, 0x18: 0x15 }), 0)).toBe('Text · screen $0400 · characters $1000 (the character ROM: upper case) · bank 0 · the screen on, 25 rows, 40 columns · scroll X 0, Y 3');
    expect(regsSummary(regs({ 0x11: 0x1b, 0x16: 0xd8, 0x18: 0x17 }), 0)).toBe('Multicolour text · screen $0400 · characters $1800 (the character ROM: lower case) · bank 0 · the screen on, 25 rows, 40 columns · scroll X 0, Y 3');
    // (bank 1 has no character ROM; bank 2 does, at $9000)
    expect(regsSummary(regs({ 0x11: 0x5b, 0x16: 0xc8, 0x18: 0x14 }), 1)).toContain('Extended colour text · screen $4400 · characters $5000 · bank 1');
    expect(regsSummary(regs({ 0x11: 0x1b, 0x16: 0xc8, 0x18: 0x14 }), 2)).toContain('characters $9000 (the character ROM: upper case) · bank 2');
    expect(regsSummary(regs({ 0x11: 0x37, 0x16: 0x07, 0x18: 0x78 }), 1)).toBe('Bitmap · screen $5C00 · bitmap $6000 · bank 1 · the screen on, 24 rows, 38 columns · scroll X 7, Y 7');
    expect(regsSummary(regs({ 0x11: 0x3b, 0x16: 0xd8, 0x18: 0x38 }), 3)).toContain('Multicolour bitmap · screen $CC00 · bitmap $E000 · bank 3');
    expect(regsSummary(regs({ 0x11: 0x0b, 0x16: 0xc8 }), 0)).toContain('Text · screen $0000 · characters $0000 · bank 0 · the screen off');
    expect(regsSummary(regs({ 0x11: 0x5b, 0x16: 0xd8 }), 0)).toMatch(/^Invalid mode \(ECM \+ MCM: black\)/);
  });
});
