/* =====================================================================
 * A picture of Paint's as a program that shows it on a C64 (spec 10.12, Export): its sprites where they lie, over the picture and
 * in the borders, and its frames one after another, each as long as it is shown. A source for Kick Assembler or 64tass with all
 * the data in it, and the .prg Mimir's own assembler makes of it. Here is what is shown and when; show-code.ts writes it.
 *
 * A picture of a mode with nothing else in it is shown by that mode's template (asm-picture-templates.ts), and a still mat of
 * sprites as Convert picture shows one (asm-converted.ts). The rest is made here, in one of two ways:
 *
 *   with eight sprites at most in a frame and the side border closed every sprite is one of the VIC's own, and its registers are
 *   written when the frame comes, and not again: there is nothing to keep time with;
 *   else they are used again further down, or the side border is open: interrupts go along with the beam (show-plan.ts). What
 *   they write is in the code itself (LDA #), and a new frame puts its own numbers there.
 *
 * An animation has what is new in each frame, and not the frames: runs of bytes, each with where it goes. Sprites have all their
 * pictures in the bank when there is room, and only change which one they show; else the next frame's are written where nothing
 * is shown from, while the one before is seen.
 * ===================================================================== */
import { irqOn } from '../asm-templates';
import { bytes, h2, h4, L, latenessOut, program, rasterCode, sideCode, source, wait } from '../asm-show';
import { pictureTemplate } from '../asm-picture-templates';
import { matCanShow, matSource } from '../asm-converted';
import { BORDERED } from '../c64/border-plan';
import { LINE, matLeft, matTop } from '../c64/sprite-mat';
import { CONV_FORMATS, type ConvMode } from '../c64/picture-convert';
import type { ScriptLang } from '../types';
import { compile, pairOf, paintMatOf, type Compiled } from './compile';
import { paintView } from './view';
import { colourDistances } from './cells';
import { PAINT_MODES, type PaintDoc } from './doc';
import { paintBytes, sharedCharset } from './export';
import { showCode } from './show-code';
import { fastScene, type Fast } from './show-fast';
import { LINES, ShowError, SIDE_NOPS, showPlan, showTasks, vicX, type ShowAsk, type ShowPlan, type ShowPoke, type ShowSlot, type ShowTasks, type ShowValue } from './show-plan';

export interface PaintShow {
  /** the source, its data in it */
  source(lang: ScriptLang): string;
  /** the .prg, started with RUN */
  program(): Uint8Array;
  /** pixels shown in another colour than they have in Paint: there is no time for theirs between two rows of sprites */
  off: number;
  /** what there is to know before it is used, a sentence each */
  notes: string[];
}
export interface ShowHow {
  /** the frames in the order they are shown, and whether they begin again (playOrder) */
  frames: readonly number[]; loop: boolean;
  /** an animation of characters has every frame in memory, and a new one comes at once (show-fast.ts); a still picture is as it was */
  fast?: boolean;
}
/** Whether `fast` is for this picture: characters, and no sprites that are seen over them. */
export const showsFast = (d: PaintDoc): boolean => PAINT_MODES[d.mode].kind === 'chars' && !d.layers.some(l => l.sprites && l.visible);
/** The program that shows these frames; `problem`: why a C64 cannot. */
export function paintShow(d: PaintDoc, o: ShowHow): PaintShow | { problem: string } {
  try { return shown(d, o); } catch (e) { if (e instanceof ShowError) return { problem: `${e.message.charAt(0).toUpperCase()}${e.message.slice(1)}.` }; throw e; }
}

/** the VIC's bank, its two screens, and where a mode has the rest of it */
export const SHOW_AT = { bank: 0x4000, screens: [0x4000, 0x4400], chars: 0x4800, bitmap: 0x6000, high: 0x8000, top: 0xd000 } as const;
/** the cycles an interrupt takes before and after what it does */
const ENDS = 240;

// ---- what is in a frame -------------------------------------------------------------------------------------------
/** a sprite that is seen: where it is, and its 63 bytes */
interface Seen { slot: ShowSlot; bits: Uint8Array; own: number }
/** The last pixel of the bordered picture that a sprite can start at. The VIC turns a sprite on in cycle 57 of the line above its
 *  first: one that starts after that in a line is there a line early, with what it had before, and not on its last. */
