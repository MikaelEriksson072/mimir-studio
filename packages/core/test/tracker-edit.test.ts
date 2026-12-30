/* SidTracker's edits and a live set made into a song (spec 10.10). */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SidChip } from '../src/c64/sid-chip';
import { TrkEngine, type TrkTaken } from '../src/tracker/engine';
import * as E from '../src/tracker/edit';
import { trkSongFromTake, trkTakeResult } from '../src/tracker/take';
import { BEND_MAX, CMD, curveAt, CUTOFF_MAX, emptyRow, newInstrument, newPattern, newSong, NOTE_OFF, PULSE_MAX, rowOf, rowText, songText, readSong, tidyCurve, tidyInstrument, tidySong, trkClock, trkFrame, type TrkCell, type TrkCurve, type TrkPattern, type TrkSample, type TrkSong } from '../src/tracker/song';

const pattern = (len: number, rows: Record<number, string>, name = ''): TrkPattern => { const p = newPattern(len, name); for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t); return p; };
const sample = (name = 's'): TrkSample => ({ name, pcm: Int8Array.from({ length: 64 }, (_, i) => i), pcmRate: 8000, rate: 8000, from: 0, to: 64, loop: -1, gain: 100, dither: false });
const cell = (p: number, transpose = 0): TrkCell => ({ pattern: p, transpose });
const text = (s: TrkSong, p: number) => s.patterns[p].rows.map(rowText);

/** a song to play live: three instruments, a pattern for each kind of channel */
function liveSong(more: Partial<TrkSong> = {}): TrkSong {
  const s = newSong(), i = newInstrument('Bass');
  i.filter = { use: 'own', mode: 1, resonance: 9, cutoff: { points: [{ t: 0, v: 0x500 }, { t: 40, v: 0x100 }], loop: 0 } };
  i.steps = [{ frames: 2, wave: 0x41, pitch: 0, abs: false }, { frames: 3, wave: 0x21, pitch: 12, abs: false }]; i.stepLoop = 0; i.pulseGoesOn = true;
  i.pulse = { points: [{ t: 0, v: 0x200 }, { t: 90, v: 0xe00 }], loop: 0 };
  s.instruments = [newInstrument('Lead'), i, { ...newInstrument('Pad'), restart: 'legato' }];
  s.samples = [sample('kick'), sample('snare')];
  s.patterns = [
    pattern(16, { 0: 'C-3 02 ...', 4: 'G-3 .. ...', 8: 'C-4 .. 310', 12: '=== .. ...' }, 'bass'),
    pattern(64, { 0: 'C-4 01 443', 10: 'E-4 .. ...', 32: 'G-4 03 ...', 40: '--- .. 120', 63: 'A-4 .. E02' }, 'lead'),
    pattern(32, { 2: 'E-5 03 ...', 20: 'D-5 .. 920' }, 'pad'),
    pattern(16, { 0: 'C-4 01 ...', 4: 'C-4 02 ...', 8: 'C-4 01 ...', 12: 'C-4 02 ...' }, 'drums'),
    pattern(12, { 0: 'A-2 01 ...', 6: 'A-3 .. ...' }, 'twelve'),
  ];
  s.scenes = [
    { name: 'A', rows: 64, cells: [cell(0), cell(1), null, cell(3)] },
    { name: 'B', rows: 32, cells: [cell(0, 5), null, cell(2), cell(3)] },
    { name: 'C', rows: 48, cells: [cell(4), cell(0, 12), cell(2, -3), null] },
  ];
  return { ...s, ...more };
}

/** A set played live: what is done before each row, then the take, the registers of each frame and which samples began. */
interface Played { take: TrkTaken[][]; frames: number[][]; digi: string[]; read: number[] }
function perform(s: TrkSong, rows: number, act: (e: TrkEngine, row: number) => void): Played {
  const e = new TrkEngine(s), out: Played = { take: e.take = [], frames: [], digi: [], read: [] };
  e.goLive();
  let n = -1;
  while (out.take.length < rows || e.count) {
    if (n !== out.take.length) { n = out.take.length; if (n < rows) act(e, n); else break; }
    const was = out.take.length;
    e.tick();
    if (out.take.length !== was) out.read.push(out.frames.length);
    out.frames.push([...e.regs[0], ...e.regs[1]]); out.digi.push(`${e.digi.sample} ${e.digi.note}`);
  }
  return out;
}
function replay(s: TrkSong, frames: number, from = 0): { frames: number[][]; digi: string[] } {
  const e = new TrkEngine(s), out = { frames: [] as number[][], digi: [] as string[] };
  e.play(from);
  for (let i = 0; i < frames; i++) { e.tick(); out.frames.push([...e.regs[0], ...e.regs[1]]); out.digi.push(`${e.digi.sample} ${e.digi.note}`); }
  return out;
}
/** the made song plays what the set did, from the row `from` of the take on; `mask` leaves out what a muted voice has */
function agrees(live: Played, made: TrkSong, from = 0, mask: (f: number[]) => number[] = f => f, to = live.frames.length): void {
  const first = live.read[from], n = to - first, r = replay(made, n);
  for (let i = 0; i < n; i++) {
    if (mask(live.frames[first + i]).join() !== mask(r.frames[i]).join() || live.digi[first + i] !== r.digi[i]) expect({ frame: i, regs: mask(r.frames[i]), digi: r.digi[i] }).toEqual({ frame: i, regs: mask(live.frames[first + i]), digi: live.digi[first + i] });
  }
}
const tidy = (s: TrkSong) => expect(tidySong(s)).toEqual(s);

