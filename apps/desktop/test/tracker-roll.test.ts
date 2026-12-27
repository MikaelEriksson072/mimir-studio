/* SidTracker's piano roll (src/lib/tracker-roll.ts): notes drawn, moved, made longer, cut, copied and put on the beat with
 * the mouse and the keys, what comes back when they go on, what is marked, and what Undo has. The rows are core's. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.addEventListener ??= () => undefined; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { CMD, emptyRow, newInstrument, newPattern, newScene, newSong, NOTE_OFF, noteOf, trkAssignPattern, trkNewPatternIn, trkResizePattern, trkSetRows, trkUniquePattern, type TrkRow, type TrkSong } from '@mimir/core';
import { edit, editDone, editRow, openTrkSong, redo, savedTrkSong, setPref, setRange, trk, undo, useTrkNow } from '../src/store/tracker';
import { trkDo } from '../src/lib/tracker-audio';
import { handOff, handOn, trackerSeen } from '../src/lib/tracker-keys';
import { goLine, goView, heardIn, howIn, longerScene, nextLengths, nextView, rollAhead, rollBlocks, rollCancel, rollCopy, rollDouble, rollDown, rollDuplicate, rollErase, rollFill, rollHere, rollHint, rollInstrument, rollJoin, rollKey, rollLonger, rollMark, rollMarkAll, rollMenu, rollMove, rollNudge, rollOver, rollPage, rollPaste, rollQuantize, rollSize, rollType, rollUp, setTool, stepLen, writerView, useRoll, type RollMods } from '../src/lib/tracker-roll';
import { lineOf } from '../src/lib/tracker-roll-view';
import { alongSong, copyMarked, goScene, isCopied, pasteHere, pickVoice, useTrkEdit } from '../src/lib/tracker-typing';
import { trkUi } from '../src/lib/tracker-ui';

const n = (s: string): number => noteOf(s)!, C4 = n('C-4');
/** a song with an empty pattern for voice 1 in each of its two scenes, and two instruments */
function song(): TrkSong {
  const s = newSong(), one = newScene(s, 64, 'One'), two = newScene(s, 32, 'Two');
  one.cells[0] = { pattern: 0, transpose: 0 }; two.cells[0] = { pattern: 1, transpose: 0 };
  return { ...s, instruments: [newInstrument('First'), newInstrument('Second')], patterns: [newPattern(64, 'A'), newPattern(32, 'B')], scenes: [one, two], loop: 0 };
}
const st = () => useRoll.getState(), PX = 13, H = 13;
const text = (): string => rollHere().rows.flatMap((r, i) => (r.note || r.ins || r.cmd ? [`${i}:${r.note === NOTE_OFF ? '=' : r.note ? r.note - C4 : '.'}${r.ins ? `/${r.ins}` : ''}${r.cmd ? `*${r.cmd.toString(16)}` : ''}`] : [])).join(' ');
const p = (row: number, note: number) => ({ x: row, y: (note > 0 ? lineOf(note) : -note) + 0.5, px: PX, h: H }), NO: RollMods = { shift: false, ctrl: false, alt: false };
/** a press at a place (rows of the scene, and a note, or a line when under 1), drawn over the others, and let go */
function drag(from: [number, number], ...to: [number, number][]): void { press(from); for (const t of to) rollMove(p(...t), NO); rollUp(); }
const press = (at: [number, number], m: Partial<RollMods> = {}, button = 0) => rollDown(p(...at), button, { ...NO, ...m });
const click = (row: number, note: number, m: Partial<RollMods> = {}, button = 0) => { press([row, note], m, button); rollUp(); };
const key = (k: string, o: Partial<{ ctrl: boolean; shift: boolean; code: string }> = {}) => rollKey({ key: k, code: o.code ?? '', ctrlKey: !!o.ctrl, metaKey: false, shiftKey: !!o.shift, altKey: false, repeat: false, preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as RKeyboardEvent);
const steps = () => trk().past.map(x => x.what), said = () => st().said?.text;
/** a note that is played while the song goes, written by the player */
const played = (row: number, note: number) => editRow(rollHere().pattern, row, r => ({ ...r, note, ins: 1 }), 'Notes played', 'played');
/** a scene changed by its settings */
const scene = (i: number, x: Partial<TrkSong['scenes'][number]>) => edit('Scene', s => ({ ...s, scenes: s.scenes.map((y, k) => (k === i ? { ...y, ...x } : y)) }));
const samples = (names = ['Kick', 'Snare', 'Hat'], long = 4000) => names.map(name => ({ name, pcm: new Int8Array(long), pcmRate: 8000, rate: 8000, from: 0, to: long, loop: -1, gain: 100, dither: false }));

beforeEach(() => {
  rollUp(); openTrkSong(song()); setPref('view', 'roll'); setPref('sizes', {}); trk().set({ record: true, ins: 1 });
  useRoll.setState({ tool: 'draw', at: [], len: 0, hit: 0, said: null, over: null, ahead: null }); useTrkEdit.setState({ clip: null, named: 0, notes: null, sampled: false, commands: null, free: false }); useTrkNow.setState({ mode: 'stop' });
});

describe('a note is drawn', () => {
  it('by a click, a beat long, and it is marked and the line stands after it', () => {
    click(5.4, C4); expect(text()).toBe('5:0/1 9:='); expect(st().at).toEqual([5]); expect(trk().cursor.row).toBe(9); expect(steps()).toEqual(['Draw a note']);
  });
  it('as long as it is drawn sideways, and the next one is as long', () => { drag([4.5, C4], [9, C4], [11.2, C4]); expect(text()).toBe('4:0/1 12:='); click(20, C4 + 2); expect(text()).toBe('4:0/1 12:= 20:2/1 28:='); expect(steps()).toHaveLength(2); });
  it('or higher and lower, when it was drawn that way first', () => { drag([4.5, C4], [4.6, C4 + 2], [12, C4 + 3]); expect(text()).toBe('4:3/1 8:='); });
  it('a hand that shakes in the place it pressed draws the note it meant', () => { drag([4.1, C4], [4.9, C4]); expect(text()).toBe('4:0/1 8:='); });
  it('on the grid, or with Alt on a row of its own', () => { rollSize('rollGrid', 4); click(6.4, C4); click(18.4, C4, { alt: true }); expect(text()).toBe('4:0/1 8:= 18:0/1 22:='); });
  it('with the instrument that is picked, and in a voice with no pattern it makes one', () => {
    trk().set({ ins: 2 }); pickVoice(1); expect(rollHere().pattern).toBe(-1); click(0, C4);
    expect(text()).toBe('0:0/2 4:='); expect(trk().song.patterns).toHaveLength(3); undo(); expect(trk().song.scenes[0].cells[1]).toBeNull(); redo(); expect(text()).toBe('0:0/2 4:=');
  });
  it('moved back by what the scene moves the pattern', () => { edit('x', s => ({ ...s, scenes: s.scenes.map((x, i) => (i ? x : { ...x, cells: [{ pattern: 0, transpose: 3 }, ...x.cells.slice(1)] })) })); click(0, C4 + 3); expect(text()).toBe('0:0/1 4:='); });
  it('ends where the next one begins, and ends the one it is put in', () => { drag([0, C4], [15.9, C4]); click(8, C4 + 5); expect(text()).toBe('0:0/1 8:5/1 24:='); useRoll.setState({ len: 4 }); click(4, C4 + 2); expect(text()).toBe('0:0/1 4:2/1 8:5/1 24:='); });
  it('past the pattern’s end it is open: nothing ends it', () => { drag([60, C4], [63.9, C4]); expect(rollBlocks()[0].open).toBe(false); drag([63.9, C4], [70, C4]); expect(rollBlocks()[0].open).toBe(true); });
  it('several marked: the first click lets go of them, and draws nothing', () => { click(0, C4); click(8, C4); rollMarkAll(); click(20, C4); expect(st().at).toEqual([]); expect(text()).toBe('0:0/1 4:= 8:0/1 12:='); });
});

describe('one voice plays one note at a time', () => {
  it('a note put on another one’s row takes its place, and what can be done is said', () => {
    click(0, C4); click(0, C4 + 4); expect(text()).toBe('0:4/1 4:='); expect(st().said?.text).toBe('Voice 1 plays one note at a time: E4 took the place of C4');
    expect(st().said?.acts.map(a => a.label)).toEqual(['E4 to Voice 2', 'Chord sounds…']);
    st().said!.acts[0].run(); expect(text()).toBe('0:0/1 4:='); pickVoice(1); expect(text()).toBe('0:4/1 4:='); expect(steps()).toEqual(['Draw a note', 'Draw a note in Voice 2']);
  });
  it('nor to one where the pitch cannot be written, as its pattern is moved there', () => { scene(0, { cells: [trk().song.scenes[0].cells[0], { pattern: 1, transpose: -12 }, null, null] }); click(0, C4); click(0, C4 + 4); expect(st().said?.acts[0].label).toBe('E4 to Voice 2'); undo(); click(0, 95); expect(st().said?.acts[0].label).toBe('A#7 to Voice 3'); });
  it('and with no room for a pattern for it, it stays where it was', () => {
    openTrkSong({ ...song(), patterns: Array.from({ length: 200 }, (_, i) => newPattern(64, `P${i}`)) }); click(0, C4); click(0, C4 + 4); const toast = vi.spyOn(trkUi, 'toast'); st().said!.acts[0].run(); expect(text()).toBe('0:4/1 4:='); expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^There is no room for another pattern/), 'err'); toast.mockRestore();
  });
  it('not to a voice that plays there', () => { pickVoice(1); drag([0, C4], [15, C4]); pickVoice(0); useRoll.setState({ len: 4 }); click(0, C4); click(0, C4 + 4); expect(st().said?.acts[0].label).toBe('E4 to Voice 3'); });
});

