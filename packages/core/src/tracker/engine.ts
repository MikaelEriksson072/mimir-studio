/* SidTracker's engine (spec 10.10): a song (song.ts) played a frame at a time, as the SIDs' registers after each frame.
 * It is the measure of the 6510 player that is put in a .sid (player-6510.ts): the two leave the same registers after
 * every frame, and a test holds them to it. So everything here is done as a 6510 does it: 16-bit numbers that go
 * round, curves as a value and what is added to it each frame.
 *
 * What a frame does, in this order:
 *  1. each filter curve goes on a frame
 *  2. each voice in turn: its curves, step, cut, vibrato and slide go on a frame; two frames before a row the row
 *     is read and, when it has a note, the gate is let go (the envelope's restart); at the row it starts. A late note has
 *     both so many frames later, and starts two frames before the next row at the latest, as that one is read then. Last
 *     its pattern's movements (moves.ts) are what they are at the place it is in, but for a note played by hand, which is
 *     bent by the hand alone
 *  3. the samples' channel in the same way
 *  4. the registers are put together, and the frames left of the row are counted down
 *
 * The song can be changed as it plays (setSong): the notes that sound go on where they are in the instrument's new
 * curves and steps, and one that is taken away, or ends before where the song is now, is let go. Beside the song's own
 * order it plays live: any pattern of the grid on any channel, started when the bar comes round, notes played by hand
 * over it, the last rows held in a loop, a filter swept by hand, the pitch, the pulse width and more turned by the wheels
 * and knobs of a MIDI device (TrkTurned). What the hand turns is over what the pattern has moved, one thing at a time, and
 * is told to the one who writes it in the song (`turning`, moves-record.ts). And a scene that goes round can do so with a part of its
 * rows (a span): each round of it sounds the same, so a note that is on at its end is let go there, and the instruments,
 * the speed and the volume are those that the scene has where the part begins.
 */
import { ROW_PARTS, TRK_MOVE_ENDS, trkMoveAt, trkMoveResonance, trkMoveValue, type TrkMove, type TrkMoveKind, type TrkMoves } from './moves';
import { CMD, LATE_MAX, NOTE_MAX, NOTE_NONE, NOTE_OFF, trkBends, trkFrequencies, trkShared, trkSpanIn, trkStepFilter, type TrkCell, type TrkCurve, type TrkInstrument, type TrkRow, type TrkSong, type TrkSpan, type TrkStep } from './song';

/** the frames before a row its notes are read, and the gate let go for a new one */
export const RESTART_FRAMES = 2;
const NO_ROW: TrkRow = { note: 0, ins: 0, cmd: 0, arg: 0 };
const OFF_ROW: TrkRow = { note: NOTE_OFF, ins: 0, cmd: 0, arg: 0 };
/** what is left of a row whose note is not played: a command that is for more than its own voice */
const shared = (r: TrkRow): TrkRow => (trkShared(r.cmd) ? { note: 0, ins: 0, cmd: r.cmd, arg: r.arg } : NO_ROW);
/** a row that is come to from another place than the one before it: what sounds there is let go, if no note begins */
const letGoAt = (r: TrkRow): TrkRow => (r.note ? r : { ...r, note: NOTE_OFF });
/** the place a thing of a list has in the list as it is now: another one when it was moved, the same when it was changed */
const placeNow = <T>(was: readonly T[], now: readonly T[], i: number): number => { const k = now[i] === was[i] ? i : now.indexOf(was[i]); return k < 0 ? i : k; };
/** The number a pattern of the song before has now (-1: it is gone); `digi`: for the samples' channel. */
export function patternNow(was: TrkSong, now: TrkSong, k: number, digi: boolean): number {
  const { patterns, scenes } = now;
  if (patterns[k] === was.patterns[k]) return k;
  // (its rows can be new too, it was the same as another one, or the voices and the samples have one each now: the
  // scenes that had it say which it is)
  if (scenes.length === was.scenes.length) for (let i = 0; i < scenes.length; i++) {
    const ch = was.scenes[i].cells.findIndex((c, n, all) => c?.pattern === k && (n === all.length - 1) === digi);
    if (ch >= 0) return scenes[i].cells[digi ? scenes[i].cells.length - 1 : ch]?.pattern ?? -1;
  }
  const at = patterns.indexOf(was.patterns[k]);
  if (at >= 0) return at;
  return k < patterns.length && !was.patterns.includes(patterns[k]) ? k : -1;
}

/** a row of a channel's pattern, as it is read */
interface Slot { cell: TrkCell; row: number }
/** the rows that can be held in a loop */
const PAST = 64;
/** the first of the voices' pitch curves among the curves, and how many curves there are */
const BEND = 8, CURVES = 14;

/** where a channel is: the pattern it plays and the row of it */
export interface TrkPlace { pattern: number; row: number }
/** A row as it was played, for a take: the pattern's cell it came from (null: none), its row, and what was played.
 *  `quiet`: the channel was muted; `odd`: the row has the second of the song's two speeds. */
export interface TrkTaken {
  cell: TrkCell | null; row: number; played: TrkRow; quiet?: boolean; odd?: boolean; /** the row within the bar, from 0 */ at?: number;
  /** what was moved in it: a pattern's movements as they were then, and the row of theirs that it is */
  moved?: { of: TrkMoves; row: number };
}
/** the filter as it is held by hand, over what the song does with it; `voices`: which go through it, a bit each */
export interface TrkSweep { cutoff: number; resonance: number; mode: number; voices: number }
/** What is turned by hand, from where the song has it: 0 is as the song has it. No part of the song until it is written
 *  there as movements, and the 6510 player has none of it. */
export interface TrkTurned {
  /** semitones up or down; those a vibrato goes each way; and the pulse width, -4095 to 4095 */
  bend: number; vibrato: number; pulse: number;
  /** The voices that this is for, a bit each, whatever sounds on them. A note played by hand has it on any voice. */
  who: number;
  /** the filter's cutoff, -2047 to 2047, and its resonance, -15 to 15 */
  cutoff: number; resonance: number;
  /** What the filter lets through while it is turned where the song uses none, and the voices that go through it then, a bit
   *  each. It is wide open when nothing is turned, so that it is not heard coming. */
  mode: number; voices: number;
}
export const NOT_TURNED: Readonly<TrkTurned> = { bend: 0, vibrato: 0, pulse: 0, who: 0, cutoff: 0, resonance: 0, mode: 1, voices: 63 };
/** what a movement has in a frame: its value, and beside it what the filter's have */
export interface TrkTurnedTo { v: number; r?: number; mode?: number; voices?: number }
/** What the hand turned in a frame of a voice's pattern, to be written there: from `t` up to `to` (parts of a row; with no
 *  pattern, -1, from the row's beginning). `off`: the pattern's own movement of it was not heard there: under a note played
 *  by hand, which has none (`off` is the voice itself), or as the filter is written in the pattern of the voice `off`.
 *  `mine`: the note that is turned is one played by hand; `over`: the pattern has a movement of its own there. */
export interface TrkTurning extends TrkTurnedTo { ch: number; pattern: number; kind: TrkMoveKind; t: number; to: number; off?: number; mine?: true; over?: true }
/** what can be turned from where the song has it, each a movement by the same name */
const TURNABLE = ['bend', 'vibrato', 'pulse', 'cutoff', 'resonance'] as const;
/** The frames a wheel has to be in its middle until it has let go: on its way from one side to the other it is there for a
 *  moment too, and what the pattern has moved is not to be heard for that long. */
const AT_REST = 5;
/** the frames after which nothing is heard of a note that was let go, by its release (of the faster NTSC, a few more than PAL's) */
const DIES: readonly number[] = [1, 2, 3, 5, 7, 10, 12, 15, 18, 44, 88, 141, 176, 527, 878, 1405];
/** the swing of a vibrato that is moved, six times a second, in quarters of how far it goes */
export const TRK_SWING: Readonly<Record<'pal' | 'ntsc', readonly number[]>> = { pal: [0, 3, 4, 3, 0, -3, -4, -3], ntsc: [0, 2, 4, 4, 2, 0, -2, -4, -4, -2] };
/** so many quarters of a depth, as a 6510 shifts it */
const quarters = (depth: number, n: number): number => { const q = Math.abs(n), v = q > 3 ? depth : (q & 2 ? depth >> 1 : 0) + (q & 1 ? depth >> 2 : 0); return n < 0 ? -v : v; };
/** the pulse width by hand is not brought nearer to 0 or 4095 than this, where next to nothing is heard */
export const THIN = 0xa0;
/** a way a register can go, no further than `lo` and `hi`, or than where it is already */
const within = (at: number, by: number, lo: number, hi: number): number => Math.max(Math.min(at, lo), Math.min(Math.max(at, hi), at + by));
export type TrkMode = 'stop' | 'song' | 'live';

