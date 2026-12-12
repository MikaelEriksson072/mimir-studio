/* Where a bitmap's colours are in memory (the Graphics tab's Bitmaps, spec 14.5 *Färgerna i minnet*): the 1000 bytes a
 * program copies to colour RAM ($d800) and the 1000 of its screen matrix, looked for in all of the memory, not only
 * beside the bitmap as a paint program's file has them (`findPictureColors`).
 *
 * What tells colours from other bytes is the bitmap itself. A cell shows a colour only when its pixels use it: in
 * multicolour the pair %11 shows colour RAM, %01 the screen byte's high nibble and %10 its low one; in hires set bits
 * show the high nibble and clear bits the low one. Paint programs and converters leave the colours no pixel shows at one
 * value (mostly 0), so in the right 1000 bytes, at the right byte, the cells that do not show a colour agree on one value
 * far more than the cells that do. Bytes that are not this bitmap's colours have no such tie to its cells.
 *
 * Only the character rows the picture is in count (from the first row with a pixel set to the last): a logo's tables
 * have only its rows, and the rest of the screen says nothing of them. An address found is where cell 0 would be, as
 * $d800 is to colour RAM, so a logo's table starts 40 bytes a row after it. */
import type { Addr } from '../types';
import { findPictureColors } from './pictures';

const BITMAP = 8000, CELLS = 1000;

/** what says the colours are there: a paint program's place beside the bitmap (Koala Painter's, Advanced Art Studio's,
 *  Art Studio's, Doodle!'s), a screen the analysis knows (`vic`), a table the program copies to $d800 (`copy`), the 1000
 *  bytes before a colour RAM (`beside`: a paint program's order), or only the bytes themselves (`bytes`) */
export type ColorsBy = 'koala' | 'ocp' | 'art' | 'doodle' | 'vic' | 'copy' | 'beside' | 'bytes';

/** a place in memory that reads as a bitmap's colour RAM or screen matrix */
export interface ColorsFound {
  at: Addr;
  by: ColorsBy;
  /** how well the bytes fit the bitmap, 0 to 1: how much more the cells that show no colour of theirs agree on one
   *  value than the cells that show one (0: no tie, or the bitmap cannot tell: every cell shows it, or none does) */
  fit: number;
  /** the fit is one bytes with no tie to the bitmap do not reach (what a place found by its bytes alone always has) */
  fits: boolean;
  /** a paint program's colour RAM: the screen matrix and the background that go with it */
  screen?: Addr;
  bg?: number;
}

/** cells either way a fit needs at the least */
const FEW = 40;
/** a place found by its bytes alone fits at least this well */
const FIT_MIN = 0.25;

/** the cells the picture is in: from the first cell of its first character row to after the last of its last one */
interface Span { from: number; to: number }

/** the cells that show a colour (1) and those that do not, and the fit bytes must reach to be taken for it: more
 *  where few cells are either way (the value most of a few cells have is one many of them have by chance). `need` is
 *  for a known place (one try: 40 cells need 0.4), `scan` for a place found by its bytes alone, the best of some
 *  60 000 tries (85 cells need 0.49: a logo of five rows in the showcase gave ten places of 0.29-0.38 with no tie to
 *  it); Infinity where the bitmap cannot tell (fewer than 40 cells either way in the picture's rows) */
interface Tell { used: Uint8Array; need: number; scan: number }
function tellOf(used: Uint8Array, sp: Span): Tell {
  let on = 0;
  for (let i = sp.from; i < sp.to; i++) on += used[i];
  const few = Math.min(on, sp.to - sp.from - on);
  return few < FEW ? { used, need: Infinity, scan: Infinity } : { used, need: Math.max(FIT_MIN, 2.5 / Math.sqrt(few)), scan: Math.max(FIT_MIN, 4.5 / Math.sqrt(few)) };
}

/** which of a bitmap's 1000 cells show the screen's high nibble (hi), its low nibble (lo) and colour RAM (c), and the
 *  rows the picture is in (multicolour: those with a pixel that is not the background; hires: with a pixel set) */
