/* A .sid as a SidTracker song (spec 10.10): not read out of its player, of which there are hundreds, but listened to.
 * The tune is run (import-record.ts) until it is over or has gone round (import-end.ts: nobody has to say how long),
 * the rows are found from when its notes start (import-rows.ts), and the notes are sorted into instruments by how they
 * sound (import-voice.ts). The instruments' curves are drawn through what is heard of their notes (import-bend.ts,
 * import-pulse.ts, import-cutoff.ts), and long slides are taken out of these (import-slide.ts).
 * Here all of it is put together: rows with notes and commands, patterns that are used again where they are the same or the
 * same some semitones up or down, scenes, and where the tune goes round. The song is then played by the tracker's own engine
 * beside the recording: what is missed gets a command where a row has room for one, and the share of frames that are right
 * is told.
 *
 * What a tracker with steps, curves and one command a row cannot do is left out, and the report says so.
 */
import type { Roms } from '@mimir/sindri';
import type { SidModel } from '../c64/sid-chip';
import { TrkEngine } from './engine';
import { trkRecordSid, trkSidHeader, type TrkRecordOptions, type TrkRecording } from './import-record';
import { trkHeardEnough, trkTuneEnd, type TrkTuneEnd } from './import-end';
import { trkHeard, trkLoudness, trkPlayedRises } from './import-levels';
import { trkRowGrid, type TrkRowGrid } from './import-rows';
import { trkBendsOf, trkSwayFrom } from './import-bend';
import { trkCutoffOf, trkCutoffsApart } from './import-cutoff';
import { FILTER_LOOK, trkFilteredSteps, trkFilterFrames, trkFilterKinds } from './import-filter';
import { trkPulseHolds, trkPulseOf, trkPulseSplit } from './import-pulse';
import { trkWriteSlide } from './import-slide';
import { trkFits } from './player-6510';
import { shared, trkAbove, trkByChance, trkDepth, trkEarly, trkLate, trkLevels, trkPlayedSteps, trkGates, trkSortNotes, trkTuning, trkVoiceNotes, type TrkHeardNote, type TrkKind, type TrkVoiceTrace } from './import-voice';
import {
  CMD, emptyRow, INSTRUMENTS_MAX, isEmptyRow, newInstrument, newSong, NOTE_MAX, NOTE_OFF, PATTERNS_MAX, SCENES_MAX, SECOND_SID, SPEED_MAX, SPEED_MIN, STEPS_MAX, tidySong, TUNE_MAX, trkClock, trkFrequencies, type TrkCell, type TrkInstrument, type TrkPattern, type TrkRow, type TrkScene, type TrkSong,
} from './song';

export { trkRecordSid, trkSidHeader, type TrkRecording, type TrkRecordOptions } from './import-record';

export interface TrkImportOptions extends Omit<TrkRecordOptions, 'calls' | 'enough'> {
  title?: string; author?: string; released?: string;
  /** the ROMs the SID player has (null: its stand-ins): which short notes are heard can hang on them */
  roms?: Roms | null;
}
export interface TrkImportReport {
  /** the frames the tune was listened to for, and the seconds they last: until it went round or was over */
  frames: number; seconds: number;
  /** the frame the tune goes round in, null: it was not heard to */
  loopedAt: number | null;
  /** what ended the listening: the tune went round, or was over, or stopped for something it needs, or it plays on for good */
  until: 'round' | 'end' | 'stop' | 'time';
  /** the voices that play something */
  voices: number;
  instruments: number; patterns: number;
  /** the share of the frames in which something is heard where the song has the same waveform and note (within half a semitone), 0-1 */
  exactness: number;
  /** the share of those frames where the gate is the same too */
  gates: number;
  /** what was not taken over, and what to know of the song */
  notes: string[];
}

/** the frames that are looked at after the place where a tune goes round */
const MORE = 2200;
/** seconds: what is written of a tune that does not go round, when a C64 has no room for all of it */
const ROOM = [300, 180];

/** semitones over C-0 of each value of the frequency register */
function semitones(clock: 'pal' | 'ntsc'): Float32Array {
  const c0 = trkFrequencies(clock)[57] / Math.pow(2, 57 / 12), s = new Float32Array(0x10000);
  for (let i = 0; i < 0x10000; i++) s[i] = i ? Math.max(-16, 12 * Math.log2(i / c0)) : -16;
  return s;
}

/** Any .sid as a song, by listening to it. Throws, in a sentence, when there is nothing to take. */
export function trkImportSid(sid: Uint8Array, opts: TrkImportOptions = {}): { song: TrkSong; report: TrkImportReport } {
  const whole = trkRecordSid(sid, { song: opts.song, seconds: opts.seconds, enough: trkHeardEnough }), ends = trkTuneEnd(whole);
  let made = written(sid, whole, ends, whole.frames, opts);
  // (one that does not go round is written as far as a C64 has room for it)
  for (const s of ROOM) if (made.song.loop < 0 && s < made.report.seconds && !trkFits(made.song)) made = written(sid, whole, ends, Math.round(s * whole.rate), opts);
  return made;
}
/** What was listened to as a song, no more than the first `most` frames of it. */
function written(sid: Uint8Array, whole: TrkRecording, ends: TrkTuneEnd, most: number, opts: TrkImportOptions): { song: TrkSong; report: TrkImportReport } {
  // (of what comes once it is over, or has gone round, a little is needed: so the bars come out)
  const rec = shorter(whole, Math.min(most, ends.round ? ends.round.to + MORE : ends.over != null ? ends.over + Math.round(whole.rate * 5) : most)), part = most < whole.frames;
  const notes: string[] = [], sids = rec.sids.length as 1 | 2, nv = sids * 3, semi = semitones(rec.clock);
  // a tune whose memory says that it goes round is known on: as much more of it than was heard
  let loop = part || ends.over != null ? null : rec.loop;
  const heardTo = rec.frames, extra = loop && loop.to - loop.from >= 48 ? MORE : 0;
  if (loop && !extra) loop = null;
  const at = (t: number) => (t < heardTo ? t : rec.loop!.from + (t - heardTo) % (rec.loop!.to - rec.loop!.from));
  const total = heardTo + extra, voices: TrkVoiceTrace[] = [];
  for (let v = 0; v < nv; v++) voices.push(trace(rec, v, total, at, semi));
  voices.map(heardOf).forEach((level, v, all) => { voices[v].level = heardIn(voices[v], level, voices[v - v % 3 + (v + 1) % 3], all[v - v % 3 + (v + 1) % 3]); });
  // a tune that ends by the volume put to 0 is over there, whatever its player goes on to do (one that is heard to go round
  // has such a rest in each round), and so is one that holds its last sound for good
  const quietAt = ends.held ? ends.over! : rec.volumeWrites > 400 ? heardTo : silentFrom(rec), over = heardTo - quietAt < rec.rate || (loop && quietAt > loop.from) ? heardTo : quietAt;
  // (its voices stand still from there, so that its last notes and their instruments have nothing of what follows)
  if (over < heardTo) for (const v of voices) {
    for (const x of [v.freq, v.pitch, v.pulse, v.ad, v.sr, v.route, v.ctrl]) x.fill(x[over - 1], over);
    for (let t = over; t < total; t++) { v.on[t] = 0; v.level[t] = 0; v.still[t] = 0; v.ctrl[t] &= 0xfe; }
  }
  const tuning = trkTuning(voices);
  for (const v of voices) for (let t = 0; t < total; t++) v.pitch[t] = Math.max(-16, v.pitch[t] - tuning);
  if (Math.abs(tuning) >= 0.08) notes.push(`The tune is tuned ${Math.round(Math.abs(tuning) * 100)} hundredths of a semitone ${tuning > 0 ? 'above' : 'below'} the tracker's notes: the song plays it at the tracker's pitch.`);

  const starts: number[] = [];
  let last = 0;
  // (many players set the gate with no waveform and give it a frame or two later: a start is one that plays something soon)
  const plays = (v: TrkVoiceTrace, t: number) => { for (let i = t; i < Math.min(total, t + 4); i++) if (v.ctrl[i] & 0xf0 && v.freq[i]) return true; return false; };
  for (const v of voices) for (let t = 0; t < total; t++) { if (v.on[t] && plays(v, t)) starts.push(t); if (v.level[t] && t > last) last = t; }
  if (!last) throw new Error(`There is nothing to take from this .sid: ${rec.stop ?? (rec.volumeWrites > 400 ? 'it plays samples through the volume register and no notes' : 'no note of it can be heard')}`);
  // (it came to its end, and what goes round is its silence)
  if (loop && last < loop.from) loop = null;
  const turn = part ? null : loop ?? ends.round, playing = part || (ends.over == null && !rec.loop && !rec.stop && over === heardTo && last > heardTo - rec.rate * 3);
  if (!starts.length) starts.push(voices.reduce((m, v) => Math.min(m, Math.max(0, v.level.findIndex(x => x > 0)) || m), last));
  const end = loop ? total : Math.min(total, last + 1), grid = trkRowGrid(starts, end), rows = turn ? again(grid.rows, turn, end) : grid.rows;
  // what still sounds as the tune is over was cut off (the volume, its frequency, its waveform or its envelope put to 0,
  // and not its gate let go with a release that is short): so it is here, in a row of its own, for these notes would die away over seconds
  const sounds = (v: TrkVoiceTrace, t: number) => (v.ctrl[t] & 0xf0) !== 0 && !(v.ctrl[t] & 8);
  // (the frame each voice was last heard in: a player may put them out one after the other)
  const until = voices.map(v => { let t = last; while (t > 0 && t > last - 6 && !v.level[t]) t--; return t; });
  const cutOff = !loop && !playing && last < heardTo - 1 ? voices.flatMap((v, i) => { const t = until[i]; return v.level[t] > 0.06 && (t + 1 >= over || !v.freq[t + 1] || !sounds(v, t + 1) || v.ctrl[t + 1] & 1) ? [i] : []; }) : [];
  // (a player that is stopped by its frequencies alone goes on for a frame or two: a gate that goes on in them is no note)
  const late = cutOff.some(i => { const t = until[i] + 1, c = t < over && !voices[i].freq[t] ? rec.regs[(i / 3) | 0][at(t) * 25 + (i % 3) * 7 + 4] : 0; return (c & 0xf0) !== 0 && (c & 9) === 1; });
  if (cutOff.length) rows.push(rows[rows.length - 1] + grid.speed[0]);
  const count = rows.length - 1;

  const filter = filters(rec, total, at);
  let rises = rec.rises, asked = false;
  /** The notes, their instruments and the rows of the song. `slid`: the frames of each voice where the song as it was made
   *  before does not go as the tune does: the slides there are written with commands. null: there are none to write so. */
  const made = (slid: readonly Uint8Array[] | null): Made | null => {
    const all: TrkHeardNote[] = [], mute: TrkHeardNote[] = [];
    let beside = 0;
    for (let v = 0; v < nv; v++) { const x = trkVoiceNotes(voices[v], v, rows, slid?.[v]); all.push(...sounding(voices[v], late && x.notes.length > 1 ? x.notes.filter(n => n.from < last - 3) : x.notes, mute)); beside += x.beside; }
    if (slid && !all.some(slides)) return null;
    const spare = mute.length || cutOff.length ? 1 : 0, most = INSTRUMENTS_MAX - spare, { kinds, forced } = trkSortNotes(voices, all, most, rows);
    // which of the shortest notes had an attack, as the tune is heard: told by its run in the player's C64 where it is a
    // matter of chance
    const struck = (n: TrkHeardNote) => attacked(rises, n, at);
    if (!asked && kinds.some(k => trkByChance(k, struck).size)) { asked = true; rises = trkPlayedRises(sid, rec, opts.roms) ?? rises; }
    trkGates(voices, kinds, most, rows, struck);
    silence(kinds, mute); all.push(...mute);
    // (the silence that is still to come has its place)
    shape(voices, kinds, filter, INSTRUMENTS_MAX - (mute.length ? 0 : spare), rec);
    let quiet = kinds.findIndex(k => k.ins.name === 'Silence');
    if (cutOff.length && quiet < 0) quiet = kinds.push(silent(0, 0)) - 1;
    const song = newSong();
    Object.assign(song, {
      title: opts.title ?? rec.title, author: opts.author ?? rec.author, released: opts.released ?? rec.released, sids, clock: rec.clock, speed: grid.speed,
      models: [rec.sids[0].model, rec.sids[1]?.model ?? rec.sids[0].model], address2: rec.sids[1]?.address ?? SECOND_SID, instruments: kinds.map(k => k.ins),
    });
    const work: Work = { rec, song, voices, kinds, notes: all, rows, count, filter, cells: Array.from({ length: nv + 1 }, () => Array.from({ length: count }, emptyRow)), ends: [], semi, tuning };
    write(work);
    for (const v of cutOff) work.cells[v][count - 1] = { note: 49, ins: quiet + 1, cmd: 0, arg: 0 };
    volumes(work, over);
    tempo(work, count, -1);
    const played = repair(work), loud = loudness(work, played), more = besides(work, played, loud);
    return { work, forced, beside, away: strayed(work, played), more, other: otherwise(work, played, more, loud) };
  };
  const { work, forced, beside, away, more } = withSlides(made);
  const { song, kinds, notes: all } = work, heard = new Set(all.filter(n => n.count.some(c => c > 0)).map(n => n.voice)).size;
  if (!heard) throw new Error('There is nothing to take from this .sid: no note starts in it');

  // where it goes round: known from the memory, or heard in what starts
  let round: { from: number; to: number } | null = null, sure = false;
  if (turn) {
    const from = rows.findIndex(r => r >= turn.from), to = nearest(rows, rows[Math.max(0, from)] + turn.to - turn.from);
    if (from >= 0 && to > from) { round = { from, to }; sure = !!loop; }
  }
  names(song, kinds);
  const { cells } = work;
  /** the song cut into scenes, and played on for as long as the tune is known: how much more it strays once it went round */
  const scenes = (round: { from: number; to: number } | null) => {
    work.cells = cells.map(c => c.slice());
    const cut = arrange(work, round);
    tempo(work, cut.end, cut.round ? cut.scenes[cut.loop].at : -1);
    const { patterns, scenes, loop, ...built } = build(work, cut), out = tidySong(heardOnly({ ...song, patterns, scenes, loop })), played = record(out, loop < 0 ? built.rows : count);
    let lost = 0;
    if (loop >= 0) for (const [is, was] of [[strayed(work, played), away], [besides(work, played), more]]) is.forEach((x, v) => { for (let t = rows[built.rows]; t < total; t++) lost += Math.max(0, x[t] - was[v][t]); });
    return { ...built, out, played, lost };
  };
  let built = scenes(round);
  // a note that is held where it goes round may have more to come than the rows there say: it goes round to later ones then
  for (const on of round ? [16, 32, 64, 128, round.to - round.from] : []) {
    if (built.lost < LOST || round!.to + on > count) continue;
    const next = scenes({ from: round!.from + on, to: round!.to + on });
    if (next.out.loop >= 0 && next.lost < built.lost) built = next;
  }
  const { out } = built, right = compare(work, built.played, built.rows), goesOn = out.loop < 0 && playing && !turn;
  const loopedAt = out.loop < 0 ? null : loop ? loop.to : Math.min(rec.frames, rows[built.rows]), frames = loopedAt ?? turn?.to ?? (goesOn || rec.stop ? rec.frames : Math.min(rec.frames, last + 1));

  // ---- what to know of it
  if (rec.stop) notes.push(`The tune stopped before its time: ${rec.stop}.`);
  if (built.short) notes.push(`The song has as many patterns as it can have: it ends after ${clockText((rows[built.rows] - rows[0]) / rec.rate)}.`);
  if (out.loop >= 0 && !sure) notes.push('Where the tune goes round was judged from its notes.');
  if (part) notes.push(`The song ends after ${clockText(rec.frames / rec.rate)}: a C64 has no room for all of the tune.`);
  else if (goesOn) notes.push(`The tune still played after ${clockText(rec.frames / rec.rate)} and had not gone round: the song ends there.`);
  if (rec.volumeWrites > 400) notes.push('Samples played through the volume register were not taken over.');
  if (rec.callsPerFrame > 1.3) notes.push(`The tune's player is called ${number(rec.callsPerFrame)} times a frame, the tracker's once: what changes between two frames is lost.`);
  else if (rec.callsPerFrame && Math.abs(rec.callsPerFrame - 1) > 0.02) notes.push(`The tune's player is called ${number(rec.callsPerFrame)} times a frame: notes can be a frame early or late.`);
  if (rec.clock === 'ntsc') notes.push('The tune goes by sixty frames a second: the song is one for an NTSC C64.');
  if (grid.changes > 0) notes.push(`The rows change their length ${grid.changes === 1 ? 'once' : `${grid.changes} times`}: speed commands are in the samples' channel.`);
  if (beside > all.length * 0.02) notes.push(`${beside} attacks between two rows were made a part of the instrument or left out.`);
  if (forced) notes.push('The tune has more sounds than a song has instruments: the nearest were made one.');
  if (trkSidHeader(sid).third) notes.push('The third SID was not taken over.');
  if (right.note < 0.7) notes.push('Much of the tune is not as it was: its player does what steps and curves cannot.');
  return {
    song: out,
    report: {
      frames, seconds: frames / rec.rate, loopedAt, until: turn ? 'round' : rec.stop ? 'stop' : goesOn ? 'time' : 'end', voices: heard,
      instruments: out.instruments.length, patterns: out.patterns.length, exactness: right.note, gates: right.gate, notes,
    },
  };
}
const number = (v: number): string => String(Math.round(v * 10) / 10);
const clockText = (s: number): string => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

