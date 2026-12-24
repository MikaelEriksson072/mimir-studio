/* A MIDI device in SidTracker (spec 10.10): the wheel, the pedal, and controls taught to do other things, with a device of
 * our own in place of a real one (lib/tracker-midi.ts, lib/tracker-learn.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const told: Record<string, unknown>[] = [];
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: (_s: unknown, ...d: Record<string, unknown>[]) => { told.push(...d); }, trkOpen: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: (...d: Record<string, unknown>[]) => { told.push(...d); }, trkVolume: vi.fn(), trkDry: { count: 0 }, trkSets: vi.fn(), trkTaking: () => false, trkScope: () => false }));
vi.mock('../src/lib/tracker-keep', () => ({ keptSong: async () => null, dropAside: async () => undefined, keepSong: async () => null }));
vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('requestAnimationFrame', () => 0);
const { setPref, trk, useTrkNow, openTrkSong } = await import('../src/store/tracker');
const { letGo } = await import('../src/lib/tracker-keys');
const { useLive, sweepOff } = await import('../src/lib/tracker-perform');
const { bendOf, learn, learning, midiMessage, setMidi, useLearn, useMidi } = await import('../src/lib/tracker-midi');
const { controlName, controlOf, listedPairs, nextThing, paired, thingName, tidyPairs } = await import('../src/lib/tracker-learn');
const { trkDemoSong } = await import('@mimir/core');

const send = (...d: number[]) => midiMessage('id', d, 'nano'), says = (t: string) => told.filter(x => x.t === t);
beforeEach(() => { openTrkSong(trkDemoSong(), 'a.mtrk'); setPref('view', 'live'); setPref('pairs', []); learning(false); letGo(true); told.length = 0; });

describe('the pitch wheel', () => {
  it('is two semitones either way, and nothing where it rests', () => {
    expect([0, 8192, 8192 + 60, 8192 - 60, 16383].map(bendOf)).toEqual([-2, 0, 0, 0, 2]); expect(bendOf(12288)).toBeCloseTo(1, 1);
  });
  it('bends, and leaves the filter; all let go puts it back', () => {
    send(0xe0, 127, 127); expect(told).toEqual([{ t: 'bend', by: 2 }]); expect(useLive.getState().sweeping).toBe(false);
    told.length = 0; letGo(); expect(says('bend')).toEqual([{ t: 'bend', by: 0 }]);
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
    learning(true); learn('pad:0:1'); send(0x99, 36, 100); send(0x89, 36, 0); send(0x99, 37, 90);
    expect(trk().pairs.map(p => p.does)).toEqual(['pad:0:1', 'pad:1:1']); expect(useLearn.getState().thing).toBe('pad:2:1'); expect(told).toEqual([]);
    learning(false); send(0x99, 36, 100); send(0x89, 36, 0);
    expect(says('launch')).toMatchObject([{ ch: 0 }]); expect(says('on')).toEqual([]); expect(useLive.getState().at).toEqual({ scene: 1, ch: 0 });
    // (the same key on another MIDI channel is another control)
    send(0x90, 36, 100); expect(says('on').length).toBe(1);
  });
  it('a knob that goes on sending teaches nothing more, and a key is not taught the filter', () => {
    learning(true); learn('mute:0'); for (const v of [10, 70, 90, 127]) send(0xb0, 20, v);
    expect(trk().pairs).toEqual([{ on: controlOf('nano', 'c', 0, 20), does: 'mute:0' }]);
    learn('cutoff'); send(0x90, 60, 100); expect(trk().pairs.length).toBe(1); expect(useLearn.getState().says).toMatch(/knob/);
    send(0xb0, 21, 3); expect(trk().pairs.length).toBe(2); expect(useLearn.getState().thing).toBeNull();
  });
  it('a button that is a controller acts as it is pressed, once', () => {
    setPref('pairs', [{ on: controlOf('nano', 'c', 0, 40), does: 'mute:1' }]);
    send(0xb0, 40, 127); send(0xb0, 40, 127); expect(trk().muted).toBe(2); send(0xb0, 40, 0); expect(trk().muted).toBe(2); send(0xb0, 40, 127); expect(trk().muted).toBe(0);
  });
  it('a knob moves the filter and it stays; rows are held while the pad is', () => {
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
