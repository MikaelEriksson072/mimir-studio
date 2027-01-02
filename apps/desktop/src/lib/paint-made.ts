/* What Convert picture made, as Paint has it (spec 10.12): a picture of its own, layers of the one that is open, or the frames of
 * one. A layer remembers the picture it came from and how that was set, and is made again from it. Pure, so that the tests run it
 * too; what the window does with it is in paint-convert.ts. */
import {
  addLayer, CHAR_MODES, colourName, CONV_FORMATS, CONV_MODES, isBlank, layerOf, matRoomFor, openPaint, PAINT_LAYERS_MAX, PAINT_MODES, paintField, paintOfBorder, paintOfChars, paintOfMat, removeLayer, withCels, type BorderMove, type ConvArea, type PaintDoc, type PaintLayer, type PaintMade, type PaintMode,
} from '@mimir/core';
import type { MadeData } from './convmade';
import type { ConvKey, ConvPrefs } from './picconv';

/** how a picture was converted: the settings, the part of it, where it lay and the colour that was see-through */
export interface ConvHow { prefs: ConvPrefs; area: ConvArea | null; move: BorderMove | null; clear: ConvKey | null }
/** a picture converted, on its way to Paint; `bytes`: the picture's own file, to be kept with the layer (null: it is not) */
export interface ToPaint { name: string; source: string; bytes: Uint8Array | null; made: MadeData; how: ConvHow; ticks?: number | null }
export type PutAs = 'new' | 'layer' | 'frames';

const CHAR_AS: Record<keyof typeof CHAR_MODES, PaintMode> = { hires: 'text', multi: 'mctext', ecm: 'ecm' };
/** as a picture of its own */
export function docOfMade(t: ToPaint): PaintDoc {
  const { made: m, name, how: { prefs } } = t, { palette } = prefs.tone, { format } = prefs.picture;
  const d = m.mat ? paintOfMat(m.mat, name, palette) : m.chars ? paintOfChars(m.chars, name, palette) : m.border ? paintOfBorder(m.border, { name, format, palette }) : openPaint(`${name}.${CONV_FORMATS[format].ext}`, m.file ?? new Uint8Array(), { palette });
  if ('problem' in d) throw new Error(d.problem);
  const made: PaintMade | null = t.bytes && { name: t.source, bytes: t.bytes, how: JSON.stringify(t.how) };
  return made ? { ...d, layers: d.layers.map(l => ({ ...l, made })) } : d;
}
/** two layers that were made of the same picture, at the same time */
const same = (a: PaintMade | undefined, b: PaintMade): boolean => !!a && a.name === b.name && a.how === b.how && a.bytes.length === b.bytes.length;
/** nothing is drawn in a layer, in any frame */
const empty = (d: PaintDoc, l: PaintLayer): boolean => d.frames.every(({ cels: { [l.id]: c } }) => !c || (isBlank(c.px) && (!c.px2 || isBlank(c.px2))));
/** something is drawn in a picture, in other layers than those made of `but` */
export const drawnIn = (d: PaintDoc, but: PaintMade | null = null): boolean => d.layers.some(l => !(but && same(l.made, but)) && !empty(d, l));
/** the settings with the colours that all of a picture shares, for what is to lie in it beside something else */
export const sharing = (p: ConvPrefs, d: PaintDoc): ConvPrefs => ({ ...p, picture: { ...p.picture, bg: d.bg }, chars: { ...p.chars, bgs: [d.bg, ...d.ext] }, ...(d.mat ? { sprites: { ...p.sprites, mc1: d.mc[0], mc2: d.mc[1], byRow: false } } : {}) });
const sized = (d: PaintDoc): string => `${d.w} × ${d.h}`;
/** As layers of a picture, over the layer `over`; or (`again`) in place of those that were made of that picture before. In a
 *  picture with nothing else in it the colours that all of it shares are the converted one's too. In an animation it is the
 *  same in every frame; made again in a layer that is not, it is in each of them, where that lay there. */
