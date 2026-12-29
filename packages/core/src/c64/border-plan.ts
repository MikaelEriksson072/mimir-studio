/* =====================================================================
 * Sprites in the border around a C64 picture (Convert picture, spec 13.5w): where they are, and when each register is
 * written for them.
 *
 * The border is opened in two ways. The upper and lower one: $d011's bit 3 (25 rows) is cleared after raster line $f7,
 * where 24 rows would have ended the screen, and before $fb, where 25 rows do, so the VIC finds neither end. The side
 * one: $d016's bit 3 (40 columns) is cleared in cycle 55 of a line, between the places 38 and 40 columns end in, and set
 * again before the next line's: that write is on every line, on that cycle, whatever else there is to do.
 *
 * What is opened has no picture of its own, only the background, so it is drawn with sprites:
 *
 *   the sides   a strip on the left and one on the right, all the way down: two sprites side by side (or one twice as
 *               wide), in one layer or two. They are sprites 4-7 or 6-7: on a bad line, whose colours take the CPU's time
 *               up to cycle 54, the VIC reads those late enough for the write in cycle 55.
 *   the ends    two rows above the picture and two below it, of the sprites that are left: up to eight.
 *
 * A row is 21 lines, and the same sprites are used again for the next (a multiplexer). A row's pictures change with one
 * write, $d018: the pointers are at the end of a screen, and there are two alike, the next row's written in the one that
 * is not shown. A colour is written when the beam is not on the sprites that have it. Where that is not just between two
 * rows (it is a bad line, or all of the line is sprites) a row's first lines have the colours of the row above, or its
 * last ones those of the row below: borderPlan says which has which (`ownAt`, `pairAt`), and the picture is drawn
 * with the colours that are there.
 *
 * Cycles are counted from 0, as sprite-mat.ts counts them; a time is the raster line × 63 + the cycle.
 * ===================================================================== */
import { ENTRY, LINE, MAT_LATE, MAT_SLIDE, MAT_SPARE, MAT_TIMER } from './sprite-mat';
import { VIC_SCREEN } from './vicscreen';

/** The picture with its borders: 384 × 272 pixels, the screen's 320 × 200 in them from (32, 35) on. */
export const BORDERED = { width: VIC_SCREEN.width, height: VIC_SCREEN.height, left: 32, top: 51 - VIC_SCREEN.firstLine } as const;

/** a strip's sprites: hires, multicolour, or a hires layer in front of a multicolour one; `wide`: each twice as wide */
export type BorderLayers = 'mc' | 'hires' | 'both';
export interface BorderStrip { layers: BorderLayers; wide: boolean }
/** which borders have sprites, and of which kind; `x`: the pixel (of 384) the rows above and below start at */
export interface BorderShape { side: BorderStrip | null; ends: (BorderStrip & { x: number }) | null }

/** The sprites of one border as a grid: `cols` × `rows` in each layer, numbered layer by layer from the front, in each
 *  row by row, as a mat's are (picture-sprites.ts). */
export interface BorderZone {
  what: 'side' | 'ends'; cols: number; rows: number; hires: number; multi: number; wide: boolean;
  /** the pixel of the bordered picture each column starts at */
  xs: number[];
  /** the raster line each row starts on */
  lines: number[];
  /** the VIC's sprite of the first column in the front layer; the others follow, layer by layer */
  first: number;
  /** the pair of shared colours each row has, by its number (BorderPlan.bands of them) */
  bands: number[];
}
const layersOf = (l: BorderLayers): [hires: number, multi: number] => (l === 'mc' ? [0, 1] : l === 'hires' ? [1, 0] : [1, 1]);
const every = (n: number, from: number, step: number) => Array.from({ length: n }, (_, i) => from + i * step);
/** lines of a sprite */
const ROW = 21;

/** how many sprites the strips at the sides have on a line: four at most, two layers of two or two beside each other
 *  (two narrow ones and two layers would be eight: the bad lines leave time for four) */
