/* Paint's state (spec 10.12): the picture that is open with what can be undone, which frame and layer are drawn in, what is
 * selected, and how the tools are set. A stroke that is going on is in a store of its own (usePaintLive), as it changes with
 * each move of the pointer, and so is what plays (usePaintPlay). The picture lives beside the tab, and is kept by the app. */
import { create } from 'zustand';
import {
  CONV_DITHERS, GRADIENT_SHAPES, INK_PATTERNS, layerOf, newPaint, NONE, paintKind, PAINT_RULES, TIP_SHAPES, type ConvDither, type GradientShape, type InkPattern, type OverCel, type PaintDoc, type PaintRule, type PaintSel, type SelHow, type Symmetry, type TipShape,
} from '@mimir/core';
import { beforeClosing } from '../lib/closing';
import { keepPaint, keptPaint } from '../lib/paint-keep';
import { errorText, store } from '../lib/util';

export type PaintTool = 'brush' | 'eraser' | 'spray' | 'shade' | 'clone' | 'smear' | 'line' | 'curve' | 'rect' | 'ellipse' | 'shape' | 'fill' | 'gradient' | 'text' | 'cell' | 'pick' | 'select' | 'lasso' | 'wand' | 'move' | 'hand' | 'zoom';
export const PAINT_TOOLS: readonly PaintTool[] = ['brush', 'eraser', 'spray', 'shade', 'clone', 'smear', 'line', 'curve', 'rect', 'ellipse', 'shape', 'fill', 'gradient', 'text', 'cell', 'pick', 'select', 'lasso', 'wand', 'move', 'hand', 'zoom'];
/** the frames a stroke goes into: the one that is shown, all those of the clip (or of the picture), or the next one for each step
 *  of the pointer */
export type PaintOnto = 'this' | 'clip' | 'along';
/** where a stroke may draw in its layer: everywhere, only on what is drawn, only where nothing is, only on the second colour */
export type PaintWhere = 'all' | 'lock' | 'under' | 'only';

