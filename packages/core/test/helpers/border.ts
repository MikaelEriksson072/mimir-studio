/* Pictures with sprites in their borders for the tests (asm-border.ts), made so that a write a cycle off is seen. */
import { borderPlan, endsAt, wholePlan, type BorderLayers, type BorderPlan, type BorderShape, type BorderStrip } from '../../src/c64/border-plan';
import type { BorderPicture } from '../../src/c64/picture-border';
import { convertPicture, type ConvPicture } from '../../src/c64/picture-convert';
import { matPixels, type SpriteMat } from '../../src/c64/picture-sprites';
import { BORDERED, WHOLE_TOP } from '../../src/c64/border-plan';
import { colourfulPicture } from './picture';

export const borderStripOf = (layers: BorderLayers, wide: boolean, tall = false): BorderStrip => ({ layers, wide, tall });
/** a shape, its rows around the pixel `middle` */
export const shapeOf = (side: BorderStrip | null, ends: BorderStrip | null, middle = 192): BorderShape => ({ side, ends: ends && { ...ends, x: endsAt(ends, side, middle).x } });

const PICTURES: Partial<Record<'hires' | 'mc', ConvPicture>> = {};
/** a picture whose every sprite has another colour than the one above it and pixels of all its colours, with another pair of
 *  shared colours in each band: a write a cycle off is seen */
export function strongBorder(shape: BorderShape, mode: 'hires' | 'mc'): BorderPicture {
  const picture = PICTURES[mode] ??= convertPicture(colourfulPicture(), { format: mode === 'mc' ? 'koala' : 'art', fit: 'stretch', bg: 6 }).picture, plan = borderPlan(shape);
  return { picture, shape, sprites: strongSprites(plan), mc: strongPairs(plan), border: 2 };
}
/** a mat over the whole screen and its borders, made so */
export function strongWhole(hires: boolean, tall: boolean): SpriteMat {
  const plan = wholePlan(hires, tall), [sprites] = strongSprites(plan), { cols, rows, multi } = plan.zones[0];
  return { cols, rows, hires: hires ? 1 : 0, multi, wide: true, tall, whole: true, sprites, mc: hires ? new Uint8Array(2 * rows) : strongPairs(plan), bg: 6 };
}
/** the 384 × 272 pixels a C64 shows of one */
export function wholePixels(m: SpriteMat): Uint8Array {
  const px = matPixels(m), { width, height } = BORDERED;
  return Uint8Array.from({ length: width * height }, (_, i) => { const v = px[Math.floor((Math.floor(i / width) + 16 - WHOLE_TOP) / (m.tall ? 2 : 1)) * m.cols * 24 + ((i % width) >> 1)]; return v < 0 ? m.bg : v; });
}
const strongPairs = (plan: BorderPlan): Uint8Array => Uint8Array.from({ length: plan.bands * 2 }, (_, i) => (i & 1 ? ((i >> 1) * 7 + 5) & 15 : ((i >> 1) * 3 + 2) & 15));
function strongSprites(plan: BorderPlan): Uint8Array[] {
  let c = 3;
  return plan.zones.map((z, zi) => {
    const each = z.rows * z.cols, out = new Uint8Array((z.hires + z.multi) * each * 64);
    for (let n = 0; n < out.length / 64; n++) {
      c = (c * 5 + 7) % 16;
      const multi = n >= z.hires * each;
      for (let b = 0; b < 63; b++) if ((b + n) % 3 !== 1) out[n * 64 + b] = multi ? [0xe4, 0x1b, 0xb1][b % 3] : [0xf5, 0xaf, 0x3c][b % 3];
      // (nothing in a colour that changes under the sprite, or between the two lines of a pixel twice as high)
      const col = n % z.cols, at = Math.floor(n / z.cols), row = at % z.rows, layer = Math.floor(at / z.rows);
      for (let y = 0; y < 21; y++) {
        const no = [plan.ownOn(zi, layer, col, row, y).length > 1 ? 2 : -1, ...(multi ? [plan.pairOn('mc1', zi, col, row, y).length > 1 ? 1 : -1, plan.pairOn('mc2', zi, col, row, y).length > 1 ? 3 : -1] : [])];
        for (let b = 0; b < 3; b++) for (let s = 0; s < 8; s += 2) if (multi ? no.includes((out[n * 64 + 3 * y + b] >> s) & 3) : no[0] > 0) out[n * 64 + 3 * y + b] &= ~(3 << s);
      }
      out[n * 64 + 63] = c | (multi ? 0x80 : 0);
    }
    return out;
  });
}