export class TrkEngine {
  /** the registers of each SID after the last frame ($d400-$d418) */
  readonly regs: [Uint8Array, Uint8Array] = [new Uint8Array(25), new Uint8Array(25)];
  /** the voices whose gate is to be let go and set again within the frame (a note played by hand with no frames to
   *  spare), a bit each; put back by the one who writes the registers */
  retrigger = 0;
  mode: TrkMode = 'stop';
  /** the song's place: the scene and the row of it that is read next */
  scene = 0; row = 0;
  /** the scene goes round instead of on to the next one */
  loopScene = false;
  /** the song came to its end */
  ended = false;
  /** rows since the start, and frames left of the row that sounds */
  clock = 0; count = RESTART_FRAMES;
  /** the clock as the scene was come to: the rows read since then are its own */
  private came = 0;
  /** the rows of the scene that go round while it does (null: all of them) */
  private part: TrkSpan | null = null;
  /** the scene's rows that were read last, and before that (-1: none was) */
  private went: [number, number] = [-1, -1];
  /** The row read next is come to from another place than the one before it, the end of the part above all: so many rows on
   *  from the one that would have come (null: that one comes). `turned`: the row read last was such a one */
  private turn: number | null = null; private turned = false;
  /** the times that was so, and the row of the scene that would have come the last time */
  round = 0; private instead = 0;
  /** a row has set the speed */
  private sped = false;
  /** the clips start as the clock comes to a multiple of this many rows */
  quantize = 16;
  /** live: a scene that was started goes on to the next one after its rows */
  follow = false;
  /** semitones all notes are moved, by hand */
  transpose = 0;
  sweep: TrkSweep | null = null;
  knobs: Readonly<TrkTurned> = NOT_TURNED;
  /** what the hand turns, a frame at a time, when it is to be written; and the voice whose pattern has the filter then */
  turning: TrkTurning[] | null = null; filterTo = 0;
  /** channels that are not heard, a bit each (their sound is taken out by the player: this is for a take) */
  muted = 0;
  /** the sample that plays: which (-1: none), its cycles between two samples' note, and a number that is new for each start */
  digi = { sample: -1, note: 49, serial: 0 };
  /** what is played, a row at a time, when a take is made */
  take: TrkTaken[][] | null = null;

  private s: TrkSong;
  private freq: Uint16Array;
  private nv: number;
  private speed: [number, number] = [6, 6];
  private parity = 0;
  private volume = 15;
  // the voices
  private readonly cur = new Uint8Array(6).fill(1);
  /** the instrument the next note has (a row can name one with no note: the note that sounds keeps its own) */
  private readonly pick = new Uint8Array(6).fill(1);
  private readonly base = new Uint8Array(6);
  private readonly gate = new Uint8Array(6);
  private readonly first = new Uint8Array(6);
  private readonly ad = new Uint8Array(6);
  private readonly sr = new Uint8Array(6);
  /** the envelope is a command's, not the instrument's (1: attack and decay, 2: sustain and release, 4: emptied) */
  private readonly adsrSet = new Uint8Array(6);
  private readonly step = new Uint8Array(6);
  private readonly stepLeft = new Uint8Array(6);
  private readonly wave = new Uint8Array(6);
  private readonly pitch = new Int8Array(6);
  private readonly abs = new Uint8Array(6);
  private readonly forced = new Uint8Array(6);
  private readonly slide = new Uint16Array(6);
  private readonly slideHow = new Uint8Array(6);
  private readonly slideBy = new Uint16Array(6);
  private readonly vibBy = new Uint16Array(6);
  private readonly vib = new Uint16Array(6);
  private readonly vibSpeed = new Uint8Array(6);
  private readonly vibLeft = new Uint8Array(6);
  private readonly vibDown = new Uint8Array(6);
  private readonly vibWait = new Uint8Array(6);
  /** the vibrato is a command's, not the instrument's */
  private readonly vibSet = new Uint8Array(6);
  private readonly cut = new Uint8Array(6);
  /** what the instrument's fine tuning and its pitch curve add to the frequency, as it is at the pitch that sounds */
  private readonly tune = new Uint16Array(6);
  /** a late note: the frames until it starts (0: none waits), its row, and the semitones it is moved */
  private readonly lag = new Uint8Array(6);
  private readonly late: TrkRow[] = Array.from({ length: 6 }, () => NO_ROW);
  private readonly lateTr = new Int8Array(6);
  // the curves: the voices' pulse widths (0-5), the SIDs' cutoffs (6, 7) and the voices' pitches (8-13); a value has four,
  // five and six bits under it
  private readonly val = new Int32Array(CURVES);
  private readonly add = new Int32Array(CURVES);
  private readonly left = new Uint8Array(CURVES);
  private readonly seg = new Uint8Array(CURVES);
  /** the instrument whose curve it is (0: none, a value held), and the frames since it began */
  private readonly of = new Uint8Array(CURVES);
  private readonly age = new Int32Array(CURVES);
  // the filters
  private readonly res = new Uint8Array(2);
  private readonly mod = new Uint8Array(2);
  private readonly route = new Uint8Array(2);
  /** what each voice's step has the filter let through (0: it does not say it) */
  private readonly through = new Uint8Array(6);
  // the channels (the samples' is the last)
  private readonly next: TrkRow[] = Array.from({ length: 7 }, () => NO_ROW);
  private readonly nextTr = new Int8Array(7);
  private readonly glides = new Uint8Array(7);
  private readonly now: (TrkPlace | null)[] = Array.from({ length: 7 }, () => null);
  private readonly coming: (TrkPlace | null)[] = Array.from({ length: 7 }, () => null);
  /** the row the note that sounds was read from (null: none was, it was played by hand) */
  private readonly born: (TrkPlace | null)[] = Array.from({ length: 7 }, () => null);
  private digiCut = 0; private digiCur = 1;
  // live
  private readonly clip: ({ cell: TrkCell; at: number } | null)[] = Array.from({ length: 7 }, () => null);
  private readonly queued: ({ cell: TrkCell | null } | null)[] = Array.from({ length: 7 }, () => null);
  private readonly letGo = new Uint8Array(7);
  /** the scene that was started live (-1: none), the rows it has played, and the one that waits */
  liveScene = -1; private liveRow = 0; private liveNext = -1;
  /** the last rows read, for when they are to go round; and those that do (one that is not read yet is not there) */
  private past: (Slot | null)[][] = [];
  private hold: { rows: number; from: number; had: ((Slot | null)[] | undefined)[] } | null = null;
  // by hand
  private readonly held = new Uint8Array(7);
  private readonly hand: { ch: number; note: number; ins: number }[] = [];
  private readonly skip = new Uint8Array(7);
  /** the voices whose note is one played by hand, and the frames the vibrato by hand has gone on */
  private readonly mine = new Uint8Array(6);
  /** the frames since each voice's note was let go */
  private readonly rang = new Uint16Array(6);
  private swayed = 0;
  /** the row of its bar the song was started at */
  private phase = 0;
  // the movements
  /** the frames of the row that sounds, as it began, and those since the song did (as far as a swing goes) */
  private long = 1; private beat = 0;
  /** what they do to each voice in this frame: thirty-seconds of a semitone, and the pulse width */
  private readonly by = new Int16Array(6);
  private readonly wide = new Int16Array(6);
  /** each SID's filter: held (`filter`), and its cutoff and resonance moved; and where in its pattern that is */
  private readonly movedFilter: Record<'filter' | 'cutoff' | 'resonance', { m: TrkMove; t: number } | null>[] = [{ filter: null, cutoff: null, resonance: null }, { filter: null, cutoff: null, resonance: null }];
  /** the voice of each SID in whose pattern the filter is written, for as long as the hand has it (-1: it has not) */
  private readonly filterIn = [-1, -1];
  /** the scene that voice was picked in (-1: in none, clips are played) */
  private readonly filterScene = [-1, -1];
  /** the frames since the hand had each thing turned */
  private readonly still: Record<typeof TURNABLE[number], number> = { bend: AT_REST, vibrato: AT_REST, pulse: AT_REST, cutoff: AT_REST, resonance: AT_REST };

  constructor(song: TrkSong) {
    this.s = song; this.nv = song.sids * 3; this.freq = trkFrequencies(song.clock);
    this.reset();
  }

