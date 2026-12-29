/* A picture of characters or sprites of the library (a file of Mimir's own, spec 10.6: Mimirs bildfiler) as the app shows it:
 * whole, its charset or one of its layers alone, what is at a place of it, and the ordinary files it is exported as, those
 * Convert picture writes. Pure, so the views and the tests share it. */
import { charRgba, charsetRgba, matOwn, matRgba, matSprite, VIC_SCREEN, WHOLE_TOP, type GfxPic, type Rgba } from '@mimir/core';
import { CHAR_OUTS, charFiles, madeNames, SPRITE_OUTS, spriteFiles, type CharOut, type SpriteOut } from './convouts';
import { C64_NAMES } from './palette';

/** what is drawn of it: all of it, its charset, or one layer of its sprites (from 0, the front one) */
export type PicView = 'all' | 'set' | number;
/** the characters a row of the charset as it is drawn */
export const SET_ACROSS = 32;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const layersOf = (p: Extract<GfxPic, { kind: 'sprites' }>) => p.mat.hires + p.mat.multi;
export const picViews = (p: GfxPic): { view: PicView; label: string; title: string }[] => [
  { view: 'all', label: 'Picture', title: 'All of it, as a C64 shows it' },
  ...(p.kind === 'chars' ? [{ view: 'set' as const, label: 'Charset', title: `Its ${plural(p.pic.chars.length / 8, 'character')}, each in the colours of the first cell that has it` }]
    : layersOf(p) > 1 ? Array.from({ length: layersOf(p) }, (_, k) => ({ view: k, label: `Layer ${k + 1}`, title: `The ${k < p.mat.hires ? 'hires' : 'multicolour'} sprites of layer ${k + 1} alone${k ? '' : ', the one in front'}` })) : []),
];
export function picImage(p: GfxPic, view: PicView): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } {
  const r: Rgba = p.kind === 'chars' ? (view === 'set' ? charsetRgba(p.pic, 'pepto', SET_ACROSS) : charRgba(p.pic)) : matRgba(p.mat, 'pepto', typeof view === 'number' ? view : null);
  return { width: r.width, height: r.height, rgba: new Uint8ClampedArray(r.data) };
}

const MODE = { hires: 'hires', multi: 'multicolour', ecm: 'extended colour' } as const;
/** "40 × 25 characters, multicolour, 211 in the set"; "4 × 9 sprites in 2 layers, hires over multicolour" */
export function picWhat(p: GfxPic): string {
  if (p.kind === 'chars') return `${p.pic.cols} × ${p.pic.rows} characters, ${MODE[p.pic.mode]}, ${p.pic.chars.length / 8} in the set`;
  const m = p.mat, n = layersOf(p), big = [m.wide ? 'wide' : '', m.tall ? 'high' : ''].filter(Boolean).join(' and as ');
  return `${m.cols} × ${m.rows} sprites${n > 1 ? ` in ${n} layers` : ''}, ${[m.hires ? 'hires' : '', m.multi ? 'multicolour' : ''].filter(Boolean).join(' over ')}${big ? `, twice as ${big}` : ''}${m.whole ? ', over the whole screen' : ''}`;
}

