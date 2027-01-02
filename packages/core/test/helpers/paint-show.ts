/* Pictures of Paint's (spec 10.12) for the tests of the programs that show them: noise that the cells have the colours for, sprites
 * in layers over it, frames; and what the whole screen should be, held against what a C64 shows. */
import { AsmC64, FRAME_CYCLES } from '../../src/asm-c64';
import { checkAsm } from '../../src/asm-project';
import { BORDERED } from '../../src/c64/border-plan';
import { matLeft, matTop } from '../../src/c64/sprite-mat';
import { addFrame, addLayer, compile, layerOf, newPaint, NONE, paintView, playOrder, withCel, type PaintDoc, type PaintShow, type PaintSprites } from '../../src/paint';
import { findC64Roms } from '../../src/node';
import type { ScriptLang } from '../../src/types';

export const roms = findC64Roms();
const { width: W, height: H } = BORDERED;
/** numbers that are the same each time */
export function chance(seed: number) {
  let a = seed >>> 0;
  const f = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { f, n: (k: number) => Math.floor(f() * k), some: (p: number) => f() < p };
}
export type Chance = ReturnType<typeof chance>;

/** every cell drawn with the colours it has room for (`hold`: so much of them) */
export function noise(d: PaintDoc, r: Chance, hold = 1): Uint8Array {
  const wide = d.mode === 'mc', cw = wide ? 4 : 8, w = d.w / (8 / cw), px = new Uint8Array(w * d.h).fill(NONE);
  for (let cy = 0; cy < d.h / 8; cy++) for (let cx = 0; cx < d.w / 8; cx++) {
    if (!r.some(hold)) continue;
    const inks = wide ? [d.bg, r.n(16), r.n(16), r.n(16)] : d.mode === 'hires' ? [r.n(16), r.n(16)] : [d.bg, r.n(16)], tile = r.n(65536);
    for (let y = 0; y < 8; y++) for (let x = 0; x < cw; x++) px[(cy * 8 + y) * w + cx * cw + x] = inks[((tile >> ((y * 3 + x) & 15)) & 1) | (wide ? (x & 1) << 1 : 0)];
  }
  return px;
}
/** the sprites of a layer, each in a colour of its own (and the two shared ones) */
export function dots(d: PaintDoc, id: string, r: Chance): Uint8Array {
  const s = layerOf(d, id)!.sprites!, cw = s.mc ? 12 : 24, w = s.cols * cw, px = new Uint8Array(w * s.rows * 21).fill(NONE);
  for (let k = 0; k < s.cols * s.rows; k++) {
    const col = k % s.cols, row = (k - col) / s.cols, own = r.n(16);
    for (let y = 0; y < 21; y++) for (let x = 0; x < cw; x++) if (r.some(0.8)) px[(row * 21 + y) * w + col * cw + x] = s.mc ? [d.mc[0], own, d.mc[1]][r.n(3)] : own;
  }
  return px;
}
/** one more layer of sprites with something in each: its name and what it has that is not one hires sprite in the corner */
export function over(d: PaintDoc, r: Chance, o: Partial<PaintSprites>, name = 'Sprites'): PaintDoc {
  const a = addLayer(d, { name, sprites: { x: 0, y: 0, cols: 1, rows: 1, mc: false, wide: false, tall: false, behind: false, ...o } }) as { doc: PaintDoc; id: string };
  return withCel(a.doc, 0, a.id, { px: dots(a.doc, a.id, r) });
}
/** `n` frames like the first, each `ticks` long, and what `each` makes of frame f */
export function frames(d: PaintDoc, n: number, ticks: number, each: (d: PaintDoc, f: number) => PaintDoc): PaintDoc {
  let out = addFrame(d, 1, 0, n - 1);
  for (let f = 1; f < n; f++) out = each(out, f);
  return { ...out, frames: out.frames.map(f => ({ ...f, ticks })) };
}