const LAST_START = 359;
/** the first raster line one starts on */
const FIRST_LINE = 2;
export interface Look {
  frame: number; seen: Seen[]; screen: Uint8Array; color: Uint8Array; map: Uint8Array | null;
  /** how many pixels are not as a closed border has them, on each raster line: of its right border and the next line's left one,
   *  which are opened together */
  beside: Uint16Array;
  /** pixels at the edges that no sprite can show */
  lost: number;
}
export interface Scene {
  d: PaintDoc; looks: Look[];
  kind: 'bitmap' | 'chars' | 'none';
  /** the looks in the order they are shown, and how long each is */
  steps: number[]; ticks: number[]; loop: boolean;
  /** borders that have to be open for what is seen in them */
  side: boolean; ends: boolean; wide: boolean;
  d011: number; d016: number; d018: readonly [number, number];
  /** $d021 to $d024 */
  backs: number[];
  /** the 64 bytes the VIC has a sprite in, by number, that are free for them */
  blocks: number[];
  /** where each look is, when all of them are in memory */
  fast?: Fast;
}

/** the colour the border has where it is closed (a mat of sprites has the one behind it all round) */
export const edgeOf = (d: PaintDoc): number => (d.mat ? d.bg : d.border);

/** a sprite's 63 bytes, `cut` of its own pixels off at the left (less than 0: so many empty ones before them) and `skip` lines at the top */
function shifted(b: Uint8Array, at: number, mc: boolean, cut: number, skip: number): Uint8Array {
  const out = new Uint8Array(63), by = cut * (mc ? 2 : 1);
  for (let y = 0; y + skip < 21; y++) {
    const k = at + (y + skip) * 3, w = (b[k] << 16) | (b[k + 1] << 8) | b[k + 2], v = by < 0 ? w >> -by : w << by;
    out[y * 3] = (v >> 16) & 255; out[y * 3 + 1] = (v >> 8) & 255; out[y * 3 + 2] = v & 255;
  }
  return out;
}
const has = (b: Uint8Array, k: number): boolean => { for (let i = k * 64; i < k * 64 + 63; i++) if (b[i]) return true; return false; };

/** The sprites of a frame that are seen, from the front; `all`: the empty ones too, where they would be (an animation has the same
 *  ones in each frame). `lost`: pixels at the edges that none can show. */
function seenOf(d: PaintDoc, c: Compiled, at: { x: number; y: number }, side: boolean, ends: boolean, all: ReadonlySet<string> | null = null): { seen: Seen[]; lost: number } {
  let lost = 0;
  const seen: Seen[] = [], x0 = side ? 0 : BORDERED.left, x1 = side ? BORDERED.width : BORDERED.left + 320, y0 = ends ? 16 : 51, y1 = ends ? 16 + BORDERED.height : 251;
  [...c.sprites].reverse().forEach((f, layer) => {
    const s = f.layer.sprites!, pw = (s.mc ? 2 : 1) * (s.wide ? 2 : 1), ph = s.tall ? 2 : 1, cw = s.mc ? 12 : 24;
    for (let k = 0; k < s.cols * s.rows; k++) {
      const col = k % s.cols, row = (k - col) / s.cols, px = at.x + f.grid.x + col * cw * pw, top = at.y + f.grid.y + row * 21 * ph, b = f.sprites;
      let some = false;
      for (let y = 0; y < 21 && !some; y++) {
        if (top + y * ph + ph <= y0 || top + y * ph >= y1) continue;
        for (let x = 0; x < cw; x++) { const v = b[k * 64 + y * 3 + (x >> (s.mc ? 2 : 3))]; if ((s.mc ? (v >> (6 - 2 * (x & 3))) & 3 : (v >> (7 - (x & 7))) & 1) && px + x * pw + pw > x0 && px + x * pw < x1) { some = true; break; } }
      }
      if (!some && !(all?.has(`${f.layer.id}|${k}`) && top + 21 * ph > y0 && top < y1 && px + cw * pw > x0 && px < x1)) continue;
      // (left of what is seen the VIC has other things to do as it comes to a sprite; and no sprite starts before the frame does)
      // (and so far to the right that none can start there it starts before that, with its pixels as many steps in)
      const cut = px < -12 ? Math.ceil((-12 - px) / pw) : px > LAST_START ? -Math.ceil((px - LAST_START) / pw) : 0, skip = top < FIRST_LINE ? Math.ceil((FIRST_LINE - top) / ph) : 0;
      // (one twice as high that starts on the last line there is would go on over the frame's end, to where the next is seen)
      const over = top + 21 * ph > LINES + 16;
      if (cut < 0 || over) for (let y = skip; y < (over ? 1 : 21); y++) for (let x = over ? 0 : cw + cut; x < cw && px + x * pw < x1; x++) { const v = b[k * 64 + y * 3 + (x >> (s.mc ? 2 : 3))]; if ((s.mc ? (v >> (6 - 2 * (x & 3))) & 3 : (v >> (7 - (x & 7))) & 1)) lost += Math.min(pw, x1 - px - x * pw) * (over ? 1 : ph); }
      if (over) continue;
      seen.push({
        slot: { layer, row, col, px: px + cut * pw, w: (cw - Math.max(0, cut)) * pw, top: top + skip * ph, end: top + (skip + 21) * ph, wide: s.wide, tall: s.tall, mc: s.mc, behind: s.behind, cut, skip, pair: pairOf(d, f.layer, row) },
        bits: shifted(b, k * 64, s.mc, cut, skip), own: b[k * 64 + 63] & 15,
      });
    }
  });
  return { seen, lost };
}
/** What Look.beside says of a frame as it is seen, and whether there is anything above or below the picture that a border closed
 *  there has not */