describe('a live set made into a song', () => {
  it('is the scenes that were started, with the song\'s own patterns', () => {
    const s = liveSong(), live = perform(s, 64 + 32 + 32, (e, r) => { if (r === 0) e.launchScene(0); if (r === 50) e.launchScene(1); if (r === 90) e.launchScene(2); });
    const r = trkTakeResult(s, live.take);
    expect(r.patterns).toBe(0); expect(r.lost).toBe(0); expect(r.rows).toBe(128);
    expect(r.song.patterns).toBe(s.patterns); expect(r.song.instruments).toBe(s.instruments);
    expect(r.song.scenes.map(x => [x.name, x.rows])).toEqual([['Take 1', 64], ['Take 2', 32], ['Take 3', 32]]);
    expect(r.song.scenes.map(x => x.cells)).toEqual(s.scenes.map(x => x.cells)); expect(r.song.loop).toBe(-1);
    tidy(r.song); agrees(live, r.song);
  });
  it('is one scene when a clip only goes round, and without what is empty before and after', () => {
    const s = liveSong(), live = perform(s, 150, (e, r) => { if (r === 7) e.launch(0, cell(0)); if (r === 80) e.launch(0, null); });
    const r = trkTakeResult(s, live.take);
    expect(r.song.scenes).toEqual([{ name: 'Take 1', rows: 80, cells: [cell(0), null, null, null] }]);
    agrees(live, r.song, 7);
  });
  it('keeps the empty rows a clip begins with', () => {
    const s = liveSong(), live = perform(s, 64, (e, r) => { if (r === 5) e.launch(2, cell(2)); }), r = trkTakeResult(s, live.take);
    expect(r.patterns).toBe(0); expect(r.song.scenes[0].cells[2]).toEqual(cell(2)); agrees(live, r.song, 5);
  });
  it('writes out what no pattern has, once, and says the hand\'s transpose in the cell', () => {
    const s = liveSong(), live = perform(s, 128, (e, r) => { if (r === 0) e.launch(0, cell(0)); if (r === 32) e.transpose = 7; if (r === 64) e.transpose = 0; if (r === 68) e.loopRows(4); if (r === 76) e.loopRows(0); });
    const r = trkTakeResult(s, live.take);
    expect(r.song.scenes.some(x => x.cells[0]?.pattern === 0 && x.cells[0].transpose === 7)).toBe(true);
    expect(r.patterns).toBeLessThanOrEqual(1); tidy(r.song); agrees(live, r.song);
  });
  it('begins a scene at a clip that did not wait for the bar', () => {
    const s = liveSong(), live = perform(s, 133, (e, r) => { e.quantize = 1; if (r === 0) e.launch(0, cell(0)); if (r === 5) e.launch(1, cell(1)); if (r === 69) e.launch(1, cell(1)); });
    const r = trkTakeResult(s, live.take);
    expect(r.song.scenes.some(x => x.cells[1]?.pattern === 1)).toBe(true); tidy(r.song); agrees(live, r.song);
  });
  it('is silent where a channel was muted, and has its instrument after it', () => {
    const s = liveSong(), live = perform(s, 96, (e, r) => { if (r === 0) e.launchScene(0); if (r === 17) e.muted = 0b0001; if (r === 20) e.muted = 0b1001; if (r === 42) e.muted = 0; });
    const made = trkSongFromTake(s, live.take), n = live.frames.length, r = replay(made, n);
    tidy(made);
    const at = (row: number) => live.read[row];
    // (let go at the row it was muted at, silent until it is back)
    for (let f = at(17) + 2; f < at(42); f++) expect(r.frames[f][4] & 1).toBe(0);
    for (let f = 0; f < n; f++) {
      expect(r.frames[f].slice(7, 21)).toEqual(live.frames[f].slice(7, 21));
      if (f < at(17) || f >= at(48) + 2) expect([f, ...r.frames[f].slice(0, 2), ...r.frames[f].slice(4, 7)]).toEqual([f, ...live.frames[f].slice(0, 2), ...live.frames[f].slice(4, 7)]);
      // (the samples were muted from row 20: what plays then goes on unheard)
      if (f < at(20) + 2 || f >= at(48) + 2) expect(r.digi[f].split(' ')[0]).toBe(live.digi[f].split(' ')[0]);
    }
  });
  it('gives an instrument to a note that had its number from a muted row', () => {
    const s = liveSong(), live = perform(s, 32, (e, r) => { if (r === 0) { e.muted = 1; e.launch(0, cell(0)); e.launch(1, cell(1)); } if (r === 6) e.muted = 0; });
    const made = trkSongFromTake(s, live.take), p = made.patterns[made.scenes[0].cells[0]!.pattern];
    expect(rowText(p.rows[8])).toBe('C-4 02 310');
  });
  it('takes a clip that is stopped and another one started while the channel is muted', () => {
    const s = liveSong(), live = perform(s, 64, (e, r) => { if (!r) e.launch(1, cell(3)); if (r === 2) e.muted = 1; if (r === 4) e.launch(0, cell(0)); if (r === 20) e.launch(0, null); if (r === 40) e.launch(0, cell(0)); });
    const r = trkTakeResult(s, live.take), made = replay(r.song, live.frames.length);
    tidy(r.song); expect(r.rows).toBe(64); expect(made.frames.every((f, i) => !(f[4] & 1) && f.slice(7, 14).join() === live.frames[i].slice(7, 14).join())).toBe(true);
  });
  it('lets go of the note of a muted channel whose clip is stopped', () => {
    const s = liveSong(); s.patterns[4] = pattern(16, { 0: 'A-2 01 ...' });
    const live = perform(s, 64, (e, r) => { if (!r) { e.launch(0, cell(4)); e.launch(1, cell(3)); } if (r === 4) e.muted = 1; if (r === 10) e.launch(0, null); }), made = trkSongFromTake(s, live.take);
    tidy(made); expect(replay(made, live.frames.length).frames.slice(live.read[16] + 2).every(f => !(f[4] & 1))).toBe(true);
  });
  it('has the speed a muted channel gave', () => {
    const s = liveSong(); s.patterns[4] = pattern(64, { 0: 'A-2 01 ...', 8: '--- .. F03' });
    const live = perform(s, 64, (e, r) => { if (!r) { e.launch(0, cell(4)); e.launch(1, cell(3)); } if (r === 4) e.muted = 1; }), made = replay(trkSongFromTake(s, live.take), live.frames.length);
    expect(made.frames.map(f => f.slice(7, 14))).toEqual(live.frames.map(f => f.slice(7, 14)));
  });
  it('has the instrument of a pattern the set begins in the middle of', () => {
    const s = liveSong(), live = perform(s, 40, (e, r) => { if (!r) e.launch(0, cell(0)); }), made = trkSongFromTake(s, live.take.slice(6));
    const first = made.patterns[made.scenes[0].cells[0]!.pattern].rows.find(r => r.note)!;
    expect(rowText(first)).toBe('C-4 02 310');
  });
  it('says the first note\'s instrument when other scenes are played before it', () => {
    const s = liveSong(); s.patterns[4] = pattern(16, { 0: 'A-2 .. ...', 4: 'A-3 .. ...' });
    const live = perform(s, 32, (e, r) => { if (!r) e.launch(0, cell(4)); });
    expect(trkTakeResult(s, live.take).patterns).toBe(0);
    const r = trkTakeResult(s, live.take, { keep: true }), at = r.song.scenes.length - r.scenes; tidy(r.song);
    expect(rowText(r.song.patterns[r.song.scenes[at].cells[0]!.pattern].rows[0])).toBe('A-2 01 ...');
  });
  it('is a song also when what was played is no longer there', () => {
    const s = liveSong(), live = perform(s, 96, (e, r) => { if (!r) e.launchScene(0); if (r === 40) e.muted = 3; if (r === 70) e.muted = 0; });
    for (const t of [{ ...s, patterns: s.patterns.slice(0, 1), scenes: [{ name: 'A', rows: 16, cells: [cell(0), null, null, null] }] }, { ...s, patterns: s.patterns.map(p => ({ ...p, rows: p.rows.slice(0, 3) })) }]) tidy(trkSongFromTake(t, live.take));
  });
  it('comes after the scenes that are there when they are kept, and has a name of its own', () => {
    const s = liveSong(), live = perform(s, 32, (e, r) => { if (!r) e.launchScene(1); });
    const a = trkSongFromTake(s, live.take, { keep: true, name: 'Live in Oslo' }), b = trkSongFromTake(a, live.take, { keep: true, name: 'Live in Oslo' });
    expect(b.scenes.map(x => x.name)).toEqual(['A', 'B', 'C', 'Live in Oslo 1', 'Live in Oslo 2']); tidy(b);
    expect(trkSongFromTake(s, [])).toBe(s); expect(trkSongFromTake(s, perform(s, 20, () => undefined).take)).toBe(s);
  });
  it('makes scenes of 256 rows at most, and says what there was no room for', () => {
    const s = liveSong(), live = perform(s, 600, (e, r) => { if (!r) e.launch(0, cell(0)); });
    expect(trkSongFromTake(s, live.take).scenes.map(x => x.rows)).toEqual([256, 256, 88]);
    const full = { ...s, scenes: Array.from({ length: 199 }, () => s.scenes[0]) }, r = trkTakeResult(full, live.take, { keep: true });
    expect([r.scenes, r.rows, r.lost]).toEqual([1, 256, 344]); tidy(r.song);
  });
  it('swings the way the set did, also when it stopped and began again on a short row, or was taken from one on', () => {
    const s = liveSong({ speed: [8, 4] }); s.instruments[1].pulseGoesOn = false;
    const live = perform(s, 90, (e, r) => { e.quantize = 1; if (!r) e.launch(0, cell(0)); if (r === 20) e.launch(0, null); if (r === 33) e.launch(0, cell(0)); });
    expect(live.take[33][0].odd).toBe(false); expect(live.take[32][0].odd).toBe(false);
    const made = replay(trkSongFromTake(s, live.take), live.frames.length), at = live.read[33];
    expect(made.frames.slice(0, at)).toEqual(live.frames.slice(0, at));
    // (from the note on: what was let go has gone on in the row that is put in)
    expect(made.frames.slice(at + 6)).toEqual(live.frames.slice(at + 2, -4));
    const late = perform(s, 64, (e, r) => { if (!r) e.launch(0, cell(0)); }), cutAt = 17, r = trkSongFromTake(s, late.take.slice(cutAt));
    expect(r.speed).toEqual([4, 8]);
  });
  it('plays the same registers whatever was done (300 sets)', () => {
    const act = fc.record({ row: fc.nat(150), what: fc.nat(6), ch: fc.nat(6), p: fc.nat(4), by: fc.integer({ min: -12, max: 12 }) });
    fc.assert(fc.property(fc.array(act, { minLength: 1, maxLength: 14 }), fc.constantFrom(1, 4, 8, 16), fc.constantFrom<[number, number]>([6, 6], [4, 3]), fc.constantFrom<1 | 2>(1, 2), (acts, quantize, speed, sids) => {
      const s = E.trkSetSids(liveSong({ speed }), sids).song;
      const live = perform(s, 170, (e, r) => {
        e.quantize = quantize;
        for (const a of acts) if (a.row === r) {
          const voice = a.ch % (s.sids * 3);
          if (a.what === 0) e.launchScene(a.p % 3); else if (a.what === 1) e.launch(voice, cell(a.p, a.by)); else if (a.what === 2) e.launch(voice, null);
          else if (a.what === 3) e.loopRows([0, 1, 2, 4, 8][a.p]); else if (a.what === 4) e.transpose = a.by; else if (a.what === 5) e.loopRows(0); else e.launch(s.sids * 3, a.p > 2 ? null : cell(3));
        }
        // (from the first row on: the set and the song begin with the same, even one)
        if (!r) e.launch(0, cell(0));
      });
      const r = trkTakeResult(s, live.take);
      // (a set that stopped and began again on a short row has a row more there: see the test of its own)
      const odd = speed[0] === speed[1] ? -1 : live.take.findIndex((t, i) => i > 0 && t[0].odd === live.take[i - 1][0].odd);
      expect(r.lost).toBe(0); tidy(r.song); agrees(live, r.song, 0, undefined, odd < 0 ? undefined : live.read[odd]);
      expect(r.song.scenes.length).toBeLessThanOrEqual(Math.ceil(170 / 16) + acts.length);
      expect(new Set(r.song.patterns.slice(s.patterns.length).map(p => p.rows.map(rowText).join())).size).toBe(r.patterns);
    }), { numRuns: 300, seed: 1 });
  }, 60_000);
  it('is made of notes that are too far apart for one pattern too, the highest of them some octaves lower', () => {
    // from the lowest note to the highest within a bar, by clips that are moved up and down, in a set of whole bars: no
    // pattern has room for that
    const s = liveSong(), at = [0, 31, 62, 93, 124], bar = (r: number): TrkTaken[] => {
      const n = at[(r % 16) >> 1] ?? -1, by = n > 95 ? 40 : 0;
      return [{ cell: cell(0, by), row: r % 16, at: r % 16, played: n < 0 || r % 2 ? emptyRow() : { ...emptyRow(), note: n - by + 1, ins: 1 } }, ...[1, 2, 3].map((): TrkTaken => ({ cell: null, row: 0, at: r % 16, played: emptyRow() }))];
    };
    const r = trkTakeResult(s, Array.from({ length: 48 }, (_, k) => bar(k)), { bars: true }); tidy(r.song);
    expect([r.rows, r.lost]).toEqual([48, 0]);
    const { cells } = r.song.scenes[0], own = r.song.patterns[cells[0]!.pattern];
    expect(own.rows.slice(0, 9).filter(x => x.note).map(x => x.note - 1 + cells[0]!.transpose)).toEqual([0, 31, 62, 93, 88]);
  });
  it('makes a set of twenty minutes in good time', () => {
    const s = liveSong(), live = perform(s, 10_000, (e, r) => { if (r % 32 === 0) e.launch((r / 32) % 3, cell((r / 32) % 5, (r / 64 | 0) % 7)); if (r % 100 === 50) e.loopRows(4); if (r % 100 === 60) e.loopRows(0); });
    const at = Date.now(), r = trkTakeResult(s, live.take);
    expect(Date.now() - at).toBeLessThan(5000); tidy(r.song); expect(r.rows + r.lost).toBe(10_000); expect(r.rows).toBeGreaterThan(5000);
  }, 60_000);
});