describe('notes that are held', () => {
  beforeEach(() => { click(0, C4); click(8, C4 + 3); click(16, C4 + 5); rollMark([]); });
  const WAS = '0:0/1 4:= 8:3/1 12:= 16:5/1 20:=';
  it('are moved by drawing them, one drag a step to undo', () => { drag([1, C4], [3, C4], [5.2, C4 + 2]); expect(text()).toBe('4:2/1 8:3/1 12:= 16:5/1 20:='); undo(); expect(text()).toBe(WAS); expect(steps()).toHaveLength(3); });
  it('what they go over comes back as they go on', () => { press([1, C4]); rollMove(p(9, C4), NO); expect(text()).toBe('8:0/1 12:= 16:5/1 20:='); rollMove(p(25, C4), NO); expect(text()).toBe('8:3/1 12:= 16:5/1 20:= 24:0/1 28:='); rollUp(); });
  it('also over several drags, as long as nothing else is done', () => { drag([1, C4], [9, C4]); drag([9, C4], [25, C4]); expect(text()).toBe('8:3/1 12:= 16:5/1 20:= 24:0/1 28:='); });
  it('drawn back to where they were there is no step and nothing unsaved', () => { savedTrkSong('a.mtrk', null); drag([1, C4], [5, C4], [1, C4]); expect(text()).toBe(WAS); expect([steps().length, trk().dirty]).toEqual([3, false]); });
  it('go along when the view is moved under the hand, and one that is only pressed stays', () => {
    press([1, C4]); rollMove(p(1, C4 + 5), NO, true); rollUp(); expect([text(), st().at]).toEqual([WAS, [0]]); press([1, C4]); rollMove(p(3, C4), NO); rollMove(p(3, C4 + 5), NO, true); rollUp(); expect(text()).toBe('2:5/1 6:= 8:3/1 12:= 16:5/1 20:=');
  });
  it('put back by Escape, with what was marked', () => {
    rollMark([8]); press([1, C4]); rollMove(p(9, C4 + 4), NO); expect(st().held).toBe(true); expect(key('Escape')).toBe(true);
    expect(text()).toBe(WAS); expect([st().held, st().at, steps().length]).toEqual([false, [8], 3]); rollMove(p(20, C4), NO); rollUp(); expect(text()).toBe(WAS);
  });
  it('a click marks a note, and picks its sound and its length', () => { rollMark([8]); rollInstrument(2); trk().set({ ins: 1 }); drag([19.8, C4 + 5], [23.8, C4 + 5]); rollMark([]); click(9, C4 + 3); expect([st().at, trk().ins, st().len]).toEqual([[8], 2, 4]); click(17, C4 + 5); expect(st().len).toBe(8); });
  it('their ends are drawn, up to the next one', () => { drag([3.8, C4], [5.8, C4]); expect(text()).toBe('0:0/1 6:= 8:3/1 12:= 16:5/1 20:='); drag([5.8, C4], [30, C4]); expect(rollBlocks()[0].rows).toBe(8); drag([7.8, C4], [1, C4]); expect(rollBlocks()[0].rows).toBe(1); });
  it('a click just past a note is for the place it is at, a drag there for the end of the note', () => { click(4.1, C4); expect(text()).toBe('0:0/1 4:0/1 8:3/1 12:= 16:5/1 20:='); undo(); trk().set({ ins: 2 }); click(4.1, C4); expect(rollBlocks()[1].ins).toBe(2); undo(); drag([4.1, C4], [6.1, C4]); expect(text()).toBe('0:0/1 6:= 8:3/1 12:= 16:5/1 20:='); });
  it('all that are marked go along, as far as all have room for', () => { rollMark([0, 8]); drag([9, C4 + 3], [2, C4 + 3]); expect(text()).toBe(WAS); drag([9, C4 + 3], [9, C4 + 4]); expect(text()).toBe('0:1/1 4:= 8:4/1 12:= 16:5/1 20:='); expect(st().at).toEqual([0, 8]); });
  it('with Shift a copy goes, and they stay', () => { press([1, C4], { shift: true }); rollMove(p(25, C4 + 7), { ...NO, shift: true }); rollUp(); expect(text()).toBe(`${WAS} 24:7/1 28:=`); expect(st().at).toEqual([24]); });
  it('and one that is drawn back to where it was taken from is none: the notes there are marked', () => { const n = steps().length; drag([1, C4], [1, C4]); press([1, C4], { shift: true }); rollMove(p(25, C4), { ...NO, shift: true }); expect(st().at).toEqual([24]); rollMove(p(1, C4), { ...NO, shift: true }); rollUp(); expect([text(), st().at, steps().length]).toEqual([WAS, [0], n]); });
  it('with others marked it is the one that is pressed that is copied, or all of them when it is one of those', () => {
    const copy = (r: number, k: number, to: number) => { press([r, k], { shift: true }); rollMove(p(to, k), { ...NO, shift: true }); rollUp(); }; rollMark([8, 16]); copy(1, C4, 41); expect([text(), st().at]).toEqual([`${WAS} 40:0/1 44:=`, [40]]); undo(); rollMark([8, 16]); copy(9, C4 + 3, 41); expect([text(), st().at]).toEqual([`${WAS} 40:3/1 44:= 48:5/1 52:=`, [40, 48]]);
  });
  it('a click on a note’s end is a click on the note', () => { rollMark([0, 8, 16]); vi.mocked(trkDo).mockClear(); click(3.9, C4); expect([st().at, vi.mocked(trkDo).mock.calls.map(c => c[1].t)]).toEqual([[0], ['try']]); rollMark([]); click(11.9, C4 + 3); expect(st().at).toEqual([8]); });
  it('Shift or Ctrl and a click add to the marked ones and take away', () => { click(1, C4); click(9, C4 + 3, { shift: true }); expect(st().at).toEqual([0, 8]); click(17, C4 + 5, { ctrl: true }); expect(st().at).toEqual([0, 8, 16]); click(9, C4 + 3, { shift: true }); expect(st().at).toEqual([0, 16]); });
  it('a frame marks what it touches', () => { press([7, C4 + 6], { ctrl: true }); rollMove(p(30, C4 + 1), { ...NO, ctrl: true }); expect(st().frame).not.toBeNull(); rollUp(); expect([st().at, st().frame]).toEqual([[8, 16], null]); });
  it('the right button takes away, and where nothing is it has the menu', () => {
    click(1, C4, {}, 2); expect(text()).toBe('8:3/1 12:= 16:5/1 20:='); expect(rollMenu()).toBe(false);
    press([6, C4 + 3], {}, 2); rollMove(p(18, C4 + 3), NO); rollUp(); expect(text()).toBe('16:5/1 20:='); expect(rollMenu()).toBe(false);
    press([40, C4], {}, 2); rollUp(); expect(rollMenu()).toBe(true); expect(text()).toBe('16:5/1 20:=');
  });
});

describe('what is changed meanwhile stays', () => {
  it('one that is played after the last movement of the hand is not taken away by the step that follows', () => {
    click(8, C4); press([8.4, C4]); rollMove(p(12.4, C4), NO); played(0, C4 + 7); rollUp(); expect(text()).toBe('0:7/1 4:= 12:0/1 16:='); key('ArrowUp'); expect(text()).toBe('0:7/1 4:= 12:1/1 16:=');
    drag([12.4, C4 + 1], [16.4, C4 + 1]); expect(text()).toBe('0:7/1 4:= 16:1/1 20:=');
    // (nor by a copy that goes on)
    rollMark([16]); press([16.4, C4 + 1], { shift: true }); rollMove(p(24.4, C4 + 1), NO); played(4, C4 + 9); rollUp(); key('ArrowRight'); expect(text()).toBe('0:7/1 4:9/1 16:1/1 20:= 25:1/1 29:=');
  });
  beforeEach(() => { click(0, C4); rollMark([]); });
  it('a note that is played while another is drawn, which goes on, and Undo and Redo have each', () => {
    press([1, C4]); rollMove(p(3, C4), NO); played(40, C4 + 7); rollMove(p(5, C4), NO); rollMove(p(7, C4), NO); rollUp();
    expect(text()).toBe('6:0/1 10:= 40:7/1'); expect(steps()).toEqual(['Draw a note', 'Notes played', 'Move a note']); undo(); expect(text()).toBe('0:0/1 4:= 40:7/1'); redo(); expect(text()).toBe('6:0/1 10:= 40:7/1');
  });
  it('and it goes to no other pattern, when its own is first to be made and one was made for what is played', () => {
    // (a voice and the samples' channel that play the same pattern: the notes of the voice get one of their own)
    edit('x', s => ({ ...s, scenes: s.scenes.map((x, i) => (i ? { ...x, cells: [null, null, null, { pattern: 0, transpose: 0 }] } : x)) }));
    const rows = (i: number) => trk().song.patterns[i]?.rows.flatMap((r, k) => (r.note > 0 && r.note !== NOTE_OFF ? [`${k}:${r.note - C4}`] : [])).join(' ');
    for (const end of [false, true]) {
      const n = trk().song.patterns.length, from: [number, number] = [end ? 3.9 : 0.4, C4];
      press(from); rollMove(p(from[0] - (end ? 0.3 : 6), C4), NO); edit('Notes played', s => trkNewPatternIn(s, 1, 0), 'played'); editRow(n, 5, r => ({ ...r, note: C4 + 9, ins: 1 }), 'Notes played', 'played');
      rollMove(p(from[0] + 4, C4), NO); rollUp(); expect([rows(n), rows(n + 1), trk().song.scenes[0].cells[0]?.pattern, rows(0)]).toEqual(['5:9', end ? '0:0' : '4:0', n + 1, '0:0']);
      while (trk().past.length > 2) undo();
    }
  });
  it('and Escape puts back what was held alone, with no step for it', () => { press([1, C4]); rollMove(p(3, C4), NO); played(40, C4 + 7); rollMove(p(5, C4), NO); key('Escape'); expect(text()).toBe('0:0/1 4:= 40:7/1'); expect(steps()).toEqual(['Draw a note', 'Notes played']); });
  it('one that is drawn too', () => { press([20, C4]); played(40, C4 + 7); key('Escape'); expect(text()).toBe('0:0/1 4:= 40:7/1'); expect(steps()).toEqual(['Draw a note', 'Notes played']); });
  const off = (row: number) => editRow(rollHere().pattern, row, r => (r.note ? r : { ...r, note: NOTE_OFF }), 'Notes played', 'played');
  it('a note that is drawn to where one was played, or let go, takes the place there, until it goes on', () => {
    press([1, C4]); rollMove(p(3, C4), NO); played(12, C4 + 7); off(14); rollMove(p(15, C4), NO); expect([text(), st().at]).toEqual(['12:7/1 14:0/1 18:=', [14]]); rollMove(p(13, C4), NO); expect([text(), st().at]).toEqual(['12:0/1 14:= 16:=', [12]]);
    rollMove(p(25, C4), NO); rollUp(); expect([text(), st().at]).toEqual(['12:7/1 14:= 24:0/1 28:=', [24]]); key('ArrowRight'); expect(text()).toBe('12:7/1 14:= 25:0/1 29:=');
  });
  it('one that is played before what is pressed goes anywhere, also when that is put back', () => {
    rollMark([0]); key('ArrowRight'); press([2, C4]); played(40, C4 + 7); off(42); rollMove(p(9, C4), NO); rollMove(p(2, C4), NO); rollUp(); expect(text()).toBe('1:0/1 5:= 40:7/1 42:='); key('ArrowRight'); expect(text()).toBe('2:0/1 6:= 40:7/1 42:=');
    press([3, C4]); played(44, C4 + 5); off(46); rollMove(p(9, C4), NO); key('Escape'); drag([3, C4], [5, C4]); expect(text()).toBe('4:0/1 8:= 40:7/1 42:= 44:5/1 46:=');
  });
  it('and those of another voice, when both get their first pattern', () => {
    openTrkSong({ ...song(), scenes: song().scenes.map(s => ({ ...s, cells: [null, null, null, null] })) }); const first = trk().song, cells = () => trk().song.scenes[0].cells.slice(0, 2).map(c => c && trk().song.patterns[c.pattern].rows.flatMap((r, i) => (r.note ? [`${i}:${r.note === NOTE_OFF ? '=' : r.note - C4}`] : [])).join(' '));
    press([8, C4]); edit('Notes played', s => trkNewPatternIn(s, 0, 1), 'played'); editRow(3, 3, r => ({ ...r, note: C4 + 9, ins: 1 }), 'Notes played', 'played'); rollMove(p(20, C4), NO); rollUp();
    expect(cells()).toEqual(['8:0 20:=', '3:9']); undo(); expect(cells()).toEqual([null, null]); expect(trk().song).toBe(first); redo(); expect(cells()).toEqual(['8:0 20:=', '3:9']);
  });
  it('a scene’s length that was typed as the note was pressed', () => { press([1, C4]); scene(0, { rows: 32 }); rollMove(p(5, C4), NO); rollUp(); expect([trk().song.scenes[0].rows, text()]).toEqual([32, '4:0/1 8:=']); });
  it('a field that is left while a note is held does not end the step', () => { press([1, C4]); rollMove(p(3, C4), NO); editDone(); rollMove(p(5, C4), NO); rollUp(); expect(steps()).toEqual(['Draw a note', 'Move a note']); undo(); expect(text()).toBe('0:0/1 4:='); });
});

