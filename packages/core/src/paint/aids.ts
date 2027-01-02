/* =====================================================================
 * Help with the C64's colours in Paint (spec 10.12): what each cell has and has no room for, and ways around it. Another
 * background, another mode, the colours that all sprites or characters share; what does not fit in the nearest colours or as
 * dots of two that do; and what is left over as sprites on top of the picture.
 * ===================================================================== */
import { CONV_MODES, STEPS, thresholdOf, type ConvDither, type ConvMode } from '../c64/picture-convert';
import { charPixels } from '../c64/picture-chars';
import { C64_COLOR_NAMES } from '../script-screen';
import { bitsOf, CharCells, colourDistances, NO_CHAR, PictureCells, POP, UNSEEN } from './cells';
import { charBacks, compile, flatten, pairOf, type Compiled } from './compile';
import { addLayer, backAt, blackOnly, celOf, changeMode, layerGrid, layerOf, NONE, PAINT_LAYERS_MAX, PAINT_MODES, paintField, withCel, type Cel, type PaintDoc, type PaintLayer, type PaintMode } from './doc';
import { paletteSpace } from './palette';

// ---- what a cell has ----------------------------------------------------------------------------------------------
/** one of the colours a cell has: where the C64 has it, and how many pixels it draws */
export interface CellSlot { where: string; colour: number; pixels: number; /** all the screen's, and not the cell's own */ shared: boolean }
export interface CellReport {
  /** what it is: a cell of the picture or a sprite, and where it begins and how large it is, in the screen's pixels */
  what: string; x: number; y: number; w: number; h: number;
  slots: CellSlot[];
  /** the colours that were drawn there and have no room, each with the one it is shown in */
  lost: { colour: number; as: number; pixels: number }[];
  /** how many more colours it could have */
  free: number;
  /** anything else that is wrong there */
  note: string;
  /** which of its characters the C64 has there, and of which kind */
  info: string;
}
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** what the cell at a place of the screen has; on a layer of sprites the sprite there */
export function cellReport(d: PaintDoc, f: number, id: string | null, x: number, y: number, c: Compiled = compile(d, f)): CellReport | null {
  const l = layerOf(d, id), D = colourDistances(d.palette);
  if (l?.sprites) {
    const s = c.sprites.find(k => k.layer.id === l.id);
    if (!s) return null;
    const g = s.grid, k = l.sprites, cw = k.mc ? 12 : 24, gx = Math.floor((x - g.x) / g.pw), gy = Math.floor((y - g.y) / g.ph);
    if (gx < 0 || gy < 0 || gx >= g.w || gy >= g.h) return null;
    const col = Math.floor(gx / cw), row = Math.floor(gy / 21), n = row * k.cols + col, own = s.sprites[n * 64 + 63] & 15, [m1, m2] = pairOf(d, l, row), got = new Array<number>(16).fill(0);
    for (let j = 0; j < 21; j++) for (let i = 0; i < cw; i++) { const v = s.cel.px[(row * 21 + j) * g.w + col * cw + i]; if (v !== NONE) got[v]++; }
    // (a colour of its own that nothing is drawn in, or that is one of the others, is room for one more)
    const mine = got[own] > 0 && !(k.mc && (own === m1 || own === m2)), set = k.mc ? [m1, m2, own] : [own], lost = bitsOf(got.reduce((m, v, i) => (v ? m | (1 << i) : m), 0)).filter(v => !set.includes(v));
    return {
      what: `Sprite ${n + 1}`, x: g.x + col * cw * g.pw, y: g.y + row * 21 * g.ph, w: cw * g.pw, h: 21 * g.ph,
      slots: [...(k.mc ? ['$d025', '$d026'].map((r, i) => ({ where: `${r}, ${k.pairs ? 'this layer\'s' : 'all sprites\''}`, colour: [m1, m2][i], pixels: got[[m1, m2][i]], shared: true })) : []), ...(mine ? [{ where: 'its own', colour: own, pixels: got[own], shared: false }] : [])],
      lost: lost.map(v => ({ colour: v, as: set.reduce((a, b) => (D[v * 16 + b] < D[v * 16 + a] ? b : a)), pixels: got[v] })), free: mine || lost.length ? 0 : 1, note: '', info: '',
    };
  }
  if (x < 0 || y < 0 || x >= d.w || y >= d.h || !c.flat) return null;
  const cx = x >> 3, cy = y >> 3, cols = d.w / 8, at = { x: cx * 8, y: cy * 8, w: 8, h: 8 }, info = PAINT_MODES[d.mode];
  if (c.chars) {
    const t = c.chars.chars, n = cy * cols + cx, code = t.screen[n], col = t.color[n] & 15, multi = t.mode === 'multi' && (col & 8) !== 0, which = t.mode === 'ecm' ? code >> 6 : 0, own = multi || t.mode === 'multi' ? col & 7 : col, got = new Array<number>(16).fill(0);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const v = c.flat.px[(cy * 8 + j) * d.w + cx * 8 + i]; got[v === NONE ? d.bg : v]++; }
    const backs = charBacks(d), shared = multi ? [0, 1, 2] : [which], set = [...shared.map(k => backs[k]), own], mine = got[own] > 0 && !shared.some(k => backs[k] === own);
    const lost = bitsOf(got.reduce((m, v, i) => (v ? m | (1 << i) : m), 0)).filter(v => !set.includes(v));
    return {
      what: `${d.sheet ? 'Character' : 'Cell'} ${d.sheet ? n : `${cx}, ${cy}`}`, ...at, slots: [...shared.map(k => ({ where: `$d02${1 + k}${k ? '' : ', the background'}`, colour: backs[k], pixels: got[backs[k]], shared: true })), ...(mine ? [{ where: multi ? 'its own (of the first eight)' : 'its own', colour: own, pixels: got[own], shared: false }] : [])],
      lost: lost.map(v => ({ colour: v, as: set.reduce((a, b) => (D[v * 16 + b] < D[v * 16 + a] ? b : a)), pixels: got[v] })), free: mine || lost.length ? 0 : 1,
      note: c.chars.over[n] === NO_CHAR ? `there is no character left for it: ${c.chars.used} different ones are needed, and there are ${c.chars.max}` : '',
      info: [...(d.sheet || c.chars.over[n] === NO_CHAR ? [] : [`character ${t.mode === 'ecm' ? code & 63 : code}`]), ...(t.mode === 'multi' ? [multi ? 'multicolour' : 'hires'] : [])].join(', '),
    };
  }
  const cell = cy * 40 + cx, mode = d.mode as ConvMode, m = CONV_MODES[mode];
  if (m.bug && cx < 3) return { what: `Cell ${cx}, ${cy}`, ...at, slots: [], lost: [], free: 0, note: `the VIC draws nothing of its own in the first 24 pixels in ${m.label}${c.picture!.over[cell] === UNSEEN ? ': what is drawn here is not seen' : ''}`, info: '' };
  const s = new PictureCells(mode, d.bg, d.bgs, D), line = s.lines, two = info.fields === 2, got = new Array<number>(16).fill(0), rows = line ? [y & 7] : [0, 1, 2, 3, 4, 5, 6, 7];
  s.solve(cell, c.flat.px, c.flat.px2);
  for (const px of two ? [c.flat.px, c.flat.px2!] : [c.flat.px]) for (const r of rows) for (let i = 0; i < s.cw; i++) { const v = px[(cy * 8 + r) * s.w + cx * s.cw + i]; got[v === NONE ? s.back(cy * 8 + r) : v]++; }
  const set = [...new Set([...s.setAt(0, y & 7), ...(two ? s.setAt(1, y & 7) : [])])], a = s.setAt(0, y & 7), b = two && line ? s.setAt(1, y & 7) : null, wide = m.wide;
  const slots: CellSlot[] = wide
    ? [{ where: '$d021, the background', colour: a[0], pixels: got[a[0]], shared: true }, ...[a, ...(b ? [b] : [])].flatMap((q, k) => [1, 2].map(i => ({ where: `screen${line ? ' of this line' : ''}${b ? `, picture ${k + 1}` : ''}`, colour: q[i], pixels: got[q[i]], shared: false }))), { where: `colour RAM${line ? ', all of the cell\'s' : ''}`, colour: a[3], pixels: got[a[3]], shared: false }]
    : [1, 0].map(i => ({ where: `screen${line ? ' of this line' : ''}`, colour: a[i], pixels: got[a[i]], shared: false }));
  const seen = new Set<number>(), used = slots.filter((q) => { if (q.shared) { seen.add(q.colour); return true; } if (!q.pixels || seen.has(q.colour)) return false; seen.add(q.colour); return true; });
  return {
    what: `Cell ${cx}, ${cy}${line ? `, line ${y & 7}` : ''}`, ...at, slots: used,
    lost: bitsOf(got.reduce((k, v, i) => (v ? k | (1 << i) : k), 0)).filter(v => !set.includes(v)).map(v => ({ colour: v, as: set.reduce((p, q) => (D[v * 16 + q] < D[v * 16 + p] ? q : p)), pixels: got[v] })), free: Math.max(0, slots.length - used.length), note: '', info: '',
  };
}
/** how many colours are drawn in each cell of the picture (of its worst line, in the FLI modes), and how many it can have */
export function cellHeat(d: PaintDoc, f: number, c: Compiled = compile(d, f)): { cols: number; rows: number; n: Uint8Array; room: number } | null {
  if (!c.flat) return null;
  const pw = PAINT_MODES[d.mode].pw, w = d.w / pw, cw = 8 / pw, cols = d.w / 8, rows = d.h / 8, n = new Uint8Array(cols * rows), line = ['fli', 'afli', 'ifli'].includes(d.mode);
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    let most = 0, all = 0;
    for (let y = 0; y < 8; y++) { let m = 0; for (const px of c.flat.px2 ? [c.flat.px, c.flat.px2] : [c.flat.px]) for (let x = 0; x < cw; x++) { const v = px[(cy * 8 + y) * w + cx * cw + x]; m |= 1 << (v === NONE ? backAt(d, cy * 8 + y) : v); } all |= m; most = Math.max(most, POP[m]); }
    n[cy * cols + cx] = line ? most : POP[all];
  }
  const room: Record<PaintMode, number> = { hires: 2, mc: 4, fli: 4, afli: 2, ifli: 4, mci: 4, text: 2, mctext: 4, ecm: 2, sprites: 1 };
  return { cols, rows, n, room: room[d.mode] };
}
/** The places that are wrong, one after another: cells from left to right and down, then sprites. */
export function wrongPlaces(d: PaintDoc, c: Compiled): { x: number; y: number; w: number; h: number; layer: string | null }[] {
  const out: { x: number; y: number; w: number; h: number; layer: string | null }[] = [], over = c.picture?.over ?? c.chars?.over, cols = d.w / 8;
  if (over) for (let i = 0; i < over.length; i++) if (over[i]) out.push({ x: (i % cols) * 8, y: Math.floor(i / cols) * 8, w: 8, h: 8, layer: null });
  for (const s of c.sprites) { const k = s.layer.sprites!, cw = (k.mc ? 12 : 24) * s.grid.pw, ch = 21 * s.grid.ph; for (let i = 0; i < s.over.length; i++) if (s.over[i]) out.push({ x: s.grid.x + (i % k.cols) * cw, y: s.grid.y + Math.floor(i / k.cols) * ch, w: cw, h: ch, layer: s.layer.id }); }
  return out;
}

