/* SidTracker's piano roll (spec 10.10): a pattern's rows as blocks, and the rows again after each edit. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { TrkEngine } from '../src/tracker/engine';
import {
  trkBlocks, trkBlocksInstrument, trkClipIn, trkCopyBlocks, trkDrawBlock, trkEraseBlocks, trkGrids, trkJoinBlocks, trkMoveBlocks, trkPaintBlocks, trkPasteBlocks, trkPutEffects, trkQuantize, trkSetRows, trkSizeBlocks, trkSpan, trkSplitBlock, type TrkRolled, type TrkRollIn,
} from '../src/tracker/roll';
import { trkHeard, trkRingsIn, trkRingsInto, trkRollIn } from '../src/tracker/heard';
import { CMD, emptyRow, newInstrument, newPattern, newSong, NOTE_MAX, NOTE_OFF, rowOf, rowText, TRK_COMMANDS, tidyRow, trkShared, type TrkRow, type TrkSong } from '../src/tracker/song';
import { longer } from './helpers/roll-longer';

/** rows from their text, the rows between empty */
const rows = (n: number, at: Record<number, string>): TrkRow[] => { const p = newPattern(n).rows; for (const [k, t] of Object.entries(at)) p[+k] = rowOf(t); return p; };
/** the rows that have something, as text */
const text = (r: readonly TrkRow[]): Record<number, string> => Object.fromEntries(r.flatMap((x, i) => (rowText(x) === '--- .. ...' ? [] : [[i, rowText(x)]])));
const brief = (r: readonly TrkRow[], how?: TrkRollIn) => trkBlocks(r, how).map(b => `${b.row}+${b.rows} ${b.note}`);

describe('a pattern as blocks', () => {
  it('lets a note last to the next one, to where it is let go, or to the pattern\'s end', () => {
    const b = trkBlocks(rows(16, { 0: 'C-4 02 ...', 4: 'D-4 .. ...', 6: '=== .. ...', 8: 'E-4 01 ...' }));
    expect(b.map(x => [x.row, x.rows, x.note, x.ins, x.open])).toEqual([[0, 4, 49, 2, false], [4, 2, 51, 2, false], [8, 8, 53, 1, true]]);
  });
  it('gives a note with no instrument named before it the pattern\'s last one, as it goes round, and else the first', () => {
    expect(trkBlocks(rows(8, { 0: 'C-4 .. ...', 4: 'C-4 03 ...' })).map(b => b.ins)).toEqual([3, 3]);
    expect(trkBlocks(rows(8, { 0: 'C-4 .. ...' })).map(b => b.ins)).toEqual([1]);
    // (one named on a row without a note is the next one's)
    expect(trkBlocks(rows(8, { 0: 'C-4 01 ...', 2: '--- 04 ...', 4: 'C-4 .. ...' })).map(b => b.ins)).toEqual([1, 4]);
  });
  it('says how long a note that is cut is heard, how late one starts, and its commands', () => {
    const [a, b, c] = trkBlocks(rows(16, { 0: 'C-4 01 E03', 4: 'C-4 .. C02', 6: '--- .. 443', 8: 'C-4 .. ...', 9: '--- .. F06', 10: '--- .. E00' }), { frames: 6 });
    expect([a.heard, a.rows, b.late, c.heard, c.rows]).toEqual([0.5, 4, 2, 2, 8]);
    expect(b.cmds).toEqual([{ at: 0, cmd: CMD.late, arg: 2 }, { at: 2, cmd: CMD.vibrato, arg: 0x43 }]);
    expect(c.cmds.map(x => x.cmd)).toEqual([CMD.speed, CMD.cut]);
    // (a cut that the next one comes before, and one that comes after the note's end, end nothing)
    expect(trkBlocks(rows(8, { 0: 'C-4 01 E20', 2: '--- .. E06' }), { frames: 6 })[0].heard).toBe(3);
    expect(trkBlocks(rows(8, { 0: 'C-4 01 E20', 2: 'D-4 01 ...' }), { frames: 6 })[0].heard).toBe(2);
    // (one that is over just as the next one is read has ended it)
    expect(trkBlocks(rows(8, { 0: 'C-4 01 E0C', 2: '--- .. E04' }), { frames: 6 })[0].heard).toBe(2);
    expect(trkBlocks(rows(8, { 0: 'C-4 01 E0D', 2: '--- .. E03' }), { frames: 6 })[0].heard).toBe(2.5);
  });
});

