/* =====================================================================
 * Screen animations (spec 10.7, Skärmanimationer): templates in JavaScript and Python that make the frames of an
 * animation for a screen block of an Assembler project, each frame a whole screen of 1000 screen codes (40 × 25),
 * one after another: a program shows one by copying it to the screen. The Inspector's Script gives a screen block one
 * of them, and the block's lines are the screens it makes. Six draw their own (a plasma, fire, a tunnel, stars flying,
 * a checker floor, Conway's Life) and give their colours too, one colour RAM for all the frames; three move the screen
 * of the source they are given (scrolled, wiped in or out, a shine across it): the screen drawn in the block, which the
 * Inspector keeps as the block's label with _base after it (asmGfxWrap), else a box with a word in it.
 * The Python ones are the JavaScript ones written in Python, one for one, the same screens from the same inputs.
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';
import { animTemplate, CHANCE, code, type Code } from './anim-kit';

/** what every screen animation's comment says first */
const MADE = [
  'A screen animation for a screen block of an Assembler project: the',
  'Inspector\'s Script (under the block\'s Type) gives the block this script,',
  'and the block\'s lines are then the screens it makes, under the block\'s',
  'label: a frame after another, each 1000 screen codes (40 × 25). count is',
  'a constant of how many frames there are. A program shows a frame by',
  'copying its 1000 bytes to the screen (where $d018 says). An input changed',
  'in the Inspector makes the block again.',
];
/** and what the ones that draw their own say of their colours */
const PAINTED = [
  'colorram is its colours, under the block\'s label with _colorram after',
  'it: copy its 1000 bytes to colour RAM ($d800) once, for all the frames.',
  'colors are the four colours it paints with, 0 to 15.',
];
/** and what the ones that move a screen of the source say of it */
const MOVED = [
  'source is the screen it starts from: a label of a screen block of the',
  'source (its first screen). Given a block with a screen drawn in it, the',
  'Inspector keeps it as the block\'s label with _base after it',
  '(screen_base) and gives it here: draw in it and Run. With none it moves a',
  'box with a word in it. Its colours are the program\'s: colour RAM stays',
  'as it is.',
];
/** the end of what a run prints when no block ran it */
const NOTE = ': a screen block given this script in the Inspector writes them into the source';

/** the declarations of the outputs every screen animation has, and the colours of those that draw their own */
const OUTS = [
  '// @out screens:    screen[frames] // the screens, a frame after another (1000 screen codes each), under the block\'s label',
  '// @out count:      number         // how many frames there are, as a constant',
];
const COLORRAM = '// @out colorram:   byte[]         // the colours of all the frames: copy its 1000 bytes to colour RAM ($d800) once';
/** how many frames, and the colours one that draws its own paints with */
const FRAMES = (n: number, what: string) => `// @in  frames:     byte = ${n}${' '.repeat(Math.max(1, 7 - String(n).length))}// how many frames${what} (at most 32: a screen is 1000 bytes)`;
const COLORS = (c: readonly number[], names: string) =>
  `// @in  colors:     byte[4] = [${c.join(', ')}]  // the four colours it paints with, 0 to 15: ${names}`;
/** the source the ones that move a screen take */
const SOURCE = '// @in  source:     screen[] = []  // the screen to start from: a label of a screen block (the Inspector gives the one drawn in the block, kept as label_base); none: a box';

/* ---- the drawing every animation that draws its own has ---- */

const DRAW: Record<Code, string[]> = {
  js: code(`
const { frames, colors } = block.inputs;
if (frames < 1 || frames > 32) throw new Error("frames: 1 to 32 (a screen is 1000 bytes: 32 of them are 32000)");
if (colors.length !== 4 || colors.some(c => c > 15)) throw new Error("colors: 4 colours, each 0 to 15");
// the shades a cell can have, from empty to full: a space, a dot, a colon, a checker, a solid block (screen codes)
const SHADES = [0x20, 0x2e, 0x3a, 0x66, 0xa0];
// a screen: 25 rows of 40 screen codes, all spaces
const screen = () => Array.from({ length: 25 }, () => new Array(40).fill(0x20));
// a shade from 0 (empty) to 1 (full)
const shade = v => SHADES[Math.max(0, Math.min(4, Math.floor(v * 5)))];
// the colour RAM: each cell one of the four colours, the one band(x, y) says (0 to 3, and round)
const paint = band => {
  const ram = [];
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) ram.push(colors[((band(x, y) % 4) + 4) % 4]);
  return ram;
};
// the screens given, and their colours
const give = (list, colorram, what) => {
  block.output("screens", list);
  block.output("count", list.length);
  block.output("colorram", colorram);
  print(list.length + " screens of " + what + " and their colours" + (block.run ? "" : "${NOTE}"));
};`),
  py: code(`
import math

frames, colors = block.inputs.frames, list(block.inputs.colors)
if frames < 1 or frames > 32:
    raise ValueError("frames: 1 to 32 (a screen is 1000 bytes: 32 of them are 32000)")
if len(colors) != 4 or any(c > 15 for c in colors):
    raise ValueError("colors: 4 colours, each 0 to 15")
# the shades a cell can have, from empty to full: a space, a dot, a colon, a checker, a solid block (screen codes)
SHADES = [0x20, 0x2e, 0x3a, 0x66, 0xa0]

# a screen: 25 rows of 40 screen codes, all spaces
def screen():
    return [[0x20] * 40 for _ in range(25)]

# a shade from 0 (empty) to 1 (full)
def shade(v):
    return SHADES[max(0, min(4, math.floor(v * 5)))]

# the colour RAM: each cell one of the four colours, the one band(x, y) says (0 to 3, and round)
def paint(band):
    return [colors[band(x, y) % 4] for y in range(25) for x in range(40)]

# the screens given, and their colours
def give(screens, colorram, what):
    block.output("screens", screens)
    block.output("count", len(screens))
    block.output("colorram", colorram)
    print(f"{len(screens)} screens of {what} and their colours" + ("" if block.run else "${NOTE}"))`),
};

