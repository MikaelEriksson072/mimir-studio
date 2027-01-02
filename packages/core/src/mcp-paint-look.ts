/* =====================================================================
 * What an AI client sees of the picture in Paint (spec 13.11): paint_picture tells how it is put together, and paint_look shows it,
 * as a PNG large enough to see its pixels in, with lines and numbers at its cells when asked for, or as rows of pixels in text.
 *
 * A model sees where things are only roughly, so what it is shown has numbers on it, and what has to be exact can be had as text:
 * the same rows that paint_draw takes.
 * ===================================================================== */
import { args, count, type McpAnswer } from './mcp-base';
import { pntPartOf, type McpPaintState } from './mcp-paint-draw';
import { pntBack } from './mcp-paint-edit';
import { MCP_PAINT_LIMITS as MAX, pntArea, PntArgs, pntColour, pntFrames, pntFrameWord, pntLayerNo, pntNum, pntRows, type PntArea } from './mcp-paint-form';
import { CONV_FORMATS, convColors, type ConvPalette } from './c64/picture-convert';
import { pngColours } from './c64/png';
import { h2 } from './util/hex';
import { cellReport, troubles, wrongPlaces } from './paint/aids';
import { compile, pairOf } from './paint/compile';
import { blackOnly, celOf, fieldsOf, layerGrid, layerOf, NONE, PAINT_MODES, paintField, paintKind, ticksOf, type Cel, type PaintDoc, type PaintLayer } from './paint/doc';
import { PAINT_PALETTES, rgbHex } from './paint/palette';
import { mixed, paintView, type PaintView } from './paint/view';

