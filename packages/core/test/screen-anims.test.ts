/* Screen animations (spec 10.7, Skärmanimationer): nine templates that make the frames of an animation for a screen
 * block, each frame a whole screen of 1000 screen codes, in JavaScript and in Python. Each runs by itself and with a
 * block's inputs, and Python's screens (and colours) are JavaScript's. Six draw their own and give their colour RAM; three
 * move the screen of the source, else a box. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import { SCREEN_ANIM_JS, SCREEN_ANIM_PY, blockValue, gfxScriptFits, gfxSourceInput, parseBlockType, runJs, runPy, scriptBlockSpec, type ScriptEnv, type ScriptTemplate } from '../src';

const env: ScriptEnv = { files: [], names: new Map() };
beforeAll(async () => { await loadPython(); });

/** a template run, with a block's inputs when given: its screens (1000 bytes each), how many, its colour RAM */
function run(t: ScriptTemplate, inputs?: Record<string, unknown>) {
  const r = (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, inputs ? { block: { inputs } } : {});
  if (r.error) throw new Error(`${t.name} (${t.code}): ${r.error.msg} (line ${r.error.line})`);
  const out = r.block!.outputs as Record<string, unknown>;
  return { screens: blockValue(parseBlockType('screen[]'), out.screens, 'screens') as number[][], count: out.count as number, colorram: (out.colorram ?? null) as number[] | null, prints: r.prints ?? [] };
}
/** a run that fails: its message */
function fails(t: ScriptTemplate, inputs: Record<string, unknown>) {
  return (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, { block: { inputs } }).error?.msg ?? '';
}
const js = (name: string) => SCREEN_ANIM_JS.find(t => t.name === name)!;
const py = (name: string) => SCREEN_ANIM_PY.find(t => t.name === name)!;
/** a template with one of its settings written otherwise */
const set = (t: ScriptTemplate, from: string, to: string): ScriptTemplate => ({ ...t, source: t.source.replace(from, to) });
const MOVERS = ['screen_scroll', 'screen_wipe', 'shine'].map(n => (n.startsWith('screen_') ? n : `screen_${n}`));
/** a screen of the source: spaces, a row of letters across its top and a column down its left */
const SOURCE = Array.from({ length: 1000 }, (_, i) => (i < 40 ? 1 + (i % 26) : i % 40 === 0 ? 0xa0 : 0x20));
const at = (s: number[], x: number, y: number) => s[40 * y + x];

