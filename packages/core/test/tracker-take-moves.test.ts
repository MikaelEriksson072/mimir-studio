/* A set recorded live in SidTracker, made into scenes with all that was moved in it (spec 10.10): what the clips' own
 * patterns move, and what the hand turned beside them. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  newInstrument, newPattern, newSet, newSong, NOT_TURNED, RESTART_FRAMES, ROW_PARTS, rowOf, tidySong, TRK_MOVE_KINDS, trkCleanUp, TrkEngine, trkIsFilterMove, trkMoveAt, TrkMoveRecorder, trkMovesText, trkMoveValue, trkReadMoves, trkSetMoved, trkSetResult, trkTidyMoves,
  type TrkCell, type TrkMoved, type TrkMoveKind, type TrkMoves, type TrkSet, type TrkSong,
} from '../src/tracker';
import { randomMoves } from './tracker-random';

const cell = (pattern: number, transpose = 0): TrkCell => ({ pattern, transpose });
const moves = (m: Partial<Record<TrkMoveKind, string[]>>, rows = 16): TrkMoves => trkTidyMoves(trkReadMoves(m), rows)!;
const pat = (len: number, rows: Record<number, string>, m?: TrkMoves) => { const p = newPattern(len); for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t); return m ? { ...p, moves: m } : p; };
/** four patterns for the voices and one for the samples, in three scenes; `m`: what the patterns move */
function song(m: readonly (TrkMoves | undefined)[] = [], more: Partial<TrkSong> = {}): TrkSong {
  const i = { ...newInstrument('A'), restart: 'legato' as const, sr: 0xf0 }, filter = { ...i, name: 'B', filter: { use: 'own' as const, mode: 1, resonance: 6, cutoff: { points: [{ t: 0, v: 1200 }, { t: 30, v: 300 }], loop: 0 } } };
  const patterns = [pat(16, { 0: 'C-3 02 ...', 4: 'G-3 .. ...', 8: 'C-4 .. 310', 12: '=== .. ...' }, m[0]), pat(32, { 0: 'C-4 01 443', 10: 'E-4 .. ...', 24: 'G-4 .. ...' }, m[1]), pat(12, { 0: 'A-2 01 ...', 6: 'A-3 .. ...' }, m[2]), pat(16, { 2: 'E-5 02 ...' }, m[3])];
  return tidySong({ ...newSong(), instruments: [i, filter], patterns, scenes: [{ name: 'A', rows: 32, cells: [cell(0), cell(1), null, null] }, { name: 'B', rows: 16, cells: [cell(0, 5), null, cell(3), null] }, { name: 'C', rows: 48, cells: [cell(2), cell(0, 12), cell(3, -3), null] }], ...more });
}
interface Live { set: TrkSet; frames: number[][]; read: number[] }
/** A set played live, as the worker of the app keeps it: the rows, and what is turned in them. */
function perform(s: TrkSong, rows: number, act: (e: TrkEngine, row: number, frame: number) => void, from = 0): Live {
  const e = new TrkEngine(s), out: Live = { set: newSet(), frames: [], read: [] }, r = new TrkMoveRecorder(true), take = e.take = [] as TrkSet['rows'];
  let begun = false;
  e.goLive(); e.turning = [];
  while (take.length < rows || e.count) {
    if (take.length === rows + 1) break;
    act(e, take.length, out.frames.length);
    const was = take.length;
    e.tick();
    if (take.length !== was) out.read.push(out.frames.length);
    out.frames.push([...e.regs[0], ...e.regs[1]]);
    const row = take.length - (e.count < RESTART_FRAMES ? 2 : 1) - from, told = e.turning.splice(0);
    if (row < 0) continue;
    r.frame(told.filter(x => x.pattern >= 0 || x.mine || trkIsFilterMove(x.kind)).map(x => { const t = row * ROW_PARTS + x.t % ROW_PARTS; return { ...x, pattern: 0, t: begun ? t : 0, to: t + x.to - x.t }; }), e.inHand());
    begun = true;
    if (take.length % 50 === 0) out.set.turned.push(...r.take());
  }
  out.set.rows = take.slice(from, rows); out.set.turned.push(...r.take(true));
  return out;
}
const replay = (s: TrkSong, n: number, scene = 0): number[][] => { const e = new TrkEngine(s); e.play(scene); return Array.from({ length: n }, () => { e.tick(); return [...e.regs[0], ...e.regs[1]]; }); };
const hz = (f: number[], v: number) => f[v * 7] | (f[v * 7 + 1] << 8), pitch = (f: number[], v: number) => 12 * Math.log2(hz(f, v) || 1), width = (f: number[], v: number) => f[v * 7 + 2] | (f[v * 7 + 3] << 8), cut = (f: number[]) => (f[0x16] << 3) | f[0x15];
/** The first frame whose registers are others in the song that was made. (`near`: a movement that is cut between two of its
 *  points has a new one there, whose value is a whole one: what is played after it can be off by one, a vibrato by two, as it is
 *  made of a half and a quarter of that, and a filter by two where the pattern has both that and what is put to it. In a slide
 *  one of the pitch is one at the note that is slid to, which can be high above what sounds. A filter that is put to the
 *  song's comes on where that is no longer nothing, which is some frames off then.) */
