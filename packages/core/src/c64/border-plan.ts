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
import { rasterTime, type RasterFirsts, type RasterPart, type RasterPoke, type RasterStep, type RasterTask } from './raster-time';
import { LINE } from './sprite-mat';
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
export type BorderPoke = RasterPoke<BorderValue>;
export type BorderStep = RasterStep<BorderValue>;
export type BorderPart = RasterPart<BorderValue>;
type Task = RasterTask<BorderValue>;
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

function planned(zones: BorderZone[]): BorderPlan {
  const side = zones.findIndex(z => z.what === 'side'), mat = zones.findIndex(z => z.what === 'mat');
  /** the borders that are open: the sides, and the upper and the lower one */
  const sides = side >= 0 || mat >= 0, ends = mat >= 0 || zones.some(z => z.what === 'ends'), both = sides && ends;
  const bands = Math.max(...zones.flatMap(z => z.bands)) + 1;

  /* where the VIC has the bus: the CPU stops at a read, up to three cycles before it (a write goes on) */
  const taken = new Uint8Array(314 * LINE), stop = (from: number, to: number) => { for (let t = Math.max(0, from); t <= to; t++) taken[t] = 1; };
  if (mat < 0) for (let l = 51; l < 248; l += 8) stop(l * LINE + 11, l * LINE + 53);
  for (const z of zones) for (const first of z.lines) for (let k = 0; k < (z.hires + z.multi) * z.cols; k++) for (let l = first - 1; l < first + zoneHigh(z) - 1; l++) stop(l * LINE + 54 + 2 * (z.first + k), l * LINE + 58 + 2 * (z.first + k));
  /* the cycles the beam is on a column's sprites (with one to spare on each side) */
  const cols = zones.map(z => z.xs.map(x => [Math.ceil((x + 96) / 8) - 1, Math.ceil((x + widthOf(z) + 96) / 8) + 1] as const));
  const shown = (z: BorderZone, line: number) => z.lines.some(l => line >= l && line < l + zoneHigh(z));
  const onColumn = (zi: number, col: number) => (t: number): boolean => { const c = t % LINE, [a, b] = cols[zi][col]; return c >= a && c < b && shown(zones[zi], (t - c) / LINE); };
  const onAny = (t: number): boolean => zones.some((z, zi) => z.multi > 0 && z.xs.some((_, col) => onColumn(zi, col)(t)));

  /* what there is to write, row by row */
  const num = (v: number): BorderValue => ({ kind: 'number', v }), tasks: Task[] = [], start: BorderPoke[] = [], firsts: RasterFirsts<BorderValue> = new Map();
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

  const { synced, stepped } = rasterTime<BorderValue>(taken, { same: (a, b) => a.kind === 'number' && b.kind === 'number' && a.v === b.v, firsts, x38: mat < 0 });

  /* the parts: the sides are opened on every line from the first one seen to the last; without them the rows above and
   * those below have a part each */
  const opens = !sides ? [] : both ? every(273, 15, 1) : every(199, 51, 1);
  const cuts = !sides ? [{ line: 2, to: 40 }, { line: 246, to: 313 }] : [{ line: both ? 2 : 46, to: 313 }];
  const parts = cuts.map(({ line, to }, i): BorderPart => {
    const { lead, base, t } = synced(line), mine = tasks.filter(k => k.from < to * LINE && (i === 0 || k.from >= cuts[i - 1].to * LINE));
    return { line, lead, base, ...stepped(mine, opens, t) };
  });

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
