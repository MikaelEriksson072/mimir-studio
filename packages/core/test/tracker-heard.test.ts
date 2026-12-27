/* SidTracker (spec 10.10): what is heard of a scene's channels, held to the engine frame by frame in songs made at random;
 * and with that as the measure, what the piano roll's edits do to all that they are not about. */
import { describe, expect, it } from 'vitest';
import { TrkEngine } from '../src/tracker/engine';
import { TrkPlayer } from '../src/tracker/player';
import { trkHeard, trkRingsIn, trkRingsInto, trkRollIn, trkSampleRows, type TrkHeard } from '../src/tracker/heard';
import {
  trkBlocks, trkBlocksInstrument, trkCopyBlocks, trkDrawBlock, trkDrawSlides, trkEraseBlocks, trkJoinBlocks, trkMoveBlocks, trkPaintBlocks, trkPasteBlocks, trkPutEffects, trkQuantize, trkSetRows, trkSizeBlocks, trkSplitBlock, type TrkRolled, type TrkRollIn,
} from '../src/tracker/roll';
import { CMD, newInstrument, newPattern, newSong, noteName, NOTE_MAX, NOTE_OFF, rowOf, rowText, tidyRow, trkFrame, trkClock, type TrkInstrument, type TrkRow, type TrkSample, type TrkSong } from '../src/tracker/song';
import { longer } from './helpers/roll-longer';
import { dice, INSTRUMENTS, randomRows, randomSong, SAMPLES, type Dice, type Kind } from './helpers/roll-songs';

const rows = (n: number, at: Record<number, string>): TrkRow[] => { const p = newPattern(n).rows; for (const [k, t] of Object.entries(at)) p[+k] = rowOf(t); return p; };
/** a song of scenes: for each its rows and the first voice's pattern (null: none) */
const songOf = (patterns: TrkRow[][], scenes: [number, number | null][], more: Partial<TrkSong> = {}): TrkSong => ({
  ...newSong(), instruments: INSTRUMENTS, patterns: patterns.map(r => ({ name: '', rows: r })), scenes: scenes.map(([n, p]) => ({ name: '', rows: n, cells: [p === null ? null : { pattern: p, transpose: 0 }, null, null, null] })), loop: -1, ...more,
});
/** the frequency register so many frames into the song by what is heard of a note there (`frame`: a place among the rows as
 *  frames), null: a vibrato from before this note goes on, and where in its swing it is is not said */
function pitchOf(h: TrkHeard, x: number, frame: (at: number) => number): number | null {
  let f = h.f;
  for (const b of h.bends) {
    const way = b.way.map(([at, v]): [number, number] => [frame(at), v]);
    if (way[0][0] > x) break;
    f = way[way.length - 1][1];
    for (let i = 1; i < way.length; i++) if (x < way[i][0]) { const [a, v] = way[i - 1], [c, w] = way[i]; f = v + (w - v) * (x - a) / (c - a); break; }
  }
  const s = h.swings.find(w => frame(w.at) <= x && x < frame(w.to));
  if (s?.row === -1) return null;
  let vib = 0;
  if (s) for (let n = x - frame(s.at), left = Math.max(1, s.speed >> 1), up = 1; n > 0; n--) { vib += up * s.by; if (!--left) { left = s.speed; up = -up; } }
  return (((f + vib) % 65536) + 65536) % 65536;
}
const brief = (h: readonly TrkHeard[]) => h.map(x => `${+x.at.toFixed(2)}-${+x.to.toFixed(2)} ${x.note} ${x.ins}${x.tied ? ' tied' : ''}${x.from >= 0 ? ` from ${x.from}` : ''}${x.on ? ' on' : ''}`);

