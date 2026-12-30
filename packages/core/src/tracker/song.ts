/* SidTracker's song (spec 10.10): what the tracker edits, what its engine (engine.ts) plays and what its 6510 player
 * (export) is given. Plain data, JSON all through but for the samples' bytes, so that it goes to the player's worker as
 * it is and into a file as text.
 *
 * A song is patterns, instruments and samples, and an arrangement of scenes. A scene is a row of the arrangement: a
 * pattern for each channel (or none), and how many rows it lasts; a pattern shorter than its scene goes round. Played
 * as a song the scenes follow each other; played live each pattern of the grid is a clip that is started by itself.
 *
 * An instrument has no tables of numbers to write: it is an envelope, steps (a waveform and a pitch for so many
 * frames) and curves with handles (pulse width, pitch, cutoff), as they are drawn on screen. Times are in frames (a call of
 * the player, 50 a second on a PAL C64).
 */
import type { SidModel } from '../c64/sid-chip';
import { trkMovesText, trkReadMoves, trkTidyMoves, type TrkMoves } from './moves';

export const TRK_FORMAT = 'mimir-sidtracker';
/** the newest version of a song's file. The second has movements in its patterns (moves.ts), the third steps with a filter
 *  of their own; a song with neither is written as the first, which every SidTracker reads */
export const TRK_VERSION = 3;
/** the extension of a song's file, and of an instrument's */
export const TRK_EXT = '.mtrk';
export const TRK_INS_EXT = '.mins';

/** a pattern's note: 0 none, 1-96 C-0 to B-7, and the gate let go */
export const NOTE_NONE = 0, NOTE_MAX = 96, NOTE_OFF = 97;
export const PATTERN_ROWS_MAX = 128, SCENE_ROWS_MAX = 256;
export const PATTERNS_MAX = 200, INSTRUMENTS_MAX = 255, SAMPLES_MAX = 31, SCENES_MAX = 200;
export const STEPS_MAX = 64, POINTS_MAX = 24;
/** a step's and a curve segment's longest time, in frames */
export const STEP_FRAMES_MAX = 254, SEGMENT_FRAMES_MAX = 254;
/** frames a row: the notes are read two frames ahead (the restart of the envelope), so no fewer than three */
export const SPEED_MIN = 3, SPEED_MAX = 63;
export const PULSE_MAX = 0xfff, CUTOFF_MAX = 0x7ff;
/** an instrument's fine tuning: so many thirty-seconds of a semitone up or down */
export const TUNE_MAX = 15;
/** how far an instrument's pitch curve goes up and down, in the same unit: four octaves, as its steps */
export const BEND_MAX = 48 * 32;
/** the frames a note can be late in its row, at the most */
export const LATE_MAX = SPEED_MAX;

/** Commands of a row. The letters are those of the pattern's column (a hexadecimal digit). */
export const CMD = {
  none: 0, up: 1, down: 2, glide: 3, vibrato: 4, ad: 5, sr: 6, wave: 7, pulse: 8, cutoff: 9, filter: 0xa,
  late: 0xc, volume: 0xd, cut: 0xe, speed: 0xf,
} as const;
/** the commands that are for more than their own voice: given also by a channel that is muted or that a key holds */
export const trkShared = (cmd: number): boolean => cmd === CMD.cutoff || cmd === CMD.filter || cmd === CMD.volume || cmd === CMD.speed;
/** what each command does, for the editor's help */
export const TRK_COMMANDS: readonly { cmd: number; name: string; arg: string; what: string }[] = [
  { cmd: CMD.up, name: 'Slide up', arg: 'xx speed', what: 'The pitch rises through this row' },
  { cmd: CMD.down, name: 'Slide down', arg: 'xx speed', what: 'The pitch falls through this row' },
  { cmd: CMD.glide, name: 'Glide to the note', arg: 'xx speed, 00 at once', what: 'The row\'s note is reached from the one that sounds, with no new attack' },
  { cmd: CMD.vibrato, name: 'Vibrato', arg: 'x frames each way, y depth', what: 'Vibrato from here to the next note (400: none)' },
  { cmd: CMD.ad, name: 'Attack and decay', arg: 'x attack, y decay', what: 'The envelope\'s attack and decay until the next note' },
  { cmd: CMD.sr, name: 'Sustain and release', arg: 'x sustain, y release', what: 'The envelope\'s sustain and release until the next note' },
  { cmd: CMD.wave, name: 'Waveform', arg: 'xx as $d404 has it', what: 'This waveform in place of the instrument\'s steps, until the next note' },
  { cmd: CMD.pulse, name: 'Pulse width', arg: 'xx, 80 a square', what: 'The pulse width held here, until the next note' },
  { cmd: CMD.cutoff, name: 'Cutoff', arg: 'xx as $d416 has it', what: 'The filter\'s cutoff held here, until a note with a filter of its own' },
  { cmd: CMD.filter, name: 'Filter', arg: 'x resonance, y 1 low 2 band 4 high', what: 'This voice through the filter (y 0: past it)' },
  { cmd: CMD.late, name: 'Late note', arg: 'xx frames', what: 'The row\'s note starts so many frames into the row (two before the next row at the latest)' },
  { cmd: CMD.volume, name: 'Volume', arg: '0x', what: 'The volume of the whole SID' },
  { cmd: CMD.cut, name: 'Cut the note', arg: 'xx frames', what: 'The gate let go after so many frames' },
  { cmd: CMD.speed, name: 'Speed', arg: 'xx frames a row', what: 'Frames a row from here (3 or more)' },
];