function borders(view: Uint8Array, border: number): { beside: Uint16Array; ends: boolean } {
  const { width: w, height: h, left, top } = BORDERED, beside = new Uint16Array(LINES);
  let ends = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (view[y * w + x] === border) continue;
    if (x < left || x >= left + 320) beside[y + 16 - (x < left ? 1 : 0)]++;
    if (y < top || y >= top + 200) ends = true;
  }
  return { beside, ends };
}
/** how many of them there are on the fullest raster line */
const most = (seen: readonly Seen[]): number => Math.max(0, ...seen.map(a => seen.filter(b => b.slot.top <= a.slot.top && a.slot.top < b.slot.end).length));
const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, i) => a + i);

export function sceneOf(d: PaintDoc, o: ShowHow): Scene {
  const frames = [...new Set(o.frames)], info = PAINT_MODES[d.mode], comps: Compiled[] = [], several = frames.length > 1;
  // (a frame's bytes as near the one before's as they can be; but not where it is seen which of a cell's colours is which: sprites
  // behind the picture are behind some of its bits, and an open side border has the colour that hires bits have that are not set)
  const seen = d.layers.some(l => l.visible && l.sprites?.behind) || (d.side && d.mode === 'hires');
  for (const f of frames) comps.push(compile(d, f, { hint: seen ? null : comps[comps.length - 1] ?? null }));
  const shared = info.kind === 'chars' && several ? sharedCharset(d, frames) : null, pics = shared && !shared.over ? shared.pics : comps.map(c => c.chars?.chars ?? null);
  const cols = d.w / 8, rows = d.h / 8, left = info.kind === 'chars' ? Math.floor((40 - cols) / 2) : 0, above = info.kind === 'chars' ? Math.floor((25 - rows) / 2) : 0;
  const at = d.mat && !d.mat.whole ? { x: matLeft(d.mat) + 8, y: matTop(d.mat) } : { x: BORDERED.left + left * 8, y: 51 + above * 8 };
  const wide = d.mode === 'mc' || d.mode === 'mctext', full = d.mat ? d.mat.whole : d.w === 320 && d.h === 200 && !d.sheet;
  // (an open border that looks as a closed one is left closed: that takes no time. The side one is opened where it does not)
  const round = comps.map(c => (full && (d.side || d.ends || d.mat) ? borders(paintView(d, c).a, edgeOf(d)) : { beside: new Uint16Array(LINES), ends: false }));
  const side = round.some(r => r.beside.some(n => n > 0)), ends = round.some(r => r.ends);
  const used = new Set(comps.flatMap(c => c.sprites.flatMap(f => range(0, f.sprites.length / 64).filter(k => has(f.sprites, k)).map(k => `${f.layer.id}|${k}`))));
  const looks = comps.map((c, i): Look => {
    const p = c.picture?.picture, t = pics[i], screen = new Uint8Array(1000), color = new Uint8Array(1000);
    let map: Uint8Array | null = null;
    if (p) { screen.set(p.screens[0]); map = p.bitmap; if (wide) color.set(p.color.map(v => v & 15)); }
    else if (t) {
      // (around a smaller one the empty character; where there is none, one in the background's colour)
      const empty = range(0, t.chars.length / 8).find(k => t.chars.subarray(k * 8, k * 8 + 8).every(v => !v)) ?? 0;
      screen.fill(empty); color.fill(t.bgs[0] & 15); map = new Uint8Array(2048); map.set(t.chars.subarray(0, 2048));
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = (y + above) * 40 + x + left; screen[a] = t.screen[y * cols + x]; color[a] = t.color[y * cols + x] & 15; }
    }
    const many = several ? seenOf(d, c, at, side, ends, used) : null;
    return { frame: frames[i], ...(many && most(many.seen) <= 8 ? many : seenOf(d, c, at, side, ends)), screen, color, map, beside: round[i].beside };
  });
  const kind = info.kind === 'picture' ? 'bitmap' : info.kind === 'chars' ? 'chars' : 'none';
  return {
    d, looks, kind, side, ends, wide, loop: o.loop, steps: o.frames.map(f => frames.indexOf(f)), ticks: o.frames.map(f => d.frames[f].ticks),
    d011: kind === 'bitmap' ? 0x3b : d.mode === 'ecm' ? 0x5b : 0x1b, d016: wide ? 0xd8 : 0xc8, d018: kind === 'bitmap' ? [0x08, 0x18] : [0x02, 0x12],
    backs: kind === 'chars' ? [d.bg, ...(d.mode === 'mctext' ? d.ext.slice(0, 2) : d.mode === 'ecm' ? d.ext : [])] : [d.bg],
    // (with nothing behind the sprites there is a screen of an empty character, where the first would be)
    blocks: kind === 'bitmap' ? [...range(32, 128), ...range(253, 256)] : kind === 'chars' ? range(64, 256) : range(33, 256),
  };
}

