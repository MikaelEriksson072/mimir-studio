/* =====================================================================
 * Layers of sprites anywhere, as a C64 shows them (spec 10.12, Program): which of the VIC's eight each sprite is, and when each
 * register is written for them. It is border-plan.ts's work for sprites that lie as they were put, over a picture, in the
 * borders or both, and not in strips beside it.
 *
 * A layer's column is a string of sprites under each other and has one number all the way down; another string can have the
 * number when it is done. Of two sprites on a pixel the VIC draws the one with the lower number, so a layer in front has
 * lower ones than what it covers. They are dealt out from seven down: with the side border open the write that opens it comes
 * before the VIC reads those.
 *
 * What is the same in every row is written once for the picture, and what every frame starts with in the lower border (or
 * before the first sprite). The rest comes between two rows: the pictures each on the line above its first, or, when there are
 * many, all with one write ($d018: there are two screens alike, and the next row's pointers are written in the one that is not
 * shown); the places ahead of time, and the colours when the
 * beam has passed the old row and not come to the new one. Where there is no time for that a colour comes late, and the lines
 * it is late on are known: what is drawn there is made of the colours that there are.
 *
 * The side border is opened on the lines where that makes a difference, by a write on one cycle of each. Before a bad line there
 * is the time for it with four sprites at most, and next to each other in number: the numbers are dealt out for that too. A line
 * it cannot be opened on stays closed.
 *
 * Times are a raster line × 63 + the cycle, as in raster-time.ts. The lines go on over the frame's end: those before 312 are the
 * frame before's, where this one's start is written, and its own are 312 and more.
 * ===================================================================== */
import { RasterError, rasterTime, type RasterPart, type RasterPoke, type RasterStep, type RasterTask } from '../c64/raster-time';
import { LINE } from '../c64/sprite-mat';

/** raster lines of a frame */
export const LINES = 312;
/** why a C64 cannot show it, in words for the window; `begins`: it is what a frame begins with, and an earlier start can help */
export class ShowError extends Error { constructor(message: string, readonly begins = false) { super(message); } }

/** A sprite that is seen in one of a class's frames. (A class: frames whose sprites lie in the same places.) */
export interface ShowSlot {
  /** the layer, 0 the one in front, and where it is in that */
  layer: number; row: number; col: number;
  /** the pixel of the bordered picture it starts at (0 to 383) and how many it covers; the raster line it starts on, and the one after its last */
  px: number; w: number; top: number; end: number;
  wide: boolean; tall: boolean; mc: boolean; behind: boolean;
  /** pixels of its own cut off at the left, and lines at the top: they are outside what is seen */
  cut: number; skip: number;
  /** $d025 and $d026 for it */
  pair: readonly [number, number];
}
/** a number for each frame of the class, or the sprite's picture (its number is known when all are) */
export type ShowValue = { v: readonly number[] } | { ptr: number };
export type ShowPoke = RasterPoke<ShowValue>;
type Task = RasterTask<ShowValue> & { /** it can come in any interrupt there is in its time */ loose?: boolean; start?: boolean };
export type ShowPart = RasterPart<ShowValue>;

export interface ShowAsk {
  slots: readonly ShowSlot[];
  /** the sprites' own colours: of each frame, of each slot */
  own: readonly (readonly number[])[];
  /** the raster lines the side border is opened on: its right one, and the left one of the next line; whether the upper and the lower
   *  are open; whether there is a picture (bad lines, which a mat of sprites is shown without) */
  open: readonly number[]; ends: boolean; picture: boolean;
  /** $d011 as it is while the picture is drawn */
  d011: number;
  /** where the two screens' pointers are, and $d018 for each */
  pointers: readonly [number, number]; d018: readonly [number, number];
  /** the line after the last that any frame has a sprite on: one that is twice as high and starts low in the lower border goes on
   *  over the frame's end, and takes its time of the next frame's first lines too. And whether there are other classes, which
   *  have such ones elsewhere */
  over: number; ways: boolean;
}
export interface ShowPlan {
  ask: ShowAsk;
  /** the VIC's sprite of each slot, and the slots each sprite is, from the top down */
  number: readonly number[]; use: readonly (readonly number[])[];
  /** what every frame starts with */
  start: ShowPoke[];
  /** the pointers are in both screens in turn */
  flips: boolean;
  parts: ShowPart[];
  /** the lines of `open` that there is no time for */
  closed: number[];
  /** what a colour register has as the beam comes to a slot on a line of it, in a frame of the class */
  colourAt(reg: number, slot: number, line: number, frame: number): number;
}

