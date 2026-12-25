/* A .sid as a SidTracker song (spec 10.10): not read out of its player, of which there are hundreds, but listened to.
 * The tune is run (import-record.ts), the rows are found from when its notes start (import-rows.ts), and the notes are
 * sorted into instruments by how they sound (import-voice.ts). Here these are put together: rows with notes and
 * commands, patterns that are used again where they are the same or the same some semitones up or down, scenes, and
 * where the tune goes round. The song is then played by the tracker's own engine beside the recording: what is missed
 * gets a command where a row has room for one, and the share of frames that are right is told.
 *
 * What a tracker with steps, curves and one command a row cannot do is left out, and the report says so.
 */
import type { Roms } from '@mimir/sindri';
import { TrkEngine } from './engine';
import { trkRecordSid, trkSidHeader, type TrkRecordOptions, type TrkRecording } from './import-record';
import { trkPlayedRises } from './import-levels';
import { trkRowGrid, type TrkRowGrid } from './import-rows';
import { trkBendsOf, trkSwayFrom } from './import-bend';
import { shared, trkByChance, trkCutoffOf, trkEarly, trkLate, trkLevels, trkPlayedSteps, trkPulseGoesOn, trkPulseOf, trkGates, trkSortNotes, trkTuning, trkVoiceNotes, type TrkHeardNote, type TrkKind, type TrkVoiceTrace } from './import-voice';
import {
  CMD, emptyRow, INSTRUMENTS_MAX, isEmptyRow, newInstrument, newSong, NOTE_MAX, NOTE_OFF, PATTERNS_MAX, SCENES_MAX, SPEED_MAX, SPEED_MIN, tidySong, TUNE_MAX, trkClock, trkFrequencies, type TrkCell, type TrkInstrument, type TrkPattern, type TrkRow, type TrkScene, type TrkSong,
} from './song';

export { trkRecordSid, trkSidHeader, type TrkRecording, type TrkRecordOptions } from './import-record';