/** the bits of a step's waveform: as in $d404. Bit 0: the gate follows the note (0: let go during this step) */
export const WAVE = { gate: 0x01, sync: 0x02, ring: 0x04, test: 0x08, tri: 0x10, saw: 0x20, pulse: 0x40, noise: 0x80 } as const;

export interface TrkRow { note: number; ins: number; cmd: number; arg: number }
/** `moves`: what the wheels and the knobs did as it was played and written (moves.ts); not there when they did nothing */
export interface TrkPattern { name: string; rows: TrkRow[]; moves?: TrkMoves }

/** A part of an instrument's sound: a waveform and a pitch, for so many frames. `pitch`: semitones from the note, or
 *  with `abs` a note of its own (0-95, C-0 to B-7), as a drum has. `filter`: what the filter lets through while the step
 *  lasts, whatever it does else (1 low, 2 band, 4 high; not there: as it is), as a drum has a frame of band pass over a
 *  bass with low pass. It counts for an instrument that goes through the filter. */
export interface TrkStep { frames: number; wave: number; pitch: number; abs: boolean; filter?: number }
/** a handle of a curve: the frame it is at (the first at 0) and its value */
export interface TrkPoint { t: number; v: number }
/** A curve through its handles, straight between two of them. `loop`: the handle it goes on from when it gets to the
 *  last one, -1: it stays at the last one's value. */
export interface TrkCurve { points: TrkPoint[]; loop: number }

/** `hard`: the envelope emptied two frames before the note, so that every attack is the same; `soft`: the gate let go
 *  for those frames; `legato`: the note only changes, the envelope goes on */
export type TrkRestart = 'hard' | 'soft' | 'legato';
/** `own`: the voice goes through the filter, which follows this instrument; `join`: through it as it stands; `off`: past it */
export type TrkFilterUse = 'off' | 'own' | 'join';
export interface TrkInstrument {
  name: string;
  /** the envelope: attack and decay, sustain and release, as $d405 and $d406 have them */
  ad: number; sr: number;
  restart: TrkRestart;
  /** the first frame with the test bit set (the oscillator starts from its beginning) */
  test: boolean;
  steps: TrkStep[];
  /** the step it goes on from after the last one, -1: the last one is held */
  stepLoop: number;
  /** the pulse width (0-4095); each note starts it from its first handle, or with `pulseGoesOn` it goes on over notes */
  pulse: TrkCurve;
  pulseGoesOn: boolean;
  /** `speed`: frames each way (0: no vibrato), `depth` 0-15, `delay`: frames before it starts */
  vibrato: { speed: number; depth: number; delay: number };
  /** thirty-seconds of a semitone the notes are over (or under) the scale, -15 to 15: two voices a little apart sound wide */
  tune: number;
  /** how far the pitch is from the step's as the note goes on, in thirty-seconds of a semitone (-1536 to 1536): each note
   *  starts it from its first handle. At 0 all through: the pitch is the step's (`trkBends`) */
  bend: TrkCurve;
  /** the cutoff (0-2047), the resonance 0-15 and what the filter lets through (1 low, 2 band, 4 high) */
  filter: { use: TrkFilterUse; mode: number; resonance: number; cutoff: TrkCurve };
}

