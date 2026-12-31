/* SidTracker's typing (src/lib/tracker-typing.ts): the cursor's way through the columns, the digits of a row, the keys
 * of the pattern editor on a song, the pictures, and the row that sounds held against the engine. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { CMD, NOTE_OFF, TRK_COMMANDS, TrkEngine, emptyRow, isEmptyRow, newPattern, newScene, newSong, noteOf, type TrkRow, type TrkSong } from '@mimir/core';
import { edit, openTrkSong, placeIn, trk, undo, useTrkNow } from '../src/store/tracker';
import { songLength } from '../src/lib/tracker-length';
import { CMD_GROUPS, CMD_PARTS, CMD_WORDS, alongSong, clickScene, cmdDefault, colAt, followSong, followSound, following, goScene, insAt, isQuiet, isUntouched, leavesVoice, notePicture, patternKey, picNotes, picSpan, pickVoice, sayArg, songPlaces, soundingAt, stepCol, stepRow, transposePattern, typeNote, useTrkEdit, voiceSound, withCmd, withDigit, type SongPlace } from '../src/lib/tracker-typing';

const C4 = noteOf('C-4')!;
const key = (k: string, o: Partial<{ ctrl: boolean; shift: boolean; alt: boolean; code: string; repeat: boolean }> = {}) => patternKey({ key: k, code: o.code ?? '', ctrlKey: !!o.ctrl, metaKey: false, shiftKey: !!o.shift, altKey: !!o.alt, repeat: !!o.repeat, preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as RKeyboardEvent);
/** two scenes: 32 rows with a pattern of 16 and one of 32, and 16 rows */
function song(): TrkSong {
  const s = newSong(), a = newPattern(16, 'A'), b = newPattern(32, 'B');
  a.rows[0] = { note: C4, ins: 1, cmd: 0, arg: 0 }; a.rows[4] = { note: C4 + 7, ins: 0, cmd: CMD.pulse, arg: 0x10 }; a.rows[8] = { note: 0, ins: 0, cmd: CMD.pulse, arg: 0x50 };
  const one = newScene(s, 32, 'One'), two = newScene(s, 16, 'Two');
  one.cells[0] = { pattern: 0, transpose: 0 }; one.cells[1] = { pattern: 1, transpose: 0 }; two.cells[0] = { pattern: 0, transpose: 0 };
  return { ...s, patterns: [a, b], scenes: [one, two], loop: 0 };
}
const at = (ch: number, row: number, scene = 0): TrkRow => { const s = trk().song, p = placeIn(s, scene, ch, row)!; return s.patterns[p.pattern].rows[p.row]; };
const cursor = (ch: number, row: number, col = 0) => trk().set({ cursor: { ch, row, col: col as 0 }, mark: null });

beforeEach(() => { openTrkSong(song()); trk().set({ record: true, step: 1, ins: 1 }); useTrkEdit.setState({ clip: null, commands: null, free: false }); });

