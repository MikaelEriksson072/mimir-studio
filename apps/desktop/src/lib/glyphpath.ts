/** A line of screen codes as an SVG path, a unit to the pixel: each run of set pixels in a line of the characters is a
 *  rectangle. `glyphs`: a character set of 256 characters (the reversed ones from $80 in it). */
export function glyphPath(codes: ArrayLike<number>, glyphs: Uint8Array): string {
  let d = '';
  for (let y = 0; y < 8; y++) {
    let from = -1;
    for (let x = 0; x <= codes.length * 8; x++) {
      const set = x < codes.length * 8 && ((glyphs[codes[x >> 3] * 8 + y] >> (7 - (x & 7))) & 1) === 1;
      if (set && from < 0) from = x;
      else if (!set && from >= 0) { d += `M${from} ${y}h${x - from}v1h${from - x}z`; from = -1; }
    }
  }
  return d;
}
