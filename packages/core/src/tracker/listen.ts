/* What a song and an instrument sound like, in numbers (spec 13.11, SidTracker): for one who writes music and cannot hear
 * it, an AI client over MCP. It is measured on the sound itself: the song is played by the tracker's own player (player.ts)
 * into memory, each voice by itself too, and its level is read there. So a note whose instrument has died away, that the
 * filter shuts out or whose pulse has no width is found silent here though its row has it.
 *
 * Levels are in dB under full scale (0: as loud as a sound file can be; one voice at its loudest is some -15). */
import { trkHeard, trkRowFrames } from './heard';
import { TrkPlayer } from './player';
import { emptyRow, newInstrument, newPattern, newScene, newSong, NOTE_OFF, trkChannels, trkClock, trkFrame, type TrkInstrument, type TrkSong } from './song';
import { RESTART_FRAMES } from './engine';
import type { SidModel } from '../c64/sid-chip';

const RATE = 24_000;
/** under this nothing is heard, and that is what it is given as */
export const TRK_SILENT_DB = -96;
/** a note that never comes over this is as good as silent */
export const TRK_FAINT_DB = -48;
/** the cycle of a frame the player writes the SID's first register in (player.ts) */
const FIRST = 260;

/** the level of a part of a sound: the root of its mean square, what stands still taken out */
function level(x: Float32Array, from: number, to: number): number {
  const a = Math.max(0, Math.floor(from)), b = Math.min(x.length, Math.ceil(to)), n = b - a;
  if (n < 2) return TRK_SILENT_DB;
  let sum = 0, sq = 0;
  for (let i = a; i < b; i++) { sum += x[i]; sq += x[i] * x[i]; }
  const v = sq / n - (sum / n) ** 2;
  return v <= 0 ? TRK_SILENT_DB : Math.max(TRK_SILENT_DB, 10 * Math.log10(v));
}
/** How loud a note gets, in parts of a fiftieth of a second. A voice's first frames can be a click though nothing sounds
 *  after it (the waveform's level as the envelope opens), some 50 ms of it: so it is what the note is at for 60 ms, where
 *  it is long enough for that. `x`: the voice without its lowest part (`clear`), which such a click is. */
function loudest(x: Float32Array, from: number, to: number): number {
  const step = RATE / 50, all: number[] = [];
  for (let t = from; t < to; t += step / 2) all.push(level(x, t, Math.min(to, t + step)));
  all.sort((a, b) => b - a);
  return all[all.length >= 12 ? 5 : 0] ?? TRK_SILENT_DB;
}
/** a sound with what is under 100 Hz weakened, as an ear and a small loudspeaker have it */
function clear(x: Float32Array): Float32Array {
  const y = new Float32Array(x.length), k = Math.exp(-2 * Math.PI * 100 / RATE);
  let v = 0;
  for (let i = 1; i < x.length; i++) y[i] = v = k * (v + x[i] - x[i - 1]);
  return y;
}
const highest = (x: Float32Array): number => { let m = 0; for (const v of x) { const a = Math.abs(v); if (a > m) m = a; } return m <= 0 ? TRK_SILENT_DB : Math.max(TRK_SILENT_DB, 20 * Math.log10(m)); };

/** a note of a channel, as it was measured: the row of the scene it starts in, and the loudest it gets */
export interface TrkNoteHeard { row: number; note: number; ins: number; db: number }
export interface TrkVoiceHeard {
  ch: number;
  /** the notes that begin in the scene, and those of them that are as good as silent */
  notes: number; faint: TrkNoteHeard[];
  /** the voice alone: its level over the scene, and bar by bar */
  db: number; bars: number[];
}
export interface TrkSceneHeard {
  scene: number; seconds: number;
  /** all of it together: its level, its level bar by bar, and its highest peak (over 0: it is cut off) */
  db: number; bars: number[]; peak: number;
  /** the channels that have a pattern in the scene */
  voices: TrkVoiceHeard[];
}

