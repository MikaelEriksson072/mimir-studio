/* What is heard of a song's channels (spec 10.10), worked out from their rows as the engine reads them (engine.ts), for
 * the piano roll: a scene's notes where they sound, with the pitch and the instrument that are heard, in every round of a
 * pattern that is shorter than the scene, a note that sounds on from the scene before, and what a cut and a late start
 * make of it; and where the commands take its pitch (pitch.ts). And what the roll's edits (roll.ts) have to know of the
 * places their pattern is played in. */
import { CMD, LATE_MAX, NOTE_MAX, NOTE_OFF, PATTERN_ROWS_MAX, samplePeriod, trkClock, trkFrame, trkFrequencies, type TrkInstrument, type TrkRow, type TrkSong } from './song';
import { RESTART_FRAMES } from './engine';
import { TrkPitch } from './pitch';
import type { TrkRollIn } from './roll';

/** a slide or a glide on its way, as it is heard */
export interface TrkBend {
  /** its command: 1 up, 2 down, 3 to the note. Rows that slide the same way one after another are one, also over a row
   *  between them that has another command, but not over the pattern's beginning, as it goes round */
  cmd: number;
  /** the rows of the pattern that its first and its last command stand on (-1: they are in the scene before), and the round */
  row: number; last: number; round: number;
  /** where it goes, straight from each place to the next: rows of the scene with a part of one, and the frequency register.
   *  That goes round: what is more than it holds, or less than nothing, is so much from its other end, and the next slide of
   *  the note goes on from there */
  way: readonly (readonly [at: number, f: number])[];
}
/** a stretch of vibrato that a command gives: from its row (-1: it is another note's or in the scene before, and goes on
 *  here), so many frames each way (the first time half as many), and what a frame of it adds to the register */
export interface TrkSwing { row: number; round: number; at: number; to: number; speed: number; by: number }
/** a note as it is heard in a scene */
export interface TrkHeard {
  /** where it starts and ends, in rows of the scene with a part of one */
  at: number; to: number;
  /** the pitch that is heard, with the semitones its cell is moved, and the instrument that sounds (or the sample) */
  note: number; ins: number;
  /** the row of its pattern it begins on, and the round of the pattern that is (0: the first) */
  row: number; round: number;
  /** it goes on from the one before it, with no attack of its own */
  tied: boolean;
  /** the scene before this one that it began in (-1: it begins here) */
  from: number;
  /** nothing in the scene ends it */
  on: boolean;
  /** the frequency register it begins with here, before what its instrument does with the pitch (a sample has none), and how
   *  the commands of its rows move that: also as it dies away, up to the next note */
  f: number; bends: readonly TrkBend[]; swings: readonly TrkSwing[];
}

/** a slide and a vibrato as they are played, in frames, and the scene they are in */
type Bend = Omit<TrkBend, 'way'> & { scene: number; way: [number, number][] };
type Swing = TrkSwing & { scene: number };
const endOf = (b: Bend): number => b.way[b.way.length - 1][1];
/** a note as it is played, in frames from the song's start; `end`: when what is played of it is over by itself (a sample) */
interface Sound { at: number; to: number; end: number; note: number; ins: number; row: number; round: number; tied: boolean; scene: number; pattern: number; f: number; bends: Bend[]; swings: Swing[] }
type Place = Pick<Sound, 'row' | 'round' | 'scene' | 'pattern' | 'to'>;
const STILL: Pick<TrkRow, 'cmd' | 'arg'> = { cmd: 0, arg: 0 };

/** How long a sample is heard at a note, ms (one that goes round never ends). A high note is no shorter than the player can
 *  make it. */
export function trkSampleMs(song: TrkSong, sample: number, note: number): number {
  const s = song.samples[sample - 1];
  return !s ? 0 : s.loop >= 0 ? Infinity : 1000 * (s.to - s.from) * s.rate / s.pcmRate * samplePeriod(s.rate, note, trkClock(song)) / trkClock(song);
}
/** the rows that is, when a row has so many frames */
export const trkSampleRows = (song: TrkSong, sample: number, note: number, frames: number): number => trkSampleMs(song, sample, note) / 1000 * trkClock(song) / trkFrame(song) / frames;

