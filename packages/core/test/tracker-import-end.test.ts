// Where a .sid that is listened to is over or goes round (spec 10.10), so that nobody has to say how long to listen. The
// user: "jag vill användaren skall slippa välja tidsperiod. Det ska vara mindre att tänka på för användaren." First the
// module by itself, with recordings that are made up frame by frame, and then whole tunes whose memory never is as it was.
import { describe, expect, it } from 'vitest';
import { assemble, makePsid } from '../src';
import { trkHeardEnough, trkTuneEnd } from '../src/tracker/import-end';
import { trkImportSid, trkRecordSid, type TrkRecording } from '../src/tracker/import-sid';
import { trkFits } from '../src/tracker/player-6510';
import { trkFrequencies } from '../src/tracker/song';

const FREQ = trkFrequencies('pal'), RATE = 50, sec = (s: number) => Math.round(s * RATE);

/** what a voice has in a frame: a note from 0 (`by` semitones beside it), its waveform, whether the note starts there, and how loud it is */
interface Now { note: number; by?: number; wave?: number; starts?: boolean; level?: number; ad?: number }
/** A recording of so many frames: what each voice has in each of them, null: nothing. */
function recording(frames: number, voices: ((t: number) => Now | null)[], more: Partial<TrkRecording> = {}, filter?: (t: number) => number): TrkRecording {
  const regs = new Uint8Array(frames * 25), gates = new Uint8Array(frames * 3), levels = new Uint8Array(frames * 3);
  for (let t = 0; t < frames; t++) {
    regs[t * 25 + 24] = 0x1f;
    if (filter) { regs[t * 25 + 22] = filter(t); regs[t * 25 + 23] = 0x01; }
    voices.forEach((f, v) => {
      const x = f(t); if (!x) return;
      const hz = Math.round(FREQ[x.note] * 2 ** ((x.by ?? 0) / 12)), i = t * 25 + v * 7;
      regs.set([hz & 255, hz >> 8, 0, 8, (x.wave ?? 0x40) | 1, x.ad ?? 0x09, 0xa4], i);
      gates[t * 3 + v] = x.starts ? 1 : 0; levels[t * 3 + v] = x.level ?? 200;
    });
  }
  return {
    frames, rate: RATE, callsPerFrame: 1, clock: 'pal', hz: 985_248, sids: [{ address: 0xd400, model: 8580 }], regs: [regs], gates: [gates], rises: [gates.slice()], levels: [levels],
    volumeWrites: 1, loop: null, stop: null, song: 1, songs: 1, title: '', author: '', released: '', ...more,
  };
}
/** numbers from 0 to 1, the same each time */
const dice = (seed: number) => () => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) / 0x1000000; };
/** a melody by chance: a note for each `step` frames */
const melody = (n: number, seed: number, low = 30): number[] => { const d = dice(seed); return Array.from({ length: n }, () => low + Math.floor(d() * 30)); };
/** the notes of a list, one for each `step` frames, and then `to` from the note `from` on again */
const plays = (notes: number[], step: number, round = notes.length, from = 0) => (t: number): Now => { const i = Math.floor(t / step), k = i < from ? i : from + (i - from) % round; return { note: notes[k], starts: t % step === 0 }; };

