/* The movements in SidTracker's piano roll (src/lib/tracker-moves.ts): how a lane is laid out and what its values are in
 * words, lines drawn over what the wheels and knobs did and taken away with the right button, the menus, and what Undo has.
 * What a movement is is core's (tracker-moves.test.ts there). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.addEventListener ??= () => undefined; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
const { hooks, told } = vi.hoisted(() => ({ hooks: {} as { now?: import('../src/lib/tracker-audio').TrkSoundHooks }, told: [] as { t: string }[] }));
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: (h: typeof hooks.now) => { hooks.now = h; }, trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: { t: string }[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import { newInstrument, newPattern, newSong, ROW_PARTS, rowOf, trkMoveAt, trkMoveResonance, trkMovesText, trkMoveValue, trkSetMoves, trkWriteMove, type TrkMove, type TrkMoveKind, type TrkMoves } from '@mimir/core';
import { edit, openTrkSong, redo, setPref, trk, undo } from '../src/store/tracker';
import { drawMove, dropMoves, MOVE_LANE, moveAtY, moveLanes, MOVES, movesAsked, movesDown, movesHint, movesIn, movesItems, movesOver, moveScale, moveY, sayMove, sayMoves, type MoveScale } from '../src/lib/tracker-moves';
import { rollCancel, rollHere, rollMove, rollUp, setTool, useRoll, type RollMods, type RollPoint } from '../src/lib/tracker-roll';
import { fxShown, showFx } from '../src/lib/tracker-roll-fx';
import type { MenuItem } from '../src/lib/types';

const PX = 20, NO: RollMods = { shift: false, ctrl: false, alt: false }, st = useRoll.getState;
const line = (...at: [row: number, v: number, r?: number][]): TrkMove => ({ points: at.map(([t, v, r]) => ({ t: t * ROW_PARTS, v, ...(r === undefined ? {} : { r }) })) });
const filter = (mode: number, voices: number, ...at: [number, number, number][]): TrkMove => ({ ...line(...at), mode, voices });
const steps = () => trk().past.map(x => x.what), moves = (): TrkMoves | undefined => trk().song.patterns[0].moves, text = () => { const m = moves(); return m ? trkMovesText(m) : {}; };
/** a song with a pattern of `n` rows on voice 1, in a scene of `long` rows */
function open(m: TrkMoves | undefined, { n = 16, long = n, ch = 0 }: { n?: number; long?: number; ch?: number } = {}): void {
  const p = newPattern(n), cells = Array.from({ length: 4 }, (_, i) => (i === ch ? { pattern: 0, transpose: 0 } : null));
  p.rows[0] = rowOf('C-4 01 ...');
  openTrkSong(trkSetMoves({ ...newSong(), instruments: [newInstrument('First')], patterns: [p], scenes: [{ name: '', rows: long, cells }], loop: 0 }, 0, m)); setPref('view', 'roll'); trk().set({ cursor: { ch, row: 0, col: 0 } });
}
/** a place in a lane: a row of the scene, and px from the lane's top */
const at = (row: number, y: number): RollPoint => ({ x: row, y: y / MOVE_LANE, px: PX, h: MOVE_LANE });
const y = (kind: TrkMoveKind, v: number, s: MoveScale = moveScale(kind, moves()?.[kind] ?? [])): number => moveY(v, s);
/** a line drawn through these places, and let go */
function draw(kind: TrkMoveKind, to: [row: number, v: number][], { button = 0, up = true }: { button?: number; up?: boolean } = {}): void {
  const s = moveScale(kind, moves()?.[kind] ?? []), [first, ...more] = to.map(([r, v]) => at(r, moveY(v, s)));
  movesDown(first, kind, button);
  for (const p of more) rollMove(p, NO);
  if (up) rollUp();
}
const value = (kind: TrkMoveKind, row: number): number | null => { const t = Math.round(row * ROW_PARTS), m = trkMoveAt(moves()?.[kind], t); return m && trkMoveValue(m, t); };
const items = (list: MenuItem[]): string[] => list.flatMap(x => ('children' in x ? [x.label, ...items(x.children).map(y => `  ${y}`)] : 'label' in x ? [x.label] : []));

beforeEach(() => { told.length = 0; rollUp(); setPref('sizes', {}); setTool('draw'); open(undefined); useRoll.setState({ moves: null, said: null, at: [] }); trk().set({ record: true }); });