describe('edits of rows', () => {
  it('share all that did not change, and give the same song when nothing does', () => {
    const s = liveSong(), a = E.trkSetRow(s, 1, 5, rowOf('D-4 01 ...'));
    expect(a.patterns[1].rows[5].note).toBe(51); expect(a.patterns[1].rows[4]).toBe(s.patterns[1].rows[4]); expect(a.patterns[0]).toBe(s.patterns[0]); expect(a.scenes).toBe(s.scenes);
    expect(E.trkSetRow(s, 1, 0, { ...s.patterns[1].rows[0] })).toBe(s); expect(E.trkSetRow(s, 99, 0, emptyRow())).toBe(s); expect(E.trkClearRange(s, 1, 1, 9)).toBe(s);
  });
  it('set one column, and a speed is never one that cannot be', () => {
    let s = E.trkSetRowField(liveSong(), 0, 1, 'cmd', CMD.speed);
    expect(rowText(s.patterns[0].rows[1])).toBe('--- .. F06');
    s = E.trkSetRowField(s, 0, 1, 'arg', 0); expect(s.patterns[0].rows[1].arg).toBe(3);
    expect(E.trkSetRowField(s, 0, 1, 'cmd', 0xb)).toBe(s);
    expect(rowText(E.trkSetRowField(s, 0, 1, 'cmd', 0).patterns[0].rows[1])).toBe('--- .. ...');
  });
  it('put a row in and take one out', () => {
    const s = liveSong(), a = E.trkInsertRow(s, 0, 4);
    expect(a.patterns[0].rows).toHaveLength(16); expect(a.patterns[0].rows[5]).toBe(s.patterns[0].rows[4]);
    expect(E.trkDeleteRow(a, 0, 4)).toEqual(s); expect(E.trkInsertRow(s, 0, 13)).toBe(s);
  });
});

