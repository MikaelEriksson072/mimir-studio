/* SidTracker's worker (spec 10.10, workers/tracker.worker.ts), run here with a sound output of our own: the notes by hand
 * told with their rows, what is turned made into movements, a set that is recorded handed over in parts, its rows and its
 * sound, and an error in the player. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newPattern, newSong, NOT_TURNED, NOTE_OFF, ROW_PARTS, tidySong, trkMoveAt, trkMoveValue, TrkPlayer, trkPatch, trkWriteMove, type TrkMoved, type TrkMoveKind, type TrkSong, type TrkSweep, type TrkTurned } from '@mimir/core';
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
  /** what was turned in all of it, at the set's own rows */
  const turnedIn = (kind: TrkMoveKind) => takes().flatMap(t => t.turned).filter(m => m.kind === kind);
  it('has what was turned in it, where that was: the pitch of a voice, and the filter of the SID', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); toRow(8); const at = now().taken;
    tell({ t: 'turn', turned: { ...NOT_TURNED, bend: 1, who: 7 } }); run(12); tell({ t: 'turn', turned: { ...NOT_TURNED, who: 7 } }); run(12); tell({ t: 'sweep', sweep: { cutoff: 100, resonance: 3, mode: 1, voices: 7 } }); run(12); tell({ t: 'sweep', sweep: null }); run(200);
    tell({ t: 'take', on: false }); run(100);
    expect(over()!.over).toMatchObject({ tempo: false });
    const [bend, ...no] = turnedIn('bend'), [filter] = turnedIn('filter'); expect(no).toEqual([]); expect(bend).toMatchObject({ ch: 0, pattern: 0 });
    // (the row that is told of is the one read last: what sounds then is the row before it)
    expect(Math.abs(bend.from / ROW_PARTS - at)).toBeLessThan(1.2); expect(bend.move!.points[0].v).toBe(32);
    // (the wheel is back after two rows; what was there before is taken away for the few frames more that the hand is thought to have it)
    const end = bend.move!.points[bend.move!.points.length - 1]; expect((end.t - bend.from) / ROW_PARTS).toBeCloseTo(2, 1); expect(end.v).toBe(0); expect(bend.to - end.t).toBeLessThan(ROW_PARTS);
    expect(filter.move).toMatchObject({ mode: 1, voices: 7 }); expect(filter.move!.points[0]).toMatchObject({ v: 100, r: 3 }); expect((filter.from - bend.from) / ROW_PARTS).toBeCloseTo(4, 1);
  });
  it('says that the tempo was changed: the scenes have the song\'s', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(100); tell({ t: 'speed', even: 5, odd: 5 }); run(100); tell({ t: 'take', on: false }); run(100); expect(over()!.over).toMatchObject({ tempo: true });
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
  it('has a wheel that was turned already as it began so from its first row, up to its last (and in those that are not in it after all)', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(4); tell({ t: 'turn', turned: { ...NOT_TURNED, bend: 2, who: 1 } }); run(3); tell({ t: 'take', on: true }); run(200); tell({ t: 'take', on: false }); run(100);
    const all = turnedIn('bend'), rows = over()!.over!.rows; expect(all[0].from).toBe(0); expect(all[all.length - 1].to / ROW_PARTS).toBeGreaterThanOrEqual(rows); expect(all.every((m, i) => !i || m.from <= all[i - 1].to)).toBe(true);
  });
  it('has the vibrato, the pulse width and a filter that is moved from where the song has it, too, and what the hand turned under its own notes', () => {
    const by = (turned: object, note = false) => { said = []; tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(20); if (note) tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); run(4); tell({ t: 'turn', turned: { ...NOT_TURNED, ...turned } }); run(5); tell({ t: 'turn', turned: NOT_TURNED }); run(100); tell({ t: 'take', on: false }); run(100); return takes().flatMap(t => t.turned).map(m => `${m.kind} ${m.ch}`); };
    expect(by({ vibrato: 0.5, who: 1 })).toEqual(['vibrato 0']); expect(by({ pulse: -100, who: 1 })).toEqual(['pulse 0']); expect(by({ cutoff: -100 })).toEqual(['cutoff 0']); expect(by({ resonance: 3 })).toEqual(['resonance 0']);
    // (a voice with no pattern: its note is one of the set's, and so is what bends it; and nothing is for a voice that nobody plays)
    expect(by({ bend: 1 }, true)).toEqual(['bend 2']); expect(by({ bend: 1 })).toEqual([]); expect(by({ bend: 1, who: 4 })).toEqual([]);
  });
  it('has a note that is played with the wheel held already at its pitch from its first frame, and nothing of one that is not in it', () => {
    /** the wheel is up, a key is pressed: what bends the note begins with the row that the set has it on */
    const played = (more: object = {}) => { const h = takes().flatMap(t => t.hand).filter(k => k.note < 97); return { rows: h.map(k => k.row), bends: turnedIn('bend').filter(m => m.move).map(m => [m.ch, m.from / ROW_PARTS, m.move!.points[0].v]), ...more }; };
    for (const [frames, late] of [6, 14].flatMap(n => Array.from({ length: n }, (_, k) => [n, k]))) {
      said = []; tell({ t: 'turn', turned: { ...NOT_TURNED, bend: 1 } }); tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'speed', even: frames, odd: frames }); tell({ t: 'take', on: true }); toRow(4); run(late); tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); run(30); tell({ t: 'off', ch: 2, note: 50, write: false }); run(200); tell({ t: 'take', on: false }); run(100);
      const { rows: [row], bends } = played(); expect(bends, `${frames} ${late}`).toEqual([[2, row, 32]]);
    }
    tell({ t: 'speed', even: 6, odd: 6 });
    // (the key was down as the set began: from the row that it was pressed on, when that is in the set)
    said = []; tell({ t: 'play', scene: 0, row: 0, loop: true }); toRow(3); tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); run(8); tell({ t: 'take', on: true }); run(200); tell({ t: 'off', ch: 2, note: 50, write: false }); tell({ t: 'take', on: false }); run(200); { const { rows, bends } = played(); expect(bends[0]).toEqual([2, rows[0], 32]); }
    // (a voice that is not heard has no notes in it, and one that was played with the song stopped is not there)
    said = []; tell({ t: 'mute', mask: 4 }); tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); toRow(4); tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); run(100); tell({ t: 'off', ch: 2, note: 50, write: false }); tell({ t: 'take', on: false }); run(200); expect(played()).toEqual({ rows: [], bends: [] }); tell({ t: 'mute', mask: 0 });
    said = []; tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); toRow(4); tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); run(12); tell({ t: 'mute', mask: 4 }); tell({ t: 'on', ch: 2, note: 52, ins: 1, write: false }); run(100); tell({ t: 'off', ch: 2, note: 52, write: false }); tell({ t: 'take', on: false }); run(200); { const { rows: [row, ...more], bends } = played(); expect(more).toEqual([]); expect(bends).toEqual([[2, row, 32]]); } tell({ t: 'mute', mask: 0 });
    said = []; tell({ t: 'stop' }); run(5); tell({ t: 'on', ch: 2, note: 50, ins: 1, write: false }); tell({ t: 'take', on: true }); tell({ t: 'play', scene: 0, row: 0, loop: true }); run(100); tell({ t: 'off', ch: 2, note: 50, write: false }); tell({ t: 'take', on: false }); run(200); expect(played()).toEqual({ rows: [], bends: [] });
  });
  it('has the rows before a change of the song\'s numbers told before it', () => {
    tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'take', on: true }); run(60);
    const was = song(); tell({ t: 'song', patch: trkPatch(was, { ...was, instruments: [...was.instruments] }), moved: true });
    expect(said.filter(m => m.t === 'take' || m.t === 'moved').map(m => m.t)).toEqual(['take', 'moved']); expect(said.find(m => m.t === 'moved')).toEqual({ t: 'moved', set: true });
  });
});