describe('notes go on from where they stood', () => {
  beforeEach(() => { click(0, C4); click(8, C4 + 3); rollMark([0]); });
  const go = (n: number, k: 'ArrowRight' | 'ArrowLeft' | 'ArrowUp', shift = false) => { for (let i = 0; i < n; i++) key(k, { shift }); };
  it('after Undo, and after a drag that Escape put back', () => {
    go(8, 'ArrowRight'); key('ArrowUp'); undo(); go(8, 'ArrowRight'); expect(text()).toBe('8:3/1 12:= 16:0/1 20:=');
    go(8, 'ArrowLeft'); press([9, C4]); rollMove(p(30, C4), NO); key('Escape'); expect(st().at).toEqual([8]); go(8, 'ArrowRight'); expect(text()).toBe('8:3/1 12:= 16:0/1 20:=');
  });
  it('not over another voice’s: marks are the channel’s they were made in', () => {
    pickVoice(1); click(0, C4 + 5); click(8, C4 + 5); rollMark([0, 8]); pickVoice(0); expect(st().at).toEqual([]); undo(); expect(st().at).toEqual([]); key('Delete'); expect(text()).toBe('0:0/1 4:= 8:3/1 12:=');
    pickVoice(1); expect(st().at).toEqual([]);
  });
  it('the length that was given comes back where there is room for it', () => { go(4, 'ArrowRight', true); go(4, 'ArrowRight'); expect(text()).toBe('4:0/1 8:3/1 12:='); go(12, 'ArrowRight'); expect(text()).toBe('8:3/1 12:= 16:0/1 24:='); });
  it('also one that is a part of a row', () => { editRow(0, 2, r => ({ ...r, cmd: CMD.cut, arg: 1 }), 'x'); key('ArrowRight', { shift: true }); expect(rollBlocks()[0].heard).toBe(4); undo(); undo(); edit('x', s => trkSetRows(s, 0, s.patterns[0].rows.map((r, i) => (i === 4 ? emptyRow() : i === 2 ? { ...r, cmd: CMD.cut, arg: 1 } : r)))); expect(Math.ceil(rollBlocks()[0].heard)).toBe(3); expect(rollBlocks()[0].heard).toBeLessThan(3); useRoll.setState({ at: [0, 8] }); key('ArrowRight', { shift: true }); expect(rollBlocks()[0].heard).toBe(4); go(1, 'ArrowRight'); expect(rollBlocks().map(b => [b.row, b.heard])).toEqual([[1, 4], [9, 5]]); });
  it('but a first step shorter is seen at once', () => { go(20, 'ArrowRight', true); expect(rollBlocks()[0].rows).toBe(8); key('ArrowLeft', { shift: true }); expect(rollBlocks()[0].rows).toBe(7); rollMark([8]); go(70, 'ArrowRight', true); expect(rollBlocks()[1].open).toBe(true); drag([63.9, C4 + 3], [59.9, C4 + 3]); expect([rollBlocks()[1].rows, rollBlocks()[1].open]).toEqual([52, false]); });
  it('shorter is seen also where the end cuts the note, and never makes it sound on there', () => {
    const shorter = () => key('ArrowLeft', { shift: true }), longer = () => key('ArrowRight', { shift: true }), last = () => { const b = rollBlocks()[rollBlocks().length - 1]; return [b.row, b.rows, b.open]; };
    useRoll.setState({ len: 8 }); click(50, C4); go(8, 'ArrowRight'); expect(last()).toEqual([58, 6, false]); shorter(); expect(last()).toEqual([58, 5, false]); undo(); expect(last()).toEqual([58, 6, false]);
    go(5, 'ArrowRight'); expect(last()).toEqual([63, 1, false]); shorter(); expect([last(), said()]).toEqual([[63, 1, false], 'No note is shorter than a row']);
    // (a step longer goes past the end, the one back is where it was, and what the end hides of it is there again further back)
    longer(); expect(last()).toEqual([63, 1, true]); longer(); expect([last(), said()]).toEqual([[63, 1, true], 'It sounds on past the end already']); shorter(); expect(last()).toEqual([63, 1, false]); go(8, 'ArrowLeft'); expect(last()).toEqual([55, 8, false]);
  });
  it('several are as much shorter, also one that the end cuts, which is seen when it goes back', () => {
    const all = () => rollBlocks().slice(-2).map(b => [b.row, b.rows, b.open]);
    click(40, C4); useRoll.setState({ len: 8 }); click(56, C4); rollMark([40, 56]); go(4, 'ArrowRight'); expect(all()).toEqual([[44, 4, false], [60, 4, false]]);
    key('ArrowLeft', { shift: true }); expect(all()).toEqual([[44, 3, false], [60, 4, false]]); go(4, 'ArrowLeft'); expect(all()).toEqual([[40, 3, false], [56, 7, false]]);
    // (the end of the first drawn out and back)
    go(4, 'ArrowRight'); press([46.9, C4]); rollMove(p(48.9, C4), NO); rollMove(p(46.9, C4), NO); expect(all()).toEqual([[44, 3, false], [60, 4, false]]); rollUp(); expect(all()).toEqual([[44, 3, false], [60, 4, false]]);
  });
  it('a copy that goes back over what it is a copy of leaves it', () => { rollMark([]); press([9, C4 + 3], { shift: true }); rollMove(p(13, C4 + 3), { ...NO, shift: true }); rollUp(); expect(st().at).toEqual([12]); go(4, 'ArrowLeft'); expect([text(), st().at]).toEqual(['0:0/1 4:= 8:3/1 12:=', [8]]); go(2, 'ArrowLeft'); expect(text()).toBe('0:0/1 4:= 6:3/1 8:3/1 12:='); });
  it('a mark further on than the scene comes to is none', () => { rollMark([8]); scene(0, { rows: 8 }); expect(st().at).toEqual([]); });
  it('commands with no room are said', () => { editRow(0, 8, r => ({ ...r, cmd: CMD.speed, arg: 6 }), 'x'); editRow(0, 0, r => ({ ...r, cmd: CMD.up, arg: 4 }), 'x'); drag([1, C4], [9, C4]); expect(said()).toBe('A note in place of one that was there. A command had no room there and is gone'); go(1, 'ArrowRight'); expect(said()).toBeUndefined(); go(1, 'ArrowLeft'); expect(said()).toMatch(/A command had no room there and is gone$/); });
  it('and when they stand where another one was, for as long as they do', () => {
    const one = 'A note in place of one that was there'; go(7, 'ArrowRight'); expect(said()).toBeUndefined(); go(1, 'ArrowRight'); expect(said()).toBe(one); go(1, 'ArrowUp'); expect(said()).toBeUndefined(); go(8, 'ArrowRight'); expect(said()).toBeUndefined();
    drag([17, C4 + 1], [9, C4 + 1]); expect(said()).toBe(one); drag([9, C4 + 1], [25, C4 + 1]); expect(said()).toBeUndefined();
    // (a copy, but not one that is put back on what it is a copy of)
    press([9, C4 + 3], { shift: true }); rollMove(p(25, C4 + 3), { ...NO, shift: true }); rollUp(); expect(said()).toBe(one); go(16, 'ArrowLeft'); expect([said(), st().at]).toEqual([undefined, [8]]);
  });
  it('a typed one too, when it is another note', () => { rollMark([]); goLine(8); rollType(C4 + 3); expect(said()).toBeUndefined(); goLine(8); rollType(C4 + 4); expect(said()).toBe('A note in place of one that was there'); });
});

/** the notes that begin in the scene: the row, the rows (… for one that sounds on past the end) and what is marked */
const seen = () => [rollBlocks().map(b => `${b.row}:${Math.ceil(b.heard - 1e-9)}${b.open ? '…' : ''}`).join(' '), st().at.join()];
const right = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowRight'); return seen(); }, left = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowLeft'); return seen(); };
const wider = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowRight', { shift: true }); return seen()[0]; }, less = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowLeft', { shift: true }); return seen()[0]; };

describe('a note that comes to where one like it is', () => {
  const four = (note = C4) => { for (const r of [0, 4, 8, 12]) click(r, note); };
  it('goes on from there by the keys, and what it went over is there again', () => {
    rollSize('rollGrid', 4); four(); expect([left(), left(), left()]).toEqual([['0:4 4:4 8:4', '8'], ['0:4 4:4 8:4', '4'], ['0:4 4:4 8:4', '0']]); expect(said()).toBe('A note in place of one that was there');
    expect([right(), right(), right(), right()]).toEqual([['0:4 4:4 8:4', '4'], ['0:4 4:4 8:4', '8'], ['0:4 4:4 8:4 12:4', '12'], ['0:4 4:4 8:4 16:4', '16']]);
    // (another note that has no room for a step does not make it forget)
    left(3); expect(seen()).toEqual(['0:4 4:4 8:4', '4']); rollMark([0]); left(); expect(said()).toBe('It is at the start already'); rollMark([4]); expect(right(2)).toEqual(['0:4 4:4 8:4 12:4', '12']);
  });
  it('and by drags, which are a step each, also as Escape puts one back', () => {
    four(); drag([12.4, C4], [8.4, C4]); drag([8.4, C4], [4.4, C4]); expect(seen()).toEqual(['0:4 4:4 8:4', '4']); press([4.4, C4]); rollMove(p(0.4, C4), NO); expect(seen()[1]).toBe('0'); key('Escape'); expect(seen()).toEqual(['0:4 4:4 8:4', '4']);
    drag([4.4, C4], [2.4, C4]); expect(seen()).toEqual(['0:2 2:2 4:4 8:4', '2']); drag([2.4, C4], [12.4, C4]); expect(seen()).toEqual(['0:4 4:4 8:4 12:4', '12']);
  });
  it('a sample too', () => { openTrkSong({ ...song(), samples: samples() }); pickVoice(3); rollSize('rollGrid', 4); for (const r of [0, 4, 8, 12]) click(r + 0.6, 0); const was = text(); expect([left(2)[1], text()]).toEqual(['4', '0:0/1 4:0/1 8:0/1']); right(2); expect([seen()[1], text()]).toEqual(['12', was]); });
  it('a copy that passes what it is a copy of, and ends elsewhere: Undo has back what was marked, and it goes on', () => {
    rollSize('rollGrid', 4); click(8, C4); click(20, C4 + 3); press([9, C4], { shift: true }); for (const x of [13, 9, 5, 1]) rollMove(p(x, C4), { ...NO, shift: true }); rollUp(); expect(seen()).toEqual(['0:4 8:4 20:4', '0']); undo(); expect(seen()).toEqual(['8:4 20:4', '20']);
    drag([9, C4], [13, C4], [17, C4]); expect(seen()).toEqual(['16:4 20:4', '16']);
  });
  it('a hand that shakes says nothing of what was there before', () => {
    rollSize('rollGrid', 4); click(4, C4); click(8, C4 + 2); left(); expect(said()).toBe('A note in place of one that was there'); undo(); press([9, C4 + 2]); rollMove(p(9.4, C4 + 2), NO); rollUp(); expect([seen(), said()]).toEqual([['4:4 8:4', '8'], undefined]);
    // (nor of a command that the end had no room for, when the end is let go where it was)
    openTrkSong(song()); click(0, C4); click(8, C4); editRow(0, 6, r => ({ ...r, cmd: CMD.cut, arg: 6 }), 'x'); drag([3.9, C4], [7.9, C4], [3.9, C4]); expect(said()).toBeUndefined();
  });
});

describe('a length that is asked for', () => {
  it('is that at every place, and the note sounds on only where it is more than there is room for', () => {
    rollSize('rollGrid', 4); useRoll.setState({ len: 16 }); click(48, C4); expect([right(), right()].map(x => x[0])).toEqual(['52:12', '56:8']); expect(wider()).toBe('56:8…');
    expect([left(), left(), left(), left()].map(x => x[0])).toEqual(['52:12…', '48:16…', '44:20', '40:20']); expect([right(), right(), right(), right()].map(x => x[0])).toEqual(['44:20', '48:16…', '52:12…', '56:8…']); expect(less()).toBe('56:8');
  });
  it('and a step back is as long as before, wherever the note was then', () => { rollSize('rollGrid', 4); click(8, C4); expect(less()).toBe('8:1'); expect(right()[0]).toBe('12:1'); expect([wider(), wider(), less(), less()]).toEqual(['12:4', '12:8', '12:4', '12:1']); expect(left()[0]).toBe('8:1'); });
  it('at the end one that was shorter ends there, a step more sounds on, and that also with a finer grid', () => {
    rollSize('rollGrid', 4); click(58, C4, { alt: true }); expect(right()[0]).toBe('62:2'); expect([less(), wider(), wider(), less(), less(), wider()]).toEqual(['62:1', '62:2', '62:2…', '62:2', '62:1', '62:2']);
    openTrkSong(song()); click(58, C4, { alt: true }); right(); less(); rollSize('rollGrid', 1); expect([wider(), wider(), wider()]).toEqual(['62:2', '62:2…', '62:2…']); expect(said()).toBe('It sounds on past the end already');
    // (a bar that the end cuts, a bar shorter, and then a beat longer at a time)
    openTrkSong(song()); rollSize('rollGrid', 16); useRoll.setState({ len: 16 }); click(48, C4); rollSize('rollGrid', 4); right(2); rollSize('rollGrid', 16); expect(less()).toBe('56:1'); rollSize('rollGrid', 4); expect([wider(), wider(), wider()]).toEqual(['56:4', '56:8', '56:8…']);
  });
  it('a sample that rings on past the end does so again', () => {
    openTrkSong({ ...song(), samples: samples() }); pickVoice(3); click(40, 0); click(62, 0); const was = text(); expect(was).toBe('40:0/1 62:0/1'); rollMark([40, 62]); expect([less(), text()]).toEqual(['40:4 62:2', '40:0/1 44:= 62:0/1']); wider(); expect(text()).toBe(was);
    // (and alone: shorter there, and as it was)
    rollMark([62]); expect([less(), text()]).toEqual(['40:5 62:1', '40:0/1 62:0/1 63:=']); wider(); expect(text()).toBe(was); wider(); expect([text(), said()]).toEqual([was, 'That is all there is of the sample']);
    right(); expect(text()).toBe('40:0/1 63:0/1'); expect(less()).toBe('40:5 63:1'); wider(); left(11); expect(text()).toBe('40:0/1 52:0/1');
    // (one that had no room before the end is as short as it is asked to be where it has more)
    rollMark([]); click(63, 0); rollMark([40, 63]); left(); less(); expect(text()).toBe('39:0/1 43:= 52:0/1 62:0/1'); less(3); expect(text()).toBe('39:0/1 40:= 52:0/1 62:0/1 63:=');
  });
});

