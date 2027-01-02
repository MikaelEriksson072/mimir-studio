/* =====================================================================
 * paint_draw (spec 13.11): what an AI client draws in Paint, as steps in order: rows of pixels, lines and shapes, paths as in an
 * SVG, fills and gradients, text, brushes, and whole pictures it has drawn or has. They are Paint's own tools (paint/draw.ts,
 * paint/tools.ts), so a line is the line the user would have got.
 *
 * All the steps of a call are one change: each works on what the one before it left, and when one of them cannot be read nothing
 * is drawn, and all that is wrong is said. What the picture was before is the document that was given; nothing in it is written
 * over.
 *
 * Where a step draws is counted from the screen's corner, in the screen's pixels, or from a layer's or a single sprite's corner,
 * in its own. A place is a pixel's number and means its middle: on a layer whose pixels are two wide, 20 and 21 of the screen are
 * the same pixel, 10 of the layer.
 * ===================================================================== */
import { args, count, Refused, refuse } from './mcp-base';
import {
  MCP_PAINT_LIMITS as MAX, pntArea, PntArgs, pntColour, pntColours, pntFramesOf, pntFrameWord, pntInk, pntInside, pntLoops, pntMapOf, pntNum, pntPathOf, pntPoints, pntRowsOf, pntSaid, pntTaken, type PntArea,
} from './mcp-paint-form';
import { trkLine } from './mcp-tracker-form';
import { CONV_DITHERS, enc, LIN, type ConvDither } from './c64/picture-convert';
import type { Rgba } from './c64/rgb-picture';
import { PAINT_ADJUST, type PaintAdjust } from './paint/adjust';
import { troubles } from './paint/aids';
import { brushFrame, builtBrushes, chance, dabPicture, inksOf, oneInk, type PaintBrush } from './paint/brush';
import { compile, obey, PAINT_RULES, type Box, type PaintRule } from './paint/compile';
import { celOf, fieldsOf, layerGrid, layerOf, NONE, PAINT_MODES, withCels, type Cel, type Grid, type PaintDoc, type PaintLayer } from './paint/doc';
import {
  arrowPoints, dabTip, ellipsePixels, fieldGrid, floodMask, gradientAt, gradientStroke, GRADIENT_SHAPES, inkAt, INK_PATTERNS, linePixels, NO_SYMMETRY, rectPixels, starPoints, Stroke, strokeCel, TIP_SHAPES, tipOf, UNTOUCHED, type Ink, type InkPattern, type Plot, type Point, type Symmetry,
} from './paint/draw';
import { shaded, type PaintPalette } from './paint/palette';
import { flipPiece, putPiece, selOn, turnPiece, type PaintSel, type Piece } from './paint/select';
import { alongPath, BrushPen, mirrorStroke, roomy, seenGrid, shadesBetween, smearStroke, tilesOf, tipAt } from './paint/tools';
import { paintView } from './paint/view';

/** what is open in Paint, and where the user is in it */
export interface McpPaintState { doc: PaintDoc; /** the frame that is shown */ frame: number; /** the layer that is chosen */ layer: string; /** the clip that is played (-1: all) */ clip: number; sel: PaintSel | null }
/** What the window does for a call: what needs a font or a canvas, what the user has made, and what takes long, in a thread of its
 *  own. Each is given the document and the frame it is about. */
export interface McpPaintEnv {
  brushes: readonly PaintBrush[]; palettes: readonly PaintPalette[];
  /** the fonts there are, by the name they are asked for with */
  fonts: readonly string[];
  /** a text in a font: the pixels of it, pw × ph of the screen's each */
  text(o: { text: string; font: string; size: number; bold: boolean }, g: Pick<Grid, 'pw' | 'ph'>): Promise<{ w: number; h: number; on: Uint8Array } | { problem: string }>;
  /** a picture of this computer's: an SVG's text, or a file */
  decode(bytes: Uint8Array, svg: boolean): Promise<Rgba | { problem: string }>;
  inLayer(img: Rgba, d: PaintDoc, f: number, layer: string, how: PaintAdjust): Promise<Cel>;
  inMat(img: Rgba, d: PaintDoc, how: PaintAdjust): Promise<Record<string, Cel>>;
  adjusted(d: PaintDoc, f: number, layer: string, sel: PaintSel | null, how: PaintAdjust): Promise<Cel | null>;
  lift(d: PaintDoc, f: number): Promise<{ doc: PaintDoc; id: string; left: number } | null>;
  backs(d: PaintDoc, f: number): Promise<number[] | null>;
  ext(d: PaintDoc, f: number): Promise<{ ext: [number, number, number]; bad: number; now: number } | null>;
}
/** a change as it would be made: all of it, or what is wrong with it */
export interface McpPaintPlan {
  doc: PaintDoc; frame: number; layer: string; clip: number;
  lines: string[]; notes: string[]; reason: string;
  /** the frames that are not as they were (their places in the document afterwards) */
  frames: number[];
  /** what was made for the user's own lists */
  brushes: PaintBrush[]; palettes: PaintPalette[];
  /** the answer has the picture afterwards */
  picture: boolean;
}

// ---- where a step draws -------------------------------------------------------------------------------------------
type Origin = { of: 'screen' } | { of: 'layer' } | { of: 'cell'; col: number; row: number; w: number; h: number; name: string };
/** A frame's layer, and how places are counted in it. */
class Space {
  constructor(readonly g: Grid, private readonly x0: number, private readonly y0: number, readonly ux: number, readonly uy: number) {}
  /** the middle of a pixel, on the screen */
  at(p: Point): Point { return [this.x0 + (p[0] + 0.5) * this.ux, this.y0 + (p[1] + 0.5) * this.uy]; }
  /** a place of the screen in the layer's pixels: a whole number is the middle of one */
  within(p: Point): Point { return [(p[0] - this.g.x) / this.g.pw - 0.5, (p[1] - this.g.y) / this.g.ph - 0.5]; }
  in(p: Point): Point { return this.within(this.at(p)); }
  px(p: Point): [number, number] { const [u, v] = this.in(p); return [Math.floor(u + 0.5), Math.floor(v + 0.5)]; }
  /** the layer's pixels whose middle is in a part; one at least */
  box(a: PntArea): { x0: number; y0: number; x1: number; y1: number } {
    const { g } = this, first = (v: number, from: number, size: number): number => Math.ceil((v - from) / size - 0.5), X = this.x0 + a.x * this.ux, Y = this.y0 + a.y * this.uy, x0 = first(X, g.x, g.pw), y0 = first(Y, g.y, g.ph);
    return { x0, y0, x1: Math.max(x0, first(X + a.w * this.ux, g.x, g.pw) - 1), y1: Math.max(y0, first(Y + a.h * this.uy, g.y, g.ph) - 1) };
  }
  /** a part on the screen */
  part(a: PntArea): PntArea { return { x: this.x0 + a.x * this.ux, y: this.y0 + a.y * this.uy, w: a.w * this.ux, h: a.h * this.uy }; }
  /** the same places on other pixels: the layer's with room around them */
  on(g: Grid): Space { return g === this.g ? this : new Space(g, this.x0, this.y0, this.ux, this.uy); }
  moved(dx: number, dy: number): Space { return dx || dy ? new Space(this.g, this.x0 + dx * this.ux, this.y0 + dy * this.uy, this.ux, this.uy) : this; }
}
function spaceOf(g: Grid, o: Origin): Space {
  if (o.of === 'screen') return new Space(g, 0, 0, 1, 1);
  return o.of === 'layer' ? new Space(g, g.x, g.y, g.pw, g.ph) : new Space(g, g.x + o.col * o.w * g.pw, g.y + o.row * o.h * g.ph, g.pw, g.ph);
}
/** A part of the screen as paint_look takes it: "x,y,w,h", "selection", or a cell of a layer ("sprite 3", "cell 4,2", "char 65"). */
export function pntPartOf(a: PntArgs, d: PaintDoc, l: PaintLayer, f: number, sel: PaintSel | null): PntArea | null {
  const v = a.v.area;
  if (typeof v === 'string' && /^\s*[a-z]/i.test(v)) {
    if (/^\s*selection\s*$/i.test(v)) { if (sel) return { x: sel.x, y: sel.y, w: sel.w, h: sel.h }; a.wrong('area')('nothing is selected in Paint'); return null; }
    const o = originOf(new PntArgs({ origin: v }, why => a.wrong('area')(why.replace(/^origin: /, ''))), d, l);
    if (o?.of === 'cell') return spaceOf(layerGrid(d, l, celOf(d, f, l)), o).part({ x: 0, y: 0, w: o.w, h: o.h });
    if (o) a.wrong('area')('"x,y,w,h" in the screen\'s pixels, or "sprite 3", "cell 4,2", "char 65"');
    return null;
  }
  return a.area('area');
}
/** where (0, 0) is: "screen", "layer", "sprite 3", "cell 4,2" or "char 65" */
function originOf(a: PntArgs, d: PaintDoc, l: PaintLayer): Origin | null {
  const t = typeof a.v.origin === 'string' ? a.v.origin.trim().toLowerCase() : a.has('origin') ? '?' : 'screen', g = layerGrid(d, l), wrong = a.wrong('origin');
  if (t === 'screen' || t === 'layer') return { of: t };
  const s = l.sprites, cw = s ? (s.mc ? 12 : 24) : 8 / g.pw, ch = s ? 21 : 8, cols = g.w / cw, rows = g.h / ch, cell = (col: number, row: number, name: string): Origin => ({ of: 'cell', col, row, w: cw, h: ch, name });
  let m = /^sprite\s*(\d+)$/.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (!s) { wrong(`"${l.name}" has no sprites: its cells are "cell 4,2", across and down from 0`); return null; }
    if (n < 1 || n > s.cols * s.rows) { wrong(`there is no sprite ${n}: "${l.name}" has 1 to ${s.cols * s.rows}, ${s.cols} in a row`); return null; }
    return cell((n - 1) % s.cols, Math.floor((n - 1) / s.cols), `sprite ${n}`);
  }
  m = /^char(?:acter)?\s*(\$[0-9a-f]{1,2}|\d+)$/.exec(t);
  if (m) {
    const n = m[1][0] === '$' ? parseInt(m[1].slice(1), 16) : Number(m[1]);
    if (!d.sheet || s) { wrong(s ? `"${l.name}" has sprites: "sprite 3"` : 'this is no charset: a cell of the picture is "cell 4,2", across and down from 0'); return null; }
    if (n >= cols * rows) { wrong(`there is no character ${n}: the charset has 0 to ${cols * rows - 1}`); return null; }
    return cell(n % cols, Math.floor(n / cols), `character ${n}`);
  }
  m = /^cell\s*(\d+)\s*[, ]\s*(\d+)$/.exec(t);
  if (m) {
    const col = Number(m[1]), row = Number(m[2]);
    if (col >= cols || row >= rows) { wrong(`there is no cell ${col},${row}: "${l.name}" has ${cols} across and ${rows} down, counted from 0`); return null; }
    return cell(col, row, `cell ${col},${row}`);
  }
  wrong(`${pntSaid(a.v.origin)}: "screen", "layer", "sprite 3" (from 1), "cell 4,2" (across and down, from 0) or, in a charset, "char 65"`);
  return null;
}

