/* SidTracker's piano roll (spec 10.10): the notes of a pattern (song.ts) as blocks, each with a place, a pitch and a
 * length, and the pattern's rows again when blocks are drawn, moved, made longer, cut in two or put on the beat.
 *
 * A pattern has no lengths written in it: a note sounds until the next one, until it is let go (`===`) or cut (`Exx`),
 * and one that nothing ends sounds on into what is played after the pattern. So the rows are taken apart into what each
 * note has (its instrument, how long it is, and the commands that change nothing but it) and the rest, which stays on its
 * rows whatever the blocks do: the commands for more than the voice (cutoff, filter, volume, speed), and what stands
 * before the first note. What is put together again unchanged is the same rows.
 *
 * The rules, the same for every edit:
 * - A voice plays one note at a time. A block that begins inside another ends that one there, and it ends itself where the
 *   next one begins; one that begins on the very row of another takes its place.
 * - What is not in the hand sounds as it did. A block that is taken away or moved leaves silence, the one before it is
 *   not made longer; no other block gets another instrument because the one it had it from is gone; and what sounds on
 *   over the pattern's end ends where it did.
 * - A block that goes on from the one before it, by a glide or an instrument played legato, still does when one of the two
 *   is moved: the one before it goes on to where it begins, for else it would start anew. Only the one before it made
 *   shorter, or taken away, parts them.
 * - A block's commands go with it. Where one lands on a row that has a command for more than the voice, that one stays. A
 *   slide goes as many semitones when its block is moved up or down, and a glide takes as long: their speeds are other
 *   numbers there.
 * - A block ends where it is drawn to end, at the pattern's end too: there is no row after it to let the note go on, so it
 *   is cut on the last one, two frames before that is over, just as a note after it would let it go. Where the last rows
 *   have other commands it is let go on the last one, a row early. Only one that is drawn out past the end is open, and
 *   sounds on into what comes next. In a scene that is shorter than its pattern, the end is where the scene breaks it off.
 *
 * In the samples' channel a block is a sample that starts: it is not let go, it sounds until it is over or another one
 * starts, unless it has been given an end. One that goes round is as long as a note is.
 */
import { CMD, emptyRow, NOTE_MAX, NOTE_OFF, trkShared, type TrkRow, type TrkSong } from './song';
import { RESTART_FRAMES } from './engine';
import { trkGlideSpeed, trkShapedSpeeds, trkSlideSpeeds } from './pitch';

/** a note as the piano roll edits it */
export interface TrkBlock {
  /** the row of the pattern it begins on, and the rows to where the next one begins, it is let go or the pattern ends */
  row: number; rows: number;
  /** the rows it is heard, with a part of one: fewer than `rows` where a command cuts it off or a sample is over */
  heard: number;
  note: number;
  /** the instrument it sounds with, in the samples' channel the sample: its own, or the last one before it, going round */
  ins: number;
  /** the frames after its row that it starts */
  late: number;
  /** it goes on from the one before it, with no attack of its own */
  tied: boolean;
  /** nothing ends it in the pattern, or in the part of it that the scene plays: it sounds on into what is played next */
  open: boolean;
  /** its commands, and those for more than the voice on its rows: by the rows after its start */
  cmds: readonly { at: number; cmd: number; arg: number }[];
}
/** What an edit has to know of where the pattern is played (heard.ts makes it of a song: trkRollIn). */
export interface TrkRollIn {
  /** it is played in the samples' channel; and there: how many rows a sample lasts at a note (one that goes round: Infinity) */
  samples?: boolean; lasts?: (sample: number, note: number) => number;
  /** the frames a row lasts, and those of the row it ends with (the fewest, where it is played in more than one way); where
   *  the scene's rows are not all as long, `frames` is what they are on average, and `each` has every one of them */
  frames?: number; last?: number; each?: readonly number[];
  /** the rows of the scene it is seen in, which may break it off */
  played?: number;
  /** the semitones it is moved there: no block goes higher or lower than what can be heard */
  transpose?: number;
  /** a note of what is played before the pattern sounds on into it (trkRingsIn) */
  rings?: boolean;
  /** the instrument (or the sample) its voice has as the scene begins: that of a note that names none, and goes before any
   *  in the pattern that does */
  before?: number;
  /** the instruments played legato, those with a filter of their own, and those that turn the voice's filter off */
  legato?: ReadonlySet<number>; own?: ReadonlySet<number>; off?: ReadonlySet<number>;
  /** the song's frequencies (trkFrequencies): what a slide's speeds come to */
  freq?: ArrayLike<number>;
}
/** the rows after an edit (the very same ones: nothing changed), the rows the blocks it was about begin on now, and how
 *  many of their commands had no room where they came */
export interface TrkRolled { rows: readonly TrkRow[]; at: number[]; lost: number }
/** blocks that were copied: `row` counts from the first of them, `rows` is how far they go, and `moved` the semitones that
 *  they were moved in their scene */
export interface TrkBlockClip { samples: boolean; rows: number; moved: number; blocks: { row: number; rows: number; note: number; ins: number; free: boolean; tied: boolean; open: boolean; body: [number, Cmd][]; tail: [number, Cmd][]; moving: Moving | null }[] }

interface Cmd { cmd: number; arg: number }
/** A slide of a block: the rows after its start that its commands stand on, with their frames, the frequency it goes from,
 *  and where to: so many semitones from the note when its speeds are what trkSlideSpeeds makes of that, else (null) to a
 *  frequency that is `times` the note's (0: it goes round the register, and has the speeds it has). `by`: how much of the
 *  way is gone after each of its rows, when it was not drawn to a semitone. */
interface Tune { on: number[]; frames: number[]; f: number; semis: number | null; times: number; by: number[] }
/** how the commands of a block move its pitch: its slides, and the frames a glide takes to come to it (0: it has none, or
 *  is there at once) */
interface Moving { slides: Tune[]; glide: number }
interface Part {
  row: number; rows: number; note: number;
  /** the instrument it is written with (0: none is named before it in the pattern), whether its own row names it, and the
   *  one it was heard with, which for a glide is that of the note it goes on from (0: the voice's, from before the pattern) */
  ins: number; said: boolean; had: number;
  /** a sample that nothing lets go */
  free: boolean;
  /** a `===` stands where it ends */
  off: boolean;
  /** when it goes to the end, the scene's or the pattern's: the frames of the last row after which it is cut (0: it is
   *  open) */
  shut: number;
  /** another cut lets it go before that: the one at the end is written all the same, and is its end again when the other goes */
  spare: boolean;
  /** the one it goes on from */
  from: Part | null;
  /** its commands, by the rows after its start, and those after its end, which change how it dies away */
  body: Map<number, Cmd>; tail: Map<number, Cmd>;
}