function unlike(live: Live, { song: made, rows }: { song: TrkSong; rows: number }, near = false): string {
  // (after the last thing that is played the set is over, whatever is moved there)
  const first = live.read[0], r = replay(made, (live.read[rows] ?? live.frames.length) - first);
  const filter = (a: number[], b: number[]) => Math.abs(cut(a) - cut(b)) < 3 && Math.abs((a[0x17] >> 4) - (b[0x17] >> 4)) < 3 && (a[0x17] & 15) === (b[0x17] & 15) && a[0x18] === b[0x18];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = live.frames[first + i];
    if (a.join() === b.join()) continue;
    if (near && [0, 1, 2].every(v => (Math.abs(pitch(a, v) - pitch(b, v)) < 4.1 / 32 || Math.abs(hz(a, v) - hz(b, v)) < 28) && Math.abs(width(a, v) - width(b, v)) < 2 && a.slice(v * 7 + 4, v * 7 + 7).join() === b.slice(v * 7 + 4, v * 7 + 7).join())
      && (filter(a, b) || live.frames.slice(first + Math.max(0, i - 6), first + i + 7).some(x => filter(a, x)))) continue;
    return `frame ${i} (row ${(i - 2) / 6 | 0}): ${a.flatMap((v, k) => (v === b[k] ? [] : [`$${k.toString(16)}: ${v}, was ${b[k]}`])).join(', ')}`;
  }
  return '';
}

