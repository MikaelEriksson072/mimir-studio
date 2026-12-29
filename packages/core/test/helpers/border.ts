/* Pictures with sprites in their borders for the tests (asm-border.ts), made so that a write a cycle off is seen. */
import { borderPlan, endsAt, type BorderLayers, type BorderShape, type BorderStrip } from '../../src/c64/border-plan';
import type { BorderPicture } from '../../src/c64/picture-border';
import { convertPicture, type ConvPicture } from '../../src/c64/picture-convert';
import { colourfulPicture } from './picture';

export const borderStripOf = (layers: BorderLayers, wide: boolean): BorderStrip => ({ layers, wide });
/** a shape, its rows around the pixel `middle` */
export const shapeOf = (side: BorderStrip | null, ends: BorderStrip | null, middle = 192): BorderShape => ({ side, ends: ends && { ...ends, x: endsAt(ends, side, middle).x } });

const PICTURES: Partial<Record<'hires' | 'mc', ConvPicture>> = {};
/** a picture whose every sprite has another colour than the one above it and pixels of all its colours, with another pair of
 *  shared colours in each band: a write a cycle off is seen */
export function strongBorder(shape: BorderShape, mode: 'hires' | 'mc'): BorderPicture {
  const picture = PICTURES[mode] ??= convertPicture(colourfulPicture(), { format: mode === 'mc' ? 'koala' : 'art', fit: 'stretch', bg: 6 }).picture, plan = borderPlan(shape);
  let c = 3;
  const sprites = plan.zones.map((z) => {
    const each = z.rows * z.cols, out = new Uint8Array((z.hires + z.multi) * each * 64);
    for (let n = 0; n < out.length / 64; n++) {
      c = (c * 5 + 7) % 16;
      const multi = n >= z.hires * each;
      for (let b = 0; b < 63; b++) if ((b + n) % 3 !== 1) out[n * 64 + b] = multi ? [0xe4, 0x1b, 0xb1][b % 3] : [0xf5, 0xaf, 0x3c][b % 3];
      out[n * 64 + 63] = c | (multi ? 0x80 : 0);
    }
    return out;
  });
  const mc = Uint8Array.from({ length: plan.bands * 2 }, (_, i) => (i & 1 ? ((i >> 1) * 7 + 5) & 15 : ((i >> 1) * 3 + 2) & 15));
  return { picture, shape, sprites, mc, border: 2 };
}
