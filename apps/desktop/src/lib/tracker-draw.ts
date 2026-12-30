/* The instrument designer's arithmetic (SidTracker, spec 10.10; components/tracker/TrkDesigner.tsx): what the pictures
 * with handles show and what a handle that is moved does to the instrument. The shapes are the chip's own as
 * c64/sid-chip.ts has them: the waveforms put together as it does, the envelope's rates and its bent decay, the
 * filter's response. No DOM here; every change gives a new object and leaves what it did not change as it was. */
import {
  BEND_MAX, CUTOFF_MAX, NOTE_MAX, noteName, POINTS_MAX, PULSE_MAX, SEGMENT_FRAMES_MAX, STEPS_MAX, trkAddPoint, trkClock, trkFrame, trkInsertStep, trkSetStepPitch, trkShapeCurve, trkStepFilter, trkStepsFromChord, WAVE,
  type SidModel, type TrkCurve, type TrkInstrument, type TrkShape, type TrkStep,
} from '@mimir/core';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const hex = (v: number, digits: number): string => `$${v.toString(16).toUpperCase().padStart(digits, '0')}`;
/** the frames a second of a song's clock */
export const framesPerSecond = (s: { clock: 'pal' | 'ntsc' }): number => trkClock(s) / trkFrame(s);

/** a time as it is read: 6 ms, 240 ms, 1.5 s, 24 s */
export function timeText(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return `${s >= 10 ? Math.round(s) : Number(s.toFixed(s < 2 ? 2 : 1))} s`;
}
export const hzText = (hz: number): string => (hz >= 1000 ? `${Number((hz / 1000).toFixed(hz >= 10_000 ? 1 : 2))} kHz` : `${Math.round(hz)} Hz`);

// ---- the envelope ---------------------------------------------------------------------------------------------------
/** the levels at which the decay slows down, and how many times slower a step is from there */
const SLOWS: readonly [number, number][] = [[255, 1], [93, 2], [54, 4], [26, 8], [14, 16], [6, 30], [0, 0]];
const WHOLE = SLOWS.slice(0, -1).reduce((n, [from, slow], i) => n + (from - SLOWS[i + 1][0]) * slow, 0);
/** the level (0-1) a decay is at when `u` (0-1) of its whole time has gone: fast at first, then slower and slower */
export function decayAt(u: number): number {
  let left = clamp(u, 0, 1) * WHOLE;
  for (let i = 0; i < SLOWS.length - 1; i++) {
    const [from, slow] = SLOWS[i], part = (from - SLOWS[i + 1][0]) * slow;
    if (left <= part) return (from - left / slow) / 255;
    left -= part;
  }
  return 0;
}
/** the part of its whole time a decay has taken when it is at a level (0-1) */
export function decayTime(level: number): number {
  const at = clamp(level, 0, 1) * 255;
  let t = 0;
  for (let i = 0; i < SLOWS.length - 1; i++) {
    const [from, slow] = SLOWS[i], to = SLOWS[i + 1][0];
    if (at >= to) return (t + (from - at) * slow) / WHOLE;
    t += (from - to) * slow;
  }
  return 1;
}

/** Where the envelope's corners are in a picture: each part has room of its own that its sixteen values share evenly, so
 *  that a handle is as easy to set at 6 ms as at 24 s (the times themselves are written beside it). */
export interface EnvPlaces { x0: number; peak: number; corner: number; hold: number; end: number; top: number; floor: number; stepA: number; stepD: number; stepR: number }
export function envPlaces(ad: number, sr: number, w: number, h: number, pad = { l: 14, r: 14, t: 14, b: 12 }): EnvPlaces {
  const room = Math.max(60, w - pad.l - pad.r), gap = 16, stepA = room * 0.25 / 15, stepD = (room * 0.34 - gap) / 15, stepR = (room * 0.29 - gap) / 15;
  const peak = pad.l + (ad >> 4) * stepA, corner = peak + gap + (ad & 15) * stepD, hold = corner + room * 0.12, end = hold + gap + (sr & 15) * stepR;
  return { x0: pad.l, peak, corner, hold, end, top: pad.t, floor: Math.max(pad.t + 20, h - pad.b), stepA, stepD, stepR };
}
/** The px a hand goes for a step of a value that has sixteen: as far as the picture has it, but never so little that the
 *  value cannot be hit (all sixteen of the release can be within 40 px of the picture). */
