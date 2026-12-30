/* A .sid as a SidTracker song (tracker/import-sid.ts): the tunes are made here. A small player writes the 25 registers
 * of each frame from a table and goes round, so what was played is known to the frame, and the song made of it is
 * looked at and played by the tracker's own engine. */
import { describe, expect, it } from 'vitest';
import { assemble, makePsid, parsePsid } from '../src';
import { cutoffHz } from '../src/c64/sid-chip';
import { TunePlayer } from '../src/c64/tune-player';
import { findC64Roms } from '../src/node';
import { TrkEngine } from '../src/tracker/engine';
import { trkHeard, trkLoudness, trkPlayedRises } from '../src/tracker/import-levels';
import { trkRowGrid } from '../src/tracker/import-rows';
import { trkImportSid, trkRecordSid, trkSidHeader } from '../src/tracker/import-sid';
import { trkLevels, trkVoiceNotes } from '../src/tracker/import-voice';
import { TrkPlayer } from '../src/tracker/player';
import { CMD, INSTRUMENTS_MAX, NOTE_OFF, readSong, songText, tidySong, trkFrame, trkFrequencies, type TrkSong } from '../src/tracker/song';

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
 *  at the last frame. `round`: the frame it goes round to. `model`: the SID it is made for.
 *  `upwards`: it writes the registers from the first to the last, a voice's gate before its envelope. */
