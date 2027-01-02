/* =====================================================================
 * How a picture in Paint is written to and by an AI client over MCP (spec 13.11): colours, places, rows of pixels, paths, frames
 * and layers as short texts. What one tool shows is what another takes: the rows of pixels that are read can be drawn again as
 * they are, and a layer or a frame is called what the window calls it.
 *
 * A place is a pixel's number, and means its middle. A row of pixels is a text with a sign for each: a hexadecimal digit for a
 * colour, `.` nothing, `?` as it is. A model counts long rows badly, so a row may begin with its number (`90:`), which is held
 * against the rows before it, and rows that are not as long as the others are said, never cut or filled up.
 *
 * What cannot be read is said in words with where it stands, all of it and not the first only; nothing is quietly brought into
 * its range, for the one who wrote it does not hear what came of it.
 * ===================================================================== */
import type { Wrong } from './mcp-tracker-form';
import { c64Color, C64_COLOR_NAMES } from './script-screen';
import { curvePoints, UNTOUCHED, type Ink, type InkPattern, type Point } from './paint/draw';
import { NONE, type PaintDoc, type PaintLayer } from './paint/doc';

/** the most of each in one call */
export const MCP_PAINT_LIMITS = {
  /** steps of paint_draw and of paint_edit; the steps times the frames they are drawn in */
  steps: 200, work: 6000,
  /** what is said of what is wrong, and of what was done */
  problems: 40, reason: 500,
  /** how far from the screen's corner a place can be */
  far: 2000, points: 2000, rows: 400, across: 640, text: 400,
  /** paint_look: a picture's side when it is as large as there is room for, and the most with a scale that was asked for; its scale, a
   *  sheet's frames, rows of pixels as text, bytes as source */
  side: 1200, sideMost: 2400, scale: 16, sheet: 48, pixels: 40_000, data: 4096,
  /** a picture handed over in paint_draw, in characters */
  picture: 900_000,
} as const;

/** what was given, short */
export const pntSaid = (v: unknown): string => { const t = typeof v === 'string' ? JSON.stringify(v) : v === undefined ? 'nothing' : v !== null && typeof v === 'object' ? JSON.stringify(v) ?? 'what is given' : String(v); return t.length > 48 ? `${t.slice(0, 48)}…` : t; };
/** a number as it is read: no more digits than it needs */
export const pntNum = (v: number): string => String(Math.round(v * 100) / 100);

// ---- colours --------------------------------------------------------------------------------------------------------
/** a colour as the tools write it: its number and its name */
export const pntColour = (c: number): string => (c === NONE ? 'none' : `${c} ${C64_COLOR_NAMES[c & 15]}`);
export const pntColours = (list: readonly number[]): string => list.map(pntColour).join(', ');
/** the sign a colour has in a row of pixels */
export const pntSign = (c: number): string => (c === NONE ? '.' : (c & 15).toString(16));

/** A colour: 0 to 15 (also as a number in a text, or the digit it has in a row of pixels), its name, or "none": NONE. null, and
 *  said: it is none of them. */