describe('a lane of what the wheels and knobs did', () => {
  it('is as high as it takes for what is there, and goes both ways where the thing does', () => {
    expect(moveScale('bend', [line([0, 0], [1, 64])])).toEqual([-64, 64]); expect(moveScale('bend', [line([0, 0], [1, -68])])).toEqual([-160, 160]); expect(moveScale('bend', [line([0, 1536], [1, 0])])).toEqual([-1536, 1536]);
    expect(moveScale('vibrato', [line([0, 3], [1, 17])])).toEqual([0, 32]); expect(moveScale('filter', [filter(1, 7, [0, 5, 8], [1, 5, 8])])).toEqual([0, 2047]); expect(moveScale('pulse', [])).toEqual([-1024, 1024]); expect(moveScale('resonance', [line([0, -15], [1, 0])])).toEqual([-15, 15]);
    // (a line through what the wheel did, a little past where it stopped: the lane is as before, and has it in it)
    expect(moveScale('bend', [line([0, 0], [1, 66])])).toEqual([-64, 64]); expect(moveY(66, [-64, 64])).toBeGreaterThan(1);
  });
  it('has each value at a place of its own, and near the middle just nothing', () => {
    for (const kind of Object.keys(MOVES) as TrkMoveKind[]) {
      const s = moveScale(kind, []), each = (s[1] - s[0]) / (MOVE_LANE - 6);
      for (let v = s[0]; v <= s[1]; v += Math.max(1, Math.floor(each * 2))) { const back = moveAtY(kind, moveY(v, s) / MOVE_LANE, s); expect(Math.abs(back - v)).toBeLessThanOrEqual(Math.abs(v) < 1.6 * each && s[0] < 0 ? Math.abs(v) : 0); }
      expect(moveY(s[1], s)).toBe(3); expect(moveY(s[0], s)).toBe(MOVE_LANE - 3);
    }
    // (drawn on past the lane it goes on, to where the thing can)
    expect(moveAtY('bend', -2, [-64, 64])).toBeGreaterThan(300); expect(moveAtY('bend', -99, [-64, 64])).toBe(1536); expect(moveAtY('vibrato', 3, [0, 32])).toBe(0); expect(moveAtY('filter', -1, [0, 2047])).toBe(2047);
  });
  it('is drawn as its line, with what is between that and nothing', () => {
    expect(drawMove('bend', line([1, 0], [2, 64], [3, 0]), [-64, 64], 10)).toEqual({ line: 'M10.0 16.0L20.0 3.0L30.0 16.0', area: 'M10.0 16.0L20.0 3.0L30.0 16.0L30.0 16.0L10.0 16.0Z', second: '' });
    expect(drawMove('filter', filter(1, 7, [0, 0, 0], [1, 2047, 15]), [0, 2047], 10)).toEqual({ line: 'M0.0 29.0L10.0 3.0', area: 'M0.0 29.0L10.0 3.0L10.0 29.0L0.0 29.0Z', second: 'M0.0 29.0L10.0 3.0' });
  });
  it('and says its values in words', () => {
    const say = (k: TrkMoveKind, v: number, r?: number) => sayMove(k, { v, r }, 8580);
    expect([say('bend', 48), say('bend', 32), say('bend', -32), say('bend', 0), say('vibrato', 16), say('pulse', 1024), say('cutoff', -2047), say('resonance', 5)]).toEqual(['+1.5 semitones', '+1 semitone', '−1 semitone', '0 semitones', '50 cents', '+25 %', '−100 %', '+33 %']);
    expect(say('filter', 1024, 8)).toMatch(/^[\d.]+ k?Hz, resonance 8$/);
  });
  it('is there for each thing the pattern has, and for one that something is held in', () => {
    open({ pulse: [line([0, 100], [4, 0])], bend: [line([2, 1], [3, 5])] }); expect(moveLanes(rollHere(), null)).toEqual(['bend', 'pulse']); expect(moveLanes(rollHere(), 'filter')).toEqual(['bend', 'pulse', 'filter']);
    expect(movesIn(trk().song.patterns[0])).toEqual(['bend', 'pulse']); expect(sayMoves(trk().song.patterns[0])).toBe('pitch, pulse width'); expect(movesIn(undefined)).toEqual([]); trk().set({ cursor: { ch: 1, row: 0, col: 0 } }); expect(moveLanes(rollHere(), null)).toEqual([]);
  });
});