export const gripStep = (drawn: number): number => Math.max(9, drawn);
/** the picture's y of a level, 0-1 */
export const envY = (p: EnvPlaces, level: number): number => p.floor - (p.floor - p.top) * level;
/** the envelope's line: up to the top, the bent fall to the sustain, held, and the bent fall to nothing */
export function envPath(p: EnvPlaces, sr: number): string {
  const sustain = (sr >> 4) / 15, fall = decayTime(sustain), pts: string[] = [`M${p.x0} ${p.floor}`, `L${r1(p.peak)} ${p.top}`];
  const n = 24;
  if (sustain < 1) for (let i = 1; i <= n; i++) pts.push(`L${r1(p.peak + (p.corner - p.peak) * i / n)} ${r1(envY(p, decayAt(fall * i / n)))}`);
  else pts.push(`L${r1(p.corner)} ${p.top}`);
  pts.push(`L${r1(p.hold)} ${r1(envY(p, sustain))}`);
  if (sustain > 0) for (let i = 1; i <= n; i++) pts.push(`L${r1(p.hold + (p.end - p.hold) * i / n)} ${r1(envY(p, decayAt(fall + (1 - fall) * i / n)))}`);
  else pts.push(`L${r1(p.end)} ${p.floor}`);
  return pts.join('');
}
const r1 = (v: number): number => Math.round(v * 10) / 10;
/** where on that line a voice is: `level` 0-1, whether its gate is on, and whether the level is on its way up */
export function envAt(p: EnvPlaces, sr: number, level: number, gate: boolean, rising: boolean): { x: number; y: number } {
  const sustain = (sr >> 4) / 15, y = envY(p, level), fall = decayTime(sustain);
  if (gate && rising) return { x: p.x0 + (p.peak - p.x0) * level, y };
  if (gate) return level <= sustain + 0.01 ? { x: (p.corner + p.hold) / 2, y } : { x: p.peak + (p.corner - p.peak) * (fall ? clamp(decayTime(level) / fall, 0, 1) : 1), y };
  return { x: p.hold + (p.end - p.hold) * (fall < 1 ? clamp((decayTime(level) - fall) / (1 - fall), 0, 1) : 1), y };
}