/** the first `n` frames of a recording */
function shorter(rec: TrkRecording, n: number): TrkRecording {
  if (n >= rec.frames) return rec;
  const cut = (of: readonly Uint8Array[], k: number) => of.map(x => x.subarray(0, n * k));
  return { ...rec, frames: n, regs: cut(rec.regs, 25), gates: cut(rec.gates, 3), rises: cut(rec.rises, 3), levels: cut(rec.levels, 3), stop: null };
}
/** a song without the instruments nothing plays: their notes went to others, or are after the place it goes round at */
function heardOnly(song: TrkSong): TrkSong {
  const on = new Set(song.patterns.flatMap(p => p.rows.map(r => r.ins))), kept = song.instruments.map((_, i) => i + 1).filter(i => on.has(i));
  return { ...song, instruments: kept.map(i => song.instruments[i - 1]), patterns: song.patterns.map(p => ({ ...p, rows: p.rows.map(r => (r.ins ? { ...r, ins: kept.indexOf(r.ins) + 1 } : r)) })) };
}

/** the rows where the tune goes round as they are where it goes round to: a round is then as many frames as the tune's */
function again(rows: readonly number[], loop: { from: number; to: number }, end: number): number[] {
  const first = rows.findIndex(r => r >= loop.from), length = loop.to - loop.from;
  if (first < 0) return [...rows];
  const to = rows[first] + length, out = rows.filter(r => r <= to - SPEED_MIN);
  if (to - out[out.length - 1] > SPEED_MAX) out.push(out[out.length - 1] + 30);
  for (let i = first; out[out.length - 1] < end; i++) out.push(out[i] + length);
  return out;
}
/** The notes of a voice without those at frequency 0, which make no sound: many players begin with one or have them for
 *  rests. Before the voice's first real note such a one is nothing; one after a note silences that, and is put into
 *  `mute`. */
function sounding(v: TrkVoiceTrace, notes: TrkHeardNote[], mute: TrkHeardNote[]): TrkHeardNote[] {
  const real = (n: TrkHeardNote) => { for (let t = n.from; t < n.end; t++) if (v.freq[t]) return true; return false; };
  const first = notes.findIndex(real);
  return notes.filter((n, i) => { if (real(n)) return true; if (first >= 0 && i > first) mute.push(n); return false; });
}
/** The instrument with no waveform for the notes at frequency 0: they are not to be taken for others. The test bit holds
 *  its oscillator, as frequency 0 does: the next voice may be synced to it. Its gate stays off: an envelope that rises is
 *  heard as a thump on a 6581 with no waveform too. */
