/* SidTracker's song and engine (spec 10.10): what the registers are frame by frame. */
import { describe, expect, it } from 'vitest';
import { trkAddScene, trkAssignPattern, trkCleanUp, trkDeleteInstrument, trkDeletePatterns, trkDeleteSample, trkDeleteScene, trkDeleteScenes, trkDuplicateScene, trkMoveInstrument, trkMoveScene, trkNewPatternIn, trkSetRow } from '../src/tracker/edit';
import { NOT_TURNED, TrkEngine, type TrkTurned } from '../src/tracker/engine';
import { trkPatch, trkPatched } from '../src/tracker/patch';
import { TrkPlayer, songSound } from '../src/tracker/player';
import { BEND_MAX, CMD, emptyRow, newInstrument, newPattern, newScene, newSong, NOTE_OFF, noteOf, noteName, readSong, rowOf, rowText, SECOND_SID, songText, tidySong, trkBends, trkBpm, trkFrequencies, trkSpanIn, type TrkCurve, type TrkInstrument, type TrkSample, type TrkSong } from '../src/tracker/song';

const F = trkFrequencies('pal');
/** a song of one scene whose first voice plays these rows */
function song(rows: Record<number, string>, len = 16, more: (s: TrkSong) => void = () => undefined): TrkSong {
  const s = newSong(), p = newPattern(len);
  for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t);
  s.patterns = [p]; s.scenes = [{ ...newScene(s, len, 'A'), cells: [{ pattern: 0, transpose: 0 }, null, null, null] }];
  more(s);
  return s;
}
const freq = (e: TrkEngine, v = 0) => e.regs[(v / 3) | 0][(v % 3) * 7] | (e.regs[(v / 3) | 0][(v % 3) * 7 + 1] << 8);
const run = (e: TrkEngine, n: number) => { for (let i = 0; i < n; i++) e.tick(); };

describe('a song and its file', () => {
  it('names the notes and reads them again', () => {
    expect(noteName(1)).toBe('C-0'); expect(noteName(96)).toBe('B-7'); expect(noteOf('c#4')).toBe(50); expect(noteOf('off')).toBe(NOTE_OFF); expect(noteOf('H-2')).toBeNull();
    expect(rowText(rowOf('C-4 01 40F'))).toBe('C-4 01 40F'); expect(rowText(emptyRow())).toBe('--- .. ...');
    expect(rowOf('--- .. F01')).toEqual(emptyRow());
  });
  it('is the same after its file', () => {
    const s = song({ 0: 'C-4 01 ...', 5: '=== .. D07' });
    s.samples.push({ name: 'x', pcm: Int8Array.from([0, 5, -128, 127]), pcmRate: 8000, rate: 6000, from: 0, to: 4, loop: -1, gain: 100, dither: false });
    s.title = 'Å test';
    expect(readSong(songText(s))).toEqual(s);
    expect(() => readSong('{}')).toThrow(/not a SidTracker song/);
    // the second SID: a new song has it where VICE has one ($de00), a song for two where it is said, and one for one SID
    // has no say of it (the older files have $d420 there, which nobody picked)
    const kept = (more: object) => readSong(JSON.stringify({ ...JSON.parse(songText(s)), ...more })).address2;
    expect([newSong().address2, SECOND_SID]).toEqual([0xde00, 0xde00]);
    expect([0xd420, 0xd500, 0xde00].map(a => kept({ sids: 2, address2: a }))).toEqual([0xd420, 0xd500, 0xde00]);
    expect([0xd420, 0xd500, 0xde00].map(a => kept({ sids: 1, address2: a }))).toEqual([SECOND_SID, SECOND_SID, SECOND_SID]);
    expect([kept({ sids: 2, address2: 0xd410 }), kept({ sids: 2, address2: undefined })]).toEqual([SECOND_SID, SECOND_SID]);
  });
  it('has no pitch curve where its file says nothing of one, and a curve between its limits', () => {
    const s = song({ 0: 'C-4 01 ...' }), old = JSON.parse(songText(s)) as { instruments: { bend?: unknown }[] };
    delete old.instruments[0].bend;
    expect(readSong(JSON.stringify(old))).toEqual(s); expect(trkBends(s.instruments[0])).toBe(false);
    old.instruments[0].bend = { points: [{ t: 3, v: -9999 }, { t: 9, v: 9999 }, { t: 12, v: -7.4 }], loop: 2 };
    const { bend } = readSong(JSON.stringify(old)).instruments[0];
    expect(bend).toEqual({ points: [{ t: 0, v: -BEND_MAX }, { t: 9, v: BEND_MAX }, { t: 12, v: -7 }], loop: -1 });
  });
  it('is put right whatever it is read from', () => {
    const s = tidySong({ sids: 2, scenes: [{ rows: 9999, cells: [{ pattern: 7 }] }], patterns: [{ rows: [{ note: 300 }] }], speed: [1] });
    expect(s.scenes[0].rows).toBe(256); expect(s.scenes[0].cells).toEqual([null, null, null, null, null, null, null]); expect(s.speed).toEqual([3, 3]); expect(s.patterns[0].rows[0].note).toBe(NOTE_OFF);
    expect(trkBpm(newSong())).toBeCloseTo(125.3, 0);
  });
});