function joined(parts: readonly Float32Array[]): Float32Array {
  const x = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { x.set(p, at); at += p.length; }
  return x;
}
/** a scene alone, played once */
const alone = (song: TrkSong, scene: number): TrkSong => ({ ...song, scenes: [song.scenes[scene]], loop: -1 });
/** the sound of the song from its start, for so many frames, with the channels of `mask` silent */
function sound(song: TrkSong, frames: number, mask: number): Float32Array {
  const p = new TrkPlayer(song, RATE);
  p.setMuted(mask);
  // (a SID that is new comes to rest first: its volume's step is no part of the song)
  p.run(trkClock(song) / 4);
  p.engine.play();
  // (in parts: a SID keeps only so much sound that is not taken)
  const parts: Float32Array[] = [];
  for (let left = frames; left > 0; left -= 25) {
    const s = p.run(Math.min(25, left) * trkFrame(song), 0);
    // (two SIDs: the two sides together)
    parts.push(s.left === s.right ? s.left : s.left.map((v, i) => v + s.right[i]));
  }
  return joined(parts);
}

/** A scene as it sounds when it is played by itself. */
export function trkHearScene(song: TrkSong, scene: number): TrkSceneHeard {
  const s = alone(song, scene), { rows, cells } = s.scenes[0], frames = trkRowFrames(s, 0)[0], total = frames.reduce((a, b) => a + b, 0);
  const each = trkFrame(s) / trkClock(s) * RATE, first = (RESTART_FRAMES * trkFrame(s) + FIRST) / trkClock(s) * RATE;
  // where each row begins in the sound, and the end after the last
  const at: number[] = [first];
  for (const f of frames) at.push(at[at.length - 1] + f * each);
  const place = (row: number) => { const k = Math.max(0, Math.min(rows - 1, Math.floor(row))); return at[k] + (Math.min(rows, row) - k) * (at[k + 1] - at[k]); };
  const bars = (x: Float32Array): number[] => Array.from({ length: Math.ceil(rows / s.bar) }, (_, i) => level(x, at[i * s.bar], at[Math.min(rows, (i + 1) * s.bar)]));
  const all = (1 << trkChannels(s)) - 1, long = total + RESTART_FRAMES + 1, whole = sound(s, long, 0), heard = trkHeard(s, 0);
  const voices = cells.flatMap((c, ch): TrkVoiceHeard[] => {
    if (!c) return [];
    const x = sound(s, long, all & ~(1 << ch)), y = clear(x), notes = heard[ch];
    // (a note is given a frame's time at the least: one that another takes over at once is measured where it was)
    const got = notes.map(n => ({ row: Math.floor(n.at), note: n.note, ins: n.ins, db: loudest(y, place(n.at), Math.max(place(n.to), place(n.at) + each)) }));
    return [{ ch, notes: got.length, faint: got.filter(n => n.db < TRK_FAINT_DB), db: level(x, at[0], at[rows]), bars: bars(x) }];
  });
  return { scene, seconds: total * trkFrame(s) / trkClock(s), db: level(whole, at[0], at[rows]), bars: bars(whole), peak: highest(whole), voices };
}

/** the whole song, played through once: how long each scene is and how loud */
export interface TrkSongHeard { seconds: number; peak: number; scenes: { seconds: number; db: number }[] }
export function trkHearSong(song: TrkSong, most = 600): TrkSongHeard {
  const s = { ...song, loop: -1 }, frames = trkRowFrames(s, s.scenes.length - 1).map(f => f.reduce((a, b) => a + b, 0)), second = trkFrame(s) / trkClock(s);
  const total = Math.min(frames.reduce((a, b) => a + b, 0), Math.floor(most / second)), x = sound(s, total + RESTART_FRAMES + 1, 0);
  let t = RESTART_FRAMES;
  const scenes = frames.map(f => { const from = t; t += f; return { seconds: f * second, db: level(x, from * second * RATE, t * second * RATE) }; });
  return { seconds: frames.reduce((a, b) => a + b, 0) * second, peak: highest(x), scenes };
}

/** an instrument's sound at a moment: the waveform's register, the pitch in semitones (0: C-0, with a part of one), how loud, and how
 *  bright (the frequency its energy lies about, in Hz) */
