/* The rows of a scene that go round, picked on the bars over SidTracker's piano roll (src/lib/tracker-range.ts): which row a
 * place on the bars stands for, what the two buttons do to the part and to the line, and what is said of it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.addEventListener ??= () => undefined; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import { newScene, newSong, type TrkSong } from '@mimir/core';
import { openTrkSong, setPref, setRange, trk, undo } from '../src/store/tracker';
import { barsHeld, barsRow, barsTo, noRange, rangeNow, sayRange, withEnd, withStart } from '../src/lib/tracker-range';
import { goLine, rollSize, useRoll } from '../src/lib/tracker-roll';

const song = (rows = 64): TrkSong => { const s = newSong(); return { ...s, scenes: [newScene(s, rows, 'One'), newScene(s, 32, 'Two')] }; };
const PX = 13;
beforeEach(() => { openTrkSong(song()); setPref('view', 'roll'); setPref('sizes', {}); rollSize('rollGrid', 1); useRoll.setState({ said: null }); });

/** pressed at a row, with a part of one, drawn over the others and let go */
const bars = (end: boolean, row: number, ...to: number[]) => { const h = barsHeld(end); barsTo(h, row * PX, PX, true, false); for (const r of to) barsTo(h, r * PX, PX, false, false); };
const left = (row: number, ...to: number[]) => bars(false, row, ...to), right = (row: number, ...to: number[]) => bars(true, row, ...to);
const now = () => { const r = rangeNow(); return [r && [r.from, r.to], trk().cursor.row]; };

describe('the place on the bars', () => {
  const s = { rows: 64, bar: 16, beat: 4 }, at = (row: number, o: Partial<{ grid: number; end: boolean; number: boolean; px: number }> = {}) => barsRow(row * (o.px ?? PX), o.px ?? PX, s, { grid: 1, end: false, number: false, ...o });
  it('is the row that is pointed at, by the grid, and for an end the nearest line', () => {
    expect([1.2, 5.9, 21.5].map(r => at(r))).toEqual([1, 5, 21]); expect([1.2, 5.6, 21.7].map(r => at(r, { end: true }))).toEqual([1, 6, 22]);
    expect([3.2, 6.9].map(r => at(r, { grid: 2 }))).toEqual([2, 6]); expect([2.8, 6.9, 9.2].map(r => at(r, { grid: 2, end: true }))).toEqual([2, 6, 10]);
  });
  it('is the beat\'s line that it is beside, on either side of it', () => {
    for (const end of [false, true]) expect([3.7, 4.3, 15.6, 16.4, 63.7].map(r => at(r, { end }))).toEqual([4, 4, 16, 16, end ? 64 : 63]);
    // (seen from far away there is still room between the lines for the rows of the grid)
    expect([15.4, 14.4, 13.1].map(r => at(r, { px: 4 }))).toEqual([16, 14, 13]);
  });
  it('is the bar\'s first row where its number is pressed, and stays inside the scene', () => {
    expect([16.8, 48.8].map(r => at(r, { number: true }))).toEqual([16, 48]); expect(at(17.2, { number: true })).toBe(17);
    expect([-3, 80].map(r => at(r))).toEqual([0, 63]); expect([-3, 80].map(r => at(r, { end: true }))).toEqual([0, 64]);
  });
});

describe('the two buttons', () => {
  it('put where the part begins and where it ends, in either order, and the left one the line too', () => {
    left(16.1); expect(now()).toEqual([[16, 64], 16]); right(48.1); expect(now()).toEqual([[16, 48], 16]);
    noRange(); expect(now()).toEqual([null, 16]); goLine(0); right(32.1); expect(now()).toEqual([[0, 32], 0]); left(8.1); expect(now()).toEqual([[8, 32], 8]);
    expect(trk().past).toHaveLength(0);
  });
  it('make room for each other: a start after the end, and an end before the start', () => {
    left(16.1); right(32.1); left(40.1); expect(now()).toEqual([[40, 64], 40]); right(24.1); expect(now()).toEqual([[0, 24], 0]);
    left(24.1); expect(now()).toEqual([[24, 64], 24]);
  });
  it('take the part away at the scene\'s start and end, and no part ends before its first row', () => {
    left(16.1); left(0.1); expect(now()).toEqual([null, 0]); right(32.1); right(64); expect(now()).toEqual([null, 0]); expect(trk().ranges).toEqual({});
    left(16.1); right(0.2); expect(now()).toEqual([[16, 64], 16]);
  });
  it('go along with the pointer, and drawn back all is as it was', () => {
    left(16.1); right(32.1); left(20.1, 40.1); expect(now()).toEqual([[40, 64], 40]);
    noRange(); left(16.1); right(32.1); left(20.1, 40.1, 24.1); expect(now()).toEqual([[24, 32], 24]);
    goLine(28); right(20.1); expect(now()).toEqual([[0, 20], 0]); left(4.1); goLine(12); right(8.1, 16.1); expect(now()).toEqual([[4, 16], 12]);
  });
  it('are for the scene that is shown', () => { left(16.1); trk().set({ scene: 1 }); expect(rangeNow()).toBeNull(); right(8.1); expect(trk().ranges).toEqual({ 0: { from: 16, to: Infinity }, 1: { from: 0, to: 8 } }); undo(); expect(trk().ranges).toHaveProperty('0'); });
  it('have an end that is the scene\'s own wherever that is', () => { expect(withStart(null, 8)).toEqual({ from: 8, to: Infinity }); expect(withEnd({ from: 8, to: 12 }, 64, 64)).toEqual({ from: 8, to: Infinity }); expect(withEnd({ from: 70, to: Infinity }, 8, 64)).toEqual({ from: 0, to: 8 }); });
});

describe('what is said', () => {
  it('is the bars, or from where to where and how long that is', () => {
    const s = { bar: 16, beat: 4 }, say = (from: number, to: number) => sayRange({ from, to }, 64, s);
    expect([say(16, 32), say(16, 48), say(0, 64), say(20, 44), say(24, 64), say(17, 18)]).toEqual(['bar 2', 'bars 2 to 3', 'bars 1 to 4', '2.2 to 3.4 (6 beats)', '2.3 to the end (10 beats)', '2.1 to 2.1 (¼ beat)']);
  });
  it('what Space plays, as it is changed', () => {
    const said = () => useRoll.getState().said?.text;
    left(16.1); right(32.1); expect(said()).toBe('Space plays bar 2 round and round'); noRange(); expect(said()).toBe('Space plays all of the scene round and round');
    // (the same again: nothing is said)
    setRange(0, { from: 16, to: 32 }); useRoll.setState({ said: null }); left(16.1); expect(said()).toBeUndefined();
  });
});
