import { describe, expect, it } from 'vitest';
import { glyphPath } from '../src/lib/glyphpath';

describe('a line of characters as an SVG path', () => {
  it('has a rectangle for each run of pixels, over the characters\' edges too', () => {
    const set = new Uint8Array(0x800);
    set[1 * 8] = 0xff; set[2 * 8] = 0x81; set[2 * 8 + 7] = 0x18;
    expect(glyphPath([0, 0], set)).toBe('');
    expect(glyphPath([1, 1, 2], set)).toBe('M0 0h17v1h-17zM23 0h1v1h-1zM19 7h2v1h-2z');
  });
});