describe('a selection', () => {
  const all = { fromCh: 0, toCh: 1, fromRow: 0, toRow: 15 };
  it('is copied, cut and pasted, also over a pattern that goes round and where there is none', () => {
    const s = liveSong(), c = E.trkCut(s, 0, all);
    expect(c.clip.channels.map(x => x.length)).toEqual([16, 16]); expect(text(c.song, 0).every(t => t === '--- .. ...')).toBe(true);
    expect(E.trkPaste(c.song, 0, 0, 0, c.clip)).toEqual(s);
    // to channels 2 and 3 of a scene without a pattern in the first of them
    const p = E.trkPaste(s, 0, 2, 60, c.clip);
    expect(p.patterns).toHaveLength(6); expect(p.scenes[0].cells[2]).toEqual(cell(5)); expect(p.patterns[5].rows[60]).toEqual(s.patterns[0].rows[0]);
    // (the scene ends after four rows, which are rows 12-15 of the drums)
    expect(text(p, 3).slice(0, 12)).toEqual(text(s, 3).slice(0, 12)); expect(rowText(p.patterns[3].rows[12])).toBe('C-4 01 443');
  });
  it('is transposed once where a pattern is in it many times', () => {
    const s = liveSong(), a = E.trkTranspose(s, 0, { fromCh: 0, toCh: 0, fromRow: 0, toRow: 63 }, 2);
    expect(text(a, 0)[0]).toBe('D-3 02 ...'); expect(text(a, 0)[12]).toBe('=== .. ...'); expect(E.trkTranspose(a, 0, { fromCh: 0, toCh: 0, fromRow: 63, toRow: 0 }, -2)).toEqual(s);
    expect(E.trkTranspose(s, 0, all, 99).patterns[0].rows[0].note).toBe(96);
  });
  it('has a command\'s argument go evenly from the first to the last', () => {
    let s = E.trkSetRow(liveSong(), 0, 1, rowOf('--- .. 900')); s = E.trkSetRow(s, 0, 5, rowOf('--- .. 940')); s = E.trkSetRow(s, 0, 3, rowOf('C-4 .. ...'));
    expect(text(E.trkInterpolate(s, 0, { fromCh: 0, toCh: 0, fromRow: 0, toRow: 6 }), 0).slice(1, 6)).toEqual(['--- .. 900', '--- .. 910', 'C-4 .. 920', 'G-3 .. 930', '--- .. 940']);
    s = E.trkSetRow(E.trkSetRow(liveSong(), 0, 0, rowOf('--- .. 40F')), 0, 2, rowOf('--- .. 421'));
    expect(text(E.trkInterpolate(s, 0, { fromCh: 0, toCh: 0, fromRow: 0, toRow: 3 }), 0)[1]).toBe('--- .. 418');
  });
  it('is given an instrument, and the samples\' channel only when it is alone', () => {
    const s = liveSong(), a = E.trkSetInstrument(s, 0, { fromCh: 0, toCh: 3, fromRow: 0, toRow: 15 }, 3);
    expect(text(a, 0)[4]).toBe('G-3 03 ...'); expect(a.patterns[3]).toBe(s.patterns[3]);
    expect(text(E.trkSetInstrument(s, 0, { fromCh: 3, toCh: 3, fromRow: 0, toRow: 3 }, 2), 3)[0]).toBe('C-4 02 ...');
  });
});