// ---- the waveforms --------------------------------------------------------------------------------------------------
/** the noise that is drawn: the same every time */
const NOISE: readonly number[] = (() => { let r = 0x5a17; return Array.from({ length: 64 }, () => { r = (r * 25173 + 13849) & 0xffff; return r / 0xffff; }); })();
/** How many times faster than the voice before it a voice is drawn, where that one's note shows (ring modulation, sync). */
const OTHER = 1.5;
/** A waveform's level (0-1) at a time in cycles, `pulse` 0-4095. Several together are the AND of their bits, as the chip has it. */
export function waveAt(wave: number, cycles: number, pulse: number): number {
  let at = cycles;
  // (synchronised: it starts from its beginning each time the voice before it does)
  if (wave & WAVE.sync) at = (cycles / OTHER - Math.floor(cycles / OTHER)) * OTHER;
  const acc = Math.floor((at - Math.floor(at)) * 4096) & 0xfff, on = wave & 0xf0;
  if (!on || wave & WAVE.test) return 0.5;
  if (on === WAVE.pulse) return acc < pulse ? 1 : 0;
  let v = 0xfff;
  if (on & WAVE.tri) {
    const turn = wave & WAVE.ring ? (cycles / OTHER - Math.floor(cycles / OTHER)) >= 0.5 : false;
    v &= ((acc & 0x800 ? 1 : 0) ^ (turn ? 1 : 0) ? ~acc << 1 : acc << 1) & 0xfff;
  }
  if (on & WAVE.saw) v &= acc;
  if (on & WAVE.pulse) v &= acc >= pulse ? 0xfff : 0;
  if (on & WAVE.noise) v &= Math.floor(NOISE[Math.floor(cycles * 16) & 63] * 0xfff);
  return v / 0xfff;
}
/** the line of so many cycles of a waveform in a box; its jumps upright */
export function wavePath(wave: number, pulse: number, box: { x: number; y: number; w: number; h: number }, cycles = 2, size = 1): string {
  const n = Math.max(96, Math.round(box.w)), y = (v: number) => box.y + box.h * (0.5 - (v - 0.5) * size);
  let out = '', was = NaN;
  for (let i = 0; i <= n; i++) {
    const v = waveAt(wave, Math.min(cycles - 1e-6, cycles * i / n), pulse), x = r1(box.x + box.w * i / n);
    if (i && Math.abs(v - was) > 0.12) out += `L${x} ${r1(y(was))}L${x} ${r1(y(v))}`;
    else out += `${i ? 'L' : 'M'}${x} ${r1(y(v))}`;
    was = v;
  }
  return out;
}
export const WAVES: readonly { bit: number; name: string; what: string }[] = [
  { bit: WAVE.tri, name: 'Triangle', what: 'soft and round, like a flute' },
  { bit: WAVE.saw, name: 'Sawtooth', what: 'bright and full' },
  { bit: WAVE.pulse, name: 'Pulse', what: 'hollow or nasal, by its width' },
  { bit: WAVE.noise, name: 'Noise', what: 'for drums and wind' },
];
/** a waveform in words: Pulse, Triangle + sawtooth, Silent */
export function waveName(wave: number): string {
  const on = WAVES.filter(w => wave & w.bit).map((w, i) => (i ? w.name.toLowerCase() : w.name));
  const more = [wave & WAVE.ring ? 'ring' : '', wave & WAVE.sync ? 'sync' : ''].filter(Boolean);
  return `${on.length ? on.join(' + ') : 'Silent'}${more.length ? ` (${more.join(', ')})` : ''}`;
}
/** which colour a waveform has: its own, or that of several together */
export const waveKind = (wave: number): 'tri' | 'saw' | 'pulse' | 'noise' | 'mix' | 'none' => {
  const on = wave & 0xf0;
  return !on || wave & WAVE.test ? 'none' : on === WAVE.tri ? 'tri' : on === WAVE.saw ? 'saw' : on === WAVE.pulse ? 'pulse' : on === WAVE.noise ? 'noise' : 'mix';
};
/** a waveform picked alone, or with `also` put to the others or taken from them; the gate and the like stay */
export const pickWave = (wave: number, bit: number, also: boolean): number => (also ? wave ^ bit : (wave & 0x0f) | bit);
/** the waveform a click on a step goes on to */
export const nextWave = (wave: number): number => {
  const order = WAVES.map(w => w.bit), i = order.indexOf(wave & 0xf0);
  return (wave & 0x0f) | order[(i + 1) % order.length];
};

// ---- curves ---------------------------------------------------------------------------------------------------------
/** What a curve is of: the pulse width in even steps; the cutoff, whose low end is where most of what is heard happens
 *  and has more of the height; or the pitch, with the note itself in the middle and the most room for what is near it,
 *  so that a semitone can be seen and four octaves each way fit. */
export type CurveKind = 'pulse' | 'cutoff' | 'bend';
export const curveMax = (k: CurveKind): number => (k === 'pulse' ? PULSE_MAX : k === 'cutoff' ? CUTOFF_MAX : BEND_MAX);
export const curveMin = (k: CurveKind): number => (k === 'bend' ? -BEND_MAX : 0);
/** a semitone as a pitch curve has it */
const SEMI = 32;
/** How a pitch curve is drawn and handled. `scale`: about so many semitones each way from the note have even steps, and what is
 *  further away stands closer and closer: the smaller the curve the larger it is drawn, so that a vibrato of a tenth of a
 *  semitone is seen as well as a drum that falls three octaves. `loose`: a small one that stands between the semitones (a
 *  vibrato drawn finely, or out of a .sid) goes on doing so: its handles go anywhere, and hold on to a semitone only near it. */