/** The whole screen with its borders as Paint shows frame `f` (of two pictures shown in turn: both). */
export function screens(d: PaintDoc, f = 0): Uint8Array[] {
  const v = paintView(d, compile(d, f)), { field } = v;
  if (field.w === W && field.h === H) return v.b ? [v.a, v.b] : [v.a];
  const out = new Uint8Array(W * H).fill(d.mat ? d.bg : d.border), { left, top } = BORDERED;
  if (!d.mat) for (let y = top; y < top + 200; y++) out.fill(d.bg, y * W + left, y * W + left + 320);
  const x0 = d.mat ? matLeft(d.mat) + 8 : left + Math.floor((40 - d.w / 8) / 2) * 8, y0 = d.mat ? matTop(d.mat) - 16 : top + Math.floor((25 - d.h / 8) / 2) * 8;
  for (let y = 0; y < field.h; y++) out.set(v.a.subarray(y * field.w, (y + 1) * field.w), (y0 + y) * W + x0);
  // (what a mat has beside the screen is behind the border)
  if (d.mat) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < left || x >= left + 320 || y < top || y >= top + 200) out[y * W + x] = d.bg;
  return [out];
}
/** how many pixels are not as they should be, and the first of them */
export function differing(got: Uint8Array, want: Uint8Array): { n: number; at: string } {
  let n = 0, at = '';
  for (let i = 0; i < want.length; i++) if (got[i] !== want[i] && n++ < 5) at += ` (${i % W}, line ${Math.floor(i / W) + 16}) ${got[i]} for ${want[i]}`;
  return { n, at };
}

/** instructions of two to seven cycles, round and round: an interrupt comes as late as it can (they write to the text screen, which
 *  is not shown) */
const BUSY = ['loop:', 'inc $0400', 'inc $04ff,x', 'nop', 'lda ($fb),y', 'bit $00', 'jsr sub', 'lda $0523,x', 'pha', 'pla', 'asl $0401,x', 'inx', 'jmp loop', 'sub:', 'iny', 'rts'].map(l => (l.endsWith(':') ? l : `        ${l}`)).join('\n');
/** the source with the program busy while the picture is shown, and not waiting for a key */
export const busy = (text: string): string => { const at = '        jsr pic_show\n        rts'; if (text.split(at).length !== 2) throw new Error('the call of pic_show is not there'); return text.replace(at, () => `        jsr pic_on\n${BUSY}`); };
/** the C64 with the source's program started */
export function started(text: string, lang: ScriptLang = 'kickass'): AsmC64 {
  const c = checkAsm({ 'main.asm': text }, 'main.asm', lang);
  if (!c.ok) throw new Error(c.problems.slice(0, 4).map(p => `${p.line}: ${p.msg}: ${text.split('\n')[p.line - 1]}`).join('; '));
  return new AsmC64(c, { roms: roms! });
}
/** keys typed on it: where the KERNAL keeps them until they are read */
export function typed(m: AsmC64, keys: string): void { const { ram } = m.m; [...keys].forEach((k, i) => { ram[0x277 + i] = k.charCodeAt(0); }); ram[0xc6] = keys.length; }

/** Each picture the C64 shows for `n` fiftieths of a second: the place in `list` of the one it is, or -1. */
export function seen(m: AsmC64, list: readonly Uint8Array[], n: number, off = 0): number[] {
  return Array.from({ length: n }, () => { m.runFor(FRAME_CYCLES, null); const p = m.picture().pixels; return list.findIndex(w => differing(p, w).n <= off); });
}
/** those after each other that are the same as one, with how many there were */
export const runs = (list: readonly number[]): [number, number][] => list.reduce<[number, number][]>((out, v) => { const l = out[out.length - 1]; if (l && l[0] === v) l[1]++; else out.push([v, 1]); return out; }, []);
/** An animation played: whether every frame is seen in its turn and as long as it should (the first and the last of what was looked
 *  at can be cut short). '' when it is so. */