/** Sprites with something drawn in a border that is closed, where the C64 does not show it: how many, and which of the borders
 *  are to be opened for them (at a corner both are). */
export function hiddenInBorder(d: PaintDoc, c: Compiled): { n: number; side: boolean; ends: boolean } {
  let n = 0, side = false, ends = false;
  if (!d.mat && !(d.side && d.ends)) for (const s of c.sprites) {
    const { cols, mc } = s.layer.sprites!, cw = mc ? 12 : 24, g = s.grid, hid = new Set<number>();
    for (let i = 0; i < s.cel.px.length; i++) {
      if (s.cel.px[i] === NONE) continue;
      const px = i % g.w, py = (i - px) / g.w, x = g.x + px * g.pw, y = g.y + py * g.ph, out = !d.side && (x + g.pw <= 0 || x >= 320), off = !d.ends && (y + g.ph <= 0 || y >= 200);
      if (out) side = true;
      if (off) ends = true;
      if (out || off) hid.add(Math.floor(py / 21) * cols + Math.floor(px / cw));
    }
    n += hid.size;
  }
  return { n, side, ends };
}

// ---- other choices ------------------------------------------------------------------------------------------------
/** how many cells do not fit with each of the sixteen colours as the background; null: the mode has none of its own */
export function backsTried(d: PaintDoc, f: number): number[] | null {
  const info = PAINT_MODES[d.mode];
  if (info.kind === 'sprites' || d.mode === 'hires' || d.mode === 'afli' || blackOnly(d)) return null;
  const flat = flatten(d, f), D = colourDistances(d.palette), out: number[] = [];
  // (what is not drawn is the background, whatever that is)
  for (let bg = 0; bg < 16; bg++) {
    let bad = 0;
    if (info.kind === 'picture') { const s = new PictureCells(d.mode as ConvMode, bg, null, D); for (let cell = 0; cell < 1000; cell++) { if (cell % 40 < s.first) continue; s.solve(cell, flat.px, flat.px2); if (s.over) bad++; } }
    else { const s = new CharCells(info.char!, [bg, ...d.ext], D), cols = d.w / 8; for (let n = 0; n < cols * (d.h / 8); n++) if (s.solve(flat.px, Math.floor(n / cols) * 8 * d.w + (n % cols) * 8, d.w, null).over) bad++; }
    out.push(bad);
  }
  return out;
}
/** How many cells do not fit in each mode the picture can be changed to, and how many lose something that is drawn in them: where
 *  the mode shows nothing, detail finer than its pixels, a charset's characters past the last it has. */
