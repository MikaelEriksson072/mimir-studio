/* Selecting, copying and typing in Paint (spec 10.12): the rectangle, the ellipse, the lasso and the wand; what is cut, copied
 * and pasted, also as a picture from and to other programs; and text, in the C64's own letters or any the computer has. */
import { create } from 'zustand';
import {
  celOf, clearSel, convColors, edgeSel, fieldsOf, floodMask, gridSel, growSel, inkAt, invertSel, joinSel, layerGrid, layerOf, NONE, paintField, pixelsOf, rectSel, shapeSel, toGrid, withCels,
  type Grid, type PaintSel, type Piece, type Point, type Rgba, type SelHow,
} from '@mimir/core';
import { doPaint, editPaint, framesInto, paint, putLive, selectPaint, setPaint, settled, settlePaint, settleWith, shownFrame, type PaintState, type Unsettled } from '../store/paint';
import { charRom } from './charrom';
import { drawnIn, inkOf, seenGrid, type PaintHand, type PaintPoint } from './paint-draw';
import { clearFloat, dragFloat, dragSprites, floatPiece, gripAt, holdFloat, holdSprites, isFloating, letFloat, letSprites, liftNow, movesSprites, piecesIn, piecesLying, putDown, dropFloat, textInCells, ungripFloat, unholdSprites, type Grip } from './paint-float';
import { pntLater, pntUi } from './paint-ui';
import { placeAt, seenBare, sight } from './paint-view';
import { readPcPicture } from './picconv';

