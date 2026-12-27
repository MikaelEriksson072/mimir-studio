/* What the commands of a voice's rows do to its pitch (spec 10.10): slides, glides and vibrato, worked out a row at a time
 * as the engine does them a frame at a time (engine.ts), for the piano roll to draw. And the other way round: the commands
 * that take the pitch to where a slide is drawn. All of it in the units of the frequency register, where a slide is even:
 * each frame adds as much as the one before it. */
import { CMD, trkClock } from './song';

/** The note a frequency register is, with a part of one: 49 is C-4, 49.5 a quarter tone over it. */
export const trkNoteAt = (f: number, clock: 'pal' | 'ntsc'): number => 58 + 12 * Math.log2(Math.max(1, f) * trkClock({ clock }) / 16_777_216 / 440);
/** and the register of a note, also of one between two of them */
export const trkRegisterAt = (note: number, clock: 'pal' | 'ntsc'): number => Math.max(0, Math.min(0xffff, Math.round(440 * 2 ** ((note - 58) / 12) * 16_777_216 / trkClock({ clock }))));

/** a place where the pitch turns: so many frames on, and how far it has gone since (more than the register holds: it goes
 *  round, as the register does) */
export type TrkTurn = [frames: number, way: number];
/** A voice's pitch as its rows move it. A note is given by its place in the song's table of frequencies (song.ts). */
export class TrkPitch {
  /** the note, how far from it the pitch is, and what goes on: 1 up, 2 down, 3 to the note from above and 4 from below,
   *  so much a frame */
  private at = 0; private slide = 0; private how = 0; private by = 0;
  constructor(private readonly freq: ArrayLike<number>) {}
  /** the register now */
  get f(): number { return (this.freq[this.at] + this.slide) & 0xffff; }
  /** what a frame of vibrato adds at the note, by its depth (0-15) */
  swing(depth: number): number { return (((this.freq[(this.at + 1) & 0x7f] - this.freq[this.at]) & 0xffff) * depth & 0xffff) >> 5; }
  /** a note with an attack of its own */
  note(at: number): void { this.at = at & 0x7f; this.slide = this.how = 0; }
  /** a note that is gone to from the pitch there is (`arg` 0: at once) */
  glide(at: number, arg: number): void {
    const was = this.f, to = this.freq[at & 0x7f];
    this.at = at & 0x7f; this.slide = arg ? (was - to) & 0xffff : 0; this.by = arg << 2;
    this.how = !arg ? 0 : this.slide && to + this.slide > 0xffff ? 4 : 3;
  }
  /** a row begins, with its command: a slide lasts its row, and a glide goes on until it is there */
  row(cmd: number, arg: number): void {
    if (this.how < 3) this.how = 0;
    if (cmd === CMD.up || cmd === CMD.down) { this.how = cmd; this.by = arg << 2; } else if (cmd === CMD.glide && this.how && arg) this.by = arg << 2;
  }
  /** so many frames go by: where the pitch turns in them (none: it stands still) */
  run(frames: number): TrkTurn[] {
    const { how, by, slide } = this, sign = how === 1 || how === 4 ? 1 : -1;
    if (!how || !frames || (how < 3 && !by)) return [];
    if (how < 3) { this.slide = (slide + sign * frames * by) & 0xffff; return [[frames, sign * frames * by]]; }
    // (a glide's last frame goes the rest of the way)
    const way = how === 4 ? 0x10000 - slide : slide, n = Math.max(1, Math.ceil(way / by));
    if (n > frames) { this.slide = slide + sign * frames * by; return [[frames, sign * frames * by]]; }
    this.slide = this.how = 0;
    return !way ? [] : n > 1 ? [[n - 1, sign * (n - 1) * by], [n, sign * way]] : [[n, sign * way]];
  }
}

const SPEED_MOST = 255;
/** The speeds (1-255) a slide has on each of its rows, to go so far up or down (`way`) in them: as straight as it can, and to
 *  within half a step of it at the end. A row that lasts so many frames goes 4 × frames × speed. Where even the slowest is too
 *  fast for so short a way the last rows are left out (0), with `late` the first; and where the fastest is too slow it goes
 *  as far as it comes. */
export function trkSlideSpeeds(way: number, frames: readonly number[], late = false): number[] {
  const far = Math.abs(way), of = frames.map((_, i) => i);
  if (late) of.reverse();
  let sum = frames.reduce((a, b) => a + b, 0);
  while (of.length && 4 * sum - 2 * frames[of[of.length - 1]] > far) sum -= frames[of.pop()!];
  const out = frames.map(() => 0);
  let gone = 0, time = 0;
  for (const i of of.sort((a, b) => a - b)) {
    time += frames[i];
    out[i] = Math.max(1, Math.min(SPEED_MOST, Math.round((far * time / sum - gone) / (4 * frames[i]))));
    gone += 4 * frames[i] * out[i];
  }
  return out;
}
/** And of one that did not go straight: each of its rows has as much of the way as it had. `by`: how much of it is gone after
 *  each of them (one that goes none of it has no speed). */
export function trkShapedSpeeds(way: number, frames: readonly number[], by: readonly number[]): number[] {
  let gone = 0;
  return frames.map((n, i) => {
    const v = by[i] === (by[i - 1] ?? 0) ? 0 : Math.max(1, Math.min(SPEED_MOST, Math.round((Math.abs(way) * by[i] - gone) / 4 / n)));
    gone += 4 * n * v;
    return v;
  });
}
/** The speed (0-255) of a glide that goes so far in as near so many frames as can be; none at all: at once. */
export function trkGlideSpeed(way: number, frames: number): number {
  if (frames < 0.5 || !way) return 0;
  const x = Math.abs(way) / 4 / frames, off = (v: number): number => Math.abs(Math.ceil(Math.abs(way) / 4 / v) - frames);
  return [Math.floor(x), Math.ceil(x)].map(v => Math.max(1, Math.min(SPEED_MOST, v))).reduce((a, b) => (off(b) < off(a) ? b : a));
}
