/* SidTracker's ready instruments, samples and demo song (spec 10.10): each is a sound as its group should have it. */
import { describe, expect, it } from 'vitest';
import { trkDemoSong } from '../src/tracker/demo-song';
import { TrkEngine } from '../src/tracker/engine';
import { songSound } from '../src/tracker/player';
import { TRK_PRESET_GROUPS, TRK_PRESETS, trkPreset, trkPresetSamples, type TrkPreset } from '../src/tracker/presets';
import { CMD, emptyRow, newPattern, newScene, newSong, NOTE_MAX, NOTE_OFF, noteOf, readSong, SAMPLE_PERIOD_MIN, sampleNibbles, songText, tidyInstrument, tidySong, trkClock, WAVE, type TrkInstrument, type TrkSample } from '../src/tracker/song';

const RATE = 24_000;
const NOTE: Record<TrkPreset['group'], string> = { Bass: 'D-2', Lead: 'A-4', Chord: 'D-4', Pad: 'D-4', Drum: 'D-3', Effect: 'C-4' };
/** an instrument's note held for so many rows, from the frame it starts; with a sample beside it when one is given */
function heard(i: TrkInstrument, note: string, rows: number, model: 6581 | 8580, seconds: number, sample?: TrkSample): Float32Array {
  const s = newSong(), p = newPattern(64), d = newPattern(64);
  p.rows[0] = { ...emptyRow(), note: noteOf(note)!, ins: 1 }; p.rows[rows] = { ...emptyRow(), note: NOTE_OFF };
  d.rows[2] = { ...emptyRow(), note: noteOf('C-4')!, ins: 1 };
  s.models = [model, model]; s.instruments = [i]; s.patterns = [p, d]; s.samples = sample ? [sample] : [];
  s.scenes = [{ ...newScene(s), cells: [{ pattern: 0, transpose: 0 }, null, null, sample ? { pattern: 1, transpose: 0 } : null] }];
  return songSound(s, RATE, seconds).left.subarray(Math.round(0.043 * RATE));
}
/** how loud it is between two moments (seconds): the root of the mean square, what stands still taken out */
function rms(x: Float32Array, from: number, to: number): number {
  const y = x.subarray(Math.round(from * RATE), Math.round(to * RATE)), mean = y.reduce((n, v) => n + v, 0) / y.length;
  return Math.sqrt(y.reduce((n, v) => n + (v - mean) ** 2, 0) / y.length);
}
const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** those that die away though the note is held */
const DYING = ['Pluck', 'Ring bell', 'Zap', 'Coin', 'Explosion'];

describe('the ready instruments', () => {
  it('are named once each, in every group, and nothing in them is out of its range', () => {
    expect(new Set(TRK_PRESETS.map(p => p.name)).size).toBe(TRK_PRESETS.length);
    expect(new Set(TRK_PRESETS.map(p => p.group))).toEqual(new Set(TRK_PRESET_GROUPS));
    for (const p of TRK_PRESETS) { expect(tidyInstrument(p.instrument), p.name).toEqual(p.instrument); expect(p.instrument.name).toBe(p.name); expect(p.what).toMatch(/^[A-Z].*\.$/); }
  });
  it('are given as copies to change', () => {
    const a = trkPreset('Kick'); a.steps[0].wave = 0; a.pulse.points[0].v = 1;
    expect(trkPreset('Kick')).toEqual(TRK_PRESETS.find(p => p.name === 'Kick')!.instrument); expect(trkPreset('Kick').steps[0].wave).toBe(0x81);
    expect(() => trkPreset('Tuba')).toThrow(/Tuba/);
  });
  it.each(TRK_PRESETS.filter(p => p.name !== 'Sample boost').map(p => [p.name, p] as const))('%s sounds at once, and holds or dies away as it should', (name, p) => {
    for (const model of [8580, 6581] as const) {
      const x = heard(p.instrument, NOTE[p.group], 8, model, 2.2), early = Math.max(rms(x, 0, 0.1), rms(x, 0.1, 0.2)), held = rms(x, 0.6, 0.7), after = rms(x, 1.9, 2);
      expect(early, `${model}`).toBeGreaterThan(name === 'Riser' ? 0.01 : 0.025); expect(peak(x)).toBeLessThan(0.8);
      if (p.group === 'Drum') { expect(rms(x, 0.7, 0.8)).toBeLessThan(early / 25); continue; }
      if (DYING.includes(name)) expect(held).toBeLessThan(early * 0.6); else expect(held).toBeGreaterThan(early * 0.5);
      // (the note let go after eight rows, 0.96 s: a pad takes its time)
      expect(after).toBeLessThan(Math.max(early, held) * (p.group === 'Pad' || p.group === 'Effect' ? 0.4 : 0.05));
    }
  });
  it('make a sample loud on an 8580 with the boost held under it, which is silent itself', () => {
    const kick = trkPresetSamples()[0], boost = trkPreset('Sample boost'), still = { ...boost, steps: [{ ...boost.steps[0], wave: 0 }], sr: 0 };
    expect(rms(heard(boost, 'C-4', 60, 8580, 1), 0.3, 0.9)).toBeLessThan(0.001);
    // (the sample starts in the third row)
    expect(rms(heard(boost, 'C-4', 60, 8580, 1, kick), 0.26, 0.4)).toBeGreaterThan(3 * rms(heard(still, 'C-4', 60, 8580, 1, kick), 0.26, 0.4));
  });
});