export function withMade(d: PaintDoc, over: string, t: ToPaint, again: PaintMade | null = null): { doc: PaintDoc; layer: string } | { problem: string } {
  const n = docOfMade(t), old = again ? d.layers.filter(l => same(l.made, again)) : [], rest = d.layers.filter(l => !old.includes(l)), alone = rest.every(l => empty(d, l));
  let dx = 0, dy = 0;
  if (n.mat) {
    if (d.mat) {
      if (d.mat.cols !== n.mat.cols || d.mat.rows !== n.mat.rows || d.mat.wide !== n.mat.wide || d.mat.tall !== n.mat.tall || d.mat.whole !== n.mat.whole) return { problem: `the sprites are ${n.mat.cols} × ${n.mat.rows} of ${sized(n)} pixels, and those of this picture ${d.mat.cols} × ${d.mat.rows} of ${sized(d)}` };
      if (matRoomFor({ ...d, layers: rest.length ? rest : d.layers.slice(0, 1) }) < n.layers.length - (rest.length ? 0 : 1)) return { problem: 'the VIC shows eight sprites on a line, and there is no room for these beside the others' };
    } else {
      if (PAINT_MODES[d.mode].kind === 'sprites' || d.w !== 320 || d.h !== 200 || d.sheet) return { problem: 'sprites lie over a whole screen, and this picture is a part of one' };
      if (!n.mat.whole) { dx = Math.round((320 - n.w) / 2); dy = Math.round((200 - n.h) / 2); }
    }
  } else {
    if (d.mode !== n.mode) return { problem: `it is made in another mode (${PAINT_MODES[n.mode].label}) than this picture has (${PAINT_MODES[d.mode].label})` };
    if (d.w !== n.w || d.h !== n.h || d.sheet) return { problem: `it is ${sized(n)} pixels, and this picture ${sized(d)}` };
  }
  if (rest.length + n.layers.length > PAINT_LAYERS_MAX) return { problem: `a picture has ${PAINT_LAYERS_MAX} layers at most` };
  const under = layerOf(d, over), at = old[0] ?? under, many = d.frames.length > 1;
  // (a picture with nothing in it but an empty layer: that one is drawn in)
  const into = !old.length && !n.mat && alone && under && !under.sprites && empty(d, under) ? under : null;
  let doc: PaintDoc = alone ? { ...d, bg: n.bg, bgs: n.bgs, border: n.border, ext: n.ext, mc: n.mat && d.mat ? n.mc : d.mc, side: d.side || n.side, ends: d.ends || n.ends } : n.layers.some(l => l.sprites) && !d.mat ? { ...d, side: d.side || n.side, ends: d.ends || n.ends } : d, last = at?.id ?? null, first = '';
  const before = [...old];
  for (const [i, l] of n.layers.entries()) {
    // (each takes the place of the next one of its kind that was made before)
    const k = before.findIndex(o => !!o.sprites === !!l.sprites), was = k < 0 ? null : before.splice(k, 1)[0], cel = n.frames[0].cels[l.id], name = was?.name ?? (l.sprites ? `${t.name}, sprites${n.layers.length > 2 ? ` ${i}` : ''}` : t.name);
    let id: string;
    if (into && !l.sprites) { id = into.id; doc = { ...doc, layers: doc.layers.map(x => (x.id === id ? { ...x, name, still: x.still || many, made: l.made } : x)) }; }
    else {
      const a = addLayer(doc, { name, over: last, ...(l.sprites ? { sprites: n.mat && !d.mat ? { ...l.sprites, x: dx + (n.mat.whole ? paintField(n).x : 0), y: dy + (n.mat.whole ? paintField(n).y : 0), pairs: l.sprites.pairs ?? (n.mc.length > 2 ? n.mc : [n.mc[0], n.mc[1]]) } : l.sprites } : {}) });
      id = a.id;
      doc = { ...a.doc, layers: a.doc.layers.map(x => (x.id === id ? { ...x, still: was?.still ?? many, visible: was?.visible ?? true, ...(l.made ? { made: l.made } : {}) } : x)) };
    }
    if (cel) doc = withCels(doc, id, d.frames.map(({ cels }, g) => { const c = was && l.sprites ? cels[was.id] : null; return [g, { px: cel.px, ...(cel.px2 ? { px2: cel.px2 } : {}), ...(c?.x != null ? { x: c.x } : {}), ...(c?.y != null ? { y: c.y } : {}) }]; }));
    last = id; first ||= id;
  }
  for (const l of old) doc = removeLayer(doc, l.id);
  return { doc, layer: first };
}

