/* What an effect looks like in SidTracker's piano roll (src/lib/tracker-fx.ts): its sign, its value in a few letters, a
 * step of it, and the way a pitch takes over the lines of the keys. */
import { describe, expect, it } from 'vitest';
import { CMD, newInstrument, newPattern, newSong, noteOf, rowOf, TRK_COMMANDS, trkFrequencies, trkHeard, trkNoteAt, trkShared, type TrkHeard, type TrkSong } from '@mimir/core';
import { bendWays, cameTo, clearOf, FX_UP, fxLines, fxReach, fxShort, fxSign, fxStep, inRegister, pitchAt, sayBy, sayPitch, swingWay } from '../src/lib/tracker-fx';
import { CMD_PARTS, cmdDefault } from '../src/lib/tracker-typing';

const ALL = TRK_COMMANDS.map(c => c.cmd), FREQ = trkFrequencies('pal');
const at = (note: string): number => noteOf(note)!, f = (note: string): number => FREQ[at(note) - 1];
/** the first voice's notes as they are heard, of rows written as in the pattern */
function heard(rows: Record<number, string>, n = 16): TrkHeard[] {
  const p = newPattern(n);
  for (const [i, t] of Object.entries(rows)) p.rows[+i] = rowOf(t);
  const s: TrkSong = { ...newSong(), instruments: [newInstrument('One')], patterns: [p], scenes: [{ name: '', rows: n, cells: [{ pattern: 0, transpose: 0 }, null, null, null] }], loop: -1 };
  return trkHeard(s, 0)[0];
}
const numbers = (d = ''): number[] => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('the signs', () => {
  it('are of their own for each command', () => {
    const s = newSong(), all = ALL.map(c => JSON.stringify(fxSign(c, cmdDefault(c, s))));
    expect(new Set(all).size).toBe(ALL.length); expect(ALL).toHaveLength(14);
  });
  it('are drawn from the value, whatever that is, and inside their square', () => {
    for (const c of ALL) for (let arg = 0; arg < 256; arg++) {
      const { line, fill, faint } = fxSign(c, arg), d = `${line ?? ''}${fill ?? ''}${faint ?? ''}`;
      expect(d, `${c} ${arg}`).not.toMatch(/NaN|Infinity|undefined/); expect(line || fill || faint).toBeTruthy();
      // (the big letters say places; the small ones are steps from the place before)
      for (const m of `${line ?? ''} ${fill ?? ''} ${faint ?? ''}`.matchAll(/([MLHVC])([^a-zA-Z]*)/g)) for (const v of numbers(m[2])) { expect(v, `${c} ${arg} ${d}`).toBeGreaterThanOrEqual(0.5); expect(v, `${c} ${arg} ${d}`).toBeLessThanOrEqual(15.5); }
    }
  });
  it('show how much there is of what they stand for', () => {
    const top = (arg: number) => Math.min(...[...fxSign(CMD.volume, arg).fill!.matchAll(/V([\d.]+)/g)].map(m => +m[1]));
    expect(fxSign(CMD.volume, 0).fill).toBeUndefined(); expect(top(15)).toBeLessThan(top(8)); expect(top(8)).toBeLessThan(top(1));
    expect(fxSign(CMD.glide, 0)).not.toEqual(fxSign(CMD.glide, 9)); expect(fxSign(CMD.wave, 0x11)).not.toEqual(fxSign(CMD.wave, 0x21)); expect(fxSign(CMD.pulse, 0x20)).not.toEqual(fxSign(CMD.pulse, 0x80));
    expect(fxSign(CMD.filter, 0xf1)).not.toEqual(fxSign(CMD.filter, 0xf4)); expect(fxSign(CMD.vibrato, 0x24)).not.toEqual(fxSign(CMD.vibrato, 0x84));
  });
});

