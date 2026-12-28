/* Where a tune is moved to (spec 10.7, Flytta musiken): what a place in memory is worth, and what is said of it. */
import { describe, expect, it } from 'vitest';
import type { AsmMemoryPart } from '@mimir/core';
import { canMove, movedText, musicRooms, musicSpot, partText, placeAt, placeOf } from '../src/lib/music-move';

const map = { image: { start: 0x1000, end: 0x1800 }, area: { start: 0x1000, end: 0x1840 }, outside: [{ start: 0x0340, end: 0x0350 }] };
const parts: AsmMemoryPart[] = [{ start: 0x0801, end: 0x0a00, kind: 'code', name: 'start' }, { start: 0x2000, end: 0x2040, kind: 'sprite', name: 'ship' }, { start: 0x4000, end: 0x4100, kind: 'used', name: '' }];

describe('a place for music', () => {
  it('is refused over what the program has, and where the C64 needs it', () => {
    expect(musicSpot(map, 0x3000, parts)).toEqual({ area: { start: 0x3000, end: 0x3840 }, problem: null, notes: [] });
    expect(musicSpot(map, 0x1900, parts).problem).toBe('It would lie over ship, sprites: $2000–$203f, 64 B');
    expect(musicSpot(map, 0xd000, parts).problem).toMatch(/SID/);
    expect(musicSpot(map, 0x3010, parts).problem).toMatch(/whole pages/);
  });
  it('is taken with a word of warning where the code works, and under a ROM', () => {
    expect(musicSpot(map, 0x3a00, parts)).toMatchObject({ problem: null, notes: [expect.stringMatching(/\$4000–\$40ff/)] });
    expect(musicSpot(map, 0xa000, parts).notes[0]).toMatch(/BASIC's ROM/);
    expect(musicSpot(map, 0xe000, parts).notes[0]).toMatch(/KERNAL's ROM/);
    expect(musicSpot(map, 0xc000, parts).notes).toEqual([]);
  });
  it('is one of the free ones, those it fits in with where it begins', () => {
    expect(musicRooms(map, parts).map(r => [r.start, r.end, r.to])).toEqual([[0x0a00, 0x2000, 0x0a00], [0x2040, 0x4000, 0x2100], [0x4100, 0xd000, 0x4100], [0xe000, 0xfffa, 0xe000]]);
  });
  it('is typed, or a page of the map, kept inside of memory', () => {
    expect([placeOf('$2000'), placeOf('c000'), placeOf(' 0x1100 '), placeOf('music'), placeOf('')]).toEqual([0x2000, 0xc000, 0x1100, null, null]);
    expect([placeAt(map, 0x20), placeAt(map, 0xff), placeAt(map, -3)]).toEqual([0x2000, 0xf700, 0x0200]);
  });
  it('is said in words', () => {
    expect(partText(parts[2])).toBe('memory the code uses as it runs: $4000–$40ff, 256 B');
    const sid = new Uint8Array(1), of = (c: object) => ({ sid, check: { same: false, differs: 0, problem: null, stops: null, seconds: 125, whole: true, ...c } });
    expect(movedText(of({ same: true }), 1)).toBe('It plays exactly the same there: it was played and compared, 2:05 until it goes round.');
    expect(movedText(of({ same: true, whole: false }), 3)).toBe('It plays exactly the same there: its 3 songs were played and compared, 2:05 of it.');
    expect(movedText(of({ differs: 0.0003, problem: 'it does not play the same from 0:04' }), 1)).toBe('It does not play the same from 0:04: less than 0.1 % of its frames differ. A byte in it is an address and a sound at once.');
    expect(movedText(of({ differs: 1, stops: 3, problem: 'it stops: a JAM' }), 1)).toBe('It stops: a JAM (after 0:03).');
    expect([canMove(null), canMove(of({ same: true })), canMove(of({ differs: 0.1, problem: 'x' })), canMove(of({ stops: 0, differs: 1, problem: 'x' })), canMove(of({ stops: 208, differs: 1, problem: 'x' }))]).toEqual([false, true, true, false, true]);
  });
});
