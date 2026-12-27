/* SidTracker's worker (spec 10.10, workers/tracker.worker.ts), run here with a sound output of our own: the notes by hand
 * told with their rows, a set that is recorded handed over in parts, its rows and its sound, and an error in the player. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newSong, NOT_TURNED, NOTE_OFF, tidySong, TrkPlayer, trkPatch, type TrkSong } from '@mimir/core';
import type { TrkDo, TrkNow, TrkWorkerIn, TrkWorkerOut } from '../src/workers/tracker.worker';

const RATE = 48_000, FRAME = RATE / 50;
let said: TrkWorkerOut[] = [], answers: { gen: number; asked: number; samples: Float32Array }[] = [];
const self_ = { onmessage: null as ((e: { data: TrkWorkerIn }) => void) | null, postMessage: (m: TrkWorkerOut) => { said.push(m); } };
const feed = { onmessage: null as ((e: { data: { need: number; gen: number } }) => void) | null, postMessage: (m: typeof answers[number]) => { answers.push(m); } };
const tell = (d: TrkWorkerIn | TrkDo) => self_.onmessage!({ data: d });
/** so many of the C64's frames of sound, half a frame at a time */
const run = (frames: number) => { for (let i = 0; i < frames * 2; i++) feed.onmessage!({ data: { need: FRAME / 2, gen: 1 } }); };
/** (how it stands is told at once after something is done, else some sixty times a second) */
const now = (): TrkNow => { tell({ t: 'follow', on: false }); return (said.filter(m => m.t === 'now').pop() as { now: TrkNow }).now; };
const played = () => said.filter(m => m.t === 'played');
const takes = () => said.filter(m => m.t === 'take');
const song = (): TrkSong => tidySong({ ...newSong(), scenes: [{ name: 'a', rows: 64, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }] });

beforeAll(async () => { vi.stubGlobal('self', self_); await import('../src/workers/tracker.worker'); });
beforeEach(() => { tell({ t: 'open', song: song(), rate: RATE, feed: feed as unknown as MessagePort }); said = []; answers = []; });

describe('a note by hand', () => {
  it('that is short has its note off on the row after it, wherever in the row it is played', () => {
    for (let at = 0; at < 6; at++) {
      tell({ t: 'play', scene: 0, row: 0, loop: false }); run(20 + at); said = [];
      tell({ t: 'on', ch: 0, note: 49, ins: 1, write: true }); run(1); tell({ t: 'off', ch: 0, note: 49, write: true }); run(8);
      const [on, off, ...more] = played();
      expect(more).toEqual([]);
      expect(on.note).toBe(49); expect(off).toMatchObject({ ch: 0, note: NOTE_OFF, place: { pattern: 0, row: on.place.row + 1 } });
    }
  });
  it('that another follows at once has none', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: false }); run(20); said = [];
    tell({ t: 'on', ch: 0, note: 49, ins: 1, write: true }); tell({ t: 'off', ch: 0, note: 49, write: true }); tell({ t: 'on', ch: 0, note: 51, ins: 1, write: true }); run(12);
    expect(played().map(p => p.note)).toEqual([49, 51]);
  });
});

