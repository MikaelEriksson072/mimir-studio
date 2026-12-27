/* The movements of SidTracker's patterns as the song is played (spec 10.10): the pitch, a vibrato, the pulse width and the
 * filter that were turned by hand, with the hand over them, and what the engine tells of that. That the 6510 player does the
 * same with them is tested in tracker-6510-moves.test.ts. */
import { describe, expect, it } from 'vitest';
import { newInstrument, newPattern, newSong, NOT_TURNED, ROW_PARTS, rowOf, tidySong, TrkEngine, trkFrequencies, trkReadMoves, trkSetRow, trkTidyMoves, type TrkCell, type TrkInstrument, type TrkMoveKind, type TrkSong, type TrkTurned, type TrkTurning } from '../src/tracker';

type Lines = Partial<Record<TrkMoveKind, string[]>>;
const F = trkFrequencies('pal'), cell = (pattern: number, transpose = 0): TrkCell => ({ pattern, transpose });
/** a song of one scene of 16 rows: each voice plays A-4 (or its own rows) with a plain pulse, moved by its lines */
function song(voices: readonly (Lines | null)[], more: Partial<TrkSong> = {}, ins: Partial<TrkInstrument> = {}, rows: Record<number, string> = { 0: 'A-4 01 ...' }): TrkSong {
  const i = { ...newInstrument('A'), test: false, sr: 0xf0, steps: [{ frames: 1, wave: 0x41, pitch: 0, abs: false }], stepLoop: 0, pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 }, ...ins };
  const patterns = voices.filter(v => v).map(m => { const p = newPattern(16); for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t); const moves = trkTidyMoves(trkReadMoves(m), 16); return moves ? { ...p, moves } : p; });
  let n = 0;
  return tidySong({ ...newSong(), instruments: [i, { ...i, name: 'B' }], patterns, scenes: [{ name: '', rows: 16, cells: [0, 1, 2, 3].map(v => (voices[v] ? cell(n++) : null)) }], loop: 0, ...more });
}
const run = (e: TrkEngine, n: number) => { for (let i = 0; i < n; i++) e.tick(); };
const freq = (e: TrkEngine, v = 0) => e.regs[0][v * 7] | (e.regs[0][v * 7 + 1] << 8), width = (e: TrkEngine, v = 0) => e.regs[0][v * 7 + 2] | (e.regs[0][v * 7 + 3] << 8);
const up = (e: TrkEngine, v = 0) => 12 * Math.log2(freq(e, v) / F[57]), filter = (e: TrkEngine) => { const r = e.regs[0]; return { cut: (r[0x16] << 3) | (r[0x15] & 7), res: r[0x17] >> 4, route: r[0x17] & 7, mode: (r[0x18] >> 4) & 7 }; };
const turn = (e: TrkEngine, t: Partial<TrkTurned>) => { e.knobs = { ...NOT_TURNED, ...t }; };
const play = (s: TrkSong) => { const e = new TrkEngine(s); e.play(); return e; };
/** to the first frame of a row (the one it is read in is two frames before it) */
const toRow = (e: TrkEngine, row: number) => { for (let i = 0; i < 400 && !(e.rowNow === row && e.count === e.rowFrames - 1); i++) e.tick(); expect(e.rowNow).toBe(row); };