export function pntColourOf(v: unknown, wrong: Wrong, none = true): number | null {
  const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (/^-?\d+(\.\d+)?$/.test(t)) { const n = Number(t); if (Number.isInteger(n) && n >= 0 && n <= 15) return n; wrong(`${t} is no colour: they are 0 to 15`); return null; }
  if (/^[a-f]$/i.test(t)) return parseInt(t, 16);
  if (/^(none|clear|transparent|see[- ]?through|\.)$/i.test(t)) { if (none) return NONE; wrong('it has to be a colour, and not "none"'); return null; }
  if (t) { try { return c64Color(t); } catch { /* said below */ } }
  wrong(`${pntSaid(v)} is no colour: 0 to 15, a name (${C64_COLOR_NAMES.join(', ')})${none ? ' or "none"' : ''}`);
  return null;
}
/** What something is drawn in: a colour, or two in dots, "6+14" (half of each) or "6+14:25" (a quarter of the second). */
export function pntInkOf(v: unknown, pattern: InkPattern, wrong: Wrong): Ink | null {
  const m = typeof v === 'string' ? /^([^+]+)\+([^+:]+?)(?::\s*(\d{1,3}(?:\.\d+)?)\s*%?)?$/.exec(v.trim()) : null;
  if (!m) { const a = pntColourOf(v, wrong); return a == null ? null : { a, b: null, share: 0.5, pattern }; }
  const a = pntColourOf(m[1], wrong), b = pntColourOf(m[2], wrong), much = m[3] == null ? 50 : Number(m[3]);
  if (much > 100) { wrong(`${m[3]} % of a colour: 0 to 100`); return null; }
  return a == null || b == null ? null : { a, b, share: much / 100, pattern };
}
export const pntInk = (k: Ink): string => (k.b == null || k.b === k.a ? pntColour(k.a) : `${pntColour(k.a)} + ${pntColour(k.b)}${k.share === 0.5 ? '' : ` (${pntNum(k.share * 100)} %)`}`);
/** Several colours in their order: "0 6 14", "blue, light blue" or a list. */
export function pntColoursOf(v: unknown, lo: number, hi: number, wrong: Wrong, none = false): number[] | null {
  const list: unknown[] | null = Array.isArray(v) ? v : typeof v === 'number' ? [v] : typeof v === 'string' ? v.replace(/\b(light|dark|medium)[\s_-]+(?=[a-z])/gi, '$1').split(/[\s,;>]+/).filter(Boolean) : null;
  if (!list) { wrong(`${pntSaid(v)}: colours in their order, as "0 6 14"`); return null; }
  let bad = false;
  const out = list.flatMap((c) => { const n = pntColourOf(c, wrong, none); if (n == null) { bad = true; return []; } return [n]; });
  if (bad) return null;
  if (out.length < lo || out.length > hi) { wrong(lo === hi ? `${lo} colours are asked for, and there are ${out.length}` : `${lo} to ${hi} colours are asked for, and there are ${out.length}`); return null; }
  return out;
}
/** Colours that others become: "6>14 2>10", "none" on both sides too. What is not named stays. */
export function pntMapOf(v: unknown, wrong: Wrong): Map<number, number> | null {
  const out = new Map<number, number>();
  if (typeof v !== 'string' || !v.trim()) { wrong(`${pntSaid(v)}: which colour becomes which, as "6>14 2>10"`); return null; }
  let bad = false;
  for (const pair of v.replace(/\b(light|dark|medium)[\s_-]+(?=[a-z])/gi, '$1').replace(/\s*>\s*/g, '>').split(/[\s,;]+/).filter(Boolean)) {
    const [from, to, ...more] = pair.split('>');
    if (to === undefined || more.length) { wrong(`"${pair.slice(0, 24)}": one colour becomes another, as "6>14"`); bad = true; continue; }
    const a = pntColourOf(from, wrong), b = pntColourOf(to, wrong);
    if (a == null || b == null) { bad = true; continue; }
    if (out.has(a)) { wrong(`${pntColour(a)} becomes two colours: once each`); bad = true; continue; }
    out.set(a, b);
  }
  return bad ? null : out;
}