export interface PaintPrefs {
  tool: PaintTool;
  /** the tool each key had last: a key with several goes to it first */
  had: Partial<Record<string, PaintTool>>;
  /** the two colours: of the left button, and of the right one. NONE is nothing: what is under it is seen */
  a: number; b: number;
  /** both are drawn with at once: so much of the second, in this order of dots */
  mix: boolean; share: number; pattern: InkPattern;
  /** how large each tool draws, in pixels */
  sizes: Partial<Record<PaintTool, number>>;
  tip: TipShape; smooth: number; exact: boolean; pressure: boolean; flow: number;
  /** a picture is drawn with, and not a tip: its id; so many times as large, all of it in the colour chosen */
  brush: string | null; brushScale: number; brushInk: boolean; onto: PaintOnto;
  shapeFill: 'line' | 'fill' | 'both'; round: number; shape: 'polygon' | 'star' | 'arrow' | 'free'; corners: number; inner: number;
  /** a fill: every pixel of the colour and not only those it reaches; through corners; as far as it is seen in all layers; with
   *  the brush's picture over and over */
  fillAll: boolean; fillCorners: boolean; fillSeen: boolean; fillWith: 'ink' | 'brush';
  gradShape: GradientShape; gradDither: ConvDither; gradRow: boolean; gradArea: boolean;
  /** `textCells`: the C64's own letters each in a cell of its own, as on the C64's screen */
  font: string; textSize: number; textBold: boolean; textCells: boolean;
  selShape: 'rect' | 'ellipse'; selHow: SelHow; snap: boolean; wandAll: boolean; wandCorners: boolean; wandSeen: boolean;
  pickSeen: boolean; cloneSeen: boolean;
  rule: PaintRule; where: PaintWhere; into: 'both' | 'first' | 'second';
  sym: Symmetry; tile: boolean;
  /** what is seen: as the C64 shows it or as it was drawn; two pictures in turn mixed, one of them, or in turn; as on a TV */
  view: 'c64' | 'drawn'; eye: 'mix' | 'first' | 'second' | 'flicker'; tv: boolean;
  cells: boolean; pixels: boolean; border: 'shade' | 'plain' | 'off'; marks: boolean; heat: boolean;
  /** a frame round the sprites of the layer that is chosen, over a picture */
  spriteBox: boolean;
  onion: boolean; onionBack: number; onionAhead: number; onionShare: number;
  loop: boolean;
  /** the timeline is open; the sizes of the parts, px; the parts at the right that are folded */
  time: boolean; parts: Record<string, number>; folded: Record<string, boolean>;
  /** rows of shades the user made, for each palette */
  rows: Record<string, number[][]>;
  /** pictures opened last, and how a picture was exported last */
  recent: { name: string; path: string }[]; save: string; scale: number; withBorder: boolean; clear: boolean; across: number; fast: boolean;
  /** what a new picture was the last time */
  made: Record<string, string | number | boolean>;
}
const num = (lo: number, hi: number, or: number) => (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
const one = <T extends string>(all: readonly T[], or: T) => (v: unknown): T => (all.includes(v as T) ? v as T : or);
const yes = (or: boolean) => (v: unknown): boolean => (typeof v === 'boolean' ? v : or);
const colour = (or: number) => (v: unknown): number => (Number.isInteger(v) && ((v as number) === NONE || ((v as number) >= 0 && (v as number) < 16)) ? v as number : or);
const obj = <T,>(ok: (k: string, v: unknown) => boolean) => (v: unknown): Record<string, T> => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => ok(k, x))) as Record<string, T> : {});
const isTool = (v: unknown): v is PaintTool => PAINT_TOOLS.includes(v as PaintTool);
const isRow = (r: unknown): boolean => Array.isArray(r) && r.length > 1 && r.length <= 16 && r.every(c => Number.isInteger(c) && c >= 0 && c < 16) && new Set(r).size === r.length;
/** each setting as it was kept: what is none, or out of its bounds, is as Mimir comes */
const TIDY: { [K in keyof PaintPrefs]: (v: unknown) => PaintPrefs[K] } = {
  tool: one(PAINT_TOOLS, 'brush'), had: obj<PaintTool>((_k, v) => isTool(v)), a: colour(1), b: colour(0), mix: yes(false), share: num(0, 1, 0.5), pattern: one(INK_PATTERNS.map(p => p.value), 'checker'),
  sizes: obj<number>((k, v) => isTool(k) && typeof v === 'number' && v >= 1 && v <= 128), tip: one(TIP_SHAPES.map(t => t.value), 'round'), smooth: num(0, 10, 0), exact: yes(false), pressure: yes(true), flow: num(1, 100, 30),
  brush: v => (typeof v === 'string' ? v : null), brushScale: num(1, 8, 1), brushInk: yes(false), onto: one(['this', 'clip', 'along'] as const, 'this'),
  shapeFill: one(['line', 'fill', 'both'] as const, 'line'), round: num(0, 60, 0), shape: one(['polygon', 'star', 'arrow', 'free'] as const, 'polygon'), corners: num(3, 12, 5), inner: num(0.1, 0.95, 0.45),
  fillAll: yes(false), fillCorners: yes(false), fillSeen: yes(false), fillWith: one(['ink', 'brush'] as const, 'ink'),
  gradShape: one(GRADIENT_SHAPES.map(g => g.value), 'linear'), gradDither: one(CONV_DITHERS.map(d => d.value), 'bayer4'), gradRow: yes(true), gradArea: yes(true),
  font: v => (typeof v === 'string' && v.length < 100 ? v : 'c64'), textSize: num(6, 200, 8), textBold: yes(false), textCells: yes(true),
  selShape: one(['rect', 'ellipse'] as const, 'rect'), selHow: one(['new', 'add', 'less', 'both'] as const, 'new'), snap: yes(false), wandAll: yes(false), wandCorners: yes(false), wandSeen: yes(false), pickSeen: yes(true), cloneSeen: yes(false),
  rule: one(PAINT_RULES.map(r => r.value), 'free'), where: one(['all', 'lock', 'under', 'only'] as const, 'all'), into: one(['both', 'first', 'second'] as const, 'both'),
  sym: (v) => { const s = (v ?? {}) as Partial<Symmetry>; return { x: s.x === true, y: s.y === true, turns: Math.round(num(1, 12, 1)(s.turns)), cx: num(-32, 352, 160)(s.cx), cy: num(-35, 237, 100)(s.cy) }; }, tile: yes(false),
  view: one(['c64', 'drawn'] as const, 'c64'), eye: one(['mix', 'first', 'second', 'flicker'] as const, 'mix'), tv: yes(false), cells: yes(true), pixels: yes(true), border: one(['shade', 'plain', 'off'] as const, 'shade'), marks: yes(true), heat: yes(false), spriteBox: yes(true),
  onion: yes(false), onionBack: num(0, 4, 1), onionAhead: num(0, 4, 1), onionShare: num(0.1, 0.9, 0.35), loop: yes(true),
  time: yes(true), parts: obj<number>((_k, v) => typeof v === 'number' && Number.isFinite(v)), folded: obj<boolean>((_k, v) => typeof v === 'boolean'), rows: obj<number[][]>((_k, v) => Array.isArray(v) && v.length <= 12 && v.every(isRow)),
  recent: v => (Array.isArray(v) ? v.filter(r => r && typeof r.name === 'string' && typeof r.path === 'string').slice(0, 12) : []), save: v => (typeof v === 'string' ? v : 'c64'), scale: num(1, 8, 2), withBorder: yes(true), clear: yes(false), across: num(1, 64, 8), fast: yes(false),
  made: obj<string | number | boolean>((_k, v) => ['string', 'number', 'boolean'].includes(typeof v)),
};
export const tidyPaintPrefs = (v: unknown): PaintPrefs => { const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>; return Object.fromEntries(Object.entries(TIDY).map(([k, f]) => [k, f(o[k])])) as unknown as PaintPrefs; };
const PREFS = 'kr.paint';

