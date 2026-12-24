/* The sound output of Mimir's SID player and of SidTracker (workers/sid-out.worklet.js), run here with an output of our
 * own: mono and stereo blocks, how much is kept waiting, a new tune, and what a hush does. */
import { beforeAll, describe, expect, it } from 'vitest';

const RATE = 48000, QUANTUM = 128;
interface Out { port: { onmessage: (e: { data: unknown }) => void; postMessage: (m: unknown) => void }; process: (i: unknown[], o: Float32Array[][]) => boolean }
let Made: new () => Out;
const said: unknown[] = [];

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.sampleRate = RATE;
  g.AudioWorkletProcessor = class { port = { onmessage: () => undefined, postMessage: (m: unknown) => { said.push(m); } }; };
  g.registerProcessor = (name: string, c: new () => Out) => { expect(name).toBe('mimir-sid-out'); Made = c; };
  // @ts-expect-error (plain JavaScript, as the output loads it)
  await import('../src/workers/sid-out.worklet.js');
});

/** an output with its worker: what it asks for is kept in `asked`, answered by hand */
function output(channels: number) {
  const o = new Made(), asked: { need: number; gen: number }[] = [];
  const feed = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: { need: number; gen: number }) => { asked.push(m); } };
  const tell = (data: unknown) => o.port.onmessage({ data });
  tell({ feed });
  return {
    asked, tell, give: (d: object) => feed.onmessage!({ data: d }),
    read: () => { const out = Array.from({ length: channels }, () => new Float32Array(QUANTUM)); o.process([], [out]); return out; },
  };
}
const block = (n: number, v: number) => new Float32Array(n).fill(v);

describe('the SID players\' sound output', () => {
  it('asks for 0.09 s when nothing else is told, and for as much as it is told to keep', () => {
    const o = output(2);
    o.read();
    expect(o.asked).toEqual([]);
    o.tell({ gen: 1, paused: false });
    o.read();
    expect(o.asked).toEqual([{ need: 4320, gen: 1 }]);
    const t = output(2);
    t.tell({ gen: 1, paused: false, target: 0.04 });
    t.read();
    expect(t.asked).toEqual([{ need: 1920, gen: 1 }]);
    // (more from now on: the rest is asked for)
    t.tell({ target: 0.1 });
    t.read();
    expect(t.asked[1]).toEqual({ need: 4800 - 1920, gen: 1 });
  });

  it('does not run dry with the shortest wait there is, nor stay silent when told of a shorter one', () => {
    for (const target of [0.01, 0.001]) {
      const o = output(2);
      o.tell({ gen: 1, paused: false, target });
      o.read();
      said.length = 0;
      let silent = 0;
      // (the worker answers before the next 128 samples are due)
      for (let i = 0; i < 200; i++) {
        for (const a of o.asked.splice(0)) o.give({ gen: 1, asked: a.need, samples: block(a.need, 0.5) });
        if (o.read()[0][QUANTUM - 1] !== 0.5) silent++;
      }
      expect([silent, said]).toEqual([0, []]);
    }
  });

  it('plays a mono block on both sides,and a stereo one as it is, over the joins', () => {
    const o = output(2);
    o.tell({ gen: 3, paused: false });
    o.read();
    o.give({ gen: 3, asked: 4320, samples: block(2200, 0.25) });
    let [l, r] = o.read();
    expect([l[0], l[127], r[0], r[127]]).toEqual([0.25, 0.25, 0.25, 0.25]);
    o.give({ gen: 3, asked: 0, samples: block(500, 0.5), right: block(500, -0.5) });
    for (let i = 1; i < 17; i++) o.read();
    [l, r] = o.read();
    // (2200 = 17 * 128 + 24)
    expect([l[23], r[23], l[24], r[24], l[127], r[127]]).toEqual([0.25, 0.25, 0.5, -0.5, 0.5, -0.5]);
  });

  it('puts both sides in an output of one channel', () => {
    const o = output(1);
    o.tell({ gen: 1, paused: false });
    o.give({ gen: 1, asked: 0, samples: block(3000, 0.5), right: block(3000, 0.25) });
    expect(o.read()[0][5]).toBe(0.375);
  });

  it('cut off fades what waits within 5 ms and plays only what comes after, without saying that it ran dry', () => {
    const o = output(2);
    o.tell({ gen: 1, paused: false });
    o.give({ gen: 1, asked: 0, samples: block(100, 0.5) }); o.give({ gen: 1, asked: 0, samples: block(2200, 0.5), right: block(2200, -0.5) });
    expect(o.read()[0][0]).toBe(0.5);
    said.length = 0;
    o.give({ cut: true });
    const [l, r] = o.read();
    expect(l[0]).toBeCloseTo(0.5, 2); expect(r[0]).toBeCloseTo(-0.5, 2); expect(Math.max(...l.map((x, i) => Math.abs((l[i + 1] ?? x) - x)))).toBeLessThan(0.004);
    const rest = o.read()[0];
    expect(rest[111]).toBe(0); expect(rest[127]).toBe(0); expect(said).toEqual([]);
    o.give({ gen: 1, asked: 0, samples: block(2200, 0.25) }); expect(o.read()[0][0]).toBe(0.25);
    for (let i = 0; i < 18; i++) o.read(); expect(said).toEqual([{ dry: true }]);
    // (sound that comes before the fade is over goes on after it, and running dry later is said)
    o.give({ gen: 1, asked: 0, samples: block(3000, 0.25) }); o.read(); o.give({ cut: true }); o.give({ gen: 1, asked: 0, samples: block(2300, 0.5) }); said.length = 0;
    for (let i = 0; i < 12; i++) o.read(); expect(said).toEqual([]); for (let i = 0; i < 12; i++) o.read(); expect(said).toEqual([{ dry: true }]);
    // (nothing waits, or it is paused: there is nothing to fade)
    const p = output(2); p.tell({ gen: 1, paused: false }); p.give({ cut: true }); expect(p.read()[0][0]).toBe(0);
    p.give({ gen: 1, asked: 0, samples: block(2200, 0.5) }); p.tell({ paused: true }); p.give({ cut: true }); p.tell({ paused: false }); expect(p.read()[0][0]).toBe(0);
  });

  it('lets go of the tune before, is silent while paused and says when it runs dry', () => {
    const o = output(2);
    o.tell({ gen: 1, paused: false });
    o.give({ gen: 1, asked: 0, samples: block(2200, 0.5) });
    expect(o.read()[0][0]).toBe(0.5);
    o.tell({ paused: true });
    expect(o.read()[0][0]).toBe(0);
    o.tell({ gen: 2, paused: false });
    o.give({ gen: 1, asked: 0, samples: block(3000, 0.5) });
    expect(o.read()[0][0]).toBe(0);
    said.length = 0;
    o.give({ gen: 2, asked: 0, samples: block(2200, 0.75) });
    for (let i = 0; i < 18; i++) o.read();
    expect(said).toEqual([{ dry: true }]);
    expect(o.read()[1][0]).toBe(0);
  });
});