// ---- places --------------------------------------------------------------------------------------------------------
/** the numbers of a text or a list, in their order; null: there is something else in it */
function numbersOf(v: unknown): number[] | null {
  if (typeof v === 'number') return Number.isFinite(v) ? [v] : null;
  if (Array.isArray(v)) { const out: number[] = []; for (const x of v) { const n = x !== null && typeof x === 'object' && !Array.isArray(x) ? numbersOf([(x as { x?: unknown }).x, (x as { y?: unknown }).y]) : numbersOf(x); if (!n) return null; out.push(...n); } return out; }
  if (typeof v !== 'string') return null;
  const num = /[-+]?(?:\d+\.?\d*|\.\d+)/g;
  if (v.replace(num, ' ').replace(/[\s,;()[\]]+/g, '')) return null;
  return (v.match(num) ?? []).map(Number);
}
/** Places: "x,y x,y", or pairs in a list. */
export function pntPointsOf(v: unknown, lo: number, hi: number, wrong: Wrong): Point[] | null {
  const n = numbersOf(v);
  if (!n || !n.length || n.length % 2) { wrong(n?.length ? `${n.length} numbers: each place has two, as "10,20 30,40"` : `${pntSaid(v)}: places are written "10,20 30,40"`); return null; }
  const out: Point[] = [];
  for (let i = 0; i < n.length; i += 2) out.push([n[i], n[i + 1]]);
  if (out.length < lo) { wrong(`${out.length === 1 ? '1 place' : `${out.length} places`}: at least ${lo} ${lo === 1 ? 'is' : 'are'} asked for`); return null; }
  if (out.length > hi) { wrong(lo === hi ? `${out.length} places: ${hi === 1 ? 'one is' : `${hi} are`} asked for` : `${out.length} places: ${hi} at most`); return null; }
  const off = out.find(p => Math.abs(p[0]) > MCP_PAINT_LIMITS.far || Math.abs(p[1]) > MCP_PAINT_LIMITS.far);
  if (off) { wrong(`${off[0]},${off[1]} is far outside the picture`); return null; }
  return out;
}
export interface PntArea { x: number; y: number; w: number; h: number }
/** A part of the picture: "x,y,w,h". */
export function pntAreaOf(v: unknown, wrong: Wrong): PntArea | null {
  const n = numbersOf(v);
  if (!n || n.length !== 4) { wrong(`${pntSaid(v)}: a part is written "x,y,w,h": where it begins, and how wide and high it is`); return null; }
  const [x, y, w, h] = n;
  if (w <= 0 || h <= 0) { wrong(`${pntNum(w)} × ${pntNum(h)}: a part is at least a pixel wide and high`); return null; }
  if ([x, y, w, h].some(a => Math.abs(a) > MCP_PAINT_LIMITS.far)) { wrong('it is far outside the picture'); return null; }
  return { x, y, w, h };
}
export const pntArea = (a: PntArea): string => `${pntNum(a.x)},${pntNum(a.y)} ${pntNum(a.w)} × ${pntNum(a.h)}`;
export const pntPoints = (at: readonly Point[], max = 4): string => `${at.slice(0, max).map(p => `${pntNum(p[0])},${pntNum(p[1])}`).join(' ')}${at.length > max ? ` … (${at.length})` : ''}`;

