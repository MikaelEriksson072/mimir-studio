/* SidTracker's changes for its worker (spec 10.10). */
import { describe, expect, it } from 'vitest';
import { newInstrument, newPattern, newSong, trkPatch, trkPatched } from '../src';

describe('what changed in a song', () => {
  it('is all that is sent, and what did not change stays the same object', () => {
    const a = newSong();
    a.instruments.push(newInstrument('B')); a.patterns.push(newPattern(16));
    const b = { ...a, title: 'New', instruments: [a.instruments[1], newInstrument('C'), a.instruments[0]] };
    const p = trkPatch(a, b);
    expect(Object.keys(p.set)).toEqual(['title']); expect(Object.keys(p.lists)).toEqual(['instruments']);
    const c = trkPatched(a, structuredClone(p));
    expect(c).toEqual(b); expect(c.instruments[0]).toBe(a.instruments[1]); expect(c.instruments[2]).toBe(a.instruments[0]); expect(c.patterns).toBe(a.patterns);
    expect(trkPatch(b, b)).toEqual({ set: {}, lists: {} });
  });
  it('is of an instrument only the part that was changed', () => {
    const a = newSong(), i = a.instruments[0], b = { ...a, instruments: [{ ...i, sr: 1, filter: { ...i.filter, resonance: 3 } }] }, c = trkPatched(a, structuredClone(trkPatch(a, b)));
    expect(c).toEqual(b); expect(c.instruments[0]).not.toBe(i);
    for (const k of ['steps', 'pulse', 'vibrato'] as const) expect(c.instruments[0][k]).toBe(i[k]);
    expect(c.instruments[0].filter.cutoff).toBe(i.filter.cutoff);
  });
});
