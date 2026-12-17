/* =====================================================================
 * Char animations (spec 10.7, Tecken- och bitmapanimationer): templates in JavaScript and Python that make the frames
 * of an animation for a charset block of an Assembler project. A frame is a tile of cols × rows chars, its chars row by
 * row, and the frames come one after another: a program shows one by copying its chars over the chars the screen uses
 * (or by writing its screen codes). The Inspector's Script gives a charset block one of them, and the block's lines are
 * the chars it makes. Six draw their own (waves, flames, a spinning coin, a twinkling star, a dither fade, moving
 * stripes); three move the chars of the source they are given (scrolled, turned, dissolving): the chars drawn in the
 * block, which the Inspector keeps as the block's label with _base after it (asmGfxWrap), else an arrow of their own.
 * The Python ones are the JavaScript ones written in Python, one for one, the same chars from the same inputs.
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';
import { animTemplate, CHANCE, code, type Code } from './anim-kit';

/** what every char animation's comment says first */
const MADE = [
  'A char animation for a charset block of an Assembler project: the',
  'Inspector\'s Script (under the block\'s Type) gives the block this script,',
  'and the block\'s lines are then the chars it makes, under the block\'s',
  'label: a frame after another, a frame a tile of cols × rows chars, row by',
  'row. count is a constant of how many frames there are, tile of how many',
  'chars a frame has. A program shows a frame by copying its chars (8 bytes',
  'each) over the ones the screen uses, or by writing its screen codes. An',
  'input changed in the Inspector makes the block again.',
];
/** and what the ones that move chars of the source say of them */
const MOVED = [
  'source is the chars it starts from: a label of a charset block of the',
  'source, the tile at its char first. Given a block with chars drawn in it,',
  'the Inspector keeps them as the block\'s label with _base after it',
  '(font_base) and gives them here: draw in them and Run. With none it moves',
  'an arrow. multicolor: they are multicolour chars, 4 pixels a row, two',
  'bits each.',
];
/** the end of what a run prints when no block ran it */
const NOTE = ': a charset block given this script in the Inspector writes them into the source';

/** the declarations of the outputs every char animation has */
const OUTS = [
  '// @out chars:      char[]         // the chars, a frame after another (a frame its tile\'s chars, row by row), under the block\'s label',
  '// @out count:      number         // how many frames there are, as a constant',
  '// @out tile:       number         // how many chars a frame has (cols × rows), as a constant',
];
/** a frame's size, in chars */
const TILE = (cols: number, rows: number) => [
  `// @in  cols:       byte = ${cols}       // how many chars wide a frame is`,
  `// @in  rows:       byte = ${rows}       // how many chars high a frame is`,
];
/** and the inputs of the ones that move chars of the source */
const SOURCE_INS = [
  '// @in  source:     char[] = []    // the chars to start from: a label of a charset block (the Inspector gives the ones drawn in the block, kept as label_base); none: an arrow',
  '// @in  multicolor: bool = false   // they are multicolour chars (4 pixels a row, two bits each)',
  '// @in  first:      byte = 0       // the char of the source the tile starts at (its chars row by row)',
];

/* ---- the drawing every animation that draws its own has ---- */