describe('blocks drawn and taken away', () => {
  it('draws one with its end, up to the next, and cuts the one it begins inside short', () => {
    const none = newPattern(16).rows, a = trkDrawBlock(none, { row: 4, rows: 4, note: 49, ins: 2 });
    expect([text(a.rows), a.at]).toEqual([{ 4: 'C-4 02 ...', 8: '=== .. ...' }, [4]]);
    expect(text(trkDrawBlock(a.rows, { row: 2, rows: 8, note: 51, ins: 2 }).rows)).toEqual({ 2: 'D-4 02 ...', 4: 'C-4 02 ...', 8: '=== .. ...' });
    // (begun inside: what was left of the other after it is gone)
    const long = trkDrawBlock(none, { row: 0, rows: 16, note: 49, ins: 1 }).rows;
    expect(text(trkDrawBlock(long, { row: 4, rows: 2, note: 51, ins: 1 }).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'D-4 01 ...', 6: '=== .. ...' });
    // (on the same row: in its place, without its commands)
    expect(text(trkDrawBlock(rows(8, { 0: 'C-4 01 443', 4: '=== .. ...' }), { row: 0, rows: 2, note: 60, ins: 3 }).rows)).toEqual({ 0: 'B-4 03 ...', 2: '=== .. ...' });
  });
  it('gives back the same rows when there is no place, no note, or nothing to do', () => {
    const r = rows(8, { 0: 'C-4 01 ...' });
    expect(trkDrawBlock(r, { row: 8, rows: 1, note: 49, ins: 1 }).rows).toBe(r);
    expect(trkDrawBlock(r, { row: 2, rows: 1, note: 97, ins: 1 }).rows).toBe(r);
    expect(trkEraseBlocks(r, [3]).rows).toBe(r);
    expect(trkMoveBlocks(r, [0], { by: 0, up: 0 }).rows).toBe(r);
    expect(trkSizeBlocks(r, [0], null).rows).toBe(r);
    const s = newSong();
    expect(trkSetRows(s, 0, s.patterns[0].rows.slice())).toBe(s);
  });
  it('leaves silence where one was, and the one before as long as it was', () => {
    const r = rows(16, { 0: 'C-4 01 ...', 4: 'D-4 .. ...', 8: 'E-4 .. ...' });
    expect(text(trkEraseBlocks(r, [4]).rows)).toEqual({ 0: 'C-4 01 ...', 4: '=== .. ...', 8: 'E-4 .. ...' });
    // (the last one sounds on round to where the first one was)
    expect(text(trkEraseBlocks(r, [0]).rows)).toEqual({ 0: '=== .. ...', 4: 'D-4 01 ...', 8: 'E-4 .. ...' });
    expect(text(trkEraseBlocks(r, [0, 4, 8]).rows)).toEqual({});
  });
  it('ends a block that is drawn to the pattern\'s end there', () => {
    const r = rows(16, { 4: 'C-4 01 ...', 8: '=== .. ...' }), a = trkDrawBlock(r, { row: 12, rows: 4, note: 49, ins: 1 });
    expect(text(a.rows)).toEqual({ 4: 'C-4 01 ...', 8: '=== .. ...', 12: 'C-4 01 ...', 15: '--- .. E04' });
    expect(trkBlocks(a.rows).map(b => [b.row, b.rows, b.heard, b.open, b.cmds.length])).toEqual([[4, 4, 4, false, 0], [12, 4, 4, false, 0]]);
    // (the last row's own number of frames, less the two in which the next note is read)
    expect(text(trkDrawBlock(r, { row: 12, rows: 9, note: 49, ins: 1 }, { frames: 6, last: 8 }).rows)[15]).toBe('--- .. E06');
    // (away from the end it is let go as any other, and it is the same again when it comes back)
    expect(text(trkMoveBlocks(a.rows, [12], { by: -2 }).rows)).toEqual({ 4: 'C-4 01 ...', 8: '=== .. ...', 10: 'C-4 01 ...', 14: '=== .. ...' });
    expect(text(trkMoveBlocks(a.rows, [12], { up: 2 }).rows)[15]).toBe('--- .. E04');
    // (another drawn after it takes the end over)
    expect(text(trkDrawBlock(a.rows, { row: 14, rows: 1, note: 51, ins: 1 }).rows)).toEqual({ 4: 'C-4 01 ...', 8: '=== .. ...', 12: 'C-4 01 ...', 14: 'D-4 01 ...', 15: '=== .. ...' });
  });
  it('lets one that has no room for its end sound on, but not into a rest at the pattern\'s beginning', () => {
    const r = rows(16, { 4: 'C-4 01 ...', 8: '=== .. ...', 15: '--- .. F06' }), b = { row: 15, rows: 1, note: 49, ins: 1 };
    expect(text(trkDrawBlock(r, b).rows)).toEqual({ 0: '=== .. ...', 4: 'C-4 01 ...', 8: '=== .. ...', 15: 'C-4 01 F06' });
    // (something else sounds on into it: that is as it was)
    expect(text(trkDrawBlock(r, b, { rings: true }).rows)[0]).toBeUndefined();
    expect(text(trkEraseBlocks(r, [4], { rings: true }).rows)[4]).toBe('=== .. ...');
  });
  it('knows the end from a cut in the last row only where no cut before it ends the note', () => {
    const r = rows(16, { 0: 'C-4 01 ...', 4: '=== .. ...', 12: 'E-4 01 ...', 14: '--- .. E08', 15: '--- .. E04' }), how = { frames: 6 };
    expect(trkEraseBlocks(r, [], how).rows).toBe(r); expect(text(trkMoveBlocks(r, [0], { up: 1 }, how).rows)).toEqual({ ...text(r), 0: 'C#4 01 ...' });
    expect(trkBlocks(r, how)[1]).toMatchObject({ heard: 3 + 4 / 6, open: false });
  });
  it('ends one there from a row before the last, when that has another command', () => {
    const r = rows(16, { 14: '--- .. A81', 15: '--- .. F06' }), b = { row: 12, rows: 4, note: 49, ins: 1 }, a = trkDrawBlock(r, b);
    expect(text(a.rows)).toEqual({ 12: 'C-4 01 ...', 13: '--- .. E10', 14: '--- .. A81', 15: '--- .. F06' });
    // (it is known there as the note's end: that is where the pattern ends, and it is none of its commands)
    expect(trkBlocks(a.rows).map(x => [x.rows, x.heard, x.open, x.cmds.map(c => c.cmd)])).toEqual([[4, 4, false, [CMD.filter, CMD.speed]]]);
    expect(trkEraseBlocks(a.rows, []).rows).toBe(a.rows);
    // (it is gone when the note is moved from there or gets another length, and in the last row when there is room for it)
    expect(text(trkMoveBlocks(a.rows, [12], { by: -4 }).rows)).toEqual({ 8: 'C-4 01 ...', 12: '=== .. ...', 14: '--- .. A81', 15: '--- .. F06' });
    expect(text(trkSizeBlocks(a.rows, [12], 2).rows)).toEqual({ 12: 'C-4 01 ...', 14: '=== .. A81', 15: '--- .. F06' });
    expect(text(trkPutEffects(a.rows, [{ row: 15, cmd: 0, arg: 0 }]).rows)).toEqual({ 12: 'C-4 01 ...', 14: '--- .. A81', 15: '--- .. E04' });
    // (a cut there that comes sooner or later is one)
    for (const [cut, heard] of [['E08', 2 + 2 / 6], ['E14', 4]] as [string, number][]) expect(trkBlocks(rows(16, { 12: 'C-4 01 ...', 13: `--- .. ${cut}`, 14: '--- .. A81', 15: '--- .. F06' })).map(x => [+x.heard.toFixed(3), x.open])).toEqual([[+heard.toFixed(3), cut === 'E14']]);
    // (on the note's own row where that is the only one, in rows of 7 and 8 frames too)
    expect(text(trkDrawBlock(r, { ...b, row: 13, rows: 3 }, { frames: 7.5, last: 7 }).rows)[13]).toBe('C-4 01 E14');
  });
  it('lets one go on the last row, where that and the three before it have other commands', () => {
    // (a cut further off would be a number that a row cannot have, or come at another place when the tempo is another)
    const sweep = (from: number): TrkRow[] => rows(64, Object.fromEntries(Array.from({ length: 64 - from }, (_, i) => [from + i, `--- .. 9${(0x20 + i).toString(16).toUpperCase()}`])));
    const b = { row: 0, rows: 64, note: 49, ins: 1 }, a = trkDrawBlock(sweep(1), b);
    expect([rowText(a.rows[0]), rowText(a.rows[63]), a.lost]).toEqual(['C-4 01 ...', '=== .. 95E', 0]);
    expect(trkBlocks(a.rows).map(x => [x.rows, x.heard, x.open])).toEqual([[63, 63, false]]);
    expect(a.rows.map(x => rowText(tidyRow(x)))).toEqual(a.rows.map(rowText));
    expect([60, 61].map(n => { const x = trkDrawBlock(sweep(n + 1), b).rows; return [rowText(x[n]), rowText(x[63])]; })).toEqual([['--- .. E16', '--- .. 922'], ['--- .. E10', '--- .. 921']]);
    // (one that has no other row gives up its own command for its end, and has it again as it is moved back)
    const own = rows(16, { 12: 'C-4 01 443', 13: '=== .. ...' }), m = trkMoveBlocks(own, [12], { by: 3 });
    expect([text(m.rows), m.lost]).toEqual([{ 15: 'C-4 01 E04' }, 1]);
    // (but not a glide, which is what it goes on by: then it is the pattern's beginning that lets it go)
    expect(text(trkMoveBlocks(rows(16, { 10: 'C-4 01 ...', 12: 'D-4 .. 310', 13: '=== .. ...' }), [12], { by: 3 }).rows)).toEqual({ 0: '=== .. ...', 10: 'C-4 01 ...', 15: 'D-4 .. 310' });
    // (nor is a cut written before the last row when the rows are shorter in another place that plays them)
    expect([4, 6].map(last => text(trkDrawBlock(rows(16, { 15: '--- .. 920' }), { row: 8, rows: 8, note: 49, ins: 1 }, { frames: 6, last }).rows))).toEqual([{ 8: 'C-4 01 ...', 15: '=== .. 920' }, { 8: 'C-4 01 ...', 14: '--- .. E0A', 15: '--- .. 920' }]);
  });
  it('is heard to the end where the rows before it are not as long as the others', () => {
    // (another voice has the song slower, or faster, from the middle of the scene on: the engine says when it is let go)
    for (const speed of ['0C', '03']) {
      const r = rows(64, { 62: '--- .. 940', 63: '--- .. 941' }), s: TrkSong = { ...newSong(), loop: -1, patterns: [r, rows(64, { 32: `--- .. F${speed}` }), rows(64, {})].map(x => ({ name: '', rows: x })),
        scenes: [[0, 1], [2, null]].map(x => ({ name: '', rows: 64, cells: [...x, null, null].map(p => (p === null ? null : { pattern: p, transpose: 0 })) })) };
      const how = trkRollIn(s, 0, 0), t = trkSetRows(s, 0, trkDrawBlock(r, { row: 0, rows: 64, note: 49, ins: 1 }, how).rows), e = new TrkEngine(t), x = e as unknown as { gate: Uint8Array };
      let row = -1, off = -1;
      e.play();
      for (let f = 0, was = 0; f < 2000 && row < 80; f++) { if (e.count === 0) row++; e.tick(); if (was && !x.gate[0] && off < 0) off = row; was = x.gate[0]; }
      expect(how.each).toHaveLength(64);
      expect([speed, off, trkBlocks(t.patterns[0].rows, trkRollIn(t, 0, 0))[0].open]).toEqual([speed, 63, false]);
      // (cut in two there it ends where it did)
      const two = trkSetRows(s, 0, trkSplitBlock(t.patterns[0].rows, 0, 48, how).rows), [, last] = trkHeard(two, 0)[0];
      expect([last.at, last.to]).toEqual([48, trkHeard(t, 0)[0][0].to]);
    }
  });
  it('paints a run of blocks in place of what begins where they are', () => {
    const r = rows(16, { 0: 'A-3 02 ...', 3: 'B-3 .. 443', 6: '=== .. ...', 9: 'C-5 02 ...' }), b = { row: 4, rows: 2, note: 49, ins: 1 };
    const p = trkPaintBlocks(r, b, 2, 9);
    expect([p.at, text(p.rows)]).toEqual([[4, 6, 8], { 0: 'A-3 02 ...', 3: 'B-3 .. 443', 4: 'C-4 01 ...', 6: 'C-4 01 ...', 8: 'C-4 01 ...', 10: '=== .. ...' }]);
    // (back, before the one it began with; to the end; and one alone)
    expect(trkPaintBlocks(r, b, 2, 1).at).toEqual([0, 2, 4]);
    expect(trkPaintBlocks(r, b, 2, 99).at).toEqual([4, 6, 8, 10, 12, 14]);
    expect(text(trkPaintBlocks(r, { ...b, rows: 1 }, 1, 4).rows)).toEqual({ 0: 'A-3 02 ...', 3: 'B-3 .. 443', 4: 'C-4 01 ...', 5: '=== .. ...', 9: 'C-5 02 ...' });
    expect(trkPaintBlocks(r, { ...b, row: 16 }, 2, 0).rows).toBe(r);
  });
  it('writes a note let go only where one is heard to end', () => {
    // (one that a cut has ended needs none where the next one was; and one that was written stays with its note)
    expect(text(trkMoveBlocks(rows(16, { 0: 'C-4 01 E03', 4: 'D-4 01 ...', 8: '=== .. ...' }), [4], { by: 2 }).rows)).toEqual({ 0: 'C-4 01 E03', 6: 'D-4 01 ...', 10: '=== .. ...' });
    expect(text(trkMoveBlocks(rows(16, { 0: 'C-4 01 E03', 2: '=== .. ...' }), [0], { by: 1 }).rows)).toEqual({ 1: 'C-4 01 E03', 3: '=== .. ...' });
    // (a cut in the last row is not its end where another one has ended it before: it stays)
    expect(text(trkMoveBlocks(rows(16, { 0: 'C-4 01 E03', 15: '--- .. E04' }), [0], { up: 1 }).rows)).toEqual({ 0: 'C#4 01 E03', 15: '--- .. E04' });
  });
  it('names the instrument of a note that had it from the one that is gone', () => {
    const r = rows(16, { 0: 'C-4 02 ...', 4: 'D-4 .. ...', 8: 'E-4 .. ...', 12: 'F-4 05 ...', 14: 'G-4 .. ...' });
    expect(text(trkEraseBlocks(r, [0]).rows)).toMatchObject({ 4: 'D-4 02 ...', 8: 'E-4 .. ...' });
    expect(text(trkMoveBlocks(r, [12], { by: -10, up: 0 }).rows)).toMatchObject({ 2: 'F-4 05 ...', 4: 'D-4 02 ...', 8: 'E-4 .. ...', 14: 'G-4 05 ...' });
    // (nothing is named before the first: it has the last one as the pattern goes round, also when another comes last)
    expect(text(trkDrawBlock(rows(16, { 0: 'C-4 .. ...', 2: 'D-4 .. ...', 4: 'E-4 03 ...' }), { row: 8, rows: 8, note: 49, ins: 7 }).rows)).toMatchObject({ 0: 'C-4 03 ...', 2: 'D-4 .. ...' });
  });
});

