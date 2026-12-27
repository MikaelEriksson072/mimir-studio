/* What SidTracker can undo while the wheels and knobs are turned (spec 10.10, store/tracker.ts): what a hand does with a
 * control is one step, that goes on for as long as it does, whatever is played, drawn, undone and done again meanwhile;
 * and what was undone does not come back. A model of it has what each step does, and says what every one of its songs is. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrkSoundHooks } from '../src/lib/tracker-audio';

const hooks: { now?: TrkSoundHooks } = {}, told: { t: string; holds?: readonly number[] }[] = [];
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkOpen: vi.fn(), trkHooks: (h: TrkSoundHooks) => { hooks.now = h; }, trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: { t: string }[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => null, dropAside: async () => undefined, keepSong: async () => null }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('requestAnimationFrame', () => 0);
const { edit, editDone, editHeld, openTrkSong, redo, savedTrkSong, trk, undo } = await import('../src/store/tracker');
const { newPattern, newSong, NOTE_OFF, ROW_PARTS, TRK_MOVE_KINDS, trkIsFilterMove, trkMoveAt, trkMoveValue, trkSetMoves, trkWriteMove } = await import('@mimir/core');
type Song = import('@mimir/core').TrkSong; type Kind = import('@mimir/core').TrkMoveKind; type Moved = import('@mimir/core').TrkMoved;

let time = 1e6;
const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
afterAll(() => clock.mockRestore());
const ROWS = 32;
/** three patterns, one for each voice, in a scene */
const song = (): Song => ({ ...newSong(), patterns: [0, 1, 2].map(i => newPattern(ROWS, `p${i}`)), scenes: [{ name: '', rows: ROWS, cells: [0, 1, 2, -1].map(k => (k < 0 ? null : { pattern: k, transpose: 0 })) }] });
/** a piece of what is turned: from one row to another, at a value */
const piece = (hold: number, kind: Kind, ch: number, from: number, to: number, v: number, pattern = ch): Moved => {
  const more = trkIsFilterMove(kind) ? { mode: 1, voices: 7 } : {}, p = (t: number) => ({ t: Math.round(t * ROW_PARTS), v, ...(kind === 'filter' ? { r: 5 } : {}) });
  return { ch, pattern, kind, from: Math.round(from * ROW_PARTS), to: Math.round(to * ROW_PARTS), move: { points: [p(from), p(to)], ...more }, hold };
};
const turned = (...m: Moved[]) => hooks.now!.turned(m), played = (ch: number, row: number, note: number, pattern = ch) => hooks.now!.played({ ch, note, ins: note === NOTE_OFF ? 0 : 1, place: { pattern, row } });
const at = (kind: Kind, row: number, pattern = 0) => { const m = trkMoveAt(trk().song.patterns[pattern].moves?.[kind], row * ROW_PARTS); return m && trkMoveValue(m, row * ROW_PARTS); };
const note = (row: number, pattern = 0) => trk().song.patterns[pattern].rows[row].note, steps = () => trk().past.map(p => p.what);
/** the holds that what plays was told are over */
const dropped = () => told.flatMap(x => (x.t === 'drop' ? [...x.holds!] : []));
const draw = (kind: Kind, pattern: number, from: number, to: number, v: number) => edit('Draw', s => trkWriteMove(s, pattern, kind, from * ROW_PARTS, to * ROW_PARTS, piece(0, kind, 0, from, to, v).move));
beforeEach(() => { time += 1e5; openTrkSong(song(), 'a.mtrk'); told.length = 0; });

