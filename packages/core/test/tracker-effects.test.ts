/* The effects in SidTracker's piano roll (spec 10.10): the commands of a pattern's rows, put, moved and taken away, and the
 * slides that are drawn, held to what the engine plays. */
import { describe, expect, it } from 'vitest';
import { TrkEngine } from '../src/tracker/engine';
import { trkHeard, trkRollIn } from '../src/tracker/heard';
import { trkGlideSpeed, trkNoteAt, TrkPitch, trkRegisterAt, trkShapedSpeeds, trkSlideSpeeds } from '../src/tracker/pitch';
import { trkBlocks, trkCopyBlocks, trkDrawSlides, trkEffects, trkMoveBlocks, trkPasteBlocks, trkPutEffects, trkQuantize, trkSetRows, type TrkRollIn } from '../src/tracker/roll';
import { CMD, newPattern, newSong, noteName, rowOf, rowText, tidyRow, trkFrequencies, trkShared, type TrkRow, type TrkSong } from '../src/tracker/song';
import { dice, INSTRUMENTS, randomSong } from './helpers/roll-songs';

const rows = (n: number, at: Record<number, string>): TrkRow[] => { const p = newPattern(n).rows; for (const [k, t] of Object.entries(at)) p[+k] = rowOf(t); return p; };
const text = (r: readonly TrkRow[]): Record<number, string> => Object.fromEntries(r.flatMap((x, i) => (rowText(x) === '--- .. ...' ? [] : [[i, rowText(x)]])));
const FREQ = trkFrequencies('pal'), HOW: TrkRollIn = { frames: 6, freq: FREQ };
/** the register of a note by its number (49: C-4) */
const f = (note: number): number => FREQ[note - 1];
const songOf = (patterns: readonly (readonly TrkRow[])[], scenes: [number, number][], more: Partial<TrkSong> = {}): TrkSong => ({
  ...newSong(), instruments: INSTRUMENTS, patterns: patterns.map(r => ({ name: '', rows: [...r] })), scenes: scenes.map(([n, p]) => ({ name: '', rows: n, cells: [{ pattern: p, transpose: 0 }, null, null, null] })), loop: -1, ...more,
});
/** the first voice's frequency register in each frame of a song */
function played(s: TrkSong, frames: number): number[] {
  const e = new TrkEngine(s), out: number[] = [];
  e.play();
  while (e.count) e.tick();
  for (let i = 0; i < frames; i++) { e.tick(); out.push(e.regs[0][0] | (e.regs[0][1] << 8)); }
  return out;
}

describe('a pitch', () => {
  it('knows the note of a frequency', () => {
    for (const clock of ['pal', 'ntsc'] as const) { const t = trkFrequencies(clock); for (let n = 1; n < 96; n++) expect(trkNoteAt(t[n - 1], clock)).toBeCloseTo(n, n < 37 ? 1 : 2); }
    // (and the other way round, as the song's table has them)
    for (const clock of ['pal', 'ntsc'] as const) for (let n = 1; n <= 95; n++) expect(Math.abs(trkRegisterAt(n, clock) - trkFrequencies(clock)[n - 1])).toBeLessThanOrEqual(1);
    expect(trkNoteAt(trkRegisterAt(52.5, 'pal'), 'pal')).toBeCloseTo(52.5, 2);
  });
  it('slides so much a frame, for as long as its row lasts, and goes round', () => {
    const p = new TrkPitch(FREQ);
    p.note(48); p.row(CMD.up, 0x10);
    expect([p.run(6), p.f - f(49)]).toEqual([[[6, 384]], 384]);
    p.row(0, 0); expect([p.run(6), p.f - f(49)]).toEqual([[], 384]);
    p.row(CMD.down, 0xff); for (let i = 0; i < 3; i++) p.run(6);
    expect(p.f).toBe((f(49) + 384 - 18 * 1020) & 0xffff);
  });
  it('glides to a note from over or under it, the last frame the rest of the way, and at once with no speed', () => {
    const p = new TrkPitch(FREQ), way = f(52) - f(49);
    p.note(48); p.glide(51, 0x20);
    const n = Math.ceil(way / 128);
    expect([way, n, p.f, p.run(5), p.run(6), p.run(6), p.f]).toEqual([843, 7, f(49), [[5, 640]], [[1, 128], [2, 203]], [], f(52)]);
    p.glide(48, 0xff); expect(p.run(6)).toEqual([[1, -way]]);
    p.glide(51, 0); expect([p.f, p.run(6)]).toEqual([f(52), []]);
  });
});