export function playsRight(d: PaintDoc, made: PaintShow, rounds = 2): string {
  const order = playOrder(d, null).frames, list = order.map(f => screens(d, f)[0]), m = started(busy(made.source('kickass')));
  m.runFor(FRAME_CYCLES * 6, null);
  const got = runs(seen(m, list, order.reduce((n, f) => n + d.frames[f].ticks, 0) * rounds + 2, made.off)), said = got.map(([f, n]) => `${f < 0 ? '?' : f + 1}×${n}`).join(' ');
  for (let k = 1; k < got.length; k++) if (got[k][0] !== (got[k - 1][0] + 1) % order.length) return `in another order: ${said}`;
  for (const [f, n] of got.slice(1, -1)) if (n !== d.frames[order[f]].ticks) return `not as long as it should be: ${said}`;
  return got.length > order.length ? '' : `not all of them: ${said}`;
}

/** the upper, the lower and the side borders open */
export const BORDERS = { side: true, ends: true } as const;
/** Still pictures of every kind that is shown in a way of its own; the last: what the program says when it cannot show all of it as
 *  it is. */
export function stills(): [name: string, d: PaintDoc, off?: string][] {
  const r = chance(11), of = (mode: PaintDoc['mode'], more: Partial<PaintDoc> = {}, o: object = {}): PaintDoc => { const d = { ...newPaint({ mode, name: 'still', bg: 3, border: 6, ...o }), ...more }; return d.mat ? d.layers.reduce((n, l) => withCel(n, 0, l.id, { px: dots(n, l.id, r) }), d as PaintDoc) : withCel(d, 0, 'l1', { px: noise(d, r, d.mode === 'ecm' ? 0.04 : d.mode === 'text' ? 0.2 : 1) }); };
  return [
    ['two layers of sprites over a hires picture, each sprite one of the eight', over(over(of('hires'), r, { x: 40, y: 40, cols: 2, rows: 2, mc: true }), r, { x: 52, y: 50, cols: 2 })],
    ['sprites behind a multicolour picture, twice as wide and high', over(of('mc'), r, { x: 120, y: 60, cols: 2, rows: 2, mc: true, wide: true, tall: true, behind: true })],
    ['four across and five down: the same ones further down', over(of('mc'), r, { x: 31, y: 20, cols: 4, rows: 5, mc: true })],
    ['two layers that begin on other lines', over(over(of('hires'), r, { x: 31, y: 20, cols: 3, rows: 4 }), r, { x: 200, y: 29, cols: 3, rows: 3, mc: true })],
    ['in the upper and the lower border', over(over(of('mc', { ends: true }), r, { x: 20, y: -34, cols: 6, mc: true }), r, { x: 90, y: 196, cols: 5, rows: 1, tall: true })],
    ['in the side border, three rows of them', over(of('mc', { side: true }), r, { x: -30, y: 60, cols: 2, rows: 3, mc: true })],
    ['all round, a hires picture', over(over(of('hires', BORDERS), r, { x: 300, y: 125, cols: 2, rows: 4, mc: true }), r, { x: -20, y: -30, cols: 1, rows: 3, tall: true })],
    ['high ones at the very bottom, which go on over the frame\'s end', over(over(of('hires', BORDERS), r, { x: 100, y: 107, cols: 2, rows: 3, tall: true }), r, { x: 180, y: 27, cols: 2, rows: 2 })],
    ['a screen of characters with four backgrounds, sprites over it', over(of('ecm'), r, { x: 60, y: 30, cols: 2, rows: 3 })],
    ['a small screen of characters, in the middle', of('text', {}, { cols: 11, rows: 7 })],
    ['a mat of sprites in two layers', of('sprites', {}, { cols: 4, rows: 3, hires: 1, multi: 1 })],
    ['a mat over the whole screen', of('sprites', {}, { whole: true, tall: true })],
    ['more than there is time for: the side border stays closed on some lines', over(over(of('hires', { side: true }), r, { x: 237, y: 52, cols: 4, rows: 4 }), r, { x: 57, y: 60, cols: 4, rows: 3 }), 'The side border stays closed on'],
    ['more colours than there is time for between two rows', over(of('mc'), r, { x: 10, y: 20, cols: 8, rows: 4, mc: true, wide: false }), 'have the nearest colour there is'],
  ];
}