  get song(): TrkSong { return this.s; }
  get voices(): number { return this.nv; }
  /** frames of the row that sounds (what `count` started from) */
  get rowFrames(): number { return this.speed[this.parity ^ 1]; }
  /** the frames an even and an odd row last now (a command or the hand may have changed the song's) */
  get speeds(): [number, number] { return [this.speed[0], this.speed[1]]; }
  /** Frames a row, by hand. */
  setSpeed(even: number, odd = even): void { this.speed = [even, odd]; }
  /** where each channel is in its pattern (null: no pattern) */
  place(ch: number): TrkPlace | null { return this.mode === 'stop' ? null : this.now[ch]; }
  /** the hand has this turned: the pattern's own movement of it is not heard */
  isTurned(k: typeof TURNABLE[number]): boolean { return this.still[k] < AT_REST; }
  /** what the hand has turned now, as movements have it */
  inHand(): Partial<Record<TrkMoveKind, TrkTurnedTo>> {
    const { knobs: t, sweep: sw } = this, filter = { mode: t.mode, voices: t.voices }, out: Partial<Record<TrkMoveKind, TrkTurnedTo>> = {};
    const has = (k: typeof TURNABLE[number], v: number, more?: typeof filter) => { const [lo, hi] = TRK_MOVE_ENDS[k]; if (this.isTurned(k)) out[k] = { v: Math.max(lo, Math.min(hi, Math.round(v))) || 0, ...more }; };
    has('bend', t.bend * 32); has('vibrato', t.vibrato * 32); has('pulse', t.pulse);
    if (sw) out.filter = { v: sw.cutoff, r: sw.resonance, mode: sw.mode, voices: sw.voices };
    has('cutoff', t.cutoff, filter); has('resonance', t.resonance, filter);
    return out;
  }
  /** The hand lets go of one of the things it turns, where the wheel or the knob is still: the song has its own again. */
  letGoOf(k: TrkMoveKind): void {
    if (k === 'filter') this.sweep = null;
    else { this.knobs = { ...this.knobs, [k]: 0 }; this.still[k] = AT_REST; }
  }
  /** the clip a channel plays, and the one that waits for the bar (undefined: none waits; null: it is to stop) */
  playing(ch: number): TrkCell | null { return this.mode === 'live' ? this.clip[ch]?.cell ?? null : this.mode === 'song' ? this.s.scenes[this.scene]?.cells[ch] ?? null : null; }
  waiting(ch: number): TrkCell | null | undefined { return this.queued[ch]?.cell === undefined ? undefined : this.queued[ch]!.cell; }
  get waitingScene(): number { return this.liveNext; }
  /** whether the last rows are held in a loop, and how many */
  get held4(): number { return this.hold?.rows ?? 0; }
  /** the part of the scene that goes round (null: all of it does, or the song goes on) */
  get span(): TrkSpan | null { return this.mode === 'song' && this.loopScene && !this.ended ? trkSpanIn(this.part, this.s.scenes[this.scene].rows) : null; }
  /** the scene's row that sounds, in the scene it plays now (-1: none yet) */
  get rowNow(): number { const n = this.count < RESTART_FRAMES ? 1 : 0; return this.mode === 'song' && this.clock - this.came > n ? this.went[n] : -1; }
  /** The part of a scene that goes round (null: all of it), if that is the scene that is played. Where that is outside of it
   *  the part begins with the next row. */
  setSpan(scene: number, span: TrkSpan | null): void { if (this.mode === 'song' && scene === this.scene) { this.part = span; this.intoSpan(); } }
  /** the row read next is one of the part */
  private intoSpan(): void {
    const p = this.span;
    if (!p || (this.row >= p.from && this.row < p.to)) return;
    if (this.turn === null) this.instead = this.row;
    this.turn = (this.turn ?? 0) + p.from - this.row; this.row = p.from;
  }
  /** What the scene's rows before this one have set: each channel's instrument, for a note that names none, the speed and
   *  the volume. */
  private asAt(row: number): void {
    const { patterns, scenes, speed, volume } = this.s;
    let frames = 0, loud = volume;
    for (let k = 0; k < row; k++) scenes[this.scene].cells.forEach((c, ch) => {
      const r = c && patterns[c.pattern].rows[k % patterns[c.pattern].rows.length];
      if (!r) return;
      if (r.ins) { if (ch < this.nv) this.pick[ch] = r.ins; else if (r.note && r.note <= NOTE_MAX) this.digiCur = r.ins; }
      if (r.cmd === CMD.speed) frames = r.arg; else if (r.cmd === CMD.volume) loud = r.arg & 15;
    });
    if (frames) this.speed = [frames, frames]; else if (this.sped) this.speed = [speed[0], speed[1]];
    this.volume = loud;
  }

  // ---- the song ------------------------------------------------------------------------------------------------------
  /** The song as it is now: what sounds goes on in it. (`speed` and `volume` are taken when they were changed.) */
  setSong(song: TrkSong): void {
    const was = this.s;
    this.s = song; this.nv = song.sids * 3;
    if (was.clock !== song.clock) this.freq = trkFrequencies(song.clock);
    if (was.speed[0] !== song.speed[0] || was.speed[1] !== song.speed[1]) this.speed = [song.speed[0], song.speed[1]];
    if (was.volume !== song.volume) this.volume = song.volume;
    if (was.sids !== song.sids) { const m = this.mode; this.reset(); this.mode = m; this.clip.fill(null); this.queued.fill(null); }
    const cells = was.scenes[this.scene].cells;
    if (song.scenes !== was.scenes) {
      const to = (i: number) => placeNow(was.scenes, song.scenes, i);
      // (the scene that went round is gone, and another one has its place)
      if (song.scenes.length !== was.scenes.length && !song.scenes.includes(was.scenes[this.scene])) this.part = null;
      this.scene = to(this.scene); this.liveScene = to(this.liveScene); this.liveNext = to(this.liveNext);
    }
    if (this.scene >= song.scenes.length) { this.scene = 0; this.row = 0; this.came = this.clock; }
    if (this.row >= song.scenes[this.scene].rows) { this.row = 0; this.came = this.clock; }
    this.intoSpan();
    // (a channel whose pattern was taken away lets its note go)
    if (this.mode === 'song' && was.sids === song.sids) for (let ch = 0; ch <= this.nv; ch++) if (cells[ch] && !song.scenes[this.scene].cells[ch]) this.letGo[ch] = 1;
    const had = [this.now, this.coming, this.born].map(x => x.slice());
    if (song.patterns !== was.patterns) this.renumbered(was);
    if (this.liveScene >= song.scenes.length) this.liveScene = -1;
    if (this.liveNext >= song.scenes.length) this.liveNext = -1;
    if (song.instruments !== was.instruments) this.changed(was);
    if (was.clock !== song.clock) for (let v = 0; v < this.nv; v++) if (this.cur[v]) this.retune(v, this.instrument(this.cur[v]));
    if (song.samples !== was.samples) this.samplesChanged(was);
    // (last: the rows have the instruments' new numbers already)
    if (song.patterns !== was.patterns) this.rewritten(was, cells, had);
    // (a song that ends has done so when its last row is read: that one sounds still, until the row is not 0 any more)
    if (this.mode === 'song' && was.sids === song.sids && (!this.ended || !this.row)) for (let ch = 0; ch <= this.nv; ch++) if (!cells[ch]) this.comeIn(ch);
  }
  /** A channel that had no pattern in the scene and has one now is in it where the others are in theirs: what the hand plays
   *  is written there, from the row that sounds. */
  private comeIn(ch: number): void {
    const cell = this.s.scenes[this.scene].cells[ch], read = this.count < RESTART_FRAMES;
    if (!cell) return;
    const back = (n: 1 | 2): TrkPlace | null => (n > this.clock - this.came ? null : { pattern: cell.pattern, row: this.inside({ cell, row: this.went[n - 1] }) });
    this.now[ch] ??= back(read ? 2 : 1);
    if (read) this.coming[ch] ??= back(1);
  }
  /** the patterns were changed: the clips that play and wait stay with theirs, also when it has another number now */
  private renumbered(was: TrkSong): void {
    const known = new Map<number, number>();
    const to = <T extends { pattern: number }>(x: T | null, ch: number): T | null => {
      if (!x) return null;
      const digi = ch === this.nv, key = x.pattern * 2 + (digi ? 1 : 0);
      let k = known.get(key);
      if (k === undefined) known.set(key, k = patternNow(was, this.s, x.pattern, digi));
      return k < 0 ? null : k === x.pattern ? x : { ...x, pattern: k };
    };
    const slots = (row: (Slot | null)[]) => row.map((x, ch) => { const cell = to(x?.cell ?? null, ch); return x && cell && { cell, row: x.row }; });
    this.past = this.past.map(slots);
    if (this.hold) this.hold.had = this.hold.had.map(row => row && slots(row));
    for (let ch = 0; ch < 7; ch++) {
      const c = this.clip[ch], q = this.queued[ch], cell = to(c?.cell ?? null, ch), waits = to(q?.cell ?? null, ch);
      if (c && cell !== c.cell) { this.clip[ch] = cell ? { cell, at: c.at } : null; if (!cell) this.letGo[ch] = 1; }
      if (q?.cell && waits !== q.cell) this.queued[ch] = waits ? { cell: waits } : null;
      this.now[ch] = to(this.now[ch], ch); this.coming[ch] = to(this.coming[ch], ch); this.born[ch] = to(this.born[ch], ch);
    }
  }
  /** Rows were written anew: the note that sounds is let go when it is taken away, or ends before the row that is played now;
   *  one that is moved, but has begun by then, goes on. And a row that is read already is as it is now. `cells`: those of the
   *  scene before, `had`: the places (`now`, `coming`, `born`) as they were numbered then. */
  private rewritten(was: TrkSong, cells: readonly (TrkCell | null)[], had: readonly (readonly (TrkPlace | null)[])[]): void {
    const { patterns, scenes } = this.s, read = this.count < RESTART_FRAMES, { span, rowNow } = this;
    /** the rows before the one that sounds that were played in this round of the part that goes round */
    const since = span && rowNow >= span.from ? rowNow - span.from : Infinity;
    for (let ch = 0; ch <= this.nv; ch++) {
      const digi = ch === this.nv, own = this.mode === 'song' && this.row > 0 ? scenes[this.scene].cells[ch] : null;
      // (the scene can have been given a pattern of its own in the same edit)
      const [here, next, from] = [this.now[ch], this.coming[ch], this.born[ch]].map((p, k) => {
        const o = had[k][ch];
        if (!p || !o) return null;
        const { rows } = patterns[own && cells[ch]?.pattern === o.pattern ? own.pattern : p.pattern], old = was.patterns[o.pattern]?.rows ?? rows;
        return { rows, row: Math.min(p.row, rows.length - 1), old, other: rows !== old };
      });
      // (a note the hand has played in its place, or a key is held over, is not there any more: it does not come back)
      if (read && next?.other) { const r = next.rows[next.row]; if (this.next[ch].note || ((r.note === NOTE_OFF || (!r.note && r.cmd === CMD.cut)) && !this.held[ch])) this.next[ch] = this.turned && !digi && !this.held[ch] ? letGoAt(r) : r; }
      const waits = !digi && this.lag[ch] > 0, late = read ? next : here;
      if (waits && late?.other) { const r = late.rows[late.row]; if (r.note && r.note <= NOTE_MAX) this.late[ch] = r; else this.lag[ch] = 0; }
      if (!(here?.other || from?.other) || this.held[ch] || !from || !(digi ? this.digi.sample >= 0 : this.gate[ch])) continue;
      // back from the row that is played: a note that begins there sounds, unless something ends it on the way
      const cut = (r: TrkRow): boolean => r.cmd === CMD.cut && !(digi ? this.digiCut : this.cut[ch]), ends = (r: TrkRow): boolean => cut(r) || r.note === NOTE_OFF;
      let on: boolean | null = here ? null : true;
      for (let i = here ? here.row - (waits && this.lag[ch] && !read ? 1 : 0) : -1; i >= 0 && i >= here!.row - since && on === null; i--) { const r = here!.rows[i]; if (ends(r)) on = false; else if (r.note) on = true; }
      // (it began before that: in the pattern's round before this one, or in another pattern; what would have ended it there
      // was never come to, for a scene broke the pattern off)
      if (on === null) {
        const { rows, row, old, other } = from, end = old.findIndex((r, i) => i > row && (r.note > 0 || ends(r)));
        on = rows[row].note > 0 && rows[row].note <= NOTE_MAX && !(other && (cut(rows[row]) || rows.slice(row + 1, end < 0 ? undefined : end).some(ends)));
      }
      if (on) continue;
      if (digi) this.stopSample(); else this.gate[ch] = 0;
    }
  }
  /** the numbers in what is read and played by hand but not begun, after a list has changed */
  private numbers(to: (n: number) => number, digi: boolean): void {
    for (let ch = 0; ch <= this.nv; ch++) { const r = this.next[ch]; if (r.ins && (ch === this.nv) === digi) this.next[ch] = { ...r, ins: to(r.ins) }; }
    if (!digi) for (let v = 0; v < 6; v++) if (this.late[v].ins) this.late[v] = { ...this.late[v], ins: to(this.late[v].ins) };
    for (const h of this.hand) if (h.ins && (h.ch === this.nv) === digi) h.ins = to(h.ins);
  }
  /** the samples were changed: the one that plays stays the same one, and stops when it was taken away */
  private samplesChanged(was: TrkSong): void {
    const { samples } = this.s, n = this.digi.sample, to = (k: number) => placeNow(was.samples, samples, k - 1) + 1;
    if (n >= 0 && samples.length < was.samples.length && !samples.includes(was.samples[n])) this.stopSample();
    else if (n >= 0) this.digi = { ...this.digi, sample: to(n + 1) - 1 };
    this.digiCur = to(this.digiCur); this.numbers(to, true);
  }
  /** the instruments were changed: the notes that sound take what is new, from where they are */
  private changed(was: TrkSong): void {
    const to = (n: number) => placeNow(was.instruments, this.s.instruments, n - 1) + 1;
    this.numbers(to, false);
    for (let v = 0; v < this.nv; v++) {
      const a = was.instruments[this.cur[v] - 1], i = this.cur[v] = to(this.cur[v]), b = this.s.instruments[i - 1];
      this.pick[v] = to(this.pick[v]);
      if (!a || !b || a === b) continue;
      if (!(this.adsrSet[v] & 5)) this.ad[v] = b.ad;
      if (!(this.adsrSet[v] & 6)) this.sr[v] = b.sr;
      if (a.steps !== b.steps || a.stepLoop !== b.stepLoop) {
        const n = b.steps.length;
        if (this.step[v] >= n) this.loadStep(v, b, b.stepLoop >= 0 ? b.stepLoop : n - 1);
        else { const left = this.stepLeft[v]; this.loadStep(v, b, this.step[v]); if (left && this.stepLeft[v]) this.stepLeft[v] = Math.min(left, this.stepLeft[v]); }
      }
      if (a.vibrato !== b.vibrato && !this.vibSet[v]) { this.vibSpeed[v] = b.vibrato.speed; this.vibBy[v] = this.vibratoStep(this.base[v], b.vibrato.depth); this.vibrate(v); }
      if (a.tune !== b.tune) this.retune(v, b);
      if (b.filter.use !== a.filter.use) { this.through[v] = trkStepFilter(b, b.steps[this.step[v]]); this.filterFor(v, i, b); }
    }
    for (let k = 0; k < CURVES; k++) {
      const a = was.instruments[this.of[k] - 1], i = this.of[k] = to(this.of[k]), b = this.s.instruments[i - 1];
      if (!i || !b || a === b) continue;
      if (k < 6) { if (a?.pulse !== b.pulse) this.seek(k, b.pulse); }
      else if (k >= BEND) { if (a?.bend !== b.bend) { this.seek(k, b.bend); this.retune(k - BEND, b); } }
      else {
        // (not what a command has set)
        if (a?.filter.resonance !== b.filter.resonance) this.res[k - 6] = b.filter.resonance;
        if (a?.filter.mode !== b.filter.mode) this.mod[k - 6] = b.filter.mode;
        if (a?.filter.cutoff !== b.filter.cutoff) this.seek(k, b.filter.cutoff);
      }
    }
  }
  /** a curve that has gone on for `age` frames, in its new shape */
  private seek(k: number, c: TrkCurve): void {
    const p = c.points, end = p[p.length - 1].t;
    let t = this.age[k];
    if (c.loop >= 0 && t >= end) { const from = p[c.loop].t; t = from + (t - from) % (end - from); }
    let i = 0;
    while (i < p.length - 1 && p[i + 1].t <= t) i++;
    this.load(k, c, i);
    const on = t - p[Math.min(i, p.length - 1)].t;
    if (this.left[k] && on > 0) { this.val[k] += Math.imul(this.add[k], on); this.left[k] -= on; }
  }