const same = (a: TrkRow, b: TrkRow): boolean => a.note === b.note && a.ins === b.ins && a.cmd === b.cmd && a.arg === b.arg;
const isNote = (r: TrkRow): boolean => r.note > 0 && r.note <= NOTE_MAX;
/** the first row with a note, or with `===` (or how many rows there are) */
const start = (rows: readonly TrkRow[]): number => { const k = rows.findIndex(r => r.note); return k < 0 ? rows.length : k; };
const lastIns = (rows: readonly TrkRow[]): number => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i].ins) return rows[i].ins; return 0; };
const within = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** how many rows before the last one the cut that ends a note can stand: further off it would come at another place as soon
 *  as the song is played faster or slower */
const BACK = 3;

const slides = (c: Cmd | undefined): boolean => c?.cmd === CMD.up || c?.cmd === CMD.down;
/** the commands that hold until the next note with an attack of its own */
const HOLDING: readonly number[] = [CMD.vibrato, CMD.ad, CMD.sr, CMD.wave, CMD.pulse];

/** a pattern's rows taken apart, changed, and put together again */
class Roll {
  parts: Part[] = [];
  private readonly rest: TrkRow[];
  private readonly samples: boolean;
  /** the pattern's first block as it was */
  private readonly first: Part | undefined;
  /** the instrument a block has that none is named before: the voice's as the scene begins, or the pattern's last one, as it
   *  goes round (the engine's first) */
  readonly round: number;
  readonly length: number;
  /** the row the scene breaks the pattern off at (or its length) */
  readonly stop: number;
  readonly frames: number;
  /** the frames of the last row after which a note that goes to the end is cut */
  readonly shut: number;
  /** the blocks that were drawn out past the end, and those that sounded on and were put there: they are to sound on */
  readonly opened = new Set<Part>();