describe('the cursor', () => {
  it('goes from a channel to the next one, and stops at the ends', () => {
    expect(stepCol({ ch: 0, row: 3, col: 5 }, 1, 4)).toEqual({ ch: 1, row: 3, col: 0 });
    expect(stepCol({ ch: 1, row: 3, col: 0 }, -1, 4)).toEqual({ ch: 0, row: 3, col: 5 });
    expect(stepCol({ ch: 0, row: 3, col: 0 }, -1, 4)).toEqual({ ch: 0, row: 3, col: 0 });
    expect(stepCol({ ch: 3, row: 3, col: 5 }, 1, 4)).toEqual({ ch: 3, row: 3, col: 5 });
  });
  it('goes round from the last row to the first', () => {
    expect(stepRow({ ch: 0, row: 31, col: 0 }, 1, 32).row).toBe(0);
    expect(stepRow({ ch: 0, row: 0, col: 0 }, -1, 32).row).toBe(31);
  });
  it('is put in the column that is pointed at', () => expect([0, 2.9, 4.2, 5.5, 7.1, 8.3, 9.9].map(colAt)).toEqual([0, 0, 1, 2, 3, 4, 5]));
  it('moves with the arrows, the pages, Home, End and Tab', () => {
    key('PageDown'); expect(trk().cursor.row).toBe(16);
    key('End'); expect(trk().cursor.row).toBe(31);
    key('Home'); key('Tab'); expect(trk().cursor).toEqual({ ch: 1, row: 0, col: 0 });
    key('Tab', { shift: true }); key('Tab', { shift: true }); expect(trk().cursor.ch).toBe(3);
  });
  it('marks with Shift, from where it was', () => {
    cursor(0, 2); key('ArrowDown', { shift: true }); key('ArrowRight', { shift: true });
    expect(trk().mark).toEqual({ ch0: 0, row0: 2, ch1: 1, row1: 3 });
    expect(key('Escape')).toBe(true); expect(trk().mark).toBeNull(); expect(key('Escape')).toBe(false);
  });
  it('Ctrl+A marks the channel, then all', () => {
    cursor(1, 5); key('a', { ctrl: true }); expect(trk().mark).toEqual({ ch0: 1, ch1: 1, row0: 0, row1: 31 });
    key('a', { ctrl: true }); expect(trk().mark).toEqual({ ch0: 0, ch1: 3, row0: 0, row1: 31 });
  });
  it('Ctrl+PageDown goes to the next scene, the row inside it', () => { cursor(0, 30); key('PageDown', { ctrl: true }); expect([trk().scene, trk().cursor.row]).toEqual([1, 15]); });
});