describe('where a tune goes round, heard in what starts', () => {
  const A = melody(50, 1), B = melody(50, 2), low = melody(25, 3, 20);
  /** the round is of so many frames, and begins with the note at `from`: after the one before that */
  const goesRound = (rec: TrkRecording, frames: number, from = 0) => {
    const { round } = trkTuneEnd(rec);
    expect(round).not.toBeNull();
    expect(round!.to - round!.from).toBe(frames);
    expect(round!.from).toBeLessThanOrEqual(from + 1); expect(round!.from).toBeGreaterThan(from - 10);
  };

  it('is where all is the same again to the end: after a part that comes once, and not before', () => {
    // (20 seconds a round, of 100 notes)
    const tune = [...A, ...B];
    expect(trkTuneEnd(recording(sec(50), [plays(tune, 10)]))).toEqual({ over: null, held: false, round: { from: 0, to: sec(20) } });
    const intro = [...melody(30, 4), ...tune];
    goesRound(recording(sec(60), [plays(intro, 10, 100, 30)]), sec(20), sec(6));
  });

  it('is not at a part that is played twice: A A B goes round after B', () => {
    const tune = [...A, ...A, ...B], is = (s: number) => trkTuneEnd(recording(sec(s), [plays(tune, 10)])).round;
    expect(is(60)).toEqual({ from: 0, to: sec(30) });
    // (the second A has come by itself, and B after it: nothing is the same again yet)
    expect(is(30)).toBeNull();
    // (and A A again is not enough to know that B comes)
    expect(is(40)).toBeNull();
  });

  it('is the round of the voice that takes the longest, also when nothing starts in it', () => {
    // (two voices go round after ten seconds, and the third after thirty: it goes from note to note with its gate on)
    const long = melody(30, 5), third = (t: number): Now => ({ note: long[Math.floor(t / 50) % 30], starts: t === 0 });
    goesRound(recording(sec(100), [plays(A, 10), plays(low, 20), third]), sec(30));
  });

  it('has a start in a hundred that is another, and not one in ten', () => {
    const tune = [...A, ...B], odd = (every: number) => (t: number): Now => { const x = plays(tune, 10)(t), i = Math.floor(t / 10); return i % every === every - 1 ? { ...x, note: x.note + 5 } : x; };
    expect(trkTuneEnd(recording(sec(100), [plays(tune, 10), odd(171)])).round).toMatchObject({ to: sec(20) });
    expect(trkTuneEnd(recording(sec(45), [plays(tune, 10), odd(7)])).round).toBeNull();
  });

  it('goes by the filter and the envelopes where they are the same again, and by the notes alone where they never are', () => {
    // (the notes come again each ten seconds, and the filter each forty)
    const sweep = (round: number) => (t: number) => Math.round(Math.abs(((t % round) / round) * 2 - 1) * 200);
    expect(trkTuneEnd(recording(sec(100), [plays(A, 10)], {}, sweep(sec(40)))).round).toEqual({ from: 0, to: sec(40) });
    expect(trkTuneEnd(recording(sec(100), [plays(A, 10)], {}, sweep(sec(333)))).round).toEqual({ from: 0, to: sec(10) });
    const other = (t: number): Now => ({ ...plays(A, 10)(t), ad: Math.floor(t / sec(10)) % 2 ? 0x09 : 0x0c });
    expect(trkTuneEnd(recording(sec(100), [other])).round).toEqual({ from: 0, to: sec(20) });
  });

  it('is heard where the notes come a frame early or late, or some are left to chance', () => {
    const tune = [...A, ...B, ...melody(50, 6)], d = dice(7), late = Array.from({ length: 2000 }, (_x, i) => (i && d() < 0.5 ? 1 : 0)), other = Array.from({ length: 2000 }, () => d() < 0.03);
    const loose = (chance: boolean) => (t: number): Now => { let i = Math.floor(t / 10); if (t < i * 10 + late[i]) i--; return { note: tune[i % 150] + (chance && other[i] ? 7 : 0), starts: t === i * 10 + late[i] }; };
    for (const chance of [false, true]) {
      const { round } = trkTuneEnd(recording(sec(150), [loose(chance), plays(low, 30)]));
      expect(round, String(chance)).not.toBeNull();
      expect(Math.abs(round!.to - round!.from - sec(30))).toBeLessThanOrEqual(1);
      expect(round!.from).toBeLessThan(sec(4));
    }
  });

  it('is there though an attack comes by chance, or an arpeggio goes on over the notes', () => {
    const d = dice(8), heard = Array.from({ length: 1000 }, () => d() < 0.5), chance = (t: number): Now => ({ ...plays(A, 10)(t), level: heard[Math.floor(t / 10)] ? 200 : 0 });
    expect(trkTuneEnd(recording(sec(60), [plays(A, 10), chance])).round).toEqual({ from: 0, to: sec(10) });
    // (three steps of two frames, which ten seconds are no whole number of: only the note's first frame is as it was)
    const chord = (t: number): Now => ({ ...plays(low, 20)(t), by: t % 20 ? [0, 4, 7][Math.floor(t / 2) % 3] : 0 });
    expect(trkTuneEnd(recording(sec(60), [plays(A, 10), chord])).round).toEqual({ from: 0, to: sec(10) });
  });

  it('is there when no note starts, for the gates are on all along: a pitch that stays is a note then', () => {
    const tune = melody(40, 15);
    goesRound(recording(sec(60), [t => ({ ...plays(tune, 20)(t), starts: t === 0 })]), sec(16));
    // (what slides all along has no notes)
    expect(trkTuneEnd(recording(sec(60), [t => ({ note: 30, by: 12 * Math.sin(t / 40), starts: t === 0 })])).round).toBeNull();
  });

  it('is nowhere in a tune that only goes on', () => {
    expect(trkTuneEnd(recording(sec(200), [plays(melody(2000, 9), 10), plays(melody(2000, 10), 10)]))).toEqual({ over: null, held: false, round: null });
  });
});