  constructor(private readonly was: readonly TrkRow[], private readonly how: TrkRollIn = {}) {
    const n = was.length, frames = this.frames = how.frames ?? 6, last = how.last ?? frames, samples = this.samples = !!how.samples;
    this.rest = was.map(emptyRow); this.round = how.before || this.named(was) || 1; this.length = n; this.stop = Math.min(n, how.played ?? n); this.shut = Math.max(1, last - RESTART_FRAMES);
    let ins = 0, on = false;
    was.forEach((r, i) => {
      const before = this.parts[this.parts.length - 1];
      let from: Part | null = null;
      // (a number without a note says nothing to the samples' channel, and of the commands it knows only three)
      if (r.ins && (!samples || isNote(r))) ins = r.ins;
      if (r.note && on) {
        before.rows = i - before.row; on = false; before.off = !isNote(r);
        if (before.off) before.free = false; else if (this.reaches(before, before.rows, r.cmd === CMD.glide)) from = before;
      } else if (r.note === NOTE_OFF) this.rest[i].note = NOTE_OFF;
      if (isNote(r)) {
        const p: Part = { row: i, rows: n - i, note: r.note, ins, said: r.ins > 0, had: ins, free: false, off: false, shut: 0, spare: false, from, body: new Map(), tail: new Map() };
        p.free = this.plays(p);
        this.parts.push(p); on = true;
      } else this.rest[i].ins = r.ins;
      if (!r.cmd) return;
      const c = { cmd: r.cmd, arg: r.arg }, p = this.parts[this.parts.length - 1];
      if (!p || !this.its(p, i, r.cmd)) Object.assign(this.rest[i], c); else if (on) p.body.set(i - p.row, c); else p.tail.set(i - p.row - p.rows, c);
    });
    this.first = this.parts[0];
    // (a cut as the end comes: the block goes to the end, and is not open. It stands where `done` puts it: in the last row, or
    // when that has another command in one just before it)
    for (const p of this.parts) {
      const end = p.row + p.rows, here = this.frame(end - 1);
      if (p.free || (end !== n && end !== this.stop)) continue;
      let q = end - 1;
      for (const least = this.least(p, end); q > least && was[q].cmd && was[q].cmd !== CMD.cut;) q--;
      const c = p.body.get(q - p.row), arg = c ? c.arg - this.between(q, end - 1) : 0;
      if (c?.cmd !== CMD.cut || arg < Math.max(1, Math.min(here, last) - 3) || arg > Math.max(here, last)) continue;
      // (if it is this one that ends it, or would if there were none before it)
      p.body.delete(q - p.row);
      const heard = this.heard(p);
      if (heard >= p.rows || heard <= q - p.row) { p.shut = arg; p.spare = heard < p.rows; } else p.body.set(q - p.row, c);
    }
    for (const p of this.parts) p.had = this.sound(p);
  }
  /** a command on a row that a note was the last to begin before, or begins on, changes nothing but that one */
  private its(p: Part, row: number, cmd: number): boolean { return this.samples ? cmd === CMD.cut : !trkShared(cmd) || (p.row === row && this.filters(p, cmd)); }
  /** the first of the rows that the cut can stand on that ends one as the end comes. (Where the rows are shorter in another
   *  place that plays them, only the last) */
  private least(p: Part, end: number): number { return Math.max(p.row, this.shut < Math.floor(this.frame(end - 1)) - RESTART_FRAMES ? end - 1 : end - 1 - BACK); }
  /** the instrument that is named last in the rows (in the samples' channel a number without a note is none) */
  private named(rows: readonly TrkRow[]): number { return lastIns(this.samples ? rows.filter(isNote) : rows); }
  /** a filter command on a note's own row that is the note's: it says what the filter of its instrument is this time */
  private filters(p: Part, cmd: number): boolean { const k = p.ins || this.round; return cmd === CMD.filter ? !!this.how.own?.has(k) || !!this.how.off?.has(k) : cmd === CMD.cutoff && !!this.how.own?.has(k); }
  find(at: readonly number[]): Part[] { return this.parts.filter(p => at.includes(p.row)); }
  frame(row: number): number { return this.how.each?.[row] ?? this.frames; }
  /** the frames from one place of the pattern to a later one */
  between(from: number, to: number): number {
    if (!this.how.each) return (to - from) * this.frames;
    let n = 0;
    for (let i = Math.floor(from); i < to; i++) n += (Math.min(to, i + 1) - Math.max(from, i)) * this.frame(i);
    return n;
  }
  /** the rows that so many frames are, from the start of a row on */
  rowsIn(frames: number, row: number): number {
    if (!this.how.each) return frames / this.frames;
    let i = row, n = frames;
    for (; n >= this.frame(i); i++) n -= this.frame(i);
    return i - row + n / this.frame(i);
  }
  /** a block with nothing of its own yet */
  fresh(b: TrkNewBlock): Part {
    const p: Part = { ...b, said: b.ins > 0, had: b.ins, free: false, off: false, shut: this.shut, spare: false, from: null, body: new Map(), tail: new Map() };
    p.rows = within(b.rows, 1, this.brink(p) - p.row); p.free = this.plays(p) && (!this.how.lasts || b.rows >= this.lasts(p));
    return p;
  }
  /** the blocks in the hand put where they are now: what began on the same row is gone */
  lay(hand: readonly Part[]): void {
    const at = new Set(hand.map(p => p.row));
    this.parts = [...this.parts.filter(p => !hand.includes(p) && !at.has(p.row)), ...hand].sort((a, b) => a.row - b.row);
  }
  /** where the end is for it: that of what the scene plays, or of the pattern when it stands below that */
  brink(p: { row: number }): number { return p.row < this.stop ? this.stop : this.length; }
  next(p: Part): number { return this.parts[this.parts.indexOf(p) + 1]?.row ?? this.length; }
  end(p: Part): number { return p.free ? this.next(p) : Math.min(p.row + p.rows, this.next(p)); }
  /** the rows after which a cut ends it (Infinity: none does): so many frames after the cut's row, if no other cut is
   *  read before that */
  cut(p: Part): number {
    const rows = this.end(p) - p.row, cuts = [...p.body].filter(([d, c]) => c.cmd === CMD.cut && d < rows).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < cuts.length; i++) { const t = cuts[i][0] + this.rowsIn(cuts[i][1].arg, p.row + cuts[i][0]); if (!(i + 1 < cuts.length && cuts[i + 1][0] < t)) return t; }
    return Infinity;
  }
  /** the rows it is heard */
  heard(p: Part): number { return Math.min(this.end(p) - p.row, this.lasts(p), this.cut(p)); }
  /** a sample that is over by itself, and needs no end (without `lasts` that is not known of any) */
  plays(p: Part): boolean { return this.samples && (!this.how.lasts || this.lasts(p) < Infinity); }
  /** the rows a sample has in it */
  private lasts(p: Part): number {
    const n = this.samples ? this.how.lasts?.(p.ins || this.round, p.note) ?? Infinity : Infinity;
    return this.how.each && n < Infinity ? this.rowsIn(n * this.frames, p.row) : n;
  }
  /** it still sounds as a note comes that goes on from it, so many rows after it: when that starts, or two frames before, when a
   *  glide is read */
  private reaches(p: Part, rows: number, glide: boolean): boolean { const more = this.between(p.row + Math.min(this.heard(p), rows), p.row + rows); return !this.samples && (glide ? more < RESTART_FRAMES - 1e-9 : more < 1e-9); }
  /** it goes on from the note before it, if that still sounds: by a glide, or as its instrument is played legato */
  private glides(p: Part): boolean { return !this.samples && p.body.get(0)?.cmd === CMD.glide; }
  private ties(p: Part): boolean { return this.glides(p) || (!this.samples && !!this.how.legato?.has(p.had || this.round)); }
  private tied(p: Part): boolean { const a = this.parts[this.parts.indexOf(p) - 1]; return !!a && this.ties(p) && this.end(a) === p.row && this.reaches(a, p.row - a.row, this.glides(p)); }
  /** the pattern's first one goes on from a note from before the pattern, if one sounds on into it: that is let go where the
   *  pattern's first note was (seam) */
  private goesOn(p: Part): boolean { return !!this.how.rings && (p === this.first || p.row <= start(this.was)) && start(this.rest) >= p.row; }
  /** the first of the blocks that glide one into the other: its instrument is heard in them all */
  head(p: Part): Part { let k = this.parts.indexOf(p); while (k > 0 && this.glides(this.parts[k]) && this.tied(this.parts[k])) k--; return this.parts[k] ?? p; }
  /** the instrument it sounds with (0: the one the voice has as the scene begins) */
  sound(p: Part): number { const h = this.head(p); return this.glides(h) && this.goesOn(h) ? 0 : h.ins; }
  /** nothing ends it in what is played */
  open(p: Part): boolean { const brink = this.brink(p), end = this.end(p); return !p.free && end >= brink && !(p.shut && end === brink) && this.cut(p) > brink - p.row + 1e-9; }
  /** its last block sounds on over the pattern's end */
  rings(): boolean { const p = this.parts[this.parts.length - 1]; return !!p && !p.free && !p.shut && this.end(p) === this.length && this.cut(p) > this.length - p.row + 1e-9; }
  blocks(): TrkBlock[] {
    return this.parts.map(p => {
      const rows = this.end(p) - p.row, over = this.rest.slice(p.row, p.row + rows).flatMap((r, i) => (r.cmd ? [{ at: i, cmd: r.cmd, arg: r.arg }] : [])), late = p.body.get(0);
      return { row: p.row, rows, heard: this.heard(p), note: p.note, ins: this.sound(p) || this.round, late: late?.cmd === CMD.late ? late.arg : 0, tied: this.tied(p), open: this.open(p), cmds: [...[...p.body].filter(([d]) => d < rows).map(([at, c]) => ({ at, ...c })), ...over].sort((a, b) => a.at - b.at) };
    });
  }
  /** the commands of its rows, but the cut that ends one at the end: that is its length */
  effects(): TrkEffect[] {
    const out = this.rest.flatMap((r, row): TrkEffect[] => (r.cmd ? [{ row, cmd: r.cmd, arg: r.arg, of: -1, to: row + 1 }] : []));
    this.parts.forEach((p, k) => {
      let q = k + 1;
      while (this.parts[q] && this.glides(this.parts[q]) && this.tied(this.parts[q])) q++;
      for (const [d, c] of [...p.body, ...[...p.tail].map(([d, c]): [number, Cmd] => [d + p.rows, c])]) out.push({ row: p.row + d, ...c, of: p.row, to: HOLDING.includes(c.cmd) ? this.parts[q]?.row ?? this.length : p.row + d + 1 });
    });
    out.sort((a, b) => a.row - b.row);
    return out.map((e, i) => ({ ...e, to: Math.min(e.to, out.slice(i + 1).find(x => x.cmd === e.cmd)?.row ?? this.length) }));
  }
  /** a row given another command, or none */
  put(row: number, c: Cmd | null): void {
    const r = this.rest[row], p = this.parts.filter(x => x.row <= row).pop(), glided = p?.row === row && this.glides(p);
    r.cmd = r.arg = 0;
    // (a note that glides no longer has the instrument that its own row names, or the rows before it)
    if (p && glided && c?.cmd !== CMD.glide) p.had = p.ins;
    if (p) {
      // (a cut on one of the last rows, where the end would stand, is gone: the note ends as the pattern does, it does not sound on)
      const end = this.end(p);
      if (p.body.get(row - p.row)?.cmd === CMD.cut && c?.cmd !== CMD.cut && row < end && row >= this.least(p, end) && end === this.brink(p) && !p.shut && !p.free) p.shut = this.shut;
      p.body.delete(row - p.row); p.tail.delete(row - p.row - p.rows);
    }
    if (!c) return;
    const { cmd, arg } = c;
    if (!p || !this.its(p, row, cmd)) { r.cmd = cmd; r.arg = arg; } else if (row < this.end(p)) p.body.set(row - p.row, { cmd, arg }); else p.tail.set(row - p.row - p.rows, { cmd, arg });
    // (one that is let go here is not one that the next goes on from)
    if (p && cmd === CMD.cut) this.part(p);
    // (a cut that the one before it never came to, for this one began first: it goes, or it would end this one as they are tied)
    if (p?.row === row && cmd === CMD.glide && !glided) {
      const a = this.parts[this.parts.indexOf(p) - 1], z = this.parts[this.parts.length - 1];
      if (a) { if (this.end(a) === row && this.reaches(a, row - a.row, true)) for (const [d, x] of a.body) if (x.cmd === CMD.cut) a.body.delete(d); } else if (this.how.rings || this.rings()) this.rest.forEach((x, i) => { if (i < row && x.cmd === CMD.cut && this.between(i, row) - x.arg < RESTART_FRAMES) x.cmd = x.arg = 0; });
      // (and one of the last note, that comes as the pattern goes round)
      if (!a && (this.how.played ?? 0) > this.length && !z.free && this.end(z) === this.length) {
        const over = (r: number, arg: number): boolean => this.between(r, this.length) + this.between(0, row) - arg < RESTART_FRAMES;
        for (const [d, x] of z.body) if (x.cmd === CMD.cut && over(z.row + d, x.arg)) z.body.delete(d);
        if (z.shut && over(this.length - 1, z.shut)) z.shut = 0;
      }
    }
    // (where that leaves no row for what ends one at the end, or is another end, it sounds on)
    if (p?.shut && row < this.end(p) && (this.ends(p) < 0 || (cmd === CMD.cut && row === this.end(p) - 1))) p.shut = 0;
    if (p && cmd === CMD.cut) p.spare = true;
  }
  /** the row the cut stands on that ends one as the end comes (-1: there is no room for it) */
  private ends(p: Part): number {
    const end = this.end(p), least = this.least(p, end);
    let q = end - 1;
    while (q >= least && (this.rest[q].cmd || p.body.has(q - p.row))) q--;
    return q < least ? -1 : q;
  }
  /** the rows that a slide can be put on: those with no command, and not the one that a note's end needs */
  free(from: number, to: number): number[] {
    const taken = new Set(this.parts.flatMap(p => [...[...p.body.keys()].map(d => p.row + d), ...[...p.tail.keys()].map(d => p.row + p.rows + d), ...(p.shut && this.end(p) >= this.brink(p) ? [this.ends(p)] : [])]));
    return this.rest.flatMap((r, i) => (i >= from && i < to && !r.cmd && !taken.has(i) ? [i] : []));
  }
  /** how a block's pitch is moved by its commands (null: they do not) */
  moving(p: Part): Moving | null {
    if (!this.how.freq || this.samples) return null;
    const all: Tune[] = [], rows = this.end(p) - p.row, at = this.key(p), note = this.pitch(at), glide = this.takes(p);
    let run: Tune | null = null, cmd = 0, f = note;
    for (let d = 0; d < rows; d++) {
      const c = p.body.get(d);
      if (slides(c)) { if (!run || c!.cmd !== cmd) all.push(run = { on: [], frames: [], f: 0, semis: null, times: 0, by: [] }); run.on.push(d); cmd = c!.cmd; } else if (!c && !this.rest[p.row + d].cmd) run = null;
    }
    // (slides that start on the way of a glide: from where is not said by the note)
    if (all.length && this.between(p.row, p.row + all[0].on[0]) < glide) return { slides: [], glide };
    for (const t of all) {
      const n = t.frames = t.on.map(d => this.frame(p.row + d)), was = t.on.map(d => p.body.get(d)!.arg), far = this.ways(p, t.on, n), to = f + far[far.length - 1], semis = Math.round(12 * Math.log2(Math.max(1, to) / note)), goal = this.pitch(at + semis);
      if (goal && trkSlideSpeeds(goal - f, n).every((a, i) => a === was[i])) t.semis = semis;
      else if (to > 0 && to <= 0xffff && to !== f) { t.times = to / note; t.by = far.map(x => x / (to - f)); }
      t.f = f; f = to;
    }
    return all.length || glide ? { slides: all, glide } : null;
  }
  /** the place of a block's note in the frequencies, and a frequency there */
  private key(p: Part): number { return p.note - 1 + (this.how.transpose ?? 0); }
  private pitch(at: number): number { return at >= -16 && at < 112 ? this.how.freq![at & 0x7f] : 0; }
  /** how far the slides on some rows of a block have gone after each of them */
  private ways(p: Part, on: readonly number[], n = on.map(d => this.frame(p.row + d))): number[] { let far = 0; return on.map((d, i) => { const c = p.body.get(d); return far += slides(c) ? (c!.cmd === CMD.up ? 4 : -4) * n[i] * c!.arg : 0; }); }
  /** how far a block's pitch is from the one it glides from */
  private far(p: Part): number { const a = this.parts[this.parts.indexOf(p) - 1], on = [...a.body.keys()].filter(d => d < this.end(a) - a.row); return this.pitch(this.key(a)) + (this.ways(a, on).pop() ?? 0) - this.pitch(this.key(p)); }
  /** the frames a glide takes to come to a block */
  private takes(p: Part): number { const c = p.body.get(0); return this.glides(p) && c!.arg && this.tied(p) ? Math.ceil(Math.abs(this.far(p)) / 4 / c!.arg) : 0; }
  /** a block that was moved, with the slides it had: they go as many semitones from where it is now */
  retune(p: Part, { slides: all }: Moving): void {
    const at = this.key(p), note = this.pitch(at);
    let f = note;
    for (const t of all) {
      const on = t.on.filter(d => slides(p.body.get(d))), n = on.map(d => this.frame(p.row + d)), goal = t.semis !== null ? this.pitch(at + t.semis) : Math.min(0xffff, Math.round(t.times * note)), way = goal - f;
      // (from the same frequency in as many frames it is as it was)
      if (goal && on.length === t.on.length && !(f === t.f && n.every((k, i) => k === t.frames[i]))) {
        if (t.semis !== null) trkSlideSpeeds(way, n).forEach((arg, i) => { if (arg) p.body.set(on[i], { cmd: way > 0 ? CMD.up : CMD.down, arg }); else p.body.delete(on[i]); });
        // (one that was drawn to no semitone has a speed on each of its rows still, as much faster on one than on another)
        else trkShapedSpeeds(way, n, t.by).forEach((arg, i) => p.body.set(on[i], { cmd: way > 0 ? CMD.up : CMD.down, arg }));
      }
      f += this.ways(p, on, n).pop() ?? 0;
    }
  }
  /** and with the glide to it: that takes as long as it did, from where the one before it is now */
  reglide(p: Part, { glide }: Moving): void {
    const now = glide && this.takes(p);
    if (now && now !== glide) p.body.set(0, { cmd: CMD.glide, arg: Math.max(1, trkGlideSpeed(this.far(p), glide)) });
  }
  /** the one after it no longer goes on from it */
  part(p: Part): void { for (const q of this.parts) if (q.from === p) q.from = null; }
  /** one that is let go keeps to what is played: it ends where the scene breaks it off, and a cut that would come after that
   *  is none */
  close(p: Part): void {
    const room = this.brink(p) - p.row;
    for (const [d, c] of p.body) if (c.cmd === CMD.cut && d + this.rowsIn(c.arg, p.row + d) >= room) { p.body.delete(d); p.free = false; }
    p.shut = this.shut; p.rows = Math.min(p.rows, room);
  }
  /** another instrument, or sample: one that goes round is let go where the one before it was over */
  give(p: Part, ins: number): void {
    const rows = Math.max(1, Math.ceil(this.heard(p) - 1e-9)), free = p.free;
    p.ins = p.had = ins; p.said = true;
    if (free && !this.plays(p)) { p.free = false; p.rows = rows; this.close(p); }
  }
  /** a block made so many rows long from where it is now, to the end at the most, and what cut it is gone (`on`: it is drawn
   *  out past the end, to sound on there) */
  size(p: Part, n: number, on = false): void {
    const room = this.brink(p) - p.row, lasts = this.lasts(p);
    for (const [d, c] of p.body) if (c.cmd === CMD.cut) p.body.delete(d);
    // (a sample that is to last as long as there is of it needs no end)
    p.free = this.plays(p) && lasts < Infinity && (on || n >= lasts);
    p.rows = within(n, 1, room); p.shut = on ? 0 : this.shut;
    if (on && !p.free) this.opened.add(p);
  }

  /** the rows, with the blocks as they are now; `hand`: those the edit was about */
  done(hand: readonly Part[] = []): TrkRolled {
    const n = this.length, out = this.rest.map(r => ({ ...r })), first = this.parts[0]?.row ?? n;
    // (commands for a note from before the pattern are not for one that begins before them now)
    for (let i = first; i < n; i++) if (this.samples ? out[i].cmd === CMD.cut : !trkShared(out[i].cmd)) out[i].cmd = out[i].arg = 0;
    // (a glide that has no room for its command is none any more)
    let lost = 0;
    for (const p of this.parts) if (this.glides(p) && out[p.row].cmd) { p.body.delete(0); lost++; }
    // (one that went on from the one before it still does)
    this.parts.forEach((p, k) => {
      const a = this.parts[k - 1];
      if (!a || p.from !== a || !this.ties(p) || (this.end(a) === p.row && this.reaches(a, p.row - a.row, this.glides(p)))) return;
      for (const [d, c] of a.body) if (c.cmd === CMD.cut) a.body.delete(d);
      a.rows = p.row - a.row;
    });
    let pick = 0, i = 0;
    const loose: TrkRow[] = [];
    this.parts.forEach((p, k) => {
      // (a cut that has no room in its row is a note let go on the row after it)
      for (const [d, c] of p.body) if (c.cmd === CMD.cut && p.row + d < n && out[p.row + d].cmd) { const rows = d + Math.max(1, Math.ceil(this.rowsIn(c.arg, p.row + d) - 1e-9)); p.body.delete(d); if (p.free || rows < p.rows) { p.rows = rows; p.free = false; } }
      const next = this.next(p), end = this.end(p), sounds = !p.free && this.heard(p) >= end - p.row, r = out[p.row];
      for (; i < p.row; i++) if (out[i].ins && !this.samples) pick = out[i].ins;
      // (a glide has the instrument of the note it goes on from, whatever is written: that of one from before the pattern too;
      // and one that goes on from none any more is to sound with what it had)
      const glide = this.glides(p) && (k ? this.tied(p) : this.goesOn(p)), own = glide ? p.ins : p.had, ins = own || (pick ? this.round : 0), bare = !r.cmd;
      for (let q = p.row; q < end; q++) out[q].note = 0;
      r.note = p.note; r.ins = (p.said && own === p.ins) || (ins !== pick && !glide) ? ins : 0; i = p.row + 1;
      if (r.ins) pick = r.ins; else if (!pick && !glide) loose.push(r);
      if (end < next && (sounds || (p.off && !p.free))) out[end].note = NOTE_OFF;
      const give = (at: number, c: Cmd): boolean => { if (out[at].cmd) return false; Object.assign(out[at], c); return true; };
      for (const [d, c] of p.body) if (p.row + d < end && !give(p.row + d, c)) lost++;
      if (end === p.row + p.rows) for (const [d, c] of p.tail) if (end + d < next) give(end + d, c);
      if (p.shut && (sounds || p.spare) && (end === this.brink(p) || end === n)) {
        // (the last row has another command: from one of the rows just before it, so many frames later. Where they have one too,
        // or the rows are shorter in another place that plays them, the note is let go on the last row. One that has no other
        // gives up its own command for its end, but for a glide; when that is not its own it sounds on, and the pattern's
        // beginning lets it go)
        // (where another cut has let it go before that, only a row after it)
        const own = bare ? p.body.get(0)?.cmd : undefined, least = Math.max(this.least(p, end), sounds ? 0 : p.row + Math.ceil(this.heard(p) - 1e-9)), cut = (q: number): Cmd => ({ cmd: CMD.cut, arg: Math.round(p.shut + this.between(q, end - 1)) });
        let q = end - 1;
        while (q >= least && !give(q, cut(q))) q--;
        if (q >= least || !sounds) return;
        if (end - 1 > p.row) out[end - 1].note = NOTE_OFF; else if (own && own !== CMD.glide) { Object.assign(r, cut(p.row)); lost++; } else p.shut = 0;
      }
    });
    // (no instrument is named before it, and it has the pattern's last one, as that goes round: which one that is may have
    // changed)
    if (loose.length && this.round === (this.named(this.was) || 1) && this.named(out) !== this.named(this.was)) loose[0].ins = this.round;
    this.seam(out);
    const rows = out.every((r, k) => same(r, this.was[k])) ? this.was : out.map((r, k) => (same(r, this.was[k]) ? this.was[k] : r));
    return { rows, at: hand.map(p => p.row).sort((a, b) => a - b), lost };
  }
  /** Before the pattern's first note is what sounds on from before it: the pattern's own last block as it goes round, or
   *  another pattern's. It ends where it did, and where it was still it stays still: a note let go there. */
  private seam(out: TrkRow[]): void {
    const p = this.parts[0];
    // (the first note is one that goes on from that one: then it goes on to it)
    if (p && p === this.first && this.ties(p)) return;
    const rang = this.how.rings || new Roll(this.was, this.how).rings(), stop = rang ? start(this.was) : 0;
    if ((this.how.rings || (this.rings() && !this.opened.has(this.parts[this.parts.length - 1]))) && start(out) > stop) out[stop].note = NOTE_OFF;
  }
}