describe('the speeds of a slide', () => {
  it('take it as near as rows can say, and as straight', () => {
    expect(trkSlideSpeeds(f(51) - f(49), [6, 6, 6, 6])).toEqual([6, 5, 6, 6]);
    expect(trkSlideSpeeds(-(f(51) - f(49)), [6, 6, 6, 6])).toEqual([6, 5, 6, 6]);
    // (rows of other lengths: each frame goes about as far)
    expect(trkSlideSpeeds(1000, [8, 4, 8, 4])).toEqual([10, 11, 11, 10]);
  });
  it('leave out rows where the slowest is too fast: the last ones, or the first', () => {
    expect([trkSlideSpeeds(70, [6, 6, 6, 6, 6, 6]), trkSlideSpeeds(70, [6, 6, 6, 6, 6, 6], true)]).toEqual([[1, 1, 1, 0, 0, 0], [0, 0, 0, 1, 1, 1]]);
    expect([trkSlideSpeeds(13, [6, 6]), trkSlideSpeeds(12, [6, 6]), trkSlideSpeeds(11, [6, 6]), trkSlideSpeeds(0, [6]), trkSlideSpeeds(900, [])]).toEqual([[1, 0], [1, 0], [0, 0], [0], []]);
  });
  it('go as far as they come where the fastest is too slow', () => expect(trkSlideSpeeds(1e6, [6, 6])).toEqual([255, 255]));
  it('are within half a step of the end, whatever is asked', () => {
    const d = dice(1);
    for (let i = 0; i < 20000; i++) {
      const n = Array.from({ length: 1 + d.n(12) }, () => 3 + d.n(12)), most = 4 * 255 * n.reduce((a, b) => a + b, 0), way = d.n(2) ? d.n(most) : d.n(600), late = d.p(0.5), x = trkSlideSpeeds(way, n, late), used = n.filter((_, k) => x[k]);
      expect(x.every(a => a >= 0 && a <= 255)).toBe(true);
      // (the rows left out are the last ones, or the first)
      expect((late ? x.slice().reverse() : x).join().includes(',0,1')).toBe(false);
      const gone = x.reduce((a, b, k) => a + 4 * b * n[k], 0);
      expect(Math.abs(gone - way), `${way} in ${n}: ${x}`).toBeLessThanOrEqual(2 * Math.max(...(used.length ? used : n)));
    }
  });
  it('of one that is not straight have as much of the way on each row as it had, and none where it had none', () => {
    expect(trkShapedSpeeds(2400, [6, 6, 6], [0.25, 0.25, 1])).toEqual([25, 0, 75]); expect(trkShapedSpeeds(-1200, [6, 6, 6], [0.25, 0.25, 1])).toEqual([13, 0, 37]);
    // (no row that went some of it is without, and none is faster than there is)
    expect(trkShapedSpeeds(24, [6, 6, 6], [0.01, 0.99, 1])).toEqual([1, 1, 1]); expect(trkShapedSpeeds(1e6, [6, 6], [0.5, 1])).toEqual([255, 255]);
  });
  it('of a glide take it there in as near so many frames as can be', () => {
    expect([trkGlideSpeed(836, 12), trkGlideSpeed(-836, 12), trkGlideSpeed(836, 0), trkGlideSpeed(0, 5), trkGlideSpeed(5000, 1), trkGlideSpeed(3, 90)]).toEqual([18, 18, 0, 0, 255, 1]);
    for (const n of [2, 3, 5, 8, 12, 18, 24]) expect(Math.abs(Math.ceil(836 / 4 / trkGlideSpeed(836, n)) - n)).toBeLessThanOrEqual(1);
  });
});