function shown(mem: Uint8Array, bitmap: Addr, mc: boolean): { hi: Tell; lo: Tell; c: Tell; span: Span } {
  const hi = new Uint8Array(CELLS), lo = new Uint8Array(CELLS), c = new Uint8Array(CELLS);
  let first = -1, last = -1;
  for (let i = 0; i < CELLS; i++) for (let y = 0; y < 8; y++) {
    const a = bitmap + i * 8 + y;
    if (a >= mem.length) break;
    const b = mem[a];
    if (b) { if (first < 0) first = i; last = i; }
    if (mc) { if (~(b >> 1) & b & 0x55) hi[i] = 1; if ((b >> 1) & ~b & 0x55) lo[i] = 1; if ((b >> 1) & b & 0x55) c[i] = 1; }
    else { if (b) hi[i] = 1; if (b !== 0xff) lo[i] = 1; }
  }
  const span = first < 0 ? { from: 0, to: CELLS } : { from: first - (first % 40), to: last - (last % 40) + 40 };
  return { hi: tellOf(hi, span), lo: tellOf(lo, span), c: tellOf(c, span), span };
}

/** How much more the cells that do not show a colour agree on one value than those that show it: the share of the
 *  cells not shown that have the value most of them have, less the share of the shown ones with it. shift 0: the low
 *  nibble of each byte from at, 4: the high one; step looks at every step-th cell of the picture's rows. */
function agree(mem: Uint8Array, at: Addr, shift: number, used: Uint8Array, sp: Span, step = 1): number {
  const on = new Int32Array(16), off = new Int32Array(16);
  let nOn = 0, nOff = 0;
  for (let i = sp.from; i < sp.to; i += step) { const v = (mem[at + i] >> shift) & 15; if (used[i]) { on[v]++; nOn++; } else { off[v]++; nOff++; } }
  if (!nOn || !nOff) return 0;
  let m = 0;
  for (let v = 1; v < 16; v++) if (off[v] > off[m]) m = v;
  return off[m] / nOff - on[m] / nOn;
}

/** the share of the picture's cells with the value (under mask) of the cell below them and of the one to their right:
 *  a picture's colours go on over cells, most other bytes do not at a screen's width */
function alike(mem: Uint8Array, at: Addr, mask: number, sp: Span): number {
  let down = 0, right = 0, nDown = 0, nRight = 0;
  for (let i = sp.from; i < sp.to; i++) {
    if (i + 40 < sp.to) { nDown++; if (!((mem[at + i] ^ mem[at + i + 40]) & mask)) down++; }
    if (i % 40 < 39) { nRight++; if (!((mem[at + i] ^ mem[at + i + 1]) & mask)) right++; }
  }
  return nDown ? (down / nDown + right / nRight) / 2 : right / nRight;
}

/** the share of the picture's bytes that have the value most of them have (under mask) */
function sameShare(mem: Uint8Array, at: Addr, mask: number, sp: Span): number {
  const n = new Int32Array(256);
  let best = 0;
  for (let i = sp.from; i < sp.to; i++) { const k = ++n[mem[at + i] & mask]; if (k > best) best = k; }
  return best / (sp.to - sp.from);
}

interface Scored { at: Addr; fit: number; score: number }

/** the best of all first, none within a table's length of a better one (the same table at another byte) */
function best(all: Scored[], max: number, length: number): Scored[] {
  const out: Scored[] = [];
  for (const s of all.sort((a, b) => b.score - a.score || a.at - b.at)) {
    if (out.length >= max) break;
    if (!out.some(o => Math.abs(o.at - s.at) < length)) out.push(s);
  }
  return out;
}

/** prefix sums over the memory: how many of the bytes from s to before e are what is says */
function counter(n: number, is: (a: Addr) => boolean): (s: Addr, e: Addr) => number {
  const sums = new Int32Array(n + 1);
  for (let a = 0; a < n; a++) sums[a + 1] = sums[a] + (is(a) ? 1 : 0);
  return (s, e) => sums[Math.min(n, Math.max(0, e))] - sums[Math.min(n, Math.max(0, s))];
}

/** a place and how much says so: 0 a known place that fits the bitmap or has evidence of its own (a paint program's
 *  file whole, a table the program copies to $d800, a screen the analysis knows), 1 found by its bytes, 2 a known place
 *  with nothing more to say for it */
interface Ranked { f: ColorsFound; rank: 0 | 1 | 2 }
/** the places by rank, in the order given (of the first: those that fit before the others), each address once */
function ordered(all: Ranked[]): ColorsFound[] {
  const once = all.filter((r, i) => all.findIndex(o => o.f.at === r.f.at) === i);
  const of = (rank: number) => once.filter(r => r.rank === rank).map(r => r.f);
  return [...of(0).filter(f => f.fits), ...of(0).filter(f => !f.fits), ...of(1), ...of(2)];
}