describe('patterns and scenes', () => {
  it('get another length', () => {
    const s = liveSong(), d = E.trkDoublePattern(s, 0);
    expect(text(d, 0)).toEqual([...text(s, 0), ...text(s, 0)]); expect(E.trkResizePattern(d, 0, 16)).toEqual(s); expect(E.trkDoublePattern(E.trkDoublePattern(s, 1), 1).patterns[1].rows).toHaveLength(128);
    expect(E.trkResizePattern(s, 0, 20).patterns[0].rows.slice(16)).toEqual(Array.from({ length: 4 }, emptyRow));
  });
  it('are new, copied, made a cell\'s own, assigned and moved', () => {
    const s = liveSong(), n = E.trkNewPatternIn(s, 2, 3);
    expect(n.scenes[2].cells[3]).toEqual(cell(5)); expect(n.patterns[5].rows).toHaveLength(48);
    const u = E.trkUniquePattern(s, 1, 0);
    expect(u.scenes[1].cells[0]).toEqual(cell(5, 5)); expect(u.patterns[5]).toEqual({ ...s.patterns[0], name: 'bass 2' }); expect(E.trkUniquePattern(u, 1, 0)).toBe(u);
    expect(E.trkAssignPattern(s, 1, 0, 2).scenes[1].cells[0]).toEqual(cell(2, 5)); expect(E.trkAssignPattern(s, 1, 0, null).scenes[1].cells[0]).toBeNull();
    expect(E.trkTransposeCell(s, 1, 0, 12).scenes[1].cells[0]).toEqual(cell(0, 17)); expect(E.trkTransposeCell(s, 1, 0, 99).scenes[1].cells[0]).toEqual(cell(0, 48));
    const full = { ...s, patterns: Array.from({ length: 200 }, () => s.patterns[0]) };
    expect(E.trkNewPatternIn(full, 0, 0)).toBe(full); expect(E.trkClonePattern(full, 0)).toBe(full);
  });
  it('the song goes round to the same scene whatever is done to the others', () => {
    const s = { ...liveSong(), loop: 1 }, back = (x: TrkSong) => x.scenes[x.loop]?.name;
    expect(back(E.trkAddScene(s, 0))).toBe('B'); expect(back(E.trkDuplicateScene(s, 0))).toBe('B'); expect(back(E.trkDuplicateScene(s, 1))).toBe('B'); expect(back(E.trkMoveScene(s, 1, 2))).toBe('B'); expect(back(E.trkMoveScene(s, 2, 0))).toBe('B');
    expect(back(E.trkDeleteScene(s, 0))).toBe('B'); expect(back(E.trkDeleteScene(s, 1))).toBe('C'); expect(back(E.trkDeleteScene({ ...s, loop: 2 }, 2))).toBe('B'); expect(E.trkAddScene({ ...s, loop: -1 }, 0).loop).toBe(-1);
    expect(E.trkMoveScene(s, 0, 2).scenes.map(x => x.name)).toEqual(['B', 'C', 'A']); expect(E.trkAddScene(s).scenes[3]).toMatchObject({ name: 'Scene 4', rows: 48 });
    const one = newSong(); expect(E.trkDeleteScene(one, 0)).toBe(one);
  });
  it('are deleted from the scenes that have them too, and those after them are numbered after it', () => {
    const s = liveSong(), d = E.trkDeletePatterns(s, [0]);
    expect(d.patterns).toHaveLength(4); d.patterns.forEach((p, k) => expect(p).toBe(s.patterns[k + 1])); tidy(d);
    expect(d.scenes.map(x => x.cells)).toEqual([[null, cell(0), null, cell(2)], [null, null, cell(1), cell(2)], [cell(3), null, cell(1, -3), null]]);
    const more = E.trkDeletePatterns(s, [2, 0, 2]); expect(more.patterns.map(p => p.name)).toEqual(['lead', 'drums', 'twelve']); expect(more.scenes[2].cells).toEqual([cell(2), null, null, null]);
    // (the scenes that do not have it are the same ones, and so is a song that it changes nothing in)
    const last = E.trkDeletePatterns(s, [4]); expect(last.scenes.map((x, i) => x === s.scenes[i])).toEqual([true, true, false]);
    const free = E.trkClonePattern(s, 0); expect(E.trkDeletePatterns(free, [5]).scenes).toBe(free.scenes); expect(E.trkDeletePatterns(free, [5])).toEqual(s);
    for (const none of [[], [5], [-1], [0.5]]) expect(E.trkDeletePatterns(s, none)).toBe(s);
  });
  it('all deleted leave one, empty, in the channel that is worked in', () => {
    const s = liveSong(), all = s.patterns.map((_, k) => k), d = E.trkDeletePatterns(s, all, { scene: 1, ch: 3 });
    expect(d.patterns).toEqual([newPattern(32)]); expect(d.scenes.map(x => x.cells)).toEqual([[null, null, null, null], [null, null, null, cell(0)], [null, null, null, null]]); expect(d.scenes.map(x => x.name)).toEqual(['A', 'B', 'C']); tidy(d);
    expect(E.trkDeletePatterns(d, [0], { scene: 1, ch: 3 })).toBe(d); expect(E.trkDeletePatterns(d, [0], { scene: 0, ch: 0 }).scenes.map(x => x.cells.findIndex(c => c))).toEqual([0, -1, -1]);
    // (with no such channel, or none given, it is in no scene)
    for (const at of [undefined, { scene: 3, ch: 0 }, { scene: 0, ch: 4 }]) { const x = E.trkDeletePatterns(s, all, at); expect(x.patterns).toEqual([newPattern(64)]); expect(x.scenes.flatMap(y => y.cells).some(c => c)).toBe(false); expect(E.trkDeletePatterns(x, [0], at)).toBe(x); }
    // (a pattern that is empty but for its name, or what was turned in it, is one to delete)
    const named = { ...d, patterns: [newPattern(32, 'mine')] }; expect(E.trkDeletePatterns(named, [0], { scene: 1, ch: 3 })).toEqual(d);
    const long = { ...s, scenes: [{ ...s.scenes[0], rows: 256 }] }; expect(E.trkDeletePatterns(long, all, { scene: 0, ch: 0 }).patterns[0].rows).toHaveLength(128);
  });
  it('are known when no scene has them', () => {
    const s = E.trkClonePattern(E.trkClonePattern(liveSong(), 0), 3); expect(E.trkUnusedPatterns(liveSong())).toEqual([]); expect(E.trkUnusedPatterns(s)).toEqual([5, 6]);
    expect(E.trkUnusedPatterns(E.trkAssignPattern(s, 2, 3, null))).toEqual([5, 6]); expect(E.trkUnusedPatterns(E.trkAssignPattern(s, 2, 0, 5))).toEqual([4, 6]); expect(E.trkDeletePatterns(s, E.trkUnusedPatterns(s))).toEqual(liveSong());
    // (the one a song always has does not count, unless there is something in it)
    const none = E.trkEmptyScene(newSong(), 0); expect(E.trkUnusedPatterns(none)).toEqual([]); expect(E.trkUnusedPatterns({ ...none, patterns: [newPattern(64, 'mine')] })).toEqual([0]);
  });
  it('a scene is duplicated with copies of its patterns, each copied once', () => {
    const s = E.trkAssignPattern(liveSong(), 1, 1, 0, -7), d = E.trkDuplicateScene(s, 1, true);
    expect(d.scenes.map(x => x.name)).toEqual(['A', 'B', 'B 2', 'C']); expect(d.scenes[2].cells).toEqual([cell(5, 5), cell(5, -7), cell(6), cell(7)]); expect(d.scenes[1]).toBe(s.scenes[1]);
    expect(d.patterns.slice(5).map(p => p.name)).toEqual(['bass 2', 'pad 2', 'drums 2']); d.patterns.slice(5).forEach((p, i) => expect(p.rows).toBe(s.patterns[[0, 2, 3][i]].rows)); tidy(d);
    expect(E.trkDuplicateScene(s, 1).patterns).toBe(s.patterns); expect(E.trkDuplicateScene(E.trkEmptyScene(s, 1), 1, true).patterns).toBe(s.patterns);
    // (there is room for all three or none is made)
    const nearly = (n: number) => ({ ...s, patterns: [...s.patterns, ...Array.from({ length: n - s.patterns.length }, () => s.patterns[4])] });
    expect(E.trkDuplicateScene(nearly(197), 1, true).patterns).toHaveLength(200); const full = nearly(198); expect(E.trkDuplicateScene(full, 1, true)).toBe(full); expect(E.trkDuplicateScene(full, 1).scenes).toHaveLength(4);
  });
  it('a scene is emptied, and all of them are deleted: the patterns stay in the song', () => {
    const s = liveSong(), e = E.trkEmptyScene(s, 1);
    expect(e.scenes[1]).toEqual({ ...s.scenes[1], cells: [null, null, null, null] }); expect(e.scenes[0]).toBe(s.scenes[0]); expect(e.patterns).toBe(s.patterns); expect(E.trkEmptyScene(e, 1)).toBe(e); expect(E.trkEmptyScene(s, 3)).toBe(s);
    const long = { ...s, scenes: [{ ...s.scenes[0], rows: 48 }, ...s.scenes.slice(1)], loop: 2 }, d = E.trkDeleteScenes(long);
    expect(d.scenes).toEqual([{ name: 'Scene 1', rows: 48, cells: [null, null, null, null] }]); expect(d.loop).toBe(0); expect(d.patterns).toBe(s.patterns); tidy(d);
    expect(E.trkDeleteScenes(d)).toBe(d); expect(E.trkDeleteScenes({ ...long, loop: -1 }).loop).toBe(-1); expect(E.trkDeleteScenes(newSong()).scenes[0].cells[0]).toBeNull();
  });
});

