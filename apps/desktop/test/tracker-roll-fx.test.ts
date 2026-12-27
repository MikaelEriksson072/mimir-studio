/* The effects in SidTracker's piano roll (src/lib/tracker-roll-fx.ts): slides, glides and vibratos dragged where the notes
 * are, all of them set, moved and taken away in the lane, by the list, the box and the keys, and what Undo has. What the
 * rows become is core's (tracker-effects.test.ts there). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.addEventListener ??= () => undefined; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import type { KeyboardEvent as RKeyboardEvent } from 'react';
import { CMD, newInstrument, newPattern, newSong, NOTE_MAX, NOTE_OFF, noteName, noteOf, ROW_PARTS, rowOf, rowText, tidyRow, trkDrawSlides, trkFrequencies, trkNoteAt, trkWriteMove, type TrkRow, type TrkSong } from '@mimir/core';
import { dice, randomSong } from '../../../packages/core/test/helpers/roll-songs';
import { edit, openTrkSong, redo, setPref, trk, undo } from '../src/store/tracker';
import { fxLines, fxSign, fxStep, inRegister, swingWay } from '../src/lib/tracker-fx';
import { howIn, own, rollBlocks, rollCancel, rollDown, rollHere, rollMark, rollMove, rollUp, setTool, useRoll, type RollMods, type RollPoint } from '../src/lib/tracker-roll';
import { fxArg, fxAt, fxBeside, fxChoose, fxDouble, fxDown, fxFor, fxHint, fxItems, fxNudge, fxOver, fxPage, fxShown, fxSlide, glideNow, glideSet, gripAt, gripsNow, laneAt, laneDouble, laneDown, laneItems, laneMenu, laneOver, newFx, openFx, pickFx, rollKeys, sayFx, semisNow, showFx, slideSet, type FxGrip, type FxGripKind } from '../src/lib/tracker-roll-fx';
import { useTrkEdit } from '../src/lib/tracker-typing';

const PX = 26, H = 20, NO: RollMods = { shift: false, ctrl: false, alt: false }, ALT = { ...NO, alt: true }, FREQ = trkFrequencies('pal'), BOX = { left: 0, top: 0, right: 16, bottom: 26 };
const st = useRoll.getState, f = (note: string): number => FREQ[noteOf(note)! - 1];
const rowsAt = (): readonly TrkRow[] => rollHere().rows;
const text = (rows = rowsAt()): string => rows.flatMap((r, i) => (rowText(r) === '--- .. ...' ? [] : [`${i}:${r.note ? noteName(r.note) : ''}${r.ins ? `/${r.ins}` : ''}${r.cmd ? ` ${rowText(r).slice(-3)}` : ''}`])).join(', ');
const steps = () => trk().past.map(x => x.what), said = () => st().said?.text ?? '';
/** a song with rows written as in the pattern: voice 1 (or what `more` says), the scene as long as the pattern or not */
function open(at: Record<number, string>, { n = 16, long = n, ch = 0, ...more }: Partial<TrkSong> & { n?: number; long?: number; ch?: number } = {}): void {
  const p = newPattern(n);
  for (const [i, t] of Object.entries(at)) p.rows[+i] = rowOf(t);
  const cells = Array.from({ length: 4 }, (_, i) => (i === ch ? { pattern: 0, transpose: 0 } : null));
  openTrkSong({ ...newSong(), instruments: [newInstrument('First'), newInstrument('Second')], patterns: [p], scenes: [{ name: '', rows: long, cells }], loop: 0, ...more });
  setPref('view', 'roll'); trk().set({ cursor: { ch, row: 0, col: 0 } });
}
/** slides drawn to notes, put in the pattern: from one note, each `[from row, to row, note]` */
function slides(from: string, ...draw: [number, number, string][]): void {
  const h = rollHere(), { rows } = trkDrawSlides(h.rows, [], f(from), draw.map(([a, b, n]) => ({ from: a, to: b, f: f(n) })), howIn(h.song, h.scene, h.ch));
  openTrkSong({ ...h.song, patterns: h.song.patterns.map((p, i) => (i === h.pattern ? { ...p, rows: [...rows] } : p)) }); setPref('view', 'roll');
}
const place = (row: number, note: number | string): RollPoint => ({ x: row, y: NOTE_MAX - (typeof note === 'string' ? noteOf(note)! : note) + 0.5, px: PX, h: H });
/** the knob of a kind, of the note that begins on a row (`k`: of its slide with that number) */
const knob = (kind: FxGripKind, row: number, k?: number): FxGrip => { const h = rollHere(), i = own(h).findIndex(n => n.row === row), g = gripsNow(h, st(), i, PX, H).find(x => x.kind === kind && x.i === i && (k === undefined || x.k === k)); if (!g) throw new Error(`no ${kind} at ${row}: ${gripsNow(h, st(), i, PX, H).map(x => `${x.kind} ${own(h)[x.i].row}`).join(', ')}`); return g; };
/** a knob dragged so many rows and semitones, in steps, and let go */
function drag(g: FxGrip, to: [rows: number, up: number][], { mods = NO, up = true, button = 0 }: { mods?: RollMods; up?: boolean; button?: number } = {}): void {
  const p = { x: g.x / PX, y: g.y / H, px: PX, h: H };
  expect(fxDown(p, button, NO)).toBe(true);
  for (const [x, y] of to) rollMove({ ...p, x: p.x + x, y: p.y - y }, mods);
  if (up) rollUp();
}
/** a press in the lane on a row, drawn over others (rows, px up), and let go */
function lane(row: number, to: [rows: number, up: number][] = [], { mods = NO, button = 0, away = false }: { mods?: RollMods; button?: number; away?: boolean } = {}): void {
  const p = { x: row + 0.3, y: 0.5, px: PX, h: 26 };
  laneDown(p, button, away);
  for (const [x, y] of to) rollMove({ ...p, x: p.x + x, y: p.y - y / 26 }, mods);
  rollUp();
}
const key = (k: string, shift = false, ctrl = false) => rollKeys({ key: k, code: '', ctrlKey: ctrl, metaKey: false, shiftKey: shift, altKey: false, repeat: false, preventDefault: () => undefined, stopPropagation: () => undefined } as unknown as RKeyboardEvent);
/** where the slides of the note on a row take it: the rows they begin on and are over by, and the notes they come to */
const ways = (row: number): string => own(rollHere()).find(n => n.row === row)!.bends.map(b => { const [t, r] = b.way[b.way.length - 1], n = trkNoteAt(inRegister(r), 'pal'), k = Math.round(n); return `${b.row}-${b.last + 1} ${noteName(k)}${Math.abs(n - k) > 0.12 ? `${n > k ? '+' : '-'}${Math.abs(n - k).toFixed(1)}` : ''}${Math.abs(t - b.last - 1) > 0.01 ? ` at ${t.toFixed(1)}` : ''}`; }).join(', ');

beforeEach(() => {
  rollUp(); open({}); setPref('sizes', {}); trk().set({ record: true, ins: 1 }); fxPage(() => BOX);
  useRoll.setState({ tool: 'draw', at: [], len: 0, hit: 0, said: null, over: null, ahead: null, fx: -1, box: null, grip: null, lane: null, tip: null, by: -1 }); useTrkEdit.setState({ commands: null });
});

describe('the effects of a pattern', () => {
  it('are its commands, with a slide over several rows as one', () => {
    open({ 0: 'C-4 01 ...', 2: '--- .. 434', 4: '--- .. 110', 5: '--- .. 118', 6: '--- .. 220', 8: 'E-4 .. 320', 9: '--- .. A81', 15: '--- .. E04' });
    expect(fxItems().map(e => [e.row, e.last, e.cmd, e.of])).toEqual([[2, 2, 4, 0], [4, 5, 1, 0], [6, 6, 2, 0], [8, 8, 3, 8], [9, 9, 0xa, -1]]);
    // (the cut on the last row ends the note as the pattern does: that is its length)
    expect(fxAt(15)).toBeNull(); expect(fxAt(5)?.row).toBe(4); expect(fxAt(3)).toBeNull(); expect(fxAt(-1)).toBeNull();
    // (one that was put there by hand is still in the hand)
    pickFx(15); expect(fxAt(15)).toMatchObject({ row: 15, cmd: CMD.cut, arg: 4, of: 8 }); expect(laneItems(rollHere(), 15).map(e => e.row)).toEqual([2, 4, 6, 8, 9, 15]); expect(laneItems(rollHere(), -1)).toHaveLength(5);
  });
  it('are none where the voice has no pattern', () => { pickFx(-1); trk().set({ cursor: { ch: 1, row: 0, col: 0 } }); expect(rollHere().pattern).toBe(-1); expect(fxItems()).toEqual([]); expect(gripAt(rollHere(), place(0, 'C-4'))).toBeNull(); expect(laneAt(rollHere(), { x: 3.4, px: PX })).toEqual({ row: 3, x: 3, item: -1 }); });
  it('and what a row can have depends on what is there: a glide is for a note, and the samples know three', () => {
    open({ 0: 'C-4 01 ...' }); const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0xa, 0xc, 0xd, 0xe, 0xf];
    expect(fxFor(rollHere(), 0).sort((a, b) => a - b)).toEqual(all); expect(fxFor(rollHere(), 1).sort((a, b) => a - b)).toEqual(all.filter(c => c !== CMD.glide && c !== CMD.late));
    open({ 0: 'C-4 01 ...' }, { ch: 3 }); expect(fxFor(rollHere(), 0).sort((a, b) => a - b)).toEqual([CMD.volume, CMD.cut, CMD.speed]);
  });
});