// ---- selecting ----------------------------------------------------------------------------------------------------
const howOf = (p: PaintPoint, st: PaintState): SelHow => (p.shift && p.alt ? 'both' : p.shift ? 'add' : p.alt ? 'less' : st.selHow);
const isIn = (s: PaintSel | null, p: { x: number; y: number }): boolean => { if (!s) return false; const x = Math.floor(p.x) - s.x, y = Math.floor(p.y) - s.y; return x >= 0 && y >= 0 && x < s.w && y < s.h && s.on[y * s.w + x] === 1; };
/** the pixels of the layer that is drawn in: what is selected has none of them in half */
function gridNow(st: PaintState): Grid { const l = layerOf(st.doc, st.layer) ?? st.doc.layers[0]; return layerGrid(st.doc, l, celOf(st.doc, shownFrame(), l)); }
/** a selection on the C64's cells: each one it touches, whole */
function onCells(st: PaintState, a: Point, b: Point): PaintSel | null {
  const l = layerOf(st.doc, st.layer), g = gridNow(st), cw = l?.sprites ? (l.sprites.mc ? 12 : 24) * g.pw : 8, ch = l?.sprites ? 21 * g.ph : 8, ox = l?.sprites ? g.x : 0, oy = l?.sprites ? g.y : 0;
  const lo = (v: number, o: number, c: number) => Math.floor((v - o) / c) * c + o, x0 = lo(Math.min(a[0], b[0]), ox, cw), y0 = lo(Math.min(a[1], b[1]), oy, ch), x1 = lo(Math.max(a[0], b[0]), ox, cw) + cw, y1 = lo(Math.max(a[1], b[1]), oy, ch) + ch;
  return rectSel(x0, y0, x1 - x0, y1 - y0);
}
const IN: Grip = { kind: 'in' };
/** what is pressed while something lies over the layer: it is held, or (beside it) put down; whether that was all of it */
function floatFirst(p: PaintPoint): 'held' | 'down' | null { if (!isFloating()) return null; if (holdFloat(p)) return 'held'; putDown(); return 'down'; }
type Drag = { mode: 'float' } | { mode: 'sprites' } | { mode: 'sel'; how: SelHow; from: Point; pts: Point[]; moved: boolean };
function selecting(what: 'box' | 'lasso'): PaintHand {
  let d: Drag | null = null;
  const made = (p: PaintPoint): PaintSel | null => {
    if (d?.mode !== 'sel') return null;
    const st = paint(), g = gridNow(st), at = (q: Point): Point => { const [x, y] = toGrid(g, q[0], q[1]); return [x, y]; };
    if (what === 'lasso') return d.pts.length > 2 ? shapeSel(g, 'free', d.pts.map(at)) : null;
    let to: Point = [p.x, p.y];
    // (Shift, held after it was begun, makes it as high as it is wide)
    if (p.shift && d.how !== 'add' && d.how !== 'both') { const k = Math.max(Math.abs(to[0] - d.from[0]), Math.abs(to[1] - d.from[1])); to = [d.from[0] + k * (Math.sign(to[0] - d.from[0]) || 1), d.from[1] + k * (Math.sign(to[1] - d.from[1]) || 1)]; }
    return st.snap && st.selShape === 'rect' ? onCells(st, d.from, to) : shapeSel(g, st.selShape, [at(d.from), at(to)]);
  };
  const show = (p: PaintPoint): void => {
    if (d?.mode !== 'sel') return;
    const s = made(p), st = paint(), all = joinSel(st.sel, s, d.how);
    putLive({ guide: { sel: d.how === 'new' ? s : all, ...(s ? { text: `${s.w} × ${s.h}`, at: [p.x, p.y] as const } : {}) } });
  };
  return {
    down(p) {
      const f = floatFirst(p), st = paint();
      if (f === 'held') { d = { mode: 'float' }; return; }
      const how = howOf(p, st);
      if (how === 'new' && isIn(st.sel, p) && f !== 'down') { if (liftNow(p.ctrl) && holdFloat(p, IN)) { d = { mode: 'float' }; return; } }
      d = { mode: 'sel', how, from: [p.x, p.y], pts: [[p.x, p.y]], moved: false };
    },
    move(p, all) {
      if (!d) return;
      if (d.mode === 'float') { dragFloat(p); return; }
      if (d.mode !== 'sel') return;
      if (Math.hypot(p.x - d.from[0], p.y - d.from[1]) * sight().z > 3 * sight().dpr) d.moved = true;
      if (what === 'lasso') for (const q of all.length ? all : [p]) d.pts.push([q.x, q.y]);
      if (d.moved) show(p);
    },
    up(p) {
      const was = d;
      if (!was) return;
      if (was.mode === 'float') { d = null; letFloat(); return; }
      if (was.mode !== 'sel') return;
      const s = was.moved ? made(p) : null, st = paint();
      d = null; putLive({ guide: null });
      if (!was.moved) { if (was.how === 'new' && st.sel) selectPaint(null); return; }
      const next = joinSel(st.sel, s, was.how);
      if (next || st.sel) selectPaint(next);
    },
    cancel() { const was = d; d = null; if (was?.mode === 'float') return ungripFloat(); if (was) { putLive({ guide: null }); return true; } if (isFloating()) { dropFloat(); return true; } return false; },
    finish() { if (!isFloating()) return false; putDown(); return true; },
  };
}
const wand: PaintHand = {
  down(p) {
    if (floatFirst(p) === 'held') { held = true; return; }
    const st = paint(), how = howOf(p, st);
    if (how === 'new' && isIn(st.sel, p) && liftNow(p.ctrl) && holdFloat(p, IN)) { held = true; return; }
    const g = gridNow(st), l = layerOf(st.doc, st.layer), two = fieldsOf(st.doc) === 2 && !l?.sprites, src = st.wandSeen ? seenGrid(st, g, two) : celOf(st.doc, shownFrame(), l!), [x, y] = toGrid(g, p.x, p.y);
    selectPaint(joinSel(st.sel, gridSel(g, floodMask(g.w, g.h, src.px, two ? src.px2 : null, x, y, { all: st.wandAll, corners: st.wandCorners })), how));
  },
  move(p) { if (held) dragFloat(p); }, up() { if (held) { held = false; letFloat(); } },
  cancel() { if (held) { held = false; return ungripFloat(); } if (isFloating()) { dropFloat(); return true; } return false; }, finish() { if (!isFloating()) return false; putDown(); return true; },
};
let held = false;
/** Move: what is selected, or all of the layer; of a layer of sprites over a picture the sprites themselves. */
let moving: Drag | null = null;
const move: PaintHand = {
  down(p) {
    const f = floatFirst(p);
    if (f === 'held') { moving = { mode: 'float' }; return; }
    if (f === 'down') return;
    if (movesSprites()) { holdSprites(p); moving = { mode: 'sprites' }; return; }
    // (wherever it is pressed it is moved, but for its handles)
    const at = gripAt(p) ?? IN;
    if (liftNow(p.ctrl) && holdFloat(p, at)) moving = { mode: 'float' };
  },
  move(p) { if (moving?.mode === 'float') dragFloat(p); else if (moving?.mode === 'sprites') dragSprites(p); },
  up() { const m = moving; moving = null; if (m?.mode === 'float') letFloat(); else if (m?.mode === 'sprites') letSprites(); },
  cancel() { const m = moving; moving = null; if (m?.mode === 'sprites') return unholdSprites(); if (m) return ungripFloat(); if (isFloating()) { dropFloat(); return true; } return false; },
  finish() { if (!isFloating()) return false; putDown(); return true; },
};
export const selectHands = { select: selecting('box'), lasso: selecting('lasso'), wand, move };

