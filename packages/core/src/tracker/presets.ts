/* SidTracker's ready instruments (spec 10.10): sounds to start from, in the manner of the players the C64 is known by.
 * They are plain instruments (song.ts), nothing here that the editor's handles cannot change: the bass a filter plucks,
 * the lead whose pulse width moves, the chord that is one voice's notes in turn, the drum that is a frame of noise and
 * a tone that falls. And four drum samples of four bits' worth, made by code, so that there is something to play in
 * the samples' channel before one is brought in.
 *
 * Set by ear's measure: each is rendered on both SIDs and its level, length and pitch looked at (the test holds them to
 * it). The cutoffs are those of the 8580; on the 6581, whose curve lies lower, the same handles give a darker sound.
 */
import { newInstrument, type TrkCurve, type TrkFilterUse, type TrkInstrument, type TrkRestart, type TrkSample, type TrkStep } from './song';

export type TrkPresetGroup = 'Bass' | 'Lead' | 'Chord' | 'Pad' | 'Drum' | 'Effect';
export const TRK_PRESET_GROUPS: readonly TrkPresetGroup[] = ['Bass', 'Lead', 'Chord', 'Pad', 'Drum', 'Effect'];
export interface TrkPreset {
  name: string;
  group: TrkPresetGroup;
  /** what it sounds like or is for, a short sentence */
  what: string;
  instrument: TrkInstrument;
}

/** the waveforms as they are written below, the gate with them */
const TRI = 0x11, SAW = 0x21, PULSE = 0x41, NOISE = 0x81, SYNC = 0x02, RING = 0x04;

/** a step at so many semitones from the note */
const at = (wave: number, pitch = 0, frames = 1): TrkStep => ({ frames, wave, pitch, abs: false });
/** steps on notes of their own (0-95), a frame each: a drum's fall */
const fall = (wave: number, ...notes: number[]): TrkStep[] => notes.map(pitch => ({ frames: 1, wave, pitch, abs: true }));
/** a curve from its handles, `frame, value` in turn; `loop` the handle it goes on from */
const curve = (points: number[], loop = -1): TrkCurve => ({ points: Array.from({ length: points.length / 2 }, (_, i) => ({ t: points[i * 2], v: points[i * 2 + 1] })), loop });

interface Sound {
  /** attack, decay, sustain and release: the four digits in one number, $09a8 */
  adsr: number;
  steps: TrkStep[];
  loop?: number;
  pulse?: TrkCurve;
  goesOn?: boolean;
  /** speed, depth, delay */
  vib?: [number, number, number];
  /** use, mode, resonance, cutoff */
  filter?: [TrkFilterUse, number, number, TrkCurve];
  restart?: TrkRestart;
  test?: boolean;
}
function sound(group: TrkPresetGroup, name: string, what: string, s: Sound): TrkPreset {
  const i = newInstrument(name), [speed, depth, delay] = s.vib ?? [0, 3, 12];
  return {
    name, group, what,
    instrument: {
      ...i, ad: s.adsr >> 8, sr: s.adsr & 0xff, steps: s.steps, stepLoop: s.loop ?? -1, restart: s.restart ?? 'hard', test: s.test ?? true,
      pulse: s.pulse ?? i.pulse, pulseGoesOn: s.goesOn ?? false, vibrato: { speed, depth, delay },
      filter: s.filter ? { use: s.filter[0], mode: s.filter[1], resonance: s.filter[2], cutoff: s.filter[3] } : i.filter,
    },
  };
}
/** a chord that is one voice's notes in turn, each `frames` long */
const chord = (name: string, what: string, notes: number[], frames = 1): TrkPreset =>
  sound('Chord', name, what, { adsr: 0x0a88, steps: notes.map(n => at(PULSE, n, frames)), loop: 0, pulse: curve([0, 0x500, 60, 0xb00, 120, 0x500], 0), goesOn: true });