describe('a slide', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 8: '=== .. ...' }));
  it('is drawn from the end of a marked note, and is one step to undo', () => {
    expect(gripsNow(rollHere(), st(), 0, PX, H)).toEqual([]);
    rollMark([0]); drag(knob('new', 0), [[0, 1], [0.2, 3], [0, 2]]);
    expect(ways(0)).toBe('4-8 D-4'); expect([st().fx, st().at, steps(), st().held, st().tip]).toEqual([4, [], ['Draw a slide'], false, null]); expect(fxAt(4)).toMatchObject({ row: 4, last: 7, cmd: CMD.up });
    undo(); expect(text()).toBe('0:C-4/1, 8:==='); expect([st().at, st().fx]).toEqual([[0], -1]); redo(); expect(ways(0)).toBe('4-8 D-4'); expect([st().at, st().fx]).toEqual([[], 4]);
  });
  it('is told as it is drawn, and where it is over', () => { rollMark([0]); drag(knob('new', 0), [[0, 2]], { up: false }); expect(st().tip).toEqual({ x: 8, note: expect.closeTo(noteOf('D-4')!, 1), text: 'D4  +2' }); expect(st().grip).toMatchObject({ kind: 'end', i: 0, k: 0 }); rollUp(); expect(st().tip).toBeNull(); });
  it('is none when it goes nowhere: the note is marked again', () => { rollMark([0]); drag(knob('new', 0), [[0, 2], [0, 0]]); expect(text()).toBe('0:C-4/1, 8:==='); expect([st().at, st().fx, steps()]).toEqual([[0], -1, []]); });
  it('a click on the knob says what it is for, but with Draw a note is put there as anywhere, and drawn to the right it is as long', () => {
    setTool('select'); rollMark([0]); drag(knob('new', 0), []); expect(said()).toBe('Drag it up or down: the note slides there'); expect([steps(), st().at]).toEqual([[], [0]]);
    setTool('draw'); rollMark([0]); expect(fxHint({ grip: knob('new', 0), lane: null, tool: 'draw' }, rollHere())).toMatch(/Click: a note here$/); drag(knob('new', 0), []); expect([text(), steps(), st().at]).toEqual(['0:C-4/1, 8:C#4/1, 12:===', ['Draw a note'], [8]]); undo();
    rollMark([0]); drag(knob('new', 0), [[0.5, 0], [3, 0.4]]); expect([text(), steps(), st().at, st().held]).toEqual(['0:C-4/1, 8:C#4/1, 11:===', ['Draw a note'], [8], false]); undo();
    // (one that is drawn back is as nothing had been drawn, also over a command that does nothing)
    open({ 0: 'C-4 01 ...', 3: '--- .. 100', 4: '=== .. ...' }); rollMark([0]); drag(knob('new', 0), [[0, 3], [0, 0]]); expect([text(), steps(), st().at]).toEqual(['0:C-4/1, 3: 100, 4:===', [], [0]]); open({ 0: 'C-4 01 ...', 8: '=== .. ...' });
    // (up first it is a slide, wherever it goes then; and to the left)
    rollMark([0]); drag(knob('new', 0), [[0.3, 1], [3, 1]]); expect(ways(0)).toBe('4-8 C#4'); undo(); rollMark([0]); drag(knob('new', 0), [[-1, 0], [-1, 2]]); expect(ways(0)).toBe('4-7 D-4');
  });
  it('is in the way of no note: over one right after its own the knob is not taken hold of', () => { open({ 0: 'C-4 01 ...', 8: 'C#4 01 ...', 12: '=== .. ...' }); rollMark([0]); const g = knob('new', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; expect(gripAt(rollHere(), { ...p, x: p.x + 0.1 })).toBeNull(); });
  it('with Draw a note can be put where the pitch stands still after one, and with Select that line is taken hold of', () => {
    slides('C-4', [2, 4, 'G-4']); const p = place(6.5, 'G-4'); expect(gripAt(rollHere(), p)).toBeNull(); setTool('select'); expect(gripAt(rollHere(), p)).toMatchObject({ kind: 'line', k: 0 }); setTool('draw'); expect(gripAt(rollHere(), p, true)).toMatchObject({ kind: 'line', k: 0 });
  });
  it('its knobs stay out while the pointer goes from the note to one of them', () => {
    slides('C-4', [2, 4, 'G-4']); const is = () => gripsNow(rollHere(), st(), st().by, PX, H).map(g => g.kind); expect(is()).toEqual(['end']); fxOver(place(1, 'C-4')); expect([st().by, is()]).toEqual([0, ['end', 'start']]);
    fxOver(place(2.5, 'E-4')); expect(is()).toEqual(['end', 'start']); fxOver(place(12, 'E-4')); expect([st().by, is()]).toEqual([-1, ['end']]); fxOver(place(1, 'C-4')); fxOver(null); expect(st().by).toBe(-1);
  });
  it('goes to another pitch, and is over sooner or later, by its end', () => {
    slides('C-4', [4, 8, 'D-4']); expect(ways(0)).toBe('4-8 D-4');
    drag(knob('end', 0), [[0, 3]]); expect(ways(0)).toBe('4-8 F-4'); expect(steps()).toEqual(['Change a slide']);
    drag(knob('end', 0), [[-2, 0]]); expect(ways(0)).toBe('4-6 F-4'); drag(knob('end', 0), [[0, -9]]); expect(ways(0)).toBe('4-6 G#3'); expect(fxAt(4)?.cmd).toBe(CMD.down);
    drag(knob('end', 0), [[1, 0], [1, 9]]); expect(ways(0)).toBe('4-7 F-4'); expect(st().fx).toBe(4);
  });
  it('no longer than its note, and no shorter than a row', () => { slides('C-4', [4, 6, 'D-4']); drag(knob('end', 0), [[30, 0]]); expect(ways(0)).toBe('4-8 D-4'); drag(knob('end', 0), [[-30, 0]]); expect(ways(0)).toBe('4-5 D-4'); });
  it('with Alt between the notes', () => { slides('C-4', [4, 8, 'D-4']); drag(knob('end', 0), [[0, 0.4]], { mods: ALT }); expect(ways(0)).toBe('4-8 D-4+0.4'); drag(knob('end', 0), [[0, 1]]); expect(ways(0)).toBe('4-8 D#4'); });
  it('one that goes on from it begins where it ends, and goes to where it went', () => {
    slides('C-4', [2, 4, 'E-4'], [4, 8, 'D-4']); expect(gripsNow(rollHere(), st(), 0, PX, H).map(g => `${g.kind} ${g.k}`)).toEqual(['end 0', 'start 0', 'end 1']);
    drag(knob('end', 0, 0), [[0, 2]]); expect(ways(0)).toBe('2-4 F#4, 4-8 D-4'); drag(knob('end', 0, 0), [[2, 0]]); expect(ways(0)).toBe('2-6 F#4, 6-8 D-4'); drag(knob('end', 0, 0), [[9, 0]]); expect(ways(0)).toBe('2-7 F#4, 7-8 D-4');
    // (one that has rows between them stays where it is)
    open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [2, 4, 'E-4'], [8, 10, 'D-4']); drag(knob('end', 0, 0), [[1, 1]]); expect(ways(0)).toBe('2-5 F-4, 8-10 D-4');
  });
  it('begins sooner or later by its start, and comes to the same pitch at the same time', () => {
    slides('C-4', [4, 8, 'F-4']); pickFx(4); drag(knob('start', 0), [[2, 5]]); expect(ways(0)).toBe('6-8 F-4'); drag(knob('start', 0), [[-6, 0]]); expect(ways(0)).toBe('0-8 F-4'); expect(st().fx).toBe(0); drag(knob('start', 0), [[20, 0]]); expect(ways(0)).toBe('7-8 F-4');
  });
  it('goes along with all of it by its line, or higher and lower', () => {
    slides('C-4', [2, 4, 'G-4']); const line = (): FxGrip => { const [n] = own(rollHere()), b = n.bends[0], [t0, f0] = b.way[0], [t1, f1] = b.way[b.way.length - 1], t = (t0 + t1) / 2, g = gripAt(rollHere(), { x: t, y: NOTE_MAX - trkNoteAt((f0 + f1) / 2, 'pal') + 0.5, px: PX, h: H }); expect(g?.kind).toBe('line'); return g!; };
    drag(line(), [[3, 0]]); expect(ways(0)).toBe('5-7 G-4'); drag(line(), [[0, -2]]); expect(ways(0)).toBe('5-7 F-4'); drag(line(), [[-20, 0]]); expect(ways(0)).toBe('0-2 F-4'); expect(steps()).toHaveLength(3);
  });
  it('that was drawn to where the note is, is gone', () => { slides('C-4', [4, 8, 'D-4']); drag(knob('end', 0), [[0, -2]]); expect(text()).toBe('0:C-4/1, 8:==='); expect([said(), st().fx]).toEqual(['It goes nowhere now: the slide is gone', -1]); undo(); expect(st().fx).toBe(4); });
  it('says what kept it from where it was to go, by where it begins, which is not always the note', () => {
    // (from C6, where the first one ends, down to the note itself in one row)
    open({ 0: 'C-5 01 ...', 12: '=== .. ...' }); slides('C-5', [2, 6, 'C-6'], [6, 7, 'A-5']); drag(knob('end', 0, 1), [[0, -9]]); expect(said()).toMatch(/^It comes to F5.*: there is no time for more in so few rows$/);
    // (the lowest notes are so close that the slowest there is goes further than from one to the next)
    open({ 0: 'C-0 01 ...', 4: '=== .. ...' }); rollMark([0]); drag(knob('new', 0), [[0, 1]]); expect(said()).toMatch(/^It comes to C#0.*: a slide is no slower than that$/);
  });
  it('that has too little time says how far it comes', () => { slides('C-4', [4, 5, 'D-4']); drag(knob('end', 0), [[0, 24]]); expect(ways(0)).toMatch(/^4-5 [A-G]/); expect(said()).toMatch(/^It comes to [A-G]#?\d( [+−]\d+)?: there is no time for more in so few rows$/); });
  it('goes past rows with other commands, and stands still there', () => { open({ 0: 'C-4 01 ...', 5: '--- .. 880', 8: '=== .. ...' }); rollMark([0]); drag(knob('new', 0), [[0, 4]]); expect(ways(0)).toMatch(/E-4/); expect(rowsAt()[5]).toMatchObject({ cmd: CMD.pulse, arg: 0x80 }); });
  it('Escape puts it back, and what was marked or picked', () => {
    slides('C-4', [4, 8, 'D-4']); const { song } = trk(); rollMark([0]); drag(knob('end', 0), [[0, 5], [-2, 5]], { up: false }); expect(st().at).toEqual([]); rollCancel(); expect(trk().song).toBe(song); expect([st().at, st().fx, steps(), st().tip]).toEqual([[0], -1, [], null]);
  });
  it('drawn back to where it was has done nothing, whatever the speeds of its rows are', () => { open({ 0: 'C-4 01 ...', 4: '--- .. 104', 5: '--- .. 131', 8: '=== .. ...' }); const { song } = trk(); drag(knob('end', 0), [[2, 4], [0, 0]]); expect(trk().song).toBe(song); expect([steps(), st().fx]).toEqual([[], 4]); });
  it('is taken away by the right button on its end or its line, and by Erase', () => {
    slides('C-4', [2, 4, 'E-4'], [4, 8, 'D-4']); drag(knob('end', 0, 0), [], { button: 2 }); expect(ways(0)).toMatch(/^4-8/); expect(steps()).toEqual(['Take away: slide up']); undo();
    setTool('erase'); expect(gripsNow(rollHere(), st(), 0, PX, H).length).toBeGreaterThan(0); drag(knob('end', 0, 1), []); expect(ways(0)).toBe('2-4 E-4'); setTool('draw');
    // (what is not there yet is not in the way: the note is meant)
    open({ 0: 'C-4 01 ...', 8: '=== .. ...' }); rollMark([0]); const g = knob('new', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; expect(fxDown(p, 2, NO)).toBe(false); setTool('erase'); expect(fxDown(p, 0, NO)).toBe(false);
  });
  it('is not taken hold of with Ctrl or Shift, with the other tools, or when the effects are not shown', () => {
    slides('C-4', [4, 8, 'D-4']); const g = knob('end', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H };
    expect([fxDown(p, 0, { ...NO, ctrl: true }), fxDown(p, 0, { ...NO, shift: true }), fxDown(p, 1, NO)]).toEqual([false, false, false]);
    for (const tool of ['paint', 'split'] as const) { setTool(tool); expect(fxDown(p, 0, NO)).toBe(false); expect(fxOver(p)).toBe(false); }
    setTool('select'); expect(fxOver(p)).toBe(true); expect(st().grip?.kind).toBe('end'); fxOver(null); expect(st().grip).toBeNull();
    showFx(false); expect([fxShown(), fxOver(p), fxDown(p, 0, NO), fxDown(p, 2, NO)]).toEqual([false, false, false, false]); showFx(true); expect(fxDown(p, 0, NO)).toBe(true); rollUp();
  });
  it('is picked by a click, and a double click opens its box', () => { slides('C-4', [4, 8, 'D-4']); const g = knob('end', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; drag(g, []); expect([st().fx, st().box, steps()]).toEqual([4, null, []]); expect(fxDouble(p, BOX)).toBe(true); expect(st().box).toEqual(BOX); expect(fxDouble(place(12, 'C-2'), BOX)).toBe(false); });
  it('let go by nobody it opens nothing: the window went to another program', () => { setTool('select'); rollMark([0]); const g = knob('new', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; fxDown(p, 0, NO); rollUp(true); expect([said(), steps(), st().held]).toEqual(['', [], false]); });
  it('what is held is let go of when the song is another before it has moved: it was worked out from what was heard then', () => { slides('C-4', [4, 8, 'D-4']); const g = knob('end', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; fxDown(p, 0, NO); const { song } = trk(); trk().set({ song: { ...song, title: 'Another' } }); rollMove({ ...p, y: p.y - 3 }, NO); expect([st().held, ways(0), trk().song.title]).toEqual([false, '4-8 D-4', 'Another']); });
  it('at the scene’s end its knob is inside', () => { open({ 0: 'C-4 01 ...' }); slides('C-4', [12, 16, 'E-4']); expect(knob('end', 0).x).toBeLessThan(16 * PX); });
});

describe('the other slides of the note', () => {
  /** the speeds on the rows, with the way each goes */
  const speeds = (from: number, to: number): number[] => rowsAt().slice(from, to).map(r => (r.cmd === CMD.down ? -r.arg : r.cmd === CMD.up ? r.arg : 0));
  // (two notes up from row 2 on, and then to G-4, most of it on the row in the middle)
  beforeEach(() => { open({ 0: 'C-4 01 ...', 8: '--- .. 102', 9: '--- .. 130', 10: '--- .. 102', 14: '=== .. ...' }); slides('C-4', [2, 4, 'D-4']); });
  it('go to where they went, and as they did, whatever is done to one before them', () => {
    const was = ways(0), to = was.split(', ')[1], [a, b, c] = speeds(8, 11); expect(was).toMatch(/^2-4 D-4, 8-11 /); expect(b).toBeGreaterThan(8 * a);
    const now = (): void => { expect(ways(0).split(', ').pop()).toBe(to); const [x, y, z] = speeds(8, 11).map(Math.abs); expect(y).toBeGreaterThan(5 * Math.max(x, z)); };
    drag(knob('end', 0, 0), [[0, -4]]); expect(ways(0)).toMatch(/^2-4 A#3/); now(); expect(speeds(8, 11)[1]).toBeGreaterThan(b); undo(); expect(speeds(8, 11)).toEqual([a, b, c]);
    pickFx(2); key('Delete'); expect(ways(0)).toMatch(/^8-11/); now(); undo(); pickFx(2); key('ArrowUp', true); now(); undo(); fxChoose(5, CMD.down); expect(ways(0)).toMatch(/^2-4 D-4, 5-8 C-4/); now(); undo();
    lane(2, [[3, 0]]); expect(ways(0)).toMatch(/^5-7 D-4/); expect(speeds(8, 11)).toEqual([a, b, c]);
  });
  it('nor when it is so small that it goes as it is, or comes to where no note sounds, or over the end of one', () => {
    // (a sixth of a semitone down)
    open({ 0: '=== .. ...', 2: 'D#4 01 ...', 3: '--- .. 109', 5: '--- .. 201', 13: '=== .. ...' }); let to = own(rollHere())[0].bends[0].way[1][1]; lane(5, [[-3, 0]]); expect([rowsAt()[2].arg, own(rollHere())[0].bends[1].way[1][1]]).toEqual([1, to]);
    open({ 0: 'D-2 01 ...', 3: '=== .. ...', 5: 'D-2 01 206', 6: '--- .. 10C' }); to = own(rollHere())[1].bends[1].way[1][1]; pickFx(5); key('ArrowLeft'); expect(rowsAt()[4]).toMatchObject({ cmd: CMD.down, arg: 6 }); expect(own(rollHere())[1].bends.map(b => [b.row, b.way[1][1]])).toEqual([[6, to]]);
    // (two rows of it in the one, and one in the next)
    open({ 0: 'C-4 01 ...', 3: '--- .. 110', 4: '--- .. 111', 5: '--- .. 110', 8: 'C-4 01 ...', 12: '--- .. 120', 14: '=== .. ...' }); to = own(rollHere())[1].bends[0].way[1][1]; lane(4, [[3, 0]]); expect(rowsAt().slice(6, 9).map(r => r.arg)).toEqual([0x10, 0x11, 0x10]); expect(Math.abs(own(rollHere())[1].bends[1].way[1][1] - to)).toBeLessThanOrEqual(12); undo(); pickFx(3); for (let i = 0; i < 5; i++) key('ArrowRight'); expect(ways(8)).toMatch(/^8-11 E-4, 12-13 /); expect(rowsAt()[12].cmd).toBe(CMD.down); expect(Math.abs(own(rollHere())[1].bends[1].way[1][1] - to)).toBeLessThanOrEqual(12);
  });
  it('nor when one is chosen where the note dies away', () => {
    open({ 0: 'C-4 01 ...', 4: '=== .. ...', 6: '--- .. 120', 9: 'E-4 01 ...' }); const to = own(rollHere())[0].bends[0].way[1][1]; fxChoose(4, CMD.down); const [n] = own(rollHere()); expect(rowsAt()[4]).toMatchObject({ note: NOTE_OFF, cmd: CMD.down }); expect(n.bends.map(b => [b.row, b.last])).toEqual([[4, 4], [6, 6]]); expect(trkNoteAt(n.bends[0].way[1][1], 'pal')).toBeCloseTo(47, 0); expect(Math.abs(n.bends[1].way[1][1] - to)).toBeLessThanOrEqual(12);
  });
  it('nor when it is taken hold of in a round that the scene breaks off before they are heard', () => {
    // (a note that is glided to has another pitch to come from in each round: a slide drawn back to nothing is nothing in all of them)
    open({ 1: 'C-4 01 ...', 5: '--- .. 110', 7: '--- .. 210' }, { n: 8, long: 12 }); const to = own(rollHere())[0].bends.map(b => b.way[1][1]), all = own(rollHere()); expect([all.length, all[1].round, all[1].bends]).toEqual([2, 1, []]);
    rollMark([1]); const g = gripsNow(rollHere(), st(), 1, PX, H).find(x => x.i === 1 && x.kind === 'new')!; drag(g, [[0, 2]]); const [n] = own(rollHere()); expect(n.bends.map(b => b.row)).toEqual([2, 5, 7]); n.bends.slice(1).forEach((b, i) => expect(Math.abs(b.way[1][1] - to[i])).toBeLessThanOrEqual(12));
    open({ 0: 'G-2 01 322', 5: '=== .. ...' }, { n: 6, long: 8 }); const was = text(); rollMark([0]); const k = gripsNow(rollHere(), st(), 1, PX, H).find(x => x.i === 1 && x.kind === 'new')!; drag(k, [[0, 2], [0, 0]]); expect([text(), steps()]).toEqual([was, []]);
  });
  it('are taken hold of in a round where their rows are as long as in the first, for how far they go is counted by those', () => {
    open({ 0: 'C-4 01 ...', 1: '--- .. 110', 3: '--- .. 20C', 6: '=== .. ...', 7: '--- .. F08' }, { n: 8, long: 16 }); const all = own(rollHere()); expect(all[1].bends[0].way[1][1]).toBeGreaterThan(all[0].bends[0].way[1][1]); expect(gripsNow(rollHere(), st(), -1, PX, H).map(g => [g.i, g.k])).toEqual([[0, 0], [0, 1]]);
    const to = all[0].bends[1].way[1][1]; laneDown({ x: 9.3, y: 0.5, px: PX, h: 26 }, 0); rollMove({ x: 9.3, y: 0.5 - 17 / 26, px: PX, h: 26 }, NO); rollUp(); const [n] = own(rollHere()); expect(n.bends[0].way[1][1]).toBeGreaterThan(all[0].bends[0].way[1][1]); expect(Math.abs(n.bends[1].way[1][1] - to)).toBeLessThanOrEqual(12);
  });
  it('are where they went also past the end of the register, where it goes round', () => {
    open({ 0: 'C-1 01 ...', 2: '--- .. 2AC', 6: '--- .. 241', 12: '=== .. ...' }); const { arg } = rowsAt()[6]; expect(own(rollHere())[0].bends[0].way[1][1]).toBeLessThan(0); pickFx(2); key('ArrowRight'); expect(rowsAt()[3]).toMatchObject({ cmd: CMD.down, arg: 0xac }); expect(rowsAt()[6].arg).toBe(arg); key('ArrowRight', true); expect(rowsAt()[6].arg).toBe(arg);
  });
  it('that have nowhere to go any more are gone, and that is said', () => {
    open({ 0: 'C-4 01 ...', 14: '=== .. ...' }); slides('C-4', [2, 4, 'E-4'], [6, 8, 'G-4']); drag(knob('end', 0, 0), [[0, 3]]); expect([ways(0), said()]).toEqual(['2-4 G-4', 'A slide after it has nowhere to go now, and is gone']); undo(); expect(ways(0)).toBe('2-4 E-4, 6-8 G-4');
    fxChoose(4, CMD.down); expect(ways(0)).toBe('2-4 E-4, 4-6 D-4, 6-8 G-4'); expect(said()).toBe('');
  });
  it('one that gives up a row for another effect comes to where it went without it', () => {
    open({ 0: 'C-4 01 ...', 12: '--- .. 880', 14: '=== .. ...' }); slides('C-4', [2, 6, 'G-4']); const { song } = trk();
    lane(12, [[-8, 0]]); expect([text().match(/4: 880/)?.length, ways(0)]).toEqual([1, '2-6 G-4']); expect(said()).toBe('It took the place of: Slide up'); undo(); expect(trk().song).toBe(song);
    fxChoose(5, CMD.vibrato); expect(rowsAt()[2].cmd).toBe(CMD.vibrato);
  });
  it('a slide that is moved goes as many semitones from where the pitch is then', () => {
    open({ 0: 'C-4 01 ...', 15: '=== .. ...' }); slides('C-4', [2, 4, 'E-4'], [6, 8, 'D-4']); lane(2, [[8, 0]]); expect(ways(0)).toBe('6-8 D-4, 10-12 F#4'); undo(); lane(6, [[-6, 0]]); expect(ways(0)).toBe('0-2 A#3, 2-4 E-4');
    // (over the other one, of which what is left keeps the speed it had)
    undo(); const { arg } = rowsAt()[7]; lane(2, [[3, 0]]); expect(rowsAt()[7]).toMatchObject({ cmd: CMD.down, arg }); expect(ways(0)).toMatch(/^5-7 E-4, 7-8 /); undo(); expect(ways(0)).toBe('2-4 E-4, 6-8 D-4');
  });
});

describe('a note that sounds on', () => {
  /** a scene of a voice after another, each with a pattern of its own */
  function second(first: Record<number, string>, then: Record<number, string>, rows = 16): void {
    const of = (at: Record<number, string>) => { const p = newPattern(16); for (const [i, t] of Object.entries(at)) p.rows[+i] = rowOf(t); return p; };
    openTrkSong({ ...newSong(), instruments: [newInstrument('First')], patterns: [of(first), of(then)], scenes: [0, 1].map(k => ({ name: '', rows: k ? rows : 16, cells: [{ pattern: k, transpose: 0 }, null, null, null] })), loop: 0 }); setPref('view', 'roll'); trk().set({ scene: 1, cursor: { ch: 0, row: 0, col: 0 } });
  }
  const grips = (i: number) => gripsNow(rollHere(), st(), i, PX, H).filter(g => g.i === i);
  it('from the scene before has the slides of this one, and they are taken hold of like any', () => {
    second({ 0: 'C-4 01 ...' }, { 2: '--- .. 110', 3: '--- .. 110', 6: '--- .. 434', 10: 'E-4 01 ...' }); const [n] = own(rollHere()); expect([n.row, n.bends[0].row]).toEqual([-1, 2]); expect(grips(0).map(g => g.kind)).toEqual(['end', 'start', 'wave']);
    const g = grips(0)[0], to = trkNoteAt(inRegister(n.bends[0].way[2][1]), 'pal'); drag(g, [[0, 3]]); const w = own(rollHere())[0].bends[0].way; expect(trkNoteAt(w[w.length - 1][1], 'pal')).toBeCloseTo(Math.round(to) + 3, 1); expect([st().fx, steps()]).toEqual([2, ['Change a slide']]); expect(rowsAt()[2].arg).toBeGreaterThan(0x10);
    expect(sayFx(rollHere(), fxAt(2)!)).toBe('C4 to F#4'); key('ArrowDown'); expect(sayFx(rollHere(), fxAt(2)!)).toBe('C4 to F4'); drag(grips(0).find(x => x.kind === 'wave')!, [[0, 1]]); expect(rowsAt()[6].arg).toBe(0x36); fxChoose(8, CMD.up); expect(sayFx(rollHere(), fxAt(8)!)).toBe('F4 to G4');
  });
  it('into the next round of its pattern has the slides before the first note there', () => {
    open({ 1: '--- .. 110', 2: '--- .. 110', 5: 'C-4 01 ...' }, { n: 8, long: 32 }); const all = own(rollHere()); expect(all[0].bends.map(b => [b.row, b.round])).toEqual([[1, 1]]); const g = grips(0).find(x => x.kind === 'end')!; expect(g.x).toBeCloseTo(11 * PX, 5);
    drag(g, [[0, 1]]); expect(st().fx).toBe(1); expect(sayFx(rollHere(), fxAt(1)!)).toBe('C4 to E4'); drag(grips(0).find(x => x.kind === 'end')!, [[1, 0]]); expect(fxAt(1)?.last).toBe(3); expect(sayFx(rollHere(), fxAt(1)!)).toBe('C4 to E4'); pickFx(1); key('ArrowUp'); expect(sayFx(rollHere(), fxAt(1)!)).toBe('C4 to F4');
    // (it has rows in both rounds)
    rollMark([5]); expect(knob('new', 5).x).toBeCloseTo(8 * PX, 5); drag(knob('new', 5), [[0, 2]]); expect(fxItems().map(e => [e.row, e.last])).toEqual([[1, 3], [6, 7]]);
  });
  it('and a slide that the scene breaks off is taken hold of where all of it is heard', () => {
    open({ 0: 'C-4 01 ...', 2: '--- .. 110', 3: '--- .. 110', 4: '--- .. 110' }, { n: 8, long: 12 }); expect(own(rollHere()).map(n => n.bends.map(b => [b.row, b.last, b.round]))).toEqual([[[2, 4, 0]], [[2, 3, 1]]]); expect(gripsNow(rollHere(), st(), -1, PX, H).map(g => [g.kind, g.i])).toEqual([['end', 0]]);
    // (of the only one there is the rows after the scene's end are its too)
    open({ 0: 'C-4 01 ...', 8: '--- .. 110', 9: '--- .. 110', 10: '--- .. 110' }, { long: 10 }); drag(knob('end', 0), [[0, 3]]); expect(rowsAt()[10].cmd).toBe(0); undo(); drag(knob('end', 0), [], { button: 2 }); expect(text()).toBe('0:C-4/1');
    // (but not what comes after the pitch has been taken back to the note)
    open({ 0: 'C-4 01 ...', 8: '--- .. 110', 9: '--- .. 308', 10: '--- .. 110' }, { long: 9 }); drag(knob('end', 0), [[0, 3]]); expect(sayFx(rollHere(), fxAt(8)!)).toBe(`C4 to ${sayFx(rollHere(), fxAt(8)!).slice(6)}`); expect(rowsAt()[8].arg).toBeGreaterThan(0x10); expect(rowsAt()[10].arg).toBe(0x10); undo(); drag(knob('end', 0), [], { button: 2 }); expect(text()).toBe('0:C-4/1, 9: 308, 10: 110');
  });
  it('and so is one that begins at another pitch in a later round, for the rows before it are longer there', () => {
    open({ 0: 'C-4 01 ...', 1: '--- .. 110', 3: '--- .. F08', 5: '--- .. 10C', 7: '--- .. 208' }, { n: 8, long: 16 }); const all = own(rollHere()); expect(all.map(n => n.bends.length)).toEqual([3, 3]); expect(all[1].bends[1].way[0][1]).toBeGreaterThan(all[0].bends[1].way[0][1]);
    expect(gripsNow(rollHere(), st(), -1, PX, H).map(g => [g.i, g.k])).toEqual([[0, 0], [0, 1], [0, 2]]);
  });
  it('and one that is held in a round the scene breaks off can be moved to where only the first has it, and the others stay', () => {
    // (the lane has it in both rounds, and the second is over after eight rows)
    open({ 1: '--- .. 1BF', 3: 'F-4 01 123', 4: '--- .. 225', 11: '=== .. ...', 13: '--- .. 20E' }, { long: 24, speed: [8, 4] }); lane(20, [[6, 0]]); expect(text()).toBe('1: 1BF, 3:F-4/1 123, 10: 225, 11:===, 13: 20E'); lane(10, [[-6, 0]]); expect(text()).toBe('1: 1BF, 3:F-4/1 123, 4: 225, 11:===, 13: 20E');
    // (and from the rows before the note, in the next round, to its own row: as many semitones, and those after it go where they went)
    open({ 1: '--- .. 110', 3: '--- .. 20C', 6: 'C-4 01 ...', 7: '--- .. 118' }, { n: 8, long: 24 }); const goes = () => own(rollHere()).find(n => n.row === 6)!.bends.flatMap(b => (b.row === 7 || b.row === 1 ? [b.way[b.way.length - 1][1]] : [])), was = goes(); lane(11, [[3, 0]]); expect(text()).toBe('1: 110, 6:C-4/1 20A, 7: 122'); expect(goes()).toEqual(was);
  });
  it('that comes to lie over the note’s own beginning as the pattern goes round leaves nothing where it was', () => {
    open({ 1: '--- .. 245', 3: '--- .. 20E', 4: '--- .. 20D', 6: 'A#4 01 203', 7: '=== .. ...' }, { n: 8, long: 16, speed: [3, 3] }); const goes = () => own(rollHere()).find(n => n.row === 6)!.bends.find(b => b.row === 1)!.way.map(w => w[1]).slice(-1)[0], to = goes(); pickFx(3); key('ArrowRight'); key('ArrowRight');
    expect(text()).toMatch(/^1: 2.., 5: 20E, 6:A#4\/1 20D, 7:===$/); expect(Math.abs(goes() - to)).toBeLessThanOrEqual(6); expect(said()).toBe('It took the place of: Slide down');
  });
});

describe('a glide', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 4: 'G-4 01 ...', 8: '=== .. ...' }));
  it('is drawn from the beginning of a note that another one goes on to, as far as the pitch is to come there', () => {
    expect(() => knob('glide', 4)).toThrow(); rollMark([4]); drag(knob('glide', 4), [[2, 0]]);
    const s = fxSlide(rollHere(), fxAt(4)!)!; expect([s.from, s.to].map(Math.round)).toEqual([noteOf('C-4'), noteOf('G-4')]); expect(s.rows).toBeGreaterThan(1.8); expect(s.rows).toBeLessThanOrEqual(2);
    expect([steps(), st().fx]).toEqual([['Draw a glide'], 4]); undo(); expect([text(), st().at]).toEqual(['0:C-4/1, 4:G-4/1, 8:===', [4]]);
  });
  it('takes longer or shorter by its knob, and far left it is there at once', () => {
    rollMark([4]); drag(knob('glide', 4), [[2, 0]]); const { arg } = rowsAt()[4]; drag(knob('glide', 4), [[1, 0]]); expect(rowsAt()[4].arg).toBeLessThan(arg); expect(fxSlide(rollHere(), fxAt(4)!)!.rows).toBeCloseTo(3, 0);
    drag(knob('glide', 4), [[-9, 0]]); expect(rowsAt()[4]).toMatchObject({ cmd: CMD.glide, arg: 0 }); expect(sayFx(rollHere(), fxAt(4)!)).toBe('at once'); drag(knob('glide', 4), [[1, 0]]); expect(fxSlide(rollHere(), fxAt(4)!)!.rows).toBeCloseTo(1, 0);
  });
  it('is not there for a note that nothing goes on to, or that is at the same pitch', () => { open({ 0: 'C-4 01 ...', 3: '=== .. ...', 4: 'G-4 01 ...', 8: 'G-4 01 ...' }); for (const row of [0, 4, 8]) { rollMark([row]); expect(() => knob('glide', row)).toThrow(); } });
  it('goes on with the sound of the note before, and that is said', () => { open({ 0: 'C-4 01 ...', 4: 'G-4 02 ...', 8: '=== .. ...' }); rollMark([4]); drag(knob('glide', 4), [[2, 0]]); expect(said()).toBe('It goes on with the sound of the note before: First'); expect(rollBlocks().map(b => b.ins)).toEqual([1, 1]); pickFx(4); key('Delete'); expect(text()).toBe('0:C-4/1, 4:G-4/2, 8:==='); });
  it('is heard as long as the note was, where the one before had a cut that it never came to: that is gone, and it is said', () => {
    // (rows of six frames, and a cut after ten)
    for (const by of [() => { rollMark([4]); drag(knob('glide', 4), [[2, 0]]); }, () => fxChoose(4, CMD.glide)]) {
      open({ 0: 'C-4 01 ...', 3: '--- .. E0A', 4: 'G-4 01 ...', 8: '=== .. ...' }); const { song } = trk();
      by(); expect(rowsAt()[3].cmd).toBe(0); expect(rowsAt()[4].cmd).toBe(CMD.glide); expect(own(rollHere()).map(n => [n.at, n.to])).toEqual([[0, 4], [4, 8]]);
      expect(said()).toBe('The cut before it is gone: it would have ended this note too'); undo(); expect(trk().song).toBe(song);
    }
  });
  it('a click on the knob of one that is not there says what it is for, but with Draw a note is put there, and drawn up or down it is one', () => {
    setTool('select'); rollMark([4]); drag(knob('glide', 4), []); expect(said()).toBe('Drag it to the right: the pitch glides here from the note before'); expect(steps()).toEqual([]);
    setTool('draw'); rollMark([4]); expect(fxHint({ grip: knob('glide', 4), lane: null, tool: 'draw' }, rollHere())).toBe('Drag to the right: the pitch glides here from the note before. Click: a note here'); drag(knob('glide', 4), []); expect([rowsAt()[4], steps()]).toMatchObject([{ note: noteOf('F#4'), cmd: 0 }, ['Draw a note']]); undo(); rollMark([4]); drag(knob('glide', 4), [[0.2, -2]]); expect([rowsAt()[4], steps()]).toMatchObject([{ note: noteOf('E-4'), cmd: 0 }, ['Draw a note']]);
  });
});

describe('a vibrato', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 2: '--- .. 434', 12: '=== .. ...' }));
  it('is deeper and slower by its first top', () => {
    drag(knob('wave', 0), [[0, 1]]); expect(rowsAt()[2].arg).toBe(0x36); drag(knob('wave', 0), [[1, 0]]); expect(rowsAt()[2].arg).toBe(0x66); expect([steps(), st().fx]).toEqual([['Change a vibrato', 'Change a vibrato'], 2]);
    drag(knob('wave', 0), [[-20, 0], [-20, 20]]); expect(rowsAt()[2].arg).toBe(0x1f); drag(knob('wave', 0), [[0, -40]]); expect(rowsAt()[2].arg).toBe(0x11);
  });
  it('is taken away there too', () => { drag(knob('wave', 0), [], { button: 2 }); expect(text()).toBe('0:C-4/1, 12:==='); });
  it('that comes as the note is let go has no knob on it', () => { open({ 0: 'C-4 01 ...', 4: '=== .. 434' }); expect(() => knob('wave', 0)).toThrow(); expect(fxItems().map(e => e.row)).toEqual([4]); open({ 0: 'C-4 01 ...', 3: '--- .. 434', 4: '=== .. ...' }); expect(knob('wave', 0).k).toBe(0); });
});