export function modesTried(d: PaintDoc, f: number): { mode: PaintMode; bad: number; lost: number }[] {
  const kind = PAINT_MODES[d.mode].kind, full = d.w === 320 && d.h === 200 && !d.sheet, list = (Object.keys(PAINT_MODES) as PaintMode[]).filter(m => m !== 'sprites' && (full ? true : PAINT_MODES[m].kind === kind));
  if (kind === 'sprites') return [];
  const one: PaintDoc = { ...d, frames: [d.frames[f]], clips: [] };
  return list.map((mode) => {
    const t = mode === d.mode ? one : changeMode(one, mode), c = compile(t, 0), over = c.picture?.over ?? c.chars!.over;
    let bad = 0, lost = 0;
    for (const v of over) if (v) { if (v === UNSEEN) lost++; else bad++; }
    if (t.h < d.h) { const { px } = flatten(d, f), cols = d.w / 8; for (let n = cols * (t.h / 8); n < cols * (d.h / 8); n++) { const at = Math.floor(n / cols) * 8 * d.w + (n % cols) * 8; let some = false; for (let i = 0; i < 64 && !some; i++) some = px[at + (i >> 3) * d.w + (i & 7)] !== NONE; if (some) lost++; } }
    // (detail that pixels two wide do not have)
    return { mode, bad, lost: PAINT_MODES[mode].pw > PAINT_MODES[d.mode].pw ? lost + fineCells(d, f) : lost };
  });
}
/** how many cells have detail one pixel wide */
function fineCells(d: PaintDoc, f: number): number {
  const { px } = flatten(d, f);
  let n = 0;
  for (let cy = 0; cy < d.h / 8; cy++) for (let cx = 0; cx < d.w / 8; cx++) { let fine = false; for (let y = 0; y < 8 && !fine; y++) for (let x = 0; x < 8; x += 2) { const i = (cy * 8 + y) * d.w + cx * 8 + x; if (px[i] !== px[i + 1]) { fine = true; break; } } if (fine) n++; }
  return n;
}
/** how good a choice is: first how many places do not fit with it, then how many colours they have too many */
const PLACE = 1e7;
/** The two colours all the sprites had best share, for what is drawn in them in all the frames (or one): those with the fewest
 *  sprites that have too many colours. `now`: how many those are with the ones they share. */