const DRAW: Record<Code, string[]> = {
  js: code(`
const { cols, rows } = block.inputs;
if (cols < 1 || rows < 1) throw new Error("cols and rows: 1 at least");
const W = 8 * cols, H = 8 * rows;   // a frame's tile, in pixels
const tile = () => Array.from({ length: H }, () => new Array(W).fill(0));
const plot = (t, x, y, c = 1) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && x < W && y >= 0 && y < H) t[y][x] = c;
};
const line = (t, x0, y0, x1, y1, c = 1) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) plot(t, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
};
// every pixel whose middle is inside a shape: inside(x, y) says so of a point
const fill = (t, inside, c = 1) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x + 0.5, y + 0.5)) t[y][x] = c;
};
// the frames given: their tiles cut into chars (8 rows of 8 pixels: . not set, # set), a frame after another and a
// frame's chars row by row; how many frames, and how many chars a frame has
const give = (frames, what) => {
  const chars = [];
  for (const t of frames) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
    chars.push(t.slice(8 * r, 8 * r + 8).map(row => row.slice(8 * c, 8 * c + 8).map(v => (v ? "#" : ".")).join("")));
  if (chars.length > 256) throw new Error(chars.length + " chars: a charset holds 256 (fewer frames, or a smaller tile)");
  block.output("chars", chars);
  block.output("count", frames.length);
  block.output("tile", cols * rows);
  print(frames.length + " frames of " + what + ", " + cols + "×" + rows + " chars each" + (block.run ? "" : "${NOTE}"));
};`),
  py: code(`
import math

cols, rows = block.inputs.cols, block.inputs.rows
if cols < 1 or rows < 1:
    raise ValueError("cols and rows: 1 at least")
W, H = 8 * cols, 8 * rows   # a frame's tile, in pixels

def tile():
    return [[0] * W for _ in range(H)]

def plot(t, x, y, c=1):
    x, y = math.floor(x), math.floor(y)
    if 0 <= x < W and 0 <= y < H:
        t[y][x] = c

def line(t, x0, y0, x1, y1, c=1):
    n = max(1, math.ceil(max(abs(x1 - x0), abs(y1 - y0))))
    for i in range(n + 1):
        plot(t, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c)

# every pixel whose middle is inside a shape: inside(x, y) says so of a point
def fill(t, inside, c=1):
    for y in range(H):
        for x in range(W):
            if inside(x + 0.5, y + 0.5):
                t[y][x] = c

# the frames given: their tiles cut into chars (8 rows of 8 pixels: . not set, # set), a frame after another and a
# frame's chars row by row; how many frames, and how many chars a frame has
def give(frames, what):
    chars = []
    for t in frames:
        for r in range(rows):
            for c in range(cols):
                chars.append(["".join("#" if v else "." for v in row[8 * c:8 * c + 8]) for row in t[8 * r:8 * r + 8]])
    if len(chars) > 256:
        raise ValueError(f"{len(chars)} chars: a charset holds 256 (fewer frames, or a smaller tile)")
    block.output("chars", chars)
    block.output("count", len(frames))
    block.output("tile", cols * rows)
    print(f"{len(frames)} frames of {what}, {cols}×{rows} chars each" + ("" if block.run else "${NOTE}"))`),
};

/* ---- the chars the ones that move chars start from ---- */

const MOVE: Record<Code, string[]> = {
  js: code(`
const { source, multicolor, first, cols, rows } = block.inputs;
if (cols < 1 || rows < 1) throw new Error("cols and rows: 1 at least");
const wide = multicolor ? 2 : 1, per = 8 / wide;   // a multicolour pixel is two wide: 4 a char's row
const W = per * cols, H = 8 * rows;   // a frame's tile, in pixels
const n = cols * rows, given = source.slice(first, first + n);
if (source.length > 0 && given.length < n) throw new Error("the source has " + source.length + " chars: a tile of " + n + " from char " + first + " needs " + (first + n));
// a pixel of a char's 8 bytes: 0 or 1 (multicolour: 0 to 3)
const bit = (b, x, y) => (multicolor ? (b[y] >> (6 - 2 * x)) & 3 : (b[y] >> (7 - x)) & 1);
const tile = () => Array.from({ length: H }, () => new Array(W).fill(0));
// the source's tile (own) when it has a pixel set, else an arrow pointing right (multicolour: its shaft 1, its head 3)
const own = given.some(b => b.some(v => v)), picture = tile();
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (own) picture[y][x] = bit(given[(y >> 3) * cols + Math.floor(x / per)], x % per, y & 7);
  else {
    const u = (x + 0.5) / W, v = Math.abs((y + 0.5) / H - 0.5);
    if (u > 0.5 && u < 0.92 && v < 0.45 * (0.92 - u) / 0.42) picture[y][x] = multicolor ? 3 : 1;
    else if (u > 0.08 && u <= 0.5 && v < 0.13) picture[y][x] = 1;
  }
}
// a pixel of the picture: 0 outside it, or (wrap) the one at the other side
const pixel = (x, y, wrap = false) => {
  if (wrap) {
    x = ((x % W) + W) % W;
    y = ((y % H) + H) % H;
  }
  return x >= 0 && x < W && y >= 0 && y < H ? picture[y][x] : 0;
};
// the frames given: their tiles cut into chars (. not set, # set; multicolour . 1 2 3), a frame after another and a
// frame's chars row by row; how many frames, and how many chars a frame has
const give = (frames, what) => {
  const chars = [];
  for (const t of frames) for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++)
    chars.push(t.slice(8 * r, 8 * r + 8).map(row => row.slice(per * c, per * c + per).map(v => (multicolor ? ".123"[v] : ".#"[v])).join("")));
  if (chars.length > 256) throw new Error(chars.length + " chars: a charset holds 256 (fewer frames, or a smaller tile)");
  block.output("chars", chars);
  block.output("count", frames.length);
  block.output("tile", cols * rows);
  print(frames.length + " frames of " + what + ", " + cols + "×" + rows + " chars each" + (block.run ? "" : "${NOTE}"));
};
const whose = own ? "the source's chars" : "an arrow (the source gives none)";`),
  py: code(`
import math

source, multicolor = [list(b) for b in block.inputs.source], block.inputs.multicolor
first, cols, rows = block.inputs.first, block.inputs.cols, block.inputs.rows
if cols < 1 or rows < 1:
    raise ValueError("cols and rows: 1 at least")
wide = 2 if multicolor else 1
per = 8 // wide   # a multicolour pixel is two wide: 4 a char's row
W, H = per * cols, 8 * rows   # a frame's tile, in pixels
n = cols * rows
given = source[first:first + n]
if len(source) > 0 and len(given) < n:
    raise ValueError(f"the source has {len(source)} chars: a tile of {n} from char {first} needs {first + n}")

# a pixel of a char's 8 bytes: 0 or 1 (multicolour: 0 to 3)
def bit(b, x, y):
    return (b[y] >> (6 - 2 * x)) & 3 if multicolor else (b[y] >> (7 - x)) & 1

def tile():
    return [[0] * W for _ in range(H)]

# the source's tile (own) when it has a pixel set, else an arrow pointing right (multicolour: its shaft 1, its head 3)
own = any(any(b) for b in given)
picture = tile()
for y in range(H):
    for x in range(W):
        if own:
            picture[y][x] = bit(given[(y >> 3) * cols + x // per], x % per, y & 7)
        else:
            u, v = (x + 0.5) / W, abs((y + 0.5) / H - 0.5)
            if 0.5 < u < 0.92 and v < 0.45 * (0.92 - u) / 0.42:
                picture[y][x] = 3 if multicolor else 1
            elif 0.08 < u <= 0.5 and v < 0.13:
                picture[y][x] = 1

# a pixel of the picture: 0 outside it, or (wrap) the one at the other side
def pixel(x, y, wrap=False):
    if wrap:
        x, y = x % W, y % H
    return picture[y][x] if 0 <= x < W and 0 <= y < H else 0

# the frames given: their tiles cut into chars (. not set, # set; multicolour . 1 2 3), a frame after another and a
# frame's chars row by row; how many frames, and how many chars a frame has
def give(frames, what):
    chars = []
    for t in frames:
        for r in range(rows):
            for c in range(cols):
                chars.append(["".join(".123"[v] if multicolor else ".#"[v] for v in row[per * c:per * c + per]) for row in t[8 * r:8 * r + 8]])
    if len(chars) > 256:
        raise ValueError(f"{len(chars)} chars: a charset holds 256 (fewer frames, or a smaller tile)")
    block.output("chars", chars)
    block.output("count", len(frames))
    block.output("tile", cols * rows)
    print(f"{len(frames)} frames of {what}, {cols}×{rows} chars each" + ("" if block.run else "${NOTE}"))

whose = "the source's chars" if own else "an arrow (the source gives none)"`),
};