// ---- what is written ----------------------------------------------------------------------------------------------
/** the pictures sprites have in all of the frames, each once */
export class Shapes {
  readonly list: Uint8Array[] = []; readonly multi = new Set<number>(); private at = new Map<string, number>();
  of(b: Uint8Array, mc: boolean): number { const k = String.fromCharCode(...b); let n = this.at.get(k); if (n == null) { n = this.list.length; this.list.push(b); this.at.set(k, n); } if (mc) this.multi.add(n); return n; }
}
/** a number, or a sprite's picture, which has its number when all of them have a place */
export type Val = number | { shape: number };
/** something that is written with a number of the look that comes; `to`: where, as the source says it */
export interface Cell { to: string; note: string; of: Val[] }
/** An interrupt: the raster line it comes on, its code (`num`: a value's number; `label`: what cell k's LDA # is called, if
 *  anything), and what $d011 has after it. */
export interface ClassPart { line: number; code(num: (v: Val) => number, label: (k: number) => string): string[]; after: number }
/** looks that the same code shows; `end`: the raster line it is done with one on, and `gap`: the cycles from there to the next
 *  frame's first interrupt, whichever class that is of */
export interface Class { looks: number[]; cells: Cell[]; parts: ClassPart[]; end: number; gap: number }
export interface Made {
  classes: Class[];
  /** registers that are written once */
  once: Cell[];
  /** the sprites' pointers are in both screens in turn; the interrupts are on a cycle of their own */
  flips: boolean; exact: boolean;
  /** the routine that opens the side border on a line is called */
  calls: boolean;
  /** as sprites move, those that go on over the frame's end take time from a frame that has not counted with them */
  jumps: boolean;
  off: number;
  /** raster lines that the side border stays closed on, and the pixels of all the frames that are not seen there */
  shut: { lines: number; pixels: number };
  /** the sprites' pictures */
  shapes: Shapes;
  /** cycles of a frame that are left for other things */
  free: number;
}
/** pixels at the edges that are not shown, in all the frames */
export const lostOf = (s: Scene): number => s.looks.reduce((n, l) => n + l.lost, 0);
const BITS: readonly { reg: number; note: string; of: (s: ShowSlot) => boolean }[] = [
  { reg: 0xd010, note: 'the X positions past 255', of: s => vicX(s.px) > 255 }, { reg: 0xd01c, note: 'the multicolour ones', of: s => s.mc }, { reg: 0xd01d, note: 'those twice as wide', of: s => s.wide },
  { reg: 0xd017, note: 'those twice as high', of: s => s.tall }, { reg: 0xd01b, note: 'those behind the picture', of: s => s.behind }, { reg: 0xd015, note: 'the sprites that are on', of: () => true },
];
/** the cycles the VIC takes of a frame, with these sprites */
function stolen(seen: readonly Seen[], badLines: boolean): number {
  const lines = new Set(seen.flatMap(x => range(x.slot.top, x.slot.end)));
  return (badLines ? 25 * 43 : 0) + seen.reduce((n, x) => n + (x.slot.end - x.slot.top) * 2, 0) + 3 * lines.size;
}
/** every sprite can be one of the VIC's own in all the frames, with nothing to keep time with. (In an open border the VIC has one
 *  near the top once more at the bottom, from where it can go on over the frame's end, and one at the bottom at the top: those
 *  are written in between.) */
