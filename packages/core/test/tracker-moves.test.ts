/* What the wheels and the knobs did, kept in a SidTracker pattern (spec 10.10): the line at a place, parts of it, the
 * song's file, and the edits of rows that take it along. */
import { describe, expect, it } from 'vitest';
import {
  BEND_MAX, CUTOFF_MAX, emptyRow, newPattern, newSong, PULSE_MAX, readSong, ROW_PARTS, songText, tidySong, TRK_MOVE_ENDS, TRK_MOVE_KINDS, trkClearMoves, trkClearRange, trkClearSelection,
  trkCleanUp, trkClonePattern, trkCloseMoves, trkCopy, trkDeleteRow, trkDoublePattern, trkDropMoves, trkFitPoints, trkInsertRow, trkMoveAt, trkMoveResonance, trkMovesPart, trkMovesText, trkMoveValue, trkOpenMoves,
  trkPaste, trkPatch, trkPatched, trkPutMoves, trkReadMoves, trkResizePattern, trkSameMoves, trkSetMoves, trkSetRow, trkTidyMoves, trkWriteMove, type TrkMove, type TrkMovePoint, type TrkMoves, type TrkSong,
} from '../src/tracker';

const R = ROW_PARTS;
/** a movement from its text, with rows as places */
const moves = (m: Record<string, string[]>, rows = 128): TrkMoves => trkTidyMoves(trkReadMoves(m), rows)!;
const text = (m: TrkMoves | undefined) => (m ? trkMovesText(m) : undefined);
/** a value at a row, null: nothing is moved there */
const at = (m: TrkMoves | undefined, row: number, k: 'bend' | 'cutoff' | 'filter' = 'bend'): number | null => { const x = trkMoveAt(m?.[k], Math.round(row * R)); return x && trkMoveValue(x, Math.round(row * R)); };
/** random numbers that are the same each time */
function random(seed: number): (n: number) => number { let x = seed >>> 0 || 1; return n => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }; }

function songWith(m: TrkMoves | undefined, rows = 16): TrkSong {
  const s = newSong(), p = newPattern(rows, 'Lead');
  p.rows[0] = { note: 49, ins: 1, cmd: 0, arg: 0 }; p.rows[rows - 1] = { note: 52, ins: 1, cmd: 0, arg: 0 };
  s.patterns = [{ ...p, ...(m ? { moves: m } : {}) }];
  return tidySong(s);
}

