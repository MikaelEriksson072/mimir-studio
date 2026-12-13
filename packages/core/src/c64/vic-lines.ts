/* What the VIC-II takes of each raster line from the CPU (spec 10.7): the bad lines, on which it fetches the screen's
 * 40 characters and their colours, and the sprites' fetches, each holding BA low so that the 6510 stops at its next
 * read; and how many cycles the CPU waited for it in the line. A whole C64's run (AsmC64) keeps them for the frame the
 * VIC is drawing and the one before, as Sindri's VIC runs them, so that what is shown is what the run did. */
import type { C64 } from '@mimir/sindri';
import type { VicLineGfx } from './vic-line-gfx';

/** a PAL frame: raster lines and cycles a line */
const LINES = 312, CYCLES = 63;
/** the cycles of a line a bad line's BA is low in (11-53) as bits of [cycles 0-31, cycles 32-62] */
const BAD_LO = ~0 << 11, BAD_HI = (1 << (54 - 32)) - 1;

/** What the VIC took of a raster line in a frame (AsmC64.vicLines). */
export interface VicLineUse {
  /** the cycles BA was low in: bit k of `lo` cycle k (0-31), of `hi` cycle 32 + k (32-62) */
  lo: number;
  hi: number;
  /** a bad line: BA low in some of its cycles 11-53, for the character fetches */
  bad: boolean;
  /** the sprites whose fetches are in the line (a bit each): 3-7 in its cycles 0-9, 0-2 in 57-62 */
  sprites: number;
  /** the cycles the CPU waited for the VIC in the line (its reads held while BA was low) */
  waited: number;
  /** from the frame before: stopped, the lines from the raster beam's on are the frame before's */
  before: boolean;
  /** what the VIC showed on the line, as the picture shown with the lines has it (AsmC64.vicLines; null: the VIC that
   *  draws the picture did not draw the line) */
  gfx?: VicLineGfx | null;
}

/** how many cycles of the line BA was low in */
export const baCycles = (u: Pick<VicLineUse, 'lo' | 'hi'>): number => bitCount(u.lo) + bitCount(u.hi & 0x7fffffff);
const bitCount = (v: number): number => { let n = 0; for (let x = v >>> 0; x; x &= x - 1) n++; return n; };

/** the runs of cycles BA was low in, as [first, last] */
export function baRuns(u: Pick<VicLineUse, 'lo' | 'hi'>): [number, number][] {
  const runs: [number, number][] = [];
  for (let c = 0; c < CYCLES; c++) {
    if (!((c < 32 ? u.lo >>> c : u.hi >>> (c - 32)) & 1)) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === c - 1) last[1] = c; else runs.push([c, c]);
  }
  return runs;
}

/** the cycles of BA a bad line's character fetches had (BA low in cycles 11-53 of it) */
export const badCycles = (u: Pick<VicLineUse, 'lo' | 'hi'>): number => bitCount(u.lo & BAD_LO) + bitCount(u.hi & BAD_HI);

/** the lines of a frame: BA of each line as the CPU saw it, the cycles it waited, the sprites on before it */
export class Frame {
  readonly lo = new Int32Array(LINES);
  readonly hi = new Int32Array(LINES);
  readonly waited = new Uint8Array(LINES);
  /** the sprites on at the end of the line before each (Vic.spritesLineBefore) */
  readonly before = new Uint8Array(LINES);
  readonly seen = new Uint8Array(LINES);
  clear(): void { this.seen.fill(0); this.waited.fill(0); }
  copy(): Frame {
    const f = new Frame();
    f.lo.set(this.lo); f.hi.set(this.hi); f.waited.set(this.waited); f.before.set(this.before); f.seen.set(this.seen);
    return f;
  }
  /** what the VIC took of line `L` (null: no instruction ran in it) */
  use(L: number, before: boolean): VicLineUse | null {
    if (!this.seen[L]) return null;
    const lo = this.lo[L], hi = this.hi[L];
    // (sprites 0-2 fetch at the line's end: those on at the start of the next one)
    const next = L + 1 < LINES && this.seen[L + 1] ? this.before[L + 1] : this.before[L];
    return { lo, hi, bad: !!((lo & BAD_LO) | (hi & BAD_HI)), sprites: (this.before[L] & 0xf8) | (next & 0x07), waited: this.waited[L], before };
  }
}