export interface TrkMoment { ms: number; wave: number; pitch: number; db: number; bright: number }
export interface TrkInstrumentHeard {
  moments: TrkMoment[];
  /** the loudest it gets and when, and when it is as good as silent (null: it is not by the end) */
  peak: number; peakMs: number; silentMs: number | null; seconds: number;
  /** nothing is heard of it, but a click perhaps */
  faint: boolean;
}
/** how bright a part of a sound is: the frequency of a tone that changes as fast */
function brightness(x: Float32Array, from: number, to: number): number {
  const a = Math.max(1, Math.floor(from)), b = Math.min(x.length, Math.ceil(to));
  let mean = 0, sq = 0, dq = 0;
  for (let i = a; i < b; i++) mean += x[i];
  mean /= Math.max(1, b - a);
  for (let i = a; i < b; i++) { sq += (x[i] - mean) ** 2; dq += (x[i] - x[i - 1]) ** 2; }
  return sq <= 1e-12 ? 0 : RATE / Math.PI * Math.asin(Math.min(1, Math.sqrt(dq / sq) / 2));
}
/** the frames an instrument is looked at in: close together at the start, where a sound is made */
const LOOKS = [0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 50, 75, 100, 150, 200, 250, 300, 400, 500];

/** An instrument's note, held for so many ms and let go, as it sounds on a SID. The note is on the second voice: the
 *  first has it too, silent, for an instrument that rings or is synchronised with the voice before it. */
export function trkHearInstrument(ins: TrkInstrument, note: number, hold: number, model: SidModel, clock: 'pal' | 'ntsc' = 'pal', others: readonly TrkInstrument[] = []): TrkInstrumentHeard {
  const base = { ...newSong(), clock, models: [model, model] as [SidModel, SidModel], speed: [4, 4] as [number, number], loop: -1 }, frame = trkFrame(base) / trkClock(base) * 1000;
  const quiet: TrkInstrument = { ...newInstrument(''), sr: 0, steps: [{ frames: 1, wave: 1, pitch: 0, abs: false }] };
  const held = Math.max(1, Math.min(120, Math.round(hold / frame / 4))), a = newPattern(128), b = newPattern(128);
  a.rows[0] = { ...emptyRow(), note, ins: 2 }; b.rows[0] = { ...emptyRow(), note, ins: 1 }; b.rows[held] = { ...emptyRow(), note: NOTE_OFF };
  const song: TrkSong = { ...base, instruments: [ins, quiet, ...others], patterns: [a, b], scenes: [{ ...newScene(base, 128), cells: [{ pattern: 0, transpose: 0 }, { pattern: 1, transpose: 0 }, null, null] }] };
  // the sound, and what the engine writes for the voice in each frame
  const p = new TrkPlayer(song, RATE), each = trkFrame(song), regs: { wave: number; freq: number }[] = [], n = held * 4 + 150;
  p.run(trkClock(song) / 4); p.engine.play();
  const parts: Float32Array[] = [];
  for (let i = 0; i < n + RESTART_FRAMES; i++) { parts.push(p.run(each).left); const r = p.engine.regs[0]; regs.push({ wave: r[11], freq: r[7] | (r[8] << 8) }); }
  const x = joined(parts), one = x.length / parts.length, first = RESTART_FRAMES * one + FIRST / each * one;
  const db = (i: number) => level(x, first + i * one, first + (i + 1) * one);
  const hz = trkClock(song) / 16_777_216, levels = Array.from({ length: n }, (_, i) => db(i));
  let top = 0;
  levels.forEach((v, i) => { if (v > levels[top]) top = i; });
  let end = n;
  while (end > 0 && levels[end - 1] < TRK_FAINT_DB) end--;
  const looks = [...LOOKS.filter(i => i < Math.min(n, end + 1)), ...(held * 4 < end ? [held * 4] : [])];
  const moments = [...new Set(looks)].sort((i, j) => i - j).map((i): TrkMoment => {
    const r = regs[i + RESTART_FRAMES], f = r.freq * hz;
    return { ms: i * frame, wave: r.wave, pitch: f > 0 ? 57 + 12 * Math.log2(f / 440) : 0, db: levels[i], bright: brightness(x, first + i * one, first + (i + 1) * one) };
  });
  return { moments, peak: levels[top], peakMs: top * frame, silentMs: end >= n ? null : end * frame, seconds: n * frame / 1000, faint: loudest(clear(x), first, first + n * one) < TRK_FAINT_DB };
}