/** the time a line of this frame's starts */
const V = (line: number): number => (LINES + line) * LINE;
/** the cycle of a line the beam comes to a pixel of the bordered picture in */
const cycleOf = (px: number): number => (px + 96) / 8;
/** the cycles the beam is on a sprite, with one to spare on each side */
const edges = (s: ShowSlot): readonly [number, number] => [Math.ceil(cycleOf(s.px)) - 1, Math.ceil(cycleOf(s.px + s.w)) + 1];
const over = (a: ShowSlot, b: ShowSlot): boolean => a.top < b.end && b.top < a.end;
const meets = (a: ShowSlot, b: ShowSlot): boolean => over(a, b) && a.px < b.px + b.w && b.px < a.px + a.w;
const alike = (a: ShowSlot, b: ShowSlot): boolean => a.px === b.px && a.wide === b.wide && a.tall === b.tall && a.mc === b.mc && a.behind === b.behind;
/** the VIC's X of a pixel of the bordered picture */
export const vicX = (px: number): number => (px - 8 + 504) % 504;

/** the pixel of the bordered picture a sprite has to end before, for the two whose next line the VIC reads in the right border */
const READ = [364, 380];
/** so many sprites that change their picture at a time have it written where it is shown; and the cycles of a write */
const FEW = 2, WRITE = 6;
/** the cycle of a line that its side border is opened in, and those of a bad line that the VIC has for the characters */
const OPENED = 55, CHARS = [11, 53] as const;
const isBad = (line: number): boolean => line >= 51 && line < 251 && (line - 51) % 8 === 0;
/** the cycles the VIC has for sprite n's next line, in the line before */
const reads = (n: number): readonly [number, number] => [54 + 2 * n, 58 + 2 * n];

const CAN = new Map<number, boolean>();
/** with these sprites (a bit each) there is the time to open the side border on a line and on a bad line after it */
function canOpen(set: number): boolean {
  let ok = CAN.get(set);
  if (ok != null) return ok;
  const taken = new Uint8Array(8 * LINE).fill(1, 3 * LINE + CHARS[0], 3 * LINE + CHARS[1] + 1);
  for (let l = 0; l < 7; l++) for (let n = 0; n < 8; n++) if (set & (1 << n)) taken.fill(1, l * LINE + reads(n)[0], l * LINE + reads(n)[1] + 1);
  try { rasterTime<number>(taken, { same: (a, b) => a === b }).stepped([], [1, 2, 3, 4], LINE); ok = true; } catch { ok = false; }
  CAN.set(set, ok);
  return ok;
}

