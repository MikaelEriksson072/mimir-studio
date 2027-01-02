/* =====================================================================
 * paint_edit (spec 13.11): all an AI client changes in a picture of Paint's beside what it draws: the picture's colours, mode and
 * size, its palette, its layers and frames, the clips, effects and movements, the help with too many colours, and brushes of its
 * own.
 *
 * As in paint_draw the steps of a call are one change, each works on what the one before it left, and nothing is made when one of
 * them cannot be. Layers and frames are numbered as they are when a step is reached: a layer that a step before it put in is
 * counted.
 * ===================================================================== */
import { args, count, Refused } from './mcp-base';
import { mcpNothing, pntBreath, pntChanged, pntProblems, pntSelOf, pntShut, pntTroubles, pntWithin, type McpPaintEnv, type McpPaintPlan, type McpPaintState } from './mcp-paint-draw';
import { MCP_PAINT_LIMITS as MAX, pntArea, PntArgs, pntColour, pntColours, pntFrameWord, pntLayerNo, pntNum, pntSaid, pntTaken } from './mcp-paint-form';
import { trkLine } from './mcp-tracker-form';
import { CHAR_COLS, CHAR_ROWS } from './c64/picture-chars';
import { CONV_DITHERS, CONV_FORMATS, convColors, convFormatName, convFormatsOf, type Colors16, type ConvDither, type ConvFormat } from './c64/picture-convert';
import { MAT_LINE, matMaxCols, matMaxRows } from './c64/picture-sprites';
import { PAINT_ADJUST, type PaintAdjust } from './paint/adjust';
import { hiddenInBorder, putRight, sharedTried } from './paint/aids';
import { EASES, effectFrames, PAINT_EFFECTS, tweenPiece, tweenSprites, type PaintEffect } from './paint/anim';
import { BRUSH_STEPS } from './paint/brush';
import { compile } from './paint/compile';
import {
  addFrame, addLayer, backAt, blackOnly, celOf, changeMode, copyLayer, layerGrid, layerOf, lineBacks, matRoomFor, mergeDown, mergeProblem, moveFrames, moveLayer, OVER_ROWS_MAX, PAINT_FRAMES_MAX, PAINT_LAYERS_MAX, PAINT_MODE_LIST, PAINT_MODES, PAINT_NAME_MAX, PAINT_TICKS_MAX,
  paintField, paintKind, removeFrames, removeLayer, reshapeMat, resizePaint, reverseFrames, setBack, setLayer, setTicks, withCel, withCels, type ClipWay, type PaintDoc, type PaintLayer, type PaintMode, type PaintSprites,
} from './paint/doc';
import { hexColour, PAINT_PALETTES, paletteId, PALETTE_TONE, tonedPalette, type PaletteTone } from './paint/palette';
import { liftPiece, rectSel, type PaintSel } from './paint/select';
import { brushOf, newBrushId } from './paint/tools';

