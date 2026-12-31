/* SidTracker's song in the store (spec 10.10): whether it is saved, as it is changed, undone, saved and opened; and what
 * is kept before the window closes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrkSoundHooks } from '../src/lib/tracker-audio';
const hooks: { now?: TrkSoundHooks } = {}, told: unknown[] = [];
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: (_s: unknown, ...d: unknown[]) => { told.push(...d); }, trkOpen: vi.fn(), trkHooks: (h: TrkSoundHooks) => { hooks.now = h; }, trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: unknown[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: vi.fn(), trkTaking: () => false, trkScope: () => false }));
const kept: string[] = [], disk = { full: false };
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => { throw new Error('no answer'); }, dropAside: async () => undefined,
  keepSong: async (k: { song: { title: string } }, unseen: boolean) => { if (disk.full) throw new Error('the disk is full'); kept.push(k.song.title); return unseen ? [{ name: 'old.mtrk', text: 'x', why: 'y' }] : null; } }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined);
vi.stubGlobal('requestAnimationFrame', () => 0);
const { edit, editDone, editHeld, keepNow, loadKept, loopSong, openTrkSong, playSong, redo, savedTrkSong, setMuted, setPref, setRange, trk, undo, useTrkNow } = await import('../src/store/tracker');
const { handOff, handOn, trackerSeen } = await import('../src/lib/tracker-keys');
const { foldFoot, foldPiano, holdRows, footOff, pianoOff, playOrEnd, playStop, tap, useLive } = await import('../src/lib/tracker-perform');
const { unkeptNow } = await import('../src/lib/closing');
const { newTrk, openTrkDemo, openTrkMade, useTrkFiles } = await import('../src/lib/tracker-files');
const { CMD, newSong, trkAddScene, trkDeleteScene, trkMoveScene, trkNewPatternIn, trkSetRow, trkSetSids } = await import('@mimir/core');

const name = (title: string) => edit('Name', s => ({ ...s, title }));
beforeEach(() => openTrkSong(newSong(), 'a.mtrk'));

describe('whether the song is saved', () => {
  it('it is again when what was changed is undone, and not when it is done again', () => {
    name('one'); expect(trk().dirty).toBe(true);
    undo(); expect(trk().dirty).toBe(false);
    redo(); expect(trk().dirty).toBe(true);
  });
  it('undone past where it was saved it is not, and done again to there it is', () => {
    name('one'); name('two'); savedTrkSong('a.mtrk', null); expect(trk().dirty).toBe(false);
    undo(); expect(trk().dirty).toBe(true);
    redo(); expect(trk().dirty).toBe(false);
  });
  it('a song changed while its file was written is not saved, until that is undone', () => {
    name('one'); const written = trk().song;
    name('two'); savedTrkSong('a.mtrk', null, written); expect(trk().dirty).toBe(true);
    undo(); expect(trk().dirty).toBe(false);
  });
  it('one made from a .sid is in no file, whatever is undone', () => {
    openTrkSong(newSong(), null, true); name('one'); undo();
    expect(trk().dirty).toBe(true);
  });
});

describe('a handle that is drawn', () => {
  const pulse = (v: number) => edit('Pulse width', s => ({ ...s, volume: v }), 'pulse'), steps = () => trk().past.map(p => p.what);
  const played = (row: number) => hooks.now!.played({ ch: 0, note: 49, ins: 1, place: { pattern: 0, row } }), note = (row: number) => trk().song.patterns[0].rows[row].note;
  it('is one step, and the notes played meanwhile are a step of their own under it', () => {
    editHeld(); played(1); pulse(1); pulse(2); played(3); pulse(3); played(5); pulse(4); editDone();
    expect(steps()).toEqual(['Notes played', 'Pulse width']); expect(trk().song.volume).toBe(4);
    undo(); expect(trk().song.volume).toBe(15); expect([1, 3, 5].map(note)).toEqual([49, 49, 49]);
    undo(); expect([1, 3, 5].map(note)).toEqual([0, 0, 0]);
    redo(); redo(); expect(trk().song.volume).toBe(4); expect(note(5)).toBe(49);
  });
  const cells = () => trk().song.scenes[0].cells.slice(0, 3).map(c => c?.pattern ?? null), first = (ch: number, merge: string) => edit(merge === 'played' ? 'Notes played' : 'Draw a note', s => trkNewPatternIn(s, 0, ch), merge);
  it('that has made a pattern has what is played meanwhile as a part of its step: without it the patterns have other numbers', () => {
    edit('No patterns', s => ({ ...s, scenes: s.scenes.map(x => ({ ...x, cells: x.cells.map(() => null) })) })); const was = trk().song, last = was.patterns.length;
    editHeld(); first(0, 'drag'); first(1, 'played'); hooks.now!.played({ ch: 1, note: 60, ins: 1, place: { pattern: last + 1, row: 2 } }); edit('Draw a note', s => ({ ...s, volume: 3 }), 'drag'); editDone();
    expect(steps()).toEqual(['No patterns', 'Draw a note']); expect(cells()).toEqual([last, last + 1, null]); const now = trk().song;
    undo(); expect(trk().song).toBe(was); redo(); expect(trk().song).toBe(now); expect(trk().song.patterns[last + 1].rows[2].note).toBe(60);
    // (and no step is laid under the next one for what was put into this one)
    editHeld(); pulse(1); played(1); pulse(2); editDone(); expect(steps()).toEqual(['No patterns', 'Draw a note', 'Notes played', 'Pulse width']);
  });
  it('what is played while it rests is a step for each time, and a drag that ends where it began leaves none', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      editHeld(); pulse(1); played(1); vi.advanceTimersByTime(500); played(2); vi.advanceTimersByTime(3000); played(3); pulse(15); editDone(); expect(steps()).toEqual(['Notes played', 'Notes played']);
      undo(); expect([1, 2, 3].map(note)).toEqual([49, 49, 0]); undo(); expect([1, 2, 3].map(note)).toEqual([0, 0, 0]);
      // (held, but nothing is drawn yet: the same)
      editHeld(); played(1); vi.advanceTimersByTime(3000); played(2); vi.advanceTimersByTime(500); played(3); editDone(); expect(steps()).toEqual(['Notes played', 'Notes played']);
    } finally { vi.useRealTimers(); }
  });
  it('puts a note played where a late one was on its row, and leaves any other command', () => {
    const row = (r: number, cmd: number) => edit('Row', s => ({ ...s, patterns: s.patterns.map((p, i) => (i ? p : { ...p, rows: p.rows.map((x, k) => (k === r ? { note: 40, ins: 2, cmd, arg: 6 } : x)) })) }));
    row(1, CMD.late); row(3, CMD.volume); played(1); played(3);
    expect([1, 3].map(r => trk().song.patterns[0].rows[r])).toEqual([{ note: 49, ins: 1, cmd: 0, arg: 0 }, { note: 49, ins: 1, cmd: CMD.volume, arg: 6 }]);
  });
  it('is one step just after the tempo was tapped, and with it tapped meanwhile', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const at = () => performance.now();
      tap(at()); vi.advanceTimersByTime(400); tap(at()); vi.advanceTimersByTime(1500); tap(at());
      expect(steps()).toEqual(['Tempo']);
      editHeld(); pulse(1); vi.advanceTimersByTime(2500); pulse(2); vi.advanceTimersByTime(300); tap(at()); vi.advanceTimersByTime(300); tap(at()); pulse(3); vi.advanceTimersByTime(3000); pulse(4); editDone();
      expect(steps()).toEqual(['Tempo', 'Tempo', 'Pulse width']);
    } finally { vi.useRealTimers(); }
  });
});

describe('the rows that go round', () => {
  const part = { from: 4, to: 8 }, last = () => told[told.length - 1];
  beforeEach(() => { edit('Scenes', s => trkAddScene(trkAddScene(s, 0), 1)); trk().set({ scene: 1 }); told.length = 0; });
  it('are the scene\'s own, are told as they are set, and are no step to undo', () => {
    const steps = trk().past.length;
    setRange(1, part); expect(trk().ranges).toEqual({ 1: part }); expect(told).toEqual([{ t: 'span', scene: 1, span: part }]); expect(trk().past).toHaveLength(steps);
    setRange(0, { from: 0, to: 2 }); setRange(1, null); expect(trk().ranges).toEqual({ 0: { from: 0, to: 2 } });
  });
  it('are played from the first of them where that is asked for, and all of the scene else', () => {
    const rows = trk().song.scenes[1].rows;
    setRange(1, part); playSong('range'); expect(last()).toEqual({ t: 'play', scene: 1, row: 4, loop: true, span: part });
    for (const [from, x] of [['loop', { scene: 1, row: 0, loop: true }], ['scene', { scene: 1, row: 0, loop: false }], ['start', { scene: 0, row: 0, loop: false }]] as const) { playSong(from); expect(last()).toEqual({ t: 'play', ...x, span: null }); }
    setRange(1, { from: 4, to: Infinity }); playSong('range'); expect(last()).toMatchObject({ row: 4, span: { from: 4, to: Infinity } });
    for (const none of [null, { from: 0, to: rows + 5 }, { from: rows, to: Infinity }]) { setRange(1, none); playSong('range'); expect(last()).toEqual({ t: 'play', scene: 1, row: 0, loop: true, span: null }); }
    // (the song goes on, and the scene that plays is to go round: the rows are those of that one)
    setRange(1, part); useTrkNow.setState({ mode: 'song', scene: 1 }); trk().set({ scene: 0 });
    loopSong(true, true); expect(told.slice(-2)).toEqual([{ t: 'loop', on: true }, { t: 'span', scene: 1, span: part }]); loopSong(true); expect(last()).toEqual({ t: 'span', scene: 1, span: null }); loopSong(false, true); expect(told.slice(-2)).toEqual([{ t: 'loop', on: false }, { t: 'span', scene: 1, span: null }]);
  });
  it('counts in while what is played is written, when that is set, and not in Live nor for what is only heard', () => {
    const bars = (view: 'edit' | 'roll' | 'live', record: boolean, countIn: number, counted?: boolean) => { setPref('view', view); setPref('countIn', countIn); trk().set({ record }); playSong('start', counted); return (last() as { count?: { bars: number } }).count?.bars; };
    setPref('click', 50); expect([bars('edit', true, 1), bars('roll', true, 2), bars('edit', true, 0), bars('edit', false, 1), bars('live', true, 1), bars('edit', true, 1, false)]).toEqual([1, 2, undefined, undefined, undefined, undefined]);
    bars('edit', true, 1); expect(last()).toMatchObject({ count: { bars: 1, loud: 0.25 } });
    setPref('countIn', 0); setPref('click', 60);
  });
  it('stay with their scene when it is moved or changed, go with one that is deleted, and another song has none', () => {
    setRange(1, part); edit('Move', s => trkMoveScene(s, 1, 2)); expect(trk().ranges).toEqual({ 2: part }); undo(); expect(trk().ranges).toEqual({ 1: part });
    edit('Rows', s => trkSetRow(s, s.scenes[1].cells.find(c => c)?.pattern ?? 0, 0, { note: 40, ins: 1, cmd: 0, arg: 0 })); edit('Name', s => ({ ...s, scenes: s.scenes.map((x, i) => (i === 1 ? { ...x, name: 'Other', rows: 6 } : x)) })); expect(trk().ranges).toEqual({ 1: part });
    edit('Delete', s => trkDeleteScene(s, 0)); expect(trk().ranges).toEqual({ 0: part }); edit('Delete', s => trkDeleteScene(s, 0)); expect(trk().ranges).toEqual({});
    setRange(0, part); openTrkSong(newSong()); expect(trk().ranges).toEqual({});
  });
});

describe('by hand', () => {
  it('what is set is told as the sound opens, before the first note', () => {
    setMuted(5); told.length = 0; hooks.now!.opened();
    expect(told).toContainEqual({ t: 'mute', mask: 5 });
  });
  it('a MIDI keyboard writes only while the tracker is seen, and leaving it lets go what is held', () => {
    setPref('view', 'edit');
    handOn('midi', 49); handOff('midi'); expect(trk().past.length).toBe(0);
    trackerSeen(true); handOn('midi', 49); handOff('midi'); expect(trk().past.map(p => p.what)).toEqual(['Write a note']);
    useLive.setState({ sweeping: true }); holdRows(1); useLive.setState({ hold: 1 }); handOn('key', 50); told.length = 0;
    trackerSeen(false);
    expect(told).toEqual([{ t: 'off', ch: 0, note: 50, write: false }, { t: 'hold', rows: 0 }, { t: 'sweep', sweep: null }]);
    expect(useLive.getState()).toMatchObject({ hold: 0, sweeping: false });
  });
});

describe('live', () => {
  const says = () => told.map(x => (x as { t: string }).t).filter(t => ['launch', 'scene', 'stop', 'ends'].includes(t)), cell = { pattern: 0, transpose: 0 };
  const plays = (on: boolean, waiting: (null | undefined)[] = []) => useTrkNow.setState({ mode: 'live', liveScene: on ? 0 : -1, playing: [on ? cell : null, null, null, null], waiting, places: [null, null, null, null] });
  it('Space starts, stops at the next bar, and at once when it is pressed again; the large button stops at once', () => {
    useTrkNow.setState({ mode: 'stop', playing: [], waiting: [] }); told.length = 0;
    playOrEnd(); expect(says()).toEqual(['scene']);
    plays(true); told.length = 0; playOrEnd(); expect(says()).toEqual(['launch', 'launch', 'launch', 'launch', 'ends']); expect(told[0]).toEqual({ t: 'launch', ch: 0, cell: null });
    plays(true, [null]); playOrEnd(); expect(says().pop()).toBe('stop');
    // (all has stopped, and the clock goes on: it starts again)
    plays(false); told.length = 0; playOrEnd(); expect(says()).toEqual(['scene']);
    plays(true); told.length = 0; playStop(); expect(says()).toEqual(['stop']);
    useTrkNow.setState({ mode: 'stop', playing: [], waiting: [] });
  });
  it('a take made into scenes leaves the view as it is, with the frame on the first of them', async () => {
    const { addTake, dropTake, useTakes } = await import('../src/lib/tracker-set');
    setPref('view', 'live');
    const n = trk().song.scenes.length, row = { note: 49, ins: 1, cmd: 0, arg: 0 }, none = { cell: null, row: 0, played: { ...row, note: 0, ins: 0 }, quiet: false, odd: false };
    const rows = Array.from({ length: 16 }, (_, i) => [i ? none : { ...none, played: row }, none, none, none]), { instruments, samples } = trk().song;
    useTakes.setState({ list: [{ id: 1, set: { rows, hand: [], instruments, samples }, sound: { samples: 0 }, by: {}, other: false, rows: 16, bar: 16, added: false, saved: false, stem: 'a' } as unknown as ReturnType<typeof useTakes.getState>['list'][number]] });
    addTake(1);
    expect(trk().song.scenes.length).toBeGreaterThan(n); expect(trk().view).toBe('live'); dropTake(1);
    expect(useLive.getState().at).toEqual({ scene: n, ch: -1 }); expect(trk().scene).toBe(n);
  });
  it('the instrument is folded unless the window is high, the piano too, until they are asked for', () => {
    setPref('sizes', {}); setPref('view', 'live');
    vi.stubGlobal('innerHeight', 920); expect(footOff(trk())).toBe(true);
    vi.stubGlobal('innerHeight', 1080); expect(footOff(trk())).toBe(false);
    foldFoot(); expect(footOff(trk())).toBe(true); foldFoot(); expect(footOff(trk())).toBe(false);
    expect(pianoOff(trk())).toBe(true); foldPiano(); expect(pianoOff(trk())).toBe(false); foldPiano();
    // (Edit has its own)
    setPref('view', 'edit'); expect([footOff(trk()), pianoOff(trk())]).toEqual([false, false]);
    setPref('sizes', {});
  });
});

describe('how the song stands', () => {
  it('is known in a hidden window too, which has no animation frames, and is still when the player is gone', () => {
    const now = { ...useTrkNow.getState(), mode: 'live' as const, taken: 7 };
    hooks.now!.now(now); expect(useTrkNow.getState().taken).toBe(-1);
    vi.stubGlobal('document', { hidden: true }); hooks.now!.now(now); expect(useTrkNow.getState()).toMatchObject({ mode: 'live', taken: 7 }); vi.stubGlobal('document', undefined);
    hooks.now!.gone(); expect(useTrkNow.getState()).toMatchObject({ mode: 'stop', taken: -1 });
  });
});

describe('the channels not heard', () => {
  it('are the same ones when the song gets another number of SIDs, and the player is told', () => {
    setMuted(0b1010); trk().set({ armed: 0b1001 });
    edit('Two SIDs', s => trkSetSids(s, 2).song);
    expect([trk().muted, trk().armed]).toEqual([0b1000010, 0b1000001]); expect(told[told.length - 1]).toEqual({ t: 'mute', mask: 0b1000010 });
    setMuted(0b0001010); undo();
    expect(trk().muted).toBe(0b0010); expect(told[told.length - 1]).toEqual({ t: 'mute', mask: 0b0010 });
    trk().set({ armed: 0 }); setMuted(0);
  });
});

describe('when a clip starts', () => {
  it('goes with the song\'s own beat and bar, as they are changed, undone and with another song', () => {
    const rows = () => told.filter((x): x is { t: string; rows: number } => (x as { t: string }).t === 'quantize').map(x => x.rows);
    told.length = 0; setPref('quantize', 'bars2'); edit('Bar', s => ({ ...s, bar: 12 })); name('one'); undo(); undo(); expect(rows()).toEqual([32, 24, 32]);
    told.length = 0; setPref('quantize', 'beat'); edit('Beat', s => ({ ...s, beat: 3 })); openTrkSong({ ...newSong(), beat: 6 }); expect(rows()).toEqual([4, 3, 6]);
    setPref('quantize', 'now'); expect(rows().pop()).toBe(1); setPref('quantize', 'bar'); expect(rows().pop()).toBe(16);
  });
});

describe('what is marked', () => {
  const rows = (n: number) => edit('Length of a scene', s => ({ ...s, scenes: s.scenes.map(x => ({ ...x, rows: n })) }));
  it('is inside the scene as it is made shorter, and gone when all of it is', () => {
    const mark = { ch0: 1, row0: 50, ch1: 0, row1: 10 };
    rows(64); trk().set({ mark }); rows(51); expect(trk().mark).toBe(mark);
    rows(16); expect(trk().mark).toEqual({ ...mark, row0: 15 });
    rows(10); expect(trk().mark).toBeNull();
  });
});

describe('the song kept', () => {
  it('when it cannot be, it is said once, and asked about as Mimir closes', async () => {
    // (what was kept could not be looked for as it began: that is said too, and it is put aside, not written over)
    await loadKept(newSong); expect(trk().problem).toMatch(/could not be looked for: no answer/); expect(trk().ready).toBe(true);
    disk.full = true; trk().set({ problem: null, unkept: null });
    name('one'); await keepNow(); expect(trk().problem).toMatch(/not kept for the next start: the disk is full/);
    trk().set({ problem: null }); name('two'); expect(await unkeptNow()).toMatchObject({ what: 'two', why: 'the disk is full' }); expect(trk().problem).toBeNull();
    disk.full = false; name('three'); expect(await unkeptNow()).toBeNull(); expect(trk().unkept).toBeNull(); expect(trk().aside.map(a => a.name)).toEqual(['old.mtrk']);
    name('four'); await keepNow(); expect(kept).toEqual(['three', 'four']);
  });
  it('is written at once when it is asked for, as it is then, and only when it was changed', async () => {
    await loadKept(newSong); await keepNow(); kept.length = 0;
    name('one'); name('two'); await keepNow(); await keepNow();
    expect(kept).toEqual(['two']);
  });
});

describe('the question before another song', () => {
  it('that comes while one is open is asked in its place, and answered', async () => {
    await loadKept(newSong); name('one');
    const first = newTrk(), ask = () => useTrkFiles.getState().ask;
    await vi.waitFor(() => expect(ask()?.what).toBe('a new song'));
    const second = openTrkMade({ ...newSong(), title: 'two' }, 'two.mtrk');
    expect(await first).toBe(false); await Promise.resolve(); expect(ask()?.what).toBe('two.mtrk'); expect(trk().song.title).toBe('one');
    ask()!.answer('drop'); expect(await second).toBe(true); expect(ask()).toBeNull(); expect(trk().song.title).toBe('two');
  });
});

describe('the demo song', () => {
  it('opens with the instrument shown that its second voice plays first, so that the handles are heard', async () => {
    expect(await openTrkDemo()).toBe(true);
    const { song, ins, cursor, dirty } = trk(), rows = song.patterns[song.scenes[0].cells[1]!.pattern].rows;
    expect(cursor.ch).toBe(1); expect(dirty).toBe(false);
    expect(rows.filter(r => r.ins === ins).length).toBeGreaterThan(rows.filter(r => r.ins && r.ins !== ins).length);
  });
});