describe('blocks moved and sized', () => {
  const r = rows(32, { 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: '--- .. 120', 8: '=== .. 60F', 16: 'E-4 02 ...', 20: '=== .. ...' });
  it('moves a block with its length and its commands', () => {
    expect(text(trkMoveBlocks(r, [4], { by: 6, up: 12 }).rows)).toEqual({ 0: 'C-4 01 ...', 4: '=== .. ...', 10: 'D-5 .. 443', 12: '--- .. 120', 14: '=== .. 60F', 16: 'E-4 02 ...', 20: '=== .. ...' });
    // (over another's beginning: it goes on to there, and what it had after that is lost)
    expect(text(trkMoveBlocks(r, [4], { by: 11, up: 0 }).rows)).toMatchObject({ 15: 'D-4 .. 443', 16: 'E-4 02 ...', 20: '=== .. ...' });
    expect(text(trkMoveBlocks(r, [16], { by: -8, up: 0 }).rows)).toMatchObject({ 4: 'D-4 .. 443', 8: 'E-4 02 ...', 12: '=== .. ...' });
  });
  it('moves several as one, as far as all of them have room', () => {
    const m = trkMoveBlocks(r, [0, 4], { by: -5, up: 60 });
    expect([m.at, text(m.rows)[0], text(m.rows)[4]]).toEqual([[0, 4], 'A-7 01 ...', 'B-7 .. 443']);
    expect(trkMoveBlocks(r, [4, 16], { by: 99, up: 0 }).at).toEqual([19, 31]);
    expect(trkMoveBlocks(r, [16], { by: 0, up: -99 }).rows[16].note).toBe(1);
  });
  it('gives a block another length, up to the next one, and takes away what cut it', () => {
    expect(text(trkSizeBlocks(r, [4], 6).rows)).toMatchObject({ 4: 'D-4 .. 443', 6: '--- .. 120', 10: '=== .. 60F' });
    expect(text(trkSizeBlocks(r, [4], 2).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: '=== .. 60F', 16: 'E-4 02 ...', 20: '=== .. ...' });
    expect(text(trkSizeBlocks(r, [4, 16], null).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: '--- .. 120', 16: 'E-4 02 ...', 31: '--- .. E04' });
    expect(text(trkSizeBlocks(rows(8, { 0: 'C-4 01 E03' }), [0], 3, { frames: 6 }).rows)).toEqual({ 0: 'C-4 01 ...', 3: '=== .. ...' });
  });
  it('makes blocks longer as they are held, and one that is drawn past the pattern\'s end sounds on', () => {
    expect(brief(longer(r, [4, 16], 2).rows)).toEqual(['0+4 49', '4+6 51', '16+6 53']);
    expect(brief(longer(r, [4, 16], -9, {}, { by: 1 }).rows)).toEqual(['0+4 49', '5+1 51', '17+1 53']);
    const end = longer(r, [16], 12), on = longer(r, [16], 13);
    expect([text(end.rows)[31], trkBlocks(end.rows)[2].open]).toEqual(['--- .. E04', false]);
    expect([text(on.rows)[31], trkBlocks(on.rows)[2].open]).toEqual([undefined, true]);
    // (and pulled back it ends there again)
    expect(text(longer(on.rows, [16], -1).rows)).toMatchObject({ 16: 'E-4 02 ...', 31: '=== .. ...' });
    expect(trkSizeBlocks(on.rows, [16], 16).rows).toBe(on.rows);
  });
  it('lets go at the end one whose length was changed before it came there, but for one that was drawn out past it', () => {
    const q = rows(16, { 0: 'C-4 01 ...', 4: '=== .. ...', 8: 'E-4 01 ...', 12: '=== .. ...' }), first = { 0: 'C-4 01 ...', 4: '=== .. ...' };
    const to = (long: number, open: boolean, by: number) => { const x = trkMoveBlocks(q, [8], { by, long: [{ rows: long, open }] }).rows, b = trkBlocks(x)[1]; expect(text(x)).toMatchObject(first); return [b.row, b.rows, b.open, text(x)[15]]; };
    expect([to(6, false, 5), to(3, false, 7), to(2, false, 6)]).toEqual([[13, 3, false, '--- .. E04'], [15, 1, false, 'E-4 01 E04'], [14, 2, false, '--- .. E04']]);
    // (drawn out past the end: it sounds on there, and moved back it is as long as it was seen there)
    expect([to(8, true, 0), to(8, true, 5), to(8, true, -2)]).toEqual([[8, 8, true, undefined], [13, 3, true, undefined], [6, 8, false, undefined]]);
    // (also one of which the end hides a single row)
    expect(to(3, true, 5)).toEqual([13, 3, true, undefined]);
    // (as long as it was is as it was: one that a cut ends too)
    const cut = rows(16, { 0: 'C-4 01 ...', 1: '--- .. E03' }); expect(trkMoveBlocks(cut, [0], { long: [{ rows: 2, open: false }] }, { frames: 6 }).rows).toBe(cut);
    expect(text(trkMoveBlocks(cut, [0], { long: [{ rows: 3, open: false }] }, { frames: 6 }).rows)).toEqual({ 0: 'C-4 01 ...', 3: '=== .. ...' });
    // (each its own way)
    expect(brief(trkMoveBlocks(q, [0, 8], { long: [null, { rows: 1, open: false }] }).rows)).toEqual(['0+4 49', '8+1 53']);
  });
  it('leaves the commands for more than the voice on their rows, and they win over a block\'s own', () => {
    const f = rows(16, { 0: 'C-4 01 F06', 2: '--- .. 940', 3: 'D-4 .. 310', 5: '=== .. ...' });
    expect(text(trkMoveBlocks(f, [0], { by: 1, up: 0 }).rows)).toEqual({ 0: '--- .. F06', 1: 'C-4 01 ...', 2: '--- .. 940', 3: 'D-4 .. 310', 5: '=== .. ...' });
    expect(text(trkMoveBlocks(f, [3], { by: -1, up: 0 }).rows)).toEqual({ 0: 'C-4 01 F06', 2: 'D-4 .. 940', 4: '=== .. ...' });
    // (a cut that finds no room is a note let go)
    expect(text(trkMoveBlocks(rows(8, { 0: 'C-4 01 E02', 4: '--- .. D08' }), [0], { by: 4 }, { frames: 6 }).rows)).toEqual({ 4: 'C-4 01 D08', 5: '=== .. ...' });
  });
  it('ends one at the pattern\'s end that is moved there, and lets go one that is moved from there', () => {
    expect(text(trkMoveBlocks(rows(16, { 10: 'C-4 01 ...', 14: '=== .. ...' }), [10], { by: 2 }).rows)).toEqual({ 12: 'C-4 01 ...', 15: '--- .. E04' });
    // (a cut in the last row that comes well before its end is one of the note's own, and goes with it)
    expect(text(trkMoveBlocks(rows(16, { 12: 'C-4 01 ...', 15: '--- .. E01' }), [12], { by: -4 }).rows)).toEqual({ 8: 'C-4 01 ...', 11: '--- .. E01' });
  });
  it('lets one that is drawn out past the end sound on into the pattern\'s beginning, where nothing else did', () => {
    const r = rows(16, { 4: 'C-4 01 ...', 8: '=== .. ...', 12: 'E-4 01 ...', 14: '=== .. ...' });
    expect(text(longer(r, [12], 3).rows)).toEqual({ 4: 'C-4 01 ...', 8: '=== .. ...', 12: 'E-4 01 ...' });
    // (another pattern's note rang in and was ended by the first one: it still ends there, whatever is drawn out)
    const q = rows(16, { 0: 'E-4 01 ...', 4: '=== .. ...', 8: 'G-4 01 ...', 12: '=== .. ...' });
    expect(text(longer(q, [0], 9, { frames: 6, rings: true }, { by: 4 }).rows)).toEqual({ 0: '=== .. ...', 4: 'E-4 01 ...', 8: 'G-4 01 ...', 12: '=== .. ...' });
  });
  it('keeps two together of which one glides on from the other, until the first is made shorter', () => {
    const g = rows(16, { 0: 'C-4 01 ...', 4: 'E-4 .. 308', 8: '=== .. ...' });
    expect(text(trkMoveBlocks(g, [4], { by: 2 }).rows)).toEqual({ 0: 'C-4 01 ...', 6: 'E-4 .. 308', 10: '=== .. ...' });
    for (const x of [longer(g, [0], -2), trkSizeBlocks(g, [0], 2)]) expect(text(x.rows)).toEqual({ 0: 'C-4 01 ...', 2: '=== .. ...', 4: 'E-4 .. 308', 8: '=== .. ...' });
    // (a glide is read two frames before its row: one that a cut ends in the last of them is still there for it)
    expect(['E05', 'E04'].map(c => trkBlocks(rows(8, { 0: 'C-4 01 ...', 3: `--- .. ${c}`, 4: 'D-4 .. 308' }), { frames: 6 })[1].tied)).toEqual([true, false]);
    // (and is not cut there when it goes on to where that one is moved)
    expect(text(trkMoveBlocks(rows(16, { 0: 'C-4 01 ...', 3: '--- .. E05', 4: 'D-4 .. 308', 8: '=== .. ...' }), [4], { by: 2 }).rows)).toEqual({ 0: 'C-4 01 ...', 6: 'D-4 .. 308', 10: '=== .. ...' });
    // (the pattern's first one goes on from its last as it goes round; one that is only now the first does not)
    expect(text(trkMoveBlocks(rows(16, { 2: 'C-4 01 308', 8: 'D-4 01 ...' }), [2], { by: 2 }).rows)).toEqual({ 4: 'C-4 01 308', 8: 'D-4 01 ...' });
    expect(text(trkEraseBlocks(rows(16, { 2: 'C-4 01 ...', 4: 'E-4 01 308', 8: 'D-4 01 ...' }), [2]).rows)).toEqual({ 2: '=== .. ...', 4: 'E-4 01 308', 8: 'D-4 01 ...' });
  });
  it('knows that a note that glides sounds with the instrument of the one it goes on from', () => {
    const g = rows(16, { 0: 'C-4 02 ...', 4: 'D-4 05 308', 8: 'E-4 .. 308' });
    expect(trkBlocks(g).map(b => b.ins)).toEqual([2, 2, 2]); expect(trkCopyBlocks(g, [8]).blocks[0].ins).toBe(2);
    expect(text(trkBlocksInstrument(g, [8], 7).rows)).toEqual({ 0: 'C-4 07 ...', 4: 'D-4 05 308', 8: 'E-4 .. 308' });
    // (nothing is written on it when the one before it has another; and none is named for one that goes on from before the pattern)
    expect(text(trkBlocksInstrument(rows(16, { 0: 'C-4 05 ...', 4: 'D-4 .. 308' }), [0], 7).rows)[4]).toBe('D-4 .. 308');
    const f = rows(8, { 2: 'D-4 .. 308', 4: 'E-4 03 ...' }), b = { row: 6, rows: 2, note: 49, ins: 7 };
    expect([undefined, true].map(rings => text(trkDrawBlock(f, b, { rings }).rows)[2])).toEqual(['D-4 03 308', 'D-4 .. 308']);
  });
  it('gives one that nothing glides into any more the instrument it was heard with', () => {
    // (the note before it was the pattern's first, and what rings on into the pattern is let go where that was)
    const r = rows(16, { 2: 'C-4 05 ...', 6: 'D-4 .. 308' }), how = { rings: true, before: 3 };
    expect(text(trkEraseBlocks(r, [2], how).rows)).toEqual({ 2: '=== .. ...', 6: 'D-4 05 308' });
    // (it was the first, with the instrument of what rang on into it: another one is drawn between them, or before it)
    const g = rows(16, { 6: 'D-4 .. 308', 12: 'E-4 04 ...' }), b = { row: 2, rows: 2, note: 60, ins: 7 };
    expect(trkBlocks(g, how).map(x => x.ins)).toEqual([3, 4]); expect(trkBlocks(g).map(x => x.ins)).toEqual([4, 4]);
    expect(text(trkDrawBlock(g, b, how).rows)).toEqual({ 2: 'B-4 07 ...', 4: '=== .. ...', 6: 'D-4 03 308', 12: 'E-4 04 ...' });
    // (as long as it goes on to it, it has the new one's)
    expect(text(trkDrawBlock(g, { ...b, rows: 4 }, how).rows)[6]).toBe('D-4 .. 308');
    // (another note comes last in the pattern: the first one's instrument is the voice's from before, and stays)
    expect(text(trkBlocksInstrument(rows(16, { 0: 'C-4 .. ...', 8: 'E-4 04 ...' }), [8], 9, { before: 3 }).rows)).toEqual({ 0: 'C-4 .. ...', 8: 'E-4 09 ...' });
    expect(text(trkBlocksInstrument(rows(16, { 0: 'C-4 .. ...', 8: 'E-4 04 ...' }), [8], 9, { before: 4 }).rows)).toEqual({ 0: 'C-4 04 ...', 8: 'E-4 09 ...' });
  });
  it('also when it was the note it glided on from that was given that instrument, and in both halves of one that is cut', () => {
    const g = rows(16, { 0: 'C-4 07 ...', 4: 'D-4 01 308', 8: 'E-4 .. ...', 12: '=== .. ...' }), ins = (x: TrkRolled) => trkBlocks(x.rows).map(b => `${b.row}:${b.ins}`);
    expect(ins(trkMoveBlocks(g, [4], {}))).toEqual(['0:7', '4:7', '8:1']);
    expect([trkEraseBlocks(g, [0]), trkSplitBlock(g, 4, 6), longer(g, [0], -2), trkMoveBlocks(g, [4], { by: -4 }), trkMoveBlocks(g, [0], { by: 9 })].map(ins)).toEqual([['4:7', '8:1'], ['0:7', '4:7', '6:7', '8:1'], ['0:7', '4:7', '8:1'], ['0:7', '8:1'], ['4:7', '8:1', '9:7']]);
    // (what is written stays for as long as it goes on from it)
    expect(text(trkMoveBlocks(g, [4], { up: 1 }).rows)[4]).toBe('D#4 01 308');
    // (one from before the pattern has the voice's, whatever it says itself; and copied it has what it is heard with)
    const from = { frames: 6, rings: true, before: 5 }, on = rows(8, { 2: 'D-4 01 308', 4: '=== .. ...' });
    expect([trkBlocks(on, from)[0].ins, trkBlocks(trkMoveBlocks(on, [2], { by: 3 }, { ...from, rings: false }).rows, from)[0].ins, trkCopyBlocks(on, [2], from).blocks[0].ins, trkCopyBlocks(g, [4]).blocks[0].ins]).toEqual([5, 5, 5, 7]);
  });
  it('takes the glide from one that lands on a command for more than the voice, and lets go the note before it', () => {
    const g = rows(16, { 0: 'C-4 02 ...', 4: 'D-4 01 308', 8: '--- .. D08', 12: '=== .. ...' }), x = trkMoveBlocks(g, [4], { by: 4 });
    expect([text(x.rows), x.lost]).toEqual([{ 0: 'C-4 02 ...', 4: '=== .. ...', 8: 'D-4 .. D08', 15: '--- .. E04' }, 1]);
    // (one that is played legato goes on without a command)
    expect(text(trkMoveBlocks(rows(16, { 0: 'C-4 02 ...', 4: 'D-4 02 ...', 8: '--- .. D08' }), [4], { by: 4 }, { frames: 6, legato: new Set([2]) }).rows)).toEqual({ 0: 'C-4 02 ...', 8: 'D-4 02 D08' });
  });
  it('takes a command for the filter along when it is for the note\'s own', () => {
    const f = (cmd: string, how?: TrkRollIn) => text(trkMoveBlocks(rows(8, { 2: `C-4 02 ${cmd}`, 4: '=== .. ...' }), [2], { by: 1 }, how).rows), own = new Set([2]), stays = (cmd: string) => ({ 2: `--- .. ${cmd}`, 3: 'C-4 02 ...', 5: '=== .. ...' }), goes = (cmd: string) => ({ 3: `C-4 02 ${cmd}`, 5: '=== .. ...' });
    expect([f('940'), f('940', { own }), f('940', { off: own }), f('940', { own: new Set([1]) })]).toEqual([stays('940'), goes('940'), stays('940'), stays('940')]);
    expect([f('A81'), f('A81', { own }), f('A81', { off: own })]).toEqual([stays('A81'), goes('A81'), goes('A81')]);
  });
  it('cuts a block in two and makes them one again', () => {
    const cut = trkSplitBlock(r, 4, 6);
    expect([cut.at, text(cut.rows)]).toEqual([[4, 6], { 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: 'D-4 .. 120', 8: '=== .. 60F', 16: 'E-4 02 ...', 20: '=== .. ...' }]);
    const one = trkJoinBlocks(cut.rows, cut.at);
    expect([one.at, text(one.rows)]).toEqual([[4], text(r)]);
    expect(trkSplitBlock(r, 4, 4).rows).toBe(r);
    expect(trkSplitBlock(r, 4, 8).rows).toBe(r);
    // (one that is not marked between them: they do not follow each other)
    expect(trkJoinBlocks(r, [0, 16]).rows).toBe(r);
    expect(text(trkJoinBlocks(r, [4, 16]).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: '--- .. 120', 20: '=== .. ...' });
    // (what says how a note begins is for the notes that are gone, and what cut one does not end it now)
    expect(text(trkJoinBlocks(rows(16, { 0: 'C-4 01 E03', 4: 'D-4 .. 308', 8: 'E-4 .. C02', 10: '--- .. 443', 12: '=== .. ...' }), [0, 4, 8]).rows)).toEqual({ 0: 'C-4 01 ...', 10: '--- .. 443', 12: '=== .. ...' });
  });
  it('gives the second part of one cut in two what lasted in it, and its end', () => {
    expect(text(trkSplitBlock(r, 4, 5).rows)).toMatchObject({ 4: 'D-4 .. 443', 5: 'D-4 .. 443', 6: '--- .. 120', 8: '=== .. 60F' });
    // (a glide without a note does nothing, and would make the second part one)
    expect(text(trkSplitBlock(rows(16, { 0: 'C-4 01 ...', 4: '--- .. 308', 8: '=== .. ...' }), 0, 4).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'C-4 01 ...', 8: '=== .. ...' });
    // (the one that says most of the sound)
    expect(text(trkSplitBlock(rows(16, { 0: 'C-4 01 711', 1: '--- .. 443' }), 0, 4).rows)).toEqual({ 0: 'C-4 01 711', 1: '--- .. 443', 4: 'C-4 01 711' });
    // a cut that was to end it further on: together they are as long as it was
    const s = (t: string, at: number, more: Record<number, string> = {}) => text(trkSplitBlock(rows(16, { 0: t, ...more }), 0, at, { frames: 6 }).rows);
    expect([s('C-4 01 E12', 1), s('C-4 01 E12', 2)]).toEqual([{ 0: 'C-4 01 ...', 1: 'C-4 01 ...', 3: '=== .. ...' }, { 0: 'C-4 01 ...', 2: 'C-4 01 ...', 3: '=== .. ...' }]);
    expect([s('C-4 01 E0F', 1), s('C-4 01 E0F', 2)]).toEqual([{ 0: 'C-4 01 ...', 1: 'C-4 01 ...', 2: '--- .. E03' }, { 0: 'C-4 01 ...', 2: 'C-4 01 E03' }]);
    // (where that would be there is a command already: a row earlier, and so much later)
    expect(s('C-4 01 E0F', 1, { 2: '--- .. 443' })).toEqual({ 0: 'C-4 01 ...', 1: 'C-4 01 E09', 2: '--- .. 443' });
  });
  it('ends the second part in the pattern\'s last row, where what lasted in the first has no room', () => {
    expect(trkSplitBlock(rows(16, { 8: 'C-4 01 443', 15: '--- .. E04' }), 8, 15)).toMatchObject({ at: [8, 15], lost: 0 });
    expect(text(trkSplitBlock(rows(16, { 8: 'C-4 01 443', 15: '--- .. E04' }), 8, 15).rows)).toEqual({ 8: 'C-4 01 443', 15: 'C-4 01 E04' });
    // (one that is to sound on takes it along)
    expect(text(trkSplitBlock(rows(16, { 8: 'C-4 01 443' }), 8, 15).rows)).toEqual({ 8: 'C-4 01 443', 15: 'C-4 01 443' });
  });
  it('says how many commands had no room', () => {
    const m = (t: string) => trkMoveBlocks(rows(8, { 0: t, 4: '--- .. D08' }), [0], { by: 4 }, { frames: 6 }).lost;
    // (a cut is a note let go then)
    expect([m('C-4 01 443'), m('C-4 01 E02'), m('C-4 01 ...')]).toEqual([1, 0, 0]);
  });
  it('gives blocks another instrument, and the others keep theirs', () => {
    expect(text(trkBlocksInstrument(r, [0], 9).rows)).toMatchObject({ 0: 'C-4 09 ...', 4: 'D-4 01 443' });
  });
  it('copies blocks and puts them in place of those where they go', () => {
    const clip = trkCopyBlocks(r, [4, 16]);
    expect([clip.rows, clip.blocks.map(b => [b.row, b.rows, b.ins])]).toEqual([16, [[0, 4, 1], [12, 4, 2]]]);
    const p = trkPasteBlocks(r, 14, clip);
    expect([p.at, text(p.rows)]).toEqual([[14, 26], { 0: 'C-4 01 ...', 4: 'D-4 .. 443', 6: '--- .. 120', 8: '=== .. 60F', 14: 'D-4 01 443', 16: '--- .. 120', 18: '=== .. 60F', 26: 'E-4 02 ...', 30: '=== .. ...' }]);
    // (what goes past the end is not there; an instrument's number is no sample's)
    expect(trkPasteBlocks(r, 24, clip).at).toEqual([24]);
    expect(trkPasteBlocks(r, 0, clip, { samples: true }).rows).toBe(r);
  });
  it('copies one that sounds on past the end so that it does where it goes to the end again, and is as long as it was elsewhere', () => {
    const on = rows(16, { 4: 'C-4 01 ...', 12: 'D-4 01 ...' }), clip = trkCopyBlocks(on, [4, 12]), none = newPattern(16).rows;
    expect(trkPasteBlocks(trkEraseBlocks(on, [4, 12]).rows, 4, clip).rows).toEqual(on); expect(text(trkPasteBlocks(none, 4, clip).rows)).toEqual({ 4: 'C-4 01 ...', 12: 'D-4 01 ...' });
    expect(text(trkPasteBlocks(none, 0, clip).rows)).toEqual({ 0: 'C-4 01 ...', 8: 'D-4 01 ...', 12: '=== .. ...' }); expect(text(trkPasteBlocks(none, 8, clip).rows)).toEqual({ 8: 'C-4 01 ...', 15: '--- .. E04' });
  });
});