// ---- a step -------------------------------------------------------------------------------------------------------
interface Ctx {
  d: PaintDoc; f: number;
  /** which of the step's frames it is, and all of them */
  k: number; frames: readonly number[];
  l: PaintLayer; cel: Cel; g: Grid; two: boolean;
  at: Space; s: Stroke;
  /** where it may draw (null: everywhere in the layer) */
  mask: Uint8Array | null;
  /** how many pixels were to be drawn where the layer has none */
  out: { n: number };
}
interface Made {
  /** what it is, short: for the user and the client */
  text: string;
  draw(c: Ctx): void | Promise<void>;
  /** done after what was drawn is mirrored: from the marks to what they make of what is there */
  after?(c: Ctx): void;
  /** every frame is another, whatever it has */
  each?: boolean;
  /** it is done pixel by pixel in what is there, and nothing of it is outside the layer */
  flat?: boolean;
}
interface Maker {
  what: string; takes: readonly string[];
  /** of what all the steps can take, what this one does not */
  not?: readonly string[];
  /** it can be done in all the layers at once */
  all?: boolean;
  make(a: PntArgs, x: { d: PaintDoc; l: PaintLayer; origin: Origin; env: McpPaintEnv; st: McpPaintState; frames: readonly number[]; pattern: InkPattern; all: boolean }): Made | null | Promise<Made | null>;
}
const COMMON = ['layer', 'frames', 'origin', 'within', 'on', 'into', 'mirror', 'turns', 'center', 'tile', 'drift', 'pattern'] as const;
const PATTERNS = INK_PATTERNS.map(p => p.value), TIPS = TIP_SHAPES.map(t => t.value), MIRRORS = ['none', 'left-right', 'up-down', 'both'] as const;
const INSIDE = ['color', 'fill', 'size'] as const;

const inkPlot = (c: Ctx, ink: Ink): ((x: number, y: number) => void) => { const k = inkAt(ink, c.two), { s } = c; return (x, y) => { if (x < 0 || y < 0 || x >= c.g.w || y >= c.g.h) { c.out.n++; return; } s.put(x, y, k(x, y, 0), s.b ? k(x, y, 1) : undefined); }; };
/** a tip of so many of the step's pixels, round on the screen */
const tip = (c: Ctx, shape: (typeof TIPS)[number], size: number) => tipOf(shape, size * c.at.uy, c.g);
const near = (at: readonly Point[]): void => { if (at.some(p => Math.abs(p[0]) > 9000 || Math.abs(p[1]) > 9000)) refuse('it goes far outside the picture'); };
/** a shape: its inside in one ink, and its line in another */
function drawShape(c: Ctx, o: { fill: Ink | null; color: Ink | null; size: number }, inside: (p: Plot) => void, edge: (p: Plot) => void): void {
  if (o.fill) inside(inkPlot(c, o.fill));
  if (!o.color) return;
  const t = tip(c, 'round', o.size), k = inkAt(o.color, c.two);
  if (t.w === 1 && t.h === 1) { edge(inkPlot(c, o.color)); return; }
  edge((x, y) => dabTip(c.s, t, x, y, k));
}
/** the same of corners, in the layer's pixels */
function drawLoops(c: Ctx, o: { fill: Ink | null; color: Ink | null; size: number }, loops: readonly { at: readonly Point[]; closed: boolean }[], holes: boolean): void {
  for (const l of loops) near(l.at);
  const edges = (p: Plot, shut: boolean): void => { for (const { at, closed } of loops) for (let i = 0; i < at.length - (closed || shut ? 0 : 1) || i === 0; i++) { const a = at[i], b = at[(i + 1) % at.length]; linePixels(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]), p); } };
  // (a pixel is drawn once: with dots, and where two parts meet, it is the same)
  drawShape(c, o, (p) => { pntInside(loops.map(l => l.at), holes, p, [-2, c.g.h + 1]); edges(p, true); }, p => edges(p, false));
}
/** how a shape is drawn, and in words; null: neither its inside nor its line is said */
function shapeHow(a: PntArgs, pattern: InkPattern): { fill: Ink | null; color: Ink | null; size: number; text: string } | null {
  if (!a.has('fill') && !a.has('color')) { a.wrong('fill, color')('one of them has to be said: fill is its inside, color its line'); return null; }
  const fill = a.has('fill') ? a.ink('fill', pattern) : null, color = a.has('color') ? a.ink('color', pattern) : null, size = a.num('size', 1, 64, 1);
  if ((a.has('fill') && !fill) || (a.has('color') && !color) || size == null) return null;
  return { fill, color, size, text: [...(fill ? [`filled with ${pntInk(fill)}`] : []), ...(color ? [`line ${pntInk(color)}${size > 1 ? `, ${pntNum(size)} thick` : ''}`] : [])].join(', ') };
}
/** the places a thing is put at: `x`, `y` (or `cx`, `cy`), or several in `at` */
function placesOf(a: PntArgs, kx: string, ky: string, or?: Point): Point[] | null {
  if (a.has('at')) { if (a.has(kx) || a.has(ky)) { a.wrong('at')(`it says where, and so do ${kx} and ${ky}: one of them`); return null; } return a.points('at', 1); }
  if (or && !a.has(kx) && !a.has(ky)) return [or];
  const x = a.num(kx, -MAX.far, MAX.far, or?.[0]), y = a.num(ky, -MAX.far, MAX.far, or?.[1]);
  return x == null || y == null ? null : [[x, y]];
}
const turned = (p: Point, c: Point, rad: number): Point => { const dx = p[0] - c[0], dy = p[1] - c[1], cos = Math.cos(rad), sin = Math.sin(rad); return [c[0] + dx * cos - dy * sin, c[1] + dx * sin + dy * cos]; };
/** a brush by its name (the user's own before Mimir's) or its id */
export function pntBrushOf(v: unknown, own: readonly PaintBrush[], wrong: (why: string) => void): PaintBrush | null {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '', all = [...own, ...builtBrushes()], hit = all.find(b => b.id === v) ?? all.find(b => b.name.toLowerCase() === t);
  if (!hit) wrong(`${pntSaid(v)} is no brush: they are ${all.map(b => `"${b.name}"`).join(', ')}`);
  return hit ?? null;
}
/** the colours a brush's pixels stand for: its own, or those of the one that is asked for */
function brushInk(a: PntArgs, b: PaintBrush, d: PaintDoc): { inks: Uint8Array; text: string } | null {
  const built = b.id.startsWith('m:');
  if (!a.has('color')) return { inks: inksOf(d.palette, b.ink ?? 1, 1), text: '' };
  const k = a.ink('color', 'bayer4');
  return k && { inks: built ? inksOf(d.palette, k.a, k.b ?? 1) : oneInk(k.a), text: ` in ${pntInk(k)}` };
}
const floodOf = (c: Ctx, p: Point, o: { all: boolean; corners: boolean; seen: boolean }): Uint8Array => {
  const src = o.seen ? seenGrid(paintView(c.d, compile(c.d, c.f), { drawn: true }), c.g, c.two) : c.cel, [x, y] = c.at.px(p);
  return floodMask(c.g.w, c.g.h, src.px, c.two ? src.px2 : null, x, y, { all: o.all, corners: o.corners, edge: c.mask });
};
const each = (c: Ctx, f: (i: number, x: number, y: number) => void): void => { for (let y = 0, i = 0; y < c.g.h; y++) for (let x = 0; x < c.g.w; x++, i++) if (!c.mask || c.mask[i]) f(i, x, y); };
const degrees = (v: number): number => (v * Math.PI) / 180;

