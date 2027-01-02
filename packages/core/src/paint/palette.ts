/* =====================================================================
 * Palettes in Paint (spec 10.12): the C64's sixteen colours as other ones, read from and written to the files that programs
 * have them in, and what the colours are to each other: which is a shade lighter, and which two make a third.
 *
 * A C64 Ultimate takes VICE's palette file (.vpl): sixteen lines of red, green and blue as hexadecimal numbers, and lines that
 * begin with #. So does VICE.
 * ===================================================================== */
import { C64_RGB, type Rgba } from '../c64/rgb-picture';
import { C64_COLOR_NAMES } from '../script-screen';
import { clamp01, CONV_BASE, CONV_PALETTES, ctxOf, enc, LIN, ownPalette, type Colors16, type ConvPalette, type Ctx } from '../c64/picture-convert';

export interface PaintPalette { name: string; rgb: Colors16 }
/** the palettes there always are */
export const PAINT_PALETTES: readonly { id: 'pepto' | 'colodore'; name: string }[] = [{ id: 'pepto', name: 'Pepto' }, { id: 'colodore', name: 'Colodore' }];
/** a palette's name in a document: one of Mimir's, or one of its own */
export const paletteId = (p: PaintPalette): ConvPalette => { for (const k of PAINT_PALETTES) if (p.rgb.every((c, i) => c.every((v, j) => v === CONV_PALETTES[k.id].rgb[i][j]))) return k.id; return ownPalette(p.rgb); };

const hex = (v: number) => v.toString(16).padStart(2, '0');
export const rgbHex = (c: readonly number[]): string => `#${c.map(hex).join('')}`;
export function hexColour(s: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const t = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1];
  return [0, 2, 4].map(i => parseInt(t.slice(i, i + 2), 16)) as [number, number, number];
}