const room = (st: PaintState): { x: number; y: number; w: number; h: number } => { const l = layerOf(st.doc, st.layer); if (l?.sprites) { const g = gridNow(st); return { x: g.x, y: g.y, w: g.w * g.pw, h: g.h * g.ph }; } return { x: 0, y: 0, w: st.doc.w, h: st.doc.h }; };
export const selectAll = (): void => { settlePaint(); const r = room(paint()); selectPaint(rectSel(r.x, r.y, r.w, r.h), 'Select all'); };
export const selectNone = (): void => { settlePaint(); if (paint().sel) selectPaint(null); };
export const selectRest = (): void => { settlePaint(); const st = paint(); selectPaint(invertSel(st.sel, room(st)), 'Invert the selection'); };
/** what is drawn in the layer, in this frame */
export function selectDrawn(): void { settlePaint(); const st = paint(), l = layerOf(st.doc, st.layer)!, g = gridNow(st), c = celOf(st.doc, shownFrame(), l); selectPaint(gridSel(g, c.px.map((v, i) => +(v !== NONE || (c.px2 ? c.px2[i] !== NONE : false)))), 'Select what is drawn'); }
export function growNow(n: number): void { settlePaint(); const st = paint(); if (st.sel) { const g = gridNow(st); selectPaint(growSel(st.sel, n, g), n > 0 ? 'Grow the selection' : 'Shrink the selection'); } }
export function edgeNow(): void { settlePaint(); const st = paint(); if (st.sel) selectPaint(edgeSel(st.sel, gridNow(st)), 'Select its edge'); }

// ---- cut, copy and paste ------------------------------------------------------------------------------------------
/** What was copied in Paint: of each frame that was drawn in, and which of them was shown; and the same as a picture when it is on
 *  the computer's clipboard too: a picture copied elsewhere since then comes before it. */
let copied: { pieces: readonly Piece[]; shown: number; picture: ImageData | null } | null = null;
/** the picture on the clipboard is the one copied here: as large, and the same wherever something is drawn */
const isOurs = (p: ImageData, img: Rgba): boolean => img.width === p.width && img.height === p.height && p.data.every((v, i) => ((i & 3) === 3 ? (v === 0) === (img.data[i] === 0) : !p.data[i | 3] || Math.abs(img.data[i] - v) < 3));
const png = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise(ok => c.toBlob(ok, 'image/png'));
/** What is selected, copied (all that is drawn in the layer, when nothing is), in all the frames that are drawn in; or what lies over
 *  the layer, as it lies. `seen`: as all the layers show it. */