export const sideSprites = (s: BorderStrip | null): number => (s ? 2 * (s.wide && s.layers !== 'both' ? 1 : 2) : 0);
/** a strip a C64 has the time for: at the sides, two layers are twice as wide */
export const borderStrip = (s: BorderStrip, side: boolean): BorderStrip => (side && s.layers === 'both' ? { layers: 'both', wide: true } : { layers: s.layers, wide: s.wide });
/** how many sprites side by side the rows above and below the picture have, with what the sides leave */
export function endCols(ends: BorderStrip, side: BorderStrip | null): number {
  const [h, m] = layersOf(ends.layers), n = Math.floor((8 - sideSprites(side)) / (h + m));
  // (seven twice as wide cover the screen's 320 pixels, six what the sides leave of 384)
  return ends.wide ? Math.min(n, side ? 6 : 7) : n;
}
/** where those rows can be, and where they are when they are to be around the pixel `middle` */
export function endsAt(ends: BorderStrip, side: BorderStrip | null, middle: number): { x: number; width: number; room: readonly [number, number] } {
  const width = endCols(ends, side) * (ends.wide ? 48 : 24), room = side ? [48, 336] as const : [BORDERED.left, BORDERED.left + 320] as const, spare = room[1] - room[0] - width;
  const x = spare <= 0 ? room[0] + spare / 2 : Math.max(room[0], Math.min(room[1] - width, 2 * Math.round((middle - width / 2) / 2)));
  return { x, width, room };
}

/** the sprites of a shape's borders: the sides' first */
export function borderZones(s: BorderShape): BorderZone[] {
  const out: BorderZone[] = [], both = !!s.side && !!s.ends;
  if (s.side) {
    const { layers, wide } = borderStrip(s.side, true), [hires, multi] = layersOf(layers), rows = both ? 14 : 10;
    out.push({ what: 'side', cols: wide ? 2 : 4, rows, hires, multi, wide, xs: wide ? [0, 336] : [0, 24, 336, 360], lines: every(rows, both ? 9 : 51, ROW), first: 8 - sideSprites({ layers, wide }), bands: every(rows, 0, 1).map(r => (both ? Math.max(0, Math.min(10, r - 1)) : r)) });
  }
  if (s.ends) {
    const [hires, multi] = layersOf(s.ends.layers), cols = endCols(s.ends, s.side);
    out.push({ what: 'ends', cols, rows: 4, hires, multi, wide: s.ends.wide, xs: every(cols, s.ends.x, s.ends.wide ? 48 : 24), lines: [9, 30, 251, 272], first: 0, bands: both ? [0, 0, 10, 10] : [0, 0, 1, 1] });
  }
  return out;
}
const widthOf = (z: BorderZone): number => (z.wide ? 48 : 24);
/** the VIC's number of a zone's sprite, by its layer and column */
export const zoneVic = (z: BorderZone, layer: number, col: number): number => z.first + layer * z.cols + col;
/** a sprite's number in its zone */
export const zoneSprite = (z: BorderZone, layer: number, row: number, col: number): number => (layer * z.rows + row) * z.cols + col;

/** Whether the border is open at a pixel of the bordered picture (the screen itself is, everywhere). */
export function borderOpen(s: { side: unknown; ends: unknown }, x: number, y: number): boolean {
  const inX = x >= BORDERED.left && x < BORDERED.left + 320, inY = y >= BORDERED.top && y < BORDERED.top + 200;
  if (inX) return inY || !!s.ends;
  if (s.ends) return !!s.side;
  // (alone, the side border is opened first on the right of the screen's first line, last on the left of its last)
  return !!s.side && inY && (x < BORDERED.left ? y > BORDERED.top : y < BORDERED.top + 199);
}

/* ---- the writes ---- */

/** what a register is written with: a number, or something of the picture's: a sprite's own colour or its block (`zone`,
 *  its number there), a shared colour of a pair */
export type BorderValue = { kind: 'number'; v: number } | { kind: 'own'; zone: number; sprite: number } | { kind: 'pointer'; zone: number; sprite: number } | { kind: 'mc1' | 'mc2'; band: number };
export interface BorderPoke { reg: number; value: BorderValue; note: string }
/** One step of the program: `wait` cycles, then a poke (LDA # and STA; `held`: A has the value already, STA alone), or
 *  40 columns off (STX $d016; DEC where sprite 0 would stop an STX) or on again (STY; `slow`: with an STA that takes a cycle
 *  more, which a bad line can need; A was given the value with a `load`). `at`: when it is written. */