/** A sample, played through the volume register: `pcm` as it was brought in (signed 8 bits), and how it is cut and
 *  brought down to the four bits the register has. `rate`: samples a second at C-4. */
export interface TrkSample {
  name: string;
  pcm: Int8Array;
  /** the samples a second of `pcm` */
  pcmRate: number;
  rate: number;
  /** the part of `pcm` that is played */
  from: number; to: number;
  /** goes round from here (a place in `pcm`), -1: played once */
  loop: number;
  /** percent */
  gain: number;
  /** the steps between two of the sixteen levels spread as noise */
  dither: boolean;
}

/** a channel's pattern in a scene: its number, and the semitones all its notes are moved */
export interface TrkCell { pattern: number; transpose: number }
export interface TrkScene { name: string; rows: number; cells: (TrkCell | null)[] }
/** Rows of a scene that go round by themselves: from one up to another, which is not one of them (Infinity: to the scene's
 *  end, wherever that is). No part of the song: it is how it is worked on. */
export interface TrkSpan { from: number; to: number }
/** what a span is in a scene of so many rows (null: all of the scene goes round) */
export function trkSpanIn(s: TrkSpan | null | undefined, rows: number): TrkSpan | null {
  const from = Math.max(0, s?.from ?? 0), to = Math.min(rows, s?.to ?? rows);
  return from < to && (from > 0 || to < rows) ? { from, to } : null;
}

export interface TrkSong {
  format: typeof TRK_FORMAT; version: number;
  title: string; author: string; released: string;
  /** one SID or two: three voices each. The channels are the voices of the first, those of the second, and last the
   *  samples' */
  sids: 1 | 2;
  models: [SidModel, SidModel];
  /** where the second SID is ($d420-$dfe0; SECOND_SID until another place is picked) */
  address2: number;
  clock: 'pal' | 'ntsc';
  /** frames of an even and of an odd row (the two the same: no swing) */
  speed: [number, number];
  /** the volume it starts with, 0-15 */
  volume: number;
  /** rows a beat and a bar, for the lines drawn and for when a clip starts */
  beat: number; bar: number;
  instruments: TrkInstrument[];
  samples: TrkSample[];
  patterns: TrkPattern[];
  scenes: TrkScene[];
  /** the scene played after the last one, -1: the song ends */
  loop: number;
}

/** the voices of a song, and all its channels (the samples' is the last) */
export const trkVoices = (s: { sids: 1 | 2 }): number => s.sids * 3;
export const trkChannels = (s: { sids: 1 | 2 }): number => s.sids * 3 + 1;
/** the clock's cycles a second, and a frame's */
export const trkClock = (s: { clock: 'pal' | 'ntsc' }): number => (s.clock === 'ntsc' ? 1_022_727 : 985_248);
export const trkFrame = (s: { clock: 'pal' | 'ntsc' }): number => (s.clock === 'ntsc' ? 263 * 65 : 312 * 63);
/** the beats a minute a song's speed gives */
export const trkBpm = (s: TrkSong): number => 60 * trkClock(s) / trkFrame(s) / ((s.speed[0] + s.speed[1]) / 2 * s.beat);