describe('a movement', () => {
  it('goes as far as what it moves', () => {
    expect(TRK_MOVE_ENDS.bend).toEqual([-BEND_MAX, BEND_MAX]);
    expect(TRK_MOVE_ENDS.pulse).toEqual([-PULSE_MAX, PULSE_MAX]);
    expect(TRK_MOVE_ENDS.filter).toEqual([0, CUTOFF_MAX]);
    expect(TRK_MOVE_ENDS.cutoff).toEqual([-CUTOFF_MAX, CUTOFF_MAX]);
  });

  it('is a straight line between its points, from the first one up to the last', () => {
    const m = moves({ bend: ['2:0 4:64 5:-32', '6:10 7:10'] });
    expect([1.99, 2, 2.5, 3, 4, 4.5, 4.999].map(r => at(m, r))).toEqual([null, 0, 16, 32, 64, 16, -32]);
    expect([5, 5.5, 6, 6.99, 7, 100].map(r => at(m, r))).toEqual([null, null, 10, 10, null, null]);
    expect(trkMoveAt(undefined, 0)).toBeNull();
  });

  it('has the resonance beside a filter that is held', () => {
    const x = moves({ filter: ['mode=1 voices=5 0:1000/4 4:2000/12'] }).filter![0];
    expect([x.mode, x.voices, trkMoveValue(x, 2 * R), trkMoveResonance(x, 2 * R)]).toEqual([1, 5, 1500, 8]);
  });

  it('is cut where a part of it is taken, at the height it has there', () => {
    const m = moves({ bend: ['0:0 8:80'], cutoff: ['mode=1 voices=63 6:100 8:100'] });
    expect(text(trkMovesPart(m, 2 * R, 4 * R))).toEqual({ bend: ['0:20 2:40'] });
    expect(text(trkClearMoves(m, 2 * R, 4 * R))).toEqual({ bend: ['0:0 2:20', '4:40 8:80'], cutoff: ['mode=1 voices=63 6:100 8:100'] });
    expect(text(trkClearMoves(m, 0, Infinity, ['bend']))).toEqual({ cutoff: ['mode=1 voices=63 6:100 8:100'] });
    expect(trkClearMoves(m, 0, Infinity)).toBeUndefined();
    // (nothing there: the very same)
    expect(trkClearMoves(m, 8 * R, 20 * R)).toBe(m);
    expect(trkMovesPart(m, 0, 8 * R)).toBe(m);
  });

  it('is put over what is there, and goes on from it where the two meet', () => {
    const m = moves({ bend: ['0:0 8:80'] });
    expect(text(trkPutMoves(m, 2 * R, 2 * R, moves({ bend: ['0:-5 1:-5'] })))).toEqual({ bend: ['0:0 2:20', '2:-5 3:-5', '4:40 8:80'] });
    // a part put back where it was: the line as it was, and no point more
    expect(text(trkPutMoves(trkClearMoves(m, 2 * R, 4 * R), 2 * R, 2 * R, trkMovesPart(m, 2 * R, 4 * R)))).toEqual({ bend: ['0:0 8:80'] });
    expect(trkPutMoves(m, 2 * R, 2 * R, trkMovesPart(m, 2 * R, 4 * R))).toBe(m);
    // what is too long is cut off
    expect(text(trkPutMoves(undefined, R, R, moves({ bend: ['0:0 2:20'] })))).toEqual({ bend: ['1:0 2:10'] });
    // two filters that let different things through are not one
    const two = trkPutMoves(moves({ filter: ['mode=1 voices=1 0:100/1 1:100/1'] }), R, R, moves({ filter: ['mode=2 voices=1 0:100/1 1:100/1'] }));
    expect(two!.filter).toHaveLength(2);
  });

  it('stands still through a row that is put in, and closes up where one is taken out', () => {
    const m = moves({ bend: ['0:0 4:40 8:40'] });
    expect(text(trkOpenMoves(m, 2 * R, R))).toEqual({ bend: ['0:0 2:20 3:20 5:40 9:40'] });
    expect(text(trkCloseMoves(m, 2 * R, R))).toEqual({ bend: ['0:0 2:20', '2:30 3:40 7:40'] });
    expect(text(trkCloseMoves(m, 5 * R, R))).toEqual({ bend: ['0:0 4:40 7:40'] });
    expect(text(trkOpenMoves(m, 0, R))).toEqual({ bend: ['1:0 5:40 9:40'] });
    expect(trkOpenMoves(m, 8 * R, R)).toBe(m);
  });

  it('is what it was in every part, however it is cut and put together', () => {
    const r = random(7);
    for (let n = 0; n < 200; n++) {
      const list = (k: string) => { const out: string[] = []; for (let t = r(4); t < 12;) { const p: string[] = []; for (let i = 0, c = 2 + r(4); i < c; i++) { p.push(`${t}${r(2) ? '.5' : ''}:${r(200) - 100}`); t += 1 + r(3); } out.push(`${k === 'cutoff' ? 'mode=1 voices=63 ' : ''}${p.join(' ')}`); t += r(3); } return out; };
      const m = trkTidyMoves(trkReadMoves({ bend: list('bend'), cutoff: list('cutoff') }), 16), a = r(16), b = a + 1 + r(16 - a), to = r(16);
      const cut = trkPutMoves(trkClearMoves(m, a * R, b * R), a * R, (b - a) * R, trkMovesPart(m, a * R, b * R)), moved = trkPutMoves(m, to * R, (b - a) * R, trkMovesPart(m, a * R, b * R));
      for (let t = 0; t < 32; t += 0.25) for (const k of ['bend', 'cutoff'] as const) {
        const near = (x: number | null, y: number | null) => (x === null || y === null ? x === y : Math.abs(x - y) <= 2);
        expect(near(at(cut, t, k), at(m, t, k)), `${n}: ${t}`).toBe(true);
        const from = t >= to && t < to + b - a ? t - to + a : t;
        expect(near(at(moved, t, k), at(m, from, k)), `${n} moved: ${t}`).toBe(true);
      }
      // and it is in order: nothing lies over anything else
      expect(trkSameMoves(trkTidyMoves(moved, 32), moved)).toBe(true);
    }
  });
});

