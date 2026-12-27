/* The movements of a SidTracker pattern (what the wheels and the knobs did) in the 6510 player and in a .sid that is read
 * back (spec 10.10): the registers held against the engine's, as tracker-6510.test.ts does it.
 * TRK_SONGS=500 TRK_SEED=1000 tries that many random songs from that seed on. */
import { describe, expect, it } from 'vitest';
import { trkFromSid } from '../src/tracker/decode-sid';
import { trkDemoSong } from '../src/tracker/demo-song';
import { TrkEngine } from '../src/tracker/engine';
import { trkFramePlaces, trkLaneFrames, trkMovesOfFrames, trkMoveStream, trkReadStream, trkSongTimes } from '../src/tracker/export-moves';
import { TRK_PLAYER_MOVES, trkCompile } from '../src/tracker/export-tables';
import { ROW_PARTS, TRK_MOVE_KINDS, trkFitPoints, trkReadMoves, trkTidyMoves, type TrkMoveKind, type TrkMoves } from '../src/tracker/moves';
import { trkBareCpu, trkExport, trkSidFile } from '../src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, tidySong, type TrkInstrument, type TrkSong } from '../src/tracker/song';
import { differs, randomMoves, randomSong, sample, unlike } from './tracker-random';

const ins = (more: Partial<TrkInstrument>): TrkInstrument => ({ ...newInstrument(), ...more });
const moves = (m: Partial<Record<TrkMoveKind, string[]>>, rows = 128): TrkMoves => trkTidyMoves(trkReadMoves(m), rows)!;
/** a song whose voices play these rows, a pattern each with its movements */
function song(voices: [Record<number, string>, Partial<Record<TrkMoveKind, string[]>>?][], more: Partial<TrkSong> = {}, len = 16): TrkSong {
  const patterns = voices.map(([v, m]) => { const p = newPattern(len); for (const [k, t] of Object.entries(v)) p.rows[+k] = rowOf(t); return m ? { ...p, moves: moves(m, len) } : p; });
  return tidySong({ ...newSong(), patterns, scenes: [{ name: '', rows: len, cells: [...[0, 1, 2].map(k => (patterns[k] ? { pattern: k, transpose: 0 } : null)), null] }], ...more });
}
/** both ways through the player: as it plays, and as it is read back */
function check(s: TrkSong, frames = 1500) {
  const x = trkExport(s), back = trkFromSid(trkSidFile(s));
  expect(differs(s, x, frames)).toBe(''); expect(back).not.toBeNull(); expect(unlike(s, back!, frames)).toBe('');
  return { ...x, back: back! };
}
const NOTES = { 0: 'A-4 01 ...', 5: 'C-3 .. ...', 8: '=== .. ...', 10: 'E-5 01 ...', 13: 'E-4 .. 340' };
/** a movement of each kind, with a corner between two frames, a leap, one that goes on from another and one of its own mode */
const EACH: Record<TrkMoveKind, string[]> = {
  bend: ['0:0 1.31:384 3:-64 3.4:-64', '3.4:17 9:1000 12:-1536 16:0'], vibrato: ['1:0 4:32 6.7:127', '9:3 16:64'], pulse: ['0:4095 2:-4095 8:0 8.3:700', '12:-300 16:-300'],
  filter: ['mode=1 voices=7 0:0/0 4:2047/15', 'mode=2 voices=1 4:2047/15 9.77:300/2', 'mode=5 voices=0 12:1000/8 16:1010/7'], cutoff: ['mode=1 voices=63 0:-2047 7:2047', 'mode=4 voices=2 9:-300 16:12'],
  resonance: ['mode=1 voices=7 2:-15 5:15', 'mode=2 voices=7 5:0 14:4'],
};