// ---- rows of pixels -----------------------------------------------------------------------------------------------
/** rows of pixels that were read: colours, NONE, or UNTOUCHED where it stays as it is. `y`: the number its first row has */
export interface PntRows { w: number; h: number; px: Uint8Array; y: number | null }
const COMPLAINTS = 12;
/** The rows of a list of texts (or of one with line ends). null, and said: they cannot be read. */
export function pntRowsOf(v: unknown, wrong: Wrong): PntRows | null {
  const lines = typeof v === 'string' ? v.split(/\r?\n/) : Array.isArray(v) && v.every(t => typeof t === 'string') ? (v as string[]).flatMap(t => t.split(/\r?\n/)) : null;
  if (!lines) { wrong('rows: a list of texts, one for each row, with a sign for each pixel (0-9 a-f a colour, "." nothing, "?" as it is)'); return null; }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  if (!lines.length) { wrong('rows: there are none'); return null; }
  if (lines.length > MCP_PAINT_LIMITS.rows) { wrong(`${lines.length} rows: ${MCP_PAINT_LIMITS.rows} at most`); return null; }
  let said = 0, first: number | null = null;
  const tell = (why: string): void => { if (++said <= COMPLAINTS) wrong(why); else if (said === COMPLAINTS + 1) wrong('and more like it in the rows'); }, rows: number[][] = [];
  lines.forEach((line, i) => {
    let rest = line.trim();
    const head = /^(-?\d{1,4})\s*:\s*/.exec(rest);
    if (head) {
      const at = Number(head[1]);
      if (first == null) first = at - i;
      else if (at !== first + i) tell(`row ${i + 1} of the rows is numbered ${at}, and is ${first + i} when they are counted: there is one too ${at > first + i ? 'few' : 'many'} before it`);
      rest = rest.slice(head[0].length);
    }
    const row: number[] = [];
    for (let k = 0; k < rest.length;) {
      const c = rest[k++], n = /[0-9a-f]/i.test(c) ? parseInt(c, 16) : c === '.' ? NONE : c === '?' ? UNTOUCHED : -1;
      if (n < 0) { tell(`row ${i + 1}: ${c === ' ' ? 'a space is no pixel: "." is one with nothing in it' : `"${c}" is no pixel: 0-9 and a-f are colours, "." nothing, "?" as it is`}`); return; }
      const many = /^\{(\d{1,4})\}/.exec(rest.slice(k));
      let times = 1;
      if (many) { times = Number(many[1]); k += many[0].length; } else if (rest[k] === '{') { tell(`row ${i + 1}: "{" is not closed: "3{12}" is twelve pixels of colour 3`); return; }
      if (row.length + times > MCP_PAINT_LIMITS.across) { tell(`row ${i + 1} is more than ${MCP_PAINT_LIMITS.across} pixels long`); return; }
      for (let q = 0; q < times; q++) row.push(n);
    }
    rows.push(row);
  });
  if (said) return null;
  const often = new Map<number, number>();
  for (const r of rows) often.set(r.length, (often.get(r.length) ?? 0) + 1);
  const w = [...often].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  rows.forEach((r, i) => { if (r.length !== w) tell(`row ${i + 1}${first != null ? ` (${first + i})` : ''} has ${r.length} pixels, and ${often.get(w) === rows.length - 1 ? 'the others have' : 'most have'} ${w}`); });
  if (said) return null;
  if (!w) { wrong('rows: there is not a pixel in them'); return null; }
  return { w, h: rows.length, px: Uint8Array.from(rows.flat()), y: first };
}
/** Pixels as rows that can be drawn again, each with its number. */
export function pntRows(px: ArrayLike<number>, w: number, h: number, y: number, at = 0, stride = w): string[] {
  const wide = Math.max(String(y).length, String(y + h - 1).length), out: string[] = [];
  for (let j = 0; j < h; j++) { let t = ''; for (let i = 0; i < w; i++) t += pntSign(px[at + j * stride + i]); out.push(`${String(y + j).padStart(wide)}: ${t}`); }
  return out;
}

