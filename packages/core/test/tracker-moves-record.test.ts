/* What the wheels and the knobs do while a SidTracker song plays, heard and written in it (spec 10.10): the engine with a
 * hand on the controls, the movements that come of it, and the song played again with nobody there. */
import { describe, expect, it } from 'vitest';
import {
  newInstrument, newPattern, newSong, NOT_TURNED, ROW_PARTS, rowOf, tidySong, TRK_MOVE_ENDS, TrkEngine, trkFrequencies, trkMoveAt, TrkMoveRecorder, trkMovesText, trkMoveValue, trkReadMoves, trkTidyMoves, trkWriteMove,
  type TrkInstrument, type TrkMoved, type TrkMoveKind, type TrkMoves, type TrkSong, type TrkTurned,
} from '../src/tracker';

const R = ROW_PARTS, F = trkFrequencies('pal');
const moves = (m: Partial<Record<TrkMoveKind, string[]>>, rows = 64): TrkMoves => trkTidyMoves(trkReadMoves(m), rows)!;
const plain = (more: Partial<TrkInstrument> = {}): TrkInstrument => ({ ...newInstrument(), ad: 0, sr: 0xf0, restart: 'legato', test: false, steps: [{ frames: 1, wave: 0x41, pitch: 0, abs: false }], pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 }, ...more });
/** a song whose voices play these rows, a pattern of `len` rows each, in one scene that goes round */
function song(voices: (Record<number, string> | null)[], len = 16, more: Partial<TrkSong> = {}): TrkSong {
  const rows = voices.filter(v => v !== null), patterns = rows.map(v => { const p = newPattern(len); for (const [k, t] of Object.entries(v)) p.rows[+k] = rowOf(t); return p; });
  return tidySong({ ...newSong(), speed: [6, 6], instruments: [plain()], patterns, scenes: [{ name: '', rows: len, cells: [0, 1, 2, 3].map(k => (voices[k] ? { pattern: rows.indexOf(voices[k]!), transpose: 0 } : null)) }], ...more });
}
const withMoves = (s: TrkSong, pattern: number, m: TrkMoves): TrkSong => ({ ...s, patterns: s.patterns.map((p, i) => (i === pattern ? { ...p, moves: m } : p)) });
const freq = (e: TrkEngine, v = 0): number => e.regs[(v / 3) | 0][(v % 3) * 7] | (e.regs[(v / 3) | 0][(v % 3) * 7 + 1] << 8);
const semitones = (f: number): number => 12 * Math.log2(f / F[0]);
const turn = (e: TrkEngine, t: Partial<TrkTurned>): void => { e.knobs = { ...NOT_TURNED, ...e.knobs, ...t }; };
/** what is moved at a row of a pattern (null: nothing) */
const at = (s: TrkSong, pattern: number, k: TrkMoveKind, row: number): number | null => { const x = trkMoveAt(s.patterns[pattern].moves?.[k], Math.round(row * R)); return x && trkMoveValue(x, Math.round(row * R)); };
const text = (s: TrkSong, pattern = 0) => { const m = s.patterns[pattern].moves; return m ? trkMovesText(m) : undefined; };

/** A song played with a hand on the controls, as the app does it: what is turned is written in it as it plays, some frames
 *  later, and what the hand is thought to be gone from is let go. */
function recorded(s: TrkSong, frames: number, hand: (f: number, e: TrkEngine, r: TrkMoveRecorder) => void, stays: TrkMoveKind[] = [], start: (e: TrkEngine) => void = e => e.play()) {
  const e = new TrkEngine(s), let_ = new Set(stays), gone: [number, TrkMoveKind][] = [], heard: Uint8Array[][] = [], given: TrkMoved[][] = [];
  let now = s;
  start(e); e.turning = [];
  const r = new TrkMoveRecorder();
  const write = (over = false) => {
    const x = r.take(over);
    if (x.length) given.push(x);
    for (const m of x) now = trkWriteMove(now, m.pattern, m.kind, m.from, m.to, m.move);
    e.setSong(now);
  };
  for (let f = 0; f < frames; f++) {
    hand(f, e, r); e.tick();
    heard.push(e.regs.map(x => x.slice()));
    for (const k of r.frame(e.turning.splice(0).filter(x => x.pattern >= 0), e.inHand(), let_)) { e.letGoOf(k); gone.push([f, k]); }
    if (f % 5 === 4) write();
  }
  write(true);
  return { song: now, heard, gone, given };
}
/** the registers of a song after each frame, with nobody at the controls */
function played(s: TrkSong, frames: number, start: (e: TrkEngine) => void = e => e.play()): Uint8Array[][] {
  const e = new TrkEngine(s); start(e);
  return Array.from({ length: frames }, () => { e.tick(); return e.regs.map(x => x.slice()); });
}
const pitchOf = (r: Uint8Array[], v = 0): number => semitones(r[(v / 3) | 0][(v % 3) * 7] | (r[(v / 3) | 0][(v % 3) * 7 + 1] << 8));