// ---- notes ----------------------------------------------------------------------------------------------------------
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
/** a note as the pattern writes it: C-4, --- (none), === (the gate let go) */
export const noteName = (n: number): string => (n === NOTE_NONE ? '---' : n === NOTE_OFF ? '===' : `${NAMES[(n - 1) % 12]}${Math.floor((n - 1) / 12)}`);
/** a note's number from its name (C-4, c4, c#4, ===, off), null: it is none */
export function noteOf(text: string): number | null {
  const t = text.trim().toUpperCase();
  if (t === '' || /^[-.]+$/.test(t)) return NOTE_NONE;
  if (/^=+$/.test(t) || t === 'OFF') return NOTE_OFF;
  const m = /^([A-G])([-#]?)([0-7])$/.exec(t);
  if (!m) return null;
  const k = NAMES.indexOf(m[1] + (m[2] === '#' ? '#' : '-'));
  return k < 0 ? null : k + 1 + 12 * Number(m[3]);
}

/** the frequency register of the notes 0-95 (C-0 to B-7), with 32 more so that a step's pitch can leave them: 96-111 on
 *  upwards, 112-127 the sixteen under C-0. An index is taken modulo 128. */
export function trkFrequencies(clock: 'pal' | 'ntsc'): Uint16Array {
  const f = new Uint16Array(128), hz = trkClock({ clock });
  for (let i = 0; i < 128; i++) f[i] = Math.min(0xffff, Math.round(440 * Math.pow(2, ((i < 112 ? i : i - 128) - 57) / 12) * 16_777_216 / hz));
  return f;
}

// ---- new parts ------------------------------------------------------------------------------------------------------
export const emptyRow = (): TrkRow => ({ note: 0, ins: 0, cmd: 0, arg: 0 });
export const isEmptyRow = (r: TrkRow): boolean => !r.note && !r.ins && !r.cmd;
/** a pattern with these movements (none: undefined) in place of its own */
export function trkWithMoves(p: TrkPattern, moves: TrkMoves | undefined): TrkPattern {
  if (p.moves === moves) return p;
  const { moves: _, ...bare } = p;
  return moves ? { ...bare, moves } : bare;
}
export const newPattern = (rows = 64, name = ''): TrkPattern => ({ name, rows: Array.from({ length: rows }, emptyRow) });
export const newScene = (song: { sids: 1 | 2 }, rows = 64, name = ''): TrkScene => ({ name, rows, cells: Array.from({ length: trkChannels(song) }, () => null) });
export function newInstrument(name = 'New instrument'): TrkInstrument {
  return {
    name, ad: 0x09, sr: 0xa8, restart: 'hard', test: true,
    steps: [{ frames: 1, wave: WAVE.pulse | WAVE.gate, pitch: 0, abs: false }], stepLoop: -1,
    pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 }, pulseGoesOn: false,
    vibrato: { speed: 0, depth: 3, delay: 12 }, tune: 0, bend: { points: [{ t: 0, v: 0 }], loop: -1 },
    filter: { use: 'off', mode: 1, resonance: 8, cutoff: { points: [{ t: 0, v: 0x400 }], loop: -1 } },
  };
}
/** Where a song has its second SID until another place is picked: where VICE has an extra SID until it is told otherwise,
 *  so that a VICE that is only given one more plays the song as it was made. A C64 with one SID has nothing there, and
 *  plays the first SID's three voices as they are; at $d420-$d7e0 it has its only SID again, with voices 4 to 6 written
 *  over voices 1 to 3. (Until 2026-12-26 it was $d420, where most tunes for two SIDs have it.) */
export const SECOND_SID = 0xde00;

export function newSong(): TrkSong {
  const s: TrkSong = {
    format: TRK_FORMAT, version: TRK_VERSION, title: '', author: '', released: '',
    sids: 1, models: [8580, 8580], address2: SECOND_SID, clock: 'pal', speed: [6, 6], volume: 15, beat: 4, bar: 16,
    instruments: [newInstrument('Lead')], samples: [], patterns: [newPattern(64)], scenes: [], loop: 0,
  };
  const first = newScene(s, 64, 'Scene 1');
  first.cells[0] = { pattern: 0, transpose: 0 };
  s.scenes.push(first);
  return s;
}

/** the instrument's pitch curve goes from the note */
export const trkBends = (i: { bend: TrkCurve }): boolean => i.bend.points.some(p => p.v !== 0);
/** what the filter lets through in a step of an instrument, 0: the step does not say it */
export const trkStepFilter = (i: Pick<TrkInstrument, 'filter'>, s: TrkStep): number => (i.filter.use === 'off' ? 0 : s.filter ?? 0);
/** the frames of an instrument's steps before they go round or are held */
export const stepFrames = (steps: readonly TrkStep[]): number => steps.reduce((n, s) => n + s.frames, 0);
/** a curve's value at a frame, as its handles draw it (the engine's own is within a step of it) */
export function curveAt(c: TrkCurve, t: number): number {
  const p = c.points, end = p[p.length - 1].t;
  let x = Math.max(0, t);
  if (x >= end) {
    if (c.loop < 0 || c.loop >= p.length - 1) return p[p.length - 1].v;
    const from = p[c.loop].t;
    x = from + (x - from) % (end - from);
  }
  for (let i = 1; i < p.length; i++) if (x < p[i].t) return p[i - 1].v + (p[i].v - p[i - 1].v) * (x - p[i - 1].t) / (p[i].t - p[i - 1].t);
  return p[p.length - 1].v;
}

// ---- samples --------------------------------------------------------------------------------------------------------
/** the sample as the volume register is given it, a value of 0-15 each, at its `rate`; and where it goes round */
export function sampleNibbles(s: TrkSample): { data: Uint8Array; loop: number } {
  const from = Math.max(0, Math.min(s.pcm.length, s.from)), to = Math.max(from, Math.min(s.pcm.length, s.to));
  const step = s.pcmRate / s.rate, n = Math.max(0, Math.floor((to - from) / step));
  const data = new Uint8Array(n), g = s.gain / 100 / 16;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    // (what falls between two of them is their mean: a rate brought down does not fold as much back)
    const a = from + i * step, b = Math.min(to, a + step);
    let sum = 0, k = 0;
    for (let j = Math.floor(a); j < Math.max(Math.floor(a) + 1, Math.ceil(b)) && j < to; j++) { sum += s.pcm[j]; k++; }
    const want = 7.5 + (k ? sum / k : 0) * g, v = Math.max(0, Math.min(15, Math.round(want + (s.dither ? carry : 0))));
    carry = Math.max(-1, Math.min(1, want + (s.dither ? carry : 0) - v));
    data[i] = v;
  }
  const loop = s.loop < 0 ? -1 : Math.max(0, Math.min(n - 1, Math.floor((Math.max(from, s.loop) - from) / step)));
  return { data, loop: n ? loop : -1 };
}
/** the least cycles between two samples: the interrupt that plays one takes most of them */
export const SAMPLE_PERIOD_MIN = 110;
/** the cycles between two samples of a note (1-96; C-4 is `rate`) */
export function samplePeriod(rate: number, note: number, clock: number): number {
  return Math.max(SAMPLE_PERIOD_MIN, Math.min(0xffff, Math.round(clock / (rate * Math.pow(2, (note - 49) / 12)))));
}