/** a step to undo: the picture as it was before it (to do again: after it), and where it was done; `bytes`: what it has that the
 *  one beside it has not, which is what it costs to remember it */
export interface PaintStep { doc: PaintDoc; what: string; frame: number; layer: string; sel: PaintSel | null; bytes: number }
export interface PaintState extends PaintPrefs {
  doc: PaintDoc;
  /** what was kept has been looked for (before that nothing is written over it) */
  ready: boolean;
  file: string | null; path: string | null; dirty: boolean;
  past: readonly PaintStep[]; future: readonly PaintStep[];
  frame: number; layer: string;
  /** frames marked in the timeline, from the one the marking began with (null: the one that is shown alone) */
  marked: readonly [number, number] | null;
  /** the clip that is played and drawn in (-1: all of the frames) */
  clip: number;
  sel: PaintSel | null;
  /** why Mimir cannot keep the picture for the next start (null: it does) */
  unkept: string | null;
  problem: string | null;
}
const first = newPaint({ mode: 'mc', name: 'Untitled' });
export const usePaint = create<PaintState>(() => ({
  ...tidyPaintPrefs(store.get<unknown>(PREFS, {})), doc: first, ready: false, file: null, path: null, dirty: false, past: [], future: [], frame: 0, layer: first.layers[0].id, marked: null, clip: -1, sel: null, unkept: null, problem: null,
}));
export const paint = usePaint.getState;
const put = (p: Partial<PaintState>) => usePaint.setState(p);

/** whether what is drawn with is a brush in its own colours (lib/paint-draw.ts knows) */
export const ownColours: { now: (p: Partial<PaintPrefs>) => boolean } = { now: () => false };
/** Settings changed, and kept. A colour that is chosen while one of Mimir's brushes is drawn with is for the brush. */
export function setPaint(p: Partial<PaintPrefs>): void {
  put(p.a != null && p.brush === undefined && p.brushInk === undefined && ownColours.now(p) ? { ...p, brushInk: true } : p);
  const st = paint();
  store.set(PREFS, Object.fromEntries(Object.keys(TIDY).map(k => [k, st[k as keyof PaintPrefs]])));
}