function silent(ad: number, sr: number): TrkKind {
  const ins: TrkInstrument = { ...newInstrument('Silence'), ad, sr, restart: 'soft', test: false, steps: [{ frames: 1, wave: 0x08, pitch: 0, abs: false }], stepLoop: -1 };
  return { ins, ...trkPlayedSteps(ins, 240), notes: [], route: false, low: 0 };
}
function silence(kinds: TrkKind[], notes: TrkHeardNote[]): void {
  if (!notes.length) return;
  for (const n of notes) { n.base = 48; n.ties = []; n.vibrato = null; n.legato = false; }
  kinds.push({ ...silent(notes[0].ad, notes[0].sr), notes });
}
/** the frame from which the volume is 0 to the end of the recording; its length when it is not */
function silentFrom(rec: TrkRecording): number {
  let t = rec.frames;
  while (t > 0 && rec.regs.every(r => !(r[(t - 1) * 25 + 0x18] & 15))) t--;
  return t || rec.frames;
}
/** whether a note has an attack: its envelope is taken up as it starts, by enough to be heard */
function attacked(rises: readonly Uint8Array[], n: TrkHeardNote, at: (t: number) => number): boolean {
  let up = 0;
  for (let t = n.from; t < Math.min(n.from + 3, n.end); t++) up += rises[(n.voice / 3) | 0][at(t) * 3 + n.voice % 3];
  return up >= 32;
}
/** a voice of the recording as a trace, with what follows where the tune goes round */
function trace(rec: TrkRecording, v: number, total: number, at: (t: number) => number, semi: Float32Array): TrkVoiceTrace {
  const regs = rec.regs[(v / 3) | 0], gates = rec.gates[(v / 3) | 0], levels = rec.levels[(v / 3) | 0], o = (v % 3) * 7, bit = 1 << (v % 3), scale = rec.hz / trkClock(rec), u8 = () => new Uint8Array(total);
  const x: TrkVoiceTrace = { n: total, ctrl: u8(), pitch: new Float32Array(total), freq: new Uint16Array(total), ad: u8(), sr: u8(), pulse: new Uint16Array(total), on: u8(), route: u8(), level: new Float32Array(total), still: u8(), out: u8(), env: new Float32Array(total) };
  for (let t = 0; t < total; t++) {
    const i = at(t), r = i * 25, f = Math.min(0xffff, Math.round((regs[r + o] | (regs[r + o + 1] << 8)) * scale));
    x.freq[t] = f; x.pitch[t] = semi[f]; x.ctrl[t] = regs[r + o + 4]; x.ad[t] = regs[r + o + 5]; x.sr[t] = regs[r + o + 6];
    x.pulse[t] = (regs[r + o + 2] | (regs[r + o + 3] << 8)) & 0xfff; x.on[t] = gates[i * 3 + (v % 3)]; x.route[t] = regs[r + 0x17] & bit ? 1 : 0;
    x.level[t] = levels[i * 3 + (v % 3)] / 255;
  }
  // (an oscillator that stands still gives no sound: a voice that rests so has as good as no waveform)
  for (let t = 0; t < total; t++) {
    let end = t;
    while (end < total && !sings(x, end)) end++;
    if (end - t >= 3) for (let i = t; i < end; i++) x.ctrl[i] &= 0x0f;
    t = Math.max(t, end - 1);
  }
  // (a note that the player puts out by an envelope of nothing while its gate is on: it has its own, and as good as no waveform
  // from there)
  for (let t = 0, start = 0; t < total; t++) {
    if (x.on[t]) start = t;
    const { ad, sr } = x, a = ad[t], s = sr[t];
    if (t === start || !(x.ctrl[t] & 1) || s > 15 || (a & 15) > 2 || (a === ad[t - 1] && s === sr[t - 1]) || (sr[t - 1] < 0x10 && x.level[t - 1] < 0.1)) continue;
    let out = t;
    while (out < t + 4 && out < total && x.level[out] > OUT) out++;
    let end = out;
    while (end < total && !x.on[end] && x.level[end] <= OUT) end++;
    if (end - out < 3) continue;
    // (as good as gone from where it is a quarter as loud)
    while (out > t && x.level[out - 1] < x.level[t - 1] / 4) out--;
    for (let i = out; i < end; i++) { x.out[i] = 1; x.ctrl[i] &= 0x0f; }
    for (let i = t; i < end && ad[i] === a && sr[i] === s; i++) { ad[i] = ad[t - 1]; sr[i] = sr[t - 1]; }
    t = end - 1;
  }
  x.env = trkLevels(x.ctrl.map(c => (c & 1) | 0x40), x.ad, x.sr, x.on);
  // (kept silent by its waveform: with the note's own release it would be heard, and an instrument has only that one)
  const own = x.sr.slice();
  for (let t = 1; t < total; t++) if (!(x.ctrl[t] & 1)) own[t] = own[t - 1];
  const env = trkLevels(x.ctrl.map(c => (c & 1) | 0x40), x.ad, own, x.on);
  for (let t = 0; t < total; t++) x.still[t] = env[t] > 0.06 && (!(x.ctrl[t] & 0xf0) || x.ctrl[t] & 8) ? 1 : 0;
  return x;
}
/** the level at which a voice is as good as silent */
const OUT = 0.02;
/** whether a voice's oscillator gives a sound: it goes round, or is a triangle that another voice's turns over */
const sings = (v: TrkVoiceTrace, t: number): boolean => v.freq[t] > 0 || (v.ctrl[t] & 0x14) === 0x14;
/** how loud a note is taken to be that is not heard at all, as the SID has no attack for it: a matter of chance after a slow
 *  release. It is a note all the same, and what it would be is told by its registers */
const UNHEARD = 0.02;
/** where a voice is heard, by how loud the SID has it: an oscillator that stands still gives no sound */
function heardOf(v: TrkVoiceTrace): Float32Array {
  const level = v.level.map((l, t) => (sings(v, t) ? trkHeard(l, v.ctrl[t]) : 0));
  for (let a = 0, b = 0; a < v.n; a = b) {
    for (b = a + 1; b < v.n && !v.on[b];) b++;
    if (!v.on[a] || level.subarray(a, b).some(l => l > 0)) continue;
    for (let t = a; t < b; t++) if (v.freq[t] && v.env[t] > 0 && v.ctrl[t] & 0xf0 && !(v.ctrl[t] & 8)) level[t] = UNHEARD;
  }
  return level;
}
/** the same with the frames in which a voice is not heard itself, but in another one that is synced or ring modulated with it */
function heardIn(v: TrkVoiceTrace, own: Float32Array, next: TrkVoiceTrace, level: Float32Array): Float32Array {
  return own.map((l, t) => (l || !level[t] || !v.freq[t] || !(v.ctrl[t] & 0xf0 || v.out[t]) || v.ctrl[t] & 8 || !(next.ctrl[t] & 2 || (next.ctrl[t] & 0x14) === 0x14) ? l : UNHEARD));
}
interface Filter { cutoff: Uint16Array; res: Uint8Array; mode: Uint8Array; volume: Uint8Array; model: SidModel }
function filters(rec: TrkRecording, total: number, at: (t: number) => number): Filter[] {
  return rec.regs.map((regs, s) => {
    const f: Filter = { cutoff: new Uint16Array(total), res: new Uint8Array(total), mode: new Uint8Array(total), volume: new Uint8Array(total), model: (rec.sids[s] ?? rec.sids[0]).model };
    for (let t = 0; t < total; t++) { const r = at(t) * 25; f.cutoff[t] = (regs[r + 0x16] << 3) | (regs[r + 0x15] & 7); f.res[t] = regs[r + 0x17] >> 4; f.mode[t] = (regs[r + 0x18] >> 4) & 7; f.volume[t] = regs[r + 0x18] & 15; }
    return f;
  });
}

// ---- the instruments' curves ----------------------------------------------------------------------------------------
/** an instrument whose notes start in a few clearly different ways, in this respect, as so many instruments */
function split(kinds: TrkKind[], apart: (a: TrkHeardNote, b: TrkHeardNote, t: number) => number, near: number, max: number, want: (k: TrkKind) => boolean): void {
  for (const k of [...kinds]) {
    if (k.notes.length < 4 || kinds.length >= max || !want(k)) continue;
    const groups: TrkHeardNote[][] = [];
    for (const n of [...k.notes].sort((a, b) => b.len - a.len)) {
      const g = groups.find(x => { const m = x[0], len = Math.min(m.len, n.len, 24); let d = 0; for (let t = 1; t < len; t++) d += apart(m, n, t); return d / Math.max(1, len - 1) <= near; });
      if (g) g.push(n); else groups.push([n]);
      if (groups.length > 12) break;
    }
    if (groups.length < 2 || groups.length > 12) continue;
    groups.sort((a, b) => b.length - a.length);
    const big = groups.filter((g, i) => i === 0 || g.length >= Math.max(4, k.notes.length * 0.06));
    if (big.length < 2) continue;
    k.notes = [...big[0], ...groups.filter(g => !big.includes(g)).flat()];
    for (const g of big.slice(1)) { if (kinds.length >= max) { k.notes.push(...g); continue; } kinds.push({ ...k, ins: { ...k.ins }, notes: g }); }
  }
}
function shape(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], filter: Filter[], max: number, rec: TrkRecording): void {
  const sid = (n: TrkHeardNote) => filter[(n.voice / 3) | 0];
  // (the filter first: a pulse width that sweeps on does so only from one note of an instrument to the next)
  const cut = (n: TrkHeardNote, t: number) => trkLate(sid(n).cutoff, n, t);
  split(kinds, (a, b, t) => trkCutoffsApart(cut(a, t), cut(b, t), sid(a).model), 0.25, max, k => k.route && shared(k.notes, cut, 0, (y, z) => trkCutoffsApart(y, z, sid(k.notes[0]).model) < 0.15).alike < 0.92);
  trkPulseSplit(voices, kinds, max);
  /** the pulse widths of an instrument's notes, and what they do with the filter */
  const curves = (k: TrkKind): void => {
    trkPulseOf(voices, k);
    if (!k.route) return;
    const line = shared(k.notes, (n, t) => trkLate(sid(n).cutoff, n, t), 24), ways = new Map<number, number>();
    for (const n of k.notes) for (let t = n.from; t < n.from + Math.min(n.len, 24); t++) { const x = (sid(n).res[t] << 4) | sid(n).mode[t]; ways.set(x, (ways.get(x) ?? 0) + 1); }
    const [kind] = [...ways].reduce((a, b) => (b[1] > a[1] ? b : a));
    k.ins.filter = {
      use: line.alike > 0.6 ? 'own' : 'join', mode: kind & 7, resonance: kind >> 4,
      cutoff: line.alike > 0.6 ? trkCutoffOf(k.notes, voices, n => sid(n).cutoff, sid(k.notes[0]).model) : { points: [{ t: 0, v: line.y[0] }], loop: -1 },
    };
  };
  for (const k of kinds) {
    curves(k);
    // the vibrato most of its longer notes have
    const long = k.notes.filter(n => n.len > 14), shaken = long.filter(n => n.vibrato);
    if (shaken.length * 2 > long.length) {
      const mid = (f: (n: TrkHeardNote) => number) => shaken.map(f).sort((a, b) => a - b)[shaken.length >> 1];
      k.ins.vibrato = { speed: mid(n => n.vibrato!.speed), depth: mid(n => trkDepth(n, 0)), delay: mid(n => n.vibrato!.delay) };
    }
    const hard = k.notes.filter(n => n.hard).length;
    if (k.ins.restart !== 'legato') k.ins.restart = hard * 2 >= k.notes.length ? 'hard' : 'soft';
  }
  const was = new Map(kinds.map(k => [k, k.notes.length]));
  tunings(voices, kinds, max);
  trkBendsOf(voices, kinds, max, rec.clock);
  // (one that became several: each has the widths and the cutoff of its own notes)
  for (const k of kinds) if (was.get(k) !== k.notes.length) curves(k);
  // one that is another but for a few steps of its curves' beginning is not looked for: the most played come first
  kinds.sort((a, b) => b.notes.length - a.notes.length);
  kinds.forEach((k, i) => { for (const n of k.notes) n.ins = i; });
}

/** The fine tuning of the instruments: that of most of their notes. Notes that are clearly otherwise, as those of a voice
 *  that plays along a little higher, have an instrument of their own. */
function tunings(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], max: number): void {
  const units = (n: TrkHeardNote) => Math.max(-TUNE_MAX, Math.min(TUNE_MAX, Math.round(n.fine! * 32)));
  const set = (k: TrkKind, notes: readonly TrkHeardNote[]) => { const u = notes.flatMap(n => Array.from({ length: Math.min(8, 1 + (n.len >> 3)) }, () => units(n))).sort((a, b) => a - b), m = u[u.length >> 1]; k.ins.tune = Math.abs(m) > 1 && helps(notes, m / 32) ? m : 0; };
  // (how far their frames are from the song's notes with it, also those whose pitch moves: it has to be clearly less than without)
  const helps = (notes: readonly TrkHeardNote[], by: number): boolean => {
    let was = 0, is = 0;
    for (const n of notes) { const v = voices[n.voice]; for (let t = 0; t < n.len; t++) if (n.count[t] && !(v.ctrl[n.from + t] & 0x80) && !n.ties.some(x => x.slides && t >= x.frame && t <= x.frame + x.frames)) { const d = n.pitch[t] - n.tone[t], x = d - Math.round(d); was += Math.abs(x); is += Math.abs(x - by); } }
    return is < was * 0.7;
  };
  for (const k of [...kinds]) {
    // (what has no pitch of its own has none to be put right)
    const known = k.notes.filter(n => n.fine !== null);
    if (known.length * 4 < k.notes.length || !known.length || k.ins.steps.every(s => s.abs || s.wave & 0x80 || !(s.wave & 0xf0))) continue;
    const groups: { at: number; notes: TrkHeardNote[]; frames: number }[] = [];
    const count = new Map<number, number>();
    for (const n of known) count.set(units(n), (count.get(units(n)) ?? 0) + n.len);
    for (const [u, frames] of [...count].sort((a, b) => b[1] - a[1])) if (groups.length < 5 && groups.every(g => Math.abs(g.at - u) > 2) && (!groups.length || frames >= 48)) groups.push({ at: u, notes: [], frames });
    for (const n of known) groups.reduce((a, b) => (Math.abs(b.at - units(n)) < Math.abs(a.at - units(n)) ? b : a)).notes.push(n);
    set(k, groups[0].notes);
    for (const g of groups.slice(1)) {
      if (kinds.length >= max || (g.notes.length < 2 && g.frames < 96)) continue;
      const x: TrkKind = { ...k, ins: { ...k.ins }, notes: g.notes };
      set(x, g.notes);
      if (Math.abs(x.ins.tune - k.ins.tune) < 2) continue;
      k.notes = k.notes.filter(n => !g.notes.includes(n)); kinds.push(x);
    }
  }
}

