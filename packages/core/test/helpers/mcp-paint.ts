/* For the tests of Paint's MCP tools (spec 13.11): a stand-in for what the window does for a call (a font of blocks, a picture of a
 * circle, and what Paint's thread works out, done here), a picture that calls are made on one after the other, and a reader of the
 * PNGs the tools answer with. */
import {
  adjusted, backsTried, celOf, extTried, layerGrid, liftRest, mcpPaintDraw, mcpPaintEdit, newPaint, NONE, pictureInLayer, pictureInMat,
  type McpPaintEnv, type McpPaintPlan, type McpPaintState, type NewPaint, type PaintDoc, type PaintLayer, type Rgba,
} from '../../src';
import { zlibInflate } from '../../src/c64/inflate';

/** a picture of this computer's: white in the middle of a red ring, and nothing around it */
export const RING: Rgba = (() => {
  const width = 640, height = 400, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const d = Math.hypot(x - 319.5, y - 199.5), c = d < 120 ? [255, 255, 255] : d < 180 ? [136, 57, 50] : null; if (c) data.set([...c, 255], (y * width + x) * 4); }
  return { width, height, data };
})();
export const env = (own: Partial<McpPaintEnv> = {}): McpPaintEnv => ({
  brushes: [], palettes: [], fonts: ['c64', 'c64low', 'Silkscreen'],
  // (each letter a block of 6 × 7 in its cell of 8 × 8)
  text: async (o, g) => {
    const k = Math.max(1, Math.round(o.size / 8)), lines = o.text.split('\n'), w = Math.ceil((Math.max(...lines.map(l => l.length)) * 8 * k) / g.pw), h = Math.ceil((lines.length * 8 * k) / g.ph), on = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = Math.floor((x * g.pw) / k), Y = Math.floor((y * g.ph) / k), c = lines[Y >> 3]?.[X >> 3]; if (c && c !== ' ' && (X & 7) < 6 && (Y & 7) < 7) on[y * w + x] = 1; }
    return { w, h, on };
  },
  decode: async () => RING,
  inLayer: async (img, d, f, l, how) => pictureInLayer(img, d, l, f, how), inMat: async (img, d, how) => pictureInMat(img, d, how), adjusted: async (d, f, l, sel, how) => adjusted(d, f, l, sel, how),
  lift: async (d, f) => liftRest(d, f), backs: async (d, f) => backsTried(d, f), ext: async (d, f) => extTried(d, f), ...own,
});

const layerNamed = (d: PaintDoc, name?: string): PaintLayer => { const l = name == null ? d.layers[d.layers.length - 1] : d.layers.find(x => x.name === name); if (!l) throw new Error(`no layer ${name}`); return l; };
/** a layer's pixels in a part of it (in its own pixels), a text for each row, as the tools write them */
export function rows(d: PaintDoc, o: { layer?: string; frame?: number; x?: number; y?: number; w?: number; h?: number; second?: boolean } = {}): string[] {
  const l = layerNamed(d, o.layer), cel = celOf(d, o.frame ?? 0, l), g = layerGrid(d, l, cel), px = o.second ? cel.px2! : cel.px, { x = 0, y = 0, w = g.w, h = g.h } = o;
  return Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => { const v = px[(y + j) * g.w + x + i]; return v === NONE ? '.' : v.toString(16); }).join(''));
}
/** the same of a colour alone: where it is, as "x,y" */
export const where = (d: PaintDoc, colour: number, o: { layer?: string; frame?: number } = {}): Set<string> => { const out = new Set<string>(); rows(d, o).forEach((r, y) => [...r].forEach((c, x) => { if (c === colour.toString(16)) out.add(`${x},${y}`); })); return out; };

/** A picture that is drawn in and changed call by call, as the window would do it. */
export class Easel {
  st: McpPaintState;
  plan: McpPaintPlan | null = null;
  constructor(from: NewPaint | PaintDoc, readonly env_: McpPaintEnv = env()) { const doc = 'frames' in from ? from : newPaint(from); this.st = { doc, frame: 0, layer: doc.layers[doc.layers.length - 1].id, clip: -1, sel: null }; }
  get doc(): PaintDoc { return this.st.doc; }
  private async made(p: Promise<McpPaintPlan | { problems: string[] }>): Promise<McpPaintPlan> {
    const r = await p;
    if ('problems' in r) throw new Error(r.problems.join('\n'));
    this.st = { ...this.st, doc: r.doc, frame: r.frame, layer: r.layer, clip: r.clip };
    return this.plan = r;
  }
  draw(steps: unknown, more: object = {}): Promise<McpPaintPlan> { return this.made(mcpPaintDraw(this.st, { steps: Array.isArray(steps) ? steps : [steps], ...more }, this.env_)); }
  edit(steps: unknown, more: object = {}): Promise<McpPaintPlan> { return this.made(mcpPaintEdit(this.st, { steps: Array.isArray(steps) ? steps : [steps], ...more }, this.env_)); }
  /** what is wrong with a call (nothing: none) */
  async wrong(how: 'draw' | 'edit', input: unknown): Promise<string[]> { const r = await (how === 'draw' ? mcpPaintDraw : mcpPaintEdit)(this.st, Array.isArray(input) ? { steps: input } : input, this.env_); return 'problems' in r ? r.problems : []; }
}

/** every byte of a picture, so that one that is written over is found */
export const allOf = (d: PaintDoc): string => JSON.stringify(d, (_, v: unknown) => (v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v));

/** a PNG with a palette, as the tools answer with it: its size, and a pixel's colour as "#rrggbb" */
export function picture(png: Uint8Array): { w: number; h: number; at: (x: number, y: number) => string } {
  const u32 = (at: number) => ((png[at] << 24) | (png[at + 1] << 16) | (png[at + 2] << 8) | png[at + 3]) >>> 0, w = u32(16), h = u32(20), bits = png[24], parts: Uint8Array[] = [];
  let pal: Uint8Array = new Uint8Array();
  if (png[25] !== 3) throw new Error('a PNG with a palette');
  for (let p = 8; p < png.length; p += 12 + u32(p)) { const t = String.fromCharCode(...png.subarray(p + 4, p + 8)), b = png.subarray(p + 8, p + 8 + u32(p)); if (t === 'PLTE') pal = b; if (t === 'IDAT') parts.push(b); }
  const row = 1 + (bits === 4 ? (w + 1) >> 1 : w), raw = zlibInflate(Uint8Array.from(Buffer.concat(parts)), row * h);
  return { w, h, at: (x, y) => { const b = raw[y * row + 1 + (bits === 4 ? x >> 1 : x)], i = bits === 4 ? (x & 1 ? b & 15 : b >> 4) : b; return `#${Buffer.from(pal.subarray(i * 3, i * 3 + 3)).toString('hex')}`; } };
}
