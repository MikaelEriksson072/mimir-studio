/* A set recorded live (spec 10.10): its scenes as whole bars, the song changed while it is recorded and after it, and the
 * pitch wheel over the notes played by hand. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { newSet, trkSetMoved, trkSetResult, type TrkSet } from '../src/tracker/set';
import { NOT_TURNED, TrkEngine } from '../src/tracker/engine';
import { trkCleanUp } from '../src/tracker/edit';
import { trkTakeResult, trkTakeRows } from '../src/tracker/take';
import { newInstrument, newPattern, newSong, rowOf, trkFrequencies, type TrkCell, type TrkSong } from '../src/tracker/song';

const cell = (pattern: number, transpose = 0): TrkCell => ({ pattern, transpose });
function song(more: Partial<TrkSong> = {}): TrkSong {
  const s = newSong(), pat = (len: number, rows: Record<number, string>, name: string) => { const p = newPattern(len, name); for (const [k, t] of Object.entries(rows)) p.rows[+k] = rowOf(t); return p; };
  s.instruments = ['Lead', 'Bass', 'Idle', 'Pad'].map((n, i) => ({ ...newInstrument(n), ad: i, restart: 'soft' as const }));
  s.patterns = [pat(16, { 0: 'C-3 02 ...', 4: 'G-3 .. ...', 8: 'C-4 .. ...' }, 'bass'), pat(16, { 0: 'C-1 03 ...' }, 'unused'), pat(32, { 0: 'E-4 04 ...', 20: 'D-4 .. ...' }, 'pad')];
  s.scenes = [{ name: 'A', rows: 32, cells: [cell(0), cell(2), null, null] }, { name: 'B', rows: 16, cells: [cell(0, 5), null, null, null] }];
  return { ...s, ...more };
}
/** the engine run until it has read so many rows; \`act\` before each */
function live(e: TrkEngine, rows: number, act: (row: number) => void): void {
  let n = -1;
  while (e.take!.length < rows) { if (n !== e.take!.length) { n = e.take!.length; act(n); } e.tick(); }
}
const starts = (s: TrkSong, from: number) => s.scenes.slice(from).reduce<number[]>((a, x) => [...a, a[a.length - 1] + x.rows], [0]);

describe('a set as whole bars', () => {
  const recorded = (from: number, to: number) => { const s = song(), e = new TrkEngine(s); e.take = []; live(e, to, r => { if (!r) e.launchScene(0); }); return { s, take: e.take!.slice(from) }; };
  it('begun a little into a bar has that bar, begun late in one begins with the next', () => {
    for (const [from, rows, note] of [[3, 48, 0], [11, 32, 1], [16, 32, 1]] as const) {
      const { s, take } = recorded(from, 48), r = trkTakeResult(s, take, { keep: true, bars: true });
      expect(trkTakeRows(s, take, { keep: true, bars: true })).toBe(rows); expect(r.rows).toBe(rows);
      expect(r.song.scenes.slice(2).every(x => x.rows % 16 === 0)).toBe(true);
      // (the first note of a bar that was there from its start is on the first row)
      const c = r.song.scenes[2].cells[0]!; expect(r.song.patterns[c.pattern].rows[0].note > 0).toBe(!!note);
    }
  });
  it('ended inside a bar is silent for the rest of it', () => {
    const { s, take } = recorded(0, 37), r = trkTakeResult(s, take, { keep: true, bars: true });
    expect(r.rows).toBe(48);
    const e = new TrkEngine(r.song); e.play(2);
    const gates: number[] = [];
    for (let row = 0; row < 48; row++) for (let f = 0; f < 6; f++) { e.tick(); if (f === 4) gates.push(e.regs[0][4] & 1); }
    expect(gates.slice(0, 37).some(g => g)).toBe(true); expect(gates.slice(38).every(g => !g)).toBe(true);
  });
  it('that was still for a while begins its next clip at a bar', () => {
    const s = song(), e = new TrkEngine(s); e.take = [];
    // (all stopped at row 16; the clip at row 21 begins a bar of its own)
    live(e, 60, r => { if (!r) e.launch(0, cell(0)); if (r === 10) e.launch(0, null); if (r === 21) e.launch(1, cell(2)); });
    const r = trkTakeResult(s, e.take!, { keep: true, bars: true });
    expect(r.rows % 16).toBe(0);
    const lead = r.song.scenes.slice(2).flatMap(x => Array.from({ length: x.rows }, (_, k) => { const c = x.cells[1], p = c && r.song.patterns[c.pattern].rows; return p ? p[k % p.length].note : 0; }));
    expect(lead.findIndex(n => n > 0 && n < 97)).toBe(32);
  });
  it('has scenes of whole bars alone, whatever was done and whenever', () => {
    const act = fc.record({ row: fc.nat(100), ch: fc.nat(2), p: fc.constantFrom(-1, 0, 2), by: fc.integer({ min: -5, max: 5 }) });
    fc.assert(fc.property(fc.array(act, { minLength: 1, maxLength: 10 }), fc.nat(30), fc.constantFrom(1, 4, 16), fc.constantFrom(12, 16), fc.constantFrom<[number, number]>([6, 6], [5, 3]), (acts, from, quantize, bar, speed) => {
      const s = song({ bar, speed }), e = new TrkEngine(s); e.take = []; e.quantize = quantize;
      live(e, 120, r => { if (!r) e.launch(0, cell(0)); for (const a of acts) if (a.row === r) e.launch(a.ch, a.p < 0 ? null : cell(a.p, a.by)); });
      const take = e.take!.slice(from), r = trkTakeResult(s, take, { keep: true, bars: true });
      expect(starts(r.song, 2).every(x => x % bar === 0)).toBe(true); expect(r.lost).toBe(0); expect(trkTakeRows(s, take, { keep: true, bars: true })).toBe(r.rows);
    }), { numRuns: 200, seed: 3 });
  });
});

