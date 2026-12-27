/* The kind an instrument of SidTracker's is of (spec 10.6, 10.10): by its name, by its sound and by the notes it is
 * played at. The ready-made sounds are what it is measured on: their groups are known. */
import { describe, expect, it } from 'vitest';
import { emptyRow, newInstrument, newSong, readSong, songText, TRK_INS_KINDS, TRK_PRESETS, trkDemoSong, trkInstrumentKind, trkNotesOf, WAVE, type TrkInsKind, type TrkInstrument, type TrkPresetGroup, type TrkSong } from '../src';

const KIND: Record<TrkPresetGroup, TrkInsKind> = { Bass: 'Bass', Lead: 'Lead', Chord: 'Chords', Pad: 'Pads', Drum: 'Drums', Effect: 'Effects' };
const plain = (o: Partial<TrkInstrument> = {}): TrkInstrument => ({ ...newInstrument(''), ...o, name: o.name ?? '' });

describe('an instrument\'s kind', () => {
  it('is its group for every ready-made sound', () => {
    for (const p of TRK_PRESETS) expect([p.name, trkInstrumentKind(p.instrument)]).toEqual([p.name, KIND[p.group]]);
  });

  it('is told from the sound alone where that says it: chords, pads, drums and effects', () => {
    for (const p of TRK_PRESETS.filter(x => x.group !== 'Bass' && x.group !== 'Lead' && x.name !== 'Coin')) for (const notes of [[], [25], [49]]) {
      expect([p.name, trkInstrumentKind({ ...p.instrument, name: '' }, notes)]).toEqual([p.name, KIND[p.group]]);
    }
  });

  it('is told from the notes where a bass and a lead are the same sound', () => {
    for (const p of TRK_PRESETS.filter(x => x.group === 'Bass')) expect([p.name, trkInstrumentKind({ ...p.instrument, name: '' }, [20, 25, 27])]).toEqual([p.name, 'Bass']);
    for (const p of TRK_PRESETS.filter(x => x.group === 'Lead')) expect([p.name, trkInstrumentKind({ ...p.instrument, name: '' }, [49, 54, 61])]).toEqual([p.name, 'Lead']);
  });

  it('is not guessed at: a plain tone that is played nowhere, or in the middle of the keyboard, has none', () => {
    const i = plain({ steps: [{ wave: WAVE.pulse | WAVE.gate, abs: false, pitch: 0, frames: 1 }], stepLoop: -1 });
    const bare = { ...i, vibrato: { ...i.vibrato, speed: 0, depth: 0 }, filter: { ...i.filter, use: 'off' as const } };
    expect(trkInstrumentKind(bare)).toBeNull();
    expect(trkInstrumentKind(bare, [36])).toBeNull();
    expect(trkInstrumentKind(bare, [24])).toBe('Bass');
    expect(trkInstrumentKind(bare, [50])).toBe('Lead');
    // (nothing is heard of it)
    expect(trkInstrumentKind({ ...bare, steps: [{ ...bare.steps[0], wave: 0 }] }, [50])).toBeNull();
  });

  it('goes by a name that says it, written in any way, and not by one nobody gave it', () => {
    const lead = { ...TRK_PRESETS.find(p => p.name === 'Saw lead')!.instrument };
    const as = (name: string) => trkInstrumentKind({ ...lead, name }, [60]);
    expect([as('Slap_Bass'), as('SlapBass 2'), as('bass-01'), as('Basic pluck'), as('Kick2'), as('Bass drum'), as('BD'), as('Bass with kick')]).toEqual(['Bass', 'Bass', 'Bass', 'Lead', 'Drums', 'Drums', 'Drums', 'Bass']);
    expect([as('Trumma'), as('stråkar'), as('Min7 stab'), as('SFX: zap'), as('Hi-hat'), as('hihat open')]).toEqual(['Drums', 'Pads', 'Chords', 'Effects', 'Drums', 'Drums']);
    // (Mimir's own words for what it took from a .sid: Lead 4 says no more than the notes do)
    expect([trkInstrumentKind({ ...lead, name: 'Lead 4' }, [20]), as('Lead'), trkInstrumentKind({ ...lead, name: '07' }, [20])]).toEqual(['Bass', 'Lead', 'Bass']);
    // (a word inside another is not the word)
    expect([as('Hatred'), as('Padlock'), as('Chatter')]).toEqual(['Lead', 'Lead', 'Lead']);
  });

  it('is one of the library\'s folders, for each instrument of the demo song too', () => {
    const s = trkDemoSong(), notes = trkNotesOf(s), of = Object.fromEntries(s.instruments.map((i, k) => [i.name, trkInstrumentKind(i, notes[k])]));
    for (const k of Object.values(of)) expect(TRK_INS_KINDS).toContain(k);
    expect(of).toMatchObject({ Bass: 'Bass', Kick: 'Drums', 'Closed hat': 'Drums', 'Minor stab': 'Chords', Lead: 'Lead', Echo: 'Lead', Riser: 'Effects' });
  });
});

describe('the notes an instrument is played at', () => {
  const row = (note: number, ins = 0) => ({ ...emptyRow(), note, ins });
  const song = (): TrkSong => {
    const s = newSong(), sc = s.scenes[0];
    const patterns = [{ name: '', rows: [row(30, 1), row(32), row(40, 2), row(97), row(41)] }, { name: '', rows: [row(60, 2)] }, { name: '', rows: [row(20, 1), row(21, 9)] }];
    const cells = sc.cells.map(() => null) as typeof sc.cells;
    cells[0] = { pattern: 0, transpose: 0 }; cells[1] = { pattern: 0, transpose: 12 };
    return { ...s, instruments: [newInstrument('a'), newInstrument('b'), newInstrument('c')], patterns, scenes: [{ ...sc, cells }] };
  };
  it('are those of its scenes, a note without a number having the one before it, moved as the cell is', () => {
    const [a, b, c] = trkNotesOf(song());
    // (pattern 2 and 3 are in no scene: as they are written)
    expect([...a].sort((x, y) => x - y)).toEqual([20, 30, 32, 42, 44]);
    expect([...b].sort((x, y) => x - y)).toEqual([40, 41, 52, 53, 60]);
    expect(c).toEqual([]);
  });
  it('are not the samples\' numbers', () => {
    const s = song(), sc = s.scenes[0], cells = sc.cells.map(() => null) as typeof sc.cells;
    cells[cells.length - 1] = { pattern: 0, transpose: 0 };
    const t = readSong(songText({ ...s, scenes: [{ ...sc, cells }] }));
    expect(trkNotesOf(t)[1]).toEqual([60]);
  });
});
