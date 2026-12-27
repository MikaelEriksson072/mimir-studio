/* What an effect, the command of a row, looks like in SidTracker's piano roll (spec 10.10): its sign, which is drawn from
 * its own value, so that a loud volume is seen to be loud; the value in a few letters; a step of it up or down; and for
 * those that move the pitch the way they take over the lines of the keys. No page here: what is done to the effects is
 * lib/tracker-roll-fx.ts, and what is drawn components/tracker/TrkRollFx.tsx. */
import { CMD, LATE_MAX, NOTE_MAX, SPEED_MAX, SPEED_MIN, trkBpm, trkNoteAt, WAVE, type TrkBend, type TrkHeard, type TrkSong, type TrkSwing } from '@mimir/core';
import { clamp, cutoffHz, wavePath, WAVES } from './tracker-draw';
import { sayNote } from './tracker-roll-view';

// ---- the signs ------------------------------------------------------------------------------------------------------
/** a sign in a square of 16: what is drawn as a line, what is filled, and what is only hinted at */
export interface FxSign { line?: string; fill?: string; faint?: string }
const r1 = (v: number): number => Math.round(v * 10) / 10;
const NOISE = 'M1.5 9L2.8 4.5L4.1 12L5.4 6.5L6.7 13L8 3.5L9.3 11L10.6 5.5L11.9 12.5L13.2 7L14.5 9.5';
/** half waves, as many as there is room for */
function waves(x: number, w: number, half: number, high: number): string {
  let d = `M${x} 8`, up = -1;
  for (let at = 0; at < w - 0.05; at += half, up = -up) d += `q${r1(half / 2)} ${r1(2 * up * high)} ${r1(half)} 0`;
  return d;
}
export function fxSign(cmd: number, arg: number): FxSign {
  const hi = arg >> 4, lo = arg & 15;
  switch (cmd) {
    case CMD.up: return { line: 'M2.5 13L13 3.2M7.4 3H13.3V8.8' };
    case CMD.down: return { line: 'M2.5 3L13 12.8M7.4 13H13.3V7.2' };
    case CMD.glide: return { line: arg ? 'M1.5 12.5H3C9 12.5 7 3.5 13 3.5H14.5' : 'M1.5 12.5H8V3.5H14.5' };
    case CMD.vibrato: return { line: hi && lo ? waves(1.5, 13, hi < 3 ? 13 / 6 : hi < 6 ? 13 / 4 : 13 / 2, 1.4 + lo * 0.27) : 'M1.5 8H14.5' };
    case CMD.ad: return { line: `M1.5 13.5L${r1(1.5 + hi * 0.42)} 2.5L${r1(3 + hi * 0.42 + lo * 0.32)} 9H14.5` };
    case CMD.sr: { const y = r1(13.5 - hi * 0.7); return { line: hi ? `M1.5 ${y}H7L${r1(8 + lo * 0.43)} 13.5` : 'M1.5 13.5H14.5', faint: 'M1.5 13.5H14.5' }; }
    case CMD.wave: return { line: (arg & 0xf0) === WAVE.noise ? NOISE : !(arg & 0xf0) || arg & WAVE.test ? 'M1.5 8H14.5' : wavePath(arg, 0x800, { x: 1.5, y: 3, w: 13, h: 10 }, 1.5) };
    case CMD.pulse: { const w = clamp(arg / 256 * 8.5, 0.8, 7.7), n = r1(w), rest = r1(8.5 - w); return { line: `M1.5 13V3h${n}V13h${rest}V3h${r1(Math.min(w, 4.5))}V13H14.5` }; }
    case CMD.cutoff: { const x = r1(3 + arg / 255 * 9); return { line: `M1.5 5H${r1(x - 1.5)}C${x} 5 ${x} 6 ${r1(x + 2.5)} 13.5`, faint: 'M1.5 13.5H14.5' }; }
    case CMD.filter: {
      const top = r1(9 - hi * 0.42), m = arg & 7;
      if (!m) return { line: 'M1.5 8H14.5' };
      return { line: `M1.5 ${m & 1 ? 9 : 13.5}${m & 1 ? `H4C6.5 9 6.8 ${top} 8 ${top}` : `C6 13.5 6.8 ${top} 8 ${top}`}${m & 4 ? `C9.2 ${top} 9.5 9 12 9H14.5` : `C9.2 ${top} 10 13.5 14.5 13.5`}` };
    }
    case CMD.late: return { faint: 'M1.5 8H2.7M4.2 8H5.4', line: 'M1.5 4.5V11.5', fill: 'M7.5 4.5h7v7h-7z' };
    case CMD.cut: return { fill: 'M1.5 4.5h7v7h-7z', line: 'M11.5 2.5V13.5' };
    case CMD.volume: { const v = Math.min(15, arg) / 15; return { faint: 'M1.5 13.5H14.5V3.5z', fill: v ? `M1.5 13.5H${r1(1.5 + 13 * v)}V${r1(13.5 - 10 * v)}z` : undefined }; }
    case CMD.speed: return { line: 'M3 3.5L7.5 8L3 12.5M8.5 3.5L13 8L8.5 12.5' };
    default: return {};
  }
}