/* ---- the screen the ones that move a screen start from ---- */

const MOVE: Record<Code, string[]> = {
  js: code(`
const { source, frames } = block.inputs;
if (frames < 1 || frames > 32) throw new Error("frames: 1 to 32 (a screen is 1000 bytes: 32 of them are 32000)");
// a screen: 25 rows of 40 screen codes, all spaces
const screen = () => Array.from({ length: 25 }, () => new Array(40).fill(0x20));
// the source's first screen (own) when its cells are not all the same (a cleared screen), else a box with a word in it
const given = source.length > 0 ? Array.from(source[0]) : [];
const own = given.some(v => v !== given[0]), picture = screen();
if (own) for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) picture[y][x] = given[40 * y + x];
else {
  for (let x = 11; x < 29; x++) picture[8][x] = picture[16][x] = 0x40;
  for (let y = 9; y < 16; y++) picture[y][10] = picture[y][29] = 0x5d;
  [picture[8][10], picture[8][29], picture[16][10], picture[16][29]] = [0x55, 0x49, 0x4a, 0x4b];
  "MIMIR".split("").forEach((c, i) => { picture[12][17 + i] = c.charCodeAt(0) - 64; });
}
// a cell of the picture: a space outside it, or (wrap) the one at the other side
const cell = (x, y, wrap = false) => {
  if (wrap) {
    x = ((x % 40) + 40) % 40;
    y = ((y % 25) + 25) % 25;
  }
  return x >= 0 && x < 40 && y >= 0 && y < 25 ? picture[y][x] : 0x20;
};
// the screens given
const give = (list, what) => {
  block.output("screens", list);
  block.output("count", list.length);
  print(list.length + " screens of " + what + (block.run ? "" : "${NOTE}"));
};
const whose = own ? "the source's screen" : "a box (the source gives none)";`),
  py: code(`
import math

source, frames = block.inputs.source, block.inputs.frames
if frames < 1 or frames > 32:
    raise ValueError("frames: 1 to 32 (a screen is 1000 bytes: 32 of them are 32000)")

# a screen: 25 rows of 40 screen codes, all spaces
def screen():
    return [[0x20] * 40 for _ in range(25)]

# the source's first screen (own) when its cells are not all the same (a cleared screen), else a box with a word in it
given = list(source[0]) if len(source) > 0 else []
own = any(v != given[0] for v in given)
picture = screen()
if own:
    for y in range(25):
        for x in range(40):
            picture[y][x] = given[40 * y + x]
else:
    for x in range(11, 29):
        picture[8][x] = picture[16][x] = 0x40
    for y in range(9, 16):
        picture[y][10] = picture[y][29] = 0x5d
    picture[8][10], picture[8][29], picture[16][10], picture[16][29] = 0x55, 0x49, 0x4a, 0x4b
    for i, c in enumerate("MIMIR"):
        picture[12][17 + i] = ord(c) - 64

# a cell of the picture: a space outside it, or (wrap) the one at the other side
def cell(x, y, wrap=False):
    if wrap:
        x, y = x % 40, y % 25
    return picture[y][x] if 0 <= x < 40 and 0 <= y < 25 else 0x20

# the screens given
def give(screens, what):
    block.output("screens", screens)
    block.output("count", len(screens))
    print(f"{len(screens)} screens of {what}" + ("" if block.run else "${NOTE}"))

whose = "the source's screen" if own else "a box (the source gives none)"`),
};

interface ScreenAnim {
  name: string; title: string; about: string; boxTitle: string;
  text: string[];
  moves?: boolean;
  decl: string[];
  settings: Record<Code, string[]>;
  body: Record<Code, string[]>;
}