  /** everything silent, the place kept */
  private reset(): void {
    for (const a of [this.base, this.gate, this.first, this.ad, this.sr, this.adsrSet, this.step, this.stepLeft, this.wave, this.pitch, this.abs, this.forced, this.slide, this.slideHow, this.slideBy,
      this.vibBy, this.vib, this.vibSpeed, this.vibLeft, this.vibDown, this.vibWait, this.vibSet, this.cut, this.tune, this.lag, this.lateTr, this.val, this.add, this.left, this.seg, this.of, this.age, this.res, this.mod, this.route, this.through, this.nextTr, this.glides, this.held, this.skip, this.letGo, this.mine, this.rang, this.by, this.wide]) a.fill(0);
    this.cur.fill(1); this.pick.fill(1); this.next.fill(NO_ROW); this.late.fill(NO_ROW); this.now.fill(null); this.coming.fill(null); this.born.fill(null); this.hand.length = 0; this.past = [];
    this.digi = { sample: -1, note: 49, serial: this.digi.serial + 1 }; this.digiCut = 0; this.digiCur = 1;
    this.speed = [this.s.speed[0], this.s.speed[1]]; this.volume = this.s.volume;
    this.count = RESTART_FRAMES; this.parity = 0; this.clock = 0; this.hold = null; this.ended = false; this.phase = 0; this.came = 0;
    this.went = [-1, -1]; this.turn = null; this.turned = this.sped = false; this.long = 1; this.beat = 0; this.filterIn.fill(-1);
  }

  // ---- playing -------------------------------------------------------------------------------------------------------
  /** The song from a scene and a row of it; `span`: with `loopScene`, the part of the scene that goes round. */
  play(scene = 0, row = 0, loopScene = false, span: TrkSpan | null = null): void {
    this.reset();
    this.clip.fill(null); this.queued.fill(null); this.liveScene = this.liveNext = -1;
    this.scene = Math.max(0, Math.min(this.s.scenes.length - 1, scene)); this.row = Math.max(0, Math.min(this.s.scenes[this.scene].rows - 1, row));
    this.phase = this.row; this.loopScene = loopScene; this.part = span; this.mode = 'song';
    // (from the middle of a scene the rows are as long as they are there, every other one with swing)
    this.parity = this.row & 1; this.asAt(this.row);
  }
  /** Everything let go; the notes die away as their release has it. */
  stop(): void {
    this.mode = 'stop'; this.gate.fill(0); this.lag.fill(0); this.held.fill(0); this.hand.length = 0;
    this.clip.fill(null); this.queued.fill(null); this.liveScene = this.liveNext = -1; this.hold = null;
    this.next.fill(NO_ROW); this.now.fill(null); this.coming.fill(null);
    this.stopSample();
  }
  /** Live: what plays goes on as clips, each from where it is; with nothing playing the clips are started from here. */
  goLive(): void {
    if (this.mode === 'live') return;
    if (this.mode === 'stop') { this.reset(); this.clip.fill(null); this.queued.fill(null); this.liveScene = this.liveNext = -1; this.mode = 'live'; return; }
    const sc = this.s.scenes[this.scene];
    for (let ch = 0; ch <= this.nv; ch++) { const cell = sc.cells[ch]; this.clip[ch] = cell && !this.ended ? { cell, at: this.row } : null; if (!this.clip[ch] && this.row === 0) this.letGo[ch] = 1; }
    if (this.hold) this.hold.from += this.row - this.clock;
    this.clock = this.row; this.phase = 0; this.liveScene = this.scene; this.liveRow = this.row; this.liveNext = -1; this.mode = 'live';
  }
  /** A clip on a channel from the next bar (null: the channel stops there); with nothing playing at once. */
  launch(ch: number, cell: TrkCell | null): void {
    if (this.mode !== 'live') this.goLive();
    if (ch > this.nv) return;
    this.queued[ch] = { cell };
  }
  /** a clip that waits does not start after all */
  unqueue(ch: number): void { this.queued[ch] = null; }
  /** A whole scene from the next bar. */
  launchScene(i: number): void {
    const sc = this.s.scenes[i];
    if (!sc) return;
    if (this.mode !== 'live') this.goLive();
    for (let ch = 0; ch <= this.nv; ch++) this.queued[ch] = { cell: sc.cells[ch] ?? null };
    this.liveNext = i;
  }
  /** The last rows (up to 64) go round for as long as they are held, as they were played, whatever scene or clip comes
   *  under them; the song goes on there, and is where it would have been when they are let go. */
  loopRows(rows: number): void {
    if (rows <= 0 || this.mode === 'stop') { this.hold = null; return; }
    const n = Math.min(PAST, rows), on = this.clock % n, last = on ? this.past.slice(-on) : [], had: (Slot | null)[][] = [];
    last.forEach((row, i) => { had[on - last.length + i] = row; });
    this.hold = { rows: n, from: this.clock - on, had };
  }