// ---- what is going on ---------------------------------------------------------------------------------------------
/** Lines and words drawn over the picture while a tool is at work, in the screen's pixels. `place`: where the sprites of the layer
 *  are while they are moved. */
export interface PaintGuide { place?: readonly [number, number]; lines?: readonly (readonly [number, number, number, number])[]; dots?: readonly (readonly [number, number])[]; box?: PaintBox | null; sel?: PaintSel | null; text?: string; at?: readonly [number, number] }
/** the box round what is moved: its corners in turn, from the one that was up and left */
export interface PaintBox { corners: readonly (readonly [number, number])[]; middle: readonly [number, number] }
export interface PaintLive {
  /** what a layer has in a frame in place of what the picture says, until it is done: asked for each frame as it is shown */
  over: ((frame: number) => OverCel | null) | null;
  guide: PaintGuide | null;
  /** something was cut out and lies over the layer: it is moved and turned until it is put down */
  floating: boolean;
  /** something is not done yet (that, a curve that is bent, a text, an effect that is tried): Undo leaves it */
  held: boolean;
  /** where the pointer is, in the screen's pixels (null: not over the picture) */
  at: { x: number; y: number } | null;
}
export const usePaintLive = create<PaintLive>(() => ({ over: null, guide: null, floating: false, held: false, at: null }));
export const live = usePaintLive.getState;
export const putLive = (p: Partial<PaintLive>): void => { usePaintLive.setState(p); };
/** what plays: the frame that is shown */
export const usePaintPlay = create<{ on: boolean; frame: number }>(() => ({ on: false, frame: 0 }));
/** the frame that is seen */
export const shownFrame = (): number => { const p = usePaintPlay.getState(), { doc, frame } = paint(); return Math.min(doc.frames.length - 1, p.on ? p.frame : frame); };

// ---- changes ------------------------------------------------------------------------------------------------------
/** so many steps, and so many bytes of pixels that only they have: of more than that the oldest are forgotten */
const UNDO = 400, MERGE_MS = 1200;
export const UNDO_BYTES = 256 * 1024 * 1024;
/** the picture as it is in its file */
let saved: PaintDoc | null = null;
let merging: { key: string; at: number } | null = null;
/** another number for each picture that is opened: whether it is still the one that something was begun in */
let picture = 0;
export const whichPicture = (): number => picture;
/** Something that is not done yet: what lies over a layer, a curve that is bent, a text that is typed. `put` makes it a part of the
 *  picture, before anything else is changed, and `drop` leaves it as if it never was. A change that is only tried (`tried`: the
 *  picture as it was before it) is left by both. */
export interface Unsettled { put: () => void; drop: () => void; tried?: PaintState }
let settle: Unsettled | null = null;
export const settleWith = (f: Unsettled | null): void => { settle = f; if (live().held !== !!f) putLive({ held: !!f }); };
/** it is done, or left: what is another's by now is let be */
export const settled = (f: Unsettled): void => { if (settle === f) settleWith(null); };
export const settlePaint = (): void => { const f = settle; settleWith(null); f?.put(); };
/** the same before another frame or layer is gone to: what is only tried is looked at in all of them */
export const settleFloat = (): void => { if (!settle?.tried) settlePaint(); };
/** it is left as if it never was; whether there was something */
export const unsettlePaint = (): boolean => { const f = settle; settleWith(null); f?.drop(); return !!f; };
/** the picture without what is only tried: what is kept for the next start */
const whole = (): PaintState => settle?.tried ?? paint();
/** what a picture has of pixels that another has not, in bytes */
function apart(d: PaintDoc, than: PaintDoc): number {
  if (d.frames === than.frames) return 0;
  const mine = new Set(d.frames), theirs = new Set(than.frames), had = new Set<Uint8Array>();
  for (const f of than.frames) if (!mine.has(f)) for (const c of Object.values(f.cels)) { had.add(c.px); if (c.px2) had.add(c.px2); }
  let n = 0;
  for (const f of d.frames) if (!theirs.has(f)) for (const c of Object.values(f.cels)) for (const px of [c.px, c.px2]) if (px && !had.has(px)) { had.add(px); n += px.length; }
  return n;
}
/** the state there is as a step, beside the one that comes in its place */
const stepOf = (st: PaintState, what: string, doc: PaintDoc, sel: PaintSel | null): PaintStep => ({ doc: st.doc, what, frame: st.frame, layer: st.layer, sel: st.sel, bytes: apart(st.doc, doc) + (st.sel && st.sel !== sel ? st.sel.on.length : 0) });
/** the steps with one more: as many of the last ones as there is room for */
function steps(had: readonly PaintStep[], s: PaintStep): PaintStep[] {
  const all = [...had.slice(-UNDO + 1), s];
  let n = all.reduce((a, x) => a + x.bytes, 0), from = 0;
  while (n > UNDO_BYTES && from < all.length - 1) n -= all[from++].bytes;
  return from ? all.slice(from) : all;
}
const within = (doc: PaintDoc, frame: number, layer: string): Pick<PaintState, 'frame' | 'layer'> => ({ frame: Math.max(0, Math.min(doc.frames.length - 1, frame)), layer: layerOf(doc, layer) ? layer : doc.layers[doc.layers.length - 1].id });
const clipIn = (doc: PaintDoc, clip: number): number => (clip < doc.clips.length ? clip : -1);