describe('what the clips move in a set', () => {
  it('is moved in the scenes by the song\'s own patterns', () => {
    const s = song([moves({ bend: ['2:0 6:64 9:-20'], filter: ['mode=1 voices=7 8:200/3 16:1800/12'] }), moves({ vibrato: ['12:20 32:4'] }, 32)]);
    const live = perform(s, 64, (e, r) => { if (!r) e.launchScene(0); }), r = trkSetResult(s, live.set);
    expect(r.patterns).toBe(0); expect(r.song.patterns).toBe(s.patterns); expect(unlike(live, r)).toBe('');
  });
  it('is played the same after every frame, whatever was done (150 sets)', () => {
    const act = fc.record({ row: fc.nat(120), what: fc.nat(6), ch: fc.nat(2), p: fc.nat(3), by: fc.integer({ min: -12, max: 12 }) });
    fc.assert(fc.property(fc.array(act, { minLength: 1, maxLength: 10 }), fc.constantFrom(1, 4, 16), fc.nat(1e6), (acts, quantize, seed) => {
      let a = seed; const rnd = () => { a = (a * 16807 + 11) % 2147483647; return a / 2147483647; };
      const s = song([16, 32, 12, 16].map(rows => (rnd() < 0.7 ? trkTidyMoves(randomMoves(rnd, rows, TRK_MOVE_KINDS.filter(() => rnd() < 0.4)), rows) : undefined)));
      const live = perform(s, 130, (e, r, f) => {
        if (f && e.count) return;
        e.quantize = quantize;
        for (const x of acts) if (x.row === r) { if (x.what < 2) e.launchScene(x.p % 3); else if (x.what === 2) e.launch(x.ch, cell(x.p, x.by)); else if (x.what === 3) e.launch(x.ch, null); else if (x.what === 4) e.loopRows([0, 2, 4, 8][x.p]); else if (x.what === 5) e.transpose = x.by; else e.loopRows(0); }
        if (!r) e.launch(0, cell(0));
      });
      const r = trkSetResult(s, live.set);
      expect(r.lost).toBe(0); expect(tidySong(r.song)).toEqual(r.song); expect(unlike(live, r, true)).toBe('');
      // (each new pattern is there once)
      expect(new Set(r.song.patterns.slice(s.patterns.length).map(p => JSON.stringify([p.rows, p.moves]))).size).toBe(r.patterns);
    }), { numRuns: 150, seed: 7 });
  }, 60_000);
  it('that is not heard on a channel is not in it, but for the filter', () => {
    const m = moves({ bend: ['0:64 16:64'], filter: ['mode=1 voices=7 0:500/3 16:900/3'] }), s = song([m]), live = perform(s, 32, (e, r) => { if (!r) { e.launch(0, cell(0)); e.launch(1, cell(1)); e.muted = 1; } }), r = trkSetResult(s, live.set);
    const p = r.song.patterns[r.song.scenes[0].cells[0]!.pattern]; expect(trkMovesText(p.moves!)).toEqual({ filter: trkMovesText(m).filter }); expect(p.rows.every(x => !x.note || x.note === 97)).toBe(true);
  });
});

