/* A set that was recorded (spec 10.10, lib/tracker-set.ts): what is said of it, one that waits under the next, and its
 * sound written in parts by the desktop app. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SetTaken } from '../src/lib/tracker-audio';
import { newSound, soundPut } from '../src/lib/tracker-record';
let sets: { over: (t: SetTaken) => void; full: (s: number) => void };
const told: unknown[] = [], files: { name: string; parts: number[]; last: boolean; dropped: boolean }[] = [], fail = { at: 0 }, going = { on: false }, said: string[] = [];
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: (_s: unknown, ...d: unknown[]) => { told.push(...d); }, trkOpen: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: (h: typeof sets) => { sets = h; }, trkTaking: () => going.on, trkScope: () => false }));
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => null, dropAside: async () => undefined, keepSong: async () => null }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('kr', { onCloseAsked: () => undefined, answerClose: async () => null,
  saveFile: async (r: { name: string; bytes: Uint8Array; more?: boolean }) => { files.push({ name: r.name, parts: [r.bytes.length], last: !r.more, dropped: false }); return { path: `C:/${r.name}`, ...(r.more ? { more: files.length } : {}) }; },
  saveFileMore: async (r: { id: number; bytes?: Uint8Array; last?: boolean }) => { const f = files[r.id - 1]; if (!r.bytes) { f.dropped = true; return null; } if (fail.at && f.parts.length >= fail.at) throw new Error('the disk is full'); f.parts.push(r.bytes.length); if (r.last) f.last = true; return r.last ? { path: `C:/${f.name}` } : null; } });
const { addTake, dropTake, saveTakeSound, takeLacks, takeLength, useTakes } = await import('../src/lib/tracker-set');
const { edit, openTrkSong, redo, trk, undo, useTrkNow } = await import('../src/store/tracker');
const { unkeptNow } = await import('../src/lib/closing');
const { trkUi } = await import('../src/lib/tracker-ui');
const { newSet, ROW_PARTS, trkDemoSong, TrkEngine } = await import('@mimir/core');
trkUi.toast = m => { said.push(m); };

const NO = { tempo: false };
const sound = (seconds: number) => { const s = newSound(1000); for (let i = 0; i < seconds; i += 4) soundPut(s, { data: new Int16Array(4000), n: 4000, stereo: false }); return s; };
/** two bars of the demo song's first scene */
const rows = () => { const e = new TrkEngine(trk().song); e.take = []; e.play(0, 0, true); while (e.take.length < 32) e.tick(); return e.take; };
const taken = (p: Partial<SetTaken> = {}) => sets.over({ set: { ...newSet(), rows: rows() }, sound: sound(8), by: NO, other: false, ...p });
beforeEach(() => { useTakes.setState({ list: [] }); openTrkSong(trkDemoSong(), 'My song.mtrk'); useTrkNow.setState({ taken: -1 }); files.length = said.length = 0; fail.at = 0; });