// ---- the values -----------------------------------------------------------------------------------------------------
/** a number of semitones: +2, −0.5 */
export const sayBy = (semis: number): string => { const v = Math.abs(semis) < 0.05 ? 0 : Number(semis.toFixed(1)); return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'; };
/** a pitch between two notes: D4, D4 +30 (hundredths of a semitone) */
export const sayPitch = (note: number): string => { const n = clamp(Math.round(note), 1, NOTE_MAX), c = Math.round((note - n) * 100); return Math.abs(c) < 8 || Math.abs(c) > 99 ? sayNote(n) : `${sayNote(n)} ${c > 0 ? '+' : '−'}${Math.abs(c)}`; };
/** the value beside the sign of a channel's effect, where there is room for it: only what the sign does not tell */
export function fxShort(cmd: number, arg: number, s: TrkSong, ch = 0): string {
  switch (cmd) {
    case CMD.pulse: return `${Math.round(arg / 2.56)} %`;
    case CMD.cutoff: { const hz = cutoffHz(arg << 3, s.models[ch > 2 ? 1 : 0]); return hz < 1000 ? `${Math.round(hz)} Hz` : `${Number((hz / 1000).toFixed(1))} kHz`; }
    case CMD.filter: return [[1, 'low'], [2, 'band'], [4, 'high']].filter(([b]) => arg & (b as number)).map(x => x[1]).join('+') || 'past';
    case CMD.wave: return [...WAVES.filter(w => arg & w.bit).map(w => ({ [WAVE.tri]: 'tri', [WAVE.saw]: 'saw', [WAVE.pulse]: 'pulse', [WAVE.noise]: 'noise' })[w.bit]!), ...(arg & WAVE.ring ? ['ring'] : []), ...(arg & WAVE.sync ? ['sync'] : [])].join('+') || 'silent';
    case CMD.volume: return String(Math.min(15, arg));
    case CMD.speed: return `${Math.round(trkBpm({ ...s, speed: [arg, arg] }))} bpm`;
    case CMD.late: return `+${arg}`;
    case CMD.cut: return arg ? String(arg) : '';
    default: return '';
  }
}
/** what "up" makes more of, said in a word */
export const FX_UP: Readonly<Record<number, readonly [up: string, down: string]>> = {
  [CMD.up]: ['higher', 'lower'], [CMD.down]: ['higher', 'lower'], [CMD.glide]: ['faster', 'slower'], [CMD.vibrato]: ['deeper', 'less deep'], [CMD.ad]: ['a slower attack', 'a faster one'], [CMD.sr]: ['held louder', 'softer'],
  [CMD.wave]: ['another waveform', 'the one before'], [CMD.pulse]: ['wider', 'narrower'], [CMD.cutoff]: ['brighter', 'darker'], [CMD.filter]: ['more resonance', 'less'], [CMD.late]: ['later', 'sooner'],
  [CMD.volume]: ['louder', 'softer'], [CMD.cut]: ['later', 'sooner'], [CMD.speed]: ['faster', 'slower'],
};
/** what the list says of those that are drawn over the notes, in place of what they are in a row (CMD_WORDS) */
export const FX_WORDS: Readonly<Record<number, string>> = { [CMD.up]: 'The pitch rises: drag its end over the notes', [CMD.down]: 'The pitch falls: drag its end over the notes', [CMD.glide]: 'From the note before to this one' };
/** the px the hand goes for a step up or down in the lane: few where there are many steps */
export const fxReach = (cmd: number): number => (cmd === CMD.pulse || cmd === CMD.cutoff || cmd === CMD.glide ? 1.2 : cmd === CMD.wave ? 16 : 8);
/** a value so many steps up (more of what FX_UP says) or down; `big`: an arrow key's step, of a value with many */
export function fxStep(cmd: number, arg: number, by: number, big = false): number {
  const hi = arg >> 4, lo = arg & 15, n = big ? 8 * by : by;
  switch (cmd) {
    case CMD.vibrato: return ((hi || 3) << 4) | clamp((hi ? lo : 0) + by, 1, 15);
    case CMD.ad: case CMD.sr: case CMD.filter: return (clamp(hi + by, 0, 15) << 4) | lo;
    case CMD.wave: { const of = WAVES.map(w => w.bit), i = Math.max(0, of.indexOf(arg & 0xf0)); return of[(((i + by) % of.length) + of.length) % of.length] | (arg & 0x0f); }
    case CMD.pulse: case CMD.cutoff: return clamp(arg + n, 0, 255);
    case CMD.up: case CMD.down: return clamp(arg + n, 1, 255);
    // (0 is at once: faster than the fastest)
    case CMD.glide: return clamp((arg || 256) + n, 1, 256) & 255;
    case CMD.volume: return clamp(arg + by, 0, 15);
    case CMD.late: return clamp(arg + by, 0, LATE_MAX);
    case CMD.cut: return clamp(arg + n, 0, 255);
    case CMD.speed: return clamp(arg - by, SPEED_MIN, SPEED_MAX);
    default: return arg;
  }
}

// ---- the pitch on its way -------------------------------------------------------------------------------------------
/** a line over the keys' lines: rows of the scene, and the note there with a part of one */
export type FxWay = [x: number, note: number][];
type Way = TrkBend['way'];
type Clock = 'pal' | 'ntsc';
const ROUND = 0x10000;
/** the register goes round: what it really holds */
export const inRegister = (f: number): number => ((f % ROUND) + ROUND) % ROUND;
/** The way a slide takes over the lines. It is straight in the register, and so a little bent over the keys; where the
 *  register goes round it is in two pieces. */
export function bendWays(way: Way, clock: Clock): FxWay[] {
  const out: FxWay[] = [];
  let piece: FxWay | null = null, on = 0;
  for (let i = 1; i < way.length; i++) {
    const [t0, f0] = way[i - 1], [t1, f1] = way[i], cuts = [0];
    for (let m = Math.floor(Math.min(f0, f1) / ROUND) + 1; m * ROUND < Math.max(f0, f1); m++) cuts.push((m * ROUND - f0) / (f1 - f0));
    cuts.sort((a, b) => a - b); cuts.push(1);
    for (let j = 1; j < cuts.length; j++) {
      const u0 = cuts[j - 1], u1 = cuts[j], base = Math.floor((f0 + (f1 - f0) * (u0 + u1) / 2) / ROUND) * ROUND, at = (u: number): [number, number] => [t0 + (t1 - t0) * u, trkNoteAt(f0 + (f1 - f0) * u - base, clock)];
      const a = at(u0), b = at(u1), n = clamp(Math.ceil(Math.abs(b[1] - a[1]) / 1.5), 1, 24);
      if (!piece || j > 1 || base !== on) out.push(piece = [a]);
      on = base;
      for (let k = 1; k <= n; k++) piece.push(at(u0 + (u1 - u0) * k / n));
    }
  }
  return out;
}
/** a way as far as to a time, and from there on */
function cutWay(way: Way, t: number): [Way, Way] {
  const i = way.findIndex(w => w[0] >= t);
  if (i < 0) return [way, []];
  if (i === 0) return [[], way];
  const [t0, f0] = way[i - 1], [t1, f1] = way[i], at: [number, number] = [t, t1 > t0 ? f0 + (f1 - f0) * (t - t0) / (t1 - t0) : f1];
  return [[...way.slice(0, i), at], [at, ...way.slice(i)]];
}
const endOf = (b: TrkBend): readonly [number, number] => b.way[b.way.length - 1];
/** The register a note is at in the scene's row `t` (without its vibrato), and how far its slides have come there: that can
 *  be more than the register holds, for it goes round. */
export const pitchAt = (n: Pick<TrkHeard, 'f' | 'bends'>, t: number): number => inRegister(cameTo(n, t));
export function cameTo(n: Pick<TrkHeard, 'f' | 'bends'>, t: number): number {
  let f = n.f;
  for (const { way } of n.bends) {
    if (t <= way[0][0]) break;
    const i = way.findIndex(w => w[0] >= t);
    if (i < 0) { f = way[way.length - 1][1]; continue; }
    const [t0, f0] = way[i - 1], [t1, f1] = way[i];
    return t1 > t0 ? f0 + (f1 - f0) * (t - t0) / (t1 - t0) : f1;
  }
  return f;
}
/** A piece of a note's pitch that is not where the note is drawn: on the way of one of its slides (`bend`), or standing still
 *  where that one came to; `after`: as the note dies away. */
export interface FxLine { way: FxWay; bend: number; still: boolean; after: boolean }
/** semitones: nearer than so to the note the pitch that stands still is the note's own */
const OWN = 0.12;
export function fxLines(n: TrkHeard, clock: Clock): FxLine[] {
  const out: FxLine[] = [];
  n.bends.forEach((b, i) => {
    const [on, off] = cutWay(b.way, n.to), [t, f] = endOf(b), note = trkNoteAt(inRegister(f), clock), next = Math.min(n.to, n.bends[i + 1]?.way[0][0] ?? Infinity);
    for (const [way, after] of [[on, false], [off, true]] as const) if (way.length > 1) for (const w of bendWays(way, clock)) out.push({ way: w, bend: i, still: false, after });
    if (next - t > 1e-6 && Math.abs(note - n.note) > OWN) out.push({ way: [[t, note], [next, note]], bend: i, still: true, after: false });
  });
  return out;
}

/** px from a note's beginning to where nothing of its pitch's way goes through the bar it is drawn as: a glide has come to it
 *  there, or a slide has left it. What is written in the bar is written from there (0: from its beginning, as nothing goes
 *  through it there, or all the way or for too long). */
export function clearOf(n: Pick<TrkHeard, 'at' | 'note' | 'bends'>, clock: Clock, px: number): number {
  const b = n.bends[0], off = (note: number) => Math.abs(note - n.note) > 0.5;
  if (!b || b.way[0][0] > n.at + 0.01) return 0;
  const [way] = bendWays(b.way, clock), i = way ? way.findIndex(p => off(p[1])) : -1;
  if (i < 0) return 0;
  let to = endOf(b)[0];
  if (i > 0) { const [t0, a] = way[i - 1], [t1, z] = way[i]; to = t0 + (t1 - t0) * (0.5 - Math.abs(a - n.note)) / (Math.abs(z - n.note) - Math.abs(a - n.note)); }
  const x = Math.round((to - n.at) * px) + 4;
  return x > 36 ? 0 : x;
}

/** the least a vibrato is drawn high, and each half of a wave wide, px: the true one is often less than can be seen */
const SEEN_HIGH = 2, SEEN_WIDE = 2.5;
export interface FxSwing { d: string; /** its first top, px */ x: number; y: number }
/** A vibrato as it goes round the pitch: as fast as it is, and as deep, or so deep that a step more is seen. `frames`: those
 *  of a row; `y`: the px of a note. */
export function swingWay(n: TrkHeard, s: TrkSwing, clock: Clock, frames: number, px: number, h: number): FxSwing {
  const y = (note: number) => (NOTE_MAX - note + 0.5) * h, end = Math.min(s.to, n.to), first = Math.max(1, s.speed >> 1), f = Math.max(1, pitchAt(n, s.at));
  const depth = s.by * 32 / (f * 0.0594631), deep = (trkNoteAt(f + first * s.by, clock) - trkNoteAt(f, clock)) * h, high = Math.max(deep, SEEN_HIGH + Math.min(15, depth) * 0.45);
  const half = Math.max(SEEN_WIDE, s.speed / frames * px), start = Math.max(SEEN_WIDE / 2, first / frames * px), a = s.at * px, z = end * px, at = (x: number) => y(trkNoteAt(pitchAt(n, x / px), clock));
  let d = `M${r1(a)} ${r1(at(a))}`, up = 1, was = [a, at(a)];
  const to = (x: number, y: number, bent: number) => { const m = (was[0] + x) / 2; d += `C${r1(was[0] + (m - was[0]) * bent)} ${r1(was[1] + (y - was[1]) * (1 - bent))} ${r1(m)} ${r1(y)} ${r1(x)} ${r1(y)}`; was = [x, y]; };
  // (the first swing begins in the middle and is half as long; those after it go from side to side)
  for (let x = a + start; x < z; x += half, up = -up) to(x, at(x) - up * high, x === a + start ? 0.5 : 1);
  return { d: was[0] === a ? d + `L${r1(z)} ${r1(at(z))}` : d, x: a + start, y: at(a) - high };
}