/** a screen matrix's fit to the bitmap: the two nibbles' fits together (their mean, or the one the bitmap can tell of),
 *  and what it must reach; need Infinity: the bitmap cannot tell. Both nibbles are a screen's colours: where one of them
 *  has no tie to the bitmap (less than half of what it must reach) the fit is 0, so colour RAM, whose low nibbles
 *  alone fit, is not taken for a screen */
function screenFit(mem: Uint8Array, hi: Tell, lo: Tell, sp: Span): { need: number; scan: number; at: (a: Addr, step?: number) => number } {
  const h = hi.need < Infinity, l = lo.need < Infinity;
  return {
    need: h && l ? (hi.need + lo.need) / 2 : h ? hi.need : lo.need,
    scan: h && l ? (hi.scan + lo.scan) / 2 : h ? hi.scan : lo.scan,
    at: (a, step = 1) => {
      if (!h || !l) return h ? agree(mem, a, 4, hi.used, sp, step) : l ? agree(mem, a, 0, lo.used, sp, step) : 0;
      const fh = agree(mem, a, 4, hi.used, sp, step), fl = agree(mem, a, 0, lo.used, sp, step);
      return fh < hi.need / 2 || fl < lo.need / 2 ? 0 : (fh + fl) / 2;
    },
  };
}

/**
 * Where the colour RAM of the multicolour bitmap at bitmap can be in mem (64 KB), the likeliest first. The places:
 * a paint program's beside the bitmap (Koala Painter's or Advanced Art Studio's, with its screen and background), right
 * after a screen matrix found (opts.screens: a paint program's order kept where the bitmap was moved), the tables the
 * program copies to $d800 (opts.copies, the one with the most colours in a row first), then up to max places found by
 * their bytes: loaded bytes (loaded), not all one colour, whose low nibbles fit the bitmap's cells (fit). The known
 * places come first (of them, those that fit before the others), then those found by their bytes.
 *
 * The high nibbles say little: colour RAM has four bits, and a file saved from $d800 has whatever the bus held above
 * them (four of six Koala pictures looked at had all 16 values there), so bytes with nothing there only count for a
 * little more. Where the bitmap cannot tell (every cell shows colour RAM, or none does), the bytes alone: nine in ten
 * with nothing in the high nibble, going on over cells as a picture's colours do.
 */
