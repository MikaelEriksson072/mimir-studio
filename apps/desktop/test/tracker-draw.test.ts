/* The instrument designer's arithmetic (spec 10.10): what its pictures show and what its handles do. */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import { BEND_MAX, curveAt, newInstrument, tidyCurve, tidyInstrument, trkPreset, WAVE, type TrkCurve, type TrkInstrument } from '@mimir/core';
import {
  addHandle, bendLook, bendText, CHORDS, chordOf, chordSteps, copyStep, CURVE_SHAPES, curveMax, curveMin, curvePlace, curveSpan, cutoffHz, decayAt, decayTime, envAt, envPath, envPlaces, envY, filterDb, gripStep, handValue, keyStep, keyValue, nextWave, pickWave,
  pitchText, registerOf, resonanceGain, riseOf, setStepFixed, STEP_FILTERS, stepFilter, shapedCurve, shapeText, shiftCurve, stepPlaces, stepRange, timeText, timeTicks, valueAt, vibratoHz, vibratoSemis, waveAt, waveKind, waveName, wavePath,
} from '../src/lib/tracker-draw';
import { edit, editDone, editHeld, trk, undo } from '../src/store/tracker';

const curve = (...p: number[]): TrkCurve => ({ points: Array.from({ length: p.length / 2 }, (_, i) => ({ t: p[i * 2], v: p[i * 2 + 1] })), loop: -1 });

describe('the envelope drawn', () => {
  it('falls fast at first and then slower, and its time is found again from its level', () => {
    expect(decayAt(0)).toBe(1);
    expect(decayAt(1)).toBe(0);
    let was = 1;
    for (let u = 0.02; u <= 1; u += 0.02) { const v = decayAt(u); expect(v).toBeLessThanOrEqual(was); expect(decayTime(v)).toBeCloseTo(u, 6); was = v; }
    // (half of it is gone long before half the time)
    expect(decayTime(0.5)).toBeLessThan(0.2);
  });
  it('has a corner for each part, further along the slower it is, and all of them inside the picture', () => {
    for (const w of [170, 260, 900]) {
      const p = envPlaces(0xff, 0xff, w, 140), q = envPlaces(0, 0, w, 140);
      expect(p.end).toBeLessThanOrEqual(w - 13.9);
      expect(q.corner - q.peak).toBeGreaterThanOrEqual(16);
      expect(p.peak).toBeGreaterThan(q.peak);
    }
  });
  it('puts a voice on its line', () => {
    const p = envPlaces(0x59, 0x89, 260, 140);
    expect(envAt(p, 0x89, 0.5, true, true).x).toBeCloseTo((p.x0 + p.peak) / 2, 5);
    const falling = envAt(p, 0x89, 0.8, true, false);
    expect(falling.x).toBeGreaterThan(p.peak); expect(falling.x).toBeLessThan(p.corner); expect(falling.y).toBeCloseTo(envY(p, 0.8), 5);
    expect(envAt(p, 0x89, 8 / 15, true, false).x).toBeCloseTo((p.corner + p.hold) / 2, 5);
    expect(envAt(p, 0x89, 0.1, false, false).x).toBeGreaterThan(p.hold);
    for (const sr of [0x00, 0xf0, 0x88]) expect(envPath(envPlaces(0, sr, 260, 140), sr)).not.toMatch(/NaN/);
  });
});

it('a hand on the envelope goes at least 9 px for a step, and as far as it is drawn when that is more', () => expect([0, 2.4, 9, 14].map(gripStep)).toEqual([9, 9, 9, 14]));