function tune(regs: Uint8Array, o: { own?: 'raster' | number; second?: Uint8Array; init?: string; play?: string; once?: boolean; round?: number; model?: 6581 | 8580; upwards?: boolean } = {}): Uint8Array {
  const from = 0x1100, size = o.second ? 50 : 25, frames = regs.length / 25, table = new Uint8Array(frames * size), again = from + (o.once ? frames - 1 : o.round ?? 0) * size;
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
 ldy #${o.upwards ? '$00' : '$18'}
copy: lda ($fb),y
 sta $d400,y
${o.upwards ? ' iny\n cpy #$19\n bne copy' : ' dey\n bpl copy'}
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
 lda #<${again}
 sta $fb
 lda #>${again}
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
  if (o.model) sid[0x77] |= o.model === 6581 ? 0x10 : 0x20;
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
  // (each of its instruments is played)
  expect(song.instruments.filter((_, i) => !song.patterns.some(p => p.rows.some(r => r.ins === i + 1))).map(i => i.name)).toEqual([]);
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

/** the share of a voice's frames `from` to `to` with a pulse whose width the song has, within an eighth of the range or `near` */
function inWidth(song: TrkSong, regs: Uint8Array, voice: number, from = 0, to = regs.length / 25, near = 0x200): number {
  const e = new TrkEngine(song), o = voice * 7;
  let right = 0, all = 0;
  e.play(); e.tick(); e.tick();
  for (let t = 0; t < to; t++) { e.tick(); if (t < from || !(regs[t * 25 + o + 4] & 0x40)) continue; all++; if (Math.abs((e.regs[0][o + 2] | e.regs[0][o + 3] << 8) - (regs[t * 25 + o + 2] | regs[t * 25 + o + 3] << 8)) < near) right++; }
  return right / all;
}

/** the share of a voice's frames whose pitch the song has within so many cents */
function inTune(song: TrkSong, regs: Uint8Array, voice: number, cents: number): number {
  const e = new TrkEngine(song), o = voice * 7, frames = regs.length / 25;
  let right = 0;
  e.play(); e.tick(); e.tick();
  // (a first frame that is kept silent has none)
  for (let t = 0; t < frames; t++) { e.tick(); if ((e.regs[0][o + 4] & 0xf8) === 0x08 || Math.abs(12 * Math.log2(Math.max(1, e.regs[0][o] | e.regs[0][o + 1] << 8) / Math.max(1, regs[t * 25 + o] | regs[t * 25 + o + 1] << 8))) <= cents / 100) right++; }
  return right / frames;
}

/** up and down in a triangle from 0, `half` frames to its top */
const swing = (t: number, half: number) => { const x = Math.max(0, t) % (4 * half); return x < half ? x / half : x < 3 * half ? 2 - x / half : x / half - 4; };

describe('the pitch curves of a .sid', () => {
  const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), beat = Array.from({ length: 64 }, (_x, r) => (r % 8 ? null : 48));
  const moves = (song: TrkSong) => song.instruments.filter(i => i.bend.points.some(p => p.v));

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

describe('the pulse widths of a .sid', () => {
  const rows = Array.from({ length: 128 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), beat = Array.from({ length: 128 }, (_x, r) => (r % 8 ? null : 48));
  const held = (song: TrkSong) => song.patterns.flatMap(p => p.rows).filter(r => r.cmd === CMD.pulse);
  const pulse = (width: (age: number, note: number, left: number) => number, wave = 0x40): Sound => (age, note, left) => ({ note, pulse: width(age, note, left), wave: wave | gate(left), ad: 0x09, sr: 0xa8 });

  it('a few long notes that open from no width at all are heard, though most of their sound begin wide', () => {
    // (each voice's first note opens for some seconds, as Rambo begins; the short ones after it have no such start)
    const opens = pulse((age, _note, left) => (age + left > 200 ? (age < 280 ? age * 6 : 0x690 + Math.round(0x100 * swing(age - 280, 20))) : 0x800 + 8 * Math.max(0, age - 4)));
    const line = (first: number) => Array.from({ length: 128 }, (_x, r) => (r === first ? 40 : r >= 72 + first && (r - first) % 4 === 0 ? 48 + (r * 5) % 11 : null));
    const regs = registers([{ sound: opens, rows: line(0) }, { sound: opens, rows: line(2) }, { sound: opens, rows: line(4) }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    for (const v of [0, 1, 2]) { expect(inWidth(song, regs, v, v * 12 + 1, 430, 0x40)).toBeGreaterThan(0.97); expect(inWidth(song, regs, v, 450, 760, 0x40)).toBeGreaterThan(0.95); }
    expect(held(song)).toEqual([]);
  });

  it('a width and what it lacks of a full one are one sound of a pulse by itself, and two with the triangle beside it', () => {
    const by = (wave: number) => pulse((_age, note) => (note % 2 ? 0x400 : 0xc00), wave), made = (wave: number) => { const regs = registers([{ sound: by(wave), rows }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]), { song } = trkImportSid(tune(regs)); sound(song); return { song, right: inWidth(song, regs, 0) }; };
    const alone = made(0x40), both = made(0x50);
    expect(alone.song.instruments.filter(i => i.steps[0].wave === 0x41)).toHaveLength(1);
    expect(both.song.instruments.filter(i => i.steps[0].wave === 0x51)).toHaveLength(2); expect(both.right).toBeGreaterThan(0.97);
  });

  it('a sweep that goes on over the notes comes round to the frame, and goes on so', () => {
    const wide = (t: number) => Math.round(0x800 + 0x6c0 * swing(t, 67)), regs = registers([{ sound: pulse(() => 0x800), rows }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]);
    for (let t = 0; t < 768; t++) regs.set([wide(t) & 255, wide(t) >> 8], t * 25 + 2);
    const { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const i = song.instruments.find(x => x.steps[0].wave === 0x41)!, p = i.pulse.points;
    expect(i.pulseGoesOn).toBe(true); expect(p[p.length - 1].t - p[i.pulse.loop].t).toBe(268); expect(p.length).toBeLessThan(6);
    expect(inWidth(song, regs, 0, 1, 768, 0x60)).toBeGreaterThan(0.97);
  });

  it('a width that is moved in small steps is a line, with no handle for each of them', () => {
    const { song } = trkImportSid(tune(registers([{ sound: pulse(age => 0x200 + 0x20 * Math.floor(age / 3)), rows: rows.map((n, r) => (r % 16 ? null : n)) }, { sound: chord, rows }, { sound: drum, rows: beat }], [6])));
    sound(song);
    const i = song.instruments.find(x => x.steps[0].wave === 0x41)!;
    expect(i.pulse.points.length).toBeLessThan(4); expect(i.pulse.points[0].v).toBeLessThan(0x230); expect(i.pulse.points.at(-1)!.v).toBeGreaterThan(0x5a0);
  });

  it('one short note with a width of its own has it by a command, and no instrument more', () => {
    const lead = pulse((age, note) => (note === 60 ? 0x480 : 0x200 + 0x10 * age)), line = rows.map((n, r) => (r === 64 ? 60 : n));
    const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.instruments.filter(i => i.steps[0].wave === 0x41)).toHaveLength(1); expect(held(song)).toMatchObject([{ note: 61, arg: 0x48 }]);
    expect(inWidth(song, regs, 0, 1, 768, 0x80)).toBeGreaterThan(0.97);
  });

  it('one long note with a width of its own stands beside those that sweep on together', () => {
    // (the short ones have a sweep that goes on under them all; the last one opens slowly from no width)
    const long = Array.from({ length: 184 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), wide = (t: number) => Math.round(0x800 + 0x6c0 * swing(t, 67)), line = long.map((n, r) => (r < 48 ? n : r === 48 ? 40 : null)), regs = registers([{ sound: pulse(age => age * 4), rows: line }, { sound: chord, rows: long }, { sound: chord, rows: long }], [6]);
    for (let t = 0; t < 48 * 6; t++) regs.set([wide(t) & 255, wide(t) >> 8], t * 25 + 2);
    const { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(inWidth(song, regs, 0, 1, 1104, 0x60)).toBeGreaterThan(0.97);
  });

  it('notes with a drum between them have no sweep that goes on: it would start anew at each of them', () => {
    const wide = (t: number) => Math.round(0x780 + 0x700 * swing(t, 100)), turns: Sound = (...a) => (a[1] === 60 ? drum(...a) : pulse(() => 0x800)(...a)), regs = registers([{ sound: turns, rows: rows.map((_n, r) => (r % 2 ? null : r % 4 ? 60 : 40 + (r * 5) % 17)) }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]);
    for (let t = 0; t < 768; t++) if (t % 24 < 12) regs.set([wide(t) & 255, wide(t) >> 8], t * 25 + 2);
    const { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(inWidth(song, regs, 0, 1, 768)).toBeGreaterThan(0.8);
  });

  it('two widths by turns are those two, though the line goes on from them to below no width', () => {
    const regs = registers([{ sound: pulse(age => (age % 2 ? 0x200 : 0x800)), rows }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.instruments.filter(i => i.steps[0].wave === 0x41)).toHaveLength(1); expect(inWidth(song, regs, 0, 1, 768, 0x20)).toBeGreaterThan(0.97);
  });

  it('a width that is moved in steps of five frames has them, and no line across', () => {
    const regs = registers([{ sound: pulse(age => 0x400 + 0x80 * Math.floor(age / 5)), rows }, { sound: chord, rows }, { sound: drum, rows: beat }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(inWidth(song, regs, 0, 1, 768, 0x10)).toBeGreaterThan(0.97);
  });

  it('one that goes on over notes that take turns between two tunings does not go on in either: it would start anew at each of them', () => {
    let t = -1;
    const lead: Sound = (age, note, left) => { t++; const x = t % 800; return { note, by: ((t - age) / 12) % 2 ? 0.3 : 0, wave: 0x40 | gate(left), ad: 0x09, sr: 0xa9, pulse: Math.round(0x100 + 0x600 * (x < 400 ? x : 800 - x) / 400) }; };
    const more = Array.from({ length: 256 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), regs = registers([{ sound: lead, rows: more.map((_n, r) => (r % 2 ? null : 40 + (r * 5) % 17)) }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.instruments.filter(i => i.pulseGoesOn)).toEqual([]); expect(inWidth(song, regs, 0, 0, 1536, 0x80)).toBeGreaterThan(0.95);
  });
});

describe('the slides of a .sid', () => {
  const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), every = (row: number, note: number, n = 64) => Array.from({ length: n }, (_x, r) => (r === row ? note : r < row && r % 4 === 0 ? 48 + (r * 5) % 13 : null));
  /** how far over a note a frequency is that has gone up by so much */
  const over = (note: number, by: number) => 12 * Math.log2(Math.max(1, FREQ[note] + by) / FREQ[note]);
  const saw = (by: (age: number, note: number) => number, long = 64, off = 1e9): Sound => (age, note, left) => ({ note, by: age + left > long ? by(age, note) : 0, wave: 0x20 | (age < off ? gate(left) : 0), ad: 0x09, sr: 0xaf });
  /** the rows of the first voice from its last note on */
  const last = (song: TrkSong) => { const all = song.scenes.flatMap(sc => song.patterns[sc.cells[0]!.pattern].rows); return all.slice(all.map(r => r.ins > 0).lastIndexOf(true)); };

  it('a long even one is a note and a glide, and no row of notes with leaps between them', () => {
    // (as in Rambo: up by the same each frame for two seconds and a half, five octaves, and a vibrato where it ends; all of it a little low)
    const siren = saw((age, note) => over(note, 67 * Math.min(age, 128)) - 0.26 + (age > 128 ? 0.3 * swing(age - 128, 5) : 0), 100);
    const low: Sound = (...a) => { const s = chord(...a); return { ...s, by: -0.26 }; }, regs = registers([{ sound: siren, rows: every(16, 12) }, { sound: low, rows }, { sound: low, rows }], [8]), { song, report } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const c = last(song);
    // (the first glide has the note it goes to; the others say another speed, where it would get beside the tune)
    expect(c[0].note).toBe(13); expect(c.filter(r => r.note && r.note !== NOTE_OFF)).toHaveLength(2); expect(c.filter(r => r.cmd === CMD.glide).length).toBeLessThan(8);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.97); expect(report.exactness).toBeGreaterThan(0.99);
  });

  it('one that goes on after its note is let go is a slide in each of its rows', () => {
    const falls = saw((age, note) => over(note, -360 * Math.max(0, Math.min(age - 40, 134))), 100, 36), regs = registers([{ sound: falls, rows: every(16, 90) }, { sound: chord, rows }, { sound: chord, rows }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const down = last(song).filter(r => r.cmd === CMD.down).slice(1, -1);
    expect(down.length).toBeGreaterThan(12); expect(down.every(r => r.arg === 89 || r.arg === 90)).toBe(true);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.97);
  });

  it('those that turn into one another are glides of one note', () => {
    // (a siren, down and up for ten seconds, in rows that are long and short by turns)
    const siren = saw((age, note) => over(note, -102 * (age % 320 < 160 ? age % 320 : 320 - age % 320)), 100), more = [...rows, ...rows], regs = registers([{ sound: siren, rows: every(16, 77, 128) }, { sound: chord, rows: more }, { sound: chord, rows: more }], [7, 5]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const c = last(song), notes = c.filter(r => r.cmd === CMD.glide && r.note).map(r => r.note - 1);
    expect(c[0].note).toBe(78); expect(notes.slice(0, 4)).toEqual([57, 77, 57, 77]); expect(notes.length).toBeLessThan(6);
    // (the speed that is right over the rows, not one for the long ones and one for the short ones)
    expect(c.filter(r => r.cmd === CMD.glide).length).toBeLessThan(14);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.98);
  });

  it('a vibrato of a note\'s own is there before one and after it, and stands still in it', () => {
    // (as in Rambo: a small one on a high note that falls by 29 semitones, as much in the frequency all the time, while another voice has a wide one)
    const lead = (by: (age: number, note: number) => number): Sound => (age, note, left) => { const long = note > 62; return { note, by: long ? by(age, note) : 0, wave: (long ? 0x20 : 0x10) | gate(left), ad: long ? 0x29 : 0x09, sr: 0xfd }; };
    const falls = lead((age, note) => over(note, age < 80 ? 120 * swing(age - 4, 3) : age < 120 ? -357 * (age - 80) : -357 * 40 + 120 * swing(age - 120, 3))), wide = lead(age => 0.5 * swing(age - 4, 3));
    const line = (long: number, to: number) => Array.from({ length: 64 }, (_x, r) => (r === 16 ? long : (r < 16 || r > to) && r % 4 === 0 ? 48 + (r * 5) % 13 : null)), regs = registers([{ sound: falls, rows: line(72, 50) }, { sound: wide, rows: line(63, 25) }, { sound: chord, rows }], [8]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const f = pitches(song, 0, 512).slice(128), size = (from: number, to: number) => Math.max(...f.slice(from, to)) - Math.min(...f.slice(from, to));
    expect(size(8, 78)).toBeCloseTo(0.2, 1); expect(size(122, 280)).toBeCloseTo(1.1, 0); expect(f.slice(84, 118).every((p, i) => p < f[83 + i])).toBe(true);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.97);
  });

  it('a vibrato stands still in one, and goes on after it', () => {
    // (all the notes of the sound swing; the last one slides up from its frame 60 to 150)
    const lead: Sound = (age, note, left) => ({ note, by: note === 40 ? over(note, (FREQ[58] - FREQ[40]) / 90 * Math.max(0, Math.min(age - 60, 90))) + (age < 60 || age > 150 ? 0.35 * swing(age < 60 ? age : age - 150, 4) : 0) : 0.35 * swing(age, 4), wave: 0x20 | gate(left), ad: 0x09, sr: 0xaa });
    const line = Array.from({ length: 64 }, (_x, r) => (r === 24 ? 40 : r < 24 && r % 6 === 0 ? 48 + (r * 5) % 13 : null)), regs = registers([{ sound: lead, rows: line }, { sound: chord, rows }, { sound: chord, rows }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const f = pitches(song, 0, 384).slice(144), wide = (from: number, to: number) => Math.max(...f.slice(from, to)) - Math.min(...f.slice(from, to));
    expect(wide(10, 50)).toBeGreaterThan(0.4); expect(wide(170, 220)).toBeGreaterThan(0.4); expect(f.slice(70, 146).every((p, i) => p > f[69 + i])).toBe(true);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.95);
  });

  it('one that bends little by little is one from its start', () => {
    // (three octaves up from its frame 550 on, by as many cents each frame: the frequency goes faster and faster)
    const long = Array.from({ length: 144 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), bends = saw(age => 36 * Math.max(0, Math.min(age - 550, 140)) / 140, 500), regs = registers([{ sound: bends, rows: every(16, 36, 144) }, { sound: chord, rows: long }, { sound: chord, rows: long }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.98);
  });

  it('one that turns within a row goes on from where the pitch is then', () => {
    // (down for 99 frames and up again, long after its note began, in rows of 7: it turns three frames after one starts)
    const long = Array.from({ length: 128 }, (_x, r) => (r % 3 ? null : 40 + (r * 5) % 17)), turns = saw((age, note) => over(note, -80 * (age < 541 ? 0 : age < 640 ? age - 541 : Math.max(0, 739 - age))), 500), regs = registers([{ sound: turns, rows: every(16, 74, 128) }, { sound: chord, rows: long }, { sound: chord, rows: long }], [7]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    const p = pitches(song, 0, 896), at = (t: number) => 12 * Math.log2((regs[t * 25] | regs[t * 25 + 1] << 8) / FREQ[0]);
    expect(last(song).filter(r => r.cmd === CMD.glide && r.note)).toHaveLength(2);
    expect(Math.max(...Array.from({ length: 100 }, (_x, i) => Math.abs(p[770 + i] - at(770 + i))))).toBeLessThan(0.25);
  });

  it('a note that slides from its own row on has its own envelope, and a tuned one its tuning', () => {
    // (four notes, each let go in its own way and up by some octaves; the voice is tuned a little over the others)
    const sr = [0xf8, 0xb8, 0x88, 0x58], line = Array.from({ length: 96 }, (_x, r) => (r % 24 ? null : 12 + r / 24)), more = Array.from({ length: 96 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17)), slid: Sound = (age, note, left) => ({ note, by: over(note, (FREQ[60] - FREQ[note]) / 100 * Math.min(age, 100)) + 0.3, wave: 0x20 | gate(left), ad: 0x09, sr: sr[note - 12] });
    const regs = registers([{ sound: slid, rows: line }, { sound: bass, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true })), e = new TrkEngine(song);
    let right = 0;
    sound(song); e.play(); e.tick(); e.tick();
    for (let t = 0; t < 576; t++) { e.tick(); if (e.regs[0][6] === regs[t * 25 + 6]) right++; }
    // (beside the second voice: the song as a whole may be tuned to either)
    const beside = (v: number) => pitches(song, v, 576).map((p, t) => p - 12 * Math.log2((regs[t * 25 + v * 7] | regs[t * 25 + v * 7 + 1] << 8) / FREQ[0])), other = beside(1);
    expect(right / 576).toBeGreaterThan(0.97); expect(beside(0).filter((x, t) => Math.abs(x - other[t]) < 0.17).length / 576).toBeGreaterThan(0.95);
  });

  it('one that is under way where the tune goes round is so in each round of the song', () => {
    // (a note that is held all through goes back to the middle of its slide: the rows the song goes round to must have what is still to come)
    const from = 240, to = 768, line = (n: number) => Array.from({ length: 128 }, (_x, r) => (r % n ? null : 40 + (r * 5) % 17)), up = (t: number) => FREQ[30] + (FREQ[84] - FREQ[30]) * Math.max(0, Math.min(t - 216, 160)) / 160;
    const regs = registers([{ sound: (_age, note) => ({ note, wave: 0x21, ad: 0x09, sr: 0xaf }), rows: line(128).map((_n, r) => (r ? null : 30)) }, { sound: bass, rows: line(4) }, { sound: chord, rows: line(4) }], [6]);
    for (let t = 0; t < to; t++) regs.set([up(t) & 255, up(t) >> 8], t * 25);
    const { song } = trkImportSid(tune(regs, { round: from }), { seconds: 40 }), p = pitches(song, 0, to + 2 * (to - from)), at = (t: number) => 12 * Math.log2(up(t < to ? t : from + (t - to) % (to - from)) / FREQ[0]);
    sound(song);
    expect(song.loop).toBeGreaterThan(0); expect(p.filter((x, t) => Math.abs(x - at(t)) < 0.6).length / p.length).toBeGreaterThan(0.95);
  });

  it('the volume and the tempo may change in a row from which all the voices slide', () => {
    // (no channel has room for both: the volume is there a row later)
    const siren = saw((age, note) => over(note, (FREQ[60] - FREQ[note]) / 100 * Math.min(age, 100)), 100), line = (n: number) => Array.from({ length: 88 }, (_x, r) => (r === 24 ? n : (r < 24 || r >= 48) && r % 4 === 0 ? 48 + (r * 5) % 13 : null)), from = 24 * 6;
    const regs = registers([12, 17, 21].map(n => ({ sound: siren, rows: line(n) })), [...Array.from({ length: 24 }, () => 6), ...Array.from({ length: 64 }, (_x, r) => [5, 5, 5, 4][r % 4])]);
    for (let t = from; t < regs.length / 25; t++) regs[t * 25 + 24] = 0x08;
    const { song } = trkImportSid(tune(regs, { once: true })), e = new TrkEngine(song), volume: number[] = [], c = [0, 1, 2].map(v => song.scenes.flatMap(sc => song.patterns[sc.cells[v]!.pattern].rows));
    sound(song); e.play(); e.tick(); e.tick();
    for (let t = 0; t < 400; t++) { e.tick(); volume.push(e.regs[0][24] & 15); }
    expect(c.every(rows => rows.some(r => r.ins && r.cmd === CMD.up))).toBe(true);
    expect(volume.slice(0, from).every(x => x === 15)).toBe(true); expect(volume.slice(from + 20).every(x => x === 8)).toBe(true);
  });

  it('a drum that falls over two rows does not glide from the second one', () => {
    const falls = [94, 40, 32, 24, 21, 19, 18, 17], drops: Sound = (age, note, left) => (note === 1 ? { note: falls[Math.min(age, 7)], wave: (age ? 0x10 : 0x80) | gate(left), ad: 0x00, sr: left > 2 ? 0xf8 : 0x00 } : { note, wave: 0x80 | (age < 2 ? 1 : 0), ad: 0x00, sr: 0xf3 });
    const line = Array.from({ length: 96 }, (_x, r) => [1, null, 90, 90][r % 4]), more = line.map((_n, r) => (r % 4 ? null : 40 + (r * 5) % 17)), regs = registers([{ sound: drops, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.patterns.flatMap(q => q.rows).filter(r => r.cmd === CMD.glide)).toHaveLength(0); expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.99);
  });

  it('one that is cut off as its note is let go is a pitch curve, and no glide to a note near where it stopped', () => {
    // (two long notes among plain ones, which fall until the gate goes off, two frames before the next note: the player leaves the pitch alone then)
    for (const [step, slow] of [[600, 4], [300, 0]]) {
      const lead: Sound = (age, note, left) => ({ note, by: note < 70 ? 0 : 12 * Math.log2(Math.max(300, FREQ[note] - Math.max(0, Math.min(age, 45) - slow) * step) / FREQ[note]), wave: 0x20 | gate(left), ad: 0x09, sr: 0x6a });
      const line = Array.from({ length: 128 }, (_x, r) => (r === 40 ? 91 : r === 88 ? 88 : r % 4 || r === 44 || r === 92 ? null : 50 + (r * 5) % 13)), more = Array.from({ length: 128 }, (_x, r) => (r % 4 ? null : 40 + (r * 5) % 17));
      const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: more }, { sound: bass, rows: more }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
      sound(song);
      expect(song.patterns.flatMap(q => q.rows).filter(r => r.cmd === CMD.glide)).toHaveLength(0); expect(inTune(song, regs, 0, 40)).toBeGreaterThan(0.99);
    }
  });
});

describe('how loud the notes of a .sid are, and its filter', () => {
  const every = (n: number, k: number) => Array.from({ length: n }, (_x, r) => (r % k ? null : 40 + (r * 5) % 17)), low = every(128, 4);
  /** a voice in the tune and in the song, frame by frame: how loud it is, by the SID's own envelopes, and the song's registers */
  const both = (song: TrkSong, regs: Uint8Array, voice = 0) => {
    const e = new TrkEngine(song), n = regs.length / 25, mine = new Uint8Array(n * 25), line = (of: Uint8Array, r: number) => Uint8Array.from({ length: n }, (_x, t) => of[t * 25 + voice * 7 + r]);
    e.play(); e.tick(); e.tick();
    for (let t = 0; t < n; t++) { e.tick(); mine.set(e.regs[0], t * 25); }
    const { levels } = trkRecordSid(tune(regs, { once: true })), a = Float32Array.from({ length: n }, (_x, t) => trkHeard(levels[0][t * 3 + voice] / 255, regs[t * 25 + voice * 7 + 4])), [b] = trkLoudness([{ ctrl: line(mine, 4), ad: line(mine, 5), sr: line(mine, 6) }], 19656);
    return { mine, tune: a, song: b, off: a.reduce((s, x, t) => s + Math.abs(Math.sqrt(x) - Math.sqrt(b[t])), 0) / n };
  };
  /** the share of the frames from `from` to `to` whose cutoff the song has within so much of an octave */
  const inCutoff = (mine: Uint8Array, regs: Uint8Array, model: 6581 | 8580, near: number, from = 0, to = regs.length / 25) => {
    const at = (of: Uint8Array, t: number) => Math.log2(Math.max(30, cutoffHz(of[t * 25 + 22] << 3 | of[t * 25 + 21] & 7, model)));
    let right = 0;
    for (let t = from; t < to; t++) if (Math.abs(at(regs, t) - at(mine, t)) < near) right++;
    return right / (to - from);
  };
  /** a sawtooth through the filter, with these cutoffs */
  const filtered = (rows: (number | null)[], cutoff: (t: number) => number, model: 6581 | 8580) => {
    const regs = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), rows }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]);
    for (let t = 0; t < 768; t++) { const c = Math.round(cutoff(t)); regs.set([c & 7, c >> 3, 0xf1, 0x1f], t * 25 + 21); }
    const { song } = trkImportSid(tune(regs, { once: true, model }));
    sound(song);
    return { regs, song, mine: both(song, regs).mine, own: song.instruments.filter(i => i.filter.use === 'own') };
  };

  it('one that the player puts out is silent from then on, though it would be heard for long yet', () => {
    // (a long one, let go after 300 frames with a release of twelve seconds, and put out 220 frames later)
    const lead: Sound = (age, note, left) => { const long = age + left > 100; return { note, wave: long && age >= 520 ? 0 : 0x20 | (long ? (age < 300 ? 1 : 0) : gate(left)), ad: 0x09, sr: 0xad }; };
    const rows = Array.from({ length: 160 }, (_x, r) => (r < 32 ? (r % 4 ? null : 40 + (r * 5) % 17) : r === 32 || r === 144 ? 45 : null)), regs = registers([{ sound: lead, rows }, { sound: chord, rows: every(160, 4) }, { sound: bass, rows: every(160, 4) }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
    sound(song);
    expect(x.song[192 + 510]).toBeGreaterThan(0.05); expect(Math.max(...x.song.slice(192 + 528, 192 + 670))).toBe(0); expect(x.off).toBeLessThan(0.01);
  });

  it('one that rests at frequency 0 with its gate on is silent there', () => {
    const lead: Sound = (age, note, left) => ({ note: age < 14 ? note : -1, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), regs = registers([{ sound: lead, rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
    sound(song);
    expect(x.song.filter((l, t) => l > 0 && t % 24 >= 15).length).toBe(0); expect(x.song.filter((l, t) => l > 0.3 && t % 24 < 14).length).toBeGreaterThan(400);
  });

  it('one that is silent itself has its pitch where another voice is synced to it', () => {
    // (the third voice has sustain 0 and starts with the test bit, so that nothing at all is heard of it but what it does with the first one)
    const lead: Sound = (_age, note, left) => ({ note, wave: 0x22 | gate(left), ad: 0x09, sr: 0xa9 }), under: Sound = (age, note, left) => ({ note: age < 40 ? note : note + 7, wave: age ? 0x40 | gate(left) : 0x09, ad: 0x00, sr: 0x00 });
    const regs = registers([{ sound: lead, rows: low }, { sound: bass, rows: low }, { sound: under, rows: every(128, 16) }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(inTune(song, regs, 2, 40)).toBeGreaterThan(0.97);
  });

  it('they begin as the tune\'s do: after an envelope that is emptied or not, and with a silent frame where the attack comes late', () => {
    /** a player that empties the envelope for so many frames before a note */
    const made = (gone: number) => {
      const regs = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: left <= gone ? 0x00 : 0x09, sr: left <= gone ? 0x00 : 0xa9 }), rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
      sound(song);
      return { off: both(song, regs).off, ways: song.instruments.filter(i => i.ad === 0x09 && i.sr === 0xa9).map(i => [i.restart, i.test]) };
    };
    const [never, once, twice] = [0, 1, 2].map(made);
    expect(never.ways).toEqual([['soft', false]]); expect(never.off).toBeLessThan(0.005);
    expect(once.ways).toEqual([['hard', false]]); expect(once.off).toBeLessThan(0.025);
    // (it writes the new envelope before the gate: the SID has the attack 33 ms late then)
    expect(twice.ways.map(x => x[1])).toEqual([true]); expect(twice.off).toBeLessThan(0.02);
  });

  it('the first frame of a note is not taken away where it is heard: only some of the notes come late', () => {
    // (the envelope is emptied before all but a few: at the end of each note but the 48s)
    const lead: Sound = (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: left < 3 && note !== 48 ? 0x00 : 0x09, sr: left < 3 && note !== 48 ? 0x00 : 0xaa }), line = every(192, 4);
    const regs = registers([{ sound: lead, rows: line }, { sound: chord, rows: every(192, 4) }, { sound: bass, rows: every(192, 4) }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs), starts = Array.from({ length: 47 }, (_x, i) => (i + 1) * 24);
    sound(song);
    expect(starts.filter(t => x.tune[t] > 0.3).length).toBeGreaterThan(1); expect(starts.filter(t => x.tune[t] > 0.3 && x.song[t] < 0.2)).toEqual([]);
    expect(starts.filter(t => x.tune[t] < 0.02).length).toBeGreaterThan(40); expect(starts.filter(t => x.tune[t] < 0.02 && x.song[t] > 0.2).length).toBeLessThan(3);
  });

  it('a song is reckoned as loud as its player makes it, which writes the gate before the envelope', () => {
    const regs = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: left < 3 ? 0x00 : 0x09, sr: left < 3 ? 0x00 : 0xa9 }), rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    for (const i of song.instruments) { i.restart = 'hard'; i.test = false; }
    const p = new TrkPlayer(song, 8000), n = 700, r = new Uint8Array(n * 25), is: number[] = [], line = (k: number) => Uint8Array.from({ length: n }, (_x, t) => r[t * 25 + k]);
    p.engine.play(); p.run(2 * trkFrame(song));
    for (let t = 0; t < n; t++) { let l = 0; for (let k = 0; k < 4; k++) { p.run(trkFrame(song) / 4); l += p.level(0) / 1020; } r.set(p.engine.regs[0], t * 25); is.push(trkHeard(l, r[t * 25 + 4])); }
    const [said] = trkLoudness([{ ctrl: line(4), ad: line(5), sr: line(6) }], 19656);
    expect(is.filter((l, t) => t % 24 === 0 && l > 0.8).length).toBeGreaterThan(20); expect(is.filter((l, t) => Math.abs(l - said[t]) > 0.1).length).toBeLessThan(7);
  });

  it('what follows a first frame that is silent stands where it did', () => {
    // (a frame of noise, then an arpeggio that goes round; an arpeggio from the first frame on; one pitch for three frames, and then another)
    const sounds: ((age: number, note: number) => [number, number])[] = [(age, note) => (age ? [note + [0, 4, 7][(age - 1) % 3], 0x20] : [90, 0x80]), (age, note) => [note + [0, 4, 7][age % 3], 0x20], (age, note) => [note + (age % 6 < 3 ? 0 : 12), 0x20]];
    for (const x of sounds) {
      const lead: Sound = (age, note, left) => { const [n, wave] = x(age, note), on = left > 2; return { note: n, wave: wave | (on ? 1 : 0), ad: on ? 0x09 : 0x00, sr: on ? 0xa9 : 0x00 }; };
      const regs = registers([{ sound: lead, rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true })), { mine } = both(song, regs), f = (r: Uint8Array, t: number) => r[t * 25] | r[t * 25 + 1] << 8;
      sound(song);
      expect(song.instruments.some(i => i.test)).toBe(true);
      expect(Array.from({ length: 700 }, (_x, t) => t).filter(t => t % 24 && ((regs[t * 25 + 4] ^ mine[t * 25 + 4]) & 0xf0 || Math.abs(12 * Math.log2(f(mine, t) / f(regs, t))) > 0.2))).toEqual([]);
    }
  });

  it('their first frames are heard where the player writes the gate before the envelope', () => {
    // (the envelope is emptied before each note, and every fourth one begins with two frames of noise)
    const lead: Sound = (age, note, left) => (left <= 2 ? { note, wave: 0x40, ad: 0x00, sr: 0x00 } : note < 90 && note % 2 && age < 2 ? { note: 92, wave: 0x81, ad: 0x09, sr: 0x8a } : { note, wave: 0x41, ad: 0x09, sr: 0x8a });
    const regs = registers([{ sound: lead, rows: Array.from({ length: 128 }, (_x, r) => (r % 4 ? null : [60, 62, 64, 65][(r / 4) % 4])) }, { sound: bass, rows: low }], [6]), sid = tune(regs, { once: true, upwards: true }), { song } = trkImportSid(sid);
    sound(song);
    expect(Array.from(trkRecordSid(sid).regs[0].slice(0, 768 * 25))).toEqual(Array.from(regs));
    expect(controls(song, 0, 768).filter((c, t) => t % 96 >= 72 && t % 96 < 74 && !(c & 0x80))).toEqual([]);
  });

  it('one that the player puts out for some frames, and lets sound again, sounds again', () => {
    for (const [wave, there] of [[0x01, true], [0x49, true], [0x41, false]] as const) {
      // (the eleventh of notes of 36 frames, by no waveform, the test bit or frequency 0)
      let k = -1;
      const lead: Sound = (age, note, left) => { if (!age) k++; const out = k === 10 && age >= 12 && age < 18; return { note: out && !there ? -1 : note, wave: out ? wave : 0x40 | gate(left), ad: 0x09, sr: 0xa9 }; };
      const regs = registers([{ sound: lead, rows: every(192, 6) }, { sound: bass, rows: every(192, 4) }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
      sound(song);
      expect(x.song.filter((l, t) => x.tune[t] > 0.2 && l < 0.05)).toHaveLength(0);
    }
    // (and every third of a row of long ones, which are one instrument with those that it does not put out)
    const lead: Sound = (age, note, left) => ({ note, wave: note % 3 === 0 && age >= 40 && age < 50 ? 0x28 | gate(left) : 0x20 | gate(left), ad: 0x09, sr: 0xa4 }), rows = Array.from({ length: 128 }, (_x, r) => (r % 16 ? null : [52, 55, 60, 59, 57, 55, 52, 48][r / 16]));
    const regs = registers([{ sound: bass, rows: BASS }, { sound: drum, rows: DRUMS }, { sound: lead, rows }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs, 2);
    sound(song);
    expect(x.song.filter((l, t) => x.tune[t] > 0.3 && l < 0.05).length).toBeLessThan(8);
  });

  it('a sustain that is raised over the level lets it fall to nothing, as on the SID', () => {
    const at = (x: (t: number) => number) => Uint8Array.from({ length: 300 }, (_x, t) => x(t)), held = trkLevels(at(() => 0x41), at(() => 0x09), at(t => (t < 96 ? 0xa9 : 0xf9)), at(t => (t ? 0 : 1)));
    expect(held[90]).toBeGreaterThan(0.6); expect(held[250]).toBe(0);
    // (one note that is held all through: its sustain goes from a to f after 96 frames, with or without another note there)
    for (const tied of [true, false]) {
      const lead: Sound = (age, note) => ({ note, wave: 0x41, ad: 0x09, sr: (tied ? note < 55 : age < 96) ? 0xa9 : 0xf9 }), rows = Array.from({ length: 128 }, (_x, r) => (r === 0 ? 52 : r === 16 && tied ? 55 : null));
      const regs = registers([{ sound: bass, rows: BASS }, { sound: drum, rows: DRUMS }, { sound: lead, rows }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs, 2);
      sound(song);
      expect(x.tune.filter(l => l < 0.02).length).toBeGreaterThan(500); expect(x.song.filter((l, t) => x.tune[t] < 0.02 && l > 0.1).length).toBeLessThan(4);
    }
  });

  it('a triangle that is ring modulated is heard at frequency 0 too, at the pitch of the voice before it', () => {
    const bell: Sound = (age, note, left) => ({ note: age ? -1 : note, wave: 0x14 | gate(left), ad: 0x09, sr: 0x89 }), regs = registers([{ sound: chord, rows: low }, { sound: (_age, note, left) => ({ note: note + 12, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), rows: low }, { sound: bell, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs, 2);
    sound(song);
    expect(controls(song, 2, 768).filter((c, t) => x.tune[t] > 0.1 && (c & 0xf4) !== 0x14)).toEqual([]); expect(x.off).toBeLessThan(0.03);
  });

  it('notes of one sound whose envelope is emptied before some of them only are two instruments', () => {
    // (its attack takes half a second: what it starts from is heard for as long. The low notes empty it at their end)
    const lead: Sound = (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: left < 3 && note < 48 ? 0x0f : 0xa5, sr: left < 3 && note < 48 ? 0x00 : 0xaa }), regs = registers([{ sound: lead, rows: every(192, 8) }, { sound: chord, rows: every(192, 4) }, { sound: bass, rows: every(192, 4) }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(song.instruments.filter(i => i.ad === 0xa5).map(i => i.restart).sort()).toEqual(['hard', 'soft']); expect(both(song, regs).off).toBeLessThan(0.02);
  });

  it('what is heard of one after its gate is let go for the next has its own waveform', () => {
    const lead: Sound = (_age, note, left) => ({ note, wave: left > 3 ? 0x41 : 0x80, ad: 0x09, sr: 0xaa }), regs = registers([{ sound: lead, rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true }));
    sound(song);
    expect(controls(song, 0, 760).filter((c, t) => (c ^ regs[t * 25 + 4]) & 0xf0)).toEqual([]);
  });

  it('a filter that swings through long notes goes round, and has no handle for each turn', () => {
    const { regs, mine, own } = filtered(every(128, 32), t => 0x380 + 0x180 * Math.sin((t % 192) / 7), 6581);
    expect(own).toHaveLength(1); expect(own[0].filter.cutoff.loop).toBeGreaterThanOrEqual(0); expect(own[0].filter.cutoff.points.length).toBeLessThan(16); expect(inCutoff(mine, regs, 6581, 0.25)).toBeGreaterThan(0.95);
  });

  it('low cutoffs are as near the tune\'s as they are heard to be: each step is much of an octave there', () => {
    const falls = filtered(every(128, 16), t => 0x60 * 2 ** (-Math.min(t % 96, 40) / 13), 8580);
    expect(inCutoff(falls.mine, falls.regs, 8580, 0.2)).toBeGreaterThan(0.97);
    // (two notes an octave from each other, by thirty steps of the register)
    const two = filtered(every(128, 8), t => (Math.floor(t / 48) % 2 ? 0x20 : 0x40), 8580);
    expect(two.own).toHaveLength(2); expect(inCutoff(two.mine, two.regs, 8580, 0.2)).toBeGreaterThan(0.97);
  });

  it('a cutoff that is a little lower for a few frames of one note takes away nothing of what it does after them', () => {
    // (a command there would hold it: the rest of the fall would go in stairs)
    const { regs, mine } = filtered(every(128, 16), t => 0x700 * 2 ** (-(t % 96) / 48) * (t >= 488 && t < 496 ? 0.75 : 1), 8580);
    expect(inCutoff(mine, regs, 8580, 0.08, 497, 574)).toBe(1);
  });

  it('a voice may go into the filter in the middle of a note, and no command takes one out, which would leave the filter with no kind', () => {
    /** the frames in which the first voice goes the wrong way */
    const wrong = (goes: (t: number) => boolean) => {
      const regs = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), rows: every(128, 32) }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]);
      for (let t = 0; t < 768; t++) regs.set([0, 0x30, 0xf0 | (goes(t) ? 1 : 0), 0x1f], t * 25 + 21);
      const { song } = trkImportSid(tune(regs, { once: true })), { mine } = both(song, regs);
      sound(song);
      expect(song.patterns.flatMap(p => p.rows).filter(r => r.cmd === CMD.filter && !(r.arg & 7))).toEqual([]);
      return Array.from({ length: 768 }, (_x, t) => (mine[t * 25 + 23] & 1 && mine[t * 25 + 24] & 0x70 ? 1 : 0)).filter((x, t) => x !== (goes(t) ? 1 : 0)).length;
    };
    expect(wrong(t => t % 192 >= 64)).toBeLessThan(8);
    // (for a part of it only: through it to the note's end where that is right for longer, and else past it all through)
    expect(wrong(t => t % 192 >= 64 && t % 192 < 168)).toBeLessThan(110); expect(wrong(t => t % 192 >= 64 && t % 192 < 88)).toBeLessThan(110);
  });

  it('the cutoffs of a second SID are held against each other as that one has them, also when the first is another model', () => {
    // (a voice of an 8580 whose cutoff falls far down, beside a 6581, which has cutoffs as low as those at nearly one pitch)
    const first = registers([{ sound: chord, rows: low }], [6]), second = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), rows: every(128, 16) }], [6]);
    for (let t = 0; t < 768; t++) { const c = Math.round(0x90 * 2 ** (-Math.min(t % 96, 60) / 17)); second.set([c & 7, c >> 3, 0xf1, 0x1f], t * 25 + 21); }
    const sid = tune(first, { once: true, second, model: 6581 }); sid[0x77] |= 0x80;
    const { song } = trkImportSid(sid), e = new TrkEngine(song), mine = new Uint8Array(768 * 25);
    e.play(); e.tick(); e.tick(); for (let t = 0; t < 768; t++) { e.tick(); mine.set(e.regs[1], t * 25); }
    sound(song);
    expect(inCutoff(mine, second, 8580, 0.2)).toBeGreaterThan(0.95);
  });

  it('a tune whose notes come again while its filter is still on its way goes round to where that has come', () => {
    // (the notes are the same every 32 rows, and a counter in the player lets the memory never say that the tune goes round: a cutoff that falls for 500
    // frames and then stands, and band pass from row 48 on)
    const line = Array.from({ length: 256 }, (_x, r) => (r % 4 ? null : 40 + ((r % 32) * 5) % 17));
    for (const [cutoff, kind] of [[(t: number) => 0x700 * 2 ** (-Math.min(t, 500) / 150), () => 1], [() => 0x400, (t: number) => (t < 288 ? 1 : 2)]]) {
      const regs = registers([{ sound: (_age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 }), rows: line }, { sound: chord, rows: line }, { sound: bass, rows: line }], [6]);
      for (let t = 0; t < 1536; t++) { const c = Math.round(cutoff(t)); regs.set([c & 7, c >> 3, 0xf1, 0x0f | kind(t) << 4], t * 25 + 21); }
      const { song } = trkImportSid(tune(regs, { model: 8580, play: ' inc $fd\n bne count\n inc $fe\ncount:' }), { seconds: 30 }), { mine } = both(song, regs.subarray(0, 1490 * 25));
      sound(song);
      expect(song.loop).toBeGreaterThan(0); expect(song.scenes.reduce((n, x) => n + Math.max(...x.cells.map(c => (c ? song.patterns[c.pattern].rows.length : 0))), 0)).toBeLessThan(200);
      expect(inCutoff(mine, regs, 8580, 0.25, 0, 1490)).toBeGreaterThan(0.97); expect(Array.from({ length: 1490 }, (_x, t) => (mine[t * 25 + 24] ^ regs[t * 25 + 24]) & 0x70).filter(x => x).length).toBeLessThan(10);
    }
  });

  it('it is the same in each round: where the song goes round to is a place from which it is', () => {
    // (a lead through a filter that sweeps by itself, but not in the verse, from which the tune goes round, and with a long last note that leaves it)
    const line = Array.from({ length: 320 }, (_x, r) => (r === 64 ? -1 : (r > 64 && r < 128) || r > 256 || r % 2 ? null : 40 + (r * 5) % 17)), from = 64 * 6;
    const regs = registers([{ sound: (_age, note, left) => ({ note, wave: note < 0 ? 0 : 0x20 | gate(left), ad: note < 0 ? 0 : 0x09, sr: note < 0 ? 0 : 0xa9 }), rows: line }, { sound: chord, rows: every(320, 4) }, { sound: bass, rows: every(320, 4) }], [6]), n = regs.length / 25;
    for (let t = 0; t < n; t++) { const c = Math.round(0x60 * 2 ** (2 + 2 * Math.sin(t / 31.7))); regs.set([c & 7, c >> 3, 0xf0 | (t < 272 * 6 ? 1 : 0), 0x1f], t * 25 + 21); }
    const { song } = trkImportSid(tune(regs, { round: from })), e = new TrkEngine(song), kind = (r: Uint8Array, o: number) => (r[o + 23] & 1 ? (r[o + 24] >> 4) & 7 : -1);
    let wrong = 0;
    sound(song); e.play(); e.tick(); e.tick();
    for (let t = 0; t < 5000; t++) { const at = t < n ? t : from + (t - n) % (n - from); e.tick(); if (at >= 128 * 6 && at < 256 * 6 && kind(e.regs[0], 0) !== kind(regs, at * 25)) wrong++; }
    expect(wrong).toBeLessThan(20);
  });

  /** the notes of the tune that are not heard in the song, of those that start in these frames */
  const lost = (x: { tune: Float32Array; song: Float32Array }, starts: number[]) => starts.filter((t, i) => { const s = (l: Float32Array) => l.slice(t, Math.min(t + 16, starts[i + 1] ?? l.length)).reduce((a, b) => a + b, 0); return s(x.tune) > 0.25 && s(x.song) < s(x.tune) * 0.15; });
  /** noise whose gate is on for `open` frames, `cleared`: the player empties the envelope for so many before each note */
  const hits = (ad: number, sr: number, open: number, cleared: number, line: (number | null)[]) => {
    const hit: Sound = (age, note, left) => ({ note, wave: 0x80 | (age < open && left > 2 ? 1 : 0), ad: left <= cleared ? 0x00 : ad, sr: left <= cleared ? 0x00 : sr });
    const regs = registers([{ sound: hit, rows: line }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
    sound(song);
    return { ...x, song: x.song, lost: lost(x, line.flatMap((n, r) => (n == null ? [] : [r * 6]))).length, used: song.instruments.filter(i => song.patterns.some(p => p.rows.some(r => r.ins && song.instruments[r.ins - 1] === i))) };
  };

  /** notes of one row to five */
  const uneven = Array.from({ length: 128 }, (_x, r) => ([1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1][(r + (r >> 4)) % 16] ? 40 + (r * 5) % 17 : null));

  it('a note whose gate is on for one frame is heard each time, whatever the one before it has left', () => {
    // (its attack comes after the gate, 33 ms late, and only from an envelope that is at nothing; from full level it falls with its release then)
    for (const [ad, sr, cleared, n, off] of [[0x00, 0x08, 2, 1, 0.13], [0x00, 0x04, 0, 1, 0.06], [0x00, 0x08, 0, 2, 0.07], [0x00, 0x08, 2, 4, 0.05], [0x09, 0xa6, 2, 1, 0.12], [0x04, 0x64, 2, 1, 0.05], [0x01, 0x04, 2, 0, 0.09], [0x02, 0x05, 3, 0, 0.1]]) {
      const x = hits(ad, sr, 1, cleared, n ? every(128, n) : uneven);
      expect([ad, sr, cleared, n, x.lost, x.off < off]).toEqual([ad, sr, cleared, n, 0, true]);
    }
  });

  it('a short sound that falls to nothing with its gate on is as loud as in the tune, though the song\'s attacks come at once', () => {
    for (const [ad, sr, open, cleared, n, off] of [[0x03, 0x02, 2, 2, 1, 0.12], [0x03, 0x02, 99, 0, 1, 0.1], [0x01, 0x04, 99, 0, 2, 0.03], [0x01, 0x04, 99, 2, 2, 0.05], [0x03, 0x02, 3, 0, 2, 0.04]]) {
      const x = hits(ad, sr, open, cleared, every(128, n));
      expect([ad, sr, open, cleared, n, x.lost, x.off < off]).toEqual([ad, sr, open, cleared, n, 0, true]);
    }
  });

  /** Notes of one sound, some of them with another envelope: whether the song has them. `open`: the frames of gate, `cleared`: those before the next
   *  note with an envelope of nothing, `each`: every so many is another one, `first`: the waveform of a note's first frame */
  const mixed = ({ most, other, open, cleared, n = 2, each = 4, speed = 6, wave = 0x80, first = wave }: { most: number[]; other: number[]; open: number; cleared: number; n?: number; each?: number; speed?: number; wave?: number; first?: number }) => {
    const line = every(128, n), starts = line.flatMap((x, r) => (x == null ? [] : [r * speed])), others = new Set(starts.filter((_t, i) => i % each === each - 1)), len = n * speed;
    let t = 0;
    const hit: Sound = (age, note, left) => { const [ad, sr] = left <= cleared ? [0, 0] : others.has(t - age) ? other : most; t++; return { note, wave: (age ? wave : first) | (age < open && left > 2 ? 1 : 0), ad, sr }; };
    const regs = registers([{ sound: hit, rows: line }, { sound: chord, rows: low }, { sound: bass, rows: low }], [speed]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs), of = (l: Float32Array, from: number) => l.slice(from, from + len - 2).reduce((a, b) => a + b, 0);
    sound(song);
    return { lost: lost(x, starts).length, wrong: [...others].filter(f => Math.abs(of(x.song, f) / of(x.tune, f) - 1) > 0.25).length, off: x.off };
  };

  it('notes with an envelope of their own are heard too, where their instrument begins another way', () => {
    // (another release, or another decay: a command gives it that after the ways to begin have been tried)
    for (const x of [{ most: [0x00, 0x08], other: [0x00, 0x06], open: 1, cleared: 2 }, { most: [0x00, 0x08], other: [0x00, 0x0a], open: 1, cleared: 2 }, { most: [0x00, 0x04], other: [0x00, 0x08], open: 1, cleared: 0 }, { most: [0x03, 0x02], other: [0x0a, 0x02], open: 99, cleared: 2, n: 4 }]) {
      const { lost, wrong } = mixed(x);
      expect([x, lost, wrong]).toEqual([x, 0, 0]);
    }
    // (one that is held among some that die away at once: the ways are tried with the envelopes that the notes will have)
    expect(mixed({ most: [0x04, 0x00], other: [0x04, 0xf9], open: 2, cleared: 2, speed: 7, wave: 0x10, first: 0x08 }).off).toBeLessThan(0.03);
  });

  it('a command that gives a note its own envelope, or lets one fall silent, stays only where the voice comes nearer by it', () => {
    // (after a release of nothing the next note's attack comes at once, and the note is over sooner)
    expect(mixed({ most: [0x01, 0xa6], other: [0x01, 0x08], open: 1, cleared: 1, speed: 5, wave: 0x20 }).off).toBeLessThan(0.08);
  });

  it('a way to begin that loses a note by chance is taken where the one that is kept loses no fewer', () => {
    expect(mixed({ most: [0x00, 0x04], other: [0x02, 0x04], open: 1, cleared: 2, speed: 4, wave: 0x10, each: 2 }).off).toBeLessThan(0.05);
  });

  it('one that its player puts out by an envelope of nothing, with its gate on, has its own envelope and is silent from there', () => {
    const lead: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: age < 8 ? 0x09 : 0x00, sr: age < 8 ? 0xa9 : 0x00 }), regs = registers([{ sound: lead, rows: low }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
    sound(song);
    expect(x.tune.filter((l, t) => t % 24 < 8 && l > 0.5).length).toBeGreaterThan(180); expect(x.song.filter((l, t) => t % 24 < 8 && l > 0.5).length).toBeGreaterThan(180);
    expect(x.song.filter((l, t) => t % 24 > 11 && l > 0.02).length).toBe(0); expect(x.off).toBeLessThan(0.03);
  });

  /** a voice whose note is put out by `out` after `age` frames, its gate on, and let go two frames before the next one. `only`: of the notes that one is */
  const putOut = (own: [number, number], out: [number, number], age: number, n: number, only = -1) => {
    let t = 0;
    const hit: Sound = (a, note, left) => { const cut = a >= age && (only < 0 || (t - a) / 6 / n === only); t++; return { note, wave: 0x20 | gate(left), ad: cut ? out[0] : own[0], sr: cut ? out[1] : own[1] }; };
    // (the other voices' notes have the rows be six frames)
    const line = every(128, n), at = (k: number, note: number) => Array.from({ length: 128 }, (_x, r) => (r % k ? null : note)), regs = registers([{ sound: hit, rows: line }, { sound: chord, rows: at(3, 48) }, { sound: bass, rows: at(2, 30) }], [6]), { song } = trkImportSid(tune(regs, { once: true })), x = both(song, regs);
    sound(song);
    return { ...x, lost: lost(x, line.flatMap((v, r) => (v == null ? [] : [r * 6]))).length };
  };

  it('one with sustain 0 that is put out while it is heard has its own envelope too, and a tick that is over long before', () => {
    // (most of its frames have the envelope of nothing: with that the note would not be heard at all)
    for (const [ad, sr, age, off] of [[0x0a, 0x00, 3, 0.02], [0x09, 0x0a, 2, 0.02], [0x03, 0x00, 9, 0.02], [0x05, 0x00, 6, 0.02]]) {
      const x = putOut([ad, sr], [0x00, 0x00], age, 4);
      expect([ad, sr, age, x.lost, x.off < off]).toEqual([ad, sr, age, 0, true]);
    }
  });

  it('one that is put out is out at once, also with a long release: not where the SID has come to nothing, and not some frames later', () => {
    // (EF is a release of 24 s, and 02 a decay that is at a third after a frame. Of the others only one note is put out, which
    // has no instrument of its own for that)
    const over = [[0x02, 0xef, 0x02, 0x00, 9, -1], [0x02, 0xef, 0x00, 0x00, 36, 7], [0x02, 0xef, 0x02, 0x00, 37, 7], [0x09, 0xac, 0x00, 0x00, 36, 7]].map(([ad, sr, ad2, sr2, age, only]) => {
      const x = putOut([ad, sr], [ad2, sr2], age, 8, only);
      let n = 0;
      for (let t = 0; t + 48 <= x.tune.length; t += 48) if (only < 0 || t === only * 48) for (let k = age + 1; k < 46; k++) if (x.tune[t + k] < 0.4 && x.song[t + k] > x.tune[t + k] + 0.4) n++;
      return [n, x.lost];
    });
    expect(over.join(" ")).toBe("0,0 0,0 0,0 0,0");
  });

  it('a player that puts its notes out a few frames before the next one is not one that lets the gate go there', () => {
    // (it would be held on to the next note then)
    for (const [ad, sr, ad2, sr2, age, off] of [[0x09, 0xa9, 0x01, 0x0f, 18, 0.04], [0x00, 0xf4, 0x00, 0x00, 20, 0.02]]) {
      const x = putOut([ad, sr], [ad2, sr2], age, 4), late = (l: Float32Array) => l.filter((y, t) => t % 24 > age + 1 && t % 24 < 22 && y > 0.05).length;
      expect([age, late(x.tune), late(x.song), x.off < off]).toEqual([age, 0, 0, true]);
    }
  });

  it('a note that comes while the player puts the one before it out has its own envelope', () => {
    // (the gate goes off and on within the note's first frame. Every other note is a rest: one of nothing itself)
    const line = every(128, 2), hit: Sound = (age, note, left) => { const rest = left <= 2 || line.findIndex(x => x === note) < 0 || which(age) % 2 === 1; return { note, wave: 0x21, ad: rest ? 0x00 : 0x09, sr: rest ? 0x00 : 0xf9 }; };
    let k = -1; const which = (age: number) => { if (!age) k++; return k; };
    const regs = registers([{ sound: hit, rows: line }, { sound: chord, rows: low }, { sound: bass, rows: low }], [6]), n = regs.length / 25;
    for (let r = 0; r < 128; r += 2) regs[r * 6 * 25 + 3] |= 0x80;
    const { song } = trkImportSid(tune(regs, { once: true, play: ' ldy #$03\n lda ($fb),y\n bpl stay\n lda #$20\n sta $d404\nstay:' })), x = both(song, regs);
    sound(song);
    let loud = 0;
    for (let t = 0; t < n; t++) if (Math.floor(t / 12) % 2 === 1 && t % 12 < 10 && x.song[t] > 0.3) loud++;
    expect(loud).toBe(0); expect(x.song.filter((l, t) => Math.floor(t / 12) % 2 === 0 && l > 0.5).length).toBeGreaterThan(230);
  });

  it('a sound with a second attack in it has the envelope that is right after that one too', () => {
    // (a drum that dies away for 8 frames, and in the same row the bass that is held: its envelope is that of most frames)
    const n = 96, at = (x: (age: number) => number) => Uint8Array.from({ length: n }, (_x, t) => x(t % 24)), none = new Uint8Array(n);
    const ctrl = at(a => (a < 8 ? 0x81 : a < 10 ? 0x80 : a < 22 ? 0x41 : 0x40)), ad = at(a => (a < 8 ? 0x07 : a < 10 ? 0xf0 : 0x00)), sr = at(a => (a < 8 ? 0x0f : a < 10 ? 0x03 : 0xef)), on = at(a => (a === 0 || a === 10 ? 1 : 0)), env = trkLevels(ctrl, ad, sr, on);
    const { notes } = trkVoiceNotes({ n, ctrl, ad, sr, on, env, level: env, pitch: new Float32Array(n).fill(48), freq: new Uint16Array(n).fill(0x1000), pulse: new Uint16Array(n), route: none, still: none, out: none }, 0, [0, 24, 48, 72, 96]);
    expect(notes.map(x => [x.from, x.ad, x.sr])).toEqual([0, 24, 48, 72].map(t => [t, 0x00, 0xef]));
  });

  it('a voice that is put out and goes on under one that is synced to it has its pitch followed', () => {
    const lead: Sound = (_age, note, left) => ({ note, wave: 0x22 | gate(left), ad: 0x09, sr: 0xa9 });
    for (const by of [0.25, -0.2]) {
      const under: Sound = (age, note, left) => ({ note, by: by * age, wave: 0x20 | gate(left), ad: age < 8 ? 0x09 : 0x00, sr: age < 8 ? 0xa9 : 0x00 });
      const regs = registers([{ sound: lead, rows: every(128, 16) }, { sound: bass, rows: low }, { sound: under, rows: every(128, 16) }], [6]), { song } = trkImportSid(tune(regs, { once: true })), e = new TrkEngine(song);
      sound(song);
      e.play(); e.tick(); e.tick();
      let off = 0;
      for (let t = 0; t < regs.length / 25; t++) { e.tick(); const is = e.regs[0][14] | (e.regs[0][15] << 8), was = regs[t * 25 + 14] | (regs[t * 25 + 15] << 8); if (regs[t * 25 + 4] & 1 && Math.abs(12 * Math.log2((is || 1) / was)) > 0.5) off++; }
      expect([by, off]).toEqual([by, 0]);
    }
  });

  it('the levels a note is held against are the SID\'s: an attack that is done within a frame, and one that comes when its gate is off again', () => {
    const at = (x: (t: number) => number) => Uint8Array.from({ length: 40 }, (_x, t) => x(t)), level = (open: number, ad: number, sr: number, second = -1) => trkLevels(at(t => (t < open || t === second ? 0x41 : 0x40)), at(() => ad), at(() => sr), at(t => (t === 0 || t === second ? 1 : 0)));
    // (sustain 0 and the quickest decay: gone within the frame, but for a gate of one frame, which falls from full level with its release)
    expect(level(2, 0x00, 0x09)[0]).toBeLessThan(0.1); expect(level(1, 0x00, 0x09)[0]).toBe(1); expect(level(1, 0x00, 0x09)[8]).toBeGreaterThan(0.3);
    // (and none where the envelope is not at nothing yet)
    expect(level(1, 0x00, 0x09, 10)[10]).toBeLessThan(0.1); expect(level(1, 0x00, 0x04, 30)[30]).toBe(1);
    // (an attack of 56 ms is under way in its second frame yet)
    expect(level(20, 0x50, 0xf9)[1]).toBeLessThan(0.99); expect(level(20, 0x50, 0xf9)[4]).toBe(1);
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

  it('the filter has another kind for a frame of each beat where the player has it (as IK+ does)', () => {
    // low pass, and band pass in the second frame of each note, over rows of six frames and then rows of three; the cutoff
    // is opened with it, and the first frame of a note has it as it was closed before
    const kick: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x09, sr: 0xc8 });
    for (const lens of [[6], [3], [4, 3]]) {
      const rows = up(BASS, 12), regs = registers([{ sound: chord, rows: CHORDS }, { sound: kick, rows }], lens), n = regs.length / 25;
      const open = new Set<number>();
      for (let r = 0, t = 1; r < rows.length; t += lens[r++ % lens.length]) if (rows[r] != null) open.add(t);
      for (let t = 0; t < n; t++) { regs[t * 25 + 22] = open.has(t) ? 0x60 : 0x04; regs[t * 25 + 23] = 0xf2; regs[t * 25 + 24] = open.has(t) ? 0x2f : 0x1f; }
      const { song } = trkImportSid(tune(regs));
      sound(song);
      expect([...new Set(song.instruments.flatMap(i => i.steps).filter(s => s.filter).map(s => `${s.frames} ${s.filter}`))], `rows of ${lens}`).toEqual(['1 2']);
      const e = new TrkEngine(song), other: string[] = [];
      e.play(); e.tick(); e.tick();
      for (let t = 0; t < n - 12; t++) { e.tick(); if (t > 2 && (e.regs[0][24] >> 4 !== regs[t * 25 + 24] >> 4 || Math.abs(e.regs[0][22] - regs[t * 25 + 22]) > 8)) other.push(`${t}: ${e.regs[0][24] >> 4} $${e.regs[0][22].toString(16)}`); }
      expect(other, `rows of ${lens}`).toEqual([]);
    }
  });

  it('the filter keeps its kind where only a few of a sound\'s notes have another one in a frame', () => {
    const kick: Sound = (age, note, left) => ({ note, wave: 0x40 | gate(left), ad: 0x09, sr: 0xc8 }), rows = up(BASS, 12);
    const regs = registers([{ sound: chord, rows: CHORDS }, { sound: kick, rows }], [6]), n = regs.length / 25;
    for (let t = 0; t < n; t++) { regs[t * 25 + 22] = 0x60; regs[t * 25 + 23] = 0xf2; regs[t * 25 + 24] = t % 96 === 1 ? 0x2f : 0x1f; }
    const { song } = trkImportSid(tune(regs));
    expect(song.instruments.flatMap(i => i.steps).filter(s => s.filter)).toEqual([]);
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
    // (for two frames: in one the SID has no time for it)
    const swell: Sound = (age, note, left) => (left < 3 ? { note, wave: 0x40, ad: 0xff, sr: 0x00 } : note >= 48 ? { note, wave: 0x40 | (age < 14 ? 1 : 0), ad: 0xa0, sr: age < 6 ? 0x6e : 0x00 } : { note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 });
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

  it('a row has the kind of filter most of its frames have, whatever its resonance does and whichever voice leads the filter, and the others are in the steps', () => {
    const lead: Sound = (age, note, left) => ({ note, wave: 0x10 | gate(left), ad: 0x09, sr: 0xa9 }), pad: Sound = (age, note, left) => ({ note, wave: 0x20 | gate(left), ad: 0x09, sr: 0xa9 });
    const rows = Array.from({ length: 64 }, (_x, r) => (r % 4 ? null : 48 + [0, 3, 7, 5][(r >> 2) % 4])), pads = Array.from({ length: 64 }, (_x, r) => (r % 16 ? null : 36));
    // in each 8th row three frames of six are band and low pass, with three resonances
    const kinds = [4, 3, 3, 3, 4, 3], res = [15, 15, 8, 12, 15, 4];
    const regs = registers([{ sound: pad, rows: pads }, { sound: bass, rows: BASS.slice(0, 64) }, { sound: lead, rows }], [6]), n = regs.length / 25, odd = (t: number) => ((t / 6) | 0) % 8 === 4;
    for (let t = 0; t < n; t++) { regs[t * 25 + 22] = 0x40; regs[t * 25 + 23] = ((odd(t) ? res[t % 6] : 8) << 4) | 5; regs[t * 25 + 24] = ((odd(t) ? kinds[t % 6] : 1) << 4) | 15; }
    const { song } = trkImportSid(tune(regs));
    sound(song);
    const kindsOf = (s: TrkSong): number[] => {
      const e = new TrkEngine(s), out: number[] = [];
      e.play(); e.tick(); e.tick();
      for (let t = 0; t < n - 12; t++) { e.tick(); out.push(e.regs[0][24] >> 4); }
      return out;
    };
    const rowsOnly = { ...song, instruments: song.instruments.map(i => ({ ...i, steps: i.steps.map(({ filter: _filter, ...s }) => s) })) };
    const rowKind = (t: number) => (odd(t) ? 3 : 1), theirs = (t: number) => (odd(t) ? kinds[t % 6] : 1);
    expect(kindsOf(rowsOnly).flatMap((k, t) => (k === rowKind(t) ? [] : [t]))).toEqual([]);
    // (a sound whose other notes have low pass in that frame keeps to the row's)
    const all = kindsOf(song);
    expect(all.flatMap((k, t) => (k === rowKind(t) || k === theirs(t) ? [] : [t]))).toEqual([]);
    expect(all.filter((k, t) => k !== theirs(t)).length).toBeLessThan(all.filter((_k, t) => rowKind(t) !== theirs(t)).length);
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

  it('takes rows of which every fourth is a frame longer or shorter: a tempo of 5.25 frames, say', () => {
    for (const lens of [[5, 5, 5, 6], [6, 5, 6, 6], [4, 4, 5, 4], [7, 6, 7, 7]]) {
      const { song, report } = trkImportSid(tune(registers(BAND, lens)));
      sound(song);
      expect(played(song, 0).slice(0, 128)).toEqual(BASS); expect(report.exactness).toBeGreaterThan(0.95);
      expect(song.patterns.flatMap(p => p.rows).filter(r => r.cmd === CMD.late)).toHaveLength(0);
    }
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