export function findColorRams(mem: Uint8Array, bitmap: Addr, loaded: (a: Addr) => boolean, opts: { copies?: readonly Addr[]; screens?: readonly Addr[] } = {}, max = 12): ColorsFound[] {
  const n = Math.min(mem.length, 0x10000);
  const has = counter(n, loaded), clean = counter(n, a => loaded(a) && !(mem[a] & 0xf0)), zero = counter(n, a => mem[a] === 0);
  const whole = (s: Addr, e: Addr) => s >= 0 && e <= n && has(s, e) === e - s;
  const { c, hi, lo, span } = shown(mem, bitmap, true), tells = c.need < Infinity, screen = screenFit(mem, hi, lo, span), cells = span.to - span.from;
  /** the bytes of the picture's rows are all loaded, for the table whose cell 0 is at a */
  const rows = (a: Addr) => whole(a + span.from, a + span.to);
  const at = (a: Addr, by: ColorsBy, more: Partial<ColorsFound> = {}): ColorsFound => {
    const fit = tells && rows(a) ? Math.max(0, agree(mem, a, 0, c.used, span)) : 0;
    return { at: a, by, fit, fits: fit >= c.need, ...more };
  };
  const out: Ranked[] = [];
  const beside = findPictureColors(mem, bitmap, true, whole), after = bitmap + BITMAP;
  if ((beside.by === 'koala' || beside.by === 'ocp') && beside.color != null) out.push({ rank: 0, f: at(beside.color, beside.by, { ...(beside.screen != null ? { screen: beside.screen } : {}), ...(beside.bg != null ? { bg: beside.bg } : {}) }) });
  // Koala Painter's place with other than colours in the high nibbles (saved from $d800): when the low ones fit, or the
  // screen before them does
  else if (whole(after, after + 2 * CELLS + 1)) {
    const k = at(after + CELLS, 'koala', { screen: after, bg: mem[after + 2 * CELLS] & 15 });
    if (k.fits || screen.at(after) >= screen.need) out.push({ rank: 0, f: k });
  }
  /** the bytes at a go on over cells as a picture's colours do, and are not all one colour */
  const goes = (a: Addr) => { const same = sameShare(mem, a, 15, span); return same > 0.98 ? 0 : alike(mem, a, 15, span) * Math.min(1, (1 - same) * 5); };
  /** the high nibbles at a fit the bitmap as a screen's do: a screen matrix, not colour RAM */
  const isScreen = (a: Addr) => hi.need < Infinity && agree(mem, a, 4, hi.used, span) >= hi.need;
  // right after a screen found (Advanced Art Studio's, 16 bytes on, when its 14 unused bytes are zeros): when it fits,
  // or, where the bitmap cannot tell, when the bytes go on over cells
  for (const s of opts.screens ?? []) {
    const ocp = whole(s + CELLS, s + CELLS + 16) && mem.subarray(s + CELLS + 2, s + CELLS + 16).every(v => v === 0);
    for (const a of ocp ? [s + CELLS + 16, s + CELLS] : [s + CELLS]) {
      if (!rows(a)) continue;
      const b = at(a, 'beside', { screen: s });
      if (tells ? b.fits : goes(a) >= 0.5) { out.push({ rank: 0, f: b }); break; }
    }
  }
  // a table copied to $d800: at least a row of colours from its start, or from the picture's first row (a logo's has
  // only its rows)
  const run = (a: Addr) => { let k = 0; while (k < CELLS && a + k >= 0 && a + k < n && loaded(a + k) && !(mem[a + k] & 0xf0)) k++; return k; };
  for (const t of (opts.copies ?? []).map(a => ({ a, k: a >= 0 && a < n ? Math.max(run(a), run(a + span.from)) : 0 })).filter(t => t.k >= 40).sort((x, y) => y.k - x.k || x.a - y.a)) out.push({ rank: 0, f: at(t.a, 'copy') });
  const found: Scored[] = [];
  for (let p = 0; p + span.to <= n; p++) {
    const s = p + span.from, e = p + span.to;
    // all loaded, not the bitmap's own bytes, and more than a fill with a few other bytes in it
    if (has(s, e) < cells || (s < bitmap + BITMAP && e > bitmap) || zero(s, e) > cells * 0.98) continue;
    const nibbles = clean(s, e);
    // a quarter of the cells first: most of the memory has no tie to the bitmap
    if (tells ? agree(mem, p, 0, c.used, span, 4) < c.scan / 2 : nibbles < cells * 0.9) continue;
    const fit = tells ? Math.max(0, agree(mem, p, 0, c.used, span)) : 0;
    if (tells && fit < c.scan) continue;
    // (a bitmap that cannot tell: the bytes alone, when they go on over cells)
    const go = goes(p);
    if (!go || (!tells && go < 0.5) || isScreen(p)) continue;
    found.push({ at: p, fit, score: 2 * fit + go / 2 + nibbles / (4 * cells) });
  }
  for (const s of best(found, max, cells)) out.push({ rank: 1, f: { at: s.at, by: 'bytes', fit: s.fit, fits: true } });
  return ordered(out);
}

/**
 * Where the screen matrix  for (const s of best(found, max)) out.push({ at: s.at, by: 'bytes', fit: s.fit, fits: true });
  return ordered(out);
}

/**
 * Where the screen matrix of the bitmap at bitmap can be in mem (64 KB), the likeliest first. The places: the 1000
 * bytes before a colour RAM found (opts.colors: a paint program's order kept where the bitmap was moved), right after the
 * bitmap (Koala Painter's, Advanced Art Studio's and Art Studio's), the screens the analysis knows in the bitmap's VIC
 * bank (opts.screens), Doodle!'s 1 KB before a hires bitmap, then up to max places found by their bytes: 1000 loaded
 * bytes that fit the bitmap's cells (the high nibble and the low one each by the cells that show it). The known places
 * that fit or that the analysis knows come first, then those found by their bytes, then a paint program's place whose
 * bytes do not fit.
 */