// ---- a song put right -----------------------------------------------------------------------------------------------
const int = (v: unknown, lo: number, hi: number, or: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : or;
  return n < lo ? lo : n > hi ? hi : n;
};
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

/** A curve with its handles in order, the first at 0, each two within what a segment can last. */
export function tidyCurve(v: unknown, max: number, or: number, min = 0): TrkCurve {
  const c = rec(v), pts: TrkPoint[] = [];
  let t = -1;
  for (const p of list(c.points).map(rec).map(p => ({ t: int(p.t, 0, 0xffff, 0), v: int(p.v, min, max, or) })).sort((a, b) => a.t - b.t).slice(0, POINTS_MAX)) {
    t = pts.length ? Math.min(Math.max(p.t, t + 1), t + SEGMENT_FRAMES_MAX) : 0;
    pts.push({ t, v: p.v });
  }
  if (!pts.length) pts.push({ t: 0, v: or });
  const loop = int(c.loop, -1, pts.length - 1, -1);
  return { points: pts, loop: loop >= 0 && loop < pts.length - 1 ? loop : -1 };
}
export function tidyInstrument(v: unknown): TrkInstrument {
  const i = rec(v), vib = rec(i.vibrato), f = rec(i.filter);
  const steps = list(i.steps).slice(0, STEPS_MAX).map(rec).map(s => {
    const abs = s.abs === true, filter = int(s.filter, 0, 7, 0);
    return { frames: int(s.frames, 1, STEP_FRAMES_MAX, 1), wave: int(s.wave, 0, 255, 0x41), pitch: abs ? int(s.pitch, 0, 95, 48) : int(s.pitch, -48, 48, 0), abs, ...(filter ? { filter } : {}) };
  });
  if (!steps.length) steps.push({ frames: 1, wave: 0x41, pitch: 0, abs: false });
  return {
    name: text(i.name, 40), ad: int(i.ad, 0, 255, 0x09), sr: int(i.sr, 0, 255, 0xa8),
    restart: i.restart === 'soft' || i.restart === 'legato' ? i.restart : 'hard', test: i.test !== false,
    steps, stepLoop: int(i.stepLoop, -1, steps.length - 1, -1),
    pulse: tidyCurve(i.pulse, PULSE_MAX, 0x800), pulseGoesOn: i.pulseGoesOn === true,
    vibrato: { speed: int(vib.speed, 0, 63, 0), depth: int(vib.depth, 0, 15, 3), delay: int(vib.delay, 0, 255, 0) }, tune: int(i.tune, -TUNE_MAX, TUNE_MAX, 0), bend: tidyCurve(i.bend, BEND_MAX, 0, -BEND_MAX),
    filter: { use: f.use === 'own' || f.use === 'join' ? f.use : 'off', mode: int(f.mode, 0, 7, 1), resonance: int(f.resonance, 0, 15, 8), cutoff: tidyCurve(f.cutoff, CUTOFF_MAX, 0x400) },
  };
}
export function tidyRow(v: unknown): TrkRow {
  const r = rec(v), cmd = int(r.cmd, 0, 15, 0), arg = int(r.arg, 0, 255, 0);
  const known = cmd === CMD.none || TRK_COMMANDS.some(c => c.cmd === cmd);
  const speed = cmd !== CMD.speed || (arg >= SPEED_MIN && arg <= SPEED_MAX);
  return { note: int(r.note, 0, NOTE_OFF, 0), ins: int(r.ins, 0, INSTRUMENTS_MAX, 0), cmd: known && speed ? cmd : 0, arg: known && speed && cmd ? (cmd === CMD.volume ? arg & 15 : arg) : 0 };
}
/** the addresses a second SID is found at on C64s that have one */
export const isSidAddress = (a: number): boolean => (a & 0x1f) === 0 && ((a >= 0xd420 && a < 0xd800) || (a >= 0xde00 && a < 0xe000));

