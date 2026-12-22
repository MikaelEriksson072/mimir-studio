/* Char and bitmap animations (spec 10.7, Tecken- och bitmapanimationer): nine templates that make the frames of an
 * animation for a charset block (a frame a tile of cols × rows chars) and five that make a multicolour bitmap and its
 * colour cycle for a bitmap block, in JavaScript and in Python; and one of each that inverts (EOR) the chars or the
 * bitmap it is given and one that masks them with others (and, or, xor). Each runs by itself and with a block's inputs, and
 * Python's bytes are JavaScript's. The ones that move chars start from those of the source (hires or multicolour),
 * else from an arrow. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import { BITMAP_ANIM_JS, BITMAP_ANIM_PY, CHAR_ANIM_JS, CHAR_ANIM_PY, blockValue, gfxScriptFits, gfxSourceInput, parseBlockType, runJs, runPy, scriptBlockSpec, type ScriptEnv, type ScriptTemplate } from '../src';

const env: ScriptEnv = { files: [], names: new Map() };
beforeAll(async () => { await loadPython(); });

/** a template run, with a block's inputs when given: what it gives and printed */
function run(t: ScriptTemplate, inputs?: Record<string, unknown>) {
  const r = (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, inputs ? { block: { inputs } } : {});
  if (r.error) throw new Error(`${t.name} (${t.code}): ${r.error.msg} (line ${r.error.line})`);
  return { out: r.block!.outputs as Record<string, unknown>, prints: r.prints ?? [] };
}
/** a run that fails: its message */
function fails(t: ScriptTemplate, inputs: Record<string, unknown>) {
  return (t.code === 'py' ? runPy : runJs)(env, { source: t.source, pads: [] }, { block: { inputs } }).error?.msg ?? '';
}
/** a char animation run: its chars as bytes, how many frames and chars a frame, and their colours */
function chars(t: ScriptTemplate, inputs?: Record<string, unknown>) {
  const r = run(t, inputs);
  return { chars: blockValue(parseBlockType('char[]'), r.out.chars, 'chars') as number[][], count: r.out.count as number, tile: r.out.tile as number, colorram: r.out.colorram as number[], prints: r.prints };
}
/** a template with one of its settings changed */
const set = (t: ScriptTemplate, from: string, to: string): ScriptTemplate => {
  if (!t.source.includes(from)) throw new Error(`${t.name}: no "${from}"`);
  return { ...t, source: t.source.replace(from, to) };
};
/** a bitmap animation run: its picture's 8000 bytes and its cycle */
function bitmap(t: ScriptTemplate, inputs?: Record<string, unknown>) {
  const r = run(t, inputs);
  return { bytes: blockValue(parseBlockType('bitmap multicolor'), r.out.picture, 'picture') as number[], cycle: r.out.cycle as number[], prints: r.prints };
}
const cjs = (name: string) => CHAR_ANIM_JS.find(t => t.name === name)!;
const cpy = (name: string) => CHAR_ANIM_PY.find(t => t.name === name)!;
const bjs = (name: string) => BITMAP_ANIM_JS.find(t => t.name === name)!;
const bpy = (name: string) => BITMAP_ANIM_PY.find(t => t.name === name)!;
/** how many pixels a char has set */
const pixels = (c: number[]) => c.reduce((n, v) => n + v.toString(2).replace(/0/g, '').length, 0);
/** an arrow pointing up, not symmetric: a char of the source */
const UP = [0x18, 0x3c, 0x7e, 0xff, 0x18, 0x18, 0x18, 0x00];
const ror = (v: number) => (v >> 1) | ((v & 1) << 7);
/** a multicolour pixel of a bitmap's bytes (x 0 to 159, y 0 to 199) */
const mcPixel = (b: number[], x: number, y: number) => (b[(y >> 3) * 320 + (x >> 2) * 8 + (y & 7)] >> (6 - 2 * (x & 3))) & 3;

