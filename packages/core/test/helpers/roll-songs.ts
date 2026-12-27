/* Songs made at random, for the tests of SidTracker's piano roll: every command, instruments that begin each way, patterns
 * and scenes of any length. */
import { CMD, newInstrument, newSong, NOTE_OFF, tidyRow, type TrkInstrument, type TrkRow, type TrkSample, type TrkSong } from '../../src/tracker/song';

/** numbers at random, the same for the same seed */
export function dice(seed: number) {
  let x = (Math.imul(seed + 1, 0x9e3779b1) | 1) >>> 0;
  const f = (): number => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  f(); f();
  return { n: (k: number) => Math.floor(f() * k), of: <T>(a: readonly T[]): T => a[Math.floor(f() * a.length)], p: (q: number) => f() < q };
}
export type Dice = ReturnType<typeof dice>;
/** one of each way to begin a note, with a filter of its own, none, and the one there is */
export const INSTRUMENTS: TrkInstrument[] = (() => {
  const a = newInstrument('hard'), filter = { use: 'own' as const, mode: 1, resonance: 9, cutoff: { points: [{ t: 0, v: 0x300 }], loop: -1 } };
  return [a, { ...newInstrument('soft'), restart: 'soft', filter }, { ...newInstrument('legato'), restart: 'legato', filter: { ...a.filter, use: 'join' } }];
})();
/** a short sample, a long one and one that goes round */
export const SAMPLES: TrkSample[] = [[600, -1], [9000, -1], [500, 0]].map(([n, loop], i) => ({ name: `${i}`, pcm: new Int8Array(n), pcmRate: 8000, rate: 8000, from: 0, to: n, loop, gain: 100, dither: false }) as unknown as TrkSample);
export interface Kind { speeds?: boolean; ties?: boolean; dense?: number }
export function randomRows(d: Dice, n: number, { speeds, ties = true, dense = 0.35 }: Kind = {}): TrkRow[] {
  const cmds = [CMD.up, CMD.down, CMD.vibrato, CMD.ad, CMD.sr, CMD.wave, CMD.pulse, CMD.cutoff, CMD.filter, CMD.late, CMD.late, CMD.volume, CMD.cut, CMD.cut, ...(ties ? [CMD.glide, CMD.glide] : []), ...(speeds ? [CMD.speed] : [])];
  return Array.from({ length: n }, () => {
    const r: TrkRow = { note: 0, ins: 0, cmd: 0, arg: 0 };
    if (d.p(dense)) { r.note = 25 + d.n(36); r.ins = d.p(0.15) ? 0 : 1 + d.n(ties ? 3 : 2); } else if (d.p(0.15)) r.note = NOTE_OFF; else if (d.p(0.04)) r.ins = 1 + d.n(ties ? 3 : 2);
    if (d.p(0.35)) { r.cmd = d.of(cmds); r.arg = r.cmd === CMD.speed ? 3 + d.n(8) : r.cmd === CMD.volume ? d.n(16) : r.cmd === CMD.cut || r.cmd === CMD.late ? d.n(14) : r.cmd === CMD.glide ? d.of([0, 8, 32]) : d.n(256); }
    return tidyRow(r);
  });
}
export function randomSong(d: Dice, kind: Kind = {}): TrkSong {
  const lens = [1, 2, 3, 6, 8, 8, 12, 16, 16], patterns = Array.from({ length: 5 }, () => ({ name: '', rows: randomRows(d, d.of(lens), kind) }));
  const cell = () => (d.p(0.2) ? null : { pattern: d.n(5), transpose: d.p(0.3) ? d.of([-12, 5, 12]) : 0 });
  const scenes = Array.from({ length: 2 + d.n(3) }, (_, i) => ({ name: `${i}`, rows: d.of([1, 4, 8, 16, 16, 20, 24]), cells: [cell(), cell(), null, d.p(0.5) ? { pattern: d.n(5), transpose: 0 } : null] }));
  return { ...newSong(), instruments: INSTRUMENTS, samples: SAMPLES, patterns, scenes, loop: d.p(0.5) ? 0 : -1, speed: d.of([[6, 6], [6, 6], [4, 4], [3, 3], [8, 4]] as [number, number][]) };
}