describe('the lane', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 4: '--- .. 880', 6: '--- .. 434', 8: 'E-4 01 ...', 12: 'G-4 01 C03' }));
  it('knows what is on a row, also where a sign is wider than its row', () => {
    const at = (x: number, px = PX) => laneAt(rollHere(), { x, px }).item; expect([at(4.5), at(5.5), at(6.1), at(3.9), at(99), at(-3)]).toEqual([4, -1, 6, -1, -1, -1]); expect([at(5.2, 8), at(5.9, 8)]).toEqual([4, -1]);
  });
  it('goes round with its pattern', () => { open({ 2: '--- .. 880' }, { n: 8, long: 32 }); expect(laneAt(rollHere(), { x: 18.2, px: PX })).toEqual({ row: 2, x: 18, item: 2 }); lane(18, [[1, 0]]); expect(text()).toBe('3: 880'); });
  it('a click on a free row opens the list for it, and what is chosen is put there and its box opens', () => {
    lane(2); expect(useTrkEdit.getState().commands).toEqual({ ...BOX, place: { pattern: 0, row: 2, pick: true } }); fxChoose(2, CMD.vibrato); expect(rowsAt()[2]).toMatchObject({ cmd: CMD.vibrato }); expect([st().fx, st().box, steps()]).toEqual([2, BOX, ['Put: vibrato']]);
  });
  it('a click on a sign opens its box, and one more closes it', () => { lane(4); expect([st().fx, st().box]).toEqual([4, BOX]); useRoll.setState({ box: null }); lane(4, [], { away: true }); expect([st().fx, st().box]).toEqual([4, null]); lane(6, [], { away: true }); expect([st().fx, st().box]).toEqual([6, BOX]); expect(steps()).toEqual([]); });
  it('a double click opens what a click does: its second press has put that away', () => {
    const p = { x: 4.3, y: 0.5, px: PX, h: 26 }; lane(4); useRoll.setState({ box: null }); lane(4, [], { away: true }); laneDouble(p); expect([st().fx, st().box]).toEqual([4, BOX]); useRoll.setState({ box: null }); laneDouble({ ...p, x: 2.3 }); expect(useTrkEdit.getState().commands?.place?.row).toBe(2);
    useTrkEdit.setState({ commands: null }); setTool('erase'); laneDouble(p); expect([st().box, useTrkEdit.getState().commands]).toEqual([null, null]);
  });
  it('let go by nobody nothing opens', () => { for (const x of [4.3, 2.3]) { laneDown({ x, y: 0.5, px: PX, h: 26 }, 0); rollUp(true); expect([st().box, useTrkEdit.getState().commands]).toEqual([null, null]); } });
  it('a glide with another speed on the rows after its note goes to another note with as many of them as there is room for', () => {
    open({ 0: 'C-4 01 ...', 2: 'E-4 01 340', 3: '--- .. 320', 4: '--- .. 310', 8: 'C-4 01 ...', 10: 'G-4 01 ...', 15: 'C-4 01 ...' }); pickFx(2); expect(fxAt(2)?.last).toBe(4);
    key('ArrowRight'); expect(text()).toBe('0:C-4/1, 2:E-4/1, 8:C-4/1 340, 9: 320, 10:G-4/1, 15:C-4/1'); key('ArrowRight'); expect(rowsAt().slice(10, 13).map(r => r.arg)).toEqual([0x40, 0x20, 0x10]); key('ArrowRight'); expect(text()).toBe('0:C-4/1, 2:E-4/1, 8:C-4/1, 10:G-4/1, 15:C-4/1 340'); for (let i = 0; i < 3; i++) key('ArrowLeft'); expect(text()).toBe('0:C-4/1, 2:E-4/1 340, 3: 320, 4: 310, 8:C-4/1, 10:G-4/1, 15:C-4/1');
  });
  it('goes no further than the scene plays of the pattern', () => { open({ 0: 'C-4 01 ...', 2: '--- .. 880', 4: 'E-4 01 C03', 12: 'G-4 01 ...' }, { long: 8 }); lane(2, [[99, 0]]); expect(rowsAt()[7].cmd).toBe(CMD.pulse); lane(4, [[3, 0]]); expect(rowsAt()[4].cmd).toBe(CMD.late); pickFx(7); key('ArrowRight'); expect(said()).toBe('It is on the last row already'); });
  it('one drawn along comes to another row, what it passes is there again, and it is one step', () => {
    lane(4, [[2, 0], [3, 0]]); expect(text()).toBe('0:C-4/1, 6: 434, 7: 880, 8:E-4/1, 12:G-4/1 C03'); expect([steps(), st().fx, said()]).toEqual([['Move an effect'], 7, '']); undo(); expect(st().fx).toBe(4);
    lane(4, [[2, 0]]); expect(text()).toBe('0:C-4/1, 6: 880, 8:E-4/1, 12:G-4/1 C03'); expect(said()).toBe('It took the place of: Vibrato'); undo(); lane(4, [[99, 0]]); expect(rowsAt()[15].cmd).toBe(CMD.pulse); lane(15, [[-99, 0]]); expect(rowsAt()[0].cmd).toBe(CMD.pulse);
  });
  it('on the grid, or with Alt on each row', () => { setPref('sizes', { rollGrid: 4 }); lane(4, [[1.7, 0]]); expect(steps()).toEqual([]); lane(4, [[2.3, 0]]); expect(rowsAt()[8].cmd).toBe(CMD.pulse); undo(); lane(4, [[1, 0]], { mods: ALT }); expect(rowsAt()[5].cmd).toBe(CMD.pulse); });
  it('one that is for the beginning of a note goes from note to note', () => { lane(12, [[-3, 0]]); expect(text()).toBe('0:C-4/1, 4: 880, 6: 434, 8:E-4/1 C03, 12:G-4/1'); lane(8, [[-7, 0]]); expect(rowsAt()[0].cmd).toBe(CMD.late); });
  it('drawn up and down has more or less of its value', () => {
    lane(4, [[0, 12]]); expect(rowsAt()[4].arg).toBe(0x8a); lane(4, [[0, -999]]); expect(rowsAt()[4].arg).toBe(0); lane(6, [[0, 16]]); expect(rowsAt()[6].arg).toBe(0x36); lane(12, [[0, -8]]); expect(rowsAt()[12].arg).toBe(2); expect(steps()).toEqual(['Change: pulse width', 'Change: pulse width', 'Change: vibrato', 'Change: late note']);
  });
  it('a slide goes higher and lower by semitones, and along with all its rows', () => {
    open({ 0: 'C-4 01 ...', 8: '=== .. ...' }); slides('C-4', [2, 5, 'E-4']); lane(3, [[0, 16]]); expect(ways(0)).toBe('2-5 F#4'); lane(3, [[0, -64]]); expect(ways(0)).toBe('2-5 A#3'); undo(); lane(2, [[2, 0]]); expect(ways(0)).toBe('4-7 F#4'); lane(4, [[0, -48]]); expect([text(), said()]).toEqual(['0:C-4/1, 8:===', 'It goes nowhere now: the slide is gone']);
  });
  it('a slide that comes to another note goes as many semitones there', () => {
    open({ 0: 'C-3 01 ...', 8: 'A-5 01 ...' }); slides('C-3', [2, 4, 'E-3']); lane(2, [[8, 0]]); expect([ways(0), ways(8)]).toEqual(['', '10-12 C#6']); lane(10, [[-8, 0]]); expect([ways(0), ways(8)]).toEqual(['2-4 E-3', '']);
  });
  it('the right button takes away all that it is drawn over, and on a free row there is a menu', () => {
    lane(4, [[2, 0]], { button: 2 }); expect(text()).toBe('0:C-4/1, 8:E-4/1, 12:G-4/1 C03'); expect(steps()).toEqual(['Take away effects']); expect(laneMenu()).toBeNull(); undo();
    laneDown({ x: 2.4, y: 0.5, px: PX, h: 26 }, 2); expect(laneMenu()).toMatchObject({ row: 2, item: -1 }); expect(st().held).toBe(false); expect(laneMenu()).toBeNull(); setTool('erase'); lane(6); expect(rowsAt()[6].cmd).toBe(0); setTool('draw');
  });
  it('in a voice with no pattern makes one for what is chosen', () => { trk().set({ cursor: { ch: 1, row: 0, col: 0 } }); lane(3); fxChoose(3, CMD.volume); expect(rollHere().pattern).toBe(1); expect(fxItems().map(e => [e.row, e.cmd])).toEqual([[3, CMD.volume]]); undo(); expect(rollHere().pattern).toBe(-1); lane(3, [], { button: 2 }); expect(rollHere().pattern).toBe(-1); });
  it('says what is under the pointer', () => { laneOver({ x: 4.2, y: 0, px: PX, h: 26 }); expect(st().lane?.item).toBe(4); expect(fxHint(st(), rollHere())).toBe('Pulse width: 50% wide. Click: set it. Drag: along, or up and down (wider, narrower)'); laneOver({ x: 2, y: 0, px: PX, h: 26 }); expect(fxHint(st(), rollHere())).toBe('Click: an effect on this row'); laneOver(null); expect(st().lane).toBeNull(); expect(fxHint(st(), rollHere())).toBe(''); });
});