describe('what is heard of a scene', () => {
  it('is what the engine plays, frame by frame', () => {
    interface Inside { gate: Uint8Array; base: Uint8Array; cur: Uint8Array }
    let said = 0, unsaid = 0, round = 0;
    for (let seed = 0; seed < 500; seed++) {
      const s = randomSong(dice(seed), { speeds: true }), e = new TrkEngine(s), x = e as unknown as Inside, nv = s.sids * 3, lines = s.scenes.reduce((n, q) => n + q.rows, 0), starts: number[] = [], heard = s.scenes.map((_, q) => trkHeard(s, q));
      const gates: number[][] = [], bases: number[][] = [], curs: number[][] = [], hits: number[] = [], freqs: number[][] = [];
      e.play();
      let over = Infinity, serial = -1;
      for (let f = 0; starts.length <= lines && f < 5000; f++) {
        if (e.count === 0) starts.push(f);
        if (over <= f) { e.sampleOver(serial); over = Infinity; }
        e.tick();
        if (e.digi.serial !== serial) { serial = e.digi.serial; over = e.digi.sample < 0 ? Infinity : f + trkSampleRows(s, e.digi.sample + 1, e.digi.note, 1); }
        gates.push([...x.gate.slice(0, nv)]); bases.push([...x.base.slice(0, nv)]); curs.push([...x.cur.slice(0, nv)]); freqs.push(Array.from({ length: nv }, (_, v) => e.regs[0][v * 7] | (e.regs[0][v * 7 + 1] << 8))); hits.push(over <= f + 1 ? -1 : e.digi.sample);
      }
      const end = starts[lines];
      for (let ch = 0; ch <= nv; ch++) {
        const on = new Uint8Array(end), quiet: number[] = [], say = (f: number) => `song ${seed}, channel ${ch}, frame ${f}`;
        let row = 0;
        s.scenes.forEach((q, i) => {
          const frame = (at: number): number => { const k = row + Math.floor(at + 1e-9); return k >= lines ? end : Math.round(starts[k] + (at - Math.floor(at + 1e-9)) * (starts[k + 1] - starts[k])); };
          for (const h of heard[i][ch]) {
            const from = frame(h.at), to = Math.min(frame(q.rows), frame(h.to));
            on.fill(1, from, to);
            // (and its pitch goes where the rows take it, up to the next note)
            if (ch < nv) {
              // (a slide goes on from the one before it, and that is so where the register has gone round too)
              let came = h.f; for (const { way, row, last } of h.bends) { if (last < row) throw new Error(`${say(from)}: a slide of ${row} to ${last}`); if (way[0][1] !== came) throw new Error(`${say(from)}: a slide from ${way[0][1]}, where ${came} was come to`); came = way[way.length - 1][1]; if (came !== (came & 0xffff)) round++; } expect(h.f).toBe(h.f & 0xffff);
              const next = heard[i][ch][heard[i][ch].indexOf(h) + 1], until = next ? frame(next.at) : frame(q.rows);
              for (let f = from; f < until; f++) { const p = pitchOf(h, f, frame); if (p === null) unsaid++; else if (p !== freqs[f][ch]) throw new Error(`${say(f)}: ${p} by the rows, ${freqs[f][ch]} played`); else said++; }
            }
            if (h.from < 0 && !h.tied && (ch === nv || INSTRUMENTS[h.ins - 1].restart !== 'legato')) quiet.push(from);
            if (h.from >= 0 || to <= from) continue;
            if (ch < nv) expect([bases[from][ch] + 1, curs[from][ch]], say(from)).toEqual([h.note, h.ins]); else expect(hits[from], say(from)).toBe(h.ins - 1);
          }
          row += q.rows;
        });
        // (two frames before a note that begins anew the gate is let go)
        if (ch < nv) for (const f of quiet) on.fill(0, Math.max(0, f - 2), f);
        // (and those before the song goes round, or is over, are its next note's)
        for (let f = 0; f < end - 2; f++) if (ch < nv ? gates[f][ch] !== on[f] : hits[f] >= 0 !== !!on[f] && hits[f + 1] >= 0 !== !!on[f] && hits[f - 1] >= 0 !== !!on[f]) throw new Error(`${say(f)}: ${on[f]} by the rows`);
      }
    }
    expect(said).toBeGreaterThan(20 * unsaid); expect(round).toBeGreaterThan(20);
  });
  it('goes round in a scene that is longer than the pattern, and is broken off in one that is shorter', () => {
    const a = rows(4, { 0: 'C-4 01 ...', 2: '=== .. ...', 3: 'E-4 01 ...' });
    expect(brief(trkHeard(songOf([a], [[10, 0]]), 0)[0])).toEqual(['0-2 49 1', '3-4 53 1', '4-6 49 1', '7-8 53 1', '8-10 49 1 on']);
    expect(trkHeard(songOf([a], [[10, 0]]), 0)[0].map(h => [h.row, h.round])).toEqual([[0, 0], [3, 0], [0, 1], [3, 1], [0, 2]]);
    expect(brief(trkHeard(songOf([rows(8, { 0: 'C-4 01 ...', 6: '=== .. ...' })], [[4, 0]]), 0)[0])).toEqual(['0-4 49 1 on']);
  });
  it('has the note that sounds on from the scene before, to where it is cut or another one begins', () => {
    const last = rows(8, { 4: 'C-4 02 ...' });
    const s = songOf([last, rows(8, { 3: '--- .. E03', 6: 'D-4 01 ...' }), rows(8, {})], [[8, 0], [8, 1], [8, 0], [8, 2], [8, null]]);
    expect(brief(trkHeard(s, 1)[0])).toEqual(['0-3.5 49 2 from 0', '6-8 51 1 on']);
    expect(brief(trkHeard(s, 2)[0])).toEqual(['0-4 51 1 from 1', '4-8 49 2 on']);
    // (through a scene with a pattern that says nothing; and let go where there is none)
    expect([brief(trkHeard(s, 3)[0]), brief(trkHeard(s, 4)[0])]).toEqual([['0-8 49 2 from 2 on'], []]);
    expect([0, 1, 2, 3, 4].map(q => trkRingsInto(s, q, 0)?.note ?? 0)).toEqual([0, 49, 51, 49, 49]);
    expect([0, 1, 2].map(p => trkRingsIn(s, p))).toEqual([true, true, true]);
    expect(trkRingsIn(songOf([last, rows(8, {})], [[8, 0], [8, 0]]), 0)).toBe(false);
    // (as the song goes round; and where a scene breaks the pattern itself off)
    expect(trkRingsIn(songOf([last, rows(8, { 0: '=== .. ...' })], [[8, 1], [8, 0]], { loop: 0 }), 1)).toBe(true);
    expect(trkRingsIn(songOf([rows(8, { 4: 'C-4 02 ...', 7: '=== .. ...' })], [[14, 0], [8, 0]]), 0)).toBe(true);
  });
  it('knows notes that go on from the one before, late ones, those a cell moves, and what a cut leaves', () => {
    const s = songOf([rows(16, { 0: 'C-4 02 ...', 4: 'E-4 01 308', 6: 'G-4 03 ...', 8: 'C-4 01 C03', 10: '--- .. E00', 12: 'D-4 01 E00', 14: 'D-4 .. 300' })], [[16, 0]]);
    s.scenes[0].cells[0]!.transpose = 12;
    expect(brief(trkHeard(s, 0)[0])).toEqual(['0-4 61 2', '4-6 65 2 tied', '6-8.5 68 3 tied', '8.5-10 61 1', '12-12 63 1', '14-16 63 1 on']);
    // (one that is cut in the very frame in which one played legato begins goes on into it)
    expect(['E05', 'E06'].map(c => brief(trkHeard(songOf([rows(8, { 0: 'C-4 01 ...', 3: `--- .. ${c}`, 4: 'D-4 03 ...' })], [[8, 0]]), 0)[0]))).toEqual([['0-3.83 49 1', '4-8 51 3 on'], ['0-4 49 1', '4-8 51 3 tied on']]);
  });
  it('has the samples as long as they are, and in rows as long as the song has them there', () => {
    const s = songOf([rows(16, { 0: 'C-4 01 ...', 4: 'C-5 02 ...', 8: 'C-4 03 ...', 12: '=== .. ...', 14: 'C-4 09 ...' })], [[16, null]], { samples: SAMPLES });
    s.scenes[0].cells[3] = { pattern: 0, transpose: 0 };
    const row = 6 * trkFrame(s) / trkClock(s), [a, b, c] = trkHeard(s, 0)[3];
    expect([a.to, b.to - 4, c.to]).toEqual([expect.closeTo(600 / 8000 / row, 1), expect.closeTo(Math.min(4, 9000 / 8000 / 2 / row), 1), 12]);
    expect(trkHeard(s, 0)[3].length).toBe(3);
    // (a crash rings on into the scene after)
    const t = songOf([rows(8, { 7: 'C-5 02 ...' }), rows(8, {})], [[8, null], [8, null]], { samples: SAMPLES });
    t.scenes.forEach((q, i) => { q.cells[3] = { pattern: i, transpose: 0 }; });
    expect(trkHeard(t, 1)[3]).toMatchObject([{ at: 0, note: 61, ins: 2, from: 0, on: false }]); expect(trkRingsIn(t, 1)).toBe(false);
  });
  it('has a sample as long as the player makes it, at high notes too', () => {
    for (const rate of [8000, 4000]) for (const note of [37, 49, 56, 61, 73]) {
      const s: TrkSong = { ...songOf([rows(64, { 0: `${noteName(note)} 01 ...` })], [[64, null]]), samples: [{ ...SAMPLES[0], pcm: new Int8Array(4000).fill(50), to: 4000, rate }] };
      s.scenes[0].cells[3] = { pattern: 0, transpose: 0 };
      const p = new TrkPlayer(s, 8000), heard: number[] = [];
      p.engine.play();
      for (let f = 0; f < 200; f++) { p.run(trkFrame(s)); if (p.engine.digi.sample >= 0) heard.push(f); }
      expect(Math.abs(heard.length - trkSampleRows(s, 1, note, 1)), `rate ${rate} note ${note}`).toBeLessThanOrEqual(2);
      expect(trkHeard(s, 0)[3][0].to).toBeCloseTo(trkSampleRows(s, 1, note, 6), 1);
    }
  });
  it('goes to the first instrument where a row has a number that there is none of', () => {
    expect(brief(trkHeard(songOf([rows(16, { 0: 'C-4 02 ...', 4: 'D-4 09 ...', 8: 'E-4 .. ...' })], [[16, 0]]), 0)[0])).toEqual(['0-4 49 2', '4-8 51 1', '8-16 53 1 on']);
  });
  it('knows the instrument a voice has as a scene begins: of the note that sounds, or the last that was named', () => {
    const s = songOf([rows(16, { 0: 'C-4 02 ...' }), rows(16, { 0: '=== 03 ...' }), rows(16, { 8: 'D-4 .. ...' }), rows(16, {})], [[16, 3], [16, 0], [16, 3], [16, 1], [16, 2], [16, 3]], { instruments: ['a', 'b', 'c'].map(n => newInstrument(n)) });
    expect(s.scenes.map((_, i) => trkRollIn(s, i, 0).before)).toEqual([undefined, 1, 2, 2, 3, 3]);
    expect(trkRollIn({ ...s, patterns: s.patterns.map((p, i) => (i ? p : { ...p, rows: rows(16, { 0: 'C-4 02 ...', 8: '--- 03 ...' }) })) }, 2, 0).before).toBe(2);
  });
  it('knows how long the row lasts that a pattern ends with, where that is shortest', () => {
    const open = { 0: 'C-4 01 ...' }, last = (scenes: [number, number | null][], speed: [number, number], more: Record<number, string> = {}) => trkRollIn(songOf([rows(16, open), rows(16, more), rows(5, {})], scenes, { speed }), 0, 0).last;
    // (every other row is long and the next one short)
    expect(last([[16, 0]], [8, 4])).toBe(4); expect(last([[16, 0]], [4, 8])).toBe(8);
    // (played another time from an odd row on, or for more rounds, or broken off)
    expect(last([[16, 0], [5, 2], [16, 0]], [4, 8])).toBe(4); expect(last([[16, 0], [32, 0]], [8, 4])).toBe(4); expect(last([[16, 0], [7, 0]], [4, 8])).toBe(4); expect(last([[16, 0], [7, 1]], [4, 8])).toBe(8);
    // (and in a scene that has another speed)
    expect(last([[16, 0], [16, 1], [16, 0]], [6, 6], { 0: '--- .. F03' })).toBe(3);
  });
});