describe('a movement in the song', () => {
  it('bends, sways, widens and filters from its first point up to its last, each frame of its own', () => {
    const e = play(song([{ bend: ['2:0 4:64 4.5:64'], vibrato: ['6:32 8:32'], pulse: ['9:0 10:600'], filter: ['mode=2 voices=5 11:300/2 13:1500/12'] }]));
    toRow(e, 1); expect([up(e), width(e), filter(e).route]).toEqual([0, 0x800, 0]);
    toRow(e, 2); const at: number[] = [up(e)]; for (let i = 0; i < 12; i++) { run(e, 1); at.push(up(e)); }
    at.forEach((x, i) => expect(Math.abs(x - i / 6)).toBeLessThan(0.03)); run(e, 2); expect(up(e)).toBeCloseTo(2, 1); run(e, 1); expect(freq(e)).toBe(F[57]);
    toRow(e, 6); const sway: number[] = []; for (let i = 0; i < 12; i++) { sway.push(up(e)); run(e, 1); }
    expect(Math.max(...sway)).toBeCloseTo(1, 1); expect(Math.min(...sway)).toBeCloseTo(-1, 1); expect(freq(e)).toBe(F[57]);
    toRow(e, 9); const w: number[] = []; for (let i = 0; i < 7; i++) { w.push(width(e) - 0x800); run(e, 1); } expect(w).toEqual([0, 100, 200, 300, 400, 500, 0]);
    toRow(e, 11); expect(filter(e)).toEqual({ cut: 300, res: 2, route: 5, mode: 2 }); run(e, 6); expect(filter(e)).toEqual({ cut: 900, res: 7, route: 5, mode: 2 }); run(e, 6); expect(filter(e).route).toBe(0);
  });
  it('is the same in a row however that is come to: from the row before, from the row itself, in a part that goes round', () => {
    const s = song([{ bend: ['0:-90 7:300 16:-20'], pulse: ['1:0 15:900'] }, { cutoff: ['mode=1 voices=7 0:0 16:-1800'], vibrato: ['3:0 12:50'] }], {}, {}, { 0: 'A-4 01 ...', 5: 'A-4 01 ...' }), regs = (e: TrkEngine) => [freq(e), width(e), filter(e)];
    const all: unknown[] = [], a = play(s); toRow(a, 5); for (let i = 0; i < 24; i++) { all.push(regs(a)); a.tick(); }
    // (a clip that is started is in its first row; one of a part goes to where that begins)
    const b = new TrkEngine(s); b.play(0, 5, true); toRow(b, 5); for (const x of all) { expect(regs(b)).toEqual(x); b.tick(); }
    const c = new TrkEngine(s); c.play(0, 5, true, { from: 5, to: 9 }); for (let round = 0; round < 3; round++) { toRow(c, 5); for (const x of all.slice(0, 22)) { expect(regs(c)).toEqual(x); c.tick(); } }
    // (and in rows held in a loop)
    const d = new TrkEngine(s); d.launchScene(0); while (d.clock < 7) d.tick(); d.loopRows(2); while (d.count) d.tick(); const held: unknown[] = []; run(d, 12); for (let i = 0; i < 12; i++) { held.push(regs(d)); d.tick(); } for (const x of held) { expect(regs(d)).toEqual(x); d.tick(); }
  });
  it('lasts as many rows whatever the tempo, and is not moved by the clip\'s transpose', () => {
    for (const speed of [3, 6, 11, 12]) {
      const s = song([{ bend: ['4:0 8:128 9:128'] }], { speed: [speed, speed], scenes: [{ name: '', rows: 16, cells: [cell(0, 5), null, null, null] }] }), e = play(s); toRow(e, 6); expect(up(e)).toBeCloseTo(5 + 2, 1); toRow(e, 8); expect(up(e)).toBeCloseTo(9, 1); toRow(e, 9); expect(up(e)).toBeCloseTo(5, 2);
    }
  });
  it('of the filter is the last voice\'s that has any, and is heard where the voice is muted', () => {
    const s = song([{ filter: ['mode=1 voices=1 0:100/1 16:100/1'] }, { filter: ['mode=4 voices=2 4:900/9 8:900/9'] }]), e = play(s);
    toRow(e, 2); expect(filter(e)).toEqual({ cut: 100, res: 1, route: 1, mode: 1 }); toRow(e, 5); expect(filter(e)).toEqual({ cut: 900, res: 9, route: 2, mode: 4 }); toRow(e, 9); expect(filter(e).cut).toBe(100);
    e.muted = 3; toRow(e, 5); expect(filter(e).cut).toBe(900);
  });
  it('bends no pitch that is fixed, and goes on through a note that begins in it', () => {
    const fixed = play(song([{ bend: ['0:300 16:300'] }], {}, { steps: [{ frames: 1, wave: 0x41, pitch: 40, abs: true }] })); toRow(fixed, 3); expect(freq(fixed)).toBe(F[40]);
    const e = play(song([{ bend: ['0:0 16:512'] }], {}, {}, { 0: 'A-4 01 ...', 8: 'A-4 01 ...' })); toRow(e, 7); expect(up(e)).toBeCloseTo(7, 1); toRow(e, 8); expect(up(e)).toBeCloseTo(8, 1); toRow(e, 12); expect(up(e)).toBeCloseTo(12, 1);
  });
  it('is heard as it is put in and taken away while the song plays', () => {
    const s = song([{ bend: ['0:64 16:64'] }]), none = tidySong({ ...s, patterns: s.patterns.map(({ name, rows }) => ({ name, rows })) }), e = play(none);
    toRow(e, 3); expect(freq(e)).toBe(F[57]); e.setSong(s); run(e, 1); expect(up(e)).toBeCloseTo(2, 1); e.setSong(none); run(e, 1); expect(freq(e)).toBe(F[57]);
  });
});