/** the settings that make what a picture can take in as a layer: its mode and size, its palette, and its background when there is
 *  something in it already */
export function prefsLike(p: ConvPrefs, d: PaintDoc): ConvPrefs {
  const tone = { ...p.tone, palette: d.palette };
  p = drawnIn(d) ? sharing(p, d) : { ...p, picture: { ...p.picture, bg: null } };
  if (d.mat) { const { cols, rows, wide, tall, whole } = d.mat, mc = d.layers.some(l => l.sprites?.mc); return { ...p, tone, kind: 'sprites', sprites: { ...p.sprites, cols, rows, wide, tall, whole, hires: mc ? 0 : 1, multi: mc ? 1 : 0, follow: false } }; }
  const info = PAINT_MODES[d.mode];
  if (info.char) return { ...p, tone, kind: 'chars', chars: { ...p.chars, mode: info.char, max: CHAR_MODES[info.char].max, cols: d.w / 8, rows: d.h / 8, follow: false } };
  return { ...p, tone, kind: 'picture', picture: { ...p.picture, format: d.format ?? p.picture.format, border: { ...p.picture.border, side: false, ends: false } } };
}
/** the settings the others are made with when all of them are to be frames of one picture: the colours it shares as they came out
 *  in the first one that is made (null: that one is to be made; its sprites share one pair then, and not one for each row) */
export function alike(p: ConvPrefs, first: PaintDoc | null): ConvPrefs {
  if (p.kind === 'sprites') return { ...p, sprites: { ...p.sprites, byRow: false, ...(first ? { bg: first.bg, mc1: first.mc[0], mc2: first.mc[1] } : {}) } };
  if (!first) return p;
  return p.kind === 'chars' ? { ...p, chars: { ...p.chars, bgs: [first.bg, ...first.ext] } } : { ...p, picture: { ...p.picture, bg: first.bg } };
}
/** why what these settings make can be no layer of a picture (null: it can, as far as its mode and the colours it shares say; its
 *  size is looked at when it is made). `again`: in place of the layers made of that before */
export function whyNoLayer(p: ConvPrefs, d: PaintDoc, again: PaintMade | null = null): string | null {
  const is = PAINT_MODES[d.mode].label;
  if (d.sheet) return `${d.name} is a charset`;
  if (p.kind === 'sprites') {
    if (!d.mat) return d.w === 320 && d.h === 200 ? null : `${d.name} is no whole screen: sprites lie over one`;
    const m = d.mat, s = p.sprites;
    return !s.follow && m.cols === s.cols && m.rows === s.rows && m.whole === s.whole && m.wide === s.wide && m.tall === s.tall ? null : `${d.name} has ${m.cols} × ${m.rows} sprites`;
  }
  const mode = p.kind === 'chars' ? CHAR_AS[p.chars.mode] : CONV_FORMATS[p.picture.format].mode;
  if (mode !== d.mode) return `${d.name} is ${is}`;
  // (a shared colour of its own would be one too many in every cell)
  if (!drawnIn(d, again)) return null;
  if (p.kind === 'picture') return d.mode in CONV_MODES && CONV_MODES[d.mode as keyof typeof CONV_MODES].wide && !CONV_FORMATS[p.picture.format].black && p.picture.bg !== d.bg ? `the background of ${d.name} is ${d.bg}, ${colourName(d.bg)}` : null;
  return CHAR_MODES[p.chars.mode].regs.every((_, k) => p.chars.bgs[k] === [d.bg, ...d.ext][k]) ? null : `${d.name} has shared colours of its own`;
}