/** The VIC's sprite of each slot. `open`: the lines the side border is opened on; `picture`: there are bad lines. */
export function showNumbers(slots: readonly ShowSlot[], open: readonly number[] = [], picture = true): number[] {
  const side = open.length > 0, asked = new Set(open), bad = picture ? open.filter(l => isBad(l) && asked.has(l - 1)) : [];
  const most = Math.max(0, ...slots.flatMap(a => [slots.filter(b => b.top <= a.top && a.top < b.end).length]));
  if (most > 8) { const at = slots.find(a => slots.filter(b => b.top <= a.top && a.top < b.end).length === most)!; throw new ShowError(`there are ${most} sprites on raster line ${at.top}, and the VIC shows eight on a line`); }
  // the strings: a layer's column, as long as there is a sprite under the one before. (With eight in all each has its own number)
  const strings: number[][] = [], under = new Map<string, number[]>();
  for (const i of slots.map((_, i) => i).sort((a, b) => slots[a].top - slots[b].top || slots[b].layer - slots[a].layer || slots[b].col - slots[a].col)) {
    const s = slots[i], key = `${s.layer}|${s.col}`, had = under.get(key);
    if (had && slots.length > 8 && slots[had[had.length - 1]].end === s.top && alike(slots[had[had.length - 1]], s)) had.push(i); else { const n = [i]; strings.push(n); under.set(key, n); }
  }
  const got = new Array<number>(strings.length).fill(-1), all = (k: number) => strings[k].map(i => slots[i]);
  /* how two strings are beside each other: at the same time (one in front of the other where they meet), or one after the other */
  const rule = strings.map((_, a) => strings.map((__, b): 'free' | 'not' | 'lower' | 'higher' => {
    if (a === b) return 'free';
    const A = all(a), B = all(b);
    if (A.some(x => B.some(y => meets(x, y)))) return A[0].layer < B[0].layer ? 'lower' : 'higher';
    if (A.some(x => B.some(y => over(x, y)))) return 'not';
    const [p, q] = A[0].top < B[0].top ? [A[A.length - 1], B[0]] : [B[B.length - 1], A[0]], gap = q.top - p.end;
    return gap >= 2 || (gap === 0 && alike(p, q)) || (gap === 1 && alike(p, q)) ? 'free' : 'not';
  }));
  // (the bad lines each string is on that the side border is opened on)
  const onBad = strings.map((_, k) => bad.filter(l => all(k).some(s => s.top - 1 <= l && s.end - 1 >= l)));
  const closes = (k: number, n: number): number => onBad[k].reduce((c, l) => { const set = got.reduce((m, g, j) => (g >= 0 && j < k && onBad[j].includes(l) ? m | (1 << g) : m), 0); return c + (canOpen(set) && !canOpen(set | (1 << n)) ? 10 : 0); }, 0);
  let steps = 0;
  const deal = (k: number): boolean => {
    if (k === strings.length) return true;
    if (++steps > 60_000) return false;
    const can: number[] = [];
    for (let n = 7; n >= 0; n--) if (!(side && n < 2 && all(k).some(s => s.px + s.w > READ[n])) && got.every((g, j) => g < 0 || j >= k || rule[k][j] === 'free' || (rule[k][j] === 'not' ? g !== n : rule[k][j] === 'lower' ? n < g : n > g))) can.push(n);
    // (one that is not used yet has nothing to be written; else one whose last sprite was of the same kind has the least)
    const first = slots[strings[k][0]], before = (n: number) => { for (let j = k - 1; j >= 0; j--) if (got[j] === n) return slots[strings[j][strings[j].length - 1]]; return null; };
    const cost = (n: number) => { const b = before(n); return b ? 1 + (b.wide !== first.wide ? 1 : 0) + (b.tall !== first.tall ? 1 : 0) + (b.mc !== first.mc ? 1 : 0) + (b.behind !== first.behind ? 1 : 0) + (b.px !== first.px ? 1 : 0) + ((vicX(b.px) > 255) !== (vicX(first.px) > 255) ? 1 : 0) : 0; };
    const costs = new Map(can.map(n => [n, cost(n) + closes(k, n)]));
    for (const n of can.sort((a, b) => costs.get(a)! - costs.get(b)! || b - a)) { got[k] = n; if (deal(k + 1)) return true; }
    got[k] = -1;
    return false;
  };
  if (!deal(0)) throw new ShowError('of two sprites on each other the VIC draws the one with the lower number, and there is no way to give these layers numbers so that each is in front of what it covers all the way down');
  const out = new Array<number>(slots.length).fill(0);
  strings.forEach((l, k) => l.forEach((i) => { out[i] = got[k]; }));
  return out;
}

const SHARED = [
  { reg: 0xd010, of: (s: ShowSlot) => vicX(s.px) > 255, note: 'the X positions past 255' },
  { reg: 0xd01c, of: (s: ShowSlot) => s.mc, note: 'the multicolour ones' },
  { reg: 0xd01d, of: (s: ShowSlot) => s.wide, note: 'those twice as wide' },
  { reg: 0xd01b, of: (s: ShowSlot) => s.behind, note: 'those behind the picture' },
  { reg: 0xd017, of: (s: ShowSlot) => s.tall, note: 'those twice as high' },
] as const;
const what = (t: number): string => `raster line ${Math.floor(t / LINE) % LINES}`;

/** the cycles of two frames that the VIC takes: for the characters on a bad line, and for the sprites that are on */
function stolen(ask: ShowAsk, number: readonly number[]): Uint8Array {
  const taken = new Uint8Array((2 * LINES + 40) * LINE), stop = (from: number, to: number) => { for (const by of [0, LINES * LINE]) taken.fill(1, by + from, by + to + 1); };
  if (ask.picture) for (let l = 51; l < 251; l++) if (isBad(l)) stop(l * LINE + CHARS[0], l * LINE + CHARS[1]);
  ask.slots.forEach((s, i) => { const [a, b] = reads(number[i]); for (let l = s.top - 1; l < s.end - 1; l++) stop(l * LINE + a, l * LINE + b); });
  return taken;
}

