import { describe, expect, it } from 'vitest';
import { newSong, TrkEngine, trkDemoSong, trkSongFromTake, type TrkCell, type TrkHand, type TrkSong } from '@mimir/core';
import { atWork, beatsToStart, channelSounds, clockAt, noPads, padsNow, padState, patternSounds, rowsToStart, sceneBegan, somePlays, songNotes, soundingRow, soundsMoved, speedFor, speedStep, tapped, type ClipsNow } from '../src/lib/tracker-clips';
import { bits, HandVoices, isBlack, keyNote, midiNote, pianoKeyAt } from '../src/lib/tracker-notes';
import { takeRow, withHand } from '../src/lib/tracker-take';

describe('the note keys', () => {
  it('are two rows of a piano, by the place of the key', () => {
    expect(keyNote('KeyZ', 4)).toBe(49); // C-4
    expect(keyNote('KeyM', 4)).toBe(60);
    expect(keyNote('KeyQ', 4)).toBe(61);
    expect(keyNote('Digit2', 4)).toBe(62);
    expect(keyNote('KeyP', 4)).toBe(77);
    expect(keyNote('KeyA', 4)).toBe(0);
    expect(keyNote('KeyP', 7)).toBe(0); // over B-7
    for (let s = 0; s < 29; s++) expect(keyNote(pianoKeyAt(s)!, 2)).toBe(25 + s);
    expect(pianoKeyAt(-1)).toBeNull();
    expect(pianoKeyAt(29)).toBeNull();
  });
  it('and MIDI: 60 is C-4, 69 the A of 440 Hz', () => {
    expect(midiNote(60)).toBe(49);
    expect(midiNote(69)).toBe(58);
    expect(midiNote(11)).toBe(0);
    expect(midiNote(12)).toBe(1);
    expect(midiNote(108)).toBe(0);
    expect(isBlack(50)).toBe(true);
    expect(isBlack(49)).toBe(false);
  });
});

describe('the voices shared out', () => {
  it('gives each note a voice of its own, the one free the longest first', () => {
    const v = new HandVoices(), on = [0, 1, 2];
    expect(v.on('a', 49, on)).toEqual([{ on: true, ch: 0, note: 49 }]);
    expect(v.on('b', 53, on)).toEqual([{ on: true, ch: 1, note: 53 }]);
    expect(v.off('a')).toEqual([{ on: false, ch: 0, note: 49 }]);
    expect(v.on('c', 56, on)).toEqual([{ on: true, ch: 2, note: 56 }]);
    expect(v.on('d', 61, on)).toEqual([{ on: true, ch: 0, note: 61 }]);
  });
  it('takes the oldest when none is free, whose key then lets nothing go', () => {
    const v = new HandVoices(), on = [0, 2];
    v.on('a', 49, on); v.on('b', 53, on);
    expect(v.on('c', 56, on)).toEqual([{ on: true, ch: 0, note: 56 }]);
    expect(v.off('a', on)).toEqual([]);
    expect(v.off('c', on)).toEqual([{ on: false, ch: 0, note: 56 }]);
  });
  it('goes back to the key still held with one voice', () => {
    const v = new HandVoices();
    v.on('a', 49, [1]); v.on('b', 53, [1]); v.on('c', 56, [1]);
    expect(v.off('c', [1])).toEqual([{ on: true, ch: 1, note: 53 }]);
    expect(v.off('b', [1])).toEqual([{ on: true, ch: 1, note: 49 }]);
    expect(v.off('a', [1])).toEqual([{ on: false, ch: 1, note: 49 }]);
    expect(v.held).toEqual([]);
  });
  it('hears a key once, and lets all go', () => {
    const v = new HandVoices();
    v.on('a', 49, [0, 1]);
    expect(v.on('a', 49, [0, 1])).toEqual([]);
    expect(v.on('x', 49, [])).toEqual([]);
    v.on('b', 50, [0, 1]); v.on('c', 51, [0, 1]);
    expect(v.all()).toEqual([{ on: false, ch: 1, note: 50 }, { on: false, ch: 0, note: 51 }]);
    expect(v.off('a')).toEqual([]);
  });
  it('reads the bits', () => { expect(bits(0b1011, 3)).toEqual([0, 1]); });
});

