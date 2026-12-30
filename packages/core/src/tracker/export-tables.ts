/* A SidTracker song as the tables its 6510 player reads (spec 10.10). export-source.ts writes them out with the player,
 * player-6510.ts makes the files of them, and decode-sid.ts reads them back.
 *
 *  - Each channel has an order list: a pattern, the semitones it is moved, and how many times more it is played. A
 *    scene's shorter patterns are repeated to its length, and a pattern that does not fit in it is cut: the part played
 *    is a pattern of its own. A cell with no pattern is a pattern too, of a note let go and nothing after it. So all
 *    channels' lists are the same number of rows long, and need no count of rows to stay in step.
 *  - A pattern is packed a row at a time: a command and its argument, an instrument, and then the note or the number
 *    of rows with nothing in them. What a row does not have takes no byte.
 *  - The steps of all instruments are in one table and the segments of their curves in another, each with the number of
 *    the one that comes after it. Two instruments with the same steps or the same curve have it once. A number is a
 *    byte: what is more than one table has room for goes in another, and the instrument says which is its own (`stepPart`, …).
 *  - The movements of a pattern are a stream of what changes in them, frame by frame (export-moves.ts). Its first two bytes
 *    say which one it has.
 *
 * What the song does not use is left out: patterns in no scene, instruments no row names, and the code of the player
 * for what no instrument and no row asks for (`uses`).
 */
import { trkLaneFrames, trkMoveStream, trkSongTimes, type TrkLaneFrames } from './export-moves';
import { TRK_MOVE_KINDS, trkIsFilterMove, type TrkMoveKind } from './moves';
import { BEND_MAX, CMD, isEmptyRow, NOTE_MAX, NOTE_OFF, sampleNibbles, samplePeriod, SPEED_MIN, trkBends, trkClock, trkStepFilter, trkVoices, type TrkCurve, type TrkInstrument, type TrkRow, type TrkSong } from './song';

/** the version of the player's tables, after its signature: the second when steps or curves are in more tables than one,
 *  the third when a song has late notes, instruments with fine tuning, or more than 63 of them (`MORE`: which), the fourth
 *  when instruments have a pitch curve (it may have all of that too), the fifth when patterns have movements (and that),
 *  the sixth when steps have a filter of their own (and any of that) */
export const TRK_PLAYER_VERSION = 1, TRK_PLAYER_PARTS = 2, TRK_PLAYER_MORE = 3, TRK_PLAYER_BEND = 4, TRK_PLAYER_MOVES = 5, TRK_PLAYER_STEP_FILTERS = 6;
/** the newest of them */
export const TRK_PLAYER_NEWEST = TRK_PLAYER_STEP_FILTERS;
/** what the versions from the third on say they have: more tables than one, the instruments' fine tuning, and (from the
 *  fifth on) their pitch curves */
export const MORE = { parts: 1, tune: 2, bend: 4 } as const;
/** the steps, the pulse width's segments, the cutoff's and the pitch's that a table has room for: an instrument's filter is
 *  its segment and one, and two values of that are taken (its pitch curve too, and one) */
export const STEPS_ROOM = 255, PULSES_ROOM = 255, CUTOFFS_ROOM = 253, BENDS_ROOM = 255;
/** the player's signature, at its load address + 6 */
export const TRK_SIGNATURE = 'MSTRK';

/** a packed pattern's bytes: 0-95 a note, 96 the gate let go, 97-126 so many rows with no note (1-30), 127 its end; from
 *  $80 an instrument ($80 itself: its number is in the byte after), from $c0 a command with its argument after it. $c0
 *  itself is at the beginning of each voice's pattern in a song with movements: the byte after it says which it has, from 1 */
export const PACK = { off: 96, run: 97, runMax: 30, end: 127, ins: 0x80, insMax: 63, cmd: 0xc0 } as const;
/** an order list's end, with the address it goes on from after it */
export const ORDER_LOOP = 0xff;
/** bit 7 of an order's semitones: a byte with the times it is played more comes after it */
export const ORDER_REPEAT = 0x80;
/** the last handle of a curve that goes round, when it cannot be told from the segment before it (never played) */
export const LAST_HANDLE = 0xff;
/** an instrument's flags: a note of it goes on with the envelope; the envelope emptied before it; the test bit first;
 *  its pulse curve goes on over notes */