describe('the pointer in a lane', () => {
  it('has the value there said, in each round of the pattern', () => {
    open({ bend: [line([2, 0], [4, 64])] }, { n: 8, long: 20 }); movesOver(at(3, 0), 'bend'); expect(st().moves).toMatchObject({ kind: 'bend', x: 3, v: 32, on: true });
    movesOver(at(11, 0), 'bend'); expect(st().moves).toMatchObject({ x: 11, v: 32, on: true }); movesOver(at(5, 0), 'bend'); expect(st().moves).toMatchObject({ on: false }); movesOver(null, 'bend'); expect(st().moves).toBeNull();
    // (a lane that is gone has nothing)
    movesOver(at(3, 0), 'pulse'); expect(st().moves).toBeNull();
  });
  it('says what the mouse does', () => {
    open({ filter: [filter(1, 7, [0, 100, 3], [4, 100, 3])] }); movesOver(at(1, 0), 'filter'); expect(st().moves).toMatchObject({ v: 100, r: 3 });
    expect(movesHint(st().moves, 'draw')).toBe('Drag: draw the filter. Right button: take a movement away, or drag it over a part of one'); expect(movesHint(st().moves, 'erase')).toBe('Click: take the movement away. Drag: a part of it'); expect(movesHint(null, 'draw')).toBe('');
  });
});

