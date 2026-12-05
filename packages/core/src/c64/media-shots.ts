/* Pictures of the C64's screen as a run goes on, for the timeline of loads (spec 10.7, its Screen lane): what was on
 * the screen while the drive or the tape loaded what. MediaLog keeps one a second of the C64's time from the frames
 * AsmC64 draws (VicBeam's, as VICE has them), two pixels a byte; a picture the same as the one before shares its
 * bytes. Past MAX_SHOTS every other one goes and the rest are twice as far apart. */
import { VIC_SCREEN } from './vicscreen';
import { settle } from '../memento';

/** a C64 second (PAL cycles) */
const SECOND = 985_248;
/** the most kept */
export const MAX_SHOTS = 240;

export interface MediaShot {
  /** the C64's cycle its frame was done at, from the run's start (as the timeline's times) */
  at: number;
  width: number;
  height: number;
  /** a C64 colour (0-15) per pixel, row by row, two a byte: the first in the low four bits */
  nibbles: Uint8Array;
}

/** pixels (a colour a byte) two a byte, the first in the low four bits */
export function packScreen(pixels: Uint8Array): Uint8Array {
  const out = new Uint8Array((pixels.length + 1) >> 1);
  for (let i = 0, o = 0; o < out.length; i += 2, o++) out[o] = (pixels[i] & 15) | (((pixels[i + 1] ?? 0) & 15) << 4);
  return out;
}

/** the colour of a picture's pixel `i` (row by row) */
export const shotPixel = (s: MediaShot, i: number): number => (s.nibbles[i >> 1] >> ((i & 1) << 2)) & 15;

const same = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** the pictures a run keeps */
export class MediaShots {
  private shots: MediaShot[] = [];
  /** the time between two (C64 cycles) */
  private every = SECOND;

  get list(): readonly MediaShot[] { return this.shots; }

  /** a frame done at `at` (from the run's start): kept when a second (or `every`) has gone since the last one */
  frame(pixels: Uint8Array, at: number, width: number = VIC_SCREEN.width, height: number = VIC_SCREEN.height): void {
    const last = this.shots[this.shots.length - 1];
    if (last && at - last.at < this.every) return;
    const nibbles = packScreen(pixels);
    // (a picture taken stays as it is: a state kept of the machine does not look into it again, memento.ts)
    this.shots.push(settle({ at, width, height, nibbles: last && last.width === width && same(last.nibbles, nibbles) ? last.nibbles : settle(nibbles) }));
    if (this.shots.length > MAX_SHOTS) { this.shots = this.shots.filter((_, k) => k % 2 === 0); this.every *= 2; }
  }
}
