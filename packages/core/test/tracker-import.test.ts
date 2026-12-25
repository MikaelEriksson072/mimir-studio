/* A .sid as a SidTracker song (tracker/import-sid.ts): the tunes are made here. A small player writes the 25 registers
 * of each frame from a table and goes round, so what was played is known to the frame, and the song made of it is
 * looked at and played by the tracker's own engine. */
import { describe, expect, it } from 'vitest';
import { assemble, makePsid, parsePsid } from '../src';
import { TunePlayer } from '../src/c64/tune-player';
import { findC64Roms } from '../src/node';
import { TrkEngine } from '../src/tracker/engine';
import { trkPlayedRises } from '../src/tracker/import-levels';
import { trkRowGrid } from '../src/tracker/import-rows';
import { trkImportSid, trkRecordSid, trkSidHeader } from '../src/tracker/import-sid';
import { TrkPlayer } from '../src/tracker/player';
import { CMD, INSTRUMENTS_MAX, NOTE_OFF, readSong, songText, tidySong, trkFrequencies, type TrkSong } from '../src/tracker/song';

const FREQ = trkFrequencies('pal'), roms = findC64Roms();
/** what a note sounds like (a note under 0: frequency 0; `by` semitones beside it): its registers `age` frames after its start; `left` frames until the next one starts */
type Sound = (age: number, note: number, left: number) => { note: number; wave: number; ad: number; sr: number; pulse?: number; by?: number };
const gate = (left: number) => (left > 2 ? 1 : 0);

const bass: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x09, sr: 0xa4, pulse: 0x300 + Math.min(age, 20) * 0x40 });
const chord: Sound = (age, note, left) => ({ note: note + [0, 4, 7][age % 3], wave: 0x20 | gate(left), ad: 0x0a, sr: 0x86 });
/** noise for a frame, then a fall at pitches of its own, whatever the note */
const drum: Sound = (age, _note, left) => ({ note: [90, 40, 34, 28, 24][Math.min(4, age)], wave: (age ? 0x10 : 0x80) | (age < 6 ? gate(left) : 0), ad: 0x05, sr: 0xc6 });

/** the notes of a voice, a row each: a note, or null where the one before goes on */
interface Part { sound: Sound; rows: (number | null)[] }
/** 25 registers a frame; `lens`: the rows' lengths, over and over */
function registers(parts: Part[], lens: number[]): Uint8Array {
  const count = parts[0].rows.length, starts = [0];
  for (let r = 0; r < count; r++) starts.push(starts[r] + lens[r % lens.length]);
  const total = starts[count], out = new Uint8Array(total * 25);
  parts.forEach((p, v) => {
    const at = p.rows.map((n, r) => ({ n, t: starts[r] })).filter((x): x is { n: number; t: number } => x.n != null);
    at.forEach((x, i) => {
      const next = at[i + 1]?.t ?? total;
      for (let t = x.t; t < next; t++) {
        const s = p.sound(t - x.t, x.n, next - t), f = s.note < 0 ? 0 : Math.min(0xffff, Math.round(FREQ[s.note] * 2 ** ((s.by ?? 0) / 12))), pw = s.pulse ?? 0x800;
        out.set([f & 255, f >> 8, pw & 255, pw >> 8, s.wave, s.ad, s.sr], t * 25 + v * 7);
      }
    });
  });
  for (let t = 0; t < total; t++) out[t * 25 + 24] = 0x0f;
  return out;
}

/** The player and its table at $1000. `own`: it starts an interrupt of its own, the raster's or a timer's, and has no
 *  play routine. `second`: the registers of another SID, at $d420. `init`, `play`: more for these to do. `once`: it stays
 *  at the last frame. */
function tune(regs: Uint8Array, o: { own?: 'raster' | number; second?: Uint8Array; init?: string; play?: string; once?: boolean } = {}): Uint8Array {
  const from = 0x1100, size = o.second ? 50 : 25, frames = regs.length / 25, table = new Uint8Array(frames * size);
  for (let t = 0; t < frames; t++) { table.set(regs.subarray(t * 25, t * 25 + 25), t * size); if (o.second) table.set(o.second.subarray(t * 25, t * 25 + 25), t * size + 25); }
  const src = `.pc = $1000
 jmp init
 jmp play
init: ${o.init ?? ''}
 lda #<${from}
 sta $fb
 lda #>${from}
 sta $fc
${o.own ? ` sei
 lda #$7f
 sta $dc0d
 lda $dc0d
 lda #<irq
 sta $0314
 lda #>irq
 sta $0315
${o.own === 'raster' ? ' lda #$1b\n sta $d011\n lda #$60\n sta $d012\n lda #$01\n sta $d01a' : ` lda #<${o.own}\n sta $dc04\n lda #>${o.own}\n sta $dc05\n lda #$81\n sta $dc0d\n lda #$11\n sta $dc0e`}
 cli` : ''}
 rts
irq: lda #$01
 sta $d019
 lda $dc0d
 jsr play
 pla
 tay
 pla
 tax
 pla
 rti
play: ${o.play ?? ''}
 ldy #$18
copy: lda ($fb),y
 sta $d400,y
 dey
 bpl copy
${o.second ? ` ldy #$31
more: lda ($fb),y
 sta $d407,y
 dey
 cpy #$18
 bne more` : ''}
 clc
 lda $fb
 adc #${size}
 sta $fb
 bcc same
 inc $fc
same: lda $fb
 cmp #<${from + table.length}
 bne out
 lda $fc
 cmp #>${from + table.length}
 bne out
 lda #<${o.once ? from + table.length - size : from}
 sta $fb
 lda #>${o.once ? from + table.length - size : from}
 sta $fc
out: rts
`;
  const r = assemble({ 't.asm': src }, 't.asm');
  if (r.errors.length) throw new Error(r.errors.map(e => e.msg).join('; '));
  const data = new Uint8Array(from - 0x1000 + table.length);
  data.set(r.mem.subarray(0x1000, r.max + 1));
  data.set(table, from - 0x1000);
  const sid = makePsid(data, 0x1000, 0x1000, o.own ? 0 : 0x1003, 'A tune of the test', !!o.own);
  // (a second SID is said by version 3 of the header, at $d420)
  if (o.second) { sid[5] = 3; sid[0x7a] = 0x42; }
  return sid;
}

const _ = null;
const RIFF = [24, _, 24, 36, _, 24, 27, _, 24, _, 31, _, 34, _, 36, _];
const up = (rows: (number | null)[], n: number) => rows.map(x => (x == null ? x : x + n));
/** eight bars of 16 rows: the bass's line on C, C, F and G, chords, and drums */
const BASS = [0, 0, 5, 7, 0, 0, 5, 7].flatMap(n => up(RIFF, n));
const CHORDS = [48, 48, 53, 55, 48, 48, 53, 55].flatMap(n => [n, _, _, _, _, _, n, _, _, _, _, _, n, _, _, _]);
const DRUMS = Array.from({ length: 128 }, (_x, r) => (r % 4 === 0 ? 30 : null));
const BAND: Part[] = [{ sound: bass, rows: BASS }, { sound: chord, rows: CHORDS }, { sound: drum, rows: DRUMS }];

/** a voice's notes, scene after scene, with what the scenes transpose */
function played(song: TrkSong, voice: number): (number | null)[] {
  return song.scenes.flatMap(sc => {
    const cell = sc.cells[voice], len = Math.max(...sc.cells.map(c => (c ? song.patterns[c.pattern].rows.length : 0)));
    return Array.from({ length: len }, (_x, r) => {
      const note = cell ? song.patterns[cell.pattern].rows[r]?.note ?? 0 : 0;
      // (0: none, 1: C-0)
      return !note || note === NOTE_OFF ? null : note - 1 + cell!.transpose;
    });
  });
}
/** a song is right as it is, and is the same out of its file */
function sound(song: TrkSong): void {
  const was = JSON.stringify(song);
  expect(JSON.stringify(tidySong(song))).toBe(was);
  expect(JSON.stringify(readSong(songText(song)))).toBe(was);
}

/** a voice's registers and waveforms as the song plays them, from its first row's frame: its control register a frame */
function controls(song: TrkSong, voice: number, frames: number): number[] {
  const e = new TrkEngine(song);
  e.play(); e.tick(); e.tick();
  return Array.from({ length: frames }, () => { e.tick(); return e.regs[0][voice * 7 + 4]; });
}

/** a voice's pitches as the song plays them, from its first row's frame, in semitones over C-0 */
function pitches(song: TrkSong, voice: number, frames: number): number[] {
  const e = new TrkEngine(song), o = voice * 7;
  e.play(); e.tick(); e.tick();
  return Array.from({ length: frames }, () => { e.tick(); return 12 * Math.log2(Math.max(1, e.regs[0][o] | e.regs[0][o + 1] << 8) / FREQ[0]); });
}

/** the share of a voice's frames `from` to `to` whose pulse width the song has, within an eighth of the range */
function inWidth(song: TrkSong, regs: Uint8Array, voice: number, from = 0, to = regs.length / 25): number {
  const e = new TrkEngine(song), o = voice * 7;
  let right = 0;
  e.play(); e.tick(); e.tick();
  for (let t = 0; t < to; t++) { e.tick(); if (t >= from && Math.abs((e.regs[0][o + 2] | e.regs[0][o + 3] << 8) - (regs[t * 25 + o + 2] | regs[t * 25 + o + 3] << 8)) < 0x200) right++; }
  return right / (to - from);
}