describe('the movements in the 6510 player', () => {
  it('are the engine\'s, each kind by itself and all at once, on every voice', () => {
    const filtered = ins({ pulse: { points: [{ t: 0, v: 0x400 }, { t: 90, v: 0xc00 }], loop: 0 }, vibrato: { speed: 3, depth: 4, delay: 6 }, filter: { use: 'own', mode: 1, resonance: 9, cutoff: { points: [{ t: 0, v: 200 }, { t: 60, v: 1700 }], loop: 0 } } });
    for (const m of [...TRK_MOVE_KINDS.map(k => ({ [k]: EACH[k] })), EACH, { bend: EACH.bend, vibrato: EACH.vibrato }, { filter: EACH.filter, resonance: EACH.resonance }]) for (const v of [0, 1, 2]) {
      const voices: Parameters<typeof song>[0] = [0, 1, 2].map(k => [NOTES, k === v ? m : undefined]);
      const x = check(song(voices, { speed: [6, 5], instruments: [v === 1 ? filtered : ins({ pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 }, tune: v ? 7 : 0 })] }), 700);
      expect(x.data[11]).toBe(TRK_PLAYER_MOVES); expect(x.source).toContain('moveFrames');
    }
    // (in all three voices, whose filter is that of the last)
    check(song([[NOTES, EACH], [NOTES, EACH], [NOTES, { ...EACH, filter: ['mode=4 voices=4 3:100/1 5:2000/2'] }]], { speed: [6, 5], instruments: [filtered] }), 700);
  });

  it('are so on two SIDs, whose filters each have what is for their own voices', () => {
    const cell = (pattern: number) => ({ pattern, transpose: 0 }), rows = { 0: 'A-4 01 ...' };
    for (const m of [{ filter: ['mode=1 voices=63 0:0/0 16:2047/15'] }, { cutoff: ['mode=1 voices=42 0:-2047 16:0'] }, EACH]) check(song([[rows, m], [rows], [rows]], { sids: 2, scenes: [{ name: '', rows: 16, cells: [cell(1), cell(0), null, cell(1), null, cell(0), null] }] }), 700);
  });

  it('are played anew where a pattern goes round, and as far as it goes where it is cut or changed', () => {
    const cell = (pattern: number, transpose = 0) => ({ pattern, transpose });
    const s = song([[NOTES, EACH], [NOTES, { bend: ['2:0 14:640'], cutoff: ['mode=1 voices=63 15:-900 16:-900'] }], [{ 0: 'C-2 01 ...' }]], {
      loop: 1, scenes: [{ name: 'A', rows: 40, cells: [cell(0), cell(1), cell(2), null] }, { name: 'B', rows: 7, cells: [cell(1), null, cell(0, 5), null] }, { name: 'C', rows: 33, cells: [cell(0, -5), cell(2), null, null] }],
    });
    const { back } = check(s, 120 * 6 + 900);
    expect(back.scenes.map(x => x.rows)).toEqual([40, 7, 33]); expect(back.loop).toBe(1); expect(back.patterns).toHaveLength(3);
  });

  it('go along with a tempo that changes, also from one round of the song to the next', () => {
    // (the song goes round in other tempos than it had first: six, nine and nine again)
    const s = song([[{ 0: 'A-4 01 ...', 7: 'C-5 .. ...' }, EACH], [{ 0: 'C-3 01 ...', 9: '--- .. F09' }]], { speed: [6, 6] });
    expect(trkSongTimes(s)).toEqual({ first: [], rounds: [[[...Array(9).fill(6), ...Array(7).fill(9)]], [Array(16).fill(9)]], back: 1 });
    const { back } = check(s, 16 * 9 * 5);
    // three rounds in the file are the song's pattern once, with what it has at the places of both tempos
    expect(back.patterns).toHaveLength(2); expect(trkCompile(s).moves).toHaveLength(3);
    // an odd number of rows and a swing: the same in every other round
    const odd = song([[{ 0: 'A-4 01 ...' }, { bend: ['0:0 5:960'] }]], { speed: [7, 4] }, 5);
    expect(trkSongTimes(odd)).toEqual({ first: [], rounds: [[[7, 4, 7, 4, 7]], [[4, 7, 4, 7, 4]]], back: 0 });
    check(odd, 1000);
    // and where nothing goes round, or the song goes round to its end only
    check(song([[NOTES, EACH]], { loop: -1, speed: [5, 8] }), 700);
    check(tidySong({ ...odd, scenes: [...odd.scenes, { name: '', rows: 5, cells: odd.scenes[0].cells }], loop: 1 }), 1000);
  });

  it('are heard from the frame a note begins in, over ties and glides, and with a step of its own pitch', () => {
    const steps = [{ frames: 2, wave: 0x81, pitch: 60, abs: true }, { frames: 1, wave: 0x41, pitch: 12, abs: false }, { frames: 3, wave: 0x41, pitch: 0, abs: false }];
    const bend = { points: [{ t: 0, v: -40 }, { t: 25, v: 300 }], loop: 0 };
    for (const one of [ins({ steps, stepLoop: 1 }), ins({ steps, stepLoop: 0, bend }), ins({ restart: 'legato', bend, tune: -11 }), ins({ restart: 'legato', tune: 5 })]) {
      const v = { 0: 'C-4 01 ...', 2: 'E-4 .. E05', 3: 'E-4 .. C02', 5: 'G-4 01 320', 6: '--- .. 140', 9: 'B-4 .. 300', 11: '=== .. ...', 12: 'C-7 01 340', 14: 'C-1 .. 3FF' };
      for (const m of [{ bend: ['0:0 16:1536'] }, { bend: ['0:-1536 16:-1536'] }, { vibrato: ['3:0 5:127 16:1'], bend: ['4:300 8:-7'] }]) check(song([[v, m], [{ ...v, 7: '--- .. 844' }, m]], { instruments: [one], speed: [5, 4] }), 500);
    }
  });

  it('are the filter where the song has none, as it lets most through, and where only a sample plays', () => {
    const plain = ins({ filter: { use: 'off', mode: 1, resonance: 0, cutoff: { points: [{ t: 0, v: 0 }], loop: -1 } } });
    for (const mode of [0, 1, 2, 4, 7]) check(song([[NOTES, { cutoff: [`mode=${mode} voices=5 0:-900 9:0 12:700`], resonance: [`mode=${mode} voices=2 6:3 16:15`] }]], { instruments: [plain] }), 300);
    // samples go through the volume in $d418, which has the filter's mode beside it
    check(song([[NOTES, { filter: ['mode=4 voices=1 0:100/0 16:2000/15'] }], [{ 0: 'C-4 01 ...', 8: 'C-4 01 ...' }]], { samples: [sample(80)], scenes: [{ name: '', rows: 16, cells: [{ pattern: 0, transpose: 0 }, null, null, { pattern: 1, transpose: 0 }] }] }), 300);
  });

  it('are not there, and take no room, in a song without them or where the pattern is never played', () => {
    const none = trkExport(song([[NOTES]])), unheard = trkExport(song([[NOTES], [NOTES, EACH]], { scenes: [{ name: '', rows: 16, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }] }));
    expect(none.data[11]).toBe(1); expect([...unheard.data]).toEqual([...none.data]);
    expect(none.source).not.toMatch(/\blane|stream|movement|moveNew/);
    // (one that lies after the rows that are played, too)
    const late = song([[NOTES, { bend: ['12:0 14:100'] }]], { scenes: [{ name: '', rows: 10, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }] });
    expect(trkCompile(late).moves).toHaveLength(0); expect(trkExport(late).data[11]).toBe(1); check(late, 200);
  });

  it('start again from a song that plays, whatever was in the memory before', () => {
    for (const k of [2, 5, 11, 23]) {
      const s = randomSong(k, false, true, true, true), x = trkExport(s), mem = new Uint8Array(0x10000).fill(0xaa); mem.set(x.data, x.load);
      const c = trkBareCpu(mem), e = new TrkEngine(s);
      c.call(x.init); for (let f = 0; f < 301; f++) c.call(x.play);
      c.call(x.init); e.play();
      for (let f = 0; f < 200; f++) { c.call(x.play); e.tick(); expect([...c.io.subarray(0x400, 0x418)], `song ${k}, frame ${f}`).toEqual([...e.regs[0].subarray(0, 24)]); }
      const out = [...c.mem.keys()].filter(a => (a < x.load || a > x.end) && c.mem[a] !== 0xaa && (a >> 8) !== 1);
      expect(out.filter(a => !(x.rsid && (a >> 1) === 0x18c))).toEqual([0xfb, 0xfc]);
    }
  });

  it('cost what is moved, not more: the time of a frame and the bytes', () => {
    const plain = trkDemoSong(), wave = (rows: number) => trkFitPoints('bend', Array.from({ length: rows * 6 }, (_, i) => ({ t: i * ROW_PARTS / 6, v: Math.round(60 * Math.sin(i / 9)) })), 2);
    const s = tidySong({ ...plain, patterns: plain.patterns.map((p, i) => (i === plain.scenes[0].cells[0]!.pattern ? { ...p, moves: { bend: [{ points: wave(p.rows.length) }] } } : p)) });
    const a = trkExport(plain), b = trkExport(s);
    // (the pitch is the dearest: it is worked out from the note's table in each frame that moves it)
    expect(b.rasterLines.worst).toBeLessThan(55); expect(b.rasterLines.mean).toBeLessThan(a.rasterLines.mean + 16);
    expect(b.codeSize - a.codeSize).toBeLessThan(800); expect(trkCompile(s).moves.reduce((n, m) => n + m.length, 0)).toBeLessThan(700);
  });

  const count = Number(process.env.TRK_SONGS ?? 60), first = Number(process.env.TRK_SEED ?? 1);
  it.each([[false, false], [true, false], [false, true], [true, true]])(`are so in ${count} random songs (with late notes and fine tuning: %s, with pitch curves: %s)`, (fine, bent) => {
    let moved = 0;
    for (let k = first; k < first + count; k++) {
      const s = randomSong(k, false, fine, bent, true), x = trkExport(s), back = trkFromSid(trkSidFile(s));
      if (x.data[11] === TRK_PLAYER_MOVES) moved++;
      expect(differs(s, x, 1500), `song ${k}`).toBe('');
      expect(back, `song ${k} read back`).not.toBeNull();
      expect(unlike(s, back!, 1500), `song ${k} read back`).toBe('');
    }
    expect(moved).toBeGreaterThan(count / 2);
  });
});