const ANIMS: ScreenAnim[] = [
  {
    name: 'screen_plasma', title: 'Screen animation: plasma', boxTitle: 'A plasma, a screen animation',
    about: 'Screens of a plasma of waves in shades of chars, flowing in a loop, and its colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['A plasma: a few waves added up, across, aslant and round a point, each', 'cell a shade from a space to a solid block; the waves move on a whole', 'turn in the frames, so that it loops. Its colours are in bands of', 'slower waves.'],
    decl: [
      '// @about Screens of a plasma of waves in shades of chars, flowing in a loop',
      FRAMES(8, ': a whole turn of the waves'),
      '// @in  scale:      byte = 5       // how big its waves are, in cells',
      COLORS([14, 3, 13, 1], 'light blue, cyan, light green, white'),
    ],
    settings: {
      js: ['const layers = 3;           // how many waves are added, 1 to 3: more, a busier plasma'],
      py: ['LAYERS = 3                  # how many waves are added, 1 to 3: more, a busier plasma'],
    },
    body: {
      js: code(`
const { scale } = block.inputs;
if (scale < 1) throw new Error("scale: 1 cell at least");
if (layers < 1 || layers > 3) throw new Error("layers: 1 to 3");
const list = [];
for (let f = 0; f < frames; f++) {
  // the waves, moved on a little each frame: across, aslant, and round a point (twice as fast)
  const t = 2 * Math.PI * f / frames, s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) {
    let sum = Math.sin(x / scale + t);
    if (layers > 1) sum += Math.sin((0.6 * x + y) / (0.9 * scale) - t);
    if (layers > 2) sum += Math.sin(Math.sqrt((x - 28) * (x - 28) + (y - 8) * (y - 8)) / scale + 2 * t);
    s[y][x] = shade((sum / layers + 1) / 2);
  }
  list.push(s);
}
// its colours: bands of two slower waves
give(list, paint((x, y) => Math.floor(Math.sin(x / (2 * scale)) + Math.sin(y / (1.5 * scale)) + 2)), "a plasma of " + layers + " waves");`),
      py: code(`
scale = block.inputs.scale
if scale < 1:
    raise ValueError("scale: 1 cell at least")
if LAYERS < 1 or LAYERS > 3:
    raise ValueError("layers: 1 to 3")
screens = []
for f in range(frames):
    # the waves, moved on a little each frame: across, aslant, and round a point (twice as fast)
    t, s = 2 * math.pi * f / frames, screen()
    for y in range(25):
        for x in range(40):
            total = math.sin(x / scale + t)
            if LAYERS > 1:
                total += math.sin((0.6 * x + y) / (0.9 * scale) - t)
            if LAYERS > 2:
                total += math.sin(math.sqrt((x - 28) * (x - 28) + (y - 8) * (y - 8)) / scale + 2 * t)
            s[y][x] = shade((total / LAYERS + 1) / 2)
    screens.append(s)
# its colours: bands of two slower waves
give(screens, paint(lambda x, y: math.floor(math.sin(x / (2 * scale)) + math.sin(y / (1.5 * scale)) + 2)), f"a plasma of {LAYERS} waves")`),
    },
  },
  {
    name: 'screen_fire', title: 'Screen animation: fire', boxTitle: 'Fire, a screen animation',
    about: 'Screens of fire flickering up from the bottom in shades of chars, from a seed, and its colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['Fire: heat that rises from under the screen, by chance, and cools going', 'up, each cell a shade from a space to a solid block. It flickers, so no', 'seam shows where the loop starts again. Its colours go from the first', 'at the bottom to the last above. The seed picks the flames.'],
    decl: [
      '// @about Screens of fire flickering up from the bottom, from a seed',
      FRAMES(8, ' of fire'),
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same fire',
      COLORS([7, 8, 2, 9], 'yellow, orange, red, brown, from the bottom up'),
    ],
    settings: {
      js: ['const cooling = 10;          // how much the heat (255 at most) cools a row going up, at most, by chance: more, lower flames'],
      py: ['COOLING = 10                 # how much the heat (255 at most) cools a row going up, at most, by chance: more, lower flames'],
    },
    body: {
      js: [...code(`
const { seed } = block.inputs;`), '', ...CHANCE.js, ...code(`
// the heat of each cell, 0 to 255, and two rows under the screen that are fed: hot or cold by chance
const heat = Array.from({ length: 27 }, () => new Array(40).fill(0));
const burn = () => {
  for (let x = 0; x < 40; x++) {
    heat[25][x] = random() < 0.75 ? 255 : 0;
    heat[26][x] = random() < 0.75 ? 255 : 0;
  }
  // each cell the heat of the three under it and the one under those, cooled by chance (sideways round)
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) {
    const sum = heat[y + 1][(x + 39) % 40] + heat[y + 1][x] + heat[y + 1][(x + 1) % 40] + heat[y + 2][x];
    heat[y][x] = Math.max(0, Math.floor(sum / 4) - Math.floor(random() * cooling));
  }
};
for (let i = 0; i < 50; i++) burn();   // until the fire is up
const list = [];
for (let f = 0; f < frames; f++) {
  burn();
  const s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) s[y][x] = shade(heat[y][x] / 256);
  list.push(s);
}
// its colours: the first at the bottom, a colour every 4 rows up, the last above
give(list, paint((x, y) => Math.min(3, Math.floor((24 - y) / 4))), "fire");`)],
      py: [...code(`
seed = block.inputs.seed`), '', ...CHANCE.py, ...code(`

# the heat of each cell, 0 to 255, and two rows under the screen that are fed: hot or cold by chance
heat = [[0] * 40 for _ in range(27)]

def burn():
    for x in range(40):
        heat[25][x] = 255 if random() < 0.75 else 0
        heat[26][x] = 255 if random() < 0.75 else 0
    # each cell the heat of the three under it and the one under those, cooled by chance (sideways round)
    for y in range(25):
        for x in range(40):
            total = heat[y + 1][(x + 39) % 40] + heat[y + 1][x] + heat[y + 1][(x + 1) % 40] + heat[y + 2][x]
            heat[y][x] = max(0, total // 4 - math.floor(random() * COOLING))

for i in range(50):   # until the fire is up
    burn()
screens = []
for f in range(frames):
    burn()
    screens.append([[shade(heat[y][x] / 256) for x in range(40)] for y in range(25)])
# its colours: the first at the bottom, a colour every 4 rows up, the last above
give(screens, paint(lambda x, y: min(3, (24 - y) // 4)), "fire")`)],
    },
  },
  {
    name: 'screen_tunnel', title: 'Screen animation: tunnel', boxTitle: 'A tunnel, a screen animation',
    about: 'Screens of a tunnel whose rings of chars come towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['A tunnel: rings of shades, closer together towards its far end, that', 'come towards you a ring in all the frames, so that it loops; twist winds', 'them round it. Its colours go from the first in the middle to the last', 'at the edges.'],
    decl: [
      '// @about Screens of a tunnel whose rings of chars come towards you in a loop',
      FRAMES(8, ': a ring on'),
      '// @in  depth:      byte = 40      // how deep it looks: a cell r cells from the middle is depth / r rings in',
      '// @in  twist:      sbyte = 1      // how many times the rings wind round it (0: rings; less than 0: the other way)',
      COLORS([11, 12, 15, 1], 'dark grey, grey, light grey, white, from the middle out'),
    ],
    settings: {
      js: ['const hole = 2;             // its far end: no rings nearer the middle than this, in cells'],
      py: ['HOLE = 2                    # its far end: no rings nearer the middle than this, in cells'],
    },
    body: {
      js: code(`
const { depth, twist } = block.inputs;
// a ring's shades, from empty to full and back
const RING = [0, 1, 2, 3, 4, 3, 2, 1];
// how far a cell is from the middle, and how many rings in it is (wound round by twist)
const far = (x, y) => Math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y - 12) * (y - 12));
const rings = (x, y) => depth / Math.max(hole, far(x, y)) + twist * 4 * Math.atan2(y - 12, x + 0.5 - 20) / (2 * Math.PI);
const list = [];
for (let f = 0; f < frames; f++) {
  const s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) s[y][x] = SHADES[RING[((Math.floor(2 * rings(x, y) - 8 * f / frames) % 8) + 8) % 8]];
  list.push(s);
}
// its colours: the first in the middle, a colour every 5 cells out
give(list, paint((x, y) => Math.min(3, Math.floor(far(x, y) / 5))), "a tunnel");`),
      py: code(`
depth, twist = block.inputs.depth, block.inputs.twist
# a ring's shades, from empty to full and back
RING = [0, 1, 2, 3, 4, 3, 2, 1]

# how far a cell is from the middle, and how many rings in it is (wound round by twist)
def far(x, y):
    return math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y - 12) * (y - 12))

def rings(x, y):
    return depth / max(HOLE, far(x, y)) + twist * 4 * math.atan2(y - 12, x + 0.5 - 20) / (2 * math.pi)

screens = []
for f in range(frames):
    screens.append([[SHADES[RING[math.floor(2 * rings(x, y) - 8 * f / frames) % 8]] for x in range(40)] for y in range(25)])
# its colours: the first in the middle, a colour every 5 cells out
give(screens, paint(lambda x, y: min(3, math.floor(far(x, y) / 5))), "a tunnel")`),
    },
  },
  {
    name: 'screen_stars', title: 'Screen animation: stars flying', boxTitle: 'Stars flying, a screen animation',
    about: 'Screens of stars flying out from the middle as you go through them, from a seed, in a loop, and their colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['Stars flying out from the middle, as if you went through them: a dot far', 'off, a star nearer, a ball when close. Each comes the whole way once in', 'all the frames, so that it loops. Its colours go from the first in the', 'middle to the last at the edges. The seed picks the stars.'],
    decl: [
      '// @about Screens of stars flying out from the middle as you go through them, in a loop',
      FRAMES(8, ': each star the whole way once'),
      '// @in  stars:      byte = 100     // how many stars',
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same stars',
      COLORS([12, 15, 1, 1], 'grey, light grey, white, white, from the middle out'),
    ],
    settings: {
      js: ['const spread = 4;           // how far from the middle the stars are at the far end, in cells'],
      py: ['SPREAD = 4                  # how far from the middle the stars are at the far end, in cells'],
    },
    body: {
      js: [...code(`
const { stars, seed } = block.inputs;`), '', ...CHANCE.js, ...code(`
// each star: where it is across and up (-1 to 1) and how far off it starts (0 to 1)
const sky = [];
for (let i = 0; i < stars; i++) sky.push([2 * random() - 1, 2 * random() - 1, random()]);
const list = [];
for (let f = 0; f < frames; f++) {
  const s = screen();
  for (const [across, up, off] of sky) {
    // how far off it is now (nearer each frame, round), and where that puts it
    const z = (((off - f / frames) % 1) + 1) % 1;
    if (z < 0.08) continue;
    const x = Math.floor(20 + across * spread / z), y = Math.floor(12.5 + up * spread / z);
    if (x >= 0 && x < 40 && y >= 0 && y < 25) s[y][x] = z > 0.6 ? 0x2e : z > 0.3 ? 0x2a : 0x51;
  }
  list.push(s);
}
// its colours: the first in the middle, a colour every 6 cells out
give(list, paint((x, y) => Math.min(3, Math.floor(Math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y + 0.5 - 12.5) * (y + 0.5 - 12.5)) / 6))), stars + " stars");`)],
      py: [...code(`
stars, seed = block.inputs.stars, block.inputs.seed`), '', ...CHANCE.py, ...code(`

# each star: where it is across and up (-1 to 1) and how far off it starts (0 to 1)
sky = []
for i in range(stars):
    sky.append((2 * random() - 1, 2 * random() - 1, random()))
screens = []
for f in range(frames):
    s = screen()
    for across, up, off in sky:
        # how far off it is now (nearer each frame, round), and where that puts it
        z = (off - f / frames) % 1
        if z < 0.08:
            continue
        x, y = math.floor(20 + across * SPREAD / z), math.floor(12.5 + up * SPREAD / z)
        if 0 <= x < 40 and 0 <= y < 25:
            s[y][x] = 0x2e if z > 0.6 else 0x2a if z > 0.3 else 0x51
    screens.append(s)
# its colours: the first in the middle, a colour every 6 cells out
give(screens, paint(lambda x, y: min(3, math.floor(math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y + 0.5 - 12.5) * (y + 0.5 - 12.5)) / 6))), f"{stars} stars")`)],
    },
  },
  {
    name: 'screen_checker', title: 'Screen animation: checker floor', boxTitle: 'A checker floor, a screen animation',
    about: 'Screens of a checker floor (and ceiling) in perspective coming towards you in a loop, and its colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['A floor of squares in perspective under a horizon, and a ceiling over', 'it: a corridor. It comes towards you two squares in all the frames, so', 'that it loops. Its colours go from the first at the horizon to the last', 'nearest you.'],
    decl: [
      '// @about Screens of a checker floor (and ceiling) in perspective coming towards you in a loop',
      FRAMES(8, ': two squares on'),
      '// @in  horizon:    byte = 12      // the row of the horizon, 1 to 23',
      '// @in  size:       byte = 5       // how wide a square is nearest you, in cells',
      COLORS([11, 12, 15, 1], 'dark grey, grey, light grey, white, from the horizon out'),
    ],
    settings: {
      js: ['const ceiling = true;       // squares over the horizon too, a corridor (false: nothing there)'],
      py: ['CEILING = True              # squares over the horizon too, a corridor (false: nothing there)'],
    },
    body: {
      js: code(`
const { horizon, size } = block.inputs;
if (horizon < 1 || horizon > 23) throw new Error("horizon: a row from 1 to 23");
if (size < 1) throw new Error("size: 1 cell at least");
const near = 25 - horizon;   // how many rows from the horizon to the bottom
const list = [];
for (let f = 0; f < frames; f++) {
  const s = screen();
  for (let y = 0; y < 25; y++) {
    // (the rows next to the horizon stay empty: their squares would be smaller than a cell)
    if ((y < horizon && !ceiling) || Math.abs(y + 0.5 - horizon) < 3) continue;
    for (let x = 0; x < 40; x++) {
      // the cell's top and bottom half: whether each is on a white square
      const half = h => {
        // how far off it is: 1 at the bottom, more nearer the horizon; which square it is in, across and away from
        // you (nearer each frame)
        const z = near / Math.abs(y + h - horizon);
        const across = Math.floor((x + 0.5 - 20) * z / size), away = Math.floor(2 * near * z / size + 2 * f / frames);
        return (((across + away) % 2) + 2) % 2;
      };
      // a space, the lower half of a block, the upper half (the lower reversed) or a whole block
      s[y][x] = [0x20, 0x62, 0xe2, 0xa0][2 * half(0.25) + half(0.75)];
    }
  }
  list.push(s);
}
// its colours: the first at the horizon, the last nearest you
give(list, paint((x, y) => Math.min(3, Math.floor(Math.abs(y + 0.5 - horizon) * 4 / near))), "a checker floor" + (ceiling ? " and ceiling" : ""));`),
      py: code(`
horizon, size = block.inputs.horizon, block.inputs.size
if horizon < 1 or horizon > 23:
    raise ValueError("horizon: a row from 1 to 23")
if size < 1:
    raise ValueError("size: 1 cell at least")
near = 25 - horizon   # how many rows from the horizon to the bottom
screens = []
for f in range(frames):
    s = screen()
    for y in range(25):
        # (the rows next to the horizon stay empty: their squares would be smaller than a cell)
        if (y < horizon and not CEILING) or abs(y + 0.5 - horizon) < 3:
            continue
        for x in range(40):
            # the cell's top and bottom half: whether each is on a white square
            def half(h):
                # how far off it is: 1 at the bottom, more nearer the horizon; which square it is in, across and away
                # from you (nearer each frame)
                z = near / abs(y + h - horizon)
                across, away = math.floor((x + 0.5 - 20) * z / size), math.floor(2 * near * z / size + 2 * f / frames)
                return (across + away) % 2
            # a space, the lower half of a block, the upper half (the lower reversed) or a whole block
            s[y][x] = [0x20, 0x62, 0xe2, 0xa0][2 * half(0.25) + half(0.75)]
    screens.append(s)
# its colours: the first at the horizon, the last nearest you
give(screens, paint(lambda x, y: min(3, math.floor(abs(y + 0.5 - horizon) * 4 / near))), "a checker floor" + (" and ceiling" if CEILING else ""))`),
    },
  },
  {
    name: 'screen_life', title: 'Screen animation: Life', boxTitle: 'Life, a screen animation',
    about: 'Screens of Conway\'s Game of Life, a generation a frame, from a seed, and their colours, for a screen block of the Assembler (the Inspector\'s Script).',
    text: ['Conway\'s Game of Life, a generation a frame: a cell lives on with two', 'or three living neighbours, and one comes alive with three. The first', 'generation is cells alive by chance (the seed picks them). Its colours', 'are in bands across the screen.'],
    decl: [
      '// @about Screens of Conway\'s Game of Life, a generation a frame, from a seed',
      FRAMES(8, ': generations'),
      '// @in  fill:       byte = 30      // how many cells live at the start, in percent',
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same cells',
      COLORS([5, 13, 3, 14], 'green, light green, cyan, light blue'),
    ],
    settings: {
      js: ['const wrap = true;          // the edges are joined: a cell at one has neighbours at the other', 'const alive = 0x51;         // the screen code of a living cell ($51 a ball, $a0 a solid block)'],
      py: ['WRAP = True                 # the edges are joined: a cell at one has neighbours at the other', 'ALIVE = 0x51                # the screen code of a living cell ($51 a ball, $a0 a solid block)'],
    },
    body: {
      js: [...code(`
const { fill, seed } = block.inputs;`), '', ...CHANCE.js, ...code(`
// the first generation: cells alive by chance
let cells = Array.from({ length: 25 }, () => Array.from({ length: 40 }, () => (random() * 100 < fill ? 1 : 0)));
// the next generation: each cell by its living neighbours
const next = () => cells.map((row, y) => row.map((live, x) => {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx === 0 && dy === 0) continue;
    let yy = y + dy, xx = x + dx;
    if (wrap) {
      yy = (yy + 25) % 25;
      xx = (xx + 40) % 40;
    } else if (yy < 0 || yy >= 25 || xx < 0 || xx >= 40) continue;
    n += cells[yy][xx];
  }
  return n === 3 || (live === 1 && n === 2) ? 1 : 0;
}));
const list = [];
for (let f = 0; f < frames; f++) {
  list.push(cells.map(row => row.map(live => (live ? alive : 0x20))));
  cells = next();
}
// its colours: bands aslant across the screen
give(list, paint((x, y) => Math.floor((x + y) / 16)), "Life");`)],
      py: [...code(`
fill, seed = block.inputs.fill, block.inputs.seed`), '', ...CHANCE.py, ...code(`

# the first generation: cells alive by chance
cells = [[1 if random() * 100 < fill else 0 for x in range(40)] for y in range(25)]

# the next generation: each cell by its living neighbours
def next_generation():
    out = []
    for y in range(25):
        row = []
        for x in range(40):
            n = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    yy, xx = y + dy, x + dx
                    if WRAP:
                        yy, xx = yy % 25, xx % 40
                    elif yy < 0 or yy >= 25 or xx < 0 or xx >= 40:
                        continue
                    n += cells[yy][xx]
            row.append(1 if n == 3 or (cells[y][x] == 1 and n == 2) else 0)
        out.append(row)
    return out

screens = []
for f in range(frames):
    screens.append([[ALIVE if live else 0x20 for live in row] for row in cells])
    cells = next_generation()
# its colours: bands aslant across the screen
give(screens, paint(lambda x, y: (x + y) // 16), "Life")`)],
    },
  },
  {
    name: 'screen_scroll', title: 'Screen animation: screen scrolled', boxTitle: 'A screen scrolled, a screen animation', moves: true,
    about: 'Screens of the source\'s screen scrolled a few cells each frame, round and round (the Inspector keeps the screen drawn in the block as its source).',
    text: ['The source\'s screen scrolled a few cells each frame, round and round:', 'what goes out at one side comes in at the other. 8 frames of 5 cells are', 'the 40 of a row: a loop.'],
    decl: [
      '// @about Screens of the source\'s screen scrolled a few cells each frame, round and round',
      SOURCE,
      FRAMES(8, ''),
      '// @in  dx:         sbyte = 5      // how many cells it moves right each frame (less than 0: left)',
      '// @in  dy:         sbyte = 0      // how many rows it moves down each frame (less than 0: up)',
    ],
    settings: {
      js: ['const wrap = true;          // what goes out at one side comes in at the other (false: spaces come in)'],
      py: ['WRAP = True                 # what goes out at one side comes in at the other (false: spaces come in)'],
    },
    body: {
      js: code(`
const { dx, dy } = block.inputs;
const list = [];
for (let f = 0; f < frames; f++) {
  const s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) s[y][x] = cell(x - dx * f, y - dy * f, wrap);
  list.push(s);
}
give(list, whose + " scrolled");`),
      py: code(`
dx, dy = block.inputs.dx, block.inputs.dy
screens = []
for f in range(frames):
    screens.append([[cell(x - dx * f, y - dy * f, WRAP) for x in range(40)] for y in range(25)])
give(screens, whose + " scrolled")`),
    },
  },
  {
    name: 'screen_wipe', title: 'Screen animation: screen wiped in', boxTitle: 'A screen wiped in, a screen animation', moves: true,
    about: 'Screens of the source\'s screen coming cell by cell, from the middle, aslant, in blinds or by chance, or going: a transition (the Inspector keeps the screen drawn in the block as its source).',
    text: ['The source\'s screen coming cell by cell over the frames, the last frame', 'the whole screen: from the middle out, aslant, in blinds, or in an order of', 'chance (the seed picks it). out: going, the last frame blank. A cell not', 'there (yet) is the screen code blank.'],
    decl: [
      '// @about Screens of the source\'s screen coming cell by cell (or going): a transition',
      SOURCE,
      FRAMES(8, ': the last one the whole screen'),
      '// @in  out:        bool = false   // going: from the whole screen to blank (false: coming)',
      '// @in  blank:      byte = 32      // the screen code of a cell not there ($20 a space)',
      '// @in  seed:       word = 1       // where the chance starts, for "random": the same seed, the same order',
    ],
    settings: {
      js: ['const shape = "iris";       // how it comes: "iris" (from the middle), "diagonal", "blinds" or "random"'],
      py: ['SHAPE = "iris"              # how it comes: "iris" (from the middle), "diagonal", "blinds" or "random"'],
    },
    body: {
      js: [...code(`
const { out, blank, seed } = block.inputs;
if (!["iris", "diagonal", "blinds", "random"].includes(shape)) throw new Error('shape: "iris", "diagonal", "blinds" or "random"');`), '', ...CHANCE.js, ...code(`
// the order of chance: every cell, shuffled, and each cell's turn
const order = [];
for (let i = 0; i < 1000; i++) order.push(i);
for (let i = 999; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [order[i], order[j]] = [order[j], order[i]];
}
const turn = new Array(1000);
order.forEach((at, k) => { turn[at] = k; });
// when a cell comes, 0 first to 1 last
const when = (x, y) => {
  if (shape === "iris") return Math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y + 0.5 - 12.5) * (y + 0.5 - 12.5)) / 24;
  if (shape === "diagonal") return (x + y) / 64;
  if (shape === "blinds") return ((y % 5) + x / 40) / 5;
  return turn[40 * y + x] / 1000;
};
const list = [];
for (let f = 0; f < frames; f++) {
  // how much of it is there: a frame more each frame
  const there = (f + 1) / frames, s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) s[y][x] = (when(x, y) < there) !== out ? cell(x, y) : blank;
  list.push(s);
}
give(list, whose + (out ? " going" : " coming") + " (" + shape + ")");`)],
      py: [...code(`
out, blank, seed = block.inputs.out, block.inputs.blank, block.inputs.seed
if SHAPE not in ("iris", "diagonal", "blinds", "random"):
    raise ValueError('shape: "iris", "diagonal", "blinds" or "random"')`), '', ...CHANCE.py, ...code(`

# the order of chance: every cell, shuffled, and each cell's turn
order = list(range(1000))
for i in range(999, 0, -1):
    j = math.floor(random() * (i + 1))
    order[i], order[j] = order[j], order[i]
turn = [0] * 1000
for k, at in enumerate(order):
    turn[at] = k

# when a cell comes, 0 first to 1 last
def when(x, y):
    if SHAPE == "iris":
        return math.sqrt((x + 0.5 - 20) * (x + 0.5 - 20) + (y + 0.5 - 12.5) * (y + 0.5 - 12.5)) / 24
    if SHAPE == "diagonal":
        return (x + y) / 64
    if SHAPE == "blinds":
        return ((y % 5) + x / 40) / 5
    return turn[40 * y + x] / 1000

screens = []
for f in range(frames):
    # how much of it is there: a frame more each frame
    there = (f + 1) / frames
    screens.append([[cell(x, y) if (when(x, y) < there) != out else blank for x in range(40)] for y in range(25)])
give(screens, whose + (" going" if out else " coming") + f" ({SHAPE})")`)],
    },
  },
  {
    name: 'screen_shine', title: 'Screen animation: shine across a screen', boxTitle: 'A shine across a screen, a screen animation', moves: true,
    about: 'Screens of a band of reversed cells sweeping across the source\'s screen, a shine on a logo (the Inspector keeps the screen drawn in the block as its source).',
    text: ['A shine on the source\'s screen: a band of cells shown reversed (the', 'screen code\'s top bit turned over) sweeping across it from left to', 'right over the frames, leaning as slant says.'],
    decl: [
      '// @about Screens of a band of reversed cells sweeping across the source\'s screen: a shine',
      SOURCE,
      FRAMES(8, ': the band from left to right'),
      '// @in  width:      byte = 4       // how wide the band is, in cells',
    ],
    settings: {
      js: ['const slant = 1;            // how many cells the band leans a row down (0: upright, less than 0: the other way)'],
      py: ['SLANT = 1                   # how many cells the band leans a row down (0: upright, less than 0: the other way)'],
    },
    body: {
      js: code(`
const { width } = block.inputs;
if (width < 1) throw new Error("width: 1 cell at least");
// where the band can be: x + slant × y from lo to hi over the screen
const lo = Math.min(0, 24 * slant), hi = 39 + Math.max(0, 24 * slant);
const list = [];
for (let f = 0; f < frames; f++) {
  // where the band starts now: from left of the screen to right of it, a step a frame
  const at = lo - width + (hi - lo + width) * (f + 1) / (frames + 1), s = screen();
  for (let y = 0; y < 25; y++) for (let x = 0; x < 40; x++) {
    const d = x + slant * y - at;
    s[y][x] = d >= 0 && d < width ? cell(x, y) ^ 0x80 : cell(x, y);
  }
  list.push(s);
}
give(list, whose + " with a shine across it");`),
      py: code(`
width = block.inputs.width
if width < 1:
    raise ValueError("width: 1 cell at least")
# where the band can be: x + slant × y from lo to hi over the screen
lo, hi = min(0, 24 * SLANT), 39 + max(0, 24 * SLANT)
screens = []
for f in range(frames):
    # where the band starts now: from left of the screen to right of it, a step a frame
    at = lo - width + (hi - lo + width) * (f + 1) / (frames + 1)
    s = screen()
    for y in range(25):
        for x in range(40):
            d = x + SLANT * y - at
            s[y][x] = cell(x, y) ^ 0x80 if 0 <= d < width else cell(x, y)
    screens.append(s)
give(screens, whose + " with a shine across it")`),
    },
  },
];

function template(a: ScreenAnim, lang: Code): ScriptTemplate {
  return animTemplate({
    ...a,
    text: [...MADE, '', ...(a.moves ? MOVED : PAINTED), '', ...a.text],
    decl: [...a.decl, ...OUTS, ...(a.moves ? [] : [COLORRAM])],
    kitTitle: a.moves ? 'the screen to start from: the source\'s, or a box' : 'drawing: 25 rows of 40 screen codes, in shades from a space to a block',
    kit: a.moves ? MOVE : DRAW,
  }, lang);
}

/** the screen animations in JavaScript, in the order the lists show them */
export const SCREEN_ANIM_JS: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'js'));
/** the same in Python, one for one */
export const SCREEN_ANIM_PY: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'py'));
