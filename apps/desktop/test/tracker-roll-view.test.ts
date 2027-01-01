/* How SidTracker's piano roll is laid out (src/lib/tracker-roll-view.ts): what is seen of the scene and of the keys, the
 * grid's lines, what is under the pointer, and lengths in plain words. */
import { describe, expect, it } from 'vitest';
import { noteOf, type TrkHeard } from '@mimir/core';
import { cutAt, fitLines, gridRows, hitNote, LINE_MAX, LINE_MIN, lineBefore, hideBit, inSight, lineOf, noteAt, NOTE_LEAST, pageFor, rollGrids, rowOn, sayLength, sayNote, seenRows, snap, wheelAway, zooms } from '../src/lib/tracker-roll-view';

const n = (s: string): number => noteOf(s)!;
const heard = (at: number, to: number, note: number): TrkHeard => ({ at, to, note, ins: 1, row: at, round: 0, tied: false, from: 0, on: false, f: 0, bends: [], swings: [] });

describe('what is seen of the scene', () => {
  it('is a bar, two, four …, and all of it', () => {
    expect(zooms(64, 16)).toEqual([16, 32, 64]); expect(zooms(128, 16)).toEqual([16, 32, 64, 128]); expect(zooms(48, 16)).toEqual([16, 32, 48]); expect(zooms(8, 16)).toEqual([8]);
  });
  it('is as much as there is room for with rows that are easy to point at, or what was asked for', () => {
    expect(seenRows(64, 16, 840, 0)).toBe(64); expect(seenRows(128, 16, 840, 0)).toBe(64); expect(seenRows(128, 16, 300, 0)).toBe(16); expect(seenRows(128, 16, 90, 0)).toBe(16);
    expect(seenRows(128, 16, 840, 2)).toBe(32); expect(seenRows(128, 16, 840, 1000)).toBe(128); expect(seenRows(64, 16, 840, 8)).toBe(64);
  });
  it('goes on a page at a time, from a bar, before the row that sounds has left it', () => {
    expect(pageFor(10, 0, 64, 128, 16)).toBe(0); expect(pageFor(55, 0, 64, 128, 16)).toBe(0); expect(pageFor(56, 0, 64, 128, 16)).toBe(48); expect(pageFor(110, 48, 64, 128, 16)).toBe(64);
    expect(pageFor(0, 64, 64, 128, 16)).toBe(0); expect(pageFor(90, 0, 64, 64, 16)).toBe(0);
  });
  it('has the samples hidden by the same bit however many voices there are', () => { expect([hideBit(0, 3), hideBit(3, 3), hideBit(3, 6), hideBit(6, 6)]).toEqual([1, 128, 8, 128]); });
});

describe('notes one after the other', () => {
  it('go round in the scene, and in the part of it that goes round when they are in that', () => {
    expect([0, 10, 62].map(r => rowOn(r, 4, 64, null))).toEqual([4, 14, 2]);
    expect([16, 28, 31].map(r => rowOn(r, 4, 64, { from: 16, to: 32 }))).toEqual([20, 16, 19]); expect([4, 12, 32, 62].map(r => rowOn(r, 4, 64, { from: 16, to: 32 }))).toEqual([8, 16, 36, 2]);
    expect(rowOn(2, 4, 64, { from: 0, to: 4 })).toBe(2); expect(rowOn(16, 40, 64, { from: 16, to: 32 })).toBe(24);
  });
});

describe('what is seen of the keys', () => {
  it('has a line for each note, the highest at the top', () => { expect(lineOf(96)).toBe(0); expect(noteAt(lineOf(n('C-4')))).toBe(n('C-4')); expect([n('C-4'), n('F#3')].map(sayNote)).toEqual(['C4', 'F#3']); });
  it('is all notes, in the middle, with lines as high as there is room for', () => {
    const f = fitLines([n('C-4')], [n('C-5')], 600);
    expect(f.h).toBe(LINE_MAX); expect(f.top + 600 / f.h / 2).toBeCloseTo(lineOf(n('F#4')) + 0.5, 5);
  });
  it('is from C-3 to C-6 in a scene with no notes', () => { const f = fitLines([], [], 600), seen = 600 / f.h; expect(f.top).toBeLessThan(lineOf(n('C-6'))); expect(f.top + seen).toBeGreaterThan(lineOf(n('C-3')) + 1); });
  it('is all of the voice where not all have room, and as many of the others as can be', () => {
    const f = fitLines([n('C-2'), n('G-2')], [n('C-3'), n('C-3'), n('C-7')], 300), seen = 300 / f.h, sees = (note: number) => lineOf(note) >= f.top - 0.02 && lineOf(note) + 1 <= f.top + seen + 0.02;
    expect(f.h).toBe(LINE_MIN); expect([n('C-2'), n('G-2'), n('C-3')].every(sees)).toBe(true); expect(sees(n('C-7'))).toBe(false);
  });
  it('of a voice with none is chosen from the others’', () => { const f = fitLines([], [n('C-1'), n('C-1'), n('C-7')], 200), seen = 200 / f.h; expect(lineOf(n('C-1')) + 1).toBeLessThanOrEqual(f.top + seen + 0.02); });
});