describe('a row typed', () => {
  it('a digit changes its own column', () => {
    const r = { note: C4, ins: 0x12, cmd: CMD.up, arg: 0x34 }, s = newSong();
    expect(withDigit(r, 1, 2, s)!.ins).toBe(0x22); expect(withDigit(r, 2, 0xf, s)!.ins).toBe(0x1f); expect(withDigit(r, 1, 0xf, s)!.ins).toBe(0xf2);
    expect(withDigit(r, 4, 9, s)!.arg).toBe(0x94); expect(withDigit(r, 5, 9, s)!.arg).toBe(0x39);
    expect(withDigit(r, 3, 0xb, s)).toBeNull(); expect(withDigit(emptyRow(), 4, 1, s)).toBeNull();
    expect(withDigit({ ...r, cmd: CMD.speed, arg: 6 }, 5, 1, s)!.arg).toBe(3);
  });
  it('a command begins with a value of its own, and the same again keeps its value', () => {
    const s = newSong(), r = withCmd(emptyRow(), CMD.speed, s);
    expect(r).toEqual({ note: 0, ins: 0, cmd: CMD.speed, arg: 6 });
    expect(withCmd({ ...r, arg: 9 }, CMD.speed, s).arg).toBe(9); expect(withCmd(r, 0, s)).toEqual(emptyRow());
  });
  it('every command has a value to begin with, words and values to draw', () => {
    const s = newSong();
    for (const { cmd } of TRK_COMMANDS) {
      const arg = cmdDefault(cmd, s);
      expect(CMD_WORDS[cmd]).toBeTruthy(); expect(arg).toBeGreaterThan(0); expect(sayArg(cmd, arg, s)).not.toMatch(/undefined|NaN/);
      for (const p of CMD_PARTS[cmd]) for (const v of [p.min, p.max]) expect(p.get(p.put(arg, v))).toBe(v);
    }
    // (the list has them all, each once)
    expect(CMD_GROUPS.flatMap(g => g.cmds).sort((a, b) => a - b)).toEqual(TRK_COMMANDS.map(c => c.cmd).sort((a, b) => a - b));
    expect(sayArg(CMD.late, 4, s)).toBe('4 frames late, 80 ms'); expect(sayArg(CMD.late, 5, s)).toBe('as late as the row lets it be: 4 frames at the song\'s speed');
    expect(sayArg(CMD.vibrato, 0x34, s)).toBe('3 frames each way, depth 4'); expect(sayArg(CMD.speed, 6, s)).toBe('6 frames a row, 125 beats a minute');
  });
  it('a note is written with the instrument, and the cursor steps on', () => {
    trk().set({ step: 2 }); cursor(1, 0); typeNote(C4);
    expect(at(1, 0)).toEqual({ note: C4, ins: 1, cmd: 0, arg: 0 }); expect(trk().cursor.row).toBe(2);
    undo(); expect(isEmptyRow(at(1, 0))).toBe(true);
  });
  it('a note in a channel without a pattern makes one', () => { cursor(2, 3); typeNote(C4); expect(trk().song.patterns.length).toBe(3); expect(at(2, 3).note).toBe(C4); undo(); expect(trk().song.scenes[0].cells[2]).toBeNull(); });
  it('nothing is written when it is not to be, or while the song plays', () => {
    trk().set({ record: false }); cursor(1, 0); typeNote(C4); trk().set({ record: true });
    useTrkNow.setState({ mode: 'song' }); typeNote(C4); useTrkNow.setState({ mode: 'stop' });
    useTrkNow.setState({ counting: 3 }); typeNote(C4); useTrkNow.setState({ counting: 0 });
    expect(isEmptyRow(at(1, 0))).toBe(true);
  });
  it('1, = and CapsLock write a note off; in a number 1 is a digit', () => {
    cursor(1, 0); expect(key('1', { code: 'Digit1' })).toBe(true); key('='); key('CapsLock', { code: 'CapsLock' });
    expect([0, 1, 2].map(r => at(1, r).note)).toEqual([NOTE_OFF, NOTE_OFF, NOTE_OFF]);
    cursor(1, 5, 1); key('1', { code: 'Digit1' }); key('2', { code: 'Digit2' });
    expect(at(1, 5).ins).toBe(0x12); expect(trk().cursor).toEqual({ ch: 1, row: 6, col: 1 });
  });
  it('a command is typed through its three digits', () => { cursor(1, 0, 3); for (const k of ['4', '6', '2']) key(k); expect(at(1, 0)).toEqual({ note: 0, ins: 0, cmd: 4, arg: 0x62 }); expect(trk().cursor).toEqual({ ch: 1, row: 1, col: 3 }); });
  it('the digits of a number are undone together, those of the next row by themselves', () => {
    cursor(1, 0, 1); for (const k of ['1', '2', '1', '3']) key(k);
    expect([at(1, 0).ins, at(1, 1).ins]).toEqual([0x12, 0x13]); undo(); expect([at(1, 0).ins, at(1, 1).ins]).toEqual([0x12, 0]); undo(); expect(at(1, 0).ins).toBe(0);
  });
  it('leaves the comma and the full stop to the octave', () => { cursor(0, 0); expect(key(',', { code: 'Comma' })).toBe(false); expect(key('.', { code: 'Period' })).toBe(false); expect(at(0, 0).note).toBe(C4); });
  it('lets the note keys through, but for the digits of a number', () => { cursor(1, 0); expect(key('c', { code: 'KeyC' })).toBe(false); cursor(1, 0, 1); expect(key('z', { code: 'KeyZ' })).toBe(false); expect(key('s', { ctrl: true })).toBe(false); expect(key('ArrowUp', { alt: true })).toBe(false); });
  it('writes in the repeated part of a pattern what is in the pattern', () => { cursor(0, 17); typeNote(C4); expect(at(0, 1).note).toBe(C4); });
});