/** an instrument is named before the first note, or with it: it does not have one from before the pattern */
const isNamed = (r: readonly TrkRow[]): boolean => { const k = r.findIndex(x => x.ins); return k >= 0 && k <= r.findIndex(x => x.note > 0 && x.note !== NOTE_OFF); };
/** the song after an edit of the pattern a scene has for a channel */
const edited = (s: TrkSong, scene: number, ch: number, f: (r: readonly TrkRow[], how: TrkRollIn) => TrkRolled): { song: TrkSong; did: TrkRolled } => {
  const p = s.scenes[scene].cells[ch]!.pattern, did = f(s.patterns[p].rows, trkRollIn(s, scene, ch));
  return { song: trkSetRows(s, p, did.rows), did };
};

describe('an edit in the roll, heard in the whole song', () => {
  const EDITS: Record<string, (d: Dice, r: readonly TrkRow[], at: number[], how: TrkRollIn) => TrkRolled> = {
    move: (d, r, at, how) => trkMoveBlocks(r, at, { by: d.n(9) - 4, up: d.n(9) - 4 }, how),
    longer: (d, r, at, how) => longer(r, at, d.n(9) - 4, how),
    size: (d, r, at, how) => trkSizeBlocks(r, at, d.n(8) || null, how),
    erase: (_, r, at, how) => trkEraseBlocks(r, at, how),
    draw: (d, r, _, how) => trkDrawBlock(r, { row: d.n(Math.min(r.length, how.played!)), rows: 1 + d.n(6), note: 40 + d.n(9), ins: 1 + d.n(3) }, how),
    paint: (d, r, _, how) => trkPaintBlocks(r, { row: d.n(Math.min(r.length, how.played!)), rows: 1 + d.n(2), note: 40, ins: 1 + d.n(3) }, 1 + d.n(4), d.n(16), how),
    split: (d, r, at, how) => trkSplitBlock(r, at[0], at[0] + 1 + d.n(5), how),
    join: (_, r, at, how) => trkJoinBlocks(r, at, how),
    instrument: (d, r, at, how) => trkBlocksInstrument(r, at, 1 + d.n(3), how),
    paste: (d, r, at, how) => trkPasteBlocks(r, d.n(Math.min(r.length, how.played!)), trkCopyBlocks(r, at, how), how),
    quantize: (d, r, at, how) => trkQuantize(r, d.p(0.5) ? at : null, d.of([1, 2, 4]), how),
    effect: (d, r, at, how) => {
      // (a command on a row of each, or taken from it; a glide only as a note begins)
      const rows = trkBlocks(r, how).filter(b => at.includes(b.row)), put = rows.map(b => { const row = b.row + d.n(b.rows), cmd = d.of([0, 0, CMD.up, CMD.down, CMD.vibrato, CMD.ad, CMD.sr, CMD.wave, CMD.pulse, CMD.late, CMD.cut, ...(row === b.row ? [CMD.glide, CMD.glide] : [])]); return { row, cmd, arg: cmd && d.n(12) }; });
      return { ...trkPutEffects(r, put, how), at };
    },
    slide: (d, r, at, how) => {
      const b = trkBlocks(r, how).find(x => x.row === at[0])!, f = how.freq!, from = b.row + d.n(b.rows), was = r.flatMap((x, i) => (i >= b.row && i < b.row + b.rows && (x.cmd === CMD.up || x.cmd === CMD.down) ? [i] : []));
      return { ...trkDrawSlides(r, was, f[b.note - 1], [{ from, to: from + 1 + d.n(b.row + b.rows - from), f: f[b.note - 1 + d.n(15) - 7], late: d.p(0.5) }], how), at: [at[0]] };
    },
  };
  /** the blocks and those they glide from: these have their instrument */
  const heads = (list: { row: number; tied: boolean }[], at: number[]) => at.flatMap(r => { let k = list.findIndex(b => b.row === r); const out = [r]; while (k > 0 && list[k].tied) out.push(list[--k].row); return out; });
  /** a song at random with a pattern to edit, and blocks of it to hold */
  const setting = (seed: number, kind: Kind, ch: (d: Dice) => number) => {
    const d = dice(seed), s = randomSong(d, kind), scene = d.n(s.scenes.length), c = ch(d), cell = s.scenes[scene].cells[c];
    if (!cell) return null;
    const how = trkRollIn(s, scene, c), all = trkBlocks(s.patterns[cell.pattern].rows, how).filter(b => b.row < how.played!), many = 1 + d.n(3), first = d.n(Math.max(1, all.length));
    return { d, s, scene, c, pattern: cell.pattern, at: all.slice(first, first + many).map(b => b.row) };
  };
  for (const [name, run] of Object.entries(EDITS)) it(`${name}: all that is not held starts, sounds and ends as it did, in every scene that has the pattern`, () => {
    for (let seed = 0; seed < 900; seed++) {
      const at = setting(seed * 7 + 1, { speeds: seed % 3 === 0 }, d => d.n(2));
      if (!at || (!at.at.length && name !== 'draw' && name !== 'paint')) continue;
      const { d, s, scene, c, pattern } = at, was = s.patterns[pattern].rows, before = trkBlocks(was, trkRollIn(s, scene, c));
      const { song, did } = edited(s, scene, c, (r, how) => run(d, r, at.at, how)), now = song.patterns[pattern].rows, after = trkBlocks(now, trkRollIn(song, scene, c));
      const say = () => `song ${seed * 7 + 1}: ${was.map(rowText).join(', ')} | ${at.at} => ${now.map(rowText).join(', ')} | ${did.at}`;
      // (rows a song can have, and the same one where nothing changed)
      expect(now.map(tidyRow), say()).toEqual(now);
      if (did.rows === was) { expect(song).toBe(s); continue; }
      const hand = new Set([...(name === 'draw' || name === 'paint' || name === 'paste' ? [] : name === 'quantize' ? before.map(b => b.row) : name === 'instrument' ? heads(before, at.at) : at.at)]), new_ = new Set(did.at), chain = new Set<number>(), gone = new Set<number>();
      // a note whose neighbour before it was held, moved, or is another one now may begin in another way, and glides after it have another's instrument
      const follows = (list: typeof before, held: Set<number>) => list.forEach((b, i) => { const a = list[i - 1]; if (a && (held.has(a.row) || chain.has(a.row)) && (b.tied || was[b.row].cmd === CMD.glide || now[b.row]?.cmd === CMD.glide || b.ins === 3)) chain.add(b.row); });
      const other = new Set(after.filter((b, i) => { const a = after[i - 1], x = before.findIndex(y => y.row === b.row), y = before[x - 1]; return x >= 0 && (a?.row !== y?.row || (a && y && a.row + a.rows !== y.row + y.rows)); }).map(b => b.row));
      follows(before, hand); follows(after, new_); follows(after, other); for (const r of other) chain.add(r);
      // (the first one follows the last as the pattern goes round)
      const ties = (b?: { row: number; ins: number }) => !!b && (was[b.row].cmd === CMD.glide || now[b.row].cmd === CMD.glide || b.ins === 3), round = ties(before[0]) || ties(after[0]);
      if (round) { if (before[0]) { chain.add(before[0].row); follows(before, new Set([before[0].row])); } for (const l of [before, after]) if (l.length) chain.add(l[l.length - 1].row); }
      for (const b of before) if (!hand.has(b.row) && !after.some(x => x.row === b.row && !new_.has(x.row))) gone.add(b.row);
      if (name === 'draw' || name === 'paint' || name === 'paste') for (const r of gone) expect(new_.has(r) || name !== 'draw', say()).toBe(true);
      s.scenes.forEach((q, i) => {
        const a = trkHeard(s, i), b = trkHeard(song, i);
        for (let ch = 0; ch < 3; ch++) {
          if (q.cells[ch]?.pattern !== pattern) {
            // another pattern: only what sounds on into it from this one can be another
            const own = (h: TrkHeard[], ties: Set<number>) => h.filter(x => x.from < 0).map(x => (ties.has(x.at) ? [x.at, x.note] : [x.at, x.note, x.to, named ? x.ins : 0]));
            const r = q.cells[ch] ? s.patterns[q.cells[ch]!.pattern].rows : [], named = isNamed(r), ties = new Set([...a[ch], ...b[ch]].filter(x => x.tied).map(x => x.at));
            expect(own(b[ch], ties), say()).toEqual(own(a[ch], ties));
            continue;
          }
          for (const x of a[ch]) {
            if (x.from >= 0 || hand.has(x.row) || gone.has(x.row)) continue;
            const y = b[ch].find(z => z.from < 0 && z.round === x.round && z.row === x.row);
            expect(y, `${say()} scene ${i}: row ${x.row} is gone`).toBeDefined();
            expect([y!.at, y!.note], `${say()} scene ${i}: row ${x.row}`).toEqual([x.at, x.note]);
            const first = [was, now].some(l => l.slice(0, x.row + 1).every(r => !r.ins)) || !isNamed(was) && x.tied;
            if (!chain.has(x.row) && !first) expect([y!.ins, y!.tied], `${say()} scene ${i}: row ${x.row}`).toEqual([x.ins, x.tied]);
            // no longer than it was, but where the next one still goes on from it; and shorter only where another one begins
            const next = b[ch][b[ch].indexOf(y!) + 1];
            // (a late one lets the one before it sound until it starts: a part of a row more, or less when it is gone)
            const k = after.findIndex(b => b.row === x.row), part = [was, now].some(l => l.some(r => r.cmd === CMD.late)) ? 1 : 1e-6;
            if (chain.has(x.row) || after[k + 1]?.tied) continue;
            if (y!.to > x.to + part && !(next && next.tied && next.at <= y!.to + 1e-6)) throw new Error(`${say()} scene ${i}: row ${x.row} is longer, ${x.to} to ${y!.to}`);
            if (y!.to < x.to - part && !(next && next.at <= y!.to + 0.5)) throw new Error(`${say()} scene ${i}: row ${x.row} is shorter, ${x.to} to ${y!.to}`);
          }
        }
      });
    }
  });
  it('erase: nothing sounds anywhere where nothing sounded', () => {
    for (let seed = 0; seed < 1500; seed++) {
      const at = setting(seed * 5 + 2, { ties: false }, d => d.n(2));
      if (!at?.at.length) continue;
      const { s, scene, c } = at, { song, did } = edited(s, scene, c, (r, how) => trkEraseBlocks(r, at.at, how));
      s.scenes.forEach((q, i) => { const a = trkHeard(s, i), b = trkHeard(song, i); for (let ch = 0; ch < 3; ch++) for (const y of b[ch]) for (let t = y.at + 0.01; t < y.to - 0.34; t += 0.25) if (!a[ch].some(x => x.at <= t && t < x.to)) throw new Error(`song ${seed * 5 + 2} scene ${i} voice ${ch} at ${t}: ${s.patterns[at.pattern].rows.map(rowText).join(', ')} | ${at.at} => ${did.rows.map(rowText).join(', ')}`); });
    }
  });
  it('draw: a block is heard on the rows it was drawn on, and on no other', () => {
    for (let seed = 0; seed < 1500; seed++) {
      const at = setting(seed * 3, {}, d => d.n(2));
      if (!at) continue;
      const { d, s, scene, c, pattern } = at, n = Math.min(s.patterns[pattern].rows.length, s.scenes[scene].rows), row = d.n(n), long = 1 + d.n(6), { song, did } = edited(s, scene, c, (r, how) => trkDrawBlock(r, { row, rows: long, note: 60, ins: 1 }, how));
      expect(did.at).toEqual([row]);
      const next = trkBlocks(did.rows, trkRollIn(song, scene, c)).find(b => b.row > row)?.row ?? n, end = Math.min(n, row + long, next), h = trkHeard(song, scene)[c].find(x => x.from < 0 && x.row === row && x.round === 0)!;
      // (where its last row has a command for more than the voice there is no room to end it)
      // (and one that comes late lets it sound until then)
      if ((end === n && did.rows[n - 1].cmd !== CMD.cut) || did.rows[end]?.cmd === CMD.late) continue;
      expect([h.at, h.to <= end + 1e-6 && h.to > end - 1], `song ${seed * 3}: ${did.rows.map(rowText).join(', ')}`).toEqual([row, true]);
    }
  });
  it('a move there and back over rows where nothing sounds gives the same rows', () => {
    let n = 0;
    for (let seed = 0; seed < 4000; seed++) {
      const d = dice(seed), len = 24, r = newPattern(len).rows, row = 4 + d.n(8), long = 1 + d.n(4);
      r[row] = tidyRow({ note: 40, ins: 1, cmd: d.of([0, CMD.vibrato, CMD.wave]), arg: 0x21 }); r[row + long] = { note: NOTE_OFF, ins: 0, cmd: 0, arg: 0 }; r[0] = tidyRow({ note: 45, ins: 2, cmd: 0, arg: 0 }); r[2] = { note: NOTE_OFF, ins: 0, cmd: 0, arg: 0 };
      const by = d.n(9) - 2, there = trkMoveBlocks(r, [row], { by }), back = trkMoveBlocks(there.rows, there.at, { by: -by });
      expect(back.rows.map(rowText)).toEqual(r.map(rowText)); n++;
    }
    expect(n).toBe(4000);
  });
  it('the samples\' channel: the hits that are not held start where they did, with the same sample', () => {
    for (const [name, run] of Object.entries(EDITS)) for (let seed = 0; seed < 250; seed++) {
      const at = setting(seed * 11 + 3, {}, () => 3);
      if (!at || (!at.at.length && name !== 'draw' && name !== 'paint')) continue;
      const { d, s, scene, pattern } = at, { song, did } = edited(s, scene, 3, (r, how) => run(d, r, at.at, how)), was = s.patterns[pattern].rows, now = song.patterns[pattern].rows;
      expect(now.map(tidyRow)).toEqual(now);
      const named = isNamed(was.map(r => (r.note ? r : { ...r, ins: 0 }))), hits = (x: TrkSong, i: number, not: ReadonlySet<number>) => trkHeard(x, i)[3].filter(h => h.from < 0 && !not.has(h.row)).map(h => (named ? [h.at, h.note, h.ins] : [h.at, h.note]));
      const hand = new Set([...did.at, ...(name === 'quantize' ? was.keys() : at.at), ...was.flatMap((r, i) => (r.note && (!now[i].note || now[i].note === NOTE_OFF) ? [i] : []))]);
      s.scenes.forEach((q, i) => { if (q.cells[3]?.pattern === pattern) expect(hits(song, i, hand), `song ${seed * 11 + 3} ${name}: ${was.map(rowText).join(', ')} | ${at.at} => ${now.map(rowText).join(', ')}`).toEqual(hits(s, i, hand)); });
    }
  });
});