/** the share of a voice's frames whose pitch the song has within so many cents */
function inTune(song: TrkSong, regs: Uint8Array, voice: number, cents: number): number {
  const e = new TrkEngine(song), o = voice * 7, frames = regs.length / 25;
  let right = 0;
  e.play(); e.tick(); e.tick();
  for (let t = 0; t < frames; t++) { e.tick(); if (Math.abs(12 * Math.log2(Math.max(1, e.regs[0][o] | e.regs[0][o + 1] << 8) / Math.max(1, regs[t * 25 + o] | regs[t * 25 + o + 1] << 8))) <= cents / 100) right++; }
  return right / frames;
}

describe('the pitch curves of a .sid', () => {
  const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), beat = Array.from({ length: 64 }, (_x, r) => (r % 8 ? null : 48));
  const moves = (song: TrkSong) => song.instruments.filter(i => i.bend.points.some(p => p.v));
  /** up and down in a triangle from 0, `half` frames to its top */
  const swing = (t: number, half: number) => { const x = Math.max(0, t) % (4 * half); return x < half ? x / half : x < 3 * half ? 2 - x / half : x / half - 4; };

  it('a drum that falls between the semitones has one, and no step for each pitch', () => {
    const kick: Sound = (age, _note, left) => ({ note: 24, by: 30 * Math.exp(-age / 3.3), wave: 0x40 | gate(left), ad: 0x07, sr: 0xa6 });
    const regs = registers([{ sound: kick, rows }, { sound: chord, rows }, { sound: bass, rows }], [6]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(moves(song)).toHaveLength(1);
    const [i] = moves(song), p = i.bend.points;
    // (it starts thirty semitones up and is at its note in the end)
    expect(i.steps).toMatchObject([{ pitch: 0, abs: false }]); expect(p[0].v).toBeGreaterThan(29 * 32); expect(Math.abs(p[p.length - 1].v)).toBeLessThan(8);
    expect(p.every((x, k) => !k || x.v < p[k - 1].v)).toBe(true); expect(i.bend.loop).toBe(-1);
    expect(report.exactness).toBeGreaterThan(0.99); expect(inTune(song, regs, 0, 30)).toBeGreaterThan(0.95);
  });

  it('a note that falls further than a curve goes from where it ends has all of its fall', () => {
    // (five octaves in forty frames, and then more than a second at the bottom)
    const fall: Sound = (age, note, left) => ({ note, by: 60 * Math.max(0, 1 - age / 40), wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 64 }, (_x, r) => (r % 16 ? null : 24 + r / 8)), regs = registers([{ sound: fall, rows: line }, { sound: chord, rows }, { sound: bass, rows }], [6]), { song } = trkImportSid(tune(regs));
    sound(song);
    expect(moves(song).length).toBeGreaterThan(0);
    for (const { steps, bend: { points: p } } of moves(song)) { expect(steps).toHaveLength(1); expect(steps[0].pitch + p[0].v / 32).toBeCloseTo(60, 0); expect(steps[0].pitch + p[p.length - 1].v / 32).toBeCloseTo(0, 0); }
    expect(inTune(song, regs, 0, 30)).toBeGreaterThan(0.97);
  });

  it('a vibrato that is no triangle, or not in the middle of its note, goes round in one', () => {
    // (up for five frames, down for nine: over the note all the time, after eighteen frames of rest)
    const lead: Sound = (age, note, left) => { const t = (age - 18) % 14; return { note, by: age < 18 ? 0 : t < 5 ? 0.7 * t / 5 : 0.7 * (14 - t) / 9, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa8 }; };
    const long = Array.from({ length: 64 }, (_x, r) => (r % 16 ? null : 50 + r / 8)), regs = registers([{ sound: lead, rows: long }, { sound: chord, rows }, { sound: bass, rows }], [6]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    const [i] = moves(song), { points: p, loop } = i.bend;
    expect(moves(song)).toHaveLength(1); expect(i.vibrato.speed).toBe(0);
    expect(loop).toBeGreaterThan(0); expect(p[p.length - 1].t - p[loop].t).toBe(14);
    expect(Math.max(...p.map(x => x.v))).toBeGreaterThan(19); expect(Math.min(...p.map(x => x.v))).toBeGreaterThan(-4);
    expect(report.exactness).toBe(1); expect(inTune(song, regs, 0, 6)).toBeGreaterThan(0.97);
  });

  it('notes that are reached from below have one, and those that are not an instrument without', () => {
    const lead: Sound = (age, note, left) => ({ note, by: note % 2 ? 0 : -3.4 * Math.max(0, 1 - age / 7), wave: 0x20 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 128 }, (_x, r) => (r % 4 ? null : 48 + (r * 5) % 9)), regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: [...rows, ...rows] }, { sound: bass, rows: [...rows, ...rows] }], [6]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    const [i] = moves(song), saws = song.instruments.filter(x => x.steps.length === 1 && x.steps[0].wave === 0x21);
    expect(moves(song)).toHaveLength(1); expect(saws).toHaveLength(2); expect(saws).toContain(i);
    expect(i.bend.points[0].v / 32).toBeCloseTo(-3.4, 0); expect(i.bend.points[i.bend.points.length - 1].v).toBe(0);
    expect(report.exactness).toBeGreaterThan(0.99); expect(inTune(song, regs, 0, 6)).toBeGreaterThan(0.97);
  });

  it('a note with a vibrato has it, though its instrument has a curve that does not swing', () => {
    // (notes that are reached from a semitone below: short ones, and a few long ones, of which one swings after that)
    const lead: Sound = (age, note, left) => ({ note, by: -Math.max(0, 1 - age / 6) + (note === 60 ? 0.28 * swing(age - 12, 3) : 0), wave: 0x20 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 256 }, (_x, r) => (r % 32 < 16 ? (r % 4 ? null : 48 + (r * 5) % 11) : r % 32 > 16 ? null : r === 48 ? 60 : 50 + (r >> 5))), more = [...rows, ...rows, ...rows, ...rows];
    const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const long = (row: number) => { const f = pitches(song, 0, row * 6 + 90).slice(row * 6 + 18); return Math.max(...f) - Math.min(...f); };
    expect(long(48)).toBeGreaterThan(0.4); expect(long(48)).toBeLessThan(0.8); expect(long(16)).toBeLessThan(0.1); expect(inTune(song, regs, 0, 15)).toBeGreaterThan(0.97);
  });

  it('a step with a pitch of its own has no vibrato, and no curve that takes one away', () => {
    const lead: Sound = (age, note, left) => (age >= 6 && age < 9 ? { note: 24, wave: 0x10 | gate(left), ad: 0x09, sr: 0xa8 } : { note, by: 0.5 * swing(age, 4), wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 });
    const regs = registers([{ sound: lead, rows: Array.from({ length: 64 }, (_x, r) => (r % 8 ? null : 48 + (r * 5) % 13)) }, { sound: chord, rows }, { sound: bass, rows }], [6]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(song.instruments.find(i => i.steps.some(s => s.abs))!.steps).toMatchObject([{ wave: 0x41 }, { wave: 0x11, pitch: 24, abs: true, frames: 3 }, { wave: 0x41 }]);
    expect(report.exactness).toBe(1); expect(inTune(song, regs, 0, 10)).toBeGreaterThan(0.97);
  });

  it('a note that slides up to its pitch just before a row is there in that row, and does not creep on to it', () => {
    // (three semitones in five frames, in rows of eight, and a vibrato from the seventeenth frame on)
    const lead: Sound = (age, note, left) => ({ note, by: -3 * Math.max(0, 1 - age / 5) + 0.4 * swing(age - 17, 4), wave: 0x20 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 96 }, (_x, r) => (r % 16 ? null : 48 + (r * 5) % 11)), more = (part: (number | null)[]) => [...part, ...part].slice(0, 96), regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more(rows) }, { sound: bass, rows: more(rows) }], [8]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(report.exactness).toBeGreaterThan(0.99); expect(inTune(song, regs, 0, 50)).toBeGreaterThan(0.98);
  });

  it('an instrument that becomes several by its pitches has in each the pulse widths of its own notes', () => {
    // (alike for half a second; then the ones go up a little and get a wide pulse, the others down and a narrow one)
    const lead: Sound = (age, note, left) => { const x = Math.min(1, Math.max(0, age - 24) / 40), way = note % 2 ? 1 : -1; return { note, by: 0.45 * way * x, pulse: 0x800 + 0x600 * way * x, wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 }; };
    const more = [...rows, ...rows, ...rows, ...rows], line = Array.from({ length: 256 }, (_x, r) => (r % 16 ? null : 48 + (r * 5 >> 4) % 11)), regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs));
    sound(song);
    expect(moves(song)).toHaveLength(2); expect(inTune(song, regs, 0, 8)).toBeGreaterThan(0.95); expect(inWidth(song, regs, 0)).toBeGreaterThan(0.95);
  });

  it('a note with a vibrato and a pulse width of its own has both', () => {
    const lead: Sound = (age, note, left) => ({ note, by: -Math.max(0, 1 - age / 3) + (note === 60 ? 0.28 * swing(age - 3, 3) : 0), pulse: note === 60 ? 0xc00 : 0x300, wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 256 }, (_x, r) => (r % 32 < 16 ? (r % 4 ? null : 48 + (r * 5) % 11) : r % 32 > 16 ? null : r === 48 ? 60 : 50 + (r >> 5))), more = [...rows, ...rows, ...rows, ...rows];
    const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const f = pitches(song, 0, 48 * 6 + 80).slice(48 * 6 + 20);
    expect(Math.max(...f) - Math.min(...f)).toBeGreaterThan(0.4); expect(inWidth(song, regs, 0, 48 * 6 + 1, 48 * 6 + 80)).toBe(1); expect(inWidth(song, regs, 0)).toBeGreaterThan(0.97);
  });

  it('long notes whose pulse width goes up and down do so to their end, also when the longest one stands still at its own', () => {
    const lead: Sound = (age, note, left) => ({ note, pulse: Math.round(0x800 + 0x600 * swing(Math.min(age, 372), 6)), wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = Array.from({ length: 256 }, (_x, r) => (r % 48 || r > 192 ? null : 48 + r / 16)), more = [...rows, ...rows, ...rows, ...rows], regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: drum, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.instruments.find(i => i.pulse.loop >= 0 && i.pulse.points.length > 2)).toBeDefined(); expect(inWidth(song, regs, 0, 0, 192 * 6)).toBeGreaterThan(0.97);
  });

  it('a pulse width with more turns than a curve has handles does not stop in the middle of the long notes', () => {
    // (it goes up in stairs, round the whole range; most of the notes are short, and say only where it begins)
    const lead: Sound = (age, note, left) => ({ note, pulse: (0x600 + 0x70 * (age - Math.floor(age / 3))) & 0xfff, wave: 0x40 | gate(left), ad: 0x09, sr: 0xa8 });
    const line = [...Array.from({ length: 16 }, () => 4), 6, 6, 12, 12].flatMap((n, k) => [48 + k % 12, ...Array.from({ length: n - 1 }, () => null)]), more = line.map((_x, r) => (r % 4 ? null : 40 + (r * 5) % 17));
    const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: drum, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true })), n = line.length * 6;
    sound(song); expect(inWidth(song, regs, 0, n - 2 * 72, n - 4)).toBeGreaterThan(0.95);
  });

  it('what stands on its semitones has none, nor has noise at the highest frequency there is', () => {
    const hat: Sound = (age, _note, left) => ({ note: 95, wave: age < 4 ? 0x80 | gate(left) : 0x80, ad: 0x02, sr: 0x04 });
    const { song } = trkImportSid(tune(registers([{ sound: bass, rows }, { sound: chord, rows }, { sound: hat, rows: beat }], [6])));
    sound(song);
    expect(moves(song)).toEqual([]);
  });

  it('a slide that goes on for seconds is no row of glides from note to note', () => {
    const siren: Sound = (age, note, left) => ({ note, by: Math.min(20, age * 0.11), wave: 0x20 | gate(left), ad: 0x09, sr: 0xa8 });
    const regs = registers([{ sound: siren, rows: Array.from({ length: 128 }, (_x, r) => (r % 32 ? null : 40)) }, { sound: chord, rows: [...rows, ...rows] }, { sound: bass, rows: [...rows, ...rows] }], [6]), { song, report } = trkImportSid(tune(regs));
    sound(song);
    const cmds = song.patterns.flatMap(p => p.rows).filter(r => r.cmd === CMD.glide).length;
    expect(cmds).toBeLessThan(3); expect(report.exactness).toBeGreaterThan(0.98); expect(inTune(song, regs, 0, 12)).toBeGreaterThan(0.95);
  });
});