describe('what is marked', () => {
  it('Delete clears its column, or all that is marked', () => {
    cursor(0, 4, 3); key('Delete'); expect(at(0, 4)).toEqual({ note: C4 + 7, ins: 0, cmd: 0, arg: 0 });
    trk().set({ mark: { ch0: 0, row0: 0, ch1: 0, row1: 8 } }); key('Delete'); expect(trk().song.patterns[0].rows.every(isEmptyRow)).toBe(true);
  });
  it('copy and paste, the cursor under what was pasted', () => {
    cursor(0, 0); trk().set({ mark: { ch0: 0, row0: 0, ch1: 0, row1: 4 } }); key('c', { ctrl: true });
    cursor(1, 8); key('v', { ctrl: true });
    expect(at(1, 8).note).toBe(C4); expect(at(1, 12).note).toBe(C4 + 7); expect(trk().cursor).toEqual({ ch: 1, row: 13, col: 0 });
  });
  it('Ctrl+D puts it once more after itself and marks that', () => {
    cursor(1, 0); typeNote(C4); trk().set({ mark: { ch0: 1, row0: 0, ch1: 1, row1: 3 } }); key('d', { ctrl: true }); key('d', { ctrl: true });
    expect([0, 4, 8].map(r => at(1, r).note)).toEqual([C4, C4, C4]); expect(trk().mark).toEqual({ ch0: 1, row0: 8, ch1: 1, row1: 11 });
  });
  it('Ctrl and the arrows move the notes, undone as one', () => { cursor(0, 0); key('ArrowUp', { ctrl: true }); key('ArrowUp', { ctrl: true, shift: true }); expect(at(0, 0).note).toBe(C4 + 13); undo(); expect(at(0, 0).note).toBe(C4); });
  it('Ctrl+I fills the values between', () => { cursor(0, 4); trk().set({ mark: { ch0: 0, row0: 4, ch1: 0, row1: 8 } }); key('i', { ctrl: true }); expect([4, 5, 6, 7, 8].map(r => at(0, r).arg)).toEqual([0x10, 0x20, 0x30, 0x40, 0x50]); });
  it('Insert opens a row, Backspace takes out the one above', () => { cursor(0, 0); key('Insert'); expect([at(0, 0).note, at(0, 1).note]).toEqual([0, C4]); cursor(0, 1); key('Backspace'); expect(at(0, 0).note).toBe(C4); expect(trk().cursor.row).toBe(0); });
});