describe('what is turned while it is written', () => {
  const SWEEP: TrkSweep = { cutoff: 800, resonance: 5, mode: 1, voices: 7 };
  /** the window: it has the song, writes in it what it is told and tells of that, and says what is turned */
  let has: TrkSong, hand: TrkTurned, sweep: TrkSweep | null, read = 0;
  const gone: string[] = [], steps: number[][] = [];
  const turn = (t: Partial<TrkTurned>) => { hand = { ...hand, ...t }; tell({ t: 'turn', turned: hand }); }, filter = (x: TrkSweep | null) => { sweep = x; tell({ t: 'sweep', sweep }); };
  const writes = (stays: TrkMoveKind[] = [], on = true, ch = 0) => tell({ t: 'writes', on, ch, stays });
  const listen = () => { for (const m of said.slice(read)) { read++; if (m.t === 'turned') { steps.push(m.moves.map(x => x.hold)); const was = has; has = m.moves.reduce((x: TrkSong, p: TrkMoved) => trkWriteMove(x, p.pattern, p.kind, p.from, p.to, p.move), has); if (has !== was) tell({ t: 'song', patch: trkPatch(was, has) }); } if (m.t === 'letgo') { gone.push(m.kind); if (m.kind === 'filter') filter(null); else turn({ [m.kind]: 0 }); } } };
  const go = (frames: number) => { for (let i = 0; i < frames; i++) { run(1); listen(); } };
  const begin = (make: (s: TrkSong) => TrkSong = x => x) => { has = make(song()); hand = { ...NOT_TURNED, who: 63 }; sweep = null; gone.length = steps.length = 0; tell({ t: 'open', song: has, rate: RATE, feed: feed as unknown as MessagePort }); said = []; read = 0; tell({ t: 'turn', turned: hand }); };
  const at = (kind: TrkMoveKind, row: number, pattern = 0) => { const m = trkMoveAt(has.patterns[pattern].moves?.[kind], row * ROW_PARTS); return m && trkMoveValue(m, row * ROW_PARTS); };
  /** to the first frame of that row */
  const to = (row: number) => { for (let i = 0; i < 2000; i++) { const n = now(); if (n.sounds === row && n.count >= n.rowFrames - 1) return; go(1); } throw new Error(`never at ${row}`); };

  it('is told some ten times a second, and is in the song where it was heard; nothing when it is not to be', () => {
    begin(); writes(); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(4);
    for (let i = 1; i <= 24; i++) { turn({ bend: i / 24 }); go(1); } expect(steps.length).toBeGreaterThan(3); expect(steps.length).toBeLessThan(7); expect(new Set(steps.flat()).size).toBe(1);
    turn({ bend: 0 }); go(12); expect(at('bend', 4.3)).toBeLessThan(6); expect(at('bend', 3.9)).toBeNull(); expect(at('bend', 6)).toBeGreaterThan(13); expect(at('bend', 6)).toBeLessThan(20); expect(at('bend', 7.7)).toBeGreaterThan(27); expect(at('bend', 8.3)).toBeNull();
    begin(); writes([], false); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(4); turn({ bend: 1 }); go(30); tell({ t: 'stop' }); listen(); expect(has.patterns[0].moves).toBeUndefined(); expect(said.some(m => m.t === 'turned')).toBe(false);
  });
  it('stopped, what is left of it is told, and the filter that stays where it is put is let go of', () => {
    begin(); writes(['filter']); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); filter(SWEEP); go(20); tell({ t: 'stop' }); listen();
    expect(at('filter', 2.5)).toBe(800); expect(at('filter', 5)).toBe(800); expect(at('filter', 6)).toBeNull(); expect(gone).toEqual(['filter']); expect(sweep).toBeNull();
  });
  it('a pad that is let go of says so itself, and so does a wheel that goes back: none is let go of for them', () => {
    begin(); writes([]); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); filter(SWEEP); turn({ bend: 1 }); go(20); tell({ t: 'stop' }); listen(); expect(gone).toEqual([]); expect(at('filter', 4)).toBe(800); expect(at('bend', 4)).toBe(32);
  });
  it('what is turned for the notes that are played alone is left as it is', () => {
    begin(); turn({ who: 0 }); writes(['bend']); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); turn({ bend: 1 }); go(6); expect(has.patterns[0].moves).toBeUndefined();
    tell({ t: 'on', ch: 0, note: 40, ins: 1, write: true }); go(12); tell({ t: 'off', ch: 0, note: 40, write: true }); go(6); tell({ t: 'stop' }); listen(); expect(gone).toEqual([]);
    // (with the row the note is written on, however late in it that was)
    const row = (said.find(m => m.t === 'played') as Extract<TrkWorkerOut, { t: 'played' }>).place.row; expect(at('bend', row)).toBe(32); expect(at('bend', row - 0.1)).toBeNull();
  });
  it('a knob that is left where it is lets the song have it in the next round: that is what was done in this one', () => {
    begin(s => ({ ...s, patterns: [newPattern(16)], scenes: [{ ...s.scenes[0], rows: 16 }] })); writes(['cutoff']); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(4);
    for (let i = 1; i <= 12; i++) { turn({ cutoff: -50 * i }); go(2); } expect(gone).toEqual([]); go(6 * 9); expect(gone).toEqual(['cutoff']);
    const line = JSON.stringify(has.patterns[0].moves); go(6 * 32); expect(JSON.stringify(has.patterns[0].moves)).toBe(line); expect(at('cutoff', 14)).toBe(-600); expect(at('cutoff', 1)).toBeNull();
    // (turned again it is written again)
    turn({ cutoff: 200 }); go(3); turn({ cutoff: 300 }); go(8); tell({ t: 'stop' }); listen(); expect(JSON.stringify(has.patterns[0].moves)).not.toBe(line);
  });
  it('that the window says is as it was, when it was let go of, stays let go of; anything else is turned anew', () => {
    begin(); writes(['pulse']); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); turn({ pulse: 500 }); run(12); tell({ t: 'stop' }); expect(said.filter(m => m.t === 'letgo')).toHaveLength(1);
    // (it has not heard of it yet, and turns the pitch)
    turn({ bend: 1 }); said = []; writes(['pulse'], false); tell({ t: 'play', scene: 0, row: 0, loop: true }); tell({ t: 'on', ch: 0, note: 50, ins: 1, write: false }); run(4); const width = () => now().regs[0][2] | (now().regs[0][3] << 8), plain = width();
    turn({ pulse: 501 }); run(1); expect(width()).not.toBe(plain);
  });
  it('is over with the song that is closed, and one that plays to its end', () => {
    begin(); writes(['filter']); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); filter(SWEEP); go(3); said = []; read = 0; tell({ t: 'whole', song: song() }); expect(said.some(m => m.t === 'turned')).toBe(false);
    begin(s => ({ ...s, loop: -1, scenes: [{ ...s.scenes[0], rows: 8 }] })); writes(['filter']); tell({ t: 'ends' }); tell({ t: 'play', scene: 0, row: 0, loop: false }); to(2); filter(SWEEP); go(6 * 10); tell({ t: 'stop' }); listen(); expect(at('filter', 7.9)).toBe(800); expect(at('filter', 8.1)).toBeNull(); expect(gone).toEqual(['filter']);
  });
  it('goes on in the patterns\' new numbers, in what is told after they were changed', () => {
    begin(); writes(); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); turn({ bend: 1 }); go(4);
    const was = has; has = { ...has, patterns: [newPattern(8), ...has.patterns], scenes: has.scenes.map(x => ({ ...x, cells: x.cells.map(c => c && { ...c, pattern: c.pattern + 1 }) })) }; tell({ t: 'song', patch: trkPatch(was, has), moved: true }); go(20); turn({ bend: 0 }); go(10);
    expect(has.patterns[0].moves).toBeUndefined(); expect(at('bend', 2.5, 1)).toBe(32); expect(at('bend', 5, 1)).toBe(32); expect(at('bend', 7, 1)).toBeNull();
  });
  it('is written in the set, too, and in the song beside it', () => {
    begin(); writes(['cutoff']); tell({ t: 'take', on: true }); tell({ t: 'play', scene: 0, row: 0, loop: true }); to(2); for (let i = 1; i < 20; i++) { turn({ cutoff: -i * 9 }); go(1); } tell({ t: 'stop' }); listen(); tell({ t: 'take', on: false }); run(100);
    expect(at('cutoff', 4)).toBeLessThan(-80); const all = said.filter(m => m.t === 'take').flatMap(m => (m as Extract<TrkWorkerOut, { t: 'take' }>).turned); expect(all.map(m => [m.kind, m.ch, m.pattern])).toEqual([['cutoff', 0, 0]]);
  });
});