describe('what the hand turns while a song plays', () => {
  it('is written where it was heard, and is heard again', () => {
    // a wheel to and fro over one round of the song, held for a while in the middle of it
    const wheel = (f: number) => (f < 40 || f > 330 ? 0 : f > 120 && f < 170 ? 2 : 2 * Math.sin((f - 40) / 11));
    const s = song([{ 0: 'C-4 01 ...', 20: 'E-4 .. ...', 40: 'G-3 .. ...' }], 64), x = recorded(s, 384, (f, e) => turn(e, { bend: wheel(f), who: 1 })), again = played(x.song, 384);
    let most = 0;
    for (let f = 0; f < 384; f++) most = Math.max(most, Math.abs(pitchOf(x.heard[f]) - pitchOf(again[f])));
    // (a little beside where it moves the fastest, and just there where it was held)
    expect(most).toBeLessThan(0.09);
    for (let f = 125; f < 168; f++) expect(Math.abs(pitchOf(x.heard[f]) - pitchOf(again[f]))).toBeLessThan(0.01);
    // nothing of it where the wheel was at rest, and few points where it was not
    expect([0, 6, 57, 63].map(r => at(x.song, 0, 'bend', r))).toEqual([null, null, null, null]);
    expect(x.song.patterns[0].moves!.bend!.flatMap(m => m.points).length).toBeLessThan(70);
    expect(x.gone).toEqual([]);
  });

  it('is so for each thing that can be turned', () => {
    const s = song([{ 0: 'C-4 01 ...' }, { 0: 'E-4 01 ...' }], 32, { instruments: [plain({ filter: { use: 'own', mode: 1, resonance: 5, cutoff: { points: [{ t: 0, v: 900 }], loop: -1 } } })] });
    const wave = (f: number, by: number) => (f < 20 || f > 150 ? 0 : by * Math.sin((f - 20) / 17));
    const cut = (r: Uint8Array[]) => (r[0][0x16] << 3) | r[0][0x15], wide = (r: Uint8Array[], v = 1) => (r[0][v * 7 + 3] << 8) | r[0][v * 7 + 2];
    const both = (hand: (f: number) => Partial<TrkTurned>) => { const x = recorded(s, 192, (f, e) => { e.filterTo = 1; turn(e, { ...hand(f), who: 2 }); }); return x.heard.map((r, f) => [r, played(x.song, 192)[f]] as const); };
    for (const [a, b] of both(f => ({ pulse: Math.round(wave(f, 1500)) }))) expect(Math.abs(wide(a) - wide(b))).toBeLessThan(50);
    for (const [a, b] of both(f => ({ cutoff: Math.round(wave(f, 700)) }))) expect(Math.abs(cut(a) - cut(b))).toBeLessThan(25);
    for (const [a, b] of both(f => ({ resonance: Math.round(wave(f, 9)) }))) expect(Math.abs((a[0][0x17] >> 4) - (b[0][0x17] >> 4))).toBeLessThan(2);
    // a vibrato, which has a swing of its own in the song: as wide, and as fast
    const v = recorded(s, 192, (f, e) => turn(e, { vibrato: f < 20 || f > 150 ? 0 : 0.5, who: 2 })), again = played(v.song, 192), far = (r: Uint8Array[][]) => Math.max(...r.slice(30, 140).map(x => pitchOf(x, 1))) - Math.min(...r.slice(30, 140).map(x => pitchOf(x, 1)));
    expect(far(v.heard)).toBeCloseTo(1, 1); expect(far(again)).toBeCloseTo(1, 1);
    // (row 3 begins in frame 20: two frames before the first row, and six for each)
    expect(text(v.song, 1)).toEqual({ vibrato: ['3:16 24.6667:16 24.8333:0'] });
    // the filter held: cutoff, resonance, what it lets through and for which voices
    const h = recorded(s, 192, (f, e) => { e.sweep = f < 30 || f > 100 ? null : { cutoff: f * 15, resonance: f >> 3, mode: 4, voices: 5 }; });
    const h2 = played(h.song, 192);
    h.heard.forEach((a, f) => { expect(Math.abs(cut(a) - cut(h2[f]))).toBeLessThan(25); expect(a[0][0x18]).toBe(h2[f][0][0x18]); expect(a[0][0x17] & 15).toBe(h2[f][0][0x17] & 15); expect(Math.abs((a[0][0x17] >> 4) - (h2[f][0][0x17] >> 4))).toBeLessThan(2); });
    expect(h.song.patterns[0].moves!.filter).toHaveLength(1);
  });

  it('begins as a control is moved: one that was left turned before writes nothing', () => {
    const s = song([{ 0: 'C-4 01 ...' }], 16), x = recorded(s, 96, (f, e) => { if (f === 50) turn(e, { bend: 1 }); }, ['bend'], e => { turn(e, { bend: 3, who: 1 }); e.tick(); e.play(); });
    expect(x.song.patterns[0].moves!.bend!.map(m => m.points)).toEqual([[{ t: 8 * R, v: 32 }, { t: 94 * R / 6, v: 32 }]]);
  });

  it('is written on where a knob is left, to the end of the pattern, and is let go of there', () => {
    // up over a second from the fourth row, and left there
    const s = song([{ 0: 'C-4 01 ...' }], 32), up = (f: number) => Math.max(0, Math.min(20, Math.floor((f - 27) / 2.5))) * 40;
    const x = recorded(s, 500, (f, e) => { if (f < 100) turn(e, { pulse: up(f), who: 1 }); }, ['pulse']);
    // (two frames before the first row, and then six for each)
    expect(x.gone).toEqual([[2 + 32 * 6, 'pulse']]);
    expect([0, 3.9, 20, 31.9].map(r => at(x.song, 0, 'pulse', r))).toEqual([null, null, 800, 800]);
    expect(x.song.patterns[0].moves!.pulse).toHaveLength(1);
    // the second round is as the first one was
    expect(x.heard.slice(2 + 192 + 6, 2 + 384).map(r => Math.abs(((r[0][3] << 8) | r[0][2]) - ((x.heard[x.heard.indexOf(r) - 192][0][3] << 8) | x.heard[x.heard.indexOf(r) - 192][0][2])) < 50).every(Boolean)).toBe(true);
  });

  it('is not written over by a knob nobody holds: where the hand began before, and in a pattern that is short', () => {
    // from the last quarter of the pattern over its end into the first, and left there: on to where it began
    const s = song([{ 0: 'C-4 01 ...' }], 32), x = recorded(s, 600, (f, e) => { if (f >= 150 && f < 240) turn(e, { pulse: (f - 149) * 10, who: 1 }); }, ['pulse']);
    const from = (150 - 2) / 6;
    expect(x.gone).toEqual([[150 + 192, 'pulse']]);
    expect(at(x.song, 0, 'pulse', from)).toBe(10); expect(at(x.song, 0, 'pulse', from - 0.2)).toBe(900); expect(at(x.song, 0, 'pulse', 12)).toBe(900); expect(at(x.song, 0, 'pulse', 31.9)).toBeGreaterThan(400);
    // a pattern of four rows, gone round many times while the knob was turned and twice before a second had passed
    const short = song([{ 0: 'C-4 01 ...' }], 4), y = recorded(short, 300, (f, e) => { if (f >= 30 && f < 90) turn(e, { pulse: (f - 29) * 10, who: 1 }); }, ['pulse']);
    expect(y.gone).toEqual([[89 + 50, 'pulse']]);
    // (what is there is the last round of it: 24 frames, up to where the hand was still)
    const all = Array.from({ length: 24 }, (_, i) => at(y.song, 0, 'pulse', i / 6)!);
    expect(Math.abs(Math.max(...all) - 600)).toBeLessThan(13); expect(Math.min(...all)).toBeGreaterThanOrEqual(600 - 24 * 10 - 20);
    // a hand that goes on within the second has never been gone
    const z = recorded(s, 420, (f, e) => { if (f >= 20 && f < 400) turn(e, { pulse: Math.floor((f - 19) / 40) * 40 + 40, who: 1 }); }, ['pulse']);
    expect(z.gone).toEqual([]);
  });

  it('goes on in the patterns that come, and back in the first one the song has what was done there', () => {
    const cell = (pattern: number) => [{ pattern, transpose: 0 }, null, null, null];
    const s = song([{ 0: 'C-4 01 ...' }], 16, { patterns: [0, 1].map(() => { const p = newPattern(16); p.rows[0] = rowOf('C-4 01 ...'); return p; }), scenes: [0, 1].map(k => ({ name: '', rows: 16, cells: cell(k) })) });
    const x = recorded(s, 400, (f, e) => { if (f >= 20 && f < 60) turn(e, { pulse: (f - 19) * 20, who: 1 }); }, ['pulse']);
    expect(x.gone).toEqual([[2 + 192, 'pulse']]);
    expect([1, 15.9].map(r => at(x.song, 0, 'pulse', r))).toEqual([null, 800]); expect([0, 8, 15.9].map(r => at(x.song, 1, 'pulse', r))).toEqual([800, 800, 800]);
  });

  it('does not go over what the next pattern has of its own, but is written over what was under the hand', () => {
    const cell = (pattern: number) => [{ pattern, transpose: 0 }, null, null, null], own = moves({ pulse: ['4:100 8:300 16:300'] }, 16);
    const s = song([{ 0: 'C-4 01 ...' }], 16, { loop: -1, patterns: [0, 1].map(() => { const p = newPattern(16); p.rows[0] = rowOf('C-4 01 ...'); return { ...p, moves: own }; }), scenes: [0, 1].map(k => ({ name: '', rows: 16, cells: cell(k) })) });
    // turned in the first pattern, and left there: over what that had, to its end, and on in the next to where that has something
    const x = recorded(s, 190, (f, e) => { if (f >= 10 && f < 20) turn(e, { pulse: (f - 9) * 80, who: 1 }); }, ['pulse']);
    expect([1, 4, 6, 15.9].map(r => at(x.song, 0, 'pulse', r))).toEqual([null, 800, 800, 800]); expect([0, 3.9, 4, 8, 15.9].map(r => at(x.song, 1, 'pulse', r))).toEqual([800, 800, 100, 300, 300]);
    expect(x.gone).toEqual([[2 + 20 * 6, 'pulse']]);
    // (moved again there, it is written from there)
    const y = recorded(s, 190, (f, e) => { if ((f >= 10 && f < 20) || f === 100) turn(e, { pulse: f === 100 ? 640 : (f - 9) * 80, who: 1 }); }, ['pulse']);
    expect(y.gone).toEqual([]); expect([0, 0.5, 15].map(r => at(y.song, 1, 'pulse', r))).toEqual([800, 640, 640]);
  });

  it('has the numbers the patterns have now', () => {
    const s = song([{ 0: 'C-4 01 ...' }], 16), e = new TrkEngine(s), r = new TrkMoveRecorder();
    e.play(); e.turning = [];
    const frames = (n: number, bend: number) => { for (let i = 0; i < n; i++) { turn(e, { bend: bend + i / 40, who: 1 }); e.tick(); r.frame(e.turning!.splice(0).filter(x => x.pattern >= 0), e.inHand()); } };
    frames(20, 1); const [a] = r.take(); frames(5, 1.5);
    r.renumbered(k => k + 3); const [b] = r.take();
    // (all of it once more: what was given before went to a pattern with another number)
    expect([a.pattern, b.pattern, b.from, b.hold]).toEqual([0, 3, a.from, a.hold]); expect(b.to).toBeGreaterThan(a.to);
    r.renumbered(() => -1); expect(r.take(true)).toEqual([]);
  });

  it('is over as a wheel is back in its middle, and what the pattern had comes on when it is heard again', () => {
    const s = withMoves(song([{ 0: 'C-4 01 ...' }], 32), 0, moves({ bend: ['0:-60 32:90'] }, 32));
    // (let go of in the middle of a row, and as the pattern begins anew: then the wheel is in its middle there alone)
    for (const off of [100, 2 + 192 - 1, 2 + 192]) {
      const x = recorded(s, 300, (f, e) => turn(e, { bend: f >= 60 && f < off ? 1.5 + Math.sin(f / 9) : 0, who: 1 })), again = played(x.song, 300), round = off > 190 ? 192 : 0;
      for (let f = 30; f < 192; f++) expect(Math.abs(pitchOf(x.heard[f + (f < 40 ? round : 0)]) - pitchOf(again[f])), `${off}: frame ${f}`).toBeLessThan(3 / 32);
      for (let f = 194; f < 200; f++) expect(Math.abs(pitchOf(x.heard[f]) - pitchOf(again[f])), `${off}: frame ${f}`).toBeLessThan(3 / 32);
    }
  });
  it('stays within what the control can be, however quickly it is turned to its end', () => {
    // (down to nothing and up again: a line that is a little beside that would go under it)
    const s = song([{ 0: 'C-4 01 ...' }], 16), v = (f: number) => Math.max(0, Math.min(2047, f < 30 ? 1000 - 40 * f : 70 * (f - 34))), r = (f: number) => Math.max(0, Math.min(15, Math.round(7 + 9 * Math.sin(f / 7))));
    const x = recorded(s, 96, (f, e) => { e.sweep = f < 90 ? { cutoff: v(f), resonance: r(f), mode: 1, voices: 7 } : null; turn(e, { vibrato: Math.max(0, 1 - f / 20) + Math.max(0, (f - 40) / 15), who: 1 }); });
    const all = x.given.flat().flatMap(m => (m.move ? m.move.points.map(p => ({ ...p, kind: m.kind })) : []));
    expect(all.length).toBeGreaterThan(50);
    for (const p of all) { const [lo, hi] = TRK_MOVE_ENDS[p.kind]; expect(p.v).toBeGreaterThanOrEqual(lo); expect(p.v).toBeLessThanOrEqual(hi); if (p.r !== undefined) { expect(p.r).toBeGreaterThanOrEqual(0); expect(p.r).toBeLessThanOrEqual(15); } }
  });
  it('is held for as long as the hand has it, where it goes back by itself', () => {
    const s = song([{ 0: 'C-4 01 ...' }], 8), x = recorded(s, 300, (f, e) => turn(e, { bend: f >= 20 && f < 280 ? 1 : 0, who: 1 }));
    expect(x.gone).toEqual([]); expect(Array.from({ length: 8 }, (_, r) => at(x.song, 0, 'bend', r))).toEqual(Array(8).fill(32));
  });

  it('is one hold from when the control is taken till it is let go of, to be undone as one', () => {
    const s = song([{ 0: 'C-4 01 ...' }], 64), x = recorded(s, 300, (f, e) => turn(e, { bend: (f > 20 && f < 50) || (f > 200 && f < 240) ? Math.sin(f / 5) : 0, who: 1 }));
    expect(x.given.length).toBeGreaterThan(8); expect(new Set(x.given.flat().map(m => m.hold)).size).toBe(2);
    // (two things that are turned at a time are two, and each has a number no other has, also from another recorder)
    const y = recorded(s, 100, (f, e) => turn(e, f > 20 && f < 60 ? { bend: f / 60, pulse: f * 9, who: 1 } : { bend: 0, pulse: 0 })), of = (k: TrkMoveKind) => [...new Set(y.given.flat().filter(m => m.kind === k).map(m => m.hold))];
    expect([of('bend').length, of('pulse').length]).toEqual([1, 1]); expect(new Set([...x.given.flat().map(m => m.hold), ...of('bend'), ...of('pulse')]).size).toBe(4);
  });
});