describe('a set', () => {
  it('says how long it is, and what its scenes do not have', () => {
    taken({ by: { tempo: true } }); const t = useTakes.getState().list[0];
    expect(takeLength(t)).toBe('2 bars, 0:08 of sound'); expect(takeLacks(t)).toBe('Not in the scenes: the tempo, as you changed it. The sound has it');
    addTake(); expect(said.pop()).toMatch(/^The set is in the song: .*Not in them: the tempo, as you changed it$/);
  });
  it('has what was turned in it in the scenes\' patterns, and is one step to undo', () => {
    const was = trk().song, line = { points: [{ t: 4 * ROW_PARTS, v: 0 }, { t: 8 * ROW_PARTS, v: 32 }] };
    taken({ set: { ...newSet(), rows: rows(), turned: [{ ch: 0, pattern: 0, kind: 'bend', from: 4 * ROW_PARTS, to: 8 * ROW_PARTS, move: line, hold: 1 }] } }); expect(takeLacks(useTakes.getState().list[0])).toBe('');
    addTake(); const s = trk().song, first = s.scenes[was.scenes.length], p = s.patterns[first.cells[0]!.pattern]; expect(p.moves).toEqual({ bend: [line] }); expect(s.patterns.filter(x => x.moves)).toEqual([p]); undo(); expect(trk().song).toBe(was);
  });
  it('is both saved and made into scenes, and undone it can be made into them again', async () => {
    const n = trk().song.scenes.length; taken(); addTake(); expect(await saveTakeSound()).toBe(true);
    expect(useTakes.getState().list[0]).toMatchObject({ added: true, saved: true }); expect(trk().song.scenes.slice(n).reduce((k, s) => k + s.rows, 0)).toBe(32);
    undo(); expect(useTakes.getState().list[0].added).toBe(false);
    redo(); expect(useTakes.getState().list[0].added).toBe(true);
  });
  it('undone is the one whose scenes went, not those before it', () => {
    taken(); addTake(); const a = useTakes.getState().list[0]; taken({ sound: sound(12) }); useTakes.setState(s => ({ list: [s.list[0], a] })); addTake();
    const added = () => useTakes.getState().list.map(t => t.added);
    expect(added()).toEqual([true, true]); undo(); expect(added()).toEqual([false, true]); undo(); expect(added()).toEqual([false, false]);
    redo(); expect(added()).toEqual([false, true]); edit('Name', s => ({ ...s, title: 'x' })); expect(added()).toEqual([false, true]);
  });
  it('that nothing was done with waits under the next one', () => {
    taken({ sound: sound(4) }); taken({ sound: sound(8) }); expect(useTakes.getState().list.map(t => t.sound.samples)).toEqual([8000, 4000]);
    addTake(); taken({ sound: sound(12) }); expect(useTakes.getState().list.map(t => t.sound.samples)).toEqual([12000, 4000]);
    dropTake(useTakes.getState().list[0].id); expect(useTakes.getState().list.length).toBe(1);
  });
  it('of another song has its sound alone, and one of nothing is none', () => {
    taken(); openTrkSong(trkDemoSong(), 'b.mtrk'); expect(useTakes.getState().list[0]).toMatchObject({ other: true, rows: 0 });
    useTakes.setState({ list: [] }); taken({ set: newSet(), sound: newSound(1000) }); expect(useTakes.getState().list).toEqual([]); expect(said.pop()).toMatch(/Nothing was played/);
  });
  it('is asked about as the window closes, until something is done with it', async () => {
    expect(await unkeptNow()).toBeNull(); taken(); const u = (await unkeptNow())!;
    expect(u).toMatchObject({ what: 'The set you recorded (2 bars, 0:08 of sound)', sound: true }); expect(await u.save()).toBe(true); expect(await unkeptNow()).toBeNull();
  });
  it('is asked about while its sound is written, and Save waits for that; also when its scenes are in the song', async () => {
    taken({ sound: sound(9000) }); addTake(); expect(await unkeptNow()).toBeNull();
    const first = saveTakeSound(), u = (await unkeptNow())!; expect(u.what).toMatch(/^The set you recorded/);
    expect(await u.save()).toBe(true); expect(await first).toBe(true); expect(files.length).toBe(1); expect(files[0].last).toBe(true); expect(await unkeptNow()).toBeNull();
  });
  it('that is ended and not all here yet is waited for', async () => {
    going.on = true; const u = (await unkeptNow())!; expect(u.what).toBe('The set that is recorded');
    const done = u.save(); going.on = false; taken(); expect(await done).toBe(true); expect(files.length).toBe(1);
    // (over while the question stands there)
    going.on = true; const v = (await unkeptNow())!; going.on = false; taken(); expect(await v.save()).toBe(true); expect(files.length).toBe(2);
  });
});

describe('its sound', () => {
  it('that is short is written at once, a long one in parts', async () => {
    taken(); await saveTakeSound(); expect(files).toEqual([{ name: 'My song live.wav', parts: [44 + 16000], last: true, dropped: false }]);
    taken({ sound: sound(9000) }); await saveTakeSound(useTakes.getState().list[0].id);
    expect(files[1].parts.length).toBeGreaterThan(1); expect(files[1].last).toBe(true); expect(files[1].parts.reduce((a, x) => a + x)).toBe(44 + 18_000_000); expect(useTakes.getState().saving).toBeNull();
  });
  it('that cannot be written is said not to be, and what there was of it is taken away', async () => {
    fail.at = 2; taken({ sound: sound(9000) }); expect(await saveTakeSound()).toBe(false);
    expect(files[0].dropped).toBe(true); expect(said.pop()).toBe('The sound was not saved: the disk is full'); expect(useTakes.getState().list[0].saved).toBe(false);
  });
});
