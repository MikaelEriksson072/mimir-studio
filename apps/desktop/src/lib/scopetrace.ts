/* Format assist's scope trace (spec 10.7): what is drawn beside the code for the jumps of a source, and where. A jump is
 * a line from its instruction out to a lane left of the code, up or down in it, and in to the label with an arrow. Jumps
 * the same way to the same label share a lane; the shortest are nearest the code, so that a loop within a loop is within
 * its line too. One that is long, or finds no lane, has a short mark at both ends until it is lit. No part of the window
 * in it (test/ reads it with the node tsconfig); monaco/scope-trace.ts draws it. */
import type { AsmFlow, AsmFlowLabel } from '@mimir/core';

/** how long a jump may be and be drawn from end to end (lines) */
export const TRACE_FAR = 100;
/** how many lanes there are at most */
export const TRACE_LANES = 8;

/** back to a label above it (a loop's), ahead to one below, to itself, or into another file */
export type TraceWay = 'back' | 'ahead' | 'self' | 'out';
/** where a jump goes: a label, or a line without one (`col` -1: `bne *-3`) */
export interface TracePlace { line: number; col: number; end: number; name: string }
/** the jumps to a label that share a lane, from the first of its lines to the last */
export interface TraceGroup { way: 'back' | 'ahead'; to: TracePlace; jumps: number[]; from: number; last: number; lane: number }
/** a jump too long to be drawn, at one of its ends: beside its instruction, or beside the label (of all such to it) */
export interface TraceShort { at: 'jump' | 'label'; way: 'back' | 'ahead'; line: number; to: TracePlace; jumps: number[]; lane: number }
/** a jump that has only a sign beside it: to itself, or into another file */
export interface TraceSign { way: 'self' | 'out'; jump: number; line: number; file?: string; to: TracePlace }
export interface TracePlan {
  groups: TraceGroup[]; shorts: TraceShort[]; signs: TraceSign[];
  /** how many lanes are used */
  lanes: number;
  /** by the jump's number in the flow: which way and where to (null: not known), and the lane it is drawn in when lit */
  jumps: ({ way: TraceWay; to: TracePlace; file?: string; lane: number } | null)[];
}

/** What is drawn for a source's jumps. `places`: what the program says of those its text does not (asmFlowPlaces), with
 *  `file` as this source's name there. */