/** What can be drawn: each with what it is and what it takes. */
export const PNT_DRAWS: Record<string, Maker> = {
  pixels: {
    what: 'rows of pixels exactly as written, one sign for each of the layer\'s pixels, from x,y (or each place in at) on; the best way to draw sprites, characters and small things', takes: ['rows', 'x', 'y', 'at', 'stamp'],
    make(a, { origin, d, l }) {
      if (!a.has('rows')) { a.wrong('rows')('which pixels? A list of texts, one for each row'); return null; }
      const r = pntRowsOf(a.v.rows, a.wrong('rows')), stamp = a.yes('stamp');
      if (r?.y != null && a.has('y') && a.v.y !== r.y) { a.wrong('rows')(`the first is numbered ${r.y}, and y is ${pntSaid(a.v.y)}`); return null; }
      const cell = origin.of === 'cell' ? origin : null, first: Point | undefined = cell ? [0, r?.y ?? 0] : undefined;
      if (!r) return null;
      if (!cell && !a.has('at') && !a.has('x')) { a.wrong('x')('where do the rows begin? Say x and y, or origin: "sprite 1" to begin in its corner'); return null; }
      const at = r.y != null && !cell && !a.has('y') && !a.has('at') ? placesOf(new PntArgs({ ...a.v, y: r.y }, () => undefined), 'x', 'y') : placesOf(a, 'x', 'y', first);
      if (!at) return null;
      if (cell && at.some(p => p[0] + r.w > cell.w || p[1] + r.h > cell.h || p[0] < 0 || p[1] < 0)) { a.wrong('rows')(`${r.w} × ${r.h} pixels from ${pntPoints(at)} do not fit in ${cell.name}, which has ${cell.w} × ${cell.h}${l.sprites?.mc || PAINT_MODES[d.mode].pw === 2 ? ' (its pixels are two wide)' : ''}`); return null; }
      return { text: `${r.w} × ${r.h} pixels at ${pntPoints(at)}`, draw(c) {
        for (const p of at) { const [x0, y0] = c.at.px(p); for (let j = 0, i = 0; j < r.h; j++) for (let q = 0; q < r.w; q++, i++) { const v = r.px[i], x = x0 + q, y = y0 + j; if (v === UNTOUCHED || (stamp && v === NONE)) continue; if (x < 0 || y < 0 || x >= c.g.w || y >= c.g.h) { if (v !== NONE) c.out.n++; continue; } c.s.put(x, y, v); } }
      } };
    },
  },
  line: {
    what: 'a line through two or more points, size thick', takes: ['points', 'color', 'size', 'tip'],
    make(a, { pattern }) {
      const at = a.points('points', 1), ink = a.ink('color', pattern), size = a.num('size', 1, 128, 1), shape = a.one('tip', TIPS, 'round');
      return at && ink && size != null && shape ? { text: `${pntPoints(at)} in ${pntInk(ink)}${size > 1 ? `, ${pntNum(size)} thick` : ''}`, draw(c) { tipLine(c, at, shape, size, ink); } } : null;
    },
  },
  rect: {
    what: 'a rectangle x,y,w,h', takes: ['x', 'y', 'w', 'h', 'round', 'turn', ...INSIDE],
    make(a, { pattern }) {
      const box = boxOf(a), how = shapeHow(a, pattern), round = a.num('round', 0, 200, 0), turn = a.num('turn', -3600, 3600, 0);
      if (!box || !how || round == null || turn == null) return null;
      return { text: `${pntArea(box)} ${how.text}`, draw(c) {
        if (turn % 360) { const p = c.at.part(box), m: Point = [p.x + p.w / 2, p.y + p.h / 2], { pw, ph } = c.g, r = degrees(turn), q = ([[p.x + pw / 2, p.y + ph / 2], [p.x + p.w - pw / 2, p.y + ph / 2], [p.x + p.w - pw / 2, p.y + p.h - ph / 2], [p.x + pw / 2, p.y + p.h - ph / 2]] as Point[]).map(k => c.at.within(turned(k, m, r))); drawLoops(c, how, [{ at: q, closed: true }], false); return; }
        const b = c.at.box(box), k = Math.round((round * c.at.uy) / c.g.ph);
        drawShape(c, how, p => rectPixels(b.x0, b.y0, b.x1, b.y1, true, p, k), p => rectPixels(b.x0, b.y0, b.x1, b.y1, false, p, k));
      } };
    },
  },
  ellipse: {
    what: 'a circle or an ellipse: its middle cx,cy (or each in at) and r, or rx and ry; or the box x,y,w,h that it fills', takes: ['cx', 'cy', 'at', 'r', 'rx', 'ry', 'x', 'y', 'w', 'h', 'turn', ...INSIDE],
    make(a, { pattern }) {
      const how = shapeHow(a, pattern), turn = a.num('turn', -3600, 3600, 0), boxed = a.has('w') || a.has('h');
      if (boxed && ['cx', 'cy', 'at', 'r', 'rx', 'ry'].some(k => a.has(k))) { a.wrong('w, h')('a box says all of it: give x,y,w,h alone, or cx,cy and r'); return null; }
      const box = boxed ? boxOf(a) : null, at = boxed ? null : placesOf(a, 'cx', 'cy'), size = boxed ? null : radiiOf(a);
      if (!how || turn == null || (boxed ? !box : !at || !size)) return null;
      const spots = box ? [[box.x + (box.w - 1) / 2, box.y + (box.h - 1) / 2] as Point] : at!;
      return { text: `${box ? pntArea(box) : `${pntPoints(spots)}, ${size!.text}`} ${how.text}`, draw(c) {
        for (const p of spots) {
          const m = c.at.at(p), X = box ? ((box.w - 1) / 2) * c.at.ux : size!.r != null ? size!.r * c.at.uy : size!.rx * c.at.ux, Y = box ? ((box.h - 1) / 2) * c.at.uy : (size!.r ?? size!.ry) * c.at.uy;
          if (turn % 360 && X !== Y) { const n = Math.max(16, Math.min(160, Math.ceil(X + Y))), r = degrees(turn), q = Array.from({ length: n }, (_, i) => { const t = (i * 2 * Math.PI) / n; return c.at.within(turned([m[0] + Math.cos(t) * X, m[1] + Math.sin(t) * Y], m, r)); }); drawLoops(c, how, [{ at: q, closed: true }], false); continue; }
          const b = box ? c.at.box(box) : null, lo = c.at.within([m[0] - X, m[1] - Y]), hi = c.at.within([m[0] + X, m[1] + Y]), x0 = b?.x0 ?? Math.round(lo[0]), y0 = b?.y0 ?? Math.round(lo[1]), x1 = Math.max(x0, b?.x1 ?? Math.round(hi[0])), y1 = Math.max(y0, b?.y1 ?? Math.round(hi[1]));
          drawShape(c, how, q => ellipsePixels(x0, y0, x1, y1, true, q), q => ellipsePixels(x0, y0, x1, y1, false, q));
        }
      } };
    },
  },
  polygon: {
    what: 'a shape with these corners', takes: ['points', ...INSIDE],
    make(a, { pattern }) { const at = a.points('points', 3), how = shapeHow(a, pattern); return at && how ? { text: `${at.length} corners, ${how.text}`, draw(c) { drawLoops(c, how, [{ at: at.map(p => c.at.in(p)), closed: true }], false); } } : null; },
  },
  path: {
    what: 'any shape or curve, as an SVG path in d; x,y (or each place in at) is where its 0,0 goes, after scale and turn', takes: ['d', 'x', 'y', 'at', 'scale', 'turn', 'holes', ...INSIDE],
    make(a, { pattern }) {
      if (!a.has('d')) { a.wrong('d')('which path? As in SVG: "M10 10 L40 10 L25 30 Z"'); return null; }
      const parts = pntPathOf(a.v.d, a.wrong('d')), how = shapeHow(a, pattern), at = placesOf(a, 'x', 'y', [0, 0]), scale = scaleOf(a), turn = a.num('turn', -3600, 3600, 0), holes = a.yes('holes');
      if (!parts || !how || !at || !scale || turn == null) return null;
      return { text: `${count(parts.reduce((n, p) => n + p.segs.length, 0), 'piece')}${at.length > 1 || at[0][0] || at[0][1] ? ` at ${pntPoints(at)}` : ''}, ${how.text}`, draw(c) {
        const r = degrees(turn), { ux, uy } = c.at;
        for (const p of at) { const o = c.at.at(p), to = (q: Point): Point => c.at.within(turned([o[0] + q[0] * scale[0] * ux, o[1] + q[1] * scale[1] * uy], o, r)); drawLoops(c, how, pntLoops(parts, to), holes); }
      } };
    },
  },
  star: {
    what: 'a star, or with inner 1 an even polygon: its middle cx,cy (or each in at), r, corners, and how far in its corners go (inner)', takes: ['cx', 'cy', 'at', 'r', 'rx', 'ry', 'corners', 'inner', 'turn', ...INSIDE],
    make(a, { pattern }) {
      const how = shapeHow(a, pattern), at = placesOf(a, 'cx', 'cy'), size = radiiOf(a), corners = a.whole('corners', 3, 32, 5), inner = a.num('inner', 0.05, 1, 0.4), turn = a.num('turn', -3600, 3600, 0);
      if (!how || !at || !size || corners == null || inner == null || turn == null) return null;
      return { text: `${corners} corners at ${pntPoints(at)}, ${size.text}, ${how.text}`, draw(c) { for (const p of at) { const [u, v] = c.at.in(p), X = (size.r != null ? size.r * c.at.uy : size.rx * c.at.ux) / c.g.pw, Y = ((size.r ?? size.ry) * c.at.uy) / c.g.ph; drawLoops(c, how, [{ at: starPoints(u, v, X, Y, corners, inner, degrees(turn)), closed: true }], false); } } };
    },
  },
  arrow: {
    what: 'an arrow from the first of two points to the second, its shaft size thick', takes: ['points', 'color', 'size'],
    make(a, { pattern }) {
      const at = a.points('points', 2, 2), ink = a.ink('color', pattern), size = a.num('size', 1, 64, 2);
      return at && ink && size != null ? { text: `${pntPoints(at)} in ${pntInk(ink)}`, draw(c) { drawLoops(c, { fill: ink, color: null, size: 1 }, [{ at: arrowPoints(c.at.in(at[0]), c.at.in(at[1]), (size * c.at.uy) / c.g.ph, c.g.pw / c.g.ph), closed: true }], false); } } : null;
    },
  },
  flood: {
    what: 'the area of one colour around x,y (or each place in at) filled: with color, or with a brush\'s picture over and over', takes: ['x', 'y', 'at', 'color', 'brush', 'scale', 'all', 'diagonal', 'seen'], not: ['tile'],
    make(a, { pattern, env, d }) {
      const at = placesOf(a, 'x', 'y'), o = { all: a.yes('all'), corners: a.yes('diagonal'), seen: a.yes('seen') }, b = a.has('brush') ? pntBrushOf(a.v.brush, env.brushes, a.wrong('brush')) : null, scale = a.num('scale', 0.25, 8, 1);
      if (a.has('brush') && !b) return null;
      const with0 = b ? brushInk(a, b, d) : null, ink = b ? null : a.ink('color', pattern);
      if (!at || scale == null || (b ? !with0 : !ink)) return null;
      return { text: `at ${pntPoints(at)} with ${b ? `the brush ${b.name}${with0!.text}` : pntInk(ink!)}`, each: o.seen || (!!b && b.frames.length > 1), draw(c) {
        for (const p of at) {
          const [x0, y0] = c.at.px(p), mask = floodOf(c, p, o), put = ink ? inkPlot(c, ink) : null, pic = b ? b.frames[c.frames.length > 1 ? brushFrame(b.frames.length, c.k, c.frames.length) : c.f % b.frames.length] : null;
          if (x0 < 0 || y0 < 0 || x0 >= c.g.w || y0 >= c.g.h) { c.out.n++; continue; }
          each(c, (i, x, y) => {
            if (!mask[i]) return;
            if (put) { put(x, y); return; }
            const of = (q: Grid): number => { const sx = Math.floor((q.x + x * q.pw) / scale), sy = Math.floor((q.y + y * q.ph) / scale), v = pic![(((sy % b!.h) + b!.h) % b!.h) * b!.w + (((sx % b!.w) + b!.w) % b!.w)]; return v === NONE ? UNTOUCHED : with0!.inks[v]; }, v = of(c.g), w = c.two ? of(fieldGrid(c.g, 1)) : v;
            if (v !== UNTOUCHED) c.s.one(0, x, y, v);
            if (c.two && w !== UNTOUCHED) c.s.one(1, x, y, w);
          });
        }
      } };
    },
  },
  gradient: {
    what: 'colours that run into each other in dots, from the first of two points to the second, over within, the area of one colour around flood, or the whole layer', takes: ['points', 'colors', 'shades', 'shape', 'strength', 'flood'], not: ['tile'],
    make(a, { d }) {
      const at = a.points('points', 2, 2), cols = a.colours('colors', 2, 16, true), shape = a.one('shape', GRADIENT_SHAPES.map(s => s.value), 'linear'), strength = a.num('strength', 0, 1, 1), pattern = a.one('pattern', ['none', ...PATTERNS.filter(p => p !== 'fields')] as ConvDither[], 'bayer4'), flood = a.has('flood') ? a.points('flood', 1, 1) : null;
      if (!at || !cols || !shape || strength == null || !pattern || (a.has('flood') && !flood)) return null;
      const row = a.yes('shades') && cols.length === 2 ? shadesBetween(d.palette, cols[0], cols[1]) : cols;
      return { text: `from ${pntPoints(at)} through ${pntColours(row)}${shape === 'linear' ? '' : `, ${shape}`}`, draw(c) {
        const A = c.at.at(at[0]), B = c.at.at(at[1]), mask = flood ? floodOf(c, flood[0], { all: false, corners: false, seen: false }) : c.mask;
        gradientStroke(c.s, mask, gradientAt(shape, A, Math.hypot(B[0] - A[0], B[1] - A[1]) < 1 ? [A[0] + 1, A[1]] : B), row, pattern, strength);
      } };
    },
  },
  text: {
    what: 'a text, its upper left corner at x,y (or each place in at). A letter of the C64\'s own font is 8 of the layer\'s pixels wide, which are 16 of the screen\'s in multicolour; the answer says how much room it took', takes: ['text', 'x', 'y', 'at', 'font', 'size', 'bold', 'color'],
    async make(a, { pattern, env, d, l }) {
      const t = typeof a.v.text === 'string' ? a.v.text.replace(/\r\n?/g, '\n') : null, at = placesOf(a, 'x', 'y'), ink = a.ink('color', pattern), name = a.has('font') ? a.text('font', 60) : 'c64', bold = a.yes('bold');
      if (t == null || !t.trim()) { a.wrong('text')(t == null ? `${pntSaid(a.v.text)} is no text` : 'it is empty'); return null; }
      if (t.length > MAX.text) { a.wrong('text')(`${t.length} characters: ${MAX.text} at most`); return null; }
      const font = name == null ? null : env.fonts.find(f => f.toLowerCase() === name.toLowerCase());
      if (name != null && !font) a.wrong('font')(`there is no font "${name}" here: ${env.fonts.join(', ')}`);
      const size = a.num('size', 4, 200, font?.startsWith('c64') ? 8 : 16);
      if (!at || !ink || !font || size == null) return null;
      const g = layerGrid(d, l), m = await env.text({ text: t, font, size, bold }, g);
      if ('problem' in m) { a.wrong('text')(m.problem); return null; }
      return { text: `"${trkLine(t, 40)}" at ${pntPoints(at)}, ${m.w * g.pw} × ${m.h * g.ph} of the screen's pixels, in ${pntInk(ink)}`, draw(c) { const put = inkPlot(c, ink); for (const p of at) { const [x, y] = c.at.px(p); for (let j = 0, i = 0; j < m.h; j++) for (let q = 0; q < m.w; q++, i++) if (m.on[i]) put(x + q, y + j); } } };
    },
  },
  brush: {
    what: 'a stroke with one of the brushes through points; in several frames an animated brush moves, and with along it goes along the way as the frames go', takes: ['brush', 'points', 'scale', 'color', 'seed', 'along'],
    make(a, { env, d }) {
      const b = brushArg(a, env), at = a.points('points', 1), scale = a.num('scale', 0.25, 8, 1), seed = a.whole('seed', 0, 1e9, 1), along = a.yes('along'), ink = b && brushInk(a, b, d);
      if (!b || !at || scale == null || seed == null || !ink) return null;
      return { text: `${b.name}${ink.text} ${along ? 'along' : 'through'} ${pntPoints(at)}`, each: true, draw(c) {
        const way = at.map(p => c.at.at(p)), pen = new BrushPen({ brush: b, inks: ink.inks, scale, sym: NO_SYMMETRY, tiles: [[0, 0]], frames: c.frames, seed });
        if (along && c.frames.length > 1 && way.length > 1) { const p = alongPath(way)(c.k / (c.frames.length - 1)); pen.dab(p.x, p.y, p.dx, p.dy)(c.s, c.f); return; }
        for (const m of [...pen.start(way[0]), ...way.slice(1).flatMap(p => pen.to(p))]) m(c.s, c.f);
      } };
    },
  },
  stamp: {
    what: 'a brush\'s picture once, its middle at x,y (or each place in at)', takes: ['brush', 'x', 'y', 'at', 'scale', 'color', 'nth', 'flip'],
    make(a, { env, d }) {
      const b = brushArg(a, env), at = placesOf(a, 'x', 'y'), scale = a.num('scale', 0.25, 8, 1), flip = flipOf(a), nth = b && a.has('nth') ? a.whole('nth', 1, b.frames.length) : 0, ink = b && brushInk(a, b, d);
      if (!b || !at || scale == null || !flip || nth == null || !ink) return null;
      return { text: `${b.name}${ink.text} at ${pntPoints(at)}`, each: b.frames.length > 1 && !nth, draw(c) {
        const n = b.frames.length, rnd = chance(7), pic = (i: number): number => (nth ? nth - 1 : b.step === 'random' ? Math.floor(rnd() * n) : b.step === 'next' ? i % n : c.frames.length > 1 ? brushFrame(n, c.k, c.frames.length) : c.f % n);
        at.forEach((p, i) => { const [x, y] = c.at.at(p); dabPicture(c.s, b.w, b.h, b.frames[pic(i)], x, y, ink.inks, { fx: flip[0], fy: flip[1], scale, ...(c.two ? {} : { fields: [0] as const }) }); });
      } };
    },
  },
  spray: {
    what: 'dots by chance within r of a way through points, dots of them in all', takes: ['points', 'r', 'dots', 'color', 'size', 'seed'],
    make(a, { pattern }) {
      const at = a.points('points', 1), r = a.num('r', 0.5, 400), ink = a.ink('color', pattern), size = a.num('size', 1, 32, 1), seed = a.whole('seed', 0, 1e9, 1), dots = a.has('dots') ? a.whole('dots', 1, 20_000) : 0;
      if (!at || r == null || !ink || size == null || seed == null || dots == null) return null;
      return { text: `within ${pntNum(r)} pixels of ${pntPoints(at)}, in ${pntInk(ink)}`, draw(c) {
        const way = at.map(p => c.at.at(p)), R = r * c.at.uy, len = way.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - way[i - 1][0], p[1] - way[i - 1][1]) : 0), 0), n = dots || Math.max(6, Math.min(20_000, Math.round((0.14 * (Math.PI * R * R + 2 * R * len)) / (c.g.pw * c.g.ph)))), rnd = chance(seed), go = way.length > 1 ? alongPath(way) : null, t = tip(c, 'round', size), k = inkAt(ink, c.two);
        for (let i = 0; i < n; i++) { const p = go ? go(rnd()) : { x: way[0][0], y: way[0][1] }, a0 = rnd() * 2 * Math.PI, d0 = Math.sqrt(rnd()) * R, [x, y] = tipAt(c.g, t, p.x + Math.cos(a0) * d0, p.y + Math.sin(a0) * d0); dabTip(c.s, t, x, y, k); }
      } };
    },
  },
  shade: {
    what: 'what is drawn made lighter (by 1, 2 …) or darker (by -1 …), a shade at a time: along points, or everywhere', takes: ['by', 'points', 'size', 'tip', 'colors'], all: true,
    make(a) {
      const by = a.whole('by', -7, 7, 1), at = a.has('points') ? a.points('points', 1) : null, size = a.num('size', 1, 128, 8), shape = a.one('tip', TIPS, 'round'), row = a.has('colors') ? a.colours('colors', 2, 16) : null;
      if (by == null || size == null || !shape || (a.has('points') && !at) || (a.has('colors') && !row)) return null;
      if (!by) { a.wrong('by')('0 changes nothing: 1 is a shade lighter, -1 a shade darker'); return null; }
      return { text: `${Math.abs(by) === 1 ? 'a shade' : `${Math.abs(by)} shades`} ${by > 0 ? 'lighter' : 'darker'}${at ? ` along ${pntPoints(at)}` : ''}`, flat: !at, draw(c) {
        if (at) tipLine(c, at, shape, size, { a: 0, b: null, share: 0.5, pattern: 'bayer4' }); else each(c, (_i, x, y) => c.s.put(x, y, 0));
      }, after(c) {
        const { a: A, b: B } = c.s, to = Array.from({ length: 16 }, (_, v) => shaded(c.d.palette, v, by, row)), of = (marks: Uint8Array, was: Uint8Array): void => { for (let i = 0; i < marks.length; i++) if (marks[i] !== UNTOUCHED) marks[i] = was[i] === NONE ? UNTOUCHED : to[was[i]]; };
        of(A, c.cel.px);
        if (B) of(B, c.cel.px2 ?? c.cel.px);
      } };
    },
  },
  smear: {
    what: 'pixels pulled along a way through points', takes: ['points', 'size', 'tip'], not: ['mirror', 'turns', 'center', 'tile', 'pattern'],
    make(a) { const at = a.points('points', 2), size = a.num('size', 1, 128, 8), shape = a.one('tip', TIPS, 'round'); return at && size != null && shape ? { text: `along ${pntPoints(at)}`, draw(c) { for (let i = 1; i < at.length; i++) smearStroke(c.s, c.cel, shape, size * c.at.uy, c.at.at(at[i - 1]), c.at.at(at[i])); } } : null; },
  },
  recolor: {
    what: 'colours that become others, all at once: map "6>14 2>10"; none>6 fills what is empty, 6>none takes a colour away', takes: ['map'], all: true, not: ['mirror', 'turns', 'center', 'tile', 'drift', 'pattern'],
    make(a) {
      const map = pntMapOf(a.v.map, a.wrong('map'));
      return map && { text: [...map].map(([p, q]) => `${pntColour(p)} to ${pntColour(q)}`).join(', '), draw(c) { const { px, px2 } = c.cel; each(c, (i, x, y) => { const v = map.get(px[i]); if (v != null) c.s.one(0, x, y, v); if (c.two && px2) { const w = map.get(px2[i]); if (w != null) c.s.one(1, x, y, w); } }); } };
    },
  },
  clear: {
    what: 'everything within taken away (without within: all of the layer in these frames)', takes: [], all: true, not: ['mirror', 'turns', 'center', 'tile', 'drift', 'pattern'],
    make: () => ({ text: 'taken away', draw(c) { each(c, (_i, x, y) => c.s.put(x, y, NONE)); } }),
  },
  piece: {
    what: 'a part (from) copied or, with move, moved to x,y (or each place in at): from another layer or frame too, turned over, turned and made larger; what is see-through in it covers nothing', takes: ['from', 'from_layer', 'from_frame', 'seen', 'x', 'y', 'at', 'flip', 'turn', 'scale', 'move'],
    make(a, { d, l, origin }) {
      const from = a.area('from'), at = placesOf(a, 'x', 'y'), flip = flipOf(a), turn = a.num('turn', -3600, 3600, 0), scale = scaleOf(a), move = a.yes('move'), seen = a.yes('seen'), of = a.has('from_layer') ? a.layer('from_layer', d) : l, ff = a.has('from_frame') ? a.frames('from_frame', d) : null;
      if (!from || !at || !flip || turn == null || !scale || !of || (a.has('from_frame') && !ff)) return null;
      if (ff && ff.length !== 1) { a.wrong('from_frame')('one frame'); return null; }
      if (move && (of !== l || ff || seen)) { a.wrong('move')('it is moved within its layer and its frame: copy it, and take it away where it was with a clear'); return null; }
      if (seen && a.has('from_layer')) { a.wrong('seen')('what is seen is of all the layers: without from_layer'); return null; }
      return { text: `${move ? 'moved' : 'copied'} ${pntArea(from)}${of !== l ? ` of "${of.name}"` : ''}${ff ? ` of frame ${ff[0] + 1}` : ''} to ${pntPoints(at)}`, each: seen || of !== l, draw(c) {
        const f = ff?.[0] ?? c.f, cel = celOf(c.d, f, of), gs = seen ? layerGrid(c.d, c.l, c.cel) : layerGrid(c.d, of, cel), src = seen ? seenGrid(paintView(c.d, compile(c.d, f), { drawn: true, clear: true }), gs, c.two) : cel, sp = spaceOf(gs, seen || of === l ? origin : origin.of === 'cell' ? { of: 'layer' } : origin), b = sp.box(from), w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
        const cut = (px: Uint8Array): Uint8Array => { const out = new Uint8Array(w * h).fill(NONE); for (let y = Math.max(0, -b.y0); y < h && y + b.y0 < gs.h; y++) for (let x = Math.max(0, -b.x0); x < w && x + b.x0 < gs.w; x++) out[y * w + x] = px[(y + b.y0) * gs.w + x + b.x0]; return out; };
        let p: Piece = { g: { w, h, pw: gs.pw, ph: gs.ph, x: gs.x + b.x0 * gs.pw, y: gs.y + b.y0 * gs.ph }, px: cut(src.px), ...(src.px2 ? { px2: cut(src.px2) } : {}) };
        // (where it was, on the pixels that are drawn on: with tile there is room around the layer's)
        const ox = b.x0 + Math.round((gs.x - c.g.x) / c.g.pw), oy = b.y0 + Math.round((gs.y - c.g.y) / c.g.ph);
        if (move) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (p.px[i] !== NONE) c.s.one(0, ox + x, oy + y, NONE); if (p.px2 && p.px2[i] !== NONE) c.s.one(1, ox + x, oy + y, NONE); }
        if (flip[0]) p = flipPiece(p, true);
        if (flip[1]) p = flipPiece(p, false);
        p = turnPiece(p, { sx: scale[0], sy: scale[1], turn: degrees(turn), slant: 0 });
        for (const q of at) { const [x, y] = c.at.px(q); pieceStroke(c, { ...p, g: { ...p.g, x: c.g.x + x * c.g.pw, y: c.g.y + y * c.g.ph } }); }
      } };
    },
  },
  picture: {
    what: 'a picture you have drawn as svg, or a file as base64 in data (PNG, JPEG, GIF …), made in the C64\'s colours in x,y,w,h (without them: all of the picture or the sprites)', all: true, not: ['tile'], takes: ['svg', 'data', 'x', 'y', 'w', 'h', 'fit', 'sharp', 'dither', 'strength', 'brightness', 'contrast', 'saturation', 'gamma', 'colors', 'limits'],
    async make(a, { d, l, env, origin, all }) {
      const svg = a.has('svg'), text = a.v[svg ? 'svg' : 'data'];
      if (svg === a.has('data')) { a.wrong('svg, data')('one of them: svg is a drawing\'s text, data a picture\'s file as base64'); return null; }
      if (typeof text !== 'string' || !text.trim()) { a.wrong(svg ? 'svg' : 'data')(`${pntSaid(text)} is no text`); return null; }
      if (text.length > MAX.picture) { a.wrong(svg ? 'svg' : 'data')(`it is ${text.length} characters long, and ${MAX.picture} at most`); return null; }
      const box = ['x', 'y', 'w', 'h'].some(k => a.has(k)) ? boxOf(a) : 'all', fit = a.one('fit', ['fit', 'fill', 'stretch'] as const, 'fit'), sharp = a.yes('sharp', svg), dither = a.one('dither', CONV_DITHERS.map(v => v.value), svg ? 'none' : 'floyd');
      const way = { strength: a.num('strength', 0, 1, PAINT_ADJUST.strength), brightness: a.num('brightness', -1, 1, 0), contrast: a.num('contrast', -1, 1, 0), saturation: a.num('saturation', -1, 1, 0), gamma: a.num('gamma', 0.25, 4, 1) }, cols = a.has('colors') ? a.colours('colors', 2, 16) : null, limits = a.yes('limits', true);
      if (!box || !fit || !dither || Object.values(way).some(v => v == null) || (a.has('colors') && !cols)) return null;
      let bytes: Uint8Array;
      try { bytes = svg ? new TextEncoder().encode(text) : Uint8Array.from(atob(text.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')), c => c.charCodeAt(0)); } catch { a.wrong('data')('it is no base64'); return null; }
      const img = await env.decode(bytes, svg);
      if ('problem' in img) { a.wrong(svg ? 'svg' : 'data')(img.problem); return null; }
      const how: PaintAdjust = { ...PAINT_ADJUST, ...way as { [K in keyof typeof way]: number }, dither, limits, fit: 'exact', ...(cols ? { colors: cols.reduce((m, c) => m | (1 << c), 0) } : {}) }, shared = all && !!d.mat ? new Map<number, Promise<Record<string, Cel>>>() : null;
      return { text: `${svg ? 'an SVG' : `a picture of ${img.width} × ${img.height} pixels`}${box === 'all' ? '' : ` in ${pntArea(box)}`}${dither === 'none' ? '' : `, dithered (${dither})`}`, each: limits || !!shared, async draw(c) {
        const part = box !== 'all' ? c.at.part(box) : origin.of === 'cell' ? c.at.part({ x: 0, y: 0, w: origin.w, h: origin.h }) : c.l.sprites || origin.of === 'layer' ? { x: c.g.x, y: c.g.y, w: c.g.w * c.g.pw, h: c.g.h * c.g.ph } : { x: 0, y: 0, w: c.d.w, h: c.d.h };
        let cel: Cel;
        if (shared) {
          // (all the layers of a mat: they have the picture together, on the finest pixels there are)
          const g = c.l.sprites!.mc ? { ...c.g, w: c.g.w * 2, pw: c.g.pw / 2 } : c.g, got = shared.get(c.f) ?? env.inMat(composed(img, g, 1, 1, part, fit, sharp), c.d, how);
          shared.set(c.f, got);
          cel = (await got)[c.l.id] ?? c.cel;
        } else { const k = (c.l.sprites ? c.l.sprites.mc : PAINT_MODES[c.d.mode].pw === 2) ? 2 : 1; cel = await env.inLayer(composed(img, c.g, k, c.two ? 1 : k, part, fit, sharp), c.d, c.f, c.l.id, how); }
        each(c, (i, x, y) => { if (cel.px[i] !== NONE) c.s.one(0, x, y, cel.px[i]); if (c.two && cel.px2 && cel.px2[i] !== NONE) c.s.one(1, x, y, cel.px2[i]); });
      } };
    },
  },
};
/** a part said in pieces: x, y, w, h */
function boxOf(a: PntArgs): PntArea | null {
  const x = a.num('x', -MAX.far, MAX.far), y = a.num('y', -MAX.far, MAX.far), w = a.num('w', 0.01, MAX.far), h = a.num('h', 0.01, MAX.far);
  return x == null || y == null || w == null || h == null ? null : { x, y, w, h };
}
/** r (round on the screen), or rx and ry */
function radiiOf(a: PntArgs): { r: number | null; rx: number; ry: number; text: string } | null {
  if (a.has('r')) { if (a.has('rx') || a.has('ry')) { a.wrong('r')('it is round, and rx and ry say otherwise: r, or both of them'); return null; } const r = a.num('r', 0, MAX.far); return r == null ? null : { r, rx: r, ry: r, text: `r ${pntNum(r)}` }; }
  if (!a.has('rx') && !a.has('ry')) { a.wrong('r')('how large? r, or rx and ry'); return null; }
  const rx = a.num('rx', 0, MAX.far), ry = a.num('ry', 0, MAX.far);
  return rx == null || ry == null ? null : { r: null, rx, ry, text: `${pntNum(rx)} × ${pntNum(ry)}` };
}
/** how many times as large: a number, or "2,1" across and down */
function scaleOf(a: PntArgs): Point | null {
  if (!a.has('scale')) return [1, 1];
  const v = a.v.scale, m = typeof v === 'string' ? /^\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*$/.exec(v) : null;
  if (!m) { const n = a.num('scale', 0.05, 16); return n == null ? null : [n, n]; }
  const both: Point = [Number(m[1]), Number(m[2])];
  if (both.every(n => n >= 0.05 && n <= 16)) return both;
  a.wrong('scale')(`${pntSaid(v)}: 0.05 to 16, across and down`);
  return null;
}
function flipOf(a: PntArgs): [boolean, boolean] | null { const f = a.one('flip', MIRRORS, 'none'); return f && [f === 'left-right' || f === 'both', f === 'up-down' || f === 'both']; }
const brushArg = (a: PntArgs, env: McpPaintEnv): PaintBrush | null => { if (!a.has('brush')) { a.wrong('brush')(`which one? ${[...env.brushes, ...builtBrushes()].map(b => `"${b.name}"`).join(', ')}`); return null; } return pntBrushOf(a.v.brush, env.brushes, a.wrong('brush')); };
/** a tip drawn from place to place */
function tipLine(c: Ctx, at: readonly Point[], shape: (typeof TIPS)[number], size: number, ink: Ink): void {
  const t = tip(c, shape, size), k = inkAt(ink, c.two), way = at.map(p => tipAt(c.g, t, ...c.at.at(p)));
  near(way);
  if (way.length === 1) { dabTip(c.s, t, way[0][0], way[0][1], k); return; }
  for (let i = 1; i < way.length; i++) linePixels(way[i - 1][0], way[i - 1][1], way[i][0], way[i][1], (x, y) => dabTip(c.s, t, x, y, k), i > 1);
}
/** a piece as what is drawn: only what it has something in */
function pieceStroke(c: Ctx, p: Piece): void {
  const n = c.g.w * c.g.h, blank: Cel = { px: new Uint8Array(n).fill(NONE), ...(c.two ? { px2: new Uint8Array(n).fill(NONE) } : {}) }, put = putPiece(blank, c.g, p);
  for (let y = 0, i = 0; y < c.g.h; y++) for (let x = 0; x < c.g.w; x++, i++) { if (put.px[i] !== NONE) c.s.one(0, x, y, put.px[i]); if (c.two && put.px2![i] !== NONE) c.s.one(1, x, y, put.px2![i]); }
}

// ---- a picture of this computer's on a layer's pixels -------------------------------------------------------------
/** A picture laid in a part of the screen, as one of as many pixels as the layer's are made of (`k` for each of them across), see-
 *  through around it. `sharp`: each pixel has the colour most of it has, so that an edge is not a third colour between two;
 *  `unit`: how many pixels across get the same then. */
export function composed(img: Rgba, g: Grid, k: 1 | 2, unit: 1 | 2, part: PntArea, fit: 'fit' | 'fill' | 'stretch', sharp: boolean): Rgba {
  const W = g.w * k, H = g.h, data = new Uint8ClampedArray(W * H * 4), fw = g.pw / k, by = fit === 'stretch' ? null : fit === 'fit' ? Math.min(part.w / img.width, part.h / img.height) : Math.max(part.w / img.width, part.h / img.height);
  const dw = by == null ? part.w : img.width * by, dh = by == null ? part.h : img.height * by, dx = part.x + (part.w - dw) / 2, dy = part.y + (part.h - dh) / 2, sx = img.width / dw, sy = img.height / dh, src = img.data;
  const keys = new Int32Array(144), many = new Int32Array(144), first = new Int32Array(144);
  for (let y = 0; y < H; y++) {
    const Y = g.y + y * g.ph, my = Y + g.ph / 2;
    if (my < part.y || my >= part.y + part.h) continue;
    for (let x = 0; x < W; x += unit) {
      const X = g.x + x * fw, mx = X + (unit * fw) / 2;
      if (mx < part.x || mx >= part.x + part.w) continue;
      const x0 = (X - dx) * sx, x1 = x0 + unit * fw * sx, y0 = (Y - dy) * sy, y1 = y0 + g.ph * sy, nx = Math.max(1, Math.min(12, Math.round(x1 - x0))), ny = Math.max(1, Math.min(12, Math.round(y1 - y0)));
      let n = 0, all = 0, r = 0, gr = 0, b = 0, alpha = 0, clear = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const px = Math.floor(x0 + ((i + 0.5) * (x1 - x0)) / nx), py = Math.floor(y0 + ((j + 0.5) * (y1 - y0)) / ny);
        all++;
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) { clear++; continue; }
        const o = (py * img.width + px) * 4, v = src[o + 3];
        if (v < 128) clear++;
        r += LIN[src[o]] * v; gr += LIN[src[o + 1]] * v; b += LIN[src[o + 2]] * v; alpha += v;
        if (!sharp || v < 128) continue;
        const key = (src[o] << 16) | (src[o + 1] << 8) | src[o + 2];
        let q = 0;
        while (q < n && keys[q] !== key) q++;
        if (q === n) { keys[n] = key; many[n] = 0; first[n] = o; n++; }
        many[q]++;
      }
      // (the same as the conversion has it: a pixel that is see-through in more than half of it is)
      if (!alpha || (sharp ? clear * 2 > all : alpha / all < 127.5)) continue;
      let c: readonly [number, number, number] = [enc(r / alpha) * 255, enc(gr / alpha) * 255, enc(b / alpha) * 255];
      if (sharp) { let q = 0; for (let i = 1; i < n; i++) if (many[i] > many[q]) q = i; if (many[q] * 4 >= all - clear) c = [src[first[q]], src[first[q] + 1], src[first[q] + 2]]; }
      for (let u = 0; u < unit; u++) { const o = (y * W + x + u) * 4; data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255; }
    }
  }
  return { width: W, height: H, data };
}