describe('why a step is not taken', () => {
  beforeEach(() => { rollSize('rollGrid', 4); });
  const says = (k: string, o: Parameters<typeof key>[1] = {}) => { const was = text(); key(k, o); expect(text()).toBe(was); return said(); }, S = { shift: true };
  it('is said of one note', () => {
    click(0, C4); expect(says('ArrowLeft')).toBe('It is at the start already'); less(); expect(says('ArrowLeft', S)).toBe('No note is shorter than a row'); click(63, 96, { alt: true }); expect(says('ArrowRight')).toBe('It is in the last row already'); expect(says('ArrowUp')).toBe('B7 is the highest note');
    wider(); expect(says('ArrowRight', S)).toBe('It sounds on past the end already'); rollMark([0]); wider(20); expect(says('ArrowRight', S)).toBe('The next note begins there'); click(2, 1, { alt: true }); expect(says('ArrowDown')).toBe('C0 is the lowest note'); expect(says('ArrowDown', S)).toBe('C0 is the lowest note');
  });
  it('and of several', () => {
    click(0, C4); click(4, C4 + 1); rollMark([0, 4]); expect(says('ArrowLeft')).toBe('The first of them is at the start already'); wider(20); expect(seen()[0]).toBe('0:4 4:60…');
    rollMark([]); click(63, C4, { alt: true }); rollMark([4, 63]); expect(says('ArrowRight')).toBe('The last of them is in the last row already'); wider(20); expect(says('ArrowRight', S)).toBe('No room for them to be longer');
  });
  it('and of samples', () => {
    openTrkSong({ ...song(), samples: samples() }); pickVoice(3); click(0, 0); expect(says('ArrowUp')).toBe('There is no sample above it'); expect(says('ArrowRight', S)).toBe('That is all there is of the sample'); click(8, -2); expect(says('ArrowDown')).toBe('There is no sample below it');
    rollMark([0, 8]); expect(says('ArrowDown')).toBe('There is no sample below one of them'); expect(says('ArrowUp')).toBe('There is no sample above one of them');
  });
});

describe('a step that has no room', () => {
  beforeEach(() => { rollSize('rollGrid', 4); });
  const rowsOf = () => rollBlocks().map(b => b.row), long = () => rollBlocks().map(b => (b.open ? `${b.rows}…` : b.rows)), longer = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowRight', { shift: true }); return long(); }, shorter = (n = 1) => { for (let i = 0; i < n; i++) key('ArrowLeft', { shift: true }); return long(); };
  it('shorter than a row is a row, and the step back gives the length there was', () => { click(0, C4); expect([shorter(), shorter(3), longer(), longer()]).toEqual([[1], [1], [4], [8]]); rollSize('rollGrid', 16); expect([shorter(), longer(), longer()]).toEqual([[1], [8], [24]]); });
  it('nor is it lost past the next note or the end', () => {
    click(0, C4); click(8, C4 + 3); rollMark([0]); expect([longer(), longer(2), shorter(), longer(), shorter(2)].map(x => x[0])).toEqual([8, 8, 4, 8, 1]);
    rollMark([8]); rollSize('rollGrid', 16); expect([longer(3), longer(), longer(3), shorter(), shorter()].map(x => x[1])).toEqual([52, '56…', '56…', 52, 36]);
    // (with another grid what is seen is gone on from)
    longer(2); rollSize('rollGrid', 1); expect([shorter(), shorter()].map(x => x[1])).toEqual(['55', '54'].map(Number));
  });
  it('of several each has its own again, however far they went', () => {
    for (const r of [0, 8, 32]) click(r, C4 + r); rollMark([]); drag([35.8, C4 + 32], [43.8, C4 + 32]); rollMark([0, 8, 32]); const was = long(); expect(was).toEqual([4, 4, 12]);
    expect(longer(6)).toEqual([8, 24, '32…']); expect(shorter(6)).toEqual(was); expect(shorter(3)).toEqual([1, 1, 1]); expect(longer(3)).toEqual(was); expect([steps().at(-1), trk().past.length]).toEqual(['Lengthen 3 notes', steps().length]);
  });
  it('an end that is held goes on from what is seen of it, and the others from what they had', () => {
    for (const r of [0, 8, 32]) click(r, C4 + r); rollMark([0, 8, 32]); expect(longer(4)).toEqual([8, 20, 20]); drag([51.8, C4 + 32], [47.8, C4 + 32]); expect(long()).toEqual([8, 16, 16]); drag([7.8, C4], [3.8, C4]); expect(long()).toEqual([4, 12, 12]);
  });
  it('to the side it is not taken, and why is said; but from beside the grid it is a step to its first or last line', () => {
    click(60, C4); key('ArrowRight'); expect([rowsOf(), said()]).toEqual([[60], 'No room for a step of 1 beat to the right: a finer grid has shorter ones']); key('ArrowLeft'); expect([rowsOf(), said()]).toEqual([[56], undefined]);
    rollMark([]); click(1, C4, { alt: true }); key('ArrowLeft'); expect(rowsOf()).toEqual([0, 56]); key('ArrowLeft'); expect([rowsOf(), said()]).toEqual([[0, 56], 'It is at the start already']);
    rollMark([]); click(6, C4, { alt: true }); rollMark([0, 6]); key('ArrowLeft'); expect(rowsOf()).toEqual([0, 6, 56]); rollMark([0]); rollErase(); rollMark([]); click(2, C4, { alt: true }); rollMark([2, 6]); key('ArrowLeft'); expect(rowsOf()).toEqual([0, 4, 56]);
    scene(0, { rows: 63 }); rollMark([56]); key('ArrowRight'); expect(rowsOf()).toEqual([0, 4, 60]); undo(); scene(0, { rows: 62 }); rollMark([4]); rollNudge({ by: 55 }); key('ArrowRight'); expect(rowsOf()).toEqual([0, 56, 60]);
  });
  it('drawn with the mouse, where only the first has room they stay, and are not put beside the grid', () => {
    click(0, C4); click(62, C4, { alt: true }); rollMark([0, 62]); drag([62.4, C4], [71.1, C4]); expect(rowsOf()).toEqual([0, 62]); rollMark([]); drag([0.4, C4], [2.4, C4]); rollMark([0, 62]); drag([0.4, C4], [9.4, C4]); expect(rowsOf()).toEqual([0, 62]); rollMark([0]); rollErase(); click(2, C4, { alt: true }); rollMark([2, 62]); drag([62.4, C4], [51, C4]); expect(rowsOf()).toEqual([0, 60]);
  });
  it('drawn with the mouse they stop on the last line that all have room for', () => {
    for (const r of [48, 52, 56, 60]) click(r, C4); rollMark([48, 52, 56, 60]); drag([49, C4], [53, C4]); expect(rowsOf()).toEqual([48, 52, 56, 60]); drag([57, C4], [30, C4]); expect(rowsOf()).toEqual([20, 24, 28, 32]); drag([21, C4], [63, C4]); expect(rowsOf()).toEqual([48, 52, 56, 60]);
    rollMark([]); drag([61, C4], [63.4, C4]); expect(rowsOf()).toEqual([48, 52, 56, 60]); press([49, C4], { shift: true }); rollMove(p(80, C4), { ...NO, shift: true }); rollUp(); expect([rowsOf(), st().at]).toEqual([[48, 52, 56, 60], [60]]);
    click(61, C4); press([61, C4]); rollMove(p(80, C4), { ...NO, alt: true }); rollUp(); expect(rowsOf()).toEqual([48, 52, 56, 63]);
  });
  it('higher and lower it is all of an octave or nothing, and the last note there is is said', () => {
    click(0, n('A-7')); key('ArrowUp', { shift: true }); expect([rollBlocks()[0].note, said()]).toEqual([n('A-7'), 'B7 is the highest note']); key('ArrowUp'); key('ArrowUp'); expect([rollBlocks()[0].note, said()]).toEqual([n('B-7'), undefined]); key('ArrowUp'); expect(said()).toBe('B7 is the highest note');
    scene(0, { cells: [{ pattern: 0, transpose: 24 }, null, null, null] }); rollMark([]); click(8, n('D-2')); rollMark([8]); key('ArrowDown', { shift: true }); expect([rollBlocks()[1].note, said()]).toEqual([n('D-0'), 'C2 is the lowest note here: the scene plays this pattern 24 semitones higher']);
  });
  it('longer or shorter it is said too, where that is not plain to see', () => {
    click(0, C4); click(8, C4 + 3); rollMark([0]); longer(); expect(said()).toBeUndefined(); longer(); expect(said()).toBe('The next note begins there'); shorter(3); expect(said()).toBe('No note is shorter than a row'); rollMark([8]); rollSize('rollGrid', 16); longer(6); expect(said()).toBe('It sounds on past the end already'); rollMark([0, 8]); longer(2); expect(said()).toBe('No room for them to be longer');
  });
});