export interface TrkImportOptions extends Omit<TrkRecordOptions, 'calls'> {
  title?: string; author?: string; released?: string;
  /** the ROMs the SID player has (null: its stand-ins): which short notes are heard can hang on them */
  roms?: Roms | null;
}
export interface TrkImportReport {
  /** the frames listened to, and the seconds they last */
  frames: number; seconds: number;
  /** the frame the tune goes round in, null: it was not heard to */
  loopedAt: number | null;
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

/** semitones over C-0 of each value of the frequency register */
function semitones(clock: 'pal' | 'ntsc'): Float32Array {
  const c0 = trkFrequencies(clock)[57] / Math.pow(2, 57 / 12), s = new Float32Array(0x10000);
  for (let i = 0; i < 0x10000; i++) s[i] = i ? Math.max(-16, 12 * Math.log2(i / c0)) : -16;
  return s;
}

/** Any .sid as a song, by listening to it. Throws, in a sentence, when there is nothing to take. */
export function trkImportSid(sid: Uint8Array, opts: TrkImportOptions = {}): { song: TrkSong; report: TrkImportReport } {
  const rec = trkRecordSid(sid, { song: opts.song, seconds: opts.seconds });
  const notes: string[] = [], sids = rec.sids.length as 1 | 2, nv = sids * 3, semi = semitones(rec.clock);
  // a tune that goes round is known on: a little more of it than was heard, so that the bars come out
  let loop = rec.loop;
  const heardTo = rec.frames, extra = loop && loop.to - loop.from >= 48 ? 2200 : 0;
  if (loop && !extra) loop = null;
  const at = (t: number) => (t < heardTo ? t : rec.loop!.from + (t - heardTo) % (rec.loop!.to - rec.loop!.from));
  const total = heardTo + extra, voices: TrkVoiceTrace[] = [];
  for (let v = 0; v < nv; v++) voices.push(trace(rec, v, total, at, semi));
  // a tune that ends by the volume put to 0 is over there, whatever its player goes on to do (one that is heard to go round
  // has such a rest in each round)
  const quietAt = rec.volumeWrites > 400 ? heardTo : silentFrom(rec), over = heardTo - quietAt < rec.rate || (loop && quietAt > loop.from) ? heardTo : quietAt;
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
  const playing = !rec.loop && !rec.stop && over === heardTo && last > heardTo - rec.rate * 3;
  if (!starts.length) starts.push(voices.reduce((m, v) => Math.min(m, Math.max(0, v.level.findIndex(x => x > 0)) || m), last));
  const end = loop ? total : Math.min(total, last + 1), grid = trkRowGrid(starts, end), rows = loop ? again(grid.rows, loop, end) : grid.rows;
  // what still sounds as the tune is over was cut off (the volume, its frequency, its waveform or its envelope put to 0,
  // and not its gate let go with a release that is short): so it is here, in a row of its own, for these notes would die away over seconds
  const sounds = (v: TrkVoiceTrace, t: number) => (v.ctrl[t] & 0xf0) !== 0 && !(v.ctrl[t] & 8);
  // (the frame each voice was last heard in: a player may put them out one after the other)
  const until = voices.map(v => { let t = last; while (t > 0 && t > last - 6 && !v.level[t]) t--; return t; });
  const cutOff = !loop && !playing && last < heardTo - 1 ? voices.flatMap((v, i) => { const t = until[i]; return v.level[t] > 0.06 && (t + 1 >= over || !v.freq[t + 1] || !sounds(v, t + 1) || v.ctrl[t + 1] & 1) ? [i] : []; }) : [];
  // (a player that is stopped by its frequencies alone goes on for a frame or two: a gate that goes on in them is no note)
  const late = cutOff.some(i => { const v = voices[i], t = until[i] + 1; return t < over && !v.freq[t] && sounds(v, t) && v.ctrl[t] & 1; });
  if (cutOff.length) rows.push(rows[rows.length - 1] + grid.speed[0]);
  const count = rows.length - 1;

  const all: TrkHeardNote[] = [];
  const mute: TrkHeardNote[] = [];
  let beside = 0;
  for (let v = 0; v < nv; v++) { const x = trkVoiceNotes(voices[v], v, rows); all.push(...sounding(voices[v], late && x.notes.length > 1 ? x.notes.filter(n => n.from < last - 3) : x.notes, mute)); beside += x.beside; }
  const heard = new Set(all.filter(n => n.count.some(c => c > 0)).map(n => n.voice)).size;
  if (!heard) throw new Error('There is nothing to take from this .sid: no note starts in it');
  const spare = mute.length || cutOff.length ? 1 : 0, most = INSTRUMENTS_MAX - spare, { kinds, forced } = trkSortNotes(voices, all, most, rows);
  // which of the shortest notes had an attack, as the tune is heard: told by its run in the player's C64 where it is a
  // matter of chance
  let rises = rec.rises;
  const struck = (n: TrkHeardNote) => attacked(rises, n, at);
  if (kinds.some(k => trkByChance(k, struck).size)) rises = trkPlayedRises(sid, rec, opts.roms) ?? rises;
  trkGates(voices, kinds, most, rows, struck);
  silence(kinds, mute); all.push(...mute);
  const filter = filters(rec, total, at);
  // (the silence that is still to come has its place)
  shape(voices, kinds, filter, INSTRUMENTS_MAX - (mute.length ? 0 : spare), rec.clock);
  let quiet = kinds.findIndex(k => k.ins.name === 'Silence');
  if (cutOff.length && quiet < 0) quiet = kinds.push(silent(0, 0)) - 1;

  const song = newSong();
  Object.assign(song, {
    title: opts.title ?? rec.title, author: opts.author ?? rec.author, released: opts.released ?? rec.released, sids, clock: rec.clock, speed: grid.speed,
    models: [rec.sids[0].model, rec.sids[1]?.model ?? rec.sids[0].model], address2: rec.sids[1]?.address ?? 0xd420, instruments: kinds.map(k => k.ins),
  });
  const work: Work = { rec, song, voices, kinds, notes: all, rows, count, filter, cells: Array.from({ length: nv + 1 }, () => Array.from({ length: count }, emptyRow)), ends: [], semi, tuning };
  write(work);
  for (const v of cutOff) work.cells[v][count - 1] = { note: 49, ins: quiet + 1, cmd: 0, arg: 0 };
  volumes(work, over);
  tempo(work, count, -1);
  repair(work);

  // where it goes round: known from the memory, else heard in the notes
  let round: { from: number; to: number } | null = null, sure = false;
  if (loop) {
    const from = rows.findIndex(r => r >= loop!.from), to = nearest(rows, rows[Math.max(0, from)] + loop.to - loop.from);
    if (from >= 0 && to > from) { round = { from, to }; sure = true; }
  }
  if (!round && playing) round = heardRound(work);
  const cut = arrange(work, round);
  tempo(work, cut.end, cut.round ? cut.scenes[cut.loop].at : -1);
  const made = build(work, cut);
  song.patterns = made.patterns; song.scenes = made.scenes; song.loop = made.loop;
  names(song, kinds);
  const out = tidySong(song), right = compare(work, record(out, made.rows), made.rows);

  // ---- what to know of it
  if (rec.stop) notes.push(`The tune stopped before its time: ${rec.stop}.`);
  if (made.short) notes.push(`The song has as many patterns as it can have: it ends after ${clockText((rows[made.rows] - rows[0]) / rec.rate)}.`);
  if (made.loop >= 0 && !sure) notes.push('Where the tune goes round was judged from its notes.');
  if (made.loop < 0 && playing) notes.push(`The tune still played after ${clockText(rec.frames / rec.rate)}: the song ends there. Import it with a longer time to have more of it.`);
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
      frames: rec.frames, seconds: rec.frames / rec.rate, loopedAt: rec.loop && loop ? rec.loop.to : made.loop >= 0 ? Math.min(rec.frames, rows[made.rows]) : null, voices: heard,
      instruments: out.instruments.length, patterns: out.patterns.length, exactness: right.note, gates: right.gate, notes,
    },
  };
}
const number = (v: number): string => String(Math.round(v * 10) / 10);
const clockText = (s: number): string => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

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
  const regs = rec.regs[(v / 3) | 0], gates = rec.gates[(v / 3) | 0], o = (v % 3) * 7, bit = 1 << (v % 3), scale = rec.hz / trkClock(rec), u8 = () => new Uint8Array(total);
  const x: TrkVoiceTrace = { n: total, ctrl: u8(), pitch: new Float32Array(total), freq: new Uint16Array(total), ad: u8(), sr: u8(), pulse: new Uint16Array(total), on: u8(), route: u8(), level: new Float32Array(total), still: u8(), env: new Float32Array(total) };
  for (let t = 0; t < total; t++) {
    const i = at(t), r = i * 25, f = Math.min(0xffff, Math.round((regs[r + o] | (regs[r + o + 1] << 8)) * scale));
    x.freq[t] = f; x.pitch[t] = semi[f]; x.ctrl[t] = regs[r + o + 4]; x.ad[t] = regs[r + o + 5]; x.sr[t] = regs[r + o + 6];
    x.pulse[t] = (regs[r + o + 2] | (regs[r + o + 3] << 8)) & 0xfff; x.on[t] = gates[i * 3 + (v % 3)]; x.route[t] = regs[r + 0x17] & bit ? 1 : 0;
  }
  x.level = trkLevels(x.ctrl, x.ad, x.sr, x.on);
  x.env = trkLevels(x.ctrl.map(c => (c & 1) | 0x40), x.ad, x.sr, x.on);
  // (an oscillator that stands still gives no sound)
  for (let t = 0; t < total; t++) if (!x.freq[t]) x.level[t] = 0;
  // (kept silent by its waveform: with the note's own release it would be heard, and an instrument has only that one)
  const own = x.sr.slice();
  for (let t = 1; t < total; t++) if (!(x.ctrl[t] & 1)) own[t] = own[t - 1];
  const env = trkLevels(x.ctrl.map(c => (c & 1) | 0x40), x.ad, own, x.on);
  for (let t = 0; t < total; t++) x.still[t] = env[t] > 0.06 && (!(x.ctrl[t] & 0xf0) || x.ctrl[t] & 8) ? 1 : 0;
  return x;
}
interface Filter { cutoff: Uint16Array; res: Uint8Array; mode: Uint8Array; volume: Uint8Array }
function filters(rec: TrkRecording, total: number, at: (t: number) => number): Filter[] {
  return rec.regs.map(regs => {
    const f: Filter = { cutoff: new Uint16Array(total), res: new Uint8Array(total), mode: new Uint8Array(total), volume: new Uint8Array(total) };
    for (let t = 0; t < total; t++) { const r = at(t) * 25; f.cutoff[t] = (regs[r + 0x16] << 3) | (regs[r + 0x15] & 7); f.res[t] = regs[r + 0x17] >> 4; f.mode[t] = (regs[r + 0x18] >> 4) & 7; f.volume[t] = regs[r + 0x18] & 15; }
    return f;
  });
}

