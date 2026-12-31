/* SidTracker's metronome (spec 10.10, lib/tracker-metronome.ts), run in its worker with a sound output of our own: a click
 * where each beat is heard, a higher one on a bar's first, and none in a set that is recorded. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSong, tidySong, type TrkSong } from '@mimir/core';
import type { TrkDo, TrkWorkerIn, TrkWorkerOut } from '../src/workers/tracker.worker';

const RATE = 48_000, FRAME = 960;
let said: TrkWorkerOut[] = [], heard: Float32Array[] = [];
const self_ = { onmessage: null as ((e: { data: TrkWorkerIn }) => void) | null, postMessage: (m: TrkWorkerOut) => { said.push(m); } };
const feed = { onmessage: null as ((e: { data: { need: number; gen: number } }) => void) | null, postMessage: (m: { samples?: Float32Array }) => { if (m.samples) heard.push(m.samples); } };
const tell = (d: TrkWorkerIn | TrkDo) => self_.onmessage!({ data: d });
/** `part`: how much of a frame the output asks for at a time */
const run = (frames: number, part = 0.5) => { for (let i = 0; i < frames / part; i++) feed.onmessage!({ data: { need: Math.round(FRAME * part), gen: 1 } }); };
const c = { pattern: 0, transpose: 0 };
/** a song with no notes: all that is heard is the clicks */
const song = (o: Partial<TrkSong> = {}): TrkSong => tidySong({ ...newSong(), scenes: [{ name: 'a', rows: 64, cells: [c, null, null, null] }], ...o });
const open = (s = song()) => { tell({ t: 'open', song: s, rate: RATE, feed: feed as unknown as MessagePort }); run(25); said = []; heard = []; };
/** the clicks in what was heard: where they begin, in rows of six frames from the first, and whether each is a high one */
function clicks(row = 6 * trueFrame): { row: number; high: boolean }[] {
  const all = new Float32Array(heard.reduce((n, x) => n + x.length, 0)), out: { at: number; high: boolean }[] = [];
  let o = 0; for (const x of heard) { all.set(x, o); o += x.length; }
  for (let i = 0; i < all.length; i++) if (Math.abs(all[i]) > 0.02) {
    let n = 0; for (let k = i; k < i + 480; k++) if (all[k] < 0 !== all[k + 1] < 0) n++;
    out.push({ at: i, high: n > 28 }); i += 3000;
  }
  return out.map(x => ({ row: Math.round(100 * (x.at - out[0].at) / row) / 100, high: x.high }));
}
/** samples of one frame of a PAL C64 */
const trueFrame = RATE * 19656 / 985248;
const play = (row = 0, loop = false) => tell({ t: 'play', scene: 0, row, loop });
const counted = (bars: number, row = 0, loud = 1) => tell({ t: 'play', scene: 0, row, loop: false, count: { bars, loud } });
/** (the worker tells how it stands at most each 15 ms by itself, and after whatever is done) */
const now = () => { tell({ t: 'spread', spread: 1 }); return said.flatMap(m => (m.t === 'now' ? [m.now] : [])).pop()!; };
const played = () => said.flatMap(m => (m.t === 'played' ? [[m.ch, m.note, m.place.row]] : []));

beforeAll(async () => { vi.stubGlobal('self', self_); await import('../src/workers/tracker.worker'); });
beforeEach(() => open());