describe('a movement that is written over a little at a time', () => {
  it('is what it was, to the last of it: a line that is cut again and again does not creep away', () => {
    // a long line that is written over from its beginning, some frames more each time, as a wheel does it
    const old: TrkSong = songWith(moves({ bend: ['0:-700 32:801'], filter: ['mode=1 voices=7 0:3/1 32:2040/14'] }, 32), 32), was = old.patterns[0].moves!;
    let now = old;
    for (let to = 420; to < 30 * ROW_PARTS; to += 420) for (const kind of ['bend', 'filter'] as const) now = trkWriteMove(now, 0, kind, 0, to, null);
    const at = (m: TrkMoves, k: 'bend' | 'filter', t: number) => { const x = trkMoveAt(m[k], t); return x && [trkMoveValue(x, t), trkMoveResonance(x, t)]; }, left = now.patterns[0].moves!;
    for (const k of ['bend', 'filter'] as const) {
      expect(left[k]).toHaveLength(1); expect(left[k]![0].points).toHaveLength(2);
      for (let t = 30 * ROW_PARTS; t < 32 * ROW_PARTS; t += 630) { const [a, b] = [at(left, k, t)!, at(was, k, t)!]; expect(Math.abs(a[0] - b[0])).toBeLessThanOrEqual(1); expect(Math.abs(a[1] - b[1])).toBeLessThanOrEqual(1); }
    }
    // (and one that was put somewhere else since is cut from there)
    const later = trkInsertRow(now, 0, 0), cut = trkWriteMove(later, 0, 'bend', 0, 31.5 * ROW_PARTS, null).patterns[0].moves!; expect(Math.abs(at(cut, 'bend', 32 * ROW_PARTS - 900)![0] - at(was, 'bend', 31 * ROW_PARTS - 900)![0])).toBeLessThanOrEqual(1);
  });
});