describe('what is turned while the song is recorded', () => {
  it('is one step, however long the hand has it, and the notes that are played meanwhile have their own', () => {
    turned(piece(1, 'cutoff', 0, 0, 2, 100)); time += 2000; played(0, 3, 40); time += 100; played(0, 4, 42); turned(piece(1, 'cutoff', 0, 0, 5, 200)); time += 5000; turned(piece(1, 'cutoff', 0, 0, 9, 300));
    expect(steps()).toEqual(['Wheels and knobs turned', 'Notes played']); expect(at('cutoff', 8)).toBe(300);
    // (the notes undone leave it as it is, and it goes on)
    undo(); expect([note(3), note(4)]).toEqual([0, 0]); expect(at('cutoff', 8)).toBe(300); turned(piece(1, 'cutoff', 0, 0, 12, 400)); expect(at('cutoff', 11)).toBe(400); expect(dropped()).toEqual([]);
    // (and done again it is with them)
    redo(); expect([note(3), note(4)]).toEqual([40, 42]); expect(at('cutoff', 11)).toBe(400); undo(); undo(); expect(trk().song.patterns[0].moves).toBeUndefined(); expect(trk().past).toEqual([]);
  });
  it('begun together with a note is one step with that', () => {
    played(0, 3, 40); time += 100; turned(piece(1, 'bend', 0, 3, 4, 32)); expect(steps()).toEqual(['Notes played']); time += 3000; turned(piece(1, 'bend', 0, 3, 9, 40)); expect(steps()).toEqual(['Notes played']); undo(); expect(note(3)).toBe(0); expect(at('bend', 3)).toBeNull();
  });
  it('undone does not come back while the hand goes on, and Redo has what there was', () => {
    turned(piece(1, 'filter', 0, 0, 4, 800)); undo(); expect(dropped()).toEqual([1]); const s = trk().song; turned(piece(1, 'filter', 0, 0, 6, 900)); expect(trk().song).toBe(s); expect(trk().future).toHaveLength(1);
    redo(); expect([at('filter', 3), at('filter', 5)]).toEqual([800, null]); turned(piece(1, 'filter', 0, 0, 8, 900)); expect(at('filter', 7)).toBeNull(); expect(dropped()).toEqual([1]);
    // (the hand takes it anew)
    turned(piece(2, 'filter', 0, 8, 9, 700)); expect([at('filter', 3), at('filter', 8)]).toEqual([800, 700]);
  });
  it('undone is known by its step, also where the last that was written of it changed nothing', () => {
    turned(piece(1, 'bend', 0, 28, 32, 32)); turned({ ...piece(1, 'bend', 0, 0, 1, 0, 1), move: null }); undo(); expect(dropped()).toEqual([1]);
  });
  it('goes on also in what can be done again when a handle that is drawn meanwhile comes to nothing', () => {
    const volume = (v: number) => edit('Volume', s => ({ ...s, volume: v }), 'drag');
    turned(piece(1, 'cutoff', 0, 0, 2, 100)); time += 2000; played(0, 3, 40); undo(); editHeld(true); volume(3); expect(trk().future).toEqual([]); turned(piece(1, 'cutoff', 0, 0, 8, 300)); volume(15); editDone(true);
    expect(steps()).toEqual(['Wheels and knobs turned']); expect(at('cutoff', 7)).toBe(300); redo(); expect(note(3)).toBe(40); expect(at('cutoff', 7)).toBe(300);
  });
  it('is over where something else is written: a line that is drawn, or a movement that is taken away', () => {
    turned(piece(1, 'bend', 0, 0, 4, 32), piece(2, 'pulse', 0, 0, 4, 500)); time += 2000; draw('bend', 0, 2, 9, -20); expect(dropped()).toEqual([1]);
    turned(piece(1, 'bend', 0, 0, 6, 40), piece(2, 'pulse', 0, 0, 6, 600)); expect([at('bend', 5), at('pulse', 5)]).toEqual([-20, 600]);
    edit('Take away', s => trkSetMoves(s, 0, undefined)); expect(dropped()).toEqual([1, 2]); turned(piece(2, 'pulse', 0, 0, 8, 700)); expect(trk().song.patterns[0].moves).toBeUndefined(); undo(); undo(); expect([at('bend', 3), at('pulse', 5)]).toEqual([32, 600]);
  });
  it('makes no step of a song that is as it was in its file, and that is not saved then', () => {
    turned(piece(1, 'bend', 0, 0, 4, 32)); savedTrkSong('a.mtrk', null); expect(trk().dirty).toBe(false); time += 2000; played(0, 9, 40); undo(); expect(trk().dirty).toBe(false); turned(piece(1, 'bend', 0, 0, 5, 33)); expect(trk().dirty).toBe(true);
  });
  it('goes on in the patterns\' new numbers', () => {
    turned(piece(1, 'bend', 0, 0, 4, 32)); time += 2000; const was = trk().song;
    edit('A pattern before them', s => ({ ...s, patterns: [newPattern(ROWS, 'new'), ...s.patterns], scenes: s.scenes.map(x => ({ ...x, cells: x.cells.map(c => c && { ...c, pattern: c.pattern + 1 }) })) })); turned(piece(1, 'bend', 0, 0, 8, 40, 1));
    expect(at('bend', 7, 1)).toBe(40); expect(trk().song.patterns[0].moves).toBeUndefined(); expect(steps()).toHaveLength(2); undo(); expect(trk().song).toBe(was); undo(); expect(trk().song.patterns[0].moves).toBeUndefined(); redo(); redo(); expect(at('bend', 7, 1)).toBe(40);
  });
});