/** what there is to be written for a class of frames, before it has its time */
export interface ShowTasks { ask: ShowAsk; number: number[]; use: number[][]; /** the cycles the CPU has to wait on */ taken: Uint8Array; start: ShowPoke[]; tasks: Task[]; flips: boolean; /** the first line of the frame its start has to be done by */ by: number; /** the first line (of the frames') it may begin on, and the first it had better: when what goes on from the frame before is done */ from: number; rather: number }
export function showTasks(ask: ShowAsk): ShowTasks {
  const { slots, own, open, ends, picture } = ask, frames = own.length, number = showNumbers(slots, open, picture);
  const use = Array.from({ length: 8 }, (_, n) => slots.map((_, i) => i).filter(i => number[i] === n).sort((a, b) => slots[a].top - slots[b].top));
  const taken = stolen(ask, number), free = new Uint32Array(taken.length + 1);
  taken.forEach((t, k) => { free[k + 1] = free[k] + (t ? 0 : 1); });
  /** the CPU's cycles from a to b */
  const time = (a: number, b: number): number => free[b + 1] - free[Math.max(0, a)];
  const num = (v: number): ShowValue => ({ v: new Array<number>(frames).fill(v) }), tasks: Task[] = [], start: ShowPoke[] = [];
  const add = (reg: number, value: ShowValue, note: string, from: number, to: number, due = to, o: Partial<Task> = {}) => {
    if (from > to) throw new ShowError(`there is no time to write ${note || `$${reg.toString(16)}`} before ${what(to)}`);
    tasks.push({ poke: { reg, value, note }, from, to, due, ...o });
  };
  const first = (reg: number, value: ShowValue, note: string) => { start.push({ reg, value, note }); };
  const by = Math.min(ends ? 15 : 51, ...open.slice(0, 1), ...slots.map(s => s.top - 1)), tops = [...new Set(slots.map(s => s.top))].sort((a, b) => a - b);
  const last = (k: number, list: readonly number[]) => slots[list[k]];

  for (const [n, list] of use.entries()) list.forEach((i, k) => {
    const s = slots[i], p = k ? last(k - 1, list) : null, above = V(s.top - 1), y = s.top - 1, v = y & 255, joined = p?.end === s.top;
    // its place down. (The VIC looks at the line's low eight bits: one below 256 comes again in the lower border, one past it was there at the top)
    // (one past it waits with 0, which is behind the beam then and comes again with line 256)
    if (!p) first(0xd001 + 2 * n, num(y > 255 ? 0 : v), `sprite ${n} ${y > 255 ? 'not yet' : `from line ${s.top}`}`);
    const py = p ? p.top - 1 : -1;
    if (p || y > 255) add(0xd001 + 2 * n, num(v), `sprite ${n}'s next place: from line ${s.top}`, Math.max(p ? V(p.top) : V(0), y > 255 ? V(v + 1) : 0), Math.min(above + 50, !p ? V(256) - 1 : py < 56 ? V(py + 256) - 1 : Infinity), above - 3 * LINE);
    if (k === list.length - 1 && y > 255 && v < by) add(0xd001 + 2 * n, num(250), `sprite ${n} not once more at the top`, V(s.top), V(LINES + v) - 1, V(s.top), { loose: true });
    if (k === list.length - 1 && y < 56) { const from = Math.max(s.top, 101); add(0xd001 + 2 * n, num(100), `sprite ${n} not once more in the lower border`, V(from), V(v + 256) - 1, V(from), { loose: true }); }
    const x = vicX(s.px) & 255;
    if (!p) first(0xd000 + 2 * n, num(x), ''); else if (p.px !== s.px) add(0xd000 + 2 * n, num(x), `and its X`, V(p.end - 1) + edges(p)[1], V(s.top) + edges(s)[0] - 1, above);
    const mine = own.map(f => f[i]), had = p ? own.map(f => f[list[k - 1]]) : null, note = `sprite ${n}'s colour`, [a, b] = edges(s);
    if (!p) first(0xd027 + n, { v: mine }, note);
    else if (mine.some((c, f) => c !== had![f])) {
      const from = joined ? V(p.end - 1) + edges(p)[1] : V(p.end), on = (t: number): boolean => [p, s].some((q) => { const c = t % LINE, line = (t - c) / LINE - LINES, e = edges(q); return line >= q.top && line < q.end && c >= e[0] && c < e[1]; });
      add(0xd027 + n, { v: mine }, note, from, above + (s.end - s.top - 2) * LINE, joined || b > LINE ? V(s.top) + a - 1 : above, { busy: on });
    }
  });

  first(0xd015, num(use.reduce((m, l, n) => m | (l.length ? 1 << n : 0), 0)), 'the sprites that are on');
  // what the eight have a bit each for. (One that goes on over the frame's end has to be twice as high until it is done)
  for (const { reg, of, note } of SHARED) {
    let state = 0, was = 0;
    for (const [n, list] of use.entries()) if (list.length && of(slots[list[0]])) state |= 1 << n;
    if (reg === 0xd017 && ask.over > LINES && tops.length && (ask.ways || use.some(list => list.some(i => slots[i].tall !== slots[list[0]].tall)))) add(reg, num(state), note, V(ask.over - LINES), V(tops[0] - 1) + 50, V(tops[0] - 2));
    else first(reg, num(state), note);
    for (const T of tops) {
      let from = was, to = Infinity, bits = 0;
      for (const [n, list] of use.entries()) {
        const k = list.findIndex(i => slots[i].top === T);
        if (k < 1 || of(last(k, list)) === of(last(k - 1, list))) continue;
        const p = last(k - 1, list), s = last(k, list);
        bits |= 1 << n;
        from = Math.max(from, reg === 0xd017 ? V(p.end) : V(p.end - 1) + edges(p)[1]); to = Math.min(to, reg === 0xd017 ? V(T - 1) + 50 : V(T) + edges(s)[0] - 1);
      }
      if (!bits) continue;
      state ^= bits;
      add(reg, num(state), note, from, to, Math.max(from, Math.min(to, V(T - 1))));
      was = to + 1;
    }
  }

  // the two colours the multicolour ones share
  const multi = slots.filter(s => s.mc), pairs: { top: number; pair: readonly [number, number] }[] = [];
  for (const T of tops) { const m = multi.filter(s => s.top === T).sort((a, b) => a.layer - b.layer)[0], had = pairs[pairs.length - 1]; if (m && (!had || had.pair[0] !== m.pair[0] || had.pair[1] !== m.pair[1])) pairs.push({ top: T, pair: m.pair }); }
  const onMulti = (t: number): boolean => { const c = t % LINE, line = (t - c) / LINE - LINES; return multi.some((s) => { const [a, b] = edges(s); return line >= s.top && line < s.end && c >= a && c < b; }); };
  pairs.forEach(({ top, pair }, k) => {
    for (const q of [0, 1] as const) {
      const reg = 0xd025 + q, note = q ? 'and the second' : 'the first shared colour';
      if (!k) { first(reg, num(pair[q]), note); continue; }
      if (pairs[k - 1].pair[q] === pair[q]) continue;
      // where the beam is off them for the longest, on the line above the row or from that to the row's first
      const near = multi.filter(s => s.top < top && s.end >= top || s.top === top).map(edges).sort((a, b) => a[0] - b[0]), above = multi.some(s => s.top < top && s.end >= top);
      let end = near[0]?.[1] ?? 0, gap = { from: 0, to: 0 };
      for (const [a, b] of [...near.slice(1), [near[0][0] + LINE, 0] as const]) { if (a - end > gap.to - gap.from) gap = { from: end, to: a }; end = Math.max(end, b); }
      if (above) add(reg, num(pair[q]), note, V(top - 1) + gap.from, V(top + 11), Math.max(V(top - 1) + gap.from, V(top - 1) + gap.to - 1), { busy: onMulti });
      else add(reg, num(pair[q]), note, V(Math.max(...multi.filter(s => s.top < top).map(s => s.end))), V(top) + near[0][0] - 1, V(top - 1));
    }
  });

  // the sprites' pictures: with the other screen a sprite has its next one as soon as it is done with the last
  const want = (T: number): number[] => use.map((list) => { let w = list.length ? list[0] : -1; for (let k = 1; k < list.length; k++) if (slots[list[k - 1]].end <= T) w = list[k]; return w; });
  const has: number[][] = [[], []], begin = tops.length ? want(tops[0]) : [];
  let shown = 0, was = 0, straight = 0;
  begin.forEach((i, n) => { if (i >= 0) first(ask.pointers[0] + n, { ptr: i }, `sprite ${n}'s picture`); });
  has[0] = begin;
  for (const T of tops) {
    const now = [...slots.keys()].filter(i => slots[i].top === T && has[shown][number[i]] !== i);
    if (!now.length) continue;
    const next = want(T), scr = 1 - shown, above = V(T - 1), low = Math.min(...now.map(i => number[i])), more = next.filter((i, n) => i >= 0 && has[scr][n] !== i).length;
    /* A few are written where they are shown, after the VIC has looked for the old one's last line and before it does for the new
     * one's first; and as many as there are when there was no time to write the other screen since it was shown. On a bad line
     * there is the time for one write, and that is the other screen's. */
    const each = now.map((i) => { const n = number[i], list = use[n], p = slots[list[list.indexOf(i) - 1]], end = above + reads(n)[0] + 2; return { i, n, from: V(p.end - 2) + reads(n)[1] + 1, end }; });
    const spare = time(Math.min(...each.map(x => x.from)), Math.max(...each.map(x => x.end))) - WRITE * now.length, hurry = !!was && time(was, V(T - 2)) < WRITE * (more + 2);
    if (spare >= 0 && (now.length <= FEW || hurry)) {
      for (const { i, n, from, end } of each) { add(ask.pointers[shown] + n, { ptr: i }, `sprite ${n}'s next picture`, from, end, end - 20); has[shown][n] = i; straight = Math.max(straight, end + 1); }
      continue;
    }
    const from = Math.max(was, straight, ...now.map((i) => { const list = use[number[i]], p = slots[list[list.indexOf(i) - 1]]; return V(p.end - 1) + 9; })), to = above + 56 + 2 * low;
    next.forEach((i, n) => { if (i >= 0 && has[scr][n] !== i) add(ask.pointers[scr] + n, { ptr: i }, `sprite ${n}'s next picture`, was || V(0) - 100 * LINE, from - 1, from - 4 * LINE); });
    has[scr] = next;
    add(0xd018, num(ask.d018[scr]), 'the next pictures', from, to);
    was = to + 1; shown = scr;
  }
  const flips = has[1].length > 0;
  if (flips) first(0xd018, num(ask.d018[0]), 'the first pictures\' pointers');

  // the lower border open: 24 rows once the line they end on is past; and a screen with no bad lines: off as line $30 comes
  if (ends) add(0xd011, num(ask.d011 & 0xf7), '24 rows, past where they end: the lower border stays open', V(248) + 1, V(250) + 50, V(249));
  if (!picture) {
    add(0xd011, num(ask.d011 & 0xef), `${ends ? '25 rows again, ' : ''}the screen off as line $30 comes: a frame with no bad lines`, V(252), V(300), V(254), { loose: !ends });
    add(0xd011, num(ask.d011), 'the screen on, for the border to open', V(49) + 1, V(51) + 50, V(49) + 30);
  } else if (ends) add(0xd011, num(ask.d011), '25 rows again', V(252), V(300), V(254));
  const from = slots.some((s, i) => s.top > 256 && use[number[i]][0] === i) ? LINES + 1 : 0;
  return { ask, number, use, taken, start, tasks, flips, by: V(by), from, rather: Math.max(from, ask.ways && ask.over > LINES ? ask.over : 0) };
}