export async function copyNow(cut = false, seen = false): Promise<void> {
  const lies = seen ? null : piecesLying();
  if (!lies) settlePaint();
  const st = paint(), l = layerOf(st.doc, st.layer);
  if (!l) return;
  const frames = framesInto(st), two = fieldsOf(st.doc) === 2, got = lies ?? { pieces: piecesIn(st, l, frames, seen ? (f, g) => seenGrid(st, g, two, seenBare(st, f)) : undefined)?.pieces, shown: Math.max(0, frames.indexOf(shownFrame())) }, { pieces, shown } = got;
  if (!pieces) { pntUi.toast(st.sel ? 'There is nothing drawn in what is selected' : 'There is nothing drawn in this layer', 'info'); return; }
  const mine: NonNullable<typeof copied> = copied = { pieces, shown, picture: null }, piece = pieces[shown];
  if (cut) deleteNow('Cut');
  try {
    // (for other programs: as it is seen, in the C64's colours, see-through where nothing is)
    const W = piece.g.w * piece.g.pw, H = piece.g.h * piece.g.ph, c = document.createElement('canvas'), out = new ImageData(W, H), rgb = convColors(st.doc.palette);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = piece.px[Math.floor(y / piece.g.ph) * piece.g.w + Math.floor(x / piece.g.pw)]; if (q !== NONE) out.data.set([...rgb[q], 255], (y * W + x) * 4); }
    c.width = W; c.height = H; c.getContext('2d')!.putImageData(out, 0, 0);
    const blob = await png(c);
    if (blob && copied === mine) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); mine.picture = out; }
  } catch { /* (the computer's clipboard is not there: what is copied is Paint's own) */ }
}
/** what is selected (or all that is drawn in the layer) taken away; or what lies over the layer, and not what is under it */
export function deleteNow(what = 'Clear'): void {
  if (isFloating()) { clearFloat(what); return; }
  settlePaint();
  const st = paint(), at = drawnIn(st);
  if (!at) return;
  editPaint(what, withCels(st.doc, at.layer.id, at.frames.map((f) => { const c = celOf(st.doc, f, at.layer); return [f, clearSel(c, layerGrid(st.doc, at.layer, c), st.sel)] as const; })));
}
/** all that is selected in the first colour (or the second), with its mix */
export function fillNow(right = false): void {
  doPaint('Fill', (st) => {
    const at = drawnIn(st);
    if (!at) return null;
    const c = inkOf(st, right).a;
    return withCels(st.doc, at.layer.id, at.frames.map((f) => { const cel = celOf(st.doc, f, at.layer); return [f, clearSel(cel, layerGrid(st.doc, at.layer, cel), st.sel, c)] as const; }));
  });
}
/** the middle of what is seen of the picture, on the layer's pixels: where something pasted is laid */
function middle(w: number, h: number, g: Grid): Point {
  const s = sight(), a = placeAt(0, 0), b = placeAt(s.w, s.h), f = paintField(paint().doc), x0 = Math.max(f.x, a.x), y0 = Math.max(f.y, a.y), x1 = Math.min(f.x + f.w, b.x), y1 = Math.min(f.y + f.h, b.y);
  const on = (v: number, o: number, k: number) => Math.round((v - o) / k) * k + o;
  return [on((x0 + x1 - w) / 2, g.x, g.pw), on((y0 + y1 - h) / 2, g.y, g.ph)];
}
/** a picture of another program in the C64's colours, on the layer's pixels */
function pastePicture(img: Rgba): void {
  settlePaint();
  const st = paint(), g = gridNow(st), W = Math.min(img.width, 800), H = Math.min(img.height, 600), at: Grid = { w: Math.ceil(W / g.pw), h: Math.ceil(H / g.ph), pw: g.pw, ph: g.ph, x: 0, y: 0 }, px = pixelsOf(img, at, st.doc.palette), [x, y] = middle(W, H, g);
  lay([{ g: { ...at, x, y }, px }]);
}
/** (the clipboard takes its time: something can have been begun meanwhile, which is done first) */
const lay = (p: readonly Piece[]): void => pntLater.run(() => { if (paint().tool !== 'move') setPaint({ tool: 'move' }); floatPiece(p, 'paste', 'Paste'); });
export async function pasteNow(inPlace = false): Promise<void> {
  settlePaint();
  let blob: Blob | null = null;
  try { for (const i of await navigator.clipboard.read()) if (i.types.includes('image/png')) { blob = await i.getType('image/png'); break; } } catch { /* (what was copied in Paint is there all the same) */ }
  if (blob && (!copied || copied.picture)) {
    const img = await readPcPicture(new Uint8Array(await blob.arrayBuffer()), 'clipboard.png');
    if ('problem' in img) { pntUi.toast(`The picture on the clipboard could not be read: ${img.problem}`, 'warn'); return; }
    if (!copied?.picture || !isOurs(copied.picture, img)) { pastePicture(img); return; }
  }
  if (!copied) { pntUi.toast('There is nothing to paste: copy something first (Ctrl+C), here or in another program', 'info'); return; }
  // (pieces of several frames go into as many of those that are drawn in, one each; into one frame goes the one that was shown)
  const st = paint(), pieces = framesInto(st).length > 1 ? copied.pieces : [copied.pieces[copied.shown]], { g } = pieces[0], to = gridNow(st), f = paintField(st.doc), a = placeAt(0, 0), s = sight(), b = placeAt(s.w, s.h), W = g.w * g.pw, H = g.h * g.ph, seenThere = g.x + W > Math.max(f.x, a.x) && g.y + H > Math.max(f.y, a.y) && g.x < Math.min(f.x + f.w, b.x) && g.y < Math.min(f.y + f.h, b.y);
  // (where it was, if that is seen; else in the middle)
  const [x, y] = inPlace || seenThere ? [g.x, g.y] : middle(W, H, to);
  lay(pieces.map(p => ({ ...p, g: { ...p.g, x, y } })));
}

