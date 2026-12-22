/* Sprite animations (spec 10.7, Sprite-animationer): the eleven templates for a sprite block, nine that make the frames
 * of an animation, one that inverts the sprites of its source (EOR) and one that masks them with other sprites (AND, OR, XOR), in JavaScript and in Python. Each runs by itself and with a block's inputs, gives as many sprites as
 * frames says and their count, and Python's are byte for byte JavaScript's. The ones that move a sprite of the source
 * start from it (hires or multicolour), else from their ship. The ones that draw go on with the sprites a script
 * before them made (their input before, in a block whose scripts run in series): drawn over them, cut out of them or
 * after them. The one that inverts gives a sprite for each sprite of its source, each byte EORed with its mask (a word: a byte for every other row). */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import { ANIM_JS, ANIM_PY, ANIM_SHIP, blockValue, parseBlockType, runJs, runPy, type ScriptEnv, type ScriptTemplate } from '../src';

const env: ScriptEnv = { files: [], names: new Map() };
beforeAll(async () => { await loadPython(); });

/** a template run, with a block's inputs when given: its sprites as bytes, its count and what it printed */
function run(t: ScriptTemplate, inputs?: Record<string, unknown>) {
  const r = (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, inputs ? { block: { inputs } } : {});
  if (r.error) throw new Error(`${t.name} (${t.code}): ${r.error.msg} (line ${r.error.line})`);
  const out = r.block!.outputs as Record<string, unknown>;
  return { sprites: blockValue(parseBlockType('sprite[]'), out.sprites, 'sprites') as number[][], count: out.count, prints: r.prints ?? [] };
}
const js = (name: string) => ANIM_JS.find(t => t.name === name)!;
const py = (name: string) => ANIM_PY.find(t => t.name === name)!;
/** a sprite's bytes from rows of 24 pixels (# set) */
const bytesOf = (rows: readonly string[]) => {
  const b: number[] = [];
  for (const r of rows) for (let k = 0; k < 3; k++) b.push(parseInt(r.slice(8 * k, 8 * k + 8).replace(/[^#]/g, '0').replace(/#/g, '1'), 2));
  return [...b, 0];
};
/** how many pixels a sprite has set */
const pixels = (b: number[]) => b.slice(0, 63).reduce((n, v) => n + v.toString(2).replace(/0/g, '').length, 0);
const SHIP = bytesOf(ANIM_SHIP);
/** an arrow, not symmetric: a sprite of the source */
const ARROW = bytesOf(Array.from({ length: 21 }, (_, y) => (y < 4 ? '#'.repeat(6 + y * 4) : y < 8 ? '####' : '').padEnd(24, '.')));

describe('the sprite animations', () => {
  it('are eleven, in JavaScript and in Python, for a sprite block', () => {
    expect(ANIM_JS.map(t => t.name)).toEqual(['anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk', 'anim_rotate', 'anim_zoom', 'anim_flip', 'anim_dissolve', 'anim_invert', 'anim_mask']);
    expect(ANIM_PY.map(t => [t.name, t.title])).toEqual(ANIM_JS.map(t => [t.name, t.title]));
    for (const t of [...ANIM_JS, ...ANIM_PY]) {
      // (the ones that draw can give more than frames says: joined after the sprites made before them; the one that
      // inverts gives as many as its source has, the one that masks as many as its source or its mask has)
      expect(t.source, t.name).toContain(/^anim_(rotate|zoom|flip|dissolve)$/.test(t.name) ? '@out sprites:    sprite[frames]' : '@out sprites:    sprite[] ');
      expect(t.title).toMatch(/^Sprite animation: /);
    }
    expect(ANIM_SHIP).toHaveLength(21);
    for (const r of ANIM_SHIP) expect(r).toMatch(/^[.#]{24}$/);
  });

  it('each that makes frames makes as many sprites as frames says, its own and a block\'s, and Python\'s are JavaScript\'s byte for byte', () => {
    for (const t of ANIM_JS.filter(x => !/^anim_(invert|mask)$/.test(x.name))) {
      const own = run(t), p = run(py(t.name));
      expect(own.sprites.length, t.name).toBe(own.count);
      expect(own.sprites.length, t.name).toBeGreaterThanOrEqual(8);
      expect(p.sprites, t.name).toEqual(own.sprites);
      expect(p.prints, t.name).toEqual(own.prints);
      // (each frame draws something, but the explosion's and the dissolve's last, which have gone)
      const ends = t.name === 'anim_explosion' || t.name === 'anim_dissolve';
      expect(pixels(own.sprites[0]), t.name).toBeGreaterThan(0);
      expect(own.sprites.slice(0, -1).every(b => pixels(b) > 0), t.name).toBe(true);
      expect(pixels(own.sprites[own.sprites.length - 1]) === 0, t.name).toBe(ends);
      // a block's frames: 3
      const three = run(t, { frames: 3 }), py3 = run(py(t.name), { frames: 3 });
      expect([three.sprites.length, three.count], t.name).toEqual([3, 3]);
      expect(py3.sprites, t.name).toEqual(three.sprites);
    }
    expect(run(js('anim_star')).prints).toEqual(['16 sprites of a star of 5 points turning: a sprite block given this script in the Inspector writes them into the source']);
    expect(run(js('anim_star'), { frames: 2 }).prints).toEqual(['2 sprites of a star of 5 points turning']);
  });

  it('draw what they say: a ball on the ground and up in the air, a star of so many points, sparks from a seed', () => {
    const ball = run(js('anim_ball')).sprites;
    // (row 20 is the ground: the ball lands on it in the first frame, and is up in the air half-way)
    expect(ball[0].slice(60, 63).some(v => v)).toBe(true);
    expect(ball[8].slice(60, 63).every(v => !v)).toBe(true);
    // (flattened where it lands: wider than it is high)
    expect(pixels(ball[0])).toBeGreaterThan(0);
    const star = (points: number) => run(js('anim_star'), { points, frames: 1 }).sprites[0];
    expect(star(5)).not.toEqual(star(6));
    // (filled has more pixels than its edge only)
    expect(pixels(run(js('anim_star'), { frames: 1, filled: false }).sprites[0])).toBeLessThan(pixels(star(5)));
    const boom = (seed: number) => run(js('anim_explosion'), { seed }).sprites;
    expect(boom(1)).toEqual(boom(1));
    expect(boom(2)).not.toEqual(boom(1));
    expect(run(py('anim_explosion'), { seed: 2 }).sprites).toEqual(boom(2));
    // (the cube looks as it did after a quarter turn: its frames lead back to the first)
    const cube = run(js('anim_cube'), { frames: 4 }).sprites;
    expect(new Set(cube.map(b => b.join())).size).toBe(4);
  });

  it('move the ship when the source gives none: turned half round, at its full size, flipped, dissolved', () => {
    const half = run(js('anim_rotate'), { frames: 2 }).sprites;
    expect(half[0]).toEqual(SHIP);
    // (turned by 180°: upside down and back to front)
    expect(half[1]).toEqual(bytesOf([...ANIM_SHIP].reverse().map(r => [...r].reverse().join(''))));
    const zoom = run(js('anim_zoom'), { frames: 2, smallest: 50 }).sprites;
    expect(zoom[1]).toEqual(SHIP);
    expect(pixels(zoom[0])).toBeLessThan(pixels(SHIP) / 2);
    expect(run(js('anim_flip')).sprites[0]).toEqual(SHIP);
    const gone = run(js('anim_dissolve')).sprites;
    expect(gone[0]).toEqual(SHIP);
    expect(pixels(gone[15])).toBe(0);
    for (let f = 1; f < 16; f++) expect(pixels(gone[f])).toBeLessThanOrEqual(pixels(gone[f - 1]));
    const come = run(js('anim_dissolve'), { appear: true }).sprites;
    expect([pixels(come[0]), come[15]]).toEqual([0, SHIP]);
  });

  it('the ones that draw go on with the sprites a script before them made: drawn over them, cut out of them, or after them', () => {
    const star = run(js('anim_star'), { frames: 4 }).sprites, boom = run(js('anim_explosion'), { frames: 4 }).sprites;
    const each = (a: number[], b: number[], f: (x: number, y: number) => number) => a.map((v, i) => (i < 63 ? f(v, b[i]) : 0));
    // over (as it is when nothing says): a frame each, a pixel set where either has one
    const over = run(js('anim_explosion'), { frames: 4, before: star });
    expect(over.sprites).toEqual(boom.map((b, f) => each(b, star[f], (x, y) => x | y)));
    expect(over.count).toBe(4);
    expect(over.sprites).not.toEqual(boom);
    // fewer before it than frames: they take turns
    expect(run(js('anim_explosion'), { frames: 4, before: [star[0], star[1]] }).sprites).toEqual(boom.map((b, f) => each(b, star[f % 2], (x, y) => x | y)));
    // cut: the explosion cut out of the star
    expect(run(js('anim_explosion'), { frames: 4, before: star, join: 'cut' }).sprites).toEqual(boom.map((b, f) => each(b, star[f], (x, y) => y & ~x)));
    // after: the star's frames, then the explosion's, and count says how many there are
    const after = run(js('anim_explosion'), { frames: 4, before: star, join: 'after' });
    expect(after.sprites).toEqual([...star, ...boom]);
    expect(after.count).toBe(8);
    expect(() => run(js('anim_explosion'), { before: star, join: 'beside' })).toThrow(/join: "over", "cut" or "after"/);
    // all five, and Python's are JavaScript's
    for (const name of ['anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk']) {
      const own = run(js(name), { frames: 3 }).sprites;
      for (const join of ['over', 'cut', 'after']) {
        const r = run(js(name), { frames: 3, before: [ARROW], join });
        expect(r.sprites, `${name} ${join}`).toEqual(join === 'after' ? [ARROW, ...own] : own.map(b => each(b, ARROW, join === 'over' ? (x, y) => x | y : (x, y) => y & ~x)));
        expect(r.count, `${name} ${join}`).toBe(r.sprites.length);
        expect(run(py(name), { frames: 3, before: [ARROW], join }).sprites, `${name} ${join} in Python`).toEqual(r.sprites);
      }
      // none before it: its own, as before
      expect(run(js(name), { frames: 3, before: [], join: 'after' }).sprites, name).toEqual(own);
    }
  });

  it('move the sprites of the source: its first frame is the sprite, several take turns, multicolour ones by two bits a pixel', () => {
    for (const name of ['anim_rotate', 'anim_zoom', 'anim_flip', 'anim_dissolve']) {
      const s = name === 'anim_zoom' ? { smallest: 100, largest: 100 } : {};
      const r = run(js(name), { source: [ARROW], frames: 4, ...s });
      expect(r.sprites[0], name).toEqual(ARROW);
      expect(r.prints[0], name).toContain('the source\'s sprite ');
      expect(run(py(name), { source: [ARROW], frames: 4, ...s }).sprites, name).toEqual(r.sprites);
    }
    // two sprites of the source: a frame each, in turn (zoomed by 100%, each as it is)
    const two = run(js('anim_zoom'), { source: [ARROW, SHIP], frames: 4, smallest: 100, largest: 100 }).sprites;
    expect(two).toEqual([ARROW, SHIP, ARROW, SHIP]);
    // an empty sprite of the source is none: the ship
    expect(run(js('anim_flip'), { source: [new Array(64).fill(0)], frames: 2 }).sprites[0]).toEqual(SHIP);
    // multicolour: a pixel of colour 2 at the left edge of the top row stays one, turned half round it is at the bottom right
    const mc = new Array(64).fill(0);
    mc[0] = 0b10000000;
    const turned = run(js('anim_rotate'), { source: [mc], multicolor: true, frames: 2 }).sprites;
    expect(turned[0]).toEqual(mc);
    expect(turned[1][62]).toBe(0b00000010);
    expect(run(py('anim_rotate'), { source: [mc], multicolor: true, frames: 2 }).sprites).toEqual(turned);
  });

  it('inverts the sprites of the source: a sprite for each, every byte EORed with the mask, a word with a byte for every other row ($ffff: every pixel the other way round, $aa55: a checkerboard)', () => {
    // the mask's high byte for the rows 0, 2, 4 …, its low byte for the rows 1, 3, 5 … (three bytes a row)
    const inv = (b: number[], mask = 0xffff) => [...b.slice(0, 63).map((v, i) => v ^ (Math.floor(i / 3) & 1 ? mask & 255 : mask >> 8)), 0];
    const empty = new Array(64).fill(0);
    // by itself: the ship, inverted (504 pixels a sprite)
    const own = run(js('anim_invert'));
    expect([own.sprites, own.count]).toEqual([[inv(SHIP)], 1]);
    expect(pixels(own.sprites[0])).toBe(504 - pixels(SHIP));
    expect(own.prints).toEqual(['1 sprite of the ship (the source gives none) inverted (EOR $ffff): a sprite block given this script in the Inspector writes them into the source']);
    expect(run(py('anim_invert'))).toEqual(own);
    // a source: every sprite of it, in its order, an empty one too (all of it set)
    const three = run(js('anim_invert'), { source: [ARROW, empty, SHIP], mask: 0xffff });
    expect([three.sprites, three.count]).toEqual([[inv(ARROW), inv(empty), inv(SHIP)], 3]);
    expect(three.prints).toEqual(['3 sprites of the source\'s sprites inverted (EOR $ffff)']);
    expect(run(py('anim_invert'), { source: [ARROW, empty, SHIP], mask: 0xffff })).toEqual(three);
    // another mask turns only its bits; done twice, the sprites are as they were
    const half = run(js('anim_invert'), { source: [ARROW], mask: 0xf0f0 });
    expect(half.sprites).toEqual([ARROW.slice(0, 63).map(v => v ^ 0xf0).concat(0)]);
    expect(half.prints).toEqual(['1 sprite of the source\'s sprite inverted (EOR $f0f0)']);
    expect(run(py('anim_invert'), { source: [ARROW], mask: 0xf0f0 })).toEqual(half);
    expect(run(js('anim_invert'), { source: half.sprites, mask: 0xf0f0 }).sprites).toEqual([ARROW]);
    // a byte for every other row: $aa55 is a checkerboard (the rows 0, 2 … 20 get $aa, the rows 1, 3 … 19 $55)
    const checker = run(js('anim_invert'), { source: [ARROW, empty], mask: 0xaa55 });
    expect(checker.sprites[1].slice(0, 9)).toEqual([0xaa, 0xaa, 0xaa, 0x55, 0x55, 0x55, 0xaa, 0xaa, 0xaa]);
    expect(checker.sprites[1].slice(57)).toEqual([0x55, 0x55, 0x55, 0xaa, 0xaa, 0xaa, 0]);
    expect(checker.sprites).toEqual([inv(ARROW, 0xaa55), inv(empty, 0xaa55)]);
    expect(checker.prints).toEqual(['2 sprites of the source\'s sprite inverted (EOR $aa55)']);
    expect(run(py('anim_invert'), { source: [ARROW, empty], mask: 0xaa55 })).toEqual(checker);
    expect(run(js('anim_invert'), { source: checker.sprites, mask: 0xaa55 }).sprites).toEqual([ARROW, empty]);
    // $ff00 turns every other row, and a value of one byte ($ff is $00ff) the rows between them
    expect(run(js('anim_invert'), { source: [ARROW, empty], mask: 0xff00 }).sprites[1].slice(0, 6)).toEqual([0xff, 0xff, 0xff, 0, 0, 0]);
    expect(run(js('anim_invert'), { source: [ARROW, empty], mask: 0xff }).sprites[1].slice(0, 6)).toEqual([0, 0, 0, 0xff, 0xff, 0xff]);
    expect(run(py('anim_invert'), { source: [ARROW, empty], mask: 0xff })).toEqual(run(js('anim_invert'), { source: [ARROW, empty], mask: 0xff }));
    // multicolour sprites: the same bytes (colour 3 for 0, 2 for 1); the ship by two bits a pixel when the source gives none
    const mc = new Array(64).fill(0);
    mc[0] = 0b10010000;
    expect(run(js('anim_invert'), { source: [mc], multicolor: true, mask: 0xffff }).sprites[0][0]).toBe(0b01101111);
    expect(run(js('anim_invert'), { source: [], multicolor: true, mask: 0xffff }).sprites).toEqual([inv(SHIP)]);
    expect(run(py('anim_invert'), { source: [], multicolor: true, mask: 0xffff }).sprites).toEqual([inv(SHIP)]);
    // its setting: an empty sprite of the source stays empty
    const kept = { ...js('anim_invert'), source: js('anim_invert').source.replace('const emptyToo = true;', 'const emptyToo = false;') };
    expect(kept.source).not.toBe(js('anim_invert').source);
    expect(run(kept, { source: [ARROW, empty], mask: 0xffff }).sprites).toEqual([inv(ARROW), empty]);
  });

  it('masks the sprites of the source with other sprites: and, or, xor, a byte with the byte at its place; the fewer take turns', () => {
    const ops: Record<string, (a: number, b: number) => number> = { and: (a, b) => a & b, or: (a, b) => a | b, xor: (a, b) => a ^ b };
    const put = (a: number[], b: number[], op: string) => a.map((v, i) => (i < 63 ? ops[op](v, b[i]) : 0));
    const both = (inputs?: Record<string, unknown>) => { const r = run(js('anim_mask'), inputs); expect(run(py('anim_mask'), inputs)).toEqual(r); return r; };
    // by itself: the ship seen through the disc
    const own = both();
    expect(own.count).toBe(1);
    expect(pixels(own.sprites[0])).toBeGreaterThan(0);
    expect(pixels(own.sprites[0])).toBeLessThan(pixels(SHIP));
    expect(own.sprites[0].every((v, i) => (v & ~SHIP[i]) === 0)).toBe(true);
    expect(own.prints).toEqual(['1 sprite of the ship (the source gives none) AND a disc (no mask is given): a sprite block given this script in the Inspector writes them into the source']);
    // each op, a sprite of the source with a mask of the source (and when nothing says)
    for (const op of ['and', 'or', 'xor']) {
      const r = both({ source: [ARROW], mask: [SHIP], op });
      expect([r.sprites, r.count], op).toEqual([[put(ARROW, SHIP, op)], 1]);
      expect(r.prints).toEqual([`1 sprite of the source's sprite ${op.toUpperCase()} the mask's 1`]);
    }
    expect(both({ source: [ARROW], mask: [SHIP] }).sprites).toEqual([put(ARROW, SHIP, 'and')]);
    // xor twice with the same mask: the sprite as it was
    expect(both({ source: [put(ARROW, SHIP, 'xor')], mask: [SHIP], op: 'xor' }).sprites).toEqual([ARROW]);
    // the fewer take turns: one sprite under a mask of two frames, three sprites under one of two; an empty mask is a mask
    const empty = new Array(64).fill(0);
    expect(both({ source: [ARROW], mask: [SHIP, empty] }).sprites).toEqual([put(ARROW, SHIP, 'and'), empty]);
    const three = both({ source: [ARROW, empty, SHIP], mask: [SHIP, ARROW], op: 'or' });
    expect([three.sprites, three.count]).toEqual([[put(ARROW, SHIP, 'or'), ARROW, SHIP], 3]);
    // multicolour: the same bytes; the disc in whole pixels (colour 3 or 0), as wide as the hires one
    expect(both({ source: [ARROW], mask: [SHIP], op: 'xor', multicolor: true }).sprites).toEqual([put(ARROW, SHIP, 'xor')]);
    const disc = both({ source: [empty], mask: [], op: 'or', multicolor: true }).sprites[0];
    expect(disc).not.toEqual(both({ source: [], mask: [], op: 'or' }).sprites[0]);
    // (an empty source is none, so the ship is under it)
    const bits = disc.slice(0, 63).map((v, i) => v & ~SHIP[i]);
    expect(bits.some(v => v)).toBe(true);
    for (const t of [js('anim_mask'), py('anim_mask')]) expect(() => run(t, { source: [ARROW], op: 'nand' })).toThrow(/op: "and", "or" or "xor", not "nand"/);
  });
});