describe('a copy put where the scene moves the pattern', () => {
  const r = rows(16, { 0: 'C-4 01 ...', 4: 'E-4 01 ...', 8: '=== .. ...' }), put = (from: number, to: number) => trkBlocks(trkPasteBlocks(newPattern(16).rows, 0, trkCopyBlocks(r, [0, 4], { transpose: from }), { transpose: to }).rows).map(b => b.note);
  it('sounds as it did, as near as there is room for', () => {
    expect([put(0, 0), put(12, 12), put(12, 0), put(0, 12), put(-3, 4)]).toEqual([[49, 53], [49, 53], [61, 65], [37, 41], [42, 46]]);
    // (all of it as much too low or too high)
    expect([put(0, 50), put(0, -45), put(48, 0)]).toEqual([[1, 5], [92, 96], [92, 96]]);
  });
  it('is the same clip where it is not moved, and samples are what they are', () => {
    const c = trkCopyBlocks(r, [0, 4], { transpose: 5 }), s = trkCopyBlocks(r, [0], { samples: true });
    expect(trkClipIn(c, { transpose: 5 })).toBe(c); expect(trkClipIn(trkClipIn(c, { transpose: 2 }), { transpose: 2 }).blocks.map(b => b.note)).toEqual([52, 56]); expect(trkClipIn(s, { samples: true, transpose: 3 })).toBe(s);
  });
});