  /** A note played by hand on a channel: it sounds with the next frame, over what the pattern has there until it is let go. */
  noteOn(ch: number, note: number, ins: number): void { if (ch <= this.nv && note >= 1 && note <= NOTE_MAX) { this.hand.push({ ch, note, ins }); this.held[ch] = note; } }
  /** the key let go (`note` 0: whichever it was) */
  noteOff(ch: number, note = 0): void {
    if (note && this.held[ch] !== note) return;
    if (!this.held[ch]) return;
    this.held[ch] = 0;
    this.hand.push({ ch, note: NOTE_OFF, ins: 0 });
  }
  /** The row of the channel's pattern a note played now belongs to: the one that sounds, or the next when it is nearer.
   *  `once`: the pattern's own note there is let by once, as the hand has just played it. */
  nearest(ch: number, once = false): TrkPlace | null {
    if (this.mode === 'stop') return null;
    if (this.inRow(ch)) { if (once && ch < this.nv) this.lag[ch] = 0; return this.now[ch]; }
    // (a scene's last row is read and the channel has no pattern there: it may have one in the scene that comes)
    const read = this.count < RESTART_FRAMES && !!(this.coming[ch] || this.now[ch]), p = read ? this.coming[ch] : this.ahead(ch);
    // (a row that is read already is let by here, and the one after it is not)
    if (p && once) { if (!read) this.skip[ch] = 1; else if (this.next[ch].note) { this.next[ch] = shared(this.next[ch]); if (ch < this.nv) this.lag[ch] = 0; } }
    return p ?? this.now[ch];
  }
  /** the row that sounds is the nearest one */
  private inRow(ch: number): boolean { return this.count * 2 > this.rowFrames && !!this.now[ch]; }
  /** the nearest row is one that is not read yet, and is come to from the end of the part that goes round */
  private overEnd(ch: number): boolean { return this.turn !== null && !this.inRow(ch) && !(this.count < RESTART_FRAMES && (this.coming[ch] || this.now[ch])); }
  /** the round of the part that goes round which the nearest row (`nearest`) is in */
  nearestRound(ch: number): number { return this.round + (this.overEnd(ch) ? 1 : 0); }
  /** The row of a channel's pattern after the last one before the part went round, or goes round now: there a note is over
   *  that was on till then (null: the scene ends with the part). */
  pastEnd(ch: number): TrkPlace | null {
    const { cells, rows } = this.s.scenes[this.scene], cell = this.mode === 'song' && this.instead < rows ? cells[ch] : null;
    return cell && { pattern: cell.pattern, row: this.inside({ cell, row: this.instead }) };
  }

  /** the place a channel reads next */
  private ahead(ch: number): TrkPlace | null { const p = this.again() ? this.again()![ch] : this.under(ch); return p && { pattern: p.cell.pattern, row: this.inside(p) }; }
  /** the rows that come next, when they are ones that are held in a loop */
  private again(): (Slot | null)[] | undefined { const h = this.hold; return h?.had[(this.clock - h.from) % h.rows]; }
  /** what the song or the clips have next for a channel, whether rows are held over it or not */
  private under(ch: number): Slot | null {
    if (this.mode === 'live') { const c = this.clip[ch]; return c && { cell: c.cell, row: c.at }; }
    const cell = this.ended ? null : this.s.scenes[this.scene].cells[ch];
    return cell && { cell, row: this.row };
  }
  /** the row of the pattern: it goes round */
  private inside(p: Slot): number { return p.row % this.s.patterns[p.cell.pattern].rows.length; }

  /** the rows of all channels that come next, and the place moved on past them */
  private readRows(): void {
    const { patterns, scenes } = this.s, live = this.mode === 'live', last = this.nv, turned = this.turned = !live && this.turn !== null;
    // (the row has the length and the place in the bar that it has in the scene)
    if (turned) { const by = this.turn!; this.round++; this.phase += by; if (by & 1) this.parity ^= 1; this.asAt(this.row); }
    this.turn = null;
    if (live) {
      const idle = this.clip.every(c => !c), bar = this.clock % this.quantize === 0;
      // (all that plays is told to stop: the scene after it does not begin in its place)
      const ends = !idle && this.clip.every((c, ch) => !c || this.queued[ch]?.cell === null);
      if (this.follow && !ends && this.liveScene >= 0 && this.liveNext < 0 && this.liveRow >= scenes[this.liveScene].rows) {
        const n = this.liveScene + 1 < scenes.length ? this.liveScene + 1 : this.s.loop;
        if (n >= 0 && n < scenes.length) { this.launchScene(n); this.startQueued(); } else this.liveScene = -1;
      } else {
        // (nothing plays: the bars are counted from the clip that starts now)
        if (idle && this.queued.some(q => q?.cell)) { this.clock = 0; this.parity = 0; this.hold = null; }
        if (bar || idle) this.startQueued();
      }
    }
    const at = (this.clock + this.phase) % this.s.bar, taken: TrkTaken[] | null = this.take ? [] : null, again = this.again(), read: (Slot | null)[] = [];
    for (let ch = 0; ch <= last; ch++) {
      const under = this.under(ch), x = again ? again[ch] : under, cell = x?.cell ?? null, p = x && { pattern: x.cell.pattern, row: this.inside(x) };
      let r = NO_ROW;
      if (p) r = patterns[p.pattern].rows[p.row];
      else if (again || this.letGo[ch] || (!live && this.row === 0)) r = OFF_ROW;
      // (each round of a part of a scene is as the first: what sounds at its end is over there. A sample that does not go
      // round has an end of its own)
      if (turned && !again && (ch < last || this.s.samples[this.digi.sample]?.loop >= 0)) r = letGoAt(r);
      // (rows held over a channel that has no pattern any more: its note is let go after them)
      this.letGo[ch] = again && !under ? 1 : 0;
      this.coming[ch] = p; read.push(x && p && { cell: x.cell, row: p.row });
      // (a key held keeps the channel; a note the hand has just played is not played again by the pattern)
      if (this.held[ch] || (this.skip[ch] && r.note)) r = shared(r);
      this.skip[ch] = 0;
      this.next[ch] = r; this.nextTr[ch] = ch === last ? 0 : (cell?.transpose ?? 0) + this.transpose;
      if (taken) taken.push({ cell, row: p?.row ?? 0, played: this.muted & (1 << ch) ? NO_ROW : this.transpose && r.note && r.note <= NOTE_MAX && ch !== last ? { ...r, note: Math.max(1, Math.min(NOTE_MAX, r.note + this.transpose)) } : r, quiet: (this.muted & (1 << ch)) !== 0, odd: this.parity === 1, at, ...(p && ch < last && patterns[p.pattern].moves ? { moved: { of: patterns[p.pattern].moves!, row: p.row } } : {}) });
    }
    if (taken) this.take!.push(taken);
    this.past.push(read);
    if (this.past.length > PAST) this.past.shift();
    if (this.hold && !again) this.hold.had[(this.clock - this.hold.from) % this.hold.rows] = read;
    if (live) { for (const c of this.clip) if (c) c.at = (c.at + 1) % (patterns[c.cell.pattern].rows.length * 256); this.liveRow++; }
    else if (!this.ended) {
      this.went = [this.row++, this.went[0]];
      if (this.span) this.intoSpan();
      else if (this.row >= scenes[this.scene].rows) {
        this.row = 0;
        const from = this.scene;
        if (!this.loopScene) { if (this.scene + 1 < scenes.length) this.scene++; else if (this.s.loop >= 0) this.scene = this.s.loop; else this.ended = true; }
        if (this.scene !== from) { this.came = this.clock + 1; this.part = null; }
      }
    } else this.row = 1;
    this.clock++;
  }
  private startQueued(): void {
    for (let ch = 0; ch <= this.nv; ch++) {
      const q = this.queued[ch];
      if (!q) continue;
      if (!q.cell && this.clip[ch]) this.letGo[ch] = 1;
      this.clip[ch] = q.cell && this.s.patterns[q.cell.pattern] ? { cell: q.cell, at: 0 } : null;
      this.queued[ch] = null;
    }
    if (this.liveNext >= 0) { this.liveScene = this.liveNext; this.liveRow = 0; this.liveNext = -1; }
    // (all stopped by hand: no scene follows by itself. A scene with nothing in it is a rest, and is followed)
    if (this.liveScene >= 0 && this.clip.every(c => !c) && this.s.scenes[this.liveScene].cells.some(c => c)) this.liveScene = -1;
  }