describe('a .sid as a song', () => {
  it('a note at frequency 0 is none before the first real one (as The Last Ninja begins), and silence after it', () => {
    const lead: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x19, sr: 0x5b });
    const rows = [-1, ...Array.from({ length: 31 }, () => null), ...up(RIFF, 24), 50, _, _, _, -1, _, _, _, 50, _, 52, _, 55, _, 50, _];
    const { song } = trkImportSid(tune(registers([{ sound: lead, rows }, { sound: bass, rows: BASS.slice(0, 64) }], [6])));
    sound(song);
    const notes = played(song, 0), first = rows.findIndex(n => n != null && n >= 0);
    expect(notes.slice(0, first)).toEqual(Array.from({ length: first }, () => null));
    expect(notes.slice(first, first + 16)).toEqual(up(RIFF, 24));
    // (heard: a waveform and the gate or its release)
    const c = controls(song, 0, 64 * 6);
    expect(c.slice(0, first * 6 - 3).every(x => !(x & 0xf0) || !(x & 1))).toBe(true);
    // (its oscillator is held: a voice synced to it hears that)
    expect(c.slice(52 * 6 + 1, 56 * 6 - 3).every(x => (x & 0xf8) === 0x08)).toBe(true);
    expect(c.slice(56 * 6 + 1, 57 * 6).every(x => (x & 0xf1) === 0x41)).toBe(true);
  });

  it('a note whose gate is on a frame longer than the others\' keeps it: that frame is what makes its attack sure', () => {
    // the first of eight notes has two frames, the others one, all with one sound and a slow release
    const pluck: Sound = (age, note) => ({ note, wave: 0x40 | (age < (note === 60 ? 2 : 1) ? 1 : 0), ad: 0x19, sr: 0x5b });
    const rows = Array.from({ length: 128 }, (_x, r) => [60, 58, 55, 58, 63, 65, 58, 55][r % 8]), was = registers([{ sound: pluck, rows }, { sound: bass, rows: BASS }], [6]);
    const { song, report } = trkImportSid(tune(was));
    sound(song);
    expect(report.gates).toBeGreaterThan(0.99);
    expect(played(song, 0)).toEqual(rows);
    expect(controls(song, 0, 700)).toEqual(Array.from({ length: 700 }, (_x, t) => was[t * 25 + 4]));
    // (one instrument more, not one for each note)
    expect(song.instruments.length).toBeLessThanOrEqual(3);
  });

  it('the notes of one frame that have an attack all the same are as loud as they are in the tune', () => {
    // all have the gate on for a frame, after a release so slow that the SID begins few of their attacks
    const pluck: Sound = (age, note) => ({ note, wave: 0x40 | (age < 1 ? 1 : 0), ad: 0x19, sr: 0x5b });
    const rows = Array.from({ length: 160 }, (_x, r) => [60, 58, 55, 58, 63, 65, 58, 55][r % 8]), sid = tune(registers([{ sound: pluck, rows }, { sound: bass, rows: [...BASS, ...BASS.slice(0, 32)] }], [6]));
    const rec = trkRecordSid(sid), rises = trkPlayedRises(sid, rec)!, { song } = trkImportSid(sid);
    sound(song);
    expect(played(song, 0).slice(0, 160)).toEqual(rows);
    const p = new TrkPlayer(song, 4000), mine: number[] = [];
    p.engine.play(); p.run(2 * 19656);
    for (let t = 0; t < 960; t++) { p.run(19656); mine.push(p.level(0)); }
    let loud = 0, soft = 0;
    for (let t = 6; t < 950; t += 6) {
      if (rises[0][t * 3] + rises[0][t * 3 + 3] < 60) { soft++; continue; }
      loud++;
      expect(Math.max(...mine.slice(t, t + 4)), `frame ${t}`).toBeGreaterThan(200);
    }
    expect(loud).toBeGreaterThan(2); expect(soft).toBeGreaterThan(loud);
  });

  it('the filter keeps its kind where the player has another one for a frame of each beat (as IK+ does)', () => {
    // low pass, and band pass in the second frame of each row, over rows of six frames and then rows of three
    const kick: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x09, sr: 0xc8 });
    for (const lens of [[6], [3], [4, 3]]) {
      const rows = up(BASS, 12), regs = registers([{ sound: chord, rows: CHORDS }, { sound: kick, rows }], lens), n = regs.length / 25;
      const starts = [0]; for (let r = 0; r < rows.length; r++) starts.push(starts[r] + lens[r % lens.length]);
      for (let t = 0; t < n; t++) { regs[t * 25 + 22] = 0x60; regs[t * 25 + 23] = 0xf2; regs[t * 25 + 24] = starts.includes(t - 1) ? 0x2f : 0x1f; }
      const { song } = trkImportSid(tune(regs));
      sound(song);
      const e = new TrkEngine(song), modes: number[] = [];
      e.play();
      for (let t = 0; t < n; t++) { e.tick(); modes.push(e.regs[0][24] >> 4); }
      expect(modes.slice(4).filter(m => m !== 1), `rows of ${lens}`).toEqual([]);
    }
  });

  it('a row that lasts a frame longer now and then leaves the others as long as they were', () => {
    // a player that leaves out a frame in every 19th or 20th row
    const starts: number[] = [], lens: number[] = [];
    let t = 0;
    for (let r = 0; r < 400; r++) { starts.push(t); lens.push(r % 39 === 18 || r % 39 === 38 ? 7 : 6); t += lens[r]; }
    const grid = trkRowGrid(starts, t), got = grid.rows.slice(1).map((x, i) => x - grid.rows[i]);
    expect(got).toEqual(lens);
    expect(grid.onGrid).toBe(1);
    expect(grid.speed).toEqual([6, 6]);
    expect(grid.changes).toBe(lens.filter(l => l === 7).length);
  });

  it('is silent where the player silences a note, though another with the same start sounds on', () => {
    // two snares: one dies away, the other is cut off with the test bit and an envelope of 0; and a drum whose noise has
    // one pitch for all its notes, with no waveform after its third frame
    const ring: Sound = (age, note) => ({ note: age % 2 && age < 6 ? 80 : note, wave: age < 3 ? 0x11 : age < 9 ? 0x80 : 0x40, ad: 0x08, sr: 0xd8 });
    const cut: Sound = (age, note, left) => (age < 6 ? ring(age, note, left) : { note, wave: 0x08, ad: 0, sr: 0 });
    const snare: Sound = (age, note, left) => (note === 41 ? cut(age, 40, left) : ring(age, note, left));
    const thud: Sound = (age, note) => ({ note: age === 1 ? 85 : note, wave: [0x01, 0x81, 0x81][age] ?? 0x00, ad: 0x09, sr: 0xc8 });
    const tom: Sound = (age, note) => ({ note: age === 1 ? 85 : note, wave: age < 3 ? 0x41 : 0x40, ad: 0x09, sr: 0xc8 });
    const both: Sound = (age, note, left) => (note > 59 ? tom(age, note - 40, left) : thud(age, note, left));
    const snares = Array.from({ length: 128 }, (_x, r) => (r % 4 ? null : r % 8 ? 41 : 40)), thuds = Array.from({ length: 128 }, (_x, r) => [20, 27, 24, 27, 32, 20, 67, 24][r % 8]);
    const was = registers([{ sound: snare, rows: snares }, { sound: both, rows: thuds }], [6]), { song } = trkImportSid(tune(was));
    sound(song);
    for (const v of [0, 1]) {
      const c = controls(song, v, 700), wrong: number[] = [];
      for (let t = 0; t < 700; t++) { const w = was[t * 25 + v * 7 + 4]; if ((!(w & 0xf0) || w & 8) && c[t] & 0xf0 && !(c[t] & 8)) wrong.push(t); }
      expect(wrong, `voice ${v + 1}`).toEqual([]);
    }
  });

  it('a drum heard for two frames, noise at a pitch of its own and at the note\'s, has the instrument that is silent after them', () => {
    // a beat with one frame of noise, then with two, and at the end with a pulse that sounds on (a note over 59)
    const one = [0x01, 0x81, 0x01], two = [0x01, 0x81, 0x81], loud = [0x41, 0x81, 0x81, 0x41, 0x41, 0x41, 0x41, 0x81, 0x41];
    const beat = (which: number): Sound => (age, note) => ({ note: age === 1 || (age === 7 && which === 2) ? 73 : note, wave: [one, two, loud][which][age] ?? (which === 2 ? 0x40 : 0), ad: 0x09, sr: 0xc8 });
    const kinds = [beat(0), beat(1), beat(2)];
    const sounds: Sound = (age, note, left) => kinds[note >= 60 ? 2 : note >= 30 ? 1 : 0](age, note % 30, left);
    const line = [12, 24, 22, 17, 24, 5, 12, 10], rows = Array.from({ length: 128 }, (_x, r) => (r < 48 ? 0 : r % 16 < 8 ? 60 : 30) + line[r % 8]);
    const was = registers([{ sound: sounds, rows }, { sound: bass, rows: BASS }], [8]), { song } = trkImportSid(tune(was));
    sound(song);
    const c = controls(song, 0, 1000), wrong: number[] = [];
    for (let t = 0; t < 1000; t++) if (!(was[t * 25 + 4] & 0xf0) && c[t] & 0xf0) wrong.push(t);
    expect(wrong).toEqual([]);
  });

  it('a row has one frame more at most', () => {
    // rows of six frames, and a pause that is two frames longer than whole rows
    const starts = [...Array.from({ length: 60 }, (_x, r) => r * 6), ...Array.from({ length: 300 }, (_x, r) => 482 + r * 6)];
    const grid = trkRowGrid(starts, 482 + 1800), got = grid.rows.slice(1).map((x, i) => x - grid.rows[i]);
    expect(grid.onGrid).toBe(1);
    expect(got.filter(l => l !== 6)).toEqual([7, 7]);
    expect(grid.changes).toBe(2);
  });

  it('a note held longer than others of its sound, which are cut off, sounds all its time', () => {
    const stab: Sound = (age, note) => ({ note, wave: age < (note === 50 ? 16 : 10) ? 0x41 : 0x08, ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 32 }, (_x, r) => (r % 4 ? null : r === 12 ? 50 : 48)), was = registers([{ sound: stab, rows }, { sound: bass, rows: BASS.slice(0, 32) }], [6]);
    const { song } = trkImportSid(tune(was, { once: true }));
    sound(song);
    expect(controls(song, 0, 180)).toEqual(Array.from({ length: 180 }, (_x, t) => was[t * 25 + 4]));
  });

  it('a note that starts late in its row starts as late in the song', () => {
    const rows = Array.from({ length: 96 }, (_, r) => (r % 4 ? null : 40 + (r * 5) % 17)), regs = registers([{ sound: bass, rows: rows.map((_, r) => 36 + (r * 7) % 12) }, { sound: bass, rows: rows.map(n => n && n + 12) }, { sound: bass, rows }], [6]);
    // (of the second voice every eighth note is three frames after the beat: rows of three frames for these few would be twice as many)
    const n = regs.length / 25, out = regs.slice();
    for (let t = 0; t < n; t++) if (t % 192 >= 168) { const o = (t % 192 < 171 ? t - t % 192 + 167 : t - 3) * 25; out.set(regs.subarray(o + 7, o + 14), t * 25 + 7); }
    const { song, report } = trkImportSid(tune(out)), late = song.patterns.flatMap(p => p.rows).filter(r => r.note && r.cmd === CMD.late);
    sound(song);
    expect(song.speed).toEqual([6, 6]);
    expect(late.length).toBeGreaterThan(0);
    expect(new Set(late.map(r => r.arg))).toEqual(new Set([3]));
    expect(report.gates).toBeGreaterThan(0.98);
  });

  it('a late note is let go in its own row, and the note before it when its gate is', () => {
    // rows of twelve frames; every fourth note of the second voice is two, four or six frames late and two long, and the one before it is held to that row
    const n = 64 * 12, rows = Array.from({ length: 64 }, (_, r) => (r % 2 ? null : 40 + (r * 5) % 17)), regs = registers([{ sound: bass, rows: rows.map((_, r) => 36 + (r * 7) % 12) }, { sound: bass, rows }, { sound: bass, rows }], [12]).slice(0, n * 25);
    const gates: number[] = [];
    for (let t = 0; t < n; t++) {
      const at = t % 96, from = 74 + 2 * (Math.floor(t / 96) % 3), late = at >= from, age = late ? at - from : at % 24, on = late ? age < 2 : at >= 72 ? false : at >= 48 ? true : age < 16, o = t * 25 + 7, f = Math.round(4000 * 2 ** ((late ? 5 : 0) / 12));
      regs[o] = f & 255; regs[o + 1] = f >> 8; regs[o + 4] = 0x20 | (on ? 1 : 0); regs[o + 5] = 0x09; regs[o + 6] = 0xa9; gates.push(on ? 1 : 0);
    }
    const { song } = trkImportSid(tune(regs)), got = controls(song, 1, n - 24).map(c => c & 1);
    sound(song);
    expect(song.patterns.flatMap(p => p.rows).some(r => r.note && r.cmd === CMD.late)).toBe(true);
    // (two frames before a note its gate is let go, whatever the tune does)
    const wrong = got.flatMap((g, t) => (g !== gates[t] && ![22, 23, 46, 47, 94, 95].includes(t % 96) ? [t % 96] : []));
    expect(wrong).toEqual([]);
  });

  it('instruments that are played beside the notes\' pitches have their fine tuning', () => {
    const rows = Array.from({ length: 64 }, (_, r) => (r % 4 ? null : 40 + (r * 5) % 17)), regs = registers([{ sound: bass, rows }, { sound: chord, rows }, { sound: chord, rows }], [6]);
    // (the third voice a quarter of a semitone above the second, with a pulse of its own waveform)
    for (let t = 0; t < regs.length / 25; t++) { const o = t * 25 + 14, f = Math.round((regs[o] | regs[o + 1] << 8) * 2 ** (0.25 / 12)); regs[o] = f & 255; regs[o + 1] = f >> 8; regs[o + 4] = (regs[o + 4] & 0x0f) | 0x40; }
    const { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(song.instruments.map(i => i.tune).sort((a, b) => a - b)).toEqual([0, 0, 8]);
    expect(report.exactness).toBeGreaterThan(0.98);
  });

  it('a part of a note that dies away keeps its gate off, though others move as it does with theirs on', () => {
    const chords = [[0, 4, 7], [0, 3, 8], [0, 5, 9], [0, 2, 6]], pad: Sound = (age, note) => ({ note: note + chords[(age / 24 | 0) % 4][age % 3], wave: 0x40 | (age < 96 ? 1 : 0), ad: 0x00, sr: 0xfc });
    const rows = Array.from({ length: 128 }, (_x, r) => (r % 32 ? null : 40)), was = registers([{ sound: pad, rows }, { sound: bass, rows: BASS }], [6]), { song } = trkImportSid(tune(was));
    sound(song);
    expect(controls(song, 0, 700).map(c => c & 1)).toEqual(Array.from({ length: 700 }, (_x, t) => was[t * 25 + 4] & 1));
  });

  it('a note let go in its own row keeps its envelope: the row has no room for a command that says both', () => {
    const stab: Sound = (age, note, left) => (note >= 60 ? { note, wave: 0x40 | (age < 2 ? 1 : 0), ad: 0x00, sr: 0x49 } : { note, wave: 0x40 | gate(left), ad: 0x00, sr: 0xa9 });
    const rows = Array.from({ length: 128 }, (_x, r) => (r % 2 ? null : [40, 64, 43, 45, 40, 62, 47, 45][(r >> 1) % 8])), was = registers([{ sound: stab, rows }, { sound: bass, rows: BASS }], [8]), { song } = trkImportSid(tune(was)), e = new TrkEngine(song);
    sound(song);
    e.play(); e.tick(); e.tick();
    for (let t = 0; t < 900; t++) { e.tick(); if (was[t * 25 + 6] === 0x49) expect([...e.regs[0].slice(4, 7)], `frame ${t}`).toEqual([...was.slice(t * 25 + 4, t * 25 + 7)]); }
  });

  it('a single hit of a drum stays let go, though the roll that has the same instrument opens its gate again', () => {
    // (the roll has two hits, and the single one is silenced where the second would come)
    const hit: Sound = (age, note) => ({ note: age === 1 ? 90 : note, wave: [0x01, 0x81][age] ?? 0x20, ad: 0x05, sr: 0x55 });
    const drums: Sound = (age, note, left) => (note === 57 ? hit(age < 8 ? age % 4 : age, 50, left) : { ...hit(age, note, left), ...(age < 4 ? {} : { ad: 0, sr: 0 }) });
    const rows = Array.from({ length: 128 }, (_x, r) => (r % 2 ? null : r % 8 ? 50 : 57)), was = registers([{ sound: drums, rows }, { sound: bass, rows: BASS }, { sound: chord, rows: CHORDS }], [13]), { song } = trkImportSid(tune(was));
    sound(song);
    expect(controls(song, 0, 1600).map(c => c & 1)).toEqual(Array.from({ length: 1600 }, (_x, t) => was[t * 25 + 4] & 1));
  });

  it('a note has a hard start where the player empties the envelope before it, also when it ends with that envelope itself', () => {
    const swell: Sound = (age, note, left) => (left === 1 ? { note, wave: 0x40, ad: 0xff, sr: 0x00 } : note >= 48 ? { note, wave: 0x40 | (age < 14 ? 1 : 0), ad: 0xa0, sr: age < 6 ? 0x6e : 0x00 } : { note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : r % 8 ? 50 + r % 5 : 30 + r % 7)), { song } = trkImportSid(tune(registers([{ sound: swell, rows }, { sound: bass, rows: BASS.slice(0, 64) }], [6])));
    sound(song);
    expect(song.instruments.filter(i => i.ad === 0xa0).map(i => i.restart)).toEqual(['hard']);
  });

  it('a single note held for long keeps its gate on, though the others of its sound are let go early', () => {
    const lead: Sound = (age, note) => ({ note, wave: 0x20 | (age < (note === 55 ? 90 : 12) ? 1 : 0), ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 128 }, (_x, r) => (r === 40 ? 55 : r > 40 && r < 60 ? null : r % 8 === 0 ? 48 : r % 8 === 3 ? 50 : null)), was = registers([{ sound: lead, rows }, { sound: bass, rows: BASS }], [6]), { song } = trkImportSid(tune(was, { once: true }));
    sound(song);
    expect(controls(song, 0, 740).map(c => c & 1)).toEqual(Array.from({ length: 740 }, (_x, t) => was[t * 25 + 4] & 1));
  });

  it('held notes keep their gate on, though a few short ones of another envelope sound almost as they do', () => {
    // (the short ones let go by themselves after two frames: nothing in a held note's row would keep it on there)
    const lead: Sound = (age, note, left) => note < 60 ? { note, wave: age ? 0x40 | gate(left) : 0x09, ad: 0x00, sr: 0x66 } : { note: note - (age ? 12 : 8), wave: age ? 0x40 | (age < 2 ? 1 : 0) : 0x31, ad: 0x00, sr: 0xac };
    const line = [48, 50, 52, 53, 55, 60, 62, 64].flatMap(n => [n, _, _, _]), more = line.map((n, r) => (n == null ? n : 40 + (r * 5) % 17));
    const { song } = trkImportSid(tune(registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { once: true })), c = controls(song, 0, 8 * 24);
    for (let n = 0; n < 5; n++) expect(c.slice(n * 24 + 1, n * 24 + 21).every(x => x === 0x41), `note ${n}`).toBe(true);
  });

  it('has the accent of a note whose attack is made short in the middle of it', () => {
    // (a slow attack, and six frames later a short one: the SID goes on rising with that)
    const accent: Sound = (age, note, left) => ({ note, wave: 0x20 | (left > 1 ? 1 : 0), ad: age < 6 ? 0xc0 : 0x00, sr: age < 6 ? 0x65 : 0x85 }), rows = Array.from({ length: 64 }, (_, r) => (r % 4 ? null : 40 + (r * 5) % 17));
    const { song } = trkImportSid(tune(registers([{ sound: accent, rows }, { sound: chord, rows }, { sound: bass, rows }], [6])));
    sound(song);
    const p = song.patterns[song.scenes[0].cells[0]!.pattern].rows;
    expect(p.filter(r => r.cmd === CMD.ad && r.arg === 0 && !r.note).length).toBeGreaterThan(4);
  });

  it('each part of a long note that goes on another way has the envelope it has there', () => {
    const swell: Sound = (age, note, left) => ({ note: note + (age < 96 ? [0, 4, 7] : [0, 3, 8])[(age >> 1) % 3], wave: 0x40 | (left > 40 ? 1 : 0), ad: 0x00, sr: age < 70 ? 0xf5 : 0xfe }), rows = Array.from({ length: 64 }, (_, r) => (r % 32 ? null : 48));
    const { song } = trkImportSid(tune(registers([{ sound: swell, rows }, { sound: chord, rows: rows.map((_, r) => (r % 4 ? null : 50)) }, { sound: bass, rows: rows.map((_, r) => (r % 2 ? null : 30 + r % 7)) }], [6]))), e = new TrkEngine(song);
    e.play(); for (let t = 0; t < 170; t++) e.tick();
    // (as it dies away)
    expect(e.regs[0][6]).toBe(0xfe);
  });

  it('follows a tempo that is taken up little by little', () => {
    const lens = [...Array<number>(60).fill(12), 11, 11, 11, 11, 10, 10, 10, 10, 9, 9, 9, 9, 8, 8, 8, 8, 7, 7, 7, 7, ...Array<number>(100).fill(6)], starts = [8];
    for (const l of lens) starts.push(starts.at(-1)! + l);
    const grid = trkRowGrid(starts, starts.at(-1)! + 6);
    expect(starts.filter(s => !grid.rows.includes(s))).toEqual([]);
  });

  it('is silent where a gate goes on with no waveform', () => {
    const mute: Sound = (age, note, left) => ({ note, wave: gate(left), ad: 0x09, sr: 0xa4 }), loud: Sound = (age, note, left) => ({ note, wave: (age ? 0x40 : 0) | gate(left), ad: 0x09, sr: 0xa4 });
    const both: Sound = (age, note, left) => (note % 8 === 4 ? mute : loud)(age, note, left), rows = Array.from({ length: 64 }, (_, r) => (r % 2 ? null : 40 + r % 16));
    const { song } = trkImportSid(tune(registers([{ sound: both, rows }, { sound: chord, rows }, { sound: bass, rows }], [6])));
    sound(song);
    const on = song.patterns.flatMap(p => p.rows).filter(r => r.note && r.note < NOTE_OFF && r.ins).map(r => song.instruments[r.ins - 1]);
    expect(on.some(i => i.steps.every(s => !(s.wave & 0xf0)))).toBe(true);
  });

  it('a long arpeggio goes round to its end, also when it is cut off there', () => {
    const long: Sound = (age, note) => ({ note: note + [0, 4, 7][age % 3], wave: age < 80 ? 0x41 : 0x00, ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 64 }, (_x, r) => (r % 16 ? null : 48)), was = registers([{ sound: long, rows }, { sound: bass, rows: BASS.slice(0, 64) }], [6]);
    const { song, report } = trkImportSid(tune(was, { once: true }));
    sound(song);
    expect(report.exactness).toBeGreaterThan(0.99);
    expect(song.instruments.every(x => x.steps.length < 10)).toBe(true);
  });

  it('a row has the kind of filter most of its frames have, whatever its resonance does and whichever voice leads the filter', () => {
    const lead: Sound = (age, note, left) => ({ note, wave: 0x10 | gate(left), ad: 0x09, sr: 0xa9 }), pad: Sound = (age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : 48 + [0, 3, 7, 5][(r >> 2) % 4])), pads = Array.from({ length: 64 }, (_x, r) => (r % 16 ? null : 36));
    // in each 8th row three frames of six are band and low pass, with three resonances
    const kinds = [4, 3, 3, 3, 4, 3], res = [15, 15, 8, 12, 15, 4];
    const regs = registers([{ sound: pad, rows: pads }, { sound: bass, rows: BASS.slice(0, 64) }, { sound: lead, rows }], [6]), n = regs.length / 25, odd = (t: number) => ((t / 6) | 0) % 8 === 4;
    for (let t = 0; t < n; t++) { regs[t * 25 + 22] = 0x40; regs[t * 25 + 23] = ((odd(t) ? res[t % 6] : 8) << 4) | 5; regs[t * 25 + 24] = ((odd(t) ? kinds[t % 6] : 1) << 4) | 15; }
    const { song } = trkImportSid(tune(regs));
    sound(song);
    const e = new TrkEngine(song), wrong: number[] = [];
    e.play(); e.tick(); e.tick();
    for (let t = 0; t < n - 12; t++) { e.tick(); if ((e.regs[0][24] >> 4) !== (odd(t) ? 3 : 1)) wrong.push(t); }
    expect(wrong).toEqual([]);
  });

  it('a tune that breaks off is silent then, with no note more and none that dies away', () => {
    const pad: Sound = (_age, note) => ({ note, wave: 0x41, ad: 0x19, sr: 0x8c });
    const regs = registers([{ sound: pad, rows: [48, _, _, _, 50, _, _, _, 52, _, _, _, 53, _, _, _] }, { sound: bass, rows: RIFF }], [6]), n = regs.length / 25, frames = new Uint8Array((n + 60) * 25);
    // (as The Last Ninja ends: a gate goes on again, and two frames later all that sounds has frequency 0)
    frames.set(regs);
    for (let t = n; t < n + 60; t++) {
      frames.set(regs.subarray((n - 1) * 25), t * 25);
      frames[t * 25 + 4] = t === n ? 0x40 : 0x41;
      if (t > n + 1) for (const r of [0, 1, 7, 8]) frames[t * 25 + r] = 0;
    }
    const { song } = trkImportSid(tune(frames, { once: true }), { seconds: 60 });
    sound(song);
    expect(song.loop).toBe(-1);
    expect(played(song, 0).filter(x => x != null)).toEqual([48, 50, 52, 53, 48]);
    // (the last of them is that of the silence, which has no waveform)
    const c = controls(song, 0, n + 40);
    expect(c.slice(80, n - 2).every(x => (x & 0xf0) === 0x40)).toBe(true);
    expect(c.slice(n + 12).every(x => !(x & 0xf1))).toBe(true);
  });

  it('goes round where its notes do, though other notes of one frame have their attack in each round', () => {
    // (a counter in the player: the memory never says that the tune goes round)
    const pluck: Sound = (age, note) => ({ note, wave: 0x40 | (age < 1 ? 1 : 0), ad: 0x19, sr: 0x5b });
    const rows = Array.from({ length: 128 }, (_x, r) => [60, 58, 55, 58, 63, 65, 58, 55][r % 8]), play = ' inc $fd\n bne count\n inc $fe\ncount:';
    const sid = tune(registers([{ sound: pluck, rows }, { sound: bass, rows: BASS }], [6]), { play }), { song, report } = trkImportSid(sid, { seconds: 60 });
    sound(song);
    expect(trkRecordSid(sid, { seconds: 60 }).loop).toBeNull();
    // (some of them had it)
    expect(song.instruments.some(i => i.steps[0].frames === 2)).toBe(true);
    expect(song.loop).toBe(0);
    // (the bass is the same again after four bars)
    expect(report.loopedAt).toBe(384);
  });

  it('goes round where its notes do, also when the notes by chance have two pulse widths', () => {
    const pluck: Sound = (age, note) => ({ note, wave: 0x40 | (age < 1 ? 1 : 0), ad: 0x19, sr: 0x5b, pulse: note & 1 ? 0x200 : 0xc00 });
    const rows = Array.from({ length: 128 }, (_x, r) => [60, 58, 55, 58, 63, 65, 58, 55][r % 8]), play = ' inc $fd\n bne count\n inc $fe\ncount:';
    const { song, report } = trkImportSid(tune(registers([{ sound: pluck, rows }, { sound: bass, rows: BASS }], [6]), { play }), { seconds: 100 });
    sound(song);
    expect(song.instruments.length).toBeGreaterThan(3);
    expect(song.loop).toBe(0);
    expect(report.loopedAt).toBe(384);
  });

  it('has nothing of what a tune plays on after its volume is put to 0', () => {
    const pad: Sound = (_age, note) => ({ note, wave: 0x41, ad: 0x19, sr: 0x8c }), short: Sound = (age, note) => ({ note, wave: 0x20 | (age < 4 ? 1 : 0), ad: 0x09, sr: 0xa8 });
    const long: Sound = (age, note, left) => ({ ...short(age, note, left), wave: note === 41 ? 0x21 : short(age, note, left).wave });
    for (const off of [607, 609, 611]) for (const seconds of [60, 13]) {
      const regs = registers([{ sound: pad, rows: [48, ...Array.from({ length: 119 }, () => _)] }, { sound: long, rows: Array.from({ length: 120 }, (_x, r) => (r < 102 ? 60 + r % 5 : r === 102 ? 41 : _)) }], [6]);
      for (let t = off; t < regs.length / 25; t++) regs[t * 25 + 24] = 0;
      const { song, report } = trkImportSid(tune(regs, { once: true }), { seconds });
      sound(song);
      expect(report.exactness).toBeGreaterThan(0.99);
      expect(song.loop).toBe(-1);
      // (a volume of 0 for less than a second, as the listening ends, may be a rest: it is a command then)
      if (seconds === 60) expect(played(song, 1).filter(x => x != null)).toEqual([...Array.from({ length: 102 }, (_x, r) => 60 + r % 5), 48]);
      const p = new TrkPlayer(song, 4000);
      p.engine.play(); p.run((off + 20) * 19656);
      for (let t = 0; t < 40; t++) { p.run(19656); for (const v of [0, 1]) if (p.engine.regs[0][24] & 15) expect(p.engine.regs[0][v * 7 + 4] & 0xf1, `voice ${v} at ${off + 20 + t}`).toBe(0); }
    }
  }, 20_000);

  it('is silent in all its voices after the end when a tune stops them a frame after each other', () => {
    const pad: Sound = (_age, note) => ({ note, wave: 0x41, ad: 0x09, sr: 0xaa });
    for (const by of ['waveform', 'frequency', 'envelope']) {
      const regs = registers([0, 1, 2].map(v => ({ sound: pad, rows: [48, _, _, _, 50, _, _, _, 52, _, _, _, 53, _, _, _, 55, _, _, _, _, _, _, _, _, _, _, _, _, _].map(n => (n == null ? n : n + v * 5)) })), [6]);
      for (let v = 0; v < 3; v++) for (let t = 110 + v; t < regs.length / 25; t++) for (const r of by === 'waveform' ? [4] : by === 'frequency' ? [0, 1] : [5, 6]) regs[t * 25 + v * 7 + r] = 0;
      const { song } = trkImportSid(tune(regs, { once: true }), { seconds: 20 });
      sound(song);
      for (const v of [0, 1, 2]) {
        expect(played(song, v).filter(x => x != null).slice(0, 5), by).toEqual([48, 50, 52, 53, 55].map(n => n + v * 5));
        expect(controls(song, v, 160).slice(120).every(x => !(x & 0xf1)), `${by}, voice ${v}`).toBe(true);
      }
    }
  });

  it('keeps the short notes a tune ends with, and a sound of one short note', () => {
    const blip: Sound = (age, note) => ({ note, wave: 0x40 | (age < 3 ? 1 : 0), ad: 0x00, sr: 0xf0 });
    const last = (rows: (number | null)[]) => registers([{ sound: blip, rows }, { sound: blip, rows: rows.map(n => (n == null ? n : n - 24)) }], [6]);
    for (const [rows, notes] of [[[60, 62, 64, 65, 67, 69, 71, 72, 60, _, _, _], [60, 62, 64, 65, 67, 69, 71, 72, 60]], [[60, _, _, _], [60]], [[60, _, 67, _, _, _], [60, 67]]] as const) {
      const { song, report } = trkImportSid(tune(last([...rows]), { once: true }), { seconds: 20 });
      sound(song);
      for (const v of [0, 1]) expect(played(song, v).filter(x => x != null)).toEqual(notes.map(n => n - v * 24));
      expect(report.exactness).toBe(1);
    }
    // (cut off in the middle of it all by the SID put to 0)
    const regs = last([60, _, 67]), off = new Uint8Array(regs.length + 60 * 25); off.set(regs.subarray(0, 14 * 25));
    expect(played(trkImportSid(tune(off, { once: true }), { seconds: 20 }).song, 0).filter(x => x != null).slice(0, 2)).toEqual([60, 67]);
  });

  it('a tune that breaks off is silent then, also when it has more sounds than a song has instruments', () => {
    let seed = 7;
    const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }, len = 18;
    const kinds = Array.from({ length: 270 }, (): Sound => {
      const st = Array.from({ length: 9 }, () => [[0x10, 0x20, 0x80, 0x40][random(4)], random(20)]);
      return (age, note, left) => { const [w, up] = st[Math.min(8, age >> 1)]; return { note: note + up, wave: w | gate(left), ad: 0x09, sr: 0xa8 }; };
    });
    // (one with two pulse widths, which is made two instruments after the others)
    const two: Sound = (_age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x0b, sr: 0xf8, pulse: note & 1 ? 0x200 : 0xc00 }), seq: { s: Sound; n: number }[] = [];
    kinds.forEach((s, k) => seq.push({ s, n: 36 + (k * 7) % 24 }));
    for (let j = 0; j < 42; j++) seq.splice(j * 6, 0, { s: two, n: 50 + (j * 5) % 12 });
    while (seq.length % 3) seq.push({ s: two, n: 50 });
    const n = seq.length / 3 * len - 6, regs = new Uint8Array((n + 66) * 25);
    seq.forEach((x, i) => { for (let t = 0; t < len; t++) { const s = x.s(t, x.n, len - t), f = FREQ[s.note], pw = s.pulse ?? 0x800; regs.set([f & 255, f >> 8, pw & 255, pw >> 8, s.wave, s.ad, s.sr], (((i / 3) | 0) * len + t) * 25 + (i % 3) * 7); } });
    for (let t = 0; t < n + 66; t++) { if (t >= n) regs.fill(0, t * 25, t * 25 + 25); regs[t * 25 + 24] = 15; }
    const { song } = trkImportSid(tune(regs, { once: true }), { seconds: 120 });
    sound(song);
    expect(song.instruments.length).toBe(INSTRUMENTS_MAX);
    expect(song.instruments.at(-1)!.name).toBe('Silence');
    for (const v of [0, 1, 2]) expect(controls(song, v, n + 60).slice(n + 20).every(x => !(x & 0xf1))).toBe(true);
  }, 20_000);

  it.skipIf(!roms)('has the attacks of the SID player with the C64\'s own ROMs when it is given them', () => {
    const pluck: Sound = (age, note) => ({ note, wave: 0x40 | (age < 1 ? 1 : 0), ad: 0x19, sr: 0x5b });
    const sid = tune(registers([{ sound: pluck, rows: Array.from({ length: 128 }, (_x, r) => 48 + r % 7) }, { sound: bass, rows: BASS }], [6])), rec = trkRecordSid(sid), i = parsePsid(sid);
    const rises = trkPlayedRises(sid, rec, roms)!, p = new TunePlayer({ data: i.data, load: i.location, init: i.init, play: i.play }, { rate: 4000, roms });
    const loud: number[] = [], told: number[] = [];
    let was = 0;
    for (let k = 0; k < rec.frames * 4; k++) { p.run(4914); const l = p.level(0); if (l - was > 60) loud.push(Math.round(k / 24)); was = l; }
    for (let t = 0; t < rec.frames; t++) if (rises[0][t * 3] > 60) told.push(Math.round(t / 6));
    expect(told.length).toBeGreaterThan(2);
    expect(told).toEqual([...new Set(loud)].filter(x => x * 6 < rec.frames));
    expect(rises).not.toEqual(trkPlayedRises(sid, rec));
  });

  it('notes let go just before the next one are not taken for longer ones', () => {
    // a drum that lets its gate go after two frames, on every row, and now and then on every second
    const tick: Sound = (age, _note, left) => ({ note: [90, 40, 34, 28][Math.min(3, age)], wave: (age ? 0x10 : 0x80) | (age < 2 && left > 2 ? 1 : 0), ad: 0x05, sr: 0xc6 });
    const rows = Array.from({ length: 128 }, (_x, r) => (r % 8 < 4 || !(r & 1) ? 30 : null));
    const { song, report } = trkImportSid(tune(registers([{ sound: tick, rows }, { sound: bass, rows: BASS }], [4])));
    expect(report.exactness).toBeGreaterThan(0.99); expect(song.instruments.length).toBeLessThanOrEqual(3);
  });

  it('finds the speed, the notes, the instruments and where the tune goes round', () => {
    const { song, report } = trkImportSid(tune(registers(BAND, [6])));
    sound(song);
    expect(song.title).toBe('A tune of the test');
    expect(song.speed).toEqual([6, 6]);
    expect(song.sids).toBe(1);
    // (known by the frame after: all is as it was after the first)
    expect(report.loopedAt).toBe(128 * 6 + 1);
    expect(played(song, 0)).toHaveLength(128);
    expect(song.loop).toBe(0);
    expect(report.voices).toBe(3);
    expect(report.exactness).toBeGreaterThan(0.97);
    expect(report.gates).toBeGreaterThan(0.95);
    // one instrument for each of the three sounds
    expect(report.instruments).toBe(3);
    expect(report.instruments).toBe(song.instruments.length);
    expect(report.patterns).toBe(song.patterns.length);
    expect(played(song, 0).slice(0, 128)).toEqual(BASS);
    expect(played(song, 1).slice(0, 128).map(n => n != null)).toEqual(CHORDS.map(n => n != null));
    // the arpeggio is the instrument's: three pitches, not three notes
    const arp = song.instruments.find(i => i.steps.some(s => s.wave & 0x20))!;
    expect(new Set(arp.steps.map(s => s.pitch)).size).toBe(3);
    // and the drum starts with noise
    expect(song.instruments.some(i => i.steps[0].wave & 0x80 && i.steps.some(s => s.wave & 0x10))).toBe(true);
  });

  it('plays the same registers by the tracker\'s own engine', () => {
    const sid = tune(registers(BAND, [6])), { song } = trkImportSid(sid), rec = trkRecordSid(sid);
    const engine = new TrkEngine(song);
    engine.play();
    const mine: Uint8Array[] = [];
    for (let t = 0; t < 700; t++) { engine.tick(); mine.push(engine.regs[0].slice(0, 25)); }
    // (the engine reads a row two frames before it sounds)
    const share = (shift: number) => {
      let ok = 0, n = 0;
      for (let t = 0; t < 600; t++) for (let v = 0; v < 3; v++) {
        const a = rec.regs[0].subarray(t * 25 + v * 7), b = mine[t + shift].subarray(v * 7);
        n++;
        if ((a[4] & 0xf0) === (b[4] & 0xf0) && Math.abs(Math.log2((a[0] | (a[1] << 8)) / ((b[0] | (b[1] << 8)) || 1))) < 1 / 24) ok++;
      }
      return ok / n;
    };
    expect(Math.max(...[0, 1, 2, 3, 4].map(share))).toBeGreaterThan(0.95);
  });

  it('uses a pattern again where the notes are the same some semitones up', () => {
    // (32 rows on C and the same on F: as a pattern of 64 rows they are not the same, as two of 32 they are one)
    const line = [...RIFF, ...up(RIFF, 3)], rows = [0, 5, 0, 7, 5, 0, 7, 0].flatMap(n => up(line, n));
    const { song, report } = trkImportSid(tune(registers([{ sound: bass, rows }], [5])));
    sound(song);
    expect(song.speed).toEqual([5, 5]);
    expect(played(song, 0).slice(0, 256)).toEqual(rows);
    expect(report.voices).toBe(1);
    expect(song.scenes.some(s => (s.cells[0]?.transpose ?? 0) !== 0)).toBe(true);
    expect(report.patterns).toBeLessThan(5);
  });

  it('takes rows that are long and short by turns as swing', () => {
    const { song, report } = trkImportSid(tune(registers(BAND, [7, 5])));
    sound(song);
    expect(song.speed).toEqual([7, 5]);
    expect(played(song, 0).slice(0, 128)).toEqual(BASS);
    expect(report.exactness).toBeGreaterThan(0.95);
  });

  it('hears a tune that starts an interrupt of its own', () => {
    const { song, report } = trkImportSid(tune(registers(BAND, [6]), { own: 'raster' }), { seconds: 14 });
    sound(song);
    expect(song.speed).toEqual([6, 6]);
    expect(report.exactness).toBeGreaterThan(0.95);
    expect(played(song, 0).filter(n => n != null).slice(0, 20)).toEqual(BASS.filter(n => n != null).slice(0, 20));
  }, 30_000);

  it('takes both SIDs of a tune for two', () => {
    const other: Part[] = [{ sound: chord, rows: up(CHORDS, 12) }, { sound: bass, rows: up(BASS, 12) }];
    const { song, report } = trkImportSid(tune(registers(BAND, [6]), { second: registers(other, [6]) }));
    sound(song);
    expect(song.sids).toBe(2);
    expect(report.voices).toBe(5);
    expect(played(song, 4).slice(0, 128)).toEqual(up(BASS, 12));
    expect(report.exactness).toBeGreaterThan(0.97);
  });

  it('has the notes of a player that sets the waveform a frame after the gate, from the first on', () => {
    const late = (s: Sound): Sound => (age, note, left) => (age ? s(age, note, left) : { ...s(0, note, left), wave: 0x01 });
    const { song, report } = trkImportSid(tune(registers(BAND.map(p => ({ ...p, sound: late(p.sound) })), [6])));
    sound(song);
    expect(played(song, 0).slice(0, 128)).toEqual(BASS);
    expect(report.exactness).toBeGreaterThan(0.95);
  });

  it('ends where the tune ends, also when its last bars were the same', () => {
    const rows = [...[0, 1, 2, 3].flatMap(() => up(RIFF, 0)), ...Array.from({ length: 16 }, () => _)], still: Sound = (age, note, left) => ({ ...bass(age, note, left), wave: age < 12 ? 0x41 : 0x40 });
    // (after the end a counter of the player's goes on alone, or nothing does)
    for (const play of ['', ' inc $fd']) {
      const { song, report } = trkImportSid(tune(registers([{ sound: still, rows }], [6]), { once: true, play }), { seconds: 60 });
      sound(song);
      expect(song.loop).toBe(-1);
      expect(report.loopedAt).toBeNull();
      expect(song.scenes.reduce((n, x) => n + x.rows, 0)).toBeLessThan(90);
    }
  });

  it('goes round in as many frames as the tune, whatever its rows are', () => {
    // (few notes after the slow part: which rows are there is a guess, and must be the same each time round)
    const few: Part = { sound: bass, rows: [...up(RIFF, 0), ...RIFF, ...Array.from({ length: 48 }, (_x, r) => (r % 12 ? _ : 24 + r / 12)), ...RIFF.map(n => n && n + 7)] };
    for (const lens of [[...Array.from({ length: 32 }, () => 10), ...Array.from({ length: 64 }, () => 5)], [7, 6, 6, 5, 9]]) {
      const total = few.rows.reduce<number>((n, _r, i) => n + lens[i % lens.length], 0), { song, report } = trkImportSid(tune(registers([few], lens)));
      sound(song);
      expect(report.loopedAt).toBe(total + 1);
      const e = new TrkEngine(song), at: number[] = [];
      e.play();
      for (let t = 0, was = ''; t < total * 4; t++) { e.tick(); const now = `${e.scene} ${e.row}`; if (now !== was && now === `${song.loop} 1`) at.push(t); was = now; }
      expect(at.length).toBeGreaterThan(2);
      expect(at.slice(1).map((t, i) => t - at[i])).toEqual(at.slice(1).map(() => total));
    }
  });

  it('has the right pitch for a tune called sixty times a second on a PAL C64', () => {
    const sid = tune(registers(BAND, [6]), { init: ' lda #$25\n sta $dc04\n lda #$40\n sta $dc05' });
    sid[0x15] = 1;
    const { song, report } = trkImportSid(sid);
    sound(song);
    expect(song.clock).toBe('ntsc');
    expect(played(song, 0).slice(0, 128)).toEqual(BASS);
    expect(report.exactness).toBeGreaterThan(0.97);
    expect(report.notes.some(n => n.includes('tuned'))).toBe(false);
  });

  it('lets a note go that the player silences with the test bit', () => {
    const cut: Sound = (age, note, left) => ({ ...bass(age, note, 9), wave: age < 6 ? 0x41 : 0x08 | gate(left) });
    const { song } = trkImportSid(tune(registers([{ sound: cut, rows: CHORDS }], [6])));
    const p = song.patterns[song.scenes[0].cells[0]!.pattern].rows;
    expect(p[0].note).toBe(49);
    expect(p[1].note === NOTE_OFF || song.instruments[p[0].ins - 1].steps.some(s => s.wave & 0x08 || !(s.wave & 1))).toBe(true);
  });

  it('comes to an end with a tune that has a new sound each time', () => {
    // (each note has registers of a random number's: thousands of instruments, of which a song has 255)
    let seed = 7;
    const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }, now = new Uint8Array(25), regs = new Uint8Array(1900 * 25);
    for (let t = 0; t < 1900; t++) {
      for (let r = 0; r < 24; r++) now[r] = random(256);
      for (const r of [4, 11, 18]) now[r] = t % 4 === 3 ? 0x40 : (0x10 << random(4)) | 1;
      now[24] = 0x0f; regs.set(now, t * 25);
    }
    const { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(song.instruments.length).toBeGreaterThan(200); expect(song.instruments.length).toBeLessThanOrEqual(INSTRUMENTS_MAX);
    expect(report.notes.join(' ')).toContain('the nearest were made one');
  }, 10_000);

  it('takes a name that is given in place of the file\'s', () => {
    expect(trkImportSid(tune(registers(BAND, [6])), { title: 'Mine', author: 'Me' }).song).toMatchObject({ title: 'Mine', author: 'Me' });
  });
});