/** The blocks of a pattern, one after another. */
export const trkBlocks = (rows: readonly TrkRow[], how?: TrkRollIn): TrkBlock[] => new Roll(rows, how).blocks();

/** a command as the roll shows it, an effect */
export interface TrkEffect {
  /** the row it stands on */
  row: number; cmd: number; arg: number;
  /** the row that the note begins on it is for, also as that dies away (-1: it is for more than the voice, or for a note from
   *  before the pattern) */
  of: number;
  /** the row it holds to: the next one, or where a note begins anew or another command says the same thing again */
  to: number;
}
/** The effects of a pattern, one after another: the commands of its rows, but the cut that ends a note as the pattern does. */
export const trkEffects = (rows: readonly TrkRow[], how?: TrkRollIn): TrkEffect[] => new Roll(rows, how).effects();
/** Rows given other commands (`cmd` 0: none), one after another. A note that ends as the pattern does has its end on another
 *  row then, or sounds on where there is none left for it. */
export function trkPutEffects(rows: readonly TrkRow[], put: readonly { row: number; cmd: number; arg: number }[], how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how);
  for (const c of put) if (rows[c.row]) s.put(c.row, c.cmd ? c : null);
  return s.done();
}
/** a slide as it is drawn: from the row it begins on to the one it is over by, and the frequency register it comes to;
 *  `late`: where even the slowest slide is too fast for so long a time it begins later, and is not over sooner. `was`: one that
 *  there was, by its commands and the register it went from (null: wherever it begins now they stay as they are) */