  // ---- a frame -------------------------------------------------------------------------------------------------------
  tick(): void {
    const run = this.mode !== 'stop', read = run && this.count === RESTART_FRAMES, start = run && this.count === 0;
    for (let k = 6; k < 6 + this.s.sids; k++) this.curve(k);
    this.swayed = this.knobs.vibrato ? this.swayed + 1 : 0;
    this.beat = (this.beat + 1) % TRK_SWING[this.s.clock].length;
    for (const k of TURNABLE) this.still[k] = this.knobs[k] ? 0 : Math.min(AT_REST, this.still[k] + 1);
    for (const x of this.movedFilter) x.filter = x.cutoff = x.resonance = null;
    if (read) this.readRows();
    for (let v = 0; v < this.nv; v++) {
      this.curve(v); this.steps(v); this.bends(v);
      if (this.cut[v] && --this.cut[v] === 0) this.gate[v] = 0;
      this.vibrate(v, true); this.slides(v);
      if (this.lag[v]) this.waits(v, read);
      if (read) this.wasRead(v);
      if (start) { if (this.lag[v]) this.rowOver(v); else this.begin(v, this.next[v], this.nextTr[v], this.coming[v]); }
      this.byHand(v);
      this.moved(v, start);
      this.put(v);
      this.rang[v] = this.gate[v] ? 0 : Math.min(this.rang[v] + 1, 0xffff);
    }
    if (this.digiCut && --this.digiCut === 0) this.stopSample();
    if (start) this.beginSample();
    this.byHand(this.nv);
    for (let s = 0; s < this.s.sids; s++) {
      // (held by hand, or else by a movement; and then turned from there, each thing by the one or by the other)
      const r = this.regs[s], k = 6 + s, { filter: f, cutoff: c, resonance: e } = this.movedFilter[s], t = this.knobs, sw: TrkSweep | null = this.sweep ?? (f && { cutoff: trkMoveValue(f.m, f.t), resonance: trkMoveResonance(f.m, f.t), mode: f.m.mode ?? 1, voices: f.m.voices ?? 63 });
      let cut = sw ? sw.cutoff << 5 : this.val[k], res = sw ? sw.resonance : this.res[s], mode = sw ? sw.mode : this.lets(s), route = sw ? (sw.voices >> (s * 3)) & 7 : this.route[s];
      const by = this.isTurned('cutoff') ? t.cutoff : c ? trkMoveValue(c.m, c.t) : 0, more = this.isTurned('resonance') ? t.resonance : e ? trkMoveValue(e.m, e.t) : 0;
      if (by || more) {
        const through = t.cutoff || t.resonance ? t : { mode: (c ?? e)!.m.mode ?? 1, voices: (c ?? e)!.m.voices ?? 63 };
        if (!sw && !(route && mode)) { route = (through.voices >> (s * 3)) & 7; mode = through.mode; res = 0; cut = mode & 1 ? 0xffe0 : mode & 2 ? 0x8000 : 0; }
        cut = within(cut, by << 5, 0, 0xffe0); res = within(res, more, 0, 15);
      }
      r[0x15] = (cut >> 5) & 7; r[0x16] = cut >> 8; r[0x17] = (res << 4) | route; r[0x18] = (mode << 4) | this.volume;
    }
    if (!run) return;
    if (start) {
      for (let ch = 0; ch <= this.nv; ch++) this.now[ch] = this.coming[ch];
      this.count = this.long = this.speed[this.parity]; this.parity ^= 1;
    }
    if (this.turning) this.tellTurned(this.turning);
    this.count--;
  }

  /** a row that was read: its note has two frames to go, or is late */
  private wasRead(v: number): void {
    const r = this.next[v];
    if (r.cmd !== CMD.late || !r.arg || !r.note || r.note > NOTE_MAX) { this.before(v, r); return; }
    this.late[v] = r; this.lateTr[v] = this.nextTr[v]; this.glides[v] = 0; this.lag[v] = Math.min(LATE_MAX, r.arg) + RESTART_FRAMES;
  }
  /** a late note waits a frame less, and starts when it has waited, or as the next row is read (`read`) */
  private waits(v: number, read: boolean): void {
    // (no later than two frames before the row after its own is read out: the gate is let go two frames before that)
    if (this.count === 1) this.lag[v] = Math.min(this.lag[v], this.comingFrames());
    if (--this.lag[v] && !read) { if (this.lag[v] === RESTART_FRAMES && !this.held[v]) this.before(v, this.late[v]); return; }
    this.lag[v] = 0; this.begin(v, this.late[v], this.lateTr[v], this.now[v]);
  }
  /** the frames of the row that comes: a command of it may set them */
  private comingFrames(): number {
    let n = this.speed[this.parity];
    for (let ch = 0; ch <= this.nv; ch++) if (this.next[ch].cmd === CMD.speed) n = this.next[ch].arg;
    return n;
  }
  /** two frames before a note: the gate let go when it starts the envelope again */
  private before(v: number, r: TrkRow): void {
    this.glides[v] = r.note && r.note <= NOTE_MAX && r.cmd === CMD.glide && this.gate[v] ? 1 : 0;
    if (!r.note || r.note > NOTE_MAX || this.glides[v]) return;
    const how = this.instrument(r.ins || this.pick[v]).restart;
    if (how === 'legato') return;
    this.gate[v] = 0;
    if (how === 'hard') { this.ad[v] = 0x0f; this.sr[v] = 0; this.adsrSet[v] = 4; }
  }
  /** a slide lasts its row */
  private rowOver(v: number): void { if (this.slideHow[v] === 1 || this.slideHow[v] === 2) this.slideHow[v] = 0; }
  /** a row starts, or its late note; `moved`: the semitones it is moved, `at`: which row it is */
  private begin(v: number, r: TrkRow, moved: number, at: TrkPlace | null): void {
    if (this.held[v]) { this.command(v, shared(r)); return; }
    if (r.ins) this.pick[v] = r.ins;
    if (r.note === NOTE_OFF) this.gate[v] = 0;
    else if (r.note !== NOTE_NONE) {
      this.mine[v] = 0; this.born[v] = at;
      const base = (r.note - 1 + moved) & 0x7f;
      if (this.glides[v]) {
        // (the fine tuning is another at the note it comes from than at this one, and so is a pitch curve: the pitch does not
        // leap. A curve that stands still gives the glide of notes written so much higher or lower. One that moves is a part of
        // the way only where that is the shorter one, down to none: from high above the note the way is much longer, and as the
        // curve came down the pitch would go far under both, or round the whole range)
        // (what the pattern moves is as a curve that stands still)
        const i = this.instrument(this.cur[v]), curved = trkBends(i), own = i.tune + this.by[v], bent = curved || this.by[v] !== 0, moves = curved && this.left[BEND + v] > 0, at = this.freq[this.base[v]] + this.slide[v], to = this.freq[base], was = bent ? this.tuned(v, i, this.base[v], own) : this.tune[v];
        this.base[v] = base; this.retune(v, i);
        const now = bent ? this.tuned(v, i, base, own) : this.tune[v], more = (was - now) & 0xffff, way = (at - to + (moves ? 0 : more)) & 0xffff, up = ((bent && !moves ? to + now : to) & 0xffff) + way > 0xffff;
        const sum = way + more, near = moves && (sum > 0xffff !== up || sum === 0x10000);
        this.slide[v] = near ? sum : way; this.slideHow[v] = up && this.slide[v] ? 4 : 3; this.slideBy[v] = r.arg << 2;
        if (!r.arg) { this.slide[v] = 0; this.slideHow[v] = 0; }
      } else this.sound(v, base);
    }
    this.rowOver(v);
    this.command(v, r);
  }
  private instrument(i: number): TrkInstrument { return this.s.instruments[i - 1] ?? this.s.instruments[0]; }
  /** a note from its beginning, with the voice's instrument */
  private sound(v: number, base: number): void {
    const n = this.pick[v] <= this.s.instruments.length ? this.pick[v] : 1, i = this.instrument(n);
    this.cur[v] = this.pick[v] = n;
    this.first[v] = i.test && !(i.restart === 'legato' && this.gate[v]) ? 1 : 0;
    this.base[v] = base; this.gate[v] = 1; this.ad[v] = i.ad; this.sr[v] = i.sr; this.adsrSet[v] = 0;
    this.slide[v] = 0; this.slideHow[v] = 0; this.forced[v] = 0; this.cut[v] = 0;
    this.of[BEND + v] = n; this.age[BEND + v] = 0; this.load(BEND + v, i.bend, 0);
    this.loadStep(v, i, 0);
    if (!i.pulseGoesOn || this.of[v] !== n) { this.of[v] = n; this.age[v] = 0; this.load(v, i.pulse, 0); }
    this.vibSet[v] = 0; this.vibSpeed[v] = i.vibrato.speed; this.vibWait[v] = i.vibrato.delay; this.vibBy[v] = this.vibratoStep(base, i.vibrato.depth);
    this.vibrate(v);
    this.filterFor(v, n, i);
  }
  /** what a SID's filter lets through: as a step has it, the last voice's that has one that says it, or else as it is set */
  private lets(s: number): number { const t = this.through, v = s * 3; return t[v + 2] || t[v + 1] || t[v] || this.mod[s]; }
  private filterFor(v: number, n: number, i: TrkInstrument): void {
    const s = (v / 3) | 0, bit = 1 << (v % 3), k = 6 + s;
    if (i.filter.use === 'off') { this.route[s] &= ~bit; return; }
    this.route[s] |= bit;
    if (i.filter.use !== 'own') return;
    this.res[s] = i.filter.resonance; this.mod[s] = i.filter.mode; this.of[k] = n; this.age[k] = 0; this.load(k, i.filter.cutoff, 0);
    // (the filter follows this note now: a step the other voices hold says nothing of it any more. One that lasts so many
    // frames does for as long)
    for (let x = s * 3; x < s * 3 + 3; x++) if (x !== v && !this.stepLeft[x] && !this.first[x]) this.through[x] = 0;
  }
  private command(v: number, r: TrkRow): void {
    const a = r.arg, s = (v / 3) | 0, k = 6 + s;
    switch (r.cmd) {
      case CMD.up: case CMD.down: this.slideHow[v] = r.cmd; this.slideBy[v] = a << 2; break;
      case CMD.glide: if (this.slideHow[v] >= 3 && a) this.slideBy[v] = a << 2; break;
      case CMD.vibrato: this.vibSet[v] = 1; this.vibSpeed[v] = a >> 4; this.vibBy[v] = this.vibratoStep(this.base[v], a & 15); this.vibWait[v] = 0; this.vibrate(v); break;
      case CMD.ad: this.ad[v] = a; this.adsrSet[v] |= 1; break;
      case CMD.sr: this.sr[v] = a; this.adsrSet[v] |= 2; break;
      case CMD.wave: this.forced[v] = a; break;
      case CMD.pulse: this.val[v] = a << 8; this.left[v] = 0; this.of[v] = 0; break;
      case CMD.cutoff: this.val[k] = a << 8; this.left[k] = 0; this.of[k] = 0; break;
      case CMD.filter: this.res[s] = a >> 4; this.mod[s] = a & 7; if (a & 7) this.route[s] |= 1 << (v % 3); else this.route[s] &= ~(1 << (v % 3)); break;
      case CMD.volume: this.volume = a & 15; break;
      case CMD.cut: if (a) this.cut[v] = a; else this.gate[v] = 0; break;
      case CMD.speed: this.speed = [a, a]; this.sped = true; break;
    }
  }