describe('instruments and samples', () => {
  /** what a song's rows say by name, so that a new numbering shows as none */
  const byName = (s: TrkSong) => s.scenes.map(sc => sc.cells.map((c, ch) => c && s.patterns[c.pattern].rows.map(r => `${r.note} ${r.ins ? (ch === sc.cells.length - 1 ? s.samples : s.instruments)[r.ins - 1]?.name : ''}`)));
  it('are moved with their notes, a pattern of both kinds of channel too', () => {
    const s = E.trkAssignPattern(liveSong(), 2, 3, 0);
    const a = E.trkMoveInstrument(s, 1, 0);
    expect(a.instruments.map(i => i.name)).toEqual(['Bass', 'Lead', 'Pad']); expect(byName(a)).toEqual(byName(s)); expect(a.patterns).toHaveLength(6); expect(E.trkMoveInstrument(liveSong(), 0, 2).patterns).toHaveLength(5);
    const b = E.trkMoveSample(s, 1, 0);
    expect(byName(b)).toEqual(byName(s)); expect(b.samples.map(x => x.name)).toEqual(['snare', 'kick']); expect(byName(E.trkMoveSample(a, 0, 1))).toEqual(byName(s));
  });
  it('are taken out, and it is said how many notes had them', () => {
    const s = liveSong(), d = E.trkDeleteInstrument(s, 1);
    expect(E.trkCountUses(s)).toEqual({ patterns: [3, 1, 2, 2, 1], instruments: [4, 3, 4], samples: [2, 2] });
    expect(d.used).toBe(3); expect(rowText(d.song.patterns[0].rows[0])).toBe('C-3 .. ...'); expect(rowText(d.song.patterns[1].rows[32])).toBe('G-4 02 ...'); expect(d.song.patterns[3]).toBe(s.patterns[3]);
    const x = E.trkDeleteSample(s, 0); expect(x.used).toBe(2); expect(rowText(x.song.patterns[3].rows[4])).toBe('C-4 01 ...'); expect(x.song.samples).toHaveLength(1);
    const one = newSong(); expect(E.trkDeleteInstrument(one, 0).song).toBe(one);
    expect(E.trkDuplicateInstrument(s, 1).instruments[3]).toEqual({ ...s.instruments[1], name: 'Bass 2' }); expect(E.trkDuplicateSample(s, 0).samples[2].pcm).toBe(s.samples[0].pcm);
    expect(E.trkAddInstrument(s).instruments).toHaveLength(4); expect(E.trkAddSample(s, { ...sample(), rate: 1 }).samples[2].rate).toBe(1000);
  });
  it('go to two SIDs and back, with the samples last', () => {
    const s = liveSong(), two = E.trkSetSids(s, 2);
    expect(two.song.scenes[0].cells).toEqual([cell(0), cell(1), null, null, null, null, cell(3)]); expect(two.dropped).toBe(0); expect(E.trkSetSids(two.song, 1).song).toEqual(s);
    expect(E.trkSetSids(E.trkAssignPattern(two.song, 1, 4, 2), 1).dropped).toBe(1); expect(E.trkSetSids(s, 1).song).toBe(s);
  });
  it('have the first SID doubled on the second, an octave apart when it is asked for', () => {
    const one = liveSong(), s = E.trkSetSids(one, 2).song, d = E.trkDoubleSid(s, 12);
    expect(E.trkDoubled(s)).toBeNull(); expect(E.trkDoubleSid(one)).toBe(one); expect(E.trkDoubled(one)).toBeNull();
    d.scenes.forEach((x, i) => { expect(x.cells).toHaveLength(7); expect(x.cells.slice(3, 6)).toEqual(s.scenes[i].cells.slice(0, 3).map(c => c && { ...c, transpose: c.transpose + 12 })); expect(x.cells[6]).toBe(s.scenes[i].cells[6]); });
    expect(d.patterns).toBe(s.patterns); expect(E.trkDoubled(d)).toBe(12); expect(E.trkDoubleSid(d, 12)).toBe(d); expect(E.trkDoubled(E.trkDoubleSid(d, 0))).toBe(0); tidy(d);
    // (no further than a scene's channel can be moved, and all as far)
    const high = E.trkDoubleSid(E.trkTransposeCell(s, 0, 0, 40), 12); expect(E.trkDoubled(high)).toBe(8); tidy(high);
    expect(E.trkDoubled(E.trkAssignPattern(d, 0, 4, 2))).toBeNull();
    // both SIDs sound the same when nothing is moved
    const e = new TrkEngine(E.trkDoubleSid(s)); e.play();
    for (let i = 0; i < 300; i++) { e.tick(); expect([...e.regs[1].slice(0, 21)]).toEqual([...e.regs[0].slice(0, 21)]); }
  });
  it('are cleaned up, and the song sounds as before', () => {
    let s = E.trkClonePattern(liveSong(), 0); s = E.trkAssignPattern(s, 1, 0, 5); s = E.trkClonePattern(s, 2);
    s = E.trkAddInstrument({ ...s, instruments: [s.instruments[0], newInstrument('unused'), ...s.instruments.slice(1)], patterns: s.patterns.map((p, k) => (k === 3 ? p : { ...p, rows: p.rows.map(r => (r.ins > 1 ? { ...r, ins: r.ins + 1 } : r)) })) });
    const c = E.trkCleanUp(s);
    expect([c.patterns, c.duplicates, c.instruments]).toEqual([1, 1, 2]); expect(c.song.instruments.map(i => i.name)).toEqual(['Lead', 'Bass', 'Pad']); expect(c.song.patterns).toHaveLength(5);
    expect(replay(c.song, 2000)).toEqual(replay(s, 2000)); tidy(c.song);
    expect(E.trkCleanUp(c.song)).toEqual({ song: c.song, patterns: 0, duplicates: 0, instruments: 0 }); expect(E.trkCleanUp(c.song).song).toBe(c.song);
  });
});

