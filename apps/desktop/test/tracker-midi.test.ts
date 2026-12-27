/* A MIDI device in SidTracker (spec 10.10): the wheels, the pedal, and controls that were set or taught to do other
 * things, with a device of our own in place of a real one (lib/tracker-midi.ts, lib/tracker-learn.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const told: Record<string, unknown>[] = [];
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: (_s: unknown, ...d: Record<string, unknown>[]) => { told.push(...d); }, trkOpen: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: Record<string, unknown>[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: vi.fn(), trkTaking: () => false, trkScope: () => false }));
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => null, dropAside: async () => undefined, keepSong: async () => null }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('requestAnimationFrame', () => 0);
const { setPref, trk, useTrkNow, openTrkSong } = await import('../src/store/tracker');
const { letGo, trackerSeen } = await import('../src/lib/tracker-keys');
const { useLive, sweepOff } = await import('../src/lib/tracker-perform');
const { learn, learning, midiMessage, setMidi, unlist, useLearn, useMidi, wheelAt } = await import('../src/lib/tracker-midi');
const { controlName, controlOf, controlWords, listedPairs, nextThing, paired, thingName, tidyPairs } = await import('../src/lib/tracker-learn');
const { useTurns } = await import('../src/lib/tracker-turns');
const { NOT_TURNED, trkDemoSong } = await import('@mimir/core');

const send = (...d: number[]) => midiMessage('id', d, 'nano'), says = (t: string) => told.filter(x => x.t === t);
const turned = () => says('turn').map(x => x.turned as typeof NOT_TURNED);
beforeEach(() => { openTrkSong(trkDemoSong(), 'a.mtrk'); setPref('view', 'live'); setPref('pairs', []); learning(false, 'press'); letGo(true); told.length = 0; });

describe('the wheels', () => {
  it('the pitch wheel is at nothing where it rests, and all the way at its ends', () => {
    expect([0, 8192, 8192 + 60, 8192 - 60, 16383].map(wheelAt)).toEqual([-1, 0, 0, 0, 1]); expect(wheelAt(12288)).toBeCloseTo(0.5, 1);
  });
  it('it bends two semitones, and leaves the filter; all let go puts it back', () => {
    send(0xe0, 127, 127); expect(told).toEqual([{ t: 'turn', turned: { ...NOT_TURNED, bend: 2, voices: 7 } }]); expect(useLive.getState().sweeping).toBe(false);
    told.length = 0; letGo(); expect(told.filter(x => x.t === 'turn')).toEqual([{ t: 'turn', turned: NOT_TURNED }]);
  });
  it('does what it is set to, on whichever channel and device it is', () => {
    setPref('pairs', [{ on: 'w|pitch', does: 'cutoff' }, { on: 'w|mod', does: 'vibrato', to: 100 }]);
    send(0xe3, 0, 0); expect(turned().pop()).toMatchObject({ bend: 0, cutoff: -2047 }); send(0xe3, 0, 64); midiMessage('other', [0xb5, 1, 127], 'Keys'); expect(turned().pop()).toMatchObject({ vibrato: 1, cutoff: 0 }); expect(useLive.getState().sweeping).toBe(false);
    setPref('pairs', [{ on: 'w|pitch', does: 'none' }]); told.length = 0; send(0xe0, 127, 127); expect(turned()).toEqual([]);
  });
  it('a key that is pressed harder turns what it is set to, one for all keys or each for itself', () => {
    send(0xd0, 127); send(0xa0, 60, 127); expect(turned()).toEqual([]);
    setPref('pairs', [{ on: 'w|touch', does: 'vibrato', to: 127 }]); send(0xd0, 0); told.length = 0; send(0xd0, 100); expect(turned().pop()!.vibrato).toBeCloseTo(1); send(0xd0, 0); expect(turned().pop()).toBe(NOT_TURNED);
    // (of several keys the one held the hardest has it, and one that is let go is not held)
    send(0x90, 60, 90); send(0x90, 64, 90); const at = () => Math.round(useTurns.getState().at['w|touch'] * 127); send(0xa0, 60, 50); send(0xa0, 64, 90); send(0xa0, 60, 60); expect(at()).toBe(90); send(0x80, 64, 0); expect(at()).toBe(60); send(0x80, 60, 0); expect(at()).toBe(0);
  });
  it('taken out, or silenced by the device, all of it is back', () => {
    send(0xe0, 127, 127); send(0xb0, 123, 0); expect(turned().pop()).toBe(NOT_TURNED);
  });
  it('and the modulation wheel is the filter\'s', () => { send(0xb0, 1, 64); expect(useLive.getState().sweeping).toBe(true); send(0xb0, 1, 0); expect(useLive.getState().sweeping).toBe(false); });
});

describe('the pedal', () => {
  it('holds the notes until it is let go, and a note struck again is struck', () => {
    send(0x90, 60, 100); send(0xb0, 64, 127); send(0x80, 60, 0); expect(says('off')).toEqual([]);
    send(0x90, 60, 100); expect(says('on').length).toBe(2); send(0x90, 60, 0); expect(says('off').length).toBe(1);
    send(0xb0, 64, 0); expect(says('off').length).toBe(2);
  });
  it('lets go those alone that are not down', () => {
    send(0xb0, 64, 127); send(0x90, 60, 100); send(0xb0, 64, 0); expect(says('off')).toEqual([]); send(0x80, 60, 0); expect(says('off').length).toBe(1);
  });
});

describe('a control that is taught', () => {
  it('does the thing that was picked, plays no note, and the next thing is picked', () => {
    learning(true, 'press'); learn('pad:0:1'); send(0x99, 36, 100); send(0x89, 36, 0); send(0x99, 37, 90);
    expect(trk().pairs.map(p => p.does)).toEqual(['pad:0:1', 'pad:1:1']); expect(useLearn.getState().thing).toBe('pad:2:1'); expect(told).toEqual([]);
    learning(false); send(0x99, 36, 100); send(0x89, 36, 0);
    expect(says('launch')).toMatchObject([{ ch: 0 }]); expect(says('on')).toEqual([]); expect(useLive.getState().at).toEqual({ scene: 1, ch: 0 });
    // (the same key on another MIDI channel is another control)
    send(0x90, 36, 100); expect(says('on').length).toBe(1);
  });
  it('a button that goes on sending teaches nothing more, and the wheels and the knobs that are set are not taught', () => {
    setPref('pairs', [{ on: controlOf('nano', 'c', 0, 21), does: 'pulse' }]); learning(true, 'press'); learn('mute:0');
    send(0xe0, 127, 127); send(0xb0, 1, 127); expect(useLearn.getState().says).toBe(''); send(0xb0, 21, 127); expect(useLearn.getState().says).toMatch(/^CC 21 is set to Pulse width/); expect(trk().pairs.length).toBe(1); expect(turned().pop()).toMatchObject({ bend: 2, pulse: 1638 }); expect(useLive.getState().sweeping).toBe(true);
    for (const v of [10, 70, 90, 127]) send(0xb0, 20, v);
    expect(trk().pairs.slice(1)).toEqual([{ on: controlOf('nano', 'c', 0, 20), does: 'mute:0' }]); expect(useLearn.getState().says).toBe('');
  });
  it('play, stop and the tempo have a button of their own', () => {
    setPref('pairs', [{ on: controlOf('nano', 'n', 0, 1), does: 'play' }, { on: controlOf('nano', 'c', 0, 41), does: 'tap' }]);
    setPref('view', 'edit'); send(0x90, 1, 100); send(0x80, 1, 0); expect(says('play')).toMatchObject([{ scene: 0 }]); useTrkNow.setState({ mode: 'song' }); send(0x90, 1, 100); expect(says('stop').length).toBe(1); useTrkNow.setState({ mode: 'stop' });
    // (the tempo is written in the song: not in one that is not seen)
    const was = trk().song, now = vi.spyOn(performance, 'now'), tap = (at: number) => { now.mockReturnValue(at); send(0xb0, 41, 127); send(0xb0, 41, 0); };
    tap(1000); tap(1300); expect(trk().song).toBe(was); trackerSeen(true); tap(9000); tap(9300); tap(9600); expect(trk().song.speed).not.toEqual(was.speed); now.mockRestore(); trackerSeen(false);
  });
  it('a button that is a controller acts as it is pressed, once', () => {
    setPref('pairs', [{ on: controlOf('nano', 'c', 0, 40), does: 'mute:1' }]);
    send(0xb0, 40, 127); send(0xb0, 40, 127); expect(trk().muted).toBe(2); send(0xb0, 40, 0); expect(trk().muted).toBe(2); send(0xb0, 40, 127); expect(trk().muted).toBe(0);
  });
  it('a knob moves the filter and it stays; rows are held while the pad is', () => {
    // (as they were kept by a Mimir that had only the filter for knobs)
    setPref('pairs', [{ on: controlOf('nano', 'c', 0, 21), does: 'cutoff' }, { on: controlOf('nano', 'c', 0, 22), does: 'resonance' }, { on: controlOf('nano', 'n', 9, 40), does: 'hold:4' }]);
    send(0xb0, 22, 127); expect(useLive.getState()).toMatchObject({ y: 1, sweeping: false });
    send(0xb0, 21, 127); expect(says('sweep')[0]).toMatchObject({ sweep: { cutoff: 0x7ff, resonance: 15 } }); expect(useLive.getState().stays).toBe(true); sweepOff(true);
    useTrkNow.setState({ mode: 'live' }); send(0x99, 40, 1); expect(useLive.getState().hold).toBe(4); send(0x99, 40, 0); expect(useLive.getState().hold).toBe(0);
  });
  it('is one thing\'s alone, and what was kept is read with care', () => {
    const a = paired(paired([], 'n|0|36|x', 'mute:0'), 'n|0|36|x', 'stop'); expect(a).toEqual([{ on: 'n|0|36|x', does: 'stop' }]);
    expect(tidyPairs([...a, { on: 'z', does: 'stop' }, { on: 'n|0|37|x', does: 'format' }, null, 5])).toEqual(a); expect(tidyPairs('x')).toEqual([]);
    expect([nextThing('pad:3:0', 4, 2), nextThing('pad:3:1', 4, 2), nextThing('hold:2', 4, 2), nextThing('stop', 4, 2)]).toEqual(['pad:0:1', null, 'hold:4', null]);
    expect([thingName('pad:3:0', 4), thingName('pad:6:0', 4), controlName('c|0|20|x'), controlName('n|0|60|x')]).toEqual(['Samples, scene 1', 'Channel 7, scene 1', 'CC 20', 'C-4']);
    expect(listedPairs([{ on: 'a', does: 'stop' }, { on: 'b', does: 'pad:0:1' }, { on: 'c', does: 'pad:2:0' }]).map(p => p.on)).toEqual(['c', 'b', 'a']);
  });
  it('a wheel is called what it is', () => { expect([controlName('w|pitch'), thingName('bend', 4), thingName('none', 4), thingName('play', 4)]).toEqual(['Pitch wheel', 'Pitch bend', 'Nothing', 'Play and stop']); expect(controlWords('w|mod')).toMatch(/^Modulation wheel, of any/); });
  it('is known by its device\'s name, whatever id that has today', async () => {
    const dev = { id: 'in-7', name: 'nano', state: 'connected', onmidimessage: null as ((e: { data: Uint8Array }) => void) | null };
    const access = { inputs: new Map([['in-7', dev]]), onstatechange: null as ((e: { port: { state: string } }) => void) | null };
    vi.stubGlobal('navigator', { requestMIDIAccess: async () => access });
    setPref('pairs', [{ on: controlOf('nano', 'n', 0, 36), does: 'mute:2' }]);
    await setMidi(true); expect(useMidi.getState()).toMatchObject({ state: 'on', inputs: ['nano'] });
    dev.onmidimessage!({ data: Uint8Array.of(0x90, 36, 100) }); expect(trk().muted).toBe(4);
    // (another one put in lets go nothing; one pulled out all that is held)
    dev.onmidimessage!({ data: Uint8Array.of(0x90, 60, 100) }); told.length = 0;
    access.onstatechange!({ port: { state: 'connected' } }); expect(says('off')).toEqual([]);
    access.onstatechange!({ port: { state: 'disconnected' } }); expect(says('off').length).toBe(1);
    await setMidi(false); expect(dev.onmidimessage).toBeNull();
  });
});

describe('the window for the wheels and knobs', () => {
  const knob = (n: number) => controlOf('nano', 'c', 0, n), listed = () => useLearn.getState().knobs;
  it('lists the knobs that are set, and each that is moved; the pedal and the modulation wheel are none', () => {
    setPref('pairs', [{ on: knob(20), does: 'pulse' }, { on: controlOf('nano', 'n', 0, 36), does: 'stop' }]); learning(true, 'turn'); expect(listed()).toEqual([knob(20)]);
    send(0xb0, 64, 127); send(0xb0, 64, 0); send(0xb0, 1, 9); send(0xe0, 0, 0); expect(listed()).toEqual([knob(20)]);
    send(0xb0, 74, 3); send(0xb0, 74, 4); send(0xb0, 20, 100); expect(listed()).toEqual([knob(20), knob(74)]); unlist(knob(74)); expect(listed()).toEqual([knob(20)]); send(0xb0, 74, 5); expect(listed()).toEqual([knob(20), knob(74)]);
    learning(false); expect(listed()).toEqual([]);
  });
  it('they do what they are set to while it is open, and the notes sound and are not written', () => {
    setPref('view', 'edit'); trackerSeen(true); setPref('pairs', [{ on: knob(20), does: 'pulse' }]); learning(true, 'turn'); send(0xb0, 20, 127); expect(turned().pop()).toMatchObject({ pulse: 1638 });
    send(0x90, 60, 100); send(0x80, 60, 0); expect(says('on')).toMatchObject([{ write: false }]); expect(trk().past.length).toBe(0);
    learning(false); send(0x90, 60, 100); send(0x80, 60, 0); expect(trk().past.length).toBe(1); trackerSeen(false);
  });
});