/** the frames each row of the scenes lasts, up to one of them, in a song that is played from its start */
export function trkRowFrames(song: TrkSong, upTo: number): number[][] {
  const sets = song.patterns.map(p => p.rows.some(r => r.cmd === CMD.speed));
  let speed: readonly number[] = song.speed, parity = 0;
  return song.scenes.slice(0, upTo + 1).map(s => {
    const by = s.cells.flatMap(c => (c && sets[c.pattern] ? [song.patterns[c.pattern].rows] : []));
    return Array.from({ length: s.rows }, (_, k) => {
      for (const rows of by) { const r = rows[k % rows.length]; if (r.cmd === CMD.speed) speed = [r.arg, r.arg]; }
      const n = speed[parity];
      parity ^= 1;
      return n;
    });
  });
}

/** a channel, played row by row */
class Channel {
  readonly all: Sound[] = [];
  /** the note that sounds */
  now: Sound | null = null;
  private cut = Infinity; private pick = 1; private cur = 1;
  private readonly samples: boolean;
  /** the note that was the last to begin, and the slide and the vibrato it is in */
  private last: Sound | null = null; private bend: Bend | null = null; private swing: Swing | null = null;
  /** `pitch`: where its pitch goes is wanted too */
  constructor(private readonly song: TrkSong, private readonly ch: number, private readonly pitch?: TrkPitch) { this.samples = ch === song.sids * 3; }

  /** the instrument of the note that sounds, or of the next one that names none (in the samples' channel the sample) */
  get has(): number { return this.now?.ins ?? (this.samples ? this.cur : this.pick); }
  private close(t: number): void { if (this.now) { this.now.to = Math.min(t, this.now.end); this.now = null; } }
  /** the time goes on to `t`: a cut that came before it has ended the note */
  run(t: number): void { if (this.cut <= t) { this.close(this.cut); this.cut = Infinity; } if (this.now && this.now.end <= t) this.close(t); }
  /** a scene, its rows' frames, from frame `t` on */
  scene(q: number, frames: readonly number[], t: number): void {
    const cell = this.song.scenes[q].cells[this.ch], rows = cell && this.song.patterns[cell.pattern].rows;
    this.bend = null;
    if (!cell || !rows) { this.run(t); this.close(t); return; }
    for (let k = 0; k < frames.length; t += frames[k++]) {
      const row = k % rows.length, r = rows[row], place = { row, round: Math.floor(k / rows.length), scene: q, pattern: cell.pattern, to: Infinity };
      if (this.samples) this.hit(r, t, place); else { const at = this.read(r, t, frames[k], cell.transpose, place); this.goes(r, at, t + frames[k] - at, place); }
      if (r.cmd === CMD.cut) { if (r.arg) this.cut = t + r.arg; else this.close(t); }
    }
  }
  private start(s: Omit<Sound, 'f' | 'bends' | 'swings'>, glide = -1): void {
    const { pitch: p, swing: w } = this, n = { ...s, f: 0, bends: [], swings: [] } as Sound;
    this.all.push(this.now = this.last = n); this.bend = this.swing = null;
    if (!p || this.samples) return;
    // (a glide goes on with the vibrato there is, and starts from the pitch there is)
    if (w) w.to = n.at;
    if (glide < 0) p.note(n.note - 1); else { p.glide(n.note - 1, glide); if (w) n.swings.push(this.swing = { ...w, row: -1, at: n.at, to: Infinity, scene: n.scene }); }
    n.f = p.f;
  }
  /** the pitch goes on for so many frames from `t`, with the command of a row */
  private goes({ cmd, arg }: Pick<TrkRow, 'cmd' | 'arg'>, t: number, frames: number, { row, round, scene }: Place): void {
    const p = this.pitch, s = this.last;
    if (!p) return;
    const how = cmd === CMD.up || cmd === CMD.down ? cmd : CMD.glide;
    p.row(cmd, arg);
    const turns = p.run(frames);
    if (!s) return;
    if (cmd === CMD.vibrato) {
      if (this.swing) this.swing.to = t;
      this.swing = null;
      if (arg >> 4 && arg & 15) s.swings.push(this.swing = { row, round, scene, at: t, to: Infinity, speed: arg >> 4, by: p.swing(arg & 15) });
    }
    if (!turns.length) { if (!cmd || !row) this.bend = null; return; }
    let b = this.bend;
    const f = s.bends.length ? endOf(s.bends[s.bends.length - 1]) : s.f;
    if (b?.cmd !== how || (how !== CMD.glide && !row)) { const at = cmd === how ? row : -1; s.bends.push(this.bend = b = { cmd: how, row: at, last: at, round, scene, way: [[t, f]] }); } else if (cmd === how && round === b.round) b.last = row;
    const [was, from] = b.way[b.way.length - 1];
    if (was < t) b.way.push([t, from]);
    for (const [n, way] of turns) b.way.push([t + n, from + way]);
  }
  private hit(r: TrkRow, t: number, place: Place): void {
    this.run(t);
    if (r.note === NOTE_OFF) this.close(t);
    if (!r.note || r.note > NOTE_MAX) return;
    if (r.ins) this.cur = r.ins;
    if (!this.song.samples[this.cur - 1]) return;
    this.close(t); this.cut = Infinity;
    this.start({ ...place, at: t, end: t + trkSampleRows(this.song, this.cur, r.note, 1), note: r.note, ins: this.cur, tied: false });
  }
  /** a row of a voice: the frame its note starts in, or its first one */
  private read(r: TrkRow, t: number, frames: number, moved: number, place: Place): number {
    const { instruments } = this.song;
    if (!r.note || r.note > NOTE_MAX) { this.run(t); if (r.ins) this.pick = r.ins; if (r.note === NOTE_OFF) this.close(t); return t; }
    // (the gate is let go two frames before a note, and no note starts later than two frames before the next row)
    const at = t + (r.cmd === CMD.late && r.arg ? Math.min(LATE_MAX, r.arg, frames - RESTART_FRAMES) : 0), s = { ...place, at, end: Infinity, note: ((r.note - 1 + moved) & 0x7f) + 1 };
    if (at > t) this.goes(STILL, t, at - t, place);
    this.run(at - RESTART_FRAMES);
    if (r.ins) this.pick = r.ins;
    if (r.cmd === CMD.glide && this.now) {
      this.run(at);
      const on = this.now;
      if (on) on.to = at;
      this.start({ ...s, ins: this.cur, tied: true }, r.arg);
      if (!on) this.close(at);
      return at;
    }
    const legato = (instruments[this.pick - 1] ?? instruments[0]).restart === 'legato';
    // (one that a cut ends in the very frame another begins legato is not heard to end)
    if (legato) this.run(at - 1);
    const tied = legato && !!this.now;
    this.close(at); this.cut = Infinity;
    if (this.pick > instruments.length) this.pick = 1;
    this.cur = this.pick;
    this.start({ ...s, ins: this.cur, tied });
    return at;
  }
}