/** The picture changed, as one step that can be undone. `merge`: changes of the same name one shortly after another are one
 *  step (a slider that is moved); `marked`: the frames that are marked after it. */
export function editPaint(what: string, doc: PaintDoc, o: { frame?: number; layer?: string; sel?: PaintSel | null; merge?: string; marked?: readonly [number, number] | null } = {}): void {
  const st = paint(), sel = o.sel === undefined ? st.sel : o.sel;
  // (made of what was only tried: that is a part of the picture from now on)
  if (settle?.tried && doc !== st.doc) settleWith(null);
  if (doc === st.doc && sel === st.sel) { if (o.frame != null || o.layer != null) put(within(doc, o.frame ?? st.frame, o.layer ?? st.layer)); return; }
  const now = Date.now(), goesOn = !!o.merge && merging?.key === o.merge && now - merging.at < MERGE_MS && st.past.length > 0;
  merging = o.merge ? { key: o.merge, at: now } : null;
  const before = st.past[st.past.length - 1], past = goesOn ? steps(st.past.slice(0, -1), { ...before, bytes: apart(before.doc, doc) }) : steps(st.past, stepOf(st, what, doc, sel));
  put({ doc, sel, past, future: [], dirty: doc !== saved && (st.dirty || doc !== st.doc), clip: clipIn(doc, st.clip), marked: o.marked !== undefined ? o.marked : doc.frames.length === st.doc.frames.length ? st.marked : null, ...within(doc, o.frame ?? st.frame, o.layer ?? st.layer) });
  if (doc !== st.doc) keepSoon();
}
/** Something done with the picture as it is when what lies over it is put down: what every command uses. `f` gives the new
 *  picture, and where it is then worked on; null: nothing is to be done. */
export function doPaint(what: string, f: (st: PaintState) => PaintDoc | ({ doc: PaintDoc } & Parameters<typeof editPaint>[2]) | null, o: Parameters<typeof editPaint>[2] = {}): void {
  settlePaint();
  const r = f(paint());
  if (!r) return;
  if ('layers' in r) editPaint(what, r, o); else { const { doc, ...at } = r; editPaint(what, doc, { ...o, ...at }); }
}
/** A change that is seen in the picture while the part beside it sets it (an effect, a movement): each time it is made of the
 *  picture as it was when it began, all of it is one step to undo, and `drop` leaves the picture as it was. It is no part of the
 *  picture, and not kept for the next start, before `keep`; the part that tries it says so to settleWith. */