describe('the metronome', () => {
  it('clicks on each beat, higher on the first of a bar, however much sound is asked for at a time', () => {
    for (const part of [0.13, 0.5, 2.7]) {
      open(); tell({ t: 'metronome', loud: 1 }); play(); run(6 * 33, part);
      const all = clicks();
      expect(all.map(x => x.high)).toEqual([true, false, false, false, true, false, false, false, true]);
      all.forEach((x, i) => expect(x.row).toBeCloseTo(i * 4, 1));
    }
  });
  it('is silent when it is off, when nothing plays, and at once when it is stopped', () => {
    play(); run(100); expect(clicks()).toEqual([]);
    tell({ t: 'stop' }); tell({ t: 'metronome', loud: 1 }); run(100); expect(clicks()).toEqual([]);
    play(); run(30); expect(clicks().length).toBe(2);
    tell({ t: 'stop' }); heard = []; run(100); expect(clicks()).toEqual([]);
  });
  it('goes by the rows of the scene, from wherever it is played, and by the song\'s beat and bar', () => {
    tell({ t: 'metronome', loud: 1 }); play(6); run(6 * 11);
    // (from row 6: rows 8, 12 and 16)
    expect(clicks().map(x => x.high)).toEqual([false, false, true]);
    open(song({ beat: 3, bar: 9 })); tell({ t: 'metronome', loud: 1 }); play(); run(6 * 10);
    const all = clicks();
    expect(all.map(x => x.high)).toEqual([true, false, false, true]);
    all.forEach((x, i) => expect(x.row).toBeCloseTo(i * 3, 1));
  });
  it('clicks once on a beat with swing, and where the tempo is changed in the middle of a row', () => {
    open(song({ speed: [9, 3] })); tell({ t: 'metronome', loud: 1 }); play(); run(6 * 17);
    expect(clicks().map(x => Math.round(x.row))).toEqual([0, 4, 8, 12, 16]);
    open(); tell({ t: 'metronome', loud: 1 }); play();
    for (let i = 0; i < 40; i++) { run(3); tell({ t: 'speed', even: i % 2 ? 6 : 4, odd: i % 2 ? 6 : 4 }); }
    const at = clicks(1).map(x => x.row / trueFrame);
    for (let i = 1; i < at.length; i++) { expect(at[i] - at[i - 1]).toBeGreaterThan(15); expect(at[i] - at[i - 1]).toBeLessThan(25); }
  });
  it('clicks on the last row of a scene when that is a beat, and not after the song\'s end', () => {
    open(song({ beat: 1, bar: 4, loop: -1, scenes: [{ name: 'a', rows: 8, cells: [c, null, null, null] }] }));
    tell({ t: 'metronome', loud: 1 }); play(); run(6 * 20);
    expect(clicks().map(x => Math.round(x.row))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('clicks live while a clip plays, and not when only the clock goes on', () => {
    tell({ t: 'metronome', loud: 1 }); tell({ t: 'live' }); run(6 * 20); expect(clicks()).toEqual([]);
    tell({ t: 'quantize', rows: 16 }); tell({ t: 'launch', ch: 0, cell: c }); run(6 * 18);
    expect(clicks().map(x => x.high)).toEqual([true, false, false, false, true]);
  });
  it('is not in the sound of a set that is recorded', () => {
    tell({ t: 'metronome', loud: 1 }); tell({ t: 'take', on: true }); play(); run(6 * 40); tell({ t: 'take', on: false }); run(6 * 20); tell({ t: 'stop' }); run(600);
    expect(clicks().length).toBeGreaterThan(9);
    const kept = said.flatMap(m => (m.t === 'sound' ? [...m.block.data] : []));
    expect(kept.length).toBeGreaterThan(RATE * 3);
    expect(kept.reduce((a, x) => Math.max(a, Math.abs(x)), 0) / 32767).toBeLessThan(0.02);
  });
});

describe('the bars counted before the song plays', () => {
  it('click in step with the song, with the metronome off too, and the song begins after them', () => {
    counted(1); run(6 * 15); expect(clicks().map(x => [Math.round(x.row), x.high])).toEqual([[0, true], [4, false], [8, false], [12, false]]);
    expect(now().mode).toBe('stop'); run(6 * 3); expect(now().mode).toBe('song'); run(6 * 20); expect(clicks().length).toBe(4);
    for (const part of [0.13, 2.7]) {
      open(); tell({ t: 'metronome', loud: 1 }); counted(2); run(6 * 41, part);
      const all = clicks();
      expect(all.map(x => x.high)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => i % 4 === 0));
      all.forEach((x, i) => expect(x.row).toBeCloseTo(i * 4, 1));
    }
  });
  it('say the beats that are left', () => {
    const left: number[] = []; counted(1);
    for (let i = 0; i < 6 * 18; i++) { run(1); const n = now().counting; if (n !== left[left.length - 1]) left.push(n); }
    expect(left).toEqual([4, 3, 2, 1, 0]);
  });
  it('go by the row the song begins at, its swing and its tempo there', () => {
    tell({ t: 'metronome', loud: 1 }); counted(1, 6); run(6 * 29);
    // (from row 6, a bar before: the beats at -8, -4, 0 and 4, then 8, 12 and 16 as the song plays)
    const all = clicks(); expect(all.map(x => x.high)).toEqual([false, false, true, false, false, false, true]); all.forEach((x, i) => expect(x.row).toBeCloseTo(i * 4, 1));
    open(song({ speed: [9, 3] })); tell({ t: 'metronome', loud: 1 }); counted(1); run(6 * 25); clicks().forEach((x, i) => expect(x.row).toBeCloseTo(i * 4, 1));
  });
  it('are over at once with Stop, and with something else that is played', () => {
    counted(1); run(30); tell({ t: 'stop' }); expect(now().counting).toBe(0); heard = []; run(150); expect(clicks()).toEqual([]); expect(now().mode).toBe('stop');
    counted(1); run(30); play(); run(10); expect(now()).toMatchObject({ mode: 'song', counting: 0 });
    // (what plays is stopped for it)
    counted(1); run(2); expect(now()).toMatchObject({ mode: 'stop', counting: 4 });
    tell({ t: 'launch', ch: 0, cell: c }); run(6 * 20); expect(now()).toMatchObject({ mode: 'live', counting: 0 });
  });
  it('are silent with no volume, and are not counted in a set that is recorded', () => {
    counted(1, 0, 0); run(30); expect(now().counting).toBeGreaterThan(0); expect(clicks()).toEqual([]);
    open(); tell({ t: 'take', on: true }); counted(1); run(4); expect(now()).toMatchObject({ mode: 'song', counting: 0 });
  });
  it('a key pressed while they are counted writes nothing, but one just before the song is its first note', () => {
    counted(1); run(40);
    tell({ t: 'on', ch: 0, note: 40, ins: 1, write: true }); run(6); tell({ t: 'off', ch: 0, note: 40, write: true }); expect(played()).toEqual([]);
    run(6 * 16 - 46 - 2); tell({ t: 'on', ch: 0, note: 41, ins: 1, write: true }); expect(played()).toEqual([[0, 41, 0]]);
    run(6 * 3); tell({ t: 'off', ch: 0, note: 41, write: true }); run(6); expect(played().slice(1)).toEqual([[0, 97, 3]]);
    // (with long rows it waits for the song to begin; let go before that as well, it is a note of one row)
    open(song({ speed: [12, 12] })); counted(1); run(12 * 16 - 5); tell({ t: 'on', ch: 0, note: 41, ins: 1, write: true }); tell({ t: 'off', ch: 0, note: 41, write: true }); expect(played()).toEqual([]); run(24);
    expect(played()).toEqual([[0, 41, 0], [0, 97, 1]]);
  });
});