describe('while the song plays', () => {
  beforeEach(() => { trk().set({ follow: true }); useTrkNow.setState({ mode: 'song' }); });
  afterEach(() => useTrkNow.setState({ mode: 'stop' }));
  const free = () => useTrkEdit.getState().free;
  it('the editor goes along when only the channel is changed, and stays when the row is', () => {
    cursor(0, 5); key('ArrowRight'); key('Tab'); expect(free()).toBe(false); key('ArrowDown'); expect(free()).toBe(true); expect(trk().cursor.row).toBe(6);
  });
  it('stays at a row something is written in or taken from', () => {
    for (const k of [() => key('4'), () => key('Delete'), () => key('Insert'), () => key('Backspace'), () => key('ArrowUp', { ctrl: true }), () => key('d', { ctrl: true })]) { useTrkEdit.setState({ free: false }); cursor(0, 4, 3); k(); expect(free()).toBe(true); }
  });
  it('goes on when what is marked is changed', () => { cursor(0, 4); key('a', { ctrl: true }); key('ArrowUp', { ctrl: true }); key('c', { ctrl: true }); expect(free()).toBe(false); expect(at(0, 0).note).toBe(C4 + 1); });

  /** the song is heard at a row, so many seconds after it was started */
  const heard = (scene: number, row: number, seconds: number) => useTrkNow.setState({ mode: 'song', scene, row: row + 1, count: 6, seconds, ended: false, loop: false });
  const shown = () => [trk().scene, trk().cursor.row];
  it('one press is enough for the way back, let go of by hand or with Follow off', () => {
    heard(0, 3, 1);
    const along = alongSong(() => undefined);
    expect(shown()).toEqual([0, 3]);
    goScene(1); expect(following()).toBe(false); heard(0, 4, 1.1); expect(shown()).toEqual([1, 3]);
    followSong(); expect(following()).toBe(true); heard(0, 5, 1.2); expect(shown()).toEqual([0, 5]);
    // (pressed as it goes along it is turned off, and pressed once more it goes along: it was let go of meanwhile, too)
    followSong(); expect([following(), trk().follow]).toEqual([false, false]); goScene(1); heard(0, 6, 1.3); expect(shown()).toEqual([1, 5]);
    followSong(); expect([following(), trk().follow]).toEqual([true, true]); heard(0, 7, 1.4); expect(shown()).toEqual([0, 7]);
    goScene(1); trk().set({ follow: false }); followSong(true); expect(following()).toBe(true);
    along.off();
  });
  it('stopped, Follow is turned off and on', () => { useTrkNow.setState({ mode: 'stop' }); followSong(); expect(trk().follow).toBe(false); followSong(); expect(trk().follow).toBe(true); });
  it('the scene that plays is the way back when it is clicked, but not a scene that is only passed', () => {
    heard(0, 3, 1);
    clickScene(1, false); expect(following()).toBe(false);
    clickScene(1, true); expect(following()).toBe(false);
    clickScene(0, true); expect(following()).toBe(true);
    clickScene(0, true); expect(following()).toBe(true);
    goScene(1); goScene(0); expect(following()).toBe(false);
    trk().set({ follow: false }); clickScene(1, false); clickScene(0, true); expect(following()).toBe(false);
  });
  it('played from somewhere else it takes the editor along, once that is heard and not before', () => {
    heard(0, 20, 4);
    const along = alongSong(() => undefined), was: number[][] = [];
    goScene(1); expect(free()).toBe(true);
    // (what was made before is heard for a moment more)
    heard(0, 21, 4.1); was.push(shown());
    useTrkNow.setState({ scene: 1, row: 1, count: 6, seconds: 0.02 }); was.push(shown());
    expect(was).toEqual([[1, 15], [1, 0]]); expect(free()).toBe(false);
    goScene(0); heard(1, 5, 0.5); expect(shown()[0]).toBe(0);
    along.off();
  });
  it('the scene before the one it is played from has not sounded', () => {
    const place = songPlaces(), n = useTrkNow.getState(), s = trk().song, now = (scene: number, row: number, count: number, seconds: number) => place({ ...n, mode: 'song', scene, row, count, seconds, loop: false, ended: false }, s);
    expect(now(1, 9, 6, 5)).toEqual({ scene: 1, row: 8 });
    expect(now(1, 0, 6, 0)).toBeNull(); expect(now(1, 1, 6, 0.02)).toEqual({ scene: 1, row: 0 });
    // (gone on to by itself, the one before sounds until its first row does)
    expect(now(0, 31, 6, 1)).toEqual({ scene: 0, row: 30 }); expect(now(1, 0, 6, 1.1)).toEqual({ scene: 0, row: 31 });
  });
});

it('a pattern is transposed whole, also where its scene is shorter, and what is not a note is left', () => {
  const s = song(); s.patterns[1].rows[31].note = 95; s.patterns[1].rows[2].note = NOTE_OFF;
  const t = transposePattern(s, 1, 5);
  expect([t.patterns[1].rows[31].note, t.patterns[1].rows[2].note]).toEqual([96, NOTE_OFF]); expect(t.patterns[0]).toBe(s.patterns[0]); expect(transposePattern(s, 1, 0)).toBe(s); expect(transposePattern(s, 9, 1)).toBe(s);
});