describe('the effects of a pattern', () => {
  it('are the commands of its rows, each with the note it is for and the row it holds to', () => {
    const r = rows(24, { 0: '--- .. D0C', 2: 'C-4 01 423', 4: '--- .. 108', 6: '--- .. 433', 8: 'E-4 .. 310', 10: 'G-4 01 509', 12: '=== .. ...', 13: '--- .. 6A4', 16: '--- .. 940', 20: 'C-4 01 ...', 21: '--- .. E03' });
    expect(trkEffects(r, HOW).map(e => [e.row, e.cmd.toString(16), e.of, e.to])).toEqual([
      [0, 'd', -1, 1], [2, '4', 2, 6], [4, '1', 2, 5], [6, '4', 2, 10], [8, '3', 8, 9], [10, '5', 10, 20], [13, '6', 10, 20], [16, '9', -1, 17], [21, 'e', 20, 22],
    ]);
  });
  it('are not the cut that ends a note as the pattern does, in whichever row that stands', () => {
    expect(trkEffects(rows(8, { 2: 'C-4 01 ...', 7: '--- .. E04' }), HOW)).toEqual([]);
    expect(trkEffects(rows(8, { 2: 'C-4 01 ...', 6: '--- .. E0A', 7: '--- .. 423' }), HOW).map(e => e.cmd)).toEqual([CMD.vibrato]);
    expect(trkEffects(rows(8, { 2: 'C-4 01 ...', 6: '--- .. E0A' }), HOW).map(e => e.cmd)).toEqual([CMD.cut]);
  });
  it('are put on any row, and the end of a note gives way and comes back', () => {
    const r = rows(8, { 0: 'C-4 01 ...', 3: '=== .. ...', 4: 'E-4 01 ...', 7: '--- .. E04' }), put = (row: number, cmd: number, arg: number, was: readonly TrkRow[] = r) => trkPutEffects(was, [{ row, cmd, arg }], HOW).rows;
    expect(text(put(1, CMD.vibrato, 0x34))).toEqual({ ...text(r), 1: '--- .. 434' });
    const a = put(7, CMD.vibrato, 0x34);
    expect(text(a)).toEqual({ ...text(r), 6: '--- .. E0A', 7: '--- .. 434' });
    expect([trkBlocks(a, HOW)[1].open, text(put(7, 0, 0, a))]).toEqual([false, text(r)]);
    // (all its rows taken: it sounds on. Not a cut of another length: that is its end)
    const all = trkPutEffects(r, [4, 5, 6, 7].map(row => ({ row, cmd: CMD.up, arg: 5 })), HOW).rows;
    expect([text(all), trkBlocks(all, HOW)[1].open]).toEqual([{ 0: 'C-4 01 ...', 3: '=== .. ...', 4: 'E-4 01 105', 5: '--- .. 105', 6: '--- .. 105', 7: '--- .. 105' }, true]);
    expect(text(put(7, CMD.cut, 1))[7]).toBe('--- .. E01');
    // (that is gone, and it ends as the pattern does, it does not sound on into what comes next)
    expect(text(put(7, 0, 0, put(7, CMD.cut, 1)))).toEqual(text(r)); expect(text(put(7, CMD.vibrato, 0x34, put(7, CMD.cut, 1)))).toEqual({ ...text(r), 6: '--- .. E0A', 7: '--- .. 434' });
    // (nothing to do: the same rows)
    expect([put(2, 0, 0), trkPutEffects(r, [{ row: 99, cmd: 1, arg: 1 }], HOW).rows]).toEqual([r, r]);
    expect(put(2, 0, 0)).toBe(r);
  });
  it('a cut before the end of a note leaves that written, and it ends there again when the cut is gone', () => {
    const r = rows(8, { 0: 'C-4 01 ...', 7: '--- .. E04' }), cut = trkPutEffects(r, [{ row: 3, cmd: CMD.cut, arg: 2 }], HOW).rows, [b] = trkBlocks(cut, HOW);
    expect(text(cut)).toEqual({ ...text(r), 3: '--- .. E02' }); expect([b.heard, b.open, b.cmds]).toEqual([expect.closeTo(3 + 2 / 6, 5), false, [{ at: 3, cmd: CMD.cut, arg: 2 }]]);
    expect(trkEffects(cut, HOW).map(e => e.row)).toEqual([3]); expect(text(trkPutEffects(cut, [{ row: 3, cmd: 0, arg: 0 }], HOW).rows)).toEqual(text(r));
    // (also when it has been moved; and one that sounded on does so again)
    expect(text(trkMoveBlocks(cut, [0], { by: 1 }, HOW).rows)).toEqual({ 1: 'C-4 01 ...', 4: '--- .. E02', 7: '--- .. E04' });
    const on = rows(8, { 0: 'C-4 01 ...' }); expect(trkPutEffects(trkPutEffects(on, [{ row: 3, cmd: CMD.cut, arg: 2 }], HOW).rows, [{ row: 3, cmd: 0, arg: 0 }], HOW).rows).toEqual(on);
  });
  it('a cut parts a note from the one that went on from it', () => {
    const r = rows(12, { 0: 'C-4 03 ...', 4: 'E-4 03 ...', 8: 'G-4 .. 310' }), how = { ...HOW, legato: new Set([3]) };
    expect(trkBlocks(r, how).map(b => b.tied)).toEqual([false, true, true]);
    for (const row of [2, 6]) { const x = trkPutEffects(r, [{ row, cmd: CMD.cut, arg: 2 }], how).rows; expect(text(x)).toEqual({ ...text(r), [row]: '--- .. E02' }); expect(trkBlocks(x, how).map(b => b.tied)).toEqual([false, row !== 2, row !== 6]); }
    // (one that comes too late to end it parts nothing)
    expect(trkBlocks(trkPutEffects(r, [{ row: 3, cmd: CMD.cut, arg: 20 }], how).rows, how).map(b => b.tied)).toEqual([false, true, true]);
  });
  it('are moved from one note to another, and a note that is not glided to any more starts by itself with the instrument of its own row', () => {
    const r = rows(12, { 0: 'C-4 02 ...', 4: 'E-4 01 310', 8: '=== .. ...' });
    expect(text(trkPutEffects(r, [{ row: 4, cmd: 0, arg: 0 }, { row: 2, cmd: CMD.vibrato, arg: 0x22 }], HOW).rows)).toEqual({ 0: 'C-4 02 ...', 2: '--- .. 422', 4: 'E-4 01 ...', 8: '=== .. ...' });
    // (one that names none: that of the note before, or what was named after it, as in Edit)
    const none = rows(12, { 0: 'C-4 02 ...', 4: 'E-4 .. 310', 8: '=== .. ...' });
    expect(text(trkPutEffects(none, [{ row: 4, cmd: 0, arg: 0 }], HOW).rows)).toEqual({ 0: 'C-4 02 ...', 4: 'E-4 .. ...', 8: '=== .. ...' });
    const named = rows(12, { 0: 'C-4 02 ...', 2: '--- 01 ...', 4: 'E-4 .. ...', 8: '=== .. ...' }), slid = trkPutEffects(named, [{ row: 4, cmd: CMD.glide, arg: 0x10 }], HOW).rows;
    expect([trkBlocks(named, HOW)[1].ins, trkBlocks(slid, HOW)[1].ins]).toEqual([1, 2]);
    expect(trkPutEffects(slid, [{ row: 4, cmd: 0, arg: 0 }], HOW).rows).toEqual(named);
  });
  it('a glide put on a note and taken away again leaves the rows as they were, but for a cut that it took', () => {
    let glided = 0, cuts = 0;
    for (let seed = 0; seed < 4000; seed++) {
      const d = dice(seed), s = randomSong(d), ch = d.n(2), scene = d.n(s.scenes.length), cell = s.scenes[scene].cells[ch];
      if (!cell) continue;
      const how = trkRollIn(s, scene, ch), r = s.patterns[cell.pattern].rows, blocks = trkBlocks(r, how), b = d.of(blocks);
      if (!b || r[b.row].cmd === CMD.glide || r[b.row].cmd === CMD.cut) continue;
      const x = trkPutEffects(r, [{ row: b.row, cmd: CMD.glide, arg: 0x10 }], how).rows, now = trkBlocks(x, how), say = `song ${seed}, row ${b.row}: ${r.map(rowText).join(', ')} => ${x.map(rowText).join(', ')}`;
      expect(now.map(n => [n.row, n.note]), say).toEqual(blocks.map(n => [n.row, n.note]));
      const cut = (l: readonly TrkRow[]) => l.filter(q => q.cmd === CMD.cut).length, took = cut(r) > cut(x);
      if (took) cuts++; else if (now.every((n, i) => n.open === blocks[i].open)) { glided++; expect(trkPutEffects(x, [{ row: b.row, cmd: r[b.row].cmd, arg: r[b.row].arg }], how).rows.map(rowText), say).toEqual(r.map(rowText)); }
    }
    expect(glided).toBeGreaterThan(1500); expect(cuts).toBeGreaterThan(30);
  });
  it('a cut that the note before never came to is gone as the next one is glided to, for it would end them both', () => {
    /** how long the second note is heard, in a scene of these rows */
    const second = (r: readonly TrkRow[]) => { const n = trkHeard(songOf([r], [[8, 0]]), 0)[0][1]; return n.to - n.at; };
    /** the frames in which the gate is on, from the second note's row on */
    const gate = (r: readonly TrkRow[]) => { const e = new TrkEngine(songOf([r], [[8, 0]])); e.play(); while (e.count) e.tick(); let n = 0; for (let i = 0; i < 48; i++) { e.tick(); if (i >= 13 && e.regs[0][4] & 1) n++; } return n; };
    // (after ten frames of a note that has six, and one frame before the next note: that is let go two before it anyhow)
    for (const cut of ['E0A', 'E05']) {
      const was = rows(8, { 1: `C-4 01 ${cut}`, 2: 'E-4 01 ...', 6: '=== .. ...' }), now = trkPutEffects(was, [{ row: 2, cmd: CMD.glide, arg: 0x10 }], HOW).rows;
      expect(text(now)).toEqual({ 1: 'C-4 01 ...', 2: 'E-4 01 310', 6: '=== .. ...' });
      expect([second(was), second(now), gate(now)]).toEqual([4, 4, 23]);
      // (as it would be with the cut there)
      const left = rows(8, { 1: `C-4 01 ${cut}`, 2: 'E-4 01 310', 6: '=== .. ...' });
      expect(second(left)).toBeLessThan(1); expect(gate(left)).toBeLessThan(5);
      // (a glide that is there already is as it is written, whatever is done to its speed)
      expect(text(trkPutEffects(left, [{ row: 2, cmd: CMD.glide, arg: 0x20 }], HOW).rows)).toEqual({ ...text(left), 2: 'E-4 01 320' });
    }
    // (one that does end the note before stays: the next begins by itself)
    const short = rows(8, { 1: 'C-4 01 E03', 2: 'E-4 01 ...' });
    expect(text(trkPutEffects(short, [{ row: 2, cmd: CMD.glide, arg: 0x10 }], HOW).rows)).toEqual({ 1: 'C-4 01 E03', 2: 'E-4 01 310' });
    // (a note from the scene before, which the pattern has the cut of)
    for (const [cut, gone] of [['E05', true], ['E03', false]] as const) {
      const at = rows(8, { 0: `--- .. ${cut}`, 1: 'E-4 01 ...', 5: '=== .. ...' }), song = songOf([rows(8, { 4: 'C-4 01 ...' }), at], [[8, 0], [8, 1]]), how = trkRollIn(song, 1, 0);
      expect(text(trkPutEffects(at, [{ row: 1, cmd: CMD.glide, arg: 0x10 }], how).rows)).toEqual({ ...(gone ? {} : { 0: `--- .. ${cut}` }), 1: 'E-4 01 310', 5: '=== .. ...' });
      // (and its own last note, which sounds on into the next round of it)
      const own = rows(8, { 0: `--- .. ${cut}`, 1: 'E-4 01 ...', 5: 'C-4 01 ...' }), loop = songOf([own], [[16, 0]]), put = trkPutEffects(own, [{ row: 1, cmd: CMD.glide, arg: 0x10 }], trkRollIn(loop, 0, 0)).rows;
      expect(text(put)[0]).toBe(gone ? undefined : `--- .. ${cut}`); const again = trkHeard(songOf([put], [[16, 0]]), 0)[0].find(n => n.row === 1 && n.round === 1)!; expect([again.tied, again.to - again.at]).toEqual([gone, 4]);
      // (where none sounds on into the pattern it is as it was)
      expect(text(trkPutEffects(at, [{ row: 1, cmd: CMD.glide, arg: 0x10 }], { ...how, rings: false }).rows)[0]).toBe(`--- .. ${cut}`);
    }
  });
  it('so is one of the last note that comes as the pattern goes round, where its first is glided to', () => {
    const at = (cut: string) => rows(8, { 0: 'E-4 01 ...', 3: '=== .. ...', 5: 'C-4 01 ...', 7: `--- .. ${cut}` }), glided = (r: readonly TrkRow[], played: number) => trkPutEffects(r, [{ row: 0, cmd: CMD.glide, arg: 0x10 }], trkRollIn(songOf([r], [[played, 0]]), 0, 0)).rows;
    /** how long the first note is heard as the pattern is played again */
    const again = (r: readonly TrkRow[]) => { const n = trkHeard(songOf([r], [[16, 0]]), 0)[0].find(x => x.row === 0 && x.round === 1)!; return [n.tied, n.to - n.at]; };
    for (const cut of ['E08', 'E06', 'E05']) {
      expect(text(glided(at(cut), 16))).toEqual({ 0: 'E-4 01 310', 3: '=== .. ...', 5: 'C-4 01 ...' }); expect(again(glided(at(cut), 16))).toEqual([true, 3]);
      // (as it would be with the cut there; and where the pattern is played once it stays)
      expect(again(rows(8, { 0: 'E-4 01 310', 3: '=== .. ...', 5: 'C-4 01 ...', 7: `--- .. ${cut}` }))[1]).toBeLessThan(0.5); expect(text(glided(at(cut), 8))[7]).toBe(`--- .. ${cut}`);
    }
    // (one that ends the last note before the first comes stays)
    expect(text(glided(at('E04'), 16))[7]).toBe('--- .. E04'); expect(again(glided(at('E04'), 16))).toEqual([false, 3]);
  });
  it('put and taken away again leave the rows as they were, and all others stay', () => {
    let ends = 0, cuts = 0;
    for (let seed = 0; seed < 6000; seed++) {
      const d = dice(seed), s = randomSong(d), ch = d.n(5) ? d.n(2) : 3, scene = d.n(s.scenes.length), cell = s.scenes[scene].cells[ch];
      if (!cell) continue;
      const how = trkRollIn(s, scene, ch), r = s.patterns[cell.pattern].rows, was = trkEffects(r, how), blocks = trkBlocks(r, how), say = (x: readonly TrkRow[]) => `song ${seed}: ${r.map(rowText).join(', ')} => ${x.map(rowText).join(', ')}`;
      // what they are not is an end: a cut, one for a note at the most
      const not = r.flatMap((x, i) => (x.cmd && !was.some(e => e.row === i) ? [i] : []));
      expect(not.every(i => r[i].cmd === CMD.cut) && not.length <= 2, say(r)).toBe(true);
      expect(was.every(e => e.cmd === r[e.row].cmd && e.arg === r[e.row].arg)).toBe(true);
      expect(trkPutEffects(r, was, how).rows, say(r)).toBe(r);
      const row = d.n(r.length), cmd = d.of(ch === 3 ? [CMD.volume, CMD.cut] : [1, 2, 4, 5, 6, 7, 8, 9, 0xa, 0xd, 0xe]), arg = d.n(cmd === CMD.volume ? 16 : 40), had = was.find(e => e.row === row), x = trkPutEffects(r, [{ row, cmd, arg }], how).rows, now = trkEffects(x, how);
      expect(x.map(tidyRow)).toEqual(x);
      // (a cut put where the end of a note is may be that end)
      if (cmd !== CMD.cut) expect(now.find(e => e.row === row), say(x)).toMatchObject({ cmd, arg });
      // (nor is one there an effect any more, when the last row has another command)
      const others = (l: typeof was) => l.filter(e => e.row !== row && (e.cmd !== CMD.cut || row < r.length - 4)).map(e => [e.row, e.cmd, e.arg]);
      if (cmd !== CMD.cut) expect(others(now), say(x)).toEqual(others(was));
      const after = trkBlocks(x, how);
      expect(after.map(b => [b.row, b.note]), say(x)).toEqual(blocks.map(b => [b.row, b.note]));
      if (r[row].cmd !== CMD.glide) expect(after.map(b => b.ins), say(x)).toEqual(blocks.map(b => b.ins));
      // back: as it was, but for an end there was no room for
      const ending = was.some(e => e.cmd === CMD.cut && e.row >= r.length - 4 && !now.some(y => y.row === e.row));
      const back = trkPutEffects(x, [had ? { row, cmd: had.cmd, arg: had.arg } : { row, cmd: 0, arg: 0 }], how).rows, lost = after.some((b, i) => b.open !== blocks[i].open);
      if (lost) ends++; else if (cmd !== CMD.cut && !ending && !(had && (had.cmd === CMD.glide || had.cmd === CMD.cut))) expect(back.map(rowText), say(x)).toEqual(r.map(rowText));
      // (a cut too, but on the last rows, where it takes the place of a note's end)
      else if (cmd === CMD.cut && row < r.length - 4 && row < (how.played ?? r.length) - 4 && !had) { cuts++; expect(back.map(rowText), say(x)).toEqual(r.map(rowText)); }
    }
    expect(ends).toBeGreaterThan(20); expect(cuts).toBeGreaterThan(100);
  });
});