// ---- where a step may draw ----------------------------------------------------------------------------------------
type Within = { sel: PaintSel } | { area: PntArea } | { path: (to: (p: Point) => Point) => { at: Point[]; closed: boolean }[] };
/** the part a step is kept within: the user's selection, a rectangle, or the inside of a path */
export function pntWithin(a: PntArgs, sel: PaintSel | null): Within | null | 'wrong' {
  if (!a.has('within')) return null;
  const v = a.v.within, wrong = a.wrong('within');
  if (typeof v === 'string' && /^\s*selection\s*$/i.test(v)) { if (sel) return { sel }; wrong('nothing is selected in Paint'); return 'wrong'; }
  if (typeof v === 'string' && /^\s*m/i.test(v)) { const p = pntPathOf(v, wrong); return p ? { path: to => pntLoops(p, to) } : 'wrong'; }
  const area = a.area('within');
  return area ? { area } : 'wrong';
}
function maskOf(at: Space, within: Within | null, cell: Origin): Uint8Array | null {
  const { g } = at, full = cell.of === 'cell' ? cell : null;
  if (!within && !full) return null;
  let on: Uint8Array | null = within && 'sel' in within ? selOn(within.sel, g)!.slice() : null;
  const box = (b: { x0: number; y0: number; x1: number; y1: number }): Uint8Array => { const m = new Uint8Array(g.w * g.h); for (let y = Math.max(0, b.y0); y <= Math.min(g.h - 1, b.y1); y++) m.fill(1, y * g.w + Math.max(0, Math.min(g.w, b.x0)), y * g.w + Math.max(0, Math.min(g.w, b.x1 + 1))); return m; };
  if (within && 'area' in within) on = box(at.box(within.area));
  if (within && 'path' in within) {
    const m = new Uint8Array(g.w * g.h), put: Plot = (x, y) => { if (x >= 0 && y >= 0 && x < g.w && y < g.h) m[y * g.w + x] = 1; }, loops = within.path(p => at.in(p));
    for (const l of loops) near(l.at);
    pntInside(loops.map(l => l.at), false, put, [0, g.h - 1]);
    for (const { at: q } of loops) q.forEach((p, i) => { const n = q[(i + 1) % q.length]; linePixels(Math.round(p[0]), Math.round(p[1]), Math.round(n[0]), Math.round(n[1]), put); });
    on = m;
  }
  if (full) { const m = box({ x0: full.col * full.w, y0: full.row * full.h, x1: (full.col + 1) * full.w - 1, y1: (full.row + 1) * full.h - 1 }); on = on ? on.map((v, i) => v & m[i]) : m; }
  return on;
}
/** the same as a selection of Paint's, for what takes one: of the layer as it lies in a frame, counted as `origin` says */
export function pntSelOf(d: PaintDoc, l: PaintLayer, f: number, within: Within | null, origin: 'screen' | 'layer' = 'screen'): PaintSel | null {
  if (!within) return null;
  if ('sel' in within) return within.sel;
  const g = layerGrid(d, l, celOf(d, f, l)), on = maskOf(spaceOf(g, { of: origin }), within, { of: 'screen' })!, w = g.w * g.pw, h = g.h * g.ph, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = on[Math.floor(y / g.ph) * g.w + Math.floor(x / g.pw)];
  return { x: g.x, y: g.y, w, h, on: out };
}

