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
 * Or there is no picture at all: a mat of eight sprites side by side, each twice as wide, covers the screen and all four
 * borders (wholePlan). There are no bad lines then: the screen is off as line $30 comes, and on when line 51 is looked at.
 *
 * A row is 21 lines, or 42 with sprites twice as high, and the same sprites are used again for the next (a multiplexer). A row's pictures change with one
 * write, $d018: the pointers are at the end of a screen, and there are two alike, the next row's written in the one that
 * is not shown. A colour is written when the beam is not on the sprites that have it. Where that is not just between two
 * rows (it is a bad line, or all of the line is sprites) a row's first lines have the colours of the row above, or its
 * last ones those of the row below: borderPlan says which has which (`ownAt`, `pairAt`), and the picture is drawn
 * with the colours that are there. Where a colour changes under a sprite, or between the two lines a pixel twice as high
 * is on, that line of the sprite does without it (`ownOn`, `pairOn` have more than one). In a mat that is so for the two
 * shared colours: no sprite of a line is without the next beside it. They are written first on a row's first line, with
 * the values in X and A since the line before, so it is one or two sprites at the left that do without. Strips at the sides
 * that are twice as high get theirs so between the right one's end and the left one's start.
 *
 * Cycles are counted from 0, as sprite-mat.ts counts them; a time is the raster line × 63 + the cycle.
 * ===================================================================== */
import { ENTRY, LINE, MAT_LATE, MAT_SLIDE, MAT_SPARE, MAT_TIMER } from './sprite-mat';
import { VIC_SCREEN } from './vicscreen';

/** The picture with its borders: 384 × 272 pixels, the screen's 320 × 200 in them from (32, 35) on. */
export const BORDERED = { width: VIC_SCREEN.width, height: VIC_SCREEN.height, left: 32, top: 51 - VIC_SCREEN.firstLine } as const;

/** a strip's sprites: hires, multicolour, or a hires layer in front of a multicolour one; `wide`, `tall`: each twice as
 *  wide, twice as high */
export type BorderLayers = 'mc' | 'hires' | 'both';
export interface BorderStrip { layers: BorderLayers; wide: boolean; tall: boolean }
/** which borders have sprites, and of which kind; `x`: the pixel (of 384) the rows above and below start at */
export interface BorderShape { side: BorderStrip | null; ends: (BorderStrip & { x: number }) | null }

/** The sprites of one border as a grid: `cols` × `rows` in each layer, numbered layer by layer from the front, in each
 *  row by row, as a mat's are (picture-sprites.ts). */
export interface BorderZone {
  what: 'side' | 'ends' | 'mat'; cols: number; rows: number; hires: number; multi: number; wide: boolean; tall: boolean;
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
/** the raster lines a row of a zone's sprites has */
export const zoneHigh = (z: Pick<BorderZone, 'tall'>): number => (z.tall ? 2 : 1) * ROW;

/** how many sprites the strips at the sides have on a line: four at most, two layers of two or two beside each other
 *  (two narrow ones and two layers would be eight: the bad lines leave time for four) */
export const sideSprites = (s: BorderStrip | null): number => (s ? 2 * (s.wide && s.layers !== 'both' ? 1 : 2) : 0);
/** a strip a C64 has the time for: at the sides, two layers are twice as wide */
export const borderStrip = (s: BorderStrip, side: boolean): BorderStrip => ({ layers: s.layers, wide: s.wide || (side && s.layers === 'both'), tall: s.tall });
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
  /** the pair the rows below the picture have */
  let low = 1;
  if (s.side) {
    const strip = borderStrip(s.side, true), { layers, wide, tall } = strip, [hires, multi] = layersOf(layers), high = zoneHigh(strip), rows = (both ? 294 : 210) / high, lines = every(rows, both ? 9 : 51, high);
    // (a pair for each row, but as long as the rows above or below the picture are there, those beside them have theirs)
    const pair = (line: number) => (both ? Math.max(0, Math.floor((Math.min(line, 250) - 51) / high) + 1) : (line - 51) / high);
    out.push({ what: 'side', cols: wide ? 2 : 4, rows, hires, multi, wide, tall, xs: wide ? [0, 336] : [0, 24, 336, 360], lines, first: 8 - sideSprites(strip), bands: lines.map(pair) });
    low = pair(251);
  }
  if (s.ends) {
    const { wide, tall, x } = s.ends, [hires, multi] = layersOf(s.ends.layers), cols = endCols(s.ends, s.side), lines = tall ? [9, 251] : [9, 30, 251, 272];
    out.push({ what: 'ends', cols, rows: lines.length, hires, multi, wide, tall, xs: every(cols, x, wide ? 48 : 24), lines, first: 0, bands: lines.map(l => (l < 51 ? 0 : low)) });
  }
  return out;
}
/** Sprites over the whole screen and its borders: eight side by side, each twice as wide, in one layer, seven rows of them
 *  twice as high or fourteen. (They start on an even line of what is seen, so that all pixels twice as high are whole.) */