export interface TrkSlide { from: number; to: number; f: number; late?: boolean; was?: { f: number | null; cmds: readonly { row: number; cmd: number; arg: number }[] } }
/** Slides drawn: the commands on the rows `off` go, and from the register `f` on one slide comes after the other, each to as
 *  near its place as the rows can say. Rows with other commands are passed over: the pitch stands still there. One that there
 *  was is as it was where it begins at the same register, and at another it goes to its place in the shape it had. `f` of what
 *  comes back: the registers they come to. */
export function trkDrawSlides(rows: readonly TrkRow[], off: readonly number[], f: number, draw: readonly TrkSlide[], how?: TrkRollIn): TrkRolled & { f: number[] } {
  const s = new Roll(rows, how), came: number[] = [];
  let at = f;
  for (const row of off) if (rows[row]) s.put(row, null);
  for (const { from, to, f: goal, late, was } of draw) {
    const ways = (was?.cmds ?? []).map(c => (c.cmd === CMD.up ? 4 : -4) * s.frame(c.row) * c.arg), far = ways.reduce((a, b) => a + b, 0);
    if (was && (was.f === null || was.f === at || !far)) { for (const { row, cmd, arg } of was.cmds) s.put(row, { cmd, arg }); at += far; came.push(at); continue; }
    const way = goal - at, on = s.free(from, to), n = on.map(r => s.frame(r)), speeds = (rows: readonly number[], v: readonly number[], frames: readonly number[]): void => rows.forEach((row, i) => { if (v[i]) s.put(row, { cmd: way > 0 ? CMD.up : CMD.down, arg: v[i] }); at += (way > 0 ? 4 : -4) * frames[i] * v[i]; });
    const straight = trkSlideSpeeds(way, n, late), n0 = was?.cmds.map(c => s.frame(c.row)) ?? [];
    // (one that was straight is that still, and one that has nowhere to go any more is none; and with so short a way to go that
    // the slowest on each of its rows are too much it is straight, on fewer rows)
    let gone = 0;
    const bent = was && straight.some(v => v) && trkSlideSpeeds(far, n0).some((v, i) => v !== was.cmds[i].arg) ? trkShapedSpeeds(way, n0, ways.map(w => (gone += w) / far)) : null, over = bent ? bent.reduce((a, v, i) => a + 4 * n0[i] * v, 0) - Math.abs(way) : 0;
    if (was && bent && over <= 2 * Math.max(...n0)) speeds(was.cmds.map(c => c.row), bent, n0); else speeds(on, straight, n);
    came.push(at);
  }
  return { ...s.done(), f: came };
}