export function tracePlan(flow: AsmFlow, places: ReadonlyMap<number, { file: string; line: number }> | null = null, file: string | null = null, o: { far?: number; lanes?: number } = {}): TracePlan {
  const far = o.far ?? TRACE_FAR, max = o.lanes ?? TRACE_LANES;
  const plan: TracePlan = { groups: [], shorts: [], signs: [], lanes: 0, jumps: [] };
  const named = new Map<string, AsmFlowLabel[]>();
  for (const l of flow.labels) { const a = named.get(l.name); if (a) a.push(l); else named.set(l.name, [l]); }
  /** the label of this name at a line's code, or right above it */
  const labelAt = (name: string, line: number) => { let best: AsmFlowLabel | null = null; for (const l of named.get(name) ?? []) if (l.line <= line) best = l; return best; };

  const groups = new Map<string, TraceGroup>(), shorts: Omit<TraceShort, 'lane'>[] = [], mouths = new Map<string, Omit<TraceShort, 'lane'>>();
  flow.jumps.forEach((j, i) => {
    const said = places?.get(i);
    let to: TracePlace | null = j.to;
    if (said) {
      if (said.file !== file) {
        const at = { line: said.line, col: -1, end: -1, name: j.ref };
        plan.signs.push({ way: 'out', jump: i, line: j.line, file: said.file, to: at }); plan.jumps[i] = { way: 'out', to: at, file: said.file, lane: 0 };
        return;
      }
      to = (j.to && labelAt(j.to.name, said.line)) || { line: said.line, col: -1, end: -1, name: j.ref };
    }
    if (!to) { plan.jumps[i] = null; return; }
    if (to.line === j.line) { plan.signs.push({ way: 'self', jump: i, line: j.line, to }); plan.jumps[i] = { way: 'self', to, lane: 0 }; return; }
    const way = to.line < j.line ? 'back' : 'ahead', key = `${to.line}:${to.col}:${way}`;
    plan.jumps[i] = { way, to, lane: 0 };
    if (Math.abs(to.line - j.line) > far) {
      shorts.push({ at: 'jump', way, line: j.line, to, jumps: [i] });
      const m = mouths.get(key); if (m) m.jumps.push(i); else mouths.set(key, { at: 'label', way, line: to.line, to, jumps: [i] });
      return;
    }
    const g = groups.get(key);
    if (!g) groups.set(key, { way, to, jumps: [i], from: Math.min(j.line, to.line), last: Math.max(j.line, to.line), lane: 0 });
    else { g.jumps.push(i); g.from = Math.min(g.from, j.line); g.last = Math.max(g.last, j.line); }
  });

  // ---- the lanes: the shortest first, each in the innermost one that is free all the way ----
  const n = flow.depth.length + 3, taken: Uint8Array[] = [];
  const lane = (from: number, last: number): number => {
    const a = Math.max(0, from), b = Math.min(n - 1, last);
    for (let k = 0; k < max; k++) {
      const t = taken[k] ??= new Uint8Array(n);
      let free = true;
      for (let l = a; l <= b && free; l++) if (t[l]) free = false;
      if (free) { t.fill(1, a, b + 1); if (k >= plan.lanes) plan.lanes = k + 1; return k; }
    }
    return -1;
  };
  // (a sign is beside its instruction, in the innermost lane)
  for (const s of plan.signs) { const t = taken[0] ??= new Uint8Array(n); t[s.line] = 1; plan.lanes = Math.max(plan.lanes, 1); }
  const sorted = [...groups.values()].sort((a, b) => (a.last - a.from) - (b.last - b.from) || a.from - b.from);
  for (const g of sorted) {
    g.lane = lane(g.from, g.last);
    if (g.lane >= 0) { plan.groups.push(g); for (const i of g.jumps) plan.jumps[i]!.lane = g.lane; continue; }
    // (no lane is free all the way: marks at its ends, as a long one's)
    for (const i of g.jumps) shorts.push({ at: 'jump', way: g.way, line: flow.jumps[i].line, to: g.to, jumps: [i] });
    const key = `${g.to.line}:${g.to.col}:${g.way}`, m = mouths.get(key);
    if (m) m.jumps.push(...g.jumps); else mouths.set(key, { at: 'label', way: g.way, line: g.to.line, to: g.to, jumps: [...g.jumps] });
  }
  const long = [...shorts, ...mouths.values()];
  for (const s of long) {
    // (over the half line it takes: up from a jump back and from a label jumped ahead to, down from the others)
    const up = (s.way === 'back') === (s.at === 'jump'), k = lane(up ? s.line - 1 : s.line, up ? s.line : s.line + 1);
    plan.shorts.push({ ...s, lane: Math.max(0, k) });
  }
  // (lit, a long one is drawn outside all the others)
  for (const s of shorts) for (const i of s.jumps) plan.jumps[i]!.lane = plan.lanes;
  if (shorts.length) plan.lanes++;
  return plan;
}

/** The jumps that are lit with the caret on `line`: those on it, those to its label; else none, and the innermost loop
 *  the line is in is `around` it (the jump that ends it). */
export function traceLit(flow: AsmFlow, plan: TracePlan, line: number): { jumps: number[]; around: number } {
  const jumps: number[] = [];
  flow.jumps.forEach((j, i) => { const p = plan.jumps[i]; if (p && (j.line === line || (!p.file && p.to.line === line))) jumps.push(i); });
  let around = -1, size = Infinity;
  if (!jumps.length) for (const l of flow.loops) {
    const d = l.jump.line - l.label.line;
    if (l.label.line < line && line < l.jump.line && d < size) { size = d; around = flow.jumps.indexOf(l.jump); }
  }
  return { jumps, around };
}

