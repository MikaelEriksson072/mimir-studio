/* The sound of several SIDs together: a tune for two has the first to the left and the second to the right, one for
 * three the third in the middle. What the SID player plays (c64/tune-player.ts) and the whole C64 of the debuggers
 * (asm-c64.ts) sound the same so. */

/** how much of each SID the left and the right have, by how many there are: each side adds up to 1 */
const PAN: readonly (readonly (readonly [number, number])[])[] = [[[1, 1]], [[0.85, 0.15], [0.15, 0.85]], [[0.6, 0.1], [0.1, 0.6], [0.3, 0.3]]];

/** sounds put together, so much of each */
function mixed(s: readonly Float32Array[], part: readonly number[]): Float32Array {
  const out = new Float32Array(Math.min(...s.map(x => x.length)));
  s.forEach((x, i) => { const k = part[i]; for (let j = 0; j < out.length; j++) out[j] += x[j] * k; });
  return out;
}

/** each SID's samples (one to three SIDs) as one sound, as much of each */
export function mixSids(s: readonly Float32Array[]): Float32Array {
  return s.length === 1 ? s[0] : mixed(s, s.map(() => 1 / s.length));
}

/** the same for two sides; with one SID they are the same sound (the same array) */
export function panSids(s: readonly Float32Array[]): { left: Float32Array; right: Float32Array } {
  if (s.length === 1) return { left: s[0], right: s[0] };
  const pan = PAN[s.length - 1];
  return { left: mixed(s, pan.map(p => p[0])), right: mixed(s, pan.map(p => p[1])) };
}
