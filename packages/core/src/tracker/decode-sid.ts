/* A .sid that SidTracker made, read back into a song (spec 10.10). The player has a signature after its two jumps, and
 * the address of a list of where its tables are; export-tables.ts tells what is in them.
 *
 * The song plays the same as the one it was made from, register by register. What the player has no use for is not in
 * the file: the names of instruments, patterns, scenes and samples, what no scene played, a pattern's rows after the
 * end of its scene, the filter settings of instruments that go past it. The scenes are found again as the longest
 * stretches in which every channel has one pattern going round. A pattern's movements are lines through what they are in each
 * frame. One that was played in more tempos than one is as many in the file, each with a stream of its own: they are one
 * again where they do not say two things of the same place.
 */
import { psidTextOf } from '../c64/psid';
import { trkFramePlaces, trkMovesOfFrames, trkReadStream, type TrkLaneFrames } from './export-moves';
import { FILTER_JOIN, INS, LAST_HANDLE, MORE, ORDER_LOOP, ORDER_REPEAT, PACK, TRK_PLAYER_BEND, TRK_PLAYER_MORE, TRK_PLAYER_MOVES, TRK_PLAYER_NEWEST, TRK_PLAYER_PARTS, TRK_PLAYER_STEP_FILTERS, TRK_PLAYER_VERSION, TRK_SIGNATURE, trkLastHandle } from './export-tables';
import { ROW_PARTS, TRK_MOVE_KINDS, type TrkMoves } from './moves';
import {
  BEND_MAX, CMD, newInstrument, NOTE_OFF, PATTERN_ROWS_MAX, PATTERNS_MAX, SCENE_ROWS_MAX, SCENES_MAX, SECOND_SID, tidySong, trkVoices,
  type TrkCell, type TrkCurve, type TrkInstrument, type TrkRow, type TrkSample, type TrkScene, type TrkSong, type TrkStep,
} from './song';

const signed = (v: number) => (v >= 0x8000 ? v - 0x10000 : v), signed8 = (v: number) => (v >= 0x80 ? v - 0x100 : v);

/** a stretch of a channel: a pattern once through (`raw`: which it is in the file, where one that was played in more tempos
 *  than one is as many) */
interface Piece { from: number; rows: number; pattern: number; raw: number; transpose: number }
/** what is moved at places of a pattern: for each kind there is its value (null: nothing), and what the filter's have beside it */
type Spots = Map<number, readonly (number | null)[]>;

/** the piece of a channel that has a row */
function pieceAt(c: readonly Piece[], row: number): number {
  let lo = 0, hi = c.length;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m].from <= row) lo = m; else hi = m; }
  return lo;
}

/** The song of a .sid file SidTracker made; null when the file is another's (or is damaged). */
export function trkFromSid(sid: Uint8Array): TrkSong | null {
  try { return decode(sid); } catch { return null; }
}