describe('an edit as the song plays', () => {
  it('leaves no note to sound that the song has not there any more', () => {
    let sounding = 0, hung = 0;
    for (let seed = 0; seed < 5000; seed++) {
      const d = dice(seed * 13 + 5), s = randomSong(d), e = new TrkEngine(s), x = e as unknown as { gate: Uint8Array; next: TrkRow[] }, ch = d.n(2), to = 3 + d.n(s.scenes.reduce((n, q) => n + q.rows, 0) * s.speed[0]);
      e.play();
      for (let f = 0; f < to; f++) e.tick();
      const scene = e.row === 0 ? (e.scene + s.scenes.length - 1) % s.scenes.length : e.scene, cell = s.scenes[scene].cells[ch];
      if (e.ended || !cell || cell.pattern !== e.place(ch)?.pattern || !x.gate[ch]) continue;
      const how = trkRollIn(s, scene, ch), was = s.patterns[cell.pattern].rows, all = trkBlocks(was, how).filter(b => b.row < how.played!);
      if (!all.length) continue;
      const at = [d.of(all).row], did = [() => trkEraseBlocks(was, at, how), () => longer(was, at, -1 - d.n(6), how), () => trkMoveBlocks(was, at, { by: d.n(13) - 6 }, how)][d.n(3)](), now = trkSetRows(s, cell.pattern, did.rows);
      if (now === s) continue;
      // the same song as it is now, played from its start to the same frame: until a note begins, no gate is on that is not on there
      const o = new TrkEngine(now);
      o.play();
      for (let f = 0; f < to; f++) o.tick();
      e.setSong(now); sounding++;
      let n = 0;
      for (let f = 0; f < 300; f++) { e.tick(); o.tick(); if (e.count === e.rowFrames - 1 && x.next[ch].note) break; if (x.gate[ch] && !(o as unknown as { gate: Uint8Array }).gate[ch]) n++; }
      if (n > 2 * s.speed[0]) hung++;
    }
    expect(sounding).toBeGreaterThan(1000); expect(hung).toBeLessThan(3);
  });
  it('nor in a part of a scene that goes round', () => {
    let sounding = 0, hung = 0;
    for (let seed = 0; seed < 5000; seed++) {
      const d = dice(seed * 17 + 3), s = randomSong(d), scene = d.n(s.scenes.length), { rows, cells } = s.scenes[scene], from = d.n(rows - 1), span = { from, to: Math.min(rows, from + 2 + d.n(6)) }, ch = d.n(2);
      const play = (q: TrkSong, frames: number) => { const e = new TrkEngine(q); e.play(scene, from, true, span); for (let f = 0; f < frames; f++) e.tick(); return e as unknown as Omit<TrkEngine, 'x'> & { gate: Uint8Array; next: TrkRow[] }; };
      const to = 3 + d.n((span.to - from) * 3 * s.speed[0]), e = play(s, to), cell = cells[ch];
      if (!e.span || !cell || !e.gate[ch]) continue;
      const how = trkRollIn(s, scene, ch), was = s.patterns[cell.pattern].rows, all = trkBlocks(was, how).filter(b => b.row < how.played!);
      if (!all.length) continue;
      const at = [d.of(all).row], did = [() => trkEraseBlocks(was, at, how), () => longer(was, at, -1 - d.n(6), how), () => trkMoveBlocks(was, at, { by: d.n(13) - 6 }, how)][d.n(3)](), now = trkSetRows(s, cell.pattern, did.rows);
      if (now === s) continue;
      const o = play(now, to);
      e.setSong(now); sounding++;
      let n = 0;
      for (let f = 0; f < 300; f++) { e.tick(); o.tick(); if (e.count === e.rowFrames - 1 && e.next[ch].note) break; if (e.gate[ch] && !o.gate[ch]) n++; }
      if (n > 2 * s.speed[0]) hung++;
    }
    expect(sounding).toBeGreaterThan(500); expect(hung).toBe(0);
  });
  it('knows the pitches of a cell that is moved', () => {
    const s = songOf([rows(8, { 0: 'B-6 01 ...', 2: 'G-0 01 ...' })], [[8, 0]]);
    s.scenes[0].cells[0]!.transpose = 5;
    expect(trkMoveBlocks(s.patterns[0].rows, [0], { up: 40 }, trkRollIn(s, 0, 0)).rows[0].note).toBe(NOTE_MAX - 5);
    s.scenes[0].cells[0]!.transpose = -5;
    expect(trkMoveBlocks(s.patterns[0].rows, [2], { up: -5 }, trkRollIn(s, 0, 0)).rows[2].note).toBe(6);
  });
});