describe('what is chosen in the list', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 8: 'G-4 01 ...', 14: '=== .. ...' }));
  it('a slide goes two semitones over a beat, and no further than the note', () => { fxChoose(2, CMD.up); expect(ways(0)).toBe('2-6 D-4'); fxChoose(12, CMD.down); expect(ways(8)).toBe('12-14 F-4'); });
  it('turned into one the other way it is as long, and None takes away all of it', () => { fxChoose(2, CMD.up); fxChoose(3, CMD.down); expect(ways(0)).toBe('2-6 A#3'); fxChoose(4, 0); expect(text()).toBe('0:C-4/1, 8:G-4/1, 14:==='); expect(steps()).toEqual(['Put: slide up', 'Put: slide down', 'Take away an effect']); expect(st().fx).toBe(-1); });
  it('before another slide of the note: that goes to where it went', () => { slides('C-4', [5, 8, 'E-4']); fxChoose(2, CMD.down); expect(ways(0)).toBe('2-5 A#3, 5-8 E-4'); fxChoose(2, 0); expect(ways(0)).toMatch(/^5-8/); });
  it('another effect in place of a slide stands where that began', () => { fxChoose(2, CMD.up); fxChoose(4, CMD.vibrato); expect(fxItems().map(e => [e.row, e.cmd])).toEqual([[2, CMD.vibrato]]); });
  it('a glide comes to its note in two rows, and one that nothing goes on to has the speed of the list', () => { fxChoose(8, CMD.glide); expect(fxSlide(rollHere(), fxAt(8)!)!.rows).toBeCloseTo(2, 0); fxChoose(0, CMD.glide); expect(rowsAt()[0].cmd).toBe(CMD.glide); });
  it('for a note that is marked it stays marked, and no box opens; but from the lane the effect is picked, whatever is marked', () => {
    rollMark([8]); fxChoose(8, CMD.late); expect([st().at, st().fx, st().box, rowsAt()[8].cmd]).toEqual([[8], -1, null, CMD.late]); fxChoose(8, CMD.late); expect(st().box).toBeNull(); expect(steps()).toHaveLength(1);
    newFx(2, BOX); expect(st().at).toEqual([8]); fxChoose(2, CMD.pulse, true); expect([st().at, st().fx, st().box]).toEqual([[], 2, BOX]); rollMark([8]); fxChoose(8, CMD.late, true); expect([st().at, st().fx, st().box]).toEqual([[], 8, BOX]);
  });
  it('a note that has no row left for its end sounds on, and that is said', () => { open({ 0: 'C-4 01 ...', 15: 'E-4 01 E03' }); expect(rollBlocks().map(b => b.open)).toEqual([false, false]); fxChoose(15, CMD.vibrato); expect([rowsAt()[15].cmd, rollBlocks()[1].open, said()]).toEqual([CMD.vibrato, true, 'The note sounds on past the end now: its last rows are taken']); });
  it('a cut that is a note’s end is not taken away: the note’s end is drawn', () => {
    const ENDS = 'This cut is where the note ends, as the pattern does: drag the note’s end for another length'; open({ 0: 'C-4 01 ...', 15: 'E-4 01 E03' }); const { song } = trk();
    rollMark([15]); fxChoose(15, 0); expect([trk().song, said()]).toEqual([song, ENDS]); fxArg(15, 4); expect(rowsAt()[15].arg).toBe(4); pickFx(15); key('Delete'); expect([rowsAt()[15].cmd, said()]).toEqual([CMD.cut, ENDS]); lane(15, [], { button: 2 }); expect(rowsAt()[15].cmd).toBe(CMD.cut);
  });
  it('the same once more opens the box of what is there', () => { fxChoose(2, CMD.pulse); useRoll.setState({ box: null }); fxChoose(2, CMD.pulse); expect([st().box, steps()]).toEqual([BOX, ['Put: pulse width']]); });
  it('a cut on the last row is the note’s end, and is still in the hand', () => { open({ 0: 'C-4 01 ...' }); fxChoose(15, CMD.cut); expect([said(), st().fx, fxItems()]).toEqual(['The note ends here now, as the pattern does', 15, []]); key('ArrowLeft'); expect(fxItems().map(e => e.row)).toEqual([14]); expect(st().fx).toBe(14); });
});