describe('the stream of a pattern\'s movements', () => {
  /** any numbers from 0 up to 1, the same each time */
  const random = (seed: number) => { let a = seed * 0x9e3779b1 | 0; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
  it('has what the engine has in every frame, and is read back as lines that are the same there', () => {
    for (let seed = 1; seed < 200; seed++) {
      const rnd = random(seed), n = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)), lens = Array.from({ length: n(1, 64) }, () => n(3, 9));
      const f = trkLaneFrames(randomMoves(rnd, lens.length, TRK_MOVE_KINDS.filter(() => rnd() < 0.5)), lens, seed & 1);
      if (!f) continue;
      const kinds = TRK_MOVE_KINDS.filter(k => f[k] || rnd() < 0.3), s = trkMoveStream(f, kinds), places = trkFramePlaces(lens);
      let i = 0;
      const back = trkReadStream(() => s[i++], kinds, places.length);
      expect(back, `${seed}`).toEqual(f); expect(i).toBe(s.length); expect(s.every(v => v >= 0 && v < 256)).toBe(true);
      expect(trkLaneFrames(trkMovesOfFrames(back, places, lens.length * ROW_PARTS)!, lens, seed & 1), `${seed} again`).toEqual(f);
    }
  });
  it('is short for what a hand does', () => {
    // a wheel to and fro for four seconds, and a knob of 128 steps over three
    const lens = Array.from({ length: 34 }, () => 6), places = trkFramePlaces(lens);
    const size = (k: TrkMoveKind, v: (i: number) => number, off: number) => trkMoveStream(trkLaneFrames({ [k]: [{ points: trkFitPoints(k, places.map((t, i) => ({ t, v: Math.round(v(i)) })), off), ...(k === 'cutoff' ? { mode: 1, voices: 7 } : {}) }] }, lens, 0)!, [k]).length;
    expect(size('bend', i => 60 * Math.sin(i / 6), 2)).toBeLessThan(300);
    expect(size('cutoff', i => Math.floor(Math.min(1, i / 150) * 127) * 16, 16)).toBeLessThan(40);
  });
});