describe('a note by hand as a part of the scene goes round', () => {
  /** played till that row sounds, with so many frames of it left */
  const until = (row: number, left: number) => { for (let i = 0; i < 2000; i++) { const n = now(); if (n.sounds === row && n.count <= left) return; run(0.5); } throw new Error(`never at ${row}`); };
  const off = (row: number) => ({ ch: 0, note: NOTE_OFF, place: { pattern: 0, row } }), on = () => tell({ t: 'on', ch: 0, note: 49, ins: 1, write: true }), up = () => tell({ t: 'off', ch: 0, note: 49, write: true });
  const begin = (to: number, from = 8) => { tell({ t: 'play', scene: 0, row: from, loop: true, span: { from, to } }); };
  it('is over where the part ends, however long the key is held after that', () => {
    begin(16); until(14, 4); said = []; on(); until(10, 3); expect(now().levels[0]).toBeGreaterThan(0);
    expect(played()).toMatchObject([{ note: 49, place: { row: 14 } }, off(16)]);
    up(); until(13, 4); expect(played()).toHaveLength(2);
    // (and the next one is a note as any other)
    on(); until(14, 4); until(15, 4); up(); run(2); expect(played().slice(2).map(p => p.place.row)).toEqual([13, 15]);
  });
  it('let go in its last row it is over after that, whenever in the row that is', () => {
    for (let left = 5; left >= 0; left--) { begin(16); until(13, 4); said = []; on(); until(15, left); up(); until(9, 3); expect(played(), `${left}`).toMatchObject([{ note: 49, place: { row: 13 } }, off(left > 3 ? 15 : 16)]); }
  });
  it('as short as can be in its last row, too, and played just before the part begins it is where that begins', () => {
    begin(16); until(15, 4); said = []; on(); run(0.5); up(); until(9, 3); expect(played()).toMatchObject([{ note: 49, place: { row: 15 } }, off(16)]);
    begin(16); until(15, 2); said = []; on(); until(10, 4); up(); until(12, 3); expect(played()).toMatchObject([{ note: 49, place: { row: 8 } }, off(10)]);
  });
  it('that sounds to the scene\'s end has no end written', () => {
    begin(Infinity, 60); until(62, 4); said = []; on(); until(61, 3); up(); run(12); expect(played()).toMatchObject([{ note: 49, place: { row: 62 } }]);
  });
  it('has the rows of the part, and the part can be changed or taken away as it plays', () => {
    begin(12); const rows = new Set<number>(), look = (frames: number) => { rows.clear(); for (let i = 0; i < frames; i++) { run(1); rows.add(now().sounds); } return [...rows].filter(r => r >= 0).sort((a, b) => a - b); };
    expect(look(6 * 10)).toEqual([8, 9, 10, 11]); expect(now().span).toEqual({ from: 8, to: 12 });
    tell({ t: 'span', scene: 0, span: { from: 40, to: 42 } }); run(12); expect(look(6 * 6)).toEqual([40, 41]);
    tell({ t: 'span', scene: 1, span: { from: 2, to: 4 } }); expect(look(6 * 6)).toEqual([40, 41]);
    tell({ t: 'span', scene: 0, span: null }); run(6 * 4); expect(look(6 * 8).every(r => r > 41)).toBe(true); expect(now().span).toBeNull();
    tell({ t: 'loop', on: false }); tell({ t: 'span', scene: 0, span: null }); expect(now().loop).toBe(false);
  });
});