describe('the pitch curve of an instrument', () => {
  const wave = { frames: 1, wave: 0x41, pitch: 0, abs: false }, line = (loop: number, ...p: [number, number][]): TrkCurve => ({ points: p.map(([t, v]) => ({ t, v })), loop });
  /** the frequencies of a voice from its first note on */
  const heard = (rows: Record<number, string>, n: number, i: Partial<TrkInstrument>, from = 0) => {
    const e = new TrkEngine(song(rows, 16, s => Object.assign(s.instruments[0], { test: false, steps: [wave] }, i))), f: number[] = [];
    e.play(); run(e, 2 + from);
    for (let k = 0; k < n; k++) { e.tick(); f.push(freq(e)); }
    return f;
  };
  /** so many thirty-seconds of the way from a note to the next one */
  const between = (n: number, part: number) => F[n] + (((F[n + 1] - F[n]) * part) >> 5);

  it('moves each note from its start, along the notes and between them, and stays at its last handle', () => {
    const fall = { bend: line(-1, [0, 12 * 32], [4, 0]) }, f = heard({ 0: 'C-4 01 ...', 2: 'E-4 .. ...' }, 20, fall);
    expect(f.slice(0, 12)).toEqual([F[60], F[57], F[54], F[51], ...Array(8).fill(F[48])]);
    expect(f.slice(12)).toEqual([F[64], F[61], F[58], F[55], ...Array(4).fill(F[52])]);
    expect(heard({ 0: 'C-4 01 ...' }, 5, { bend: line(-1, [0, -16], [4, 16]) })).toEqual([between(47, 16), between(47, 24), F[48], between(48, 8), between(48, 16)]);
  });
  it('goes round from its flag', () => {
    const half = between(48, 16);
    expect(heard({ 0: 'C-4 01 ...' }, 9, { bend: line(1, [0, 64], [1, 0], [3, 32], [5, 0]) })).toEqual([F[50], F[48], half, F[49], half, F[48], half, F[49], half]);
  });
  it('goes with every step, also one with a pitch of its own, which the fine tuning leaves alone', () => {
    const steps = [{ ...wave, pitch: 60, abs: true }, { ...wave, pitch: 7 }], i = { steps, stepLoop: 0, tune: 8 };
    expect(heard({ 0: 'C-4 01 ...' }, 4, i)).toEqual([F[60], between(55, 8), F[60], between(55, 8)]);
    expect(heard({ 0: 'C-4 01 ...' }, 4, { ...i, bend: line(-1, [0, 16]) })).toEqual([between(60, 16), between(55, 24), between(60, 16), between(55, 24)]);
  });
  it('ends where the SID does, up and down', () => {
    const top = 0xffff, low = trkFrequencies('pal')[112];
    expect(heard({ 0: 'B-7 01 ...' }, 2, { bend: line(-1, [0, BEND_MAX]) })).toEqual([top, top]);
    expect(heard({ 0: 'C-0 01 ...' }, 2, { bend: line(-1, [0, -BEND_MAX]) })).toEqual([low, low]);
  });
  it('goes on over a tie, and a glide to another note begins where the pitch is', () => {
    const slow = { bend: line(-1, [0, 0], [64, 64]) }, f = heard({ 0: 'C-4 01 ...', 2: 'D-4 .. 300' }, 40, slow);
    expect(f[32]).toBe(F[51]); expect(f.every((x, k) => !k || x >= f[k - 1])).toBe(true);
    const g = heard({ 0: 'C-4 01 ...', 1: 'D-4 .. 305' }, 40, { bend: line(-1, [0, 32]) });
    expect(g[0]).toBe(F[49]); expect(Math.max(...g.map((x, k) => (k ? Math.abs(x - g[k - 1]) : 0)))).toBeLessThanOrEqual(20); expect(g[39]).toBe(F[51]);
  });
  it('glides under a curve that stands still as from note to note written so much higher or lower', () => {
    const NAMES = 'C- C# D- D# E- F- F# G- G# A- A# B-'.split(' '), note = (n: number) => `${NAMES[n % 12]}${(n / 12) | 0}`;
    const glide = (a: number, b: number, arg: string, i: Partial<TrkInstrument>) => heard({ 0: `${note(a)} 01 ...`, 2: `${note(b)} .. 3${arg}`, 3: `${note(a + 1)} .. 3${arg}` }, 60, i, 11);
    for (const [a, b] of [[36, 43], [36, 48], [48, 36], [50, 51], [30, 66]]) for (const by of [24, 12, 7, -5, -12]) for (const arg of ['20', '06', 'FF']) for (const steps of [[wave], [wave, { ...wave, pitch: 12 }]]) {
      expect(glide(a, b, arg, { steps, stepLoop: 0, bend: line(-1, [0, by * 32]) }), `${a} ${b} ${by} ${arg}`).toEqual(glide(a + by, b + by, arg, { steps, stepLoop: 0 }));
    }
  });
  it('lets a glide under one that moves go neither far outside of the two notes and the curve nor round the whole range', () => {
    for (const [loop, ...p] of [[0, 0, 24, 0], [0, 12, 0], [-1, 24, 0], [0, 0, -24, 0]]) for (const [a, b] of [['C-3', 'G-3'], ['C-3', 'C-4'], ['A-4', 'D-4']]) for (const arg of ['08', '20', '80']) {
      const bend = line(loop, ...p.map((v, k): [number, number] => [k * 20, v * 32])), f = heard({ 0: `${a} 01 ...`, 2: `${b} .. 3${arg}` }, 90, { bend }, 11), n = [a, b].map(x => 'C D EF G A B'.indexOf(x[0]) + 12 * +x[2]);
      expect(Math.min(...f), `${a} ${b} ${arg}`).toBeGreaterThan(F[Math.min(...n) + Math.min(...p)] * (p.includes(-24) ? 0.6 : 0.94)); expect(Math.max(...f)).toBeLessThan(F[Math.max(...n) + Math.max(...p)] * 1.06);
    }
  });
  it('leaves a glide under one that moves where it is when it has both notes at an end of the range', () => {
    // (a bass that falls four octaves is at the lowest pitch there is in both notes)
    for (const [a, b, arg, p, by] of [['F#1', 'F#2', '02', -48, 80], ['C-1', 'G-1', '04', -48, 40], ['C-6', 'C-7', '40', 24, 8]] as const) {
      const f = heard({ 0: `${a} 01 ...`, 13: `${b} .. 3${arg}` }, 84, { bend: line(-1, [0, 0], [by, p * 32], [by + 200, (p + (p < 0 ? 0 : 1)) * 32]) }, 11), end = f.slice(66, 84);
      if (p < 0) expect(Math.max(...end), a).toBeLessThan(500); else expect(Math.min(...end), a).toBeGreaterThan(60000);
    }
  });
  it('is right in a note that sounds when the song changes from PAL to NTSC', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16, x => { Object.assign(x.instruments[0], { test: false, steps: [wave], bend: line(-1, [0, -12 * 32]) }); }), e = new TrkEngine(s);
    e.play(); run(e, 20); expect(freq(e)).toBe(F[36]);
    e.setSong({ ...s, clock: 'ntsc' }); e.tick(); expect(freq(e)).toBe(trkFrequencies('ntsc')[36]);
  });
  it('is heard at once when it is changed in a note that sounds, from the frame it is at', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16, x => { x.instruments[0].test = false; }), e = new TrkEngine(s);
    e.play(); run(e, 2 + 9); expect(freq(e)).toBe(F[48]);
    e.setSong({ ...s, instruments: [{ ...s.instruments[0], bend: line(-1, [0, 0], [16, 16 * 32]) }] }); e.tick();
    expect([freq(e), e.voice(0).bend, e.voice(0).bent]).toEqual([F[57], 9, 9 * 32]);
    e.setSong(s); e.tick(); expect(freq(e)).toBe(F[48]);
  });
});

