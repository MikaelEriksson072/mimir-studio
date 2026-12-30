/* For the tests of SidTracker's players: any song there can be, from a number, and what two players leave in the registers
 * held against each other, frame by frame. */
import { TrkEngine } from '../src/tracker/engine';
import { ROW_PARTS, TRK_MOVE_ENDS, TRK_MOVE_KINDS, trkIsFilterMove, type TrkMove, type TrkMoveKind, type TrkMoves } from '../src/tracker/moves';
import { trkBareCpu, type TrkExport } from '../src/tracker/player-6510';
import { BEND_MAX, sampleNibbles, samplePeriod, tidySong, trkClock, type TrkSample, type TrkSong } from '../src/tracker/song';

const h = (v: number) => v.toString(16).padStart(2, '0');

/** the first frame whose registers differ, in words ('' : none): the player's bytes on a bare CPU and the engine */
export function differs(song: TrkSong, x: TrkExport, frames: number): string {
  const mem = new Uint8Array(0x10000); mem.set(x.data, x.load);
  const c = trkBareCpu(mem), e = new TrkEngine(song);
  c.io.fill(0x55); e.play(); c.call(x.init);
  for (let f = 1; f <= frames; f++) {
    e.tick(); c.call(x.play);
    for (let s = 0; s < song.sids; s++) for (let r = 0; r < 25; r++) {
      const v = c.io[(s ? song.address2 : 0xd400) - 0xd000 + r];
      if (v !== e.regs[s][r] && !(r === 0x18 && s === 0 && x.rsid)) return `frame ${f}, SID ${s + 1}, register $${h(r)}: $${h(v)}, the engine has $${h(e.regs[s][r])}`;
    }
    if (x.rsid) {
      // (nothing plays here, as there is no timer: what is started and stopped is seen in CIA 2's registers)
      const d = e.digi, smp = song.samples[d.sample], on = !!smp && sampleNibbles(smp).data.length > 0, want = on ? samplePeriod(smp.rate, d.note, trkClock(song)) - 1 : -1;
      const has = c.io[0xd0e] === 0x11 ? c.io[0xd04] | (c.io[0xd05] << 8) : -1;
      if (has !== want) return `frame ${f}: the samples' timer has ${has}, not ${want}`;
    }
  }
  return '';
}
/** the first frame in which two songs do not leave the same registers ('' : none) */
export function unlike(a: TrkSong, b: TrkSong, frames: number): string {
  const x = new TrkEngine(a), y = new TrkEngine(b);
  x.play(); y.play();
  for (let f = 1; f <= frames; f++) {
    x.tick(); y.tick();
    for (let s = 0; s < a.sids; s++) for (let r = 0; r < 25; r++) if (x.regs[s][r] !== y.regs[s][r]) return `frame ${f}, SID ${s + 1}, register $${h(r)}: $${h(x.regs[s][r])} and $${h(y.regs[s][r])}`;
    if ((x.digi.sample < 0) !== (y.digi.sample < 0) || (x.digi.sample >= 0 && x.digi.note !== y.digi.note)) return `frame ${f}: the samples`;
  }
  return '';
}

export const sample = (length: number, more: Partial<TrkSample> = {}): TrkSample => ({ name: 'S', pcm: Int8Array.from({ length }, (_, i) => Math.round(120 * Math.sin(i * i / 70 + length))), pcmRate: 8000, rate: 8000, from: 0, to: length, loop: -1, gain: 100, dither: false, ...more });

/** any movements of a pattern: short ones and long, one that goes on from another, leaps, and the ends of what there is */
export function randomMoves(rnd: () => number, rows: number, kinds: readonly TrkMoveKind[]): TrkMoves {
  const n = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)), yes = (p: number) => rnd() < p, out: { [K in TrkMoveKind]?: TrkMove[] } = {};
  for (const k of kinds) {
    const [lo, hi] = TRK_MOVE_ENDS[k], small = yes(0.3), list: TrkMove[] = [], v = () => (yes(0.15) ? [lo, hi, 0][n(0, 2)] : small ? Math.max(lo, Math.min(hi, n(-40, 40))) : n(lo, hi));
    for (let t = yes(0.4) ? 0 : n(0, rows * ROW_PARTS); t < rows * ROW_PARTS && list.length < 12;) {
      const points: TrkMove['points'] = [];
      for (let i = 0, c = n(2, 7); i < c; i++) { points.push({ t, v: i && yes(0.2) ? points[i - 1].v : v(), ...(k === 'filter' ? { r: n(0, 15) } : {}) }); t += yes(0.2) ? n(1, 1500) : yes(0.2) ? n(1, 9) * ROW_PARTS : n(1, 30000); }
      list.push({ points, ...(trkIsFilterMove(k) ? { mode: n(0, 7), voices: n(0, 63) } : {}) });
      t = points[points.length - 1].t + (yes(0.4) ? 0 : n(0, 40000));
    }
    if (list.length) out[k] = list;
  }
  return out;
}

// ---- random songs ---------------------------------------------------------------------------------------------------
/** (`big`: with instruments of so many steps and handles that they are in more tables than one; `fine`: with late notes
 *  and instruments with fine tuning, and when `big` more of them than a byte of a row can say; `bent`: with pitch curves;
 *  `moved`: with movements in some of the patterns; `filtered`: with steps that have a filter of their own) */