export interface BendLook { scale: number; loose: boolean }
export const BEND_LOOK: BendLook = { scale: 2, loose: false };
export function bendLook(c: TrkCurve): BendLook {
  const far = Math.max(...c.points.map(p => Math.abs(p.v))) / SEMI;
  return !far || far > 2.5 ? BEND_LOOK : { scale: far > 0.6 ? 0.4 : 0.12, loose: c.points.some(p => p.v % SEMI !== 0) };
}
/** how high (0-1) a value is drawn, and the value at a height; `scale`: a pitch curve's */
export const riseOf = (k: CurveKind, v: number, scale = BEND_LOOK.scale): number => (k === 'pulse' ? v / PULSE_MAX : k === 'cutoff' ? Math.sqrt(clamp(v, 0, CUTOFF_MAX) / CUTOFF_MAX) : 0.5 + 0.5 * Math.asinh(v / SEMI / scale) / Math.asinh(BEND_MAX / SEMI / scale));
export const valueAt = (k: CurveKind, rise: number, scale = BEND_LOOK.scale): number => { const r = clamp(rise, 0, 1); return Math.round(k === 'pulse' ? r * PULSE_MAX : k === 'cutoff' ? r * r * CUTOFF_MAX : Math.sinh((2 * r - 1) * Math.asinh(BEND_MAX / SEMI / scale)) * scale * SEMI) || 0; };
/** A value as the hand puts it: a pitch at the nearest whole semitone, so that nothing is out of tune by accident, or
 *  `fine` (Shift is held) where it is. An octave is taken from `near` (0-1 of the height) as well: far from the note a pixel
 *  is more than a semitone, and the hand could go past it. In a loose curve a semitone is taken from `near` only. */
export function handValue(k: CurveKind, v: number, fine = false, near = 0, { scale, loose } = BEND_LOOK): number {
  if (k !== 'bend' || fine) return v;
  const whole = Math.round(v / SEMI) * SEMI, octave = Math.round(v / SEMI / 12) * SEMI * 12, by = (to: number) => Math.abs(riseOf(k, to, scale) - riseOf(k, v, scale)) <= near;
  return (by(octave) ? octave : loose && !by(whole) ? v : whole) || 0;
}
/** how far an arrow key moves a value, and with Shift: a pitch by a semitone and by an octave, in a loose curve by 3 cents
 *  and by a quarter of a semitone */
export const keyStep = (k: CurveKind, big: boolean, loose = false): number => (k !== 'bend' ? curveMax(k) >> (big ? 4 : 8) : loose ? (big ? SEMI / 4 : 1) : (big ? 12 : 1) * SEMI);
/** what an arrow key makes of a value, up (1) or down (-1): a pitch between two semitones goes to the next of them, not past it */
export function keyValue(k: CurveKind, v: number, way: number, big: boolean, loose = false): number {
  const to = v + way * keyStep(k, big, loose);
  return k !== 'bend' || loose ? to : (way > 0 ? Math.floor(to / SEMI) : Math.ceil(to / SEMI)) * SEMI || 0;
}

/** How far a pitch curve is from the note, in words: The note itself, +34 cents, −3.5 semitones. */
export function bendText(v: number): string {
  const far = Math.abs(v) / SEMI, sign = v < 0 ? '−' : '+';
  return !v ? 'The note itself' : far < 1 ? `${sign}${Math.round(far * 100)} cents` : `${sign}${Number(far.toFixed(2))} semitone${far === 1 ? '' : 's'}`;
}

/** the frames a curve's picture is wide: all its handles and a little of what comes after them */
export const curveSpan = (c: TrkCurve): number => { const end = c.points[c.points.length - 1].t; return c.points.length === 1 ? 50 : Math.max(10, end * 1.18 + 2); };
/** the times (in frames) lines are drawn at, some `about` of them, and what they are called */
export function timeTicks(span: number, fps: number, about = 5): { t: number; text: string }[] {
  const secs = span / fps, step = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find(s => secs / s <= about) ?? 100;
  const out: { t: number; text: string }[] = [];
  for (let i = 1; i * step < secs; i++) out.push({ t: i * step * fps, text: timeText(i * step * 1000) });
  return out;
}

/** A handle more at a time (`v` left out: on the line as it is), at the nearest free frame. `at` says which one it is,
 *  -1: there is no room for it. */
export function addHandle(c: TrkCurve, t: number, max: number, v?: number, min = 0): { curve: TrkCurve; at: number } {
  const want = Math.max(1, Math.round(t)), taken = new Set(c.points.map(p => p.t)), x = [want, want - 1, want + 1].find(k => k > 0 && !taken.has(k));
  if (x === undefined || c.points.length >= POINTS_MAX) return { curve: c, at: -1 };
  const curve = trkAddPoint(c, x, v, max, min);
  return { curve, at: curve === c ? -1 : curve.points.findIndex(p => !c.points.includes(p)) };
}
/** the whole curve moved up or down, as far as there is room for all of it: its shape stays */
export function shiftCurve(c: TrkCurve, by: number, max: number, min = 0): TrkCurve {
  const vs = c.points.map(p => p.v), d = clamp(Math.round(by), min - Math.min(...vs), max - Math.max(...vs));
  return d ? { ...c, points: c.points.map(p => ({ ...p, v: p.v + d })) } : c;
}