describe('the char animations', () => {
  it('are eleven, in JavaScript and in Python, for a charset block; three move chars of the source, one inverts them and one masks them', () => {
    expect(CHAR_ANIM_JS.map(t => t.name)).toEqual(['chars_water', 'chars_flames', 'chars_coin', 'chars_twinkle', 'chars_fade', 'chars_stripes', 'chars_scroll', 'chars_turn', 'chars_dissolve', 'chars_invert', 'chars_mask']);
    expect(CHAR_ANIM_PY.map(t => [t.name, t.title])).toEqual(CHAR_ANIM_JS.map(t => [t.name, t.title]));
    for (const t of [...CHAR_ANIM_JS, ...CHAR_ANIM_PY]) {
      expect(t.title, t.name).toMatch(/^Char animation: /);
      expect(gfxScriptFits(t as { source: string; code: 'js' | 'py' }, 'char'), t.name).toBe(true);
      expect(gfxScriptFits(t as { source: string; code: 'js' | 'py' }, 'sprite'), t.name).toBe(false);
      expect(gfxSourceInput(scriptBlockSpec(t.source, t.code!), 'char')?.name ?? null, t.name).toBe(['chars_scroll', 'chars_turn', 'chars_dissolve', 'chars_invert', 'chars_mask'].includes(t.name) ? 'source' : null);
    }
  });

  it('each makes its frames, its own and a block\'s, a tile of cols × rows chars a frame, and Python\'s are JavaScript\'s byte for byte', () => {
    // (the one that inverts and the one that masks have no frames of their own: a char for each char of the source)
    for (const t of CHAR_ANIM_JS.filter(x => !/^chars_(invert|mask)$/.test(x.name))) {
      const own = chars(t), p = chars(cpy(t.name));
      expect(own.chars.length, t.name).toBe(own.count * own.tile);
      expect(p, t.name).toEqual(own);
      // (each frame draws something, but the fade's first, which is empty, and the dissolve's last, which has gone)
      const frames = Array.from({ length: own.count }, (_, f) => own.chars.slice(f * own.tile, (f + 1) * own.tile));
      const empty = frames.map((cs, f) => (cs.every(c => pixels(c) === 0) ? f : -1)).filter(f => f >= 0);
      expect(empty, t.name).toEqual(t.name === 'chars_fade' ? [0] : t.name === 'chars_dissolve' ? [own.count - 1] : []);
      // a block's: 3 frames of 2 × 2 chars (a quarter turn needs a square tile: it is)
      const b = chars(t, { frames: 3, cols: 2, rows: 2 }), bp = chars(cpy(t.name), { frames: 3, cols: 2, rows: 2 });
      expect([b.count, b.tile, b.chars.length], t.name).toEqual([3, 4, 12]);
      expect(bp, t.name).toEqual(b);
    }
    expect(chars(cjs('chars_water')).prints).toEqual(['8 frames of waves, 2×1 chars each, and colours for each frame: a charset block given this script in the Inspector writes them into the source']);
    // a charset holds 256 chars
    expect(fails(cjs('chars_coin'), { frames: 65, cols: 2, rows: 2 })).toContain('260 chars: a charset holds 256');
    expect(fails(cpy('chars_coin'), { frames: 65, cols: 2, rows: 2 })).toContain('260 chars: a charset holds 256');
  });

  it('draw what they say: waves and stripes that loop, a fade from empty to full, flames from a seed', () => {
    // a loop in the frames: twice as many, every other one, are the same (a wave or a stripe on in all of them), all different
    for (const name of ['chars_water', 'chars_stripes']) {
      const eight = chars(cjs(name)), k = eight.count, sixteen = chars(cjs(name), { frames: 2 * k }), n = eight.tile;
      const frame = (r: typeof eight, f: number) => r.chars.slice(f * n, (f + 1) * n);
      for (let f = 0; f < k; f++) expect(frame(sixteen, 2 * f), `${name} ${f}`).toEqual(frame(eight, f));
      expect(new Set(Array.from({ length: k }, (_, f) => frame(eight, f).join('|'))).size, name).toBe(k);
    }
    const fade = chars(cjs('chars_fade')).chars;
    expect(fade.map(pixels)).toEqual([0, 8, 16, 24, 32, 40, 48, 56, 64]);
    expect(chars(cjs('chars_fade'), { out: true }).chars.map(pixels)).toEqual([64, 56, 48, 40, 32, 24, 16, 8, 0]);
    const flames = (seed: number) => chars(cjs('chars_flames'), { seed }).chars;
    expect(flames(2)).toEqual(flames(2));
    expect(flames(2)).not.toEqual(flames(1));
    expect(chars(cpy('chars_flames'), { seed: 2 }).chars).toEqual(flames(2));
    // the coin's front and back: an upright mark and a level one
    const coin = chars(cjs('chars_coin')).chars;
    expect(coin.slice(0, 4)).not.toEqual(coin.slice(16, 20));
  });

  it('give the colours of a frame\'s chars, a tile of them for each frame that changes with it and loops, or one tile for all', () => {
    const DRAWS = ['chars_water', 'chars_flames', 'chars_coin', 'chars_twinkle', 'chars_fade', 'chars_stripes'];
    const COLORS: Record<string, number[]> = { chars_water: [14, 3, 15, 1], chars_flames: [2, 8, 7, 1], chars_coin: [9, 8, 7, 1], chars_twinkle: [11, 12, 15, 1], chars_fade: [11, 12, 15, 1], chars_stripes: [1, 15, 12, 11] };
    const ram = (r: ReturnType<typeof chars>, f: number) => r.colorram.slice(f * r.tile, (f + 1) * r.tile);
    for (const name of DRAWS) {
      const own = chars(cjs(name)), b = chars(cjs(name), { frames: 3, cols: 2, rows: 2 });
      // a colour for each char of each frame, of the four
      expect([own.colorram.length, b.colorram.length], name).toEqual([own.count * own.tile, 12]);
      expect(own.colorram.every(c => COLORS[name].includes(c)), name).toBe(true);
      expect(new Set(Array.from({ length: own.count }, (_, f) => ram(own, f).join())).size, name).toBeGreaterThan(1);
      // other colours: those given
      expect(chars(cjs(name), { colors: [0, 2, 4, 5] }).colorram.every(c => [0, 2, 4, 5].includes(c)), name).toBe(true);
      // one tile for all the frames (perframe false), in both languages
      const one = chars(set(cjs(name), 'const perframe = true;', 'const perframe = false;')), onep = chars(set(cpy(name), 'PERFRAME = True', 'PERFRAME = False'));
      expect([one.colorram.length, one.prints[0]], name).toEqual([one.tile, expect.stringContaining(', and their colours')]);
      expect(onep, name).toEqual(one);
    }
    // the waves and the stripes loop in their colours too
    for (const name of ['chars_water', 'chars_stripes']) {
      const eight = chars(cjs(name)), sixteen = chars(cjs(name), { frames: 2 * eight.count });
      for (let f = 0; f < eight.count; f++) expect(ram(sixteen, 2 * f), `${name} ${f}`).toEqual(ram(eight, f));
    }
    // the coin facing you white, edge on brown; the star dim then bright; the fade from dark grey to white
    const coin = chars(cjs('chars_coin'));
    expect([ram(coin, 0)[0], ram(coin, 2)[0]]).toEqual([1, 9]);
    const star = chars(cjs('chars_twinkle'));
    expect([ram(star, 0), ram(star, 4)]).toEqual([[11], [1]]);
    const fade = chars(cjs('chars_fade')).colorram;
    expect([fade[0], fade[fade.length - 1]]).toEqual([11, 1]);
    expect(chars(cjs('chars_fade'), { out: true }).colorram.slice(-1)).toEqual([11]);
    // the stripes' colours run along a char a step: a frame's are the one before's a char on
    const stripes = chars(cjs('chars_stripes'), { cols: 4, rows: 1 });
    expect(ram(stripes, 1).slice(1)).toEqual(ram(stripes, 0).slice(0, 3));
    // the flames: each char by its heat, from a seed
    expect(chars(cjs('chars_flames'), { seed: 2 }).colorram).toEqual(chars(cpy('chars_flames'), { seed: 2 }).colorram);
  });

  it('move the source\'s colours with its chars: scrolled, turned; dissolving they stay; none without them', () => {
    // none given: none
    for (const name of ['chars_scroll', 'chars_turn', 'chars_dissolve']) expect(chars(cjs(name), { source: [UP] }).colorram, name).toEqual([]);
    // scrolled a char a frame: the colours a char on
    const sc = chars(cjs('chars_scroll'), { source: [UP, UP], cols: 2, rows: 1, frames: 2, dx: 8, colorram: [3, 5] });
    expect([sc.colorram, sc.prints[0]]).toEqual([[3, 5, 5, 3], expect.stringContaining(', and colours for each frame')]);
    expect(chars(cpy('chars_scroll'), { source: [UP, UP], cols: 2, rows: 1, frames: 2, dx: 8, colorram: [3, 5] })).toEqual(sc);
    // a pixel a frame: the char's middle comes from the other char after 5 of them
    const slow = chars(cjs('chars_scroll'), { source: [UP, UP], cols: 2, rows: 1, frames: 6, colorram: [3, 5] });
    expect([slow.colorram.slice(8, 10), slow.colorram.slice(10, 12)]).toEqual([[3, 5], [5, 3]]);
    // without wrap a char whose middle comes from outside keeps its own colour
    expect(chars(set(cjs('chars_scroll'), 'const wrap = true;', 'const wrap = false;'), { source: [UP, UP], cols: 2, rows: 1, frames: 2, dx: 8, colorram: [3, 5] }).colorram).toEqual([3, 5, 3, 3]);
    // turned a quarter clockwise: a tile of 2 × 2 colours turns with it
    const tu = chars(cjs('chars_turn'), { source: [UP, UP, UP, UP], cols: 2, rows: 2, frames: 2, colorram: [1, 2, 3, 4] });
    expect(tu.colorram).toEqual([1, 2, 3, 4, 3, 1, 4, 2]);
    expect(chars(cpy('chars_turn'), { source: [UP, UP, UP, UP], cols: 2, rows: 2, frames: 2, colorram: [1, 2, 3, 4] })).toEqual(tu);
    // dissolving: one tile for all (multicolour 8 and more kept; over 15 its low four bits)
    const di = chars(cjs('chars_dissolve'), { source: [UP, UP], cols: 2, rows: 1, colorram: [13, 17] });
    expect([di.colorram, di.prints[0]]).toEqual([[13, 1], expect.stringContaining(', and their colours')]);
    expect(chars(cpy('chars_dissolve'), { source: [UP, UP], cols: 2, rows: 1, colorram: [13, 17] })).toEqual(di);
    // fewer than the tile's chars
    expect(fails(cjs('chars_scroll'), { source: [UP, UP], cols: 2, rows: 1, colorram: [3] })).toContain('colorram: the colours of the tile\'s 2 chars, cols × rows (1 given)');
    expect(fails(cpy('chars_turn'), { source: [UP, UP, UP, UP], cols: 2, rows: 2, colorram: [3] })).toContain('colorram: the colours of the tile\'s 4 chars, cols × rows (1 given)');
  });

  it('move the chars of the source: scrolled round, turned a quarter, dissolving; an arrow when it gives none', () => {
    // scrolled a pixel right each frame, round: the second frame the char's bytes turned right, the ninth the first
    const s = chars(cjs('chars_scroll'), { source: [UP], frames: 9 });
    expect(s.chars[0]).toEqual(UP);
    expect(s.chars[1]).toEqual(UP.map(ror));
    expect(s.chars[8]).toEqual(UP);
    expect(s.prints[0]).toContain('of the source\'s chars scrolled');
    // up a pixel each frame: its rows round
    expect(chars(cjs('chars_scroll'), { source: [UP], frames: 2, dx: 0, dy: -1 }).chars[1]).toEqual([...UP.slice(1), UP[0]]);
    // the tile at first: the second char of the source
    expect(chars(cjs('chars_scroll'), { source: [new Array(8).fill(0), UP], first: 1, frames: 1 }).chars).toEqual([UP]);
    expect(fails(cjs('chars_scroll'), { source: [UP], first: 1 })).toContain('the source has 1 chars: a tile of 1 from char 1 needs 2');
    // multicolour: a pixel is two bits, it moves two bits a frame
    const mc = chars(cjs('chars_scroll'), { source: [[0b11000000, 0, 0, 0, 0, 0, 0, 0]], multicolor: true, frames: 2 });
    expect(mc.chars[1][0]).toBe(0b00110000);
    // turned a quarter clockwise: the arrow pointing up points right, then down, then left, then up again
    const turned = chars(cjs('chars_turn'), { source: [UP], frames: 5 }).chars;
    expect(turned[0]).toEqual(UP);
    expect(turned[2]).toEqual([...UP].reverse().map(v => parseInt(v.toString(2).padStart(8, '0').split('').reverse().join(''), 2)));
    expect(turned[4]).toEqual(UP);
    expect(turned[1]).not.toEqual(turned[3]);
    expect(chars(cjs('chars_turn'), { source: [UP], frames: 2, clockwise: false }).chars[1]).toEqual(turned[3]);
    expect(chars(cpy('chars_turn'), { source: [UP], frames: 5 }).chars).toEqual(turned);
    // a quarter turn wants a square tile of hires chars
    expect(fails(cjs('chars_turn'), { source: [UP, UP], cols: 2, rows: 1 })).toContain('a quarter turn needs a square tile');
    expect(fails(cjs('chars_turn'), { source: [UP], multicolor: true })).toContain('a multicolour char\'s pixels are two wide');
    // dissolving: fewer pixels each frame, to none
    const gone = chars(cjs('chars_dissolve'), { source: [UP] }).chars;
    expect(gone[0]).toEqual(UP);
    for (let f = 1; f < 8; f++) expect(pixels(gone[f])).toBeLessThanOrEqual(pixels(gone[f - 1]));
    expect(pixels(gone[7])).toBe(0);
    // no chars: an arrow pointing right (an empty char is none)
    const arrow = chars(cjs('chars_scroll'), { source: [new Array(8).fill(0)], frames: 1 });
    expect(pixels(arrow.chars[0])).toBeGreaterThan(10);
    expect(arrow.prints[0]).toContain('an arrow (the source gives none)');
  });

  it('inverts the chars of the source: a char for each, every byte EORed with the mask (a word: a byte for every other row), the colours as they were given; an arrow when it gives none', () => {
    const inv = (v: number) => v ^ 0xff, EMPTY = new Array<number>(8).fill(0);
    // alone: the arrow the ones that move chars start from, inverted
    const own = chars(cjs('chars_invert')), arrow = chars(cjs('chars_scroll'), { source: [EMPTY], frames: 1 }).chars[0];
    expect(own.chars).toEqual([arrow.map(inv)]);
    expect([own.count, own.tile, own.colorram]).toEqual([1, 1, []]);
    expect(own.prints).toEqual(['1 char of an arrow (the source gives none) inverted (EOR $ffff): a charset block given this script in the Inspector writes them into the source']);
    expect(chars(cpy('chars_invert'))).toEqual(own);
    // every char of the source, the empty one too: all of it set
    const three = chars(cjs('chars_invert'), { source: [UP, EMPTY, UP.map(ror)] });
    expect(three.chars).toEqual([UP.map(inv), new Array(8).fill(0xff), UP.map(ror).map(inv)]);
    expect([three.count, three.tile, three.prints[0]]).toEqual([3, 1, expect.stringContaining('3 chars of the source\'s chars inverted (EOR $ffff)')]);
    expect(chars(cpy('chars_invert'), { source: [UP, EMPTY, UP.map(ror)] })).toEqual(three);
    // another mask turns only its bits, and twice is as it was
    const half = chars(cjs('chars_invert'), { source: [UP], mask: 0xf0f0 });
    expect(half.chars).toEqual([UP.map(v => v ^ 0xf0)]);
    expect(half.prints[0]).toContain('(EOR $f0f0)');
    expect(chars(cjs('chars_invert'), { source: half.chars, mask: 0xf0f0 }).chars).toEqual([UP]);
    expect(chars(cpy('chars_invert'), { source: [UP], mask: 0xf0f0 })).toEqual(half);
    // a byte for every other row: $aa55 is a checkerboard (a char's rows 0, 2, 4 and 6 get $aa, the others $55)
    const checker = chars(cjs('chars_invert'), { source: [UP, EMPTY], mask: 0xaa55 });
    expect(checker.chars).toEqual([UP.map((v, i) => v ^ (i & 1 ? 0x55 : 0xaa)), [0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55]]);
    expect(checker.prints[0]).toContain('(EOR $aa55)');
    expect(chars(cpy('chars_invert'), { source: [UP, EMPTY], mask: 0xaa55 })).toEqual(checker);
    expect(chars(cjs('chars_invert'), { source: checker.chars, mask: 0xaa55 }).chars).toEqual([UP, EMPTY]);
    // $ff00 turns every other row, and a value of one byte ($ff is $00ff) the rows between them
    expect(chars(cjs('chars_invert'), { source: [UP, EMPTY], mask: 0xff00 }).chars[1]).toEqual([0xff, 0, 0xff, 0, 0xff, 0, 0xff, 0]);
    expect(chars(cjs('chars_invert'), { source: [UP, EMPTY], mask: 0xff }).chars[1]).toEqual([0, 0xff, 0, 0xff, 0, 0xff, 0, 0xff]);
    expect(chars(cpy('chars_invert'), { source: [UP, EMPTY], mask: 0xff })).toEqual(chars(cjs('chars_invert'), { source: [UP, EMPTY], mask: 0xff }));
    // frames of a tile: 8 chars in tiles of 2 × 2 are 2 frames, and the colours given go on (their low four bits)
    const eight = { source: new Array(8).fill(UP), cols: 2, rows: 2, colorram: [1, 2, 3, 20] };
    const tiles = chars(cjs('chars_invert'), eight);
    expect([tiles.chars.length, tiles.count, tiles.tile, tiles.colorram, tiles.prints[0]]).toEqual([8, 2, 4, [1, 2, 3, 4], expect.stringContaining(', and their colours')]);
    expect(chars(cpy('chars_invert'), eight)).toEqual(tiles);
    // none given: an arrow in the tile, multicolour too (its head 3, its shaft 1)
    const mc = chars(cjs('chars_invert'), { cols: 2, rows: 1, multicolor: true, mask: 0 });
    expect([mc.chars.length, mc.count, mc.tile]).toEqual([2, 1, 2]);
    expect(mc.chars[0][3] & 3).toBe(1);
    expect(mc.chars[1][3] >> 6).toBe(3);
    expect(chars(cpy('chars_invert'), { cols: 2, rows: 1, multicolor: true, mask: 0 })).toEqual(mc);
    // an empty char left empty (emptyToo false)
    expect(chars(set(cjs('chars_invert'), 'const emptyToo = true;', 'const emptyToo = false;'), { source: [UP, EMPTY] }).chars).toEqual([UP.map(inv), EMPTY]);
    expect(chars(set(cpy('chars_invert'), 'EMPTY_TOO = True', 'EMPTY_TOO = False'), { source: [UP, EMPTY] }).chars).toEqual([UP.map(inv), EMPTY]);
    // a tile is a char at least, and a charset holds 256
    expect(fails(cjs('chars_invert'), { cols: 0 })).toContain('cols and rows: 1 at least');
    expect(fails(cjs('chars_invert'), { source: new Array(257).fill(UP) })).toContain('257 chars: a charset holds 256');
    expect(fails(cpy('chars_invert'), { source: new Array(257).fill(UP) })).toContain('257 chars: a charset holds 256');
  });
});