describe('curves and steps', () => {
  const curve: TrkCurve = { points: [{ t: 0, v: 0 }, { t: 10, v: 100 }, { t: 20, v: 50 }], loop: 1 };
  it('have handles that keep their order', () => {
    expect(E.trkMovePoint(curve, 1, 99, 5000, PULSE_MAX).points[1]).toEqual({ t: 19, v: 4095 }); expect(E.trkMovePoint(curve, 1, -5, 7, PULSE_MAX).points[1]).toEqual({ t: 1, v: 7 }); expect(E.trkMovePoint(curve, 0, 5, 9, PULSE_MAX).points[0]).toEqual({ t: 0, v: 9 });
    expect(E.trkMovePoint(curve, 1, 40, 100, PULSE_MAX, { shift: true }).points.map(p => p.t)).toEqual([0, 40, 50]); expect(E.trkMovePoint(curve, 1, 10, 100, PULSE_MAX)).toBe(curve);
    expect(E.trkAddPoint(curve, 5)).toEqual({ points: [{ t: 0, v: 0 }, { t: 5, v: 50 }, { t: 10, v: 100 }, { t: 20, v: 50 }], loop: 2 }); expect(E.trkAddPoint(curve, 10, 3)).toBe(curve); expect(E.trkAddPoint(curve, 999, 3).points[3]).toEqual({ t: 274, v: 3 });
    expect(E.trkRemovePoint(curve, 1)).toEqual({ points: [{ t: 0, v: 0 }, { t: 20, v: 50 }], loop: -1 }); expect(E.trkRemovePoint(curve, 0)).toBe(curve); expect(E.trkSetLoop(curve, 2).loop).toBe(-1); expect(E.trkSetLoop(curve, 1.5).loop).toBe(-1); expect(E.trkSetLoop(curve, 0).loop).toBe(0);
  });
  it('have handles under zero where they may: a pitch goes down from the note as well', () => {
    const pitch: TrkCurve = { points: [{ t: 0, v: -100 }, { t: 10, v: 100 }], loop: -1 }, min = -BEND_MAX;
    expect(E.trkMovePoint(pitch, 1, 10, -9999, BEND_MAX, { min }).points[1]).toEqual({ t: 10, v: min }); expect(E.trkMovePoint(pitch, 0, 0, -5, PULSE_MAX).points[0]).toEqual({ t: 0, v: 0 });
    expect(E.trkAddPoint(pitch, 2, undefined, BEND_MAX, min).points[1]).toEqual({ t: 2, v: -60 }); expect(E.trkAddPoint(pitch, 20, -9999, BEND_MAX, min).points[2]).toEqual({ t: 20, v: min });
    expect(E.trkRemovePoint(E.trkAddPoint(pitch, 5, -300, BEND_MAX, min), 1)).toEqual(pitch);
    expect(E.trkShapeCurve('pluck', 12, -9999, 0, false, { max: BEND_MAX, min }).points.map(p => p.v)).toSatisfy((v: number[]) => v[0] === 0 && v[v.length - 1] === min && v.every((x, k) => !k || x < v[k - 1]));
  });
  it('have shapes', () => {
    const at = (c: TrkCurve, ...t: number[]) => t.map(x => Math.round(curveAt(c, x)));
    expect(at(E.trkShapeCurve('triangle', 100, 0, 1000, true), 0, 25, 50, 100, 150)).toEqual([0, 500, 1000, 0, 1000]); expect(at(E.trkShapeCurve('rise', 1000, 0, 1000, false), 0, 500, 1000, 2000)).toEqual([0, 500, 1000, 1000]);
    expect(at(E.trkShapeCurve('saw', 11, 0, 100, true), 0, 5, 10, 11)).toEqual([0, 50, 100, 0]);
    const p = E.trkShapeCurve('pluck', 80, 100, 900, false); expect(at(p, 0, 80)).toEqual([900, 100]); expect(curveAt(p, 10)).toBeLessThan(620);
    expect(E.trkShapeCurve('random', 64, 0, 4095, true, { seed: 2 })).not.toEqual(E.trkShapeCurve('random', 64, 0, 4095, true, { seed: 3 }));
    fc.assert(fc.property(fc.constantFrom(...E.TRK_SHAPES), fc.integer({ min: -5, max: 6000 }), fc.integer({ min: -2000, max: 5000 }), fc.integer({ min: -2000, max: 5000 }), fc.boolean(), fc.nat(1000), fc.constantFrom([PULSE_MAX, 0], [CUTOFF_MAX, 0], [BEND_MAX, -BEND_MAX]), (kind, n, lo, hi, loop, seed, [max, min]) => {
      const c = E.trkShapeCurve(kind, n, lo, hi, loop, { seed, max, min });
      expect(tidyCurve(c, max, 0, min)).toEqual(c); if (kind !== 'flat') expect(c.points[c.points.length - 1].t).toBe(Math.max(1, Math.min(5000, n)));
    }));
  });
  it('have steps with a filter of their own, which the song\'s file keeps', () => {
    const i = { ...newInstrument(), steps: E.trkStepsFromChord([0, 4, 7], 2, 0x21), stepLoop: 1 }, b = E.trkSetStepFilter(i, 1, 2);
    expect(b.steps).toEqual([i.steps[0], { ...i.steps[1], filter: 2 }, i.steps[2]]);
    expect(E.trkSetStepFilter(b, 1, 2)).toBe(b); expect(E.trkSetStepFilter(i, 1, 0)).toBe(i); expect(E.trkSetStepFilter(b, 1, 0)).toEqual(i); expect(E.trkSetStepFilter(i, 9, 2)).toBe(i);
    // it goes with the step
    expect(E.trkSetStepPitch(E.trkSetStepWave(E.trkSetStepFrames(b, 1, 5), 1, 0x81), 1, 3).steps[1]).toEqual({ frames: 5, wave: 0x81, pitch: 3, abs: false, filter: 2 });
    expect(E.trkMoveStep(b, 1, 0).steps[0].filter).toBe(2); expect(E.trkInsertStep(b, 2, b.steps[1]).steps.map(s => s.filter ?? 0)).toEqual([0, 2, 2, 0]);
    // a song without any is written as it was before there were such steps
    const s = newSong(), of = (x: typeof i) => ({ ...s, instruments: [x] });
    expect(JSON.parse(songText(of(i))).version).toBe(1); expect(songText(of(i))).not.toContain('"filter": 2');
    expect(JSON.parse(songText(of(b))).version).toBe(3); expect(readSong(songText(of(b)))).toEqual(tidySong(of(b))); expect(readSong(songText(of(b))).instruments[0].steps).toEqual(b.steps);
    // what a file has that is no kind of filter is left out
    expect(tidyInstrument({ ...i, steps: [0, 7, 8, -1, 'band', null, 2.4].map(filter => ({ ...i.steps[0], filter })) }).steps.map(x => x.filter)).toEqual([undefined, 7, 7, undefined, undefined, undefined, 2]);
  });
  it('have steps that are changed, moved and taken out, the loop with them', () => {
    const i = { ...newInstrument(), steps: E.trkStepsFromChord([0, 4, 7], 2, 0x21), stepLoop: 1 }, pitch = (x: typeof i) => x.steps[x.stepLoop]?.pitch;
    expect(pitch(E.trkInsertStep(i, 0))).toBe(4); expect(pitch(E.trkMoveStep(i, 1, 2))).toBe(4); expect(pitch(E.trkMoveStep(i, 0, 2))).toBe(4); expect(pitch(E.trkRemoveStep(i, 0))).toBe(4); expect(pitch(E.trkRemoveStep(i, 1))).toBe(7);
    expect(E.trkSetStepPitch(i, 0, 99, true).steps[0]).toEqual({ frames: 2, wave: 0x21, pitch: 95, abs: true }); expect(E.trkSetStepWave(i, 0, 0x21)).toBe(i); expect(E.trkSetStepFrames(i, 2, 999).steps[2].frames).toBe(254); expect(E.trkSetStepLoop(i, 7).stepLoop).toBe(-1);
  });
});

describe('the envelope', () => {
  it('is drawn as the SID has it', () => {
    const at = (points: E.TrkLevel[], ms: number) => { const k = points.findIndex(p => p.ms >= ms); if (k < 0) return 0; const b = points[k], a = points[Math.max(0, k - 1)]; return b.ms === a.ms ? b.level : a.level + (b.level - a.level) * (ms - a.ms) / (b.ms - a.ms); };
    for (const [ad, sr, hold] of [[0x09, 0xa8, 25], [0x5a, 0x08, 60], [0xa9, 0x46, 5], [0x00, 0xf9, 10], [0x8b, 0x39, 12], [0xaa, 0x0a, 2]]) {
      const p = E.trkAdsrLevels(ad, sr, hold), clock = trkClock({ clock: 'pal' }), off = hold * trkFrame({ clock: 'pal' }), chip = new SidChip({ rate: 8000, clock });
      chip.write(5, ad, 0); chip.write(6, sr, 0); chip.write(4, 0x11, 0);
      let gone = false;
      for (let t = 0; t < clock * 3; t += 4000) {
        if (!gone && t >= off) { chip.run(off); chip.write(4, 0x10, off); gone = true; }
        chip.run(t); chip.take();
        // (a rate changed to a faster one can wait until the SID's counter has gone round, 32768 cycles)
        const have = chip.level(0) / 255, a = at(p, t / clock * 1000), b = at(p, Math.max(t < off ? 0 : off, t - 33_000) / clock * 1000);
        expect(have > Math.min(a, b) - 0.02 && have < Math.max(a, b) + 0.02, `${ad.toString(16)} ${sr.toString(16)} at ${t}: ${have}, drawn ${a}`).toBe(true);
      }
    }
  });
  it('has its handles\' points, and times that are near', () => {
    expect(E.trkAdsrLevels(0x58, 0x84, 50).filter(p => p.at).map(p => p.at)).toEqual(['peak', 'sustain', 'off', 'end']); expect(E.trkAdsrLevels(0xf0, 0xf0, 5).filter(p => p.at).map(p => p.at)).toEqual(['off', 'end']);
    expect(E.TRK_ATTACK_MS.map(E.trkNearestAttack)).toEqual([...Array(16).keys()]); expect(E.TRK_DECAY_MS.map(E.trkNearestDecay)).toEqual([...Array(16).keys()]); expect([E.trkNearestAttack(0), E.trkNearestAttack(1e9), E.trkNearestDecay(NaN)]).toEqual([0, 15, 0]);
    fc.assert(fc.property(fc.nat(255), fc.nat(255), fc.nat(300), (ad, sr, hold) => {
      const p = E.trkAdsrLevels(ad, sr, hold);
      expect(p.every((x, i) => x.level >= 0 && x.level <= 1 && (!i || x.ms >= p[i - 1].ms))).toBe(true); expect(p[p.length - 1]).toMatchObject({ level: 0, at: 'end' });
    }));
  });
});