describe('the waveforms drawn', () => {
  it('are the chip\'s: a triangle, a rising sawtooth, a pulse as wide as it is set', () => {
    expect(waveAt(WAVE.tri, 0.5, 0)).toBeGreaterThan(0.99);
    expect(waveAt(WAVE.saw, 0.25, 0)).toBeCloseTo(0.25, 2);
    expect([0.2, 0.3].map(t => waveAt(WAVE.pulse, t, 0x400))).toEqual([1, 0]);
    expect(waveAt(WAVE.tri | WAVE.saw, 0.25, 0)).toBeLessThanOrEqual(0.26);
    expect(waveAt(0, 0.3, 0)).toBe(0.5);
  });
  it('start over with the voice before when they are synchronised', () => {
    expect(waveAt(WAVE.saw | WAVE.sync, 1.6, 0)).toBeCloseTo(0.1, 2);
    expect(waveAt(WAVE.saw, 1.6, 0)).toBeCloseTo(0.6, 2);
  });
  it('have upright edges', () => { expect(wavePath(WAVE.pulse, 0x800, { x: 0, y: 0, w: 100, h: 10 })).toContain('L50 10'); });
  it('are picked, put together and gone through, the gate left as it is', () => {
    expect(pickWave(0x41, WAVE.saw, false)).toBe(0x21);
    expect(pickWave(0x41, WAVE.tri, true)).toBe(0x51);
    expect([0x11, 0x21, 0x41, 0x81, 0x51].map(nextWave)).toEqual([0x21, 0x41, 0x81, 0x11, 0x11]);
    expect([0x41, 0x51, 0x15, 0x01].map(waveName)).toEqual(['Pulse', 'Triangle + pulse', 'Triangle (ring)', 'Silent']);
    expect([0x41, 0x51, 0x09].map(waveKind)).toEqual(['pulse', 'mix', 'none']);
  });
});

describe('curves', () => {
  it('are drawn on heights a value is found again from', () => {
    for (const k of ['pulse', 'cutoff'] as const) for (const v of [0, 88, 500, 2047]) expect(valueAt(k, riseOf(k, v))).toBe(v);
  });
  it('take a handle more where there is room, on the line when no value is given', () => {
    const c = curve(0, 0, 10, 100), a = addHandle(c, 5, 4095);
    expect(a).toEqual({ curve: curve(0, 0, 5, 50, 10, 100), at: 1 });
    expect(addHandle(c, 10, 4095).at).toBe(1);
    expect(addHandle(curve(0, 0, 1, 5, 2, 0), 1, 4095)).toMatchObject({ at: -1 });
    expect(addHandle(c, 30, 4095, 7).curve.points[2]).toEqual({ t: 30, v: 7 });
  });
  it('are moved whole as far as all of it has room', () => {
    const c = curve(0, 100, 10, 4000);
    expect(shiftCurve(c, 500, 4095).points.map(p => p.v)).toEqual([195, 4095]);
    expect(shiftCurve(c, -500, 4095).points.map(p => p.v)).toEqual([0, 3900]);
    expect(shiftCurve(shiftCurve(c, 500, 4095), 1, 4095)).toEqual(shiftCurve(c, 95, 4095));
  });
  it('have ready shapes that are right as they are', () => {
    for (const kind of ['pulse', 'cutoff'] as const) for (const was of [curve(0, 700), curve(0, 0, 3, 50), curve(0, 1800, 200, 100, 400, 900)]) for (const shape of ['flat', 'rise', 'fall', 'triangle', 'saw', 'pluck'] as const) {
      const c = shapedCurve(shape, was, kind);
      expect(tidyCurve(c, kind === 'pulse' ? 4095 : 2047, 0)).toEqual(c);
      expect(c.loop).toBe(shape === 'triangle' || shape === 'saw' ? 0 : -1);
    }
    // (between the values of the one that was there)
    expect(Math.max(...shapedCurve('rise', curve(0, 300, 40, 900), 'pulse').points.map(p => p.v))).toBe(900);
  });
  it('say where a voice is on them', () => {
    const c = { ...curve(0, 0, 10, 5, 30, 0), loop: 1 };
    expect([5, 30, 35, 49, 50].map(t => curvePlace(c, t))).toEqual([5, 10, 15, 29, 10]);
    expect(curvePlace({ ...c, loop: -1 }, 99)).toBe(99);
    expect(curveSpan(c)).toBeGreaterThan(30);
  });
  it('have a time axis with few lines, all inside it', () => {
    for (const span of [10, 50, 330, 5000]) { const t = timeTicks(span, 50, 5); expect(t.length).toBeGreaterThan(0); expect(t.length).toBeLessThanOrEqual(5); expect(t.every(x => x.t < span)).toBe(true); }
    expect([6, 750, 1500, 24_000].map(timeText)).toEqual(['6 ms', '750 ms', '1.5 s', '24 s']);
  });
});