const simple = (s: Scene): boolean => !s.side && s.looks.every(l => l.seen.length <= 8 && new Set(l.seen.filter(x => x.slot.mc).map(x => x.slot.pair.join())).size <= 1 && !(s.ends && l.seen.some(({ slot: { top, end } }) => top < 33 || top > 256 || (top < 57 && end > 72))));
const same = (a: Val, b: Val): boolean => (typeof a === 'number' ? a === b : typeof b !== 'number' && a.shape === b.shape);
export const still = (c: Cell): boolean => c.of.every(v => same(v, c.of[0]));

/** each sprite is one of the eight, the front one first */
function madeSimply(s: Scene): Made {
  const shapes = new Shapes(), name = (x: ShowSlot) => `${x.layer}|${x.row}|${x.col}`, all = new Map(s.looks.flatMap(l => l.seen.map(x => [name(x.slot), x.slot] as const)));
  const ids = [...all].sort(([, a], [, b]) => a.layer - b.layer || a.row - b.row || a.col - b.col).map(([k]) => k), notes = new Map<number, string>();
  const regs = s.looks.map((l) => {
    const r = new Map<number, Val>(), put = (reg: number, v: Val, note: string) => { r.set(reg, v); notes.set(reg, note); };
    const at = l.seen.map((x, k) => [ids.length <= 8 ? ids.indexOf(name(x.slot)) : k, x] as const), pairs = l.seen.filter(x => x.slot.mc).map(x => x.slot.pair);
    for (const [n, x] of at) {
      put(0xd000 + 2 * n, vicX(x.slot.px) & 255, `sprite ${n}`); put(0xd001 + 2 * n, (x.slot.top - 1) & 255, '');
      put(0xd027 + n, x.own, `sprite ${n}'s colour`); put(SHOW_AT.screens[0] + 1016 + n, { shape: shapes.of(x.bits, x.slot.mc) }, `sprite ${n}'s picture`);
    }
    for (const q of BITS) put(q.reg, at.reduce((m, [n, x]) => m | (q.of(x.slot) ? 1 << n : 0), 0), q.note);
    if (pairs.length) { put(0xd025, pairs[0][0], 'the two colours the multicolour ones share'); put(0xd026, pairs[0][1], ''); }
    return r;
  });
  // (the sprites on as the last; what a look has no use for stays as the one before it had it)
  const order = (reg: number) => (reg === 0xd015 ? 0xffff : reg < 0xd000 ? 0xd100 + (reg & 7) : reg), cells = [...notes.keys()].sort((a, b) => order(a) - order(b)).map((reg): Cell => {
    let last = regs.map(r => r.get(reg)).find(v => v != null)!;
    return { to: h4(reg), note: notes.get(reg)!, of: regs.map((r) => { last = r.get(reg) ?? last; return last; }) };
  });
  const down = Math.min(300, Math.max(252, ...s.looks.flatMap(l => l.seen.map(x => x.slot.end)))), parts: ClassPart[] = [{ line: down, code: () => (s.ends ? [L(`lda #${h2(s.d011)}`, '25 rows again'), L('sta $d011')] : []), after: s.d011 }];
  if (s.ends) parts.unshift({ line: 248, code: () => [L(`lda #${h2(s.d011 & 0xf7)}`, '24 rows, past where they end: the lower border stays open'), L('sta $d011')], after: s.d011 & 0xf7 });
  const first = Math.min(51, ...s.looks.flatMap(l => l.seen.map(x => x.slot.top))) - 2;
  return {
    classes: [{ looks: s.looks.map((_, i) => i), cells: cells.filter(c => !still(c)), parts, end: down, gap: (LINES + first - down) * LINE }], once: cells.filter(still), flips: false, exact: false, calls: false, jumps: false, off: 0, shut: { lines: 0, pixels: 0 }, shapes,
    free: LINES * LINE - Math.max(...s.looks.map(l => stolen(l.seen, true))) - parts.length * ENDS,
  };
}

/** The colours of a sprite's pixels put right on the lines where one of its registers has another number than it should: each pixel
 *  the nearest colour there is. How many are not as they were. */
