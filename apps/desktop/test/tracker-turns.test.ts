/* What the wheels and knobs of a MIDI device turn in SidTracker (spec 10.10): how far each goes, what is told to what
 * plays, what of it is written and let go of then, the envelope they set in the song, and that it is all let go
 * (lib/tracker-learn.ts, lib/tracker-turns.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrkSoundHooks } from '../src/lib/tracker-audio';
const told: Record<string, unknown>[] = [];
let hooks: TrkSoundHooks | null = null;
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: (_s: unknown, ...d: Record<string, unknown>[]) => { told.push(...d); }, trkOpen: vi.fn(), trkHooks: (h: TrkSoundHooks) => { hooks = h; }, trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: Record<string, unknown>[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: vi.fn(), trkTaking: () => false, trkScope: () => false }));
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => null, dropAside: async () => undefined, keepSong: async () => null }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('requestAnimationFrame', () => 0);
const { edit, editDone, editHeld, openTrkSong, setPref, trk, turnedNow, undo, useTracker } = await import('../src/store/tracker');
const { letGo, onlyHeard, trackerSeen } = await import('../src/lib/tracker-keys');
const { panic, setSweep, setStays, sweepIs, sweepOff, sweepTo, useLive } = await import('../src/lib/tracker-perform');
const { controlOf, endsOf, knobAt, movedBy, moves, pairOn, placeOf, tidyPairs, turnedTo, turnPairs, TURNS, turnsFor, turnText, valueAt, WHEELS } = await import('../src/lib/tracker-learn');
const { knobsBack, PAD, performGone, pressed, setEnds, setTurn, springBack, turnControl, turnsAtFirst, useTurns } = await import('../src/lib/tracker-turns');
const { NOT_TURNED, trkDemoSong, trkHandHas } = await import('@mimir/core');

const PITCH = 'w|pitch', MOD = 'w|mod', TOUCH = 'w|touch', KNOB = controlOf('nano', 'c', 0, 74), OTHER = controlOf('nano', 'c', 0, 71);
const turns = () => told.filter(x => x.t === 'turn').map(x => x.turned as typeof NOT_TURNED), last = () => turns().pop(), sweeps = () => told.filter(x => x.t === 'sweep');
beforeEach(() => { trackerSeen(true); setPref('pairs', []); setPref('turnWho', 'mine'); openTrkSong(trkDemoSong(), 'a.mtrk'); letGo(true); useLive.setState({ stays: false, mode: 1, voices: 0 }); useTracker.setState({ armed: 0, cursor: { ch: 0, row: 0, col: 0 } }); told.length = 0; });

describe('how far a control turns', () => {
  it('the pitch wheel goes from its middle to either end, and is where the song has it there', () => {
    const p = pairOn([], PITCH)!; expect([-1, -0.5, 0, 0.5, 1].map(x => turnedTo(p, x))).toEqual([-2, -1, 0, 1, 2]);
    const own = { on: PITCH, does: 'bend', from: -12, to: 7 }; expect([-1, -0.5, 0, 0.5, 1].map(x => turnedTo(own, x))).toEqual([-12, -6, 0, 3.5, 7]);
    // (the ends the other way about: up is down)
    expect([-1, 1].map(x => turnedTo({ on: PITCH, does: 'bend', from: 2, to: -2 }, x))).toEqual([2, -2]);
    // (a vibrato has no other way: it is as much down as up)
    expect([-1, -0.5, 0, 1].map(x => turnedTo({ on: PITCH, does: 'vibrato', to: 80 }, x))).toEqual([80, 40, 0, 80]);
  });
  it('a wheel at its foot, and a key that is not pressed harder, move nothing, whatever they do', () => {
    for (const on of [MOD, TOUCH]) for (const does of turnsFor(on)) if (moves(on, does)) expect(turnedTo({ on, does, from: 9 }, 0)).toBe(0);
    expect(turnedTo({ on: TOUCH, does: 'cutoff' }, 1)).toBe(-60); expect(turnedTo({ on: MOD, does: 'cutoff' }, 0.5)).toBe(50);
  });
  it('a knob goes from one end to the other, and has a place where the song is as it was', () => {
    expect([0, 64, 127].map(knobAt)).toEqual([0, 0.5, 1]);
    const at = (from: number, to: number) => Array.from({ length: 128 }, (_, v) => turnedTo({ on: KNOB, does: 'bend', from, to }, knobAt(v)));
    for (const [from, to] of [[-2, 2], [-1, 3], [-12, 5], [7, -24]]) { const a = at(from, to); expect(a.filter(v => v === 0).length).toBeGreaterThan(0); expect(a.filter(v => v === 0).length).toBeLessThan(3); expect([a[0], a[127]]).toEqual([from, to]); }
    // (one that has no such place between its ends has none)
    expect(at(1, 3).every(v => v >= 1)).toBe(true); expect(turnedTo({ on: KNOB, does: 'volume', from: 20, to: 80 }, 0.5)).toBe(50);
  });
  it('only what can be moved from where it is can be turned by what goes back by itself', () => {
    expect(turnsFor(PITCH)).toEqual(['bend', 'vibrato', 'pulse', 'cutoff', 'resonance']); expect(turnsFor(TOUCH)).toEqual(turnsFor(PITCH)); expect(turnsFor(MOD).length).toBe(TURNS.length); expect(turnsFor(KNOB).length).toBe(TURNS.length);
    for (const on of [PITCH, TOUCH]) for (const d of turnsFor(on)) expect(moves(on, d)).toBe(true);
    for (const on of [...WHEELS.map(w => w.on), KNOB]) for (const d of turnsFor(on)) { const e = endsOf(on, d); for (const v of [e.from, e.to]) { expect(v).toBeGreaterThanOrEqual(e.least); expect(v).toBeLessThanOrEqual(e.most); } expect(e.to).not.toBe(e.from); }
  });
  it('is drawn on a line where every value has its place, and the small bends more room', () => {
    for (const on of [PITCH, KNOB]) for (const does of turnsFor(on)) { const e = endsOf(on, does); expect([placeOf(does, e, e.least), placeOf(does, e, e.most)]).toEqual([0, 1]); for (let v = e.least, was = -1; v <= e.most; v++) { const p = placeOf(does, e, v); expect(p).toBeGreaterThan(was); expect(Math.round(valueAt(does, e, p)) - v).toBeCloseTo(0, 9); was = p; } }
    const e = endsOf(PITCH, 'bend'); expect(placeOf('bend', e, 2) - placeOf('bend', e, -2)).toBeGreaterThan(0.25); expect(placeOf('bend', e, 0)).toBe(0.5); expect([valueAt('bend', e, -1), valueAt('bend', e, 2)]).toEqual([-24, 24]);
  });
  it('is said as it is heard', () => {
    expect([turnText(PITCH, 'bend', 2), turnText(PITCH, 'bend', -1), turnText(PITCH, 'bend', 0), turnText(MOD, 'vibrato', 50), turnText(PITCH, 'cutoff', -60), turnText(KNOB, 'cutoff', 60), turnText(KNOB, 'pulse', 20)]).toEqual(['+2 semitones', '−1 semitone', '0 semitones', '50 cents', '−60 %', '60 %', '+20 %']);
    expect([0, 100].map(v => turnText(KNOB, 'attack', v))).toEqual(['2 ms', '8 s']); expect([0, 100].map(v => turnText(KNOB, 'release', v))).toEqual(['6 ms', '24 s']);
  });
});

describe('what was kept', () => {
  it('is read with care: a control does only what it can, and no further than it goes', () => {
    expect(tidyPairs([{ on: PITCH, does: 'bend', from: -99, to: 7.4 }, { on: TOUCH, does: 'volume' }, { on: 'w|foot', does: 'bend' }, { on: MOD, does: 'none' }, { on: KNOB, does: 'none' }, { on: controlOf('nano', 'n', 0, 60), does: 'bend' }, { on: PITCH + 'x', does: 'bend' }])).toEqual([{ on: PITCH, does: 'bend', from: -24, to: 7 }, { on: MOD, does: 'none' }]);
    expect(tidyPairs([{ on: KNOB, does: 'cutoff', from: '1', to: NaN }, { on: MOD, does: 'vibrato', from: 30, to: 90 }])).toEqual([{ on: KNOB, does: 'cutoff' }, { on: MOD, does: 'vibrato', to: 90 }]);
    // (as they were kept before there were ends)
    expect(tidyPairs([{ on: KNOB, does: 'cutoff' }, { on: OTHER, does: 'resonance' }])).toEqual([{ on: KNOB, does: 'cutoff' }, { on: OTHER, does: 'resonance' }]);
  });
  it('several controls can turn the same thing, one that is pressed is done by one', () => {
    expect(tidyPairs([{ on: KNOB, does: 'bend' }, { on: OTHER, does: 'bend' }]).length).toBe(2);
    expect(turnPairs([{ on: KNOB, does: 'pulse' }, { on: 'n|0|1|x', does: 'stop' }]).map(p => [p.on, p.does])).toEqual([[PITCH, 'bend'], [MOD, 'cutoff'], [TOUCH, 'none'], [KNOB, 'pulse']]);
  });
});

describe('turned', () => {
  it('the pitch, the vibrato, the pulse width and the filter are told as one whole, and once', () => {
    turnControl(PITCH, 1); expect(told).toEqual([{ t: 'turn', turned: { ...NOT_TURNED, bend: 2, voices: 7 } }]); turnControl(PITCH, 1); expect(told.length).toBe(1);
    setPref('pairs', [{ on: MOD, does: 'vibrato' }, { on: KNOB, does: 'pulse', from: -50, to: 50 }, { on: TOUCH, does: 'cutoff' }, { on: OTHER, does: 'bend', from: 0, to: 12 }]);
    turnControl(MOD, 0.5); turnControl(KNOB, 1); turnControl(TOUCH, 1); expect(last()).toEqual({ bend: 2, vibrato: 0.25, pulse: 2048, cutoff: -1228, resonance: 0, who: 0, mode: 1, voices: 7 });
    // (two that turn the same thing are added up)
    turnControl(OTHER, 1); expect(last()!.bend).toBe(14); turnControl(PITCH, 0); expect(last()!.bend).toBe(12);
    turnControl(TOUCH, 0); turnControl(MOD, 0); turnControl(OTHER, 0); turnControl(KNOB, 0.5); expect(last()).toBe(NOT_TURNED);
  });
  it('with nothing turned nothing is told, whatever else is done', () => {
    turnControl(PITCH, 0); useTracker.setState({ armed: 3 }); setPref('turnWho', 'all'); setSweep({ mode: 4 }); setPref('pairs', [{ on: KNOB, does: 'pulse' }]); turnControl(KNOB, 0.5); springBack(); letGo(); expect(turns()).toEqual([]);
  });
  it('is for the notes played by hand, the voices the keys play, or all', () => {
    turnControl(PITCH, 1); expect(last()!.who).toBe(0); setPref('turnWho', 'keys'); expect(last()!.who).toBe(1);
    useTracker.setState({ cursor: { ch: 2, row: 5, col: 0 } }); expect(last()!.who).toBe(4); useTracker.setState({ armed: 0b1011 }); expect(last()!.who).toBe(3); setPref('turnWho', 'all'); expect(last()!.who).toBe(7);
    // (a row further down is no other voice)
    const n = turns().length; setPref('turnWho', 'keys'); useTracker.setState({ armed: 0 }); const m = turns().length; useTracker.setState({ cursor: { ch: 2, row: 6, col: 1 } }); expect(turns().length).toBe(m); expect(m).toBeGreaterThan(n);
  });
  it('the filter moved from where the song has it goes through as the live view has it', () => {
    setPref('pairs', [{ on: PITCH, does: 'cutoff', from: -100, to: 100 }]); useLive.setState({ voices: 2 }); turnControl(PITCH, -1); expect(last()).toMatchObject({ cutoff: -2047, mode: 1, voices: 2 }); expect(sweeps()).toEqual([]);
    setSweep({ mode: 4 }); expect(last()).toMatchObject({ mode: 4 }); setSweep({ voices: 0 }); expect(last()).toMatchObject({ voices: 7 });
  });
  it('the modulation wheel takes the filter, and all the way back lets it go; a knob takes it, and it stays', () => {
    turnControl(MOD, 1); expect(sweeps().pop()).toMatchObject({ sweep: { cutoff: 0x7ff } }); expect(useLive.getState()).toMatchObject({ sweeping: true, stays: false }); turnControl(MOD, 0); expect(sweeps().pop()).toEqual({ t: 'sweep', sweep: null });
    setPref('pairs', [{ on: KNOB, does: 'cutoff', from: 100, to: 50 }]); turnControl(KNOB, 1); expect(sweeps().pop()).toMatchObject({ sweep: { cutoff: 1024 } }); expect(useLive.getState().stays).toBe(true); sweepOff(); expect(useLive.getState().sweeping).toBe(true); expect(turns()).toEqual([]);
  });
  it('the volume is turned, and is no part of the song', () => {
    setPref('pairs', [{ on: KNOB, does: 'volume', from: 0, to: 80 }]); turnControl(KNOB, 0.5); expect(trk().volume).toBe(40); expect(trk().past.length).toBe(0); setPref('volume', 70);
  });
});

describe('the envelope of the instrument that is picked', () => {
  const env = () => { const i = trk().song.instruments[trk().ins - 1]; return [i.ad >> 4, i.ad & 15, i.sr >> 4, i.sr & 15]; };
  it('is set in sixteenths, each of its four for itself, and undone as one step', () => {
    useTracker.setState({ ins: 3 }); const was = env(), all = ['attack', 'decay', 'sustain', 'release'] as const, others = trk().song.instruments.filter((_, i) => i !== 2);
    all.forEach((does, k) => {
      setPref('pairs', [{ on: KNOB, does }]); const n = trk().past.length;
      for (const x of [0, 0.2, 0.4, 0.61, 1]) turnControl(KNOB, x);
      expect(env()).toEqual(was.map((v, i) => (i === k ? 15 : v))); expect(trk().past.length).toBe(n + 1); expect(trk().past[n].what).toBe(does[0].toUpperCase() + does.slice(1));
      undo(); expect(env()).toEqual(was);
    });
    expect(trk().song.instruments.filter((_, i) => i !== 2)).toEqual(others); expect(turns()).toEqual([]);
  });
  it('turned while the other hand draws a handle, it is a step of its own beside the drag\'s', () => {
    useTracker.setState({ ins: 3 }); setPref('pairs', [{ on: KNOB, does: 'attack' }]); const was = trk().song, volume = (v: number) => edit('Volume', s => ({ ...s, volume: v }), 'drag');
    editHeld(); volume(3); for (const x of [0.2, 0.5]) turnControl(KNOB, x); volume(5); turnControl(KNOB, 1); volume(9); editDone();
    expect(trk().past.map(p => p.what)).toEqual(['Attack', 'Volume']); expect([trk().song.volume, env()[0]]).toEqual([9, 15]);
    undo(); expect(trk().song.volume).toBe(was.volume); expect(env()[0]).toBe(15); undo(); expect(trk().song).toBe(was);
  });
  it('is left as it is while the song is not seen', () => { setPref('pairs', [{ on: KNOB, does: 'attack' }]); trackerSeen(false); const was = trk().song; turnControl(KNOB, 1); expect(trk().song).toBe(was); trackerSeen(true); turnControl(KNOB, 0.9); expect(trk().song).not.toBe(was); });
});

describe('let go', () => {
  const at = () => Object.keys(useTurns.getState().at);
  it('what goes back by itself is back, a knob is where it was put; all of it is as the song has it when that is asked for', () => {
    setPref('pairs', [{ on: KNOB, does: 'pulse' }, { on: MOD, does: 'vibrato' }]); turnControl(PITCH, 1); turnControl(MOD, 1); turnControl(KNOB, 1);
    letGo(); expect(last()).toMatchObject({ bend: 0, vibrato: 0.5, pulse: 1638 }); expect(at()).toEqual([MOD, KNOB]);
    letGo(true); expect(last()).toBe(NOT_TURNED); expect(at()).toEqual([]);
    turnControl(KNOB, 1); knobsBack(); expect(last()).toBe(NOT_TURNED); turnControl(KNOB, 1); panic(); expect(last()).toBe(NOT_TURNED); expect(at()).toEqual([]);
  });
  it('the wheel that held the filter is back with it, unless the filter stays', () => {
    turnControl(MOD, 0.5); letGo(); expect(at()).toEqual([]); expect(useLive.getState().sweeping).toBe(false);
    turnControl(MOD, 0.5); setStays(true); letGo(); expect(at()).toEqual([MOD]); expect(useLive.getState().sweeping).toBe(true);
  });
  it('another song has nothing of it, and an edit of this one leaves it', () => {
    turnControl(PITCH, 1); edit('Title', s => ({ ...s, title: 'x' })); undo(); expect(turnedNow().bend).toBe(2); expect(at()).toEqual([PITCH]);
    openTrkSong(trkDemoSong(), 'b.mtrk'); expect(turnedNow()).toBe(NOT_TURNED); expect(last()).toBe(NOT_TURNED); expect(at()).toEqual([]);
  });
});

describe('written as the song plays', () => {
  const written = () => told.filter(x => x.t === 'writes').pop() as { on: boolean; ch: number; stays: string[] } | undefined;
  const left = (kind: 'bend' | 'pulse' | 'filter' | 'cutoff') => hooks!.letGo(kind, trkHandHas(kind, turnedNow(), sweepIs()));
  beforeEach(() => { pressed(null); onlyHeard(false); useTracker.setState({ view: 'edit', record: true, overdub: false }); told.length = 0; });
  it('is told as the notes that are played are written: with Write notes, live with Write what I play, and not where nothing is seen of it', () => {
    useTracker.setState({ record: false }); expect(written()!.on).toBe(false); useTracker.setState({ record: true }); expect(written()!.on).toBe(true); useTracker.setState({ view: 'live' }); expect(written()!.on).toBe(false); useTracker.setState({ overdub: true }); expect(written()!.on).toBe(true);
    onlyHeard(true); expect(written()!.on).toBe(false); onlyHeard(false); expect(written()!.on).toBe(true); trackerSeen(false); expect(written()!.on).toBe(false); trackerSeen(true); expect(written()!.on).toBe(true);
    // (the first voice the keys play has the filter)
    useTracker.setState({ armed: 0b110 }); expect(written()!.ch).toBe(1); useTracker.setState({ armed: 0, cursor: { ch: 2, row: 0, col: 0 } }); expect(written()!.ch).toBe(2);
    const n = told.length; useTracker.setState({ cursor: { ch: 2, row: 9, col: 0 } }); expect(told.length).toBe(n);
  });
  it('knows what stays where it is left: a knob that is away from where the song has it, and the modulation wheel, but not under the mouse', () => {
    setPref('pairs', [{ on: KNOB, does: 'pulse' }]); turnControl(PITCH, 1); expect(written()?.stays ?? []).toEqual([]); turnControl(KNOB, 1); expect(written()!.stays).toEqual(['pulse']); turnControl(KNOB, 0.5); expect(written()!.stays).toEqual([]);
    turnControl(MOD, 0.5); expect(written()!.stays).toEqual(['filter']); pressed(MOD); expect(written()!.stays).toEqual([]); pressed(null); expect(written()!.stays).toEqual(['filter']); turnControl(MOD, 0); expect(written()!.stays).toEqual([]);
    // (two that turn the same thing: it is held as long as one of them is)
    setPref('pairs', [{ on: KNOB, does: 'bend' }]); turnControl(PITCH, 0); turnControl(KNOB, 1); expect(written()!.stays).toEqual(['bend']); turnControl(PITCH, 0.5); expect(written()!.stays).toEqual([]);
  });
  it('the filter drawn on the live view\'s surface stays when it is told to', () => {
    pressed(PAD); sweepTo(0.4, 0.4); expect(written()?.stays ?? []).toEqual([]); pressed(null); sweepOff(); expect(written()?.stays ?? []).toEqual([]);
    setStays(true); pressed(PAD); sweepTo(0.4, 0.4); expect(written()?.stays ?? []).toEqual([]); pressed(null); expect(written()!.stays).toEqual(['filter']); expect(sweepIs()).toMatchObject({ mode: 1, voices: 7 });
  });
  it('and lets go of that when the song has it, unless it was turned further meanwhile', () => {
    setPref('pairs', [{ on: KNOB, does: 'pulse' }, { on: OTHER, does: 'pulse' }]); turnControl(KNOB, 1); turnControl(OTHER, 1); turnControl(PITCH, 1); const was = trkHandHas('pulse', turnedNow(), null); turnControl(KNOB, 0.9); hooks!.letGo('pulse', was); expect(turnedNow().pulse).not.toBe(0);
    left('pulse'); expect(turnedNow()).toMatchObject({ pulse: 0, bend: 2 }); expect(Object.keys(useTurns.getState().at)).toEqual([PITCH]);
    turnControl(MOD, 0.7); setStays(true); left('filter'); expect(sweepIs()).toBeNull(); expect(useLive.getState().sweeping).toBe(false); expect(sweeps().pop()).toEqual({ t: 'sweep', sweep: null }); expect(Object.keys(useTurns.getState().at)).toEqual([PITCH]);
    const n = told.length; left('cutoff'); expect(told.length).toBe(n);
  });
  it('is in the song as it is told, one step to undo for as long as the hand has it', () => {
    const was = trk().song, line = (to: number, v: number, hold = 1) => ({ ch: 0, pattern: 0, kind: 'bend' as const, from: 0, to, move: { points: [{ t: 0, v: 0 }, { t: to, v }] }, hold }), t = vi.spyOn(performance, 'now').mockReturnValue(1e6);
    hooks!.turned([line(5040, 9)]); expect(trk().song.patterns[0].moves).toEqual({ bend: [line(5040, 9).move] }); t.mockReturnValue(1e6 + 20_000); hooks!.turned([line(9000, 20)]); expect(trk().song.patterns[0].moves).toEqual({ bend: [line(9000, 20).move] });
    expect(trk().past.map(p => p.what)).toEqual(['Wheels and knobs turned']); t.mockReturnValue(1e6 + 40_000); hooks!.turned([line(9000, 3, 2)]); expect(trk().past).toHaveLength(2); t.mockRestore(); undo(); undo(); expect(trk().song).toBe(was);
    // (a pattern that is not there any more has none)
    hooks!.turned([{ ...line(9, 9, 3), pattern: 99 }]); expect(trk().song).toBe(was);
  });
  it('the live view goes away with the mouse still on the filter\'s surface: that is let go of', () => {
    pressed(PAD); sweepTo(0.4, 0.4); performGone(); expect(useTurns.getState().pressed).toBeNull(); expect(sweepIs()).toBeNull(); expect(useLive.getState().hold).toBe(0);
    // (one that is to stay does, and is one that nobody holds: it is let go of when the song has it)
    setStays(true); pressed(PAD); sweepTo(0.4, 0.4); performGone(); expect(sweepIs()).not.toBeNull(); expect(written()!.stays).toEqual(['filter']);
    // (a wheel that the mouse has, in the view that comes, is held still)
    pressed(MOD); performGone(); expect(useTurns.getState().pressed).toBe(MOD); pressed(null);
  });
});

describe('what a control does, set by hand', () => {
  it('another thing lets the first one go, and a knob begins with it as it is moved', () => {
    setTurn(KNOB, 'pulse'); turnControl(KNOB, 1); expect(last()!.pulse).toBe(1638); setTurn(KNOB, 'bend'); expect(last()).toBe(NOT_TURNED); expect(useTurns.getState().at).toEqual({}); turnControl(KNOB, 1); expect(last()!.bend).toBe(2);
    setTurn(KNOB, 'none'); expect(last()).toBe(NOT_TURNED); expect(trk().pairs).toEqual([]);
    // (the pitch wheel held up as it is set does the new thing at once)
    turnControl(PITCH, 1); setTurn(PITCH, 'pulse'); expect(last()).toMatchObject({ bend: 0, pulse: 1638 }); setTurn(PITCH, 'none'); expect(last()).toBe(NOT_TURNED); expect(trk().pairs).toEqual([{ on: PITCH, does: 'none' }]); expect(turnControl(PITCH, 0)).toBeUndefined();
  });
  it('the filter that it held is let go', () => {
    turnControl(MOD, 0.5); setTurn(MOD, 'vibrato'); expect(useLive.getState().sweeping).toBe(false); setTurn(KNOB, 'cutoff'); turnControl(KNOB, 0.5); expect(useLive.getState().sweeping).toBe(true); setTurn(KNOB, 'none'); expect(useLive.getState().sweeping).toBe(false);
    // (one that was held by the hand on the live view's surface is not its)
    setTurn(KNOB, 'cutoff'); useLive.setState({ sweeping: true }); setTurn(KNOB, 'bend'); expect(useLive.getState().sweeping).toBe(true); sweepOff(true);
  });
  it('its ends are heard at once, are kept, and leave the order of the knobs', () => {
    setTurn(KNOB, 'pulse'); setTurn(OTHER, 'bend'); turnControl(PITCH, 1); setEnds(PITCH, -12, 12); expect(last()!.bend).toBe(12); setEnds(KNOB, -10, 30);
    expect(trk().pairs).toEqual([{ on: KNOB, does: 'pulse', from: -10, to: 30 }, { on: OTHER, does: 'bend' }, { on: PITCH, does: 'bend', from: -12, to: 12 }]); expect(tidyPairs(trk().pairs)).toEqual(trk().pairs);
    // (the same thing picked again leaves them)
    setTurn(PITCH, 'bend'); expect(pairOn(trk().pairs, PITCH)).toMatchObject({ from: -12 });
  });
  it('all as at first keeps what the pads were taught', () => {
    setPref('pairs', [{ on: 'n|9|36|nano', does: 'pad:0:0' }, { on: KNOB, does: 'cutoff' }, { on: PITCH, does: 'none' }]); setPref('turnWho', 'all'); turnControl(KNOB, 1); turnsAtFirst();
    expect(trk().pairs).toEqual([{ on: 'n|9|36|nano', does: 'pad:0:0' }]); expect(trk().turnWho).toBe('mine'); expect(useLive.getState().sweeping).toBe(false); turnControl(PITCH, 1); expect(last()!.bend).toBe(2);
  });
  it('of what is turned, the knobs are said apart from the wheels', () => {
    const pairs = [{ on: KNOB, does: 'pulse' }, { on: MOD, does: 'vibrato' }], where = { [KNOB]: 1, [MOD]: 1, [PITCH]: 1 };
    expect(movedBy(pairs, where)).toEqual({ pulse: 40, vibrato: 50, bend: 2 }); expect(movedBy(pairs, where, true)).toEqual({ pulse: 40 }); expect(movedBy(pairs, { ...where, [KNOB]: 0.5 }, true)).toEqual({});
  });
});