describe('a pitch curve', () => {
  const flat = curve(0, 0), shapes = CURVE_SHAPES.map(s => s.shape);
  it('has the note in the middle and the most room round it, and a value is found again from its height', () => {
    const at = (semis: number) => riseOf('bend', semis * 32);
    expect([-48, 0, 48].map(at)).toEqual([0, 0.5, 1]);
    for (let v = -BEND_MAX; v <= BEND_MAX; v++) expect(valueAt('bend', riseOf('bend', v))).toBe(v);
    for (let s = 1; s < 48; s++) { expect(at(s) - at(s - 1)).toBeGreaterThan(at(s + 1) - at(s)); expect(at(s) + at(-s)).toBeCloseTo(1, 12); }
    expect(at(1) - at(0)).toBeGreaterThan(0.06);
    expect([-0.5, 1.5].map(r => valueAt('bend', r))).toEqual([-1536, 1536]);
    expect((['pulse', 'cutoff', 'bend'] as const).map(k => [curveMin(k), curveMax(k)])).toEqual([[0, 4095], [0, 2047], [-1536, 1536]]);
  });
  it('is put by hand on whole semitones, or finely, and goes a semitone or an octave for a key', () => {
    expect([45, 48, -10, -80, 1536].map(v => handValue('bend', v))).toEqual([32, 64, 0, -64, 1536]);
    expect([handValue('bend', 45, true), handValue('pulse', 45), handValue('cutoff', 45)]).toEqual([45, 45, 45]);
    expect((['bend', 'pulse', 'cutoff'] as const).map(k => [keyStep(k, false), keyStep(k, true)])).toEqual([[32, 384], [15, 255], [7, 127]]);
    expect([64, -64, 0].map(v => [keyValue('bend', v, 1, false), keyValue('bend', v, -1, false), keyValue('bend', v, 1, true)])).toEqual([[96, 32, 448], [-32, -96, 320], [32, -32, 384]]);
    // (from +2.63 to +3 and to +2, not past them)
    expect([84, -84].map(v => [keyValue('bend', v, 1, false), keyValue('bend', v, -1, false)])).toEqual([[96, 64], [-64, -96]]);
    expect([keyValue('pulse', 100, 1, false), keyValue('cutoff', 100, -1, true), keyValue('bend', 5, 1, false, true)]).toEqual([115, -27, 6]);
  });
  it('is drawn the larger the smaller it is, on scales that all have four octaves each way', () => {
    expect([flat, curve(0, 0, 9, 96), curve(0, 0, 9, 80), curve(0, 0, 9, -64), curve(0, 0, 9, -20), curve(0, 8, 9, -8)].map(c => bendLook(c).scale)).toEqual([2, 2, 0.4, 0.4, 0.4, 0.12]);
    // (a vibrato of a quarter of a semitone, in a picture 149 px high)
    const high = (scale?: number) => (riseOf('bend', 8, scale) - 0.5) * 149;
    expect(high()).toBeLessThan(3); expect(high(bendLook(curve(0, 8)).scale)).toBeGreaterThan(15);
    for (const scale of [0.4, 0.12]) { for (let v = -BEND_MAX; v <= BEND_MAX; v++) expect(valueAt('bend', riseOf('bend', v, scale), scale)).toBe(v); expect([-1536, 1536].map(v => riseOf('bend', v, scale))).toEqual([0, 1]); }
  });
  it('that is small and stands between the semitones goes on doing so, and holds on to one only near it', () => {
    expect([curve(0, 8, 9, -8), curve(0, 32, 9, 0), curve(0, 0, 9, 33), curve(0, 8, 9, 900), flat].map(c => bendLook(c).loose)).toEqual([true, false, true, false, false]);
    const look = bendLook(curve(0, 8, 9, -8)), near = 3 / 149;
    expect([3, 20, 31, 33, -29, -14].map(v => handValue('bend', v, false, near, look))).toEqual([3, 20, 32, 32, -32, -14]);
    expect([1, -1, 0].map(v => handValue('bend', v, false, near, look))).toEqual([0, 0, 0]); expect(handValue('bend', 1, false, 0, look)).toBe(1);
    expect([keyStep('bend', false, true), keyStep('bend', true, true)]).toEqual([1, 8]);
  });
  it('is put on every octave by a hand that goes a pixel at a time, whatever semitone it comes from', () => {
    // (the picture as high as it is at first: at two octaves a pixel is more than a semitone)
    const tall = 149, all = Array.from({ length: 97 }, (_, i) => i - 48), at = (s: number, px: number, near: number) => handValue('bend', valueAt('bend', riseOf('bend', s * 32) + px / tall), false, near) / 32;
    const hits = (s: number, near: number) => { const got = new Set<number>(); for (let px = -tall; px <= tall; px++) got.add(at(s, px, near)); return [-36, -24, -12, 0, 12, 24, 36].every(o => got.has(o)); };
    expect(all.filter(s => !hits(s, 1 / tall))).toEqual([]);
    expect(all.filter(s => !hits(s, 0)).length).toBeGreaterThan(20);
    // (and the semitones beside one can still be had near the note; one that is not moved stays what it is)
    expect([11, 12, 13].map(s => at(s, 0, 1 / tall))).toEqual([11, 12, 13]);
    expect(all.map(s => at(s, 0, 0))).toEqual(all);
    expect(handValue('bend', 23 * 32 + 5, true, 1 / tall)).toBe(23 * 32 + 5);
  });
  it('has ready shapes that go from the note or end on it', () => {
    expect(shapedCurve('flat', curve(0, 96), 'bend')).toEqual(flat);
    expect(shapedCurve('rise', flat, 'bend')).toEqual(curve(0, -384, 10, 0));
    expect(shapedCurve('fall', flat, 'bend')).toEqual(curve(0, 384, 10, 0));
    expect(shapedCurve('triangle', flat, 'bend')).toEqual({ ...curve(0, 0, 12, 32, 24, 0), loop: 0 });
    expect(shapedCurve('saw', flat, 'bend')).toEqual({ ...curve(0, 0, 24, 384, 25, 0), loop: 0 });
    // (two octaves down in 12 frames, most of it in the first three)
    const pluck = shapedCurve('pluck', flat, 'bend'), p = pluck.points;
    expect([p[0], p[p.length - 1]]).toEqual([{ t: 0, v: 768 }, { t: 12, v: 0 }]);
    expect(curveAt(pluck, 3)).toBeLessThan(768 / 3);
  });
  it('that moves gives a shape its length and its two outer values, and each is right as it is', () => {
    for (const was of [flat, curve(0, 96), curve(0, 0, 1, 1), curve(0, -64, 30, 320), curve(0, 1536, 700, -1536)]) for (const shape of shapes) {
      const c = shapedCurve(shape, was, 'bend');
      expect(tidyCurve(c, BEND_MAX, 0, -BEND_MAX)).toEqual(c);
      expect(c.loop).toBe(shape === 'triangle' || shape === 'saw' ? 0 : -1);
    }
    for (const shape of shapes.filter(s => s !== 'flat')) { const p = shapedCurve(shape, curve(0, -64, 30, 320), 'bend').points, vs = p.map(q => q.v); expect([p[p.length - 1].t, Math.min(...vs), Math.max(...vs)]).toEqual([30, -64, 320]); }
    expect(shapedCurve('flat', curve(0, -64, 30, 320), 'bend')).toEqual(flat);
  });
  it('gives the shapes that are tried one after another as each is made, until a handle is moved', () => {
    for (const a of shapes) for (const b of shapes) expect(shapedCurve(b, shapedCurve(a, flat, 'bend'), 'bend')).toEqual(shapedCurve(b, flat, 'bend'));
    const rise = shapedCurve('rise', flat, 'bend');
    expect(shapedCurve('pluck', { ...rise, points: [{ t: 0, v: -352 }, rise.points[1]] }, 'bend').points[0].v).toBe(0);
    expect(shapeText(CURVE_SHAPES[5], rise, 'bend')).toBe('from +24 semitones down to the note, fast at first, as a drum falls');
  });
  it('says how far it is from the note, and what a ready shape does to it', () => {
    expect([0, 11, -16, 32, -32, 224, -112, 84].map(bendText)).toEqual(['The note itself', '+34 cents', '−50 cents', '+1 semitone', '−1 semitone', '+7 semitones', '−3.5 semitones', '+2.63 semitones']);
    expect(CURVE_SHAPES.map(s => shapeText(s, flat, 'bend'))).toEqual([
      'the note itself, held', 'from −12 semitones up to the note, and stays', 'from +12 semitones down to the note, and stays', 'from the note up to +1 semitone and back, round and round',
      'from the note up to +12 semitones, jumps back, round and round', 'from +24 semitones down to the note, fast at first, as a drum falls',
    ]);
    expect(shapeText(CURVE_SHAPES[1], curve(0, 32, 30, -64), 'bend')).toBe('from −2 semitones up to +1 semitone, and stays');
    for (const kind of ['pulse', 'cutoff'] as const) expect(CURVE_SHAPES.map(s => shapeText(s, curve(0, 5), kind))).toEqual(CURVE_SHAPES.map(s => s.what));
  });
  it('goes under the note: handles more there, and all of it moved as far down as there is room', () => {
    const c = curve(0, -640, 10, 320);
    expect(addHandle(c, 5, BEND_MAX, undefined, -BEND_MAX)).toEqual({ curve: curve(0, -640, 5, -160, 10, 320), at: 1 });
    expect(addHandle(c, 30, BEND_MAX, -1000, -BEND_MAX).curve.points[2]).toEqual({ t: 30, v: -1000 });
    expect(shiftCurve(c, -5000, BEND_MAX, -BEND_MAX).points.map(p => p.v)).toEqual([-1536, -576]);
  });
});