/** The ready shapes. `pitch`: what each is of a pitch that stood still: so many frames long, and the semitones from the note
 *  it is between. */
export const CURVE_SHAPES: readonly { shape: TrkShape; name: string; what: string; pitch: readonly [number, number, number] }[] = [
  { shape: 'flat', name: 'Still', what: 'one value, held', pitch: [1, 0, 0] },
  { shape: 'rise', name: 'Rise', what: 'from low to high, and stays', pitch: [10, -12, 0] },
  { shape: 'fall', name: 'Fall', what: 'from high to low, and stays', pitch: [10, 0, 12] },
  { shape: 'triangle', name: 'Up and down', what: 'there and back, round and round', pitch: [24, 0, 1] },
  { shape: 'saw', name: 'Up again and again', what: 'rises, jumps back, round and round', pitch: [25, 0, 12] },
  { shape: 'pluck', name: 'Pluck', what: 'high at first, falls fast, then slowly', pitch: [12, 0, 24] },
];
const goesRound = (shape: TrkShape): boolean => shape === 'triangle' || shape === 'saw';
/** a pitch's ready shape as it is of a pitch that stood still */
const readyBend = (shape: TrkShape): TrkCurve => {
  const [long, from, to] = CURVE_SHAPES.find(s => s.shape === shape)?.pitch ?? [24, -1, 1];
  return trkShapeCurve(shape, long, from * SEMI, to * SEMI, goesRound(shape), { max: BEND_MAX, min: -BEND_MAX });
};
const sameCurve = (a: TrkCurve, b: TrkCurve): boolean => a.loop === b.loop && a.points.length === b.points.length && a.points.every((p, k) => p.t === b.points[k].t && p.v === b.points[k].v);
/** A ready shape in the curve's place: as long and between the same values as the one that was there, when that one moved. */
export function shapedCurve(shape: TrkShape, was: TrkCurve, kind: CurveKind): TrkCurve {
  const vs = was.points.map(p => p.v), low = Math.min(...vs), high = Math.max(...vs), end = was.points[was.points.length - 1].t, loop = goesRound(shape);
  if (kind === 'bend') {
    // (any pitch that moves is heard, and one held is the note itself. Shapes tried one after another are each as they are made:
    // one that nobody has changed says nothing of what the next is to be)
    const moved = high > low && shape !== 'flat' && !CURVE_SHAPES.some(s => sameCurve(readyBend(s.shape), was));
    return moved ? trkShapeCurve(shape, clamp(end, 2, 2 * SEGMENT_FRAMES_MAX), low, high, loop, { max: BEND_MAX, min: -BEND_MAX }) : readyBend(shape);
  }
  const moved = high - low > curveMax(kind) / 32, [lo, hi] = moved ? [low, high] : kind === 'pulse' ? [0x300, 0xa00] : [0x60, 0x200];
  const long = end >= 4 ? Math.min(end, 2 * SEGMENT_FRAMES_MAX) : loop ? 100 : shape === 'pluck' ? 24 : 50;
  return trkShapeCurve(shape, long, lo, shape === 'flat' ? was.points[0].v : hi, loop, { max: curveMax(kind) });
}
/** What a ready shape does here, as its button says it: to a pitch in semitones, as they are what is heard. */
export function shapeText(s: typeof CURVE_SHAPES[number], was: TrkCurve, kind: CurveKind): string {
  if (kind !== 'bend') return s.what;
  const vs = shapedCurve(s.shape, was, kind).points.map(p => p.v), at = (v: number) => (v ? bendText(v) : 'the note'), low = at(Math.min(...vs)), high = at(Math.max(...vs)), up = `from ${low} up to ${high}`, down = `from ${high} down to ${low}`;
  return { flat: 'the note itself, held', rise: `${up}, and stays`, fall: `${down}, and stays`, triangle: `${up} and back, round and round`, saw: `${up}, jumps back, round and round`, pluck: `${down}, fast at first, as a drum falls`, random: s.what }[s.shape];
}
/** the frame of its picture a curve is at when it has gone on for `age` frames: round its loop, or held at its end */
export function curvePlace(c: TrkCurve, age: number): number {
  const end = c.points[c.points.length - 1].t;
  if (age < end || c.loop < 0) return Math.max(0, age);
  const from = c.points[c.loop].t;
  return from + (age - from) % (end - from);
}

