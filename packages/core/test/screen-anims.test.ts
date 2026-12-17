/* Screen animations (spec 10.7, Skärmanimationer): nine templates that make the frames of an animation for a screen
 * block, each frame a whole screen of 1000 screen codes, in JavaScript and in Python. Each runs by itself and with a
 * block's inputs, and Python's screens (and colours) are JavaScript's. Six draw their own and give a colour RAM for each
 * frame (or one for all); three move the screen of the source, else a box, and its colours when they are given. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import { SCREEN_ANIM_JS, SCREEN_ANIM_PY, blockValue, gfxScriptFits, gfxSourceInput, parseBlockType, runJs, runPy, scriptBlockSpec, type ScriptEnv, type ScriptTemplate } from '../src';

const env: ScriptEnv = { files: [], names: new Map() };
beforeAll(async () => { await loadPython(); });

/** a template run, with a block's inputs when given: its screens (1000 bytes each), how many, its colour RAM */
function run(t: ScriptTemplate, inputs?: Record<string, unknown>, room?: number) {
  const r = (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, inputs || room != null ? { block: { inputs: inputs ?? {}, ...(room != null ? { room } : {}) } } : {});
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
      if (MOVERS.includes(t.name)) expect(own.colorram, t.name).toEqual([]);
      else {
        // a colour RAM for each frame
        expect(own.colorram!.length, t.name).toBe(8000);
        // painted with its four colours
        const four = JSON.parse(/@in\s+colors:\s*byte\[4\] = (\[[^\]]*\])/.exec(t.source)![1]) as number[];
        expect(new Set(own.colorram).size, t.name).toBeGreaterThan(1);
        expect(own.colorram!.every(c => four.includes(c)), t.name).toBe(true);
      }
      // (each frame draws something)
      expect(own.screens.every(s => new Set(s).size > 1), t.name).toBe(true);
      // a block's: 3 frames
      const b = run(t, { frames: 3 }), bp = run(py(t.name), { frames: 3 });
      expect([b.count, b.screens.length, b.colorram!.length], t.name).toEqual([3, 3, MOVERS.includes(t.name) ? 0 : 3000]);
      expect(bp, t.name).toEqual(b);
      expect(fails(t, { frames: 33 }), t.name).toContain('frames: 1 to 32');
    }
    expect(run(js('screen_fire')).prints).toEqual(['8 screens of fire and a colour RAM each: a screen block given this script in the Inspector writes them into the source']);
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

  it('give a colour RAM for each frame that moves on with it and loops, or one for all the frames', () => {
    const ram = (c: number[], f: number) => c.slice(1000 * f, 1000 * f + 1000);
    // they change from frame to frame; those that loop, loop in their colours too
    for (const name of ['screen_plasma', 'screen_fire', 'screen_tunnel', 'screen_stars', 'screen_checker', 'screen_life']) {
      const eight = run(js(name)).colorram!;
      expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(f => ram(eight, f).join())).size, name).toBeGreaterThan(1);
      if (['screen_plasma', 'screen_tunnel', 'screen_stars', 'screen_checker'].includes(name)) {
        const sixteen = run(js(name), { frames: 16 }).colorram!;
        for (let f = 0; f < 8; f++) expect(ram(sixteen, 2 * f), `${name} ${f}`).toEqual(ram(eight, f));
      }
    }
    // the fire: a solid block yellow (the first), a dot or nothing brown (the last)
    const fire = run(js('screen_fire'));
    for (let f = 0; f < 8; f++) fire.screens[f].forEach((v, i) => { if (v === 0xa0) expect(fire.colorram![1000 * f + i]).toBe(7); if (v === 0x2e || v === 0x20) expect(fire.colorram![1000 * f + i]).toBe(9); });
    // the stars: a ball (nearest) white, a dot (far off) grey
    const stars = run(js('screen_stars'));
    stars.screens[0].forEach((v, i) => { if (v === 0x2e) expect(stars.colorram![i]).toBe(12); if (v === 0x51) expect(stars.colorram![i]).toBe(1); });
    // Life: a cell by how long it has lived, green newborn, light blue after four generations
    const life = run(js('screen_life'));
    life.screens[0].forEach((v, i) => { if (v === 0x51) expect(life.colorram![i]).toBe(5); });
    const old = [...Array(1000).keys()].filter(i => [0, 1, 2, 3].every(f => life.screens[f][i] === 0x51));
    expect(old.length).toBeGreaterThan(0);
    for (const i of old) expect(life.colorram![3000 + i]).toBe(14);
    // the floor: rows of squares taking turns, the far ones dark grey and grey, the near ones light grey and white
    const floor = run(js('screen_checker')).colorram!;
    // (horizon 12: rows 15 to 17 far off, 18 to 24 near you)
    for (let f = 0; f < 8; f++) {
      expect(ram(floor, f).slice(40 * 15, 40 * 18).every(c => c === 11 || c === 12), `frame ${f}`).toBe(true);
      expect(ram(floor, f).slice(40 * 18).every(c => c === 15 || c === 1), `frame ${f}`).toBe(true);
    }
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(f => floor[1000 * f + 40 * 15]))).toEqual(new Set([11, 12]));
    // one for all the frames (perframe false): as before, the fire's from the first at the bottom to the last at the top
    for (const name of ['screen_plasma', 'screen_fire', 'screen_tunnel', 'screen_stars', 'screen_checker', 'screen_life']) {
      const one = run(set(js(name), 'const perframe = true;', 'const perframe = false;')), onep = run(set(py(name), 'PERFRAME = True', 'PERFRAME = False'));
      expect([one.colorram!.length, one.prints[0]], name).toEqual([1000, expect.stringContaining(' and their colours')]);
      expect(onep, name).toEqual(one);
    }
    const all = run(set(js('screen_fire'), 'const perframe = true;', 'const perframe = false;')).colorram!;
    expect([all[999], all[0]]).toEqual([7, 9]);
    // the plasma's one for all is its first frame's
    expect(run(set(js('screen_plasma'), 'const perframe = true;', 'const perframe = false;')).colorram).toEqual(ram(run(js('screen_plasma')).colorram!, 0));
  });

  it('give one colour RAM for all the frames where the block has no room for one each, and say so', () => {
    // 8 frames with a colour RAM each are 16000 bytes: room for 16000 is enough, 15999 is not
    for (const name of ['screen_plasma', 'screen_fire', 'screen_tunnel', 'screen_stars', 'screen_checker', 'screen_life']) {
      expect(run(js(name), {}, 16000).colorram!.length, name).toBe(8000);
      const tight = run(js(name), {}, 15999), one = run(set(js(name), 'const perframe = true;', 'const perframe = false;'));
      expect([tight.screens, tight.colorram], name).toEqual([one.screens, one.colorram]);
      expect(tight.prints[0], name).toContain(' and their colours (with a colour RAM each they are 16000 bytes, and where the block is there is room for 15999: one colour RAM for all the frames)');
      expect(run(py(name), {}, 15999), name).toEqual(tight);
    }
    // a block that does not write the colours: 8000 bytes are enough
    expect(run(js('screen_fire'), {}, 8000).prints[0]).toContain(' and their colours (with a colour RAM each they are 16000 bytes');
    const scr = runJs(env, { source: js('screen_fire').source, pads: [] }, { block: { inputs: {}, outputs: ['screens', 'count'], room: 8000 } });
    expect([scr.error, scr.prints![0]]).toEqual([undefined, expect.not.stringContaining('room for')]);
    // the screen scrolled with its colours: the first frame's for all
    const COLORS = Array.from({ length: 1000 }, (_, i) => (i % 40) % 16), ins = { colorram: COLORS, dx: 1, dy: 0, frames: 4 };
    const sc = run(js('screen_scroll'), ins, 7999);
    expect([sc.colorram, sc.prints[0]]).toEqual([COLORS, expect.stringContaining(" and their colours (with a colour RAM each they are 8000 bytes, and where the block is there is room for 7999: the first frame's colours for all the frames)")]);
    expect(run(py('screen_scroll'), ins, 7999)).toEqual(sc);
    expect(run(js('screen_scroll'), ins, 8000).colorram!.length).toBe(4000);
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

    // with the source's colours: scrolled, they move with it (a colour RAM a frame); where spaces come in, the colour there
    const COLORS = Array.from({ length: 1000 }, (_, i) => (i % 40) % 16), last = (c: number[]) => c.slice(-1000);
    const sc = run(js('screen_scroll'), { source: [SOURCE], colorram: COLORS, dx: 1, dy: 0, frames: 4 });
    expect(sc.colorram!.length).toBe(4000);
    expect(sc.colorram!.slice(0, 1000)).toEqual(COLORS);
    expect(sc.colorram!.slice(1000, 1040)).toEqual([COLORS[39], ...COLORS.slice(0, 39)]);
    expect(sc.prints[0]).toContain(' and a colour RAM each');
    expect(run(py('screen_scroll'), { source: [SOURCE], colorram: COLORS, dx: 1, dy: 0, frames: 4 })).toEqual(sc);
    const flat = run(set(js('screen_scroll'), 'const wrap = true;', 'const wrap = false;'), { source: [SOURCE], colorram: COLORS, dx: 3, dy: 0, frames: 2 });
    expect(last(flat.colorram!).slice(0, 5)).toEqual([0, 1, 2, 0, 1]);
    expect(run(set(py('screen_scroll'), 'WRAP = True', 'WRAP = False'), { source: [SOURCE], colorram: COLORS, dx: 3, dy: 0, frames: 2 })).toEqual(flat);
    // wiped and shone: the colours stay where they are, one colour RAM for all the frames (16 and over: their low four bits)
    for (const name of ['screen_wipe', 'screen_shine']) {
      const w = run(js(name), { source: [SOURCE], colorram: COLORS.map(c => c + 16) });
      expect([w.colorram, w.prints[0]], name).toEqual([COLORS, expect.stringContaining(' and their colours')]);
      expect(run(py(name), { source: [SOURCE], colorram: COLORS.map(c => c + 16) }), name).toEqual(w);
    }
    expect(fails(js('screen_wipe'), { colorram: [1, 2, 3] })).toContain('colorram: the 1000 colours of the source\'s screen (3 given)');
    expect(fails(py('screen_scroll'), { colorram: [1, 2, 3] })).toContain('colorram: the 1000 colours of the source\'s screen (3 given)');
  });
});