describe('the filter', () => {
  it('lets low, middle or high through, and lifts the cutoff by the resonance', () => {
    expect(filterDb(100, 2000, 4, 1, 8580)).toBeCloseTo(0, 1);
    expect(filterDb(20_000, 2000, 4, 1, 8580)).toBeLessThan(-35);
    expect(filterDb(100, 2000, 4, 4, 8580)).toBeLessThan(-35);
    for (const m of [6581, 8580] as const) expect(filterDb(2000, 2000, 15, 1, m)).toBeCloseTo(20 * Math.log10(resonanceGain(15, m)), 5);
    expect(resonanceGain(15, 8580)).toBeGreaterThan(resonanceGain(0, 8580));
  });
  it('knows the register of a frequency', () => { for (const m of [6581, 8580] as const) for (const hz of [500, 2000, 10_000]) expect(Math.abs(cutoffHz(registerOf(hz, m), m) - hz) / hz).toBeLessThan(0.03); });
});

describe('steps', () => {
  it('have the sign of the filter they have of their own, when the instrument goes through it', () => {
    const i = { ...newInstrument(), steps: [{ frames: 1, wave: 0x41, pitch: 0, abs: false }, { frames: 1, wave: 0x81, pitch: 0, abs: false, filter: 2 }] }, through = { ...i, filter: { ...i.filter, use: 'join' as const } };
    expect(through.steps.map(s => stepFilter(through, s).sign)).toEqual(['', 'B']);
    expect(i.steps.map(s => stepFilter(i, s).sign)).toEqual(['', '']);
    expect(STEP_FILTERS.map(f => f.v).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const f of STEP_FILTERS) expect(f.sign).toBe(`${f.v & 1 ? 'L' : ''}${f.v & 2 ? 'B' : ''}${f.v & 4 ? 'H' : ''}`);
  });
  const kick = trkPreset('Kick'), lead = newInstrument();
  it('are wide enough to be taken hold of, and all inside the lane when they can be', () => {
    const p = stepPlaces(trkPreset('Explosion').steps, 300);
    expect(p.width).toBeLessThanOrEqual(300.1);
    p.x.slice(1).forEach((x, i) => expect(x - p.x[i]).toBeGreaterThanOrEqual(12.99));
    expect(stepPlaces(lead.steps, 300).x).toEqual([0, 44]);
  });
  it('are drawn beside the note that is played, with room round them', () => {
    expect(stepRange(lead.steps, 48)).toEqual({ lo: -7, hi: 7 });
    expect(stepRange(kick.steps, 48).hi).toBe(33);
  });
  it('sound the same as a note of their own when that is the note played', () => {
    const i = setStepFixed(lead, 0, true, 48);
    expect(i.steps[0]).toMatchObject({ abs: true, pitch: 48 });
    expect(pitchText(i.steps[0])).toBe('C-4');
    expect(setStepFixed(i, 0, false, 48)).toEqual(lead);
  });
  it('keep a drum when a chord is put to it: the chord comes after all of it', () => {
    const d = chordSteps(kick, CHORDS[0].notes), n = kick.steps.length;
    expect(d.steps.slice(0, n)).toEqual(kick.steps);
    expect(d.steps.slice(n).map(s => [s.pitch, s.abs, s.frames])).toEqual([[0, false, 1], [4, false, 1], [7, false, 1]]);
    expect(d.stepLoop).toBe(n);
    expect(chordOf(d)).toBe('Maj');
    expect(chordOf(kick)).toBe('');
    expect(chordSteps({ ...kick, steps: Array.from({ length: 64 }, () => kick.steps[0]) }, CHORDS[2].notes).steps).toHaveLength(64);
  });
  it('are a chord\'s notes in turn, after a drum that is first', () => {
    const c = chordSteps(lead, CHORDS[1].notes);
    expect(c.steps.map(s => s.pitch)).toEqual([0, 3, 7]);
    expect(c.stepLoop).toBe(0);
    expect(chordOf(c)).toBe('Min');
    expect(chordOf(lead)).toBe('');
    const d = chordSteps(trkPreset('Bass with kick'), CHORDS[0].notes);
    expect(d.steps.map(s => s.abs)).toEqual([true, true, true, true, false, false, false]);
    expect(d.stepLoop).toBe(4);
    expect(chordOf(d)).toBe('Maj');
    expect(chordSteps(c, [0])).toMatchObject({ stepLoop: -1, steps: [{ pitch: 0 }] });
    for (const i of [c, d, chordSteps(kick, CHORDS[2].notes)] as TrkInstrument[]) expect(tidyInstrument(i)).toEqual(i);
  });
  it('are copied, the loop still at its step', () => {
    const c = { ...chordSteps(lead, [0, 4, 7]), stepLoop: 2 }, d = copyStep(c, 0);
    expect(d.steps.map(s => s.pitch)).toEqual([0, 0, 4, 7]);
    expect(d.stepLoop).toBe(3);
  });
});

it('a handle held still in the middle of a drag is one change to undo, and the next drag another', () => {
  let t = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => t), was = trk().song, name = (s: string) => edit('Name', x => ({ ...x, title: s }), 'title');
  editHeld(); name('a'); t += 5000; name('b'); editDone();
  expect(trk().past).toHaveLength(1);
  editHeld(); name('c'); editDone(); name('d'); t += 5000; name('e');
  expect(trk().past).toHaveLength(4);
  for (let i = 0; i < 3; i++) undo();
  expect(trk().song.title).toBe('b');
  undo();
  expect(trk().song).toBe(was);
  clock.mockRestore();
});
it('a vibrato is read in semitones and hertz', () => {
  expect(vibratoHz({ speed: 5 }, 50)).toBe(5);
  expect(vibratoHz({ speed: 0 }, 50)).toBe(0);
  expect(vibratoSemis({ speed: 8, depth: 8 })).toBe(1);
});