export interface BorderStep { op: 'poke' | 'off' | 'dec' | 'on' | 'slow' | 'load'; wait: number; at: number; held?: boolean; poke?: BorderPoke }
/** What an interrupt does: it comes on `line`, waits `lead` cycles before it reads the timer, takes `base` from it to
 *  wait for the rest (as the mat's does), and goes on with the steps, each on its cycle. */
export interface BorderPart { line: number; lead: number; base: number; steps: BorderStep[]; /** the time after the last */ end: number }
export interface BorderPlan {
  zones: BorderZone[];
  /** how many pairs of shared colours there are */
  bands: number;
  /** the registers as a frame starts, and the parts of it */
  start: BorderPoke[]; parts: BorderPart[];
  /** the row whose own colour a sprite has on a raster line, and the pair of the shared colour there */
  ownAt(zone: number, layer: number, col: number, line: number): number;
  pairAt(which: 'mc1' | 'mc2', zone: number, col: number, line: number): number;
}

/** where a picture's borders have what they need in the VIC's bank 1: two screens alike, and the sprites after them */
export const BORDER_AT = { screens: [0x4000, 0x4400], sprites: 0x4800, color: 0x5c00, bitmap: 0x6000 } as const;
/** $d018 for each of the two screens, the bitmap at $6000 */
const D018 = [0x08, 0x18];
/** the cycle a side border is opened in, and those 40 columns can come back in: after it on the line, or on the next
 *  before that is looked at again */
const OPEN = 55, BACK: readonly [number, number] = [OPEN + 2, LINE + OPEN - 3];

const plans = new Map<string, BorderPlan>();
/** The plan of a shape. */
export function borderPlan(s: BorderShape): BorderPlan {
  const key = JSON.stringify(borderZones(s).map(z => [z.xs, z.hires, z.multi, z.lines.length]));
  let p = plans.get(key);
  if (!p) { p = planned(s); if (plans.size > 60) plans.clear(); plans.set(key, p); }
  return p;
}

/** a poke with its time: not before `from`, not after `to`, best by `due`; never where `busy` */
interface Task { poke: BorderPoke; from: number; to: number; due: number; busy?: (t: number) => boolean }