/** What is at a place of the picture as it is drawn: the character or the sprite, where its bytes are, and its colour. */
export interface PicSpot { title: string; at: number; bytes: Uint8Array; color: string }
export function picSpot(p: GfxPic, view: PicView, x: number, y: number): PicSpot | null {
  const hex = (v: number) => `$${v.toString(16).padStart(2, '0')}`;
  if (p.kind === 'chars') {
    const c = p.pic, mask = c.mode === 'ecm' ? 63 : 255, cx = Math.floor(x / 8), cy = Math.floor(y / 8), across = view === 'set' ? SET_ACROSS : c.cols;
    if (cx < 0 || cy < 0 || cx >= across || (view !== 'set' && cy >= c.rows)) return null;
    // (in the charset: its first cell of the picture, whose colour it is drawn in)
    const k = view === 'set' ? cy * across + cx : c.screen[cy * across + cx] & mask, cell = view === 'set' ? c.screen.findIndex(v => (v & mask) === k) : cy * across + cx;
    if (k * 8 >= c.chars.length) return null;
    const col = cell < 0 ? null : c.color[cell], used = c.screen.reduce((n, v) => n + ((v & mask) === k ? 1 : 0), 0);
    const own = col == null ? 'in no cell' : c.mode === 'multi' ? `${C64_NAMES[col & 7]}, ${col & 8 ? 'multicolour' : 'hires'}` : C64_NAMES[col];
    return { title: view === 'set' ? `Char ${hex(k)}, ${plural(used, 'cell')}` : `Row ${cy + 1}, column ${cx + 1}: char ${hex(k)}${c.mode === 'ecm' ? ` on background ${c.screen[cell] >> 6}` : ''}`, at: k * 8, bytes: c.chars.subarray(k * 8, k * 8 + 8), color: own };
  }
  const m = p.mat, kx = m.wide ? 2 : 1, ky = m.tall ? 2 : 1, px = Math.floor(x / kx), py = Math.floor((y + (m.whole ? VIC_SCREEN.firstLine - WHOLE_TOP : 0)) / ky), col = Math.floor(px / 24), row = Math.floor(py / 21);
  if (px < 0 || py < 0 || col >= m.cols || row >= m.rows) return null;
  // (the one that draws there, the front one first; none does: the front one of the place)
  const drawsAt = (layer: number) => { const b = m.sprites[matSprite(m, layer, row, col) * 64 + (py % 21) * 3 + ((px % 24) >> 3)], i = px & 7; return layer < m.hires ? ((b >> (7 - i)) & 1) !== 0 : ((b >> (6 - (i & 6))) & 3) !== 0; };
  const all = Array.from({ length: layersOf(p) }, (_, k) => k), layer = typeof view === 'number' ? view : all.find(drawsAt) ?? 0, n = matSprite(m, layer, row, col);
  return { title: `Row ${row + 1}, column ${col + 1}${all.length > 1 ? `, layer ${layer + 1}` : ''}: sprite ${hex(n)}`, at: n * 64, bytes: m.sprites.subarray(n * 64, n * 64 + 64), color: `${C64_NAMES[matOwn(m, n)]}, ${layer < m.hires ? 'hires' : 'multicolour'}` };
}

/** what it can be exported as, Convert picture's choices; `layer`: the sprites of the layer that is shown */
export type PicOut = CharOut | SpriteOut | 'layer';
export const picOuts = (p: GfxPic, view: PicView): { value: PicOut; label: string; what: string; exts: readonly string[] }[] => [
  ...(p.kind === 'chars' ? CHAR_OUTS : SPRITE_OUTS),
  ...(p.kind === 'sprites' && typeof view === 'number' ? [{ value: 'layer' as const, label: `Layer ${view + 1} alone (.spr)`, what: 'the sprites of the layer that is shown, 64 bytes each, row by row', exts: ['spr'] }] : []),
];
/** the files of it with their names, the one that is named first */
export function picFiles(p: GfxPic, out: PicOut, view: PicView, name: string): { name: string; bytes: Uint8Array }[] {
  const exts = picOuts(p, view).find(o => o.value === out)!.exts, first = `${name}${out === 'layer' ? ` layer ${Number(view) + 1}` : ''}.${exts[0]}`;
  if (p.kind === 'sprites' && out === 'layer') { const m = p.mat, each = m.cols * m.rows * 64, k = Number(view); return [{ name: first, bytes: m.sprites.slice(k * each, (k + 1) * each) }]; }
  const got = p.kind === 'sprites' ? spriteFiles(p.mat, out as SpriteOut, name) : charFiles(p.pic, out as CharOut, name), names = madeNames(first, exts);
  return got.map((f, i) => ({ name: names[i], bytes: f.bytes }));
}