describe('the picked one', () => {
  beforeEach(() => open({ 0: 'C-4 01 ...', 2: '--- .. 880', 4: '--- .. 434', 8: 'E-4 01 ...', 12: '=== .. ...' }));
  it('goes along with the arrows, over the others, and all of it is one step to undo', () => { const { song } = trk(); pickFx(2); for (let i = 0; i < 3; i++) key('ArrowRight'); expect(text()).toBe('0:C-4/1, 4: 434, 5: 880, 8:E-4/1, 12:==='); expect([st().fx, steps()]).toEqual([5, ['Move an effect']]); undo(); expect(trk().song).toBe(song); expect(st().fx).toBe(2); });
  it('as far as there are rows', () => { pickFx(2); key('ArrowLeft'); key('ArrowLeft'); key('ArrowLeft'); expect([st().fx, said()]).toEqual([0, 'It is on the first row already']); });
  it('has more or less of its value with ↑ and ↓', () => { pickFx(2); key('ArrowUp'); expect(rowsAt()[2].arg).toBe(0x81); key('ArrowDown', true); expect(rowsAt()[2].arg).toBe(0x79); expect(steps()).toHaveLength(1); });
  it('a slide: a semitone, an octave with Shift, and longer and shorter with Shift and the side arrows', () => {
    open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [2, 5, 'E-4']); pickFx(2); key('ArrowUp'); expect(ways(0)).toBe('2-5 F-4'); key('ArrowUp', true); expect(ways(0)).toBe('2-5 F-5'); key('ArrowRight', true); expect(ways(0)).toBe('2-6 F-5'); key('ArrowLeft', true); key('ArrowLeft', true); expect(ways(0)).toMatch(/^2-4/); key('ArrowRight'); expect(ways(0)).toMatch(/^3-5/); for (let i = 0; i < 3; i++) key('ArrowLeft', true); expect(said()).toBe('No slide is shorter than a row');
  });
  it('a slide that has too little time for more says so, and that press does not count', () => {
    open({ 0: 'C-6 01 ...', 12: '=== .. ...' }); slides('C-6', [2, 3, 'D-6']); pickFx(2); const n = steps().length; let last = '';
    for (let i = 0; i < 20 && !said().includes('no time'); i++) key('ArrowUp'); last = text(); expect(said()).toMatch(/^It comes to .*: there is no time for more in so few rows$/); for (let i = 0; i < 9; i++) key('ArrowUp'); expect(text()).toBe(last); expect(steps().length).toBe(n + 1);
    key('ArrowDown'); expect(text()).not.toBe(last); expect(said()).toBe(''); key('ArrowUp'); expect(text()).toBe(last);
    // (longer it goes as far as it was asked to)
    slideSet({ by: 12 }); expect(said()).toMatch(/^It comes to .*: a longer slide goes further$/); slideSet({ rows: 4 }); expect(ways(0)).toBe('2-6 C-7'); undo(); undo(); key('ArrowLeft', true); expect(said()).toBe('No slide is shorter than a row');
  });
  it('a slide goes over to the other way past where it begins, and is never gone by an arrow', () => {
    open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [2, 5, 'D-4']); pickFx(2); const was: string[] = []; for (let i = 0; i < 4; i++) { key('ArrowDown'); was.push(ways(0)); } expect(was).toEqual(['2-5 C#4', '2-5 B-3', '2-5 A#3', '2-5 A-3']); expect(st().fx).toBe(2); for (let i = 0; i < 4; i++) key('ArrowUp'); expect(ways(0)).toBe('2-5 D-4');
  });
  it('a slide made longer and shorter again is as it was, whatever the speeds of its rows', () => {
    open({ 0: 'C-4 01 ...', 3: '--- .. 104', 4: '--- .. 131', 12: '=== .. ...' }); const was = text(); pickFx(3); key('ArrowRight', true); key('ArrowRight', true); expect(ways(0)).toMatch(/^3-7/); key('ArrowLeft', true); key('ArrowLeft', true); expect(text()).toBe(was);
    for (let i = 0; i < 9; i++) key('ArrowRight', true); expect([ways(0).slice(0, 4), said()]).toEqual(['3-12', 'No room for it to be longer']);
  });
  it('a glide takes longer and shorter', () => { fxChoose(8, CMD.glide); key('ArrowRight', true); expect(fxSlide(rollHere(), fxAt(8)!)!.rows).toBeCloseTo(3, 0); for (let i = 0; i < 4; i++) key('ArrowLeft', true); expect(rowsAt()[8].arg).toBe(0); expect(said()).toBe('The pitch is there at once already'); pickFx(2); key('ArrowRight', true); expect(said()).toBe('Only slides and glides have a length'); });
  it('goes with Delete, lets go with Escape and opens with Enter', () => { pickFx(4); key('Enter'); expect(st().box).toEqual(BOX); key('Escape'); expect([st().fx, st().box]).toEqual([-1, null]); pickFx(4); key('Delete'); expect([rowsAt()[4].cmd, st().fx, steps()]).toEqual([0, -1, ['Take away: vibrato']]); });
  it('leaves the other keys to the notes, and has none when it is not shown', () => { pickFx(4); const { song } = trk(); key('ArrowUp', false, true); key('PageDown'); expect([trk().song, st().fx]).toEqual([song, 4]); showFx(false); expect(st().fx).toBe(-1); });
  it('and marked notes: only one of them at a time', () => { pickFx(4); rollMark([8]); expect([st().fx, st().at]).toEqual([-1, [8]]); pickFx(2); expect([st().fx, st().at]).toEqual([2, []]); });
  it('is let go when it is gone, and as another voice is shown', () => { pickFx(4); trk().set({ cursor: { ch: 1, row: 0, col: 0 } }); expect(st().fx).toBe(-1); });
});