export function sharedTried(d: PaintDoc, frames: readonly number[]): { mc: [number, number]; bad: number; now: number } | null {
  const needs: number[] = [];
  for (const l of d.layers) { const s = l.sprites; if (!s?.mc || s.pairs || !l.visible) continue; for (const f of frames) { const { px } = celOf(d, f, l), w = s.cols * 12; for (let n = 0; n < s.cols * s.rows; n++) { let m = 0; const at = Math.floor(n / s.cols) * 21 * w + (n % s.cols) * 12; for (let y = 0; y < 21; y++) for (let x = 0; x < 12; x++) { const v = px[at + y * w + x]; if (v !== NONE) m |= 1 << v; } if (m) needs.push(m); } } }
  if (!needs.length) return null;
  let best: [number, number] = [d.mc[0], d.mc[1]];
  const bad = (a: number, b: number) => needs.reduce((n, m) => { const k = POP[m & ~(1 << a) & ~(1 << b)] - 1; return k > 0 ? n + PLACE + k : n; }, 0), now = bad(...best);
  let least = now;
  for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) { const n = bad(a, b); if (n < least) { least = n; best = [a, b]; } }
  return { mc: best, bad: Math.floor(least / PLACE), now: Math.floor(now / PLACE) };
}
/** $d022 and $d023 (and $d024) for a screen of characters: the ones that leave fewest cells with too many colours. `now`: how many
 *  have that with those it has. */