/** a place in words: `loop on line 12` (a label without a name, `!` or `-`, and a place without a label: its line) */
const traceName = (to: TracePlace) => (to.col >= 0 && /\w/.test(to.name) ? `${to.name} on line ${to.line}` : `line ${to.line}`);

/** a jump in words, for its tip: `bne loop on line 40: back to line 12` */
export function traceWords(flow: AsmFlow, plan: TracePlan, i: number): string {
  const j = flow.jumps[i], p = plan.jumps[i], what = `${j.mn} ${j.ref}`;
  if (!p) return what;
  if (p.way === 'self') return `${what} on line ${j.line}: to itself`;
  if (p.way === 'out') return `${what} on line ${j.line}: to line ${p.to.line} of ${p.file}`;
  return `${what} on line ${j.line}: ${p.way === 'back' ? 'back' : 'ahead'} to line ${p.to.line}`;
}

/* ---- how it is drawn: in pixels from the editor's top left corner ---- */

/** from the code to the innermost lane, and from a lane to the next */
export const TRACE_FIRST = 11, TRACE_LANE = 8;
/** the room so many lanes take beside the code */
export const traceRoom = (lanes: number): number => TRACE_FIRST + TRACE_LANE * (Math.max(1, lanes) - 1) + 5;

/** how the editor shows its lines now */
export interface TraceView {
  /** the top of a line's row (one folded in: of the line that stands for it) */
  top: (line: number) => number;
  /** where the text of a line's row starts: its first character that is not white space */
  text: (line: number) => number;
  lineHeight: number;
  /** where the code starts (the gutter ends), and the height that is seen */
  left: number; height: number;
}
export type TraceSeg = [x1: number, y1: number, x2: number, y2: number];
/** an end that is not seen: its line, at the view's upper or lower edge */
export interface TraceChip { line: number; up: boolean; text: string; x: number; y: number; w: number; h: number }
export interface TraceShape {
  way: TraceWay; to: TracePlace; file?: string;
  /** the jumps it is the line of */
  jumps: number[];
  state: 'idle' | 'around' | 'lit';
  /** a mark at an end of a jump too long to be drawn, and at which */
  long: false | 'jump' | 'label';
  /** the line, the arrows and the dot as SVG path data, and the straight parts of it for the pointer */
  path: string; heads: string; segs: TraceSeg[];
  chips: TraceChip[];
}

/** an end of a jump's line: on which row, whether the line goes up or down from it, and where on the row it is (a jump
 *  to itself: its middle, and how far from there its two lines are) */