describe('where a tune is over', () => {
  const tune = melody(100, 11), once = (after: (t: number) => Now | null) => (t: number) => (t < sec(20) ? plays(tune, 10)(t) : after(t));

  it('is where nothing more is heard', () => {
    expect(trkTuneEnd(recording(sec(60), [once(() => null)]))).toEqual({ over: sec(20), held: false, round: null });
    // (a rest of twenty seconds is not the end)
    expect(trkTuneEnd(recording(sec(40), [once(() => null)])).over).toBeNull();
  });

  it('is some seconds into a sound that is held for good, whatever its vibrato does', () => {
    const last = (t: number): Now => ({ note: 40, by: 0.3 * Math.sin(t / 5), starts: t === sec(20) });
    expect(trkTuneEnd(recording(sec(60), [once(last)]))).toEqual({ over: sec(24), held: true, round: null });
    // (the memory is as it was, for the player only waits: what goes round is that sound)
    expect(trkTuneEnd(recording(sec(30), [once(last)], { loop: { from: sec(25), to: sec(25) + 1 } }))).toEqual({ over: sec(24), held: true, round: null });
  });

  it('is nowhere where the memory says that it goes round, or what sounds has done so all along', () => {
    expect(trkTuneEnd(recording(sec(21), [plays(tune, 10)], { loop: { from: 0, to: sec(20) } }))).toEqual({ over: null, held: false, round: null });
    expect(trkTuneEnd(recording(sec(21), [t => ({ note: 20, starts: t === 0 })], { loop: { from: 1, to: sec(20) } }))).toEqual({ over: null, held: false, round: null });
  });
});

describe('a tune that takes long to listen to has been heard for long enough', () => {
  const tune = melody(100, 12);
  it('when it was heard again for two minutes, or nothing new came for one', () => {
    const on = (s: number) => trkHeardEnough(recording(sec(s), [plays(tune, 10)]));
    expect([60, 90, 120].map(on)).toEqual([false, false, false]);
    expect(on(150)).toBe(true);
    const over = (s: number) => trkHeardEnough(recording(sec(s), [t => (t < sec(20) ? plays(tune, 10)(t) : null)]));
    expect([60, 90].map(over)).toEqual([false, true]);
    expect(trkHeardEnough(recording(sec(300), [plays(melody(1500, 13), 10)]))).toBe(false);
  });
});

/** A player whose memory never is as it was: a counter of 24 bits runs beside the notes. Each note is a row of six frames,
 *  from a table of `notes` (0: let go, 255: the end, where `end` says what it does). `own`: it starts an interrupt of its own. */
function counting(notes: number[], o: { end?: string; note?: string; own?: boolean } = {}): Uint8Array {
  const r = assemble({ 'a.asm': `* = $1000
init:   lda #$0f
        sta $d418
        lda #$09
        sta $d405
        lda #$a6
        sta $d406
        lda #0
        sta wait
        sta at
${o.own ? `        sei
        lda #$7f
        sta $dc0d
        lda #<irq
        sta $0314
        lda #>irq
        sta $0315
        lda #$1b
        sta $d011
        lda #$60
        sta $d012
        lda #1
        sta $d01a
        cli` : ''}
        rts
irq:    lda #1
        sta $d019
        jsr play
        jmp $ea81
play:   inc count
        bne same
        inc count + 1
        bne same
        inc count + 2
same:   lda wait
        beq next
        dec wait
        cmp #2
        bne out
        lda #$20
        sta $d404
out:    rts
next:   lda #5
        sta wait
${o.note ?? `        ldx at
        lda table,x
        cmp #$ff
        bne on
${o.end ?? `        ldx #0
        stx at
        lda table`}
on:     inc at
        tax`}
        lda lows,x
        sta $d400
        lda highs,x
        sta $d401
        lda #$21
        sta $d404
        rts
wait:   .byte 0
at:     .byte 0
count:  .byte 0, 0, 0
seed:   .byte $5a, $c3
lows:   .byte ${[...FREQ].slice(0, 96).map(f => f & 255).join(', ')}
highs:  .byte ${[...FREQ].slice(0, 96).map(f => f >> 8).join(', ')}
table:  .byte ${[...notes, 255].join(', ')}
last:` }, 'a.asm');
  if (r.errors.length) throw new Error(r.errors.map(e => e.msg).join('; '));
  const at = (n: string) => Number(r.symbols.get(n));
  return makePsid(r.mem.slice(0x1000, at('last')), 0x1000, 0x1000, o.own ? 0 : at('play'), 'A tune that counts', !!o.own);
}