export function randomSong(seed: number, big = false, fine = false, bent = false, moved = false, filtered = false): TrkSong {
  let a = seed * 0x9e3779b1 | 0;
  const rnd = () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const n = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1)), yes = (p: number) => rnd() < p, of = <T>(x: readonly T[]): T => x[n(0, x.length - 1)];
  const cmds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0xa, 0xd, 0xe, 0xf].filter(() => yes(0.6)).concat(fine && yes(0.8) ? [0xc, 0xc, 0xc] : []), tuned = fine && yes(0.7), busy = rnd() * 0.9, sids = yes(0.35) ? 2 : 1, plain = yes(0.2);
  const curve = (max: number, min = 0) => {
    const k = plain ? 1 : n(big ? 8 : 1, yes(0.1) || big ? 24 : 5), points: { t: number; v: number }[] = [];
    for (let i = 0, t = 0; i < k; i++, t += yes(0.2) ? n(1, 254) : n(1, 12)) points.push({ t, v: yes(0.2) ? of([min, max]) : n(min, max) });
    return { points, loop: yes(0.5) ? n(-1, k - 1) : -1 };
  };
  const legato = yes(0.4), filter = yes(0.6), on = yes(0.4), vib = yes(0.6);
  const instruments = Array.from({ length: big ? (fine ? n(64, 120) : n(50, 63)) : n(1, 8) }, (_, i) => ({
    name: `i${i}`, ad: n(0, 255), sr: n(0, 255), restart: legato ? of(['hard', 'soft', 'legato']) : of(['hard', 'soft']), test: yes(0.7),
    steps: Array.from({ length: n(1, plain ? 1 : big ? 40 : 6) }, () => { const abs = yes(0.15); return { frames: yes(0.05) ? n(200, 254) : n(1, 6), wave: yes(0.8) ? of([0x11, 0x21, 0x41, 0x81, 0x10, 0x15, 0x43]) : n(0, 255), pitch: abs ? n(0, 95) : n(-48, 48), abs }; }),
    stepLoop: n(-1, 6), pulse: curve(0xfff), pulseGoesOn: on && yes(0.5), tune: tuned ? n(-15, 15) : 0,
    ...(bent && yes(0.7) ? { bend: yes(0.5) ? curve(BEND_MAX, -BEND_MAX) : curve(40, -40) } : {}),
    vibrato: { speed: vib ? n(0, 9) : 0, depth: n(0, 15), delay: of([0, 0, 1, 2, 3, 12, 255]) },
    filter: { use: filter ? of(big ? ['own', 'own', 'own', 'own', 'join', 'off'] : ['off', 'own', 'join']) : 'off', mode: n(0, 7), resonance: n(0, 15), cutoff: curve(0x7ff) },
  }));
  const patterns = Array.from({ length: n(1, 12) }, () => ({
    name: '', rows: Array.from({ length: of([1, 2, 3, 5, 8, 16, 16, 32, 64, 128]) }, () => {
      if (!yes(busy)) return {};
      const cmd = yes(0.5) && cmds.length ? of(cmds) : 0;
      return { note: yes(0.7) ? (yes(0.12) ? 97 : yes(0.8) ? n(25, 72) : n(1, 96)) : 0, ins: yes(0.4) ? (yes(0.03) ? 40 : n(1, instruments.length)) : 0, cmd, arg: cmd === 0xf ? n(3, 12) : cmd === 0xe ? n(0, 9) : cmd === 0xc && yes(0.9) ? n(0, 12) : cmd === 3 && yes(0.2) ? 0 : n(0, 255) };
    }),
  }));
  const scenes = Array.from({ length: n(1, 7) }, () => ({ rows: yes(0.1) ? n(1, 256) : of([1, 4, 7, 16, 16, 32, 48]), cells: Array.from({ length: sids * 3 + 1 }, () => (yes(0.8) ? { pattern: n(0, patterns.length - 1), transpose: yes(0.6) ? 0 : n(-48, 48) } : null)) }));
  // (what is moved in the song: a song of the hand's has one kind or two, seldom all)
  const kinds = moved ? TRK_MOVE_KINDS.filter(() => yes(0.45)) : [];
  if (big) {
    // (first all instruments, a third of them in each voice: one that is not played is not in the file)
    for (let v = 0; v < 3; v++) patterns.push({ name: '', rows: Array.from({ length: fine ? 200 : 105 }, (_, k) => { const i = Math.floor(k / 5) * 3 + v; return k % 5 || i >= instruments.length ? {} : { note: 30 + i, ins: i + 1, cmd: 0, arg: 0 }; }) as typeof patterns[number]['rows'] });
    scenes.unshift({ rows: fine ? 200 : 105, cells: Array.from({ length: sids * 3 + 1 }, (_, v) => (v < sids * 3 ? { pattern: patterns.length - 3 + (v + (v > 2 ? 1 : 0)) % 3, transpose: 0 } : null)) });
  }
  if (filtered) for (const i of instruments) { if (yes(0.6)) i.filter.use = of(['own', 'own', 'join']); for (const s of i.steps as { filter?: number }[]) if (yes(0.4)) s.filter = n(1, 7); }
  if (moved) for (const p of patterns as { rows: unknown[]; moves?: unknown }[]) if (yes(0.6)) p.moves = randomMoves(rnd, p.rows.length, kinds);
  return tidySong({
    title: `Random ${seed}`, author: 'A machine', sids, address2: of([0xd420, 0xd420, 0xd500, 0xde00, 0xd440, 0xd7e0, 0xdf20]), clock: of(['pal', 'ntsc']), models: [of([6581, 8580]), of([6581, 8580])],
    speed: yes(0.5) ? [n(3, 8), n(3, 8)] : [n(3, 6)], volume: n(0, 15), instruments, patterns, scenes, loop: n(-1, scenes.length - 1),
    samples: yes(0.3) ? Array.from({ length: n(1, 4) }, (_, i) => sample(yes(0.1) ? 0 : n(1, 90), { rate: of([8000, 8000, 4000 + i]), loop: n(-1, 40) })) : [],
  });
}