// ---- in words -----------------------------------------------------------------------------------------------------
/** what is drawn in a layer in a frame: the part of the screen it is in, and its colours, the most of them first */
function drawnIn(d: PaintDoc, l: PaintLayer, cel: Cel): { box: PntArea | null; colours: string } {
  const g = layerGrid(d, l, cel), many = new Array<number>(16).fill(0);
  let x0 = g.w, y0 = g.h, x1 = -1, y1 = -1;
  for (const px of cel.px2 ? [cel.px, cel.px2] : [cel.px]) for (let y = 0, i = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, i++) if (px[i] !== NONE) { many[px[i] & 15]++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const order = many.map((n, c) => [n, c] as const).filter(v => v[0]).sort((a, b) => b[0] - a[0]);
  return { box: x1 < 0 ? null : { x: g.x + x0 * g.pw, y: g.y + y0 * g.ph, w: (x1 - x0 + 1) * g.pw, h: (y1 - y0 + 1) * g.ph }, colours: order.map(([n, c]) => `${pntColour(c)} ${n}`).join(', ') };
}
const kindOf = (d: PaintDoc, l: PaintLayer, cel?: Cel): string => {
  const g = layerGrid(d, l, cel), s = l.sprites, px = g.pw === 1 && g.ph === 1 ? '' : `, a pixel is ${g.pw} × ${g.ph} of the screen's`;
  // (what is said of the mode has a multicolour character's own 4 × 8)
  if (!s) return `drawn in, ${g.w} × ${g.h} pixels${px}${PAINT_MODES[d.mode].char === 'multi' ? ', 8 × 8 in each character: two and two alike in a multicolour one' : ''}`;
  return `${s.mc ? 'multicolour' : 'hires'} sprites, ${s.cols} × ${s.rows}, at ${g.x},${g.y}${px}${s.behind ? ', behind the picture' : ''}${s.pairs ? `, colours of its own: ${[...new Set(s.pairs)].map(pntColour).join(', ')}` : ''}`;
};
const WAY = { loop: 'round and round', pingpong: 'there and back', back: 'backwards', once: 'once' } as const;
/** a clip as the tools name it */
const clipText = (c: PaintDoc['clips'][number]): string => `"${c.name}" ${pntFrameWord(Array.from({ length: c.to - c.from + 1 }, (_, i) => c.from + i))}, ${WAY[c.way]} (${c.way})`;
/** the same for frames that follow each other and are alike: [from, to, what] */
function runs(list: readonly (readonly [number, string])[]): [number[], string][] {
  const out: [number[], string][] = [];
  for (const [f, t] of list) { const last = out.at(-1); if (last && last[1] === t) last[0].push(f); else out.push([[f], t]); }
  return out;
}

/** how the picture stands in a file, and what plays, as the window knows it */
export interface McpPaintNow { /** the file it was opened from or saved in (null: none) */ file: string | null; /** there is what no file has */ dirty: boolean; playing: boolean }

/** paint_picture: what is open in Paint, and how it is put together. */
export function mcpPaintPicture(st: McpPaintState, input: unknown, now: McpPaintNow): McpAnswer {
  const problems: string[] = [], a = new PntArgs(args(input), why => problems.push(why)), d = st.doc, info = PAINT_MODES[d.mode], f = Math.min(st.frame, d.frames.length - 1);
  if (a.has('layer')) {
    const l = a.layer('layer', d);
    if (!l) return { text: problems.join('\n'), isError: true };
    const list = d.frames.map((_, i) => { const c = celOf(d, i, l), g = layerGrid(d, l, c), got = drawnIn(d, l, c); return [i, `${l.sprites ? `at ${g.x},${g.y}; ` : ''}${got.box ? `drawn in ${pntArea(got.box)}: ${got.colours}` : 'nothing drawn'}`] as const; });
    const { cols = 0, rows = 0 } = l.sprites ?? {};
    return { text: [`Layer ${pntLayerNo(d, l)} "${l.name}": ${kindOf(d, l, celOf(d, f, l))}${l.visible ? '' : ', hidden'}${l.locked ? ', locked' : ''}${l.still ? ', the same in every frame' : ''}.`,
      ...(l.sprites ? [`Its sprites are "sprite 1" to "sprite ${cols * rows}", ${cols} in a row, each ${l.sprites.mc ? 12 : 24} × 21 of the layer's pixels: paint_draw's origin takes one.`] : []),
      'Frame by frame (places in the screen\'s pixels, and how many pixels of each colour):', ...runs(list).map(([fs, t]) => `  ${pntFrameWord(fs)}: ${t}`)].join('\n') };
  }
  const sp = d.layers.some(l => l.sprites?.mc), out: string[] = [], kind = paintKind(d), size = kind === 'sprites' ? `${d.mat!.cols} × ${d.mat!.rows} sprites${d.mat!.whole ? ' over the whole screen and its borders' : ''}${d.mat!.wide ? ', twice as wide' : ''}${d.mat!.tall ? ', twice as high' : ''}, ${d.w} × ${d.h} pixels` : d.sheet ? `a charset of ${(d.w / 8) * (d.h / 8)}, ${d.w / 8} in a row, ${d.w} × ${d.h} pixels` : `${d.w} × ${d.h} pixels${kind === 'chars' ? `, ${d.w / 8} × ${d.h / 8} characters` : ''}`;
  out.push(`"${d.name}", open in Paint: ${info.label} (mode ${d.mode}${d.format ? `, format ${d.format}: ${CONV_FORMATS[d.format].label}` : ''}), ${size}. ${info.what.replace(/^./, c => c.toUpperCase())}.`);
  out.push(now.file ? `File: ${now.file}, ${now.dirty ? 'changed since it was saved' : 'saved'}.` : now.dirty ? 'It is in no file yet, and not saved.' : 'It is in no file yet.');
  out.push(`${kind === 'sprites' ? 'Shown on' : 'Background ($d021)'}: ${pntBack(d)}${blackOnly(d) ? ' (the format keeps no other)' : ''}.${paintField(d).border ? ` Border ($d020): ${pntColour(d.border)}, ${d.mat?.whole || (d.side && d.ends) ? 'opened all around for sprites' : d.side ? 'opened at the sides for sprites' : d.ends ? 'opened above and below for sprites' : 'closed: sprites are not seen in it'}.` : ''}${info.char === 'multi' ? ` Characters share ${pntColour(d.ext[0])} ($d022), ${pntColour(d.ext[1])} ($d023).` : info.char === 'ecm' ? ` Characters share ${d.ext.map(pntColour).join(', ')} ($d022-$d024).` : ''}${sp || kind === 'sprites' ? ` Sprites share ${d.mc.length > 2 ? Array.from({ length: d.mc.length / 2 }, (_, i) => `row ${i + 1} ${pntColour(d.mc[i * 2])}, ${pntColour(d.mc[i * 2 + 1])}`).join('; ') : `${pntColour(d.mc[0])} ($d025), ${pntColour(d.mc[1])} ($d026)`}.` : ''}`);
  const built = PAINT_PALETTES.find(p => p.id === d.palette);
  out.push(`Palette: ${d.paletteName || built?.name || 'one of its own'}${built ? '' : ` (${convColors(d.palette).map(rgbHex).join(' ')})`}.`);
  out.push('', `Layers, the front one first (* is the one chosen in Paint, which paint_draw draws in when it names none), with what frame ${f + 1} has in them:`);
  for (const l of [...d.layers].reverse()) {
    const cel = celOf(d, f, l), got = drawnIn(d, l, cel);
    out.push(`${l.id === st.layer ? '*' : ' '} ${pntLayerNo(d, l)} "${l.name}": ${kindOf(d, l, cel)}${l.visible ? '' : ', hidden'}${l.locked ? ', locked' : ''}${l.still && d.frames.length > 1 ? ', the same in every frame' : ''}; ${got.box ? `drawn in ${pntArea(got.box)}: ${got.colours}` : 'nothing drawn'}`);
  }
  out.push('');
  if (d.frames.length === 1) out.push('One frame: no animation.');
  else {
    out.push(`${d.frames.length} frames, ${pntNum(ticksOf(d, d.frames.map((_, i) => i)) / 50)} s in all; frame ${f + 1} is shown in Paint${now.playing ? ', and it is being played' : ''}. In fiftieths of a second: ${runs(d.frames.map((x, i) => [i, `${x.ticks}`] as const)).map(([fs, t]) => `${pntFrames(fs)}: ${t}`).join('; ')}.`);
    out.push(d.clips.length ? `Clips: ${d.clips.map(clipText).join('; ')}.${d.clips[st.clip] ? ` "${d.clips[st.clip].name}" is the one chosen.` : ''}` : 'No clips.');
  }
  if (st.sel) out.push(`The user has selected ${pntArea(st.sel)}${st.sel.on.every(v => v) ? '' : ', a shape of its own'}: "selection" in within draws in it alone.`);
  const t = troubles(d, compile(d, f));
  out.push(t.length ? `Too much for a C64 in frame ${f + 1}: ${t.join('; ')}. All that is drawn is kept, and shown in the nearest colours there are; paint_look shows where, and paint_edit's fix puts it right.` : `Frame ${f + 1} has room for all its colours.`);
  return { text: out.join('\n') };
}

// ---- as a picture -------------------------------------------------------------------------------------------------
/** digits of 3 × 5, a row's bits each */
const DIGITS: Record<string, readonly number[]> = { 0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1], 5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 2, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '-': [0, 0, 7, 0, 0] };
/** a picture of colours by their number */
class Board {
  readonly px: Uint8Array; private readonly rgb: [number, number, number][] = []; private readonly at = new Map<number, number>();
  constructor(readonly w: number, readonly h: number, ground: readonly [number, number, number]) { this.px = new Uint8Array(w * h); this.ink(ground); }
  ink(c: readonly [number, number, number]): number {
    const k = (c[0] << 16) | (c[1] << 8) | c[2];
    let n = this.at.get(k);
    if (n == null) { if (this.rgb.length > 255) return 0; n = this.rgb.length; this.rgb.push([c[0], c[1], c[2]]); this.at.set(k, n); }
    return n;
  }
  dot(x: number, y: number, c: number): void { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  /** a number, each of its dots two of the picture's */
  text(t: string, x: number, y: number, c: number): void { [...t].forEach((ch, i) => DIGITS[ch]?.forEach((bits, r) => { for (let b = 0; b < 3; b++) if ((bits >> (2 - b)) & 1) for (let k = 0; k < 4; k++) this.dot(x + (i * 4 + b) * 2 + (k & 1), y + r * 2 + (k >> 1), c); })); }
  png(): Uint8Array { return pngColours(this.w, this.h, this.px, this.rgb, null); }
}
const WHITE = [255, 255, 255] as const, BLACK = [0, 0, 0] as const, GROUND = [34, 34, 40] as const, CLEAR = [[92, 92, 100], [70, 70, 78]] as const, RED = [255, 40, 40] as const;
/** a view's part put on a board, `k` times as large (one half: every other pixel of two mixed) */
function put(b: Board, ox: number, oy: number, v: PaintView, part: PntArea, k: number, palette: ConvPalette, which: 0 | 1 | null): void {
  const { field } = v, a = which === 1 && v.b ? v.b : v.a, c = which == null && v.b ? v.b : a, inks = new Int16Array(65536).fill(-1), clear = CLEAR.map(x => b.ink(x));
  for (let y = 0; y < part.h; y++) for (let x = 0; x < part.w; x++) {
    const i = (y + part.y - field.y) * field.w + x + part.x - field.x, p = a[i], q = c[i], see = p === NONE && q === NONE;
    let n = 0;
    if (!see) { const m = (p === NONE ? q : p) * 256 + (q === NONE ? p : q); n = inks[m]; if (n < 0) n = inks[m] = b.ink(mixed(palette, m >> 8, m & 255)); }
    for (let j = 0; j < k; j++) { const Y = oy + y * k + j, row = Y * b.w + ox + x * k; for (let u = 0; u < k; u++) b.px[row + u] = see ? clear[(((ox + x * k + u) >> 3) + (Y >> 3)) & 1] : n; }
  }
}
/** the least of these that is so far apart on the board */
const STEPS = [1, 2, 4, 8, 16, 24, 40, 80, 160, 320];
const stepOf = (k: number, room: number): number => STEPS.find(s => s * k >= room) ?? 320;

/** paint_look: the picture as an image, and its pixels, cells and bytes as text. */
export function mcpPaintLook(st: McpPaintState, input: unknown): McpAnswer {
  const problems: string[] = [], a = new PntArgs(args(input), why => problems.push(why)), d = st.doc, own = a.has('layer') ? a.layer('layer', d) : null, l = own ?? layerOf(d, st.layer) ?? d.layers[d.layers.length - 1];
  const frames = a.has('frames') ? a.frames('frames', d) : [Math.min(st.frame, d.frames.length - 1)], f = frames?.[0] ?? 0, as = a.one('as', ['c64', 'drawn'] as const, 'c64'), into = a.one('into', ['both', 'first', 'second'] as const, 'both'), grid = a.yes('grid'), wants = ['pixels', 'data', 'cell'].some(k => a.has(k) && a.v[k] !== false), picture = a.yes('picture', !wants), given = a.has('scale') ? a.whole('scale', 1, MAX.scale) : 0;
  const part = a.has('area') ? pntPartOf(a, d, l, f, st.sel) : null, cell = a.has('cell') ? a.points('cell', 1, 1) : null, pixels = a.yes('pixels'), data = a.yes('data'), field = paintField(d);
  if (into && into !== 'both' && fieldsOf(d) === 1) problems.push(`into: ${PAINT_MODES[d.mode].label} has one picture, and not two in turn`);
  if (frames && frames.length > MAX.sheet) problems.push(`frames: ${frames.length} of them, and ${MAX.sheet} are the most that are shown together`);
  if (frames && frames.length > 1 && (data || cell)) problems.push('frames: one of them for data and cell');
  if (problems.length || !frames || !as || !into) return { text: problems.join('\n'), isError: true };
  // --- which part: what was asked for, a layer's sprites, or the picture, with its border where that is opened
  const border = field.border && a.yes('border', !!(d.side || d.ends || d.mat?.whole)), g0 = layerGrid(d, l, celOf(d, f, l)), all: PntArea = own?.sprites && !d.mat ? { x: g0.x, y: g0.y, w: g0.w * g0.pw, h: g0.h * g0.ph } : border ? { x: field.x, y: field.y, w: field.w, h: field.h } : { x: 0, y: 0, w: d.w, h: d.h }, want = part ?? all;
  const x0 = Math.max(field.x, Math.floor(want.x)), y0 = Math.max(field.y, Math.floor(want.y)), x1 = Math.min(field.x + field.w, Math.ceil(want.x + want.w)), y1 = Math.min(field.y + field.h, Math.ceil(want.y + want.h)), box: PntArea = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  if (box.w < 1 || box.h < 1) return { text: `${part ? 'area' : `"${l.name}"`}: ${pntArea(want)} is outside what there is of the picture, ${pntArea(field)}`, isError: true };
  if (picture && given && frames.length === 1 && Math.max(box.w, box.h) * given > MAX.sideMost) return { text: `scale: ${given} makes it ${box.w * given} × ${box.h * given} pixels, and a side has ${MAX.sideMost} at most: ${Math.floor(MAX.sideMost / Math.max(box.w, box.h))} here, or an area of it`, isError: true };
  const out: string[] = [], what = own ? `layer "${own.name}" alone, as it is drawn (the two greys in squares are see-through)` : as === 'c64' ? 'as the C64 shows it' : 'as it is drawn, in all its colours', which = into === 'both' ? null : into === 'first' ? 0 : 1;
  const alone = (m: PaintLayer): PaintDoc => ({ ...d, layers: d.layers.map(x => (x === m ? (x.visible ? x : { ...x, visible: true }) : x.visible ? { ...x, visible: false } : x)) }), shown = own ? alone(own) : d;
  const view = (n: number): PaintView => paintView(shown, compile(shown, n), own ? { drawn: true, clear: true, through: true } : { drawn: as === 'drawn' });
  let image: Uint8Array | undefined;
  if (picture && frames.length === 1) {
    const k = given || Math.max(1, Math.min(MAX.scale, Math.floor(Math.min(MAX.side / box.w, MAX.side / box.h)))), long = Math.max(...[box.x, box.x + box.w, box.y, box.y + box.h].map(v => String(v).length)), left = grid ? long * 8 + 6 : 0, top = grid ? 16 : 0, b = new Board(left + box.w * k, top + box.h * k, GROUND), white = b.ink(WHITE), black = b.ink(BLACK);
    let every = 1;
    put(b, left, top, view(f), box, k, d.palette, which);
    if (grid) {
      // lines where its cells are: a sprite's, when it is a layer of them, and a character's or a bitmap's otherwise
      const of = own?.sprites || d.mat ? { x: g0.x, y: g0.y, w: (l.sprites!.mc ? 12 : 24) * g0.pw, h: 21 * g0.ph } : { x: 0, y: 0, w: 8, h: 8 }, X = (x: number): number => left + (x - box.x) * k, Y = (y: number): number => top + (y - box.y) * k;
      every = of.w * k < 14 ? 5 : of.w * k < 40 ? 2 : 1;
      for (let x = of.x + Math.ceil((box.x - of.x) / (of.w * every)) * of.w * every; x < box.x + box.w; x += of.w * every) for (let y = top; y < b.h; y++) b.dot(X(x), y, (y >> 1) & 1 ? white : black);
      for (let y = of.y + Math.ceil((box.y - of.y) / (of.h * every)) * of.h * every; y < box.y + box.h; y += of.h * every) for (let x = left; x < b.w; x++) b.dot(x, Y(y), (x >> 1) & 1 ? white : black);
      // and the places that are too full, a red corner each, as Paint has them
      if (!own) { const red = b.ink(RED), n = Math.max(4, Math.min(14, k * 3)); for (const p of wrongPlaces(d, compile(d, f))) for (let j = 0; j < n; j++) for (let i = 0; i < n - j; i++) { const px = X(p.x + p.w) - 1 - i, py = Y(p.y) + j; if (px >= left && py >= top) b.dot(px, py, red); } }
      const sx = stepOf(k, long * 8 + 4), sy = stepOf(k, 14);
      for (let x = Math.ceil(box.x / sx) * sx; x < box.x + box.w; x += sx) { b.text(String(x), X(x), 2, white); b.dot(X(x), top - 2, white); b.dot(X(x), top - 1, white); }
      for (let y = Math.ceil(box.y / sy) * sy; y < box.y + box.h; y += sy) { const t = String(y); b.text(t, left - 4 - t.length * 8, Math.min(b.h - 10, Y(y)), white); b.dot(left - 2, Y(y), white); b.dot(left - 1, Y(y), white); }
    }
    image = b.png();
    out.push(`Frame ${f + 1} of "${d.name}", ${what}: ${pntArea(box)} of the screen's pixels, each ${k === 1 ? 'one pixel here' : `${k} × ${k} here`}.${grid ? ` The numbers are the screen's pixels, and the lines are ${every === 1 ? 'its' : every === 2 ? 'every second of its' : 'every fifth of its'} ${own?.sprites || d.mat ? 'sprites' : 'cells of 8 × 8'}${own ? '' : '; a red corner is a place with too many colours'}.` : ''}`);
  } else if (picture) {
    const n = frames.length, gap = 6, head = 14, tries = Array.from({ length: n }, (_, i) => i + 1).map((cols) => { const rows = Math.ceil(n / cols), k = Math.min((MAX.side - gap * (cols + 1)) / cols / box.w, (MAX.side - (gap + head) * rows - gap) / rows / box.h); return { cols, rows, k: k >= 1 ? Math.min(MAX.scale, Math.floor(k)) : k }; }), tall = (t: { cols: number; rows: number }): number => Math.max(t.cols * box.w, t.rows * (box.h + head)), best = tries.reduce((p, q) => (q.k > p.k || (q.k === p.k && tall(q) < tall(p)) ? q : p)), k = given || Math.max(1, best.k), { cols } = given ? { cols: Math.max(1, Math.min(n, Math.floor((MAX.side - gap) / (box.w * given + gap)))) } : best.k >= 1 ? best : { cols: Math.ceil(Math.sqrt(n)) }, rows = Math.ceil(n / cols);
    const w = box.w * k, h = box.h * k, b = new Board(gap + cols * (w + gap), rows * (h + head + gap) + gap, GROUND), white = b.ink(WHITE);
    if (b.w * b.h > 9e6) return { text: `${count(n, 'frame')} of ${w} × ${h} pixels are more than one picture has room for: fewer frames, an area, or a smaller scale`, isError: true };
    frames.forEach((x, i) => { const ox = gap + (i % cols) * (w + gap), oy = gap + Math.floor(i / cols) * (h + head + gap); b.text(String(x + 1), ox, oy, white); put(b, ox, oy + head, view(x), box, k, d.palette, which); });
    image = b.png();
    out.push(`${pntFrameWord(frames).replace(/^f/, 'F')} of "${d.name}", ${what}, each with its number over it, ${cols} in a row: ${pntArea(box)} of the screen's pixels, each ${k === 1 ? 'one pixel here' : `${k} × ${k} here`}.`);
  }
  // --- where it is too full
  if (!own && (picture || cell)) for (const [fs, t] of runs(frames.map((x) => {
    const bad = wrongPlaces(d, compile(d, x)).filter(p => p.x < box.x + box.w && p.x + p.w > box.x && p.y < box.y + box.h && p.y + p.h > box.y), cells = bad.filter(p => !p.layer), sprites = bad.filter(p => p.layer), names = [...cells.slice(0, 24).map(p => `${p.x >> 3},${p.y >> 3}`)], of = sprites.slice(0, 24).map((p) => { const m = layerOf(d, p.layer)!, g = layerGrid(d, m, celOf(d, x, m)), q = m.sprites!; return `sprite ${Math.round((p.y - g.y) / (21 * g.ph)) * q.cols + Math.round((p.x - g.x) / ((q.mc ? 12 : 24) * g.pw)) + 1} of "${m.name}"`; });
    return [x, [...(cells.length ? [`cells ${names.join('  ')}${cells.length > names.length ? ` and ${cells.length - names.length} more` : ''} (across and down from 0, 8 × 8 pixels each)`] : []), ...(sprites.length ? [`${of.join(', ')}${sprites.length > of.length ? ` and ${sprites.length - of.length} more` : ''}`] : [])].join('; ')] as const;
  }))) if (t) out.push(`Too many colours in ${pntFrameWord(fs)}: ${t}.`);
  // --- a place, with what it has room for
  if (cell) {
    const [x, y] = [Math.floor(cell[0][0]), Math.floor(cell[0][1])], c = compile(d, f), got = [...(own ? [] : [null]), ...[...d.layers].reverse().filter(m => m.sprites && m.visible && (!own || m === own)).map(m => m.id), ...(own && !own.sprites ? [null] : [])].map(id => [id, cellReport(d, f, id, x, y, c)] as const).filter(r => r[1]);
    if (!got.length) out.push(`There is no cell and no sprite at ${x},${y}.`);
    for (const [id, r] of got) {
      out.push(`${r!.what}${id ? ` of "${layerOf(d, id)!.name}"` : ''} at ${r!.x},${r!.y}, ${r!.w} × ${r!.h}${r!.info ? ` (${r!.info})` : ''}:`);
      for (const s of r!.slots) out.push(`  ${pntColour(s.colour)}: ${s.where}${s.shared && !/all sprites|this layer|background/.test(s.where) ? ' (shared)' : ''}, ${count(s.pixels, 'pixel')}`);
      for (const s of r!.lost) out.push(`  ${pntColour(s.colour)}: no room, ${count(s.pixels, 'pixel')} shown as ${pntColour(s.as)}`);
      out.push(`  ${r!.note || (r!.lost.length ? 'full' : r!.free ? `room for ${count(r!.free, 'more colour', 'more colours')}` : 'full, with all its colours seen')}`);
    }
  }
  // --- its pixels, as paint_draw takes them
  if (pixels) {
    let used = 0;
    const text: string[] = [], rows = (cel: Cel, px: Uint8Array, title: string, bx: number, by: number, w: number, h: number, y: number): void => { const g = layerGrid(d, l, cel); used += w * h; if (used <= MAX.pixels) text.push(title, ...pntRows(px, w, h, y, by * g.w + bx, g.w)); };
    for (const n of frames) {
      const cel = celOf(d, n, l), g = layerGrid(d, l, cel), two = !!cel.px2 && fieldsOf(d) === 2, fields = [...(into !== 'second' ? [[cel.px, two ? ', the first picture' : ''] as const] : []), ...(two && into !== 'first' ? [[cel.px2!, ', the second picture'] as const] : [])], when = frames.length > 1 ? `frame ${n + 1}, ` : '';
      if (l.sprites) {
        const cw = l.sprites.mc ? 12 : 24;
        for (let i = 0; i < l.sprites.cols * l.sprites.rows; i++) {
          const col = i % l.sprites.cols, row = Math.floor(i / l.sprites.cols), sx = g.x + col * cw * g.pw, sy = g.y + row * 21 * g.ph;
          if (part && (sx >= part.x + part.w || sx + cw * g.pw <= part.x || sy >= part.y + part.h || sy + 21 * g.ph <= part.y)) continue;
          for (const [px, t] of fields) rows(cel, px, `${when}origin "sprite ${i + 1}"${t}:`, col * cw, row * 21, cw, 21, 0);
        }
      } else {
        const q = part ?? { x: 0, y: 0, w: d.w, h: d.h }, bx = Math.max(0, Math.floor((q.x - g.x) / g.pw)), by = Math.max(0, Math.floor((q.y - g.y) / g.ph)), ex = Math.min(g.w, Math.ceil((q.x + q.w - g.x) / g.pw)), ey = Math.min(g.h, Math.ceil((q.y + q.h - g.y) / g.ph));
        if (ex > bx && ey > by) for (const [px, t] of fields) rows(cel, px, `${when}from x ${g.x + bx * g.pw} on${g.pw > 1 ? `, ${g.pw} of the screen's pixels a sign` : ''}${t}:`, bx, by, ex - bx, ey - by, g.y + by * g.ph);
      }
    }
    if (used > MAX.pixels) out.push(`pixels: they are ${used}, and an answer has ${MAX.pixels} at most: an area, or fewer frames`);
    else out.push(`The pixels of layer "${l.name}", a sign each: 0-9 and a-f a colour, "." nothing. paint_draw's pixels takes rows as these${l.sprites ? ', with the origin over them' : ', with x and the number before each row as they are'}.`, ...text);
  }
  // --- its bytes, as source
  if (data) {
    const c = compile(d, f), bytes = (b: ArrayLike<number>, each: number): string[] => { const t: string[] = []; for (let i = 0; i < b.length; i += each) t.push(`  .byte ${Array.from({ length: Math.min(each, b.length - i) }, (_, k) => `$${h2(b[i + k])}`).join(',')}`); return t; }, fit = c.sprites.find(s => s.layer === l);
    if (l.sprites && fit) {
      const [m1, m2] = pairOf(d, l, 0);
      out.push(`The sprites of "${l.name}" in frame ${f + 1}, 64 bytes each, the last one its colour${l.sprites.mc ? ` (with bit 7 set: multicolour; $d025 is ${m1}, $d026 ${m2})` : ''}:`);
      for (let i = 0; i * 64 < fit.sprites.length; i++) out.push(`  // sprite ${i + 1}, colour ${pntColour(fit.sprites[i * 64 + 63] & 15)}`, ...bytes(fit.sprites.subarray(i * 64, i * 64 + 64), 16));
    } else if (c.chars) {
      const t = c.chars.chars, n = d.sheet ? t.chars.length / 8 : Math.min(t.chars.length / 8, c.chars.used);
      if (n * 8 + (d.sheet ? 0 : t.screen.length * 2) > MAX.data) out.push('data: it is too much for an answer: paint_file\'s export saves it as a file');
      else {
        out.push(`The characters of frame ${f + 1}, 8 bytes each:`, ...Array.from({ length: n }, (_, i) => `${bytes(t.chars.subarray(i * 8, i * 8 + 8), 8)[0]}  // $${h2(i)}`));
        if (!d.sheet) out.push(`The screen's codes, ${t.cols} a row:`, ...bytes(t.screen, t.cols), 'Colour RAM:', ...bytes(t.color, t.cols));
      }
    } else out.push(l.sprites ? `data: "${l.name}" is hidden, and has none then` : 'data: a bitmap is too much for an answer: paint_file\'s export saves it as a file, also among an Assembler project\'s (and the sprites of a layer are had with layer)');
  }
  return { text: out.join('\n') || 'There is nothing to see there.', ...(image ? { image } : {}) };
}