describe('the box and the foot', () => {
  it('set a slide by semitones and rows', () => { open({ 0: 'C-4 01 ...', 8: '=== .. ...' }); slides('C-4', [2, 5, 'E-4']); pickFx(2); slideSet({ by: -5 }); expect(ways(0)).toBe('2-5 G-3'); slideSet({ rows: 2 }); expect(ways(0)).toBe('2-4 G-3'); slideSet({ rows: 99 }); expect([ways(0), said()]).toEqual(['2-8 G-3', 'The note ends there']); slideSet({ by: 0 }); expect(ways(0)).toBe('2-8 G-3'); expect(steps()).toEqual(['Change a slide', 'Change a slide', 'Change a slide']); });
  it('and no further than to the next one', () => { open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [2, 4, 'E-4'], [6, 8, 'C-4']); pickFx(2); slideSet({ rows: 9 }); expect([ways(0), said()]).toEqual(['2-6 E-4, 6-8 C-4', 'The next one begins there']); openFx(2); expect(st().box).toEqual(BOX); });
  it('a glide by rows', () => { open({ 0: 'C-4 01 ...', 4: 'E-4 01 320', 8: '=== .. ...' }); pickFx(4); glideSet(2); expect(fxSlide(rollHere(), fxAt(4)!)!.rows).toBeCloseTo(2, 0); glideSet(0); expect(rowsAt()[4].arg).toBe(0); });
  it('know what was chosen there, also where the SID comes only near it: in the bass, and where a glide has little way to go', () => {
    const semis = [1, 2, 3, 4, 5, 7, 12], longs = [0, 1, 2, 4];
    for (const [a, b] of [['C-1', 'E-1'], ['A-1', 'G#1'], ['C-2', 'C-3'], ['D-2', 'E-2'], ['C-4', 'G-4'], ['A-6', 'B-6']]) for (const speed of [3, 6]) {
      open({ 0: `${a} 01 ...`, 8: `${b} 01 340`, 14: '=== .. ...' }, { speed: [speed, speed] });
      for (const v of longs) {
        pickFx(8); glideSet(v); const e = fxAt(8)!, now = glideNow(rollHere(), e, longs), took = fxSlide(rollHere(), e)?.rows ?? 0;
        // (one that is there in another time than was asked is told as that, where that is one of the choices)
        expect(now, `${a} to ${b} in ${v}: ${took}`).toBe(longs.reduce((x, y) => (Math.abs(y - took) < Math.abs(x - took) ? y : x)));
        if (Math.abs(took - v) < 0.5) expect(now).toBe(v);
      }
      // (a slide in four rows)
      fxChoose(1, CMD.up); slideSet({ rows: 4 });
      for (const v of semis) for (const way of [1, -1]) {
        slideSet({ by: way * v }); const e = fxAt(st().fx), far = e && fxSlide(rollHere(), e);
        if (e && far && Math.abs(Math.abs(far.by) - v) < 0.5) expect(semisNow(rollHere(), e, semis), `${a} by ${way * v}: ${far.by}`).toBe(v);
      }
      if (st().fx < 0) fxChoose(1, CMD.up);
    }
    // (what is none of them is none)
    open({ 0: 'C-4 01 ...', 8: '=== .. ...' }); slides('C-4', [2, 5, 'F#4']); expect(semisNow(rollHere(), fxAt(2)!, semis)).toBe(-1); expect(semisNow(rollHere(), fxAt(2)!, [6])).toBe(6);
  });
  it('and a value on all the rows of a slide', () => { open({ 2: '--- .. 110', 3: '--- .. 120', 5: '--- .. 880' }); fxArg(3, 9); expect(text()).toBe('2: 109, 3: 109, 5: 880'); fxArg(5, 1); expect(rowsAt()[5].arg).toBe(1); fxArg(9, 1); expect(rowsAt()[9].cmd).toBe(0); });
});