describe('a key that is held as its note is undone', () => {
  it('has no end written as it is let go of, unless the note is there again', () => {
    played(0, 3, 40); undo(); played(0, 6, NOTE_OFF); expect(trk().past).toEqual([]); expect(note(6)).toBe(0);
    time += 5000; played(0, 3, 40); undo(); redo(); played(0, 6, NOTE_OFF); expect(note(6)).toBe(NOTE_OFF); time += 5000; played(1, 3, 40); played(1, 6, NOTE_OFF); expect(note(6, 1)).toBe(NOTE_OFF);
  });
});

describe('whatever is done, in whatever order', () => {
  /** the same numbers each time */
  const random = (seed: number) => { let a = seed >>> 0; return (n: number): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; }; };
  const text = (s: Song): string => JSON.stringify([s.title, s.volume, s.scenes, s.patterns.map(p => [p.name, p.rows.map(r => [r.note, r.ins]), TRK_MOVE_KINDS.map(k => p.moves?.[k] ?? 0)])]);
  type Op = (s: Song) => Song;
  interface Held { hold: number; kind: Kind; ch: number; from: number; to: number; step: number; over: boolean }

  /** One run of it: `numbers`, the patterns are given other numbers now and then. */
  function run(seed: number, numbers: boolean): void {
    const some = random(seed), first = trk().song, does = new Map<number, Op[]>(), over = new Set<number>();
    let held: Held[] = [], holds = 0, dragging = false, drag = 0, value = 0, moved = 0;
    const tops = () => trk().past.map(p => p.n);
    /** the step that something was put in: a new one, or the one that it goes on in */
    const put = (f: Op, was: readonly number[], into?: number): number => { const now = tops(), fresh = now.filter(n => !was.includes(n)); expect(fresh.length).toBeLessThan(2); const n = into ?? fresh[0] ?? now[now.length - (dragging && drag ? 2 : 1)]; does.set(n, [...(does.get(n) ?? []), f]); return n; };
    const write = (m: Moved): Op => s => trkWriteMove(s, m.pattern, m.kind, m.from, m.to, m.move);
    /** every song there is, by what its steps do */
    const look = (): void => {
      const { past, future, song: now } = trk();
      let s = first;
      for (const p of past) { expect(text(p.song)).toBe(text(s)); for (const f of does.get(p.n)!) s = f(s); }
      expect(text(now)).toBe(text(s));
      for (const p of [...future].reverse()) { for (const f of does.get(p.n)!) s = f(s); expect(text(p.song)).toBe(text(s)); }
    };
    const gone = (h: Held): void => { h.over = true; over.add(h.hold); };
    const things: (() => void)[] = [
      // a note, or the end of one
      () => { const ch = some(3), row = some(ROWS), n = some(4) ? 30 + some(40) : NOTE_OFF, was = tops(), before = trk().song; played(ch, row, n, ch + moved); if (trk().song !== before) put(s => ({ ...s, patterns: s.patterns.map((p, i) => (i === ch + moved ? { ...p, rows: p.rows.map((r, k) => (k !== row ? r : n === NOTE_OFF ? (r.note ? r : { ...r, note: n }) : { ...r, note: n, ins: 1 })) } : p)) }), was); },
      // a control is taken, one for each thing
      () => { const kind = TRK_MOVE_KINDS[some(TRK_MOVE_KINDS.length)], ch = some(3); if (held.some(h => h.kind === kind)) return; const from = some(20), h: Held = { hold: ++holds, kind, ch, from, to: from + 1, step: 0, over: false }; held.push(h); const m = piece(h.hold, kind, ch, from, h.to, ++value % 1000 + 1, ch + moved), was = tops(); turned(m); h.step = put(write(m), was); },
      // those that are held are turned on, all or some of them, also where that is written no more
      () => { const all = held.filter(() => some(3)); if (!all.length) return; const ms = all.map(h => { h.to = Math.min(ROWS, h.to + 0.5); return piece(h.hold, h.kind, h.ch, h.from, h.to, ++value % 1000 + 1, h.ch + moved); }), was = tops(), before = trk().song; turned(...ms); expect(tops()).toEqual(was); if (all.every(h => h.over)) expect(trk().song).toBe(before); all.forEach((h, i) => { if (!h.over) put(write(ms[i]), was, h.step); }); },
      // one is let go of
      () => { if (held.length) held.splice(some(held.length), 1); },
      // a line is drawn, over what is turned too
      () => { if (dragging) return; const kind = TRK_MOVE_KINDS[some(TRK_MOVE_KINDS.length)], ch = some(3), from = some(20), v = ++value % 1000 + 1, was = tops(), before = trk().song; draw(kind, ch + moved, from, from + 4, v); expect(trk().song).not.toBe(before); const f = piece(0, kind, ch, from, from + 4, v, ch + moved); put(write(f), was); for (const h of held) if (h.kind === kind && h.ch === ch) gone(h); },
      // something else is changed
      () => { if (dragging) return; const title = `t${++value}`, was = tops(); edit('Name', s => ({ ...s, title })); put(s => ({ ...s, title }), was); },
      // a handle is drawn, and let go of: where it began there is no step
      () => { if (!dragging) { dragging = true; drag = 0; editHeld(true); return; } const volume = some(3) ? some(16) : drag ? trk().past[trk().past.length - 1].song.volume : 15, was = tops(), before = trk().song; edit('Volume', s => (s.volume === volume ? s : { ...s, volume }), `drag ${seed}`); if (trk().song === before) return; if (!drag) { drag = put(s => ({ ...s, volume }), was); } else put(s => ({ ...s, volume }), was, drag); },
      () => { if (!dragging) return; editDone(true); if (drag && !tops().includes(drag)) does.delete(drag); dragging = false; drag = 0; },
      // undone, and done again
      () => { if (dragging) return; const p = trk().past.at(-1), before = trk().song; if (!p) return; for (const h of held) if (h.step === p.n) gone(h); undo(); if (some(2)) { redo(); expect(trk().song).toBe(before); undo(); } },
      () => { if (!dragging) redo(); },
      () => { time += [40, 300, 1000, 4000][some(4)]; },
    ];
    if (numbers) things.push(() => { if (dragging || moved > 3) return; moved++; const name = `n${++value}`; edit('A pattern before them', s => ({ ...s, patterns: [newPattern(ROWS, name), ...s.patterns], scenes: s.scenes.map(x => ({ ...x, cells: x.cells.map(c => c && { ...c, pattern: c.pattern + 1 }) })) })); });
    for (let i = 0; i < 120; i++) {
      const before = trk().song.patterns.length;
      things[some(things.length)]();
      // (undone and done again the numbers are others)
      if (numbers) moved = trk().song.patterns.length - 3; else expect(trk().song.patterns.length).toBe(before);
      if (!numbers) look();
    }
    if (dragging) editDone(true);
    // each that was undone or drawn over is told of once, and no other
    const said = dropped(); expect(new Set(said).size).toBe(said.length); if (!numbers) { for (const n of over) if (held.some(h => h.hold === n)) expect(said).toContain(n); }
    // all undone it is the song that it was, and all done again the one that it became
    const last = trk().song, n = trk().past.length; while (trk().past.length) undo(); expect(trk().song).toBe(first); expect(trk().dirty).toBe(false); for (let i = 0; i < n; i++) redo(); expect(trk().song).toBe(last);
  }
  it('each step is what it does, however many come between and however long the hand goes on', () => { for (let seed = 1; seed <= 40; seed++) { time += 1e5; openTrkSong(song(), 'a.mtrk'); told.length = 0; run(seed, false); } });
  it('and with other numbers of the patterns all can be undone and done again', () => { for (let seed = 1; seed <= 40; seed++) { time += 1e5; openTrkSong(song(), 'a.mtrk'); told.length = 0; run(seed, true); } });
});