describe('the pictures', () => {
  it('a note lasts until the next one, or until it is let go', () => {
    const p = newPattern(8); p.rows[1].note = C4; p.rows[3].note = C4 + 2; p.rows[6].note = NOTE_OFF;
    expect(picNotes(p.rows)).toEqual([{ row: 1, rows: 2, v: C4 }, { row: 3, rows: 3, v: C4 + 2 }]);
    expect(picSpan(picNotes(p.rows), 12)).toEqual({ lo: C4 - 5, hi: C4 + 7 });
    expect(notePicture(p.rows)).toBe(notePicture(p.rows)); expect(notePicture(p.rows).d.match(/M/g)).toHaveLength(2); expect(notePicture(newPattern(4).rows).empty).toBe(true);
  });
  it('a sample\'s height is its number', () => { const p = newPattern(4); p.rows[0] = { note: C4, ins: 3, cmd: 0, arg: 0 }; p.rows[2].note = C4; expect(picNotes(p.rows, true).map(n => n.v)).toEqual([3, 3]); });
  it('the song\'s length, worked out again a moment after an edit that can change it', () => {
    vi.useFakeTimers();
    const all = 48 * 6 / 50.12, near = (t: number) => expect(Math.abs(songLength() - t)).toBeLessThan(0.15);
    near(all);
    edit('Name it', s => ({ ...s, title: 'x' })); edit('A scene', s => ({ ...s, scenes: [...s.scenes, s.scenes[1]] }));
    near(all);
    vi.advanceTimersByTime(400); near(all * 64 / 48);
    // (its speed commands count, and another song is measured at once)
    edit('Slower', s => ({ ...s, patterns: s.patterns.map((p, i) => (i === 1 ? { ...p, rows: p.rows.map((r, k) => (k ? r : { ...r, cmd: CMD.speed, arg: 12 })) } : p)) })); vi.advanceTimersByTime(400);
    expect(songLength()).toBeGreaterThan(all * 1.7);
    openTrkSong(song()); near(all);
    vi.useRealTimers();
  });
});

describe('the first minutes', () => {
  it('a new song is untouched until something is done in it, also when that is undone', () => {
    openTrkSong(newSong()); expect([isUntouched(trk()), isQuiet(trk().song)]).toEqual([true, true]);
    edit('Name it', s => ({ ...s, title: 'x' })); expect(isUntouched(trk())).toBe(false);
    undo(); expect(isUntouched(trk())).toBe(false);
    openTrkSong(song()); expect([isUntouched(trk()), isQuiet(trk().song)]).toEqual([false, false]);
    openTrkSong({ ...newSong(), author: 'me' }); expect(isUntouched(trk())).toBe(false);
    // (a song of the last time with nothing but its sound changed, and one that has a file)
    openTrkSong(newSong(), null, true); expect(isUntouched(trk())).toBe(false); openTrkSong(newSong(), 'a.mtrk'); expect(isUntouched(trk())).toBe(false);
  });
});

describe('the sound of a voice', () => {
  /** three instruments, and the second voice's pattern goes between 2 and 3 */
  const band = (): TrkSong => { const s = song(), [i] = s.instruments; s.patterns[1].rows[2] = { note: C4, ins: 2, cmd: 0, arg: 0 }; s.patterns[1].rows[6] = { note: C4, ins: 3, cmd: 0, arg: 0 }; return { ...s, instruments: [i, { ...i, name: 'Two' }, { ...i, name: 'Three' }, { ...i, name: 'Four' }] }; };
  it('is its pattern\'s at the cursor while nothing plays, or the last one before it', () => {
    const s = band(); openTrkSong(s);
    expect([0, 2, 5, 6, 20].map(r => insAt(s.patterns[1].rows, r))).toEqual([3, 2, 2, 3, 3]);
    cursor(0, 4); expect([voiceSound(0), voiceSound(1), voiceSound(2), voiceSound(3)]).toEqual([1, 2, 0, 0]);
  });
  it('is picked by the voice\'s head, and the row stays', () => {
    openTrkSong(band()); cursor(0, 7); pickVoice(1);
    expect([trk().ins, trk().shows, trk().cursor.ch, trk().cursor.row]).toEqual([3, 'instrument', 1, 7]);
    // (a voice with nothing in it: the instrument stays)
    pickVoice(2); expect([trk().ins, trk().cursor.ch]).toEqual([3, 2]);
  });
  it('is followed: not at every change within its pattern, and not at all when it has the one shown', () => {
    openTrkSong(band()); cursor(1, 7);
    expect([followSound(1, 1, 0), followSound(1, 3, 0), followSound(1, 2, 0), followSound(1, 2, 1e6), followSound(0, 3, 0), followSound(2, 1, 0), followSound(3, 1, 0)]).toEqual([3, 0, 0, 0, 1, 0, 0]);
    expect([leavesVoice(1, 2), leavesVoice(1, 3), leavesVoice(1, 4), leavesVoice(2, 4)]).toEqual([false, false, true, false]);
  });
});

