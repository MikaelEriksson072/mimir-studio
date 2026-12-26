/* SidTracker's 6510 player (spec 10.10): its registers held against the engine's after every frame, the song read back
 * from its .sid, and the samples as a C64 plays them.
 * TRK_SONGS=500 TRK_SEED=1000 tries that many random songs from that seed on. */
import { C64, POWER_ON, standInRoms } from '@mimir/sindri';
import { describe, expect, it } from 'vitest';
import { parsePsid } from '../src/c64/psid';
import { TunePlayer } from '../src/c64/tune-player';
import { trkFromSid } from '../src/tracker/decode-sid';
import { TrkEngine } from '../src/tracker/engine';
import { trkCompile } from '../src/tracker/export-tables';
import { trkBareCpu, trkExport, trkPrgFile, trkSidFile, type TrkExport } from '../src/tracker/player-6510';
import { BEND_MAX, newInstrument, newPattern, newSong, rowOf, sampleNibbles, samplePeriod, SECOND_SID, tidySong, trkClock, type TrkInstrument, type TrkSample, type TrkSong } from '../src/tracker/song';
import { assemble } from '../src/verify/kick-subset-assembler';

const h = (v: number) => v.toString(16).padStart(2, '0');

/** the first frame whose registers differ, in words ('' : none): the player's bytes on a bare CPU and the engine */
function differs(song: TrkSong, x: TrkExport, frames: number): string {
  const mem = new Uint8Array(0x10000); mem.set(x.data, x.load);
  const c = trkBareCpu(mem), e = new TrkEngine(song);
  c.io.fill(0x55); e.play(); c.call(x.init);
  for (let f = 1; f <= frames; f++) {
    e.tick(); c.call(x.play);
    for (let s = 0; s < song.sids; s++) for (let r = 0; r < 25; r++) {
      const v = c.io[(s ? song.address2 : 0xd400) - 0xd000 + r];
      if (v !== e.regs[s][r] && !(r === 0x18 && s === 0 && x.rsid)) return `frame ${f}, SID ${s + 1}, register $${h(r)}: $${h(v)}, the engine has $${h(e.regs[s][r])}`;
    }
    if (x.rsid) {
      // (nothing plays here, as there is no timer: what is started and stopped is seen in CIA 2's registers)
      const d = e.digi, smp = song.samples[d.sample], on = !!smp && sampleNibbles(smp).data.length > 0, want = on ? samplePeriod(smp.rate, d.note, trkClock(song)) - 1 : -1;
      const has = c.io[0xd0e] === 0x11 ? c.io[0xd04] | (c.io[0xd05] << 8) : -1;
      if (has !== want) return `frame ${f}: the samples' timer has ${has}, not ${want}`;
    }
  }
  return '';
}
/** the first frame in which two songs do not leave the same registers ('' : none) */
function unlike(a: TrkSong, b: TrkSong, frames: number): string {
  const x = new TrkEngine(a), y = new TrkEngine(b);
  x.play(); y.play();
  for (let f = 1; f <= frames; f++) {
    x.tick(); y.tick();
    for (let s = 0; s < a.sids; s++) for (let r = 0; r < 25; r++) if (x.regs[s][r] !== y.regs[s][r]) return `frame ${f}, SID ${s + 1}, register $${h(r)}: $${h(x.regs[s][r])} and $${h(y.regs[s][r])}`;
    if ((x.digi.sample < 0) !== (y.digi.sample < 0) || (x.digi.sample >= 0 && x.digi.note !== y.digi.note)) return `frame ${f}: the samples`;
  }
  return '';
}
/** both ways through the player: as it plays, and as it is read back */
function check(song: TrkSong, frames = 1500, opts: { at?: number; zp?: number } = {}): TrkExport {
  const x = trkExport(song, opts);
  expect(differs(song, x, frames)).toBe('');
  expect(x.warnings.filter(w => /fault/.test(w))).toEqual([]);
  const back = trkFromSid(trkSidFile(song, opts));
  expect(back).not.toBeNull();
  expect(unlike(song, back!, frames)).toBe('');
  return x;
}

const ins = (more: Partial<TrkInstrument>): TrkInstrument => ({ ...newInstrument(), ...more });
/** a song whose first voices play these rows, a pattern each */
function song(voices: Record<number, string>[], instruments: TrkInstrument[], more: Partial<TrkSong> = {}, len = 16): TrkSong {
  const s = newSong();
  const patterns = voices.map(v => { const p = newPattern(len); for (const [k, t] of Object.entries(v)) p.rows[+k] = rowOf(t); return p; });
  return tidySong({ ...s, instruments, patterns, scenes: [{ name: '', rows: len, cells: [...[0, 1, 2].map(k => (patterns[k] ? { pattern: k, transpose: 0 } : null)), null] }], ...more });
}

// ---- random songs ---------------------------------------------------------------------------------------------------
/** (`big`: with instruments of so many steps and handles that they are in more tables than one; `fine`: with late notes
 *  and instruments with fine tuning, and when `big` more of them than a byte of a row can say; `bent`: with pitch curves) */