describe('the bitmap animations', () => {
  it('are seven, in JavaScript and in Python, for a bitmap block; two take a bitmap in', () => {
    expect(BITMAP_ANIM_JS.map(t => t.name)).toEqual(['bitmap_tunnel', 'bitmap_spiral', 'bitmap_ripples', 'bitmap_plasma', 'bitmap_waves', 'bitmap_invert', 'bitmap_mask']);
    expect(BITMAP_ANIM_PY.map(t => [t.name, t.title])).toEqual(BITMAP_ANIM_JS.map(t => [t.name, t.title]));
    for (const t of [...BITMAP_ANIM_JS, ...BITMAP_ANIM_PY]) {
      expect(t.title, t.name).toMatch(/^Bitmap animation: /);
      expect(gfxScriptFits(t as { source: string; code: 'js' | 'py' }, 'bitmap'), t.name).toBe(true);
      expect(gfxSourceInput(scriptBlockSpec(t.source, t.code!), 'bitmap')?.name ?? null, t.name).toBe(/^bitmap_(invert|mask)$/.test(t.name) ? 'source' : null);
    }
  });

  it('each makes a multicolour bitmap in bands of its four pixels and a cycle of four steps, and Python\'s are JavaScript\'s', () => {
    for (const t of BITMAP_ANIM_JS.filter(x => !/^bitmap_(invert|mask)$/.test(x.name))) {
      const own = bitmap(t), p = bitmap(bpy(t.name));
      expect(own.bytes.length, t.name).toBe(8000);
      expect(p, t.name).toEqual(own);
      // every one of the four pixels is in the picture
      const seen = new Set<number>();
      for (let y = 0; y < 200; y += 3) for (let x = 0; x < 160; x += 3) seen.add(mcPixel(own.bytes, x, y));
      expect([...seen].sort(), t.name).toEqual([0, 1, 2, 3]);
      // the cycle: each step gives each pixel the colour the pixel before it had the step before
      expect(own.cycle.length, t.name).toBe(12);
      const colourOf = (s: number, v: number) => [own.cycle[3 * s], own.cycle[3 * s + 1] >> 4, own.cycle[3 * s + 1] & 15, own.cycle[3 * s + 2]][v];
      for (let s = 1; s < 4; s++) for (let v = 1; v < 4; v++) expect(colourOf(s, v), `${t.name} step ${s}`).toBe(colourOf(s - 1, v - 1));
      expect(own.prints[0], t.name).toMatch(/^a multicolour bitmap of .* and its colour cycle of 4 steps: a bitmap block/);
    }
    // the colours of the block's input, first as they are
    const mine = bitmap(bjs('bitmap_waves'), { colors: [1, 2, 3, 4], height: 12, length: 80, width: 8 });
    expect(mine.cycle.slice(0, 3)).toEqual([1, 0x23, 4]);
    expect(fails(bjs('bitmap_waves'), { colors: [1, 2, 3, 16], height: 12, length: 80, width: 8 })).toContain('colors: 4 colours, each 0 to 15');
    expect(fails(bpy('bitmap_waves'), { colors: [1, 2, 3], height: 12, length: 80, width: 8 })).toContain('colors: 4 colours, each 0 to 15');
  });

  it('draw what they say: ripples round drops from a seed, waves that flow down', () => {
    const drops = (seed: number) => bitmap(bjs('bitmap_ripples'), { colors: [6, 14, 3, 1], drops: 3, width: 6, seed }).bytes;
    expect(drops(5)).not.toEqual(drops(1));
    expect(bitmap(bpy('bitmap_ripples'), { colors: [6, 14, 3, 1], drops: 3, width: 6, seed: 5 }).bytes).toEqual(drops(5));
    // flat waves (height 0): bands across, the pixel the band down the picture
    const flat = bitmap(bjs('bitmap_waves'), { colors: [6, 4, 14, 3], height: 0, length: 80, width: 8 }).bytes;
    for (const y of [0, 7, 8, 100, 199]) for (const x of [0, 80, 159]) expect(mcPixel(flat, x, y), `${x}, ${y}`).toBe(Math.floor((y + 0.5 - 100) / 8 + 400) % 4);
  });

  it('inverts the bitmap of the source: every byte EORed with the mask (a word: a byte for every other row), the colour cycle as it was given; rings when it gives none', () => {
    /** the bitmap it gives (drawn as the block says: its type says neither), its cycle and what it printed */
    const inverted = (t: ScriptTemplate, inputs?: Record<string, unknown>) => { const r = run(t, inputs); return { bytes: blockValue(parseBlockType('bitmap'), r.out.picture, 'picture') as number[], cycle: r.out.cycle as number[], prints: r.prints }; };
    const hires = (b: number[], x: number, y: number) => (b[(y >> 3) * 320 + (x >> 3) * 8 + (y & 7)] >> (7 - (x & 7))) & 1;
    // alone: rings round the middle, 8 pixels wide, inverted: the middle set, the first ring not
    const own = inverted(bjs('bitmap_invert'));
    expect(own.bytes.length).toBe(8000);
    expect([hires(own.bytes, 160, 100), hires(own.bytes, 169, 100), hires(own.bytes, 177, 100), hires(own.bytes, 160, 109)]).toEqual([1, 0, 1, 0]);
    expect(own.cycle).toEqual([]);
    expect(own.prints).toEqual(['a bitmap of rings (the source gives none) inverted (EOR $ffff): a bitmap block given this script in the Inspector writes them into the source']);
    expect(inverted(bpy('bitmap_invert'))).toEqual(own);
    // a tunnel inverted: every byte, so pixel 3 for 0 and 2 for 1, and its cycle goes on as it is
    const tunnel = bitmap(bjs('bitmap_tunnel')), given = { source: [tunnel.bytes], multicolor: true, cycle: tunnel.cycle };
    const inv = inverted(bjs('bitmap_invert'), given);
    expect(inv.bytes).toEqual(tunnel.bytes.map(v => v ^ 0xff));
    for (let y = 0; y < 200; y += 7) for (let x = 0; x < 160; x += 7) expect(mcPixel(inv.bytes, x, y), `${x}, ${y}`).toBe(3 - mcPixel(tunnel.bytes, x, y));
    expect(inv.cycle).toEqual(tunnel.cycle);
    expect(inv.prints).toEqual(['the source\'s bitmap inverted (EOR $ffff), and its colour cycle']);
    expect(inverted(bpy('bitmap_invert'), given)).toEqual(inv);
    // another mask turns only its bits, and twice is as it was
    const half = inverted(bjs('bitmap_invert'), { source: [tunnel.bytes], mask: 0x0f0f });
    expect(half.bytes).toEqual(tunnel.bytes.map(v => v ^ 0x0f));
    expect(inverted(bjs('bitmap_invert'), { source: [half.bytes], mask: 0x0f0f }).bytes).toEqual(tunnel.bytes);
    // a byte for every other row: $aa55 is a checkerboard, over the cells' edges too (a pixel is turned where x + y is even)
    const checker = inverted(bjs('bitmap_invert'), { source: [own.bytes], mask: 0xaa55 });
    expect(checker.bytes).toEqual(own.bytes.map((v, i) => v ^ (i & 1 ? 0x55 : 0xaa)));
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [7, 7], [8, 7], [7, 8], [8, 8], [160, 100], [319, 199], [318, 199]]) expect(hires(checker.bytes, x, y) ^ hires(own.bytes, x, y), `${x}, ${y}`).toBe((x + y) & 1 ? 0 : 1);
    expect(checker.prints).toEqual(['the source\'s bitmap inverted (EOR $aa55)']);
    expect(inverted(bpy('bitmap_invert'), { source: [own.bytes], mask: 0xaa55 })).toEqual(checker);
    expect(inverted(bjs('bitmap_invert'), { source: [checker.bytes], mask: 0xaa55 }).bytes).toEqual(own.bytes);
    // $ff00 turns every other row, and a value of one byte ($ff is $00ff) the rows between them
    expect(inverted(bjs('bitmap_invert'), { source: [own.bytes], mask: 0xff00 }).bytes).toEqual(own.bytes.map((v, i) => (i & 1 ? v : v ^ 0xff)));
    expect(inverted(bjs('bitmap_invert'), { source: [own.bytes], mask: 0xff }).bytes).toEqual(own.bytes.map((v, i) => (i & 1 ? v ^ 0xff : v)));
    expect(inverted(bpy('bitmap_invert'), { source: [own.bytes], mask: 0xff })).toEqual(inverted(bjs('bitmap_invert'), { source: [own.bytes], mask: 0xff }));
    // none given, multicolour: the rings in the four pixel values (mask 0: as they are), wider with the setting
    const mc = inverted(bjs('bitmap_invert'), { multicolor: true, mask: 0 });
    expect([0, 4, 8, 12].map(d => mcPixel(mc.bytes, 80 + d, 100))).toEqual([0, 1, 2, 3]);
    expect(inverted(bpy('bitmap_invert'), { multicolor: true, mask: 0 })).toEqual(mc);
    const wide = inverted(set(bjs('bitmap_invert'), 'const ring = 8;', 'const ring = 16;'), { mask: 0 });
    expect([hires(wide.bytes, 169, 100), hires(wide.bytes, 177, 100)]).toEqual([0, 1]);
    expect(inverted(set(bpy('bitmap_invert'), 'RING = 8', 'RING = 16'), { mask: 0 })).toEqual(wide);
  });
});