// ---- paths --------------------------------------------------------------------------------------------------------
/** a part of a path: where it begins, and what follows: lines ([to]) and curves ([towards, towards, to]) */
export interface PathPart { from: Point; segs: (readonly [Point] | readonly [Point, Point, Point])[]; closed: boolean }
/** An SVG path (M L H V C S Q T A Z, small letters from where it is). null, and said: it is none. */
export function pntPathOf(v: unknown, wrong: Wrong): PathPart[] | null {
  if (typeof v !== 'string' || !/^\s*m/i.test(v)) { wrong(`${pntSaid(v)}: a path is written as in SVG and begins with M, as "M10 10 L40 10 L25 30 Z"`); return null; }
  let i = 0, over = false;
  const skip = (): void => { while (i < v.length && /[\s,]/.test(v[i])) i++; };
  const num = (): number | null => { skip(); const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(v.slice(i, i + 40)); if (!m) return null; i += m[0].length; return Number(m[0]); };
  const flag = (): number | null => { skip(); const c = v[i]; if (c !== '0' && c !== '1') return null; i++; return Number(c); };
  const parts: PathPart[] = [];
  let part: PathPart | null = null, at: Point = [0, 0], start: Point = [0, 0], soft: Point | null = null, kind = '', n = 0;
  const line = (to: Point): void => { part!.segs.push([to]); at = to; }, curve = (a: Point, b: Point, to: Point): void => { part!.segs.push([a, b, to]); at = to; };
  for (;;) {
    skip();
    if (i >= v.length) break;
    if (++n > 8000) { over = true; break; }
    // (numbers without a letter: the same once more, and after an M lines; after a Z there is nothing that goes on)
    const was = i, letter = /[a-z]/i.test(v[i]), c = letter ? v[i++] : kind === 'M' ? 'L' : kind === 'm' ? 'l' : /z/i.test(kind) ? '' : kind, rel = c === c.toLowerCase(), K = c.toUpperCase();
    if (!c || !'MLHVCSQTAZ'.includes(K)) { wrong(`the path cannot be read at "${v.slice(was, was + 16)}"`); return null; }
    const base = at, need = (k: number): number[] | null => { const out: number[] = []; for (let q = 0; q < k; q++) { const a = K === 'A' && (q === 3 || q === 4) ? flag() : num(); if (a == null) return null; out.push(a); } return out; };
    const p = need({ M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[K]!);
    if (!p) { wrong(`the path's ${c} has too few numbers, at "${v.slice(Math.max(0, i - 12), i + 8)}"`); return null; }
    const pt = (k: number): Point => (rel ? [base[0] + p[k], base[1] + p[k + 1]] : [p[k], p[k + 1]]);
    if (K === 'M') { at = start = pt(0); parts.push(part = { from: at, segs: [], closed: false }); }
    else if (K === 'Z') { part!.closed = true; at = start; kind = c; soft = null; continue; }
    else {
      // (after a Z it goes on from where the part before it began)
      if (!part || part.closed) parts.push(part = { from: start = at, segs: [], closed: false });
      if (K === 'L') line(pt(0));
      else if (K === 'H') line([rel ? base[0] + p[0] : p[0], base[1]]);
      else if (K === 'V') line([base[0], rel ? base[1] + p[0] : p[0]]);
      else if (K === 'C') { const b = pt(2); curve(pt(0), b, pt(4)); soft = b; kind = c; continue; }
      else if (K === 'S') { const a: Point = soft && /[cs]/i.test(kind) ? [2 * base[0] - soft[0], 2 * base[1] - soft[1]] : base, b = pt(0); curve(a, b, pt(2)); soft = b; kind = c; continue; }
      else if (K === 'Q' || K === 'T') {
        const q: Point = K === 'Q' ? pt(0) : soft && /[qt]/i.test(kind) ? [2 * base[0] - soft[0], 2 * base[1] - soft[1]] : base, to = pt(K === 'Q' ? 2 : 0);
        curve([base[0] + ((q[0] - base[0]) * 2) / 3, base[1] + ((q[1] - base[1]) * 2) / 3], [to[0] + ((q[0] - to[0]) * 2) / 3, to[1] + ((q[1] - to[1]) * 2) / 3], to);
        soft = q; kind = c; continue;
      } else for (const s of arcCurves(base, p[0], p[1], p[2], !!p[3], !!p[4], pt(5))) { part.segs.push(s); at = s[s.length - 1]; }
    }
    soft = null; kind = c;
  }
  if (over) { wrong('the path is too long'); return null; }
  return parts;
}
/** an arc of an SVG path as curves, a quarter of the way round at most each */
function arcCurves(from: Point, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, to: Point): (readonly [Point] | readonly [Point, Point, Point])[] {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (from[0] === to[0] && from[1] === to[1]) return [];
  if (!rx || !ry) return [[to]];
  const a = (turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), dx = (from[0] - to[0]) / 2, dy = (from[1] - to[1]) / 2, x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy, l = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  // (too small to reach: as large as it has to be)
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))) * (large === sweep ? -1 : 1), cx1 = (q * rx * y1) / ry, cy1 = (-q * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2, cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2, a0 = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let way = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - a0;
  if (sweep && way < 0) way += 2 * Math.PI;
  if (!sweep && way > 0) way -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(way) / (Math.PI / 2) - 1e-9)), step = way / n, k = (4 / 3) * Math.tan(step / 4), at = (u: number, v: number): Point => [cx + cos * u * rx - sin * v * ry, cy + sin * u * rx + cos * v * ry];
  return Array.from({ length: n }, (_, i) => {
    const s = a0 + i * step, e = s + step;
    return [at(Math.cos(s) - k * Math.sin(s), Math.sin(s) + k * Math.cos(s)), at(Math.cos(e) + k * Math.sin(e), Math.sin(e) - k * Math.cos(e)), i === n - 1 ? to : at(Math.cos(e), Math.sin(e))] as const;
  });
}
/** a path's parts as the corners of their lines, each place put through `to` first; `closed`: it goes back to where it began */
export const pntLoops = (parts: readonly PathPart[], to: (p: Point) => Point): { at: Point[]; closed: boolean }[] => parts.map((p) => {
  const at: Point[] = [to(p.from)];
  for (const s of p.segs) { if (s.length === 1) at.push(to(s[0])); else at.push(...curvePoints(at[at.length - 1], to(s[0]), to(s[1]), to(s[2])).slice(1)); }
  return { at, closed: p.closed };
});
/** the pixels inside of several shapes together: those an SVG has inside them, or (`holes`) without those that two of them have */
export function pntInside(loops: readonly (readonly Point[])[], holes: boolean, plot: (x: number, y: number) => void, lines: readonly [number, number] = [-1e4, 1e4]): void {
  const all = loops.filter(l => l.length > 2), ys = all.flatMap(l => l.map(p => p[1]));
  if (!ys.length) return;
  for (let y = Math.max(lines[0], Math.ceil(ys.reduce((a, b) => Math.min(a, b)))), end = Math.min(lines[1], Math.floor(ys.reduce((a, b) => Math.max(a, b)))); y <= end; y++) {
    const at: { x: number; way: number }[] = [];
    for (const l of all) for (let i = 0; i < l.length; i++) { const [ax, ay] = l[i], [bx, by] = l[(i + 1) % l.length]; if ((ay <= y) !== (by <= y)) at.push({ x: ax + ((y - ay) / (by - ay)) * (bx - ax), way: by > ay ? 1 : -1 }); }
    at.sort((a, b) => a.x - b.x);
    for (let i = 0, in0 = 0; i + 1 < at.length; i++) { in0 += holes ? 1 : at[i].way; if (holes ? in0 & 1 : in0) for (let x = Math.ceil(at[i].x); x <= Math.floor(at[i + 1].x); x++) plot(x, y); }
  }
}