/** how many NOPs the routine begins with that opens the side border on a line and does nothing else (pic_side: then STX and STY) */
export const SIDE_NOPS = 20;
/** the cycles of JSR and RTS */
const CALL = 6;
/** Lines that are only opened made calls of that routine: three bytes or five for each, and not thirty. (JSR writes twice, and the VIC
 *  does not stop the CPU as it writes: where that would be sooner than a wait is, the line stays as it is.) `t`: the time the first
 *  step has its wait from. */
function called({ steps, end }: { steps: readonly RasterStep<ShowValue>[]; end: number }, t: number, run: (t: number, cycles: string) => number): { steps: RasterStep<ShowValue>[]; end: number } {
  const out: RasterStep<ShowValue>[] = [];
  let back = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], on = steps[i + 1], next = steps[i + 2]?.wait, wait = s.wait - back;
    if (s.op === 'off' && on?.op === 'on' && !on.wait && wait >= CALL && wait !== CALL + 1 && (next == null || next === CALL || next > CALL + 1)) {
      const nops = Math.min(SIDE_NOPS, (wait - CALL) & 1 ? (wait - CALL - 3) / 2 : (wait - CALL) / 2), before = wait - CALL - 2 * nops;
      if (run(t, `${'r'.repeat(back + before)}rrrwwr${'rr'.repeat(nops)}rrrw`) === s.at) { out.push({ op: 'side', wait: before, at: s.at, nops }); t = on.at + 1; back = CALL; i++; continue; }
    }
    out.push(back ? { ...s, wait } : s); t = s.at + 1; back = 0;
  }
  return { steps: out, end: back ? run(end, 'r'.repeat(CALL)) + 1 : end };
}