describe('any edits one after the other', () => {
  const n = fc.integer({ min: -3, max: 300 }), few = fc.integer({ min: -1, max: 7 }), op = fc.record({ what: fc.nat(45), a: few, b: few, x: n, y: n, z: n, f: fc.boolean() });
  /** an edit by its number */
  function edit(s: TrkSong, o: { what: number; a: number; b: number; x: number; y: number; z: number; f: boolean }): TrkSong {
    const { a, b, x, y, z, f } = o, range = { fromCh: a, toCh: b, fromRow: x, toRow: y }, one: E.TrkStepped | undefined = s.instruments[a], i = s.instruments[a];
    const ins = (v: Partial<typeof i>) => (i ? { ...s, instruments: s.instruments.map((q, k) => (k === a ? { ...q, ...v } : q)) } : s);
    const steps = (g: (q: typeof i) => typeof i) => (one ? ins(g(i)) : s), pulse = (g: (c: TrkCurve) => TrkCurve) => (i ? ins({ pulse: g(i.pulse) }) : s), cutoff = (g: (c: TrkCurve) => TrkCurve) => (i ? ins({ filter: { ...i.filter, cutoff: g(i.filter.cutoff) } }) : s), bend = (g: (c: TrkCurve) => TrkCurve) => (i ? ins({ bend: g(i.bend) }) : s);
    switch (o.what) {
      case 0: return E.trkSetRow(s, a, x, { note: y, ins: b, cmd: z & 15, arg: z });
      case 1: return E.trkSetRowField(s, a, x, (['note', 'ins', 'cmd', 'arg'] as const)[y & 3], z);
      case 2: return E.trkClearRange(s, a, x, y);
      case 3: return E.trkInsertRow(s, a, x);
      case 4: return E.trkDeleteRow(s, a, x);
      case 5: return E.trkPaste(E.trkCut(s, a & 3, range).song, b, a, z, E.trkCopy(s, a & 3, range));
      case 6: return E.trkTranspose(s, z % 4, range, z - 100);
      case 7: return E.trkInterpolate(s, z % 4, range);
      case 8: return E.trkSetInstrument(s, z % 4, range, z);
      case 9: return E.trkResizePattern(s, a, x, f ? 'repeat' : 'empty');
      case 10: return E.trkDoublePattern(s, a);
      case 11: return E.trkNewPatternIn(s, a, b);
      case 12: return E.trkClonePattern(s, a);
      case 13: return E.trkUniquePattern(s, a, b);
      case 14: return E.trkAssignPattern(s, a, b, f ? null : x % 8, y - 100);
      case 15: return E.trkTransposeCell(s, a, b, x - 100);
      case 16: return E.trkAddScene(s, a, x);
      case 17: return E.trkDuplicateScene(s, a, f);
      case 18: return E.trkDeleteScene(s, a);
      case 19: return E.trkMoveScene(s, a, b);
      case 20: return f ? E.trkAddInstrument(s) : E.trkDuplicateInstrument(s, a);
      case 21: return E.trkDeleteInstrument(s, a).song;
      case 22: return E.trkMoveInstrument(s, a, b);
      case 23: return f ? E.trkAddSample(s, sample()) : E.trkDuplicateSample(s, a);
      case 24: return E.trkDeleteSample(s, a).song;
      case 25: return E.trkMoveSample(s, a, b);
      case 26: return E.trkSetSids(s, f ? 2 : 1).song;
      case 27: return E.trkCleanUp(s).song;
      case 28: return pulse(c => E.trkMovePoint(c, b, x + 0.4, y * 20, PULSE_MAX, { shift: f }));
      case 29: return cutoff(c => E.trkAddPoint(c, x, f ? undefined : y * 20, CUTOFF_MAX));
      case 30: return pulse(c => E.trkRemovePoint(E.trkAddPoint(c, x), b));
      case 31: return cutoff(c => E.trkSetLoop(c, b));
      case 32: return pulse(() => E.trkShapeCurve(E.TRK_SHAPES[z % 7 | 0] ?? 'flat', x * 20, y, z * 15, f));
      case 33: return steps(q => E.trkSetStepPitch(E.trkSetStepWave(q, b, x), b, y - 50, f));
      case 34: return steps(q => E.trkInsertStep(E.trkSetStepFrames(q, b, x), y));
      case 35: return steps(q => E.trkRemoveStep(q, b));
      case 36: return steps(q => E.trkSetStepLoop(E.trkMoveStep(q, b, x), y % 4));
      case 37: return bend(c => E.trkMovePoint(c, b, x + 0.4, (y - 150) * 20, BEND_MAX, { shift: f, min: -BEND_MAX }));
      case 38: return bend(c => E.trkAddPoint(c, x, f ? undefined : (y - 150) * 20, BEND_MAX, -BEND_MAX));
      case 39: return bend(c => E.trkSetLoop(E.trkRemovePoint(c, a), b));
      case 40: return bend(() => E.trkShapeCurve(E.TRK_SHAPES[z % 7 | 0] ?? 'flat', x * 20, (y - 150) * 15, z * 5, f, { max: BEND_MAX, min: -BEND_MAX }));
      case 41: return { ...ins({ steps: E.trkStepsFromChord([x, y, z], x, y) , stepLoop: -1 }) };
      case 42: return E.trkDeletePatterns(s, f ? [a, b, x] : [a]);
      case 43: return E.trkDeletePatterns(s, f ? s.patterns.map((_, k) => k) : E.trkUnusedPatterns(s), { scene: a, ch: b });
      case 44: return E.trkEmptyScene(s, a);
      default: return E.trkDeleteScenes(s);
    }
  }
  it('give a song with nothing to put right, and leave the one they were given as it was', () => {
    fc.assert(fc.property(fc.array(op, { minLength: 1, maxLength: 12 }), ops => {
      let s = liveSong();
      for (const o of ops) {
        const before = songText(s), t = edit(s, o);
        expect(songText(s)).toBe(before);
        // (what is as it was is the same one; a change is a change)
        if ((o.what < 27 || o.what > 41) && t !== s && ![5, 16, 17, 26].includes(o.what)) expect(songText(t)).not.toBe(before);
        expect(tidySong(t)).toEqual(t);
        s = t;
      }
      expect(readSong(songText(s))).toEqual(s);
    }), { numRuns: 500, seed: 7 });
  }, 60_000);
});
void NOTE_OFF; void tidyInstrument;