describe('a line drawn in a lane', () => {
  beforeEach(() => open({ bend: [line([2, 0], [6, 64], [10, 0])] }));
  it('is there instead of what it goes over, and what is beside it stays', () => {
    draw('bend', [[4, -64], [8, -64]]);
    expect([value('bend', 3), value('bend', 4), value('bend', 6), value('bend', 7.9), value('bend', 8), value('bend', 9)]).toEqual([16, -64, -64, -64, 32, 16]); expect(steps()).toEqual(['Draw a pitch movement']);
    undo(); expect(text()).toEqual({ bend: ['2:0 6:64 10:0'] }); redo(); expect(value('bend', 6)).toBe(-64);
  });
  it('goes as the hand went, with few points', () => {
    draw('bend', [[0, 0], [4, 64], [8, -64], [12, 0]]); const [m, ...more] = moves()!.bend!;
    expect(more).toEqual([]); expect(m.points.length).toBeLessThan(9); for (const [r, v] of [[0, 0], [2, 32], [4, 64], [6, 0], [8, -64], [10, -32]]) expect(Math.abs(value('bend', r)! - v)).toBeLessThanOrEqual(5);
    // (and goes on in what comes after it where that is at the same height)
    expect(value('bend', 12)).toBeNull();
  });
  it('is drawn over again as the pointer goes back over it', () => {
    draw('bend', [[2, 64], [10, 64], [2, -64]]); expect([value('bend', 2.1), value('bend', 9)].map(v => Math.sign(v!))).toEqual([-1, 1]); expect(value('bend', 6)! ** 2).toBeLessThan(40);
  });
  it('is one step to undo, is put back by Escape, and leaves no step then', () => {
    const was = trk().song; draw('bend', [[4, -64], [8, -64]], { up: false }); expect(value('bend', 6)).toBe(-64); expect(st().held).toBe(true); expect(st().moves).toMatchObject({ kind: 'bend', v: -64, scale: [-64, 64] });
    rollCancel(); expect(text()).toEqual({ bend: ['2:0 6:64 10:0'] }); expect(trk().song).toBe(was); expect(steps()).toEqual([]); expect(st().held).toBe(false); expect(st().moves).toBeNull();
  });
  it('goes further than the lane is high, which is higher then', () => {
    const s = moveScale('bend', moves()!.bend!); movesDown(at(4, moveY(64, s)), 'bend', 0); rollMove(at(8, moveY(320, s)), NO); expect(st().moves!.scale).toEqual([-64, 64]); rollUp(); expect(value('bend', 7.95)).toBeGreaterThan(300); expect(moveScale('bend', moves()!.bend!)).toEqual([-384, 384]);
  });
  it('is on the rows of the pattern, in whichever round it is drawn, and not on into the next', () => {
    open({ bend: [line([0, 10], [1, 0])] }, { n: 8, long: 24 }); draw('bend', [[10, 64], [14, 64]]); expect([value('bend', 1), value('bend', 2), value('bend', 5.9), value('bend', 6)]).toEqual([null, 64, 64, null]);
    draw('bend', [[12, 64], [22, 64]]); expect([value('bend', 0), value('bend', 7.9)]).toEqual([10, 64]); expect(moves()!.bend).toHaveLength(2);
    // (the scene is over in the middle of a round)
    open({ bend: [line([0, 10], [1, 0])] }, { n: 16, long: 8 }); draw('bend', [[4, 64], [30, 64]]); expect(value('bend', 7.9)).toBe(64); expect(value('bend', 8)).toBeNull();
  });
  it('and a click is the value on that row', () => {
    movesDown(at(4.3, 29), 'bend', 0); rollUp(); expect([value('bend', 3.9), value('bend', 4), value('bend', 4.9), value('bend', 5)]).toEqual([30, -64, -64, 48]); expect(steps()).toEqual(['Draw a pitch movement']);
    // (nobody let it go: nothing is meant by it)
    const n = trk().song; movesDown(at(8, 3), 'bend', 0); rollUp(true); expect(trk().song).toBe(n);
  });
  it('drawn straight up or down it is on that row, as a click, and goes back there from a line that was drawn on', () => {
    const s = moveScale('bend', moves()!.bend!); movesDown(at(4.3, moveY(0, s)), 'bend', 0); rollMove(at(4.3, moveY(-32, s)), NO); expect(value('bend', 4.5)).toBe(-32); rollMove(at(4.3, moveY(-64, s)), NO); rollUp();
    expect([value('bend', 3.9), value('bend', 4), value('bend', 4.9), value('bend', 5)]).toEqual([30, -64, -64, 48]); expect(steps()).toEqual(['Draw a pitch movement']); undo();
    movesDown(at(4.3, moveY(0, s)), 'bend', 0); rollMove(at(9, moveY(0, s)), NO); rollMove(at(4.3, moveY(-64, s)), NO); rollUp(); expect(steps()).toEqual(['Draw a pitch movement']); expect(value('bend', 4.4)).toBeLessThan(-50);
    // (with the right button it is a click where it was pressed: the whole movement)
    undo(); movesDown(at(4.3, 9), 'bend', 2); rollMove(at(4.3, 29), NO); rollUp(); expect(moves()).toBeUndefined(); expect(movesAsked()).toBeNull();
  });
  it('is where the pointer is also when the view is made wider while it is drawn', () => {
    const s = moveScale('bend', moves()!.bend!); movesDown(at(4, moveY(64, s)), 'bend', 0); rollMove({ ...at(6, moveY(64, s)), px: PX * 2 }, NO); rollMove({ ...at(8, moveY(64, s)), px: PX * 3 }, NO); rollUp();
    expect([value('bend', 3.9), value('bend', 4), value('bend', 7.9), value('bend', 8)]).toEqual([30, 64, 64, 32]);
  });
  it('wins over what a wheel does to the same thing meanwhile: that is over', () => {
    const turned = (hold: number, from: number, to: number, v: number) => hooks.now!.turned([{ ch: 0, pattern: 0, kind: 'bend', from: from * ROW_PARTS, to: to * ROW_PARTS, move: line([from, v], [to, v]), hold }]), s = moveScale('bend', moves()!.bend!);
    draw('bend', [[4, -64], [6, -64]], { up: false }); turned(1, 5, 7, 9); rollMove(at(8, moveY(-64, s)), NO); expect(told.filter(x => x.t === 'drop')).toEqual([{ t: 'drop', holds: [1] }]); turned(1, 5, 8, 9); rollUp(); expect([value('bend', 5.5), value('bend', 7.9)]).toEqual([-64, -64]);
  });
  it('has the filter as it was there: what it lets through, for which voices, and its resonance', () => {
    open({ filter: [filter(1, 1, [0, 1000, 2], [4, 1000, 10]), filter(4, 6, [8, 500, 15], [12, 500, 15])] }); draw('filter', [[1, 2047], [3, 2047]]); const m = trkMoveAt(moves()!.filter, 2 * ROW_PARTS)!;
    expect(m).toMatchObject({ mode: 1, voices: 1 }); expect(trkMoveValue(m, 2 * ROW_PARTS)).toBe(2047); expect(Math.abs(trkMoveResonance(m, 2 * ROW_PARTS) - 6)).toBeLessThanOrEqual(1);
    draw('filter', [[13, 0], [15, 0]]); expect(trkMoveAt(moves()!.filter, 14 * ROW_PARTS)).toMatchObject({ mode: 4, voices: 6, points: [{ r: 15 }, { r: 15 }] });
  });
  it('leaves alone what others do meanwhile: a note that is played, and another thing that is turned', () => {
    draw('bend', [[4, -64], [6, -64]], { up: false }); edit('Notes played', s => ({ ...s, patterns: [{ ...s.patterns[0], rows: s.patterns[0].rows.map((r, i) => (i === 5 ? rowOf('E-4 01 ...') : r)) }] }), 'played');
    edit('Wheels and knobs turned', s => trkWriteMove(s, 0, 'pulse', 0, ROW_PARTS, line([0, 9], [1, 9])), 'played'); rollMove(at(8, y('bend', -64, [-64, 64])), NO); rollUp();
    expect(trk().song.patterns[0].rows[5].note).toBe(53); expect(text()).toMatchObject({ pulse: ['0:9 1:9'] }); expect(value('bend', 7.9)).toBe(-64); undo(); expect(trk().song.patterns[0].rows[5].note).toBe(53); expect(text()).toEqual({ bend: ['2:0 6:64 10:0'], pulse: ['0:9 1:9'] });
  });
});