function randomSong(seed: number, big = false, fine = false, bent = false): TrkSong {
  let a = seed * 0x9e3779b1 | 0;
  const rnd = () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const n = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)), yes = (p: number) => rnd() < p, of = <T>(x: readonly T[]): T => x[n(0, x.length - 1)];
  const cmds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0xa, 0xd, 0xe, 0xf].filter(() => yes(0.6)).concat(fine && yes(0.8) ? [0xc, 0xc, 0xc] : []), tuned = fine && yes(0.7), busy = rnd() * 0.9, sids = yes(0.35) ? 2 : 1, plain = yes(0.2);
  const curve = (max: number, min = 0) => {
    const k = plain ? 1 : n(big ? 8 : 1, yes(0.1) || big ? 24 : 5), points: { t: number; v: number }[] = [];
    for (let i = 0, t = 0; i < k; i++, t += yes(0.2) ? n(1, 254) : n(1, 12)) points.push({ t, v: yes(0.2) ? of([min, max]) : n(min, max) });
    return { points, loop: yes(0.5) ? n(-1, k - 1) : -1 };
  };
  const legato = yes(0.4), filter = yes(0.6), on = yes(0.4), vib = yes(0.6);
  const instruments = Array.from({ length: big ? (fine ? n(64, 120) : n(50, 63)) : n(1, 8) }, (_, i) => ({
    name: `i${i}`, ad: n(0, 255), sr: n(0, 255), restart: legato ? of(['hard', 'soft', 'legato']) : of(['hard', 'soft']), test: yes(0.7),
    steps: Array.from({ length: n(1, plain ? 1 : big ? 40 : 6) }, () => { const abs = yes(0.15); return { frames: yes(0.05) ? n(200, 254) : n(1, 6), wave: yes(0.8) ? of([0x11, 0x21, 0x41, 0x81, 0x10, 0x15, 0x43]) : n(0, 255), pitch: abs ? n(0, 95) : n(-48, 48), abs }; }),
    stepLoop: n(-1, 6), pulse: curve(0xfff), pulseGoesOn: on && yes(0.5), tune: tuned ? n(-15, 15) : 0,
    ...(bent && yes(0.7) ? { bend: yes(0.5) ? curve(BEND_MAX, -BEND_MAX) : curve(40, -40) } : {}),
    vibrato: { speed: vib ? n(0, 9) : 0, depth: n(0, 15), delay: of([0, 0, 1, 2, 3, 12, 255]) },
    filter: { use: filter ? of(big ? ['own', 'own', 'own', 'own', 'join', 'off'] : ['off', 'own', 'join']) : 'off', mode: n(0, 7), resonance: n(0, 15), cutoff: curve(0x7ff) },
  }));
  const patterns = Array.from({ length: n(1, 12) }, () => ({
    name: '', rows: Array.from({ length: of([1, 2, 3, 5, 8, 16, 16, 32, 64, 128]) }, () => {
      if (!yes(busy)) return {};
      const cmd = yes(0.5) && cmds.length ? of(cmds) : 0;
      return { note: yes(0.7) ? (yes(0.12) ? 97 : yes(0.8) ? n(25, 72) : n(1, 96)) : 0, ins: yes(0.4) ? (yes(0.03) ? 40 : n(1, instruments.length)) : 0, cmd, arg: cmd === 0xf ? n(3, 12) : cmd === 0xe ? n(0, 9) : cmd === 0xc && yes(0.9) ? n(0, 12) : cmd === 3 && yes(0.2) ? 0 : n(0, 255) };
    }),
  }));
  const scenes = Array.from({ length: n(1, 7) }, () => ({ rows: yes(0.1) ? n(1, 256) : of([1, 4, 7, 16, 16, 32, 48]), cells: Array.from({ length: sids * 3 + 1 }, () => (yes(0.8) ? { pattern: n(0, patterns.length - 1), transpose: yes(0.6) ? 0 : n(-48, 48) } : null)) }));
  if (big) {
    // (first all instruments, a third of them in each voice: one that is not played is not in the file)
    for (let v = 0; v < 3; v++) patterns.push({ name: '', rows: Array.from({ length: fine ? 200 : 105 }, (_, k) => { const i = Math.floor(k / 5) * 3 + v; return k % 5 || i >= instruments.length ? {} : { note: 30 + i, ins: i + 1, cmd: 0, arg: 0 }; }) as typeof patterns[number]['rows'] });
    scenes.unshift({ rows: fine ? 200 : 105, cells: Array.from({ length: sids * 3 + 1 }, (_, v) => (v < sids * 3 ? { pattern: patterns.length - 3 + (v + (v > 2 ? 1 : 0)) % 3, transpose: 0 } : null)) });
  }
  return tidySong({
    title: `Random ${seed}`, author: 'A machine', sids, address2: of([0xd420, 0xd420, 0xd500, 0xde00, 0xd440, 0xd7e0, 0xdf20]), clock: of(['pal', 'ntsc']), models: [of([6581, 8580]), of([6581, 8580])],
    speed: yes(0.5) ? [n(3, 8), n(3, 8)] : [n(3, 6)], volume: n(0, 15), instruments, patterns, scenes, loop: n(-1, scenes.length - 1),
    samples: yes(0.3) ? Array.from({ length: n(1, 4) }, (_, i) => sample(yes(0.1) ? 0 : n(1, 90), { rate: of([8000, 8000, 4000 + i]), loop: n(-1, 40) })) : [],
  });
}