// ---- text ---------------------------------------------------------------------------------------------------------
export const useText = create<{ text: string; at: Point | null; right: boolean }>(() => ({ text: '', at: null, right: false }));
/** the letters there are: the C64's own, those Mimir comes with, and those of the computer that are on it */
export const FONTS: readonly { value: string; label: string; css?: string }[] = [
  { value: 'c64', label: 'C64, capitals' }, { value: 'c64low', label: 'C64, small letters' }, { value: 'Silkscreen', label: 'Silkscreen', css: '"Silkscreen"' },
  ...['IBM Plex Sans', 'JetBrains Mono', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Impact', 'Ink Free', 'Lucida Console', 'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Black', 'Sitka Text', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'].map(f => ({ value: f, label: f, css: `"${f}"` })),
];
let found: typeof FONTS | null = null;
/** those that the computer has: their letters are as wide as no other's */
export function fontsHere(): typeof FONTS {
  if (found) return found;
  const ctx = document.createElement('canvas').getContext('2d')!, wide = (font: string) => { ctx.font = `48px ${font}`; return ctx.measureText('mmMwWQli0123').width; }, plain = ['monospace', 'serif', 'sans-serif'].map(f => [f, wide(f)] as const);
  return found = FONTS.filter(f => !f.css || plain.some(([p, w]) => wide(`${f.css}, ${p}`) !== w));
}
/** a letter as the C64's ROM has it: its screen code */
function screenCode(ch: string, low: boolean): number | null {
  const c = ch.codePointAt(0)!;
  if (c === 64) return 0;
  if (c >= 97 && c <= 122) return c - 96;
  if (c >= 65 && c <= 90) return low ? c : c - 64;
  if (c === 91) return 27; if (c === 163) return 28; if (c === 93) return 29; if (c === 94) return 30; if (c === 95) return low ? 100 : 100;
  return c >= 32 && c <= 63 ? c : null;
}
/** A text's letters, each of their pixels one of a layer's (pw × ph of the screen's): which of w × h are letters. null: there are
 *  none, or more than a picture has room for. */