/** a block that is drawn (in the samples' channel with `rows` Infinity: as long as there is of the sample) */
export interface TrkNewBlock { row: number; rows: number; note: number; ins: number }
/** A block more. */
export function trkDrawBlock(rows: readonly TrkRow[], b: TrkNewBlock, how?: TrkRollIn): TrkRolled {
  if (!rows[b.row] || b.note < 1 || b.note > NOTE_MAX) return { rows, at: [], lost: 0 };
  const s = new Roll(rows, how), p = s.fresh(b);
  s.lay([p]);
  return s.done([p]);
}
/** A run of blocks alike, one every so many rows, from the one at `b` to the one that has the row `to` before the next
 *  (which can lie before it): in place of all that begins where they are. In the samples' channel what is there stays, and
 *  they are put where nothing begins: so hats are drawn over a beat. */
export function trkPaintBlocks(rows: readonly TrkRow[], b: TrkNewBlock, every: number, to: number, how?: TrkRollIn): TrkRolled {
  if (!rows[b.row] || b.note < 1 || b.note > NOTE_MAX) return { rows, at: [], lost: 0 };
  const s = new Roll(rows, how), n = Math.max(1, every), last = Math.floor((within(to, 0, s.brink(b) - 1) - b.row) / n), hand: Part[] = [], stay = how?.samples ? s.parts : [];
  for (let k = Math.min(0, last); k <= Math.max(0, last); k++) { const row = b.row + k * n; if (rows[row] && !stay.some(p => p.row === row)) hand.push(s.fresh({ ...b, row })); }
  if (!hand.length) return { rows, at: [], lost: 0 };
  if (!how?.samples) s.parts = s.parts.filter(p => p.row < hand[0].row || p.row >= Math.min(s.brink(b), hand[hand.length - 1].row + n));
  s.lay(hand);
  return s.done(hand);
}
/** Blocks taken away, given by the rows they begin on. */
export function trkEraseBlocks(rows: readonly TrkRow[], at: readonly number[], how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), hand = s.find(at);
  s.parts = s.parts.filter(p => !hand.includes(p));
  return s.done();
}
/** how long a block is to be: its rows, and whether it was drawn out past the end, to sound on there */
export interface TrkLong { rows: number; open: boolean }
/** what is done to blocks that are held: rows on, semitones up (with `lanes` steps in that list of instruments, the lowest
 *  first, and `pitch` the semitones), and for each of them how long it is to be (null: as long as it was) */
export interface TrkMoved { by?: number; up?: number; pitch?: number; lanes?: readonly number[]; long?: readonly (TrkLong | null)[] }
/** Blocks moved together, as far as all of them have room for, and made longer or shorter: to the next one's beginning at the
 *  most. One that comes to the end is let go there, but for one that sounded on past it, or was drawn out past it: it does
 *  so wherever it comes to the end again. */