describe('the song changed while a set is recorded', () => {
  /** the instruments' names of the notes of the scenes that were made */
  const names = (s: TrkSong, from: number) => new Set(s.scenes.slice(from).flatMap(x => x.cells.slice(0, 3).flatMap(c => (c ? s.patterns[c.pattern].rows.filter(r => r.note && r.ins).map(r => s.instruments[r.ins - 1].name) : []))));
  const set = (s: TrkSong, rows: number): { e: TrkEngine; set: TrkSet } => { const e = new TrkEngine(s); e.take = []; live(e, rows, r => { if (!r) e.launchScene(0); }); return { e, set: { ...newSet(), rows: e.take! } }; };
  it('cleaned up: the notes keep their instruments and the clips their patterns', () => {
    const s = song(), a = set(s, 20), now = trkCleanUp(s).song;
    expect([now.patterns.length, now.instruments.length]).toEqual([2, 2]);
    a.e.setSong(now); a.e.take = []; live(a.e, 28, () => undefined);
    const moved = trkSetMoved(a.set, s, now), all = { ...moved, rows: [...moved.rows, ...a.e.take!] }, r = trkSetResult(now, all, { keep: true, bars: true });
    expect(names(r.song, 2)).toEqual(new Set(['Bass', 'Pad'])); expect(r.patterns).toBe(0); expect(r.without).toBe(0);
    expect(r.song.scenes[2].cells.slice(0, 2)).toEqual([cell(0), cell(1)]);
  });
  it('an instrument moved in the list is the same one in the scenes', () => {
    const s = song(), a = set(s, 32), now = { ...s, instruments: [...s.instruments].reverse(), patterns: s.patterns.map(p => ({ ...p, rows: p.rows.map(r => (r.ins ? { ...r, ins: 5 - r.ins } : r)) })) };
    const r = trkSetResult(now, trkSetMoved(a.set, s, now), { keep: true, bars: true });
    expect(names(r.song, 2)).toEqual(new Set(['Bass', 'Pad']));
  });
  it('one that is gone from the song comes back with the scenes, once', () => {
    const s = song(), e = new TrkEngine(s); e.take = []; e.launch(0, cell(1)); live(e, 32, () => undefined);
    const now = trkCleanUp(s).song; expect(now.instruments.map(i => i.name)).toEqual(['Bass', 'Pad']);
    const moved = trkSetMoved({ ...newSet(), rows: e.take!, hand: [{ row: 3, ch: 1, note: 50, ins: 3 }, { row: 5, ch: 3, note: 50, ins: 1, digi: true }] }, s, now), r = trkSetResult(now, moved, { keep: true, bars: true });
    expect(moved.instruments.map(i => i.name)).toEqual(['Idle']); expect(moved.hand.map(h => h.ins)).toEqual([256, 1]);
    expect(r.song.instruments.map(i => i.name)).toEqual([...now.instruments.map(i => i.name), 'Idle']); expect(names(r.song, 2)).toEqual(new Set(['Idle']));
    // the clean up undone: it is there, and is not put in again
    const undone = trkSetResult(s, trkSetMoved(moved, now, s), { keep: true, bars: true });
    expect(undone.song.instruments).toHaveLength(4); expect(names(undone.song, 2)).toEqual(new Set(['Idle']));
  });
  it('nothing moved is the same set', () => {
    const s = song(), a = set(s, 20).set;
    expect(trkSetMoved(a, s, { ...s, title: 'x', instruments: s.instruments.map((x, i) => (i ? x : { ...x, ad: 9 })) })).toBe(a);
  });
});

describe('the pitch wheel', () => {
  const f = trkFrequencies('pal'), hz = (e: TrkEngine, v: number) => e.regs[0][v * 7] | (e.regs[0][v * 7 + 1] << 8);
  const run = (e: TrkEngine, n: number) => { for (let i = 0; i < n; i++) e.tick(); }, bend = (e: TrkEngine, by: number) => { e.knobs = { ...NOT_TURNED, bend: by }; };
  it('bends the notes played by hand, not the clips\'', () => {
    const e = new TrkEngine(song()); e.launchScene(0); run(e, 6);
    e.noteOn(2, 49, 1); run(e, 2); bend(e, 2); run(e, 1);
    expect(hz(e, 2)).toBeGreaterThan(f[50] - 3); expect(Math.abs(hz(e, 2) - f[50])).toBeLessThanOrEqual(3); expect(hz(e, 0)).toBe(f[36]);
    bend(e, -2); run(e, 1); expect(Math.abs(hz(e, 2) - f[46])).toBeLessThanOrEqual(3);
    bend(e, 0); run(e, 1); expect(hz(e, 2)).toBe(f[48]);
  });
  it('lets go of a voice as the clip plays on it again', () => {
    const e = new TrkEngine(song()); e.launchScene(0); run(e, 4);
    bend(e, 1); e.noteOn(0, 60, 1); run(e, 2); e.noteOff(0); expect(hz(e, 0)).not.toBe(f[59]);
    run(e, 6 * 8); expect(hz(e, 0)).toBe(f[48]);
  });
});