describe('a line through what was sampled', () => {
  it('has the points that are needed, and no more', () => {
    const line = (f: (i: number) => number, n = 40): TrkMovePoint[] => Array.from({ length: n }, (_, i) => ({ t: i * 840, v: f(i) }));
    expect(trkFitPoints('bend', line(i => i * 3), 1)).toHaveLength(2);
    expect(trkFitPoints('bend', line(i => (i < 20 ? i : 40 - i)), 0).map(p => p.v)).toEqual([0, 20, 1]);
    expect(trkFitPoints('bend', line(() => 7), 0)).toHaveLength(2);
    // the steps of a knob of 128 are a slope
    expect(trkFitPoints('bend', line(i => Math.floor(i / 4) * 16), 16).length).toBeLessThan(4);
    // a wheel turned to and fro, five times in four seconds
    const wave = line(i => Math.round(60 * Math.sin(i / 6)), 200), fit = trkFitPoints('bend', wave, 2);
    expect(fit.length).toBeLessThan(50);
    const m: TrkMove = { points: fit };
    for (const p of wave.slice(0, -1)) expect(Math.abs(trkMoveValue(m, p.t) - p.v)).toBeLessThanOrEqual(2);
    expect([fit[0], fit[fit.length - 1]]).toEqual([wave[0], wave[199]]);
  });

  it('goes nowhere that the thing cannot, however near it may be', () => {
    // down to nothing and up again: straight on it would go under that
    for (const kind of TRK_MOVE_KINDS) {
      const [lo, hi] = TRK_MOVE_ENDS[kind], to = (v: number) => Math.max(lo, Math.min(hi, Math.round(v))), wide = (hi - lo) / 40;
      const all = Array.from({ length: 200 }, (_, i): TrkMovePoint => ({ t: i * 840, v: to((lo + hi) / 2 + (hi - lo) * 0.8 * Math.sin(i / 9)), ...(kind === 'filter' ? { r: Math.max(0, Math.min(15, Math.round(7 + 12 * Math.sin(i / 7)))) } : {}) }));
      const m: TrkMove = { points: trkFitPoints(kind, all, wide, 1) };
      expect(m.points.length).toBeLessThan(90);
      for (const p of m.points) { expect(p.v).toBeGreaterThanOrEqual(lo); expect(p.v).toBeLessThanOrEqual(hi); if (kind === 'filter') { expect(p.r).toBeGreaterThanOrEqual(0); expect(p.r).toBeLessThanOrEqual(15); } }
      for (const p of all.slice(0, -1)) expect(Math.abs(trkMoveValue(m, p.t) - p.v)).toBeLessThanOrEqual(wide + 0.5);
    }
  });

  it('is the very numbers when it is to be', () => {
    const r = random(3);
    for (let n = 0; n < 100; n++) {
      let v = 0, q = 8;
      const all = Array.from({ length: 2 + r(90) }, (_, i): TrkMovePoint => { if (r(3)) v += r(9) - 4; if (!r(6)) q = r(16); return { t: i * 1008, v, r: q }; }), m: TrkMove = { points: trkFitPoints('bend', all, 0) };
      for (const p of all.slice(0, -1)) expect([trkMoveValue(m, p.t), trkMoveResonance(m, p.t)]).toEqual([p.v, p.r]);
    }
  });
});