describe('the screen animations', () => {
  it('are nine, in JavaScript and in Python, for a screen block; three move a screen of the source', () => {
    expect(SCREEN_ANIM_JS.map(t => t.name)).toEqual(['screen_plasma', 'screen_fire', 'screen_tunnel', 'screen_stars', 'screen_checker', 'screen_life', 'screen_scroll', 'screen_wipe', 'screen_shine']);
    expect(SCREEN_ANIM_PY.map(t => [t.name, t.title])).toEqual(SCREEN_ANIM_JS.map(t => [t.name, t.title]));
    for (const t of [...SCREEN_ANIM_JS, ...SCREEN_ANIM_PY]) {
      expect(t.title, t.name).toMatch(/^Screen animation: /);
      expect(gfxScriptFits(t as { source: string; code: 'js' | 'py' }, 'screen'), t.name).toBe(true);
      expect(gfxScriptFits(t as { source: string; code: 'js' | 'py' }, 'char'), t.name).toBe(false);
      expect(gfxSourceInput(scriptBlockSpec(t.source, t.code!), 'screen')?.name ?? null, t.name).toBe(MOVERS.includes(t.name) ? 'source' : null);
    }
  });

  it('each makes its screens, its own and a block\'s, and Python\'s are JavaScript\'s; those that draw their own give their colour RAM', () => {
    for (const t of SCREEN_ANIM_JS) {
      const own = run(t), p = run(py(t.name));
      expect([own.count, own.screens.length, own.screens.every(s => s.length === 1000)], t.name).toEqual([8, 8, true]);
      expect(p, t.name).toEqual(own);
      if (MOVERS.includes(t.name)) expect(own.colorram, t.name).toBe(null);
      else {
        expect(own.colorram!.length, t.name).toBe(1000);
        // painted with its four colours
        const four = JSON.parse(/@in\s+colors:\s*byte\[4\] = (\[[^\]]*\])/.exec(t.source)![1]) as number[];
        expect(new Set(own.colorram).size, t.name).toBeGreaterThan(1);
        expect(own.colorram!.every(c => four.includes(c)), t.name).toBe(true);
      }
      // (each frame draws something)
      expect(own.screens.every(s => new Set(s).size > 1), t.name).toBe(true);
      // a block's: 3 frames
      const b = run(t, { frames: 3 }), bp = run(py(t.name), { frames: 3 });
      expect([b.count, b.screens.length], t.name).toEqual([3, 3]);
      expect(bp, t.name).toEqual(b);
      expect(fails(t, { frames: 33 }), t.name).toContain('frames: 1 to 32');
    }
    expect(run(js('screen_fire')).prints).toEqual(['8 screens of fire and their colours: a screen block given this script in the Inspector writes them into the source']);
    expect(fails(js('screen_plasma'), { colors: [1, 2, 3] })).toContain('colors: 4 colours, each 0 to 15');
    expect(fails(py('screen_plasma'), { colors: [1, 2, 3, 16] })).toContain('colors: 4 colours, each 0 to 15');
  });

  it('draw what they say: a plasma, a tunnel and a floor that loop, fire and stars from a seed, Life by its rules', () => {
    // a loop: twice the frames, every other one is the same
    for (const name of ['screen_plasma', 'screen_tunnel', 'screen_checker', 'screen_stars']) {
      const eight = run(js(name)).screens, sixteen = run(js(name), { frames: 16 }).screens;
      for (let f = 0; f < 8; f++) expect(sixteen[2 * f], `${name} ${f}`).toEqual(eight[f]);
      expect(new Set(eight.map(s => s.join())).size, name).toBe(8);
    }
    for (const name of ['screen_fire', 'screen_stars', 'screen_life']) {
      expect(run(js(name), { seed: 7 }).screens, name).not.toEqual(run(js(name)).screens);
      expect(run(py(name), { seed: 7 }).screens, name).toEqual(run(js(name), { seed: 7 }).screens);
    }
    // the fire's colours: the first at the bottom, the last at the top
    const fire = run(js('screen_fire')).colorram!;
    expect([fire[999], fire[0]]).toEqual([7, 9]);
    // Life: each frame the generation after the last (the edges joined), a ball where a cell lives
    const life = run(js('screen_life')).screens, live = (s: number[]) => s.map(v => (v === 0x51 ? 1 : 0));
    for (let f = 1; f < 8; f++) {
      const was = live(life[f - 1]), now = live(life[f]);
      for (let i = 0; i < 1000; i += 37) {
        const x = i % 40, y = Math.floor(i / 40);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) n += was[40 * ((y + dy + 25) % 25) + ((x + dx + 40) % 40)];
        expect(now[i], `frame ${f} cell ${i}`).toBe(n === 3 || (was[i] && n === 2) ? 1 : 0);
      }
    }
    // the checker without a ceiling: nothing over the horizon
    const floor = run(set(js('screen_checker'), 'const ceiling = true;', 'const ceiling = false;')).screens[0];
    expect(floor.slice(0, 40 * 12).every(v => v === 0x20)).toBe(true);
    expect(floor.slice(40 * 15).some(v => v === 0xa0)).toBe(true);
  });

  it('move the screen of the source: scrolled round, wiped in and out, a shine across it; a box when it gives none', () => {
    // scrolled a cell right each frame, round: frame 1's row 0 is the source's turned a cell right
    const s = run(js('screen_scroll'), { source: [SOURCE], dx: 1, dy: 0, frames: 32 });
    expect(s.screens[0]).toEqual(SOURCE);
    expect(s.screens[1].slice(0, 40)).toEqual([SOURCE[39], ...SOURCE.slice(0, 39)]);
    expect(run(js('screen_scroll'), { source: [SOURCE], dx: 20, dy: 0, frames: 3 }).screens[2]).toEqual(SOURCE);
    expect(s.prints[0]).toContain('of the source\'s screen scrolled');
    expect(run(py('screen_scroll'), { source: [SOURCE], dx: 1, dy: 0, frames: 32 }).screens).toEqual(s.screens);
    // down a row: the last row comes in at the top
    expect(run(js('screen_scroll'), { source: [SOURCE], dx: 0, dy: 1, frames: 2 }).screens[1].slice(0, 40)).toEqual(SOURCE.slice(960));
    // wiped in: more of it each frame, the last frame the whole screen; out: from nearly all of it to blank
    for (const shape of ['iris', 'diagonal', 'blinds', 'random']) {
      const t = set(js('screen_wipe'), 'const shape = "iris";', `const shape = "${shape}";`), tp = set(py('screen_wipe'), 'SHAPE = "iris"', `SHAPE = "${shape}"`);
      const coming = run(t, { source: [SOURCE] }).screens, going = run(t, { source: [SOURCE], out: true, blank: 0x66 }).screens;
      const shown = (scr: number[]) => scr.filter((v, i) => v === SOURCE[i] && v !== 0x20).length;
      for (let f = 1; f < 8; f++) expect(shown(coming[f]), `${shape} ${f}`).toBeGreaterThanOrEqual(shown(coming[f - 1]));
      expect(coming[7], shape).toEqual(SOURCE);
      expect(going[7].every(v => v === 0x66), shape).toBe(true);
      expect(run(tp, { source: [SOURCE] }).screens, shape).toEqual(coming);
    }
    expect(fails(set(js('screen_wipe'), 'const shape = "iris";', 'const shape = "star";'), {})).toContain('shape: "iris", "diagonal", "blinds" or "random"');
    // a shine: cells of a band of width 4 reversed, moving right a frame on; upright, 4 a row
    const upright = run(set(js('screen_shine'), 'const slant = 1;', 'const slant = 0;'), { source: [SOURCE] }).screens;
    const band = (scr: number[], y: number) => scr.slice(40 * y, 40 * y + 40).map((v, x) => (v !== SOURCE[40 * y + x] ? x : -1)).filter(x => x >= 0);
    for (const scr of upright) {
      expect(scr.every((v, i) => v === SOURCE[i] || v === (SOURCE[i] ^ 0x80))).toBe(true);
      expect(band(scr, 12).length).toBeLessThanOrEqual(4);
    }
    expect(band(upright[3], 12)).toHaveLength(4);
    expect(band(upright[4], 12)[0]).toBeGreaterThan(band(upright[3], 12)[0]);
    // the source gives none (a cleared screen is none): a box with a word in it
    const box = run(js('screen_scroll'), { source: [new Array(1000).fill(0x20)], frames: 1 });
    expect(at(box.screens[0], 10, 8)).toBe(0x55);
    expect(box.screens[0].slice(40 * 12 + 17, 40 * 12 + 22)).toEqual([13, 9, 13, 9, 18]);
    expect(box.prints[0]).toContain('a box (the source gives none)');
  });
});
