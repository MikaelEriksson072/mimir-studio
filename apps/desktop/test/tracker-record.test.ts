/* The sound of a set (spec 10.10, lib/tracker-record.ts): kept as 16 bits in blocks, and written as a WAV in parts. */
import { describe, expect, it } from 'vitest';
import { newSound, soundCut, soundFile, soundPut, SoundRecorder, soundSeconds, soundSize, type SoundBlock } from '../src/lib/tracker-record';

const RATE = 1000, tone = (n: number, v = 0.5) => new Float32Array(n).fill(v);
const file = async (blocks: SoundBlock[], part?: number) => { const s = newSound(RATE); for (const b of blocks) soundPut(s, b); const parts: Uint8Array[] = []; for await (const p of soundFile(s, part)) parts.push(p); return { s, parts, all: Buffer.concat(parts) }; };

describe('the sound of a set', () => {
  it('is kept in blocks of four seconds with nothing missing between them, and faded in and out', async () => {
    const got: SoundBlock[] = [], r = new SoundRecorder(RATE, b => got.push(b));
    for (let i = 0; i < 100; i++) { const x = tone(97); r.add(x, x); }
    r.end();
    expect(got.map(b => b.n)).toEqual([4000, 4000, 1700]); expect(r.samples).toBe(9700);
    const { s, all } = await file(got); expect(soundSeconds(s)).toBe(9.7); expect(all.length).toBe(soundSize(s)); expect(all.length).toBe(44 + 9700 * 2);
    const v = Array.from({ length: 9700 }, (_, i) => all.readInt16LE(44 + i * 2));
    expect(v[0]).toBeLessThan(5000); expect(v[9699]).toBe(0); expect(new Set(v.slice(10, 9690))).toEqual(new Set([16384]));
  });
  it('is in stereo from the first sample when its sides ever were not the same', async () => {
    const got: SoundBlock[] = [], r = new SoundRecorder(RATE, b => got.push(b));
    const x = tone(4000); r.add(x, x); r.add(tone(1000, 0.25), tone(1000, -0.25)); r.end();
    expect(got.map(b => b.stereo)).toEqual([false, true]);
    const { all, parts } = await file(got, 5000);
    expect(parts.length).toBe(2); expect(all.readUInt16LE(22)).toBe(2); expect(all.readUInt32LE(40)).toBe(5000 * 4); expect(all.length).toBe(44 + 5000 * 4);
    expect([all.readInt16LE(44 + 2000 * 4), all.readInt16LE(46 + 2000 * 4)]).toEqual([16384, 16384]);
    expect([all.readInt16LE(44 + 4500 * 4), all.readInt16LE(46 + 4500 * 4)].map(Math.sign)).toEqual([1, -1]);
  });
  it('is cut at its end, by a part of a block or by whole ones', async () => {
    const { s } = await file([{ data: new Int16Array(8000).fill(7), n: 4000, stereo: true }, { data: new Int16Array(4000), n: 4000, stereo: false }, { data: new Int16Array(500), n: 500, stereo: false }]);
    soundCut(s, -20); expect(s.samples).toBe(8500);
    soundCut(s, 5500); expect(s.samples).toBe(3000); expect(s.blocks.map(b => [b.n, b.blob.size])).toEqual([[3000, 12_000]]);
    let bytes = 0; for await (const p of soundFile(s)) bytes += p.length;
    expect(bytes).toBe(soundSize(s));
    soundCut(s, 9999); expect([s.samples, s.blocks.length]).toEqual([0, 0]);
  });
  it('has a limit, and is the first part of the set then', () => {
    let n = 0; const r = new SoundRecorder(RATE, b => { n += b.n; }, 20_000);
    for (let i = 0; i < 40; i++) { const x = tone(1000); r.add(x, x); }
    expect(r.full).toBe(true); expect(n * 2).toBeLessThanOrEqual(20_000); expect(n).toBe(8000);
  });
});