describe('the ready samples', () => {
  it('are the same each time, use the sixteen levels and end where they began', () => {
    const a = trkPresetSamples();
    expect(a.map(s => s.name)).toEqual(['Kick', 'Snare', 'Hat', 'Hit']); expect(trkPresetSamples()).toEqual(a);
    expect(tidySong({ samples: a }).samples).toEqual(a);
    for (const s of a) {
      const n = sampleNibbles(s).data;
      expect(Math.min(...n), s.name).toBeLessThanOrEqual(1); expect(Math.max(...n)).toBeGreaterThanOrEqual(14);
      expect(Math.abs(n[n.length - 1] - 7.5)).toBeLessThan(1); expect(trkClock({ clock: 'pal' }) / s.rate).toBeGreaterThan(SAMPLE_PERIOD_MIN);
    }
  });
});

describe('the demo song', () => {
  const s = trkDemoSong(), notes = s.patterns.flatMap(p => p.rows.filter(r => r.note && r.note <= NOTE_MAX).map(r => ({ p, r })));
  it('is a whole song: nothing to put right, the same after its file', () => {
    expect(tidySong(s)).toEqual(s); expect(readSong(songText(s))).toEqual(s);
    expect(s.scenes.length).toBeGreaterThanOrEqual(8); expect(s.scenes.every(c => c.name && c.rows % s.bar === 0)).toBe(true);
    // (every pattern is in a scene, and is as long as the scene or goes into it a whole number of times)
    const used = new Set(s.scenes.flatMap(c => c.cells.map(x => { if (x) expect(c.rows % s.patterns[x.pattern].rows.length, s.patterns[x.pattern].name).toBe(0); return x?.pattern; })));
    s.patterns.forEach((p, i) => expect(used.has(i), p.name).toBe(true));
    for (const { p, r } of notes) expect(r.ins, p.name).toBeGreaterThan(0);
    expect(s.scenes.filter(c => c.cells[3]).map(c => c.name)).toEqual(['Samples']);
  });
  it('is in D minor all through', () => {
    // (the notes of the samples' channel and of the drums are no pitches)
    // (each step of a chord is a note too)
    for (const { p, r } of notes) if (p.name !== 'Sampled drums') {
      for (const x of s.instruments[r.ins - 1].steps) if (!x.abs && !(x.wave & WAVE.noise)) expect([0, 2, 4, 5, 7, 9, 10], `${p.name}, ${s.instruments[r.ins - 1].name}`).toContain((r.note - 1 + x.pitch) % 12);
    }
  });
  it('opens the filter all through the intro and shuts it all through the outro', () => {
    for (const [name, up] of [['Intro', 1], ['Outro', -1]] as const) {
      const at = s.scenes.findIndex(c => c.name === name), e = new TrkEngine(s), cut: number[] = [];
      e.play(at);
      for (let f = 0; f < s.scenes[at].rows * 6; f++) { e.tick(); if (f >= 2) cut.push((e.regs[0][0x16] << 3) | e.regs[0][0x15]); }
      cut.slice(1).forEach((v, i) => expect((v - cut[i]) * up, `${name}, frame ${i + 1}`).toBeGreaterThanOrEqual(0));
      expect(Math.abs(cut[cut.length - 1] - cut[0])).toBeGreaterThan(0x400);
    }
  });
  it('sets the volume back at the start of each bass pattern', () => {
    for (const c of s.scenes) expect(s.patterns[c.cells[0]!.pattern].rows[0]).toMatchObject({ cmd: CMD.volume, arg: s.volume });
  });
  it('plays from end to end with every scene heard and none too loud', () => {
    const rows = s.scenes.reduce((n, c) => n + c.rows, 0), row = 6 * 312 * 63 / trkClock(s), x = songSound({ ...s, loop: -1 }, RATE, rows * row + 2).left;
    expect(peak(x)).toBeLessThan(0.99); expect(peak(x)).toBeGreaterThan(0.6);
    let at = 0;
    for (const c of s.scenes) { const db = 20 * Math.log10(rms(x, at * row, (at + c.rows) * row)); expect(db, c.name).toBeGreaterThan(-21); expect(db, c.name).toBeLessThan(-11); at += c.rows; }
    // (it dies away when it does not go round: no voice is left on)
    expect(rms(x, at * row + 0.7, at * row + 0.9)).toBeLessThan(0.003);
  }, 30_000);
});