export const INS = { legato: 0x80, hard: 0x40, goesOn: 0x02, test: 0x01 } as const;
/** an instrument's filter, where it has no curve of its own (else the curve's first segment and one) */
export const FILTER_OFF = 0, FILTER_JOIN = 0xff;

/** a row of a channel's order list */
export interface TrkOrderEntry { pattern: number; transpose: number; repeat: number }
export interface TrkOrder { entries: TrkOrderEntry[]; loop: number }
/** (`through`: what the filter lets through while it lasts, 0: it does not say it) */
export interface TrkTableStep { wave: number; pitch: number; left: number; next: number; through: number; of: string }
/** a segment of a curve: its value at the start, what is added each frame, its frames (0: held) and what comes after it */
export interface TrkTableSegment { value: number; add: number; left: number; next: number; of: string }
export interface TrkTableInstrument {
  name: string; ad: number; sr: number; flags: number;
  /** its first step and its pulse curve's first segment, in the tables they are in (`stepPart`, …) */
  step: number;
  pulse: number;
  /** which of the tables its steps, its pulse curve, its cutoff curve and its pitch curve are in */
  stepPart: number; pulsePart: number; cutPart: number; bendPart: number;
  vibSpeed: number; vibDepth: number; vibDelay: number;
  tune: number;
  /** its pitch curve's first segment and one (0: it has none) */
  bend: number;
  filter: number; resonance: number; mode: number;
}
export interface TrkTablePattern { name: string; rows: number; data: number[] }
/** A sample packed two values a byte, the low four bits first. With an odd number of them the first byte has one
 *  only, in its high bits, so that the last byte is always full. */
export interface TrkTableSample {
  name: string; data: Uint8Array; odd: boolean;
  /** the byte it goes round from, -1: it does not */
  loop: number;
  /** it goes round from that byte's high bits */
  half: boolean;
  rate: number;
  /** its rate's place among `rates` */
  periods: number;
}
/** what the player has code for */
export interface TrkPlayerUses {
  vibrato: boolean; vibratoCmd: boolean; slide: boolean; updown: boolean; glide: boolean; filter: boolean; forced: boolean; cut: boolean;
  goesOn: boolean; legato: boolean; plainStart: boolean;
  /** notes that start after their row does, instruments with fine tuning, with a pitch curve, with a number over 63 */
  late: boolean; tune: boolean; bend: boolean; manyIns: boolean;
  /** steps that say what the filter lets through */
  stepFilters: boolean;
  /** a row may be three frames long: the frame a pattern's end is looked for in is not there */
  quick: boolean;
  /** what the patterns have moved: the player has a lane for each of these */
  moves: TrkMoveKind[];
  /** the commands the voices' rows have, a bit each */
  commands: number;
  /** those of the samples' channel */
  sampleCommands: number;
}
export interface TrkTables {
  song: TrkSong;
  voices: number;
  /** the song ends (its last two patterns are the silence it ends in) */
  ends: boolean;
  /** rows until every pattern of it was played, in all the ways it is played in as the song goes round */
  rows: number;
  uses: TrkPlayerUses;
  instruments: TrkTableInstrument[];
  /** a table each, more than one when a number of eight bits cannot tell them all */
  steps: TrkTableStep[][];
  pulses: TrkTableSegment[][];
  cutoffs: TrkTableSegment[][];
  bends: TrkTableSegment[][];
  patterns: TrkTablePattern[];
  /** the patterns' movements, each a stream (none when the song has no movements, else the first is that nothing is moved) */
  moves: number[][];
  /** the voices' order lists, and the samples' last when the song has any */
  orders: TrkOrder[];
  hasSampleChannel: boolean;
  samples: TrkTableSample[];
  /** the cycles between two samples of the notes from `firstNote` (0-95) on, for each rate */
  rates: { rate: number; periods: number[] }[];
  firstNote: number;
}

const mod = (v: number, m: number) => ((v % m) + m) % m;