function madeDo(plan: ShowPlan, slot: number, frame: number, x: Seen, D: Float32Array): { bits: Uint8Array; off: number } {
  const n = plan.number[slot], { slot: q } = x, ph = q.tall ? 2 : 1, want = q.mc ? [q.pair[0], x.own, q.pair[1]] : [x.own], regs = q.mc ? [0xd025, 0xd027 + n, 0xd026] : [0xd027 + n];
  let bits = x.bits, off = 0;
  for (let y = 0; y < 21; y++) {
    const there = range(0, ph).map(k => regs.map(r => plan.colourAt(r, slot, q.top + y * ph + k, frame)));
    if (there.every(h => h.every((c, i) => c === want[i]))) continue;
    for (let px = 0; px < (q.mc ? 12 : 24); px++) {
      const at = y * 3 + (px >> (q.mc ? 2 : 3)), sh = q.mc ? 6 - 2 * (px & 3) : 7 - (px & 7), v = (x.bits[at] >> sh) & (q.mc ? 3 : 1);
      if (!v) continue;
      const c = want[v - 1], cost = (k: number) => there.reduce((a, h) => a + D[c * 16 + h[k]], 0), best = q.mc ? [0, 1, 2].reduce((a, b) => (cost(b) < cost(a) ? b : a), v - 1) : 0;
      off += there.filter(h => h[best] !== c).length * (q.mc ? 2 : 1) * (q.wide ? 2 : 1);
      if (best !== v - 1) { if (bits === x.bits) bits = bits.slice(); bits[at] = (bits[at] & ~(3 << sh)) | ((best + 1) << sh); }
    }
  }
  return { bits, off };
}

/** Interrupts that go along with the beam. The side border is opened on the same lines in all the frames, so that sprites that move
 *  aside have the same code; or, where there is no time for that, in each way they lie on the lines it has to be. */