describe('what is turned, undone while it is written', () => {
  const SWEEP: TrkSweep = { cutoff: 800, resonance: 5, mode: 1, voices: 7 };
  /** the window, as above, that can undo what it wrote and tells of it */
  let has: TrkSong, hand: TrkTurned, sweep: TrkSweep | null, read = 0, holds = new Set<number>(), dropped = new Set<number>();
  const gone: string[] = [];
  const turn = (t: Partial<TrkTurned>) => { hand = { ...hand, ...t }; tell({ t: 'turn', turned: hand }); }, filter = (x: TrkSweep | null) => { sweep = x; tell({ t: 'sweep', sweep }); };
  const put = (s: TrkSong) => { const was = has; has = s; if (has !== was) tell({ t: 'song', patch: trkPatch(was, has) }); };
  const listen = () => { for (const m of said.slice(read)) { read++; if (m.t === 'turned') { const all = m.moves.filter(x => !dropped.has(x.hold)); for (const x of all) holds.add(x.hold); put(all.reduce((x: TrkSong, p: TrkMoved) => trkWriteMove(x, p.pattern, p.kind, p.from, p.to, p.move), has)); } if (m.t === 'letgo') { gone.push(m.kind); if (m.kind === 'filter') filter(null); else turn({ [m.kind]: 0 }); } } };
  const go = (frames: number) => { for (let i = 0; i < frames; i++) { run(1); listen(); } };
  /** Undo: the song as it was, and the holds that were in it are dropped */
  const back = (s: TrkSong) => { put(s); dropped = new Set([...dropped, ...holds]); tell({ t: 'drop', holds: [...holds] }); holds = new Set(); };
  const to = (row: number) => { for (let i = 0; i < 2000; i++) { const n = now(); if (n.sounds === row && n.count >= n.rowFrames - 1) return; go(1); } throw new Error(`never at ${row}`); };
  const begin = (stays: TrkMoveKind[], who = 63) => { has = song(); hand = { ...NOT_TURNED, who }; sweep = null; gone.length = 0; holds = new Set(); dropped = new Set(); tell({ t: 'open', song: has, rate: RATE, feed: feed as unknown as MessagePort }); said = []; read = 0; tell({ t: 'turn', turned: hand }); tell({ t: 'writes', on: true, ch: 0, stays }); tell({ t: 'play', scene: 0, row: 0, loop: true }); };
  const moves = () => has.patterns[0].moves;

  it('does not come back, and a control that stays where it is left is let go of: the song is heard as it was', () => {
    begin(['filter']); to(4); const before = has; filter(SWEEP); go(20); expect(moves()?.filter).toHaveLength(1);
    back(before); expect(moves()).toBeUndefined(); listen(); expect(gone).toEqual(['filter']); expect(sweep).toBeNull(); go(400); tell({ t: 'stop' }); listen(); expect(moves()).toBeUndefined();
    // (taken again it is written again)
    begin(['cutoff']); to(4); const was = has; turn({ cutoff: 200 }); go(20); back(was); listen(); expect(gone).toEqual(['cutoff']); go(20); expect(moves()).toBeUndefined(); turn({ cutoff: 300 }); go(20); expect(moves()?.cutoff).toHaveLength(1);
  });
  it('is what the hand has still, where that is on it, and nothing more is written until it has let go', () => {
    begin([]); to(4); const before = has; turn({ bend: 1 }); go(20); expect(moves()?.bend).toHaveLength(1); back(before); listen(); expect(gone).toEqual([]);
    for (let i = 0; i < 30; i++) { turn({ bend: 1 + i / 30 }); go(1); } expect(moves()).toBeUndefined(); turn({ bend: 0 }); go(10); expect(moves()).toBeUndefined(); turn({ bend: -1 }); go(10); expect(moves()?.bend).toHaveLength(1); tell({ t: 'stop' }); listen(); expect(moves()?.bend).toHaveLength(1);
  });
  it('that nobody says is held any more after it was undone is let go of then', () => {
    // (the mouse on a wheel that stays where it is put: let go of after Undo)
    begin([]); to(4); const before = has; filter(SWEEP); go(20); back(before); listen(); expect(gone).toEqual([]); go(10); expect(moves()).toBeUndefined(); tell({ t: 'writes', on: true, ch: 0, stays: ['filter'] }); listen(); expect(gone).toEqual(['filter']); expect(sweep).toBeNull();
  });
  it('for the notes that are played alone is left as it is turned: the next note has it', () => {
    begin(['bend'], 0); turn({ bend: 1 }); to(3); const before = has; tell({ t: 'on', ch: 0, note: 40, ins: 1, write: true }); go(20); expect(moves()?.bend).toHaveLength(1);
    back(before); go(20); expect(moves()).toBeUndefined(); expect(gone).toEqual([]); tell({ t: 'off', ch: 0, note: 40, write: true }); go(6); tell({ t: 'on', ch: 0, note: 45, ins: 1, write: true }); go(20); expect(moves()?.bend).toHaveLength(1); expect(hand.bend).toBe(1);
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