/** cycles an interrupt has before and after its writes: to be there, and for the next to be told */
const AFTER = 110;
/** lines between two things that are done by the same interrupt at most */
const NEAR = 6;
/** what one interrupt does: writes, and lines (of the frames') whose side border it opens */
interface Group { tasks: Task[]; lines: number[] }

/** The writes in the interrupts of a frame. `vary`: the registers that have to be given what a frame starts with each time;
 *  `line`: the raster line (of the frames') that the first interrupt comes on; `loose`: each number is loaded, also one that A
 *  has: the code is then the same for other numbers; `shuts`: a line can stay closed where the first interrupt begins too. */
export function showPlan(t: ShowTasks, vary: ReadonlySet<number>, line: number, loose = false, shuts = false): ShowPlan {
  if (line < t.from) throw new ShowError('the lowest sprites are shown until the next picture begins, and there is no time left to place the highest ones: move the ones or the others some lines', true);
  const { ask, number, use, start } = t, { slots } = ask;
  const { run, synced, stepped } = rasterTime<ShowValue>(t.taken, { near: true, same: (a, b) => !loose && 'v' in a && 'v' in b && a.v.every((v, i) => v === b.v[i]) });
  // the lines of the side border that there is time for when nothing else is done: of two after each other the bad one is left out
  const shut = new Set<number>(), asked = new Set(ask.open.map(l => l + LINES)), fits = (...l: number[]): boolean => { try { stepped([], l, l[0] * LINE - 10); return true; } catch { return false; } };
  for (const l of [...asked].sort((a, b) => a - b)) {
    const two = asked.has(l - 1) && !shut.has(l - 1);
    if (!fits(l)) shut.add(l); else if (two && !fits(l - 1, l)) shut.add(isBad(l - 1 - LINES) ? l - 1 : l);
  }
  const lines = [...asked].filter(l => !shut.has(l)).sort((a, b) => a - b), runs: [number, number][] = [];
  for (const l of lines) { const r = runs[runs.length - 1]; if (r && l - r[1] <= NEAR) r[1] = l; else runs.push([l, l]); }

  // (those alike after each other: A has the number still)
  const numbers = (p: ShowPoke): string => ('v' in p.value ? p.value.v.join() : ''), starts = start.filter(p => vary.has(p.reg)).sort((a, b) => (loose ? 0 : numbers(a) < numbers(b) ? -1 : numbers(a) > numbers(b) ? 1 : 0)).map((poke): Task => ({ poke, from: line * LINE, to: t.by + 50, due: t.by - 2 * LINE, start: true }));
  const part = (from: number, g: Group): ShowPart => { const { lead, base, slide, t: at } = synced(from); return { line: from, lead, base, slide, ...called(stepped(g.tasks, g.lines, at), at, run) }; };
  // (what can wait is done where the side border is opened, if it is in that time)
  const within = (x: Task): Task | null => { const r = x.loose && runs.find(([a, b]) => a * LINE < x.to - LINE && b * LINE > x.from + LINE); return r ? { ...x, due: Math.max(x.due, r[0] * LINE) } : x.loose ? null : x; };
  const now = t.tasks.flatMap((x) => { const w = within(x); return w ? [w] : []; }), later = t.tasks.filter(x => !within(x));

  /* an interrupt for each place there is something to do, and one for two that are too near each other */
  const groups: Group[] = [{ tasks: starts, lines: [] }];
  let last = t.by - 2 * LINE;
  for (const i of [...now.map(x => ({ at: x.due, from: x.from, x, l: 0 })), ...lines.map(l => ({ at: l * LINE + OPENED, from: 0, x: null, l }))].sort((a, b) => a.at - b.at || a.from - b.from)) {
    if (i.at - last > NEAR * LINE) groups.push({ tasks: [], lines: [] });
    const g = groups[groups.length - 1];
    if (i.x) g.tasks.push(i.x); else g.lines.push(i.l);
    last = i.at;
  }
  const done: { from: number; group: Group; part: ShowPart }[] = [];
  const room = (k: number) => (k ? Math.ceil((done[k - 1].part.end + AFTER) / LINE) + 1 : line);
  const tryIt = (g: Group, low: number, fixed: boolean): { from: number; part: ShowPart } | { why: unknown } => {
    const due = Math.min(...g.tasks.map(x => x.due), ...g.lines.slice(0, 1).map(l => l * LINE + OPENED - 5)), high = Math.floor((due - 190 - 11 * g.tasks.filter(x => x.due <= due + LINE).length) / LINE);
    let why: unknown = null;
    for (const back of fixed ? [0] : [0, 1, 2, 3, 5, 8, 12]) { const from = fixed ? low : Math.max(low, high - back); try { return { from, part: part(from, g) }; } catch (e) { why = e; if (from === low) break; } }
    return { why };
  };
  /** The lines that have to stay closed for what could not be done, if it is them: not the first ones, where an earlier start helps.
   *  (The 40 columns come back in time before the next line, or when that one stays closed, or else it is the one before.) */
  const closing = (g: Group, why: unknown, k: number): number[] => {
    if (!(why instanceof RasterError) || !g.lines.length) return [];
    const first = k === 0 && shuts ? 0 : g.lines[0] + 2;
    const late = why.after != null ? [why.line === why.after + 1 ? why.line : why.after] : why.line != null ? [why.line] : why.left.flatMap(x => g.lines.filter(l => l * LINE + OPENED >= Math.max(x.from, x.to - 2 * LINE) - LINE && l * LINE + OPENED <= x.to + 8));
    return [...new Set(late)].filter(l => l > first && g.lines.includes(l));
  };
  for (const one of groups) {
    let g = one, k = done.length, got = tryIt(g, room(k), k === 0);
    while ('why' in got) {
      const close = closing(g, got.why, k);
      if (close.length) { for (const l of close) shut.add(l); g = { ...g, lines: g.lines.filter(l => !shut.has(l)) }; }
      else if (k) { const before = done.pop()!; k--; g = { tasks: [...before.group.tasks, ...g.tasks], lines: [...before.group.lines, ...g.lines] }; }
      else {
        const e = got.why, left = e instanceof RasterError ? e.left as readonly Task[] : [], at = e instanceof RasterError && e.line != null ? e.line * LINE : Math.min(...(left.length ? left : g.tasks).map(x => x.due)), begins = at < t.by + 12 * LINE || left.some(x => x.start);
        throw new ShowError(`the C64 has not the time for what there is to do ${begins ? 'as a frame begins' : `around ${what(at)}`}`, begins);
      }
      got = tryIt(g, room(k), k === 0);
    }
    done.push({ group: g, ...got });
  }
  // (what can wait goes where there is an interrupt anyway, else it has one of its own)
  for (const x of later.sort((a, b) => a.from - b.from)) {
    let put = false;
    for (let k = 1; k <= done.length && !put; k++) {
      const d = done[k], limit = k + 1 < done.length ? done[k + 1].from * LINE - AFTER - LINE : Infinity;
      if (d && d.from * LINE >= x.from - 4 * LINE && d.from * LINE < x.to) { try { const group = { ...d.group, tasks: [...d.group.tasks, { ...x, due: d.part.end }] }, p = part(d.from, group); if (p.end < limit) { done[k] = { ...d, group, part: p }; put = true; } } catch { /* (the next one) */ } }
      if (put || (d && d.from * LINE < x.from)) continue;
      const from = Math.max(Math.ceil(x.from / LINE), room(k)), next = d ? d.from * LINE - AFTER - LINE : Infinity;
      if ((from + 4) * LINE > Math.min(x.to, next)) continue;
      try { const group = { tasks: [x], lines: [] }, p = part(from, group); if (p.end < Math.min(next, x.to + 8)) { done.splice(k, 0, { from, group, part: p }); put = true; } } catch { /* (the next one) */ }
    }
    if (!put) throw new ShowError(`the C64 has not the time to write ${x.poke.note}`);
  }
  const parts = done.map(d => d.part);

  const writes = new Map<number, { at: number; v: ShowValue }[]>(), starting = new Map(start.map(p => [p.reg, p.value]));
  for (const p of parts) for (const s of p.steps) if (s.poke) writes.set(s.poke.reg, [...(writes.get(s.poke.reg) ?? []), { at: s.at, v: s.poke.value }]);
  return {
    ask, number, use, start, flips: t.flips, parts, closed: [...shut].map(l => l - LINES).sort((a, b) => a - b),
    colourAt(reg, slot, l, frame) {
      const at = V(l) + cycleOf(slots[slot].px);
      let v = starting.get(reg);
      for (const w of writes.get(reg) ?? []) if (w.at <= at) v = w.v;
      return v && 'v' in v ? v.v[frame] & 15 : 0;
    },
  };
}