// ---- the instruments' curves ----------------------------------------------------------------------------------------
/** an instrument whose notes start in a few clearly different ways, in this respect, as so many instruments */
function split(kinds: TrkKind[], of: (k: TrkKind, n: TrkHeardNote, t: number) => number, near: number, max: number, want: (k: TrkKind) => boolean): void {
  for (const k of [...kinds]) {
    if (k.notes.length < 4 || kinds.length >= max || !want(k)) continue;
    const groups: TrkHeardNote[][] = [];
    for (const n of [...k.notes].sort((a, b) => b.len - a.len)) {
      const g = groups.find(x => { const m = x[0], len = Math.min(m.len, n.len, 24); let d = 0; for (let t = 1; t < len; t++) d += Math.abs(of(k, m, t) - of(k, n, t)); return d / Math.max(1, len - 1) <= near; });
      if (g) g.push(n); else groups.push([n]);
      if (groups.length > 12) break;
    }
    if (groups.length < 2 || groups.length > 12) continue;
    groups.sort((a, b) => b.length - a.length);
    const big = groups.filter((g, i) => i === 0 || g.length >= Math.max(4, k.notes.length * 0.06));
    if (big.length < 2) continue;
    k.notes = [...big[0], ...groups.filter(g => !big.includes(g)).flat()];
    for (const g of big.slice(1)) { if (kinds.length >= max) { k.notes.push(...g); continue; } kinds.push({ ...k, ins: { ...k.ins }, notes: g, like: k.like ?? k }); }
  }
}
function shape(voices: readonly TrkVoiceTrace[], kinds: TrkKind[], filter: Filter[], max: number, clock: 'pal' | 'ntsc'): void {
  const pulses = (k: TrkKind) => k.ins.steps.some(s => s.wave & 0x40), sid = (n: TrkHeardNote) => filter[(n.voice / 3) | 0];
  split(kinds, (_, n, t) => trkLate(voices[n.voice].pulse, n, t), 0x90, max, k => pulses(k) && !trkPulseGoesOn(voices, k.notes) && shared(k.notes, (n, t) => trkLate(voices[n.voice].pulse, n, t), 64).alike < 0.9);
  split(kinds, (_, n, t) => trkLate(sid(n).cutoff, n, t), 60, max, k => k.route && shared(k.notes, (n, t) => trkLate(sid(n).cutoff, n, t), 32).alike < 0.92);
  /** the pulse widths of an instrument's notes, and what they do with the filter */
  const curves = (k: TrkKind): void => {
    trkPulseOf(voices, k);
    if (!k.route) return;
    const line = shared(k.notes, (n, t) => trkLate(sid(n).cutoff, n, t), 24), ways = new Map<number, number>();
    for (const n of k.notes) for (let t = n.from; t < n.from + Math.min(n.len, 24); t++) { const x = (sid(n).res[t] << 4) | sid(n).mode[t]; ways.set(x, (ways.get(x) ?? 0) + 1); }
    const [kind] = [...ways].reduce((a, b) => (b[1] > a[1] ? b : a));
    k.ins.filter = {
      use: line.alike > 0.6 ? 'own' : 'join', mode: kind & 7, resonance: kind >> 4,
      cutoff: trkCutoffOf(line.alike > 0.6 ? line.y : [line.y[0]]),
    };
  };
  for (const k of kinds) {
    curves(k);
    // the vibrato most of its longer notes have
    const long = k.notes.filter(n => n.len > 14), shaken = long.filter(n => n.vibrato);
    if (shaken.length * 2 > long.length) {
      const mid = (f: (x: { speed: number; depth: number; delay: number }) => number) => shaken.map(n => f(n.vibrato!)).sort((a, b) => a - b)[shaken.length >> 1];
      k.ins.vibrato = { speed: mid(x => x.speed), depth: mid(x => x.depth), delay: mid(x => x.delay) };
    }
    const hard = k.notes.filter(n => n.hard).length;
    if (k.ins.restart !== 'legato') k.ins.restart = hard * 2 >= k.notes.length ? 'hard' : 'soft';
  }
  const was = new Map(kinds.map(k => [k, k.notes.length]));
  tunings(voices, kinds, max);
  trkBendsOf(voices, kinds, max, clock);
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
    for (const n of notes) { const v = voices[n.voice]; for (let t = 0; t < n.len; t++) if (n.count[t] && !(v.ctrl[n.from + t] & 0x80)) { const d = v.pitch[n.from + t] - n.tone[t], x = d - Math.round(d); was += Math.abs(x); is += Math.abs(x - by); } }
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
      const x: TrkKind = { ...k, ins: { ...k.ins }, notes: g.notes, like: k.like ?? k };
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
  const { cells, rows, kinds } = w;
  for (const n of w.notes) {
    const line = cells[n.voice], late = trkEarly(n, rows), k = kinds[n.ins];
    // (the note before it is let go in this row, before the late one: the row before may say so)
    const now = line[n.row];
    if (n.delay && n.row && (now.note === NOTE_OFF || now.cmd === CMD.cut)) w.ends.push({ voice: n.voice, row: n.row - 1, arg: rows[n.row] - rows[n.row - 1] + (now.note === NOTE_OFF ? 0 : now.arg) });
    line[n.row] = { note: n.base + 1, ins: n.ins + 1, cmd: n.delay ? CMD.late : 0, arg: n.delay };
    for (const t of n.ties) {
      const note = n.base + t.shift + 1;
      if (note < 1 || note > NOTE_MAX || t.row >= w.count || line[t.row].note) continue;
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

/** What the song misses put into rows that have room for a command. Each kind of command stays only when it helps. */
function repair(w: Work): void {
  let now = record(straight(w), w.count), good = compare(w, now, w.count);
  const byVoice = w.voices.map((_, v) => w.notes.filter(n => n.voice === v).sort((a, b) => a.row - b.row));
  /** the wrong frames of each note */
  const misses = (played: Uint8Array[]): number[][] => byVoice.map((notes, v) => {
    const x = w.voices[v], from = w.rows[0], out = notes.map(() => 0);
    for (let i = 0; i < notes.length; i++) {
      const b = Math.min(i + 1 < notes.length ? w.rows[notes[i + 1].row] : x.n, from + played.length);
      for (let t = w.rows[notes[i].row]; t < b; t++) if (x.level[t] && ((ctrlOf(played[t - from], v) ^ x.ctrl[t]) & 0xf0 || Math.abs(w.semi[freqOf(played[t - from], v)] - x.pitch[t]) > 0.5)) out[i]++;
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
  attempt(() => vibratos(w, now), true);
  attempt(() => turns(w));
  attempt(() => slides(w, now), true);
  attempt(() => envelopes(w));
  attempt(() => ends(w));
  attempt(() => filterRows(w, now));
  attempt(() => pulses(w, now));
}
/** the rows of a note */
const rowsOf = (w: Work, n: TrkHeardNote): number => { let r = n.row + 1; while (r < w.count && w.rows[r] < n.end - 2) r++; return r; };

/** a vibrato the instrument does not have, or has and this note does not */
function vibratos(w: Work, now: Uint8Array[]): number {
  let k = 0;
  for (const n of w.notes) {
    const { ins, sways } = w.kinds[n.ins], own = ins.vibrato, line = w.cells[n.voice];
    if (own.speed) { if (!n.vibrato && n.len > own.delay + own.speed * 3 && !line[n.row].cmd && own.depth * own.speed > 12) { line[n.row] = { ...line[n.row], cmd: CMD.vibrato, arg: 0 }; k++; } continue; }
    if (!n.vibrato || n.vibrato.speed > 15 || n.vibrato.depth * n.vibrato.speed < 6) continue;
    let r = n.row;
    while (r + 1 < w.count && w.rows[r + 1] - w.rows[n.row] <= n.vibrato.delay) r++;
    if (sways) {
      // (the pitch curve may have it, all through or for as long as the shorter notes sound; a row that the note's envelope,
      // its pulse width or its end has use for is left to them)
      const free: number[] = [], plain = ins.ad === n.ad && ins.sr === n.sr && widthOf(w, now, n) < 0;
      for (const end = rowsOf(w, n); r < end; r++) if (!line[r].cmd && (r === n.row ? plain : !line[r].note) && !n.turns.some(t => t.row === r) && !w.ends.some(e => e.voice === n.voice && e.row === r)) free.push(r);
      r = free[trkSwayFrom(w.voices[n.voice], n, ins, free.map(x => Math.max(0, w.rows[x] - n.from)))];
      if (r === undefined) continue;
    }
    if (line[r].cmd || (r > n.row && line[r].note)) continue;
    line[r] = { ...line[r], cmd: CMD.vibrato, arg: (n.vibrato.speed << 4) | n.vibrato.depth }; k++;
  }
  return k;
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
function slides(w: Work, now: Uint8Array[]): number {
  let k = 0;
  const o = w.rows[0], detune = Math.pow(2, -w.tuning / 12);
  for (const n of w.notes) {
    const v = w.voices[n.voice], line = w.cells[n.voice], end = rowsOf(w, n);
    let more = 0;
    for (let r = n.row; r < end; r++) {
      const a = w.rows[r] - o, b = Math.min(w.rows[r + 1], n.end) - o;
      if (r > n.row && line[r].note) more = 0;
      if (b - a < 3) break;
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
/** an envelope of a note's own */
function envelopes(w: Work): number {
  let k = 0;
  for (const n of w.notes) {
    const i = w.kinds[n.ins].ins, line = w.cells[n.voice];
    if (line[n.row].cmd || (i.ad === n.ad && i.sr === n.sr)) continue;
    const sr = i.sr !== n.sr;
    line[n.row] = { ...line[n.row], cmd: sr ? CMD.sr : CMD.ad, arg: sr ? n.sr : n.ad }; k++;
  }
  return k;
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
/** the filter where no instrument leads it: its kind, and its cutoff in steps */
function filterRows(w: Work, now: Uint8Array[]): number {
  let k = 0;
  const o = w.rows[0];
  w.filter.forEach((f, s) => {
    const of = [0, 1, 2].map(v => v + s * 3), leads = new Uint8Array(w.count);
    // (the last voice whose note leads it in each row, and one: a command of a voice before it is undone by that note)
    for (const n of w.notes) if (of.includes(n.voice) && w.kinds[n.ins].ins.filter.use === 'own') leads[n.row] = Math.max(leads[n.row], n.voice + 1);
    let held = -1, kind = -1;
    for (let r = 0; r < w.count; r++) {
      const a = w.rows[r] - o, b = Math.min(w.rows[r + 1] - o, now.length);
      if (leads[r]) { held = -1; kind = -1; }
      if (b - a < 2) break;
      const through = of.filter(v => w.voices[v].route[a + 1 + o] && w.voices[v].level[a + 1 + o]);
      if (!through.length) continue;
      const x = now[(a + b) >> 1], q = s * 25, res = kind < 0 ? x[q + 0x17] >> 4 : kind >> 4, mode = kind < 0 ? (x[q + 0x18] >> 4) & 7 : kind & 7;
      const free = of.filter(v => !w.cells[v][r].cmd && v + 1 >= leads[r]);
      const { mode: wantMode, res: wantRes } = usualFilter(f, a + o, b + o, mode);
      const voice = through.find(v => free.includes(v));
      if (wantMode && (wantMode !== mode || Math.abs(wantRes - res) > 2) && voice !== undefined) {
        w.cells[voice][r] = { ...w.cells[voice][r], cmd: CMD.filter, arg: (wantRes << 4) | wantMode };
        free.splice(free.indexOf(voice), 1); kind = (wantRes << 4) | wantMode; k++;
      }
      // (the middle of the row's cutoffs: one command holds it for the row)
      let miss = 0;
      for (let t = a; t < b; t++) { const c = held >= 0 ? held : (now[t][q + 0x16] << 3) | now[t][q + 0x15]; if (Math.abs(f.cutoff[t + o] - c) > 80) miss++; }
      if (miss * 2 <= b - a || !free.length) continue;
      const v = free.includes(through[0]) ? through[0] : free[0], line = Array.from(f.cutoff.subarray(a + o, b + o)).sort((x, y) => x - y), arg = Math.min(255, Math.round(line[line.length >> 1] / 8));
      w.cells[v][r] = { ...w.cells[v][r], cmd: CMD.cutoff, arg }; held = arg * 8; k++;
    }
  });
  return k;
}
/** a pulse width far from the instrument's */
function pulses(w: Work, now: Uint8Array[]): number {
  let k = 0;
  for (const n of w.notes) {
    const line = w.cells[n.voice], arg = line[n.row].cmd ? -1 : widthOf(w, now, n);
    if (arg >= 0) { line[n.row] = { ...line[n.row], cmd: CMD.pulse, arg }; k++; }
  }
  return k;
}
/** the pulse width a note has over its first frames, as a command says it; -1: near enough what the song has there */
function widthOf(w: Work, now: Uint8Array[], n: TrkHeardNote): number {
  const v = w.voices[n.voice], o = w.rows[0], q = ((n.voice / 3) | 0) * 25 + (n.voice % 3) * 7;
  let miss = 0, sum = 0, c = 0;
  for (let t = n.from - o; t < Math.min(n.from + Math.min(n.len, 24) - o, now.length); t++) if (v.ctrl[t + o] & 0x40 && v.level[t + o]) { c++; sum += v.pulse[t + o]; miss += Math.abs(v.pulse[t + o] - (now[t][q + 2] | (now[t][q + 3] << 8))); }
  return c < 3 || miss / c < 0x200 ? -1 : Math.min(255, Math.round(sum / c / 16));
}

// ---- patterns and scenes --------------------------------------------------------------------------------------------
/** where the notes begin to come again and go on doing so to the end, for a tune whose memory does not say it */
function heardRound(w: Work): { from: number; to: number } | null {
  const n = w.count, voices = w.cells.length - 1, line: string[] = [], full: boolean[] = [], sound = 25 * w.rec.rate;
  // (the notes that have their attack by chance are others in each round)
  const ins = w.kinds.map((k, i) => (k.like ? w.kinds.indexOf(k.like) : i));
  for (let r = 0; r < n; r++) { const x = w.cells.slice(0, voices).map(c => (c[r].note ? `${c[r].note}.${c[r].ins ? ins[c[r].ins - 1] : ''}` : '')); line.push(x.join(' ')); full.push(x.some(y => y !== '')); }
  let best: { from: number; to: number } | null = null, least = Infinity;
  for (let p = 32; p < n - 32; p++) {
    let i = n - p - 1, wrong = 0, some = 0;
    for (; i >= 0; i--) if (line[i] !== line[i + p]) { if (++wrong > 1 + some * 0.01) break; } else if (full[i]) some++;
    i++;
    while (i < n - p && line[i] !== line[i + p]) i++;
    const over = w.rows[n - p] - w.rows[Math.min(i, n - p)], round = w.rows[Math.min(n, i + p)] - w.rows[i];
    if (some < 32 || over < Math.max(sound / 2, Math.min(sound, round / 2)) || i + p >= least) continue;
    least = i + p; best = { from: i, to: i + p };
  }
  return best;
}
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