describe('the clock and the tempo', () => {
  const song = newSong();
  it('counts the row that sounds, not the one read ahead', () => {
    expect(soundingRow({ clock: 0, count: 2 })).toBe(0);
    expect(soundingRow({ clock: 1, count: 5 })).toBe(0);
    expect(soundingRow({ clock: 2, count: 1 })).toBe(0); // the next row is read
    expect(soundingRow({ clock: 2, count: 5 })).toBe(1);
    expect(clockAt({ clock: 21, count: 5, rowFrames: 6 }, song)).toMatchObject({ bar: 2, beat: 2, beats: 4, of: 0 });
    expect(rowsToStart(17, 16)).toBe(15);
    expect(rowsToStart(16, 16)).toBe(0);
    expect(rowsToStart(17, 1)).toBe(0);
    // a pad counts 4 3 2 1, the 1 to the very last row
    expect([1, 5, 9, 13, 15, 16].map(c => beatsToStart(c, 16, 4))).toEqual([4, 3, 2, 1, 1, 1]);
    expect(beatsToStart(17, 1, 4)).toBe(0);
  });
  it('steps by a frame in two rows, and stops at the ends', () => {
    expect(speedStep([6, 6], 1)).toEqual([6, 5]);
    expect(speedStep([6, 5], 1)).toEqual([5, 5]);
    expect(speedStep([6, 6], -1)).toEqual([7, 6]);
    expect(speedStep([3, 3], 1)).toEqual([3, 3]);
    expect(speedStep([63, 63], -1)).toEqual([63, 63]);
    const swung = speedStep([8, 4], -1);
    expect(swung[0] + swung[1]).toBe(13);
    expect(swung[0]).toBeGreaterThan(swung[1] + 1);
  });
  it('finds the speed for a tempo beaten by hand', () => {
    expect(speedFor(song, 125)).toEqual([6, 6]);
    expect(speedFor(song, 150)).toEqual([5, 5]);
    let t: number[] = [], bpm = 0;
    for (const at of [0, 500, 1000, 1500]) ({ times: t, bpm } = tapped(t, at));
    expect(bpm).toBe(120);
    expect(tapped(t, 9000)).toEqual({ times: [9000], bpm: 0 });
  });
});