describe('a song with movements', () => {
  const some = moves({ bend: ['0:0 0.3333:12 2:-64 3:0'], filter: ['mode=5 voices=3 4:1024/8 8.5:2047/15'], vibrato: ['12:10 16:10'] }, 16);

  it('is read as it was written', () => {
    const s = songWith(some), file = songText(s);
    expect(JSON.parse(file).version).toBe(2);
    expect(file).toContain('"0:0 0.3333:12 2:-64 3:0"');
    expect(readSong(file)).toEqual(s);
    expect(songText(readSong(file))).toBe(file);
    // every place a frame can have, in rows of any length
    for (const len of [3, 6, 7, 11, 13, 63]) for (let f = 0; f < len; f++) { const t = 5 * R + Math.floor(f * R / len), m: TrkMoves = { bend: [{ points: [{ t, v: 1 }, { t: 9 * R, v: 2 }] }] }; expect(trkTidyMoves(trkReadMoves(trkMovesText(m)), 16)).toEqual(m); }
  });

  it('is written as before when it has none, for a Mimir that knows of none', () => {
    const file = songText(songWith(undefined));
    expect(JSON.parse(file).version).toBe(1);
    expect(file).not.toContain('moves');
    expect(() => readSong(file.replace('"version": 1', '"version": 3'))).toThrow('up to 2');
  });

  it('is put right: nothing outside of the pattern, over another one or out of its range', () => {
    const m = trkTidyMoves({
      bend: [{ points: [{ t: 0, v: 9999 }, { t: 4 * R, v: 0 }] }, { points: [{ t: 2 * R, v: 100 }, { t: 6 * R, v: 100 }] }, { points: [{ t: 7 * R, v: 1 }] }, { points: [{ t: 7 * R, v: 0 }, { t: 9 * R, v: 20 }] }],
      cutoff: [{ points: [{ t: R, v: -9999 }, { t: 2 * R, v: 5 }] }], filter: 'no', other: [{ points: [{ t: 0, v: 0 }, { t: R, v: 0 }] }],
    }, 8);
    expect(text(m)).toEqual({ bend: ['0:1536 4:0', '4:100 6:100', '7:0 8:10'], cutoff: ['mode=1 voices=63 1:-2047 2:5'] });
    expect(trkTidyMoves({ bend: [] }, 8)).toBeUndefined();
    expect(trkTidyMoves(null, 8)).toBeUndefined();
    expect(tidySong({ patterns: [{ name: '', rows: [emptyRow()], moves: { bend: [{ points: [{ t: R, v: 1 }, { t: 2 * R, v: 1 }] }] } }] }).patterns[0]).toEqual({ name: '', rows: [emptyRow()] });
  });

  it('keeps its rows the same objects where only a movement is new', () => {
    const was = songWith(some), now = trkWriteMove(was, 0, 'pulse', 0, R, { points: [{ t: 0, v: 5 }, { t: R, v: 5 }] });
    const patch = structuredClone(trkPatch(was, now)), there = trkPatched(was, patch);
    expect(there).toEqual(now);
    expect(there.patterns[0].rows).toBe(was.patterns[0].rows);
    expect(there.patterns[0]).not.toBe(was.patterns[0]);
    // and one that loses them has none
    const none = trkPatched(was, structuredClone(trkPatch(was, trkDropMoves(was, 0))));
    expect('moves' in none.patterns[0]).toBe(false);
    expect(none.patterns[0].rows).toBe(was.patterns[0].rows);
  });

  it('has a movement written over a part of a pattern, and taken away', () => {
    const s = songWith(some), line: TrkMove = { points: [{ t: -R, v: 0 }, { t: 40 * R, v: 41 }] };
    expect(text(trkWriteMove(s, 0, 'bend', R, 15 * R, line).patterns[0].moves)!.bend).toEqual(['0:0 0.3333:12 1:-18', '1:2 15:16']);
    expect(text(trkWriteMove(s, 0, 'bend', R, 99 * R, line).patterns[0].moves)!.bend).toEqual(['0:0 0.3333:12 1:-18', '1:2 16:17']);
    expect(text(trkWriteMove(s, 0, 'bend', 0, 99 * R, null).patterns[0].moves)).toEqual({ vibrato: ['12:10 16:10'], filter: ['mode=5 voices=3 4:1024/8 8.5:2047/15'] });
    expect(trkWriteMove(s, 0, 'pulse', 0, 99 * R, null)).toBe(s);
    expect(trkWriteMove(s, 9, 'pulse', 0, R, line)).toBe(s);
    expect(text(trkDropMoves(s, 0, ['filter', 'bend']).patterns[0].moves)).toEqual({ vibrato: ['12:10 16:10'] });
    expect(trkDropMoves(trkDropMoves(s, 0), 0).patterns[0]).toEqual(songWith(undefined).patterns[0]);
    expect(trkSetMoves(s, 0, structuredClone(some))).toBe(s);
  });

  it('takes them along with its rows', () => {
    const m = moves({ bend: ['4:0 8:40'] }, 16), s = songWith(m), of = (x: TrkSong, p = 0) => text(x.patterns[p].moves)?.bend;
    expect(of(trkInsertRow(s, 0, 2))).toEqual(['5:0 9:40']);
    expect(of(trkInsertRow(s, 0, 6))).toEqual(['4:0 6:20 7:20 9:40']);
    expect(of(trkDeleteRow(s, 0, 0))).toEqual(['3:0 7:40']);
    expect(of(trkDeleteRow(s, 0, 10))).toEqual(['4:0 8:40']);
    expect(of(trkClearRange(s, 0, 0, 15))).toBeUndefined();
    expect(of(trkClearRange(s, 0, 6, 6))).toEqual(['4:0 6:20', '7:30 8:40']);
    expect(of(trkResizePattern(s, 0, 6))).toEqual(['4:0 6:20']);
    expect(of(trkResizePattern(s, 0, 32))).toEqual(['4:0 8:40']);
    expect(of(trkDoublePattern(s, 0))).toEqual(['4:0 8:40', '20:0 24:40']);
    expect(of(trkClonePattern(s, 0), 1)).toEqual(['4:0 8:40']);
    // a row by itself leaves them
    expect(of(trkSetRow(s, 0, 5, { note: 20, ins: 1, cmd: 0, arg: 0 }))).toEqual(['4:0 8:40']);
    // rows with nothing in them, but where something is moved
    const late = songWith(moves({ bend: ['14:0 15:40'] }, 16));
    late.patterns[0].rows[15] = emptyRow();
    expect(of(trkInsertRow(late, 0, 10))).toEqual(['15:0 16:40']);
    expect(trkInsertRow(late, 0, 15)).toBe(late);
  });

  it('copies, cuts and pastes them with a selection, in a pattern that goes round too', () => {
    const s = songWith(moves({ bend: ['4:0 8:40'] }, 16)), of = (x: TrkSong, p = 0) => text(x.patterns[p].moves)?.bend;
    // (the scene is 64 rows: the pattern goes round four times in it)
    const clip = trkCopy(s, 0, { fromCh: 0, toCh: 1, fromRow: 6, toRow: 21 });
    expect(clip.moves!.map(text)).toEqual([{ bend: ['0:20 2:40', '14:0 16:20'] }, undefined]);
    expect(trkCopy(s, 0, { fromCh: 0, toCh: 0, fromRow: 10, toRow: 15 })).not.toHaveProperty('moves');
    expect(of(trkClearSelection(s, 0, { fromCh: 0, toCh: 0, fromRow: 6, toRow: 21 }))).toBeUndefined();
    expect(of(trkClearSelection(s, 0, { fromCh: 0, toCh: 0, fromRow: 22, toRow: 22 }))).toEqual(['4:0 6:20', '7:30 8:40']);
    const part = trkCopy(s, 0, { fromCh: 0, toCh: 0, fromRow: 4, toRow: 7 });
    expect(of(trkPaste(s, 0, 0, 14, part))).toEqual(['0:20 2:40', '4:0 8:40', '14:0 16:20']);
    // to a channel with no pattern: there is something for it, if no note
    const bare = { ...part, channels: part.channels.map(c => c.map(emptyRow)) }, pasted = trkPaste(s, 0, 1, 62, bare);
    expect(pasted.scenes[0].cells[1]).toEqual({ pattern: 1, transpose: 0 });
    expect(of(pasted, 1)).toEqual(['62:0 64:20']);
    // the samples have no use for them
    expect(trkPaste(s, 0, 3, 0, bare)).toBe(s);
    // rows without any put over some that have
    expect(of(trkPaste(s, 0, 0, 5, { channels: [[emptyRow()]] }))).toEqual(['4:0 5:10', '6:20 8:40']);
  });

  it('is not the same pattern as one with other movements', () => {
    const s = songWith(some), two: TrkSong = { ...s, patterns: [s.patterns[0], { ...s.patterns[0], name: 'Other' }, trkDropMoves(s, 0).patterns[0]], scenes: [{ ...s.scenes[0], cells: [0, 1, 2].map(pattern => ({ pattern, transpose: 0 })).concat([null as never]) }] };
    const clean = trkCleanUp(two);
    expect([clean.duplicates, clean.song.patterns.length]).toEqual([1, 2]);
  });

  it('has the names of all it moves in the order they are written', () => expect(TRK_MOVE_KINDS).toEqual(['bend', 'vibrato', 'pulse', 'filter', 'cutoff', 'resonance']));
});