export const TRK_PRESETS: readonly TrkPreset[] = [
  sound('Bass', 'Pulse bass', 'A pulse the filter plucks open at each note.', {
    adsr: 0x0a89, steps: [at(PULSE)], pulse: curve([0, 0x700, 50, 0xa00, 100, 0x700], 0), filter: ['own', 1, 6, curve([0, 0x1c0, 5, 0xb0, 22, 0x58])] }),
  sound('Bass', 'Acid bass', 'A sawtooth under a sharp filter that shuts fast.', {
    adsr: 0x09a8, steps: [at(SAW)], filter: ['own', 1, 15, curve([0, 0x180, 4, 0xd0, 18, 0x38])] }),
  sound('Bass', 'Deep saw bass', 'A round sawtooth, an octave above it for the first frame.', {
    adsr: 0x0ac9, steps: [at(SAW, 12), at(SAW)], filter: ['own', 1, 4, curve([0, 0x100, 12, 0x68])] }),
  sound('Bass', 'Sync bass', 'Growls when it is synchronised to a note on the voice before it.', {
    adsr: 0x09a9, steps: [at(SAW | SYNC, 19, 2), at(SAW | SYNC, 12, 2), at(SAW | SYNC, 7, 2), at(SAW | SYNC)] }),
  sound('Bass', 'Octave bass', 'Two octaves in turn, a bass line that runs by itself.', {
    adsr: 0x0a78, steps: [at(PULSE, 0, 6), at(PULSE, 12, 6)], loop: 0, pulse: curve([0, 0x400, 40, 0x900, 80, 0x400], 0) }),
  sound('Bass', 'Sub bass', 'A soft triangle with a click to start it.', {
    adsr: 0x0ac8, steps: [at(PULSE, 24), at(TRI)] }),
  sound('Bass', 'Bass with kick', 'A bass drum that goes on as the bass note: two on one voice.', {
    adsr: 0x0a89, steps: [...fall(NOISE, 76), ...fall(PULSE, 46, 38, 31), at(PULSE)], pulse: curve([0, 0x800, 50, 0xa00, 100, 0x700], 1), filter: ['own', 1, 6, curve([0, 0x400, 3, 0x180, 9, 0xb0, 24, 0x58])], test: false }),
  sound('Bass', 'Bass with snare', 'A snare that goes on as the bass note.', {
    adsr: 0x0a89, steps: [...fall(NOISE, 78), ...fall(PULSE, 50, 45), ...fall(NOISE, 76, 74, 72, 70, 68), at(PULSE)], pulse: curve([0, 0x800, 50, 0xa00, 100, 0x700], 1), filter: ['own', 1, 6, curve([0, 0x7ff, 7, 0x500, 9, 0xa0, 24, 0x58])], test: false }),

  sound('Lead', 'PWM lead', 'A singing pulse whose width moves; the vibrato comes late.', {
    adsr: 0x09b9, steps: [at(PULSE)], pulse: curve([0, 0x300, 45, 0xa00, 90, 0x300], 0), vib: [5, 5, 18] }),
  sound('Lead', 'Thin lead', 'A narrow, nasal pulse that is heard over anything.', {
    adsr: 0x0999, steps: [at(PULSE)], pulse: curve([0, 0x140, 30, 0x260, 60, 0x140], 0), vib: [5, 4, 14] }),
  sound('Lead', 'Saw lead', 'A bright sawtooth with an octave\'s flick at the start.', {
    adsr: 0x0a99, steps: [at(PULSE, 12), at(SAW)], vib: [5, 5, 16] }),
  sound('Lead', 'Whistle', 'A soft triangle with a slow vibrato.', {
    adsr: 0x48d9, steps: [at(TRI)], vib: [7, 4, 10] }),
  sound('Lead', 'Pluck', 'A short string of a sound, for broken chords and echoes.', {
    adsr: 0x0909, steps: [at(PULSE, 12), at(PULSE)], pulse: curve([0, 0x200, 24, 0x800]) }),
  sound('Lead', 'Ring bell', 'A bell: a triangle ring modulated by the note on the voice before it.', {
    adsr: 0x0b0b, steps: [at(TRI | RING, 24), at(TRI | RING, 12)] }),
  sound('Lead', 'Sync lead', 'A tearing sweep over a note on the voice before it.', {
    adsr: 0x0ab9, steps: [24, 22, 20, 18, 16, 15, 14, 13].map(n => at(SAW | SYNC, n, 2)).concat(at(SAW | SYNC, 12)), vib: [6, 5, 20] }),

  chord('Major chord', 'A major chord, a frame a note.', [0, 4, 7]),
  chord('Minor chord', 'A minor chord, a frame a note.', [0, 3, 7]),
  chord('Seventh chord', 'A major chord with the minor seventh.', [0, 4, 7, 10]),
  chord('Minor seventh', 'A minor chord with its seventh, soft and wide.', [0, 3, 7, 10]),
  chord('Sus4 chord', 'The fourth in the third\'s place: it wants to go on.', [0, 5, 7]),
  chord('Octaves', 'A note and its octave in turn.', [0, 12]),
  chord('Major, slow', 'A major chord two frames a note, over an octave.', [0, 4, 7, 12], 2),
  chord('Minor, slow', 'A minor chord two frames a note, over an octave.', [0, 3, 7, 12], 2),

  sound('Pad', 'String pad', 'Slow strings: the pulse width goes over the notes.', {
    adsr: 0x89cb, steps: [at(PULSE)], pulse: curve([0, 0x500, 150, 0xb00, 300, 0x500], 0), goesOn: true, vib: [6, 2, 25], restart: 'soft' }),
  sound('Pad', 'Filter pad', 'A sawtooth the filter opens and shuts, slowly.', {
    adsr: 0x79cb, steps: [at(SAW)], filter: ['own', 1, 10, curve([0, 0x60, 90, 0x200, 220, 0x60], 0)], restart: 'soft' }),
  sound('Pad', 'Glass pad', 'A high, still sound of triangle and pulse together.', {
    adsr: 0x6acb, steps: [at(TRI, 12, 3), at(0x51, 12, 3)], loop: 0, pulse: curve([0, 0xa00, 100, 0xd00, 200, 0xa00], 0), restart: 'soft' }),

  sound('Drum', 'Kick', 'A frame of noise, then a tone that falls.', {
    adsr: 0x0808, steps: [...fall(NOISE, 78), ...fall(PULSE, 47, 40, 35, 31, 28), ...fall(TRI, 26, 24, 22, 20, 18)], test: false }),
  sound('Drum', 'Snare', 'A tone\'s knock with noise after it.', {
    adsr: 0x0808, steps: [...fall(NOISE, 80), ...fall(PULSE, 52, 47), ...fall(NOISE, 80, 77, 75, 74)], test: false }),
  sound('Drum', 'Closed hat', 'A tick of high noise.', {
    adsr: 0x0404, steps: fall(NOISE, 94, 91), test: false }),
  sound('Drum', 'Open hat', 'High noise that rings on.', {
    adsr: 0x0808, steps: fall(NOISE, 95, 93), test: false }),
  sound('Drum', 'Tom', 'A falling tone from the note that is played.', {
    adsr: 0x0909, steps: [...fall(NOISE, 74), ...[7, 5, 3, 1, 0, -1, -2, -3, -4, -5, -6, -7].map(n => at(TRI, n))], test: false }),
  sound('Drum', 'Clap', 'Three hands, not quite together.', {
    adsr: 0x0808, steps: [...fall(NOISE, 74), at(0x00), ...fall(NOISE, 75), at(0x00), ...fall(NOISE, 73, 73, 72)], test: false }),
  sound('Drum', 'Cowbell', 'Two high tones that do not agree.', {
    adsr: 0x0808, steps: fall(PULSE, 78, 71), loop: 0, pulse: curve([0, 0x600]) }),

  sound('Effect', 'Zap', 'A fast fall over four octaves.', {
    adsr: 0x0909, steps: Array.from({ length: 13 }, (_, i) => at(SAW, 36 - i * 4)) }),
  sound('Effect', 'Laser', 'A shot that goes on while the note is held.', {
    adsr: 0x0a99, steps: Array.from({ length: 8 }, (_, i) => at(PULSE, 28 - i * 4)), loop: 0, pulse: curve([0, 0x400]) }),
  sound('Effect', 'Riser', 'Noise that swells and opens over four seconds.', {
    adsr: 0xb0fa, steps: Array.from({ length: 24 }, (_, i) => at(NOISE, i, 8)), filter: ['own', 2, 12, curve([0, 0x60, 192, 0x600])] }),
  sound('Effect', 'Wind', 'Noise through a filter that wanders.', {
    adsr: 0x9adb, steps: [at(NOISE, 12)], filter: ['own', 2, 14, curve([0, 0x90, 70, 0x1c0, 130, 0xd0, 220, 0x260, 330, 0x90], 0)], restart: 'soft' }),
  sound('Effect', 'Coin', 'Two notes, a fourth apart, and it is yours.', {
    adsr: 0x0a0a, steps: [at(PULSE, 0, 4), at(PULSE, 5)] }),
  sound('Effect', 'Explosion', 'Low noise that falls to pieces.', {
    adsr: 0x0b0b, steps: Array.from({ length: 16 }, (_, i) => ({ frames: 1 + (i >> 1), wave: NOISE, pitch: 68 - i * 2, abs: true })), test: false }),
  sound('Effect', 'Sample boost', 'Silent itself: held under samples it makes them loud on an 8580.', {
    adsr: 0x40f4, steps: [at(PULSE | 0x08)], test: false, restart: 'soft' }),
];