describe('what is undone, or written over by something else', () => {
  const s = song([{ 0: 'C-4 01 ...' }], 64), stay = new Set<TrkMoveKind>(['pulse', 'filter']);
  /** a recorder with a hand on the controls, a frame at a time */
  function live(who = 1) {
    const e = new TrkEngine(s), r = new TrkMoveRecorder();
    e.play(); e.turning = [];
    const go = (n: number, t: Partial<TrkTurned> = {}) => { for (let i = 0; i < n; i++) { turn(e, { who, ...t }); e.tick(); r.frame(e.turning!.splice(0).filter(x => x.pattern >= 0), e.inHand(), stay); } };
    return { e, r, go };
  }
  it('is not given again, and the thing is told of till the hand has let go of it', () => {
    const { r, go } = live();
    go(10); go(10, { pulse: 300 }); const [a] = r.take(); go(4, { pulse: 500 });
    r.drop([a.hold]); expect(r.dropped).toEqual(['pulse']); expect(r.take()).toEqual([]);
    // (nor what is turned on, for as long as it has not been let go of)
    go(20, { pulse: 700 }); expect(r.take()).toEqual([]); expect(r.dropped).toEqual(['pulse']);
    go(9, { pulse: 0 }); expect(r.dropped).toEqual([]); go(10, { pulse: 200 }); const [b] = r.take();
    expect(b.hold).not.toBe(a.hold); expect(b.move!.points[0].v).toBe(200); expect(r.dropped).toEqual([]);
  });
  it('is of that thing alone, and of nothing that the hand did before', () => {
    const { r, go } = live();
    go(5); go(10, { pulse: 300 }); const [a] = r.take(); go(9, { pulse: 0 }); go(10, { pulse: 200, bend: 1 }); r.drop([a.hold]);
    expect(r.dropped).toEqual([]); expect(r.take().map(m => m.kind).sort()).toEqual(['bend', 'pulse']);
  });
  it('is a note with all that it is bent by; what the hand has turned does not go on after it', () => {
    const { e, r, go } = live();
    go(5); r.note(0, 0, R, e.count); e.noteOn(0, 60, 1); go(12, { bend: 1 }); const x = r.take(), [n] = x;
    // (from the frame it was turned in, not from the note's own hold: that is another one)
    expect(new Set(x.map(m => m.hold)).size).toBe(1); r.drop([n.hold]); expect(r.dropped).toEqual(['bend']); go(10, { bend: 1.5 }); e.noteOff(0); go(30, { bend: 1.5 }); expect(r.take(true)).toEqual([]);
  });
  it('is not what was written before a note that is undone', () => {
    const { e, r, go } = live();
    go(5); go(10, { bend: 1 }); const [a] = r.take(); r.note(0, 0, 3 * R, e.count); e.noteOn(0, 60, 1); go(30, { bend: 1 }); const n = r.take().find(m => m.hold !== a.hold)!;
    expect(n.from).toBe(3 * R); r.drop([n.hold]); expect(r.dropped).toEqual([]); e.noteOff(0); go(30, { bend: 1 }); expect([...new Set(r.take(true).map(m => m.hold))]).toEqual([a.hold]);
  });
});