// ---- rows -----------------------------------------------------------------------------------------------------------
/** what the parts of the import work on: the recording, the song as far as it is made, and all its rows in one line for
 *  each channel */
interface Work {
  rec: TrkRecording; song: TrkSong; voices: TrkVoiceTrace[]; kinds: TrkKind[]; notes: TrkHeardNote[];
  /** the frame each row starts in, and how many there are */
  rows: number[]; count: number;
  /** the ends of notes that a late note's row had no room for */
  ends: { voice: number; row: number; arg: number }[];
  filter: Filter[]; cells: TrkRow[][]; semi: Float32Array; tuning: number;
}
const nearest = (rows: readonly number[], t: number): number => { let b = 0; for (let i = 0; i < rows.length; i++) if (Math.abs(rows[i] - t) < Math.abs(rows[b] - t)) b = i; return b; };

/** the notes, their ties and their ends */
function write(w: Work): void {
  w.ends = [];
  const { cells, rows, kinds } = w, f = trkFrequencies(w.song.clock);
  for (const n of w.notes) {
    const line = cells[n.voice], late = trkEarly(n, rows), k = kinds[n.ins];
    // (the note before it is let go in this row, before the late one: the row before may say so)
    const now = line[n.row];
    if (n.delay && n.row && (now.note === NOTE_OFF || now.cmd === CMD.cut)) w.ends.push({ voice: n.voice, row: n.row - 1, arg: rows[n.row] - rows[n.row - 1] + (now.note === NOTE_OFF ? 0 : now.arg) });
    line[n.row] = { note: n.base + 1, ins: n.ins + 1, cmd: n.delay ? CMD.late : 0, arg: n.delay };
    const tuned = Math.pow(2, k.ins.tune / 384);
    let pos = f[Math.max(0, Math.min(NOTE_MAX - 1, n.base))] * tuned;
    for (const [j, t] of n.ties.entries()) {
      if (t.slides) { pos = trkWriteSlide(line, w.voices[n.voice], n, t, pos, rows, Math.min(w.count, n.ties[j + 1]?.row ?? w.count), Math.pow(2, -w.tuning / 12), tuned, w.song.clock); continue; }
      const note = n.base + Math.round(t.shift) + 1;
      if (note < 1 || note > NOTE_MAX || t.row >= w.count || line[t.row].note) continue;
      pos = f[note - 1] * tuned;
      line[t.row] = { note, ins: 0, cmd: CMD.glide, arg: t.frames ? Math.max(1, Math.min(255, Math.round(t.by / 4))) : 0 };
    }
    if (n.off >= n.end) continue;
    // let go by the instrument itself? (One that opens its gate again, as for the hits of a roll, where this note stays let
    // go has to have it from the row)
    const age = n.off - n.from, p = trkPlayedSteps(k.ins, Math.max(age + 2, n.len)).wave, own = w.voices[n.voice].ctrl;
    if (!(p[age] & 1) || (age > 0 && !(p[age - 1] & 1))) {
      let again = 0;
      if (k.ins.restart !== 'legato') for (let t = age + 1; t < n.len; t++) if (p[t] & 1) again += own[n.from + t] & 1 ? -1 : 1;
      if (again <= 0) continue;
    }
    const off = n.off - late;
    let r = n.row;
    while (r + 1 < w.count && rows[r + 1] <= off) r++;
    if (r > n.row && off - rows[r] <= 1 && !line[r].note) line[r] = { ...line[r], note: NOTE_OFF };
    else if (!line[r].cmd && off - rows[r] > 0) line[r] = { ...line[r], cmd: CMD.cut, arg: Math.min(255, off - rows[r]) };
    else if (r + 1 < w.count && !line[r + 1].note) line[r + 1] = { ...line[r + 1], note: NOTE_OFF };
  }
}
/** the volume of the whole, which the samples' channel changes */
function volumes(w: Work, over: number): void {
  const { filter, rows, cells, song } = w, f = filter[0].volume, line = cells[cells.length - 1];
  let now = f[Math.min(f.length - 1, rows[0] + 2)];
  song.volume = now;
  // (samples through the volume register say nothing of the volume)
  if (w.rec.volumeWrites > 400) { song.volume = 15; return; }
  for (let r = 1; r < w.count && rows[r] + 1 < over; r++) { const v = f[Math.min(f.length - 1, rows[r] + 1)]; if (v !== now) { line[r] = { note: 0, ins: 0, cmd: CMD.volume, arg: v }; now = v; } }
}
/** The rows' lengths where they are not those the song starts with, as commands in the samples' channel. `round`: the row
 *  the song goes back to from `end`, whose length must not depend on what was before. */
function tempo(w: Work, end: number, round: number): void {
  const { rows, song, cells } = w, last = cells.length - 1, line = cells[last];
  for (const c of cells) for (let r = 0; r < w.count; r++) if (c[r].cmd === CMD.speed) c[r] = { ...c[r], cmd: 0, arg: 0 };
  // (a song of one swing all through needs none, if it goes round after an even number of rows)
  const run = (put: boolean, free: boolean): boolean => {
    const s: [number, number] = [song.speed[0], song.speed[1]];
    let none = true;
    for (let r = 0; r < Math.min(end, w.count); r++) {
      const d = rows[r + 1] - rows[r], want = d === s[r & 1] && !(r === round && !free);
      if (want) continue;
      none = false; s[0] = s[1] = d;
      if (!put) continue;
      const at = !line[r].cmd ? line : cells.slice(0, last).find(c => !c[r].cmd) ?? line;
      // (no room in any channel: the volume waits for the next row)
      if (at[r].cmd && r + 1 < w.count && !line[r + 1].cmd) line[r + 1] = { ...line[r + 1], cmd: at[r].cmd, arg: at[r].arg };
      at[r] = { ...at[r], cmd: CMD.speed, arg: d };
    }
    return none;
  };
  if (!run(false, true) || (round >= 0 && song.speed[0] !== song.speed[1] && ((end - round) & 1))) run(true, round < 0);
}

// ---- the song beside the recording ----------------------------------------------------------------------------------
/** the song as it stands, all in one scene */
function straight(w: Work): TrkSong {
  return { ...w.song, patterns: w.cells.map(rows => ({ name: '', rows })), scenes: [{ name: '', rows: w.count, cells: w.cells.map((_, i): TrkCell => ({ pattern: i, transpose: 0 })) }], loop: -1 };
}
/** the registers of a song after each frame, from its first row's */
function record(song: TrkSong, rows: number): Uint8Array[] {
  const e = new TrkEngine(song), out: Uint8Array[] = [];
  e.play(); e.tick(); e.tick();
  for (let r = 0; r < rows;) {
    e.tick();
    const x = new Uint8Array(25 * song.sids);
    for (let s = 0; s < song.sids; s++) x.set(e.regs[s], s * 25);
    out.push(x);
    if (e.count === 0) r++;
  }
  return out;
}
const freqOf = (x: Uint8Array, v: number): number => { const o = ((v / 3) | 0) * 25 + (v % 3) * 7; return x[o] | (x[o + 1] << 8); };
const ctrlOf = (x: Uint8Array, v: number): number => x[((v / 3) | 0) * 25 + (v % 3) * 7 + 4];
/** the shares of the frames that are heard in which the song has the same note and waveform, and the same gate too */
function compare(w: Work, played: Uint8Array[], rows: number): { note: number; gate: number } {
  const from = w.rows[0], n = Math.min(played.length, w.rows[rows] - from, w.voices[0].n - from);
  let all = 0, good = 0, gate = 0;
  w.voices.forEach((v, i) => {
    // (what is heard before the song's first row is missed)
    for (let t = 0; t < from; t++) if (v.level[t]) all++;
    for (let t = 0; t < n; t++) {
      if (!v.level[t + from]) continue;
      const x = played[t], c = ctrlOf(x, i);
      all++;
      if ((c ^ v.ctrl[t + from]) & 0xf0 || Math.abs(w.semi[freqOf(x, i)] - v.pitch[t + from]) > 0.5) continue;
      good++; if (!((c ^ v.ctrl[t + from]) & 1)) gate++;
    }
  });
  return { note: all ? good / all : 1, gate: all ? gate / all : 1 };
}

/** the frames and semitones over which the way a pitch goes is told, and how far from the tune's it may be */
const WAY = 8, WAY_OFF = 0.3, FAR = 0.2;
/** what a song may stray once it went round: a note of a few frames */
const LOST = 60;
/** The frames of each voice in which the song is not as the tune, and how much that is: 3 where it has another note or
 *  waveform, 1 where its pitch is a little off or only goes another way. */
function strayed(w: Work, played: readonly Uint8Array[]): Uint8Array[] {
  const from = w.rows[0];
  return w.voices.map((v, i) => {
    const out = new Uint8Array(v.n), pitch = (t: number) => w.semi[freqOf(played[t - from], i)];
    let run = 0;
    for (let t = from; t < Math.min(v.n, from + played.length); t++) {
      const c = ctrlOf(played[t - from], i), same = !((c ^ v.ctrl[t]) & 0xf0);
      run = same && v.level[t] && !(c & 0x80) ? run + 1 : 0;
      if (v.level[t] && (!same || Math.abs(pitch(t) - v.pitch[t]) > FAR || (run > WAY && Math.abs(pitch(t) - pitch(t - WAY) - v.pitch[t] + v.pitch[t - WAY]) > WAY_OFF))) out[t] = same && Math.abs(pitch(t) - v.pitch[t]) <= 0.5 ? 1 : 3;
    }
    return out;
  });
}
/** the song's voices: their control registers, and how loud they are */
function loudness(w: Work, played: readonly Uint8Array[]): { ctrl: Uint8Array; level: Float32Array }[] {
  const all = w.voices.map((_, v) => { const o = ((v / 3) | 0) * 25 + (v % 3) * 7, of = (r: number) => Uint8Array.from(played, x => x[o + r]); return { ctrl: of(4), ad: of(5), sr: of(6) }; });
  return trkLoudness(all, trkClock(w.rec) / w.rec.rate).map((level, v) => ({ ctrl: all[v].ctrl, level }));
}
/** What a song has that the tune has not, but for its notes, in each frame of a voice: 3 where it sounds and the tune is
 *  silent, or its filter has no kind and lets nothing through; 1 where that has another kind, another cutoff, or the voice
 *  goes the other way. (Not how loud it is where the tune's registers have a note: its attack may be a matter of chance,
 *  another one in each round.) */