interface CharAnim {
  name: string; title: string; about: string; boxTitle: string;
  text: string[];
  moves?: boolean;
  decl: string[];
  settings: Record<Code, string[]>;
  body: Record<Code, string[]>;
}

const ANIMS: CharAnim[] = [
  {
    name: 'chars_water', title: 'Char animation: water waves', boxTitle: 'Water waves, a char animation',
    about: 'Chars of waves moving sideways in a loop, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['The surface of water: a wave moving sideways, one wave length in all the', 'frames, so that it loops, and frames side by side join (waves: a whole', 'number of them across a frame).'],
    decl: [
      '// @about Chars of waves moving sideways in a loop: the surface of water',
      '// @in  frames:     byte = 8       // how many frames: the loop of the waves',
      ...TILE(2, 1),
      '// @in  height:     byte = 2       // how high the waves are, in pixels up and down',
      '// @in  waves:      byte = 1       // how many waves across a frame (a whole number: frames side by side join)',
    ],
    settings: {
      js: ['const filled = true;        // the water under its surface a pattern of every other pixel (false: the surface only)'],
      py: ['FILLED = True               # the water under its surface a pattern of every other pixel (false: the surface only)'],
    },
    body: {
      js: code(`
const { frames, height, waves } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const list = [];
for (let f = 0; f < frames; f++) {
  // the surface of each column: a wave round the middle, moved on a little each frame
  const top = [];
  for (let x = 0; x < W; x++) top.push(Math.floor(H / 2 + height * Math.sin(2 * Math.PI * (waves * (x + 0.5) / W - f / frames))));
  const t = tile();
  for (let x = 0; x < W; x++) {
    // the surface, joined to the next column's (and the last to the first: frames side by side)
    const next = top[(x + 1) % W];
    for (let y = Math.min(top[x], next + 1); y <= Math.max(top[x], next - 1); y++) plot(t, x, y);
    if (filled) for (let y = top[x] + 2; y < H; y++) if ((x + y) % 2 === 0) plot(t, x, y);
  }
  list.push(t);
}
give(list, "waves");`),
      py: code(`
frames, height, waves = block.inputs.frames, block.inputs.height, block.inputs.waves
if frames < 1:
    raise ValueError("frames: 1 at least")
frames_made = []
for f in range(frames):
    # the surface of each column: a wave round the middle, moved on a little each frame
    top = [math.floor(H / 2 + height * math.sin(2 * math.pi * (waves * (x + 0.5) / W - f / frames))) for x in range(W)]
    t = tile()
    for x in range(W):
        # the surface, joined to the next column's (and the last to the first: frames side by side)
        nxt = top[(x + 1) % W]
        for y in range(min(top[x], nxt + 1), max(top[x], nxt - 1) + 1):
            plot(t, x, y)
        if FILLED:
            for y in range(top[x] + 2, H):
                if (x + y) % 2 == 0:
                    plot(t, x, y)
    frames_made.append(t)
give(frames_made, "waves")`),
    },
  },
  {
    name: 'chars_flames', title: 'Char animation: flames', boxTitle: 'Flames, a char animation',
    about: 'Chars of flames flickering, from a seed, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['Flames flickering: heat that rises from under the tile, by chance, and', 'cools going up. They flicker, so no seam shows where the loop starts', 'again; sideways they join. The seed picks the flames.'],
    decl: [
      '// @about Chars of flames flickering, from a seed',
      '// @in  frames:     byte = 8       // how many frames of flames',
      ...TILE(1, 2),
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same flames',
    ],
    settings: {
      js: ['const cooling = 14;          // how much the heat (255 at most) cools a row going up: more, lower flames'],
      py: ['COOLING = 14                 # how much the heat (255 at most) cools a row going up: more, lower flames'],
    },
    body: {
      js: [...code(`
const { frames, seed } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");`), '', ...CHANCE.js, ...code(`
// the heat of each pixel, 0 to 255, and two rows under the tile that are fed: hot or cold by chance
const heat = Array.from({ length: H + 2 }, () => new Array(W).fill(0));
const burn = () => {
  for (let x = 0; x < W; x++) {
    heat[H][x] = random() < 0.6 ? 255 : 0;
    heat[H + 1][x] = random() < 0.6 ? 255 : 0;
  }
  // each pixel the heat of the three under it and the one under those, cooled (sideways round: tiles side by side)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = heat[y + 1][(x + W - 1) % W] + heat[y + 1][x] + heat[y + 1][(x + 1) % W] + heat[y + 2][x];
    heat[y][x] = Math.max(0, Math.floor(sum / 4) - cooling);
  }
};
for (let i = 0; i < 2 * H; i++) burn();   // until the flames are up
const list = [];
for (let f = 0; f < frames; f++) {
  burn();
  // hot is set, warm every other pixel
  const t = tile();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (heat[y][x] > 110 || (heat[y][x] > 50 && (x + y) % 2 === 0)) t[y][x] = 1;
  list.push(t);
}
give(list, "flames");`)],
      py: [...code(`
frames, seed = block.inputs.frames, block.inputs.seed
if frames < 1:
    raise ValueError("frames: 1 at least")`), '', ...CHANCE.py, ...code(`

# the heat of each pixel, 0 to 255, and two rows under the tile that are fed: hot or cold by chance
heat = [[0] * W for _ in range(H + 2)]

def burn():
    for x in range(W):
        heat[H][x] = 255 if random() < 0.6 else 0
        heat[H + 1][x] = 255 if random() < 0.6 else 0
    # each pixel the heat of the three under it and the one under those, cooled (sideways round: tiles side by side)
    for y in range(H):
        for x in range(W):
            total = heat[y + 1][(x + W - 1) % W] + heat[y + 1][x] + heat[y + 1][(x + 1) % W] + heat[y + 2][x]
            heat[y][x] = max(0, total // 4 - COOLING)

for i in range(2 * H):   # until the flames are up
    burn()
frames_made = []
for f in range(frames):
    burn()
    # hot is set, warm every other pixel
    t = tile()
    for y in range(H):
        for x in range(W):
            if heat[y][x] > 110 or (heat[y][x] > 50 and (x + y) % 2 == 0):
                t[y][x] = 1
    frames_made.append(t)
give(frames_made, "flames")`)],
    },
  },
  {
    name: 'chars_coin', title: 'Char animation: spinning coin', boxTitle: 'A spinning coin, a char animation',
    about: 'Chars of a coin spinning round its upright axis, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['A coin spinning round its upright axis, once in all the frames: its rim', 'and a mark on its face, upright on its front and level on its back, so', 'that the turn shows.'],
    decl: [
      '// @about Chars of a coin spinning round its upright axis',
      '// @in  frames:     byte = 8       // how many frames: a whole turn',
      ...TILE(2, 2),
    ],
    settings: {
      js: ['const edge = true;          // edge on, the coin is a line (false: nothing shows then)'],
      py: ['EDGE = True                 # edge on, the coin is a line (false: nothing shows then)'],
    },
    body: {
      js: code(`
const { frames } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const R = Math.min(W, H) / 2 - 0.5, cx = W / 2, cy = H / 2;   // its radius and its middle
const list = [];
for (let f = 0; f < frames; f++) {
  // how wide it is now: its front shows while c is more than 0, its back while less
  const t = tile(), c = Math.cos(2 * Math.PI * f / frames), k = Math.abs(c);
  if (k * R < 1) {
    if (edge) for (const x of [cx - 1, cx]) line(t, x, cy - R, x, cy + R - 0.5);
  } else fill(t, (x, y) => {
    const u = (x - cx) / (k * R), v = (y - cy) / R, d = u * u + v * v;
    if (d > 1) return false;
    if (d > 0.55) return true;   // the rim
    return c > 0 ? Math.abs(u) < 0.25 && Math.abs(v) < 0.5 : Math.abs(v) < 0.2 && Math.abs(u) < 0.5;   // the mark
  });
  list.push(t);
}
give(list, "a coin spinning");`),
      py: code(`
frames = block.inputs.frames
if frames < 1:
    raise ValueError("frames: 1 at least")
R, cx, cy = min(W, H) / 2 - 0.5, W / 2, H / 2   # its radius and its middle
frames_made = []
for f in range(frames):
    # how wide it is now: its front shows while c is more than 0, its back while less
    t, c = tile(), math.cos(2 * math.pi * f / frames)
    k = abs(c)
    if k * R < 1:
        if EDGE:
            for x in (cx - 1, cx):
                line(t, x, cy - R, x, cy + R - 0.5)
    else:
        def inside(x, y):
            u, v = (x - cx) / (k * R), (y - cy) / R
            d = u * u + v * v
            if d > 1:
                return False
            if d > 0.55:
                return True   # the rim
            return abs(u) < 0.25 and abs(v) < 0.5 if c > 0 else abs(v) < 0.2 and abs(u) < 0.5   # the mark
        fill(t, inside)
    frames_made.append(t)
give(frames_made, "a coin spinning")`),
    },
  },
  {
    name: 'chars_twinkle', title: 'Char animation: twinkling star', boxTitle: 'A twinkling star, a char animation',
    about: 'Chars of a star twinkling, its rays growing and shrinking, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['A star twinkling: its rays grow from its middle to the tile\'s edges and', 'shrink again, smoothly, in one loop.'],
    decl: [
      '// @about Chars of a star twinkling: its rays growing and shrinking',
      '// @in  frames:     byte = 8       // how many frames: from small to bright and back',
      ...TILE(1, 1),
    ],
    settings: {
      js: ['const diagonal = true;      // short rays on the diagonals too while it is bright'],
      py: ['DIAGONAL = True             # short rays on the diagonals too while it is bright'],
    },
    body: {
      js: code(`
const { frames } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const list = [];
for (let f = 0; f < frames; f++) {
  // how bright it is now, 0 to 1 and back, and how far its rays reach from its middle
  const b = (1 - Math.cos(2 * Math.PI * f / frames)) / 2, L = 1 + b * (Math.min(W, H) / 2 - 1), t = tile();
  fill(t, (x, y) => {
    const dx = Math.abs(x - W / 2), dy = Math.abs(y - H / 2);
    return (dy < 1 && dx < L) || (dx < 1 && dy < L) || (diagonal && b > 0.5 && dx === dy && dx < L * 0.6);
  });
  list.push(t);
}
give(list, "a star twinkling");`),
      py: code(`
frames = block.inputs.frames
if frames < 1:
    raise ValueError("frames: 1 at least")
frames_made = []
for f in range(frames):
    # how bright it is now, 0 to 1 and back, and how far its rays reach from its middle
    b = (1 - math.cos(2 * math.pi * f / frames)) / 2
    L = 1 + b * (min(W, H) / 2 - 1)
    t = tile()

    def inside(x, y):
        dx, dy = abs(x - W / 2), abs(y - H / 2)
        return (dy < 1 and dx < L) or (dx < 1 and dy < L) or (DIAGONAL and b > 0.5 and dx == dy and dx < L * 0.6)
    fill(t, inside)
    frames_made.append(t)
give(frames_made, "a star twinkling")`),
    },
  },
  {
    name: 'chars_fade', title: 'Char animation: dither fade', boxTitle: 'A dither fade, a char animation',
    about: 'Chars from empty to full in an ordered dither, for fades and wipes, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['Chars from empty to full, a few pixels more each frame, in an ordered', 'dither (Bayer\'s), so that each frame is an even grey: for fades and wipes,', 'a char of the frame a place of the screen has. out: from full to empty.'],
    decl: [
      '// @about Chars from empty to full in an ordered dither: fades and wipes',
      '// @in  frames:     byte = 9       // how many frames: from empty to full (9: 8 pixels more a char each)',
      ...TILE(1, 1),
      '// @in  out:        bool = false   // from full to empty (false: from empty to full)',
    ],
    settings: {
      js: ['const bayer = 8;            // the dither\'s square: 8 (64 steps), 4 (16, coarser) or 2'],
      py: ['BAYER = 8                   # the dither\'s square: 8 (64 steps), 4 (16, coarser) or 2'],
    },
    body: {
      js: code(`
const { frames, out } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (![2, 4, 8].includes(bayer)) throw new Error("bayer: 2, 4 or 8");
// the order the pixels of a square come in, 0 first: Bayer's, each size made from the one half as big
let order = [[0]];
while (order.length < bayer) order = [...order.map(r => [...r.map(v => 4 * v), ...r.map(v => 4 * v + 2)]), ...order.map(r => [...r.map(v => 4 * v + 3), ...r.map(v => 4 * v + 1)])];
const N = bayer * bayer, list = [];
for (let f = 0; f < frames; f++) {
  // how full it is now: 0 empty, 1 full
  let full = frames > 1 ? f / (frames - 1) : 1;
  if (out) full = 1 - full;
  const t = tile();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (order[y % bayer][x % bayer] < full * N) t[y][x] = 1;
  list.push(t);
}
give(list, out ? "a fade from full to empty" : "a fade from empty to full");`),
      py: code(`
frames, out = block.inputs.frames, block.inputs.out
if frames < 1:
    raise ValueError("frames: 1 at least")
if BAYER not in (2, 4, 8):
    raise ValueError("bayer: 2, 4 or 8")
# the order the pixels of a square come in, 0 first: Bayer's, each size made from the one half as big
order = [[0]]
while len(order) < BAYER:
    order = [[4 * v for v in r] + [4 * v + 2 for v in r] for r in order] + [[4 * v + 3 for v in r] + [4 * v + 1 for v in r] for r in order]
N = BAYER * BAYER
frames_made = []
for f in range(frames):
    # how full it is now: 0 empty, 1 full
    full = f / (frames - 1) if frames > 1 else 1
    if out:
        full = 1 - full
    t = tile()
    for y in range(H):
        for x in range(W):
            if order[y % BAYER][x % BAYER] < full * N:
                t[y][x] = 1
    frames_made.append(t)
give(frames_made, "a fade from full to empty" if out else "a fade from empty to full")`),
    },
  },
  {
    name: 'chars_stripes', title: 'Char animation: moving stripes', boxTitle: 'Moving stripes, a char animation',
    about: 'Chars of stripes moving sideways in a loop, a conveyor belt or a warning sign, for a charset block of the Assembler (the Inspector\'s Script).',
    text: ['Stripes moving sideways, a stripe and its gap in all the frames, so that', 'it loops: a conveyor belt, a warning sign. Frames side by side join when', 'a frame is a whole number of stripes and gaps wide.'],
    decl: [
      '// @about Chars of stripes moving sideways in a loop: a conveyor belt, a warning sign',
      '// @in  frames:     byte = 4       // how many frames: the loop (2 × width moves them a pixel a frame)',
      ...TILE(1, 1),
      '// @in  width:      byte = 2       // how wide a stripe is, in pixels (its gap is as wide)',
    ],
    settings: {
      js: ['const diagonal = true;      // the stripes lean (false: upright)'],
      py: ['DIAGONAL = True             # the stripes lean (false: upright)'],
    },
    body: {
      js: code(`
const { frames, width } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (width < 1) throw new Error("width: 1 pixel at least");
const list = [];
for (let f = 0; f < frames; f++) {
  // how far they have moved: a stripe and its gap in all the frames
  const shift = 2 * width * f / frames, t = tile();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x + (diagonal ? y : 0) + 2 * width - shift) % (2 * width) < width) t[y][x] = 1;
  list.push(t);
}
give(list, "stripes");`),
      py: code(`
frames, width = block.inputs.frames, block.inputs.width
if frames < 1:
    raise ValueError("frames: 1 at least")
if width < 1:
    raise ValueError("width: 1 pixel at least")
frames_made = []
for f in range(frames):
    # how far they have moved: a stripe and its gap in all the frames
    shift = 2 * width * f / frames
    t = tile()
    for y in range(H):
        for x in range(W):
            if (x + (y if DIAGONAL else 0) + 2 * width - shift) % (2 * width) < width:
                t[y][x] = 1
    frames_made.append(t)
give(frames_made, "stripes")`),
    },
  },
  {
    name: 'chars_scroll', title: 'Char animation: chars scrolled', boxTitle: 'Chars scrolled, a char animation', moves: true,
    about: 'Chars of the source scrolled a pixel each frame, round and round: water, lava, a conveyor, a parallax background (the Inspector keeps the chars drawn in the block as its source).',
    text: ['The chars of the source scrolled a pixel (or more) each frame, round and', 'round: what goes out at one side comes in at the other. Water, lava, a', 'conveyor belt, a background that moves slower than the screen. A tile', 'as wide as its pixels in frames is a loop: 8 frames for a char at a pixel', 'a frame.'],
    decl: [
      '// @about Chars of the source scrolled a pixel each frame, round and round',
      ...SOURCE_INS,
      '// @in  frames:     byte = 8       // how many frames: 8 a char at a pixel a frame (multicolour: 4)',
      ...TILE(1, 1),
      '// @in  dx:         sbyte = 1      // how many pixels it moves right each frame (less than 0: left)',
      '// @in  dy:         sbyte = 0      // how many pixels it moves down each frame (less than 0: up)',
    ],
    settings: {
      js: ['const wrap = true;          // what goes out at one side comes in at the other (false: nothing comes in)'],
      py: ['WRAP = True                 # what goes out at one side comes in at the other (false: nothing comes in)'],
    },
    body: {
      js: code(`
const { frames, dx, dy } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const list = [];
for (let f = 0; f < frames; f++) {
  const t = tile();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t[y][x] = pixel(x - dx * f, y - dy * f, wrap);
  list.push(t);
}
give(list, whose + " scrolled");`),
      py: code(`
frames, dx, dy = block.inputs.frames, block.inputs.dx, block.inputs.dy
if frames < 1:
    raise ValueError("frames: 1 at least")
frames_made = []
for f in range(frames):
    frames_made.append([[pixel(x - dx * f, y - dy * f, WRAP) for x in range(W)] for y in range(H)])
give(frames_made, whose + " scrolled")`),
    },
  },
  {
    name: 'chars_turn', title: 'Char animation: chars turned', boxTitle: 'Chars turned, a char animation', moves: true,
    about: 'Chars of the source turned a quarter (or a half) turn each frame: a fan, a propeller (the Inspector keeps the chars drawn in the block as its source).',
    text: ['The chars of the source turned round their middle, a quarter turn a', 'frame (a fan, a propeller, a wheel): exactly, no pixel lost. A quarter', 'turn needs a square tile of hires chars; quarter = false turns any tile', 'half a turn a frame.'],
    decl: [
      '// @about Chars of the source turned a quarter (or a half) turn each frame',
      ...SOURCE_INS,
      '// @in  frames:     byte = 4       // how many frames: 4 quarter turns are once round',
      ...TILE(1, 1),
      '// @in  clockwise:  bool = true    // it turns clockwise (false: the other way)',
    ],
    settings: {
      js: ['const quarter = true;       // a quarter turn a frame, for a square tile (false: a half turn, any tile)'],
      py: ['QUARTER = True              # a quarter turn a frame, for a square tile (false: a half turn, any tile)'],
    },
    body: {
      js: code(`
const { frames, clockwise } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (quarter && multicolor) throw new Error("a multicolour char's pixels are two wide: a quarter turn would stretch it (quarter = false turns it half a turn)");
if (quarter && W !== H) throw new Error("a quarter turn needs a square tile: cols the same as rows (quarter = false turns it half a turn)");
const list = [];
for (let f = 0; f < frames; f++) {
  // how many quarters it has turned clockwise (the other way: the quarters left of a turn)
  const k = (quarter ? f : 2 * f) % 4, q = clockwise ? k : (4 - k) % 4, t = tile();
  // each pixel the picture's that comes to it
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    t[y][x] = q === 0 ? picture[y][x] : q === 1 ? picture[H - 1 - x][y] : q === 2 ? picture[H - 1 - y][W - 1 - x] : picture[x][W - 1 - y];
  list.push(t);
}
give(list, whose + " turned");`),
      py: code(`
frames, clockwise = block.inputs.frames, block.inputs.clockwise
if frames < 1:
    raise ValueError("frames: 1 at least")
if QUARTER and multicolor:
    raise ValueError("a multicolour char's pixels are two wide: a quarter turn would stretch it (quarter = false turns it half a turn)")
if QUARTER and W != H:
    raise ValueError("a quarter turn needs a square tile: cols the same as rows (quarter = false turns it half a turn)")

# each pixel the picture's that comes to it, turned q quarters clockwise
def turned(q, x, y):
    if q == 0:
        return picture[y][x]
    if q == 1:
        return picture[H - 1 - x][y]
    if q == 2:
        return picture[H - 1 - y][W - 1 - x]
    return picture[x][W - 1 - y]

frames_made = []
for f in range(frames):
    # how many quarters it has turned clockwise (the other way: the quarters left of a turn)
    k = (f if QUARTER else 2 * f) % 4
    q = k if clockwise else (4 - k) % 4
    frames_made.append([[turned(q, x, y) for x in range(W)] for y in range(H)])
give(frames_made, whose + " turned")`),
    },
  },
  {
    name: 'chars_dissolve', title: 'Char animation: chars dissolving', boxTitle: 'Chars dissolving, a char animation', moves: true,
    about: 'Chars of the source going pixel by pixel in an order of chance, or coming: a block that breaks, a pick-up that goes (the Inspector keeps the chars drawn in the block as its source).',
    text: ['The chars of the source going pixel by pixel, in an order of chance,', 'from the whole tile to nothing (appear: the other way): a block that', 'breaks, a pick-up that is taken. The seed picks the order.'],
    decl: [
      '// @about Chars of the source going pixel by pixel, in an order of chance (or coming)',
      ...SOURCE_INS,
      '// @in  frames:     byte = 8       // how many frames: from the whole tile to nothing',
      ...TILE(1, 1),
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same order',
      '// @in  appear:     bool = false   // the other way round: from nothing to the whole tile',
    ],
    settings: {
      js: ['const pingpong = false;     // it goes and comes back in the frames (false: one way only)'],
      py: ['PINGPONG = False            # it goes and comes back in the frames (false: one way only)'],
    },
    body: {
      js: [...code(`
const { frames, seed, appear } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");`), '', ...CHANCE.js, ...code(`
// the order the pixels go in: every place of the tile, shuffled, and each place's turn
const order = [];
for (let i = 0; i < W * H; i++) order.push(i);
for (let i = order.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [order[i], order[j]] = [order[j], order[i]];
}
const turn = new Array(W * H);
order.forEach((place, k) => { turn[place] = k; });
const list = [];
for (let f = 0; f < frames; f++) {
  // how much of it is gone: 0 the whole tile, 1 nothing
  let gone = pingpong ? 1 - Math.abs(1 - 2 * f / frames) : frames > 1 ? f / (frames - 1) : 0;
  if (appear) gone = 1 - gone;
  const t = tile();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (turn[y * W + x] >= gone * W * H) t[y][x] = picture[y][x];
  list.push(t);
}
give(list, whose + (appear ? " coming" : " going") + " pixel by pixel");`)],
      py: [...code(`
frames, seed, appear = block.inputs.frames, block.inputs.seed, block.inputs.appear
if frames < 1:
    raise ValueError("frames: 1 at least")`), '', ...CHANCE.py, ...code(`

# the order the pixels go in: every place of the tile, shuffled, and each place's turn
order = list(range(W * H))
for i in range(len(order) - 1, 0, -1):
    j = math.floor(random() * (i + 1))
    order[i], order[j] = order[j], order[i]
turn = [0] * (W * H)
for k, place in enumerate(order):
    turn[place] = k
frames_made = []
for f in range(frames):
    # how much of it is gone: 0 the whole tile, 1 nothing
    gone = 1 - abs(1 - 2 * f / frames) if PINGPONG else (f / (frames - 1) if frames > 1 else 0)
    if appear:
        gone = 1 - gone
    frames_made.append([[picture[y][x] if turn[y * W + x] >= gone * W * H else 0 for x in range(W)] for y in range(H)])
give(frames_made, whose + (" coming" if appear else " going") + " pixel by pixel")`)],
    },
  },
];

function template(a: CharAnim, lang: Code): ScriptTemplate {
  return animTemplate({
    ...a,
    text: [...MADE, '', ...a.text, ...(a.moves ? ['', ...MOVED] : [])],
    decl: [...a.decl, ...OUTS],
    kitTitle: a.moves ? 'the chars to start from: the source\'s tile, or an arrow' : 'drawing: a frame is a tile of 8 × 8 pixels a char, 1 where one is set',
    kit: a.moves ? MOVE : DRAW,
  }, lang);
}

/** the char animations in JavaScript, in the order the lists show them */
export const CHAR_ANIM_JS: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'js'));
/** the same in Python, one for one */
export const CHAR_ANIM_PY: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'py'));
