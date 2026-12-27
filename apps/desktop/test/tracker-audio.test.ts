/* SidTracker's sound output in the window (spec 10.10, lib/tracker-audio.ts), with an output and a worker of our own: what
 * is done while it is opened, a tune of the SID player's and a run of Mimir's C64 beside it, and a player that is gone. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newPattern, newSong, type TrkMoved, type TrkSong } from '@mimir/core';
import type { TrkNow, TrkWorkerIn, TrkWorkerOut } from '../src/workers/tracker.worker';

class Node_ { port = { postMessage: () => undefined, onmessage: null }; gain = { value: 0 }; fftSize = 0; connect(): void { /* */ } }
vi.stubGlobal('AudioWorkletNode', Node_);
vi.stubGlobal('AudioContext', class { state = 'running'; sampleRate = 48_000; destination = {}; audioWorklet = { addModule: async () => undefined }; createGain = () => new Node_(); createAnalyser = () => new Node_(); close = async () => undefined; resume = async () => undefined; });
let worker: Fake | null = null;
class Fake { sent: TrkWorkerIn[] = []; onmessage: (e: { data: TrkWorkerOut }) => void = () => undefined; onerror: (e: { message: string }) => void = () => undefined; constructor() { worker = this; } postMessage(m: TrkWorkerIn): void { this.sent.push(m); } terminate(): void { worker = null; } }
vi.stubGlobal('Worker', Fake);
const { trkDo, trkHooks, trkOther, trkSets, trkSong, trkTaking } = await import('../src/lib/tracker-audio');
const { sidOverRun } = await import('../src/lib/sid-player');

const said: string[] = [], places: number[] = [], moves: number[][] = [];
trkHooks({ opened: () => undefined, now: n => { places.push(n.scene); }, played: () => { said.push('played'); }, problem: t => { said.push(t); }, gone: () => { said.push('gone'); }, turned: m => { moves.push(m.map(x => x.pattern)); }, letGo: (kind, was) => { said.push(`${kind} ${was}`); } });
trkSets({ over: t => { said.push(`set of ${t.set.rows.length}`); }, full: () => undefined });
const song = (title: string): TrkSong => ({ ...newSong(), title }), did = () => worker!.sent.map(m => m.t);
const cell = { pattern: 0, transpose: 0 }, now = (p: Partial<TrkNow>) => worker!.onmessage({ data: { t: 'now', now: { mode: 'stop', playing: [], waiting: [], liveScene: -1, waitingScene: -1, taken: -1, levels: [], sample: -1, tried: 0, triedPlace: -1, ...p } as TrkNow } });
const settle = () => new Promise(r => setTimeout(r, 0));
beforeEach(() => { worker?.onerror({ message: '' }); said.length = places.length = moves.length = 0; });

describe('the output of SidTracker', () => {
  it('does what was asked while it was opened, but not to the song that was opened meanwhile', async () => {
    trkDo(song('a'), { t: 'play', scene: 0, row: 0, loop: false }); await settle(); expect(did()).toEqual(['open', 'play']);
    worker!.onerror({ message: '' });
    trkDo(song('a'), { t: 'play', scene: 0, row: 0, loop: false }); trkOther(song('b')); await settle(); expect(did()).toEqual(['open']);
    trkDo(song('b'), { t: 'live' }); expect(did()).toEqual(['open', 'song', 'live']);
  });
  it('silences a run of the C64 while something plays, not while a clock goes on with every clip stopped', async () => {
    trkDo(song('a'), { t: 'live' }); await settle();
    now({ mode: 'live', playing: [cell] }); expect(sidOverRun()).toBe('tracker'); now({ mode: 'live', playing: [null] }); expect(sidOverRun()).toBeNull();
    now({ mode: 'song' }); expect(sidOverRun()).toBe('tracker'); now({}); expect(sidOverRun()).toBeNull();
  });
  it('takes no place and no note of the song before once another is opened, until the player has it', async () => {
    trkDo(song('a'), { t: 'play', scene: 0, row: 0, loop: false }); await settle(); now({ mode: 'song', scene: 2 }); expect(places).toEqual([2]);
    trkOther(song('b')); now({ mode: 'song', scene: 2 }); worker!.onmessage({ data: { t: 'played', ch: 0, note: 1, ins: 1, place: { pattern: 0, row: 0 } } as TrkWorkerOut }); expect(places).toEqual([2]); expect(said).toEqual([]);
    worker!.onmessage({ data: { t: 'other' } }); now({ scene: 0 }); expect(places).toEqual([2, 0]);
  });
  it('has what was turned in the pattern it was turned in, whatever that is called when it is told', async () => {
    const pat = (n: string) => newPattern(16, n), of = (...patterns: ReturnType<typeof pat>[]): TrkSong => ({ ...newSong(), patterns, scenes: [{ name: '', rows: 16, cells: [{ pattern: patterns.length - 1, transpose: 0 }, null, null, null] }] });
    const [x, y, z] = ['x', 'y', 'z'].map(pat), turned = (pattern: number) => worker!.onmessage({ data: { t: 'turned', moves: [{ ch: 0, pattern, kind: 'bend', from: 0, to: 1, move: null, hold: 1 } satisfies TrkMoved] } });
    trkDo(of(x, y), { t: 'play', scene: 0, row: 0, loop: true }); await settle(); turned(1); expect(moves.splice(0)).toEqual([[1]]);
    // (twice other numbers, before the worker has come to the first of them)
    trkSong(of(z, x, y)); trkSong(of(z, y)); turned(1); expect(moves.splice(0)).toEqual([[1]]); turned(0); expect(moves).toEqual([]);
    worker!.onmessage({ data: { t: 'moved', set: false } }); turned(2); expect(moves.splice(0)).toEqual([[1]]); worker!.onmessage({ data: { t: 'moved', set: false } }); turned(1); expect(moves.splice(0)).toEqual([[1]]);
    // (that of a song that was closed is nobody's; that the hand is gone is so whatever song there is)
    trkOther(song('b')); turned(0); worker!.onmessage({ data: { t: 'letgo', kind: 'filter', was: '1 2 3 4' } }); expect(moves).toEqual([]); expect(said).toEqual(['filter 1 2 3 4']);
  });
  it('whose player is gone says so, plays nothing, and hands over the set as far as it had come', async () => {
    trkDo(song('a'), { t: 'take', on: true }); await settle(); now({ mode: 'song', taken: 1 }); expect(trkTaking()).toBe(true);
    worker!.onmessage({ data: { t: 'take', from: 0, rows: [[], []], hand: [], turned: [] } }); worker!.onerror({ message: 'oh' });
    expect(said).toEqual(['set of 2', 'gone', 'SidTracker\'s player stopped: oh']); expect(trkTaking()).toBe(false); expect(sidOverRun()).toBeNull();
    trkDo(song('a'), { t: 'live' }); await settle(); expect(did()).toEqual(['open', 'live']);
  });
});