describe('the values', () => {
  it('are said in a few letters, where the sign does not tell them', () => {
    const s = newSong(), say = (c: number, arg: number) => fxShort(c, arg, s);
    expect(say(CMD.pulse, 0x80)).toBe('50 %'); expect(say(CMD.filter, 0xf5)).toBe('low+high'); expect(say(CMD.filter, 0x30)).toBe('past'); expect(say(CMD.wave, 0x41)).toBe('pulse'); expect(say(CMD.wave, 0x15)).toBe('tri+ring'); expect(say(CMD.wave, 0)).toBe('silent');
    expect(say(CMD.volume, 0xff)).toBe('15'); expect(say(CMD.speed, 6)).toBe('125 bpm'); expect(say(CMD.late, 3)).toBe('+3'); expect(say(CMD.cut, 3)).toBe('3'); expect(say(CMD.cutoff, 0x40)).toMatch(/Hz$/); expect(say(CMD.vibrato, 0x34)).toBe('');
    for (const c of ALL) for (let arg = 0; arg < 256; arg++) expect(say(c, arg).length).toBeLessThanOrEqual('tri+saw+pulse+noise+ring+sync'.length);
  });
  it('a pitch, and how far it is to another', () => {
    expect([2, -3, 0.04, -0.5, 1.26].map(sayBy)).toEqual(['+2', '−3', '0', '−0.5', '+1.3']);
    expect(sayPitch(49)).toBe('C4'); expect(sayPitch(49.3)).toBe('C4 +30'); expect(sayPitch(48.6)).toBe('C4 −40'); expect(sayPitch(-4)).toBe('C0'); expect(sayPitch(400)).toBe('B7');
  });
  it('go up and down by steps, and stay what the command can have', () => {
    expect(Object.keys(FX_UP).map(Number).sort((a, b) => a - b)).toEqual([...ALL].sort((a, b) => a - b));
    for (const c of ALL) {
      expect(fxReach(c)).toBeGreaterThan(0);
      for (let arg = 0; arg < 256; arg++) for (const by of [-300, -1, 1, 300]) for (const big of [false, true]) {
        const v = fxStep(c, arg, by, big);
        expect(Number.isInteger(v) && v >= 0 && v < 256, `${c} ${arg} ${by} ${v}`).toBe(true);
        // (a cut can be later than the slider at the foot goes)
        for (const p of CMD_PARTS[c]) if (!p.bits) { const x = p.get(v); expect(x, `${c} ${arg} ${by}: ${p.label}`).toBeGreaterThanOrEqual(p.min); expect(x).toBeLessThanOrEqual(c === CMD.cut ? 255 : p.max); }
      }
    }
  });
  it('a step up is more of what is said', () => {
    expect(fxStep(CMD.volume, 8, 1)).toBe(9); expect(fxStep(CMD.volume, 15, 1)).toBe(15); expect(fxStep(CMD.speed, 6, 1)).toBe(5); expect(fxStep(CMD.speed, 3, 1)).toBe(3); expect(fxStep(CMD.pulse, 100, 1, true)).toBe(108);
    expect(fxStep(CMD.sr, 0x84, 1)).toBe(0x94); expect(fxStep(CMD.vibrato, 0x34, 1)).toBe(0x35); expect(fxStep(CMD.vibrato, 0x00, 1)).toBe(0x31); expect(fxStep(CMD.wave, 0x11, 1)).toBe(0x21); expect(fxStep(CMD.wave, 0x81, 1)).toBe(0x11);
    // (a glide that is there at once is the fastest of all)
    expect(fxStep(CMD.glide, 0, 1)).toBe(0); expect(fxStep(CMD.glide, 255, 1)).toBe(0); expect(fxStep(CMD.glide, 0, -1)).toBe(255); expect(fxStep(CMD.glide, 1, -5)).toBe(1);
  });
});