/** What a segment of a curve adds each frame, as the engine works it out. */
export const trkSlope = (from: number, to: number, frames: number, up: number): number => Math.trunc(((to - from) * (1 << up)) / frames);
/** The last handle of a curve that goes round, from what is added on the way to it: the value it goes round to when
 *  that fits, else the least that does. */
export function trkLastHandle(from: number, add: number, frames: number, up: number, round: number, max: number, min = 0): number {
  if (trkSlope(from, round, frames, up) === add) return round;
  let v = Math.max(min, Math.min(max, from + Math.trunc(add * frames / (1 << up))));
  while (v > min && trkSlope(from, v - 1, frames, up) >= add) v--;
  while (v < max && trkSlope(from, v, frames, up) < add) v++;
  return v;
}

/** a sample's values packed (see TrkTableSample) */
export function packNibbles(nibbles: Uint8Array, loop: number): { data: Uint8Array; odd: boolean; loop: number; half: boolean } {
  // (one value alone is made two of the same: the player reads a byte ahead)
  if (nibbles.length === 1) { nibbles = Uint8Array.of(nibbles[0], nibbles[0]); loop = loop < 0 ? -1 : 0; }
  const n = nibbles.length, odd = n & 1, data = new Uint8Array((n + odd) >> 1);
  for (let i = 0; i < n; i++) { const p = i + odd; data[p >> 1] |= p & 1 ? nibbles[i] << 4 : nibbles[i]; }
  return { data, odd: odd === 1, loop: loop < 0 ? -1 : (loop + odd) >> 1, half: loop >= 0 && ((loop + odd) & 1) === 1 };
}

/** a pattern's rows packed; `ins`: the number an instrument has in the tables */
function packRows(rows: readonly TrkRow[], ins: (n: number) => number): number[] {
  const out: number[] = [];
  let run = 0;
  const flush = () => { while (run) { const n = Math.min(run, PACK.runMax); out.push(PACK.run + n - 1); run -= n; } };
  for (const r of rows) {
    if (isEmptyRow(r)) { run++; continue; }
    flush();
    if (r.cmd) out.push(PACK.cmd | r.cmd, r.arg);
    if (r.ins) { const n = ins(r.ins); if (n > PACK.insMax) out.push(PACK.ins, n); else out.push(PACK.ins | n); }
    if (r.note) out.push(r.note === NOTE_OFF ? PACK.off : r.note - 1); else run = 1;
  }
  flush();
  out.push(PACK.end);
  return out;
}

const OFF: TrkRow = { note: NOTE_OFF, ins: 0, cmd: 0, arg: 0 }, NONE: TrkRow = { note: 0, ins: 0, cmd: 0, arg: 0 };
const silence = (rows: number, off = true): TrkRow[] => Array.from({ length: rows }, (_, i) => (off && i === 0 ? OFF : NONE));
/** the rows of each of the two patterns a song ends in */
const END_ROWS = 60;

/** a pattern before it is packed */
interface Raw { name: string; rows: TrkRow[]; sample: boolean; moves: TrkLaneFrames | null }
/** a pattern that is played so many times, one after the other */
interface Played { pattern: number; transpose: number; times: number }

/**
 * A song (put right: tidySong) as tables. Throws an Error that says in plain English what does not fit.
 */
