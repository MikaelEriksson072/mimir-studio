/* SidTracker's metronome (spec 10.10): a click on each beat, a higher one on the first of a bar, put to the sound in the
 * worker (workers/tracker.worker.ts) after the song's is made. It is heard and no more: it is not in the song, nor in a set
 * that is recorded or a file that is exported. Pure. */
import { RESTART_FRAMES, type TrkSong } from '@mimir/core';

/** how the engine stands after a frame. `row`: the one that sounds, counted from where the bars are counted from */
export interface BeatsNow { plays: boolean; ended: boolean; count: number; row: number }

/** the pitch of a click (Hz), on a bar's first beat and on the others, how long it is (s), and how fast it dies away (s) */
const HIGH = 1760, LOW = 1175, LONG = 0.045, FALL = 0.009, RISE = 0.0008;
/** how loud a click is at its full volume */
const LOUD = 0.7;

export class Metronome {
  /** 0 (off) to 1 */
  loud = 0;
  /** the clicks that sound or are to: the samples from the start of the sound that is made next, and whether it is a bar's first */
  private clicks: { at: number; first: boolean }[] = [];
  private count = 0; private over = false;
  constructor(private readonly rate: number) {}

  /** After each frame of the engine, that is heard `at` samples into the sound that is made now. A row has begun when its
   *  frames are counted from the top again (as music is started they are the few before its first row). */
  frame(n: BeatsNow, song: Pick<TrkSong, 'beat' | 'bar'>, at: number): void {
    const begins = n.count >= RESTART_FRAMES && n.count > this.count;
    this.count = n.count;
    if (!n.plays) { this.over = false; return; }
    if (!begins) return;
    // (the song's end is known as its last row is read, before that is heard)
    const over = this.over, r = n.row % song.bar;
    this.over = n.ended;
    if (this.loud > 0 && n.row >= 0 && !(over && n.ended) && r % song.beat === 0) this.clicks.push({ at: Math.max(0, Math.round(at)), first: r === 0 });
  }
  /** the clicks put to the sound that was made */
  mix(s: { left: Float32Array; right: Float32Array }): void {
    const n = s.left.length, long = Math.floor(this.rate * LONG);
    if (!this.clicks.length) return;
    for (const c of this.clicks) {
      const step = 2 * Math.PI * (c.first ? HIGH : LOW) / this.rate, by = LOUD * this.loud * (c.first ? 1 : 0.7);
      for (let i = Math.max(0, c.at); i < n && i < c.at + long; i++) {
        const k = i - c.at, t = k / this.rate, v = by * Math.min(1, t / RISE) * Math.exp(-t / FALL) * Math.sin(step * k);
        s.left[i] += v; if (s.right !== s.left) s.right[i] += v;
      }
      c.at -= n;
    }
    this.clicks = this.clicks.filter(c => c.at + long > 0);
  }
  /** stopped: what was to be heard is not */
  hush(): void { this.clicks = []; }
}