export function trkMoveBlocks(rows: readonly TrkRow[], at: readonly number[], m: TrkMoved, how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), hand = s.find(at), { by = 0, up = 0, pitch = 0, lanes, long = [] } = m, moved = how?.transpose ?? 0, moving = hand.map(p => s.moving(p));
  if (!hand.length) return { rows, at: [], lost: 0 };
  const was = hand.map(p => ({ open: s.open(p), rows: Math.min(s.brink(p) - p.row, Math.ceil(s.heard(p) - 1e-9)) })), last = hand[hand.length - 1];
  /** so many steps, as far as all of them have room for between two heights */
  const room = (n: number, at: readonly number[], low: number, high: number): number => within(n, Math.min(0, low - Math.min(...at)), Math.max(0, high - Math.max(...at)));
  const on = within(by, -hand[0].row, s.brink(last) - 1 - last.row), turn = room(lanes ? pitch : up, hand.map(p => p.note), Math.max(1, 1 - moved), Math.min(NOTE_MAX, NOTE_MAX - moved));
  // (another sample first: how long one was is seen where it was)
  if (lanes) { const lane = hand.map(p => Math.max(0, lanes.indexOf(p.ins || s.round))), dy = room(up, lane, 0, Math.max(0, lanes.length - 1)); if (dy) hand.forEach((p, i) => s.give(p, lanes[lane[i] + dy])); }
  hand.forEach((p, i) => {
    p.row += on; p.note += turn;
    const to = long[i], w = was[i], most = s.brink(p) - p.row;
    // (as long as it was. But a sample that is over by itself can be heard longer at another place than where it was)
    if (!to || (to.rows === w.rows && to.open === w.open && !(on && p.free))) { if (on && !w.open) s.close(p); return; }
    if (to.rows < w.rows) s.part(p);
    if (!to.open || to.rows < most) s.size(p, to.rows); else if (w.open) p.rows = Math.max(p.rows, most); else s.size(p, most, true);
  });
  if (on || turn) hand.forEach((p, i) => { if (moving[i]) s.retune(p, moving[i]!); });
  s.lay(hand);
  if (on || turn) hand.forEach((p, i) => { if (moving[i]) s.reglide(p, moving[i]!); });
  return s.done(hand);
}
/** Blocks made so many rows long, to the next one's beginning at the most (null: just as far as that). */
export function trkSizeBlocks(rows: readonly TrkRow[], at: readonly number[], n: number | null, how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), hand = s.find(at);
  for (const p of hand) {
    const room = Math.min(s.brink(p), s.next(p)) - p.row, to = n === null ? room : within(Math.round(n), 1, room);
    if (to < room) s.part(p);
    if (to !== Math.min(s.brink(p) - p.row, s.heard(p))) s.size(p, to);
  }
  return s.done(hand);
}
/** the commands that say how a note sounds from their row on, those that say most of it first */
const LASTING = [CMD.wave, CMD.sr, CMD.ad, CMD.pulse, CMD.filter, CMD.cutoff, CMD.vibrato];
/** A block cut in two at a row it is heard on: two of the same note, that sound alike. */
export function trkSplitBlock(rows: readonly TrkRow[], at: number, row: number, how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), [p] = s.find([at]), d = row - at;
  if (!p || d < 1 || d >= s.heard(p)) return { rows, at: p ? [at] : [], lost: 0 };
  // (a cut that is written before that place and comes after it is the second one's)
  const cut = s.cut(p);
  for (const [k, c] of p.body) if (k < d && c.cmd === CMD.cut) p.body.delete(k);
  const left = s.cut(p) === cut ? 0 : Math.round(s.between(row, at + cut));
  const q: Part = { ...p, row, rows: p.rows - d, from: null, body: new Map([...p.body].flatMap(([k, c]): [number, Cmd][] => (k > d || (k === d && c.cmd !== CMD.glide && c.cmd !== CMD.late) ? [[k - d, c]] : []))) };
  const before = [...p.body].filter(([k]) => k < d).sort((a, b) => b[0] - a[0]).map(([, c]) => c), lasts = LASTING.map(cmd => before.find(c => c.cmd === cmd)).find(c => c);
  if (left) {
    let k = Math.ceil(s.rowsIn(left, row) - 1e-9) - 1;
    if (row + k + 1 < s.next(p) && Math.abs(s.between(row, row + k + 1) - left) < 0.5) { q.rows = k + 1; q.free = false; }
    else { while (k > 0 && q.body.has(k)) k--; q.body.set(k, { cmd: CMD.cut, arg: Math.round(left - s.between(row, row + k)) }); }
  }
  // (in the pattern's last row there is room for its end alone)
  if (lasts && !q.body.has(0) && !(q.shut && q.rows === 1)) q.body.set(0, lasts);
  for (const x of s.parts) if (x.from === p) x.from = q;
  p.rows = d; p.tail = new Map();
  for (const k of p.body.keys()) if (k >= d) p.body.delete(k);
  s.lay([p, q]);
  return s.done([p, q]);
}
/** Blocks that follow each other made one: the first one's note, as long as all of them. */
export function trkJoinBlocks(rows: readonly TrkRow[], at: readonly number[], how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), hand = s.find(at), left: Part[] = [];
  let to: Part | null = null;
  for (const p of s.parts.slice()) {
    if (!hand.includes(p)) { to = null; continue; }
    if (!to) { left.push(to = p); continue; }
    const end = s.end(p);
    s.parts.splice(s.parts.indexOf(p), 1);
    for (const x of s.parts) if (x.from === p) x.from = to;
    for (const [d, c] of to.body) if (c.cmd === CMD.cut) to.body.delete(d);
    // (the commands inside the others go on where they were, but for those that say how a note begins)
    for (const [d, c] of p.body) if (c.cmd !== CMD.late && c.cmd !== CMD.glide) to.body.set(p.row + d - to.row, c);
    to.rows = end - to.row; to.free = p.free && s.plays(to); to.off = p.off; to.shut = p.shut; to.spare = p.spare; to.tail = p.tail;
    if (p.free && !to.free) s.close(to);
  }
  return s.done(left);
}
/** Blocks given an instrument, in the samples' channel a sample. One that glides from the note before it sounds with that
 *  one's: so it is given to the first of them. */
export function trkBlocksInstrument(rows: readonly TrkRow[], at: readonly number[], ins: number, how?: TrkRollIn): TrkRolled {
  const s = new Roll(rows, how), hand = s.find(at);
  for (const p of new Set(hand.map(p => s.head(p)))) if (p.ins !== ins) s.give(p, ins);
  return s.done(hand);
}

/** Blocks copied, with their instruments and commands. */
export function trkCopyBlocks(rows: readonly TrkRow[], at: readonly number[], how?: TrkRollIn): TrkBlockClip {
  const s = new Roll(rows, how), hand = s.find(at), from = hand[0]?.row ?? 0;
  const blocks = hand.map((p, i) => {
    // (as long as it is heard: what is written after a cut has ended it comes after its end, but for a sample's own end)
    const n = Math.max(1, Math.ceil(Math.min(s.brink(p) - p.row, s.heard(p)) - 1e-9)), cuts = (c: Cmd): boolean => p.free && c.cmd === CMD.cut, tail = [...[...p.body].map(([d, c]): [number, Cmd] => [d - n, c]), ...[...p.tail].map(([d, c]): [number, Cmd] => [d + p.rows - n, c])];
    return { row: p.row - from, rows: n, note: p.note, ins: s.sound(p) || s.round, free: p.free, tied: i > 0 && p.from === hand[i - 1], open: s.open(p), body: [...p.body].filter(([d, c]) => d < n || (d === n && cuts(c))), tail: tail.filter(([d, c]) => d >= 0 && !(d === 0 && cuts(c))), moving: s.moving(p) };
  });
  return { samples: !!how?.samples, rows: Math.max(0, ...blocks.map(b => b.row + b.rows)), moved: how?.transpose ?? 0, blocks };
}
/** What was copied, for another place: it sounds there as it did where it is moved other semitones too, or as near that as
 *  there is room for. */