export function trkCompile(song: TrkSong): TrkTables {
  const nv = trkVoices(song), nInsSong = song.instruments.length;
  // ---- the channels' orders, over patterns as they are played
  const raws: Raw[] = [], known = new Map<string, number>();
  /** (`moves`: what is moved in its frames, with rows of `lens` frames) */
  const raw = (name: string, rows: TrkRow[], sample: boolean, moves: TrkLaneFrames | null = null, lens: readonly number[] = []): number => {
    const key = `${sample ? 's' : 'v'}${rows.map(r => `${r.note},${r.ins},${r.cmd},${r.arg}`).join(';')}${moves ? ` ${lens.join()} ${trkMoveStream(moves, TRK_MOVE_KINDS).join()}` : ''}`;
    let n = known.get(key);
    if (n === undefined) { n = raws.length; known.set(key, n); raws.push({ name, rows, sample, moves }); }
    return n;
  };
  // (an instrument that is not there is the first one; the samples' channel has three commands, and no use for the
  // notes when there are no samples)
  const voiceRow = (r: TrkRow): TrkRow => (r.ins > nInsSong ? { ...r, ins: 1 } : r);
  const sampleRow = (r: TrkRow): TrkRow => {
    const cmd = r.cmd === CMD.volume || r.cmd === CMD.speed || (r.cmd === CMD.cut && song.samples.length) ? r.cmd : 0;
    return song.samples.length ? { note: r.note, ins: r.ins, cmd, arg: cmd ? r.arg : 0 } : { note: 0, ins: 0, cmd, arg: cmd ? r.arg : 0 };
  };
  // (what is moved goes by how long the rows are: those of each scene, in every way they are played in as the song goes round)
  const nScenes = song.scenes.length, back = song.loop < 0 ? nScenes : song.loop, times = song.scenes.some(s => s.cells.some((c, ch) => c && ch < nv && song.patterns[c.pattern]?.moves)) ? trkSongTimes(song) : null;
  const movedAs = new Map<string, number>();
  /** what a channel plays of the scenes from one up to another, with rows of so many frames */
  const play = (ch: number, from: number, to: number, lens?: readonly number[][]): Played[] => song.scenes.slice(from, to).flatMap((scene, i): Played[] => {
    const sample = ch === nv, cell = scene.cells[ch], pattern = cell ? song.patterns[cell.pattern] : null;
    if (!cell || !pattern) return [{ pattern: raw('no pattern', silence(scene.rows), sample), transpose: 0, times: 1 }];
    const rows = pattern.rows.map(sample ? sampleRow : voiceRow), n = rows.length, whole = Math.floor(scene.rows / n), rest = scene.rows % n;
    const name = pattern.name || `Pattern ${cell.pattern + 1}`, cut = `${name}, the first ${rest} row${rest === 1 ? '' : 's'}`, transpose = sample ? 0 : cell.transpose, { moves } = pattern;
    if (sample || !moves || !lens) return [...(whole ? [{ pattern: raw(name, rows, sample), transpose, times: whole }] : []), ...(rest ? [{ pattern: raw(cut, rows.slice(0, rest), sample), transpose, times: 1 }] : [])];
    // (each time by itself, for its rows can be longer than they were the time before)
    return Array.from({ length: whole + (rest ? 1 : 0) }, (_, k) => {
      const some = k < whole ? n : rest, frames = lens[i].slice(k * n, k * n + some), sid = Math.floor(ch / 3), key = `${cell.pattern} ${sid} ${frames.join()}`;
      let p = movedAs.get(key);
      if (p === undefined) movedAs.set(key, p = raw(k < whole ? name : cut, rows.slice(0, some), false, trkLaneFrames(moves, frames, sid), frames));
      return { pattern: p, transpose, times: 1 };
    });
  });
  const sampleRows = song.scenes.some(s => { const c = s.cells[nv]; return !!c && song.patterns[c.pattern].rows.some(r => !isEmptyRow(sampleRow(r))); });
  const lists = Array.from({ length: nv + (sampleRows ? 1 : 0) }, (_, ch) => {
    const sample = ch === nv, first = play(ch, 0, back, times?.first), rounds = song.loop < 0 ? [] : times ? times.rounds.map(r => play(ch, back, nScenes, r)) : [play(ch, back, nScenes)];
    return { first, rounds, ends: song.loop < 0 ? [raw('the song\'s end', silence(END_ROWS), sample), raw('nothing', silence(END_ROWS, false), sample)] : null };
  });
  // (one round is all there is to it when nothing in the others is another)
  const as = (x: Played[]) => x.map(p => `${p.pattern},${p.transpose},${p.times}`).join(' '), again = lists.some(l => l.rounds.some(r => as(r) !== as(l.rounds[0]))), nRounds = song.loop < 0 ? 0 : again ? times!.rounds.length : 1;
  const orders = lists.map(({ first, rounds, ends }): TrkOrder => {
    const entries: TrkOrderEntry[] = [];
    let loop = 0, fixed = 0;
    const add = ({ pattern, transpose, times }: Played) => {
      const last = entries[entries.length - 1];
      if (last && entries.length > fixed && last.pattern === pattern && last.transpose === transpose && last.repeat + times < 256) last.repeat += times;
      else entries.push({ pattern, transpose, repeat: times - 1 });
    };
    first.forEach(add);
    rounds.slice(0, nRounds).forEach((r, k) => { if (k === (again ? times!.back : 0)) loop = fixed = entries.length; r.forEach(add); });
    if (ends) { fixed = entries.length; add({ pattern: ends[0], transpose: 0, times: 1 }); loop = entries.length; add({ pattern: ends[1], transpose: 0, times: 1 }); }
    return { entries, loop };
  });
  if (raws.length > 255) throw new Error(`The song has ${raws.length} different patterns, with those that are cut by their scene${times ? ' or moved in another tempo' : ''}: the player has room for 255`);

  // ---- what the patterns have moved: a stream each, and first that nothing is
  const kinds = TRK_MOVE_KINDS.filter(k => raws.some(p => p.moves?.[k])), moves: number[][] = kinds.length ? [[0]] : [], streamOf = new Map<string, number>();
  const stream = (m: TrkLaneFrames | null): number => {
    if (!m) return 0;
    const bytes = trkMoveStream(m, kinds), key = bytes.join();
    let n = streamOf.get(key);
    if (n === undefined) streamOf.set(key, n = moves.push(bytes) - 1);
    return n;
  };

  // ---- which instruments and samples play, a channel's rows gone through as they are played
  const played = function* (o: TrkOrder): Generator<TrkRow> {
    for (let i = 0; i < o.entries.length; i++) for (let t = 0; t <= o.entries[i].repeat; t++) yield* raws[o.entries[i].pattern].rows;
    for (let i = o.loop; i < o.entries.length; i++) for (let t = 0; t <= o.entries[i].repeat; t++) yield* raws[o.entries[i].pattern].rows;
  };
  const usedIns = new Set<number>(), usedSamples = new Set<number>();
  for (let v = 0; v < nv; v++) {
    let cur = 0;
    for (const r of played(orders[v])) {
      const note = r.note > 0 && r.note <= NOTE_MAX;
      if (note && !r.ins && !cur) { cur = 1; usedIns.add(1); }
      if (r.ins) {
        usedIns.add(r.ins);
        cur = r.ins;
      }
    }
  }
  if (!usedIns.size) usedIns.add(1);
  let firstNote = 95, lastNote = 0;
  if (sampleRows) {
    let cur = 1;
    for (const r of played(orders[nv])) {
      if (r.note > 0 && r.note <= NOTE_MAX) {
        if (r.ins) cur = r.ins;
        firstNote = Math.min(firstNote, r.note - 1); lastNote = Math.max(lastNote, r.note - 1);
        if (song.samples[cur - 1]) usedSamples.add(cur);
      }
    }
  }
  const insOf = new Map([...usedIns].sort((a, b) => a - b).map((n, i) => [n, i + 1]));
  const smpOf = new Map([...usedSamples].sort((a, b) => a - b).map((n, i) => [n, i + 1]));

  // ---- the patterns
  const uses: TrkPlayerUses = { vibrato: false, vibratoCmd: false, slide: false, updown: false, glide: false, filter: false, forced: false, cut: false, goesOn: false, legato: false, plainStart: false, late: false, tune: false, bend: false, stepFilters: false, manyIns: insOf.size > PACK.insMax, quick: song.speed.includes(SPEED_MIN), moves: kinds, commands: 0, sampleCommands: 0 };
  const patterns = raws.map(p => {
    for (const r of p.rows) if (r.cmd) {
      if (p.sample) uses.sampleCommands |= 1 << r.cmd; else uses.commands |= 1 << r.cmd;
      if (r.cmd === CMD.speed && r.arg === SPEED_MIN) uses.quick = true;
    }
    return { name: p.name, rows: p.rows.length, data: [...(kinds.length && !p.sample ? [PACK.cmd, stream(p.moves) + 1] : []), ...packRows(p.rows, n => (p.sample ? smpOf.get(n) ?? smpOf.size + 1 : insOf.get(n)!))] };
  });
  if (moves.length > 255) throw new Error(`The song has ${moves.length - 1} patterns with different movements, with those that are cut by their scene or in another tempo: the player has room for 254`);
  const has = (c: number) => (uses.commands & (1 << c)) !== 0;
  uses.vibratoCmd = has(CMD.vibrato); uses.updown = has(CMD.up) || has(CMD.down); uses.glide = has(CMD.glide); uses.slide = uses.updown || uses.glide;
  uses.late = has(CMD.late); uses.forced = has(CMD.wave); uses.cut = has(CMD.cut); uses.filter = has(CMD.cutoff) || has(CMD.filter) || kinds.some(trkIsFilterMove); uses.vibrato = uses.vibratoCmd;

  // ---- the instruments, their steps and curves
  interface Place { part: number; at: number }
  const steps: TrkTableStep[][] = [[]], pulses: TrkTableSegment[][] = [[]], cutoffs: TrkTableSegment[][] = [[]], bends: TrkTableSegment[][] = [[]];
  const stepsAt = new Map<string, Place>();
  /** a kind of curve: its tables and their room, the curves in them, its range and the bits under a value */
  const kind = (parts: TrkTableSegment[][], room: number, up: number, max: number, min = 0) => ({ parts, room, up, max, min, seen: new Map<string, Place>() });
  const PULSE = kind(pulses, PULSES_ROOM, 4, 0xfff), CUTOFF = kind(cutoffs, CUTOFFS_ROOM, 5, 0x7ff), BEND = kind(bends, BENDS_ROOM, 6, BEND_MAX, -BEND_MAX);
  /** the first of the tables with room for `n` more, for what belongs together is in one: a new one when none has it */
  const roomFor = (n: number, parts: unknown[][], room: number): Place => {
    let part = parts.findIndex(x => x.length + n <= room);
    if (part < 0) part = parts.push([]) - 1;
    return { part, at: parts[part].length };
  };
  const addSteps = (i: TrkInstrument): Place => {
    // (what a step says of the filter counts where the instrument goes through it)
    const through = i.steps.map(s => trkStepFilter(i, s)), filtered = through.some(x => x), key = JSON.stringify([i.steps.map(s => [s.frames, s.wave, s.pitch, s.abs]), i.stepLoop, filtered ? through : 0]), was = stepsAt.get(key);
    if (filtered) uses.stepFilters = true;
    if (was !== undefined) return was;
    const place = roomFor(i.steps.length, steps, STEPS_ROOM), at = place.at, last = i.steps.length - 1;
    i.steps.forEach((s, k) => {
      const held = k === last && i.stepLoop < 0;
      // (a step that is held has its frames where the next one's number is not needed)
      steps[place.part].push({ wave: s.wave, pitch: s.abs ? 0x80 | s.pitch : s.pitch & 0x7f, left: held ? 0 : s.frames, next: held ? s.frames : k === last ? at + i.stepLoop : at + k + 1, through: through[k], of: i.name });
    });
    stepsAt.set(key, place);
    return place;
  };
  const addCurve = (c: TrkCurve, { parts, room, up, max, min, seen }: ReturnType<typeof kind>, name: string): Place => {
    const key = JSON.stringify([c.points, c.loop]), was = seen.get(key);
    if (was !== undefined) return was;
    // (its segments by themselves first: how many they are says which table has room for them)
    const to: TrkTableSegment[] = [], p = c.points, last = p.length - 1;
    for (let k = 0; k < last; k++) {
      const left = p[k + 1].t - p[k].t;
      to.push({ value: p[k].v, add: trkSlope(p[k].v, p[k + 1].v, left, up), left, next: k + 1 === last && c.loop >= 0 ? c.loop : k + 1, of: name });
    }
    if (c.loop < 0) to.push({ value: p[last].v, add: 0, left: 0, next: 0, of: name });
    else {
      const s = to[to.length - 1];
      if (trkLastHandle(s.value, s.add, s.left, up, p[c.loop].v, max, min) !== p[last].v) to.push({ value: p[last].v, add: 0, left: 0, next: LAST_HANDLE, of: name });
    }
    const place = roomFor(to.length, parts, room);
    parts[place.part].push(...to.map(s => (s.left ? { ...s, next: place.at + s.next } : s)));
    seen.set(key, place);
    return place;
  };
  const instruments = [...insOf.keys()].map((n): TrkTableInstrument => {
    const i = song.instruments[n - 1], step = addSteps(i), pulse = addCurve(i.pulse, PULSE, i.name), cutoff = i.filter.use === 'own' ? addCurve(i.filter.cutoff, CUTOFF, i.name) : null, bend = trkBends(i) ? addCurve(i.bend, BEND, i.name) : null;
    if (i.vibrato.speed) uses.vibrato = true;
    if (i.tune) uses.tune = true;
    if (bend) uses.bend = true;
    if (i.filter.use !== 'off') uses.filter = true;
    if (i.pulseGoesOn) uses.goesOn = true;
    if (i.restart === 'legato') uses.legato = true;
    if (!i.test || i.restart === 'legato') uses.plainStart = true;
    return {
      name: i.name, ad: i.ad, sr: i.sr,
      flags: (i.restart === 'legato' ? INS.legato : i.restart === 'hard' ? INS.hard : 0) | (i.pulseGoesOn ? INS.goesOn : 0) | (i.test ? INS.test : 0),
      step: step.at, pulse: pulse.at, stepPart: step.part, pulsePart: pulse.part, cutPart: cutoff?.part ?? 0, bendPart: bend?.part ?? 0,
      vibSpeed: i.vibrato.speed, vibDepth: i.vibrato.depth, vibDelay: i.vibrato.delay, tune: i.tune, bend: bend ? bend.at + 1 : 0,
      filter: i.filter.use === 'off' ? FILTER_OFF : cutoff ? cutoff.at + 1 : FILTER_JOIN,
      resonance: i.filter.use === 'off' ? 0 : i.filter.resonance, mode: i.filter.use === 'off' ? 0 : i.filter.mode,
    };
  });

  // ---- the samples
  const rates: TrkTables['rates'] = [];
  const samples = [...smpOf.keys()].map((n): TrkTableSample => {
    const s = song.samples[n - 1], nib = sampleNibbles(s), clock = trkClock(song);
    let periods = rates.findIndex(r => r.rate === s.rate);
    if (periods < 0) { periods = rates.length; rates.push({ rate: s.rate, periods: Array.from({ length: lastNote - firstNote + 1 }, (_, k) => samplePeriod(s.rate, firstNote + k + 1, clock)) }); }
    return { name: s.name, ...packNibbles(nib.data, nib.loop), rate: s.rate, periods };
  });
  return {
    song, voices: nv, ends: song.loop < 0, rows: song.scenes.reduce((n, s, i) => n + s.rows * (i < back ? 1 : nRounds), 0), uses, instruments, steps, pulses, cutoffs, bends, patterns, moves, orders, hasSampleChannel: sampleRows,
    samples, rates, firstNote: samples.length ? firstNote : 0,
  };
}

/** a segment as the player has it: the pulse width's value and addition in 12 bits and four more under them, the
 *  cutoff's in 11 and five more; the pitch's value as whole semitones and thirty-seconds, and its addition with six bits
 *  more under that, the lowest three beside the thirty-seconds */
export function trkPulseBytes(s: TrkTableSegment): [number, number, number, number] {
  const a = mod(s.add, 0x10000);
  return [s.value & 0xff, (s.value >> 8) | ((a & 15) << 4), (a >> 4) & 0xff, a >> 12];
}
export function trkCutoffBytes(s: TrkTableSegment): [number, number, number, number] {
  const a = mod(s.add, 0x10000), v = s.value << 5;
  return [v & 0xff, v >> 8, a & 0xff, a >> 8];
}
export function trkBendBytes(s: TrkTableSegment): [number, number, number, number] {
  return [((s.value & 31) << 3) | (s.add & 7), (s.value >> 5) & 0xff, (s.add >> 3) & 0xff, (s.add >> 11) & 0xff];
}