// ---- frames and layers --------------------------------------------------------------------------------------------
/** Frames as the window numbers them, from 1: "3", "1-8", "1-3,7", "all", or a clip's name. Their places, from 0. */
export function pntFramesOf(v: unknown, d: Pick<PaintDoc, 'frames' | 'clips'>, wrong: Wrong): number[] | null {
  const n = d.frames.length, t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.join(',') : '', have = n === 1 ? 'there is one frame' : `there are ${n} frames`;
  if (/^all$/i.test(t)) return d.frames.map((_, i) => i);
  if (/^[\d\s,-]+$/.test(t) && /\d/.test(t)) {
    const out: number[] = [];
    for (const part of t.replace(/\s*-\s*/g, '-').split(/[\s,]+/).filter(Boolean)) {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part);
      if (!m) { wrong(`"${part}": frames are written "3", "1-8" or "1-3,7"`); return null; }
      const a = Number(m[1]), b = m[2] == null ? a : Number(m[2]);
      if (a < 1 || b < 1 || a > n || b > n) { wrong(`there is no frame ${a < 1 || a > n ? a : b}: ${have}`); return null; }
      for (let f = a; a <= b ? f <= b : f >= b; f += a <= b ? 1 : -1) if (!out.includes(f - 1)) out.push(f - 1);
    }
    return out;
  }
  const c = d.clips.find(x => x.name === t) ?? d.clips.find(x => x.name.toLowerCase() === t.toLowerCase());
  if (t && c) return Array.from({ length: c.to - c.from + 1 }, (_, i) => c.from + i);
  wrong(`${pntSaid(v)}: frames are written "3", "1-8", "1-3,7" or "all"${d.clips.length ? `, or are a clip (${d.clips.slice(0, 12).map(x => `"${x.name}"`).join(', ')})` : ''}`);
  return null;
}
/** frames as they are written: "1-3, 7" */
export function pntFrames(list: readonly number[]): string {
  const at = [...new Set(list)].sort((a, b) => a - b), out: string[] = [];
  for (let i = 0; i < at.length;) { let k = i; while (k + 1 < at.length && at[k + 1] === at[k] + 1) k++; out.push(k > i ? `${at[i] + 1}-${at[k] + 1}` : String(at[i] + 1)); i = k + 1; }
  return out.join(', ');
}
export const pntFrameWord = (list: readonly number[]): string => `frame${new Set(list).size === 1 ? '' : 's'} ${pntFrames(list)}`;
/** a layer's number: 1 is the one in front, as the window lists them */
export const pntLayerNo = (d: Pick<PaintDoc, 'layers'>, l: PaintLayer): number => d.layers.length - d.layers.indexOf(l);
/** A layer by its number (from the front) or its name. null, and said: there is none, or two that are called that. */
export function pntLayerOf(v: unknown, d: Pick<PaintDoc, 'layers'>, wrong: Wrong): PaintLayer | null {
  const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '', n = d.layers.length, list = (): string => [...d.layers].reverse().slice(0, 20).map((l, i) => `${i + 1} "${l.name}"`).join(', ');
  if (/^\d+$/.test(t)) { const l = d.layers[n - Number(t)]; if (l) return l; wrong(`there is no layer ${t}: they are ${list()}`); return null; }
  const exact = d.layers.filter(l => l.name === t), same = exact.length ? exact : d.layers.filter(l => l.name.toLowerCase() === t.toLowerCase());
  if (t && same.length === 1) return same[0];
  wrong(same.length > 1 && t ? `${same.length} layers are called "${t}": say its number (${same.map(l => pntLayerNo(d, l)).sort((a, b) => a - b).join(', ')}, from the front)` : `there is no layer ${pntSaid(v)}: they are ${list()}`);
  return null;
}