export function trkClipIn(clip: TrkBlockClip, how?: TrkRollIn): TrkBlockClip {
  const moved = how?.transpose ?? 0;
  if (clip.samples || moved === clip.moved || !clip.blocks.length) return clip;
  const notes = clip.blocks.map(b => b.note), low = Math.max(1, 1 - moved), high = Math.min(NOTE_MAX, NOTE_MAX - moved), up = within(clip.moved - moved, low - Math.min(...notes), high - Math.max(...notes));
  return { ...clip, moved, blocks: clip.blocks.map(b => ({ ...b, note: within(b.note + up, low, high) })) };
}
/** What was copied, put from a row on, as far as the pattern goes, or the part of it that the scene plays: in place of the
 *  blocks that begin where it goes. One that sounded on into what was played next does so again where it goes to the end. */
export function trkPasteBlocks(rows: readonly TrkRow[], row: number, clip: TrkBlockClip, how?: TrkRollIn): TrkRolled {
  // (an instrument's number is another thing than a sample's)
  if (clip.samples !== !!how?.samples || !rows[row]) return { rows, at: [], lost: 0 };
  const s = new Roll(rows, how), end = s.brink({ row }), hand: Part[] = [], all: (Moving | null)[] = [];
  for (const { tied, open, moving, ...b } of trkClipIn(clip, how).blocks) if (row + b.row < end) {
    const on = open && row + b.row + b.rows >= end;
    const p: Part = { ...b, row: row + b.row, rows: Math.min(b.rows, end - row - b.row), said: true, had: b.ins, off: false, shut: 0, spare: false, from: (tied && hand[hand.length - 1]) || null, body: new Map(b.body), tail: new Map(b.tail) };
    p.free &&= s.plays(p);
    hand.push(p); all.push(how?.freq ? moving : null);
    if (on) s.opened.add(p); else s.close(p);
  }
  s.parts = s.parts.filter(p => p.row < row || p.row >= Math.min(end, row + clip.rows));
  hand.forEach((p, i) => { if (all[i]) s.retune(p, all[i]!); });
  s.lay(hand);
  hand.forEach((p, i) => { if (all[i]) s.reglide(p, all[i]!); });
  return s.done(hand);
}
/** How far on a copy of something so long is put, so that it stands in the same place of the beat or the bar: a beat or
 *  two, or one bar, two, four or eight, the shortest that has room for it. */
export function trkSpan(rows: number, beat: number, bar: number): number {
  return [beat, 2 * beat, bar, 2 * bar, 4 * bar, 8 * bar].filter(n => n >= rows && (n <= bar || n % bar === 0)).sort((a, b) => a - b)[0] ?? Math.ceil(rows / bar) * bar;
}

/** what putting blocks on the grid did: how many moved, and how many are still beside it, as others are on their lines or
 *  (`past` of them) the end comes before the nearest one */
export interface TrkQuantized extends TrkRolled { moved: number; left: number; past: number }
/**
 * Quantize: each block (`at`: those that begin on these rows; null: all) begins on the nearest line of the grid, and one
 * just between two on the earlier, as a note that is played by hand comes late rather than early. They stay in the same
 * order, and as a voice plays one at a time two never get the same line: then the one that has the shorter way gets it,
 * and the other stays where it is. A block keeps its length, but one that went on to the next, or to the pattern's end,
 * still does.
 */
export function trkQuantize(rows: readonly TrkRow[], at: readonly number[] | null, grid: number, how?: TrkRollIn): TrkQuantized {
  const s = new Roll(rows, how), all = s.parts.slice(), hand = at ? s.find(at) : all, n = s.length;
  const late = (p: Part): number => { const c = p.body.get(0); return c?.cmd === CMD.late ? Math.min(0.99, s.rowsIn(c.arg, p.row)) : 0; };
  // the ways a block can go, and what each costs: to stay beside the grid most of all, then how far it is
  const ways = all.map(p => {
    if (!hand.includes(p)) return [{ to: p.row, cost: 0 }];
    const x = p.row + late(p), under = Math.floor(x / grid) * grid, lines = [under, under + grid].filter(l => l < s.brink(p) && Math.abs(l - x) <= grid / 2 + 1e-9);
    return [...lines.map(to => ({ to, cost: Math.abs(to - x) + (to > x ? 0.01 : 0) })), ...(lines.includes(p.row) ? [] : [{ to: p.row, cost: 10_000 }])];
  });
  const best: { cost: number; from: number }[][] = [];
  ways.forEach((w, i) => best.push(w.map(x => {
    let cost = i ? Infinity : x.cost, from = -1;
    if (i) best[i - 1].forEach((b, k) => { if (ways[i - 1][k].to < x.to && b.cost + x.cost < cost) { cost = b.cost + x.cost; from = k; } });
    return { cost, from };
  })));
  const to: number[] = [];
  for (let i = all.length - 1, k = -1; i >= 0; i--) { if (k < 0) k = best[i].reduce((m, b, j) => (b.cost < best[i][m].cost ? j : m), 0); to[i] = ways[i][k].to; k = best[i][k].from; }
  const was = all.map((p, i) => ({ on: s.end(p) === (all[i + 1]?.row ?? n), end: s.end(p) === s.brink(p), open: s.open(p), late: late(p) > 0, moving: s.moving(p) }));
  let moved = 0, left = 0, past = 0;
  all.forEach((p, i) => {
    if (hand.includes(p)) {
      if (to[i] % grid) { left++; if (ways[i].length === 1) past++; } else { if (to[i] !== p.row || was[i].late) moved++; if (was[i].late) p.body.delete(0); }
      if (was[i].on) p.rows = (to[i + 1] ?? n) - to[i]; else if (was[i].end) p.rows = s.brink(p) - to[i];
    }
    const goes = to[i] !== p.row;
    p.row = to[i];
    if (goes && !was[i].open) s.close(p);
    if (goes && was[i].moving) s.retune(p, was[i].moving!);
  });
  return { ...s.done(hand), moved, left, past };
}
/** The grids that suit a song's beat, in rows: the parts of a beat (the smallest is a row), the beat and the bar. */
export function trkGrids(beat: number, bar: number): { rows: number; name: string }[] {
  const parts = Array.from({ length: beat }, (_, i) => i + 1).filter(r => beat % r === 0), few = parts.length > 4 ? [parts[0], ...parts.slice(-3)] : parts;
  return [...few.map(rows => ({ rows, name: rows === beat ? 'Beat' : `1/${beat / rows} beat` })), ...(bar > beat ? [{ rows: bar, name: 'Bar' }] : [])];
}

/** A pattern given other rows. */
export function trkSetRows(song: TrkSong, pattern: number, rows: readonly TrkRow[]): TrkSong {
  const p = song.patterns[pattern];
  return !p || (rows.length === p.rows.length && rows.every((r, i) => same(r, p.rows[i]))) ? song : { ...song, patterns: song.patterns.map((x, i) => (i === pattern ? { ...p, rows: rows.slice() } : x)) };
}