export function findScreens(mem: Uint8Array, bitmap: Addr, mc: boolean, loaded: (a: Addr) => boolean, opts: { screens?: readonly Addr[]; colors?: readonly Addr[] } = {}, max = 12): ColorsFound[] {
  const n = Math.min(mem.length, 0x10000);
  const has = counter(n, loaded);
  const whole = (s: Addr, e: Addr) => s >= 0 && e <= n && has(s, e) === e - s;
  const { hi, lo, span } = shown(mem, bitmap, mc), screen = screenFit(mem, hi, lo, span), tells = screen.need < Infinity, cells = span.to - span.from;
  const rows = (a: Addr) => whole(a + span.from, a + span.to);
  const at = (a: Addr, by: ColorsBy): ColorsFound => {
    const fit = tells && rows(a) ? Math.max(0, screen.at(a)) : 0;
    return { at: a, by, fit, fits: fit >= screen.need };
  };
  const out: Ranked[] = [];
  const known = (f: ColorsFound) => out.push({ rank: f.fits ? 0 : 2, f });
  const after = bitmap + BITMAP;
  // before a colour RAM found: only when the bytes fit (the colour RAM may be a table of its own)
  for (const c of opts.colors ?? []) for (const a of [c - CELLS, c - CELLS - 16]) if (a >= 0 && rows(a)) { const b = at(a, 'beside'); if (b.fits) known(b); }
  if (whole(after, after + CELLS)) known(at(after, mc ? 'koala' : 'art'));
  // (a screen the VIC shows: its first row, or the picture's first, is enough)
  for (const s of opts.screens ?? []) if ((s & 0xc000) === (bitmap & 0xc000) && (whole(s, s + 40) || whole(s + span.from, s + span.from + 40))) out.push({ rank: 0, f: at(s, 'vic') });
  if (!mc && !(bitmap & 0x3ff) && whole(bitmap - 0x400, bitmap - 0x400 + CELLS)) known(at(bitmap - 0x400, 'doodle'));
  const found: Scored[] = [];
  if (tells) for (let p = 0; p + span.to <= n; p++) {
    const s = p + span.from, e = p + span.to;
    if (has(s, e) < cells || (s < bitmap + BITMAP && e > bitmap)) continue;
    // a quarter of the cells first: most of the memory has no tie to the bitmap
    if (screen.at(p, 4) < screen.scan / 2) continue;
    const fit = screen.at(p);
    if (fit < screen.scan || sameShare(mem, p, 0xff, span) > 0.98) continue;
    found.push({ at: p, fit, score: 2 * fit + alike(mem, p, 0xff, span) / 2 });
  }
  for (const s of best(found, max, cells)) out.push({ rank: 1, f: { at: s.at, by: 'bytes', fit: s.fit, fits: true } });
  return ordered(out);
}

/**
 * The screen matrix and the colour RAM  for (const s of best(found, max)) out.push({ at: s.at, by: 'bytes', fit: s.fit, fits: true });
  return ordered(out);
}

/**
 * The screen matrix and the colour RAM of the bitmap at bitmap, looked for together, each list the likeliest first
 * (findScreens, findColorRams): a colour RAM is also looked for right after the screens that fit, and a screen right
 * before the colour RAMs that do. A hires bitmap has no colour RAM. Bytes of the screen that fits best are not offered
 * as a colour RAM found by its bytes (a screen a row further on: its low nibbles fit the bitmap too).
 */
export function findBitmapColors(mem: Uint8Array, bitmap: Addr, mc: boolean, loaded: (a: Addr) => boolean, opts: { screens?: readonly Addr[]; copies?: readonly Addr[] } = {}): { screens: ColorsFound[]; colors: ColorsFound[] } {
  const first = findScreens(mem, bitmap, mc, loaded, { screens: opts.screens });
  if (!mc) return { screens: first, colors: [] };
  const found = findColorRams(mem, bitmap, loaded, { copies: opts.copies, screens: first.filter(s => s.fits).slice(0, 3).map(s => s.at) });
  const fitting = found.filter(c => c.fits).slice(0, 3).map(c => c.at);
  const screens = fitting.length ? findScreens(mem, bitmap, mc, loaded, { screens: opts.screens, colors: fitting }) : first;
  const top = screens[0]?.fits ? screens[0].at : null;
  return { screens, colors: found.filter(c => c.by !== 'bytes' || top == null || Math.abs(c.at - top) >= CELLS) };
}