export function extTried(d: PaintDoc, f: number): { ext: [number, number, number]; bad: number; now: number } | null {
  const info = PAINT_MODES[d.mode];
  if (info.char !== 'multi' && info.char !== 'ecm') return null;
  const { px } = flatten(d, f), cols = d.w / 8, needs: { m: number; pairs: boolean; n: number }[] = [], by = new Map<number, number>(), at = (i: number): number => (px[i] === NONE ? d.bg : px[i]);
  // (what a cell needs: its colours, and whether its pixels are two and two alike, as multicolour has them)
  for (let n = 0; n < cols * (d.h / 8); n++) { let m = 0, pairs = true; const o = Math.floor(n / cols) * 8 * d.w + (n % cols) * 8; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = o + y * d.w + x; m |= 1 << at(i); if ((x & 1) && at(i) !== at(i - 1)) pairs = false; } if (pairs) m |= 1 << 16; by.set(m, (by.get(m) ?? 0) + 1); }
  for (const [m, n] of by) needs.push({ m: m & 0xffff, pairs: m > 0xffff, n });
  const ecm = info.char === 'ecm', high = (m: number): boolean => (m & 0xff00) !== 0, much = (m: number, pairs: boolean, a: number, b: number, c: number): number => {
    if (ecm) return Math.min(...[d.bg, a, b, c].map(k => Math.max(0, POP[m & ~(1 << k)] - 1)));
    const fine = m & ~(1 << d.bg), wide = fine & ~(1 << a) & ~(1 << b);
    return (POP[fine] < 2 && !high(fine)) || (pairs && POP[wide] < 2 && !high(wide)) ? 0 : Math.max(1, Math.min(POP[fine], POP[wide]) - 1);
  };
  const over = (a: number, b: number, c: number): number => needs.reduce((s, { m, pairs, n }) => { const k = much(m, pairs, a, b, c); return k ? s + n * (PLACE + k) : s; }, 0), now = over(...d.ext);
  let best: [number, number, number] = [...d.ext], least = now;
  for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) for (let c = ecm ? b + 1 : 15; c < 16; c++) { const n = over(a, b, c); if (n < least) { least = n; best = [a, b, ecm ? c : d.ext[2]]; } }
  return { ext: best, bad: Math.floor(least / PLACE), now: Math.floor(now / PLACE) };
}

// ---- put right ----------------------------------------------------------------------------------------------------
/** A layer of a frame with what has no room in it in colours that are there: the nearest, or dots of two. `low`: it is the lowest
 *  of those that are put right, and what nothing is drawn in, in any layer, is drawn too where a cell does without the
 *  background. */