describe('a note at the end', () => {
  const last = () => { const b = rollBlocks().at(-1)!; return [b.row, b.rows, b.open]; };
  it('that was made longer before it came there ends there, and one that was drawn out past it sounds on', () => {
    click(8, C4); for (let i = 0; i < 3; i++) key('ArrowRight', { shift: true }); expect(last()).toEqual([8, 7, false]); drag([9, C4], [61, C4]); expect(last()).toEqual([60, 4, false]); drag([61, C4], [41, C4]); expect(last()).toEqual([40, 7, false]);
    drag([46.8, C4], [70, C4]); expect(last()).toEqual([40, 24, true]); drag([41, C4], [51, C4]); expect(last()).toEqual([50, 14, true]); drag([51, C4], [31, C4]); expect(last()).toEqual([30, 24, false]); key('ArrowUp'); key('ArrowRight', { shift: true }); expect(last()).toEqual([30, 25, false]);
  });
  it('that has one row hidden there is opened, and one that sounds on does so at another pitch', () => {
    click(56, C4); rollNudge({ by: 5 }); expect(last()).toEqual([61, 3, false]); drag([63.8, C4], [70, C4]); expect(last()).toEqual([61, 3, true]); key('ArrowUp'); expect(last()).toEqual([61, 3, true]); key('ArrowRight', { shift: true }); expect(last()).toEqual([61, 3, true]);
  });
  it('drawn back a little ends there, and further back sooner', () => {
    rollSize('rollGrid', 4); drag([48, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); expect(last()).toEqual([48, 16, true]); drag([63.9, C4], [63.4, C4]); expect(last()).toEqual([48, 16, true]); drag([63.9, C4], [62.5, C4]); expect(last()).toEqual([48, 16, false]);
    drag([63.9, C4], [70, C4]); drag([63.9, C4], [59, C4]); expect(last()).toEqual([48, 12, false]); drag([59.9, C4], [70, C4]); drag([63.9, C4], [59, C4], [63.9, C4]); expect(last()).toEqual([48, 16, false]);
  });
});

describe('the tools', () => {
  it('Paint puts a note on every line of the grid, of the pitch that was pressed', () => { rollSize('rollGrid', 4); setTool('paint'); drag([0.5, C4], [6, C4 + 9], [13, C4 - 5]); expect(text()).toBe('0:0/1 4:0/1 8:0/1 12:0/1 16:='); expect(steps()).toEqual(['Paint notes']); });
  it('Split cuts a note in two', () => { drag([0, C4], [15.9, C4]); setTool('split'); click(7.2, C4); expect(text()).toBe('0:0/1 7:0/1 16:='); expect(st().at).toEqual([0, 7]); });
  it('Erase takes away all it goes over, also when the hand is quick', () => { for (const r of [0, 4, 8, 12]) click(r, C4); setTool('erase'); drag([0.5, C4], [15.5, C4]); expect(text()).toBe(''); undo(); expect(rollBlocks()).toHaveLength(4); });
  it('Select goes to another voice’s note, and draws a frame where none is', () => { click(0, C4); pickVoice(1); setTool('select'); click(1, C4); expect([trk().cursor.ch, st().at]).toEqual([0, [0]]); });
  it('Escape has Draw again, and nothing marked; with Select what is marked goes first', () => {
    const esc = () => [key('Escape'), st().at, st().tool]; click(0, C4); for (const t of ['erase', 'paint', 'split'] as const) { rollMark([0]); setTool(t); expect(esc()).toEqual([true, [], 'draw']); }
    rollMark([0]); setTool('select'); expect([esc(), esc(), esc()]).toEqual([[true, [], 'select'], [true, [], 'draw'], [false, [], 'draw']]); rollMark([0]); expect(esc()).toEqual([true, [], 'draw']); goLine(0); rollType(C4 + 1); expect(said()).toBeDefined(); expect([key('Escape'), said(), key('Escape')]).toEqual([true, undefined, false]);
  });
});

describe('Quantize', () => {
  const beside = () => { for (const r of [1, 7, 12]) { useRoll.setState({ len: 3, at: [] }); click(r, C4 + r); } rollMark([]); };
  it('puts all the notes on the nearest lines, as long as they were', () => { beside(); rollQuantize(4); expect(text()).toBe('0:1/1 3:= 8:7/1 11:= 12:12/1 15:='); expect(st().said?.text).toBe('2 notes put on the beat'); expect(steps().at(-1)).toBe('Quantize to the beat'); undo(); expect(text()).toBe('1:1/1 4:= 7:7/1 10:= 12:12/1 15:='); });
  it('one that is marked stays marked', () => { beside(); rollMark([7]); rollQuantize(4); expect(st().at).toEqual([8]); beside(); rollMark([]); rollQuantize(4); expect(st().at).toEqual([]); });
  it('or those that are marked, when there are two or more', () => { beside(); rollMark([7, 12]); rollQuantize(4); expect(text()).toBe('1:1/1 4:= 8:7/1 11:= 12:12/1 15:='); expect(st().at).toEqual([8, 12]); });
  it('the grid it had is the one of Ctrl+Q', () => { beside(); rollQuantize(4); undo(); key('q', { ctrl: true }); expect(rollBlocks().map(b => b.row)).toEqual([0, 8, 12]); });
  it('says it when all stand right, and what the next one would do', () => { useRoll.setState({ len: 2 }); click(2, C4); click(6, C4); rollMark([]); rollQuantize(2); expect(st().said?.text).toBe('All notes are on ½ beat already. Beat would move 2'); st().said!.acts[0].run(); expect(rollBlocks().map(b => b.row)).toEqual([0, 4]); });
  it('and when it is the end that is in the way', () => {
    useRoll.setState({ len: 1 }); click(63, C4); rollMark([]); rollQuantize(4); expect(said()).toBe('A note stays beside the beat: the pattern ends before the next line'); click(1, C4); rollMark([]); rollQuantize(4); expect(said()).toBe('1 note put on the beat. 1 stayed: the pattern ends before the next line');
    scene(0, { rows: 32 }); edit('x', s => trkSetRows(s, 0, s.patterns[0].rows.map(emptyRow))); click(31, C4); rollMark([]); rollQuantize(4); expect(said()).toMatch(/: the scene ends before the next line$/);
  });
  it('notes that are only further on than the scene comes to are none', () => { click(40, C4); scene(0, { rows: 32 }); rollMark([]); rollQuantize(); expect(said()).toBe('Voice 1 has no notes to put on the beat'); });
  it('says which stay, as another note has their line', () => { useRoll.setState({ len: 1 }); click(0, C4); click(1, C4 + 1); rollMark([]); rollQuantize(4); expect(st().said?.text).toMatch(/^A note stays beside the beat/); });
  it('shows where they would go, and changes nothing', () => { beside(); const was = trk().song; rollAhead(4); expect(st().ahead?.map(b => b.row)).toEqual([0, 8]); expect(trk().song).toBe(was); rollAhead(null); expect(st().ahead).toBeNull(); });
  it('what is said goes by itself after a while, not what offers something to press', () => {
    vi.useFakeTimers();
    try {
      rollQuantize(); expect(st().said).not.toBeNull(); vi.advanceTimersByTime(7000); expect(st().said).not.toBeNull(); rollQuantize(); vi.advanceTimersByTime(7000); expect(st().said).not.toBeNull(); vi.advanceTimersByTime(1500); expect(st().said).toBeNull();
      useRoll.setState({ len: 2 }); click(2, C4); click(6, C4); rollMark([]); rollQuantize(2); expect(st().said?.acts).toHaveLength(1); vi.advanceTimersByTime(60_000); expect(st().said?.acts).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
  it('with no notes it says so', () => { rollQuantize(); expect(st().said?.text).toBe('Voice 1 has no notes to put on the beat'); });
});

describe('the keys', () => {
  beforeEach(() => { click(0, C4); click(8, C4 + 3); rollMark([0]); });
  it('move, transpose and lengthen what is marked, and each kind is undone at once', () => {
    for (let i = 0; i < 3; i++) key('ArrowRight'); expect(rollBlocks()[0].row).toBe(3); expect(steps()).toHaveLength(3); key('ArrowUp'); key('ArrowUp', { shift: true }); expect(rollBlocks()[0].note).toBe(C4 + 13); expect(steps()).toHaveLength(4);
    key('ArrowRight', { shift: true }); expect(rollBlocks()[0].rows).toBe(5); undo(); undo(); expect([rollBlocks()[0].note, st().at]).toEqual([C4, [3]]); undo(); expect([rollBlocks()[0].row, st().at]).toEqual([0, [0]]);
  });
  it('move over another note and back without a trace', () => { const was = text(); for (let i = 0; i < 9; i++) key('ArrowRight'); expect(rollBlocks().map(b => b.row)).toEqual([8, 9]); for (let i = 0; i < 9; i++) key('ArrowLeft'); expect(text()).toBe(was); });
  it('Delete takes away, Ctrl+A marks all', () => { key('a', { ctrl: true }); expect(st().at).toEqual([0, 8]); key('Delete'); expect([text(), st().at]).toEqual(['', []]); });
  it('the line goes to the last line of the grid, and no further', () => { rollMark([]); rollSize('rollGrid', 4); goLine(55); for (let i = 0; i < 5; i++) key('ArrowRight'); expect(trk().cursor.row).toBe(60); goLine(62); key('ArrowRight'); expect(trk().cursor.row).toBe(62); });
  it('with nothing marked the arrows move the line, and Shift the length of the next note', () => { rollMark([]); goLine(0); key('ArrowRight'); expect(trk().cursor.row).toBe(1); rollSize('rollGrid', 4); key('ArrowRight'); expect(trk().cursor.row).toBe(4); key('ArrowLeft'); key('ArrowLeft'); expect(trk().cursor.row).toBe(0); key('ArrowRight', { shift: true }); expect(st().len).toBe(6); });
  it('Tab goes to the next voice, where nothing is marked', () => { key('Tab'); expect([trk().cursor.ch, st().at]).toEqual([1, []]); key('Tab', { shift: true }); expect(trk().cursor.ch).toBe(0); });
  it('while a note is held they wait, but for Space', () => { press([1, C4]); expect([key('Delete'), key(' ')]).toEqual([true, false]); expect(rollBlocks()).toHaveLength(2); rollUp(); });
  it('Enter has the commands of the note', () => { rollMark([8]); expect(key('Enter')).toBe(true); });
});

describe('what is copied', () => {
  beforeEach(() => { useRoll.setState({ len: 2 }); click(4, C4); click(6, C4 + 3); rollMarkAll(); });
  it('is put in at the line, which goes on in the same time', () => { rollCopy(); goLine(16); rollPaste(); expect(rollBlocks().map(b => b.row)).toEqual([4, 6, 16, 18]); expect([st().at, trk().cursor.row]).toEqual([[16, 18], 20]); rollPaste(); expect(rollBlocks().map(b => b.row)).toEqual([4, 6, 16, 18, 20, 22]); });
  it('once more after itself, the marked ones being the new', () => { rollDuplicate(); expect([rollBlocks().map(b => b.row), st().at]).toEqual([[4, 6, 8, 10], [8, 10]]); rollDuplicate(); expect(st().at).toEqual([12, 14]); expect(steps().at(-1)).toBe('Duplicate 2 notes'); });
  it('not past the pattern’s end: nothing is done, and it is said', () => { rollNudge({ by: 55 }); const was = trk().song; rollDuplicate(); expect(trk().song).toBe(was); expect(st().said?.text).toMatch(/^No room for a copy/); });
  it('put where the same notes are already changes nothing, but it is those that are marked and gone on from', () => {
    rollCopy(); goLine(16); rollPaste(); rollMark([]); const n = steps().length; goLine(16); rollPaste(); expect([st().at, st().said, steps().length]).toEqual([[16, 18], null, n]);
    rollMark([4, 6]); goLine(8); rollDuplicate(); rollMark([4, 6]); rollDuplicate(); expect(st().at).toEqual([8, 10]); rollDuplicate(); expect(st().at).toEqual([12, 14]); expect(rollBlocks().map(b => b.row)).toEqual([4, 6, 8, 10, 12, 14, 16, 18]);
  });
  it('what had to go for it is said, and what found no room', () => {
    rollCopy(); goLine(6); rollPaste(); expect([text(), said()]).toEqual(['4:0/1 6:0/1 8:3/1 10:=', '2 notes in place of one that was there']); goLine(62); rollPaste(); expect(said()).toBe("1 of 2 notes had no room before the pattern's end");
    scene(0, { rows: 32 }); goLine(30); rollPaste(); expect(said()).toBe("1 of 2 notes had no room before the scene's end"); rollMark([30]); rollDuplicate(); expect(said()).toMatch(/^No room for a copy: .*scene/);
  });
  it('sounds as high in a scene where the pattern is moved', () => { rollCopy(); scene(1, { cells: [{ pattern: 1, transpose: 12 }, null, null, null] }); goScene(1); goLine(0); rollPaste(); expect(text()).toBe('0:-12/1 2:-9/1 4:='); expect(heardIn(trk().song, 1)[0].map(x => x.note)).toEqual([C4, C4 + 3]); });
  it('can be put into the rows of Edit, where the cursor is', () => {
    rollCopy(); expect(isCopied(useTrkEdit.getState())).toBe(true); setPref('view', 'edit'); goLine(16); pasteHere(); expect(text()).toBe('4:0/1 6:3/1 8:= 16:0/1 18:3/1 20:='); expect(trk().cursor.row).toBe(20);
    const toast = vi.spyOn(trkUi, 'toast'); goLine(17); pasteHere(); expect(toast).toHaveBeenCalledWith('2 notes in place of one that was there', 'info'); toast.mockRestore();
  });
  const rows = (from: number, to: number, ch = 0, toCh = ch) => { trk().set({ mark: { ch0: ch, ch1: toCh, row0: from, row1: to }, cursor: { ...trk().cursor, ch, row: from } }); copyMarked(); trk().set({ mark: null }); };
  it('from the rows of Edit it stands in the bar as it stood, with the instrument that was named before', () => {
    edit('x', s => trkSetRows(s, 0, s.patterns[0].rows.map((r: TrkRow, i) => (i === 0 ? { ...r, note: C4 + 9, ins: 2 } : i === 4 || i === 6 ? { ...r, ins: 0 } : r)))); setPref('view', 'edit'); rows(2, 9); expect(useTrkEdit.getState().named).toBe(2);
    setPref('view', 'roll'); goLine(16); rollPaste(); expect(rollBlocks().slice(3).map(b => [b.row, b.note, b.ins])).toEqual([[18, C4, 2], [20, C4 + 3, 2]]); expect(trk().cursor.row).toBe(24);
  });
  it('and of several channels the first one’s, which is said', () => { rows(0, 15, 0, 1); goLine(16); rollPaste(); expect(said()).toBe('Only the first of the 2 channels that are copied is put here'); expect(rollBlocks().map(b => b.row)).toEqual([4, 6, 20, 22]); });
  it('where nothing of it has room nothing is done, and it is said', () => {
    rows(0, 15); click(61, C4); const was = trk().song; goLine(60); rollPaste(); expect([trk().song, said()]).toEqual([was, "None of the 2 notes has room before the pattern's end"]); rollMark([4]); rollCopy(); goLine(60); rollPaste(); expect(said()).toBeUndefined();
  });
  it('at another pitch where the scene moves the pattern too far for its own, which is said', () => {
    openTrkSong(song()); click(0, n('D-1')); click(4, C4); rollMarkAll(); rollCopy(); scene(1, { cells: [{ pattern: 1, transpose: 24 }, null, null, null] }); goScene(1); goLine(0); rollPaste(); expect(heardIn(trk().song, 1)[0].map(x => x.note)).toEqual([n('C-2'), C4 + 10]);
    expect(said()).toBe('They sound 10 semitones higher than what was copied: the scene plays this pattern 24 semitones higher'); rollMark([4]); rollCopy(); goLine(8); rollPaste(); expect(said()).toBeUndefined();
  });
  it('nothing is copied: a word of what to do', () => { const toast = vi.spyOn(trkUi, 'toast'); rollMark([]); expect(rollCopy()).toBe(false); expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Mark notes first/), 'info'); toast.mockRestore(); });
});

describe('what is marked', () => {
  it('another scene or voice has nothing marked, and a hand that holds lets go', () => { click(0, C4); press([1, C4]); goScene(1); expect([st().at, st().held]).toEqual([[], false]); goScene(0); expect(st().at).toEqual([]); });
  it('and what is seen of the keys stays in a copy of the pattern, and with the pattern of a first note, back and forth', () => {
    const { shown } = st(); click(0, C4); click(8, C4); rollMark([0, 8]); edit('Make a pattern its own', s => trkUniquePattern({ ...s, scenes: s.scenes.map(x => ({ ...x, cells: [{ pattern: 0, transpose: 0 }, null, null, null] })) }, 0, 0)); expect([rollHere().pattern, st().at, st().shown]).toEqual([2, [0, 8], shown]);
    pickVoice(1); const now = st().shown; edit('Notes played', s => trkNewPatternIn(s, 0, 1), 'played'); played(3, C4); undo(); expect(rollHere().pattern).toBe(-1); redo(); expect([rollHere().pattern, st().shown]).toEqual([3, now]);
    // (but a pattern with notes that is chosen is another one, also where there was none)
    undo(); edit('Choose', s => trkAssignPattern(s, 0, 1, 0)); expect([st().shown, st().at]).toEqual([now + 1, []]); edit('Choose', s => trkAssignPattern(s, 0, 1, 1)); expect(st().shown).toBe(now + 2); edit('Take out', s => trkAssignPattern(s, 0, 1, null)); expect(st().shown).toBe(now + 2);
  });
  it('is joined, filled, or given a sound', () => { useRoll.setState({ len: 2 }); click(0, C4); click(4, C4 + 2); click(8, C4 + 4); rollMark([0, 4]); rollFill(); expect(rollBlocks().map(b => b.rows)).toEqual([4, 4, 2]); rollJoin(); expect([rollBlocks().map(b => [b.row, b.rows]), st().at]).toEqual([[[0, 8], [8, 2]], [0]]); rollInstrument(2); expect(rollBlocks().map(b => b.ins)).toEqual([2, 1]); });
  it('joined where others stand between them, it is said', () => { useRoll.setState({ len: 2 }); for (const r of [0, 4, 8]) click(r, C4 + r); rollMark([0, 8]); rollJoin(); expect(said()).toBe('Nothing was joined: there are notes between them that are not marked'); });
  it('the songs that were opened are counted, for the box that says where to begin', () => { const was = st().opened; goScene(1); pickVoice(1); expect(st().opened).toBe(was); openTrkSong(song()); expect(st().opened).toBe(was + 1); });
  it('an edit made elsewhere keeps what still is a note', () => { click(0, C4); click(8, C4); rollMark([0, 8]); edit('x', s => ({ ...s, patterns: s.patterns.map((x, i) => (i ? x : { ...x, rows: x.rows.map((r, k) => (k === 0 ? emptyRow() : r)) })) })); expect(st().at).toEqual([8]); });
});

describe('notes from the note keys', () => {
  it('are drawn at the line, which goes on', () => { rollType(C4); rollType(C4 + 2); expect(text()).toBe('0:0/1 4:2/1 8:='); expect([trk().cursor.row, st().at]).toEqual([8, []]); expect(steps()).toEqual(['Write a note', 'Write a note']); });
  it('a new song has the first length again', () => { stepLen(1); expect(st().len).toBe(6); openTrkSong(song()); expect([st().len, st().hit]).toEqual([0, 0]); });
  it('the lengths of the next one are parts of the beat, beats and bars, whatever the beat is', () => {
    expect(nextLengths(4, 16)).toEqual([1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128]); expect(nextLengths(3, 12)).toEqual([1, 2, 3, 6, 9, 12, 18, 24, 36, 48, 72, 96]); expect(nextLengths(6, 24).slice(0, 9)).toEqual([1, 2, 3, 4, 6, 9, 12, 18, 24]); expect(nextLengths(5, 10).slice(0, 8)).toEqual([1, 2, 3, 4, 5, 10, 15, 20]);
    edit('x', s => ({ ...s, beat: 5, bar: 10 })); stepLen(1); expect(st().len).toBe(10); stepLen(-1); stepLen(-1); expect(st().len).toBe(4); stepLen(1); expect(st().len).toBe(5);
  });
  it('one that is drawn out past the end makes the next as long as to there', () => { drag([60, C4], [75, C4]); expect(st().len).toBe(4); click(20, C4); expect(rollBlocks()[0].rows).toBe(4); });
  it('go round at the scene’s end', () => { goLine(62); rollType(C4); expect(trk().cursor.row).toBe(2); });
  it('one that cannot be written there is not, and it is said; nor is one that is clicked or painted', () => {
    scene(0, { cells: [{ pattern: 0, transpose: 24 }, null, null, null] }); const was = trk().song, why = 'C1 cannot be written here: the scene plays this pattern 24 semitones higher', low = n('C-1');
    goLine(8); rollType(low); expect([said(), trk().cursor.row]).toEqual([why, 8]); key('Escape'); click(4, low); expect(said()).toBe(why); setTool('paint'); drag([4, low], [12, low]); expect([said(), trk().song, st().held]).toEqual([why, was, false]);
  });
  it('go round in the rows that are played, and not from outside of them', () => { setRange(0, { from: 8, to: 16 }); goLine(12); rollType(C4); expect(trk().cursor.row).toBe(8); goLine(4); rollType(C4); rollType(C4); expect(trk().cursor.row).toBe(12); setRange(0, null); goLine(12); rollType(C4); expect(trk().cursor.row).toBe(16); });
  it('not with recording off', () => { trk().set({ record: false }); rollType(C4); expect(text()).toBe(''); });
  it('Backspace takes the last one back, and 1 ends the one that sounds at the line', () => { rollType(C4); rollType(C4 + 2); key('Backspace'); expect([text(), trk().cursor.row]).toEqual(['0:0/1 4:=', 4]); goLine(2); key('1', { code: 'Digit1' }); expect(text()).toBe('0:0/1 2:='); });
  it('1 also ends a note from the scene before, and one that sounds on from the pattern’s round before', () => {
    drag([60, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); goScene(1); goLine(3); key('1', { code: 'Digit1' }); expect(text()).toBe('3:='); undo();
    scene(1, { rows: 64 }); edit('x', s => trkSetRows(s, 1, s.patterns[1].rows.map((r, i) => (i === 30 ? { ...r, note: C4, ins: 1 } : r)))); goLine(34); key('1', { code: 'Digit1' }); expect(text()).toBe('2:= 30:0/1');
  });
  it('the next length is chosen by steps', () => { stepLen(1); expect(st().len).toBe(6); stepLen(-1); stepLen(-1); expect(st().len).toBe(3); for (let i = 0; i < 9; i++) stepLen(-1); expect(st().len).toBe(1); });
});

describe('notes that are played as the scene goes round', () => {
  beforeEach(() => { trackerSeen(true); useTrkNow.setState({ mode: 'song', scene: 0, loop: true }); vi.mocked(trkDo).mockClear(); });
  afterEach(() => { handOff('k'); trackerSeen(false); useTrkNow.setState({ mode: 'stop' }); });
  const cell = (ch: number) => trk().song.scenes[0].cells[ch];
  it('are the player’s to write, in the row they are nearest to; a voice with no pattern gets one with the first', () => {
    pickVoice(1); handOn('k', C4); expect(cell(1)).toEqual({ pattern: 2, transpose: 0 }); expect(steps()).toEqual(['Notes played']);
    expect(vi.mocked(trkDo).mock.lastCall).toEqual([trk().song, { t: 'on', ch: 1, note: C4, ins: 1, write: true }]); undo(); expect(cell(1)).toBeNull();
  });
  it('with that nothing else is shown than was, and the scene that comes next gets none for a note of the last row before it', () => {
    const { shown } = st(); pickVoice(1); expect(st().shown).toBe(shown + 1); handOn('k', C4); expect(st().shown).toBe(shown + 1); handOff('k');
    useTrkNow.setState({ mode: 'song', scene: 1, row: 0, count: 5, rowFrames: 6, places: [{ pattern: 0, row: 63 }, { pattern: 2, row: 63 }, null, null] }); handOn('k', C4); expect(trk().song.scenes[1].cells[1]).toBeNull(); handOff('k');
    useTrkNow.setState({ count: 2 }); handOn('k', C4); expect(trk().song.scenes[1].cells[1]).toEqual({ pattern: 3, transpose: 0 });
  });
  it('nor is one made when a song that ends is over, though its last notes still sound', () => {
    pickVoice(1); useTrkNow.setState({ loop: false, ended: true, row: 1, count: 0, places: [] }); handOn('k', C4); expect([cell(1), steps()]).toEqual([null, []]); handOff('k');
    // (the player has read the last row, and it sounds: a note is for it)
    useTrkNow.setState({ row: 0 }); handOn('k', C4); expect(cell(1)).toEqual({ pattern: 2, transpose: 0 }); useTrkNow.setState({ ended: false });
  });
  it('a voice that has one keeps it, and with recording off nothing is written', () => { handOn('k', C4); expect(steps()).toEqual([]); handOff('k'); pickVoice(1); trk().set({ record: false }); handOn('k', C4); expect(cell(1)).toBeNull(); });
  it('a note from the scene before is let go where it was, as this one begins', () => { goScene(1); drag([28, C4], [31.9, C4]); drag([31.9, C4], [40, C4]); goScene(0); pickVoice(0); edit('x', s => ({ ...s, scenes: s.scenes.map((x, i) => (i ? x : { ...x, cells: [null, null, null, null] })) })); useTrkNow.setState({ mode: 'song', scene: 0 }); const n = steps().length; handOn('k', C4); expect(text()).toBe('0:='); expect(steps()).toHaveLength(n + 1); });
});

describe('the samples’ channel', () => {
  const kit = () => { openTrkSong({ ...trk().song, samples: samples() }); pickVoice(3); };
  it('nothing is written with no samples in the song', () => { openTrkSong(song()); pickVoice(3); rollType(C4); expect(rollHere().pattern).toBe(-1); });
  it('one put on another takes its place, and that is said', () => { kit(); click(0, 0); click(0, -1); expect([text(), said()]).toEqual(['0:0/2', 'Samples are played one at a time: Snare took the place of Kick']); });
  it('painted, those that are there and the scene does not come to are not counted', () => { kit(); click(4, 0); click(40, 0); scene(0, { rows: 32 }); rollMark([]); rollSize('rollGrid', 4); setTool('paint'); drag([0, -1], [90, -1]); expect(said()).toBe('Samples are played one at a time, so the one that was there stays'); });
  it('goes to another sample and gets another length in the same go, and back', () => { kit(); trk().set({ song: { ...trk().song, samples: trk().song.samples.map((x, i) => (i ? { ...x, loop: 0 } : x)) } }); click(0, 0); click(8, 0); rollMark([0, 8]); const was = text(); key('ArrowDown'); expect(text()).toMatch(/^0:0\/2 .*8:0\/2 /); key('ArrowUp'); expect(text()).toBe(was); });
  it('painted over a beat, those that are there stay', () => { kit(); click(4, 0); rollMark([]); rollSize('rollGrid', 4); setTool('paint'); drag([0.5, -2], [13, -2]); expect([text(), said()]).toEqual(['0:0/3 4:0/1 8:0/3 12:0/3', 'Samples are played one at a time, so the one that was there stays']); });
  it('the next one is as long as the sample is, or by steps shorter', () => { kit(); stepLen(-1); expect([st().hit, st().len]).toEqual([4, 0]); click(8, 0); expect(text()).toBe('8:0/1 12:='); stepLen(1); expect(st().hit).toBe(0); rollMark([]); click(16, 0); expect(text()).toBe('8:0/1 12:= 16:0/1'); });
  it('a sample that is brought in while one is marked has a line too', () => { kit(); click(8, 0); edit('Bring in', s => ({ ...s, samples: samples(['Kick', 'Snare', 'Hat', 'Tom']) })); for (let i = 0; i < 3; i++) key('ArrowDown'); expect(text()).toBe('8:0/4'); });
  it('one that is clicked where the next one or the end comes before it is over does not make the next ones shorter', () => {
    kit(); click(0, 0); click(2, -1); click(63, 0); rollMark([]); for (const at of [0.5, 63.4]) { click(at, 0); expect(st().hit).toBe(0); } key('ArrowLeft'); key('ArrowLeft', { shift: true }); expect([text(), st().hit]).toEqual(['0:0/1 2:0/2 62:0/1 63:=', 1]); key('ArrowRight', { shift: true }); expect(st().hit).toBe(0);
    // (its end drawn in, and out past the pattern's)
    drag([63.9, 0], [62.9, 0]); expect(st().hit).toBe(1); drag([62.9, 0], [70, 0]); expect([text(), st().hit]).toEqual(['0:0/1 2:0/2 62:0/1', 0]);
  });
  it('has a line for each sample, and one starts where it is clicked', () => { kit(); click(0, 0); click(4, -1); click(8, -2); expect(text()).toBe('0:0/1 4:0/2 8:0/3'); });
  it('the one that is drawn is the one that is picked, and typed it goes on by a beat', () => { kit(); click(0, -2); expect([trk().sample, trk().shows]).toEqual([3, 'sample']); setTool('paint'); drag([8, -1], [8.5, -1]); expect(trk().sample).toBe(2); setTool('draw'); rollMark([]); goLine(20); rollType(C4 + 1); expect([text(), trk().cursor.row]).toEqual(['0:0/3 8:0/2 20:1/2', 24]); });
  it('a sample is moved to another line, and no further than there are', () => { kit(); click(4, -1); drag([4.2, -1], [4.2, 0]); expect(text()).toBe('4:0/1'); key('ArrowUp'); expect(text()).toBe('4:0/1'); key('ArrowDown'); key('ArrowDown'); expect(text()).toBe('4:0/3'); });
  it('is not written in a voice, nor a voice’s notes here', () => { click(0, C4); rollCopy(); const at = trk().song.scenes[0].cells[0]; kit(); const toast = vi.spyOn(trkUi, 'toast'); rollPaste(); expect(toast).toHaveBeenCalledWith(expect.stringMatching(/cannot be samples/), 'info'); expect(rollHere().pattern).toBe(-1); expect(trk().song.scenes[0].cells[0]).toEqual(at); toast.mockRestore(); });
});

describe('a note from the scene before', () => {
  it('is asked about, with either button', () => {
    drag([60, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); goScene(1);
    for (const b of [0, 2]) { click(3, C4, {}, b); expect(st().said?.text).toBe('C4 began in 1 One and sounds on into this scene'); expect(st().said?.acts.map(a => a.label)).toEqual(['Go there', 'End it here']); }
    st().said!.acts[1].run(); expect(text()).toBe('0:='); expect(steps().at(-1)).toBe('End a note');
  });
});

it('the line stays in a scene that the song goes on to, when that is shorter', () => {
  goLine(60); useTrkNow.setState({ mode: 'song', scene: 1, row: 5, count: 3, loop: false }); const a = alongSong(() => undefined, false);
  expect([trk().scene, trk().cursor.row]).toEqual([1, 31]); a.off(); useTrkNow.setState({ mode: 'stop' });
});

describe('what is heard as one draws', () => {
  /** the pitches that were tried, one after the other */
  const heard = () => vi.mocked(trkDo).mock.calls.flatMap(([, c]) => (c.t === 'try' ? [c.sample ? `${c.sample.name} ${c.note}` : `${c.instrument?.name} ${c.note - C4}`] : []));
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(trkDo).mockClear(); });
  afterEach(() => { vi.useRealTimers(); });
  it('is each pitch once, with the sound that is picked, as high as the scene moves it', () => {
    scene(0, { cells: [{ pattern: 0, transpose: 12 }, null, null, null] }); trk().set({ ins: 2 }); drag([4.5, C4], [4.6, C4 + 1], [4.7, C4 + 1], [4.6, C4 + 2]); expect(heard()).toEqual(['Second 0', 'Second 1', 'Second 2']);
    vi.mocked(trkDo).mockClear(); click(5, C4 + 2); drag([5, C4 + 2], [5, C4 + 3], [9, C4 + 3]); expect(heard()).toEqual(['Second 2', 'Second 2', 'Second 3']);
    vi.mocked(trkDo).mockClear(); key('ArrowUp'); key('ArrowRight'); expect(heard()).toEqual(['Second 4']);
  });
  it('and it ends by itself', () => { click(0, C4); vi.advanceTimersByTime(300); expect(vi.mocked(trkDo).mock.lastCall?.[1].t).toBe('try'); vi.advanceTimersByTime(100); expect(vi.mocked(trkDo).mock.lastCall?.[1].t).toBe('untry'); });
  it('a sample for as long as it is', () => { openTrkSong({ ...song(), samples: samples() }); pickVoice(3); vi.mocked(trkDo).mockClear(); click(4, -1); expect(heard()).toEqual(['Snare 49']); vi.advanceTimersByTime(450); expect(vi.mocked(trkDo).mock.lastCall?.[1].t).toBe('try'); vi.advanceTimersByTime(100); expect(vi.mocked(trkDo).mock.lastCall?.[1].t).toBe('untry'); });
});

describe('a press, and what it is once it is let go', () => {
  beforeEach(() => { for (const r of [0, 8, 16]) click(r, C4 + r / 8); rollMark([0, 8]); });
  it('a hand that hardly moved has clicked: that note alone is marked', () => {
    press([1, C4]); rollMove({ ...p(1, C4), x: 1.2 }, NO); rollUp(); expect(st().at).toEqual([0]);
    rollMark([0, 8]); press([1, C4]); rollMove(p(3, C4), NO); rollMove(p(1, C4), NO); rollUp(); expect(st().at).toEqual([0, 8]);
  });
  it('a note that is not marked is taken alone', () => { drag([17, C4 + 2], [21, C4 + 2]); expect([text(), st().at]).toEqual(['0:0/1 4:= 8:1/1 12:= 20:2/1 24:=', [20]]); });
  it('nor is its end', () => { drag([19.8, C4 + 2], [17.8, C4 + 2]); expect([text(), st().at]).toEqual(['0:0/1 4:= 8:1/1 12:= 16:2/1 18:=', [16]]); });
  it('with Shift a click where nothing is keeps what is marked in a frame, and one without it does not', () => {
    setTool('select'); press([30, C4 + 9], { shift: true }); rollUp(); expect(st().at).toEqual([0, 8]); press([15, C4 + 6], { shift: true }); rollMove(p(18, C4), { ...NO, shift: true }); rollUp(); expect(st().at).toEqual([0, 8, 16]); click(30, C4 + 9); expect(st().at).toEqual([]);
  });
  it('a double click marks all that is one note: tied to the one before it', () => { const dbl = (r: number, k: number) => { click(r, k); rollDouble(p(r, k)); }; dbl(1, C4); expect(st().at).toEqual([0]); editRow(0, 4, r => ({ ...r, note: 0 }), 'x'); editRow(0, 8, r => ({ ...r, cmd: CMD.glide, arg: 8 }), 'x'); for (const r of [1, 9]) { dbl(r, C4 + (r > 8 ? 1 : 0)); expect(st().at).toEqual([0, 8]); } dbl(17, C4 + 2); expect(st().at).toEqual([16]); });
  it('another button does nothing, nor one more while a note is held', () => { const was = trk().song; press([30, C4], {}, 1); expect(st().held).toBe(false); press([1, C4]); press([9, C4 + 1], {}, 2); rollUp(); expect(trk().song).toBe(was); });
  it('Ctrl+Z puts back what is held, and takes nothing else', () => { const n = steps().length, was = text(); press([1, C4]); rollMove(p(5, C4), NO); key('z', { ctrl: true }); expect([st().held, text(), steps().length]).toEqual([false, was, n]); });
  it('an instrument that is not there is not picked', () => { editRow(0, 16, r => ({ ...r, ins: 7 }), 'x'); trk().set({ ins: 2 }); click(17, C4 + 2); expect(trk().ins).toBe(2); click(1, C4); expect(trk().ins).toBe(1); });
});

describe('the grid and the hand', () => {
  beforeEach(() => { click(0, C4); click(16, C4 + 2); rollMark([]); rollSize('rollGrid', 4); });
  const by = (from: [number, number], to: [number, number], m: Partial<RollMods> = {}) => { press(from); rollMove(p(...to), { ...NO, ...m }); rollUp(); };
  it('a note goes from line to line, with Alt by single rows', () => { by([1, C4], [2.4, C4]); expect(rollBlocks()[0].row).toBe(0); by([1, C4], [3.4, C4]); expect(rollBlocks()[0].row).toBe(4); by([5, C4], [6.4, C4], { alt: true }); expect(rollBlocks()[0].row).toBe(5); });
  it('so does its end', () => { by([3.8, C4], [5.2, C4]); expect(rollBlocks()[0].rows).toBe(4); by([3.8, C4], [5.9, C4]); expect(rollBlocks()[0].rows).toBe(8); by([7.8, C4], [9.1, C4], { alt: true }); expect(rollBlocks()[0].rows).toBe(9); });
  it('and a new note', () => { by([8.2, C4 + 5], [13.4, C4 + 5]); expect(rollBlocks()[1].rows).toBe(8); undo(); by([8.2, C4 + 5], [13.4, C4 + 5], { alt: true }); expect(rollBlocks()[1].rows).toBe(6); });
  it('one that is drawn up stays in its place until the hand has gone half a step to the side', () => { press([1, C4]); rollMove(p(2.5, C4 + 5), NO); expect([rollBlocks()[0].row, rollBlocks()[0].note - C4]).toEqual([0, 5]); rollMove(p(3.2, C4 + 5), NO); expect([rollBlocks()[0].row, rollBlocks()[0].note - C4]).toEqual([4, 5]); rollUp(); });
  it('and one that is drawn sideways keeps its pitch until it has gone a whole one', () => { press([1, C4]); rollMove({ ...p(9, C4), y: p(9, C4).y - 0.8 }, NO); expect([rollBlocks()[0].row, rollBlocks()[0].note - C4]).toEqual([8, 0]); rollMove(p(9, C4 + 1), NO); expect(rollBlocks()[0].note - C4).toBe(1); rollUp(); });
  it('with Select a click just past a note is where nothing is', () => { rollMark([0, 16]); setTool('select'); click(4.1, C4); expect([text(), st().at]).toEqual(['0:0/1 4:= 16:2/1 20:=', []]); });
  it('one that sounds on into what is played next gives the next note no more than a bar', () => { drag([40, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); rollMark([]); useRoll.setState({ len: 4 }); click(41, C4); expect(st().len).toBe(16); });
});

describe('what is said of a note that took a place', () => {
  it('nothing, when it is the same pitch', () => { useRoll.setState({ len: 1 }); click(0, C4); rollMark([]); rollSize('rollGrid', 4); useRoll.setState({ len: 4 }); click(3, C4); expect([text(), said()]).toEqual(['0:0/1 4:=', undefined]); click(1, C4 + 5); expect(said()).toMatch(/^Voice 1 plays one note/); setTool('erase'); expect(said()).toBeUndefined(); });
  it('its button does nothing once the song is another', () => { click(0, C4); click(0, C4 + 4); const go = st().said!.acts[0].run; click(8, C4); const was = trk().song; go(); expect(trk().song).toBe(was); });
  it('Paint tells how many went', () => { useRoll.setState({ len: 1 }); for (const r of [1, 5, 9]) click(r, C4); rollMark([]); rollSize('rollGrid', 4); setTool('paint'); drag([0.5, C4 + 2], [13, C4 + 2]); expect([text(), said()]).toEqual(['0:2/1 1:= 4:2/1 5:= 8:2/1 9:= 12:2/1 13:=', '4 notes in place of 3 that were there']); });
});

describe('what each key does once', () => {
  beforeEach(() => { useRoll.setState({ len: 2 }); click(0, C4); click(4, C4 + 2); rollMark([0, 4]); });
  const held = (k: string) => rollKey({ key: k, code: '', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: true, preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as RKeyboardEvent);
  it('held down, it does not paste, double or put on the beat again', () => { key('c', { ctrl: true }); useRoll.setState({ len: 2 }); rollMark([]); click(9, C4); rollMark([]); const was = trk().song; for (const k of ['v', 'd', 'q']) expect(held(k)).toBe(true); expect(trk().song).toBe(was); });
  it('Ctrl+X takes the notes with it, and Ctrl+V has them back', () => { key('x', { ctrl: true }); expect(text()).toBe(''); goLine(8); key('v', { ctrl: true }); expect(text()).toBe('8:0/1 10:= 12:2/1 14:='); });
  it('Ctrl+Up turns them higher too, and with Shift an octave', () => { key('ArrowUp', { ctrl: true }); key('ArrowDown', { ctrl: true, shift: true }); expect(rollBlocks().map(b => b.note - C4)).toEqual([-11, -9]); });
  it('Ctrl+PageDown and PageUp go to the scenes', () => { key('PageDown', { ctrl: true }); expect(trk().scene).toBe(1); key('PageUp', { ctrl: true }); expect(trk().scene).toBe(0); });
  it('Alt and a key are the menus’, and Ctrl+Shift the window’s', () => { expect(rollKey({ key: 'v', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, repeat: false } as unknown as RKeyboardEvent)).toBe(false); const was = trk().song; expect(rollKey({ key: 'ArrowUp', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, repeat: false } as unknown as RKeyboardEvent)).toBe(false); for (const k of ['P', 'A', 'D']) expect(key(k, { ctrl: true, shift: true })).toBe(false); expect(trk().song).toBe(was); });
  it('the length they were given is the next note’s', () => { key('ArrowRight', { shift: true }); expect(st().len).toBe(3); rollMark([]); click(20, C4); expect(text()).toContain('20:0/1 23:='); });
  it('Backspace takes away what is marked, and else the one before the line', () => { key('Backspace'); expect(text()).toBe(''); undo(); rollMark([]); goLine(3); key('Backspace'); expect([text(), trk().cursor.row]).toEqual(['4:2/1 6:=', 0]); });
  it('Enter opens the commands of one note, not of two', () => {
    rollPage({ see: () => undefined, line: () => undefined, scroll: () => undefined, place: () => ({ left: 1, top: 2, right: 3, bottom: 4 }) });
    key('Enter'); expect(useTrkEdit.getState().commands).toBeNull(); rollMark([4]); key('Enter'); expect(useTrkEdit.getState().commands).toEqual({ left: 1, top: 2, right: 3, bottom: 4, place: { pattern: 0, row: 4 } });
    goView('roll'); expect(useTrkEdit.getState().commands).toBeNull(); rollPage({ see: () => undefined, line: () => undefined, scroll: () => undefined, place: () => null });
  });
  it('the keys that scroll do so by a line and an octave, and lose no mark', () => { const lines: number[] = []; rollPage({ see: () => undefined, line: () => undefined, scroll: n => lines.push(n), place: () => null }); key('PageUp'); key('PageDown'); rollMark([]); key('ArrowUp'); key('ArrowDown'); expect(lines).toEqual([-12, 12, -1, 1]); rollPage({ see: () => undefined, line: () => undefined, scroll: () => undefined, place: () => null }); });
});

describe('the end of a note, from the keys', () => {
  it('not with recording off, and as the song goes on it is the player’s to write', () => {
    click(0, C4); useTrkNow.setState({ mode: 'stop' }); trk().set({ record: false }); goLine(2); key('='); expect(text()).toBe('0:0/1 4:='); trk().set({ record: true }); useTrkNow.setState({ mode: 'song', scene: 0 }); vi.mocked(trkDo).mockClear(); key('=');
    expect([text(), vi.mocked(trkDo).mock.lastCall?.[1]]).toEqual(['0:0/1 4:=', { t: 'off', ch: 0, note: 0, write: true }]); useTrkNow.setState({ mode: 'stop' }); key('', { code: 'CapsLock' }); expect(text()).toBe('0:0/1 2:=');
  });
});

describe('the words', () => {
  it('for a copy there is no room for', () => { click(56, C4); rollDuplicate(); expect(said()).toBeUndefined(); rollDuplicate(); expect(said()).toBe('No room for a copy: the pattern ends here'); scene(0, { rows: 60 }); rollMark([0]); undo(); undo(); undo(); useRoll.setState({ len: 1 }); click(40, C4); click(55, C4); rollMark([40, 55]); rollDuplicate(); expect(said()).toBe('No room for a copy: it would go past the pattern\'s end'); });
  it('for notes that are on the beat, all or the marked ones, and for those that cannot be', () => {
    useRoll.setState({ len: 1 }); for (const r of [0, 8]) click(r, C4); rollMark([]); rollQuantize(4); expect(said()).toMatch(/^All notes are on the beat already/); rollMark([0, 8]); rollQuantize(4); expect(said()).toMatch(/^The marked notes are on the beat already/);
    for (const r of [1, 9]) { rollMark([]); click(r, C4 + 1); } rollMark([]); rollQuantize(4); expect(said()).toBe('2 notes stay beside the beat: another note is on their line');
  });
  it('for what Quantize leaves, each for its reason, and what it lost', () => {
    useRoll.setState({ len: 1 }); for (const r of [4, 5, 6, 63]) click(r, C4 + r % 9); rollMark([]); rollQuantize(4); expect(said()).toBe('1 note put on the beat. 2 stayed: for 1 another note is on its line, for 1 the pattern ends before the next line');
    openTrkSong(song()); useRoll.setState({ len: 3 }); click(1, C4); editRow(0, 0, r => ({ ...r, cmd: CMD.speed, arg: 6 }), 'x'); editRow(0, 1, r => ({ ...r, cmd: CMD.up, arg: 4 }), 'x'); rollMark([]); rollQuantize(4); expect(said()).toBe('1 note put on the beat. A command had no room there and is gone');
  });
  it('for a sample that is given to another, and what is taken away', () => { openTrkSong({ ...song(), samples: samples() }); pickVoice(3); click(4, 0); rollInstrument(2); expect([text(), steps().at(-1)]).toEqual(['4:0/2', 'Another sample']); click(8, -2); rollMark([4, 8]); rollErase(); expect(steps().at(-1)).toBe('Take away 2 notes'); });
});

describe('more room', () => {
  const act = () => st().said!.acts[0], sizes = () => [trk().song.scenes[0].rows, rollHere().rows.length];
  it('a scene is made longer with its pattern, and a copy that had no room is put there', () => {
    drag([48, C4], [63.9, C4]); rollDuplicate(); expect([said(), act().label]).toEqual(['No room for a copy: the pattern ends here', 'Make it 8 bars']); act().run(); expect([sizes(), text(), st().at]).toEqual([[128, 128], '48:0/1 63:.*e 64:0/1 80:=', [64]]); expect(steps().slice(-2)).toEqual(['A longer scene', 'Duplicate a note']);
    // (a note that sounds on past the end has the room it had: it is not longer than what is copied of it)
    openTrkSong(song()); for (const r of [0, 16, 32]) click(r, C4 + r); useRoll.setState({ len: 16 }); click(48, C4); drag([63.9, C4], [70, C4]); expect(rollBlocks().at(-1)!.open).toBe(true); rollMarkAll(); rollDuplicate(); act().run();
    expect(rollBlocks().map(b => [b.row, b.rows, b.open])).toEqual([[0, 4, false], [16, 4, false], [32, 4, false], [48, 16, false], [64, 4, false], [80, 4, false], [96, 4, false], [112, 16, true]]); expect([st().at, steps().at(-1)]).toEqual([[64, 80, 96, 112], 'Duplicate 4 notes']);
    openTrkSong(song()); drag([48, C4], [63.9, C4]); rollDuplicate(); act().run();
    // (nothing is longer than a pattern can be)
    rollMark([64]); rollNudge({ by: 48 }); rollDuplicate(); expect([said(), st().said!.acts]).toEqual(['No room for a copy: the pattern ends here', []]);
  });
  it('one that goes round in the scene is doubled instead', () => {
    scene(0, { cells: [{ pattern: 1, transpose: 0 }, null, null, null] }); drag([16, C4], [31.9, C4]); rollDuplicate(); expect(act().label).toBe('Double the pattern'); act().run(); expect([sizes(), text()]).toEqual([[64, 64], '16:0/1 31:.*e 48:0/1 63:.*e']);
  });
  it('a pattern that another place would hear longer too gets a copy of its own there', () => {
    const s = song(), both = { ...s, scenes: [s.scenes[0], { ...s.scenes[1], rows: 128, cells: s.scenes[0].cells }] }, now = longerScene(both, 0, 0, 128)!; expect([now.scenes[0].rows, now.scenes[0].cells[0]!.pattern, now.patterns.map(x => x.rows.length)]).toEqual([128, 2, [64, 32, 128]]);
    const alone = longerScene(s, 0, 0, 128)!; expect([alone.scenes[0].cells[0]!.pattern, alone.patterns.map(x => x.rows.length)]).toEqual([0, [128, 32]]); expect(longerScene(s, 0, 1, 128)!.patterns).toBe(s.patterns);
    expect(longerScene({ ...both, patterns: Array.from({ length: 200 }, (_, i) => both.patterns[i] ?? newPattern(1)) }, 0, 0, 128)).toBeNull();
  });
  it('a pattern made longer than its scene is said not to be all played', () => {
    rollLonger(); expect(said()).toBeUndefined(); edit('x', s => trkResizePattern(s, 0, 128)); rollLonger(); expect([said(), act().label]).toEqual(['The pattern has 128 rows, and the scene plays 64 of them', 'Make the scene 8 bars']); act().run(); expect(sizes()).toEqual([128, 128]); rollLonger(); expect(said()).toBeUndefined();
  });
});

describe('the views', () => {
  it('a clip is opened in the one of the two that was used last', () => { goView('edit'); goView('live'); expect(writerView()).toBe('edit'); goView('roll'); goView('live'); expect(writerView()).toBe('roll'); });
  it('the roll is opened with Draw in the hand and nothing said', () => { click(0, C4); click(0, C4 + 4); setTool('erase'); goView('edit'); goView('roll'); expect([st().tool, st().said]).toEqual(['draw', null]); });
  it('go round, and the one that was written in is remembered', () => { nextView(1); expect(trk().view).toBe('live'); nextView(1); expect([trk().view, trk().sizes.writer]).toEqual(['edit', 0]); nextView(1); expect([trk().view, trk().sizes.writer]).toEqual(['roll', 1]); nextView(-1); expect(trk().view).toBe('edit'); });
  it('Edit has its mark and its column again', () => { setPref('view', 'edit'); const mark = { ch0: 0, ch1: 1, row0: 4, row1: 7 }, cursor = { ch: 1, row: 7, col: 3 as const }; trk().set({ mark, cursor }); for (let i = 0; i < 3; i++) nextView(1); expect([trk().view, trk().mark, trk().cursor]).toEqual(['edit', mark, cursor]); });
  it('not while a note is held', () => { click(0, C4); press([1, C4]); goView('edit'); expect(trk().view).toBe('roll'); rollUp(); goView('edit'); expect(trk().view).toBe('edit'); });
});

describe('what the mouse would do is said', () => {
  const says = (row: number, note: number) => { rollOver(p(row, note)); return rollHint(st(), rollHere()); };
  it('by the tool and what is under it', () => {
    click(0, C4); rollMark([]); expect(says(20, C4)).toBe('Click: a note of 1 beat. Drag: longer, or another pitch'); expect(says(1, C4)).toMatch(/^Drag: move\. /); expect(says(3.9, C4)).toBe('Drag: longer or shorter');
    setTool('erase'); expect(says(1, C4)).toMatch(/^Click: take it away/); setTool('split'); expect(says(1, C4)).toBe('Click: cut it in two here'); setTool('draw'); pickVoice(1); expect(says(1, C4)).toMatch(/^Voice 1: C4, First\. Click: a note/); rollOver(null); expect(rollHint(st(), rollHere())).toBe('');
  });
  it('with several marked that a click lets go of them, and in the samples what starts', () => { click(0, C4); click(8, C4); rollMark([0, 8]); expect(says(20, C4)).toBe('Click: unmark'); openTrkSong({ ...song(), samples: samples() }); pickVoice(3); expect(says(4, -1)).toBe('Click: the sample starts here'); setTool('paint'); expect(says(4, -1)).toBe('Drag: the sample on every free line of the grid'); });
  it('of a note that began in the scene before', () => { drag([60, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); goScene(1); expect(says(2, C4)).toBe('C4 began in scene 1'); });
  it('of another voice’s, by the tool', () => { click(0, C4); pickVoice(1); setTool('select'); expect(says(1, C4)).toBe('Voice 1: C4, First. Click: go to that voice'); expect(says(20, C4)).toBe('Drag a frame round notes to mark them'); setTool('paint'); expect(says(1, C4)).toMatch(/^Voice 1: C4, First\. Drag: a note on every line/); });
  it('a voice that is not shown is not under the pointer', () => { click(0, C4); pickVoice(1); rollOver(p(1, C4)); expect(st().over?.on).toBe('other'); rollSize('rollHide', 1); rollOver(null); rollOver(p(1, C4)); expect(st().over?.on).toBe('free'); });
  it('the note that a click would put is as long as there is room for', () => { click(8, C4); useRoll.setState({ len: 16, at: [] }); rollOver(p(2, C4)); expect(st().over).toEqual({ on: 'free', row: 2, line: lineOf(C4), rows: 6 }); });
});

it('what is heard and what the edits know are worked out once for a song', () => { click(0, C4); const { song: s } = trk(); expect(heardIn(s, 0)).toBe(heardIn(s, 0)); expect(howIn(s, 0, 0)).toBe(howIn(s, 0, 0)); expect(rollBlocks()).toBe(rollBlocks()); });

it('a pattern that a voice and the samples share is made two before it is drawn in', () => {
  edit('x', s => ({ ...s, scenes: s.scenes.map((x, i) => (i ? x : { ...x, cells: [x.cells[0], null, null, { pattern: 0, transpose: 0 }] })) })); click(0, C4);
  const { cells } = trk().song.scenes[0]; expect(cells[0]!.pattern).not.toBe(cells[3]!.pattern); expect(trk().song.patterns[cells[3]!.pattern].rows[0].note).toBe(0);
});

it('a note from the scene before is let go where a first note is put in a voice that was free', () => {
  drag([60, C4], [63.9, C4]); drag([63.9, C4], [70, C4]); edit('x', s => ({ ...s, scenes: s.scenes.map((x, i) => (i === 1 ? { ...x, cells: [null, null, null, null] } : x)) })); goScene(1);
  click(8, C4 + 2); expect(text()).toBe('0:= 8:2/1 12:='); void CMD;
});