interface End { row: number; text: number; up: boolean; y: number; half: number }
interface Item { way: TraceWay; to: TracePlace; file?: string; jumps: number[]; state: TraceShape['state']; long: TraceShape['long']; lane: number; label: End | null; ends: End[]; y0: number; y1: number }

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The lines to draw for the part of the source that is seen, those that are lit last (over the others). */
export function traceShapes(flow: AsmFlow, plan: TracePlan, view: TraceView, lit: ReadonlySet<number>, around = -1): TraceShape[] {
  const { lineHeight: lh, left, height } = view, laneX = (k: number) => left - TRACE_FIRST - k * TRACE_LANE;
  const items: Item[] = [], rows = new Map<number, { key: string; lane: number; up: boolean; self: boolean; ends: End[] }[]>();
  /** folded in: a mark or a sign of its line is not drawn, a whole line goes to the row it is folded into */
  const hidden = (line: number) => line > 1 && view.top(line) === view.top(line - 1);
  /** an end of an item: those of a row that lie on each other are one */
  const end = (line: number, lane: number, up: boolean, at: 'label' | 'jump' | 'self' | 'out'): End => {
    const row = view.top(line), e: End = { row, text: view.text(line), up, y: 0, half: 0 }, key = `${lane}${up}${at}`;
    const all = rows.get(row) ?? [], same = all.find(x => x.key === key);
    if (!all.length) rows.set(row, all);
    if (same) same.ends.push(e); else all.push({ key, lane, up, self: at === 'self', ends: [e] });
    return e;
  };
  /** from a label to its jumps */
  const whole = (way: 'back' | 'ahead', to: TracePlace, jumps: number[], lane: number, state: TraceShape['state']) => {
    const at = view.top(to.line), seen = jumps.filter(i => view.top(flow.jumps[i].line) !== at);
    if (!seen.length) return;
    const tops = seen.map(i => view.top(flow.jumps[i].line)), y0 = Math.min(at, ...tops), y1 = Math.max(at, ...tops) + lh;
    if (y1 <= 0 || y0 >= height) return;
    const label = end(to.line, lane, way === 'ahead', 'label');
    items.push({ way, to, jumps: seen, state, long: false, lane, label, ends: seen.map(i => end(flow.jumps[i].line, lane, way === 'back', 'jump')), y0, y1 });
  };
  for (const g of plan.groups) {
    const on = g.jumps.filter(i => lit.has(i)), round = g.jumps.filter(i => i === around && !lit.has(i));
    whole(g.way, g.to, g.jumps.filter(i => i !== around && !lit.has(i)), g.lane, 'idle');
    whole(g.way, g.to, round, g.lane, 'around');
    whole(g.way, g.to, on, g.lane, 'lit');
  }
  for (const s of plan.shorts) {
    const rest = s.jumps.filter(i => !lit.has(i) && i !== around), top = view.top(s.line);
    if (!rest.length || top + 2 * lh <= 0 || top - lh >= height || hidden(s.line)) continue;
    const up = (s.way === 'back') === (s.at === 'jump'), e = end(s.line, s.lane, up, s.at);
    items.push({ way: s.way, to: s.to, jumps: rest, state: 'idle', long: s.at, lane: s.lane, label: s.at === 'label' ? e : null, ends: s.at === 'jump' ? [e] : [], y0: top, y1: top });
  }
  // (a long one that is lit is drawn all the way)
  const far = new Map<string, { s: TraceShort; on: number[]; round: number[] }>();
  for (const s of plan.shorts) if (s.at === 'label') far.set(`${s.to.line}:${s.to.col}:${s.way}`, { s, on: s.jumps.filter(i => lit.has(i)), round: s.jumps.filter(i => i === around && !lit.has(i)) });
  for (const { s, on, round } of far.values()) { whole(s.way, s.to, round, plan.lanes - 1, 'around'); whole(s.way, s.to, on, plan.lanes - 1, 'lit'); }
  for (const s of plan.signs) {
    const top = view.top(s.line);
    if (top + lh <= 0 || top >= height || hidden(s.line)) continue;
    items.push({ way: s.way, to: s.to, ...(s.file ? { file: s.file } : {}), jumps: [s.jump], state: lit.has(s.jump) ? 'lit' : 'idle', long: false, lane: 0, label: null, ends: [end(s.line, 0, false, s.way)], y0: top, y1: top });
  }

  // ---- the ends of a row one above the other, so that none crosses another there: first those whose lines go up, the
  // innermost highest, then those whose lines go down, the outermost first (a sign, in the innermost lane, is last) ----
  for (const [row, all] of rows) {
    all.sort((a, b) => (a.up !== b.up ? (a.up ? -1 : 1) : a.up ? a.lane - b.lane : b.lane - a.lane));
    const n = all.length, half = n < 2 ? 4 : 3, tall = all.some(x => x.self) ? 2 * half : 0, step = n < 2 ? 0 : Math.min(6, (lh - 8 - tall) / (n - 1));
    let y = row + (lh - tall - (n - 1) * step) / 2;
    for (const x of all) {
      const h = x.self ? half : 0;
      for (const e of x.ends) { e.y = y + h; e.half = h; }
      y += 2 * h + step;
    }
  }

  // ---- the lines ----
  const upright: { lane: number; a: number; b: number }[] = [];
  const reach = lh * 0.9;
  for (const it of items) {
    const ys = [...(it.label ? [it.label.y] : []), ...it.ends.map(e => e.y)];
    if (it.way === 'self' || it.way === 'out') continue;
    if (it.long) { const e = it.label ?? it.ends[0]; ys.push(e.up ? e.y - reach : e.y + reach); }
    upright.push({ lane: it.lane, a: Math.min(...ys), b: Math.max(...ys) });
  }
  const out: TraceShape[] = [];
  for (const it of items) {
    const x = laneX(it.lane), segs: TraceSeg[] = [];
    let path = '', heads = '';
    /** from the lane's edge out to the code, with a gap where it goes across another's lane */
    const across = (y: number, from: number, to: number) => {
      let a = from;
      for (const k of upright.filter(u => u.lane < it.lane && u.a < y - 0.5 && u.b > y + 0.5).map(u => laneX(u.lane)).sort((p, q) => p - q)) {
        if (k - 2.5 > a) path += `M${r1(a)} ${r1(y)}H${r1(k - 2.5)}`;
        if (k > from) a = Math.max(a, k + 2.5);
      }
      if (to > a) path += `M${r1(a)} ${r1(y)}H${r1(to)}`;
      segs.push([x, y, Math.max(x, to), y]);
    };
    /** round a corner: into the lane from a row, up or down */
    const corner = (y: number, up: boolean) => { path += `M${r1(x)} ${r1(up ? y - 4 : y + 4)}Q${r1(x)} ${r1(y)} ${r1(x + 4)} ${r1(y)}`; };
    const tip = (e: End) => Math.max(left, e.text) - 2;
    /** the arrow at a label */
    const into = (e: End) => { const t = tip(e); corner(e.y, e.up); across(e.y, x + 4, t - 5); heads += `M${r1(t)} ${r1(e.y)}L${r1(t - 6)} ${r1(e.y - 3.2)}V${r1(e.y + 3.2)}Z`; segs.push([x, e.y, t, e.y]); };
    const from = (e: End) => { corner(e.y, e.up); across(e.y, x + 4, tip(e) - 1); };
    const chips: TraceChip[] = [];
    if (it.way === 'self') {
      const e = it.ends[0], t = tip(e), a = e.y - e.half, b = e.y + e.half;
      path = `M${r1(t - 1)} ${r1(a)}H${r1(x + 3)}Q${r1(x)} ${r1(a)} ${r1(x)} ${r1(e.y)}T${r1(x + 3)} ${r1(b)}H${r1(t - 5)}`;
      heads = `M${r1(t)} ${r1(b)}L${r1(t - 6)} ${r1(b - 3.2)}V${r1(b + 3.2)}Z`;
      segs.push([x, a, t, a], [x, b, t, b]);
    } else if (it.way === 'out') {
      const e = it.ends[0];
      path = `M${r1(x + 2.5)} ${r1(e.y)}H${r1(tip(e) - 1)}`;
      heads = `M${r1(x - 2.5)} ${r1(e.y)}a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0Z`;
      segs.push([x - 2, e.y, tip(e), e.y]);
    } else if (it.long) {
      const e = it.label ?? it.ends[0], y = e.up ? e.y - reach : e.y + reach, d = e.up ? -1 : 1;
      if (it.label) { path = `M${r1(x)} ${r1(y)}V${r1(e.y + 4 * d)}`; into(e); }
      else { path = `M${r1(x)} ${r1(e.y + 4 * d)}V${r1(y - 4 * d)}`; from(e); heads += `M${r1(x)} ${r1(y + d)}L${r1(x - 3.2)} ${r1(y - 5 * d)}H${r1(x + 3.2)}Z`; }
      segs.push([x, e.y, x, y]);
    } else {
      const l = it.label!, last = it.way === 'back' ? Math.max(...it.ends.map(e => e.y)) : Math.min(...it.ends.map(e => e.y)), d = l.up ? -1 : 1;
      path = `M${r1(x)} ${r1(l.y + 4 * d)}V${r1(last - 4 * d)}`;
      into(l);
      for (const e of it.ends) from(e);
      segs.push([x, l.y, x, last]);
      if (it.state === 'lit') {
        // (an end that is not seen: its line, where the lane goes out of the view)
        const chip = (line: number, up: boolean) => {
          const text = `${up ? '↑' : '↓'} ${line}`, w = Math.round(text.length * 6.4 + 9), h = 16;
          chips.push({ line, up, text, w, h, x: Math.max(1, Math.min(x + 6, left - 3) - w), y: up ? 1 : height - h - 1 });
        };
        const seen = (row: number) => (row + lh / 2 < 0 ? -1 : row + lh / 2 > height ? 1 : 0);
        if (seen(l.row)) chip(it.to.line, l.row < 0);
        for (const s of [-1, 1]) {
          const there = it.ends.map((e, i) => ({ row: e.row, line: flow.jumps[it.jumps[i]].line })).filter(e => seen(e.row) === s && seen(l.row) !== s);
          if (there.length) chip((s < 0 ? there.reduce((a, b) => (b.row > a.row ? b : a)) : there.reduce((a, b) => (b.row < a.row ? b : a))).line, s < 0);
        }
      }
    }
    out.push({ way: it.way, to: it.to, ...(it.file ? { file: it.file } : {}), jumps: it.jumps, state: it.state, long: it.long, path, heads, segs, chips });
  }
  const over = { idle: 0, around: 1, lit: 2 };
  return out.sort((a, b) => over[a.state] - over[b.state]);
}