function shownCel(d: PaintDoc, f: number, l: PaintLayer, c: Compiled, how: 'near' | ConvDither, low: boolean): Cel {
  const cel = celOf(d, f, l), g = layerGrid(d, l, cel), { M, P } = paletteSpace(d.palette), D = colourDistances(d.palette), t = thresholdOf(how === 'near' || how === 'none' ? 'bayer4' : how);
  const mixes = new Map<string, [number, number, number]>();
  /** the two of `set` that make `v` together, and how much of the second */
  const mix = (v: number, set: readonly number[]): [number, number, number] => {
    const key = `${v}|${set.join()}`, had = mixes.get(key);
    if (had) return had;
    let best: [number, number, number] = [set[0], set[0], 0], least = Infinity;
    for (const a of set) for (const b of set) for (let s = 0; s <= STEPS; s++) { const o = ((a * 16 + b) * (STEPS + 1) + s) * 3, e = (M[o] - P[v * 3]) ** 2 + (M[o + 1] - P[v * 3 + 1]) ** 2 + (M[o + 2] - P[v * 3 + 2]) ** 2 + (s ? D[a * 16 + b] * 0.06 : 0); if (e < least) { least = e; best = [a, b, s / STEPS]; } }
    mixes.set(key, best);
    return best;
  };
  const dot = (v: number, set: readonly number[], x: number, y: number): number => { const [a, b, q] = mix(v, set); return q > t(x, y) ? b : a; };
  /** the colour of the set that `v` is drawn in, at a place of the layer */
  const inSet = (v: number, set: readonly number[], x: number, y: number): number => (set.includes(v) ? v : how === 'near' ? set.reduce((a, b) => (D[v * 16 + b] < D[v * 16 + a] ? b : a)) : dot(v, set, x, y));
  if (l.sprites) {
    const s = c.sprites.find(k => k.layer.id === l.id), k = l.sprites, cw = k.mc ? 12 : 24;
    if (!s?.off) return cel;
    return { ...cel, px: cel.px.map((v, i) => { if (!s.off![i] || v === NONE) return v; const x = i % g.w, y = (i - x) / g.w, row = Math.floor(y / 21), own = s.sprites[(row * k.cols + Math.floor(x / cw)) * 64 + 63] & 15; return inSet(v, k.mc ? [...pairOf(d, l, row), own] : [own], x, y); }) };
  }
  const flat = c.flat!, outs: (Uint8Array | null)[] = [null, null], pxs = [cel.px, cel.px2 ?? cel.px], flats = [flat.px, flat.px2 ?? flat.px];
  /** whether the pixel is this layer's to change: what is seen there is its own, or is the background */
  const mine = (i: number, k: number): boolean => pxs[k][i] === flats[k][i] && (low || pxs[k][i] !== NONE), put = (i: number, k: number, was: number, to: number): void => { if (to !== was) (outs[k] ??= pxs[k].slice())[i] = to; };
  if (c.picture) {
    const s = new PictureCells(d.mode as ConvMode, d.bg, d.bgs, D), { cw, w } = s, { over } = c.picture;
    for (let cell = 0; cell < 1000; cell++) {
      const cx = cell % 40, cy = (cell - cx) / 40;
      if (!over[cell] || cx < s.first) continue;
      s.solve(cell, flat.px, flat.px2);
      for (const k of (flat.px2 ? [0, 1] : [0]) as (0 | 1)[]) for (let y = 0; y < 8; y++) { const back = s.back(cy * 8 + y), set = [...new Set(s.setAt(k, y))]; for (let x = 0; x < cw; x++) { const px = cx * cw + x, py = cy * 8 + y, i = py * w + px; if (!mine(i, k)) continue; const v = pxs[k][i] === NONE ? back : pxs[k][i]; put(i, k, v, inSet(v, set, px, py)); } }
    }
  } else {
    const { chars: p, over } = c.chars!, backs = charBacks(d), seen = charPixels(p), at = (i: number): number => (flat.px[i] === NONE ? backs[0] : flat.px[i]);
    for (let n = 0; n < over.length; n++) {
      if (!over[n]) continue;
      const cx = n % p.cols, cy = (n - cx) / p.cols, col = p.color[n] & 15, multi = p.mode === 'multi' && (col & 8) !== 0, set = [...new Set(multi ? [backs[0], backs[1], backs[2], col & 7] : [backs[p.mode === 'ecm' ? p.screen[n] >> 6 : 0], p.mode === 'multi' ? col & 7 : col])];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const px = cx * 8 + x, py = cy * 8 + y, i = py * d.w + px, e = i - (x & 1);
        if (!mine(i, 0)) continue;
        // (as it is shown, where dots would not do: a cell with a character that is there already, and two colours in one wide pixel)
        put(i, 0, at(i), how === 'near' || over[n] === NO_CHAR || (multi && at(e) !== at(e + 1)) ? seen[i] : inSet(at(i), set, multi ? px >> 1 : px, py));
      }
    }
  }
  return !outs[0] && !outs[1] ? cel : { ...cel, px: outs[0] ?? cel.px, ...(cel.px2 ? { px2: outs[1] ?? cel.px2 } : {}) };
}
type Within = { x: number; y: number; w: number; h: number } | null;
/** What has no room drawn in what has: in the nearest colour, or as dots of two. Of a frame, in every layer that is seen and
 *  not locked (`only`: in that one), and in all of it or within `box`, in the screen's pixels. */