describe('the engine', () => {
  it('lets the gate go two frames before a note, starts it with the test bit, then plays its steps', () => {
    const e = new TrkEngine(song({ 0: 'A-4 01 ...', 2: 'C-4 .. ...' })), ctrl: number[] = [];
    e.play();
    for (let i = 0; i < 16; i++) { e.tick(); ctrl.push(e.regs[0][4]); }
    // read in the first frame, heard in the third; six frames a row
    expect(ctrl).toEqual([0, 0, 0x09, ...Array(9).fill(0x41), 0x40, 0x40, 0x09, 0x41]);
    expect(freq(e)).toBe(F[48]); expect(F[57]).toBe(7493);
  });
  it('goes round an instrument\'s steps and its curves', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...' }, 16, s => {
      Object.assign(s.instruments[0], { test: false, stepLoop: 0, steps: [0, 4, 7].map(pitch => ({ frames: 1, wave: 0x41, pitch, abs: false })), pulse: { points: [{ t: 0, v: 0x100 }, { t: 4, v: 0x500 }, { t: 8, v: 0x100 }], loop: 0 } });
    })), f: number[] = [], pw: number[] = [];
    e.play(); run(e, 2);
    for (let i = 0; i < 10; i++) { e.tick(); f.push(freq(e)); pw.push(e.regs[0][2] | (e.regs[0][3] << 8)); }
    expect(f.slice(0, 6)).toEqual([F[48], F[52], F[55], F[48], F[52], F[55]]);
    expect(pw).toEqual([0x100, 0x200, 0x300, 0x400, 0x500, 0x400, 0x300, 0x200, 0x100, 0x200]);
  });
  it('glides to a note without a new attack', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...', 1: 'C-5 .. 380' }));
    e.play(); run(e, 9);
    expect(freq(e)).toBe(F[48]); expect(e.regs[0][4]).toBe(0x41);
    run(e, 1); expect(freq(e)).toBe(F[48] + 512);
    run(e, 30); expect(freq(e)).toBe(F[60]);
  });
  it('gives a new instrument with no note to the next note: the one that sounds keeps its own', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...', 2: '--- 02 ...', 8: 'E-4 .. ...' }, 16, s => {
      s.instruments = [newInstrument('a'), { ...newInstrument('b'), steps: [{ frames: 1, wave: 0x21, pitch: 0, abs: false }] }];
      s.instruments[0].steps = [{ frames: 1, wave: 0x41, pitch: 0, abs: false }, { frames: 1, wave: 0x11, pitch: 0, abs: false }]; s.instruments[0].stepLoop = 0;
    }));
    e.play();
    const waves = new Set<number>(); run(e, 24);
    for (let i = 0; i < 12; i++) { e.tick(); waves.add(e.regs[0][4] & 0xf0); }
    expect([...waves].sort()).toEqual([0x10, 0x40]); expect(e.voice(0).ins).toBe(1);
    run(e, 20); expect(e.regs[0][4]).toBe(0x21); expect(e.voice(0).ins).toBe(2);
  });
  it('sounds a note at once: the gate is written before a slower release', () => {
    const p = new TrkPlayer(song({ 0: 'C-4 01 ...', 8: 'C-4 .. ...' }, 16, s => { s.instruments[0].ad = 0x09; s.instruments[0].sr = 0xaa; s.instruments[0].restart = 'hard'; }), 44100);
    p.engine.play();
    // (two frames before the note the gate is let go; a frame and a bit after its row began the envelope is on its way)
    p.run(985_248 / 50.125 * (2 + 48 + 1.2)); expect(p.level(0)).toBeGreaterThan(150);
  });
  it('changes a note that sounds when its instrument is changed', () => {
    const s = song({ 0: 'C-4 01 ...' }), e = new TrkEngine(s);
    e.play(); run(e, 6);
    const i = { ...s.instruments[0], sr: 0x55, steps: [{ frames: 1, wave: 0x21, pitch: 12, abs: false }], pulse: { points: [{ t: 0, v: 0x200 }], loop: -1 } };
    e.setSong({ ...s, instruments: [i] }); e.tick();
    expect([freq(e), e.regs[0][3], e.regs[0][4], e.regs[0][6]]).toEqual([F[60], 0x02, 0x21, 0x55]);
  });
  it('plays clips from the bar, and the last rows round while they are held', () => {
    const s = song({ 0: 'C-4 01 ...', 4: 'D-4 .. ...', 8: 'E-4 .. ...', 12: 'F-4 .. ...' });
    s.patterns.push({ name: '', rows: Array.from({ length: 16 }, (_, i) => rowOf(i ? '--- .. ...' : 'A-4 01 ...')) });
    const e = new TrkEngine(s);
    e.launch(0, { pattern: 0, transpose: 0 }); run(e, 3);
    expect(freq(e)).toBe(F[48]);
    e.launch(0, { pattern: 1, transpose: 12 }); run(e, 6 * 16 - 1); expect(freq(e)).toBe(F[53]);
    run(e, 1); expect(freq(e)).toBe(F[69]); expect(e.waiting(0)).toBeUndefined();
    e.launch(0, { pattern: 0, transpose: 0 }); run(e, 6 * 16);
    run(e, 6 * 5); e.loopRows(4); run(e, 6 * 4); expect(freq(e)).toBe(F[50]);
    e.loopRows(0); run(e, 6 * 4); expect(freq(e)).toBe(F[53]);
  });
  it('plays by hand over the song, and tells the row the note belongs to', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...', 1: 'D-4 .. ...' }));
    e.play(); run(e, 3);
    e.noteOn(0, 61, 1); expect(e.nearest(0)).toEqual({ pattern: 0, row: 0 });
    run(e, 8); expect(freq(e)).toBe(F[60]);
    e.noteOff(0, 61); run(e, 1); expect(e.regs[0][4] & 1).toBe(0);
  });
  it('lets the pattern\'s own note by once where the hand has just played it, and no other', () => {
    const rows = Object.fromEntries(Array.from({ length: 16 }, (_, r) => [r, `${noteName(30 + r)} 01 ...`]));
    // (the frames left of row 7: at 3 row 8 is as near, and at 1 it is read already)
    for (let count = 5; count >= 0; count--) {
      const e = new TrkEngine(song(rows)), row = count > 3 ? 7 : 8;
      e.play();
      while (!(e.place(0)?.row === 7 && e.count === count)) e.tick();
      expect(e.nearest(0, true)).toEqual({ pattern: 0, row });
      e.noteOn(0, 90, 1); run(e, 2); e.noteOff(0, 90);
      const heard: number[] = [];
      for (let i = 0; i < 24; i++) { e.tick(); const n = F.indexOf(freq(e)) + 1; if (n && n !== 90 && n > 37 && heard[heard.length - 1] !== n) heard.push(n); }
      expect(heard.slice(0, 2), `with ${count} frames left`).toEqual(row === 7 ? [38, 39] : [39, 40]);
    }
  });
  it('lets a late note by too, that has not begun as the hand plays in its row', () => {
    const e = new TrkEngine({ ...song({ 0: 'E-4 01 ...', 1: 'C-4 01 C08' }), speed: [12, 12] });
    e.play();
    while (!(e.place(0)?.row === 1 && e.count === 10)) e.tick();
    expect(e.nearest(0, true)).toEqual({ pattern: 0, row: 1 });
    e.noteOn(0, 90, 1); run(e, 2); e.noteOff(0, 90);
    for (let i = 0; i < 24; i++) { e.tick(); expect(e.regs[0][4] & 1).toBe(0); }
  });
  it('sounds a key that was let go before a frame was made, and starts one that follows in the same frame anew', () => {
    const e = new TrkEngine(song({}));
    e.noteOn(0, 61, 1); e.noteOff(0, 61); e.tick(); expect(e.regs[0][4] & 1).toBe(1);
    e.tick(); expect(e.regs[0][4] & 1).toBe(0);
    e.noteOn(0, 61, 1); run(e, 5); e.retrigger = 0;
    e.noteOff(0, 61); e.noteOn(0, 63, 1); e.tick(); expect(e.retrigger).toBe(1); expect(e.regs[0][4] & 1).toBe(1);
  });
  it('keeps the clips with their patterns when these get other numbers', () => {
    const p = (n: number) => { const x = newPattern(16); x.name = `p${n}`; x.rows[0] = rowOf(`${noteName(40 + n)} 02 ...`); return x; };
    const s = song({}, 16, x => {
      // (0 is in no scene, 3 is the same as 1, and instrument 1 is not used: the patterns are all written anew)
      x.instruments = [newInstrument('a'), newInstrument('b')]; x.patterns = [p(0), p(1), p(2), { ...p(1), name: 'again' }, p(4)];
      x.scenes = [[1, 2], [3, 4]].map((c, i) => ({ ...newScene(x, 16, `${i}`), cells: [{ pattern: c[0], transpose: 0 }, { pattern: c[1], transpose: 0 }, null, null] }));
    });
    const e = new TrkEngine(s), clean = trkCleanUp(s).song, names = () => [0, 1].map(c => e.playing(c) && e.song.patterns[e.playing(c)!.pattern].name);
    expect(clean.patterns.map(x => x.name)).toEqual(['p1', 'p2', 'p4']);
    e.launch(0, s.scenes[1].cells[0]); run(e, 12); e.launch(1, s.scenes[1].cells[1]);
    e.setSong(clean); expect(names()[0]).toBe('p1'); expect(clean.patterns[e.waiting(1)!.pattern].name).toBe('p4'); expect(clean.patterns[e.place(0)!.pattern].name).toBe('p1');
    e.setSong(s); expect(['p1', 'again']).toContain(names()[0]); expect(s.patterns[e.waiting(1)!.pattern].name).toBe('p4');
    // a row written in the pattern changes nothing of that; the pattern taken away stops the clip
    const now = e.playing(0);
    e.setSong({ ...s, patterns: s.patterns.map((x, k) => (k === now!.pattern ? { ...x, rows: x.rows.map((r, i) => (i ? r : rowOf('C-2 02 ...'))) } : x)) }); expect(e.playing(0)).toEqual(now);
    e.setSong({ ...s, patterns: [s.patterns[0]], scenes: s.scenes.map(x => ({ ...x, cells: [null, null, null, null] })) }); expect(e.playing(0)).toBeNull();
  });
  it('ends when the song does not go round', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...' }, 2, s => { s.loop = -1; }));
    e.play(); run(e, 14); expect(e.regs[0][4] & 1).toBe(1); run(e, 2); expect(e.ended).toBe(true); expect(e.regs[0][4] & 1).toBe(0);
  });
});