describe('which pads play and wait', () => {
  const song = trkDemoSong(), cell = (s: number, ch: number): TrkCell | null => { const c = song.scenes[s].cells[ch]; return c && { ...c }; };
  const none = [undefined, undefined, undefined, undefined];
  const live = (o: Partial<ClipsNow>) => ({ mode: 'live' as const, scene: 0, playing: [null, null, null, null], waiting: none, liveScene: -1, waitingScene: -1, ...o });
  // (the Groove and the Verse have the same drums)
  it('takes the pad that was started when a pattern is in several scenes', () => {
    expect(cell(1, 0)).toEqual(cell(2, 0));
    const p0 = { ...noPads(4), want: [2, -1, -1, -1] };
    const p1 = padsNow(p0, live({ waiting: [cell(2, 0), ...none.slice(1)] }), song, 1000);
    expect(p1.wait[0]).toBe(2);
    const p2 = padsNow(p1, live({ playing: [cell(2, 0), null, null, null] }), song, 1100);
    expect(p2.row[0]).toBe(2);
    expect(p2.wait[0]).toBe(-1);
    expect(padState(p2, 0, 2, false)).toBe('playing');
    expect(padState(p2, 0, 1, false)).toBe('still');
    // it stays that one, and the object is the same when nothing is new
    expect(padsNow(p2, live({ playing: [cell(2, 0), null, null, null] }), song, 1200)).toBe(p2);
  });
  it('goes with the scene when one follows by itself', () => {
    const p = padsNow(noPads(4), live({ playing: [1, 1, 1, 3].map((_, ch) => cell(1, ch)), liveScene: 1 }), song, 0);
    expect(p.row).toEqual([1, 1, 1, -1]);
    const q = padsNow(p, live({ playing: [0, 1, 2, 3].map(ch => cell(2, ch)), liveScene: 2 }), song, 5000);
    expect(q.row).toEqual([2, 2, 2, -1]);
    expect(q.scene).toBe(2);
  });
  it('tells a stop, and one asked for that the worker has not answered yet', () => {
    const playing = [cell(1, 0), null, null, null], p = padsNow(noPads(4), live({ playing }), song, 0);
    const asked = { ...p, wait: [-2, -1, -1, -1], want: [-2, -1, -1, -1], asked: [1000, 0, 0, 0] };
    expect(padsNow(asked, live({ playing }), song, 1020).wait[0]).toBe(-2);
    expect(padsNow(asked, live({ playing }), song, 1900).wait[0]).toBe(-1);
    const s = padsNow(asked, live({ playing, waiting: [null, ...none.slice(1)] }), song, 1900);
    expect(padState(s, 0, s.row[0], false)).toBe('stopping');
    expect(padState(s, 3, 0, true)).toBe('empty');
  });
  it('knows the row a scene began on, also when it starts again and when a song is gone live with', () => {
    const at = (scene: number, next = -1) => ({ scene, next }), now = (clock: number, mode: 'live' | 'song' = 'live') => ({ mode, clock });
    expect(sceneBegan(0, at(-1), at(2), now(1))).toBe(0);
    expect(sceneBegan(0, at(2), at(2, 5), now(40))).toBe(0); // another waits
    expect(sceneBegan(0, at(2, 5), at(5), now(49))).toBe(48);
    expect(sceneBegan(48, at(5, 5), at(5), now(65))).toBe(64);
    expect(sceneBegan(48, at(5, 5), at(5, 1), now(60))).toBe(48); // another is to start in its place
    expect(sceneBegan(99, at(3), at(3), now(400, 'song'))).toBe(0);
    expect(sceneBegan(7, at(3), at(-1), now(9))).toBe(0);
  });
  it('tells a clock that goes on with nothing on it from one that something plays to', () => {
    const p = noPads(4);
    expect(somePlays(p, live({}))).toBe(false);
    expect(somePlays({ wait: [-2, -1] }, live({}))).toBe(false);
    expect(somePlays({ wait: [-1, 3] }, live({}))).toBe(true);
    expect(somePlays(p, live({ playing: [null, cell(1, 1), null, null] }))).toBe(true);
    expect(somePlays(p, live({ waiting: [cell(1, 0), ...none.slice(1)] }))).toBe(true);
    expect(somePlays(p, live({ mode: 'stop' }))).toBe(false);
    // (the bar and the tab show it as stopped then, unless the set is recorded)
    expect([atWork({ ...live({}), taken: -1 }), atWork({ ...live({}), taken: 0 }), atWork({ ...live({ mode: 'stop' }), taken: 0 }), atWork({ ...live({ mode: 'song' }), taken: -1 })]).toEqual([false, true, false, true]);
    // (a scene with nothing in it is a rest)
    expect([somePlays(p, live({ liveScene: 2 })), somePlays(p, live({ waitingScene: 2 }))]).toEqual([true, true]);
  });
  it('shows the scene of a song that plays, and nothing when it is still', () => {
    const p = padsNow(noPads(4), live({ mode: 'song', scene: 4, playing: [0, 1, 2, 3].map(ch => cell(4, ch)) }), song, 0);
    expect(p.scene).toBe(4);
    expect(p.row).toEqual([4, 4, 4, -1]);
    const q = padsNow(p, live({ mode: 'stop' }), song, 10);
    expect(q.scene).toBe(-1);
    expect(q.row).toEqual([-1, -1, -1, -1]);
  });
});