export interface PaintTrial { base: PaintState; show: (what: string, r: { doc: PaintDoc; frame?: number; layer?: string; sel?: PaintSel | null }) => void; drop: () => void; keep: () => void; /** something is shown that was not there */ made: () => boolean }
export function trialOf(): PaintTrial {
  settlePaint();
  const base = paint();
  let now: PaintDoc | null = null;
  const drop = (): void => {
    if (!now || paint().doc !== now) return;
    now = null; merging = null;
    put({ doc: base.doc, sel: base.sel, frame: base.frame, layer: base.layer, marked: base.marked, clip: base.clip, past: base.past, future: base.future, dirty: base.dirty });
  };
  return {
    base, drop, made: () => !!now && paint().doc === now, keep: () => { if (now && paint().doc === now) keepSoon(); },
    show(what, r) {
      // (something else was done with the picture since: it is let be)
      if (paint().doc !== (now ?? base.doc)) return;
      if (r.doc === base.doc) { drop(); return; }
      now = r.doc; merging = null;
      const sel = r.sel === undefined ? base.sel : r.sel;
      put({ doc: r.doc, sel, past: steps(base.past, stepOf(base, what, r.doc, sel)), future: [], dirty: true, clip: clipIn(r.doc, base.clip), marked: r.doc.frames.length === base.doc.frames.length ? base.marked : null, ...within(r.doc, r.frame ?? base.frame, r.layer ?? base.layer) });
    },
  };
}
/** what is selected, changed: a step of its own */
export const selectPaint = (sel: PaintSel | null, what = sel ? 'Select' : 'Deselect'): void => { editPaint(what, paint().doc, { sel }); };
function step(from: 'past' | 'future'): void {
  const st = paint(), list = st[from], s = list[list.length - 1];
  if (!s) return;
  merging = null;
  // (it is called as its file is, whatever it was called when the step was done)
  const doc = s.doc.name === st.doc.name ? s.doc : { ...s.doc, name: st.doc.name }, other = from === 'past' ? 'future' : 'past';
  put({ doc, sel: s.sel, [from]: list.slice(0, -1), [other]: [...st[other], stepOf(st, s.what, doc, s.sel)], dirty: doc !== saved, clip: clipIn(doc, st.clip), marked: null, ...within(doc, s.frame, s.layer) });
  if (doc !== st.doc) keepSoon();
}
/** (something that is not done yet is left, and that is all it does) */
export const undoPaint = (): void => { if (!unsettlePaint()) step('past'); };
export const redoPaint = (): void => { settlePaint(); step('future'); };

/** another picture in place of the one that is there; `dirty`: it is in no file as it is */
export function openPaintDoc(doc: PaintDoc, o: { file?: string | null; path?: string | null; dirty?: boolean; frame?: number; layer?: string } = {}): void {
  unsettlePaint(); merging = null; picture++; putLive({ over: null, guide: null, floating: false });
  usePaintPlay.setState({ on: false, frame: 0 });
  saved = o.dirty ? null : doc;
  put({ doc, ready: true, file: o.file ?? null, path: o.path ?? null, dirty: !!o.dirty, past: [], future: [], sel: null, marked: null, clip: -1, problem: null, ...within(doc, o.frame ?? 0, o.layer ?? '') });
  keepSoon();
}
/** The picture, as it was when it was written, is in a file; `named`: the same with the name it got by that; `of`: which picture
 *  it was (another one can have taken its place while it was written). */
export function savedPaint(file: string, path: string | null, doc: PaintDoc, named: PaintDoc = doc, of = picture): void {
  if (of !== picture) return;
  const same = paint().doc === doc;
  saved = named; put({ file, path, dirty: !same, ...(same ? { doc: named } : {}) }); keepSoon();
}

export const atFrame = (frame: number): void => { settleFloat(); const st = paint(), f = Math.max(0, Math.min(st.doc.frames.length - 1, frame)); if (f !== st.frame || st.marked) put({ frame: f, marked: null }); };
export const atLayer = (layer: string): void => { settleFloat(); if (layerOf(paint().doc, layer)) put({ layer }); };
export const markFrames = (from: number, to: number): void => { settleFloat(); put({ marked: from === to ? null : [from, to], frame: to }); };
/** the frames that something is done with: those marked, else the one that is shown */
export const framesMarked = (st: PaintState = paint()): [number, number] => (st.marked ? [Math.min(...st.marked), Math.max(...st.marked)] : [st.frame, st.frame]);
/** the frames of the clip that is chosen, or all of them */
export const framesOfClip = (st: PaintState = paint()): [number, number] => { const c = st.doc.clips[st.clip]; return c ? [c.from, c.to] : [0, st.doc.frames.length - 1]; };
/** the frames a stroke is to go into: along them goes only the brush */
export const ontoOf = (st: PaintState = paint()): PaintOnto => (st.onto === 'along' && st.tool !== 'brush' ? 'this' : st.onto);
/** The frames that what is done with the layer goes into: the one that is shown, or all those of the clip. `stroke`: it is a
 *  stroke, which can go along them too. */
