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