describe('a part of a scene that goes round', () => {
  const NAMES = 'C- C# D- D# E- F- F# G- G# A- A# B-'.split(' '), name = (n: number) => `${NAMES[n % 12]}${(n / 12) | 0}`;
  /** the rows as they sound, a line each when it changes: the row, the frames it is heard, and the note whose gate is on */
  const heard = (e: TrkEngine, frames: number) => {
    const out: { row: number; frames: number; note: number }[] = [];
    for (let i = 0; i < frames; i++) {
      e.tick();
      if (e.rowNow < 0) continue;
      if (e.count === e.rowFrames - 1 || !out.length) out.push({ row: e.rowNow, frames: 0, note: e.regs[0][4] & 1 ? F.indexOf(freq(e)) + 1 : 0 });
      out[out.length - 1].frames++;
    }
    return out;
  };
  it('is rows of the scene, from the first to the one before the end, or none when it is all of it', () => {
    expect(trkSpanIn({ from: 4, to: 8 }, 16)).toEqual({ from: 4, to: 8 }); expect(trkSpanIn({ from: 4, to: Infinity }, 16)).toEqual({ from: 4, to: 16 }); expect(trkSpanIn({ from: 0, to: 8 }, 16)).toEqual({ from: 0, to: 8 });
    for (const s of [null, undefined, { from: 0, to: Infinity }, { from: 0, to: 16 }, { from: 0, to: 40 }, { from: 16, to: 20 }, { from: 8, to: 8 }]) expect(trkSpanIn(s, 16)).toBeNull();
  });
  it('is played round and round, as long as the scene goes round', () => {
    const e = new TrkEngine(song(Object.fromEntries(Array.from({ length: 16 }, (_, r) => [r, `${name(30 + r)} 01 ...`]))));
    e.play(0, 5, true, { from: 4, to: 7 });
    expect(heard(e, 2 + 6 * 9).map(x => [x.row, x.frames, x.note])).toEqual([5, 6, 4, 5, 6, 4, 5, 6, 4].map(r => [r, 6, 31 + r]));
    e.loopScene = false; expect(e.span).toBeNull(); expect(heard(e, 6 * 12).map(x => x.row).slice(-3)).toEqual([14, 15, 0]);
    // (the song that goes on, and another scene, have none)
    e.play(0, 5, false, { from: 4, to: 7 }); expect(heard(e, 2 + 6 * 4).map(x => x.row)).toEqual([5, 6, 7, 8]);
  });
  it('sounds the same each round: the notes, the rows\' lengths, the instruments and the volume', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    for (let n = 0; n < 200; n++) {
      const s = song({}, 16, x => {
        x.speed = [[6, 6], [7, 5], [4, 8]][rnd(3)] as [number, number]; x.instruments = [0, 1, 2].map(i => ({ ...newInstrument(`${i}`), test: false, steps: [{ frames: 1, wave: 0x11 << i, pitch: i, abs: false }] }));
        x.patterns = [0, 1, 2].map(() => { const p = newPattern([16, 8, 6][rnd(3)]); p.rows = p.rows.map(() => rowOf(`${rnd(3) ? '---' : rnd(4) ? name(20 + rnd(50)) : '==='} ${rnd(3) ? '..' : `0${1 + rnd(3)}`} ${['...', '...', '...', '...', `F0${4 + rnd(5)}`, `D0${rnd(16).toString(16)}`, 'E02', `30${rnd(8)}`][rnd(8)]}`)); return p; });
        x.scenes[0].cells = [0, 1, 2, null].map(p => (p === null || !rnd(6) ? null : { pattern: p, transpose: rnd(5) - 2 }));
      });
      const from = rnd(15), to = Math.min(16, from + 1 + rnd(8)), e = new TrkEngine(s), rounds: string[][] = [];
      e.play(0, from, true, { from, to });
      if (!e.span) continue;
      while (rounds.length < 5) {
        e.tick();
        if (e.rowNow < 0) continue;
        // (what is heard: a voice whose gate is off is only dying away, with what it had. The round is the next one's once its
        // first row is read, two frames before that sounds)
        (rounds[e.round - (e.count < 2 && e.rowNow === to - 1 ? 1 : 0)] ??= []).push(`${e.rowNow}/${e.count}/${e.rowFrames} ${[0, 1, 2].map(v => (e.regs[0][v * 7 + 4] & 1 ? `${freq(e, v)}:${e.regs[0][v * 7 + 4]}` : '-')).join(' ')} ${e.regs[0][24] & 15}`);
      }
      expect(rounds[3], `${n}: ${from}-${to}`).toEqual(rounds[1]);
      expect(rounds[2], `${n}: ${from}-${to}`).toEqual(rounds[1]);
      expect(rounds[1].length, `${n}: ${from}-${to}`).toBe(rounds[0].length);
    }
  });
  it('lets the notes go that are on at its end, and a sample that goes round', () => {
    const e = new TrkEngine(song({ 2: 'C-4 01 ...', 12: '=== .. ...' }));
    e.play(0, 0, true, { from: 0, to: 4 });
    expect(heard(e, 2 + 6 * 8).map(x => x.note)).toEqual([0, 0, 49, 49, 0, 0, 49, 49]);
    for (const loop of [-1, 0]) {
      const s = song({}, 16, x => { x.samples = [sound(80_000, { loop })]; x.patterns[0].rows[2] = rowOf('C-4 01 ...'); x.scenes[0].cells = [null, null, null, { pattern: 0, transpose: 0 }]; }), p = new TrkPlayer(s, 48_000);
      p.engine.play(0, 0, true, { from: 0, to: 4 });
      const on: boolean[] = [];
      while (p.engine.round < 1 || p.engine.rowNow !== 1) { p.run(4000); on[p.engine.rowNow + (p.engine.round && p.engine.rowNow < 3 ? 4 : 0)] = p.samplePlace >= 0; }
      expect(on.slice(2, 6)).toEqual(loop < 0 ? [true, true, true, true] : [true, true, false, false]);
    }
  });
  it('has what the scene\'s rows before it have set, also where the song is played from there', () => {
    const s = song({ 0: 'C-4 02 F09', 1: '--- .. D07', 2: '--- 03 ...', 5: 'D-4 .. ...' }, 16, x => { x.instruments = [1, 2, 3].map(i => ({ ...newInstrument(`${i}`), test: false, steps: [{ frames: 1, wave: 0x10 * i + 1, pitch: 0, abs: false }] })); });
    for (const span of [null, { from: 4, to: 8 }]) {
      const e = new TrkEngine(s);
      e.play(0, 4, true, span); run(e, 2 + 9 + 1); expect([e.rowNow, e.regs[0][4], e.rowFrames, e.regs[0][24] & 15]).toEqual([5, 0x31, 9, 7]);
    }
    // (the speed goes back to the song's own where a row of the part has changed it, and one set by hand stays)
    const slow = song({ 5: '--- .. F0C' }), e = new TrkEngine(slow);
    e.play(0, 4, true, { from: 4, to: 8 }); expect(heard(e, 2 + 2 * (6 + 36)).map(x => [x.row, x.frames])).toEqual([4, 5, 6, 7, 4, 5, 6, 7].map(r => [r, r === 4 ? 6 : 12]));
    const own = new TrkEngine(song({})); own.play(0, 4, true, { from: 4, to: 8 }); own.setSpeed(3, 3); run(own, 2 + 3 * 9); expect(own.speeds).toEqual([3, 3]);
  });
  it('can be changed as it plays: where the song is outside of it, it begins with the next row', () => {
    const go = (at: number, span: { from: number; to: number } | null, scene = 0) => { const e = new TrkEngine(song({})); e.play(0, 0, true); while (e.rowNow !== at || e.count !== 4) e.tick(); e.setSpan(scene, span); return [at, ...heard(e, 6 * 5 + 1).map(x => x.row)].filter((r, i, a) => r !== a[i - 1]); };
    expect(go(5, { from: 2, to: 4 })).toEqual([5, 2, 3, 2, 3, 2]); expect(go(1, { from: 8, to: 10 }).slice(0, 4)).toEqual([1, 8, 9, 8]); expect(go(8, { from: 8, to: 10 }).slice(0, 4)).toEqual([8, 9, 8, 9]);
    expect(go(5, { from: 2, to: 4 }, 1).slice(0, 3)).toEqual([5, 6, 7]); expect(go(5, null).slice(0, 3)).toEqual([5, 6, 7]); expect(go(5, { from: 20, to: 30 }).slice(0, 3)).toEqual([5, 6, 7]);
    // taken away the scene goes on to its end and round
    const e = new TrkEngine(song({})); e.play(0, 2, true, { from: 2, to: 4 }); run(e, 6 * 5); e.setSpan(0, null); expect(heard(e, 6 * 16).map(x => x.row)).toEqual(expect.arrayContaining([4, 9, 15, 0]));
  });
  it('stays with its scene when the song is changed, and goes with one that is deleted', () => {
    const one = song({}, 16), s = trkAddScene(trkAddScene(one, 0), 1), e = new TrkEngine(s);
    e.play(1, 2, true, { from: 2, to: 4 }); run(e, 20);
    const moved = trkMoveScene(s, 1, 2); e.setSong(moved); expect([e.scene, e.span]).toEqual([2, { from: 2, to: 4 }]);
    const short = { ...moved, scenes: moved.scenes.map(x => ({ ...x, rows: 3 })) }; e.setSong(short); expect(e.span).toEqual({ from: 2, to: 3 }); expect(e.row).toBe(2);
    e.setSong({ ...short, scenes: short.scenes.slice(0, 2) }); expect(e.span).toBeNull();
  });
  it('tells where a note by hand belongs, and where one that is on at the end is over', () => {
    const e = new TrkEngine(song({})), to = (row: number, count: number) => { let n = 0; while ((e.rowNow !== row || e.count !== count) && n++ < 999) e.tick(); };
    e.play(0, 4, true, { from: 4, to: 8 }); to(7, 5);
    expect([e.nearest(0)?.row, e.nearestRound(0) - e.round]).toEqual([7, 0]);
    // (the row that begins the part is as near: the note is in the round that comes, before that is read and after)
    to(7, 2); expect([e.nearest(0)?.row, e.nearestRound(0) - e.round, e.pastEnd(0)]).toEqual([4, 1, { pattern: 0, row: 8 }]);
    const r = e.round; to(7, 1); expect([e.nearest(0)?.row, e.nearestRound(0), e.round]).toEqual([4, r + 1, r + 1]);
    to(5, 5); expect([e.nearest(0)?.row, e.nearestRound(0), e.pastEnd(0)?.row]).toEqual([5, r + 1, 8]);
    e.play(0, 4, true, { from: 4, to: 16 }); to(15, 2); expect(e.nearest(0)?.row).toBe(4); expect(e.pastEnd(0)).toBeNull();
  });
});

/** a song edited as it plays, as the worker is told it: what is new comes as a copy */
const tell = (x: { setSong: (s: TrkSong) => void }, was: TrkSong, now: TrkSong): TrkSong => { const s = trkPatched(was, structuredClone(trkPatch(was, now))); x.setSong(s); return s; };
const wave = (w: number): TrkInstrument => ({ ...newInstrument(), test: false, restart: 'soft', steps: [{ frames: 1, wave: w, pitch: 0, abs: false }] });
const sound = (length: number, more: Partial<TrkSample> = {}): TrkSample => ({ name: '', pcm: Int8Array.from({ length }, (_, i) => (i % 16 < 8 ? 100 : -100)), pcmRate: 8000, rate: 8000, from: 0, to: length, gain: 100, loop: -1, dither: false, ...more });