// ---- all the steps ------------------------------------------------------------------------------------------------
/** why nothing can be drawn in a layer; null: it can */
export const pntShut = (l: PaintLayer): string | null => (l.locked ? `"${l.name}" is locked (paint_edit: layer, locked false)` : !l.visible ? `"${l.name}" is hidden (paint_edit: layer, visible true)` : null);
const DEEP = 30;
/** a moment for what else the window does, when the last one was a while ago */
export function pntBreath(): () => Promise<void> { let last = Date.now(); return async () => { if (Date.now() - last < DEEP) return; await new Promise<void>(r => setTimeout(r)); last = Date.now(); }; }
/** the frames that two documents have not alike, in the second */
export function pntChanged(a: PaintDoc, b: PaintDoc): number[] {
  const all = a.mode !== b.mode || a.w !== b.w || a.h !== b.h || a.bg !== b.bg || String(a.bgs) !== String(b.bgs) || a.border !== b.border || a.ext.join() !== b.ext.join() || a.mc.join() !== b.mc.join() || a.palette !== b.palette || a.side !== b.side || a.ends !== b.ends || a.format !== b.format
    || a.layers.length !== b.layers.length || a.layers.some((l, i) => { const m = b.layers[i]; return l !== m && (l.id !== m.id || l.visible !== m.visible || JSON.stringify(l.sprites) !== JSON.stringify(m.sprites)); });
  const had = new Map<string, number>(), key = (f: PaintDoc['frames'][number]): string => b.layers.map((l) => { const c = f.cels[l.id]; return c ? `${no(c.px)},${no(c.px2)},${c.x ?? ''},${c.y ?? ''}` : '-'; }).join('|'), nums = new Map<Uint8Array, number>(), no = (px: Uint8Array | undefined): number => { if (!px) return -1; let n = nums.get(px); if (n == null) nums.set(px, n = nums.size); return n; };
  if (all) return b.frames.map((_, i) => i);
  a.frames.forEach((f, i) => { const k = key(f); if (!had.has(k)) had.set(k, i); });
  return b.frames.flatMap((f, i) => (f === a.frames[i] || (a.frames[i] && key(f) === key(a.frames[i])) ? [] : [i]));
}
/** whether nothing of a picture is another than it was */
export function mcpNothing(a: PaintDoc, b: PaintDoc): boolean {
  const rest = (d: PaintDoc): string => JSON.stringify({ ...d, frames: d.frames.map(f => f.ticks), bgs: d.bgs && [...d.bgs] });
  return a === b || (a.frames.length === b.frames.length && !pntChanged(a, b).length && rest(a) === rest(b));
}
/** what becomes of a place with too many colours: the user reads it in the dialog as well (which tool shows where is the client's alone: mcpPaintAnswer) */
export const PNT_KEPT = 'All that is drawn is kept, and the C64 shows such a place in the nearest colours it has room for';
/** what is too much in the frames that were changed, for the one who changed them */
export function pntTroubles(d: PaintDoc, frames: readonly number[]): string[] {
  const out: string[] = [], look = frames.slice(0, 8), said = new Map<string, number[]>();
  for (const f of look) { const t = troubles(d, compile(d, f)).join('; '); if (t) said.set(t, [...(said.get(t) ?? []), f]); }
  if (!said.size) return [];
  for (const [t, fs] of said) out.push(d.frames.length > 1 ? `${pntFrameWord(fs.sort((a, b) => a - b))}: ${t}` : t);
  if (frames.length > look.length) out.push(`(only the first ${look.length} of the ${frames.length} frames that were changed were looked at)`);
  return [...out, PNT_KEPT];
}
const rules = PAINT_RULES.map(r => r.value);