describe('a copy of a note that a cut ends', () => {
  it('is as long as the note is heard, and what was written after that goes with it', () => {
    const r = rows(64, { 0: 'C-4 01 E03', 32: 'E-4 01 ...', 40: '=== .. ...' }), c = trkCopyBlocks(r, [0], { frames: 6 });
    expect(c.rows).toBe(1);
    expect(text(trkPasteBlocks(r, 16, c, { frames: 6 }).rows)).toEqual({ 0: 'C-4 01 E03', 16: 'C-4 01 E03', 32: 'E-4 01 ...', 40: '=== .. ...' });
    const t = rows(16, { 0: 'C-4 01 E03', 2: '--- .. 703', 4: '=== .. 60F' });
    expect(text(trkPasteBlocks(t, 8, trkCopyBlocks(t, [0], { frames: 6 }), { frames: 6 }).rows)).toMatchObject({ 8: 'C-4 01 E03', 10: '--- .. 703', 12: '--- .. 60F' });
  });
});

describe('in a scene that is shorter than its pattern', () => {
  const how = { frames: 6, played: 16 };
  it('leaves what ends at the pattern\'s end so, for the scenes that play all of it', () => {
    const r = rows(32, { 0: 'E-4 01 ...', 4: '=== .. ...', 8: 'C-4 01 ...', 31: '--- .. E04' });
    expect([how, { frames: 6 }].map(h => trkBlocks(r, h).map(b => b.open))).toEqual([[false, true], [false, false]]);
    expect(text(trkMoveBlocks(r, [0], { up: 1 }, how).rows)).toEqual({ 0: 'F-4 01 ...', 4: '=== .. ...', 8: 'C-4 01 ...', 31: '--- .. E04' });
    expect(trkMoveBlocks(r, [0], {}, how).rows).toBe(r);
    // (moved itself it is as long as it was, to the pattern's end at the most; drawn out further it stays; and shorter it is let go)
    expect([2, -2].map(by => text(trkMoveBlocks(r, [8], { by }, how).rows))).toEqual([{ 0: 'E-4 01 ...', 4: '=== .. ...', 10: 'C-4 01 ...', 31: '--- .. E04' }, { 0: 'E-4 01 ...', 4: '=== .. ...', 6: 'C-4 01 ...', 30: '=== .. ...' }]);
    expect(longer(r, [8], 3, how).rows).toBe(r); expect(text(longer(r, [8], -3, how).rows)[13]).toBe('=== .. ...');
  });
  it('ends a note there that is moved, pasted, drawn or put on the beat over that end', () => {
    const r = rows(32, { 0: 'C-4 01 ...', 4: '=== .. ...', 8: 'E-4 01 ...', 12: '=== .. ...' }), end = { 15: '--- .. E04', 16: '=== .. ...' };
    expect(text(trkMoveBlocks(r, [8], { by: 6 }, how).rows)).toEqual({ 0: 'C-4 01 ...', 4: '=== .. ...', 14: 'E-4 01 ...', ...end });
    expect(text(trkPasteBlocks(r, 14, trkCopyBlocks(r, [0], how), how).rows)).toMatchObject({ 14: 'C-4 01 ...', ...end });
    expect(text(trkDrawBlock(r, { row: 14, rows: 4, note: 49, ins: 1 }, how).rows)).toMatchObject({ 14: 'C-4 01 ...', ...end });
    expect(trkPaintBlocks(r, { row: 8, rows: 4, note: 49, ins: 1 }, 4, 99, how).at).toEqual([8, 12]);
    expect(text(trkQuantize(rows(32, { 5: 'C-4 01 ...', 15: '=== .. ...' }), null, 8, how).rows)).toEqual({ 8: 'C-4 01 ...', ...end });
    // (one that went to that end still does)
    expect(text(trkQuantize(rows(32, { 13: 'C-4 01 ...', ...end }), null, 4, how).rows)).toEqual({ 12: 'C-4 01 ...', ...end });
    // (and none is put on a line that the scene does not come to; what stands after its end has the pattern's)
    expect(trkQuantize(rows(32, { 15: 'C-4 01 ...', 16: '=== .. ...' }), null, 8, how)).toMatchObject({ at: [15], left: 1, past: 1 }); expect(trkQuantize(rows(32, { 0: 'C-4 01 ...', 1: 'E-4 01 ...' }), null, 8, how)).toMatchObject({ left: 1, past: 0 });
    expect(text(trkDrawBlock(r, { row: 20, rows: 40, note: 49, ins: 1 }, how).rows)).toMatchObject({ 20: 'C-4 01 ...', 31: '--- .. E04' });
  });
  it('leaves the notes after its end, which other scenes play, whatever is put before it', () => {
    const r = rows(32, Object.fromEntries([0, 8, 16, 24].map(k => [k, 'C-4 01 ...']))), c = trkCopyBlocks(r, [0, 8], how);
    expect(trkBlocks(trkPasteBlocks(r, 8, { ...c, blocks: c.blocks.map(b => ({ ...b, note: 53 })) }, how).rows, how).map(b => [b.row, b.note])).toEqual([[0, 49], [8, 53], [16, 49], [24, 49]]);
    expect(trkBlocks(trkPaintBlocks(r, { row: 0, rows: 4, note: 53, ins: 1 }, 32, 0, how).rows, how).map(b => [b.row, b.note])).toEqual([[0, 53], [16, 49], [24, 49]]);
    // (put after its end it goes as far as the pattern)
    expect(trkBlocks(trkPasteBlocks(r, 20, c, how).rows, how).map(b => b.row)).toEqual([0, 8, 16, 20, 28]);
  });
  it('knows a note that ends with the scene, wherever it is moved', () => {
    expect(text(trkMoveBlocks(rows(32, { 14: 'C-4 01 ...', 15: '--- .. E04', 16: '=== .. ...' }), [14], { by: -4 }, how).rows)).toEqual({ 10: 'C-4 01 ...', 12: '=== .. ...' });
  });
  it('fills the gaps up to its end, and leaves a note that goes on over it', () => {
    expect(text(trkSizeBlocks(rows(32, { 0: 'C-4 01 ...', 4: '=== .. ...', 8: 'E-4 01 ...', 24: '=== .. ...' }), [0, 8], null, how).rows)).toEqual({ 0: 'C-4 01 ...', 8: 'E-4 01 ...', 24: '=== .. ...' });
    expect(text(trkSizeBlocks(rows(32, { 8: 'E-4 01 ...', 12: '=== .. ...' }), [8], null, how).rows)).toEqual({ 8: 'E-4 01 ...', 15: '--- .. E04', 16: '=== .. ...' });
  });
});