  /** what a frame of vibrato adds: `depth` thirty-seconds of the semitone at the note */
  private vibratoStep(base: number, depth: number): number { const f = this.freq; return (((f[(base + 1) & 0x7f] - f[base & 0x7f]) & 0xffff) * depth & 0xffff) >> 5; }
  /** The fine tuning, the pitch curve and what the pattern moves at the pitch of the step that sounds; one with a pitch of
   *  its own has only the curve. (No note has sounded yet: no instrument has tuned the voice.) */
  private retune(v: number, i: TrkInstrument): void { this.tune[v] = this.abs[v] ? this.tuned(v, i, this.pitch[v], 0) : this.tuned(v, i, (this.base[v] + this.pitch[v]) & 0x7f, (this.of[BEND + v] ? i.tune : 0) + this.by[v]); }
  /** What they add to the frequency of note `n` of the table: `own` thirty-seconds of the semitone there up or down, and with a
   *  pitch curve or a movement, where that is now, so many semitones up or down the table, to its ends at the most, and from
   *  there so many thirty-seconds of the way to the next note. */
  private tuned(v: number, i: TrkInstrument, n: number, own: number): number {
    const f = this.freq;
    if (!trkBends(i) && !this.by[v]) { const d = this.vibratoStep(n, Math.abs(own)); return own < 0 ? -d : d; }
    const by = (this.val[BEND + v] >> 6) + own;
    let to = (n < 112 ? n : n - 128) + (by >> 5), part = by & 31;
    if (to >= 111) { to = 111; part = 0; } else if (to < -16) { to = -16; part = 0; }
    const at = f[to & 0x7f];
    return at + ((((f[(to + 1) & 0x7f] - at) & 0xffff) * part) >> 5) - f[n];
  }
  /** a frame of the voice's pitch curve */
  private bends(v: number): void {
    const moves = this.left[BEND + v] > 0;
    this.curve(BEND + v);
    if (moves) this.retune(v, this.instrument(this.cur[v]));
  }
  /** the vibrato from its middle (`on` false), or a frame of it */
  private vibrate(v: number, on = false): void {
    if (!on) { this.vib[v] = 0; this.vibDown[v] = 0; this.vibLeft[v] = Math.max(1, this.vibSpeed[v] >> 1); return; }
    if (!this.vibSpeed[v]) return;
    if (this.vibWait[v]) { this.vibWait[v]--; return; }
    if (this.vibDown[v]) this.vib[v] -= this.vibBy[v]; else this.vib[v] += this.vibBy[v];
    if (--this.vibLeft[v] === 0) { this.vibLeft[v] = this.vibSpeed[v]; this.vibDown[v] ^= 1; }
  }
  private slides(v: number): void {
    const by = this.slideBy[v], at = this.slide[v];
    switch (this.slideHow[v]) {
      case 1: this.slide[v] = at + by; break;
      case 2: this.slide[v] = at - by; break;
      case 3: if (at <= by) { this.slide[v] = 0; this.slideHow[v] = 0; } else this.slide[v] = at - by; break;
      case 4: if (at + by > 0xffff || at === 0) { this.slide[v] = 0; this.slideHow[v] = 0; } else this.slide[v] = at + by; break;
    }
  }
  private loadStep(v: number, i: TrkInstrument, n: number): void {
    const s: TrkStep = i.steps[n];
    this.step[v] = n; this.wave[v] = s.wave; this.pitch[v] = s.pitch; this.abs[v] = s.abs ? 1 : 0; this.through[v] = trkStepFilter(i, s);
    this.stepLeft[v] = n === i.steps.length - 1 && i.stepLoop < 0 ? 0 : s.frames;
    this.retune(v, i);
  }
  private steps(v: number): void {
    if (this.first[v]) { this.first[v] = 0; return; }
    if (!this.stepLeft[v] || --this.stepLeft[v]) return;
    const i = this.instrument(this.cur[v]), n = this.step[v] + 1;
    this.loadStep(v, i, n < i.steps.length ? n : Math.max(0, i.stepLoop));
  }
  /** a curve from its handle `n` */
  private load(k: number, c: TrkCurve, n: number): void {
    const p = c.points, up = k < 6 ? 4 : k < BEND ? 5 : 6;
    let i = n;
    if (i >= p.length - 1) { if (c.loop < 0) { this.seg[k] = p.length - 1; this.val[k] = p[p.length - 1].v << up; this.left[k] = 0; return; } i = c.loop; }
    const d = p[i + 1].t - p[i].t;
    this.seg[k] = i; this.val[k] = p[i].v << up; this.left[k] = d; this.add[k] = Math.trunc(((p[i + 1].v - p[i].v) << up) / d);
  }
  private curve(k: number): void {
    this.age[k]++;
    if (!this.left[k]) return;
    if (--this.left[k]) { this.val[k] += this.add[k]; return; }
    const i = this.s.instruments[this.of[k] - 1];
    if (i) this.load(k, k < 6 ? i.pulse : k < BEND ? i.filter.cutoff : i.bend, this.seg[k] + 1);
  }