/** the layer of a "layer|frame" */
const layerIn = (id: string): string => id.slice(0, id.lastIndexOf('|'));
/** The picture as paint_draw would leave it, or all that is wrong with the call. */
export async function mcpPaintDraw(st: McpPaintState, input: unknown, env: McpPaintEnv): Promise<McpPaintPlan | { problems: string[] }> {
  const top = args(input), problems: string[] = [], lines: string[] = [], notes: string[] = [], list = Array.isArray(top.steps) ? top.steps as unknown[] : null, outer = new PntArgs(top, why => problems.push(why)), breath = pntBreath();
  if (!list?.length) return { problems: ['steps: a list of what is to be drawn, as [{"do": "rect", "x": 0, "y": 0, "w": 320, "h": 60, "fill": 6}]'] };
  if (list.length > MAX.steps) return { problems: [`steps: ${list.length} of them, and ${MAX.steps} at most in a call: several calls are as many steps to undo`] };
  const rule = outer.one('rule', rules, 'free'), before = new Map<string, Cel>(), boxes = new Map<string, Box>();
  let doc = st.doc, work = 0;
  for (const [n, raw] of list.entries()) {
    const own = args(raw), name = typeof own.do === 'string' ? own.do.trim().toLowerCase() : '', m = Object.hasOwn(PNT_DRAWS, name) ? PNT_DRAWS[name] : null, where = `step ${n + 1}${m ? ` (${name})` : ''}`, say = (why: string) => { problems.push(`${where}: ${why}`); }, was = problems.length;
    if (!m) { say(`do: ${pntSaid(own.do)} is none of ${Object.keys(PNT_DRAWS).join(', ')}`); continue; }
    const common = COMMON.filter(k => !m.not?.includes(k));
    pntTaken(own, new Set([...m.takes, ...common]), name, say);
    const a = new PntArgs({ ...Object.fromEntries(common.filter(k => top[k] !== undefined && top[k] !== null).map(k => [k, top[k]])), ...own }, say), not = m.not?.filter(k => top[k] !== undefined && top[k] !== null && k !== 'pattern') ?? [];
    if (not.length) notes.push(`${name} takes no ${not.join(', ')}: what was said of ${not.length > 1 ? 'them' : 'it'} for all the steps does not go for it`);
    // --- where
    const all = m.all && typeof a.v.layer === 'string' && a.v.layer.trim().toLowerCase() === 'all', chosen = layerOf(doc, st.layer) ?? doc.layers[doc.layers.length - 1], layers = all ? doc.layers.filter(l => !pntShut(l)) : a.has('layer') ? [a.layer('layer', doc)] : [chosen], l = layers[0];
    // (a layer that there is none of: what else is wrong with the step is said all the same, as it is in the one that is chosen)
    if (!l) { if (all) say('layer: all of them are locked or hidden'); else { if (a.has('frames')) a.frames('frames', doc); pntWithin(a, st.sel); await tried(m, a, { d: doc, l: chosen, origin: NOWHERE, env, st, frames: [0], pattern: 'bayer4', all: false }); } continue; }
    const shut = all ? null : pntShut(l), frames = a.has('frames') ? a.frames('frames', doc) : [Math.min(st.frame, doc.frames.length - 1)], origin = originOf(a, doc, l), within = pntWithin(a, st.sel);
    if (shut) say(shut);
    if (all && name === 'picture' && !doc.mat && layers.length > 1) say('layer: a picture goes in one layer (only the layers of sprites of a picture that is all sprites can have it together)');
    const on = onOf(a), into = a.one('into', ['both', 'first', 'second'] as const, 'both'), mirror = a.one('mirror', MIRRORS, 'none'), turns = a.whole('turns', 1, 32, 1), tile = a.yes('tile'), pattern = name === 'gradient' ? 'bayer4' : a.one('pattern', PATTERNS, 'bayer4'), center = a.has('center') ? a.points('center', 1, 1) : null, drift = a.has('drift') ? a.points('drift', 1, 1) : null;
    if (into && into !== 'both' && fieldsOf(doc) === 1) say(`into: ${PAINT_MODES[doc.mode].label} has one picture, and not two in turn`);
    if (!frames || !origin || within === 'wrong' || !on || !into || !mirror || turns == null || !pattern || problems.length > was) { await tried(m, a, { d: doc, l, origin: origin ?? NOWHERE, env, st, frames: frames ?? [0], pattern: pattern ?? 'bayer4', all: !!all }); continue; }
    work += frames.length * layers.length;
    if (work > MAX.work) { problems.push(`the steps are drawn in ${work} frames and layers together, and ${MAX.work} is the most in a call: fewer steps or fewer frames in each`); break; }
    let made: Made | null;
    try { made = await m.make(a, { d: doc, l, origin, env, st, frames, pattern, all: !!all }); } catch (e) { if (!(e instanceof Refused)) throw e; say(e.message); continue; }
    if (!made || problems.length > was) continue;
    // --- and drawn
    let px = 0, out = 0, drawn = 0;
    try {
      for (const layer of layers as PaintLayer[]) {
        const list2 = layer.still ? [frames[0]] : frames, cels: [number, Cel][] = [], memo = new Map<string, { cel: Cel; px: number; out: number; box: Box }>(), nums = new Map<Uint8Array, number>(), no = (p: Uint8Array | undefined): number => { if (!p) return -1; let v = nums.get(p); if (v == null) nums.set(p, v = nums.size); return v; };
        for (const [k, f] of list2.entries()) {
          await breath();
          const cel = celOf(doc, f, layer), g = layerGrid(doc, layer, cel), two = fieldsOf(doc) === 2 && !layer.sprites, key = [no(cel.px), no(cel.px2), g.x, g.y, made.each || drift ? k : ''].join();
          let r = memo.get(key);
          if (!r) {
            const base = spaceOf(g, origin), at = drift ? base.moved(drift[0][0] * k, drift[0][1] * k) : base, size = origin.of === 'screen' ? { x: 0, y: 0, w: doc.w, h: doc.h } : origin.of === 'layer' ? { x: g.x, y: g.y, w: g.w * g.pw, h: g.h * g.ph } : base.part({ x: 0, y: 0, w: origin.w, h: origin.h });
            const on0 = tile && !made.flat ? roomy(g, size.w, size.h) : g, c: Ctx = { d: doc, f, k, frames: list2, l: layer, cel, g: on0, two, at: at.on(on0), s: new Stroke(on0, two), mask: maskOf(base, within, origin), out: { n: 0 } };
            await made.draw(c);
            c.g = g; c.at = at;
            const mid = center ? base.at(center[0]) : [size.x + size.w / 2, size.y + size.h / 2];
            const sym: Symmetry = { x: mirror === 'left-right' || mirror === 'both', y: mirror === 'up-down' || mirror === 'both', turns, cx: mid[0], cy: mid[1] };
            if (sym.x || sym.y || turns > 1 || tile) { const whole = new Stroke(g, two); mirrorStroke(c.s, whole, sym, tilesOf(tile, size.w, size.h)); c.s = whole; }
            made.after?.(c);
            const done = strokeCel(cel, c.s, { sel: c.mask, lock: on.only === 'drawn', under: on.only === 'empty', only: on.colour, field: into === 'first' ? 0 : into === 'second' ? 1 : null });
            let n2 = 0;
            if (done !== cel) { const { x0, y0, x1, y1 } = c.s.box; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * g.w + x; if (done.px[i] !== cel.px[i] || (done.px2 && done.px2[i] !== cel.px2?.[i])) n2++; } }
            memo.set(key, r = { cel: done, px: n2, out: c.out.n, box: c.s.box });
          }
          px += r.px; out += r.out;
          if (r.cel === cel || !r.px) continue;
          drawn++;
          const id = `${layer.id}|${f}`, b = boxes.get(id);
          if (!before.has(id)) before.set(id, cel);
          boxes.set(id, b ? { x0: Math.min(b.x0, r.box.x0), y0: Math.min(b.y0, r.box.y0), x1: Math.max(b.x1, r.box.x1), y1: Math.max(b.y1, r.box.y1) } : r.box);
          cels.push([f, r.cel]);
        }
        doc = withCels(doc, layer.id, cels);
      }
    } catch (e) { if (!(e instanceof Refused)) throw e; say(e.message); continue; }
    const place = all ? 'all the layers' : `"${l.name}"`, when = doc.frames.length > 1 && !(l.still && !all) ? `, ${pntFrameWord(frames)}` : '';
    lines.push(`${name}: ${made.text}${origin.of === 'cell' ? ` in ${origin.name} (${origin.w} × ${origin.h})` : ''} — ${px ? count(px, 'pixel') : 'nothing changed'} in ${place}${when}`);
    if (!px) notes.push(`step ${n + 1} (${name}) changed nothing: ${out ? 'all of it is outside the layer' : 'it was as asked already, or what it may draw on (within, on) has nothing there'}`);
    else if (out && !drift) notes.push(`step ${n + 1} (${name}): ${count(out, 'pixel')} outside the layer ${out === 1 ? 'is' : 'are'} not drawn`);
  }
  if (problems.length || !rule) return { problems: pntProblems(problems) };
  // --- a rule for cells with too many colours: for what was drawn, all of it together
  if (rule !== 'free') for (const [id, cel] of before) {
    await breath();
    const lid = layerIn(id), f = Number(id.slice(lid.length + 1)), l = layerOf(doc, lid)!, now = celOf(doc, f, l), put = obey(doc, f, lid, cel, now, rule, boxes.get(id)!);
    if (put !== now) doc = withCels(doc, lid, [[f, put]]);
  }
  const frames = pntChanged(st.doc, doc), layer = before.size ? layerIn([...before.keys()].at(-1)!) : st.layer;
  notes.push(...pntTroubles(doc, frames));
  if (!frames.length) lines.length = 0;
  return { doc, frame: frames.length && !frames.includes(st.frame) ? frames[0] : st.frame, layer: layerOf(doc, layer) ? layer : st.layer, clip: st.clip, lines, notes: [...new Set(notes)], reason: typeof top.reason === 'string' ? trkLine(top.reason, MAX.reason) : '', frames, brushes: [], palettes: [], picture: top.picture !== false };
}
/** in place of a corner that there is none of: what is counted from it is not said to be wrong too */
const NOWHERE: Origin = { of: 'cell', col: 0, row: 0, w: Infinity, h: Infinity, name: 'it' };
/** what else is wrong with a step that cannot be drawn: read, and left */
async function tried(m: Maker, a: PntArgs, x: Parameters<Maker['make']>[1]): Promise<void> { try { await m.make(a, x); } catch (e) { if (!(e instanceof Refused)) throw e; } }
/** what is wrong, each once, and not more than can be read */
export function pntProblems(list: readonly string[]): string[] { const all = [...new Set(list)]; return all.length > MAX.problems ? [...all.slice(0, MAX.problems), `and ${all.length - MAX.problems} more`] : all; }
/** what may be drawn on: everything, what is drawn already, what is empty, or one colour */
function onOf(a: PntArgs): { only: 'all' | 'drawn' | 'empty'; colour: number | null } | null {
  const v = a.v.on, t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!a.has('on') || t === 'all') return { only: 'all', colour: null };
  if (t === 'drawn' || t === 'empty') return { only: t, colour: null };
  const c = a.colour('on', false);
  return c == null ? null : { only: 'all', colour: c };
}