describe('the song gone along with, as the view is moved', () => {
  /** the wheel turned so many px, so many ms after the last time */
  const turned = () => { const away = wheelAway(); let now = 0; return (deltaX: number, deltaY: number, after = 16, shiftKey = false) => away({ deltaX, deltaY, shiftKey, timeStamp: now += after }); };
  it('is not let go of by going up and down, however far', () => { const go = turned(); expect(Array.from({ length: 50 }, (_, i) => go(0, i % 3 ? 400 : -400)).some(Boolean)).toBe(false); });
  it('is by a notch sideways, or with Shift, whichever way the browser says that', () => { expect(turned()(100, 0)).toBe(true); expect(turned()(-100, 0)).toBe(true); expect(turned()(0, 100, 16, true)).toBe(true); expect(turned()(100, 0, 16, true)).toBe(true); });
  it('is not by a finger that slips to the side on its way up or down, nor by a little now and then', () => {
    const go = turned(); expect(Array.from({ length: 50 }, () => go(12, 30)).some(Boolean)).toBe(false); expect([go(2, 1), go(3, 0), go(1, 0)]).toEqual([false, false, false]);
    const slow = turned(); expect(Array.from({ length: 20 }, () => slow(10, 0, 400)).some(Boolean)).toBe(false);
  });
  it('is by a finger drawn sideways', () => { const go = turned(); expect(Array.from({ length: 6 }, () => go(9, 1))).toEqual([false, false, false, false, true, true]); });
  it('keeps the keys that were gone to while there is a note among them', () => {
    const top = lineOf(n('C-5')); expect(inSight([n('C-5')], top, 12)).toBe(true); expect(inSight([n('C-4')], top, 12)).toBe(false); expect(inSight([n('C#4')], top, 12)).toBe(true); expect(inSight([n('C#5'), n('C-2')], top, 12)).toBe(false); expect(inSight([], top, 12)).toBe(false);
  });
});

describe('the grid', () => {
  it('has the parts of the beat, the beat and the bar', () => { expect(rollGrids(4, 16).map(g => `${g.rows} ${g.name}`)).toEqual(['1 ¼ beat', '2 ½ beat', '4 Beat', '16 Bar']); expect(rollGrids(6, 24).map(g => g.name)).toEqual(['⅙ beat', '⅓ beat', '½ beat', 'Beat', 'Bar']); });
  it('is the one that was chosen, or the next finer one in a song with another beat', () => { expect(gridRows(4, 16, undefined, 4)).toBe(1); expect(gridRows(4, 16, undefined, 2)).toBe(2); expect(gridRows(6, 24, 4, 4)).toBe(3); expect(gridRows(4, 16, 100, 2)).toBe(16); });
  it('pulls to its lines, and to where a note was', () => { expect([snap(5.4, 4), snap(6.2, 4), snap(5.2, 4, 5), snap(7, 4, 5)]).toEqual([4, 8, 5, 8]); expect([lineBefore(7, 4), lineBefore(8, 4)]).toEqual([4, 8]); });
  it('cuts a note at the line inside it that is nearest, or between two rows', () => { expect(cutAt(5.2, 0, 8, 4)).toBe(4); expect(cutAt(0.4, 0, 8, 4)).toBe(4); expect(cutAt(6.8, 5, 8, 4)).toBe(7); expect(cutAt(5.1, 5, 6, 4)).toBe(0); });
});

it('lengths are said in beats and bars', () => {
  expect([1, 2, 3, 4, 5, 6, 8, 11, 12, 16, 19, 32].map(r => sayLength(r, 4, 16))).toEqual(['¼ beat', '½ beat', '¾ beat', '1 beat', '1¼ beats', '1½ beats', '2 beats', '2¾ beats', '3 beats', '1 bar', '4¾ beats', '2 bars']);
  expect([1, 2, 3, 4, 5, 8, 9, 10].map(r => sayLength(r, 6, 24))).toEqual(['⅙ beat', '⅓ beat', '½ beat', '⅔ beat', '5 rows', '1⅓ beats', '1½ beats', '1⅔ beats']); expect([2, 5, 8].map(r => sayLength(r, 3, 12))).toEqual(['⅔ beat', '1⅔ beats', '2⅔ beats']);
});

describe('what is under the pointer', () => {
  const list = [heard(0, 4, 50), heard(4, 8, 50), heard(9, 9.2, 60)], at = (x: number, note: number, px = 10) => hitNote(list, x, lineOf(note), px, k => lineOf(k.note));
  it('is a note, or its right end: inside it and a little past it', () => { expect(at(5, 50)).toEqual({ i: 0, end: false }); expect(at(35, 50)).toEqual({ i: 0, end: true }); expect(at(41, 50)).toEqual({ i: 1, end: false }); expect(at(83, 50)).toEqual({ i: 1, end: true, past: true }); expect(at(86, 50)).toBeNull(); expect(at(5, 51)).toBeNull(); });
  it('a short note is wide enough to be pointed at', () => { expect(at(90 + NOTE_LEAST - 1, 60)).toEqual({ i: 2, end: true }); expect(at(91, 60)).toEqual({ i: 2, end: false }); });
});