describe('what goes on where a knob was left', () => {
  it('is given now and then, so that the pattern has all that was heard', () => {
    const s = song([{ 0: 'C-4 01 ...' }], 64), e = new TrkEngine(s), r = new TrkMoveRecorder(), to: number[] = [];
    e.play(); e.turning = [];
    for (let f = 0; f < 200; f++) { turn(e, { pulse: f < 10 ? 0 : 400, who: 1 }); e.tick(); r.frame(e.turning.splice(0).filter(x => x.pattern >= 0), e.inHand(), new Set(['pulse'])); to.push(...r.take().map(m => m.to * 6 / R)); }
    expect(to.length).toBeGreaterThan(5); expect(to.length).toBeLessThan(12); expect(200 - 2 - to[to.length - 1]).toBeLessThan(25);
    expect(new Set(to).size).toBe(to.length);
  });
});

describe('a note played by hand', () => {
  const s = song([{ 0: 'C-4 01 ...' }], 16);
  /** a key at a frame, let go some frames later, and a wheel, as they are written: the note on the row it is nearest to */
  const key = (from: number, to: number, bend: (f: number) => number) => recorded(s, 98, (f, e, r) => {
    if (f === from) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, p.row === e.place(0)?.row ? 0 : e.count); e.noteOn(0, 61, 1); }
    if (f === to) e.noteOff(0, 61);
    turn(e, { bend: bend(f) });
  });
  it('is bent from its row on, however late or early the key was', () => {
    // (the row 4 begins in frame 26; two frames late, and two early)
    for (const from of [26, 28, 24]) {
      const x = key(from, 60, f => (f < 40 ? -2 : f < 50 ? -2 + (f - 40) / 5 : 0));
      expect(at(x.song, 0, 'bend', 4), `${from}`).toBe(-64); expect(at(x.song, 0, 'bend', 3.99), `${from}`).toBeNull(); expect(at(x.song, 0, 'bend', 6)).toBe(-64); expect(at(x.song, 0, 'bend', 9)).toBeNull();
    }
    // a wheel that is moved later in the note is where it was, a frame at a time
    const x = key(26, 60, f => (f >= 40 && f < 50 ? 1 : 0));
    expect([4, 6.3, 6.4, 7.8, 8].map(r => at(x.song, 0, 'bend', r))).toEqual([null, null, 32, 32, null]);
  });
  it('has what was turned before it, and is not let go of however still that is', () => {
    // a knob left turned from before, that turns the notes that are played: each round of the pattern has a new one
    const x = recorded(s, 300, (f, e, r) => {
      if (!f) turn(e, { pulse: 700 });
      if (f % 96 === 26) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, 0); e.noteOn(0, 61, 1); }
      if (f % 96 === 40) e.noteOff(0, 61);
    }, ['pulse'], e => { turn(e, { pulse: 700 }); e.play(); });
    // (as long as each is heard: let go of at row 6 or so, and a row more)
    expect(x.gone).toEqual([]); expect([0, 3.9, 4, 7, 8, 15.9].map(r => at(x.song, 0, 'pulse', r))).toEqual([null, null, 700, 700, null, null]);
  });
  it('is written soon after the key, also with a wheel that is held still from before, and a key that comes late in the row', () => {
    for (const late of [0, 1, 2]) {
      const x = recorded(s, 60, (f, e, r) => { if (f === 26 + late) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, 0); e.noteOn(0, 61, 1); } }, [], e => { turn(e, { bend: 1 }); e.play(); });
      // (given every fifth frame, the first time with no more than those)
      expect(x.given[0].map(m => [m.kind, m.from / R]), `${late}`).toEqual([['bend', 4]]); expect(x.given[0][0].to / R).toBeLessThan(5.01);
    }
  });
  it('is over as nothing is heard of it: a knob left turned is not written on by it into the round that comes', () => {
    // a key at row 4 of a pattern with no notes, let go at row 6, and a knob turned under it
    const none = song([{}], 16), turned = (who: number, sr: number, more: (f: number, e: TrkEngine, r: TrkMoveRecorder) => void = () => {}) => recorded({ ...none, instruments: [plain({ sr })] }, 290, (f, e, r) => {
      if (f === 26) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, 0); e.noteOn(0, 61, 1); }
      if (f === 38) e.noteOff(0, 61);
      if (f >= 28 && f < 34) turn(e, { pulse: (f - 27) * 100, who }); more(f, e, r);
    }, ['pulse']);
    const one = [{ from: 4, to: 16 }], alone = [{ from: 4, to: (38 + 7 - 2) / 6 }], where = (x: { song: TrkSong }) => x.song.patterns[0].moves!.pulse!.map(m => ({ from: m.points[0].t / R, to: m.points[m.points.length - 1].t / R }));
    // (one that turns all of the voice is let go of there; one that turns only what is played stays, for the next note)
    const all = turned(1, 0xf0), mine = turned(0, 0xf0); expect(where(all)).toEqual(one); expect(all.gone).toEqual([[2 + 96, 'pulse']]); expect(where(mine)).toEqual(alone); expect(mine.gone).toEqual([]);
    const next = turned(0, 0xf0, (f, e, r) => { if (f === 26 + 96 * 2) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, 0); e.noteOn(0, 63, 1); } }); expect(where(next)).toEqual(one); expect(at(next.song, 0, 'pulse', 4)).toBe(600);
    // one that dies away for a second and a half is heard into the round after its own, and is written there
    const long = turned(1, 0xfa), died = 38 + 88 + 6;
    expect(where(long)).toEqual([{ from: 0, to: 16 }]); expect([4, 4.5, 15].map(r => at(long.song, 0, 'pulse', r))).toEqual([600, 600, 600]); expect(long.gone).toEqual([[died, 'pulse']]);
  });
  it('goes on from the note before it without a gap, however early or late it was', () => {
    // two keys that follow on one another, bent all the time: the second a frame or two beside its row (8, which begins in frame 50)
    for (const second of [48, 49, 50, 51, 52]) {
      const x = recorded(s, 98, (f, e, r) => {
        const key = (note: number) => { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, p.row === e.place(0)?.row ? 0 : e.count); e.noteOn(0, note, 1); };
        if (f === 26) key(61); if (f === second) key(63); if (f === 74) e.noteOff(0);
        turn(e, { bend: f < 26 ? 0 : f < 80 ? 2 : 0 });
      });
      expect(at(x.song, 0, 'bend', 8), `${second}`).toBe(64); expect(Array.from({ length: 49 }, (_, i) => at(x.song, 0, 'bend', 4 + i / 6)), `${second}`).toEqual(Array(49).fill(64)); expect(at(x.song, 0, 'bend', 3.9)).toBeNull();
      // (each is a hold of its own, and the pattern has one line)
      expect(new Set(x.given.flat().map(m => m.hold)).size).toBe(2); expect(x.song.patterns[0].moves!.bend).toHaveLength(1);
    }
  });
  it('that is not written has nothing written of it: what the pattern moves there stays, and what is turned is not in it', () => {
    // a key that was down before the recording began, one that belongs to no pattern, and a wheel
    const old = withMoves(s, 0, moves({ bend: ['0:64 16:64'], vibrato: ['0:20 16:20'] }));
    for (const told of [false, true]) {
      const e = new TrkEngine(old), r = new TrkMoveRecorder();
      e.play(); e.turning = []; while (e.rowNow < 3) e.tick(); e.turning = [];
      if (told) r.note(0, -1); e.noteOn(0, 61, 1);
      const all: TrkMoved[] = [];
      for (let f = 0; f < 60; f++) { if (f === 30) e.noteOff(0); turn(e, { bend: f > 10 && f < 25 ? 1 : 0 }); e.tick(); r.frame(e.turning.splice(0).filter(x => x.pattern >= 0), e.inHand()); all.push(...r.take()); }
      expect([...all, ...r.take(true)]).toEqual([]);
    }
  });
  it('is not bent by what the pattern has there, and what it has is gone under it', () => {
    const old = withMoves(s, 0, moves({ bend: ['0:64 16:64'], pulse: ['0:300 16:300'] }));
    const x = recorded(old, 98, (f, e, r) => {
      if (f === 27) { const p = e.nearest(0, true)!; r.note(0, p.pattern, p.row * R, 0); e.noteOn(0, 61, 1); }
      if (f === 50) e.noteOff(0, 61);
    });
    expect(pitchOf(x.heard[20])).toBeCloseTo(48 + 2, 1); expect(pitchOf(x.heard[35])).toBeCloseTo(60, 1);
    // (as far as it is heard; the pulse width is the sound's, and stays)
    expect(text(x.song)).toEqual({ bend: ['0:64 4:64', '9.1667:64 16:64'], pulse: ['0:300 16:300'] });
  });
});