export function putRight(d: PaintDoc, f: number, how: 'near' | ConvDither, only: string | null = null, box: Within = null): PaintDoc {
  let out = rightOnce(d, f, how, only, box);
  // (dots can be more different characters than there are: a cell that has none left takes one that is there)
  for (let n = 0; n < 4 && out !== d && PAINT_MODES[d.mode].char && !d.sheet && compile(out, f).chars!.over.includes(NO_CHAR); n++) {
    const next = rightOnce(out, f, how, only, box);
    if (next === out) break;
    out = next;
  }
  return out;
}
function rightOnce(d: PaintDoc, f: number, how: 'near' | ConvDither, only: string | null, box: Within): PaintDoc {
  const c = compile(d, f);
  let out = d, low = true;
  for (const l of d.layers) {
    if (!l.visible || l.locked || (only && l.id !== only)) continue;
    const was = celOf(d, f, l), g = layerGrid(d, l, was), within = (a: Uint8Array, b: Uint8Array): Uint8Array => {
      if (!box || a === b) return b;
      let some = false;
      const px = b.map((v, i) => { const x = g.x + (i % g.w) * g.pw, y = g.y + Math.floor(i / g.w) * g.ph; if (v === a[i]) return v; if (x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h) { some = true; return v; } return a[i]; });
      return some ? px : a;
    };
    const made = shownCel(d, f, l, c, how, low), px = within(was.px, made.px), px2 = was.px2 && made.px2 ? within(was.px2, made.px2) : made.px2;
    if (px !== was.px || px2 !== was.px2) out = withCel(out, f, l.id, { ...made, px, ...(px2 ? { px2 } : {}) });
    if (!l.sprites) low = false;
  }
  return out;
}

/** What has no room in the picture as sprites on top of it: a layer of hires sprites, whose pixels are as wide as the
 *  picture's, where it is needed most. What they cover is drawn in the picture as it is shown. null: nothing is wrong, it is no
 *  whole screen that sprites can lie over, or it has as many layers as it can have. */