function madeInTime(s: Scene): Made {
  const places = new Map<string, number[]>();
  s.looks.forEach((l, i) => { const k = JSON.stringify(l.seen.map(x => x.slot)); places.set(k, [...(places.get(k) ?? []), i]); });
  const groups = [...places.values()], lines = (looks: readonly number[]) => range(0, LINES).filter(l => looks.some(i => s.looks[i].beside[l]));
  let one: Made | null = null, why: unknown = null;
  try { one = timed(s, groups, () => lines(s.looks.map((_, i) => i))); } catch (e) { if (!(e instanceof ShowError)) throw e; why = e; }
  if (one && !one.shut.lines || !s.side || groups.length === 1) { if (one) return one; throw why; }
  try { const own = timed(s, groups, lines); if (!one || own.shut.pixels < one.shut.pixels) return own; } catch (e) { if (!one || !(e instanceof ShowError)) throw e; }
  return one;
}
/** the picture behind the sprites is not the same in all the frames */
const redrawn = (s: Scene): boolean => { const [a, ...more] = s.looks, other = (x: Uint8Array | null, y: Uint8Array | null) => !!x && !!y && x.some((v, i) => v !== y[i]); return s.kind !== 'none' && more.some(b => other(a.map, b.map) || other(a.screen, b.screen) || other(a.color, b.color)); };
function timed(s: Scene, groups: readonly number[][], open: (looks: readonly number[]) => number[]): Made {
  const D = colourDistances(s.d.palette), several = s.looks.length > 1, shapes = new Shapes(), over = Math.max(0, ...s.looks.flatMap(l => l.seen.map(x => x.slot.end)));
  const tasks = groups.map((looks): ShowTasks => {
    const ask: ShowAsk = { slots: s.looks[looks[0]].seen.map(x => x.slot), own: looks.map(i => s.looks[i].seen.map(x => x.own)), open: open(looks), ends: s.ends, picture: s.kind !== 'none', d011: s.d011, pointers: [SHOW_AT.screens[0] + 1016, SHOW_AT.screens[1] + 1016], d018: s.d018, over, ways: groups.length > 1 };
    return showTasks(ask);
  });
  // what each frame has to start with: what is written later in one, and what is not the same in all of them
  const vary = new Set<number>([0xd015]), starts = new Map<number, string>();
  // (after one that ends with the other screen each begins with the first)
  if (tasks.some(t => t.flips)) tasks.forEach((t, g) => { if (!t.flips) t.start.push({ reg: 0xd018, value: { v: groups[g].map(() => s.d018[0]) }, note: 'the first pictures\' pointers' }); });
  for (const t of tasks) {
    for (const x of t.tasks) vary.add(x.poke.reg);
    for (const { reg, value } of t.start) {
      const now = 'v' in value && value.v.every(v => v === value.v[0]) ? String(value.v[0]) : several ? '' : 'its picture', had = starts.get(reg);
      if (!now || (had != null && had !== now)) vary.add(reg);
      starts.set(reg, now);
    }
    if (tasks.some(x => x.flips)) vary.add(0xd018);
  }
  /** the interrupts of a frame, the first as late as there is time */
  const planned = (t: ShowTasks, loose: boolean): ShowPlan => {
    const by = t.by / LINE, n = t.start.filter(p => vary.has(p.reg)).length;
    let why: ShowError | null = null;
    for (const shuts of t.ask.open.length ? [false, true] : [false]) for (let back = 3 + Math.ceil(n / 7); back < 50; back += back > 12 ? 4 : 1) { try { return showPlan(t, vary, by - back, loose, shuts); } catch (e) { if (!(e instanceof ShowError) || !e.begins) throw e; why ??= e; } }
    throw why!;
  };
  /* with the side border open the code is long: sprites that move aside have the same, when no number is left out because it is
   * the one before's */
  const loose = groups.length > 1 && s.side, below = BORDERED.top + 16 + 200, waits = redrawn(s), classes: (Omit<Class, 'gap'> & { shape: string; from: number })[] = [], once = new Map<number, Cell>();
  let off = 0, busy = 0, hidden = 0, jumps = false, calls = false;
  const shut = new Set<number>();
  groups.forEach((looks, g) => {
    const t = tasks[g], tries = [t.rather, t.from].flatMap(from => [loose, false].map(l => [from, l] as const)).filter(([from, l], i, all) => all.findIndex(x => x[0] === from && x[1] === l) === i);
    let plan: ShowPlan | null = null, why: unknown = null;
    for (const [from, l] of tries) { try { plan = planned({ ...t, from }, l); jumps ||= from < t.rather; break; } catch (e) { if (!(e instanceof ShowError)) throw e; why = e; } }
    if (!plan) throw why;
    const done = looks.map((i, k) => s.looks[i].seen.map((x, slot) => { const r = madeDo(plan, slot, k, x, D); off += r.off; return shapes.of(r.bits, x.slot.mc); }));
    for (const l of plan.closed) { const n = looks.reduce((a, i) => a + s.looks[i].beside[l], 0); if (n) { shut.add(l); hidden += n; } }
    const vec = (v: ShowValue): Val[] => looks.map((_, k) => ('v' in v ? v.v[k] : { shape: done[k][v.ptr] }));
    for (const p of plan.start) if (!vary.has(p.reg) && !once.has(p.reg)) once.set(p.reg, { to: h4(p.reg), note: p.note, of: [vec(p.value)[0]] });
    const cells: Cell[] = [], parts: ClassPart[] = [], first = plan.parts[0], last = plan.parts[plan.parts.length - 1];
    let d011 = s.kind === 'none' ? s.d011 & 0xef : s.d011;
    for (const part of plan.parts) {
      const at = new Map<object, number>(), sides = part.steps.some(x => x.op === 'off' || x.op === 'dec' || x.op === 'side');
      calls ||= part.steps.some(x => x.op === 'side');
      for (const x of part.steps) if (x.poke) { if (!x.held) { at.set(x, cells.length); cells.push({ to: '', note: x.poke.note, of: vec(x.poke.value) }); } if (x.poke.reg === 0xd011 && 'v' in x.poke.value) d011 = x.poke.value.v[0]; }
      parts.push({
        line: part.line % LINES, after: d011, code: (num, label) => [
          ...latenessOut(part.lead, part.base, part.slide), ...(sides ? [L(`ldx #${h2(s.d016 & 0xf7)}`, '38 columns: past where they end, the side border stays open'), L(`ldy #${h2(s.d016)}`, '40 columns')] : wait(4)),
          ...rasterCode(part, (x) => {
            if (x.op === 'side') return [L(`jsr pic_side${x.nops === SIDE_NOPS ? '' : ` + ${SIDE_NOPS - x.nops!}`}`)];
            const k = x.poke as ShowPoke, n = at.get(x), name = n == null ? '' : label(n);
            return sideCode(x, s.d016) ?? [...(name ? [`${name}:`] : []), ...(n == null ? [] : [L(`lda #${h2(num(cells[n].of[0]))}`)]), L(`sta ${h4(k.reg)}`, k.note)];
          }),
        ],
      });
    }
    const spent = plan.parts.reduce((n, p) => n + p.end - p.line * LINE, 0) + ENDS * (plan.parts.length + 1);
    busy = Math.max(busy, spent + (s.side ? 0 : stolen(s.looks[looks[0]].seen, s.kind !== 'none')));
    // (the next picture is not written before the beam is past this one)
    let end = last.end / LINE - LINES;
    if (waits && end < below) { const line = Math.max(below, Math.ceil(end) + 3); parts.push({ line, after: d011, code: () => [] }); end = line + 1; }
    const shape = JSON.stringify(plan.parts.map(p => [p.line, p.lead, p.base, p.steps.map(x => [x.op, x.wait, x.held ? 1 : 0, x.poke?.reg ?? 0, x.nops ?? 0])])), like = classes.find(c => c.shape === shape);
    if (like) { like.looks.push(...looks); like.cells.forEach((c, k) => c.of.push(...cells[k].of)); }
    else classes.push({ shape, looks: [...looks], cells, parts, end, from: first.line });
  });
  // (the first one's line is counted from the start of the frame before)
  const gap = (Math.min(...classes.map(c => c.from)) - Math.max(...classes.map(c => c.end))) * LINE;
  return { classes: classes.map(c => ({ ...c, gap })), once: [...once.values()], flips: tasks.some(t => t.flips), exact: true, calls, jumps, off, shut: { lines: shut.size, pixels: hidden }, shapes, free: LINES * LINE - busy };
}