describe('a song edited while it plays', () => {
  const cell = (pattern: number) => ({ pattern, transpose: 0 });
  it('lets a note go whose clip or pattern is taken away', () => {
    const s = song({ 0: 'C-4 01 ...' }, 64), more = trkNewPatternIn(trkAssignPattern(s, 0, 0, null), 0, 1), own = trkSetRow(more, 1, 0, rowOf('E-4 01 ...'));
    const e = new TrkEngine(own);
    e.launch(1, cell(1)); run(e, 20); expect(e.regs[0][11] & 1).toBe(1);
    e.setSong(s); expect(e.playing(1)).toBeNull(); run(e, 8); expect(e.regs[0][11] & 1).toBe(0);
    e.setSong(s); e.play(); run(e, 20); expect(e.regs[0][4] & 1).toBe(1);
    e.setSong(trkAssignPattern(s, 0, 0, null)); run(e, 8); expect(e.regs[0][4] & 1).toBe(0);
  });
  it('lets the notes of a pattern go that is deleted, and the others play on in theirs, which have other numbers then', () => {
    const p = (n: number) => { const x = newPattern(64); x.name = `p${n}`; x.rows[0] = rowOf(`${noteName(40 + n)} 01 ...`); return x; }, gate = (e: TrkEngine) => [0, 1, 2].map(v => e.regs[0][v * 7 + 4] & 1);
    const s = song({}, 64, x => { x.patterns = [p(0), p(1), p(2)]; x.scenes = [{ ...newScene(x, 64, 'A'), cells: [cell(0), cell(1), cell(2), null] }]; }), all = [0, 1, 2], at = { scene: 0, ch: 1 };
    for (const live of [false, true]) {
      const begin = (): TrkEngine => { const e = new TrkEngine(s); if (live) e.launchScene(0); else e.play(); run(e, 30); expect(gate(e)).toEqual([1, 1, 1]); return e; }, names = (e: TrkEngine) => [0, 1, 2].map(v => { const c = e.playing(v); return c && e.song.patterns[c.pattern].name; });
      const one = begin(), row = one.row; let now = tell(one, s, trkDeletePatterns(s, [0]));
      expect(names(one)).toEqual([null, 'p1', 'p2']); expect(one.row).toBe(row); run(one, 8); expect(gate(one)).toEqual([0, 1, 1]);
      // (back again: the scene plays it, a clip is started by hand)
      now = tell(one, now, s); expect(names(one)).toEqual([live ? null : 'p0', 'p1', 'p2']); run(one, 8); expect(gate(one).slice(1)).toEqual([1, 1]);
      // all of them: the voice that has the new one plays that, and nothing sounds
      const none = begin(); tell(none, s, trkDeletePatterns(s, all, at)); expect(names(none)).toEqual([null, '', null]); run(none, 8); expect(gate(none)).toEqual([0, 0, 0]);
      const bare = begin(); tell(bare, s, trkDeletePatterns(s, all)); expect(names(bare)).toEqual([null, null, null]); run(bare, 400); expect(gate(bare)).toEqual([0, 0, 0]);
    }
    // the scenes deleted: the song goes on in the empty one, and is silent
    const e = new TrkEngine(s); e.play(); run(e, 30); tell(e, s, trkDeleteScenes(s)); run(e, 8); expect(gate(e)).toEqual([0, 0, 0]); run(e, 400); expect([e.scene, ...gate(e)]).toEqual([0, 0, 0, 0]);
  });
  it('lets the notes go when it is played live after its end', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...' }, 2, s => { s.loop = -1; }));
    e.play(); while (!e.ended) e.tick();
    expect(e.regs[0][4] & 1).toBe(1); e.goLive(); run(e, 8); expect(e.regs[0][4] & 1).toBe(0);
  });
  it('keeps the vibrato of a note through edits of the rest of its instrument, and one that a row gave', () => {
    const play = (row: string, change: (i: TrkInstrument, n: number) => TrkInstrument) => {
      let s = song({ 0: row }, 64, x => { x.instruments[0].vibrato = { speed: 6, depth: 10, delay: 0 }; });
      const e = new TrkEngine(s), f: number[] = [];
      e.play(); run(e, 6);
      for (let n = 0; n < 60; n++) { s = tell(e, s, { ...s, instruments: [change(s.instruments[0], n)] }); e.tick(); f.push(freq(e)); }
      return f;
    };
    const plain = play('C-4 01 ...', i => i), none = play('C-4 01 400', i => i);
    expect(new Set(plain).size).toBeGreaterThan(5); expect(new Set(none)).toEqual(new Set([F[48]]));
    expect(play('C-4 01 ...', (i, n) => ({ ...i, sr: 0x80 | (n & 15) }))).toEqual(plain);
    expect(play('C-4 01 400', (i, n) => ({ ...i, vibrato: { ...i.vibrato, depth: n & 15 } }))).toEqual(none);
    expect(play('C-4 01 ...', i => ({ ...i, vibrato: { ...i.vibrato, depth: 2 } }))).not.toEqual(plain);
  });
  it('goes on in the scene it plays when others are put before it, taken away or moved', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16, x => { x.scenes = ['A', 'B', 'C'].map(n => ({ ...x.scenes[0], name: n })); });
    for (const [now, live] of [[trkDeleteScene(s, 0), 0], [trkMoveScene(s, 0, 2), 0], [trkAddScene(s, 0), 2], [trkDuplicateScene(s, 0), 2]] as const) {
      const e = new TrkEngine(s); e.play(1); run(e, 26); const row = e.row;
      tell(e, s, now); expect([now.scenes[e.scene].name, e.row]).toEqual(['B', row]);
      const l = new TrkEngine(s); l.launchScene(1); run(l, 10); l.launchScene(2); tell(l, s, now);
      expect(l.liveScene).toBe(live); expect(now.scenes[l.waitingScene].name).toBe('C');
    }
  });
  it('keeps the instrument of a note when the list is put in another order, for the notes after it too', () => {
    const s = song({ 0: 'C-4 02 ...', 8: 'E-4 .. ...' }, 16, x => { x.instruments = [wave(0x41), wave(0x21), wave(0x11)]; }), waves = (now: TrkSong) => {
      const e = new TrkEngine(s), out = new Set<number>(); e.play(); run(e, 20); tell(e, s, now);
      for (let i = 0; i < 70; i++) { e.tick(); out.add(e.regs[0][4] | 1); }
      return [...out];
    };
    expect(waves(trkMoveInstrument(s, 1, 0))).toEqual([0x21]); expect(waves(trkMoveInstrument(s, 0, 2))).toEqual([0x21]); expect(waves(trkDeleteInstrument(s, 0).song)).toEqual([0x21]);
    // (in the two frames in which the row is read but has not begun)
    const e = new TrkEngine(s); e.play(); run(e, 1); tell(e, s, trkMoveInstrument(s, 0, 2)); run(e, 6); expect(e.regs[0][4]).toBe(0x21);
  });
  it('stays with the voices\' pattern when the samples get one of their own', () => {
    const s = song({ 0: 'C-4 02 ...', 8: 'E-4 02 ...' }, 16, x => { x.instruments = [wave(0x41), wave(0x21)]; x.scenes[0].cells[3] = cell(0); x.samples = [sound(50), sound(50)]; }), now = trkDeleteInstrument(s, 0).song;
    expect(now.patterns.length).toBe(2);
    const e = new TrkEngine(s); e.launch(0, cell(0)); e.launch(3, cell(0)); run(e, 20); tell(e, s, now);
    expect(e.playing(0)!.pattern).toBe(0); expect(e.playing(3)!.pattern).toBe(1);
  });
  it('holds the rows that were heard, whatever scene or clip comes under them', () => {
    const s = song({ 12: 'D-4 01 ...', 14: 'C-4 .. ...' }, 16, x => { x.patterns.push({ name: '', rows: Array.from({ length: 16 }, () => rowOf('A-5 01 ...')) }); x.scenes.push({ ...x.scenes[0], cells: [cell(1), null, null, null] }); });
    const notes = (e: TrkEngine, rows: number) => { const out: number[] = []; for (let i = 0; i < rows; i++) { run(e, 6); out.push(F.indexOf(freq(e))); } return out; };
    const e = new TrkEngine(s); e.play(); run(e, 2); notes(e, 13); e.loopRows(4);
    expect(notes(e, 11)).toEqual([50, 48, 48, 50, 50, 48, 48, 50, 50, 48, 48]);
    e.loopRows(0); expect(notes(e, 2)[1]).toBe(69);
    const l = new TrkEngine(s); l.launch(0, cell(0)); run(l, 2); notes(l, 13); l.launch(0, cell(1)); l.loopRows(4);
    expect(notes(l, 11)).not.toContain(69); l.loopRows(0); expect(notes(l, 2)[1]).toBe(69);
    // (the clip is stopped under them: its note is let go when they are)
    const o = new TrkEngine(s); o.launch(0, cell(0)); run(o, 2); notes(o, 13); o.launch(0, null); o.loopRows(4); notes(o, 10); expect(o.regs[0][4] & 1).toBe(1);
    o.loopRows(0); notes(o, 2); expect(o.regs[0][4] & 1).toBe(0);
  });
  /** the song with other rows in a pattern, and what of it is told */
  const written = (s: TrkSong, rows: Record<number, string>, pattern = 0): TrkSong => ({ ...s, patterns: s.patterns.map((p, i) => (i === pattern ? { ...p, rows: p.rows.map((r, k) => (rows[k] ? rowOf(rows[k]) : r)) } : p)) });
  const gate = (e: TrkEngine, v = 0) => e.regs[0][v * 7 + 4] & 1;
  /** a song played until a voice is so many frames into a row, and what its gate is after an edit */
  const after = (s: TrkSong, row: number, frame: number, now: TrkSong, more = 1): number => {
    const e = new TrkEngine(s); e.play(); run(e, 2 + 6 * row + frame); tell(e, s, now); run(e, more);
    return gate(e);
  };
  it('lets a note go that is taken away, or ends before the row that is played, and no other', () => {
    const s = song({ 0: 'C-4 01 ...', 4: 'E-4 01 ...', 8: 'G-4 01 ...', 12: '=== .. ...' });
    expect(after(s, 6, 0, written(s, { 4: '=== .. ...' }))).toBe(0);
    expect(after(s, 6, 0, written(s, { 5: '=== .. ...' }))).toBe(0);
    expect(after(s, 6, 0, written(s, { 5: '--- .. E02' }))).toBe(0);
    expect(after(s, 6, 0, written(s, { 7: '=== .. ...' }))).toBe(1);
    // (another note was; this one was moved, or has another pitch)
    expect(after(s, 6, 0, written(s, { 8: '=== .. ...', 0: '--- .. ...' }))).toBe(1);
    expect(after(s, 6, 0, written(s, { 4: '--- .. ...', 5: 'E-4 01 ...' }))).toBe(1);
    expect(after(s, 6, 0, written(s, { 4: '--- .. ...', 3: 'F-4 01 ...' }))).toBe(1);
    // (a cut that waits in the row that is played)
    const cut = song({ 0: 'C-4 01 ...', 2: '--- .. E05' });
    expect(after(cut, 2, 2, written(cut, { 9: 'C-4 01 ...' }))).toBe(1); expect(after(cut, 2, 2, written(cut, { 9: 'C-4 01 ...' }), 4)).toBe(0);
  });
  it('knows a note that sounds on from the round before, or from another pattern', () => {
    const s = song({ 0: '--- .. ...', 14: 'C-4 01 ...' }, 16, x => { x.patterns.push(newPattern(16)); x.scenes[0].rows = 32; x.scenes.push({ ...x.scenes[0], name: 'B', cells: [cell(1), null, null, null] }); });
    for (const row of [18, 34]) {
      expect(after(s, row, 0, written(s, { 5: '--- .. 140' }))).toBe(1);
      expect(after(s, row, 0, written(s, { 14: '--- .. ...' }))).toBe(0);
      expect(after(s, row, 0, written(s, { 14: 'C-4 01 E02' }))).toBe(0);
      expect(after(s, row, 0, written(s, { 15: '=== .. ...' }))).toBe(0);
    }
    expect(after(s, 34, 0, written(s, { 1: '=== .. ...' }, 1))).toBe(0); expect(after(s, 34, 0, written(s, { 6: '=== .. ...' }, 1))).toBe(1);
  });
  it('lets a note sound on that a scene broke off before its pattern let it go', () => {
    // (A plays 16 of its pattern's 32 rows: the note of row 12 sounds on into B, though 20 would have let it go)
    const s = song({ 0: 'C-4 01 ...', 4: '=== .. ...', 12: 'E-4 01 ...', 20: '=== .. ...' }, 32, x => { x.patterns.push(newPattern(16)); x.scenes[0].rows = 16; x.scenes.push({ ...x.scenes[0], name: 'B', cells: [cell(1), null, null, null] }); });
    expect(after(s, 20, 0, s)).toBe(1); expect(after(s, 20, 0, written(s, { 0: 'D-4 01 ...' }))).toBe(1);
    // (an end that is written before that one is there now)
    expect(after(s, 20, 0, written(s, { 14: '=== .. ...' }))).toBe(0); expect(after(s, 20, 0, written(s, { 12: '--- .. ...' }))).toBe(0);
  });
  it('takes a cut that is written once its row is read', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16), cut = written(s, { 4: '--- .. E02' });
    for (const [frame, more] of [[4, 6], [5, 5]]) { expect(after(s, 3, frame, s, more)).toBe(1); expect(after(s, 3, frame, cut, more)).toBe(0); }
    // (not for a key that is held over it)
    const e = new TrkEngine(s); e.play(); run(e, 20); e.noteOn(0, 61, 1); run(e, 5); tell(e, s, cut); run(e, 8); expect(gate(e)).toBe(1);
  });
  it('does not play a note that is taken away once its row is read, or as it waits', () => {
    const s = song({ 0: 'C-4 01 ...', 3: '=== .. ...', 4: 'E-4 01 ...' }), late = song({ 0: 'C-4 01 ...', 4: 'E-4 01 C04' });
    expect(after(s, 3, 5, written(s, { 4: '--- .. ...' }), 6)).toBe(0);
    // (and lets the one before it go, that had no end but that)
    expect(after(late, 4, 1, written(late, { 4: '=== .. ...' }))).toBe(0); expect(after(late, 4, 1, written(late, { 4: '=== .. ...' }), 20)).toBe(0);
    expect(after(late, 4, 1, written(late, { 9: 'E-4 01 ...' }))).toBe(1);
    // (its pitch as it is now)
    const e = new TrkEngine(late); e.play(); run(e, 27); tell(e, late, written(late, { 4: 'G-4 01 C04' })); run(e, 6); expect(freq(e)).toBe(F[55]);
  });
  it('leaves what the hand plays, and does not play what it has just recorded', () => {
    const s = song({ 0: 'C-4 01 ...', 8: '=== .. ...' }), e = new TrkEngine(s);
    e.play(); run(e, 20); e.noteOn(0, 61, 1); run(e, 2); tell(e, s, written(s, { 0: '--- .. ...' })); run(e, 2); expect(gate(e)).toBe(1);
    e.noteOff(0, 61); run(e, 2); expect(gate(e)).toBe(0);
    // (played as row 4 is read already: the note is written there, let go before it, and not heard again)
    const r = new TrkEngine(s); r.play();
    while (!(r.place(0)?.row === 3 && r.count === 1)) r.tick();
    expect(r.nearest(0, true)).toEqual({ pattern: 0, row: 4 });
    r.noteOn(0, 61, 1); r.tick(); r.noteOff(0, 61); tell(r, s, written(s, { 4: 'C-5 01 ...' })); run(r, 6); expect(gate(r)).toBe(0);
  });
  it('has a voice that gets a pattern where the others are in theirs: what the hand plays then is written from the row that sounds', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16), fresh = trkNewPatternIn(s, 0, 1), at = (n: number, loop = true) => { const e = new TrkEngine(s); e.play(0, 0, loop); run(e, n); const none = e.nearest(1); e.setSong(fresh); return [none, e.place(0)?.row, e.place(1)?.row, e.nearest(1)?.row]; };
    // the first frame of row 3, its last but one, when the next row is read, and the round's end
    expect(at(2 + 18 + 1)).toEqual([null, 3, 3, 3]); expect(at(2 + 18 + 5)).toEqual([null, 3, 3, 4]); expect(at(2 + 15 * 6 + 1)).toEqual([null, 15, 15, 15]); expect(at(2 + 15 * 6 + 5)).toEqual([null, 15, 15, 0]); expect(at(2 + 16 * 6 + 1)).toEqual([null, 0, 0, 0]);
    // (before the first row sounds there is none)
    expect(at(1).slice(1)).toEqual([undefined, undefined, 0]);
  });
  it('and also as a scene begins again that the song goes round to itself with, but not as it is come to from another', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16), round = 2 + 15 * 6, at = (now: TrkSong, scene: number, n: number) => { const e = new TrkEngine(now); e.play(); run(e, n); e.setSong(trkNewPatternIn(now, scene, 1)); return [e.scene, e.row, e.place(1)?.row, e.nearest(1)?.row]; };
    for (const n of [round + 5, round + 6 + 1, round + 16 * 6 + 6 + 1]) expect(at(s, 0, n)[2], `${n} frames`).toBe(n === round + 5 ? 15 : 0);
    expect(at(s, 0, round + 1)).toEqual([0, 0, 15, 15]); expect(at(s, 0, round + 5)).toEqual([0, 1, 15, 0]);
    // (two scenes, the last of them again and again: its first round follows the other one's last row)
    const two = { ...s, scenes: [s.scenes[0], { ...s.scenes[0], name: 'Two', cells: [cell(0), null, null, null] }], loop: 1 };
    expect(at(two, 1, round + 1)).toEqual([1, 0, undefined, 0]); expect(at(two, 1, round + 16 * 6 + 1)).toEqual([1, 0, 15, 15]);
  });
  it('writes what the hand plays in the scene that comes where the one that sounds has no pattern for it, and plays it once', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16, x => { x.patterns.push(newPattern(16)); x.scenes = [x.scenes[0], { ...x.scenes[0], name: 'Two', cells: [cell(0), cell(1), null, null] }]; }), last = 2 + 15 * 6;
    // (in the last row, both just before it sounds, when it is read already, and in each frame of it)
    for (let n = last - 5; n <= last + 6; n++) {
      const e = new TrkEngine(s); e.play(); run(e, n);
      const near = e.nearest(1, true); expect(near, `${n} frames`).toEqual(n > last - 2 ? { pattern: 1, row: 0 } : null);
      if (!near) continue;
      e.noteOn(1, 61, 1); run(e, 2); expect(gate(e, 1), `${n} frames`).toBe(1); tell(e, s, written(s, { 0: 'C-5 01 ...' }, 1));
      let off = 0; for (let k = 0; k < 14; k++) { e.tick(); off += gate(e, 1) ? 0 : 1; } expect(off, `${n} frames`).toBe(0);
    }
  });
  it('and in the last row of a song that ends, for as long as that sounds', () => {
    // (that it ends is known when the row is read, two frames before)
    const s = { ...song({ 0: 'C-4 01 ...' }, 4), loop: -1 }, end = 2 + 4 * 6, near = (n: number, now = s) => { const e = new TrkEngine(now); e.play(); run(e, n); e.setSong(trkNewPatternIn(now, now.scenes.length - 1, 1)); return e.nearest(1, true)?.row; };
    expect(Array.from({ length: 6 }, (_, i) => near(end - 6 + i + 1))).toEqual([3, 3, 3, 3, undefined, undefined]);
    expect(near(end + 5)).toBeUndefined();
    const two = { ...s, scenes: [s.scenes[0], { ...s.scenes[0], name: 'Two' }] };
    expect(Array.from({ length: 4 }, (_, i) => near(end + 18 + i + 1, two))).toEqual([3, 3, 3, 3]);
  });
  it('knows the pattern a scene got of its own in the same edit', () => {
    const s = song({ 0: 'C-4 01 ...' }, 16, x => { x.scenes[0].cells = [cell(0), cell(0), null, null]; }), own = { ...written(s, {}), patterns: [s.patterns[0], { ...s.patterns[0], rows: s.patterns[0].rows.map(() => emptyRow()) }] };
    own.scenes = [{ ...s.scenes[0], cells: [cell(1), cell(0), null, null] }];
    const e = new TrkEngine(s); e.play(); run(e, 20); tell(e, s, own); run(e, 1); expect([gate(e), gate(e, 1)]).toEqual([0, 1]);
  });
  it('stops a sample whose hit is taken away', () => {
    const s = song({ 0: 'C-4 01 ...', 8: 'C-4 02 ...' }, 16, x => { x.scenes[0].cells = [null, null, null, cell(0)]; x.samples = [sound(9000), sound(90, { loop: 0 })]; });
    const plays = (row: number, now: TrkSong) => { const e = new TrkEngine(s); e.play(); run(e, 2 + 6 * row); tell(e, s, now); return e.digi.sample; };
    expect(plays(2, written(s, { 0: '--- .. ...' }))).toBe(-1); expect(plays(2, written(s, { 8: '--- .. ...' }))).toBe(0);
    expect(plays(10, written(s, { 8: '=== .. ...' }))).toBe(-1); expect(plays(10, written(s, { 9: '=== .. ...' }))).toBe(-1); expect(plays(10, written(s, { 0: '--- .. ...' }))).toBe(1);
  });
  it('gives the speed and the volume of a row whose note a key is held over', () => {
    const e = new TrkEngine(song({ 0: 'C-4 01 ...', 4: 'E-4 .. F0C', 5: '--- .. D07', 6: '--- .. 10F' }));
    e.play(); run(e, 20); e.noteOn(0, 61, 1); run(e, 30);
    expect(e.speeds).toEqual([12, 12]); expect(e.regs[0][0x18] & 15).toBe(7); expect(freq(e)).toBe(F[60]);
    const d = new TrkEngine(song({}, 16, s => { s.patterns[0].rows[4] = rowOf('C-4 01 F0C'); s.scenes[0].cells = [null, null, null, cell(0)]; s.samples = [sound(50)]; }));
    d.play(); run(d, 20); d.noteOn(3, 49, 1); run(d, 12); expect(d.speeds).toEqual([12, 12]);
  });
});