export function wholeZone(hires: boolean, tall: boolean): BorderZone {
  const high = zoneHigh({ tall }), rows = 294 / high;
  return { what: 'mat', cols: 8, rows, hires: hires ? 1 : 0, multi: hires ? 0 : 1, wide: true, tall, xs: every(8, 0, 48), lines: every(rows, WHOLE_TOP, high), first: 0, bands: every(rows, 0, 1) };
}
/** the raster line that mat starts on */
export const WHOLE_TOP = 10;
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
 *  more, which a bad line can need; A was given the value with a `load`). `ldx` and `lda` give X and A a `value`, `stx` pokes
 *  what X has, and `x38` gives it the 38 columns' value again. `at`: when it is written. */
export interface BorderStep { op: 'poke' | 'off' | 'dec' | 'on' | 'slow' | 'load' | 'ldx' | 'lda' | 'stx' | 'x38'; wait: number; at: number; held?: boolean; poke?: BorderPoke; value?: BorderValue }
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
  /** all there are while a line `y` (0 to 20) of a row's sprite is drawn: one, or more when the register is written under
   *  it, or between the two raster lines it is on */
  ownOn(zone: number, layer: number, col: number, row: number, y: number): number[];
  pairOn(which: 'mc1' | 'mc2', zone: number, col: number, row: number, y: number): number[];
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
export const borderPlan = (s: BorderShape): BorderPlan => kept(borderZones(s));
/** The plan of a mat over the whole screen and its borders. */
export const wholePlan = (hires: boolean, tall: boolean): BorderPlan => kept([wholeZone(hires, tall)]);
function kept(zones: BorderZone[]): BorderPlan {
  const key = JSON.stringify(zones.map(z => [z.xs, z.hires, z.multi, z.lines]));
  let p = plans.get(key);
  if (!p) { p = planned(zones); if (plans.size > 60) plans.clear(); plans.set(key, p); }
  return p;
}

/** a poke with its time: not before `from`, not after `to`, best by `due`; never where `busy` */
interface Task { poke: BorderPoke; from: number; to: number; due: number; busy?: (t: number) => boolean }
/** two pokes right after the side is opened on a line, by that line, with their values in X and A since before that: none of
 *  them before `from`, and both before `to` */
type Firsts = Map<number, { pokes: BorderPoke[]; from: number; to: number }>;