describe('the hand over a movement', () => {
  const s = song([{ bend: ['0:64 16:64'], pulse: ['0:300 16:300'] }, { bend: ['0:64 16:64'] }]);
  it('has what it turns alone, on the voices it is for: the rest is the pattern\'s', () => {
    const e = play(s); toRow(e, 2); turn(e, { bend: -3, who: 1 }); run(e, 1); expect(up(e)).toBeCloseTo(-3, 1); expect(width(e)).toBe(0x800 + 300); expect(up(e, 1)).toBeCloseTo(2, 1);
    turn(e, { pulse: -200, who: 2 }); run(e, 1); expect(width(e)).toBe(0x800 + 300); turn(e, { pulse: -200, who: 1 }); run(e, 1); expect(width(e)).toBe(0x800 - 200);
  });
  it('is still there for a moment as a wheel comes through its middle, and gone when it rests there', () => {
    const e = play(s); toRow(e, 2); turn(e, { bend: 1, who: 1 }); run(e, 3); turn(e, { who: 1 }); const at = Array.from({ length: 6 }, () => { run(e, 1); return Math.round(up(e)); }); expect(at).toEqual([0, 0, 0, 0, 2, 2]);
    turn(e, { bend: 1, who: 1 }); run(e, 2); e.letGoOf('bend'); run(e, 1); expect(up(e)).toBeCloseTo(2, 1); expect(e.knobs).toEqual({ ...NOT_TURNED, who: 1 });
  });
  it('of the filter: held it is the hand\'s, turned it is moved from where the song has it, but for what the pattern puts to it', () => {
    const e = play(song([{ filter: ['mode=1 voices=7 0:500/3 16:500/3'], cutoff: ['mode=1 voices=7 0:100 16:100'] }])); toRow(e, 2); expect(filter(e)).toEqual({ cut: 600, res: 3, route: 7, mode: 1 });
    turn(e, { cutoff: -200, resonance: 2 }); run(e, 1); expect(filter(e)).toEqual({ cut: 300, res: 5, route: 7, mode: 1 });
    turn(e, {}); run(e, 6); e.sweep = { cutoff: 1500, resonance: 9, mode: 4, voices: 1 }; run(e, 1); expect(filter(e)).toEqual({ cut: 1600, res: 9, route: 1, mode: 4 }); e.letGoOf('filter'); run(e, 1); expect(filter(e).cut).toBe(600);
  });
  it('a note played by hand has the pulse width and the filter of the pattern, and neither its bend nor its vibrato', () => {
    const e = play(song([{ bend: ['0:64 16:64'], vibrato: ['0:64 16:64'], pulse: ['0:300 16:300'] }])); toRow(e, 2); e.noteOn(0, 58, 1); run(e, 3); expect([freq(e), width(e)]).toEqual([F[57], 0x800 + 300]);
    turn(e, { bend: 1 }); run(e, 1); expect(up(e)).toBeCloseTo(1, 1);
    // (until the pattern has a note there again)
    e.noteOff(0); turn(e, {}); toRow(e, 0); run(e, 2); expect(freq(e)).not.toBe(F[57]);
  });
});