describe('the registers of a .sid', () => {
  it('are kept after each frame, until the tune goes round', () => {
    const regs = registers(BAND, [6]), rec = trkRecordSid(tune(regs));
    expect(rec).toMatchObject({ clock: 'pal', callsPerFrame: 1, song: 1, songs: 1, stop: null });
    expect(rec.sids.map(s => s.address)).toEqual([0xd400]);
    expect(rec.loop!.to - rec.loop!.from).toBe(128 * 6);
    expect(Array.from(rec.regs[0].subarray(0, 100 * 25))).toEqual(Array.from(regs.subarray(0, 100 * 25)));
    expect(rec.regs[0].length).toBe(rec.frames * 25);
  });

  it('are kept after each call of a tune that its timer calls twice a frame', () => {
    // (the timer of half a frame, and the song's bit in the header's speed)
    const regs = registers(BAND, [12]), sid = tune(regs, { init: ' lda #$64\n sta $dc04\n lda #$26\n sta $dc05' });
    sid[0x15] = 1;
    const a = trkRecordSid(sid, { seconds: 5 }), b = trkRecordSid(sid, { seconds: 5, calls: true });
    expect(a.callsPerFrame).toBe(2);
    expect(b.rate).toBeCloseTo(a.rate * 2, 0);
    // a frame has what its second call left
    expect(Array.from(a.regs[0].subarray(0, 25))).toEqual(Array.from(b.regs[0].subarray(25, 50)));
    expect(Array.from(b.regs[0].subarray(0, 25))).toEqual(Array.from(regs.subarray(0, 25)));
    expect(trkImportSid(sid).song.speed).toEqual([6, 6]);
  });

  it('go by the timer that the player sets when it is first called', () => {
    const sid = tune(registers(BAND, [12]), { play: ' lda #$64\n sta $dc04\n lda #$26\n sta $dc05' });
    sid[0x15] = 1;
    expect(trkRecordSid(sid, { seconds: 3 }).callsPerFrame).toBe(2);
  });

  it('do not slip over minutes when the tune has a timer interrupt of its own', () => {
    // (656 cycles short of the picture's frame: in 20 seconds more than thirty frames)
    const regs = registers(BAND, [6]), total = regs.length / 25, rec = trkRecordSid(tune(regs, { own: 18_999 }), { seconds: 20 });
    expect(rec.rate).toBeCloseTo(985_248 / 19_000, 1);
    const row = (a: Uint8Array, t: number) => Array.from(a.subarray(t * 25, t * 25 + 25)).join();
    const first = Array.from({ length: 8 }, (_x, k) => k).find(k => row(rec.regs[0], k + 40) === row(regs, 40) && row(rec.regs[0], k + 41) === row(regs, 41))!;
    let wrong = 0;
    for (let t = 0; t + first < rec.frames; t++) if (row(rec.regs[0], t + first) !== row(regs, t % total)) wrong++;
    expect(wrong).toBeLessThan(3);
  }, 30_000);

  it('go round only with all of the memory, its counters in the stack\'s page too', () => {
    const regs = registers([{ sound: bass, rows: [...RIFF] }], [6]);
    expect(trkRecordSid(tune(regs)).loop).toMatchObject({ from: 1, to: 97 });
    const { loop } = trkRecordSid(tune(regs, { play: ' inc $0120' }));
    expect(loop!.to - loop!.from).toBe(768);
  });

  it('are of the SIDs and the clock the header says', () => {
    const sid = tune(registers(BAND, [6]), { second: registers(BAND, [6]) });
    expect(trkSidHeader(sid)).toMatchObject({ version: 3, clock: 'pal', third: false, mus: false, basic: false });
    expect(trkSidHeader(sid).sids.map(s => s.address)).toEqual([0xd400, 0xd420]);
    expect(trkRecordSid(sid, { seconds: 2 }).regs).toHaveLength(2);
  });
});

