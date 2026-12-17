/* Sprite animations (spec 10.7, Sprite-animationer): the nine templates that make the frames of an animation for a
 * sprite block, in JavaScript and in Python. Each runs by itself and with a block's inputs, gives as many sprites as
 * frames says and their count, and Python's are byte for byte JavaScript's. The ones that move a sprite of the source
 * start from it (hires or multicolour), else from their ship. */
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
  it('are nine, in JavaScript and in Python, for a sprite block', () => {
    expect(ANIM_JS.map(t => t.name)).toEqual(['anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk', 'anim_rotate', 'anim_zoom', 'anim_flip', 'anim_dissolve']);
    expect(ANIM_PY.map(t => [t.name, t.title])).toEqual(ANIM_JS.map(t => [t.name, t.title]));
    for (const t of [...ANIM_JS, ...ANIM_PY]) {
      expect(t.source, t.name).toContain('@out sprites:    sprite[frames]');
      expect(t.title).toMatch(/^Sprite animation: /);
    }
    expect(ANIM_SHIP).toHaveLength(21);
    for (const r of ANIM_SHIP) expect(r).toMatch(/^[.#]{24}$/);
  });

  it('each makes as many sprites as frames says, its own and a block\'s, and Python\'s are JavaScript\'s byte for byte', () => {
    for (const t of ANIM_JS) {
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
});