function besides(w: Work, played: readonly Uint8Array[], loud = loudness(w, played)): Uint8Array[] {
  const from = w.rows[0];
  return w.voices.map((v, i) => {
    const out = new Uint8Array(v.n), o = ((i / 3) | 0) * 25, f = w.filter[(i / 3) | 0];
    for (let t = from; t < Math.min(v.n, from + played.length); t++) {
      const x = played[t - from], own = v.route[t] ? f.mode[t] : -1, is = x[o + 0x17] >> (i % 3) & 1 ? (x[o + 0x18] >> 4) & 7 : -1;
      if (!v.level[t]) out[t] = is && loud[i].level[t - from] > 0.06 && (v.env[t] < 0.06 || !(v.ctrl[t] & 0xf0) || v.ctrl[t] & 8) ? 3 : 0;
      else if (own !== is) out[t] = is ? 1 : 3;
      else if (own > 0 && trkCutoffsApart(f.cutoff[t], (x[o + 0x16] << 3) | (x[o + 0x15] & 7), f.model) > 0.25) out[t] = 1;
    }
    return out;
  });
}
/** all of that, in frames of a voice, and 3 where it is twice as loud as the tune or half */
function otherwise(w: Work, played: readonly Uint8Array[], more: readonly Uint8Array[], loud: ReturnType<typeof loudness>): number {
  const from = w.rows[0];
  let sum = more.reduce((s, x) => x.reduce((p, q) => p + q, s), 0);
  w.voices.forEach((v, i) => {
    const { level } = loud[i], low = 0.03;
    for (let t = from; t < Math.min(v.n, from + played.length); t++) {
      const a = Math.max(low, v.level[t]), b = Math.max(low, level[t - from]);
      if (v.level[t] && (a > b * 2 || b > a * 2)) sum += 3;
    }
  });
  return sum;
}
/** a song as far as its rows are made, and where it is not as the tune */
interface Made { work: Work; forced: boolean; beside: number; away: Uint8Array[]; more: Uint8Array[]; other: number }
const slides = (n: TrkHeardNote): boolean => n.ties.some(t => t.slides);
/** The song as it is without slides, or with those that its instruments' curves do not follow as commands of the rows, as
 *  far as their notes are nearer to the tune's so. */
function withSlides(made: (slid: readonly Uint8Array[] | null) => Made | null): Made {
  const first = made(null)!, count = (x: Uint8Array, a = 0, b = x.length) => { let c = 0; for (let t = a; t < b; t++) c += x[t]; return c; }, lost = (m: Made) => m.away.reduce((c, x) => c + count(x), m.other);
  let best = first, slid = first.away;
  for (let i = 0; i < 2; i++) {
    const next = made(slid);
    if (!next) break;
    if (lost(next) < lost(best)) best = next;
    // (a note that was cut into parts is judged as the one it was)
    const till = (n: TrkHeardNote): number => next.work.notes.reduce((e, x) => (x.voice === n.voice && x.legato && x.from === e ? x.end : e), n.end);
    const worse = next.work.notes.filter(slides).map(n => ({ voice: n.voice, from: n.from, end: till(n) })).filter(n => count(next.away[n.voice], n.from, n.end) >= count(first.away[n.voice], n.from, n.end));
    if (!worse.length) break;
    slid = slid.map(x => x.slice());
    for (const n of worse) slid[n.voice].fill(0, n.from, n.end);
  }
  return best;
}
/** What the song misses put into rows that have room for a command. Each kind of command stays only when it helps. What
 *  comes back is what the song then plays. */
function repair(w: Work): Uint8Array[] {
  let now = restarts(w), good = compare(w, now, w.count);
  const byVoice = w.voices.map((_, v) => w.notes.filter(n => n.voice === v).sort((a, b) => a.row - b.row));
  /** the wrong frames of each note: of two that have as many the one that is further off is the worse */
  const misses = (played: Uint8Array[]): number[][] => byVoice.map((notes, v) => {
    const x = w.voices[v], from = w.rows[0], out = notes.map(() => 0);
    for (let i = 0; i < notes.length; i++) {
      const b = Math.min(i + 1 < notes.length ? w.rows[notes[i + 1].row] : x.n, from + played.length);
      for (let t = w.rows[notes[i].row]; t < b; t++) {
        if (!x.level[t]) continue;
        const d = Math.abs(w.semi[freqOf(played[t - from], v)] - x.pitch[t]);
        if ((ctrlOf(played[t - from], v) ^ x.ctrl[t]) & 0xf0 || d > 0.5) out[i] += 1 + Math.min(12, d) / 100;
      }
    }
    return out;
  });
  const attempt = (put: () => number, single = false) => {
    const was = w.cells.map(c => c.slice());
    if (!put()) return;
    let next = record(straight(w), w.count), g = compare(w, next, w.count);
    // (a command of a note's own goes where it makes that note worse)
    if (single) {
      const a = misses(now), b = misses(next);
      let some = false;
      byVoice.forEach((notes, v) => notes.forEach((n, i) => { if (b[v][i] <= a[v][i]) return; const to = i + 1 < notes.length ? notes[i + 1].row : w.count; for (let r = n.row; r < to; r++) w.cells[v][r] = was[v][r]; some = true; }));
      if (some) { next = record(straight(w), w.count); g = compare(w, next, w.count); }
    }
    if (g.note < good.note - 0.0005) { w.cells = was; return; }
    now = next; good = g;
  };
  attempt(() => vibratos(w), true);
  attempt(() => turns(w));
  attempt(() => leaves(w, now), true);
  attempt(() => stays(w, now, envelopes(w)));
  attempt(() => ends(w));
  attempt(() => filterRows(w, now));
  now = filterSteps(w, now);
  attempt(() => stays(w, now, hushes(w, now)));
  attempt(() => pulses(w));
  return now;
}
/** A voice that the player puts out (no waveform, the test bit) for some frames while the song's note is heard yet, as one with
 *  a long release is long after its instrument's steps: its release is made short in the row next to that, in the place of
 *  a cut a few frames into it. */
function hushes(w: Work, played: readonly Uint8Array[]): Louder[] {
  const from = w.rows[0], loud = loudness(w, played), put: Louder[] = [];
  w.voices.forEach((v, i) => {
    const line = w.cells[i], n = Math.min(v.n - from, played.length), { ctrl, level } = loud[i], over = (t: number) => level[t] > HUSHED && (!(v.ctrl[t + from] & 0xf0) || (v.ctrl[t + from] & 8) !== 0);
    let r = 0;
    for (let a = 0; a < n; a++) {
      if (!over(a)) continue;
      let b = a;
      while (b < n && over(b)) b++;
      while (r < w.count && w.rows[r] - from < a - 2) r++;
      let next = r + 1;
      while (next < w.count && !line[next].ins) next++;
      if (r < w.count && b - (w.rows[r] - from) >= 4 && (!line[r].cmd || (line[r].cmd === CMD.cut && line[r].arg < 4)) && (!line[r].note || line[r].note === NOTE_OFF) && !(next < w.count && w.kinds[line[next].ins - 1].ins.restart === 'legato')) {
        // (to the end of the next note: its attack may come at once then, where it came late as the tune's does)
        let to = next + 1;
        while (to < w.count && !line[to].ins) to++;
        put.push({ v: i, r, was: line[r], to: w.rows[to] ?? Infinity });
        line[r] = { ...line[r], note: ctrl[w.rows[r] - from] & 1 ? NOTE_OFF : line[r].note, cmd: CMD.sr, arg: 0 };
      }
      a = b;
    }
  });
  return put;
}
/** How the notes of an instrument begin: whether the envelope is emptied before them, and their first frames. `sr`: the sustain
 *  and release a note has for it, by those of its own. */
type Beginning = Pick<TrkInstrument, 'restart' | 'test' | 'steps' | 'stepLoop'> & { sr?: (own: { ad: number; sr: number }) => number };
/** Notes that have their attack in their second frame. Most players empty the envelope and then write the new one before the
 *  gate, which gives an attack 33 ms late, where the tracker has it at once: a first frame with the test bit is silent, as
 *  the tune is there. The steps go on after it as they did. null: there is no room for that. */
function aFrameLate(i: TrkInstrument): Beginning | null {
  const [s, ...rest] = i.steps, round = i.stepLoop === 0, short = s.frames === 1;
  if (i.test || (round && !short && i.steps.length >= STEPS_MAX)) return null;
  // (the first step is a frame shorter: where they go round to it, it stands whole after the last one)
  const steps = !rest.length ? i.steps : [...(short ? [] : [{ ...s, frames: s.frames - 1 }]), ...rest, ...(round ? [s] : [])];
  return { restart: 'hard', test: true, steps, stepLoop: !rest.length || i.stepLoop < 0 ? i.stepLoop : round ? (short ? 0 : 1) : i.stepLoop - (short ? 1 : 0) };
}
/** The same with its gate held for some frames more. null: it is not let go in its steps or for less than that, or there is no
 *  room. */
function heldOn(b: Beginning, frames: number): Beginning | null {
  const steps: TrkInstrument['steps'] = [], end = b.steps.length;
  let left = frames, i = 0;
  for (; i < end && left; i++) {
    // (the last step stands for as long as the note does)
    const s = b.steps[i], last = b.stepLoop < 0 && i === end - 1, on = last ? left : Math.min(left, s.frames);
    if (s.wave & 1) { if (left < frames) return null; steps.push(s); continue; }
    steps.push({ ...s, wave: s.wave | 1, frames: on });
    if (last || on < s.frames) steps.push(last ? s : { ...s, frames: s.frames - on });
    left -= on;
  }
  // (a round that begins in what is held is written out once as it was)
  const into = b.stepLoop >= 0 && b.stepLoop < i, more = steps.length - i;
  steps.push(...b.steps.slice(i), ...(into ? b.steps.slice(b.stepLoop) : []));
  return left || steps.length > STEPS_MAX ? null : { ...b, steps, stepLoop: b.stepLoop < 0 ? b.stepLoop : into ? steps.length - (end - b.stepLoop) : b.stepLoop + more };
}
/** the frames an instrument's gate is open from the first one on */
function openFor(b: Beginning): number {
  let n = b.test ? 1 : 0;
  for (const s of b.steps) { if (!(s.wave & 1)) return n; n += s.frames; }
  return Infinity;
}
/** Whether the envelope is emptied before the notes of an instrument, and whether they start a frame late: they are played
 *  each way, and have the one that comes nearest to how loud the tune is. Where they are alike the tune's own stays, and notes
 *  that are much nearer another way have an instrument of their own, unless they are only some few of many. What comes back
 *  is what the song then plays. */