describe('a .sid is listened to for as long as it takes', () => {
  // (100 notes of six frames: twelve seconds)
  const notes = melody(100, 14);

  it('until it goes round, though its memory never says so', () => {
    const sid = counting(notes), { song, report } = trkImportSid(sid);
    expect(trkRecordSid(sid, { seconds: 60 }).loop).toBeNull();
    expect(report.until).toBe('round');
    expect(report.loopedAt).toBe(600);
    expect(report.seconds).toBeCloseTo(12, 0);
    expect(song.loop).toBe(0);
    expect(report.exactness).toBeGreaterThan(0.98);
    expect(report.notes).toContain('Where the tune goes round was judged from its notes.');
  });

  it('until it is over: silent, or with a sound that its player holds for good', () => {
    // (the end is read again and again: nothing more is written)
    const silent = trkImportSid(counting(notes, { end: '        lda #$20\n        sta $d404\n        rts' }));
    expect(silent.report.until).toBe('end');
    expect(silent.song.loop).toBe(-1);
    expect(silent.report.seconds).toBeGreaterThan(11.9); expect(silent.report.seconds).toBeLessThan(13);
    const held = trkImportSid(counting(notes, { end: '        lda #$21\n        sta $d404\n        rts', note: undefined }));
    expect(held.report.until).toBe('end');
    expect(held.song.loop).toBe(-1);
    expect(held.report.seconds).toBeLessThan(18);
  });

  it('until it has been heard again for two minutes when it has an interrupt of its own, which takes long to run', () => {
    let asked = 0;
    const rec = trkRecordSid(counting(notes, { own: true }), { enough: h => { asked++; return trkHeardEnough(h); } });
    expect(rec.frames / rec.rate).toBeGreaterThan(130); expect(rec.frames / rec.rate).toBeLessThan(155);
    expect(asked).toBeGreaterThan(1);
    expect(trkTuneEnd(rec).round).toMatchObject({ to: expect.any(Number) });
  });

  /** the notes come from a shift register of 16 bits, and never the same way again */
  const CHANCE = `        lda seed
        asl
        rol seed + 1
        bcc no
        eor #$2d
no:     sta seed
        and #$1f
        clc
        adc #$20
        tax`;
  it('or for as long as it is let, when it only goes on, and the song says so', () => {
    const { song, report } = trkImportSid(counting([], { note: CHANCE }), { seconds: 40 });
    expect(report.until).toBe('time');
    expect(song.loop).toBe(-1);
    expect(report.seconds).toBeCloseTo(40, 0);
    expect(report.notes).toContain('The tune still played after 0:40 and had not gone round: the song ends there.');
  });

  it('and no more of such a tune is written than a C64 has room for', () => {
    // (three voices with a new note and another instrument each second frame, all by chance)
    const all = `        lda #1
        sta wait
        ldy #14
each:   jsr chance
        and #$3f
        clc
        adc #$10
        tax
        lda lows,x
        sta $d400,y
        lda highs,x
        sta $d401,y
        lda #$a6
        sta $d406,y
        jsr chance
        and #$0f
        sta $d405,y
        lda #$20
        sta $d404,y
        lda #$21
        sta $d404,y
        tya
        sec
        sbc #7
        tay
        bpl each
        rts
chance: lda seed
        asl
        rol seed + 1
        bcc no
        eor #$2d
no:     sta seed
        eor seed + 1
        rts`;
    const { song, report } = trkImportSid(counting([], { note: all }), { seconds: 360 });
    expect(report.until).toBe('time');
    expect(song.loop).toBe(-1);
    expect(report.seconds).toBeCloseTo(300, 0);
    expect(report.notes).toContain('The song ends after 5:00: a C64 has no room for all of the tune.');
    expect(trkFits(song)).toBe(true);
  });
});