export function framesInto(st: PaintState = paint(), stroke = false): number[] {
  const f = shownFrame(), [from, to] = framesOfClip(st), onto = ontoOf(st);
  return layerOf(st.doc, st.layer)?.still || onto === 'this' || (onto === 'along' && !stroke) || st.doc.frames.length < 2 || f < from || f > to ? [f] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
/** a cel as it is seen now: with what is going on */
export const overOf = (frame: number): OverCel | null => live().over?.(frame) ?? null;

// ---- kept ---------------------------------------------------------------------------------------------------------
let keeping = 0, since = 0, writing: Promise<void> = Promise.resolve(), kept: PaintDoc | null = null;
const size = (d: PaintDoc): number => d.frames.length * d.layers.length;
/** a moment after the last change; and now and then while one goes on changing it */
function keepSoon(): void {
  const now = Date.now(), wait = Math.min(5000, 600 + size(paint().doc) * 10);
  since ||= now;
  window.clearTimeout(keeping);
  keeping = window.setTimeout(() => void keepPaintNow(), Math.max(0, Math.min(wait, since + 3 * wait - now)));
}
/** the picture written in the app's own storage, as it is now */
export function keepPaintNow(): Promise<void> {
  window.clearTimeout(keeping);
  since = 0;
  const { ready, doc, file, path, dirty, frame, layer } = whole();
  if (!ready) return writing;
  writing = writing.then(async () => {
    try { await keepPaint({ doc, file, path, dirty, frame, layer }); kept = doc; if (paint().unkept) put({ unkept: null }); } catch (e) { put({ unkept: errorText(e) }); }
  });
  return writing;
}
/** the picture is in no file as it is now, and Mimir does not have it either */
export const paintLost = (): string | null => { const st = { ...whole(), unkept: paint().unkept }; return st.dirty && (st.unkept || kept !== st.doc) ? st.unkept ?? 'its storage does not answer' : null; };
let loading: Promise<void> | null = null;
/** what was open the last time, read once */
export function loadPaint(): Promise<void> {
  return loading ??= (async () => {
    try {
      const { kept: k, problem } = await keptPaint();
      if (paint().ready) return;
      if (k) { saved = k.dirty ? null : k.doc; kept = k.doc; picture++; put({ doc: k.doc, file: k.file, path: k.path, dirty: k.dirty, ready: true, ...within(k.doc, k.frame, k.layer) }); } else { saved = paint().doc; put({ ready: true }); mirrorInMiddle(); }
      if (problem) put({ problem });
    } catch (e) { put({ ready: true, unkept: errorText(e) }); }
  })();
}
if (typeof window !== 'undefined') beforeClosing(async () => { settlePaint(); await keepPaintNow(); });

/** the middle that strokes are mirrored around is the picture's own: what was set for a picture of another size can be outside it */
function mirrorInMiddle(): void { const { doc: { w, h }, sym } = paint(); if (sym.cx !== w / 2 || sym.cy !== h / 2) setPaint({ sym: { ...sym, cx: w / 2, cy: h / 2 } }); }
usePaint.subscribe((s, was) => { if (s.doc !== was.doc && (s.doc.w !== was.doc.w || s.doc.h !== was.doc.h)) mirrorInMiddle(); });

/** whether the picture has a border that is seen and drawn on */
export const hasPaintBorder = (d: PaintDoc): boolean => (d.mat ? d.mat.whole : paintKind(d) !== 'sprites' && d.w === 320 && d.h === 200 && !d.sheet);