describe('the row that sounds', () => {
  it('is there to the end of a song that ends', () => {
    const s = { ...song(), loop: -1 }, e = new TrkEngine(s), rows: string[] = [];
    let last: SongPlace | null = null;
    e.play();
    for (let f = 0; f < 6 * 60; f++) { e.tick(); last = soundingAt({ mode: e.mode, scene: e.scene, row: e.row, count: e.count, loop: e.loopScene, ended: e.ended }, s, last); const t = last ? `${last.scene} ${last.row}` : ''; if (rows[rows.length - 1] !== t) rows.push(t); }
    expect(rows).toHaveLength(1 + 48 + 1); expect(rows.slice(-3)).toEqual(['1 14', '1 15', '']);
  });
  it('is only where the song has it, as the player tells of a song that was longer a moment ago', () => {
    const s = song(), one = { ...s, loop: -1, scenes: s.scenes.slice(0, 1) }, now = { mode: 'song' as const, scene: 1, row: 5, count: 3, loop: false, ended: false };
    expect(soundingAt(now, s, null)).toEqual({ scene: 1, row: 4 }); expect(soundingAt(now, one, { scene: 1, row: 3 })).toBeNull();
    expect(soundingAt({ ...now, scene: 0, row: 0, count: 1, ended: true }, one, { scene: 1, row: 3 })).toBeNull();
    expect(soundingAt({ ...now, row: 9 }, { ...s, scenes: s.scenes.map(x => ({ ...x, rows: 4 })) }, null)).toEqual({ scene: 1, row: 3 });
  });
  it('is there in a scene of a single row', () => {
    const one = { ...song(), scenes: song().scenes.map((s, i) => ({ ...s, rows: i ? 1 : 2 })) };
    for (const loop of [false, true]) {
      const e = new TrkEngine(one); e.play(loop ? 1 : 0, 0, loop);
      let last: SongPlace | null = null; const scenes = new Set<number>();
      for (let f = 0; f < 60; f++) { e.tick(); last = soundingAt({ mode: e.mode, scene: e.scene, row: e.row, count: e.count, loop: e.loopScene, ended: e.ended }, one, last); if (last) { expect(last.row).toBeLessThan(last.scene ? 1 : 2); scenes.add(last.scene); } }
      expect([...scenes].sort()).toEqual(loop ? [1] : [0, 1]);
    }
  });
  it('is the engine\'s, over the scenes\' ends and round', () => {
    const s = song();
    // (the second scene has no pattern in the second channel, so the places say which scene it is)
    for (const loop of [false, true]) {
      const e = new TrkEngine(s); e.play(0, 0, loop);
      let last: SongPlace | null = null, seen = 0;
      const order: number[] = [];
      for (let f = 0; f < 6 * 110; f++) {
        e.tick();
        last = soundingAt({ mode: e.mode, scene: e.scene, row: e.row, count: e.count, loop: e.loopScene, ended: e.ended }, s, last);
        const a = e.place(0), b = e.place(1);
        if (!a) { expect(last).toBeNull(); continue; }
        expect(last).not.toBeNull(); expect(last!.row % 16).toBe(a.row); expect(last!.scene).toBe(b ? 0 : 1);
        if (b) expect(last!.row).toBe(b.row);
        if (order[order.length - 1] !== last!.scene) order.push(last!.scene);
        seen++;
      }
      expect(seen).toBeGreaterThan(600); expect(order.slice(0, 3)).toEqual(loop ? [0] : [0, 1, 0]);
    }
  });
});