  /** What the pattern's movements do to a voice in this frame, and to its SID's filter (that of the last voice that has any),
   *  where the hand does not have the same thing turned. A note played by hand is not bent by what the pattern has there: that
   *  was made for the notes it had. */
  private moved(v: number, start: boolean): void {
    const p = this.mode === 'stop' ? null : start ? this.coming[v] : this.now[v], m = p ? this.s.patterns[p.pattern]?.moves : undefined;
    let by = 0, wide = 0;
    if (p && m) {
      const t = p.row * ROW_PARTS + (start ? 0 : this.partsAt(this.long - this.count)), hand = this.mine[v] === 1 || ((this.knobs.who >> v) & 1) === 1;
      const at = (k: 'bend' | 'vibrato' | 'pulse'): number => { const x = (hand && this.isTurned(k)) || (this.mine[v] && k !== 'pulse') ? null : trkMoveAt(m[k], t); return x ? trkMoveValue(x, t) : 0; };
      const swing = at('vibrato'), all = this.movedFilter[(v / 3) | 0];
      by = at('bend') + (swing && quarters(swing, this.swing(v))); wide = at('pulse');
      for (const k of ['filter', 'cutoff', 'resonance'] as const) { const x = trkMoveAt(m[k], t); if (x) all[k] = { m: x, t }; }
    }
    this.wide[v] = wide;
    if (by !== this.by[v]) { this.by[v] = by; this.retune(v, this.instrument(this.cur[v])); }
  }
  /** the place of a frame in the row that sounds, in parts of the row */
  private partsAt(frame: number): number { return Math.floor(frame * ROW_PARTS / this.long); }
  /** Where the swing of a vibrato that is moved is, in quarters, -4 to 4: with the instrument's own where that swings, for the
   *  same reason as by hand (`sway`). */
  private swing(v: number): number {
    const n = this.vibSpeed[v], d = n - 2 * this.vibLeft[v];
    if (!this.vibBy[v] || !n || this.vibWait[v]) return TRK_SWING[this.s.clock][this.beat];
    const q = Math.floor(4 * Math.abs(d) / n);
    return (d < 0) !== (this.vibDown[v] === 1) ? -q : q;
  }
  /** what the hand has turned in this frame, and where the song is */
  private tellTurned(to: TrkTurning[]): void {
    const { knobs: { who }, sweep: sw, now } = this, f = this.long - this.count, from = this.partsAt(f), end = this.partsAt(f + 1), hand = this.inHand(), { patterns } = this.s;
    /** its pattern has this moved there */
    const has = (ch: number, kind: TrkMoveKind): boolean => { const p = now[ch]; return !!p && !!trkMoveAt(patterns[p.pattern]?.moves?.[kind], p.row * ROW_PARTS + from); };
    const tell = (ch: number, kind: TrkMoveKind, x: TrkTurnedTo, more: Pick<TrkTurning, 'off' | 'mine'> = {}): void => { const p = now[ch], at = p ? p.row * ROW_PARTS : 0; to.push({ ch, pattern: p?.pattern ?? -1, kind, t: at + from, to: at + end, ...x, ...more, ...(more.off === undefined && has(ch, kind) ? { over: true } : {}) }); };
    for (let v = 0; v < this.nv; v++) {
      // (a note is played until it has died away, and a row more: its end is written on the row that it is nearest to, and
      // can come that much later there)
      const mine = this.mine[v] === 1 && this.rang[v] <= DIES[this.regs[(v / 3) | 0][(v % 3) * 7 + 6] & 15] + this.long, all = ((who >> v) & 1) === 1;
      for (const k of ['bend', 'vibrato', 'pulse'] as const) {
        const x = mine || all ? hand[k] : undefined;
        if (x) tell(v, k, x, mine ? { mine: true } : {}); else if (mine && k !== 'pulse' && has(v, k)) tell(v, k, { v: 0 }, { off: v });
      }
    }
    // The filter is written in the pattern of one voice. Those after it have nothing of it there then, for the last one's is
    // what is heard; one that plays the same pattern has what is written. (With none of the SID's voices going through the
    // filter by hand it is told all the same when the song has one: that is not heard)
    for (let s = 0; s < this.s.sids; s++) {
      const kinds = (['filter', 'cutoff', 'resonance'] as const).filter(k => hand[k] && (k !== 'filter' || (sw!.voices >> (s * 3)) & 7 || this.route[s] || this.movedFilter[s].filter));
      const own = this.filterIn[s] = kinds.length ? this.filterVoice(s) : -1;
      for (const k of kinds) { tell(own, k, hand[k]!); for (let v = own + 1; v < s * 3 + 3; v++) if (has(v, k) && now[v]!.pattern !== now[own]?.pattern) tell(v, k, { v: 0 }, { off: own }); }
    }
  }
  /** The voice of a SID whose pattern the filter by hand is written in: the one that is played (`filterTo`), or else the first
   *  with a pattern. But one with a pattern that goes round while another voice plays a longer one has room for the last of its
   *  rounds alone: then it is one that lasts. It is the same for as long as the filter is turned, in a scene. */
  private filterVoice(s: number): number {
    const { now, span, rowNow } = this, { patterns, scenes } = this.s, was = this.filterIn[s], scene = this.mode === 'song' && rowNow >= 0 ? this.scene : -1;
    if (was >= 0 && now[was] && (scene < 0 || scene === this.filterScene[s])) return was;
    const rows = scene < 0 ? Infinity : span ? span.to - span.from : scenes[scene].rows, long = (v: number): number => { const p = now[v]; return p ? Math.min(rows, patterns[p.pattern].rows.length) : 0; };
    const mine = [s * 3, s * 3 + 1, s * 3 + 2], most = Math.max(...mine.map(long));
    this.filterScene[s] = scene;
    return [was, this.filterTo, ...mine].find(v => mine.includes(v) && long(v) === most)!;
  }
  /** Where the vibrato by hand is in its swing, -1 to 1: six times a second, or with the instrument's own where that swings,
   *  as two beside each other would now and then put each other out. */
  private sway(v: number): number {
    const by = this.vibBy[v], n = this.vibSpeed[v];
    if (by && n && !this.vibWait[v]) return Math.max(-1, Math.min(1, ((this.vib[v] << 16 >> 16) / by - Math.max(1, n >> 1)) * 2 / n + 1));
    return Math.sin(2 * Math.PI * this.swayed / (this.s.clock === 'ntsc' ? 10 : 8));
  }
  /** a voice's registers */
  private put(v: number): void {
    const r = this.regs[(v / 3) | 0], o = (v % 3) * 7, t = this.knobs, turned = this.mine[v] === 1 || ((t.who >> v) & 1) === 1;
    let f = (this.abs[v] ? this.freq[this.pitch[v] & 0x7f] + this.tune[v] : this.freq[(this.base[v] + this.pitch[v]) & 0x7f] + this.slide[v] + this.vib[v] + this.tune[v]) & 0xffff;
    const by = turned && !this.abs[v] ? t.bend + (t.vibrato && t.vibrato * this.sway(v)) : 0, was = this.val[v] >> 4, wide = turned && t.pulse ? t.pulse : this.wide[v], w = wide ? within(was, wide, THIN, 0xfff - THIN) : was;
    if (by) f = Math.min(0xffff, Math.round(f * Math.pow(2, by / 12)));
    r[o] = f & 0xff; r[o + 1] = f >> 8;
    r[o + 2] = w & 0xff; r[o + 3] = w >> 8;
    r[o + 4] = this.first[v] ? 0x08 | this.gate[v] : (this.forced[v] || this.wave[v]) & (0xfe | this.gate[v]);
    r[o + 5] = this.ad[v]; r[o + 6] = this.sr[v];
  }

  // ---- by hand, and the samples --------------------------------------------------------------------------------------
  /** what a voice sounds with: its instrument, the step of it, and the frames its pulse curve has gone on (-1: a command
   *  holds the width) and its pitch curve, with where that is (thirty-seconds of a semitone) */
  voice(v: number): { ins: number; step: number; pulse: number; bend: number; bent: number } {
    return { ins: this.cur[v], step: this.step[v], pulse: this.of[v] === this.cur[v] ? this.age[v] : -1, bend: this.age[BEND + v], bent: this.val[BEND + v] / 64 };
  }
  /** the instrument a SID's filter follows (0: none), and the frames its cutoff curve has gone on */
  filter(sid: number): { ins: number; at: number } { return { ins: this.of[6 + sid], at: this.age[6 + sid] }; }
  /** a key holds the channel */
  isHeld(ch: number): boolean { return this.held[ch] !== 0; }
  /** live, with no clip that plays or waits, and the last ones' notes let go (a row is read some frames before it is
   *  heard): only what keys hold is left, and what dies away */
  get over(): boolean {
    if (this.mode !== 'live') return false;
    for (let ch = 0; ch <= this.nv; ch++) if (this.clip[ch] || this.queued[ch] || this.letGo[ch] || (ch < this.nv && this.gate[ch] && !this.held[ch])) return false;
    return true;
  }
  private byHand(ch: number): void {
    if (!this.hand.length) return;
    let on = false;
    for (let n = 0; n < this.hand.length; n++) {
      const h = this.hand[n];
      if (h.ch !== ch) continue;
      // (a key let go before its note was heard, as the sound is made some frames at a time: it is heard for one)
      if (on && h.note === NOTE_OFF) return;
      on ||= h.note !== NOTE_OFF;
      this.hand.splice(n--, 1);
      if (ch === this.nv) { if (h.note === NOTE_OFF) this.stopSample(); else { this.startSample(h.note, h.ins); this.born[ch] = null; } continue; }
      if (h.note === NOTE_OFF) { this.gate[ch] = 0; continue; }
      if (h.ins) this.pick[ch] = h.ins;
      // (the gate as the SID has it: the note before can have been let go in this very frame)
      if (this.regs[(ch / 3) | 0][(ch % 3) * 7 + 4] & 1 && this.instrument(this.pick[ch]).restart !== 'legato') this.retrigger |= 1 << ch;
      this.sound(ch, (h.note - 1 + this.transpose) & 0x7f); this.mine[ch] = 1; this.born[ch] = null;
    }
  }
  private startSample(note: number, ins: number): void {
    if (ins) this.digiCur = ins;
    const n = this.digiCur - 1;
    if (!this.s.samples[n]) return;
    this.digi = { sample: n, note, serial: this.digi.serial + 1 }; this.digiCut = 0;
  }
  private stopSample(): void { this.digiCut = 0; if (this.digi.sample >= 0) this.digi = { ...this.digi, sample: -1, serial: this.digi.serial + 1 }; }
  /** a sample is played to its end (the one who plays it says so) */
  sampleOver(serial: number): void { if (serial === this.digi.serial) this.digi.sample = -1; }
  private beginSample(): void {
    const r = this.held[this.nv] ? shared(this.next[this.nv]) : this.next[this.nv];
    if (r.note === NOTE_OFF) this.stopSample();
    else if (r.note) { this.startSample(r.note, r.ins); this.born[this.nv] = this.coming[this.nv]; }
    if (r.cmd === CMD.volume) this.volume = r.arg & 15;
    else if (r.cmd === CMD.speed) { this.speed = [r.arg, r.arg]; this.sped = true; }
    else if (r.cmd === CMD.cut) { if (r.arg) this.digiCut = r.arg; else this.stopSample(); }
  }
}