function restarts(w: Work): Uint8Array[] {
  const some = w.kinds.filter(k => k.notes.length && k.ins.restart !== 'legato'), from = w.rows[0];
  if (!some.length) return record(straight(w), w.count);
  const own = new Map([...some.map(k => k.ins), ...some.flatMap(k => k.notes.flatMap(n => [n, n.plain]))].map(x => [x, x.sr] as [{ ad: number; sr: number }, number]));
  const wears = (x: { ad: number; sr: number }, by: Beginning, sr = own.get(x)!) => { x.sr = by.sr ? by.sr({ ad: x.ad, sr }) : sr; };
  /** an instrument, and its notes, begin so (`like`: one that has been made of another) */
  const begins = (k: TrkKind, x: Beginning, like = k) => {
    const { restart, test, steps, stepLoop } = x;
    Object.assign(k.ins, { restart, test, steps, stepLoop }); wears(k.ins, x, own.get(like.ins));
    for (const n of k.notes) { wears(n, x); wears(n.plain, x); }
    Object.assign(k, trkPlayedSteps(k.ins, k.wave.length));
  };
  const silent = (n: TrkHeardNote) => w.voices[n.voice].level[n.from] < HUSHED;
  const ways = some.map(({ ins, notes }): (Beginning | null)[] => {
    const { restart, test, steps, stepLoop, ad, sr } = ins, is: Beginning = { restart, test, steps, stepLoop }, late = notes.some(silent) ? aFrameLate(ins) : null;
    const other: Beginning = { ...is, restart: restart === 'hard' ? 'soft' : 'hard' }, hard = late ?? (test ? { ...is, restart: 'hard' as const } : null), short = hard && openFor(hard) < 2 ? hard : null;
    // (a gate of one frame: the attack comes when it is off again, and falls from full level then)
    return [is, other, late, late && { ...late, restart: 'soft' as const }, ...[1, 2].map(n => short && heldOn(short, n)), short && sr < 0xf0 ? { ...short, sr: x => x.sr | 0xf0 } : null,
      // (and one that falls to nothing at once with its gate on: the same with its decay as the release)
      hard && !short && sr < 0x10 && (ad & 15) < 6 ? { ...hard, sr: x => 0xf0 | (x.ad & 15), steps: hard.steps.map(s => ({ ...s, wave: s.wave & ~1 })) } : null];
  });
  // (an attack that comes 33 ms late is a matter of chance where the gate is open for one frame)
  const chance = (i: number, x: number) => x > 0 && ways[i][x]?.restart === 'soft' && openFor(ways[i][x]!) < 2;
  /** how far each note is from as loud as it is (its last frames are the next one's: it is emptied there), and all of an
   *  instrument, and how many of its notes are not heard */
  const play = (of: readonly TrkKind[]): { off: Map<TrkHeardNote, number>; all: number[]; sum: number; gone: number[] } => {
    // (with the envelopes that notes have of their own, by commands that come later)
    const cells = w.cells;
    w.cells = cells.map(c => c.slice()); envelopes(w);
    const played = record(straight(w), w.count), loud = loudness(w, played), off = new Map<TrkHeardNote, number>(), gone = of.map(() => 0);
    w.cells = cells;
    const all = of.map((k, i) => k.notes.reduce((s, n) => {
      const a = w.voices[n.voice].level, b = loud[n.voice].level;
      let c = unlike(w, loud, n.voice, n.from - EMPTIED, n.end - EMPTIED), was = 0, is = 0;
      for (let t = Math.max(from, n.from); t < Math.min(n.from + 16, n.end - EMPTIED, from + b.length); t++) { was += a[t]; is += b[t - from]; }
      if (was > 0.25 && is < was * 0.15) { gone[i]++; c += LOST_NOTE; }
      off.set(n, c);
      return s + c;
    }, 0));
    return { off, all, sum: all.reduce((x, y) => x + y, 0), gone };
  };
  const tries = ways[0].map((_, x) => { if (x && !ways.some(y => y[x])) return null!; some.forEach((k, i) => begins(k, ways[i][x] ?? ways[i][0]!)); return play(some); });
  // (the first frame of a note is not taken away where it is heard)
  const may = (i: number, x: number, n: TrkHeardNote) => ways[i][x] !== null && (!ways[i][x]!.test || ways[i][0]!.test || silent(n));
  const pick = (i: number, sure: boolean) => ways[i].reduce((a, _, x) => (!some[i].notes.every(n => may(i, x, n)) || (chance(i, x) && (sure || tries[x].gone[i] > tries[a].gone[i])) || tries[x].all[i] > tries[a].all[i] * 0.9 - 1 ? a : x), 0);
  let best = some.map((_, i) => pick(i, false));
  some.forEach((k, i) => begins(k, ways[i][best[i]]!));
  let is = best.some(x => x) ? play(some) : tries[0];
  const risky = (i: number) => chance(i, best[i]) && is.gone[i] > tries[0].gone[i];
  for (let k = 0; k < 3 && best.some((_, i) => risky(i)); k++) {
    best = best.map((x, i) => (risky(i) ? pick(i, true) : x));
    some.forEach((k, i) => begins(k, ways[i][best[i]]!));
    is = play(some);
  }
  // (one's notes begin where another's end: together they may be worse for it)
  if (is.sum > tries[0].sum) { best = best.map(() => 0); some.forEach((k, i) => begins(k, ways[i][0]!)); is = tries[0]; }
  // the notes that are much nearer another way go to an instrument that begins so. A note begins where the one before it ends, so
  // others may be off then: again, as long as it helps
  const way = new Map<TrkHeardNote, number>();
  some.forEach((k, i) => k.notes.forEach(n => way.set(n, best[i])));
  const of = some.map(k => k.notes), kindOf = new Map<string, TrkKind>(some.map((k, i) => [`${i} ${best[i]}`, k])), more: TrkKind[] = [], first = w.kinds.length;
  for (let round = 0; round < ROUNDS; round++) {
    const cells = w.cells.map(c => c.slice()), was = new Map(way), kinds = more.length;
    some.forEach((k, i) => {
      const nearer = (n: TrkHeardNote, x: number) => is.off.get(n)! - tries[x].off.get(n)!, to = ways[i].map((): TrkHeardNote[] => []);
      for (const n of of[i]) {
        const x = ways[i].reduce((p, _, q) => (q !== way.get(n) && may(i, q, n) && !chance(i, q) && (p < 0 || nearer(n, q) > nearer(n, p)) ? q : p), -1);
        if (x >= 0 && nearer(n, x) > NEARER) to[x].push(n);
      }
      to.forEach((apart, x) => {
        const key = `${i} ${x}`;
        if (!apart.length || (!kindOf.has(key) && (apart.length * 20 < of[i].length || w.kinds.length >= INSTRUMENTS_MAX || apart.reduce((c, n) => c + nearer(n, x), 0) < APART))) return;
        if (!kindOf.has(key)) {
          const y: TrkKind = { ...k, ins: { ...k.ins }, notes: [] };
          begins(y, ways[i][x]!, k);
          kindOf.set(key, y); more.push(y); w.kinds.push(y); w.song.instruments.push(y.ins);
        }
        for (const n of apart) way.set(n, x);
      });
    });
    const put = () => {
      for (const k of [...some, ...more]) k.notes = [];
      some.forEach((_, i) => { for (const n of of[i]) { const k = kindOf.get(`${i} ${way.get(n)}`)!, line = w.cells[n.voice]; k.notes.push(n); for (const x of [n, n.plain]) wears(x, ways[i][way.get(n)!]!); n.ins = w.kinds.indexOf(k); if (line[n.row].ins) line[n.row] = { ...line[n.row], ins: n.ins + 1 }; } });
    };
    if ([...way].every(([n, x]) => was.get(n) === x)) break;
    put();
    const now = play([...some, ...more]);
    if (now.sum < is.sum) { is = now; continue; }
    w.cells = cells; more.length = kinds; w.kinds.length = w.song.instruments.length = first + kinds;
    for (const [n, x] of was) way.set(n, x);
    put();
    break;
  }
  return record(straight(w), w.count);
}
/** what it costs that a note is not heard at all */
const LOST_NOTE = 2;
/** how often notes are taken apart at most */
const ROUNDS = 3;
/** what the notes of an instrument are nearer by together for them to have one of their own, in frames as wrong as silence for full */
const APART = 8;
/** and each of them */
const NEARER = 0.5;
/** the frames before a note in which its envelope is emptied */
const EMPTIED = 2;
/** how loud a note is at least that is put out, of 1 */
const HUSHED = 0.04;
/** the rows of a note */
const rowsOf = (w: Work, n: TrkHeardNote): number => { let r = n.row + 1; while (r < w.count && w.rows[r] < n.end - 2) r++; return r; };

/** a vibrato the instrument does not have, or has and this note does not */
function vibratos(w: Work): number {
  let k = 0;
  const widths = trkPulseHolds(w.voices, w.kinds, w.notes, w.rows, () => true);
  for (const n of w.notes) {
    const { ins, sways } = w.kinds[n.ins], own = ins.vibrato, line = w.cells[n.voice], end = rowsOf(w, n), at = (r: number) => Math.max(0, w.rows[r] - n.from);
    const set = (r: number, arg: number) => { line[r] = { ...line[r], cmd: CMD.vibrato, arg }; k++; }, depth = (r: number) => trkDepth(n, at(r));
    if (own.speed && !n.vibrato && n.len > own.delay + own.speed * 3 && !line[n.row].cmd && own.depth * own.speed > 12) { set(n.row, 0); continue; }
    const slid = n.ties.filter(t => t.slides), has = n.vibrato && n.vibrato.speed <= 15 && !(n.ties.every(t => depth(t.row) * n.vibrato!.speed < 6) && depth(n.row) * n.vibrato.speed < 6) ? n.vibrato : null;
    if (own.speed ? !slid.length : !has) continue;
    // (the pitch curve may have it, all through or for as long as the shorter notes sound; a row that the note's envelope,
    // its pulse width or its end has use for is left to them)
    const plain = ins.ad === n.ad && ins.sr === n.sr && !widths.has(n), free = (r: number) => !line[r].cmd && (r === n.row ? plain || !sways : !line[r].note) && !n.turns.some(t => t.row === r) && !w.ends.some(e => e.voice === n.voice && e.row === r);
    /** the row from which it is to be heard between two of the note's frames, -1: none */
    const start = (from: number, to: number): number => {
      let r = n.row;
      while (r + 1 < end && (at(r) < from || w.rows[r + 1] - w.rows[n.row] <= has!.delay)) r++;
      if (at(r) >= to) return -1;
      if (!sways && !from) return line[r].cmd || (r > n.row && line[r].note) ? -1 : r;
      const all: number[] = [];
      for (; r < end && at(r) < to; r++) if (free(r)) all.push(r);
      return (sways ? all[trkSwayFrom(w.voices[n.voice], n, ins, all.map(at), from, to)] : all.find(q => swings(n, at(q), to))) ?? -1;
    };
    // a slide is a straight line in the tune: what goes on stands still in it, and what is after it is looked at by itself
    let on = own.speed ? { ...own, from: 0 } : null, from = 0;
    for (let i = 0; i <= slid.length; i++) {
      const t = slid[i], r = has && (i || !own.speed) ? start(from, t ? t.frame : Infinity) : -1;
      if (r >= 0 && depth(r)) { set(r, (has!.speed << 4) | depth(r)); on = { ...has!, depth: depth(r), from: at(r) }; }
      if (!t) break;
      from = t.frame + t.frames;
      if (!on) continue;
      // (how far it goes in semitones, at the note the slide starts from and at the one it goes to)
      const { speed, depth: d, from: since } = on, wide = (up: number) => d * speed / 32 * Math.pow(2, (trkAbove(n, since, true) - up) / 12);
      if (Math.max(wide(i ? slid[i - 1].shift : 0), wide(t.shift)) < 0.2) continue;
      for (let q = t.row; q < end && at(q) < from - 4; q++) if (free(q)) { set(q, 0); on = null; break; }
    }
  }
  return k;
}
/** whether a note's pitch swings from its frame `from` on, before `to` */
function swings(n: TrkHeardNote, from: number, to: number): boolean {
  const { speed } = n.vibrato!, some = n.pitch.subarray(Math.min(n.len, from + 1), Math.min(n.len, to, from + 1 + speed * 3));
  return some.length >= speed * 2 && Math.max(...some) - Math.min(...some) >= 0.06;
}
/** the share of a row's frames a slide has to make right, and where the pitch leaps: over an arpeggio that the song does not
 *  have, a slide to its last note would be heard as a siren */