describe('slides that are drawn', () => {
  const note = rows(16, { 0: 'C-4 01 ...', 12: '=== .. ...' });
  it('go from the pitch there is to a semitone, on the rows they are drawn on', () => {
    const x = trkDrawSlides(note, [], f(49), [{ from: 4, to: 8, f: f(51) }], HOW);
    expect(text(x.rows)).toEqual({ 0: 'C-4 01 ...', 4: '--- .. 106', 5: '--- .. 105', 6: '--- .. 106', 7: '--- .. 106', 12: '=== .. ...' });
    expect(Math.abs(x.f[0] - f(51))).toBeLessThanOrEqual(12);
    const [h] = trkHeard(songOf([x.rows], [[16, 0]]), 0)[0];
    expect(h.bends).toEqual([{ cmd: 1, row: 4, last: 7, round: 0, way: [[4, f(49)], [5, f(49) + 144], [6, f(49) + 264], [7, f(49) + 408], [8, x.f[0]]] }]);
    // (drawn again to another place: the rows of the first go)
    const y = trkDrawSlides(x.rows, [4, 5, 6, 7], f(49), [{ from: 6, to: 8, f: f(47) }], HOW);
    expect(text(y.rows)).toEqual({ 0: 'C-4 01 ...', 6: '--- .. 20A', 7: '--- .. 20A', 12: '=== .. ...' });
    // (and back to the note itself: there is none any more)
    expect(trkDrawSlides(x.rows, [4, 5, 6, 7], f(49), [{ from: 4, to: 8, f: f(49) }], HOW).rows.map(rowText)).toEqual(note.map(rowText));
  });
  it('follow one another, each from where the one before it came to', () => {
    const x = trkDrawSlides(note, [], f(49), [{ from: 1, to: 3, f: f(52) }, { from: 5, to: 9, f: f(49) }], HOW), [h] = trkHeard(songOf([x.rows], [[16, 0]]), 0)[0];
    expect(h.bends.map(b => [b.cmd, b.row, b.last])).toEqual([[1, 1, 2], [2, 5, 8]]);
    expect(Math.abs(h.bends[1].way[4][1] - f(49))).toBeLessThanOrEqual(12);
  });
  it('pass over rows with other commands, and the one that ends the note', () => {
    const r = rows(8, { 0: 'C-4 01 ...', 3: '--- .. 434', 5: '--- .. D0F', 7: '--- .. E04' }), x = trkDrawSlides(r, [], f(49), [{ from: 2, to: 8, f: f(53) }], HOW);
    expect(x.rows.map(y => y.cmd)).toEqual([0, 0, 1, 4, 1, 0xd, 1, 0xe]);
    // (one slide, though the pitch stands still on the way)
    const [h] = trkHeard(songOf([x.rows], [[8, 0]]), 0)[0];
    expect([h.bends.length, h.bends[0].row, h.bends[0].last, h.bends[0].way.map(w => w[0])]).toEqual([1, 2, 6, [2, 3, 4, 5, 6, 7]]);
    expect([Math.abs(x.f[0] - f(53)) <= 12, h.to]).toEqual([true, 7 + 4 / 6]);
    // (no row is free: nothing is drawn)
    const full = rows(4, { 0: 'C-4 01 434', 1: '--- .. 809' });
    expect(trkDrawSlides(full, [], f(49), [{ from: 0, to: 2, f: f(51) }], HOW)).toMatchObject({ rows: full, f: [f(49)] });
  });
  it('are one with those beside them that go the same way, also over another command, but not over a free row or where the pattern begins again', () => {
    const of = (at: Record<number, string>, scene = 16) => trkHeard(songOf([rows(8, at)], [[scene, 0]]), 0)[0].flatMap(n => n.bends.map(b => [n.round, b.row, b.last, b.round]));
    expect(of({ 0: 'C-4 01 ...', 1: '--- .. 104', 2: '--- .. 880', 3: '--- .. 108', 5: '--- .. 104', 6: '--- .. 204' }, 8)).toEqual([[0, 1, 3, 0], [0, 5, 5, 0], [0, 6, 6, 0]]);
    // (over its beginning, with another command there or without, and with a glide that is not there yet)
    for (const first of ['--- .. 104', '--- .. 880']) expect(of({ 0: first, 1: '--- .. 104', 4: 'C-4 01 ...', 7: '--- .. 104' }).filter(b => b[1] !== 0)).toEqual([[0, 7, 7, 0], [0, 1, 1, 1], [1, 7, 7, 1]].filter(b => first.endsWith('880') || b[1] !== 1));
    expect(of({ 0: '--- .. 304', 6: 'C-4 01 ...', 7: 'C-7 01 301' })).toEqual([[0, 7, 7, 0], [1, 7, 7, 1]]);
  });
  it('one that there was stands as it did where it begins at the same pitch, and goes to its place in its own shape from another', () => {
    const bent = [{ row: 6, cmd: CMD.up, arg: 0x02 }, { row: 7, cmd: CMD.up, arg: 0x20 }, { row: 8, cmd: CMD.up, arg: 0x02 }], went = 24 * 36, to = f(49) + went, was = { f: f(49), cmds: bent }, args = (r: readonly TrkRow[]) => r.slice(6, 9).map(y => [y.cmd, y.arg]);
    const same = trkDrawSlides(note, [], f(49), [{ from: 6, to: 9, f: to, was }], HOW);
    expect([args(same.rows), same.f]).toEqual([[[1, 2], [1, 32], [1, 2]], [to]]);
    // (from under it: longer, and most of it in the middle still; from over it: down there)
    for (const from of [f(47), f(54)]) {
      const x = trkDrawSlides(note, [], f(49), [{ from: 2, to: 5, f: from }, { from: 6, to: 9, f: to, was }], HOW), [a, b, c] = x.rows.slice(6, 9).map(y => y.arg);
      expect(x.rows[6].cmd).toBe(from < to ? CMD.up : CMD.down); expect(Math.abs(x.f[1] - to)).toBeLessThanOrEqual(12); expect(b).toBeGreaterThan(8 * Math.max(a, c)); expect(Math.abs(a - c)).toBeLessThanOrEqual(1);
    }
    // (one that was straight is so, and one that begins where it went is gone)
    const line = trkDrawSlides(note, [], f(49), [{ from: 6, to: 9, f: f(52) }], HOW), cmds = [6, 7, 8].map(row => ({ row, cmd: line.rows[row].cmd, arg: line.rows[row].arg }));
    expect(trkDrawSlides(note, [], f(47), [{ from: 6, to: 9, f: line.f[0], was: { f: f(49), cmds } }], HOW).rows).toEqual(trkDrawSlides(note, [], f(47), [{ from: 6, to: 9, f: line.f[0] }], HOW).rows);
    expect(args(trkDrawSlides(note, [], to, [{ from: 6, to: 9, f: to, was }], HOW).rows)).toEqual([[0, 0], [0, 0], [0, 0]]);
    // (with so little way to go that each of its rows would be too much it is straight, on as few as it takes)
    const near = trkDrawSlides(note, [], to - 30, [{ from: 6, to: 9, f: to, was }], HOW); expect(args(near.rows)).toEqual([[CMD.up, 1], [0, 0], [0, 0]]); expect(Math.abs(near.f[0] - to)).toBeLessThanOrEqual(12);
    // (its numbers are kept wherever it begins, where that is asked for; and those of one that went up and down again as much)
    const kept = trkDrawSlides(note, [], f(40), [{ from: 6, to: 9, f: 0, was: { f: null, cmds: bent } }], HOW); expect([args(kept.rows), kept.f]).toEqual([args(same.rows), [f(40) + went]]);
    const round = [{ row: 6, cmd: CMD.up, arg: 9 }, { row: 7, cmd: CMD.down, arg: 9 }], y = trkDrawSlides(note, [], f(40), [{ from: 6, to: 8, f: f(49), was: { f: f(49), cmds: round } }], HOW); expect([args(y.rows), y.f]).toEqual([[[1, 9], [2, 9], [0, 0]], [f(40)]]);
  });
  it('are played to within half a step of where they are drawn, wherever that is, and change no other row', () => {
    let far = 0, n = 0;
    for (let seed = 0; seed < 3000; seed++) {
      const d = dice(seed + 77), len = 8 + d.n(9), speed = d.of([[6, 6], [6, 6], [4, 4], [8, 4], [5, 7]] as [number, number][]), base = 25 + d.n(48), at = d.n(3), end = at + 2 + d.n(len - at - 1), r = rows(len, { [at]: `${noteName(base)} 01 ...`, ...(end < len ? { [end]: '=== .. ...' } : { [len - 1]: `--- .. E0${speed[(len - 1) & 1] - 2}` }) });
      for (let k = at; k < len; k++) if (!r[k].cmd && d.p(0.12)) Object.assign(r[k], { cmd: d.of([CMD.volume, CMD.wave]), arg: 0x11 & (d.n(2) ? 0xff : 0xf) });
      const s = songOf([r.map(tidyRow)], [[len, 0]], { speed }), how = trkRollIn(s, 0, 0), was = s.patterns[0].rows, from = at + d.n(end - at), to = from + 1 + d.n(Math.min(end, len) - from), goal = Math.max(13, Math.min(90, base + d.n(25) - 12)), x = trkDrawSlides(was, [], f(base), [{ from, to, f: f(goal) }], how);
      const frames = Array.from({ length: len }, (_, k) => speed[k & 1]), on = x.rows.flatMap((y, k) => (y.cmd === 1 || y.cmd === 2 ? [k] : [])), say = () => `song ${seed}, ${base} to ${goal} on ${from}-${to}: ${was.map(rowText).join(', ')} => ${x.rows.map(rowText).join(', ')}`;
      expect(x.rows.map(tidyRow)).toEqual(x.rows);
      expect(on.every(k => k >= from && k < to), say()).toBe(true);
      x.rows.forEach((y, k) => { if (!on.includes(k)) expect(rowText(y), say()).toBe(rowText(was[k])); });
      const now = played(trkSetRows(s, 0, x.rows), frames.slice(0, Math.min(end, len)).reduce((a, b) => a + b, 0)), last = now[now.length - 1];
      // (what a row adds in its last frame is heard as the next one starts)
      const over = on.includes(Math.min(end, len) - 1) ? 4 * x.rows[Math.min(end, len) - 1].arg * (goal > base ? 1 : -1) : 0;
      expect(last + over, say()).toBe(x.f[0]);
      if (!on.length) { far++; continue; }
      const most = on.reduce((a, k) => a + 1020 * frames[k], 0);
      if (Math.abs(f(goal) - f(base)) <= most) { n++; expect(Math.abs(x.f[0] - f(goal)), say()).toBeLessThanOrEqual(2 * Math.max(...on.map(k => frames[k]))); }
    }
    expect(n).toBeGreaterThan(2000); expect(far).toBeLessThan(500);
  });
});