function planned(zones: BorderZone[]): BorderPlan {
  const side = zones.findIndex(z => z.what === 'side'), mat = zones.findIndex(z => z.what === 'mat');
  /** the borders that are open: the sides, and the upper and the lower one */
  const sides = side >= 0 || mat >= 0, ends = mat >= 0 || zones.some(z => z.what === 'ends'), both = sides && ends;
  const bands = Math.max(...zones.flatMap(z => z.bands)) + 1;

  /* where the VIC has the bus: the CPU stops at a read, up to three cycles before it (a write goes on) */
  const taken = new Uint8Array(314 * LINE), stop = (from: number, to: number) => { for (let t = Math.max(0, from); t <= to; t++) taken[t] = 1; };
  if (mat < 0) for (let l = 51; l < 248; l += 8) stop(l * LINE + 11, l * LINE + 53);
  for (const z of zones) for (const first of z.lines) for (let k = 0; k < (z.hires + z.multi) * z.cols; k++) for (let l = first - 1; l < first + zoneHigh(z) - 1; l++) stop(l * LINE + 54 + 2 * (z.first + k), l * LINE + 58 + 2 * (z.first + k));
  /** cycles run from t on, r a read and w a write: the one the last is done in */
  const run = (t: number, cycles: string): number => { let at = t; for (const c of cycles) { if (c === 'r') while (taken[t]) t++; at = t++; } return at; };
  const waited = (t: number, n: number): number => (n ? run(t, 'r'.repeat(n)) + 1 : t);

  /* the cycles the beam is on a column's sprites (with one to spare on each side) */
  const cols = zones.map(z => z.xs.map(x => [Math.ceil((x + 96) / 8) - 1, Math.ceil((x + widthOf(z) + 96) / 8) + 1] as const));
  const shown = (z: BorderZone, line: number) => z.lines.some(l => line >= l && line < l + zoneHigh(z));
  const onColumn = (zi: number, col: number) => (t: number): boolean => { const c = t % LINE, [a, b] = cols[zi][col]; return c >= a && c < b && shown(zones[zi], (t - c) / LINE); };
  const onAny = (t: number): boolean => zones.some((z, zi) => z.multi > 0 && z.xs.some((_, col) => onColumn(zi, col)(t)));

  /* what there is to write, row by row */
  const num = (v: number): BorderValue => ({ kind: 'number', v }), tasks: Task[] = [], start: BorderPoke[] = [], firsts: Firsts = new Map();
  /** the first line below what is seen: from there on it is the next frame's */
  const hidden = ends ? 288 : 251;
  const add = (reg: number, value: BorderValue, note: string, from: number, to: number, due = to, busy?: Task['busy']) => { tasks.push({ poke: { reg, value, note }, from, to, due, busy }); };
  /** what the frame starts with, written when nothing is seen any more */
  const first = (reg: number, value: BorderValue, note: string) => { start.push({ reg, value, note }); add(reg, value, note, hidden * LINE, 312 * LINE); };

  // the rows' pictures: $d018 on the last line above them
  const begins = [...new Set(zones.flatMap(z => z.lines))].filter(l => !(sides && ends && l === 251)).sort((a, b) => a - b);
  const rowOn = (z: BorderZone, line: number) => { let r = 0; for (let k = 1; k < z.rows; k++) if (line >= z.lines[k] || (z.lines[k] - z.lines[k - 1] > zoneHigh(z) && line >= z.lines[k - 1] + zoneHigh(z))) r = k; return r; };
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
    const n = z.cols * (z.hires + z.multi), high = zoneHigh(z);
    z.lines.forEach((line, r) => {
      const last = (line - 1) * LINE, above = r ? z.lines[r - 1] : 0, joined = r > 0 && above + high === line;
      for (let k = 0; k < n; k++) {
        const reg = 0xd001 + 2 * (z.first + k), v = num((line - 1) & 255), note = k ? '' : `${z.what === 'side' ? 'the sides' : z.what === 'mat' ? 'the sprites' : 'the rows'}' next place: from line ${line}`;
        if (r) add(reg, v, note, above * LINE, last + 50, last - 3 * LINE); else first(reg, v, k ? '' : `from line ${line}`);
      }
      for (let k = 0; k < n; k++) {
        const col = k % z.cols, layer = (k - col) / z.cols, vic = z.first + k, v: BorderValue = { kind: 'own', zone: zi, sprite: zoneSprite(z, layer, r, col) }, note = `sprite ${vic}'s colour`, [a, b] = cols[zi][col];
        if (!r) first(0xd027 + vic, v, note);
        else add(0xd027 + vic, v, note, joined ? last + b : (above + high) * LINE, last + (high - 2) * LINE, joined ? last + LINE + a - 1 : last, onColumn(zi, col));
      }
    });
  });
  if (zones.some(z => z.multi)) for (let b = 0; b < bands; b++) for (const [k, kind] of (['mc1', 'mc2'] as const).entries()) {
    const v: BorderValue = { kind, band: b }, note = k ? 'and the second' : 'the first shared colour';
    if (!b) { first(0xd025 + k, v, note); continue; }
    const then = (line: number, from: number, to: number) => { const f = firsts.get(line) ?? { pokes: [], from: line * LINE + from, to: line * LINE + to }; f.pokes.push({ reg: 0xd025 + k, value: v, note }); firsts.set(line, f); };
    if (mat >= 0) { then(zones[mat].lines[b] - 1, 0, LINE + 20); continue; }
    if (side < 0) { add(0xd025 + k, v, note, 51 * LINE, 250 * LINE); continue; }
    const z = zones[side], line = z.lines[z.bands.indexOf(b)], last = (line - 1) * LINE, bad = (l: number) => l >= 51 && l < 248 && (l - 51) % 8 === 0;
    // (twice as high, the row above has to have its own on both its last lines. With two sprites on a line there is the time
    // between them when no bad line follows)
    if (z.tall && z.cols * (z.hires + z.multi) === 2 && !bad(line) && !bad(line - 1)) { then(line - 1, cols[side][1][1], LINE + cols[side][0][0]); continue; }
    // (between the left strip and the right one, on the last line above the band)
    add(0xd025 + k, v, note, last + cols[side][z.cols / 2 - 1][1], last + 12 * LINE, last + cols[side][z.cols / 2][0], onAny);
  }
  if (ends) {
    const on = mat < 0 ? 0x3b : 0x1b;
    add(0xd011, num(on & 0xf7), '24 rows, past where they end: the lower border stays open', 248 * LINE + 1, 250 * LINE + 50, 249 * LINE);
    if (mat < 0) add(0xd011, num(on), '25 rows again', 252 * LINE, 300 * LINE, 254 * LINE);
    else {
      // (the VIC looks for bad lines when the screen is on somewhere in line $30, and opens the upper border when it is as line 51 ends)
      add(0xd011, num(0x0b), '25 rows again, the screen off as line $30 comes: a frame with no bad lines', 252 * LINE, 300 * LINE, 254 * LINE);
      add(0xd011, num(on), 'the screen on, for the border to open', 49 * LINE + 1, 51 * LINE + 50, 49 * LINE + 30);
    }
  }

  /* the parts: the sides are opened on every line from the first one seen to the last; without them the rows above and
   * those below have a part each */
  const opens = !sides ? [] : both ? every(273, 15, 1) : every(199, 51, 1);
  const cuts = !sides ? [{ line: 2, to: 40 }, { line: 246, to: 313 }] : [{ line: both ? 2 : 46, to: 313 }];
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
    const offOf = (i: number) => (firsts.has(lines[i]) || taken[lines[i] * LINE + 54] && !(taken[lines[i] * LINE + 53] && taken[lines[i] * LINE + 52]) ? 'dec' : 'off') as 'dec' | 'off';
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
      return opened(from, a) != null;
    };
    /** the wait there is before line k's side is opened, with what A and X have to be given before that */
    const opened = (from: number, a: typeof held): number | null => waitFor(firsts.has(lines[k]) ? run(from, 'rrrr') + 1 : slow[k] && a !== 'on' ? run(from, 'rr') + 1 : from, k);
    while (left.length || k < lines.length || on) {
      const last = opened(t, 'on');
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
      const at = lines[k] * LINE + OPEN, two = firsts.get(lines[k]);
      if (two) {
        // (X is free for it: this line is opened with DEC)
        const x = run(t, 'rr'), a = run(x + 1, 'rr');
        steps.push({ op: 'ldx', wait: 0, at: x, value: two.pokes[0].value }, { op: 'lda', wait: 0, at: a, value: two.pokes[1].value });
      }
      steps.push({ op: offOf(k), wait: last, at });
      t = at + 1; on = backAt(k); k++;
      if (two) {
        let w = 0;
        while (w === 1 || run(waited(t, w), 'rrrw') < two.from) w++;
        const x = run(waited(t, w), 'rrrw'), a = run(x + 1, 'rrrw');
        if (a >= two.to) throw new Error(`no time for the shared colours after line ${lines[k - 1]}`);
        steps.push({ op: 'stx', wait: w, at: x, poke: two.pokes[0] }, { op: 'poke', held: true, wait: 0, at: a, poke: two.pokes[1] });
        t = a + 1; held = two.pokes[1].value;
        if (mat < 0) { const back = run(t, 'rr'); steps.push({ op: 'x38', wait: 0, at: back }); t = back + 1; }
      }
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
  const ownAt: BorderPlan['ownAt'] = (zi, layer, col, line) => { const z = zones[zi], v = valueAt(0xd027 + zoneVic(z, layer, col), zi, col, line); return rowOf(z, v); };
  const pairAt: BorderPlan['pairAt'] = (which, zi, col, line) => { if (!starts.has(0xd025)) return 0; return bandOf(valueAt(which === 'mc1' ? 0xd025 : 0xd026, zi, col, line)); };
  /** what is there on the raster lines of a sprite's line, and what is written while it is drawn */
  const all = (reg: number, zi: number, col: number, row: number, y: number, at: (line: number) => number, of: (v: BorderValue) => number): number[] => {
    const z = zones[zi], n = z.tall ? 2 : 1;
    return [...new Set(every(n, z.lines[row] + n * y, 1).flatMap(l => [at(l), ...(writes.get(reg) ?? []).filter(w => Math.floor(w.at / LINE) === l && onColumn(zi, col)(w.at)).map(w => of(w.value))]))];
  };
  const rowOf = (z: BorderZone, v: BorderValue): number => (v.kind === 'own' ? Math.floor(v.sprite / z.cols) % z.rows : 0), bandOf = (v: BorderValue): number => (v.kind === 'mc1' || v.kind === 'mc2' ? v.band : 0);
  return {
    zones, bands, start, parts, ownAt, pairAt,
    ownOn: (zi, layer, col, row, y) => all(0xd027 + zoneVic(zones[zi], layer, col), zi, col, row, y, l => ownAt(zi, layer, col, l), v => rowOf(zones[zi], v)),
    pairOn: (which, zi, col, row, y) => all(which === 'mc1' ? 0xd025 : 0xd026, zi, col, row, y, l => pairAt(which, zi, col, l), bandOf),
  };
}
const h = (n: number) => `$${n.toString(16)}`;