describe('the 6510 player and the engine', () => {
  it('leave the same registers for a plain song', () => {
    const x = check(song([{ 0: 'A-4 01 ...', 4: 'C-5 .. ...', 6: '=== .. ...', 8: 'E-3 01 ...' }], [newInstrument()]));
    expect([x.load, x.init, x.play]).toEqual([0x1000, 0x1000, 0x1003]); expect(x.size).toBe(x.data.length); expect(x.end).toBe(0x1000 + x.size - 1);
    // what the song does not ask for is not there
    expect(x.source).not.toMatch(/vibrato|cutoff goes on|nmi/); expect(x.rasterLines.worst).toBeLessThan(18);
  });
  it('do so for every command', () => {
    const lead = ins({ vibrato: { speed: 4, depth: 5, delay: 3 }, filter: { use: 'own', mode: 1, resonance: 9, cutoff: { points: [{ t: 0, v: 0x600 }, { t: 20, v: 0x100 }, { t: 25, v: 0x333 }], loop: 1 } } });
    const x = check(song([
      { 0: 'C-4 01 120', 1: '--- .. 2FF', 2: '--- .. 47A', 3: 'E-4 .. 305', 5: 'C-3 02 3FF', 7: '--- .. 302', 9: 'A-5 .. 300', 10: '--- .. 400', 12: '=== 02 E03', 14: 'C-4 .. E00' },
      { 0: 'C-2 02 5A9', 1: '--- .. 6F1', 2: '--- .. 721', 3: '--- .. 700', 4: 'G-2 .. 881', 5: '--- .. 8FF', 6: '--- .. 97F', 8: '--- .. AF1', 9: '--- .. A00', 11: 'D-2 01 714', 13: 'D-2 .. 455' },
      { 0: 'C-1 03 D07', 2: '--- .. F03', 6: '--- .. F09', 7: 'B-7 .. DFF', 9: 'C-0 01 E02', 12: 'C-6 01 E01' },
    ], [lead, ins({ pulse: { points: [{ t: 0, v: 0 }, { t: 1, v: 4095 }, { t: 100, v: 3 }], loop: 0 } }), ins({ test: false, restart: 'soft', filter: { ...lead.filter, use: 'join' } })]));
    expect(x.rasterLines.worst).toBeLessThan(30);
  });
  it('do so for notes that are late in their row', () => {
    const vib = ins({ vibrato: { speed: 3, depth: 9, delay: 1 }, tune: -3, restart: 'hard' }), leg = ins({ restart: 'legato', test: false, tune: 15 }), on = ins({ pulseGoesOn: true, pulse: { points: [{ t: 0, v: 0 }, { t: 90, v: 4000 }], loop: 0 } });
    const rows = { 0: 'C-4 01 C04', 1: 'E-4 02 C01', 2: 'G-4 .. C03', 3: 'C-5 01 ...', 4: 'D-5 .. C05', 5: 'D-5 .. 1FF', 6: '--- .. C02', 7: 'E-4 .. C3F', 8: 'F-4 03 C02', 9: 'F-4 .. 320', 10: 'A-4 .. CFF', 11: '=== .. C02', 12: 'C-4 03 C00', 13: '--- .. 454', 14: 'B-7 01 C02', 15: '--- 02 E02' };
    for (const speed of [[6, 6], [3, 3], [4, 3], [9, 5]] as [number, number][]) for (const list of [[vib, leg, on], [ins({ tune: 7 }), ins({ tune: -15 }), ins({})], [ins({}), ins({ restart: 'soft' }), ins({ test: false })]]) {
      const x = check(song([rows, { 0: 'C-2 01 C01', 3: 'C-3 02 C02', 9: 'C-0 03 C04' }], list, { speed }), 500);
      expect(x.data[11]).toBe(3); expect(x.rasterLines.worst).toBeLessThan(40);
    }
    // where the notes begin: so many frames into their row, and with the row after them two frames before that at the latest
    const e = new TrkEngine(song([{ 0: 'C-4 01 C03', 2: 'C-4 01 C09', 4: 'E-4 01 ...' }], [ins({ restart: 'soft' })], {}, 8)), begins: number[] = [];
    e.play();
    for (let f = 0, was = 0; f < 40; f++) { e.tick(); const at = e.regs[0][4] === 9 || (was === 0 && (e.regs[0][4] & 1)) ? f : -1; if (at >= 0) begins.push(at - 2); was = e.regs[0][4] & 1; }
    expect(begins).toEqual([3, 16, 24]);
  });
  it('give a late note its envelope from the beginning, however late it is and whatever sets the length of its row', () => {
    const list = [ins({ restart: 'hard', ad: 0x09, sr: 0xa9, test: false })];
    /** the frames with the gate let go before the second note, and the frame of its row it starts in */
    const second = (s: TrkSong, row: number): [number, number] => {
      check(s, 300);
      const e = new TrkEngine(s), gate: number[] = []; e.play();
      for (let f = 0; f < 60; f++) { e.tick(); gate.push(e.regs[0][4] & 1); }
      const off = gate.indexOf(0, gate.indexOf(1)), on = gate.indexOf(1, off);
      return [on - off, on - 2 - row];
    };
    for (const [speed, late, at] of [[6, 1, 1], [6, 4, 4], [6, 5, 4], [6, 6, 4], [6, 0x20, 4], [3, 1, 1], [3, 2, 1], [4, 9, 2], [12, 8, 8]])
      expect(second(song([{ 0: 'C-4 01 ...', 1: `E-4 .. C${h(late).toUpperCase()}` }], list, { speed: [speed, speed] }), speed), `${speed} ${late}`).toEqual([2, at]);
    // a swing's short row, and a row that another voice makes longer or shorter
    expect(second(song([{ 0: 'C-4 01 ...', 1: 'E-4 .. C09' }], list, { speed: [8, 4] }), 8)).toEqual([2, 2]);
    expect(second(song([{ 0: 'C-4 01 ...', 1: 'E-4 .. C09' }, {}, { 1: '--- .. F0C' }], list), 6)).toEqual([2, 9]);
    expect(second(song([{ 0: 'C-4 01 ...', 1: 'E-4 .. C09' }, {}, { 1: '--- .. F04' }], list), 6)).toEqual([2, 2]);
  });
  it('tune an instrument by the same part of a semitone at every pitch', () => {
    const cents = (tune: number, rows: Record<number, string>, pitch: number, frame: number) => {
      const make = (t: number) => song([rows], [ins({ tune: t, vibrato: { speed: 0, depth: 0, delay: 0 }, steps: [{ frames: 1, wave: 0x41, pitch, abs: false }], stepLoop: -1 })]), at = (s: TrkSong) => { const e = new TrkEngine(s); e.play(); for (let f = 0; f < frame; f++) e.tick(); return e.regs[0][0] | (e.regs[0][1] << 8); };
      check(make(tune), 300);
      return 1200 * Math.log2(at(make(tune)) / at(make(0)));
    };
    for (const pitch of [0, 12, 24, -12, -24]) { expect(cents(-8, { 0: 'C-5 01 ...' }, pitch, 10), `${pitch}`).toBeCloseTo(-24, -1); expect(cents(8, { 0: 'C-5 01 ...' }, pitch, 10), `${pitch}`).toBeCloseTo(25, -1); }
    // the note that a glide comes to, and the highest there is
    expect(cents(-8, { 0: 'C-6 01 ...', 2: 'C-3 .. 3FF' }, 0, 90)).toBeCloseTo(-24, -1); expect(cents(8, { 0: 'C-3 01 ...', 2: 'C-6 .. 3FF' }, 0, 90)).toBeCloseTo(25, -1);
    expect(cents(15, { 0: 'C-7 01 ...' }, 12, 10)).toBe(0);
    // and a glide goes on from where the pitch is
    const e = new TrkEngine(song([{ 0: 'C-6 01 ...', 2: 'C-3 .. 301' }], [ins({ tune: 15 })])), f: number[] = []; e.play();
    for (let k = 0; k < 40; k++) { e.tick(); f.push(e.regs[0][0] | (e.regs[0][1] << 8)); }
    for (let k = 8; k < 39; k++) expect(Math.abs(f[k + 1] - f[k])).toBeLessThanOrEqual(4);
  });
  it('glide the same way under a pitch curve, whatever step sounds as the glide begins', () => {
    const at = (...v: number[]) => ({ points: v.map((x, k) => ({ t: k * 9, v: x * 32 })), loop: v.length > 1 ? 0 : -1 }), steps = [0, 12, -5].map(pitch => ({ frames: 1, wave: 0x41, pitch, abs: false })), own = { frames: 1, wave: 0x11, pitch: 40, abs: true };
    const rows = { 0: 'C-3 01 ...', 2: 'G-3 .. 320', 4: 'C-2 .. 340', 7: 'C-5 .. 3FF', 8: 'A-4 .. 300', 9: 'B-6 .. 310', 11: 'C-0 .. 3FF', 13: 'D-3 02 ...', 14: 'A-3 .. 318' };
    for (const bend of [at(24), at(-12), at(0, 24, 0), at(-3.5, 7.25), at(48), at(-48)]) for (const tune of [0, -9]) for (const s of [steps.slice(0, 1), steps, [...steps, own], [own]]) {
      const x = check(song([rows, { ...rows, 3: 'E-3 .. 308' }, { 0: 'E-4 02 ...', 3: 'C-4 .. 304' }], [ins({ bend, tune, steps: s, stepLoop: 0 }), ins({ tune })], { speed: [5, 4] }), 400);
      expect(x.data[11]).toBe(4);
    }
    // (both notes at an end of the range as the glide begins: nothing is left of the way)
    for (const [v, ...n] of [[-48, 'F#1', 'F#2'], [-48, 'C-1', 'G-1'], [24, 'C-6', 'C-7']] as [number, string, string][]) check(song([{ 0: `${n[0]} 01 ...`, 13: `${n[1]} .. 302` }], [ins({ bend: { points: [{ t: 0, v: 0 }, { t: 60, v: v * 32 }, { t: 254, v: v * 32 + 8 }], loop: -1 } })]), 200);
  });
  it('have no code for late notes, fine tuning and many instruments in a song without them', () => {
    const x = check(song([{ 0: 'C-4 01 123', 2: 'E-4 .. 465' }], [newInstrument()]));
    expect(x.source).not.toMatch(/\blag\b|tun(e|ing)|LATE|semitone:|byte of its own/); expect(x.data[11]).toBe(1);
  });
  it('do so for every kind of instrument', () => {
    const steps = [{ frames: 2, wave: 0x81, pitch: 60, abs: true }, { frames: 1, wave: 0x40, pitch: -48, abs: false }, { frames: 254, wave: 0x15, pitch: 48, abs: false }];
    const sweep = { points: [{ t: 0, v: 0x123 }, { t: 7, v: 0xabc }, { t: 261, v: 0x7ff }, { t: 262, v: 0 }], loop: 1 };
    const list = [
      ins({ steps, stepLoop: 1, restart: 'legato', pulse: sweep, pulseGoesOn: true }), ins({ steps, stepLoop: -1, restart: 'legato', test: false, pulse: sweep }),
      ins({ steps: steps.slice(0, 1), stepLoop: 0, restart: 'soft', pulseGoesOn: true, pulse: sweep, vibrato: { speed: 1, depth: 15, delay: 0 } }),
    ];
    for (const [i, j] of [[1, 1], [1, 2], [2, 1], [3, 1], [3, 3], [2, 3]]) {
      const v = { 0: `C-4 0${i} ...`, 2: 'E-4 .. E05', 3: 'E-4 .. ...', 5: `G-4 0${j} ...`, 6: `--- 0${i} ...`, 9: 'B-4 .. ...', 11: `=== 0${j} ...`, 12: `C-7 0${i} 340`, 14: `C-6 0${j} 340` };
      check(song([v, { ...v, 7: '--- .. 844' }], list));
      check(song([v], list, { sids: 2, address2: 0xde00, scenes: [{ name: '', rows: 16, cells: [null, { pattern: 0, transpose: -48 }, null, null, { pattern: 0, transpose: 40 }, { pattern: 0, transpose: 0 }, null] }] }));
    }
  });
  it('do so over scenes: patterns that go round, are cut or are not there, a loop into the song, an end', () => {
    const cell = (pattern: number, transpose = 0) => ({ pattern, transpose });
    for (const loop of [-1, 0, 1, 2]) {
      const s = song([{ 0: 'C-4 01 ...', 5: 'D-4 .. 1FF' }, { 1: 'E-4 01 ...' }, { 0: 'C-2 01 ...', 40: 'C-3 .. ...' }], [newInstrument()], {
        loop, scenes: [{ name: 'A', rows: 64, cells: [cell(0), cell(1, 12), cell(2), null] }, { name: 'B', rows: 20, cells: [cell(1), null, cell(2, 5), null] }, { name: 'C', rows: 250, cells: [cell(0, -5), cell(1), null, null] }],
      }, 48);
      s.patterns[1].rows.length = 3; s.patterns[0].rows.length = 16;
      const back = trkFromSid(trkSidFile(s))!;
      expect(back.scenes.map(x => x.rows)).toEqual([64, 20, 250]); expect(back.loop).toBe(loop); expect(back.patterns.length).toBe(3);
      check(s, 334 * 6 + 700);
    }
  });
  it('do so at another address, and under BASIC\'s ROM', () => {
    const s = tidySong({ ...randomSong(7), samples: [] });
    check(s, 400, { at: 0x0801, zp: 0x02 }); check(s, 400, { at: 0xb0f3 }); expect(check(s, 400, { at: 0x9fd0 }).source).toContain('playBanked');
    expect(() => trkExport(s, { at: 0xcf00 })).toThrow(/too big: it needs \$cf00/); expect(() => trkExport(s, { at: 0xd400 })).toThrow(/cannot be loaded/);
    // (a real C64 has BASIC there when an RSID is started)
    const d = drums({ 0: 'C-4 01 ...' }, [sample(20)]);
    expect(() => trkExport(d, { kind: 'sid', at: 0x9e00 })).toThrow(/cannot start under BASIC's ROM/); expect(trkExport(d, { kind: 'sid', at: 0xc000 }).start).toBeGreaterThan(0xc000);
  });
  it('look for a pattern\'s end in a frame of its own, in rows of three frames too', () => {
    // three patterns of one row each, so that all end with every row (with samples: four)
    const at = (speed: number, more: Partial<TrkSong> = {}) => check(song([{ 0: 'C-4 01 A91' }, { 0: 'E-4 01 5A9' }, { 0: 'G-4 01 6F9' }], [newInstrument()], { speed: [speed, speed], scenes: [1, 2, 3, 4].map(k => ({ name: '', rows: 1, cells: [0, 1, 2, k & 1 ? 0 : 1].map(p => ({ pattern: p, transpose: k })) })), ...more }, 1));
    expect(at(3).rasterLines.worst).toBeLessThan(21); expect(at(6).rasterLines.worst).toBeLessThan(21);
    at(3, { samples: [sample(30)] }); at(3, { sids: 2, address2: 0xd500 });
    check(song([{ 0: 'C-4 01 F03', 1: '=== .. ...' }, { 0: '--- .. 455' }, { 0: 'E-4 01 ...' }], [ins({ vibrato: { speed: 2, depth: 9, delay: 0 } })], {}, 2));
  });
  it('do so with more steps and curves than one table has room for', () => {
    let most = [0, 0, 0], one = 0, two = 0;
    for (let k = 0; k < 14; k++) {
      const t = randomSong(9000 + k, true), x = check(t, 1100), tables = trkCompile(t);
      most = [tables.steps, tables.pulses, tables.cutoffs].map((p, i) => Math.max(most[i], p.length));
      if (tables.cutoffs.length > 1) { if (t.sids === 2) two++; else one++; }
      for (const p of [...tables.steps, ...tables.pulses, ...tables.cutoffs]) expect(p.length).toBeLessThan(256);
      expect(x.source.includes('table 2')).toBe(tables.steps.length + tables.pulses.length + tables.cutoffs.length > 3);
    }
    // (all three were in several, the cutoffs with one SID and with two)
    expect(Math.min(...most)).toBeGreaterThan(2); expect(one).toBeGreaterThan(0); expect(two).toBeGreaterThan(0);
  });
  it('are as they were for a song whose steps and curves fit in one table, to the last place', () => {
    const lens = (n: number) => { const l: number[] = []; for (; n > 0; n -= 64) l.push(Math.min(64, n)); return l; };
    const steps = (n: number) => tidySong({
      ...song([{ 0: 'C-4 01 ...' }], []), instruments: lens(n).map((len, k) => ins({ steps: Array.from({ length: len }, (_, i) => ({ frames: 1, wave: 0x41, pitch: (i + k) % 24, abs: false })), stepLoop: 0 })),
      patterns: [{ name: '', rows: lens(n).flatMap((_, k) => [{ note: 49, ins: k + 1, cmd: 0, arg: 0 }, ...Array.from({ length: 13 }, () => ({}))]) }], scenes: [{ name: '', rows: lens(n).length * 14, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }],
    });
    const a = check(steps(255)), b = check(steps(256));
    expect([a.data[11], trkCompile(steps(255)).steps.map(x => x.length)]).toEqual([1, [255]]); expect(a.source).not.toMatch(/Part|table 2/);
    expect([b.data[11], trkCompile(steps(256)).steps.map(x => x.length)]).toEqual([2, [192, 64]]);
    // the curves: one that goes round and needs no segment for its last handle takes one less than it has handles
    const curves = (n: number, cutoff: boolean) => {
      const held = { points: [{ t: 0, v: 0x300 }], loop: -1 }, last = { points: [{ t: 0, v: 958 }, { t: 3, v: 958 }], loop: 0 };
      const long = (len: number, k: number) => ({ points: Array.from({ length: len }, (_, i) => ({ t: i * 2, v: (i * 37 + k * 11) % 0x700 })), loop: -1 });
      const list = [...Array.from({ length: Math.floor((n - 1) / 24) }, () => 24), (n - 1) % 24].filter(Boolean).map(long); list.push(last);
      const own = (c: typeof last) => (cutoff ? ins({ pulse: held, filter: { use: 'own', mode: 1, resonance: 5, cutoff: c } }) : ins({ pulse: c }));
      return tidySong({
        ...song([{ 0: 'C-4 01 ...' }], []), instruments: list.map(own), patterns: [{ name: '', rows: list.flatMap((_, k) => [{ note: 49, ins: k + 1, cmd: 0, arg: 0 }, ...Array.from({ length: 8 }, () => ({}))]) }],
        scenes: [{ name: '', rows: list.length * 9, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }],
      });
    };
    for (const [cutoff, room] of [[false, 255], [true, 253]] as const) {
      const of = (n: number) => { const s = curves(n, cutoff), t = trkCompile(s); return [check(s).data[11], (cutoff ? t.cutoffs : t.pulses).map(x => x.length)]; };
      expect(of(room)).toEqual([1, [room]]); expect(of(room + 1)).toEqual([2, [room, 1]]);
    }
  });
  it('do so with more instruments than a byte of a row can say', () => {
    for (let k = 0; k < 8; k++) { const t = randomSong(7000 + k, true, true), x = check(t, 1300); expect(trkCompile(t).instruments.length).toBeGreaterThan(63); expect(x.data[11]).toBe(3); expect(x.source).toContain('byte of its own'); }
  });
  it('start again from a song that plays, whatever was in the memory before', () => {
    for (const k of [3, 14, 35]) {
      const s = randomSong(k), x = trkExport(s), mem = new Uint8Array(0x10000).fill(0xaa); mem.set(x.data, x.load);
      const c = trkBareCpu(mem), e = new TrkEngine(s);
      c.call(x.init); for (let f = 0; f < 301; f++) c.call(x.play);
      c.call(x.init); e.play();
      for (let f = 0; f < 200; f++) { c.call(x.play); e.tick(); expect([...c.io.subarray(0x400, 0x418)], `song ${k}, frame ${f}`).toEqual([...e.regs[0].subarray(0, 24)]); }
      // nothing is written but its own bytes, two of the zero page, the stack and the samples' vector
      const out = [...c.mem.keys()].filter(a => (a < x.load || a > x.end) && c.mem[a] !== 0xaa && (a >> 8) !== 1);
      expect(out.filter(a => !(x.rsid && (a >> 1) === 0x18c))).toEqual([0xfb, 0xfc]);
    }
  });
  const count = Number(process.env.TRK_SONGS ?? 60), first = Number(process.env.TRK_SEED ?? 1);
  it.each([[false, false], [true, false], [false, true], [true, true]])(`do so for ${count} random songs (with late notes and fine tuning: %s, with pitch curves: %s)`, (fine, bent) => {
    for (let k = first; k < first + count; k++) {
      const s = randomSong(k, false, fine, bent), x = trkExport(s);
      expect(differs(s, x, 1500), `song ${k}`).toBe('');
      const back = trkFromSid(trkSidFile(s));
      expect(back, `song ${k} read back`).not.toBeNull();
      expect(unlike(s, back!, 1500), `song ${k} read back`).toBe('');
      expect(back!.scenes.length).toBeLessThanOrEqual(s.scenes.length);
    }
  });
});

// ---- the samples, in Sindri's C64 -------------------------------------------------------------------------------------
/** a write to $d418: when, and what; `sample`: by the samples' interrupt */
interface Write { at: number; v: number; sample: boolean }
/** The file started in a C64 (a PRG by its SYS, an RSID as its player does it) and run for so many frames. */
function inC64(file: Uint8Array, source: string, frames: number): { writes: Write[]; m: C64; shown: string[] } {
  const m = new C64(standInRoms()), rsid = file[0] === 0x52, sym = assemble({ 'a.asm': source }, 'a.asm').symbols, from = Number(sym.get('nmiA')), to = Number(sym.get('nmiEnd'));
  m.ram.set(POWER_ON); m.ram.fill(0, 0x0002, 0x0100); m.ram.fill(0, 0x0200, 0x0400); m.ram[0x02a6] = 1;
  m.ram[0x0314] = 0x31; m.ram[0x0315] = 0xea; m.ram[0x0318] = 0x47; m.ram[0x0319] = 0xfe;
  m.write(0xdc02, 0xff); m.write(0xdc03, 0x00);
  const b = rsid ? file.subarray(0x7c) : file;
  m.ram.set(b.subarray(2), b[0] | (b[1] << 8));
  // (init is called from a program that does nothing after it)
  m.ram.set([0x20, file[0x0b], file[0x0a], 0x4c, 0x03, 0x03], 0x0300);
  m.cpu.pc = rsid ? 0x0300 : Number(String.fromCharCode(...file.subarray(7, 11))); m.cpu.s = 0xf6; m.cpu.i = rsid ? 0 : 1;
  const writes: Write[] = [];
  m.onSidWrite = (reg, v, at) => { if (reg === 0x18) writes.push({ at, v, sample: m.cpu.pc >= from && m.cpu.pc <= to }); };
  for (const until = m.cycles + frames * 63 * 312; m.cycles < until;) {
    const cpu = m.cpu, was = cpu.i;
    m.dmaWait();
    const n = cpu.step(); m.icount++;
    if (cpu.jammed) throw new Error(`the CPU stopped at $${cpu.pc.toString(16)}`);
    m.advance(n);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : was)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }
  const shown = Array.from({ length: 25 }, (_, y) => Array.from(m.ram.subarray(0x0400 + y * 40, 0x0428 + y * 40), c => (c > 0 && c < 27 ? String.fromCharCode(c + 96) : String.fromCharCode(c || 64))).join('').trim()).filter(Boolean);
  return { writes, m, shown };
}
/** the writes of each sample that was played, one after the other: a gap of a frame's length parts them */
function runs(w: Write[], gap: number): Write[][] {
  const out: Write[][] = [];
  for (const x of w) if (x.sample) { const last = out[out.length - 1]; if (last && x.at - last[last.length - 1].at < gap) last.push(x); else out.push([x]); }
  return out;
}
const sample = (length: number, more: Partial<TrkSample> = {}): TrkSample => ({ name: 'S', pcm: Int8Array.from({ length }, (_, i) => Math.round(120 * Math.sin(i * i / 70 + length))), pcmRate: 8000, rate: 8000, from: 0, to: length, loop: -1, gain: 100, dither: false, ...more });
const drums = (rows: Record<number, string>, samples: TrkSample[], more: Partial<TrkSong> = {}, len = 16): TrkSong => {
  const p = newPattern(len); for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t);
  const lead = newPattern(4); lead.rows[0] = rowOf('C-4 01 A21');
  return tidySong({ ...newSong(), title: 'Drums', author: 'Å. Körner', released: '2026', patterns: [p, lead], samples, scenes: [{ name: '', rows: len, cells: [{ pattern: 1, transpose: 0 }, { pattern: 1, transpose: 7 }, null, { pattern: 0, transpose: 0 }] }], ...more });
};

