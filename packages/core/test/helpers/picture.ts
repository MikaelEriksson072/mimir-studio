/* A picture of this computer's for the tests, 320 × 200: colours that change across and down it, with shapes, so that
 * every cell and raster line of what it is converted to has colours of its own. */
import type { Rgba } from '../../src/c64/rgb-picture';

export function colourfulPicture(): Rgba {
  const width = 320, height = 200, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4, ring = Math.hypot(x - 170, y - 95) % 40 < 20;
    data[o] = ring ? 255 - (x * 255) / width : (y * 255) / height;
    data[o + 1] = ring ? (y * 255) / height : 128 + 127 * Math.sin(x / 17 + y / 9);
    data[o + 2] = ring ? (x * 255) / width : 255 - (y * 200) / height;
    data[o + 3] = 255;
  }
  return { width, height, data };
}