describe('stopped', () => {
  /** a song whose notes ring on for many seconds once they are let go, on every voice */
  const long = (): TrkSong => {
    const s = song(), p = s.patterns[0], c = { pattern: 0, transpose: 0 };
    return tidySong({ ...s, instruments: s.instruments.map(i => ({ ...i, ad: 0x00, sr: 0xfd })), patterns: [{ ...p, rows: p.rows.map((r, i) => (i ? r : { ...r, note: 49, ins: 1 })) }], scenes: [{ ...s.scenes[0], cells: [c, c, c, null] }] });
  };
  const peak = () => Math.max(0, ...answers.flatMap(a => [...a.samples]).map(Math.abs));
  const open = () => { tell({ t: 'open', song: long(), rate: RATE, feed: feed as unknown as MessagePort }); run(30); };
  it('it is silent at once, however long the notes ring, and says so to the output', () => {
    open(); tell({ t: 'play', scene: 0, row: 0, loop: false }); answers = []; run(20); expect(peak()).toBeGreaterThan(0.05);
    answers = []; tell({ t: 'stop' });
    expect(answers).toEqual([{ cut: true }]); expect(now().levels).toEqual([0, 0, 0]);
    answers = []; run(50); expect(peak()).toBeLessThan(0.002);
    // (still already: the output has nothing to let go of)
    answers = []; tell({ t: 'stop' }); expect(answers).toEqual([]);
    tell({ t: 'play', scene: 0, row: 0, loop: false }); run(20); expect(peak()).toBeGreaterThan(0.05);
  });
  it('with Stop all it is silent as the last clip stops, and a note held by hand goes on; one channel\'s stop lets its note ring', () => {
    open(); const cell = { pattern: 0, transpose: 0 };
    for (const ch of [0, 1]) tell({ t: 'launch', ch, cell }); run(30); expect(now().levels.slice(0, 2).every(l => l > 200)).toBe(true);
    tell({ t: 'launch', ch: 0, cell: null }); run(6 * 16 + 10); expect(now().playing[0]).toBeNull(); expect(now().levels[0]).toBeGreaterThan(100);
    tell({ t: 'on', ch: 2, note: 49, ins: 1, write: false });
    for (const ch of [0, 1, 2, 3]) tell({ t: 'launch', ch, cell: null }); tell({ t: 'ends' }); run(2); expect(now().levels[1]).toBeGreaterThan(100);
    run(6 * 16 + 2); expect(now().levels.slice(0, 2)).toEqual([0, 0]); expect(now().levels[2]).toBeGreaterThan(200);
  });
  it('a sample that plays with no voice is silent too, and so is what waits in the output of notes that are over', () => {
    const s = song(), p = s.patterns[0], rows = p.rows.map((r, i) => (i ? r : { ...r, note: 49, ins: 1 })), pcm = Int8Array.from({ length: 40_000 }, (_, i) => (i & 16 ? 100 : -100));
    tell({ t: 'open', song: tidySong({ ...s, patterns: [{ ...p, rows }], samples: [{ name: 's', pcm, pcmRate: 8000, rate: 8000, from: 0, to: pcm.length, loop: -1, gain: 100, dither: false }], scenes: [{ ...s.scenes[0], cells: [null, null, null, { pattern: 0, transpose: 0 }] }] }), rate: RATE, feed: feed as unknown as MessagePort });
    run(30); tell({ t: 'play', scene: 0, row: 0, loop: false }); answers = []; run(20); expect(now().sample).toBeGreaterThan(0); expect(now().levels).toEqual([0, 0, 0]);
    answers = []; tell({ t: 'stop' }); expect(answers).toEqual([{ cut: true }]); answers = []; run(20); expect(peak()).toBeLessThan(0.005);
    tell({ t: 'play', scene: 0, row: 40, loop: false }); run(4); answers = []; tell({ t: 'stop' }); expect(answers).toEqual([{ cut: true }]);
  });
  it('Stop all in the last bar of a scene that goes on by itself stops it, and a channel stopped as well changes nothing', () => {
    const s = long(); tell({ t: 'open', song: { ...s, scenes: [s.scenes[0], s.scenes[0]] }, rate: RATE, feed: feed as unknown as MessagePort }); run(30);
    tell({ t: 'follow', on: true }); tell({ t: 'quantize', rows: 16 }); tell({ t: 'scene', scene: 0 }); run(6 * 56);
    for (const ch of [0, 1, 2, 3]) tell({ t: 'launch', ch, cell: null }); tell({ t: 'ends' }); tell({ t: 'launch', ch: 0, cell: null });
    run(6 * 10); const n = now(); expect(n.playing).toEqual([null, null, null, null]); expect(n.levels).toEqual([0, 0, 0]);
  });
  it('and a clip started after Stop all is asked for plays on', () => {
    open(); const cell = { pattern: 0, transpose: 0 };
    tell({ t: 'launch', ch: 0, cell }); run(30); for (const ch of [0, 1, 2, 3]) tell({ t: 'launch', ch, cell: null }); tell({ t: 'ends' }); tell({ t: 'launch', ch: 1, cell });
    run(6 * 16 + 6); expect(now().levels[1]).toBeGreaterThan(100);
  });
});