export function liftRest(d: PaintDoc, f: number): { doc: PaintDoc; id: string; left: number } | null {
  const c = compile(d, f), pw = PAINT_MODES[d.mode].pw, off = c.picture?.off ?? c.chars?.off;
  if (!off || !c.flat || d.mat || !paintField(d).border || d.layers.length >= PAINT_LAYERS_MAX) return null;
  const w = d.w / pw, px = c.flat.px;
  let x0 = w, x1 = 0, y0 = d.h, y1 = 0;
  for (let i = 0; i < off.length; i++) if (off[i]) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  if (x1 <= x0) return null;
  const cols = Math.min(8, Math.max(1, Math.ceil((x1 - x0) / 24))), rows = Math.min(10, Math.max(1, Math.ceil((y1 - y0) / 21))), sw = cols * 24, sh = rows * 21;
  /* where they cover most of it: along, and down */
  const along = new Int32Array(w), down = new Int32Array(d.h);
  for (let i = 0; i < off.length; i++) if (off[i]) { along[i % w]++; down[Math.floor(i / w)]++; }
  const best = (a: Int32Array, lo: number, hi: number, n: number) => { if (hi - lo <= n) return Math.max(0, Math.min(a.length - n, Math.round(lo - (n - (hi - lo)) / 2))); let at = lo, most = -1; for (let s = lo; s <= hi - n; s++) { let q = 0; for (let k = s; k < s + n; k++) q += a[k]; if (q > most) { most = q; at = s; } } return at; };
  const sx = best(along, x0, x1, sw), sy = best(down, y0, y1, sh), cel = new Uint8Array(sw * sh).fill(NONE), took = new Uint8Array(off.length);
  for (let n = 0; n < cols * rows; n++) {
    const ox = sx + (n % cols) * 24, oy = sy + Math.floor(n / cols) * 21, got = new Array<number>(16).fill(0), each = (go: (i: number, q: number) => void) => { for (let y = 0; y < 21; y++) for (let x = 0; x < 24; x++) { const px0 = ox + x, py = oy + y; if (px0 >= 0 && py >= 0 && px0 < w && py < d.h) go(py * w + px0, (py - sy) * sw + px0 - sx); } };
    each((i) => { if (off[i] && px[i] !== NONE) got[px[i]]++; });
    const own = got.indexOf(Math.max(...got));
    if (got[own]) each((i, q) => { if (off[i] && px[i] === own) { cel[q] = own; took[i] = 1; } });
  }
  /* under them the picture has what the C64 shows there, so that the cells fit */
  const made = putRight(d, f, 'near');
  let doc = d;
  for (const l of d.layers) { if (l.sprites || !l.visible || l.locked) continue; const was = celOf(d, f, l), right = celOf(made, f, l); if (right.px !== was.px) doc = withCel(doc, f, l.id, { ...was, px: was.px.map((v, i) => (took[i] && v !== NONE ? right.px[i] : v)) }); }
  const a = addLayer(doc, { name: 'Lifted colours', sprites: { x: sx * pw, y: sy, cols, rows, mc: false, wide: pw === 2, tall: false, behind: false } });
  doc = withCel(a.doc, f, a.id, { px: cel });
  return { doc, id: a.id, left: compile(doc, f).bad };
}
/** the most sprites there are on a raster line of a frame, and the lines that have more than eight */
export function spriteLines(d: PaintDoc, f: number): { most: number; over: { from: number; to: number; n: number }[] } {
  const n = new Uint8Array(400), base = 100;
  for (const l of d.layers) {
    const s = l.sprites;
    if (!s || !l.visible) continue;
    const c = celOf(d, f, l), g = layerGrid(d, l, c);
    // (a row of sprites with nothing in it needs none)
    for (let r = 0; r < s.rows; r++) for (let k = 0; k < s.cols; k++) { const cw = s.mc ? 12 : 24; let some = false; for (let y = 0; y < 21 && !some; y++) for (let x = 0; x < cw; x++) if (c.px[(r * 21 + y) * g.w + k * cw + x] !== NONE) { some = true; break; } if (some) for (let y = 0; y < 21 * g.ph; y++) { const q = g.y + r * 21 * g.ph + y + base; if (q >= 0 && q < n.length) n[q]++; } }
  }
  const over: { from: number; to: number; n: number }[] = [];
  let most = 0;
  n.forEach((v, i) => { most = Math.max(most, v); if (v < 9) return; const last = over[over.length - 1]; if (last && last.to === i - base - 1 && last.n === v) last.to++; else over.push({ from: i - base, to: i - base, n: v }); });
  return { most, over };
}
/** a sentence for what is wrong in a frame, or '' */
export function troubles(d: PaintDoc, c: Compiled): string[] {
  const out: string[] = [], over = c.picture?.over ?? c.chars?.over;
  if (over) {
    let many = 0, unseen = 0, chars = 0;
    for (const v of over) if (v === UNSEEN) unseen++; else if (v === NO_CHAR) chars++; else if (v) many++;
    if (many) out.push(`${count(many, 'cell')} with more colours than there is room for`);
    if (chars) out.push(`${c.chars!.used} different characters, and there are ${c.chars!.max}`);
    if (unseen) out.push(`${count(unseen, 'cell')} drawn in where the mode shows nothing (the first 24 pixels)`);
  }
  const s = c.sprites.reduce((n, k) => n + k.over.reduce((a, v) => a + (v ? 1 : 0), 0), 0);
  if (s) out.push(`${count(s, 'sprite')} with more colours than ${s === 1 ? 'it' : 'they'} can have`);
  const h = hiddenInBorder(d, c).n;
  if (h) out.push(`${count(h, 'sprite')} in the border, which is closed: what is drawn there is not seen`);
  return out;
}
export const colourName = (c: number): string => (c === NONE ? 'see-through' : C64_COLOR_NAMES[c]);