describe('the sound', () => {
  it('goes on with the sample that plays when another is taken away, and stops one that is', () => {
    const s = song({}, 64, x => { x.patterns[0].rows[0] = rowOf('C-4 02 ...'); x.scenes[0].cells = [null, null, null, { pattern: 0, transpose: 0 }]; x.samples = [sound(50), sound(8000)]; });
    const p = new TrkPlayer(s, 44100); p.engine.play(); p.run(200_000);
    const at = p.samplePlace, now = tell(p, s, trkDeleteSample(s, 0).song); expect(at).toBeGreaterThan(0.1); expect(p.samplePlace).toBe(at);
    p.run(100_000); expect(p.samplePlace).toBeGreaterThan(at);
    tell(p, now, trkDeleteSample(now, 0).song); p.run(20_000); expect(p.samplePlace).toBe(-1);
  });
  it('has no samples while their channel is muted, and has them again where they are then', () => {
    const s = song({}, 64, x => { x.models = [6581, 6581]; x.patterns[0].rows[0] = rowOf('C-4 01 ...'); x.scenes[0].cells = [null, null, null, { pattern: 0, transpose: 0 }]; x.samples = [sound(160, { loop: 0 })]; });
    const p = new TrkPlayer(s, 44100), swing = () => { const x = p.run(100_000).left.subarray(2000); return Math.max(...x) - Math.min(...x); };
    p.engine.play(); p.run(300_000); const loud = swing();
    p.setMuted(8); p.run(300_000); const quiet = swing(); expect(p.samplePlace).toBeGreaterThanOrEqual(0);
    p.engine.noteOn(3, 49, 1); p.run(300_000); expect(Math.max(quiet, swing())).toBeLessThan(loud / 20);
    p.setMuted(0); p.run(300_000); expect(swing()).toBeGreaterThan(loud * 0.8);
  });
  it('goes on when a SID is taken away in the middle of a frame', () => {
    const one = song({ 0: 'C-4 01 ...' }), two = tidySong({ ...one, sids: 2 });
    for (let at = 200; at < 3000; at += 130) {
      const p = new TrkPlayer(two, 44100);
      p.engine.play(); p.run(19656 * 3 + at); p.setSong(one);
      expect(p.run(19656).left.length).toBeGreaterThan(800);
    }
  });
  it('has the pitch of its note, on one SID or two, and a sample through the volume', () => {
    const s = song({ 0: 'A-4 01 ...' }, 64);
    const x = songSound(s, 48_000, 0.5).left;
    let up = 0; for (let i = 6000; i < 18_000; i++) if (x[i - 1] < 0 && x[i] >= 0) up++;
    expect(Math.abs(up * 4 - 440)).toBeLessThan(8);
    const two = tidySong({ ...s, sids: 2, scenes: [{ rows: 64, cells: [null, null, null, { pattern: 0, transpose: 0 }, null, null, null] }] });
    const y = songSound(two, 48_000, 0.5), loud = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(loud(y.right)).toBeGreaterThan(loud(y.left) * 2);
    const d = tidySong({ ...s, models: [6581, 6581], samples: [{ name: 's', pcm: Int8Array.from({ length: 4000 }, (_, i) => (i % 16 < 8 ? 100 : -100)), pcmRate: 8000, rate: 8000, from: 0, to: 4000, gain: 100, loop: -1 }], scenes: [{ rows: 64, cells: [null, null, null, { pattern: 0, transpose: 0 }] }] });
    d.patterns[0].rows[0] = { note: 49, ins: 1, cmd: 0, arg: 0 };
    const p = new TrkPlayer(d, 48_000); p.engine.play();
    expect(loud(p.run(300_000).left)).toBeGreaterThan(0.05); expect(p.samplePlace).toBeGreaterThan(0.3);
    p.run(400_000); expect(p.samplePlace).toBe(-1);
  });
});
void CMD; void newInstrument;