const SLID = 0.2, SLID_LEAPS = 0.6;
/** whether a voice's pitch leaps to and fro from frame `a` to `b` */
function leaps(v: TrkVoiceTrace, a: number, b: number): boolean {
  let up = 0, down = 0;
  for (let t = a + 1; t < b; t++) { const d = v.pitch[t] - v.pitch[t - 1]; if (d > 1.5) up++; else if (d < -1.5) down++; }
  return up > 0 && down > 0;
}
/** a pitch that leaves the note little by little */
function leaves(w: Work, now: Uint8Array[]): number {
  let k = 0;
  const o = w.rows[0], detune = Math.pow(2, -w.tuning / 12);
  for (const n of w.notes) {
    const v = w.voices[n.voice], line = w.cells[n.voice], end = rowsOf(w, n);
    let more = 0;
    for (let r = n.row; r < end; r++) {
      const a = w.rows[r] - o, b = Math.min(w.rows[r + 1], n.end) - o;
      if (r > n.row && line[r].note) more = 0;
      if (b - a < 3) break;
      // (a slide in the row of a glide would end that)
      if (n.ties.some(t => t.slides && r >= t.row && w.rows[r] - n.from < t.frame + t.frames)) continue;
      const off = (t: number) => v.freq[t + o] * detune - (freqOf(now[t], n.voice) + more);
      const right = (t: number, by: number) => Math.abs(w.semi[Math.max(1, Math.min(0xffff, Math.round(freqOf(now[t], n.voice) + more + by)))] - v.pitch[t + o]) <= 0.5;
      if (b > now.length) break;
      let same = 0, was = 0;
      for (let t = a; t < b; t++) if (v.level[t + o] && !((ctrlOf(now[t], n.voice) ^ v.ctrl[t + o]) & 0xf0)) { same++; if (right(t, 0)) was++; }
      if (same < (b - a) * 0.8 || v.ctrl[b - 1 + o] & 0x80 || line[r].cmd || right(b - 1, 0)) continue;
      const by = off(b - 1) / (b - 1 - a), arg = Math.min(255, Math.round(Math.abs(by) / 4)), step = Math.sign(by) * arg * 4;
      if (!arg) continue;
      let is = 0;
      for (let t = a; t < b; t++) if (v.level[t + o] && right(t, step * (t - a))) is++;
      if (is <= was || is < (b - a) * (leaps(v, a + o, b + o) ? SLID_LEAPS : SLID)) continue;
      line[r] = { ...line[r], cmd: by > 0 ? CMD.up : CMD.down, arg };
      more += step * (w.rows[r + 1] - w.rows[r]); k++;
    }
  }
  return k;
}
/** An envelope that is changed while its note sounds: in the rows of the changes, or the first free one after each. A note
 *  with no room for one of them has the envelope that is nearest without any. */
function turns(w: Work): number {
  let k = 0;
  for (const n of w.notes) {
    if (!n.turns.length) continue;
    const line = w.cells[n.voice], end = rowsOf(w, n), at: number[] = [];
    n.turns.forEach((t, i) => {
      const to = Math.min(end, i + 1 < n.turns.length ? n.turns[i + 1].row : end, t.row + 3);
      let r = Math.max(t.row, i ? at[i - 1] + 1 : 0);
      while (r < to && (line[r].cmd || line[r].note)) r++;
      at.push(r < to ? r : Infinity);
    });
    if (at.includes(Infinity)) { n.ad = n.plain.ad; n.sr = n.plain.sr; n.turns = []; continue; }
    n.turns.forEach((t, i) => { line[at[i]] = { ...line[at[i]], cmd: t.cmd, arg: t.arg }; k++; });
  }
  return k;
}
/** the ends of notes in a row that a late note has: as a cut in the row before, where there is room left */
function ends(w: Work): number {
  let k = 0;
  for (const e of w.ends) { const line = w.cells[e.voice], c = line[e.row]; if (!c.cmd && e.arg < 256) { line[e.row] = { ...c, cmd: CMD.cut, arg: e.arg }; k++; } }
  return k;
}
/** a command that changes how loud a voice is: the row it was put in, what stood there, and the frame it is heard to */
interface Louder { v: number; r: number; was: TrkRow; to: number }
/** Takes back those that leave their voice farther from as loud as it is than it was (`played`): a command is right by the tune's
 *  registers, but the song's attacks come at other times. How many stay. */
function stays(w: Work, played: readonly Uint8Array[], put: readonly Louder[]): number {
  if (!put.length) return 0;
  const before = loudness(w, played);
  let on = [...put];
  for (let k = 0; k < 3 && on.length; k++) {
    const now = loudness(w, record(straight(w), w.count)), worse = on.filter(x => unlike(w, now, x.v, w.rows[x.r], x.to) > unlike(w, before, x.v, w.rows[x.r], x.to) + WORSE);
    if (!worse.length) break;
    for (const { v, r, was } of worse) w.cells[v][r] = was;
    on = on.filter(x => !worse.includes(x));
  }
  return on.length;
}
/** by how much, in frames at full level */
const WORSE = 0.3;
/** how far a voice is from as loud as it is, from a frame to another */
function unlike(w: Work, is: readonly { level: Float32Array }[], v: number, a: number, b: number): number {
  const x = w.voices[v].level, y = is[v].level, from = w.rows[0];
  let c = 0;
  for (let t = Math.max(from, a); t < Math.min(b, x.length, from + y.length); t++) c += Math.abs(Math.sqrt(x[t]) - Math.sqrt(y[t - from]));
  return c;
}
/** an envelope of a note's own */
function envelopes(w: Work): Louder[] {
  const put: Louder[] = [];
  for (const n of w.notes) {
    const i = w.kinds[n.ins].ins, line = w.cells[n.voice], was = line[n.row];
    if (was.cmd || (i.ad === n.ad && i.sr === n.sr)) continue;
    const sr = i.sr !== n.sr;
    line[n.row] = { ...was, cmd: sr ? CMD.sr : CMD.ad, arg: sr ? n.sr : n.ad }; put.push({ v: n.voice, r: n.row, was, to: n.end - EMPTIED });
  }
  return put;
}
/** The filter's kind in most of the frames `a` to `b` (`now` where that is no answer), and the middle one of the
 *  resonances it has there: a player may have another kind for one frame of each beat, and a row that took that one's
 *  would sound of it all through. */
function usualFilter(f: Filter, a: number, b: number, now: number): { mode: number; res: number } {
  const ways = new Map<number, number>();
  for (let t = a; t < b; t++) ways.set(f.mode[t], (ways.get(f.mode[t]) ?? 0) + 1);
  let mode = now, c = ways.get(now) ?? 0;
  for (const [x, n] of ways) if (n > c) { mode = x; c = n; }
  const res: number[] = [];
  for (let t = a; t < b; t++) if (f.mode[t] === mode) res.push(f.res[t]);
  return { mode, res: res.sort((x, y) => x - y)[res.length >> 1] };
}
/** what a cutoff in a row has to put right, in frames that sound quite otherwise */
const CUT = 1;
/** the filter where no instrument leads it, or leads it another way: its kind, and its cutoff in steps */
function filterRows(w: Work, now: Uint8Array[]): number {
  let k = 0;
  const o = w.rows[0];
  w.filter.forEach((f, s) => {
    const of = [0, 1, 2].map(v => v + s * 3), leads = new Uint8Array(w.count);
    // (the last voice whose note leads it in each row, and one: a command of a voice before it is undone by that note)
    for (const n of w.notes) if (of.includes(n.voice) && w.kinds[n.ins].ins.filter.use === 'own') leads[n.row] = Math.max(leads[n.row], n.voice + 1);
    // (what a cutoff costs where something is heard through the filter, in the frames of a row)
    const through = (v: number, t: number) => w.voices[v].route[t + o] && w.voices[v].level[t + o] > 0, heard = Array.from({ length: now.length }, (_, t) => of.some(v => through(v, t))), q = s * 25;
    const costs = (r: number, at: (t: number) => number): number => { let c = 0; for (let t = w.rows[r] - o; t < Math.min(w.rows[r + 1] - o, now.length); t++) if (heard[t]) c += trkCutoffsApart(f.cutoff[t + o], at(t), f.model); return c; };
    const played = (t: number) => (now[t][q + 0x16] << 3) | now[t][q + 0x15];
    /** the command that holds the middle one of a row's cutoffs */
    const middle = (r: number): number => { const line: number[] = []; for (let t = w.rows[r] - o; t < Math.min(w.rows[r + 1] - o, now.length); t++) if (heard[t]) line.push(f.cutoff[t + o]); return line.length ? Math.min(255, Math.round(line.sort((x, y) => x - y)[line.length >> 1] / 8)) : -1; };
    /** whether the rows up to where an instrument leads it again are nearer with commands from here on: one stops its curve for good */
    const better = (r: number, arg: number): boolean => {
      let is = 0, was = 0, hold = arg * 8;
      for (let i = r; i < w.count && w.rows[i] - o < now.length && (i === r || !leads[i]); i++) {
        const m = i > r && of.some(v => !w.cells[v][i].cmd) ? middle(i) : -1;
        let c = costs(i, () => hold);
        if (m >= 0) { const x = costs(i, () => m * 8); if (c - x > CUT) { c = x; hold = m * 8; } }
        is += c; was += costs(i, played);
      }
      return was - is > CUT;
    };
    /** the frames of a row in which a voice is heard through the filter, and past it */
    const ways = (v: number, r: number): [number, number] => {
      let a = 0, b = 0;
      for (let t = w.rows[r] - o; t < Math.min(w.rows[r + 1] - o, now.length); t++) if (through(v, t)) a++; else if (w.voices[v].level[t + o] > 0) b++;
      return [a, b];
    };
    /** whether a voice that a command puts through the filter from a row on is right for longer than it is wrong: up to its
     *  next note, for no command takes it out (one that did would leave the filter with no kind, for all of them) */
    const worth = (v: number, r: number): boolean => {
      let c = 0;
      for (let i = r; i < w.count && (i === r || !w.cells[v][i].ins); i++) { const [a, b] = ways(v, i); c += a - b; }
      return c > CUT;
    };
    let held = -1, kind = -1;
    /** the voices that a command has put through the filter, until their next note */
    const put = new Set<number>();
    for (let r = 0; r < w.count; r++) {
      const a = w.rows[r] - o, b = Math.min(w.rows[r + 1] - o, now.length);
      if (leads[r]) { held = -1; kind = -1; }
      for (const v of of) if (w.cells[v][r].ins) put.delete(v);
      if (b - a < 2) break;
      const heardIn = of.map(v => ways(v, r)), sounds = of.filter((_v, i) => heardIn[i][0]);
      const x = now[(a + b) >> 1], res = kind < 0 ? x[q + 0x17] >> 4 : kind >> 4, mode = kind < 0 ? (x[q + 0x18] >> 4) & 7 : kind & 7;
      const goes = (v: number) => put.has(v) || !!(x[q + 0x17] >> (v % 3) & 1);
      if (!sounds.length) continue;
      const free = of.filter(v => !w.cells[v][r].cmd && v + 1 >= leads[r]);
      const { mode: wantMode, res: wantRes } = usualFilter(f, a + o, b + o, mode);
      // (one that goes past it in the song: the command puts its voice through it)
      const into = sounds.filter(v => free.includes(v) && !goes(v) && heardIn[v % 3][0] > heardIn[v % 3][1] && worth(v, r));
      if (!into.length && (wantMode !== mode || Math.abs(wantRes - res) > 2)) into.push(...sounds.filter(v => free.includes(v) && goes(v)).slice(0, 1));
      if (wantMode) for (const v of into) {
        w.cells[v][r] = { ...w.cells[v][r], cmd: CMD.filter, arg: (wantRes << 4) | wantMode };
        free.splice(free.indexOf(v), 1); put.add(v); kind = (wantRes << 4) | wantMode; k++;
      }
      // (the middle of the row's cutoffs: one command holds it for the row)
      const arg = free.length ? middle(r) : -1;
      if (arg < 0 || costs(r, t => (held >= 0 ? held : played(t))) - costs(r, () => arg * 8) <= CUT || (held < 0 && !better(r, arg))) continue;
      const v = free.includes(sounds[0]) ? sounds[0] : free[0];
      w.cells[v][r] = { ...w.cells[v][r], cmd: CMD.cutoff, arg }; held = arg * 8; k++;
    }
  });
  return k;
}
/** Frames of an instrument's notes in which the filter has another kind than the rows give it, as a drum that is heard for
 *  a frame through band pass over a bass with low pass: its steps say it there. Each instrument has it only where fewer
 *  frames are wrong so. What comes back is what the song then plays. */