describe('the notes the song plays', () => {
  it('stay until they are let go, moved as the clip is', () => {
    const s = newSong(), rows = s.patterns[0].rows.map((r, i) => ({ ...r, note: i === 0 ? 49 : i === 4 ? 97 : 0 }));
    const song: TrkSong = { ...s, patterns: [{ ...s.patterns[0], rows }] }, c = { pattern: 0, transpose: 5 };
    const at = (row: number, was: number[]) => songNotes(was, { mode: 'live', count: 3, places: [{ pattern: 0, row }, null, null, null], playing: [c, null, null, null] }, song);
    const a = at(0, []);
    expect(a).toEqual([54, 0, 0, 0]);
    expect(at(2, a)[0]).toBe(54);
    expect(at(4, a)[0]).toBe(0);
  });
});

describe('what each channel sounds with', () => {
  const now = (levels: number[], ins: number[], hand: number[] = [], sampleOf = -1) => ({ levels, voices: ins.map(i => ({ ins: i })), hand, sampleOf });
  it('is its instrument, that of the hand first, and what it had while it is silent', () => {
    const a = channelSounds([], now([200, 0, 9], [2, 1, 7], [0, 0, 4]));
    expect(a).toEqual([2, 0, 4, 0]);
    const b = channelSounds(a, now([0, 30, 0], [3, 5, 1], [], 1));
    expect(b).toEqual([2, 5, 4, 2]);
    expect(channelSounds(b, now([], []))).toEqual(b);
    // (another number of SIDs: they are other channels)
    expect(channelSounds(b, now([0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1]))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
  it('is found again where its list was put in another order, and is nothing when it was taken out', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(name => ({ name })) as unknown as TrkSong['instruments'], samples = [] as TrkSong['samples'], was = { instruments: [a, b, c], samples };
    const at = (...instruments: TrkSong['instruments']) => soundsMoved([1, 2, 0, 2], was, { instruments, samples });
    expect(at(b, c, a)).toEqual([3, 1, 0, 2]); expect(at(a, c)).toEqual([1, 0, 0, 2]);
    // (one that was changed is another in the same place)
    expect(at(d, b, c)).toEqual([1, 2, 0, 2]);
  });
  it('and a pattern has those of its notes, in their order', () => {
    const s = newSong(), row = s.patterns[0].rows[0], rows = [{ ...row, note: 40, ins: 3 }, { ...row, note: 97, ins: 9 }, { ...row, note: 41, ins: 1 }, { ...row, note: 42, ins: 3 }, { ...row, note: 0, ins: 5 }];
    expect(patternSounds({ name: '', rows })).toEqual([3, 1]);
    expect(patternSounds(undefined)).toEqual([]);
  });
});

describe('a take with the notes played by hand in it', () => {
  // (as the worker does it: the engine's take, and the keys beside it)
  const set = (song: TrkSong, frames: number, keys: Record<number, (e: TrkEngine) => { note: number; ch: number } | null>, transpose = 0) => {
    const e = new TrkEngine(song), hand: TrkHand[] = [], sound: number[] = [];
    e.quantize = 4; e.transpose = transpose; e.take = [];
    for (let ch = 0; ch < 4; ch++) { const c = song.scenes[0].cells[ch]; if (c) e.launch(ch, c); }
    if (!song.scenes[0].cells.some(c => c)) e.goLive();
    for (let f = 0; f < frames; f++) {
      const k = keys[f]?.(e);
      if (k) {
        const row = takeRow(e, e.take.length);
        if (k.note) { e.noteOn(k.ch, k.note, 1); hand.push({ row, ch: k.ch, note: k.note + transpose, ins: 1 }); } else { e.noteOff(k.ch); hand.push({ row, ch: k.ch, note: 97, ins: 0 }); }
      }
      e.tick();
      if (e.count === 2) sound.push(e.regs[0][4] & 1 ? e.regs[0][0] | (e.regs[0][1] << 8) : 0);
    }
    return { take: withHand(e.take, hand), sound };
  };
  const again = (song: TrkSong, take: ReturnType<typeof withHand>, rows: number) => {
    const s = trkSongFromTake(song, take), e = new TrkEngine(s), sound: number[] = [];
    e.play();
    while (sound.length < rows) { e.tick(); if (e.count === 2) sound.push(e.regs[0][4] & 1 ? e.regs[0][0] | (e.regs[0][1] << 8) : 0); }
    return sound;
  };
  const base = newSong(), flat = { ...base.instruments[0], restart: 'soft' as const };
  const rows = base.patterns[0].rows.slice(0, 16).map((r, i) => (i % 2 ? r : { ...r, note: 40 + i, ins: 1 }));
  const song: TrkSong = { ...base, instruments: [flat], patterns: [{ name: '', rows }], scenes: [{ ...base.scenes[0], rows: 16, cells: [{ pattern: 0, transpose: 3 }, null, null, null] }] };

  it('plays again as it sounded, over the clip that went on', () => {
    // held from row 4 to 9, over the clip's own notes of the rows 6 and 8
    const { take, sound } = set(song, 6 * 32 + 2, { 26: () => ({ ch: 0, note: 70 }), 56: () => ({ ch: 0, note: 0 }) });
    expect(sound[5]).toBe(sound[8]);
    expect(sound[8]).not.toBe(sound[2]);
    expect(again(song, take, 30)).toEqual(sound.slice(0, 30));
  });
  it('and with all notes moved by hand', () => {
    const { take, sound } = set(song, 6 * 32 + 2, { 26: () => ({ ch: 0, note: 70 }), 56: () => ({ ch: 0, note: 0 }) }, -7);
    expect(again(song, take, 30)).toEqual(sound.slice(0, 30));
  });
  it('and with the speed the clip gave under the key, and in the row it was pressed in', () => {
    const fast: TrkSong = { ...song, patterns: [{ name: '', rows: rows.map((r, i) => (i === 4 ? { ...r, cmd: 0xf, arg: 4 } : i === 6 ? { ...r, cmd: 0xf, arg: 9 } : r)) }] };
    const { take, sound } = set(fast, 6 * 32 + 2, { 26: () => ({ ch: 0, note: 70 }), 50: () => ({ ch: 0, note: 0 }) });
    expect(take.filter(r => r[0].played.cmd === 0xf).map(r => r[0].played.arg).slice(0, 2)).toEqual([4, 9]);
    expect(again(fast, take, 20)).toEqual(sound.slice(0, 20));
  });
  it('has notes on a channel with no clip, a short one a row long', () => {
    const { take } = set(song, 6 * 16, { 13: () => ({ ch: 1, note: 50 }), 14: () => ({ ch: 1, note: 0 }), 40: () => ({ ch: 1, note: 52 }) });
    const notes = take.map(r => r[1].played.note), at = notes.indexOf(50);
    expect(at).toBeGreaterThan(0);
    expect(notes[at + 1]).toBe(97);
    expect(notes.filter(n => n)).toEqual([50, 97, 52]);
    expect(take[0][0].played.note).toBe(40);
  });
  it('knows the row a key belongs to', () => {
    expect(takeRow({ count: 5, rowFrames: 6 }, 9)).toBe(8);
    expect(takeRow({ count: 2, rowFrames: 6 }, 9)).toBe(9);
    expect(takeRow({ count: 1, rowFrames: 6 }, 9)).toBe(8); // the row that comes is read already
    expect(takeRow({ count: 4, rowFrames: 6 }, 0)).toBe(0);
  });
});