/** Every channel's notes in a scene as they are heard, in the order they are played, when the song comes to it from its
 *  start. One that a cut ends at once is there too, as long as nothing. */
export function trkHeard(song: TrkSong, scene: number): TrkHeard[][] {
  if (!song.scenes[scene]) return [];
  const frames = trkRowFrames(song, scene), starts: number[] = [0];
  for (const f of frames) starts.push(starts[starts.length - 1] + f.reduce((a, b) => a + b, 0));
  const from = starts[scene], to = starts[scene + 1], line: number[] = [];
  let t = from;
  for (const f of frames[scene]) { line.push(t); t += f; }
  // a frame's place among the rows
  const place = (x: number): number => {
    if (x <= from) return 0;
    if (x >= to) return line.length;
    let k = Math.min(line.length - 1, Math.floor((x - from) / (to - from) * line.length));
    while (line[k] > x) k--;
    while (k + 1 < line.length && line[k + 1] <= x) k++;
    return k + (x - line[k]) / frames[scene][k];
  };
  const freq = trkFrequencies(song.clock);
  return song.scenes[scene].cells.map((_, ch) => {
    const c = new Channel(song, ch, new TrkPitch(freq));
    for (let q = 0; q <= scene; q++) c.scene(q, frames[q], starts[q]);
    c.run(to);
    return c.all.filter(s => s.scene === scene || Math.min(s.to, s.end) > from).map(s => {
      const here = s.scene === scene, bends = s.bends.filter(b => b.scene === scene), was = s.bends[s.bends.length - bends.length - 1], came = was ? endOf(was) : s.f, begins = came & 0xffff;
      return {
        at: place(s.at), to: place(Math.max(s.at, Math.min(s.to, s.end))), note: s.note, ins: s.ins, row: here ? s.row : -1, round: here ? s.round : 0, tied: s.tied, from: here ? -1 : s.scene, on: Math.min(s.to, s.end) > to,
        f: begins, bends: bends.map(({ cmd, row, last, round, way }) => ({ cmd, row, last, round, way: way.map(([t, f]) => [place(t), f - came + begins] as const) })),
        swings: s.swings.filter(w => w.to > from && w.at < to).map(({ row, round, at, to: end, speed, by, scene: q }) => ({ ...(q === scene ? { row, round } : { row: -1, round: 0 }), at: place(at), to: place(end), speed, by })),
      };
    });
  });
}