describe('the samples', () => {
  it('are the values of the song at the pace of their note, and the volume is put back after them', () => {
    // (an odd and an even number of values, at two rates and three notes)
    const list = [sample(301), sample(500, { rate: 5000 })], s = drums({ 0: 'C-4 01 D0C', 4: 'C-4 02 ...', 8: 'G-4 01 ...', 12: 'F-3 02 D05' }, list);
    for (const kind of ['sid', 'prg'] as const) {
      const x = trkExport(s, { kind }), got = inC64(x.data, x.source, 94), all = runs(got.writes, 9000), clock = trkClock(s);
      expect(x.rsid).toBe(true); expect(all.length).toBe(4);
      ([[0, 49], [1, 49], [0, 56], [1, 42]] as const).forEach(([n, note], k) => {
        const nib = [...sampleNibbles(list[n]).data], w = all[k], period = samplePeriod(list[n].rate, note, clock);
        expect(w.map(y => y.v & 15)).toEqual([...nib, [12, 12, 12, 5][k]]);
        expect(w.slice(2).every(y => y.v >> 4 === 1), 'the filter\'s bits').toBe(true);
        // (late by the instruction the timer came in and the lines the VIC takes, never by a value)
        const late = w.map((y, i) => y.at - w[0].at - i * period);
        expect(Math.min(...late)).toBeGreaterThanOrEqual(-60); expect(Math.max(...late)).toBeLessThanOrEqual(60);
        expect(late.filter(v => Math.abs(v) < 12).length).toBeGreaterThan(late.length * 0.5);
      });
      if (kind === 'prg') expect(got.shown).toEqual(['Drums', 'by A. Korner', '2026', 'SidTracker - Mimir Studio']);
    }
  });
  it('go round from any value, and stop when they are let go, cut or another starts', () => {
    for (const [n, loop] of [[200, 0], [201, 0], [200, 77], [201, 77], [201, 200], [2, 1], [1, 0]]) {
      const list = [sample(n, { loop }), sample(0)], s = drums({ 0: 'C-4 01 ...', 3: '=== .. ...', 6: 'C-4 01 E07', 10: 'C-4 01 ...', 12: 'C-4 02 ...', 14: 'C-4 03 ...' }, list), x = trkExport(s, { kind: 'sid' });
      const all = runs(inC64(x.data, x.source, 95).writes, 9000), nib = sampleNibbles(list[0]);
      expect(all.length, `${n} ${loop}`).toBe(3);
      all.forEach((w, k) => {
        expect(w.map(y => y.v & 15), `${n} ${loop}`).toEqual(w.map((_, i) => nib.data[i < n ? i : nib.loop + (i - n) % (n - nib.loop)]));
        expect(Math.abs((w[w.length - 1].at - w[0].at) / 19656 - [18, 7, 12][k]), 'about its frames').toBeLessThan(0.35);
      });
      const back = trkFromSid(x.data)!;
      expect(unlike(s, back, 1000)).toBe('');
      if (n > 1) { const r = sampleNibbles(back.samples[0]); expect([...r.data]).toEqual([...nib.data]); expect(r.loop).toBe(nib.loop); expect(samplePeriod(back.samples[0].rate, 49, 985_248)).toBe(samplePeriod(8000, 49, 985_248)); }
    }
  });
  it('keep up at the highest rate, with the player at work and the VIC\'s bad lines', () => {
    const list = [sample(4001, { rate: 9000, pcmRate: 9000 })], s = drums({ 0: 'B-7 01 ...' }, list), x = trkExport(s, { kind: 'sid' }), w = runs(inC64(x.data, x.source, 40).writes, 9000)[0];
    expect(samplePeriod(9000, 96, 985_248)).toBe(110);
    expect(w.slice(0, 4001).map(y => y.v & 15)).toEqual([...sampleNibbles(list[0]).data]);
    expect(w[4000].at - w[0].at).toBeLessThan(110 * 4000 + 300);
  });
});