describe('a slide and the note it is of', () => {
  const at = (rows: readonly TrkRow[], note: number) => { const [h] = trkHeard(songOf([rows.slice()], [[rows.length, 0]]), 0)[0]; expect(h.note).toBe(note); return h.bends.map(b => Math.round(10 * (trkNoteAt(b.way[b.way.length - 1][1], 'pal') - note)) / 10 + 0); };
  it('goes as many semitones when the note is moved, and as it was when that is moved back', () => {
    const r = trkDrawSlides(rows(16, { 0: 'C-4 01 ...', 12: '=== .. ...' }), [], f(49), [{ from: 2, to: 6, f: f(51) }, { from: 8, to: 10, f: f(49) }], HOW).rows;
    expect(at(r, 49)).toEqual([2, 0]);
    for (const up of [12, 7, 1, -1, -5]) {
      const x = trkMoveBlocks(r, [0], { up }, HOW);
      expect(at(x.rows, 49 + up).map(n => Math.round(n) + 0), `${up}`).toEqual([2, 0]);
      expect(trkMoveBlocks(x.rows, [0], { up: -up }, HOW).rows.map(rowText), `${up}`).toEqual(r.map(rowText));
    }
    // (moved along: the same numbers)
    expect(trkMoveBlocks(r, [0], { by: 2 }, HOW).rows.slice(2).map(x => x.arg)).toEqual(r.slice(0, 14).map(x => x.arg));
  });
  it('goes as far from it between the semitones too, and as evenly as it did', () => {
    const r = rows(8, { 0: 'C-4 01 ...', 2: '--- .. 120', 3: '--- .. 120' }), far = (x: readonly TrkRow[]) => { const [h] = trkHeard(songOf([x.slice()], [[8, 0]]), 0)[0]; return h.bends.map(b => trkNoteAt(b.way[b.way.length - 1][1], 'pal') - h.note); };
    expect(text(trkMoveBlocks(r, [0], { up: 12 }, HOW).rows)).toEqual({ 0: 'C-5 01 ...', 2: '--- .. 140', 3: '--- .. 140' });
    const bent = rows(12, { 0: 'C-4 01 ...', 2: '--- .. 130', 3: '--- .. 110', 5: '--- .. 208', 6: '--- .. 218' });
    expect(text(trkMoveBlocks(bent, [0], { up: 12 }, HOW).rows)).toEqual({ 0: 'C-5 01 ...', 2: '--- .. 160', 3: '--- .. 120', 5: '--- .. 210', 6: '--- .. 230' });
    for (const x of [r, bent]) for (const up of [12, 7, 1, -1, -5]) { const now = far(trkMoveBlocks(x, [0], { up }, HOW).rows), was = far(x); expect(now).toHaveLength(was.length); now.forEach((n, i) => expect(Math.abs(n - was[i]), `${up}`).toBeLessThan(0.12)); }
    // (moved along it has the numbers it had; and one that goes round the register keeps them too)
    expect(trkMoveBlocks(bent, [0], { by: 3 }, HOW).rows.slice(3).map(rowText)).toEqual(bent.slice(0, 9).map(rowText));
    const round = rows(8, { 0: 'C-7 01 ...', 2: '--- .. 1FF', 3: '--- .. 1FF' }); expect(text(trkMoveBlocks(round, [0], { up: 2 }, HOW).rows)).toEqual({ ...text(round), 0: 'D-7 01 ...' });
  });
  it('is as long in time and as high where the rows are not all as long', () => {
    const each = Array.from({ length: 16 }, (_, i) => (i & 1 ? 4 : 8)), how = { ...HOW, each }, r = trkDrawSlides(rows(16, { 0: 'C-4 01 ...', 10: '=== .. ...' }), [], f(49), [{ from: 3, to: 6, f: f(54) }], how).rows, x = trkMoveBlocks(r, [0], { by: 1 }, how).rows;
    const over = (l: readonly TrkRow[]) => l.reduce((a, c, i) => a + (c.cmd === CMD.up ? 4 * c.arg * each[i] : 0), 0);
    expect([r, x].map(l => Math.abs(over(l) - (f(54) - f(49))) <= 16)).toEqual([true, true]); expect(x.slice(4, 7).map(c => c.arg)).not.toEqual(r.slice(3, 6).map(c => c.arg));
    // (Quantize puts them in place in the same way)
    const q = trkQuantize(x, null, 4, how); expect(q.moved).toBe(1); expect(q.rows.map(rowText)).toEqual(r.map(rowText));
  });
  it('a glide takes as long to a note that is moved', () => {
    const r = rows(16, { 0: 'C-4 01 ...', 4: 'G-4 01 310', 12: '=== .. ...' }), takes = (x: readonly TrkRow[]) => { const b = trkHeard(songOf([x.slice()], [[16, 0]]), 0)[0][1].bends[0]; return Math.round(6 * (b.way[b.way.length - 1][0] - b.way[0][0])); }, was = takes(r);
    for (const up of [12, 5, 1, -3, -12]) { const x = trkMoveBlocks(r, [4], { up }, HOW).rows; expect(Math.abs(takes(x) - was), `${up}`).toBeLessThanOrEqual(up < 0 ? 3 : 1); expect(x.map(c => c.cmd)).toEqual(r.map(c => c.cmd)); }
    // (both moved: they go as far, and as long. One at the same pitch as the note before has no way to go, and its number stays)
    expect(Math.abs(takes(trkMoveBlocks(r, [0, 4], { up: 12 }, HOW).rows) - was)).toBeLessThanOrEqual(1); expect(text(trkMoveBlocks(r, [4], { up: -7 }, HOW).rows)[4]).toBe('C-4 01 310');
    expect(text(trkMoveBlocks(r, [0, 4], { by: 2 }, HOW).rows)[6]).toBe('G-4 01 310'); expect(text(trkMoveBlocks(rows(8, { 0: 'C-4 01 ...', 4: 'G-4 01 300' }), [4], { up: 3 }, HOW).rows)[4]).toBe('A#4 01 300');
  });
  it('goes along with a copy at another pitch', () => {
    const r = trkDrawSlides(rows(32, { 0: 'C-4 01 ...', 8: 'E-4 01 310', 14: '=== .. ...' }), [], f(49), [{ from: 2, to: 6, f: f(51) }], HOW).rows, c = trkCopyBlocks(r, [0, 8], HOW), up = { ...c, blocks: c.blocks.map(b => ({ ...b, note: b.note + 12 })) };
    const x = trkPasteBlocks(r, 16, up, HOW).rows, all = trkHeard(songOf([x], [[32, 0]]), 0)[0], ends = all.map(n => n.bends.map(b => Math.round(trkNoteAt(b.way[b.way.length - 1][1], 'pal')) - n.note));
    expect(ends).toEqual([[2], [0], [2], [0]]); expect(x[18].arg).not.toBe(r[2].arg); const long = (i: number) => { const { way } = all[i].bends[0]; return way[way.length - 1][0] - way[0][0]; }; expect(Math.abs(long(1) - long(3))).toBeLessThan(0.34);
    // (at its own pitch it is the same rows)
    expect(trkPasteBlocks(r, 16, c, HOW).rows.slice(16, 30).map(rowText)).toEqual(r.slice(0, 14).map(rowText));
  });
  it('knows no frequencies where it is not told of them', () => {
    const r = trkDrawSlides(rows(8, { 0: 'C-4 01 ...' }), [], f(49), [{ from: 2, to: 6, f: f(51) }], HOW).rows;
    expect(trkMoveBlocks(r, [0], { up: 12 }, { frames: 6 }).rows.map(x => x.arg)).toEqual(r.map(x => x.arg));
  });
  it('a note in the hand has its commands wherever it goes, and all others theirs', () => {
    for (let seed = 0; seed < 3000; seed++) {
      const d = dice(seed + 9000), s = randomSong(d), scene = d.n(s.scenes.length), ch = d.n(2), cell = s.scenes[scene].cells[ch];
      if (!cell) continue;
      const how = trkRollIn(s, scene, ch), r = s.patterns[cell.pattern].rows, all = trkBlocks(r, how);
      if (!all.length) continue;
      const p = d.of(all), up = d.n(9) - 4, x = trkMoveBlocks(r, [p.row], { up }, how), was = trkEffects(r, how), now = trkEffects(x.rows, how), say = `song ${seed}: ${r.map(rowText).join(', ')} | ${p.row} up ${up} => ${x.rows.map(rowText).join(', ')}`;
      // (only slides of the note itself, and a glide to it, have other numbers)
      for (const e of was) { const y = now.find(z => z.row === e.row); if (e.of !== p.row || e.cmd > CMD.glide) expect(y && [y.cmd, y.arg], say).toEqual([e.cmd, e.arg]); else if (e.cmd === CMD.glide) expect(y && [y.cmd, !y.arg], say).toEqual([CMD.glide, !e.arg]); }
      expect(now.every(e => was.some(y => y.row === e.row)), say).toBe(true);
      expect(was.filter(e => trkShared(e.cmd)).length).toBe(now.filter(e => trkShared(e.cmd)).length);
      expect(trkMoveBlocks(r, [p.row], { up: 0 }, how).rows).toBe(r);
    }
  });
});