/** Anything read as a song: what it lacks filled in, what is out of its range brought into it, and what points at a
 *  pattern, an instrument or a scene that is not there let go. */
export function tidySong(v: unknown): TrkSong {
  const s = rec(v), sids: 1 | 2 = s.sids === 2 ? 2 : 1, model = (m: unknown): SidModel => (m === 6581 ? 6581 : 8580);
  const instruments = list(s.instruments).slice(0, INSTRUMENTS_MAX).map(tidyInstrument);
  const samples = list(s.samples).slice(0, SAMPLES_MAX).map(x => {
    const r = rec(x), pcm = r.pcm instanceof Int8Array ? r.pcm : new Int8Array(0);
    const to = int(r.to, 0, pcm.length, pcm.length), from = int(r.from, 0, to, 0), pcmRate = int(r.pcmRate, 1000, 96_000, 8000);
    return { name: text(r.name, 40), pcm, pcmRate, rate: int(r.rate, 1000, 9000, Math.min(8000, pcmRate)), from, to, loop: int(r.loop, -1, Math.max(-1, to - 1), -1), gain: int(r.gain, 0, 800, 100), dither: r.dither === true };
  });
  const patterns = list(s.patterns).slice(0, PATTERNS_MAX).map(p => {
    const r = rec(p), rows = list(r.rows).slice(0, PATTERN_ROWS_MAX).map(tidyRow);
    if (!rows.length) rows.push(emptyRow());
    return trkWithMoves({ name: text(r.name, 40), rows }, trkTidyMoves(r.moves, rows.length));
  });
  if (!patterns.length) patterns.push(newPattern(64));
  const n = trkChannels({ sids });
  const scenes = list(s.scenes).slice(0, SCENES_MAX).map(x => {
    const r = rec(x), cells = list(r.cells);
    // (the samples' channel is the last, whatever the number of SIDs)
    const cell = (c: unknown): TrkCell | null => { const o = rec(c), p = int(o.pattern, -1, PATTERNS_MAX, -1); return p >= 0 && p < patterns.length ? { pattern: p, transpose: int(o.transpose, -48, 48, 0) } : null; };
    const at = (k: number) => (k === n - 1 ? cells[cells.length - 1] : k < cells.length - 1 ? cells[k] : null);
    return { name: text(r.name, 40), rows: int(r.rows, 1, SCENE_ROWS_MAX, 64), cells: Array.from({ length: n }, (_, k) => cell(at(k))) };
  });
  if (!scenes.length) scenes.push(newScene({ sids }, 64, 'Scene 1'));
  const sp = list(s.speed), a = int(sp[0], SPEED_MIN, SPEED_MAX, 6), models = list(s.models), address2 = int(s.address2, 0, 0xffff, SECOND_SID);
  const beat = int(s.beat, 1, 16, 4);
  return {
    format: TRK_FORMAT, version: TRK_VERSION, title: text(s.title, 32), author: text(s.author, 32), released: text(s.released, 32),
    sids, models: [model(models[0]), model(models[1] ?? models[0])], address2: isSidAddress(address2) ? address2 : SECOND_SID,
    clock: s.clock === 'ntsc' ? 'ntsc' : 'pal', speed: [a, int(sp[1], SPEED_MIN, SPEED_MAX, a)], volume: int(s.volume, 0, 15, 15),
    beat, bar: int(s.bar, beat, 64, beat * 4),
    instruments: instruments.length ? instruments : [newInstrument('Lead')], samples, patterns, scenes, loop: int(s.loop, -1, scenes.length - 1, 0),
  };
}