describe('the pitch on its way', () => {
  it('is where the slides have taken it', () => {
    const [n] = heard({ 0: 'C-4 01 ...', 4: '--- .. 110', 5: '--- .. 110', 8: '--- .. 220', 12: '=== .. ...' });
    expect(n.bends.map(b => [b.row, b.last])).toEqual([[4, 5], [8, 8]]);
    expect(pitchAt(n, 0)).toBe(f('C-4')); expect(pitchAt(n, 4)).toBe(f('C-4')); expect(pitchAt(n, 7)).toBe(f('C-4') + 12 * 64); expect(pitchAt(n, 11)).toBe(f('C-4') + 12 * 64 - 6 * 128);
    expect(pitchAt(n, 5)).toBeGreaterThan(f('C-4')); expect(pitchAt(n, 5)).toBeLessThan(f('C-4') + 12 * 64);
  });
  it('goes round with the register, and says how far it has come', () => {
    const [n] = heard({ 0: 'A-7 01 ...', 1: '--- .. 1FF', 2: '--- .. 1FF', 3: '--- .. 1FF' });
    expect(cameTo(n, 4)).toBeGreaterThan(0xffff); expect(pitchAt(n, 4)).toBe(cameTo(n, 4) - 0x10000); expect(inRegister(-1)).toBe(0xffff);
    const ways = bendWays(n.bends[0].way, 'pal');
    expect(ways.length).toBeGreaterThan(1); for (const w of ways) for (const [x, note] of w) { expect(Number.isFinite(x) && Number.isFinite(note)).toBe(true); expect(note).toBeLessThan(97.5); }
  });
  it('is drawn as a line from note to note, and on where it stands still', () => {
    const [n] = heard({ 0: 'C-4 01 ...', 4: '--- .. 110', 12: '=== .. ...' }), lines = fxLines(n, 'pal'), last = trkNoteAt(f('C-4') + 6 * 64, 'pal');
    expect(lines.map(l => [l.still, l.after])).toEqual([[false, false], [true, false]]);
    expect(lines[0].way[0][1]).toBeCloseTo(at('C-4'), 1); expect(lines[0].way[lines[0].way.length - 1][1]).toBeCloseTo(last, 2); expect(lines[1].way.map(w => w[1])).toEqual([lines[1].way[0][1], lines[1].way[0][1]]); expect(lines[1].way[1][0]).toBe(12);
  });
  it('what is written in a note begins where nothing goes through its bar, if that is near', () => {
    const [a, b, c] = heard({ 0: 'C-4 01 ...', 4: 'G-4 01 390', 8: '=== .. ...', 9: 'C-4 01 1FF', 12: 'E-4 01 ...' });
    // (one that is glided to: when it is there; one that slides off: when it is out of the bar)
    const there = b.bends[0].way[b.bends[0].way.length - 1][0] - 4; expect(there).toBeLessThan(1.5); expect(clearOf(b, 'pal', 20)).toBe(Math.round(there * 20) + 4); expect(clearOf(c, 'pal', 26)).toBeGreaterThan(4); expect(clearOf(c, 'pal', 26)).toBeLessThan(10); expect(clearOf(a, 'pal', 26)).toBe(0);
    // (too far on it is written from the beginning, and so where a slide never leaves the bar)
    expect(clearOf(b, 'pal', 60)).toBe(0); const [d] = heard({ 0: 'C-4 01 101', 8: '=== .. ...' }); expect(clearOf(d, 'pal', 26)).toBe(0);
  });
  it('stands still on the note’s own line without one', () => {
    // (up and down again as much)
    const [n] = heard({ 0: 'C-4 01 ...', 4: '--- .. 110', 5: '--- .. 210', 12: '=== .. ...' });
    expect(fxLines(n, 'pal').filter(l => l.still)).toEqual([]);
  });
  it('a vibrato is a wave round the pitch, deeper and slower as its value is', () => {
    const wave = (arg: string, px = 26) => { const [n] = heard({ 0: `C-4 01 4${arg}`, 8: '=== .. ...' }); return swingWay(n, n.swings[0], 'pal', 6, px, 20); }, y = (96 - at('C-4') + 0.5) * 20;
    for (const arg of ['11', '34', '48', '8F', 'FF', '1F']) { const w = wave(arg); expect(w.d).toMatch(/^M/); expect(w.d).not.toMatch(/NaN|Infinity/); expect(w.y).toBeLessThan(y); }
    expect(wave('38').y).toBeLessThan(wave('34').y); expect(wave('64').x).toBeGreaterThan(wave('34').x); expect(wave('34').d.split('C').length).toBeGreaterThan(wave('84').d.split('C').length);
    // (however narrow the rows are)
    expect(wave('11', 1).d).not.toMatch(/NaN/);
  });
  it('none is for more than its voice but those that are', () => { expect(ALL.filter(trkShared)).toEqual([CMD.cutoff, CMD.filter, CMD.volume, CMD.speed]); });
});