describe('a set that is recorded', () => {
  const sound = () => said.filter(m => m.t === 'sound').map(m => (m as Extract<TrkWorkerOut, { t: 'sound' }>).block);
  const over = () => takes().find(t => t.over);
  /** to the row of the clock that is `at` in its bar */
  const toRow = (at: number) => { const n = now().clock; run(1); for (let i = 0; i < 400 && !(now().clock !== n && now().clock % 16 === at); i++) run(1); };
  it('is handed over some rows at a time, with the keys, and all of it is there; it ends at a bar', () => {
    tell({ t: 'take', on: true }); tell({ t: 'play', scene: 0, row: 0, loop: true }); run(6 * 300);
    expect(now().taken).toBeGreaterThan(290); expect(takes().length).toBe(2);
    toRow(9); tell({ t: 'on', ch: 0, note: 60, ins: 1, write: false }); const n = now().taken; tell({ t: 'take', on: false });
    // (over for the one who looks, but played to the end of the bar)
    expect(now().taken).toBe(-1); expect(over()).toBeUndefined();
    run(6 * 16);
    const all = takes(), rows = over()!.over!.rows;
    expect(all.map(t => t.from)).toEqual([0, 128, 256].slice(0, all.length)); expect(all.reduce((k, t) => k + t.rows.length, 0)).toBeGreaterThanOrEqual(rows);
    expect(rows % 16).toBe(0); expect(rows).toBeGreaterThan(n); expect(rows - n).toBeLessThan(16);
    expect(all[all.length - 1].hand[0]).toMatchObject({ ch: 0, note: 60 });
  });
  it('begun early in a bar it has all of that bar, late in it it begins with the next; hardly into a bar it ends before it', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(5);
    tell({ t: 'take', on: true }); run(6 * 16); toRow(3); tell({ t: 'take', on: false }); run(2);
    expect(takes().flatMap(t => t.rows)[0][0].at).toBe(0); expect(over()!.over!.rows % 16).toBe(0); expect(over()!.over!.rows).toBeGreaterThan(0);
    said = []; toRow(12); tell({ t: 'take', on: true }); expect(now().taken).toBe(0); toRow(14); toRow(12); tell({ t: 'take', on: false }); run(6 * 16);
    expect(takes().flatMap(t => t.rows)[0][0].at).toBe(0); expect(over()!.over!.rows % 16).toBe(0);
  });
  it('has the sound as it was made, of all the time from the first note to the end, and is not kept waiting by it', () => {
    tell({ t: 'take', on: true }); run(100); expect(sound()).toEqual([]);
    tell({ t: 'try', ch: 0, note: 49, ins: 1 } as never); tell({ t: 'play', scene: 0, row: 0, loop: true }); run(450); expect(sound().length).toBe(2);
    tell({ t: 'take', on: false });
    const n = sound().reduce((k, b) => k + b.n, 0); expect(Math.abs(n - 450 * FRAME)).toBeLessThan(FRAME * 2);
    // (one SID with no spread is one channel)
    expect(sound().every(b => b.data.length === b.n * (b.stereo ? 2 : 1))).toBe(true);
  });
  it('stopped it is handed over once, when the notes have died away', () => {
    tell({ t: 'take', on: true }); tell({ t: 'play', scene: 0, row: 0, loop: true }); run(30); tell({ t: 'on', ch: 0, note: 49, ins: 1, write: false }); run(30);
    tell({ t: 'stop' }); tell({ t: 'take', on: false }); run(600);
    expect(takes().filter(t => t.over).length).toBe(1);
  });
  it('says how long nothing had sounded when it was ended', () => {
    tell({ t: 'untry' }); run(200); said = [];
    tell({ t: 'take', on: true }); tell({ t: 'launch', ch: 0, cell: { pattern: 0, transpose: 0 } }); run(20); tell({ t: 'on', ch: 0, note: 49, ins: 1, write: false }); run(10); tell({ t: 'off', ch: 0, note: 49, write: false });
    run(400); tell({ t: 'take', on: false }); run(200);
    const { still } = over()!.over!, all = sound().reduce((n, b) => n + b.n, 0);
    expect(still).toBeGreaterThan(3 * RATE); expect(still).toBeLessThan(all - 8 * FRAME);
  });
  it('says what was moved by hand beside the notes', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(20);
    tell({ t: 'sweep', sweep: { cutoff: 100, resonance: 3, mode: 1, voices: 7 } }); tell({ t: 'sweep', sweep: null }); tell({ t: 'turn', turned: { ...NOT_TURNED, bend: 1 } }); tell({ t: 'turn', turned: NOT_TURNED }); run(200);
    tell({ t: 'take', on: false }); run(100);
    expect(over()!.over).toMatchObject({ filter: true, tempo: false, bend: true, vibrato: false, pulse: false });
  });
  const ats = () => takes().flatMap(t => t.rows).map(r => r[0].at);
  const renumber = () => { const was = song(); tell({ t: 'song', patch: trkPatch(was, { ...was, instruments: [...was.instruments] }), moved: true }); };
  it('begins and ends at a bar also when the rows before have just been handed over', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(5); renumber(); tell({ t: 'take', on: true }); run(6 * 32);
    toRow(9); renumber(); tell({ t: 'take', on: false }); run(6 * 16);
    expect(ats()[0]).toBe(0); expect(over()!.over!.rows % 16).toBe(0); expect(over()!.over!.rows).toBeGreaterThan(16);
  });
  it('has nothing of what was played before a stop', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(10); tell({ t: 'stop' }); run(5);
    tell({ t: 'play', scene: 0, row: 4, loop: true }); run(8); tell({ t: 'take', on: true }); toRow(9); tell({ t: 'take', on: false }); run(6 * 16);
    expect(ats().slice(0, 3)).toEqual([4, 5, 6]);
    said = []; tell({ t: 'stop' }); run(5); tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); toRow(9); tell({ t: 'take', on: false }); run(6 * 16);
    expect(ats().slice(0, 3)).toEqual([0, 1, 2]);
  });
  it('begins at once when the music is stopped and started again before the bar it waited for', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(10); tell({ t: 'take', on: true }); run(2); tell({ t: 'stop' }); run(5);
    tell({ t: 'play', scene: 0, row: 0, loop: true }); run(6 * 16 + 6 * 9); tell({ t: 'take', on: false }); run(6 * 16);
    expect(ats().slice(0, 3)).toEqual([0, 1, 2]); expect(over()!.over!.rows % 16).toBe(0);
  });
  it('has the notes played by hand in its last row', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(6 * 16); toRow(12); tell({ t: 'take', on: false });
    toRow(0); run(2); expect(over()).toBeUndefined(); tell({ t: 'on', ch: 0, note: 60, ins: 1, write: false }); run(12);
    const last = over()!; expect(last.hand[0]).toMatchObject({ row: last.over!.rows - 1, note: 60 });
  });
  it('says that the notes were bent when the wheel was turned already as it began', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'turn', turned: { ...NOT_TURNED, bend: 2 } }); tell({ t: 'take', on: true }); run(200); tell({ t: 'take', on: false }); run(100);
    expect(over()!.over).toMatchObject({ bend: true, filter: false });
  });
  it('says of the vibrato, the pulse width and a filter that is moved from where the song has it, too', () => {
    const by = (turned: object) => { said = []; tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(20); tell({ t: 'turn', turned: { ...NOT_TURNED, ...turned } }); run(5); tell({ t: 'turn', turned: NOT_TURNED }); run(100); tell({ t: 'take', on: false }); run(100); return over()!.over; };
    expect(by({ vibrato: 0.5 })).toMatchObject({ vibrato: true, bend: false, pulse: false, filter: false });
    expect(by({ pulse: -100 })).toMatchObject({ vibrato: false, bend: false, pulse: true, filter: false });
    expect(by({ cutoff: -100 })).toMatchObject({ filter: true, bend: false }); expect(by({ resonance: 3 })).toMatchObject({ filter: true, pulse: false });
  });
  it('has the rows before a change of the song\'s numbers told before it', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(60);
    const was = song(); tell({ t: 'song', patch: trkPatch(was, { ...was, instruments: [...was.instruments] }), moved: true });
    expect(said.filter(m => m.t === 'take' || m.t === 'moved').map(m => m.t)).toEqual(['take', 'moved']);
  });
});

describe('an error in the player', () => {
  it('is told, the sound output is answered all the same, and the song can be played again', () => {
    tell({ t: 'mute', mask: 2 }); tell({ t: 'play', scene: 0, row: 0, loop: false }); run(5); answers = [];
    const broken = vi.spyOn(TrkPlayer.prototype, 'run').mockImplementationOnce(() => { throw new Error('oh'); });
    run(1); broken.mockRestore();
    expect(answers.map(a => a.asked)).toEqual([480, 480]); expect(answers[0].samples.length).toBe(480);
    expect(said.filter(m => m.t === 'problem')).toEqual([{ t: 'problem', text: 'oh' }]); expect(now().mode).toBe('stop');
    tell({ t: 'play', scene: 0, row: 0, loop: false }); run(20); expect(now()).toMatchObject({ mode: 'song' }); expect(now().clock).toBeGreaterThan(1);
  });
});