/** a ready instrument by its name, a copy to change; throws when there is none of that name */
export function trkPreset(name: string): TrkInstrument {
  const p = TRK_PRESETS.find(x => x.name === name);
  if (!p) throw new Error(`no preset is called ${name}`);
  return structuredClone(p.instrument);
}

// ---- the samples ----------------------------------------------------------------------------------------------------
const RATE = 8000;
/** noise that is the same every time: a shift register's */
function noise(): () => number {
  let r = 0x2f6e2b1;
  return () => { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; return (r | 0) / 0x80000000; };
}
/** a sample from what it is at each moment (seconds): brought to full level, its last bit let down to nothing */
function make(name: string, seconds: number, gain: number, wave: (t: number) => number): TrkSample {
  const n = Math.round(seconds * RATE), x = Array.from({ length: n }, (_, i) => wave(i / RATE) * Math.min(1, (n - 1 - i) / 200));
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const pcm = Int8Array.from(x, v => Math.round(v / top * 124));
  return { name, pcm, pcmRate: RATE, rate: RATE, from: 0, to: n, loop: -1, gain, dither: false };
}
/** Four drum samples made by code: a bass drum, a snare, a hat and an orchestra's hit. Played at C-4 they are as made. */
export function trkPresetSamples(): TrkSample[] {
  const TAU = 2 * Math.PI, soft = (v: number) => Math.tanh(v);
  // (a tone whose pitch falls from `a` to `b` Hz: its phase, summed)
  const drop = (t: number, a: number, b: number, k: number) => TAU * (b * t + (a - b) * (1 - Math.exp(-t * k)) / k);
  const s = noise(), h = noise(), o = noise();
  let last = 0, was = 0;
  return [
    make('Kick', 0.3, 140, t => soft(2.2 * Math.sin(drop(t, 210, 48, 26)) * Math.exp(-t * 9)) + (t < 0.004 ? 0.5 : 0)),
    make('Snare', 0.24, 200, t => 0.75 * Math.sin(drop(t, 330, 185, 40)) * Math.exp(-t * 22) + 0.95 * s() * Math.exp(-t * 15)),
    // (noise less the noise before it: only its top is left)
    make('Hat', 0.09, 170, t => { const v = h(), d = v - last; last = v; return d * Math.exp(-t * 48); }),
    // (D minor over three octaves, each note a few partials a little out of tune, a scrape of the bows before them)
    make('Hit', 0.55, 200, t => {
      let v = 0;
      for (const [f, a] of [[73.42, 1], [146.83, 1], [220, 0.8], [293.66, 0.9], [349.23, 0.8], [440, 0.6], [587.33, 0.5]]) {
        for (let k = 1; k <= 5 && f * k < 3400; k++) v += a / k * Math.sin(TAU * f * k * (1 + 0.0015 * Math.sin(k * 3 + f)) * t + k * f) * Math.exp(-t * k * 1.2);
      }
      was += 0.5 * (o() - was);
      return soft(0.55 * v + 2 * was * Math.exp(-t * 45)) * Math.min(1, t * 250) * Math.exp(-t * 5);
    }),
  ];
}
