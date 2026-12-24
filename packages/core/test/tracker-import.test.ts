/* A .sid as a SidTracker song (tracker/import-sid.ts): the tunes are made here. A small player writes the 25 registers
 * of each frame from a table and goes round, so what was played is known to the frame, and the song made of it is
 * looked at and played by the tracker's own engine. */
import { describe, expect, it } from 'vitest';
import { assemble, makePsid } from '../src';
import { TrkEngine } from '../src/tracker/engine';
import { trkImportSid, trkRecordSid, trkSidHeader } from '../src/tracker/import-sid';
import { NOTE_OFF, readSong, songText, tidySong, trkFrequencies, type TrkSong } from '../src/tracker/song';

const FREQ = trkFrequencies('pal');
/** what a note sounds like (a note under 0: frequency 0): its registers `age` frames after its start; `left` frames until the next one starts */
type Sound = (age: number, note: number, left: number) => { note: number; wave: number; ad: number; sr: number; pulse?: number };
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
        const s = p.sound(t - x.t, x.n, next - t), f = s.note < 0 ? 0 : FREQ[s.note], pw = s.pulse ?? 0x800;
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
    // (each note has registers of a random number's: thousands of instruments, of which a song has 63)
    let seed = 7;
    const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }, now = new Uint8Array(25), regs = new Uint8Array(1900 * 25);
    for (let t = 0; t < 1900; t++) {
      for (let r = 0; r < 24; r++) now[r] = random(256);
      for (const r of [4, 11, 18]) now[r] = t % 4 === 3 ? 0x40 : (0x10 << random(4)) | 1;
      now[24] = 0x0f; regs.set(now, t * 25);
    }
    const { song, report } = trkImportSid(tune(regs));
    sound(song);
    expect(song.instruments.length).toBeLessThanOrEqual(63);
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