describe('the ones that mask', () => {
  const ops: Record<string, (a: number, b: number) => number> = { and: (a, b) => a & b, or: (a, b) => a | b, xor: (a, b) => a ^ b };
  const put = (a: number[], b: number[], op: string) => a.map((v, i) => ops[op](v, b[i]));

  it('chars with other chars: and, or, xor; the fewer start again, the colours go on; a disc when no mask is given', () => {
    const both = (inputs?: Record<string, unknown>) => { const r = chars(cjs('chars_mask'), inputs); expect(chars(cpy('chars_mask'), inputs)).toEqual(r); return r; };
    const LEFT = new Array(8).fill(0xf0), EMPTY8 = new Array(8).fill(0);
    // alone: the arrow through the disc
    const own = both({ cols: 2, rows: 2 }), arrow = chars(cjs('chars_scroll'), { source: [EMPTY8, EMPTY8, EMPTY8, EMPTY8], frames: 1, cols: 2, rows: 2 }).chars;
    expect([own.chars.length, own.count, own.tile]).toEqual([4, 1, 4]);
    expect(own.chars.every((c, k) => c.every((v, i) => (v & ~arrow[k][i]) === 0))).toBe(true);
    expect(own.chars.flat().some(v => v)).toBe(true);
    expect(both().prints).toEqual(['1 char of an arrow (the source gives none) AND a disc (no mask is given): a charset block given this script in the Inspector writes them into the source']);
    // the disc itself: ORed on a char, round in its tile, whole pixels in multicolour
    const disc = both({ source: [[0, 0, 0, 1, 0, 0, 0, 0]], op: 'or' }).chars[0];
    expect([disc[0], disc[3]]).toEqual([0x3c, 0xff]);
    const mc = both({ source: [[0, 0, 0, 1, 0, 0, 0, 0]], op: 'or', multicolor: true }).chars[0];
    expect(mc.every((v, i) => i === 3 || [0, 2, 4, 6].every(s => [0, 3].includes((v >> s) & 3)))).toBe(true);
    for (const op of ['and', 'or', 'xor']) {
      const r = both({ source: [UP], mask: [LEFT], op });
      expect(r.chars, op).toEqual([put(UP, LEFT, op)]);
      expect(r.prints).toEqual([`1 char of the source's chars ${op.toUpperCase()} the mask's 1`]);
    }
    expect(both({ source: [put(UP, LEFT, 'xor')], mask: [LEFT], op: 'xor' }).chars).toEqual([UP]);
    // one mask over every char, a tile's mask over each frame, a mask of more chars than the source; the colours go on
    const tiles = both({ source: [UP, LEFT, UP.map(ror), UP], mask: [LEFT, UP], op: 'xor', cols: 2, rows: 1, colorram: [1, 2, 3, 4] });
    expect(tiles.chars).toEqual([put(UP, LEFT, 'xor'), put(LEFT, UP, 'xor'), put(UP.map(ror), LEFT, 'xor'), put(UP, UP, 'xor')]);
    expect([tiles.count, tiles.tile, tiles.colorram]).toEqual([2, 2, [1, 2, 3, 4]]);
    expect(both({ source: [UP, LEFT], mask: [LEFT] }).chars).toEqual([put(UP, LEFT, 'and'), LEFT]);
    expect(both({ source: [UP], mask: [LEFT, EMPTY8, UP] }).chars).toEqual([put(UP, LEFT, 'and'), EMPTY8, UP]);
    for (const t of [cjs('chars_mask'), cpy('chars_mask')]) {
      expect(fails(t, { source: [UP], op: 'nand' })).toContain('op: "and", "or" or "xor", not "nand"');
      expect(fails(t, { source: [UP], mask: new Array(257).fill(LEFT) })).toContain('257 chars: a charset holds 256');
    }
  });

  it('a bitmap with another bitmap: and, or, xor, its colour cycle as it was given; a disc when no mask is given', () => {
    const masked = (t: ScriptTemplate, inputs?: Record<string, unknown>) => { const r = run(t, inputs); return { bytes: blockValue(parseBlockType('bitmap'), r.out.picture, 'picture') as number[], cycle: r.out.cycle as number[], prints: r.prints }; };
    const both = (inputs?: Record<string, unknown>) => { const r = masked(bjs('bitmap_mask'), inputs); expect(masked(bpy('bitmap_mask'), inputs)).toEqual(r); return r; };
    const hires = (b: number[], x: number, y: number) => (b[(y >> 3) * 320 + (x >> 3) * 8 + (y & 7)] >> (7 - (x & 7))) & 1;
    const tunnel = bitmap(bjs('bitmap_tunnel')), waves = bitmap(bjs('bitmap_waves')).bytes;
    // alone: the rings through a disc of radius 80
    const own = both();
    expect([hires(own.bytes, 169, 100), hires(own.bytes, 160 + 90, 100)]).toEqual([1, 0]);
    expect(own.prints).toEqual(['a bitmap of rings (the source gives none) AND a disc (no mask is given): a bitmap block given this script in the Inspector writes them into the source']);
    for (const op of ['and', 'or', 'xor']) {
      const r = both({ source: [tunnel.bytes], mask: [waves], op, multicolor: true, cycle: tunnel.cycle });
      expect(r.bytes, op).toEqual(put(tunnel.bytes, waves, op));
      expect(r.cycle).toEqual(tunnel.cycle);
      expect(r.prints).toEqual([`the source's bitmap ${op.toUpperCase()} the mask, and its colour cycle`]);
    }
    expect(both({ source: [put(tunnel.bytes, waves, 'xor')], mask: [waves], op: 'xor' }).bytes).toEqual(tunnel.bytes);
    // the disc in whole pixels when it is multicolour: the tunnel inside it, nothing outside
    const seen = both({ source: [tunnel.bytes], multicolor: true }).bytes;
    expect([70, 80, 90].map(x => mcPixel(seen, x, 100))).toEqual([70, 80, 90].map(x => mcPixel(tunnel.bytes, x, 100)));
    expect(Array.from({ length: 30 }, (_, x) => mcPixel(seen, x, 100)).every(v => v === 0)).toBe(true);
    for (const t of [bjs('bitmap_mask'), bpy('bitmap_mask')]) expect(fails(t, { op: 'nand' })).toContain('op: "and", "or" or "xor", not "nand"');
  });
});