function planned(s: BorderShape): BorderPlan {
  const zones = borderZones(s), side = zones.findIndex(z => z.what === 'side'), ends = zones.findIndex(z => z.what === 'ends'), both = side >= 0 && ends >= 0;
  const bands = Math.max(...zones.flatMap(z => z.bands)) + 1;

  /* where the VIC has the bus: the CPU stops at a read, up to three cycles before it (a write goes on) */
  const taken = new Uint8Array(314 * LINE), stop = (from: number, to: number) => { for (let t = Math.max(0, from); t <= to; t++) taken[t] = 1; };
  for (let l = 51; l < 248; l += 8) stop(l * LINE + 11, l * LINE + 53);
  for (const z of zones) for (const first of z.lines) for (let k = 0; k < (z.hires + z.multi) * z.cols; k++) for (let l = first - 1; l < first + ROW - 1; l++) stop(l * LINE + 54 + 2 * (z.first + k), l * LINE + 58 + 2 * (z.first + k));
  /** cycles run from t on, r a read and w a write: the one the last is done in */
  const run = (t: number, cycles: string): number => { let at = t; for (const c of cycles) { if (c === 'r') while (taken[t]) t++; at = t++; } return at; };
  const waited = (t: number, n: number): number => (n ? run(t, 'r'.repeat(n)) + 1 : t);

  /* the cycles the beam is on a column's sprites (with one to spare on each side) */
  const cols = zones.map(z => z.xs.map(x => [Math.ceil((x + 96) / 8) - 1, Math.ceil((x + widthOf(z) + 96) / 8) + 1] as const));
  const shown = (z: BorderZone, line: number) => z.lines.some(l => line >= l && line < l + ROW);
  const onColumn = (zi: number, col: number) => (t: number): boolean => { const c = t % LINE, [a, b] = cols[zi][col]; return c >= a && c < b && shown(zones[zi], (t - c) / LINE); };
  const onAny = (t: number): boolean => zones.some((z, zi) => z.multi > 0 && z.xs.some((_, col) => onColumn(zi, col)(t)));

  /* what there is to write, row by row */
  const num = (v: number): BorderValue => ({ kind: 'number', v }), tasks: Task[] = [], start: BorderPoke[] = [];
  /** the first line below what is seen: from there on it is the next frame's */
  const hidden = ends >= 0 ? 288 : 251;
  const add = (reg: number, value: BorderValue, note: string, from: number, to: number, due = to, busy?: Task['busy']) => { tasks.push({ poke: { reg, value, note }, from, to, due, busy }); };
  /** what the frame starts with, written when nothing is seen any more */
  const first = (reg: number, value: BorderValue, note: string) => { start.push({ reg, value, note }); add(reg, value, note, hidden * LINE, 312 * LINE); };

  // the rows' pictures: $d018 on the last line above them
  const begins = [...new Set(zones.flatMap(z => z.lines))].filter(l => !(both && l === 251)).sort((a, b) => a - b);
  const rowOn = (z: BorderZone, line: number) => { let r = 0; for (let k = 1; k < z.rows; k++) if (line >= z.lines[k] || (z.lines[k] - z.lines[k - 1] > ROW && line >= z.lines[k - 1] + ROW)) r = k; return r; };
  const pointers = (line: number): (BorderValue & { kind: 'pointer' } | null)[] => Array.from({ length: 8 }, (_, n) => {
    for (const [zi, z] of zones.entries()) { const k = n - z.first; if (k >= 0 && k < z.cols * (z.hires + z.multi)) return { kind: 'pointer', zone: zi, sprite: zoneSprite(z, Math.floor(k / z.cols), rowOn(z, line), k % z.cols) }; }
    return null;
  });
  const lowest = (line: number) => Math.min(...zones.filter(z => shown(z, line)).map(z => z.first));
  const has: (ReturnType<typeof pointers>)[] = [[], []];
  let was = 0;
  begins.forEach((line, i) => {
    const scr = i & 1, want = pointers(line), last = (line - 1) * LINE, contiguous = i > 0 && zones.some(z => shown(z, line - 1));
    const from = i ? last + (contiguous ? 9 : -190) : 0, to = last + 56 + 2 * lowest(line);
    want.forEach((p, n) => {
      const old = has[scr][n];
      if (!p || (old && old.zone === p.zone && old.sprite === p.sprite)) return;
      const reg = BORDER_AT.screens[scr] + 0x3f8 + n, note = `sprite ${n}'s next picture`;
      if (i === 0) first(reg, p, `sprite ${n}'s picture`); else add(reg, p, note, was, from - 1, from - 4 * LINE);
    });
    has[scr] = want;
    if (i === 0) first(0xd018, num(D018[0]), 'the first rows\' pointers'); else add(0xd018, num(D018[scr]), 'the next row\'s pictures', from, to);
    was = i ? to + 1 : 0;
  });

  // the rows' places and colours
  zones.forEach((z, zi) => {
    const n = z.cols * (z.hires + z.multi);
    z.lines.forEach((line, r) => {
      const last = (line - 1) * LINE, above = r ? z.lines[r - 1] : 0, joined = r > 0 && above + ROW === line;
      for (let k = 0; k < n; k++) {
        const reg = 0xd001 + 2 * (z.first + k), v = num((line - 1) & 255), note = k ? '' : `${z.what === 'side' ? 'the sides' : 'the rows'}' next place: from line ${line}`;
        if (r) add(reg, v, note, above * LINE, last + 50, last - 3 * LINE); else first(reg, v, k ? '' : `from line ${line}`);
      }
      for (let k = 0; k < n; k++) {
        const col = k % z.cols, layer = (k - col) / z.cols, vic = z.first + k, v: BorderValue = { kind: 'own', zone: zi, sprite: zoneSprite(z, layer, r, col) }, note = `sprite ${vic}'s colour`, [a, b] = cols[zi][col];
        if (!r) first(0xd027 + vic, v, note);
        else add(0xd027 + vic, v, note, joined ? last + b : (above + ROW) * LINE, last + (ROW - 2) * LINE, joined ? last + LINE + a - 1 : last, onColumn(zi, col));
      }
    });
  });
  if (zones.some(z => z.multi)) for (let b = 0; b < bands; b++) for (const [k, kind] of (['mc1', 'mc2'] as const).entries()) {
    const v: BorderValue = { kind, band: b }, note = k ? 'and the second' : 'the first shared colour';
    if (!b) { first(0xd025 + k, v, note); continue; }
    if (side < 0) { add(0xd025 + k, v, note, 51 * LINE, 250 * LINE); continue; }
    // (between the left strip and the right one, on the last line above the band)
    const z = zones[side], last = (z.lines[z.bands.indexOf(b)] - 1) * LINE;
    add(0xd025 + k, v, note, last + cols[side][z.cols / 2 - 1][1], last + 12 * LINE, last + cols[side][z.cols / 2][0], onAny);
  }
  if (ends >= 0) {
    add(0xd011, num(0x33), '24 rows, past where they end: the lower border stays open', 248 * LINE + 1, 250 * LINE + 50, 249 * LINE);
    add(0xd011, num(0x3b), '25 rows again', 252 * LINE, 300 * LINE, 254 * LINE);
  }

  /* the parts: the sides are opened on every line from the first one seen to the last; without them the rows above and
   * those below have a part each */
  const opens = side < 0 ? [] : both ? every(273, 15, 1) : every(199, 51, 1);
  const cuts = side < 0 ? [{ line: 2, to: 40 }, { line: 246, to: 313 }] : [{ line: both ? 2 : 46, to: 313 }];
  const parts = cuts.map(({ line, to }, i): BorderPart => {
    const { lead, base, t } = synced(line), mine = tasks.filter(k => k.from < to * LINE && (i === 0 || k.from >= cuts[i - 1].to * LINE));
    return { line, lead, base, ...stepped(mine, opens, t) };
  });

  /** the waits that take an interrupt's lateness out, and the time all is steady from */
  function synced(line: number): { lead: number; base: number; t: number } {
    for (let lead = 0; lead < 64; lead++) {
      if (lead === 1) continue;
      const read = every(MAT_LATE + 1, 0, 1).map(late => run(waited(run(line * LINE + 1 + late, ENTRY) + 1, lead), 'rrrr')), a = read[0], b = read[MAT_LATE];
      if (b - a !== MAT_LATE || b % LINE < a % LINE || b % LINE > 50) continue;
      // (the timer's value less base in X, waited; and X and Y with $d016's two values)
      return { lead, base: MAT_TIMER - (b % LINE) - MAT_SPARE, t: waited(b + 1, 6 + 4 * MAT_SLIDE + MAT_SPARE + 4) };
    }
    throw new Error('no time to read the timer');
  }

  /** the tasks put in order, each on the first cycle it can be in, between the writes that open the sides */
  function stepped(list: Task[], lines: readonly number[], t: number): { steps: BorderStep[]; end: number } {
    const steps: BorderStep[] = [], left = [...list].sort((a, b) => a.due - b.due || a.from - b.from);
    /** what A has: a value, or 40 columns' for `slow` */
    let held: BorderValue | 'on' | null = null, k = 0, on: { from: number; to: number } | null = null;
    const same = (a: BorderValue | 'on' | null, b: BorderValue) => a !== 'on' && a?.kind === 'number' && b.kind === 'number' && a.v === b.v;
    /** the write that opens the side on line k, or the wait for it to land on its cycle (null: it is too late for it) */
    const offOf = (i: number) => (taken[lines[i] * LINE + 54] && !(taken[lines[i] * LINE + 53] && taken[lines[i] * LINE + 52]) ? 'dec' : 'off') as 'dec' | 'off';
    const waitFor = (from: number, i: number): number | null => {
      if (i >= lines.length) return Infinity;
      const aim = lines[i] * LINE + OPEN, cycles = offOf(i) === 'dec' ? 'rrrrww' : 'rrrw';
      for (let w = 0; ; w++) { if (w === 1) continue; const at = run(waited(from, w), cycles); if (at === aim) return w; if (at > aim) return null; }
    };
    /** the write of 40 columns again from `from` on, with the time left to open line i; `slow`: the longer one */
    const onAgain = (from: number, o: { from: number; to: number }, i: number, slow: boolean): number | null => {
      for (let w = 0; ; w++) { if (w === 1) continue; const at = run(waited(from, w), slow ? 'rrrrw' : 'rrrw'); if (at > o.to) return null; if (at >= o.from && waitFor(at + 1, i) != null) return w; }
    };
    const backAt = (i: number) => ({ from: lines[i] * LINE + BACK[0], to: lines[i] * LINE + BACK[1] });
    /** the lines whose 40 columns only the longer write brings back in time for the next: A has to have them before */
    const slow = lines.map((_, i) => i + 1 < lines.length && onAgain(lines[i] * LINE + OPEN + 1, backAt(i), i + 1, false) == null);
    /** from `from` on, with `a` in A, there is the time for all that has to be done for line k */
    const inTime = (from: number, a: typeof held): boolean => {
      if (on) { const s = slow[k - 1], w = s && a !== 'on' ? null : onAgain(from, on, k, s); if (w == null) return false; from = run(waited(from, w), s ? 'rrrrw' : 'rrrw') + 1; }
      return waitFor(slow[k] && a !== 'on' ? run(from, 'rr') + 1 : from, k) != null;
    };
    while (left.length || k < lines.length || on) {
      const last = waitFor(t, k);
      if (last == null) throw new Error(`no time to open the border on line ${lines[k]}`);
      let found = null as { step: BorderStep; next: number; i: number } | null;
      for (let w = 0; !found && w <= Math.min(last, 40 * LINE); w++) {
        if (w === 1) continue;
        const from = waited(t, w);
        /** the first of the tasks that can be done now (`urgent`: only one that soon cannot) */
        const task = (urgent: boolean) => {
          for (let i = 0; i < left.length; i++) {
            const x = left[i];
            if (x.from > from + 3 * LINE || (urgent && x.to > from + 24)) continue;
            const kept = same(held, x.poke.value), at = run(from, kept ? 'rrrw' : 'rrrrrw');
            if (at < x.from || at > x.to || x.busy?.(at) || !inTime(at + 1, kept ? held : x.poke.value)) continue;
            found = { step: { op: 'poke', wait: w, at, poke: x.poke, ...(kept ? { held: true } : {}) }, next: at + 1, i };
            return;
          }
        };
        task(true);
        if (!found && on) {
          const s = slow[k - 1], at = run(from, s ? 'rrrrw' : 'rrrw');
          if (at >= on.from && at <= on.to && waitFor(at + 1, k) != null) found = { step: { op: s ? 'slow' : 'on', wait: w, at }, next: at + 1, i: -1 };
        }
        if (!found) task(false);
      }
      if (found) {
        steps.push(found.step); t = found.next;
        if (found.i < 0) on = null; else { held = found.step.poke!.value; left.splice(found.i, 1); }
        continue;
      }
      if (slow[k] && held !== 'on') { const at = run(t, 'rr'); steps.push({ op: 'load', wait: 0, at }); t = at + 1; held = 'on'; continue; }
      if (on) throw new Error(`no time for 40 columns again before line ${lines[k]}`);
      if (k >= lines.length) throw new Error(`no time for ${left.map(x => x.poke.note || h(x.poke.reg)).join(', ')}`);
      const at = lines[k] * LINE + OPEN;
      steps.push({ op: offOf(k), wait: last, at });
      t = at + 1; on = backAt(k); k++;
    }
    return { steps, end: t };
  }

  /* which colours are where: what each register has when the beam comes to a column */
  const writes = new Map<number, { at: number; value: BorderValue }[]>();
  for (const p of parts) for (const x of p.steps) if (x.poke) writes.set(x.poke.reg, [...(writes.get(x.poke.reg) ?? []), { at: x.at, value: x.poke.value }]);
  const starts = new Map(start.map(p => [p.reg, p.value]));
  const valueAt = (reg: number, zi: number, col: number, line: number): BorderValue => {
    const t = line * LINE + (zones[zi].xs[col] + 96) / 8;
    let v = starts.get(reg)!;
    for (const w of writes.get(reg) ?? []) if (w.at <= t) v = w.value;
    return v;
  };
  return {
    zones, bands, start, parts,
    ownAt: (zi, layer, col, line) => { const z = zones[zi], v = valueAt(0xd027 + zoneVic(z, layer, col), zi, col, line); return v.kind === 'own' ? Math.floor(v.sprite / z.cols) % z.rows : 0; },
    pairAt: (which, zi, col, line) => { if (!starts.has(0xd025)) return 0; const v = valueAt(which === 'mc1' ? 0xd025 : 0xd026, zi, col, line); return v.kind === which ? v.band : 0; },
  };
}
const h = (n: number) => `$${n.toString(16)}`;