/** The note that sounds on into a scene from what is played before it: the scenes before it, or as the song goes round its
 *  last ones (null: none does). */
export function trkRingsInto(song: TrkSong, scene: number, ch: number): { note: number; ins: number; from: number } | null {
  const frames = trkRowFrames(song, song.scenes.length - 1), c = new Channel(song, ch);
  let t = 0;
  const play = (from: number, to: number): void => { for (let q = from; q < to; q++) { c.scene(q, frames[q], t); t += frames[q].reduce((a, b) => a + b, 0); c.run(t); } };
  play(0, scene);
  if (!c.now && song.loop >= 0 && scene >= song.loop) { play(scene, song.scenes.length); play(song.loop, scene); }
  return c.now && { note: c.now.note, ins: c.now.ins, from: c.now.scene };
}

/** Whether a note of what is played before a pattern sounds on into it anywhere: another pattern's, or its own where a
 *  scene breaks it off (that of its own last note, as it goes round, is roll.ts's to know). A sample that is over by
 *  itself is not counted. */
export function trkRingsIn(song: TrkSong, pattern: number): boolean {
  const frames = trkRowFrames(song, song.scenes.length - 1), { scenes, patterns } = song;
  for (let ch = 0; ch <= song.sids * 3; ch++) {
    if (!scenes.some(s => s.cells[ch]?.pattern === pattern)) continue;
    const c = new Channel(song, ch), into = (q: number): boolean => scenes[q].cells[ch]?.pattern === pattern && !!c.now && c.now.end === Infinity && (c.now.pattern !== pattern || scenes[c.now.scene].rows % patterns[pattern].rows.length > 0);
    let t = 0, end = Infinity;
    // (as the song goes round once more too, for as long as a note from its end sounds)
    for (let q = 0; q < scenes.length || (q = song.loop) >= 0; q++) {
      if (into(q)) return true;
      if (t >= end && !(c.now && c.now.at < end)) break;
      c.scene(q, frames[q], t); t += frames[q].reduce((a, b) => a + b, 0); c.run(t);
      if (q === scenes.length - 1) { if (end < Infinity) break; end = t; }
    }
  }
  return false;
}

/** The instrument a voice has as a scene begins, when the song is played from its start (in the samples' channel the sample). */
function hadBefore(song: TrkSong, scene: number, ch: number, frames: readonly number[][]): number {
  const c = new Channel(song, ch);
  let t = 0;
  for (let q = 0; q < scene; q++) { c.scene(q, frames[q], t); t += frames[q].reduce((a, b) => a + b, 0); c.run(t); }
  return c.has;
}

/** What the roll's edits have to know of the pattern a scene has for a channel (or is to have: none is there yet). */
export function trkRollIn(song: TrkSong, scene: number, ch: number): TrkRollIn {
  const { instruments, scenes, patterns } = song, cell = scenes[scene]?.cells[ch] ?? null, played = scenes[scene]?.rows ?? 1, samples = ch === song.sids * 3;
  const n = cell ? patterns[cell.pattern].rows.length : Math.min(PATTERN_ROWS_MAX, played), line = trkRowFrames(song, scenes.length - 1), here = line[scene]?.slice(0, n) ?? [6];
  const of = (f: (i: TrkInstrument) => boolean): ReadonlySet<number> => new Set(instruments.flatMap((i, k) => (f(i) ? [k + 1] : [])));
  // the frames of the row the pattern ends with, or that a scene breaks it off at: the fewest there are anywhere
  let last = here[here.length - 1];
  scenes.forEach((s, q) => s.cells.forEach((c, k) => {
    if (!(cell ? c?.pattern === cell.pattern : q === scene && k === ch)) return;
    for (let r = n - 1; r < s.rows; r += n) last = Math.min(last, line[q][r]);
    if (s.rows < n) last = Math.min(last, line[q][s.rows - 1]);
  }));
  const frames = here.reduce((a, b) => a + b, 0) / here.length;
  return {
    samples, frames, last, each: here.some(x => x !== here[0]) ? here : undefined, played, transpose: samples ? 0 : cell?.transpose ?? 0, rings: !!cell && trkRingsIn(song, cell.pattern), before: scene ? hadBefore(song, scene, ch, line) : undefined,
    lasts: samples ? (sample, note) => trkSampleRows(song, sample, note, frames) : undefined,
    legato: of(i => i.restart === 'legato'), own: of(i => i.filter.use === 'own'), off: of(i => i.filter.use === 'off'), freq: trkFrequencies(song.clock),
  };
}