describe('the samples\' channel', () => {
  const how = { samples: true }, drums = rows(16, { 0: 'C-4 01 ...', 4: 'C-4 02 ...', 8: 'C-4 01 ...', 12: '=== .. ...' });
  it('lets a sample play out where nothing ends it', () => {
    expect(trkBlocks(drums, how).map(b => [b.row, b.rows, b.open])).toEqual([[0, 4, false], [4, 4, false], [8, 4, false]]);
    expect(text(trkDrawBlock(newPattern(8).rows, { row: 2, rows: 1, note: 49, ins: 1 }, how).rows)).toEqual({ 2: 'C-4 01 ...' });
    expect(text(trkEraseBlocks(drums, [4], how).rows)).toEqual({ 0: 'C-4 01 ...', 8: 'C-4 01 ...', 12: '=== .. ...' });
    expect(text(trkMoveBlocks(drums, [8], { by: 2 }, how).rows)).toEqual({ 0: 'C-4 01 ...', 4: 'C-4 02 ...', 10: 'C-4 01 ...', 14: '=== .. ...' });
    expect(text(trkSizeBlocks(drums, [0], 2, how).rows)).toMatchObject({ 0: 'C-4 01 ...', 2: '=== .. ...', 4: 'C-4 02 ...' });
  });
  it('says how long a sample is heard, and gives it an end only where that is before it is over', () => {
    const lasts = { ...how, lasts: (n: number, note: number) => (n === 1 ? 2.5 : 6) * (note > 49 ? 0.5 : 1) };
    expect(trkBlocks(drums, lasts).map(b => [b.rows, b.heard])).toEqual([[4, 2.5], [4, 4], [4, 2.5]]);
    expect(trkBlocks(rows(8, { 0: 'C-5 02 ...' }), lasts)[0].heard).toBe(3);
    const one = rows(8, { 2: 'C-4 01 ...' });
    expect(longer(one, [2], 4, lasts).rows).toBe(one);
    expect(text(longer(one, [2], -1, lasts).rows)).toEqual({ 2: 'C-4 01 ...', 4: '=== .. ...' });
    // (one cut at the pattern's end is that, and no sample goes on into the next pattern's drawing)
    expect(trkBlocks(rows(8, { 4: 'C-4 02 ...', 7: '--- .. E02' }), lasts).map(b => [b.heard, b.open])).toEqual([[3 + 1 / 3, false]]);
  });
  it('gives a sample that is drawn shorter than it lasts an end, and none to one that is over before', () => {
    const lasts = { ...how, lasts: () => 5 }, d = (n: number) => text(trkDrawBlock(newPattern(8).rows, { row: 0, rows: n, note: 49, ins: 1 }, lasts).rows);
    expect([d(2), d(5), d(Infinity)]).toEqual([{ 0: 'C-4 01 ...', 2: '=== .. ...' }, { 0: 'C-4 01 ...' }, { 0: 'C-4 01 ...' }]);
  });
  it('gives a hit with no number the last one that a hit has', () => {
    // (a number without a note is none there)
    const r = rows(16, { 0: 'C-4 .. ...', 8: 'C-4 02 ...', 12: '--- 01 ...' });
    expect(trkBlocks(r, how).map(b => b.ins)).toEqual([2, 2]); expect(text(trkEraseBlocks(r, [8], how).rows)).toEqual({ 0: 'C-4 02 ...', 12: '--- 01 ...' });
  });
  it('takes the cut that ends a sample along, and at the pattern\'s end lets go one that it would come after', () => {
    const all = { ...how, frames: 6, lasts: () => 8 }, a = rows(16, { 0: 'C-4 02 ...', 2: '--- .. E00' }), b = rows(16, { 8: 'C-4 02 ...', 12: '--- .. E03' });
    expect(text(trkPasteBlocks(a, 8, trkCopyBlocks(a, [0], all), all).rows)).toEqual({ ...text(a), 8: 'C-4 02 ...', 10: '--- .. E00' });
    expect(text(trkMoveBlocks(b, [8], { by: 3 }, all).rows)).toEqual({ 11: 'C-4 02 ...', 15: '--- .. E03' });
    for (const x of [trkMoveBlocks(b, [8], { by: 5 }, all), trkPasteBlocks(b.map(emptyRow), 13, trkCopyBlocks(b, [8], all), all)]) expect(text(x.rows)).toEqual({ 13: 'C-4 02 ...', 15: '--- .. E04' });
    // (one that a cut ends just as the pattern does is let go there too; and one that nothing ends plays out)
    expect(text(trkMoveBlocks(rows(16, { 8: 'C-4 02 ...', 12: '--- .. E00' }), [8], { by: 4 }, all).rows)).toEqual({ 12: 'C-4 02 ...', 15: '--- .. E04' });
    expect(text(trkMoveBlocks(rows(16, { 8: 'C-4 02 ...' }), [8], { by: 5 }, all).rows)).toEqual({ 13: 'C-4 02 ...' });
  });
  it('is as long as is asked in another sample too, and at another pitch', () => {
    const two = { ...how, lasts: (n: number, note: number) => (n === 1 ? 1 : 6) * (note < 49 ? 2 : 1) }, r = rows(16, { 0: 'C-4 01 ...' }), to = (m: object) => text(trkMoveBlocks(r, [0], { lanes: [1, 2], ...m }, two).rows);
    expect([to({ up: 1 }), to({ up: 1, long: [{ rows: 7, open: false }] }), to({ up: 1, long: [{ rows: 5, open: false }] })]).toEqual([{ 0: 'C-4 02 ...' }, { 0: 'C-4 02 ...' }, { 0: 'C-4 02 ...', 5: '=== .. ...' }]);
    expect([to({ pitch: -12, long: [{ rows: 2, open: false }] }), to({ up: 1, pitch: -12, long: [{ rows: 7, open: false }] }), to({ up: 5, pitch: -90 })]).toEqual([{ 0: 'C-3 01 ...' }, { 0: 'C-3 02 ...', 7: '=== .. ...' }, { 0: 'C-0 02 ...' }]);
  });
  it('is measured where it was before it goes to one that goes round, also past other hits', () => {
    const r = rows(16, { 0: 'C-4 01 ...', 8: 'C-4 01 ...' }), loops = { ...how, lasts: (n: number) => (n === 1 ? 3.13 : Infinity) };
    for (const by of [2, 8, 9, 10]) expect(text(trkMoveBlocks(r, [0], { by, up: 1, lanes: [1, 2] }, loops).rows), `by ${by}`).toMatchObject({ [by]: 'C-4 02 ...', ...(by === 2 ? { 6: '=== .. ...' } : { [by + 4]: '=== .. ...' }) });
  });
  it('paints where nothing begins, and leaves the samples that are there', () => {
    const p = trkPaintBlocks(drums, { row: 0, rows: Infinity, note: 49, ins: 3 }, 2, 15, how);
    expect([p.at, text(p.rows)]).toEqual([[2, 6, 10, 12, 14], { 0: 'C-4 01 ...', 2: 'C-4 03 ...', 4: 'C-4 02 ...', 6: 'C-4 03 ...', 8: 'C-4 01 ...', 10: 'C-4 03 ...', 12: 'C-4 03 ...', 14: 'C-4 03 ...' }]);
    expect(trkPaintBlocks(drums, { row: 4, rows: Infinity, note: 49, ins: 3 }, 4, 4, how).rows).toBe(drums);
  });
  it('lets go one that goes round where the sample was over that it takes the place of, however that is done', () => {
    // (sample 2 goes round)
    const round = { ...how, frames: 6, lasts: (n: number) => (n === 1 ? 3.13 : Infinity) }, r = rows(16, { 0: 'C-4 01 ...', 8: 'C-4 01 ...' }), lanes = [1, 2], ends = { 0: 'C-4 01 ...', 8: 'C-4 02 ...', 12: '=== .. ...' };
    expect(text(trkBlocksInstrument(r, [8], 2, round).rows)).toEqual(ends); expect(text(trkMoveBlocks(r, [8], { up: 1, lanes }, round).rows)).toEqual(ends);
    expect(text(trkMoveBlocks(r, [8], { by: 6, up: 1, lanes }, round).rows)).toEqual({ 0: 'C-4 01 ...', 14: 'C-4 02 ...', 15: '--- .. E04' });
    const c = trkCopyBlocks(r, [8], round);
    expect(text(trkPasteBlocks(r, 8, { ...c, blocks: c.blocks.map(b => ({ ...b, ins: 2 })) }, round).rows)).toEqual(ends);
    // (joined with one that nothing lets go: to where that one could sound, the next one or the pattern's end)
    expect(text(trkJoinBlocks(rows(16, { 0: 'C-4 02 ...', 4: 'C-4 01 ...', 8: 'C-4 01 ...' }), [0, 4], round).rows)).toEqual({ 0: 'C-4 02 ...', 8: 'C-4 01 ...' });
    expect(text(trkJoinBlocks(rows(16, { 0: 'C-4 02 ...', 4: 'C-4 01 ...' }), [0, 4], round).rows)).toEqual({ 0: 'C-4 02 ...', 15: '--- .. E04' });
    // (and one that is over by itself in its place needs no end)
    expect(text(trkBlocksInstrument(rows(16, { 0: 'C-4 02 ...', 8: '=== .. ...' }), [0], 1, round).rows)).toMatchObject({ 0: 'C-4 01 ...' });
  });
  it('goes to another sample where a voice goes to another pitch', () => {
    expect(text(trkMoveBlocks(drums, [0], { by: 1, up: 1, lanes: [1, 2] }, how).rows)).toMatchObject({ 1: 'C-4 02 ...', 4: 'C-4 02 ...' });
    expect(trkMoveBlocks(drums, [4], { by: 0, up: 5, lanes: [1, 2] }, how).rows).toBe(drums);
  });
});