/** what the pointer is at: a jump's line (within `near` pixels), or a line at the view's edge */
export function traceAt(shapes: readonly TraceShape[], x: number, y: number, near = 4.5): { shape: TraceShape; chip: TraceChip | null } | null {
  let best: TraceShape | null = null, d0 = near;
  for (const s of shapes) {
    const chip = s.chips.find(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
    if (chip) return { shape: s, chip };
    for (const [x1, y1, x2, y2] of s.segs) {
      const dx = Math.max(Math.min(x1, x2) - x, 0, x - Math.max(x1, x2)), dy = Math.max(Math.min(y1, y2) - y, 0, y - Math.max(y1, y2)), d = Math.hypot(dx, dy);
      if (d <= d0) { d0 = d; best = s; }
    }
  }
  return best && { shape: best, chip: null };
}

/** Where a click on a jump's line goes: to the label (-1), or to the jump nearest the pointer (its number): from the
 *  label's own line, and when the caret is at the label already. `at`: the line the pointer is on. */
export function traceGoal(flow: AsmFlow, s: Pick<TraceShape, 'jumps' | 'to' | 'way'>, at: number, caret: number): number {
  if (s.way === 'out' || s.way === 'self') return -1;
  if (at !== s.to.line && caret !== s.to.line) return -1;
  const off = (i: number) => Math.abs(flow.jumps[i].line - at);
  return s.jumps.reduce((best, i) => (off(i) < off(best) ? i : best));
}

/** the tip of a jump's line: what goes where, and what a click does */
export function traceTip(flow: AsmFlow, plan: TracePlan, s: Pick<TraceShape, 'jumps' | 'to' | 'way' | 'file'>, goal: number): string {
  const lines = [...new Set(s.jumps.map(i => flow.jumps[i].line))].sort((a, b) => a - b);
  const what = lines.length > 1
    ? `${s.jumps.length} jumps ${s.way === 'back' ? 'back' : 'ahead'} to ${traceName(s.to)}, from lines ${lines.length > 6 ? `${lines.slice(0, 5).join(', ')} … ${lines[lines.length - 1]}` : `${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]}`}`
    : traceWords(flow, plan, s.jumps[0]);
  if (s.way === 'self') return what;
  return `${what}\nClick: go to ${goal >= 0 ? `line ${flow.jumps[goal].line}` : s.way === 'out' ? s.file : `line ${s.to.line}`}`;
}