function filterSteps(w: Work, now: Uint8Array[]): Uint8Array[] {
  const from = w.rows[0], n = Math.min(now.length, w.voices[0].n - from), kindIn = (x: Uint8Array[], s: number, t: number) => (x[t][s * 25 + 0x18] >> 4) & 7;
  // where something is heard through each filter, in the tune
  const heard = w.filter.map((f, s) => { const h = new Uint8Array(n); for (let t = 0; t < n; t++) for (let v = s * 3; v < s * 3 + 3; v++) if (f.mode[t + from] && w.voices[v].route[t + from] && w.voices[v].level[t + from] > 0) h[t] = 1; return h; });
  /** the frames of a note that it can say something of */
  const each = (note: TrkHeardNote, f: (t: number, age: number, s: number) => void) => { const s = (note.voice / 3) | 0; for (let t = Math.max(0, note.from - from); t < Math.min(n, note.end - from, note.from - from + FILTER_LOOK); t++) if (heard[s][t]) f(t, t + from - note.from, s); };
  const wrong = (k: TrkKind, x: Uint8Array[]): number => { let c = 0; for (const y of k.notes) each(y, (t, _, s) => { if (kindIn(x, s, t) !== w.filter[s].mode[t + from]) c++; }); return c; };
  const changed: { k: TrkKind; steps: TrkInstrument['steps']; stepLoop: number; before: number }[] = [];
  for (const k of w.kinds) {
    if (!k.notes.length || k.ins.filter.use === 'off') continue;
    const frames = trkFilterFrames();
    for (const y of k.notes) each(y, (t, age, s) => { const m = w.filter[s].mode[t + from]; (kindIn(now, s, t) === m ? frames[age].right : frames[age].gain)[m]++; });
    const kinds = trkFilterKinds(frames), made = kinds && trkFilteredSteps(k.ins, kinds);
    if (!made) continue;
    changed.push({ k, steps: k.ins.steps, stepLoop: k.ins.stepLoop, before: wrong(k, now) });
    Object.assign(k.ins, made);
  }
  if (!changed.length) return now;
  let next = record(straight(w), w.count);
  // (two that are heard at once may each say another kind: one whose frames are no nearer for it goes back)
  for (let round = 0; round < 3; round++) {
    const worse = changed.filter(c => c.k.ins.steps !== c.steps && wrong(c.k, next) >= c.before);
    if (!worse.length) break;
    for (const c of worse) Object.assign(c.k.ins, { steps: c.steps, stepLoop: c.stepLoop });
    next = record(straight(w), w.count);
  }
  return next;
}
/** the pulse widths that are held by a command of the note's own */
function pulses(w: Work): number {
  const all = trkPulseHolds(w.voices, w.kinds, w.notes, w.rows, n => !w.cells[n.voice][n.row].cmd);
  for (const [n, arg] of all) { const line = w.cells[n.voice]; line[n.row] = { ...line[n.row], cmd: CMD.pulse, arg }; }
  return all.size;
}

// ---- patterns and scenes --------------------------------------------------------------------------------------------
interface Cut { size: number; scenes: { at: number; rows: number }[]; loop: number; end: number; round: boolean }
/** a stretch of a channel as text without its height, and the note it starts from */
function stretch(line: readonly TrkRow[], at: number, size: number): { key: string; low: number } {
  let low = 0, key = '';
  for (let r = at; r < at + size; r++) {
    const c = line[r];
    if (!c || isEmptyRow(c)) { key += '.'; continue; }
    if (c.note && c.note <= NOTE_MAX && !low) low = c.note;
    key += `${c.note === NOTE_OFF ? 'x' : c.note ? c.note - low : ''},${c.ins},${c.cmd},${c.arg};`;
  }
  return { key, low };
}
/** The rows cut into scenes: the bars that let the most patterns be used again. */
function arrange(w: Work, round: { from: number; to: number } | null): Cut {
  let best: Cut | null = null, least = Infinity;
  for (const size of [64, 32, 48, 96, 128]) for (const first of new Set([0, (round?.from ?? 0) % size, 16, 32])) {
    if (first >= size || (first && first > w.count - 1)) continue;
    const scenes: { at: number; rows: number }[] = [];
    if (first) scenes.push({ at: 0, rows: first });
    let start = first, end = w.count, loop = -1;
    if (round) { while (start < round.from) start += size; end = start + round.to - round.from; if (end > w.count) continue; }
    for (let r = first; r < end; r += size) { if (round && r === start) loop = scenes.length; scenes.push({ at: r, rows: Math.min(size, end - r) }); }
    const seen = new Set<string>();
    for (const line of w.cells) for (const s of scenes) seen.add(stretch(line, s.at, s.at < first ? first : size).key);
    const cost = (seen.size * size + scenes.length * 8 + (first ? 24 : 0)) * (size === 64 ? 0.88 : 1) + (seen.size > PATTERNS_MAX || scenes.length > SCENES_MAX ? 1e6 + seen.size * 1e3 : 0);
    if (cost < least) { least = cost; best = { size, scenes, loop, end, round: loop >= 0 }; }
  }
  return best ?? { size: 64, scenes: Array.from({ length: Math.ceil(w.count / 64) }, (_, i) => ({ at: i * 64, rows: Math.min(64, w.count - i * 64) })), loop: -1, end: w.count, round: false };
}
/** The patterns and the scenes: a pattern that is there already is used again, also some semitones up or down. */
function build(w: Work, cut: Cut): { patterns: TrkPattern[]; scenes: TrkScene[]; loop: number; rows: number; short: boolean } {
  const patterns: TrkPattern[] = [], scenes: TrkScene[] = [], have = new Map<string, { pattern: number; low: number }[]>(), last = w.cells.length - 1;
  let rows = 0, short = false;
  // (a channel with nothing in a scene has its gate let go: only one that is let go already may be left empty)
  const open = new Uint8Array(last);
  for (const [i, s] of cut.scenes.entries()) {
    if (scenes.length >= SCENES_MAX) { short = true; break; }
    const fresh: TrkPattern[] = [], keys: [string, { pattern: number; low: number }][] = [];
    const cells = w.cells.map((line, ch): TrkCell | null => {
      const size = i + 1 < cut.scenes.length ? Math.min(cut.size, cut.scenes[i + 1].at - s.at) : cut.size, { key, low } = stretch(line, s.at, size);
      if (/^\.*$/.test(key) && (ch === last || !open[ch])) return null;
      const near = [...(have.get(key) ?? []), ...keys.filter(k => k[0] === key).map(k => k[1])].sort((a, b) => Math.abs(a.low - low) - Math.abs(b.low - low))[0];
      if (near && Math.abs(near.low - low) <= 48 && (ch < last || near.low === low)) return { pattern: near.pattern, transpose: low - near.low };
      const pattern = patterns.length + fresh.length;
      fresh.push({ name: ch === last ? 'Speed' : '', rows: Array.from({ length: size }, (_, r) => ({ ...(line[s.at + r] ?? emptyRow()) })) });
      keys.push([key, { pattern, low }]);
      return { pattern, transpose: 0 };
    });
    if (patterns.length + fresh.length > PATTERNS_MAX) { short = true; break; }
    patterns.push(...fresh);
    for (const [key, p] of keys) have.set(key, [...(have.get(key) ?? []), p]);
    for (let ch = 0; ch < last; ch++) for (let r = s.at; r < Math.min(w.count, s.at + s.rows); r++) { const c = w.cells[ch][r]; if (c.note) open[ch] = c.note === NOTE_OFF ? 0 : 1; }
    scenes.push({ name: `Scene ${scenes.length + 1}`, rows: s.rows, cells });
    rows += s.rows;
  }
  // (a last scene that is the one before where it goes round to: it may as well go round to that one)
  let loop = short ? -1 : cut.loop;
  const same = (a: TrkScene, b: TrkScene) => a.rows === b.rows && JSON.stringify(a.cells) === JSON.stringify(b.cells);
  while (loop > 0 && scenes.length - 1 > loop && same(scenes[scenes.length - 1], scenes[loop - 1])) { rows -= scenes.pop()!.rows; loop--; }
  return { patterns, scenes, loop, rows, short };
}

/** Names that say what an instrument is, as far as it can be heard. */
function names(song: TrkSong, kinds: readonly TrkKind[]): void {
  const n = new Map<string, number>();
  kinds.forEach((k, i) => {
    // (a drum may fall by its steps or by its pitch curve)
    const s = k.ins.steps, falls = k.ins.bend.points.some(p => p.t < 16 && Math.abs(p.v) > 96), noise = s.filter(x => x.wave & 0x80).reduce((a, x) => a + x.frames, 0), all = s.reduce((a, x) => a + x.frames, 0);
    const pitches = new Set(s.filter(x => !(x.wave & 0x80) && !x.abs).map(x => x.pitch)), bases = k.notes.map(x => x.base).sort((a, b) => a - b), mid = bases[bases.length >> 1] ?? 48;
    const what = s.every(x => !(x.wave & 0xf0)) ? 'Silence' : noise > all / 2 ? (mid > 60 ? 'Hat' : 'Noise') : noise && s.some(x => x.abs || x.wave & 0x10) && (s.length > 2 || falls) ? 'Drum' : k.ins.stepLoop >= 0 && pitches.size > 1 ? 'Arpeggio' : mid < 34 ? 'Bass' : 'Lead';
    const c = (n.get(what) ?? 0) + 1;
    n.set(what, c);
    song.instruments[i].name = c > 1 ? `${what} ${c}` : what;
  });
}
export type { TrkRowGrid };