describe('what is turned by hand', () => {
  const turn = (e: TrkEngine, t: Partial<TrkTurned>) => { e.knobs = { ...NOT_TURNED, ...t }; }, one = { frames: 1, wave: 0x41, pitch: 0, abs: false };
  /** a song of one voice whose instrument is plain: a pulse, no vibrato, no filter */
  const plain = (i: Partial<TrkInstrument> = {}, rows: Record<number, string> = { 0: 'A-4 01 ...' }) => new TrkEngine(song(rows, 64, s => Object.assign(s.instruments[0], { test: false, steps: [one], stepLoop: 0, pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 } }, i)));
  const width = (e: TrkEngine) => e.regs[0][2] | (e.regs[0][3] << 8), semitones = (f: number, of: number) => 12 * Math.log2(f / of);
  /** the registers of so many frames */
  const heard = (e: TrkEngine, n: number) => Array.from({ length: n }, () => { e.tick(); return [...e.regs[0]]; });
  const filter = (e: TrkEngine) => { const r = e.regs[0]; return { cut: (r[0x16] << 3) | (r[0x15] & 7), res: r[0x17] >> 4, route: r[0x17] & 7, mode: (r[0x18] >> 4) & 7 }; };

  it('is nothing in the song: all of it at nothing, the registers are those of a song nobody touches', () => {
    const a = plain({ vibrato: { delay: 3, speed: 6, depth: 5 } }), b = plain({ vibrato: { delay: 3, speed: 6, depth: 5 } });
    a.play(); b.play(); turn(b, { who: 63, voices: 7, mode: 4 }); expect(heard(b, 90)).toEqual(heard(a, 90));
    // (and turned and put back it is as if it had not been)
    turn(b, { who: 63, bend: 7, vibrato: 1, pulse: 900, cutoff: -900, resonance: 9 }); heard(b, 20); heard(a, 20); turn(b, {}); expect(heard(b, 60)).toEqual(heard(a, 60));
  });
  it('bends the voices it is for, whatever plays on them, and no pitch that is fixed', () => {
    const e = plain(); e.play(); run(e, 6); const f = freq(e); turn(e, { bend: 12 }); run(e, 1); expect(freq(e)).toBe(f);
    turn(e, { bend: 12, who: 1 }); run(e, 1); expect(freq(e)).toBe(f * 2); turn(e, { bend: 12, who: 6 }); run(e, 1); expect(freq(e)).toBe(f); turn(e, { bend: -12, who: 63 }); run(e, 1); expect(Math.abs(freq(e) - f / 2)).toBeLessThanOrEqual(1);
    const d = plain({ steps: [{ ...one, pitch: 40, abs: true }] }); d.play(); run(d, 6); const g = freq(d); turn(d, { bend: 12, vibrato: 1, who: 63 }); run(d, 3); expect(freq(d)).toBe(g);
    // (not over the highest the chip has)
    turn(e, { bend: 48, who: 63 }); run(e, 1); expect(freq(e)).toBe(0xffff);
  });
  it('sways the pitch as far up as down, six times a second', () => {
    for (const depth of [0.25, 1, 2]) {
      const e = plain(); e.play(); run(e, 6); const f = freq(e); turn(e, { vibrato: depth, who: 1 });
      const at = Array.from({ length: 48 }, () => { run(e, 1); return semitones(freq(e), f); });
      expect(Math.max(...at)).toBeCloseTo(depth, 1); expect(Math.min(...at)).toBeCloseTo(-depth, 1); expect(Math.abs(at.reduce((n, x) => n + x, 0) / 48)).toBeLessThan(0.02);
      // (round in eight frames, and the other way after four)
      expect(at.slice(8).every((x, i) => Math.abs(x - at[i]) < 0.001)).toBe(true); expect(at.slice(4).every((x, i) => Math.abs(x + at[i]) < 0.02)).toBe(true);
    }
  });
  it('makes the instrument\'s own vibrato larger, in time with it', () => {
    const own = { vibrato: { delay: 0, speed: 5, depth: 8 } }, a = plain(own), b = plain(own); a.play(); b.play(); run(a, 6); run(b, 6); turn(b, { vibrato: 0.5, who: 1 });
    const f = F[58], x = heard(a, 80).map(r => semitones(r[0] | (r[1] << 8), f)), y = heard(b, 80).map(r => semitones(r[0] | (r[1] << 8), f)), top = (v: number[]) => Math.max(...v) - Math.min(...v);
    expect(top(x)).toBeGreaterThan(0.3); expect(top(y)).toBeCloseTo(top(x) + 1, 1);
    // (each frame is as far from the middle or farther, never pulled back)
    const mid = (Math.max(...x) + Math.min(...x)) / 2; expect(x.every((v, i) => Math.abs(y[i] - mid) >= Math.abs(v - mid) - 0.03)).toBe(true);
  });
  it('makes the pulse wider and narrower, to where it is hardly heard, and not past where the instrument has it', () => {
    const e = plain(); e.play(); run(e, 6); expect(width(e)).toBe(0x800); turn(e, { pulse: 0x300, who: 1 }); run(e, 1); expect(width(e)).toBe(0xb00); turn(e, { pulse: -0x300, who: 1 }); run(e, 1); expect(width(e)).toBe(0x500);
    turn(e, { pulse: 4095, who: 1 }); run(e, 1); expect(width(e)).toBe(0xf5f); turn(e, { pulse: -4095, who: 1 }); run(e, 1); expect(width(e)).toBe(0xa0);
    const thin = plain({ pulse: { points: [{ t: 0, v: 0x40 }], loop: -1 } }); thin.play(); run(thin, 6); turn(thin, { pulse: -4095, who: 1 }); run(thin, 1); expect(width(thin)).toBe(0x40); turn(thin, { pulse: 0x20, who: 1 }); run(thin, 1); expect(width(thin)).toBe(0x60);
  });
  it('moves the filter the song uses, and no voices in it', () => {
    const e = plain({ filter: { use: 'own', mode: 1, resonance: 6, cutoff: { points: [{ t: 0, v: 0x300 }], loop: -1 } } }); e.play(); run(e, 6); const was = filter(e);
    expect(was).toMatchObject({ route: 1, mode: 1 }); turn(e, { cutoff: 0x200, resonance: 4, mode: 4, voices: 6 }); run(e, 1); expect(filter(e)).toEqual({ ...was, cut: was.cut + 0x200, res: was.res + 4 });
    turn(e, { cutoff: -2047, resonance: -15 }); run(e, 1); expect(filter(e)).toEqual({ ...was, cut: 0, res: 0 }); turn(e, { cutoff: 2047, resonance: 15 }); run(e, 1); expect(filter(e)).toEqual({ ...was, cut: 0x7ff, res: 15 });
    // (held by the hand it is moved from there)
    e.sweep = { cutoff: 0x400, resonance: 3, mode: 2, voices: 5 }; turn(e, { cutoff: 0x100, resonance: 1 }); run(e, 1); expect(filter(e)).toEqual({ cut: 0x500, res: 4, route: 5, mode: 2 });
  });
  it('comes unheard where the song uses no filter: wide open, with the voices it is for', () => {
    const e = plain(); e.play(); run(e, 6); expect(filter(e).route).toBe(0);
    turn(e, { cutoff: -1, voices: 5 }); run(e, 1); expect(filter(e)).toEqual({ cut: 0x7fe, res: 0, route: 5, mode: 1 }); turn(e, { cutoff: -0x700, voices: 5 }); run(e, 1); expect(filter(e).cut).toBe(0xff);
    turn(e, { cutoff: 1, mode: 4, voices: 2 }); run(e, 1); expect(filter(e)).toEqual({ cut: 1, res: 0, route: 2, mode: 4 }); turn(e, {}); run(e, 1); expect(filter(e).route).toBe(0);
  });
  it('of two SIDs each has what is for its own voices', () => {
    const one = plain().song, cell = one.scenes[0].cells[0], e = new TrkEngine(tidySong({ ...one, sids: 2, scenes: [{ ...one.scenes[0], cells: [cell, null, null, null, cell, null, null] }] })); e.play(); run(e, 6);
    const at = () => [e.regs[0][0] | (e.regs[0][1] << 8), e.regs[1][7] | (e.regs[1][8] << 8)], [f, g] = at(); expect(g).toBe(f);
    turn(e, { bend: 12, who: 16 }); run(e, 1); expect(at()).toEqual([f, f * 2]); turn(e, { bend: 12, who: 1 }); run(e, 1); expect(at()).toEqual([f * 2, f]);
    turn(e, { cutoff: -0x100, voices: 0b010001 }); run(e, 1); expect(e.regs.map(r => [r[0x17] & 7, (r[0x18] >> 4) & 7])).toEqual([[1, 1], [2, 1]]);
  });
});