/** the picture as the steps before have left it, and what is said of them */
class Edit {
  readonly lines: string[] = []; readonly notes: string[] = []; readonly brushes: McpPaintPlan['brushes'] = []; readonly palettes: McpPaintPlan['palettes'] = [];
  name = '';
  constructor(public doc: PaintDoc, public frame: number, public layer: string, public clip: number, readonly sel: PaintSel | null, readonly env: McpPaintEnv) {}
  done(what: string, doc: PaintDoc = this.doc): void { this.doc = doc; this.lines.push(`${this.name}: ${what}`); }
  note(what: string): void { this.notes.push(what); }
  /** the layer a step is about: the one it names, or the one that is chosen */
  of(a: PntArgs, shut = true): PaintLayer | null {
    const l = a.has('layer') ? a.layer('layer', this.doc) : layerOf(this.doc, this.layer) ?? this.doc.layers[this.doc.layers.length - 1], why = l && shut ? pntShut(l) : null;
    if (!why) return l;
    a.wrong('layer')(why);
    return null;
  }
  /** frames that follow each other: those it names, or `or` */
  run(a: PntArgs, or: [number, number]): [number, number] | null { return a.has('frames') ? a.run('frames', this.doc) : or; }
  all(): [number, number] { return [0, this.doc.frames.length - 1]; }
}
interface Change { what: string; takes: readonly string[]; make(a: PntArgs, e: Edit): void | Promise<void> }
const WAYS: readonly ClipWay[] = ['loop', 'pingpong', 'back', 'once'], DIRS = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] } as const, DOTS = CONV_DITHERS.map(d => d.value).filter(d => !['none', 'floyd', 'atkinson', 'jarvis', 'stucki', 'sierra'].includes(d));
const words = (o: Record<string, unknown>): string => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k} ${String(v)}`).join(', ');
const runWord = (r: readonly [number, number]): string => pntFrameWord(Array.from({ length: r[1] - r[0] + 1 }, (_, i) => r[0] + i));
/** the formats a mode has, for the one who is to choose */
export const pntFormats = (m: PaintMode): string => (PAINT_MODES[m].kind === 'picture' ? convFormatsOf(m as never) : []).map(f => `${f} (${convFormatName(f)}${CONV_FORMATS[f].black ? ', its background is always black' : ''})`).join(', ');
/** the places sprites can lie at, as the window has them */
const PLACE = { x: [-512, 344], y: [-512, 232] } as const;
const shapeOf = (s: PaintSprites): string => `${s.mc ? 'multicolour' : 'hires'} sprites ${s.cols} × ${s.rows}${s.wide ? ', twice as wide' : ''}${s.tall ? ', twice as high' : ''}${s.behind ? ', behind the picture' : ''}`;
/** sprites' shape and place, as a step says it */
function spritesOf(a: PntArgs, was?: PaintSprites): Partial<PaintSprites> | null {
  const out: Partial<PaintSprites> = {}, set = <K extends keyof PaintSprites>(k: K, v: PaintSprites[K] | null): boolean => { if (v == null) return false; out[k] = v; return true; };
  let ok = true;
  if (a.has('x')) ok = set('x', a.whole('x', ...PLACE.x)) && ok;
  if (a.has('y')) ok = set('y', a.whole('y', ...PLACE.y)) && ok;
  if (a.has('cols')) ok = set('cols', a.whole('cols', 1, MAT_LINE)) && ok;
  if (a.has('rows')) ok = set('rows', a.whole('rows', 1, OVER_ROWS_MAX)) && ok;
  for (const k of ['wide', 'tall', 'behind'] as const) if (a.has(k)) out[k] = a.yes(k, was?.[k]);
  return ok ? out : null;
}
/** the two colours a layer of sprites has of its own (or two for each of its rows), or 'shared': those that all sprites have */
function pairsFor(a: PntArgs, rows: number, mc: boolean): number[] | 'shared' | null {
  if (a.v.colors === 'shared' || a.v.colors === 'none') return 'shared';
  const c = a.colours('colors', 2, rows * 2);
  if (!c) return null;
  if (c.length !== 2 && c.length !== rows * 2) { a.wrong('colors')(`two for all of them, or two for each of the ${rows} rows`); return null; }
  if (!mc) { a.wrong('colors')('hires sprites share none: each has its own colour, the one that is drawn in it'); return null; }
  return Array.from({ length: rows * 2 }, (_, i) => c[i] ?? c[i & 1]);
}
const freeLayer = (e: Edit, name: string, but?: PaintLayer): string | null => (e.doc.layers.some(l => l !== but && l.name.toLowerCase() === name.toLowerCase()) ? `there is a layer called "${name}" already` : null);

/** What can be changed: each with what it is and what it takes. */
export const PNT_EDITS: Record<string, Change> = {
  picture: {
    what: 'the picture\'s name, its background ($d021; lines "y,h" for some lines alone, in a format that has one for each) and border ($d020), the colours characters share ($d022-) or sprites share ($d025, $d026), and whether the border is opened for sprites', takes: ['name', 'background', 'lines', 'border', 'shared', 'sprite_colors', 'open_border'],
    make(a, e) {
      const said: string[] = [], d0 = e.doc, info = PAINT_MODES[d0.mode];
      let d = d0, ok = true;
      if (a.has('name')) { const n = a.text('name', PAINT_NAME_MAX); if (n) { d = { ...d, name: n }; said.push(`called "${n}"`); } else ok = false; }
      if (a.has('background')) {
        const c = a.colour('background', false), at = a.has('lines') ? a.points('lines', 1, 1) : null;
        if (c == null || (a.has('lines') && !at)) ok = false;
        else if (blackOnly(d) && c) { a.wrong('background')(`${convFormatName(d.format!)} keeps none, and it is black then: step mode, format "${convFormatsOf(d.mode as never).find(k => !CONV_FORMATS[k].black) ?? ''}" has one`); ok = false; }
        else if (at && !lineBacks(d)) { a.wrong('lines')(`only ${convFormatName('bml')} and ${convFormatName('gun')} have a background for each line`); ok = false; }
        else if (at && (at[0][0] < 0 || at[0][0] > 199 || at[0][1] < 1)) { a.wrong('lines')('from which line (0 to 199), and how many, as "40,20"'); ok = false; }
        else { d = setBack(d, c, at ? { y: Math.round(at[0][0]), h: Math.round(at[0][1]) } : null); said.push(`background ${pntColour(c)}${at ? ` on ${at[0][1]} lines from ${at[0][0]}` : ''}`); }
      } else if (a.has('lines')) { a.wrong('lines')('they are for background'); ok = false; }
      if (a.has('border')) { const c = a.colour('border', false); if (c == null) ok = false; else if (!paintField(d).border) { a.wrong('border')('this picture has none around it'); ok = false; } else { d = { ...d, border: c }; said.push(`border ${pntColour(c)}`); } }
      if (a.has('shared')) {
        const n = info.char === 'multi' ? 2 : info.char === 'ecm' ? 3 : 0;
        if (!n) { a.wrong('shared')(`${info.label} has no colours that characters share (sprites' are sprite_colors)`); ok = false; }
        else { const c = a.colours('shared', n, n); if (c) { d = { ...d, ext: [c[0], c[1], c[2] ?? d.ext[2]] }; said.push(`characters share ${pntColours(c)}`); } else ok = false; }
      }
      if (a.has('sprite_colors')) {
        const rows = d.mat?.rows ?? 1, c = a.colours('sprite_colors', 2, Math.max(2, rows * 2));
        if (!c) ok = false;
        else if (c.length !== 2 && c.length !== rows * 2) { a.wrong('sprite_colors')(`two for all of them${rows > 1 ? `, or two for each of the ${rows} rows` : ''}`); ok = false; }
        else { d = { ...d, mc: c }; said.push(`sprites share ${pntColours(c)}`); }
      }
      if (a.has('open_border')) {
        const o = a.one('open_border', ['none', 'sides', 'ends', 'all'] as const);
        if (!o) ok = false;
        else if (d.mat || !paintField(d).border) { a.wrong('open_border')(d.mat?.whole ? 'sprites over the whole screen open it by themselves' : 'this picture has no border'); ok = false; }
        else { d = { ...d, side: o === 'sides' || o === 'all', ends: o === 'ends' || o === 'all' }; said.push(o === 'none' ? 'the border closed' : `the border opened ${o === 'sides' ? 'at the sides' : o === 'ends' ? 'above and below' : 'all around'} for sprites`); }
      }
      if (!ok) return;
      if (!said.length) { a.wrong('picture')('what of it? name, background, border, shared, sprite_colors or open_border'); return; }
      e.done(said.join(', '), d);
    },
  },
  mode: {
    what: `the picture in another mode (${PAINT_MODE_LIST.filter(m => m !== 'sprites').join(', ')}) or another format of it`, takes: ['mode', 'format'],
    make(a, e) {
      const d = e.doc;
      if (d.mode === 'sprites') { a.wrong('mode')('a picture of sprites is always one'); return; }
      const m = a.one('mode', PAINT_MODE_LIST.filter(x => x !== 'sprites'), d.mode);
      if (!m) return;
      const info = PAINT_MODES[m], formats = info.kind === 'picture' ? convFormatsOf(m as never) : [];
      if (info.kind === 'picture' && (d.w !== 320 || d.h !== 200 || d.sheet)) { a.wrong('mode')(`${info.label} is a whole screen, and this is ${d.sheet ? 'a charset' : `${d.w / 8} × ${d.h / 8} characters`}`); return; }
      let f: ConvFormat | null = null;
      if (a.has('format')) { if (!formats.length) { a.wrong('format')(`${info.label} has one way to be saved only`); return; } f = a.one('format', formats as ConvFormat[]); if (!f) return; }
      const next = changeMode(d, m, f);
      if (next.w !== d.w || next.h !== d.h) e.note(`the charset has ${(next.w / 8) * (next.h / 8)} characters in ${info.label}`);
      if (d.sheet !== next.sheet || (blackOnly(next) && d.bg)) e.note('the format keeps no background: what was seen of it is drawn in the picture');
      e.done(`${info.label}${next.format ? `, ${convFormatName(next.format)}` : ''}`, next);
    },
  },
  size: {
    what: 'a screen of characters or a picture of sprites with more or fewer of them (cols, rows), sprites twice as wide or high (wide, tall)', takes: ['cols', 'rows', 'wide', 'tall'],
    make(a, e) {
      const d = e.doc, kind = paintKind(d);
      if (kind === 'picture' || d.sheet) { a.wrong('size')(d.sheet ? 'a charset has as many characters as its mode' : 'a bitmap is 320 × 200: sprites over it are a layer (add_layer)'); return; }
      if (kind === 'chars') {
        if (a.has('wide') || a.has('tall')) { a.wrong('wide, tall')('they are sprites\''); return; }
        const c = a.whole('cols', 1, CHAR_COLS, d.w / 8), r = a.whole('rows', 1, CHAR_ROWS, d.h / 8);
        if (c != null && r != null) e.done(`${c} × ${r} characters`, resizePaint(d, c, r));
        return;
      }
      const m = d.mat!, wide = a.yes('wide', m.wide), tall = a.yes('tall', m.tall);
      if (m.whole) { if (a.has('cols') || a.has('rows') || a.has('wide')) { a.wrong('size')('sprites over the whole screen are as many as it takes: only tall can be changed'); return; } e.done(words({ tall }), reshapeMat(d, { ...m, tall, rows: tall ? Math.ceil(m.rows / (m.tall ? 1 : 2)) : m.rows * (m.tall ? 2 : 1) })); return; }
      const maxC = matMaxCols(wide, d.layers.length), c = a.whole('cols', 1, maxC, Math.min(m.cols, maxC)), r = a.whole('rows', 1, matMaxRows(tall), Math.min(m.rows, matMaxRows(tall)));
      if (c != null && r != null) e.done(`${c} × ${r} sprites${wide ? ', twice as wide' : ''}${tall ? ', twice as high' : ''}`, reshapeMat(d, { ...m, cols: c, rows: r, wide, tall }));
    },
  },
  palette: {
    what: 'the sixteen colours the picture is shown in: one by its name, or a new one of rgb ("#000000 #ffffff …", or some of them as "6=#3540a0") and of brightness, contrast, saturation, gamma, hue, warmth (-1 to 1); with a name it is kept among the user\'s own', takes: ['name', 'rgb', 'brightness', 'contrast', 'saturation', 'gamma', 'hue', 'warmth'],
    make(a, e) {
      const own = [...e.env.palettes, ...e.palettes], name = a.has('name') ? a.text('name', 50) : null, tones = (Object.keys(PALETTE_TONE) as (keyof PaletteTone)[]).filter(k => a.has(k)), made = a.has('rgb') || tones.length > 0;
      if (a.has('name') && !name) return;
      const is = (n: string) => n.toLowerCase() === name?.toLowerCase(), mine = own.find(p => is(p.name)), built = PAINT_PALETTES.find(p => is(p.name) || is(p.id));
      if (!made) {
        if (!name) { a.wrong('palette')('which? name, or rgb and the tones of a new one'); return; }
        if (!mine && !built) { a.wrong('name')(`there is no palette ${pntSaid(name)}: ${[...PAINT_PALETTES.map(p => p.name), ...own.map(p => p.name)].join(', ')}`); return; }
        e.done(mine?.name ?? built!.name, { ...e.doc, palette: mine ? paletteId(mine) : built!.id, paletteName: mine?.name ?? '' });
        return;
      }
      if (mine || built) { a.wrong('name')(`there is a palette called "${mine?.name ?? built!.name}" already: another name for the new one`); return; }
      let rgb: Colors16 = convColors(e.doc.palette).map(c => [...c]) as unknown as Colors16;
      if (a.has('rgb')) {
        const list = (Array.isArray(a.v.rgb) ? a.v.rgb.map(String) : String(a.v.rgb).split(/[\s,;]+/)).filter(Boolean), pairs = list.some(t => t.includes('='));
        if (!pairs && list.length !== 16) { a.wrong('rgb')(`sixteen colours, as "#000000 #ffffff …", or some of them as "6=#3540a0": there are ${list.length}`); return; }
        for (const [i, t] of list.entries()) {
          const m = /^(?:(\d{1,2})=)?(#?[0-9a-f]{6})$/i.exec(t), at = m ? (m[1] == null ? (pairs ? -1 : i) : Number(m[1])) : -1, c = m && hexColour(m[2]);
          if (!c || at < 0 || at > 15) { a.wrong('rgb')(`${pntSaid(t)}: ${pairs ? '"6=#3540a0", a colour\'s number and what it is' : '"#3540a0"'}`); return; }
          rgb = rgb.map((v, k) => (k === at ? c : v)) as unknown as Colors16;
        }
      }
      if (tones.length) { const t = { ...PALETTE_TONE }; for (const k of tones) { const v = a.num(k, k === 'hue' ? -0.5 : -1, k === 'hue' ? 0.5 : 1); if (v == null) return; t[k] = v; } rgb = tonedPalette(rgb, t); }
      const p = { name: name ?? '', rgb };
      if (name) e.palettes.push(p);
      e.done(`${name ? `a new one, "${name}", kept among the user's own` : 'colours of its own'}${tones.length ? ` (${words(Object.fromEntries(tones.map(k => [k, a.v[k]])))})` : ''}`, { ...e.doc, palette: paletteId(p), paletteName: p.name });
    },
  },
  add_layer: {
    what: 'a new layer, in front of over (without it: of the one that is chosen): kind "drawing", or "hires" or "multicolor" for sprites, cols × rows of them from x,y of the screen on, with two colors of their own or those all sprites share', takes: ['kind', 'name', 'over', 'x', 'y', 'cols', 'rows', 'wide', 'tall', 'behind', 'colors', 'still'],
    make(a, e) {
      const d = e.doc, kind = a.one('kind', ['drawing', 'hires', 'multicolor'] as const, d.mat ? 'multicolor' : 'drawing'), name = a.has('name') ? a.text('name', PAINT_NAME_MAX) : undefined, over = a.has('over') ? a.layer('over', d) : layerOf(d, e.layer), s = spritesOf(a), odd = [...Object.keys(s ?? {}), ...(a.has('colors') ? ['colors'] : [])].join(', ');
      if (!kind || name === null || (a.has('over') && !over) || !s) return;
      const taken = name && freeLayer(e, name);
      if (taken) { a.wrong('name')(taken); return; }
      if (d.layers.length >= PAINT_LAYERS_MAX) { a.wrong('add_layer')(`a picture has ${PAINT_LAYERS_MAX} layers at most`); return; }
      if (d.mat) {
        if (kind === 'drawing') { a.wrong('kind')('a picture of sprites has nothing but sprites: hires or multicolor'); return; }
        if (odd) { a.wrong(odd)('the layers of a picture of sprites lie on each other, all alike: step size changes them, and sprite_colors of picture their colours'); return; }
        if (matRoomFor(d) < 1) { a.wrong('add_layer')('the VIC shows eight sprites on a line, and these layers use them all: fewer columns or fewer layers make room'); return; }
      } else if (kind !== 'drawing') {
        if (!paintField(d).border) { a.wrong('kind')('sprites lie over a whole screen, and this is none'); return; }
      } else if (odd) { a.wrong(odd)('they are for sprites: kind "hires" or "multicolor"'); return; }
      const pairs = a.has('colors') ? pairsFor(a, s.rows ?? 1, kind === 'multicolor') : 'shared';
      if (!pairs) return;
      const r = addLayer(d, { over: over?.id, ...(name ? { name } : {}), ...(kind === 'drawing' ? {} : { sprites: { x: 148, y: 90, ...s, mc: kind === 'multicolor', ...(pairs === 'shared' ? {} : { pairs }) } }) }), l = layerOf(r.doc, r.id)!;
      e.layer = r.id;
      e.done(`"${l.name}"${l.sprites ? `, ${shapeOf(l.sprites)} at ${l.sprites.x},${l.sprites.y}${l.sprites.pairs ? `, colours ${pntColours(l.sprites.pairs.slice(0, 2))} of its own` : ''}` : ''}`, a.yes('still') ? setLayer(r.doc, r.id, { still: true }, e.frame) : r.doc);
      if (l.sprites && !d.mat && !(d.side && d.ends)) { const g = layerGrid(r.doc, l), off = g.x < 0 || g.x + g.w * g.pw > 320, up = g.y < 0 || g.y + g.h * g.ph > 200; if ((off && !d.side) || (up && !d.ends)) e.note(`"${l.name}" reaches into the border, which is closed: what is there is seen when it is opened (picture: open_border)`); }
    },
  },
  layer: {
    what: 'a layer\'s name, whether it is visible, locked or the same in every frame (still), and of sprites their place x,y (with frames: in those alone), cols, rows, multicolor, wide, tall, behind, and two colors of their own in place of those all sprites share ("shared": not)', takes: ['layer', 'name', 'visible', 'locked', 'still', 'x', 'y', 'frames', 'cols', 'rows', 'multicolor', 'wide', 'tall', 'behind', 'colors'],
    make(a, e) {
      const l = e.of(a, false), d = e.doc;
      if (!l) return;
      const open = a.has('visible') || a.has('locked') || a.has('name'), shut = l.locked && !(a.has('locked') && !a.yes('locked')), deep = ['still', 'x', 'y', 'cols', 'rows', 'multicolor', 'wide', 'tall', 'behind', 'colors'].some(k => a.has(k));
      if (shut && deep) { a.wrong('layer')(pntShut(l)!); return; }
      const p: Parameters<typeof setLayer>[2] = {}, said: string[] = [], name = a.has('name') ? a.text('name', PAINT_NAME_MAX) : undefined;
      if (name === null) return;
      if (name) { const taken = freeLayer(e, name, l); if (taken) { a.wrong('name')(taken); return; } p.name = name; said.push(`now called "${name}"`); }
      for (const k of ['visible', 'locked', 'still'] as const) if (a.has(k)) { p[k] = a.yes(k); said.push(k === 'visible' ? (p[k] ? 'shown' : 'hidden') : k === 'locked' ? (p[k] ? 'locked' : 'unlocked') : p[k] ? 'the same in every frame' : 'its own in each frame'); }
      const s = spritesOf(a, l.sprites), own = ['x', 'y', 'cols', 'rows', 'multicolor', 'wide', 'tall', 'behind', 'colors', 'frames'].filter(k => a.has(k));
      if (!s) return;
      if (own.length && !l.sprites) { a.wrong(own.join(', '))(`"${l.name}" is drawn in, and has no sprites`); return; }
      if (d.mat && own.some(k => k !== 'multicolor')) { a.wrong(own.filter(k => k !== 'multicolor').join(', '))('the sprites of this picture lie on each other, all alike: step size changes them, and sprite_colors of picture their colours'); return; }
      let next = d;
      const frames = a.has('frames') ? a.frames('frames', d) : null, { x, y, ...rest } = s, shape: Partial<PaintSprites> = { ...rest };
      if (a.has('frames') && !frames) return;
      if (frames && x == null && y == null) { a.wrong('frames')('they are for x and y'); return; }
      if (a.has('multicolor')) shape.mc = a.yes('multicolor');
      if (a.has('colors')) {
        const pairs = pairsFor(a, shape.rows ?? l.sprites!.rows, shape.mc ?? l.sprites!.mc);
        if (!pairs) return;
        shape.pairs = pairs === 'shared' ? undefined : pairs;
        said.push(shape.pairs ? `colours ${pntColours(shape.pairs.slice(0, 2))} of its own` : 'the colours that all sprites share');
      }
      if (Object.keys(shape).some(k => k !== 'pairs')) said.push(shapeOf({ ...l.sprites!, ...shape }));
      if (!frames && (x != null || y != null)) { if (x != null) shape.x = x; if (y != null) shape.y = y; }
      next = setLayer(next, l.id, { ...p, ...(Object.keys(shape).length ? { sprites: shape } : {}) }, e.frame);
      if (x != null || y != null) {
        if (frames) next = withCels(next, l.id, frames.map(f => { const c = celOf(next, f, layerOf(next, l.id)!); return [f, { ...c, x: x ?? c.x ?? l.sprites!.x, y: y ?? c.y ?? l.sprites!.y }] as const; }));
        // (a place for all of them is what every frame has, those with one of their own too)
        else next = { ...next, frames: next.frames.map((f) => { const c = f.cels[l.id]; if (!c || (c.x == null && c.y == null)) return f; const { x: cx, y: cy, ...pix } = c, left = { ...(x == null && cx != null ? { x: cx } : {}), ...(y == null && cy != null ? { y: cy } : {}) }; return { ...f, cels: { ...f.cels, [l.id]: { ...pix, ...left } } }; }) };
        said.push(`${x == null ? `y ${y}` : y == null ? `x ${x}` : `at ${x},${y}`}${frames ? ` in ${pntFrameWord(frames)}` : ''}`);
      }
      if (!said.length && !open) { a.wrong('layer')('what of it? name, visible, locked, still, or for sprites x, y, cols, rows …'); return; }
      e.done(`"${l.name}" ${said.join(', ')}`, next);
      const c = compile(next, Math.min(e.frame, next.frames.length - 1)), hid = hiddenInBorder(next, c);
      if (l.sprites && hid.n) e.note(`${count(hid.n, 'sprite')} in the border, which is closed: picture, open_border "${hid.side && hid.ends ? 'all' : hid.side ? 'sides' : 'ends'}" shows ${hid.n === 1 ? 'it' : 'them'}`);
    },
  },
  move_layer: {
    what: 'a layer to another place among the others: to is the number it gets, 1 in front', takes: ['layer', 'to'],
    make(a, e) {
      const l = e.of(a, false), n = e.doc.layers.length, to = a.whole('to', 1, n);
      if (!l || to == null) return;
      const next = moveLayer(e.doc, l.id, n - to), now = pntLayerNo(next, layerOf(next, l.id)!);
      if (now !== to) e.note(`"${l.name}" is number ${now}: ${e.doc.mat ? 'hires sprites lie in front of multicolour ones' : 'sprites lie in front of what is drawn'}`);
      e.done(`"${l.name}" is number ${now}`, next);
    },
  },
  copy_layer: {
    what: 'a layer once more, in front of itself', takes: ['layer', 'name'],
    make(a, e) {
      const l = e.of(a, false), name = a.has('name') ? a.text('name', PAINT_NAME_MAX) : undefined;
      if (!l || name === null) return;
      if (e.doc.layers.length >= PAINT_LAYERS_MAX || (e.doc.mat && matRoomFor(e.doc) < 1)) { a.wrong('copy_layer')(e.doc.mat ? 'the VIC shows eight sprites on a line, and these layers use them all' : `a picture has ${PAINT_LAYERS_MAX} layers at most`); return; }
      const taken = name && freeLayer(e, name);
      if (taken) { a.wrong('name')(taken); return; }
      const r = copyLayer(e.doc, l.id);
      e.layer = r.id;
      e.done(`"${l.name}" as "${name ?? layerOf(r.doc, r.id)!.name}"`, name ? setLayer(r.doc, r.id, { name }) : r.doc);
    },
  },
  delete_layer: {
    what: 'a layer taken away, with what is drawn in it', takes: ['layer'],
    make(a, e) {
      if (!a.has('layer')) { a.wrong('layer')('which one?'); return; }
      const l = e.of(a, false), i = l ? e.doc.layers.indexOf(l) : -1;
      if (!l) return;
      if (l.locked) { a.wrong('layer')(pntShut(l)!); return; }
      if (e.doc.layers.length < 2) { a.wrong('layer')('it is the only one: a picture has a layer at least (paint_draw: clear empties it)'); return; }
      const next = removeLayer(e.doc, l.id);
      if (e.layer === l.id) e.layer = next.layers[Math.max(0, i - 1)].id;
      e.done(`"${l.name}"`, next);
    },
  },
  merge_down: {
    what: 'a layer put into the one behind it, in every frame', takes: ['layer'],
    make(a, e) {
      const l = e.of(a, false), why = l && mergeProblem(e.doc, l.id);
      if (!l) return;
      if (why) { a.wrong('layer')(`it cannot be merged: ${why}`); return; }
      const r = mergeDown(e.doc, l.id);
      e.layer = r.id;
      if (r.lost) e.note(`${count(r.lost, 'pixel')} of "${l.name}" lay outside the picture, which has no room for ${r.lost === 1 ? 'it' : 'them'}`);
      e.done(`"${l.name}" into "${layerOf(r.doc, r.id)!.name}"`, r.doc);
    },
  },
  add_frames: {
    what: 'count new frames, the first of them number at (without it: after the one that is shown): copies of copy_of (without it: of the frame before them) or empty, each shown for time fiftieths of a second; clip makes a clip of them', takes: ['at', 'count', 'copy_of', 'empty', 'time', 'clip', 'way'],
    make(a, e) {
      const d = e.doc, n = d.frames.length, more = a.whole('count', 1, PAINT_FRAMES_MAX, 1), at = a.whole('at', 1, n + 1, Math.min(n, e.frame + 1) + 1), empty = a.yes('empty'), of = a.has('copy_of') ? a.frames('copy_of', d) : [Math.max(0, (at ?? 1) - 2)], time = a.has('time') ? a.whole('time', 1, PAINT_TICKS_MAX) : undefined, clip = a.has('clip') ? a.text('clip', PAINT_NAME_MAX) : undefined, way = a.one('way', WAYS, 'loop');
      if (more == null || at == null || !of || time === null || clip === null || !way) return;
      if (of.length !== 1) { a.wrong('copy_of')('one frame'); return; }
      if (empty && a.has('copy_of')) { a.wrong('empty')('a frame is a copy or empty, not both'); return; }
      if (n + more > PAINT_FRAMES_MAX) { a.wrong('count')(`there would be ${n + more} frames, and ${PAINT_FRAMES_MAX} is the most`); return; }
      if (clip && d.clips.some(c => c.name.toLowerCase() === clip.toLowerCase())) { a.wrong('clip')(`there is a clip called "${clip}" already`); return; }
      let next = addFrame(d, at - 1, empty ? null : of[0], more);
      if (time) next = setTicks(next, at - 1, at + more - 2, time);
      if (clip) { next = { ...next, clips: [...next.clips, { name: clip, from: at - 1, to: at + more - 2, way }] }; e.clip = next.clips.length - 1; }
      e.frame = at - 1;
      e.done(`${runWord([at - 1, at + more - 2])}, ${empty ? 'empty' : `as frame ${of[0] + 1} was`}${clip ? `, the clip "${clip}"` : ''}`, next);
    },
  },
  delete_frames: {
    what: 'frames taken away', takes: ['frames'],
    make(a, e) {
      if (!a.has('frames')) { a.wrong('frames')('which ones?'); return; }
      const f = a.frames('frames', e.doc);
      if (!f) return;
      if (f.length >= e.doc.frames.length) { a.wrong('frames')('they are all there are: a picture has one at least'); return; }
      let d = e.doc;
      for (const k of [...f].sort((p, q) => q - p)) d = removeFrames(d, k, k);
      if (d.clips.length < e.doc.clips.length) { e.note(`${count(e.doc.clips.length - d.clips.length, 'clip')} had no frames left and ${e.doc.clips.length - d.clips.length === 1 ? 'is' : 'are'} gone`); e.clip = -1; }
      e.frame = Math.min(d.frames.length - 1, Math.max(0, e.frame - f.filter(k => k < e.frame).length));
      e.done(pntFrameWord(f), d);
    },
  },
  move_frames: {
    what: 'frames that follow each other moved: to is the number the first of them gets', takes: ['frames', 'to'],
    make(a, e) {
      if (!a.has('frames')) { a.wrong('frames')('which ones?'); return; }
      const r = a.run('frames', e.doc), n = r ? r[1] - r[0] + 1 : 1, to = a.whole('to', 1, e.doc.frames.length - n + 1);
      if (!r || to == null) return;
      e.frame = to - 1;
      e.done(`${runWord(r)} to number ${to}`, moveFrames(e.doc, r[0], r[1], to - 1 <= r[0] ? to - 1 : to - 1 + n));
    },
  },
  reverse_frames: { what: 'frames that follow each other in the other order', takes: ['frames'], make(a, e) { const r = e.run(a, e.all()); if (!r) return; if (r[0] === r[1]) { a.wrong('frames')('one frame has no other order'); return; } e.done(runWord(r), reverseFrames(e.doc, r[0], r[1])); } },
  time: {
    what: 'how long frames (without it: all) are shown each, in fiftieths of a second: 5 is ten a second', takes: ['frames', 'time'],
    make(a, e) { const f = a.has('frames') ? a.frames('frames', e.doc) : e.doc.frames.map((_, i) => i), t = a.whole('time', 1, PAINT_TICKS_MAX); if (f && t != null) e.done(`${t}/50 s each, ${pntFrameWord(f)}`, f.reduce((d, k) => setTicks(d, k, k, t), e.doc)); },
  },
  clip: {
    what: 'frames that belong together by a name: a new clip, or one that is there with other frames, another way (loop, pingpong, back, once) or another name (rename)', takes: ['name', 'frames', 'way', 'rename'],
    make(a, e) {
      const d = e.doc, name = a.text('name', PAINT_NAME_MAX);
      if (!name) return;
      const i = d.clips.findIndex(c => c.name.toLowerCase() === name.toLowerCase()), was = d.clips[i], r = a.has('frames') ? a.run('frames', d) : was ? [was.from, was.to] as [number, number] : null, way = a.one('way', WAYS, was?.way ?? 'loop'), to = a.has('rename') ? a.text('rename', PAINT_NAME_MAX) : was?.name ?? name;
      if (!was && !a.has('frames')) { a.wrong('frames')(`there is no clip called "${name}": which frames has a new one?`); return; }
      if (!r || !way || !to) return;
      if (d.clips.some((c, k) => k !== i && c.name.toLowerCase() === to.toLowerCase())) { a.wrong('rename')(`there is a clip called "${to}" already`); return; }
      const c = { name: to, from: r[0], to: r[1], way };
      e.clip = was ? i : d.clips.length;
      e.done(`"${to}", ${runWord(r)}, ${way}`, { ...d, clips: was ? d.clips.map((x, k) => (k === i ? c : x)) : [...d.clips, c] });
    },
  },
  delete_clip: { what: 'a clip taken away: its frames stay', takes: ['name'], make(a, e) { const n = a.text('name', PAINT_NAME_MAX); if (!n) return; const i = e.doc.clips.findIndex(c => c.name.toLowerCase() === n.toLowerCase()); if (i < 0) { a.wrong('name')(`there is no clip called "${n}"${e.doc.clips.length ? `: ${e.doc.clips.map(c => `"${c.name}"`).join(', ')}` : ''}`); return; } e.clip = -1; e.done(`"${e.doc.clips[i].name}"`, { ...e.doc, clips: e.doc.clips.filter((_, k) => k !== i) }); } },
  effect: {
    what: 'what a layer has in frames that follow each other changed from frame to frame: cycle and flash (colors), fadein, fadeout, dissolvein, dissolveout, wipe and roll (way), wave, ripple, bob, shake, turn, grow (amount); the frames have to be there first (add_frames)', takes: ['effect', 'layer', 'frames', 'within', 'amount', 'way', 'rounds', 'colors', 'ease'],
    make(a, e) {
      const l = e.of(a), r = e.run(a, e.all()), fx = a.one('effect', PAINT_EFFECTS.map(x => x.value)), within = pntWithin(a, e.sel);
      if (!l || !r || !fx || within === 'wrong') return;
      const info = PAINT_EFFECTS.find(x => x.value === fx)!, can: Record<string, boolean> = { amount: !!info.amount, way: !!info.way, rounds: !!info.rounds, colors: !!info.colours, ease: !!info.ease }, odd = Object.keys(can).filter(k => a.has(k) && !can[k]);
      if (odd.length) { a.wrong(odd.join(', '))(`${fx} has none`); return; }
      if (r[0] === r[1]) { a.wrong('frames')('it goes over two frames at least: add_frames makes more'); return; }
      const amount = info.amount ? a.num('amount', info.amount.min, info.amount.max, info.amount.start) : 0, way = a.one('way', Object.keys(DIRS) as (keyof typeof DIRS)[], 'right'), rounds = a.whole('rounds', 1, 50, 1), ease = a.one('ease', EASES.map(x => x.value), 'even'), colors = info.colours ? (a.has('colors') || fx === 'cycle' ? a.colours('colors', fx === 'cycle' ? 2 : 1, 16) : [1]) : [];
      if (amount == null || !way || rounds == null || !ease || !colors) return;
      e.done(`${info.label.toLowerCase()} over ${runWord(r)} in "${l.name}"`, effectFrames(e.doc, l.id, r[0], r[1], fx as PaintEffect, { amount, dx: DIRS[way][0], dy: DIRS[way][1], rounds, colours: colors, ease }, pntSelOf(e.doc, l, r[0], within)));
    },
  },
  move: {
    what: 'what a layer has within (without it: all of it, and sprites themselves) moved from the first to the last of some frames, dx,dy further on, turned and made larger on the way', takes: ['layer', 'frames', 'within', 'dx', 'dy', 'turn', 'size', 'ease', 'keep'],
    make(a, e) {
      const l = e.of(a), r = e.run(a, e.all()), within = pntWithin(a, e.sel), dx = a.num('dx', -MAX.far, MAX.far, 0), dy = a.num('dy', -MAX.far, MAX.far, 0), turn = a.num('turn', -3600, 3600, 0), size = a.num('size', 0.05, 8, 1), ease = a.one('ease', EASES.map(x => x.value), 'even'), keep = a.yes('keep');
      if (!l || !r || within === 'wrong' || dx == null || dy == null || turn == null || size == null || !ease) return;
      if (r[0] === r[1]) { a.wrong('frames')('it goes over two frames at least: add_frames makes more'); return; }
      if (!dx && !dy && !turn && size === 1) { a.wrong('move')('where to? dx, dy, turn or size'); return; }
      const d = e.doc, whole = l.sprites && !d.mat && !within && !turn && size === 1 && !keep, what = [...(dx || dy ? [`${pntNum(dx)},${pntNum(dy)} further on`] : []), ...(turn ? [`turned ${pntNum(turn)} degrees`] : []), ...(size !== 1 ? [`${pntNum(size)} times as large`] : [])].join(', ');
      if (whole) {
        // (sprites go themselves: their pixels are the same in every frame)
        const from = layerGrid(d, l, celOf(d, r[0], l)), open = l.still ? setLayer(d, l.id, { still: false }, e.frame) : d, last = celOf(open, r[1], layerOf(open, l.id)!);
        e.done(`the sprites of "${l.name}" ${what}, over ${runWord(r)}`, tweenSprites(withCel(open, r[1], l.id, { ...last, x: Math.round(from.x + dx), y: Math.round(from.y + dy) }), l.id, r[0], r[1], ease));
        return;
      }
      const next = tweenPiece(d, l.id, r[0], r[1], pntSelOf(d, l, r[0], within), { dx, dy, turn: (turn * Math.PI) / 180, size, ease, keep });
      if (next === d) { a.wrong('within')(`nothing is drawn there in frame ${r[0] + 1} of "${l.name}"`); return; }
      e.done(`what "${l.name}" has ${what}, over ${runWord(r)}`, next);
    },
  },
  fix: {
    what: `places with too many colours put right, how: "near" the nearest colours there are, dots of two (${DOTS.join(', ')}), "sprites" what has no room on top as sprites, "background" the background with the fewest such places, "shared" the same for what characters or sprites share`, takes: ['how', 'frames', 'layer', 'within'],
    async make(a, e) {
      const how = a.one('how', ['near', ...DOTS, 'sprites', 'background', 'shared'] as string[]), frames = a.has('frames') ? a.frames('frames', e.doc) : [e.frame], only = a.has('layer') ? e.of(a) : null, box = a.has('within') ? a.area('within') : null, d = e.doc, breath = pntBreath(), bad = (x: PaintDoc, f: number) => compile(x, f).bad;
      if (!how || !frames || (a.has('layer') && !only) || (a.has('within') && !box)) return;
      if (how === 'background') {
        if (frames.length > 1) { a.wrong('frames')('one frame, which it is found for: the background is the same in all of them'); return; }
        const n = await e.env.backs(d, frames[0]);
        if (!n) { a.wrong('how')(blackOnly(d) ? 'the format has a black background, always' : `${PAINT_MODES[d.mode].label} has no background of its own`); return; }
        const was = bad(d, frames[0]), c = n.indexOf(Math.min(...n)), next = setBack(d, c), now = bad(next, frames[0]);
        if (now >= was || (c === d.bg && !d.bgs)) { e.note(`no background is better than ${pntColour(d.bg)}: ${count(was, 'place')} with too many colours`); e.done(`the background stays ${pntColour(d.bg)}`); return; }
        e.done(`background ${pntColour(c)}: ${count(now, 'place')} with too many colours, and there were ${was}`, next);
        return;
      }
      if (how === 'shared') {
        const t = d.layers.some(l => l.sprites?.mc && !l.sprites.pairs) ? sharedTried(d, d.frames.map((_, i) => i)) : null, x = await e.env.ext(d, frames[0]), said: string[] = [];
        let next = d;
        if (t && t.bad < t.now) { next = { ...next, mc: t.mc }; said.push(`sprites share ${pntColours(t.mc)}: ${t.bad} with too many colours in place of ${t.now}`); }
        if (x && x.bad < x.now) { next = { ...next, ext: x.ext }; said.push(`characters share ${pntColours(x.ext.slice(0, PAINT_MODES[d.mode].char === 'ecm' ? 3 : 2))}: ${x.bad} cells with too many colours in place of ${x.now}`); }
        if (!t && !x) { a.wrong('how')('nothing in this picture shares colours: characters in multicolour or ECM do, and multicolour sprites'); return; }
        e.done(said.join('; ') || 'what is shared is the best already', next);
        return;
      }
      if (how === 'sprites') {
        if (frames.length > 1) { a.wrong('frames')('one frame at a time: each gets a layer of sprites'); return; }
        const r = await e.env.lift(d, frames[0]);
        if (!r) { a.wrong('how')(d.mat || !paintField(d).border ? 'sprites lie over a whole screen, and this is none' : d.layers.length >= PAINT_LAYERS_MAX ? `a picture has ${PAINT_LAYERS_MAX} layers at most` : `no cell of the picture has too many colours in frame ${frames[0] + 1}${bad(d, frames[0]) ? ': the sprites have, and "near" puts those right' : ''}`); return; }
        e.layer = r.id;
        e.done(`${shapeOf(layerOf(r.doc, r.id)!.sprites!)} on top, "${layerOf(r.doc, r.id)!.name}": ${count(r.left, 'place')} with too many colours ${r.left === 1 ? 'is' : 'are'} left`, r.doc);
        return;
      }
      let next = d, was = 0, now = 0;
      for (const f of frames) { await breath(); was += bad(next, f); next = putRight(next, f, how as 'near' | ConvDither, only?.id ?? null, box); now += bad(next, f); }
      if (was && now === was && next === d) e.note('nothing could be put right: the layers it is in are hidden or locked, or it is outside within');
      e.done(`${was ? `${was - now} of ${count(was, 'place')} with too many colours put right` : 'nothing had too many colours'} in ${pntFrameWord(frames)} (${how})`, next);
    },
  },
  adjust: {
    what: 'what is drawn in a layer made again with a dither, lighter, with more contrast …, as Adjust and dither does', takes: ['layer', 'frames', 'within', 'dither', 'strength', 'brightness', 'contrast', 'saturation', 'gamma', 'sharpen', 'smooth', 'levels', 'limits', 'colors'],
    async make(a, e) {
      const l = e.of(a), frames = a.has('frames') ? a.frames('frames', e.doc) : [e.frame], within = pntWithin(a, e.sel), dither = a.one('dither', CONV_DITHERS.map(x => x.value), 'none'), cols = a.has('colors') ? a.colours('colors', 2, 16) : null;
      const n = { strength: a.num('strength', 0, 1, PAINT_ADJUST.strength), brightness: a.num('brightness', -1, 1, 0), contrast: a.num('contrast', -1, 1, 0), saturation: a.num('saturation', -1, 1, 0), gamma: a.num('gamma', 0.25, 4, 1), sharpen: a.num('sharpen', 0, 1, 0), smooth: a.num('smooth', 0, 1, 0) };
      if (!l || !frames || within === 'wrong' || !dither || Object.values(n).some(v => v == null) || (a.has('colors') && !cols)) return;
      const how: PaintAdjust = { ...PAINT_ADJUST, ...n as { [K in keyof typeof n]: number }, dither, levels: a.yes('levels'), limits: a.yes('limits', true), ...(cols ? { colors: cols.reduce((m, c) => m | (1 << c), 0) } : {}) }, d = e.doc;
      let next = d, some = 0;
      for (const f of l.still ? [frames[0]] : frames) { const c = await e.env.adjusted(d, f, l.id, pntSelOf(d, l, f, within), how); if (c) { next = withCel(next, f, l.id, c); some++; } }
      if (!some) { a.wrong('layer')(`nothing is drawn in "${l.name}" there`); return; }
      e.done(`"${l.name}", ${pntFrameWord(frames)}: ${words({ dither: dither === 'none' ? undefined : dither, ...Object.fromEntries((['brightness', 'contrast', 'saturation', 'gamma', 'sharpen', 'smooth', 'levels'] as const).filter(k => a.has(k)).map(k => [k, a.v[k]])) }) || 'in the nearest colours'}`, next);
    },
  },
  brush: {
    what: 'a brush of the user\'s own made of a part (from) of a layer: of several frames it is animated, and across and down divide it in pictures beside each other; paint_draw draws with it by its name from the next call on', takes: ['name', 'from', 'layer', 'frames', 'across', 'down', 'step', 'spacing', 'scatter', 'apart'],
    make(a, e) {
      const name = a.text('name', 60), part = a.area('from'), l = e.of(a, false), frames = a.has('frames') ? a.frames('frames', e.doc) : [e.frame], cells = a.has('across') || a.has('down'), across = a.whole('across', 1, 64, 1), down = a.whole('down', 1, 64, 1), step = a.one('step', BRUSH_STEPS.map(s => s.value), cells || (frames?.length ?? 1) < 2 ? 'next' : 'frame'), spacing = a.whole('spacing', 0, 400, 0), scatter = a.whole('scatter', 0, 200, 0);
      if (!name || !part || !l || !frames || across == null || down == null || !step || spacing == null || scatter == null) return;
      if ([...e.env.brushes, ...e.brushes].some(b => b.name.toLowerCase() === name.toLowerCase())) { a.wrong('name')(`there is a brush called "${name}" already`); return; }
      if (cells && frames.length > 1) { a.wrong('frames')('pictures beside each other are of one frame'); return; }
      if (across * down > 64) { a.wrong('across, down')(`${across * down} pictures: 64 at most`); return; }
      const sel = rectSel(Math.round(part.x), Math.round(part.y), Math.max(1, Math.round(part.w)), Math.max(1, Math.round(part.h)))!, d = e.doc, pieces = frames.flatMap((f) => { const c = celOf(d, f, l), p = liftPiece(c, layerGrid(d, l, c), sel); return p ? [p] : []; });
      if (!pieces.length) { a.wrong('from')(`nothing is drawn in ${pntArea(part)} of "${l.name}"`); return; }
      const b = brushOf(pieces, { id: newBrushId(), name, step, spacing, scatter, apart: a.yes('apart') }, cells ? { across, down } : null, sel);
      if ('problem' in b) { a.wrong('from')(b.problem); return; }
      e.brushes.push(b);
      e.done(`"${b.name}", ${b.w} × ${b.h} pixels${b.frames.length > 1 ? `, ${b.frames.length} pictures` : ''}`);
    },
  },
};

/** the steps after which layers, frames or clips are others, or are called something else */
const NUMBERS = new Set(['add_layer', 'copy_layer', 'move_layer', 'delete_layer', 'merge_down', 'add_frames', 'delete_frames', 'move_frames', 'clip', 'delete_clip', 'mode', 'size']);
/** The picture as paint_edit would leave it, or all that is wrong with the call. */
export async function mcpPaintEdit(st: McpPaintState, input: unknown, env: McpPaintEnv): Promise<McpPaintPlan | { problems: string[] }> {
  const top = args(input), problems: string[] = [], list = Array.isArray(top.steps) ? top.steps as unknown[] : null, breath = pntBreath();
  if (!list?.length) return { problems: ['steps: a list of what is to be changed, as [{"do": "picture", "background": 6}]; or undo: true alone'] };
  if (list.length > MAX.steps) return { problems: [`steps: ${list.length} of them, and ${MAX.steps} at most in a call`] };
  const e = new Edit(st.doc, Math.min(st.frame, st.doc.frames.length - 1), st.layer, st.clip, st.sel, env);
  /** the first that is wrong of the steps that the names and numbers in those after it depend on: the last of what is said of it */
  let first = -1;
  for (const [n, raw] of list.entries()) {
    await breath();
    const own = args(raw), name = typeof own.do === 'string' ? own.do.trim().toLowerCase() : '', m = Object.hasOwn(PNT_EDITS, name) ? PNT_EDITS[name] : null, say = (why: string) => { problems.push(`step ${n + 1}${m ? ` (${name})` : ''}: ${why}`); }, was = problems.length, before = e.doc, lines = e.lines.length;
    if (!m) { say(`do: ${pntSaid(own.do)} is none of ${Object.keys(PNT_EDITS).join(', ')}`); if (first < 0) first = problems.length - 1; continue; }
    pntTaken(own, new Set(m.takes), name, say);
    e.name = name;
    try { await m.make(new PntArgs(own, say), e); } catch (x) { if (!(x instanceof Refused)) throw x; say(x.message); }
    // (what is wrong leaves the picture as the steps before it did)
    if (problems.length > was) { e.doc = before; e.lines.length = lines; if (first < 0 && (NUMBERS.has(name) || (name === 'layer' && own.name != null))) first = problems.length - 1; }
  }
  if (first >= 0 && first < problems.length - 1) problems[first] += '. (The steps after it were looked at without it: what is wrong in them can come of that)';
  if (problems.length) return { problems: pntProblems(problems) };
  const frames = pntChanged(st.doc, e.doc), same = mcpNothing(st.doc, e.doc) && !e.brushes.length && !e.palettes.length;
  const frame = Math.max(0, Math.min(e.doc.frames.length - 1, e.frame));
  e.notes.push(...pntTroubles(e.doc, frames.includes(frame) ? [frame, ...frames.filter(f => f !== frame)] : frames));
  return { doc: same ? st.doc : e.doc, frame: frames.length && !frames.includes(frame) ? frames[0] : frame, layer: layerOf(e.doc, e.layer) ? e.layer : e.doc.layers[e.doc.layers.length - 1].id, clip: e.clip < e.doc.clips.length ? e.clip : -1, lines: same ? [] : e.lines, notes: [...new Set(e.notes)], reason: typeof top.reason === 'string' ? trkLine(top.reason, MAX.reason) : '', frames, brushes: e.brushes, palettes: e.palettes, picture: top.picture !== false };
}
/** the background a picture has, in words: one, or one for lines of it */
export function pntBack(d: PaintDoc): string {
  if (!d.bgs) return pntColour(d.bg);
  const out: string[] = [];
  for (let y = 0; y < d.bgs.length;) { let k = y; while (k + 1 < d.bgs.length && d.bgs[k + 1] === d.bgs[y]) k++; out.push(`${pntColour(backAt(d, y))} on line${k > y ? `s ${y}-${k}` : ` ${y}`}`); y = k + 1; if (out.length > 24) { out.push('…'); break; } }
  return out.join(', ');
}