describe('quantize', () => {
  const q = (n: number, at: Record<number, string>, grid: number, marked: number[] | null = null, how?: TrkRollIn) => { const r = trkQuantize(rows(n, at), marked, grid, how); return { blocks: brief(r.rows, how), moved: r.moved, left: r.left, at: r.at }; };
  it('puts each block on the nearest line, with its length', () => {
    expect(q(32, { 1: 'C-4 01 ...', 3: '=== .. ...', 7: 'D-4 01 ...', 9: '=== .. ...', 16: 'E-4 01 ...', 18: '=== .. ...' }, 4)).toEqual({ blocks: ['0+2 49', '8+2 51', '16+2 53'], moved: 2, left: 0, at: [0, 8, 16] });
  });
  it('puts one that is just between two lines on the earlier: a note played by hand comes late', () => {
    for (const [from, to] of [[1, 0], [3, 2], [5, 4], [15, 14]]) expect(q(16, { [from]: 'E-4 01 ...' }, 2)).toMatchObject({ at: [to], left: 0 });
    expect(q(16, { 1: 'C-4 01 ...', 3: 'D-4 01 ...', 5: 'E-4 01 ...', 7: '=== .. ...' }, 2).blocks).toEqual(['0+2 49', '2+2 51', '4+2 53']);
    // (off the beat, one of them on its row and the others a row late)
    expect(q(16, { 2: 'C-4 01 ...', 7: 'D-4 01 ...', 11: 'E-4 01 ...', 13: '=== .. ...' }, 2).at).toEqual([2, 6, 10]);
    // (unless that line is taken)
    expect(q(16, { 2: 'C-4 01 ...', 3: 'D-4 01 ...', 4: '=== .. ...' }, 2)).toMatchObject({ blocks: ['2+2 49', '4+1 51'], moved: 1 });
  });
  it('lets those that went on to the next one still do, and the last to the end', () => {
    expect(q(16, { 0: 'C-4 01 ...', 5: 'D-4 01 ...', 9: 'E-4 01 ...' }, 4).blocks).toEqual(['0+4 49', '4+4 51', '8+8 53']);
    // (one that ends with the pattern does so still, and one that comes to its end is cut there)
    const ends = { 12: 'C-4 01 ...', 15: '--- .. E04' };
    for (const from of [{ 13: 'C-4 01 ...', 15: '--- .. E04' }, { 11: 'C-4 01 ...', 15: '=== .. ...' }] as Record<number, string>[]) expect(text(trkQuantize(rows(16, from), null, 4).rows)).toEqual(ends);
  });
  it('loses none: where two want a line the nearer gets it', () => {
    expect(q(16, { 3: 'C-4 01 ...', 4: 'D-4 01 ...', 5: 'E-4 01 ...', 6: '=== .. ...' }, 4)).toEqual({ blocks: ['3+1 49', '4+1 51', '5+1 53'], moved: 0, left: 2, at: [3, 4, 5] });
    expect(q(16, { 1: 'C-4 01 ...', 2: 'D-4 01 ...', 3: '=== .. ...' }, 4)).toMatchObject({ blocks: ['0+4 49', '4+1 51'], left: 0 });
    // (the last line is where the pattern goes round)
    expect(q(8, { 7: 'C-4 01 ...' }, 4)).toMatchObject({ blocks: ['7+1 49'], left: 1 });
  });
  it('moves only what is marked, and puts late notes on their row', () => {
    expect(q(16, { 1: 'C-4 01 ...', 2: '=== .. ...', 5: 'D-4 01 ...', 6: '=== .. ...' }, 4, [5])).toMatchObject({ blocks: ['1+1 49', '4+1 51'], moved: 1, at: [4] });
    const r = trkQuantize(rows(16, { 0: 'C-4 01 C02', 4: 'D-4 01 C05', 8: 'E-4 01 ...' }), null, 1, { frames: 6 });
    expect([text(r.rows), r.moved, r.left]).toEqual([{ 0: 'C-4 01 ...', 5: 'D-4 01 ...', 8: 'E-4 01 ...' }, 2, 0]);
  });
  it('has nothing to do where all is on the grid', () => {
    const r = rows(16, { 0: 'C-4 01 ...', 4: 'D-4 01 443', 6: '=== .. ...' }), z = trkQuantize(r, null, 4);
    expect([z.rows === r, z.moved, z.left]).toEqual([true, 0, 0]);
  });
  it('knows the grids of a beat', () => {
    expect(trkGrids(4, 16).map(g => `${g.rows} ${g.name}`)).toEqual(['1 1/4 beat', '2 1/2 beat', '4 Beat', '16 Bar']);
    expect(trkGrids(3, 12).map(g => g.name)).toEqual(['1/3 beat', 'Beat', 'Bar']);
    expect(trkGrids(1, 1).map(g => g.name)).toEqual(['Beat']);
    expect(trkGrids(12, 48).map(g => g.rows)).toEqual([1, 4, 6, 12, 48]);
  });
});

describe('where a copy goes', () => {
  it('is in the same place of the beat or the bar as what was copied', () => {
    expect([1, 4, 5, 8, 9, 10, 16, 17, 33, 128].map(n => trkSpan(n, 4, 16))).toEqual([4, 4, 8, 8, 16, 16, 16, 32, 64, 128]);
    expect([3, 5, 7, 13, 97].map(n => trkSpan(n, 3, 12))).toEqual([3, 6, 12, 24, 108]);
    expect(trkSpan(5, 4, 6)).toBe(6);
  });
});

describe('what sounds on into a pattern', () => {
  const song = (cells: (number | null)[], patterns: TrkRow[][], loop = -1): TrkSong => ({ ...newSong(), loop, instruments: [newInstrument('a'), newInstrument('b')], patterns: patterns.map(r => ({ name: '', rows: r })), scenes: cells.map((p, i) => ({ name: `${i}`, rows: 16, cells: [p === null ? null : { pattern: p, transpose: i === 0 ? 12 : 0 }, null, null, null] })) });
  const open = rows(16, { 0: 'C-4 02 ...' }), shut = rows(16, { 0: 'C-4 02 ...', 8: '=== .. ...' }), none = newPattern(16).rows;
  it('is the last note of the scenes before, when nothing ended it', () => {
    expect(trkRingsInto(song([0, 1], [open, none]), 1, 0)).toEqual({ note: 61, ins: 2, from: 0 });
    expect(trkRingsInto(song([0, 1, 1], [open, none]), 2, 0)).toEqual({ note: 61, ins: 2, from: 0 });
    expect(trkRingsInto(song([0, 1], [shut, none]), 1, 0)).toBeNull();
    expect(trkRingsInto(song([0, null, 1], [open, none]), 2, 0)).toBeNull();
    expect(trkRingsInto(song([0], [open]), 0, 0)).toBeNull();
    // (the song goes round to its first scene, or to its second, which the first one is before too)
    expect(trkRingsInto(song([null, 0], [open], 0), 0, 0)).toEqual({ note: 49, ins: 2, from: 1 }); expect(trkRingsInto(song([null, 0], [shut], 0), 0, 0)).toBeNull(); expect(trkRingsInto(song([null, 0], [open]), 0, 0)).toBeNull();
    expect(trkRingsInto(song([1, null, 0], [open, shut], 1), 1, 0)).toEqual({ note: 49, ins: 2, from: 2 }); expect(trkRingsInto(song([0, null, 0], [open], 1), 1, 0)).toMatchObject({ from: 0 });
    // (and through an empty pattern there, into the scene after it)
    expect(trkRingsInto(song([1, 2, 2, 0], [open, shut, none], 1), 2, 0)).toEqual({ note: 49, ins: 2, from: 3 }); expect(trkRingsInto(song([1, 1, 2, 0], [open, shut, none], 1), 2, 0)).toBeNull();
    // (a scene before that one is played once)
    expect([1, 0].map(loop => trkRingsInto(song([2, 0], [open, shut, none], loop), 0, 0)?.from)).toEqual([undefined, 1]);
  });
  it('knows whether anything does so where a pattern is played', () => {
    expect(trkRingsIn(song([0, 1], [open, none]), 1)).toBe(true);
    expect(trkRingsIn(song([0, 1], [shut, none]), 1)).toBe(false);
    // (the song goes round to it; the pattern itself is not another)
    expect(trkRingsIn(song([1, 0], [open, none], 0), 1)).toBe(true);
    expect(trkRingsIn(song([1, 0], [open, none]), 1)).toBe(false);
    expect(trkRingsIn(song([0, 0], [open]), 0)).toBe(false);
    // (as the song goes round, through an empty pattern; not through one that lets it go)
    const last = rows(16, { 4: 'E-4 01 ...', 6: '=== .. ...' });
    expect(trkRingsIn(song([2, 2, 1, 0], [open, last, none], 1), 1)).toBe(true);
    expect(trkRingsIn(song([2, 3, 1, 0], [open, last, none, shut], 1), 1)).toBe(false);
  });
});

// ---- any pattern, played before and after (those that glide: tracker-heard.test.ts) ---------------------------------------------------------------------------
const LEN = 24, FRAMES = 6, INS = 5, HOW: TrkRollIn = { frames: FRAMES };
const aRow = fc.record({
  note: fc.oneof({ weight: 5, arbitrary: fc.constant(0) }, { weight: 3, arbitrary: fc.integer({ min: 20, max: 60 }) }, { weight: 1, arbitrary: fc.constant(NOTE_OFF) }),
  ins: fc.oneof({ weight: 3, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: INS }) }),
  cmd: fc.oneof({ weight: 5, arbitrary: fc.constant(0) }, { weight: 2, arbitrary: fc.constantFrom(...TRK_COMMANDS.map(c => c.cmd).filter(c => c !== CMD.speed && c !== CMD.glide)) }), arg: fc.integer({ min: 0, max: 40 }),
}).map(tidyRow);
const aPattern = fc.array(aRow, { minLength: LEN, maxLength: LEN });
const some = fc.array(fc.nat(99), { minLength: 1, maxLength: 4 });

/** what the first voice sounds with at the end of each row, the pattern played `rounds` times: the note and instrument, or null let go */
function played(pattern: readonly TrkRow[], rounds = 3): (string | null)[] {
  const s = newSong();
  s.instruments = Array.from({ length: INS }, (_, i) => newInstrument(`${i}`)); s.speed = [FRAMES, FRAMES];
  s.patterns = [{ name: '', rows: pattern.slice() }]; s.scenes = [{ name: '', rows: pattern.length * rounds, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }];
  const e = new TrkEngine(s), out: (string | null)[] = [], x = e as unknown as { gate: Uint8Array; base: Uint8Array; count: number };
  e.play();
  // (as the engine reads the row that comes two frames before it, a row is looked at in the frame before that)
  let row = -1;
  while (out.length < pattern.length * rounds) { e.tick(); if (x.count === FRAMES - 1) row++; if (row >= 0 && x.count === 2) out.push(x.gate[0] ? `${x.base[0]} ${e.voice(0).ins}` : null); }
  return out;
}