// ---- what a step takes --------------------------------------------------------------------------------------------
/** What a step of a call says, read piece by piece: what is wrong is said with the name it has in the call. */
export class PntArgs {
  constructor(readonly v: Record<string, unknown>, private readonly say: (why: string) => void) {}
  has(k: string): boolean { return this.v[k] !== undefined && this.v[k] !== null; }
  wrong = (k: string): Wrong => why => { this.say(`${k}: ${why}`); };
  /** a number in a range; `or`: when it is not said (undefined: it has to be) */
  num(k: string, lo: number, hi: number, or?: number): number | null {
    const v = this.v[k];
    if (!this.has(k)) { if (or === undefined) this.wrong(k)('it has to be said'); return or ?? null; }
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? Number(v) : NaN;
    if (!Number.isFinite(n)) { this.wrong(k)(`${pntSaid(v)} is no number`); return null; }
    if (n < lo || n > hi) { this.wrong(k)(`${pntNum(n)} is outside ${pntNum(lo)} to ${pntNum(hi)}`); return null; }
    return n;
  }
  whole(k: string, lo: number, hi: number, or?: number): number | null {
    const n = this.num(k, lo, hi, or);
    if (n != null && !Number.isInteger(n)) { this.wrong(k)(`${pntNum(n)} is no whole number`); return null; }
    return n;
  }
  /** one of some words */
  one<T extends string>(k: string, of: readonly T[], or?: T): T | null {
    const v = this.v[k];
    if (!this.has(k)) { if (or === undefined) this.wrong(k)(`it has to be said: ${of.join(', ')}`); return or ?? null; }
    const t = typeof v === 'string' ? v.trim().toLowerCase() : '', hit = of.find(x => x.toLowerCase() === t);
    if (!hit) this.wrong(k)(`${pntSaid(v)} is none of ${of.join(', ')}`);
    return hit ?? null;
  }
  yes(k: string, or = false): boolean {
    const v = this.v[k];
    if (!this.has(k)) return or;
    if (typeof v === 'boolean') return v;
    if (v === 'true' || v === 'false') return v === 'true';
    this.wrong(k)(`${pntSaid(v)}: true or false`);
    return or;
  }
  /** a text in one line, without what cannot be written in a name */
  text(k: string, max: number, or?: string): string | null {
    const v = this.v[k];
    if (!this.has(k)) { if (or === undefined) this.wrong(k)('it has to be said'); return or ?? null; }
    // eslint-disable-next-line no-control-regex
    const t = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '';
    if (!t) { this.wrong(k)(typeof v === 'string' ? 'it is empty' : `${pntSaid(v)} is no text`); return null; }
    if (t.length > max) { this.wrong(k)(`it is ${t.length} characters long, and ${max} at most`); return null; }
    return t;
  }
  colour(k: string, none = true): number | null { if (!this.has(k)) { this.wrong(k)('which colour?'); return null; } return pntColourOf(this.v[k], this.wrong(k), none); }
  ink(k: string, pattern: InkPattern): Ink | null { if (!this.has(k)) { this.wrong(k)('which colour?'); return null; } return pntInkOf(this.v[k], pattern, this.wrong(k)); }
  colours(k: string, lo: number, hi: number, none = false): number[] | null { if (!this.has(k)) { this.wrong(k)('which colours? As "0 6 14"'); return null; } return pntColoursOf(this.v[k], lo, hi, this.wrong(k), none); }
  points(k: string, lo: number, hi: number = MCP_PAINT_LIMITS.points): Point[] | null { if (!this.has(k)) { this.wrong(k)(`where? As "10,20 30,40"`); return null; } return pntPointsOf(this.v[k], lo, hi, this.wrong(k)); }
  area(k: string): PntArea | null { if (!this.has(k)) { this.wrong(k)('which part? As "x,y,w,h"'); return null; } return pntAreaOf(this.v[k], this.wrong(k)); }
  layer(k: string, d: PaintDoc): PaintLayer | null { return pntLayerOf(this.v[k], d, this.wrong(k)); }
  frames(k: string, d: PaintDoc): number[] | null { return pntFramesOf(this.v[k], d, this.wrong(k)); }
  /** frames that follow each other */
  run(k: string, d: PaintDoc): [number, number] | null {
    const f = this.frames(k, d);
    if (!f) return null;
    const a = Math.min(...f), b = Math.max(...f);
    if (b - a + 1 !== f.length) { this.wrong(k)('the frames have to follow each other, as "3-8"'); return null; }
    return [a, b];
  }
}
/** what is given to a step that does not take it: said, for it would do nothing and nobody would know */
export function pntTaken(v: Record<string, unknown>, takes: ReadonlySet<string>, what: string, wrong: Wrong): void {
  const odd = Object.keys(v).filter(k => k !== 'do' && v[k] !== undefined && v[k] !== null && !takes.has(k));
  if (odd.length) wrong(`${what} takes no ${odd.map(k => `"${k}"`).join(', ')} (it takes ${[...takes].join(', ') || 'nothing'})`);
}