// ---- the filter -----------------------------------------------------------------------------------------------------
/** the 6581's cutoff in Hz by the register, as c64/sid-chip.ts has it (real chips differ much) */
const CUTOFF_6581: readonly [number, number][] = [[0, 305], [64, 360], [128, 450], [256, 760], [384, 1470], [512, 2270], [640, 3480], [768, 4820], [896, 6380], [1024, 7420], [1152, 8960], [1280, 10360], [1536, 13100], [1792, 15000], [2047, 17300]];
export function cutoffHz(v: number, model: SidModel): number {
  if (model !== 6581) return 9.03 * v;
  const c = CUTOFF_6581;
  let i = 1;
  while (i < c.length - 1 && c[i][0] < v) i++;
  const [x0, y0] = c[i - 1], [x1, y1] = c[i];
  return y0 + (y1 - y0) * (v - x0) / (x1 - x0);
}
/** the frequencies lines are drawn at, and the register a frequency has */
export const CUT_HZ: readonly number[] = [100, 500, 2000, 5000, 10_000];
export function registerOf(hz: number, model: SidModel): number {
  let lo = 0, hi = CUTOFF_MAX;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cutoffHz(m, model) < hz) lo = m + 1; else hi = m; }
  return lo;
}
const damping = (res: number, model: SidModel): number => (model === 6581 ? 1.59 - 1.135 * Math.pow(res / 15, 1.13) : Math.pow(2, (4 - res) / 8));
/** how much of a frequency the filter lets through (1: all of it); `mode` 1 low, 2 band, 4 high (several: their sum) */
export function filterGain(hz: number, cutoff: number, res: number, mode: number, model: SidModel): number {
  const f = Math.max(1, hz) / Math.max(10, cutoff), q = damping(res, model);
  const re = (mode & 1 ? 1 : 0) - (mode & 4 ? f * f : 0), im = mode & 2 ? f : 0, a = 1 - f * f, b = f * q;
  return Math.hypot(re, im) / Math.max(1e-4, Math.hypot(a, b));
}
/** the same in dB */
export const filterDb = (...a: Parameters<typeof filterGain>): number => 20 * Math.log10(Math.max(1e-4, filterGain(...a)));
/** and how much of the cutoff itself: the resonance's peak */
export const resonanceGain = (res: number, model: SidModel): number => 1 / damping(res, model);

// ---- steps ----------------------------------------------------------------------------------------------------------
/** a pitch as it is read: +7, 0, -12 semitones from the note, or a note of its own (F#4) */
export const pitchText = (s: { pitch: number; abs: boolean }): string => (s.abs ? noteName(clamp(s.pitch + 1, 1, NOTE_MAX)) : s.pitch > 0 ? `+${s.pitch}` : s.pitch < 0 ? `−${-s.pitch}` : '0');
/** how high a step is drawn, in semitones over the note that is played (`base`, 0-95): a note of its own where it is beside that one */
export const stepHeight = (s: TrkStep, base: number): number => (s.abs ? s.pitch - base : s.pitch);
/** the heights the picture of the steps holds */
export function stepRange(steps: readonly TrkStep[], base: number): { lo: number; hi: number } {
  const hs = steps.map(s => stepHeight(s, base));
  return { lo: Math.min(-7, Math.min(...hs) - 3), hi: Math.max(7, Math.max(...hs) + 3) };
}
/** Where each step begins in a lane so many px wide, and where the last ends. A step is as wide as it is long, but never
 *  too narrow to be taken hold of; `scale` is px a frame. */