describe('the right button in a lane', () => {
  beforeEach(() => open({ bend: [line([0, 9], [2, 9]), line([4, 0], [8, 64], [12, 0])], pulse: [line([0, 500], [16, 500])] }));
  it('takes the movement away that it is pressed on, and where nothing is asks for the menu', () => {
    movesDown(at(8, 9), 'bend', 2); rollUp(); expect(text().bend).toEqual(['0:9 2:9']); expect(steps()).toEqual(['Take away a movement']); expect(movesAsked()).toBeNull();
    movesDown(at(8, 9), 'bend', 2); rollUp(); expect(steps()).toHaveLength(1); expect(movesAsked()).toBe('bend'); expect(movesAsked()).toBeNull(); movesDown(at(1, 9), 'bend', 2); rollUp(); expect(moves()).not.toHaveProperty('bend'); expect(st().moves).toBeNull();
    // (the last of them: the pattern is one without any)
    movesDown(at(1, 9), 'pulse', 2); rollUp(); expect(trk().song.patterns[0]).not.toHaveProperty('moves'); undo(); undo(); undo(); expect(text().bend).toHaveLength(2);
  });
  it('drawn over a part takes that away, also with Erase, and what it leaves again comes back', () => {
    draw('bend', [[6, 0], [10, 0]], { button: 2 }); expect(text().bend).toEqual(['0:9 2:9', '4:0 6:32', '10:32 12:0']); expect(steps()).toEqual(['Take away a movement']); undo();
    setTool('erase'); draw('bend', [[1, 0], [16, 0]]); expect(text().bend).toEqual(['0:9 1:9']); setTool('draw'); undo();
    draw('bend', [[8, 0], [14, 0]], { button: 2, up: false }); expect(moveLanes(rollHere(), st().moves!.kind)).toContain('bend'); rollCancel(); expect(text().bend).toEqual(['0:9 2:9', '4:0 8:64 12:0']); expect(steps()).toEqual([]);
  });
});

describe('the menu of a pattern', () => {
  it('has its movements, to be seen in the piano roll and taken away', () => {
    expect(movesItems(0, 0)).toEqual([]); open({ bend: [line([0, 9], [2, 9])], filter: [filter(1, 7, [0, 5, 8], [1, 5, 8])] }); expect(items(movesItems(0, 0))).toEqual(['Movements: pitch, filter', '  Take away the pitch movements', '  Take away the filter movements', '  Take away all movements']); expect(movesItems(0, 1)).toEqual([]); expect(movesItems(9, 0)).toEqual([]);
    setPref('view', 'edit'); showFx(false); const [all] = movesItems(0, 0) as { label: string; children: { label: string; run: () => void }[] }[]; expect(all.children[0].label).toBe('See them in the piano roll'); all.children[0].run(); expect(trk().view).toBe('roll'); expect(fxShown()).toBe(true);
    all.children.find(x => x.label === 'Take away the pitch movements')!.run(); expect(Object.keys(text())).toEqual(['filter']); expect(steps()).toEqual(['Take away the pitch movements']); dropMoves(0); expect(moves()).toBeUndefined(); expect(movesItems(0, 0)).toEqual([]); undo(); undo(); expect(Object.keys(text())).toEqual(['bend', 'filter']);
  });
});