export async function textMask(t: { text: string; font: string; size: number; bold: boolean }, g: Pick<Grid, 'pw' | 'ph'>): Promise<{ w: number; h: number; on: Uint8Array } | null | { problem: string }> {
  const lines = t.text.split('\n'), low = t.font === 'c64low';
  let w = 0, h = 0, at: (px: number, py: number) => boolean;
  if (t.font === 'c64' || low) {
    const rom = await charRom();
    if (!rom?.found || !rom.bytes) return { problem: 'The C64’s letters are read from VICE’s character ROM: say where VICE is in Settings → Toolchain, or choose another font' };
    const k = Math.max(1, Math.round(t.size / 8)), bytes = rom.bytes, codes = lines.map(l => [...l].map(c => screenCode(c, low) ?? 63));
    w = Math.max(0, ...codes.map(l => l.length)) * 8 * k; h = codes.length * 8 * k;
    at = (px, py) => { const row = codes[Math.floor(py / (8 * k))], c = row?.[Math.floor(px / (8 * k))]; return c != null && ((bytes[(low ? 2048 : 0) + c * 8 + (Math.floor(py / k) & 7)] >> (7 - (Math.floor(px / k) & 7))) & 1) === 1; };
  } else {
    const font = `${t.bold ? 'bold ' : ''}${t.size}px ${FONTS.find(f => f.value === t.font)?.css ?? `"${t.font}"`}, sans-serif`;
    try { await document.fonts.load(font); } catch { /* (a font of the computer's own is there already) */ }
    const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!, high = Math.ceil(t.size * 1.3);
    ctx.font = font;
    const width = Math.ceil(Math.max(1, ...lines.map(l => ctx.measureText(l).width))) + 4;
    w = c.width = Math.max(1, Math.ceil(width / g.pw)); h = c.height = Math.max(1, Math.ceil((high * lines.length) / g.ph));
    ctx.font = font; ctx.textBaseline = 'alphabetic'; ctx.scale(1 / g.pw, 1 / g.ph); ctx.fillStyle = '#fff';
    lines.forEach((l, i) => ctx.fillText(l, 1, i * high + t.size));
    const d = ctx.getImageData(0, 0, w, h).data;
    at = (px, py) => d[(py * w + px) * 4 + 3] > 127;
  }
  if (!w || !h || w * h > 800 * 800) return null;
  const on = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (at(x, y)) on[i] = 1;
  return { w, h, on };
}
let asked = 0;
/** the text as a piece of picture, its corner at (x, y), in the colours that are drawn with */
async function textPiece(st: PaintState, text: string, x: number, y: number, right: boolean): Promise<Piece | null | { problem: string }> {
  const g = gridNow(st), two = fieldsOf(st.doc) === 2, colour = inkAt(inkOf(st, right), two), m = await textMask({ text, font: st.font, size: st.textSize, bold: st.textBold }, g);
  if (!m || 'problem' in m) return m;
  const { w, h, on } = m, px = new Uint8Array(w * h).fill(NONE), px2 = two ? new Uint8Array(w * h).fill(NONE) : null, on8 = (v: number) => (textInCells(st) ? Math.floor(v / 8) * 8 : v), at = [Math.floor((on8(x) - g.x) / g.pw), Math.floor((on8(y) - g.y) / g.ph)];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on[j * w + i]) { px[j * w + i] = colour(i + at[0], j + at[1], 0); if (px2) px2[j * w + i] = colour(i + at[0], j + at[1], 1); }
  return { g: { w, h, pw: g.pw, ph: g.ph, x: at[0] * g.pw + g.x, y: at[1] * g.ph + g.y }, px, ...(px2 ? { px2 } : {}) };
}
/** the text that is typed: it is put down where it lies as soon as anything else is done, and Undo leaves it */
const typed: Unsettled = { put: () => { endText(true); }, drop: () => { endText(false); } };
/** the text drawn anew, with the font and the colours that are chosen */
export async function drawText(): Promise<void> {
  const t = useText.getState(), st = paint(), turn = ++asked;
  if (!t.at || st.tool !== 'text') return;
  // (nothing is typed: there is nothing to see, and it is begun all the same)
  if (!t.text) { dropFloat(); settleWith(typed); return; }
  const p = await textPiece(st, t.text, t.at[0], t.at[1], t.right);
  if (turn !== asked || paint().tool !== 'text') return;
  if (p && 'problem' in p) { pntUi.toast(p.problem, 'warn'); return; }
  if (p) floatPiece([p], 'text', 'Text', typed);
}
/** the text that is typed is put down where it lies, or left */
export function endText(keep: boolean): boolean {
  if (!useText.getState().at) return false;
  asked++; settled(typed); useText.setState({ at: null, text: '' });
  if (keep) putDown(); else dropFloat();
  return true;
}
let typing: PaintPoint | null = null;
export const textHand: PaintHand = {
  down(p) {
    if (isFloating() && holdFloat(p)) { typing = p; return; }
    if (useText.getState().at) { endText(true); return; }
    settlePaint();
    if (!drawnIn()) return;
    useText.setState({ text: '', at: [p.x, p.y], right: p.right }); settleWith(typed);
  },
  move(p) { if (typing) dragFloat(p); }, up() { if (typing) { typing = null; letFloat(); } },
  cancel: () => endText(false), finish: () => endText(true),
};