export function stepPlaces(steps: readonly TrkStep[], width: number, least = 13, most = 44): { x: number[]; scale: number; width: number } {
  const total = (k: number) => steps.reduce((n, s) => n + Math.max(least, s.frames * k), 0);
  let lo = 0, hi = most;
  if (total(most) > width) for (let i = 0; i < 30; i++) { const k = (lo + hi) / 2; if (total(k) > width) hi = k; else lo = k; }
  else lo = most;
  const x = [0];
  for (const s of steps) x.push(x[x.length - 1] + Math.max(least, s.frames * lo));
  return { x, scale: Math.max(lo, 0.5), width: x[steps.length] };
}
/** a step as a note of its own or one that goes with the note played, sounding as before when that is `base` */
export function setStepFixed(i: TrkInstrument, n: number, abs: boolean, base: number): TrkInstrument {
  const s = i.steps[n];
  return !s || s.abs === abs ? i : trkSetStepPitch(i, n, abs ? s.pitch + base : s.pitch - base, abs);
}
/** what the filter can let through while a step lasts (trkSetStepFilter), and the sign the step has for it */
export const STEP_FILTERS: readonly { v: number; name: string; sign: string }[] = [
  { v: 0, name: 'As the filter is set', sign: '' }, { v: 1, name: 'Low-pass', sign: 'L' }, { v: 2, name: 'Band-pass', sign: 'B' }, { v: 4, name: 'High-pass', sign: 'H' },
  { v: 3, name: 'Low and band', sign: 'LB' }, { v: 5, name: 'Low and high', sign: 'LH' }, { v: 6, name: 'Band and high', sign: 'BH' }, { v: 7, name: 'All three', sign: 'LBH' },
];
/** the one a step of an instrument has: the first when the instrument goes past the filter, whatever the step says */
export const stepFilter = (i: TrkInstrument, s: TrkStep): (typeof STEP_FILTERS)[number] => STEP_FILTERS.find(f => f.v === trkStepFilter(i, s)) ?? STEP_FILTERS[0];
/** a copy of a step after it */
export const copyStep = (i: TrkInstrument, n: number): TrkInstrument => (i.steps[n] ? trkInsertStep(i, n + 1, i.steps[n]) : i);

export const CHORDS: readonly { name: string; what: string; notes: readonly number[] }[] = [
  { name: 'Maj', what: 'Major chord', notes: [0, 4, 7] },
  { name: 'Min', what: 'Minor chord', notes: [0, 3, 7] },
  { name: '7', what: 'Seventh chord', notes: [0, 4, 7, 10] },
  { name: 'm7', what: 'Minor seventh chord', notes: [0, 3, 7, 10] },
  { name: 'Sus', what: 'Suspended fourth', notes: [0, 5, 7] },
  { name: '5th', what: 'The fifth and the octave', notes: [0, 7, 12] },
  { name: 'Oct', what: 'The note and its octave', notes: [0, 12] },
];
/** the drum steps an instrument begins with (notes of their own), which a chord comes after: all of them, when it is a drum */
const lead = (i: TrkInstrument): number => { const n = i.steps.findIndex(s => !s.abs); return n < 0 ? i.steps.length : n; };
/** the steps as a chord's notes in turn, round and round: with the waveform and length of the first that follows the note */
export function chordSteps(i: TrkInstrument, notes: readonly number[]): TrkInstrument {
  const n = Math.min(lead(i), STEPS_MAX - notes.length), s = i.steps[n], frames = !s || s.abs ? 1 : i.steps.length - n > 1 ? s.frames : Math.min(s.frames, 4);
  const list = [...i.steps.slice(0, n), ...trkStepsFromChord(notes, frames, !s || s.abs ? 0x41 : s.wave)];
  return { ...i, steps: list, stepLoop: notes.length > 1 ? n : -1 };
}
/** the chord the steps play (its name; '': none of those there are buttons for) */
export function chordOf(i: TrkInstrument): string {
  const n = lead(i), tail = i.steps.slice(n);
  return tail.length && i.stepLoop === n && tail.every(s => !s.abs && s.frames === tail[0].frames) ? CHORDS.find(c => c.notes.length === tail.length && c.notes.every((v, k) => v === tail[k].pitch))?.name ?? '' : '';
}

// ---- vibrato --------------------------------------------------------------------------------------------------------
/** how far a vibrato goes each way, in semitones, and how many times a second */
export const vibratoSemis = (v: { speed: number; depth: number }): number => Math.max(1, v.speed >> 1) * v.depth / 32;
export const vibratoHz = (v: { speed: number }, fps: number): number => (v.speed ? fps / (2 * v.speed) : 0);

/** the part of the way the pointer goes that a handle goes with Shift held, to set it finely */
export const FINE = 0.2;