/** a frame's lines as a run backwards' film keeps them (VicLineLog.done), to be shown with its picture (linesOf) */
export type VicLinesKept = Frame;
/** each raster line (0-311) of a frame kept, as VicLineLog.lines gives those of the last frame */
export const linesOf = (f: VicLinesKept): (VicLineUse | null)[] => Array.from({ length: LINES }, (_, L) => f.use(L, false));

/**
 * The lines of the frame the VIC is drawing and of the one before. Before each instruction (`at`): BA as the VIC has it
 * now for the rest of the line (a write to $D011 that brings a bad line or keeps one from coming, a sprite turned on,
 * changes it from the cycle the CPU is at), as Sindri's own wait for BA has it; after the CPU waited (`waited`), the
 * cycles it waited, in the line they began in and the next.
 */
export class VicLineLog {
  private cur = new Frame();
  private last: Frame | null = null;
  private line = -1;

  /** before an instruction (or an interrupt taken), the beam on `vic.line` in its cycle `vic.lineCycle` */
  at(vic: C64['vic']): void {
    const L = vic.line, c = vic.lineCycle, b = vic.baBits(0);
    let f = this.cur;
    if (L !== this.line) {
      // (a new frame: the beam back at the top)
      if (L < this.line) { const old = this.last ?? new Frame(); this.last = f; f = this.cur = old; f.clear(); }
      this.line = L;
      f.seen[L] = 1; f.before[L] = vic.spritesLineBefore; f.lo[L] = b[0]; f.hi[L] = b[1];
      return;
    }
    // (from the cycle the CPU is at on: BA as it is now)
    const mlo = c >= 32 ? 0 : ~0 << c, mhi = c <= 32 ? ~0 : ~0 << (c - 32);
    f.lo[L] = (f.lo[L] & ~mlo) | (b[0] & mlo);
    f.hi[L] = (f.hi[L] & ~mhi) | (b[1] & mhi);
  }

  /** the CPU waited `n` cycles for BA from cycle `cycle` of `line` on */
  waited(line: number, cycle: number, n: number): void {
    const f = this.cur, here = Math.min(n, CYCLES - cycle);
    f.waited[line] = Math.min(CYCLES, f.waited[line] + here);
    // (the rest in the next line, which the beam has not got to yet; past line 311, the next frame's: not kept)
    if (n > here && line < LINES - 1) f.waited[line + 1] = Math.min(CYCLES, f.waited[line + 1] + n - here);
  }

  /**
   * Each raster line (0-311) of a frame: running, of the last one the VIC drew whole (`beamLine` null); stopped, of this
   * one above the beam's line and of the one before from there on (`before` set). Null for a line no instruction ran
   * in (the run began after it).
   */
  lines(beamLine: number | null): (VicLineUse | null)[] {
    const out: (VicLineUse | null)[] = [];
    for (let L = 0; L < LINES; L++) {
      const from = beamLine == null ? this.last : L < beamLine ? this.cur : this.last;
      out.push(from ? from.use(L, beamLine != null && from === this.last) : null);
    }
    return out;
  }

  /** A copy of the lines of the frame the VIC has just drawn whole, the beam now on `vicLine` of the next one: right
   *  after the instruction in which the frame ended no instruction has run in the new frame yet, and its lines are
   *  still the ones being kept (null: none of it was seen). */
  done(vicLine: number): VicLinesKept | null {
    const f = vicLine < this.line ? this.cur : this.last;
    return f ? f.copy() : null;
  }
}