describe('what is told of the hand', () => {
  const told = (e: TrkEngine): TrkTurning[] => { e.turning = []; e.tick(); const all = e.turning; e.turning = null; return all; };
  it('is each thing that is turned, in the pattern of each voice it is for, and where that is', () => {
    const e = play(song([{ vibrato: ['3:9 5:9'] }, {}, null])); toRow(e, 3); turn(e, { bend: 1.5, vibrato: 1, who: 7 });
    expect(told(e)).toEqual([
      { ch: 0, pattern: 0, kind: 'bend', v: 48, t: 3 * ROW_PARTS + 840, to: 3 * ROW_PARTS + 1680 }, { ch: 0, pattern: 0, kind: 'vibrato', v: 32, t: 3 * ROW_PARTS + 840, to: 3 * ROW_PARTS + 1680, over: true },
      { ch: 1, pattern: 1, kind: 'bend', v: 48, t: 3 * ROW_PARTS + 840, to: 3 * ROW_PARTS + 1680 }, { ch: 1, pattern: 1, kind: 'vibrato', v: 32, t: 3 * ROW_PARTS + 840, to: 3 * ROW_PARTS + 1680 },
      { ch: 2, pattern: -1, kind: 'bend', v: 48, t: 840, to: 1680 }, { ch: 2, pattern: -1, kind: 'vibrato', v: 32, t: 840, to: 1680 },
    ]);
    // (each frame begins where the one before it ends, also in a row that is not six frames)
    e.setSpeed(7); toRow(e, 5); const f = Array.from({ length: 7 }, () => told(e)[0]); f.slice(1).forEach((x, i) => { if (Math.floor(x.t / ROW_PARTS) === Math.floor(f[i].t / ROW_PARTS)) expect(x.t).toBe(f[i].to); });
  });
  it('is nothing of a voice the turn is not for, but for a note played by hand', () => {
    const e = play(song([{ bend: ['0:40 16:40'] }, {}])); toRow(e, 2); turn(e, { bend: 1, who: 0 }); expect(told(e)).toEqual([]);
    e.noteOn(1, 40, 1); run(e, 2); expect(told(e)).toEqual([{ ch: 1, pattern: 1, kind: 'bend', v: 32, t: expect.any(Number), to: expect.any(Number), mine: true }]);
    // (under one the pattern's own bend was not heard: that is told too, turned or not)
    e.noteOff(1); turn(e, {}); e.noteOn(0, 40, 1); run(e, 8); expect(told(e)).toEqual([{ ch: 0, pattern: 0, kind: 'bend', v: 0, off: 0, t: expect.any(Number), to: expect.any(Number) }]);
  });
  it('is of a note played by hand till it has died away and a row more, whoever listened as it was let go of', () => {
    const e = play(song([{ bend: ['0:40 16:40'] }], {}, { sr: 0xf2 })); toRow(e, 2); e.noteOn(0, 40, 1); run(e, 8); e.noteOff(0);
    // (nobody listens for a while: the note is over all the same, three frames after that and six of the row)
    const n = (frames: number) => Array.from({ length: frames }, () => told(e).length); run(e, 5); expect(n(6)).toEqual([1, 1, 1, 1, 0, 0]);
    turn(e, { bend: 1, who: 0 }); expect(n(3)).toEqual([0, 0, 0]); turn(e, { bend: 1, who: 1 }); expect(told(e)[0].mine).toBeUndefined();
  });
  it('is the filter in one pattern of the SID\'s, for as long as it is held: that of the voice that is played', () => {
    const e = play(song([{}, {}, { filter: ['mode=1 voices=7 0:9/9 16:9/9'] }])); toRow(e, 2); e.sweep = { cutoff: 700, resonance: 5, mode: 1, voices: 7 };
    const x = { kind: 'filter', t: expect.any(Number), to: expect.any(Number) }, v = { v: 700, r: 5, mode: 1, voices: 7 };
    // (the filter of a pattern after it would be what is heard: it is told that it was not)
    e.filterTo = 1; expect(told(e)).toEqual([{ ...x, ...v, ch: 1, pattern: 1 }, { ...x, ch: 2, pattern: 2, v: 0, off: 1 }]);
    e.filterTo = 0; expect(told(e)[0].ch).toBe(1); e.sweep = null; run(e, 1); expect(told(e)).toEqual([]);
    e.sweep = { cutoff: 1, resonance: 1, mode: 1, voices: 7 }; expect(told(e)[0].ch).toBe(0);
    // (two voices with the same pattern: it is there once)
    const twice = play(song([{}, {}], { scenes: [{ name: '', rows: 16, cells: [cell(1), cell(1), cell(0), null] }] })); toRow(twice, 2); twice.sweep = e.sweep; expect(told(twice).map(t => [t.ch, t.pattern, t.off])).toEqual([[0, 1, undefined]]);
    // (a voice with no pattern has none to write in: the first one that has)
    const b = play(song([null, {}, {}])); toRow(b, 2); b.filterTo = 0; b.sweep = e.sweep; expect(told(b).map(t => [t.ch, t.pattern])).toEqual([[1, 0]]);
  });
  it('and a take has with each row what was moved in it then', () => {
    const s = song([{ bend: ['0:0 16:64'] }, {}]), e = play(s); e.take = []; while (e.take.length < 5) e.tick();
    expect(e.take[4][0].moved).toEqual({ of: s.patterns[0].moves, row: 4 }); expect(e.take[4][1].moved).toBeUndefined();
    const now = trkSetRow(s, 0, 9, rowOf('C-3 01 ...')); e.setSong(now); while (e.take.length < 10) e.tick(); expect(e.take[9][0].moved!.of).toBe(now.patterns[0].moves);
  });
});
