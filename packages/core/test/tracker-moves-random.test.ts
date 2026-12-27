/* What is recorded in SidTracker, played again (spec 10.10): songs of any notes, half of them with movements already, a hand
 * on the keys and one on the wheels, the knobs and the filter, in any order. It is written in the song while that plays, as
 * the app does it, and the song played afterwards with nobody there leaves what was heard. */
import { describe, expect, it } from 'vitest';
import { newInstrument, newPattern, newSong, NOT_TURNED, NOTE_OFF, ROW_PARTS, rowOf, tidySong, TRK_MOVE_KINDS, TrkEngine, trkFrequencies, TrkMoveRecorder, trkSetRow, trkTidyMoves, trkWriteMove, type TrkMoved, type TrkMoveKind, type TrkSong } from '../src/tracker';
import { randomMoves } from './tracker-random';

const F = trkFrequencies('pal'), semitones = (f: number): number => 12 * Math.log2((f || 1) / F[0]), ROW = 6;
const STAYS: ReadonlySet<TrkMoveKind> = new Set<TrkMoveKind>(['pulse', 'filter']);
/** how far the pitch (in semitones), the pulse width and the cutoff can be from what was heard, and nobody hears it */
const BESIDE = { pitch: 0.13, width: 50, cutoff: 27 };
const freqOf = (r: Uint8Array, v: number) => r[v * 7] | (r[v * 7 + 1] << 8), widthOf = (r: Uint8Array, v: number) => r[v * 7 + 2] | (r[v * 7 + 3] << 8), cutoffOf = (r: Uint8Array) => (r[0x16] << 3) | r[0x15], gate = (r: Uint8Array, v: number) => r[v * 7 + 4] & 1;

function randomSong(rnd: () => number, r: (n: number) => number): TrkSong {
  const rows = [16, 32, 64][r(3)], own = !r(2), sr = [0xf0, 0xf4, 0x80][r(3)];
  const patterns = [0, 1, 2].map(() => {
    const p = newPattern(rows), moves = own ? trkTidyMoves(randomMoves(rnd, rows, TRK_MOVE_KINDS.filter(() => rnd() < 0.3)), rows) : undefined;
    for (let k = 0; k < rows; k++) if (!r(6)) p.rows[k] = rowOf(['C-4 01 ...', 'E-4 01 ...', '=== .. ...', 'G-3 01 ...'][r(4)]);
    return moves ? { ...p, moves } : p;
  });
  const instrument = { ...newInstrument(), ad: 0, sr, restart: 'legato' as const, test: false, steps: [{ frames: 1, wave: 0x41, pitch: 0, abs: false }], pulse: { points: [{ t: 0, v: 0x800 }], loop: -1 } };
  return tidySong({ ...newSong(), speed: [ROW, ROW], loop: -1, instruments: [instrument], patterns, scenes: [{ name: '', rows, cells: [0, 1, 2, -1].map(pattern => (pattern < 0 ? null : { pattern, transpose: 0 })) }] });
}

describe('what is recorded with keys, wheels, knobs and the filter, in any order', () => {
  it('is heard again as it was', () => {
    let notes = 0, written = 0;
    for (let seed = 1; seed <= 80; seed++) {
      let a = seed * 7919;
      const rnd = () => { a = (a * 16807 + 11) % 2147483647; return a / 2147483647; }, r = (n: number) => Math.floor(rnd() * n);
      let song = randomSong(rnd, r), key = 0, down = -9, wheel = 0, speed = 0, t = { ...NOT_TURNED, who: r(8) };
      const ch = r(3), e = new TrkEngine(song), rec = new TrkMoveRecorder(), heard: Uint8Array[] = [], put = (s: TrkSong) => { song = s; e.setSong(s); };
      const write = (all: readonly TrkMoved[]) => { written += all.length; put(all.reduce((s, m) => trkWriteMove(s, m.pattern, m.kind, m.from, m.to, m.move), song)); };
      e.play(); e.turning = []; e.filterTo = ch;
      for (let f = 0; f < 1 + song.scenes[0].rows * ROW; f++) {
        // A key goes down or up as a row begins (two frames before the first one the song is played from), and is written there.
        // What the pattern has while one is held is gone
        const row = (f - 2) / ROW, begins = f >= 2 && Number.isInteger(row), place = begins ? e.place(ch) : null, set = (note: number, ins = 0) => put(trkSetRow(song, place!.pattern, row, { note, ins, cmd: 0, arg: 0 }));
        if (place && !r(3)) {
          if (!key || r(2)) { key = 30 + r(30); down = f; notes++; rec.note(ch, place.pattern, row * ROW_PARTS, 0); e.noteOn(ch, key, 1); set(key, 1); } else { e.noteOff(ch, key); key = 0; set(NOTE_OFF); }
        } else if (place && key && song.patterns[place.pattern].rows[row].note) set(0);
        // The wheel goes up, down and back, a knob is put anywhere, and the filter is taken, moved and let go of. (Not just after a
        // key: what is turned then is written from the note's row on, where it was not yet turned)
        if (f - down >= 4 && f >= 3) {
          if (!r(40)) speed = (rnd() - 0.5) * 0.4;
          if (!r(60)) speed = wheel = 0;
          wheel = Math.max(-2, Math.min(2, wheel + speed)); t = { ...t, bend: wheel, ...(r(50) ? {} : { pulse: r(2) ? 0 : r(1500) - 700 }) };
        }
        e.knobs = t;
        if (f > 2 && !r(80)) e.sweep = r(2) ? null : { cutoff: r(2048), resonance: r(16), mode: 1, voices: 7 }; else if (e.sweep && !r(3)) e.sweep = { ...e.sweep, cutoff: Math.max(0, Math.min(2047, e.sweep.cutoff + r(41) - 20)) };
        e.tick(); heard.push(e.regs[0].slice());
        for (const k of rec.frame(e.turning!.splice(0).filter(x => x.pattern >= 0), e.inHand(), STAYS)) { e.letGoOf(k); if (k !== 'filter') t = { ...t, [k]: 0 }; }
        if (f % 5 === 4) write(rec.take());
      }
      write(rec.take(true));

      const again = new TrkEngine(song);
      again.play();
      heard.forEach((was, f) => {
        again.tick();
        const now = again.regs[0], at = `song ${seed}, frame ${f}`;
        if (f < 2) return;
        for (let v = 0; v < 3; v++) {
          if (!gate(was, v) && !gate(now, v)) continue;
          expect(Math.abs(semitones(freqOf(was, v)) - semitones(freqOf(now, v))), `the pitch of voice ${v + 1}, ${at}`).toBeLessThan(BESIDE.pitch);
          expect(Math.abs(widthOf(was, v) - widthOf(now, v)), `the pulse width of voice ${v + 1}, ${at}`).toBeLessThanOrEqual(BESIDE.width);
        }
        if ((was[0x17] & 7) && (was[0x18] & 0x70)) { expect(now[0x17] & 7, `the voices of the filter, ${at}`).toBe(was[0x17] & 7); expect(Math.abs(cutoffOf(was) - cutoffOf(now)), `the cutoff, ${at}`).toBeLessThanOrEqual(BESIDE.cutoff); }
      });
    }
    // (enough was done to say anything)
    expect(notes).toBeGreaterThan(300); expect(written).toBeGreaterThan(2000);
  }, 60_000);
});