it('the switch is kept with the other sizes of the page', () => { showFx(false); expect(trk().sizes.rollFx).toBe(0); showFx(true); expect(fxShown()).toBe(true); expect(fxShown({ sizes: {} })).toBe(true); });

describe('whatever is pressed, dragged and chosen', () => {
  const notes = (rows: readonly TrkRow[]): string => rows.flatMap((r, i) => (r.note > 0 && r.note <= NOTE_MAX ? [`${i}:${r.note}`] : [])).join(' ');
  /** all there is, drawn and said */
  function look(px: number, lh: number, log: () => string): void {
    const h = rollHere(), all = h.samples ? [] : own(h), out: string[] = [];
    for (const g of gripsNow(h, st(), 0, px, lh)) out.push(`${g.x} ${g.y}`, fxHint({ grip: g, lane: null, tool: 'draw' }, h));
    for (const e of laneItems(h, st().fx)) out.push(sayFx(h, e), fxBeside(h, e), JSON.stringify(fxSign(e.cmd, e.arg)), fxHint({ grip: null, lane: { row: e.row, x: e.row, item: e.row }, tool: 'draw' }, h));
    for (const n of all) out.push(...fxLines(n, h.song.clock).flatMap(l => l.way.flat()).map(String), ...n.swings.map(s => swingWay(n, s, h.song.clock, 6, px, lh).d));
    expect(out.filter(x => /NaN|Infinity|undefined/.test(x)), log()).toEqual([]);
  }
  it('the notes stay, a drag is one step, Escape and the way home leave nothing, and the other notes sound as they did', () => {
    let drags = 0, others = 0, drawn = 0, beside = 0;
    for (let seed = 0; seed < 220; seed++) {
      const d = dice(seed), some = randomSong(d, { speeds: d.p(0.4), ties: d.p(0.6), dense: d.of([0.1, 0.2, 0.35]) }), clock = d.of(['pal', 'ntsc'] as const);
      // (in every other one more slides, several to a note)
      const made = seed & 2 ? { ...some, patterns: some.patterns.map(p => ({ ...p, rows: p.rows.map(r => (r.cmd || d.p(0.6) ? r : { ...r, cmd: d.of([CMD.up, CMD.down]), arg: 1 + d.n(40) })) })) } : some;
      // (with a second SID the same patterns in its voices)
      const song: TrkSong = d.p(0.6) ? { ...made, clock } : { ...made, clock, sids: 2, scenes: made.scenes.map(x => ({ ...x, cells: [...x.cells.slice(0, 3), x.cells[1], x.cells[0], null, x.cells[3]] })) }, px = d.of([5, 13, 26]), lh = d.of([8, 13, 20]), trail: string[] = [];
      rollUp(); openTrkSong(song); setPref('view', 'roll'); setPref('sizes', { rollGrid: d.of([1, 1, 2, 4]) }); trk().set({ scene: d.n(song.scenes.length), cursor: { ch: d.of(song.sids === 2 ? [0, 0, 1, 3, 4, 6] : [0, 0, 0, 1, 3]), row: 0, col: 0 } }); useRoll.setState({ tool: seed & 1 ? 'draw' : 'select', at: [], fx: -1, box: null, said: null });
      const log = () => `song ${seed}, ${px} × ${lh}: ${trail.join('; ')}\n${text()}`;
      for (let step = 0; step < 14; step++) {
        const h = rollHere(), was = trk().song, before = rowsAt(), n0 = trk().past.length, heard = h.samples ? [] : own(h), what = h.pattern < 0 ? 7 : d.n(8), items = fxItems(h);
        let held = -2, one = true;
        const esc = () => { rollCancel(); trail.push('esc'); expect(trk().song, log()).toBe(was); expect(trk().past.length, log()).toBe(n0); }, home = (p: RollPoint) => { rollMove(p, NO); trail.push('home'); expect(text(), log()).toBe(text(before)); rollUp(); expect(trk().past.length, log()).toBe(n0); };
        if (what < 3 && !h.samples) {
          const b = d.p(0.4) ? d.of(rollBlocks(h).filter(x => x.row < h.long)) : undefined; if (b) rollMark([b.row]);
          const g = d.of(gripsNow(rollHere(), st(), d.n(Math.max(1, heard.length)), px, lh)), p = g && { x: g.x / px, y: g.y / lh, px, h: lh };
          if (!g) continue;
          if (!fxDown(p, 0, NO)) continue;
          // (where two lie on each other it can be another one)
          held = own(h)[st().grip!.i].row; trail.push(`${st().grip!.kind} of ${held}`); drags++;
          for (let i = d.n(4); i >= 0; i--) { const q = { ...p, x: p.x + (d.p(0.7) ? d.n(120) / 10 - 6 : 0), y: p.y + (d.p(0.7) ? d.n(20) - 10 : 0) }; trail.push(`to ${(q.x - p.x).toFixed(1)} ${q.y - p.y}`); rollMove(q, d.p(0.2) ? ALT : NO); look(px, lh, log); }
          // (a note that is drawn from there stays where it is drawn back to)
          if (d.p(0.2) && trk().past[trk().past.length - 1]?.what !== 'Draw a note') home(p); else if (d.p(0.15)) esc();
          rollUp();
        } else if (what < 5) {
          const p = { x: d.n(100) / 100 * h.long, y: 0.5, px, h: 26 }, button = d.p(0.15) ? 2 : 0, { row } = laneAt(h, p), n = d.n(4); trail.push(`lane ${p.x.toFixed(1)} ${button}`); laneOver(p); laneDown(p, button);
          for (let i = 0; i < n; i++) { const q = d.p(0.5) ? { ...p, x: p.x + d.n(20) - 10 } : { ...p, y: p.y + (d.n(160) - 80) / 26 }; trail.push(`to ${(q.x - p.x).toFixed(1)} ${(q.y - p.y).toFixed(1)}`); rollMove(q, NO); look(px, lh, log); }
          if (!button && n && d.p(0.2)) home(p); else if (d.p(0.15)) esc();
          rollUp(); laneMenu();
          if (useTrkEdit.getState().commands) { useTrkEdit.setState({ commands: null }); const c = d.of([0, ...fxFor(rollHere(), row)]); trail.push(`choose ${c} on ${row}`); fxChoose(row, c); }
        } else if (what === 5 && items.length) {
          const e = d.of(items); pickFx(e.row); one = false; trail.push(`pick ${e.row}`);
          for (let i = d.n(5); i >= 0 && st().fx >= 0; i--) { const k = d.of(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ...(d.p(0.1) ? ['Delete'] : [])]), shift = d.p(0.3); trail.push(`${shift ? 'Shift+' : ''}${k}`); key(k, shift); look(px, lh, log); }
        } else if (what === 6 && items.length) {
          const e = d.of(items); pickFx(e.row); one = false; trail.push(`set ${e.row}`);
          if (e.cmd <= CMD.down && d.p(0.7)) slideSet(d.p(0.5) ? { by: d.n(30) - 15 } : { rows: 1 + d.n(8) }); else if (e.cmd === CMD.glide && d.p(0.7)) glideSet(d.n(6)); else fxArg(e.row, fxStep(e.cmd, d.n(256), 0));
        } else { for (let i = d.n(3); i >= 0; i--) undo(); if (d.p(0.5)) redo(); trail.push('undo'); continue; }
        const now = rollHere(), steps = trk().past.length - n0, { fx, at } = st(), put = steps > 0 && trk().past[trk().past.length - 1].what === 'Draw a note';
        // (with Draw a knob for what is not there yet can be where a note is put)
        if (put) { drawn++; held = -2; expect(st().tool, log()).toBe('draw'); expect(at, log()).toHaveLength(1); }
        expect(st().held, log()).toBe(false); expect(now.rows.map(tidyRow), log()).toEqual(now.rows);
        if (h.pattern >= 0 && !put) { expect(notes(now.rows), log()).toBe(notes(before)); expect(rollBlocks().map(b => b.row), log()).toEqual(rollBlocks(h).map(b => b.row)); }
        if (fx >= 0) { expect(at, log()).toEqual([]); expect(fxAt(fx), log()).not.toBeNull(); }
        if (one) expect(steps, log()).toBeLessThanOrEqual(1);
        // Undo and Redo: the rows, and what was marked or picked
        const after = trk().song;
        for (let i = 0; i < steps; i++) undo();
        expect(text(), log()).toBe(text(before));
        for (let i = 0; i < steps; i++) redo();
        expect(trk().song, log()).toBe(after); expect([st().fx, st().at], log()).toEqual([fx, at]);
        look(px, lh, log);
        // the notes that were not in the hand, where the time is the same
        const timed = (rows: readonly TrkRow[]) => rows.map(r => ([CMD.speed, CMD.cut, CMD.late] as number[]).includes(r.cmd) && `${r.cmd} ${r.arg}`).join(), then = own(rollHere());
        if (held > -2 && timed(before) === timed(now.rows)) heard.forEach((n, i) => {
          const m = then[i], glides = [n, m].some(x => x.tied || x.bends.some(b => b.cmd === CMD.glide));
          // (the rows before the pattern's first note are the last one's too, as it sounds on into the next round)
          const of = (x: typeof n) => (held < 0 ? x.bends.filter(b => b.round === x.round) : x.bends), swings = (x: typeof n) => (held < 0 ? [] : x.swings);
          if (n.row !== held && n.row >= 0 && !glides) { others++; expect([m.at, m.to, m.f, of(m), swings(m)], `${log()}\nthe note of ${n.row}`).toEqual([n.at, n.to, n.f, of(n), swings(n)]); }
          // and the slides beside the one that was go where they went, to within half of the slowest on a row, or as far as they can
          if (n.row !== held || glides || heard.find(x => x.row === n.row) !== n) return;
          const how = howIn(h.song, h.scene, h.ch), f = (row: number) => how.each?.[row] ?? how.frames ?? 6;
          for (const b of n.bends) {
            const c = m.bends.find(x => x.row === b.row && x.last === b.last && x.round === b.round), rows = Array.from({ length: b.last - b.row + 1 }, (_, i) => b.row + i);
            if (!c || (fx >= b.row && fx <= b.last) || rows.some(r => [0xff, 0].includes(now.rows[r].arg))) continue;
            beside++; expect(Math.abs(c.way[c.way.length - 1][1] - b.way[b.way.length - 1][1]), `${log()}\nthe slide of ${b.row}`).toBeLessThanOrEqual(2 * Math.max(...rows.map(f)));
          }
        });
      }
    }
    expect(drags).toBeGreaterThan(150); expect(others).toBeGreaterThan(200); expect(drawn).toBeGreaterThan(5); expect(beside).toBeGreaterThan(50);
  });
  it('none of the pattern’s own fields is anything but plain data', () => { open({ 0: 'C-4 01 ...', 8: '=== .. ...' }); rollMark([0]); drag(knob('new', 0), [[0, 2]]); expect(JSON.parse(JSON.stringify(trk().song.patterns))).toEqual(trk().song.patterns); fxNudge({ by: 1 }); expect(Object.keys(rowsAt()[4]).sort()).toEqual(['arg', 'cmd', 'ins', 'note']); });
});