describe('any pattern', () => {
  it('is the same rows when nothing is done to its blocks', () => {
    fc.assert(fc.property(aPattern, fc.boolean(), (r, samples) => {
      const all = trkBlocks(r).map(b => b.row), how = { ...HOW, samples };
      for (const x of [trkMoveBlocks(r, all, {}, how), trkEraseBlocks(r, [], how), trkBlocksInstrument(r, [], 1, how), trkQuantize(r, all.filter((_, i) => i < 0), 4, how)]) expect(x.rows).toBe(r);
      expect(trkMoveBlocks(r.map(x => ({ ...x })), all, {}, how).rows.map(rowText)).toEqual(r.map(rowText));
    }), { numRuns: 400 });
  });

  /** an edit of the blocks that are picked, and the rows it may change what is heard on */
  const edits: { name: string; run: (r: TrkRow[], at: number[], n: number) => TrkRolled; quiet?: boolean }[] = [
    { name: 'move', run: (r, at, n) => trkMoveBlocks(r, at, { by: (n % 13) - 6, up: (n % 7) - 3 }, HOW) },
    { name: 'move and size', run: (r, at, n) => longer(r, at, (n % 11) - 5, HOW, { by: (n % 5) - 2 }) },
    { name: 'paint', run: (r, _, n) => trkPaintBlocks(r, { row: n % LEN, rows: (n % 4) + 1, note: 40 + (n % 9), ins: (n % INS) + 1 }, (n % 4) + 1, (n >> 3) % LEN, HOW) },
    { name: 'erase', run: (r, at) => trkEraseBlocks(r, at, HOW) },
    { name: 'size', run: (r, at, n) => trkSizeBlocks(r, at, n % 10 || null, HOW) },
    { name: 'draw', run: (r, _, n) => trkDrawBlock(r, { row: n % LEN, rows: (n % 5) + 1, note: 40 + (n % 9), ins: (n % INS) + 1 }, HOW) },
    { name: 'split', run: (r, at, n) => trkSplitBlock(r, at[0], at[0] + (n % 4) + 1, HOW) },
    { name: 'join', run: (r, at) => trkJoinBlocks(r, at, HOW) },
    { name: 'instrument', run: (r, at, n) => trkBlocksInstrument(r, at, (n % INS) + 1, HOW) },
    { name: 'paste', run: (r, at, n) => trkPasteBlocks(r, n % LEN, trkCopyBlocks(r, at, HOW), HOW) },
    { name: 'quantize', run: (r, at, n) => trkQuantize(r, n % 3 ? at : null, 1 << (n % 4), HOW) },
  ];
  for (const { name, run } of edits) it(`${name}: what is not in the hand sounds as it did, and the rows are ones a song can have`, () => {
    fc.assert(fc.property(aPattern, some, fc.nat(9999), (r, pick, n) => {
      const before = trkBlocks(r, HOW);
      if (!before.length) return;
      const at = [...new Set(pick.map(k => before[k % before.length].row))].sort((a, b) => a - b), x = run(r, at, n), after = trkBlocks(x.rows, HOW);
      expect(x.rows).toHaveLength(LEN);
      for (const y of x.rows) expect(tidyRow(y)).toEqual(y);
      // the blocks the edit says it has are there, and all that the commands of more than the voice were still are
      for (const a of x.at) expect(after.some(b => b.row === a)).toBe(true);
      r.forEach((y, i) => { if (trkShared(y.cmd)) expect([x.rows[i].cmd, x.rows[i].arg]).toEqual([y.cmd, y.arg]); });
      // the others: where they were, as they were, or ended by one in the hand (`gone`: its place is taken)
      const quantized = name === 'quantize' && n % 3 === 0, mine = new Set(name === 'draw' || name === 'paint' ? [] : quantized ? before.map(b => b.row) : at), now = new Set(x.at);
      const span = name === 'paste' ? [n % LEN, n % LEN + trkCopyBlocks(r, at).rows] : name === 'paint' ? [x.at[0], x.at[x.at.length - 1] + (n % 4) + 1] : [0, 0];
      for (const b of before) {
        if (mine.has(b.row) && name !== 'paste') continue;
        if (now.has(b.row) || (b.row >= span[0] && b.row < span[1])) continue;
        const c = after.find(y => y.row === b.row);
        expect(c && [c.note, c.ins, c.late]).toEqual([b.note, b.ins, b.late]);
        const ends = x.at.find(a => a > b.row && a < b.row + b.rows);
        expect(c!.heard).toBe(Math.min(b.heard, ends === undefined ? Infinity : ends - b.row));
      }
      // heard: every row that no block in the hand has or had is as it was
      const touched = new Set<number>();
      const own = (b: { row: number; rows: number }) => { for (let i = b.row; i < b.row + b.rows; i++) touched.add(i); };
      before.filter(b => mine.has(b.row) || now.has(b.row) || (b.row >= span[0] && b.row < span[1])).forEach(own);
      after.filter(b => now.has(b.row)).forEach(own);
      for (const b of before) { const ends = x.at.find(a => a > b.row && a < b.row + b.rows); if (ends !== undefined) own({ row: ends, rows: b.row + b.rows - ends }); }
      // (a note tied to one in the hand is another sound when that one is not before it any more)
      const tied = (b: { row: number; rows: number; cmds: readonly { cmd: number; at: number }[] }) => b.cmds.some(c => c.cmd === CMD.glide && c.at === 0);
      before.filter(tied).forEach(own);
      // (the last one sounds on to the pattern's first note as it goes round, and ends there or where one in the hand begins)
      const last = before[before.length - 1], first = r.findIndex(y => y.note), into = Math.min(first, ...x.at);
      if (last.open) own(touched.has(last.row) || touched.has(LEN - 1) ? { row: 0, rows: first } : { row: into, rows: first - into });
      // (one that was drawn out past the end sounds on in the next round, to the first note there)
      const now_ = after[after.length - 1];
      if (now_?.open && now.has(now_.row)) own({ row: 0, rows: Math.max(first, after[0].row) });
      const p = played(r), q = played(x.rows), named = r.findIndex(y => y.ins);
      // (a note before any instrument is named has what the voice had, the first time round, and sounds on into the second)
      for (let i = named >= 0 && named <= first ? 0 : 2 * LEN; i < p.length; i++) if (!touched.has(i % LEN)) expect(`${i}: ${q[i]}`).toBe(`${i}: ${p[i]}`);
    }), { numRuns: 250 });
  });
  it('a block that ends with the pattern is let go in the same frame as one that a note follows', () => {
    const gates = (last: readonly TrkRow[], after: readonly TrkRow[], speed: [number, number]): string => {
      const s = newSong();
      s.instruments = [newInstrument('')]; s.speed = speed; s.patterns = [{ name: '', rows: last.slice() }, { name: '', rows: after.slice() }];
      s.scenes = [0, 1].map(p => ({ name: '', rows: 8, cells: [{ pattern: p, transpose: 0 }, null, null, null] }));
      const e = new TrkEngine(s), x = e as unknown as { gate: Uint8Array }, out: number[] = [];
      e.play();
      for (let i = 0; i < 6 * (speed[0] + speed[1]); i++) { e.tick(); out.push(x.gate[0]); }
      return out.join('');
    };
    for (const speed of [[6, 6], [3, 3], [8, 4], [5, 7]] as [number, number][]) {
      const none = newPattern(8).rows, drawn = trkDrawBlock(none, { row: 4, rows: 4, note: 49, ins: 1 }, { frames: (speed[0] + speed[1]) / 2, last: speed[1] }).rows, open = rows(8, { 4: 'C-4 01 ...' });
      const ends = gates(drawn, none, speed), long = 4 * (speed[0] + speed[1]) + 2;
      expect(ends.slice(0, long)).toBe(gates(open, rows(8, { 0: 'C-4 01 ...' }), speed).slice(0, long));
      expect([/1/.test(ends.slice(long)), /0/.test(gates(open, none, speed).slice(long))]).toEqual([false, false]);
      // (a note tied to it in the pattern after begins by itself then, and is heard)
      expect(gates(drawn, rows(8, { 0: 'C-4 01 304' }), speed).slice(long)).toMatch(/^1+$/);
    }
  });
  it('quantize loses no note and keeps their order', () => {
    fc.assert(fc.property(aPattern, fc.constantFrom(1, 2, 4, 16), (r, grid) => {
      const before = trkBlocks(r, HOW), x = trkQuantize(r, null, grid, HOW), after = trkBlocks(x.rows, HOW);
      expect(after.map(b => [b.note, b.ins])).toEqual(before.map(b => [b.note, b.ins]));
      expect(after.filter(b => b.row % grid).length).toBe(x.left);
      for (let i = 0; i < after.length; i++) expect(Math.abs(after[i].row - before[i].row)).toBeLessThanOrEqual(grid / 2 + 1);
      // (once more changes nothing but where another has made room)
      const y = trkQuantize(x.rows, null, grid, HOW);
      expect(y.left).toBeLessThanOrEqual(x.left);
      if (!x.left) expect(y.rows).toBe(x.rows);
    }), { numRuns: 400 });
  });
  it('is within the notes there are, however far it is moved', () => {
    fc.assert(fc.property(aPattern, fc.integer({ min: -200, max: 200 }), fc.integer({ min: -200, max: 200 }), (r, by, up) => {
      const all = trkBlocks(r).map(b => b.row), x = trkMoveBlocks(r, all, { by, up });
      expect(x.at.map((a, i) => a - all[i]).every((d, _, l) => d === l[0])).toBe(true);
      expect(trkBlocks(x.rows).every(b => b.note >= 1 && b.note <= NOTE_MAX)).toBe(true);
      expect(trkBlocks(x.rows)).toHaveLength(all.length);
    }), { numRuns: 200 });
  });
});