describe('what the hand turns in a set', () => {
  const at = (s: TrkSong, scene: number, ch: number, k: TrkMoveKind, row: number): number | null => { const c = s.scenes[scene].cells[ch]; const x = c && trkMoveAt(s.patterns[c.pattern].moves?.[k], row * ROW_PARTS); return x && trkMoveValue(x, row * ROW_PARTS); };
  it('is in the scenes as it was heard, over what the patterns move', () => {
    const s = song([moves({ bend: ['0:30 16:30'] })]);
    // (without the slide: a movement of the pitch is counted from the note that is slid to, what the hand turns from where it is)
    s.patterns[0].rows[8] = rowOf('C-4 .. ...');
    const live = perform(s, 192, (e, r, f) => {
      if (!r) e.launchScene(0);
      const by = f < 100 || f > 400 ? 0 : 1.5 * Math.sin((f - 100) / 25);
      e.knobs = { ...NOT_TURNED, bend: by, who: 3 }; e.sweep = f > 200 && f < 460 ? { cutoff: 300 + f * 2, resonance: 7, mode: 1, voices: 3 } : null; e.filterTo = 1;
    }), r = trkSetResult(s, live.set), again = replay(r.song, live.frames.length);
    expect(r.lost).toBe(0); expect(r.patterns).toBeGreaterThan(0); expect(tidySong(r.song)).toEqual(r.song);
    live.frames.forEach((f, i) => {
      for (const v of [0, 1]) expect(Math.abs(pitch(f, v) - pitch(again[i], v)), `frame ${i}`).toBeLessThan(4 / 32);
      expect(Math.abs(cut(f) - cut(again[i])), `frame ${i}`).toBeLessThan(25); expect([again[i][0x17] & 15, again[i][0x18]], `frame ${i}`).toEqual([f[0x17] & 15, f[0x18]]);
    });
    // where nothing was turned the song's own pattern is played
    expect(r.song.scenes[r.song.scenes.length - 1].cells[0]).toEqual(cell(0));
  });
  it('turned before the set began it is so from its first row, that was played before', () => {
    const s = song(), hold = (e: TrkEngine) => { e.sweep = { cutoff: 700, resonance: 4, mode: 2, voices: 7 }; };
    // (the filter is held from row 4 on, and the set begins at row 3 as that has been played. It goes with the longest pattern)
    const live = perform(s, 35, (e, r) => { if (!r) e.launchScene(0); if (r === 4) hold(e); }, 3), r = trkSetResult(s, live.set);
    expect([0, 1, 20].map(x => at(r.song, 0, 1, 'filter', x))).toEqual([700, 700, 700]);
  });
  it('is at its place also in a set of whole bars, whose first rows are put in', () => {
    const s = song(), live = perform(s, 40, (e, r, f) => { if (!r) e.launchScene(0); e.knobs = { ...NOT_TURNED, pulse: f >= 2 + 10 * 6 && f < 2 + 14 * 6 ? 500 : 0, who: 1 }; }, 5), cut = live.set.rows.map((r, i) => r.map(x => ({ ...x, at: (i + 5) % 16 })));
    const r = trkSetResult(s, { ...live.set, rows: cut }, { bars: true });
    expect([9, 10, 13, 14].map(x => at(r.song, 0, 0, 'pulse', x))).toEqual([null, 500, 500, null]);
  });
  it('makes no pattern for a voice on which nothing was turned, and one for a filter where no voice plays', () => {
    const s = song(), live = perform(s, 32, (e, r, f) => { if (!r) e.launch(1, cell(1)); e.knobs = { ...NOT_TURNED, bend: f > 50 ? 1 : 0, who: 7 }; }), r = trkSetResult(s, live.set);
    expect(r.song.scenes.every(x => !x.cells[0] && !x.cells[2])).toBe(true); expect(r.patterns).toBe(1);
  });
  it('follows the song as it is changed', () => {
    const s = song(), live = perform(s, 32, (e, r, f) => { if (!r) e.launch(1, cell(3)); e.knobs = { ...NOT_TURNED, bend: f > 50 ? 1 : 0, who: 2 }; });
    const one = { ...s, scenes: [{ name: '', rows: 16, cells: [cell(3), null, null, null] }] }, now = trkCleanUp(one).song;
    const set = trkSetMoved(trkSetMoved(live.set, s, one), one, now); expect(set.turned).toBe(live.set.turned); expect(set.rows[0][1].cell!.pattern).toBe(0);
    expect(at(trkSetResult(now, set).song, 0, 1, 'bend', 20)).toBe(32);
  });
  it('is made in good time in a set of ten minutes', () => {
    const s = song([moves({ bend: ['0:0 8:30 16:0'] })]), rows = 5000, live = perform(s, rows, (e, r, f) => { if (r % 64 === 0) e.launchScene((r / 64) % 3); e.knobs = { ...NOT_TURNED, bend: Math.sin(f / 9), who: 7 }; e.sweep = { cutoff: 900 + Math.round(800 * Math.sin(f / 40)), resonance: 7, mode: 1, voices: 7 }; });
    const t = performance.now(), r = trkSetResult(s, live.set); expect(performance.now() - t).toBeLessThan(5000); expect(r.rows + r.lost).toBe(rows);
  }, 60_000);
});
const kindsOf = (m: readonly TrkMoved[]) => new Set(m.map(x => x.kind));
it('has no more kinds than were turned', () => { const live = perform(song(), 32, (e, r, f) => { if (!r) e.launchScene(0); e.knobs = { ...NOT_TURNED, vibrato: f > 60 ? 0.4 : 0, who: 7 }; }); expect(kindsOf(live.set.turned)).toEqual(new Set(['vibrato'])); });