// ---- files --------------------------------------------------------------------------------------------------------
export type PaletteFormat = 'vpl' | 'gpl' | 'pal' | 'act' | 'hex';
export const PALETTE_FORMATS: readonly { value: PaletteFormat; label: string }[] = [
  { value: 'vpl', label: 'VICE and the C64 Ultimate (.vpl)' }, { value: 'gpl', label: 'GIMP, Aseprite, Krita (.gpl)' }, { value: 'pal', label: 'Paint Shop Pro, GrafX2 (.pal)' }, { value: 'act', label: 'Photoshop (.act)' }, { value: 'hex', label: 'Lospec (.hex)' },
];
/** The palette as a file. */
export function writePalette(p: PaintPalette, format: PaletteFormat): Uint8Array {
  const text = (lines: string[], end = '\n') => new TextEncoder().encode(lines.join(end) + end), name = p.name.replace(/[^\x20-\x7e]/g, '?');
  const c = Array.from({ length: 16 }, (_, i) => p.rgb[i].map(v => Math.max(0, Math.min(255, Math.round(v)))));
  if (format === 'vpl') return text(['#', '# VICE Palette file', `# ${name}`, '#', '# Syntax:', '# Red Green Blue', '#', ...c.flatMap((v, i) => [`# ${C64_COLOR_NAMES[i]}`, v.map(k => hex(k).toUpperCase()).join(' ')])]);
  if (format === 'gpl') return text(['GIMP Palette', `Name: ${name}`, 'Columns: 8', '#', ...c.map((v, i) => `${v.map(k => String(k).padStart(3)).join(' ')}\t${C64_COLOR_NAMES[i]}`)]);
  if (format === 'pal') return text(['JASC-PAL', '0100', '16', ...c.map(v => v.join(' '))], '\r\n');
  if (format === 'hex') return text(c.map(v => v.map(hex).join('')));
  const out = new Uint8Array(772);
  c.forEach((v, i) => out.set(v, i * 3));
  out.set([0, 16, 0xff, 0xff], 768);
  return out;
}
/** The palette a file has, or why it has none. */
export function readPalette(file: string, bytes: Uint8Array): PaintPalette | { problem: string } {
  const ext = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase() ?? '', name = file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Palette';
  const made = (list: number[][], n = name): PaintPalette | { problem: string } => {
    if (list.length < 16) return { problem: `it has ${list.length ? `${list.length} colour${list.length === 1 ? '' : 's'}` : 'no colours'}, and a C64 has 16` };
    return { name: n, rgb: list.slice(0, 16).map(c => [c[0], c[1], c[2]] as const) };
  };
  if (ext === 'act' || ((bytes.length === 768 || bytes.length === 772) && !['vpl', 'gpl', 'pal', 'hex', 'txt'].includes(ext))) {
    if (bytes.length !== 768 && bytes.length !== 772) return { problem: 'it is not as long as a Photoshop palette is' };
    return made(Array.from({ length: 16 }, (_, i) => [...bytes.subarray(i * 3, i * 3 + 3)]));
  }
  if (bytes.length > 65536) return { problem: 'it is too large for a palette' };
  const lines = new TextDecoder('utf-8').decode(bytes).split(/\r\n|\r|\n/), head = lines[0].trim();
  if (/^GIMP Palette/i.test(head)) {
    const named = lines.find(l => /^Name:/i.test(l))?.replace(/^Name:\s*/i, '').trim();
    return made(lines.slice(1).flatMap((l) => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)/.exec(l); return m ? [[+m[1], +m[2], +m[3]].map(v => Math.min(255, v))] : []; }), named || name);
  }
  if (/^JASC-PAL/i.test(head)) return made(lines.slice(3).flatMap((l) => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)/.exec(l); return m ? [[+m[1], +m[2], +m[3]].map(v => Math.min(255, v))] : []; }));
  /* VICE's: three hexadecimal numbers a line (and one more in older ones), what follows a # is a comment */
  const rows = lines.map(l => l.replace(/#.*$/, '').trim()).filter(Boolean), vice = rows.map(l => /^([0-9a-f]{1,2})[\s,]+([0-9a-f]{1,2})[\s,]+([0-9a-f]{1,2})(?:[\s,]+[0-9a-f]{1,2})?$/i.exec(l));
  if (rows.length && vice.every(m => m)) return made(vice.map(m => [1, 2, 3].map(k => parseInt(m![k], 16))));
  /* one colour a line, as in a web page (with a # or ;; before it: Lospec, paint.net) */
  const plain = lines.map(l => l.trim()).filter(l => l && !l.startsWith(';')).map(l => /^#?(?:ff)?([0-9a-f]{6})$/i.exec(l));
  if (plain.length && plain.every(m => m)) return made(plain.map(m => hexColour(m![1])!));
  return { problem: 'it is no palette that Mimir knows: VICE (.vpl), GIMP (.gpl), JASC (.pal), Photoshop (.act) or a colour a line (.hex)' };
}

// ---- what the colours are to each other ---------------------------------------------------------------------------
const spaces = new Map<ConvPalette, Ctx>();
/** a palette as its colours are seen: see picture-convert.ts */
export function paletteSpace(p: ConvPalette): Ctx {
  let c = spaces.get(p);
  if (!c) { c = ctxOf({ ...CONV_BASE, palette: p }); if (spaces.size > 20) spaces.clear(); spaces.set(p, c); }
  return c;
}
/** how bright a colour is seen: 0 black, 1 white */
export const brightness = (p: ConvPalette, c: number): number => paletteSpace(p).P[c * 3];
/** the colours from the darkest to the brightest */
export const byBrightness = (p: ConvPalette): number[] => Array.from({ length: 16 }, (_, i) => i).sort((a, b) => brightness(p, a) - brightness(p, b) || a - b);
/** The colour that is a shade lighter than `c` (`way` 1) or darker (-1): the next one in brightness, but sooner one of its
 *  own kind than one that is nearer and of another. null: there is none. */
export function shadeOf(p: ConvPalette, c: number, way: 1 | -1): number | null {
  const { P } = paletteSpace(p), L = P[c * 3], grey = (k: number) => Math.hypot(P[k * 3 + 1], P[k * 3 + 2]) < 0.04;
  let best: number | null = null, least = Infinity;
  for (let k = 0; k < 16; k++) {
    const d = (P[k * 3] - L) * way;
    if (k === c || d < 0.02) continue;
    // (a grey keeps to the greys, and a colour to those around it; black and white are the ends of both)
    const end = P[k * 3] < 0.06 || P[k * 3] > 0.97, turned = grey(c) || grey(k) ? 0 : Math.abs(Math.atan2(P[c * 3 + 1] * P[k * 3 + 2] - P[c * 3 + 2] * P[k * 3 + 1], P[c * 3 + 1] * P[k * 3 + 1] + P[c * 3 + 2] * P[k * 3 + 2])) / (Math.PI / 3);
    const cost = d + 0.3 * turned * turned + (grey(c) !== grey(k) && !end ? 0.25 : end ? 0.1 : 0);
    if (cost < least) { least = cost; best = k; }
  }
  return best;
}
/** the C64's own colours in the rows its painters have them in, from dark to light */
const ROWS: readonly (readonly number[])[] = [[0, 11, 12, 15, 1], [0, 9, 2, 8, 10, 7, 1], [0, 6, 14, 3, 13, 1], [0, 11, 5, 13, 1], [0, 6, 4, 10, 15, 1]], ROW_OF = [0, 0, 1, 2, 4, 3, 2, 1, 1, 1, 1, 0, 0, 3, 2, 0];
const ramps = new Map<string, readonly number[]>();
/** The shades of a colour, from the darkest to the lightest, with the colour itself: the C64's as its painters have them, those
 *  of a palette of somebody's own as they are seen. */
export function rampOf(p: ConvPalette, c: number): readonly number[] {
  if (p[0] !== '#') return ROWS[ROW_OF[c & 15]];
  const key = `${p}|${c}`;
  let r = ramps.get(key);
  if (!r) {
    const made = [c];
    for (let k = shadeOf(p, c, -1); k != null && !made.includes(k); k = shadeOf(p, k, -1)) made.unshift(k);
    for (let k = shadeOf(p, c, 1); k != null && !made.includes(k); k = shadeOf(p, k, 1)) made.push(k);
    r = made;
    if (ramps.size > 400) ramps.clear();
    ramps.set(key, r);
  }
  return r;
}
/** the colour `n` shades lighter (below 0: darker), as far as there are any: of `row`, when it has the colour, else of its own */
export const shaded = (p: ConvPalette, c: number, n: number, row?: readonly number[] | null): number => { const r = row?.includes(c) ? row : rampOf(p, c), i = r.indexOf(c); return r[Math.max(0, Math.min(r.length - 1, i + n))]; };
/** Two colours that make another together: how it looks, and how far apart in brightness they are (two pictures shown in turn
 *  flicker by that much, and dots are seen as dots) */
export interface PaintMix { a: number; b: number; rgb: [number, number, number]; apart: number }
/** all the mixes of two colours, those that are least seen as two first */
export function paintMixes(p: ConvPalette): PaintMix[] {
  const { P, L } = paletteSpace(p), out: PaintMix[] = [];
  for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) out.push({ a, b, apart: Math.abs(P[a * 3] - P[b * 3]), rgb: [0, 1, 2].map(k => Math.round(enc((L[a * 3 + k] + L[b * 3 + k]) / 2) * 255)) as [number, number, number] });
  return out.sort((x, y) => x.apart - y.apart || x.a - y.a || x.b - y.b);
}
/** the colour of a palette nearest to one of this computer's */
export function nearestColour(p: ConvPalette, r: number, g: number, b: number): number {
  const s = paletteSpace(p), v = new Float32Array(3);
  s.space(LIN[r], LIN[g], LIN[b], v, 0);
  let best = 0, least = Infinity;
  for (let k = 0; k < 16; k++) { const d = (s.P[k * 3] - v[0]) ** 2 + (s.P[k * 3 + 1] - v[1]) ** 2 + (s.P[k * 3 + 2] - v[2]) ** 2; if (d < least) { least = d; best = k; } }
  return best;
}

// ---- a palette changed --------------------------------------------------------------------------------------------
/** all -1 to 1, 0 as it is; `hue` in turns, -0.5 to 0.5 */
export interface PaletteTone { brightness: number; contrast: number; saturation: number; gamma: number; hue: number; warmth: number }
export const PALETTE_TONE: PaletteTone = { brightness: 0, contrast: 0, saturation: 0, gamma: 0, hue: 0, warmth: 0 };
export function tonedPalette(rgb: Colors16, t: PaletteTone): Colors16 {
  const g = Math.pow(2, -t.gamma), k = t.contrast >= 0 ? 1 + 2 * t.contrast : 1 + t.contrast, s = t.saturation >= 0 ? 1 + 2 * t.saturation : 1 + t.saturation, cos = Math.cos(t.hue * 2 * Math.PI), sin = Math.sin(t.hue * 2 * Math.PI);
  return rgb.map((c) => {
    const [r, gr, b] = c.map(v => Math.pow(v / 255, g)), y = 0.299 * r + 0.587 * gr + 0.114 * b, u = (b - y) * 0.492, v = (r - y) * 0.877, u2 = (u * cos - v * sin) * s - t.warmth * 0.06, v2 = (u * sin + v * cos) * s + t.warmth * 0.06, y2 = (y - 0.5) * k + 0.5 + t.brightness * 0.5;
    return [y2 + v2 / 0.877, y2 - 0.39465 * u2 - 0.5806 * v2, y2 + u2 / 0.492].map(x => Math.round(clamp01(x) * 255)) as unknown as readonly [number, number, number];
  });
}
/** Sixteen colours for a picture of this computer's: those most of it is near (k-means, as the eye sees them), each in the
 *  place of the C64's colour it is most like, so that what is called red is still the reddest. In a picture with fewer colours
 *  the other places keep those they have (`base`). */
export function paletteFrom(img: Rgba, base: Colors16 = C64_RGB, n = 16): Colors16 {
  const s = paletteSpace('pepto'), step = Math.max(1, Math.floor(Math.sqrt((img.width * img.height) / 12000))), pts: number[] = [], v = new Float32Array(3);
  for (let y = 0; y < img.height; y += step) for (let x = 0; x < img.width; x += step) { const i = (y * img.width + x) * 4; if (img.data[i + 3] < 128) continue; s.space(LIN[img.data[i]], LIN[img.data[i + 1]], LIN[img.data[i + 2]], v, 0); pts.push(v[0], v[1], v[2], img.data[i], img.data[i + 1], img.data[i + 2]); }
  const m = pts.length / 6;
  if (!m) return base;
  /* begun with the points furthest from those there are */
  const at: number[][] = [];
  const far = new Float64Array(m).fill(Infinity);
  let next = 0;
  for (let i = 1; i < m; i++) if (pts[i * 6] < pts[next * 6]) next = i;
  for (let k = 0; k < n; k++) {
    at.push(pts.slice(next * 6, next * 6 + 3));
    let most = -1;
    for (let i = 0; i < m; i++) { const d = (pts[i * 6] - at[k][0]) ** 2 + (pts[i * 6 + 1] - at[k][1]) ** 2 + (pts[i * 6 + 2] - at[k][2]) ** 2; if (d < far[i]) far[i] = d; if (far[i] > most) { most = far[i]; next = i; } }
    // (it has no more colours than these)
    if (most < 1e-9) break;
  }
  n = at.length;
  let rgb: number[][] = [];
  for (let round = 0; round < 12; round++) {
    const sum = at.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < m; i++) { let b = 0, least = Infinity; for (let k = 0; k < n; k++) { const d = (pts[i * 6] - at[k][0]) ** 2 + (pts[i * 6 + 1] - at[k][1]) ** 2 + (pts[i * 6 + 2] - at[k][2]) ** 2; if (d < least) { least = d; b = k; } } const q = sum[b]; for (let j = 0; j < 6; j++) q[j] += pts[i * 6 + j]; q[6]++; }
    sum.forEach((q, k) => { if (q[6]) at[k] = [q[0] / q[6], q[1] / q[6], q[2] / q[6]]; });
    rgb = sum.map((q, k) => (q[6] ? [q[3] / q[6], q[4] / q[6], q[5] / q[6]].map(Math.round) : rgb[k] ?? [0, 0, 0]));
  }
  /* each to a place: the pair that is most alike first */
  const own = base.map((c) => { const o = new Float32Array(3); s.space(LIN[c[0]], LIN[c[1]], LIN[c[2]], o, 0); return [...o]; }), pairs: [number, number, number][] = [], out = base.map(c => c);
  for (let a = 0; a < 16; a++) for (let b = 0; b < n; b++) pairs.push([(own[a][0] - at[b][0]) ** 2 + (own[a][1] - at[b][1]) ** 2 + (own[a][2] - at[b][2]) ** 2, a, b]);
  const taken = new Set<number>(), used = new Set<number>();
  for (const [, a, b] of pairs.sort((x, y) => x[0] - y[0])) if (!taken.has(a) && !used.has(b)) { taken.add(a); used.add(b); out[a] = rgb[b] as unknown as readonly [number, number, number]; }
  return out;
}
/** a name for a file on the C64 Ultimate: 30 characters at most with its extension (firmware's own limit), none that FTP or a FAT
 *  disk would not take */
export const ultimatePaletteFile = (name: string): string => `${(name.normalize('NFKD').replace(/[^A-Za-z0-9 ._-]/g, '').replace(/\s+/g, '_').replace(/^[._-]+/, '').slice(0, 26) || 'palette').toLowerCase()}.vpl`;