describe('a wheel that is turned meanwhile, and written', () => {
  const turned = (v: number) => edit('Wheels and knobs turned', s => trkWriteMove(s, 0, 'pulse', 0, ROW_PARTS, { points: [{ t: 0, v }, { t: ROW_PARTS, v }] }), 'played'), pulse = () => trk().song.patterns[0].moves?.pulse?.[0].points[0].v;
  it('leaves what is pointed at, and the box of an effect', () => {
    open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [4, 8, 'D-4']); const g = knob('end', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; fxOver(p, NO); expect(st().grip).not.toBeNull(); const { grip } = st(); turned(5); expect(st().grip).toBe(grip); expect(pulse()).toBe(5);
    drag(g, []); expect(st().fx).toBeGreaterThanOrEqual(0); const { fx, box } = st(); turned(7); expect(st().fx).toBe(fx); expect(st().box).toBe(box);
  });
  it('and a slide that is pressed is drawn all the same, one step to undo that leaves what was turned', () => {
    open({ 0: 'C-4 01 ...', 12: '=== .. ...' }); slides('C-4', [4, 8, 'D-4']); const was = ways(0); drag(knob('end', 0), [[2, 0], [4, 0]]); const want = ways(0); expect(want).not.toBe(was); undo(); expect(ways(0)).toBe(was);
    const g = knob('end', 0), p = { x: g.x / PX, y: g.y / H, px: PX, h: H }; fxDown(p, 0, NO); turned(5); rollMove({ ...p, x: p.x + 2 }, NO); turned(9); rollMove({ ...p, x: p.x + 4 }, NO); rollUp();
    expect(ways(0)).toBe(want); expect(pulse()).toBe(9); undo(); expect(ways(0)).toBe(was); expect(pulse()).toBe(9); redo(); expect(ways(0)).toBe(want);
  });
});