// ---- the file -------------------------------------------------------------------------------------------------------
const hex = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
/** a row as text: `C-4 01 40F`, and `--- .. ...` with nothing in it */
export const rowText = (r: TrkRow): string => `${noteName(r.note)} ${r.ins ? hex(r.ins, 2) : '..'} ${r.cmd ? hex(r.cmd, 1) + hex(r.arg, 2) : '...'}`;
export function rowOf(t: string): TrkRow {
  const [n = '', i = '', c = ''] = t.trim().split(/\s+/);
  const num = (x: string) => { const v = parseInt(x, 16); return Number.isFinite(v) ? v : 0; };
  return tidyRow({ note: noteOf(n) ?? 0, ins: num(i), cmd: num(c.slice(0, 1)), arg: num(c.slice(1)) });
}
function to64(b: Int8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x2000) s += String.fromCharCode(...new Uint8Array(b.buffer, b.byteOffset + i, Math.min(0x2000, b.length - i)));
  return btoa(s);
}
function from64(v: unknown): Int8Array {
  if (typeof v !== 'string') return new Int8Array(0);
  try { const s = atob(v), b = new Int8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; } catch { return new Int8Array(0); }
}

/** A song as its file's text: JSON, a pattern's rows as they are read in the editor, a sample's bytes in base64. */
export function songText(s: TrkSong): string {
  const file = {
    ...s, version: s.instruments.some(i => i.steps.some(x => x.filter)) ? TRK_VERSION : s.patterns.some(p => p.moves) ? 2 : 1,
    samples: s.samples.map(x => ({ ...x, pcm: to64(x.pcm) })),
    // (the empty rows at a pattern's end are its length alone)
    patterns: s.patterns.map(p => { let n = p.rows.length; while (n && isEmptyRow(p.rows[n - 1])) n--; return { name: p.name, length: p.rows.length, rows: p.rows.slice(0, n).map(rowText), ...(p.moves ? { moves: trkMovesText(p.moves) } : {}) }; }),
  };
  return `${JSON.stringify(file, null, 1)}\n`;
}
/** The song of a file's text. Throws with what is wrong when it is none. */
export function readSong(t: string): TrkSong {
  let v: Record<string, unknown>;
  try { v = rec(JSON.parse(t)); } catch { throw new Error('not a SidTracker song: the file is not JSON'); }
  if (v.format !== TRK_FORMAT) throw new Error('not a SidTracker song');
  if (typeof v.version === 'number' && v.version > TRK_VERSION) throw new Error(`the song is of a newer SidTracker (version ${v.version}): this Mimir reads up to ${TRK_VERSION}`);
  return tidySong({
    ...v,
    // (a song for one SID says a place for the second that nobody picked: $d420 in the older files)
    ...(v.sids === 2 ? {} : { address2: SECOND_SID }),
    samples: list(v.samples).map(x => ({ ...rec(x), pcm: from64(rec(x).pcm) })),
    patterns: list(v.patterns).map(rec).map(p => {
      const rows = list(p.rows).map(r => rowOf(String(r))), n = int(p.length, 1, PATTERN_ROWS_MAX, Math.max(1, rows.length));
      return { name: p.name, rows: Array.from({ length: n }, (_, i) => rows[i] ?? emptyRow()), ...(p.moves ? { moves: trkReadMoves(p.moves) } : {}) };
    }),
  });
}
/** an instrument as a file of its own, and read again */
export const instrumentText = (i: TrkInstrument): string => `${JSON.stringify({ format: `${TRK_FORMAT}-instrument`, version: 1, instrument: i }, null, 1)}\n`;
export function readInstrument(t: string): TrkInstrument {
  let v: Record<string, unknown>;
  try { v = rec(JSON.parse(t)); } catch { throw new Error('not a SidTracker instrument: the file is not JSON'); }
  if (v.format !== `${TRK_FORMAT}-instrument`) throw new Error('not a SidTracker instrument');
  return tidyInstrument(v.instrument);
}