// ---- and how ------------------------------------------------------------------------------------------------------
function shown(d: PaintDoc, o: ShowHow): PaintShow {
  const info = PAINT_MODES[d.mode], first = o.frames[0], one = new Set(o.frames).size === 1, name = d.name.trim(), said = name ? `${name}: ` : '';
  const text = (lines: (lang: ScriptLang) => string, notes: string[] = [], off = 0): PaintShow => ({ source: lines, program: () => program(lines('kickass')), off, notes });
  if (info.kind === 'picture' && d.mode !== 'hires' && d.mode !== 'mc') {
    const over = o.frames.some(f => compile(d, f).sprites.some(x => range(0, x.sprites.length / 64).some(k => has(x.sprites, k))));
    if (!one || over) throw new ShowError(`${info.label} takes all of the C64's time on every line of the picture, and there is none for ${over ? 'sprites' : 'another frame'}: save ${one ? 'the picture' : 'each frame'}${over ? ' and each layer of sprites' : ''} as a file`);
    return text(lang => fileShown(d, first, said, lang), info.fields === 2 ? ['Two pictures are shown in turn: it flickers.'] : []);
  }
  if (one && d.mat) { const m = paintMatOf(d, first)!; if (matCanShow(m)) return text(lang => matSource(m, lang, { ...(name ? { name } : {}), border: m.whole ? d.border : d.bg })); }
  const all = sceneOf(d, o), s = o.fast && !one ? fastScene(all) : all, m = simple(s) ? madeSimply(s) : madeInTime(s), w = showCode(s, m, said);
  return text(w.source, w.notes, m.off + m.shut.pixels + lostOf(s));
}

/** a picture that a mode's template shows, its file in the source */
function fileShown(d: PaintDoc, f: number, said: string, lang: ScriptLang): string {
  const file = paintBytes(d, f, 'c64'), mode = d.mode as ConvMode, lines = pictureTemplate(mode, `picture.${CONV_FORMATS[d.format!].ext}`, file, d.border, irqOn).flatMap((l) => {
    const m = /^\s*\.import binary ".*", (\$?)(\w+), (\d+)\s*(\/\/ .*)?$/.exec(l);
    if (!m) return [l];
    const at = parseInt(m[2], m[1] ? 16 : 10), part = file.subarray(at, at + +m[3]), per = part.length >= 8000 ? 320 : part.length >= 1000 ? 40 : 256;
    return bytes(part, per, n => (n ? `+ ${h4(n * per)}` : (m[4] ?? '').slice(3)));
  });
  const head = lines.findIndex(l => !l.startsWith('//')), about = lines.slice(1, head).map(l => l.slice(3)).filter(l => !l.startsWith('The file\'s parts'));
  return source(lines.slice(head), [`${said}${PAINT_MODES[d.mode].label}, a picture of Mimir Studio's Paint.`, ...about, `Your program has to end below ${h4(Math.min(...lines.flatMap(l => { const m = /^\* = \$(\w{4}) /.exec(l); return m ? [parseInt(m[1], 16)] : []; })))}.`], lang, `${mode}_show`);
}