describe('the files', () => {
  it('begin no note before the step that has its gate', () => {
    const i = ins({ ad: 0x00, sr: 0xf9, restart: 'soft', test: false, steps: [{ frames: 4, wave: 0x40, pitch: 0, abs: false }, { frames: 1, wave: 0x41, pitch: 0, abs: false }] });
    const p = parsePsid(trkSidFile(song([{ 0: 'C-4 01 ...' }], [i]))), t = new TunePlayer({ data: p.data, load: p.location, init: p.init, play: p.play, sids: [] }, { rate: 44_100 });
    const heard = Array.from({ length: 60 }, () => { t.run(19656 / 6); return t.level(0); }), first = heard.findIndex(v => v > 0);
    // (the row begins in the third frame, its gate comes four frames after that)
    expect(first).toBeGreaterThanOrEqual(6 * 6 - 1); expect(first).toBeLessThan(6 * 8 + 1);
  });
  it('have their texts back with the characters a .sid has', () => {
    const s = song([{ 0: 'C-4 01 ...' }], [newInstrument()], { title: 'Don\u2019t \u2013 \u20ac5', author: 'M\u00e5ns' }), back = trkFromSid(trkSidFile(s))!;
    expect([back.title, back.author]).toEqual([s.title, s.author]);
  });
  it('play in Mimir\'s own SID player as the engine has them', () => {
    // a PSID, one for two SIDs, and an RSID that starts its own interrupts
    const list = [randomSong(2), tidySong({ ...randomSong(5), samples: [], sids: 2, address2: 0xde00, clock: 'pal' }), drums({ 0: 'C-4 01 D0C', 4: 'C-4 01 ...' }, [sample(301)])];
    list.forEach((s, k) => {
      const p = parsePsid(trkSidFile(s)), e = new TrkEngine(s), t = new TunePlayer({ data: p.data, load: p.location, init: p.init, play: p.play, sids: p.sids.slice(1).map(c => c.address) }, { rate: 44_100 });
      expect(p.sids.length).toBe(s.sids); expect(p.rsid).toBe(k === 2);
      // (looked at a thirtieth of a frame at a time: the registers are the engine's after one of its frames or on their way to the next)
      const now = () => Array.from({ length: s.sids }, (_, i) => [...t.regsOf(i).subarray(0, 24)].join()).join('|'), want = () => e.regs.slice(0, s.sids).map(r => [...r.subarray(0, 24)].join()).join('|');
      e.play(); e.tick();
      let frame = 0;
      for (let n = 0; n < 200 * 30 && frame < 150; n++) { t.runStereo(655); if (now() === want()) { frame++; e.tick(); } }
      expect(t.end).toBeNull(); expect(frame).toBe(150);
    });
  });
  it('say what the song is for', () => {
    const s = song([{ 0: 'C-4 01 ...' }], [newInstrument()], { title: 'Vår', author: 'M', released: '2026 X', models: [6581, 8580], clock: 'ntsc' });
    const f = trkSidFile(s), g = trkSidFile(tidySong({ ...s, sids: 2, address2: 0xde40 })), d = trkSidFile(drums({ 0: 'C-4 01 ...' }, [sample(20)]));
    expect(String.fromCharCode(...f.subarray(0, 4))).toBe('PSID'); expect([...f.subarray(4, 0x16)]).toEqual([0, 2, 0, 0x7c, 0, 0, 0x10, 0, 0x10, 3, 0, 1, 0, 1, 0, 0, 0, 0]);
    expect([...f.subarray(0x16, 0x1a)]).toEqual([0x56, 0xe5, 0x72, 0]); expect([...f.subarray(0x76, 0x7e)]).toEqual([0, 0x18, 0, 0, 0, 0, 0, 0x10]);
    expect([g[5], g[0x77], g[0x7a]]).toEqual([3, 0x98, 0xe4]);
    expect(String.fromCharCode(...d.subarray(0, 4))).toBe('RSID'); expect([d[0x0c], d[0x0d], d[0x77]]).toEqual([0, 0, 0x24]);
    const back = trkFromSid(f)!; expect([back.title, back.author, back.released, back.models, back.clock]).toEqual(['Vår', 'M', '2026 X', [6581, 8580], 'ntsc']);
    // read back, a song for two has its second SID where it was, and one for one SID where a new song has it, whatever it said
    expect(trkFromSid(g)!.address2).toBe(0xde40); expect(trkFromSid(trkSidFile(tidySong({ ...s, address2: 0xd420 })))!.address2).toBe(SECOND_SID);
  });
  it('are read back only when SidTracker made them', () => {
    const f = trkSidFile(song([{ 0: 'C-4 01 ...' }], [newInstrument()])), other = f.slice(); other[0x7e + 6]++;
    expect(trkFromSid(other)).toBeNull(); expect(trkFromSid(f.subarray(0, f.length - 60))).toBeNull(); expect(trkFromSid(new Uint8Array(5))).toBeNull();
  });
  it('keep the handles of the curves and the steps as they were drawn', () => {
    const i = ins({ steps: [{ frames: 3, wave: 0x41, pitch: -7, abs: false }, { frames: 9, wave: 0x81, pitch: 95, abs: true }], stepLoop: -1, restart: 'soft', pulse: { points: [{ t: 0, v: 100 }, { t: 200, v: 103 }, { t: 211, v: 4095 }], loop: 1 }, vibrato: { speed: 3, depth: 2, delay: 9 }, filter: { use: 'own', mode: 5, resonance: 3, cutoff: { points: [{ t: 0, v: 0 }, { t: 1, v: 2047 }, { t: 90, v: 5 }], loop: 0 } } });
    expect(trkFromSid(trkSidFile(song([{ 0: 'C-4 01 ...' }], [i])))!.instruments).toEqual([{ ...i, name: 'Instrument 1' }]);
  });
  it('are not made of a song that does not fit', () => {
    const s = song([{ 0: 'C-4 01 ...' }], [newInstrument()]);
    const steps = Array.from({ length: 64 }, () => ({ frames: 1, wave: 0x41, pitch: 0, abs: false }));
    const many = tidySong({ ...s, instruments: Array.from({ length: 5 }, (_, k) => ins({ steps, stepLoop: k })), patterns: [{ name: '', rows: Array.from({ length: 5 }, (_, k) => ({ note: 49, ins: k + 1, cmd: 0, arg: 0 })) }] });
    // (more steps than one table has room for are no reason: they go in two)
    expect(trkExport(many).source).toMatch(/table 2/);
    const patterns = Array.from({ length: 200 }, (_, k) => ({ name: '', rows: [1, 0].map(on => ({ note: on && 1 + k % 96, ins: 1, cmd: 0, arg: 0 })).concat({ note: 0, ins: 1 + (k > 95 ? 1 : 0), cmd: k > 191 ? 13 : 0, arg: k > 191 ? 1 : 0 }) }));
    const cells = (k: number) => [0, 1, 2].map(v => ({ pattern: (k * 3 + v) % 200, transpose: 0 }));
    const cut = tidySong({ ...s, instruments: [newInstrument(), ins({ ad: 3 })], patterns, scenes: Array.from({ length: 134 }, (_, k) => ({ name: '', rows: k < 67 ? 3 : 1, cells: [...cells(k), null] })) });
    expect(() => trkExport(cut)).toThrow(/different patterns.*the player has room for 255/);
    expect(() => trkExport(drums({ 0: 'C-4 01 ...' }, [sample(110_000)]))).toThrow(/too big.*Shorter samples/);
  });
  it('are a program that shows the song and plays it', () => {
    const s = song([{ 0: 'C-4 01 ...', 2: 'E-4 .. ...' }], [newInstrument()], { title: 'Hello', author: 'You' }), f = trkPrgFile(s), got = inC64(f, trkExport(s, { kind: 'prg' }).source, 60);
    expect([f[0], f[1]]).toEqual([1, 8]); expect(got.shown).toEqual(['Hello', 'by You', 'SidTracker - Mimir Studio']);
    expect(got.writes.length).toBeGreaterThan(50); expect(got.m.sidRegs[0x18]).toBe(15); expect(got.m.sidRegs[1]).toBeGreaterThan(0x10);
  });
});