function decode(sid: Uint8Array): TrkSong | null {
  if (sid.length < 0x90 || !(sid[0] === 0x50 || sid[0] === 0x52) || sid[1] !== 0x53 || sid[2] !== 0x49 || sid[3] !== 0x44) return null;
  let at = (sid[6] << 8) | sid[7], load = (sid[8] << 8) | sid[9];
  if (!load) { load = sid[at] | (sid[at + 1] << 8); at += 2; }
  const need = (ok: boolean) => { if (!ok) throw new Error('not a SidTracker file'); };
  const b = (a: number): number => { const i = a - load + at; need(a >= load && i < sid.length); return sid[i]; }, w = (a: number) => b(a) | (b(a + 1) << 8);
  for (let i = 0; i < TRK_SIGNATURE.length; i++) if (sid[at + 6 + i] !== TRK_SIGNATURE.charCodeAt(i)) return null;
  const version = sid[at + 11];
  if (version < TRK_PLAYER_VERSION || version > TRK_PLAYER_NEWEST) return null;

  // ---- where all is
  let p = w(load + 12);
  const byte = () => b(p++), word = () => { p += 2; return w(p - 2); };
  const flags = byte(), speed: [number, number] = [byte(), byte()], volume = byte(), beat = byte(), bar = byte();
  const nIns = byte(), nSteps = byte(), nPulse = byte(), nCut = byte(), nPat = byte(), nSmp = byte();
  const address2 = word(), insAt = word(), stepAt = word(), pulseAt = word(), cutAt = word(), orderAt = word(), patAt = word(), smpAt = word();
  // the steps and the curves are in one table each, or in more
  const more = version >= TRK_PLAYER_MORE ? byte() : version === TRK_PLAYER_PARTS ? MORE.parts : 0, inParts = (more & MORE.parts) !== 0;
  const tables = (n: number, from: number, parts = inParts) => { const list = [{ n, from }]; if (parts) for (let k = byte(); k > 0; k--) list.push({ n: byte(), from: word() }); return list; };
  const stepTables = tables(nSteps, stepAt), pulseTables = tables(nPulse, pulseAt), cutTables = tables(nCut, cutAt);
  // (the pitch curves' say it themselves)
  const bends = version === TRK_PLAYER_BEND || (more & MORE.bend) !== 0, bendTables = bends ? tables(byte(), word(), true) : [];
  // the movements: what there is a lane for, and the streams
  const lanes = version >= TRK_PLAYER_MOVES ? byte() : 0, nStream = lanes ? byte() : 0, streamAt = lanes ? word() : 0, kinds = TRK_MOVE_KINDS.filter((_, i) => (lanes >> i) & 1);
  const stepFilters = version >= TRK_PLAYER_STEP_FILTERS;
  const sids: 1 | 2 = flags & 1 ? 2 : 1, clock = flags & 2 ? 'ntsc' : 'pal', vibrato = (flags & 4) !== 0, filter = (flags & 8) !== 0, sampleChannel = (flags & 16) !== 0, ends = (flags & 32) !== 0;
  const nv = trkVoices({ sids });

  // ---- the instruments
  const curve = (first: number, kind: 'pulse' | 'cutoff' | 'bend', part: number): TrkCurve => {
    const tables = kind === 'cutoff' ? cutTables : kind === 'bend' ? bendTables : pulseTables;
    need(part < tables.length);
    const { from: base, n } = tables[part], up = kind === 'cutoff' ? 5 : kind === 'bend' ? 6 : 4, max = kind === 'cutoff' ? 0x7ff : kind === 'bend' ? BEND_MAX : 0xfff, min = kind === 'bend' ? -BEND_MAX : 0;
    const seg = (i: number) => {
      need(i < n);
      const [lo, hi, al, ah, left, next] = [0, 1, 2, 3, 4, 5].map(k => b(base + k * n + i));
      return kind === 'bend' ? { v: signed8(hi) * 32 + (lo >> 3), add: signed8(ah) * 0x800 + (al << 3) + (lo & 7), left, next } : kind === 'cutoff' ? { v: (lo | (hi << 8)) >> 5, add: al | (ah << 8), left, next } : { v: lo | ((hi & 15) << 8), add: (hi >> 4) | (al << 4) | (ah << 12), left, next };
    };
    const points: TrkCurve['points'] = [];
    let i = first, t = 0;
    for (;;) {
      const s = seg(i);
      points.push({ t, v: s.v });
      if (!s.left) return { points, loop: -1 };
      t += s.left;
      if (s.next === i + 1) { i++; continue; }
      // (goes round: its last handle is there when it does not follow from the segment)
      const loop = s.next - first, one = s.v + s.add / (1 << up);
      need(loop >= 0 && loop < points.length);
      const add = kind === 'bend' || (s.left === 1 && one <= max) ? s.add : signed(s.add), more = i + 1 < n ? seg(i + 1) : null;
      points.push({ t, v: more && !more.left && more.next === LAST_HANDLE ? more.v : trkLastHandle(s.v, add, s.left, up, points[loop].v, max, min) });
      return { points, loop };
    }
  };
  const instruments = Array.from({ length: nIns }, (_, i): TrkInstrument => {
    let col = 0;
    const next = () => b(insAt + nIns * col++ + i);
    const ad = next(), sr = next(), f = next(), first = next(), pulse = next();
    const vib = vibrato ? { speed: next(), depth: next(), delay: next() } : { speed: 0, depth: 3, delay: 0 };
    const use = filter ? next() : 0, resonance = filter ? next() >> 4 : 8, mode = filter ? next() >> 4 : 1;
    const tune = more & MORE.tune ? signed8(next()) : 0, bend = bends ? next() : 0;
    const stepPart = stepTables.length > 1 ? next() : 0, pulsePart = pulseTables.length > 1 ? next() : 0, cutPart = cutTables.length > 1 ? next() : 0, bendPart = bendTables.length > 1 ? next() : 0;
    need(stepPart < stepTables.length);
    const { from: stepsFrom, n: stepsIn } = stepTables[stepPart];
    const steps: TrkStep[] = [];
    let k = first, stepLoop = -1;
    for (;;) {
      need(k < stepsIn);
      const [wave, pitch, left, then] = [0, 1, 2, 3].map(c => b(stepsFrom + stepsIn * c + k)), abs = (pitch & 0x80) !== 0, through = stepFilters ? b(stepsFrom + stepsIn * 4 + k) >> 4 : 0;
      steps.push({ frames: left || then, wave, pitch: abs ? pitch & 0x7f : pitch >= 64 ? pitch - 128 : pitch, abs, ...(through ? { filter: through } : {}) });
      if (!left) break;
      if (then !== k + 1) { stepLoop = then - first; break; }
      k++;
    }
    return {
      name: `Instrument ${i + 1}`, ad, sr, restart: f & INS.legato ? 'legato' : f & INS.hard ? 'hard' : 'soft', test: (f & INS.test) !== 0, steps, stepLoop,
      pulse: curve(pulse, 'pulse', pulsePart), pulseGoesOn: (f & INS.goesOn) !== 0, vibrato: vib, tune, bend: bend ? curve(bend - 1, 'bend', bendPart) : newInstrument().bend,
      filter: use ? { use: use === FILTER_JOIN ? 'join' : 'own', mode, resonance, cutoff: use === FILTER_JOIN ? newInstrument().filter.cutoff : curve(use - 1, 'cutoff', cutPart) } : newInstrument().filter,
    };
  });

  // ---- the samples: a value of the sixteen as the eight bits it comes from
  const samples = Array.from({ length: nSmp }, (_, i): TrkSample => {
    const col = (c: number) => b(smpAt + nSmp * c + i), from = col(0) | (col(1) << 8), end = col(2) | (col(3) << 8), how = col(8), rate = col(11) | (col(12) << 8);
    const n = from < 0x100 ? 0 : (end - from) * 2 - (how & 1), odd = how & 1, pcm = new Int8Array(n);
    for (let k = 0; k < n; k++) { const x = b(from + ((k + odd) >> 1)); pcm[k] = ((k + odd) & 1 ? x >> 4 : x & 15) * 16 - 120; }
    const to = col(4) | (col(5) << 8), loop = how & 6 ? (how & 4 ? (to - 1 - from) * 2 + 1 : (to - from) * 2) - odd : -1;
    return { name: `Sample ${i + 1}`, pcm, pcmRate: rate, rate, from: 0, to: n, loop, gain: 100, dither: false };
  });

  // ---- the patterns, and which movements the voices' have (0: none)
  const streamOf = new Array<number>(nPat).fill(-1);
  const rowsOf = Array.from({ length: nPat }, (_, i): TrkRow[] => {
    const rows: TrkRow[] = [];
    let a = b(patAt + i) | (b(patAt + nPat + i) << 8), r: TrkRow = { note: 0, ins: 0, cmd: 0, arg: 0 };
    const done = () => { rows.push(r); r = { note: 0, ins: 0, cmd: 0, arg: 0 }; };
    for (;;) {
      const v = b(a++);
      if (v === PACK.cmd) { streamOf[i] = b(a++) - 1; need(streamOf[i] >= 0 && streamOf[i] < nStream); }
      else if (v > PACK.cmd) { r.cmd = v & 15; r.arg = b(a++); }
      else if (v >= PACK.ins) r.ins = (v & 0x3f) || b(a++);
      else if (v === PACK.end) return rows;
      else if (v >= PACK.run) for (let n = v - PACK.run; n >= 0; n--) done();
      else { r.note = v === PACK.off ? NOTE_OFF : v + 1; done(); }
      need(rows.length <= SCENE_ROWS_MAX);
    }
  });

  const same = (x: TrkRow, y: TrkRow) => x.note === y.note && x.ins === y.ins && x.cmd === y.cmd && x.arg === y.arg;
  /** the first of the voices' patterns with the same rows, in a song with movements */
  const first = rowsOf.map((r, i) => (streamOf[i] < 0 ? i : rowsOf.findIndex((q, k) => streamOf[k] >= 0 && q.length === r.length && q.every((y, n) => same(y, r[n])))));

  // ---- the order lists: each channel's patterns one after the other
  const nCh = nv + (sampleChannel ? 1 : 0);
  let loopRow = 0;
  const channels = Array.from({ length: nCh }, (_, ch): Piece[] => {
    const list: (Piece & { at: number })[] = [];
    let a = b(orderAt + ch) | (b(orderAt + nCh + ch) << 8), row = 0;
    for (;;) {
      const here = a, pattern = b(a++);
      if (pattern === ORDER_LOOP) {
        const to = w(a);
        if (ends) list.splice(-2);
        else loopRow = list.find(x => x.at === to)?.from ?? 0;
        return list;
      }
      const m = b(a++), times = m & ORDER_REPEAT ? b(a++) + 1 : 1, move = m & 0x7f;
      need(pattern < nPat);
      for (let k = 0; k < times; k++) { list.push({ at: here, from: row, rows: rowsOf[pattern].length, pattern: first[pattern], raw: pattern, transpose: move >= 64 ? move - 128 : move }); row += rowsOf[pattern].length; }
      need(row < 1 << 20);
    }
  });
  const total = channels[0].reduce((n, x) => n + x.rows, 0);
  need(total > 0 && channels.every(c => c.reduce((n, x) => n + x.rows, 0) === total));

  // ---- the movements: what they are in each frame, for which the frames of each row are needed
  let now = speed, parity = 0;
  const lens = kinds.length ? Array.from({ length: total }, (_, row) => {
    for (const c of channels) {
      const x = c[pieceAt(c, row)], r = rowsOf[x.pattern][row - x.from];
      if (r.cmd === CMD.speed) now = [r.arg, r.arg];
    }
    return now[(parity ^= 1) ^ 1];
  }) : [];
  const frames = new Map<number, TrkLaneFrames>(), still = kinds.flatMap(() => [null, 0]);
  const spotsOf = (x: Piece): Spots => {
    const of = lens.slice(x.from, x.from + x.rows), places = trkFramePlaces(of), k = streamOf[x.raw];
    let f = frames.get(x.raw);
    if (!f && k > 0) { let at = b(streamAt + k) | (b(streamAt + nStream + k) << 8); frames.set(x.raw, f = trkReadStream(() => b(at++), kinds, places.length)); }
    return new Map(places.map((t, i) => [t, f ? kinds.flatMap(q => (f![q] ? [f![q]!.v[i], f![q]!.set[i]] : [null, 0])) : still]));
  };
  /** what is moved at some more places, if it does not say anything else than what is there already */
  const join = (to: Spots, x: Spots): boolean => {
    for (const [t, v] of x) { const w = to.get(t); if (w && w !== v && w.some((y, i) => y !== v[i])) return false; }
    for (const [t, v] of x) to.set(t, v);
    return true;
  };
  const moves = (x: Spots, rows: number): TrkMoves | undefined => {
    const places = [...x.keys()].sort((p, q) => p - q);
    return trkMovesOfFrames(Object.fromEntries(kinds.map((k, i) => [k, { v: places.map(t => x.get(t)![2 * i]), set: places.map(t => x.get(t)![2 * i + 1]!) }])), places, rows * ROW_PARTS);
  };

  // ---- the scenes
  const begins = (short: number, long: number) => short === long || (rowsOf[short].length <= rowsOf[long].length && rowsOf[short].every((r, k) => same(r, rowsOf[long][k])));
  const quiet = (n: number) => rowsOf[n].every((r, k) => !r.ins && !r.cmd && r.note === (k ? 0 : NOTE_OFF));
  const scenes: { rows: number; cells: (TrkCell & { spots: Spots | null } | null)[] }[] = [], place = channels.map(() => 0);
  let loop = ends ? -1 : 0;
  for (let from = 0; from < total;) {
    if (from === loopRow && !ends) loop = scenes.length;
    // the longest stretch from here in which each channel has one pattern, over and over and at the end a part of it
    let best: number[] | null = null, rows = 0;
    const n = place.slice(), ok = channels.map(() => true), open = channels.map(() => true), spots = channels.map((): Spots => new Map());
    const upTo = channels.map((c, ch) => c[place[ch]].from);
    for (;;) {
      const to = Math.min(...upTo);
      if (to > from && upTo.every(x => x === to)) { if (to - from > SCENE_ROWS_MAX || !ok.every(Boolean)) break; best = n.slice(); rows = to - from; if (to >= total || (!ends && to === loopRow)) break; }
      const ch = upTo.indexOf(to), c = channels[ch], x = c[n[ch]], was = c[place[ch]];
      if (!x || to - from > SCENE_ROWS_MAX) break;
      if (!open[ch] || (x !== was && was.rows > PATTERN_ROWS_MAX) || x.transpose !== was.transpose || !begins(x.pattern, was.pattern) || (kinds.length && ch < nv && !join(spots[ch], spotsOf(x)))) ok[ch] = false;
      if (x.pattern !== was.pattern) open[ch] = false;
      n[ch]++; upTo[ch] = x.from + x.rows;
    }
    need(best !== null);
    const cells = channels.map((c, ch) => {
      const x = c[place[ch]], of: Spots | null = kinds.length && ch < nv ? new Map() : null;
      if (of) for (let k = place[ch]; k < best![ch]; k++) join(of, spotsOf(c[k]));
      const moved = !!of && [...of.values()].some(v => v.some((y, i) => !(i & 1) && y !== null));
      return quiet(x.pattern) && x.rows >= rows && !moved ? null : { pattern: x.pattern, transpose: x.transpose, spots: of };
    });
    if (!sampleChannel) cells.push(null);
    scenes.push({ rows, cells });
    best!.forEach((v, ch) => { place[ch] = v; });
    from += rows;
  }
  need(scenes.length <= SCENES_MAX);

  // a pattern that was cut is a longer one's beginning: the longer one does for both, where it is played no further
  const made: { pattern: number; spots: Spots | null }[] = [], as = new Map<TrkCell, typeof made[number]>();
  for (const s of scenes) for (const c of s.cells) if (c) {
    if (rowsOf[c.pattern].length >= s.rows) {
      let long = c.pattern;
      rowsOf.forEach((r, k) => { if (r.length > rowsOf[long].length && streamOf[k] < 0 === streamOf[long] < 0 && begins(c.pattern, k)) long = k; });
      c.pattern = first[long];
    }
    // (the same rows can have more movements than one)
    let m = made.find(x => x.pattern === c.pattern && (!x.spots || !c.spots || join(x.spots, c.spots)));
    if (!m) made.push(m = { pattern: c.pattern, spots: c.spots });
    as.set(c, m);
  }
  made.sort((x, y) => x.pattern - y.pattern);
  need(made.length <= PATTERNS_MAX);
  const text = (o: number) => psidTextOf(sid.subarray(o, o + 32));
  return tidySong({
    title: text(0x16), author: text(0x36), released: text(0x56), sids, models: [flags & 64 ? 6581 : 8580, flags & 128 ? 6581 : 8580], address2: sids === 2 ? address2 : SECOND_SID, clock, speed, volume, beat, bar,
    instruments, samples, patterns: made.map((m, i) => ({ name: `Pattern ${i + 1}`, rows: rowsOf[m.pattern], moves: m.spots ? moves(m.spots, rowsOf[m.pattern].length) : undefined })),
    scenes: scenes.map((s, i): TrkScene => ({ name: `Scene ${i + 1}`, rows: s.rows, cells: s.cells.map(c => c && { pattern: made.indexOf(as.get(c)!), transpose: c.transpose }) })), loop,
  });
}