describe('a .sid there is nothing to take from', () => {
  /** a file of a few lines, called at $1000 and $1003 */
  const lines = (src: string) => {
    const r = assemble({ 't.asm': `.pc = $1000\n jmp init\n jmp play\n${src}` }, 't.asm');
    return makePsid(r.mem.slice(0x1000, r.max + 1), 0x1000, 0x1000, 0x1003, 'x');
  };
  it('says why in a sentence', () => {
    expect(() => trkImportSid(new Uint8Array(0))).toThrow('too short');
    expect(() => trkImportSid(new Uint8Array(500))).toThrow('This is not a .sid file');
    expect(() => trkImportSid(lines('init: jmp init\nplay: rts'))).toThrow('its init does not come back');
    expect(() => trkImportSid(lines('init: rts\nplay: rts'), { seconds: 5 })).toThrow('There is nothing to take from this .sid');
    // (the volume alone is no note)
    expect(() => trkImportSid(lines('init: lda #$0f\n sta $d418\n rts\nplay: rts'), { seconds: 5 })).toThrow('There is nothing to take from this .sid');
    expect(() => trkImportSid(lines('init: rts\nplay: ldx #$20\nl: stx $d418\n dex\n bne l\n inc $d405\n rts'), { seconds: 5 })).toThrow('it plays samples');
    const mus = lines('init: rts\nplay: rts');
    mus[0x77] |= 1;
    expect(() => trkImportSid(mus)).toThrow('Sidplayer');
  });

  it('is never more than an Error, however the file is broken', () => {
    const whole = tune(registers(BAND.slice(0, 1), [4]));
    let seed = 1;
    const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let i = 0; i < 40; i++) {
      const u = i % 2 ? whole.slice() : whole.slice(0, random(whole.length));
      if (i % 2) for (let k = 0; k < 6; k++) u[4 + random(0x120)] = random(256);
      try { sound(trkImportSid(u, { seconds: 4 }).song); } catch (e) {
        expect((e as Error).constructor).toBe(Error);
        expect((e as Error).message).toMatch(/^(This|There)/);
      }
    }
  }, 60_000);
});