describe('the filter by hand', () => {
  const rows = () => ({ 0: 'C-4 01 ...' }), filter = { cutoff: 700, resonance: 3, mode: 1, voices: 63 };
  const held = (s: TrkSong, to: number) => recorded(s, 98, (f, e) => { e.filterTo = to; e.sweep = f >= 20 && f < 50 ? { ...filter, cutoff: 700 + f } : null; }).song;
  it('is written in the pattern of the voice that is played, or the first that has one', () => {
    const s = song([null, rows(), rows()]);
    expect(held(s, 2).patterns.map(p => !!p.moves?.filter)).toEqual([false, true]); expect(held(s, 0).patterns.map(p => !!p.moves?.filter)).toEqual([true, false]);
    // on two SIDs each has its own
    const cell = (pattern: number) => ({ pattern, transpose: 0 }), two = song([rows(), rows()], 16, { sids: 2, scenes: [{ name: '', rows: 16, cells: [cell(0), null, null, null, null, cell(1), null] }] });
    expect(held(two, 0).patterns.map(p => !!p.moves?.filter)).toEqual([true, true]);
  });
  it('is over what a later voice has there, for that is the one that would be heard', () => {
    const s = withMoves(song([rows(), rows(), rows()]), 2, moves({ filter: ['mode=2 voices=4 0:100/1 16:100/1'], cutoff: ['mode=1 voices=63 0:5 16:5'] })), x = held(s, 1);
    expect(at(x, 1, 'filter', 4)).toBeGreaterThan(700); expect(text(x, 2)).toEqual({ filter: ['mode=2 voices=4 0:100/1 3:100/1', 'mode=2 voices=4 8:100/1 16:100/1'], cutoff: ['mode=1 voices=63 0:5 16:5'] });
  });
  it('is in a pattern that two voices play, once', () => {
    const cell = (pattern: number) => ({ pattern, transpose: 0 }), s = song([rows()], 16, { scenes: [{ name: '', rows: 16, cells: [cell(0), cell(0), cell(0), null] }] });
    for (const to of [0, 1, 2]) { const x = held(s, to); expect(at(x, 0, 'filter', 5), `${to}`).toBeGreaterThan(700); expect(at(x, 0, 'filter', 9), `${to}`).toBeNull(); }
    // (also over one that it had)
    const old = withMoves(s, 0, moves({ filter: ['mode=2 voices=4 0:100/1 16:100/1'] })); expect(at(held(old, 0), 0, 'filter', 5)).toBeGreaterThan(700); expect(at(held(old, 0), 0, 'filter', 9)).toBe(100);
  });
  it('is all there when the voice that is played has a pattern that goes round: it goes with a longer one', () => {
    const cell = (pattern: number) => ({ pattern, transpose: 0 }), short = { ...newPattern(16), rows: newPattern(16).rows.map((r, i) => (i ? r : rowOf('C-4 01 ...'))) }, s = song([rows()], 64, { patterns: [short, { ...newPattern(64) }, { ...newPattern(64) }], scenes: [{ name: '', rows: 64, cells: [cell(0), cell(1), cell(2), null] }, { name: '', rows: 16, cells: [cell(0), cell(1), null, null] }] });
    const sweep = (to: number, scene = 0) => { const x = recorded(s, 2 + 64 * 6, (f, e) => { e.filterTo = to; e.sweep = f >= 20 && f < 370 ? { ...filter, cutoff: 5 * f } : null; }, [], e => e.play(scene, 0, true)); return x; };
    for (const [to, own] of [[0, 1], [1, 1], [2, 2]]) {
      const x = sweep(to), again = played(x.song, 2 + 64 * 6);
      expect(x.song.patterns.map(p => !!p.moves?.filter), `${to}`).toEqual([0, 1, 2].map(k => k === own));
      x.heard.forEach((r, f) => expect(Math.abs(((r[0][0x16] << 3) | r[0][0x15]) - ((again[f][0][0x16] << 3) | again[f][0][0x15])), `frame ${f}`).toBeLessThan(25));
    }
    // (in a scene that is no longer than the short one there is room in it)
    expect(sweep(0, 1).song.patterns.map(p => !!p.moves?.filter)).toEqual([true, false, false]);
  });
  it('is not heard where it goes through no voice: what the pattern has of it there is gone, as it was under the hand', () => {
    const s = withMoves(song([rows()]), 0, moves({ filter: ['mode=1 voices=7 0:300/5 16:300/5'] })), x = recorded(s, 98, (f, e) => { e.sweep = f >= 20 && f < 50 ? { ...filter, voices: 0 } : null; }), again = played(x.song, 98);
    x.heard.forEach((r, f) => { expect([r[0][0x17] & 15, r[0][0x18]], `frame ${f}`).toEqual([again[f][0][0x17] & 15, again[f][0][0x18]]); });
  });
  it('stays in one pattern however the cursor goes, until it is let go', () => {
    const s = song([rows(), rows()]), x = recorded(s, 98, (f, e) => { e.filterTo = f < 30 ? 0 : 1; e.sweep = (f >= 20 && f < 50) || f > 70 ? { ...filter, cutoff: 700 + f } : null; }).song;
    expect([4, 7.5, 13].map(r => at(x, 0, 'filter', r) !== null)).toEqual([true, true, false]); expect([4, 7.5, 13].map(r => at(x, 1, 'filter', r) !== null)).toEqual([false, false, true]);
  });
});
